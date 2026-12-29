import * as THREE from 'three';
import { clamp } from '../utils.js';
import * as M from './moves.js';
import * as R from './rage.js';
import * as Q from './poses.js';
import { mix } from './rig.js';
import { GAITS } from './gait.js';
import { LINES, pick } from './lines.js';
import { Maul } from './maul.js';

// Что герой умеет только против Гронна: блок на Shift, силы (стамина), яростные удары ЛКМ с буквой,
// вырванная башня в руках (maul.js) и ответы из-под него. Партитуры — rage.js.
// Силы тратят и блок, и ярость: закрыться или ударить изо всех сил — решает игрок.

const HOLD = 0.05;          // в секунду, пока просто держит блок
const REGEN = 0.16, REST = 0.7;   // возвращаются через REST с после последней траты
const PERFECT = 0.15;       // с: поднял руки в самый миг удара — отбил
const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _r = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler();

// Чем встречает каждую его атаку и сколько это стоит. Со спины и лёжа блока нет
const BLOCK = {
  backhand: ['guardBack', 0.16], kick: ['guardKick', 0.24], cross: ['guardTwo', 0.26], slaps: ['guardTwo', 0.2],
  flurry: ['guardTwo', 0.36], barrage: ['guardKick', 0.36], hammer: ['guardOver', 0.38], axe: ['guardOver', 0.34],
  bull: ['guardBull', 0.42], throat: ['guardGrab', 0.24], whirl: ['guardGrab', 0.24], pound: ['guardGrab', 0.3],
  drag: ['guardGrab', 0.3], gong: ['guardGrab', 0.3], skull: ['guardGrab', 0.3], crush: ['guardGrab', 0.34], pendulum: ['guardGrab', 0.3],
  club: ['guardGrab', 0.34], breaker: ['guardGrab', 0.34], grind: ['guardGrab', 0.3], plunge: ['guardGrab', 0.3], sky: ['guardGrab', 0.34],
};
const TWOHAND = ['hammer', 'axe', 'bull'];
// Буква → удар. Несколько — по очереди. Сил меньше, чем стоит удар, — бьёт на последних, но бьёт
const COST = { haymaker: 0.18, spinfist: 0.18, skullers: 0.22, launcher: 0.2, spike: 0.22, spikeAir: 0.22, mount: 0.3, storm: 0.24, heel: 0.2, brace: 0.15 };
const LAST = 0.06;          // меньше этого сил нет совсем
const CAN = ['neutral', 'attack', 'guard', 'recover', 'stun', 'stuck', 'skid', 'down', 'taunt', 'regain', 'knock', 'hurled', 'leap', 'drop', 'dive', 'hammer', 'hunt', 'juggle', 'back', 'bull', 'stomp'];
const FLYING = ['knock', 'hurled', 'regain'];
const WANT = 0.6;           // с: столько помнит нажатие, которому пока нельзя
const LATE = 0.13;          // с: ЛКМ чуть раньше буквы — тоже удар с буквой
const FAR = 270;            // м: дальше уже не достать разбегом
const RUSH = mix(R.RG_C, { py: -0.06, pel: [0.55, -0.4, 0], fR: [-0.14, 0.24, -0.6], fL: [0.14, 0.34, -0.42], aR: 1.1, aL: 1.1 });

export class HeroKit {
  constructor(F) {
    this.F = F;
    this.maul = new Maul(F);
    this.guardDrive = (dt, input, cam) => this.guardTick(dt, input, cam);
    this.rushDrive = (dt) => this.rushTick(dt);
    this.fallDrive = (dt) => this.fallTick(dt);
    this.reset();
  }

  reset() {
    this.st = 1;
    this.restT = 0;
    this.guarding = false;
    this.guardT = 0;
    this.held = this.edge = false;
    this.run = 0;             // сколько ударов с буквой подряд прошло без его ответа
    this.broken = 0;
    this.rush = null;
    this.fall = null;
    this.last = null;
    this.same = 0;
    this.turn = 0;
    this.holdT = 0;
    this.mountCd = 0;
    this.want = null;
    this.lateT = 0;
    this.palm = false;
    this.braceT = this.ripT = 0;
    this.maul?.clear();
  }

  spend(k) { this.st = Math.max(0, this.st - k); this.restT = REST; }

  // Свои режимы тела (не партитура и не серия)
  get mine() { const d = this.F.player.driven; return d === this.guardDrive || d === this.rushDrive || d === this.fallDrive || this.maul.owns(d); }

  // Отпустить тело: сцена, приём, поражение
  free() {
    const P = this.F.player;
    if (this.guarding) this.guardOff();
    if (P.driven === this.rushDrive || P.driven === this.fallDrive) { P.driven = null; P.poseQ = null; this.F.hr.release(0.15); }
    this.rush = this.fall = null;
    this.maul.letGo();
  }

  // ---------------------------------------------------------------- каждый кадр, до хода героя. true — нажатия съедены
  pre(input, dt) {
    const F = this.F, P = F.player, G = F.gronn;
    const shift = input.boost && input.moveZ <= 0 && input.boostK == null;
    this.edge = shift && !this.held;
    this.held = shift;
    this.holdT = input.lmbHeld ? this.holdT + dt : 0;
    this.mountCd -= dt;
    this.broken -= dt;
    this.restT -= dt;
    this.lateT -= dt;
    this.braceT -= dt;
    if (!F.duo.on && P.knockT <= 0) this.ripT -= dt;
    if (this.want && (this.want.t -= dt) <= 0) this.want = null;
    if (this.guarding) this.spend(HOLD * dt);
    // Пока бьёт изо всех сил, отдышаться почти не успевает
    else if (this.restT <= 0 && !this.held) this.st = Math.min(1, this.st + REGEN * dt * (F.duo.on && F.duoName === 'hero' ? 0.4 : 1));
  }

  act(input) {
    const F = this.F, P = F.player, G = F.gronn;
    if (F.heroDown || F.skyFall) { this.want = null; if (this.guarding) this.guardOff(); return false; }
    if (input.dash || (input.boost && input.moveZ > 0)) this.want = null;
    if (this.rush) { input.punch = false; if (input.boost && input.moveZ > 0 || input.dash) this.free(); return true; }
    if (this.maul.on) { if (this.guarding) this.guardOff(); return this.maul.act(input); }
    // Оступился после удара: рывок и полёт выводят сразу
    if (this.fall && (input.dash || (input.boost && input.moveZ > 0) || this.edge)) this.free();
    // Блок
    const can = P.knockT <= 0 && !P.held && !P.slamming && P.dashT <= 0 && this.broken <= 0 && (!P.driven || P.driven === F.chain.driven || P.driven === this.guardDrive);
    if (this.guarding && (!this.held || !can || input.dash || this.st <= 0.01)) this.guardOff();
    else if (!this.guarding && this.held && can && this.st > 0.08) this.guardOn();
    if (this.guarding) {
      this.guardT += F.realDt;
      if (input.punch) {
        input.punch = false;
        if (G.dist < 16 && this.st > 0.1 && CAN.includes(G.state) && !G.lie) { this.spend(0.18); this.guardOff(); F.answer(R.bash); }
      }
      input.grab = input.spin = input.heavyHeld = false;
      return true;
    }
    // Бежит плечом вперёд, а игрок нажал ЛКМ: герой упрётся, когда тот долетит (block ниже)
    if (input.punch && G.state === 'bull' && F.isTarget(G)) { this.braceT = 1; this.want = null; input.punch = false; return false; }
    // Проносит после удара: новое нажатие ждёт, пока встанет на ноги
    if (this.fall) {
      const L = input.punch && this.letter(input);
      if (L) this.want = { L, mx: input.moveX, t: WANT };
      input.punch = false;
      return true;
    }
    // Нажал R, пока летел от удара или был занят: вырвет, как только встанет
    if (input.grab && !P.held && (P.knockT > 0 || F.tail || (P.driven && P.driven !== F.chain.driven))) this.ripT = 1.2;
    // Вырвать башню или кусок дома. Гронн вплотную — та же R берёт его за спину (style в fight.js)
    if ((input.grab || this.ripT > 0) && !P.held && P.knockT <= 0 && !F.tail && (!P.driven || P.driven === F.chain.driven) && !(F.isTarget(G) && G.dist < 9 && F.rideCd <= 0 && !G.lie)) {
      const seg = this.maul.find();
      if (seg || input.grab) this.ripT = 0;
      if (seg) { input.grab = false; if (F.chain.kin) F.chain.end(); this.maul.rip(seg); return true; }
    }
    return this.wants(input);
  }

  // ---------------------------------------------------------------- блок
  guardOn() {
    const F = this.F, P = F.player;
    if (F.chain.kin) F.chain.end();
    this.guarding = true;
    this.guardT = 0;
    P.driven = this.guardDrive;
    P.poseQ = P.quat.clone();
    P.punchT = -1; P.charge = 0;
    F.hr.hold(R.GUARD, { rate: 20, blend: 0.09 });
    F.hr.walk(GAITS.guard);
    F.fx.play('swing', { gain: 0.35, pos: F.heroC, rate: 1.3 });
  }

  guardOff() {
    const F = this.F, P = F.player;
    this.guarding = false;
    if (P.driven === this.guardDrive) {
      P.driven = null;
      P.facing.set(0, 0, 1).applyQuaternion(P.poseQ || P.quat).setY(0).normalize();
      P.quat.copy(P.poseQ || P.quat);
      P.poseQ = null;
    }
    if (!F.duo.on) F.hr.release(0.14);
  }

  // Стоит за руками лицом к нему, отступает мелким шагом
  guardTick(dt, input, cam) {
    const F = this.F, P = F.player, G = F.gronn, city = F.world.city;
    _v.set(cam.x, 0, cam.z).normalize();
    _r.crossVectors(_v, UP);
    _p.set(0, 0, 0).addScaledVector(_v, Math.min(0, input.moveZ)).addScaledVector(_r, input.moveX);
    if (_p.lengthSq() > 1) _p.normalize();
    P.groundY = city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
    const high = P.pos.y - P.groundY > 0.6, k = 1 - Math.exp(-9 * dt);
    P.vel.x += (_p.x * 4.6 - P.vel.x) * k;
    P.vel.z += (_p.z * 4.6 - P.vel.z) * k;
    // В воздухе висит, у земли — опускается на ноги
    P.vel.y += ((high && P.pos.y - P.groundY < 6 ? -9 : 0) - P.vel.y) * k;
    _p.copy(P.pos).addScaledVector(P.vel, dt);
    if (!city.segAt(_r.copy(_p).setY(_p.y + 1), 0.4)) P.pos.copy(_p); else P.vel.set(0, 0, 0);
    if (P.pos.y <= P.groundY + 0.05) { P.pos.y = P.groundY; P.vel.y = 0; }
    P.grounded = P.pos.y <= P.groundY + 0.6;
    P.falling = false;
    _v.subVectors(G.c, F.heroC).setY(0);
    if (_v.lengthSq() > 0.1 && P.poseQ) P.poseQ.slerp(_q.setFromEuler(_e.set(0, Math.atan2(_v.x, _v.z), 0)), 1 - Math.exp(-14 * dt));
  }

  // Его атака дошла до поднятых рук. { m, name } — чем кончится; null — руки не подняты
  block(name, behind) {
    const F = this.F, P = F.player;
    // Shift зажат, а тело ещё занято прошлым ударом — руки всё равно поднимет
    const up = this.guarding || (this.held && this.broken <= 0 && this.st > 0.08 && P.knockT <= 0 && !this.maul.on && !this.rush && !this.fall);
    // ЛКМ, пока он бежал: ноги в землю — и ответный удар. Блок для этого не нужен
    if (name === 'bull' && !behind && (this.braceT > 0 || this.holdT > 0) && !this.maul.on) { this.braceT = 0; this.spend(COST.brace); return { m: R.brace, name: 'brace' }; }
    if (!up || behind) return null;
    const B = BLOCK[name], one = F.gronn.phase === 1;
    if (!B) return null;
    const sharp = this.guarding && this.guardT < PERFECT;
    if (sharp && !TWOHAND.includes(name)) { this.st = Math.min(1, this.st + 0.12); return { m: R.parry, name: 'parry' }; }
    if (sharp && name === 'bull') { this.st = Math.min(1, this.st + 0.12); return { m: R.brace, name: 'brace' }; }
    if (this.st < B[1]) { this.st = 0; this.restT = 0.9; this.broken = 1.6; return { m: R.guardBreak, name: 'guardBreak' }; }
    if (!sharp) this.spend(B[1]);
    let m = B[0];
    if (one && m === 'guardTwo') m = 'guardFist';
    return { m: R[m], name: m };
  }

  // Осколки, посадка, волна: сквозь блок проходит малая часть. false — руки не выдержали
  soak(amount) {
    if (!this.guarding) return false;
    this.spend(0.04 + amount * 0.008);
    const F = this.F;
    F.dmgHero(amount * 0.18);
    F.hr.jolt(-0.5, (Math.random() - 0.5) * 0.5);
    F.fx.play('clash', { gain: 0.5, pos: F.heroC, rate: 0.7 });
    return this.st > 0;
  }

  // ---------------------------------------------------------------- ярость: ЛКМ с буквой
  letter(input) {
    if (input.boostK != null) return null;
    if (input.gear === 2) return ['mount'];
    if (input.moveY > 0) return ['launcher'];
    if (input.moveY < 0) return ['spike'];
    if (input.moveZ < 0) return ['skullers'];
    if (input.moveX < 0) return ['haymaker', 'storm'];
    if (input.moveX > 0) return ['spinfist', 'storm'];
    return null;
  }

  // Нажатие с буквой не теряется: нельзя прямо сейчас — помнит долю секунды и бьёт, как только можно.
  // ЛКМ на миг раньше буквы — тоже удар с буквой, а не обычный
  wants(input) {
    const L = this.letter(input);
    if (input.punch) {
      if (L) { this.want = { L, mx: input.moveX, t: WANT }; this.lateT = 0; } else { this.want = null; this.lateT = LATE; }
    } else if (L && this.lateT > 0) { this.want = { L, mx: input.moveX, t: WANT }; this.lateT = 0; }
    if (!this.want) return false;
    const r = this.rage(this.want);
    if (r === 'wait') { input.punch = false; return false; }
    this.want = null;
    if (r === 'go') { input.punch = false; return true; }
    return false;
  }

  // Нажал, пока идёт прошлый удар: ударит сразу после него
  later(input) {
    const D = this.F.duo, L = input.punch && this.F.duoName === 'hero' && this.letter(input);
    if (L && D.m && D.m.len - D.t < 0.8) this.want = { L, mx: input.moveX, t: 1.1 };
  }

  // 'go' — бьёт; 'wait' — ещё нельзя, но вот-вот; 'no' — не достать: пусть будет обычный удар
  rage({ L, mx }) {
    const F = this.F, P = F.player, G = F.gronn;
    if (P.held || F.finalReady || G.pendingPhase || !F.isTarget(G) || G.dist > FAR || this.st < LAST) return 'no';
    if (P.driven && P.driven !== F.chain.driven) return 'wait';
    // Отбросило — собирается в воздухе и идёт на него
    if (P.knockT > 0) { if (F.time - F.lastHurt < 0.45) return 'wait'; P.knockT = 0; }
    if (!CAN.includes(G.state)) return 'wait';
    // Летит — догоняет один раз за полёт; дальше — когда приземлится
    const air = FLYING.includes(G.state);
    if (air && (G.chased || G.lie)) return 'wait';
    // Его кулак уже идёт: теперь только рывок или блок. Иногда его не остановить и на замахе
    if ((G.state === 'attack' && (G.left < 0.16 ? G.dist < 14 : G.steel && G.dist < 34)) || (G.state === 'hammer' && G.step === 'dive')) return 'wait';
    // Лежачего добивает один раз: дальше Гронн уже встаёт, и следующий удар придёт стоящему
    if (G.lie && G.lieHit) { G.downT = Math.min(G.downT, 0.5); return 'wait'; }
    if (G.lie) G.lieHit = true;
    let name = L[this.turn++ % L.length];
    // Лежит — садится сверху; второй раз подряд — двумя кулаками с прыжка
    if (G.lie) name = this.mountCd > 0 ? 'heel' : 'mount';
    else if (name === 'mount' && this.mountCd > 0) name = 'storm';
    const low = G.pos.y - G.groundY < 4 && P.pos.y - P.groundY < 14;
    if (!low && name === 'mount') name = 'storm';
    if (name === 'mount') this.mountCd = 11;
    if (!low && name === 'spike') name = 'spikeAir';
    if (air) G.chased = true;
    this.same = name === this.last ? this.same + 1 : 0;
    this.last = name;
    this.spend(COST[name] ?? 0.3);
    G.anger = Math.min(1, (G.anger || 0) + 0.35);
    if (G.dist > 34) this.startRush(name, mx); else this.blow(name, mx);
    return 'go';
  }

  blow(name, mx = 0) {
    const F = this.F, G = F.gronn;
    // Проходит почти всегда. Одно и то же подряд он запоминает: поймает кулак или ударит навстречу
    const sure = G.open || F.counterT > 0 || G.lie || ['stun', 'stuck', 'recover', 'skid', 'down', ...FLYING].includes(G.state);
    let odds = !sure && this.same > 0 ? Math.min(0.6, [0, 0.05, 0.1, 0.15][G.phase] + 0.15 * this.same) : 0;
    // Третий удар подряд без ответа он не ждёт: перехватывает или бьёт навстречу
    if (++this.run > 2 && !G.lie && !['stun', 'stuck', ...FLYING].includes(G.state)) odds = Math.max(odds, 0.32 + 0.2 * (this.run - 2));
    if (Math.random() < odds) {
      this.same = this.run = 0;
      if (G.cd.catch <= 0 && Math.random() < 0.5) G.startCatch();
      else { G.cd.rest = 0; G.startAttack(G.reply(), 0.62); }
      F.kit.stagger(RUSH, 0.16);
      return;
    }
    if (G.lie) { if (name === 'heel') F.answer(R.heel, { fwd: G.facing }); else F.answer(R.mount, { fwd: G.facing, t: 0.7 }); return; }
    if (name === 'heel') name = 'spike';
    if (name === 'mount' && G.pos.y - G.groundY > 4) name = 'storm';
    // Куда летит он — туда и нажато: A — влево от героя, D — вправо
    const side = name === 'storm' ? (mx > 0 ? -1 : 1) : name === 'haymaker' || name === 'spinfist' ? 1 : 0;
    F.answer(R[name], { side, from: true });
  }

  // Издалека — разбег: летит на него с кулаком за спиной
  startRush(name, mx) {
    const F = this.F, P = F.player;
    if (F.chain.kin) F.chain.end();
    this.rush = { name, mx, t: 0 };
    P.driven = this.rushDrive;
    P.poseQ = P.quat.clone();
    F.hr.hold(RUSH, { rate: 14, blend: 0.1 });
    F.fx.play('rush', { gain: 0.9, pos: F.heroC });
    F.fx.wind(F.heroC, _v.subVectors(F.gronn.c, F.heroC).normalize(), 12, 0.4);
    if (P.grounded) F.world.effects.crater(P.pos.clone(), 3.4);
  }

  rushTick(dt) {
    const F = this.F, P = F.player, G = F.gronn, A = this.rush, rdt = F.realDt;
    if (!A) { P.driven = null; P.poseQ = null; return; }
    A.t += rdt;
    _v.subVectors(G.c, F.heroC);
    const d = _v.length();
    _v.normalize();
    P.vel.copy(_v).multiplyScalar(Math.min(420, 90 + A.t * 1100));
    P.pos.addScaledVector(P.vel, dt);
    P.groundY = F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
    if (P.pos.y < P.groundY) P.pos.y = P.groundY;
    P.grounded = false; P.falling = false;
    P.poseQ.slerp(_q.setFromEuler(_e.set(0, Math.atan2(_v.x, _v.z), 0)), 1 - Math.exp(-16 * rdt));
    if (d < 15 + P.vel.length() * dt) {
      this.rush = null;
      P.driven = null; P.poseQ = null;
      if (F.isTarget(G) && CAN.includes(G.state) && !(G.state === 'attack' && G.left < 0.06)) this.blow(A.name, A.mx);
      else F.hr.release(0.15);
      return;
    }
    if (A.t > 1.7 || !F.isTarget(G)) { this.rush = null; P.driven = null; P.poseQ = null; F.hr.release(0.2); }
  }

  // После удара изо всех сил его самого проносит: миг стоит, как упал
  stagger(pose, t = 0.2) {
    const F = this.F, P = F.player;
    if (F.heroDown || P.driven) return;
    this.fall = { t };
    P.driven = this.fallDrive;
    P.poseQ = P.quat.clone();
    F.hr.hold(pose, { rate: 14, blend: 0.05 });
  }

  fallTick(dt) {
    const F = this.F, P = F.player, A = this.fall;
    P.groundY = F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
    P.vel.multiplyScalar(Math.exp(-8 * dt));
    if (P.pos.y > P.groundY && P.pos.y - P.groundY < 5) P.pos.y = Math.max(P.groundY, P.pos.y - 9 * dt);
    P.grounded = P.pos.y < P.groundY + 0.6;
    if (!A || (A.t -= F.realDt) <= 0) {
      this.fall = null;
      P.driven = null;
      P.poseQ = null;
      if (!F.duo.on) F.hr.release(0.3);
    }
  }

  // ---------------------------------------------------------------- «Упёрся» и «Поймал руку»: каждый удар — своё нажатие
  // Поймал — ЛКМ бьёт сразу, не нажал — первый удар выйдет сам, когда додержит. Второй — только по ЛКМ: нажал заранее —
  // идёт следом, не нажал за окно — оба расходятся. Ещё одна ЛКМ в замахе срывает кулак сразу
  combo(input) {
    const D = this.F.duo, C = D.m.combo, X = D.data, t = D.t, press = input.punch;
    if (t >= C.H) { D.speed = 1; return false; }
    input.punch = false;
    if (X.two) {
      if (press) X.dbl = true;
      D.speed = X.dbl && t > C.H - 0.44 && t < C.H - 0.1 ? 3.6 : 1;
      return true;
    }
    if (t < C.hit - 0.12) {
      if (press) X.now = true;
      const [t0, t1, how] = C.skip, go = X.now && t >= t0 && t < t1;
      if (how === 'cut') { if (go) D.jump(t1, 0.1); } else D.speed = go ? 3 : X.now ? 1.5 : 1;
      return true;
    }
    if (press) X.next = true;
    // Уже нажато — отдачу первого не тянет
    D.speed = X.next && t > C.hit + 0.02 ? 1.7 : 1;
    if (X.next && t >= C.a) { X.two = true; D.speed = 1; D.jump(C.go, 0.14); } else if (t >= C.b) { X.miss = true; D.finish(); }
    return true;
  }

  // Ждёт второго нажатия: рывок и полёт уводят сразу
  get waiting() { const D = this.F.duo, C = D.m?.combo; return !!C && !D.data.two && D.t >= C.a; }

  // ---------------------------------------------------------------- ответы из-под него
  // Он сидит сверху и бьёт: ЛКМ — ладонь ловит кулак, при любом здоровье. Нажать или держать можно с первой
  // секунды: герой ждёт ближайший кулак и встречает его. Несёт на плече: ЛКМ — ноги в землю
  answer(input) {
    const F = this.F, D = F.duo, m = D.m, t = D.t, press = input.punch || this.holdT > 0;
    if (m?.combo) return this.combo(input);
    if (F.duoName !== 'anvil') this.palm = false;
    if (F.heroDown) return false;
    if (F.duoName === 'anvil') {
      if (press) this.palm = true;
      if (!this.palm) return false;
      input.punch = false;
      // Ближайший кулак: правый ловит правой рукой, левый — тем же приёмом в зеркале. Последний, двойной, — тоже
      const H = m.hit.find((h) => h[0] - t > 0.1 && h[1].dmg), left = H && H[1].by === 'g.armL';
      if (!H || H[0] - t > 0.24) return true;
      this.palm = false;
      F.duo.start(R.catchfist, { o: D.o.clone(), f: D.f.clone(), side: left ? -D.side : D.side, blend: 0.1 });
      F.duoName = 'hero';
      return true;
    }
    if (F.duoName === 'bull' && press && t > 0.05 && t < 1.75) {
      this.spend(COST.brace);
      F.duo.start(R.brace, { o: D.o.clone(), f: D.f.clone(), side: D.side, blend: 0.12, data: { ...D.data } });
      F.duoName = 'hero';
      return true;
    }
    void m;
    return false;
  }

  // ---------------------------------------------------------------- мелочи партитур
  line(key) { return pick(LINES[key]); }

  // Ноги пашут асфальт
  skidMarks(d) {
    const F = this.F, P = F.player, W = F.world;
    if (d.o.y - F.ground(d.o.x, d.o.z) > 1) return;
    const D = d.data;
    if (D.sk) D.skd = (D.skd || 0) + D.sk.distanceTo(P.pos);
    (D.sk || (D.sk = new THREE.Vector3())).copy(P.pos);
    if ((D.skd || 0) < 0.8) return;
    D.skd = 0;
    _p.copy(P.pos).setY(P.pos.y + 0.12);
    W.effects.crater(_p.clone(), 1.5);
    W.dust.burst(_p, 3, { size: [0.5, 1.8], speed: 4, life: [0.4, 1.2], flat: true });
    F.gore.chunks(_p.clone(), null, 2, 5, 0.35);
  }

  // Стёкла вокруг — разом
  windows(p, r) {
    const city = this.F.world.city, out = [];
    city.sphereQuery(p, r, out);
    out.sort((a, b) => city.closestPoint(a, p, _p).distanceToSquared(p) - city.closestPoint(b, p, _r).distanceToSquared(p));
    let n = 0;
    for (const s of out) {
      if (!s.alive || n >= 8) continue;
      city.closestPoint(s, p, _p);
      city.shatterWindows(s, p, _v.subVectors(_p, p).normalize().clone());
      n++;
    }
  }
}

void clamp; void M; void Q;
