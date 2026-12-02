import * as THREE from 'three';
import { WORLD } from '../config.js';
import { islandHeight, isleShoreAt, isleToWorld, groundHeight, GIANT, BEACH, PIER, pierDeckY } from '../world/layout.js';
import { Personas } from '../xarron/persona.js';
import { glowSprite, Trail, VeirStar } from './props.js';
import { MountainGlow } from './fx.js';
import { GRADES } from './scene.js';
import { Actor, BODIES, loadFolk, applyPoses, makeLantern, makeMannequin } from './actors.js';
import { Liner, Puffs, Tower, makeBoat, makeRescueBoat, Basement, Flock, PhoneCam, VideoScreen, phoneUI, newsUI, tornSheet, LINER_R } from './liner.js';

// Глава 1 «Падение» (docs/story.md, раздел 6). Адриану двадцать, он спасатель на Райском острове вместе с Сэмом.
//  I.   Остров, полдень: вышка спасателей и фонарь из пролога, Сэм с биноклем, лодка, мальчик, кашель двигателя,
//       радио Миры, лайнер в огне над пляжем, «Иди», взлёт из прибоя.
//  II.  Погоня — у игрока: обычный полёт и W+E, без меток; лайнер «держится», пока Адриан не рядом.
//  III. Захват: закрылок мнётся как фольга, ладони под корнем крыла, предел над набережной, пульс в горе,
//       проход над пляжем и разворот в море.
//  IV.  На воде: посадка у пирса, трапы, лодки, девочка на крыле — «Ты кто?» — «Спасатель», телефоны.
//  V.   Эфир: видео с телефона у мальчика, экран на набережной, лайнер у пирса, толчок в горах.
//  VI.  Маяк ночью: галерея, подвал, брезент, ниша — костюм на манекене, звезда теплеет, рука сжимает плащ, отблеск под водой, костюм.
// Адриан — сам герой (модель Filip) в форме спасателя (player.setSkin), позы — тот же слой, что у людей
// сюжета (actors.js applyPoses), через model.overlay. Люди крупно — персоны, толпа — прохожие people.js.

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const SEA = WORLD.waterLevel ?? -1.5;
const CUES = ['c1-isle', 'c1-plane', 'c1-chase', 'c1-hold', 'c1-water', 'c1-news', 'c1-night', 'c1-hope'];
const WORLD_LAMPS = 12;   // столько же гнёзд, сколько в прологе: шейдеры мира не пересобираются
// В главе: обычный полёт и W+E, удары, лазер, дыхание и захват закрыты, в космосе — неуют
const CAPS = { gear: 1, boost: false, interact: false, grab: false, powers: false, uneasy: true };
const PLANE_V = 72;        // м/с: лайнер на одном двигателе
const CATCH = 85;          // м: ближе — начинается захват
const IRIS_BROWN = ['vec3(0.1, 0.05, 0.025)', 'vec3(0.22, 0.12, 0.06)'];
const IRIS_GREY = ['vec3(0.2, 0.26, 0.34)', 'vec3(0.36, 0.42, 0.5)'];

// Люди главы крупным планом (цвета линейные, как в actors.js)
const FOLK = {
  boy: { sex: 'm', height: 1.24, age: 0, skin: [0.44, 0.28, 0.19], hair: [0.05, 0.03, 0.015], style: 'crop', hairFront: 0.74, iris: IRIS_BROWN, lips: 0.4,
    cloth: [0.62, 0.42, 0.04], cloth2: [0.62, 0.42, 0.04], trim: [0.7, 0.7, 0.7], legs: [0.04, 0.09, 0.22], boot: [0.44, 0.28, 0.19], glove: [0.44, 0.28, 0.19] },
  girl: { sex: 'f', height: 1.2, age: 0, skin: [0.5, 0.33, 0.24], hair: [0.12, 0.06, 0.025], style: 'tail', hairFront: 0.68, iris: IRIS_GREY, lips: 0.5,
    cloth: [0.85, 0.42, 0.02], cloth2: [0.85, 0.42, 0.02], trim: [0.75, 0.75, 0.75], legs: [0.06, 0.06, 0.1], boot: [0.6, 0.6, 0.62], glove: [0.5, 0.33, 0.24] },
  m1: { sex: 'm', height: 1.82, age: 0.3, skin: [0.4, 0.25, 0.16], hair: [0.03, 0.02, 0.015], style: 'crop', hairFront: 0.8, iris: IRIS_BROWN,
    cloth: [0.75, 0.75, 0.72], cloth2: [0.75, 0.75, 0.72], trim: [0.6, 0.6, 0.6], legs: [0.3, 0.26, 0.18], boot: [0.4, 0.25, 0.16], glove: [0.4, 0.25, 0.16] },
  m2: { sex: 'm', height: 1.76, age: 0.45, skin: [0.5, 0.32, 0.22], hair: [0.2, 0.15, 0.08], style: 'fringe', hairFront: 0.76, beard: 'stubble', iris: IRIS_GREY,
    cloth: [0.08, 0.2, 0.42], cloth2: [0.08, 0.2, 0.42], trim: [0.7, 0.7, 0.7], legs: [0.06, 0.07, 0.09], boot: [0.5, 0.32, 0.22], glove: [0.5, 0.32, 0.22] },
  m3: { sex: 'm', height: 1.86, age: 0.2, skin: [0.36, 0.22, 0.14], hair: [0.02, 0.015, 0.01], style: 'crop', hairFront: 0.82, iris: IRIS_BROWN,
    cloth: [0.36, 0.22, 0.14], cloth2: [0.36, 0.22, 0.14], trim: [0.36, 0.22, 0.14], legs: [0.5, 0.12, 0.08], boot: [0.36, 0.22, 0.14], glove: [0.36, 0.22, 0.14] },
};

// Цвет кадра главы: жёсткий полдень с бирюзой в тенях, пожар, золото вечера, синяя ночь с тёплой лампой
GRADES.c1day = { shadow: [-0.03, 0.01, 0.05], high: [0.05, 0.03, -0.02], sat: 0.1, contrast: 0.18, grain: 0.025, vig: 0.24, bloom: 0.02 };
GRADES.c1fire = { shadow: [-0.02, 0.0, 0.055], high: [0.06, 0.025, -0.03], sat: -0.02, contrast: 0.2, grain: 0.035, vig: 0.3, bloom: 0.04 };
GRADES.c1dusk = { shadow: [-0.02, 0.0, 0.055], high: [0.1, 0.05, -0.04], sat: 0.02, contrast: 0.07, grain: 0.035, vig: 0.3, bloom: 0.15 };
GRADES.c1night = { shadow: [-0.03, 0.0, 0.08], high: [0.08, 0.045, -0.02], sat: -0.1, contrast: 0.08, grain: 0.04, vig: 0.38, bloom: 0.16 };

// Берег острова под углом phi (как в прологе): точка у воды и нормаль к морю
function shoreAt(phi, out = 0) {
  const s = isleShoreAt(phi, out);
  const [x, z] = isleToWorld(s.u, s.v), [x2, z2] = isleToWorld(s.u + s.nu, s.v + s.nv);
  return { p: V(x, SEA, z), n: V(x2 - x, 0, z2 - z).normalize() };
}
const landY = (x, z) => Math.max(SEA + 0.2, islandHeight(x, z) ?? SEA);
const groundY = (x, z) => Math.max(SEA, groundHeight(x, z));
const flat = (v) => _d.copy(v).setY(0).normalize();

export default {
  caps() { return CAPS; },

  async start(C) {
    const S = C.scene, P = C.player, W = C.world;
    const gen = this.gen = (this.gen || 0) + 1, stale = () => this.gen !== gen || C.chapter?.run !== this;
    this.C = C;
    this.P = P;
    this.sfx = C.sfx;
    this.fn = this.cam = null;
    this.loops = [];
    this.phase = 'intro';
    const scn = C.root;
    // Чёрный экран (пролог уже оставил его чёрным)
    const fade = document.getElementById('story-fade');
    fade.style.transition = 'none';
    fade.classList.remove('white');
    fade.classList.add('on');
    P.vel.set(0, 0, 0);
    this.hm = { mode: 'hover', at: P.pos.clone() };
    this.drive = (dt) => this.driveHero(dt);
    P.driven = this.drive;
    P.setSkin('rescue');
    // Слой поз героя
    this.hp = { w: {}, to: {}, rates: {}, t: 0 };
    this.overlay = (j) => applyPoses(j, this.hp.w, this.hp.t);
    P.model.overlay = this.overlay;
    C.score.prepare(CUES);
    this.geo();
    // Реквизит (один раз)
    this.liner ||= new Liner(scn);
    this.smoke ||= new Puffs(scn, 'smoke', 900);
    this.flames ||= new Puffs(scn, 'fire', 500);
    this.spray ||= new Puffs(scn, 'spray', 600);
    this.wake ||= new Trail(scn, new THREE.Color(0.75, 0.82, 0.86), 2.2, 60);
    if (!this.lantern) this.lantern = makeLantern();
    this.tower ||= new Tower(scn, this.lantern);
    if (!this.boat) { this.boat = makeBoat(); scn.add(this.boat); }
    if (!this.boats) {
      this.boats = [makeRescueBoat(), makeRescueBoat(), makeBoat(0xdfe6ea)];
      for (const b of this.boats) scn.add(b);
    }
    if (!this.buoys) {
      this.buoys = [];
      const m = new THREE.MeshStandardMaterial({ color: 0xe8401c, roughness: 0.5 });
      for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), m); b.visible = false; scn.add(b); this.buoys.push(b); }
    }
    this.sheet ||= tornSheet();
    if (!this.sheet.parent) scn.add(this.sheet);
    this.base ||= new Basement(scn);
    this.flock ||= new Flock(scn);
    this.mglow ||= new MountainGlow(scn, this.E.mt);
    this.glint ||= glowSprite(new THREE.Color(1.0, 0.8, 0.4), 40, { soft: 0.15 });
    // Отблеск — под водой: плоская размытая полоса вдоль поверхности, а не шар на ней
    this.glint.scale.set(80, 8, 1);
    if (!this.glint.parent) scn.add(this.glint);
    this.glint.visible = false;
    this.glint.material.depthTest = false;
    this.glint.renderOrder = 7;
    this.star ||= new VeirStar(0.06);
    if (!this.star.group.parent) scn.add(this.star.group);
    this.star.group.visible = false;
    this.flashes ||= Array.from({ length: 18 }, () => { const s = glowSprite(new THREE.Color(1, 0.97, 0.9), 1.1, { soft: 0.12 }); s.visible = false; scn.add(s); return s; });
    // Телефон и экраны: кадры «с телефона» рисуются в маленькие текстуры
    this.phone ||= new PhoneCam(4);
    if (!this.screens) {
      this.screens = { phone: new VideoScreen(this.phone, 0.142, 0.08, phoneUI()), wall: new VideoScreen(this.phone, 16, 9, newsUI()) };
      const ph = this.phoneBody = new THREE.Group();
      ph.add(new THREE.Mesh(new THREE.BoxGeometry(0.158, 0.078, 0.009), new THREE.MeshStandardMaterial({ color: 0x15161a, metalness: 0.6, roughness: 0.3 })));
      this.screens.phone.mesh.position.z = 0.0048;
      ph.add(this.screens.phone.mesh);
      this.screens.phone.mesh.visible = true;
      ph.visible = false;
      scn.add(ph);
      const wall = this.wallScreen = new THREE.Group();
      wall.add(new THREE.Mesh(new THREE.BoxGeometry(17, 10, 0.6).translate(0, 0, -0.35), new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.5, roughness: 0.5 })));
      wall.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 0.8).translate(0, -10, -0.6), new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.6, roughness: 0.4 })));
      this.screens.wall.mesh.visible = true;
      wall.add(this.screens.wall.mesh);
      wall.visible = false;
      scn.add(wall);
    }
    // Люди крупным планом
    if (!this.folk) {
      const gltf = await loadFolk();
      if (stale()) return;
      const F = new Personas(scn);
      const mk = (id, body, opts) => new Actor(F.make(gltf.scene, { id, body }), opts);
      this.folk = { sam: mk('samOld', BODIES.samOld), boy: mk('c1boy', FOLK.boy, { head: 1.22 }), girl: mk('c1girl', FOLK.girl, { head: 1.22 }), m1: mk('c1m1', FOLK.m1), m2: mk('c1m2', FOLK.m2), m3: mk('c1m3', FOLK.m3) };
      this.samLantern = makeLantern();
      // Фонарь у самого тела: ярче — и люди «горят»; темноту подвала добирает lhLamp под потолком
      this.samLantern.traverse((o) => { if (o.isPointLight) { o.intensity = 7; o.distance = 12; } });
      scn.add(this.samLantern);
      // Лампа маяка: в подвале — тусклая лампочка под потолком, в последнем кадре — тёплый контур
      // костюма и плаща за спиной (иначе ночью — сплошной силуэт)
      this.lhLamp = new THREE.PointLight(0xffd9a0, 0, 12, 2);
      scn.add(this.lhLamp);
      this.binocs = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.07, 0.12), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 }));
      this.binocs.visible = false;
      scn.add(this.binocs);
    }
    // Манекен с костюмом в нише подвала и её тёплый свет
    if (!this.mq) {
      const mq = await makeMannequin();
      if (stale()) return;
      this.mq = mq;
      scn.add(mq.group);
      this.nicheLamp = new THREE.PointLight(0xffc27a, 0, 9, 2);
      scn.add(this.nicheLamp);
    }
    this.resetAll();
    await new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); });
    if (stale()) return;
    // Свет — постоянным числом ламп, шейдеры — под чёрным
    const lamps = [];
    for (const r of [this.liner.group, this.samLantern, this.star.group, this.lhLamp, this.nicheLamp]) r.traverse((o) => { if (o.isPointLight) lamps.push(o); });
    C.lights.attach([{ scene: scn, point: WORLD_LAMPS, spot: 0 }], lamps);
    const warm = [[scn], [this.liner.group, scn], [this.smoke.mesh, scn], [this.flames.mesh, scn], [this.tower.group, scn], [this.base.group, scn], [this.boat, scn],
      [this.star.group, scn], [this.flock.mesh, scn], [this.wallScreen, scn], [this.phoneBody, scn], [this.samLantern, scn], [this.sheet, scn], [this.mq.group, scn]];
    for (const k in this.folk) warm.push([this.folk[k].group, scn]);
    for (const b of this.boats) warm.push([b, scn]);
    const vis = [];
    for (const [o] of warm) if (o && o !== scn) { vis.push([o, o.visible]); o.visible = true; }
    await Promise.race([C.warm(warm), new Promise((r) => setTimeout(r, 8000))]);
    for (const [o, v] of vis) o.visible = v;
    if (stale()) return;

    const ok = await S.play(async (S) => {
      S.el.fade.style.transition = 'none';
      S.el.fade.classList.add('on');
      S.setGrade('c1day', 0);
      await Promise.race([C.score.prepare(CUES.slice(0, 2)), S.wait(4)]);
      await this.partIsle(S);
    }, { hold: false });
    if (stale() || !ok) return;
    this.startChase();
  },

  // ---------------------------------------------------------------- места
  geo() {
    if (this.E) return;
    const pod = shoreAt(2.85, 0), sea = pod.n.clone(), along = V(0, 0, 0).crossVectors(UP, sea).normalize();
    // Точка у берега: a — вдоль берега, b — в море (+) или на сушу (−); на суше — на песке
    const at = (a, b, out = new THREE.Vector3()) => {
      out.copy(pod.p).addScaledVector(along, a).addScaledVector(sea, b);
      out.y = landY(out.x, out.z);
      return out;
    };
    // Древнее кольцо пролога и гора с семенем — там же, где в прологе
    const ringC = shoreAt(2.85, 3).p.addScaledVector(sea, 1050).addScaledVector(along, 650).setY(-45);
    const gDir = V(GIANT.x, 0, GIANT.z).sub(ringC).setY(0).normalize();
    const mt = V(GIANT.x, 0, GIANT.z).addScaledVector(gDir, -3800);
    mt.y = groundHeight(mt.x, mt.z) + 60;
    // Город: куда лайнер идёт, где пройдёт над пляжем и где сядет
    const x0 = BEACH.x0;
    const A = V(x0 + 950, 150, 3500);
    this.E = { pod: pod.p, sea, along, at, ringC, mt, x0, A };
  },

  resetAll() {
    const E = this.E, f = this.folk, scn = this.C.root;
    this.C.indoor = false;
    for (const k in f) { const A = f[k]; A.into(scn); A.show(false); A.clearPoses(99); A.q = null; A.look = null; A.go = null; A.ground = null; A.vel.set(0, 0, 0); A.onStep = null; }
    this.liner.group.visible = false;
    this.liner.repairFlap();
    this.liner.resetDoors();
    this.liner.fire = 1;
    this.liner.engine = 1;
    this.smoke.clear(); this.flames.clear(); this.spray.clear(); this.wake.clear();
    this.tower.group.visible = false;
    this.boat.visible = false;
    for (const b of this.boats) b.visible = false;
    for (const b of this.buoys) b.visible = false;
    this.sheet.visible = false;
    this.base.group.visible = false;
    this.base.shut();
    this.mq.show(false);
    this.nicheLamp.intensity = 0;
    this.flock.off();
    this.mglow.off();
    this.glint.visible = false;
    this.lhLamp.intensity = 0;
    this.star.group.visible = false;
    for (const s of this.flashes) s.visible = false;
    this.phoneBody.visible = false;
    this.wallScreen.visible = false;
    this.samLantern.visible = false;
    this.binocs.visible = false;
    this.flap = null;
    this.pl = null;
    this.crowd = [];
    this.pax = [];
    this.boatRun = null;
  },

  // ---------------------------------------------------------------- помощь
  until(S, t) { return S.wait(Math.max(0, t - S.t)); },
  focus(S, p, aperture = 0.0025) { S.focus.on = true; S.focus.dist = S.shot.pos.distanceTo(p); S.focus.aperture = aperture; },
  unfocus(S) { S.focus.on = false; },
  stopLoops(fade = 0.6) { for (const L of this.loops) L.stop(fade); this.loops = []; },
  heroPose(name, k = 1, rate = 3) { const H = this.hp; H.to[name] = k; H.rates[name] = rate; if (rate >= 99) H.w[name] = k; },
  heroClear(rate = 3) { for (const n in this.hp.to) this.heroPose(n, 0, rate); },
  // Голова героя в мире
  heroHead(out) { const b = this.P.model.skinned?.bone('Head'); return b ? b.getWorldPosition(out).addScaledVector(UP, 0.05) : out.copy(this.P.pos).addScaledVector(UP, 1.7); },
  // Ждать, пока выполнится условие (или сцену пропустят)
  async whenTrue(S, cond, max = 30) {
    const t0 = S.t;
    while (!S.skipping && S.on && !cond() && S.t - t0 < max) await S.wait(0.05);
  },

  // Время суток (без хода времени) и погода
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

  // Тело героя ведёт сцена (P.driven): идёт по земле, стоит в воде, летит, висит, кувыркается.
  // У лайнера (mode 'plane', 'nose') место ставит update — после того, как сдвинулся сам лайнер
  driveHero(dt) {
    const P = this.P, H = this.hm;
    P.knockT = Math.max(0, (P.knockT || 0) - dt);
    if (!H) { P.vel.set(0, 0, 0); return; }
    if (H.mode === 'ground' || H.mode === 'water') {
      P.poseQ = H.q || null;
      if (H.go) {
        _a.subVectors(H.go.to, P.pos).setY(0);
        const d = _a.length();
        if (d < 0.06) { H.go = null; P.vel.set(0, 0, 0); }
        else {
          const v = Math.min(H.go.speed, 0.5 + d * 1.6);
          P.vel.copy(_a).multiplyScalar(v / d);
          P.pos.addScaledVector(P.vel, dt);
        }
      } else P.vel.set(0, 0, 0);
      const gy = H.mode === 'water' ? SEA - (H.depth ?? 1.0) : (H.ground ? H.ground(P.pos.x, P.pos.z) : groundY(P.pos.x, P.pos.z));
      P.pos.y = gy;
      P.groundY = gy;
      P.grounded = true;
      P.falling = false;
      P.faceAt = H.go ? null : H.face || null;
      if (H.kneel) P.landT = 1;
    } else if (H.mode === 'fly') {
      P.poseQ = H.q || null;
      P.vel.copy(H.vel);
      P.pos.addScaledVector(H.vel, dt);
      P.grounded = false;
      P.falling = false;
      P.faceAt = null;
    } else if (H.mode === 'tumble') {
      P.poseQ = null;
      H.vel.multiplyScalar(Math.exp(-1.4 * dt));
      P.vel.copy(H.vel);
      P.pos.addScaledVector(H.vel, dt);
      P.grounded = false;
      P.falling = false;
    } else if (H.mode === 'hover' || H.mode === 'sit') {
      P.poseQ = H.q || null;
      P.vel.set(0, 0, 0);
      if (H.at) P.pos.copy(H.at);
      P.grounded = H.mode === 'sit';
      P.groundY = P.pos.y;
      P.falling = false;
      P.faceAt = H.face || null;
    } else {
      // У лайнера: скорость — для позы и плаща
      P.grounded = false;
      P.falling = false;
      P.faceAt = null;
      if (this.pl) P.vel.copy(this.pl.vel);
    }
  },

  // Корпус и место героя — заново, после того как лайнер сдвинулся в этом кадре
  syncHero() {
    const P = this.P;
    P.root.position.copy(P.pos).addScaledVector(UP, 1.0);
    if (P.poseQ) P.root.quaternion.copy(P.poseQ);
  },

  // ---------------------------------------------------------------- лайнер
  // mode: 'line' — прямая над островом (часть I), 'free' — сам идёт к городу (погоня), 'path' — по кривой (захват),
  // 'float' — стоит на воде
  plane(mode, extra = {}) {
    const L = this.liner;
    this.pl ||= { pos: V(0, 0, 0), vel: V(0, 0, 0), yaw: 0, pitch: -0.03, roll: 0, v: PLANE_V, nose: 0, noseTo: 0, jolt: 0, t: 0 };
    Object.assign(this.pl, { mode }, extra);
    L.group.visible = true;
  },

  // Линия части I: над пляжем острова в момент s = 0, высота спадает
  linePos(s, out) {
    const pl = this.pl;
    out.copy(pl.B0).addScaledVector(pl.D0, s);
    out.y = s < 0 ? 90 + Math.min(300, -s * 0.11) : 90 - Math.min(30, s * 0.012);
    return out;
  },

  // Кривая захвата: от места, где Адриан догнал лайнер, к городу, вдоль пляжа, разворот в море и посадка у пирса
  buildPath() {
    const pl = this.pl, E = this.E, x0 = E.x0;
    const fwd = V(Math.sin(pl.yaw), 0, Math.cos(pl.yaw));
    const p0 = pl.pos.clone();
    const A = E.A.clone().setY(Math.min(p0.y, 120));
    // Если догнал совсем близко к городу — к точке A не возвращаемся
    const pts = [p0, p0.clone().addScaledVector(fwd, 260).setY(p0.y - 8)];
    if (A.distanceTo(p0) > 700) pts.push(A);
    pts.push(V(x0 + 330, 62, 3420), V(x0 + 150, 40, 3050), V(x0 + 120, 34, 2600), V(x0 + 140, 30, 2230),
      V(x0 + 230, 25, 2020), V(x0 + 380, 20, 2000), V(x0 + 470, 12, 2130), V(x0 + 490, SEA + 2.6, 2330),
      V(x0 + 492, SEA + LINER_R - 0.85, 2470), V(x0 + 492, SEA + LINER_R - 0.85, 2640));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const len = curve.getLength();
    // Где что: начало прохода над пляжем, начало разворота, касание воды
    const sAt = (p) => { let best = 0, bd = 1e9; for (let i = 0; i <= 600; i++) { const s = (i / 600) * len, d = curve.getPointAt(s / len).distanceTo(p); if (d < bd) { bd = d; best = s; } } return best; };
    pl.curve = curve;
    pl.len = len;
    pl.s = 0;
    pl.sA = sAt(pts[pts.indexOf(A)] || pts[2]);
    pl.sBeach = sAt(V(x0 + 150, 40, 3050));
    pl.sTurn = sAt(V(x0 + 140, 30, 2230));
    pl.sTouch = sAt(V(x0 + 492, SEA + LINER_R - 0.85, 2470));
  },

  // Шаг лайнера: место, курс, крен, тангаж; огонь и дым
  tickPlane(dt) {
    const pl = this.pl, L = this.liner;
    if (!pl) return;
    pl.t += dt;
    const prev = _c.copy(pl.pos);
    if (pl.mode === 'line') {
      pl.s += pl.v * dt;
      this.linePos(pl.s, pl.pos);
      pl.yaw = Math.atan2(pl.D0.x, pl.D0.z);
      pl.pitch = -0.06;
      pl.roll = Math.sin(pl.t * 0.7) * 0.05 + 0.08;
    } else if (pl.mode === 'free') this.steerFree(dt);
    else if (pl.mode === 'path') {
      // Скорость по месту на кривой: 72 до разворота, в развороте — его тянет Адриан, медленнее; на воде — гаснет
      let v = pl.vBoost ?? PLANE_V;
      if (pl.s > pl.sTurn) v = THREE.MathUtils.lerp(v, 56, THREE.MathUtils.smoothstep(pl.s, pl.sTurn, pl.sTurn + 260));
      if (pl.s > pl.sTouch) v = Math.min(v, 30, Math.sqrt(Math.max(0, 2 * 4.5 * (pl.len - pl.s))) + 0.3);
      pl.v = v;
      pl.s = Math.min(pl.len, pl.s + v * dt);
      const u = pl.s / pl.len;
      pl.curve.getPointAt(u, pl.pos);
      const tan = pl.curve.getTangentAt(Math.min(0.999, u), _a);
      const yaw = Math.atan2(tan.x, tan.z);
      const dy = Math.atan2(Math.sin(yaw - pl.yaw), Math.cos(yaw - pl.yaw));
      pl.yaw = yaw;
      const rate = dt > 1e-4 ? dy / dt : 0;
      pl.roll += (THREE.MathUtils.clamp(-rate * 1.6, -0.6, 0.6) - pl.roll) * Math.min(1, dt * 2);
      if (pl.s > pl.sTouch) pl.roll *= Math.exp(-3 * dt);
      pl.pitch = Math.asin(THREE.MathUtils.clamp(tan.y, -1, 1));
      if (pl.s >= pl.len - 0.05) { pl.mode = 'float'; pl.v = 0; }
    } else if (pl.mode === 'float') {
      pl.pos.y = SEA + LINER_R - 0.85 + Math.sin(pl.t * 0.6) * 0.06;
      pl.roll = Math.sin(pl.t * 0.45) * 0.012;
      pl.pitch = 0.01;
    }
    // Нос: «тянет вверх» (сцена задаёт noseTo), рывки обшивки
    pl.nose += (pl.noseTo - pl.nose) * Math.min(1, dt * 0.8);
    pl.jolt = Math.max(0, pl.jolt - dt * 1.5);
    if (dt > 1e-4) pl.vel.subVectors(pl.pos, prev).divideScalar(dt);
    const shake = pl.jolt * Math.sin(pl.t * 23) * 0.03;
    _e.set(-(pl.pitch + pl.nose) + shake, pl.yaw, pl.roll + shake * 0.6);
    L.group.position.copy(pl.pos);
    L.group.quaternion.setFromEuler(_e);
    L.group.updateMatrixWorld(true);
    L.update(dt);
    if (pl.mode !== 'float') L.emit(dt, pl.vel, this.smoke, this.flames, 1 + 2.5 * (L.flare || 0));
    // Над пляжем низко — поднимает песок; у воды — брызги
    const gy = groundY(pl.pos.x, pl.pos.z), alt = pl.pos.y - gy;
    if (pl.mode === 'path' && alt < 45 && pl.v > 20 && gy > SEA + 0.1) {
      this.sandAcc = (this.sandAcc || 0) + dt * 30;
      while (this.sandAcc > 1) { this.sandAcc--; const p = _b.copy(pl.pos).addScaledVector(pl.vel, -0.4 * Math.random()).add(_a.set((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30)); p.y = groundY(p.x, p.z) + 0.5; this.C.world.dust.burst(p.clone(), 2, { size: [3, 8], speed: 10, life: [1.5, 3.5], color: 0xd8c49a, rise: 2 }); }
    }
  },

  // Погоня: лайнер сам идёт к городу; отстал Адриан — лайнер медленнее, у берега — кружит над заливом
  steerFree(dt) {
    const pl = this.pl, P = this.P, E = this.E;
    const far = P.pos.distanceTo(pl.pos);
    pl.v += (THREE.MathUtils.lerp(PLANE_V, 36, THREE.MathUtils.smoothstep(far, 900, 3000)) - pl.v) * Math.min(1, dt * 0.5);
    _a.subVectors(E.A, pl.pos).setY(0);
    let goal;
    if (_a.length() < 900 && far > 300) {
      // Круг над заливом: касательная к окружности радиуса 700 м вокруг точки моря
      const c = _b.copy(E.A).add(_c.set(650, 0, -350));
      _a.subVectors(pl.pos, c).setY(0);
      const r = _a.length() || 1;
      // Касательная — в ту сторону, куда он и так летит, плюс поправка к радиусу 700 м
      let tx = -_a.z / r, tz = _a.x / r;
      if (tx * Math.sin(pl.yaw) + tz * Math.cos(pl.yaw) < 0) { tx = -tx; tz = -tz; }
      const cr = THREE.MathUtils.clamp((r - 700) / 400, -1, 1);
      goal = Math.atan2(tx - (_a.x / r) * cr, tz - (_a.z / r) * cr);
    } else goal = Math.atan2(_a.x, _a.z);
    const d = Math.atan2(Math.sin(goal - pl.yaw), Math.cos(goal - pl.yaw));
    const turn = THREE.MathUtils.clamp(d, -0.12 * dt, 0.12 * dt);
    pl.yaw += turn;
    pl.roll += (THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-4) * 4, -0.45, 0.45) + Math.sin(pl.t * 0.8) * 0.04 - pl.roll) * Math.min(1, dt * 1.5);
    // Высота: цель сползает со 160 до 110 м; провал (chaseFx) рывком тянет вниз, нос клюёт, крыло валится —
    // а выбирается он медленно (не больше 3 м/с вверх): видно, что держится из последних сил
    let dv = 0, dp = 0;
    if (pl.dip) {
      const D = pl.dip, u = (D.t += dt) / D.dur, sh = Math.sin(Math.PI * Math.min(1, u));
      dv = -D.depth * Math.PI / (2 * D.dur) * sh;
      dp = -0.14 * sh;
      pl.roll += (D.roll * sh - pl.roll) * Math.min(1, dt * 2.5);
      if (u >= 1) pl.dip = null;
    }
    const goalY = 160 - 50 * THREE.MathUtils.smoothstep(this.chaseT || 0, 0, 80);
    const vy = THREE.MathUtils.clamp((goalY - pl.pos.y) * 0.08, -6, 3) + dv;
    pl.pitch = Math.atan2(vy, pl.v) - 0.02 + dp;
    pl.pos.x += Math.sin(pl.yaw) * pl.v * dt;
    pl.pos.z += Math.cos(pl.yaw) * pl.v * dt;
    pl.pos.y += vy * dt;
  },

  // ================================================================ I. Остров, полдень
  async partIsle(S) {
    const C = this.C, P = C.player, E = this.E, sfx = this.sfx, f = this.folk, sam = f.sam, W = C.world;
    const at = E.at, tw = this.tower;
    // После полудня: в зените небо выбелено и белый лайнер снизу сливается с ним; к четырём — синее и тёплый свет
    this.setTime(15.9, 0);
    // Вышка, лодка, буйки, люди на пляже
    const towerP = at(16, -30);
    tw.group.position.copy(towerP);
    tw.group.rotation.y = Math.atan2(E.sea.x, E.sea.z);
    tw.group.visible = true;
    tw.group.updateMatrixWorld(true);
    const twAt = (x, y, z, out = new THREE.Vector3()) => tw.group.localToWorld(out.set(x, y, z));
    const boatP = at(36, -1.2);
    this.boat.position.copy(boatP).setY(SEA + 0.05);
    this.boat.rotation.y = Math.atan2(E.sea.x, E.sea.z) + 0.25;
    this.boat.visible = true;
    this.buoys.forEach((b, i) => { b.position.copy(at(-70 + i * 22, 95)).setY(SEA + 0.1); b.visible = true; });
    // Сэм на площадке вышки, с биноклем
    sam.show(true);
    sam.ground = null;
    sam.put(twAt(0.35, 3.33, 0.9), twAt(0.35, 3.33, 10));
    sam.pose('binoc', 1, 99);
    this.binocs.visible = true;
    this.binocOn = true;
    // Трое у лодки
    const men = [f.m1, f.m2, f.m3];
    men.forEach((m, i) => {
      m.show(true);
      m.ground = landY;
      // У носа, вплотную: тянут лодку из воды за борта
      m.put(at(35.2 + i * 0.8, -3.75 - (i === 1 ? 0.25 : 0)), boatP);
      m.pose('reach', 0.85, 99);
      m.pose('lean', 1, 99);
    });
    // Мальчик: сидит на песке у вышки, смотрит
    const boy = f.boy;
    boy.show(true);
    boy.ground = landY;
    boy.put(at(26, -16), boatP);
    // Пловец за буйками и люди на пляже — прохожие (people.js)
    const people = W.people;
    this.extras = [];
    const sw = people.spawnActor(at(-22, 150).setY(SEA - 1.5), 0);
    if (sw) { sw.act.wave = 1; sw.act.armL = -2.6; sw.ashore = false; sw.sink = 0; this.extras.push(sw); this.swimmer = sw; }
    for (let i = 0; i < 12; i++) {
      const p = people.spawnActor(at(-70 + i * 11 + Math.random() * 6, -8 - Math.random() * 34), Math.atan2(E.sea.x, E.sea.z) + (Math.random() - 0.5) * 1.6);
      if (p) { p.act.look = 0; this.extras.push(p); }
    }
    // Адриан у вышки
    const aStart = at(22, -12);
    P.pos.copy(aStart);
    this.hm = { mode: 'ground', face: twAt(0, 3, 0) };
    this.heroClear(99);
    // Звук берега
    const surf = sfx.surf(), wind = sfx.wind();
    this.loops.push(surf, wind);
    this.fn = (dt) => {
      surf.place(0.55, _a.copy(S.shot.pos).addScaledVector(E.sea, 25).setY(SEA));
      wind.place(0.22);
      tw.update(dt, 1);
      // Пловец качается на волне (уходит под воду, когда выдохся — sink); на песке его ведёт сцена
      if (this.swimmer && !this.swimmer.ashore) { this.swimmer.pos.y = SEA - 1.5 - this.swimmer.sink * 0.6 + Math.sin(S.t * 1.7) * 0.12; }
    };
    C.score.play('c1-isle', { fade: 3 });

    // --- 1. Тот же берег: полдень, солнце, люди. Над камнями — вышка
    const c1 = at(-8, 1.2).setY(SEA + 1.3), c1b = at(-2, 0.4).setY(SEA + 1.5);
    S.cut(c1, twAt(0, 4, 0), 40);
    S.hand = 0.35;
    S.move({ pos: c1b, look: twAt(0, 4.4, 0), fov: 36 }, 9);
    await S.fade(false, 2.8);
    await S.wait(3.6);
    // На крюке — старый латунный фонарь, тот самый
    const lp = this.lantern.getWorldPosition(_a).clone();
    S.cut(lp.clone().addScaledVector(E.sea, 0.9).addScaledVector(E.along, -0.5).setY(lp.y + 0.05), lp, 26);
    this.focus(S, lp, 0.004);
    S.hand = 0.5;
    await S.wait(3.4);
    this.unfocus(S);

    // --- 2. Сэм смотрит в бинокль
    const sh = sam.head(_a).clone();
    S.cut(sh.clone().addScaledVector(E.sea, 3.4).addScaledVector(E.along, 1.5).setY(sh.y - 0.45), sh, 28);
    S.hand = 0.45;
    await S.wait(1.2);
    await S.say('СЭМ', 'Опять этот парень за буйками. Третий раз за неделю.', 3.6);
    // В бинокле: пловец далеко за буйками
    if (this.swimmer) {
      this.binocView(true);
      const swp = this.swimmer.pos.clone().setY(SEA + 0.4);
      S.cut(sh, swp, 4.2);
      S.hand = 1;
      await S.wait(2.8);
      this.binocView(false);
    }
    // Адриан внизу: «Я схожу». Сэм опускает бинокль
    S.cut(sh.clone().addScaledVector(E.sea, 3.2).addScaledVector(E.along, -1.5).setY(sh.y - 0.4), sh, 34);
    S.hand = 0.45;
    sam.pose('binoc', 0, 2.5);
    sam.look = P.pos.clone().setY(P.pos.y + 1.6);
    await S.say('АДРИАН', 'Я схожу.', 1.8);
    await S.say('СЭМ', 'Пешком.', 2.0);

    // --- 3. Адриан: впервые его лицо. Бежит в воду и плывёт за буйки — кролем, слишком быстро для человека
    const swAt =sw ? sw.pos.clone().setY(SEA) : at(-22, 150).setY(SEA);
    const entry = at(10, 6);
    entry.y = SEA;
    const hd = this.heroHead(_a).clone();
    S.cut(hd.clone().addScaledVector(flat(_b.subVectors(entry, P.pos)), 2.4).addScaledVector(UP, -0.25), hd, 30);
    this.focus(S, hd, 0.003);
    this.hm.face = swAt;
    await S.wait(2.0);
    this.unfocus(S);
    // Бежит к воде: камера с плеча сбоку
    this.hm.go = { to: entry.clone(), speed: 5 };
    this.cam = () => {
      _a.subVectors(entry, P.pos).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(P.pos).addScaledVector(_a, 3.6).addScaledVector(_b, -2.2).setY(P.pos.y + 1.5);
      S.shot.look.copy(P.pos).addScaledVector(_a, 0.3).setY(P.pos.y + 1.3);
      S.shot.fov = 36;
    };
    S.hand = 0.7;
    // Мальчик поднимается и идёт к кромке — посмотреть
    boy.walkTo(at(4, -11), 1.4);
    this.fn2 = () => {
      const b = _a.subVectors(P.pos, E.pod).dot(E.sea);
      if (b > 0.5) { this.hm.mode = 'water'; this.hm.depth = Math.min(1.0, b * 0.18); }
    };
    await S.wait(2.2);
    this.cam = null;
    // Сбоку с берега: он входит в воду и ложится на волну
    const wideC = entry.clone().addScaledVector(E.along, -9).addScaledVector(E.sea, -5).setY(SEA + 2.0);
    S.cut(wideC, P.pos.clone().setY(P.pos.y + 1.2), 36);
    S.hand = 0.5;
    // Камера ведёт его до воды
    this.cam = () => { S.shot.look.lerp(_a.copy(P.pos).setY(P.pos.y + 1.0), 0.15); };
    await this.whenTrue(S, () => !this.hm.go, 5);
    this.fn2 = null;
    sfx.splash(0.7, entry);
    // Кроль: корпус лежит на воде, руки гребут, брызги по гребкам
    const toSw = flat(_a.subVectors(swAt, entry)).clone();
    const swimQ = (dir) => new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, Math.atan2(dir.x, dir.z), 0, 'YXZ'));
    const stroke = () => {
      this.spray.emit(_b.copy(P.pos).setY(SEA + 0.1).addScaledVector(_c.subVectors(swAt, P.pos).setY(0).normalize(), 0.8),
        _c.set((Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3), 0.6, 0.25, 0.9, 0.6);
    };
    const swim = (to, speed) => {
      this.hm = { mode: 'water', depth: 1.2, q: swimQ(flat(_a.subVectors(to, P.pos))), go: { to: to.clone(), speed } };
      this.heroPose('tread', 0, 6);
      this.heroPose('crawl', 1, 6);
      this.fn2 = () => { if (Math.random() < 0.35) stroke(); };
    };
    swim(swAt.clone().addScaledVector(toSw, -2.6), 7.5);
    this.cam = () => { S.shot.look.lerp(_a.copy(P.pos).setY(SEA + 0.4), 0.12); };
    await S.wait(1.4);
    // Рядом с ним, у самой воды: руки рубят волну, брызги в объектив
    const sideW = V(0, 0, 0).crossVectors(UP, toSw);
    this.cam = () => {
      S.shot.pos.copy(P.pos).addScaledVector(sideW, 3.0).addScaledVector(toSw, 1.6).setY(SEA + 0.55);
      S.shot.look.copy(P.pos).addScaledVector(toSw, 0.6).setY(SEA + 0.15);
      S.shot.fov = 40;
    };
    this.cam();
    S.cut(S.shot.pos.clone(), S.shot.look.clone(), 40);
    S.hand = 0.7;
    await S.wait(2.4);
    this.cam = null;
    // В бинокль Сэма: белая полоса брызг режет залив, буйки уже позади
    sam.pose('binoc', 1, 4);
    sam.look = P.pos.clone();
    const sh2b = sam.head(_a).clone();
    S.cut(sh2b.clone().addScaledVector(E.sea, 3.4).addScaledVector(E.along, 1.5).setY(sh2b.y - 0.45), sh2b, 28);
    S.hand = 0.45;
    await S.wait(1.0);
    this.binocView(true);
    // Склейка вперёд: он уже у буйков
    P.pos.copy(swAt).addScaledVector(toSw, -55).setY(SEA - 1.05);
    this.cam = () => { S.shot.look.lerp(_a.copy(P.pos).setY(SEA + 0.3), 0.3); };
    S.cut(sh2b, P.pos.clone().setY(SEA + 0.3), 5);
    S.hand = 1;
    await S.wait(2.2);
    this.binocView(false);
    this.cam = null;
    sam.pose('binoc', 0, 2);
    // У пловца: парень выдохся и уходит под воду; рука Адриана — под мышку
    P.pos.copy(swAt).addScaledVector(toSw, -3.2).setY(SEA - 1.05);
    this.hm.go = { to: swAt.clone().addScaledVector(toSw, -0.9), speed: 2.5 };
    if (sw) { sw.act.wave = 0; sw.act.armL = -1.2; sw.act.armR = -1.4; }
    const side = sideW;
    S.cut(swAt.clone().addScaledVector(side, 4.6).addScaledVector(toSw, -1.6).setY(SEA + 0.5), swAt.clone().addScaledVector(toSw, -0.6).setY(SEA + 0.15), 34);
    S.hand = 0.8;
    this.fn2 = () => { if (sw) sw.sink = Math.min(1, (sw.sink || 0) + 0.012); };
    await this.whenTrue(S, () => !this.hm.go, 2.5);
    this.heroPose('crawl', 0, 5);
    this.heroPose('tread', 1, 5);
    this.hm = { mode: 'water', depth: 1.4, face: swAt };
    sfx.splash(0.5, swAt);
    await S.wait(0.7);
    if (sw) { sw.sink = 0; sw.act.armL = -2.2; sw.act.armR = 0; sw.heading = Math.atan2(-toSw.x, -toSw.z); }
    this.fn2 = null;
    await S.wait(0.9);
    // Обратно к берегу — уже не спеша, как обычный спасатель: парень у него под рукой
    const shore = at(6, 3);
    shore.y = SEA;
    P.pos.copy(shore).addScaledVector(E.sea, 34).setY(SEA - 1.05);
    swim(shore, 2.4);
    const carry = () => { if (sw) sw.pos.copy(P.pos).addScaledVector(side, 0.75).addScaledVector(E.sea, 0.2).setY(SEA - 1.45); };
    carry();
    this.fn2 = () => { carry(); if (Math.random() < 0.25) stroke(); };
    // С берега длинным объективом: двое в волнах, он гребёт одной рукой
    const backC = at(-4, -12);
    backC.y = landY(backC.x, backC.z) + 1.6;
    S.cut(backC, P.pos.clone().setY(SEA + 0.3), 12);
    S.hand = 0.5;
    this.cam = () => { S.shot.look.lerp(_a.copy(P.pos).setY(SEA + 0.3), 0.1); };
    await S.wait(3.0);
    this.cam = null;
    // На мелководье: встаёт и выводит его на песок
    this.heroPose('crawl', 0, 5);
    this.heroPose('tread', 0, 5);
    const sand = at(6, -9);
    sand.y = landY(sand.x, sand.z);
    P.pos.copy(shore).addScaledVector(E.sea, 1).setY(SEA - 0.6);
    this.hm = { mode: 'water', depth: 0.6, go: { to: sand.clone(), speed: 2.6 } };
    this.fn2 = () => {
      const b = _a.subVectors(P.pos, E.pod).dot(E.sea);
      if (b < 0.5) this.hm.mode = 'ground'; else this.hm.depth = Math.min(0.6, b * 0.15);
      if (sw) { sw.pos.copy(P.pos).addScaledVector(side, 0.8); sw.pos.y = Math.max(SEA - Math.min(1.2, Math.max(0, b) * 0.3), landY(sw.pos.x, sw.pos.z)); }
    };
    if (sw) { sw.ashore = true; sw.act.armL = 0; sw.act.walk = 0.6; }
    const outC = sand.clone().addScaledVector(E.sea, -4.5).addScaledVector(E.along, 2.2);
    outC.y = landY(outC.x, outC.z) + 1.5;
    S.cut(outC, sand.clone().addScaledVector(E.sea, 2).setY(sand.y + 1.2), 32);
    S.hand = 0.6;
    await this.whenTrue(S, () => !this.hm.go, 5);
    this.fn2 = null;
    this.hm = { mode: 'ground', face: sw ? sw.pos : boy.pos };
    if (sw) { sw.act.walk = 0; sw.heading = Math.atan2(P.pos.x - sw.pos.x, P.pos.z - sw.pos.z); sw.act.look = 0.1; }
    this.heroPose('breath', 1, 4);
    await S.say('ПАРЕНЬ', '…Да я бы сам доплыл.', 2.2);
    this.hm.face = boy.pos;
    boy.go = null;
    boy.face(P.pos);
    // Мальчик смотрит слишком внимательно
    const bh = boy.head(_a).clone();
    boy.look = this.heroHead(_b).clone();
    S.cut(bh.clone().addScaledVector(flat(_c.subVectors(P.pos, boy.pos)), 1.1).addScaledVector(E.along, 0.4).setY(bh.y - 0.05), bh, 28);
    this.focus(S, bh, 0.004);
    await S.wait(2.4);
    // Адриан встречает взгляд мальчика и коротко кивает: «никому»
    this.heroPose('breath', 0, 3);
    this.hm.face = boy.pos;
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(flat(_c.subVectors(boy.pos, P.pos)), 1.5).addScaledVector(UP, -0.15), hh, 30);
    this.focus(S, hh, 0.003);
    await S.wait(1.0);
    this.heroPose('nod', 1, 7);
    await S.wait(0.4);
    this.heroPose('nod', 0, 4);
    await S.wait(1.2);
    // Сэм с вышки качает головой
    this.unfocus(S);
    const sh2 = sam.head(_a).clone();
    S.cut(sh2.clone().addScaledVector(E.sea, 7).addScaledVector(E.along, 2).setY(sh2.y - 2.5), sh2, 24);
    sam.look = P.pos.clone().setY(P.pos.y + 1.6);
    sam.pose('headshake', 1, 4);
    await S.wait(1.8);
    sam.pose('headshake', 0, 3);

    // --- 4. Звук не тот: далёкий кашель двигателя и хлопок
    this.plane('line', { B0: at(-30, -10).setY(135), D0: flat(_a.subVectors(E.A, at(-30, -10))).clone(), s: -2900, v: PLANE_V });
    await S.wait(0.6);
    sfx.cough?.(0.5);
    // Люди поднимают головы
    const tc = at(-40, -30);
    S.cut(at(10, -6).setY(landY(at(10, -6).x, at(10, -6).z) + 1.5), tc.setY(tc.y + 8), 42);
    S.hand = 0.6;
    for (const p of this.extras) if (p !== this.swimmer) p.act.look = 0.25;
    await S.wait(1.6);
    sfx.cough?.(0.7);
    for (const p of this.extras) if (p !== this.swimmer) p.act.look = 0.6;
    for (const m of men) m.pose('lookUp', 1, 3);
    boy.pose('lookUp', 1, 3);
    // Радио в вышке
    const rp = this.tower.radio.getWorldPosition(_a).clone();
    S.cut(rp.clone().addScaledVector(E.sea, 0.7).addScaledVector(E.along, 0.35).setY(rp.y + 0.15), rp, 30);
    this.focus(S, rp, 0.004);
    sfx.radio?.(0.6);
    await S.say('МИРА · ГОРОД FM', '…прерываем эфир. Борт семь-двенадцать сообщает об отказе двигателя над заливом и идёт к городу…', 5.5);
    this.unfocus(S);

    // --- 5. Лайнер над островом: рамка во весь экран, замедление; тень по пляжу, песок поднимается
    C.score.play('c1-plane', { fade: 0.4 });
    const pl = this.pl;
    // Подгоняем: лайнер в ~600 м до пляжа
    pl.s = Math.max(pl.s, -620);
    const lowCam = at(-12, -6);
    lowCam.y += 1.1;
    S.cut(lowCam, this.linePos(-200, _a).clone(), 36);
    S.frame(0, 1.2);
    S.hand = 0.55;
    S.setGrade('c1fire', 3);
    const liner = sfx.liner?.() || null, fireL = sfx.fire();
    if (liner) this.loops.push(liner);
    this.loops.push(fireL);
    this.fn3 = () => { liner?.place(1.5, pl.pos, pl.vel); fireL.place(0.9, pl.pos, pl.vel); fireL.crackle(1); };
    this.cam = () => { S.shot.look.lerp(_a.copy(pl.pos).addScaledVector(pl.vel, 0.25), 0.15); S.shot.fov = 36; };
    await this.whenTrue(S, () => pl.s > -150, 12);
    S.ramp(0.35, 2.2, 3, 1.2);
    sfx.flyby(1.4, 1, 2.6);
    await this.whenTrue(S, () => pl.s > 60, 8);
    await S.wait(1.4);
    this.cam = null;
    S.frame(1, 1.6);

    // --- 6. Взгляд: сын на мокром песке — отец на вышке
    const wet = at(30, -1.5);
    P.pos.copy(wet);
    this.hm = { mode: 'ground', face: twAt(0, 3, 0) };
    this.heroClear(4);
    this.heroPose('lookUp', 0.4, 3);
    const ah = this.heroHead(_a).clone();
    S.cut(ah.clone().addScaledVector(flat(_c.subVectors(towerP, P.pos)), 1.6).addScaledVector(E.along, 0.4), ah, 28);
    this.focus(S, ah, 0.003);
    S.setGrade('c1day', 4);
    await S.wait(2.4);
    // Сэм: люди на пляже, дым, уходящий к городу, — и снова сын
    const sh3 = sam.head(_a).clone();
    S.cut(sh3.clone().addScaledVector(flat(_c.subVectors(P.pos, towerP)), 2.0).addScaledVector(UP, -0.3), sh3, 26);
    this.focus(S, sh3, 0.003);
    sam.look = at(-30, -20).setY(2);
    await S.wait(1.4);
    sam.look = pl.pos.clone();
    await S.wait(1.6);
    sam.look = this.heroHead(_a).clone();
    await S.wait(1.2);
    await S.say('СЭМ', '…Иди.', 2.2);
    S.cut(ah.clone().addScaledVector(flat(_c.subVectors(towerP, P.pos)), 1.5).addScaledVector(E.along, -0.3), ah, 28);
    this.focus(S, ah, 0.003);
    await S.say('АДРИАН', 'Ты же сам всегда говорил…', 2.6);
    S.cut(sh3.clone().addScaledVector(flat(_c.subVectors(P.pos, towerP)), 1.8).addScaledVector(E.along, 0.3).addScaledVector(UP, -0.25), sh3, 24);
    this.focus(S, sh3, 0.003);
    await S.say('СЭМ', 'Я знаю, что говорил. Иди.', 3.0);
    this.unfocus(S);

    // --- 7. Взлёт: бежит в прибой, ныряет — и из воды бьёт столб брызг
    this.heroClear(4);
    const dive = at(30, 14);
    dive.y = SEA;
    S.cut(twAt(-0.8, 4.9, 0.4), dive.clone().setY(SEA + 1), 34);
    S.hand = 0.6;
    this.hm = { mode: 'ground', go: { to: dive.clone(), speed: 7 } };
    this.fn2 = () => {
      // В воде — глубже, к нырку
      const b = _a.subVectors(P.pos, E.pod).dot(E.sea);
      if (b > 0.5) { this.hm.mode = 'water'; this.hm.depth = Math.min(1.3, b * 0.12); }
    };
    await this.whenTrue(S, () => !this.hm.go, 6);
    this.fn2 = null;
    P.root.visible = false;
    sfx.splash(0.8, dive);
    await S.wait(0.7);
    // Столб воды — и что-то ушло в небо (снизу, с песка: столб выше кадра)
    const low = at(-10, -22);    // сбоку: дальний дым лайнера не сливается со столбом
    S.cut(low.setY(low.y + 1.3), dive.clone().setY(SEA + 14), 46);
    S.hand = 0.5;
    this.column(dive);
    sfx.splash(1.6, dive);
    sfx.sonic?.(0.6);
    P.root.visible = true;
    P.pos.copy(dive);
    this.hm = { mode: 'fly', vel: V(0, 140, 0).addScaledVector(E.sea, 25) };
    await S.wait(1.2);
    // Сэм опускает бинокль
    const sh4 = sam.head(_a).clone();
    sam.look = dive.clone().setY(60);
    sam.pose('binoc', 1, 3);
    S.cut(sh4.clone().addScaledVector(E.sea, 2.4).addScaledVector(E.along, -1.2).setY(sh4.y - 0.2), sh4, 30);
    this.focus(S, sh4, 0.003);
    await S.wait(1.2);
    sam.pose('binoc', 0, 1.6);
    await S.wait(2.2);
    this.unfocus(S);
    this.fn3 = null;
  },

  // Столб воды из моря: брызги вверх и кольцо пены
  column(p) {
    const sp = this.spray;
    // Плотный столб: много мелких брызг с разной скоростью вверх — тянутся одной вертикалью
    for (let i = 0; i < 220; i++) {
      const up = 14 + Math.pow(Math.random(), 0.7) * 80;
      _a.set((Math.random() - 0.5) * 3, up, (Math.random() - 0.5) * 3);
      sp.emit(_b.copy(p).add(_c.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2)), _a, 1.6 + Math.random() * 1.6, 1.2, 3.5 + Math.random() * 4, 0.85);
    }
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * 6.28;
      sp.emit(_b.copy(p).add(_c.set(Math.cos(a) * 2, 0.5, Math.sin(a) * 2)), _a.set(Math.cos(a) * 14, 3 + Math.random() * 4, Math.sin(a) * 14), 2 + Math.random(), 2, 7, 0.8);
    }
  },

  // Окуляры бинокля поверх кадра
  binocView(on) {
    let el = this.binocEl;
    if (!el) {
      el = this.binocEl = document.createElement('canvas');
      el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;display:none';
      document.body.appendChild(el);
    }
    el.style.display = on ? '' : 'none';
    if (!on) return;
    const w = el.width = window.innerWidth, h = el.height = window.innerHeight, g = el.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-out';
    const r = h * 0.36;
    for (const x of [w / 2 - r * 0.62, w / 2 + r * 0.62]) {
      const gr = g.createRadialGradient(x, h / 2, r * 0.82, x, h / 2, r);
      gr.addColorStop(0, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, h / 2, r, 0, Math.PI * 2); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  },

  // ================================================================ II. Погоня
  startChase() {
    const C = this.C, P = this.P, pl = this.pl, E = this.E;
    this.phase = 'chase';
    this.fn = this.fn2 = this.fn3 = this.cam = null;
    // Пропуск сцены: лайнер — далеко впереди, над морем
    if (!pl || pl.mode !== 'line') this.plane('line', { B0: E.at(-30, -10).setY(135), D0: flat(_a.subVectors(E.A, E.at(-30, -10))).clone(), s: 0, v: PLANE_V });
    if (this.pl.s < 1600) { this.pl.s = 1600; this.linePos(this.pl.s, this.pl.pos); this.smoke.clear(); this.flames.clear(); }
    this.pl.mode = 'free';
    this.pl.v = PLANE_V;
    this.pl.dip = null;
    this.pl.dipCd = 5;
    // Люди острова — по местам; Сэм на вышке
    this.releaseExtras();
    for (const k of ['m1', 'm2', 'm3', 'boy']) this.folk[k].show(false);
    // Адриан — уже в воздухе над морем, лицом к дыму
    P.root.visible = true;
    P.driven = null;
    P.poseQ = null;
    P.faceAt = null;
    this.heroClear(99);
    const start = E.at(30, 60).setY(70);
    P.pos.copy(start);
    _a.subVectors(this.pl.pos, start).normalize();
    P.vel.copy(_a).multiplyScalar(70);
    P.grounded = false;
    P.falling = false;
    C.camRig.yaw = Math.atan2(-_a.x, -_a.z);
    C.camRig.pitch = Math.asin(THREE.MathUtils.clamp(_a.y, -1, 1)) - 0.05;
    C.camRig.shot = null;
    this.chaseT = 0;
    this.radioI = 0;
    C.score.play('c1-chase', { fade: 1.5 });
    document.getElementById('story-fade').classList.remove('on');
    const liner = this.sfx.liner?.() || null, fireL = this.sfx.fire();
    if (liner) this.loops.push(liner);
    this.loops.push(fireL);
    this.chaseSnd = { liner, fireL };
  },

  // «Вот-вот упадёт»: раз в 8–14 с провал — двигатель захлёбывается, огонь вспыхивает, обшивка рвётся и куски
  // летят вниз, лайнер клюёт носом и валится на крыло; выбирается медленно. Камера не трясётся
  chaseFx(dt) {
    const pl = this.pl, L = this.liner, sfx = this.sfx, snd = this.chaseSnd;
    pl.dipCd = (pl.dipCd ?? 5) - dt;
    if (pl.dipCd <= 0 && !pl.dip) {
      pl.dipCd = 8 + Math.random() * 6;
      pl.dip = { t: 0, dur: 1.8 + Math.random() * 0.9, depth: 12 + Math.random() * 14, roll: (Math.random() < 0.7 ? 1 : -1) * (0.3 + Math.random() * 0.2) };
      const near = THREE.MathUtils.clamp(1.4 - this.P.pos.distanceTo(pl.pos) / 2500, 0.35, 1);
      sfx.cough?.(0.8 * near);
      sfx.groan?.(1, pl.pos);
      if (Math.random() < 0.6) sfx.tear?.(0.6, pl.pos);
      L.flare = 1;
      const fp = L.at(_a.copy(L.firePts[1])).clone();
      this.C.world.sparks?.burst?.(fp, 36, { size: [0.3, 1.2], speed: 22, life: [0.3, 0.9], color: 0xffc890 });
      this.shed(fp, 2 + ((Math.random() * 2) | 0));
    }
    L.flare = Math.max(0, (L.flare || 0) - dt * 0.7);
    // Двигатель захлёбывается в провал и снова набирает
    if (snd?.liner) snd.liner.k = 1 - 0.6 * (pl.dip ? Math.sin(Math.PI * Math.min(1, pl.dip.t / pl.dip.dur)) : 0);
    this.bitsTick(dt);
  },

  // Куски обшивки: срываются с крыла, кувыркаются и падают в море
  shed(p, n) {
    if (!this.bits) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x9a9fa6, metalness: 0.7, roughness: 0.45, side: THREE.DoubleSide });
      this.bits = [];
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.9 + Math.random() * 1.2, 0.04, 0.5 + Math.random() * 0.8), mat);
        m.visible = false;
        this.C.root.add(m);
        this.bits.push({ o: m, vel: V(0, 0, 0), spin: V(0, 0, 0) });
      }
    }
    for (let i = 0; i < n; i++) {
      const b = this.bits.find((q) => !q.o.visible);
      if (!b) return;
      b.o.position.copy(p).add(_b.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2));
      b.vel.copy(this.pl.vel).multiplyScalar(0.6).add(_b.set((Math.random() - 0.5) * 8, 2 + Math.random() * 4, (Math.random() - 0.5) * 8));
      b.spin.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
      b.o.visible = true;
    }
  },

  bitsTick(dt) {
    for (const b of this.bits || []) {
      if (!b.o.visible) continue;
      b.vel.y -= 9.8 * dt;
      b.vel.multiplyScalar(Math.exp(-0.6 * dt));
      b.o.position.addScaledVector(b.vel, dt);
      b.o.rotation.x += b.spin.x * dt; b.o.rotation.y += b.spin.y * dt; b.o.rotation.z += b.spin.z * dt;
      if (b.o.position.y < SEA) b.o.visible = false;
    }
  },

  // Радио Миры за кадром: напряжение, не команды
  chaseRadio(dt) {
    const C = this.C, far = this.P.pos.distanceTo(this.pl.pos);
    this.chaseT += dt;
    const lines = [
      [4, 'ГОРОД FM · Мира: …самолёт теряет высоту. Он уже над заливом. Кто у берега — уходите от воды…'],
      [20, 'ГОРОД FM · Мира: …диспетчеры говорят, второй двигатель не отвечает. Борт ещё держится…'],
      [38, 'ГОРОД FM · Мира: …он идёт прямо на набережную. Господи, там же люди…'],
      [60, 'ГОРОД FM · Мира: …он кружит над заливом. Пилоты тянут, сколько могут…'],
      [85, 'ГОРОД FM · Мира: …я не знаю, сколько ещё он продержится…'],
    ];
    const L = lines[this.radioI];
    // Отстал — Мира говорит тревожнее и раньше
    if (L && this.chaseT >= L[0] * (far > 1500 ? 0.8 : 1)) { C.scene.radio(L[1], 6.5); this.radioI++; }
  },

  // ================================================================ III–VI. Захват и дальше: одна сцена
  async startCatch() {
    const C = this.C, S = C.scene;
    this.phase = 'catch';
    C.scene.clearRadio();
    for (const b of this.bits || []) b.o.visible = false;
    this.liner.flare = 0;
    if (this.pl) this.pl.dip = null;
    if (this.chaseSnd) { this.chaseSnd.liner?.stop(0.5); this.chaseSnd.fireL.stop(0.5); this.chaseSnd = null; }
    this.P.driven = this.drive;
    const gen = this.gen;
    const ok = await S.play(async (S) => {
      await this.partCatch(S);
      await this.partWater(S);
      await this.partNews(S);
      await this.partNight(S);
    }, { hold: false });
    if (this.gen !== gen) return;
    this.finish(ok);
  },

  // ---------------------------------------------------------------- III. Захват
  async partCatch(S) {
    const C = this.C, P = this.P, E = this.E, L = this.liner, pl = this.pl, sfx = this.sfx;
    pl.mode = 'path';
    this.buildPath();
    S.setGrade('c1fire', 0);
    C.score.play('c1-hold', { fade: 1 });
    const M = C.score.marks('c1-hold');
    const t0 = S.t;
    const liner = sfx.liner?.() || null, fireL = sfx.fire(), wind = sfx.wind();
    if (liner) this.loops.push(liner);
    this.loops.push(fireL, wind);
    this.fn3 = () => { liner?.place(1.2, pl.pos, pl.vel); fireL.place(0.8, pl.pos, pl.vel); fireL.crackle(1); wind.place(0.5); };
    // Камера в осях лайнера (летит вместе с ним)
    const local = (x, y, z, out) => L.at(_a.set(x, y, z), out);
    const camL = (p, l, fov) => { this.cam = () => { local(p[0], p[1], p[2], S.shot.pos); local(l[0], l[1], l[2], S.shot.look); S.shot.fov = fov; }; this.cam(); };

    // --- 9. Первая попытка: край крыла
    const grabL = V(1.5 + 5.5, -1.15 + 5.5 * 0.085 + 0.2, 3.4 - 6.4 - 5.5 * 0.21 - 0.9);   // середина закрылка, над кромкой
    const heroL = L.group.worldToLocal(P.pos.clone());
    this.hm = { mode: 'plane', from: heroL, to: grabL.clone().add(V(0.2, -1.95, -0.5)), k: 0, dur: 1.6, q: null };
    camL([13, 2.6, -14], [5, -0.5, -2], 42);
    S.hand = 0.7;
    await S.wait(1.7);
    this.heroPose('grab', 1, 10);
    this.hm.k = 1;
    S.slow(0.22, 4);
    camL([10.8, -2.2, -12.5], [7.0, -1.1, -5.2], 34);
    await S.wait(0.6);
    // Металл мнётся в кулаке, как фольга; обшивка рвётся
    sfx.groan?.(0.6, pl.pos);
    this.flapK = 0;
    this.fn2 = (dt) => {
      this.flapK = Math.min(1, this.flapK + dt / 0.9);
      L.flap.rotation.x = 0.12 + this.flapK * 0.5;
      L.flap.scale.set(1, 1 + this.flapK * 1.6, 1 - this.flapK * 0.2);
    };
    await S.wait(1.5);
    this.fn2 = null;
    sfx.tear?.(1, pl.pos);
    // Закрылок уходит в поток, кусок обшивки остаётся в руке; струю от двигателя — в лицо, кувырком назад
    const fw = L.flap.getWorldPosition(_a).clone();
    C.root.attach(L.flap);
    this.flap = { o: L.flap, vel: pl.vel.clone().multiplyScalar(0.7).add(V(0, 4, 0)), spin: V(2.5, 1.2, 3.4) };
    C.world.sparks?.burst?.(fw, 40, { size: [0.3, 1.0], speed: 25, life: [0.2, 0.6], color: 0xffd8a0 });
    this.sheet.visible = true;
    this.sheetIn = 'hand';
    this.heroPose('grab', 0.6, 4);
    P.knockT = 1.6;
    this.hm = { mode: 'tumble', vel: pl.vel.clone().multiplyScalar(0.55).add(V(0, -6, 0)) };
    // Камера летит с ним, а не с лайнером: он кувыркается, лайнер уходит вперёд
    const tf = flat(_a.copy(pl.vel)).clone(), ts = V(0, 0, 0).crossVectors(UP, tf);
    this.cam = () => {
      S.shot.pos.copy(P.pos).addScaledVector(ts, 8).addScaledVector(tf, 1.5).addScaledVector(UP, 1.0);
      S.shot.look.copy(P.pos).addScaledVector(tf, 2.5).addScaledVector(UP, 0.6);
      S.shot.fov = 48;
    };
    this.cam();
    await S.wait(1.6);
    S.slow(1, 1.5);
    // Крупно: рваный алюминий в ладони. Он разжимает руку
    this.hm = { mode: 'hover', at: P.pos.clone() };
    this.cam = null;
    this.heroPose('grab', 0, 3);
    this.heroPose('palm', 1, 6);
    await S.wait(0.3);
    const handAt = (out) => P.model.skinned?.bone('RightHand')?.getWorldPosition(out) || out.copy(P.pos).setY(P.pos.y + 1.2);
    const hand = handAt(V(0, 0, 0));
    // Спереди, против лица: ладонь с рваным металлом, за ней — его лицо не в фокусе.
    // Камера держится за кистью каждый кадр (кость обновляется в отрисовке, после кувырка рука ещё движется)
    const hf = _c.set(0, 0, 1).applyQuaternion(P.root.quaternion).setY(0).normalize().clone();
    const hs = V(0, 0, 0).crossVectors(UP, hf);
    this.cam = () => {
      handAt(hand);
      S.shot.pos.copy(hand).addScaledVector(hf, 0.8).addScaledVector(hs, 0.22).addScaledVector(UP, 0.1);
      S.shot.look.copy(hand).addScaledVector(UP, 0.02);
      S.shot.fov = 30;
    };
    S.cut(hand.clone().addScaledVector(hf, 0.8).addScaledVector(hs, 0.22).addScaledVector(UP, 0.1), hand.clone().addScaledVector(UP, 0.02), 30);
    this.focus(S, hand, 0.004);
    S.hand = 0.4;
    await S.wait(2.0);
    this.sheetIn = 'fall';
    this.sheetVel = V(0, -2, 0);
    await S.wait(1.2);
    this.unfocus(S);
    this.heroPose('palm', 0, 3);

    // --- 10. Вторая: под фюзеляж, к корню крыла, раскрытыми ладонями — держит, а не хватает
    const holdL = V(0, -LINER_R - 2.05, 0.9);
    this.hm = { mode: 'plane', from: L.group.worldToLocal(P.pos.clone()), to: holdL, k: 0, dur: 1.4, q: true };
    camL([3.5, -LINER_R - 5, -8], [0, -LINER_R - 0.5, 2], 50);
    S.hand = 0.8;
    await S.wait(1.4);
    this.heroPose('hold', 1, 6);
    this.heroPose('strain', 0.5, 3);
    pl.jolt = 1;
    sfx.groan?.(1, pl.pos);
    sfx.hit?.(0.5, pl.pos);
    // Из-под брюха: он мал, обшивка огромна и стонет над головой
    camL([5.2, -LINER_R - 5.2, -4.5], [0, -LINER_R - 0.9, 1.6], 50);
    this.focus(S, local(0, -LINER_R - 1.2, 0.9, _b).clone(), 0.0015);
    await S.wait(3.2);
    this.unfocus(S);
    pl.jolt = 0.7;
    sfx.groan?.(0.8, pl.pos);
    // Длинный фокус сбоку: лайнер тащит его за собой
    this.cam = () => {
      _a.set(Math.cos(pl.yaw), 0, -Math.sin(pl.yaw));
      S.shot.pos.copy(pl.pos).addScaledVector(_a, 160).addScaledVector(pl.vel, 0.6).setY(pl.pos.y - 18);
      S.shot.look.copy(pl.pos).addScaledVector(UP, -2.5);
      S.shot.fov = 13;
    };
    // Кадр «с телефона» с пирса
    await S.wait(0.5);
    this.shootPhone(0);
    await S.wait(3);
    // Далеко до берега — склейка вперёд (камера ушла, лайнер ближе к городу)
    if (pl.s < pl.sA - 300) { pl.s = pl.sA - 300; this.smoke.clear(); this.flames.clear(); }

    // --- 11. Предел: общий план, под самолётом — крыши набережной и пляж. Он тянет нос вверх
    // (пока лайнер долетает до берега, длинный фокус ведёт его дальше)
    await this.whenTrue(S, () => pl.s > pl.sA - 120, 10);
    pl.vBoost = 64;
    // С моря, сзади-сбоку: лайнер крупно, впереди — набережная и город
    const wf = flat(_a.copy(pl.vel)).clone();
    const ws = V(0, 0, 0).crossVectors(UP, wf);
    if (ws.x < 0) ws.negate();
    const wide = pl.pos.clone().addScaledVector(wf, -150).addScaledVector(ws, 85).setY(pl.pos.y + 14);
    S.cut(wide, pl.pos, 40);
    S.frame(0, 1.4);
    S.hand = 0.35;
    this.cam = () => { S.shot.look.lerp(pl.pos, 0.08); };
    this.heroPose('strain', 1, 3);
    pl.noseTo = 0.1;
    sfx.groan?.(1, pl.pos);
    await this.until(S, Math.max(S.t + 1.5, t0 + (M?.horn ?? 0) - 0.3));
    // Валторна: первые две ноты темы Надежды
    this.shootPhone(1);
    await S.wait(3.4);

    // --- 12. Горы: тихий полдень; глубоко внутри — красный пульс, со склона срывается стая
    this.cutMountain(S);
    await S.wait(0.8);
    this.mglow.pulse();
    sfx.mtTone?.(0.8);
    const bd = flat(_a.subVectors(S.shot.pos, this.E.mt)).clone();
    this.flock.burst(_b.copy(S.shot.look).addScaledVector(bd, 600).setY(groundY(S.shot.look.x, S.shot.look.z) + 40), bd);
    await S.wait(3.6);
    this.flock.off();
    S.frame(1, 1);

    // --- 13. Ровно: нос поднимается, лайнер выравнивается и низко проходит над пляжем
    pl.noseTo = 0.02;
    this.heroPose('strain', 0.4, 2);
    if (pl.s < pl.sBeach - 500) pl.s = pl.sBeach - 500;
    const beachCam = V(E.x0 + 60, 3.5, 2680);
    beachCam.y = groundY(beachCam.x, beachCam.z) + 1.6;
    S.cut(beachCam, pl.pos, 40);
    S.hand = 0.7;
    this.cam = () => { S.shot.look.lerp(_a.copy(pl.pos).addScaledVector(UP, -6), 0.18); };
    await this.whenTrue(S, () => pl.s > pl.sBeach + 250, 14);
    this.shootPhone(2);
    sfx.flyby(1.5, -1, 2.4);
    await this.whenTrue(S, () => pl.s > pl.sTurn - 40, 12);
    // Разворачивает обратно к морю
    const pierCam = V(E.x0 + 330, pierDeckY(E.x0 + 330) + 2.2, PIER.z - 20);
    S.cut(pierCam, pl.pos, 34);
    S.hand = 0.5;
    // Длинный объектив: лайнер в развороте далеко, но в кадре крупно
    this.cam = () => {
      S.shot.look.lerp(pl.pos, 0.1);
      S.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(60 / S.shot.pos.distanceTo(pl.pos))), 12, 38);
    };
    // Разворот не тянем: пара секунд дуги — и склейка к посадке (остаток дуги — за кадром)
    await this.whenTrue(S, () => pl.s > pl.sTurn + 220, 8);
    this.cam = null;
  },

  // Склейка к горам: камера в паре километров от склона, где в прологе ушло семя
  cutMountain(S) {
    const mt = this.E.mt, P = this.P;
    const toCity = flat(_a.set(-mt.x, 0, -mt.z)).clone();
    const cam = mt.clone().addScaledVector(toCity, 3200);
    cam.y = groundY(cam.x, cam.z) + 160;
    S.cut(cam, mt.clone().setY(mt.y + 300), 34);
    S.hand = 0.3;
    this.cam = null;
    return cam;
  },

  // Кадр «с телефона» с пирса: мутное видео для экранов в эфире
  shootPhone(i) {
    const C = this.C;
    if (!C.renderer || !this.pl) return;
    const from = V(this.E.x0 + 360, pierDeckY(this.E.x0 + 360) + 1.6, PIER.z - 25);
    try { this.phone.shoot(i, C.renderer, C.root, from, this.pl.pos.clone().addScaledVector(UP, -3)); } catch (e) { console.warn('Кадр с телефона не снят:', e); }
  },

  // ---------------------------------------------------------------- IV. На воде
  async partWater(S) {
    const C = this.C, P = this.P, E = this.E, L = this.liner, pl = this.pl, sfx = this.sfx, W = C.world, f = this.folk;
    // --- 14. Посадка: брюхо касается воды у пирса. Он впереди, у носа, по пояс в воде гасит скорость
    this.hm = { mode: 'nose' };
    this.heroClear(4);
    this.heroPose('push', 1, 5);
    this.heroPose('strain', 0.8, 3);
    C.score.play('c1-water', { fade: 0.6 });
    const side = V(Math.cos(pl.yaw), 0, -Math.sin(pl.yaw));
    if (pl.s < pl.sTouch - 190) { pl.s = pl.sTouch - 190; this.smoke.clear(); this.flames.clear(); }
    const tc = pl.curve.getPointAt(pl.sTouch / pl.len).clone();
    const cam = tc.clone().addScaledVector(side, -70).addScaledVector(V(Math.sin(pl.yaw), 0, Math.cos(pl.yaw)), 40).setY(SEA + 1.2);
    S.cut(cam, tc, 26);
    S.hand = 0.6;
    this.cam = () => { S.shot.look.lerp(_a.copy(pl.pos).addScaledVector(UP, -1), 0.2); };
    await this.whenTrue(S, () => pl.s > pl.sTouch - 15, 12);
    S.ramp(0.25, 1.8, 6, 1.0);
    this.splashing = true;
    sfx.bigSplash?.(1, pl.pos);
    sfx.splash(1.6, pl.pos);
    this.shootPhone(3);
    await S.wait(2.6);
    // Спереди, у самой воды: нос идёт прямо в камеру, он упирается в него, вода стеной
    const stop = pl.curve.getPointAt(1).clone(), fw = V(Math.sin(pl.yaw), 0, Math.cos(pl.yaw));
    this.cam = null;
    S.cut(stop.clone().addScaledVector(fw, 46).addScaledVector(side, -9).setY(SEA + 0.9), pl.pos.clone().setY(SEA + 1.2), 30);
    S.hand = 0.7;
    // Объектив сужается по расстоянию: в кадре всегда нос и он, а не пустое море
    this.cam = () => {
      S.shot.look.lerp(_a.copy(P.pos).setY(SEA + 1.4), 0.25);
      S.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(11 / S.shot.pos.distanceTo(P.pos))), 9, 30);
    };
    // Тормозит, пока не встанет
    await this.whenTrue(S, () => pl.mode === 'float', 14);
    this.splashing = false;
    this.cam = null;
    this.stopLoops(1.5);
    sfx.steam?.(0.8, pl.pos);
    this.liner.fire = 0;
    this.liner.engine = 0;
    this.heroPose('push', 0, 2);
    this.heroPose('strain', 0, 2);

    // --- 15. Тишина. Потом двери, трапы, лодки, толпа на пирсе
    C.score.stop(1);
    const deck = pierDeckY(E.x0 + 365);
    const wideP = V(E.x0 + 368, deck + 2.4, PIER.z - 31);
    S.cut(wideP, pl.pos.clone().addScaledVector(UP, 1), 30);
    S.hand = 0.4;
    S.setGrade('c1day', 3);
    this.spawnCrowd();
    await S.wait(2.2);
    L.open(0); sfx.hatch?.(0.6, L.at(_a.set(2, 0, 12)).clone());
    await S.wait(0.9);
    L.open(2); L.open(3);
    await S.wait(0.7);
    L.open(1);
    const crowd = sfx.crowd?.() || null;
    if (crowd) this.loops.push(crowd);
    this.fn = () => { crowd?.place(0.5, wideP); };
    this.spawnPax();
    this.startBoats();
    await S.wait(1.4);
    sfx.horn?.(0.5, wideP.clone().addScaledVector(side, 40));
    C.score.play('c1-news', { fade: 4 });
    await S.wait(3.2);

    // --- 16. Девочка на крыле смотрит вниз: в воде у крыла — мокрый парень в красной футболке
    const girl = f.girl;
    const gL = V(5.8, -0.66, 0.2);
    const gp = L.at(gL.clone());
    girl.show(true);
    girl.ground = null;
    girl.put(gp, L.at(V(9, -0.8, 3.5)));
    girl.pose('lookUp', 0, 99);
    const hpos = L.at(V(8.2, 0, 4.2)).setY(SEA - 1.05);
    P.pos.copy(hpos);
    this.hm = { mode: 'water', depth: 1.05, face: gp };
    P.poseQ = null;
    this.heroPose('tread', 1, 99);
    girl.face(hpos);
    await S.wait(0.2);
    // Голова героя — только после кадра на новом месте (кость обновляется в отрисовке)
    girl.look = this.heroHead(_a).clone();
    const gh = girl.head(_a).clone();
    // С его глаз над водой (ниже — камера уходит под волну)
    S.cut(hpos.clone().setY(SEA + 0.7).addScaledVector(flat(_b.subVectors(gp, hpos)), 0.4), gh, 30);
    this.focus(S, gh, 0.0035);
    S.hand = 0.5;
    await S.wait(1.2);
    await S.say('ДЕВОЧКА', 'Ты кто?', 2.0);
    const ah = this.heroHead(_a).clone();
    S.cut(gh.clone().addScaledVector(flat(_b.subVectors(hpos, gp)), 0.6).addScaledVector(UP, 0.1), ah, 30);
    this.focus(S, ah, 0.003);
    await S.wait(1.6);
    await S.say('АДРИАН', 'Спасатель.', 2.4);
    this.unfocus(S);

    // --- 17. Телефоны: вспышки с пирса. В лице — страх, не гордость
    const pier = V(E.x0 + 355, deck + 1.6, PIER.z - 20);
    this.flashOn = 1;
    this.heroPose('lookUp', 0.35, 3);
    this.hm.face = pier;
    S.cut(ah.clone().addScaledVector(flat(_b.subVectors(pier, hpos)), 1.3).addScaledVector(UP, -0.1), ah, 26);
    this.focus(S, ah, 0.003);
    sfx.clicks?.(1);
    await S.wait(1.4);
    // Сотня объективов: его взгляд
    S.cut(ah, pier, 16);
    this.unfocus(S);
    sfx.clicks?.(1.4);
    await S.wait(2.0);
    S.cut(ah.clone().addScaledVector(flat(_b.subVectors(pier, hpos)), 0.9), ah, 22);
    this.focus(S, ah, 0.003);
    await S.wait(1.8);
    this.unfocus(S);
    // Уходит вверх и низко над водой к острову; по морю тянется длинный след
    this.heroPose('lookUp', 0, 3);
    this.heroPose('tread', 0, 4);
    const isle = flat(_a.subVectors(E.pod, hpos)).clone();
    S.cut(wideP.clone().addScaledVector(UP, 3), hpos, 24);
    S.hand = 0.4;
    await S.wait(0.6);
    this.hm = { mode: 'fly', vel: V(0, 10, 0) };
    sfx.splash(0.8, hpos);
    await S.wait(0.5);
    // Низко над водой (след по морю — прямо под ним); корпус лёг по полёту, лицом к острову
    this.hm.vel = isle.clone().multiplyScalar(110).setY(-0.6);
    this.hm.q = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, Math.atan2(isle.x, isle.z), 0, 'YXZ'));
    this.waking = true;
    this.cam = () => { S.shot.look.lerp(P.pos, 0.2); };
    await S.wait(1.0);
    // Рядом с ним, низко над водой: море несётся, за спиной до лайнера тянется след
    const ws = V(0, 0, 0).crossVectors(UP, isle);
    this.cam = () => {
      S.shot.pos.copy(P.pos).addScaledVector(ws, 3.6).addScaledVector(isle, -4.2).setY(P.pos.y + 0.9);
      S.shot.look.copy(P.pos).addScaledVector(isle, 2.5).setY(P.pos.y + 0.1);
      S.shot.fov = 42;
    };
    this.cam();
    S.hand = 0.7;
    await S.wait(3.5);
    this.flashOn = 0;
    await S.fade(true, 1.6);
    this.cam = null;
    this.waking = false;
    this.wake.clear();
  },

  // Толпа на пирсе с телефонами
  spawnCrowd() {
    const E = this.E, W = this.C.world, pl = this.pl;
    this.crowd = [];
    for (let i = 0; i < 18; i++) {
      const x = E.x0 + 300 + Math.random() * 66, z = PIER.z - PIER.platW / 2 + 1 + (i < 10 ? Math.random() * 3 : Math.random() * 30);
      const p = W.people.spawnActor(V(x, pierDeckY(x), i >= 10 ? z : z), 0);
      if (!p) continue;
      p.pos.x = i >= 10 ? E.x0 + 365 - Math.random() * 2.5 : x;
      p.pos.y = pierDeckY(p.pos.x);
      p.heading = Math.atan2(pl.pos.x - p.pos.x, pl.pos.z - p.pos.z) + (Math.random() - 0.5) * 0.3;
      Object.assign(p.act, { phone: Math.random() < 0.7 ? 1 : 0, armR: -1.5, look: 0.05 });
      if (!p.act.phone) p.act.armR = 0;
      this.crowd.push(p);
    }
  },

  // Пассажиры выходят на крылья (жёлтые жилеты не видно — прохожие как есть)
  spawnPax() {
    const W = this.C.world, L = this.liner;
    this.pax = [];
    for (let i = 0; i < 12; i++) {
      const sd = i % 2 ? 1 : -1, x = 2.8 + Math.random() * 7.5;
      const loc = V(sd * x, -0.88 + x * 0.085, 2.2 - x * 0.48 - Math.random() * 2.5);
      const p = W.people.spawnActor(L.at(loc.clone()), Math.random() * 6.28);
      if (!p) continue;
      p.act.look = Math.random() * 0.3;
      if (Math.random() < 0.3) p.act.wave = 1;
      p.loc = loc;
      this.pax.push(p);
    }
  },

  // Лодки идут от пирса к лайнеру
  startBoats() {
    const E = this.E, pl = this.pl;
    this.boatRun = this.boats.map((b, i) => {
      const from = V(E.x0 + 280 + i * 20, SEA - 0.1, PIER.z - 40 - i * 8);
      const to = pl.pos.clone().add(V(-18 + i * 14, 0, -10 - i * 10)).setY(SEA - 0.1);
      b.position.copy(from);
      b.visible = true;
      return { b, from, to, k: 0, dur: 14 + i * 3 };
    });
  },

  // ---------------------------------------------------------------- V. Эфир
  async partNews(S) {
    const C = this.C, P = this.P, E = this.E, f = this.folk, sfx = this.sfx;
    // Вечер; лайнер у пирса, лодки вокруг
    this.setTime(18.6, 0);
    S.setGrade('c1dusk', 0);
    this.hm = { mode: 'hover', at: E.at(0, -400).setY(300) };
    P.root.visible = false;
    for (const b of this.boatRun || []) { b.k = 1; b.b.position.copy(b.to); }
    // --- 18a. Мальчик на берегу острова: телефон отца, размытое видео — красное пятно под самолётом
    const boy = f.boy;
    boy.show(true);
    boy.ground = landY;
    const bp = E.at(20, -12);
    boy.put(bp, bp.clone().addScaledVector(E.sea, 10));
    boy.clearPoses(99);
    boy.pose('present', 1, 99);
    boy.pose('sit', 0, 99);
    this.phoneBody.visible = true;
    this.phoneIn = 'boy';
    this.screens.phone.t = 0;
    await S.wait(0.3);
    const head = boy.head(_a).clone();
    const ph = this.phoneBody.position.clone();
    S.cut(head.clone().addScaledVector(flat(_b.subVectors(head, ph)), 0.35).addScaledVector(UP, 0.12).addScaledVector(E.along, 0.18), ph, 32);
    this.focus(S, ph, 0.005);
    S.hand = 0.5;
    await S.fade(false, 1.4);
    await S.say('МИРА · ГОРОД FM', 'Ни имени, ни лица. Только мокрая футболка спасателя.', 4.2);
    this.unfocus(S);
    // --- 18b. Экран на набережной, люди смотрят вверх
    this.phoneIn = null;
    this.phoneBody.visible = false;
    boy.show(false);
    const ws = V(E.x0 - 40, 18, 3200);
    ws.y = groundY(ws.x, ws.z) + 18;
    this.wallScreen.position.copy(ws);
    this.wallScreen.rotation.y = Math.PI / 2;
    this.wallScreen.visible = true;
    this.screens.wall.t = 0;
    this.watchers = [];
    for (let i = 0; i < 14; i++) {
      const p = C.world.people.spawnActor(V(ws.x + 14 + Math.random() * 16, 0, ws.z - 12 + Math.random() * 24), -Math.PI / 2 + (Math.random() - 0.5) * 0.5);
      if (!p) continue;
      p.pos.y = groundY(p.pos.x, p.pos.z);
      p.act.look = 0.5;
      if (Math.random() < 0.3) { p.act.phone = 1; p.act.armR = -1.5; }
      this.watchers.push(p);
    }
    const sc = V(ws.x + 38, groundY(ws.x + 38, ws.z + 6) + 1.7, ws.z + 6);
    S.cut(sc, ws.clone().addScaledVector(UP, -3), 40);
    S.move({ pos: sc.clone().add(V(-5, 0.6, -1)), look: ws, fov: 36 }, 7);
    S.hand = 0.4;
    await S.say('МИРА · ГОРОД FM', 'Двести четырнадцать человек на борту, и все живы.', 3.8);
    // --- 18c. Лайнер у пирса в закатном свете, лодки, мигалки
    const pc = this.pl.pos.clone().add(V(-160, 6, -150));
    pc.y = SEA + 7;
    S.cut(pc, this.pl.pos, 30);
    S.move({ pos: pc.clone().add(V(10, 2, -8)), look: this.pl.pos, fov: 28 }, 7);
    await S.say('МИРА · ГОРОД FM', 'Я не знаю, кто ты. Но спасибо.', 3.8);
    await S.wait(0.6);
    // --- 18d. Горы в сумерках: тише, другая новость
    this.releaseWatchers();
    this.wallScreen.visible = false;
    this.cutMountain(S);
    this.mglow.ember = 0.4;
    await S.say('МИРА · ГОРОД FM', '…Сейсмологи сообщают о слабом толчке в горах на северо-западе. Пострадавших нет.', 5.2);
    await S.fade(true, 2.2);
    this.mglow.off();
  },

  // ---------------------------------------------------------------- VI. Маяк, ночь
  async partNight(S) {
    const C = this.C, P = this.P, E = this.E, f = this.folk, sam = f.sam, sfx = this.sfx, W = C.world, B = this.base;
    this.setTime(22.4, 0);
    S.setGrade('c1night', 0);
    // Всё дневное — убрать
    this.liner.group.visible = false;
    this.smoke.clear(); this.flames.clear();
    for (const b of this.boats) b.visible = false;
    this.releaseExtras();
    this.tower.group.visible = false;
    this.boat.visible = false;
    for (const b of this.buoys) b.visible = false;
    for (const k in f) f[k].show(false);
    // Маяк острова: галерея, лучи
    const lh = W.island?.places?.lhTop?.clone() || E.at(0, -60).setY(30);
    const floor = lh.y - 1.5;
    const toCity = flat(_a.set(2400 - lh.x, 0, 1400 - lh.z)).clone();
    const side = V(0, 0, 0).crossVectors(UP, toCity).normalize();
    const seat = lh.clone().addScaledVector(toCity, 2.92).setY(floor - 0.5);
    // Луч маяка, прошедший сквозь камеру, — сплошной белый клин: гасим конус, когда камера в нём или рядом
    // (со стороны и издалека он светит как прежде). Мир ставит яркость каждый кадр — правим перед отрисовкой
    // каждого из двух конусов (материал общий: uniformsNeedUpdate заставляет залить значение заново)
    const PL = W.island?.places;
    if (PL?.beams) {
      const uK = PL.beamMat.uniforms.uK, ax = V(0, 0, 0), rel = V(0, 0, 0), apex = V(0, 0, 0);
      let base = 0, last = -1;
      this.beamHook = PL.beams.children.map((mesh, i) => {
        mesh.onBeforeRender = (r, s, cam) => {
          if (uK.value !== last) base = uK.value;    // мир выставил новую яркость
          // Конус лежит вдоль +X (второй — вдоль −X), вершина — у фонаря
          ax.set(i ? -1 : 1, 0, 0).transformDirection(mesh.matrixWorld);
          apex.setFromMatrixPosition(mesh.matrixWorld);
          rel.subVectors(cam.position, apex);
          const along = rel.dot(ax);
          const gap = along > 0 ? rel.addScaledVector(ax, -along).length() - 0.05 * along : 1e9;
          // ...и у самого фонаря (на галерее луч — плотная планка у головы)
          const near = THREE.MathUtils.smoothstep(cam.position.distanceTo(apex), 8, 45);
          // 0,32: со стороны мировой луч в кадре — белая планка; в кино ему место дымки
          uK.value = last = base * 0.32 * near * THREE.MathUtils.smoothstep(gap, 0.5, 6 + 0.15 * Math.max(0, along));
          PL.beamMat.uniformsNeedUpdate = true;
        };
        return mesh;
      });
    }
    P.root.visible = true;
    this.hm = { mode: 'sit', at: seat, face: seat.clone().addScaledVector(toCity, 5), q: new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(toCity.x, toCity.z)) };
    this.heroClear(99);
    this.heroPose('sit', 1, 99);
    const surf = sfx.surf(), wind = sfx.wind();
    this.loops.push(surf, wind);
    // В подвале прибоя и ветра не слышно: sea гасит их на спуске и возвращает снаружи
    let sea = 1, seaK = 1;
    this.fn = (dt) => {
      seaK += (sea - seaK) * Math.min(1, (dt || 0) * 1.4);
      surf.place(0.5 * seaK, _a.copy(lh).addScaledVector(toCity, 40).setY(SEA));
      wind.place(0.55 * seaK);
      this.lhTick?.();
    };
    C.score.play('c1-night', { fade: 3 });
    // --- 19. Ночь, ветер, вращается луч. Адриан сидит, свесив ноги, всё ещё в футболке
    const ext = lh.clone().addScaledVector(toCity, 34).addScaledVector(side, 18).setY(floor + 6);
    S.cut(ext, lh.clone().setY(floor + 1), 34);
    S.move({ pos: ext.clone().addScaledVector(side, -6).setY(floor + 4), look: seat.clone().setY(floor + 0.6), fov: 30 }, 10);
    S.hand = 0.3;
    await S.fade(false, 2.6);
    await S.wait(3.2);
    // Через его плечо: огни города за морем
    const hh = this.heroHead(_a).clone();
    S.cut(hh.clone().addScaledVector(toCity, -1.6).addScaledVector(side, 0.55).addScaledVector(UP, 0.25), hh.clone().addScaledVector(toCity, 60).setY(floor - 8), 34);
    this.focus(S, hh, 0.002);
    await S.wait(3.4);
    this.unfocus(S);
    // Поднимается Сэм
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = () => floor;
    const sFrom = lh.clone().addScaledVector(toCity, -2.3).setY(floor);
    const sTo = lh.clone().addScaledVector(toCity, 2.2).addScaledVector(side, -0.9).setY(floor);
    sam.put(sFrom, sTo);
    sam.onStep = () => sfx.step(0.35, sam.pos);
    // Обходит фонарь по галерее: от двери сзади (угол 0) вперёд, к нему (фонарь — цилиндр ~1,7 м)
    const arc = [];
    for (let k = 1; k <= 6; k++) { const a = Math.PI * (k / 6) * 0.9; arc.push(lh.clone().addScaledVector(toCity, -Math.cos(a) * 2.3 * (k === 6 ? 0.95 : 1)).addScaledVector(side, Math.sin(a) * 2.3).setY(floor)); }
    // Снаружи, сбоку от галереи: он сидит на краю, Сэм выходит из-за фонаря на камеру
    S.cut(lh.clone().addScaledVector(toCity, 7.5).addScaledVector(side, 3.5).setY(floor + 1.0), lh.clone().addScaledVector(toCity, 1.2).addScaledVector(side, -1.0).setY(floor + 0.6), 42);
    for (const p of arc) { sam.walkTo(p, 1.0); await this.whenTrue(S, () => !sam.go, 4); }
    sam.face(seat);
    sam.look = this.heroHead(_a).clone();
    await S.wait(0.4);
    const sh = sam.head(_a).clone();
    S.cut(sh.clone().addScaledVector(flat(_b.subVectors(seat, sam.pos)), 2.4).addScaledVector(side, 0.6).addScaledVector(UP, -0.35), sh, 28);
    this.focus(S, sh, 0.003);
    await S.say('СЭМ', 'Тебя сняли со всех сторон.', 2.8);
    const ah = this.heroHead(_a).clone();
    S.cut(ah.clone().addScaledVector(toCity, 1.1).addScaledVector(side, -0.6), ah, 30);
    this.focus(S, ah, 0.003);
    await S.say('АДРИАН', 'Ты сам сказал «иди».', 2.6);
    S.cut(sh.clone().addScaledVector(flat(_b.subVectors(seat, sam.pos)), 1.8).addScaledVector(side, -0.4).addScaledVector(UP, -0.25), sh, 26);
    this.focus(S, sh, 0.003);
    await S.say('СЭМ', 'Сказал. И двадцать лет боялся, что скажу.', 3.8);
    this.unfocus(S);
    sea = 0;
    await S.fade(true, 1.2);
    C.indoor = true;

    // --- 20. Подвал маяка: фонарь, брезент над чем-то большим, ниша в стене
    const gy = groundY(lh.x, lh.z);
    B.place(V(lh.x, gy - 11, lh.z), Math.atan2(toCity.x, toCity.z));
    B.group.visible = true;
    const bAt = (x, y, z) => B.at(x, y, z);
    // Лестница: высота ступени по углу (в осях подвала)
    const stairY = (x, z) => {
      const l = B.group.worldToLocal(_c.set(x, 0, z)), r = Math.hypot(l.x, l.z);
      if (r < 4.4) return B.group.position.y;
      const a = Math.atan2(l.z, l.x);
      // Вне дуги лестницы (у ниши и дальше по стене) — пол
      if (a < -0.45 && a > -2.8) return B.group.position.y;
      const k = THREE.MathUtils.clamp((a + 0.3) / 0.28, 0, 13.5);
      return B.group.position.y + 0.31 + Math.round(k) * 0.26;
    };
    const stairPt = (k) => { const a = -0.3 + k * 0.28, r = 5.2; return bAt(Math.cos(a) * r, 0, Math.sin(a) * r); };
    sam.ground = stairY;
    sam.put(stairPt(9), stairPt(8));
    sam.lantern = this.samLantern;
    this.samLantern.visible = true;
    this.lhLamp.position.copy(bAt(Math.cos(0.9) * 1.6, 2.4, Math.sin(0.9) * 1.6));
    this.lhLamp.intensity = 16;
    sam.pose('lanternUp', 1, 99);
    sam.look = null;
    P.pos.copy(stairPt(9.5));
    this.hm = { mode: 'ground', ground: stairY };
    this.heroClear(99);
    P.poseQ = null;
    // Ниша закрыта; манекен с костюмом уже стоит в ней, лицом в подвал
    const nP = B.nicheAt(0, 0, 0.45);
    B.shut();
    _a.subVectors(B.nicheAt(0, 0, 1), B.nicheAt(0, 0, 0));
    this.mq.settle(B.nicheAt(0, 0.1, -0.06), Math.atan2(_a.x, _a.z));
    this.nicheLamp.position.copy(B.nicheAt(0, 2.25, 0.3));
    const lowCam = bAt(Math.cos(1.6) * 2.4, 0.9, Math.sin(1.6) * 2.4);
    S.cut(lowCam, stairPt(8).setY(B.group.position.y + 2.2), 40);
    S.hand = 0.5;
    sfx.creak?.(0.4, stairPt(12));
    await S.fade(false, 1.4);
    // Спуск по ступеням: шаг не медленнее, чем бежит цель по дуге (иначе срезают хорду по полу)
    this.descend = { k: 9, hk: 9.5 };
    this.fn2 = (dt) => {
      const D = this.descend;
      if (!D) return;
      D.k = Math.max(0, D.k - dt * 1.2);
      D.hk = Math.max(0.8, D.hk - dt * 1.2);
      sam.walkTo(stairPt(Math.max(0, D.k - 0.4)), 1.9);
      this.hm.go = { to: stairPt(Math.max(0.8, D.hk - 0.6)), speed: 1.9 };
    };
    this.cam = () => { S.shot.look.lerp(_a.copy(sam.pos).addScaledVector(UP, 1.3), 0.06); };
    await S.wait(7.5);
    this.descend = null;
    this.fn2 = null;
    this.cam = null;
    // К нише в стене. Сэм — к засову, посередине (створки разойдутся мимо него), Адриан — позади, слева
    const before = B.nicheAt(0, 0, 1.05);
    sam.walkTo(before, 1.0);
    this.hm.go = { to: B.nicheAt(-0.6, 0, 1.75), speed: 1.0 };
    S.cut(bAt(Math.cos(0.9) * 1.2, 1.5, Math.sin(0.9) * 1.2), bAt(Math.cos(0.9) * 3.9, 0.4, Math.sin(0.9) * 3.9), 34);
    // В углу — что-то большое под брезентом
    await S.wait(2.4);
    await this.whenTrue(S, () => !sam.go, 4);
    sam.face(nP);
    this.hm.face = nP.clone();
    // Сбоку: старые створки в каменном проёме; Сэм опускает фонарь, ставит его у откоса
    S.cut(B.nicheAt(-1.95, 1.6, 0.95), B.nicheAt(0.3, 1.15, 0.85), 40);
    sam.pose('lanternUp', 0, 3);
    sam.pose('lantern', 1, 3);
    await S.wait(0.8);
    sam.pose('reach', 0.75, 2.2);
    await S.wait(1.0);
    sam.lantern = null;
    this.samLantern.position.copy(B.nicheAt(-0.35, 0.125, 1.15));
    this.samLantern.rotation.set(0, 0, 0);
    sfx.step?.(0.2, this.samLantern.position);
    sam.pose('reach', 0, 2.2);
    sam.pose('lantern', 0, 3);
    await S.wait(1.0);
    // Засов — крупно: рука, железо, щель с нитью света
    const boltP = B.nicheAt(0.12, 1.3, 0.45);
    sam.look = boltP;
    sam.pose('palm', 1, 3);
    S.cut(B.nicheAt(-0.4, 1.5, 1.08), boltP, 32);
    this.focus(S, boltP, 0.004);
    await S.wait(1.1);
    B.boltTo = 1;
    sfx.bolt?.(1, boltP);
    await S.wait(0.9);
    this.unfocus(S);
    // Из-за спин, справа: створки поддаются — сперва нить света, потом луч с пылью во весь проём
    S.cut(B.nicheAt(1.6, 1.8, 3.8), B.nicheAt(0, 1.3, 0.35), 36);
    S.move({ pos: B.nicheAt(1.35, 1.72, 3.3), look: B.nicheAt(0, 1.3, 0.3), fov: 34 }, 7);
    await S.wait(0.7);
    B.doorTo = 0.06;
    sfx.creak?.(0.8, nP);
    await S.wait(1.5);
    sam.pose('palm', 0, 2);
    B.doorTo = 1;
    sfx.creak?.(0.5, nP);
    await S.wait(2.4);
    // Свет заливает его лицо: из ниши, от груди манекена. Сэм тем временем отходит в сторону
    sam.look = null;
    sam.walkTo(B.nicheAt(0.8, 0, 1.55), 0.7);
    const face = this.heroHead(_a).clone();
    S.cut(B.nicheAt(-0.05, 1.6, 0.45), face, 30);
    this.focus(S, face, 0.003);
    await S.wait(2.6);
    sam.go = null;
    sam.pos.copy(B.nicheAt(0.8, 0, 1.55));
    sam.face(_a.copy(nP).lerp(P.pos, 0.5));
    // Медленный наезд: костюм на манекене, плащ за плечами, звезда на груди
    const starP = this.mq.chestStar(V(0, 0, 0));
    this.star.group.visible = true;
    this.star.k = 0.1;
    this.star.flare = 0;
    this.star.glowSize = 0.12;
    this.star.lightK = 0.3;
    this.star.group.position.copy(starP);
    this.star.group.quaternion.setFromUnitVectors(V(0, 0, 1), flat(_a.subVectors(B.nicheAt(0, 0, 1), B.nicheAt(0, 0, 0))));
    const mqLook = this.mq.chestStar(V(0, 0, 0)).addScaledVector(UP, -0.12);
    S.cut(B.nicheAt(0.12, 1.4, 3.0), mqLook, 34);
    S.move({ pos: B.nicheAt(0.04, 1.42, 1.5), look: starP.clone().addScaledVector(UP, 0.02), fov: 30 }, 7);
    this.focus(S, starP, 0.003);
    await S.wait(5.6);
    const sh2 = sam.head(_a).clone();
    // Сэм сбоку от ниши, лицо в её свете; камера — у створки, почти по его взгляду, мимо Адриана.
    // Голова движется — ведём её каждый кадр
    const samH = V(0, 0, 0);
    const samCam = (x, y, z, fov) => {
      const at = B.nicheAt(x, y, z);
      this.cam = () => {
        sam.head(samH);
        S.shot.pos.copy(at);
        S.shot.look.copy(samH).addScaledVector(UP, -0.05);
        S.shot.fov = fov;
      };
      this.cam();
      S.cut(S.shot.pos.clone(), S.shot.look.clone(), fov);
    };
    samCam(0.48, 1.6, 0.72, 30);
    this.focus(S, sh2, 0.003);
    sam.look = this.heroHead(_a).clone();
    await S.say('СЭМ', 'Ткань — с того, в чём ты приплыл. Её не берёт ни нож, ни огонь.', 4.4);
    sam.look = starP;
    await S.say('СЭМ', 'Я шил, пока ты рос. Всё надеялся, что не понадобится.', 4.0);
    const ah2 = this.heroHead(_a).clone();
    this.cam = null;
    S.cut(ah2.clone().addScaledVector(flat(_b.subVectors(nP, P.pos)), 1.2).addScaledVector(UP, -0.1), ah2, 30);
    this.focus(S, ah2, 0.003);
    await S.say('АДРИАН', 'В чём я приплыл?', 2.4);
    // Взгляд на брезент
    sam.look = this.base.tarp.getWorldPosition(_a).clone().setY(B.group.position.y + 0.6);
    // Сам брезент — из середины подвала (из-за спины Сэма его закрывал Адриан)
    S.cut(bAt(Math.cos(1.2) * 1.4, 1.25, Math.sin(1.2) * 1.4), sam.look, 32);
    this.focus(S, sam.look, 0.004);
    await S.wait(1.6);
    sam.look = this.heroHead(_a).clone();
    samCam(0.4, 1.64, 0.84, 27);
    this.focus(S, sh2, 0.003);
    await S.say('СЭМ', 'Не сегодня. Сегодня ты спас двести человек. Пусть на один день этого хватит.', 5.2);

    // --- 21. Звезда: он подходит и касается — она теплеет и светится золотом. Сэм замирает
    this.unfocus(S);
    this.cam = null;
    this.hm.go = { to: B.nicheAt(-0.08, 0, 0.27), speed: 0.7 };
    this.hm.face = starP.clone();
    S.cut(B.nicheAt(0.62, 1.5, 0.95), starP, 30);
    this.focus(S, starP, 0.004);
    await S.wait(1.6);
    this.heroPose('touch', 1, 2);
    await S.wait(1.4);
    this.star.flare = 1;
    this.starRise = true;
    sfx.shimmer?.(0.6, starP);
    await S.wait(1.6);
    samCam(1.12, 1.6, 0.98, 26);
    this.focus(S, sh2, 0.003);
    sam.look = starP;
    await S.wait(2.6);
    // Рука уходит со звезды на плечо манекена и сжимает край плаща — крупно
    this.cam = null;
    this.heroPose('touch', 0, 2);
    this.heroPose('grip', 1, 2);
    const edge = B.nicheAt(0.24, 1.6, -0.17);
    S.cut(B.nicheAt(0.78, 1.78, 0.6), edge, 30);
    this.focus(S, edge, 0.004);
    await S.wait(1.3);
    this.heroPose('clench', 1, 3);
    await S.wait(1.8);
    this.unfocus(S);
    await S.fade(true, 1.2);
    this.cam = null;
    this.starRise = false;
    this.heroClear(99);

    // --- 22. Луч проходит над ночным морем; далеко на западе, глубоко под водой, отвечает слабый золотой отблеск
    C.indoor = false;
    sea = 1;
    B.group.visible = false;
    this.star.group.visible = false;
    this.mq.show(false);
    this.nicheLamp.intensity = 0;
    sam.show(false);
    sam.lantern = null;
    this.samLantern.visible = false;
    this.lhLamp.intensity = 0;
    this.hm = { mode: 'hover', at: lh.clone().setY(floor + 0.3) };
    P.root.visible = false;
    const rc = E.ringC, toIsle = flat(_a.subVectors(E.pod, rc)).clone();
    const gc = rc.clone().addScaledVector(toIsle, -260).setY(SEA + 9);
    S.cut(gc, rc.clone().addScaledVector(toIsle, 900).setY(70), 30);
    S.hand = 0.25;
    this.glint.position.copy(rc).setY(SEA - 4);
    await S.fade(false, 1.6);
    await S.wait(1.6);
    this.glintT = 0;
    await S.wait(4.2);
    this.glintT = null;
    this.glint.visible = false;
    await S.fade(true, 1);

    // --- 23. Галерея: Адриан в костюме, ветер впервые поднимает плащ. Через море — огни города
    P.setSkin('suit');
    P.root.visible = true;
    this.heroClear(99);
    const stand = lh.clone().addScaledVector(toCity, 2.45).setY(floor);
    this.hm = { mode: 'ground', ground: () => floor, face: stand.clone().addScaledVector(toCity, 10) };
    P.pos.copy(stand);
    P.model.cape?.reset?.();
    P.capeWind = side.clone().multiplyScalar(-6).addScaledVector(toCity, -9).setY(2);
    C.score.play('c1-hope', { fade: 1 });
    const t0 = S.t;
    this.lhLamp.position.copy(lh).addScaledVector(toCity, 0.9).addScaledVector(UP, 0.4);
    this.lhLamp.intensity = 12;
    // Сбоку-сзади, с галереи перед фонарём (дальше назад фонарь — цилиндр ~1,7 м — закрывает его):
    // он справа, слева через море — огни города
    const fc = stand.clone().addScaledVector(toCity, -1.4).addScaledVector(side, 1.7).setY(floor + 2.1);
    S.cut(fc, stand.clone().addScaledVector(toCity, 3).addScaledVector(side, -0.6).setY(floor + 1.35), 46);
    S.frame(0, 0);
    S.hand = 0.25;
    // Коротко (~12 с): раскрытие из чёрного, плащ поднимается — и затемнение; тема уходит вместе с кадром
    const LEN = 9.5;
    S.move({ pos: fc.clone().addScaledVector(side, 0.2).addScaledVector(UP, 0.2), look: stand.clone().addScaledVector(toCity, 4.5).addScaledVector(side, -1.0).setY(floor + 1.3), fov: 48 }, LEN + 2.4);
    await S.fade(false, 2.2);
    await this.until(S, t0 + LEN);
    C.score.stop(2.6);
    await S.fade(true, 2.4);
    P.capeWind = null;
  },

  // ---------------------------------------------------------------- кадр за кадром
  update(C, dt, realDt) {
    const S = C.scene, P = this.P;
    if (!this.E || !this.P) return;
    if (S.on) {
      this.fn?.(dt, realDt);
      this.fn2?.(dt, realDt);
      this.fn3?.(dt, realDt);
    }
    // Лайнер, потом всё, что к нему привязано
    this.tickPlane(dt);
    if (this.phase === 'chase' && !S.on && this.pl) {
      const snd = this.chaseSnd;
      if (snd) { snd.liner?.place(1.3, this.pl.pos, this.pl.vel); snd.fireL.place(0.8, this.pl.pos, this.pl.vel); snd.fireL.crackle(1); }
      this.chaseRadio(realDt);
      this.chaseFx(dt);
      if (P.pos.distanceTo(this.pl.pos) < CATCH) this.startCatch();
    }
    const H = this.hm, L = this.liner;
    if (H && (H.mode === 'plane' || H.mode === 'nose') && this.pl) {
      if (H.mode === 'plane') {
        // Подлёт к месту в осях лайнера за dur секунд
        H.k = Math.min(1, H.k + dt / (H.dur || 1));
        const k = THREE.MathUtils.smoothstep(H.k, 0, 1);
        _a.lerpVectors(H.from, H.to, k);
        L.at(_a, P.pos);
        P.poseQ = H.q ? _q.copy(L.group.quaternion) : null;
      } else {
        // У носа, по пояс в воде, когда лайнер уже на воде; лицом к носу
        L.at(_a.set(0, 0, 20.6), P.pos);
        P.pos.y = Math.max(SEA - 1.0, Math.min(P.pos.y - 1.2, L.group.position.y - 2.4));
        _q.setFromAxisAngle(UP, this.pl.yaw + Math.PI);
        P.poseQ = _q;
        if (this.splashing) this.spray.emit(_b.copy(P.pos).setY(SEA + 0.2).add(_c.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)), _c.set((Math.random() - 0.5) * 10, 6 + Math.random() * 8, (Math.random() - 0.5) * 10), 1.3, 1.2, 4, 0.8);
      }
      P.vel.copy(this.pl.vel);
      this.syncHero();
    }
    // Брызги вдоль брюха на посадке (в меру: иначе белая стена закрывает и нос, и его)
    if (this.splashing && this.pl && this.pl.pos.y < SEA + LINER_R + 0.5 && this.pl.v > 3) {
      for (let i = 0; i < 2; i++) {
        const sd = Math.random() < 0.5 ? 1 : -1;
        L.at(_a.set(sd * (LINER_R + 0.5), -LINER_R, (Math.random() - 0.3) * 24), _b).setY(SEA + 0.3);
        _c.set(Math.cos(this.pl.yaw) * sd * 14, 8 + Math.random() * 12, -Math.sin(this.pl.yaw) * sd * 14).addScaledVector(this.pl.vel, 0.3);
        this.spray.emit(_b, _c, 1.6 + Math.random(), 2, 7 + Math.random() * 5, 0.75);
      }
    }
    // След по воде за улетающим Адрианом
    if (this.waking) {
      this.wake.push(_a.copy(P.pos).setY(SEA + 0.15), 3);
      if (Math.random() < 0.6) this.spray.emit(_a.copy(P.pos).setY(SEA + 0.2), _b.set((Math.random() - 0.5) * 4, 4 + Math.random() * 4, (Math.random() - 0.5) * 4), 1.6, 1, 4, 0.7);
    }
    // Слетевший закрылок кувыркается к морю; кусок обшивки в ладони
    if (this.flap) {
      const F = this.flap;
      F.vel.y -= 9.8 * dt;
      F.vel.multiplyScalar(Math.exp(-0.25 * dt));
      F.o.position.addScaledVector(F.vel, dt);
      F.o.rotation.x += F.spin.x * dt; F.o.rotation.y += F.spin.y * dt; F.o.rotation.z += F.spin.z * dt;
      if (F.o.position.y < SEA) { F.o.visible = false; this.flap = null; }
    }
    if (this.sheet.visible) {
      if (this.sheetIn === 'hand') {
        const b = P.model.skinned?.bone('RightHand');
        if (b) { b.getWorldPosition(this.sheet.position); b.getWorldQuaternion(this.sheet.quaternion); }
      } else if (this.sheetIn === 'fall') {
        this.sheetVel.y -= 9.8 * dt;
        this.sheet.position.addScaledVector(this.sheetVel, dt);
        this.sheet.rotation.x += dt * 3; this.sheet.rotation.z += dt * 2;
        if (this.sheet.position.y < SEA) this.sheet.visible = false;
      }
    }
    // Бинокль у Сэма
    if (this.binocOn && this.folk) {
      const sam = this.folk.sam, w = sam.w.binoc || 0;
      this.binocs.visible = sam.visible;
      if (w > 0.5) { sam.head(_a); _b.set(Math.sin(sam.yaw), 0, Math.cos(sam.yaw)); this.binocs.position.copy(_a).addScaledVector(_b, 0.12).addScaledVector(UP, -0.06); }
      else sam.bone('RightHand', this.binocs.position);
      this.binocs.rotation.set(0, sam.yaw, 0);
    }
    // Телефон в руке мальчика
    if (this.phoneIn === 'boy' && this.folk) {
      const boy = this.folk.boy;
      boy.bone('RightHand', this.phoneBody.position);
      this.phoneBody.position.addScaledVector(UP, 0.03);
      _a.copy(boy.head(_b)).sub(this.phoneBody.position);
      this.phoneBody.lookAt(_b);
      this.phoneBody.rotateX(-0.2);
    }
    if (this.screens) { this.screens.phone.update(realDt); this.screens.wall.update(realDt); }
    // Люди и пассажиры на крыльях (крыло качается с лайнером)
    if (this.folk) for (const k in this.folk) this.folk[k].update(dt);
    for (const p of this.pax || []) if (p.loc && p.state === 'actor') { L.at(_a.copy(p.loc), p.pos); }
    if (this.folk?.girl.visible && this.pl?.mode === 'float') { /* девочка стоит на крыле: крыло почти неподвижно */ }
    // Лодки к лайнеру
    for (const r of this.boatRun || []) {
      if (r.k >= 1) { r.b.position.y = SEA - 0.1 + Math.sin(S.t * 1.3 + r.dur) * 0.05; continue; }
      r.k = Math.min(1, r.k + dt / r.dur);
      const k = THREE.MathUtils.smoothstep(r.k, 0, 1);
      r.b.position.lerpVectors(r.from, r.to, k);
      _a.subVectors(r.to, r.from);
      r.b.rotation.y = Math.atan2(_a.x, _a.z);
      r.b.rotation.x = -0.06 * (1 - r.k);
      if (r.b.userData.lamp) r.b.userData.lamp.material.color.setRGB(0.25, 0.5, 1).multiplyScalar(Math.sin(S.t * 9 + r.dur) > 0 ? 3 : 0.2);
      if (Math.random() < 0.5 && r.k < 0.95) this.spray.emit(_a.copy(r.b.position).setY(SEA + 0.2), _b.set((Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3), 1.2, 0.6, 2.5, 0.6);
    }
    // Вспышки телефонов с пирса
    const fl = this.flashOn || 0;
    this.flashes.forEach((s, i) => {
      const p = this.crowd?.[i];
      if (!fl || !p || p.state !== 'actor' || !p.act?.phone) { s.visible = false; return; }
      if (Math.random() < 0.025 * fl) s.userData.t = 0.12;
      s.userData.t = Math.max(0, (s.userData.t || 0) - realDt);
      s.visible = s.userData.t > 0;
      s.position.set(p.pos.x + Math.sin(p.heading) * 0.35, p.pos.y + 1.45, p.pos.z + Math.cos(p.heading) * 0.35);
    });
    // Отблеск под водой отвечает лучу маяка: два мягких толчка
    if (this.glintT != null) {
      this.glintT += realDt;
      const t = this.glintT, k = Math.exp(-Math.pow((t - 1.6) / 0.5, 2)) + 0.6 * Math.exp(-Math.pow((t - 2.6) / 0.4, 2));
      this.glint.visible = true;
      this.glint.material.opacity = 0.55 * k;
    }
    if (this.star.group.visible) {
      if (this.starRise) { this.star.k = Math.min(1, this.star.k + realDt * 0.8); this.star.glowSize = 0.12 + 0.25 * this.star.k; }
      this.star.update(realDt);
    }
    this.base.update(dt);
    // Свет ниши — по тому, насколько открыты створки
    if (this.nicheLamp) this.nicheLamp.intensity = this.base.group.visible ? 6 * this.base.light : 0;
    this.mglow.update(dt);
    this.flock.update(dt);
    this.smoke.update(dt);
    this.flames.update(dt);
    this.spray.update(dt);
    this.wake.update(C.camera.position);
    // Позы героя: веса плавно
    const hp = this.hp;
    if (hp) {
      hp.t += dt;
      for (const n in hp.to) hp.w[n] = hp.w[n] + (hp.to[n] - (hp.w[n] || 0)) * (1 - Math.exp(-(hp.rates[n] || 3) * realDt)) || 0;
      if (P.model.overlay !== this.overlay && !C.unease?.hand) P.model.overlay = this.overlay;
    }
    if (S.on) this.cam?.(dt, realDt);
  },

  releaseExtras() {
    const people = this.C?.world.people;
    for (const p of [...(this.extras || []), ...(this.crowd || []), ...(this.pax || [])]) people?.release(p);
    this.extras = []; this.crowd = []; this.pax = [];
    this.swimmer = null;
    this.releaseWatchers();
  },
  releaseWatchers() {
    const people = this.C?.world.people;
    for (const p of this.watchers || []) people?.release(p);
    this.watchers = [];
  },

  // Глава пройдена (или пропущена): ночь у маяка, герой в костюме на галерее — дальше свободный полёт
  finish(played) {
    const C = this.C;
    if (!C || C.chapter?.run !== this) return;
    this.cleanup(true);
    C.score.stop(played ? 4 : 0.5);
    C.complete();
  },

  cleanup(done = false) {
    const C = this.C, P = this.P;
    this.phase = 'done';
    this.fn = this.fn2 = this.fn3 = this.cam = null;
    this.hm = null;
    this.splashing = this.waking = false;
    this.flashOn = 0;
    this.glintT = null;
    this.descend = null;
    this.binocOn = false;
    this.phoneIn = null;
    this.binocView(false);
    this.stopLoops(0.5);
    this.chaseSnd = null;
    for (const b of this.bits || []) b.o.visible = false;
    if (this.liner) this.liner.flare = 0;
    this.sfx?.stopAll(0.5);
    C.scene.clearRadio();
    this.releaseExtras();
    if (this.folk) { this.folk.sam.lantern = null; this.resetAll(); }
    const env = C.env;
    if (this.envWas) {
      // Пройдена — ночь у острова и время идёт; прервана — как было
      if (!done) { env.hour = this.envWas.hour; env.weatherIndex = this.envWas.weather; }
      env.timeScale = this.envWas.timeScale;
      env.nextLightning = this.envWas.nextLightning;
      env.envDirty = true;
      env.applyAtmosphere();
      this.envWas = null;
    }
    C.lights.release();
    if (this.beamHook) { for (const m of this.beamHook) delete m.onBeforeRender; this.beamHook = null; }
    // После главы — облик, выбранный в меню паузы (по умолчанию костюм с плащом)
    P.setSkin(P.wardrobe);
    P.capeWind = null;
    P.knockT = 0;
    P.landT = 0;
    if (P.model.overlay === this.overlay) P.model.overlay = null;
    P.poseQ = null;
    P.faceAt = null;
    P.root.visible = true;
    if (P.driven === this.drive) P.driven = null;
    if (done) {
      // На галерее маяка, ночью
      const lh = C.world.island?.places?.lhTop;
      if (lh) {
        const toCity = flat(_a.set(2400 - lh.x, 0, 1400 - lh.z)).clone();
        P.pos.copy(lh).addScaledVector(toCity, 2.4).setY(lh.y - 1.5);
        C.camRig.yaw = Math.atan2(-toCity.x, -toCity.z);
        C.camRig.pitch = -0.08;
      }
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
