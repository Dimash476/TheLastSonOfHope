import * as THREE from 'three';

// Вход в атмосферу: перед телами ударная волна (раскалённая оболочка, внутри прозрачная — тела видно),
// за ней длинный рваный хвост пламени и искры, которые срывает с краёв и уносит назад.
// Всё рисуется вокруг центра пары и движется вместе с ней: на 3 км/с частицы в мире остались бы позади за кадр.

const Y = new THREE.Vector3(0, 1, 0);
const _b = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3();
const EMB_N = 320;

const NOISE = `
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

const VERT = `
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
  void main() {
    vP = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vD = length(mv.xyz);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

// Поверхность вращения вдоль +y от 0 до 1, радиус r(y)
function lathe(r, rings, segs) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const y = i / rings, R = r(y);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * R, y, Math.sin(a) * R);
      uv.push(j / segs, y);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j, b = a + segs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class EntryFire {
  constructor(scene) {
    this.u = { uK: { value: 0 }, uT: { value: 0 }, uL: { value: 100 } };
    const common = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, uniforms: this.u, vertexShader: VERT };

    // Оболочка: нос раскалён добела, к краям — оранжевая, сзади красная и рвётся языками
    this.shell = new THREE.Mesh(lathe((y) => Math.sqrt(y) * (1 + 0.18 * y), 26, 56), new THREE.ShaderMaterial({
      ...common,
      fragmentShader: `uniform float uK, uT; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
        ${NOISE}
        void main() {
          float y = vP.y;
          vec2 ring = vP.xz / max(length(vP.xz), 0.02);
          float n = n3(vec3(ring * 2.4, y * 5.0 - uT * 7.0)) * 0.55 + n3(vec3(ring * 6.0, y * 12.0 - uT * 15.0)) * 0.45;
          float fl = smoothstep(0.32, 0.85, n);
          float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float apex = exp(-y * 10.0);
          float rear = 1.0 - smoothstep(0.4, 1.0, y + (n - 0.5) * 0.35);
          // Стенка у самой камеры гаснет: в ближнем плане огонь остаётся фоном за телами, а не листом поверх
          float a = (pow(fres, 2.4) * 0.7 + 0.03 + apex * 0.45) * (0.4 + 0.9 * fl) * rear * uK * smoothstep(1.8, 6.5, vD);
          vec3 c = mix(vec3(3.4, 3.0, 2.5), vec3(3.2, 1.25, 0.28), smoothstep(0.03, 0.32, y));
          c = mix(c, vec3(1.4, 0.24, 0.05), smoothstep(0.32, 0.9, y));
          gl_FragColor = vec4(c * a, a);
        }`,
    }));

    // Хвост: расширяется назад, полосы пламени вытянуты вдоль хода, к концу гаснет в тёмно-красный
    this.wake = new THREE.Mesh(lathe((y) => 1 + 1.6 * Math.pow(y, 0.7), 30, 40), new THREE.ShaderMaterial({
      ...common,
      fragmentShader: `uniform float uK, uT, uL; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying float vD;
        ${NOISE}
        void main() {
          float y = vP.y;
          vec2 ring = vP.xz / max(length(vP.xz), 0.02);
          float n = n3(vec3(ring * 3.0, y * uL * 0.025 - uT * 5.0)) * 0.6 + n3(vec3(ring * 9.0, y * uL * 0.06 - uT * 11.0)) * 0.4;
          float st = smoothstep(0.38, 0.9, n);
          float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float fade = pow(1.0 - y, 1.7) * smoothstep(0.0, 0.025, y);
          float a = (0.12 + pow(fres, 1.6) * 0.7) * (0.15 + 1.1 * st) * fade * uK * 0.7 * smoothstep(2.5, 10.0, vD);
          vec3 c = mix(vec3(3.0, 1.25, 0.3), vec3(1.3, 0.24, 0.05), smoothstep(0.0, 0.35, y));
          c = mix(c, vec3(0.45, 0.07, 0.02), smoothstep(0.35, 1.0, y));
          gl_FragColor = vec4(c * a, a);
        }`,
    }));

    // Искры: короткие черты, вылетают с краёв оболочки и уходят назад
    this.ep = new Float32Array(EMB_N * 3);
    this.ev = new Float32Array(EMB_N * 3);
    this.eAge = new Float32Array(EMB_N).fill(9);
    this.eLife = new Float32Array(EMB_N).fill(1);
    this.eNext = 0;
    this.eAcc = 0;
    this.ePos = new Float32Array(EMB_N * 6);
    this.eA = new Float32Array(EMB_N * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.ePos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.eA, 1).setUsage(THREE.DynamicDrawUsage));
    this.embers = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main() { vec3 c = mix(vec3(1.6, 0.2, 0.03), vec3(3.4, 2.4, 1.2), vA); gl_FragColor = vec4(c * vA, vA); }',
    }));

    this.group = [this.shell, this.wake, this.embers];
    for (const m of this.group) {
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = 6;
      scene.add(m);
    }
    this.k = 0;
  }

  hide() {
    this.k = 0;
    this.u.uK.value = 0;
    this.eAge.fill(9);
    for (const m of this.group) m.visible = false;
  }

  // center — середина пары (мир), dir — куда летят, k — накал 0..1, size — размер (1 — двое в обнимку)
  update(dt, center, dir, k, size = 1) {
    this.k += (k - this.k) * Math.min(1, dt * 6);
    this.u.uT.value += dt;
    const on = this.k > 0.01;
    this.shell.visible = this.wake.visible = on;
    _b.copy(dir).negate();
    if (on) {
      const s = size, K = this.k;
      this.u.uK.value = K;
      this.shell.position.copy(center).addScaledVector(dir, 1.8 * s);
      this.shell.quaternion.setFromUnitVectors(Y, _b);
      this.shell.scale.set(3.3 * s, 7.5 * s, 3.3 * s);
      const L = s * (70 + 220 * K);
      this.u.uL.value = L;
      this.wake.position.copy(center).addScaledVector(dir, -1.2 * s);
      this.wake.quaternion.setFromUnitVectors(Y, _b);
      this.wake.scale.set(2.1 * s, L, 2.1 * s);
    }
    this.emberTick(dt, dir, on ? this.k : 0, size);
    this.embers.position.copy(center);
  }

  emberTick(dt, dir, k, s) {
    // Поперечный базис для точек на краю оболочки
    _x.crossVectors(dir, Math.abs(dir.y) < 0.9 ? Y : _z.set(1, 0, 0)).normalize();
    _z.crossVectors(_x, dir);
    this.eAcc += dt * 260 * k;
    while (this.eAcc >= 1) {
      this.eAcc -= 1;
      const i = this.eNext;
      this.eNext = (i + 1) % EMB_N;
      const a = Math.random() * Math.PI * 2, y = 0.12 + Math.random() * 0.5, r = Math.sqrt(y) * 3.3 * s * (0.9 + Math.random() * 0.2);
      const ox = Math.cos(a), oz = Math.sin(a), back = (1.8 - y * 7.5) * s;
      for (let c = 0; c < 3; c++) {
        const ax = c === 0 ? 'x' : c === 1 ? 'y' : 'z';
        const rad = _x[ax] * ox + _z[ax] * oz;
        this.ep[i * 3 + c] = dir[ax] * back + rad * r;
        this.ev[i * 3 + c] = -dir[ax] * (70 + Math.random() * 190) * s + rad * (6 + Math.random() * 26) * s;
      }
      this.eAge[i] = 0;
      this.eLife[i] = 0.25 + Math.random() * 0.7;
    }
    let any = false;
    for (let i = 0; i < EMB_N; i++) {
      const o = i * 6, p = i * 3;
      this.eAge[i] += dt;
      const f = 1 - this.eAge[i] / this.eLife[i];
      if (f <= 0) { this.eA[i * 2] = this.eA[i * 2 + 1] = 0; continue; }
      any = true;
      for (let c = 0; c < 3; c++) {
        this.ep[p + c] += this.ev[p + c] * dt;
        this.ePos[o + c] = this.ep[p + c];
        this.ePos[o + 3 + c] = this.ep[p + c] - this.ev[p + c] * 0.035;
      }
      this.eA[i * 2] = f * f;
      this.eA[i * 2 + 1] = 0;
    }
    this.embers.visible = any;
    if (!any) return;
    this.embers.geometry.attributes.position.needsUpdate = true;
    this.embers.geometry.attributes.aA.needsUpdate = true;
  }
}
