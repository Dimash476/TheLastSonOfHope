import * as THREE from 'three';
import { glowSprite } from './props.js';

// Реквизит главы 1 «Падение» (docs/story.md, раздел 6): пассажирский лайнер с горящим двигателем и чёрным
// дымом, вышка спасателей, лодка, ниша с костюмом, брезент над капсулой и подвал маяка.
// Лайнер — свой, процедурный (~38 м): фюзеляж с ливреей несуществующей авиакомпании «Взморье», стреловидные
// крылья, два двигателя, отрываемый закрылок, двери и надувные трапы. Оси лайнера: нос — +Z, верх — +Y,
// левый борт (port) — +X. Дым и огонь — свои частицы-билборды в мировых координатах: лайнер летит, а клубы
// остаются висеть в небе, и след тянется за ним через всё небо.

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const R = 1.95;                 // радиус фюзеляжа
export const LINER_R = R;

// ---------------------------------------------------------------- частицы: дым и огонь
// Клубы — квадраты, развёрнутые к камере в вершинном шейдере; дым — обычное смешение, огонь — сложение
const PUFF_V = `
  attribute vec3 aPos; attribute vec4 aData; attribute vec3 aCol;
  varying vec2 vUv; varying float vA; varying float vSeed; varying vec3 vCol;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv; vA = aData.y; vSeed = aData.z; vCol = aCol;
    float a = aData.w;
    vec2 c = position.xy;
    vec2 r = vec2(c.x * cos(a) - c.y * sin(a), c.x * sin(a) + c.y * cos(a));
    vec4 mvPosition = modelViewMatrix * vec4(aPos, 1.0);
    mvPosition.xy += r * aData.x;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const PUFF_F = `
  uniform float uAdd;
  varying vec2 vUv; varying float vA; varying float vSeed; varying vec3 vCol;
  #include <fog_pars_fragment>
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    vec2 q = p * 3.2 + vSeed * 17.0;
    float k = 0.55 * n(q) + 0.3 * n(q * 2.1 + 3.0) + 0.15 * n(q * 4.3 - 1.0);
    float a = smoothstep(1.0, 0.15, r + (k - 0.5) * 0.55) * vA;
    if (a < 0.004) discard;
    vec3 col = vCol * (0.8 + 0.4 * k);
    gl_FragColor = vec4(col * mix(1.0, a, uAdd), a);
    #include <fog_fragment>
  }`;

export class Puffs {
  // kind: 'smoke' | 'fire' | 'spray' (брызги: белые, падают) | 'dust' (пыль планеты цвета tint, медленно оседает)
  constructor(scene, kind = 'smoke', max = 700) {
    this.kind = kind;
    this.tint = new THREE.Color(0.5, 0.48, 0.46);
    this.max = max;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);   // размер, прозрачность, зерно, поворот
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    for (const a of [this.aPos, this.aData, this.aCol]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aData', this.aData);
    geo.setAttribute('aCol', this.aCol);
    geo.instanceCount = 0;
    const add = kind === 'fire';
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uAdd: { value: add ? 1 : 0 } }]),
      vertexShader: PUFF_V, fragmentShader: PUFF_F, fog: true,
      transparent: true, depthWrite: false, toneMapped: !add,
      blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = add ? 6 : 5;
    scene.add(this.mesh);
    this.p = [];               // живые клубы
  }

  // Клуб: где, скорость, жизнь, размер от и до
  emit(pos, vel, life, s0, s1, alpha = 1) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({ x: pos.x, y: pos.y, z: pos.z, vx: vel.x, vy: vel.y, vz: vel.z, t: 0, life, s0, s1, alpha, seed: Math.random(), rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.4 });
  }

  clear() { this.p.length = 0; this.mesh.geometry.instanceCount = 0; }

  update(dt) {
    const P = this.p, fire = this.kind === 'fire', spray = this.kind === 'spray', dust = this.kind === 'dust';
    let w = 0;
    for (let i = 0; i < P.length; i++) {
      const c = P[i];
      c.t += dt;
      if (c.t >= c.life) continue;
      // Скорость гаснет: огонь сносит назад и вверх, дым медленно расплывается и поднимается
      const drag = Math.exp(-(fire ? 1.5 : spray ? 0.6 : dust ? 0.9 : 0.35) * dt);
      c.vx *= drag; c.vy = c.vy * drag + (fire ? 3 : spray ? -9.8 : dust ? -0.8 : 0.25) * dt; c.vz *= drag;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rot += c.spin * dt;
      const k = c.t / c.life;
      const size = c.s0 + (c.s1 - c.s0) * (1 - (1 - k) * (1 - k));
      let a, r, g, b;
      if (fire) {
        // Белый — жёлтый — оранжевый — тёмно-красный
        a = c.alpha * Math.min(1, c.t * 12) * (1 - k) * (1 - k);
        r = 2.6 - 0.6 * k; g = 1.7 * (1 - k) + 0.25; b = 0.7 * (1 - k * 1.6);
      } else if (dust) {
        a = c.alpha * Math.min(1, c.t * 5) * (1 - k) * (1 - 0.4 * k);
        r = this.tint.r; g = this.tint.g; b = this.tint.b;
      } else if (spray) {
        // Белая вода: плотная у вылета, тает в пыль
        a = c.alpha * Math.min(1, c.t * 8) * (1 - k) * (1 - 0.5 * k);
        r = 0.86; g = 0.9; b = 0.93;
      } else {
        // Чёрный у двигателя, к краям следа — серее и прозрачнее
        a = c.alpha * Math.min(1, c.t * 2.2) * (1 - k) * (0.95 - 0.35 * k);
        const v = 0.035 + 0.12 * k;
        r = v * 1.04; g = v; b = v * 0.96;
        // Свежий дым у огня подсвечен снизу
        if (c.t < 0.6) { const e = 1 - c.t / 0.6; r += 0.35 * e; g += 0.12 * e; }
      }
      const o3 = w * 3, o4 = w * 4;
      this.aPos.array[o3] = c.x; this.aPos.array[o3 + 1] = c.y; this.aPos.array[o3 + 2] = c.z;
      this.aData.array[o4] = size; this.aData.array[o4 + 1] = Math.max(0, a); this.aData.array[o4 + 2] = c.seed; this.aData.array[o4 + 3] = c.rot;
      this.aCol.array[o3] = r; this.aCol.array[o3 + 1] = g; this.aCol.array[o3 + 2] = Math.max(0, b);
      if (w !== i) P[w] = c;
      w++;
    }
    P.length = w;
    this.mesh.geometry.instanceCount = w;
    for (const a of [this.aPos, this.aData, this.aCol]) a.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- лайнер
// Ливрея фюзеляжа: холст 2048×512, по ширине — длина (хвост слева, нос справа), по высоте — угол вокруг оси
// (0 — верх, 0,25 — левый борт, 0,5 — низ, 0,75 — правый). flipY выключен: строка холста = угол
function liveryTexture() {
  const W = 2048, H = 512, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const zu = (z) => ((z + 19) / 38) * W, vy = (v) => v * H;
  g.fillStyle = '#f2f3f1';
  g.fillRect(0, 0, W, H);
  // Брюхо — светло-серое
  g.fillStyle = '#c4c8cc';
  g.fillRect(0, vy(0.33), W, vy(0.34));
  // Полосы ливреи под окнами: морская синь и тонкая бирюза, к носу сходят вниз
  for (const [v0, s] of [[0.245, 1], [0.755, -1]]) {
    g.fillStyle = '#123a6b';
    g.beginPath();
    g.moveTo(0, vy(v0)); g.lineTo(W, vy(v0 + s * 0.03)); g.lineTo(W, vy(v0 + s * 0.06)); g.lineTo(0, vy(v0 + s * 0.035));
    g.closePath(); g.fill();
    g.fillStyle = '#2fa7b4';
    g.fillRect(0, vy(v0 + s * 0.045) - 2, W, 4);
  }
  // Окна: ряд скруглённых тёмных «капель» по обоим бортам
  g.fillStyle = '#20262c';
  for (let z = -12.4; z < 11.6; z += 0.53) {
    if (Math.abs(z - 0.6) < 0.5 || Math.abs(z + 0.4) < 0.3) continue;   // аварийные выходы над крылом
    for (const v of [0.205, 0.795]) {
      const x = zu(z), y = vy(v);
      g.beginPath();
      g.ellipse(x, y, 5.5, 8, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Двери и аварийные выходы: контуры
  g.strokeStyle = 'rgba(60,64,70,0.9)';
  g.lineWidth = 2.5;
  for (const [z, w, h] of [[12.2, 0.95, 0.12], [-14.3, 0.85, 0.11], [0.6, 0.55, 0.06], [-0.4, 0.55, 0.06]]) {
    for (const v of [0.215, 0.785]) {
      const x = zu(z), y = vy(v);
      g.beginPath();
      g.roundRect(x - (w / 38) * W / 2, y - vy(h) / 2, (w / 38) * W, vy(h), 6);
      g.stroke();
    }
  }
  // Кабина пилотов: тёмные стёкла у носа сверху
  g.fillStyle = '#1a2026';
  for (const [v0, v1] of [[0.06, 0.18], [0.82, 0.94]]) {
    g.beginPath();
    g.moveTo(zu(15.2), vy(v0 + 0.03)); g.lineTo(zu(16.6), vy(v0)); g.lineTo(zu(16.6), vy(v1)); g.lineTo(zu(15.2), vy(v1 - 0.02));
    g.closePath(); g.fill();
  }
  g.fillRect(zu(16.6), vy(0.94), zu(17.2) - zu(16.6), vy(0.12));
  g.fillRect(zu(16.6), 0, zu(17.2) - zu(16.6), vy(0.06));
  // Название: на левом борту холст повёрнут на 180°
  const word = (v, sx, sy) => {
    g.save();
    g.translate(zu(5.5), vy(v));
    g.scale(sx, sy);
    g.font = 'bold 46px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#123a6b';
    g.fillText('ВЗМОРЬЕ', 0, 0);
    g.restore();
  };
  word(0.135, 1, 1);
  word(0.865, -1, -1);
  // Грязь и копоть: лёгкие пятна
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(90,90,90,${0.02 + Math.random() * 0.04})`;
    g.fillRect(Math.random() * W, Math.random() * H, 6 + Math.random() * 40, 2 + Math.random() * 6);
  }
  const t = new THREE.CanvasTexture(cv);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Киль: тёмно-синий с белой волной и золотым солнцем (свой знак «Взморья»)
function finTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#123a6b';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#e8b54a';
  g.beginPath(); g.arc(300, 230, 70, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f2f3f1';
  g.beginPath();
  g.moveTo(0, 360);
  for (let x = 0; x <= 512; x += 8) g.lineTo(x, 330 + Math.sin(x * 0.02) * 26);
  g.lineTo(512, 400); g.lineTo(0, 400); g.closePath(); g.fill();
  g.fillStyle = '#2fa7b4';
  g.fillRect(0, 400, 512, 18);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Фюзеляж: кольца по длине, радиус и подъём оси (хвост задран вверх, нос чуть опущен)
function fuselageGeo() {
  const nS = 32, nZ = 72, pos = [], uv = [], idx = [];
  for (let i = 0; i <= nZ; i++) {
    const z = -19 + (38 * i) / nZ;
    let r = R, cy = 0;
    if (z > 12.6) { const t = (z - 12.6) / 6.4; r = R * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2))); cy = -0.42 * t * t; }
    if (z < -7.5) { const t = (-7.5 - z) / 11.5; r = R * (1 - 0.84 * Math.pow(t, 1.25)); cy = 1.3 * Math.pow(t, 1.6); }
    r = Math.max(r, 0.02);
    for (let j = 0; j <= nS; j++) {
      const a = (j / nS) * Math.PI * 2;
      // Брюхо чуть площе
      const sy = Math.cos(a) < 0 ? 0.94 : 1;
      pos.push(Math.sin(a) * r, cy + Math.cos(a) * r * sy, z);
      uv.push(i / nZ, j / nS);
    }
  }
  for (let i = 0; i < nZ; i++) for (let j = 0; j < nS; j++) {
    const a = i * (nS + 1) + j, b = a + nS + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Крыло по плану: корень и конец (хорда, вынос передней кромки), толщина к концу тоньше
function wingGeo(span, root, tip, sweep, thick) {
  const s = new THREE.Shape();
  s.moveTo(0, root[0]);
  s.lineTo(span, root[0] - sweep);
  s.lineTo(span, root[0] - sweep - tip);
  s.lineTo(0, root[0] - root[1]);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.35, bevelSize: thick * 0.3, bevelSegments: 2, steps: 1 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thick / 2, 0);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) * (1 - 0.6 * Math.max(0, P.getX(i)) / span));
  geo.computeVertexNormals();
  return geo;
}

// Зеркало по X с разворотом треугольников (иначе грани смотрят внутрь)
function mirrorX(src) {
  const geo = src.clone().toNonIndexed();
  geo.scale(-1, 1, 1);
  for (const name of ['position', 'normal', 'uv']) {
    const A = geo.attributes[name];
    if (!A) continue;
    const n = A.itemSize, a = A.array;
    for (let i = 0; i < a.length; i += n * 3) for (let k = 0; k < n; k++) { const t = a[i + n + k]; a[i + n + k] = a[i + 2 * n + k]; a[i + 2 * n + k] = t; }
  }
  geo.computeVertexNormals();
  return geo;
}

export class Liner {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const hull = new THREE.MeshStandardMaterial({ map: liveryTexture(), metalness: 0.35, roughness: 0.38 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 0.4, roughness: 0.42 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, metalness: 0.5, roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.25 });
    this.mats = { hull, white, grey, dark, metal };
    const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
    add(fuselageGeo(), hull);
    // Обтекатель центроплана под брюхом
    add(new THREE.CapsuleGeometry(1.0, 8, 4, 12).rotateX(Math.PI / 2).scale(1.7, 0.55, 1).translate(0, -1.55, 0.2), white);
    // Крылья с поперечным V, законцовки
    const span = 15.2, wing = wingGeo(span, [3.4, 6.4], 1.6, 7.6, 0.5);
    for (const sd of [1, -1]) {
      const w = new THREE.Group();
      w.position.set(sd * 1.5, -1.15, 0);
      w.rotation.z = sd * 0.085;
      add(sd > 0 ? wing : mirrorX(wing), white, w);
      const wl = add(new THREE.BoxGeometry(0.12, 1.6, 1.1).translate(sd * span, 0.75, 3.4 - 7.6 - 0.7), white, w);
      wl.rotation.x = -0.25;
      g.add(w);
      // Двигатель: гондола, воздухозаборник, вентилятор с коком, сопло, пилон
      const e = new THREE.Group();
      e.position.set(sd * 5.6, -1.95 + 0.085 * 5.6 * 0 - 0.1, 1.4);
      add(new THREE.CylinderGeometry(1.0, 0.82, 4.2, 24, 1, true).rotateX(Math.PI / 2), white, e);
      add(new THREE.TorusGeometry(0.98, 0.09, 8, 24).translate(0, 0, 2.1), metal, e);
      const fan = add(new THREE.CircleGeometry(0.95, 24).translate(0, 0, 1.75), dark, e);
      fan.material = dark;
      const spin = new THREE.Group();
      spin.position.z = 1.8;
      add(new THREE.ConeGeometry(0.28, 0.6, 16).rotateX(Math.PI / 2).translate(0, 0, 0.25), metal, spin);
      for (let k = 0; k < 10; k++) {
        const b = add(new THREE.BoxGeometry(0.16, 0.85, 0.04).translate(0, 0.5, 0), grey, spin);
        b.rotation.set(0.0, 0.35, (k / 10) * Math.PI * 2);
      }
      e.add(spin);
      add(new THREE.ConeGeometry(0.55, 1.4, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -2.7), grey, e);
      add(new THREE.BoxGeometry(0.3, 1.1, 3.2).translate(0, 1.0, -0.4), white, e);
      g.add(e);
      if (sd > 0) { this.engL = e; this.spinL = spin; } else { this.engR = e; this.spinR = spin; }
    }
    // Киль и стабилизаторы
    const fs = new THREE.Shape();
    fs.moveTo(-12.6, 1.4); fs.lineTo(-19.3, 1.4); fs.lineTo(-21.1, 8.4); fs.lineTo(-18.6, 8.4); fs.closePath();
    const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 1 });
    finGeo.rotateY(-Math.PI / 2);
    finGeo.translate(0.18, 0, 0);
    const ft = finTexture();
    ft.repeat.set(1 / 8.7, 1 / 7.2);
    ft.offset.set(21.2 / 8.7, -1.3 / 7.2);
    ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
    add(finGeo, new THREE.MeshStandardMaterial({ map: ft, metalness: 0.3, roughness: 0.4 }));
    const stab = wingGeo(5.6, [-15.6, 3.4], 1.3, 2.6, 0.26);
    for (const sd of [1, -1]) {
      const s = add(sd > 0 ? stab : mirrorX(stab), white);
      s.position.set(sd * 0.6, 0.85, 0);
      s.rotation.z = sd * 0.1;
    }
    // Закрылок на задней кромке левого крыла — его Адриан сорвёт первым (кусок можно забрать)
    const fl = this.flap = new THREE.Group();
    const flm = add(new THREE.BoxGeometry(4.6, 0.16, 1.15).translate(2.3, 0, -0.55), white, fl);
    flm.castShadow = true;
    fl.position.set(1.5 + 3.3, -1.15 + 3.3 * 0.085 + 0.05, 3.4 - 6.4 - 3.3 * 0.21);
    fl.rotation.set(0.12, -0.21, 0.085);
    g.add(fl);
    this.flapHome = { p: fl.position.clone(), q: fl.quaternion.clone() };
    // Двери (тёмный проём) и надувные трапы: передняя и задняя левые, выходы над крылом с обеих сторон
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.9 });
    const slideMat = new THREE.MeshStandardMaterial({ color: 0xf2c21a, roughness: 0.55, metalness: 0 });
    this.doors = [];
    for (const [z, w, h, slide, side] of [[12.2, 0.95, 1.9, true, 1], [-14.3, 0.85, 1.8, true, 1], [0.6, 0.55, 1.0, false, 1], [0.6, 0.55, 1.0, false, -1]]) {
      const a = side > 0 ? Math.PI / 2 - 0.42 : -Math.PI / 2 + 0.42;
      const d = new THREE.Mesh(new THREE.PlaneGeometry(w, h), doorMat);
      d.position.set(Math.sin(a) * (R + 0.02), Math.cos(a) * (R + 0.02) - 0.05, z);
      d.lookAt(_a.copy(d.position).multiplyScalar(2).setZ(z));
      d.visible = false;
      g.add(d);
      let sl = null;
      if (slide) {
        // Трап: от порога вниз к воде, раздувается из свёртка
        sl = new THREE.Group();
        sl.position.set(side * (R + 0.1), Math.cos(a) * R - 0.9, z);
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.45, 6.2).translate(0, 0, -3.1), slideMat);
        const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 6.0, 4, 8).rotateX(Math.PI / 2).translate(0, 0.3, -3.1), slideMat);
        for (const x of [-0.75, 0.75]) { const r = rail.clone(); r.position.x = x; sl.add(r); }
        sl.add(body);
        sl.rotation.set(0, side * Math.PI / 2, 0);
        sl.children.forEach((c) => { c.castShadow = true; });
        sl.scale.setScalar(0.001);
        sl.visible = false;
        sl.userData.tilt = 0.55;
        g.add(sl);
      }
      this.doors.push({ d, sl, k: 0, to: 0 });
    }
    // Огонь на правом двигателе: свет и свечение (клубы огня и дыма — в Puffs, в мире)
    this.fireLight = new THREE.PointLight(0xff7a30, 0, 60, 2);
    this.fireLight.position.set(-5.6, -1.6, -1.2);
    g.add(this.fireLight);
    this.fireGlow = glowSprite(new THREE.Color(1.0, 0.5, 0.15), 9, { soft: 0.2 });
    this.fireGlow.position.set(-5.6, -1.9, -2.6);
    this.fireGlow.material.depthWrite = false;
    g.add(this.fireGlow);
    // Точки выброса в осях лайнера: сопло правого двигателя, кромка правого крыла за ним
    this.firePts = [new THREE.Vector3(-5.6, -1.95, -3.2), new THREE.Vector3(-5.0, -1.1, -0.6), new THREE.Vector3(-7.2, -0.95, -2.4), new THREE.Vector3(-4.2, -1.2, -1.6)];
    this.fire = 1;           // 0..1 — сила пожара
    this.engine = 1;         // левый двигатель: обороты 0..1
    this.t = 0;
    g.visible = false;
    scene.add(g);
  }

  // Точка в осях лайнера → мир
  at(v, out = v) { return out.copy(v).applyQuaternion(this.group.quaternion).add(this.group.position); }

  // Вернуть закрылок на место (новый запуск)
  repairFlap() {
    const f = this.flap;
    if (f.parent !== this.group) this.group.add(f);
    f.position.copy(this.flapHome.p);
    f.quaternion.copy(this.flapHome.q);
    f.scale.set(1, 1, 1);
    f.visible = true;
  }

  // Двери: открыть (трап раздувается за ~2 с)
  open(i) { const D = this.doors[i]; if (D) D.to = 1; }
  resetDoors() { for (const D of this.doors) { D.to = D.k = 0; D.d.visible = false; if (D.sl) { D.sl.visible = false; D.sl.scale.setScalar(0.001); } } }

  update(dt) {
    this.t += dt;
    this.spinL.rotation.z += dt * 40 * this.engine;
    // Правый — заглох и горит: вентилятор едва проворачивается потоком
    this.spinR.rotation.z += dt * 2.5;
    const f = this.fire, fl = 0.75 + 0.25 * Math.sin(this.t * 23) * Math.sin(this.t * 7.3 + 1);
    // flare — вспышка пожара в провал (погоня, глава 1)
    this.fireLight.intensity = 60 * f * fl * (1 + 1.5 * (this.flare || 0));
    this.fireGlow.material.opacity = Math.min(1, f * (0.7 + 0.3 * fl));
    this.fireGlow.visible = f > 0.01;
    for (const D of this.doors) {
      D.k += (D.to - D.k) * Math.min(1, dt * 1.6);
      D.d.visible = D.k > 0.05;
      if (D.sl) {
        const k = THREE.MathUtils.smoothstep(D.k, 0.1, 0.95);
        D.sl.visible = k > 0.01;
        D.sl.scale.set(0.3 + 0.7 * k, 0.2 + 0.8 * k, Math.max(0.001, k));
        D.sl.rotation.x = D.sl.userData.tilt * k;
      }
    }
  }

  // Огонь и дым за кадр: клубы выходят из сопла и кромки, получают часть скорости лайнера
  emit(dt, vel, smoke, flames, k = 1) {
    if (!this.group.visible || this.fire <= 0.01) return;
    this.smokeAcc = (this.smokeAcc || 0) + dt * 14 * k;
    this.fireAcc = (this.fireAcc || 0) + dt * 70 * k * this.fire;
    while (this.fireAcc >= 1) {
      this.fireAcc -= 1;
      const p = this.at(_c.copy(this.firePts[(Math.random() * this.firePts.length) | 0]).add(_b.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.8)));
      _d.copy(vel).multiplyScalar(0.55).add(_b.set((Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4));
      flames.emit(p, _d, 0.22 + Math.random() * 0.25, 1.4 + Math.random(), 3.5 + Math.random() * 3, 0.9);
    }
    while (this.smokeAcc >= 1) {
      this.smokeAcc -= 1;
      const p = this.at(_c.copy(this.firePts[0]).add(_b.set((Math.random() - 0.5) * 1.5, (Math.random() - 0.5), -2 - Math.random() * 3)));
      _d.copy(vel).multiplyScalar(0.25).add(_b.set((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3));
      smoke.emit(p, _d, 26 + Math.random() * 10, 5 + Math.random() * 3, 55 + Math.random() * 35, 0.92);
    }
  }
}

// Рваный кусок обшивки в ладони: смятый лист алюминия
export function tornSheet() {
  const geo = new THREE.PlaneGeometry(0.55, 0.4, 8, 6);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i);
    P.setZ(i, (Math.random() - 0.5) * 0.08 + Math.sin(x * 14) * 0.03 + Math.sin(y * 19 + x * 5) * 0.025);
    // Рваный край — неровный контур
    if (Math.abs(x) > 0.24 || Math.abs(y) > 0.17) { P.setX(i, x * (0.8 + Math.random() * 0.25)); P.setY(i, y * (0.8 + Math.random() * 0.25)); }
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd8dade, metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide }));
  m.visible = false;
  return m;
}

// ---------------------------------------------------------------- берег
// Вышка спасателей: сваи, площадка, будка с навесом, лестница, флаг; на крюке — латунный фонарь из пролога
export class Tower {
  constructor(scene, lantern) {
    const g = this.group = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.85 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.7 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc23224, roughness: 0.6 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) add(new THREE.BoxGeometry(0.2, 3.2, 0.2), wood, x, 1.6, z);
    // Раскосы
    for (const s of [-1, 1]) { const b = add(new THREE.BoxGeometry(0.08, 3.6, 0.08), wood, s * 1.3, 1.6, 0); b.rotation.x = 0.75; }
    add(new THREE.BoxGeometry(3.2, 0.16, 3.2), wood, 0, 3.25, 0);
    // Будка: стенки по пояс спереди, сплошные сзади, навес
    add(new THREE.BoxGeometry(3.0, 2.2, 0.1), paint, 0, 4.4, -1.45);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, 2.2, 2.0), paint, s * 1.45, 4.4, -0.45);
    add(new THREE.BoxGeometry(3.0, 0.95, 0.08), red, 0, 3.8, 1.45);
    add(new THREE.BoxGeometry(0.1, 0.95, 0.9), red, -1.45, 3.8, 1.0);
    add(new THREE.BoxGeometry(0.1, 0.95, 0.9), red, 1.45, 3.8, 1.0);
    const roof = add(new THREE.BoxGeometry(3.6, 0.12, 3.8), red, 0, 5.65, 0.1);
    roof.rotation.x = -0.12;
    for (const [x, z] of [[-1.45, 1.45], [1.45, 1.45]]) add(new THREE.BoxGeometry(0.1, 2.3, 0.1), wood, x, 4.5, z);
    // Буквы-крест: белый крест на красном щите
    add(new THREE.BoxGeometry(0.5, 0.14, 0.02), paint, 0, 3.85, 1.5);
    add(new THREE.BoxGeometry(0.14, 0.5, 0.02), paint, 0, 3.85, 1.5);
    // Лестница
    const lad = new THREE.Group();
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.8, 0.07), wood); r.position.x = s * 0.35; lad.add(r); }
    for (let k = 0; k < 10; k++) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.08), wood); r.position.y = -1.7 + k * 0.36; lad.add(r); }
    lad.position.set(0.6, 1.7, 2.3);
    lad.rotation.x = -0.4;
    g.add(lad);
    // Флаг на шесте
    add(new THREE.CylinderGeometry(0.03, 0.03, 3, 6), wood, 1.5, 7.1, -1.5);
    this.flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55, 8, 3), new THREE.MeshStandardMaterial({ color: 0xd23a28, side: THREE.DoubleSide, roughness: 0.7 }));
    this.flag.position.set(1.95, 8.25, -1.5);
    g.add(this.flag);
    this.flagBase = Float32Array.from(this.flag.geometry.attributes.position.array);
    // Стол с рацией
    add(new THREE.BoxGeometry(1.2, 0.08, 0.6), wood, -0.6, 4.25, -1.05);
    const radio = add(new THREE.BoxGeometry(0.32, 0.18, 0.16), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5 }), -0.85, 4.38, -1.1);
    this.radio = radio;
    this.radioLed = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 4), new THREE.MeshBasicMaterial({ color: 0x40ff60, toneMapped: false }));
    this.radioLed.position.set(-0.75, 4.42, -1.01);
    g.add(this.radioLed);
    // Крюк и фонарь (тот самый): свет днём не нужен
    add(new THREE.BoxGeometry(0.03, 0.25, 0.03), new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8, roughness: 0.4 }), 1.1, 5.35, 0.9);
    this.lantern = lantern;
    if (lantern) {
      if (lantern.userData.light) lantern.remove(lantern.userData.light);
      lantern.userData.glass.material = new THREE.MeshStandardMaterial({ color: 0xd8c8a0, transparent: true, opacity: 0.5, roughness: 0.1, metalness: 0.2 });
      lantern.position.set(1.1, 5.05, 0.9);
      lantern.visible = true;
      g.add(lantern);
    }
    this.t = 0;
    g.visible = false;
    scene.add(g);
  }

  // Флаг на ветру, мигает огонёк рации
  update(dt, wind = 1) {
    this.t += dt;
    const P = this.flag.geometry.attributes.position, B = this.flagBase;
    for (let i = 0; i < P.count; i++) {
      const x = B[i * 3] + 0.45;
      P.setZ(i, Math.sin(this.t * 6 * wind - x * 5) * 0.08 * x * wind);
    }
    P.needsUpdate = true;
    this.flag.geometry.computeVertexNormals();
    this.radioLed.material.color.setRGB(0.25, 1, 0.38).multiplyScalar(0.5 + 0.5 * Math.sin(this.t * 3));
  }
}

// Лодка: белый корпус с синей полосой, банки, вёсла
export function makeBoat(color = 0xf0eee8) {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), hullMat);
  hull.scale.set(0.85, 0.55, 2.4);
  hull.position.y = 0.55;
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 4, 32), new THREE.MeshStandardMaterial({ color: 0x1d5f9a, roughness: 0.5 }));
  stripe.rotation.x = Math.PI / 2;
  stripe.scale.set(0.86, 2.42, 1);
  stripe.position.y = 0.52;
  g.add(hull, stripe);
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.8 });
  for (const z of [-0.9, 0.2, 1.2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.28), wood); b.position.set(0, 0.42, z); g.add(b); }
  for (const s of [-1, 1]) { const o = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 2.4), wood); o.position.set(s * 0.55, 0.5, 0.1); o.rotation.y = s * 0.12; g.add(o); }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.visible = false;
  return g;
}

// Моторная лодка спасателей: оранжевая, с мигалкой
export function makeRescueBoat() {
  const g = makeBoat(0xe8641e);
  g.scale.set(1.25, 1.2, 1.35);
  const motor = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.6, 0.3), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 }));
  motor.position.set(0, 0.75, -2.35);
  g.add(motor);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0x4080ff, toneMapped: false }));
  lamp.position.set(0, 1.25, 0.6);
  g.add(lamp);
  g.userData.lamp = lamp;
  return g;
}

// ---------------------------------------------------------------- подвал маяка
// Круглый каменный подвал под маяком, глубоко под скалой: свод, винтовая лестница вверх, полки,
// канаты, верстак; в углу — большое под брезентом (капсула: видна только форма), в стене — ниша с костюмом
function stoneTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#5a5248';
  g.fillRect(0, 0, 512, 256);
  for (let y = 0; y < 256; y += 32) {
    const off = (y / 32) % 2 ? 0 : 28;
    for (let x = -off; x < 512; x += 56) {
      const t = 70 + Math.random() * 30;
      g.fillStyle = `rgb(${t + 10},${t + 4},${t - 6})`;
      g.fillRect(x + 2, y + 2, 52, 28);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Basement {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const stone = stoneTexture();
    const wallTex = stone.clone(); wallTex.repeat.set(5, 1.4); wallTex.needsUpdate = true;
    const floorTex = stone.clone(); floorTex.repeat.set(3, 3); floorTex.needsUpdate = true;
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, side: THREE.BackSide });
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9, color: 0x9a9088 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6a4e34, roughness: 0.85 });
    const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    const RAD = 6.2, HGT = 3.6;
    add(new THREE.CylinderGeometry(RAD, RAD, HGT, 32, 1, true), wallMat, 0, HGT / 2, 0).castShadow = false;
    add(new THREE.CircleGeometry(RAD, 32).rotateX(-Math.PI / 2), floorMat, 0, 0, 0);
    const ceil = add(new THREE.CircleGeometry(RAD, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }), 0, HGT, 0);
    ceil.castShadow = false;
    // Балки свода
    for (let k = 0; k < 4; k++) { const b = add(new THREE.BoxGeometry(RAD * 2, 0.3, 0.3), wood, 0, HGT - 0.15, 0); b.rotation.y = (k * Math.PI) / 4; }
    // Винтовая лестница вверх у стены (проём в своде над ней)
    for (let k = 0; k < 14; k++) {
      const a = -0.3 + k * 0.28, r = RAD - 1.0;
      const s = add(new THREE.BoxGeometry(1.5, 0.12, 0.6), wood, Math.cos(a) * r, 0.25 + k * 0.26, Math.sin(a) * r);
      s.rotation.y = -a;
    }
    // Полки с банками и инструментом, канаты, верстак
    for (const a of [2.2, 2.9]) {
      const sh = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        add(new THREE.BoxGeometry(1.6, 0.05, 0.4), wood, 0, 0.6 + k * 0.7, 0, sh);
        for (let j = 0; j < 5; j++) add(new THREE.CylinderGeometry(0.07, 0.07, 0.2 + Math.random() * 0.15, 8), new THREE.MeshStandardMaterial({ color: [0x3a5a40, 0x5a4a30, 0x404858][j % 3], roughness: 0.4 }), -0.6 + j * 0.3, 0.75 + k * 0.7, 0, sh);
      }
      sh.position.set(Math.cos(a) * (RAD - 0.3), 0, Math.sin(a) * (RAD - 0.3));
      sh.rotation.y = -a + Math.PI / 2;
      g.add(sh);
    }
    const coil = add(new THREE.TorusGeometry(0.4, 0.08, 6, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a8058, roughness: 0.9 }), Math.cos(3.6) * 5.3, 0.1, Math.sin(3.6) * 5.3);
    coil.scale.y = 2.5;
    const bench = new THREE.Group();
    add(new THREE.BoxGeometry(2.2, 0.1, 0.8), wood, 0, 0.9, 0, bench);
    for (const [x, z] of [[-1, -0.3], [1, -0.3], [-1, 0.3], [1, 0.3]]) add(new THREE.BoxGeometry(0.08, 0.9, 0.08), wood, x, 0.45, z, bench);
    add(new THREE.BoxGeometry(0.4, 0.25, 0.3), new THREE.MeshStandardMaterial({ color: 0x40362c }), 0.5, 1.07, 0, bench);
    bench.position.set(Math.cos(4.3) * 5.4, 0, Math.sin(4.3) * 5.4);
    bench.rotation.y = -4.3 + Math.PI / 2;
    g.add(bench);
    // Брезент над капсулой: ткань, наброшенная на продолговатую форму
    const tg = new THREE.PlaneGeometry(3.4, 2.6, 30, 24);
    tg.rotateX(-Math.PI / 2);
    const TP = tg.attributes.position;
    for (let i = 0; i < TP.count; i++) {
      const x = TP.getX(i), z = TP.getZ(i);
      const e = (x / 1.15) ** 2 + (z / 0.72) ** 2;
      const top = e < 1 ? 0.78 * Math.sqrt(1 - e) : 0;
      const fall = Math.max(0, Math.sqrt(e) - 1) * 0.9;
      TP.setY(i, Math.max(0.02, top + (e < 1 ? 0 : 0.6 * Math.exp(-fall * 3) - 0.15 * fall) + 0.02 * Math.sin(x * 9 + z * 4)));
    }
    tg.computeVertexNormals();
    this.tarp = add(tg, new THREE.MeshStandardMaterial({ color: 0x4a4a32, roughness: 0.95, side: THREE.DoubleSide }), Math.cos(0.9) * 3.9, 0.02, Math.sin(0.9) * 3.9);
    this.tarp.rotation.y = -0.9 + 0.3;
    // Ниша в стене: каменный проём, внутри — тёплый свет и манекен с костюмом (сам манекен ставит глава),
    // спереди — дубовые створки на кованых петлях и засов. Оси ниши: +Z — в подвал, x — поперёк, y — от пола
    const ni = this.niche = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2826, metalness: 0.7, roughness: 0.5 });
    const oak = new THREE.MeshStandardMaterial({ color: 0x5a3e26, roughness: 0.8 });
    const groove = new THREE.MeshStandardMaterial({ color: 0x2e2014, roughness: 0.9 });
    const inner = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.7 });
    const frameTex = stone.clone(); frameTex.repeat.set(0.6, 1.6); frameTex.needsUpdate = true;
    const frameMat = new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.95, color: 0xb0a698 });
    const W = 1.3, H = 2.4, D0 = -0.44, D1 = 0.38;
    // Каменные откосы и перемычка — до самой стены
    for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.26, H + 0.32, 1.2), frameMat, x * (W / 2 + 0.13), (H + 0.32) / 2, -0.12, ni);
    add(new THREE.BoxGeometry(W + 0.52, 0.34, 1.2), frameMat, 0, H + 0.17, -0.12, ni);
    // Короб: задник, бока, потолок, пол, подставка манекена
    add(new THREE.BoxGeometry(W, H, 0.04), inner, 0, H / 2, D0, ni);
    for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.04, H, D1 - D0), inner, x * (W / 2 - 0.02), H / 2, (D0 + D1) / 2, ni);
    add(new THREE.BoxGeometry(W, 0.05, D1 - D0), inner, 0, H - 0.025, (D0 + D1) / 2, ni);
    add(new THREE.BoxGeometry(W, 0.04, D1 - D0), oak, 0, 0.02, (D0 + D1) / 2, ni);
    add(new THREE.CylinderGeometry(0.3, 0.33, 0.06, 28), oak, 0, 0.07, -0.06, ni);
    // Источник света — тёплая полоса под потолком за планкой у кромки (снаружи её не видно) и сияние задника
    const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.95, 0.45), toneMapped: false });
    add(new THREE.BoxGeometry(W - 0.12, 0.03, 0.03), glowM, 0, H - 0.07, D1 - 0.1, ni).castShadow = false;
    add(new THREE.BoxGeometry(W - 0.04, 0.14, 0.025), oak, 0, H - 0.07, D1 - 0.03, ni);
    const gcv = document.createElement('canvas');
    gcv.width = 64; gcv.height = 128;
    const gg = gcv.getContext('2d'), grd = gg.createRadialGradient(32, 52, 2, 32, 60, 100);
    grd.addColorStop(0, 'rgba(255,214,150,1)'); grd.addColorStop(0.5, 'rgba(255,170,90,0.35)'); grd.addColorStop(1, 'rgba(120,70,30,0)');
    gg.fillStyle = grd; gg.fillRect(0, 0, 64, 128);
    const glowTex = new THREE.CanvasTexture(gcv);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    const back = add(new THREE.PlaneGeometry(W - 0.08, H - 0.1), new THREE.MeshBasicMaterial({ map: glowTex, color: new THREE.Color(0.4, 0.4, 0.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 0, H / 2, D0 + 0.03, ni);
    back.castShadow = back.receiveShadow = false;
    // Щель между створками: пока они закрыты, свет пробивается тонкой нитью
    this.seam = add(new THREE.PlaneGeometry(0.03, H - 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.0, 0.9), toneMapped: false }), 0, H / 2, D1 - 0.02, ni);
    this.seam.castShadow = false;
    // Створки: петли у откосов, открываются в подвал; доски, кованые полосы, кольцо
    this.doors = [];
    for (const sd of [-1, 1]) {
      const pv = new THREE.Group();
      pv.position.set(sd * W / 2, 0, D1 + 0.03);
      const dw = W / 2 - 0.009;
      add(new THREE.BoxGeometry(dw, H - 0.04, 0.05), oak, -sd * dw / 2, H / 2, 0, pv);
      for (let k = 1; k < 4; k++) add(new THREE.BoxGeometry(0.008, H - 0.06, 0.054), groove, -sd * k * dw / 4, H / 2, 0, pv);
      for (const y of [0.35, H - 0.35]) add(new THREE.BoxGeometry(dw * 0.8, 0.07, 0.06), iron, -sd * dw * 0.4, y, 0.006, pv);
      const ring = add(new THREE.TorusGeometry(0.05, 0.008, 6, 16), iron, -sd * (dw - 0.1), 1.2, 0.045, pv);
      ring.rotation.x = 0.2;
      ni.add(pv);
      this.doors.push(pv);
    }
    // Засов: на правой створке (её петля — справа, щель — в 0,65 м левее), в закрытом положении заходит на левую
    this.bolt = add(new THREE.BoxGeometry(0.42, 0.04, 0.03), iron, -0.6, 1.32, 0.05, this.doors[1]);
    for (const x of [-0.48, -0.24]) add(new THREE.BoxGeometry(0.03, 0.08, 0.05), iron, x, 1.32, 0.04, this.doors[1]);
    add(new THREE.BoxGeometry(0.03, 0.08, 0.05), iron, 0.1, 1.32, 0.04, this.doors[0]);
    // Луч из ниши: усечённая пирамида от проёма в подвал, пыль в нём. Ширина — по раскрытию створок
    const shaft = this.shaft = new THREE.Group();
    shaft.position.set(0, 0, D1 + 0.06);
    const n0 = [W / 2 - 0.04, 0.04, H - 0.06], n1 = [1.25, -0.2, 2.75], L = 3.2;
    const sv = [], su = [];
    const quad = (a, b, c, d) => { sv.push(...a, ...b, ...c, ...a, ...c, ...d); su.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); };
    const P0 = (x, y) => [x * n0[0], n0[1] + (n0[2] - n0[1]) * y, 0], P1 = (x, y) => [x * n1[0], n1[1] + (n1[2] - n1[1]) * y, L];
    quad(P0(-1, 0), P0(1, 0), P1(1, 0), P1(-1, 0));
    quad(P0(1, 1), P0(-1, 1), P1(-1, 1), P1(1, 1));
    quad(P0(-1, 1), P0(-1, 0), P1(-1, 0), P1(-1, 1));
    quad(P0(1, 0), P0(1, 1), P1(1, 1), P1(1, 0));
    // Середина луча — плоскость вдоль, чтобы объём читался и в лоб
    quad(P0(-1, 0.5), P0(1, 0.5), P1(1, 0.5), P1(-1, 0.5));
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sv, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    this.shaftU = { uK: { value: 0 }, uT: { value: 0 }, uThin: { value: 1 } };
    const shaftM = new THREE.ShaderMaterial({
      uniforms: this.shaftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uK, uT, uThin; varying vec2 vUv; varying vec3 vP;
        void main() {
          float along = clamp(vP.z / ${L.toFixed(1)}, 0.0, 1.0);
          float edge = pow(sin(3.14159 * clamp(vUv.x, 0.0, 1.0)), 0.8);
          float rays = 0.75 + 0.25 * sin(vUv.x * 37.0 + along * 3.0 + uT * 0.3) * sin(vUv.x * 13.0 - uT * 0.17);
          // Пока створки едва разошлись, луч — тонкий и плотный, как нить
          float a = uK * pow(1.0 - along, 1.7 + 2.0 * uThin) * edge * rays * (0.12 + 0.9 * uThin);
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.4) * a, 1.0);
        }`,
    });
    const sm = new THREE.Mesh(sg, shaftM);
    sm.renderOrder = 5;
    sm.frustumCulled = false;
    shaft.add(sm);
    // Пыль: точки в объёме луча, медленно плывут
    const DN = 110;
    this.dust = [];
    for (let i = 0; i < DN; i++) this.dust.push({ x: Math.random() * 2 - 1, y: Math.random(), z: Math.random(), ph: Math.random() * 6.28, sp: 0.3 + Math.random() * 0.7 });
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DN * 3), 3));
    const dcv = document.createElement('canvas');
    dcv.width = dcv.height = 32;
    const dc = dcv.getContext('2d'), dgr = dc.createRadialGradient(16, 16, 0, 16, 16, 16);
    dgr.addColorStop(0, 'rgba(255,255,255,1)'); dgr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); dgr.addColorStop(1, 'rgba(255,255,255,0)');
    dc.fillStyle = dgr; dc.fillRect(0, 0, 32, 32);
    this.dustM = new THREE.PointsMaterial({ size: 0.016, map: new THREE.CanvasTexture(dcv), color: new THREE.Color(1.6, 1.15, 0.7), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.dustPts = new THREE.Points(dg, this.dustM);
    this.dustPts.frustumCulled = false;
    this.dustPts.renderOrder = 6;
    shaft.add(this.dustPts);
    this.shaftDim = { n0, n1, L };
    ni.add(shaft);
    ni.position.set(Math.cos(5.4) * (RAD - 0.62), 0, Math.sin(5.4) * (RAD - 0.62));
    ni.rotation.y = -5.4 - Math.PI / 2;
    g.add(ni);
    // Своего света нет: лампа в мире пересобрала бы шейдеры; ниша светит лампой главы (через гнёзда lights.js)
    this.doorK = this.doorTo = 0;
    this.boltK = this.boltTo = 0;
    this.t = 0;
    this.update(0);
    g.visible = false;
    scene.add(g);
  }

  place(c, yaw = 0) { this.group.position.copy(c); this.group.rotation.y = yaw; this.group.updateMatrixWorld(true); }
  // Точка в осях подвала → мир
  at(x, y, z, out = new THREE.Vector3()) { return this.group.localToWorld(out.set(x, y, z)); }
  nicheAt(x, y, z, out = new THREE.Vector3()) { this.niche.updateMatrixWorld(true); return this.niche.localToWorld(out.set(x, y, z)); }
  // Сколько света из ниши (0 — закрыта, 1 — створки распахнуты): для лампы главы
  get light() { return THREE.MathUtils.smoothstep(this.doorK, 0, 0.55); }
  // Закрыть всё (перед главой)
  shut() { this.doorK = this.doorTo = this.boltK = this.boltTo = 0; this.update(0); }

  update(dt) {
    this.t += dt;
    this.boltK += (this.boltTo - this.boltK) * Math.min(1, dt * 6);
    this.bolt.position.x = -0.6 + this.boltK * 0.32;
    // Створки распахиваются тяжело: сперва нехотя, потом на всю
    this.doorK += (this.doorTo - this.doorK) * Math.min(1, dt * 0.9);
    const a = this.doorK * 1.75;
    this.doors[0].rotation.y = -a;
    this.doors[1].rotation.y = a;
    const k = this.light;
    this.seam.visible = this.doorK < 0.1;
    this.shaft.visible = this.doorK > 0.002;
    if (!this.shaft.visible) return;
    // Луч: сперва нитью по щели, потом во весь проём
    this.shaft.scale.x = 0.02 + 0.98 * THREE.MathUtils.smoothstep(this.doorK, 0, 0.6);
    this.shaftU.uK.value = 0.35 + 0.65 * k;
    this.shaftU.uT.value = this.t;
    this.shaftU.uThin.value = 1 - THREE.MathUtils.smoothstep(this.doorK, 0.03, 0.3);
    this.dustM.opacity = 0.25 + 0.65 * k;
    const { n0, n1, L } = this.shaftDim, arr = this.dustPts.geometry.attributes.position.array;
    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i], z = d.z * 0.85, t = this.t * d.sp * 0.12 + d.ph;
      const hw = n0[0] + (n1[0] - n0[0]) * z, lo = n0[1] + (n1[1] - n0[1]) * z, hi = n0[2] + (n1[2] - n0[2]) * z;
      arr[i * 3] = (d.x + Math.sin(t * 1.3) * 0.08) * hw * 0.85;
      arr[i * 3 + 1] = lo + (hi - lo) * (((d.y + this.t * 0.006 * d.sp) % 1) * 0.9 + 0.05) + Math.sin(t * 2.1) * 0.03;
      arr[i * 3 + 2] = z * L + Math.cos(t) * 0.05;
    }
    this.dustPts.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- стая птиц
// Тёмные «галочки» срываются со склона и уходят кругом; крылья машут
export class Flock {
  constructor(scene, n = 70) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -1, 0.15, -0.3, 0, 0, -0.35, 0, 0, 0, 0, 0, -0.35, 1, 0.15, -0.3], 3));
    geo.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x15130f, side: THREE.DoubleSide }), n);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.n = n;
    this.b = [];
    this.m = new THREE.Matrix4();
    this.s = new THREE.Vector3();
  }

  burst(at, dir) {
    this.b = [];
    for (let i = 0; i < this.n; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2, 0.6 + Math.random(), (Math.random() - 0.5) * 2).normalize().multiplyScalar(9 + Math.random() * 6).addScaledVector(dir, 6);
      this.b.push({ p: at.clone().add(_a.set((Math.random() - 0.5) * 60, Math.random() * 8, (Math.random() - 0.5) * 60)), v, ph: Math.random() * 6, t: -Math.random() * 0.6 });
    }
    this.mesh.visible = true;
  }

  update(dt) {
    if (!this.mesh.visible) return;
    let i = 0;
    for (const B of this.b) {
      B.t += dt;
      if (B.t > 0) {
        B.v.y *= Math.exp(-0.6 * dt);
        B.p.addScaledVector(B.v, dt);
        B.ph += dt * 16;
      }
      _q.setFromUnitVectors(_a.set(0, 0, -1), _b.copy(B.v).normalize());
      const flap = Math.sin(B.ph);
      this.s.set(1.3, 1 + flap * 2.5, 1.3);
      this.m.compose(B.p, _q, this.s);
      this.mesh.setMatrixAt(i++, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  off() { this.mesh.visible = false; this.b = []; }
}

// ---------------------------------------------------------------- съёмка телефоном
// Кадр «с телефона»: мир рисуется в маленькую текстуру с точки на берегу (мутно, как размытое видео)
export class PhoneCam {
  constructor(n = 4, w = 320, h = 180) {
    this.rts = Array.from({ length: n }, () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }));
    this.cam = new THREE.PerspectiveCamera(16, w / h, 1, 20000);
    this.count = 0;
  }

  // Снять кадр i: renderer, сцена, откуда, куда (и небольшой «дрожащий» сдвиг руки)
  shoot(i, renderer, scene, from, look) {
    const rt = this.rts[i];
    if (!rt) return;
    this.cam.position.copy(from);
    this.cam.lookAt(_a.copy(look).add(_b.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, 0)));
    this.cam.rotateZ((Math.random() - 0.5) * 0.06);
    this.cam.updateMatrixWorld(true);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    renderer.setRenderTarget(prev);
    this.count = Math.max(this.count, i + 1);
  }

  dispose() { for (const rt of this.rts) rt.dispose(); }
}

// Экран (телефон или фасад): кадры видео по очереди, зерно и полосы сжатия; сверху — надпись канвасом
const SCREEN_F = `uniform sampler2D uA, uB; uniform float uMix, uT, uK; uniform sampler2D uUI; varying vec2 vUv;
  float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 uv = vUv;
    // Блоки сжатия: кадр чуть «плывёт» квадратами
    vec2 blk = floor(uv * vec2(40.0, 22.0));
    uv += (h(blk + floor(uT * 6.0)) - 0.5) * 0.004;
    vec3 c = mix(texture2D(uA, uv).rgb, texture2D(uB, uv).rgb, uMix);
    c = c / (1.0 + c);                       // свой тонмап: в кадре телефона яркость сжата
    c = pow(c, vec3(0.85));
    c += (h(vUv * 300.0 + uT) - 0.5) * 0.06;
    c *= 0.92 + 0.08 * sin(vUv.y * 360.0 + uT * 3.0);
    vec4 ui = texture2D(uUI, vUv);
    c = mix(c, ui.rgb, ui.a);
    gl_FragColor = vec4(c * uK, 1.0);
  }`;

export class VideoScreen {
  constructor(phone, w, h, ui) {
    const tex = new THREE.CanvasTexture(ui);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.phone = phone;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: phone.rts[0].texture }, uB: { value: phone.rts[0].texture }, uMix: { value: 0 }, uT: { value: 0 }, uK: { value: 1.6 }, uUI: { value: tex } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SCREEN_F, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.mat);
    this.mesh.visible = false;
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    const n = Math.max(1, this.phone.count), f = (this.t * 0.8) % n, i = Math.floor(f), k = f - i;
    const U = this.mat.uniforms;
    U.uA.value = this.phone.rts[i].texture;
    U.uB.value = this.phone.rts[(i + 1) % n].texture;
    U.uMix.value = THREE.MathUtils.smoothstep(k, 0.75, 1);
    U.uT.value = this.t;
  }
}

// Надписи экранов: «запись» телефона и эфир новостей
export function phoneUI() {
  const cv = document.createElement('canvas');
  cv.width = 640; cv.height = 360;
  const g = cv.getContext('2d');
  g.fillStyle = '#ff3030';
  g.beginPath(); g.arc(34, 30, 9, 0, Math.PI * 2); g.fill();
  g.font = 'bold 22px Arial';
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillText('REC  00:47', 52, 38);
  g.font = '18px Arial';
  g.fillText('×6.0', 584, 340);
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 2;
  g.strokeRect(290, 150, 60, 60);
  return cv;
}

export function newsUI() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 576;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgba(160,20,24,0.95)';
  g.fillRect(0, 470, 1024, 56);
  g.fillStyle = 'rgba(10,14,22,0.92)';
  g.fillRect(0, 526, 1024, 50);
  g.font = 'bold 30px Arial';
  g.fillStyle = '#ffffff';
  g.fillText('ЭКСТРЕННО · ЗАЛИВ', 24, 508);
  g.font = '24px Arial';
  g.fillText('Борт 712: все 214 человек живы · Кто был под самолётом?', 24, 560);
  g.fillStyle = 'rgba(160,20,24,0.95)';
  g.fillRect(24, 24, 170, 40);
  g.font = 'bold 22px Arial';
  g.fillStyle = '#fff';
  g.fillText('ПРЯМОЙ ЭФИР', 36, 52);
  g.fillText('ГОРОД FM · ТВ', 820, 52);
  return cv;
}
