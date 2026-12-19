import * as THREE from 'three';
import { WORLD, CITY } from '../config.js';
import { islandHeight, isleShoreAt, isleToWorld, groundHeight, GIANT, BEACH, PIER, pierDeckY, HALF, EAST, LANDMARK, DISTRICTS, RIVER_Z, RIVER_HALF_W } from '../world/layout.js';
import { Personas } from '../xarron/persona.js';
import { glowSprite } from './props.js';
import { GRADES } from './scene.js';
import { Beacon } from './beacon.js';
import { Actor, BODIES, loadFolk, applyPoses, makeLantern } from './actors.js';
import { Puffs, Tower } from './liner.js';

// Глава 2 «Надежда» (docs/story.md, раздел 7). Город узнаёт героя, и он выходит к людям сам, в костюме.
//  I.   Пирс, утро: бумажные звёзды и рисунок девочки на перилах, Мира в прямом эфире, точка в небе,
//       рисунок к небу, касание — толпа шагает назад, девочка, мальчик «никому», вопрос Миры (выбор), рация.
//  II.  День — у игрока: мост (машина падает в реку — R и E), голос страха на мосту (сцена), потом порт
//       и люлька мойщиков в деловом квартале — в разных концах города (W+Q). Проиграть нельзя: беда «держится».
//  III. Вечер на острове: Сэм чинит сеть, «тот, кто может порвать — и разжимает», второй толчок в горах.
//  IV.  Ночь: окна в бумажных звёздах, эфир Миры — «…Надежда», шпиль главной башни, Луна, звезда на груди.
// Люди крупно — персоны (Мира, девочка, мальчик, Сэм, мужчина на мосту), толпа — прохожие people.js.

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const SEA = WORLD.waterLevel ?? -1.5;
const CUES = ['c2-pier', 'c2-day', 'c2-drop', 'c2-lift', 'c2-sam', 'c2-name'];
const WORLD_LAMPS = 12;    // столько же гнёзд, сколько в прологе и главе 1: шейдеры мира не пересобираются
const DROP_R = 150;        // м: ближе к машине на мосту — отбойник рвётся
const GRAB_CRADLE = 9;     // м: R рядом с люлькой — взять её целиком
const IRIS_BROWN = ['vec3(0.1, 0.05, 0.025)', 'vec3(0.22, 0.12, 0.06)'];
const IRIS_GREY = ['vec3(0.2, 0.26, 0.34)', 'vec3(0.36, 0.42, 0.5)'];

// Люди главы крупным планом. Девочка и мальчик — те же, что в главе 1 (на крыле и на пляже)
const FOLK = {
  mira: { sex: 'f', height: 1.68, age: 0.2, skin: [0.46, 0.3, 0.21], hair: [0.025, 0.015, 0.01], brow: [0.03, 0.02, 0.012], style: 'long', hairLen: 0.27, hairFront: 0.7,
    iris: IRIS_BROWN, lips: 0.48, cloth: [0.07, 0.09, 0.17], cloth2: [0.07, 0.09, 0.17], trim: [0.2, 0.21, 0.28], legs: [0.04, 0.045, 0.07], boot: [0.02, 0.02, 0.02], glove: [0.46, 0.3, 0.21] },
  girl: { sex: 'f', height: 1.2, age: 0, skin: [0.5, 0.33, 0.24], hair: [0.12, 0.06, 0.025], style: 'tail', hairFront: 0.68, iris: IRIS_GREY, lips: 0.5,
    cloth: [0.85, 0.42, 0.02], cloth2: [0.85, 0.42, 0.02], trim: [0.75, 0.75, 0.75], legs: [0.06, 0.06, 0.1], boot: [0.6, 0.6, 0.62], glove: [0.5, 0.33, 0.24] },
  boy: { sex: 'm', height: 1.24, age: 0, skin: [0.44, 0.28, 0.19], hair: [0.05, 0.03, 0.015], style: 'crop', hairFront: 0.74, iris: IRIS_BROWN, lips: 0.4,
    cloth: [0.62, 0.42, 0.04], cloth2: [0.62, 0.42, 0.04], trim: [0.7, 0.7, 0.7], legs: [0.04, 0.09, 0.22], boot: [0.44, 0.28, 0.19], glove: [0.44, 0.28, 0.19] },
  // Мужчина на мосту: рабочая куртка, щетина, усталое лицо
  man: { sex: 'm', height: 1.8, age: 0.55, chest: 1.05, skin: [0.45, 0.28, 0.19], hair: [0.1, 0.08, 0.06], style: 'crop', hairFront: 0.82, iris: IRIS_BROWN,
    cloth: [0.12, 0.14, 0.1], cloth2: [0.12, 0.14, 0.1], trim: [0.09, 0.1, 0.075], legs: [0.06, 0.07, 0.1], boot: [0.05, 0.04, 0.03], glove: [0.45, 0.28, 0.19] },
};

// Цвет кадра главы: мягкое утро с моря, золото вечера, синяя ночь с тёплыми окнами
GRADES.c2morning = { shadow: [-0.02, 0.0, 0.05], high: [0.07, 0.04, -0.02], sat: 0.02, contrast: 0.1, grain: 0.03, vig: 0.26, bloom: 0.1 };
GRADES.c2day = { shadow: [-0.03, 0.01, 0.05], high: [0.05, 0.03, -0.02], sat: 0.08, contrast: 0.16, grain: 0.025, vig: 0.24, bloom: 0.03 };
GRADES.c2grey = { shadow: [-0.01, 0.0, 0.03], high: [0.0, 0.0, 0.0], sat: -0.22, contrast: 0.12, grain: 0.035, vig: 0.32, bloom: 0.0 };
GRADES.c2dusk = { shadow: [-0.02, 0.0, 0.055], high: [0.11, 0.05, -0.04], sat: 0.04, contrast: 0.08, grain: 0.035, vig: 0.3, bloom: 0.16 };
GRADES.c2night = { shadow: [-0.03, 0.0, 0.08], high: [0.09, 0.05, -0.02], sat: -0.06, contrast: 0.08, grain: 0.04, vig: 0.36, bloom: 0.2 };

function shoreAt(phi, out = 0) {
  const s = isleShoreAt(phi, out);
  const [x, z] = isleToWorld(s.u, s.v), [x2, z2] = isleToWorld(s.u + s.nu, s.v + s.nv);
  return { p: V(x, SEA, z), n: V(x2 - x, 0, z2 - z).normalize() };
}
const landY = (x, z) => Math.max(SEA + 0.2, islandHeight(x, z) ?? SEA);
const flat = (v) => _d.copy(v).setY(0).normalize();
const hdist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------------------------------------------------------------- бумага
// Детский рисунок: небо, солнце, море, самолёт — и человечек в красном с большой звездой на груди
function drawingTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 360;
  const g = cv.getContext('2d');
  g.fillStyle = '#f4f0e6';
  g.fillRect(0, 0, 512, 360);
  g.lineCap = g.lineJoin = 'round';
  const crayon = (col, w, pts, jitter = 2) => {
    g.strokeStyle = col; g.lineWidth = w;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      pts.forEach(([x, y], i) => { const jx = x + (Math.random() - 0.5) * jitter, jy = y + (Math.random() - 0.5) * jitter; if (i) g.lineTo(jx, jy); else g.moveTo(jx, jy); });
      g.stroke();
    }
  };
  // Небо штрихами, солнце в углу
  for (let i = 0; i < 26; i++) crayon('rgba(70,140,220,0.55)', 7, [[10 + i * 19, 10 + Math.random() * 8], [24 + i * 19, 70 + Math.random() * 12]], 4);
  g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(452, 52, 30, 0, 7); g.fill();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; crayon('#f2b51c', 4, [[452 + Math.cos(a) * 36, 52 + Math.sin(a) * 36], [452 + Math.cos(a) * 52, 52 + Math.sin(a) * 52]]); }
  // Море волнами
  for (let r = 0; r < 4; r++) { const pts = []; for (let x = 0; x <= 512; x += 16) pts.push([x, 300 + r * 14 + Math.sin(x * 0.08 + r) * 5]); crayon('rgba(30,100,190,0.8)', 6, pts, 3); }
  // Самолёт
  crayon('#7a7f88', 6, [[60, 120], [170, 108]]);
  crayon('#7a7f88', 5, [[110, 114], [96, 92]]);
  crayon('#7a7f88', 5, [[110, 114], [128, 138]]);
  crayon('#e85a1a', 4, [[124, 136], [134, 150], [116, 152]]);
  // Человечек в красном: руки в стороны, ноги
  crayon('#c61e22', 18, [[262, 170], [262, 245]], 1);
  crayon('#c61e22', 9, [[262, 182], [212, 160]]);
  crayon('#c61e22', 9, [[262, 182], [312, 160]]);
  crayon('#283048', 9, [[262, 245], [244, 290]]);
  crayon('#283048', 9, [[262, 245], [280, 290]]);
  g.fillStyle = '#e7b48a'; g.beginPath(); g.arc(262, 146, 20, 0, 7); g.fill();
  crayon('#3a2416', 6, [[244, 136], [262, 126], [280, 136]]);
  g.fillStyle = '#2a2a2a'; g.fillRect(254, 142, 3, 3); g.fillRect(267, 142, 3, 3);
  crayon('#2a2a2a', 2, [[255, 154], [262, 158], [269, 154]], 0.5);
  // Звезда на груди — больше, чем надо: главное на рисунке
  g.fillStyle = '#ffd23a'; g.strokeStyle = '#e09a10'; g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 9 : 22; g[i ? 'lineTo' : 'moveTo'](262 + Math.cos(a) * r, 202 + Math.sin(a) * r); }
  g.closePath(); g.fill(); g.stroke();
  // «СПАСИБО» неровными буквами
  g.font = 'bold 34px "Comic Sans MS", "Segoe Print", sans-serif';
  g.fillStyle = '#d0262a';
  'СПАСИБО'.split('').forEach((ch, i) => { g.save(); g.translate(40 + i * 30, 230 + Math.sin(i * 1.7) * 6); g.rotate((Math.random() - 0.5) * 0.25); g.fillText(ch, 0, 0); g.restore(); });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Бумажная звезда: белая, со сгибами от центра к лучам
function paperStarTexture(glow = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 24 : 58; pts.push([64 + Math.cos(a) * r, 66 + Math.sin(a) * r]); }
  if (glow) {
    const gr = g.createRadialGradient(64, 66, 10, 64, 66, 64);
    gr.addColorStop(0, 'rgba(255,220,160,0.55)'); gr.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  g.fillStyle = glow ? '#fff4e0' : '#f6f3ec';
  g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill();
  // Сгибы: светлая и тёмная грань каждого луча
  for (let i = 0; i < 10; i += 2) {
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.beginPath(); g.moveTo(64, 66); g.lineTo(...pts[i]); g.lineTo(...pts[(i + 1) % 10]); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Сетка рыбака на ветру
function netTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.strokeStyle = 'rgba(70,90,80,0.95)';
  g.lineWidth = 2.2;
  for (let i = -256; i < 512; i += 18) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); g.beginPath(); g.moveTo(i, 256); g.lineTo(i + 256, 0); g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1.5);
  return t;
}

// Звёзды в окнах ночью: инстансы на фасадах, светятся сами (своя лампа в каждом окне — нам не нужна).
// Вдали квадрат растёт с расстоянием (uPx): звезда остаётся видимой точкой, а не мерцающей пылью.
// aK — порог проявления: uReveal 0 → 1 зажигает окна одно за другим
const STAR_V = `
  attribute float aK;
  uniform float uReveal, uPx;
  varying vec2 vUv; varying float vA;
  void main() {
    vUv = uv;
    vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float s = max(1.0, distance(c.xyz, cameraPosition) * uPx);
    vA = smoothstep(aK, aK + 0.05, uReveal);
    gl_Position = projectionMatrix * viewMatrix * (modelMatrix * instanceMatrix * vec4(position * s, 1.0));
  }`;
const STAR_F = `
  uniform sampler2D uMap; uniform vec3 uColor;
  varying vec2 vUv; varying float vA;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    float a = t.a * vA;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor * t.rgb, a);
  }`;

class WindowStars {
  constructor(scene, max = 7000) {
    this.max = max;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aK = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    geo.setAttribute('aK', this.aK);
    this.u = { uMap: { value: paperStarTexture(true) }, uReveal: { value: 0 }, uPx: { value: 0.0075 }, uColor: { value: new THREE.Color(1.0, 0.55, 0.16).multiplyScalar(1.6) } };
    // Обычное смешение, не сложение: на белом окне звезда остаётся золотой, а не выгорает в белое
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: STAR_V, fragmentShader: STAR_F, transparent: true, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    this.pts = [];
  }

  // Раскидать по фасадам живых домов вокруг center (radius): окно — на высоте этажа, чуть перед стеклом
  build(city, center, radius) {
    const segs = city.query(center.x - radius, center.z - radius, center.x + radius, center.z + radius, []);
    const out = [];
    for (const s of segs) {
      if (!s.alive || s.type === 'shape' || s.h < 6 || city.buildings[s.b]?.kind !== 'building') continue;
      if (Math.hypot(s.x - center.x, s.z - center.z) > radius) continue;
      const floors = Math.floor(s.h / 3.2);
      const n = Math.min(26, Math.round((s.w + s.d) * floors * 0.02));
      for (let i = 0; i < n; i++) {
        const f = (Math.random() * 4) | 0, sx = f < 2 ? (f ? 1 : -1) : 0, sz = f >= 2 ? (f === 3 ? 1 : -1) : 0;
        const y = s.y0 + 1.6 + Math.floor(Math.random() * floors) * 3.2;
        const p = V(s.x + sx * (s.w / 2 + 0.12) + (sz ? (Math.random() - 0.5) * (s.w - 2) : 0), y, s.z + sz * (s.d / 2 + 0.12) + (sx ? (Math.random() - 0.5) * (s.d - 2) : 0));
        out.push({ p, n: V(sx, 0, sz), k: Math.random() });
      }
    }
    out.sort(() => Math.random() - 0.5);
    this.pts = out.slice(0, this.max);
    this.pts.forEach((q, i) => {
      _q.setFromUnitVectors(_a.set(0, 0, 1), q.n);
      _m.compose(q.p, _q, _b.set(1.2, 1.2, 1.2));
      this.mesh.setMatrixAt(i, _m);
      this.aK.setX(i, q.k * 0.96);
    });
    this.mesh.count = this.pts.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aK.needsUpdate = true;
  }

  // Окно со звездой поближе к точке (для крупного плана)
  nearest(p, maxK = 0.6) {
    let best = null, bd = 1e9;
    for (const q of this.pts) { if (q.k > maxK) continue; const d = q.p.distanceTo(p); if (d < bd) { bd = d; best = q; } }
    return best;
  }
}

// Люлька мойщиков окон: платформа с перилами и моторами, висит на одном тросе; второй оборван
function makeCradle() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.7, roughness: 0.4 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xd9a618, roughness: 0.55 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(4.2, 0.1, 0.8), metal, 0, 0, 0);
  for (const z of [-0.38, 0.38]) { add(new THREE.BoxGeometry(4.2, 0.05, 0.05), yellow, 0, 1.05, z); add(new THREE.BoxGeometry(4.2, 0.04, 0.04), yellow, 0, 0.55, z); }
  for (const x of [-2.08, 0, 2.08]) for (const z of [-0.38, 0.38]) add(new THREE.BoxGeometry(0.05, 1.05, 0.05), yellow, x, 0.52, z);
  for (const x of [-2.25, 2.25]) add(new THREE.BoxGeometry(0.32, 0.5, 0.55), metal, x, 0.3, 0);
  // Ведро и швабра
  add(new THREE.CylinderGeometry(0.16, 0.13, 0.3, 10), new THREE.MeshStandardMaterial({ color: 0x2a6fb8, roughness: 0.6 }), 0.9, 0.2, 0.1);
  g.visible = false;
  return g;
}

export default {
  // Что можно — лестница главы 2 (campaign.js LADDER[2]): W+Q, захват R, действия на E

  async start(C) {
    const S = C.scene, P = C.player, W = C.world;
    const gen = this.gen = (this.gen || 0) + 1, stale = () => this.gen !== gen || C.chapter?.run !== this;
    this.C = C;
    this.P = P;
    this.sfx = C.sfx;
    this.fn = this.fn2 = this.cam = null;
    this.loops = [];
    this.phase = 'intro';
    this.choice = null;
    const scn = C.root;
    const fade = document.getElementById('story-fade');
    fade.style.transition = 'opacity 0.5s ease-in';
    fade.classList.remove('white');
    fade.classList.add('on');
    P.vel.set(0, 0, 0);
    this.hm = { mode: 'hover', at: P.pos.clone() };
    this.drive = (dt) => this.driveHero(dt);
    P.driven = this.drive;
    P.setSkin('suit');
    this.hp = { w: {}, to: {}, rates: {}, t: 0 };
    this.overlay = (j) => applyPoses(j, this.hp.w, this.hp.t);
    P.model.overlay = this.overlay;
    C.score.prepare(CUES);
    this.geo();
    // Реквизит (один раз)
    this.spray ||= new Puffs(scn, 'spray', 500);
    this.smoke ||= new Puffs(scn, 'smoke', 500);
    if (!this.lantern) this.lantern = makeLantern();
    this.tower ||= new Tower(scn, this.lantern);
    this.dust ||= new Beacon(scn);
    this.wstars ||= new WindowStars(scn);
    this.buildPierProps(scn);
    this.buildBridgeProps(scn);
    this.buildIsleProps(scn);
    this.buildStudio(scn);
    if (!this.cradle) { this.cradle = { g: makeCradle(), state: 'off', people: [] }; scn.add(this.cradle.g); this.buildCables(scn); }
    // Тёплый свет города снизу на героя на шпиле (иначе ночью — чёрный силуэт)
    if (!this.spireLamp) { this.spireLamp = new THREE.PointLight(0xffc28a, 0, 16, 2); scn.add(this.spireLamp); }
    this.hazard ||= [0, 1].map(() => { const s = glowSprite(new THREE.Color(1, 0.55, 0.1), 0.9, { soft: 0.2 }); s.visible = false; scn.add(s); return s; });
    this.chestGlow ||= glowSprite(new THREE.Color(1.0, 0.8, 0.42), 0.6, { soft: 0.18 });
    if (!this.chestGlow.parent) scn.add(this.chestGlow);
    this.chestGlow.visible = false;
    this.chestGlow.material.depthTest = false;
    this.chestGlow.renderOrder = 8;
    if (!this.folk) {
      const gltf = await loadFolk();
      if (stale()) return;
      const F = new Personas(scn);
      const mk = (id, body, opts) => new Actor(F.make(gltf.scene, { id, body }), opts);
      this.folk = { sam: mk('samOld', BODIES.samOld), mira: mk('c2mira', FOLK.mira), girl: mk('c2girl', FOLK.girl, { head: 1.22 }), boy: mk('c2boy', FOLK.boy, { head: 1.22 }), man: mk('c2man', FOLK.man) };
    }
    this.resetAll();
    await new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); });
    if (stale()) return;
    // Свет — постоянным числом ламп (как в прологе и главе 1), шейдеры — под чёрным
    const lamps = [];
    for (const r of [this.studio.group, this.spireLamp]) r.traverse((o) => { if (o.isPointLight) lamps.push(o); });
    C.lights.attach([{ scene: scn, point: WORLD_LAMPS, spot: 0 }], lamps);
    const warm = [[scn], [this.pier, scn], [this.flyers, scn], [this.rail, scn], [this.tower.group, scn], [this.isle, scn], [this.studio.group, scn], [this.cradle.g, scn], [this.cables, scn], [this.mic, scn], [this.sheet, scn], [this.hazard[0], scn],
      [this.spray.mesh, scn], [this.smoke.mesh, scn], [this.wstars.mesh, scn], [this.dust.mesh, scn], [this.chestGlow, scn]];
    for (const k in this.folk) warm.push([this.folk[k].group, scn]);
    const vis = [];
    for (const [o] of warm) if (o && o !== scn) { vis.push([o, o.visible]); o.visible = true; }
    await Promise.race([C.warm(warm), new Promise((r) => setTimeout(r, 8000))]);
    for (const [o, v] of vis) o.visible = v;
    if (stale()) return;

    const ok = await S.play(async (S) => {
      S.el.fade.style.transition = 'none';
      S.el.fade.classList.add('on');
      S.setGrade('c2morning', 0);
      await Promise.race([C.score.prepare(CUES.slice(0, 2)), S.wait(4)]);
      await S.card(C.chapter.def.act, C.chapter.def.title, 3.6);
      await this.partPier(S);
    }, { hold: false });
    if (stale() || !ok) return;
    this.startDay();
  },

  // ---------------------------------------------------------------- места
  geo() {
    if (this.E) return;
    const W = this.C.world, city = W.city;
    // Пирс: платформа в конце, толпа лицом к морю
    const x0 = BEACH.x0, pz = PIER.z;
    const deck = (x) => pierDeckY(x);
    // Мост у центра (x = 0): машина пробила отбойник с восточного края, над руслом
    const rz = RIVER_Z, hw = RIVER_HALF_W;
    const carP = V(8.4, 0.05, rz + 4);
    // Люлька: восточная башня «Близнецов» в деловом квартале на западе, восточный фасад
    const wg = DISTRICTS.westgate;
    const tcx = -HALF + (Math.floor((wg.x + HALF) / CITY.block) + 0.5) * CITY.block + 22;
    const tcz = -HALF + (Math.floor((wg.z + HALF) / CITY.block) + 0.5) * CITY.block;
    let faceX = tcx + 13;
    // Проверка по сегментам: фасад — там, где точка перестаёт быть внутри башни
    for (let x = tcx; x < tcx + 30; x += 0.25) { if (!city.segAt(_a.set(x, 150, tcz))) { faceX = x; break; } }
    const hang = V(faceX + 0.9, 150, tcz);
    // Склад в порту: самый широкий невысокий дом у моря южнее пляжа
    let port = null, best = 1e9;
    for (const s of city.segs) {
      if (!s.alive || s.x < EAST - 220 || s.z > 1700 || s.z < -1500 || s.type === 'shape' || city.buildings[s.b]?.kind !== 'building') continue;
      if (s.y0 > 1 || s.h < 7 || s.h > 26 || s.w * s.d < 500) continue;
      const d = Math.abs(s.z - 600);
      if (d < best) { best = d; port = s; }
    }
    // Остров: вышка спасателей — там же, где в главе 1
    const pod = shoreAt(2.85, 0), sea = pod.n.clone(), along = V(0, 0, 0).crossVectors(UP, sea).normalize();
    const at = (a, b, out = new THREE.Vector3()) => { out.copy(pod.p).addScaledVector(along, a).addScaledVector(sea, b); out.y = landY(out.x, out.z); return out; };
    const ringC = shoreAt(2.85, 3).p.addScaledVector(sea, 1050).addScaledVector(along, 650).setY(-45);
    const gDir = V(GIANT.x, 0, GIANT.z).sub(ringC).setY(0).normalize();
    const mt = V(GIANT.x, 0, GIANT.z).addScaledVector(gDir, -3800);
    mt.y = groundHeight(mt.x, mt.z) + 60;
    // Шпиль главной башни
    const lcx = -HALF + (Math.floor((LANDMARK.x + HALF) / CITY.block) + 0.5) * CITY.block;
    const lcz = -HALF + (Math.floor((LANDMARK.z + HALF) / CITY.block) + 0.5) * CITY.block;
    this.E = { x0, pz, deck, rz, hw, carP, hang, faceX, tcz, port, pod: pod.p, sea, along, at, mt, spire: V(lcx, 480, lcz) };
  },

  resetAll() {
    const f = this.folk, scn = this.C.root;
    this.C.indoor = false;
    for (const k in f) { const A = f[k]; A.into(scn); A.show(false); A.clearPoses(99); A.q = null; A.look = null; A.go = null; A.ground = null; A.vel.set(0, 0, 0); A.onStep = null; }
    this.pier.visible = false;
    this.rail.visible = false;
    this.flyers.visible = false;
    this.flyK = null;
    this.tower.group.visible = false;
    this.isle.visible = false;
    this.studio.group.visible = false;
    this.studio.lamp.intensity = this.studio.fill.intensity = 0;
    this.cradle.g.visible = false;
    this.cradle.state = 'off';
    this.cables.visible = false;
    this.wstars.mesh.visible = false;
    this.wstars.u.uReveal.value = 0;
    this.chestGlow.visible = false;
    this.mic.visible = false;
    this.spireLamp.intensity = 0;
    for (const h of this.hazard) h.visible = false;
    this.sheetIn = null;
    this.sheet.visible = false;
    this.spray.clear(); this.smoke.clear();
    this.dust.hide();
    this.extras = [];
    this.bridge = null;
    this.port = null;
    this.day = null;
  },

  // ---------------------------------------------------------------- реквизит
  buildPierProps(scn) {
    if (this.pier) return;
    const E = this.E;
    const g = this.pier = new THREE.Group();
    this.drawTex = drawingTexture();
    const starTex = paperStarTexture(false);
    const paperMat = new THREE.MeshStandardMaterial({ map: this.drawTex, roughness: 0.9, side: THREE.DoubleSide });
    const starMat = this.starMat = new THREE.MeshStandardMaterial({ map: starTex, alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide });
    // Перила платформы и мостков: вдоль них — листы с рисунком и звёзды, у основания — цветы и свечи
    const lines = [];
    const pa = E.x0 + PIER.platFrom, pb = E.x0 + PIER.len, hz = PIER.platW / 2;
    lines.push([V(pa, 0, E.pz - hz), V(pb, 0, E.pz - hz), V(0, 0, -1)], [V(pa, 0, E.pz + hz), V(pb, 0, E.pz + hz), V(0, 0, 1)], [V(pb, 0, E.pz - hz), V(pb, 0, E.pz + hz), V(1, 0, 0)]);
    lines.push([V(E.x0 + 140, 0, E.pz - PIER.w / 2), V(pa, 0, E.pz - PIER.w / 2), V(0, 0, -1)], [V(E.x0 + 140, 0, E.pz + PIER.w / 2), V(pa, 0, E.pz + PIER.w / 2), V(0, 0, 1)]);
    const sheets = [], stars = [], flowers = [];
    for (const [A, B, n] of lines) {
      const len = A.distanceTo(B);
      for (let s = 0.6; s < len; s += 0.9 + Math.random() * 0.8) {
        const p = A.clone().lerp(B, s / len).addScaledVector(n, -0.34);
        p.y = E.deck(p.x);
        const yaw = Math.atan2(n.x, n.z);
        if (Math.random() < 0.45) sheets.push([p.clone().setY(p.y + 0.86 + Math.random() * 0.06), yaw + Math.PI + (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.3]);
        else stars.push([p.clone().setY(p.y + 0.86 + Math.random() * 0.12), yaw + Math.PI + (Math.random() - 0.5) * 0.35, Math.random() * 6.28]);
        if (Math.random() < 0.7) flowers.push(p.clone().addScaledVector(n, -0.25 - Math.random() * 0.4).setY(p.y + 0.06));
      }
    }
    const inst = (geo, mat, list, place) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => { place(it); m.setMatrixAt(i, _m); });
      m.castShadow = false;
      g.add(m);
      return m;
    };
    inst(new THREE.PlaneGeometry(0.42, 0.3), paperMat, sheets, ([p, yaw, roll]) => _m.compose(p, _q.setFromEuler(_e.set(0, yaw, roll)), _b.set(1, 1, 1)));
    inst(new THREE.PlaneGeometry(0.34, 0.34), starMat, stars, ([p, yaw, roll]) => _m.compose(p, _q.setFromEuler(_e.set(0, yaw, roll)), _b.set(1, 1, 1)));
    const fl = inst(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshStandardMaterial({ roughness: 0.7 }), flowers, (p) => _m.compose(p, _q.identity(), _b.set(1, 0.7 + Math.random() * 0.4, 1)));
    const cols = [0xd8202a, 0xf2c230, 0xf4f0ea, 0xe86aa0, 0xff8a2a];
    flowers.forEach((_, i) => fl.setColorAt(i, new THREE.Color(cols[i % cols.length])));
    // Свечи догорели за ночь
    const candles = flowers.filter((_, i) => i % 3 === 0).map((p) => p.clone().addScaledVector(V(1, 0, 0), 0.2).setY(p.y + 0.02));
    inst(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6), new THREE.MeshStandardMaterial({ color: 0xf2ecdc, roughness: 0.6 }), candles, (p) => _m.compose(p, _q.identity(), _b.set(1, 0.5 + Math.random(), 1)));
    // Прожектор телевизионщиков на треноге
    const tri = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, metalness: 0.5, roughness: 0.5 });
    for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.9, 5), dark); const a = i * 2.1; l.position.set(Math.cos(a) * 0.35, 0.9, Math.sin(a) * 0.35); l.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2); tri.add(l); }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.32, 0.3), dark);
    head.position.y = 1.95;
    tri.add(head);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(3), toneMapped: false }));
    lens.position.set(0, 1.95, 0.16);
    tri.add(lens);
    tri.position.set(E.x0 + 358, E.deck(E.x0 + 358), E.pz - 8);
    tri.rotation.y = -0.6;
    g.add(tri);
    // Рисунок в руках девочки
    // Микрофон Миры: ручка, сетка и кубик с логотипом станции
    const mic = this.mic = new THREE.Group();
    const micDark = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.4, roughness: 0.45 });
    mic.add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.2, 10).translate(0, 0.02, 0), micDark));
    mic.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8).translate(0, 0.14, 0), new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.5 })));
    mic.add(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.045).translate(0, 0.085, 0), new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.5 })));
    mic.visible = false;
    scn.add(mic);
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), paperMat);
    this.sheet.visible = false;
    scn.add(this.sheet);
    g.visible = false;
    scn.add(g);
    // Звёзды, сорванные с перил взлётом
    const fly = this.flyers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.34, 0.34), starMat, 60);
    fly.count = 0;
    fly.frustumCulled = false;
    fly.visible = false;
    scn.add(fly);
    this.flyStars = stars;
    this.railSheets = sheets;
    // Отбойник моста — тут же, чтобы весь реквизит грелся вместе
    this.rail = new THREE.Group();
    this.rail.visible = false;
    scn.add(this.rail);
  },

  buildBridgeProps() {
    if (this.railBits) return;
    const E = this.E, g = this.rail;
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.75, roughness: 0.35 });
    const z0 = E.carP.z;
    // Целые отрезки ограждения и рваный кусок над машиной
    for (const [a, b] of [[E.rz - E.hw - 2, z0 - 2.6], [z0 + 2.6, E.rz + E.hw + 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, b - a), steel);
      m.position.set(9.05, 0.75, (a + b) / 2);
      g.add(m);
      for (let z = a; z < b; z += 3) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), steel); post.position.set(9.05, 0.4, z); g.add(post); }
    }
    const bent = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 2.4).translate(0, 0, 1.2), steel);
    bent.position.set(9.05, 0.75, z0 + 2.6);
    bent.rotation.y = 2.4;
    g.add(bent);
    this.railBits = { bent, rest: bent.rotation.y };
  },

  buildIsleProps(scn) {
    if (this.isle) return;
    const E = this.E, g = this.isle = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.9 });
    // Сеть на двух шестах у вышки и два ящика — сесть
    const A = E.at(9, -26), B = E.at(13.5, -27.2);
    for (const p of [A, B]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.0, 6), wood); m.position.copy(p).setY(p.y + 1.0); g.add(m); }
    const len = A.distanceTo(B);
    const netGeo = new THREE.PlaneGeometry(len, 1.5, 16, 6);
    this.net = new THREE.Mesh(netGeo, new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 }));
    this.net.position.copy(A).lerp(B, 0.5).setY((A.y + B.y) / 2 + 1.1);
    this.net.rotation.y = Math.atan2(B.x - A.x, B.z - A.z) - Math.PI / 2;
    this.netBase = Float32Array.from(netGeo.attributes.position.array);
    g.add(this.net);
    this.netA = A; this.netB = B;
    const crate = (p) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.45), wood); m.position.copy(p).setY(p.y + 0.225); m.rotation.y = Math.random(); m.castShadow = m.receiveShadow = true; g.add(m); return p.clone().setY(p.y + 0.45); };
    // Ящики — по эту сторону сети, напротив её середины: Сэм за сетью лицом к сыну
    this.seatA = crate(E.at(10.4, -29.3));
    this.seatB = crate(E.at(11.4, -29.6));
    // Стаканы на столике у вышки: звякнут от толчка
    g.visible = false;
    scn.add(g);
  },

  // Студия «Города FM»: комната с окном во всю стену на ночной город, стол, микрофон, табло «В ЭФИРЕ», письма и рисунки
  buildStudio(scn) {
    if (this.studio) return;
    const g = new THREE.Group();
    const wall = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.9 });
    const foam = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 1 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3324, roughness: 0.6 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; };
    // Пол, потолок, стены (окно — в +Z, во всю стену)
    add(new THREE.BoxGeometry(6, 0.1, 5), wall, 0, -0.05, 0);
    add(new THREE.BoxGeometry(6, 0.1, 5), foam, 0, 3.05, 0);
    add(new THREE.BoxGeometry(6, 3.1, 0.1), foam, 0, 1.5, -2.5);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.1, 3.1, 5), foam, s * 3, 1.5, 0);
    add(new THREE.BoxGeometry(6, 0.7, 0.12), wall, 0, 0.35, 2.5);
    add(new THREE.BoxGeometry(6, 0.3, 0.12), wall, 0, 2.95, 2.5);
    for (const x of [-3, -1, 1, 3]) add(new THREE.BoxGeometry(0.1, 3.1, 0.14), wall, x, 1.5, 2.5);
    const glass = add(new THREE.PlaneGeometry(6, 2.2), new THREE.MeshPhysicalMaterial({ color: 0x9fb0c0, transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0 }), 0, 1.8, 2.48);
    glass.rotation.y = Math.PI;
    // Стол, микрофон на штанге, пульт
    add(new THREE.BoxGeometry(2.0, 0.06, 0.8), wood, 0, 1.05, 0.9);
    add(new THREE.BoxGeometry(0.08, 1.02, 0.6), wood, -0.9, 0.52, 0.9);
    add(new THREE.BoxGeometry(0.08, 1.02, 0.6), wood, 0.9, 0.52, 0.9);
    add(new THREE.BoxGeometry(0.8, 0.07, 0.36), new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.4 }), 0.45, 1.11, 0.85);
    const micM = new THREE.MeshStandardMaterial({ color: 0x222326, metalness: 0.6, roughness: 0.35 });
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), micM, -0.1, 1.33, 0.75).rotation.x = 0.5;
    add(new THREE.CylinderGeometry(0.04, 0.035, 0.15, 12), micM, -0.1, 1.55, 0.62).rotation.x = 1.2;
    // Письма и рисунки стопкой
    const pmat = new THREE.MeshStandardMaterial({ map: this.drawTex, roughness: 0.9 });
    for (let i = 0; i < 5; i++) { const p = add(new THREE.PlaneGeometry(0.3, 0.21), i < 2 ? pmat : new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.9 }), -0.55 + i * 0.07, 1.085 + i * 0.002, 1.0 + (i % 2) * 0.05); p.rotation.set(-Math.PI / 2, 0, (Math.random() - 0.5) * 0.6); }
    // Табло «В ЭФИРЕ»
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const c2 = cv.getContext('2d'); c2.fillStyle = '#300'; c2.fillRect(0, 0, 256, 64); c2.fillStyle = '#ff3a2a'; c2.font = 'bold 40px sans-serif'; c2.textAlign = 'center'; c2.fillText('В ЭФИРЕ', 128, 46);
    const air = new THREE.CanvasTexture(cv); air.colorSpace = THREE.SRGBColorSpace;
    const sign = add(new THREE.PlaneGeometry(0.8, 0.2), new THREE.MeshBasicMaterial({ map: air, toneMapped: false, color: new THREE.Color(2, 2, 2) }), -1.8, 2.5, -2.44);
    sign.rotation.y = 0;
    // Тёплая лампа спереди-сбоку от Миры и слабый заполняющий
    const lamp = new THREE.PointLight(0xffc68a, 0, 7, 2);
    lamp.position.set(0.8, 2.2, -0.9);
    g.add(lamp);
    const fill = new THREE.PointLight(0x8aa0d0, 0, 8, 2);
    fill.position.set(-1.6, 1.8, -1.6);
    g.add(fill);
    g.visible = false;
    scn.add(g);
    this.studio = { group: g, lamp, fill };
  },

  buildCables(scn) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.6, roughness: 0.5 });
    const g = this.cables = new THREE.Group();
    this.cableA = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 4).translate(0, 0.5, 0), mat);
    this.cableB = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 4).translate(0, 0.5, 0), mat);
    g.add(this.cableA, this.cableB);
    g.visible = false;
    scn.add(g);
  },

  // ---------------------------------------------------------------- помощь
  until(S, t) { return S.wait(Math.max(0, t - S.t)); },
  focus(S, p, aperture = 0.0025) { S.focus.on = true; S.focus.dist = S.shot.pos.distanceTo(p); S.focus.aperture = aperture; },
  unfocus(S) { S.focus.on = false; },
  stopLoops(fade = 0.6) { for (const L of this.loops) L.stop(fade); this.loops = []; },
  heroPose(name, k = 1, rate = 3) { const H = this.hp; H.to[name] = k; H.rates[name] = rate; if (rate >= 99) H.w[name] = k; },
  heroClear(rate = 3) { for (const n in this.hp.to) this.heroPose(n, 0, rate); },
  heroHead(out) { const b = this.P.model.skinned?.bone('Head'); return b ? b.getWorldPosition(out).addScaledVector(UP, 0.05) : out.copy(this.P.pos).addScaledVector(UP, 1.7); },
  heroChest(out) {
    const b = this.P.model.skinned?.bone('Spine2');
    if (!b) return out.copy(this.P.pos).addScaledVector(UP, 1.35);
    b.getWorldPosition(out);
    return out.addScaledVector(_c.set(0, 0, 1).applyQuaternion(this.P.root.quaternion), 0.14).addScaledVector(UP, 0.06);
  },
  async whenTrue(S, cond, max = 30) {
    const t0 = S.t;
    while (!S.skipping && S.on && !cond() && S.t - t0 < max) await S.wait(0.05);
  },
  // Прохожий-актёр (people.js) на месте p, лицом к look
  extra(p, look, act = {}) {
    const W = this.C.world;
    const q = W.people.spawnActor(p.clone(), Math.atan2(look.x - p.x, look.z - p.z));
    if (!q) return null;
    q.pos.copy(p);
    Object.assign(q.act, act);
    this.extras.push(q);
    return q;
  },
  releaseExtras(list = null) {
    const people = this.C?.world.people;
    const L = list || this.extras || [];
    for (const p of L) people?.release(p);
    if (!list) this.extras = [];
    else this.extras = this.extras.filter((p) => !L.includes(p));
  },

  setTime(h, weather = 0) {
    const env = this.C.env;
    this.envWas ||= { hour: env.hour, weather: env.weatherIndex, timeScale: env.timeScale, nextLightning: env.nextLightning };
    env.hour = h;
    env.weatherIndex = weather;
    env.timeScale = 0;
    env.nextLightning = 1e9;
    env.lightning = 0;
    env.envDirty = true;
    env.applyAtmosphere();
  },

  // Тело героя в сцене (P.driven): стоит, идёт, летит, висит, сидит
  driveHero(dt) {
    const P = this.P, H = this.hm;
    if (!H) { P.vel.set(0, 0, 0); return; }
    if (H.mode === 'ground') {
      P.poseQ = H.q || null;
      if (H.go) {
        _a.subVectors(H.go.to, P.pos).setY(0);
        const d = _a.length();
        if (d < 0.06) { H.go = null; P.vel.set(0, 0, 0); }
        else { const v = Math.min(H.go.speed, 0.5 + d * 1.6); P.vel.copy(_a).multiplyScalar(v / d); P.pos.addScaledVector(P.vel, dt); }
      } else P.vel.set(0, 0, 0);
      const gy = H.ground ? H.ground(P.pos.x, P.pos.z) : this.C.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
      P.pos.y = gy;
      P.groundY = gy;
      P.grounded = true;
      P.falling = false;
      P.faceAt = H.go ? null : H.face || null;
      P.landT = H.kneel ? 1 : 0;
    } else if (H.mode === 'fly') {
      P.poseQ = H.q || null;
      if (H.acc) H.vel.addScaledVector(H.acc, dt);
      P.vel.copy(H.vel);
      P.pos.addScaledVector(H.vel, dt);
      P.grounded = false;
      P.falling = false;
      P.faceAt = H.face || null;
    } else {
      // hover / sit: на месте
      P.poseQ = H.q || null;
      P.vel.set(0, 0, 0);
      if (H.at) P.pos.copy(H.at);
      P.grounded = H.mode === 'sit';
      P.groundY = P.pos.y;
      P.falling = false;
      P.faceAt = H.face || null;
    }
  },

  // Выбор ответа — то же окно, что у переговоров (#dialog). 1–3 или мышь вверх-вниз и ЛКМ
  choose(S, who, text, opts) {
    if (S.skipping) return Promise.resolve(0);
    const $ = (id) => document.getElementById(id);
    const el = this.dlg ||= { box: $('dialog'), who: $('dialog-who'), text: $('dialog-text'), opts: $('dialog-options'), next: $('dialog-next'), keys: $('dialog-keys') };
    if (!this.onKey) {
      this.onKey = (e) => {
        const ch = this.choice;
        if (!ch || e.repeat) return;
        const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : 0;
        if (n >= 1 && n <= ch.opts.length) this.pickChoice(n - 1);
      };
      window.addEventListener('keydown', this.onKey);
    }
    S.skippable = false;
    S.hideSub();
    el.box.classList.remove('hidden', 'face');
    el.who.textContent = who;
    el.text.textContent = text;
    el.next.classList.add('hidden');
    el.keys.classList.remove('hidden');
    el.opts.innerHTML = '';
    opts.forEach((o, i) => {
      const row = document.createElement('div');
      row.className = 'dialog-opt';
      row.innerHTML = `<b>${i + 1}</b> `;
      row.append(o);
      el.opts.append(row);
    });
    el.opts.classList.remove('hidden');
    return new Promise((resolve) => {
      this.choice = { opts, sel: 0, acc: 0, lock: 0.5, resolve, S };
      this.markChoice();
    });
  },
  markChoice() { [...this.dlg.opts.children].forEach((c, i) => c.classList.toggle('sel', i === this.choice.sel)); },
  pickChoice(i) {
    const ch = this.choice;
    if (!ch) return;
    this.choice = null;
    this.closeChoice();
    ch.S.skippable = true;
    this.C.world.audio?.whoosh(0.12);
    ch.resolve(i);
  },
  closeChoice() {
    const el = this.dlg;
    if (!el) return;
    el.box.classList.add('hidden');
    el.opts.classList.add('hidden');
    el.keys.classList.add('hidden');
  },
  choiceTick(dt, input) {
    const ch = this.choice;
    if (!ch) return;
    ch.lock -= dt;
    ch.acc += input.lookDY || 0;
    if (Math.abs(ch.acc) > 70) {
      const n = ch.opts.length;
      ch.sel = (ch.sel + Math.sign(ch.acc) + n) % n;
      ch.acc = 0;
      this.markChoice();
    }
    if (input.punch && ch.lock <= 0) this.pickChoice(ch.sel);
    input.punch = false;
  },

  // ================================================================ I. Пирс, утро
  async partPier(S) {
    const C = this.C, P = this.P, E = this.E, sfx = this.sfx, f = this.folk, W = C.world;
    this.setTime(8.3, 0);
    S.setGrade('c2morning', 0);
    this.pier.visible = true;
    const deckAt = (x, z, out = new THREE.Vector3()) => out.set(x, E.deck(x), z);
    const sea = V(1, 0, 0);
    // Толпа на платформе лицом к морю, Мира у воды с микрофоном
    const crowd = [];
    // Свободная часть платформы: между колесом обозрения, горками и кафе (pier.js) — три ряда по 14
    for (let i = 0; i < 42; i++) {
      const row = i % 3, k = Math.floor(i / 3);
      const z = E.pz - 11 + (k + 0.5 + (Math.random() - 0.5) * 0.5) * (26 / 14) + (row === 1 ? 0.9 : 0);
      const x = E.x0 + 333 - row * 1.9 - Math.random() * 0.6;
      if (row === 0 && (Math.abs(z - E.pz - 1.2) < 1.1 || Math.abs(z - E.pz + 4.5) < 1.1)) continue;
      const p = this.extra(deckAt(x, z), deckAt(x + 10, z + (Math.random() - 0.5) * 8), { look: 0.05, phone: Math.random() < 0.45 ? 1 : 0 });
      if (p) { if (p.act.phone) p.act.armR = -1.5; p.home = p.pos.clone(); crowd.push(p); }
    }
    this.crowd = crowd;
    const mira = f.mira, girl = f.girl, boy = f.boy;
    mira.show(true);
    mira.ground = (x) => E.deck(x);
    const mP = deckAt(E.x0 + 350, E.pz - 9);
    mira.put(mP, deckAt(E.x0 + 358, E.pz - 8));
    mira.pose('mic', 1, 99);
    girl.show(true);
    girl.ground = (x) => E.deck(x);
    girl.put(deckAt(E.x0 + 333.6, E.pz + 1.2), deckAt(E.x0 + 345, E.pz + 1));
    this.sheetIn = 'girlLow';
    boy.show(true);
    boy.ground = (x) => E.deck(x);
    boy.put(deckAt(E.x0 + 333.2, E.pz - 4.5), deckAt(E.x0 + 345, E.pz - 3));
    // Адриан в небе над заливом
    const sky = V(E.x0 + 560, 300, E.pz + 30);
    P.pos.copy(sky);
    P.root.visible = true;
    const toPier = flat(_a.set(E.x0 + 340 - sky.x, 0, E.pz - sky.z)).clone();
    const sideP = V(0, 0, 0).crossVectors(UP, toPier);
    this.hm = { mode: 'hover', at: sky.clone(), q: new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toPier.x, toPier.z)) };
    this.heroClear(99);
    P.capeWind = V(0, 0, 0).addScaledVector(toPier, -6).setY(2);
    const surf = sfx.surf(), wind = sfx.wind(), hum = sfx.crowd?.() || null;
    this.loops.push(surf, wind);
    if (hum) this.loops.push(hum);
    let humK = 0.4;
    this.fn = () => {
      surf.place(0.4, deckAt(E.x0 + 380, E.pz));
      wind.place(0.2);
      hum?.place(humK, deckAt(E.x0 + 325, E.pz));
    };
    C.score.play('c2-pier', { fade: 3 });
    const M = C.score.marks('c2-pier');

    // --- 1. Пирс: цветы, свечи, бумажные звёзды и листы с рисунком на перилах
    const rail = deckAt(E.x0 + 300, E.pz + 33);
    S.cut(rail.clone().add(V(5, 1.3, -4.2)), rail.clone().add(V(-3, 0.9, -0.3)), 34);
    S.move({ pos: rail.clone().add(V(1, 1.2, -3.6)), look: rail.clone().add(V(-6, 0.9, -0.3)), fov: 30 }, 8);
    S.hand = 0.35;
    await S.fade(false, 2.6);
    await S.wait(3.0);
    // Лист с рисунком крупно: человечек в красном, звезда на груди
    // Лист на перилах у края платформы (такие же девочка держит в руках)
    const sh = deckAt(E.x0 + 352, E.pz - 33);
    let near = this.railSheets[0], bd = 1e9;
    for (const r of this.railSheets) { const d = r[0].distanceTo(sh); if (d < bd) { bd = d; near = r; } }
    const sp0 = near[0].clone(), sn = V(Math.sin(near[1]), 0, Math.cos(near[1]));
    S.cut(sp0.clone().addScaledVector(sn, 0.75).add(V(0.12, 0.05, 0)), sp0, 30);
    this.focus(S, sp0, 0.004);
    S.hand = 0.5;
    await S.wait(3.2);
    this.unfocus(S);
    // Толпа: широко, люди ждут, смотрят в море
    S.cut(deckAt(E.x0 + 354, E.pz + 3).add(V(0, 1.7, 0)), deckAt(E.x0 + 328, E.pz).add(V(0, 3.0, 0)), 32);
    S.move({ pos: deckAt(E.x0 + 350, E.pz + 2.5).add(V(0, 1.65, 0)), look: deckAt(E.x0 + 328, E.pz).add(V(0, 2.9, 0)), fov: 30 }, 4);
    S.hand = 0.4;
    await S.wait(3.4);

    // --- 2. Мира у воды, прямой эфир
    const mh = mira.head(_a).clone();
    mira.look = mh.clone().add(V(2, -0.1, -1.6));
    S.cut(mh.clone().add(V(1.7, -0.15, -1.3)), mh.clone().add(V(0, -0.12, 0)), 30);
    this.focus(S, mh, 0.003);
    S.hand = 0.45;
    await S.wait(0.8);
    await S.say('МИРА', 'Мы стоим здесь с полуночи. Никто не расходится.', 3.4);
    await S.say('МИРА', 'Если ты слышишь — мы не боимся. Мы просто хотим сказать спасибо.', 4.2);
    this.unfocus(S);

    // --- 3. Точка в небе: кто-то поднимает руку
    const pointer = crowd[2] || crowd[0];
    if (pointer) { pointer.act.armR = -2.9; pointer.act.look = 0.6; pointer.act.phone = 0; }
    for (const p of crowd) if (p !== pointer) p.act.look = 0.15 + Math.random() * 0.3;
    humK = 0.25;
    const lowC = deckAt(E.x0 + 328, E.pz + 6).add(V(0, 1.5, 0));
    S.cut(lowC, sky, 24);
    S.frame(0, 1.4);
    S.hand = 0.6;
    await S.wait(2.2);
    for (const p of crowd) p.act.look = 0.55 + Math.random() * 0.2;
    // Сверху, за плечом: он смотрит вниз на толпу, на объективы; ветер рвёт плащ
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toPier, -1.5).addScaledVector(sideP, 0.9).add(V(0, 0.55, 0)), deckAt(E.x0 + 338, E.pz), 15);
    S.hand = 0.5;
    sfx.clicks?.(0.4);
    await S.wait(3.0);
    // Крупно: лицо; он почти разворачивается
    S.cut(hh.clone().addScaledVector(toPier, 1.4).add(V(0, -0.15, 0.5)), hh, 30);
    this.focus(S, hh, 0.003);
    this.heroPose('lookUp', -0.3, 3);
    await S.wait(1.6);
    this.hm.q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toPier.x, toPier.z) + 0.7);
    await S.wait(1.4);
    this.unfocus(S);
    S.frame(1, 1.4);

    // --- 4. Рисунок: девочка вырывается вперёд и поднимает лист к небу, двумя руками
    girl.walkTo(deckAt(E.x0 + 336.5, E.pz + 1.0), 2.4);
    // С досок, низко: из толпы выбегает девочка
    S.cut(deckAt(E.x0 + 341.5, E.pz - 2.2).add(V(0, 0.9, 0)), deckAt(E.x0 + 335.5, E.pz + 1).add(V(0, 1.3, 0)), 34);
    S.hand = 0.5;
    await S.wait(1.0);
    this.sheetIn = 'girl';
    girl.pose('raise', 1, 3);
    girl.pose('lookUp', 1, 3);
    girl.look = sky.clone();
    // Ждём валторну
    await this.whenTrue(S, () => C.score.at >= M.horn - 2.2, 10);
    // Снизу из-за её спины: лист над головой, над ним в небе — точка
    const gdir = flat(_b.subVectors(sky, girl.pos)).clone();
    const gb = girl.pos.clone().addScaledVector(gdir, -1.9).addScaledVector(sideP, 0.4).add(V(0, 0.35, 0));
    // Взгляд — посередине между листом и точкой в небе: в кадре и то, и другое
    const gl = _c.subVectors(this.sheet.position, gb).normalize().add(_d.subVectors(sky, gb).normalize()).normalize();
    S.cut(gb, gb.clone().addScaledVector(gl, 10), 40);
    S.hand = 0.45;
    await S.wait(2.2);
    // Сверху: крошечная девочка и белый лист над головами
    this.hm.q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toPier.x, toPier.z));
    const hh2 = this.heroHead(_a).clone();
    S.cut(hh2.clone().addScaledVector(toPier, -1.1).addScaledVector(sideP, 0.55).add(V(0, 0.35, 0)), this.sheet.position, 3);
    await S.wait(2.6);
    // Он опускает глаза на свою звезду
    const ch = this.heroChest(_a).clone();
    S.cut(ch.clone().addScaledVector(toPier, 0.9).add(V(0, 0.5, 0.3)), ch, 30);
    this.focus(S, ch, 0.004);
    this.heroPose('nod', 0.8, 2);
    await S.wait(2.6);
    this.heroPose('nod', 0, 2);
    this.unfocus(S);

    // --- 5. Касание: он опускается на доски. Толпа шагает назад. Тишина
    const land = deckAt(E.x0 + 345.6, E.pz + 1.2);
    girl.pose('raise', 0, 2); girl.pose('lookUp', 0, 2);
    this.sheetIn = 'girlLow';
    this.hm = { mode: 'fly', vel: V(0, 0, 0), q: new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-1, 0)) };
    const wideL = deckAt(E.x0 + 358, E.pz + 9).add(V(0, 1.5, 0));
    S.cut(wideL, land.clone().add(V(0, 8, 0)), 32);
    S.hand = 0.5;
    P.pos.copy(land).add(V(0, 60, 0));
    this.hm.vel.set(0, -26, 0);
    this.cam = () => { S.shot.look.lerp(_a.copy(P.pos).add(V(0, 1, 0)), 0.2); };
    await this.whenTrue(S, () => P.pos.y < land.y + 6, 6);
    this.hm.vel.set(0, -4, 0);
    S.ramp(0.3, 1.6, 6, 1.2);
    await this.whenTrue(S, () => P.pos.y < land.y + 0.2, 4);
    this.cam = null;
    this.hm = { mode: 'ground', face: girl.pos.clone() };
    P.capeWind = null;
    // Мира с микрофоном идёт к нему через доски — не спеша, пока к нему не подошла девочка
    mira.walkTo(deckAt(E.x0 + 348.8, E.pz + 0.2), 0.8);
    sfx.step?.(0.9, land);
    W.dust?.burst(land.clone().add(V(0, 0.2, 0)), 8, { size: [0.6, 1.6], speed: 3, life: [0.5, 1.1] });
    // Шаг назад
    this.stepBack = 0;
    for (const p of crowd) { p.act.armR = p.act.phone ? -1.5 : 0; p.act.look = 0.05; }
    this.fn2 = (dt) => {
      if (this.stepBack >= 1) return;
      this.stepBack = Math.min(1, this.stepBack + dt * 1.6);
      for (const p of crowd) { p.pos.x = p.home.x - 1.1 * THREE.MathUtils.smoothstep(this.stepBack, 0, 1); p.act.walk = this.stepBack < 1 ? 0.5 : 0; }
    };
    humK = 0;
    sfx.clicks?.(0.6);
    // Со стороны толпы: он один на досках, люди отступили
    S.cut(deckAt(E.x0 + 331.6, E.pz + 1.4).add(V(0, 1.8, 0)), land.clone().add(V(0, 1.2, 0)), 28);
    S.hand = 0.4;
    await S.wait(3.4);
    this.fn2 = null;

    // --- 6. Девочка выходит вперёд одна. Он опускается на колено, вровень с ней
    // Идёт одна через пустые доски; за пару шагов до него он опускается на колено
    girl.walkTo(deckAt(E.x0 + 344.4, E.pz + 1.1), 1.2);
    await this.whenTrue(S, () => girl.pos.x > E.x0 + 342.4, 9);
    this.hm.go = null;
    this.hm.kneel = true;
    this.hm.face = girl.pos.clone();
    await this.whenTrue(S, () => !girl.go, 4);
    if (S.skipping) girl.put(deckAt(E.x0 + 344.4, E.pz + 1.1));
    girl.go = null;
    girl.face(P.pos);
    girl.look = this.heroHead(_a).clone();
    this.sheetIn = 'girlShow';
    girl.pose('present', 1, 3);
    // С её глаз, через плечо: он на колене
    const gh = girl.head(_b).clone();
    const toHero = flat(_c.subVectors(P.pos, girl.pos)).clone();
    const side = V(0, 0, 0).crossVectors(UP, toHero);
    const ah = this.heroHead(_a).clone();
    S.cut(gh.clone().addScaledVector(toHero, -0.5).addScaledVector(side, 0.3).add(V(0, 0.05, 0)), ah, 32);
    this.focus(S, ah, 0.003);
    S.hand = 0.4;
    await S.wait(1.0);
    await S.say('ДЕВОЧКА', 'Это ты.', 1.8);
    girl.pose('present', 0, 2);
    girl.pose('touch', 1, 3);
    await S.say('ДЕВОЧКА', 'Я так и знала, что у тебя будет звезда.', 3.0);
    girl.pose('touch', 0, 2);
    // Он: тихо
    S.cut(ah.clone().addScaledVector(toHero, -1.1).addScaledVector(side, -0.4).add(V(0, -0.05, 0)), ah, 30);
    this.focus(S, ah, 0.003);
    await S.say('АДРИАН', 'Я тоже не знал.', 2.4);
    this.unfocus(S);
    // Мальчик с пляжа: палец к губам — «никому»
    boy.look = this.heroHead(_a).clone();
    boy.face(P.pos);
    boy.pose('shh', 1, 4);
    const bh = boy.head(_b).clone();
    S.cut(bh.clone().addScaledVector(flat(_c.subVectors(P.pos, boy.pos)), 1.2).add(V(0, 0.08, 0.3)), bh, 30);
    this.focus(S, bh, 0.004);
    await S.wait(2.2);
    boy.pose('shh', 0, 3);
    this.hm.face = boy.pos.clone();
    S.cut(ah.clone().addScaledVector(flat(_c.subVectors(boy.pos, P.pos)), 1.3).add(V(0, -0.05, 0)), ah, 30);
    this.focus(S, ah, 0.003);
    await S.wait(0.6);
    this.heroPose('nod', 1, 7);
    await S.wait(0.4);
    this.heroPose('nod', 0, 4);
    await S.wait(0.8);
    this.unfocus(S);

    // --- 7. Вопрос Миры. Микрофон — у груди, не в лицо
    this.hm.kneel = false;
    this.hm.face = mira.pos.clone();
    await this.whenTrue(S, () => !mira.go, 6);
    if (S.skipping || mira.go) mira.put(deckAt(E.x0 + 348.8, E.pz + 0.2));
    mira.face(P.pos);
    mira.look = this.heroHead(_a).clone();
    const mh2 = mira.head(_b).clone();
    const toM = flat(_c.subVectors(mira.pos, P.pos)).clone();
    const sideM = V(0, 0, 0).crossVectors(UP, toM);
    S.cut(this.heroHead(_a).clone().addScaledVector(toM, -0.9).addScaledVector(sideM, 0.45).add(V(0, 0.1, 0)), mh2, 30);
    this.focus(S, mh2, 0.003);
    await S.say('МИРА', 'Город хочет знать, как тебя зовут.', 3.0);
    const pick = await this.choose(S, 'МИРА', 'Город хочет знать, как тебя зовут.', ['«Просто спасатель».', '«Имя — не главное».', '(промолчать и улыбнуться)']);
    C.flag('c2name', pick);

    // --- 8. Рация у полицейского и в эфире: мост. Он поднимается — звёзды срываются с перил
    sfx.radio?.(0.7);
    await S.say('ДИСПЕТЧЕР', '…авария на Центральном мосту, машина пробила ограждение, висит над рекой…', 4.2);
    this.unfocus(S);
    const ah3 = this.heroHead(_a).clone();
    S.cut(ah3.clone().addScaledVector(toM, 1.2).addScaledVector(sideM, -0.3), ah3, 30);
    this.hm.face = V(0, 0, RIVER_Z);
    await S.wait(1.2);
    this.hm.face = mira.pos.clone();
    await S.wait(0.8);
    // Взлёт: с толпы вверх
    // Из-за спин толпы, к морю: поднятые руки, вихрь бумажных звёзд, он уходит в небо (колесо — за камерой)
    const up = deckAt(E.x0 + 323, E.pz + 4).add(V(0, 1.7, 0));
    S.cut(up, land.clone().add(V(0, 5, 0)), 50);
    S.hand = 0.6;
    this.hm = { mode: 'fly', vel: V(0, 3, 0), acc: V(0, 24, 0) };
    sfx.flyby?.(0.9, 1, 1.4);
    this.launchStars(land);
    humK = 0.5;
    for (const p of crowd) { p.act.look = 0.7; p.act.armL = Math.random() < 0.3 ? -2.7 : 0; }
    // Взгляд — между досками и ним: видно и вихрь звёзд, и как он уходит вверх
    this.cam = () => { S.shot.look.lerp(_a.copy(land).addScaledVector(UP, 3).lerp(P.pos, 0.55), 0.12); };
    await S.wait(3.2);
    this.cam = null;
    await S.wait(0.6);
  },

  // Бумажные звёзды с перил вихрем вверх
  launchStars(c) {
    const fly = this.flyers, n = 60;
    this.flyK = [];
    // Часть — с перил, остальные — из рук людей на платформе
    const src = this.flyStars.filter((s) => hdist(s[0], c) < 45).sort(() => Math.random() - 0.5).slice(0, 22);
    while (src.length < n) src.push([V(this.E.x0 + 327 + Math.random() * 9, c.y + 1.4 + Math.random() * 0.6, this.E.pz - 11 + Math.random() * 26), 0, 0]);
    for (let i = 0; i < n; i++) {
      const p = src[i][0].clone();
      const out = p.clone().sub(c).setY(0).normalize();
      this.flyK.push({ p, v: out.multiplyScalar(2 + Math.random() * 3).add(V(0, 5 + Math.random() * 6, 0)), r: V(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: V((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6), t: 0 });
    }
    fly.count = n;
    fly.visible = true;
  },

  flyTick(dt) {
    if (!this.flyK) return;
    let alive = 0;
    this.flyK.forEach((s, i) => {
      s.t += dt;
      // Вихрь: подъём, кружение и медленное падение, как у листа
      s.v.y -= 2.2 * dt;
      s.v.y = Math.max(s.v.y, -1.2);
      s.v.x += Math.sin(s.t * 2 + i) * dt * 1.5; s.v.z += Math.cos(s.t * 1.7 + i) * dt * 1.5;
      s.p.addScaledVector(s.v, dt);
      s.r.addScaledVector(s.w, dt);
      _m.compose(s.p, _q.setFromEuler(_e.set(s.r.x, s.r.y, s.r.z)), _b.set(1, 1, 1));
      this.flyers.setMatrixAt(i, _m);
      if (s.t < 14) alive++;
    });
    this.flyers.instanceMatrix.needsUpdate = true;
    if (!alive) { this.flyers.visible = false; this.flyK = null; }
  },

  // ================================================================ II. День
  startDay() {
    const C = this.C, P = this.P, E = this.E, W = C.world;
    this.phase = 'day';
    this.fn = this.fn2 = this.cam = null;
    this.stopLoops(1);
    this.hm = null;
    P.root.visible = true;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    P.capeWind = null;
    this.heroClear(99);
    this.setTime(12.8, 0);
    // Пирс — без нас: толпа расходится, Мира, девочка и мальчик уходят из кадра
    this.releaseExtras();
    this.crowd = [];
    for (const k in this.folk) this.folk[k].show(false);
    this.sheetIn = null;
    this.sheet.visible = false;
    // Пропуск сцены — герой над пирсом
    if (P.pos.y < 20 || hdist(P.pos, V(E.x0 + 345, 0, E.pz)) > 200) P.pos.set(E.x0 + 345, 45, E.pz);
    P.vel.set(0, 0, 0);
    P.grounded = false;
    P.falling = false;
    const to = flat(_a.set(E.carP.x - P.pos.x, 0, E.carP.z - P.pos.z));
    C.camRig.yaw = Math.atan2(-to.x, -to.z);
    C.camRig.pitch = -0.05;
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    this.day = { t: 0, stage: 1, lines: 0, said: {}, endT: -1 };
    this.setupBridge();
    C.score.play('c2-day', { fade: 2 });
    C.scene.radio('ДИСПЕТЧЕР: …Центральный мост, машина пробила ограждение и висит над рекой. Внутри люди. Ближайший расчёт — в пробке…', 7);
    // Мелочи по пути: радио замечает автограф, остановленную машину, помощь
    if (!this.newsWas) {
      this.newsWas = W.news;
      W.news = (kind, d) => { this.onNews(kind); return this.newsWas?.(kind, d); };
    }
  },

  onNews(kind) {
    const D = this.day;
    if (!D || this.phase !== 'day' || D.said[kind]) return;
    const L = {
      autograph: 'ГОРОД FM · Мира: …нам пишут: он только что расписался на чьей-то кепке. Посреди всего этого.',
      stopCar: 'ГОРОД FM · Мира: …он остановил машину ладонью. Просто выставил руку. Водитель говорит, даже кофе не пролил.',
      help: 'ГОРОД FM · Мира: …помог подняться пожилой женщине на улице. Да, у нас и такие новости.',
      greet: 'ГОРОД FM · Мира: …говорят, он помахал детям у школы. Они теперь неделю будут об этом рассказывать.',
    }[kind];
    if (!L) return;
    D.said[kind] = true;
    this.C.scene.radio(L, 6);
  },

  // Радио дня: напряжение, не команды. Отстал — Мира говорит тревожнее
  dayRadio() {
    const D = this.day, B = this.bridge, Pt = this.port, Cr = this.cradle, R = (t, s) => this.C.scene.radio(s, t);
    const once = (key, cond, text, t = 6.5) => { if (!D.said[key] && cond) { D.said[key] = true; R(t, text); } };
    if (D.stage === 1) {
      once('b1', D.t > 11 && B.state === 'hang', 'ГОРОД FM · Мира: …мы на связи с мостом. Машина держится передними колёсами над водой. На честном слове…');
      once('b2', D.t > 28 && B.state === 'hang', 'ГОРОД FM · Мира: …внутри отец и сын. Люди на мосту боятся подойти — ограждение трещит…');
      once('b3', D.t > 50 && B.state === 'hang', 'ГОРОД FM · Мира: …если ты нас слышишь — Центральный мост. Пожалуйста.');
      once('s1', B.state === 'sink', 'ГОРОД FM · Мира: …машина упала в реку! Она уходит под воду!', 5.5);
      once('s2', B.state === 'sink' && B.t > 14, 'ГОРОД FM · Мира: …её ещё видно, идут пузыри… Господи, ну где же…');
      once('h1', B.state === 'held', 'ГОРОД FM · Мира: …он её достал! Он держит машину над водой — целиком!', 5.5);
    } else if (D.stage === 2) {
      const t = D.t - D.t2;
      once('p0', true, 'ГОРОД FM · Мира: …пожар в порту, на крыше склада люди. И ещё одно сообщение — в деловом квартале на западе, у башен-близнецов, сорвалась люлька мойщиков окон…', 8);
      once('p1', t > 16 && Pt.state === 'on', 'ДИСПЕТЧЕР: …порт, склад у причалов южнее пляжа, трое на крыше, огонь идёт по перекрытию…');
      once('c1', t > 30 && Cr.state === 'hang', 'ГОРОД FM · Мира: …люлька висит на одном тросе. Двое внутри. Сто пятьдесят метров над улицей…');
      once('p2', t > 55 && Pt.state === 'on', 'ГОРОД FM · Мира: …огонь уже на крыше склада. Пожарные не могут подойти…');
      once('c2', t > 75 && Cr.state === 'hang', 'ГОРОД FM · Мира: …трос раскачивает ветром. Он не выдержит долго…');
      once('pd', Pt.state === 'done', 'ГОРОД FM · Мира: …порт: все трое внизу, живы! Их уже осматривают врачи.', 5.5);
      once('cd', Cr.state === 'placed', 'ГОРОД FM · Мира: …люлька! Он поставил её, будто это корзинка. Оба мойщика стоят на ногах!', 5.5);
      once('end', Pt.state === 'done' && Cr.state === 'placed', 'ГОРОД FM · Мира: Мост, порт, деловой квартал. Он везде успел. А я до сих пор не знаю, как его зовут.', 7);
    }
  },

  dayTick(dt, realDt, input) {
    const C = this.C, D = this.day, P = this.P;
    D.t += realDt;
    this.dayRadio();
    // Музыка дня — по кругу, пока не сцена и не тишина после голоса страха
    if (!C.score.cur && !D.quiet) C.score.play('c2-day', { fade: 2 });
    const B = this.bridge;
    if (B?.state === 'hang' && hdist(P.pos, B.car.pos) < DROP_R) this.dropBridge();
    if (B?.state === 'placed' && !B.fear) { B.fear = true; this.fearScene(); }
    if (D.stage === 2) {
      this.portTick(dt);
      if (this.port.state === 'done' && this.cradle.state === 'placed' && D.endT < 0) D.endT = D.t + 8;
      if (D.endT > 0 && D.t > D.endT && !C.scene.on) { D.endT = 1e9; this.endDay(); }
    }
  },

  // ---------------------------------------------------------------- мост
  setupBridge() {
    const W = this.C.world, E = this.E, T = W.traffic;
    // Машина — свободная или самая дальняя легковая
    let car = T.cars.find((c) => c.state === 'none' && c.type !== 'bus' && c.type !== 'truck');
    if (!car) {
      let bd = 0;
      for (const c of T.cars) { if (c.type === 'bus' || c.type === 'truck' || c.state !== 'drive') continue; const d = c.pos.distanceTo(this.P.pos); if (d > bd) { bd = d; car = c; } }
    }
    if (!car) { this.bridge = { state: 'done', car: null }; this.startStage2(); return; }
    car.state = 'scene';
    car.dead = false;
    car.thrown = false;
    car.hp = Math.max(car.hp || 0, 50);
    car.vel.set(0, 0, 0);
    car.ang.set(0, 0, 0);
    car.pos.copy(E.carP);
    // Носом на восток, за край, нос клюёт вниз
    car.quat.setFromAxisAngle(UP, Math.PI / 2).multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), 0.22));
    this.rail.visible = true;
    this.railBits.bent.rotation.set(0, this.railBits.rest, 0);
    this.railBits.bent.position.set(9.05, 0.75, E.carP.z + 2.6);
    this.railBits.fall = null;
    // Люди на мосту смотрят, снимают
    const watch = [];
    for (let i = 0; i < 7; i++) {
      const p = V(-6 + Math.random() * 11, 0, E.carP.z + (i < 4 ? -9 - Math.random() * 6 : 8 + Math.random() * 6));
      const q = this.extra(p, E.carP, { look: 0.1, phone: i % 2 ? 1 : 0, armR: i % 2 ? -1.5 : 0, armL: i === 2 ? -1.2 : 0 });
      if (q) watch.push(q);
    }
    this.bridge = { car, state: 'hang', t: 0, watch, creakT: 1, sinkY: SEA - 2.4, blink: 0 };
    // Аварийка: две оранжевые точки
  },

  // Отбойник рвётся: короткая сцена — машина падает в реку
  async dropBridge() {
    const C = this.C, B = this.bridge, E = this.E, sfx = this.sfx;
    B.state = 'drop';
    const ok = await C.scene.play(async (S) => {
      S.setGrade('c2day', 0);
      C.score.play('c2-drop', { fade: 0.3 });
      const car = B.car;
      S.cut(V(-3.5, 1.5, E.carP.z - 11), car.pos.clone().add(V(1, 0.4, 0)), 34);
      S.frame(0, 0.8);
      S.hand = 0.6;
      await S.wait(0.7);
      sfx.tear?.(0.8, car.pos);
      sfx.groan?.(0.8, car.pos);
      S.ramp(0.3, 1.8, 6, 1.2);
      B.fall = { vel: V(4.2, 1.2, 0), spin: 0.9 };
      this.railBits.fall = { vel: V(2, 1, 0.5), spin: V(2, 1, 3) };
      for (const p of B.watch) { p.act.armL = -2.0; p.act.armR = -2.2; p.act.phone = 0; p.act.look = -0.2; }
      await this.whenTrue(S, () => B.state === 'sink', 6);
      // С берега у воды: стена брызг
      S.cut(V(26, SEA + 3.2, E.carP.z - 17), car.pos.clone().setY(SEA + 0.4), 34);
      S.hand = 0.7;
      await S.wait(2.2);
      S.frame(1, 1);
      await S.wait(0.6);
    }, { hold: true });
    if (C.chapter?.run !== this) return;
    if (B.state === 'drop') this.sinkNow();
    B.t = 0;
    if (ok || true) C.score.play('c2-day', { fade: 2.5 });
  },

  // Машина в воде: сразу на место погружения (пропуск сцены или раньше времени)
  sinkNow() {
    const B = this.bridge, car = B.car;
    B.fall = null;
    B.state = 'sink';
    car.pos.set(this.E.carP.x + 4.5, Math.min(car.pos.y, SEA - 0.4), car.pos.z);
  },

  bridgeTick(dt, realDt) {
    const B = this.bridge;
    if (!B?.car) return;
    const car = B.car, E = this.E, sfx = this.sfx;
    B.t += dt;
    // Аварийка мигает, пока машина видна над водой
    B.blink += realDt;
    const on = (B.state === 'hang' || B.state === 'drop') && Math.floor(B.blink * 2.2) % 2 === 0;
    this.hazard?.forEach((s, i) => { s.visible = on; if (on) s.position.copy(_a.set(i ? 0.8 : -0.8, 0.75, -2.2).applyQuaternion(car.quat).add(car.pos)); });
    if (B.state === 'hang') {
      // Скрипит и покачивается
      _q.setFromAxisAngle(UP, Math.PI / 2).multiply(_q2.setFromAxisAngle(_a.set(1, 0, 0), 0.22 + Math.sin(B.t * 1.3) * 0.015));
      car.quat.copy(_q);
      if ((B.creakT -= dt) <= 0) { B.creakT = 2.5 + Math.random() * 3; sfx.creak?.(0.5, car.pos); }
    } else if (B.state === 'drop' && B.fall) {
      const F = B.fall;
      F.vel.y -= 9.8 * dt;
      car.pos.addScaledVector(F.vel, dt);
      car.quat.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), F.spin * dt));
      if (car.pos.y <= SEA - 0.3) {
        B.fall = null;
        B.state = 'sink';
        this.splash(car.pos.clone().setY(SEA), 1.6);
        this.C.world.audio && sfx.splash?.(1.5, car.pos);
      }
    } else if (B.state === 'sink') {
      if (car.state === 'held') { B.state = 'held'; this.C.score.play('c2-lift', { fade: 0.8 }); for (const p of B.watch) { p.act.armL = -2.7; p.act.armR = -2.7; } return; }
      // Уходит под воду носом, но «держится» у самой поверхности, пока он не рядом
      car.pos.y += (B.sinkY - car.pos.y) * Math.min(1, dt * 0.35);
      _e.setFromQuaternion(car.quat, 'YXZ');
      car.quat.setFromEuler(_e.set(_e.x + (0.5 - _e.x) * Math.min(1, dt * 0.5), Math.PI / 2, 0));
      if (Math.random() < dt * 14) this.spray.emit(_a.copy(car.pos).setY(SEA + 0.1).add(_b.set((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 1.6)), _b.set(0, 1.5 + Math.random() * 2, 0), 0.6, 0.15, 0.5, 0.7);
    } else if (B.state === 'held') {
      if (car.state === 'wreck') {
        // Поставил в воду — снова тонет; на сушу — всё
        if (car.pos.y < SEA + 0.4) { car.state = 'scene'; B.state = 'sink'; B.t = 20; }
        else { car.timer = -600; B.state = 'placed'; }
      } else if (car.state === 'fly') B.state = 'thrown';
    } else if (B.state === 'thrown') {
      if (car.state === 'held') B.state = 'held';
      else if (car.pos.y < SEA) { car.state = 'scene'; B.state = 'sink'; B.t = 20; }
      else if (car.state === 'wreck') { car.timer = -600; B.state = 'placed'; }
    }
    // Рваный кусок отбойника падает в реку
    const R = this.railBits.fall;
    if (R) {
      const o = this.railBits.bent;
      R.vel.y -= 9.8 * dt;
      o.position.addScaledVector(R.vel, dt);
      o.rotation.x += R.spin.x * dt; o.rotation.z += R.spin.z * dt;
      if (o.position.y < SEA - 1) { this.railBits.fall = null; o.visible = false; }
    }
  },

  splash(p, k = 1) {
    for (let i = 0; i < 90 * k; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 2.5;
      this.spray.emit(_a.copy(p).add(_b.set(Math.cos(a) * r, 0.2, Math.sin(a) * r)), _b.set(Math.cos(a) * (3 + Math.random() * 6), 6 + Math.random() * 12 * k, Math.sin(a) * (3 + Math.random() * 6)), 1.2 + Math.random() * 1.2, 1, 4 + Math.random() * 3, 0.8);
    }
  },

  // ---------------------------------------------------------------- голос страха
  async fearScene() {
    const C = this.C, P = this.P, B = this.bridge, sfx = this.sfx, W = C.world, f = this.folk;
    const car = B.car, cp = car.pos.clone();
    this.releaseExtras(B.watch);
    B.watch = [];
    this.day.quiet = true;
    C.scene.clearRadio();
    const ok = await C.scene.play(async (S) => {
      S.setGrade('c2day', 0);
      P.driven = this.drive;
      const gy = (x, z) => W.city.groundHeightAt(x, z, cp.y + 1.5);
      // Герой у машины, лицом к людям
      const toHero = flat(_a.subVectors(P.pos, cp)).clone();
      if (!(toHero.lengthSq() > 0.5)) toHero.set(-1, 0, 0);
      const hp = cp.clone().addScaledVector(toHero, 3.2);
      hp.y = gy(hp.x, hp.z);
      P.pos.copy(hp);
      const out = toHero.clone(), side = V(0, 0, 0).crossVectors(UP, out);
      // Толпа полукругом, отец с сыном у машины
      const ring = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 11 - 0.5) * 2.4, r = 7 + Math.random() * 4;
        const p = hp.clone().addScaledVector(out, Math.cos(a) * r).addScaledVector(side, Math.sin(a) * r);
        p.y = gy(p.x, p.z);
        const q = this.extra(p, hp, { look: 0.1, phone: Math.random() < 0.5 ? 1 : 0 });
        if (q) { if (q.act.phone) q.act.armR = -1.5; else if (Math.random() < 0.5) { q.act.armL = -2.7; q.act.armR = -2.7; } ring.push(q); }
      }
      const fam = [this.extra(cp.clone().addScaledVector(side, 1.6).setY(gy(cp.x, cp.z)), hp, { armL: -1.0, armR: -1.1, look: 0 })];
      this.hm = { mode: 'ground', face: hp.clone().addScaledVector(out, 8) };
      this.heroClear(99);
      const man = f.man;
      man.show(true);
      const mp = hp.clone().addScaledVector(out, 11.5).addScaledVector(side, 2.5);
      man.ground = (x, z) => gy(x, z);
      man.put(mp.setY(gy(mp.x, mp.z)), hp);
      man.look = this.heroHead(_a).clone();
      const hum = sfx.crowd?.() || null;
      if (hum) this.loops.push(hum);
      this.fn = () => { hum?.place(0.45, hp); };
      // Широко: люди обступают, кто-то хлопает, кто-то снимает
      S.cut(hp.clone().addScaledVector(out, -9).addScaledVector(side, 10).add(V(0, 5.5, 0)), hp.clone().addScaledVector(out, 3).add(V(0, 1, 0)), 36);
      S.hand = 0.45;
      sfx.clap?.(0.7);
      sfx.clicks?.(0.6);
      await S.wait(3.0);
      // Мужчина, не подходя ближе, громко — на всех
      C.score.stop(1.2);
      hum && (this.fn = () => hum.place(0.18, hp));
      for (const q of ring) { q.act.armL = 0; if (!q.act.phone) q.act.armR = 0; q.act.look = 0.05; }
      const mh = man.head(_a).clone();
      const toMan = flat(_b.subVectors(man.pos, hp)).clone();
      S.cut(mh.clone().addScaledVector(toMan, -1.9).addScaledVector(side, 0.6).add(V(0, -0.1, 0)), mh, 30);
      this.focus(S, mh, 0.003);
      S.setGrade('c2grey', 3);
      man.pose('lean', 0.6, 3);
      await S.say('МУЖЧИНА', 'А кто его просил?! Он машину держит, как игрушку.', 3.4);
      man.pose('present', 0.8, 4);
      await S.say('МУЖЧИНА', 'А если завтра он разозлится — кто его остановит? Ты?', 3.6);
      man.pose('present', 0, 3);
      this.unfocus(S);
      // Тишина. Люди молчат, кто-то опускает телефон, кто-то уводит ребёнка
      ring.slice(0, 4).forEach((q) => { q.act.phone = 0; q.act.armR = 0; });
      if (ring[5]) ring[5].act.walk = 0.6;
      S.cut(hp.clone().addScaledVector(out, 13).addScaledVector(side, -3).add(V(0, 1.7, 0)), hp.clone().add(V(0, 1.3, 0)), 26);
      S.hand = 0.35;
      this.fn2 = (dt) => { if (ring[5]) ring[5].pos.addScaledVector(out, dt * 1.2); };
      await S.wait(2.6);
      // Он смотрит на свои руки
      this.heroPose('hands', 1, 2);
      const ah = this.heroHead(_a).clone();
      // Снизу, спереди: руки на переднем плане, над ними — его лицо
      S.cut(ah.clone().addScaledVector(out, 1.25).addScaledVector(side, 0.3).add(V(0, -0.8, 0)), ah.clone().add(V(0, -0.3, 0)), 32);
      this.focus(S, ah, 0.003);
      await S.wait(3.2);
      this.unfocus(S);
      // Никто ему не отвечает. Он улетает молча
      this.heroPose('hands', 0, 3);
      S.cut(hp.clone().addScaledVector(out, 7).addScaledVector(side, 3).add(V(0, 1.4, 0)), hp.clone().add(V(0, 6, 0)), 40);
      this.hm = { mode: 'fly', vel: V(0, 3, 0), acc: V(0, 40, 0) };
      sfx.flyby?.(0.5, -1, 1.6);
      this.cam = () => { S.shot.look.lerp(_a.copy(P.pos), 0.15); };
      await S.wait(2.4);
      this.cam = null;
      this.fn2 = null;
      this.releaseExtras(fam.filter(Boolean));
    }, { hold: false });
    if (C.chapter?.run !== this) return;
    this.fn = this.fn2 = this.cam = null;
    this.stopLoops(1);
    this.folk.man.show(false);
    this.releaseExtras();
    this.hm = null;
    if (P.driven === this.drive) P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    this.heroClear(99);
    P.vel.set(0, 0, 0);
    if (P.pos.y < cp.y + 30) P.pos.y = cp.y + 60;
    B.state = 'done';
    this.day.quiet = false;
    this.startStage2();
    void ok;
  },

  // ---------------------------------------------------------------- порт и люлька
  startStage2() {
    const D = this.day;
    D.stage = 2;
    D.t2 = D.t;
    this.setupPort();
    this.setupCradle();
    this.C.score.play('c2-day', { fade: 3 });
  },

  setupPort() {
    const W = this.C.world, s = this.E.port;
    if (!s) { this.port = { state: 'done', workers: [], fires: [] }; return; }
    const roofY = s.y0 + s.h;
    const top = (dx, dz) => V(s.x + dx * (s.w / 2 - 2), roofY, s.z + dz * (s.d / 2 - 2));
    // Огонь — в дальней половине крыши, люди — у края со стороны моря
    const fires = [top(-0.6, -0.5), top(-0.1, -0.7), top(-0.7, 0.2)].map((p) => W.fire.add(p, { size: 2.6, life: 1e6 }));
    const workers = [];
    for (let i = 0; i < 3; i++) {
      const p = top(0.75, -0.3 + i * 0.3);
      const q = this.extra(p, top(0, 0).add(V(30, 0, 0)), { wave: i !== 1 ? 1 : 0, armL: i === 1 ? -2.6 : 0, look: 0.2 });
      if (q) { q.portHome = p.clone(); workers.push(q); }
    }
    const fireL = this.sfx.fire();
    this.loops.push(fireL);
    this.port = { state: 'on', workers, fires, roofY, c: top(0, 0), fireL };
  },

  portTick() {
    const Pt = this.port;
    if (!Pt || Pt.state !== 'on') return;
    Pt.fireL?.place(Math.min(1, 300 / Math.max(60, Pt.c.distanceTo(this.C.camera.position))) * 0.8, Pt.c);
    Pt.fireL?.crackle?.(1);
    // Спасён — тот, кого сняли с крыши и поставили (или он уже внизу)
    let left = 0;
    for (const w of Pt.workers) {
      if (w.saved) continue;
      if (w.state !== 'actor' && w.state !== 'held' && (w.pos.y < Pt.roofY - 3 || w.pos.distanceTo(w.portHome) > 25)) w.saved = true;
      else left++;
    }
    if (!left) {
      Pt.state = 'done';
      for (const e of Pt.fires) e.life = e.t + 6;
      Pt.fireL?.stop(4);
      this.extras = this.extras.filter((p) => !Pt.workers.includes(p));
    }
  },

  setupCradle() {
    const Cr = this.cradle, E = this.E, W = this.C.world;
    Cr.state = 'hang';
    Cr.t = 0;
    Cr.pos = E.hang.clone();
    Cr.q = new THREE.Quaternion();
    Cr.g.visible = true;
    this.cables.visible = true;
    Cr.people = [];
    const spots = [V(-1.1, 0.06, 0), V(1.3, 0.06, 0.05)];
    for (let i = 0; i < 2; i++) {
      const q = this.extra(E.hang.clone(), E.hang.clone().add(V(10, 0, 0)), { armL: i ? -2.4 : -1.4, armR: i ? -1.2 : -2.2, look: i ? -0.3 : 0.3 });
      if (q) { q.cradleAt = spots[i]; Cr.people.push(q); }
    }
    // Как система захвата для героя (P.held.sys): держит над головой, ставит, бросать не даём
    Cr.sys = {
      hold: () => {},
      setHeld: (ref, p, q) => { Cr.pos.copy(p).addScaledVector(UP, 0.25); Cr.q.copy(q).multiply(_q.setFromAxisAngle(UP, Math.PI / 2)); },
      put: () => {},
      throwObj: () => {},
      damageCar: () => {},
    };
    this.cradleTick(0);
  },

  cradleTick(dt) {
    const Cr = this.cradle;
    if (Cr.state === 'off') return;
    Cr.t += dt;
    const E = this.E;
    if (Cr.state === 'hang') {
      // Висит на одном тросе: оборванный конец опустился, ветер качает
      Cr.pos.copy(E.hang).add(_a.set(Math.sin(Cr.t * 0.9) * 0.25, 0, 0));
      Cr.q.setFromEuler(_e.set(0, 0, 0)).multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), 0.42 + Math.sin(Cr.t * 1.3) * 0.05));
      // Тросы: целый — к крыше над высоким концом, оборванный — обрывок
      const hi = _a.set(0, 1.0, -2.1).applyQuaternion(Cr.q).add(Cr.pos);
      this.cableA.position.copy(hi);
      this.cableA.scale.set(1, Math.max(1, 310 - hi.y), 1);
      this.cableA.rotation.set(0, 0, 0);
      const lo = _b.set(0, 1.0, 2.1).applyQuaternion(Cr.q).add(Cr.pos);
      this.cableB.position.copy(lo);
      this.cableB.scale.set(1, 3.5, 1);
      this.cableB.rotation.set(0.3 + Math.sin(Cr.t * 2) * 0.2, 0, 0.2);
    } else this.cables.visible = false;
    Cr.g.position.copy(Cr.pos);
    Cr.g.quaternion.copy(Cr.q);
    // Люди внутри — вместе с люлькой (поставили — они уже не наши)
    if (Cr.state !== 'placed') for (const p of Cr.people) {
      if (p.state !== 'actor') continue;
      p.pos.copy(p.cradleAt).applyQuaternion(Cr.q).add(Cr.pos);
      _e.setFromQuaternion(Cr.q, 'YXZ');
      p.heading = _e.y + Math.PI / 2;
    }
  },

  // До хода героя: R по люльке — взять её целиком; брошенное в главе не бросаем
  preUpdate(C, input) {
    const P = this.P, Cr = this.cradle;
    if (this.phase !== 'day' || !P) return;
    const mine = P.held && (P.held.ref === this.bridge?.car || P.held.kind === 'cradle' || this.port?.workers?.includes(P.held.ref));
    if (input.grab && mine) { input.grab = false; return; }
    if (input.grab && !P.held && Cr.state === 'hang' && P.center.distanceTo(Cr.pos) < GRAB_CRADLE) {
      input.grab = false;
      Cr.state = 'held';
      P.held = { kind: 'cradle', sys: Cr.sys, ref: Cr };
      P.vel.multiplyScalar(0.3);
      const W = C.world;
      W.audio?.metal(0.5, Cr.pos);
      W.effects?.shockwave(P.center.clone(), { type: 'sphere', radius: 8, life: 0.35, opacity: 0.35 });
      C.score.play('c2-lift', { fade: 0.8 });
    }
  },

  // После хода героя: у земли или крыши — E поставить люльку
  cradleInteract(input) {
    const P = this.P, Cr = this.cradle, W = this.C.world;
    if (Cr.state !== 'held') return;
    if (P.held?.ref !== Cr) { Cr.state = 'hang'; return; }
    const g = W.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
    if (P.pos.y - g < 6 && P.vel.length() < 12) {
      P.interactTarget = { type: 'cradle', label: 'поставить люльку' };
      if (input.interact) {
        input.interact = false;
        P.held = null;
        P.helpT = 0.6;
        const p = P.pos.clone().addScaledVector(P.facing, 3.0);
        p.y = W.city.groundHeightAt(p.x, p.z, P.pos.y + 1.5);
        const roof = p.y - groundHeight(p.x, p.z) > 3;
        Cr.pos.copy(p).add(V(0, 0.06, 0));
        Cr.q.setFromAxisAngle(UP, Math.atan2(P.facing.x, P.facing.z) + Math.PI / 2);
        Cr.state = 'placed';
        this.cradleTick(0);
        for (const q of Cr.people) {
          if (q.state !== 'actor') continue;
          const at = q.cradleAt.clone().applyQuaternion(Cr.q).add(Cr.pos).addScaledVector(P.facing, 1.2);
          at.y = p.y;
          W.people.put(q, at, Math.atan2(-P.facing.x, -P.facing.z), roof);
        }
        this.extras = this.extras.filter((q) => !Cr.people.includes(q));
        W.dust?.burst(p.clone().setY(p.y + 0.3), 6, { size: [0.8, 2.2], speed: 2.5, life: [0.4, 0.9] });
        W.audio?.metal(0.2, p);
      }
    }
  },

  // ================================================================ III–IV. Вечер и ночь: одна сцена
  async endDay() {
    const C = this.C, S = C.scene;
    this.phase = 'evening';
    C.scene.clearRadio();
    this.P.driven = this.drive;
    const gen = this.gen;
    const ok = await S.play(async (S) => {
      await S.fade(true, 1.6);
      this.clearDay();
      await this.partSam(S);
      await this.partName(S);
    }, { hold: false });
    if (this.gen !== gen) return;
    this.finish(ok);
  },

  // Всё дневное убрать: мост, порт, люлька, люди
  clearDay() {
    const B = this.bridge;
    if (B?.car && B.car.state === 'scene') B.car.state = 'none';
    this.hazard?.forEach((s) => { s.visible = false; });
    this.rail.visible = false;
    const Pt = this.port;
    if (Pt) { for (const e of Pt.fires || []) e.life = Math.min(e.life, e.t + 0.1); Pt.fireL?.stop(0.5); }
    const Cr = this.cradle;
    if (Cr.state === 'held' && this.P.held?.ref === Cr) this.P.held = null;
    Cr.state = 'off';
    Cr.g.visible = false;
    this.cables.visible = false;
    this.releaseExtras();
    this.stopLoops(0.5);
  },

  // ---------------------------------------------------------------- III. Сэм
  async partSam(S) {
    const C = this.C, P = this.P, E = this.E, f = this.folk, sam = f.sam, sfx = this.sfx, tw = this.tower;
    this.phase = 'evening';
    this.setTime(18.35, 0);
    S.setGrade('c2dusk', 0);
    P.setSkin('rescue');
    const towerP = E.at(16, -30);
    tw.group.position.copy(towerP);
    tw.group.rotation.y = Math.atan2(E.sea.x, E.sea.z);
    tw.group.visible = true;
    tw.group.updateMatrixWorld(true);
    this.isle.visible = true;
    // Сэм у сети, Адриан на ящике
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = landY;
    const netMid = this.netA.clone().lerp(this.netB, 0.5);
    const netN = V(0, 0, 0).crossVectors(UP, _a.subVectors(this.netB, this.netA).normalize()).normalize();
    if (netN.dot(_b.subVectors(this.seatA, netMid)) < 0) netN.negate();
    // Сэм — по ту сторону сети, лицом к сыну: его лицо видно сквозь ячейки
    const samAt = netMid.clone().addScaledVector(netN, -0.6);
    samAt.y = landY(samAt.x, samAt.z);
    sam.put(samAt, netMid);
    sam.pose('mend', 1, 99);
    P.root.visible = true;
    // Поза sit — с краем, где ноги свисают; на низком ящике опускаем ниже, чтобы стопы встали на песок
    const seat = this.seatA.clone().setY(this.seatA.y - 0.92);
    const faceSea = this.seatA.clone().addScaledVector(E.sea, 10);
    const toNet = _c.subVectors(netMid, seat);
    this.hm = { mode: 'sit', at: seat, face: faceSea, q: new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toNet.x, toNet.z) - 0.25) };
    this.heroClear(99);
    this.heroPose('sit', 1, 99);
    const surf = sfx.surf(), wind = sfx.wind();
    this.loops.push(surf, wind);
    let netShake = 0;
    this.fn = (dt) => {
      surf.place(0.5, _a.copy(towerP).addScaledVector(E.sea, 30).setY(SEA));
      wind.place(0.25);
      tw.update(dt, 0.7);
      // Сеть дышит на ветру, от толчка вздрагивает
      const Pn = this.net.geometry.attributes.position, Bn = this.netBase, t = S.t;
      netShake = Math.max(0, netShake - dt * 0.6);
      for (let i = 0; i < Pn.count; i++) {
        const x = Bn[i * 3], y = Bn[i * 3 + 1];
        Pn.setZ(i, Math.sin(t * 1.6 + x * 1.3 + y) * 0.05 * (0.75 - y * 0.4) + Math.sin(t * 31 + x * 4) * 0.05 * netShake);
      }
      Pn.needsUpdate = true;
    };
    C.score.play('c2-sam', { fade: 3 });
    const M = C.score.marks('c2-sam');

    // --- 15. Золотой вечер: вышка, сеть, двое
    const wide = E.at(-6, 8);
    wide.y = SEA + 1.1;
    S.cut(wide, towerP.clone().add(V(0, 2.5, 0)), 36);
    S.move({ pos: wide.clone().addScaledVector(E.along, 4).setY(SEA + 1.4), look: netMid.clone().add(V(0, 1.2, 0)), fov: 32 }, 9);
    S.hand = 0.3;
    await S.fade(false, 2.6);
    await S.wait(3.4);
    const sh = sam.head(_a).clone();
    const ah = this.heroHead(_b).clone();
    const toA = flat(_c.subVectors(ah, sh)).clone(), sideA = V(0, 0, 0).crossVectors(UP, toA);
    // Когда сидят рядом — снимаем спереди, со стороны моря, чуть со стороны собеседника
    const seated = { on: false, F: V(0, 0, 0), D: V(0, 0, 0) };
    const onSam = (k = 1.6, fov = 30, dy = -0.1) => { const h = sam.head(_a).clone(); if (seated.on) { S.cut(h.clone().addScaledVector(seated.F, k).addScaledVector(seated.D, 0.55 * k).add(V(0, -0.08, 0)), h, fov); this.focus(S, h, 0.003); return; } S.cut(h.clone().addScaledVector(toA, k).addScaledVector(sideA, 0.55 * k / 1.6).add(V(0, dy, 0)), h, fov); this.focus(S, h, 0.003); };
    const onHero = (k = 1.5) => { const h = this.heroHead(_a).clone(); if (seated.on) { S.cut(h.clone().addScaledVector(seated.F, k).addScaledVector(seated.D, -0.55 * k).add(V(0, -0.05, 0)), h, 30); this.focus(S, h, 0.003); return; } S.cut(h.clone().addScaledVector(toA, -k).addScaledVector(sideA, -0.5).add(V(0, 0.05, 0)), h, 30); this.focus(S, h, 0.003); };
    sam.look = netMid.clone().add(V(0, 0.9, 0));
    // Сквозь сеть издали, длинным объективом: ячейки размыты, лицо видно
    onSam(3.4, 18, -0.3);
    S.hand = 0.35;
    await S.wait(0.6);
    await S.say('СЭМ', 'Мост показывали шесть раз. Мать того мальчишки плакала в прямом эфире.', 4.2);
    onHero();
    await S.say('АДРИАН', 'А мужика в куртке показывали?', 2.6);
    onSam(3.4, 18, -0.3);
    await S.wait(0.6);
    await S.say('СЭМ', '(не поднимая глаз от сети) Показывали.', 2.4);
    onHero(1.3);
    this.heroPose('hands', 0.5, 2);
    await S.say('АДРИАН', 'Он прав, пап. Я держал машину, как пустую коробку.', 3.4);
    await S.say('АДРИАН', 'Если я однажды не удержу… если я разозлюсь — меня никто не остановит.', 4.4);
    this.heroPose('hands', 0, 2);
    // Сэм откладывает сеть и садится рядом
    sam.pose('mend', 0, 2.5);
    sam.look = this.heroHead(_a).clone();
    const seatB = this.seatB.clone();
    // Обходит сеть с края и садится рядом
    const netEnd = (this.netA.distanceTo(seatB) < this.netB.distanceTo(seatB) ? this.netA : this.netB).clone();
    const around = netEnd.addScaledVector(_c.subVectors(netEnd, netMid).normalize(), 0.7);
    around.y = landY(around.x, around.z);
    sam.walkTo(around, 1.0);
    sam.onStep = () => sfx.step?.(0.3, sam.pos);
    const toSeat = seatB.clone().addScaledVector(E.sea, 0.4).setY(landY(seatB.x, seatB.z));
    const two = this.seatA.clone().addScaledVector(E.sea, 1.2).addScaledVector(E.along, -4.2).setY(this.seatA.y + 0.7);
    S.cut(two, this.seatA.clone().lerp(this.seatB, 0.5).add(V(0, 0.55, 0)), 34);
    this.unfocus(S);
    await this.whenTrue(S, () => !sam.go, 5);
    sam.walkTo(toSeat, 1.0);
    await this.whenTrue(S, () => !sam.go, 6);
    sam.onStep = null;
    sam.ground = null;
    sam.put(seatB.clone().setY(seatB.y - 0.86), faceSea);
    seated.on = true;
    seated.F.copy(E.sea).setY(0).normalize();
    seated.D.copy(flat(_c.subVectors(this.heroHead(_a), sam.head(_b))));
    sam.pose('sit', 1, 3);
    sam.look = this.heroHead(_a).clone();
    await S.wait(1.0);
    onSam(1.4);
    await S.say('СЭМ', 'Вчера ты порвал крыло, как фольгу. И сразу разжал руку. Помнишь?', 4.0);
    onHero(1.3);
    await S.say('АДРИАН', 'Помню.', 1.8);
    onSam(1.3);
    await S.say('СЭМ', 'Тот, кто может порвать — и разжимает, — вот кого не надо бояться.', 4.2);
    await S.say('СЭМ', 'А тот мужик пусть боится. Пусть смотрит. Пока смотрит — ты будешь помнить, что держишь.', 5.2);
    this.unfocus(S);
    // Сэм смотрит на фонарь в вышке
    sam.look = this.lantern.getWorldPosition(_a).clone();
    const lp = this.lantern.getWorldPosition(_b).clone();
    S.cut(lp.clone().addScaledVector(E.sea, 0.9).addScaledVector(E.along, -0.5).setY(lp.y + 0.05), lp, 26);
    this.focus(S, lp, 0.004);
    await S.wait(2.0);
    this.unfocus(S);
    sam.look = this.heroHead(_a).clone();
    onSam(1.3);
    await S.say('СЭМ', 'Как они тебя назовут — их дело. Как ты себя назовёшь — твоё.', 4.0);
    onHero(1.3);
    await S.say('АДРИАН', 'Адриан — это для тебя.', 2.4);
    onSam(1.3);
    await S.say('СЭМ', '(почти улыбается) Вот и хорошо.', 2.4);
    this.unfocus(S);

    // --- 16. Второй толчок: сеть вздрагивает, стаканы звякают, над горами пыль
    await this.whenTrue(S, () => C.score.at >= M.quake - 0.4, 10);
    netShake = 1;
    sfx.mtTone?.(0.9);
    this.clink();
    // Из-за их спин: двое на ящиках, перед ними вздрагивает сеть
    const midS = this.seatA.clone().lerp(this.seatB, 0.5);
    S.cut(midS.clone().addScaledVector(E.sea, -3.4).addScaledVector(E.along, 1.6).add(V(0, 1.0, 0)), midS.clone().addScaledVector(E.sea, 2.2).add(V(0, 0.7, 0)), 36);
    await S.wait(1.6);
    // Через их плечи — горы на северо-западе, пыль на горизонте
    this.dust.show({ kind: 'dust', at: [E.mt.x, E.mt.z], r: 1 });
    const toMt = flat(_a.subVectors(E.mt, this.seatA)).clone();
    const back = this.seatA.clone().lerp(this.seatB, 0.5).addScaledVector(toMt, -2.2).add(V(0, 0.95, 0));
    S.cut(back, back.clone().addScaledVector(toMt, 1000).setY(back.y + 8), 24);
    sam.look = E.mt.clone();
    this.hm.face = E.mt.clone();
    S.hand = 0.3;
    await S.wait(1.6);
    sfx.radio?.(0.5);
    await S.say('МИРА · ГОРОД FM', '…второй толчок в горах за два дня. Сейсмологи говорят: ничего опасного…', 4.6);
    // Сэм выключает радио
    sam.pose('present', 0.6, 4);
    sfx.radio?.(0.25);
    await S.wait(0.7);
    sam.pose('present', 0, 3);
    sam.look = this.heroHead(_a).clone();
    this.dust.hide();
    // Адриан смотрит на горы дольше, чем отец
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toMt, 1.3).addScaledVector(V(0, 0, 0).crossVectors(UP, toMt), 0.5), hh, 28);
    this.focus(S, hh, 0.003);
    await S.wait(3.4);
    this.unfocus(S);
    await S.fade(true, 2.0);
    this.stopLoops(0.5);
    this.fn = null;
    sam.show(false);
    tw.group.visible = false;
    this.isle.visible = false;
  },

  // Стаканы на столике: тонкий звон
  clink() {
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    const out = this.C.sfx.bus?.() || A.out?.(this.E.at(16, -30));
    for (let i = 0; i < 4; i++) A.tone?.({ dur: 0.35, from: 2600 + i * 410, to: 2580 + i * 410, gain: 0.03, delay: i * 0.07 + Math.random() * 0.05, dest: out });
  },

  // ---------------------------------------------------------------- IV. Имя
  async partName(S) {
    const C = this.C, P = this.P, E = this.E, f = this.folk, mira = f.mira, sfx = this.sfx, W = C.world, St = this.studio;
    this.phase = 'night';
    this.setTime(22.1, 0);
    S.setGrade('c2night', 0);
    P.setSkin('suit');
    this.heroClear(99);
    // Звёзды в окнах вокруг главной башни
    const sp = E.spire;
    this.wstars.build(W.city, sp, 1250);
    this.wstars.mesh.visible = true;
    const WS = this.wstars.u.uReveal;
    WS.value = 0;
    // Шпиль: если его нет (снесли) — крыша башни
    const tipAlive = !!W.city.segAt(_a.set(sp.x, 474, sp.z));
    const top = sp.clone().setY(tipAlive ? 480 : W.city.groundHeightAt(sp.x, sp.z, 470));
    P.root.visible = false;
    this.hm = { mode: 'hover', at: top.clone() };
    // Студия: в воздухе над кварталом, окном на башню; сама её коробка снаружи не видна
    const sP = this.studioSpot(sp);
    const toTower = flat(_a.subVectors(sp, sP)).clone();
    St.group.position.copy(sP);
    St.group.rotation.y = Math.atan2(toTower.x, toTower.z);
    St.group.updateMatrixWorld(true);
    const sAt = (x, y, z) => St.group.localToWorld(V(x, y, z));
    const wind = sfx.wind();
    this.loops.push(wind);
    let windK = 0.1;
    this.fn = (dt) => { wind.place(windK); };
    C.score.play('c2-name', { fade: 2 });
    const M = C.score.marks('c2-name');
    const reveal = (to, t) => { this.revealTo = { from: WS.value, to, t0: S.t, dur: t }; if (S.skipping) WS.value = to; };

    // --- 17. Пролёт над ночным городом: звёзды в окнах — сначала несколько, потом кварталы
    const a0 = sp.clone().add(V(520, 140, 760)), a1 = sp.clone().add(V(300, 120, 420));
    S.cut(a0, sp.clone().add(V(120, 30, 220)), 40);
    S.move({ pos: a1, look: sp.clone().add(V(-60, 40, 0)), fov: 38 }, 12);
    S.hand = 0.25;
    reveal(0.25, 9);
    await S.fade(false, 2.4);
    // Студия: Мира, ночной эфир
    St.group.visible = true;
    St.lamp.intensity = 10;
    St.fill.intensity = 3;
    mira.show(true);
    mira.clearPoses(99);
    mira.ground = null;
    mira.put(sAt(0, 0, 0.35), sAt(0, 0, -3));
    mira.look = sAt(0, 1.55, -2);
    mira.pose('lean', 0.4, 99);
    await S.say('МИРА · ГОРОД FM', 'Сегодня мне весь день пишут.', 2.4);
    const mh = mira.head(_a).clone();
    S.cut(sAt(0.9, 1.5, -1.6), mh.clone(), 32);
    this.focus(S, mh, 0.003);
    S.hand = 0.3;
    C.indoor = true;
    await S.say('МИРА', '«Он поймал машину моего брата». «Он снял моего отца с крыши».', 4.0);
    await S.say('МИРА', 'Один человек написал: «Я его боюсь». Это тоже честно.', 4.0);
    this.unfocus(S);
    // Окно со звездой крупно
    C.indoor = false;
    reveal(0.6, 7);
    const wq = this.wstars.nearest(sp.clone().add(V(220, 30, 260)), 0.2);
    if (wq) {
      const wc = wq.p.clone().addScaledVector(wq.n, 9).add(V(0, -1.5, 0));
      S.cut(wc, wq.p, 26);
      S.move({ pos: wq.p.clone().addScaledVector(wq.n, 6).add(V(0, -0.8, 0)), look: wq.p, fov: 24 }, 6);
      this.focus(S, wq.p, 0.002);
    }
    const ans = C.flag('c2name');
    const said = ans === 0 ? '«Просто спасатель», — сказал он мне утром.' : ans === 1 ? '«Имя — не главное», — сказал он мне утром.' : 'Утром я спросила, как его зовут. Он не ответил. Он улыбнулся.';
    await S.say('МИРА · ГОРОД FM', said, 4.2);
    this.unfocus(S);
    // Студия ближе
    C.indoor = true;
    const mh2 = mira.head(_a).clone();
    S.cut(sAt(0.45, 1.55, -0.9), mh2, 30);
    this.focus(S, mh2, 0.003);
    await S.say('МИРА', 'Но городу нужно как-то тебя звать. Посмотри в окна. Каждое второе сегодня — звезда.', 5.2);
    await S.say('МИРА', 'Мы будем звать тебя так, как ты на нас смотришь.', 3.6);
    this.unfocus(S);
    C.indoor = false;
    // Широко: весь город в звёздах — «…Надежда»
    reveal(1, 5);
    const far = sp.clone().add(V(900, 260, 1100));
    S.cut(far, sp.clone().add(V(0, -120, 0)), 34);
    S.move({ pos: far.clone().add(V(-120, 20, -160)), look: sp.clone().add(V(0, -100, 0)), fov: 30 }, 9);
    await this.whenTrue(S, () => C.score.at >= M.name - 0.2, 12);
    St.group.visible = false;
    St.lamp.intensity = St.fill.intensity = 0;
    mira.show(false);
    await S.say('МИРА · ГОРОД FM', '…Надежда.', 3.0);

    // --- 18. Шпиль: рамка во весь экран
    P.root.visible = true;
    const toCity = flat(_a.set(sp.x + 800 - top.x, 0, sp.z + 900 - top.z)).clone();
    this.hm = { mode: 'hover', at: top.clone(), q: new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toCity.x, toCity.z)) };
    P.capeWind = V(0, 0, 0).addScaledVector(V(0, 0, 0).crossVectors(UP, toCity), 7).addScaledVector(toCity, -3);
    windK = 0.55;
    this.spireLamp.position.copy(top).addScaledVector(toCity, 2.6).add(V(0, 0.4, 0));
    this.spireLamp.intensity = 9;
    const sideC = V(0, 0, 0).crossVectors(UP, toCity);
    S.frame(0, 1.6);
    S.cut(top.clone().addScaledVector(toCity, 34).addScaledVector(sideC, -18).add(V(0, 6, 0)), top.clone().add(V(0, 1.2, 0)), 30);
    S.move({ pos: top.clone().addScaledVector(toCity, 26).addScaledVector(sideC, -12).add(V(0, 3, 0)), look: top.clone().add(V(0, 1.2, 0)), fov: 28 }, 7);
    S.hand = 0.3;
    await S.wait(5.0);
    // Через плечо: под ним город в бумажных звёздах
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toCity, -2.6).addScaledVector(sideC, 1.2).add(V(0, 0.7, 0)), hh.clone().addScaledVector(toCity, 400).setY(top.y - 380), 34);
    this.focus(S, hh, 0.0015);
    await S.wait(4.0);
    this.unfocus(S);
    // Луна над морем: он поднимает глаза, рука сама тянется к груди
    const moon = V(179000, 568000, -359000);
    const toMoon = moon.clone().sub(top).normalize();
    const mFlat = flat(_b.copy(toMoon)).clone();
    this.hm.q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(mFlat.x, mFlat.z));
    await S.wait(0.3);
    this.heroPose('lookUp', 1, 1.5);
    const hh2 = this.heroHead(_a).clone();
    // Снизу из-за спины: голова — силуэтом рядом с Луной
    S.cut(hh2.clone().addScaledVector(mFlat, -1.2).addScaledVector(V(0, 0, 0).crossVectors(UP, mFlat), 0.45).add(V(0, -1.5, 0)), hh2.clone().addScaledVector(toMoon, 40), 34);
    await S.wait(1.8);
    this.heroPose('chest', 1, 1.6);
    // Звезда на груди тихо светится — не ему, а чему-то далеко в море
    this.glowT = 0;
    await S.wait(2.6);
    S.cut(hh2.clone().addScaledVector(mFlat, 1.1).add(V(0, -0.35, 0.2)), this.heroChest(_a).clone().add(V(0, 0.15, 0)), 30);
    this.focus(S, this.heroChest(_a), 0.003);
    await S.wait(2.4);
    this.unfocus(S);
    this.heroPose('chest', 0, 1.2);
    this.heroPose('lookUp', 0, 1.2);
    // Последний кадр: ветер поднимает плащ, тема уходит вместе с кадром
    S.cut(top.clone().addScaledVector(toCity, -22).addScaledVector(sideC, 9).add(V(0, -4, 0)), top.clone().add(V(0, 1.5, 0)).addScaledVector(toCity, 30), 32);
    S.move({ pos: top.clone().addScaledVector(toCity, -30).addScaledVector(sideC, 12).add(V(0, -2, 0)), look: top.clone().add(V(0, 1.5, 0)).addScaledVector(toCity, 30), fov: 30 }, 8);
    this.hm.q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toCity.x, toCity.z));
    await this.whenTrue(S, () => C.score.at >= M.end - 3, 10);
    await S.fade(true, 3);
    S.frame(1, 0);
    this.glowT = null;
    this.chestGlow.visible = false;
  },

  // Место для студии: над кварталом между башней и пляжем, выше крыш
  studioSpot(sp) {
    const city = this.C.world.city;
    const base = sp.clone().add(V(460, 0, 520));
    for (let y = 70; y < 400; y += 15) {
      let free = true;
      for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4], [0, 0]]) for (const dy of [0, 3.2]) if (city.segAt(_a.set(base.x + dx, y + dy, base.z + dz), 1)) free = false;
      if (free) return base.setY(y);
    }
    return base.setY(420);
  },

  // ---------------------------------------------------------------- кадр за кадром
  update(C, dt, realDt, input) {
    const S = C.scene, P = this.P;
    if (!this.E || !P) return;
    if (this.choice) this.choiceTick(realDt, input);
    if (S.on) { this.fn?.(dt, realDt); this.fn2?.(dt, realDt); }
    if (this.phase === 'day') {
      if (!S.on) this.dayTick(dt, realDt, input);
      this.bridgeTick(dt, realDt);
      this.cradleTick(dt);
      if (!S.on) this.cradleInteract(input);
    } else if (this.bridge?.state === 'drop' || this.bridge?.state === 'sink') this.bridgeTick(dt, realDt);
    // Рисунок в руках девочки
    if (this.sheetIn && this.folk) {
      const g = this.folk.girl, sh = this.sheet;
      sh.visible = g.visible;
      const L = g.bone('LeftHand', _a), R = g.bone('RightHand', _b);
      sh.position.copy(L).lerp(R, 0.5);
      _c.set(Math.sin(g.yaw), 0, Math.cos(g.yaw));
      if (this.sheetIn === 'girl') { sh.position.addScaledVector(UP, 0.12); sh.quaternion.setFromEuler(_e.set(-0.9, g.yaw, 0)); }
      else { sh.position.addScaledVector(_c, 0.08); sh.quaternion.setFromEuler(_e.set(0, g.yaw, 0)); }
    }
    // Микрофон в руке Миры: головкой к лицу
    if (this.mic && this.folk) {
      const m = this.folk.mira;
      this.mic.visible = m.visible && (m.w.mic || 0) > 0.5;
      if (this.mic.visible) {
        m.bone('RightHand', this.mic.position);
        m.head(_a);
        _b.subVectors(_a, this.mic.position).normalize();
        this.mic.quaternion.setFromUnitVectors(UP, _b);
        this.mic.position.addScaledVector(_b, 0.03);
      }
    }
    // Звезда на груди светится: мягкий вдох и выдох
    if (this.glowT != null) {
      this.glowT += realDt;
      const k = Math.min(1, this.glowT / 1.2) * (0.7 + 0.3 * Math.sin(this.glowT * 2.2));
      this.chestGlow.visible = true;
      this.heroChest(this.chestGlow.position);
      this.chestGlow.material.opacity = 0.75 * k;
      this.chestGlow.scale.setScalar(0.25 + 0.2 * k);
    }
    // Проявление звёзд в окнах
    if (this.revealTo) {
      const R = this.revealTo, k = Math.min(1, (S.t - R.t0) / R.dur);
      this.wstars.u.uReveal.value = R.from + (R.to - R.from) * THREE.MathUtils.smoothstep(k, 0, 1);
      if (k >= 1) this.revealTo = null;
    }
    this.flyTick(dt);
    if (this.folk) for (const k in this.folk) this.folk[k].update(dt);
    this.spray.update(dt);
    this.smoke.update(dt);
    this.dust.update(realDt, C.camera);
    const hp = this.hp;
    if (hp) {
      hp.t += dt;
      for (const n in hp.to) hp.w[n] = hp.w[n] + (hp.to[n] - (hp.w[n] || 0)) * (1 - Math.exp(-(hp.rates[n] || 3) * realDt)) || 0;
      if (P.model.overlay !== this.overlay && !C.unease?.hand) P.model.overlay = this.overlay;
    }
    if (S.on) this.cam?.(dt, realDt);
  },

  // Глава пройдена (или пропущена): ночь, герой на шпиле — дальше свободный полёт
  finish(played) {
    const C = this.C;
    if (!C || C.chapter?.run !== this) return;
    this.cleanup(true);
    C.score.stop(played ? 3 : 0.5);
    C.complete();
  },

  cleanup(done = false) {
    const C = this.C, P = this.P, W = C.world;
    this.phase = 'done';
    this.fn = this.fn2 = this.cam = null;
    this.hm = null;
    this.revealTo = null;
    this.glowT = null;
    if (this.choice) { this.choice = null; this.closeChoice(); }
    this.stopLoops(0.5);
    this.sfx?.stopAll(0.5);
    C.scene.clearRadio();
    if (this.newsWas !== undefined) { W.news = this.newsWas; this.newsWas = undefined; }
    if (this.folk) {
      if (this.bridge || this.port || this.cradle?.state !== 'off') this.clearDay();
      this.releaseExtras();
      this.resetAll();
    }
    if (this.dlg) this.closeChoice();
    const env = C.env;
    if (this.envWas) {
      if (!done) { env.hour = this.envWas.hour; env.weatherIndex = this.envWas.weather; }
      env.timeScale = this.envWas.timeScale;
      env.nextLightning = this.envWas.nextLightning;
      env.envDirty = true;
      env.applyAtmosphere();
      this.envWas = null;
    }
    C.lights.release();
    C.indoor = false;
    P.setSkin(P.wardrobe);
    P.capeWind = null;
    P.landT = 0;
    if (P.model.overlay === this.overlay) P.model.overlay = null;
    P.poseQ = null;
    P.faceAt = null;
    P.root.visible = true;
    if (P.held && (P.held.kind === 'cradle')) P.held = null;
    if (P.driven === this.drive) P.driven = null;
    if (done) {
      // На шпиле главной башни, ночью
      const sp = this.E.spire, alive = !!W.city.segAt(_a.set(sp.x, 474, sp.z));
      P.pos.copy(sp).setY(alive ? 481 : W.city.groundHeightAt(sp.x, sp.z, 470) + 1);
      C.camRig.yaw = Math.atan2(-800, -900);
      C.camRig.pitch = -0.15;
    }
    P.vel.set(0, 0, 0);
    P.grounded = false;
    document.getElementById('story-fade').classList.remove('on');
  },

  stop(C) {
    this.gen = (this.gen || 0) + 1;
    C.indoor = false;
    if (this.C) this.cleanup(false);
    C.score.stop(0.3);
  },
};
