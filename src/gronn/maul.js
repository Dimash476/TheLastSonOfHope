import * as THREE from 'three';
import { clamp, lerp } from '../utils.js';
import * as Q from './poses.js';
import { mix, mirror, ease } from './rig.js';

// Башня в руках героя — молот. Дом, который можно обхватить взглядом (столб, башня с шаром, высотка),
// берётся целиком и как есть: своя форма, окна, уступы, крыша, вывески — вырывается вместе с фундаментом.
// Только из слишком широкого дома выламывается колонна в четыре этажа.
// Каждый удар — отдельная партитура: долгий замах всем телом, потом масса идёт сама. Каждая ЛКМ — один удар: вбок,
// обратно и сверху вниз (after, again); после третьего от дома остаются обломки. R — вырвать и швырнуть, E — выпустить из рук.
// Пока дом в руках, Гронн не нападает (CALM), а нажатие ЛКМ помнится: отлетел — герой ждёт с занесённым домом, и
// Гронн возвращается под удар сам. Герой с домом к нему не летит.

const UP = new THREE.Vector3(0, 1, 0);
const HANDLE = 4;                 // м излома, за который он держит
const WHOLE_W = 40, WHOLE_H = 520; // м: шире и выше — не поднять целиком
const REACH = 28;                 // м от рук до места удара: дальше столб бьёт уже не верхушкой, а боком
const solid = (s) => s.type !== 'core' && s.type !== 'att' && s.type !== 'roof';
const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const DMG = [190, 220, 270];
const COMBO = [110, 130, 210];    // вбок, обратно, сверху
const CALM = 10;                  // с: столько Гронн не бьёт героя, пока у того дом в руках
const T1 = 0.42, HOLD = 2.4;      // с: Гронн долетел до земли; сколько он оглушён, а герой держит занесённый дом
const IDLE = { moveX: 0, moveY: 0, moveZ: 0 };
const WAIT = 6;                   // с: столько помнится ЛКМ, пока Гронн возвращается
const rad = Math.PI / 180;
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _s2 = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _t3 = new THREE.Vector3(), _tq = new THREE.Quaternion();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
const _m = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), _col = new THREE.Color();
const CORE = new THREE.Color(0x8c867c), BROKEN = new THREE.Color(0x6a655d);
// Излом круглого ствола: бетонная пробка с рваным низом
const PLUG = (() => {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) continue;
    const r = Math.hypot(p.getX(i), p.getZ(i)), a = Math.atan2(p.getZ(i), p.getX(i));
    p.setY(i, -0.5 - (r < 0.1 ? 0.07 : 0.035 + 0.035 * Math.sin(Math.round(a * 18 / (Math.PI * 2)) * 2.4)));
  }
  const f = g.toNonIndexed().translate(0, 0.5, 0);      // как у всех частей города: ноль — внизу
  f.computeVertexNormals();
  f.setAttribute('part', new THREE.BufferAttribute(new Float32Array(f.attributes.position.count).fill(1), 1));
  return f;
})();

// ---------------------------------------------------------------- позы: руки доводит захват, здесь — корпус и ноги
const AIR = { fR: [-0.24, 0.08, -0.46], aR: 0.9, fL: [0.24, 0.2, 0.12], aL: 0.6 };
const S_C = { ...AIR, py: -0.1, pel: [0.1, -0.5, 0], sp: [0.14, -0.45, -0.12], ch: [0.04, -0.7, -0.05], nk: [0, 1.2, 0], hR: [-0.52, 1.3, 0.02], eR: [-1, -0.2, -0.4], hL: [-0.24, 1.3, 0.3], eL: [0.6, -1, 0], gR: 0.8, gL: 0.8 };
const S_CC = mix(S_C, { py: -0.2, pel: [0.14, -0.7, 0], sp: [0.2, -0.55, -0.16], ch: [0.08, -0.8, -0.08], nk: [-0.05, 1.45, 0] });
const S_H = { py: 0, pel: [0.16, 0.45, 0], sp: [0.24, 0.35, 0], ch: [0.12, 0.45, 0], nk: [-0.05, -0.7, 0], hR: [-0.04, 1.34, 0.62], eR: [-1, -0.4, 0], hL: [0.12, 1.34, 0.6], eL: [1, -0.4, 0], gR: 0.9, gL: 0.9, fR: [-0.2, 0.22, -0.56], aR: 1.1, fL: [0.26, 0.1, -0.2], aL: 0.8 };
const S_T = mix(mirror(S_C), { py: 0, fR: [-0.18, 0.3, 0.05], fL: [0.26, 0.1, -0.5], aL: 1.1 });
const O_C = { py: 0, pel: [-0.12, 0, 0], sp: [-0.34, 0, 0], ch: [-0.36, 0, 0], nk: [0.1, 0, 0], hR: [-0.12, 1.98, -0.16], eR: [-1, 0.3, 0.4], hL: [0.12, 1.98, -0.16], eL: [1, 0.3, 0.4], gR: 0.9, gL: 0.9, fR: [-0.2, 0.3, -0.52], kR: [-0.2, 0.2, 1], aR: 1.1, fL: [0.2, 0.42, -0.4], kL: [0.2, 0.2, 1], aL: 1.1 };
const O_H = { py: 0, pel: [0.5, 0, 0], sp: [0.5, 0, 0], ch: [0.28, 0, 0], nk: [-0.5, 0, 0], hR: [-0.12, 1.16, 0.6], eR: [-1, -0.2, 0], hL: [0.12, 1.16, 0.6], eL: [1, -0.2, 0], gR: 0.9, gL: 0.9, fR: [-0.18, 0.4, -0.5], aR: 1.1, fL: [0.18, 0.3, -0.56], aL: 1.1 };
const PULL = { py: -0.3, pel: [-0.1, 0, 0], sp: [0.1, 0, 0], ch: [0, 0, 0], nk: [-0.2, 0, 0], hR: [-0.3, 1.2, 0.56], hL: [0.3, 1.2, 0.56], eR: [-1, -0.3, 0], eL: [1, -0.3, 0], gR: 0.6, gL: 0.6, fR: [-0.28, 0, 0.3], fL: [0.28, 0, 0.26], aR: -0.1, aL: -0.1 };
const LIFT = { py: -0.12, pel: [0, 0, 0], sp: [-0.12, 0, 0], ch: [-0.14, 0, 0], nk: [-0.3, 0, 0], hR: [-0.18, 1.98, 0.1], hL: [0.18, 1.98, 0.1], eR: [-1, 0.2, 0.2], eL: [1, 0.2, 0.2], gR: 0.8, gL: 0.8, fR: [-0.26, 0, -0.16], fL: [0.26, 0, 0.12] };

// На колене под падающим домом: руки скрещены над головой
const G_UNDER = mix(Q.G_KNEEL, { py: -0.42, sp: [0.02, 0, 0], ch: [-0.06, 0, 0], nk: [-0.5, 0, 0], hR: [0.06, 1.72, 0.26], hL: [-0.06, 1.76, 0.3], eR: [-1, -0.2, 0.2], eL: [1, -0.2, 0.2], gR: 0.6, gL: 0.6 });

const track = (K, t) => {
  let i = 0;
  while (i < K.length - 1 && K[i + 1][0] <= t) i++;
  const A = K[i], N = K[Math.min(i + 1, K.length - 1)], k = N === A || t <= A[0] ? 0 : ease(N[N.length - 1], (t - A[0]) / Math.max(1e-4, N[0] - A[0]));
  return [lerp(A[1], N[1], k), A.length > 3 ? lerp(A[2], N[2], k) : 0];
};

export class Maul {
  constructor(F) {
    this.F = F;
    this.on = false;
    this.mode = '';
    this.B = new THREE.Vector3();
    this.c = new THREE.Vector3();     // куда смотрит камера, пока башня падает в руки
    this.u = new THREE.Vector3(0, 1, 0);
    this.uv = new THREE.Vector3();
    this.o = new THREE.Vector3();
    this.f = new THREE.Vector3(0, 0, 1);
    this.l = new THREE.Vector3(1, 0, 0);
    this.vel = new THREE.Vector3();
    this.items = [];
    this.n = 0;
    this.last = 1;                    // с какой стороны был прошлый удар
    this.dazed = false;               // Гронн оглушён рядом, герой держит занесённый дом и ждёт ЛКМ
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0 };
    this.token = { kind: 'maul', ref: this, sys: { hold() {}, setHeld() {}, damageCar() {}, throwPiece: (r, v) => this.hurl(v), throwObj: (r, v) => this.hurl(v) } };
    this.ripDrive = (dt) => this.ripTick(dt);
    this.swingDrive = (dt) => this.swingTick(dt);
  }

  owns(d) { return d === this.ripDrive || d === this.swingDrive; }

  // Пока герой вырывает дом, держит его и замахивается, Гронн подходит, но не бьёт: иначе удара домом не успеть
  get calm() { return this.on && (this.mode === 'rip' || this.mode === 'swing' || (this.mode === 'carry' && (this.heldT < CALM || this.queue > 0))); }

  // Дом поднят ради удара: сцена смены фазы ждёт, пока он не ударит (первый раз — или пока не вышло время)
  get due() { return this.calm && (this.mode !== 'carry' || this.queue > 0 || this.hp === 3); }

  // Можно ли бить: now — да; wait — отлетел или ещё летит, вернётся сам; air — бить некого
  reach() {
    const F = this.F, G = F.gronn;
    if (!F.isTarget(G) || G.state === 'tower' || this.queue < 0.15) return 'air';
    if (G.state === 'hurled' || ((G.state === 'knock' || G.state === 'regain') && G.vel.length() > 60)) return 'wait';
    return G.dist < 90 + this.rc ? 'now' : 'wait';
  }

  // ---------------------------------------------------------------- что рядом можно выломать
  find() {
    const F = this.F, city = F.world.city, c = F.heroC, out = [];
    if (F.player.pos.y > 900) return null;
    city.sphereQuery(c, 48, out);
    let best = null, score = 1e9;
    const seen = new Map(), see = _c.set(0, 0, -1).applyQuaternion(F.camera.quaternion).setY(0).normalize();
    for (const s of out) {
      const b = city.buildings[s.b];
      if (!s.alive || b.kind !== 'building' || s.h < 2.5) continue;
      const d = city.closestPoint(s, c, _p).distanceTo(c);
      if (!seen.has(s.b)) seen.set(s.b, this.whole(s));
      const whole = seen.get(s.b), stem = whole && this.foot(whole).shape === 'pillar';
      // Башня-столб стоит посреди широкого подиума: до неё — рывком
      if (d > (stem ? 48 : whole ? 24 : 18)) continue;
      // Целое важнее куска; из двух берёт то, на что смотрит
      _w.set(s.x - c.x, 0, s.z - c.z).normalize();
      const k = d * (stem ? 0.5 : 1) + (whole ? 0 : 26) + (1 - _w.dot(see)) * 9;
      if (k < score) { score = k; best = s; }
    }
    return best;
  }

  foot(S) { return S.reduce((a, s) => (s.y0 < a.y0 ? s : a)); }

  // Берётся ли дом целиком, от фундамента до верхушки. Отдаёт его секции
  whole(seg) {
    const city = this.F.world.city, b = city.buildings[seg.b];
    if (b.links) return null;
    const S = b.segs.map((i) => city.segs[i]).filter((s) => s.alive);
    if (!S.length) return null;
    // У столба с чашей и шаром важна толщина ствола: обхватить надо его, а не шар
    const foot = this.foot(S), stem = foot.shape === 'pillar';
    if (b.giant && !stem) return null;
    const w = stem ? Math.max(foot.w, foot.d) : S.reduce((a, s) => Math.max(a, s.w, s.d), 0), ball = S.some((s) => s.shape === 'sphere');
    if (w > WHOLE_W && !ball) return null;
    const h = S.reduce((a, s) => Math.max(a, s.y0 + s.h), 0) - foot.y0;
    return h >= w * 1.15 && h <= WHOLE_H ? S : null;
  }

  // ---------------------------------------------------------------- вырвать
  rip(seg) {
    const F = this.F, P = F.player, W = F.world, city = W.city, b = city.buildings[seg.b];
    this.clear();
    const take = this.whole(seg), near = city.closestPoint(seg, F.heroC, new THREE.Vector3());
    // Целый дом вырывают за фундамент: висел у верхушки — срывается вниз к подошве
    const deep = take && near.y - this.foot(take).y0 > 6;
    if (deep) { const b0 = this.foot(take); city.closestPoint(b0, _c.set(F.heroC.x, b0.y0 + 1.2, F.heroC.z), near); }
    const dir = _v.subVectors(near, F.heroC).setY(0);
    if (dir.lengthSq() < 0.01) dir.copy(P.facing);
    dir.normalize();
    this.face = dir.clone();
    // Сперва рывок к самой стене: берёт руками, а не издалека
    this.go = near.clone().addScaledVector(dir, -2.6).setY(P.pos.y);
    if (deep) this.go.y = Math.max(near.y - 1.2, F.ground(this.go.x, this.go.z));
    this.deep = !!deep;
    if (this.go.distanceTo(P.pos) > 3) { F.fx.play('rush', { gain: 0.6, pos: F.heroC, rate: 1.2 }); F.fx.wind(F.heroC, dir.clone(), 9, 0.3); } else this.go.copy(P.pos);
    let items = [];
    if (take) items = this.pull(take, near);
    else {
      // Угол большого дома: колонна в четыре этажа. Сам дом стоит — с дырой
      const b0 = seg.b;
      this.tall = this.ball = false;
      const w = Math.min(seg.w, seg.d, 8.5), box = seg.type === 'shape' ? city.segs.find((s) => s.type === 'building' && s.mesh) : seg, n = 4, h = 6.4;
      for (let i = 0; i < n; i++) items.push({ b: b0, x: 0, z: 0, y0: HANDLE + i * h, w, h, d: w, rot: 0, type: 'building', mesh: box.mesh, col: (seg.color || b.color).clone() });
      this.B0 = near.clone().addScaledVector(dir, HANDLE + n * h * 0.5).setY(near.y);
      this.u0 = dir.clone().negate();
      F.wallHit(near.clone().addScaledVector(dir, -0.4), dir.clone(), 9);
      F.wallHit(near.clone().addScaledVector(UP, 5).addScaledVector(dir, -0.4), dir.clone(), 8);
      W.dust.burst(near, 14, { size: [5, 14], speed: 12, life: [1.5, 4], dir: dir.clone().negate(), color: 0xa89f92 });
      W.audio?.crumble?.(0.8, 'concrete', near.clone());
      // Излом: сердечник с бетоном, уже самой колонны — за него и держит
      items.push({ b: b0, x: 0, z: 0, y0: -0.7, w: 1.7, h: HANDLE + 1.6, d: 1.7, rot: 0, type: 'core', mesh: { geometry: BOX, material: city.concrete }, col: CORE });
    }
    this.build(items);
    this.on = true;
    this.mode = 'rip';
    this.t = 0;
    if (this.tall) this.eye(dir); else this.unshot();
    const T = this.ripT = this.tall ? clamp(1.1 + this.len * 0.006, 1.2, 1.8) : 0.98;
    F.kit.spend(0.2);
    this.hp = 3;
    this.queue = this.heldT = 0;
    this.wait = false;
    P.driven = this.ripDrive;
    P.poseQ = P.quat.clone();
    P.vel.set(0, 0, 0);
    F.hr.play([[0, Q.H_READY], [0.12, PULL, 'out'], [T * 0.4, mix(PULL, { py: -0.42, sp: [-0.08, 0, 0] })], [T * 0.66, LIFT, 'out'], [T - 0.03, LIFT]], { blend: 0.08 });
    F.fx.play('titanTear', { gain: 1, pos: near, rate: 0.7 });
    F.fx.play('bigBoom', { gain: 0.5, pos: near });
    F.breakGround(P.pos.clone(), 5, 0.7);
    F.dir.push(dir.clone().negate(), 0.8);
    // Он смотрит и даёт поднять: такого с ним ещё не делали
    const G = F.gronn;
    if (G.busy && G.state !== 'tower') G.chainEnd();
    G.cd.rest = Math.max(G.cd.rest, T + 0.95);
    F.gsay('maul', 1.6);
  }

  // Дом целиком — из города в руки: секции, вывески, баки и крыша. Отдаёт части для build()
  pull(take, near) {
    const F = this.F, W = F.world, city = W.city, b0 = take[0].b, b = city.buildings[b0], items = [], core = { geometry: BOX, material: city.concrete };
    const base = take.reduce((a, s) => (s.y0 < a.y0 ? s : a)), last = city.segs[b.segs[b.segs.length - 1]], gy = F.ground(base.x, base.z);
    const shift = new THREE.Matrix4().makeTranslation(-base.x, HANDLE - base.y0, -base.z), att = [], tint = (mesh, i) => { const c = new THREE.Color(1, 1, 1); if (mesh.instanceColor) mesh.getColorAt(i, c); return c; };
    // Секции, вывески, баки и крыша — всё своё, на своих местах
    for (const s of take) {
      const it = { b: b0, x: s.x - base.x, z: s.z - base.z, y0: s.y0 - base.y0 + HANDLE, w: s.w, h: s.h, d: s.d, rot: s.rot, type: s.type, shape: s.shape, mesh: s.mesh, col: (s.color || b.color).clone().multiplyScalar(0.55 + 0.45 * (s.hp / s.maxHp)) };
      items.push(it);
      for (const a of s.att || []) att.push({ b: b0, type: 'att', of: it, m: new THREE.Matrix4().multiplyMatrices(shift, a.m), mesh: a.mesh, col: tint(a.mesh, a.slot) });
      if (s === last && b.roof) {
        const r = b.roof;
        att.push({ b: b0, type: 'roof', of: it, x: b.x + r.ox - base.x, z: b.z + r.oz - base.z, y0: s.y0 + s.h - base.y0 + HANDLE, w: r.w, h: r.h, d: r.d, rot: r.rot || 0, mesh: r.mesh, col: tint(r.mesh, r.slot) });
      }
    }
    items.push(...att);
    this.tall = true;
    this.ball = take.some((s) => s.shape === 'sphere');
    this.B0 = new THREE.Vector3(base.x, base.y0 - HANDLE, base.z);
    this.u0 = UP.clone();
    for (const s of take) { s.alive = false; W.effects.clearDecals?.(s.index); city.writeSeg(s); }
    city.countBuilding(b);
    if (b.roof) city.writeRoof(b);
    // Фундамент выходит из земли: по периметру — пыль и щебень, на его месте — яма
    const R = Math.min(15, Math.max(base.w, base.d) * 0.62), foot = new THREE.Vector3(base.x, base.y0 + 1, base.z);
    city.dustRing(base.x, base.y0 + 1, base.z, base.w, base.d, 0.35);
    W.dust.burst(foot, 14, { size: [8, 20], speed: 12, life: [2, 5], color: 0xa89f92 });
    for (const a of [0.6, 2.2, 3.9, 5.4]) F.gore.chunks(_c.set(base.x + Math.cos(a) * R, base.y0 + 1.5, base.z + Math.sin(a) * R), _w.set(Math.cos(a), 0.9, Math.sin(a)).normalize(), 9, 16, 1.5);
    if (base.y0 - gy < 4) F.breakGround(_c.set(base.x, gy + 0.3, base.z), R, 0.9);
    W.audio?.creak?.(0.7, foot);
    W.audio?.crumble?.(1, 'concrete', near.clone());
    // Излом: бетон уходит на конус к рукам, по краям — рваные куски плиты
    const round = base.shape === 'pillar' || base.shape === 'round', bm = round ? { geometry: PLUG, material: city.concrete } : core, bk = round ? 0.6 : 1;
    const bw = base.w, bd = base.d, cone = (y, h, k, min = 1.5) => ({ b: b0, x: 0, z: 0, y0: y, w: Math.max(min, bw * k), h, d: Math.max(min, bd * k), rot: y, type: 'core', mesh: bm, col: BROKEN });
    items.push({ ...cone(2.9, HANDLE - 2.8, 0.66), rot: 0 }, cone(1.9, 1.2, 0.4), cone(1.1, 1, 0.2), cone(-0.25, 1.5, 0, 0.5));
    let rs = b0 + 7;
    const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + rnd(), h = 0.8 + rnd() * 2;
      items.push({ b: b0, x: Math.cos(a) * bw * 0.36, z: Math.sin(a) * bd * 0.36, y0: HANDLE - h, w: bw * (0.1 + rnd() * 0.16) * bk, h: h + 0.2, d: bd * (0.1 + rnd() * 0.16) * bk, rot: rnd() * 3, type: 'core', mesh: core, col: BROKEN });
    }
    // Внутри ствола — бетон: сама труба пустая, и на изломе видно насквозь
    const tube = items.find((s) => s.shape === 'pillar');
    if (tube) items.push({ b: b0, x: 0, z: 0, y0: HANDLE + 0.4, w: tube.w * 0.97, h: 7, d: tube.w * 0.97, rot: 0, type: 'core', mesh: { geometry: PLUG, material: tube.mesh.material }, col: CORE });
    return items;
  }

  // Кадр отрыва: с улицы, сбоку и снизу — герой у подошвы, над ним вся башня
  eye(dir) {
    const F = this.F, G = F.gronn, city = F.world.city, S = this.shot, h = this.go.clone().addScaledVector(UP, 1.2);
    const D = clamp(11 + this.len * 0.07 + this.r * 0.6, 14, 30), mid = _c.copy(this.go).addScaledVector(UP, 9).clone(), p = new THREE.Vector3();
    let best = 1e9;
    for (const k of [1, 0.75, 0.5]) for (const a of [2.1, -2.1, 1.7, -1.7, 2.6, -2.6, 3.1]) {
      p.copy(dir).applyAxisAngle(UP, a).multiplyScalar(D * k).add(this.go);
      p.y = Math.max(this.go.y, F.ground(p.x, p.z)) + 1.7;
      let q = (1 - k) * 2.4 + Math.abs(Math.abs(a) - 2.1) * 0.5;
      if (city.segAt(p, 1.5)) q += 9;
      if (G.walled(p, h)) q += 6;
      if (G.walled(p, mid)) q += 3;
      if (q < best) { best = q; S.pos.copy(p); }
    }
    this.eye0 = S.pos.clone();
    this.eyeR = _w.crossVectors(UP, _v.subVectors(h, S.pos).normalize()).clone();
    S.look.copy(h).addScaledVector(UP, 3);
    F.dir.rail = S;
  }

  film(k) {
    const S = this.shot, F = this.F;
    if (F.dir.rail !== S) return;
    // Взгляд поднимается за башней и возвращается к рукам, на которые она легла
    const w = Math.sin(Math.PI * clamp(k * 0.9, 0, 1));
    S.pos.copy(this.eye0).addScaledVector(this.eyeR, k * 2.5);
    this.along(Math.min(this.len * 0.42, 34), _c);
    S.look.copy(F.heroC).lerp(_c, 0.3 + 0.32 * w);
    S.fov = 66 + 6 * w;
    S.roll = 0.025 * w;
  }

  unshot() { if (this.F.dir?.rail === this.shot) this.F.dir.rail = null; }

  build(items) {
    const scene = this.F.world.city.scene;
    this.items = items;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    for (const src of new Set(items.map((s) => s.mesh))) {
      const part = new THREE.InstancedMesh(src.geometry, src.material, items.length);
      items.forEach((s, i) => {
        part.setMatrixAt(i, s.mesh === src ? this.local(s, _m) : ZERO);
        part.setColorAt(i, _col.copy(s.col));
      });
      part.castShadow = part.receiveShadow = true;
      part.frustumCulled = false;
      this.group.add(part);
    }
    scene.add(this.group);
    this.measure();
  }

  local(s, out) {
    if (s.m) return out.copy(s.m);
    if (s.rot) return out.compose(_w.set(s.x, s.y0, s.z), _q.setFromAxisAngle(UP, s.rot), new THREE.Vector3(s.w, s.h, s.d));
    return out.makeScale(s.w, s.h, s.d).setPosition(s.x, s.y0, s.z);
  }

  // Где у молота боёк: самая широкая часть. rc — от рук до его середины, r — его полуширина
  measure() {
    let best = null;
    this.len = Math.max(...this.items.filter((s) => !s.gone && solid(s)).map((s) => s.y0 + s.h));
    // Столб бьёт верхней третью, но не дальше вытянутой руки: длинный ложится на Гронна боком
    if (this.tall && !this.ball) {
      const S = this.items.filter((s) => !s.gone && solid(s)), H = this.len - HANDLE;
      this.rc = Math.min(REACH, HANDLE + H * (H > 40 ? 0.66 : 0.5));
      best = S.find((s) => s.y0 <= this.rc && s.y0 + s.h > this.rc) || S[0];
      this.r = Math.max(best.w, best.d) * 0.5;
      this.sec = best;
      this.rc = Math.max(this.rc, this.r * 0.95 + 1);
      return;
    }
    for (const s of this.items) if (!s.gone && solid(s) && (!best || s.w * s.h > best.w * best.h * 1.02 || (Math.abs(s.w - best.w) < 0.1 && s.y0 > best.y0))) best = s;
    if (!best) return;
    this.rc = best.y0 + best.h * 0.5;
    this.r = Math.max(best.w, best.d) * 0.5;
    this.sec = best;
  }

  // Гронн ближе, чем верхушка или шар: бьёт той частью ствола, до которой он стоит. Герой с домом не отлетает
  choke(dist) {
    const S = this.items.filter((s) => !s.gone && solid(s)), at = (y) => S.find((s) => s.y0 <= y && s.y0 + s.h > y) || S[0];
    let s = at(clamp(dist, 14, REACH));
    this.r = Math.max(s.w, s.d) * 0.5;
    this.rc = clamp(Math.hypot(dist, this.r), Math.max(14, this.r + 7), Math.max(REACH, this.r + 7));
    s = at(this.rc);
    this.r = Math.max(s.w, s.d) * 0.5;
    this.sec = s;
    // Бьёт тем, что есть: точка удара не дальше обломанного конца
    this.rc = Math.min(this.rc, Math.max(10, this.len - 1.5));
    this.choked = true;
    this.knob = false;
  }

  place() {
    _q.setFromUnitVectors(UP, _v.copy(this.u).normalize());
    this.group.matrix.compose(this.B, _q, _s.set(1, 1, 1));
    this.group.matrixWorldNeedsUpdate = true;
  }

  // Точка на оси: d метров от рук
  along(d, out) { return out.copy(this.B).addScaledVector(this.u, d); }

  hands(out) {
    const R = this.F.hr;
    R.point('RightHand', out); R.point('LeftHand', _c);
    return out.lerp(_c, 0.5);
  }

  // ---------------------------------------------------------------- нажатия, пока башня в руках
  act(input) {
    const F = this.F, P = F.player, hit = input.punch, grab = input.grab, put = input.interact || input.spin;
    if (F.duo.on) return true;
    input.punch = input.grab = input.spin = input.interact = input.heavyHeld = false;
    // Нажатие не пропадает: дом ещё вырывается — ударит сразу, как поднимет. Клавиши — те, что были при нажатии
    if (hit) { this.queue = WAIT; this.key = { moveX: input.moveX, moveY: input.moveY, moveZ: input.moveZ }; }
    this.wait = false;
    if (this.mode !== 'carry') return true;
    if (P.knockT > 0 || F.heroDown) { this.letGo(); return true; }
    if (grab || put || input.dash) this.queue = 0;
    if (this.queue > 0) {
      const R = this.reach();
      this.wait = R === 'wait';
      if (!this.wait) { this.queue = 0; this.strike(this.key || input, R === 'now'); }
    } else if (grab) { P.held = null; this.hurl(this.aimAt(_w).multiplyScalar(190)); F.kit.stagger(O_H, 0.25); }
    else if (put) this.letGo();
    return true;
  }

  aimAt(out) {
    const F = this.F, G = F.gronn;
    out.copy(F.realRig.direction);
    if (F.isTarget(G)) { _p.subVectors(G.c, F.heroC).normalize(); if (_p.dot(out) > 0.6) out.copy(_p); }
    return out.normalize();
  }

  // ---------------------------------------------------------------- удар
  // kind: 'side' — наотмашь (side 1 — справа налево), 'slam' — сверху, 'rise' — снизу по дуге, в небо
  // Каждая ЛКМ — один удар: первая вбок, вторая обратно с другой стороны, третья сверху вниз.
  // A, D — с какой стороны начать; S, C — сразу сверху, пробел — снизу
  strike(input, there) {
    const [kind, side] = this.choose(input, there);
    this.blow(kind, side, there);
  }

  choose(key, there = true) {
    const s = key.moveX > 0 ? -1 : 1, one = key.moveY > 0 ? 'rise' : key.moveY < 0 || key.moveZ < 0 ? 'slam' : '';
    this.combo = !one;
    if (one) return [one, this.hp < 3 ? -this.last : 1];
    if (!there) return [['side', s], ['side', -s], ['slam', s]][this.n++ % 3];
    return this.hp === 3 ? ['side', s] : [this.hp === 2 ? 'side' : 'slam', -this.last];
  }

  blow(kind, side, there) {
    const F = this.F, P = F.player, G = F.gronn, lie = there && G.lie;
    this.measure();
    this.knob = this.ball;
    this.choked = false;
    if (there && this.tall) {
      const d = Math.hypot(P.pos.x - G.pos.x, P.pos.z - G.pos.z), z = this.make(kind, true).z;
      // Прыгает издалека — тоже под ствол, а не под верхушку за сто метров: оба в одном кадре
      if (d < z - 8 || d > z + 6 || G.pos.y - F.ground(G.pos.x, G.pos.z) >= 7) this.choke(d);
    }
    const r = this.r, L = this.make(kind, true).L;
    if (there) {
      const at = G.pos.clone(), city = F.world.city;
      const f0 = new THREE.Vector3().subVectors(P.pos, G.pos).setY(0);
      if (f0.lengthSq() < 0.01) f0.copy(G.facing);
      f0.normalize();
      const eye = new THREE.Vector3(), l = new THREE.Vector3(), tip = new THREE.Vector3(), best = at.clone();
      const dirs = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.6].map((a) => f0.clone().applyAxisAngle(UP, a));
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) dirs.push(new THREE.Vector3(x, 0, z));
      // Герой к нему не летит. Гронн дальше, чем достаёт дом, или завис в воздухе — прыгает под удар сам
      const Z = dirs.map((d) => this.make(kind, true, d, side).z), stand = (d, z) => _s2.copy(P.pos).addScaledVector(d, -z);
      let bad = 1e9;
      for (const here of [true, false]) {
        for (const [i, d] of dirs.entries()) {
          const z0 = Z[i];
          this.o.copy(here ? at : stand(d, z0));
          const gy = F.ground(this.o.x, this.o.z), low = this.o.y - gy < 7 || !here;
          if (low) this.o.y = gy;
          tip.copy(this.o).addScaledVector(UP, 2.4);
          // Герой не внутри дома, замаху и камере хватает места; лучше — почти оттуда, где стоит
          let k = (here ? Math.max(0, _s2.copy(at).addScaledVector(d, z0).setY(P.pos.y).distanceTo(P.pos) - 3) * 1.6 : 0.6 + d.angleTo(f0) * 0.8 + this.o.distanceTo(at) * 0.02) + (!here && city.segAt(tip, 1.4) ? 12 : 0);
          if (city.segAt(eye.copy(this.o).addScaledVector(d, L).setY(this.o.y + r * 0.7 + 2), 2)) k += 12;
          l.crossVectors(UP, d);
          const cam = this.make(kind, low, d, side).cam, from = (c) => eye.copy(this.o).addScaledVector(l, -c[1] * side).addScaledVector(d, c[3]).setY(this.o.y + c[2]);
          for (const c of cam) if (city.segAt(from(c), 0.8) || G.walled(eye, tip)) k += 2.5;
          // Деревья сквера между камерой и Гронном
          let wood = 0;
          for (const c of [cam[1], cam[cam.length - 1]]) for (const q of [0, 0.35, 0.7]) { from(c).lerp(this.o, q); F.world.trees?.near(eye.x, eye.z, 4, () => wood++); }
          k += Math.min(4, wood * 0.7);
          // Замах тоже должен быть виден: от камеры до героя с домом — ни стены
          if (G.walled(from(cam[1]), _c.copy(this.o).addScaledVector(d, L * 0.9).setY(this.o.y + 10))) k += 3;
          if (k < bad) { bad = k; this.f.copy(d); best.copy(this.o); }
        }
      }
      this.o.copy(best);
    } else {
      this.f.copy(F.realRig.direction).setY(0).normalize().negate();
      this.o.copy(P.pos).addScaledVector(this.f, -L);
      this.o.y = P.pos.y - P.groundY < 20 ? F.ground(P.pos.x, P.pos.z) : P.pos.y - r;
    }
    this.l.crossVectors(UP, this.f);
    this.side = this.last = side;
    const low = this.o.y - F.ground(this.o.x, this.o.z) < 1;
    const S = this.plan = this.make(kind, low);
    // Откуда начинает: поворот ствола — в осях удара
    _v.copy(this.u).normalize();
    const cx = _v.dot(this.l) * side, cz = -_v.dot(this.f);
    S.U[0][1] = Math.hypot(cx, cz) < 0.05 ? 0 : Math.atan2(cx, cz) / rad;
    S.U[0][2] = Math.asin(clamp(_v.y, -1, 1)) / rad;
    this.swept = 0;
    this.sweepT = 0;
    this.prev = null;
    this.mode = 'swing';
    P.held = null;
    F.fx.play('rush', { gain: 0.8, pos: F.heroC, rate: 0.55 });
    F.fx.play('titanTear', { gain: 0.35, pos: F.heroC, rate: 0.6 });
    if (!there) {
      this.t = 0;
      this.y0 = P.pos.y;
      P.driven = this.swingDrive;
      P.poseQ = P.quat.clone();
      F.hr.play(S.hp, { blend: 0.12 });
      this.grip();
      return;
    }
    if (F.chain.kin) F.chain.end();
    F.chain.clearShot();
    F.counterT = 0;
    F.slowT = 0;
    _p.subVectors(P.pos, this.o);
    const at = [_p.dot(this.l) * side, _p.y, _p.dot(this.f)], z = S.z;
    // Камера стоит далеко: прохожие вокруг места удара не должны закрывать обоих
    F.clearPeople(this.o, 80);
    _p.subVectors(G.pos, this.o);
    // Гронн не там, куда придётся удар: прыгает на героя — и приземляется под самый дом
    const ga = [_p.dot(this.l) * side, _p.y, _p.dot(this.f)], jump = _p.length() > 3, Tl = S.Tc * 0.92;
    if (jump) F.clearStreet(this.o);
    F.duoName = 'hero';
    this.low = low;
    F.duo.start({
      len: S.T + 0.06, hero: true, maul: this, lag: 0.7, camLock: true,
      g: jump ? [[0, ...ga], [Tl, 0, 0, 0, 0, 0, 0, 'in'], [S.T, 0, 0, 0], [S.T + 0.06, ...S.off]] : [[0, 0, 0, 0], [S.T, 0, 0, 0], [S.T + 0.06, ...S.off]],
      h: [[0, at[0], at[1], at[2]], [S.Tc * 0.6, at[0] * 0.2, Math.max(S.y * 0.7, at[1] * 0.3), lerp(at[2], z, 0.8), 0, 0, 0, 'io'], [S.Tc, 0, S.y + S.rise, z + 0.8], [S.T, 0, S.y, z, 0, 0, 0, 'in'], [S.T + 0.06, 0, S.y, z]].map((k) => { const q = k.slice(); q[4] = track(S.Y, k[0])[0]; while (q.length < 7) q.push(0); q[7] = k[7] || 'io'; return q; }),
      gp: [...(jump ? [[0, Q.LEAP], [Tl - 0.02, Q.LEAP], [Tl + 0.05, Q.LAND, 'snap']] : [[0, Q.FIGHT]]), [jump ? S.Tc + 0.12 : S.Tc, mix(Q.FIGHT, { nk: [kind === 'slam' ? -0.7 : -0.2, 0.3 * 1, 0] })], [S.T - 0.16, mix(Q.CATCH, { nk: [-0.3, 0, 0], hL: [0.4, 1.7, 0.3], gR: 0.1, gL: 0.1 }), 'out'], [S.T, mix(Q.CATCH, { nk: [-0.3, 0, 0], hL: [0.4, 1.7, 0.3], gR: 0.1, gL: 0.1 })], [S.T + 0.06, S.hurt]],
      hp: S.hp, cam: S.cam, rate: S.rate,
      hit: [[S.T, { at: kind === 'slam' ? 'g.crown' : 'g.chest', dmg: (this.combo ? COMBO : DMG)[3 - this.hp] ?? 200, k: 1, dir: S.dir, stop: 0.3, ground: low ? S.ground : 0, bl: true }]],
      ev: [...(jump ? [[Tl, () => { if (low) { F.breakGround(this.o.clone(), 6, 0.8); F.world.trees?.impulse(this.o, 18, 20); } F.fx.play('slam', { gain: 0.8, pos: G.c }); }]] : []), [S.Tc, (d) => { F.fx.play('rush', { gain: 1, pos: F.heroC, rate: 0.7 }); F.fx.play('whirl', { gain: 1, pos: F.heroC, rate: 0.7 }); void d; }], [S.T, () => this.impact(S, low)]],
      grab: () => this.grip(),
      end: (_, d) => this.after(S, d),
    }, { o: this.o.clone(), f: this.f.clone(), blend: 0.12, side, camS: -side });
    // Лежал — поднимается, пока дом заносится над ним
    if (lie) F.duo.B.g.bl = S.Tc;
  }

  // Удар прошёл. Дом ещё цел — Гронна отбрасывает недалеко: ЛКМ уже нажата — дом идёт дальше тем же ходом,
  // не нажата — герой ждёт. Сам он не бьёт. От последнего удара и от S, C, пробела Гронна уносит
  after(S, d) {
    this.snap();
    const F = this.F;
    if (this.on && this.combo && this.low && !F.finalReady && F.isTarget(F.gronn)) {
      const go = this.queue > 0, [kind, side] = this.choose(go ? this.key : IDLE);
      this.queue = 0;
      this.again(kind, side, S, d, go ? 'go' : 'wait');
      return;
    }
    F.throwG(S.throw, S.speed, d);
    if (this.on) this.follow(S.T); else F.kit.stagger(S.hp[S.hp.length - 1][1], 0.3);
  }

  // Следующий удар. Герой стоит, где стоял. Гронна отбросило вбок по дуге вокруг героя: пропахал ногами,
  // рванулся обратно — и дом уже идёт навстречу с другой стороны. Перед третьим он на колене, и дом падает сверху.
  // how: 'go' — ЛКМ уже нажата, одним ходом; 'wait' — Гронн оглушён, дом занесён, ждёт нажатия; 'hit' — дождался
  again(kind, side, S0, d0, how) {
    const wait = how === 'wait', hit = how === 'hit';
    const F = this.F, P = F.player, G = F.gronn, slam = kind === 'slam', city = F.world.city, cam = F.duo.shot;
    const pos = cam.pos.clone(), look = cam.look.clone(), fov = cam.fov, f0 = this.f.clone(), way = d0.side, y0 = this.o.y;
    this.measure();
    this.knob = this.ball && !this.choked;
    // Бьёт тем же местом ствола — или тем, что от него осталось
    if (this.tall && !this.knob) this.choke(Math.min(Math.hypot(P.pos.x - G.pos.x, P.pos.z - G.pos.z), this.len - 2)); else this.choked = false;
    const z0 = this.make(kind, this.low).z, tip = new THREE.Vector3(), eye = new THREE.Vector3(), l = new THREE.Vector3();
    // Кадр удара; s — насколько ближе к Гронну: в тесном квартале издалека его закроет угол дома
    const shots = (A, s) => {
      const C = A.cam.map((c) => c.slice()), M = C[1], r = this.r, w = this.tall ? Math.max(0, r - 6) : 0;
      if (slam && this.tall) {
        M[2] = 2.8; M[3] = -8.5 - w; M[4] = [0, A.y + 6 + w, A.L * 0.45];
        C[2][2] = 2.6; C[2][4] = [0, 4.5 + r * 0.25, A.L * 0.2];
        C[3][2] = 2.6;
      } else if (!slam) M[2] += 0.8;
      if (s !== 1) for (const c of C) { c[1] *= s; c[3] *= s; }
      return C;
    };
    let bad = 1e9, near = 1;
    for (const D of hit ? [0] : [9, 7.5, 10.5, 6, 12, 4.5, 14]) {
      const f = f0.clone().applyAxisAngle(UP, way * D / z0), A = this.make(kind, this.low, f, side), o = _s2.copy(P.pos).addScaledVector(f, -A.z);
      o.y = this.low ? F.ground(o.x, o.z) : y0;
      tip.copy(o).addScaledVector(UP, 2.4);
      l.crossVectors(UP, f);
      const k0 = Math.abs(D - 9) * 0.25 + (city.segAt(tip, 1.4) ? 12 : 0) + (this.low && Math.abs(o.y - y0) > 3 ? 8 : 0);
      for (const s of [1, 0.8, 0.62]) {
        let k = k0 + (1 - s) * 5;
        const C = shots(A, s), see = (p, w) => { if (city.segAt(p, 0.6) || G.walled(p, tip)) k += w; };
        for (let i = 1; i < C.length; i++) see(eye.copy(o).addScaledVector(l, -C[i][1] * side).addScaledVector(f, C[i][3]).setY(o.y + C[i][2]), i === 1 ? 3 : 4);
        see(eye.copy(o).addScaledVector(l, -C[1][1] * side).addScaledVector(f, C[1][3]).setY(o.y + C[1][2]).lerp(pos, 0.5), 2);
        if (k < bad) { bad = k; near = s; this.f.copy(f); this.o.copy(o); }
      }
    }
    this.l.crossVectors(UP, this.f);
    const yaw = hit && side === this.side ? track(this.plan.Y, this.clock())[0] : 0;
    this.side = side;
    if (!wait) this.last = side;
    this.dazed = wait;
    const S = this.plan = this.make(kind, this.low), loc = (p) => { _p.subVectors(p, this.o); return [_p.dot(this.l) * side, _p.y, _p.dot(this.f)]; };
    // Ствол продолжает прежний ход и только потом возвращается
    _v.copy(this.u).normalize();
    const el = Math.asin(clamp(_v.y, -1, 1)) / rad, az = Math.atan2(_v.dot(this.l) * side, -_v.dot(this.f)) / rad;
    S.U[0][1] = az; S.U[0][2] = el;
    if (!hit && !slam) { S.U[1][0] = 0.56; S.U.splice(1, 0, [0.24, lerp(az, S.U[1][1], 0.3), lerp(el, S.U[1][2], 0.5), 'io']); }
    if (!hit && slam) { S.U[1][0] = 0.6; S.U.splice(1, 0, [0.26, az + (az < 0 ? -26 : 26), lerp(el, 102, 0.3), 'io']); }
    this.swept = 0;
    this.sweepT = 0;
    this.prev = null;
    F.clearPeople(this.o, 80);
    F.clearStreet(this.o);
    const at = loc(P.pos), ga = loc(G.pos), low = this.low, x = Math.sign(ga[0]) || -1, spin = -x * Math.PI * 2;
    // Камера едет с того места, где стояла: ни склейки, ни прыжка через ось
    // Пока Гронн летит и встаёт, взгляд на нём; потом в кадр входит дом, а Гронн остаётся внизу
    const C = shots(S, near), c0 = loc(pos), l0 = loc(look), M = C[1], w = this.tall ? Math.max(0, this.r - 6) : 0;
    const mid = (k) => [lerp(-c0[0], M[1], k), Math.max(lerp(c0[1], M[2], k), 1.8), lerp(c0[2], M[3], k)];
    const now = [0, -c0[0], c0[1], c0[2], [-l0[0], l0[1], l0[2]], fov, 0], fly = [now, [0.12, ...mid(0.15), 'g.chest', 60 - w * 2, 0], [T1 + 0.06, ...mid(0.7), 'g.chest', 60 - w * 2, 0]];
    const pose = slam ? O_C : S_C, axes = { o: this.o.clone(), f: this.f.clone(), blend: 0.16, side, camS: -side };
    const land = [T1, () => { if (low) { F.breakGround(G.pos.clone(), 6, 0.8); F.world.trees?.impulse(G.pos, 12, 16); } F.fx.play('slam', { gain: 0.8, pos: G.c }); }];
    const thrown = [0.02, () => F.fx.hurl(G.c.clone(), F.duo.dirOf([-x, 0.2, 0], _w).clone(), 0.5, G)];
    const hero = (K) => K.map((k) => { const q = k.slice(); q[4] = track(S.Y, k[0])[0]; while (q.length < 7) q.push(0); q[7] = k[7] || 'io'; return q; });
    if (wait) {
      // Гронн пропахал ногами и осел на колено, трясёт головой. Герой уже занёс дом с другой стороны. Дальше — только по ЛКМ
      const z = slam ? 0 : -1.6, kn = (o) => mix(Q.G_KNEEL, o);
      S.U = [...S.U.slice(0, 3), [HOLD, S.U[2][1] + (slam ? 0 : 5), S.U[2][2] + (slam ? 4 : -3), 'io']];
      S.Y = [S.Y[0], [S.U[2][0], S.Y[1][0] < S.Tc ? S.Y[1][1] : 0, 'io'], [HOLD, S.Y[1][0] < S.Tc ? S.Y[1][1] * 1.08 : 0, 'io']];
      F.duo.start({
        len: HOLD, hero: true, maul: this, lag: 0.7, camLock: true,
        g: [[0, ...ga, 0, 0, 0], [0.16, ga[0] * 0.5, ga[1] + 2.4, ga[2] * 0.5 - 0.8, spin * 0.4, -0.5, x * 0.7, 'out'], [T1, ga[0] * 0.12, 0, z * 0.7, spin, -0.2, 0, 'in'], [T1 + 0.24, 0, 0, z, spin, 0, 0, 'out'], [HOLD, 0, 0, z, spin]],
        h: hero([[0, at[0], at[1], at[2]], [0.6, 0, S.y + S.rise * 0.7, S.z + 0.6, 0, 0, 0, 'io'], [HOLD, 0, S.y + S.rise, S.z + 0.8]]),
        gp: [[0, S0.hurt], [0.16, Q.H_FLUNG], [T1 + 0.02, Q.LAND, 'out'], [T1 + 0.36, Q.G_KNEEL], [T1 + 0.62, kn({ nk: [0.34, 0.5, 0.1] })], [T1 + 0.86, kn({ nk: [0.3, -0.46, -0.1] })], [T1 + 1.08, kn({ nk: [0.2, 0.2, 0] })], [T1 + 1.5, kn({ py: -0.4, sp: [0.12, 0, 0], ch: [0.06, 0, 0], nk: [-0.42, 0, 0] })], [HOLD, kn({ py: -0.3, sp: [0.1, 0, 0], ch: [0.04, 0, 0], nk: [-0.42, 0, 0] })]],
        hp: [[0, mirror(S_H)], [S.U[2][0], pose], [HOLD, mix(pose, { ch: [pose.ch[0] - 0.05, pose.ch[1], pose.ch[2]] })]],
        // Выше и чуть дальше: на переднем плане Гронн на колене, за ним герой с занесённым домом
        cam: [...fly, [T1 + 0.7, M[1] * 0.8, M[2] + 2.6, M[3] * 1.15, [0, S.y * 0.6 + 4.6, S.L * 0.5], 64, 0], [HOLD, M[1] * 0.72, M[2] + 2.4, M[3] * 1.05, [0, S.y * 0.6 + 4.8, S.L * 0.5], 61, 0.01]],
        rate: [[0, 1], [HOLD, 1]],
        ev: [thrown, land],
        grab: () => this.grip(),
        end: () => this.lull(),
      }, axes);
      return;
    }
    if (hit) {
      // Дом уже занесён: от нажатия до удара — один короткий ход
      const cut = S.Tc - 0.34, late = (K) => K.filter((k) => k[0] >= S.Tc - 1e-4).map((k) => [k[0] - cut, ...k.slice(1)]);
      S.U = [S.U[0], ...late(S.U)];
      S.Y = [[0, yaw, 'io'], ...late(S.Y)];
      S.hp = [[0, pose], ...late(S.hp)];
      S.rate = [[0, 1], ...late(S.rate)];
      C.splice(0, C.length, now, ...late(C));
      S.T -= cut; S.Tc = 0.34;
    } else {
      S.hp = [[0, mirror(S_H)], ...S.hp.slice(1)];
      S.rate = S.rate.map(([t, v], i) => [t, i < 3 ? v * 1.25 : v]);
      C.splice(0, 1, ...fly);
    }
    const T = S.T, T2 = slam ? T - 0.3 : T - 0.34, up = (o) => mix(Q.LAND, { py: -0.6, nk: [-0.6, 0, 0], ...o });
    F.duo.start({
      len: T + 0.06, hero: true, maul: this, lag: 0.7, camLock: true,
      g: hit
        ? slam ? [[0, ...ga], [T - 0.2, 0, 0, 0], [T, 0, 0, 0], [T + 0.06, ...S.off]] : [[0, ...ga], [T2, 0, 0, -1.5], [T, 0, 0.5, 0, 0, 0, 0, 'in'], [T + 0.06, S.off[0], S.off[1] + 0.5, S.off[2]]]
        : slam
        ? [[0, ...ga, 0, 0, 0], [0.16, ga[0] * 0.5, ga[1] + 2.4, ga[2] * 0.5 - 0.6, spin * 0.4, -0.5, x * 0.7, 'out'], [T1, ga[0] * 0.12, 0, -0.5, spin, -0.2, 0, 'in'], [T1 + 0.24, 0, 0, 0, spin, 0, 0, 'out'], [T, 0, 0, 0, spin], [T + 0.06, S.off[0], S.off[1], S.off[2], spin]]
        : [[0, ...ga, 0, 0, 0], [0.16, ga[0] * 0.5, ga[1] + 2.4, ga[2] * 0.5 - 0.8, spin * 0.4, -0.5, x * 0.7, 'out'], [T1, ga[0] * 0.12, 0, -1.2, spin, -0.2, 0, 'in'], [T1 + 0.24, 0, 0, -1.6, spin, 0, 0, 'out'], [T2, 0, 0, -1.5, spin], [T, 0, 0.5, 0, spin, 0, 0, 'in'], [T + 0.06, S.off[0], S.off[1] + 0.5, S.off[2], spin]],
      h: hero([[0, at[0], at[1], at[2]], [S.Tc, 0, S.y + S.rise, S.z + 0.8, 0, 0, 0, 'io'], [T, 0, S.y, S.z, 0, 0, 0, 'in'], [T + 0.06, 0, S.y, S.z]]),
      gp: hit
        ? slam ? [[0, mix(Q.G_KNEEL, { nk: [-0.42, 0, 0] })], [T - 0.24, mix(Q.G_KNEEL, { sp: [0.1, 0, 0], ch: [0.04, 0, 0], nk: [-0.6, 0, 0] })], [T - 0.06, G_UNDER, 'out'], [T, G_UNDER], [T + 0.06, S.hurt]]
          : [[0, mix(Q.G_KNEEL, { nk: [-0.42, 0, 0] })], [T2 - 0.04, up()], [T2 + 0.12, Q.LEAP, 'out'], [T, Q.LEAP], [T + 0.06, S.hurt]]
        : slam
        ? [[0, S0.hurt], [0.16, Q.H_FLUNG], [T1 + 0.02, Q.LAND, 'out'], [T1 + 0.3, Q.G_KNEEL], [S.Tc - 0.1, mix(Q.G_KNEEL, { sp: [0.1, 0, 0], ch: [0.04, 0, 0], nk: [-0.6, 0, 0] })], [T - 0.06, G_UNDER, 'out'], [T, G_UNDER], [T + 0.06, S.hurt]]
        : [[0, S0.hurt], [0.16, Q.H_FLUNG], [T1 + 0.02, Q.LAND, 'out'], [T2 - 0.04, up()], [T2 + 0.12, Q.LEAP, 'out'], [T, Q.LEAP], [T + 0.06, S.hurt]],
      hp: S.hp, cam: C, rate: S.rate,
      hit: [[T, { at: slam ? 'g.crown' : 'g.chest', dmg: (this.combo ? COMBO : DMG)[3 - this.hp] ?? 200, k: 1, dir: S.dir, stop: 0.3, ground: low ? S.ground : 0, bl: true }]],
      ev: [
        ...(hit ? [] : [thrown, land]),
        [S.Tc, () => { F.fx.play('rush', { gain: 1, pos: F.heroC, rate: 0.7 }); F.fx.play('whirl', { gain: 1, pos: F.heroC, rate: 0.7 }); }],
        [T, () => this.impact(S, low)],
      ],
      grab: () => this.grip(),
      end: (_, d) => this.after(S, d),
    }, axes);
  }

  // Не дождался ЛКМ: дом снова на плече, Гронн поднялся. Следующая ЛКМ продолжит с того же удара
  lull() {
    const F = this.F, P = F.player;
    this.dazed = false;
    this.mode = 'carry';
    this.heldT = this.queue = 0;
    P.held = this.token;
    this.uv.set(0, 0, 0);
    F.hr.uncontact();
    F.hr.release(0.25);
  }

  // Партитура удара по размеру того, что в руках
  make(kind, low, f = this.f, way = this.side) {
    // Сверху целый дом бьёт самой верхушкой: падает вдоль улицы, как дерево
    const tip = kind === 'slam' && this.tall && !this.choked && (this.knob || (this.len > this.rc + 6 && this.len < 106)), back = this.knob ? this.r * 1.6 + 4 : 0;
    // Плоский дом может лечь плашмя: тогда он ниже, иначе пройдёт у Гронна над головой
    const q0 = this.sec, flat = !q0 || q0.rot || q0.shape ? this.r : Math.min(this.r, (Math.abs(f.x) * q0.w + Math.abs(f.z) * q0.d) * 0.5);
    const r = this.r, L = tip && !this.knob ? this.len - 5 : this.rc + 0.6, yc = low ? Math.max(1.6, flat * 0.72) : 1.6, k = clamp(L / 17, 0.8, 1.7);
    // Дом касается Гронна стеной, а не проглатывает его и не останавливается в метрах от него
    const face = kind === 'slam' || this.knob ? 0 : this.touch(L, yc, f, way);
    const off = face || Math.sqrt(Math.max(0, r * r - (yc - 1.6) ** 2)) + 0.5, y = yc - 1.38, z = Math.sqrt(Math.max(4, L * L - off * off)), aH = Math.asin(clamp(off / L, 0, 0.95)) / rad;
    // Длинный столб заходит сверху по косой: над крышами — и вниз на Гронна вдоль улицы
    const big = this.len > 34, q = big ? 1.16 : 1;
    // Ствол шире дома (26 м): камера отходит, иначе в кадре одна стена, а к удару берёт Гронна крупнее объективом
    const w = this.tall ? Math.max(0, r - 6) : 0;
    void k;
    const rate = (T, Tc) => [[0, 1], [Tc - 0.1, 0.8], [Tc + 0.06, 0.75], [T - 0.1, 1.1], [T - 0.02, 0.5], [T + 0.06, 0.5]];
    if (kind === 'slam') {
      const T = 1.24 * q, Tc = 0.86 * q, yy = Math.max(3.4, r * 0.5 + L * 0.12), eH = Math.asin(clamp((r * 0.5 - yy - 1.38) / L, -0.9, 0.9)) / rad;
      return {
        T, Tc, L, tip, y: yy, rise: 5 * k, z: L * Math.cos(eH * rad), ground: 10 + r * 0.9, end: 1.5, off: [0, -0.5, 0], hurt: Q.G_KNEEL,
        U: [[0, 0, 0, 'io'], [0.5, 8, 102, 'io'], [Tc, 0, 132, 'io'], [T, 0, eH, 'in'], [T + 0.34, 0, eH - 1, 'out'], [T + 1.5, 0, 74, 'io']],
        Y: [[0, 0, 'io'], [Tc, 0, 'io'], [2.8, 0, 'io']],
        hp: [[0, LIFT], [0.5, O_C], [Tc, mix(O_C, { sp: [-0.42, 0, 0], ch: [-0.44, 0, 0] })], [T, O_H, 'snap'], [T + 0.4, O_H], [T + 1.4, LIFT]],
        dir: [0, -1, -0.1], throw: [0, 0.5, -1], speed: 1000, rate: rate(T, Tc),
        // Целая башня: камера рядом с Гронном — в глубине герой заносит дом над улицей, и дом падает сюда.
        // Обычная — сбоку и снизу: герой завис, башня за головой, Гронн под ней
        cam: tip ? [[0, 8, 3.4, L - 13, [0, yy + 7, L], 62], [Tc * 0.55, 7, 2.6, L * 0.4, [0, yy + 14, L * 0.94], 66, 0.02], [Tc, 5.5, 1.9, -10 - back, [0, Math.min(26, L * 0.34), L * 0.72], 72, 0.03], [T - 0.1, 5.5, 1.8, -12 - back, [0, 9, 14], 66, 0.01], [T + 0.06, 6, 2, -13 - back, [0, 3.4 + back * 0.2, 0], 58, -0.02]]
          : this.tall ? [[0, r + 4 + w * 2, 2.4, -7 - w, [0, yy + 6, L * 0.7], 60], [Tc, r + 5 + w * 2, 1.8, -8 - w, [0, yy + 13, L * 0.7], 70, 0.03], [T - 0.1, r + 5.5 + w * 2, 1.8, -7 - w, [0, 6 + r * 0.4, L * 0.36], 66 - w, 0.01], [T + 0.06, r + 6 + w * 2, 2, -6 - w, [0, 2.6 + r * 0.12, 1.4], 58 - w * 1.6, -0.02]] : [[0, 4 + r * 0.3, yy + 2, L + 7, [0, yy + 2, L * 0.5], 60], [Tc, 11 + r, 1.5, L * 0.66, [0, yy + 4 * k + r * 0.3, L * 0.8], 70, 0.04], [T - 0.1, 11 + r, 1.7, L * 0.42, [0, 3 + r * 0.35, L * 0.42], 66, 0.01], [T + 0.06, 11 + r, 2, L * 0.3, [0, 2 + r * 0.2, L * 0.2], 60, -0.02]],
      };
    }
    const up = kind === 'rise', T = 1.16 * q, Tc = 0.82 * q;
    return {
      T, Tc, L, y: Math.max(y, 0.4), rise: up ? 2.2 : 1.6, z, ground: 6, end: 1.45, off: [-1.4, up ? 1.2 : 0.3, -0.3], hurt: up ? Q.G_CHIN : Q.G_HEAD,
      U: up
        ? [[0, 0, 0, 'io'], [0.48, 108, big ? 62 : 26, 'io'], [Tc, 126, big ? 44 : 0, 'io'], [T, aH, 0, 'in'], [T + 0.021, aH, 0], [T + 0.24, -34, 44, 'lin'], [T + 0.6, -50, 72, 'out'], [T + 1.45, -20, 80, 'io']]
        : [[0, 0, 0, 'io'], [0.48, 106, big ? 64 : 32, 'io'], [Tc, 124, big ? 46 : 14, 'io'], [T, aH, 0, 'in'], [T + 0.021, aH, 0], [T + 0.24, -36, big ? 30 : 20, 'lin'], [T + 0.6, -52, big ? 58 : 48, 'out'], [T + 1.45, -20, 80, 'io']],
      Y: [[0, 0, 'io'], [0.48, -72, 'io'], [Tc, -92, 'io'], [T, -aH * 0.7 + 14, 'in'], [T + 0.24, 52, 'lin'], [T + 0.6, 78, 'out'], [T + 1.45, 20, 'io']].map((q) => [q[0], q[1] * rad, q[2]]),
      hp: [[0, LIFT], [0.48, S_C], [Tc, S_CC], [T, S_H, 'snap'], [T + 0.26, S_T, 'out'], [T + 0.7, S_T], [T + 1.4, LIFT]],
      dir: up ? [-0.4, 1, -0.4] : [-1, 0.12, -0.3], throw: up ? [-0.25, 1, -0.45] : [-1, 0.24, -0.5], speed: up ? 1050 : 1250, rate: rate(T, Tc),
      // Целая башня — от Гронна: в глубине герой её заносит, и она налетает оттуда
      cam: this.knob ? [[0, 7, 2.6, -r - 8, [0, 6, L * 0.4], 58], [Tc, 8, 2.2, -r - 9, [-6, 14, L * 0.3], 64, 0.03], [T - 0.1, 9, 2.2, -r - 8, [-3, 6, 4], 62], [T + 0.06, 10, 2.6, -r - 7, [0, 3.4, 1], 58, -0.03]]
        : this.tall ? [[0, 9.5 + w, 2.2, -6 - w * 2, [0, 7 + w, L * 0.6], 60 + w], [Tc, 9 + w * 0.6, 1.6, -6.5 - w * 1.6, [-3, 12 + w, L * 0.56], 70, 0.03], [T - 0.1, 7.6 + w * 0.6, 1.5, -5.6 - w * 1.2, [-1.5, 4.5 + w * 0.3, Math.max(0, 4 - w)], 64 - w * 1.4, 0.01], [T + 0.06, 7.2 + w * 0.6, 1.6, -5 - w * 1.1, [0, 2.3 + w * 0.2, w ? 0 : 0.4], 54 - w * 1.6, -0.03]]
        : [[0, 4 + r * 0.3, y + 2.4, L + 7, [0, y + 2, L * 0.5], 60], [Tc, 6 + r * 0.6, y + 1.2, L + 6, [-3, y + 1.5, L * 0.6], 66, 0.05], [T - 0.1, 9 + r * 0.75, 2.4, L * 0.62, [-4, 3 + r * 0.15, L * 0.4], 66, -0.02], [T + 0.06, 9 + r * 0.75, 2.6, L * 0.42, [0, 2.6 + r * 0.15, L * 0.2], 58, -0.04]],
    };
  }

  // Насколько ось дома проходит мимо Гронна, чтобы стена пришлась ему в тело: у прямоугольного дома, повёрнутого
  // углом, это решают грани на его высоте, а не самый дальний угол
  touch(L, yc, f, way) {
    const S = this.items.filter((s) => !s.gone && solid(s)), l = _t1.crossVectors(UP, f);
    const gap = (off) => {
      const a = Math.asin(clamp(off / L, 0, 0.95)), z = Math.sqrt(Math.max(4, L * L - off * off));
      const u = _t2.copy(l).multiplyScalar(Math.sin(a) * way).addScaledVector(f, -Math.cos(a));
      const g = _t3.copy(f).multiplyScalar(-z).addScaledVector(UP, 1.5 - yc).addScaledVector(u, -0.56).applyQuaternion(_tq.setFromUnitVectors(UP, u).invert());
      let best = 99;
      for (const s of S) {
        if (g.y < s.y0 - 0.1 || g.y > s.y0 + s.h + 0.1) continue;
        let x = g.x - s.x, y = g.z - s.z;
        if (s.rot) { const c = Math.cos(s.rot), n = Math.sin(s.rot), t = x * c - y * n; y = x * n + y * c; x = t; }
        best = Math.min(best, /pillar|round|sphere/.test(s.shape || '') ? Math.hypot(x, y) - s.w * 0.5 : Math.hypot(Math.max(0, Math.abs(x) - s.w * 0.5), Math.max(0, Math.abs(y) - s.d * 0.5)));
      }
      return best;
    };
    for (let o = Math.min(this.r * 1.5 + 1, L * 0.7); o > 0.6; o -= 0.25) if (gap(o) <= 0.5) return o;
    return 0;
  }

  clock() { return this.F.duo.on && this.F.duo.m.maul === this ? this.F.duo.t : this.t; }

  // Где ствол и руки в этот миг удара
  solve() {
    const S = this.plan, t = this.clock(), [az, el] = track(S.U, t), a = az * rad, e = el * rad, ce = Math.cos(e);
    this.u.set(0, 0, 0).addScaledVector(this.l, Math.sin(a) * ce * this.side).addScaledVector(UP, Math.sin(e)).addScaledVector(this.f, -Math.cos(a) * ce).normalize();
    this.B.copy(this.F.player.pos).addScaledVector(UP, 1.38).addScaledVector(this.u, 0.56);
  }

  // Обе кисти — на изломе
  grip() {
    const R = this.F.hr;
    this.solve();
    const hand = (s) => (out) => {
      this.solve();
      _w.crossVectors(this.u, UP);
      if (_w.lengthSq() < 0.02) _w.copy(this.l);
      out.copy(this.B).addScaledVector(_w.normalize(), s * 0.14).addScaledVector(this.u, s * 0.08);
    };
    R.contact('armR', hand(1), { w: 1, rate: 40 });
    R.contact('armL', hand(-1), { w: 1, rate: 40 });
  }

  // Доводит удар: масса уносит его следом
  follow(t) {
    const F = this.F, P = F.player;
    this.mode = 'swing';
    this.t = t;
    this.y0 = P.pos.y;
    P.driven = this.swingDrive;
    P.poseQ = P.quat.clone();
    F.hr.play(this.plan.hp, { t, blend: 0.05 });
    this.grip();
  }

  swingTick(dt) {
    const F = this.F, P = F.player, S = this.plan;
    if (!this.on || this.mode !== 'swing') { P.driven = null; P.poseQ = null; F.hr.uncontact(); F.hr.release(0.2); return; }
    this.t += dt;
    F.hr.t = this.t;
    P.vel.multiplyScalar(Math.exp(-6 * dt));
    P.groundY = F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 1);
    P.pos.addScaledVector(P.vel, dt);
    // Замах в пустоту — с того места, где стоит, только выше: ствол не должен скрести по земле
    if (this.t < S.T) P.pos.y = lerp(this.y0, Math.max(this.y0, P.groundY + S.y), clamp(this.t / S.Tc, 0, 1));
    P.grounded = false; P.falling = false;
    P.poseQ.setFromEuler(_e.set(0, Math.atan2(-this.f.x, -this.f.z) + track(S.Y, this.t)[0] * this.side, 0));
    if (this.t > S.T + S.end || (this.t > S.T + 0.62 && this.queue > 0)) {
      this.mode = 'carry';
      this.heldT = 0;
      P.driven = null;
      P.quat.copy(P.poseQ);
      P.poseQ = null;
      P.held = this.token;
      this.uv.set(0, 0, 0);
      F.hr.uncontact();
      F.hr.release(0.25);
    }
  }

  // Боёк дошёл до Гронна
  impact(S, low) {
    this.solve();
    this.place();
    const F = this.F, W = F.world, p = this.along(S.tip && !this.knob ? S.L - 2 : this.rc, new THREE.Vector3()), at = F.gronn.c.clone();
    const dir = F.duo.dirOf(S.dir, new THREE.Vector3());
    W.effects.air?.(at.clone(), { type: 'shell', radius: 60, life: 0.8, amp: 0.05 });
    W.effects.air?.(at.clone().setY(at.y - 1), { type: 'flat', radius: 90, life: 1, amp: 0.03 });
    F.fx.play('bigBoom', { gain: 1, pos: at });
    F.fx.play('slam', { gain: 1, pos: at, rate: 0.7 });
    F.fx.play('titanTear', { gain: 0.9, pos: at, rate: 0.8 });
    if (low) F.kit.windows(at, 46);
    W.impact?.(at, this.r + 8, 60);
    // Сбоку весь стоп-кадр стена стоит на Гронне целой и разлетается, когда удар идёт дальше
    if (S.dir[1] < -0.5) this.crack(p, dir); else this.split = dir;
    F.gore.chunks(at, dir, 34, 34, 1.4);
    F.dir.push(dir, 1.6);
  }

  snap() {
    const dir = this.split;
    this.split = null;
    if (dir && this.on) this.crack(this.along(this.rc, new THREE.Vector3()), dir);
  }

  // Каждый удар стоит ей куска; третий — всей
  crack(p, dir) {
    const F = this.F, city = F.world.city;
    this.hp--;
    this.place();
    this.group.updateMatrixWorld(true);
    const left = this.items.filter((s) => !s.gone && solid(s));
    // Венец теряет чашу раньше шара, колонна — верхний этаж
    const cup = left.find((s) => s.shape === 'cradle');
    const top = left.reduce((a, s) => (s.y0 > a.y0 ? s : a), left[0]);
    // Шар держится до последнего удара: только стёкла да бетон летят. Последняя секция — тоже: на третий удар ещё есть чем бить
    if (this.hp > 0 && !cup && (top?.shape === 'sphere' || left.length < 2)) {
      F.world.audio?.glass?.(1, p.clone());
      city.spawnGlass?.(p.clone(), dir, 40);
      F.gore.chunks(p, dir, 30, 30, 1.3);
      return;
    }
    // Столб переламывается там, где пришёлся удар: всё, что дальше, разлетается
    let off = left;
    if (this.hp > 0 && left.length > 1) {
      off = [cup || top];
      if (this.tall && !this.ball) { const cut = Math.max(this.rc, this.len * 0.55); const far = left.filter((s) => s.y0 + s.h * 0.4 > cut); if (far.length && far.length < left.length) off = far; }
    }
    city.shatter(this.few(off), this.group.matrix, p, dir, 60, 0);
    F.world.audio?.crumble?.(1, 'concrete', p.clone());
    F.world.audio?.glass?.(0.7, p.clone());
    if (off.length === left.length) { this.remove(); return; }
    for (const s of this.items) if (s.of && off.includes(s.of)) off.push(s);
    for (const s of off) {
      s.gone = true;
      const i = this.items.indexOf(s);
      for (const part of this.group.children) { part.setMatrixAt(i, ZERO); part.instanceMatrix.needsUpdate = true; }
    }
    this.measure();
  }

  // На обломки идёт не больше дюжины секций, через одну по всей длине
  few(S, n = 12) { return S.length <= n ? S : S.filter((_, i) => Math.floor(i * n / S.length) !== Math.floor((i - 1) * n / S.length)); }

  // ---------------------------------------------------------------- по пути: дома, машины, фонари
  sweep(rdt) {
    const F = this.F, W = F.world, city = W.city;
    this.along(this.rc, _p);
    if (!this.prev) { this.prev = _p.clone(); return; }
    const v = _v.subVectors(_p, this.prev), sp = v.length() / Math.max(rdt, 1e-3);
    this.prev.copy(_p);
    this.sweepT -= rdt;
    if (sp < 60 || this.sweepT > 0) return;
    this.sweepT = 0.05;
    const dir = v.normalize().clone(), at = _p.clone();
    W.dust.burst(at, 3, { size: [3, 8], speed: 5, life: [0.6, 1.6], color: 0xb0a698 });
    W.impact?.(at, this.r + 1.5, 34);
    const lim = this.tall ? 5 : 3;
    if (this.swept >= lim) return;
    const out = [];
    for (const d of this.len > this.rc * 1.4 ? [this.len * 0.92, this.rc, this.rc * 0.6] : [this.rc, this.rc * 0.6]) {
      city.sphereQuery(this.along(d, _c), this.r * 0.6, out);
      const s = out.find((q) => q.alive && !this.hitB?.has(q.b));
      if (!s) continue;
      (this.hitB || (this.hitB = new Set())).add(s.b);
      this.swept++;
      const cp = city.closestPoint(s, _c, new THREE.Vector3());
      city.damage(s, Math.min(s.hp * 0.8, 260), cp, dir, 70);
      city.shatterWindows(s, cp, dir);
      F.gore.chunks(cp, dir, 16, 24, 1.3);
      F.fx.play('slam', { gain: 0.7, pos: cp, rate: 0.8 });
      if (this.swept >= lim) break;
    }
  }

  // ---------------------------------------------------------------- вырывает и поднимает
  ripTick(dt) {
    const F = this.F, P = F.player, rdt = F.realDt;
    if (!this.on || this.mode !== 'rip') { P.driven = null; P.poseQ = null; F.hr.release(0.2); return; }
    this.t += rdt;
    P.vel.set(0, 0, 0);
    if (this.t < 0.4) P.pos.lerp(_p.copy(this.go).setY(this.deep ? this.go.y : P.pos.y), 1 - Math.exp(-20 * rdt));
    P.groundY = F.world.city.groundHeightAt(P.pos.x, P.pos.z, P.pos.y + 2.5);
    if (P.pos.y < P.groundY) P.pos.y = P.groundY;
    P.grounded = P.pos.y < P.groundY + 0.6;
    P.poseQ.slerp(_q.setFromEuler(_e.set(0, Math.atan2(this.face.x, this.face.z), 0)), 1 - Math.exp(-14 * rdt));
    void dt;
    if (this.t < this.ripT) return;
    this.mode = 'carry';
    // С бокового кадра — сразу за спину: пока камера летела через полквартала, героя не было видно
    if (F.dir?.rail === this.shot) { F.dir.cut(); F.realRig.pitch = 0; }
    this.unshot();
    P.driven = null;
    P.quat.copy(P.poseQ);
    P.poseQ = null;
    P.held = this.token;
    this.uv.set(0, 0, 0);
    F.hr.release(0.3);
  }

  // ---------------------------------------------------------------- кадр: после поз
  tick(dt, rdt) {
    if (this.queue > 0) this.queue -= rdt;
    if (!this.on) return;
    if (this.mode === 'carry') this.heldT += rdt;
    const F = this.F, P = F.player;
    if (this.mode === 'held') return;                 // в руках у Гронна: ведёт tower.js
    if (this.mode === 'fly') { this.flyTick(dt); return; }
    if (this.mode === 'rip') {
      // Падает в руки: сперва тяжело, потом сразу
      const T = this.ripT, k = clamp((this.t - T * 0.16) / (T * 0.68), 0, 1), e = k * k * (3 - 2 * k);
      this.hands(_p);
      if (this.tall) {
        // Целая башня: сперва дрожит и выходит из земли вверх, потом ложится на руки
        const s = (q) => q * q * (3 - 2 * q), up = s(clamp(k / 0.6, 0, 1)), over = s(clamp((k - 0.34) / 0.66, 0, 1)), q = (1 - k) * 0.18;
        this.B.lerpVectors(this.B0, _p, over);
        this.B.y = lerp(this.B0.y, _p.y, up) + Math.sin(Math.PI * clamp(k, 0, 1)) * 3.5;
        this.B.x += (Math.random() - 0.5) * q; this.B.z += (Math.random() - 0.5) * q;
        if (Math.random() < rdt * 26 && k < 0.85) F.gore.chunks(this.along(HANDLE, _c).addScaledVector(_w.set(Math.random() - 0.5, 0, Math.random() - 0.5), this.r), _v.set(0, -1, 0), 2, 5, 1.4);
      } else this.B.lerpVectors(this.B0, _p, e * e * 0.4 + e * 0.6);
      _q.setFromUnitVectors(UP, this.u0);
      _q2.setFromUnitVectors(UP, _v.set(-this.face.x * 0.12, 1, -this.face.z * 0.12).normalize());
      this.u.copy(UP).applyQuaternion(_q.slerp(_q2, e));
      this.along(Math.min(this.rc, 30) * 0.5, this.c).lerp(F.heroC, 0.35);
      if (this.tall) this.film(clamp(this.t / T, 0, 1));
      if (k >= 1 && !this.caught) {
        this.caught = true;
        F.breakGround(P.pos.clone(), 8, 0.9);
        F.fx.play('slam', { gain: 0.9, pos: F.heroC, rate: 0.6 });
        F.hr.jolt(0.8, 0, 0);
      }
    } else if (this.mode === 'swing') {
      this.solve();
      if (this.dazed) {
        // Гронн на ногах не держится, дом занесён: нажал — бьёт
        if (F.duo.m?.maul !== this) this.lull();
        else if (this.queue > 0 && F.duo.t > T1 + 0.08) {
          const [kind, side] = this.choose(this.key);
          this.queue = 0;
          this.again(kind, side, this.plan, F.duo, 'hit');
          this.solve();
        }
      } else this.sweep(rdt * Math.max(F.timeScale, 0.05));
      if (this.split && (F.duo.m?.maul !== this || F.duo.stopT <= 0)) { this.snap(); if (!this.on) return; }
    } else {
      if (P.held !== this.token) {
        // Руки заняты чужим делом (удар, хватка) — выронил
        this.letGo();
        return;
      }
      this.hands(this.B);
      // Тяжёлая: отстаёт на разгоне, перелетает на остановке
      _v.copy(UP).addScaledVector(P.facing, -0.1).addScaledVector(P.vel, -0.004 * Math.min(1, 160 / Math.max(1, P.speed)));
      // ЛКМ нажата, а Гронн ещё летит: дом уже отведён назад, ждёт его
      if (this.wait) _v.add(_w.subVectors(F.heroC, F.gronn.c).setY(0).normalize().multiplyScalar(0.55));
      _v.normalize();
      this.uv.addScaledVector(_w.subVectors(_v, this.u), (this.len > 50 ? 9 : 16) * rdt).multiplyScalar(Math.exp((this.len > 50 ? -2.8 : -3.2) * rdt));
      this.u.addScaledVector(this.uv, rdt).normalize();
      if (Math.random() < rdt * 5) F.world.dust.burst(this.along(HANDLE, _p), 1, { size: [1.5, 4], speed: 2, life: [1, 2.4], color: 0xb0a698 });
    }
    this.place();
  }

  // ---------------------------------------------------------------- швырнул
  hurl(vel) {
    const F = this.F;
    if (!this.on) return;
    if (vel.length() < 40) { this.letGo(); return; }
    this.mode = 'fly';
    this.t = 0;
    this.vel.copy(vel);
    this.axis = _p.crossVectors(this.u, vel).normalize().clone();
    if (this.axis.lengthSq() < 0.5) this.axis.set(1, 0, 0);
    F.fx.play('rush', { gain: 1, pos: F.heroC, rate: 0.6 });
    F.fx.wind(F.heroC, _v.copy(vel).normalize(), 18, 0.5);
    F.dir.push(_v.copy(vel).normalize(), 0.8);
  }

  flyTick(dt) {
    const F = this.F, G = F.gronn, W = F.world;
    this.t += dt;
    this.vel.y -= 9 * dt;
    // Крутится вокруг середины
    const mid = this.along(this.len * 0.5, new THREE.Vector3()).addScaledVector(this.vel, dt);
    // Летит к нему: шаг в сторону не спасает
    if (F.isTarget(G) && this.t < 1.2) {
      _v.subVectors(G.c, mid);
      if (_v.lengthSq() < 200 * 200 && _v.normalize().dot(_w.copy(this.vel).normalize()) > 0.7) this.vel.addScaledVector(_v, 160 * dt).clampLength(0, 220);
    }
    this.u.applyQuaternion(_q.setFromAxisAngle(this.axis, 3.4 * dt)).normalize();
    this.B.copy(mid).addScaledVector(this.u, -this.len * 0.5);
    this.place();
    // До него
    if (F.isTarget(G) && !F.duo.on) {
      const s = clamp(_v.subVectors(G.c, this.B).dot(this.u), 0, this.len);
      if (this.along(s, _p).distanceTo(G.c) < this.r * 0.7 + 2.4 + this.vel.length() * dt) {
        const dir = this.vel.clone().normalize(), at = G.c.clone();
        F.fx.blow(at.clone(), dir.clone(), 1, 0.2, 'g.chest', true);
        F.fx.play('bigBoom', { gain: 1, pos: at });
        W.effects.impactFrame?.();
        G.damage(130, at.clone(), dir.clone(), 'duo');
        this.burst(dir);
        G.chainEnd();
        G.go('knock');
        dir.y = Math.max(dir.y, 0.15);
        G.launch(dir.normalize(), 1300, 0.8);
        F.fx.hurl(at.clone(), dir.clone(), 1, G);
        return;
      }
    }
    // До дома или земли
    this.along(this.rc, _p);
    const gy = F.ground(_p.x, _p.z);
    const seg = this.t > 0.12 ? W.city.segAt(_p, 0) : null;
    const tip = this.along(this.len, _c), end = this.t > 0.35 && tip.y < F.ground(tip.x, tip.z);
    if (_p.y - this.r * 0.5 < gy || this.B.y < gy || end || seg || this.t > 4) {
      const dir = this.vel.clone().normalize();
      if (seg) W.city.damage(seg, 260, W.city.closestPoint(seg, _p, new THREE.Vector3()), dir, 80);
      else if (_p.y < gy + 30) F.breakGround(_p.clone().setY(gy + 0.5), 14, 1);
      this.burst(dir);
    }
  }

  // Вся — в обломки
  burst(dir) {
    const city = this.F.world.city, p = this.along(this.rc, new THREE.Vector3());
    this.place();
    city.shatter(this.few(this.items.filter((s) => !s.gone && solid(s))), this.group.matrix, p, dir, 55, 0);
    this.F.world.audio?.crumble?.(1, 'concrete', p.clone());
    this.remove();
  }

  // Выпустил из рук: рушится рядом
  letGo() {
    if (!this.on || this.mode === 'fly') return;
    const P = this.F.player;
    if (P.held === this.token) P.held = null;
    const mine = this.owns(P.driven);
    this.burst(_v.set(P.facing.x, -0.4, P.facing.z).normalize().clone());
    if (mine) { P.driven = null; P.poseQ = null; this.F.hr.release(0.2); }
  }

  remove() {
    this.on = false;
    this.split = null;
    this.dazed = false;
    this.mode = '';
    this.unshot();
    this.caught = false;
    this.hitB = null;
    this.queue = 0;
    const P = this.F.player;
    if (P.held === this.token) P.held = null;
    if (this.group) {
      this.group.parent?.remove(this.group);
      for (const part of this.group.children) part.dispose();
      this.group = null;
    }
    if (!this.alien) this.F.hr?.uncontact();
  }

  clear() { if (this.on || this.group) this.remove(); this.caught = false; }
}
