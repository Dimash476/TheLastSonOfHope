import * as THREE from 'three';
import { Tarven, CX, CZ, HOUSES, SITES } from '../xarron/tarven.js';
import { MAP_TILE } from '../world/planetmap.js';
import { VEIR_LIGHT, glowSprite } from './props.js';

// Площадка пролога: ночной Тарвэн за двадцать лет до игры. Своя трёхмерная сцена (main.js рисует её вместо
// мира): тот же город, что на карте Ксаррона (вторая копия Tarven, центр — в нуле), но ночью и до разгрома дома
// Вэйр — башня Вэйр горит золотом. Небо: звёзды, дуга кольца верфей, у горизонта встаёт Вэлкар (голубой
// гипергигант), под ним — зубцы гор. Земля — плиты звёздного камня, проспекты и бульвары светятся линиями.
// Внутри города — три интерьера, все в настоящем городе (из окон виден он сам):
//  · комната Илиры наверху башни Вэйр: огромное окно с карнизом, стол с картами звёзд из света, лампа, дверь;
//  · казарма гвардии над кольцевым бульваром: кровать, где спит Сайрен, окно на башню Вэйр;
//  · док разведчика у Верфей: стенки, зажимы, прожекторы, рычаг.
// Ещё — слой облаков (подъём корабля и спуск к городу) и огни у Круга клятвы на Арене.

const { RV } = MAP_TILE;
const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const polar = (r, deg) => [r * Math.cos(deg * DEG), r * Math.sin(deg * DEG)];

const FOG = new THREE.Color(0x0a1222);
const FOG_D = 0.000085;

// Опускание дали (кривизна горизонта) — как у копии города
const CURVE_V = /* glsl */`
  uniform vec2 uCamC; uniform float uRvI;
  vec3 curved(vec3 w) { float d = distance(w.xz, uCamC); w.y -= d * d * uRvI; return w; }`;

const HASH = /* glsl */`
  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;

// ---------------------------------------------------------------- земля
// Плиты звёздного камня со швами, тёмные проспекты-лучи и кольца, по краям и по оси — линии света;
// площадь Совета — круги и восемь лучей; за краем города — тёмная скальная равнина
const GROUND_F = /* glsl */`
  uniform vec3 uFogC, uCam; uniform float uFogD;
  varying vec3 vW;
  ${HASH}
  float cLine(float d, float w, float px) { return 1.0 - smoothstep(w, w + px * 1.5, d); }
  void main() {
    vec2 q = vW.xz; float r = length(q);
    float px = length(fwidth(q));
    float cm = 1.0 - smoothstep(6400.0, 7900.0, r);
    vec3 stone = vec3(0.055, 0.057, 0.066) * (0.82 + 0.36 * vn(q / 90.0));
    vec2 sl = abs(fract(q / 12.0) - 0.5) * 12.0;
    stone *= 1.0 - 0.35 * (1.0 - smoothstep(0.12, 0.12 + px, min(sl.x, sl.y))) * (1.0 - smoothstep(1.0, 4.0, px));
    float ang = atan(q.y, q.x);
    float av = 1e5;
    for (int i = 0; i < 6; i++) {
      float a = radians(30.0 + 60.0 * float(i));
      vec2 dir = vec2(cos(a), sin(a));
      if (dot(q, dir) > 600.0) av = min(av, abs(dot(q, vec2(-dir.y, dir.x))));
    }
    float rg = min(min(min(abs(r - 950.0), abs(r - 1900.0)), abs(r - 3000.0)), abs(r - 4400.0));
    float road = min(av - 45.0, rg - 35.0);
    float onRoad = 1.0 - smoothstep(-1.0, 0.5 + px, road);
    vec3 asph = vec3(0.012, 0.013, 0.017) * (0.9 + 0.2 * vn(q / 6.0));
    vec3 col = mix(stone, asph, onRoad);
    float glow = cLine(abs(av - 2.0), 0.35, px) * step(av, 10.0) + cLine(abs(av - 41.0), 0.4, px);
    glow += cLine(abs(rg - 1.5), 0.3, px) + cLine(abs(rg - 32.0), 0.35, px);
    float pl = 1.0 - smoothstep(560.0, 600.0, r);
    float ringL = cLine(abs(fract(r / 60.0) - 0.5) * 60.0 - 29.0, 0.0, px) * step(220.0, r);
    float star = cLine(abs(fract(ang / 0.7853982 + 0.5) - 0.5) * 0.7853982 * r, 0.5, px) * step(220.0, r);
    glow += (ringL * 0.6 + star) * pl;
    // Тёплые пятна света у подножий домов: город живёт и ночью
    float pools = smoothstep(0.62, 0.9, vn(q / 40.0)) * (1.0 - onRoad) * 0.5;
    vec3 emi = vec3(0.35, 0.75, 1.3) * glow * (1.0 - smoothstep(30.0, 90.0, px)) * 0.9 + vec3(1.0, 0.62, 0.32) * pools * 0.025;
    vec3 wild = vec3(0.018, 0.019, 0.024) * (0.6 + 0.8 * fbm(q / 300.0));
    vec3 c = mix(wild, col, cm) + emi * cm;
    float d = distance(vW, uCam);
    c = mix(c, uFogC, 1.0 - exp(-uFogD * uFogD * d * d));
    gl_FragColor = vec4(c, 1.0);
  }`;

// ---------------------------------------------------------------- небо
// Ночная синь, светлее к горизонту; звёзды (мерцают); дуга кольца верфей с огнями; Вэлкар — огромный
// бело-голубой диск с короной у самого горизонта и его зарево; со стороны города — слабый тёплый отсвет
const SKY_F = /* glsl */`
  uniform vec3 uVel, uRingN; uniform float uTime, uVelK;
  varying vec3 vD;
  ${HASH}
  float h31(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.71))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vD);
    float el = d.y;
    vec3 col = mix(vec3(0.016, 0.026, 0.055), vec3(0.0025, 0.004, 0.011), smoothstep(-0.02, 0.5, el));
    // Звёзды: по ячейкам направления, яркость — степенной закон
    vec3 sp = d * 420.0, ci = floor(sp);
    float hs = h31(ci);
    vec3 off = vec3(h31(ci + 1.3), h31(ci + 7.1), h31(ci + 3.7)) - 0.5;
    float st = smoothstep(0.42, 0.0, length(fract(sp) - 0.5 - off * 0.6)) * step(0.86, hs) * pow(hs, 18.0) * 7.0;
    st *= 0.75 + 0.25 * sin(uTime * (1.0 + 3.0 * hs) + hs * 40.0);
    vec3 sp2 = d * 1100.0, ci2 = floor(sp2);
    float st2 = smoothstep(0.35, 0.0, length(fract(sp2) - 0.5)) * step(0.93, h31(ci2)) * 0.5;
    col += vec3(0.85, 0.9, 1.0) * (st + st2) * smoothstep(-0.01, 0.12, el);
    // Полоса нашей галактики — бледная дымка
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.55, -0.78))) / 0.16, 2.0));
    col += vec3(0.05, 0.06, 0.09) * band * (0.5 + fbm(d.xz * 9.0 + d.y * 4.0)) * smoothstep(0.0, 0.3, el);
    // Кольцо верфей: тонкая дуга с цепочкой огней через всё небо
    float rd = dot(d, uRingN);
    float ring = exp(-pow(rd / 0.0028, 2.0));
    float along = atan(dot(d, normalize(cross(uRingN, vec3(0.0, 1.0, 0.0)))), dot(d, normalize(cross(uRingN, cross(uRingN, vec3(0.0, 1.0, 0.0))))));
    float dots = pow(0.5 + 0.5 * sin(along * 900.0), 18.0) + 0.25;
    col += vec3(0.45, 0.62, 1.0) * ring * dots * 0.55 * smoothstep(0.0, 0.08, el);
    col += vec3(0.08, 0.1, 0.16) * exp(-pow(rd / 0.012, 2.0)) * smoothstep(0.0, 0.08, el);
    // Вэлкар
    float c = dot(d, uVel), a = acos(clamp(c, -1.0, 1.0));
    float R = 0.045;
    float disc = smoothstep(R, R * 0.97, a);
    float limb = pow(clamp(1.0 - a / R, 0.0, 1.0), 0.35);
    col += mix(vec3(1.4, 1.7, 2.6), vec3(3.4, 3.7, 4.2), limb) * disc * uVelK;
    col += vec3(0.5, 0.7, 1.4) * exp(-pow(max(a - R, 0.0) / 0.05, 1.3)) * 1.4 * uVelK;
    col += vec3(0.18, 0.28, 0.55) * exp(-max(a - R, 0.0) / 0.35) * 0.55 * uVelK;
    // Зарево у горизонта под ним — в сторону звезды шире
    float hz = exp(-max(el, 0.0) / 0.06) * smoothstep(-0.3, 1.0, c);
    col += vec3(0.12, 0.2, 0.42) * hz * uVelK;
    // Под горизонтом — тёмная мгла
    col = mix(col, vec3(0.012, 0.018, 0.035), smoothstep(0.0, -0.04, el));
    gl_FragColor = vec4(col, 1.0);
  }`;

// ---------------------------------------------------------------- облака
// Плотная гряда облаков сверху: рельеф из шума, освещён голубым Вэлкаром сбоку и огнями города снизу
const CLOUD_F = /* glsl */`
  uniform vec3 uFogC, uCam, uVel; uniform float uTime, uK, uBelow;
  varying vec3 vW;
  ${HASH}
  void main() {
    vec2 q = vW.xz / 900.0 + vec2(uTime * 0.004, 0.0);
    float n = fbm(q) * 0.75 + fbm(q * 3.1 + 5.0) * 0.25;
    float a = smoothstep(0.38, 0.62, n) * uK;
    if (a < 0.01) discard;
    float shade = 0.35 + 0.65 * smoothstep(0.4, 0.85, fbm(q * 1.7 + vec2(0.3, 0.1) + uVel.xz * 0.02));
    vec3 top = mix(vec3(0.03, 0.045, 0.08), vec3(0.22, 0.32, 0.55), shade);
    vec3 bot = vec3(0.08, 0.06, 0.05) * (0.6 + 0.6 * n);
    vec3 col = mix(top, bot, uBelow);
    float d = distance(vW, uCam);
    col = mix(col, uFogC, 1.0 - exp(-pow(d * 0.00004, 2.0)));
    a *= 1.0 - smoothstep(14000.0, 19000.0, d);
    gl_FragColor = vec4(col * a, a);
  }`;

// Картa звёзд из света: точки на маленькой сфере, яркая — звезда-цель; k — насколько видна
function starMap(seed, color) {
  const n = 160, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = 0.32 * Math.cbrt(rnd());
    const k = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * k * r, u * r * 0.55, Math.sin(a) * k * r], i * 3);
    const b = 0.35 + rnd() * 0.65;
    col.set([color.r * b, color.g * b, color.b * b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.022, vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const g = new THREE.Group();
  g.add(new THREE.Points(geo, mat));
  // Орбиты-кольца и ось
  const ringMat = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.8), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  for (let i = 0; i < 2; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2 + i * 0.12, 0.0025, 4, 64), ringMat);
    ring.rotation.x = Math.PI / 2 + (rnd() - 0.5) * 0.4;
    g.add(ring);
  }
  // Земля — тёплая точка, на неё указывает линия
  const target = glowSprite(VEIR_LIGHT, 0.06, { soft: 0.3 });
  target.position.set((rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.4);
  g.add(target);
  g.userData = { mat, ringMat, target, k: 1 };
  return g;
}

export class Stage {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(FOG, FOG_D);
    this.on = false;
    this.t = 0;
    this.U = { uCamC: { value: new THREE.Vector2() }, uRvI: { value: 1 / (2 * RV) } };
    this.built = false;
  }

  // Город строится долго (~1 с): заранее, пока идёт чёрный экран
  build() {
    if (this.built) return;
    this.built = true;
    const S = this.scene;
    // --- Город: копия Тарвэна, центр — в нуле
    const city = this.city = new Tarven(S, {});
    city.hC = 0;
    city.U.uCityH.value = 0;
    city.build();
    city.root.position.set(-CX, 0, -CZ);
    city.root.visible = true;
    city.setVeyr(true);

    // Свет: холодная ночь, голубой Вэлкар низко у горизонта
    this.hemi = new THREE.HemisphereLight(0x22325a, 0x06070c, 0.55);
    S.add(this.hemi);
    this.velLight = new THREE.DirectionalLight(0x9fc0ff, 0.75);
    S.add(this.velLight, this.velLight.target);

    // Башня Вэйр: где её грань, высота ствола
    const veyr = HOUSES.find((h) => h.veyr);
    const [vx, vz] = polar(775, veyr.a);
    const tw = this.tower(vx, vz);
    this.veyrTower = { x: vx, z: vz, ...tw, top: city.veyrTop };
    // Окно комнаты — на той грани, что смотрит на Цитадель
    const toC = _v.set(-vx, 0, -vz).normalize();
    let best = null, bd = -2;
    for (let k = 0; k < 6; k++) {
      const a = (30 + 60 * k) * DEG;
      const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).applyAxisAngle(UP, tw.yaw);
      if (n.dot(toC) > bd) { bd = n.dot(toC); best = n; }
    }
    // Вэлкар: чуть правее того, куда смотрит окно, у самого горизонта
    this.velDir = best.clone().applyAxisAngle(UP, -22 * DEG).setY(Math.sin(5.5 * DEG)).normalize();
    this.velLight.position.copy(this.velDir).multiplyScalar(5000);
    this.ringN = new THREE.Vector3(0.18, 0.42, 0.89).normalize();

    // --- Небо
    this.skyU = { uVel: { value: this.velDir }, uRingN: { value: this.ringN }, uTime: { value: 0 }, uVelK: { value: 1 } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SKY_F,
    }));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    S.add(this.sky);

    // --- Горы по горизонту: зубчатое кольцо в ~16 км
    {
      const n = 360, R = 16500, pos = [], idx = [];
      for (let i = 0; i <= n; i++) {
        const a = i / n * Math.PI * 2;
        const h = 600 + 900 * Math.abs(Math.sin(a * 3.1 + 1) * Math.sin(a * 7.3)) + 450 * Math.abs(Math.sin(a * 23.7 + 2)) + 160 * Math.sin(a * 61);
        pos.push(Math.cos(a) * R, -400, Math.sin(a) * R, Math.cos(a) * R, h, Math.sin(a) * R);
        if (i < n) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x050811, side: THREE.DoubleSide, fog: false }));
      m.frustumCulled = false;
      m.renderOrder = -9;
      S.add(m);
      this.mountains = m;
    }

    // --- Земля
    this.groundU = { ...this.U, uFogC: { value: FOG }, uFogD: { value: FOG_D }, uCam: { value: new THREE.Vector3() } };
    const gg = new THREE.PlaneGeometry(36000, 36000, 240, 240).rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(gg, new THREE.ShaderMaterial({
      uniforms: this.groundU, fog: false,
      vertexShader: `${CURVE_V} varying vec3 vW; void main() { vec3 w = (modelMatrix * vec4(position, 1.0)).xyz; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(curved(w), 1.0); }`,
      fragmentShader: GROUND_F,
    }));
    this.ground.frustumCulled = false;
    S.add(this.ground);

    // --- Облака (по умолчанию скрыты)
    this.cloudU = { ...this.U, uFogC: { value: FOG }, uCam: this.groundU.uCam, uVel: { value: this.velDir }, uTime: { value: 0 }, uK: { value: 1 }, uBelow: { value: 0 } };
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(44000, 44000, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: CLOUD_F,
    }));
    this.clouds.position.y = 2600;
    this.clouds.visible = false;
    this.clouds.frustumCulled = false;
    S.add(this.clouds);

    // --- Знаки домов на башнях Зала Домов: свет у венца каждой башни
    this.signs = [];
    for (const Hs of HOUSES) {
      const [x, z] = polar(775, Hs.a), T = this.tower(x, z);
      const c = new THREE.Color(...Hs.c);
      const s = glowSprite(Hs.veyr ? VEIR_LIGHT : c, Hs.veyr ? 46 : 30, { soft: 0.18 });
      s.position.set(x, T.sh + 6, z);
      S.add(s);
      this.signs.push({ s, veyr: !!Hs.veyr, k: 1, size: Hs.veyr ? 46 : 30 });
    }
    // Звезда Вэйр крупно: золотой свет над городом
    this.veyrLight = new THREE.PointLight(VEIR_LIGHT, 0, 900, 1.4);
    this.veyrLight.position.set(vx, tw.sh + 10, vz);
    S.add(this.veyrLight);
    this.veyrK = 1;
    this.veyrTo = 1;

    // --- Арена: огни у Круга клятвы
    {
      const [ax, az] = SITES.arena;
      const x = ax - CX, z = az - CZ;
      this.arena = { c: new THREE.Vector3(x, 0, z), fires: [], lit: -1 };
      const bowl = new THREE.MeshStandardMaterial({ color: 0x15130f, metalness: 0.6, roughness: 0.5 });
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, fx = x + Math.cos(a) * 64, fz = z + Math.sin(a) * 64;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.8, 2.6, 10), bowl);
        b.position.set(fx, 2.5, fz);
        S.add(b);
        const f = glowSprite(new THREE.Color(1.0, 0.5, 0.18), 9, { soft: 0.2 });
        f.position.set(fx, 5.6, fz);
        f.material.opacity = 0;
        S.add(f);
        this.arena.fires.push({ f, k: 0, at: Infinity, ph: Math.random() * 10 });
      }
      this.arena.light = new THREE.PointLight(0xff8a3a, 0, 420, 1.6);
      this.arena.light.position.set(x, 30, z);
      S.add(this.arena.light);
    }

    this.buildRoom();
    this.buildBarracks();
    this.buildDock();
  }

  // Башня Зала Домов в точке (x, z) от центра: поворот граней и высота ствола (по экземплярам призм)
  tower(x, z) {
    const m = this.city.meshes.prism;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, _m);
      _m.decompose(_v, _q, _s);
      if (Math.abs(_v.x - CX - x) < 1 && Math.abs(_v.z - CZ - z) < 1 && Math.abs(_s.x - 34) < 0.5) {
        return { yaw: new THREE.Euler().setFromQuaternion(_q, 'YXZ').y, sh: _s.y, r: 34 };
      }
    }
    return { yaw: 0, sh: 600, r: 34 };
  }

  // ---------------------------------------------------------------- комната Илиры
  // Начало комнаты — середина подоконника на грани башни; +Z — наружу, комната — в сторону −Z
  buildRoom() {
    const T = this.veyrTower, S = this.scene;
    const ap = T.r * Math.cos(30 * DEG);
    const n = new THREE.Vector3(-T.x, 0, -T.z).normalize();
    // Та же грань, что выбрали для окна (ближайшая к Цитадели)
    let best = null, bd = -2;
    for (let k = 0; k < 6; k++) {
      const a = (30 + 60 * k) * DEG;
      const v = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).applyAxisAngle(UP, T.yaw);
      if (v.dot(n) > bd) { bd = v.dot(n); best = v; }
    }
    const y = Math.round(T.sh * 0.86);
    const g = new THREE.Group();
    g.position.set(T.x, y, T.z).addScaledVector(best, ap - 0.15);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), best);
    S.add(g);
    const W = 11, D = 9, H = 4.8, OW = 7.4, OH = 3.9, SILL = 0.45;
    const stone = new THREE.MeshStandardMaterial({ color: 0x38332d, roughness: 0.82, metalness: 0.05 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.5, metalness: 0.6 });
    const floorM = new THREE.MeshStandardMaterial({ color: 0x1b1916, roughness: 0.3, metalness: 0.2 });
    const box = (w, h, d, x, yy, z, m = stone) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, yy, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    box(W, 0.3, D, 0, -0.15, -D / 2, floorM);
    box(W, 0.3, D, 0, H + 0.15, -D / 2);
    box(0.3, H, D, -W / 2, H / 2, -D / 2);
    box(0.3, H, D, W / 2, H / 2, -D / 2);
    box(W, H, 0.3, 0, H / 2, -D);
    // Стена с проёмом окна
    const side = (W - OW) / 2;
    box(side, H, 0.5, -(OW / 2 + side / 2), H / 2, 0);
    box(side, H, 0.5, OW / 2 + side / 2, H / 2, 0);
    box(OW, SILL, 0.5, 0, SILL / 2, 0);
    box(OW, H - SILL - OH, 0.5, 0, H - (H - SILL - OH) / 2, 0);
    // Карниз снаружи — на него она шагнёт
    box(OW + 0.6, 0.18, 1.3, 0, SILL - 0.09, 0.85, dark);
    // Переплёт: две тонкие стойки и арка-кант света дома
    for (const x of [-OW / 6, OW / 6]) box(0.07, OH, 0.08, x, SILL + OH / 2, 0.15, dark);
    const trim = new THREE.MeshBasicMaterial({ color: VEIR_LIGHT.clone().multiplyScalar(1.2), toneMapped: false });
    box(OW, 0.04, 0.05, 0, SILL + OH, -0.27, trim);
    box(W - 0.4, 0.03, 0.03, 0, H - 0.1, -D + 0.17, trim);
    // Дверь в глубине: тёмная плита, по шву — тёплая нить
    box(1.5, 2.7, 0.08, 2.6, 1.35, -D + 0.18, dark);
    box(0.03, 2.7, 0.04, 2.6, 1.35, -D + 0.24, trim);
    // Стол и карты звёзд из света над ним
    box(2.4, 0.08, 1.1, -2.4, 0.92, -2.9, dark);
    box(0.12, 0.9, 0.12, -3.4, 0.45, -2.5, dark); box(0.12, 0.9, 0.12, -1.4, 0.45, -2.5, dark);
    box(0.12, 0.9, 0.12, -3.4, 0.45, -3.3, dark); box(0.12, 0.9, 0.12, -1.4, 0.45, -3.3, dark);
    const maps = [];
    const MC = [new THREE.Color(0.55, 0.85, 1.4), new THREE.Color(0.7, 0.8, 1.5), new THREE.Color(1.2, 0.95, 0.6), new THREE.Color(0.5, 1.1, 1.2), new THREE.Color(0.9, 0.85, 1.4)];
    for (let i = 0; i < 5; i++) {
      const m = starMap(9137 + i * 101, MC[i]);
      m.position.set(-3.3 + i * 0.45, 1.35 + (i % 2) * 0.22, -2.9 + (i % 2 ? -0.15 : 0.12));
      m.scale.setScalar(0.55 + (i === 2 ? 0.25 : 0));
      g.add(m);
      maps.push(m);
    }
    // Лампа: тёплый шар на стойке, свет комнаты
    box(0.06, 1.6, 0.06, 3.6, 0.8, -4.6, dark);
    const lampG = glowSprite(VEIR_LIGHT, 0.7, { soft: 0.3 });
    lampG.position.set(3.6, 1.7, -4.6);
    g.add(lampG);
    const lamp = new THREE.PointLight(VEIR_LIGHT, 9, 16, 1.6);
    lamp.position.set(3.6, 1.75, -4.6);
    g.add(lamp);
    // Холодный свет из окна: снаружи за проёмом, чтобы не пересвечивать тех, кто стоит у окна
    const fill = new THREE.PointLight(0xb0c4ff, 3.5, 18, 1.8);
    fill.position.set(0, 3.4, 1.8);
    g.add(fill);
    // Снаружи — тёплый прямоугольник окна на грани башни (виден только снаружи)
    const glowWin = new THREE.Mesh(new THREE.PlaneGeometry(OW, OH), new THREE.MeshBasicMaterial({ color: VEIR_LIGHT.clone().multiplyScalar(0.55), toneMapped: false, side: THREE.FrontSide }));
    glowWin.position.set(0, SILL + OH / 2, 0.27);
    g.add(glowWin);
    // Знамя дома на стене: тёмная ткань со звездой
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.6), new THREE.MeshStandardMaterial({ color: 0x0e1430, roughness: 0.9, side: THREE.DoubleSide }));
    banner.position.set(-W / 2 + 0.17, 2.6, -5.5);
    banner.rotation.y = Math.PI / 2;
    g.add(banner);
    const bs = glowSprite(VEIR_LIGHT, 0.5, { soft: 0.25 });
    bs.position.set(-W / 2 + 0.2, 2.9, -5.5);
    g.add(bs);
    this.room = { g, maps, lamp, fill, glowWin, n: best.clone(), W, D, H, OW, OH, SILL, right: new THREE.Vector3(1, 0, 0).applyQuaternion(g.quaternion) };
  }

  // Точка комнаты (метры, оси комнаты) → мир
  roomAt(x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyQuaternion(this.room.g.quaternion).add(this.room.g.position); }

  // ---------------------------------------------------------------- казарма
  // Над кольцевым бульваром (там нет домов), окно — на башню Вэйр
  buildBarracks() {
    const S = this.scene, T = this.veyrTower;
    const [bx, bz] = polar(1900, 226);
    const g = new THREE.Group();
    g.position.set(bx, 130, bz);
    const toT = new THREE.Vector3(T.x - bx, 0, T.z - bz).normalize();
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), toT);
    S.add(g);
    const W = 7, D = 6.5, H = 3.6, OW = 1.5, OH = 2.3, SILL = 0.25;
    const wallM = new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x121110, roughness: 0.6, metalness: 0.5 });
    const box = (w, h, d, x, y, z, m = wallM) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.receiveShadow = true; g.add(b); return b; };
    box(W, 0.3, D, 0, -0.15, -D / 2, dark);
    box(W, 0.3, D, 0, H + 0.15, -D / 2);
    box(0.3, H, D, -W / 2, H / 2, -D / 2);
    box(0.3, H, D, W / 2, H / 2, -D / 2);
    box(W, H, 0.3, 0, H / 2, -D);
    const side = (W - OW) / 2, wx = 1.2;
    box(side + wx, H, 0.45, -(OW / 2 + (side + wx) / 2) + wx, H / 2, 0);
    box(side - wx, H, 0.45, OW / 2 + (side - wx) / 2 + wx, H / 2, 0);
    box(OW, SILL, 0.45, wx, SILL / 2, 0);
    box(OW, H - SILL - OH, 0.45, wx, H - (H - SILL - OH) / 2, 0);
    // Кровать дочери у стены, сундук, стойка с латами
    const bedM = new THREE.MeshStandardMaterial({ color: 0x4a443c, roughness: 0.95 });
    box(1.0, 0.42, 1.95, -2.2, 0.21, -2.6, dark);
    box(0.94, 0.14, 1.88, -2.2, 0.49, -2.6, bedM);
    box(0.5, 0.12, 0.34, -2.2, 0.6, -3.35, bedM);
    box(1.1, 0.55, 0.55, 2.4, 0.28, -5.7, dark);
    box(0.08, 1.8, 0.08, 2.9, 0.9, -3.4, dark);
    box(0.6, 0.08, 0.08, 2.9, 1.6, -3.4, dark);
    // Свет: тусклая лампа у двери, холод из окна
    const lamp = new THREE.PointLight(0xffa860, 6, 11, 1.8);
    lamp.position.set(2.6, 2.4, -5.2);
    g.add(lamp);
    const lg = glowSprite(new THREE.Color(1.0, 0.65, 0.35), 0.35, { soft: 0.3 });
    lg.position.copy(lamp.position);
    g.add(lg);
    const moon = new THREE.SpotLight(0x8fa8e0, 45, 14, 0.7, 0.6, 1.5);
    moon.position.set(wx, 2.8, 1.2);
    moon.target.position.set(-1.6, 0, -3.2);
    g.add(moon, moon.target);
    // Отсвет луны от потолка: без него в полутьме от людей остаются одни силуэты
    const bounce = new THREE.PointLight(0x7e90c0, 2.2, 9, 1.6);
    bounce.position.set(-0.6, 3.1, -2.6);
    g.add(bounce);
    this.barracks = { g, W, D, H, OW, OH, SILL, wx, bed: new THREE.Vector3(-2.2, 0.56, -2.6), lamp, moon };
  }

  barAt(x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyQuaternion(this.barracks.g.quaternion).add(this.barracks.g.position); }

  // ---------------------------------------------------------------- док у Верфей
  buildDock() {
    const S = this.scene;
    const [yx, yz] = SITES.yards;
    const ua = 120 * DEG, ux = Math.cos(ua), uz = Math.sin(ua), tx = -uz, tz = ux;
    // Перед первым доком флота; нос — к городу
    const cx = yx - CX + tx * -720, cz = yz - CZ + tz * -720;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    const nose = new THREE.Vector3(-ux, 0, -uz);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nose);
    S.add(g);
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b3e45, roughness: 0.55, metalness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.7, metalness: 0.5 });
    const box = (w, h, d, x, y, z, m = steel) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.receiveShadow = true; g.add(b); return b; };
    box(34, 1, 64, 0, 0.5, 0, dark);
    for (const s of [-1, 1]) box(3, 10, 64, s * 17, 5, 0);
    // Зажимы: четыре лапы с боков, держат корабль за борта
    const clamps = [];
    for (const s of [-1, 1]) for (const z of [-6, 8]) {
      const arm = new THREE.Group();
      arm.position.set(s * 15.5, 6.5, z);
      const a = new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 2.4), steel);
      a.position.x = -s * 4.5;
      arm.add(a);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.4, 3), dark);
      pad.position.x = -s * 9;
      arm.add(pad);
      g.add(arm);
      clamps.push({ arm, s });
    }
    // Портал над доком с прожекторами
    for (const z of [-24, 24]) {
      box(36, 1.6, 1.6, 0, 22, z);
      for (const s of [-1, 1]) box(1.6, 22, 1.6, s * 17.5, 11, z);
    }
    const lights = [];
    for (const z of [-24, 24]) for (const s of [-1, 1]) {
      const sp = new THREE.SpotLight(0xd8e4ff, 0, 60, 0.6, 0.5, 1.4);
      sp.position.set(s * 9, 21, z);
      sp.target.position.set(0, 2, z * 0.3);
      g.add(sp, sp.target);
      const glare = glowSprite(new THREE.Color(0.85, 0.9, 1.0), 2.2, { soft: 0.3 });
      glare.position.copy(sp.position);
      g.add(glare);
      lights.push({ sp, glare });
    }
    // Пульт с рычагом у правой стенки
    box(1.4, 1.1, 1.0, 13.8, 1.55, -16, dark);
    const lever = new THREE.Group();
    lever.position.set(13.8, 2.1, -16);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.9, 8), steel);
    stick.position.y = 0.45;
    lever.add(stick);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.5, 0.2), toneMapped: false }));
    knob.position.y = 0.9;
    lever.add(knob);
    g.add(lever);
    // Тусклые рабочие огни по стенкам
    for (let z = -28; z <= 28; z += 8) for (const s of [-1, 1]) {
      const l = glowSprite(new THREE.Color(1.0, 0.55, 0.22), 0.6, { soft: 0.3 });
      l.position.set(s * 15.4, 9.6, z);
      g.add(l);
    }
    const work = new THREE.PointLight(0xffa060, 4, 50, 1.6);
    work.position.set(12, 5, -16);
    g.add(work);
    this.dock = { g, clamps, lights, lever, work, nose, open: 0 };
  }

  dockAt(x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyQuaternion(this.dock.g.quaternion).add(this.dock.g.position); }

  // ---------------------------------------------------------------- управление
  setVeyr(on, fade = 0) { this.veyrTo = on ? 1 : 0; if (fade <= 0) { this.veyrK = this.veyrTo; this.city.setVeyr(on); } this.veyrFade = fade; }

  lightArena(dur = 6) { for (let i = 0; i < this.arena.fires.length; i++) this.arena.fires[i].at = this.t + (i / 16) * dur + Math.random() * 0.3; }

  // Карты гаснут одна за другой (k — сколько ещё горят, 0…5)
  mapsLeft(k) { this.room.maps.forEach((m, i) => { m.userData.to = i < k ? 1 : 0; }); }

  update(dt, camera) {
    if (!this.built) return;
    this.t += dt;
    const cp = camera.position;
    this.U.uCamC.value.set(cp.x, cp.z);
    this.city.U.uCamC.value.set(cp.x - this.city.root.position.x, cp.z - this.city.root.position.z);
    this.groundU.uCam.value.copy(cp);
    this.sky.position.copy(cp);
    this.mountains.position.set(cp.x, 0, cp.z);
    this.skyU.uTime.value = this.t;
    this.cloudU.uTime.value = this.t;
    this.cloudU.uBelow.value = cp.y < this.clouds.position.y ? 1 : 0;
    this.city.traffic?.update(dt, _w.set(cp.x + CX, cp.y, cp.z + CZ));
    // Звезда Вэйр: гаснет медленно, потом — и башня
    if (this.veyrK !== this.veyrTo) {
      const r = this.veyrFade > 0 ? dt / this.veyrFade : 1;
      this.veyrK = this.veyrTo > this.veyrK ? Math.min(1, this.veyrK + r) : Math.max(0, this.veyrK - r);
      if (this.veyrK < 0.35 && this.city.veyrLit) this.city.setVeyr(false);
      if (this.veyrK > 0.35 && !this.city.veyrLit) this.city.setVeyr(true);
    }
    for (const s of this.signs) {
      if (!s.veyr) continue;
      const fl = this.veyrK * (0.92 + 0.08 * Math.sin(this.t * 1.3));
      s.s.material.opacity = fl;
      s.s.scale.setScalar(s.size * (0.6 + 0.4 * this.veyrK));
    }
    // Свет звезды проходит сквозь потолок: у комнаты (камера ближе 60 м) его нет, комнату светят свои лампы
    this.veyrLight.intensity = cp.distanceTo(this.room.g.position) < 60 ? 0 : 9000 * this.veyrK;
    // Огни Арены
    let lit = 0;
    for (const F of this.arena.fires) {
      if (this.t >= F.at) F.k = Math.min(1, F.k + dt * 1.5);
      lit += F.k;
      F.f.material.opacity = F.k * (0.75 + 0.25 * Math.sin(this.t * 13 + F.ph) * Math.sin(this.t * 5.1 + F.ph));
      F.f.scale.setScalar(8 + 2 * Math.sin(this.t * 7 + F.ph));
    }
    this.arena.light.intensity = lit * 1800;
    // Карты
    for (const m of this.room.maps) {
      const u = m.userData, to = u.to ?? 1;
      u.k += (to - u.k) * Math.min(1, dt * (to < u.k ? 2.2 : 3));
      const fl = u.k * (0.85 + 0.15 * Math.sin(this.t * 6 + m.position.x * 9));
      u.mat.opacity = fl;
      u.ringMat.opacity = fl * 0.5;
      u.target.material.opacity = fl;
      m.visible = u.k > 0.01;
      m.rotation.y += dt * 0.15;
    }
    // Зажимы дока
    const D = this.dock;
    for (const c of D.clamps) c.arm.position.x = c.s * (15.5 + D.open * 6);
  }
}
