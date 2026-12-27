import * as THREE from 'three';
import { clamp, lerp } from '../utils.js';
import { CITY } from '../config.js';
import { HALF } from '../world/layout.js';

// Следы боя: кровь (капли летят, падают и остаются на асфальте), вздыбленный асфальт вокруг воронок, куски
// мостовой в воздухе, смаз от кулака и ссадины на герое. Всё — в нескольких вызовах рисования и живёт только в этом режиме.

const DROPS = 900, SPLATS = 54, SLABS = 260, TRAIL = 16;
const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0), ASPHALT = new THREE.Color(0x4b4a4c), PAVING = new THREE.Color(0x9a958c), EARTH = new THREE.Color(0x54473a);
// Плиты вокруг воронки: сколько стоят дыбом и за сколько оседают, с
const SLAB_LIFE = 6, SLAB_SINK = 1.6;
// На проезжей части? Дороги идут по сетке кварталов
const onRoad = (x, z) => { const b = CITY.block, f = (v) => { const m = (((v + HALF) % b) + b) % b; return Math.min(m, b - m) < CITY.road / 2; }; return f(x) || f(z); };
const rnd = (a, b) => a + Math.random() * (b - a);
export const BLOOD = [0.27, 0.006, 0.006], WATER = [0.34, 0.4, 0.46], SPIT = [0.5, 0.5, 0.5];

// Клякса: тело и брызги лучами
function splatTexture(seed) {
  let s = seed * 9301 + 7;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  g.fillStyle = '#fff';
  const blob = (x, y, r) => { g.beginPath(); const n = 18; for (let i = 0; i <= n; i++) { const a = i / n * 6.283, k = r * (0.78 + 0.34 * Math.sin(a * 3 + x) * R() + 0.2 * R()); g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); } g.fill(); };
  blob(0, 0, 34 + R() * 12);
  for (let i = 0; i < 9; i++) blob((R() - 0.5) * 60, (R() - 0.5) * 60, 8 + R() * 14);
  for (let i = 0; i < 26; i++) {
    const a = R() * 6.283, d = 44 + R() * 74, l = 3 + R() * 9;
    g.save(); g.rotate(a); g.beginPath(); g.ellipse(d, 0, l * 1.8, l * 0.5, 0, 0, 7); g.fill(); g.restore();
  }
  for (let i = 0; i < 50; i++) { const a = R() * 6.283, d = 30 + R() * 92; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, 0.8 + R() * 2.4, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export class Gore {
  constructor(scene, F) {
    this.F = F;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    // ---------- капли: вытянуты по ходу полёта
    const G = this.geo = new THREE.InstancedBufferGeometry();
    G.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    G.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * k), k).setUsage(THREE.DynamicDrawUsage); G.setAttribute(n, a); return a; };
    this.aP = at('iPos', 3); this.aV = at('iVel', 3); this.aC = at('iCol', 3); this.aS = at('iSize', 1);
    G.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uL: { value: 1 } },
      vertexShader: /* glsl */`
        attribute vec3 iPos, iVel, iCol; attribute float iSize; varying vec2 vQ; varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          vec2 d = (viewMatrix * vec4(iVel, 0.0)).xy; float l = length(d);
          d = l > 0.001 ? d / l : vec2(0.0, 1.0);
          float near = min(1.0, -mv.z / 1.6); mv.xy += near * (d * position.y * iSize * (1.0 + min(l * 0.3, 8.0)) + vec2(d.y, -d.x) * position.x * iSize);
          vQ = position.xy * 2.0; vC = iCol;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform float uL; varying vec2 vQ; varying vec3 vC;
        void main() {
          float r = dot(vQ, vQ); if (r > 1.0) discard;
          vec3 c = vC * (0.6 + 0.55 * (1.0 - r));
          gl_FragColor = vec4(c * uL, smoothstep(1.0, 0.7, r) * 0.94);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.drops = new THREE.Mesh(G, this.mat);
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 5;
    this.group.add(this.drops);
    this.D = Array.from({ length: DROPS }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, t: 0, c: BLOOD, mark: false }));
    this.dn = 0;

    // ---------- пятна на земле и стенах
    const plane = new THREE.PlaneGeometry(1, 1);
    this.splats = [1, 2, 3].map((n) => {
      const M = new THREE.InstancedMesh(plane, new THREE.MeshStandardMaterial({ color: 0x5a0606, alphaMap: splatTexture(n), transparent: true, depthWrite: false, roughness: 0.5, metalness: 0, envMapIntensity: 0.25, opacity: 0.93, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), SPLATS);
      M.count = 0; M.frustumCulled = false; M.receiveShadow = true; M.renderOrder = 2; M.userData.i = 0;
      this.group.add(M);
      return M;
    });
    this.sn = 0;

    // ---------- вздыбленные плиты вокруг воронки
    const slab = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2), P = slab.attributes.position;
    for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) * (0.86 + 0.28 * Math.abs(Math.sin(i * 7.3))), P.getY(i), P.getZ(i) * (0.86 + 0.28 * Math.abs(Math.sin(i * 3.1))));
    slab.computeVertexNormals();
    this.slabs = new THREE.InstancedMesh(slab, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), SLABS);
    this.slabs.count = 0; this.slabs.frustumCulled = false; this.slabs.castShadow = this.slabs.receiveShadow = true;
    this.group.add(this.slabs);
    this.L = [];
    this.ln = 0;

    // ---------- смаз за кулаком и ногой
    this.tr = ['g.RightHand', 'g.LeftHand', 'g.RightFoot', 'g.LeftFoot', 'h.RightHand', 'h.LeftHand'].map((n) => ({ who: n[0], bone: n.slice(2), pts: Array.from({ length: TRAIL }, () => ({ p: new THREE.Vector3(), c: new THREE.Vector3(), a: 0 })), n: 0, has: false }));
    const n = this.tr.length, vN = n * TRAIL * 2;
    const T = this.tgeo = new THREE.BufferGeometry();
    this.tP = new THREE.BufferAttribute(new Float32Array(vN * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tA = new THREE.BufferAttribute(new Float32Array(vN * 2), 2).setUsage(THREE.DynamicDrawUsage);
    T.setAttribute('position', this.tP); T.setAttribute('aA', this.tA);
    const ix = [];
    for (let k = 0; k < n; k++) for (let i = 0; i < TRAIL - 1; i++) { const a = (k * TRAIL + i) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    T.setIndex(ix);
    this.trails = new THREE.Mesh(T, new THREE.ShaderMaterial({
      uniforms: { uL: { value: 1 } },
      vertexShader: 'attribute vec2 aA; varying vec2 vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`uniform float uL; varying vec2 vA;
        void main() { float e = 1.0 - abs(vA.y); float a = vA.x * e * e; if (a < 0.004) discard; gl_FragColor = vec4(vec3(0.95, 0.9, 0.84) * uL, a * 0.5);
        #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.trails.frustumCulled = false;
    this.trails.renderOrder = 4;
    this.group.add(this.trails);
    this.flow = this.wear = 0;
  }

  start() { this.clear(); this.flow = this.wear = 0; this.group.visible = true; this.mark(0); }
  stop() { this.clear(); this.group.visible = false; this.mark(0); }

  clear() {
    for (const d of this.D) d.on = false;
    this.geo.instanceCount = 0;
    for (const M of this.splats) { M.count = 0; M.userData.i = 0; }
    this.slabs.count = 0; this.L.length = 0; this.ln = 0;
    for (const t of this.tr) { t.has = false; for (const q of t.pts) q.a = 0; }
    this.tA.array.fill(0); this.tA.needsUpdate = true;
  }

  // ---------------------------------------------------------------- кровь
  // Брызги из точки p по направлению dir. k — сила, col — чем: кровь, вода с мокрой формы
  spray(p, dir, k = 1, { n = 0, col = BLOOD, spread = 0.55, speed = 1, size = 1, mark = true } = {}) {
    n = n || Math.round(26 + 110 * k);
    for (let i = 0; i < n; i++) {
      const d = this.D[this.dn];
      this.dn = (this.dn + 1) % DROPS;
      const far = Math.random() ** 1.6;
      d.on = true; d.t = 0; d.c = col; d.mark = mark && col === BLOOD;
      d.p.copy(p).add(_v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.06));
      d.v.copy(dir).add(_v.set(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).multiplyScalar(spread)).normalize().multiplyScalar((2.2 + 15 * far) * (0.5 + 0.7 * k) * speed);
      d.v.y += 1.4;
      d.s = (0.007 + 0.024 * Math.random() ** 2.4) * (0.8 + 0.5 * k) * size;
    }
    if (col === BLOOD) this.F.world.dust.burst(p, Math.round(2 + 5 * k), { size: [0.25, 0.6 + 0.7 * k], speed: 4 + 5 * k, life: [0.16, 0.42], color: 0x5a0a08, alpha: 0.6, dir: _u.copy(dir).multiplyScalar(0.8) });
  }

  // Пятно: на земле под точкой или на стене (n — нормаль)
  splat(p, size, n = null) {
    const M = this.splats[this.sn = (this.sn + 1) % this.splats.length], i = M.userData.i;
    M.userData.i = (i + 1) % SPLATS;
    M.count = Math.max(M.count, i + 1);
    _q.setFromUnitVectors(_u.set(0, 0, 1), n || UP).multiply(_q2.setFromAxisAngle(_v.set(0, 0, 1), Math.random() * 6.283));
    _p.copy(p);
    if (n) _p.addScaledVector(n, 0.035); else _p.y = this.F.ground(p.x, p.z) + 0.045 + Math.random() * 0.02;
    _s.set(size * rnd(0.8, 1.3), size, 1);
    M.setMatrixAt(i, _m.compose(_p, _q, _s));
    M.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- земля
  // Куски мостовой летят из-под удара
  chunks(p, dir, n, speed, size = 1) {
    const D = this.F.world.debris, soil = p.y > 0 && Math.random() < 0.2;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = (0.12 + 0.5 * Math.random() ** 2) * size, v = speed * rnd(0.35, 1);
      _v.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.8);
      if (dir) _v.addScaledVector(dir, 0.9);
      D.spawn(p.x + _v.x * size * 0.6, p.y + 0.25, p.z + _v.z * size * 0.6, s * rnd(0.8, 1.6), s * rnd(0.35, 0.8), s, _v.x * v * 0.7, v * rnd(0.45, 1), _v.z * v * 0.7, soil ? EARTH : ASPHALT);
    }
  }

  // Плиты встают дыбом вокруг воронки: r — её радиус. Не ровным кольцом, а рвано, и через несколько секунд
  // оседают: иначе след удара стоял бы на улице застывшей волной
  heave(at, r, k = 1) {
    const n = Math.min(34, Math.round(8 + r * 2.2)), gap = Math.random() * 6.283;
    for (let i = 0; i < n; i++) {
      const row = i % 3 === 0 ? 1 : 0, a = gap + (i / n) * 5.2 + rnd(-0.35, 0.35), d = r * (row ? rnd(0.56, 0.86) : rnd(0.3, 0.56)), s = clamp(r * rnd(0.07, 0.15), 0.18, 0.95) * (row ? 0.7 : 1);
      const L = this.L[this.ln] || (this.L[this.ln] = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), t: 0, i: this.ln });
      this.ln = (this.ln + 1) % SLABS;
      const x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d;
      L.p.set(x, this.F.ground(x, z) + s * (row ? 0.02 : 0.1), z);
      // Наружный край задран, внутренний ушёл в яму
      L.q.setFromEuler(_e.set(0, -a, 0)).multiply(_q.setFromEuler(_e.set(rnd(-0.2, 0.2), rnd(-0.4, 0.4), (row ? rnd(0.06, 0.2) : rnd(0.16, 0.55)) * k)));
      L.s.set(s * rnd(0.9, 1.5), 0.08 + 0.16 * Math.random(), s * rnd(1, 1.8));
      L.t = 0;
      L.age = -Math.random() * 2.5;
      this.slabs.setColorAt(L.i, _col.copy(onRoad(x, z) ? ASPHALT : PAVING).multiplyScalar(rnd(0.32, 0.62)));
    }
    this.slabs.count = Math.max(this.slabs.count, Math.min(SLABS, this.L.length));
    this.slabs.instanceColor.needsUpdate = true;
  }

  // Осадить всё, что ещё стоит: бой начинается на целой улице
  settle() { for (const q of this.L) q.age = Math.max(q.age, SLAB_LIFE); }

  // ---------------------------------------------------------------- кадр: dt — мир, rdt — настоящее
  update(dt, rdt) {
    if (!this.group.visible) return;
    const F = this.F, env = F.env, night = env?.night ?? 0, rain = env?.W?.rain || 0;
    const L = lerp(1.0, 0.42, night) * (1 - 0.25 * rain);
    this.mat.uniforms.uL.value = L;
    this.trails.material.uniforms.uL.value = 0.35 + 0.5 * L;
    let n = 0;
    const P = this.aP.array, V = this.aV.array, C = this.aC.array, S = this.aS.array;
    for (const d of this.D) {
      if (!d.on) continue;
      d.t += dt;
      d.v.y -= 16 * dt;
      d.v.multiplyScalar(Math.exp(-0.7 * dt));
      d.p.addScaledVector(d.v, dt);
      if (d.v.y < 0 && d.p.y < 700) {
        const gy = F.ground(d.p.x, d.p.z);
        if (d.p.y < gy + 0.03) {
          d.on = false;
          if (d.mark && d.s > 0.018 && Math.random() < 0.22) this.splat(d.p, d.s * rnd(12, 34));
          continue;
        }
      }
      if (d.t > 3) { d.on = false; continue; }
      const i = n * 3;
      P[i] = d.p.x; P[i + 1] = d.p.y; P[i + 2] = d.p.z;
      V[i] = d.v.x; V[i + 1] = d.v.y; V[i + 2] = d.v.z;
      C[i] = d.c[0]; C[i + 1] = d.c[1]; C[i + 2] = d.c[2];
      S[n++] = d.s;
    }
    this.geo.instanceCount = n;
    if (n) this.aP.needsUpdate = this.aV.needsUpdate = this.aC.needsUpdate = this.aS.needsUpdate = true;
    let moved = false;
    for (const q of this.L) {
      if (q.t >= 2) continue;
      // Встала — стоит — осела вровень с мостовой
      if (q.t < 1) q.t = Math.min(1, q.t + dt / 0.16);
      else if ((q.age += dt) < SLAB_LIFE) continue;
      else q.t = Math.min(2, q.t + dt / SLAB_SINK);
      moved = true;
      const u = Math.min(q.t, 1) - 1, d = Math.max(0, q.t - 1), k = (1 + 2.4 * u * u * u + 1.4 * u * u) * (q.t >= 2 ? 0.001 : 1 - 0.35 * d);
      _p.copy(q.p); _p.y += (Math.min(k, 1) - 1) * q.s.x * 0.5 * (d ? 0 : 1) - d * d * (q.s.x * 0.75 + 0.2);
      _q.copy(q.q).slerp(_q2.identity(), d * 0.7);
      this.slabs.setMatrixAt(q.i, _m.compose(_p, _q, _s.copy(q.s).multiplyScalar(Math.max(0.001, k))));
    }
    if (moved) this.slabs.instanceMatrix.needsUpdate = true;
    this.smear(dt, rdt);
    // Ссадины и прорехи на герое копятся за весь бой: здоровье возвращается, костюм — нет
    this.wear = Math.max(this.wear, clamp((1 - F.heroHP / 500) * 1.15, 0, 1));
    this.flow += (this.wear - this.flow) * (1 - Math.exp(-3 * rdt));
    this.mark(this.flow, F.wound.h);
    this.uWetH && (this.uWetH.value = env?.W?.wet || 0);
  }

  // Смаз: только когда кулак идёт быстро относительно своего тела
  smear(dt, rdt) {
    const F = this.F, cam = F.camera.position, P = this.tP.array, A = this.tA.array;
    let any = false;
    this.tr.forEach((t, ti) => {
      const g = t.who === 'g', body = g ? F.gronn : F.player, sk = body?.model.skinned, S = g ? 1.46 : 1;
      const on = sk && body.root.visible && (F.duo.on || (g && F.gronn.busy) || (!g && F.player.blow)) && dt > 1e-4;
      for (const q of t.pts) q.a *= Math.exp(-rdt * 13);
      if (on) {
        sk.byName[t.bone].bone.getWorldPosition(_p);
        _c.copy(body.root.position);
        if (t.has) {
          _v.subVectors(_p, t.p0).sub(_u.subVectors(_c, t.c0));
          const sp = _v.length() / dt;
          // Смаз едет вместе с телом: на полном ходу он не тянется через улицу
          for (const q of t.pts) q.p.add(_u);
          if (sp < 400) {
            const h = t.pts.pop();
            h.p.copy(_p); h.a = clamp((sp - 7 * S) / (16 * S), 0, 1) * (t.bone.endsWith('Foot') ? 0.8 : 1); h.w = 0.085 * S;
            t.pts.unshift(h);
          }
        }
        (t.p0 = t.p0 || new THREE.Vector3()).copy(_p); (t.c0 = t.c0 || new THREE.Vector3()).copy(_c);
        t.has = true;
      } else t.has = false;
      const o = ti * TRAIL * 2;
      for (let i = 0; i < TRAIL; i++) {
        const q = t.pts[i], r = t.pts[Math.min(TRAIL - 1, i + 1)], l = t.pts[Math.max(0, i - 1)], j = o + i * 2, f = q.a * (1 - i / TRAIL);
        if (f > 0.01) any = true;
        _u.subVectors(l.p, r.p);
        _w.subVectors(cam, q.p).cross(_u);
        const ln = _w.length();
        if (ln > 1e-5 && _u.lengthSq() < 60) _w.multiplyScalar((q.w || 0.1) * (1 - 0.5 * i / TRAIL) / ln); else _w.set(0, 0, 0);
        P[j * 3] = q.p.x + _w.x; P[j * 3 + 1] = q.p.y + _w.y; P[j * 3 + 2] = q.p.z + _w.z;
        P[j * 3 + 3] = q.p.x - _w.x; P[j * 3 + 4] = q.p.y - _w.y; P[j * 3 + 5] = q.p.z - _w.z;
        A[j * 2] = A[j * 2 + 2] = f; A[j * 2 + 1] = 1; A[j * 2 + 3] = -1;
      }
    });
    this.trails.visible = any;
    if (any) { this.tP.needsUpdate = true; this.tA.needsUpdate = true; }
  }

  // ---------------------------------------------------------------- герой: пыль, порванная форма, кровь
  // k — пыль и прорехи (от потерянных сил), blood — кровь (только от тяжёлых ударов)
  mark(k, blood = 0) { if (this.uK) { this.uK.value = k; this.uB.value = blood; } }

  // Материал костюма общий для всей игры: слой добавляется к его шейдеру один раз и вне режима стоит на нуле
  bindHero(mat) {
    if (!mat || mat.userData.gore) { this.uK = mat?.userData.gore || null; this.uB = mat?.userData.goreB || null; return; }
    const uK = mat.userData.gore = { value: 0 }, uB = mat.userData.goreB = { value: 0 }, prev = mat.onBeforeCompile;
    this.uK = uK;
    this.uB = uB;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uGore = uK;
      sh.uniforms.uBleed = uB;
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', `uniform float uGore, uBleed;
          float gH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
          float gN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(gH(i), gH(i + vec3(1,0,0)), f.x), mix(gH(i + vec3(0,1,0)), gH(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(gH(i + vec3(0,0,1)), gH(i + vec3(1,0,1)), f.x), mix(gH(i + vec3(0,1,1)), gH(i + vec3(1,1,1)), f.x), f.y), f.z); }
          void main() {`)
        .replace('#include <lights_physical_fragment>', `
          if (uGore > 0.01 || uBleed > 0.01) {
            vec3 gp = vBind / uU;
            float n1 = gN(gp * 9.0), n2 = gN(gp * 26.0 + 7.0), n3 = gN(gp * 70.0);
            // Пыль и копоть: сперва на коленях и плечах, потом везде
            float dirt = smoothstep(0.75 - 0.5 * uGore, 0.95 - 0.35 * uGore, n1 * 0.7 + n2 * 0.4) * min(1.0, uGore * 1.6);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.09, 0.075) * (0.7 + 0.6 * n3), dirt * 0.62);
            // Порванная ткань: косые прорехи, под ними содранная кожа
            float rip = abs(gN(vec3(gp.x * 7.0 + gp.y * 5.0, gp.y * 9.0 - gp.x * 6.0, gp.z * 7.0)) - 0.5);
            float tear = smoothstep(0.03 * uGore, 0.012 * uGore, rip) * smoothstep(0.52, 0.66, gN(gp * 5.0 + 3.0) + 0.16 * uGore) * smoothstep(0.25, 0.5, uGore) * step(gp.y, uNeckY - 0.02);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.24, 0.12, 0.085), vec3(0.12, 0.006, 0.006), smoothstep(0.3, 0.62, n2) * smoothstep(0.1, 0.5, uBleed)), tear * 0.95);
            // Кровь: из носа и рта, рассечённая бровь, брызги на груди — только после тяжёлых ударов
            float fx = gp.x - uHead.x, fr = step(uEye.z - 0.05, gp.z);
            float drip = smoothstep(0.4, 0.62, gN(vec3(gp.x * 120.0, gp.y * 9.0, 1.0)));
            float mouth = fr * smoothstep(0.03, 0.012, abs(fx + 0.004)) * smoothstep(uEye.y - 0.05, uEye.y - 0.06, gp.y) * smoothstep(uNeckY - 0.02 - 0.05 * uBleed, uEye.y - 0.1, gp.y) * (0.35 + 0.65 * drip) * smoothstep(0.1, 0.35, uBleed);
            float brow = fr * smoothstep(0.012, 0.004, abs(fx - uEye.x + uHead.x - 0.006 + 0.004 * sin(gp.y * 160.0))) * smoothstep(uEye.y + 0.032, uEye.y + 0.024, gp.y) * smoothstep(uEye.y - 0.02 - 0.12 * uBleed, uEye.y - 0.01, gp.y) * smoothstep(0.3, 0.6, uBleed);
// Брызги и потёки, а не горошины: шум рваный и вытянут вниз
            float sp = gN(vec3(gp.x * 30.0, gp.y * 11.0, gp.z * 30.0) + n3 * 0.9) * 0.5 + gN(gp * 58.0) * 0.28 + n1 * 0.42;
            float spot = smoothstep(0.86 - 0.17 * uBleed, 0.93 - 0.17 * uBleed, sp) * smoothstep(uHipsY - 0.1, uNeckY, gp.y) * smoothstep(0.5, 1.0, uBleed);
            float bl = clamp(max(max(mouth, brow), spot * 0.85), 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.006, 0.006), bl * 0.94);
            roughnessFactor = mix(roughnessFactor, 0.24, bl);
            roughnessFactor = mix(roughnessFactor, 0.95, dirt * 0.7 * (1.0 - bl));
          }
          #include <lights_physical_fragment>`);
    };
    mat.customProgramCacheKey = () => 'hero-suit-gore';
    mat.needsUpdate = true;
  }
}
const _col = new THREE.Color();
