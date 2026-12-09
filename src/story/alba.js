import * as THREE from 'three';
import { WORLD } from '../config.js';
import { groundHeight } from '../world/layout.js';
import { glowSprite } from './props.js';

// Реквизит главы 3 «Выше неба» (docs/story.md, раздел 8):
//  · Capsule — спускаемая капсула «Альбы»: корпус, теплозащита с трещиной, иллюминаторы, поручень у люка,
//    двигатели ориентации, кабина изнутри (три ложемента, приборы), тормозной и основной парашюты;
//  · Plasma — огонь входа в атмосферу: оболочка у днища и длинный хвост по следу;
//  · SeaGlow — золотая искра в воде над обломками Врат: видна с высоты и с Луны;
//  · Seabed — дно у обломков: песок, взвесь, лучи сверху, золотой контур кольца;
//  · Rift — раскол горы-великана: трещина по склону, красный свет изнутри.

const UP = new THREE.Vector3(0, 1, 0);
const SEA = WORLD.waterLevel ?? -1.5;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();

const NOISE = `
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }`;

// ---------------------------------------------------------------- текстуры
// Обшивка: светлые панели, швы, нагар к днищу (v = 0 — днище)
function hullTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#d9d6cf';
  g.fillRect(0, 0, 512, 256);
  // Панели
  g.strokeStyle = 'rgba(60,60,60,0.35)';
  g.lineWidth = 1.5;
  for (let x = 0; x < 512; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  for (let y = 24; y < 256; y += 38) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  // Тёмный пояс с надписью
  g.fillStyle = '#23272e';
  g.fillRect(0, 150, 512, 22);
  g.fillStyle = '#d9d6cf';
  g.font = 'bold 16px sans-serif';
  for (let x = 30; x < 512; x += 256) g.fillText('АЛЬБА', x, 167);
  // Нагар от днища: прошлые входы
  const gr = g.createLinearGradient(0, 256, 0, 120);
  gr.addColorStop(0, 'rgba(40,28,18,0.85)'); gr.addColorStop(1, 'rgba(40,28,18,0)');
  g.fillStyle = gr;
  g.fillRect(0, 120, 512, 136);
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(30,20,12,${Math.random() * 0.25})`; g.fillRect(Math.random() * 512, 180 + Math.random() * 76, 1 + Math.random() * 3, 4 + Math.random() * 20); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// Трещина теплозащиты: светлое — то, что горит
function crackMap() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const crack = (x, y, a, len, w) => {
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      a += (Math.random() - 0.5) * 0.7;
      x += Math.cos(a) * 7; y += Math.sin(a) * 7;
      g.lineTo(x, y);
      if (w > 1.2 && Math.random() < 0.12) { g.stroke(); crack(x, y, a + (Math.random() - 0.5) * 2, len * 0.4 | 0, w * 0.6); g.beginPath(); g.moveTo(x, y); g.lineWidth = w; }
    }
    g.stroke();
  };
  crack(70, 90, 0.5, 22, 4);
  crack(130, 140, -2.2, 12, 2.5);
  const t = new THREE.CanvasTexture(cv);
  return t;
}

// Купол парашюта: оранжевые и белые клинья
function chuteTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 64;
  const g = cv.getContext('2d');
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f2efe8' : '#e2601c'; g.fillRect(i * 32, 0, 32, 64); }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let i = 0; i < 16; i++) g.fillRect(i * 32, 0, 1.5, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- капсула
// Оси капсулы: +Y — от днища к люку. Высота ~3,4 м, днище — диаметр 4,1 м
export class Capsule {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    // Белая обшивка под прямым солнцем без атмосферы выгорала в пятно: держим её светло-серой, текстура видна
    const hull = new THREE.MeshStandardMaterial({ map: hullTexture(), color: 0x9d9c97, roughness: 0.7, metalness: 0.15 });
    // Профиль вращения: днище чуть выпуклое, конус к люку, горловина
    const prof = [[0, -0.14], [1.1, -0.1], [1.95, 0.02], [2.05, 0.2], [1.96, 0.36], [1.02, 2.9], [0.78, 3.0], [0.72, 3.38], [0, 3.38]].map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), hull);
    body.castShadow = true;
    g.add(body);
    // Теплозащита: тёмный диск снизу, трещина светится, когда капсула горит
    this.shieldMat = new THREE.MeshStandardMaterial({ color: 0x2c2118, roughness: 0.9, metalness: 0.05, emissive: new THREE.Color(1.6, 0.55, 0.15), emissiveMap: crackMap(), emissiveIntensity: 0 });
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.15, 0.2, 48), this.shieldMat);
    shield.position.y = -0.06;
    g.add(shield);
    this.shield = shield;
    // Иллюминаторы (+X — у кресла командира) и поручень у люка
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a0d12, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false });
    const rimM = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.4, metalness: 0.7 });
    this.windows = [];
    for (const a of [0, 2.2]) {
      const w = new THREE.Group();
      const r = 1.02 + (1.96 - 1.02) * (1 - (2.15 - 0.36) / (2.9 - 0.36));
      w.position.set(Math.cos(a) * r, 2.15, Math.sin(a) * r);
      // Нормаль борта: наружу и чуть вверх (наклон конуса)
      const n = _a.set(Math.cos(a), 0.4, Math.sin(a)).normalize();
      w.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      const pane = new THREE.Mesh(new THREE.CircleGeometry(0.19, 24), glass);
      pane.position.z = 0.01;
      pane.renderOrder = 3;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 24), rimM);
      w.add(pane, rim);
      g.add(w);
      this.windows.push(w);
    }
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 16, Math.PI), rimM);
    rail.position.set(0.86, 2.62, -0.45);
    rail.rotation.set(0, Math.PI / 2 + 0.4, Math.PI / 2);
    g.add(rail);
    this.rail = rail;
    // Двигатели ориентации: короткие белые пшики
    this.jets = [];
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4, s = glowSprite(new THREE.Color(0.9, 0.95, 1.0), 1.4, { soft: 0.3 });
      s.position.set(Math.cos(a) * 1.25, 2.55, Math.sin(a) * 1.25);
      s.material.opacity = 0;
      g.add(s);
      this.jets.push({ s, k: 0 });
    }
    this.buildCabin();
    this.buildChutes();
    g.visible = false;
    scene.add(g);
    this.vel = new THREE.Vector3();
    this.spin = new THREE.Vector3();
    this.burn = 0;          // накал теплозащиты 0..1
    this.t = 0;
  }

  // Кабина изнутри: оболочка, три ложемента, приборы; красная тревога и тёплый плафон
  buildCabin() {
    const c = this.cabin = new THREE.Group();
    const wall = new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.75, metalness: 0.2, side: THREE.BackSide });
    const prof = [[1.7, 0.3], [1.0, 2.75], [0.62, 2.85]].map(([r, y]) => new THREE.Vector2(r, y));
    c.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 32), wall));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.3;
    c.add(floor);
    // Ложементы: лежат на спине, ногами к стене напротив иллюминатора (+X)
    const seatM = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7 });
    this.seats = [];
    for (const z of [-0.62, 0, 0.62]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.56), seatM);
      s.position.set(0.05, 0.62, z);
      s.rotation.z = 0.32;
      c.add(s);
      this.seats.push(new THREE.Vector3(0.05, 0.72, z));
    }
    // Приборная доска над головами: экраны и лампочки
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 1.5), new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.5, metalness: 0.4 }));
    panel.position.set(0.55, 2.0, 0);
    panel.rotation.z = -0.9;
    c.add(panel);
    this.leds = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.05), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.2, 0.12), toneMapped: false }));
      m.position.set(0.49, 1.86 + (i % 2) * 0.18, -0.6 + (i >> 1) * 0.17);
      m.rotation.set(0, -Math.PI / 2, 0.9);
      c.add(m);
      this.leds.push(m);
    }
    this.alarm = new THREE.PointLight(0xff2a14, 0, 5, 1.8);
    this.alarm.position.set(0.3, 2.1, 0);
    c.add(this.alarm);
    this.lamp = new THREE.PointLight(0xdfe6ff, 0, 5, 1.6);
    this.lamp.position.set(-0.4, 2.3, 0.2);
    c.add(this.lamp);
    c.visible = false;
    this.group.add(c);
  }

  // Парашюты: купол — полусфера с клиньями, стропы — к горловине
  buildChutes() {
    const mat = new THREE.MeshStandardMaterial({ map: chuteTexture(), roughness: 0.85, side: THREE.DoubleSide });
    const lineM = new THREE.LineBasicMaterial({ color: 0x4a4a4a, transparent: true, opacity: 0.7 });
    const make = (r, L) => {
      const g = new THREE.Group();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), mat);
      dome.position.y = L;
      g.add(dome);
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, rr = r * Math.sin(Math.PI * 0.42), y = L + r * Math.cos(Math.PI * 0.42);
        pts.push(0, 0, 0, Math.cos(a) * rr, y, Math.sin(a) * rr);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.add(new THREE.LineSegments(geo, lineM));
      g.position.y = 3.38;
      g.visible = false;
      this.group.add(g);
      return { g, dome, k: 0, to: 0, r, L };
    };
    this.drogue = make(2.2, 14);
    this.main = make(10.5, 30);
  }

  show(on) { this.group.visible = on; }

  // Двигатель ориентации i пшикнул
  puff(i, k = 1) { const j = this.jets[i % 4]; j.k = Math.max(j.k, k); }

  update(dt) {
    this.t += dt;
    const g = this.group;
    for (const j of this.jets) { j.k = Math.max(0, j.k - dt * 6); j.s.material.opacity = j.k * 0.9; j.s.scale.setScalar(0.6 + j.k * 1.2); }
    // Накал: трещина горит ярче, края днища светятся
    this.shieldMat.emissiveIntensity = this.burn * (2.2 + 0.6 * Math.sin(this.t * 23) * Math.sin(this.t * 7.1));
    if (this.cabin.visible) {
      const blink = Math.sin(this.t * 7) > 0 ? 1 : 0.25;
      for (let i = 0; i < this.leds.length; i++) this.leds[i].visible = (i * 7 + Math.floor(this.t * 3)) % 5 !== 0;
      this.alarm.intensity = this.alarmK * 9 * blink;
      this.lamp.intensity = this.lampK * 3;
    } else this.alarm.intensity = this.lamp.intensity = 0;
    // Парашюты наполняются с перехлёстом: купол раздувается и чуть «дышит»
    for (const c of [this.drogue, this.main]) {
      c.k += (c.to - c.k) * Math.min(1, dt * (c.to > c.k ? 2.4 : 1.2));
      c.g.visible = c.k > 0.01 && g.visible;
      const k = c.k, br = 1 + 0.04 * Math.sin(this.t * 2.3 + c.r);
      c.dome.scale.set(Math.max(0.05, k) * br, Math.max(0.2, k), Math.max(0.05, k) * br);
      c.dome.position.y = c.L * (0.4 + 0.6 * Math.min(1, k * 1.4));
    }
  }

  get alarmK() { return this._alarm ?? 0; }
  set alarmK(v) { this._alarm = v; }
  get lampK() { return this._lamp ?? 0; }
  set lampK(v) { this._lamp = v; }

  // Точка в мире по осям капсулы
  local(x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyMatrix4(this.group.matrixWorld); }
  axis(out = new THREE.Vector3()) { return out.set(0, 1, 0).applyQuaternion(this.group.quaternion); }
}

// ---------------------------------------------------------------- огонь входа
// Оболочка у днища (к набегающему потоку) и хвост по следу. dir — куда летит; k — сила; r — радиус днища
const PLASMA_V = `
  varying vec3 vP, vN, vV; varying vec2 vUv;
  void main() {
    vUv = uv; vP = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const PLASMA_F = `
  uniform float uK, uT, uTail; varying vec3 vP, vN, vV; varying vec2 vUv;
  ${NOISE}
  void main() {
    float f = 1.0 - abs(dot(vN, vV));
    float n = fbm(vP * 1.6 + vec3(0.0, -uT * 9.0, uT * 2.0));
    float a, heat;
    if (uTail > 0.5) {
      // Хвост: от днища (along = 1) к концу (0) остывает и рвётся; у цилиндра uv.y = 1 сверху, а верх — дальний конец
      float along = 1.0 - vUv.y;
      heat = along * (0.55 + 0.6 * n);
      a = uK * pow(along, 1.6) * smoothstep(0.15, 0.6, n + along * 0.5) * (0.35 + 0.65 * f);
    } else {
      heat = 0.75 + 0.5 * n;
      a = uK * (0.35 + 0.9 * pow(f, 1.4)) * (0.6 + 0.6 * n);
    }
    vec3 c = mix(vec3(0.9, 0.18, 0.03), vec3(1.0, 0.55, 0.12), smoothstep(0.2, 0.7, heat));
    c = mix(c, vec3(1.0, 0.92, 0.75), smoothstep(0.8, 1.15, heat));
    gl_FragColor = vec4(c * 3.2 * a, a);
  }`;

export class Plasma {
  constructor(scene) {
    this.u = { uK: { value: 0 }, uT: { value: 0 }, uTail: { value: 0 } };
    const mk = (tail) => new THREE.ShaderMaterial({
      uniforms: { ...this.u, uTail: { value: tail } }, vertexShader: PLASMA_V, fragmentShader: PLASMA_F,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    this.group = new THREE.Group();
    // Оболочка: приплюснутая полусфера перед днищем (в осях: -Y — навстречу потоку)
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 16, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), mk(0));
    this.shell.scale.set(1.25, 0.9, 1.25);
    // Хвост: открытый конус назад по следу — широкий у днища (y = 0), тонкий в конце (y = 1)
    this.tail = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 1.1, 1, 24, 6, true).translate(0, 0.5, 0), mk(1));
    this.group.add(this.shell, this.tail);
    this.group.visible = false;
    scene.add(this.group);
    this.k = 0;
    this.len = 120;
  }

  // center — центр днища, dir — куда летим, r — радиус огня
  place(center, dir, r = 2.6) {
    this.group.position.copy(center);
    this.group.quaternion.setFromUnitVectors(UP, _a.copy(dir).negate());
    this.shell.scale.set(r * 1.2, r * 0.95, r * 1.2);
    this.shell.position.set(0, r * 0.15, 0);
    this.tail.scale.set(r, this.len, r);
    this.tail.position.set(0, r * 0.3, 0);
  }

  update(dt) {
    this.u.uT.value += dt;
    this.u.uK.value = this.k;
    this.group.visible = this.k > 0.005;
  }
}

// ---------------------------------------------------------------- искра в воде
// Золотой свет над обломками. Размер растёт с расстоянием (точка видна и с Луны), мягко дышит в такт звезде
export class SeaGlow {
  constructor(scene, p) {
    this.p = p.clone();
    this.at = this.p.clone();
    this.s = glowSprite(new THREE.Color(1.0, 0.74, 0.3), 1, { soft: 0.14 });
    // Золото, а не белое: ядро спрайта не должно выгорать в белый
    this.s.material.color.setRGB(1.6, 0.72, 0.16);
    this.s.material.depthTest = false;
    this.s.material.fog = false;
    this.s.renderOrder = 7;
    this.s.visible = false;
    scene.add(this.s);
    this.k = 0;
    this.beat = 0;
    this.t = 0;
  }

  update(dt, camera) {
    this.t += dt;
    this.beat = Math.max(0, this.beat - dt * 1.4);
    const d = camera.position.distanceTo(this.at);
    const k = this.k * (0.55 + 0.45 * Math.sin(this.t * 2.2) ** 2 + this.beat * 0.6);
    // С Луны точка дальше дальней плоскости камеры: ставим спрайт ближе по тому же лучу, с тем же угловым размером
    const lim = camera.far * 0.5, near = d > lim ? lim / d : 1;
    if (near < 1) this.s.position.copy(camera.position).add(_a.subVectors(this.at, camera.position).multiplyScalar(near));
    else this.s.position.copy(this.at);
    this.s.scale.setScalar(Math.max(60, d * 0.006) * near);
    this.s.material.opacity = Math.min(1, k);
    this.s.visible = k > 0.01;
  }
}

// ---------------------------------------------------------------- дно
// Песок, взвесь у камеры, лучи с поверхности и золотой контур кольца: проявляется по кругу (uK — доля окружности)
const LINE_F = `
  uniform float uK, uT; varying vec2 vUv;
  void main() {
    float a = vUv.x;
    float on = smoothstep(uK, uK - 0.02, a);
    float run = 0.6 + 0.4 * sin(a * 180.0 - uT * 4.0);
    float edge = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
    float k = on * edge * run;
    gl_FragColor = vec4(vec3(1.0, 0.72, 0.28) * 2.6 * k, k);
  }`;

export class Seabed {
  constructor(scene, c, r) {
    const g = this.group = new THREE.Group();
    this.c = c.clone();
    this.floorY = -58;
    // Песок: волнистые гряды и тёмные пятна водорослей
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const x = cv.getContext('2d');
    x.fillStyle = '#6c6650';
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2500; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,44,30' : '150,140,110'},${Math.random() * 0.25})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 4, 1 + Math.random() * 2); }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(60, 60);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(2400, 2400, 80, 80).rotateX(-Math.PI / 2);
    const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const px = P.getX(i), pz = P.getZ(i); P.setY(i, Math.sin(px * 0.05) * 0.6 + Math.sin(pz * 0.031 + px * 0.01) * 1.4 + Math.sin(px * 0.007 - pz * 0.009) * 4); }
    geo.computeVertexNormals();
    this.floor = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    this.floor.position.set(c.x, this.floorY, c.z);
    this.floor.receiveShadow = true;
    g.add(this.floor);
    // Золотой контур кольца на дне
    this.lineU = { uK: { value: 0 }, uT: { value: 0 } };
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 2.5, r + 2.5, 256, 1, 0, Math.PI * 2), new THREE.ShaderMaterial({
      uniforms: this.lineU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vec3 p = position; float a = atan(p.y, p.x) / 6.2831853 + 0.5; vUv = vec2(a, (length(p.xy) - ' + (r - 2.5).toFixed(1) + ') / 5.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: LINE_F,
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x, this.floorY + 1.2, c.z);
    g.add(ring);
    this.lineMesh = ring;
    // Лучи сверху: полосы света в толще воды
    const rayM = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uT; varying vec2 vUv; void main() { float a = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x) * vUv.y * (0.6 + 0.4 * sin(uT * 0.7 + vUv.x * 9.0)); gl_FragColor = vec4(vec3(0.5, 0.8, 0.85) * a * 0.12, a * 0.12); }',
    });
    this.rayU = rayM.uniforms;
    this.rays = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6 + Math.random() * 10, 70), rayM);
      m.position.set(c.x + (Math.random() - 0.5) * 300, -26, c.z + (Math.random() - 0.5) * 300);
      m.rotation.set(0.25, Math.random() * Math.PI, 0.15);
      g.add(m);
      this.rays.push(m);
    }
    // Взвесь: точки вокруг камеры
    const N = 900, pos = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - 0.5) * 60;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x9fc4bc, size: 0.08, transparent: true, opacity: 0.5, depthWrite: false }));
    this.motes.frustumCulled = false;
    g.add(this.motes);
    g.visible = false;
    scene.add(g);
  }

  update(dt, camera) {
    this.lineU.uT.value += dt;
    this.rayU.uT.value += dt;
    // Взвесь живёт вокруг камеры: куб 60 м, сдвиг по модулю
    const cp = camera.position;
    this.motes.position.set(Math.floor(cp.x / 60) * 60, Math.floor(cp.y / 60) * 60, Math.floor(cp.z / 60) * 60);
    this.motes.rotation.y += dt * 0.01;
  }
}

// ---------------------------------------------------------------- раскол горы
// Трещина вниз по склону, обращённому к острову: лента над рельефом, светится красным; uK — сколько её уже
// раскрылось (от вершины вниз). Плюс красный ореол над вершиной
const RIFT_F = `
  uniform float uK, uT; varying vec2 vUv;
  ${NOISE}
  void main() {
    float along = vUv.x;
    float open = smoothstep(uK, uK - 0.04, along);
    float n = fbm(vec3(along * 40.0, vUv.y * 3.0, uT * 0.6));
    float core = 1.0 - abs(vUv.y - 0.5) * 2.0;
    core = pow(max(core, 0.0), 1.5 + n);
    float k = open * core * (0.7 + 0.5 * n) * (1.0 - along * 0.45);
    vec3 c = mix(vec3(0.7, 0.04, 0.01), vec3(1.0, 0.35, 0.08), core);
    gl_FragColor = vec4(c * 3.0 * k, k);
  }`;

export class Rift {
  constructor(scene, from, toward) {
    // Вершина рядом с from: ищем самую высокую точку в округе
    let top = from.clone(), best = -1e9;
    for (let dx = -2500; dx <= 2500; dx += 250) for (let dz = -2500; dz <= 2500; dz += 250) {
      const h = groundHeight(from.x + dx, from.z + dz);
      if (h > best) { best = h; top.set(from.x + dx, h, from.z + dz); }
    }
    this.top = top;
    const dir = _a.subVectors(toward, top).setY(0).normalize().clone();
    const side = new THREE.Vector3().crossVectors(UP, dir);
    // Путь трещины: вниз к острову, с изломами
    const pts = [];
    let p = top.clone(), wob = 0;
    for (let i = 0; i <= 60; i++) {
      wob += (Math.random() - 0.5) * 0.5;
      wob *= 0.9;
      const q = top.clone().addScaledVector(dir, i * 70).addScaledVector(side, wob * 120 + Math.sin(i * 0.7) * 40);
      q.y = groundHeight(q.x, q.z) + 12;
      pts.push(q);
    }
    this.pts = pts;
    // Лента: две вершины на точку, ширина сужается книзу
    const pos = [], uv = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const w = 90 * (1 - i / pts.length * 0.7);
      const a = pts[i].clone().addScaledVector(side, -w), b = pts[i].clone().addScaledVector(side, w);
      a.y = groundHeight(a.x, a.z) + 14; b.y = groundHeight(b.x, b.z) + 14;
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      uv.push(i / (pts.length - 1), 0, i / (pts.length - 1), 1);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.u = { uK: { value: 0 }, uT: { value: 0 } };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: RIFT_F, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    // Ореол над вершиной
    this.halo = glowSprite(new THREE.Color(1.0, 0.16, 0.05), 5200, { soft: 0.1 });
    this.halo.position.copy(top).addScaledVector(UP, 600);
    this.halo.material.opacity = 0;
    this.halo.material.fog = false;
    this.halo.visible = false;
    scene.add(this.halo);
    this.k = 0;        // раскрытие 0..1
    this.glow = 0;     // ореол 0..1
  }

  update(dt) {
    this.u.uT.value += dt;
    this.u.uK.value = this.k * 1.04;
    this.mesh.visible = this.k > 0.002;
    const pulse = 0.8 + 0.2 * Math.sin(this.u.uT.value * 1.3);
    this.halo.material.opacity = this.glow * 0.7 * pulse;
    this.halo.visible = this.glow > 0.005;
  }

  // Точка на трещине (s 0..1 — от вершины вниз)
  at(s, out = new THREE.Vector3()) {
    const f = Math.max(0, Math.min(1, s)) * (this.pts.length - 1), i = Math.floor(f), j = Math.min(this.pts.length - 1, i + 1);
    return out.copy(this.pts[i]).lerp(this.pts[j], f - i);
  }
}

export { SEA };
