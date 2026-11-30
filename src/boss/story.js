import * as THREE from 'three';
import { XARG_HP } from './xarg.js';
import { blowQuat, reelHit } from '../player/model.js';
import { groundHeight, inRiver } from '../world/layout.js';
import { SPACE } from '../config.js';
import { clamp, lerp, smoothstep } from '../utils.js';
import { spaceK } from './kin.js';
import { EntryFire } from './entryfire.js';
import { Streak } from './streak.js';

// Что происходит в бою помимо ударов. Всё это его часть, а не задания: никаких шкал и кнопок на экране,
// герой делает то же, что и всегда (бьёт, уворачивается, стреляет), а итог виден в кадре.
//  · корабль начинает бить по городу — пока он цел, это не прекратится;
//  · генерал срезает лучом небоскрёб и роняет его на героя;
//  · сходятся два луча: кто кого передавит;
//  · падение с орбиты вдвоём, сквозь огонь, в центр города;
//  · последний размен: он идёт сквозь удары;
//  · конец: тишина, пепел, радио.

const UP = new THREE.Vector3(0, 1, 0);
const AXIS = new THREE.Vector3(1, 0, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const FALL_HALF = 0.34;   // м: от середины пары до каждого — грудь в грудь
const FALL_SHOTS = [0, 0.15, 0.33, 0.5, 0.66, 0.85];   // доли падения: где режется кадр

export class Story {
  constructor(inv) {
    this.inv = inv;
    this.plasma = new EntryFire(inv.scene);
    // След падения: в дальних планах — огненная черта через всё небо
    this.fallTrail = new Streak(inv.scene, { color: [1.9, 0.6, 0.14], core: [3.4, 2.2, 1.0], n: 160, life: 1.6, width: 2.6, minW: 0.5 });
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55 };
    this.mid = new THREE.Vector3();
    this.prevMid = new THREE.Vector3();
    this.fallDir = new THREE.Vector3(0, -1, 0);
    this.camOff = new THREE.Vector3();
    this.list = [];
    this.fallDrive = (dt, input) => this.fallStep(dt, input);
    this.still = () => { const P = this.inv.player; P.vel.set(0, 0, 0); };
    this.$radio = document.getElementById('inv-radio');
    this.reset();
  }

  reset() {
    if (this.fall) this.letGo();
    this.fall = null;
    this.aft = null;
    this.fallDone = false;
    this.lock = null;
    this.pierce = null;
    this.cut = null;
    this.brawlOn = false;
    this.brawlDone = false;
    this.spaceT = 0;
    this.bombOn = false;
    this.bombT = 3;
    this.cutCd = 8;
    this.lockCd = 0;
    this.cutLook = 0;
    this.cutHit = false;
    this.radioT = 0;
    this.radioQ = [];
    this.saidDuel = false;
    this.saidShip = false;
    this.duelTime = 0;
    this.plasma.hide();
    this.fallTrail.clear();
    this.$radio.classList.add('hidden');
  }

  stop() {
    const I = this.inv, P = I.player;
    if (P.driven === this.fallDrive || P.driven === this.still) P.driven = null;
    I.player.laserAim = null;
    I.player.beamHold = null;
    this.reset();
  }

  get busy() { return !!(this.fall || this.aft || this.lock || this.pierce || this.cut); }

  // Перехват связи: маленькая строка сбоку, город живёт своей жизнью
  radio(text, t = 5.5) {
    if (this.radioT > 0) { this.radioQ.push([text, t]); return; }
    this.$radio.textContent = text;
    this.$radio.classList.remove('hidden');
    this.radioT = t;
  }

  // ---------------------------------------------------------------- кадр
  update(dt, realDt, input) {
    const I = this.inv, X = I.xarg, P = I.player;
    if (this.radioT > 0) {
      this.radioT -= realDt;
      if (this.radioT <= 0) {
        this.$radio.classList.add('hidden');
        const next = this.radioQ.shift();
        if (next) this.radio(next[0], next[1]);
      }
    }
    if (I.endT !== null && I.endWin) { this.brawlOn = false; this.brawlDone = true; return; }
    if (!X || I.stage !== 'duel' || !X.alive) return;
    if (I.heroDown) {
      if (this.fall || this.aft || this.lock || this.pierce) this.cancel();
      return;
    }
    if (!this.saidDuel) {
      this.saidDuel = true;
      this.radio('ШТАБ: Цель вошла в центр. Всем подразделениям отойти.');
    }
    this.duelTime += realDt;
    this.lockCd -= realDt;
    this.cutCd -= realDt;
    if (this.aft) { this.aftermath(realDt); return; }
    if (this.fall) { this.fallFrame(realDt); return; }
    if (this.lock) { this.lockFrame(realDt, input); return; }
    if (this.pierce) { this.pierceFrame(realDt); return; }
    this.tryBombard(realDt);
    if (this.cut) this.cutFrame(realDt);
    else this.tryCut();
    this.watchFalling();
    if (I.chain.kin) return;
    this.tryLock();
    this.tryFall(realDt);
    this.tryBrawl();
    if (this.brawlOn && I.slowT <= 0 && !I.chain.kin) I.timeScale = 0.75;
  }

  cancel() {
    const I = this.inv, P = I.player, X = I.xarg;
    if (P.driven === this.fallDrive || P.driven === this.still) P.driven = null;
    P.poseQ = null;
    X.poseQ = null;
    P.laserAim = null;
    P.beamHold = null;
    P.laser.glowK = 1;
    P.lockDir = null;
    if (this.pierce) { X.model.setRage(X.rage || 0); X.anim.pierced = 0; X.guardK = 0; }
    if (this.fall) this.letGo();
    this.fall = null;
    this.aft = null;
    this.lock = null;
    this.pierce = null;
    this.plasma.hide();
    this.fallTrail.clear();
    I.fx.setLoop('entry', 0, 0.1);
    I.fx.setLoop('beamLock', 0, 0.1);
    if (I.camRig.shot === this.shot) I.camRig.shot = null;
    I.setCine(false);
  }

  // ---------------------------------------------------------------- корабль бьёт по городу
  tryBombard(realDt) {
    const I = this.inv, S = I.ship, X = I.xarg, P = I.player, W = I.world;
    if (!S.alive || S.state !== 'hover') {
      if (this.bombOn && !S.alive && !this.saidShip) {
        this.saidShip = true;
        this.radio('ШТАБ: Обстрел прекратился. Повторяю, обстрел прекратился.');
      }
      return;
    }
    if (!this.bombOn) {
      if (X.hp > XARG_HP * 0.9 && this.duelTime < 35) return;
      // Посреди комбо он не командует кораблём: скажет, когда сцена кончится
      if (I.combo.on) return;
      this.bombOn = true;
      this.bombT = 2.5;
      I.say('Ты бережёшь их? Корабль, огонь по городу.', 3.6);
      this.radio('ШТАБ: Корабль открыл огонь по жилым кварталам.');
    }
    if (P.pos.y > SPACE.atmosphere) return;
    this.bombT -= realDt;
    if (this.bombT > 0) return;
    this.bombT = 6 + Math.random() * 5;
    // Рядом с боем, но не по герою: высоко — бьёт по центру города
    const low = P.pos.y < 700;
    _c.set(low ? P.pos.x : 0, 60, low ? P.pos.z : 0);
    W.city.sphereQuery(_c, 700, this.list);
    let best = null;
    for (let i = 0; i < 24 && this.list.length; i++) {
      const s = this.list[Math.floor(Math.random() * this.list.length)];
      if (!s.alive || s.type === undefined) continue;
      const d = Math.hypot(s.x - _c.x, s.z - _c.z);
      if (d < 180) continue;
      best = s;
      break;
    }
    if (best) I.fx.bombard(new THREE.Vector3(best.x, best.y0 + best.h * Math.random(), best.z));
  }

  // ---------------------------------------------------------------- срез небоскрёба
  tryCut() {
    const I = this.inv, X = I.xarg, P = I.player, W = I.world;
    if (this.cutCd > 0 || !['neutral', 'recover', 'regain'].includes(X.state) || X.hp > XARG_HP * 0.78 || X.pos.y > 500 || P.pos.y > 500 || I.chain.kin || this.brawlOn) return;
    W.city.sphereQuery(I.heroC, 170, this.list);
    let pick = null;
    for (const s of this.list) {
      if (!s.alive) continue;
      const b = W.city.buildings[s.b];
      if (b.kind !== 'building' || b.segs.length < 3) continue;
      const top = W.city.segs[b.segs[b.segs.length - 1]];
      if (!top.alive || top.y0 + top.h < 70) continue;
      if (Math.hypot(b.x - P.pos.x, b.z - P.pos.z) < 20) continue;
      const k = W.city.segs[b.segs[Math.round((b.segs.length - 1) * 0.45)]];
      if (!k.alive) continue;
      pick = k;
      break;
    }
    if (!pick) { this.cutCd = 4; return; }
    this.cutCd = 50;
    X.go('cut');
    X.lasering = true;
    X.vel.multiplyScalar(0.2);
    X.laserAim.subVectors(_a.set(pick.x, pick.y0 + pick.h * 0.5, pick.z), X.c).normalize();
    _s.crossVectors(X.laserAim, UP).normalize();
    this.cut = {
      seg: pick,
      center: new THREE.Vector3(pick.x, pick.y0 + pick.h * 0.5, pick.z),
      side: _s.clone(),
      w: Math.max(pick.w, pick.d) * 0.6,
      t: 0,
    };
    I.fx.cineFor(3);
  }

  cutFrame(realDt) {
    const I = this.inv, X = I.xarg, W = I.world, C = this.cut;
    if (X.state !== 'cut') { X.lasering = false; this.cut = null; return; }
    if (X.laser.lit) C.t += realDt;
    // Луч проходит здание поперёк
    const k = smoothstep(0, 1.1, C.t);
    _a.copy(C.center).addScaledVector(C.side, lerp(C.w, -C.w, k));
    X.laserAim.subVectors(_a, X.c).normalize();
    if (C.t < 1.1) return;
    X.lasering = false;
    X.go('recover');
    X.recoverT = 0.6;
    _d.subVectors(I.heroC, C.center).setY(0).normalize();
    const n = W.city.falling.length;
    W.city.destroySeg(C.seg, C.center.clone(), _d.clone(), 140);
    const f = W.city.falling[n];
    if (f) {
      this.falling = f;
      this.fallingT = 0;
      this.cutHit = false;
      this.cutLook = 2.6;
      const top = this.chunkTop(f, _b);
      I.fx.play('towerFall', { pos: top });
      I.slowFor(0.55, 1.6);
      I.fx.crashZoom(6, 0.6);
    }
    I.say('Вот что бывает с домами, за которыми ты прячешься.', 3.6);
    this.cut = null;
  }

  chunkTop(f, out) {
    return out.set(f.b.x, f.base.y0 + f.height, f.b.z).applyMatrix4(f.mesh.matrix);
  }

  // Падающая часть башни накрывает героя, если он остался под ней
  watchFalling() {
    const I = this.inv, f = this.falling;
    if (!f) return;
    this.fallingT += I.realDt;
    if (this.cutLook > 0) this.cutLook -= I.realDt;
    if (this.fallingT > 7 || !I.world.city.falling.includes(f)) { this.falling = null; return; }
    if (this.cutHit) return;
    const top = this.chunkTop(f, _a), base = _b.set(f.b.x, f.base.y0, f.b.z).applyMatrix4(f.mesh.matrix);
    _c.subVectors(top, base);
    const t = clamp(_d.subVectors(I.heroC, base).dot(_c) / _c.lengthSq(), 0, 1);
    _d.copy(base).addScaledVector(_c, t);
    if (_d.distanceTo(I.heroC) < 16 && I.player.dashT <= 0) {
      this.cutHit = true;
      const dir = _c.copy(I.heroC).sub(top).setY(-0.6).normalize().clone();
      I.hurtHero(24, dir.clone().multiplyScalar(240), false, 0);
      I.fx.crash(I.heroC.clone(), 0.9);
    }
  }

  // ---------------------------------------------------------------- скрещённые лучи
  // Простой Z против его луча — ничья, точка стоит посередине. Z+ЛКМ продавливает: дошёл до него — startPierce
  tryLock() {
    const I = this.inv, X = I.xarg, P = I.player;
    if (this.lockCd > 0 || X.state !== 'laser' || !X.laser.lit || !P.lasering || !P.laser.lit) return;
    const d = X.c.distanceTo(I.heroC);
    if (d < 12 || d > 600) return;
    I.camera.getWorldDirection(_a);
    _b.subVectors(X.c, I.heroC).normalize();
    if (_a.dot(_b) < 0.93 || X.laserAim.dot(_c.copy(_b).negate()) < 0.9) return;
    this.lockCd = 25;
    X.go('beamlock');
    X.lasering = true;
    this.lock = { s: 0.5, t: 0, pos: new THREE.Vector3().lerpVectors(I.heroC, X.c, 0.5), off: 0, fx: 0, burn: 0 };
    I.timeScale = 0.6;
    I.slowT = 0;
    I.fx.cineFor(8);
    I.fx.setLoop('beamLock', 0.9, 0.08);
    I.sayOnce('Дави. Если сможешь.', 2.6);
  }

  lockFrame(realDt, input) {
    const I = this.inv, X = I.xarg, P = I.player, W = I.world, L = this.lock;
    L.t += realDt;
    const d = X.c.distanceTo(I.heroC);
    const firing = P.lasering && P.laser.lit;
    // Просто держишь луч — силы равны, точка стоит посередине. Z+ЛКМ — твой луч продавливает его до самого генерала.
    // Отпустил — его луч идёт на тебя
    if (firing && input.laserBoost) L.s += realDt * 0.3;
    else if (firing) L.s += (0.5 - L.s) * (1 - Math.exp(-1.2 * realDt));
    else L.s -= realDt * 1.6;
    L.s = clamp(L.s, 0, 1);
    L.pos.lerpVectors(I.heroC, X.c, L.s);
    L.pos.y += 0.6;
    P.laserAim = (P.laserAim || new THREE.Vector3()).subVectors(L.pos, _a.copy(I.heroC).addScaledVector(UP, 0.65)).normalize();
    X.laserAim.subVectors(L.pos, _a.copy(X.c).addScaledVector(UP, 0.65)).normalize();
    X.vel.multiplyScalar(Math.exp(-3 * realDt));
    // Там, где лучи встретились, рвётся всё
    L.fx -= realDt;
    if (L.fx <= 0) {
      L.fx = 0.16;
      W.effects.shockwave(L.pos.clone(), { type: 'disc', dir: _b.subVectors(X.c, I.heroC).normalize().clone(), radius: 11, life: 0.4, opacity: 0.28, color: 0xffb080 });
      W.effects.flash(L.pos, 24);
      W.sparks.burst(L.pos, 18, { size: [0.3, 1.1], speed: 38, life: [0.2, 0.7], color: 0xffc080 });
    }
    L.burn -= realDt;
    if (L.burn <= 0) {
      L.burn = 0.25;
      if (L.pos.y < 700) {
        W.city.damageRadius(L.pos.clone(), 8, 200, 12);
        const gy = W.city.groundHeightAt(L.pos.x, L.pos.z, L.pos.y + 0.5);
        if (L.pos.y - gy < 14) {
          W.effects.crater(_a.set(L.pos.x, gy, L.pos.z).clone(), 8);
          W.dust.burst(_a, 8, { size: [4, 12], speed: 24, life: [1, 2.6], flat: true });
        }
      }
    }
    const dead = !firing && L.s <= 0.05 && P.dashT > 0;
    if (L.s >= 0.97) { this.endLock(1); return; }
    if (L.s <= 0.03) { this.endLock(-1); return; }
    if (dead || L.t > 10 || d > 900 || d < 7 || X.state !== 'beamlock') this.endLock(0);
  }

  // who: 1 — его луч отброшен и взрыв у него, -1 — луч накрыл героя, 0 — оба отлетают
  endLock(who) {
    const I = this.inv, X = I.xarg, P = I.player, L = this.lock;
    this.lock = null;
    P.laserAim = null;
    I.fx.setLoop('beamLock', 0, 0.08);
    I.timeScale = 1;
    I.slowFor(0.3, 0.5);
    X.lasering = false;
    const dir = _a.subVectors(X.c, I.heroC).normalize().clone();
    if (who > 0) {
      // Его луч продавлен: мини-сцена, луч героя прожигает его насквозь
      this.startPierce(dir);
    } else if (who < 0) {
      I.fx.clash(I.heroC.clone(), dir);
      I.hurtHero(40, dir.clone().negate().multiplyScalar(300), false, 0);
      X.go('recover');
      X.recoverT = 0.6;
    } else {
      I.fx.clash(L.pos.clone(), dir);
      P.vel.copy(dir).multiplyScalar(-160);
      P.knockT = 0.3;
      X.launch(dir, 190, 0.5);
      X.go('knock');
    }
  }

  // ---------------------------------------------------------------- луч продавлен
  // Мини-сцена ~5,2 с, четыре плана, камера ни разу не стоит в самом луче (иначе он заливает кадр):
  //  0–0.9    из-за плеча героя вдоль луча: у глаз рвётся кольцо, его луч гонит луч генерала назад;
  //  0.9–1.8  вплотную за щекой героя: глаз горит, луч уходит от него вдаль, к генералу;
  //  1.8–3.3  крупно генерал сбоку: луч ломает блок, его выгибает назад, броня раскаляется, ноги пашут асфальт;
  //  3.3–5.2  взрыв на груди, время возвращается рывком: из-за спины героя, сверху, видно, как его уносит
  //           кувырком сквозь дома. Дальше он летит с той же скоростью, без нового рывка
  startPierce(dir) {
    const I = this.inv, X = I.xarg, P = I.player;
    X.chainEnd();
    X.lasering = false;
    X.charge = 0;
    X.knock = 0;
    X.guardK = 0;
    X.boosting = false;
    X.go('scene');
    X.vel.set(0, 0, 0);
    X.poseQ = X.quat.clone();
    P.driven = this.still;
    P.beamHold = 'boost';
    P.laser.glowK = 1;
    // Луч уже горит до самой точки встречи (на случай, если сцену запустили без замка)
    if (!P.laser.lit) { P.laser.lit = true; P.laser.charge = 1; P.laser.power = Math.max(P.laser.power, 0.6); }
    P.laser.front = Math.max(P.laser.front, P.laser.range);
    P.charge = 0;
    P.dashT = 0;
    P.punchT = -1;
    P.slamming = false;
    P.knockT = 0;
    P.laserAim = dir.clone();
    P.lockDir = dir.clone();
    // Время почти встанет: корпус героя сразу лицом к нему, иначе в крупном плане будет затылок
    if (Math.hypot(dir.x, dir.z) > 0.05) {
      _b.set(dir.x, 0, dir.z).normalize();
      // Резкий разворот: ткань по инерции осталась бы на месте и легла ему на голову — плащ заново за спину
      if (_b.dot(P.facing) < 0.5 && P.model.cape) { P.model.cape.reset(); P.prevRootQ = null; this.capeFix = true; }
      P.facing.copy(_b);
    }
    this.pierce = { t: 0, dir: dir.clone(), side: this.pierceSide(dir), v: 2, vel: new THREE.Vector3(), flip: 0, dmg: 0, fx: 0, wreck: 0, smoke: 0, furrow: 0, cue: {} };
    I.timeScale = 0.3;
    I.slowT = 0;
    I.camRig.shot = this.shot;
    I.setCine(true);
    I.fx.setLoop('beamLock', 1, 0.05);
    // Рывок силы: у глаз героя рвётся кольцо, по лучу идёт волна, его луч гаснет
    const W = I.world, eye = _a.copy(I.heroC).addScaledVector(UP, 0.65).addScaledVector(dir, 1.2).clone();
    // Волны и диски здесь не годятся: в замедлении они висят у камеры на весь кадр
    W.effects.flash(eye, 14);
    W.sparks.burst(X.c, 60, { size: [0.3, 1.2], speed: 52, life: [0.15, 0.7], color: 0xffe2b0 });
    I.fx.play('clash', { pos: X.c });
    I.theme.duck(0.85);
    I.fx.play('sonicBoom', { gain: 0.7, rate: 0.7 });
    I.fx.play('bigBoom', { gain: 0.9, rate: 0.7 });
    I.world.audio?.laserBoostHit?.();
    I.theme.stinger();
    this.pierceFrame(0);
  }

  // С какой стороны снимать крупный план генерала: там, где камера не в доме
  pierceSide(dir) {
    const I = this.inv, city = I.world.city;
    _s.crossVectors(dir, UP);
    if (_s.lengthSq() < 0.01) _s.set(1, 0, 0);
    _s.normalize();
    const first = Math.random() < 0.5 ? -1 : 1;
    for (const sg of [first, -first]) {
      _b.copy(I.xarg.c).addScaledVector(_s, sg * 6).addScaledVector(dir, -3).addScaledVector(UP, 0.5);
      if (!city.isInside(_b)) return sg;
    }
    return first;
  }

  pierceFrame(realDt) {
    const I = this.inv, X = I.xarg, P = I.player, W = I.world, S = this.pierce, D = S.dir, t = (S.t += realDt);
    const once = (k) => (S.cue[k] ? false : (S.cue[k] = true));
    if (!X.poseQ) X.poseQ = X.quat.clone();
    if (t < 3.8 && !P.laserAim) P.laserAim = D.clone();
    // Пока корпус доворачивается к нему, плащ поворачивается вместе с телом
    if (this.capeFix) { if (t < 0.5) P.prevRootQ = null; else this.capeFix = false; }
    // Темп мира: вязко, почти стоп на крупных планах, потом рывком в настоящее
    I.timeScale = t < 0.9 ? 0.3 : t < 1.8 ? 0.12 : t < 3.3 ? 0.2 : lerp(0.2, 1, smoothstep(3.3, 3.6, t));
    _s.crossVectors(D, UP);
    if (_s.lengthSq() < 0.01) _s.set(1, 0, 0);
    _s.normalize().multiplyScalar(S.side);
    const fly = t > 3.3;
    const gy = W.city.groundHeightAt(X.pos.x, X.pos.z, X.pos.y + 1);
    if (!fly) {
      // Луч давит: держится, пока цел блок; блок сломан — его тащит назад всё быстрее
      const want = t < 1.95 ? 2 : t < 2.4 ? 6 : 13;
      S.v += (want - S.v) * (1 - Math.exp(-5 * realDt));
      S.vel.copy(D).multiplyScalar(S.v);
    } else {
      if (once('drive')) {
        // Взрыв на груди: время вернулось, его срывает с места и уносит дугой, чуть вверх
        S.vel.copy(D).multiplyScalar(260).addScaledVector(UP, 38 * (1 - spaceK(X.pos.y)));
        const c = X.c.clone();
        W.fire.explosion(c, 2.6);
        W.effects.shockwave(c.clone(), { type: 'sphere', radius: 22, life: 0.55, opacity: 0.7, color: 0xffa060 });
        W.effects.shockwave(c.clone(), { type: 'disc', dir: D.clone(), radius: 34, life: 0.7, opacity: 0.8, color: 0xff7050 });
        W.effects.shockwave(c.clone(), { type: 'ring', radius: 70, life: 1.1, opacity: 0.6, color: 0xffc8a0 });
        W.effects.flash(c, 70);
        I.fx.chainRelease(c.clone(), D.clone(), 6, true, X);
        I.fx.airRing(c.clone(), D.clone(), 46, 0.55, 0.42, 0xffc8a0);
        I.fx.play('smash', { gain: 1.1, rate: 0.85 });
        I.fx.play('bigBoom', { gain: 1.1, rate: 0.75 });
        I.fx.play('sonicBoom', { gain: 0.9, rate: 0.8 });
        W.audio?.boom(0.9, c.clone());
        W.audio?.duckMusic(0.5, 0.25);
        I.fx.crashZoom(9, 0.3);
        W.sparks.burst(c, 120, { size: [0.3, 1.6], speed: 90, life: [0.3, 1.3], color: 0xff7a3a, dir: D.clone() });
        reelHit(X.reel, 1.4, 0);
      }
      // Падает по дуге (в космосе — нет), воздух тормозит понемногу
      S.vel.y -= 46 * (1 - spaceK(X.pos.y)) * realDt;
      S.vel.multiplyScalar(Math.exp(-0.3 * realDt));
    }
    X.pos.addScaledVector(S.vel, realDt);
    if (X.pos.y < gy) {
      X.pos.y = gy;
      if (S.vel.y < 0) S.vel.y = 0;
      if (fly) {
        // Удар о землю и борозда: тело вспахивает улицу, пока не потеряет скорость
        const hs = Math.hypot(S.vel.x, S.vel.z);
        if (once('land')) X.crashFX(X.pos.clone(), clamp(hs / 300, 0.35, 0.8));
        S.vel.multiplyScalar(Math.exp(-2.4 * realDt));
        S.furrow += hs * realDt;
        if (S.furrow > 6 && hs > 30) { S.furrow = 0; I.fx.furrow(X.pos, hs); }
      }
    }
    X.vel.copy(S.vel);
    X.grounded = false;

    // ---- тело
    const A = X.anim;
    // Закрывается руками, как только луч дошёл; блок ломается на его крупном плане, и луч выгибает его назад
    X.guardK = A.guard = t < 0.25 ? 0 : t < 1.95 ? smoothstep(0.25, 0.5, t) : 1 - smoothstep(1.95, 2.1, t);
    A.pierced = fly ? 1 - smoothstep(3.3, 3.6, t) : smoothstep(1.95, 2.3, t);
    // Отпустило: тело складывает хлыстом, руки и ноги отстают
    X.knock = fly ? 1 : 0;
    A.knock = fly ? smoothstep(3.3, 3.55, t) : 0;
    _a.copy(D).negate();
    if (!fly) {
      // Выгнут назад, грудью в луч; дрожит под давлением
      const lean = t < 1.95 ? -0.1 : lerp(-0.25, -0.6, smoothstep(1.95, 3.1, t));
      const tremble = (t < 1.95 ? 0.4 : 1) * smoothstep(0.3, 0.8, t) * 0.04 * Math.sin(t * 47);
      X.poseQ.slerp(blowQuat(_q, _a, lean + tremble, tremble * 0.6), 1 - Math.exp(-9 * realDt));
    } else {
      // Один тяжёлый кувырок назад: быстро в начале и всё медленнее, с креном вбок
      const u = clamp((t - 3.3) / 1.9, 0, 1), e = 1 - (1 - u) ** 3;
      S.flip = e * Math.PI * 2.15;
      blowQuat(X.poseQ, _a, -0.6 - S.flip, S.side * 0.35 * e);
    }
    if (!fly || t < 3.8) {
      // С упреждением: на рывке его уносит на метры за кадр, а луч считается раньше, чем он сдвинется
      P.laserAim.subVectors(_c.copy(X.c).addScaledVector(S.vel, 0.035), _b.copy(I.heroC).addScaledVector(UP, 0.65)).normalize();
      P.lockDir = (P.lockDir || new THREE.Vector3()).copy(P.laserAim);
      X.model.setRage(Math.max(X.rage || 0, smoothstep(2.0, 3.0, t)));
    } else {
      if (once('cut')) {
        P.beamHold = null;
        P.laserAim = null;
        I.fx.setLoop('beamLock', 0, 0.25);
        I.fx.play('brake', { gain: 0.6 });
      }
      X.model.setRage(lerp(1, X.rage || 0, smoothstep(4.3, 5.2, t)));
    }
    // Свечение в точке попадания: на его крупном плане оно закрыло бы его целиком
    P.laser.glowK = t >= 3.3 ? 1 : t >= 1.8 ? 0.06 : 0.45;

    // Урон идёт порциями, всего 150 — пока луч у него на груди
    const dmg = 150 * smoothstep(1.95, 3.3, t);
    if (dmg - S.dmg > 6) {
      X.damage(dmg - S.dmg, X.c.clone(), D, 'laser');
      S.dmg = dmg;
      if (!X.alive) { this.endPierce(); return; }
    }
    // Блок сломан: руки разбросало, белые брызги, звон
    if (t > 1.95 && once('break')) {
      W.sparks.burst(X.c, 70, { size: [0.25, 1.1], speed: 46, life: [0.2, 0.8], color: 0xfff0d0, dir: _b.copy(UP).addScaledVector(_s, 0.6).clone() });
      I.fx.play('clash', { gain: 1, rate: 0.7 });
      I.fx.play('preHit', { gain: 0.8 });
      I.fx.crashZoom(5, 0.25);
      reelHit(X.reel, 1.3, 1);
    }
    // У героя в глазах на крупном плане вспыхивает сила
    if (t > 0.9 && once('surge')) {
      I.fx.play('swing', { gain: 0.8, rate: 0.6 });
      W.audio?.laserBoostHit?.();
    }
    // Броня горит: брызги расплавленного металла летят вверх и в стороны, не на камеру
    S.fx -= realDt;
    const burst = t < 3.8 && t > 0.3 && S.fx <= 0;
    if (burst) {
      S.fx = t < 1.95 ? 0.1 : 0.05;
      const k = smoothstep(1.95, 2.8, t);
      _b.copy(UP).addScaledVector(D, -0.35).addScaledVector(_s, -0.5);
      W.sparks.burst(_a.copy(X.c).addScaledVector(D, -0.4), Math.round(lerp(6, 18, k)), { size: [0.15, 0.7], speed: lerp(14, 30, k), life: [0.25, 0.8], color: 0xff6a30, dir: _b.clone() });
      W.sparks.burst(X.c, Math.round(lerp(2, 7, k)), { size: [0.2, 0.8], speed: 20, life: [0.3, 1.0], color: 0xffd090, dir: D.clone() });
      if (!fly && Math.random() < 0.3) reelHit(X.reel, 0.5, Math.floor(Math.random() * 3));
    }
    // Ноги у земли пашут асфальт, пока его продавливает
    if (!fly && t > 1.95 && X.pos.y - gy < 1.5 && burst) {
      W.dust.burst(X.pos, 1, { size: [0.5, 1.2], speed: 4, life: [0.5, 1.1], color: 0x8a8070, dir: D.clone() });
      S.furrow += S.v * 0.05;
      if (S.furrow > 3) { S.furrow = 0; I.fx.furrow(X.pos, 40); }
    }
    // Дым и раскалённые брызги за ним в полёте
    S.smoke -= realDt;
    if (fly && S.smoke <= 0) {
      S.smoke = 0.04;
      W.dust.burst(X.c, 2, { size: [2, 5], speed: 2, life: [1.2, 2.6], color: 0x2c2826, rise: 3 });
      W.sparks.burst(X.c, t < 4 ? 6 : 3, { size: [0.3, 1.0], speed: 8, life: [0.3, 0.9], color: 0xff7a40 });
    }
    // Сквозь дома на пути
    S.wreck -= realDt;
    if (fly && S.wreck <= 0 && X.pos.y < 700) {
      S.wreck = 0.08;
      W.city.damageRadius(X.c.clone(), 9, 500, 40);
    }

    // ---- камера
    const sh = this.shot, d = I.heroC.distanceTo(X.c);
    if (t < 0.9) {
      // Из-за плеча героя вдоль луча: он крупно с краю кадра, луч тянется к генералу и гонит его луч назад
      const k = smoothstep(0, 0.9, t);
      sh.pos.copy(I.heroC).addScaledVector(D, lerp(-4.6, -3.8, k)).addScaledVector(_s, 1.9).addScaledVector(UP, 0.75);
      sh.look.lerpVectors(I.heroC, X.c, 0.38).addScaledVector(UP, 0.4);
      sh.fov = lerp(44, 38, k) - Math.min(12, d * 0.04);
    } else if (t < 1.8) {
      // Герой в три четверти снизу: луч уходит из глаз мимо камеры
      const k = smoothstep(0.9, 1.8, t);
      P.laser.eyes(P, _a, _b);
      _a.lerp(_b, 0.5);
      // Вплотную за щекой: горящий глаз и луч, который уходит от него вдаль и сужается (поперёк кадра он лёг бы на всё)
      sh.pos.copy(_a).addScaledVector(D, lerp(-1.05, -0.8, k)).addScaledVector(_s, lerp(0.62, 0.5, k)).addScaledVector(UP, 0.1);
      sh.look.copy(_a).addScaledVector(D, 6).addScaledVector(_s, -0.55);
      sh.fov = lerp(42, 36, k);
    } else if (t < 3.3) {
      // Генерал сбоку, чуть со стороны героя: блок ломается, его выгибает и тащит назад
      const k = smoothstep(1.8, 3.3, t);
      sh.pos.copy(X.c).addScaledVector(D, lerp(-3.4, -2.6, k)).addScaledVector(_s, lerp(6.2, 4.8, k)).addScaledVector(UP, lerp(0.2, 0.7, k));
      sh.look.copy(X.c).addScaledVector(D, -0.6).addScaledVector(UP, -0.1);
      sh.fov = lerp(38, 32, k);
    } else {
      // За героем и выше, вдоль луча (путь чист — луч до него дошёл): взрыв, и его уносит вдаль
      const k = smoothstep(3.3, 5.2, t);
      sh.pos.copy(I.heroC).addScaledVector(D, lerp(-5, -7, k)).addScaledVector(_s, 2.6).addScaledVector(UP, lerp(1.6, 2.6, k));
      if (once('ots')) sh.look.copy(X.c);
      sh.look.lerp(X.c, 1 - Math.exp(-7 * realDt));
      sh.fov = lerp(40, 30, k);
    }
    sh.fov -= I.fx.zoom;
    const cy = W.city.groundHeightAt(sh.pos.x, sh.pos.z, sh.pos.y + 1) + 1;
    if (sh.pos.y < cy) sh.pos.y = cy;
    if (t >= 5.2) this.endPierce();
  }

  endPierce() {
    const I = this.inv, X = I.xarg, P = I.player, S = this.pierce, dir = S.dir.clone();
    this.pierce = null;
    P.beamHold = null;
    P.laser.glowK = 1;
    P.laserAim = null;
    P.lockDir = null;
    if (P.driven === this.still) P.driven = null;
    X.poseQ = null;
    X.anim.pierced = 0;
    X.guardK = 0;
    X.model.setRage(X.rage || 0);
    I.fx.setLoop('beamLock', 0, 0.1);
    I.timeScale = 1;
    if (I.camRig.shot === this.shot) I.camRig.shot = null;
    I.setCine(false);
    if (!X.alive) return;
    // Серию можно продолжить. Его не разгоняет заново: летит с той скоростью, что была, и кувыркается медленно
    X.go('knock');
    I.chain.open(X, dir, 'heavy', 1);
    X.vel.copy(S.vel);
    X.spinRate = S.side * 2;
  }

  // ---------------------------------------------------------------- падение с орбиты
  tryFall(realDt) {
    const I = this.inv, X = I.xarg, P = I.player;
    if (this.fallDone || !X.climbed || this.brawlOn) return;
    const high = SPACE.atmosphere * 0.8;
    if (X.pos.y < high || P.pos.y < high || X.c.distanceTo(I.heroC) > 1500) return;
    if (!['neutral', 'regain', 'combo', 'recover', 'stun'].includes(X.state)) return;
    this.spaceT += realDt;
    if (this.spaceT > 9 || X.hp < XARG_HP * 0.5) this.beginFall();
  }

  beginFall() {
    const I = this.inv, X = I.xarg, P = I.player;
    this.mid.lerpVectors(I.heroC, X.c, 0.5);
    // Падают на квартал, а не в реку: воронка и пыль должны быть видны
    const to = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      to.set((Math.random() - 0.5) * 240, 0, (Math.random() - 0.5) * 240);
      if (!inRiver(to.x, to.z - 40) && !inRiver(to.x, to.z) && !inRiver(to.x, to.z + 40)) break;
    }
    to.y = Math.max(0, groundHeight(to.x, to.z));
    const y0 = this.mid.y, drop = y0 - to.y, T = clamp(y0 / 3600, 8, 12);
    this.fall = {
      t: 0, T, u: 0, to, from: this.mid.clone(), y0, top: -0.4, topS: -0.4, ang: Math.random() * 6,
      B: Math.min(700 * T, drop * 0.7), A: 0, hitT: -1, xT: 1, xHit: -1, hot: 0, cam: 0, cut: -1,
    };
    this.fall.A = drop - this.fall.B;
    this.prevMid.copy(this.mid);
    X.chainEnd();
    X.lasering = false;
    X.charge = 0;
    X.knock = 0;
    X.guardK = 0;
    X.boosting = false;
    X.go('scene');
    P.driven = this.fallDrive;
    P.charge = 0;
    P.lasering = false;
    P.dashT = 0;
    P.slamming = false;
    P.knockT = 0;
    P.grounded = false;
    P.falling = false;
    P.punchT = -1;
    P.lockDir = null;
    P.poseQ = P.quat.clone();
    X.poseQ = X.quat.clone();
    I.camRig.shot = this.shot;
    I.setCine(true);
    I.fx.hit(this.mid.clone(), _a.subVectors(I.heroC, X.c).normalize().clone(), 1);
    I.fx.setLoop('entry', 0);
    I.say('Ты хотел быть их щитом? Тогда падай.', 3.6, true);
    this.radio('ОРБИТАЛЬНЫЙ МОНИТОРИНГ: два объекта сошли с орбиты. Расчётная точка падения — центр города.', 6.5);
  }

  // Вызывается из player.driven: тела и камера двигаются в одном кадре
  fallStep(dt, input) {
    const I = this.inv, X = I.xarg, P = I.player, F = this.fall;
    if (!F) { P.driven = null; return; }
    const rdt = I.realDt, left = (1 - F.u) * F.T;
    // Последние полсекунды время вязнет: земля идёт на камеру
    F.t += rdt * (left < 0.55 ? 0.35 : 1);
    I.timeScale = left < 0.55 ? 0.3 : 1;
    F.u = clamp(F.t / F.T, 0, 1);
    const u = F.u, v = 1 - u;
    this.prevMid.copy(this.mid);
    const h = smoothstep(0, 1, u);
    this.mid.set(lerp(F.from.x, F.to.x, h), F.to.y + 4 + F.A * Math.pow(v, 2.3) + F.B * v, lerp(F.from.z, F.to.z, h));
    _a.subVectors(this.mid, this.prevMid);
    const speed = _a.length() / Math.max(rdt, 1e-3);
    if (speed > 1) this.fallDir.lerp(_a.normalize(), 1 - Math.exp(-5 * rdt)).normalize();
    const D = this.fallDir;
    // Сцепились грудь в грудь и медленно вращаются вокруг оси падения. Кто сверху — давит рукой на горло,
    // нижнего несёт спиной к земле. Перевернуть можно только ударом
    F.ang += rdt * 0.45;
    F.topS += (F.top - F.topS) * (1 - Math.exp(-5 * rdt));
    _s.crossVectors(D, AXIS);
    if (_s.lengthSq() < 0.02) _s.set(0, 0, 1);
    _s.normalize().applyAxisAngle(D, F.ang);
    // Бок о бок они только на миг переворота: уже при небольшом перевесе один над другим
    const th = Math.acos(clamp(F.topS * 3, -1, 1));
    _d.copy(D).multiplyScalar(-Math.cos(th)).addScaledVector(_s, Math.sin(th)).normalize();
    _b.copy(this.mid).addScaledVector(_d, FALL_HALF);
    _c.copy(this.mid).addScaledVector(_d, -FALL_HALF);
    P.pos.copy(_b).addScaledVector(UP, -1);
    X.pos.copy(_c).addScaledVector(UP, -1);
    _a.copy(D).multiplyScalar(speed);
    P.vel.copy(_a);
    X.vel.copy(_a);
    _d.negate();
    P.lockDir = (P.lockDir || new THREE.Vector3()).copy(_d);
    _q2.setFromAxisAngle(D, F.ang);
    P.poseQ.copy(blowQuat(_q, _d, 0.05)).premultiply(_q2);
    X.poseQ.copy(blowQuat(_q, _d.negate(), 0.05)).premultiply(_q2);
    X.anim.lift = 0;
    const heroUp = F.topS > 0;
    P.sceneFire = true;
    P.gripping = heroUp;
    P.anim.choke = heroUp ? 0 : 1;
    X.anim.grip = heroUp ? 0 : 1;
    X.anim.choke = heroUp ? 1 : 0;

    // Те же удары, что и всегда: кто бьёт, тот и оказывается сверху
    if (input.punch && (P.punchT < 0 || P.punchT > 0.38)) {
      P.startPunch(0);
      P.punchHit = true;
      F.hitT = P.punchHitAt ?? 0.2;
    }
    if (F.hitT > 0) {
      F.hitT -= rdt;
      if (F.hitT <= 0) this.fallBlow(true);
    }
    F.xT -= rdt;
    if (F.xT <= 0) {
      F.xT = 0.8 + Math.random() * 0.5;
      X.startPunch(0);
      F.xHit = X.punchHitAt;
    }
    if (F.xHit > 0) {
      F.xHit -= rdt;
      if (F.xHit <= 0) this.fallBlow(false);
    }
    if (u >= 1) this.fallImpact();
  }

  fallBlow(hero) {
    const I = this.inv, X = I.xarg, P = I.player, F = this.fall;
    if (!F) return;
    const from = hero ? I.heroC : X.c, to = hero ? X.c : I.heroC;
    _a.subVectors(to, from).normalize();
    const dir = _a.clone(), at = _b.lerpVectors(from, to, 0.6).clone();
    if (hero) {
      F.top = clamp(F.top + 0.3, -1, 1);
      X.damage(14, at, dir, 'chain');
      reelHit(X.reel, 0.9);
    } else {
      F.top = clamp(F.top - 0.26, -1, 1);
      I.hurtHero(5, null, false, 0);
    }
    I.fx.brawlHit(at, dir, 0.8);
    P.hitstop = Math.min(P.hitstop, 0.08);
  }

  // То, что идёт с падением кадр за кадром: огонь, след, звук, камера
  fallFrame(realDt) {
    const I = this.inv, F = this.fall, D = this.fallDir, y = this.mid.y, P = I.player, X = I.xarg;
    // Первую секунду — тишина и изгиб Земли, потом воздух вспыхивает и горит до самого города
    const hot = smoothstep(46000, 30000, y) * smoothstep(250, 1400, y) * smoothstep(0.05, 0.2, F.u);
    F.hot += (hot - F.hot) * (1 - Math.exp(-3 * realDt));
    this.plasma.update(realDt, this.mid, D, F.hot, 1);
    I.fx.setLoop('entry', 0.3 + 0.7 * F.hot, 0.5);
    if (F.hot > 0.05) {
      if (!F.tp) F.tp = this.mid.clone();
      for (let i = 1; i <= 4; i++) this.fallTrail.add(_a.lerpVectors(F.tp, this.mid, i / 4), (1 - i / 4) * realDt);
      F.tp.copy(this.mid);
    }
    // Рамка кадров — по оси падения, не вращается вместе с телами
    const S = _s.crossVectors(D, AXIS);
    if (S.lengthSq() < 0.02) S.set(0, 0, 1);
    S.normalize();
    const Wv = _c.crossVectors(S, D).normalize();
    let st = 0;
    while (st < FALL_SHOTS.length - 1 && F.u >= FALL_SHOTS[st + 1]) st++;
    const k = (F.u - FALL_SHOTS[st]) / ((FALL_SHOTS[st + 1] ?? 1) - FALL_SHOTS[st]);
    if (F.cut !== st) {
      F.cut = st;
      if (st === 1) I.fx.play('flyby', { gain: 1.1, rate: 0.55 });
      if (st === 4) I.fx.play('sonicBoom', { gain: 0.8, rate: 0.6 });
    }
    const sh = this.shot, m = this.mid, heroUp = F.topS > 0;
    const upC = heroUp ? I.heroC : X.c, lowC = heroUp ? X.c : I.heroC;
    let fov = 50;
    if (st === 0) {
      // Вплотную сбоку: двое в захвате, за ними изгиб Земли
      const r = lerp(3.8, 3.0, k);
      sh.pos.copy(m).addScaledVector(S, r).addScaledVector(D, -1.1).addScaledVector(Wv, 0.7);
      sh.look.copy(m).addScaledVector(D, 0.5);
      fov = 40;
    } else if (st === 1) {
      // Снизу, издалека: на камеру идёт огненный шар, за ним черта через всё небо
      sh.pos.copy(m).addScaledVector(D, lerp(95, 55, k)).addScaledVector(S, 34).addScaledVector(Wv, 14);
      sh.look.copy(m).addScaledVector(D, -6);
      fov = 34;
    } else if (st === 2) {
      // Из-за плеча верхнего: под ним лицо нижнего в огне, далеко внизу облака и город
      sh.pos.copy(m).addScaledVector(D, -3.2).addScaledVector(S, 3.6).addScaledVector(Wv, 1.0);
      sh.look.copy(m).addScaledVector(D, 0.4);
      fov = 58;
    } else if (st === 3) {
      // Снизу сбоку: нижний спиной к земле, под ним раскалённый нос волны, над ними хвост огня
      sh.pos.copy(m).addScaledVector(D, 2.2).addScaledVector(S, -4.6).addScaledVector(Wv, 1.4);
      sh.look.copy(m).addScaledVector(D, -0.2);
      fov = 50;
    } else if (st === 4) {
      // Сбоку издалека: метеор с хвостом идёт к городу
      sh.pos.copy(m).addScaledVector(S, lerp(70, 50, k)).addScaledVector(D, -14).addScaledVector(Wv, 12);
      sh.look.copy(m).addScaledVector(D, 3);
      fov = 34;
    } else {
      // Сверху из-за спины: город летит в кадр
      sh.pos.copy(m).addScaledVector(D, -7).addScaledVector(S, 2.6);
      sh.look.copy(m).addScaledVector(D, 14);
      fov = 72;
    }
    sh.fov = fov - I.fx.zoom;
    const gy = Math.max(0, groundHeight(sh.pos.x, sh.pos.z)) + 2;
    if (sh.pos.y < gy) sh.pos.y = gy;
    this.fallTrail.update(realDt, sh.pos, Math.tan(THREE.MathUtils.degToRad(sh.fov) * 0.5));
  }

  // Захват в падении снят: руки свободны
  letGo() {
    const P = this.inv.player, X = this.inv.xarg;
    P.gripping = false;
    P.sceneFire = false;
    P.anim.choke = 0;
    if (X) { X.anim.grip = 0; X.anim.choke = 0; }
  }

  fallImpact() {
    const I = this.inv, X = I.xarg, P = I.player, F = this.fall, p = F.to.clone();
    this.fall = null;
    this.fallDone = true;
    this.plasma.hide();
    this.letGo();
    I.fx.setLoop('entry', 0, 0.05);
    I.fx.meteor(p, 1);
    I.slowFor(0.14, 1.5);
    const gx = F.to.x, gz = F.to.z;
    const onTop = F.top >= 0;
    P.vel.set(0, 0, 0);
    X.vel.set(0, 0, 0);
    P.poseQ = null;
    X.poseQ = null;
    P.lockDir = null;
    P.pos.set(gx + 3, Math.max(0, groundHeight(gx + 3, gz)), gz + 1);
    X.pos.set(gx - 2.5, Math.max(0, groundHeight(gx - 2.5, gz)), gz - 1);
    P.grounded = true;
    X.grounded = true;
    P.landT = 2.8;
    P.driven = this.still;
    this.aft = { t: 0, p, onTop, said: false };
    if (onTop) {
      X.damage(150, p.clone(), UP, 'chain');
      X.go('down');
      X.downT = 5.2;
      X.landT = 5.2;
      I.hurtHero(10, null, false, 0);
    } else {
      X.damage(50, p.clone(), UP, 'chain');
      X.landT = 1.6;
      X.go('recover');
      X.recoverT = 3;
      I.hurtHero(42, null, false, 0);
    }
    // С высоты: воронка, кольцо пыли и квартал, которого больше нет. Внизу камере мешают падающие дома
    const a0 = Math.random() * Math.PI * 2, city = I.world.city;
    for (let i = 0; i < 8; i++) {
      const a = a0 + i * 0.785;
      this.shot.pos.set(p.x + Math.cos(a) * 110, p.y + 400, p.z + Math.sin(a) * 110);
      let clear = true;
      for (let u = 0; clear && u < 0.95; u += 0.08) clear = !city.isInside(_a.lerpVectors(this.shot.pos, p, u));
      if (clear) break;
    }
    this.shot.look.copy(p).setY(p.y + 3);
    this.shot.fov = 62;
  }

  aftermath(realDt) {
    const I = this.inv, A = this.aft, P = I.player;
    A.t += realDt;
    this.fallTrail.update(realDt, this.shot.pos, 0.4);
    this.shot.fov = Math.max(42, this.shot.fov - realDt * 6);
    if (!A.said && A.t > 1.4) {
      A.said = true;
      I.say(A.onTop ? 'Это… ничего… не меняет.' : 'Вставай. Я ещё не закончил с тобой.', 3.2, true);
      this.radio('ШТАБ: …Центра больше нет. Кто-нибудь, ответьте.', 6);
    }
    if (A.t < 2.8) return;
    this.aft = null;
    if (P.driven === this.still) P.driven = null;
    if (I.camRig.shot === this.shot) I.camRig.shot = null;
    I.setCine(false);
  }

  // ---------------------------------------------------------------- он не пошёл наверх: падает сам
  startMeteor() {
    const I = this.inv, X = I.xarg;
    X.go('meteor');
    X.meteorT = 0;
    this.meteorFix = null;
    I.say('Не пошёл за мной? Тогда небо придёт к тебе.', 3.6, true);
    I.fx.setLoop('entry', 0.8, 0.5);
  }

  meteorTick(dt) {
    const I = this.inv, X = I.xarg, W = I.world;
    X.meteorT += dt;
    X.grounded = false;
    X.boosting = true;
    X.smashed = 0;
    const d = X.dist, speed = clamp(d / 1.5, 900, 6000);
    if (!this.meteorFix && d / speed < 0.3) this.meteorFix = _d.subVectors(I.heroC, X.c).normalize().clone();
    X.vel.copy(this.meteorFix || X.aim).multiplyScalar(speed);
    const y = X.pos.y, hot = smoothstep(1000, 5000, y) * 0.9;
    this.plasma.update(dt, X.c, _b.copy(X.vel).normalize(), hot, 0.6);
    const gy = W.city.groundHeightAt(X.pos.x, X.pos.z, X.pos.y + 3);
    if (X.pos.y - gy > Math.max(5, speed * dt * 1.5) && d > 7) return;
    // Удар
    const p = X.pos.clone();
    p.y = gy;
    X.vel.set(0, 0, 0);
    X.pos.y = gy;
    X.boosting = false;
    this.plasma.hide();
    I.fx.setLoop('entry', 0, 0.08);
    I.fx.meteor(p, 0.7);
    I.slowFor(0.2, 0.9);
    this.fallDone = true;
    X.grounded = true;
    X.landT = 1.2;
    X.go('recover');
    X.recoverT = 1.4;
    const hd = I.heroC.distanceTo(p);
    if (hd < 60 && I.player.dashT <= 0) {
      _c.subVectors(I.heroC, p).setY(5).normalize();
      I.hurtHero(30 * (1 - hd / 60) + 8, _c.clone().multiplyScalar(170), false, 0);
    }
    this.radio('ШТАБ: Удар по центру. Повторяю, удар по центру города.');
  }

  // ---------------------------------------------------------------- последний размен
  tryBrawl() {
    const I = this.inv, X = I.xarg;
    if (this.brawlOn || this.brawlDone || X.hp > XARG_HP * 0.16) return;
    if (X.c.distanceTo(I.heroC) > 300 || !['neutral', 'regain', 'combo', 'recover', 'stun', 'down', 'guard'].includes(X.state)) return;
    this.brawlOn = true;
    X.startBrawl();
    I.say('Ты… думаешь… что это конец?', 3, true);
    I.fx.cineFor(4);
  }
}
