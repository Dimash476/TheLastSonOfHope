import * as THREE from 'three';
import { ALL_BODIES, XARRON_ORIGIN } from '../world/bodies.js';
import { XARRON_GATE } from '../world/portal.js';
import { WORLD } from '../config.js';
import { islandHeight, isleShoreAt, isleToWorld, groundHeight, GIANT } from '../world/layout.js';
import { Ship, VeirStar, Baby, Pod, Trail, Lightning, Flare, Streaks, glowSprite } from './props.js';
import { Beam, Shock, Shards, OldGate, Cabin, MountainGlow } from './fx.js';
import { Stage } from './stage.js';
import { makeCast, Puppet, makeBlanket } from './actors.js';

// Пролог «Ночь перед присягой» (docs/story.md, раздел 5). Сцена целиком, управления нет, ЛКМ пропускает.
//  I.   Тарвэн, ночь: глашатай над чёрным экраном, Ксаррон с орбиты и восход Вэлкара, спуск сквозь облака
//       к Залу Домов, казарма (Ксарг укрывает дочь), комната Илиры (карты звёзд гаснут, разговор через дверь,
//       звезда дома — сыну), окно и прыжок.
//  II.  Побег: полёт над городом, док Верфей и Дэрра у рычага, тревога, звезда Вэйр гаснет, «Спи».
//  III. Погоня: корабль сквозь облака, Ксарг за ним; орбита, разговор, Врата раскрываются, выстрел, кольцо.
//  IV.  Земля, гроза: древнее кольцо у Райского острова просыпается, кабина и колыбельная, капсула в прибой,
//       последний разговор, семя «ищейки» в горе, «Сила — это долг», гибель Врат; Ксарг по ту сторону.
//  V.   Берег, рассвет: Сэм, капсула, «Арэн» — «Адриан?..», кран вверх, название, «Двадцать лет спустя».
// Части I–II и облака части III — на площадке (stage.js: ночной Тарвэн, комната, казарма, док),
// орбита Ксаррона и Земля — в мире. Люди — actors.js (модель героя Filip с лицами persona.js), Ксарг — Puppet.
// Музыка — score.js (реплики pro-*), монтаж режет по их меткам (marks).

const UP = new THREE.Vector3(0, 1, 0);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const SEA = WORLD.waterLevel ?? -1.5;
const XARRON = ALL_BODIES.find((b) => b.id === 'xarron');
const CUES = ['pro-herald', 'pro-velkar', 'pro-barracks', 'pro-room', 'pro-leap', 'pro-escape', 'pro-sleep', 'pro-chase', 'pro-shot',
  'pro-gate', 'pro-storm', 'pro-lullaby', 'pro-seed', 'pro-duty', 'pro-after', 'pro-shore', 'title'];
const GATE_HIT = 4;   // с: удар в pro-gate
// Ламп сюжета сразу (lights.js): в мире, на площадке, прожекторов на площадке
const WORLD_LAMPS = 12, STAGE_LAMPS = 12, STAGE_SPOTS = 5;

// Точка берега острова под углом phi (out > 0 — в море): точка на уровне моря и нормаль к морю
function shoreAt(phi, out = 0) {
  const s = isleShoreAt(phi, out);
  const [x, z] = isleToWorld(s.u, s.v), [x2, z2] = isleToWorld(s.u + s.nu, s.v + s.nv);
  return { p: V(x, SEA, z), n: V(x2 - x, 0, z2 - z).normalize() };
}
const landY = (x, z) => Math.max(SEA + 0.2, islandHeight(x, z) ?? SEA);

// Поворот тела в полёте: макушка — по ходу, лицо — к земле
function flyQ(dir, out) {
  _y.copy(dir).normalize();
  _z.set(0, -1, 0).addScaledVector(_y, _y.y);
  if (_z.lengthSq() < 0.02) _z.set(0, 0, 1);
  _z.normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

// Точка в осях человека (по рысканию): dx — влево от него, dz — вперёд
function rel(out, A, dx, dy, dz) {
  const s = Math.sin(A.yaw), c = Math.cos(A.yaw);
  return out.set(A.pos.x + dx * c + dz * s, A.pos.y + dy, A.pos.z - dx * s + dz * c);
}

// Где кисть или голова куклы Ксарга сейчас (матрицы — с прошлого кадра, тело — сейчас)
function kinBone(X, name, out) {
  const b = X.model.skinned?.byName?.[name]?.bone;
  if (!b) return out.copy(X.c);
  b.getWorldPosition(out).sub(X.root.getWorldPosition(_e));
  return out.add(X.root.position);
}

export default {
  async start(C) {
    const S = C.scene, P = C.player, W = C.world;
    // Запуск, который сменили (стоп и новый старт) пока грузилось, дальше не идёт
    const gen = this.gen = (this.gen || 0) + 1, stale = () => this.gen !== gen || C.chapter?.run !== this;
    this.C = C;
    this.sfx = C.sfx;
    this.fn = null;
    this.cam = null;
    this.loops = [];
    const scn = C.root;
    // Реквизит мира (создаётся один раз)
    this.ship ||= new Ship(scn);
    this.pod ||= new Pod(scn);
    this.shipTrail ||= new Trail(scn, new THREE.Color(0.5, 0.66, 1.0), 1.6, 36);
    this.fireTrail ||= new Trail(scn, new THREE.Color(1.0, 0.42, 0.1), 1.3, 48);
    this.smokeTrail ||= new Trail(scn, new THREE.Color(0.12, 0.1, 0.09), 3.5, 60);
    this.xTrail ||= new Trail(scn, new THREE.Color(0.55, 0.16, 0.06), 0.7, 60);
    this.seedTrail ||= new Trail(scn, new THREE.Color(1.0, 0.15, 0.05), 0.5, 80);
    this.eyeBeam ||= new Beam(scn);
    this.shock ||= new Shock(scn);
    this.shards ||= new Shards(this.ship.group, 90, 0xffb060, 0.3);
    this.sparks ||= new Shards(this.ship.group, 120, 0xffe0a0, 0.12);
    this.sparks.life = 0.7;
    this.lightning ||= new Lightning(scn);
    this.flare ||= new Flare(scn);
    this.streaks ||= new Streaks(scn);
    this.cabin ||= new Cabin();
    if (!this.cabin.group.parent) { this.ship.group.add(this.cabin.group); this.cabin.group.position.set(0, -0.9, -1.5); }
    // Земля: где упадёт капсула, где проснётся кольцо, где гора примет семя
    if (!this.E) {
      const pod = shoreAt(2.85, 3), sea = pod.n.clone(), along = V(0, 0, 0).crossVectors(UP, sea).normalize();
      const ringC = pod.p.clone().addScaledVector(sea, 1050).addScaledVector(along, 650).setY(-45);
      const ringN = pod.p.clone().sub(ringC).setY(0).normalize();
      const gDir = V(GIANT.x, 0, GIANT.z).sub(ringC).setY(0).normalize();
      const mt = V(GIANT.x, 0, GIANT.z).addScaledVector(gDir, -3800);
      mt.y = groundHeight(mt.x, mt.z) + 60;
      this.E = { pod: pod.p.clone().setY(SEA + 0.35), sea, along, ringC, ringN, mt };
    }
    this.ring ||= new OldGate(scn, { c: this.E.ringC, n: this.E.ringN, r: 280 });
    this.mglow ||= new MountainGlow(scn, this.E.mt);
    this.seedS ||= glowSprite(new THREE.Color(1.0, 0.18, 0.06), 1, { soft: 0.2 });
    if (!this.seedS.parent) { this.seedS.visible = false; scn.add(this.seedS); }
    this.xGate = W.wormhole?.xGate;
    // Камера пролога побывает у Ксаррона: это не «свой полёт» героя, путь через дыру в Симуляторе не открывается
    if (this.flownWas === undefined) this.flownWas = W.wormhole?.flown;
    C.score.prepare(CUES);
    P.root.visible = false;
    P.vel.set(0, 0, 0);
    this.hold = () => { P.vel.set(0, 0, 0); P.grounded = false; P.falling = false; };
    P.driven = this.hold;
    // Чёрный экран сразу: площадка, люди и Ксарг собираются под ним
    const fade = document.getElementById('story-fade');
    fade.style.transition = 'none';
    fade.classList.remove('white');
    fade.classList.add('on');
    await new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); });
    if (stale()) return;
    this.st ||= new Stage();
    this.st.build();
    const shim = await C.kinShim();
    if (stale()) return;
    this.xarg ||= new Puppet(shim);
    this.cast ||= await makeCast(this.st.scene);
    if (stale()) return;
    // Младенец и звезда дома Вэйр: звезда сперва на груди Илиры
    this.baby ||= new Baby();
    this.star ||= new VeirStar(0.045);
    this.star.lightK = 0.12;
    this.star.glowSize = 0.12;
    this.blanket ||= makeBlanket();
    this.crystal ||= glowSprite(new THREE.Color(1.0, 0.16, 0.05), 0.35, { soft: 0.2 });
    this.resetPeople();
    // Свет — постоянным числом ламп (иначе склейки пересобирают шейдеры), всё собирается тут, под чёрным
    const lamps = [];
    for (const r of [this.st.scene, this.ship.group, this.pod.group, this.lightning.light, this.ring.light]) r.traverse((o) => { if (o.isPointLight || o.isSpotLight) lamps.push(o); });
    C.lights.attach([{ scene: scn, point: WORLD_LAMPS, spot: 0 }, { scene: this.st.scene, point: STAGE_LAMPS, spot: STAGE_SPOTS }], lamps);
    const warm = [[scn], [this.st.scene], [this.xarg.root, scn], [this.star.group, scn], [this.baby.group, scn], [this.blanket, scn]];
    for (const k in this.cast) { const A = this.cast[k]; warm.push([A.group, scn]); if (A.lantern) warm.push([A.lantern, scn]); }
    await Promise.race([C.warm(warm), new Promise((r) => setTimeout(r, 8000))]);
    if (stale()) return;

    const ok = await S.play(async (S) => {
      S.el.fade.style.transition = 'none';
      S.el.fade.classList.remove('white');
      S.el.fade.classList.add('on');
      S.setGrade('tarven', 0);
      await Promise.race([C.score.prepare(CUES.slice(0, 2)), S.wait(4)]);
      await this.partNight(S);
      await this.partRoom(S);
      await this.partEscape(S);
      await this.partChase(S);
      await this.partEarth(S);
      await this.partShore(S);
      await this.partTitle(S);
    });
    this.finish(ok);
  },

  // Все люди — на площадку, спрятаны, без поз; младенец — с Илирой, звезда — на её груди
  resetPeople() {
    const st = this.st, c = this.cast;
    for (const k in c) { const A = c[k]; A.into(st.scene); A.show(false); A.clearPoses(99); A.q = null; A.look = null; A.go = null; A.holding = null; A.capeOn = true; A.ground = null; A.wind.set(0, 0, 0); A.vel.set(0, 0, 0); }
    if (c.sam.lantern) c.sam.lantern.visible = false;
    if (this.star.group.parent !== st.scene) st.scene.add(this.star.group);
    this.baby.star = null;
    this.starAt = 'chest';
    this.star.flare = 0;
    this.star.k = 1;
    st.scene.add(this.baby.group);
    this.baby.group.visible = false;
    this.baby.eyes(false);
    st.scene.add(this.blanket);
    this.blanket.visible = false;
    st.scene.add(this.xarg.root);
    this.xarg.root.visible = false;
    this.xarg.clearPoses(99);
    this.xarg.poseQ = null;
    this.xarg.rage(0.2);
    for (const l of [this.xarg.rim, this.xarg.key, this.xarg.eyeLight]) l.intensity = 0;
    st.setVeyr(true);
    st.mapsLeft(5);
    st.dock.open = 0;
    for (const L of st.dock.lights) L.sp.intensity = 0;
    st.clouds.visible = false;
  },

  // Ждать до момента t сцены (секунды с её начала)
  until(S, t) { return S.wait(Math.max(0, t - S.t)); },

  // Фокус на точке: размыть фон в крупном плане
  focus(S, p, aperture = 0.0025) { S.focus.on = true; S.focus.dist = S.shot.pos.distanceTo(p); S.focus.aperture = aperture; },
  unfocus(S) { S.focus.on = false; },

  // Кадр в осях человека: камера (dx, dy, dz), взгляд (lx, ly, lz)
  shotOn(S, A, d, l, fov, cut = true) {
    rel(_a, A, d[0], d[1], d[2]);
    rel(_b, A, l[0], l[1], l[2]);
    if (cut) S.cut(_a, _b, fov);
    else { S.shot.pos.copy(_a); S.shot.look.copy(_b); S.shot.fov = fov; }
  },

  stopLoops(fade = 0.6) { for (const L of this.loops) L.stop(fade); this.loops = []; },

  // ================================================================ I. Тарвэн, ночь
  async partNight(S) {
    const C = this.C, P = C.player, st = this.st, sfx = this.sfx, X = XARRON, c = this.cast;
    // --- 0. Чёрный экран: колокол Арены и глашатай. Под чёрным — уже орбита Ксаррона
    const sun = _a.copy(XARRON_ORIGIN).sub(X.c).normalize().clone();
    const side = _b.crossVectors(sun, UP).normalize().clone();
    const camA = X.c.clone().addScaledVector(sun, -X.r * 4.3).addScaledVector(UP, X.r * 0.5).addScaledVector(side, X.r * 0.45);
    const camA2 = X.c.clone().addScaledVector(sun, -X.r * 3.6).addScaledVector(UP, X.r * 0.98).addScaledVector(side, X.r * 0.8);
    const lookA = X.c.clone().addScaledVector(side, -X.r * 0.5).addScaledVector(UP, X.r * 0.3);
    if (this.xGate) { this.xGate.open = 0; this.xGate.k = 0; }
    C.setStage(null);
    P.pos.copy(camA);
    S.cut(camA, lookA, 40);
    S.hand = 0.25;
    S.frame(0, 0);
    // Блик Вэлкара: гаснет, пока звезда за планетой
    const starK = () => {
      _c.subVectors(XARRON_ORIGIN, S.out.pos);
      const L = _c.length(); _c.divideScalar(L);
      _d.subVectors(X.c, S.out.pos);
      const t = _d.dot(_c);
      if (t < 0 || t > L) return 1;
      const miss = _d.addScaledVector(_c, -t).length();
      return THREE.MathUtils.smoothstep(miss, X.r * 0.98, X.r * 1.06);
    };
    this.fn = () => { P.pos.copy(S.shot.pos); this.flare.update(C.camera, XARRON_ORIGIN, starK() * 0.9, S.out.pos); };
    C.score.play('pro-herald', { fade: 0.05, catchUp: true });
    const t0 = S.t, MH = C.score.marks('pro-herald');
    await this.until(S, t0 + MH.herald);
    // После долгого чёрного глаз ещё не готов: реплики дольше обычного и с паузой между ними (встык их не успевали прочесть)
    await S.say('ГЛАШАТАЙ СОВЕТА', 'Слушай, Тарвэн. На рассвете дом Вэйр приведёт сына к Кругу клятвы.', 7.5);
    S.hideSub();
    await S.wait(1.2);
    await S.say('ГЛАШАТАЙ СОВЕТА', 'Ребёнок поклянётся силой служить Ксаррону. И поднимет руку на любого, на кого Ксаррон укажет.', 9);
    S.hideSub();

    // --- 1. Ксаррон с орбиты: рамка раскрыта, из-за края планеты встаёт Вэлкар (метка star)
    C.score.play('pro-velkar', { fade: 1.5 });
    const t1 = S.t, MV = C.score.marks('pro-velkar');
    S.setGrade('xarron', 0);
    S.move({ pos: camA2, look: lookA, fov: 36 }, MV.descent + 1);
    await S.fade(false, 3);
    await this.until(S, t1 + MV.star - 2);
    await S.card('ДВАДЦАТЬ ЛЕТ НАЗАД', 'Ксаррон', 5.5);
    await this.until(S, t1 + MV.descent - 0.8);
    await S.fade(true, 0.8);

    // --- 2. Спуск сквозь облака к Тарвэну: рамка возвращается
    this.flare.update(C.camera, XARRON_ORIGIN, 0);
    C.setStage(st);
    S.setGrade('tarven', 0);
    S.frame(1, 2.5);
    st.clouds.visible = true;
    st.cloudU.uK.value = 1;
    const T = st.veyrTower, top = V(T.x, T.sh + 8, T.z);
    const dIn = V(T.x, 0, T.z).normalize();
    const d0 = top.clone().addScaledVector(dIn, 2400).setY(3400), d1 = top.clone().addScaledVector(dIn, 900).setY(T.sh + 260);
    this.fn = null;
    S.cut(d0, V(0, 300, 0), 52);
    S.hand = 0.35;
    S.fade(false, 1.2);
    await S.move({ pos: d1, look: top, fov: 44 }, 9);
    st.clouds.visible = false;
    // Камера находит башню Вэйр: её золотую звезду
    S.cut(top.clone().addScaledVector(dIn, 260).add(V(60, 40, 0)), top, 30);
    S.hand = 0.3;
    S.move({ pos: top.clone().addScaledVector(dIn, 150).add(V(30, 10, 0)), look: top, fov: 24 }, 6);
    await S.wait(4.2);
    // Внизу, на Арене, слуги зажигают огни у Круга клятвы
    const A = st.arena.c;
    st.lightArena(5);
    const aFrom = A.clone().add(V(180, 120, 160));
    S.cut(aFrom, A.clone().setY(8), 34);
    S.hand = 0.4;
    S.move({ pos: A.clone().add(V(150, 80, 120)), look: A.clone().setY(4), fov: 32 }, 7);
    await this.until(S, t1 + 42 - 0.4);

    // --- 3. Казарма гвардии
    await this.partBarracks(S);
  },

  async partBarracks(S) {
    const C = this.C, st = this.st, c = this.cast, X = this.xarg, B = st.barracks;
    const sa = c.sairen, gd = c.guard;
    // Сайрен спит на боку, под отцовским плащом
    sa.show(true);
    sa.q = B.g.quaternion.clone().multiply(_q.setFromAxisAngle(V(0, 0, 1), -Math.PI / 2)).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2));
    sa.put(st.barAt(-2.3, 0.72, -1.92));
    sa.capeOn = false;
    sa.pose('sleep', 1, 99);
    // Плащ-одеяло: в руках Ксарга над кроватью, опускается на неё
    const blk = this.blanket;
    blk.visible = true;
    blk.quaternion.copy(B.g.quaternion);
    const bRest = st.barAt(-2.25, 0.68, -2.3), bUp = st.barAt(-1.9, 1.25, -2.3);
    blk.position.copy(bUp);
    X.root.visible = true;
    X.stand(st.barAt(-1.05, 0, -2.4), _a.copy(st.barAt(-2.2, 0, -2.4)).sub(st.barAt(-1.05, 0, -2.4)), true);
    X.pose('tuck', 1, 99);
    X.rage(0.12);
    X.key.intensity = 6;
    X.rim.intensity = 10;
    gd.show(true);
    gd.put(st.barAt(2.5, 0, -5.9), st.barAt(-1, 0, -2.4));
    C.score.play('pro-barracks', { fade: 1.2 });
    const t0 = S.t, M = C.score.marks('pro-barracks');
    // Полутьма: от двери на кровать
    S.cut(st.barAt(2.3, 1.85, -5.0), st.barAt(-1.7, 0.8, -2.4), 42);
    S.hand = 0.12;
    S.fade(false, 1.2);
    let bk = 0;
    this.fn = (dt) => { bk = Math.min(1, bk + dt / 3.2); blk.position.lerpVectors(bUp, bRest, THREE.MathUtils.smoothstep(bk, 0, 1)); };
    await S.wait(3.4);
    // Крупно: его руки, её лицо
    S.cut(st.barAt(-0.85, 1.2, -3.4), st.barAt(-2.25, 0.78, -2.95), 30);
    this.focus(S, st.barAt(-2.25, 0.78, -3.0));
    await S.wait(3.2);
    this.unfocus(S);
    X.clearPoses(1.6);
    // Вестовой у двери: от изголовья, мимо Ксарга (он оборачивается на голос)
    X.lookAtPoint(st.barAt(2.5, 1.6, -5.9));
    S.cut(st.barAt(-2.1, 1.75, -0.8), st.barAt(2.4, 1.5, -5.8), 38);
    S.hand = 0.2;
    await S.say('ВЕСТОВОЙ', 'Капитан. Совет велит стеречь дом Вэйр до рассвета. Лично.', 4.6);
    // Он смотрит на дочь, потом в окно: там золотом горит звезда Вэйр. Тема Ксарга — на метке xarg
    X.place(X.pos, _a.copy(st.barAt(1.2, 0, 2)).sub(X.pos));
    X.faceTarget = false;
    await this.until(S, t0 + M.xarg - 0.6);
    gd.show(false);
    X.place(st.barAt(0.7, 0, -1.7), _a.subVectors(st.barAt(1.2, 0, 2), st.barAt(0.7, 0, -1.7)));
    S.cut(st.barAt(-0.1, 1.72, -4.4), st.barAt(1.25, 1.55, 2), 36);
    S.hand = 0.15;
    await S.wait(4.5);
    // Его лицо в свете из окна
    S.cut(st.barAt(1.2, 1.7, -0.55), _a.copy(X.c).addScaledVector(UP, 0.65), 30);
    this.focus(S, _b.copy(X.c).addScaledVector(UP, 0.65));
    await S.wait(3.4);
    this.unfocus(S);
    await this.until(S, t0 + 22);
    await S.fade(true, 1.4);
    this.fn = null;
    X.root.visible = false;
  },

  // ================================================================ комната Илиры
  async partRoom(S) {
    const C = this.C, st = this.st, c = this.cast, il = c.ilira, sfx = this.sfx, R = st.room, baby = this.baby;
    C.score.play('pro-room', { fade: 1.5 });
    const t0 = S.t, M = C.score.marks('pro-room');
    S.setGrade('veir', 0);
    il.show(true);
    il.put(st.roomAt(0.35, 0, -1.25), st.roomAt(0.35, 0, 10));
    baby.group.visible = true;
    il.holding = baby.group;
    il.pose('cradle', 1, 99);
    il.pose('rock', 1, 99);
    this.starAt = 'chest';
    // Штатив: она спиной к нам, огромное окно, за ним город и Вэлкар
    S.cut(st.roomAt(1.6, 1.62, -7.8), st.roomAt(0.15, 1.6, 3), 40);
    S.hand = 0.04;
    await S.fade(false, 2.2);
    await S.wait(5);
    // Профиль: она смотрит на сына
    this.shotOn(S, il, [0.95, 1.72, 1.35], [0.05, 1.42, 0.12], 34);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.45));
    await S.wait(5.5);
    // Карты звёзд над столом: она касается их, и они гаснут одна за другой
    il.walkTo(st.roomAt(-2.1, 0, -1.75), 0.9);
    il.look = st.roomAt(-2.4, 1.3, -2.9);
    S.cut(st.roomAt(-0.6, 1.5, -0.9), st.roomAt(-2.4, 1.35, -2.9), 34);
    this.unfocus(S);
    await S.wait(2.6);
    il.pose('rock', 0, 2);
    il.pose('palm', 0.45, 2);
    S.cut(st.roomAt(-1.55, 1.42, -1.55), st.roomAt(-2.55, 1.38, -2.95), 30);
    this.focus(S, st.roomAt(-2.55, 1.38, -2.95), 0.004);
    for (let k = 4; k >= 0; k--) { st.mapsLeft(k); await S.wait(0.85); }
    il.pose('palm', 0, 2);
    il.pose('rock', 1, 1.5);
    this.unfocus(S);
    // --- Стук: шаги, три удара. Голос Ксарга через дверь
    await this.until(S, t0 + M.knock);
    sfx.knock(1, 3);
    il.look = st.roomAt(2.6, 1.6, -8.8);
    S.cut(st.roomAt(-3.1, 1.62, -3.6), st.roomAt(2.6, 1.45, -8.8), 36);
    S.hand = 0.1;
    await S.wait(1.4);
    await S.say('КСАРГ', 'Илира. Это я.', 2.6);
    this.shotOn(S, il, [-0.55, 1.6, 1.3], [0, 1.55, 0], 30);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.55));
    await S.say('ИЛИРА', 'Знаю. Совет прислал тебя, потому что мне ты не солжёшь.', 4.6);
    // Дверь крупно: нить света по шву, за ней тень
    S.cut(st.roomAt(1.2, 1.55, -6.6), st.roomAt(2.6, 1.4, -8.8), 30);
    this.unfocus(S);
    await S.say('КСАРГ', 'Завтра я встану рядом с тобой в Круге. Как тогда.', 4);
    this.shotOn(S, il, [-0.55, 1.6, 1.3], [0, 1.5, 0], 28);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.55));
    await S.say('ИЛИРА', 'Ты встанешь рядом с ним, Ксарг. А однажды укажешь ему, кого убить.', 4.8);
    S.cut(st.roomAt(1.2, 1.55, -6.6), st.roomAt(2.6, 1.4, -8.8), 30);
    this.unfocus(S);
    await S.wait(1.2);
    await S.say('КСАРГ', 'Таков Ксаррон.', 2.4);
    this.shotOn(S, il, [-0.45, 1.58, 1.05], [0, 1.5, 0], 26);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.55));
    await S.say('ИЛИРА', 'Таким его сделали мы.', 3);
    // --- Звезда дома: снимает с груди и кладёт на пелёнку сыну, звезда вспыхивает (метка star)
    il.look = null;
    await this.until(S, t0 + M.star - 2.2);
    this.shotOn(S, il, [0.5, 2.0, -0.5], [0, 1.15, 0.3], 30);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.2), 0.004);
    S.hand = 0.12;
    il.pose('rock', 0, 2);
    il.pose('present', 0.7, 2.5);
    this.starMove = 0;
    this.starAt = 'move';
    await this.until(S, t0 + M.star);
    il.pose('present', 0, 2);
    this.starAt = 'baby';
    baby.setStar(this.star);
    this.star.flare = 1;
    S.snap(-4, 6);
    await S.wait(2.4);
    S.snap(0, 2);
    await S.say('ИЛИРА', 'Арэн. Пора.', 3);
    il.pose('rock', 0, 2);
    // --- К окну
    il.walkTo(st.roomAt(0, 0, -0.55), 1.0);
    il.look = st.roomAt(0, 1.6, 20);
    S.cut(st.roomAt(2.4, 1.4, -5.2), st.roomAt(0.2, 1.4, 1), 38);
    this.unfocus(S);
    S.hand = 0.08;
    await this.until(S, t0 + M.star + 10.5);
  },

  // ================================================================ II. Побег
  async partEscape(S) {
    const C = this.C, st = this.st, c = this.cast, il = c.ilira, sfx = this.sfx, R = st.room, X = this.xarg;
    // --- 5. Окно: кадр-«картина» — она на подоконнике на фоне Вэлкара, ветер рвёт плащ
    C.score.play('pro-leap', { fade: 0.6 });
    const tL = S.t, ML = C.score.marks('pro-leap');
    const draft = sfx.draft();
    this.loops.push(draft);
    draft.place(0.6);
    il.go = null;
    il.put(st.roomAt(0, R.SILL, 0.25), st.roomAt(0, R.SILL, 20));
    il.wind.copy(R.n).multiplyScalar(-9).add(V(0, 2, 0));
    const vd = st.velDir;
    const herC = st.roomAt(0, R.SILL + 1.3, 0.25);
    S.cut(herC.clone().addScaledVector(V(vd.x, 0, vd.z).normalize(), -7).setY(herC.y - 0.5), herC.clone().addScaledVector(vd, 50), 30);
    S.hand = 0.05;
    S.ramp(0.3, 1.6, 4, 2);
    await this.until(S, tL + ML.leap);
    // Шаг вниз: падает вдоль башни
    const n = R.n.clone(), out = new THREE.Vector3(), vel = n.clone().multiplyScalar(1.6);
    const pos = il.pos.clone();
    const dock = st.dock.g.position.clone();
    let ft = 0;
    il.capeOn = true;
    this.fn = (dt) => {
      ft += dt;
      if (ft < 1.5) {
        vel.y -= 9.8 * dt;
        il.pose('fly', THREE.MathUtils.smoothstep(ft, 0.4, 1.5), 99);
        flyQ(_a.copy(vel).normalize().lerp(UP, Math.max(0, 1 - ft * 1.2)).normalize(), il.q ||= new THREE.Quaternion());
      } else {
        // Выход в полёт: к доку над крышами, плавной дугой
        _a.subVectors(dock, pos).setY(0).normalize().multiplyScalar(150);
        _a.y = (340 - pos.y) * 0.6;
        vel.lerp(_a, 1 - Math.exp(-1.1 * dt));
        flyQ(vel, il.q);
        il.pose('fly', 1, 99);
      }
      pos.addScaledVector(vel, dt);
      il.pos.copy(pos);
      il.vel.copy(vel);
      il.wind.set(0, 0, 0);
      draft.place(Math.max(0, 0.6 - ft * 0.4));
    };
    // С карниза снизу: она проносится мимо камеры
    S.cut(st.roomAt(2.6, -24, 9), st.roomAt(0, 0.6, 0.8), 42);
    S.hand = 0.5;
    await S.wait(1.25);
    sfx.flyby(0.7, 1, 1.2);
    // --- 6. Над Тарвэном: сбоку, длинный фокус; огни города, мосты
    this.cam = () => {
      _a.copy(vel).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(il.pos).addScaledVector(_b, 42).addScaledVector(_a, -14).addScaledVector(UP, 4);
      S.shot.look.copy(il.pos).addScaledVector(_a, 2);
      S.shot.fov = 20;
    };
    S.hand = 0.9;
    await S.wait(4.5);
    // Пролёт над камерой у крыш
    this.cam = null;
    _a.copy(vel).setY(0).normalize();
    const ahead = il.pos.clone().addScaledVector(_a, 140).addScaledVector(UP, -10).addScaledVector(_b.crossVectors(_a, UP).normalize(), 6);
    S.cut(ahead, il.pos, 50);
    this.cam = () => { S.shot.look.lerp(il.pos, 0.25); };
    await S.wait(1.4);
    sfx.flyby(1, -1, 1.5);
    await S.wait(1.6);
    this.cam = null;
    this.fn = null;

    // --- 7. Верфи: тёмный док, корабль астрографов, у зажимов — Дэрра
    C.score.play('pro-escape', { fade: 0.8 });
    const tE = S.t, ME = C.score.marks('pro-escape');
    const D = st.dock, de = c.derra, ship = this.ship;
    st.scene.add(ship.group);
    ship.group.visible = true;
    ship.burn(0, 0);
    ship.thrust = 0;
    ship.light.intensity = 30;
    ship.fill.intensity = 0;
    const shipAt = st.dockAt(0, 6.2, 0);
    ship.place(shipAt, D.nose, 0);
    de.show(true);
    de.put(st.dockAt(12.7, 1, -16.2), st.dockAt(-4, 1, -20));
    // Илира садится в доке: сверху, на колено
    const land = st.dockAt(-4, 1, -20), from = st.dockAt(-14, 34, -52);
    il.q = null;
    il.yaw = Math.atan2(land.x - from.x, land.z - from.z);
    il.pos.copy(from);
    il.clearPoses(99);
    il.pose('cradle', 1, 99);
    il.pose('fly', 1, 99);
    let lt = 0;
    this.fn = (dt) => {
      lt += dt;
      const k = Math.min(1, lt / 2.2);
      il.pos.lerpVectors(from, land, 1 - (1 - k) * (1 - k));
      if (k > 0.55) { il.pose('fly', 0, 6); il.pose('kneel', 1, 8); }
      if (k >= 1 && lt > 2.9) il.pose('kneel', 0, 2);
    };
    S.cut(st.dockAt(-15, 6.5, -36), st.dockAt(1, 4, -8), 44);
    S.hand = 0.35;
    await S.wait(2.4);
    sfx.step(1, land);
    await S.wait(1.4);
    de.look = _a.copy(il.pos).setY(il.pos.y + 1.6).clone();
    il.look = _b.copy(de.pos).setY(de.pos.y + 1.4).clone();
    il.face(de.pos);
    // Дэрра: юная, в робе; из-за плеча Илиры
    this.shotOn(S, il, [-0.7, 1.75, -1.6], [0, 1.4, 12], 30);
    await S.say('ДЭРРА', 'Дом Вэйр кормил нас двадцать лет. Сегодня — наша очередь.', 4.4);
    this.shotOn(S, il, [0.6, 1.6, 1.9], [0, 1.5, 0], 30);
    this.focus(S, _a.copy(il.pos).setY(il.pos.y + 1.55));
    await S.say('ИЛИРА', 'Уходи, пока не увидели.', 2.8);
    this.unfocus(S);
    // Рычаг (метка lever): Дэрра рвёт его всем телом, зажимы отходят
    de.face(D.lever.getWorldPosition(_a));
    de.look = null;
    de.pose('lever', 1, 4);
    this.shotOn(S, de, [-1.6, 1.5, 1.8], [0.2, 1.3, 0.5], 32);
    await this.until(S, tE + ME.lever - 0.5);
    de.pose('pull', 1, 7);
    il.walkTo(st.dockAt(-2.5, 1, -8), 1.6);
    await S.wait(0.5);
    sfx.clamps(1, st.dockAt(0, 6, 0));
    let ok = 0;
    this.fn = (dt) => { ok = Math.min(1, ok + dt / 1.4); D.open = THREE.MathUtils.smoothstep(ok, 0, 1); };
    await S.wait(1.3);
    // Корабль поднимается: свет двигателей заливает док, Дэрра закрывает глаза рукой
    il.show(false);
    il.holding = null;
    this.baby.group.visible = false;
    const eng = sfx.engine();
    this.loops.push(eng);
    let up = 0;
    this.fn = (dt) => {
      up += dt;
      const k = THREE.MathUtils.smoothstep(up, 0.4, 6);
      ship.thrust = Math.min(1, up * 0.5);
      ship.light.intensity = 30 + 520 * Math.min(1, up * 0.6);
      ship.place(_a.copy(shipAt).addScaledVector(UP, k * k * 120), D.nose, Math.sin(up * 1.3) * 0.03);
      for (const L of D.lights) L.sp.intensity = Math.min(1, up) * 22;
      eng.place(0.4 + 0.5 * Math.min(1, up * 0.4), ship.group.position);
    };
    de.pose('pull', 0, 3);
    de.pose('lever', 0, 3);
    de.look = _a.copy(shipAt).clone();
    de.face(shipAt);
    S.cut(st.dockAt(9, 1.4, -24), st.dockAt(0, 9, 0), 46);
    S.hand = 0.6;
    await S.wait(1.4);
    de.pose('shade', 1, 4);
    await S.wait(2.2);
    this.shotOn(S, de, [0.7, 1.55, 1.4], [0, 1.45, 0], 30);
    this.focus(S, _a.copy(de.pos).setY(de.pos.y + 1.45));
    await S.wait(2.6);
    this.unfocus(S);
    // --- 8. Тревога: сирены над Тарвэном (метка alarm), Совет велит погасить башню
    await this.until(S, tE + ME.alarm - 0.3);
    this.fn = null;
    eng.stop(1);
    ship.group.visible = false;
    de.show(false);
    const siren = sfx.siren();
    this.loops.push(siren);
    siren.place(0.8);
    const T = st.veyrTower, top = V(T.x, T.sh + 8, T.z);
    const wide = V(T.x, 0, T.z).normalize().multiplyScalar(-900).add(V(T.x, 0, T.z)).setY(T.sh * 0.55);
    wide.add(V(0, 0, 0).crossVectors(UP, V(T.x, 0, T.z).normalize()).multiplyScalar(500));
    S.cut(wide, V(T.x * 0.6, T.sh * 0.5, T.z * 0.6), 40);
    S.hand = 0.25;
    sfx.radio();
    await S.say('СОВЕТ', 'Дом Вэйр отказался от клятвы. Погасить башню.', 4.2);
    // Кадр-«картина»: звезда гаснет, город темнее на один огонь
    S.cut(top.clone().add(V(0, -120, 0)).addScaledVector(V(T.x, 0, T.z).normalize(), 1500), top, 16);
    S.hand = 0.15;
    await this.until(S, tE + ME.out - 1);
    st.setVeyr(false, 3.2);
    await S.wait(4.2);
    siren.place(0.45);

    // --- 9. Казарма: Ксарг у окна видит, как гаснет звезда. Сайрен проснулась
    C.score.play('pro-sleep', { fade: 1.2 });
    const tS = S.t, MS = C.score.marks('pro-sleep');
    const B = st.barracks, sa = c.sairen;
    sa.show(true);
    sa.q = null;
    sa.clearPoses(99);
    sa.put(st.barAt(-1.85, 0.62, -2.6), st.barAt(1.2, 0, -0.6));
    sa.pose('sit', 1, 99);
    this.blanket.visible = true;
    this.blanket.position.copy(st.barAt(-2.25, 0.6, -2.0));
    X.root.visible = true;
    X.clearPoses(99);
    X.stand(st.barAt(1.15, 0, -0.9), _a.set(0, 0, 1).applyQuaternion(B.g.quaternion), true);
    S.cut(st.barAt(0.4, 1.8, -3.4), st.barAt(1.25, 1.5, 3), 34);
    S.hand = 0.12;
    await S.wait(3);
    S.cut(st.barAt(0.2, 1.05, -1.6), st.barAt(-1.85, 1.15, -2.6), 32);
    this.focus(S, st.barAt(-1.85, 1.2, -2.6));
    await S.say('САЙРЕН', 'Папа… почему башня погасла?', 3.2);
    this.unfocus(S);
    await this.until(S, tS + MS.xarg - 0.4);
    S.cut(st.barAt(0.6, 1.75, -0.2), _a.copy(X.c).addScaledVector(UP, 0.65), 30);
    await S.say('КСАРГ', 'Спи.', 2.2);
    // Он выходит в окно: хлопок воздуха — и пустой проём
    S.cut(st.barAt(-1.6, 1.3, -4.6), st.barAt(1.2, 1.3, 0), 34);
    await S.wait(1.1);
    sfx.clap(1);
    X.root.visible = false;
    siren.place(0.7);
    await S.wait(2.6);
    await S.fade(true, 0.6);
    this.stopLoops(0.8);
    sa.show(false);
    this.blanket.visible = false;
  },

  // ================================================================ III. Погоня
  async partChase(S) {
    const C = this.C, P = C.player, st = this.st, sfx = this.sfx, X = this.xarg, ship = this.ship, G = XARRON_GATE;
    // --- 10. Подъём: корабль рвётся сквозь облака, за ним огненная черта; из облаков, как ракета, — Ксарг
    C.score.play('pro-chase', { fade: 0.4 });
    const tC = S.t;
    st.clouds.visible = true;
    st.scene.add(ship.group, this.fireTrail.mesh, this.xTrail.mesh);
    st.scene.add(X.root);
    ship.group.visible = true;
    ship.thrust = 1;
    ship.light.intensity = 260;
    this.fireTrail.clear(); this.xTrail.clear();
    const T = st.veyrTower;
    const base = V(T.x, 0, T.z).normalize().multiplyScalar(2600).setY(1200);
    const shipVel = V(0.2, 1, 0.1).normalize().multiplyScalar(520), sp = base.clone();
    const xp = base.clone().add(V(-60, -900, 30)), xv = shipVel.clone().multiplyScalar(1.12);
    const eng = sfx.engine(), fly = sfx.flyer();
    this.loops.push(eng, fly);
    X.root.visible = false;
    X.rage(0.55);
    X.grounded = false;
    X.rim.intensity = 30;
    X.key.intensity = 10;
    this.fn = (dt) => {
      sp.addScaledVector(shipVel, dt);
      ship.place(sp, shipVel, 0);
      this.fireTrail.push(ship.tail, 10);
      xp.addScaledVector(xv, dt);
      X.pos.copy(xp);
      X.vel.copy(xv);
      if (xp.y > 2550 && !X.root.visible) { X.root.visible = true; sfx.sonic(0.7); }
      if (X.root.visible) this.xTrail.push(X.c, 6);
      eng.place(0.9, sp, shipVel);
      fly.place(X.root.visible ? 0.8 : 0, X.c, xv);
    };
    const camP = V(base.x + 130, 3150, base.z - 90);
    S.cut(camP, V(base.x, 2600, base.z), 50);
    S.hand = 0.8;
    await S.fade(false, 0.4);
    this.cam = () => { S.shot.look.lerp(sp.y < 3300 ? sp : xp.y > 2400 ? X.c : sp, 0.12); };
    await S.wait(3.2);
    sfx.flyby(1, 1, 1.4);
    await S.wait(2.6);
    this.cam = null;
    this.fn = null;
    await S.fade(true, 0.35);
    st.clouds.visible = false;
    C.setStage(null);
    this.stopLoops(0.3);

    // --- 11. Орбита: корабль в 150 км от Врат, Ксарг в 4 км за ним и нагоняет
    const scn = C.root;
    scn.add(ship.group, this.fireTrail.mesh, this.xTrail.mesh);
    scn.add(X.root);
    const XB = XARRON;
    const toGate = G.c.clone().sub(XB.c).normalize();
    const lat = _c.crossVectors(toGate, UP).normalize().clone();
    const start = G.c.clone().addScaledVector(toGate, -150000).addScaledVector(lat, 6000);
    const dir = G.c.clone().sub(start).normalize();
    const ch = { s: 0, gap: 4200, sv: 2800, rush: 1 };
    S.setGrade('xarron', 0);
    ship.group.visible = true;
    ship.light.intensity = 160;
    ship.fill.intensity = 0;
    ship.thrust = 1;
    ship.burn(0, 0);
    this.burnK = 0;
    this.eyeK = 0;
    this.eyeGlow = 0;
    this.shipTrail.clear(); this.fireTrail.clear(); this.xTrail.clear(); this.smokeTrail.clear();
    X.rage(0.55);
    X.rim.intensity = 0;
    X.key.intensity = 0;
    X.eyeLight.intensity = 0;
    X.vel.copy(dir).multiplyScalar(ch.sv);
    X.place(start.clone().addScaledVector(dir, -ch.gap), dir);
    X.root.visible = false;
    const shipPos = new THREE.Vector3(), sVel = dir.clone().multiplyScalar(ch.sv), camVel = new THREE.Vector3(), camPrev = new THREE.Vector3();
    const eng2 = sfx.engine(), fly2 = sfx.flyer(), fireL = sfx.fire();
    this.loops.push(eng2, fly2, fireL);
    this.shards.drift = 0;
    this.sparks.drift = 0;
    let camInit = false;
    const starK = () => {
      _c.subVectors(XARRON_ORIGIN, S.out.pos);
      const L = _c.length(); _c.divideScalar(L);
      _d.subVectors(XB.c, S.out.pos);
      const t = _d.dot(_c);
      if (t < 0 || t > L) return 1;
      return THREE.MathUtils.smoothstep(_d.addScaledVector(_c, -t).length(), XB.r * 0.98, XB.r * 1.06);
    };
    let tt = 0;
    this.fn = (dt, rdt) => {
      tt += dt;
      ch.s += ch.sv * ch.rush * dt;
      ch.gap = Math.max(380, ch.gap - 230 * ch.rush * dt);
      shipPos.copy(start).addScaledVector(dir, ch.s);
      ship.place(shipPos, dir, Math.sin(tt * 0.7) * 0.12 + (this.burnK ? Math.sin(tt * 2.3) * 0.05 : 0));
      ship.burn(this.burnK, tt);
      this.shipTrail.push(ship.tail, 30);
      if (this.burnK > 0) { this.fireTrail.push(ship.wound, 20); this.smokeTrail.push(_a.copy(ship.wound).addScaledVector(dir, -14), 28); }
      // Ксарг идёт чуть сбоку и выше следа: камера рядом с ним не должна попадать в след
      _b.copy(start).addScaledVector(dir, ch.s - ch.gap).addScaledVector(lat, -140).addScaledVector(UP, 45);
      X.pos.copy(_b);
      X.c.copy(_b).addScaledVector(UP, 1.0);
      X.vel.copy(dir).multiplyScalar(ch.sv);
      if (X.root.visible) this.xTrail.push(X.c, 8);
      X.eyeLight.intensity = 30 * Math.max(this.eyeGlow, this.eyeK);
      this.eyeBeam.set(X.eyes(_e), ship.wound, 0.22, this.eyeK, rdt);
      P.pos.copy(S.shot.pos);
      eng2.place(0.9, shipPos, sVel.copy(dir).multiplyScalar(ch.sv * ch.rush));
      fly2.place(X.root.visible ? 0.8 : 0, X.c, X.vel);
      fireL.place(this.burnK * 0.9, ship.wound, sVel);
      fireL.crackle(this.burnK);
      if (camInit) camVel.subVectors(S.out.pos, camPrev).divideScalar(Math.max(1e-3, rdt)); else camInit = true;
      camPrev.copy(S.out.pos);
      this.streaks.update(S.out.pos, camVel, this.streakK ?? 1, rdt);
      this.flare.update(C.camera, XARRON_ORIGIN, starK() * 0.9, S.out.pos);
    };
    // Кадры погони — от тех, кто в ней, каждый кадр заново
    const camCockpit = () => this.cockpitShot(S);
    const camXarg = () => {
      S.shot.pos.copy(X.c).addScaledVector(dir, 9).addScaledVector(lat, -5.2).addScaledVector(UP, 1.2);
      S.shot.look.copy(X.c).addScaledVector(UP, 0.4);
      S.shot.fov = 26;
    };
    const camXargFront = () => {
      S.shot.pos.copy(X.c).addScaledVector(dir, 7.5).addScaledVector(lat, 4.2).addScaledVector(UP, -1.6);
      S.shot.look.copy(X.c).addScaledVector(dir, 0.6);
      S.shot.fov = 24;
    };
    const camBoth = () => {
      S.shot.pos.copy(X.c).addScaledVector(dir, -90).addScaledVector(lat, -38).addScaledVector(UP, 6);
      S.shot.look.copy(X.c).lerp(ship.group.position, 0.3);
      S.shot.fov = 18;
    };
    const camShot = () => {
      _a.subVectors(ship.group.position, X.c).normalize();
      S.shot.pos.copy(X.c).addScaledVector(_a, -3.6).addScaledVector(lat, -1.1).addScaledVector(UP, 0.75);
      S.shot.look.copy(ship.group.position).addScaledVector(lat, 60).addScaledVector(UP, -40);
      S.shot.fov = 32;
    };
    const camWing = () => {
      S.shot.pos.copy(ship.at(_a.set(24, 9, 6)));
      S.shot.look.copy(ship.wound);
      S.shot.fov = 36;
    };
    const camFace = () => {
      S.shot.pos.copy(X.c).addScaledVector(dir, 2.6).addScaledVector(lat, 1.1).addScaledVector(UP, 0.75);
      S.shot.look.copy(X.c).addScaledVector(UP, 0.62);
      S.shot.fov = 22;
    };
    this.fn(0, 0.016);
    // Пронос: камера летит почти со скоростью корабля; он нагоняет её и проходит рядом
    const passT0 = S.t;
    let passed = false;
    this.cam = () => {
      const u = S.t - passT0, lead = 900 - 320 * u;
      S.shot.pos.copy(shipPos).addScaledVector(dir, lead).addScaledVector(lat, 48).addScaledVector(UP, 14);
      S.shot.look.copy(shipPos).addScaledVector(UP, 2);
      S.shot.fov = 54;
      if (!passed && lead < 60) { passed = true; sfx.flyby(1, 1, 1.4); S.catchT = 0.9; }
    };
    S.hand = 0.9;
    this.streakK = 1;
    await S.fade(false, 0.4);
    sfx.radio();
    S.line('ВЕРФИ КСАРРОНА', 'Несанкционированный старт. Корабль дома Вэйр идёт к Вратам.', 4.6);
    await S.wait(5.2);
    // Впереди — орбитальные Врата, кольцо в 9 км, тёмное
    this.cam = () => {
      S.shot.pos.copy(ship.group.position).addScaledVector(dir, -60).addScaledVector(UP, 15).addScaledVector(lat, 12);
      S.shot.look.copy(ship.group.position).addScaledVector(dir, 70).addScaledVector(UP, 6);
      S.shot.fov = 44;
    };
    S.hand = 0.6;
    X.root.visible = true;
    await S.wait(1.6);
    this.cam = camXargFront;
    S.hand = 0.8;
    sfx.radio();
    await S.say('КСАРГ', 'Врата не открывать. Я её догоню.', 3.4);
    // --- 12. Разговор в погоне
    this.cam = camXarg;
    await S.say('КСАРГ', 'Илира, остановись. Отдай его, и Совет тебя простит.', 4.4);
    this.cockpitPush = 0;
    this.cam = () => { this.cockpitPush = Math.min(1, this.cockpitPush + 0.004); camCockpit(); };
    S.hand = 0.35;
    await S.say('ИЛИРА', 'Ты держал его на руках в ночь, когда он родился. Помнишь, что ты сказал?', 5.2);
    this.cam = camBoth;
    S.hand = 0.7;
    await S.wait(0.8);
    this.cam = camFace;
    await S.say('КСАРГ', '…Что он будет сильнее нас обоих.', 3.6);
    this.cockpitPush = 0.5;
    this.cam = camCockpit;
    S.hand = 0.35;
    await S.say('ИЛИРА', 'Вот поэтому он не должен клясться.', 3.4);
    // --- 13. Врата: ладонь на панели, звезда отвечает — кольцо в 9 км наливается светом
    this.cabinFlare = 1;
    sfx.pulse(0.8, ship.cockpit);
    await S.wait(1.2);
    if (this.xGate) this.xGate.open = 1;
    const gateL = sfx.gate();
    this.loops.push(gateL);
    sfx.gateOpen(1, G.c);
    const wideG = G.c.clone().addScaledVector(lat, G.r * 2.7).addScaledVector(dir, -G.r * 2.1).addScaledVector(UP, G.r * 0.3);
    this.cam = () => { S.shot.pos.copy(wideG); S.shot.look.copy(G.c).addScaledVector(dir, -G.r * 0.5).addScaledVector(UP, -G.r * 0.25); S.shot.fov = 56; gateL.place(this.xGate ? this.xGate.k * 0.8 : 0, G.c); };
    S.frame(0, 1.6);
    S.ramp(0.4, 2.4, 3, 1.5);
    S.hand = 0.5;
    sfx.radio();
    await S.say('ВЕРФИ КСАРРОНА', 'Врата открываются сами! Мы их не держим!', 3.8);
    S.frame(1, 1.4);
    // --- 14. Выстрел: из-за плеча Ксарга, глаза разгораются, мир замирает, луч бьёт в крыло
    this.cam = () => { camShot(); gateL.place(this.xGate ? this.xGate.k * 0.5 : 0, G.c); };
    S.hand = 0.5;
    const chaseAt = C.score.at;
    C.score.play('pro-shot', { fade: 0.25 });
    sfx.charge(1.25, 1, X.c);
    const shotT0 = S.t;
    this.eyeRamp = shotT0;
    await S.wait(1.1);
    this.eyeK = 1;
    X.rage(1);
    sfx.beam(1.0, 1, X.c);
    S.slow(0.15, 10);
    await S.wait(0.45);
    this.burnK = 1;
    ship.light.intensity = 600;
    ship.jolt = 1;
    ship.thrust = 0.6;
    sfx.hit(1, ship.wound);
    this.shards.burst(ship.fire.position, 70, 26);
    this.sparks.burst(ship.fire.position, 110, 48);
    this.cam = camWing;
    S.hand = 1.0;
    S.catchT = 1.2;
    await S.wait(1.6);
    this.eyeK = 0;
    this.eyeRamp = null;
    this.eyeGlow = 0;
    X.rage(0.7);
    S.slow(1, 2.5);
    ship.light.intensity = 160;
    // Кабина: свет мигает, младенец плачет, Илира прижимает его к себе
    this.cockpitPush = 0.7;
    this.cam = camCockpit;
    this.cabinBlink = 1.6;
    S.hand = 0.45;
    sfx.cry(1, 3);
    await S.wait(2.2);
    // Ксарг смотрит на свой выстрел: впервые — сомнение
    this.cam = camFace;
    X.rage(0.25);
    S.hand = 0.3;
    C.score.play('pro-chase', { fade: 1.2, offset: chaseAt + (S.t - shotT0) });
    await S.wait(2.8);
    // --- 15. Сквозь кольцо: последний отрезок — ровно за GATE_HIT секунд, под удар музыки
    const rushT0 = S.t;
    this.cam = () => {
      const u = Math.min(1, (S.t - rushT0) / GATE_HIT);
      S.shot.pos.copy(ship.group.position).addScaledVector(dir, -70 + 25 * u).addScaledVector(UP, 16 - 6 * u).addScaledVector(lat, 10 - 8 * u);
      S.shot.look.copy(G.c);
      S.shot.fov = 40 + 26 * u * u;
      gateL.place(this.xGate ? this.xGate.k * (0.5 + 0.5 * u) : 0, G.c);
    };
    S.hand = 0.9;
    C.score.play('pro-gate', { fade: 0.4 });
    const rem = Math.max(0, G.c.distanceTo(start) - ch.s);
    ch.rush = rem / (ch.sv * GATE_HIT);
    await S.wait(GATE_HIT - 0.5);
    if (this.xGate) this.xGate.flare = 1;
    S.slow(0.35, 12);
    await S.wait(0.5);
    S.flash(2.4);
    sfx.gateHit(1);
    C.score.duck(0.35, 2.5);
    ship.group.visible = false;
    X.root.visible = false;
    this.eyeBeam.off();
    this.shipTrail.clear(); this.fireTrail.clear(); this.xTrail.clear(); this.smokeTrail.clear();
    this.shards.clear(); this.sparks.clear();
    this.stopLoops(0.6);
    this.streakK = 0;
    this.streaks.update(S.out.pos, _a.set(0, 0, 0), 0, 1);
    this.flare.update(C.camera, XARRON_ORIGIN, 0);
    this.fn = null;
    this.cam = null;
    S.slow(1, 8);
    await S.wait(1.2);
  },

  // ================================================================ IV. Земля, гроза
  async partEarth(S) {
    const C = this.C, P = C.player, E = this.E, ship = this.ship, X = this.xarg, sfx = this.sfx, ring = this.ring, pod = this.pod;
    const il = this.cast.ilira, cab = this.cabin;
    this.storm(true);
    S.setGrade('storm', 0);
    ring.reset();
    ring.show(true);
    ring.wakeTo = 0.05;
    this.mglow.off();
    const RC = E.ringC, RN = E.ringN, R = ring.r;
    // --- 16. Низко над чёрным морем, дождь на объективе; из воды проступает древнее кольцо
    const cam1 = RC.clone().addScaledVector(RN, 760).addScaledVector(E.along, -360).setY(14);
    P.pos.copy(cam1);
    S.cut(cam1, RC.clone().setY(R * 0.35), 54);
    S.hand = 0.75;
    S.rain = 0.9;
    const wind = sfx.wind(), eng = sfx.engine(), fly = sfx.flyer(), fireL = sfx.fire(), gateL = sfx.gate();
    this.loops.push(wind, eng, fly, fireL, gateL);
    wind.place(0.6);
    this.fn = () => { P.pos.copy(S.shot.pos); gateL.place(ring.portal.k * 0.7, RC); };
    C.score.play('pro-storm', { fade: 0.8 });
    await S.fade(false, 1.2);
    this.bolt(RC.clone().addScaledVector(E.along, 1400).addScaledVector(RN, -900), S.out.pos, 1);
    await S.wait(1.4);
    // Мёртвое тысячи лет — и просыпается: по камню бегут трещины света
    ring.wakeTo = 1;
    sfx.gateOpen(0.6, RC);
    S.move({ pos: cam1.clone().addScaledVector(RN, -160).setY(22), look: RC.clone().setY(R * 0.45), fov: 50 }, 6);
    await S.wait(2.4);
    this.bolt(RC.clone().addScaledVector(E.along, -1100).addScaledVector(RN, -1300), S.out.pos, 1);
    await S.wait(2);
    ring.portal.open = 1;
    ring.flare = 1;
    await S.wait(1.6);

    // --- 17. Выход: корабль вываливается из кольца, горящий, с воем низко над волнами; через миг — Ксарг
    const scn = C.root;
    scn.add(ship.group, this.fireTrail.mesh, this.xTrail.mesh);
    scn.add(X.root);
    ship.group.visible = true;
    ship.light.intensity = 260;
    ship.fill.intensity = 500;
    ship.thrust = 0.7;
    this.burnK = 1;
    X.root.visible = false;
    X.rage(0.8);
    X.rim.intensity = 60;
    X.key.intensity = 22;
    X.grounded = false;
    X.clearPoses(99);
    this.shipTrail.clear(); this.fireTrail.clear(); this.xTrail.clear(); this.smokeTrail.clear();
    this.shards.drift = 40; this.sparks.drift = 60;
    const shipPos = RC.clone().setY(R * 0.25), shipVel = RN.clone().multiplyScalar(420).addScaledVector(UP, -50);
    // Где корабль зависнет: в море у берега, где упадёт капсула; потом — перед кольцом, по ту сторону от Ксарга
    const H1 = E.pod.clone().addScaledVector(E.sea, 420).addScaledVector(E.along, -140).setY(34);
    const H2 = RC.clone().addScaledVector(RN, 480).setY(40);
    const XT = RC.clone().addScaledVector(RN, -240).setY(26);
    this.sh = { goal: H1, hover: true, speed: 360 };
    X.pos.copy(shipPos);
    X.vel.copy(RN).multiplyScalar(300);
    let xOut = false, tt = 0;
    this.xGoal = null;
    sfx.emerge(1);
    sfx.burstOut(0.8);
    this.boltT = 4 + Math.random() * 3;
    this.fn = (dt, rdt) => {
      tt += dt;
      const sh = this.sh;
      if (sh.goal) {
        _a.subVectors(sh.goal, shipPos);
        const dist = _a.length();
        _a.normalize();
        const spd = sh.hover ? Math.min(sh.speed, Math.max(0, (dist - 4) * 0.5)) : sh.speed;
        shipVel.lerp(_a.multiplyScalar(spd), 1 - Math.exp(-1.1 * dt));
      }
      shipPos.addScaledVector(shipVel, dt);
      if (!sh.climb) shipPos.y = Math.max(shipPos.y, 24);
      const sp = shipVel.length();
      ship.place(shipPos, sh.face ? _b.subVectors(sh.face, shipPos).setY(0) : (sp > 20 ? shipVel : _b.set(0, 0, 1).applyQuaternion(ship.group.quaternion)), Math.sin(tt * 2.1) * (sp > 40 ? 0.22 : 0.04));
      ship.burn(this.burnK, tt);
      this.shipTrail.push(ship.tail, 6);
      if (this.burnK > 0) { this.fireTrail.push(ship.wound, 4); this.smokeTrail.push(_a.copy(ship.wound).addScaledVector(UP, 2), 6); }
      if (shipPos.y < 70 && sp > 60 && Math.random() < 0.5) C.world.dust?.burst(_a.copy(shipPos).setY(SEA), 3, { size: [3, 8], life: [0.6, 1.2], speed: 25, color: 0xaab4bf, rise: 6, alpha: 0.35 });
      // Ксарг — из кольца через 1,4 с: вода под ним взрывается брызгами
      if (tt > 1.4 && !xOut) {
        xOut = true;
        X.root.visible = true;
        sfx.sonic(0.6);
        C.world.dust?.burst(_a.copy(RC).addScaledVector(RN, 20).setY(SEA), 80, { size: [3, 12], life: [0.8, 1.8], speed: 40, color: 0xb6c0ca, rise: 30, alpha: 0.5 });
      }
      if (xOut) {
        _b.copy(this.xGoal || _c.copy(shipPos).addScaledVector(_d.set(0, 0, 1).applyQuaternion(ship.group.quaternion), -160).addScaledVector(UP, -12));
        _c.subVectors(_b, X.pos);
        X.vel.lerp(_c.multiplyScalar(1.2).clampLength(0, this.xHover ? 9 : 520), 1 - Math.exp(-2 * dt));
        X.pos.addScaledVector(X.vel, dt);
        X.c.copy(X.pos).addScaledVector(UP, 1.0);
        if (X.vel.length() > 30) this.xTrail.push(X.c, 3);
      }
      // Капсула: по своей дуге в прибой
      if (this.podFly) {
        const f = this.podFly;
        f.t += dt;
        const k = Math.min(1, f.t / f.dur);
        pod.group.position.lerpVectors(f.a, f.b, k);
        pod.group.position.y += Math.sin(k * Math.PI) * f.arc;
        pod.group.rotation.x += dt * 3;
        if (k >= 1) {
          this.podFly = null; this.podDown = true;
          sfx.splash(1, f.b);
          C.world.dust?.burst(f.b, 70, { size: [0.3, 1.3], life: [0.4, 1.1], speed: 11, color: 0xaab6c2, rise: 6, gravity: 12, alpha: 0.4 });
        }
      }
      if (this.podDown) this.podBob(tt);
      this.boltT -= rdt;
      if (this.boltT <= 0 && !this.noBolts) { this.boltT = 5 + Math.random() * 5; this.bolt(null, S.out.pos, 0.6); }
      P.pos.copy(S.shot.pos);
      eng.place(0.8 * ship.thrust * (ship.group.visible ? 1 : 0), shipPos, shipVel);
      fly.place(xOut && X.root.visible ? 0.6 : 0, X.c, X.vel);
      fireL.place(this.burnK * 0.8 * (ship.group.visible ? 1 : 0), ship.wound, shipVel);
      fireL.crackle(this.burnK);
      gateL.place(ring.portal.k * 0.7, RC);
      wind.place(this.windK ?? 0.6);
    };
    // Держим кольцо: корабль и Ксарг вываливаются из него
    this.cam = () => { S.shot.look.lerp(shipPos, 0.08); };
    await S.wait(1.3);
    this.bolt(RC.clone().addScaledVector(E.along, 600).addScaledVector(RN, -500), S.out.pos, 1);
    await S.wait(1.5);
    // Три четверти спереди, со стороны моря: огонь на крыле, за ним — остров
    this.cam = () => {
      _a.copy(shipVel).setY(0);
      if (_a.lengthSq() < 1) _a.set(0, 0, 1).applyQuaternion(ship.group.quaternion).setY(0);
      _a.normalize();
      _b.crossVectors(_a, UP).normalize();
      if (_b.dot(E.sea) < 0) _b.negate();
      S.shot.pos.copy(shipPos).addScaledVector(_a, 34).addScaledVector(_b, 36).setY(shipPos.y + 6);
      S.shot.look.copy(shipPos).addScaledVector(_a, -4);
      S.shot.fov = 40;
    };
    S.hand = 0.8;
    await S.wait(4.2);

    // --- 18. Кабина: гроза стихает в звуке, остаётся дождь по стеклу. Илира укладывает сына в капсулу
    const lull = C.score.play('pro-lullaby', { fade: 2.5 });
    const tLu = S.t;
    this.cam = null;
    this.noBolts = true;
    S.rain = 0;
    this.windK = 0.15;
    const rainC = sfx.rainClose();
    this.loops.push(rainC);
    rainC.place(0.5);
    // Корабль уже висит над водой: кабина — в его осях
    shipPos.copy(H1);
    shipVel.set(0, 0, 0);
    cab.group.visible = true;
    // Камера внутри: корпус корабля (кабина пилота, обшивка, огонь) на время сцены прячем — он вокруг неё
    this.hull = ship.group.children.filter((o) => o !== cab.group && !o.isLight && o.visible);
    for (const o of this.hull) o.visible = false;
    // и его наружный свет (прожектор, заполняющий, огонь пробоины) — сквозь стенки он бил бы прямо в кабину
    this.shipLights = [ship.light, ship.fill, ship.cabinLight].map((l) => [l, l.intensity]);
    for (const [l] of this.shipLights) l.intensity = 0;
    this.burnWas = this.burnK;
    this.burnK = 0;
    cab.group.add(pod.group);
    pod.group.position.copy(cab.podAt);
    pod.group.rotation.set(0, 0, 0);
    pod.group.visible = true;
    pod.lidK = 1;
    this.podK = 0.03;   // в тесной кабине свет капсулы (в полуметре от ложемента) пересветил бы всё
    pod.baby.group.visible = false;
    pod.group.add(this.baby.group);
    this.baby.group.visible = false;
    il.into(C.root);
    il.show(true);
    il.clearPoses(99);
    il.pose('kneel', 1, 99);
    il.pose('cradle', 1, 99);
    il.holding = this.baby.group;
    C.root.add(this.baby.group);
    this.baby.group.visible = true;
    this.inCabin = true;
    // Камера в кабине: из-за капсулы на Илиру и сына
    const cabShot = (lp, ll, fov) => { cab.group.updateMatrixWorld(true); S.shot.pos.copy(lp).applyMatrix4(cab.group.matrixWorld); S.shot.look.copy(ll).applyMatrix4(cab.group.matrixWorld); S.shot.fov = fov; };
    this.cam = () => cabShot(_a.set(1.5, 1.45, -0.6), _b.set(0.2, 0.85, 1.0), 36);
    S.hand = 0.15;
    S.cut(S.shot.pos, S.shot.look, 34);
    await S.wait(4.5);
    // Укладывает: тянется вниз, свёрток — в колыбель капсулы
    il.pose('reach', 1, 2.2);
    await S.wait(1.4);
    il.holding = null;
    pod.group.add(this.baby.group);
    this.baby.group.position.copy(pod.baby.group.position);
    this.baby.group.quaternion.copy(pod.baby.group.quaternion);
    il.pose('cradle', 0, 3);
    this.cam = () => cabShot(_a.set(0.6, 1.8, 2.1), _b.set(0.2, 0.7, 0.6), 30);
    this.focus(S, _c.copy(cab.podAt).applyMatrix4(cab.group.matrixWorld));
    await S.wait(3);
    il.pose('reach', 0.5, 2);
    await S.say('ИЛИРА', 'Здесь тебя никто не знает, Арэн. Живи так, чтобы тебя не нашли.', 5.2);
    this.cam = () => cabShot(_a.set(-0.1, 1.25, -0.5), _b.set(0.2, 1.05, 1.5), 30);
    await S.say('ИЛИРА', 'А если найдут — будь тем, кого не стыдно найти.', 5);
    // Закрывает крышку; ладонь на стекле, за ним лицо сына
    il.pose('reach', 0, 2);
    il.pose('palm', 1, 2);
    this.lidTo = 0;
    sfx.hatch(0.4, ship.group.position);
    this.baby.eyes(true);
    this.cam = () => cabShot(_a.set(0.18, 1.45, 0.5), _b.set(0.2, 0.4, 0.62), 32);
    await S.wait(4);
    this.unfocus(S);
    await this.until(S, tLu + 26);
    rainC.stop(0.8);
    this.inCabin = false;
    cab.group.visible = false;
    for (const o of this.hull) o.visible = true;
    for (const [l, k] of this.shipLights) l.intensity = k;
    this.hull = this.shipLights = null;
    this.burnK = this.burnWas;
    il.show(false);
    this.noBolts = false;

    // --- 19. Капсула: люк под кораблём, капсула дугой — к острову, в прибой у скал
    this.windK = 0.6;
    S.rain = 0.6;
    C.score.play('pro-storm', { fade: 1.6, offset: 16 });
    C.root.add(pod.group);
    pod.group.position.copy(ship.hatch);
    pod.lidK = 0;
    pod.group.rotation.set(0, 0, 0);
    _a.subVectors(E.pod, ship.hatch).setY(0).normalize();
    const podSide = V(0, 0, 0).crossVectors(_a, UP).normalize();
    this.cam = () => { S.shot.pos.copy(ship.hatch).addScaledVector(podSide, 8).addScaledVector(UP, -4); S.shot.look.copy(ship.hatch); S.shot.fov = 40; };
    S.hand = 0.7;
    sfx.hatch(1, ship.hatch);
    await S.wait(0.9);
    const podDist = ship.hatch.distanceTo(E.pod);
    const podDur = Math.min(4.2, Math.max(2.4, podDist / 160));
    this.podFly = { a: ship.hatch.clone(), b: E.pod.clone(), arc: Math.min(90, 20 + podDist * 0.08), dur: podDur, t: 0 };
    this.podK = 0.3;
    const podCam = podSide.clone().multiplyScalar(9).addScaledVector(UP, 3);
    this.cam = () => { S.shot.pos.copy(pod.group.position).add(podCam); S.shot.look.copy(pod.group.position); S.shot.fov = 42; };
    S.hand = 0.9;
    // Молния: Ксарг закрыл лицо от вспышки и капсулы не видит
    this.xGoal = XT.clone();
    this.xHover = true;
    await S.wait(podDur * 0.55);
    this.bolt(E.pod.clone().addScaledVector(E.sea, 300).addScaledVector(E.along, 500), S.out.pos, 1);
    X.pose('shade', 1, 9);
    await S.wait(podDur * 0.45 + 0.4);
    X.pose('shade', 0, 2);
    // Капсула в пене
    this.podK = 1;
    this.cam = null;
    S.cut(E.pod.clone().addScaledVector(E.sea, 7.5).addScaledVector(E.along, 2.5).setY(SEA + 1.1), E.pod.clone().setY(SEA + 0.5), 34);
    S.hand = 0.5;
    await S.wait(3);

    // --- 20. Последний разговор: корабль висит перед Ксаргом, между ними кольцо
    this.sh = { goal: H2, hover: true, speed: 260, face: RC.clone().setY(H2.y) };
    shipPos.copy(H2).addScaledVector(RN, 220);
    this.xGoal = XT.clone();
    X.pos.copy(XT);
    X.vel.set(0, 0, 0);
    X.faceTarget = true;
    X.lookAtPoint(H2);
    C.score.play('pro-seed', { fade: 1.2 });
    const tSd = S.t, MSd = C.score.marks('pro-seed');
    // Ксарг в профиль, мокрый, за ним молнии
    const camXP = () => {
      _a.subVectors(H2, X.c).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(X.c).addScaledVector(_b, 5.5).addScaledVector(_a, 1.2).addScaledVector(UP, 0.55);
      S.shot.look.copy(X.c).addScaledVector(UP, 0.55).addScaledVector(_a, 0.4);
      S.shot.fov = 32;
    };
    // Корабль у кольца, из-за плеча Ксарга
    const camOver = () => {
      _a.subVectors(H2, X.c).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(X.c).addScaledVector(_a, -6.5).addScaledVector(_b, 2.2).addScaledVector(UP, 1.3);
      S.shot.look.copy(RC).lerp(shipPos, 0.6).setY(H2.y + 30);
      S.shot.fov = 40;
    };
    this.cam = camOver;
    S.hand = 0.6;
    await S.wait(2);
    sfx.radio();
    await S.say('ИЛИРА', 'Врата открыты. Хочешь домой — лети сейчас. Больше их никто не откроет.', 5.4);
    this.cam = camXP;
    S.hand = 0.7;
    this.bolt(_a.copy(X.c).addScaledVector(_b, -900).setY(0).clone(), S.out.pos, 1);
    await S.say('КСАРГ', 'Где он, Илира?', 2.8);
    this.cam = () => this.cockpitShot(S);
    this.cockpitPush = 0.6;
    S.hand = 0.35;
    sfx.radio();
    await S.say('ИЛИРА', 'Там, где Ксаррон его никогда не найдёт.', 3.8);
    // Пауза: он смотрит на горизонт, на тёмные горы. Достаёт из-под брони кристалл — семя «ищейки»
    X.lookAtPoint(E.mt);
    this.cam = camXP;
    S.hand = 0.5;
    X.pose('chest', 1, 2);
    await S.wait(1.8);
    X.pose('chest', 0, 3);
    X.pose('present', 1, 3);
    this.crystalOn = true;
    sfx.charge(1.4, 0.4, X.c);
    // Кристалл крупно: в нём тлеет красное
    this.cam = () => {
      kinBone(X, 'RightHand', _c);
      _a.subVectors(E.mt, X.c).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(_c).addScaledVector(_b, 0.9).addScaledVector(_a, 0.5).addScaledVector(UP, 0.15);
      S.shot.look.copy(_c);
      S.shot.fov = 30;
    };
    await S.say('КСАРГ', 'Ксаррон умеет ждать.', 3);
    // Бросок (метка seed): красная искра уходит над морем к горам и исчезает в склоне
    await this.until(S, tSd + MSd.seed - 0.4);
    X.pose('present', 0, 6);
    this.crystalOn = false;
    kinBone(X, 'RightHand', _c);
    this.seed = { a: _c.clone(), b: E.mt.clone(), t: 0, dur: MSd.mountain - MSd.seed };
    this.seedTrail.clear();
    sfx.seed(1, this.seed.dur);
    this.cam = () => {
      _a.subVectors(E.mt, X.c).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(X.c).addScaledVector(_a, -5).addScaledVector(_b, 1.6).addScaledVector(UP, 1.4);
      S.shot.look.lerp(this.seedS.position, 0.2);
      S.shot.fov = 40;
    };
    S.hand = 0.7;
    await this.until(S, tSd + MSd.mountain);
    this.mglow.pulse();
    this.seedS.visible = false;
    await S.wait(1.6);
    this.cam = camXP;
    S.hand = 0.4;
    await S.say('КСАРГ', 'Двадцать лет. Сто. Он засияет, и я узнаю.', 4.6);
    // Ксарг улетает в кольцо
    X.faceTarget = false;
    this.xHover = false;
    this.xGoal = RC.clone().addScaledVector(RN, -2000);
    sfx.sonic(1);
    this.cam = () => { S.shot.look.lerp(X.c, 0.1); };
    await S.wait(1.4);
    X.root.visible = false;
    this.xTrail.clear();
    await S.wait(0.6);

    // --- 21. Гибель Врат: Илира одна. Последний взгляд на остров — и корабль в кольцо
    C.score.play('pro-duty', { fade: 0.3 });
    const tD = S.t, MD = C.score.marks('pro-duty');
    this.cockpitPush = 0.2;
    this.cam = () => this.cockpitShot(S, true);
    S.hand = 0.3;
    await S.wait(1.8);
    this.sh = { goal: RC.clone(), hover: false, speed: 0, face: null };
    const duty = { v: 0 };
    this.fn2 = (dt) => { duty.v = Math.min(240, duty.v + 70 * dt); this.sh.speed = duty.v; };
    // Из-за кормы: корабль идёт на кольцо, рамка раскрывается
    S.frame(0, 2);
    this.cam = (dt, rdt) => {
      _a.subVectors(RC, shipPos).normalize();
      _c.copy(shipPos).addScaledVector(_a, -90).addScaledVector(UP, 16);
      S.shot.pos.lerp(_c, 1 - Math.exp(-4 * rdt));
      S.shot.look.lerp(_c.copy(RC).lerp(shipPos, 0.3), 1 - Math.exp(-3 * rdt));
      S.shot.fov = 50;
    };
    S.hand = 0.5;
    await this.until(S, tD + MD.duty - 0.6);
    S.ramp(0.3, 2.2, 4, 2);
    sfx.radio();
    S.line('ИЛИРА', 'Сила — это долг.', 3);
    await this.until(S, tD + MD.hit);
    // Удар: белая вспышка на всё небо, музыка обрывается — звон и далёкий гром
    this.fn2 = null;
    ship.group.visible = false;
    this.burnK = 0;
    this.shipTrail.clear(); this.fireTrail.clear(); this.smokeTrail.clear();
    ring.flare = 2;
    ring.shatter();
    this.shock.fire(RC, R, 3);
    S.flash(2.6);
    sfx.gateHit(1);
    sfx.ring(8, 1);
    this.stopLoops(0.3);
    const wind2 = sfx.wind();
    this.loops.push(wind2);
    wind2.place(0.35);
    C.world.dust?.burst(RC.clone().setY(2), 160, { size: [8, 30], life: [1.5, 3], speed: 60, color: 0xaeb8c2, rise: 25, flat: true, alpha: 0.5 });
    S.slow(0.35, 12);
    this.cam = null;
    S.cut(RC.clone().addScaledVector(RN, 1100).addScaledVector(E.along, -420).setY(26), RC.clone().setY(R * 0.3), 52);
    S.hand = 0.8;
    await S.wait(1.8);
    this.sfx.thunder(4000, 0.7);
    S.slow(1, 2);
    await S.wait(4.5);
    S.frame(1, 2);

    // --- 22. Ксаррон, по ту сторону: Ксарг у орбитальных Врат оборачивается; в гаснущем кольце гибнет корабль
    await S.fade(true, 0.5);
    this.fn = null;
    this.storm(false);
    C.score.play('pro-after', { fade: 0.5 });
    const G = XARRON_GATE;
    if (this.xGate) { this.xGate.open = 1; this.xGate.k = 1; this.xGate.flare = 1.2; }
    S.setGrade('xarron', 0);
    S.rain = 0;
    const gx = G.c.clone().addScaledVector(G.n, 180);
    X.root.visible = true;
    X.pos.copy(gx);
    X.vel.set(0, 0, 0);
    X.grounded = false;
    X.faceTarget = true;
    X.place(gx, G.n.clone().negate());
    X.lookAtPoint(G.c);
    X.rim.intensity = 30;
    X.key.intensity = 8;
    X.rage(0.3);
    const lat = V(0, 0, 0).crossVectors(G.n, UP).normalize();
    P.pos.copy(gx);
    S.cut(gx.clone().addScaledVector(G.n, 9).addScaledVector(lat, 3).addScaledVector(UP, 0.6), G.c, 46);
    this.fn = () => { P.pos.copy(S.shot.pos); };
    S.hand = 0.3;
    await S.fade(false, 0.8);
    await S.wait(2.4);
    // Крупно: его лицо — со стороны Врат, в их гаснущем свете. Кольцо гаснет совсем
    S.cut(_a.copy(X.c).addScaledVector(G.n, -2.4).addScaledVector(lat, 0.9).addScaledVector(UP, 0.7), _b.copy(X.c).addScaledVector(UP, 0.62), 24);
    if (this.xGate) this.xGate.open = 0;
    await S.wait(4.2);
    await S.fade(true, 2.2);
    X.root.visible = false;
    this.fn = null;
  },

  // ================================================================ V. Берег, рассвет
  async partShore(S) {
    const C = this.C, P = C.player, E = this.E, pod = this.pod, sfx = this.sfx, sam = this.cast.sam, ring = this.ring;
    this.shipTrail.clear(); this.fireTrail.clear(); this.xTrail.clear(); this.smokeTrail.clear(); this.seedTrail.clear();
    this.ship.group.visible = false;
    ring.settle();
    ring.wake = ring.wakeTo = 0.12;
    this.dawn(5.72);
    S.setGrade('shore', 0);
    S.rain = 0.3;
    pod.group.visible = true;
    pod.group.position.copy(E.pod);
    this.podYaw = Math.atan2(E.along.x, E.along.z);
    this.podDown = true;
    this.podK = 1;
    pod.lidK = 0;
    this.lidTo = 0;
    const surf = sfx.surf(), wind = sfx.wind();
    this.loops.push(surf, wind);
    // Прибой тише: под ним терялась музыка берега
    surf.place(0.35, E.pod); wind.place(0.3);
    // --- 23. Сэм бежит вдоль берега с фонарём: он видел огонь в небе
    const ground = (x, z) => landY(x, z);
    const from = shoreAt(2.5, -7).p, to = E.pod.clone().addScaledVector(E.sea, -1.25).addScaledVector(E.along, -0.4);
    from.y = ground(from.x, from.z);
    sam.into(C.root);
    sam.show(true);
    sam.clearPoses(99);
    sam.ground = ground;
    sam.put(from, to);
    sam.lantern.visible = true;
    sam.pose('lanternUp', 1, 99);
    sam.onStep = () => { sfx.step(0.8, sam.pos); };
    let tt = 0;
    this.fn = (dt) => { tt += dt; this.podBob(tt); P.pos.copy(S.shot.pos); };
    C.score.play('pro-shore', { fade: 3 });
    const t0 = S.t, M = C.score.marks('pro-shore');
    sam.walkTo(to, 3.4);
    // С плеча за ним
    this.cam = () => {
      _a.subVectors(to, sam.pos).setY(0).normalize();
      _b.crossVectors(_a, UP).normalize();
      S.shot.pos.copy(sam.pos).addScaledVector(_a, -3.2).addScaledVector(_b, 1.1).setY(sam.pos.y + 1.7);
      S.shot.look.copy(sam.pos).addScaledVector(_a, 6).setY(sam.pos.y + 1.2);
      S.shot.fov = 40;
    };
    S.hand = 0.9;
    await S.fade(false, 2.4);
    await S.wait(2.2);
    sam.stumble(1);
    sfx.step(1.2, sam.pos);
    await S.wait(1.4);
    await S.say('СЭМ', 'Эй! Есть кто живой?!', 2.8);
    // --- 24. Капсула в пене: слабо светится золотая звезда (с берега: солнце за спиной, а не в объектив)
    this.cam = null;
    S.cut(E.pod.clone().addScaledVector(E.sea, -5).addScaledVector(E.along, 2.5).setY(SEA + 1.6), E.pod.clone().setY(SEA + 0.35).addScaledVector(E.sea, 1.5), 36);
    S.hand = 0.5;
    const dist = sam.pos.distanceTo(to);
    await S.wait(Math.min(6, Math.max(2, dist / 3.2 + 0.5)));
    sam.go = null;
    sam.put(to, E.pod);
    sam.pose('lanternUp', 0, 3);
    sam.pose('lantern', 1, 3);
    sam.pose('kneel', 1, 3);
    await S.wait(1.4);
    // Крупно: сквозь стекло — младенец, живой, смотрит на него
    const glass = _c.set(0, 0.4, 0).applyQuaternion(pod.group.quaternion).add(pod.group.position).clone();
    S.cut(glass.clone().addScaledVector(UP, 0.75).addScaledVector(E.sea, -0.25), glass, 34);
    this.focus(S, glass, 0.004);
    this.baby.eyes(true);
    await this.until(S, t0 + M.voice - 1.2);
    // Крышка открывается с шипением; голос капсулы — тихо и по кругу, на чужом языке
    this.lidTo = 1;
    sfx.hatch(0.9, pod.group.position);
    await S.wait(1.2);
    this.unfocus(S);
    this.shotOn(S, sam, [0.9, 1.15, 1.4], [0, 0.95, 0.3], 32);
    await S.say('ГОЛОС КАПСУЛЫ', '…Арэн… Арэн…', 3.8);
    await this.until(S, t0 + M.name - 0.6);
    await S.say('СЭМ', 'Адриан?..', 2.4);
    // Берёт ребёнка на руки, прячет под куртку от ветра. Фонарь — на камни
    sam.pose('reach', 1, 3);
    await S.wait(1.2);
    this.lantern = { at: sam.lantern.position.clone() };
    sam.lantern.position.y = sam.pos.y + 0.12;
    sam.lantern.rotation.set(0, sam.yaw, 0);
    const lant = sam.lantern;
    sam.lantern = null;
    C.root.add(lant);
    sam.pose('lantern', 0, 3);
    C.root.add(this.baby.group);
    sam.holding = this.baby.group;
    sam.pose('reach', 0, 2);
    sam.pose('cradle', 1, 2);
    sam.pose('kneel', 0, 1.2);
    this.shotOn(S, sam, [-0.5, 1.8, 0.95], [0, 1.25, 0.25], 30);
    this.focus(S, _a.copy(sam.pos).setY(sam.pos.y + 1.3));
    await S.say('СЭМ', 'Ну здравствуй, Адриан. Тише. Я тебя держу.', 4.4);
    sam.pose('rock', 1, 2);
    this.unfocus(S);
    this.samLantern = lant;
    await S.wait(1);
  },

  // ================================================================ финал и название
  async partTitle(S) {
    const C = this.C, E = this.E, sam = this.cast.sam;
    // --- 25. Кран вверх и назад: Сэм с ребёнком внизу кадра, под огромным небом; слева обломки кольца, справа горы
    C.score.play('title', { fade: 2 });
    const t0 = S.t, M = C.score.marks('title');
    const toMt = V(GIANT.x, 0, GIANT.z).sub(sam.pos).setY(0).normalize();
    const toRing = this.E.ringC.clone().sub(sam.pos).setY(0).normalize();
    const look = toMt.clone().add(toRing).normalize();
    const c0 = sam.pos.clone().addScaledVector(look, -3.2).setY(sam.pos.y + 1.6);
    const c1 = sam.pos.clone().addScaledVector(look, -110).setY(sam.pos.y + 22);
    S.cut(c0, sam.pos.clone().setY(sam.pos.y + 1.3), 40);
    S.hand = 0.2;
    S.rain = 0;
    S.setGrade('dawn', 6);
    this.unfocus(S);
    S.move({ pos: c1, look: sam.pos.clone().addScaledVector(look, 500).setY(sam.pos.y + 2), fov: 46, curve: (k) => k * k * (3 - 2 * k) }, M.peak);
    // Восход: солнце встаёт, свет — золото; в глубине горы на миг тлеет красный огонь
    this.sunrise = { t: 0, dur: M.peak + 4, h0: 5.72, h1: 6.45 };
    await this.until(S, t0 + M.peak - 6);
    this.mglow.k = 0.35;
    this.mglow.ember = 0.6;
    await this.until(S, t0 + M.card);
    // --- 26. Название
    await S.titleCard('The Last Son of Hope', M.twenty - M.card - 1.5);
    await this.until(S, t0 + M.twenty);
    await S.card('ДВАДЦАТЬ ЛЕТ СПУСТЯ', 'Райский остров', 6);
    await S.fade(true, 2.6);
    this.cleanupWorld();
    // Сразу дальше глава 1 — экран остаётся чёрным, она откроется сама
    if (!this.toCh1()) await S.fade(false, 3);
  },

  // После пролога сразу пойдёт глава 1 (первый проход, не переигрывание)
  toCh1() { return (this.C?.save.chapter ?? 9) <= 1; },

  // ---------------------------------------------------------------- помощь
  // Кабина снаружи вплотную: сбоку, чуть впереди и выше — в осях корабля; cockpitPush — наезд 0…1.
  // side — с другой стороны (последний взгляд на остров)
  cockpitShot(S, side = false) {
    const ship = this.ship, k = this.cockpitPush || 0, s = side ? -1 : 1;
    S.shot.pos.copy(ship.at(_d.set(s * (1.7 - 0.5 * k), 2.05, 11.4 - 0.9 * k)));
    S.shot.look.copy(ship.at(_d.set(0, 1.92, 7.8)));
    S.shot.fov = 30 - 6 * k;
  },

  // Капсула качается в прибое
  podBob(t) {
    const pod = this.pod;
    pod.group.position.y = this.E.pod.y + Math.sin(t * 1.3) * 0.12 + Math.sin(t * 0.37) * 0.06;
    pod.group.rotation.set(0.1 + Math.sin(t * 0.9 + 1) * 0.05, this.podYaw ?? 0, 0.05 + Math.sin(t * 1.1) * 0.06);
  },

  // Молния: разряд из туч в точку near (или случайно вокруг камеры), гром с задержкой по расстоянию
  bolt(near, camPos, k = 1) {
    const to = near ? near.clone() : _a.copy(camPos).add(_b.set(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(5000)).clone();
    to.y = Math.max(SEA, islandHeight(to.x, to.z) ?? SEA) + 0.5;
    const from = to.clone().add(_b.set((Math.random() - 0.5) * 800, 1300 + Math.random() * 400, (Math.random() - 0.5) * 800));
    this.lightning.strike(from, to);
    this.C.env.lightning = Math.min(1, 0.6 + 0.6 * k);
    this.flash = 1;
    this.sfx.thunder(to.distanceTo(camPos), k);
  },

  // Гроза над островом: предрассветный час, ливень; молнии ставит сцена
  storm(on) {
    const env = this.C.env;
    if (on) {
      this.envWas ||= { hour: env.hour, weather: env.weatherIndex, tropic: env.tropic, timeScale: env.timeScale, nextLightning: env.nextLightning };
      env.hour = 5.2;
      env.tropic = false;
      env.weatherIndex = 3;
      env.timeScale = 0;
      env.nextLightning = 1e9;
    }
    env.envDirty = true;
    env.applyAtmosphere();
  },

  // Серый рассвет после грозы: дождь редеет
  dawn(h) {
    const env = this.C.env;
    this.envWas ||= { hour: env.hour, weather: env.weatherIndex, tropic: env.tropic, timeScale: env.timeScale, nextLightning: env.nextLightning };
    env.hour = h;
    env.tropic = false;
    env.weatherIndex = 1;
    env.timeScale = 0;
    env.nextLightning = 1e9;
    env.lightning = 0;
    env.envDirty = true;
    env.applyAtmosphere();
  },

  update(C, dt, realDt) {
    const S = C.scene;
    if (S.on) {
      this.fn?.(dt, realDt);
      this.fn2?.(dt, realDt);
      this.cam?.(dt, realDt);
    }
    const cam = C.camera.position, st = this.st;
    // Глаза Ксарга разгораются перед выстрелом
    if (this.eyeRamp != null) this.eyeGlow = Math.min(1, (S.t - this.eyeRamp) / 1.1);
    // Люди и Ксарг
    if (this.cast) for (const k in this.cast) this.cast[k].update(dt);
    if (this.xarg?.root.visible) this.xarg.tick(dt, cam);
    // Илира в кабине: в осях корабля
    if (this.inCabin) {
      const cab = this.cabin, il = this.cast.ilira;
      cab.group.updateMatrixWorld(true);
      il.pos.copy(cab.kneelAt).applyMatrix4(cab.group.matrixWorld);
      il.q = (il.q || new THREE.Quaternion()).copy(this.ship.group.quaternion).multiply(_q.setFromAxisAngle(UP, Math.PI));
      il.look = _a.copy(cab.podAt).applyMatrix4(cab.group.matrixWorld).clone();
    }
    // Звезда дома Вэйр: на груди Илиры, в пути к сыну, на пелёнке
    if (this.star && this.cast) {
      const il = this.cast.ilira;
      if (this.starAt === 'chest' || this.starAt === 'move') {
        il.bone('Spine2', _a);
        _b.set(0, 0, 1).applyQuaternion(il.group.quaternion);
        _a.addScaledVector(_b, 0.15).addScaledVector(UP, 0.06);
        if (this.starAt === 'move') {
          this.starMove = Math.min(1, (this.starMove || 0) + dt / 2);
          this.baby.group.localToWorld(_c.set(0, 0.115, 0.06));
          _a.lerp(_c, THREE.MathUtils.smoothstep(this.starMove, 0, 1));
        }
        this.star.group.position.copy(_a);
        this.star.group.visible = il.visible;
      }
      this.star.update(dt);
    }
    // Плащ-одеяло, капсула, кольцо, искра семени
    const pod = this.pod;
    if (pod?.group.visible) {
      if (this.lidTo != null) pod.lidK += (this.lidTo - pod.lidK) * Math.min(1, dt * 1.6);
      this.podT = (this.podT || 0) + dt;
      const beat = pod.shine(this.podK ?? 1, this.podT);
      if (beat && !this.podBeat && this.podDown) this.sfx?.pulse(0.4 * (this.podK ?? 1), pod.group.position);
      this.podBeat = beat;
    }
    if (this.ring?.group.visible) this.ring.update(dt, C.env.sunDir);
    this.mglow?.update(dt);
    if (this.crystalOn && this.xarg) {
      kinBone(this.xarg, 'RightHand', _a);
      this.crystal.position.copy(_a);
      if (this.crystal.parent !== C.root) C.root.add(this.crystal);
      this.crystal.visible = true;
      this.crystal.material.opacity = 0.7 + 0.3 * Math.sin(S.t * 5);
    } else if (this.crystal) this.crystal.visible = false;
    if (this.seed) {
      const s = this.seed;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      this.seedS.position.lerpVectors(s.a, s.b, k);
      this.seedS.position.y += Math.sin(k * Math.PI) * 900;
      this.seedS.visible = k < 1;
      this.seedS.scale.setScalar(Math.max(0.6, this.seedS.position.distanceTo(cam) * 0.008));
      this.seedTrail.push(this.seedS.position, 20);
      if (k >= 1) this.seed = null;
    }
    // Восход в финальном плане
    if (this.sunrise) {
      const R = this.sunrise;
      R.t += dt;
      C.env.hour = R.h0 + (R.h1 - R.h0) * Math.min(1, R.t / R.dur);
      C.env.envDirty = true;
    }
    // Свет кабины: вспышка звезды на панели, мигание после выстрела
    const ship = this.ship;
    if (ship?.group.visible) {
      this.cabinFlare = Math.max(0, (this.cabinFlare || 0) - dt * 0.8);
      this.cabinBlink = Math.max(0, (this.cabinBlink || 0) - dt);
      const blink = this.cabinBlink > 0 && Math.sin(S.t * 31) > 0.2 ? 0.25 : 1;
      ship.innerMat.color.copy(ship.innerBase ||= ship.innerMat.color.clone()).multiplyScalar(blink * (1 + 3 * this.cabinFlare));
      ship.update(dt, { rain: this.ring?.group.visible ? 1 : 0 });
    }
    this.flash = Math.max(0, (this.flash || 0) - dt * 3);
    this.cabin?.update(dt, this.flash);
    for (const T of [this.shipTrail, this.fireTrail, this.smokeTrail, this.xTrail, this.seedTrail]) T?.update(cam);
    this.shock?.update(dt);
    this.shards?.update(dt);
    this.sparks?.update(dt);
    this.lightning?.update(realDt, cam);
  },

  // Пролог кончился (или его пропустили): всё убрать, утро над островом
  finish(played) {
    const C = this.C;
    if (!C || C.chapter?.run !== this) return;
    this.ending = true;
    this.cleanup();
    C.score.stop(played ? 4 : 0.5);
    C.complete();
  },

  // Мир — как после пролога (утро), герой на берегу, где нашли капсулу
  cleanupWorld() {
    const C = this.C, P = C.player, env = C.env;
    for (const o of [this.ship?.group, this.pod?.group, this.xarg?.root, this.samLantern, this.seedS, this.crystal]) if (o) o.visible = false;
    if (this.cast) for (const k in this.cast) this.cast[k].show(false);
    if (this.baby) this.baby.group.visible = false;
    this.ring?.show(false);
    this.mglow?.off();
    this.sunrise = null;
    if (this.envWas) {
      env.hour = 7.2;
      env.weatherIndex = 0;
      env.tropic = false;
      env.timeScale = this.envWas.timeScale;
      env.nextLightning = 8;
      env.lightning = 0;
      env.envDirty = true;
      env.applyAtmosphere();
      this.envWas = null;
    }
    C.setStage(null);
    C.lights.release();
    P.root.visible = true;
    const E = this.E;
    if (E) {
      const p = E.pod.clone().addScaledVector(E.sea, -14);
      p.y = landY(p.x, p.z) + 0.05;
      P.pos.copy(p);
      C.camRig.yaw = Math.atan2(-E.sea.x, -E.sea.z) + Math.PI;
      C.camRig.pitch = -0.05;
    }
    P.vel.set(0, 0, 0);
    P.grounded = false;
  },

  cleanup() {
    const C = this.C, P = C.player;
    this.fn = this.fn2 = this.cam = null;
    this.podDown = false;
    this.podFly = null;
    this.podK = 1;
    this.lidTo = null;
    this.eyeK = 0;
    this.eyeGlow = 0;
    this.eyeRamp = null;
    this.burnK = 0;
    this.cockpitPush = 0;
    this.xGoal = null;
    this.xHover = false;
    this.inCabin = false;
    this.crystalOn = false;
    this.seed = null;
    this.noBolts = false;
    this.stopLoops(0.5);
    this.sfx?.stopAll(0.5);
    for (const T of [this.shipTrail, this.fireTrail, this.smokeTrail, this.xTrail, this.seedTrail]) T?.clear();
    this.shards?.clear(); this.sparks?.clear(); this.shock?.clear();
    this.eyeBeam?.off();
    if (this.lightning) { this.lightning.t = -1; this.lightning.mesh.visible = false; this.lightning.glow.visible = false; this.lightning.light.intensity = 0; }
    this.flare?.update(C.camera, XARRON_ORIGIN, 0);
    if (this.streaks) { this.streaks.k = 0; this.streaks.lines.visible = false; }
    if (this.cabin) this.cabin.group.visible = false;
    if (this.xGate) this.xGate.open = 1;
    const wh = C.world.wormhole;
    if (wh && this.flownWas !== undefined) { wh.flown = this.flownWas; wh.save?.(); this.flownWas = undefined; }
    // Люди и предметы — обратно на свои места (к следующему запуску)
    if (this.cast && this.st) this.resetPeople();
    if (this.pod) { C.root.add(this.pod.group); this.pod.baby.group.visible = true; this.pod.lidK = 0; }
    if (this.cast?.sam && this.samLantern) { this.cast.sam.lantern = this.samLantern; this.samLantern = null; }
    this.cleanupWorld();
    if (!(this.ending && this.toCh1())) document.getElementById('story-fade').classList.remove('on');
    this.ending = false;
    if (P.driven === this.hold) P.driven = null;
  },

  stop(C) {
    this.gen = (this.gen || 0) + 1;
    if (this.C) this.cleanup();
    C.score.stop(0.3);
  },
};
