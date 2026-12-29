import * as THREE from 'three';
import { Kin, spaceK } from '../boss/kin.js';
import { Player } from '../player/player.js';
import { PLAYER as P } from '../config.js';
import { reelHit } from '../player/model.js';
import { clamp, damp, lerp, smoothstep } from '../utils.js';
import { GRONN_S as S } from './model.js';
import { LINES, pick } from './lines.js';
import * as Q from './poses.js';
import * as M from './moves.js';
import * as B from './brutal.js';
import * as CL from './club.js';
import { GAITS } from './gait.js';
import { G_FLY } from './rage.js';
const HOP = 0.6;   // доля времени полёта, когда сорванный с кулака ударяется об улицу

// Гронн: на полторы головы выше героя и вдвое тяжелее. Не порхает, как Ксарг, а ходит, прыгает и падает:
// земля под ним трескается, от прыжка остаются воронки. Летает, только когда гонится.
// Каждая атака — в два шага. Замах: герой ещё свободен, видно, чем его ударят, и можно уйти рывком.
// Потом — парный приём (moves.js): кулак доходит до тела, рука держит горло, оба в одной партитуре.
// Первую треть боя дерётся одной рукой, вторая за спиной: проверяет. Кровь на губе — достаёт вторую и срывает плащ.
// Последнюю треть — без формы и без счёта: уносит в небо, тащит лицом по улице.
// Открыт после промаха, пока говорит и когда поднимается.

export const GRONN_HP = 3400;
const FINAL_AT = 0.08;                     // доля здоровья: дальше — только последний размен
const ARMOR = [null, 0.7, 0.75, 0.7];        // какая доля урона проходит сквозь форму Круга, по фазам
const MASS = [null, 0.5, 0.6, 0.72];       // во столько раз ближе героя его уносит удар
const G = 46;                              // м/с²: тяжесть его прыжков (втрое больше земной: прыжок короткий и злой)
const HUNT_T = 5;                          // с: столько он ждёт улетевшего героя, потом настигает сзади
const GRACE = 3.6;                         // с: герой вырвался и улетел — столько он стоит и смотрит вслед
// По фазам: пауза между решениями, шанс поймать кулак, сколько ударов держит, если не открылся,
// сколько переводит дух после атаки, шанс сорвать обычную серию (chain.js), шаг, во сколько раз короче замах
const TEMPO = [null,
  { think: [0.35, 0.7], catchP: 0.45, breakAt: 2, rest: 0.7, breakChain: 0.1, walk: 5, wind: 1 },
  { think: [0.15, 0.4], catchP: 0.38, breakAt: 2, rest: 0.4, breakChain: 0.18, walk: 10, wind: 0.86 },
  { think: [0.05, 0.2], catchP: 0.3, breakAt: 1, rest: 0.22, breakChain: 0.26, walk: 15, wind: 0.74 },
];
// Атаки в упор. wind — замах, с; reach — откуда достаёт; m — партитура; w — вес выбора по фазам; low — только у земли
const ATK = {
  backhand: { wind: 0.36, coil: Q.BACK_C, reach: 5, m: () => M.backhand, w: [3, 1, 0.6], blow: Q.BACK, tail: Q.BACK_T },
  kick: { wind: 0.38, coil: Q.KICK_C, reach: 5.2, m: () => M.kick, w: [2.4, 1, 1], blow: Q.KICK, tail: Q.KICK_C },
  throat: { wind: 0.3, coil: Q.mix(Q.COIL, { gR: 0.1, ...Q.HANDBACK }), reach: 5, m: () => M.throat, w: [2, 1, 0], low: true, cd: 9, blow: Q.REACH, tail: Q.REACH },
  cross: { wind: 0.32, coil: Q.BODY_C, reach: 5, m: () => M.cross, w: [1.2, 2, 1.4], blow: Q.BODY, tail: Q.HOOK_T },
  flurry: { wind: 0.3, coil: Q.BODY_C, reach: 5, m: (ph) => M.flurry(ph > 2 ? 9 : 6), w: [0, 2.6, 3], cd: 7, blow: Q.BODY, tail: Q.HOOK_T },
  pound: { wind: 0.3, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5, m: () => M.pound, w: [0, 2, 1.8], cd: 10, blow: Q.REACH, tail: Q.REACH },
  gong: { wind: 0.4, coil: Q.CLAP_C, reach: 5, m: () => M.gong, w: [0, 1.5, 1.2], low: true, cd: 13, blow: Q.CLAP, tail: Q.CLAP },
  whirl: { wind: 0.26, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5.5, m: () => M.whirl, w: [0.8, 1.3, 1], cd: 14, blow: Q.REACH, tail: Q.REACH },
  drag: { wind: 0.28, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5, m: () => M.drag, w: [0, 0.6, 2.2], low: true, cd: 13, blow: Q.REACH, tail: Q.REACH },
  slaps: { wind: 0.34, coil: Q.mix(Q.HOOK_C, { gR: 0 }), reach: 5, m: () => B.slaps, w: [2.6, 1, 0.6], cd: 8, blow: Q.HOOK, tail: Q.HOOK_T },
  skull: { wind: 0.3, coil: Q.CLAP_C, reach: 5, m: () => B.skull, w: [0, 1.8, 1.8], low: true, cd: 10, blow: Q.CLAP, tail: Q.CLAP },
  pendulum: { wind: 0.3, coil: Q.mix(Q.COIL, { gR: 0.1, py: -0.3 }), reach: 5, m: () => B.pendulum, w: [1.5, 2, 2], low: true, cd: 14, blow: Q.REACH, tail: Q.REACH },
  breaker: { wind: 0.32, coil: Q.CLAP_C, reach: 5, m: () => B.breaker, w: [0, 1.7, 1.9], low: true, cd: 16, blow: Q.CLAP, tail: Q.CLAP },
  grind: { wind: 0.28, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5, m: () => B.grindIn, w: [1.2, 2.4, 2.2], low: true, wall: true, cd: 15, blow: Q.REACH, tail: Q.REACH },
  barrage: { wind: 0.34, coil: Q.COIL, reach: 5.4, m: () => B.barrage, w: [0, 1.9, 2.6], low: true, cd: 13, blow: Q.PUNCH, tail: Q.PUNCH_T },
  club: { wind: 0.3, coil: Q.mix(Q.COIL, { gR: 0.1, py: -0.3 }), reach: 5, m: () => CL.club, w: [1.1, 2.1, 2.3], low: true, cd: 20, blow: Q.REACH, tail: Q.REACH },
  crush: { wind: 0.32, coil: Q.CLAP_C, reach: 5, m: () => CL.crush, w: [0, 1.9, 2.1], low: true, cd: 20, blow: Q.CLAP, tail: Q.CLAP },
  plunge: { wind: 0.3, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5.6, m: () => B.plunge, w: [2.8, 3, 3], high: true, cd: 9, blow: Q.REACH, tail: Q.REACH },
  sky: { wind: 0.32, coil: Q.mix(Q.COIL, { gR: 0.1 }), reach: 5, m: () => M.sky, w: [0, 0, 2.4], cd: 26, blow: Q.REACH, tail: Q.REACH },
};
// Семьи похожих приёмов: два подряд из одной не показывает
const KIND = {
  backhand: 'swing', slaps: 'swing', cross: 'fists', flurry: 'fists', barrage: 'fists', kick: 'leg', stomp: 'leg', throat: 'hold', pound: 'hold', catch: 'hold',
  grind: 'drag', drag: 'drag', sky: 'air', plunge: 'air', axe: 'air', skull: 'head', crush: 'head', gong: 'head', pendulum: 'swung', club: 'swung', whirl: 'swung',
  breaker: 'lift', hammer: 'jump', bull: 'run', anvil: 'sit', bus: 'throw', tower: 'tower',
};
// Чем ломают поднятые руки
const HEAVY = ['kick', 'flurry', 'barrage', 'pound', 'club', 'crush', 'breaker'];
const ATTACKS = ['attack', 'hammer', 'bull', 'bus', 'back', 'juggle', 'stomp', 'tower'];
// Открыт для удара: серия героя не разобьётся о блок
const OPEN = ['stun', 'down', 'knock', 'hurled', 'regain', 'recover', 'stuck', 'skid', 'taunt', 'offer'];

const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _p = new THREE.Vector3(), _r = new THREE.Vector3();
const _s = new THREE.Vector3(), _cp = new THREE.Vector3(), _n = new THREE.Vector3(), _p0 = new THREE.Vector3(), _vs = new THREE.Vector3();
const _lc = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const { updateAnimation, updateCloth } = Player.prototype;
const rand = (a, b) => a + Math.random() * (b - a);

// Стойка и походка по фазам: в первой левая рука за спиной
const STANCE = [null, Q.STAND1, Q.FIGHT, Q.BEAST];
const GO = [null, { ...GAITS.calm, armL: 0 }, GAITS.stalk, GAITS.beast];
const GUARD = [null, { ...GAITS.guard, armL: 0, trunk: 0.6 }, GAITS.guard, { ...GAITS.guard, crouch: 0.12, lean: 0.24, width: 0.18 }];

export class Gronn extends Kin {
  constructor(inv) {
    super(inv, 'gronn');
    // Для серии героя он — главный враг, как Ксарг
    this.kind = 'general';
    this.S = S;
    // Модель собрана в росте героя: вся группа растёт до GRONN_H, центр вращения — таз
    this.model.group.scale.setScalar(S);
    this.model.group.position.y = -S;
    this.dirLock = new THREE.Vector3(0, 0, 1);
    this.aimAt = new THREE.Vector3();
    this.lieQ = null;
    this.stepD = 0;
    this.animated = false;
  }

  spawn(at, face) {
    this.reset();
    this.hp = GRONN_HP;
    this.phase = 1;
    this.state = 'wait';
    this.t = 0;
    this.place(at, face);
    this.root.visible = false;
    this.cool();
    this.step = null;
    this.thinkT = 1;
    this.guarded = 0;
    this.farT = 0;
    this.pendingPhase = 0;
    this.anger = 0;
    this.shown = {};          // сколько раз что показал: сперва то, чего герой ещё не видел
    this.hist = [];           // последние приёмы по порядку: недавнее не повторяет
    this.far = null;
    this.chased = false;
    this.graceT = this.graceCd = 0;
    this.finalOn = false;
    this.catchNow = false;
    this.chainSeen = false;
    this.breakAt = 99;
    this.lieQ = null;
    this.lie = false;
    this.bus = null;
    this.laserHeat = 0;
    this.palmT = 0;
    this.comboLock = false;
    this.lastAtk = null;
    this.poseQ = null;
    this.blow = null;
    this.model.setRage(0);
    this.model.setBlood(0);
    this.model.setBare(false);
    this.model.setCloak(true);
  }

  // Приёмы готовы (новая фаза, повтор после поражения)
  cool() {
    this.cd = { hammer: 2, bull: 1, bus: 6, taunt: 10, catch: 3, stomp: 0, leap: 0, rest: 0, answer: 0, line: 0, tower: rand(12, 20) };
    for (const k in ATK) this.cd[k] = ATK[k].cd ? ATK[k].cd * 0.4 : 0;
  }

  get tempo() { return TEMPO[this.phase]; }
  get open() { return this.cd.answer <= 0 && OPEN.includes(this.state); }
  get busy() { return ATTACKS.includes(this.state); }

  go(state) {
    if (ATTACKS.includes(this.state) && !ATTACKS.includes(state)) this.cd.rest = Math.max(this.cd.rest, this.tempo.rest + Math.random() * 0.2);
    if (this.lie && state !== 'down') { this.lie = false; this.poseQ = null; }
    if (this.far) { this.far = null; this.knock = 0; this.lie = false; this.poseQ = null; }
    if (state === 'neutral') this.chased = false;
    this.state = state;
    this.t = 0;
    this.step = null;
    this.palmT = 0;
  }

  say(key, t = 0, now = false) {
    const list = LINES[key];
    if (!list) return;
    this.inv.say(Array.isArray(list[0]) ? pick(list[this.phase - 1]) : pick(list), t, now);
  }

  // ---------------------------------------------------------------- парный приём ведёт его тело
  enterDuo() {
    if (this.bus) this.letBusGo();
    this.root.visible = true;
    this.go('duo');
    this.knock = 0;
    this.blow = null;
    this.punchT = -1;
    this.guardK = this.downK = this.landT = 0;
    this.boosting = this.braking = this.ramming = false;
    this.grounded = true;
  }

  leaveDuo() {
    this.quat.copy(this.root.quaternion);
    this.groundY = this.W.city.groundHeightAt(this.pos.x, this.pos.z, this.pos.y + 1);
    if (this.pos.y < this.groundY + 0.4) this.pos.y = this.groundY;
    this.grounded = this.pos.y <= this.groundY + 0.5;
    this.go('recover');
    this.recoverT = 0.3;
  }

  // ---------------------------------------------------------------- тело и масштаб
  place(at, face) {
    super.place(at, face);
    this.c.copy(this.pos).addScaledVector(UP, S);
    this.root.position.copy(this.c);
  }

  // Удар уносит его ближе героя: он тяжелее. И кувыркается медленнее
  launch(dir, speed, t = 0.7) {
    super.launch(dir, speed * MASS[this.phase || 1], t * 0.85);
    this.spinRate *= 0.55;
  }

  orient(dt) {
    super.orient(dt);
    this.c.copy(this.pos).addScaledVector(UP, S);
    this.root.position.copy(this.c);
    if (this.lie) this.root.position.y = lerp(this.groundY + 0.36, this.c.y, this.riseK || 0);
  }

  // Как у Kin, только тело выше и шире
  collideCity() {
    const W = this.W, city = W.city, R = 1.1 * S;
    const speed = this.vel.length();
    const dist = this.pos.distanceTo(_p0.copy(this.prevPos || this.pos));
    const hard = this.far?.hard, n = hard ? Math.min(48, Math.max(1, Math.ceil(dist / 5))) : Math.min(8, Math.max(1, Math.ceil(dist / 3)));
    for (let i = 1; i <= n; i++) {
      _s.lerpVectors(_p0, this.pos, i / n);
      _s.y += S;
      city.sphereQuery(_s, R, this.hits);
      for (const b of this.hits) {
        city.closestPoint(b, _s, _cp);
        // Далёкий полёт: дома его не держат
        if (this.far) {
          // На бешеной скорости дома лопаются цепочкой вслед за ним, а не все в один кадр
          if (hard && speed > 1600) {
            if (b.alive && this.smashed < 22 && !this.burst.has(b)) {
              const p = _cp.clone(), v = this.far.d.clone();
              this.burst.add(b);
              this.inv.fx.after(0.02 + this.smashed++ * 0.022, () => { if (b.alive && this.inv.active) { city.destroySeg(b, p, v.clone(), 120); this.inv.fx.pierce(p, v, 900); } });
            }
          } else if (b.alive && this.smashed < (hard ? 30 : 16) && !(hard && this.burst.has(b))) {
            _n.copy(this.far.d);
            city.destroySeg(b, _cp.clone(), _n.clone(), 120);
            this.smashed++;
            this.inv.fx.pierce(_cp.clone(), _n.clone(), Math.max(speed, 200));
          }
          continue;
        }
        const flying = this.knock > 0 || this.ramming;
        if (flying && speed >= P.ramSpeed && this.smashed < 8) {
          const dir = _n.copy(this.vel).divideScalar(speed).clone();
          city.destroySeg(b, _cp.clone(), dir, Math.min(speed * 0.35, 160));
          this.vel.multiplyScalar(this.ramming && this.knock <= 0 ? 0.95 : 0.84);
          this.smashed++;
          this.inv.fx.pierce(_cp.clone(), dir, speed);
          this.onPierce?.();
          continue;
        }
        if (i < n) continue;
        _n.subVectors(_s, _cp);
        let d = _n.length();
        if (d > 1e-4) _n.divideScalar(d);
        else {
          const px = b.w / 2 - Math.abs(_s.x - b.x), pz = b.d / 2 - Math.abs(_s.z - b.z), py = b.y0 + b.h - _s.y;
          if (py < px && py < pz) { _n.set(0, 1, 0); d = -py; }
          else if (px < pz) { _n.set(Math.sign(_s.x - b.x) || 1, 0, 0); d = -px; }
          else { _n.set(0, 0, Math.sign(_s.z - b.z) || 1); d = -pz; }
        }
        this.pos.addScaledVector(_n, R - d);
        const vn = this.vel.dot(_n);
        if (vn < 0) {
          if (this.knock > 0 && -vn > 60) this.crash(_cp.clone(), -vn);
          this.vel.addScaledVector(_n, -vn);
        }
      }
    }
  }

  move(dt) {
    this.prevPos = (this.prevPos || new THREE.Vector3()).copy(this.pos);
    super.move(dt);
  }

  // Анимация героя считает шаг по скорости: у большого тела шаг длиннее, ноги — в такт земле
  animate(dt, camPos) {
    this.animated = false;
    if (this.punchT >= 0) {
      this.punchT += dt;
      if (this.punchT > (this.punchLen ?? P.punchDuration) * (1 + this.punchPower * 0.5)) this.punchT = -1;
    }
    if (this.palmT > 0) this.palmT -= dt;
    const a = this.anim;
    a.knock = damp(a.knock, this.knock > 0 ? 1 : 0, 12, dt);
    a.guard = damp(a.guard, this.guardK, 16, dt);
    a.downed = damp(a.downed, this.downK, 8, dt);
    this.animAcc += dt;
    const far = this.root.position.distanceToSquared(camPos) > 220 * 220;
    if (far && ++this.animSkip % 3) return;
    const adt = this.animAcc;
    this.animated = true;
    this.animAcc = 0;
    _vs.copy(this.vel);
    this.vel.multiplyScalar(1 / S);
    updateAnimation.call(this, adt, this.aim);
    this.vel.copy(_vs);
    if (this.model.cape && this.model.cloakOn && !far) updateCloth.call(this, adt);
  }

  // Тяжёлые шаги: пыль и глухой удар в землю. На своей походке шаг слышен, когда нога встала (footfall)
  footsteps(dt) {
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (!this.grounded || hs < 1.5 || this.inv.gr.gaitW > 0.5) { this.stepD = 0; return; }
    this.stepD += hs * dt;
    if (this.stepD < 1.25 * S) return;
    this.stepD = 0;
    const W = this.W;
    W.dust.burst(_p.copy(this.pos).setY(this.groundY + 0.2), 3, { size: [0.8, 2], speed: 3, life: [0.4, 1], flat: true });
    if (this.pos.distanceTo(this.inv.camera.position) < 120) this.inv.fx.play('hit1', { gain: 0.16 + 0.1 * (hs / 30), pos: this.pos, rate: 0.5 });
  }

  // ---------------------------------------------------------------- стойка: что делает тело между приёмами
  stance() {
    const R = this.inv.gr, st = this.state, hs = Math.hypot(this.vel.x, this.vel.z);
    if (st === 'duo' || (R.track && R.wTo && ['attack', 'recover', 'hammer', 'bull', 'stomp', 'juggle', 'back', 'bus', 'stuck', 'guard'].includes(st))) return;
    if (st === 'hurled') { R.hold(this.lie ? Q.H_BACKDOWN : G_FLY, { rate: 12 }); return; }
    if (st === 'knock' || st === 'dead') { R.release(0.1); return; }
    if (st === 'tower') { R.hold(this.step === 'leave' && this.left > 0.5 ? Q.LAND : Q.LEAP, { rate: 16 }); return; }
    if (st === 'down') { if (this.lie) R.hold(this.riseK > 0 ? Q.G_KNEEL : Q.H_BACKDOWN, { rate: 8 }); else R.hold(Q.G_KNEEL, { rate: 12 }); return; }
    if (st === 'stun') { R.hold(Q.G_GUT, { rate: 10 }); return; }
    if (st === 'offer') { R.hold(this.t > 1.2 && this.t % 6 < 2.2 ? Q.BECKON : Q.STAND1, { rate: 5 }); return; }
    if (st === 'taunt') { R.hold(this.phase === 1 ? Q.STAND1 : Q.OPENED, { rate: 5 }); return; }
    if (['leap', 'dive', 'drop'].includes(st)) { R.hold(Q.LEAP, { rate: 9 }); return; }
    if (!this.grounded && this.vel.length() > 14) { R.release(0.25); return; }
    R.hold(this.phase === 1 && this.dist < 12 ? Q.FIGHT1 : STANCE[this.phase], { rate: 7 });
    // Идёт — ноги и плечи ведёт походка: вблизи в стойке, издалека — не прячась
    R.walk(this.grounded ? this.dist < 9 ? GUARD[this.phase] : GO[this.phase] : null);
    void hs;
  }

  // В руке у героя машина: бережно на землю
  dropHeld() {
    const H = this.inv.player, h = H.held, W = this.W;
    if (!h) return;
    H.held = null;
    if (h.kind === 'car') {
      const car = h.ref;
      _p.copy(car.pos);
      _p.y = W.city.groundHeightAt(_p.x, _p.z, _p.y + 1);
      W.traffic.put(car, _p.clone(), Math.atan2(H.facing.x, H.facing.z));
    } else h.sys?.throwObj?.(h.ref, _v.set(0, -4, 0));
  }

  // ---------------------------------------------------------------- удары героя по нему
  receive(kind, power, point, dir) {
    if (!this.alive || ['wait', 'scene', 'dead', 'duo'].includes(this.state)) return false;
    const I = this.inv;
    if (kind === 'laser') {
      this.damage(power * 60, point, dir, kind);
      this.laserHeat += power;
      // Под лучом идёт прямо на него
      if (this.state === 'neutral' && this.laserHeat > 1.6 && this.cd.bull <= 0 && this.dist < 260) {
        this.laserHeat = 0;
        if (this.cd.line <= 0) { this.say('laser'); this.cd.line = 8; }
        this.startBull();
      }
      return true;
    }
    if (this.state === 'offer') { I.firstBlow(); return true; }
    // Пошёл в атаку или отвечает после серии: кулаком и слабым тараном его не остановить
    if ((kind === 'punch' || (kind === 'ram' && power < 0.55)) && (this.busy || this.cd.answer > 0) && !this.open) {
      this.parry(point, dir);
      return true;
    }
    // Влетел в него без разгона: поймал и отвечает
    if (kind === 'ram' && power < 0.55 && this.state === 'neutral' && this.cd.catch <= 0) {
      this.startCatch();
      return true;
    }
    const canDefend = !this.open && !(I.counterT > 0) && ['neutral', 'guard'].includes(this.state);
    if (kind === 'punch' && canDefend && Math.random() < 0.7) { this.block(point, dir); return true; }
    if (kind === 'heavy' && canDefend && power < 0.4) { this.block(point, dir); return true; }
    const dmg = kind === 'punch' ? 20 : kind === 'heavy' ? 26 + 90 * power : kind === 'slam' ? 50 : kind === 'ram' ? 18 + 50 * power : kind === 'throw' ? 40 : 34;
    this.damage(dmg, point, dir, kind);
    if (!this.alive || !OPEN.includes(this.state) && !['neutral', 'guard'].includes(this.state) && !this.busy) return true;
    this.hitFX(point, dir, kind === 'punch' ? 0.6 : 1);
    I.gr.jolt(-0.5, (Math.random() - 0.5) * 0.8);
    // Простой кулак и брошенное только качают его
    if (kind === 'punch' || kind === 'throw' || kind === 'car') {
      this.go('stun');
      this.stunT = 0.28;
      this.vel.addScaledVector(dir, 8);
      return true;
    }
    this.guardK = 0;
    if (this.cd.answer > 0 || !I.chain.open(this, dir, kind, power)) {
      this.chainEnd();
      this.go('knock');
      this.launch(dir, lerp(150, 400, spaceK(this.pos.y)), 0.5);
    }
    return true;
  }

  // Первый удар серии героя дошёл: встретит ли он его. Чистую ЛКМ (film) ловит, только когда сам ставит cd.answer
  meetBlow(power) {
    if (this.busy && !['bus', 'stomp'].includes(this.state)) return 'clash';
    if (this.cd.answer > 0 && power < 0.6) return 'block';
    if (this.open || power >= 0.6 || !['neutral', 'guard'].includes(this.state)) return null;
    if (this.cd.catch <= 0 && Math.random() < this.tempo.catchP) {
      this.catchNow = true;
      this.cd.answer = Math.max(this.cd.answer, 0.3);
      return 'block';
    }
    return null;
  }

  block(point, dir) {
    if (this.catchNow) { this.catchNow = false; this.startCatch(); return; }
    this.go('guard');
    this.guardT = 0.4;
    this.guardK = 1;
    this.guarded++;
    this.vel.addScaledVector(dir, 6);
    this.parry(point, dir);
  }

  parry(point, dir) {
    const W = this.W;
    W.sparks.burst(point, 14, { size: [0.15, 0.55], speed: 18, life: [0.1, 0.3], color: 0xffe6c0 });
    this.inv.fx.wind(point, dir, 5, 0.3);
    this.inv.fx.play('clash', { gain: 0.45, pos: point, rate: 0.95 }) || W.audio?.metal(0.4, point.clone());
    reelHit(this.reel, 0.25, 0);
  }

  // Он не уклоняется: принимает на блок
  startEvade(dir) { this.block(this.c.clone(), dir); }

  engage() { if (this.state === 'offer') this.inv.onFirstBlood(); }

  damage(d, point, dir, kind) {
    if (!this.alive) return;
    const I = this.inv;
    if (kind !== 'brawl') d *= ARMOR[this.phase];
    this.hp -= d;
    if (!this.finalOn && this.hp < GRONN_HP * FINAL_AT) {
      this.hp = GRONN_HP * FINAL_AT;
      I.finalReady = true;
    }
    if (this.finalOn) this.hp = Math.max(this.hp, 1);
    const ph = this.hp > GRONN_HP * 0.7 ? 1 : this.hp > GRONN_HP * 0.35 ? 2 : 3;
    // Фаза сменится сценой: до неё дальше черты не уходит
    if (ph > this.phase) {
      this.hp = Math.max(this.hp, GRONN_HP * (this.phase === 1 ? 0.7 : 0.35) - 1);
      this.pendingPhase = this.phase + 1;
    }
  }

  // Удар до героя долетел? Рывок даёт уйти, встречный удар — столкновение
  tryHit(reach) {
    const I = this.inv, H = I.player;
    if (H.dashT > 0 && this.c.distanceTo(I.heroC) < reach + 12) { I.onDodge(this); return 'dodge'; }
    if (this.c.distanceTo(I.heroC) > reach) return 'miss';
    if ((H.punchT >= 0 && H.punchT < (H.punchHitAt ?? P.punchHitTime) + 0.09) || I.chain.meeting) { I.clash(this); return 'clash'; }
    return 'hit';
  }

  // Конец его атаки снаружи (серия героя, рывок героя)
  chainEnd() {
    this.boosting = false;
    if (this.bus && this.state === 'bus' && this.step !== 'watch') this.letBusGo();
    if (this.busy) {
      this.go('recover');
      this.recoverT = 0.45;
    }
  }

  // ---------------------------------------------------------------- серия героя: посреди неё он может собраться
  // Перелом (новое действие или последний размен) — через мгновение после решающего удара, не дожидаясь конца серии
  watchTurn(dt) {
    const I = this.inv, C = I.chain;
    if (!this.pendingPhase && !(I.finalReady && !this.finalOn)) { this.turnT = 0; return false; }
    if (this.state === 'hurled' || I.kit.maul.due) return false;
    this.turnT = (this.turnT || 0) + dt;
    if (this.turnT > 0.45 && C.kin === this && C.state === 'window') C.end();
    if (this.turnT < 0.9 || !I.canScene || this.busy) return false;
    this.turnT = 0;
    if (this.pendingPhase) I.startPhase(this.pendingPhase); else I.startFinal();
    return true;
  }

  watchChain() {
    const I = this.inv, C = I.chain;
    if (C.kin !== this) { this.chainSeen = false; return; }
    if (!this.chainSeen) {
      this.chainSeen = true;
      // Заслужил — открылся после рывка, оглушён, сбит — проходит вся серия. Иначе он держит удар-другой
      // и отвечает: задолбить его кулаками нельзя
      this.breakAt = this.open || I.counterT > 0 ? 99 : this.tempo.breakAt + (Math.random() < 0.35 ? 1 : 0);
    }
    if (!C.film || C.state !== 'window' || C.blows < this.breakAt || this.knock <= 0 || this.finalOn) return;
    // Тормозит корпусом в воздухе и встречает героя кулаком
    this.breakAt = 99;
    C.end();
    this.knock = 0;
    this.vel.multiplyScalar(0.12);
    this.inv.fx.wind(this.c, this.aim, 14, 0.45);
    I.fx.play('brake', { pos: this.c });
    this.cd.answer = 0;
    this.say('break', 1.4);
    this.startAttack(this.reply(), 0.6);
  }

  // Чем ответить на сорванную серию: каждый раз другим
  reply() {
    const low = this.grounds();
    const list = [['plunge', 'backhand', 'kick', 'whirl', 'slaps', 'pendulum', 'club'], ['plunge', 'cross', 'pound', 'whirl', 'flurry', 'skull', 'breaker', 'pendulum', 'club', 'crush', 'barrage', 'grind'], ['plunge', 'cross', 'sky', 'drag', 'flurry', 'skull', 'breaker', 'pendulum', 'club', 'crush', 'barrage', 'grind']][this.phase - 1]
      .filter((k) => !(this.cd[k] > 0) && k !== this.lastAtk && (low || !ATK[k].low) && this.fits(k));
    // Самое страшное — первым делом: за ногу и об всё подряд, потом лбом в асфальт
    for (const k of ['club', 'crush']) if (!this.shown[k] && list.includes(k) && Math.random() < 0.6) return k;
    return this.pickBy(list) || this.pickBy(this.phase === 1 ? ['backhand', 'kick'] : ['backhand', 'kick', 'cross'], 0.02);
  }

  // Что показал — запомнил
  note(name) {
    this.lastAtk = name;
    this.inv.kit.run = 0;
    this.steel = Math.random() < [0, 0.2, 0.4, 0.55][this.phase];   // этот удар он доведёт до конца
    this.lieHit = false;
    this.shown[name] = (this.shown[name] || 0) + 1;
    this.hist.push(name);
    if (this.hist.length > 8) this.hist.shift();
  }

  // Сколько веса остаётся приёму: только что был — нисколько, недавно — крохи; похожий на прошлый — меньше
  fresh(name) {
    const H = this.hist, n = H.length, ago = n - H.lastIndexOf(name), seen = H.includes(name);
    let k = seen ? [0, 0, 0.02, 0.05, 0.12, 0.25, 0.4, 0.6, 0.8][ago] ?? 1 : 1;
    if (n && KIND[H[n - 1]] === KIND[name]) k *= 0.25;
    if (n > 1 && KIND[H[n - 2]] === KIND[name]) k *= 0.6;
    return k * (this.shown[name] ? 1 / (1 + 0.45 * this.shown[name]) : 1.6);
  }

  pickBy(list, floor = 0) {
    const w = list.map((k) => this.fresh(k) + floor), sum = w.reduce((a, b) => a + b, 0);
    if (!list.length || sum <= 0) return list[Math.floor(Math.random() * list.length)] || null;
    let r = Math.random() * sum;
    for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }

  // Достанет ли приём с земли: герой у земли — или завис невысоко над чистой улицей, тогда он сдёргивает его вниз
  grounds() {
    const P = this.inv.player;
    if (P.pos.y - P.groundY < 5) return true;
    const gy = this.inv.ground(P.pos.x, P.pos.z);
    return P.pos.y - gy < 18 && !this.W.city.sphereQuery(_p.set(P.pos.x, gy + 3.5, P.pos.z), 3, this.hits).some((b) => b.alive);
  }

  // Герой вырвался и уходит: стоит и смотрит вслед, начатое бросает
  breathe() {
    if (this.graceCd > 0 || ['duo', 'scene', 'offer', 'wait', 'dead', 'tower', 'bus', 'back'].includes(this.state)) return;
    this.graceT = GRACE;
    this.graceCd = GRACE + 5;
    if ((this.state === 'attack' && this.step === 'wind') || (this.state === 'bull' && this.step === 'lower') || this.state === 'hunt' || this.state === 'juggle') { this.boosting = false; this.go('neutral'); }
  }

  // ---------------------------------------------------------------- решения
  neutral(dt) {
    const I = this.inv, H = I.player, d = this.dist;
    const heroAlt = H.pos.y - H.groundY, myAlt = this.pos.y - this.groundY;
    // Дал уйти: провожает взглядом. Вернулся к нему вплотную — передышка кончилась
    if (this.graceT > 0) {
      // Герой стоит с занесённым домом — идёт под удар
      if (I.kit.maul.wait) this.graceT = 0;
      else if (d > 24 || H.speed > 70) {
        if (this.grounded || myAlt < 30) this.walk(dt, 0); else this.vel.multiplyScalar(Math.exp(-3 * dt));
        this.farT = 0;
        return;
      }
      this.graceT = 0;
    }
    // Улетел далеко: сначала ждёт, потом настигает сзади
    const calm = I.kit.maul.calm;
    if (d > 600 && I.fightOn && !calm) this.farT += dt; else this.farT = 0;
    if (this.farT > HUNT_T) { this.startHunt(); return; }
    if (d > 280 || heroAlt > 18 || (!this.grounded && myAlt > 6)) this.flyTo(dt, d);
    else if (d > 45) {
      if (this.grounded && this.cd.leap <= 0) { this.startLeap(H.pos); return; }
      this.walk(dt, 30);
    } else this.walk(dt, d < (calm ? 20 : 5) ? 0 : this.tempo.walk);
    this.thinkT -= dt;
    // У героя дом в руках: подходит и ждёт удара — сам не бьёт (не вечно, maul.js)
    if (this.thinkT > 0 || this.cd.rest > 0 || calm || I.heroDown || !I.fightOn || this.pendingPhase || I.finalReady) return;
    this.decide();
  }

  walk(dt, speed) {
    if (!this.grounded) {
      this.vel.y -= G * dt;
      this.vel.x *= Math.exp(-1.5 * dt);
      this.vel.z *= Math.exp(-1.5 * dt);
      return;
    }
    this.vel.x = damp(this.vel.x, this.aimFlat.x * speed, 6, dt);
    this.vel.z = damp(this.vel.z, this.aimFlat.z * speed, 6, dt);
    this.vel.y = 0;
  }

  flyTo(dt, d) {
    const I = this.inv, H = I.player, sk = spaceK(this.pos.y);
    const base = lerp(40, 340, smoothstep(20, 500, d));
    const want = Math.min(Math.max(base, H.speed * 1.1), lerp(700, 4000, sk));
    this.steer(dt, this.aim, want, 3.5);
    this.grounded = false;
    this.boosting = want > 160;
    // Герой у земли, он рядом и невысоко: садится тяжело, а не зависает
    if (d < 70 && H.pos.y - H.groundY < 4 && this.pos.y - this.groundY < 60) this.startDrop();
  }

  decide() {
    const I = this.inv, H = I.player, T = this.tempo, d = this.dist, ph = this.phase, cd = this.cd;
    this.thinkT = lerp(T.think[0], T.think[1], Math.random());
    const heroLow = this.grounds();
    // Пропасть и вернуться с домом
    if (ph > 1 && cd.tower <= 0 && d < 260 && !I.subBusy && H.pos.y < 500 && !I.kit.maul.on) {
      if (I.tower.pick(H.pos)) { this.startTower(); return; }
      cd.tower = 12;
    }
    // Лежачего топчет
    if (I.heroLying && d < 26 && cd.stomp <= 0) { this.startStomp(); return; }
    const opts = [];
    const add = (w, fn) => { if (w > 0) opts.push([w, fn]); };
    if (d < 34) {
      for (const k in ATK) {
        const A = ATK[k];
        // Дважды подряд одним и тем же не бьёт
        if (cd[k] > 0 || (A.low && !heroLow) || k === this.lastAtk || !this.fits(k)) continue;
        // Закрылся и стоит — ломает блок: руками или с ноги
        add(A.w[ph - 1] * (I.kit.guarding && I.kit.guardT > 0.8 && HEAVY.includes(k) ? 2.4 : 1) * this.fresh(k) * (this.shown[k] ? 1 : k === 'club' || k === 'crush' ? 2.4 : 1.2), () => this.startAttack(k));
      }
      add(cd.hammer <= 0 && heroLow && d > 7 ? 1.2 * this.fresh('hammer') : 0, () => this.startHammer());
      add(cd.bull <= 0 && d > 14 ? 1.6 * this.fresh('bull') : 0, () => this.startBull());
    } else if (d < 230) {
      add(cd.bull <= 0 ? (heroLow ? 2.4 : 1.4) * this.fresh('bull') : 0, () => this.startBull());
      add(cd.hammer <= 0 && heroLow ? 2.2 * this.fresh('hammer') : 0, () => this.startHammer());
      add(cd.plunge <= 0 && this.fits('plunge') ? 2.6 * this.fresh('plunge') : 0, () => this.startAttack('plunge'));
      add(1.8, () => this.startAttack(this.reply()));
      add(cd.bus <= 0 && ph === 2 && this.findBus() ? 2.8 : 0, () => this.startBus());
      add(cd.taunt <= 0 && d > 40 && ph < 3 && !I.subBusy ? 0.7 : 0, () => this.startTaunt());
    } else {
      add((cd.bull <= 0 ? 2 : 0.4) * Math.max(0.04, this.fresh('bull')), () => this.startBull());
      add(1, () => this.startAttack(this.reply()));
    }
    let sum = 0;
    for (const o of opts) sum += o[0];
    let r = Math.random() * sum;
    for (const o of opts) { r -= o[0]; if (r <= 0) { o[1](); return; } }
  }

  // Для «Тёрки» рядом должна быть стена; первую треть боя вторая рука за спиной
  fits(name) {
    const A = ATK[name], P = this.inv.player, alt = P.pos.y - P.groundY;
    if (A.high) return alt > 14 && P.pos.y < 900;
    if (!A.wall) return true;
    this.wall = this.inv.findWall(this.inv.player.pos, this.phase === 1);
    return !!this.wall;
  }

  // Ведёт к герою так, чтобы за left секунд оказаться в gap от него
  rushAt(gap, left) {
    const H = this.inv.player, low = H.pos.y - H.groundY < 4 && this.pos.y - this.groundY < 1.5;
    const sp = Math.min(Math.max(0, this.dist - gap) / Math.max(left, 0.04), 1400);
    this.vel.copy(low ? this.aimFlat : this.aim).multiplyScalar(sp);
    if (!low) this.grounded = false;
    this.boosting = sp > 150;
  }

  // ---------------------------------------------------------------- атака в упор: сближение и замах, потом приём
  // k — во сколько раз короче замах (ответ после блока, сорванная серия)
  startAttack(name, k = 1) {
    const A = ATK[name], I = this.inv;
    if (I.kit.maul.calm) { this.go('neutral'); this.thinkT = 0.3; return; }
    this.go('attack');
    this.atk = A;
    this.atkName = name;
    this.note(name);
    this.step = 'wind';
    // Конец замаха уйдёт в начало приёма (LEAD в fight.js): весь замах остаётся той же длины
    this.windT = Math.max(0.12, A.wind * this.tempo.wind * k - 0.1);
    // Издалека сперва добегает: замах начинается так, чтобы кончиться у героя
    this.left = this.windT + clamp((this.dist - 14) / 260, 0, 0.7);
    this.cd[name] = A.cd || 0;
    I.gr.play([[0, this.phase === 1 ? Q.FIGHT1 : Q.FIGHT], [Math.max(0.05, this.left - this.windT), this.phase === 1 ? Q.FIGHT1 : Q.FIGHT], [this.left * 0.86, A.coil, 'out'], [this.left, A.coil]], { blend: 0.12 });
    I.fx.play('rush', { gain: this.dist > 20 ? 0.7 : 0.35, pos: this.c });
  }

  attackTick(dt) {
    const I = this.inv, H = I.player, A = this.atk;
    this.left -= dt;
    if (this.step === 'wind') {
      this.rushAt(3.1, Math.max(this.left - 0.05, 0.05));
      if (this.left < this.windT * 0.6 && !this.told) { this.told = true; I.fx.play('preHit', { rate: 0.75, gain: 0.8 }); }
      if (this.left > 0) return;
      this.told = false;
      // Бросок в последний миг: отступить шагом не поможет, только рывок
      const r = this.tryHit(A.reach + 3 + this.vel.length() * dt);
      if (r === 'clash') return;
      if (r === 'hit') {
        this.cd.rest = 0;
        if (A.wall) {
          // Стена — от того места, где герой сейчас
          const w = I.findWall(H.pos, this.phase === 1);
          if (!w) { I.strike(M.kick, 'kick'); return; }
          I.strike(B.grindIn, 'grind', { fwd: w.n, data: { W: w, D: Math.max(0, w.D - 1.55), at0: H.pos.clone() } });
          return;
        }
        if (A.high) {
          // Внизу — ближайшая улица: туда он его и вобьёт
          const s = I.findStage(H.pos);
          I.strike(A.m(this.phase), this.atkName, { fwd: s.f, air: true, data: { to: s.o } });
          return;
        }
        I.strike(A.m(this.phase), this.atkName, { pull: A.low });
        return;
      }
      if (r === 'miss') { this.whiff(A); this.go('recover'); this.recoverT = 0.7; }
      else this.whiff(A);
      return;
    }
  }

  // Кулак ушёл в воздух: тело проносит следом
  whiff(A) {
    const I = this.inv;
    I.gr.play([[0, A.coil], [0.12, A.blow, 'snap'], [0.32, A.tail, 'out'], [0.8, A.tail]], { blend: 0.04 });
    I.fx.play('swing', { gain: 1, pos: this.c, rate: 0.75 });
    _d.copy(this.aimFlat);
    _p.copy(this.c).addScaledVector(_d, 1.6).addScaledVector(UP, 0.4);
    I.fx.airRing(_p.clone(), _d.clone(), 5, 0.3, 0.4);
  }

  // Поймал кулак
  startCatch() {
    this.cd.catch = 15 - this.phase * 2;
    this.note('catch');
    this.inv.strike(M.caught, 'catch', { blend: 0.08 });
  }

  // ---------------------------------------------------------------- прыжок, посадка
  startLeap(to) {
    this.go('leap');
    _d.subVectors(to, this.pos);
    const h = Math.hypot(_d.x, _d.z), T = clamp(0.5 + h / 240, 0.6, 1.5);
    this.vel.set(_d.x / T, 0.5 * G * T + _d.y / T, _d.z / T);
    this.grounded = false;
    this.cd.leap = 1.4;
    const W = this.W;
    W.dust.burst(_p.copy(this.pos).setY(this.groundY + 0.3), 16, { size: [1.5, 4.5], speed: 12, life: [0.6, 1.5], flat: true });
    W.effects.crater(this.pos.clone(), 3.2);
    this.inv.fx.play('hit1', { gain: 0.5, pos: this.pos, rate: 0.55 });
    W.audio?.whoosh(0.5);
  }

  // Сверху — к земле рядом с героем, с воронкой
  startDrop() {
    this.go('drop');
    _d.subVectors(this.inv.player.pos, this.pos);
    const h = Math.hypot(_d.x, _d.z);
    if (h > 12) _d.multiplyScalar((h - 9) / h); else _d.set(0, _d.y, 0);
    _d.y = Math.min(_d.y, -10);
    this.vel.copy(_d.normalize()).multiplyScalar(170);
    this.grounded = false;
  }

  land(k) {
    const I = this.inv, H = I.player, W = this.W, p = this.pos.clone();
    this.grounded = true;
    this.vel.set(0, 0, 0);
    this.landT = 0.35 + 0.25 * k;
    W.effects.crater(p, 4 + 6 * k);
    W.effects.shockwave(p.clone().setY(p.y + 0.4), { type: 'ring', radius: 12 + 22 * k, life: 0.6, opacity: 0.3 });
    W.dust.burst(_p.copy(p).setY(p.y + 0.5), Math.round(14 + 20 * k), { size: [3, 9], speed: 10 + 18 * k, life: [0.8, 2.2], flat: true });
    W.debris.explode(p, 3 + 4 * k, 10 + 16 * k);
    W.impact?.(p, 8 + 8 * k, 14 + 26 * k);
    I.fx.play('hit1', { gain: 0.6 + 0.4 * k, pos: p, rate: 0.6 }) || W.audio?.concrete(k, p);
    if (k > 0.6) I.fx.play('slam', { gain: 0.6 * k, pos: p });
    // Рядом с героем: землёй по ногам
    const d = I.heroC.distanceTo(p);
    if (d < 9 + 6 * k && H.pos.y - H.groundY < 3 && H.dashT <= 0) {
      _d.subVectors(I.heroC, p).setY(0).normalize().setY(0.5).normalize();
      I.hurtHero(10 * (0.5 + k), _d.multiplyScalar(90).clone(), false, 0.2);
    }
  }

  touchGround(impact) {
    if (this.far) return;
    if (this.knock > 0 && impact > 60) { this.crash(this.pos.clone(), impact); return; }
    if (this.state === 'leap') { this.land(0.45); this.go('neutral'); this.thinkT = 0.05; return; }
    if (this.state === 'drop') { this.land(0.7); this.go('neutral'); this.thinkT = 0.05; return; }
    if (this.state === 'dive') { this.land(1); this.go('neutral'); this.thinkT = 0.3; return; }
    if (this.knock <= 0 && !this.ramming) this.grounded = true;
  }

  onCrash(point) {
    if (this.inv.chain.kin === this) this.inv.chain.onTargetCrash();
    this.grounded = point.y <= this.groundY + 2;
    this.go('down');
    this.downT = 1.15 - this.phase * 0.12;
    this.landT = this.downT;
  }

  // Лежит: на спину, встаёт через колено
  layDown(t) {
    this.go('down');
    this.lie = true;
    this.riseK = 0;
    this.downT = t;
    this.vel.set(0, 0, 0);
    this.knock = 0;
    this.pos.y = this.groundY = this.inv.ground(this.pos.x, this.pos.z);
    this.grounded = true;
    this.lieFrom = this.root.quaternion.clone();
    this.lieQ = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(this.facing.x, this.facing.z)).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -1.5));
    this.poseQ = this.lieFrom.clone();
  }

  lieTick(dt) {
    this.downT -= dt;
    this.vel.set(0, 0, 0);
    if (this.downT > 0.6) { this.poseQ.slerp(this.lieQ, 1 - Math.exp(-14 * dt)); return; }
    this.riseK = smoothstep(0.6, 0.05, this.downT);
    _q.setFromAxisAngle(UP, Math.atan2(this.facing.x, this.facing.z));
    this.poseQ.copy(this.lieQ).slerp(_q, this.riseK);
    if (this.downT > 0) return;
    this.lie = this.lieHit = false;
    this.poseQ = null;
    this.go('neutral');
    this.thinkT = 0.05;
    if (this.cd.line <= 0 && Math.random() < 0.5) { this.say('rise'); this.cd.line = 8; }
  }

  // ---------------------------------------------------------------- «Молот»: прыжок и двумя руками сверху
  startHammer() {
    const H = this.inv.player;
    this.go('hammer');
    this.note('hammer');
    this.step = 'crouch';
    this.left = 0.2;
    this.cd.hammer = 8;
    this.vel.set(0, 0, 0);
    this.inv.gr.play([[0, Q.FIGHT], [0.18, Q.LAND, 'out'], [0.3, Q.LEAP, 'snap'], [0.75, Q.OVER_C], [3, Q.OVER_C]], { blend: 0.1 });
    void H;
  }

  hammer(dt) {
    const I = this.inv, H = I.player;
    if (this.step === 'crouch') {
      this.left -= dt;
      this.vel.set(0, 0, 0);
      if (this.left > 0) return;
      this.step = 'jump';
      _d.subVectors(H.pos, this.pos);
      const h = Math.hypot(_d.x, _d.z), T = clamp(0.5 + h / 300, 0.55, 1.1);
      this.vel.set(_d.x / T * 0.9, 0.5 * G * T + 26, _d.z / T * 0.9);
      this.grounded = false;
      this.left = T;
      this.W.effects.crater(this.pos.clone(), 4);
      this.W.dust.burst(_p.copy(this.pos).setY(this.groundY + 0.3), 18, { size: [1.5, 5], speed: 12, life: [0.6, 1.6], flat: true });
      I.fx.play('rush', { gain: 0.6, pos: this.c, rate: 0.8 });
      return;
    }
    if (this.step === 'jump') {
      this.vel.y -= G * dt;
      this.left -= dt;
      if (this.vel.y > 6 && this.left > 0) return;
      this.step = 'hang';
      this.left = 0.26 * this.tempo.wind;
      I.fx.play('preHit', { rate: 0.6 });
      return;
    }
    if (this.step === 'hang') {
      // Завис над героем, руки над головой
      this.vel.multiplyScalar(Math.exp(-9 * dt));
      this.left -= dt;
      if (this.left > 0) return;
      this.step = 'dive';
      // Куда он бьёт, решено сейчас: герой ещё успевает уйти
      this.aimAt.copy(H.pos);
      this.aimAt.y = this.W.city.groundHeightAt(this.aimAt.x, this.aimAt.z, H.pos.y + 1);
      I.fx.play('swing', { gain: 1, pos: this.c, rate: 0.65 });
      return;
    }
    _d.subVectors(this.aimAt, this.pos);
    const l = _d.length();
    this.vel.copy(_d).divideScalar(l || 1).multiplyScalar(210);
    if (l > 210 * dt + 2.4 && this.pos.y > this.groundY + 0.4) return;
    const dh = Math.hypot(H.pos.x - this.pos.x, H.pos.z - this.pos.z), low = H.pos.y - this.aimAt.y < 5;
    if (H.dashT <= 0 && dh < 6.5 && low) { I.strike(M.hammer, 'hammer', { blend: 0.08 }); return; }
    // Мимо: кулаки в асфальте, миг не вытащить
    this.pos.copy(this.aimAt);
    this.vel.set(0, 0, 0);
    this.land(1);
    I.gr.play([[0, Q.OVER_C], [0.06, Q.OVER, 'snap'], [3, Q.OVER]], { blend: 0.04 });
    if (H.dashT > 0 && dh < 16) I.onDodge(this, 'hammer');
    this.go('stuck');
    this.stuckT = lerp(1.5, 1.0, (this.phase - 1) / 2);
    this.landT = 0;
  }

  // ---------------------------------------------------------------- топчет лежачего
  startStomp() {
    const H = this.inv.player;
    this.cd.stomp = 6;
    this.go('stomp');
    _d.subVectors(H.pos, this.pos);
    const h = Math.hypot(_d.x, _d.z), T = clamp(0.3 + h / 160, 0.32, 0.6);
    this.left = T;
    this.vel.set(_d.x / T, h > 5 ? 0.5 * G * T : 0, _d.z / T);
    this.grounded = h <= 5;
    this.inv.gr.play([[0, Q.STAND], [T, Q.STOMP_C, 'out'], [2, Q.STOMP_C]], { blend: 0.1 });
  }

  stompTick(dt) {
    const I = this.inv;
    if (!this.grounded) this.vel.y -= G * dt;
    this.left -= dt;
    if (this.left > 0) return;
    this.vel.set(0, 0, 0);
    if (I.heroLying && this.dist < 6) {
      // Ногой, верхом кулаками или за ногу и об всё подряд — по очереди. Герой почти кончился —
      // садится сверху и бьёт в лицо: добивать он любит вблизи
      const can = ['stomp'], weak = I.heroHP < 200;
      if ((this.cd.anvil || 0) <= 0) can.push('anvil');
      if (this.cd.club <= 0) can.push('club');
      const how = weak && can.includes('anvil') && this.lastAtk !== 'anvil' && Math.random() < 0.7 ? 'anvil' : this.pickBy(can, 0.02);
      this.note(how);
      if (how === 'club') this.cd.club = ATK.club.cd;
      if (how === 'anvil') this.cd.anvil = 13;
      I.strike(how === 'club' ? CL.clubLie : how === 'anvil' ? B.anvil : M.stomp, how, { fwd: this.lieDir(), ...(how === 'club' ? { blend: 0.16 } : {}) });
      return;
    }
    // Откатился: нога ушла в пустой асфальт
    this.land(0.4);
    I.gr.play([[0, Q.STOMP_C], [0.1, Q.STOMP, 'snap'], [0.6, Q.STOMP]], { blend: 0.04 });
    this.go('stuck');
    this.stuckT = 0.6;
    this.landT = 0;
  }

  // Вдоль лежащего героя, от ног к голове: на него и наступает
  lieDir() {
    const F = this.inv.pin;
    return F ? F.face.clone().negate() : this.aimFlat.clone();
  }

  // ---------------------------------------------------------------- «Бык»: плечом с разгона и сквозь дома
  startBull(behind = false) {
    this.go('bull');
    this.note('bull');
    this.step = 'lower';
    this.left = behind ? 0.12 : 0.42 * this.tempo.wind;
    this.cd.bull = 7;
    const keys = [[0, Q.FIGHT], [this.left * 0.8, Q.mix(Q.BULL, { py: -0.42, fR: [-0.18, 0, -0.5], aR: 0.7, fL: [0.18, 0, 0.3] }), 'out']];
    for (let i = 0; i < 14; i++) keys.push([this.left + 0.12 + i * 0.15, i % 2 ? Q.BULL : Q.BULL2]);
    this.inv.gr.play(keys, { blend: 0.12 });
    this.inv.fx.play('preHit', { rate: 0.55 });
  }

  bull(dt) {
    const I = this.inv, H = I.player;
    if (this.step === 'lower') {
      this.left -= dt;
      this.vel.multiplyScalar(Math.exp(-6 * dt));
      if (this.left > 0) return;
      this.step = 'charge';
      this.runT = 1.6;
      this.dirLock.copy(this.aim);
      this.chargeV = Math.max(lerp(230, 360, (this.phase - 1) / 2), H.speed + 140);
      I.fx.play('rush', { gain: 1, pos: this.c, rate: 0.85 });
      if (this.chargeV > 330) I.fx.play('sonicBoom', { gain: 0.55, pos: this.c });
      this.inv.fx.wind(this.c, this.aim, 16, 0.5);
      this.W.effects.crater(this.pos.clone(), 4);
      return;
    }
    this.runT -= dt;
    // Доворачивает к герою, но не мгновенно: уйти в сторону можно
    _d.copy(this.aim);
    const ang = this.dirLock.angleTo(_d), turn = 1.4 * dt;
    if (ang > 1e-3) this.dirLock.lerp(_d, Math.min(1, turn / ang)).normalize();
    if (this.pos.y - this.groundY < 3 && this.dirLock.y < 0) this.dirLock.y *= 0.2;
    this.vel.copy(this.dirLock).multiplyScalar(this.chargeV);
    this.grounded = false;
    this.boosting = true;
    // Мостовая рвётся под ногами
    if (this.pos.y - this.groundY < 3) {
      this.furD = (this.furD || 0) + this.chargeV * dt;
      if (this.furD > 7) { this.furD = 0; I.fx.furrow(this.pos, this.chargeV); }
    }
    const reach = 3.6 + this.chargeV * dt;
    if (this.dist < reach) {
      const r = this.tryHit(reach + 1);
      if (r === 'dodge' || r === 'clash') return;
      I.strike(M.bull, 'bull', { fwd: this.dirLock.clone(), blend: 0.08, data: { v: Math.min(this.chargeV, 250) } });
      return;
    }
    if (this.runT <= 0 || (this.runT < 1.2 && this.aim.dot(this.dirLock) < -0.2)) {
      this.go('skid');
      this.skidT = 0.8;
    }
  }

  // ---------------------------------------------------------------- подбросил — догоняет в воздухе
  startJuggle() {
    this.go('juggle');
    this.left = 0.42;
    this.inv.gr.play([[0, Q.LAND], [0.12, Q.LEAP, 'snap'], [0.4, Q.OVER_C], [2, Q.OVER_C]], { blend: 0.08 });
    this.W.effects.crater(this.pos.clone(), 6);
    this.inv.fx.play('rush', { gain: 0.8, pos: this.c });
  }

  juggle(dt) {
    const I = this.inv, H = I.player;
    this.left -= dt;
    // Туда, где герой будет, на рост выше него
    _lc.copy(I.heroC).addScaledVector(H.vel, Math.max(this.left, 0)).addScaledVector(UP, 1.2);
    _d.subVectors(_lc, this.c);
    this.vel.copy(_d).divideScalar(Math.max(this.left, 0.05)).clampLength(0, 1500);
    this.grounded = false;
    // Герой вышел из падения рывком: не догнал
    if (H.knockT <= 0 && this.left < 0.3) { this.go('neutral'); this.thinkT = 0.2; return; }
    if (this.left > 0) return;
    if (this.dist < 12) I.strike(this.phase > 1 && Math.random() < 0.65 ? B.airbeat : M.axe, 'axe', { blend: 0.1, air: true });
    else { this.go('neutral'); this.thinkT = 0.1; }
  }

  // ---------------------------------------------------------------- автобус: бросает людей, бьёт того, кто поймал
  findBus() {
    const T = this.W.traffic;
    if (!T?.cars) return null;
    let best = null, bd = 240;
    for (const car of T.cars) {
      if (car.state !== 'drive' || car.hp <= 0) continue;
      const d = car.pos.distanceTo(this.pos) * (car.type === 'bus' ? 0.5 : 1);
      if (d < bd) { bd = d; best = car; }
    }
    return best;
  }

  startBus() {
    const car = this.findBus();
    if (!car) { this.startAttack('cross'); return; }
    this.go('bus');
    this.step = 'go';
    this.bus = car;
    this.left = clamp(car.pos.distanceTo(this.pos) / 260, 0.3, 0.9);
    this.cd.bus = 32;
    this.note('bus');
  }

  letBusGo() {
    const car = this.bus;
    this.bus = null;
    if (car && car.state === 'held') this.W.traffic.throwObj(car, _v.set(0, -2, 0));
  }

  busTick(dt) {
    const I = this.inv, H = I.player, T = this.W.traffic, car = this.bus;
    if (!car) { this.go('neutral'); return; }
    if (this.step === 'go') {
      if (car.state !== 'drive' && car.state !== 'wreck') { this.bus = null; this.go('neutral'); return; }
      this.left -= dt;
      _lc.copy(car.pos).addScaledVector(UP, 1.5);
      _d.subVectors(_lc, this.pos);
      const l = _d.length();
      this.vel.copy(_d).divideScalar(l || 1).multiplyScalar(Math.min(600, l / Math.max(this.left, 0.05)));
      this.grounded = false;
      this.faceTarget = false;
      if (l > 3.5 && this.left > 0) return;
      T.hold(car);
      car.byGronn = true;
      this.step = 'lift';
      this.left = 0.85;
      this.vel.set(0, 0, 0);
      I.gr.play([[0, Q.LAND], [0.4, Q.CARRY_UP], [0.75, Q.mix(Q.CARRY_UP, { sp: [-0.22, 0, 0], ch: [-0.26, 0, 0] })], [0.87, Q.THROW, 'snap'], [1.4, Q.THROW]], { blend: 0.12 });
      I.fx.play('clash', { gain: 0.5, pos: car.pos, rate: 0.7 });
      this.W.audio?.metal(0.6, car.pos.clone());
      this.say('bus', 2);
      return;
    }
    if (this.step === 'lift') {
      // Над головой, лицом к герою
      this.left -= dt;
      this.vel.y = this.pos.y - this.groundY > 0.3 ? -20 : 0;
      this.grounded = this.pos.y - this.groundY < 0.3;
      _lc.copy(this.c).addScaledVector(UP, 1.6 * S);
      T.setHeld(car, _lc, _q.setFromAxisAngle(UP, Math.atan2(this.aimFlat.x, this.aimFlat.z)));
      if (this.left > 0) return;
      // Высоко и в сторону от героя: долетит до земли секунды за четыре
      const s = Math.random() < 0.5 ? -1 : 1;
      _r.crossVectors(this.aimFlat, UP).normalize();
      _d.copy(this.aimFlat).multiplyScalar(0.35).addScaledVector(_r, s).addScaledVector(UP, 0.85).normalize();
      T.throwObj(car, _d.clone().multiplyScalar(80));
      car.byGronn = true;
      I.fx.play('swing', { gain: 1, pos: this.c, rate: 0.6 });
      this.step = 'watch';
      this.left = 6;
      return;
    }
    // Смотрит, что сделает герой
    this.left -= dt;
    this.vel.set(0, this.grounded ? 0 : -20, 0);
    if (H.held && H.held.ref === car) {
      car.byGronn = false;
      this.say('busCaught', 1.6);
      this.bus = null;
      this.startBack();
      return;
    }
    if (car.state !== 'fly' || this.left <= 0) {
      if (car.state !== 'fly' && car.state !== 'held') this.say('busLost', 2);
      this.bus = null;
      this.go('neutral');
      this.thinkT = 0.4;
    }
  }

  // В спину тому, у кого заняты руки
  startBack() {
    this.go('back');
    this.step = 'rush';
    this.left = 0.55;
    this.inv.gr.play([[0, Q.LEAP], [0.5, Q.KICK_C], [2, Q.KICK_C]], { blend: 0.12 });
  }

  backTick(dt) {
    const I = this.inv, H = I.player;
    this.left -= dt;
    _lc.copy(I.heroC).addScaledVector(H.facing, -3);
    _d.subVectors(_lc, this.c);
    const l = _d.length();
    this.vel.copy(_d).divideScalar(l || 1).multiplyScalar(Math.min(900, l / Math.max(this.left, 0.05)));
    this.grounded = false;
    if (l > 2.4 && this.left > 0) return;
    if (H.dashT > 0) { I.onDodge(this); return; }
    this.dropHeld();
    I.strike(M.kick, 'back', { fwd: H.facing.clone(), behind: true });
  }

  // ---------------------------------------------------------------- стоит и говорит: окно
  startTaunt() {
    this.go('taunt');
    this.cd.taunt = 16;
    this.tauntT = 2.2;
    this.say('taunt');
  }

  // ---------------------------------------------------------------- герой улетел: настигает сзади
  startHunt() {
    this.farT = 0;
    this.go('hunt');
    this.huntT = rand(1.2, 2.4);
    this.say('chase', 1.8);
  }

  hunt(dt) {
    this.huntT -= dt;
    if (this.inv.kit.maul.calm) { this.go('neutral'); return; }
    this.flyTo(dt, this.dist);
    if (this.state !== 'hunt' || this.huntT > 0) return;
    const I = this.inv, H = I.player;
    if (this.dist < 400) { this.go('neutral'); return; }
    // Из-за спины, на сверхзвуке
    _d.copy(H.vel);
    if (_d.lengthSq() < 4) _d.copy(H.facing);
    _d.normalize();
    _p.copy(H.pos).addScaledVector(_d, -170).addScaledVector(UP, 6);
    _p.y = Math.max(_p.y, this.W.city.groundHeightAt(_p.x, _p.z, _p.y + 1) + 2);
    this.pos.copy(_p);
    this.vel.copy(_d).multiplyScalar(H.speed);
    this.lookAtPoint(I.heroC);
    this.facing.copy(this.aimFlat);
    this.inv.fx.wind(this.c, _d, 40, 0.8);
    I.fx.play('sonicBoom', { gain: 0.9, pos: this.c });
    this.say('hunt', 1.6);
    // Плечом — если давно не бежал; иначе догоняет другим приёмом
    if (this.fresh('bull') > 0.1) this.startBull(true); else this.startAttack(this.reply(), 0.75);
  }

  // ---------------------------------------------------------------- улетел далеко: спиной вперёд, сквозь дома
  // Дорогу выбирает hurlPath (fight.js): на пути дома, в конце — место, где упасть
  // hard — сорвало с кулака: первые сотни метров за мгновение, раз ударяется об улицу и летит дальше
  hurled(dir, L, y1, hard = false) {
    this.go('hurled');
    this.lieHit = false;
    this.knock = 1;
    this.smashed = 0;
    this.grounded = false;
    this.graceT = 0;
    this.far = { t: 0, T: hard ? clamp(0.42 + L / 4500, 0.6, 0.95) : clamp(0.72 + L / 420, 1, 1.6), L, hard, hop: 0, d: dir.clone().setY(0).normalize(), p: this.pos.clone(), y1, h: 5 + L * 0.012, sk: 0, v: 0, roll: rand(-0.5, 0.5) };
    this.facing.copy(this.far.d).negate();
    this.poseQ = this.root.quaternion.clone();
    if (hard) {
      this.burst = new Set();
      // Где ударится в первый раз: улица там должна быть примерно на той же высоте
      const A = this.far, s = L * this.flown(HOP), y = this.inv.ground(A.p.x + A.d.x * s, A.p.z + A.d.z * s);
      A.yb = Math.abs(y - lerp(A.p.y, y1, 0.85)) < 5 ? y : null;
      A.h = 15;
    }
  }

  // Какую долю пути пролетел к доле времени u. Сорванный с кулака почти весь путь проходит за первые десятые секунды
  flown(u) { const f = (K) => (1 - Math.exp(-K * u)) / (1 - Math.exp(-K)); return this.far.hard ? 0.9 * f(5) + 0.1 * u : f(1.1); }

  hurledTick(dt) {
    const A = this.far, I = this.inv;
    this.faceTarget = false;
    if (!A) { this.startRegain(); return; }
    this.knock = 1;
    A.t += dt;
    _q.setFromAxisAngle(UP, Math.atan2(-A.d.x, -A.d.z));
    if (A.t < A.T) {
      const u = A.t / A.T, e = this.flown(u);
      _d.copy(A.p).addScaledVector(A.d, A.L * e);
      if (A.hard && A.yb !== null) {
        const a = u < HOP, w = a ? u / HOP : (u - HOP) / (1 - HOP);
        _d.y = (a ? lerp(A.p.y, A.yb + 0.2, w) : lerp(A.yb + 0.2, A.y1 + 0.2, w)) + 4 * (a ? A.h : 7) * w * (1 - w);
        if (!a && !A.hop) {
          A.hop = 1;
          _p.copy(_d).setY(A.yb + 0.3);
          I.breakGround(_p.clone(), 10, 1, 60);
          I.gore.chunks(_p.clone(), A.d, 16, 26, 1.2);
          I.fx.play('slam', { gain: 1, pos: _p, rate: 0.7 });
          I.fx.play('bigBoom', { gain: 0.7, pos: _p });
        }
      } else _d.y = lerp(A.p.y, A.y1 + 0.2, u) + 4 * A.h * u * (1 - u);
      this.vel.subVectors(_d, this.pos).divideScalar(Math.max(dt, 1e-3)).clampLength(0, A.hard ? 16000 : 900);
      // Тело складывается вокруг удара и понемногу валится на спину
      _q.multiply(_qr.setFromAxisAngle(_v.set(1, 0, 0), -0.62 - 0.8 * u)).multiply(_qr.setFromAxisAngle(_v.set(0, 1, 0), A.roll * Math.sin(u * 4)));
      this.poseQ.slerp(_q, 1 - Math.exp(-13 * dt));
      return;
    }
    if (!A.sk) {
      A.sk = 1;
      A.v = A.hard ? 230 : 95;
      A.fur = 0;
      this.lie = true;
      this.riseK = 0;
      this.pos.y = this.groundY = I.ground(this.pos.x, this.pos.z);
      I.breakGround(this.pos.clone().setY(this.pos.y + 0.3), A.hard ? 9 : 4.5, 1, A.hard ? 60 : 40);
      I.gore.heave(this.pos.clone(), 7, 1);
      I.fx.play('slam', { gain: 0.9, pos: this.pos, rate: 0.8 });
      this.W.audio?.crumble?.(0.8, 'concrete', this.pos.clone());
    }
    // Пропахал спиной борозду — и замер
    A.v *= Math.exp(-(A.hard ? 4.2 : 5.4) * dt);
    this.vel.copy(A.d).multiplyScalar(A.v);
    this.pos.y = I.ground(this.pos.x, this.pos.z);
    A.fur += A.v * dt;
    if (A.fur > (A.hard ? 3.4 : 2.2)) {
      A.fur = 0;
      _p.copy(this.pos).setY(this.pos.y + 0.2);
      this.W.effects.crater(_p.clone(), A.hard ? 4 : 2.8);
      this.W.dust.burst(_p, 3, { size: [0.7, 2.4], speed: 6, life: [0.5, 1.4], flat: true });
      I.gore.chunks(_p.clone(), A.d, 6, 11, 0.9);
      I.gore.heave(_p.clone(), 2.4, 1);
    }
    _q.multiply(_qr.setFromAxisAngle(_v.set(1, 0, 0), -1.5));
    this.poseQ.slerp(_q, 1 - Math.exp(-16 * dt));
    if (A.v < 9) { this.layDown(1.15); this.lieHit = Math.random() < 0.5; }   // через раз встаёт раньше, чем до него долетят
  }

  // ---------------------------------------------------------------- пропал: прыжком за крыши. Вернётся с домом (tower.js)
  startTower() {
    this.go('tower');
    this.note('tower');
    this.step = 'leave';
    this.left = 0.72;
    this.cd.tower = rand(38, 52);
    this.vel.set(0, 0, 0);
    this.up = false;
    this.tore = this.told = false;
  }

  towerTick(dt) {
    const I = this.inv, H = I.player;
    this.left -= dt;
    this.faceTarget = this.step === 'leave';
    if (this.step === 'leave') {
      if (this.left > 0.5) { this.vel.set(0, 0, 0); return; }
      if (!this.up) {
        this.up = true;
        this.vel.copy(this.aimFlat).multiplyScalar(-230).setY(430);
        this.grounded = false;
        I.breakGround(this.pos.clone(), 7, 0.8);
        I.fx.play('sonicBoom', { gain: 0.6, pos: this.c });
        I.fx.wind(this.c, _v.copy(this.vel).normalize(), 20, 0.5);
      }
      this.grounded = false;
      this.boosting = true;
      if (this.left > 0) return;
      this.root.visible = false;
      this.step = 'gone';
      this.left = rand(2.3, 3.6);
      I.theme.duck(1);
      return;
    }
    // Его нет: ни на улице, ни в небе
    this.pos.copy(H.pos);
    this.pos.y += 420;
    this.vel.set(0, 0, 0);
    this.grounded = false;
    if (!this.tore && this.left < 1.5) { this.tore = true; if (!I.tower.tear()) { this.towerBack(); return; } }
    if (!this.told && this.left < 0.4) { this.told = true; I.fx.play('preHit', { rate: 0.5, gain: 1 }); }
    if (this.left > 0) return;
    const P0 = H.pos, city = this.W.city, free = !I.duo.on && !I.skyFall && H.knockT <= 0 && !I.heroDown && H.speed < 320 && P0.y < 560 && !city.isInside(_p.copy(P0).setY(P0.y + 1));
    if (free) { I.tower.come(); return; }
    if (this.left < -7) this.towerBack();
  }

  // С домом не вышло: просто вылетает плечом вперёд
  towerBack() {
    const I = this.inv, H = I.player;
    I.tower.clear();
    this.pos.copy(H.pos).addScaledVector(I.realRig.direction, 150);
    this.pos.y = Math.max(H.pos.y + 12, I.ground(this.pos.x, this.pos.z) + 40);
    this.root.visible = true;
    this.startBull(true);
  }

  // ---------------------------------------------------------------- кадр
  update(dt, H, camPos) {
    if (this.state === 'wait') return;
    const I = this.inv;
    this.t += dt;
    if (this.state === 'duo' || this.state === 'scene') {
      this.cd.tower -= dt;
      this.dist = this.lookAtPoint(I.heroC);
      this.groundY = I.ground(this.pos.x, this.pos.z);
      this.orient(dt);
      this.animate(dt, camPos);
      return;
    }
    for (const k in this.cd) this.cd[k] -= dt;
    this.graceT -= dt;
    this.graceCd -= dt;
    this.laserHeat = Math.max(0, this.laserHeat - dt * 0.4);
    this.dist = this.lookAtPoint(I.heroC);
    this.faceTarget = true;
    this.boosting = false;
    this.braking = false;
    if (this.guardT > 0) { this.guardT -= dt; if (this.guardT <= 0) this.guardK = 0; }
    if (this.watchTurn(dt)) return;
    this.watchChain();

    switch (this.state) {
      case 'offer':
        // «Бей»: стоит и ждёт. Не ударит герой — начнёт сам
        this.vel.set(0, 0, 0);
        this.grounded = true;
        if (this.t > 9) I.firstBlow(true);
        break;
      case 'neutral': this.neutral(dt); if (this.state === 'neutral') this.footsteps(dt); break;
      case 'attack': this.attackTick(dt); if (this.state === 'attack') this.footsteps(dt); break;
      case 'leap': this.vel.y -= G * dt; break;
      case 'drop': break;
      case 'dive': this.vel.y -= G * dt; if (this.t > 8) this.go('neutral'); break;
      case 'hammer': this.hammer(dt); break;
      case 'stomp': this.stompTick(dt); break;
      case 'bull': this.bull(dt); break;
      case 'juggle': this.juggle(dt); break;
      case 'bus': this.busTick(dt); break;
      case 'back': this.backTick(dt); break;
      case 'hunt': this.hunt(dt); break;
      case 'tower': this.towerTick(dt); break;
      case 'hurled': this.hurledTick(dt); break;
      case 'taunt':
        this.tauntT -= dt;
        this.walk(dt, 0);
        if (this.tauntT <= 0) { this.go('neutral'); this.thinkT = 0.1; }
        break;
      case 'stuck':
        this.stuckT -= dt;
        this.vel.set(0, 0, 0);
        if (this.stuckT <= 0) { this.go('neutral'); this.thinkT = 0.1; }
        break;
      case 'skid':
        this.skidT -= dt;
        this.vel.multiplyScalar(Math.exp(-3 * dt));
        if (!this.grounded) this.vel.y -= G * 0.5 * dt;
        if (this.skidT <= 0) { this.go('neutral'); this.thinkT = 0.15; }
        break;
      case 'guard':
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        if (this.t > 0.4) {
          // Два блока подряд — отвечает сам
          if (this.guarded >= 2) { this.guarded = 0; this.guardK = 0; this.startAttack(this.reply(), 0.6); }
          else this.go('neutral');
        }
        break;
      case 'recover':
        this.recoverT -= dt;
        this.vel.multiplyScalar(Math.exp(-6 * dt));
        if (!this.grounded && this.pos.y - this.groundY > 1) this.vel.y -= G * 0.4 * dt;
        if (this.recoverT <= 0) { this.go('neutral'); this.thinkT = 0.05; }
        break;
      case 'stun':
        this.stunT -= dt;
        this.vel.multiplyScalar(Math.exp(-5 * dt));
        if (!this.grounded && this.pos.y - this.groundY > 1) this.vel.y -= G * dt;
        if (this.stunT <= 0) { this.go('neutral'); this.thinkT = 0.05; }
        break;
      case 'knock':
        if (I.chain.kin !== this) this.knock -= dt;
        this.vel.multiplyScalar(Math.exp(-2.2 * dt));
        this.vel.y -= 22 * (1 - spaceK(this.pos.y)) * dt;
        this.faceTarget = false;
        if (this.knock <= 0) this.startRegain();
        break;
      case 'regain':
        this.vel.multiplyScalar(Math.exp(-12 * dt));
        this.regainT -= dt;
        if (this.regainT <= 0) {
          this.go('neutral');
          this.thinkT = 0.05;
          if (this.graceT > 0 || this.rage()) break;
          if (this.pos.y - this.groundY > 25 && H.pos.y - H.groundY < 6 && this.dist < 300) this.startDrop();
          else if (this.dist < 200 && this.cd.rest <= 0 && !this.pendingPhase && !I.finalReady) this.startAttack(this.reply(), 0.8);
        }
        break;
      case 'down':
        if (this.lie) { this.lieTick(dt); break; }
        this.downT -= dt;
        this.vel.set(0, 0, 0);
        if (this.downT <= 0) {
          this.go('neutral');
          this.thinkT = 0.1;
          this.grounded = this.pos.y <= this.groundY + 0.1;
          if (this.cd.line <= 0 && Math.random() < 0.35) { this.say('rise'); this.cd.line = 8; }
        }
        break;
      default:
    }
    if (this.state === 'duo' || this.state === 'scene') { this.orient(dt); this.animate(dt, camPos); return; }

    this.ramming = this.vel.lengthSq() > 180 * 180;
    if (!this.ramming && this.knock <= 0) this.smashed = 0;
    this.stance();
    this.move(dt);
    this.orient(dt);
    this.animate(dt, camPos);
  }

  // Герой бил изо всех сил — он возвращается злым: сразу бежит или хватает, без раздумий
  rage() {
    const I = this.inv;
    if (!this.anger || this.graceT > 0 || I.kit.maul.calm || this.pendingPhase || I.finalReady || I.heroDown || !I.fightOn || Math.random() > 0.35 + this.anger) return false;
    this.anger = 0;
    this.cd.rest = 0;
    if (this.dist > 260) return false;
    if (this.dist > 26 && this.cd.bull <= 0 && this.fresh('bull') > 0.1 && Math.random() < 0.4) this.startBull(); else this.startAttack(this.reply(), 0.75);
    return true;
  }

  startRegain() {
    this.knock = 0;
    this.anger = Math.max(this.anger, 0.3);
    if (this.grounded || this.pos.y - this.groundY < 2) { this.go('neutral'); this.thinkT = 0.15; this.rage(); return; }
    this.go('regain');
    this.regainT = 0.34 - this.phase * 0.06;
    this.inv.fx.wind(this.c, _v.copy(this.vel).normalize(), 12, 0.4);
    this.inv.fx.play('brake', { pos: this.c });
  }

  walled(from, to) {
    const n = clamp(Math.ceil(from.distanceTo(to) / 8), 3, 30);
    for (let i = 0; i < n; i++) {
      if (this.W.city.sphereQuery(_v2.lerpVectors(from, to, i / n), 3, this.hits).some((b) => b.alive) || this.W.city.inFalling?.(_v2, 3)) return true;
    }
    return false;
  }

  hide() {
    super.hide();
    this.poseQ = null;
  }
}
