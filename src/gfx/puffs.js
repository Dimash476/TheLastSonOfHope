import * as THREE from 'three';

// Частицы на видеокарте: в память карты пишется только рождение (где, куда, какая, когда), а весь путь — разлёт,
// торможение о воздух, подъём, пол, размер, прозрачность — считает вершинный шейдер. Поэтому их может быть в разы больше.
// Клуб дыма — не круглое пятно: форма из объёмного шума (того же, что у облаков), свет солнца с одной стороны,
// мягкое касание земли и стен (по глубине кадра). Интерфейс тот же, что у fx/particles.js.
export class GpuParticles {
  constructor(scene, { max, additive = false, drag = 1.2, order = 5 }) {
    this.max = max; this.drag = drag; this.next = 0; this.t = 0;
    this.origin = new THREE.Vector3();
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // Две записи на частицу: старая и новая группы лежат в кольце, обновляется только записанный кусок
    this.a = ['aP', 'aV', 'aS', 'aC'].map((n) => {
      const b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, b);
      return b;
    });
    g.instanceCount = 0;
    this.used = 0;
    this.from = Infinity; this.to = -1;
    this.u = {
      uT: { value: 0 }, uDrag: { value: drag }, uFloor: { value: 0.3 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunK: { value: 0 },
      tDetail: { value: null }, tDepth: { value: null }, uSoft: { value: 0 }, uNF: { value: new THREE.Vector2(0.5, 60000) }, uRes: { value: new THREE.Vector2(1, 1) },
    };
    const mat = this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: this.u,
      vertexShader: `
        in vec4 aP, aV, aS, aC;   // место + время рождения; скорость + ускорение вверх; размеры, жизнь, случайное; цвет + прозрачность (дробь) и вид (целое)
        uniform float uT, uDrag, uFloor; out vec2 vP; out vec4 vC; out vec3 vS; out float vZ;
        void main() {
          float t = uT - aP.w, k = t / aS.z;
          if (t < 0.0 || k >= 1.0 || aS.z <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float e = exp(-uDrag * t), q = (1.0 - e) / uDrag;
          vec3 p = aP.xyz + aV.xyz * q; p.y += aV.w / uDrag * (t - q);
          float size = mix(aS.x, aS.y, sqrt(k)), kind = floor(aC.w), a0 = fract(aC.w) * 1.0101;
          ${additive ? '' : `// Завихрения: чем старше клуб, тем дальше его уносит
          vec3 w = p * 0.09 + aS.w * 6.0; p += vec3(sin(w.y * 1.3 + t * 0.7) + sin(w.z * 2.1), sin(w.x * 1.7 - t * 0.5) * 0.6, sin(w.y * 1.9 + t * 0.6) + sin(w.x * 2.3)) * min(t, 4.0) * 0.12 * min(aS.y, 8.0);`}
          p.y = max(uFloor, p.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vec3 v = aV.xyz * e; v.y += aV.w * q;
          float al = a0 * min(1.0, k * 8.0) * (kind > 0.5 ? 1.0 - k * k * k : (1.0 - k) * (1.0 - k)) * smoothstep(0.5, 6.0, -mv.z);
          vC = vec4(aC.rgb, al); vP = position.xy; vS = vec3(aS.w * 17.0, t * 0.05, size); vZ = -mv.z;
          ${additive ? `// Искра вытянута вдоль своей скорости и во столько же раз тоньше: чёрточка, а не клякса
          vec3 vv = mat3(modelViewMatrix) * v; vec2 d2 = vv.xy; float sp = length(d2); vec2 dir = sp > 0.01 ? d2 / sp : vec2(0.0, 1.0);
          float st = 1.0 + min(sp * 0.035 / max(size, 0.02), 5.0);
          mv.xy += (dir * position.y * st + vec2(dir.y, -dir.x) * position.x / st) * size * 0.5;` : `
          float an = aS.w * 6.2831 + t * (aS.w - 0.5) * 0.5, c = cos(an), s = sin(an);
          mv.xy += mat2(c, s, -s, c) * position.xy * size * 0.62;
          vS.z = an;`}
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `precision highp sampler3D;
        in vec2 vP; in vec4 vC; in vec3 vS; in float vZ; out vec4 o;
        uniform sampler3D tDetail; uniform sampler2D tDepth; uniform float uSoft, uSunK; uniform vec3 uSun; uniform vec2 uNF, uRes;
        void main() {
          float d = length(vP); if (d > 1.0 || vC.a < 0.004) discard;
          ${additive ? 'float a = 1.0 - smoothstep(0.0, 1.0, d); a *= a; vec3 col = vC.rgb * 3.5;' : `
          float n = texture(tDetail, vec3(vP * 0.36 + vS.x, vS.x * 0.7 + vS.y)).r * 0.65 + texture(tDetail, vec3(vP * 0.85 - vS.x, vS.x + vS.y * 1.6)).r * 0.35;
          float a = smoothstep(0.0, 0.42, 1.0 - d - (1.0 - n) * 0.85 + 0.24) * 0.94;
          // Освещение клуба как шара с буграми
          vec2 q = vP; float c = cos(vS.z), s = sin(vS.z); q = mat2(c, s, -s, c) * q;
          vec3 nv = normalize(vec3(q + (n - 0.5) * 1.5, sqrt(max(1.0 - d * d, 0.05))));
          vec3 col = vC.rgb * (0.62 + 0.60 * n + uSunK * (0.55 * dot(nv, uSun)));`}
          if (uSoft > 0.5) {
            float z = texture(tDepth, gl_FragCoord.xy / uRes).r; z = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x));
            a *= clamp((z - vZ) / ${additive ? '0.25' : '1.6'}, 0.0, 1.0);
          }
          a *= vC.a; if (a < 0.003) discard;
          o = vec4(col, a);
          o = linearToOutputTexel(o);
        }`,
    });
    this.points = new THREE.Mesh(g, mat);
    this.points.frustumCulled = false; this.points.renderOrder = order; this.points.visible = false;
    scene.add(this.points);
  }

  burst(pos, count, opts = {}, base) {
    const [smin, smax] = opts.size || [1, 3], [lmin, lmax] = opts.life || [0.5, 1.5], speed = opts.speed ?? 5;
    const col = opts.color ? _c.set(opts.color) : base, O = this.origin;
    if (Math.abs(pos.x - O.x) + Math.abs(pos.y - O.y) + Math.abs(pos.z - O.z) > 20000 || (this.t > 600 && this.t > this.lastEnd)) {
      this.clear(); O.copy(pos); this.points.position.copy(pos); this.t = 0; this.lastEnd = 0;
    }
    const [P, V, S, C] = this.a.map((b) => b.array), al = Math.min(0.989, Math.max(0, opts.alpha ?? 1) * 0.99);
    for (let n = 0; n < count; n++) {
      const i = this.next, k = i * 4;
      this.next = (i + 1) % this.max;
      if (i < this.from) this.from = i;
      if (i > this.to) this.to = i;
      let vx = Math.random() - 0.5, vy = Math.random() - 0.5, vz = Math.random() - 0.5;
      if (opts.flat) vy = Math.random() * 0.08;
      const s = speed * (0.4 + Math.random() * 0.6) / (Math.hypot(vx, vy, vz) || 1);
      vx *= s; vy *= s; vz *= s;
      if (opts.dir) { vx += opts.dir.x * speed; vy += opts.dir.y * speed; vz += opts.dir.z * speed; }
      const sz = smin + Math.random() * (smax - smin), life = lmin + Math.random() * (lmax - lmin), dl = opts.delay ? Math.random() * opts.delay : 0, sh = 0.85 + Math.random() * 0.25;
      P[k] = pos.x - O.x; P[k + 1] = pos.y - O.y; P[k + 2] = pos.z - O.z; P[k + 3] = this.t + dl;
      V[k] = vx; V[k + 1] = vy; V[k + 2] = vz; V[k + 3] = (opts.rise || 0) - (opts.gravity || 0);
      S[k] = sz * 0.4; S[k + 1] = sz; S[k + 2] = life; S[k + 3] = Math.random();
      C[k] = col.r * sh; C[k + 1] = col.g * sh; C[k + 2] = col.b * sh; C[k + 3] = (opts.plume ? 1 : 0) + al;
      this.lastEnd = Math.max(this.lastEnd || 0, this.t + dl + life);
    }
    this.used = Math.max(this.used, this.to + 1);
  }

  update(dt) {
    this.t += dt;
    this.u.uT.value = this.t;
    this.u.uFloor.value = 0.3 - this.origin.y;
    const live = this.t < (this.lastEnd || 0);
    this.points.visible = live;
    this.geo.instanceCount = this.used;
    if (this.to < 0) return;
    for (const b of this.a) { b.addUpdateRange(this.from * 4, (this.to - this.from + 1) * 4); b.needsUpdate = true; }
    this.from = Infinity; this.to = -1;
  }
  clear() { this.a[2].array.fill(0); this.from = 0; this.to = Math.max(0, this.used - 1); this.lastEnd = 0; }
}
const _c = new THREE.Color();
