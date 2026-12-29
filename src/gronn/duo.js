import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../utils.js';
import { ease, mirror } from './rig.js';
import { GAITS } from './gait.js';
import { glowSprite } from '../story/props.js';

// Парный приём: оба тела идут по одной партитуре в общих осях, поэтому кулак встречает челюсть, а не воздух рядом.
// Оси приёма: начало o (точка на земле), f — от Гронна к герою, l — влево от Гронна, вверх — вверх. Метры настоящие.
//   g, h:  [[t, x, y, z, поворот, наклон, крен, ход], …]  — где стоят подошвы Гронна и героя (герой по умолчанию лицом к нему)
//   gp, hp: [[t, поза, ход], …]
//   hit:   [[t, { by: 'g.armR', at: 'h.jaw', dmg, k, dir, stop }], …] — удар: конечность сама доходит до точки
//          with: 'g.head' вместо by — бьёт лбом, коленом, плечом: к точке подаётся всё тело
//   con:   [[t0, t1, 'h.armL', 'g.wristR', вес], …]        — контакт без удара
//   grip:  [[t0, t1, 'g.armR', 'h.throat'], …]             — тело висит в этой руке
//   rate:  [[t, темп], …]   ev: [[t, fn(duo)], …]
//   gait:  { g: 'calm', h: 'hurt' } — кто идёт сам и какой походкой (gait.js): ноги и руки ведёт она, пока тело движется
//   cam:   [[t, x, y, z, взгляд, угол, крен, ход], …]      — x > 0: с той стороны, где камера уже стоит
//   camSide: 1 — камера с правой руки героя (и меняет сторону вместе с side)
//   grab:  fn(duo) — свой захват каждый кадр (руки на вырванной башне)
//   charge: [t0, t1, t2, 'h.armR'] — кулак героя копит силу (свет и воздух сходятся к нему) с t0, полон к t1, в t2 отдаёт её удару
//   combo: { hit, a, b, go, H, skip } — удары по одному на нажатие: окно a…b ждёт ЛКМ, go — начало второго (hero.js)
//   stream: [t0, x, y, z, v] — с этого мига герой рвётся туда, и плащ стелется за ним ровно (ветер v м/с), без хлыста на ударе
// side = -1 — тот же приём с другой руки: всё отражается.

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _d = new THREE.Vector3(), _l = new THREE.Vector3();
const _g = new THREE.Vector3(), _h = new THREE.Vector3(), _ax = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();

// Точки тела: кость и сдвиг в осях тела (метры в росте героя)
export const POINTS = {
  head: ['Head', 0, 0.09, 0.02], jaw: ['Head', 0, 0.02, 0.09], face: ['Head', 0, 0.06, 0.11], crown: ['Head', 0, 0.2, 0], nape: ['Neck', 0, 0.03, -0.07],
  throat: ['Neck', 0, 0.0, 0.05], chest: ['Spine2', 0, 0.02, 0.14], front: ['Spine2', 0, -0.13, 0.27], belly: ['Spine', 0, 0.05, 0.13], liver: ['Spine1', -0.12, -0.02, 0.08], spleen: ['Spine1', 0.12, -0.02, 0.08],
  back: ['Spine2', 0, 0.02, -0.14], loin: ['Spine', 0, 0, -0.12], shR: ['RightArm', -0.04, 0, 0], shL: ['LeftArm', 0.04, 0, 0],
  wristR: ['RightHand', 0, 0, 0], wristL: ['LeftHand', 0, 0, 0], elR: ['RightForeArm', 0, 0, 0], elL: ['LeftForeArm', 0, 0, 0],
  ankR: ['RightFoot', 0, 0.03, 0], ankL: ['LeftFoot', 0, 0.03, 0], knR: ['RightLeg', 0, 0, 0], knL: ['LeftLeg', 0, 0, 0], hips: ['Hips', 0, 0, 0],
};
const swapN = (n) => (n.endsWith('R') ? n.slice(0, -1) + 'L' : n.endsWith('L') ? n.slice(0, -1) + 'R' : n === 'liver' ? 'spleen' : n === 'spleen' ? 'liver' : n);
const FROM = { armR: 'RightArm', armL: 'LeftArm', legR: 'RightUpLeg', legL: 'LeftUpLeg' };
const HAND = { armR: ['RightForeArm', 'RightHand'], armL: ['LeftForeArm', 'LeftHand'], legR: ['RightLeg', 'RightFoot'], legL: ['LeftLeg', 'LeftFoot'] };

export class Duo {
  constructor(F) {
    this.F = F;
    this.m = null;
    this.o = new THREE.Vector3();
    this.f = new THREE.Vector3(0, 0, 1);
    this.l = new THREE.Vector3(1, 0, 0);
    this.vel = new THREE.Vector3();
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, roll: 0 };
    this.B = {
      g: { pos: new THREE.Vector3(), q: new THREE.Quaternion(), dp: new THREE.Vector3(), dq: new THREE.Quaternion(), fix: new THREE.Vector3(), want: new THREE.Vector3(), pull: new THREE.Vector3(), n: 0 },
      h: { pos: new THREE.Vector3(), q: new THREE.Quaternion(), dp: new THREE.Vector3(), dq: new THREE.Quaternion(), fix: new THREE.Vector3(), want: new THREE.Vector3(), pull: new THREE.Vector3(), n: 0 },
    };
    this.halo = glowSprite(new THREE.Color(1, 0.72, 0.36), 1, { soft: 0.16 });
    this.halo.visible = false;
    this.halo.renderOrder = 8;
    this.drive = () => this.heroDrive();
    this.pts = {};
  }

  get on() { return !!this.m; }

  rig(b) { return b === 'g' ? this.F.gr : this.F.hr; }
  root(b) { return b === 'g' ? this.F.gronn.root : this.F.player.root; }
  S(b) { return b === 'g' ? this.F.gronn.S : 1; }

  // m — партитура. o, f — оси; side — с какой руки; camK — сторона камеры (0 — сама)
  start(m, { o, f, side = 1, t = 0, blend = 0.14, cam = true, camS = 0, done = null, data = {} } = {}) {
    const F = this.F, P = F.player, G = F.gronn;
    if (this.m) this.stop(false);
    this.m = m;
    this.t = t;
    this.tr = 0;
    this.side = side;
    this.done = done;
    this.data = data;
    this.stopT = 0;
    this.speed = 1;
    this.evN = 0;
    this.hitN = 0;
    this.o.copy(o);
    this.f.copy(f).setY(0).normalize();
    this.l.crossVectors(UP, this.f);
    this.vel.set(0, 0, 0);
    this.blend = blend;
    this.useCam = cam && !!m.cam;
    const M = side < 0;
    this.gp = M ? m.gp.map(([a, p, e]) => [a, mirror(p), e]) : m.gp;
    this.hp = M ? m.hp.map(([a, p, e]) => [a, mirror(p), e]) : m.hp;
    // Откуда тела пришли: сдвиг тает за blend секунд
    for (const [b, keys] of [['g', m.g], ['h', m.h]]) {
      const B = this.B[b], r = this.root(b);
      this.place(b, keys, t);
      B.dp.copy(r.position).addScaledVector(UP, -this.S(b)).sub(B.pos);
      B.dq.copy(r.quaternion).multiply(_q.copy(B.q).invert());
      if (B.dp.lengthSq() > 900) B.dp.set(0, 0, 0);
      // Издалека тело долетает, а не перескакивает: чем дальше, тем дольше, но до первого удара успевает
      const hit = m.hit?.find((H) => H[0] > t + 0.02);
      B.bl = blend > 0 ? Math.min(Math.max(blend, Math.min(B.dp.length() / 55, 0.3)), hit ? Math.max(0.04, (hit[0] - t) * 0.88) : 0.3) : 0;
      B.fix.set(0, 0, 0);
      B.pull.set(0, 0, 0);
      B.last = null;
    }
    F.gr.play(this.gp, { t, blend: Math.max(blend, 0.05), lag: m.lag ?? 1 });
    F.hr.play(this.hp, { t, blend: Math.max(blend, 0.05), lag: m.lag ?? 1 });
    F.gr.uncontact(); F.hr.uncontact();
    if (blend === 0) for (const R of [F.gr, F.hr]) { R.from = null; R.w = 1; R.tick(0, 0); }
    if (m.gait) for (const b in m.gait) {
      // Кадр начинается на ходу — сразу с шага
      this.place(b, m[b], t + 0.05);
      _v.copy(this.B[b].pos);
      this.place(b, m[b], t);
      this.rig(b).walk(GAITS[m.gait[b]], blend === 0 ? _v.sub(this.B[b].pos).setY(0).length() / 0.05 : 0, m.phase?.[b] || 0);
    }
    P.driven = this.drive;
    P.captured = null;
    P.blow = null;
    P.knockT = 0; P.punchT = -1; P.dashT = 0; P.charge = 0; P.downK = 0;
    P.slamming = P.falling = P.lasering = P.boosting = false;
    P.lockDir = null;
    P.barrel = 0;
    P.reel.ext = false;
    if (P.held) G.dropHeld();
    G.enterDuo();
    // Камера — с той стороны, где уже стоит
    _v.subVectors(F.camera.position, this.o);
    // camSide: удар видно только со стороны бьющей руки
    this.camS = camS || (m.camSide ? m.camSide * side : _v.dot(this.l) >= 0 ? 1 : -1);
    this.camR = 0;
    if (this.useCam && !camS) this.pickSide();
    this.lookP = null;
    this.dt = 0;
    this.B.g.was = this.B.h.was = null;
    while (this.evN < (m.ev?.length || 0) && m.ev[this.evN][0] < t) this.evN++;
    while (this.hitN < (m.hit?.length || 0) && m.hit[this.hitN][0] < t) this.hitN++;
    this.apply();
    this.camI = -1;
    if (this.useCam) { this.camera(0); F.dir[m.scene ? 'scene' : 'rail'] = this.shot; }
    // Призраки рывка в парном приёме легли бы пятнами на тела
    for (const q of F.world.effects.ghosts) q.t = 1;
    // Кости встанут на новое место только в final: туда камера и посмотрит, а не туда, где тела стояли раньше
    this.first = true;
  }

  // Стена на стороне камеры — другая сторона; и там стена — кадр поворачивается вокруг пары, пока не встанет
  // на свободное место. Своего кадра не бросаем: обычная камера в это время смотрит куда попало
  pickSide() {
    if (this.m.camLock) { this.camR = 0; return; }   // место уже выбрано вместе с ударом
    const G = this.F.gronn, C = this.m.cam, base = this.data.to || this.o, o = _a.copy(base).addScaledVector(UP, 1.6).clone();
    const bad = (s, r) => {
      let n = 0;
      this.camS = s; this.camR = r;
      for (const c of C) if (G.walled(this.camAt(c[1], c[2], c[3], _p).sub(this.o).add(base), o)) n++;
      return n / C.length;
    };
    const s0 = this.camS;
    let best = 9, S = s0, R = 0;
    for (const r of [0, 0.6, -0.6, 1.15, -1.15]) for (const s of [s0, -s0]) {
      // Между ударами герой ждёт нажатия: за спину Гронна кадр не заводим, он закрыл бы и героя, и кулак
      const k = bad(s, r) + Math.abs(r) * 0.08 + (s === s0 ? 0 : this.m.camSide ? 0.3 : 0.04) + (this.m.combo && r * s < 0 ? Math.abs(r) * 0.9 : 0);
      if (k < best) { best = k; S = s; R = r; }
      if (best < 0.05) break;
    }
    this.camS = S; this.camR = R;
  }

  // Место камеры: сторона и поворот вокруг пары
  camAt(x, y, z, out) {
    x *= this.camS;
    if (this.camR) { const c = Math.cos(this.camR), n = Math.sin(this.camR), d = z - 0.9; z = 0.9 + x * n + d * c; x = x * c - d * n; }
    return this.at(x, y, z, out);
  }

  // Точка из осей приёма в мир
  at(x, y, z, out) { return out.copy(this.o).addScaledVector(this.l, x).addScaledVector(UP, y).addScaledVector(this.f, z); }
  dirOf(d, out) { return out.set(0, 0, 0).addScaledVector(this.l, d[0] * this.side).addScaledVector(UP, d[1]).addScaledVector(this.f, d[2]).normalize(); }

  place(b, keys, t) {
    const B = this.B[b], last = keys.length - 1;
    let i = 0;
    while (i < last && keys[i + 1][0] <= t) i++;
    const A = keys[i], N = keys[Math.min(last, i + 1)], k = i === last || t <= A[0] ? 0 : ease(N[7], (t - A[0]) / Math.max(1e-4, N[0] - A[0]));
    const g = (n) => lerp(A[n] || 0, N[n] || 0, k), s = this.side;
    this.at(g(1) * s, g(2), g(3), B.pos);
    const yaw = Math.atan2(this.f.x, this.f.z) + (b === 'h' ? Math.PI : 0) + g(4) * s;
    B.q.setFromEuler(_e.set(g(5), yaw, g(6) * s, 'YXZ'));
  }

  rateAt(t) {
    const R = this.m.rate;
    if (!R) return 1;
    if (t <= R[0][0]) return R[0][1];
    for (let i = 1; i < R.length; i++) if (t < R[i][0]) return lerp(R[i - 1][1], R[i][1], (t - R[i - 1][0]) / (R[i][0] - R[i - 1][0]));
    return R[R.length - 1][1];
  }

  // До хода героя, в настоящем времени
  tick(rdt) {
    const m = this.m, F = this.F;
    if (!m) return;
    this.tr += rdt;
    let rate = this.rateAt(this.t) * this.speed;
    if (this.stopT > 0) { this.stopT -= rdt; rate = Math.min(rate, 0.04); }
    this.rate = rate;
    F.timeScale = clamp(rate, 0.04, 1);
    F.slowT = 0;
    const t0 = this.t;
    this.dt = rdt * rate;
    this.rdt = rdt;
    this.t += this.dt;
    // Оси едут вместе с приёмом (несёт сквозь дома, тащит по улице)
    m.move?.(this, rdt * rate, rdt);
    if (this.m !== m) return;
    const E = m.ev || [];
    while (this.m === m && this.evN < E.length && E[this.evN][0] <= this.t) E[this.evN++][1](this, F);
    if (this.m !== m) return;
    const H = m.hit || [];
    this.apply();
    this.cloth();
    while (this.m === m && this.hitN < H.length && H[this.hitN][0] <= this.t) this.strike(H[this.hitN++][1]);
    if (this.m !== m) return;
    for (const b of ['g', 'h']) {
      const r = this.rig(b);
      r.t = t0;
      r.tick(rdt, rate);
      r.t = this.t;
    }
    if (this.useCam) this.camera(rdt);
    if (this.t >= m.len) this.finish();
  }

  // Прыжок к мигу t той же партитуры: тела доходят туда за blend секунд, а не перескакивают
  jump(t, blend = 0.12) {
    const m = this.m, F = this.F;
    for (const [b, keys] of [['g', m.g], ['h', m.h]]) {
      const B = this.B[b], r = this.root(b);
      this.place(b, keys, t);
      B.dp.copy(r.position).addScaledVector(UP, -this.S(b)).sub(B.pos);
      B.dq.copy(r.quaternion).multiply(_q.copy(B.q).invert());
      B.bl = blend;
      B.fix.set(0, 0, 0);
      B.last = null;
    }
    this.t = t;
    this.tr = 0;
    F.gr.play(this.gp, { t, blend, lag: m.lag ?? 1 });
    F.hr.play(this.hp, { t, blend, lag: m.lag ?? 1 });
  }

  finish() {
    const cb = this.done, m = this.m, F = this.F;
    this.stop();
    m.end?.(F, this);
    cb?.(this);
  }

  stop(clean = true) {
    const F = this.F, P = F.player;
    const m = this.m;
    if (!m) return;
    this.m = null;
    this.streaming = false;
    if (m.charge) this.uncharge();
    P.clothVel = F.gronn.clothVel = null;
    if (F.dir.rail === this.shot) F.dir.rail = null;
    if (F.dir.scene === this.shot) F.dir.scene = null;
    if (P.driven === this.drive) P.driven = null;
    P.poseQ = null;
    P.quat.copy(P.root.quaternion);
    P.facing.set(0, 0, 1).applyQuaternion(P.quat).setY(0);
    if (P.facing.lengthSq() < 0.01) P.facing.copy(this.f).negate();
    P.facing.normalize();
    const gy = F.ground(P.pos.x, P.pos.z);
    if (P.pos.y < gy + 0.3 && F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 2) < gy + 1) P.pos.y = gy;
    P.grounded = P.pos.y < gy + 0.6;
    F.gronn.poseQ = null;
    F.timeScale = 1;
    F.gr.uncontact(); F.hr.uncontact();
    if (clean) { F.gr.release(0.22); F.hr.release(0.16); }
    F.gronn.leaveDuo();
  }

  // Тела — на свои места: до анимаций этого кадра
  apply() {
    const m = this.m, F = this.F, P = F.player, G = F.gronn;
    for (const [b, keys] of [['g', m.g], ['h', m.h]]) {
      const B = this.B[b], w = B.bl > 0 ? 1 - ease('io', this.tr / B.bl) : 0;
      this.place(b, keys, this.t);
      if (w > 0) {
        B.pos.addScaledVector(B.dp, w);
        B.q.premultiply(_q2.identity().slerp(B.dq, w));
      }
    }
    P.pos.copy(this.B.h.pos);
    P.poseQ = (P.poseQ || new THREE.Quaternion()).copy(this.B.h.q);
    G.pos.copy(this.B.g.pos);
    G.poseQ = (G.poseQ || new THREE.Quaternion()).copy(this.B.g.q);
    _v.copy(this.f).applyQuaternion(_q.identity());
    G.facing.copy(this.f);
    P.facing.copy(this.f).negate();
    P.vel.copy(this.vel);
    G.vel.copy(this.vel);
    // Идёт сам: скорость — от пути, ноги шагают обычной анимацией
    const W = m.walk || (m.gait && Object.keys(m.gait).join(''));
    if (W && this.dt > 1e-4) for (const [b, T] of [['g', G], ['h', P]]) {
      const B = this.B[b];
      if (W.includes(b)) T.vel.subVectors(B.pos, B.was || B.pos).divideScalar(this.dt).clampLength(0, 30).setY(0);
      B.was = (B.was || new THREE.Vector3()).copy(B.pos);
    }
    F.heroC.copy(P.pos).addScaledVector(UP, 1);
  }

  // Плащ чувствует настоящий путь тела — прыжок, рывок, падение, — а не только езду осей
  cloth() {
    const L = this.m.stream;
    this.streaming = this.on && !!L && this.t >= L[0];
    if (this.dt < 1e-4) return;
    for (const [b, T] of [['g', this.F.gronn], ['h', this.F.player]]) {
      const B = this.B[b];
      if (b === 'h' && L && this.t >= L[0] && T.clothVel) { T.clothVel.lerp(this.dirOf(L.slice(1), _v).multiplyScalar(L[4] || 34), 0.3); B.last?.copy(B.pos); continue; }
      if (!B.last) { B.last = B.pos.clone(); T.clothVel = (T.clothVel || new THREE.Vector3()).copy(this.vel); continue; }
      // Вверх-вниз — вполсилы: в прыжке подол приподнимается, а не встаёт над головой столбом
      _v.subVectors(B.pos, B.last).divideScalar(this.dt).clampLength(0, 40);
      _v.y *= 0.25;
      T.clothVel.lerp(_v, 0.35);
      B.last.copy(B.pos);
    }
  }

  heroDrive() {
    const P = this.F.player;
    P.vel.copy(this.vel);
    P.grounded = true;
    P.falling = false;
    P.groundY = this.F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
  }

  // Точка тела по имени: 'h.jaw'
  point(name, out) {
    const [b, n] = name.split('.');
    const [bone, x, y, z] = POINTS[this.side < 0 ? swapN(n) : n];
    return this.rig(b).point(bone, out, x, y, z);
  }

  limb(name) {
    const [b, n] = name.split('.');
    return [b, this.side < 0 ? swapN(n) : n];
  }

  // Второй проход: захваты и контакты, когда оба уже стоят
  final() {
    const m = this.m, F = this.F;
    if (!m) return;
    const t = this.t;
    for (const b of ['g', 'h']) {
      const B = this.B[b], r = this.root(b);
      r.position.copy(B.pos).addScaledVector(UP, this.S(b));
      r.quaternion.copy(B.q);
      r.updateMatrixWorld(true);
      this.rig(b).uncontact(null, 18);
    }
    this.lunge(t);
    m.grab?.(this);
    let order = ['g', 'h'];
    for (const [t0, t1, by, at] of m.grip || []) if (t >= t0 && t < t1 && by[0] === 'h') { order = ['h', 'g']; void at; }
    for (const [t0, t1, by, at, w = 1] of m.con || []) if (t >= t0 && t < t1) this.join(by, at, 0.02, w);
    for (const [ht, H] of m.hit || []) if (t >= ht - (H.pre ?? 0.11) && t < ht + (H.post ?? 0.06) && H.by) this.join(H.by, H.at, H.by.includes('leg') ? 0.12 : 0.1, 1, 60);
    for (const b of order) {
      this.gripped(b, t);
      const r = this.rig(b);
      r.moved = true;
      r.final();
    }
    // Тот, кого держат, сдвинулся вслед за рукой: его контакты считались уже на месте, а чужие — подтягиваем
    if (order[0] === 'h') F.hr.final();
    if (m.charge) this.charge(m.charge, t);
    if (Number.isFinite(F.player.root.position.x)) F.player.pos.copy(F.player.root.position).addScaledVector(UP, -1);
    F.gronn.pos.copy(F.gronn.root.position).addScaledVector(UP, -this.S('g'));
    F.gronn.c.copy(F.gronn.root.position);
    F.heroC.copy(F.player.root.position);
    if (this.first) {
      this.first = false;
      if (this.useCam) { this.lookP = null; this.camera(0); }
    }
  }

  // Кулак копит силу перед ударом. Мир почти стоит, а свет сходится к кулаку в своём темпе
  charge([t0, t1, t2, by], t) {
    const P = this.F.player, was = P.chargeFx || 0, [, n] = this.limb(by);
    if (t < t0 || (t >= t2 && !was)) return;
    const at = P.chargeAt || (P.chargeAt = new THREE.Vector3()), hand = n === 'armL' ? 'LeftHand' : 'RightHand';
    this.F.hr.point(hand, at);
    this.F.hr.point(HAND[n][0], _a);
    at.addScaledVector(_d.subVectors(at, _a).normalize(), 0.09);
    const A = P.absorb, W = this.F.world;
    if (t >= t2) {
      this.uncharge();
      return;
    }
    const k = P.chargeFx = Math.max(0.01, smoothstep(t0, t1, t) * 0.99);
    // Искры с кулака в почти остановленном мире висят бусами — здесь их нет
    A.world = this.quiet || (this.quiet = Object.create(W, { sparks: { value: { burst() {} } } }));
    A.update((this.rdt || 0) * (1 - Math.min(1, this.rate ?? 1)), k, at, P);
    // Кадр крупный: вместо шара и колец — мягкий свет в самом кулаке
    for (const R of A.rings) R.mesh.visible = false;
    W.effects.glow.material.opacity = 0;
    const H = this.halo;
    if (!H.parent) this.F.scene.add(H);
    H.visible = true;
    H.position.copy(at);
    H.scale.setScalar((0.12 + 0.72 * k * k) * (0.92 + 0.16 * Math.random()));
    // В рывке свет уходит в удар: шар не должен отставать от кулака
    const out = 1 - smoothstep(t2 - 0.05, t2, t);
    H.scale.multiplyScalar(0.35 + 0.65 * out);
    H.material.opacity = Math.min(1, k * 1.6) * out;
    // Свет из кулака ложится на обоих; полон — вспышка и звон
    W.effects.flash(at, 1 + 9 * k * k);
    if (k >= 0.985 && was < 0.985) { W.effects.flash(at, 26); W.audio?.chargeFull?.(); }
  }

  // Всё ушло в удар (или приём оборван): свет и полосы гаснут разом
  uncharge() {
    const P = this.F.player, A = P.absorb;
    A.world = this.F.world;
    for (const s of A.s) s.u = 1;
    for (const R of A.rings) R.mesh.visible = true;
    A.shown = 0;
    A.group.visible = false;
    A.world.effects.glow.material.opacity = 0;   // иначе ещё кадр висит там, где кулак был до рывка
    P.chargeFx = 0;
    P.chargeAt = null;
    this.halo.visible = false;
  }

  // Рука короче, чем надо, — тело подаётся за ударом ровно на недостающее: кулак всегда приходит в цель.
  // Бьёт лбом или плечом (H.with — своя точка) — подаётся всем телом
  lunge(t) {
    const m = this.m, B = this.B;
    for (const b of ['g', 'h']) { B[b].want.set(0, 0, 0); B[b].n = 0; }
    const held = (b) => (m.grip || []).some(([t0, t1, , at]) => t >= t0 && t < t1 && at[0] === b);
    const add = (b, ex, w, max) => {
      // Стоит на земле: вниз не проваливается и высоко не подпрыгивает — остаток добирает второй
      const X = B[b], V = B[b === 'g' ? 'h' : 'g'], k = Math.min(1, max / Math.max(ex.length(), 1e-4)) * w;
      ex.multiplyScalar(k);
      // Второй лежит — в воздух за кулаком не всплывает: бьющий приседает ниже
      const flat = V.pos.y - this.o.y < -0.5;
      const lo = Math.min(0, this.o.y - X.pos.y) - (flat ? (b === 'g' ? 0.2 : 0.12) : 0), hi = b === 'g' && X.pos.y - this.o.y < 0.3 ? 0.25 : 9, y = clamp(ex.y, lo, hi);
      if (!held(b === 'g' ? 'h' : 'g') && Math.abs(ex.y - y) > 0.01) { V.want.y += clamp(y - ex.y, -0.5, flat ? 0.1 : 0.6); V.n++; }
      X.want.x += ex.x; X.want.y += y; X.want.z += ex.z; X.n++;
    };
    const reach = (by, at, stand, w, max) => {
      const [b, limb] = this.limb(by), r = this.rig(b), S = this.S(b);
      // Висит у него на кулаке — не подойти, а подтянуть (gripped)
      if (w < 0.01 || held(b) || (at[0] !== b && held(at[0]))) return;
      this.point(at, _p);
      r.point(FROM[limb], _a);
      _d.subVectors(_p, _a);
      const dl = _d.length(), ex = dl - r.span(limb) * 0.97 - stand * S;
      if (ex <= 0.01) return;
      add(b, _d.multiplyScalar(ex / dl), w, max);
    };
    for (const [ht, H] of m.hit || []) {
      const w = smoothstep(ht - 0.2, ht - 0.03, t);
      if (w <= 0 || t > ht + 0.12) continue;
      if (H.by) reach(H.by, H.at, H.by.includes('leg') ? 0.12 : 0.1, w, 1.4);
      else if (H.with && !held(H.with[0])) {
        this.point(H.at, _p); this.point(H.with, _a);
        _d.subVectors(_p, _a);
        const dl = _d.length(), ex = dl - (H.gap ?? 0.17);
        if (ex > 0.01) add(H.with[0], _d.multiplyScalar(ex / dl), w, 0.9);
      }
    }
    // Захват подтягивает тело, только когда оно не занято ударом
    const busy = { g: B.g.n, h: B.h.n };
    for (const [t0, t1, by, at, w = 1] of m.con || []) if (t >= t0 && t < t1 && w > 0.5 && !busy[by[0]]) reach(by, at, 0.02, smoothstep(t0, t0 + 0.12, t), 0.8);
    for (const b of ['g', 'h']) {
      const X = B[b];
      if (X.n > 1) X.want.divideScalar(X.n);
      const up = X.want.lengthSq() > X.fix.lengthSq();
      X.fix.lerp(X.want, 1 - Math.exp(-(up ? 55 : 9) * (this.rdt || 0)));
      if (X.fix.lengthSq() < 1e-6) continue;
      this.root(b).position.add(X.fix);
      this.root(b).updateMatrixWorld(true);
    }
  }

  // Тело b висит в чужой руке: корень — туда, где его точка совпадёт с кулаком
  // Им бьют об землю: ступня в руке выше асфальта, поэтому тело доворачивается вокруг неё, пока спина не ляжет.
  // Держат за горло — доворачивать нечего, рука опускается сама: вернуть, на сколько
  land(b, at, t) {
    let w = 0;
    for (const [ht, H] of this.m.hit || []) if (H.ground && H.dir && H.dir[1] < -0.4 && H.at[0] === b) w = Math.max(w, smoothstep(ht - 0.1, ht - 0.01, t) * (1 - smoothstep(ht + 0.14, ht + 0.34, t)));
    if (w <= 0) return 0;
    const R = this.root(b), S = this.S(b);
    this.point(at, _g);
    this.point(b + '.chest', _h);
    this.point(b + '.back', _ax);
    _h.add(_ax).multiplyScalar(0.5);
    const gy = this.F.ground(_h.x, _h.z) + 0.17 * S;
    if (_g.y - gy > 3) return 0;
    _h.sub(_g);
    const len = _h.length();
    if (len < 0.55 * S || Math.hypot(_h.x, _h.z) < 0.05) return clamp(gy - _g.y - _h.y, -0.2, 0) * w;
    const from = Math.asin(clamp(_h.y / len, -1, 1)), to = Math.asin(clamp((gy - _g.y) / len, -1, 1));
    _q.setFromAxisAngle(_ax.crossVectors(_h, UP).normalize(), (to - from) * w);
    R.quaternion.premultiply(_q);
    R.position.sub(_g).applyQuaternion(_q).add(_g);
    R.updateMatrixWorld(true);
    return 0;
  }

  gripped(b, t) {
    for (const [t0, t1, by, at, k = 1] of this.m.grip || []) {
      if (t < t0 || t >= t1 || at[0] !== b) continue;
      const [hb, hl] = this.limb(by), w = k * ease('io', (t - t0) / 0.1);
      const bones = HAND[hl];
      this.rig(hb).point(bones[1], _p);
      this.rig(hb).point(bones[0], _a);
      _d.subVectors(_p, _a).normalize();
      _p.addScaledVector(_d, 0.07 * this.S(hb));
      // Поза этого кадра — чтобы точка была там, где будет
      const r = this.rig(b), M = r.m;
      r.back(M.j);
      M.group.updateWorldMatrix(true, false);
      r.pose(M.j);
      M.skinned?.sync(M);
      this.point(at, _a);
      this.root(b).position.addScaledVector(_l.subVectors(_p, _a), w);
      this.root(b).updateMatrixWorld(true);
      const low = this.land(b, at, t);
      // Бьёт второй рукой, а та не достаёт: подтягивает его к себе, держащий локоть сгибается
      const pull = this.B[b].pull;
      _l.set(0, low, 0);
      for (const [ht, q] of this.m.hit || []) {
        if (!q.by || q.by[0] !== hb || q.at[0] !== b || t > ht + 0.12) continue;
        const u = smoothstep(ht - 0.2, ht - 0.03, t), n = this.limb(q.by)[1];
        if (u <= 0) continue;
        this.point(q.at, _p);
        this.rig(hb).point(FROM[n], _a);
        const dl = _d.subVectors(_p, _a).length(), ex = dl - (this.rig(hb).span(n) * 0.97 + 0.1 * this.S(hb));
        if (ex > 0.01) _l.addScaledVector(_d, -Math.min(ex, 0.9) * u / dl);
      }
      pull.lerp(_l, 1 - Math.exp(-(_l.lengthSq() > pull.lengthSq() ? 50 : 8) * (this.rdt || 0)));
      if (pull.lengthSq() < 1e-4) continue;
      this.root(b).position.add(pull);
      this.root(b).updateMatrixWorld(true);
      // Кулак остаётся на горле: держащая рука сгибается вслед за телом. Контакт разовый — в следующий кадр не тянется
      const H = this.rig(hb), c = H.con[hl];
      c.fn = (out) => { this.point(at, out); H.point(FROM[hl], _a); out.addScaledVector(_d.subVectors(out, _a).normalize(), -0.07 * this.S(hb)); };
      c.w = 1; c.to = 0; c.pole = null;
      H.moved = true;
      H.final();
      c.fn = null; c.w = 0;
    }
  }

  // Конечность by тянется к точке at; stand — на сколько запястье не доходит (кулак впереди него)
  join(by, at, stand, w = 1, rate = 34) {
    const [b, limb] = this.limb(by), r = this.rig(b), S = this.S(b);
    const from = FROM[limb];
    r.contact(limb, (out) => {
      this.point(at, out);
      r.point(from, _a);
      _d.subVectors(out, _a).normalize();
      out.addScaledVector(_d, -stand * S);
    }, { w, rate });
    r.con[limb].w = Math.max(r.con[limb].w, rate > 50 ? 0.35 : 0);
  }

  strike(H) {
    const F = this.F;
    this.stopT = Math.max(this.stopT, H.stop ?? 0.05);
    this.point(H.at, _p);
    this.dirOf(H.dir || (H.by?.[0] === 'h' ? [0, 0, -1] : [0, 0, 1]), _d);
    F.duoHit(H, _p.clone(), _d.clone(), this);
  }

  // ---------------------------------------------------------------- кадр приёма
  camera(rdt) {
    const C = this.m.cam, t = this.t, last = C.length - 1, S = this.shot;
    let i = 0;
    while (i < last && C[i + 1][0] <= t) i++;
    if (i !== this.camI) { if (C[i][7] === 'cut') { this.F.dir.cut(); this.lookP = null; } this.camI = i; }
    const A = C[i], N = C[Math.min(last, i + 1)], k = i === last || t <= A[0] ? 0 : ease(N[7], (t - A[0]) / Math.max(1e-4, N[0] - A[0]));
    const g = (n, d = 0) => lerp(A[n] ?? d, N[n] ?? d, k);
    this.camAt(g(1), g(2), g(3), S.pos);
    this.look(A[4], _p);
    if (k > 0) this.look(N[4], _v), _p.lerp(_v, k);
    // Взгляд чуть отстаёт от тел: так водит оператор, а не прицел
    this.lookP = (this.lookP || _p.clone()).add(_v.copy(this.vel).multiplyScalar(rdt * (this.rate ?? 1)));
    this.lookP.lerp(_p, this.m.tight ? 1 : 1 - Math.exp(-14 * rdt));
    S.look.copy(this.lookP);
    S.fov = g(5, 50) - this.F.fx.zoom * 0.5;
    S.roll = g(6) * this.camS;
    const gy = this.F.ground(S.pos.x, S.pos.z) + 0.35;
    if (S.pos.y < gy) S.pos.y = gy;
  }

  look(L, out) {
    if (Array.isArray(L)) return this.at(L[0] * this.camS, L[1], L[2], out);
    if (L === 'mid') return out.lerpVectors(this.B.g.pos, this.B.h.pos, 0.5).addScaledVector(UP, 1.45);
    return this.point(L, out);
  }
}
