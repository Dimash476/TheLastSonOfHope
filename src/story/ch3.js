import * as THREE from 'three';
import { WORLD } from '../config.js';
import { islandHeight, isleShoreAt, isleToWorld, groundHeight, GIANT } from '../world/layout.js';
import { ALL_BODIES } from '../world/bodies.js';
import { Personas } from '../xarron/persona.js';
import { glowSprite, Pod } from './props.js';
import { GRADES } from './scene.js';
import { Actor, BODIES, loadFolk, applyPoses, makeLantern, makeBlanket } from './actors.js';
import { Puffs, Tower, makeRescueBoat } from './liner.js';
import { OldGate, MountainGlow, Beam, Shards } from './fx.js';
import { Capsule, Plasma, SeaGlow, Seabed, Rift } from './alba.js';

// Глава 3 «Выше неба» (docs/story.md, раздел 8). Страх космоса — память о ночи пролога; ради чужих людей
// Адриан переступает его, и космос становится его. Звезда сияет в полную силу — и семя в горе её узнаёт.
//  I.   Вышка, полдень: ЦУП ждёт «Альбу», удар по корпусу, «Я не скажу „иди“», звуковой барьер (Shift).
//  II.  Подъём у игрока; на ~15 км сцена «Предел»: иней, вспышки памяти, звезда теплеет — космос (IMAX).
//  III. Капсула кувыркается над атмосферой — у игрока; захват: камера на капсуле, мир кружит; кабина;
//       щит — он ложится под треснувшее днище, вокруг плазма.
//  IV.  Огненная черта над островом (IMAX), «…Как тогда»; парашюты; вода, «Тише. Я тебя держу»; «Как тебе там?»
//  V.   Вечер, полёт к Луне — у игрока; на Луне: тишина, Земля в ладони, золотая искра в море.
//  VI.  Обратно к искре — у игрока; дно: обломки Врат отвечают звезде, контур кольца, три ноты колыбельной.
//  VII. Перекрёстный монтаж: золото на дне — красное в горе — Сэм — эфир; гора раскалывается (IMAX). Тема Ксарга.

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
// Свой вектор для heroChest: ему передают _a…_d как выход
const _hc = new THREE.Vector3();
const _hg = new THREE.Vector3();
const _hf = new THREE.Vector3();
const SEA = WORLD.waterLevel ?? -1.5;
const CUES = ['c3-tower', 'c3-limit', 'c3-climb', 'c3-orbit', 'c3-fire', 'c3-moon', 'c3-deep', 'c3-rift'];
const WORLD_LAMPS = 12;      // столько же гнёзд, сколько в прологе и главах 1–2: шейдеры мира не пересобираются
const MEM_LAMPS = 4;         // площадка вспышек памяти
const LIMIT_Y = 15000;       // м: на этой высоте вместо обморока — «Предел»
const ORBIT_Y = 58000;       // м: где кувыркается капсула
const SPACE_Y = 46000;       // м: куда поднимается герой в кадре «космос»
const CATCH_R = 130;         // м: ближе к капсуле — захват
const DEEP_R = 1100;         // м: ближе к искре (по горизонтали) и ниже DEEP_Y — сцена на дне
const DEEP_Y = 2600;
// Небо пускает не сразу (три попытки): выше THICK_Y воздух «густеет» — подъём сам вязнет
const THICK_Y = 8000;        // м
const FAINT1_Y = 12000;      // м: первая попытка обрывается обмороком неуюта
const FURY_Y = 14000;        // м: вторая попытка (сцена) обрывается здесь
// До «Предела» — уровень главы 2, Shift (без ступеней) и неуют; после — Shift, а ступени приходят в пути:
// +E по дороге к Луне, +Q и +F — в «Полёте» по системе (this.gears); R и Tab — с главы 5
const CAPS_A = { gear: 3, boost: true, shiftGear: 0, grab: true, powers: false, uneasy: true };
const CAPS_B = [0, 1, 2, 3].map((n) => ({ gear: 3, boost: true, shiftGear: n, grab: true, powers: false }));
const GEAR_HOLD = [3.5];  // с: столько держать W+Shift в пустоте, чтобы пришла ступень +E
const IRIS_BROWN = ['vec3(0.1, 0.05, 0.025)', 'vec3(0.22, 0.12, 0.06)'];
const IRIS_GREY = ['vec3(0.2, 0.26, 0.34)', 'vec3(0.36, 0.42, 0.5)'];
const IRIS_GREEN = ['vec3(0.12, 0.2, 0.12)', 'vec3(0.26, 0.36, 0.22)'];

// Экипаж «Альбы»: лётные комбинезоны цвета слоновой кости, синий кант, флаг на плече
const SUIT = { cloth: [0.46, 0.45, 0.41], cloth2: [0.46, 0.45, 0.41], trim: [0.06, 0.16, 0.42], legs: [0.42, 0.41, 0.37], boot: [0.08, 0.08, 0.09], glove: [0.1, 0.1, 0.11] };
const FOLK = {
  dana: { sex: 'f', height: 1.7, age: 0.4, skin: [0.42, 0.27, 0.19], hair: [0.05, 0.035, 0.025], brow: [0.04, 0.03, 0.02], style: 'crop', hairFront: 0.76, iris: IRIS_GREY, lips: 0.36, ...SUIT },
  teo: { sex: 'm', height: 1.82, age: 0.25, skin: [0.5, 0.32, 0.22], hair: [0.2, 0.12, 0.05], style: 'crop', hairFront: 0.8, iris: IRIS_GREEN, beard: 'stubble', ...SUIT },
  may: { sex: 'f', height: 1.62, age: 0.15, skin: [0.52, 0.38, 0.26], hair: [0.01, 0.01, 0.012], style: 'tail', hairFront: 0.7, iris: IRIS_BROWN, lips: 0.42, ...SUIT },
};

// Искра с Луны: в осях шара Земли (space.js). Верх шара под нашим регионом шейдер всегда рисует сушей,
// поэтому точка — в ближайшем к нашему берегу заливе (найдена по кадру), а не прямо над кольцом
const SPARK_N = new THREE.Vector3(0.11659, 0.99094, 0.0666).normalize();

// Цвет кадра главы
// Полдень у моря: свечение от яркой воды и неба затягивало кадр дымкой — здесь оно почти выключено
GRADES.c3noon = { shadow: [-0.035, 0.0, 0.06], high: [0.06, 0.035, -0.02], sat: 0.02, contrast: 0.26, grain: 0.025, vig: 0.26, bloom: -0.2 };
GRADES.c3high = { shadow: [-0.03, 0.0, 0.08], high: [0.02, 0.02, 0.0], sat: -0.12, contrast: 0.12, grain: 0.035, vig: 0.4, bloom: 0.06 };
GRADES.c3space = { shadow: [-0.02, 0.0, 0.05], high: [0.04, 0.03, 0.0], sat: -0.04, contrast: 0.22, grain: 0.03, vig: 0.3, bloom: 0.12 };
GRADES.c3fire = { shadow: [-0.03, 0.0, 0.07], high: [0.12, 0.05, -0.04], sat: 0.06, contrast: 0.18, grain: 0.035, vig: 0.32, bloom: 0.2 };
GRADES.c3cabin = { shadow: [0.04, -0.01, 0.0], high: [0.08, 0.0, -0.03], sat: -0.06, contrast: 0.14, grain: 0.045, vig: 0.44, bloom: 0.1 };
GRADES.c3dusk = { shadow: [-0.02, 0.0, 0.06], high: [0.1, 0.05, -0.04], sat: 0.02, contrast: 0.1, grain: 0.035, vig: 0.3, bloom: 0.14 };
// Полёт по системе: цвет возвращается, тёплые света
GRADES.c3flight = { shadow: [-0.01, 0.0, 0.035], high: [0.05, 0.03, 0.0], sat: 0.06, contrast: 0.2, grain: 0.03, vig: 0.28, bloom: 0.16 };
GRADES.c3sun = { shadow: [0.02, 0.0, -0.02], high: [0.09, 0.05, -0.02], sat: 0.1, contrast: 0.24, grain: 0.03, vig: 0.34, bloom: 0.3 };
GRADES.c3moon = { shadow: [0.0, 0.0, 0.02], high: [0.02, 0.02, 0.02], sat: -0.75, contrast: 0.2, grain: 0.04, vig: 0.38, bloom: 0.08 };
GRADES.c3deep = { shadow: [-0.05, 0.02, 0.06], high: [0.06, 0.04, -0.02], sat: -0.1, contrast: 0.1, grain: 0.045, vig: 0.46, bloom: 0.22 };
GRADES.c3night = { shadow: [-0.03, 0.0, 0.09], high: [0.12, 0.02, -0.02], sat: -0.08, contrast: 0.12, grain: 0.04, vig: 0.4, bloom: 0.2 };
GRADES.c3memory = { shadow: [0.0, 0.0, 0.03], high: [0.1, 0.06, 0.0], sat: -0.3, contrast: 0.2, grain: 0.08, vig: 0.55, bloom: 0.18 };

function shoreAt(phi, out = 0) {
  const s = isleShoreAt(phi, out);
  const [x, z] = isleToWorld(s.u, s.v), [x2, z2] = isleToWorld(s.u + s.nu, s.v + s.nv);
  return { p: V(x, SEA, z), n: V(x2 - x, 0, z2 - z).normalize() };
}
const landY = (x, z) => Math.max(SEA + 0.2, islandHeight(x, z) ?? SEA);
const flat = (v) => _d.copy(v).setY(0).normalize();
const hdist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const qYaw = (y) => new THREE.Quaternion().setFromAxisAngle(UP, y);
// Плавная ступенька как в GLSL: края можно давать и по убыванию (a > b)
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export default {
  caps() { return this.limitDone ? CAPS_B[this.gears || 0] : CAPS_A; },

  async start(C) {
    const S = C.scene, P = C.player;
    const gen = this.gen = (this.gen || 0) + 1, stale = () => this.gen !== gen || C.chapter?.run !== this;
    this.C = C;
    this.P = P;
    this.sfx = C.sfx;
    this.fn = this.fn2 = this.cam = null;
    this.loops = [];
    this.phase = 'intro';
    this.limitDone = false;
    this.gears = 0;
    this.under = false;
    this.moonEarth = null;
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
    this.smoke ||= new Puffs(scn, 'smoke', 700);
    this.dust ||= new Puffs(scn, 'dust', 600);
    if (!this.lantern) this.lantern = makeLantern();
    this.tower ||= new Tower(scn, this.lantern);
    this.cap ||= new Capsule(scn);
    this.plasma ||= new Plasma(scn);
    this.glint ||= this.makeGlint(scn);
    this.fireHead ||= this.makeGlint(scn, new THREE.Color(1.0, 0.6, 0.26));
    // Голова днём: обычное смешивание и оранжевый цвет — сложение со светлым небом выгорало в бледное пятно
    this.fireHead.material.blending = THREE.NormalBlending;
    this.fireHead.material.color.setRGB(1.0, 0.62, 0.22);
    // Днём с пляжа мягкое пятно почти прозрачно: плотное ядро — белое, к краю оранжевое (смена карты без пересборки)
    if (!this.headMap) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const x = cv.getContext('2d'), grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,250,232,1)');
      grd.addColorStop(0.28, 'rgba(255,214,140,1)');
      grd.addColorStop(0.5, 'rgba(255,150,60,0.6)');
      grd.addColorStop(1, 'rgba(255,110,30,0)');
      x.fillStyle = grd;
      x.fillRect(0, 0, 64, 64);
      this.headMap = new THREE.CanvasTexture(cv);
      this.headMap.colorSpace = THREE.SRGBColorSpace;
    }
    this.trail ||= this.makeTrail(scn);
    // Под водой небо и звёзды не видны: оболочка вокруг камеры цвета тумана закрывает всё дальше 300 м
    if (!this.veil) {
      this.veil = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, transparent: true }));
      this.veil.renderOrder = 50;
      this.veil.frustumCulled = false;
      this.veil.visible = false;
      scn.add(this.veil);
    }
    this.seaGlow ||= new SeaGlow(scn, this.E.ringC.clone().setY(SEA + 2));
    this.ring ||= new OldGate(scn, { c: this.E.ringC, n: this.E.ringN, r: 280 });
    this.bed ||= new Seabed(scn, this.E.ringC, 280);
    this.mglow ||= new MountainGlow(scn, this.E.mt);
    this.rift ||= new Rift(scn, V(GIANT.x, 0, GIANT.z), this.E.ringC);
    this.riftLight ||= (() => { const l = new THREE.PointLight(0xff3010, 0, 9000, 1.2); scn.add(l); return l; })();
    this.vapor ||= this.makeVapor(scn);
    // Кольцо света, когда приходит ступень скорости
    this.lightRing ||= this.makeVapor(scn, '1.0, 0.84, 0.55');
    // Иней слетает осколками (прорыв); лёд колец Сатурна — своя группа у места пролёта (float32 вдали)
    if (!this.ice) { this.ice = new Shards(scn, 320, 0xd2e6ff, 0.09); this.ice.mat.blending = THREE.NormalBlending; }
    if (!this.ringG) { this.ringG = new THREE.Group(); scn.add(this.ringG); this.ringIce = new Shards(this.ringG, 1600, 0xdcebff, 0.1); this.ringIce.life = 600; }
    // С Земли капсулу не разглядеть: яркая «звезда» и тонкий блестящий хвост обломков за ней
    this.heroGlint ||= this.makeGlint(scn, new THREE.Color(0.82, 0.9, 1.0));
    this.tail ||= Array.from({ length: 10 }, () => this.makeGlint(scn, new THREE.Color(0.95, 0.93, 0.88)));
    this.boats ||= [makeRescueBoat(), makeRescueBoat()].map((b) => { scn.add(b); return b; });
    this.blanket ||= (() => { const b = makeBlanket(); b.visible = false; scn.add(b); return b; })();
    this.chestGlow ||= glowSprite(new THREE.Color(1.0, 0.8, 0.42), 0.6, { soft: 0.18 });
    if (!this.chestGlow.parent) scn.add(this.chestGlow);
    this.chestGlow.visible = false;
    this.chestGlow.material.depthTest = false;
    this.chestGlow.renderOrder = 8;
    this.buildMemory();
    if (!this.folk) {
      const gltf = await loadFolk();
      if (stale()) return;
      const F = new Personas(scn), FM = new Personas(this.mem.scene);
      const mk = (F, id, body, opts) => new Actor(F.make(gltf.scene, { id, body }), opts);
      this.folk = { sam: mk(F, 'samOld', BODIES.samOld), dana: mk(F, 'c3dana', FOLK.dana), teo: mk(F, 'c3teo', FOLK.teo), may: mk(F, 'c3may', FOLK.may) };
      this.ilira = mk(FM, 'ilira', BODIES.ilira);
      this.ilira.into(this.mem.scene);
    }
    this.resetAll();
    await new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); });
    if (stale()) return;
    // Свет — постоянным числом ламп; шейдеры — под чёрным
    const lamps = [this.riftLight, this.ring.light];
    for (const r of [this.cap.group, this.mem.scene]) r.traverse((o) => { if (o.isPointLight) lamps.push(o); });
    C.lights.attach([{ scene: scn, point: WORLD_LAMPS, spot: 0 }, { scene: this.mem.scene, point: MEM_LAMPS, spot: 0 }], lamps);
    const warm = [[scn], [this.mem.scene, this.mem.scene], [this.tower.group, scn], [this.cap.group, scn], [this.cap.cabin, scn], [this.plasma.group, scn], [this.glint, scn], [this.fireHead, scn], [this.trail, scn], [this.veil, scn],
      [this.seaGlow.s, scn], [this.ring.group, scn], [this.bed.group, scn], [this.rift.mesh, scn], [this.rift.halo, scn], [this.vapor, scn], [this.lightRing, scn], [this.ice.points, scn], [this.ringIce.points, scn], [this.blanket, scn],
      [this.spray.mesh, scn], [this.smoke.mesh, scn], [this.dust.mesh, scn], [this.heroGlint, scn], ...this.tail.map((t) => [t, scn]), [this.chestGlow, scn], [this.mglow.big, scn], ...this.boats.map((b) => [b, scn])];
    for (const k in this.folk) warm.push([this.folk[k].group, scn]);
    warm.push([this.ilira.group, this.mem.scene]);
    const vis = [];
    for (const [o] of warm) if (o && o !== scn && o !== this.mem.scene) { vis.push([o, o.visible]); o.visible = true; }
    this.cap.cabin.visible = true;
    await Promise.race([C.warm(warm), new Promise((r) => setTimeout(r, 8000))]);
    for (const [o, v] of vis) o.visible = v;
    this.cap.cabin.visible = false;
    if (stale()) return;

    const ok = await S.play(async (S) => {
      S.el.fade.style.transition = 'none';
      S.el.fade.classList.add('on');
      S.setGrade('c3noon', 0);
      await Promise.race([C.score.prepare(CUES.slice(0, 2)), S.wait(4)]);
      await S.card(C.chapter.def.act, C.chapter.def.title, 3.6);
      await this.partTower(S);
    }, { hold: false });
    if (stale() || !ok) return;
    this.startClimb();
  },

  // ---------------------------------------------------------------- места
  geo() {
    if (this.E) return;
    // Остров: вышка спасателей — там же, где в главах 1–2
    const pod = shoreAt(2.85, 0), sea = pod.n.clone(), along = V(0, 0, 0).crossVectors(UP, sea).normalize();
    const at = (a, b, out = new THREE.Vector3()) => { out.copy(pod.p).addScaledVector(along, a).addScaledVector(sea, b); out.y = landY(out.x, out.z); return out; };
    // Кольцо на дне — там же, где оно погибло в прологе
    const p3 = shoreAt(2.85, 3);
    const ringC = p3.p.clone().addScaledVector(p3.n, 1050).addScaledVector(V(0, 0, 0).crossVectors(UP, p3.n).normalize(), 650).setY(-45);
    const ringN = p3.p.clone().sub(ringC).setY(0).normalize();
    // Гора-великан: где тлеет семя
    const gDir = V(GIANT.x, 0, GIANT.z).sub(ringC).setY(0).normalize();
    const mt = V(GIANT.x, 0, GIANT.z).addScaledVector(gDir, -3800);
    mt.y = groundHeight(mt.x, mt.z) + 60;
    const towerP = at(16, -30);
    // Куда сядет капсула: в заливе у вышки, в стороне от кольца
    const splash = towerP.clone().addScaledVector(sea, 520).addScaledVector(along, -260).setY(SEA);
    // Где кувыркается капсула: над морем западнее острова, высоко
    const orbit = towerP.clone().addScaledVector(sea, 14000).addScaledVector(along, -6000).setY(ORBIT_Y);
    this.E = { pod: pod.p, sea, along, at, towerP, ringC, ringN, mt, splash, orbit };
  },

  resetAll() {
    const f = this.folk, scn = this.C.root;
    this.C.indoor = false;
    for (const k in f) { const A = f[k]; A.into(scn); A.show(false); A.clearPoses(99); A.q = null; A.look = null; A.go = null; A.ground = null; A.vel.set(0, 0, 0); A.onStep = null; }
    this.ilira.show(false);
    this.tower.group.visible = false;
    this.cap.show(false);
    this.cap.cabin.visible = false;
    this.cap.burn = 0;
    this.cap.drogue.to = this.cap.drogue.k = this.cap.main.to = this.cap.main.k = 0;
    this.cap.alarmK = this.cap.lampK = 0;
    this.plasma.k = 0;
    this.glint.visible = false;
    this.fireHead.visible = false;
    if (this.trail) this.trail.visible = false;
    this.seaGlow.k = 0;
    this.ring.show(false);
    this.bed.group.visible = false;
    this.bed.lineU.uK.value = 0;
    this.rift.k = this.rift.glow = 0;
    this.riftLight.intensity = 0;
    this.mglow.off();
    this.vapor.visible = false;
    for (const b of this.boats) b.visible = false;
    this.blanket.visible = false;
    this.chestGlow.visible = false;
    this.spray.clear(); this.smoke.clear();
    this.extras = [];
    this.glowT = null;
    this.mem.on = false;
  },

  // ---------------------------------------------------------------- реквизит
  // Блик капсулы: виден издалека как искра (растёт с расстоянием)
  makeGlint(scn, color = new THREE.Color(1.0, 0.97, 0.9)) {
    const s = glowSprite(color, 1, { soft: 0.2 });
    s.material.depthTest = false;
    s.material.fog = false;
    s.renderOrder = 6;
    s.visible = false;
    scn.add(s);
    return s;
  },

  // Дымный след болида днём: аддитивная плазма тонет в светлом небе, а белый дым на голубом виден.
  // Конус вдоль оси Y: у головы (y = 0) узкий и плотный, к хвосту (y = 1) шире и тает
  makeTrail(scn) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.25, 1, 16, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: 'varying float vY; varying vec3 vN, vV; void main() { vY = position.y; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uK; varying float vY; varying vec3 vN, vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = uK * pow(1.0 - vY, 1.6) * smoothstep(0.0, 0.03, vY) * (0.35 + 0.65 * f) * 0.9; vec3 c = mix(vec3(1.0, 0.66, 0.3), vec3(0.74, 0.72, 0.7), smoothstep(0.0, 0.1, vY)); gl_FragColor = vec4(c, a); }',
    }));
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 5;
    scn.add(m);
    return m;
  },

  // Конус пара у звукового барьера: белая «юбка» вокруг героя, расходится назад
  makeVapor(scn, col = '0.96, 0.97, 1.0') {
    const u = { uK: { value: 0 }, uT: { value: 0 } };
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 4.2, 6, 40, 4, true).translate(0, -2.2, 0), new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uK, uT; varying vec2 vUv; varying vec3 vN, vV; void main() { float f = pow(1.0 - abs(dot(vN, vV)), 1.4); float ring = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y); float n = 0.6 + 0.4 * sin(vUv.x * 60.0 + uT * 3.0) * sin(vUv.y * 13.0 - uT * 5.0); float a = uK * ring * (0.08 + 0.92 * f) * n * 0.36; gl_FragColor = vec4(vec3(' + col + '), a); }',
    }));
    m.userData.u = u;
    m.visible = false;
    m.renderOrder = 4;
    scn.add(m);
    return m;
  },

  // Площадка вспышек памяти: темнота, капсула-колыбель, ладонь на стекле, красный луч
  buildMemory() {
    if (this.mem) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010102);
    scene.add(new THREE.HemisphereLight(0x223048, 0x040404, 0.25));
    const pod = new Pod(scene);
    pod.group.visible = true;
    pod.group.position.set(0, 0, 0);
    const lamp = new THREE.PointLight(0xffb070, 6, 6, 1.8);
    lamp.position.set(0.6, 1.4, 0.8);
    scene.add(lamp);
    const cold = new THREE.PointLight(0x8ea6d6, 2, 8, 1.8);
    cold.position.set(-1.2, 1.2, -0.6);
    scene.add(cold);
    const beam = new Beam(scene);
    const shards = new Shards(scene, 120, 0xffa050, 0.08);
    // Обломок крыла: тёмная пластина, по которой ползёт огонь
    const wing = new THREE.Mesh(new THREE.BoxGeometry(4, 0.12, 1.4), new THREE.MeshStandardMaterial({ color: 0x1c1a1a, metalness: 0.85, roughness: 0.3, emissive: new THREE.Color(1.0, 0.3, 0.05), emissiveIntensity: 0 }));
    wing.position.set(30, 6, -12);
    wing.rotation.set(0.1, 0.4, -0.2);
    scene.add(wing);
    this.mem = {
      scene, on: false, pod, lamp, cold, beam, shards, wing, t: 0, beamK: 0,
      update: (dt) => {
        const M = this.mem;
        M.t += dt;
        pod.shine(0.8, M.t);
        shards.update(dt);
        M.beamK = Math.max(0, M.beamK - dt * 1.5);
        beam.set(V(-60, 20, 30), wing.position, 0.25, M.beamK, dt);
        wing.material.emissiveIntensity = Math.max(wing.material.emissiveIntensity - dt * 0.3, 0);
        if (this.ilira?.visible) this.ilira.update(dt);
      },
    };
  },

  // ---------------------------------------------------------------- помощь
  until(S, t) { return S.wait(Math.max(0, t - S.t)); },
  focus(S, p, aperture = 0.0025) { S.focus.on = true; S.focus.dist = S.shot.pos.distanceTo(p); S.focus.aperture = aperture; },
  unfocus(S) { S.focus.on = false; },
  stopLoops(fade = 0.6) { for (const L of this.loops) L.stop(fade); this.loops = []; },
  heroPose(name, k = 1, rate = 3) { const H = this.hp; H.to[name] = k; H.rates[name] = rate; if (rate >= 99) H.w[name] = k; },
  heroClear(rate = 3) { for (const n in this.hp.to) this.heroPose(n, 0, rate); },
  // Кость — с поправкой на ход за этот шаг: модель встаёт на его точку уже после сцены, и на сверхскорости кость
  // отстаёт на кадр пути (на 50 км/с — сотни метров). Модель стоит на метр выше его точки
  fresh(out) { _hf.subVectors(this.P.pos, this.P.root.position).addScaledVector(UP, 1); return _hf.lengthSq() > 0.25 ? out.add(_hf) : out; },
  heroHead(out) { const b = this.P.model.skinned?.bone('Head'); return b ? b.getWorldPosition(out).addScaledVector(UP, 0.05) : out.copy(this.P.pos).addScaledVector(UP, 1.7); },
  heroChest(out) {
    const b = this.P.model.skinned?.bone('Spine2');
    if (!b) return out.copy(this.P.pos).addScaledVector(UP, 1.35);
    b.getWorldPosition(out);
    return out.addScaledVector(_hc.set(0, 0, 1).applyQuaternion(this.P.root.quaternion), 0.14).addScaledVector(_hc.set(0, 1, 0).applyQuaternion(this.P.root.quaternion), 0.06);
  },
  // Лежит вдоль обшивки капсулы (конус от r 1,95 у днища до 1,02 наверху): ступни на высоте y, лицом к корпусу,
  // голова — к поручню. Возвращает точку и поворот в осях капсулы
  onHull(theta, y, lift = 0.1) {
    const nr = V(Math.cos(theta), 0, Math.sin(theta));
    const r = 1.95 - (y - 0.36) * (0.93 / 2.54);
    const up = nr.clone().multiplyScalar(-0.93).addScaledVector(UP, 2.54).normalize();
    const out = nr.clone().multiplyScalar(2.54).addScaledVector(UP, 0.93).normalize();
    const front = out.clone().negate(), side = V(0, 0, 0).crossVectors(up, front);
    const lq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, front));
    return { local: nr.multiplyScalar(r).addScaledVector(UP, y).addScaledVector(out, lift), lq, body: true };
  },
  // Отражение неба на материалах людей (envMap): k — множитель, null — вернуть как было. Без пересборки шейдеров
  dimEnv(actors, k) {
    for (const A of actors) A.group.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        if (m.envMapIntensity == null) continue;
        if (k == null) { if (m.userData.envWas != null) { m.envMapIntensity = m.userData.envWas; delete m.userData.envWas; } }
        else { m.userData.envWas ??= m.envMapIntensity; m.envMapIntensity = m.userData.envWas * k; }
      }
    });
  },
  // Крен кадра, при котором «верх» кадра — ось капсулы (в кабине мир не важен — важно, где пол)
  capRoll(pos, look) {
    const f = _a.subVectors(look, pos).normalize(), r = _b.crossVectors(f, UP).normalize(), u0 = _c.crossVectors(r, f);
    const up = this.cap.axis(_d);
    up.addScaledVector(f, -up.dot(f));
    return Math.atan2(-up.dot(r), up.dot(u0));
  },
  async whenTrue(S, cond, max = 30) {
    const t0 = S.t;
    while (!S.skipping && S.on && !cond() && S.t - t0 < max) await S.wait(0.05);
  },
  extra(p, look, act = {}) {
    const W = this.C.world;
    const q = W.people.spawnActor(p.clone(), Math.atan2(look.x - p.x, look.z - p.z));
    if (!q) return null;
    q.pos.copy(p);
    Object.assign(q.act, act);
    this.extras.push(q);
    return q;
  },
  releaseExtras() {
    const people = this.C?.world.people;
    for (const p of this.extras || []) people?.release(p);
    this.extras = [];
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
  // Звезда на груди: k — яркость (null — погасить)
  glow(k) { this.glowK = k; if (k == null) { this.glowT = null; this.chestGlow.visible = false; } else this.glowT ??= 0; },

  // Звуки главы — синтез поверх общего движка
  hum(k = 1) {
    // Обломки гудят: первые три ноты колыбельной (ми — соль — си), как поющее стекло
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    const out = this.sfx.bus();
    [[329.6, 0], [392, 1.3], [493.9, 2.2]].forEach(([f, d]) => {
      for (const [m, g] of [[1, 0.05], [2.01, 0.018], [3.02, 0.008]]) A.tone({ dur: 3.4, from: f * m, to: f * m * 0.999, gain: g * k, delay: d, dest: out });
    });
    A.tone({ dur: 6, from: 82.4, to: 82, gain: 0.12 * k, dest: out });
  },
  rumble(k = 1, dur = 4) {
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    const out = this.sfx.bus();
    A.noiseBurst({ dur, freq: 90, sweepTo: 40, gain: 0.5 * k, attack: 0.6, brown: true, dest: out });
    A.tone({ dur: dur * 0.8, from: 38, to: 24, gain: 0.4 * k, dest: out });
  },
  chuteCrack(k = 1, pos = null) {
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    const out = this.sfx.dest(pos);
    A.noiseBurst({ dur: 0.18, freq: 900, type: 'bandpass', q: 0.8, gain: 0.5 * k, attack: 0.003, dest: out });
    A.noiseBurst({ dur: 1.6, freq: 420, sweepTo: 200, gain: 0.18 * k, attack: 0.05, dest: out });
  },
  rcs(k = 1) {
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    A.noiseBurst({ dur: 0.22, freq: 2600, sweepTo: 1800, type: 'bandpass', q: 0.6, gain: 0.08 * k, attack: 0.005, dest: this.sfx.bus() });
  },
  // Рёв плазмы: низкий гул и треск — петля
  roar() {
    const sfx = this.sfx;
    return sfx.loop((L, g) => {
      const ctx = sfx.ctx;
      const n = sfx.noise(true), lp = sfx.filt('lowpass', 420, 0.7), ng = ctx.createGain();
      ng.gain.value = 1.0;
      n.connect(lp).connect(ng).connect(g);
      const n2 = sfx.noise(false), bp = sfx.filt('bandpass', 1400, 0.6), g2 = ctx.createGain();
      g2.gain.value = 0.2;
      n2.connect(bp).connect(g2).connect(g);
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = 7.3; lg.gain.value = 0.12; l.connect(lg).connect(g2.gain);
      L.srcs.push(n, n2, l);
    });
  },
  // Под водой: глухой гул и редкие пузыри
  underLoop() {
    const sfx = this.sfx;
    return sfx.loop((L, g) => {
      const ctx = sfx.ctx;
      const n = sfx.noise(true), lp = sfx.filt('lowpass', 260, 0.6), ng = ctx.createGain();
      ng.gain.value = 0.9;
      n.connect(lp).connect(ng).connect(g);
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = 0.09; lg.gain.value = 0.3; l.connect(lg).connect(ng.gain);
      L.srcs.push(n, l);
    });
  },
  bubbles(k = 1) {
    const A = this.C.world.audio;
    if (!A?.ctx) return;
    for (let i = 0; i < 6; i++) A.tone({ dur: 0.06, from: 500 + Math.random() * 600, to: 900 + Math.random() * 900, gain: 0.04 * k, delay: i * 0.05 + Math.random() * 0.1, dest: this.sfx.bus() });
  },

  // Тело героя в сцене (P.driven): стоит, летит, висит, сидит, держится за капсулу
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
      P.landT = 0;
    } else if (H.mode === 'fly') {
      P.poseQ = H.q || null;
      if (H.acc) H.vel.addScaledVector(H.acc, dt);
      P.vel.copy(H.vel);
      P.pos.addScaledVector(H.vel, dt);
      P.grounded = false;
      P.falling = false;
      P.faceAt = H.face || null;
    } else if (H.mode === 'attach') {
      // На капсуле: точка и поворот — в её осях. Капсулу двигает pre — тут же, до героя: на 1400 м/с
      // кадр опоздания — это 23 м
      H.pre?.(dt);
      const g = this.cap.group;
      g.updateMatrixWorld(true);
      P.pos.copy(H.local).applyMatrix4(g.matrixWorld);
      P.poseQ = (P.poseQ || new THREE.Quaternion()).copy(g.quaternion).multiply(H.lq);
      // Лежит на обшивке (body): модель стоит на метр выше точки героя по вертикали мира, а не вдоль тела —
      // на наклонённой и вращающейся капсуле этот метр уводил тело от корпуса. Переносим его на ось тела
      if (H.body) P.pos.add(_hg.set(0, 1, 0).applyQuaternion(P.poseQ)).addScaledVector(UP, -1);
      P.vel.copy(this.cap.vel);
      P.grounded = false;
      P.falling = false;
      P.faceAt = null;
    } else {
      P.poseQ = H.q || null;
      P.vel.set(0, 0, 0);
      if (H.at) P.pos.copy(H.at);
      P.grounded = H.mode === 'sit';
      P.groundY = P.pos.y;
      P.falling = false;
      P.faceAt = H.face || null;
    }
  },

  // ================================================================ I. Вышка, полдень
  async partTower(S) {
    const C = this.C, P = this.P, E = this.E, sfx = this.sfx, f = this.folk, tw = this.tower, sam = f.sam;
    this.setTime(12.6, 0);
    S.setGrade('c3noon', 0);
    tw.group.position.copy(E.towerP);
    tw.group.rotation.y = Math.atan2(E.sea.x, E.sea.z);
    tw.group.visible = true;
    tw.group.updateMatrixWorld(true);
    // Сэм у вышки с рацией, лицом к морю
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = landY;
    const samP = E.at(12.5, -27);
    sam.put(samP, samP.clone().addScaledVector(E.sea, 10));
    sam.pose('present', 0.7, 99);
    // Спасатели на берегу, две лодки на воде
    for (let i = 0; i < 6; i++) {
      const p = E.at(-6 + i * 4.5 + Math.random() * 2, -12 - Math.random() * 6);
      this.extra(p, p.clone().addScaledVector(E.sea, 20), { look: 0.1 });
    }
    this.boats.forEach((b, i) => {
      b.visible = true;
      b.position.copy(E.towerP).addScaledVector(E.sea, 60 + i * 30).addScaledVector(E.along, -20 + i * 50).setY(SEA + 0.1);
      b.rotation.y = Math.atan2(E.sea.x, E.sea.z) + 0.4 * (i ? 1 : -1);
    });
    P.root.visible = false;
    this.hm = { mode: 'hover', at: E.towerP.clone().addScaledVector(E.sea, 200).setY(400) };
    const surf = sfx.surf(), wind = sfx.wind();
    this.loops.push(surf, wind);
    let bob = 0;
    this.fn = (dt) => {
      bob += dt;
      surf.place(0.5, _a.copy(E.towerP).addScaledVector(E.sea, 30).setY(SEA));
      wind.place(0.2);
      tw.update(dt, 0.6);
      this.boats.forEach((b, i) => { b.position.y = SEA + 0.1 + Math.sin(bob * 1.3 + i) * 0.12; b.rotation.z = Math.sin(bob * 1.1 + i * 2) * 0.05; });
    };
    C.score.play('c3-tower', { fade: 2 });

    // --- 1. Вышка, катера, рация
    const wide = E.towerP.clone().addScaledVector(E.sea, 34).addScaledVector(E.along, -22).setY(SEA + 1.6);
    S.cut(wide, E.towerP.clone().add(V(0, 3, 0)), 34);
    S.move({ pos: wide.clone().addScaledVector(E.along, 6), look: samP.clone().add(V(0, 1.4, 0)), fov: 30 }, 9);
    S.hand = 0.4;
    await S.fade(false, 2.2);
    await S.wait(1.6);
    sfx.radio(0.6);
    await S.say('ЦУП (рация)', '«Альба», ЦУП. Расстыковку подтверждаем. Ждём вас к обеду.', 4);
    sfx.radio(0.5);
    await S.say('ДАНА (рация)', 'Принято, ЦУП. Ставьте чайник.', 3);
    // --- 2. Адриан опускается на песок у вышки
    const landP = E.at(10.2, -24.5);
    const from = landP.clone().addScaledVector(E.sea, 40).setY(landP.y + 30);
    P.root.visible = true;
    P.pos.copy(from);
    // Тормозит к земле: к песку приходит без скорости, плащ ложится сам
    const v0 = _a.subVectors(landP, from).multiplyScalar(2 / 2.4).clone();
    this.hm = { mode: 'fly', vel: v0, acc: v0.clone().multiplyScalar(-1 / 2.4), q: qYaw(yawTo(from, landP)) };
    // Сбоку, низко, длинным объективом: камера ведёт его с неба до песка, за ним — Сэм и вышка
    const side = landP.clone().addScaledVector(E.along, -30).addScaledVector(E.sea, 6).setY(landP.y + 1.0);
    S.cut(side, from.clone(), 34);
    const tl = S.t;
    this.fn2 = () => {
      const k = THREE.MathUtils.smoothstep(S.t - tl, 0, 2.6);
      S.shot.pos.copy(side).addScaledVector(E.along, 2 * k);
      S.shot.fov = 34 - 10 * k;
      S.shot.look.lerp(this.heroChest(_d), 0.25);
    };
    await S.wait(2.4);
    this.fn2 = null;
    this.hm = { mode: 'ground', ground: landY, face: samP.clone() };
    P.pos.copy(landP);
    sfx.step(0.6, landP);
    sam.look = this.heroHead(_a).clone();
    // Пауза: плащ оседает, Сэм кивает — без слов
    await S.wait(1.1);
    sam.pose('nod', 1, 6);
    await S.wait(0.5);
    sam.pose('nod', 0, 4);
    await S.wait(1.4);
    // --- Сбой: треск в рации
    sfx.radio(1);
    const onSam = (k = 1.5, fov = 30) => { const h = sam.head(_a).clone(), toH = flat(_b.subVectors(this.heroHead(_c), h)).clone(); S.cut(h.clone().addScaledVector(toH, k).addScaledVector(_c.crossVectors(UP, toH), 0.5).add(V(0, -0.05, 0)), h, fov); this.focus(S, h, 0.003); };
    const onHero = (k = 1.4) => { const h = this.heroHead(_a).clone(), toS = flat(_b.subVectors(sam.head(_c), h)).clone(); S.cut(h.clone().addScaledVector(toS, k).addScaledVector(_c.crossVectors(UP, toS), -0.5), h, 30); this.focus(S, h, 0.003); };
    onSam(2.2, 26);
    sam.look = samP.clone().addScaledVector(E.sea, 10).setY(samP.y + 1.6);
    await S.say('ДАНА (рация)', 'ЦУП, удар по корпусу. Нас крутит.', 2.8);
    await S.say('ДАНА (рация)', 'Теплозащита… датчики теплозащиты красные.', 3.2);
    sfx.radio(0.7);
    S.snap(-6, 7);
    await S.say('ЦУП (рация)', '«Альба», ЦУП. Повторите. …«Альба»?', 3.6);
    S.snap(0, 3);
    // Спасатели замирают; Сэм опускает рацию
    sam.pose('present', 0, 2);
    this.unfocus(S);
    S.cut(E.at(-2, -6).setY(SEA + 1.3), samP.clone().add(V(0, 1.2, 0)), 38);
    await S.wait(2.2);
    // --- 3. Взгляд: на сына, на небо
    sam.look = this.heroHead(_a).clone();
    onSam(1.4);
    await S.wait(1.2);
    sam.look = samP.clone().add(V(0, 40, 0)).addScaledVector(E.sea, 20);
    await S.wait(1.4);
    sam.look = this.heroHead(_a).clone();
    await S.say('СЭМ', 'Я не скажу «иди».', 2.4);
    await S.say('СЭМ', 'Там я тебя не поймаю.', 2.6);
    onHero();
    await S.wait(0.6);
    await S.say('АДРИАН', 'Ты меня уже поймал. Однажды.', 3.0);
    onSam(1.3);
    await S.wait(2.2);
    this.unfocus(S);
    // --- 4. Барьер: он уходит над водой, вокруг раскрывается конус пара, хлопок катится над заливом
    const go = landP.clone().addScaledVector(E.sea, 1).setY(landP.y + 1);
    // Низко над водой, разгон почти горизонтально: за ним по воде бежит след брызг
    this.hm = { mode: 'fly', vel: E.sea.clone().multiplyScalar(30).setY(3), acc: E.sea.clone().multiplyScalar(230).setY(1), q: null };
    P.pos.copy(go);
    // Проводка сбоку, низко над водой: камера идёт рядом, он в профиль, под ним несётся вода,
    // остров уходит за спину; на барьере конус пара раскрывается вокруг него
    const sideCam = (out) => out.copy(P.pos).addScaledVector(E.along, -7.5).addScaledVector(E.sea, -2.5).setY(Math.max(SEA + 1.2, P.pos.y - 0.6));
    S.cut(sideCam(V()), go.clone().addScaledVector(E.sea, 5).add(V(0, 0.8, 0)), 40);
    S.hand = 0.5;
    this.fn2 = () => {
      S.shot.pos.lerp(sideCam(_a), 0.6);
      S.shot.look.lerp(_b.copy(P.pos).addScaledVector(E.sea, 5).add(_c.set(0, 0.6, 0)), 0.5);
      S.shot.fov = 40;
    };
    this.fn = (dt) => {
      if (P.pos.y < 40 && P.vel.length() > 60) this.spray.emit(_a.copy(P.pos).setY(SEA + 0.4).addScaledVector(E.sea, -6), V(0, 4 + Math.random() * 4, 0), 1.6, 2, 9, 0.7);
    };
    sfx.flyby(0.5, 1, 1.2);
    await S.wait(1.35);
    // Барьер: замедление, конус пара
    S.ramp(0.18, 1.8, 6, 1.2);
    this.vaporK = 1;
    this.vaporT = 0;
    const track = this.fn2;
    this.fn2 = (dt) => {
      track();
      this.vaporT += dt;
      const v = this.vapor;
      v.visible = this.vaporK > 0.01;
      if (!v.visible) return;
      const dir = _a.copy(P.vel).normalize();
      v.position.copy(P.pos).addScaledVector(UP, 0.9);
      v.quaternion.setFromUnitVectors(UP, dir);
      v.scale.setScalar(1 + this.vaporT * 0.6);
      v.userData.u.uT.value += dt;
      v.userData.u.uK.value = this.vaporK;
      this.vaporK = Math.max(0, this.vaporK - dt * 0.35);
    };
    this.focus(S, P.pos, 0.0015);
    await S.wait(0.6);
    sfx.sonic(1.2);
    this.spray.emit(P.pos.clone().setY(SEA + 0.5), V(0, 6, 0), 2.5, 4, 26, 0.8);
    await S.wait(1.6);
    this.hm.acc.y = 260;
    await S.wait(1.0);
    this.unfocus(S);
    // Спасатели пригибаются, у Сэма хлопает куртка
    for (const q of this.extras) { q.act.armL = -2.3; q.act.armR = -2.5; q.act.look = 0.3; q.act.phone = 0; }
    S.cut(samP.clone().addScaledVector(E.sea, 3).addScaledVector(E.along, -1.2).setY(samP.y + 1.3), samP.clone().add(V(0, 1.5, 0)).addScaledVector(E.sea, -2), 34);
    sam.look = P.pos.clone();
    await S.wait(2.2);
    await S.fade(true, 0.6);
    this.fn = this.fn2 = null;
    this.vapor.visible = false;
    sam.show(false);
    this.releaseExtras();
    this.stopLoops(0.5);
  },

  // ================================================================ II. Подъём — у игрока
  startClimb() {
    const C = this.C, P = this.P, E = this.E;
    this.phase = 'climb';
    this.fn = this.fn2 = this.cam = null;
    this.hm = null;
    P.root.visible = true;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    this.heroClear(99);
    this.tower.group.visible = false;
    for (const b of this.boats) b.visible = false;
    // Пропуск сцены — герой над заливом, вверх
    if (P.pos.y < 100 || hdist(P.pos, E.towerP) > 3000) P.pos.copy(E.towerP).addScaledVector(E.sea, 400).setY(500);
    P.vel.set(0, 120, 0);
    P.grounded = false;
    P.falling = false;
    // Камера — к капсуле в небе
    this.placeOrbit();
    const to = _a.subVectors(this.cap.group.position, P.pos);
    C.camRig.yaw = Math.atan2(-to.x, -to.z);
    C.camRig.pitch = 0.5;
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    this.climb = { t: 0, said: {}, try: 1 };
    C.score.play('c3-climb', { fade: 2 });
    C.scene.radio('ЦУП: …«Альба», ЦУП. Как слышите? «Альба», ответьте ЦУПу…', 6);
  },

  // Капсула кувыркается высоко над морем: держится, пока он не рядом
  placeOrbit() {
    const cap = this.cap;
    cap.show(true);
    cap.group.position.copy(this.E.orbit);
    cap.vel.set(0, 0, 0);
    cap.spin.set(0.35, 0.9, 0.2);
    cap.burn = 0;
    cap.cabin.visible = false;
  },

  climbTick(dt, realDt) {
    const C = this.C, P = this.P, K = this.climb, R = (t, s) => C.scene.radio(s, t);
    K.t += realDt;
    const once = (key, cond, text, t = 6) => { if (!K.said[key] && cond) { K.said[key] = true; R(t, text); } };
    once('a', K.t > 14, 'ЦУП: …«Альба», ЦУП. Телеметрия есть: вращение растёт. Дана, если слышишь — стабилизируй по крену…', 7);
    once('b', K.t > 30, 'ГОРОД FM · Мира: …связь с «Альбой» потеряна три минуты назад. Над заливом сейчас тихо. Слишком тихо…', 7);
    once('d', K.t > 70, 'ЦУП: …«Альба», ЦУП. Если слышите — мы с вами. Все здесь с вами.', 6);
    const U = C.unease;
    // Воздух густеет: выше 8 км подъём вязнет — в первой попытке к 12 км до 70 м/с (~25 с от 8 км), в третьей к 15 км до 120 м/с (~27 с).
    // Неуют — раньше и сильнее обычного: к пределу попытки в полную силу
    if (!U.out) {
      const s = sstep(THICK_Y, K.try === 1 ? FAINT1_Y : LIMIT_Y, P.pos.y);
      const vmax = 900 * Math.pow((K.try === 1 ? 70 : 120) / 900, s);
      if (P.vel.y > vmax) { P.pos.y -= (P.vel.y - vmax) * realDt; P.vel.y = vmax; }
      U.hold = s * (K.try === 1 ? 1 : 0.85);
    } else U.hold = null;
    // Мысли — субтитрами, без голоса
    const y = P.pos.y, think = (key, cond, text) => { if (!K.said[key] && cond && !U.out) { K.said[key] = true; C.scene.line('АДРИАН (про себя)', text, 3.2); } };
    if (K.try === 1) { think('t1', y > 8600, 'Давай…'); think('t2', y > 10200, 'Я должен.'); think('t3', y > 11400, 'Я смогу.'); }
    else { think('u1', y > 7000, 'Не смотри вниз.'); think('u2', y > 10500, 'Они ждут.'); think('u3', y > 13600, 'Ещё немного.'); }
    // Сэм у вышки провожает его взглядом
    if (this.samWatch) this.folk.sam.look = this.heroHead(_a).clone();
    // Первая попытка — обморок на 12 км; долгого падения нет: из темноты обморока сразу вторая попытка
    U.faintAt = K.try === 1 ? FAINT1_Y : Infinity;
    if (K.try === 1 && U.out && U.black > 0.9) { this.furyPlay(); return; }
    if (K.try === 3 && P.pos.y > LIMIT_Y && !C.scene.on && !U.out) this.partLimitPlay();
  },

  // ================================================================ II. Вторая попытка — ярость
  async furyPlay() {
    const C = this.C, S = C.scene, P = this.P, gen = this.gen;
    this.phase = 'fury';
    C.scene.clearRadio();
    P.driven = this.drive;
    // Лицом туда, куда смотрит камера игрока
    const yaw = C.camRig.yaw + Math.PI;
    this.hm = { mode: 'hover', at: P.pos.clone(), q: qYaw(yaw) };
    const ok = await S.play(async (S) => { await this.partFury(S, yaw); }, { hold: false });
    if (this.gen !== gen) return;
    this.endFury(ok);
  },

  async partFury(S, yaw) {
    const C = this.C, P = this.P, sfx = this.sfx, U = C.unease, E = this.E, A = U.A, sam = this.folk.sam;
    const fwd = V(Math.sin(yaw), 0, Math.cos(yaw)), side = V(0, 0, 0).crossVectors(UP, fwd);
    const head = () => this.heroHead(_a).clone();
    // Камера смотрит на героя и сужает объектив, чтобы он не терялся (f — полуразмер в кадре, м)
    const follow = (f = 3, max = 34) => { this.cam = () => { S.shot.look.lerp(_c.copy(P.pos).addScaledVector(UP, 1), 0.3); S.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(f / S.shot.pos.distanceTo(P.pos))), 1.5, max); }; };
    const yq = qYaw(yaw);
    const gasp = () => { if (A.ctx) A.noiseBurst({ dur: 0.55, freq: 900, sweepTo: 2200, type: 'bandpass', q: 0.9, gain: 0.16, attack: 0.05, dest: A.master }); };
    const thud = () => { if (A.ctx) { A.tone({ dur: 0.5, from: 50, to: 26, gain: 0.6, dest: A.master }); A.noiseBurst({ dur: 0.9, freq: 160, sweepTo: 60, gain: 0.3, attack: 0.01, brown: true, dest: A.master }); } };
    S.setGrade('c3high', 0);
    U.noHand = true;
    // --- Темнота обморока: только сердце и эфир
    await S.fade(true, 0.01);
    U.hold = 0.6;
    S.radio('ЦУП: …«Альба» теряет высоту. Орбита распадается…', 5);
    // Падает без сознания — ниже, чем отключился
    P.pos.y = 7200;
    const fq = new THREE.Quaternion();
    let ft = 0;
    this.hm = { mode: 'fly', vel: V(0, -140, 0), q: fq };
    this.fn = (dt) => { ft += dt; fq.setFromEuler(_e.set(-1.25 + 0.22 * Math.sin(ft * 0.7), yaw + ft * 0.32, 0.3 * Math.sin(ft * 0.45), 'YXZ')); };
    this.fn(0);
    this.heroPose('limp', 1, 99);
    await S.wait(1.4);
    // Лицо в падении — камера держится рядом с головой
    const faceDir = (out) => out.set(0, 0, 1).applyQuaternion(P.root.quaternion);
    this.cam = () => { const hh = this.heroHead(_c); S.shot.pos.copy(hh).addScaledVector(faceDir(_d), 1.05).addScaledVector(side, 0.3); S.shot.look.copy(hh); };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 30);
    S.hand = 0.6;
    await S.fade(false, 0.7);
    await S.wait(1.1);
    // Рывок: очнулся, ловит себя
    gasp();
    this.heroPose('limp', 0, 6);
    this.fn = (dt) => { const H = this.hm; H.vel.y = Math.min(0, H.vel.y + 260 * dt); fq.slerp(yq, 1 - Math.exp(-5 * dt)); };
    await S.wait(0.9);
    this.fn = null;
    this.cam = null;
    this.hm = { mode: 'hover', at: P.pos.clone(), q: yq.clone() };
    // --- Висит над облаками и тяжело дышит; обрывок Даны в эфире. Плащ на крупных планах спереди — доска: до отрыва его нет
    const capeWas = P.noCape;
    P.noCape = true;
    this.heroPose('breath', 1, 3);
    U.hold = 0.4;
    let h = P.pos.clone().addScaledVector(UP, 1.72);
    S.cut(h.clone().addScaledVector(fwd, 1.5).addScaledVector(side, 0.55).add(V(0, -0.15, 0)), h, 30);
    this.focus(S, h, 0.003);
    S.hand = 0.8;
    S.move({ pos: h.clone().addScaledVector(fwd, 1.15).addScaledVector(side, 0.4).add(V(0, -0.1, 0)), look: h, fov: 27 }, 4);
    await S.wait(1.0);
    S.radio('ДАНА (обрывками): …ЦУП… если не… передайте моим…', 5);
    await S.wait(2.3);
    // --- Вспышка: Сэм у вышки, утро этого дня
    const samP = E.at(12.5, -27);
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = landY;
    sam.put(samP, samP.clone().addScaledVector(E.sea, 10));
    sam.look = samP.clone().addScaledVector(E.sea, 6).add(V(0, 2.2, 0));
    const sh = samP.clone().add(V(0, 1.62, 0));
    S.setGrade('c3memory', 0);
    this.unfocus(S);
    S.cut(sh.clone().addScaledVector(E.sea, 1.3).addScaledVector(E.along, 0.45).add(V(0, -0.05, 0)), sh, 28);
    S.line('СЭМ', 'Там я тебя не поймаю.', 2.2);
    await S.wait(1.7);
    sam.show(false);
    S.setGrade('c3high', 0);
    // --- Поднимает глаза: высоко в синеве — «звезда»
    h = head();
    S.cut(h.clone().addScaledVector(fwd, 1.1).addScaledVector(side, 0.4).add(V(0, -0.1, 0)), h, 27);
    this.focus(S, h, 0.003);
    this.heroPose('lookUp', 1, 2.5);
    await S.wait(1.1);
    this.glintScene = true;
    h = head();
    S.cut(h.clone().addScaledVector(fwd, -0.9).addScaledVector(side, 0.45).add(V(0, -0.35, 0)), this.cap.group.position, 26);
    this.unfocus(S);
    await S.wait(1.7);
    // --- Ярость: кулаки, челюсть — «ДАВАЙ!», рывок
    this.glintScene = false;
    this.heroPose('lookUp', 0, 4);
    this.heroPose('breath', 0, 4);
    this.heroPose('rage', 1, 5);
    h = head();
    S.cut(h.clone().addScaledVector(fwd, 0.95).addScaledVector(side, -0.3).add(V(0, -0.35, 0)), h.clone().add(V(0, 0.05, 0)), 24);
    this.focus(S, h, 0.004);
    S.hand = 1.0;
    if (A.ctx) A.noiseBurst({ dur: 0.8, freq: 700, sweepTo: 1500, type: 'bandpass', q: 1.0, gain: 0.12, attack: 0.25, dest: A.master });
    await S.wait(1.0);
    S.line('АДРИАН', 'ДАВАЙ!', 1.6);
    C.score.duck(0.12, 9);
    await S.wait(0.5);
    // Отрыв: камера ниже, он уходит вверх, кольцо пара — замедление
    P.noCape = capeWas;
    const p0 = P.pos.clone();
    this.hm = { mode: 'fly', vel: V(0, 40, 0), acc: V(0, 900, 0), q: yq.clone() };
    S.cut(p0.clone().addScaledVector(side, 9).addScaledVector(fwd, 4).add(V(0, -14, 0)), p0.clone().add(V(0, 6, 0)), 30);
    this.unfocus(S);
    S.hand = 0.5;
    follow(2.5, 30);
    this.vaporK = 1;
    this.vaporT = 0;
    this.fn2 = (dt) => this.vaporTick(this.vapor, dt, 0.35);
    S.ramp(0.3, 1.0, 6, 1.0);
    sfx.sonic(0.9);
    await S.wait(2.0);
    this.fn2 = null;
    this.vapor.visible = false;
    // --- Вплотную: подъём вязнет, иней ползёт по лицу; крика не слышно — только сердце
    P.pos.y = 10500;
    this.hm = { mode: 'fly', vel: V(0, 220, 0), acc: V(0, -45, 0), q: yq.clone() };
    U.hold = 0.75;
    h = P.pos.clone().addScaledVector(UP, 1.72);
    S.cut(h.clone().addScaledVector(fwd, 1.05).addScaledVector(side, 0.35).addScaledVector(UP, -0.3), h, 24);
    this.cam = () => { const hh = this.heroHead(_c); S.shot.pos.copy(hh).addScaledVector(fwd, 1.05).addScaledVector(side, 0.35).addScaledVector(UP, -0.3); S.shot.look.copy(hh).addScaledVector(UP, 0.05); };
    this.focus(S, h, 0.004);
    S.hand = 1.4;
    await S.wait(2.0);
    // Кулак: иней на костяшках трескается и сыплется
    P.pos.y = 11800;
    this.hm = { mode: 'fly', vel: V(0, 110, 0), acc: V(0, -30, 0), q: yq.clone() };
    const fist = () => P.model.skinned?.bone('RightHand')?.getWorldPosition(_d) || _d.copy(P.pos).addScaledVector(UP, 0.9).addScaledVector(side, -0.35);
    this.cam = () => { const f = fist(); S.shot.look.copy(f); S.shot.pos.copy(f).addScaledVector(fwd, 0.85).addScaledVector(side, -0.55).addScaledVector(UP, 0.25); };
    S.cut(P.pos.clone().addScaledVector(fwd, 0.85).addScaledVector(UP, 1.1), P.pos.clone().addScaledVector(UP, 0.9), 26);
    S.focus.on = true;
    S.focus.dist = 1.05;
    S.focus.aperture = 0.005;
    let iceT = 0;
    this.fn = (dt) => { iceT -= dt; if (iceT <= 0) { iceT = 0.08; this.ice.burst(fist().clone(), 9, 0.8); } };
    await S.wait(1.6);
    this.fn = null;
    // Снизу и издали: маленькая фигура на тёмной синеве, почти стоит
    P.pos.y = 13200;
    this.hm = { mode: 'fly', vel: V(0, 28, 0), acc: V(0, -10, 0), q: yq.clone() };
    const top = P.pos.clone();
    S.cut(top.clone().addScaledVector(side, 40).addScaledVector(fwd, 22).add(V(0, -60, 0)), top.clone().add(V(0, 1, 0)), 8);
    follow(3, 12);
    this.unfocus(S);
    S.hand = 0.5;
    U.hold = 0.9;
    await S.wait(1.8);
    // --- Почти у цели: тянет руку к «звезде» над собой — и темнота
    P.pos.y = FURY_Y;
    this.hm = { mode: 'fly', vel: V(0, 6, 0), acc: V(0, -3, 0), q: yq.clone() };
    const toCap = flat(_a.subVectors(this.cap.group.position, P.pos)).clone(), capSide = V(0, 0, 0).crossVectors(UP, toCap);
    this.hm.q = qYaw(Math.atan2(toCap.x, toCap.z));
    this.heroPose('rage', 0, 4);
    this.heroPose('grab', 1, 2.5);
    this.heroPose('lookUp', 1, 3);
    U.hold = 1;
    this.glintScene = true;
    // Взгляд — по лучу «голова — звезда», в нескольких метрах: голова и рука внизу кадра, звезда вверху
    this.cam = () => { const hh = this.heroHead(_c); S.shot.pos.copy(hh).addScaledVector(toCap, -1.3).addScaledVector(capSide, -0.55).addScaledVector(UP, -0.35); S.shot.look.subVectors(this.cap.group.position, hh).normalize().multiplyScalar(4).add(hh); };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 58);
    S.hand = 0.9;
    await S.wait(2.2);
    this.glintScene = false;
    await S.fade(true, 0.12);
    this.cam = null;
    thud();
    U.hold = 0;
    C.score.duck(0.02, 3);
    this.unfocus(S);
    this.heroClear(99);
    this.heroPose('limp', 1, 99);
    await S.wait(1.0);
    // --- Сверху: обмякшее тело падает к морю, камера отстаёт — он уходит вниз
    const bay = E.towerP.clone().addScaledVector(E.sea, 58).addScaledVector(E.along, 6).setY(2600);
    P.pos.copy(bay);
    this.tower.group.visible = true;
    this.hm = { mode: 'fly', vel: V(0, -180, 0), q: fq };
    ft = 0;
    this.fn = (dt) => { ft += dt; fq.setFromEuler(_e.set(-1.25 + 0.22 * Math.sin(ft * 0.7), yaw + ft * 0.32, 0.3 * Math.sin(ft * 0.45), 'YXZ')); };
    this.fn(0);
    let fallT = 0;
    this.cam = (dt = 0) => { fallT += dt; S.shot.pos.copy(P.pos).addScaledVector(side, 5).addScaledVector(fwd, -2).addScaledVector(UP, 7 + fallT * fallT * 9); S.shot.look.copy(P.pos).addScaledVector(UP, 0.8); };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 40);
    S.hand = 0.3;
    await S.fade(false, 0.9);
    await S.wait(2.0);
    // У самой воды: камера низко, он падает в кадр
    P.pos.copy(bay).setY(420);
    this.hm.vel.set(0, -170, 0);
    S.cut(bay.clone().addScaledVector(side, 46).addScaledVector(fwd, 20).setY(SEA + 2.2), bay.clone().setY(150), 34);
    follow(4, 36);
    S.hand = 0.6;
    // Сэм у вышки с рацией
    sam.show(true);
    sam.clearPoses(99);
    sam.put(samP, samP.clone().addScaledVector(E.sea, 10));
    sam.pose('present', 0.7, 99);
    await this.whenTrue(S, () => P.pos.y < 40, 4);
    // Рывок: очнулся и ловит себя в метрах над волнами
    gasp();
    this.heroPose('limp', 0, 7);
    this.heroPose('breath', 1, 3);
    let caught = false;
    this.fn = (dt) => {
      const H = this.hm;
      H.vel.y = Math.min(0, H.vel.y + 470 * dt);
      H.q.slerp(yq, 1 - Math.exp(-7 * dt));
      if (H.vel.y >= 0 && !caught) {
        caught = true;
        this.hm = { mode: 'hover', at: P.pos.clone(), q: yq.clone() };
        this.fn = null;
        const w = P.pos.clone().setY(SEA + 0.5);
        this.spray.emit(w, V(0, 3, 0), 1.6, 2, 9, 0.5);
        for (let i = 0; i < 14; i++) { const a = i * 0.449; this.spray.emit(w.clone().add(V(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5)), V(Math.cos(a) * 11, 2.5, Math.sin(a) * 11), 1.4, 1.5, 6, 0.55); }
        sfx.splash?.(0.6);
        // Сбоку и чуть снизу: над ним небо (камера вдоль воды видит только блик моря)
        this.cam = null;
        S.cut(P.pos.clone().addScaledVector(side, 9).addScaledVector(fwd, 3.5).setY(SEA + 2.4), P.pos.clone().add(V(0, 0.6, 0)), 40);
      }
    };
    await S.wait(1.3);
    // Пропуск — сразу над водой
    if (!caught) { caught = true; this.fn = null; P.pos.copy(bay).setY(SEA + 7); this.hm = { mode: 'hover', at: P.pos.clone(), q: yq.clone() }; }
    this.cam = null;
    U.hold = 0.2;
    await S.wait(0.6);
    // --- Сэм опускает рацию. Они смотрят друг на друга
    const toH = flat(_c.subVectors(P.pos, sh)).clone(), sSide = V(0, 0, 0).crossVectors(UP, toH);
    this.hm.q = qYaw(Math.atan2(-toH.x, -toH.z));
    const hp = P.pos.clone().addScaledVector(UP, 1.72);
    sam.look = hp.clone();
    S.cut(sh.clone().addScaledVector(toH, -1.3).addScaledVector(sSide, 0.55).add(V(0, 0.12, 0)), hp, 16);
    this.focus(S, hp, 0.0015);
    S.hand = 0.7;
    sam.pose('present', 0, 1.2);
    await S.wait(2.2);
    // Он — тяжело дышит, смотрит на отца
    h = head();
    S.cut(h.clone().addScaledVector(toH, -1.4).addScaledVector(sSide, -0.45).add(V(0, -0.1, 0)), h, 28);
    this.focus(S, h, 0.003);
    await S.wait(1.8);
    // Сэм молча кивает
    S.cut(sh.clone().addScaledVector(toH, 1.5).addScaledVector(sSide, 0.4).add(V(0, -0.05, 0)), sh, 28);
    this.focus(S, sh, 0.003);
    await S.wait(0.8);
    sam.pose('nod', 1, 5);
    await S.wait(0.7);
    sam.pose('nod', 0, 3);
    await S.wait(1.2);
    // Смотрит вверх
    this.heroPose('lookUp', 1, 2);
    h = head();
    S.cut(h.clone().addScaledVector(toH, -1.2).addScaledVector(sSide, 0.4).add(V(0, -0.15, 0)), h, 30);
    this.focus(S, h, 0.003);
    await S.wait(1.4);
    this.glintScene = true;
    h = head();
    S.cut(h.clone().addScaledVector(fwd, -0.8).addScaledVector(side, 0.5).add(V(0, -0.4, 0)), this.cap.group.position, 26);
    this.unfocus(S);
    await S.wait(2.2);
    this.glintScene = false;
  },

  // Третья попытка — снова у игрока, над водой
  endFury() {
    const C = this.C, P = this.P, K = this.climb;
    this.phase = 'climb';
    K.try = 3;
    this.fn = this.fn2 = this.cam = null;
    this.glintScene = false;
    // Сэм остаётся у вышки и провожает его взглядом
    this.samWatch = true;
    this.vapor.visible = false;
    C.unease.noHand = false;
    C.unease.hold = null;
    this.heroClear(4);
    this.hm = null;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    P.vel.set(0, 0, 0);
    P.grounded = false;
    P.falling = false;
    const to = _a.subVectors(this.cap.group.position, P.pos);
    C.camRig.yaw = Math.atan2(-to.x, -to.z);
    C.camRig.pitch = 0.5;
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    if (!C.score.cur) C.score.play('c3-climb', { fade: 2, offset: 10 });
    C.scene.radio('ЦУП: …«Альба», ЦУП. До входа в атмосферу шесть минут. Держитесь…', 6);
  },

  // Конус пара (или кольцо света) за героем; k гаснет со скоростью fade
  vaporTick(v, dt, fade) {
    const P = this.P;
    this.vaporT += dt;
    v.visible = this.vaporK > 0.01;
    if (!v.visible) return;
    const dir = _b.copy(P.vel).normalize();
    v.position.copy(P.pos).addScaledVector(UP, 0.9);
    v.quaternion.setFromUnitVectors(UP, dir);
    v.scale.setScalar(1 + this.vaporT * 0.6);
    v.userData.u.uT.value += dt;
    v.userData.u.uK.value = this.vaporK;
    this.vaporK = Math.max(0, this.vaporK - dt * fade);
  },

  // ================================================================ II. Предел
  async partLimitPlay() {
    const C = this.C, S = C.scene, gen = this.gen;
    this.phase = 'limit';
    C.scene.clearRadio();
    this.P.driven = this.drive;
    this.hm = { mode: 'hover', at: this.P.pos.clone(), q: qYaw(Math.atan2(this.P.vel.x, this.P.vel.z) || 0) };
    const ok = await S.play(async (S) => { await this.partLimit(S); }, { hold: false });
    if (this.gen !== gen) return;
    this.startOrbit(ok);
  },

  async partLimit(S) {
    const C = this.C, P = this.P, sfx = this.sfx, U = C.unease, mem = this.mem;
    S.setGrade('c3high', 1);
    C.score.play('c3-limit', { fade: 1.5 });
    // Неуют держит сцена: иней, сердце, рука к груди
    U.hold = 1;
    const head = () => this.heroHead(_a).clone();
    const yaw = this.hm.q ? new THREE.Euler().setFromQuaternion(this.hm.q, 'YXZ').y : 0;
    const fwd = V(Math.sin(yaw), 0, Math.cos(yaw)), side = V(0, 0, 0).crossVectors(UP, fwd);
    const close = () => { const h = head(); S.cut(h.clone().addScaledVector(side, 0.85).addScaledVector(fwd, 0.35), h, 28); this.focus(S, h, 0.003); };
    // Тяжесть: он почти встаёт в воздухе — снизу и издали маленькая фигура на тёмной синеве; дрожит.
    // Вверху поля под ним клетками — поэтому не сверху
    const p0 = P.pos.clone(), q0 = this.hm.q;
    this.hm = { mode: 'fly', vel: V(0, 28, 0), acc: V(0, -10.8, 0), q: q0 };
    this.heroPose('rage', 0.6, 3);
    S.cut(p0.clone().addScaledVector(side, -36).addScaledVector(fwd, 24).add(V(0, -55, 0)), p0.clone().add(V(0, 1, 0)), 8);
    this.cam = () => { S.shot.look.lerp(_c.copy(P.pos).addScaledVector(UP, 1), 0.3); S.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(3 / S.shot.pos.distanceTo(P.pos))), 1.5, 14); };
    S.hand = 0.4;
    await S.wait(2.6);
    // Встал: дальше висит на месте
    this.cam = null;
    this.hm = { mode: 'hover', at: P.pos.clone(), q: q0 };
    close();
    S.hand = 0.9;
    await S.wait(2.6);
    this.heroPose('rage', 0, 2);
    S.move({ pos: head().addScaledVector(side, 0.62).addScaledVector(fwd, 0.25), look: head(), fov: 24 }, 3);
    await S.wait(1.6);
    // Вспышки памяти: по нескольку кадров, обрывками
    const flashMem = async (kind, t) => {
      C.setStage(mem);
      mem.on = true;
      S.setGrade('c3memory', 0);
      this.unfocus(S);
      if (kind === 'beam') {
        mem.beamK = 1;
        mem.wing.material.emissiveIntensity = 3;
        mem.shards.burst(mem.wing.position, 60, 9);
        S.cut(V(18, 8, 4), mem.wing.position, 34);
        sfx.beam?.(0.5, 1);
      } else if (kind === 'palm') {
        const il = this.ilira;
        il.show(true);
        il.clearPoses(99);
        il.put(V(0.25, 0, 1.0), V(0, 0.4, 0));
        il.pose('reach', 0.55, 99);
        il.pose('palm', 1, 99);
        il.look = V(0, 0.4, 0);
        S.cut(V(-0.05, 0.42, 0.05), V(0.2, 1.3, 0.6), 46);
        S.rain = 0.6;
        sfx.cry?.(0.25, 1);
      }
      await S.wait(t);
      S.rain = 0;
      C.setStage(null);
      mem.on = false;
      this.ilira.show(false);
      S.setGrade('c3high', 0);
    };
    await flashMem('beam', 0.35);
    close();
    await S.wait(0.9);
    await flashMem('palm', 0.5);
    close();
    await S.wait(0.6);
    S.flash(0.9);
    sfx.gateHit?.(0.4);
    await S.wait(0.5);
    // Сердце сбивается — тишина
    C.score.duck(0.05, 3);
    close();
    await S.wait(2.2);
    // Тепло: звезда светится, иней отступает
    this.glow(1);
    sfx.shimmer(0.8);
    const ch = this.heroChest(_b).clone();
    S.cut(ch.clone().addScaledVector(fwd, 1.0).addScaledVector(side, 0.3).add(V(0, 0.1, 0)), ch, 30);
    this.focus(S, ch, 0.004);
    S.ramp(0.3, 2.4, 3, 1);
    U.hold = 0;
    await S.wait(3.0);
    close();
    this.heroPose('lookUp', 1, 1.2);
    await S.wait(2.0);
    this.unfocus(S);
    // --- 7. Прорыв одним планом: иней слетает осколками, кольцо пара, небо темнеет до черноты
    U.hold = null;
    this.heroPose('lookUp', 0, 3);
    this.heroPose('rage', 0, 99);
    this.ice.burst(this.heroChest(_d).clone(), 140, 7);
    this.vaporK = 1;
    this.vaporT = 0;
    this.fn2 = (dt) => this.vaporTick(this.vapor, dt, 0.5);
    sfx.sonic(1.0);
    this.hm = { mode: 'fly', vel: V(0, 60, 0), acc: V(0, 1500, 0), q: qYaw(yaw) };
    // Камера рядом и ниже, смотрит на него — и не успевает: отстаёт всё сильнее, он уходит в темнеющее небо.
    // Линии скорости здесь не нужны: скорость видна по небу
    let rt = 0;
    this.noLines = true;
    this.cam = (dt = 0) => {
      rt += dt;
      S.shot.pos.copy(P.pos).addScaledVector(side, 2.2 + rt * 1.4).addScaledVector(fwd, 1.2).addScaledVector(UP, -2 - rt * rt * 0.9);
      S.shot.look.copy(P.pos).addScaledVector(UP, 1.2);
    };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 40);
    S.hand = 0.6;
    S.ramp(0.3, 0.9, 6, 1.0);
    await S.wait(5.5);
    this.cam = null;
    this.noLines = false;
    this.fn2 = null;
    this.vapor.visible = false;
    // --- 7а. Космос: рамка во весь экран, изгиб Земли под ним
    U.k = 0;
    this.heroPose('lookUp', 0, 99);
    const sp = P.pos.clone().setY(SPACE_Y);
    P.pos.copy(sp);
    // Висит над Землёй: горизонт с 46 км — на 39° ниже взгляда, поэтому камера за спиной и выше смотрит вниз,
    // и он стоит силуэтом на голубой кромке. Медленно отъезжаем: рамка раскрывается
    this.hm = { mode: 'hover', at: sp.clone(), q: qYaw(yaw) };
    S.setGrade('c3space', 0);
    S.frame(0, 0.1);
    // Взгляд на 37° вниз — туда же, где кромка: он стоит прямо на ней
    const camP = sp.clone().addScaledVector(fwd, -8).addScaledVector(side, 2.5).add(V(0, 6, 0));
    S.cut(camP, sp.clone().addScaledVector(fwd, 40).add(V(0, -30, 0)), 46);
    S.move({ pos: sp.clone().addScaledVector(fwd, -34).addScaledVector(side, 8).add(V(0, 25, 0)), look: sp.clone().addScaledVector(fwd, 60).add(V(0, -45, 0)), fov: 58 }, 12);
    S.hand = 0.15;
    await S.wait(8.0);
    S.frame(1, 2.2);
    await S.wait(2.5);
    this.glow(0.35);
  },

  // ================================================================ III. Капсула — у игрока
  startOrbit(played) {
    const C = this.C, P = this.P;
    this.phase = 'orbit';
    this.samWatch = false;
    this.noLines = false;
    this.folk.sam.show(false);
    this.tower.group.visible = false;
    this.limitDone = true;
    C.unease.hold = null;
    this.fn = this.fn2 = this.cam = null;
    this.hm = null;
    P.driven = null;
    P.poseQ = null;
    this.heroClear(99);
    if (P.pos.y < SPACE_Y - 2000) P.pos.y = SPACE_Y;
    P.vel.set(0, 0, 0);
    this.placeOrbit();
    const to = _a.subVectors(this.cap.group.position, P.pos);
    C.camRig.yaw = Math.atan2(-to.x, -to.z);
    C.camRig.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) * 0.6;
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    this.orbitK = { t: 0, said: {} };
    if (!C.score.cur) C.score.play('c3-climb', { fade: 2, offset: 20 });
    C.scene.radio('ЦУП: …есть сигнал! «Альба», ЦУП, слышим вас! Дана?', 5);
  },

  orbitTick(dt, realDt) {
    const C = this.C, P = this.P, K = this.orbitK, R = (t, s) => C.scene.radio(s, t);
    K.t += realDt;
    const once = (key, cond, text, t = 6) => { if (!K.said[key] && cond) { K.said[key] = true; R(t, text); } };
    once('a', K.t > 10, 'ДАНА: …ЦУП, крутит всё сильнее. Тео без сознания. Мэй держит его.', 6);
    once('b', K.t > 26, 'ЦУП: …Дана, вход через четыре минуты. С такой теплозащитой… Дана, мы ищем решение.', 7);
    once('c', K.t > 45, 'ДАНА: …ЦУП. Передайте моим… (помехи)', 5);
    if (hdist(P.pos, this.cap.group.position) < CATCH_R && Math.abs(P.pos.y - this.cap.group.position.y) < CATCH_R && !C.scene.on) this.catchPlay();
  },

  // Капсула кувыркается на месте; блик виден издалека
  capTick(dt) {
    const cap = this.cap;
    if (!cap.group.visible) return;
    if (this.phase === 'climb' || this.phase === 'orbit' || this.phase === 'limit' || this.phase === 'fury') {
      _e.set(cap.spin.x * dt, cap.spin.y * dt, cap.spin.z * dt);
      cap.group.quaternion.multiply(_q.setFromEuler(_e));
      if (Math.random() < dt * 0.7) { const i = (Math.random() * 4) | 0; cap.puff(i, 1); }
    }
    cap.update(dt);
    const cam = this.C.camera.position, d = cam.distanceTo(cap.group.position);
    // Из космоса — силуэтом, а не точкой: капсула ~4 м, поэтому вдали растёт и не бывает меньше ~1,6° в кадре.
    // С Земли (камера ниже 30 км) её не разглядеть: яркая «звезда» и тонкий блестящий хвост обломков
    const far = this.phase === 'climb' || this.phase === 'fury' || this.phase === 'limit' || this.phase === 'orbit';
    const ground = far && cam.y < 30000;
    cap.group.scale.setScalar(ground ? 1e-4 : far ? Math.max(1, d * 0.007) : 1);
    const glint = cap.group.visible && d > 400 && (!this.C.scene.on || this.glintScene);
    this.glint.visible = glint;
    // С Земли капсула дальше дальней плоскости камеры: звезду и хвост рисуем ближе по тому же лучу (масштаб m)
    const m = ground ? Math.min(1, 15000 / d) : 1;
    const near = (p, out) => out.subVectors(p, cam).multiplyScalar(m).add(cam);
    if (glint) {
      near(cap.group.position, this.glint.position);
      this.glint.scale.setScalar(m * (ground ? d * 0.03 : Math.max(4, d * 0.005)));
      this.glint.material.opacity = ground ? 0.9 + 0.1 * Math.sin(this.hp.t * 11) : 0.55 + 0.2 * Math.sin(this.hp.t * 9);
    }
    const tailDir = _b.copy(this.E.along).multiplyScalar(-1).add(_c.set(0, -0.3, 0)).normalize();
    for (let i = 0; i < this.tail.length; i++) {
      const s = this.tail[i];
      s.visible = glint && ground;
      if (!s.visible) continue;
      near(_d.copy(cap.group.position).addScaledVector(tailDir, d * 0.013 * (i + 1) * (1 + i * 0.12)), s.position);
      s.scale.setScalar(m * d * 0.02 * (1 - i / 13));
      s.material.opacity = (0.55 - i * 0.04) * (0.6 + 0.4 * Math.sin(this.hp.t * (7 + i * 1.7) + i * 2.1));
    }
  },

  async catchPlay() {
    const C = this.C, S = C.scene, gen = this.gen;
    this.phase = 'catch';
    C.scene.clearRadio();
    this.P.driven = this.drive;
    const ok = await S.play(async (S) => {
      await this.partCatch(S);
      await this.partFire(S);
    }, { hold: false });
    if (this.gen !== gen) return;
    this.startMoon(ok);
  },

  async partCatch(S) {
    const C = this.C, P = this.P, sfx = this.sfx, cap = this.cap, f = this.folk;
    S.setGrade('c3space', 0.5);
    C.score.stop(1.5);
    const g = cap.group;
    // Камера — в осях капсулы, вращение — в плоскости кадра: капсула стоит, мир кружит
    cap.spin.set(0, 0, 0);
    let roll = 0, rollV = 1.25;
    const RAIL = Math.atan2(-0.45, 0.86);   // где поручень (угол вокруг оси капсулы)
    // Камера смотрит вдоль оси вращения — вниз, на кромку Земли (с 58 км она на 40° ниже горизонта).
    // Капсула в кадре стоит прямо, герой у правого края; камера крутится вместе с ней — кружит мир
    const P0 = this.P.pos;
    const fwd = flat(_a.subVectors(g.position, P0)).clone();
    const d = fwd.clone().multiplyScalar(Math.cos(0.7)).addScaledVector(UP, -Math.sin(0.7)).normalize();
    const u = UP.clone().addScaledVector(d, -UP.dot(d)).normalize(), r = V(0, 0, 0).crossVectors(d, u);
    const w = r.clone().multiplyScalar(0.9).addScaledVector(d, -0.45).normalize();
    const nr = V(Math.cos(RAIL), 0, Math.sin(RAIL));
    const mL = new THREE.Matrix4().makeBasis(nr, UP, V(0, 0, 0).crossVectors(nr, UP));
    const mW = new THREE.Matrix4().makeBasis(w, u, V(0, 0, 0).crossVectors(w, u));
    const q0 = new THREE.Quaternion().setFromRotationMatrix(mW.multiply(mL.invert()));
    const pivot = g.position.clone().addScaledVector(u, 1.6);
    const camW = pivot.clone().addScaledVector(d, -9);
    // Герой держится за поручень у люка
    this.hm = { mode: 'attach', ...this.onHull(RAIL, 0.62) };
    this.heroPose('cling', 1, 99);
    this.heroPose('cheek', 1, 99);
    const base = g.position.clone();
    this.cam = (dt) => {
      roll += rollV * dt;
      _q.setFromAxisAngle(d, roll);
      g.quaternion.copy(_q).multiply(q0);
      g.position.copy(base).sub(pivot).applyQuaternion(_q).add(pivot);
      g.updateMatrixWorld(true);
      S.shot.pos.copy(camW);
      S.shot.look.copy(pivot);
      S.shot.roll = -roll;
      S.shot.fov = 40;
    };
    S.cut(camW, pivot, 40);
    S.hand = 0.25;
    const loopB = sfx.wind();
    this.loops.push(loopB);
    loopB.place(0.05);
    await S.wait(1.6);
    sfx.creak(0.8);
    // С каждым оборотом медленнее
    for (let i = 0; i < 6; i++) {
      await S.wait(1.0);
      rollV *= 0.62;
      if (i % 2 === 0) sfx.creak(0.6 + Math.random() * 0.4);
      cap.puff(i, 0.8);
      this.rcs(0.6);
    }
    rollV = 0;
    await S.wait(1.4);
    this.cam = null;
    S.shot.roll = 0;
    // --- 10. Кабина: красный свет, невесомость, лицо за стеклом
    cap.cabin.visible = true;
    cap.alarmK = 0.55;
    cap.lampK = 0.14;
    S.setGrade('c3cabin', 0);
    // Внутри — только красная тревога и лампа: солнце сквозь стенки не светит (render глушит его),
    // и отражение неба на комбинезонах тоже гасим (иначе белое выгорает)
    this.cabinDark = true;
    const crew = [f.dana, f.may, f.teo];
    this.dimEnv([...crew, { group: cap.cabin }], 0.06);
    crew.forEach((A, i) => {
      A.show(true);
      A.clearPoses(99);
      A.pose('sit', 1, 99);
      // Лежит на спине в ложементе, колени вверх: ступни к +X, голова к -X
      A.put(cap.local(0.65, 0.86, cap.seats[i].z, V()), null);
      A.q = g.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.35, Math.PI / 2, 0, 'YXZ')));
      A.look = null;
    });
    f.teo.pose('sleep', 1, 99);
    f.may.look = f.teo.head(_a).clone();
    // Сбоку у изголовья, на уровне лиц: трое в ряд в профиль, ближний — спящий Тео
    const inC = cap.local(-1.05, 1.5, 0.95, V()), lookC = cap.local(-0.7, 1.12, -0.7, V());
    S.cut(inC, lookC, 58, this.capRoll(inC, lookC));
    S.hand = 0.7;
    C.indoor = true;
    await S.wait(2.2);
    // Дана поворачивает голову к иллюминатору
    const win = cap.windows[0].getWorldPosition(V());
    f.dana.look = win.clone();
    const dh = f.dana.head(V());
    // Над лицом, чуть со стороны иллюминатора: она лежит на спине и смотрит вверх
    const dL = cap.group.worldToLocal(dh.clone());
    const onDana = (fov) => { const p = cap.local(dL.x + 0.32, dL.y + 0.62, dL.z + 0.3, V()); S.cut(p, dh, fov, this.capRoll(p, dh)); this.focus(S, dh, 0.004); };
    onDana(40);
    await S.wait(1.6);
    // За стеклом — лицо
    const winN = V(0, 0, 1).applyQuaternion(cap.windows[0].getWorldQuaternion(_q));
    // Снаружи, в профиль: его лицо у самого стекла, под ними — Земля (изнутри не снять: под стеклом обшивка)
    const tan = _b.crossVectors(cap.axis(_d), winN).normalize().clone();
    const faceAt = win.clone().addScaledVector(winN, 0.32);
    const wp = faceAt.clone().addScaledVector(tan, 0.95).addScaledVector(winN, 0.3), wl = faceAt.clone().addScaledVector(winN, -0.12);
    S.cut(wp, wl, 34, this.capRoll(wp, wl));
    this.focus(S, faceAt, 0.003);
    // Герой перебирается к иллюминатору: лицо — вплотную к стеклу
    this.hm = { mode: 'attach', ...this.onHull(0, 1.3, 0.12) };
    this.heroPose('cling', 1, 3);
    this.heroPose('cheek', 0, 99);
    await S.wait(0.05);
    const headL = cap.group.worldToLocal(this.heroHead(V()));
    this.hm.local.add(cap.group.worldToLocal(win.clone().addScaledVector(winN, 0.32)).sub(headL));
    await S.wait(2.35);
    onDana(34);
    f.dana.pose('nod', 1, 4);
    await S.wait(0.6);
    f.dana.pose('nod', 0, 3);
    await S.say('ДАНА', 'ЦУП… нас держат.', 2.6);
    sfx.radio(0.6);
    await S.say('ЦУП (рация)', '«Альба», повторите. Кто держит?', 3.0);
    this.unfocus(S);
    C.indoor = false;
    this.cabinDark = false;
    this.dimEnv([...crew, { group: cap.cabin }], null);
    cap.cabin.visible = false;
    crew.forEach((A) => A.show(false));
    // --- 11. Щит: под днище, ладонями вверх
    S.setGrade('c3fire', 1.5);
    C.score.play('c3-orbit', { fade: 1 });
    // Капсула разворачивается днищем вниз, к Земле
    const qDown = new THREE.Quaternion();
    const qFrom = g.quaternion.clone();
    let turn = 0;
    this.cam = (dt) => { turn = Math.min(1, turn + dt * 0.5); g.quaternion.copy(qFrom).slerp(qDown, THREE.MathUtils.smoothstep(turn, 0, 1)); };
    S.cut(g.position.clone().add(V(14, 4, 10)), g.position.clone().add(V(0, 1, 0)), 40);
    await S.wait(2.2);
    this.cam = null;
    g.quaternion.copy(qDown);
    this.hm = { mode: 'attach', local: V(0, -2.1, 0), lq: new THREE.Quaternion() };
    this.heroClear(4);
    this.heroPose('hold', 1, 3);
    this.heroPose('strain', 0.4, 3);
    // Вниз: капсула с героем уходит в атмосферу, плазма разгорается
    g.position.y = Math.min(g.position.y, 54000);
    const start = g.position.clone(), dir = V(0, -1, 0).addScaledVector(this.E.sea, -0.55).normalize();
    let fall = 0;
    const roar = this.roar();
    this.loops.push(roar);
    this.hm.pre = (dt) => {
      fall += dt;
      const v = 1400 + fall * 120;
      cap.vel.copy(dir).multiplyScalar(v);
      g.position.addScaledVector(cap.vel, dt);
      const alt = g.position.y;
      const heat = sstep(52000, 40000, alt) * (1 - sstep(14000, 9000, alt));
      cap.burn = heat;
      this.plasma.k = heat;
      this.plasma.len = 30 + heat * 160;
      this.plasma.place(_a.copy(g.position).addScaledVector(dir, 2.6), dir, 3.2);
      roar.place(heat * 0.8);
      g.updateMatrixWorld(true);
    };
    const below = start.clone().addScaledVector(dir, 40).add(V(18, -10, 0));
    S.cut(below, start.clone(), 38);
    await S.wait(2.0);
    // Лицо в огне, снизу
    this.cam = () => { const h = this.heroHead(_a); S.shot.pos.copy(h).addScaledVector(dir, 3.5).add(_b.set(1.4, 0, 1.0)); S.shot.look.copy(h); };
    await this.whenTrue(S, () => cap.burn > 0.6, 12);
    S.shot.fov = 30;
    this.heroPose('strain', 1, 2);
    await S.wait(3.0);
    // Общий план сбоку: хвост огня через полнеба
    // Сбоку и сверху, взгляд вниз: огонь в центре кадра, хвост уходит вверх, под ним — изгиб Земли
    const flank = _d.crossVectors(dir, UP).normalize().clone();
    this.cam = () => { S.shot.pos.copy(g.position).addScaledVector(flank, 300).add(_b.set(0, 150, 0)); S.shot.look.copy(g.position).addScaledVector(dir, 12).add(_c.set(0, 25, 0)); };
    S.shot.fov = 40;
    await S.wait(3.2);
    this.cam = null;
  },

  // ================================================================ IV. Огненная черта, парашюты, вода
  async partFire(S) {
    const C = this.C, P = this.P, E = this.E, sfx = this.sfx, cap = this.cap, f = this.folk, sam = f.sam, g = cap.group;
    // --- 12. С пляжа: огненная черта через всё небо (IMAX, замедление). Капсулу ведёт fn; герой под днищем
    // не нужен в кадре — стоит в её точке без скорости (иначе по экрану бегут его линии скорости)
    this.fn = null;
    this.hm = { mode: 'hover', at: g.position };
    P.root.visible = false;
    // Камера за спинами людей на пляже, низко: их силуэты внизу кадра, черта идёт над морем на 10–15° над горизонтом
    const bp = E.at(3, -31);
    const beach = bp.setY(landY(bp.x, bp.z) + 1.35);
    // Поперёк неба, слева направо над заливом: на камеру черта сжалась бы в штрих
    const skyA = E.towerP.clone().addScaledVector(E.sea, 16000).addScaledVector(E.along, -22000).setY(9500);
    const skyB = E.towerP.clone().addScaledVector(E.sea, 12000).addScaledVector(E.along, 22000).setY(1500);
    const dir = _a.subVectors(skyB, skyA).normalize().clone();
    g.position.copy(skyA);
    cap.burn = 1;
    this.plasma.k = 1;
    this.plasma.len = 5200;
    const fhm = this.fireHead.material, fhMap = fhm.map;
    fhm.map = this.headMap;
    fhm.color.setRGB(1, 1, 1);
    this.tower.group.visible = true;
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = landY;
    const samP = E.at(12.5, -27);
    sam.put(samP, samP.clone().addScaledVector(E.sea, 10));
    for (let i = 0; i < 8; i++) {
      const p = E.at(-14 + i * 4 + Math.random() * 2, -14 - Math.random() * 8);
      this.extra(p, skyB, { look: 1 });
    }
    S.frame(0, 1.2);
    S.setGrade('c3noon', 0);
    let t = 0;
    this.fn = (dt) => {
      t += dt;
      g.position.addScaledVector(dir, 4500 * dt);
      this.plasma.place(g.position, dir, 150);
      // Голова огня: шар света, виден за десятки километров
      const fh = this.fireHead, d = C.camera.position.distanceTo(g.position);
      fh.visible = true;
      fh.position.copy(g.position);
      fh.scale.setScalar(Math.max(160, d * 0.05));
      fh.material.opacity = 0.85 + 0.15 * Math.sin(t * 31);
      // Дым за ним: от точки входа в кадр до головы, расширяется к хвосту
      const tr = this.trail, len = Math.min(16000, 3000 + t * 4500);
      tr.visible = true;
      tr.position.copy(g.position);
      tr.quaternion.setFromUnitVectors(UP, _b.copy(dir).negate());
      tr.scale.set(420, len, 420);
      tr.material.uniforms.uK.value = Math.min(1, t * 2);
    };
    S.cut(beach, skyA.clone().lerp(skyB, 0.4).setY(3200), 50);
    S.move({ pos: beach.clone().add(V(0, 0.2, 0)).addScaledVector(E.sea, 1.5), look: skyA.clone().lerp(skyB, 0.55).setY(2800), fov: 46 }, 9);
    S.hand = 0.4;
    await S.wait(3.0);
    S.ramp(0.35, 2.5, 3, 1);
    await S.wait(2.0);
    // Сэм опускает рацию
    sam.look = g.position.clone();
    S.cut(samP.clone().addScaledVector(E.sea, 1.6).addScaledVector(E.along, 0.8).setY(samP.y + 1.55), samP.clone().add(V(0, 1.62, 0)), 28);
    this.focus(S, sam.head(_b), 0.003);
    await S.wait(1.2);
    await S.say('СЭМ', '(тихо) …Как тогда.', 2.8);
    this.unfocus(S);
    S.frame(1, 1.4);
    // --- 13. Парашюты (замедление)
    this.fn = null;
    this.plasma.k = 0;
    this.fireHead.visible = false;
    fhm.map = fhMap;
    fhm.color.setRGB(1.0, 0.62, 0.22);
    this.trail.visible = false;
    P.root.visible = true;
    cap.burn = 0;
    S.setGrade('c3noon', 1);
    const top = E.splash.clone().setY(900);
    g.position.copy(top);
    g.quaternion.identity();
    cap.vel.set(0, -60, 0);
    this.hm = { mode: 'attach', ...this.onHull(-0.6, 0.6, 0.12) };
    this.heroClear(99);
    this.heroPose('cling', 1, 99);
    this.heroPose('cheek', 1, 99);
    let vy = -60;
    this.hm.pre = (dt) => {
      const target = cap.main.k > 0.5 ? -7 : cap.drogue.k > 0.5 ? -28 : -60;
      vy += (target - vy) * Math.min(1, dt * 1.2);
      cap.vel.set(0, vy, 0);
      g.position.addScaledVector(cap.vel, dt);
      g.position.y = Math.max(SEA + 0.6, g.position.y);
      g.rotation.z = Math.sin(t * 0.9) * 0.05;
      t += dt;
    };
    const chute = top.clone().addScaledVector(E.sea, -60).addScaledVector(E.along, 40).add(V(0, -30, 0));
    S.cut(chute, top.clone().add(V(0, 10, 0)), 40);
    this.fn2 = () => { S.shot.look.copy(g.position).add(_a.set(0, 14, 0)); };
    await S.wait(1.4);
    cap.drogue.to = 1;
    this.chuteCrack(0.7);
    S.ramp(0.3, 1.4, 6, 1.2);
    await S.wait(2.2);
    cap.main.to = 1;
    this.chuteCrack(1);
    C.score.play('c3-fire', { fade: 1.5 });
    S.ramp(0.3, 2, 6, 1.2);
    await S.wait(3.0);
    // Адриан отпускает и летит рядом, придерживая стропы
    this.fn2 = null;
    const side = g.position.clone().addScaledVector(E.along, 22).add(V(0, 6, 0));
    S.cut(side, g.position.clone().add(V(0, 6, 0)), 36);
    await S.wait(2.0);
    // Быстрее к воде
    g.position.y = Math.min(g.position.y, 70);
    // --- 14. Вода: удар, брызги; катера, люк
    await this.whenTrue(S, () => g.position.y <= SEA + 0.7, 14);
    this.fn = (dt) => { t += dt; g.position.y = SEA - 0.4 + Math.sin(t * 1.4) * 0.15; g.rotation.z = Math.sin(t * 1.1) * 0.06; };
    sfx.bigSplash?.(0.8, g.position);
    this.spray.emit(g.position.clone().setY(SEA + 0.5), V(0, 5, 0), 2.5, 3, 18, 0.8);
    cap.main.to = 0;
    cap.drogue.to = 0;
    // Герой — над водой рядом
    this.hm = { mode: 'hover', at: g.position.clone().addScaledVector(E.along, 5).setY(SEA + 2.2), face: g.position.clone() };
    this.heroClear(99);
    // Катера подходят, Сэм — в первом
    this.boats.forEach((b, i) => {
      b.visible = true;
      b.position.copy(g.position).addScaledVector(E.sea, -14 - i * 8).addScaledVector(E.along, -4 + i * 10).setY(SEA + 0.1);
      b.rotation.y = Math.atan2(E.sea.x, E.sea.z);
    });
    const boat = this.boats[0];
    const samB = boat.position.clone().add(V(0, 0.55, 0)).addScaledVector(E.sea, 1.2);
    sam.ground = null;
    sam.put(samB, g.position);
    const hatchP = cap.local(0, 3.4, 0, V());
    const wideW = g.position.clone().addScaledVector(E.sea, -30).addScaledVector(E.along, 18).setY(SEA + 3);
    S.cut(wideW, g.position.clone().add(V(0, 1.5, 0)), 40);
    await S.wait(2.6);
    sfx.hatch?.(0.8, hatchP);
    // Дана выбирается из люка; ноги не держат — её подхватывает Сэм
    const dana = f.dana;
    dana.show(true);
    dana.clearPoses(99);
    dana.q = null;
    dana.put(hatchP.clone().add(V(0, -0.6, 0)), samB);
    dana.pose('breath', 0.6, 99);
    await S.wait(1.4);
    dana.put(samB.clone().addScaledVector(E.sea, 0.6).add(V(0, 0, 0)), samB);
    dana.stumble(1);
    sam.pose('reach', 0.8, 5);
    sam.look = dana.head(_a).clone();
    // Двое крупно, на уровне глаз: лица, а не плечи
    const mid = samB.clone().addScaledVector(E.sea, 0.3).add(V(0, 1.55, 0));
    const twoS = mid.clone().addScaledVector(E.along, 2.3).addScaledVector(E.sea, 0.6).add(V(0, 0.05, 0));
    S.cut(twoS, mid, 32);
    this.focus(S, mid, 0.003);
    await S.wait(0.8);
    await S.say('СЭМ', 'Тише. Я тебя держу.', 2.8);
    this.unfocus(S);
    // --- 15. На катере, под одеялом
    sam.pose('reach', 0, 3);
    dana.pose('sit', 1, 99);
    dana.put(samB.clone().addScaledVector(E.sea, 0.4).add(V(0, -0.35, 0)), this.heroHead(_a));
    // Одеяло — на плечах, за спиной: плоскость стоит почти вертикально, верх — у шеи
    dana.update(0.001);
    const dFwd = V(Math.sin(dana.yaw), 0, Math.cos(dana.yaw));
    this.blanket.visible = true;
    this.blanket.rotation.set(-Math.PI / 2 + 0.15, dana.yaw, 0, 'YXZ');
    this.blanket.position.copy(dana.head(_a)).addScaledVector(dFwd, -0.2).add(V(0, -0.2 - 0.75, 0));
    dana.look = this.heroHead(_a).clone();
    this.hm = { mode: 'hover', at: samB.clone().addScaledVector(E.sea, 3.5).addScaledVector(E.along, 1.0).setY(SEA + 1.6), face: dana.head(_b).clone() };
    const dH = () => { dana.update(0.001); return dana.head(_a).clone(); };
    const onDana = () => { const h = dH(), toA = flat(_b.subVectors(this.heroHead(_c), h)).clone(); S.cut(h.clone().addScaledVector(toA, 1.4).addScaledVector(_c.crossVectors(UP, toA), 0.5), h, 30); this.focus(S, h, 0.003); };
    const onAd = () => { const h = this.heroHead(_a).clone(), toD = flat(_b.subVectors(dH(), h)).clone(); S.cut(h.clone().addScaledVector(toD, 1.4).addScaledVector(_c.crossVectors(UP, toD), -0.5), h, 30); this.focus(S, h, 0.003); };
    onDana();
    await S.wait(1.0);
    await S.say('ДАНА', 'Как тебе там?', 2.2);
    onAd();
    await S.wait(1.2);
    await S.say('АДРИАН', '(подумав) Тихо.', 2.2);
    onDana();
    await S.say('ДАНА', 'Нам до Луны три дня. Тебе, наверно, меньше.', 3.4);
    onAd();
    this.heroPose('nod', 0.4, 3);
    await S.wait(2.0);
    this.unfocus(S);
    await S.fade(true, 1.4);
    this.fn = this.fn2 = null;
    this.stopLoops(0.5);
    this.releaseExtras();
    for (const k in f) f[k].show(false);
    this.blanket.visible = false;
    for (const b of this.boats) b.visible = false;
    cap.show(false);
    this.tower.group.visible = false;
  },

  // ================================================================ V. Луна — у игрока
  startMoon() {
    const C = this.C, P = this.P, E = this.E;
    this.phase = 'moon';
    this.fn = this.fn2 = this.cam = null;
    this.hm = null;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    this.heroClear(99);
    this.cap.show(false);
    this.plasma.k = 0;
    this.setTime(19.6, 0);
    // Пропуск — над заливом у острова
    if (hdist(P.pos, E.splash) > 2000 || P.pos.y > 500) P.pos.copy(E.splash).addScaledVector(E.along, 6).setY(SEA + 2.5);
    P.vel.set(0, 0, 0);
    P.grounded = false;
    P.falling = false;
    this.moonBody = ALL_BODIES.find((b) => b.id === 'moon');
    const to = _a.subVectors(this.moonBody.c, P.pos);
    C.camRig.yaw = Math.atan2(-to.x, -to.z);
    C.camRig.pitch = Math.min(1.1, Math.atan2(to.y, Math.hypot(to.x, to.z)) * 0.7);
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    this.moonK = { t: 0, said: {} };
    this.song ||= this.loadSong();
    // Песня «Полёта» начинается здесь, примерно за минуту до «Понял» (паузы сцены Луны подгоняют её 60-ю секунду).
    // Пока файл декодируется или его нет — своя реплика
    this.moonK.song = this.C.score.buffers.has('c3-song');
    C.score.play(this.moonK.song ? 'c3-song' : 'c3-moon', { fade: 3 });
    C.scene.radio('ГОРОД FM · Мира: …экипаж «Альбы» дома. Все трое. Если ты нас слышишь — сегодня ты был выше неба.', 7);
  },

  moonTick(dt, realDt, input) {
    const C = this.C, P = this.P, K = this.moonK, M = this.moonBody;
    K.t += realDt;
    // Файл дошёл чуть позже выхода к Луне — песня сменяет реплику
    if (!K.song && K.t < 20 && C.score.buffers.has('c3-song')) { K.song = true; C.score.play('c3-song', { fade: 2 }); }
    if (this.gears < 1) this.gearTick(realDt, input);
    if (!C.score.cur && K.t > 40) C.score.play('c3-moon', { fade: 3, offset: 30 });
    const d = P.pos.distanceTo(M.c) - M.r;
    if (!C.scene.on && (d < 4000 || (C.world.planetMap.active && C.world.planetMap.body?.id === 'moon'))) this.moonPlay();
  },

  // Песня «Полёта» — первый файл из music/flight/ (кладёт автор, в git не попадает): ложится в реплики музыки
  // сюжета как 'c3-song' — пауза, приглушение и N работают сами. Нет файла — null, звучит своя реплика
  async loadSong() {
    const sc = this.C.score;
    if (sc.buffers.has('c3-song')) return sc.buffers.get('c3-song');
    try {
      const html = await (await fetch('music/flight/')).text();
      const m = html.match(/href="([^"]+\.(?:mp3|ogg|m4a|wav|flac|webm|opus|aac))"/i);
      const ctx = sc.audio.ctx;
      if (!m || !ctx) return null;
      const buf = await ctx.decodeAudioData(await (await fetch('music/flight/' + m[1])).arrayBuffer());
      sc.buffers.set('c3-song', buf);
      return buf;
    } catch { return null; }
  },

  // Ступень скорости приходит в пути: долго держит W+Shift в пустоте (вдали от Земли и Луны) — сцена, и дальше
  // у игрока +E (this.gears: 0 — только Shift, 1 — +E; +Q и +F даёт «Полёт»)
  gearTick(realDt, input) {
    const C = this.C, P = this.P, M = this.moonBody, n = this.gears;
    if (C.scene.on || C.world.planetMap.active) return;
    const open = P.pos.y > 40000 && P.pos.distanceTo(M.c) - M.r > 30000;
    this.gearT = open && input?.boost && input.moveZ > 0.5 ? (this.gearT || 0) + realDt : 0;
    if (this.gearT > GEAR_HOLD[n]) { this.gearT = 0; this.gearPlay(n + 1); }
  },

  async gearPlay(n) {
    const C = this.C, S = C.scene, P = this.P, gen = this.gen, phase = this.phase, glowWas = this.glowT != null ? this.glowK : null;
    this.phase = 'gear';
    P.driven = this.drive;
    const v = P.vel.clone();
    if (v.lengthSq() < 1) v.set(0, 0, 1);
    this.hm = { mode: 'fly', vel: v, acc: V(0, 0, 0), q: new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), v.clone().normalize()) };
    this.gears = n;
    await S.play(async (S) => { await this.partGear(S, n); }, { hold: false });
    if (this.gen !== gen) return;
    this.phase = phase;
    this.fn = this.fn2 = this.cam = null;
    this.lightRing.visible = false;
    this.hm = null;
    P.driven = null;
    P.poseQ = null;
    this.glow(glowWas);
    C.camRig.shot = null;
  },

  // Ступень (~5 с): звезда вспыхивает, кольцо света, рывок
  async partGear(S, n) {
    const P = this.P, sfx = this.sfx, H = this.hm;
    const dir = H.vel.clone().normalize();
    const side = V(0, 0, 0).crossVectors(dir, UP);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const up = V(0, 0, 0).crossVectors(side, dir).normalize();
    // Летит лёжа: голова по ходу, грудь — вниз, к Земле
    const down = up.clone().negate();
    H.q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(dir, down), dir, down));
    // Камера летит вместе с ним: смещение — в осях полёта от кости (грудь или голова)
    const ride = (o, bone) => { this.cam = () => { this.fresh(bone(S.shot.look)); S.shot.pos.copy(S.shot.look).addScaledVector(side, o.x).addScaledVector(down, o.y).addScaledVector(dir, o.z); }; this.cam(); };
    // Грудь и звезда: снизу, чуть впереди
    ride(V(0.35, 1.5, 0.9), (l) => this.heroChest(l));
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 30);
    this.glow(0.6);
    this.focus(S, this.heroChest(_d), 0.004);
    S.hand = 0.5;
    await S.wait(1.0);
    this.glow(1.4);
    this.glowBeat = 1;
    sfx.shimmer(0.9);
    await S.wait(0.7);
    // Кольцо света — и рывок: камера сзади отстаёт, он уходит от неё
    this.unfocus(S);
    let k = 0;
    const v0 = H.vel.length(), v1 = v0 * (n === 1 ? 8 : 5);
    this.cam = () => {
      this.fresh(this.heroChest(S.shot.look));
      S.shot.pos.copy(S.shot.look).addScaledVector(side, 0.7).addScaledVector(up, 0.9).addScaledVector(dir, -(3.5 + 25 * sstep(0, 1, k)));
    };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 36);
    this.vaporK = 1;
    this.vaporT = 0;
    this.fn2 = (dt) => this.vaporTick(this.lightRing, dt, 0.6);
    this.fn = (dt) => { k = Math.min(1, k + dt / 0.6); H.vel.copy(dir).multiplyScalar(v0 + (v1 - v0) * k * k); };
    S.flash(0.5);
    this.rumble(0.7, 2.5);
    sfx.sonic(0.5);
    S.ramp(0.35, 0.6, 6, 1.2);
    await S.wait(1.4);
    // Лицо в профиль: спокойно, глаза вперёд
    this.fn = null;
    this.fn2 = null;
    this.lightRing.visible = false;
    H.vel.copy(dir).multiplyScalar(v1);
    ride(V(1.0, 0.25, 0.3), (l) => this.heroHead(l));
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 28);
    this.focus(S, this.heroHead(_d), 0.003);
    this.glow(0.5);
    await S.wait(1.6);
    this.unfocus(S);
  },

  // Луна → «Полёт» под песню → «Искра»: три сцены подряд, без кадра между ними; ЛКМ пропускает каждую
  async moonPlay() {
    const C = this.C, S = C.scene, gen = this.gen;
    this.phase = 'moonScene';
    this.P.driven = this.drive;
    let ok = await S.play(async (S) => { await this.partMoon(S); }, { hold: false });
    if (this.gen !== gen) return;
    this.phase = 'flight';
    ok = (await S.play(async (S) => { await this.partFlight(S); }, { hold: false })) && ok;
    if (this.gen !== gen) return;
    this.phase = 'moonScene';
    ok = (await S.play(async (S) => { await this.partSpark(S); }, { hold: false })) && ok;
    if (this.gen !== gen) return;
    this.startReturn(ok);
  },

  async partMoon(S) {
    const C = this.C, P = this.P, sfx = this.sfx, W = C.world, PM = W.planetMap, M = this.moonBody;
    await S.fade(true, 0.8);
    // На карту Луны: Земля стоит в небе
    if (!(PM.active && PM.body?.id === 'moon')) PM.enter(P, M, V(0.2, 1, 0.1).normalize(), 0);
    const O = PM.O;
    const ground = (x, z) => O.y + PM.heightLocal(x - O.x, z - O.z);
    const at = P.pos.clone();
    at.y = ground(at.x, at.z);
    P.pos.copy(at);
    // Куда смотреть: на Землю в небе карты
    const earthP = W.space.earth.position.clone();
    const toE = _a.subVectors(earthP, at).normalize().clone();
    const toEh = flat(toE).clone(), side = V(0, 0, 0).crossVectors(UP, toEh);
    this.hm = { mode: 'ground', ground, face: at.clone().addScaledVector(toEh, 10) };
    this.heroClear(99);
    P.capeWind = V(0, 0, 0);
    S.setGrade('c3moon', 0);
    this.moonEarth = { earthP };
    this.seaGlow.k = 0;
    // Песня идёт с выхода к Луне: «Понял» — на её 60-й секунде, паузы до него сжимаются или тянутся (12–30 с).
    // Не играет или ушла далеко (игрок долго летел) — заново под чёрным, так, чтобы до «Понял» была минута
    const song = C.score.buffers.has('c3-song');
    let lk = 1;
    if (song) {
      let at = C.score.cur?.name === 'c3-song' ? C.score.at : Infinity;
      if (at > 100) { C.score.play('c3-song', { fade: 0.6, offset: 30 }); at = 30; }
      lk = (THREE.MathUtils.clamp(60 - at, 12, 30) - 2.5) / 13.7;
    } else C.score.stop(2);
    // --- 17. Тишина: общий план, маленькая фигура на сером, Земля над горизонтом
    const wideP = at.clone().addScaledVector(toEh, -36).addScaledVector(side, 12).setY(ground(at.x, at.z) + 1.5);
    // Земля — на 25° над горизонтом: камера низко за ним, взгляд на 11° вверх — он внизу кадра, она вверху.
    // Кадр во весь экран («IMAX»): в рамку 2,39:1 они вдвоём не помещаются
    S.frame(0, 0.1);
    S.cut(wideP, wideP.clone().addScaledVector(toEh, 100 * Math.cos(0.19)).addScaledVector(UP, 100 * Math.sin(0.19)), 46);
    S.hand = 0.15;
    await S.fade(false, 2.5);
    await S.wait(4.5 * lk);
    // Плащ висит неподвижно
    S.frame(1, 0.1);
    const back = at.clone().addScaledVector(toEh, -2.6).addScaledVector(side, 1.2).add(V(0, 1.3, 0));
    S.cut(back, at.clone().add(V(0, 1.1, 0)), 34);
    await S.wait(3.0 * lk);
    // Ладонь: Земля ложится в неё — камера на линии «Земля — ладонь», за спиной
    this.heroPose('palmUp', 1, 1.2);
    await S.wait(1.6 * lk);
    // Из его глаз: раскрытая ладонь впереди, Земля за ней — ложится в ладонь (голова и плащ спрятаны)
    // Из-за правого плеча, во весь экран: раскрытая ладонь чуть ниже Земли — Земля лежит над ладонью.
    // (Вид из глаз не вышел: на линии «ладонь — Земля» камера упирается в его же руку)
    const hd = this.heroHead(V());
    const hand = P.model.skinned?.bone('RightHand')?.getWorldPosition(V()) || hd.clone().addScaledVector(toEh, 0.6);
    const sideR = _a.crossVectors(toEh, UP).normalize().clone();
    if (sideR.dot(_b.subVectors(hand, hd)) < 0) sideR.negate();
    // Камера чуть ниже глаз: ладонь в метре поднимается в кадре к Земле (на уровне глаз между ними было 12°)
    const ots = hd.clone().addScaledVector(toEh, -0.95).addScaledVector(sideR, 0.54).add(V(0, -0.1, 0));
    // Плащ из-за плеча — плоская доска в углу кадра: с этой склейки и до конца сцены его нет
    this.capeWas ??= P.noCape;
    P.noCape = true;
    // Взгляд — между ладонью и Землёй (Земля на 25° над горизонтом, ладонь — чуть выше головы)
    const between = hd.clone().addScaledVector(toEh, 100 * Math.cos(0.3)).addScaledVector(UP, 100 * Math.sin(0.3));
    S.frame(0, 0.1);
    S.cut(ots, between, 40);
    S.move({ pos: hd.clone().addScaledVector(toEh, -0.75).addScaledVector(sideR, 0.47).add(V(0, -0.12, 0)), look: between, fov: 36 }, 5 * lk);
    this.focus(S, hand, 0.0012);
    if (!song) C.score.play('c3-moon', { fade: 2, offset: 0 });
    await S.wait(4.6 * lk);
    S.frame(1, 0.1);
    this.unfocus(S);
    this.moonAt = at.clone();
    // --- 17а. Понял: опускает глаза на свои руки
    this.heroPose('palmUp', 0, 1.4);
    this.heroPose('hands', 1, 1.4);
    if (this.capeWas != null) { P.noCape = this.capeWas; this.capeWas = null; }
    let hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toEh, 1.7).addScaledVector(side, 0.55).add(V(0, 0.2, 0)), hh.clone().add(V(0, -0.3, 0)), 36);
    this.focus(S, hh, 0.003);
    S.hand = 0.4;
    await S.wait(3.2);
    // На небо: Земля, и там, высоко, — Юпитер диском и искры планет
    const jup = ALL_BODIES.find((b) => b.id === 'jupiter');
    const toJ = _b.subVectors(jup.c, at).normalize().clone(), toJh = flat(toJ.clone()).clone(), sideJ = V(0, 0, 0).crossVectors(UP, toJh);
    this.heroPose('hands', 0, 1.6);
    this.heroPose('lookUp', 1, 1.2);
    this.hm.face = at.clone().addScaledVector(toJh, 10);
    const lowP = at.clone().addScaledVector(toJh, -3.2).addScaledVector(sideJ, 1.1);
    lowP.y = ground(lowP.x, lowP.z) + 0.4;
    this.unfocus(S);
    S.frame(0, 0.1);
    S.cut(lowP, lowP.clone().addScaledVector(toJ, 100), 46);
    S.move({ pos: lowP.clone().addScaledVector(toJh, 0.5), look: lowP.clone().addScaledVector(toJ, 100), fov: 44 }, 5);
    await S.wait(4.2);
    // Лицо: выдох — почти смех. Он может — всё это
    S.frame(1, 0.1);
    hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toJh, 1.0).addScaledVector(sideJ, -0.3).add(V(0, -0.12, 0)), hh, 28);
    this.focus(S, hh, 0.003);
    this.glow(0.7);
    await S.wait(1.2);
    this.heroPose('laugh', 0.35, 2);
    await S.wait(1.8);
    this.heroPose('laugh', 0, 2);
    this.heroPose('lookUp', 0, 2);
    await S.wait(0.6);
    this.unfocus(S);
    P.capeWind = null;
  },

  // ================================================================ «Полёт»: под песню по системе
  // Язык «первого полёта»: сперва неуклюже — перелетел и кубарем в Марс, — потом восторг. Длина — по длине песни
  // (76–110 с): все паузы растягиваются на k. Кадры — по телам bodies.js, на Марсе — карта поверхности
  async partFlight(S) {
    const C = this.C, P = this.P, sfx = this.sfx, W = C.world, PM = W.planetMap;
    const body = (id) => ALL_BODIES.find((b) => b.id === id);
    const moon = this.moonBody, mars = body('mars'), jup = body('jupiter'), sat = body('saturn'), sun = body('sun');
    const buf = await Promise.race([this.song, S.wait(0.3)]);
    // Песня уже идёт с пути к Луне — не с начала: длина сцены по тому, что от неё осталось
    const going = !!buf && C.score.cur?.name === 'c3-song';
    const left = buf?.duration ? buf.duration - (going ? C.score.at : 0) : 76;
    const k = THREE.MathUtils.clamp(left, 76, 110) / 76;
    const w = (t) => S.wait(t * k);
    if (!going) C.score.play(buf ? 'c3-song' : 'c3-orbit', { fade: 1.5 });
    S.setGrade('c3moon', 0);
    // Линии скорости и сверхзвуковой конус — эффекты игры, в этой сцене скорость видна по планетам
    this.noLines = this.flightCalm = true;
    // На карту без надписи с именем планеты
    const enter = (b, n) => { const t = W.toast; W.toast = null; PM.enter(P, b, n, 0); W.toast = t; };
    // Оси полёта: side — вправо, up — над спиной; поза лёжа: голова по ходу, грудь — к down
    const axes = (dir, upHint = UP) => {
      const side = V(0, 0, 0).crossVectors(dir, upHint);
      if (side.lengthSq() < 1e-6) side.crossVectors(dir, V(1, 0, 0));
      side.normalize();
      const up = V(0, 0, 0).crossVectors(side, dir).normalize();
      return { side, up, down: up.clone().negate() };
    };
    const qLie = (dir, down) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(dir, down), dir, down));
    const fly = (dir, v, acc, upHint) => { const a = axes(dir, upHint); this.hm = { mode: 'fly', vel: dir.clone().multiplyScalar(v), acc: dir.clone().multiplyScalar(acc), q: qLie(dir, a.down) }; return a; };
    // Камера идёт за героем: смещение и взгляд — функции времени в его осях (точность — от его точки)
    const ride = (fov, place) => { let t = 0; this.cam = (dt = 0) => { t += dt; place(t, S.shot.pos, S.shot.look); }; this.cam(0); S.cut(S.shot.pos.clone(), S.shot.look.clone(), fov); };
    const head = (out) => this.fresh(this.heroHead(out)), chest = (out) => this.fresh(this.heroChest(out));
    // Склейка: прежняя камера сцены больше не ведёт кадр
    const cut = (pos, look, fov) => { this.cam = null; S.cut(pos, look, fov); };
    const follow = (f = 3, max = 34, min = 1.5, lag = 0.3) => { this.cam = () => { S.shot.look.lerp(_c.copy(P.pos).addScaledVector(UP, 1), lag); S.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(f / S.shot.pos.distanceTo(P.pos))), min, max); }; };
    const puff = (p, n, sp, sz, tint) => {
      this.dust.tint.set(tint);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + Math.random() * 0.3, r = sp * (0.5 + Math.random() * 0.7);
        this.dust.emit(_d.set(p.x + Math.cos(a) * 1.5, p.y + 0.3, p.z + Math.sin(a) * 1.5), _a.set(Math.cos(a) * r, sp * 0.15 * Math.random(), Math.sin(a) * r), 4 + Math.random() * 3, sz, sz * 7, 0.85);
      }
    };
    // Вспышка звезды и кольцо света — новая ступень
    const gearFX = () => { this.glow(1.4); this.glowBeat = 1; sfx.shimmer(0.9); this.vaporK = 1; this.vaporT = 0; this.fn2 = (dt) => this.vaporTick(this.lightRing, dt, 0.6); S.flash(0.4); this.rumble(0.6, 2); };

    // --- Старт с Луны: присел — толчок, кольцо пыли
    let O = PM.O, gl = (x, z) => O.y + PM.heightLocal(x - O.x, z - O.z);
    const at = this.moonAt.clone();
    const toM = flat(_a.subVectors(mars.c, at)).clone(), sideM = V(0, 0, 0).crossVectors(UP, toM);
    this.hm = { mode: 'ground', ground: (x, z) => gl(x, z) - 0.14 * (this.hp.w.crouch || 0), face: at.clone().addScaledVector(toM, 10) };
    this.heroPose('crouch', 1, 2.5);
    let c = at.clone().addScaledVector(sideM, 3.0).addScaledVector(toM, 1.8);
    c.y = gl(c.x, c.z) + 0.35;
    S.frame(1, 0.1);
    cut(c, at.clone().add(V(0, 0.8, 0)), 32);
    this.focus(S, at.clone().add(V(0, 0.9, 0)), 0.003);
    S.hand = 0.4;
    await w(2.2);
    this.unfocus(S);
    this.heroPose('crouch', 0, 14);
    puff(at, 46, 24, 1.4, moon.dust);
    sfx.sonic(0.6);
    this.rumble(0.7, 2);
    this.hm = { mode: 'fly', vel: V(0, 30, 0), acc: V(0, 420, 0), q: qLie(UP, toM) };
    c = at.clone().addScaledVector(sideM, 30).addScaledVector(toM, -10);
    c.y = gl(c.x, c.z) + 0.6;
    cut(c, at.clone().add(V(0, 9, 0)), 46);
    S.hand = 0.4;
    await w(2.6);

    // --- Уходит от Луны: камера впереди и смотрит назад — Луна тает за ним
    PM.leave();
    this.moonEarth = null;
    S.setGrade('c3flight', 1.5);
    const p1 = moon.c.clone().addScaledVector(UP, moon.r + 1800);
    const dM = _a.subVectors(mars.c, p1).normalize().clone();
    P.pos.copy(p1);
    let A = fly(dM, 2000, 7000);
    ride(36, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(dM, 8.5 - t * 0.7).addScaledVector(A.side, 2.4).addScaledVector(A.up, 0.9); });
    S.hand = 0.3;
    await w(4.0);

    // --- Слишком быстро: в профиль, Марс растёт впереди — не остановиться
    const dMa = _a.subVectors(mars.c, moon.c).normalize().clone();
    P.pos.copy(mars.c).addScaledVector(dMa, -(mars.r + 240000));
    A = fly(dMa, 52000, 0);
    // Из-за плеча: голова сбоку в кадре, Марс впереди растёт
    ride(50, (t, pos, look) => { head(look); pos.copy(look).addScaledVector(A.side, 0.8).addScaledVector(dMa, -1.2).addScaledVector(A.up, 0.15); look.addScaledVector(dMa, 2.5); });
    await w(1.4);
    this.heroPose('push', 1, 3);
    await w(1.0);
    this.unfocus(S);
    // Общий план: точка летит в рыжий шар и проносится мимо камеры
    P.pos.copy(mars.c).addScaledVector(dMa, -(mars.r + 150000));
    A = fly(dMa, 40000, 0);
    const marsCam = mars.c.clone().addScaledVector(dMa, -(mars.r + 110000)).addScaledVector(A.side, 5000).addScaledVector(A.up, 2000);
    cut(marsCam, mars.c.clone().addScaledVector(A.up, mars.r * 0.2), 36);
    this.glintHero = 2.5;
    await w(2.4);
    this.glintHero = false;

    // --- Удар: кубарем в горный массив Марса — борозда, воронка, глыбы
    this.cam = null;
    this.heroPose('push', 0, 4);
    enter(mars, dMa.clone().negate());
    O = PM.O;
    const hl = (x, z) => PM.heightLocal(x - O.x, z - O.z);
    gl = (x, z) => O.y + hl(x, z);
    // Вершина рядом (массивы ломаются, равнина — нет): поиск по сетке ±10 км
    let pk = null, hmax = -1e9, hmin = 1e9;
    for (let ix = -50; ix <= 50; ix++) for (let iz = -50; iz <= 50; iz++) {
      const x = P.pos.x + ix * 200, z = P.pos.z + iz * 200, h = hl(x, z);
      if (h > hmax) { hmax = h; pk = V(x, 0, z); }
      hmin = Math.min(hmin, h);
    }
    const inDir = V(0.8, 0, 0.6), sideI = V(0, 0, 0).crossVectors(UP, inDir);
    // Склон на высоте ~половины горы, со стороны подлёта
    const hit = pk.clone();
    for (let i = 0; i < 400 && hl(hit.x, hit.z) > hmin + (hmax - hmin) * 0.45; i++) hit.addScaledVector(inDir, -40);
    hit.y = gl(hit.x, hit.z) + 1;
    const from = hit.clone().addScaledVector(inDir, -760).addScaledVector(UP, 300);
    const dIn = _a.subVectors(hit, from).normalize().clone();
    P.pos.copy(from);
    A = fly(dIn, 520, 0);
    c = hit.clone().addScaledVector(sideI, 150).addScaledVector(inDir, -70);
    c.y = Math.max(c.y, gl(c.x, c.z) + 4);
    cut(c, from.clone(), 38);
    follow(5, 40, 3, 0.35);
    S.hand = 0.7;
    const tq = new THREE.Quaternion(), roll = new THREE.Quaternion();
    let ph = 0, v = 0, spin = 0;
    const prev = V(0, 0, 0);
    this.fn = (dt) => {
      if (ph === 0 && P.pos.distanceTo(hit) < 520 * dt * 1.5 + 2) {
        // Касание: воронка, гул, пыль; дальше — плуг сквозь склон, кувырком
        ph = 1; v = 300;
        P.pos.copy(hit);
        PM.crater(hit, 55, 32);
        puff(hit, 60, 40, 3, mars.dust);
        sfx.sonic(0.8);
        this.rumble(1, 3);
        tq.copy(this.hm.q);
        this.hm = { mode: 'hover', at: P.pos.clone(), q: tq };
      } else if (ph === 1) {
        prev.copy(P.pos);
        v *= Math.exp(-2.3 * dt);
        this.hm.at.addScaledVector(inDir, v * dt);
        this.hm.at.y = Math.max(hit.y - 0.6, gl(this.hm.at.x, this.hm.at.z) + 0.4);
        PM.ram(prev, this.hm.at, v * 3);
        spin += v * dt / 1.3;
        tq.copy(qLie(inDir, V(0, -1, 0))).multiply(roll.setFromAxisAngle(V(1, 0, 0), spin));
        if (Math.random() < v / 60) puff(this.hm.at, 3, 10, 2, mars.dust);
        if (v < 6) ph = 2;
      }
    };
    await this.whenTrue(S, () => ph > 0, 3 * k);
    // Пропуск: касания не было — он уже в борозде
    if (ph === 0) { ph = 2; this.hm = { mode: 'hover', at: hit.clone(), q: qLie(inDir, V(0, -1, 0)) }; }
    await w(2.0);
    this.fn = null;
    // Тишина: пыль оседает, он лежит на спине в борозде
    C.score.duck(0.25, 2.6 * k);
    const lie = this.hm.at.clone();
    lie.y = gl(lie.x, lie.z) - 0.8;
    const qBack = qLie(inDir, UP);
    this.hm = { mode: 'hover', at: lie.clone(), q: qBack.clone() };
    this.cam = null;
    c = lie.clone().addScaledVector(sideI, 3.2).addScaledVector(inDir, 2.6);
    c.y = gl(c.x, c.z) + 1.0;
    cut(c, lie.clone().add(V(0, 1.0, 0)), 34);
    this.focus(S, lie.clone().add(V(0, 1, 0)), 0.003);
    S.hand = 0.3;
    await w(2.4);
    // Встаёт из пыли, смотрит на свои руки
    const stand = lie.clone(), face = qYaw(Math.atan2(-inDir.x, -inDir.z));
    stand.y = gl(stand.x, stand.z);
    let rt = 0;
    this.fn = (dt) => {
      rt = Math.min(1, rt + dt / 1.4);
      const e = sstep(0, 1, rt);
      this.hm.q.slerpQuaternions(qBack, face, e);
      this.hm.at.lerpVectors(lie, stand, e);
    };
    await w(1.6);
    this.fn = null;
    this.hm = { mode: 'ground', ground: gl, face: stand.clone().addScaledVector(inDir, -10) };
    this.heroPose('hands', 1, 2);
    let hh = this.heroHead(_a).clone();
    cut(hh.clone().addScaledVector(inDir, -1.6).addScaledVector(sideI, 0.55).add(V(0, -0.05, 0)), hh.clone().add(V(0, -0.4, 0)), 34);
    this.focus(S, hh, 0.003);
    await w(2.4);
    // ...и смеётся
    this.heroPose('hands', 0, 2.5);
    this.heroPose('laugh', 1, 3);
    hh = this.heroHead(_a).clone();
    cut(hh.clone().addScaledVector(inDir, -1.4).addScaledVector(sideI, -0.45).add(V(0, -0.15, 0)), hh, 28);
    this.focus(S, hh, 0.003);
    await w(2.6);
    this.heroPose('laugh', 0, 3);
    this.gears = 2;

    // --- Второй старт — чистый: снизу, кольцо пыли и света, новая ступень
    this.heroPose('crouch', 1, 6);
    this.unfocus(S);
    c = stand.clone().addScaledVector(inDir, -6).addScaledVector(sideI, 2.5);
    c.y = gl(c.x, c.z) + 0.4;
    cut(c, stand.clone().add(V(0, 6, 0)), 44);
    await w(0.7);
    this.heroPose('crouch', 0, 14);
    puff(stand, 50, 30, 2, mars.dust);
    gearFX();
    this.hm = { mode: 'fly', vel: V(0, 60, 0), acc: V(0, 950, 0), q: qLie(UP, inDir.clone().negate()) };
    follow(2.5, 44, 3, 0.2);
    S.ramp(0.4, 0.5, 6, 1.0);
    await w(2.4);
    this.fn2 = null;
    this.lightRing.visible = false;
    this.glow(0.6);

    // --- Прочь от Марса — к Юпитеру: огромный диск впереди
    PM.leave();
    const nM = dMa.clone().negate();
    const p2 = mars.c.clone().addScaledVector(nM, mars.r + 2500);
    const dJ = _a.subVectors(jup.c, p2).normalize().clone();
    P.pos.copy(p2);
    A = fly(dJ, 1500, 1200);
    ride(44, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(dJ, -(7 + t * t * 2.5)).addScaledVector(A.up, 1.6 + t * 0.6).addScaledVector(A.side, 1.8); look.addScaledVector(dJ, 30); });
    S.hand = 0.3;
    await w(3.0);

    // --- Юпитер: низко над облаками, мимо вихрей
    const sunJ = _a.subVectors(sun.c, jup.c).normalize().clone();
    // Точка над освещённой стороной ближе к «верху» мира: летит в плоскости «вверх — нормаль», и горизонт в кадре ровный
    const nJ = sunJ.clone().multiplyScalar(0.7).add(UP).normalize();
    const sJ = V(0, 0, 0).crossVectors(UP, nJ).normalize(), tJ = V(0, 0, 0).crossVectors(sJ, nJ).normalize();
    P.pos.copy(jup.c).addScaledVector(nJ, jup.r + 150000);
    A = fly(tJ, 24000, 0, nJ);
    ride(42, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(tJ, -7.5 + t * 0.3).addScaledVector(nJ, 1.8).addScaledVector(A.side, 1.6); look.addScaledVector(tJ, 30).addScaledVector(nJ, -24); });
    S.hand = 0.4;
    await w(4.4);
    // В профиль: звезда на груди вспыхивает — ещё ступень, рывок
    ride(34, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(A.side, -0.9).addScaledVector(nJ, 1.1).addScaledVector(tJ, 0.5); });
    S.focus.on = true;
    S.focus.dist = 1.5;
    S.focus.aperture = 0.004;
    await w(1.0);
    gearFX();
    this.gears = 3;
    this.unfocus(S);
    let vk = 0;
    // Рывок втрое (сильнее — радиальное размытие скорости съедает его фигуру)
    this.fn = (dt) => { vk = Math.min(1, vk + dt / 0.6); this.hm.vel.copy(tJ).multiplyScalar(24000 * (1 + 2 * vk * vk)); };
    ride(40, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(A.side, -0.9).addScaledVector(nJ, 1.6).addScaledVector(tJ, -(3.5 + 7 * sstep(0, 1, vk))); look.addScaledVector(tJ, 12).addScaledVector(nJ, -6); });
    S.ramp(0.35, 0.6, 6, 1.2);
    await w(1.8);
    this.fn = this.fn2 = null;
    this.lightRing.visible = false;
    this.glow(0.6);
    // Общий план: крошечная фигура над краем Юпитера (рамка во весь экран)
    P.pos.copy(jup.c).addScaledVector(nJ, jup.r + 120000);
    A = fly(tJ, 40000, 0, nJ);
    S.frame(0, 0.1);
    cut(P.pos.clone().addScaledVector(tJ, 300000).addScaledVector(nJ, 260000).addScaledVector(A.side, -120000), P.pos.clone().addScaledVector(nJ, -60000), 36);
    this.cam = () => { S.shot.look.lerp(_c.copy(P.pos).addScaledVector(nJ, -60000), 0.05); };
    this.glintHero = 2.5;
    S.hand = 0.2;
    await w(4.0);
    this.glintHero = false;
    S.frame(1, 0.1);

    // --- Сатурн: сквозь кольца — лёд искрится вокруг
    const ax = sat.axis.clone();
    const sunS = _a.subVectors(sun.c, sat.c).normalize();
    const u = sunS.clone().addScaledVector(ax, -sunS.dot(ax)).normalize(), tS = V(0, 0, 0).crossVectors(ax, u).normalize();
    const R = sat.c.clone().addScaledVector(u, sat.r * 1.75);
    const dS = tS.clone().multiplyScalar(3).addScaledVector(ax, -0.9).normalize();
    // Лёд — трубой вдоль его пути через кольцо (в осях группы у точки пересечения: так точнее)
    this.ringG.position.copy(R);
    const RI = this.ringIce;
    for (let i = 0; i < RI.n; i++) {
      const s = (Math.random() - 0.5) * 3200, a = Math.random() * 6.283, r = 3 + Math.random() * 30;
      _d.copy(dS).multiplyScalar(s).addScaledVector(tS.clone().cross(dS).normalize(), Math.cos(a) * r).addScaledVector(_b.crossVectors(dS, tS.clone().cross(dS)).normalize(), Math.sin(a) * r);
      RI.pos[i * 3] = _d.x; RI.pos[i * 3 + 1] = _d.y; RI.pos[i * 3 + 2] = _d.z;
      RI.vel[i * 3] = (Math.random() - 0.5) * 0.4; RI.vel[i * 3 + 1] = (Math.random() - 0.5) * 0.4; RI.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
      RI.age[i] = 0;
    }
    RI.points.visible = true;
    P.pos.copy(R).addScaledVector(dS, -3600);
    A = fly(dS, 1200, 0, ax);
    ride(40, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(u, 9 + t * 4).addScaledVector(ax, 2.5).addScaledVector(dS, -3); look.lerp(sat.c, 0.0000035); });
    S.hand = 0.3;
    await w(2.6);
    // Сквозь лёд: камера рядом, искры летят мимо
    ride(40, (t, pos, look) => { chest(look); pos.copy(look).addScaledVector(dS, 4.5).addScaledVector(A.side, -1.6).addScaledVector(A.up, 0.6); look.addScaledVector(dS, -10); });
    let iceT = 0;
    this.fn = (dt) => { iceT -= dt; if (iceT <= 0) { iceT = 0.08; this.ice.burst(this.heroChest(_d).clone(), 4, 6); } };
    sfx.shimmer(0.7);
    await w(3.0);
    this.fn = null;
    // Снизу: Сатурн и кольца, он уходит прочь
    cut(R.clone().addScaledVector(ax, -420000).addScaledVector(dS, 200000).addScaledVector(u, 500000), sat.c.clone(), 50);
    this.glintHero = 2.5;
    await w(3.0);
    this.glintHero = false;
    RI.age.fill(1e9);
    RI.points.visible = false;

    // --- К Солнцу: разворачивается в золотом свете, раскинув руки
    S.setGrade('c3sun', 2);
    const nS = _a.subVectors(V(0, 0, 0), sun.c).normalize().clone(), f = nS.clone().negate();
    const spot = sun.c.clone().addScaledVector(nS, sun.r * 5);
    P.pos.copy(spot).addScaledVector(nS, 1800);
    A = fly(f, 900, 0);
    const upB = A.up.clone(), sideB = V(0, 0, 0).crossVectors(f, upB).normalize();
    const qFace = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(upB, f), upB, f));
    const q0 = this.hm.q.clone();
    cut(P.pos.clone().addScaledVector(f, -9).addScaledVector(upB, -1.5).addScaledVector(sideB, 2), P.pos.clone().addScaledVector(f, 200), 46);
    this.cam = () => { chest(S.shot.pos).addScaledVector(f, -9).addScaledVector(upB, -1.5).addScaledVector(sideB, 2); chest(S.shot.look).addScaledVector(f, 200); };
    S.hand = 0.3;
    await w(1.6);
    let tt = 0;
    this.fn = (dt) => { tt = Math.min(1, tt + dt / 1.8); const e = sstep(0, 1, tt); this.hm.vel.copy(f).multiplyScalar(900 * (1 - e)); this.hm.q.slerpQuaternions(q0, qFace, e); };
    this.heroPose('spread', 1, 0.9);
    this.glow(1.2);
    sfx.shimmer(0.6);
    await w(2.0);
    this.fn = null;
    this.hm = { mode: 'hover', at: P.pos.clone(), q: qFace.clone() };
    S.line('ИЛИРА (за кадром)', '…будь тем, кого не стыдно найти.', 4 * k);
    await w(2.4);
    // Лицо в золоте
    const hS = this.heroHead(_a).clone();
    cut(hS.clone().addScaledVector(f, 1.2).addScaledVector(sideB, 0.35).addScaledVector(upB, -0.12), hS, 30);
    this.focus(S, hS, 0.003);
    await w(2.6);
    S.line('ИЛИРА (за кадром)', 'Сила — это долг.', 3.2 * k);
    // Силуэт против звезды
    this.unfocus(S);
    S.frame(0, 0.1);
    cut(P.pos.clone().addScaledVector(f, -70).addScaledVector(sideB, 18).addScaledVector(upB, -6), P.pos.clone().add(V(0, 0, 0)), 9);
    S.hand = 0.15;
    await w(4.0);
    this.heroPose('spread', 0, 1.5);
    S.frame(1, 0.1);

    // --- Домой: садится на Луну у своей воронки, Земля над горизонтом. Музыка затихает
    S.setGrade('c3moon', 1.5);
    enter(moon, V(0.2, 1, 0.1).normalize());
    O = PM.O;
    gl = (x, z) => O.y + PM.heightLocal(x - O.x, z - O.z);
    const home = this.moonAt.clone();
    home.y = gl(home.x, home.z);
    const earthP = W.space.earth.position.clone();
    this.moonEarth = { earthP };
    const toE = flat(_a.subVectors(earthP, home)).clone(), sideE = V(0, 0, 0).crossVectors(UP, toE);
    const toE3 = _b.subVectors(earthP, home).normalize().clone();
    P.pos.copy(home).addScaledVector(toE3, 170);
    this.hm = { mode: 'fly', vel: V(0, 0, 0), q: qYaw(Math.atan2(-toE.x, -toE.z)) };
    this.fn = (dt) => {
      const H = this.hm, d = P.pos.distanceTo(home);
      if (H.mode !== 'fly') return;
      H.vel.copy(toE3).multiplyScalar(-Math.max(1.2, Math.min(45, d * 0.9)));
      if (d < 0.1) { this.hm = { mode: 'ground', ground: gl, face: home.clone().addScaledVector(toE, -10) }; puff(home, 24, 5, 0.8, moon.dust); this.fn = null; }
    };
    c = home.clone().addScaledVector(toE, -14).addScaledVector(sideE, 3);
    c.y = gl(c.x, c.z) + 1.0;
    cut(c, earthP, 22);
    S.hand = 0.2;
    await w(4.6);
    this.cam = null;
    this.fn = null;
    if (this.hm.mode !== 'ground') this.hm = { mode: 'ground', ground: gl, face: home.clone().addScaledVector(toE, 10) };
    this.hm.face = home.clone().addScaledVector(toE, 10);
    this.noLines = this.flightCalm = false;
    C.score.stop(4.5 * k);
    const wideP = home.clone().addScaledVector(toE, -36).addScaledVector(sideE, 12);
    wideP.y = gl(wideP.x, wideP.z) + 1.5;
    S.frame(0, 0.1);
    cut(wideP, wideP.clone().addScaledVector(toE, 100 * Math.cos(0.19)).addScaledVector(UP, 100 * Math.sin(0.19)), 46);
    await w(4.6);
    S.frame(1, 0.1);
  },

  // ================================================================ 18. Искра (после «Полёта», на Луне)
  async partSpark(S) {
    const C = this.C, P = this.P, sfx = this.sfx, W = C.world, PM = W.planetMap, M = this.moonBody;
    // Пропуск «Полёта» мог оставить что угодно: собираем положение заново
    this.fn = this.fn2 = this.cam = null;
    this.lightRing.visible = false;
    this.noLines = this.flightCalm = this.glintHero = false;
    this.dust.clear();
    this.gears = 3;
    this.heroClear(99);
    if (this.capeWas != null) { P.noCape = this.capeWas; this.capeWas = null; }
    if (this.ringIce) { this.ringIce.age.fill(1e9); this.ringIce.points.visible = false; }
    if (C.score.cur?.name === 'c3-song' || C.score.cur?.name === 'c3-orbit') C.score.stop(1.5);
    if (!(PM.active && PM.body?.id === 'moon')) { PM.leave(); const t = W.toast; W.toast = null; PM.enter(P, M, V(0.2, 1, 0.1).normalize(), 0); W.toast = t; }
    const O = PM.O;
    const ground = (x, z) => O.y + PM.heightLocal(x - O.x, z - O.z);
    const at = (this.moonAt || P.pos).clone();
    at.y = ground(at.x, at.z);
    P.pos.copy(at);
    const earthP = W.space.earth.position.clone();
    this.moonEarth = { earthP };
    const toEh = flat(_a.subVectors(earthP, at)).clone(), side = V(0, 0, 0).crossVectors(UP, toEh);
    this.hm = { mode: 'ground', ground, face: at.clone().addScaledVector(toEh, 10) };
    S.setGrade('c3moon', 0);
    S.frame(1, 0.1);
    // Звезда пульсирует, на Земле в море ей отвечает золотая точка
    this.glow(1);
    sfx.shimmer(0.7);
    const ch = this.heroChest(_c).clone();
    S.cut(ch.clone().addScaledVector(toEh, 0.9).addScaledVector(side, 0.25), ch, 30);
    this.focus(S, ch, 0.004);
    C.score.play('c3-moon', { fade: 2, offset: 20 });
    await S.wait(2.2);
    this.seaGlow.k = 1;
    // Длинный объектив на Землю: точка в море западнее острова
    S.cut(at.clone().add(V(0, 1.7, 0)).addScaledVector(side, 0.4), this.seaGlow.at, 2.6);
    this.unfocus(S);
    for (let i = 0; i < 3; i++) { this.seaGlow.beat = 1; this.glowBeat = 1; sfx.pulse(0.5); await S.wait(1.3); }
    // Он поднимает глаза
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toEh, 1.1).addScaledVector(side, -0.4), hh, 28);
    this.focus(S, hh, 0.003);
    await S.wait(2.6);
    this.unfocus(S);
    P.capeWind = null;
  },

  // ================================================================ VI. Обратно к искре — у игрока
  startReturn() {
    const C = this.C, P = this.P;
    this.phase = 'return';
    this.fn = this.fn2 = this.cam = null;
    this.hm = null;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    this.heroClear(99);
    this.glow(0.5);
    this.seaGlow.k = 1;
    C.camRig.shot = null;
    document.getElementById('story-fade').classList.remove('on');
    this.retK = { t: 0 };
  },

  returnTick(dt, realDt, input) {
    const C = this.C, P = this.P, E = this.E;
    this.retK.t += realDt;
    const onEarth = !C.world.planetMap.active;
    if (onEarth) this.moonEarth = null;
    if (onEarth && hdist(P.pos, E.ringC) < DEEP_R && P.pos.y < DEEP_Y && !C.scene.on) this.deepPlay();
  },

  async deepPlay() {
    const C = this.C, S = C.scene, gen = this.gen;
    this.phase = 'deep';
    this.P.driven = this.drive;
    const ok = await S.play(async (S) => {
      await this.partDeep(S);
      await this.partRift(S);
    }, { hold: false });
    if (this.gen !== gen) return;
    this.finish(ok);
  },

  // Середина обломка кольца в мире (как в OldGate.stepBroken)
  segMid(s, out) {
    const ring = this.ring;
    return out.set(Math.cos(s.half) * ring.r, Math.sin(s.half) * ring.r, 0).applyEuler(s.pivot.rotation).add(s.pivot.position)
      .applyQuaternion(ring.group.quaternion).add(ring.group.position);
  },

  async partDeep(S) {
    const C = this.C, P = this.P, E = this.E, sfx = this.sfx, ring = this.ring, bed = this.bed;
    this.setTime(21.2, 0);
    S.setGrade('c3night', 0);
    ring.show(true);
    ring.settle();
    // Обломок, к которому он пойдёт: целиком под водой и не зарыт в рельеф (у берега дно выше, нижняя
    // половина кольца стоит в грунте) — из таких тот, под которым больше всего воды
    const tube = ring.r * 0.075;
    let seg = null, best = -1e9;
    for (const s of ring.segs) {
      this.segMid(s, _a);
      const clear = _a.y - tube - groundHeight(_a.x, _a.z) - (_a.y + tube > SEA - 6 ? 1e3 : 0);
      if (clear > best) { best = clear; seg = _a.clone(); }
    }
    // Нырок: сверху вниз в воду над обломком
    // Входит в воду в 45 м от камеры (под водой всё равно склейка к обломку): ночью дальше его не видно.
    // Невысоко, с 28 м: виден почти весь путь, и вода остаётся в кадре
    const dip = seg.clone().addScaledVector(E.along, 55).setY(SEA);
    const over = dip.clone().addScaledVector(E.sea, -14).setY(28);
    P.pos.copy(over);
    const dive = _a.subVectors(dip, over).normalize().clone();
    this.hm = { mode: 'fly', vel: dive.clone().multiplyScalar(40), q: null };
    // Низко над водой, в стороне, камера стоит: горизонт ниже середины, гладь внизу; он входит в кадр сверху
    // (в рамке 2,39 верх и низ срезаны — взгляд вверх за ним уносил воду из кадра)
    S.cut(seg.clone().addScaledVector(E.along, 100).addScaledVector(E.sea, -12).setY(SEA + 2), dip.clone().setY(SEA + 6), 40);
    await this.whenTrue(S, () => P.pos.y < SEA + 1, 4);
    sfx.bigSplash?.(0.6, P.pos);
    this.spray.emit(P.pos.clone().setY(SEA + 0.5), V(0, 7, 0), 2.2, 3, 16, 0.8);
    await S.wait(0.8);
    // --- 20. Под водой: фигура уходит вниз, над ним — серебро поверхности
    this.under = true;
    // Обломки отвечают золотом звезды, а не холодным светом Врат
    ring.mat.emissive.setRGB(1.0, 0.55, 0.16);
    ring.light.color.setRGB(1.0, 0.62, 0.25);
    ring.glow.material.color.setRGB(1.0, 0.6, 0.22);
    this.underFog = 0.014;
    ring.wake = ring.wakeTo = 0;
    bed.group.visible = true;
    bed.lineU.uK.value = 0;
    this.seaGlow.k = 0;
    S.setGrade('c3deep', 0);
    const under = this.underLoop();
    this.loops.push(under);
    under.place(0.5);
    C.indoor = true;
    C.score.play('c3-deep', { fade: 2 });
    this.deepSeg = seg;
    const goal = seg.clone().add(V(0, tube + 5, 0));
    P.pos.copy(seg.clone().setY(SEA - 3));
    const sinkV = _b.subVectors(goal, P.pos).divideScalar(8).clone();
    const yaw = Math.atan2(-E.sea.x, -E.sea.z);
    const qDown = qYaw(yaw).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.7));
    this.hm = { mode: 'fly', vel: sinkV, q: qDown };
    this.heroPose('tread', 0.6, 2);
    P.capeWind = V(0, 2, 0);
    // Сбоку и чуть сверху: он уходит вниз, под ним темнеет толща (вверх не смотрим — снизу поверхности нет)
    const side = _c.crossVectors(UP, E.sea).normalize().clone();
    this.fn2 = () => {
      S.shot.pos.copy(P.pos).addScaledVector(side, 7).add(_d.set(0, 2.5, 0));
      S.shot.look.copy(P.pos).add(_d.set(0, -1.2, 0));
      if (Math.random() < 0.05) this.bubbles(0.5);
    };
    S.cut(P.pos.clone().addScaledVector(side, 7).add(V(0, 2.5, 0)), P.pos.clone().add(V(0, -1.2, 0)), 44);
    S.hand = 0.5;
    await S.wait(4.0);
    // Дальше та же проводка до самого камня: у дна всё сливается в черноту, отдельный план камня не читался.
    // Камень раскрывают следующие планы — когда звезда разбудит его золото
    ring.wakeTo = 0.3;
    await this.whenTrue(S, () => P.pos.distanceTo(goal) < 2, 5);
    this.fn2 = null;
    this.hm = { mode: 'hover', at: goal.clone(), q: qDown };
    // Звезда вспыхивает — обломок отвечает
    this.glow(1.4);
    sfx.shimmer(1);
    const ch = this.heroChest(_c).clone();
    S.cut(ch.clone().addScaledVector(E.sea, -1.3).addScaledVector(side, 0.4).add(V(0, -0.5, 0)), ch, 30);
    this.focus(S, ch, 0.004);
    await S.wait(1.6);
    this.unfocus(S);
    ring.wakeTo = 1;
    ring.flare = 1;
    this.hum(1);
    const t0 = S.t;
    this.fn = () => { bed.lineU.uK.value = Math.min(1, (S.t - t0) / 7); };
    // Крупно: камень загорается под ним, по илу бежит золото
    // Снаружи кольца, по радиусу: камень рядом, золото бежит по илу вдоль окружности
    const rd = flat(_a.subVectors(seg, E.ringC)).clone(), tg = _b.crossVectors(UP, rd).normalize().clone();
    const runTo = seg.clone().addScaledVector(tg, 70).addScaledVector(rd, -8).setY(bed.floorY + 3);
    const near = seg.clone().addScaledVector(rd, tube + 22).addScaledVector(tg, -26).setY(bed.floorY + 14);
    S.cut(near, runTo, 44);
    S.move({ pos: near.clone().addScaledVector(rd, -6).add(V(0, 4, 0)), look: runTo, fov: 50 }, 3.4);
    await S.wait(3.2);
    // --- 21. Общим планом сверху, ночью: кольцо в 560 м проступает сквозь воду
    this.under = false;
    C.indoor = false;
    S.setGrade('c3night', 0);
    const lm = bed.lineMesh;
    lm.material.depthTest = false;
    lm.renderOrder = 9;
    S.cut(E.ringC.clone().addScaledVector(E.sea, -520).addScaledVector(E.along, 160).setY(360), E.ringC.clone().setY(SEA), 50);
    S.move({ pos: E.ringC.clone().addScaledVector(E.sea, -420).addScaledVector(E.along, 120).setY(620), look: E.ringC.clone().setY(SEA), fov: 56 }, 7);
    S.hand = 0.2;
    await S.wait(5.5);
    lm.material.depthTest = true;
    lm.renderOrder = 0;
    this.under = true;
    C.indoor = true;
    S.setGrade('c3deep', 0);
    S.hand = 0.5;
    // Он касается камня — вспышка: ладонь на стекле
    this.hm = { mode: 'hover', at: goal.clone().add(V(0, -2.5, 0)), q: qDown };
    this.heroPose('touch', 1, 2);
    // Голова там, куда он опустится (hover тянет его вниз не сразу)
    const hh = this.heroHead(_a).add(V(0, -2.5, 0)).clone();
    S.cut(hh.clone().addScaledVector(side, 1.3).add(V(0, 0.2, 0)).addScaledVector(E.sea, 0.5), hh, 30);
    this.focus(S, hh, 0.003);
    await S.wait(1.6);
    C.setStage(this.mem);
    this.mem.on = true;
    const il = this.ilira;
    il.show(true);
    il.clearPoses(99);
    il.put(V(0.25, 0, 1.0), V(0, 0.4, 0));
    il.pose('reach', 0.55, 99);
    il.pose('palm', 1, 99);
    S.setGrade('c3memory', 0);
    S.cut(V(-0.05, 0.42, 0.05), V(0.2, 1.3, 0.6), 46);
    this.unfocus(S);
    await S.wait(0.6);
    C.setStage(null);
    this.mem.on = false;
    il.show(false);
    S.setGrade('c3deep', 0);
    this.heroPose('touch', 0, 2);
    S.cut(hh.clone().addScaledVector(side, 1.3).add(V(0, 0.2, 0)).addScaledVector(E.sea, 0.5), hh, 30);
    await S.wait(1.8);
    this.fn = null;
  },

  // ================================================================ VII. Гора: перекрёстный монтаж и раскол
  async partRift(S) {
    const C = this.C, P = this.P, E = this.E, sfx = this.sfx, rift = this.rift, ring = this.ring, bed = this.bed, sam = this.folk.sam;
    C.score.play('c3-rift', { fade: 1 });
    const mtCam = rift.top.clone().addScaledVector(flat(_a.subVectors(E.ringC, rift.top)), 9000).setY(rift.top.y - 1500);
    // Под водой — у его камня: он внизу, обломок пульсирует, золото уходит по дну
    const seg = this.deepSeg || E.ringC, tube = ring.r * 0.075;
    const rd = flat(_a.subVectors(seg, E.ringC)).clone(), tg = _b.crossVectors(UP, rd).normalize().clone();
    const deepCam = seg.clone().addScaledVector(rd, tube + 18).addScaledVector(tg, -20).setY(bed.floorY + 16);
    const deepLook = seg.clone().addScaledVector(tg, 60).addScaledVector(rd, -6).setY(bed.floorY + 4);
    const samP = E.at(12.5, -27);
    this.tower.group.visible = true;
    this.lantern.visible = true;
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = landY;
    sam.put(samP, E.mt);
    sam.look = E.mt.clone();
    this.mglow.ember = 0.3;
    const cuts = [
      ['deep', 1.6], ['mt', 1.4], ['sam', 1.3], ['deep', 1.0], ['mt', 0.9], ['radio', 1.2], ['deep', 0.6], ['mt', 0.55], ['deep', 0.4], ['mt', 0.35],
    ];
    let beat = 0;
    for (const [k, t] of cuts) {
      if (k === 'deep') {
        this.under = true;
        C.indoor = true;
        S.setGrade('c3deep', 0);
        S.cut(deepCam, deepLook, 46);
        ring.flare = 1;
      } else if (k === 'mt') {
        this.under = false;
        C.indoor = false;
        S.setGrade('c3night', 0);
        S.cut(mtCam, E.mt, 9);
        this.mglow.pulse();
        sfx.mtTone(0.4 + beat * 0.06);
      } else if (k === 'sam') {
        this.under = false;
        C.indoor = false;
        S.setGrade('c3night', 0);
        S.cut(samP.clone().addScaledVector(flat(_a.subVectors(E.mt, samP)), 2.0).add(V(0.6, 1.5, 0)), samP.clone().add(V(0, 1.6, 0)), 30);
      } else {
        S.line('МИРА · ГОРОД FM', '…и снова сообщения из горных посёлков: дрожат стёкла, собаки воют с вечера…', 2.4);
      }
      beat++;
      this.glowBeat = 1;
      await S.wait(t);
    }
    // --- 22. Раскол (IMAX, замедление)
    this.under = false;
    C.indoor = false;
    S.hideSub();
    S.setGrade('c3night', 0);
    S.frame(0, 0.2);
    const wideR = E.towerP.clone().addScaledVector(E.sea, 300).setY(SEA + 40);
    S.cut(wideR, rift.top.clone().add(V(0, -1200, 0)), 14);
    S.ramp(0.4, 4, 3, 1);
    C.score.duck(0.3, 4);
    this.rumble(1.2, 6);
    sfx.gateHit?.(0.6);
    const t0 = S.t;
    this.fn = () => {
      const k = Math.min(1, (S.t - t0) / 5);
      rift.k = THREE.MathUtils.smoothstep(k, 0, 1);
      rift.glow = k;
      this.riftLight.position.copy(rift.at(0.3));
      this.riftLight.intensity = 2e5 * k;
    };
    S.line('МИРА · ГОРОД FM', '…сейсмологи говорят, ничего опас— (треск, эфир обрывается)', 2.2);
    sfx.radio(1);
    await S.wait(5.0);
    S.frame(1, 2);
    // --- 23. Тишина: он выныривает, на северо-западе красный шрам
    // По грудь в воде; плащ на воде лёг бы плоской доской — пока он в воде, плаща нет
    const surf = (this.deepSeg || E.ringC).clone().setY(SEA - 1.0);
    this.capeWas ??= P.noCape;
    P.noCape = true;
    this.ring.show(false);
    this.bed.group.visible = false;
    P.pos.copy(surf);
    this.hm = { mode: 'hover', at: surf.clone(), face: rift.top.clone() };
    this.heroClear(99);
    this.heroPose('tread', 1, 99);
    const toR = flat(_a.subVectors(rift.top, surf)).clone();
    const behind = surf.clone().addScaledVector(toR, -3.2).add(V(0.8, 0.9, 0));
    S.cut(behind, rift.top.clone().add(V(0, -2000, 0)), 26);
    S.hand = 0.35;
    this.spray.emit(surf.clone(), V(0, 3, 0), 1.4, 1, 6, 0.7);
    await S.wait(4.5);
    const hh = this.heroHead(_b).clone();
    S.cut(hh.clone().addScaledVector(toR, 1.3).addScaledVector(_c.crossVectors(UP, toR), 0.4), hh, 28);
    this.focus(S, hh, 0.003);
    await S.wait(3.5);
    this.unfocus(S);
    await S.fade(true, 2.5);
  },

  // ---------------------------------------------------------------- кадр за кадром
  update(C, dt, realDt, input) {
    const S = C.scene, P = this.P;
    if (!this.E || !P) return;
    if (S.on) { this.fn?.(dt, realDt); this.fn2?.(dt, realDt); }
    if (this.phase === 'climb' && !S.on) this.climbTick(dt, realDt);
    else if (this.phase === 'orbit' && !S.on) this.orbitTick(dt, realDt);
    else if (this.phase === 'moon' && !S.on) this.moonTick(dt, realDt, input);
    else if (this.phase === 'return' && !S.on) this.returnTick(dt, realDt, input);
    this.capTick(dt);
    this.plasma.update(dt);
    this.ring.update(dt, C.env.sunDir);
    this.mglow.update(dt);
    this.rift.update(dt);
    // Звезда на груди: мягкий вдох и выдох, удары — в такт искре
    this.glowBeat = Math.max(0, (this.glowBeat || 0) - realDt * 2);
    if (this.glowT != null) {
      this.glowT += realDt;
      const k = Math.min(1, this.glowT / 1.2) * (this.glowK ?? 1) * (0.7 + 0.3 * Math.sin(this.glowT * 2.2) + this.glowBeat * 0.6);
      this.heroChest(this.chestGlow.position);
      // Спрайт рисуется поверх всего — со спины его не видно
      const front = _a.set(0, 0, 1).applyQuaternion(P.root.quaternion).dot(_b.subVectors(C.camera.position, this.chestGlow.position)) > 0;
      this.chestGlow.visible = k > 0.01 && !this.mem.on && front && !S.shot.eyes;
      this.chestGlow.material.opacity = Math.min(1, 0.75 * k);
      this.chestGlow.scale.setScalar(0.25 + 0.2 * k);
    }
    if (this.folk) for (const k in this.folk) this.folk[k].update(dt);
    this.spray.update(dt);
    this.smoke.update(dt);
    this.ice.update(dt);
    this.ringIce.update(dt);
    this.dust.update(dt);
    const hp = this.hp;
    if (hp) {
      hp.t += dt;
      for (const n in hp.to) hp.w[n] = hp.w[n] + (hp.to[n] - (hp.w[n] || 0)) * (1 - Math.exp(-(hp.rates[n] || 3) * realDt)) || 0;
      if (P.model.overlay !== this.overlay && !C.unease?.hand) P.model.overlay = this.overlay;
    }
    if (S.on) this.cam?.(dt, realDt);
    // «Полёт»: без сверхзвукового конуса и гиперпозы; издали герой — светлая точка
    if (this.flightCalm) P.calm = true;
    this.heroGlint.visible = !!this.glintHero;
    if (this.glintHero) {
      this.fresh(this.heroChest(this.heroGlint.position));
      const d = this.heroGlint.position.distanceTo(C.camera.position);
      this.heroGlint.visible = d > 60;
      this.heroGlint.scale.setScalar(d * 0.008 * (+this.glintHero || 1));
      this.heroGlint.material.opacity = 0.85;
    }
  },

  // Перед кадром (после окружения): туман под водой, Земля в небе Луны, искра
  render(C, dt) {
    const W = C.world, scn = C.root;
    // Пока он держит капсулу, его скорость — скорость капсулы: линии скорости героя в кадре не нужны
    if ((this.hm?.mode === 'attach' || this.noLines) && W.effects) W.effects.lines.visible = false;
    if (this.cabinDark) { C.env.sun.intensity *= 0.06; C.env.hemi.intensity *= 0.12; }
    if (this.under && scn.fog) {
      scn.fog.color.setRGB(0.012, 0.05, 0.06);
      scn.fog.density = this.underFog ?? 0.022;
    }
    // Туман на оболочке в 300 м — уже сплошной: она того же цвета, что толща воды
    this.veil.visible = !!(this.under && scn.fog);
    if (this.veil.visible) this.veil.position.copy(C.camera.position);
    const E = this.moonEarth;
    const sp = W.space;
    if (E && W.planetMap.active) {
      // Земля поворачивается к нам нашим краем: залив у острова — к Луне
      const toCam = _a.subVectors(C.camera.position, sp.earth.position).normalize();
      _q.setFromUnitVectors(UP, toCam.lerp(UP, 0.35).normalize());
      for (const m of [sp.earth, sp.clouds, sp.atmo]) m.quaternion.copy(_q);
      // Точка искры на повёрнутом шаре: кольцо в осях Земли
      _b.copy(SPARK_N).multiplyScalar(160000 * 1.004).applyQuaternion(_q);
      this.seaGlow.at.copy(sp.earth.position).add(_b);
      // Свет: Земля освещена в своих осях (нормаль объекта · солнце) — ставим своё «солнце», чтобы наш берег
      // был у самого терминатора: вечер, полдиска в свете, искра — на краю ночи
      if (!this.sunWas) this.sunWas = [sp.earth, sp.clouds, sp.atmo].map((m) => m.material.uniforms?.uSun?.value);
      this.moonSun ||= V(0.94, 0.3, 0).normalize();
      for (const m of [sp.earth, sp.clouds, sp.atmo]) if (m.material.uniforms?.uSun) m.material.uniforms.uSun.value = this.moonSun;
    } else {
      this.restoreSun();
      if (sp.earth.quaternion.w !== 1) for (const m of [sp.earth, sp.clouds, sp.atmo]) m.quaternion.identity();
      this.seaGlow.at.copy(this.seaGlow.p);
    }
    this.seaGlow.update(dt, C.camera);
    if (this.bed.group.visible) this.bed.update(dt, C.camera);
    if (this.mem.on) this.mem.update(dt);
  },

  restoreSun() {
    if (!this.sunWas) return;
    const sp = this.C.world.space;
    [sp.earth, sp.clouds, sp.atmo].forEach((m, i) => { if (this.sunWas[i] && m.material.uniforms?.uSun) m.material.uniforms.uSun.value = this.sunWas[i]; });
    this.sunWas = null;
  },

  // Глава пройдена (или пропущена): ночь у острова — дальше свободный полёт
  finish(played) {
    const C = this.C;
    if (!C || C.chapter?.run !== this) return;
    this.cleanup(true);
    C.flag('split', true);
    C.score.stop(played ? 3 : 0.5);
    C.complete();
  },

  cleanup(done = false) {
    const C = this.C, P = this.P, W = C.world;
    this.phase = 'done';
    this.fn = this.fn2 = this.cam = null;
    this.cabinDark = false;
    if (this.folk) this.dimEnv([...Object.values(this.folk), { group: this.cap.cabin }], null);
    if (this.capeWas != null) { P.noCape = this.capeWas; this.capeWas = null; }
    this.hm = null;
    this.glow(null);
    this.under = false;
    if (this.veil) this.veil.visible = false;
    this.moonEarth = null;
    this.restoreSun();
    for (const m of [W.space.earth, W.space.clouds, W.space.atmo]) m?.quaternion.identity();
    this.stopLoops(0.5);
    this.sfx?.stopAll(0.5);
    C.scene.clearRadio();
    C.unease.hold = null;
    C.unease.noHand = false;
    C.unease.faintAt = C.unease.pickFaint();
    this.glintScene = false;
    this.samWatch = false;
    this.flightCalm = this.glintHero = this.noLines = false;
    if (this.heroGlint) this.heroGlint.visible = false;
    this.cap.group.scale.setScalar(1);
    for (const t of this.tail || []) t.visible = false;
    this.ice?.clear();
    this.dust?.clear();
    if (this.ringIce) { this.ringIce.age.fill(1e9); this.ringIce.points.visible = false; }
    if (this.lightRing) this.lightRing.visible = false;
    if (this.folk) { this.releaseExtras(); this.resetAll(); }
    C.setStage(null);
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
    if (P.driven === this.drive) P.driven = null;
    if (done) {
      // Над водой у кольца, ночью: на северо-западе — красный шрам
      if (W.planetMap.active) W.planetMap.leave();
      P.pos.copy(this.E.ringC).setY(SEA + 3);
      const to = _a.subVectors(this.rift.top, P.pos);
      C.camRig.yaw = Math.atan2(-to.x, -to.z);
      C.camRig.pitch = 0.08;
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
