import * as THREE from 'three';
import { Chain } from '../boss/chain.js';
import { BattleFX } from '../boss/battlefx.js';
import { spaceK } from '../boss/kin.js';
import { DEBRIS_CLEAR } from '../world/debris.js';
import { reelHit } from '../player/model.js';
import { PLAYER as PC, SPACE } from '../config.js';
import { clamp, lerp, smoothstep } from '../utils.js';
import { GronnFactory, GRONN_S } from './model.js';
import { Gronn, GRONN_HP } from './gronn.js';
import { GronnTheme } from './theme.js';
import { Rig, mix } from './rig.js';
import { Duo } from './duo.js';
import { Director } from './director.js';
import { Gore, WATER } from './gore.js';
import * as Q from './poses.js';
import * as M from './moves.js';
import * as B from './brutal.js';
import { HeroKit } from './hero.js';
import { Tower } from './tower.js';
import { parry } from './rage.js';
import * as SC from './scenes.js';
import { StorySFX } from '../story/sfx.js';
import { inRiver, coastX } from '../world/layout.js';

// Режим «Гронн»: к герою прилетает один ксарронец — старейший боец Круга клятвы, вестник флота за Луной.
// Ни корабля, ни десанта: только он и город. Это фильм на одного актёра и одного зрителя-участника:
// вступление, бой в три действия (между ними сцены, а не полоски), последний размен и финал.
// Камеру ведёт один режиссёр (director.js), удары в упор — парные партитуры (duo.js, moves.js), сцены — scenes.js.
// Герой бьёт ЛКМ, как во Вторжении (chain.js), но дерётся иначе: он меньше и быстрее, поэтому живёт внутри
// чужой стойки — рывок в миг удара, под руку, за спину (R), за ногу (F), сверху коленями (X).
// Блок и силы, яростные удары ЛКМ с буквой, башня в руках и ответы из-под него — hero.js.
// Для героя Гронн — «босс»: класс держит тот же набор методов, что Колосс и Вторжение (world.boss).

const HERO_HP = 500;
const REGEN_AFTER = 14;   // с без урона — и здоровье героя медленно возвращается
const REGEN = 3.5;         // в секунду
const ARENA_R = 900;      // м от центра города: дальше удары тянут бой обратно к домам
const CEIL = 260;         // м: выше бой не уходит, удары гнутся к земле
const FILL = 1.9, FILL_FIGHT = 2.5;   // заполняющий свет: над городом во вступлении и в улицах-каньонах
const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _r = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const oneHand = new WeakMap();
// Сколько секунд замаха идёт уже в кадре приёма
const LEAD = { backhand: 0.2, kick: 0.22, cross: 0.18, throat: 0.16, flurry: 0.18, pound: 0.16, gong: 0.2, whirl: 0.14, drag: 0.16, sky: 0.16 };

// Вспышки и звук — из Вторжения; свой только кадр: нет корабля, пепла, дальнего боя и гула флота
// Тяжёлый удар — с кровью: ломает кости, вбивает в землю, в голову — в полную силу. Остальное решает партитура (bl)
const heavyBlow = (H) => {
  const k = H.k ?? 0.7;
  return !!H.bone || k >= 0.85 || ((H.ground || 0) >= 8 && k >= 0.75) || (k >= 0.7 && /jaw|face|head|crown|nape/.test(H.at));
};

class GronnFX extends BattleFX {
  constructor(inv) {
    super(inv);
    // Его след — тёмно-красный
    this.ribXarg.mesh.material.uniforms.uColor.value = new THREE.Color(1.7, 0.2, 0.08);
    this.gMach = false;
    // 0 — свет неба во вступлении, 1 — свет улицы: включается на склейке, когда Гронн выходит из пыли
    this.lit = 0;
  }

  // Удар в парном приёме. Белых колец и шаров на весь экран нет: видно тела, а воздух только преломляется
  // bleed — удар тяжёлый: только от таких идёт кровь
  blow(p, d, k, stop = 0.1, at = '', bleed = false) {
    const I = this.inv, W = this.W, n = k > 0.92 ? 6 : k > 0.75 ? 4 : 2, rain = I.env?.W?.rain || 0;
    const head = /jaw|face|head|crown|nape/.test(at), hero = at[0] === 'h';
    // Кровь — только от тяжёлых ударов: в голову — веером, в корпус — изо рта. Простые, даже подряд, её не дают.
    // Гронн в первом действии не кровит: «Кровь. Давно не видел своей» — это второе
    if (!hero && I.gronn.phase < 2) bleed = false;
    if (bleed) { I.bledT = 1.6; I.wound[hero ? 'h' : 'g'] += (1 - I.wound[hero ? 'h' : 'g']) * 0.12; }
    if (bleed && head) I.gore.spray(p, _v2.copy(d).setY(d.y + 0.25), k);
    else if (bleed) { const m = hero ? I.hr : I.gr; m.point('Head', _p, 0, 0.03, 0.1); I.gore.spray(_p, _v2.copy(d).multiplyScalar(0.6).setY(0.35), k * 0.6, { spread: 0.4, speed: 0.7 }); }
    // С мокрой формы воду сбивает веером
    if (rain > 0.1) I.gore.spray(p, _v2.copy(d), k, { col: WATER, n: Math.round(14 + 40 * k), spread: 1.1, size: 0.6, mark: false });
    // Удар прошёл насквозь: пыль и воздух выходят со спины
    if (k > 0.5) { _v.copy(p).addScaledVector(d, 0.55); W.dust.burst(_v, Math.round(4 + 9 * k), { size: [0.35, 1.1 + 1.5 * k], speed: 7 + 13 * k, life: [0.22, 0.75], alpha: 0.5, color: 0xb8ab98, dir: _v2.copy(d) }); }
    if (k > 0.8) W.impact?.(p.clone(), 5 + 9 * k, 10 + 26 * k);
    I.player.hitstop = Math.max(I.player.hitstop, stop);
    // Перед чёрно-белым кадром удара экран не засвечивать: негатив станет сплошь чёрным
    W.effects.impactFX(0.35 + 0.45 * k, p, k >= 0.98 ? 0 : 0.03 + 0.07 * k * k, 2 + 5 * k);
    W.effects.flash(p, 8 + 16 * k);
    this.wind(p, d, 4 + 12 * k, 0.4);
    W.sparks.burst(p, Math.round(6 + 16 * k), { size: [0.06, 0.2 + 0.25 * k], speed: 12 + 22 * k, life: [0.1, 0.38], color: 0xffe0b8, dir: d.clone().multiplyScalar(0.7) });
    W.dust.burst(p, Math.round(3 + 6 * k), { size: [0.3, 1.2 + k], speed: 5 + 8 * k, life: [0.25, 0.8], alpha: 0.45, dir: d.clone().multiplyScalar(0.4) });
    if (k > 0.55) this.play(`chain${n % 3}`, { gain: 0.7 + 0.3 * k, rate: 1.02 - 0.12 * k }) || W.audio?.punch(1, 'concrete', p.clone());
    if (k > 0.92) this.play('chainFinal');
    I.theme.duck(0.4 + 0.6 * k);
    this.crashZoom(3 + 8 * k, 0.08 + 0.16 * k);
  }

  // Воздух уходит кольцом: только преломление, без белой краски
  wind(p, d, R, life = 0.5) {
    const near = p.distanceTo(this.inv.camera.position);
    this.W.effects.air(p.clone(), { type: 'ring', dir: d.clone(), radius: Math.min(R, Math.max(3, near * 0.7)), life, speed: 14, amp: 0.02 });
  }

  // Кольца серии ЛКМ — вполсилы белой краски, остальное делает преломление
  airRing(point, dir, R, life, opacity, color = 0xffffff) {
    super.airRing(point, dir, R, life, opacity * 0.35, color);
    this.wind(point, dir, R * 0.8, life);
  }

  // Дом осел: пыль по улице, но не волна — иначе каждая секция за километр от боя гнала бы кольцо через весь кадр
  collapse(point, h) { this.quiet = true; super.collapse(point, h); this.quiet = false; }

  // Волна по земле — только если удар и правда у земли
  blastWave(point, wave, k) {
    this.quiet = point.y - this.inv.ground(point.x, point.z) > 24;
    super.blastWave(point, wave, k);
    this.quiet = false;
  }

  // Рывок серии — без призрака героя: вблизи он ложится пятнами на само тело
  chainRush(from, dir) {
    this.airRing(from, dir, 22, 0.55, 0.38);
    this.W.dust.burst(from, 8, { size: [2, 6], speed: 12, life: [0.4, 1], dir: dir.clone().multiplyScalar(-0.8), color: 0xbcb2a4 });
    this.play('rush') || this.W.audio?.whoosh(1);
    this.inv.theme.duck(0.4);
  }

  // Кулак в кулак: видно оба кулака, а не белый шар вокруг них
  clash(point, dir) {
    const W = this.W, I = this.inv;
    this.wind(point, dir, 30, 0.55);
    this.wind(point, dir.clone().negate(), 20, 0.45);
    W.effects.air(point.clone(), { type: 'shell', radius: 18, life: 0.45, amp: 0.03 });
    W.sparks.burst(point, 46, { size: [0.12, 0.6], speed: 46, life: [0.15, 0.6], color: 0xffe2b0 });
    W.effects.flash(point, 34);
    W.effects.impactFX(0.8, point, 0.2, 12);
    I.player.hitstop = Math.max(I.player.hitstop, 0.13);
    this.play('clash', { pos: point }) || W.audio?.metal(0.8, point.clone());
    this.play('bigBoom', { gain: 0.5, pos: point });
    I.theme.duck(0.85);
    this.crashZoom(7, 0.16);
    if (point.y < 700) for (const s of W.city.sphereQuery(point, 55, this.hits)) W.city.shatterWindows(s, point, dir);
  }

  // Тело вылетело от удара
  hurl(p, v, k, body) {
    const W = this.W;
    this.wind(p, v, 14 + 14 * k, 0.55);
    this.after(0.1, () => { if (body.root.visible) this.wind(body.c, v, 12 + 10 * k, 0.5); });
    W.dust.burst(p, Math.round(6 + 8 * k), { size: [1, 3 + 3 * k], speed: 16 + 20 * k, life: [0.5, 1.4], alpha: 0.5, dir: v.clone().multiplyScalar(0.8) });
    this.play('bigBoom', { gain: 0.45 + 0.4 * k, rate: 1.05 - 0.14 * k });
    this.inv.theme.duck(0.8);
  }

  // Каньон улицы: в тени домов видно лица, а не чёрное пятно
  applyEnv(env, scene, camera) {
    super.applyEnv(env, scene, camera);
    const I = this.inv, rain = env.W?.rain || 0;
    this.lit = I.stage === 'intro' && (!I.reel || I.reel.i < 2) && !I.blooded ? 0 : 1;
    const low = 1 - smoothstep(300, 900, camera.position.y);
    const want = I.duo.on && I.duo.m.fill !== undefined ? I.duo.m.fill : lerp(FILL, FILL_FIGHT, this.lit);
    env.hemi.intensity += (want + 1.6 * rain) * low;
    // В ливень экспозиция не падает так низко: видно и лица, и удары. База — та, что посчитало небо
    if (env.exposure !== this.expSet) this.expBase = env.exposure;
    env.exposure = this.expSet = this.expBase * (1 + lerp(0.55 * rain, 0.45 + 0.7 * rain, this.lit) * low);
    // Мокрый асфальт блестит, но не белеет под низким светом
    env.groundMat.userData.uWet.value = (env.W?.wet || 0) * 0.42;
    this.keyLight(rain);
  }

  // Контровой свет: от вспышек ударов остаётся одна лампа — между ударами она стоит за спинами бойцов
  // и отделяет их от тёмных домов. На ударе она вспыхивает сама
  keyLight(rain) {
    const L = this.W.effects.flashLight, I = this.inv, G = I.gronn;
    // Пока Гронна нет, расстояния до него тоже нет. Не-число в одной лампе гасит всю сцену до черноты
    if (L && !Number.isFinite(L.intensity)) L.intensity = 0;
    const on = I.pool && G.root.visible && G.dist < 60;
    const k = on ? lerp(14 + 34 * rain, (75 + 80 * rain * (1 - 0.75 * smoothstep(5, 13, G.dist))) * (1 + 1.3 * (this.W.effects.impact || 0)), this.lit) : 0;
    if (!L || L.intensity > k * 1.02 + 0.5) { if (L) L.color.setHex(0xffd9a0); return; }
    if (k <= 0) return;
    _p.addVectors(I.heroC, G.c).multiplyScalar(0.5);
    _v.subVectors(_p, I.camera.position).setY(0);
    if (_v.lengthSq() < 0.01) return;
    _v.normalize();
    const S = I.sceneOn && I.realRig.shot, near = S ? S.look.distanceTo(I.camera.position) : 99;
    if (S && near < 6) {
      // Крупный план в сцене: лампа сбоку от камеры, чтобы лицо не тонуло в тени
      _v.subVectors(I.camera.position, S.look).normalize();
      _p.set(_v.z, 0, -_v.x).normalize();
      L.position.copy(S.look).addScaledVector(_v, 1.6).addScaledVector(_p, 2.4).addScaledVector(UP, 1.3);
      L.intensity = 5 + 8 * rain;
    } else {
      L.position.copy(_p).addScaledVector(_v, 5.5).addScaledVector(UP, 7.5);
      L.intensity = k;
    }
    L.color.setHex(rain > 0.1 ? 0xb9ccec : 0xffc890);
  }

  // Синеву теней — вполовину меньше, чем во Вторжении: вечер тёплый, холодным его делает гроза
  applyGrade(grade) {
    super.applyGrade(grade);
    const u = grade.uniforms, k = this.gradeK, st = this.inv.env?.W?.rain || 0;
    u.uShadow.value.z -= 0.012 * k * (1 - st);
    u.uSat.value *= 1 - 0.12 * st * k;
    u.uVig.value += 0.06 * k;
  }

  update(dt, realDt) {
    const I = this.inv, W = this.W, P = I.player, X = I.gronn, cam = I.camera.position;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const T = this.timers[i];
      T.t -= realDt;
      if (T.t <= 0) { this.timers.splice(i, 1); T.fn(); }
    }
    if (this.zoomHold > 0) {
      this.zoomHold -= realDt;
      this.zoom += (this.zoomT - this.zoom) * (1 - Math.exp(-40 * realDt));
    } else {
      this.zoomT = 0;
      this.zoom += (0 - this.zoom) * (1 - Math.exp(-3.6 * realDt));
    }
    if (this.cineT > 0) {
      this.cineT -= realDt;
      if (this.cineT <= 0 && !I.el.hud.classList.contains('cine')) I.el.bars.classList.remove('on');
    }
    const slowT = I.fightOn ? smoothstep(0.75, 0.2, I.timeScale) : 0;
    this.slowK += (slowT - this.slowK) * (1 - Math.exp(-(slowT > this.slowK ? 12 : 5) * realDt));
    const fight = I.active && !I.ended;
    if (I.pool) {
      if (I.sceneOn) { if (this.ribHero.mesh.visible) this.ribHero.clear(); }
      else this.ribHero.update(realDt, I.heroC, P.driven || P.knockT > 0 ? Math.max(P.speed, 200) : P.speed, cam);
      if (X.root.visible) this.ribXarg.update(realDt, X.c, X.vel.length(), cam);
      else if (this.ribXarg.mesh.visible) this.ribXarg.clear();
    }
    // Пыль висит над тем, что он сломал; пепла и дальнего боя нет — это не война, это поединок
    const lost = W.city.destroyed - I.destroyed0;
    const low = 1 - smoothstep(600, 2200, cam.y);
    const want = fight ? 0.18 + 0.5 * smoothstep(0, 50, lost) : 0;
    this.smog += (want - this.smog) * Math.min(1, realDt * (fight ? 0.12 : 0.5));
    this.hazeT -= realDt;
    if (fight && low > 0.05 && this.hazeT <= 0) {
      this.hazeT = 0.5 / Math.max(0.2, this.smog);
      const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * 200;
      _p.set(cam.x + Math.cos(a) * r, 0, cam.z + Math.sin(a) * r);
      _p.y = W.city.groundHeightAt(_p.x, _p.z, 400) + 6 + Math.random() * 30;
      W.dust.burst(_p, 1, { size: [50, 110], speed: 2, life: [9, 15], rise: 1, color: 0x8d857a, alpha: 0.1 + 0.1 * this.smog, plume: true });
    }
    for (let i = this.columns.length - 1; i >= 0; i--) {
      const s = this.columns[i];
      s.t += dt;
      if (s.t > s.life) { this.columns.splice(i, 1); continue; }
      s.acc += dt * 7 * Math.min(1, (s.life - s.t) / 8);
      while (s.acc >= 1) {
        s.acc -= 1;
        _p.copy(s.pos).add(_v.set((Math.random() - 0.5) * 12, 2, (Math.random() - 0.5) * 12));
        W.dust.burst(_p, 1, { size: [24 * s.k, 62 * s.k], speed: 3, life: [11, 18], rise: 22, color: 0x2c2823, alpha: 0.46, plume: true });
      }
    }
    // Пожары горят, но дым не стоит чёрной стеной между камерой и бойцами
    if (W.fire) W.fire.smokeK = 0.3;
    const gradeT = fight ? 1 - smoothstep(SPACE.atmosphere * 0.5, SPACE.atmosphere, cam.y) : 0;
    this.gradeK += (gradeT - this.gradeK) * Math.min(1, realDt * 1.5);
    if (!Number.isFinite(this.gradeK)) this.gradeK = 0;
    if (!I.pool || !fight || !X.root.visible) return;
    // Он переходит звук: хлопок, стёкла, пыль у земли, пролёт мимо камеры
    const sp = X.vel.length();
    if (sp > 340 && !this.gMach) {
      this.gMach = true;
      const d = _v.copy(X.vel).divideScalar(sp).clone();
      this.wind(X.c, d, 44, 0.8);
      this.play('bigBoom', { gain: 0.8, pos: X.c }) || W.audio?.boom(0.8, X.c.clone());
      if (X.pos.y - X.groundY < 60) W.impact?.(X.c.clone(), 60, 14);
    } else if (sp < 280) this.gMach = false;
    const alt = X.pos.y - X.groundY;
    if (!X.grounded && sp > 90 && alt < 30 && Math.random() < 0.8) {
      const k = 1 - alt / 30;
      W.dust.burst(_p.set(X.pos.x, X.groundY + 1, X.pos.z), Math.ceil(3 * k), { size: [4, 10 * k + 4], speed: 10 + sp * 0.05, life: [1, 2.5], flat: true });
    }
    this.flyT -= realDt;
    if (this.flyT <= 0 && sp > 150 && X.c.distanceTo(cam) < 40) {
      this.flyT = 0.7;
      this.play('flyby', { gain: Math.min(1, sp / 400), pos: X.c });
    }
    this.boomT -= dt;
    if (this.gMach && alt < 220 && this.boomT <= 0) {
      this.boomT = 0.14;
      let n = 0;
      for (const s of W.city.sphereQuery(X.c, 60, this.hits)) {
        W.city.shatterWindows(s, X.c, X.vel);
        if (++n > 8) break;
      }
    }
    // Герой летит по земле после удара: борозда
    const hs = Math.hypot(P.vel.x, P.vel.z);
    if (P.knockT > 0 && P.pos.y - P.groundY < 1.2 && hs > 50 && P.groundY < 700 && P.pos.distanceToSquared(this.skidAt) > 36) {
      this.skidAt.copy(P.pos);
      this.furrow(P.pos, hs);
    }
  }
}

export class GronnFight {
  constructor(scene, world, player, hud, camera, camRig, env = null) {
    this.scene = scene;
    this.world = world;
    this.player = player;
    this.hud = hud;
    this.camera = camera;
    this.env = env;
    this.active = false;
    this.ended = false;
    this.onEnd = null;
    this.timeScale = 1;
    this.slowT = 0;
    this.fightOn = false;
    this.heroC = new THREE.Vector3();
    this.heroDown = false;
    this.bestChain = 0;
    this.realDt = 1 / 60;
    this.time = 0;
    this.heroBody = { root: player.root, c: this.heroC };
    this.focus = { pos: new THREE.Vector3(), k: 0, rate: 6, dist: undefined, side: undefined, lift: 0, fov: 0 };
    // Чего ждёт серия героя из Вторжения: здесь этого нет
    this.story = { lock: null, brawlOn: false, busy: false, cutLook: 0 };
    this.finale = { on: false, skippable: false };
    this.shipRun = { drive: null, on: false, reset() {} };
    this.combo = { on: false, drive: null, streak: { count: 0 } };
    this.seize = { kin: null, driven: null, holding: false };
    this.pendingClimb = false;
    this.flung = null;
    this.stage = 'intro';

    this.dir = new Director(this, camRig);
    this.camRig = this.dir.desk;      // серия ЛКМ просит кадр у режиссёра, а не ставит сама
    this.realRig = camRig;
    this.factory = new GronnFactory();
    this.fx = new GronnFX(this);
    this.gore = new Gore(scene, this);
    this.chain = new Chain(this);
    // Склейки на длинный объектив посреди драки здесь нет: камера остаётся с героем
    this.chain.startTele = () => this.chain.clearShot();
    this.theme = new GronnTheme(world.audio);
    this.duo = new Duo(this);
    this.hr = new Rig(player.model, 1);
    this.hr.ground = () => this.ground(player.root.position.x, player.root.position.z);
    this.hr.onStep = (p, k) => this.footfall(p, k * 0.5, false);
    this.kit = new HeroKit(this);
    this.tower = new Tower(this);
    this.tail = null;
    this.gr = null;
    this.gronn = null;
    this.pool = false;
    this.factory.whenReady(() => {
      this.gronn = new Gronn(this);
      this.gr = new Rig(this.gronn.model, GRONN_S);
      this.gr.ground = () => this.ground(this.gronn.pos.x, this.gronn.pos.z);
      this.gr.onStep = (p, k) => this.footfall(p, k, true);
      this.gr.attach();
      this.gronn.state = 'wait';
      this.gronn.hide();
      this.pool = true;
      this.tryBegin();
    });

    const $ = (id) => document.getElementById(id);
    this.el = {
      ui: $('boss-ui'), title: $('boss-title'), phase: $('boss-phase'), fill: $('boss-fill'), lag: $('boss-lag'),
      hero: $('hero-ui'), heroFill: $('hero-fill'), heroLag: $('hero-lag'), heroTxt: $('hero-value'), stam: $('hero-stamina'), stamFill: $('hero-stamina-fill'),
      marker: $('boss-marker'), markerTxt: $('boss-marker-d'), hurt: $('hurt-flash'),
      sub: $('inv-sub'), hint: $('inv-hint'), hud: $('hud'), bars: $('cine-bars'), card: $('gronn-card'), veil: $('gronn-veil'),
    };
    this.pin = null;
    this.pinDrive = (dt, input) => this.pinTick(dt, input);
    this.stun = null;
    this.stunDrive = (dt) => this.stunTick(dt);
    this.waitDrive = () => { const P = this.player; P.vel.set(0, 0, 0); P.grounded = false; };
  }

  // ---------------------------------------------------------------- запуск и выход
  start() {
    const P = this.player, W = this.world;
    this.active = true;
    this.ended = false;
    this.begun = false;
    this.time = 0;
    this.stage = 'intro';
    this.stageT = 0;
    this.fightOn = false;
    this.sceneOn = false;
    this.blooded = false;
    this.bledT = 0;
    this.wound = { h: 0, g: 0 };
    this.heroHP = HERO_HP;
    this.heroDown = false;
    this.subQ = [];
    this.subT = 0;
    this.hintT = 0;
    this.lastHurt = -99;
    this.lastHurtAny = -99;
    this.hurtK = 0;
    this.lagBoss = 1;
    this.lagHero = 1;
    this.bestChain = 0;
    this.counterT = 0;
    this.counterFrom = null;
    this.timeScale = 1;
    this.slowT = 0;
    this.recoverCd = 0;
    this.ramCd = 0;
    this.rideCd = 0;
    this.surfCd = 0;
    this.assistT = 0;
    this.assistKin = null;
    this.prevPunchT = -1;
    this.wasSlam = false;
    this.wasKnocked = false;
    this.muteT = 0;
    this.sideCur = 1.5;
    this.scareT = 0;
    this.dodgeLock = false;
    this.finalReady = false;
    this.trade = null;
    this.skyFall = null;
    this.pin = null;
    this.stun = null;
    this.reel = null;
    this.losses = 0;
    this.deafT = 0;
    this.cardT = 0;
    this.veilK = 0;
    this.veilTo = 0;
    this.finale.on = false;
    this.story.brawlOn = false;
    this.pausedNow = false;
    this.destroyed0 = W.city.destroyed;
    this.focus.k = 0;
    W.boss = this;
    W.audio?.setHeavy?.(true);
    // Каждый удар идёт всем телом, как во Вторжении
    P.punchLen = 0.72;
    P.punchHitAt = 0.2;
    P.onHeavy = (c) => this.chain.releaseHeavy(c);
    P.knockT = 0;
    P.driven = null;
    P.lockDir = null;
    P.captured = null;
    P.knockDrag = undefined;
    P.downK = 0;
    P.poseQ = null;
    this.hr.reset();
    this.hr.attach();
    this.kit.reset();
    this.tower.clear();
    this.tail = null;
    this.el.stam?.classList.remove('hidden');
    this.gr?.reset();
    if (this.gr) this.gr.wTo = 0;
    this.dir.reset();
    this.realRig.focus = this.focus;
    // Прохожие в этом бою разбегаются, а не летают куклами: над трагедией не смеются
    const Pp = W.people;
    // Волна от удара — воздух и пыль, а не белая краска: кольца по асфальту и купола поверх тел едва видны
    const E = this.world.effects, wave = Object.getPrototypeOf(E).shockwave, air = Object.getPrototypeOf(E).air;
    // Волна живёт только там, где дерутся: взрыв машины или заправки за квартал отсюда — огонь, но не кольцо в кадре
    const stray = (at, r) => this.fightOn && !this.reel && this.gronn && at.distanceTo(this.gronn.c) > r && at.distanceTo(this.heroC) > r;
    E.air = (at, o) => { if (!this.fx.quiet && !stray(at, 45)) air.call(E, at, o); };
    E.shockwave = (at, o = {}) => {
      const type = o.type ?? 'sphere', op = o.opacity ?? 0.9;
      if (this.fx.quiet || stray(at, type === 'disc' ? 14 : 45)) return;
      if (type === 'disc') return wave.call(E, at, o.dir && Math.abs(o.dir.y) > 0.6 ? { ...o, opacity: op * 0.3 } : o);
      if (op > 0.4) E.air(at.clone(), { type: type === 'ring' ? 'flat' : 'shell', radius: (o.radius ?? 30) * 1.2, life: (o.life ?? 0.6) * 1.1, amp: 0.02 });
      return wave.call(E, at, { ...o, opacity: op * 0.16 });
    };
    if (Pp) Pp.knock = (p) => { if (p.state !== 'held' && p.state !== 'fly') Pp.scare(p, this.gronn ? this.gronn.pos : P.pos, 9); };
    this.realRig.shot = null;
    this.chain.reset();
    for (const k of ['ui', 'hero', 'sub', 'hint']) this.el[k].classList.add('hidden');
    this.el.hud.classList.add('fight');
    this.setCine(false);
    this.theme.prepare();
    this.theme.arm();
    this.fx.prepare();
    this.fx.reset();
    this.fx.lit = 0;
    this.gore.start();
    this.sky0 = this.env ? { w: this.env.weatherIndex, h: this.env.hour } : null;
    this.holdForModel();
    this.tryBegin();
  }

  // Обе модели на месте — начинаем
  tryBegin() {
    if (!this.active || !this.pool || this.begun) return;
    if (!this.heroReady) { (this.player.model.ready || Promise.resolve()).then(() => { this.heroReady = true; this.tryBegin(); }); return; }
    this.begun = true;
    this.gore.bindHero(this.player.model.suitMat);
    this.warmUp();
    this.begin();
  }

  // Модель ещё грузится: герой висит в небе над городом, как в начале вступления
  holdForModel() {
    const P = this.player;
    P.pos.set(-60, this.ground(-60, 40) + 140, 40);
    P.vel.set(0, 0, 0);
    P.driven = this.waitDrive;
  }

  stop() {
    const P = this.player;
    if (this.duo.on) this.duo.stop(false);
    P.clothLate = false;
    if (P.model.cape) P.model.cape.hold = 0;
    this.kit.free();
    this.kit.reset();
    this.tower.clear();
    this.tail = null;
    this.el.stam?.classList.add('hidden');
    this.active = false;
    this.sceneOn = false;
    this.world.boss = null;
    if (this.world.effects.flashLight) { this.world.effects.flashLight.color.setHex(0xffd9a0); this.world.effects.flashLight.intensity = 0; }
    if (this.world.people) delete this.world.people.knock;
    delete this.world.effects.shockwave;
    delete this.world.effects.air;
    if (this.world.fire) this.world.fire.smokeK = 1;
    P.sceneFire = false;
    this.theme.stop();
    if (this.pool) { this.gronn.hide(); this.gronn.state = 'wait'; this.gr.reset(); }
    this.chain.reset();
    P.punchLen = undefined;
    P.punchHitAt = undefined;
    P.onHeavy = null;
    P.blow = null;
    P.poseQ = null;
    P.knockT = 0;
    P.knockDrag = undefined;
    P.downK = 0;
    this.world.audio?.setHeavy?.(false);
    P.driven = null;
    P.lockDir = null;
    this.hr.detach();
    this.pin = this.stun = this.skyFall = this.reel = this.trade = null;
    this.dir.reset();
    this.realRig.focus = null;
    this.realRig.shot = null;
    // Вышли посреди сцены: взгляд, следивший за Гронном в небе, возвращается к горизонту
    if (Math.abs(this.realRig.pitch) > 0.5) this.realRig.pitch = -0.12;
    DEBRIS_CLEAR.on.value = 0;
    this.timeScale = 1;
    this.setCine(false);
    this.fx.stop();
    this.gore.stop();
    this.sfx?.stopAll(0.4);
    this.deafen(0);
    for (const k of ['ui', 'hero', 'marker', 'sub', 'hint']) this.el[k].classList.add('hidden');
    this.el.hud.classList.remove('fight');
    this.el.hurt.style.opacity = 0;
    if (this.el.card) this.el.card.classList.remove('on');
    // Из черноты в мир — плавно
    if (this.el.veil) {
      const v = this.el.veil.style;
      v.transition = 'opacity 1.5s ease';
      v.opacity = 0;
      setTimeout(() => { v.transition = ''; }, 1600);
    }
    if (this.sky0 && this.env) { this.env.hour = this.sky0.h; this.weather(this.sky0.w); }
    this.sky0 = null;
  }

  warmUp() {
    if (this.warmed || !this.onWarm) return;
    this.warmed = true;
    const G = this.gronn;
    const H = this.duo.halo;
    this.scene.add(H);
    H.scale.setScalar(0.001);
    G.root.visible = H.visible = true;
    this.onWarm();
    G.root.visible = H.visible = false;
  }

  // Погода и час — часть рассказа: ясный вечер, ливень, гроза, просвет. Меняются под склейкой или вспышкой
  weather(i, hour) {
    const E = this.env;
    if (!E) return;
    if (hour !== undefined) E.hour = hour;
    E.weatherIndex = i;
    E.envDirty = true;
    E.applyAtmosphere();
  }

  // Звуки сцен — те же, что в Сюжете: ветер, дождь вблизи
  sfxOn() {
    const F = this;
    this.sfx = this.sfx || new StorySFX(this.world.audio);
    this.loops = this.loops || {};
    return {
      loop(name, k) {
        const L = F.loops;
        if (!L[name] || L[name].stopped || L[name].dead) L[name] = F.sfx[name]();
        L[name].place?.(k);
      },
    };
  }

  bolt(k = 1) {
    if (this.env) this.env.lightning = Math.max(this.env.lightning, k);
    this.world.audio?.thunder?.();
  }

  // ---------------------------------------------------------------- субтитры, кадр
  gsay(key, t = 0) { if (this.gronn.cd.line <= 0) { this.gronn.say(key, t); this.gronn.cd.line = 5; } }

  banner(text, t = 2.2) {
    this.el.hint.textContent = text;
    this.el.hint.classList.remove('hidden');
    this.hintT = t;
  }

  // Субтитр держится, пока его успевают прочитать; следующий ждёт очереди. now — сразу, очередь сбрасывается
  say(text, t = 0, now = false) {
    if (!text) return;
    if (now) this.subQ.length = 0;
    else if (this.subT > 0) {
      if (this.subQ.length >= 2) this.subQ.shift();
      this.subQ.push([text, t]);
      return;
    }
    this.el.sub.textContent = text;
    this.el.sub.classList.remove('hidden');
    this.subT = Math.max(t, 1.6 + text.length * 0.058);
  }

  get subBusy() { return this.subT > 0; }
  get heroAlive() { return !this.heroDown; }
  get heroLying() { return !!this.pin && this.pin.phase === 'lie' && this.player.driven === this.pinDrive; }
  get heroCape() { const c = this.player.model.cape; return !!c && c.mesh?.visible !== false; }

  setCine(on) {
    this.el.hud.classList.toggle('cine', on);
    this.el.bars.classList.toggle('on', on);
  }

  slowFor(scale, t) {
    this.timeScale = scale;
    this.slowT = t;
  }

  setPaused(p) {
    this.theme.setPaused(p);
    if (p === this.pausedNow) return;
    this.pausedNow = p;
    if (p && this.active) this.fx.muteLoops();
  }

  // Земля под домами: асфальт и рельеф, без крыш
  ground(x, z) { return Math.max(0, this.world.city.groundHeightAt(x, z, -1e4)); }

  // Нога встала: Гронн тяжёлый — асфальт отдаёт и пылит, герой — только хруст крошки
  footfall(p, k, big) {
    const W = this.world, near = p.distanceTo(this.camera.position);
    if (near > 140) return;
    _v.copy(p).setY(p.y + 0.15);
    if (big) {
      W.dust.burst(_v, Math.round(2 + 3 * k), { size: [0.5, 1.6 + k], speed: 2.4 + 2 * k, life: [0.5, 1.4], flat: true, alpha: 0.7 });
      this.fx.play('hit1', { gain: 0.16 + 0.26 * k, pos: p.clone(), rate: 0.46 });
    } else if (k > 0.3) this.fx.play('hit2', { gain: 0.07 * k, pos: p.clone(), rate: 0.9 });
  }

  // Точка на земле в dist от at по направлению dir (или рядом), где нет дома
  openSpot(at, dir, dist) {
    const city = this.world.city, out = new THREE.Vector3();
    _r.crossVectors(dir, UP).normalize();
    for (const [a, b] of [[1, 0], [0.7, 0.7], [0.7, -0.7], [0, 1], [0, -1], [-0.7, 0.7], [-0.7, -0.7], [-1, 0]]) {
      out.copy(at).addScaledVector(dir, a * dist).addScaledVector(_r, b * dist);
      out.y = this.ground(out.x, out.z) + 1.5;
      if (!city.segAt(out, 1.5)) { out.y -= 1.5; return out; }
    }
    out.copy(at).addScaledVector(dir, dist);
    out.y = this.ground(out.x, out.z);
    return out;
  }

  // Куда по улице свободно дальше всего (до 96 м), ближе к направлению dir
  skidDir(at, dir) {
    const city = this.world.city, hits = [], base = new THREE.Vector3().copy(dir).setY(0).normalize(), d = new THREE.Vector3();
    let best = base.clone(), bestRun = -1;
    for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.57, -1.57, 2.2, -2.2, Math.PI]) {
      d.copy(base).applyAxisAngle(UP, a);
      let run = 0;
      for (let s = 4; s <= 96; s += 4) {
        _p.copy(at).addScaledVector(d, s);
        const gy = this.ground(_p.x, _p.z);
        _p.y = gy + 2;
        if (Math.abs(gy - at.y) > 2.5 || city.sphereQuery(_p, 4.5, hits).some((b) => b.alive !== false)) break;
        run = s;
      }
      if (run >= 96) return { dir: d.clone(), run };
      if (run > bestRun) { bestRun = run; best = d.clone(); }
    }
    return { dir: best, run: bestRun };
  }

  // Сколько метров вдоль f от o свободно: ни стены, ни реки, ни обрыва. w — запас по бокам
  lane(o, f, max, w = 5) {
    const city = this.world.city, hits = [];
    let run = 0;
    for (let s = 0; s <= max; s += 5) {
      _p.copy(o).addScaledVector(f, s);
      if (inRiver(_p.x, _p.z)) break;
      const gy = this.ground(_p.x, _p.z);
      if (Math.abs(gy - o.y) > 1.5) break;
      _p.y = gy + w + 0.6;
      hits.length = 0;
      if (city.sphereQuery(_p, w, hits).some((b) => b.alive !== false)) break;
      run = s;
    }
    return run;
  }

  // Проспект для сцены: дорога рядом с at, свободная на 70 м вперёд и на 30 назад. o — начало (середина улицы), f — вдоль
  findStage(at, reach = 2) {
    let best = null, score = -1e9;
    const B = 100, cx = Math.round(at.x / B), cz = Math.round(at.z / B);
    const test = (x, z, fx, fz) => {
      const o = new THREE.Vector3(x, this.ground(x, z), z), f = new THREE.Vector3(fx, 0, fz);
      const far = Math.hypot(x - at.x, z - at.z);
      if (100 - far * 0.35 < score) return;
      const n = this.lane(o, f, 70), back = n > 25 ? this.lane(o, f.clone().negate(), 30) : 0;
      const k = n + back - far * 0.35;
      if (n > 20 && k > score) { score = k; best = { o, f, run: n }; }
    };
    for (let r = 0; r <= reach; r++) for (const sg of r ? [1, -1] : [1]) for (const u of [0, 25, -25, 50, -50]) for (const d of [1, -1]) {
      test((cx + r * sg) * B, at.z + u, 0, d);
      test(at.x + u, (cz + r * sg) * B, d, 0);
    }
    if (best) return best;
    // Не город: где стоит, куда свободнее
    const o = this.openSpot(at, _d.set(0, 0, 1).clone(), 0.01);
    return { o, f: this.skidDir(o, _d.set(1, 0, 0).clone()).dir, run: 0 };
  }

  // Улица вступления: в 18:00 солнце стоит точно вдоль неё, и он выходит из пыли против света.
  // Город всегда один и тот же, место найдено заранее; занято — ищется соседнее
  sunStreet() {
    const o = new THREE.Vector3(150, 0, -400), f = new THREE.Vector3(-1, 0, 0);
    o.y = this.ground(o.x, o.z);
    return this.lane(o, f, 70) >= 60 ? { o, f, run: 70 } : this.findStage(o, 3);
  }

  // Машины у сцены: под склейкой — убраны, потом подъезжающие встают поодаль
  clearStreet(at, r = 46) {
    for (const car of this.world.traffic?.cars || []) if (car.state === 'drive' && car.pos.distanceTo(at) < r) car.state = 'none';
    this.clearPeople(at, r + 10);
  }

  // Прохожих в кадре нет: разбежались до склейки
  clearPeople(at, r) {
    const Pp = this.world.people;
    for (const p of Pp?.list || []) if (!['none', 'held', 'actor'].includes(p.state) && p.pos.distanceTo(at) < r) { p.state = 'none'; Pp.hide(p); }
  }

  holdTraffic(at, r = 60) {
    for (const car of this.world.traffic?.cars || []) if (car.state === 'drive' && !(car.wait > 0.5) && car.pos.distanceTo(at) < r) car.wait = 2 + Math.random() * 2;
  }

  // ---------------------------------------------------------------- сцены: цепочка кадров, ЛКМ — к следующему
  // Элемент — { m, o, f, …опции duo, before(F) } или функция, которая его вернёт
  play(list, then) {
    this.reel = { list, i: -1, then, t: 0 };
    this.sceneOn = true;
    this.fightOn = false;
    if (this.chain.kin) this.chain.end();
    this.chain.clearShot();
    if (this.pin || this.stun) this.freeHero();
    this.kit.free();
    this.skyFall = null;
    this.player.knockDrag = undefined;
    this.counterT = 0;
    this.setCine(true);
    this.el.ui.classList.add('hidden');
    this.el.hero.classList.add('hidden');
    this.nextShot();
  }

  nextShot() {
    const R = this.reel;
    if (!R) return;
    const early = this.duo.on && this.duo.t < (this.duo.m.len || 0) - 0.05;
    if (this.duo.on) this.duo.stop(false);
    this.subQ.length = 0;
    this.subT = Math.min(this.subT, 0.01);
    R.i++;
    R.t = 0;
    const it = R.list[R.i];
    // Сцену оборвали кликом — к бою камера переходит склейкой, а не облётом с чужого места
    if (!it) { this.reel = null; this.sceneOn = false; this.dir.scene = null; if (early) this.dir.cut(); R.then?.(); return; }
    const s = typeof it === 'function' ? it(this) : it;
    s.before?.(this);
    this.clearStreet(s.o);
    // Волны и кольца прошлого кадра не переезжают через склейку
    for (const w of this.world.effects.waves) w.t = w.life;
    if (!s.soft) this.dir.cut();
    this.gr.jv.fill(0); this.hr.jv.fill(0);
    this.duo.start({ scene: true, ...s.m }, { blend: s.soft ? 0.25 : 0, camS: s.camS ?? (s.soft ? 0 : 1), side: s.side || 1, ...s, done: () => this.nextShot() });
  }

  // ---------------------------------------------------------------- действие первое: вступление
  begin() {
    const G = this.gronn;
    this.stage = 'intro';
    G.spawn(_p.set(0, 3000, 0), _d.set(0, 0, 1));
    this.weather(1, 18);
    this.street = this.sunStreet();
    this.play(SC.intro(this), () => this.offer());
    this.theme.start('dusk');
  }

  // «Бей»: управление у игрока, первый удар — его
  offer() {
    const P = this.player, G = this.gronn;
    this.gore.settle();
    this.stage = 'duel';
    this.fightOn = true;
    this.setCine(false);
    G.go('offer');
    P.quat.setFromAxisAngle(UP, Math.atan2(P.facing.x, P.facing.z));
    this.aimCam(G.c);
    this.hr.hold(Q.H_READY, { rate: 6 });
    this.offerHold = true;
  }

  // Первый удар: он принимает его стоя, а отвечает одним. late — герой так и не ударил
  firstBlow(late = false) {
    if (this.gronn.state !== 'offer' || this.duo.on) return;
    this.blooded = true;
    this.offerHold = false;
    const P = this.player, G = this.gronn;
    const f = _d.subVectors(P.pos, G.pos).setY(0).normalize().clone();
    this.setCine(true);
    this.theme.setSection('hush', true);
    this.duo.start(late ? SC.lateBlow : SC.firstBlow, { o: G.pos.clone(), f, blend: 0.16, done: () => this.openFight() });
  }

  openFight() {
    this.setCine(false);
    this.el.ui.classList.remove('hidden');
    this.el.hero.classList.remove('hidden');
    this.el.title.textContent = 'ГРОНН';
    this.setPhaseText();
    this.stage = 'duel';
    this.fightOn = true;
    this.lagBoss = 1;
    this.gronn.go('neutral');
    this.gronn.thinkT = 0.7;
    this.theme.setSection('p1', true);
  }

  setPhaseText() { this.el.phase.textContent = ['', 'ОДНОЙ РУКОЙ', 'ОБЕИМИ', 'БЕЗ СЧЁТА'][this.gronn.phase]; }

  // Камера игрока сразу смотрит на точку: после сцены её не надо искать
  aimCam(p) {
    _v.subVectors(p, this.heroC);
    const h = Math.hypot(_v.x, _v.z);
    if (h < 0.5) return;
    // Чуть левее: он встаёт сбоку от героя, а не за его спиной
    this.realRig.yaw = Math.atan2(-_v.x, -_v.z) + clamp(1.5 / h, 0, 0.26);
    this.realRig.pitch = clamp(Math.atan2(_v.y, h), -0.5, 0.35);
  }

  // Сила лучей солнца в кадре: общий план — полная, крупный — слабая
  get raysK() { return this.duo.on && this.duo.m.rays !== undefined ? this.duo.m.rays : 0.22; }

  // Можно ли прервать бой сценой: никто никого не держит и не летит
  get canScene() {
    const P = this.player;
    return this.fightOn && !this.duo.on && !this.tail && !this.chain.kin && P.knockT <= 0 && !this.heroDown && !this.skyFall && !P.captured;
  }

  // ---------------------------------------------------------------- между действиями
  startPhase(ph) {
    const G = this.gronn;
    G.pendingPhase = 0;
    G.phase = ph;
    // «Кровь. Давно не видел своей»: до первого перелома его ничто не ранило
    this.wound.g = Math.max(this.wound.g, ph === 2 ? 0.42 : 0.6);
    const st = this.sceneSpot();
    this.theme.setSection('hush', true);
    this.play(ph === 2 ? SC.phase2(this, st) : SC.phase3(this, st), () => this.resume(ph));
  }

  // Место сцены — там, где он сейчас, если улица пускает
  sceneSpot() {
    const G = this.gronn, o = this.findStage(G.pos);
    if (_v.subVectors(this.player.pos, o.o).setY(0).dot(o.f) < 0 && this.skidDir(o.o, o.f.clone().negate()).run > 24) o.f.negate();
    return o;
  }

  resume(ph) {
    const G = this.gronn;
    this.fightOn = true;
    this.setCine(false);
    this.el.ui.classList.remove('hidden');
    this.el.hero.classList.remove('hidden');
    this.setPhaseText();
    this.aimCam(G.c);
    G.cool();
    G.go('neutral');
    G.thinkT = 0;
    this.theme.setSection(ph === 2 ? 'p2' : ph === 3 ? 'p3' : 'p1', true);
    // Новое действие открывает каждый раз другим
    if (ph === 2) G.startAttack(G.pickBy(['flurry', 'crush', 'pound'])); else if (ph === 3) G.startAttack(G.pickBy(['sky', 'barrage', 'drag'])); else G.thinkT = 0.9;
  }

  // ---------------------------------------------------------------- последний размен
  // Там же, где пришёлся решающий удар: кулак в кулак, потом в упор — каждый ЛКМ новый удар (mode 'brawl'),
  // снизу в небо и обратно, и в воронке верхом (mode 'pound'), пока игрок не остановится или его не остановят
  startFinal() {
    const G = this.gronn;
    this.finalReady = false;
    G.finalOn = true;
    this.finale.on = true;
    const st = this.sceneSpot();
    this.spot = st;
    this.theme.setSection('p3', true);
    this.play(SC.finalIn(this, st), () => {
      this.trade = { mode: 'brawl', n: 0, wait: 0, side: 1, need: 5 };
      this.sceneOn = false;
      this.fightOn = true;
      this.setCine(true);
      this.theme.setSection('last', true);
      this.tradeIdle();
    });
  }

  tradeIdle() {
    const T = this.trade;
    if (!T) return;
    T.wait = 0;
    const m = T.mode === 'pound' ? SC.poundIdle(T.n) : SC.tradeIdle(T.n);
    this.duo.start(m, { o: this.spot.o, f: this.spot.f, blend: 0.22, camS: 1 });
  }

  tradeTick(rdt, input) {
    const T = this.trade, D = this.duo, at = { o: this.spot.o, f: this.spot.f, camS: 1, blend: 0.1 };
    this.clearPeople(this.spot.o, 30);
    if (D.m?.name === 'idle') {
      T.wait += rdt;
      const go = input.punch && T.wait > 0.1;
      if (T.mode === 'pound') {
        // Перестал бить сам — кулак всё равно остановится у лица
        if ((go && T.n >= 4) || T.wait > (T.n ? 3.4 : 4.5)) { this.trade = null; this.fightOn = false; this.ending(); input.punch = false; return; }
        if (go) { T.n++; D.start(SC.poundHero(T.n), { ...at, side: 1, blend: 0.08, done: () => this.tradeIdle() }); }
      } else if (go) {
        T.n++;
        T.side = -T.side;
        if (T.n >= T.need) {
          T.mode = 'pound'; T.n = 0;
          D.start(SC.upAndDown(this, this.spot.o), { ...at, o: this.spot.o.clone(), side: 1, data: {}, done: () => this.tradeIdle() });
        } else D.start(SC.tradeHero(T.n), { ...at, side: T.side, done: () => this.tradeIdle() });
      } else if (T.wait > 1.35 - T.n * 0.1) {
        D.start(SC.tradeGronn(T.n), { ...at, side: T.side, done: () => this.tradeIdle() });
      }
    }
    input.punch = false;
  }

  // ---------------------------------------------------------------- финал
  ending() {
    this.fightLen = this.time;
    this.play(SC.ending(this, this.spot), () => this.finish(true));
  }

  finish(win) {
    if (this.ended) return;
    this.ended = true;
    // Камера возвращается к игроку за спину героя, на его высоту — не туда, куда улетел Гронн
    _v.set(0, 0, 1).applyQuaternion(this.player.root.quaternion);
    this.realRig.yaw = Math.atan2(-_v.x, -_v.z);
    this.realRig.pitch = -0.12;
    if (win && this.theme.section !== 'end') this.theme.finish(true);
    this.fx.muteLoops();
    this.sfx?.stopAll(1);
    this.setCine(false);
    this.world.audio?.setLaser(0, 0);
    const len = this.fightLen ?? this.time, m = Math.floor(len / 60), s = Math.floor(len % 60);
    const lost = this.world.city.destroyed - this.destroyed0;
    const stats = `Бой длился ${m}:${String(s).padStart(2, '0')} · разрушено зданий: ${lost}`;
    this.onEnd?.(win, 'ГРОНН УШЁЛ', `Круг узнает твоё имя. ${stats}`);
  }

  // Поражения нет: он не добивает. «Рано. Встань» — и то же действие с начала
  startLose() {
    const G = this.gronn;
    this.losses++;
    // Упал — вид у него такой и остаётся: силы вернутся, костюм нет
    this.gore.wear = Math.min(1, Math.max(this.gore.wear, 0.8) + 0.1);
    this.wound.h = Math.max(this.wound.h, 0.6);
    this.theme.setSection('hush', true);
    const st = this.sceneSpot();
    this.play(SC.lose(this, st), () => {
      this.heroDown = false;
      this.heroHP = HERO_HP;
      this.lagHero = 1;
      G.hp = GRONN_HP * [0, 1, 0.7, 0.35][G.phase];
      this.lagBoss = 1;
      G.finalOn = false;
      this.finalReady = false;
      this.finale.on = false;
      this.trade = null;
      this.player.knockT = 0;
      this.resume(G.phase === 1 ? 1 : G.phase);
    });
  }

  // ---------------------------------------------------------------- парный приём
  // Он бьёт героя: оси — от героя, чтобы удар пришёл к нему, а не наоборот
  strike(m, name, { fwd = null, blend = 0.12, data = {}, behind = false, air = false, pull = false } = {}) {
    const P = this.player, G = this.gronn;
    // Руки подняты — это уже другой приём
    const bl = this.kit.block(name, behind);
    if (bl) { m = bl.m; name = bl.name; air = false; behind = false; if (name !== 'guardBull' && name !== 'brace') fwd = null; }
    this.kit.guarding = false;
    this.kit.rush = this.kit.fall = null;
    this.kit.maul.letGo();
    if (this.chain.kin) this.chain.end();
    this.chain.clearShot();
    if (this.pin || this.stun) this.freeHero();
    this.skyFall = null;
    P.knockDrag = undefined;
    // «Дубина»: тащить — туда, где есть чем бить
    if (name === 'club') { const T = this.clubTarget(P.pos, fwd); fwd = T.dir.negate(); data = { ...data, ...T }; }
    const f = (fwd ? _d.copy(fwd) : _d.subVectors(this.heroC, G.c)).setY(0);
    if (f.lengthSq() < 0.01) f.copy(G.facing);
    f.normalize();
    // pull — завис невысоко над улицей: сдёргивает на землю
    const low = !air && P.pos.y - this.ground(P.pos.x, P.pos.z) < (pull ? 18 : 5);
    // Тащит по улице — туда, где улица свободна
    if (name === 'drag') f.copy(this.skidDir(P.pos, f.clone()).dir);
    // Летит сквозь дома, а не вдоль улицы — если дом почти по пути
    if (name === 'barrage') { const w = this.findWall(P.pos); if (w && w.n.dot(f) > 0.45) f.copy(w.n); }
    const z = m.h[0][3] || 1.7;
    const o = _p.copy(P.pos).addScaledVector(f, -z).clone();
    o.y = low ? this.ground(o.x, o.z) : P.pos.y;
    if (!low && !air) o.y = Math.max(o.y, this.ground(o.x, o.z));
    this.counterT = 0;
    this.struggleN = 0;
    this.duoName = name;
    const one = G.phase === 1 && !m.both, L = m.lead ?? (LEAD[name] || 0);
    // Одной рукой: второй у него в приёме нет — ни ударов ею, ни захватов
    const right = (by) => by !== 'g.armL';
    let mm = one ? { ...m, gp: m.gp.map(([t, p, e]) => [t, this.oneHanded(p), e]), con: m.con?.filter((c) => right(c[2])), hit: m.hit?.filter((h) => right(h[1].by)) } : m;
    // Последний шаг и замах — уже в кадре приёма: камера встаёт до удара, а не после. Рывок ещё спасает
    if (L) {
      const C = m.cam?.[0], g0 = m.g[0];
      mm = { ...mm, g: [[-L, g0[1], g0[2], Math.min(g0[3], z - clamp(G.dist, 2.2, 3.4)), g0[4] || 0, 0.06], ...m.g.map((k, i) => (i ? k : [...k.slice(0, 7).concat(Array(Math.max(0, 7 - k.length)).fill(0)), 'in']))] };
      if (C) mm.cam = [[-L, 2.3, 1.75, z + 2.7, 'g.head', 54], ...m.cam];
    }
    this.lead = L;
    this.duo.start(mm, { o, f: f.clone(), t: -L, blend: L ? 0.1 : blend, data, side: one || behind || m.fixed || name === 'catch' ? 1 : Math.random() < 0.5 ? 1 : -1, camS: m.camS || 0 });
  }

  // Левая за спиной, что бы ни делала правая
  oneHanded(p) {
    let q = oneHand.get(p);
    if (!q) { q = mix(p, Q.HANDBACK); oneHand.set(p, q); }
    return q;
  }

  // Герой бьёт его: оси — от Гронна
  // from — с того места, где герой сейчас; side — в какую сторону; t — с какой секунды
  answer(m, { fwd = null, blend = 0.14, from = false, side = 0, t = 0 } = {}) {
    const P = this.player, G = this.gronn;
    this.kit.guarding = false;
    this.kit.rush = this.kit.fall = null;
    if (this.chain.kin) this.chain.end();
    this.chain.clearShot();
    const f = (fwd ? _d.copy(fwd) : _d.subVectors(P.pos, G.pos)).setY(0);
    if (f.lengthSq() < 0.01) f.copy(G.facing);
    f.normalize();
    const o = G.pos.clone();
    const gy = this.ground(o.x, o.z);
    if (o.y - gy < 6) o.y = gy;
    P.dashT = 0;
    this.counterT = 0;
    this.slowT = 0;
    this.duoName = 'hero';
    if (from) {
      const z = Math.hypot(P.pos.x - o.x, P.pos.z - o.z), h0 = m.h[0];
      m = { ...m, h: [[0, 0, P.pos.y - o.y, Math.max(z, 1.2), h0[4] || 0], ...m.h.slice(1)] };
      blend = 0.1;
    } else blend = clamp(G.dist / 160, blend, 0.26);
    this.duo.start(m, { o, f: f.clone(), blend, t, side: side || (Math.random() < 0.5 ? 1 : -1) });
  }

  // Удар партитуры пришёл: урон, звук, вспышка, толчок тела и камеры
  duoHit(H, p, d, duo) {
    const W = this.world, G = this.gronn, fx = this.fx, hero = H.at[0] === 'h', k = H.k ?? 0.7;
    const body = hero ? this.heroBody : G;
    if (H.dmg) { if (hero) this.dmgHero(H.dmg); else G.damage(H.dmg, p, d, 'duo'); }
    const R = hero ? this.hr : this.gr, part = /jaw|face|head|crown|nape/.test(H.at) ? 'head' : 'body';
    if (H.soft !== 'none') R.impact(d, k * (hero ? 1 : 0.75), part);
    // Отдача и в том, кто бил: масса дошла до кулака
    if (H.by) (H.by[0] === 'h' ? this.hr : this.gr).buzz = 0.4 * k;
    if (H.soft === 'none') return;
    if (H.soft === 'grab') { fx.play('hit1', { gain: 0.6, pos: p, rate: 0.8 }); fx.play('swing', { gain: 0.5, pos: p, rate: 0.7 }); this.dir.push(d, 0.5); return; }
    if (H.soft === 'clash') { fx.play('clash', { gain: 0.8, pos: p, rate: 0.8 }); W.sparks.burst(p, 12, { size: [0.15, 0.4], speed: 11, life: [0.1, 0.3], color: 0xffe6c0 }); fx.wind(p, d, 6, 0.35); fx.crashZoom(7, 0.2); return; }
    if (H.soft === 'guard') {
      // В руки: гул по костям, пыль из-под ног — и ни капли крови
      fx.play('clash', { gain: 0.55 + 0.35 * k, pos: p, rate: 0.62 });
      fx.play('hit1', { gain: 0.8 * k, pos: p, rate: 0.62 });
      W.sparks.burst(p, Math.round(6 + 10 * k), { size: [0.1, 0.4], speed: 13, life: [0.1, 0.28], color: 0xffe6c0 });
      W.effects.air?.(p.clone(), { type: 'shell', radius: 9 + 12 * k, life: 0.35, amp: 0.03 });
      fx.wind(p, d, 7, 0.35);
      this.dir.push(d, 0.8 * k);
      if (H.ground) this.breakGround(p, H.ground, k);
      return;
    }
    if (H.soft === 'break') {
      fx.play('clash', { gain: 1, pos: p, rate: 0.45 }); fx.play('titanTear', { gain: 0.5, pos: p, rate: 1.1 }); fx.play('slam', { gain: 0.5, pos: p });
      W.sparks.burst(p, 26, { size: [0.15, 0.6], speed: 20, life: [0.12, 0.4], color: 0xffd8a0 });
      fx.wind(p, d, 12, 0.45);
      this.dir.push(d, 1.2);
      return;
    }
    if (H.soft === 'parry' || H.soft === 'catch') {
      const c = H.soft === 'catch';
      fx.play('clash', { gain: 1, pos: p, rate: c ? 0.4 : 0.95 }); fx.play('hit1', { gain: 1, pos: p, rate: c ? 0.45 : 1.25 });
      W.sparks.burst(p, 22, { size: [0.12, 0.5], speed: 18, life: [0.12, 0.34], color: 0xfff0d0 });
      W.effects.air?.(p.clone(), { type: 'shell', radius: c ? 46 : 20, life: c ? 0.8 : 0.4, amp: 0.05 });
      if (c) fx.play('bigBoom', { gain: 0.5, pos: p });
      fx.crashZoom(c ? 9 : 6, 0.25);
      this.dir.push(d, 0.7);
      if (H.ground) this.breakGround(p, H.ground, 0.8);
      return;
    }
    if (H.soft === 'bone') { fx.play('hit1', { gain: 0.8, pos: p, rate: 1.35 }); fx.play('titanTear', { gain: 0.35, pos: p }); this.dir.push(d, 0.6); return; }
    if (H.soft === 'gong') { W.effects.air?.(p.clone(), { type: 'shell', radius: 26, life: 0.5, amp: 0.05 }); fx.play('clash', { gain: 1, pos: p, rate: 0.55 }); }
    this.dir.push(d, k);
    fx.thud(k, p.clone());
    fx.blow(p.clone(), d.clone(), k, H.stop ?? 0.08, H.at, H.bl ?? heavyBlow(H));
    if (k >= 0.98) W.effects.impactFrame?.();
    if (H.ground) this.breakGround(p, H.ground, k);
    if (H.wall) this.wallHit(p, d, H.wall);
    if (H.bone) { fx.play('titanTear', { gain: 0.7, pos: p, rate: 1.2 }); fx.play('hit1', { gain: 1, pos: p, rate: 1.5 }); }
    if (hero && k > 0.92) this.hurtK = Math.min(1, this.hurtK + 0.25);
  }

  // ---------------------------------------------------------------- стена: ближайший фасад и сколько вдоль него бежать
  // { n — к стене, D — сколько до неё, t — вдоль, run — длина } или null
  findWall(p, sideOnly = false) {
    const city = this.world.city, y = this.ground(p.x, p.z) + 2.4, q = new THREE.Vector3();
    let best = null, score = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let s = 1, seg = null;
      for (; s < 32 && !seg; s++) seg = city.segAt(q.set(p.x + dx * s, y, p.z + dz * s));
      if (!seg) continue;
      const D = dx ? Math.abs(seg.x - dx * seg.w / 2 - p.x) : Math.abs(seg.z - dz * seg.d / 2 - p.z), n = new THREE.Vector3(dx, 0, dz);
      for (const sg of sideOnly ? [1] : [1, -1]) {
        const t = new THREE.Vector3().crossVectors(UP, n).multiplyScalar(sg);
        let run = 0;
        for (let a = 0; a <= 66; a += 3) {
          q.copy(p).addScaledVector(n, D + 0.5).addScaledVector(t, a).setY(y);
          if (!city.segAt(q)) { if (a - run > 9) break; continue; }
          if (city.segAt(q.addScaledVector(n, -2.6), 0.5)) break;
          run = a;
        }
        const k = run - D * 0.7 + (sg > 0 ? 6 : 0);
        if (run >= 27 && k > score) { score = k; best = { n, D, t, run, side: sg }; }
      }
    }
    return best;
  }

  // Телом в стену: дыра, стекло, куски
  wallHit(p, dir, size) {
    const W = this.world, city = W.city, seg = city.segAt(_p.copy(p).addScaledVector(dir, 0.8), 0.8);
    if (!seg) return false;
    const at = city.closestPoint(seg, _p.copy(p).addScaledVector(dir, -1), new THREE.Vector3()), n = city.faceNormal(seg, at);
    W.effects.wallDecal(at, n, size, seg.index);
    city.spawnGlass(at, n, 14 + size * 3, 9 + size, size * 0.35);
    if (size > 5) city.shatterWindows(seg, at, dir);
    this.gore.chunks(at, n, Math.round(size * 2.4), 7 + size, 0.7);
    W.dust.burst(at, Math.round(6 + size), { size: [0.6, 2 + size * 0.35], speed: 7 + size, life: [0.5, 1.6], dir: n.clone(), color: 0xb5aa9b });
    W.audio?.glass?.(0.5, at.clone());
    this.fx.play('hit1', { gain: 0.8, pos: at, rate: 0.7 });
    W.audio?.crumble?.(0.4, 'concrete', at.clone());
    return true;
  }

  // «Тёрка»: стена рядом — разворот вдоль неё
  grindOn(d) {
    const w = d.data.W, P = this.player;
    // Ось бега — в полутора метрах от фасада
    const o = d.data.at0.clone().addScaledVector(w.n, w.D - 1.44);
    o.y = this.ground(o.x, o.z);
    P.knockT = 0;
    this.duo.start(B.grind, { o, f: w.t.clone(), blend: 0.16, side: w.side, camS: w.side, data: { W: w } });
  }

  // Лицом по фасаду: борозда, стёкла, искры и красный след
  grindStep(d, V, dt) {
    const W = this.world, w = d.data.W;
    d.vel.copy(d.f).multiplyScalar(V);
    d.o.addScaledVector(d.f, V * dt);
    d.o.y = this.ground(d.o.x, d.o.z);
    d.point('h.face', _p);
    const at = _p.clone().addScaledVector(w.n, 0.1);
    W.sparks.burst(at, 2, { size: [0.05, 0.22], speed: 14, life: [0.1, 0.35], color: 0xffc890, dir: _v.copy(d.f).multiplyScalar(-0.8).clone() });
    d.data.b = (d.data.b || 0) + V * dt;
    if (d.data.b > 3.4) { d.data.b = 0; if (this.wallHit(at, w.n, 3 + Math.random() * 1.6)) { this.dmgHero(2); this.dir.push(_v.copy(w.n).negate(), 0.25); } }
  }

  // Асфальт под ударом
  breakGround(p, r, k, ring = r * 4) {
    const W = this.world, at = p.clone();
    at.y = W.city.groundHeightAt(p.x, p.z, p.y + 1.5);
    if (p.y - at.y > 5) return;
    W.effects.crater(at, r);
    W.effects.shockwave(at.clone().setY(at.y + 0.4), { type: 'ring', radius: ring, life: 0.7, opacity: 0.3 });
    W.effects.air?.(at.clone().setY(at.y + 0.6), { type: 'flat', radius: ring * 1.2, life: 0.8, amp: 0.02 });
    W.dust.burst(_p.copy(at).setY(at.y + 0.4), Math.round(12 + r * 2.4), { size: [1.5, 3 + r * 0.6], speed: 10 + r * 1.5, life: [0.8, 2.4], flat: true });
    W.debris.explode(at.clone(), Math.round(3 + r * 0.9), 10 + r * 2.2);
    if (at.y < 700) {
      this.gore.heave(at, r, k);
      this.gore.chunks(at, null, Math.round(5 + r * 2.4), 8 + r * 1.5, 0.6 + r * 0.055);
    }
    if (r > 6) W.impact?.(at.clone(), r * 1.6, 20 + r * 4);
    this.fx.play(r > 7 ? 'slam' : 'hit1', { gain: 0.6 + 0.4 * k, pos: at, rate: r > 7 ? 1 : 0.6 });
    W.audio?.crumble?.(0.35 * k, 'concrete', at.clone());
  }

  dmgHero(n) {
    if (this.sceneOn && !this.fightOn) return;
    // К концу бьёт тяжелее
    n *= [1, 1, 1.12, 1.25][this.gronn.phase] || 1;
    this.heroHP = Math.max(0, this.heroHP - n * (this.losses > 1 ? 0.75 : 1));
    this.lastHurtAny = this.lastHurt = this.time;
    // Красное по краям кадра — по тяжести удара, а не от каждого
    this.hurtK = Math.min(1, this.hurtK + clamp(n / 60, 0.03, 0.45));
    if (this.trade) this.heroHP = Math.max(this.heroHP, 20);
    // Сидит сверху и бьёт в лицо: до последнего удара у игрока есть миг поймать кулак
    if (this.duo.on && this.duoName === 'anvil' && this.duo.t < 2.1) this.heroHP = Math.max(this.heroHP, 12);
    if (this.heroHP <= 0) this.heroDown = true;
  }

  // Герой улетел: дальше — физика. how 'juggle' — Гронн может догнать его в воздухе
  fling(dir, speed, d, how = '') {
    const P = this.player, G = this.gronn;
    const v = Array.isArray(dir) ? d.dirOf(dir, new THREE.Vector3()) : dir.clone().normalize();
    this.arenaDir(v, 0.45);
    P.pos.y = Math.max(P.pos.y, this.ground(P.pos.x, P.pos.z) + 0.4);
    P.vel.copy(v).multiplyScalar(speed);
    P.knockT = clamp(speed / 420, 0.55, 1.15);
    P.grounded = P.falling = P.slamming = false;
    P.dashT = P.charge = 0;
    P.punchT = -1;
    P.lockDir = null;
    P.dashCd = 0;
    this.assistT = 0;
    this.fx.hurl(this.heroC.clone(), v.clone(), clamp(speed / 450, 0.3, 1), this.heroBody);
    this.fx.play('rush', { gain: 0.6, pos: this.heroC });
    // Не даёт выдохнуть: идёт следом
    G.go('neutral');
    G.thinkT = [0, 0.55, 0.25, 0.1][G.phase];
    G.cd.rest = 0;
    if (how === 'juggle' && G.phase >= 2 && Math.random() < (G.phase === 3 ? 0.8 : 0.45)) G.startJuggle();
  }

  // Герой вбит в землю и лежит
  pinDown(t, d, face = false) {
    const P = this.player, G = this.gronn;
    if (this.bledT > 0) this.gore.splat(d.point('h.head', _p), 0.9 + Math.random() * 0.5);
    const f = d.f.clone();
    P.pos.y = this.ground(P.pos.x, P.pos.z);
    G.go('recover');
    G.recoverT = 0.12;
    G.thinkT = 0;
    if (this.heroDown) return;
    this.pinHero(t, f);
    P.downK = 1;
    P.poseQ.copy(P.quat);
    if (face && this.pin) this.pin.lieQ.copy(this.pin.upQ).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), 1.5));
    this.pinFace = face;
  }

  // Гронн улетел
  throwG(dir, speed, d) {
    const G = this.gronn, v = d.dirOf(dir, new THREE.Vector3());
    this.arenaDir(v, 0.45);
    if (G.pos.y < G.groundY + 0.4) G.pos.y = G.groundY + 0.4;
    G.go('knock');
    G.launch(v, speed / 0.6, 0.8);
    this.fx.hurl(G.c.clone(), v.clone(), 1, G);
    this.player.knockT = 0;
  }

  // Далеко, сквозь дома. show — камера летит за ним
  hurlG(dir, d, { L = 180, show = false, hard = false } = {}) {
    const G = this.gronn, v = d.dirOf(dir, new THREE.Vector3());
    this.arenaDir(v, 0.45);
    if (G.pos.y - this.ground(G.pos.x, G.pos.z) > 60 || G.pos.y > 900) { this.throwG(dir, 1200, d); return; }
    const A = this.hurlPath(G.pos, v, L, hard);
    G.hurled(A.d, A.L, A.y, hard);
    G.move(1 / 120);
    this.fx.hurl(G.c.clone(), A.d.clone(), 1, G);
    this.player.knockT = 0;
    if (show && !this.sceneOn && !this.trade) this.tailOn();
  }

  // Куда лететь: ближе к удару, но туда, где по пути дома, а в конце — место, чтобы упасть
  // hard — пашет дальше: место нужно и за полсотни метров от падения, а не в море
  hurlPath(p, v, L, hard = false) {
    const city = this.world.city, q = new THREE.Vector3(), hits = [], base = v.clone().setY(0), clear = (r) => !city.sphereQuery(q, r, hits).some((b) => b.alive);
    if (base.lengthSq() < 0.01) base.copy(this.gronn.facing).negate();
    base.normalize();
    let best = null, score = -1e9;
    for (let i = 0; i < 17; i++) {
      const a = Math.ceil(i / 2) * 0.16 * (i % 2 ? 1 : -1), d = base.clone().applyAxisAngle(UP, a), seen = new Set(), marks = [];
      for (let s = 9; s < L * 1.36; s += 6) {
        q.copy(p).addScaledVector(d, s);
        q.y = this.ground(q.x, q.z) + 5;
        const b = city.segAt(q, 1.2);
        if (b && b.alive && !seen.has(b.b)) { seen.add(b.b); marks.push(s); }
      }
      for (const k of [1, 1.08, 0.92, 1.16, 0.84, 1.24, 0.76, 1.32]) {
        const l = L * k;
        q.copy(p).addScaledVector(d, l + 16);
        const y = this.ground(q.x, q.z);
        q.y = y + 4;
        let bad = inRiver(q.x, q.z) ? 3 : 0;
        if (!clear(4)) bad += 1.5;
        q.addScaledVector(d, -16);
        const y1 = this.ground(q.x, q.z);
        q.y = y1 + 4;
        if (!clear(4)) bad += 3;
        if (inRiver(q.x, q.z)) bad += 3;
        if (hard) {
          if (q.x > coastX(q.z) - 70) bad += 9;
          q.addScaledVector(d, 42);
          q.y = this.ground(q.x, q.z) + 4;
          if (!clear(4)) bad += 1;
        }
        const n = marks.filter((s) => s < l - 5).length, s = Math.min(n, 4) + (n ? 1.2 : 0) - Math.abs(a) * 1.5 - Math.abs(k - 1) * 1.2 - bad - Math.abs(y1 - p.y) * 0.02;
        if (s > score) { score = s; best = { d, L: l, y: y1, n }; }
      }
    }
    return best;
  }

  // Камера вдогонку: за спиной летящего, сквозь пробитые дома, до борозды. ЛКМ, рывок и полёт возвращают к герою
  tailOn() {
    const cam = this.camera, G = this.gronn, look = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    this.tail = {
      t: 0, end: 0, side: this.duo.camS || 1, p0: cam.position.clone(), l0: look.multiplyScalar(Math.max(5, cam.position.distanceTo(G.c))).add(cam.position), f0: cam.fov,
      d: G.far.d.clone(), at: G.c.clone(), in: 1, hard: G.far.hard,
      // Сорвало с кулака: камера заходит герою за плечо — видно, как его уносит по улице, — и только потом срывается следом
      hold: G.far.hard ? 0.34 : 0, go: G.far.hard ? 0.18 : G.far.L / G.far.T > 300 ? 0.2 : 0.34, shot: { pos: cam.position.clone(), look: new THREE.Vector3(), fov: cam.fov, roll: 0 },
    };
    this.tail.shot.look.copy(this.tail.l0);
    if (G.far.hard) {
      const T = this.tail, h = this.player.pos, back = (z, x) => new THREE.Vector3().crossVectors(UP, T.d).normalize().multiplyScalar(x * T.side).addScaledVector(T.d, -z).add(h).setY(h.y + 1.5);
      T.p1 = [[3.6, 1.35], [2.4, 1.2], [1.4, 1.5]].map((q) => back(...q)).find((q) => !this.world.city.segAt(q, 0.6)) || T.p0;
      T.l1 = h.clone().addScaledVector(T.d, 16).setY(h.y + 2.4);
      T.p2 = new THREE.Vector3(); T.l2 = new THREE.Vector3();
    }
    this.dir.scene = this.tail.shot;
    this.dir.cut();
  }

  tailTick(rdt, input) {
    const T = this.tail, G = this.gronn, S = T.shot, city = this.world.city;
    if (this.dir.scene !== S) { this.tail = null; return; }
    T.t += rdt;
    if (G.state === 'hurled') T.at.copy(G.c); else { T.at.lerp(G.root.position, 1 - Math.exp(-8 * rdt)); T.end += rdt; }
    // Дожимал ЛКМ — отлёт всё равно виден
    const skip = T.t > 0.3 && ((input.punch && (!T.hard || T.t > 0.95)) || input.dash || (input.boost && input.moveZ > 0));
    if (skip || T.end > 0.6 || this.heroDown || this.duo.on || !G.alive || T.t > 5) { this.tailOff(); return; }
    // Летит — камера за ним; падает — обгоняет и смотрит назад: борозда, а за ней пробитые дома
    const k = smoothstep(T.hold, T.hold + T.go, T.t), A = G.far, late = !A || A.sk || A.t > A.T * 0.82;
    T.near = (T.near ?? 0) + ((late ? 1 : 0) - (T.near ?? 0)) * (1 - Math.exp(-(late ? 4.2 : 1) * rdt));
    const n = T.near, a = lerp(0.3, 2.35, n), far = T.hard ? 1 - smoothstep(T.hold + 0.1, T.hold + T.go + 0.2, T.t) : 0, r = lerp(6 + 9 * far, 6.2, n), up = lerp(0.9, 1.5, n);
    _r.crossVectors(UP, T.d).normalize();
    const put = (R, u) => _p.copy(T.at).addScaledVector(T.d, -Math.cos(a) * R).addScaledVector(_r, Math.sin(a) * R * T.side).addScaledVector(UP, u);
    // Внутри дома — ближе к пробитой дыре
    const tight = put(r, up).y < 700 && city.segAt(_p, 0.6);
    T.in += ((tight ? 0.45 : 1) - T.in) * (1 - Math.exp(-(tight ? 26 : 5) * rdt));
    put(r * T.in, up * T.in);
    _p.y = Math.max(_p.y, this.ground(_p.x, _p.z) + 0.5);
    let p0 = T.p0, l0 = T.l0, f0 = T.f0;
    if (T.p1) {
      const w = 1 - (1 - Math.min(1, T.t / 0.13)) ** 3;
      p0 = T.p2.lerpVectors(T.p0, T.p1, w); l0 = T.l2.lerpVectors(T.l0, T.l1, w); f0 = lerp(T.f0, 70, w);
    }
    S.pos.lerpVectors(p0, _p, k);
    S.look.lerpVectors(l0, _v.copy(T.at).addScaledVector(T.d, lerp(1.6, -0.6, n)), smoothstep(T.hold, T.hold + T.go * 0.76, T.t));
    S.fov = lerp(f0, lerp(62 + 16 * far, 48, n), k);
    S.roll = 0.04 * T.side * (1 - n) * k;
  }

  tailOff() {
    if (this.dir.scene === this.tail?.shot) { this.dir.scene = null; this.dir.cut(); this.aimCam(this.gronn.c); }
    this.tail = null;
  }

  stunG(t) {
    const G = this.gronn;
    G.go('stun');
    G.stunT = t;
  }

  downG(t) { this.gronn.layDown(t); }

  // Брошен с неба
  skyThrow(d, dmg = 42) {
    const P = this.player, G = this.gronn;
    _d.copy(d.f).multiplyScalar(0.12).setY(-1).normalize();
    P.vel.copy(_d).multiplyScalar(dmg > 30 ? 620 : 380);
    P.knockT = 1;
    P.grounded = P.falling = false;
    P.dashCd = 0;
    this.fx.hurl(this.heroC.clone(), _d.clone(), 1, this.heroBody);
    this.startSkyFall(dmg);
    G.go('dive');
    G.grounded = false;
    G.vel.copy(_d).multiplyScalar(dmg > 30 ? 460 : 240);
  }

  // Тащит (верхом или за горло): оси едут по земле, асфальт рвётся. V < 0 — в сторону Гронна
  // dmg — сколько стоит герою каждая борозда
  dragStep(d, V, dt, dmg = 1) {
    const W = this.world, a = _v2.copy(d.o);
    d.vel.copy(d.f).multiplyScalar(V);
    d.o.addScaledVector(d.f, V * dt);
    d.o.y = this.ground(d.o.x, d.o.z);
    const at = _p.copy(V > 0 ? this.player.pos : this.gronn.pos).clone();
    at.y = d.o.y;
    if (at.y < 700) this.chain.ram(a.clone().setY(a.y + 1.2), _v.copy(d.o).addScaledVector(d.f, Math.sign(V) * 2.4).setY(d.o.y + 1.2).clone(), Math.abs(V) * 2);
    d.data.fur = (d.data.fur || 0) + Math.abs(V) * dt;
    W.sparks.burst(at.clone().setY(at.y + 0.2), 3, { size: [0.1, 0.5], speed: 24, life: [0.15, 0.5], color: 0xffc080, dir: _v.copy(d.f).multiplyScalar(-Math.sign(V)).setY(0.5).normalize().clone() });
    if (d.data.fur < 4) return;
    d.data.fur = 0;
    this.fx.furrow(at, Math.abs(V) * 2.2);
    this.gore.chunks(at, _v.copy(d.f).multiplyScalar(-Math.sign(V) * 0.4), 5, 12, 0.8);
    W.dust.burst(at.clone().setY(at.y + 0.4), 3, { size: [1.5, 4.5], speed: 9, life: [0.8, 2], flat: true });
    if (V > 0 && this.fightOn && dmg) this.dmgHero(dmg);
    if (Math.random() < 0.4) W.audio?.crumble?.(0.35, 'concrete', at.clone());
  }

  // Чем ударить: ближайшая машина на свободной улице, иначе стена, иначе — куда дальше бежать
  // lie — куда лежит герой: бежит, не разворачивая его поперёк, если есть куда
  clubTarget(p, lie = null) {
    let best = null, score = 1e9;
    const turn = (dir) => (lie ? 1 + 1.4 * (1 + dir.dot(lie)) : 1);
    for (const car of this.world.traffic?.cars || []) {
      if (car.state === 'none' || car.state === 'held' || Math.abs(car.pos.y - p.y) > 3) continue;
      const d = Math.hypot(car.pos.x - p.x, car.pos.z - p.z);
      if (d < 18 || d > 58) continue;
      const dir = new THREE.Vector3(car.pos.x - p.x, 0, car.pos.z - p.z).normalize(), s = d * turn(dir);
      if (s > score) continue;
      if (this.lane(p, dir, d - 6, 2.4) < d - 14) continue;
      score = s; best = { dir, run: d - 3.2, car };
    }
    if (best) { this.holdTraffic(best.car.pos, 30); return best; }
    // Стена: ближайшая, до которой есть разбег. Гронн встаёт к ней так, чтобы герой в вытянутой руке достал
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), L = this.lane(p, dir, 60, 1.6), s = L * turn(dir);
      if (L < 18 || L > 52 || s > score) continue;
      score = s; best = { dir, run: L - 1.6 };
    }
    if (best) return best;
    const S = this.skidDir(p, this.gronn.facing.clone());
    return { dir: S.dir.clone(), run: clamp(S.run - 4, 14, 46) };
  }

  // Тащит героя за ногу за собой: борозда — под ним
  towStep(d, s, dt) {
    const W = this.world, a = _v2.copy(d.o).clone();
    d.vel.copy(d.f).multiplyScalar(-s / dt);
    d.o.addScaledVector(d.f, -s);
    d.o.y = this.ground(d.o.x, d.o.z);
    d.point('h.back', _p);
    const at = _p.clone().setY(this.ground(_p.x, _p.z));
    if (at.y < 700) this.chain.ram(a.setY(a.y + 1.4), _v.copy(d.o).addScaledVector(d.f, -2).setY(d.o.y + 1.4).clone(), 80);
    W.sparks.burst(at.clone().setY(at.y + 0.2), 2, { size: [0.1, 0.4], speed: 14, life: [0.15, 0.45], color: 0xffc080, dir: _v.copy(d.f).setY(0.5).normalize().clone() });
    d.data.fur = (d.data.fur || 0) + s;
    if (d.data.fur < 2.6) return;
    d.data.fur = 0;
    this.fx.furrow(at, 60);
    this.gore.chunks(at, _v.copy(d.f).multiplyScalar(0.4), 5, 10, 0.7);
    this.dmgHero(0.8);
  }

  // Герой в его руке задел что-то: машину, фонарь, дерево, стену. n — какой это по счёту взмах
  clubHit(d, n) {
    const W = this.world, city = W.city, at = d.point('h.chest', _p).clone(), v = new THREE.Vector3();
    // Куда летит тело: по касательной к его руке
    v.subVectors(at, this.gronn.c).setY(0).normalize();
    const out = v.clone();
    v.set(v.z, 0, -v.x).multiplyScalar(n < 2 ? 1 : -1);
    const fly = v.clone().multiplyScalar(34);
    let any = false;
    const car = d.data.car;
    if (car && car.state !== 'none' && car.pos.distanceTo(at) < 9) { car.pos.distanceTo(at) < 9 && W.traffic.hit(car.pos.clone(), 1.5, fly, 260); any = true; d.data.car = null; }
    if (W.traffic?.hit(at, 3, fly, 90)) any = true;
    if (W.props?.hit(at, 3, fly, 90)) any = true;
    if (W.trees?.hit(at, 3, fly)) any = true;
    const seg = city.segAt(at, 2.4);
    if (seg) { const cp = city.closestPoint(seg, at, new THREE.Vector3()); this.wallHit(cp.clone().addScaledVector(out, -0.6), out.clone(), 9); any = true; }
    W.impact?.(at.clone(), 6, 30);
    this.fx.play('swing', { gain: 1, pos: at, rate: 0.6 });
    this.fx.wind(at.clone(), v.clone(), 8, 0.3);
    if (!any) return;
    this.dmgHero(6);
    this.fx.play('hit1', { gain: 1, pos: at, rate: 0.7 }); this.fx.play('slam', { gain: 0.6, pos: at });
    this.duo.stopT = Math.max(this.duo.stopT, 0.09);
    this.hr.impact(v, 0.9, 'body');
    this.dir.push(v, 0.9);
    W.sparks.burst(at, 18, { size: [0.15, 0.6], speed: 20, life: [0.15, 0.45], color: 0xffd8a0 });
  }

  // Кольцо трещин и вздыбленных плит вокруг удара
  crackRing(c, R, n, size) {
    const W = this.world;
    for (let i = 0; i < n; i++) {
      const a = (i + Math.random() * 0.7) / n * Math.PI * 2, r = R * (0.85 + Math.random() * 0.3), p = new THREE.Vector3(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
      p.y = this.ground(p.x, p.z);
      if (Math.abs(p.y - c.y) > 2.5) continue;
      W.effects.crater(p.clone(), size);
      this.gore.heave(p.clone(), size, 0.7);
      this.gore.chunks(p.clone(), null, 4, 9, 0.8);
      W.dust.burst(p.clone().setY(p.y + 0.3), 2, { size: [1.5, 4], speed: 6, life: [0.6, 1.8], flat: true });
    }
    this.fx.play('hit1', { gain: 0.7, pos: c.clone(), rate: 0.5 });
  }

  // Несёт на плече сквозь дома
  carryStep(d, V, dt) {
    const a = _v2.copy(this.heroC).clone(), gy0 = d.o.y;
    d.vel.copy(d.f).multiplyScalar(V);
    d.o.addScaledVector(d.f, V * dt);
    const gy = this.ground(d.o.x, d.o.z);
    // С высоты — вниз, к улице; по земле — вровень с ней
    d.o.y = gy0 - gy > 0.5 ? Math.max(gy, gy0 - V * 0.75 * dt) : gy;
    // Падают вместе — и взгляд камеры падает с ними
    if (dt > 0) d.vel.y = clamp((d.o.y - gy0) / dt, -400, 400);
    const b = a.clone().addScaledVector(d.f, V * dt + 2.5);
    b.y += d.o.y - gy0;
    if (Math.min(a.y, b.y) < 700) this.chain.ram(a, b, V);
    d.data.fur = (d.data.fur || 0) + V * dt;
    if (d.data.fur > 6 && d.o.y - gy < 1) { d.data.fur = 0; this.fx.furrow(_p.copy(d.o).clone(), V); }
  }

  // Звон в ушах: всё глохнет и возвращается
  deafen(t) {
    this.deafT = t;
    const A = this.world.audio, m = A?.muffle;
    if (m) m.frequency.setTargetAtTime(t > 0 ? 420 : 20000, A.ctx.currentTime, t > 0 ? 0.02 : 0.5);
  }

  // ---------------------------------------------------------------- урон герою
  // knock — вектор скорости отброса (или null), cont — непрерывный урон
  hurtHero(amount, knock, cont = false, minGap = 0.12) {
    if (!this.active || this.ended || this.heroDown || !this.fightOn || this.finale.on) return;
    const P = this.player, W = this.world;
    if (this.duo.on || (P.driven === this.chain.driven && this.chain.safe)) return;
    if (!cont && this.time - this.lastHurt < minGap) return;
    if (this.kit.guarding && this.kit.soak(amount)) { if (!cont) this.lastHurt = this.time; return; }
    if (this.kit.guarding) this.kit.guardOff();
    // Дом в руках прикрывает и держит на месте: задело — больно, но из рук его не выбьет
    if (this.kit.maul.on && this.kit.maul.mode !== 'fly') knock = null;
    if (knock) this.kit.free();
    this.heroHP = Math.max(0, this.heroHP - amount);
    this.lastHurtAny = this.time;
    this.hurtK = Math.min(1, this.hurtK + (cont ? amount * 0.04 : 0.55));
    if (!cont) {
      this.lastHurt = this.time;
      reelHit(P.reel, clamp(amount / 14, 0.4, 1), -1);
      W.effects.impactFX(0.6, null, 0.08, 6);
      if (knock) this.dir.push(_v.copy(knock).normalize(), 0.8);
    }
    if (knock && this.chain.kin && !this.chain.safe) this.chain.end();
    if (knock && !this.chain.active) {
      if (P.driven === this.pinDrive || P.driven === this.stunDrive) this.freeHero();
      const sp = knock.length();
      if (sp > 100) this.arenaDir(knock);
      P.vel.copy(knock);
      P.knockT = clamp(sp / 420, 0.5, 1.1);
      P.grounded = false;
      P.falling = false;
      P.slamming = false;
      P.dashT = 0;
      P.charge = 0;
      P.punchT = -1;
      P.lockDir = null;
      this.assistT = 0;
    }
    if (this.heroHP <= 0) this.heroDown = true;
  }

  // Сильные удары тянут бой к домам: в чистом поле и за облаками ломать нечего
  arenaDir(dir, k = 0.8) {
    const p = this.heroC, r = Math.hypot(p.x, p.z);
    if (p.y > 2000 || spaceK(p.y) > 0) return dir;
    const up = p.y - this.ground(p.x, p.z);
    if (up > 90 && dir.y > -0.5) dir.setY(lerp(dir.y, -0.5, clamp((up - 90) / (CEIL - 90), 0, 1))).normalize();
    if (r < ARENA_R) return dir;
    _r.set(-p.x, 0, -p.z).normalize();
    return dir.addScaledVector(_r, clamp((r - ARENA_R) / 800, 0, 1) * k).normalize();
  }

  // ---------------------------------------------------------------- герой на земле, оглушён, падает с неба
  // Вбит в асфальт: лежит; рывок — откатиться в сторону (уже через долю секунды)
  pinHero(t, faceDir = null) {
    const P = this.player;
    if (this.heroDown) return;
    if (this.chain.kin) this.chain.end();
    if (this.stun) this.freeHero();
    const face = new THREE.Vector3();
    if (faceDir) face.copy(faceDir).setY(0).negate();
    else face.set(-P.vel.x, 0, -P.vel.z);
    if (face.lengthSq() < 0.01) face.copy(P.facing);
    face.normalize();
    const upQ = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(face.x, face.z));
    const lieQ = upQ.clone().multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -Math.PI / 2 * 0.98));
    P.knockT = 0;
    P.knockDrag = undefined;
    P.vel.set(0, 0, 0);
    P.poseQ = P.quat.clone();
    P.driven = this.pinDrive;
    P.punchT = -1;
    P.charge = 0;
    this.skyFall = null;
    this.pin = { t: 0, len: t, phase: 'lie', face, upQ, lieQ, q0: new THREE.Quaternion() };
    this.pinFace = false;
  }

  pinTick(dt, input) {
    const F = this.pin, P = this.player, rdt = this.realDt;
    if (!F) { P.driven = null; P.poseQ = null; P.downK = 0; return; }
    F.t += rdt;
    P.vel.set(0, 0, 0);
    P.knockT = 0;
    P.grounded = true;
    P.falling = false;
    this.chain.keepAbove(P);
    P.pos.y = P.groundY;
    if (F.phase === 'lie') {
      this.hr.hold(this.pinFace ? Q.H_FACEDOWN : Q.H_BACKDOWN, { rate: 10 });
      P.poseQ.slerp(F.lieQ, 1 - Math.exp(-12 * rdt));
      P.downK = Math.min(1, P.downK + rdt / 0.2);
      // Откатиться: рывок в сторону
      if (input.dash && F.t > 0.3 && this.fightOn && !this.heroDown) {
        _r.crossVectors(F.face, UP).normalize().multiplyScalar(Math.random() < 0.5 ? -1 : 1);
        this.freeHero();
        P.vel.copy(_r).multiplyScalar(44).addScaledVector(UP, 8);
        P.grounded = false;
        P.dashT = 0.3;
        this.fx.play('swing', { gain: 0.6 });
        return;
      }
      if (F.t < F.len) return;
      F.phase = 'rise';
      this.hr.hold(Q.H_KNEEL, { rate: 9 });
      F.t = 0;
      F.q0.copy(P.poseQ);
      P.landT = 0.9;
    }
    const u = smoothstep(0, 1, F.t / 0.55);
    P.poseQ.copy(F.q0).slerp(F.upQ, u);
    P.downK = 1 - u;
    if (F.t >= 0.55) this.freeHero();
  }

  endPin() { if (this.pin) this.freeHero(); }

  // Звон в ушах после «Гонга»: миг висит, не слушается
  stunHero(t) {
    const P = this.player;
    if (this.heroDown || P.captured) return;
    if (this.chain.kin) this.chain.end();
    if (this.pin) this.freeHero();
    this.stun = { t: 0, len: t };
    P.driven = this.stunDrive;
    P.punchT = -1;
    P.charge = 0;
    P.dashT = 0;
    P.knockT = 0;
    reelHit(P.reel, 1, 2);
  }

  stunTick(dt) {
    const S = this.stun, P = this.player, rdt = this.realDt;
    if (!S) { P.driven = null; return; }
    S.t += rdt;
    P.vel.multiplyScalar(Math.exp(-6 * rdt));
    P.pos.addScaledVector(P.vel, dt);
    if (P.pos.y < P.groundY) { P.pos.y = P.groundY; P.grounded = true; }
    if (Math.random() < rdt * 4) reelHit(P.reel, 0.4, Math.floor(Math.random() * 3));
    if (S.t >= S.len) this.freeHero();
  }

  freeHero() {
    const P = this.player, F = this.pin;
    if (P.driven === this.pinDrive) {
      P.driven = null;
      P.poseQ = null;
      if (F) { P.quat.copy(F.upQ); P.facing.copy(F.face); }
    }
    if (P.driven === this.stunDrive) P.driven = null;
    if (F && !this.duo.on) this.hr.release(0.25);
    this.pin = null;
    this.stun = null;
    P.downK = 0;
  }

  // Брошен с неба: летит до земли, пока не выйдет рывком
  startSkyFall(dmg) {
    this.skyFall = { dmg, t: 0 };
    this.player.knockDrag = 0.05;
  }

  skyFallPre() {
    const P = this.player, F = this.skyFall;
    if (P.knockT <= 0 && F.t > 0.1) { this.skyFall = null; P.knockDrag = undefined; return; }
    P.knockT = Math.max(P.knockT, 0.3);
  }

  skyFallTick(realDt) {
    const P = this.player, F = this.skyFall, W = this.world;
    F.t += realDt;
    if (P.pos.y - P.groundY > 2.5 && F.t < 12) return;
    this.skyFall = null;
    P.knockDrag = undefined;
    if (F.t >= 12) return;
    const p = P.pos.clone();
    p.y = P.groundY;
    W.effects.crater(p, 18);
    W.effects.shockwave(p.clone().setY(p.y + 0.5), { type: 'ring', radius: 60, life: 1, opacity: 0.35 });
    W.effects.air?.(p.clone().setY(p.y + 1), { type: 'shell', radius: 30, life: 0.6, amp: 0.03 });
    W.dust.burst(_p.copy(p).setY(p.y + 0.5), 60, { size: [5, 16], speed: 32, life: [1.5, 3.4], flat: true });
    W.debris.explode(p, 12, 44);
    W.impact?.(p, 28, 90);
    this.fx.play('slam', { gain: 1, pos: p });
    this.fx.play('bigBoom', { gain: 1, pos: p });
    this.fx.crashZoom(14, 0.35);
    this.hurtHero(F.dmg, null, false, 0);
    if (!this.heroDown) this.pinHero(1.5);
  }

  // ---------------------------------------------------------------- рывок и встречный удар
  onDodge(kin, name = kin.state === 'bull' ? 'bull' : kin.atkName) {
    const W = this.world;
    if (this.dodgeLock) return;
    this.dodgeLock = true;
    this.counterT = 1.1;
    this.counterFrom = name;
    this.slowFor(0.25, 0.32);
    W.effects.fovKick = Math.max(W.effects.fovKick || 0, 4);
    kin.chainEnd();
    kin.go('recover');
    kin.recoverT = 0.95;
    kin.vel.multiplyScalar(0.2);
  }

  // Кулак в кулак: оба отлетают; big — лобовое столкновение на полном ходу
  clash(kin, big = false) {
    const P = this.player;
    const dir = _v.subVectors(this.heroC, kin.c);
    if (dir.lengthSq() < 0.01) dir.copy(kin.aim).negate();
    dir.normalize();
    const point = _p.lerpVectors(this.heroC, kin.c, 0.5).clone();
    const sp = lerp(70, 200, spaceK(point.y)) * (big ? 3.2 : 1);
    // Он тяжелее: героя уносит дальше
    P.vel.copy(dir).multiplyScalar(sp * 1.3);
    P.knockT = big ? 0.6 : 0.26;
    P.grounded = false;
    P.falling = false;
    P.punchT = -1;
    if (this.chain.kin) this.chain.end();
    kin.chainEnd();
    kin.launch(dir.clone().negate(), sp * 1.2, 0.55);
    kin.go('knock');
    // Встретил вовремя — он открыт. Долбил наугад — его кулак тяжелее, и он сразу идёт следом
    const timed = big || this.mash < 1.7;
    kin.cd.rest = Math.max(kin.cd.rest, timed ? 1.1 : 0.15);
    if (timed) this.counterT = 1.5;
    else { this.counterT = 0; kin.cd.answer = 1.4; this.dmgHero(12); }
    this.fx.clash(point, dir);
    if (big) {
      this.fx.play('collide', { pos: point });
      this.fx.crashZoom(13, 0.3);
    }
    this.slowFor(big ? 0.2 : 0.3, big ? 0.5 : 0.3);
  }

  // ---------------------------------------------------------------- цель для героя (как у Колосса)
  isTarget(k) {
    return !!k && k.root.visible && k.alive && !['wait', 'duo', 'scene', 'offer'].includes(k.state);
  }

  each(fn) {
    if (this.pool && this.isTarget(this.gronn)) fn(this.gronn);
  }

  hit(center, r, dmg, dir, kind) {
    if (!this.pool) return false;
    const d = (this.player.lockDir && kind === 'punch' ? this.player.lockDir : dir).clone().normalize();
    const G = this.gronn;
    if (!this.isTarget(G)) return false;
    const near = G.c.distanceTo(center) < r + 1.6 || (G === this.assistKin && G.c.distanceTo(this.heroC) < 6.5);
    if (!near) return false;
    if (kind === 'punch') { G.receive('punch', 0, G.c.clone().addScaledVector(d, -0.6), d); return true; }
    G.receive('heavy', clamp(dmg / PC.heavyDamage, 0, 1), G.c.clone().addScaledVector(d, -0.6), d);
    return true;
  }

  rayHit(origin, dir, maxDist) {
    let best = null;
    this.each((k) => {
      _v.subVectors(k.c, origin);
      const along = _v.dot(dir);
      if (along < 1 || along > maxDist) return;
      if (_v.addScaledVector(dir, -along).lengthSq() < 2.4) best = { dist: along, cap: k };
    });
    return best;
  }

  takeHit(amount, point, dir, kind, cap, boost = 0) {
    if (!cap) return;
    cap.receive('laser', (amount / 325) * 0.3 * (1 + boost), point, dir);
  }

  // Холод его только жжёт: в лёд он не уходит
  chill(o, d, len, spread, boost, dt) {
    if (!this.pool || !this.fightOn || this.heroDown || this.duo.on) return;
    this.each((k) => {
      const along = _v.subVectors(k.c, o).dot(d);
      if (along < 0 || along > len + 2) return;
      if (_v.addScaledVector(d, -along).length() > 2.2 + along * spread) return;
      k.receive('laser', dt * 0.06 * (1 + 2 * boost), k.c.clone().addScaledVector(d, -0.6), d.clone());
    });
  }

  // В руки, как машину, его не взять: для этого — за спину (R) и за ногу (F)
  findGrabbable() { return null; }
  hold() { /* не берётся */ }
  setHeld() { /* не берётся */ }
  throwObj() { /* не берётся */ }
  damageCar() { /* не берётся */ }
  onSoldierDown() { /* солдат здесь нет */ }
  onFirstBlood() { /* первый удар — сцена (firstBlow) */ }

  onRam(point, dir, speed) {
    if (this.fightOn) this.fx.pierce(point.clone(), dir, speed);
  }

  // Брошенные героем машины и обломки. Автобус, брошенный им самим, его не бьёт
  hitByThrown() {
    const W = this.world, G = this.gronn;
    if (!this.isTarget(G)) return;
    for (const car of W.traffic?.cars || []) {
      if (!car.thrown || car.state !== 'fly' || car.byGronn) continue;
      if (car.vel.length() < 40 || G.c.distanceToSquared(car.pos) > 16) continue;
      G.receive('car', 1, car.pos.clone(), car.vel.clone().normalize());
      if (car.hp > 0) W.traffic.explode(car);
      car.vel.multiplyScalar(-0.2);
      car.thrown = false;
    }
    const D = W.debris;
    for (let i = 0; i < D.high; i++) {
      if (!D.thrown[i] || D.state[i] !== 1) continue;
      const i3 = i * 3;
      _p.set(D.pos[i3], D.pos[i3 + 1], D.pos[i3 + 2]);
      if (Math.hypot(D.vel[i3], D.vel[i3 + 1], D.vel[i3 + 2]) < 35 || G.c.distanceToSquared(_p) > 12) continue;
      G.receive('throw', 0.6, _p.clone(), _v2.set(D.vel[i3], D.vel[i3 + 1], D.vel[i3 + 2]).normalize().clone());
      D.thrown[i] = 0;
    }
  }

  findTarget(range) {
    const G = this.gronn, dir = this.camRig.direction;
    if (!this.pool || !this.isTarget(G)) return null;
    _v.subVectors(G.c, this.heroC);
    const d = _v.length();
    if (d > range) return null;
    const dot = d > 0.01 ? _v.dot(dir) / d : 1;
    return dot < 0.3 && d > 5 ? null : G;
  }

  nearestTarget(range) {
    const G = this.gronn;
    if (!this.pool || !this.isTarget(G)) return null;
    return G.c.distanceTo(this.heroC) < range ? G : null;
  }

  // Заряженный удар без серии: рывок к цели, чтобы не ушёл в пустоту
  snapHeavy() {
    const P = this.player, t = this.findTarget(34);
    if (!t) return;
    _v.subVectors(t.c, _p.copy(P.pos).addScaledVector(UP, 1));
    const d = _v.length();
    this.assistKin = t;
    this.assistT = 0;
    if (d <= 3.6) return;
    _v.divideScalar(d);
    P.pos.addScaledVector(_v, d - 3.4);
    P.grounded = false;
    P.falling = false;
    this.world.effects.shockwave(this.heroC.clone(), { type: 'disc', dir: _v.clone(), radius: 8, life: 0.3, opacity: 0.6 });
    this.world.audio?.whoosh(0.9);
  }

  // Обычный кулак притягивает героя к нему
  trackPunch(dt) {
    const P = this.player;
    const started = P.punchT >= 0 && !P.punchHit && P.punchPower === 0 && (this.prevPunchT < 0 || P.punchT < this.prevPunchT);
    this.prevPunchT = P.punchT;
    if (started && !P.driven) {
      const t = this.findTarget(45);
      if (t) { this.assistKin = t; this.assistT = P.punchHitAt ?? PC.punchHitTime; }
    }
    if (this.assistT > 0 && this.assistKin) {
      this.assistT -= dt;
      const t = this.assistKin;
      _v.subVectors(t.c, this.heroC);
      const d = _v.length();
      if (d > 0.01) {
        _v.divideScalar(d);
        P.lockDir = (P.lockDir || new THREE.Vector3()).copy(_v);
        const gap = d - 2.8;
        if (gap > 0) {
          const sp = Math.min(gap / Math.max(this.assistT, 0.02), 420);
          P.pos.addScaledVector(_v, sp * dt);
          P.vel.copy(_v).multiplyScalar(Math.min(sp, 40));
        }
        if (t.c.y - this.heroC.y > 2 || !t.grounded) { P.grounded = false; P.falling = false; }
      }
    }
    if (P.punchT < 0 && this.assistT <= 0 && !P.driven) {
      if (P.lockDir) P.lockDir = null;
      this.assistKin = null;
    }
  }

  // ---------------------------------------------------------------- до хода героя
  preUpdate(input, dt) {
    this.realDt = dt;
    this.input = input;
    if (!this.active || !this.pool || this.ended) return;
    this.kit.pre(input, dt);
    this.mash = Math.max(0, (this.mash || 0) - 1.6 * dt) + (input.punch ? 1 : 0);
    if (this.sceneOn) {
      // ЛКМ — к следующему кадру
      if (this.reel) {
        this.reel.t += dt;
        if (this.duo.on) this.clearPeople(this.duo.o, 30);
        if (input.punch && this.reel.t > 0.35) { input.punch = false; this.nextShot(); }
      }
      input.punch = input.heavyHeld = input.grab = input.spin = input.dash = false;
      this.duo.tick(dt);
      return;
    }
    if (this.trade) { this.tradeTick(dt, input); input.heavyHeld = input.grab = input.spin = input.dash = false; this.duo.tick(dt); return; }
    // Герой ждёт с занесённым домом: швырнуть, бросить, рвануть или улететь можно сразу
    if (this.kit.maul.dazed && this.duo.on && this.duo.t > 0.5 && (input.grab || input.interact || input.spin || input.dash || (input.boost && input.moveZ > 0))) this.duo.finish();
    if (this.kit.waiting && (input.dash || (input.boost && input.moveZ > 0))) { this.duo.data.miss = true; this.duo.finish(); }
    if (this.duo.on) {
      // Рывок в последний миг: кулак уже идёт
      if (this.lead && this.duo.t < -0.02 && input.dash && !this.heroDown) {
        this.lead = 0;
        this.duo.stop(false);
        this.gronn.whiff(this.gronn.atk);
        this.onDodge(this.gronn);
        this.gr.wTo = 1;
        return;
      }
      // Руки подняты в самый миг удара — отбил
      if (this.lead && this.duo.t < -0.02 && this.kit.edge && !this.heroDown && !this.duo.m.guard && !['back', 'hammer', 'axe', 'bull', 'catch', 'stomp', 'anvil'].includes(this.duoName) && this.duoName !== 'hero') {
        this.lead = 0;
        this.duo.stop(false);
        this.strike(parry, 'parry');
        this.kit.st = Math.min(1, this.kit.st + 0.12);
        return;
      }
      if (this.duo.m?.tower && this.tower.react(input)) { input.punch = input.dash = false; this.duo.tick(dt); return; }
      this.struggle(input);
      this.kit.later(input);
      // R посреди его приёма: вырвет дом, как только освободится
      if (input.grab && this.duoName !== 'hero') this.kit.ripT = 0.8;
      if (input.punch && this.duo.m?.maul) { this.kit.maul.queue = 3; this.kit.maul.key = { moveX: input.moveX, moveY: input.moveY, moveZ: input.moveZ }; }
      input.punch = input.heavyHeld = input.grab = input.spin = input.dash = false;
      this.duo.tick(dt);
      return;
    }
    if (!this.fightOn) return;
    const P = this.player, G = this.gronn;
    if (this.skyFall) this.skyFallPre();
    // «Бей»: любой удар с любого места — тот самый первый
    if (G.state === 'offer' && (input.punch || input.heavyHeld)) {
      input.punch = input.heavyHeld = false;
      this.firstBlow();
      this.duo.tick(dt);
      return;
    }
    this.flyAway(input);
    if (this.kit.act(input)) { this.duo.tick(dt); this.chain.tick(dt); return; }
    if (this.style(input)) { this.duo.tick(dt); return; }
    if (input.punch && (!P.driven || P.driven === this.chain.driven) && !P.captured && !P.held && this.chain.press(input)) input.punch = false;
    this.chain.tick(dt);
    this.recoverCd -= dt;
    if (input.dash && P.knockT > 0 && this.recoverCd <= 0 && !P.driven && !this.heroDown) {
      this.recoverCd = 1.2;
      P.knockT = 0;
      P.dashCd = 0;
      P.vel.multiplyScalar(0.15);
      if (this.skyFall) { this.skyFall = null; P.knockDrag = undefined; }
      this.world.effects.shockwave(this.heroC.clone(), { type: 'sphere', radius: 9, life: 0.3, opacity: 0.45 });
    }
  }

  // Стиль героя против большого: ответ после рывка (ЛКМ), за спину (R), за ногу (F), сверху коленями (X)
  style(input) {
    const P = this.player, G = this.gronn, d = G.dist;
    if (this.heroDown || P.knockT > 0 || (P.driven && P.driven !== this.chain.driven) || !['neutral', 'attack', 'guard', 'recover', 'stun', 'stuck', 'skid', 'down', 'taunt', 'regain', 'bull', 'hammer'].includes(G.state)) return false;
    const low = G.pos.y - G.groundY < 4;
    if (input.punch && this.counterT > 0 && d < 60 && ['recover', 'stuck', 'skid'].includes(G.state)) {
      input.punch = false;
      const m = this.counterFrom === 'bull' ? M.matador : this.counterFrom === 'hammer' ? M.upstairs : M.underarm;
      this.answer(m, { fwd: m === M.matador ? G.facing : null });
      return true;
    }
    if (input.grab && !P.held && d < 26 && low && this.rideCd <= 0 && !G.lie) {
      input.grab = false;
      this.rideCd = 7;
      // Открыт — берёт спину; насторожен — достанет через плечо
      const good = G.open || this.counterT > 0 || Math.random() < 0.3;
      if (good) this.answer(M.ride); else this.answer(M.overshoulder);
      return true;
    }
    if (input.spin && !P.held && d < 22 && low && (G.state === 'down' || (G.state === 'stun' && G.stunT > 0.2))) {
      input.spin = false;
      this.answer(M.legslam, { fwd: G.lie ? G.facing : null });
      return true;
    }
    if (P.slamming && low && this.surfCd <= 0) {
      const h = Math.hypot(P.pos.x - G.pos.x, P.pos.z - G.pos.z), dy = P.pos.y - G.pos.y;
      if (h < 16 && dy > 1 && dy < 8 + P.speed * 0.05) {
        P.slamming = false;
        this.surfCd = 5;
        const S = this.skidDir(G.pos, _d.subVectors(G.pos, P.pos).setY(0).normalize().clone());
        this.answer(M.surf, { fwd: S.dir.clone().negate(), blend: 0.08 });
        return true;
      }
    }
    return false;
  }

  // В его руке: ЛКМ — удары по предплечью; хватит их — вырвался
  struggle(input) {
    if (this.kit.answer(input)) return;
    const S = this.duo.m?.struggle, t = this.duo.t;
    if (!S || !input.punch || t < S[0] || t > S[1] || this.heroDown) return;
    this.struggleN++;
    this.duo.point('g.elR', _p);
    this.world.sparks.burst(_p, 6, { size: [0.1, 0.35], speed: 9, life: [0.1, 0.25], color: 0xffe2a8 });
    this.fx.play('hit1', { gain: 0.5, pos: _p, rate: 1.1 });
    this.hr.jolt(0.5, (this.struggleN % 2 ? 1 : -1) * 0.6);
    this.gr.jolt(0.25, (this.struggleN % 2 ? -1 : 1) * 0.3);
    this.dir.push(_v.copy(this.duo.f).negate(), 0.4);
    if (this.struggleN < S[2]) return;
    const d = this.duo, o = d.o.clone(), f = d.f.clone(), side = d.side;
    if (o.y - this.ground(o.x, o.z) < 6) o.y = this.ground(o.x, o.z);
    this.duo.start(d.m.escape ? B[d.m.escape] : M.breakout, { o, f, side, blend: 0.12 });
  }

  // Shift+W: что бы ни шло, герой улетает сам. В его хватке так не выйти
  flyAway(input) {
    const P = this.player, C = this.chain;
    const fly = input.boost && input.moveZ > 0, edge = fly && !this.flyHeld;
    this.flyHeld = fly;
    if (!fly || this.heroDown || this.skyFall) return;
    if (P.knockT > 0 && !P.driven && this.time - this.lastHurt > 0.35) P.knockT = 0;
    // Уходит от него — тот не сразу срывается следом
    const G = this.gronn;
    if (!P.driven && P.speed > 80 && G.dist > 18 && _v.subVectors(G.c, this.heroC).dot(P.vel) < 0) G.breathe();
    if (!edge) return;
    if (C.kin && C.state !== 'tail') C.end();
    else if (C.kin) C.clearShot();
    this.slowT = 0;
    this.timeScale = 1;
  }

  // ---------------------------------------------------------------- камера
  updateFocus(realDt, input) {
    const F = this.focus, C = this.chain, G = this.gronn;
    if (Math.abs(input.lookDX) + Math.abs(input.lookDY) > 3) this.muteT = 0.6;
    else this.muteT -= realDt;
    let want = 0, target = null;
    F.rate = 6;
    F.dist = undefined;
    F.side = undefined;
    F.lift = 0;
    F.fov = 0;
    this.sideCur += ((C.side || 1) * 1.5 - this.sideCur) * (1 - Math.exp(-5 * realDt));
    const close = G.c.distanceTo(this.heroC);
    if (C.kin && C.state === 'chase') { target = C.kin; want = 1; F.rate = 16; F.dist = 6.5; F.side = this.sideCur; F.lift = 0.8; F.fov = 66; }
    else if (C.kin) { target = C.kin; want = this.muteT > 0 ? 0.55 : 0.85; F.rate = 12; F.dist = 5.8; F.side = this.sideCur; F.lift = 0.8; F.fov = 52; }
    // Башня в руках: камера отходит, чтобы влезла вся; пока падает сверху — смотрит на неё
    else if (this.kit.maul.on && this.kit.maul.mode !== 'fly') {
      const M = this.kit.maul, rip = M.mode === 'rip';
      target = rip ? M : G; want = rip ? 0.6 : close < 200 || M.wait ? 0.6 : 0; F.rate = rip ? 4 : 5;
      F.dist = M.tall ? Math.min(8 + M.r * 0.45, 14) : 8 + M.len * 0.34; F.side = M.tall ? 1.6 + M.r * 0.12 : 2 + M.r * 0.35; F.lift = M.tall ? 0.6 : 1 + M.r * 0.3; F.fov = 64;
      // Основание дома шире, чем отход камеры: сверху она оказалась бы внутри него — держится у земли, под изломом
      if (M.tall && !rip) this.realRig.pitch = Math.max(this.realRig.pitch, this.player.grounded ? -0.02 : -0.22);
    }
    else if (this.kit.guarding && close < 120) { target = G; want = 0.8; F.rate = 11; F.dist = 5; F.side = 1.5; F.lift = 0.3; F.fov = 52; }
    else if (this.duo.on) { target = G; want = 0.9; F.rate = 10; F.dist = 6; F.side = 1.6; F.lift = 0.6; }
    // Пропал: смотреть не на что — камера спускается за спину героя
    else if (G.state === 'tower' && G.step === 'gone') { if (this.muteT <= 0) this.realRig.pitch += (-0.04 - this.realRig.pitch) * (1 - Math.exp(-2.6 * realDt)); }
    // Идёт на героя: оба в кадре, он растёт над плечом
    else if (G.busy && close < 260) { target = G; want = 0.8; F.rate = 11; F.dist = 5.4; F.side = 1.5; F.lift = 0.35; F.fov = close > 40 ? 50 : 58; }
    else if (G.state === 'offer') { target = G; want = 0.95; F.rate = 8; F.dist = 4.6; F.side = 1.3; F.lift = 0.1; F.fov = 50; }
    else if (this.fightOn && !this.heroDown && this.muteT <= 0 && close < 220) { target = G; want = close < 40 ? 0.55 : 0.4; if (close < 40) { F.dist = 6; F.side = 1.2; F.lift = 0.3; } }
    if (this.muteT > 0) want *= 0.4;
    if (target) F.pos.copy(target.c);
    F.k += (want - F.k) * (1 - Math.exp(-10 * realDt));
  }

  // После обычной камеры (main.js): стыки, стены, толчок от удара
  afterCamera(rdt) { if (this.active && this.pool) this.dir.after(rdt); }

  // ---------------------------------------------------------------- кадр
  update(dt, realDt, input) {
    if (!this.active) return;
    const P = this.player, W = this.world, cam = this.camera.position;
    this.input = input;
    this.time += realDt;
    this.stageT += realDt;
    this.heroC.copy(P.pos).addScaledVector(UP, 1);
    if (this.counterT > 0) this.counterT -= realDt;
    this.rideCd -= realDt;
    this.surfCd -= realDt;
    if (this.deafT > 0) { this.deafT -= realDt; if (this.deafT <= 0) this.deafen(0); }
    if (P.dashT <= 0) this.dodgeLock = false;
    const knocked = P.knockT > 0;
    // Белый конус звука — только в его собственном полёте, не когда его швырнули
    P.sceneFire = knocked || this.duo.on;
    if (this.wasKnocked && !knocked && !P.grounded && !P.driven && P.dashT <= 0 && !this.heroDown && this.fightOn) {
      if (P.speed > 40) this.fx.wind(this.heroC, _v.copy(P.vel).normalize(), 10, 0.4);
      P.vel.multiplyScalar(0.18);
      this.fx.play('brake');
    }
    this.wasKnocked = knocked;
    if (this.slowT > 0) {
      this.slowT -= realDt;
      if (this.slowT <= 0) this.timeScale = this.chain.state === 'window' && !this.chain.film ? 0.5 : 1;
    }
    if (!this.pool) { this.updateUI(realDt); return; }
    const G = this.gronn;
    if (!this.duo.on) { this.gr.tick(realDt * Math.max(this.timeScale, 0.2), 1); this.hr.tick(realDt, 1); }
    // Дыхание тяжелеет к концу
    this.gr.breath = 0.15 + 0.75 * (1 - G.hp / GRONN_HP);
    this.hr.breath = 0.15 + 0.75 * (1 - this.heroHP / HERO_HP);
    G.update(dt, P, cam);
    if (this.duo.on) this.duo.final();
    else { if (G.animated) this.gr.final(); this.hr.final(); }
    // Плащи — последними: тела уже там, где их увидит камера
    for (const T of [P, G]) {
      T.clothLate = false;
      // Рывок с ударом (stream): в стоп-кадре игровое время почти стоит, ветер ткань не держит, а разгон уносит её вперёд,
      // поверх удара. Поэтому здесь ткань живёт по настоящему времени — ровно стелется за телом
      const rush = T === P && this.duo.streaming;
      if (T === P && P.model.cape) P.model.cape.hold = rush ? 1 : 0;
      if (T.clothDt > 0) P.updateCloth.call(T, rush ? realDt : T.clothDt);
      T.clothDt = 0;
      T.clothLate = true;
    }
    this.kit.maul.tick(dt, realDt);
    if (this.offerHold && (P.speed > 4 || !P.grounded || G.state !== 'offer')) { this.offerHold = false; if (!this.duo.on) this.hr.release(0.25); }
    if (this.skyFall) this.skyFallTick(realDt);
    this.fx.update(dt, realDt);
    this.bledT -= dt;
    // Раны только копятся: ни пауза, ни новое действие, ни подъём после падения их не стирают.
    // К последнему размену оба уже в крови
    if (G.finalOn) { this.wound.h = Math.max(0.75, this.wound.h); this.wound.g = Math.max(0.75, this.wound.g); }
    G.model.setBlood(this.wound.g);
    this.gore.update(dt, realDt);
    this.chain.update(realDt);

    if (this.fightOn && this.heroDown && !this.duo.on && !this.sceneOn && !this.trade) this.startLose();
    if (this.fightOn && !this.heroDown && !this.duo.on && !this.sceneOn) {
      this.trackPunch(dt);
      this.hitByThrown();
      // Удар о землю задевает его рядом
      if (this.wasSlam && !P.slamming && P.grounded) {
        const at = P.pos.clone();
        this.each((k) => {
          const d = k.c.distanceTo(at);
          if (d < 26) k.receive('slam', 1 - d / 26, k.c.clone(), _v.subVectors(k.c, at).setY(4).normalize().clone());
        });
      }
      // Таран на скорости. Оба шли на полном ходу навстречу — столкнулись
      this.ramCd -= realDt;
      const sp = P.speed;
      if (sp > 140 && this.ramCd <= 0 && !P.driven && P.knockT <= 0) {
        this.each((k) => {
          const headOn = (k.state === 'bull' && k.step === 'charge') && P.vel.dot(k.vel) < 0;
          if (k.c.distanceTo(this.heroC) > 3.2 + (sp + (headOn ? k.vel.length() : 0)) * realDt) return;
          _v.subVectors(k.c, this.heroC);
          if (_v.dot(P.vel) < 0 || _v.dot(P.vel) < _v.dot(k.vel)) return;
          this.ramCd = 0.5;
          if (headOn) { this.clash(k, true); return; }
          k.receive('ram', clamp(sp / 900, 0, 1), k.c.clone(), P.vel.clone().normalize());
          P.vel.multiplyScalar(0.4);
        });
      }
    }
    this.wasSlam = P.slamming;
    this.updateFocus(realDt, input);
    if (this.tail) this.tailTick(realDt, input);
    this.dir.update();
    // Обломки между камерой и бойцами не закрывают кадр — ни в сцене, ни в руках игрока
    const sh = this.realRig.shot;
    const eye = DEBRIS_CLEAR.a.value.copy(sh ? sh.pos : this.camera.position), aim = DEBRIS_CLEAR.b.value.copy(sh ? (this.duo.m?.maul ? (this.kit.maul.dazed && this.duo.t > 0.9 ? this.heroC : this.gronn.c) : sh.look) : this.heroC).sub(eye), far = aim.length();
    DEBRIS_CLEAR.on.value = this.active && far > 0.5 ? 1 : 0;
    // Куски убираются до самой цели, а не за 25 м до неё: бойцы стоят в нескольких шагах от камеры
    aim.multiplyScalar((far + 38) / Math.max(far, 0.5)).add(eye);
    this.scareT -= realDt;
    if (this.scareT <= 0 && G.root.visible) {
      this.scareT = 1;
      this.holdTraffic(G.pos);
      W.people?.scareAround?.(G.pos, 240);
      W.air?.scareBirds?.(G.pos, 280);
    }
    this.updateUI(realDt);
  }

  // Титр посреди кадра
  card(text, t = 2.6) {
    const C = this.el.card;
    if (!C) return;
    C.textContent = text;
    C.classList.add('on');
    this.cardT = t;
  }

  // Чёрное (или белое) поверх кадра
  veil(k, rate = 2, color = '#000') { this.veilTo = k; this.veilRate = rate; if (this.el.veil) this.el.veil.style.background = color; }

  // ---------------------------------------------------------------- HUD
  updateUI(realDt) {
    const el = this.el, G = this.gronn;
    if (this.subT > 0) {
      this.subT -= realDt;
      if (this.subT <= 0) {
        el.sub.classList.add('hidden');
        const next = this.subQ.shift();
        if (next) this.say(next[0], next[1]);
      }
    }
    if (this.hintT > 0) { this.hintT -= realDt; if (this.hintT <= 0) el.hint.classList.add('hidden'); }
    if (this.cardT > 0) { this.cardT -= realDt; if (this.cardT <= 0) this.el.card?.classList.remove('on'); }
    if (this.veilK !== this.veilTo) {
      const s = this.veilRate * realDt;
      this.veilK = Math.abs(this.veilTo - this.veilK) < s ? this.veilTo : this.veilK + Math.sign(this.veilTo - this.veilK) * s;
      if (el.veil) el.veil.style.opacity = this.veilK;
    }
    if (!this.fightOn || !G) { el.marker.classList.add('hidden'); return; }
    if (!this.heroDown && !this.trade && this.time - this.lastHurtAny > REGEN_AFTER) this.heroHP = Math.min(HERO_HP, this.heroHP + REGEN * realDt);
    const bossK = Math.max(0, G.hp / GRONN_HP), heroK = this.heroHP / HERO_HP;
    this.lagBoss = Math.max(bossK, this.lagBoss - realDt * 0.25);
    this.lagHero = Math.max(heroK, this.lagHero - realDt * 0.4);
    el.fill.style.width = `${bossK * 100}%`;
    el.lag.style.width = `${this.lagBoss * 100}%`;
    el.ui.classList.toggle('stagger', G.open);
    el.heroFill.style.width = `${heroK * 100}%`;
    el.heroLag.style.width = `${this.lagHero * 100}%`;
    el.hero.classList.toggle('low', heroK < 0.3);
    if (el.stamFill) {
      el.stamFill.style.width = `${this.kit.st * 100}%`;
      el.stam.classList.toggle('low', this.kit.st < 0.25 || this.kit.broken > 0);
    }
    const hpTxt = `${Math.ceil(this.heroHP)} / ${HERO_HP}`;
    if (hpTxt !== this.lastHpTxt) { el.heroTxt.textContent = hpTxt; this.lastHpTxt = hpTxt; }
    this.hurtK = Math.max(0, this.hurtK - realDt * 1.6);
    el.hurt.style.opacity = Math.min(1, this.hurtK + (heroK < 0.3 && !this.heroDown ? 0.16 + 0.07 * Math.sin(this.time * 6) : 0));
    // Метка: где он, когда далеко или за краем кадра
    const cam = this.camera;
    let show = false;
    if (G.alive && G.root.visible && !this.duo.on) {
      _p.copy(G.c);
      const d = _p.distanceTo(cam.position);
      _p.project(cam);
      let x = _p.x, y = _p.y;
      const behind = _p.z > 1;
      if (behind) { x = -x; y = -y; }
      const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.85, behind ? 1.0001 : 0);
      const edge = k > 1;
      if (edge) { x /= k; y /= k; }
      show = d > 250 || (edge && d > 14);
      if (show) {
        el.marker.style.transform = `translate(${(x * 0.5 + 0.5) * window.innerWidth}px, ${(-y * 0.5 + 0.5) * window.innerHeight}px)`;
        el.marker.classList.toggle('edge', edge);
        el.markerTxt.textContent = d >= 1000 ? `${(d / 1000).toFixed(1).replace('.', ',')} км` : `${Math.round(d)} м`;
      }
    }
    el.marker.classList.toggle('hidden', !show);
  }
}
