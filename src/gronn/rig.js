import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../utils.js';
import { gaitPose } from './gait.js';

// Тело бойца поверх обычной анимации рига (HeroModel.animate → overlay). Поза пишется так, как её ставит аниматор:
// корпус — углами, а кисти и ступни — точками в осях тела (x — влево, y — вверх от подошв, z — вперёд, метры в росте
// героя), локти и колени доводит обратная кинематика:
//   { py, px, pz: таз ниже, вбок, вперёд (вес на ногу),
//     pel, sp, ch, nk: [x, y, z],  таз, поясница, грудь, шея (x > 0 — наклон вперёд, y > 0 — поворот влево)
//     hR, hL: [x, y, z],           запястья; eR, eL — куда смотрят локти; gR, gL — кулак (1) или ладонь (0)
//     fR, fL: [x, y, z],           подошвы; kR, kL — куда смотрят колени; aR, aL — носок вниз; oR, oL — носок наружу }
// Чего в позе нет, то остаётся обычной анимации. Приём — дорожка ключей [секунда, поза, ход].
//
// Поза — только намерение. Живым тело делают пять вещей поверх неё:
//   — удар рождается от земли: таз идёт раньше ключа, за ним поясница, грудь, последней рука (CHAN);
//   — кисти и ступни ходят дугами вокруг плеча и бедра, а не по прямой (arc);
//   — у корпуса и рук есть масса: пружина проскакивает позу и возвращается (spring);
//   — тело толкнули — руки, голова и грудь отстают от таза (inertia, impact);
//   — ступни стоят на земле, а не едут по ней: ушёл таз — нога переступает (plant); на ходу — походка (gait.js).

const POLE_E = { R: [-0.55, -0.75, -0.35], L: [0.55, -0.75, -0.35] };
const POLE_K = { R: [-0.18, 0, 1], L: [0.18, 0, 1] };
export const PL = 0, SP = 6, CH = 9, NK = 12, AR = 15, AL = 22, LR = 29, LL = 37, N = 45;
// Начало, длина, на сколько канал опережает ключ (с)
const CHAN = [[PL, 6, 0.05], [SP, 3, 0.034], [CH, 3, 0.016], [NK, 3, -0.012], [AR, 7, 0], [AL, 7, 0.01], [LR, 8, 0.04], [LL, 8, 0.04]];
const NC = CHAN.length;
// Откуда растут конечности: вокруг этих точек идут дуги
const SHO = { [AR]: [-0.19, 1.47, 0], [AL]: [0.19, 1.47, 0] }, HIP = { [LR]: [-0.1, 0.98, 0], [LL]: [0.1, 0.98, 0] };
// Пружины: частота (Гц), затухание, упреждение — в приёме и в стойке
const SPR = { trunk: [6.2, 0.56, 1.5], arm: [10, 0.62, 1.5], leg: [13, 0.85, 1.6] };
const EASE = {
  io: (k) => k * k * (3 - 2 * k),
  in: (k) => k * k * k,
  out: (k) => 1 - (1 - k) * (1 - k) * (1 - k),
  lin: (k) => k,
  // Склейка: до ключа — прежнее, с ключа — новое
  cut: () => 0,
  // Удар: до последнего копится и срывается
  snap: (k) => k * k * k * k * (5 - 4 * k),
  // Проскок и возврат: тяжёлое тело не встаёт в позу сразу
  back: (k) => { const u = k - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; },
};
export const ease = (name, k) => (EASE[name] || EASE.io)(clamp(k, 0, 1));

export const newPose = () => ({ v: new Float32Array(N), w: new Float32Array(NC) });
const done = new WeakMap();
export function compile(p) {
  let c = done.get(p);
  if (c) return c;
  c = newPose();
  const { v, w } = c;
  const put = (i, a, d) => { const s = a || d; v[i] = s[0]; v[i + 1] = s[1] || 0; v[i + 2] = s[2] || 0; };
  if (p.py !== undefined || p.pel || p.sp || p.ch || p.nk) {
    w[0] = w[1] = w[2] = w[3] = 1;
    v[0] = p.py || 0; v[1] = p.px || 0; v[2] = p.pz || 0;
    put(PL + 3, p.pel, [0, 0, 0]); put(SP, p.sp, [0, 0, 0]); put(CH, p.ch, [0, 0, 0]); put(NK, p.nk, [0, 0, 0]);
  }
  for (const [s, i, c0] of [['R', AR, 4], ['L', AL, 5]]) {
    const h = p['h' + s];
    if (!h) continue;
    w[c0] = p['w' + s] ?? 1;
    put(i, h); put(i + 3, p['e' + s], POLE_E[s]);
    v[i + 6] = p['g' + s] ?? 1;
  }
  for (const [s, i, c0] of [['R', LR, 6], ['L', LL, 7]]) {
    const f = p['f' + s];
    if (!f) continue;
    w[c0] = 1;
    put(i, f); put(i + 3, p['k' + s], POLE_K[s]);
    v[i + 6] = p['a' + s] || 0;
    v[i + 7] = p['o' + s] ?? 0.15;
  }
  done.set(p, c);
  return c;
}

const flip = (a) => (a ? [-a[0], a[1], a[2]] : a);
const turn = (a) => (a ? [a[0], -(a[1] || 0), -(a[2] || 0)] : a);
const mirrored = new WeakMap();
// Та же поза с другой руки
export function mirror(p) {
  if (mirrored.has(p)) return mirrored.get(p);
  const o = {};
  for (const k in p) {
    if (k === 'py' || k === 'pz') o[k] = p[k];
    else if (k === 'px') o.px = -p.px;
    else if (k === 'pel' || k === 'sp' || k === 'ch' || k === 'nk') o[k] = turn(p[k]);
    else {
      const n = k[0] + (k[1] === 'R' ? 'L' : 'R');
      o[n] = Array.isArray(p[k]) ? flip(p[k]) : p[k];
    }
  }
  mirrored.set(p, o);
  mirrored.set(o, p);
  return o;
}
// Поза a, поправленная тем, что задано в b
export const mix = (a, b) => ({ ...a, ...b });

// Точка на конечности идёт дугой вокруг её корня S: рука — от плеча, нога — от бедра
function arc(A, B, i, k, S, out) {
  const ax = A[i] - S[0], ay = A[i + 1] - S[1], az = A[i + 2] - S[2], bx = B[i] - S[0], by = B[i + 1] - S[1], bz = B[i + 2] - S[2];
  const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz), c = la * lb > 0.004 ? (ax * bx + ay * by + az * bz) / (la * lb) : 1;
  const an = Math.acos(clamp(c, -1, 1));
  if (an < 0.12 || an > 2.85) { for (let q = 0; q < 3; q++) out[i + q] = lerp(A[i + q], B[i + q], k); return; }
  const s = Math.sin(an), wa = Math.sin((1 - k) * an) / s / la, wb = Math.sin(k * an) / s / lb, l = lerp(la, lb, k);
  out[i] = S[0] + (ax * wa + bx * wb) * l;
  out[i + 1] = S[1] + (ay * wa + by * wb) * l;
  out[i + 2] = S[2] + (az * wa + bz * wb) * l;
}

const out0 = newPose();
export function sampleKeys(keys, t, out = out0, lead = 1) {
  const last = keys.length - 1;
  for (let c = 0; c < NC; c++) {
    const [at, n, L] = CHAN[c], tt = t + L * lead;
    let i = 0;
    while (i < last && keys[i + 1][0] <= tt) i++;
    const A = compile(keys[i][1]);
    if (i === last || tt <= keys[i][0]) {
      for (let q = at; q < at + n; q++) out.v[q] = A.v[q];
      out.w[c] = A.w[c];
      continue;
    }
    const nx = keys[i + 1], B = compile(nx[1]);
    const k = ease(nx[2], (tt - keys[i][0]) / Math.max(1e-4, nx[0] - keys[i][0]));
    const wa = A.w[c], wb = B.w[c];
    // Канал есть только в одной из поз: значения её, вес растёт или тает
    if (wa <= 0 || wb <= 0) { const V = wa <= 0 ? B.v : A.v; for (let q = at; q < at + n; q++) out.v[q] = V[q]; }
    else {
      for (let q = at; q < at + n; q++) out.v[q] = lerp(A.v[q], B.v[q], k);
      const S = SHO[at] || (HIP[at] && Math.max(A.v[at + 1], B.v[at + 1]) > 0.2 ? HIP[at] : null);
      if (S) arc(A.v, B.v, at, k, S, out.v);
    }
    out.w[c] = lerp(wa, wb, clamp(k, 0, 1));
  }
  return out;
}

const LIMB = {
  armR: { a: 'shR', b: 'elR', up: 'chest', bones: ['RightArm', 'RightForeArm', 'RightHand'], s: 1, ext: 0 },
  armL: { a: 'shL', b: 'elL', up: 'chest', bones: ['LeftArm', 'LeftForeArm', 'LeftHand'], s: 1, ext: 0 },
  legR: { a: 'hipR', b: 'knR', up: 'pelvis', bones: ['RightUpLeg', 'RightLeg', 'RightFoot'], s: -1, ext: 0 },
  legL: { a: 'hipL', b: 'knL', up: 'pelvis', bones: ['LeftUpLeg', 'LeftLeg', 'LeftFoot'], s: -1, ext: 0 },
};
const SIDES = [['armR', AR, 4, 0], ['armL', AL, 5, 1]], FEET = [['legR', LR, 6, 'ankR', 'knR', -1, 0], ['legL', LL, 7, 'ankL', 'knL', 1, 1]];
const JOINTS = ['pelvis', 'spine', 'chest', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ankL', 'hipR', 'knR', 'ankR'];
const TRUNK = [['pelvis', PL + 3, 0], ['spine', SP, 1], ['chest', CH, 2], ['neck', NK, 3]];
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
const TOE = 0.17;         // м: от щиколотки до носка — вокруг него нога перекатывается
const STEP_AT = 0.17;     // м в росте героя: дальше от своего места ступня переступает
const GLIDE = 9;          // м/с в росте героя: быстрее тело летит, а не переступает

const _s = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _gq = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _eu = new THREE.Euler();
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _pl = new THREE.Vector3(), _gs = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Масса на пружине: отставание части тела от толчка (м или рад)
class Lag {
  constructor(hz, z, max) { this.w = hz * 6.283; this.z = z; this.max = max; this.o = new THREE.Vector3(); this.v = new THREE.Vector3(); }
  clear() { this.o.set(0, 0, 0); this.v.set(0, 0, 0); }
  step(a, k, dt) {
    // a — ускорение корня в осях тела; масса отстаёт против него
    this.v.addScaledVector(a, -k * dt).addScaledVector(this.o, -this.w * this.w * dt).multiplyScalar(1 / (1 + 2 * this.z * this.w * dt));
    this.o.addScaledVector(this.v, dt);
    const l = this.o.length();
    if (l > this.max) { this.o.multiplyScalar(this.max / l); this.v.multiplyScalar(0.5); }
  }
}

export class Rig {
  // S — во сколько раз тело больше героя
  constructor(model, S = 1) {
    this.m = model;
    this.S = S;
    this.cur = newPose();                      // что тело показывает
    this.vel = new Float32Array(N);            // скорость каждой величины: пружины
    this.tgt = newPose();                      // куда идёт
    this.w = 0;                 // вес слоя сейчас
    this.wTo = 0;               // и куда идёт
    this.rate = 14;
    this.track = null;          // дорожка поз
    this.t = 0;
    this.lead = 1;
    this.goal = null;           // поза, к которой тело идёт само (стойка)
    this.goalRate = 9;
    this.breath = 0.2;          // тяжёлое дыхание 0..1
    this.time = Math.random() * 10;
    this.seed = Math.random() * 100;
    this.shake = 0;             // дрожь напряжения
    this.buzz = 0;              // тело дрожит в стоп-кадре удара
    this.idle = 1;              // насколько тело «живёт» в стойке: вес с ноги на ногу, руки, голова
    this.j = [0, 0, 0]; this.jv = [0, 0, 0];   // толчок от удара: корпус качнуло и вернуло
    this.n = [0, 0, 0]; this.nv = [0, 0, 0];   // то же у головы: она хлещет сильнее
    this.lookW = 0;             // голова следит за точкой
    this.lookTo = 0;
    this.lookP = new THREE.Vector3();
    this.lookQ = new THREE.Quaternion();
    this.fist = { R: 1, L: 1 };   // без позы руки — кулаки
    this.con = {};
    for (const k in LIMB) this.con[k] = { fn: null, w: 0, to: 0, pole: null, rate: 30 };
    this.base = {};
    for (const n of JOINTS) this.base[n] = new THREE.Quaternion();
    this.baseY = 1;
    this.layer = (j) => { this.keep(j); this.pose(j); };
    // Инерция: корпус, голова, кисти, ступни — у каждого своя частота, иначе всё качается хором
    this.lag = { trunk: new Lag(2.3, 0.42, 0.5), head: new Lag(2.9, 0.38, 0.6), hR: new Lag(2.1, 0.4, 0.34), hL: new Lag(1.8, 0.42, 0.34), fR: new Lag(1.7, 0.45, 0.4), fL: new Lag(2.0, 0.45, 0.4) };
    this.acc = new THREE.Vector3(); this.rv = new THREE.Vector3(); this.rp = new THREE.Vector3(); this.accW = new THREE.Vector3();
    this.rooted = false;
    // Ступни: где стоят в мире
    this.ft = [0, 1].map(() => ({ on: false, p: new THREE.Vector3(), from: new THREE.Vector3(), yaw: 0, yaw0: 0, s: 0, T: 0.25, h: 0, pitch: 0, y: 0 }));
    this.ground = null;         // () → высота земли под телом; null — ступни не держим
    this.onStep = null;         // (точка, сила) — нога встала
    // Походка
    this.gait = null;           // { style, … } — если тело идёт
    this.gaitW = 0;
    this.phase = 0;
    this.gp = newPose();
    this.gspeed = 0;
  }

  attach() { this.m.overlay = this.layer; }

  detach() {
    if (this.m.overlay === this.layer) this.m.overlay = null;
    this.reset();
  }

  reset() {
    this.w = this.wTo = 0;
    this.lookW = this.lookTo = 0;
    this.track = this.goal = this.from = null;
    this.shake = this.buzz = 0;
    for (const a of [this.j, this.jv, this.n, this.nv, this.vel]) a.fill(0);
    this.breath = 0.2;
    this.gait = null; this.gaitW = 0;
    for (const k in this.con) { const c = this.con[k]; c.fn = null; c.w = c.to = 0; }
    this.settle();
    this.shift(0, 0);
  }

  // Тело встало на новое место (склейка, новый кадр): прошлое движение на него не действует
  settle() {
    for (const k in this.lag) this.lag[k].clear();
    this.rooted = false;
    this.acc.set(0, 0, 0); this.rv.set(0, 0, 0);
    for (const f of this.ft) f.on = false;
  }

  // Таз вбок и вперёд: риг умеет только высоту, поэтому кость сдвигается сама
  shift(x, z) {
    const sk = this.m.skinned, h = sk?.byName.Hips;
    if (!h) return;
    const k = sk.hipsParentScale;
    h.bone.position.x = sk.hipsBindPos.x + x / k;
    h.bone.position.z = sk.hipsBindPos.z + z / k;
    this.m.j.pelvis.position.x = x;
    this.m.j.pelvis.position.z = z;
  }

  get on() { return this.w > 0.01; }

  // Приём: дорожка поз с момента t. blend — за сколько слой входит; 0 — сразу (склейка)
  play(keys, { t = 0, lag = 1, blend = 0.08 } = {}) {
    this.from = this.w > 0.05 && blend > 0 ? { v: this.cur.v.slice(), w: this.cur.w.slice() } : null;
    this.fromT = 0;
    this.fromLen = blend;
    this.track = keys;
    this.goal = null;
    this.gait = null;
    this.t = t;
    this.lead = lag;
    this.wTo = 1;
    this.rate = 2.6 / Math.max(blend, 0.01);
    if (this.w < 0.02 || blend === 0) { sampleKeys(keys, t, this.cur, lag); this.vel.fill(0); }
    if (blend === 0) { this.w = 1; this.gaitW = 0; this.settle(); }
  }

  // Стойка: поза, к которой тело приходит само
  hold(pose, { rate = 9, blend = 0.2 } = {}) {
    if (this.goal === pose && this.wTo === 1) return;
    if (this.w < 0.05) { const c = compile(pose); this.cur.v.set(c.v); this.cur.w.set(c.w); this.vel.fill(0); }
    this.track = null;
    this.from = null;
    this.goal = pose;
    this.goalRate = rate;
    this.wTo = 1;
    this.rate = 2.6 / Math.max(blend, 0.01);
  }

  // Отпустить тело обычной анимации
  release(blend = 0.18) {
    this.wTo = 0;
    this.gait = null;
    this.rate = 2.6 / Math.max(blend, 0.01);
    this.uncontact();
  }

  // Идти: style — из gait.js. Скорость и направление берутся с самого тела. null — стоять.
  // v — тело уже идёт с такой скоростью (кадр начинается на ходу), phase — с какой ноги
  walk(style, v = 0, phase = 0) {
    this.gait = style;
    if (!style) return;
    this.wTo = 1; this.rate = Math.max(this.rate, 10);
    if (v > 0) {
      this.m.group.matrixWorld.decompose(_p, _q, _gs);
      this.rv.set(0, 0, v).applyQuaternion(_q);
      this.gspeed = v / this.S; this.gaitW = 1; this.way = 0; this.phase = phase;
    }
  }

  // Конечность тянется к точке мира: fn(out) её даёт. w — насколько
  contact(limb, fn, { w = 1, pole = null, rate = 30 } = {}) {
    const c = this.con[limb];
    c.fn = fn;
    c.to = w;
    c.pole = pole;
    c.rate = rate;
  }

  uncontact(limb = null, rate = 16) {
    for (const k in this.con) if (!limb || k === limb) { this.con[k].to = 0; this.con[k].rate = rate; }
  }

  // x > 0 — согнуло вперёд, y — развернуло, z — завалило
  jolt(x, y = 0, z = 0) { this.jv[0] += x * 14; this.jv[1] += y * 14; this.jv[2] += z * 14; this.nv[0] += x * 9; this.nv[1] += y * 16; this.nv[2] += z * 14; }

  // Удар пришёл в тело: dir — направление в мире, k — сила, part — куда ('head', 'body', 'legs')
  impact(dir, k = 1, part = 'body') {
    this.m.group.matrixWorld.decompose(_p, _q, _gs);
    _u.copy(dir).applyQuaternion(_q.invert());
    const x = _u.x, y = _u.y, z = _u.z, J = this.jv, H = this.nv;
    if (part === 'head') {
      // Голова хлещет по ходу удара, грудь идёт за ней
      H[0] += (z < 0 ? 26 * z : 18 * z) * k - y * 22 * k; H[1] += x * 34 * k; H[2] -= x * 22 * k;
      J[0] += z * 9 * k - y * 8 * k; J[1] += x * 12 * k; J[2] -= x * 9 * k;
    } else {
      // Корпус складывается вокруг кулака: таз уходит, голова и плечи остаются
      J[0] += (-z * 13 - y * 5) * k; J[1] += x * 8 * k; J[2] += x * 7 * k;
      H[0] += -z * 14 * k; H[1] -= x * 8 * k;
    }
    this.vel[PL + 1] += x * 1.5 * k; this.vel[PL + 2] += z * 1.8 * k; this.vel[PL] += Math.min(0, y) * 2.2 * k;
    const a = _w.set(x, y, z).multiplyScalar(3.2 * k);
    this.lag.hR.v.sub(a); this.lag.hL.v.sub(a);
    this.buzz = Math.max(this.buzz, k);
  }

  look(point, w = 1) { this.lookP.copy(point); this.lookTo = w; }

  // Пружина одной величины: идёт к x, проскакивает и возвращается. xd — скорость цели
  spring(i, x, P, dt) {
    const k1 = P[1] / (Math.PI * P[0]), w = 2 * Math.PI * P[0], k2 = 1 / (w * w), k3 = P[2] * P[1] / w;
    const xd = clamp((x - this.tgt.v[i]) / dt, -60, 60);
    const k2s = Math.max(k2, dt * dt / 2 + dt * k1 / 2, dt * k1);
    this.cur.v[i] += dt * this.vel[i];
    this.vel[i] += dt * (x + k3 * xd - this.cur.v[i] - k1 * this.vel[i]) / k2s;
  }

  // Время двигает тот, кто ведёт приём; t двигается снаружи (rate — темп)
  tick(rdt, rate = 1) {
    this.time += rdt;
    const dt = rdt * rate, ds = Math.min(dt, 1 / 30);
    this.dt = ds;
    this.footDt = ds;
    if (rdt > 0) this.inertia(ds);
    // Толчок: полсекунды — и тело снова в позе
    for (const [o, v, k, d, m] of [[this.j, this.jv, 170, 13, 0.85], [this.n, this.nv, 230, 13, 0.95]]) {
      for (let i = 0; i < 3; i++) {
        v[i] += (-k * o[i] - d * v[i]) * ds;
        o[i] = clamp(o[i] + v[i] * ds, -m, m);
      }
    }
    if (this.buzz > 0) this.buzz = Math.max(0, this.buzz - rdt * 7);
    const C = this.cur, G = this.tgt;
    let s = null, trunk = SPR.trunk, arm = SPR.arm, leg = SPR.leg;
    if (this.track) {
      this.t += rdt * rate;
      s = sampleKeys(this.track, this.t, out0, this.lead);
      if (this.from) {
        this.fromT += rdt * Math.max(rate, 0.3);
        const k = ease('io', this.fromT / this.fromLen), F = this.from;
        if (k >= 1) this.from = null;
        else for (let c = 0; c < NC; c++) {
          const [at, n] = CHAN[c], wf = F.w[c];
          if (wf > 0.01) for (let i = at; i < at + n; i++) s.v[i] = s.w[c] > 0.01 ? lerp(F.v[i], s.v[i], k) : F.v[i];
          s.w[c] = lerp(wf, s.w[c], k);
        }
      }
    } else if (this.goal) {
      const g = compile(this.goal), f = clamp(this.goalRate * 0.32, 1.4, 5.5), k = 1 - Math.exp(-this.goalRate * rdt);
      s = out0;
      s.v.set(g.v);
      for (let c = 0; c < NC; c++) s.w[c] = lerp(C.w[c], g.w[c], k);
      for (let c = 0; c < NC; c++) if (g.w[c] <= 0) { const [at, n] = CHAN[c]; for (let i = at; i < at + n; i++) s.v[i] = C.v[i]; }
      trunk = [f, 0.72, 0.4]; arm = [f * 1.15, 0.68, 0.4]; leg = [f * 1.6, 0.9, 0.6];
    } else if (this.gait || this.gaitW > 0) { s = out0; s.v.set(C.v); s.w.set(C.w); }
    if (s) {
      const legs = this.stride(rdt, s);
      if (ds > 1e-5) {
        for (let c = 0; c < NC; c++) {
          const [at, n] = CHAN[c], P = c < 4 ? trunk : c < 6 ? arm : leg, fresh = C.w[c] < 0.02;
          for (let i = at; i < at + n; i++) {
            if (fresh || (legs && c > 5)) { C.v[i] = s.v[i]; this.vel[i] = 0; } else this.spring(i, s.v[i], P, ds);
            G.v[i] = s.v[i];
          }
        }
      }
      C.w.set(s.w);
    }
    this.w += (this.wTo - this.w) * (1 - Math.exp(-this.rate * rdt));
    if (this.wTo === 0 && this.w < 0.004) { this.w = 0; this.track = this.goal = null; }
    if (this.wTo === 1 && this.w > 0.996) this.w = 1;
    this.lookW += (this.lookTo - this.lookW) * (1 - Math.exp(-7 * rdt));
    for (const k in this.con) {
      const c = this.con[k];
      c.w += (c.to - c.w) * (1 - Math.exp(-c.rate * rdt));
      if (c.to === 0 && c.w < 0.01) { c.w = 0; c.fn = null; }
    }
  }

  // Походка поверх стойки: чем быстрее идёт тело, тем больше шаг берёт на себя. true — ноги ведёт она
  stride(rdt, s) {
    const G = this.gait, hs = Math.hypot(this.rv.x, this.rv.z) / this.S;
    const want = G && hs > (this.gaitW > 0.5 ? 0.35 : 0.6) && hs < 40 ? 1 : 0;
    this.gaitW += (want - this.gaitW) * (1 - Math.exp(-(want ? 9 : 7) * rdt));
    if (this.gaitW < 0.01) { this.gaitW = 0; this.gspeed = hs; return false; }
    this.gspeed += (hs - this.gspeed) * (1 - Math.exp(-8 * rdt));
    const st = G || this.lastGait;
    if (!st) return false;
    this.lastGait = st;
    // Куда идёт относительно корпуса: боком и спиной ноги шагают в ту же сторону
    this.m.group.matrixWorld.decompose(_p, _q, _gs);
    _u.set(this.rv.x, 0, this.rv.z).applyQuaternion(_q.invert());
    if (hs > 0.2) this.way = wrap((this.way || 0) + wrap(Math.atan2(_u.x, _u.z) - (this.way || 0)) * (1 - Math.exp(-12 * rdt)));
    const way = this.way || 0;
    const p0 = this.phase;
    this.phase = gaitPose(this.gp, this.phase, this.gspeed, hs * this.dt, way, st, this.time);
    // Нога встала: слышно и видно
    if (this.gaitW > 0.5 && this.onStep) for (const [q, i] of [[0, 1], [0.5, 0]]) {
      const a = (p0 + q) % 1, b = (this.phase + q) % 1;
      if (b < a) { const F = this.ft[i]; this.onStep(_c.set(this.gp.v[i ? LL : LR], 0, this.gp.v[(i ? LL : LR) + 2]).applyMatrix4(this.m.group.matrixWorld), clamp(this.gspeed / 3, 0.4, 1.4), F); }
    }
    const k = this.gaitW;
    for (let c = 0; c < NC; c++) {
      const [at, n] = CHAN[c], kw = k * this.gp.w[c];
      if (kw <= 0) continue;
      for (let i = at; i < at + n; i++) s.v[i] = s.w[c] > 0.02 ? lerp(s.v[i], this.gp.v[i], kw) : this.gp.v[i];
      s.w[c] = Math.max(s.w[c], kw);
    }
    return k > 0.35;
  }

  // Как двигается корень: его ускорение в осях тела раскачивает руки, голову и грудь
  inertia(dt) {
    const G = this.m.group;
    _c.set(0, 1, 0).applyMatrix4(G.matrixWorld);
    if (!Number.isFinite(_c.x)) return;
    if (!this.rooted) { this.rooted = true; this.rp.copy(_c); this.acc.set(0, 0, 0); this.accW.set(0, 0, 0); return; }
    if (dt < 1e-4) { return; }
    _d.subVectors(_c, this.rp).divideScalar(dt);
    this.rp.copy(_c);
    // Прыжок через полмира — не движение
    if (_d.lengthSq() > 4e6) { this.rv.set(0, 0, 0); return; }
    _a.subVectors(_d, this.rv).divideScalar(dt).clampLength(0, 170);
    this.rv.lerp(_d, 1 - Math.exp(-38 * dt));
    this.accW.lerp(_a, 1 - Math.exp(-30 * dt));
    G.matrixWorld.decompose(_p, _q, _gs);
    this.acc.copy(this.accW).divideScalar(this.S).applyQuaternion(_q.invert());
    const L = this.lag, A = this.acc;
    L.trunk.step(A, 0.5, dt); L.head.step(A, 0.7, dt);
    L.hR.step(A, 0.42, dt); L.hL.step(A, 0.36, dt); L.fR.step(A, 0.3, dt); L.fL.step(A, 0.36, dt);
  }

  keep(j) {
    for (const n of JOINTS) this.base[n].copy(j[n].quaternion);
    this.baseY = j.pelvis.position.y;
  }

  back(j) {
    for (const n of JOINTS) j[n].quaternion.copy(this.base[n]);
    j.pelvis.position.y = this.baseY;
  }

  // Точка из осей тела в мир
  toWorld(v, i, out) { return out.set(v[i], v[i + 1], v[i + 2]).applyMatrix4(this.m.group.matrixWorld); }

  // Медленное беспокойство живого тела: три несоизмеримые волны
  hum(k, f) { const t = this.time * f + this.seed * (1 + k * 1.7); return (Math.sin(t) + 0.6 * Math.sin(t * 1.93 + k) + 0.35 * Math.sin(t * 3.11 + 2 * k)) / 1.95; }

  pose(j) {
    const W = this.w, v = this.cur.v, cw = this.cur.w, sk = this.m.skinned;
    if (W <= 0 && this.lookW <= 0.01) { if (this.shifted) { this.shift(0, 0); this.shifted = false; } return; }
    const L = this.lag, still = this.idle * (this.track ? 0.35 : 1) * (1 - this.gaitW);
    const b = Math.sin(this.time * (1.5 + 2.6 * this.breath)) * (0.012 + 0.05 * this.breath) * W;
    if (cw[0] * W > 0) {
      const tw = cw[0] * W, bz = this.buzz > 0.02 ? Math.sin(this.time * 170) * 0.016 * this.buzz : 0;
      j.pelvis.position.y = lerp(j.pelvis.position.y, 1 + v[0] + this.hum(1, 0.9) * 0.006 * still, tw);
      this.shift((v[1] + this.hum(2, 0.55) * 0.028 * still + bz) * tw, (v[2] + this.hum(3, 0.47) * 0.014 * still + bz * 0.6) * tw);
      this.shifted = true;
      for (const [n, i, c] of TRUNK) {
        const ny = c === 2 ? this.hum(4, 0.5) * 0.03 : c === 3 ? this.hum(5, 0.62) * 0.05 : c === 1 ? this.hum(2, 0.55) * -0.018 : 0;
        j[n].quaternion.slerp(_q.setFromEuler(_eu.set(v[i], v[i + 1] + ny * still, v[i + 2] + (c === 1 ? this.hum(2, 0.55) * 0.025 * still : 0))), cw[c] * W);
      }
    }
    if (W > 0) {
      // Дыхание, дрожь напряжения и толчки: замершее тело выглядит куклой
      const s = this.shake * 0.014 * W, J = this.j, H = this.n, T = L.trunk.o, D = L.head.o;
      j.chest.rotation.x -= b;
      j.spine.rotation.x += b * 0.4;
      // Корпус отстаёт от таза: толкнули назад — складывается вперёд
      j.spine.rotation.x += (J[0] * 0.5 + T.z * 0.75) * W; j.chest.rotation.x += (J[0] * 0.5 + T.z * 0.6) * W;
      j.spine.rotation.y += J[1] * 0.5 * W; j.chest.rotation.y += J[1] * 0.6 * W;
      j.spine.rotation.z += (J[2] * 0.6 - T.x * 0.8) * W;
      j.neck.rotation.x += (H[0] - J[0] * 0.4 + D.z * 0.9 - T.z * 0.4 - D.y * 0.4) * W; j.neck.rotation.y += H[1] * W; j.neck.rotation.z += (H[2] - D.x * 0.8) * W;
      if (s) { j.chest.rotation.y += Math.sin(this.time * 47) * s; j.spine.rotation.z += Math.sin(this.time * 39 + 1) * s; }
    }
    const G = this.m.group;
    G.updateWorldMatrix(true, false);
    if (this.lookW > 0.01) this.lookPose(j);
    if (!sk || W <= 0) return;
    if (cw[4] + cw[5] + cw[6] + cw[7] <= 0) return;
    sk.sync(this.m);
    G.matrixWorld.decompose(_p, _gq, _gs);
    this.plant();
    for (const [N1, i, c, , , , f] of FEET) {
      if (cw[c] <= 0) continue;
      const F = this.ft[f], pitch = F.on ? Math.max(v[i + 6], F.pitch) : v[i + 6];
      if (F.on) _t.copy(F.p).addScaledVector(UP, F.y * this.S);
      else {
        this.toWorld(v, i, _t);
        // В воздухе ноги болтает вслед за телом
        if (this.gaitW < 0.35) { const o = (f ? L.fL : L.fR).o; _t.add(_pl.copy(o).multiplyScalar(this.S * (v[i + 1] > 0.05 || !this.near ? 1 : 0)).applyQuaternion(_gq)); }
      }
      F.pt = pitch;
      // Подошва → щиколотка: носок остаётся на месте, пятка поднимается вокруг него
      const cp = Math.cos(pitch), sp = Math.sin(pitch), tip = pitch > 0 ? TOE : 0;
      _pl.set(0, 0.1 * cp + tip * sp, tip * (1 - cp) + 0.1 * sp).multiplyScalar(this.S);
      if (F.on) _pl.applyAxisAngle(UP, F.yaw); else _pl.applyQuaternion(_gq);
      _t.add(_pl);
      _pl.set(v[i + 3], v[i + 4], v[i + 5]).applyQuaternion(_gq);
      this.solve(j, N1, _t, _pl, cw[c] * W);
    }
    const yaw = Math.atan2(2 * (_gq.x * _gq.z + _gq.w * _gq.y), 1 - 2 * (_gq.x * _gq.x + _gq.y * _gq.y));
    for (const [, i, c, an, kn, s, f] of FEET) {
      if (cw[c] <= 0) continue;
      // Ступня держит свой наклон, как бы ни согнулась нога
      const F = this.ft[f];
      sk.rigWorld(this.m, kn, _qp).invert();
      _q.setFromEuler(_eu.set(F.pt, F.on ? wrap(F.yaw - yaw) : v[i + 7] * s, 0, 'YXZ'));
      j[an].quaternion.slerp(_qp.multiply(_q), cw[c] * W);
    }
    for (const [N1, i, c, f] of SIDES) {
      if (cw[c] <= 0) continue;
      this.toWorld(v, i, _t);
      // Руки: отстают от тела и чуть гуляют сами
      const o = (f ? L.hL : L.hR).o, nx = this.hum(6 + f, 0.8) * 0.012 * still, ny = this.hum(8 + f, 0.7) * 0.014 * still + b * 0.25;
      _t.add(_pl.set(o.x + nx, o.y * 0.7 + ny, o.z).multiplyScalar(this.S).applyQuaternion(_gq));
      _pl.set(v[i + 3], v[i + 4], v[i + 5]).applyQuaternion(_gq);
      this.solve(j, N1, _t, _pl, cw[c] * W);
    }
  }

  // Ступни стоят в мире. Тело ушло от них — переступают по очереди; толкнули сильно — частят, тело пошатнулось
  plant() {
    const dt = this.footDt || 0, S = this.S, v = this.cur.v, cw = this.cur.w;
    this.footDt = 0;
    const up = 1 - 2 * (_gq.x * _gq.x + _gq.z * _gq.z), gy = this.ground ? this.ground() : null;
    const hv = Math.hypot(this.rv.x, this.rv.z);
    this.near = gy !== null && Math.abs(_p.y - gy) < 0.3 * S && up > 0.9;
    const can = this.near && this.gaitW < 0.35 && hv < GLIDE * S && Math.abs(this.rv.y) < 14;
    const yaw = Math.atan2(2 * (_gq.x * _gq.z + _gq.w * _gq.y), 1 - 2 * (_gq.x * _gq.x + _gq.y * _gq.y));
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const [, i, c, , , s, f] of FEET) {
      const F = this.ft[f], O = this.ft[1 - f];
      const high = v[i + 1] > 0.075;
      this.toWorld(v, i, _w);
      if (!can || high || cw[c] < 0.5) {
        // Откуда нога вернётся на землю
        F.on = false; F.s = 0; F.last = (F.last || new THREE.Vector3()).copy(_w);
        continue;
      }
      const wy = yaw + v[i + 7] * s;
      _w.y = gy;
      if (!F.on) {
        F.on = true;
        F.y = 0; F.pitch = 0;
        const L = F.last;
        if (L && L.distanceTo(_w) < 1.1 * S && L.distanceTo(_w) > 0.05 * S) { F.from.copy(L).setY(gy); F.h = clamp((L.y - gy) / S, 0, 0.4); F.fall = F.h; F.T = 0.13; F.s = 0.001; F.p.copy(F.from); F.yaw = F.yaw0 = wy; }
        else { F.p.copy(_w); F.yaw = wy; F.s = 0; F.fall = 0; }
      }
      if (F.s > 0) {
        F.s += dt / F.T;
        const k = clamp(F.s, 0, 1), e = k * k * (3 - 2 * k);
        // Ступает туда, где тело будет, а не где было
        _u.copy(_w).addScaledVector(this.rv, (1 - k) * F.T * 0.8).setY(gy);
        F.p.lerpVectors(F.from, _u, e);
        F.yaw = F.yaw0 + wrap(wy - F.yaw0) * e;
        F.y = F.fall ? F.fall * (1 - e) : Math.sin(Math.PI * Math.pow(k, 0.8)) * F.h;
        F.pitch = F.fall ? 0.3 * (1 - e) : 0.55 * Math.sin(Math.PI * clamp(k * 1.6, 0, 1)) - 0.22 * smoothstep(0.55, 0.85, k) * (1 - smoothstep(0.93, 1, k));
        if (F.s >= 1) {
          F.s = 0; F.y = 0; F.fall = 0; F.pitch = 0;
          if (this.onStep) this.onStep(F.p, clamp(F.h * 7, 0.25, 1), F);
        }
      } else {
        F.p.y = gy;
        const e = Math.hypot(F.p.x - _w.x, F.p.z - _w.z) / S, ey = Math.abs(wrap(F.yaw - wy));
        if ((e > STEP_AT || ey > 0.6) && (!(O.s > 0) || e > 0.44)) {
          F.from.copy(F.p); F.yaw0 = F.yaw; F.s = 0.001; F.fall = 0;
          F.T = clamp(0.3 - hv / S * 0.05, 0.12, 0.3) * (S > 1.2 ? 1.12 : 1);
          F.h = clamp(e * 0.3, 0.035, 0.12);
        }
        // Нога осталась позади — пятка отрывается, перекат через носок
        const behind = ((_p.x + fx * v[2] * S - F.p.x) * fx + (_p.z + fz * v[2] * S - F.p.z) * fz) / S;
        F.pitch = clamp((behind - 0.27) * 2, 0, 0.85);
      }
    }
  }

  // Шея поворачивается к точке, насколько может человек
  lookPose(j) {
    const sk = this.m.skinned;
    if (!sk) return;
    this.m.group.matrixWorld.decompose(_p, _gq, _gs);
    sk.rigWorld(this.m, 'chest', _qp).premultiply(_gq).invert();
    j.neck.getWorldPosition(_a);
    _d.subVectors(this.lookP, _a).applyQuaternion(_qp).normalize();
    if (_d.z < -0.35) return;
    const yaw = clamp(Math.atan2(_d.x, Math.max(_d.z, 0.05)), -1.05, 1.05), pitch = clamp(-Math.asin(clamp(_d.y, -1, 1)), -0.75, 0.7);
    j.neck.quaternion.slerp(_q.setFromEuler(_eu.set(pitch, yaw, 0, 'YXZ')), this.lookW * 0.85);
  }

  // Второй проход, когда оба тела уже стоят на местах: контакты и пальцы. Зовётся после всех анимаций кадра
  final() {
    const sk = this.m.skinned, j = this.m.j;
    if (!sk) return;
    let any = false;
    for (const k in this.con) if (this.con[k].w > 0.01 && this.con[k].fn) any = true;
    if (any || this.moved) {
      this.back(j);
      this.m.group.updateWorldMatrix(true, false);
      this.pose(j);
      sk.sync(this.m);
      this.m.group.matrixWorld.decompose(_p, _gq, _gs);
      for (const k in this.con) {
        const c = this.con[k];
        if (c.w <= 0.01 || !c.fn) continue;
        const i = k === 'armR' ? AR : k === 'armL' ? AL : k === 'legR' ? LR : LL;
        if (c.fn(_t) === false) continue;
        if (c.pole) _pl.copy(c.pole);
        else _pl.set(this.cur.v[i + 3], this.cur.v[i + 4], this.cur.v[i + 5]).applyQuaternion(_gq);
        if (_pl.lengthSq() < 0.01) _pl.set(0, -1, 0);
        this.solve(j, k, _t, _pl, c.w);
      }
      sk.sync(this.m);
      this.moved = false;
    }
    this.fingers();
  }

  // Кулак: четыре пальца сгибаются по трём суставам, большой ложится поверх
  fingers() {
    const B = this.m.skinned.byName;
    for (const [s, i, c] of [['Right', AR, 4], ['Left', AL, 5]]) {
      const own = this.cur.w[c] * this.w, k = lerp(this.fist[s[0]], this.cur.v[i + 6], own);
      if (!B[`${s}HandIndex1`]) return;
      const sg = s === 'Right' ? -1 : 1;
      for (let f = 0; f < 4; f++) {
        const spread = (f - 1.5) * 0.05;
        for (let n = 1; n <= 3; n++) {
          const amp = n === 1 ? lerp(0.22, 1.35, k) : n === 2 ? lerp(0.3, 1.65, k) : lerp(0.2, 0.95, k);
          B[`${s}Hand${FINGERS[f]}${n}`].bone.quaternion.multiply(_q.setFromEuler(_eu.set(amp, 0, n === 1 ? spread * sg * k : 0)));
        }
      }
      for (let n = 1; n <= 3; n++) {
        const amp = n === 1 ? lerp(0.05, 0.35, k) : lerp(0.1, 0.7, k);
        B[`${s}HandThumb${n}`]?.bone.quaternion.multiply(_q.setFromEuler(_eu.set(n === 1 ? 0.3 * k : amp * 0.4, 0, -sg * amp)));
      }
    }
  }

  // Кость в мире; off — сдвиг в осях тела, метры в росте героя
  point(bone, out, x = 0, y = 0, z = 0) {
    const sk = this.m.skinned;
    if (!sk) return this.m.group.getWorldPosition(out);
    sk.byName[bone].bone.getWorldPosition(out);
    if (x || y || z) {
      this.m.group.matrixWorld.decompose(_a, _q, _b);
      out.add(_a.set(x, y, z).multiplyScalar(this.S).applyQuaternion(_q));
    }
    return out;
  }

  len(L) {
    const B = this.m.skinned.byName;
    if (!L.l1) {
      const [a, b, c] = L.bones.map((n) => B[n].bindPos);
      L.l1 = a.distanceTo(b);
      L.l2 = b.distanceTo(c) + L.ext;
    }
    return L;
  }

  // Полная длина руки или ноги, м
  span(name) { const L = this.len(LIMB[name]); return (L.l1 + L.l2) * this.S; }

  // Две кости до точки: сгиб — по теореме косинусов, разворот — чтобы локоть смотрел на pole. _gq — поворот тела
  solve(j, name, target, pole, w) {
    const sk = this.m.skinned, L = this.len(LIMB[name]), l1 = L.l1 * this.S, l2 = L.l2 * this.S;
    sk.byName[L.bones[0]].bone.getWorldPosition(_s);
    _d.subVectors(target, _s);
    const dl = _d.length();
    if (dl < 1e-3) return;
    const d = clamp(dl, Math.abs(l1 - l2) + 0.03 * this.S, (l1 + l2) * 0.997);
    _d.divideScalar(dl);
    const fl = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    // Местные оси: a — от плеча к кулаку при таком сгибе, X — ось локтя
    _a.set(0, -l1 - l2 * Math.cos(fl), L.s * l2 * Math.sin(fl)).normalize();
    _c.crossVectors(_a, X);
    _q1.setFromRotationMatrix(_m.makeBasis(_a, X, _c));
    sk.rigWorld(this.m, L.up, _qp).premultiply(_gq);
    _qi.copy(_qp).invert();
    _a.copy(_d).applyQuaternion(_qi);
    _e.copy(pole).applyQuaternion(_qi);
    _e.addScaledVector(_a, -_e.dot(_a));
    if (_e.lengthSq() < 1e-4) _e.set(0, 0, -L.s).addScaledVector(_a, _a.z * L.s);
    _e.normalize();
    _b.crossVectors(_a, _e).multiplyScalar(L.s);
    _c.crossVectors(_a, _b);
    _q2.setFromRotationMatrix(_m.makeBasis(_a, _b, _c)).multiply(_q1.invert());
    j[L.a].quaternion.slerp(_q2, w);
    const el = j[L.b].rotation;
    el.set(lerp(el.x, -L.s * fl, w), el.y * (1 - w), el.z * (1 - w));
  }
}
