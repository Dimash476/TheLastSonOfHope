import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../utils.js';
import * as Q from './poses.js';
import { mix } from './rig.js';
import { GUARD } from './rage.js';
import { Maul } from './maul.js';

// Гронн пропал — и вернулся с домом. Уходит за крыши, несколько секунд его нет ни на улице, ни в небе. Потом
// хлопок за спиной: он летит, держа вырванную высотку перед собой, как копьё, и вбивает её в героя верхушкой.
// Дом складывается этаж за этажом, пока до асфальта не дойдут кулаки.
// Уйти — рывком, пока верхушка ещё летит. Принять на руки — Shift, если хватит сил: дом рассыпается о блок.

const E = 0.66;                    // наклон полёта, рад: сверху вниз
const HOLD = 1.75;                 // м от груди до излома в руках
const T0 = 0.95, T1 = 1.52;        // с: верхушка дошла до героя; дошли кулаки
const FAR = 175;                   // м: с какого расстояния он виден в кадре
const S = 1.46;
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3();
// Дом в руках задран верхушкой в небо и падает на героя вместе с Гронном: видно и окна, и того, кто его несёт
const RAISE = 0.5, lift = (t) => RAISE * (0.12 + 0.88 * smoothstep(0.34, 0.54, t)) * (1 - smoothstep(0.6, T0 - 0.02, t));

const FLY = { py: 0, pel: [0.04, 0, 0], sp: [-0.1, 0, 0], ch: [-0.14, 0, 0], nk: [-0.62, 0, 0], hR: [-0.2, 2.0, 0.14], hL: [0.2, 2.0, 0.14], eR: [-1, 0.2, 0.3], eL: [1, 0.2, 0.3], gR: 0.5, gL: 0.5, fR: [-0.1, 0, -0.05], aR: 1.3, fL: [0.1, 0.05, 0.02], aL: 1.3 };
const STEP = mix(Q.H_READY, { py: -0.2, pel: [-0.04, 0, 0], sp: [0, 0, 0], ch: [-0.06, 0, 0], nk: [-0.5, 0, 0], hR: [-0.34, 1.16, 0.3], hL: [0.36, 1.3, 0.36], gR: 0.2, gL: 0.2, fR: [-0.18, 0, -0.42], aR: 0.4 });
const UNDER = { py: -0.56, pel: [0.12, 0, 0], sp: [0.34, 0, 0], ch: [0.22, 0, 0], nk: [0.1, 0, 0], hR: [0.12, 1.5, 0.28], eR: [-1, 0, 0.3], hL: [-0.12, 1.46, 0.32], eL: [1, 0, 0.3], gR: 1, gL: 1, fR: [-0.2, 0.05, -0.46], aR: 1.3, kR: [-0.1, -0.6, 1], fL: [0.2, 0, 0.24] };
const FISTS = mix(Q.OVER, { py: -0.5, hR: [-0.08, 0.2, 0.56], hL: [0.08, 0.2, 0.56], sp: [0.5, 0, 0], nk: [-0.5, 0, 0] });

export class Tower {
  constructor(F) {
    this.F = F;
    this.M = new Maul(F);
    this.M.alien = true;
    this.u = new THREE.Vector3();
    this.seg = null;
  }

  get on() { return this.M.on; }

  // Дом под стать: узкий и высокий, не вплотную к герою
  pick(p) {
    const F = this.F, city = F.world.city, seen = new Set(), R = 240;
    let best = null, score = 1e9;
    for (const s of city.query(p.x - R, p.z - R, p.x + R, p.z + R, [])) {
      if (!s.alive || seen.has(s.b)) continue;
      seen.add(s.b);
      const b = city.buildings[s.b], d = Math.hypot(s.x - p.x, s.z - p.z);
      if (b.kind !== 'building' || d < 45) continue;
      const take = this.M.whole(s, -1e4);
      if (!take) continue;
      const h = Math.max(...take.map((q) => q.y0 + q.h)) - Math.min(...take.map((q) => q.y0)), w = Math.max(...take.map((q) => Math.max(q.w, q.d)));
      if (h < 34 || h > 120 || w > 24) continue;
      const k = Math.abs(h - 68) + Math.abs(w - 15) * 2.4 + d * 0.06;
      if (k < score) { score = k; best = take; }
    }
    this.take = best;
    return !!best;
  }

  // Где-то за крышами: дома больше нет на месте, только гул и пыль над кварталом
  tear() {
    const F = this.F, M = this.M, take = this.take?.filter((s) => s.alive);
    this.take = null;
    if (!take?.length) return false;
    M.clear();
    const near = new THREE.Vector3(take[0].x, take[0].y0 + 2, take[0].z);
    M.build(M.pull(take, near));
    M.on = true;
    M.mode = 'held';
    M.group.visible = false;
    F.fx.play('titanTear', { gain: 0.8, pos: near, rate: 0.6 });
    return true;
  }

  // Откуда лететь: вдоль свободной улицы, лучше — из-за спины
  from(o) {
    const F = this.F, city = F.world.city, hits = [], q = new THREE.Vector3(), look = F.realRig.direction, sn = Math.sin(E), cs = Math.cos(E), R = Math.min(this.M.r || 8, 9);
    let best = null, score = 1e9;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
      let k = (x * look.x + z * look.z) * 2;
      for (let r = 14; r < 150; r += 9) {
        q.set(o.x + x * r * cs, o.y + 1 + r * sn, o.z + z * r * cs);
        if (city.sphereQuery(q, R * 0.8, hits).some((b) => b.alive)) k += r < 60 ? 2.2 : 1;
      }
      // Камера за героем, с другой стороны
      for (const r of [4, 8]) if (city.segAt(q.set(o.x - x * r, o.y + 1.2, o.z - z * r), 0.8)) k += 4;
      if (k < score) { score = k; best = new THREE.Vector3(-x, 0, -z); }
    }
    return best;
  }

  come() {
    const F = this.F, P = F.player, G = F.gronn, o = P.pos.clone(), gy = F.ground(o.x, o.z);
    if (o.y - gy < 6) o.y = gy;
    const f = this.from(o);
    if (F.pin || F.stun) F.freeHero();
    F.kit.free();
    F.skyFall = null;
    P.knockDrag = undefined;
    F.heroDown = false;
    if (F.chain.kin) F.chain.end();
    F.chain.clearShot();
    F.counterT = 0;
    F.struggleN = 0;
    this.M.group.visible = true;
    this.gone = 0;
    this.hitT = 0;
    G.root.visible = true;
    this.wide = this.eye(o, f);
    this.run(this.score('hit'), 'tower', { o, f, blend: 0, camS: this.wide.s, data: { y0: o.y } });
    F.fx.play('sonicBoom', { gain: 1, pos: F.heroC });
    F.fx.play('rush', { gain: 1, pos: F.heroC, rate: 0.5 });
    F.theme.duck(1);
  }

  // Откуда снимать удар: сверху и сбоку, чтобы фасад лежал в кадре, — но не из соседнего дома
  eye(o, f) {
    const F = this.F, city = F.world.city, l = new THREE.Vector3(f.z, 0, -f.x), tip = o.clone().addScaledVector(UP, 3);
    let best = { s: 1, c: [6, 22, 19] }, bad = 1e9;
    for (const c of [[15, 15, 17], [11, 18, 19], [8, 20, 20], [18, 11, 12], [5, 23, 22], [8, 12, 24], [2, 27, 24]]) for (const s of [1, -1]) {
      let n = 0;
      const at = _p.copy(o).addScaledVector(l, c[0] * s).addScaledVector(f, c[2]).addScaledVector(UP, c[1]).clone();
      for (let i = 0; i <= 8; i++) if (city.segAt(_c.lerpVectors(at, tip, i / 8), i ? 0.3 : 1.5)) n += i ? 1 : 5;
      if (n < bad - 0.01) { bad = n; best = { s, c }; }
    }
    return best;
  }

  run(m, name, opt) {
    this.F.duo.start(m, opt);
    this.F.duoName = name;
  }

  // Пока верхушка летит: рывок — в сторону, руки подняты — на блок
  react(input) {
    const F = this.F, D = F.duo, K = F.kit, t = D.t;
    if (F.duoName !== 'tower' || t > T0 - 0.03) return false;
    const opt = { o: D.o.clone(), f: D.f.clone(), side: D.side, t, blend: 0.08, data: D.data, camS: D.camS };
    if (input.dash && t > 0.25) { this.run(this.score('miss'), 'towerMiss', opt); F.fx.play('rush', { gain: 0.8, pos: F.heroC, rate: 1.3 }); return true; }
    if (t > T0 - 0.16 && K.held && K.broken <= 0 && K.st > 0.3) { K.spend(0.6); this.run(this.score('guard'), 'towerGuard', opt); return true; }
    return false;
  }

  // kind: 'hit' — вбил, 'guard' — рассыпался о блок, 'miss' — вбил в пустой асфальт
  score(kind) {
    const L = this.M.len + HOLD, sn = Math.sin(E), cs = Math.cos(E), at = (s) => [0, 1.1 + s * sn - S, -s * cs, 0, Math.PI / 2 + E];
    const hit = kind === 'hit', miss = kind === 'miss', len = miss ? 2.3 : 2.75;
    // Точка в осях полёта: s — от героя назад по лучу, n — над лучом
    const fly = (x, s, n) => [x, 1.1 + s * sn + n * cs, -s * cs + n * sn], sg = (t) => L + FAR * (1 - t / T0), w = this.wide?.c || [6, 22, 19], q = this.wide?.s || 1, b = Math.min(this.M.r || 7, 12);
    const m = {
      len, both: true, scene: true, lag: 0.7, camLock: true, tight: true, fill: 3.1, tower: true,
      g: [[0, ...at(L + FAR)], [T0, ...at(L), 0, 'lin'], [T1, ...at(2.6), 0, 'lin'], [T1 + 0.12, 0, 0, -0.95, 0, 0.12, 0, 'out'], [len, 0, 0, -0.95]],
      h: hit ? [[0, 0, 0, 0], [T0, 0, 0, 0.1], [T0 + 0.12, 0, -0.8, 0.35, 0, -1.5, 0, 'in'], [T1, 0, -0.84, 0.35, 0, -1.5], [len, 0, -0.82, 0.35, 0, -1.5]]
        : miss ? [[0, 0, 0, 0], [T0 - 0.3, 0, 0, 0], [T0 + 0.05, 8.5, 0.3, 1.5, 0, 0, -0.35, 'out'], [T0 + 0.4, 12.5, 0, 2.5, -0.9, 0, 0, 'out'], [len, 12.5, 0, 2.5, -1.2]]
          : [[0, 0, 0, 0], [T0, 0, 0, 0.1], [T0 + 0.1, 0, 0, 0.3], [T1, 0, 0, 0.7], [len, 0, 0, 1.4]],
      gp: [[0, FLY], [T1 - 0.02, FLY], [T1 + 0.05, FISTS, 'snap'], [T1 + 0.6, FISTS], [len, mix(Q.G_KNEEL, { nk: [-0.2, 0, 0] })]],
      hp: hit ? [[0, mix(Q.H_STAND, { nk: [0, 0.9, 0] })], [0.3, mix(Q.H_STAND, { nk: [-0.45, 0, 0] })], [0.62, STEP], [T0 - 0.06, GUARD], [T0 + 0.05, Q.H_GUT, 'out'], [T0 + 0.18, Q.H_BACKDOWN], [T1 + 0.02, Q.H_BACKDOWN], [T1 + 0.12, mix(Q.H_BACKDOWN, { ch: [-0.2, 0, 0], nk: [-0.3, 0, 0], fR: [-0.2, 0.24, 0.3], fL: [0.2, 0.3, 0.3] }), 'out'], [len, Q.H_BACKDOWN]]
        : miss ? [[0, Q.H_STAND], [T0 - 0.32, STEP], [T0 - 0.05, mix(Q.LEAP, { pel: [0.2, -0.4, 0] })], [T0 + 0.4, Q.LAND, 'out'], [T0 + 0.9, Q.LAND], [len, Q.H_READY]]
          : [[0, Q.H_STAND], [0.62, STEP], [T0 - 0.12, GUARD], [T0, GUARD], [T0 + 0.12, UNDER, 'out'], [T1 + 0.2, UNDER], [T1 + 0.7, UNDER], [len, GUARD]],
      hit: hit ? [
        [T0, { at: 'h.chest', dmg: 34, k: 1, dir: [0, -0.6, 0.8], ground: 13, stop: 0.3 }],
        [T1 + 0.03, { at: 'h.chest', dmg: 24, k: 1, dir: [0, -1, 0.1], ground: 19, stop: 0.22 }],
      ] : miss ? [] : [[T0, { at: 'h.wristR', dmg: 12, k: 1, soft: 'guard', dir: [0, -0.7, 0.7], ground: 12, stop: 0.26 }], [T1 + 0.03, { at: 'h.wristR', dmg: 6, k: 1, soft: 'guard', dir: [0, -1, 0.2], ground: 14, stop: 0.18 }]],
      rate: [[0, 0.42], [0.3, 0.5], [0.4, 0.62], [0.72, 0.42], [T0 - 0.04, 0.42], [T0 + 0.01, 0.12], [T0 + 0.1, 0.42], [T0 + 0.24, 0.62], [T1 - 0.06, 0.72], [T1 + 0.05, 0.2], [T1 + 0.22, 0.55], [len, 1]],
      cam: [
        // В небе: его лицо и руки по запястья в бетоне — и отъезд, видно, что он несёт
        [0, ...fly(2.7, sg(0) - 2.9, 0.75), fly(0, sg(0) - 0.7, 0.1), 40, 0.08, 'cut'], [0.36, ...fly(b + 5.5, sg(0.36) - 8.6, 4.5), fly(b * 0.3, sg(0.36) - 4, 0), 68, 0.03, 'lin'],
        // За спиной героя: дом встаёт над улицей и падает
        [0.361, 2.4, 0.6, 6.6, [0.3, 16, -20], 64, 0, 'cut'], [0.7, 2.1, 0.5, 5.8, [0.2, 12, -16], 63, 0.02], [T0 - 0.045, 1.7, 0.45, 5, [0, 6, -8], 64, 0.03],
        // Сверху: удар и этажи, которые складываются
        [T0 - 0.044, w[0], w[1], w[2], [0, 6, -7], 60, -0.03, 'cut'], [T1 + 0.044, w[0] * 0.92, w[1] * 0.8, w[2] * 0.92, [0, 3, -3], 54, -0.02, 'lin'],
        [T1 + 0.045, 3.9, 0.75, 3.7, [0, 1.15, -0.3], 50, 0, 'cut'], [miss ? T1 + 0.4 : len, 3.4, 1.05, 3.5, [0, 1.1, 0], 48],
        // Мимо: он застрял в асфальте, за ним поднимается герой
        ...(miss ? [[T1 + 0.401, -3.3 * q, 1.0, -2.6, [3.2 * q, 1.15, 0.6], 50, 0, 'cut'], [len, -2.9 * q, 1.1, -2.9, [4.5 * q, 1.2, 0.9], 46]] : []),
      ],
      grab: () => this.grip(),
      move: (d, dt) => this.move(d, dt),
      ev: [
        [0.3, () => { this.F.fx.play('swing', { gain: 0.8, pos: this.F.heroC, rate: 0.5 }); }],
        [T0, (d, F) => { this.boom(d, 1); if (miss) F.breakGround(d.at(0, 0, 0, _p).clone(), 13, 1); }],
        [T1 + 0.03, (d, F) => { this.boom(d, 0.7); if (miss) F.breakGround(d.at(0, 0, 0, _p).clone(), 18, 1); if (this.M.on) this.finish(d); }],
        [T1 + 0.044, (d) => this.sweep(d.at(0, 1, 0, _p), 13)],
        [T1 + 0.75, (d, F) => { if (hit) F.gsay('tower', 1.8); }],
      ],
      end: (F, d) => {
        const G = F.gronn;
        this.M.clear();
        F.aimCam(G.c);
        if (hit) { F.pinDown(1.2, d); return; }
        if (miss) { G.go('stuck'); G.stuckT = 1.7; F.counterT = 1.7; F.counterFrom = 'hammer'; F.kit.st = Math.min(1, F.kit.st + 0.1); return; }
        G.go('recover'); G.recoverT = 0.7;
      },
    };
    return m;
  }

  // С высоты дом везёт героя вниз, до земли
  move(d, dt) {
    const F = this.F, gy = F.ground(d.o.x, d.o.z), y = d.o.y;
    if (d.t > T0 && d.o.y > gy) d.o.y = lerp(d.data.y0, gy, smoothstep(T0, T1 - 0.04, d.t));
    d.vel.set(0, dt > 1e-4 ? clamp((d.o.y - y) / dt, -500, 0) : 0, 0);
    if (!this.M.on) return;
    const t = d.t;
    // По дороге верхушка сносит всё, что задела
    this.M.along(this.M.len * 0.9, _p);
    if (t < T0 && t > 0.15 && F.time - this.hitT > 0.07) {
      this.hitT = F.time;
      F.chain.ram(_p.clone(), _v.copy(_p).addScaledVector(this.u, 12).clone(), 220);
      F.world.dust.burst(this.M.along(this.M.len * (0.2 + Math.random() * 0.5), _c), 2, { size: [3, 8], speed: 5, life: [0.8, 2], color: 0xb0a698 });
    }
    if (t >= T0) this.fold(d);
  }

  // Руки на изломе: дом продолжает его полёт
  grip() {
    if (!this.M.on) return;
    const F = this.F, G = F.gronn, R = F.gr, D = F.duo;
    if (D.t > T1) { R.uncontact(); return; }
    D.at(0, 1.1, 0, _v);
    this.u.subVectors(_v, G.root.position);
    if (this.u.length() > 3) this.u.normalize(); else this.u.copy(D.f).multiplyScalar(Math.cos(E)).addScaledVector(UP, -Math.sin(E));
    this.u.applyAxisAngle(_w.crossVectors(this.u, UP).normalize(), D.t < T0 ? lift(D.t) : 0);
    const B = this.M.B.copy(G.root.position).addScaledVector(this.u, HOLD);
    this.M.u.copy(this.u);
    this.M.place();
    const hand = (s) => (out) => out.copy(B).addScaledVector(D.l, s * 0.42).addScaledVector(this.u, 0.1);
    R.contact('armR', hand(-1), { w: 1, rate: 60 });
    R.contact('armL', hand(1), { w: 1, rate: 60 });
  }

  // Этаж за этажом: всё, что дошло до земли, — в обломки
  fold(d) {
    const F = this.F, M = this.M, city = F.world.city, room = _v.copy(d.at(0, 0.6, 0, _p)).sub(M.B).dot(this.u);
    const off = M.items.filter((s) => !s.gone && !s.of && s.type !== 'core' && s.y0 + s.h * 0.55 > room);
    if (!off.length) return;
    const p = d.at(0, 1, 0, _p).clone(), dir = this.u.clone();
    M.group.updateMatrixWorld(true);
    city.shatter(M.few(off, 3), M.group.matrix, p, dir, 46, 0);
    for (const s of M.items) if (s.of && off.includes(s.of)) off.push(s);
    for (const s of off) {
      s.gone = true;
      const i = M.items.indexOf(s);
      for (const part of M.group.children) { part.setMatrixAt(i, ZERO); part.instanceMatrix.needsUpdate = true; }
    }
    F.gore.chunks(p.clone(), _w.set(Math.random() - 0.5, 0.8, Math.random() - 0.5).normalize(), 12, 26, 1.4);
    F.world.dust.burst(p, 7, { size: [5, 14], speed: 20, life: [1, 3], color: 0xa89f92, flat: true });
    F.world.audio?.crumble?.(1, 'concrete', p.clone());
    F.world.audio?.glass?.(0.6, p.clone());
    F.fx.play('slam', { gain: 0.6, pos: p, rate: 0.8 });
    F.dir.push(_w.copy(dir), 0.5);
  }

  finish(d) {
    const M = this.M, rest = M.items.filter((s) => !s.gone && !s.of && s.type !== 'core');
    if (rest.length) this.F.world.city.shatter(M.few(rest, 4), M.group.matrix, d.at(0, 1, 0, _p).clone(), this.u.clone(), 46, 0);
    M.remove();
  }

  boom(d, k) {
    const F = this.F, W = F.world, p = d.at(0, 1, 0, _p).clone();
    F.fx.play('bigBoom', { gain: k, pos: p });
    F.fx.play('slam', { gain: k, pos: p, rate: 0.65 });
    F.fx.play('titanTear', { gain: 0.8 * k, pos: p, rate: 0.7 });
    W.effects.air?.(p.clone(), { type: 'shell', radius: 60 * k, life: 0.9, amp: 0.05 });
    W.effects.air?.(p.clone().setY(p.y - 0.6), { type: 'flat', radius: 90 * k, life: 1, amp: 0.03 });
    F.kit.windows(p, 60);
    // Второй удар снят вплотную: пыль уходит кольцом, середина чистая
    const R = k < 1 ? 15 : 5, n = k < 1 ? 2 : 3;
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; W.dust.burst(_c.set(p.x + Math.cos(a) * R, p.y, p.z + Math.sin(a) * R), n, { size: [5, 15], speed: 24 * k, life: [1.2, 3.4], dir: _w.set(Math.cos(a), 0.15, Math.sin(a)).clone(), color: 0xa89f92 }); }
  }

  // Удар кулаков сдувает пыль: в кадре — они двое
  sweep(p, r) {
    const D = this.F.world.dust, O = D.origin;
    for (let i = 0; i < D.max; i++) {
      if (D.maxLife[i] <= 0) continue;
      const j = i * 3, x = D.aPos[j] + O.x - p.x, z = D.aPos[j + 2] + O.z - p.z, d = Math.hypot(x, z);
      if (d > r) continue;
      const k = 1 - d / r, v = 26 / Math.max(d, 1);
      D.vel[j] += x * v; D.vel[j + 2] += z * v;
      D.life[i] = Math.max(D.life[i], D.maxLife[i] * (0.55 + 0.33 * k));
    }
  }

  clear() { this.take = null; this.M.clear(); }
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
