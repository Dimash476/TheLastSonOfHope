import * as THREE from 'three';
import { aimBlow, reelHit } from '../player/model.js';
import { groundHeight, inRiver } from '../world/layout.js';
import { clamp, damp, lerp, smoothstep } from '../utils.js';
import { Fleet } from './fleet.js';

// Конец боя. Это сцена, а не надпись: управление забрано, всё читается в кадре.
//  strike  — последний удар вязнет во времени, музыка обрывается, слышно только сам удар;
//  fall    — его уносит и бьёт о город: сперва глазами героя, потом с земли;
//  dust    — пыль и тишина;
//  descend — герой спускается сквозь дым и встаёт на краю воронки;
//  walk    — идёт к нему пешком;
//  words   — генерал приподнимается и договаривает. Он повержен, но жив: швы на доспехе тускнеют;
//  knee    — герой опускается на колено: сил больше нет;
//  depart  — в небе из прыжка выходят сотни кораблей Ксаррона, флагман встаёт над воронкой,
//            генерал и уцелевший десант поднимаются к нему по колонне света, и флот уходит;
//  crane   — камера поднимается и показывает, что осталось от города, и всё уходит в чёрное.

const UP = new THREE.Vector3(0, 1, 0);
const RUBBLE = new THREE.Color(0x6a635c);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const CITY_R = 800;       // м: куда бы его ни унесло, падает в город
const HIGH = 900;         // м над землёй: выше этого герой снижается вместе с ним
const LAST_T = 1.15;      // с: последние секунды падения снимаем с земли
const LAST_V = 2600;      // м/с: быстрее его в этом кадре просто не разглядеть
const RIM = 8;            // м от тела до места, где встаёт герой
const STOP = 2.4;         // м: где останавливается
const LIE = Math.PI / 2 * 0.98, PROPPED = 1.0;
// Подъём к флагману (25–31.3 с сцены) идёт за 2,9 с: смотреть на долгий полёт скучно, дальше всё раньше на 3,4 с
const RISE0 = 25, RISE1 = 31.3, RISE_LEN = 2.9;
const sceneT = (t) => (t < RISE0 ? t : t < RISE0 + RISE_LEN ? RISE0 + (t - RISE0) * (RISE1 - RISE0) / RISE_LEN : t + RISE1 - RISE0 - RISE_LEN);
const BEAM_SOUND = 8;    // с: гул колонны звучит пару кругов (петля 4 с) и стихает, свет остаётся

// [с какой секунды, текст, сколько висит]
const WORDS = [
  [0.7, 'Ты видел один корабль… Их сотни.', 4],
  [5.4, 'Пусть приходят.', 2.4],
  [8.4, 'Ты мог… стоять рядом со мной.', 3.2],
  [12, 'Сын Ксаррона…', 2.2],
];

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion();

function headOf(model, body, out) {
  const b = model.skinned?.bone('Head');
  return b ? b.getWorldPosition(out) : out.copy(body).addScaledVector(UP, 0.65);
}

export class Finale {
  constructor(inv) {
    this.inv = inv;
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
    this.dir = new THREE.Vector3(0, 0, 1);
    this.side = new THREE.Vector3(1, 0, 0);
    this.strikeSide = new THREE.Vector3(1, 0, 0);
    this.rim = new THREE.Vector3(1, 0, 0);
    this.holeDir = new THREE.Vector3(0, 0, -1);
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.heroFrom = new THREE.Vector3();
    this.heroAt = new THREE.Vector3();
    this.heroStop = new THREE.Vector3();
    this.camFix = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.spinAxis = new THREE.Vector3(1, 0, 0);
    this.q0 = new THREE.Quaternion();
    this.yawQ = new THREE.Quaternion();
    this.$fade = document.getElementById('inv-fade');
    this.driven = () => this.drive();
    this.state = null;
    this.t = 0;
    this.fleet = new Fleet(inv.scene, inv.ship, inv.world);
    this.left = new THREE.Vector3();
    this.carryQ = new THREE.Quaternion();
    this.headX = new THREE.Vector3();
    this.headH = new THREE.Vector3();
    this.crew = [];
  }

  get on() { return !!this.state; }
  // Пропустить можно, когда последний удар уже показан
  get skippable() { return !!this.state && this.state !== 'init' && this.state !== 'strike'; }

  reset() {
    const I = this.inv, P = I.player;
    if (this.state) {
      if (P.driven === this.driven) P.driven = null;
      P.poseQ = null;
      P.blow = null;
      P.lockDir = null;
      if (I.camRig.shot === this.shot) I.camRig.shot = null;
      I.world.audio?.setMuffle?.(0);
      if (I.xarg) I.xarg.anim.prop = 0;
      for (const m of I.world.effects.craters) m.material.color.setScalar(1);
    }
    this.fleet.hide();
    I.boardTo = null;
    I.fx.clearSky = false;
    I.world.fire.smokeK = 1;
    for (const c of this.crew) {
      const k = c.s;
      k.poseQ = null;
      k.slamming = false;
      k.anim.bearL = k.anim.bearR = 0;
      if (k.state === 'held') { k.state = 'gone'; k.root.visible = false; }
    }
    this.crew = [];
    if (I.xarg) I.xarg.anim.carried = 0;
    this.calm(false);
    this.state = null;
    this.$fade?.classList.remove('on');
  }

  // Удар уже попал. Сцена начнётся со следующего кадра: сейчас ещё идёт расчёт этого удара
  begin(dir) {
    if (this.state) return;
    this.dir.copy(dir);
    this.go('init');
  }

  go(state) {
    this.state = state;
    this.t = 0;
  }

  // Город после боя пуст: ни машин на ходу, ни прохожих
  calm(on) {
    const W = this.inv.world;
    if (W.traffic) W.traffic.calm = on;
    if (W.people) W.people.calm = on;
  }

  start() {
    const I = this.inv, P = I.player, X = I.xarg, St = I.story;
    if (I.chain.kin) I.chain.end(true);
    if (I.seize.kin) I.seize.reset();
    St.cancel();
    St.radioT = 0;
    St.radioQ.length = 0;
    St.$radio.classList.add('hidden');
    // Бой окончен: недосказанное в бою не должно всплыть поверх сцены
    I.subQ.length = 0;
    I.subT = 0;
    I.el.sub.classList.add('hidden');
    I.setCine(true);
    I.slowT = 0;
    this.calm(true);
    X.clearShot();
    X.go('scene');
    // Повержен у земли — у него остался флаг «лежит», и модель каждый кадр прижималась бы к земле:
    // десант улетал бы к флагману без него. Тело дальше ведёт сцена
    X.deadDown = false;
    X.knock = 99;
    X.vel.set(0, 0, 0);
    X.blow = null;
    X.poseQ = X.quat.clone();
    X.grounded = false;
    X.reel.ext = true;
    reelHit(X.reel, 1.35, 1);
    X.model.setRage(0.8);
    P.driven = this.driven;
    P.punchT = -1;
    P.charge = 0;
    P.lasering = false;
    P.dashT = 0;
    P.slamming = false;
    P.falling = false;
    P.knockT = 0;
    P.boosting = false;
    P.grounded = false;
    P.poseQ = P.quat.clone();
    P.lockDir = new THREE.Vector3();
    P.blow = { side: 'R', f: 1.35, k: 1, pitch: 0.35, kind: 'straight' };
    // Линия удара и поперёк неё кадр
    _a.subVectors(X.c, I.heroC);
    if (_a.lengthSq() > 0.01) this.dir.copy(_a);
    this.dir.normalize();
    this.side.crossVectors(this.dir, UP);
    if (this.side.lengthSq() < 0.01) this.side.set(1, 0, 0);
    this.side.normalize();
    this.pickStrikeSide();
    I.fx.finalBlow(this.jaw(_b).clone(), this.dir.clone());
    I.theme.cut();
    I.world.audio?.setMuffle?.(1);
    I.camRig.shot = this.shot;
    this.go('strike');
  }

  // Куда приходится кулак: перед лицом, на линии удара
  jaw(out) {
    const X = this.inv.xarg;
    return headOf(X.model, X.c, out).addScaledVector(this.dir, -0.16);
  }

  // Откуда снимать сам удар: поперёк его линии и так, чтобы между камерой и бойцами не было дома
  pickStrikeSide() {
    const I = this.inv, city = I.world.city, up = _c.crossVectors(this.dir, this.side).normalize();
    _a.lerpVectors(I.heroC, I.xarg.c, 0.5);
    for (const a of [0, Math.PI, 0.6, Math.PI - 0.6, -0.6, Math.PI + 0.6, 1.2, Math.PI - 1.2, Math.PI / 2]) {
      _b.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      let clear = true;
      for (let r = 1; clear && r <= 6; r++) clear = !city.isInside(_d.copy(_a).addScaledVector(_b, r));
      if (clear) { this.strikeSide.copy(_b); return; }
    }
    this.strikeSide.copy(this.side);
  }

  // ---------------------------------------------------------------- тела: из player.driven
  drive() {
    const I = this.inv, P = I.player, X = I.xarg, rdt = I.realDt, b = P.blow;
    if (this.state === 'init') return;
    P.idleT = 0;
    if (this.state === 'strike') {
      // Кулак доходит за миг настоящего времени, дальше всё вязнет
      // Запястье ведём точно к челюсти: тело встаёт так, как этого требует вытянутая рука
      this.jaw(_a).addScaledVector(this.dir, -0.1).sub(P.model.fistWorldPos('R', _b));
      P.pos.addScaledVector(_a, 1 - Math.exp(-22 * rdt));
      P.vel.set(0, 0, 0);
      P.lockDir.copy(this.dir);
      b.f = b.f < 2 ? Math.min(2, b.f + rdt * 5.4) : Math.min(2.3, b.f + rdt * 0.2);
      aimBlow(P.poseQ, this.dir, b, rdt, 16);
      // Голова уходит сразу и так и висит: пружина вернула бы её раньше, чем кончится кадр
      X.reel.k = damp(X.reel.k, 1.25, 16, rdt);
      X.reel.h = damp(X.reel.h, 0.7, 2.2, rdt);
      X.reel.v = X.reel.hv = 0;
      if (this.t > 0.5) X.pos.addScaledVector(this.dir, rdt * 1.4);
      return;
    }
    // Рука опускается сама, сцена её уже не держит
    if (b) {
      b.f += rdt * 1.3;
      if (b.f > 2.55) b.k = Math.max(0, 1 - (b.f - 2.55) / 0.45);
      if (b.f >= 3) { P.blow = null; P.poseQ = null; }
    }
    if (this.state === 'fall') { this.fallBody(rdt); this.fallHero(rdt); return; }
    if (this.state === 'dust') { this.hover(rdt); return; }
    if (this.state === 'descend') { this.descendHero(rdt); return; }
    // Дальше он на земле
    P.vel.set(0, 0, 0);
    P.grounded = true;
    P.pos.y = this.heroAt.y;
    if (this.state === 'walk' && this.t > 1.7) {
      _a.subVectors(this.heroStop, P.pos).setY(0);
      const l = _a.length();
      if (l > 0.03) {
        _a.divideScalar(l);
        const sp = Math.min(1.7, l * 3);
        P.vel.copy(_a).multiplyScalar(sp);
        P.pos.addScaledVector(_a, sp * rdt);
      }
    }
  }

  // Висит там, откуда ударил, и смотрит вниз
  hover(rdt) {
    const I = this.inv, P = I.player;
    P.vel.multiplyScalar(Math.exp(-4 * rdt));
    P.pos.addScaledVector(P.vel, rdt);
    _a.subVectors(I.xarg.c, I.heroC);
    if (_a.lengthSq() > 1) P.lockDir.copy(_a).normalize();
  }

  // ---------------------------------------------------------------- падение генерала
  startFall() {
    const I = this.inv, X = I.xarg, P = I.player, to = this.to;
    _a.set(this.dir.x, 0, this.dir.z);
    if (_a.lengthSq() < 0.01) _a.set(this.side.z, 0, -this.side.x);
    _a.normalize();
    const h0 = X.pos.y - Math.max(0, groundHeight(X.pos.x, X.pos.z));
    const L = clamp(h0 * 0.45, 90, 420);
    to.set(X.pos.x + _a.x * L, 0, X.pos.z + _a.z * L);
    const r = Math.hypot(to.x, to.z);
    if (r > CITY_R) { to.x *= CITY_R / r; to.z *= CITY_R / r; }
    for (let i = 0; i < 14 && (inRiver(to.x, to.z) || inRiver(to.x + 12, to.z) || inRiver(to.x - 12, to.z)); i++) {
      to.x += (Math.random() - 0.5) * 90;
      to.z += (Math.random() - 0.5) * 90;
    }
    to.y = Math.max(0, groundHeight(to.x, to.z));
    this.from.copy(X.pos);
    this.fallT = clamp(X.pos.distanceTo(to) / 1500, 1.7, 5.5);
    this.ang = 0;
    this.q0.copy(X.poseQ);
    this.spinAxis.copy(this.side).addScaledVector(_a, 0.35).normalize();
    // С большой высоты герой снижается следом, иначе оба пропадут из вида
    this.heroFrom.copy(P.pos);
    this.heroAt.copy(P.pos);
    if (P.pos.y > to.y + HIGH) this.heroAt.copy(to).addScaledVector(_a, -240).setY(to.y + HIGH);
    X.reel.ext = false;
    _b.subVectors(to, X.pos).normalize();
    I.fx.chainRelease(X.c, _b.clone(), 6, true, X);
    I.fx.play('sonicBoom', { gain: 0.9 });
    I.timeScale = 1;
    this.fixGroundCam();
    this.go('fall');
  }

  // Точка на земле, откуда видно место падения: сбоку от линии полёта и не внутри дома
  fixGroundCam() {
    const city = this.inv.world.city, to = this.to, a0 = Math.atan2(this.side.z, this.side.x);
    for (let i = 0; i < 10; i++) {
      const a = a0 + i * 0.63, h = 7 + i * 3;
      this.camFix.set(to.x + Math.cos(a) * 84, 0, to.z + Math.sin(a) * 84);
      this.camFix.y = Math.max(0, groundHeight(this.camFix.x, this.camFix.z)) + h;
      let clear = true;
      for (let u = 0; clear && u < 0.9; u += 0.1) clear = !city.isInside(_a.lerpVectors(this.camFix, to, u).setY(to.y + h));
      if (clear) return;
    }
    this.camFix.y = to.y + 60;
  }

  fallBody(rdt) {
    const I = this.inv, X = I.xarg, u = clamp(this.t / this.fallT, 0, 1), h = u * u * (3 - 2 * u);
    this.prev.copy(X.pos);
    X.pos.set(lerp(this.from.x, this.to.x, h), this.to.y + this.fallLeft(this.from.y - this.to.y), lerp(this.from.z, this.to.z, h));
    _a.subVectors(X.pos, this.prev);
    const speed = _a.length() / Math.max(rdt, 1e-3);
    X.vel.copy(_a).divideScalar(Math.max(rdt, 1e-3));
    if (Math.min(this.prev.y, X.pos.y) < 700) I.chain.ram(this.prev, X.pos, speed);
    this.ang += rdt * 2.4;
    X.poseQ.copy(this.q0).premultiply(_q.setFromAxisAngle(this.spinAxis, this.ang));
    const hot = smoothstep(1400, 3200, speed) * smoothstep(800, 3000, X.pos.y);
    I.fx.setLoop('entry', hot * 0.8, 0.3);
    if (hot > 0.02) I.story.plasma.update(rdt, _c.copy(X.c).addScaledVector(_b.copy(_a).normalize(), 2), _b, hot, 0.6);
    else I.story.plasma.hide();
    // Дымный след: с земли его видно раньше, чем его самого
    if (speed > 400 && X.pos.y < 5000) {
      for (let k = 0; k < 3; k++) I.world.dust.burst(_c.lerpVectors(this.prev, X.pos, k / 3).addScaledVector(UP, 1), 1, { size: [9, 18], speed: 3, life: [1.4, 3], color: 0x4f483f, alpha: 0.6 });
    }
  }

  // Сколько ещё лететь. С большой высоты на смене кадра скорость падает: иначе с земли его не увидеть
  fallLeft(H) {
    const left = Math.max(0, this.fallT - this.t), last = LAST_V * LAST_T;
    if (H > last && left <= LAST_T) return LAST_V * left;
    if (H > last) { const u = this.t / (this.fallT - LAST_T); return last + (H - last) * (1 - u * u); }
    const u = clamp(this.t / this.fallT, 0, 1);
    return H * (1 - u * u);
  }

  fallHero(rdt) {
    const I = this.inv, P = I.player, u = clamp(this.t / (this.fallT - LAST_T), 0, 1), h = u * u * (3 - 2 * u);
    _a.copy(P.pos);
    P.pos.set(lerp(this.heroFrom.x, this.heroAt.x, h), this.heroAt.y + (this.heroFrom.y - this.heroAt.y) * (1 - u * u), lerp(this.heroFrom.z, this.heroAt.z, h));
    P.vel.subVectors(P.pos, _a).divideScalar(Math.max(rdt, 1e-3));
    _a.subVectors(I.xarg.c, I.heroC);
    if (_a.lengthSq() > 1) P.lockDir.copy(_a).normalize();
  }

  // Удар о землю: воронка, ударная волна, и генерал лежит в центре
  impact() {
    const I = this.inv, X = I.xarg, P = I.player, to = this.to;
    I.story.plasma.hide();
    I.fx.setLoop('entry', 0, 0.05);
    I.world.audio?.setMuffle?.(0);
    I.fx.meteor(to.clone(), 0.72);
    // Дно воронки снимаем в упор: чуть светлее обычного, чтобы тёмная броня на нём читалась
    for (const m of I.world.effects.craters) if (m.visible && m.position.distanceTo(to) < 80) m.material.color.setScalar(2.4);
    I.fx.after(1.4, () => I.fx.play('towerFall', { gain: 0.55 }));
    // Лежит ногами к герою: тот подойдёт и посмотрит ему в лицо
    _a.subVectors(I.heroC, to).setY(0);
    if (_a.lengthSq() < 4) _a.copy(this.side).setY(0);
    this.rim.copy(_a.normalize());
    this.yawQ.setFromAxisAngle(UP, Math.atan2(this.rim.x, this.rim.z));
    this.tilt = LIE;
    this.placeBody();
    X.vel.set(0, 0, 0);
    X.knock = 0;
    X.grounded = true;
    X.groundY = to.y;
    X.downK = 1;
    X.anim.prop = 0;
    this.side.set(-this.rim.z, 0, this.rim.x);
    // Столб дыма встаёт за телом, а не на нём: с верхнего кадра он закрыл бы обоих
    for (const s of I.fx.columns) if (s.pos.distanceToSquared(to) < 100) s.pos.addScaledVector(this.rim, -34);
    // Воронка горит: огонь по краям и за спиной у него, чтобы кадр не тонул в чёрном. Со стороны героя огня нет
    const rimA = Math.atan2(this.rim.z, this.rim.x);
    for (const [da, r, size] of [[1.5, 11, 1.6], [2.1, 7.5, 1.3], [2.75, 12, 2], [3.5, 8.5, 1.4], [4.15, 13, 1.8], [4.8, 10, 1.3]]) {
      I.world.fire.add(_a.set(to.x + Math.cos(rimA + da) * r, to.y + 0.6, to.z + Math.sin(rimA + da) * r).clone(), { size, life: 60 });
    }
    this.emberT = 0;
    this.heroAt.copy(to).addScaledVector(this.rim, RIM);
    this.heroAt.y = Math.max(0, groundHeight(this.heroAt.x, this.heroAt.z));
    this.heroStop.copy(to).addScaledVector(this.rim, STOP);
    P.vel.set(0, 0, 0);
    I.story.radio('ШТАБ: Падение в центре города. Ничего не видно. Кто-нибудь, ответьте.', 5.5);
    this.go('dust');
  }

  placeBody() {
    const X = this.inv.xarg, to = this.to;
    X.pos.set(to.x, to.y + 0.18 + (LIE - this.tilt) * 0.08 - 1, to.z);
    X.poseQ.copy(this.yawQ).multiply(_q.setFromAxisAngle(AXIS_X, -this.tilt));
  }

  // Угли летят, огонь отсвечивает на обоих
  ambient(realDt) {
    const W = this.inv.world, to = this.to;
    W.debris.clearAround(to.x, to.z, 16, 0.8);
    W.animals.clearAround(to, 40);
    _a.copy(to).addScaledVector(this.rim, -2.5).addScaledVector(this.side, 3).setY(to.y + 2.5);
    W.effects.flash(_a, 7 + Math.sin(this.t * 11) * 1.1 + Math.sin(this.t * 23) * 0.7);
    this.emberT -= realDt;
    if (this.emberT > 0) return;
    this.emberT = 0.05 + Math.random() * 0.09;
    const a = Math.random() * Math.PI * 2, r = 1.5 + Math.random() * 9;
    _a.set(to.x + Math.cos(a) * r, to.y + 0.3 + Math.random() * 1.5, to.z + Math.sin(a) * r);
    W.sparks.burst(_a, 1, { size: [0.03, 0.09], speed: 1.2, life: [1.4, 3.2], color: 0xffa050 });
    if (Math.random() < 0.12) W.dust.burst(_a, 1, { size: [2, 5], speed: 0.8, life: [3, 6], rise: 1.4, color: 0x5a524a, alpha: 0.32 });
  }

  // ---------------------------------------------------------------- герой спускается
  startDescend() {
    const I = this.inv, P = I.player;
    const W = I.world, to = this.to;
    W.debris.clearAround(to.x, to.z, 34);
    // Мелкий щебень вокруг: дно воронки не пустое. Дорожка, по которой он пойдёт, чистая
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * 19, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x * this.side.x + z * this.side.z) < 1.3 && x * this.rim.x + z * this.rim.z > 0) continue;
      const s = 0.2 + Math.random() * Math.random() * 1;
      W.debris.spawn(to.x + x, to.y + s, to.z + z, s * (0.7 + Math.random() * 0.8), s, s * (0.7 + Math.random() * 0.8), 0, -1, 0, RUBBLE);
    }
    this.heroFrom.copy(P.pos);
    this.descT = clamp(P.pos.distanceTo(this.heroAt) / 300, 3.4, 6);
    P.lockDir.copy(this.rim).negate();
    this.go('descend');
  }

  descendHero(rdt) {
    const I = this.inv, P = I.player, u = clamp(this.t / this.descT, 0, 1), e = 1 - Math.pow(1 - u, 2.4);
    this.prev.copy(P.pos);
    P.pos.lerpVectors(this.heroFrom, this.heroAt, e);
    _a.subVectors(P.pos, this.prev);
    const speed = _a.length() / Math.max(rdt, 1e-3);
    P.vel.copy(_a).divideScalar(Math.max(rdt, 1e-3));
    if (speed > 120 && Math.min(this.prev.y, P.pos.y) < 700) I.chain.ram(this.prev, P.pos, speed);
    _a.subVectors(this.to, P.pos).setY(0);
    if (_a.lengthSq() > 0.01) P.lockDir.copy(_a).normalize();
    if (u >= 1) this.land();
  }

  land() {
    const I = this.inv, P = I.player, W = I.world;
    P.pos.copy(this.heroAt);
    P.vel.set(0, 0, 0);
    P.grounded = true;
    P.groundY = this.heroAt.y;
    P.landT = 1.9;
    _a.copy(P.pos).setY(P.pos.y + 0.3);
    W.dust.burst(_a, 18, { size: [2, 6], speed: 11, life: [0.8, 2], flat: true });
    W.effects.shockwave(_a.clone(), { type: 'ring', radius: 9, life: 0.6, opacity: 0.45 });
    I.fx.play('slam', { gain: 0.35, pos: P.pos });
    I.theme.shot('fallen', undefined, 0.95);
    this.spoken = 0;
    this.wordsPlan = -1;
    this.go('walk');
  }

  // ---------------------------------------------------------------- кадр
  update(realDt) {
    const I = this.inv, S = this.shot;
    if (!this.state || this.state === 'done') return;
    if (this.state === 'init') this.start();
    this.t += realDt;
    if (I.camRig.shot !== S) I.camRig.shot = S;
    if (['descend', 'walk', 'words', 'knee', 'depart', 'crane'].includes(this.state)) this.ambient(realDt);
    this.fleet.update(realDt);
    switch (this.state) {
      case 'strike': this.strikeFrame(realDt); break;
      case 'fall': this.fallFrame(); break;
      case 'dust': this.dustFrame(); break;
      case 'descend': this.descendFrame(); break;
      case 'walk': this.walkFrame(); break;
      case 'words': this.wordsFrame(); break;
      case 'knee': this.kneeFrame(); break;
      case 'depart': this.departFrame(); break;
      case 'crane': this.craneFrame(); break;
      default:
    }
    if (this.state !== 'strike') S.fov = Math.max(5, S.fov - I.fx.zoom * 0.5);
    // Камера не под землёй и не в стене: если попала в дом, подъезжает ближе к тому, на кого смотрит
    const city = I.world.city, gy = Math.max(0, groundHeight(S.pos.x, S.pos.z)) + 0.4;
    if (S.pos.y < gy) S.pos.y = gy;
    if (city.isInside(S.pos)) {
      _a.copy(S.pos);
      for (let k = 0.85; k > 0.05 && city.isInside(S.pos); k -= 0.15) S.pos.lerpVectors(S.look, _a, k);
    }
  }

  strikeFrame(realDt) {
    const I = this.inv, S = this.shot, X = I.xarg, E = I.world.effects;
    I.timeScale = 0.05;
    // Экранные следы удара живут во времени игры, а оно почти стоит: без этого кадр так и остался бы белым
    E.screenFlash *= Math.exp(-9 * realDt);
    E.impact *= Math.exp(-5 * realDt);
    E.fovKick *= Math.exp(-6 * realDt);
    this.jaw(_b);
    _a.lerpVectors(I.heroC, X.c, 0.5).lerp(_b, 0.5);
    S.pos.copy(_a).addScaledVector(this.strikeSide, 5 - this.t * 0.5).addScaledVector(UP, 0.2).addScaledVector(this.dir, -0.4);
    S.look.copy(_a);
    S.fov = 30;
    if (this.t > 1.25) this.startFall();
  }

  fallFrame() {
    const I = this.inv, S = this.shot, X = I.xarg, left = this.fallT - this.t;
    if (left > LAST_T) {
      // Глазами героя: длинный объектив ведёт падающее тело
      _a.subVectors(X.c, I.heroC);
      const d = _a.length();
      _a.divideScalar(d || 1);
      S.pos.copy(I.heroC).addScaledVector(_a, -3.2).addScaledVector(UP, 0.9).addScaledVector(this.side, 1.1);
      S.look.copy(X.c);
      S.fov = clamp(46 * 30 / Math.max(d, 1), 7, 46);
    } else {
      // С земли: он идёт на кадр
      S.pos.copy(this.camFix);
      S.look.lerpVectors(X.c, _a.copy(this.to).addScaledVector(UP, 4), 1 - clamp(left / LAST_T, 0, 1));
      S.fov = lerp(56, 20, clamp(X.pos.distanceTo(this.camFix) / 1800, 0, 1));
    }
    if (left <= 0) this.impact();
  }

  dustFrame() {
    const S = this.shot;
    S.pos.copy(this.camFix);
    S.look.copy(this.to).addScaledVector(UP, 4 + this.t * 0.8);
    S.fov = 56;
    if (this.t > 3) this.startDescend();
  }

  descendFrame() {
    const I = this.inv, S = this.shot;
    // От тела вверх: он спускается сквозь дым
    S.pos.copy(this.to).addScaledVector(this.rim, -3.4).addScaledVector(this.side, 2).addScaledVector(UP, 0.9);
    S.look.copy(I.heroC);
    S.fov = clamp(44 * 16 / Math.max(S.pos.distanceTo(I.heroC), 1), 8, 44);
  }

  walkFrame() {
    const I = this.inv, S = this.shot, P = I.player, to = this.to;
    // Идёт на камеру, у нижнего края кадра лежит генерал
    S.pos.copy(to).addScaledVector(this.rim, -3.1).addScaledVector(this.side, 0.9).addScaledVector(UP, 0.95);
    S.look.lerpVectors(this.heroStop, I.heroC, 0.75);
    S.look.y = lerp(to.y + 0.7, I.heroC.y, 0.6);
    S.fov = 36;
    if (this.t > 1.7 && P.pos.distanceTo(_a.copy(this.heroStop).setY(P.pos.y)) < 0.05) this.go('words');
  }

  wordsFrame() {
    const I = this.inv, S = this.shot, X = I.xarg, P = I.player, t = this.t;
    while (this.spoken < WORDS.length && t >= WORDS[this.spoken][0]) {
      const w = WORDS[this.spoken++];
      I.say(w[1], w[2], true);
    }
    // Приподнимается на локте, потом рука подламывается
    const up = smoothstep(0, 1.8, t), down = smoothstep(13.2, 14.6, t);
    this.tilt = lerp(lerp(LIE, PROPPED, up), LIE, down);
    X.anim.prop = up * (1 - down);
    this.placeBody();
    X.model.setRage(0.8 - 0.55 * smoothstep(11.8, 14.8, t));
    headOf(X.model, X.c, _b);
    headOf(P.model, I.heroC, _c);
    // Камера была привязана к головам напрямую и шаталась из стороны в сторону: голова героя поворачивается
    // за мышью. Герой здесь стоит — его точка держится весь план; за генералом (он приподнимается) — сглаженно, ~0,4 с
    const plan = t < 5 ? 0 : t < 8.2 ? 1 : t < 11.8 ? 2 : 3;
    if (plan !== this.wordsPlan) { this.wordsPlan = plan; this.headX.copy(_b); this.headH.copy(_c); }
    _b.copy(this.headX.lerp(_b, 1 - Math.exp(-2.5 * I.realDt)));
    _c.copy(this.headH);
    _d.subVectors(_c, _b).normalize();
    if (t < 5 || (t >= 8.2 && t < 11.8)) {
      // Через плечо героя вниз, второй раз ближе
      const k = t < 5 ? 0.9 : 0.55;
      S.pos.copy(_c).addScaledVector(_d, k).addScaledVector(this.side, k * 0.6).addScaledVector(UP, 0.15);
      S.look.copy(_b);
      S.fov = t < 5 ? 34 : 28;
    } else if (t < 8.2) {
      // Снизу, его глазами
      S.pos.copy(_b).addScaledVector(_d, 0.5).addScaledVector(this.side, -0.3).addScaledVector(UP, 0.06);
      S.look.copy(_c);
      S.fov = 36;
    } else {
      // Сбоку: рука подламывается, швы гаснут
      S.pos.copy(_b).addScaledVector(this.side, 3 - (t - 11.8) * 0.06).addScaledVector(UP, 0.45).addScaledVector(this.rim, 0.5);
      S.look.copy(_b).addScaledVector(UP, -0.3).addScaledVector(this.rim, 0.25);
      S.fov = 30;
    }
    if (t > 16.6) this.startKnee();
  }

  startKnee() {
    const I = this.inv;
    I.player.landT = 6.2;
    this.camA = Math.atan2(this.side.z, this.side.x) + 0.5;
    I.theme.shot('victory', undefined, 0.95);
    I.fx.after(1.2, () => I.story.radio('ШТАБ: Всем постам. Цель упала. Повторяю, цель упала.', 4.5));
    this.go('knee');
  }

  kneeFrame() {
    const S = this.shot, to = this.to, a = this.camA + this.t * 0.035;
    _a.copy(to).addScaledVector(this.rim, STOP * 0.6);
    S.pos.set(_a.x + Math.cos(a) * 6.2, to.y + 1, _a.z + Math.sin(a) * 6.2);
    S.look.copy(_a).addScaledVector(UP, 0.7);
    S.fov = 38;
    if (this.t > 6) this.startDepart();
  }

  startCrane() {
    const I = this.inv, P = I.player;
    P.lockDir.copy(this.rim);
    this.pickCrane();
    I.story.radio('ШТАБ: Они ушли. Все до одного. Кто-нибудь его видит? …Он стоит. Повторяю, он ещё стоит.', 7);
    this.go('crane');
  }

  // ---------------------------------------------------------------- отлёт
  // ~46 с сцены (на экране ~42,6: подъём к флагману ускорен, см. sceneT), восемь планов:
  //  0–5.5    небо: дым ушёл, корабль за кораблём выходит из прыжка над городом, герой смотрит вверх;
  //  5.5–12.5 флагман: огромный, проходит над камерой и встаёт над воронкой;
  //  12.5–15.5 брюхо закрывает небо, створки ангара расходятся, колонна света падает до земли;
  //  15.5–19  четверо десантников падают по колонне и встают вокруг генерала;
  //  19–25    двое закидывают его руки себе на плечи и поднимают; он смотрит на героя и договаривает;
  //  25–31.5  его несут вверх по колонне, со всего города к флагману поднимается уцелевший десант;
  //  31.5–41  колонна втягивается, ангар закрывается, строй уходит в прыжок, последним — флагман;
  //           в его вспышке над городом проступает чёрная дыра: они ушли через неё, и она осталась коллапсировать;
  //  41–46    снизу из-за спины героя: он смотрит на дыру, по ней идут волны.
  startDepart() {
    const I = this.inv, F = this.fleet, W = I.world, P = I.player;
    // Небо прибрано: дым и пепел боя ушли (смена плана это прячет), пожары почти не дымят
    W.dust.clear();
    for (const s of I.fx.columns) s.t = s.life;
    I.fx.smog = 0;
    I.fx.clearSky = true;
    W.fire.smokeK = 0.08;
    // Фонари у воронки бой давно снёс: снизу ничто не заслоняет брюхо флагмана
    W.props?.lampsNear(this.to.x, this.to.z, 70, (L) => { L.alive = false; W.props.writeLamp(L); });
    // Герой отходит от тела: за ним придут
    this.heroAt.copy(this.to).addScaledVector(this.rim, 24);
    this.heroAt.y = Math.max(0, groundHeight(this.heroAt.x, this.heroAt.z));
    this.heroStop.copy(this.heroAt);
    P.pos.copy(this.heroAt);
    P.lockDir.copy(this.rim).negate();
    P.landT = 0;
    // Строй и флагман смотрят прочь от героя: уходя, флагман уменьшается у него перед глазами
    F.begin(this.to, Math.atan2(-this.rim.x, -this.rim.z));
    this.left.crossVectors(UP, this.rim).normalize();
    this.carryQ.setFromAxisAngle(UP, Math.atan2(this.rim.x, this.rim.z));
    I.fx.play('shipGroan', { gain: 0.8, rate: 0.6 });
    for (let i = 0; i < 12; i++) I.fx.after(0.4 + Math.pow(Math.random(), 1.4) * 5, () => I.fx.play('sonicBoom', { gain: 0.12 + Math.random() * 0.22, rate: 0.7 + Math.random() * 0.4 }));
    I.fx.after(2.5, () => I.story.radio('ШТАБ: Радары… Над городом сотни целей. Сотни! Они просто висят.', 5));
    // Четверо, которые за ним придут: двое несут, двое прикрывают
    const pool = [...I.soldiers].sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0));
    this.crew = pool.slice(0, 4).map((s, i) => {
      s.state = 'held';
      s.root.visible = false;
      s.knock = 0;
      s.downK = 0;
      s.vel.set(0, 0, 0);
      s.poseQ = this.carryQ.clone();
      s.anim.bearL = s.anim.bearR = 0;
      const land = this.to.clone();
      if (i === 0) land.addScaledVector(this.left, 2.4);
      else if (i === 1) land.addScaledVector(this.left, -2.4);
      else land.addScaledVector(this.rim, -3.2).addScaledVector(this.left, i === 2 ? 1.6 : -1.6);
      land.y = Math.max(0, groundHeight(land.x, land.z));
      return { s, land, from: new THREE.Vector3(), t0: 15.5 + i * 0.22, landed: false };
    });
    this.cue = {};
    this.go('depart');
  }

  // Один раз за сцену
  once(key) {
    if (this.cue[key]) return false;
    this.cue[key] = true;
    return true;
  }

  // Уцелевший десант поднимается к флагману из города вокруг воронки: со всех сторон к одной колонне света
  sendRaiders() {
    const I = this.inv, F = this.fleet, crew = this.crew.map((c) => c.s);
    I.boardTo = F;
    let n = 0;
    for (const s of I.soldiers) {
      if (crew.includes(s) || !s.alive || (s.state !== 'gone' && s.state !== 'retreat')) continue;
      const a = n * 2.4 + Math.random() * 0.5, r = 380 + Math.random() * 520;
      s.pos.set(this.to.x + Math.cos(a) * r, this.to.y + 40 + Math.random() * 160, this.to.z + Math.sin(a) * r);
      s.vel?.set(0, 0, 0);
      s.root.visible = true;
      s.state = 'retreat';
      n++;
    }
  }

  // Генерал: встаёт на руках у двоих и висит между ними; h — на сколько поднят над землёй
  carry(up, h, toBelly) {
    const X = this.inv.xarg, F = this.fleet;
    this.tilt = lerp(LIE, 0, up);
    this.placeBody();
    F.bellyPos(_a);
    const u = toBelly;
    X.pos.x = lerp(this.to.x, _a.x, u);
    X.pos.z = lerp(this.to.z, _a.z, u);
    X.pos.y = lerp(X.pos.y, this.to.y + 0.3, up) + h;
    X.poseQ.copy(this.carryQ).multiply(_q.setFromAxisAngle(AXIS_X, -this.tilt + 0.12 * up));
    X.grounded = false;
    X.downK = 1 - up;
    X.anim.prop = 0;
    X.anim.carried = up;
    const [b0, b1, e2, e3] = this.crew.map((c) => c.s);
    // Двое по бокам: у каждого его рука на плече
    for (const [b, sgn, key] of [[b0, 1, 'bearL'], [b1, -1, 'bearR']]) {
      // Стоят на земле, он висит у них на плечах чуть выше
      _b.copy(X.pos).addScaledVector(this.left, sgn * 0.8).addScaledVector(UP, -0.3 * up);
      b.pos.lerp(_b, up > 0.999 ? 1 : 0.25 + 0.75 * up);
      b.anim[key] = up;
      b.grounded = h < 0.5;
    }
    // Двое сзади и чуть ниже: прикрывают
    for (const [e, sgn] of [[e2, 1], [e3, -1]]) {
      if (h > 0.5) e.pos.copy(X.pos).addScaledVector(this.rim, -3).addScaledVector(this.left, sgn * 2.2).addScaledVector(UP, -1.5 - h * 0.002);
      e.grounded = h < 0.5;
    }
  }

  departFrame() {
    const I = this.inv, S = this.shot, F = this.fleet, X = I.xarg, P = I.player, W = I.world, t = sceneT(this.t);
    const crew = this.crew;
    P.lockDir.copy(this.rim).negate();

    // Флагман
    if (t > 5.5 && this.once('flag')) {
      F.callFlagship();
      I.fx.play('shipGroan', { gain: 1.8, rate: 0.5 });
      I.fx.after(2.2, () => I.fx.play('meteor', { gain: 0.55, rate: 0.55 }));
      if (!I.shipDown) I.ship.leave();
    }
    // Ангар и колонна
    F.hangarK = smoothstep(12.5, 14.2, t) * (1 - smoothstep(31.8, 33.2, t));
    if (t > 12.6 && this.once('doors')) I.fx.play('shipBlast', { gain: 0.45, rate: 0.55 });
    if (t > 13.8 && this.once('beam')) { F.beamOn = true; I.fx.setLoop('beamLock', 0.3, 1.2); }
    if (t > 13.8 + BEAM_SOUND && this.once('beamQuiet')) I.fx.setLoop('beamLock', 0, 1.5);
    if (t > 31.5 && this.once('beamOff')) { F.beamOn = false; I.fx.setLoop('beamLock', 0, 1.5); }

    // Десант падает по колонне и встаёт вокруг генерала
    if (t < 19.5) {
      for (const c of crew) {
        const s = c.s;
        if (t < c.t0) continue;
        if (!s.root.visible) {
          F.bellyPos(c.from);
          c.from.x += (Math.random() - 0.5) * 40;
          c.from.z += (Math.random() - 0.5) * 40;
          s.root.visible = true;
          s.slamming = true;
          s.grounded = false;
        }
        const u = clamp((t - c.t0) / 2.3, 0, 1), e = 1 - Math.pow(1 - u, 3);
        s.pos.lerpVectors(c.from, c.land, e);
        if (u >= 1 && !c.landed) {
          c.landed = true;
          s.slamming = false;
          s.grounded = true;
          s.landT = 0.7;
          W.dust.burst(_a.copy(c.land).setY(c.land.y + 0.4), 16, { size: [2, 5], speed: 12, life: [0.7, 1.6], flat: true });
          W.effects.shockwave(_a.clone().setY(c.land.y + 0.3), { type: 'ring', radius: 9, life: 0.5, opacity: 0.6 });
          I.fx.play('slam', { gain: 0.45, pos: c.land });
        }
      }
    }
    // Подняли и несут
    if (t >= 19.5 && t < 31.3) {
      const up = smoothstep(19.5, 21.2, t);
      const lift = smoothstep(23.6, 25.5, t) * 6;
      const u = clamp((t - 25) / 6.2, 0, 1);
      F.bellyPos(_c);
      const h = lift + Math.max(0, _c.y - this.to.y - 8) * Math.pow(u, 2.2);
      this.carry(up, h, Math.pow(u, 2));
      if (t > 21.4 && this.once('line')) I.say('Это не конец, сын Ксаррона.', 3.4, true);
      if (t > 24 && this.once('rise')) { I.fx.play('rush', { gain: 0.5, pos: X.pos }); for (const c of crew) c.s.grounded = false; }
    }
    if (t > 25 && this.once('raiders')) this.sendRaiders();
    if (t >= 31.3 && this.once('aboard')) {
      X.root.visible = false;
      for (const c of crew) { c.s.state = 'gone'; c.s.root.visible = false; }
    }
    // Уход
    if (t > 33.2 && this.once('leave')) {
      F.leave();
      I.story.radio('ШТАБ: Они уходят. Все до одного уходят.', 4);
      for (let i = 0; i < 10; i++) I.fx.after(0.6 + Math.random() * 3.6, () => I.fx.play('sonicBoom', { gain: 0.15 + Math.random() * 0.25, rate: 0.8 + Math.random() * 0.4 }));
      I.fx.after(0.4, () => I.fx.play('shipGroan', { gain: 1.4, rate: 0.6 }));
      I.fx.after(4.5, () => { I.fx.play('sonicBoom', { gain: 1.1, rate: 0.6 }); I.fx.play('bigBoom', { gain: 0.6, rate: 0.7 }); });
    }

    // Флагман ушёл в прыжок: в его вспышке проступает дыра, через которую они ушли
    if (F.warpT !== null && this.once('hole')) {
      I.openHole();
      I.fx.after(1.2, () => {
        I.fx.play('bigBoom', { gain: 0.9, rate: 0.5 });
        I.story.radio('ШТАБ: Что это над городом? Там, куда ушёл их флот… небо проваливается. Оно дрожит.', 6);
      });
    }

    // ---- камера
    const shot = (px, look, fov) => { S.pos.copy(px); S.look.copy(look); S.fov = fov; };
    if (t < 5.5) {
      // Из-за плеча героя в небо: корабль за кораблём выходит из прыжка
      _a.copy(I.heroC).addScaledVector(this.rim, 3.4).addScaledVector(this.left, 1.3).addScaledVector(UP, -0.2);
      _b.copy(I.heroC).addScaledVector(this.rim, -1000).addScaledVector(UP, 420 + t * 70);
      shot(_a, _b, 56);
    } else if (t < 12.5) {
      // Издалека, с улицы за спиной героя: флагман проходит над камерой и встаёт над городом
      _a.copy(this.to).addScaledVector(this.rim, 2600).addScaledVector(this.left, 700);
      _a.y = Math.max(0, groundHeight(_a.x, _a.z)) + 45;
      _b.lerpVectors(F.flagPos, F.flagAt, 0.35).addScaledVector(UP, -300);
      shot(_a, _b, lerp(62, 48, smoothstep(5.5, 12.5, t)));
    } else if (t < 15.5) {
      // Из воронки вверх: брюхо на всё небо, створки расходятся, колонна падает
      _a.copy(this.to).addScaledVector(this.rim, 5).addScaledVector(UP, 1.4);
      F.bellyPos(_b);
      _b.addScaledVector(this.rim, -200 * (1 - smoothstep(12.5, 15.5, t)));
      shot(_a, _b, 60);
    } else if (t < 19.5) {
      // Через плечо героя: взгляд вверх по колонне, и вслед за ними вниз — они встают вокруг тела
      _a.copy(I.heroC).addScaledVector(this.rim, 4).addScaledVector(this.left, -1.2).addScaledVector(UP, 0.3);
      const k = smoothstep(15.7, 17.9, t);
      _b.copy(this.to).addScaledVector(UP, lerp(70, 1.2, k * k * (3 - 2 * k)));
      shot(_a, _b, lerp(55, 40, k));
    } else if (t < 21.2) {
      // Спереди, со стороны героя: берут его под руки
      _a.copy(this.to).addScaledVector(this.rim, 7).addScaledVector(this.left, 2.6).addScaledVector(UP, 1.1);
      shot(_a, _b.copy(X.c).addScaledVector(UP, 0.3), 40);
    } else if (t < 24.2) {
      // Крупно: он поднимает на героя глаза
      headOf(X.model, X.c, _b);
      _a.copy(_b).addScaledVector(this.rim, 1.7).addScaledVector(this.left, 0.45).addScaledVector(UP, -0.12);
      shot(_a, _b, 30);
    } else if (t < 29.8) {
      // Камера поднимается рядом: над ними брюхо флагмана, вокруг небо в кораблях
      const ride = smoothstep(24.2, 25.4, t);
      _a.copy(X.c).addScaledVector(this.rim, lerp(5, 10, ride)).addScaledVector(this.left, lerp(4, 11, ride)).addScaledVector(UP, lerp(0.5, -7, ride));
      shot(_a, _b.copy(X.c).addScaledVector(UP, 4 * ride), lerp(40, 52, ride));
    } else if (t < 31.5) {
      // Над ним, вниз: его поднимают к ангару, под ним город и колонна света до воронки
      const k = smoothstep(29.8, 31.3, t);
      _a.copy(X.c).addScaledVector(UP, lerp(16, 10, k)).addScaledVector(this.rim, 8).addScaledVector(this.left, 4);
      shot(_a, _b.copy(X.c).addScaledVector(UP, -3), 52);
    } else if (t < 33.4) {
      // Снизу: колонна втягивается, створки сходятся
      _a.copy(this.to).addScaledVector(this.rim, 5).addScaledVector(UP, 1.4);
      shot(_a, F.bellyPos(_b), 58);
    } else if (t < 41) {
      // За спиной героя: строй уходит в прыжок, флагман поднимает нос и уходит у него перед глазами
      const k = smoothstep(33.4, 41, t);
      _a.copy(I.heroC).addScaledVector(this.rim, lerp(4, 6, k)).addScaledVector(this.left, 1.4).addScaledVector(UP, 0.5);
      _b.copy(I.heroC).addScaledVector(this.rim, -1000).addScaledVector(UP, lerp(620, 420, k));
      shot(_a, _b, 66);
    } else {
      // Снизу из-за спины героя: он поворачивается к дыре, в небе над ним она дрожит волнами
      const hd = I.world.wormhole?.black.skyHole(I.heroC) ?? UP;
      this.holeDir.set(hd.x, 0, hd.z);
      if (this.holeDir.lengthSq() < 1e-4) this.holeDir.copy(this.rim).negate();
      this.holeDir.normalize();
      P.lockDir.copy(this.holeDir);
      const k = smoothstep(41, 46, t);
      _a.copy(I.heroC).addScaledVector(this.holeDir, -lerp(3.4, 4.2, k)).addScaledVector(this.left, 1.1).addScaledVector(UP, -0.9);
      _b.copy(I.heroC).addScaledVector(hd, 1000).addScaledVector(UP, -250);
      shot(_a, _b, lerp(62, 58, k));
    }
    if (t > 46) this.startCrane();
  }

  // Камера едет с той стороны, откуда он пришёл: огонь и дым у него за спиной. И так, чтобы по дороге не было домов
  pickCrane() {
    const I = this.inv, city = I.world.city, base = Math.atan2(this.rim.z, this.rim.x) - 0.4;
    this.craneA = base;
    for (const off of [0, 0.5, -0.5, 1, -1]) {
      let clear = true;
      for (let t = 1; clear && t <= 20; t++) clear = !city.isInside(this.cranePos(_a, I.heroC, base + off, t));
      if (clear) { this.craneA = base + off; break; }
    }
    // Осколки могли поджечь что угодно. Всё, что горит на её пути, гаснет заранее, пока она внизу и этого не видно
    const c = I.heroC, dx = Math.cos(this.craneA + 0.4), dz = Math.sin(this.craneA + 0.4);
    const inWay = (p) => {
      const x = p.x - c.x, z = p.z - c.z, along = x * dx + z * dz;
      return along > 3 && along < 190 && Math.abs(x * dz - z * dx) < 30;
    };
    for (const e of I.world.fire.emitters) if (inWay(e.pos)) e.life = 0;
    for (const s of I.fx.columns) if (inWay(s.pos)) s.t = s.life;
  }

  cranePos(out, c, a0, t) {
    const e = smoothstep(0.5, 11, t), a = a0 + t * 0.04, r = lerp(6.5, 150, e * e), h = lerp(0.4, 105, e * e);
    return out.set(c.x + Math.cos(a) * r, c.y + h, c.z + Math.sin(a) * r);
  }

  craneFrame() {
    const I = this.inv, S = this.shot, t = this.t, c = I.heroC;
    const e = smoothstep(0.5, 11, t);
    this.cranePos(S.pos, c, this.craneA, t);
    S.look.lerpVectors(c, _a.copy(c).addScaledVector(UP, 14), e);
    S.fov = lerp(40, 58, e);
    if (t > 9.5) this.$fade?.classList.add('on');
    if (t > 12.5) { I.endT = 0; this.state = 'done'; }
  }
}
