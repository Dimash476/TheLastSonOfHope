import * as THREE from 'three';
import { WORLD } from '../config.js';
import { ISLE, ISLE_FALL, isleToLocal, isleToWorld, islandSample, islandHeight } from './layout.js';
import { createTintMaterial } from './beach.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B, C, M, ico } from './isleplaces.js';
import { makePersonGeometry, createPeopleMaterial } from './people.js';

// Места Райского острова, ради которых туда летят: курорт с бассейном и вертолётной
// площадкой, пристань с яхтами и гидросамолётом, тропа в джунгли (подвесные мосты
// между деревьями-великанами, домик на дереве, водопад), древнее святилище, смотровая
// площадка на краю кратера, рынок в рыбацкой деревне; в лагуне — катамаран, гидроциклы,
// каяки, доски для гребли и линия буйков.

const WL = WORLD.waterLevel;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const UP = new THREE.Vector3(0, 1, 0);
// Для людей острова
const _AX = new THREE.Vector3(1, 0, 0);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _c = new THREE.Color();
const _fp = new THREE.Vector3(), _fv = new THREE.Vector3(), _fs = new THREE.Vector3();
const _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion(), _fe = new THREE.Euler();
const _fm = new THREE.Matrix4(), _fm2 = new THREE.Matrix4();
const SUN_SWIM = [0xe63946, 0x2a9d8f, 0xf4a261, 0x1d3557, 0xffd166, 0x8338ec, 0xff6b9a];
const SUN_SKIN = [0xf1c7a5, 0xe0ac85, 0xc68a62, 0x9a6640, 0x6b4429, 0xd29b74, 0xf5d5bd];

// Высота видимого рельефа острова: та же сетка 256×256 и те же треугольники, что в
// Island.buildTerrain (истинная высота между узлами отличается — тропа висела бы или тонула)
const ISN = 256, ISS = ISLE.size / ISN, IH = ISLE.size / 2;
const _hc = new Map();
function gridH(ix, iy) {
  const k = ix * 1000 + iy;
  let h = _hc.get(k);
  if (h === undefined) {
    const [x, z] = isleToWorld(-IH + ix * ISS, -IH + iy * ISS);
    h = islandSample(x, z)?.h ?? WL;
    _hc.set(k, h);
  }
  return h;
}
export function isleMeshHeight(x, z) {
  const [u, v] = isleToLocal(x, z);
  const gx = (u + IH) / ISS, gy = (v + IH) / ISS;
  const ix = Math.max(0, Math.min(ISN - 1, Math.floor(gx))), iy = Math.max(0, Math.min(ISN - 1, Math.floor(gy)));
  const fx = gx - ix, fy = gy - iy;
  const ha = gridH(ix, iy), hb = gridH(ix, iy + 1), hc = gridH(ix + 1, iy + 1), hd = gridH(ix + 1, iy);
  return fx + fy <= 1 ? ha + (hd - ha) * fx + (hb - ha) * fy : hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fy);
}

// Направление к морю по градиенту расстояния до берега
function seaDir(x, z) {
  const a = islandSample(x + 4, z), b = islandSample(x - 4, z), c = islandSample(x, z + 4), d = islandSample(x, z - 4);
  const gx = a.sd - b.sd, gz = c.sd - d.sd, l = Math.hypot(gx, gz) || 1;
  return new THREE.Vector2(-gx / l, -gz / l);
}
// Система берега (как у пляжа тусовки): точка на кромке, нормаль к морю и касательная
function shoreFrame(isle, F, a) {
  const p = isle.at(F, a, 0);
  const n = seaDir(p.x, p.z);
  let lo = -400, hi = 400;
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (islandSample(p.x + n.x * m, p.z + n.y * m).sd > 0) lo = m; else hi = m;
  }
  const x = p.x + n.x * lo, z = p.z + n.y * lo;
  const n2 = seaDir(x - n.x * 30, z - n.y * 30);
  return { x, z, n: n2, t: new THREE.Vector2(-n2.y, n2.x) };
}

// План мест: считается до леса, чтобы деревья не росли сквозь дома и на тропе
export function planIsleSites(isle) {
  const P = isle.party;
  const S = { clear: [], trail: [], grid: new Map() };
  S.resort = shoreFrame(isle, P, 300);
  S.marina = shoreFrame(isle, P, 470);
  const circle = (p, r) => S.clear.push({ x: p.x, z: p.z, r });
  circle(isle.at(S.resort, 0, 128), 64);
  circle(isle.at(S.resort, 64, 150), 17);
  circle(isle.at(S.marina, 0, 18), 24);

  // Святилище: самая ровная поляна за водопадом
  const fall = new THREE.Vector2(...isleToWorld(ISLE_FALL.u, ISLE_FALL.v));
  let best = null;
  for (let a = 330; a <= 560; a += 12) for (let b = 380; b <= 640; b += 12) {
    const p = isle.at(P, a, b);
    const s = islandSample(p.x, p.z);
    if (!s || s.rock > 0 || s.pool > 0 || s.h > 320 || Math.hypot(p.x - fall.x, p.z - fall.y) < 90) continue;
    const sl = Math.abs((islandHeight(p.x + 8, p.z) ?? 0) - (islandHeight(p.x - 8, p.z) ?? 0)) + Math.abs((islandHeight(p.x, p.z + 8) ?? 0) - (islandHeight(p.x, p.z - 8) ?? 0));
    const score = sl + Math.hypot(a - 420, b - 470) * 0.01;
    if (!best || score < best.score) best = { a, b, score };
  }
  S.shrine = best;
  circle(isle.at(P, best.a, best.b), 30);

  // Деревья-великаны тропы над пологом (мосты между ними, домик на последнем)
  S.trees = [[60, 222], [84, 232], [108, 240], [128, 256], [140, 284]].map(([a, b]) => isle.at(P, a, b));
  for (const t of S.trees) circle(t, 7);

  // Тропа: от дощатой дорожки пляжа через джунгли к озерцу водопада и дальше к святилищу
  const way = [[-48, 116], [-36, 150], [-4, 192], [44, 232], [100, 268], [158, 318], [206, 364], [244, 398], [292, 410],
    [best.a - 40, best.b - 50], [best.a - 6, best.b - 24]].map(([a, b]) => isle.at(P, a, b).setY(0));
  // Последний шаг — сквозь ворота к лестнице святилища
  const sc = isle.at(P, best.a, best.b).setY(0), pre = way[way.length - 1];
  way.push(sc.clone().add(pre.clone().sub(sc).normalize().multiplyScalar(13)));
  const curve = new THREE.CatmullRomCurve3(way);
  const n = Math.ceil(curve.getLength() / 2.5);
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n);
    // Лёгкая извилистость: тропа обходит корни и камни
    const t = curve.getTangentAt(i / n);
    const w = Math.sin(i * 0.21) * 1.4 + Math.sin(i * 0.07 + 2) * 2.2;
    p.x += -t.z * w; p.z += t.x * w;
    p.y = isleMeshHeight(p.x, p.z);
    S.trail.push(p);
    const key = `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`;
    if (!S.grid.has(key)) S.grid.set(key, []);
    S.grid.get(key).push(p);
  }
  // Свободно ли место для дерева: вне полян и дальше 3,5 м от тропы
  S.blocked = (x, z, trail = true) => {
    for (const c of S.clear) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return true;
    if (!trail) return false;
    const gx = Math.floor(x / 16), gz = Math.floor(z / 16);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = S.grid.get(`${gx + i},${gz + j}`);
      if (l) for (const p of l) if ((x - p.x) ** 2 + (z - p.z) ** 2 < 12.5) return true;
    }
    return false;
  };
  return S;
}

export class IsleSites {
  constructor(places) {
    this.pl = places;
    this.isle = places.isle;
    this.plan = this.isle.sitePlan;
    this.movers = [];          // лодки, катамаран, гидроциклы, буйки: качаются и плывут
    this.globes = [];          // фонари: светятся вечером
    this.buildTrail();
    this.buildCanopyWalk();
    this.buildShrine();
    this.buildResort();
    this.buildMarina();
    this.buildLagoon();
    this.buildLookout();
    this.buildMarket();
    this.buildGlobes();
    this.buildFolk();
    this.buildFauna();
  }

  // Матрица в системе берега F: a — вдоль, b — вглубь суши; rot — от «лицом к морю»
  at(F, a, b) { return this.isle.at(F, a, b); }
  mxF(F, a, b, rot = 0, dy = 0, s = 1) {
    const p = this.at(F, a, b);
    return new THREE.Matrix4().compose(_v.set(p.x, p.y + dy, p.z), _q.setFromAxisAngle(UP, this.isle.faceSea(F) + rot), _s.setScalar(s));
  }
  mx(p, rot = 0, s = 1) { return new THREE.Matrix4().compose(_v.copy(p), _q.setFromAxisAngle(UP, rot), _s.setScalar(s)); }
  dyn(geo, n, colors) {
    const m = new THREE.InstancedMesh(geo, this.pl.mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color(colors ? colors[i % colors.length] : 0xffffff));
    m.castShadow = true; m.receiveShadow = true;
    m.frustumCulled = false;
    this.isle.near.add(m);
    return m;
  }

  // ---------------------------------------------------------------- тропа
  buildTrail() {
    const T = this.plan.trail, pl = this.pl;
    // Лента утоптанной земли по рельефу; края рваные, цвет пятнами
    const pos = [], col = [];
    const c0 = new THREE.Color(0x6e543a), c1 = new THREE.Color(0x8a6c4a), c2 = new THREE.Color(0x5a5a34), c = new THREE.Color();
    const edge = (p, d, w) => _v.set(p.x - d.z * w, 0, p.z + d.x * w);
    const rows = [];
    for (let i = 0; i < T.length; i++) {
      const p = T[i], q = T[Math.min(T.length - 1, i + 1)], o = T[Math.max(0, i - 1)];
      const d = new THREE.Vector3(q.x - o.x, 0, q.z - o.z).normalize();
      const w = 0.85 + 0.35 * Math.sin(i * 1.7) + 0.2 * Math.sin(i * 0.43);
      const L = edge(p, d, w).clone(), R = edge(p, d, -w).clone();
      L.y = isleMeshHeight(L.x, L.z) + 0.07; R.y = isleMeshHeight(R.x, R.z) + 0.07;
      const M2 = new THREE.Vector3(p.x, p.y + 0.09, p.z);
      rows.push([L, M2, R]);
    }
    const push = (p, cc) => { pos.push(p.x, p.y, p.z); col.push(cc.r, cc.g, cc.b); };
    for (let i = 0; i < rows.length - 1; i++) {
      const [a0, b0, c0r] = rows[i], [a1, b1, c1r] = rows[i + 1];
      const k = 0.5 + 0.5 * Math.sin(i * 0.9);
      c.copy(c0).lerp(c1, k);
      const ce = c.clone().lerp(c2, 0.45);
      for (const [p0, q0, p1, q1, x0, x1] of [[a0, b0, a1, b1, ce, c], [b0, c0r, b1, c1r, c, ce]]) {
        push(p0, x0); push(p1, x0); push(q0, x1);
        push(q0, x1); push(p1, x0); push(q1, x1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
    geo.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
    geo.computeVertexNormals();
    const mat = createTintMaterial(this.isle.uTime);
    mat.roughness = 1;
    mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -4;
    this.trailMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.isle.near.add(mesh);
    this.isle.vegChunks.push({ m: mesh, x: T[T.length >> 1].x, z: T[T.length >> 1].z, far: 2600, full: 1 });

    // Ступени из брёвен на крутых участках, камни и упавшие стволы по сторонам,
    // геликонии (красные «клювы»), указатели на развилках
    const steps = [], rocks = [], logs = [], helic = [], signs = [];
    let since = 0;
    for (let i = 1; i < T.length - 1; i++) {
      const p = T[i], q = T[i + 1];
      const d = Math.hypot(q.x - p.x, q.z - p.z), slope = Math.abs(q.y - p.y) / d;
      since += d;
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      if (slope > 0.2 && since > 1.6) { steps.push(this.mx(_v.set(p.x, p.y + 0.06, p.z).clone(), yaw)); since = 0; }
      if (i % 4 === 0) {
        const side = (i * 7919) % 2 ? 1 : -1, off = 3.8 + ((i * 31) % 50) / 10;
        const x = p.x + Math.cos(yaw) * off * side, z = p.z - Math.sin(yaw) * off * side;
        const y = isleMeshHeight(x, z), r = (i * 13) % 10;
        const m = new THREE.Matrix4();
        if (r < 3) rocks.push(m.compose(_v.set(x, y - 0.2, z), _q.setFromEuler(_e.set(i, i * 2.1, i * 0.7)), _s.set(1 + r * 0.3, 0.6 + r * 0.15, 0.9 + r * 0.25)));
        else if (r < 4) logs.push(m.compose(_v.set(x, y + 0.25, z), _q.setFromEuler(_e.set(0, yaw + 0.5 + r, 0)), _s.setScalar(1)));
        else helic.push(m.compose(_v.set(x, y - 0.05, z), _q.setFromAxisAngle(UP, i * 1.3), _s.setScalar(0.9 + r * 0.06)));
      }
    }
    // Указатели: у начала тропы, у озерца, у святилища
    for (const i of [2, Math.floor(T.length * 0.72), T.length - 3]) {
      const p = T[i], q = T[i + 1];
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      signs.push(this.mx(_v.set(p.x + Math.cos(yaw) * 1.8, isleMeshHeight(p.x + Math.cos(yaw) * 1.8, p.z - Math.sin(yaw) * 1.8), p.z - Math.sin(yaw) * 1.8).clone(), yaw));
    }
    const step = M([part(C(0.16, 0.16, 1.9, 0, 0, 0, 6).rotateZ(Math.PI / 2), 0x5a4228), part(B(1.7, 0.05, 0.5, 0, -0.04, -0.28), 0x6e543a)]);
    pl.add(step, steps, null, { shadow: false, far: 500 });
    pl.add(part(new THREE.DodecahedronGeometry(1, 0), 0xffffff, 1), rocks, [0x5d6a4c, 0x6a6e5a, 0x4f5c42], { far: 700 });
    const log = M([
      part(C(0.42, 0.36, 7.5, 0, 0, 0, 7).rotateX(Math.PI / 2), 0x5a4a38),
      part(C(0.44, 0.4, 3.2, 0, 0.06, 1.2, 7).rotateX(Math.PI / 2), 0x4f6a34),       // мох
      ...[-2.2, 0.8, 2.6].map((z) => part(new THREE.ConeGeometry(0.18, 0.22, 6).translate(0.3, 0.38, z), 0xd8c8a0)),   // грибы
    ]);
    pl.add(log, logs, null, { far: 700 });
    const leaf = (rot, lean, h) => part(new THREE.PlaneGeometry(0.55, 1.7, 1, 4).translate(0, 0.85, 0).rotateX(lean).rotateY(rot).translate(0, h, 0), 0x3f8a2c, 0, (y) => Math.max(0, y - h) * 0.25);
    const heliconia = M([
      leaf(0, -0.45, 0.2), leaf(2.1, -0.5, 0.15), leaf(4.2, -0.4, 0.25), leaf(1.0, -0.3, 0.5),
      part(C(0.03, 0.03, 1.7, 0.2, 0.85, 0, 5), 0x4a7a2a),
      ...[0, 1, 2, 3, 4, 5].map((k) => part(new THREE.ConeGeometry(0.07, 0.34, 4).rotateZ((k % 2 ? 1 : -1) * 1.1).translate(0.2 + (k % 2 ? 0.12 : -0.12), 1.65 - k * 0.15, 0), 0xffffff, 1)),
    ]);
    pl.add(heliconia, helic, [0xe8302a, 0xf2a020, 0xe84a6a, 0xf2c030], { far: 450 });
    const sign = M([
      part(C(0.08, 0.08, 2.5, 0, 1.25, 0, 6), 0x6b4a2c),
      part(B(1.2, 0.24, 0.05, 0.45, 2.1, 0).rotateY(0.3), 0x9a7a48), part(B(1.1, 0.24, 0.05, -0.4, 1.75, 0).rotateY(-0.5), 0x9a7a48),
      part(new THREE.ConeGeometry(0.17, 0.25, 3).rotateZ(-Math.PI / 2).translate(1.12, 2.1, 0).rotateY(0.3), 0x9a7a48),
    ]);
    pl.add(sign, signs, null, { far: 600 });
  }

  // ---------------------------------------------------------------- мосты над пологом
  buildCanopyWalk() {
    const pl = this.pl, Tr = this.plan.trees, HP = 17;
    const bark = 0x9a9080;
    const crownSway = (y) => Math.max(0, y - 28) * 0.06;
    // Дерево-великан с площадкой на 17 м: перила, подпорки
    const kapok = M([
      part(C(1.45, 0.85, 36, 0, 18, 0, 9), bark),
      ...[0, 1, 2, 3, 4].map((k) => part(B(0.45, 5.5, 3.4, 0, 2.75, 2.2).rotateY(k * 1.2566 + 0.3), bark)),
      ...[0, 1, 2, 3, 4].map((k) => part(C(0.55, 0.22, 12, 0, 6, 0, 6).rotateZ(1.05).rotateY(k * 1.2566).translate(0, 29, 0), bark)),
      part(ico(7.5).scale(1.5, 0.48, 1.5).translate(0, 37, 0), 0xffffff, 1, crownSway),
      ...[0, 1, 2, 3, 4].map((k) => part(ico(6).scale(1.35, 0.5, 1.35).translate(Math.cos(k * 1.2566) * 9, 34 + (k % 2) * 1.5, Math.sin(k * 1.2566) * 9), 0xffffff, 1, crownSway)),
      ...[0, 1, 2, 3, 4, 5].map((k) => part(B(0.1, 14 + (k % 3) * 4, 0.1, Math.cos(k * 1.1) * (6 + k), 26 - (k % 3) * 2, Math.sin(k * 1.1) * (6 + k)), 0x3f5a2c)),
      part(C(4.9, 4.9, 0.3, 0, HP, 0, 18), 0x9a7a58),
      part(new THREE.TorusGeometry(4.75, 0.05, 4, 28).rotateX(Math.PI / 2).translate(0, HP + 1.05, 0), 0xc8b080),
      part(new THREE.TorusGeometry(4.75, 0.04, 4, 28).rotateX(Math.PI / 2).translate(0, HP + 0.55, 0), 0xc8b080),
      ...Array.from({ length: 14 }, (_, k) => part(B(0.1, 1.1, 0.1, Math.cos(k * 0.4488) * 4.75, HP + 0.6, Math.sin(k * 0.4488) * 4.75), 0x6b4a2c)),
      ...[0, 1, 2, 3].map((k) => part(B(0.18, 0.18, 5.2, 0, HP - 2, 2.6).rotateX(-0.62).rotateY(k * 1.5708 + 0.4), 0x6b4a2c)),
    ]);
    pl.add(kapok, Tr.map((p, i) => this.mx(p.clone().setY(p.y - 0.3), i * 1.3)), [0x2a6a28, 0x34782c, 0x2f6e2a, 0x3a7a30, 0x2c6a2c], { far: 4500 });
    // Винтовая лестница вокруг первого ствола
    const st = [];
    const NS = 46;
    for (let k = 0; k < NS; k++) {
      const a = k * 0.44, y = 0.4 + (HP - 0.6) * k / NS;
      st.push(part(B(1.6, 0.1, 0.55, 2.0, y, 0).rotateY(a), 0x9a7a58));
      if (k % 2 === 0) st.push(part(B(0.07, 1.0, 0.07, 2.85, y + 0.5, 0).rotateY(a), 0x6b4a2c));
    }
    pl.add(M(st), [this.mx(Tr[0].clone().setY(Tr[0].y - 0.3))], null, { far: 1500 });
    // Домик на дереве — на последней площадке: стены, соломенная крыша, дверь и окно
    const house = M([
      part(B(4.2, 2.6, 3.4, 2.8, HP + 1.45, 0), 0xb89868),
      part(new THREE.ConeGeometry(3.5, 2.3, 4).rotateY(Math.PI / 4).translate(2.8, HP + 3.9, 0), 0xc4a058),
      part(B(0.06, 1.8, 0.9, 4.92, HP + 1.05, 0.6), 0x3a2618),
      part(B(1.2, 0.12, 4.0, 2.8, HP + 2.8, 0), 0x8a6a48),
    ]);
    const T4 = Tr[Tr.length - 1];
    const hRot = 0.4;
    pl.add(house, [this.mx(T4.clone().setY(T4.y - 0.3), hRot)], null, { far: 2500 });
    const win = new THREE.Vector3(4.93, HP + 1.6, -0.8).applyAxisAngle(UP, hRot).add(T4).setY(T4.y - 0.3 + HP + 1.6);
    this.globes.push({ p: win, s: 0.32 });
    // Подвесные мосты: доски на провисающих тросах, перила из двух канатов и растяжки
    const planks = [], ropes = [];
    for (let i = 0; i < Tr.length - 1; i++) {
      const a = Tr[i], b = Tr[i + 1];
      const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      const p0 = new THREE.Vector3(a.x + d.x * 4.7, a.y - 0.3 + HP + 0.12, a.z + d.z * 4.7);
      const p1 = new THREE.Vector3(b.x - d.x * 4.7, b.y - 0.3 + HP + 0.12, b.z - d.z * 4.7);
      this.bridge(p0, p1, planks, ropes);
    }
    pl.add(part(B(1.15, 0.06, 0.32, 0, 0, 0), 0x9a7a58), planks, null, { far: 1800 });
    pl.add(part(B(0.035, 0.035, 1, 0, 0, 0), 0xc8b080), ropes, null, { shadow: false, far: 1200 });
  }
  bridge(p0, p1, planks, ropes) {
    const L = p0.distanceTo(p1), sag = L * 0.05;
    const yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const pt = (t, dy = 0, off = 0) => new THREE.Vector3().lerpVectors(p0, p1, t).addScaledVector(side, off).setY(p0.y + (p1.y - p0.y) * t - Math.sin(Math.PI * t) * sag + dy);
    const n = Math.ceil(L / 0.45);
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = pt(Math.max(0, t - 0.01)), b = pt(Math.min(1, t + 0.01));
      const pitch = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
      planks.push(new THREE.Matrix4().compose(pt(t), _q.setFromEuler(_e.set(-pitch, yaw, 0)), _s.setScalar(1)));
    }
    // Канаты: верхний и нижний с каждой стороны, отрезками; вертикальные растяжки
    const seg = (a, b) => {
      const len = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
      ropes.push(new THREE.Matrix4().compose(mid, _q, _s.set(1, 1, len)));
    };
    const K = 12;
    for (const off of [-0.62, 0.62]) for (const dy of [1.05, 0.55]) for (let k = 0; k < K; k++) seg(pt(k / K, dy * (1 - 0.15 * Math.sin(Math.PI * k / K)), off), pt((k + 1) / K, dy * (1 - 0.15 * Math.sin(Math.PI * (k + 1) / K)), off));
    for (let k = 1; k < K; k++) for (const off of [-0.62, 0.62]) seg(pt(k / K, 0, off), pt(k / K, 1.05 * (1 - 0.15 * Math.sin(Math.PI * k / K)), off));
  }

  // ---------------------------------------------------------------- святилище
  buildShrine() {
    const pl = this.pl, P = this.isle.party, S = this.plan.shrine, T = this.plan.trail;
    const c = this.at(P, S.a, S.b);
    const last = T[T.length - 1];
    const rot = Math.atan2(last.x - c.x, last.z - c.z);      // фасад — к тропе
    this.shrineAt = { c, rot };
    const stone = 0x8c8a7a, mossy = 0x6f7a5c, dark = 0x5e5c50;
    const vine = (x, z, h) => part(B(0.08, h, 0.08, x, 0.6 - h / 2 + 0.5, z), 0x3f6a2c, 0, (y) => Math.max(0, 0.6 - y) * 0.2);
    const temple = M([
      part(B(17, 4, 17, 0, -1.4, 0), mossy),
      part(B(12, 1.3, 12, 0, 1.25, 0), stone),
      part(B(7.6, 1.3, 7.6, 0, 2.55, 0), stone),
      // Лестница по фасаду
      ...[0, 1, 2, 3, 4, 5].map((k) => part(B(3.2, 0.55, 0.9, 0, 0.35 + k * 0.52, 9.1 - k * 0.75), k < 2 ? mossy : stone)),
      // Алтарь и каменный диск с резьбой — знак солнца-над-морем (свой, не копия)
      part(B(2.6, 1.2, 1.5, 0, 3.8, -0.6), dark), part(B(3.0, 0.22, 1.9, 0, 4.5, -0.6), stone),
      part(C(1.15, 1.15, 0.3, 0, 0, 0, 20).rotateX(Math.PI / 2).translate(0, 5.9, -1.2), dark),
      part(new THREE.TorusGeometry(1.3, 0.12, 6, 24).translate(0, 5.9, -1.15), stone),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => part(B(0.12, 0.6, 0.12, 0, 1.75, 0).rotateZ(k * Math.PI / 4).translate(0, 5.9, -1.1), stone)),
      part(B(2.8, 0.12, 0.2, 0, 5.2, -1.05), dark),
      // Жаровни по углам верхнего яруса
      part(C(0.55, 0.3, 0.9, 3.2, 3.65, 3.2, 8), dark), part(C(0.55, 0.3, 0.9, -3.2, 3.65, 3.2, 8), dark),
      // Лианы с краёв ярусов
      ...[[-6, 6, 2.4], [5.8, 6, 3.0], [-6, -6, 2.2], [6, -4, 2.6], [-3.8, 3.8, 1.8], [3.8, -3.8, 2.0]].map(([x, z, h]) => vine(x, z, h)),
    ]);
    pl.add(temple, [this.mx(c.clone().setY(c.y - 0.2), rot, 1.4)], null, { far: 3500 });
    // Ворота на тропе: два столба и перекладина, правый столб надломлен
    const gate = M([
      part(B(1.3, 5.6, 1.3, -2.9, 2.8, 0), stone), part(B(1.3, 3.4, 1.3, 2.9, 1.7, 0), stone),
      part(B(1.6, 0.4, 1.6, -2.9, 5.8, 0), dark), part(B(4.6, 1.0, 1.4, -1.3, 6.3, 0).rotateZ(-0.12), stone),
      part(B(1.4, 1.0, 1.2, 3.6, 0.4, 1.2).rotateZ(0.5), mossy),
    ]);
    const gp = new THREE.Vector3(c.x + Math.sin(rot) * 21, 0, c.z + Math.cos(rot) * 21);
    gp.y = islandHeight(gp.x, gp.z) ?? c.y;
    pl.add(gate, [this.mx(gp, rot)], null, { far: 2500 });
    // Стелы кругом, две упали; на каждой — пояса резьбы и ромб
    const stele = M([
      part(B(1.2, 4.4, 0.6, 0, 2.2, 0), stone), part(B(1.5, 0.35, 0.8, 0, 4.5, 0), dark),
      ...[1.1, 2.0, 3.2].map((y) => part(B(1.26, 0.14, 0.66, 0, y, 0), dark)),
      part(B(0.5, 0.5, 0.1, 0, 0, 0).rotateZ(Math.PI / 4).translate(0, 2.6, 0.3), dark),
      part(B(1.24, 1.2, 0.64, 0, 0.6, 0), mossy),
    ]);
    const st = [];
    for (let k = 0; k < 10; k++) {
      const a = rot + Math.PI + (k - 4.5) * 0.52;
      if (Math.abs(((k - 4.5) * 0.52)) > 2.5) continue;
      const x = c.x + Math.sin(a) * 16, z = c.z + Math.cos(a) * 16, y = (islandHeight(x, z) ?? c.y) - 0.3;
      const fallen = k === 2 || k === 7;
      _q.setFromEuler(_e.set(fallen ? 1.5 : (k % 3 - 1) * 0.04, a + Math.PI, fallen ? 0.3 : (k % 2 - 0.5) * 0.06));
      st.push(new THREE.Matrix4().compose(_v.set(x, y + (fallen ? 0.35 : 0), z), _q, _s.setScalar(1)));
    }
    pl.add(stele, st, null, { far: 2000 });
    // Огонь в жаровнях
    for (const sx of [3.2, -3.2]) {
      const w = new THREE.Vector3(sx, 4.15, 3.2).multiplyScalar(1.4).applyAxisAngle(UP, rot).add(c);
      w.y = c.y - 0.2 + 4.15 * 1.4;
      pl.flames.push({ p: w, s: 0.55 });
    }
  }

  // ---------------------------------------------------------------- курорт
  buildResort() {
    const pl = this.pl, R = this.resort = this.plan.resort;
    const white = 0xf4efe6, slab = 0xe6ddcc, wood = 0x9a7048, glass = 0x2a3a48, straw = 0xc9a45c;
    // Отель в три этажа: цоколь, ленточные балконы со стеклянными перилами, деревянные ламели
    const parts = [part(B(50, 6, 17, 0, -2.4, 0), 0xd8cdb8)];
    for (let f = 0; f < 3; f++) {
      const y0 = 0.6 + f * 3.4;
      parts.push(part(B(46, 3.15, 12, 0, y0 + 1.58, 0), white));
      parts.push(part(B(44.5, 2.35, 0.06, 0, y0 + 1.35, 6.02), glass));
      parts.push(part(B(47, 0.24, 14.6, 0, y0 + 3.27, 1.3), slab));
      parts.push(part(B(46.6, 0.95, 0.06, 0, y0 + 3.4 + 0.55, 8.45), 0x9ac4d0));
      parts.push(part(B(46.6, 0.06, 0.1, 0, y0 + 3.4 + 1.0, 8.45), 0xc0c0c0));
      for (let k = 0; k <= 8; k++) parts.push(part(B(0.16, 3.0, 2.4, -23 + k * 5.75, y0 + 3.4 + 1.5, 7.2), white));
    }
    parts.push(part(B(46, 0.5, 12, 0, 11.05, 0), slab));
    for (const x of [-23.5, 23.5]) for (let k = 0; k < 8; k++) parts.push(part(B(0.12, 10, 0.25, x, 5.6, -5 + k * 1.4), wood));
    // Лобби: стеклянный первый этаж по центру и навес над входом сзади
    parts.push(part(B(10, 2.6, 0.08, 0, 1.9, -6.04), glass), part(B(12, 0.3, 5, 0, 3.6, -8.5), wood),
      part(C(0.15, 0.15, 3.2, -5.5, 2.0, -10.6, 6), wood), part(C(0.15, 0.15, 3.2, 5.5, 2.0, -10.6, 6), wood));
    // Терраса на крыше: зонты-палапы
    for (const x of [-15, 0, 15]) parts.push(part(C(0.1, 0.1, 2.6, x, 12.6, 1, 6), wood), part(new THREE.ConeGeometry(3.2, 1.4, 10).translate(x, 14.2, 1), straw));
    const hotel = M(parts);
    pl.add(hotel, [this.mxF(R, 0, 152, 0, -0.2)], null, { far: 6000 });
    // Окна номеров вечером
    const face = this.isle.faceSea(R);
    for (let f = 0; f < 3; f++) for (let k = 0; k < 8; k++) {
      const loc = new THREE.Vector3(-20.1 + k * 5.75, 0.6 + f * 3.4 + 1.4, 6.08).applyAxisAngle(UP, face);
      const c = this.at(R, 0, 152);
      this.globes.push({ p: loc.add(c).setY(c.y - 0.2 + 0.6 + f * 3.4 + 1.4), s: 0, win: face, lit: (k * 7 + f * 3) % 5 !== 0 });
    }
    // Виллы по бокам: белые стены, соломенная крыша, своя терраса
    const villa = M([
      part(B(8, 3, 8, 0, -0.9, 0), 0xd8cdb8),
      part(B(6.5, 3, 6, 0, 2.1, -0.5), white), part(B(5, 2.2, 0.06, 0, 1.7, 2.52), glass),
      part(new THREE.ConeGeometry(5.6, 3.0, 4).rotateY(Math.PI / 4).translate(0, 5.0, -0.3), straw),
      part(B(7.5, 0.2, 2.6, 0, 0.62, 3.6), wood),
    ]);
    pl.add(villa, [this.mxF(R, -40, 132, 0.2), this.mxF(R, -54, 112, 0.3), this.mxF(R, 40, 128, -0.2), this.mxF(R, 52, 104, -0.35)], null, { far: 4000 });
    // Бассейн: настил вокруг (рамка), стенки плиткой, вода
    const W = 24, D = 9, OW = 36, OD = 19, top = 0.45, h = 4.2;
    const ring = [
      part(B(OW, h, (OD - D) / 2, 0, top - h / 2, D / 2 + (OD - D) / 4), 0xc8b89a), part(B(OW, h, (OD - D) / 2, 0, top - h / 2, -D / 2 - (OD - D) / 4), 0xc8b89a),
      part(B((OW - W) / 2, h, D, W / 2 + (OW - W) / 4, top - h / 2, 0), 0xc8b89a), part(B((OW - W) / 2, h, D, -W / 2 - (OW - W) / 4, top - h / 2, 0), 0xc8b89a),
      part(B(W, 0.1, D, 0, -1.3, 0), 0x2f9ab8),
      part(B(W, 1.8, 0.06, 0, -0.45, D / 2 - 0.03), 0xd0eef2), part(B(W, 1.8, 0.06, 0, -0.45, -D / 2 + 0.03), 0xd0eef2),
      part(B(0.06, 1.8, D, W / 2 - 0.03, -0.45, 0), 0xd0eef2), part(B(0.06, 1.8, D, -W / 2 + 0.03, -0.45, 0), 0xd0eef2),
      part(B(W + 0.6, 0.08, 0.3, 0, top + 0.02, D / 2 + 0.15), 0xf2f2ee), part(B(W + 0.6, 0.08, 0.3, 0, top + 0.02, -D / 2 - 0.15), 0xf2f2ee),
    ];
    const poolC = this.at(R, 0, 108);
    const poolY = Math.max(poolC.y, WL + 1.5);
    const deckM = this.deckM = new THREE.Matrix4().compose(_v.set(poolC.x, poolY, poolC.z), _q.setFromAxisAngle(UP, face), _s.setScalar(1));
    pl.add(M(ring), [deckM], null, { far: 3000 });
    this.poolMat = new THREE.MeshStandardMaterial({ color: 0x3cc6d8, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.8, emissive: 0x0a7a8a, emissiveIntensity: 0 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), this.poolMat);
    water.applyMatrix4(deckM);
    water.position.y += top - 0.2;
    this.isle.near.add(water);
    // Шезлонги и зонты у бассейна, бар под соломенной крышей
    const lng = [], umb = [];
    for (let k = 0; k < 7; k++) { lng.push(this.deckMx(deckM, -12 + k * 4, top, 7.2, 0)); }
    for (let k = 0; k < 3; k++) umb.push(this.deckMx(deckM, -10 + k * 10, top, 7.6, k));
    for (const sx of [-15.5, 15.5]) for (let k = 0; k < 3; k++) lng.push(this.deckMx(deckM, sx, top, -3 + k * 3, Math.PI / 2 * Math.sign(sx)));
    pl.add(pl.G.lounger, lng, null, { far: 900 });
    // Загорающие на двух из трёх шезлонгов
    {
      const lie = new THREE.Matrix4().makeTranslation(0, 0.34, -0.15);
      const sb = lng.filter((_, i) => i % 3 !== 2).map((m) => m.clone().multiply(lie));
      pl.add(pl.G.sunbather, sb, SUN_SWIM, { far: 900 });
      pl.add(pl.G.sunbatherSkin, sb, SUN_SKIN, { far: 900 });
    }
    pl.add(pl.G.umbrella, umb, [0xf4ecdc, 0x2a9d8f, 0xf4ecdc], { far: 1200 });
    const bar = M([
      part(C(2.2, 2.2, 1.1, 0, 0.55, 0, 14), wood), part(C(2.45, 2.45, 0.1, 0, 1.15, 0, 14), 0x8a6238),
      ...[0, 1, 2, 3, 4, 5].map((k) => part(C(0.1, 0.1, 3.4, Math.cos(k * 1.047) * 2.6, 1.7, Math.sin(k * 1.047) * 2.6, 6), 0x9a7a48)),
      part(new THREE.ConeGeometry(4.2, 2.2, 12).translate(0, 4.4, 0), straw),
      ...[0, 1, 2, 3, 4, 5, 6].map((k) => part(C(0.2, 0.2, 0.75, Math.cos(k * 0.9) * 3.0, 0.38, Math.sin(k * 0.9) * 3.0, 8), 0x5a3a22)),
    ]);
    pl.add(bar, [this.deckMx(deckM, 0, top, -7.5, 0)], null, { far: 2000 });
    // Газон курорта: стриженая трава по рельефу (край неровный), пальмы и цветущие кусты
    this.isle.near.add(this.lawn(R, 0, 128, 66, 44));
    const palms = [], bushes = [];
    for (let k = 0; k < 14; k++) {
      const a = (k / 13 - 0.5) * 100, b = 96 + (k % 2) * 6 + Math.sin(k * 2.3) * 3;
      if (Math.abs(a) < 20) continue;
      palms.push(this.mxF(R, a, b, k * 1.7, -0.3, 0.9 + (k % 3) * 0.15));
    }
    for (const [a, b] of [[-19, 99], [19, 99], [-19, 117], [19, 117], [-8, 135], [8, 135]]) palms.push(this.mxF(R, a, b, a, -0.3, 1.05));
    for (let k = 0; k < 18; k++) bushes.push(this.mxF(R, -24 + (k % 9) * 6, k < 9 ? 140 : 166, k, 0, 0.8 + (k % 3) * 0.2));
    pl.add(pl.G.palm, palms, null, { far: 3000 });
    pl.add(this.isle.bushGeo, bushes, [0xff5a7a, 0xffd0e0, 0xe03a5a, 0xff8a4a], { far: 900 });
    // Дорожка из досок от бассейна к морю
    const walk = [];
    for (let b = 96; b > 18; b -= 0.6) walk.push(this.mxF(R, 0, b, 0, 0.12));
    pl.add(part(B(2.2, 0.06, 0.45, 0, 0.03, 0), 0x9a7a58), walk, null, { shadow: false, far: 700 });
    // Пляж курорта: ряды белых зонтов и шезлонгов, стойка с каяками и досками
    const bu = [], bl = [];
    for (let a = -44; a <= 44; a += 11) {
      if (Math.abs(a) < 5) continue;
      for (const b of [34, 54]) {
        bu.push(this.mxF(R, a, b, a * 0.1));
        bl.push(this.mxF(R, a - 1.5, b + 0.5, Math.PI), this.mxF(R, a + 1.5, b + 0.5, Math.PI));
      }
    }
    pl.add(pl.G.umbrella, bu, [0xf4ecdc, 0xe8dcc4], { far: 1500 });
    pl.add(pl.G.lounger, bl, null, { far: 900 });
    {
      const lie = new THREE.Matrix4().makeTranslation(0, 0.34, -0.15);
      const sb = bl.filter((_, i) => i % 3 !== 2).map((m) => m.clone().multiply(lie));
      pl.add(pl.G.sunbather, sb, SUN_SWIM, { far: 900 });
      pl.add(pl.G.sunbatherSkin, sb, SUN_SKIN, { far: 900 });
    }
    const rack = M([
      ...[-1.8, 1.8].map((x) => part(B(0.12, 1.8, 1.0, x, 0.9, 0), 0x6b4a2c)),
      ...[0.5, 1.0, 1.5].map((y) => part(B(3.8, 0.08, 0.9, 0, y, 0), 0x6b4a2c)),
      ...[0.62, 1.12, 1.62].map((y, k) => part(new THREE.CapsuleGeometry(0.3, 3.0, 3, 8).rotateZ(Math.PI / 2).scale(1, 0.5, 1).translate(0, y, 0), [0xf2b632, 0xe85a3a, 0x2a9dc8][k])),
    ]);
    pl.add(rack, [this.mxF(R, -30, 70, Math.PI / 2), this.mxF(R, 30, 70, -Math.PI / 2)], null, { far: 700 });
    // Вертолётная площадка за отелем, на ней — вертолёт
    const pad = M([
      part(C(9.5, 9.5, 2.4, 0, -0.95, 0, 28), 0x6a6a68),
      part(new THREE.TorusGeometry(8.2, 0.22, 4, 36).rotateX(Math.PI / 2).translate(0, 0.27, 0), 0xf2f2ee),
      part(B(0.9, 0.06, 6, -2, 0.28, 0), 0xf2f2ee), part(B(0.9, 0.06, 6, 2, 0.28, 0), 0xf2f2ee), part(B(3.1, 0.06, 0.9, 0, 0.28, 0), 0xf2f2ee),
    ]);
    const padC = this.at(R, 64, 150);
    const padM = new THREE.Matrix4().compose(_v.set(padC.x, padC.y + 0.3, padC.z), _q.setFromAxisAngle(UP, face + 0.6), _s.setScalar(1));
    pl.add(pad, [padM], null, { far: 3000 });
    for (let k = 0; k < 8; k++) {
      const p = new THREE.Vector3(Math.cos(k * 0.785) * 9.2, 0.45, Math.sin(k * 0.785) * 9.2).applyMatrix4(padM);
      this.globes.push({ p, s: 0.12, col: 0x8ad0ff });
    }
    const heli = M([
      part(new THREE.SphereGeometry(1.35, 14, 10).scale(1, 0.92, 1.55).translate(0, 1.75, 0), 0xffffff, 1),
      part(new THREE.SphereGeometry(1.2, 12, 8).scale(1.02, 0.72, 0.75).translate(0, 2.05, 1.05), 0x1a2a38),
      part(C(0.38, 0.16, 5.6, 0, 0, 0, 8).rotateX(-Math.PI / 2).translate(0, 2.0, -4.3), 0xffffff, 1),
      part(B(0.1, 1.5, 0.9, 0, 2.55, -7.0), 0xffffff, 1), part(B(2.2, 0.08, 0.6, 0, 2.1, -6.4), 0xffffff, 1),
      part(B(0.05, 1.7, 0.14, 0.2, 2.6, -7.1), 0x2a2a2a),
      part(C(0.14, 0.14, 0.7, 0, 3.25, 0, 6), 0x3a3a3a), part(C(0.35, 0.3, 0.25, 0, 3.6, 0, 10), 0x3a3a3a),
      part(B(0.36, 0.05, 11, 0, 3.72, 0).rotateY(0.4), 0x2a2a2a), part(B(0.36, 0.05, 11, 0, 3.73, 0).rotateY(0.4 + Math.PI / 2), 0x2a2a2a),
      ...[-1.1, 1.1].map((x) => part(new THREE.CapsuleGeometry(0.07, 3.8, 2, 6).rotateX(Math.PI / 2).translate(x, 0.12, 0.2), 0x3a3a3a)),
      ...[[-1.0, 1.1], [1.0, 1.1], [-1.0, -0.8], [1.0, -0.8]].map(([x, z]) => part(B(0.07, 0.9, 0.07, x, 0.55, z).rotateZ(x * 0.25), 0x3a3a3a)),
      part(B(0.06, 0.12, 2.8, 1.36, 1.8, -0.2), 0xc8352e), part(B(0.06, 0.12, 2.8, -1.36, 1.8, -0.2), 0xc8352e),
    ]);
    pl.add(heli, [padM.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.2, 0))], [0x1d3557], { far: 3000 });
  }
  // Газон-пятно эллипсом ra×rb вокруг точки (a, b) системы F: кольца по видимому рельефу,
  // край волнистый и к песку цвет переходит плавно
  lawn(F, a0, b0, ra, rb) {
    const pos = [], col = [], cA = new THREE.Color(0x5a9a34), cB = new THREE.Color(0x76aa44), cSand = new THREE.Color(0xc8b070);
    const NA = 72, NR = 14;
    const ring = [];
    for (let k = 0; k <= NR; k++) {
      const row = [];
      for (let i = 0; i < NA; i++) {
        const ang = i / NA * Math.PI * 2, f = (1 + 0.08 * Math.sin(ang * 5) + 0.05 * Math.sin(ang * 11 + 1)) * (k / NR);
        const a = a0 + Math.cos(ang) * ra * f, b = b0 + Math.sin(ang) * rb * f;
        const p = this.at(F, a, b);
        p.y = isleMeshHeight(p.x, p.z) + 0.06;
        const c = cA.clone().lerp(cB, 0.5 + 0.5 * Math.sin(a * 0.31 + b * 0.17) * Math.sin(b * 0.23));
        if (k === NR) c.lerp(cSand, 0.75); else if (k === NR - 1) c.lerp(cSand, 0.2);
        row.push([p, c]);
      }
      ring.push(row);
    }
    const put = ([p, c]) => { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); };
    for (let k = 0; k < NR; k++) for (let i = 0; i < NA; i++) {
      const j = (i + 1) % NA, a = ring[k][i], b = ring[k][j], c = ring[k + 1][i], d = ring[k + 1][j];
      put(a); put(c); put(d); put(a); put(d); put(b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
    geo.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.trailMat);
    mesh.receiveShadow = true;
    return mesh;
  }
  deckMx(deckM, x, y, z, rot) { return deckM.clone().multiply(new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromAxisAngle(UP, rot), _s.setScalar(1))); }

  // ---------------------------------------------------------------- пристань
  buildMarina() {
    const pl = this.pl, Mf = this.plan.marina, face = this.isle.faceSea(Mf);
    const deckY = WL + 1.6;
    const pt = (a, b) => this.at(Mf, a, b).setY(deckY);
    const deck = [], posts = this.posts = [];
    const plank = M([part(B(3.2, 0.2, 3.05, 0, 0, 0), 0x9a7a58)]);
    for (let b = 14; b > -112; b -= 3) {
      const g = this.at(Mf, 0, b);
      const p = pt(0, b);
      if (g.y > deckY - 0.3) p.y = g.y + 0.3;
      deck.push(this.mx(p, face));
      if (b % 6 === 2 || b === 14) for (const sx of [-1.5, 1.5]) posts.push(this.mx(pt(sx, b), face));
    }
    for (let a = -24; a <= 24; a += 3) {
      deck.push(this.mx(pt(a, -114.5), face + Math.PI / 2));
      if (a % 6 === 0) for (const sb of [-113, -116]) posts.push(this.mx(pt(a, sb), face));
    }
    pl.add(plank, deck, null, { far: 3000 });
    pl.add(part(C(0.16, 0.16, 7, 0, -3.3, 0, 6), 0x4a3420), posts, null, { shadow: false, far: 1500 });
    // Фонари вдоль причала
    const lamp = part(C(0.07, 0.09, 3.4, 0, 1.7, 0, 6), 0x2a2a2e), lamps = [];
    for (let b = 6; b > -112; b -= 18) for (const sx of [-1.55]) {
      const p = pt(sx, b);
      lamps.push(this.mx(p, face));
      this.globes.push({ p: p.clone().setY(p.y + 3.55), s: 0.24 });
    }
    pl.add(lamp, lamps, null, { shadow: false, far: 1500 });
    // Домик пристани с вывеской у начала причала
    const shed = M([
      part(B(6, 3, 4.5, 0, 1.5, 0), 0xf2ece0), part(B(6.6, 0.25, 5.2, 0, 3.15, 0), 0x2a6a8a),
      part(B(1.1, 2.1, 0.06, 1.2, 1.05, 2.27), 0x3a2618), part(B(2.0, 1.0, 0.06, -1.4, 1.7, 2.27), 0x2a3a48),
      part(B(3.4, 0.6, 0.1, 0, 3.7, 2.2), 0x2a6a8a),
    ]);
    pl.add(shed, [this.mxF(Mf, 7, 20, 0)], null, { far: 2500 });
    // Лодки у причала: парусные яхты, моторная яхта и гидросамолёт у Т-образного конца
    const sail = M([
      part(new THREE.CapsuleGeometry(1.6, 8, 4, 12).rotateX(Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.25, 0), 0xffffff, 1),
      part(B(2.6, 0.1, 8, 0, 0.92, 0), 0xb08a5a),
      part(B(2.0, 0.8, 3.6, 0, 1.35, -0.6), 0xf4f4f0), part(B(2.02, 0.22, 3.0, 0, 1.45, -0.6), 0x22303a),
      part(C(0.09, 0.13, 15, 0, 8.4, 1.2, 6), 0xd8d8d8), part(B(0.1, 0.1, 5, 0, 2.5, -1.3), 0xb8b8b8),
      part(new THREE.CapsuleGeometry(0.24, 4.2, 3, 8).rotateX(Math.PI / 2).translate(0, 2.7, -1.3), 0x1f3a6a),
      part(B(0.02, 0.02, 9.5, 0, 8, 4.4).rotateX(0.5), 0x9a9a9a),
    ]);
    const motor = M([
      part(new THREE.CapsuleGeometry(2.2, 13, 4, 12).rotateX(Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.35, 0), 0xffffff, 1),
      part(B(4.42, 0.32, 12, 0, 1.15, -0.4), 0x22303a),
      part(B(3.8, 1.8, 8, 0, 2.2, -1.5), 0xf6f6f2), part(B(3.82, 0.7, 7, 0, 2.35, -1.2), 0x1a2630),
      part(B(3.2, 1.2, 5, 0, 3.7, -2.6), 0xf6f6f2), part(B(3.0, 0.5, 0.06, 0, 4.0, -0.1).rotateX(-0.4), 0x1a2630),
      part(B(2.6, 0.9, 0.3, 0, 4.9, -3.6), 0xe0e0e0), part(B(3.6, 0.08, 4, 0, 1.24, 5.5), 0xb08a5a),
    ]);
    const plane = M([
      part(new THREE.CapsuleGeometry(0.72, 6.3, 4, 10).rotateX(Math.PI / 2).translate(0, 2.4, 0), 0xffffff, 1),
      part(new THREE.SphereGeometry(0.66, 10, 6).scale(1, 0.7, 1.2).translate(0, 2.95, 1.6), 0x1a2a38),
      part(B(13, 0.14, 1.7, 0, 3.3, 0.7), 0xffffff, 1), part(B(13.05, 0.15, 0.5, 0, 3.31, 0.05), 0xc83a2e),
      part(B(0.1, 1.8, 1.4, 0, 3.4, -3.7), 0xc83a2e), part(B(4, 0.1, 1.0, 0, 2.6, -3.9), 0xffffff, 1),
      part(new THREE.ConeGeometry(0.25, 0.5, 8).rotateX(Math.PI / 2).translate(0, 2.4, 4.25), 0x2a2a2a), part(B(2.1, 0.15, 0.05, 0, 2.4, 4.15), 0x2a2a2a),
      ...[-1.6, 1.6].map((x) => part(new THREE.CapsuleGeometry(0.36, 4.6, 3, 8).rotateX(Math.PI / 2).translate(x, 0.2, 0.3), 0xc83a2e)),
      ...[[-1.6, 1.4], [1.6, 1.4], [-1.6, -0.8], [1.6, -0.8]].map(([x, z]) => part(B(0.08, 2.2, 0.08, x * 0.8, 1.45, z).rotateZ(-x * 0.14), 0x8a8a8a)),
      ...[-3, 3].map((x) => part(B(0.07, 1.1, 0.07, x, 2.8, 0.8).rotateZ(-x * 0.12), 0x8a8a8a)),
    ]);
    const boats = [
      { g: sail, a: 7.2, b: -34, r: 0, c: 0xf6f6f2 }, { g: sail, a: -7.2, b: -50, r: Math.PI, c: 0x1d3557 },
      { g: sail, a: 7.2, b: -70, r: Math.PI, c: 0xf6f6f2 }, { g: motor, a: -8.5, b: -90, r: 0, c: 0xf6f6f2 },
      { g: plane, a: 16, b: -124, r: Math.PI / 2, c: 0xf6f6f2 }, { g: sail, a: -14, b: -124, r: -Math.PI / 2, c: 0x8a1c1c },
    ];
    for (const geo of [sail, motor, plane]) {
      const list = boats.filter((b) => b.g === geo);
      const m = this.dyn(geo, list.length, list.map((b) => b.c));
      list.forEach((b, i) => {
        const p = this.at(Mf, b.a, b.b);
        const sink = geo === motor ? 0.8 : geo === sail ? 0.55 : 0.05;
        this.movers.push({ m, i, p: p.setY(WL - sink), rot: face + b.r, ph: Math.random() * 6, amp: geo === motor ? 0.5 : 1 });
      });
    }
    // Яхты на якоре дальше в лагуне
    const anch = this.dyn(sail, 4, [0xf6f6f2, 0x1d3557, 0xf6f6f2, 0x2a6a5a]);
    for (let i = 0; i < 4; i++) {
      const p = this.at(Mf, -60 + i * 38, -190 - (i % 2) * 40);
      this.movers.push({ m: anch, i, p: p.setY(WL - 0.55), rot: face + 1.2 + i * 0.15, ph: i * 1.7, amp: 1.3 });
    }
  }

  // ---------------------------------------------------------------- лагуна
  buildLagoon() {
    const P = this.isle.party, R = this.plan.resort, face = this.isle.faceSea(P);
    // Катамаран под парусом ходит по большому кругу
    const tri = (pts) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.computeVertexNormals();
      return g;
    };
    const cat = M([
      ...[-2.2, 2.2].map((x) => part(new THREE.CapsuleGeometry(0.55, 8, 4, 10).rotateX(Math.PI / 2).scale(1, 0.7, 1).translate(x, 0.2, 0), 0xffffff, 1)),
      part(B(5, 0.25, 4.5, 0, 0.9, -1.2), 0xe8e8e4), part(B(4, 0.05, 3.2, 0, 0.85, 2.6), 0x2a2a2a),
      part(B(2.4, 0.7, 2.6, 0, 1.35, -1.6), 0xf4f4f0),
      part(C(0.08, 0.11, 12.5, 0, 7.2, 0.6, 6), 0xd8d8d8),
      part(tri([0, 1.5, 0.5, 0, 12.8, 0.5, 0, 1.5, -4.2]), 0xf8f6f0),
      part(tri([0, 1.3, 0.75, 0, 11.4, 0.75, 0, 1.3, 4.6]), 0xf0ece4),
    ]);
    this.cat = { m: this.dyn(cat, 1, [0xf6f6f2]), c: this.at(P, 70, -470), ra: 260, rb: 105, sp: 0.016, ph: 0 };
    // Гидроциклы кружат у пляжа курорта; у каждого водитель и полоса пены за кормой
    const ski = M([
      part(new THREE.CapsuleGeometry(0.48, 2.2, 3, 8).rotateX(Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.25, 0), 0xffffff, 1),
      part(B(0.55, 0.28, 1.1, 0, 0.68, -0.3), 0x1a1a1e), part(B(0.8, 0.06, 0.06, 0, 1.05, 0.55), 0x1a1a1e),
      part(B(0.36, 0.5, 0.26, 0, 1.15, -0.3), 0x1a1a1e), part(new THREE.SphereGeometry(0.13, 8, 6).translate(0, 1.58, -0.25), 0xc68a62),
      part(B(0.1, 0.1, 0.62, 0.17, 1.2, 0.08).rotateX(0.35), 0x1a1a1e), part(B(0.1, 0.1, 0.62, -0.17, 1.2, 0.08).rotateX(0.35), 0x1a1a1e),
      part(B(1.3, 0.04, 4.5, 0, 0.04, -3.6), 0xf4f8f8), part(B(2.0, 0.035, 2.5, 0, 0.03, -6.5), 0xe8f0f2),
    ]);
    const skiC = this.at(R, 0, -150);
    this.skis = { m: this.dyn(ski, 2, [0xf2b632, 0x2a9dc8]), list: [{ c: skiC, r: 38, w: 0.3, ph: 0 }, { c: this.at(R, -80, -210), r: 30, w: -0.38, ph: 2 }] };
    // Каяки и доски для гребли: у берега курорта качаются на воде, часть лежит на песке
    const kayak = M([
      part(new THREE.CapsuleGeometry(0.32, 3.4, 3, 8).rotateX(Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.12, 0), 0xffffff, 1),
      part(new THREE.SphereGeometry(0.3, 8, 4).scale(0.8, 0.25, 1.4).translate(0, 0.3, 0), 0x1a1a1e),
      part(B(0.04, 0.04, 2.3, 0.3, 0.32, 0).rotateY(0.25), 0x2a2a2a),
    ]);
    const sup = part(new THREE.CapsuleGeometry(0.4, 2.6, 3, 8).rotateX(Math.PI / 2).scale(1, 0.18, 1).translate(0, 0.05, 0), 0xffffff, 1);
    const kc = [0xf2b632, 0xe85a3a, 0x2a9dc8, 0x06d6a0, 0xff6b9a];
    const km = this.kayaks = this.dyn(kayak, 9, kc), sm = this.dyn(sup, 6, kc.slice().reverse());
    for (let i = 0; i < 9; i++) {
      const onSand = i < 3;
      const p = onSand ? this.at(R, -38 + i * 2.2, 12) : this.at(R, -50 + i * 14 + (i % 2) * 5, -20 - (i % 3) * 18);
      this.movers.push({ m: km, i, p: p.setY(onSand ? p.y + 0.05 : WL - 0.05), rot: face + (onSand ? Math.PI / 2 : i * 0.8), ph: i, amp: onSand ? 0 : 0.6 });
    }
    for (let i = 0; i < 6; i++) {
      const p = this.at(P, 150 + i * 16, -70 - (i % 2) * 22);
      this.movers.push({ m: sm, i, p: p.setY(WL - 0.02), rot: face + i * 0.6, ph: i * 2, amp: 0.5 });
    }
    // Буйки: граница зоны купания у пляжа тусовки
    const buoy = M([part(new THREE.SphereGeometry(0.38, 10, 8), 0xffffff, 1), part(C(0.03, 0.03, 0.6, 0, 0.5, 0, 4), 0x2a2a2a)]);
    const N = 36, bm = this.dyn(buoy, N, [0xe8302a, 0xf4f4f0, 0xf2c020]);
    for (let i = 0; i < N; i++) {
      const p = this.at(P, -175 + i * 10, -128 - Math.cos((i / (N - 1) - 0.5) * Math.PI) * 12);
      this.movers.push({ m: bm, i, p: p.setY(WL + 0.05), rot: 0, ph: i * 0.7, amp: 0.7 });
    }
  }

  // ---------------------------------------------------------------- смотровая у кратера
  buildLookout() {
    const pl = this.pl, c = pl.peak, P = this.isle.party;
    const dir = new THREE.Vector2(P.x - c.x, P.z - c.z).normalize();
    let r = 46, p = null;
    for (; r < 90; r += 2) { const x = c.x + dir.x * r, z = c.z + dir.y * r, y = islandHeight(x, z); if (y !== null && y < c.y + 2) { p = new THREE.Vector3(x, y, z); break; } }
    if (!p) return;
    const rot = Math.atan2(dir.x, dir.y);
    const look = M([
      part(B(8, 0.3, 5, 0, 0.8, 2), 0x8a6a48),
      ...[[-3.8, -0.4], [3.8, -0.4], [-3.8, 4.4], [3.8, 4.4]].map(([x, z]) => part(B(0.25, 5, 0.25, x, -1.7, z), 0x5a4028)),
      part(B(8, 0.08, 0.08, 0, 1.95, 4.45), 0x5a4028), part(B(0.08, 0.08, 5, -3.95, 1.95, 2), 0x5a4028), part(B(0.08, 0.08, 5, 3.95, 1.95, 2), 0x5a4028),
      ...Array.from({ length: 9 }, (_, k) => part(B(0.08, 1.1, 0.08, -3.9 + k * 0.975, 1.45, 4.45), 0x5a4028)),
      part(B(2.4, 0.1, 0.5, -1.6, 1.4, 0.6), 0x9a7a58), part(B(2.4, 0.5, 0.08, -1.6, 1.7, 0.35), 0x9a7a58),
      part(C(0.08, 0.1, 1.1, 2.2, 1.5, 3.6, 6), 0x3a3a3a), part(C(0.12, 0.09, 0.9, 0, 0, 0, 8).rotateX(Math.PI / 2 - 0.15).translate(2.2, 2.15, 3.7), 0x2a6a8a),
      part(C(0.05, 0.05, 6, 3.6, 3.7, 0.2, 5), 0xd8d8d8),
      part(new THREE.PlaneGeometry(1.6, 1.0, 4, 1).translate(0.8, 0, 0).translate(3.6, 6.1, 0.2), 0xffffff, 1, () => 0.6),
    ]);
    pl.add(look, [this.mx(p, rot)], [0x2a9d8f], { far: 5000, parent: this.isle.group });
    this.lookAt = { p, rot };
  }

  // ---------------------------------------------------------------- рынок в деревне
  buildMarket() {
    const pl = this.pl, V = pl.village;
    const fruit = (x, z, col) => part(new THREE.SphereGeometry(0.13, 6, 4).translate(x, 1.02, z), col);
    const fruits = [];
    const fc = [0xf2c020, 0xe8762a, 0xd8302a, 0x6aa83a, 0x8a3a6a];
    for (let k = 0; k < 18; k++) fruits.push(fruit(-1.2 + (k % 6) * 0.45, -0.35 + Math.floor(k / 6) * 0.33, fc[(k * 3) % fc.length]));
    const stall = M([
      ...[[-1.6, -0.9], [1.6, -0.9], [-1.6, 0.9], [1.6, 0.9]].map(([x, z]) => part(C(0.07, 0.07, 2.6, x, 1.3, z, 5), 0x6b4a2c)),
      part(B(3.3, 0.1, 1.5, 0, 0.88, 0), 0x8a6a48), part(B(3.1, 0.8, 0.06, 0, 0.45, 0.7), 0x7a5a38),
      part(B(3.8, 0.05, 2.6, 0, 2.65, 0).rotateX(0.18), 0xffffff, 1),
      ...fruits,
      part(C(0.32, 0.26, 0.4, 0.9, 0.2, 1.3, 8), 0xb89868), part(C(0.32, 0.26, 0.4, -0.7, 0.2, 1.4, 8), 0xb89868),
    ]);
    const list = [];
    const spots = [[60, 48], [69, 56], [78, 48], [69, 40], [87, 56]];
    for (const [a, b] of spots) list.push(this.mx(this.at(V, a, b), this.isle.faceSea(V) + Math.atan2(a - 69, b - 48) + Math.PI));
    pl.add(stall, list, [0xe8763a, 0x2a9d8f, 0xf2c060, 0xc83a5a, 0x6a8ac8], { far: 1200 });
    this.stalls = list;
  }

  // ---------------------------------------------------------------- фонари и окна
  buildGlobes() {
    this.globeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const G = this.globes.filter((g) => g.s > 0), W = this.globes.filter((g) => g.win !== undefined);
    const gm = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), this.globeMat, G.length);
    G.forEach((g, i) => { gm.setMatrixAt(i, _m.compose(g.p, _q.identity(), _s.setScalar(g.s))); gm.setColorAt(i, new THREE.Color(g.col ?? 0xffd9a0)); });
    this.isle.near.add(gm);
    // Окна отеля: часть номеров светится вечером (общий материал окон острова)
    const lit = W.filter((w) => w.lit);
    const wm = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.4, 2.2), this.pl.winMat, lit.length);
    lit.forEach((w, i) => wm.setMatrixAt(i, _m.compose(w.p, _q.setFromAxisAngle(UP, w.win), _s.setScalar(1))));
    this.isle.near.add(wm);
  }

  // ---------------------------------------------------------------- люди острова
  // Отдыхающие из частей городских людей: гуляют по настилу и пляжу, стоят по грудь в бассейне,
  // сидят у бара, ловят рыбу с причала, плавают с маской, гребут в каяках, фотографируют храм
  // и вид со смотровой, торгуют на рынке. Позы считаются каждый кадр, пока остров рядом.
  buildFolk() {
    const R = this.resort, Mf = this.plan.marina, faceR = this.isle.faceSea(R), faceM = this.isle.faceSea(Mf);
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const F = this.folk = [];
    const SKINS = [0xf1c7a5, 0xe0ac85, 0xc68a62, 0x9a6640, 0x6b4429, 0xd29b74];
    const SWIMS = [0xe63946, 0x2a9d8f, 0xf4a261, 0x1d3557, 0xffd166, 0x8338ec, 0xff6b9a, 0x06d6a0];
    const TEES = [0xf4f1ea, 0x8ac6e0, 0xf2b632, 0xe85a3a, 0x2a9d8f, 0xc3aed6, 0xa8e6cf];
    const HAIRS = [0x1b1410, 0x3b2618, 0x6b4a2a, 0xa07a48, 0x2a2a2a, 0xd8b878];
    // Человек: swim — в купальнике (мужчины — с голым торсом и в плавках), иначе футболка и шорты
    const add = (pose, pos, rot, o = {}) => {
      const skin = pick(SKINS), long = rnd() < 0.45, swim = o.swim ?? false;
      const f = {
        pose, pos: pos.clone(), rot, h: o.h ?? 0.9 + rnd() * 0.16, w: 0.9 + rnd() * 0.2, ph: rnd() * 6.28,
        hair: rnd() < 0.08 ? 'N' : long ? 'L' : 'S', cap: !swim && !long && rnd() < 0.35, ...o,
      };
      const trunks = pick(SWIMS);
      f.cols = {
        top: swim ? (long ? pick(SWIMS) : skin) : pick(TEES), legs: swim ? trunks : pick([0x2a4a6a, 0xc8b89a, 0x6a7a5a, 0x3a3a3c, 0xe8e0d0]),
        skin, hair: pick(HAIRS), cap: pick(TEES),
      };
      f.arms = swim ? skin : f.cols.top;
      F.push(f);
      return f;
    };
    // Гуляют по настилу от бассейна к морю и вдоль пляжа курорта (туда-обратно)
    for (let k = 0; k < 4; k++) add('walk', this.at(R, 0.4 * (k % 2 ? 1 : -1), 90), faceR, { path: [[k % 2 ? 0.5 : -0.5, 92], [k % 2 ? 0.5 : -0.5, 22]], u: k / 4, sp: 1.1 + rnd() * 0.3, F: R, board: true });
    for (let k = 0; k < 6; k++) add('walk', this.at(R, 0, 26), faceR, { path: [[-70, 24 + k % 3], [70, 24 + k % 3]], u: rnd(), sp: 0.9 + rnd() * 0.4, F: R, swim: k % 2 === 0 });
    // Бассейн: по грудь в воде, болтают; у бара — на табуретах лицом к стойке
    const deck = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.deckM);
    for (const [x, z] of [[-8, 1], [-7.2, 2.1], [4, -2], [5.1, -1.2], [9, 2.5]]) {
      const f = add('wade', deck(x, 0.25, z), 0, { swim: true });
      f.pos.y -= 1.25 * f.h;
      f.rot = rnd() * 6.28;
    }
    for (const k of [0, 2, 3, 5]) {
      const a = k * 0.9, x = Math.cos(a) * 3.0, z = -7.5 + Math.sin(a) * 3.0;
      const p = deck(x, 0.45 + 0.85, z);
      add('sit', p, faceR + Math.atan2(-x, -(z + 7.5)) + 0, { swim: rnd() < 0.5, seat: true });
    }
    // Рыбаки на Т-образном конце причала: лицом к морю, с удочками
    for (const a of [-18, -6, 11, 20]) {
      if (a === 11) continue;
      const p = this.at(Mf, a, -115.9).setY(WL + 1.7);
      add('fish', p, faceM, { h: 0.95 + rnd() * 0.1 });
    }
    // С маской и трубкой — лицом вниз у кромки рифа перед курортом
    for (let k = 0; k < 6; k++) {
      const p = this.at(R, -60 + k * 22 + rnd() * 6, -48 - (k % 3) * 14).setY(WL - 0.17);
      add('snorkel', p, rnd() * 6.28, { swim: true });
    }
    // Гребцы в каяках на воде (каяки качаются — гребец вместе с ними)
    for (const b of this.movers) {
      if (b.m !== this.kayaks || !b.amp) continue;
      add('paddle', b.p, b.rot, { boat: b, swim: rnd() < 0.6 });
    }
    // Туристы у храма (фотографируют) и на смотровой (смотрят на лагуну)
    if (this.shrineAt) {
      const { c, rot } = this.shrineAt;
      for (const [lx, lz] of [[-2.2, 16], [1.6, 17.5], [0.3, 15]]) {
        const p = new THREE.Vector3(lx, 0, lz).applyAxisAngle(UP, rot).add(c);
        p.y = isleMeshHeight(p.x, p.z);
        add('photo', p, rot + Math.PI + (rnd() - 0.5) * 0.4);
      }
    }
    if (this.lookAt) {
      const { p, rot } = this.lookAt;
      for (const [lx, lz] of [[-1.2, 3.6], [0.6, 3.9]]) add('stand', new THREE.Vector3(lx, 0.95, lz).applyAxisAngle(UP, rot).add(p), rot, { lean: true });
    }
    // Продавцы за прилавками рынка
    for (const m of this.stalls || []) {
      const p = new THREE.Vector3(0, 0, -1.3).applyMatrix4(m), rot = new THREE.Euler().setFromRotationMatrix(m, 'YXZ').y;
      add('vendor', p, rot);
    }

    // Сетки: части городских людей + удочка и трубка
    const G = makePersonGeometry(), mat = createPeopleMaterial(), N = F.length;
    const prop = (geo, color) => {
      const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(color);
      g.deleteAttribute('uv');
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n), 1));
      return g;
    };
    // Удочка в правой кисти — вперёд и вверх над водой; трубка над головой; весло поперёк каяка
    const rodGeo = mergeGeometries([
      // (рука поднята на 0.9 рад: удочка в кисти ещё на 1.75 — итого ~50° от вертикали; леска висит отвесно)
      prop(new THREE.CylinderGeometry(0.008, 0.018, 3.4, 5).translate(0, 1.7, 0).rotateX(1.75).translate(0, -0.64, 0.06), 0x2a2a2a),
      prop(new THREE.CylinderGeometry(0.0025, 0.0025, 3.4, 3).translate(0, -1.7, 0).rotateX(0.9).translate(0, -0.64 + Math.cos(1.75) * 3.4, 0.06 + Math.sin(1.75) * 3.4), 0xd8d8d8),
    ]);
    const snorkel = mergeGeometries([
      prop(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 6).rotateX(Math.PI / 2).translate(0.08, 0.17, -0.14), 0xff7a1a),
      prop(new THREE.BoxGeometry(0.15, 0.06, 0.04).translate(0, 0.19, 0.1), 0x1a1a1a),
    ]);
    const paddle = mergeGeometries([
      prop(new THREE.CylinderGeometry(0.018, 0.018, 2.3, 5).rotateZ(Math.PI / 2).translate(0, 1.15, 0.45), 0x2a2a2a),
      prop(new THREE.BoxGeometry(0.4, 0.04, 0.16).translate(-1.3, 1.15, 0.45), 0xf2b632),
      prop(new THREE.BoxGeometry(0.4, 0.04, 0.16).translate(1.3, 1.15, 0.45), 0xf2b632),
    ]);
    const mk = (geo, n, cols) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (cols) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); cols.forEach((c, i) => m.setColorAt(i, _c.set(c))); }
      m.castShadow = true;
      m.frustumCulled = false;
      this.isle.near.add(m);
      return m;
    };
    const per = (k) => F.map((f) => f.cols[k]);
    const two = (k) => F.flatMap((f) => [f[k] ?? f.cols[k], f[k] ?? f.cols[k]]);
    this.fm = {
      torso: mk(G.torso, N, per('top')), head: mk(G.head, N, per('skin')),
      hairS: mk(G.hairShort, N, per('hair')), hairL: mk(G.hairLong, N, per('hair')), cap: mk(G.cap, N, per('cap')),
      arms: mk(G.arm, N * 2, two('arms')), legs: mk(G.leg, N * 2, F.flatMap((f) => [f.cols.legs, f.cols.legs])),
      calf: mk(G.calf, N * 2, F.flatMap((f) => [f.cols.skin, f.cols.skin])),
      legSit: mk(G.legSit, N * 2, F.flatMap((f) => [f.cols.legs, f.cols.legs])),
      calfSit: mk(G.calfSit, N * 2, F.flatMap((f) => [f.cols.skin, f.cols.skin])),
      foot: mk(G.bareFoot, N * 2, F.flatMap((f) => [f.cols.skin, f.cols.skin])),
      footSit: mk(G.bareFootSit, N * 2, F.flatMap((f) => [f.cols.skin, f.cols.skin])),
      phone: mk(G.phone, N, null), rod: mk(rodGeo, N, null), snorkel: mk(snorkel, N, null), paddle: mk(paddle, N, null),
    };
    this.fm.phone.castShadow = this.fm.snorkel.castShadow = false;
    this.updateFolk(0, 0);
  }

  updateFolk(t, dt) {
    const FM = this.fm, Z = _zero;
    const HIP = 0.92, SH = 1.42, NECK = 1.47;
    this.folk.forEach((f, i) => {
      let swing = 0, armL = 0, armR = 0, armZL = 0, armZR = 0, look = 0, yaw = f.rot, pitch = 0, roll = 0;
      const p = _fp.copy(f.pos);
      const ph = t + f.ph;
      if (f.pose === 'walk') {
        // Вдоль отрезка туда и обратно; на концах разворот
        const [a0, a1] = f.path, L = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
        f.u = (f.u + dt * f.sp / L) % 2;
        const u = f.u < 1 ? f.u : 2 - f.u, dir = f.u < 1 ? 1 : -1;
        const q = this.at(f.F, a0[0] + (a1[0] - a0[0]) * u, a0[1] + (a1[1] - a0[1]) * u);
        const q2 = this.at(f.F, a0[0] + (a1[0] - a0[0]) * Math.min(1, u + 0.01), a0[1] + (a1[1] - a0[1]) * Math.min(1, u + 0.01));
        p.copy(q);
        if (f.board) p.y += 0.15;     // по доскам настила
        yaw = Math.atan2(q2.x - q.x, q2.z - q.z) + (dir < 0 ? Math.PI : 0);
        swing = Math.sin(ph * f.sp * 4.5) * 0.5;
        armL = -swing * 0.7; armR = swing * 0.7;
      } else if (f.pose === 'wade') {
        p.y += Math.sin(ph * 1.2) * 0.04;
        if (Math.sin(ph * 0.7) > 0.3) armR = -0.7 - Math.max(0, Math.sin(ph * 4)) * 0.3;
        yaw = f.rot + Math.sin(ph * 0.2) * 0.4;
      } else if (f.pose === 'sit') {
        armL = armR = -1.1;
        if (Math.sin(ph * 0.5) > 0.5) armR = -1.6;          // пьёт из бокала
        p.y -= HIP * f.h;
      } else if (f.pose === 'fish') {
        armR = -0.9 + Math.sin(ph * 0.6) * 0.05; armL = -0.8;
        yaw = f.rot + Math.sin(ph * 0.15) * 0.15;
      } else if (f.pose === 'snorkel') {
        // Лицом вниз у поверхности, медленно плывёт по кругу и бьёт ногами
        yaw = f.rot + ph * 0.05;
        p.x += Math.sin(yaw) * Math.sin(ph * 0.05) * 4; p.z += Math.cos(yaw) * Math.sin(ph * 0.05) * 4;
        p.y += Math.sin(ph * 1.3) * 0.03;
        pitch = Math.PI / 2;
        swing = Math.sin(ph * 5) * 0.25;
        armL = armR = -0.2;
      } else if (f.pose === 'paddle') {
        const b = f.boat;
        p.copy(b.p); p.y += Math.sin(t * 1.3 + b.ph) * 0.1 * b.amp - 0.55 * f.h;
        yaw = b.rot;
        roll = Math.sin(ph * 2.2) * 0.12;                   // гребок то слева, то справа
        armL = armR = -1.1;
      } else if (f.pose === 'photo') {
        armR = -1.5; armL = -1.4; look = 0.15;
      } else if (f.pose === 'stand') {
        if (f.lean) { armL = armR = -0.9; look = -0.1; }
        yaw = f.rot + Math.sin(ph * 0.25) * 0.3;
      } else if (f.pose === 'vendor') {
        armL = -0.9 + Math.sin(ph * 1.9) * 0.15; armR = -0.9 + Math.sin(ph * 1.6 + 1) * 0.2;
      }
      _fq.setFromEuler(_fe.set(pitch, yaw, roll, 'YXZ'));
      _fm.compose(p, _fq, _fs.set(f.h * f.w, f.h, f.h * f.w));
      FM.torso.setMatrixAt(i, _fm);
      _fm2.compose(_fv.set(0, NECK, 0), _fq2.setFromAxisAngle(_AX, -look), _fs.set(1 / f.w, 1, 1 / f.w)).premultiply(_fm);
      FM.head.setMatrixAt(i, _fm2);
      FM.hairS.setMatrixAt(i, f.hair === 'S' && !f.cap ? _fm2 : Z);
      FM.hairL.setMatrixAt(i, f.hair === 'L' ? _fm2 : Z);
      FM.cap.setMatrixAt(i, f.cap ? _fm2 : Z);
      FM.snorkel.setMatrixAt(i, f.pose === 'snorkel' ? _fm2 : Z);
      FM.paddle.setMatrixAt(i, f.pose === 'paddle' ? _fm : Z);
      const sit = f.pose === 'sit' || f.pose === 'paddle';
      _fs.set(1 / f.w, 1, 1 / f.w);
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 1 : -1;
        _fm2.compose(_fv.set(side * 0.1, HIP, 0), _fq2.setFromAxisAngle(_AX, sit ? 0 : swing * side), _fs).premultiply(_fm);
        const legsOn = f.pose !== 'paddle';
        FM.legs.setMatrixAt(i * 2 + k, !sit ? _fm2 : Z);
        FM.calf.setMatrixAt(i * 2 + k, !sit && f.swim ? _fm2 : Z);
        FM.legSit.setMatrixAt(i * 2 + k, sit && legsOn ? _fm2 : Z);
        FM.calfSit.setMatrixAt(i * 2 + k, sit && legsOn && f.swim ? _fm2 : Z);
        FM.foot.setMatrixAt(i * 2 + k, !sit && f.swim ? _fm2 : Z);
        FM.footSit.setMatrixAt(i * 2 + k, sit && legsOn && f.swim ? _fm2 : Z);
        _fe.set(side > 0 ? armL : armR, 0, (side > 0 ? armZL : armZR) + side * 0.06);
        _fm2.compose(_fv.set(side * 0.215, SH, 0), _fq2.setFromEuler(_fe), _fs).premultiply(_fm);
        FM.arms.setMatrixAt(i * 2 + k, _fm2);
        if (side < 0) {
          FM.rod.setMatrixAt(i, f.pose === 'fish' ? _fm2 : Z);
          FM.phone.setMatrixAt(i, f.pose === 'photo' ? _fm2 : Z);
        }
      }
    });
    for (const k in FM) FM[k].instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- живность у курорта и пристани
  // Крабы бегают боком по пляжу курорта и прячутся в норки, если подойти;
  // чайки и пеликаны сидят на сваях пристани и взлетают от героя, потом возвращаются;
  // скаты медленно «летают» над песчаным дном лагуны перед курортом.
  buildFauna() {
    const R = this.resort, Mf = this.plan.marina, faceM = this.isle.faceSea(Mf);
    const rnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    // Краб: плоский панцирь, глаза на стебельках, клешни и по три ноги с каждой стороны
    const legs = [];
    for (const sx of [-1, 1]) for (const z of [-0.06, 0, 0.06]) {
      legs.push(part(new THREE.BoxGeometry(0.1, 0.016, 0.016).rotateZ(sx * 0.35).translate(sx * 0.15, 0.09, z), 0xffffff, 1));
      legs.push(part(new THREE.BoxGeometry(0.016, 0.11, 0.016).rotateZ(sx * -0.3).translate(sx * 0.215, 0.05, z), 0xffffff, 1));
    }
    const crab = M([
      part(new THREE.SphereGeometry(0.1, 10, 6).scale(1.3, 0.45, 0.95).translate(0, 0.07, 0), 0xffffff, 1),
      ...legs,
      ...[-1, 1].flatMap((sx) => [
        part(B(0.012, 0.05, 0.012, sx * 0.03, 0.12, 0.07), 0xffffff, 1),
        part(new THREE.SphereGeometry(0.014, 6, 4).translate(sx * 0.03, 0.15, 0.07), 0x111111),
        part(new THREE.BoxGeometry(0.018, 0.018, 0.07).rotateY(-sx * 0.6).translate(sx * 0.09, 0.07, 0.09), 0xffffff, 1),
        part(new THREE.SphereGeometry(0.035, 7, 5).scale(1, 0.7, 1.5).translate(sx * 0.1, 0.07, 0.15), 0xffffff, 1),
        part(new THREE.ConeGeometry(0.012, 0.05, 4).rotateX(Math.PI / 2).translate(sx * 0.1, 0.075, 0.2), 0x3a2a22),
      ]),
    ]);
    this.crabs = { m: this.dyn(crab.scale(0.8, 0.8, 0.8), 28, [0xe8d6b0, 0xc8452a, 0xd8c8a0, 0xb83a28]), list: [] };
    this.crabs.m.castShadow = false;
    for (let i = 0; i < 28; i++) {
      const a = -62 + rnd() * 124, b = 4 + rnd() * 26;
      this.crabs.list.push({ a, b, ha: a, hb: b, da: 0, db: 0, run: 0, wait: rnd() * 3, hide: 0, ph: rnd() * 6, rot: rnd() * 6.28 });
    }
    // Птицы на сваях: тело — свой меш, крылья — общий (складываются вдоль тела или машут)
    const gull = M([
      part(new THREE.SphereGeometry(0.13, 10, 7).scale(0.8, 0.8, 1.6).translate(0, 0.2, 0), 0xf6f6f4),
      part(new THREE.SphereGeometry(0.075, 8, 6).translate(0, 0.33, 0.17), 0xf8f8f8),
      part(new THREE.ConeGeometry(0.022, 0.1, 5).rotateX(Math.PI / 2).translate(0, 0.32, 0.27), 0xf2c020),
      part(B(0.1, 0.03, 0.14, 0, 0.21, -0.25), 0x2a2a2e),
      ...[-1, 1].flatMap((sx) => [part(B(0.014, 0.12, 0.014, sx * 0.04, 0.06, 0), 0xe8a070), part(new THREE.SphereGeometry(0.012, 5, 4).translate(sx * 0.045, 0.35, 0.215), 0x111111)]),
    ]);
    const pelican = M([
      part(new THREE.SphereGeometry(0.22, 10, 7).scale(0.85, 0.8, 1.55).translate(0, 0.33, 0), 0x8a8074),
      part(new THREE.CapsuleGeometry(0.06, 0.22, 3, 8).rotateX(0.5).translate(0, 0.55, 0.22), 0xd8d0c0),
      part(new THREE.SphereGeometry(0.085, 8, 6).translate(0, 0.7, 0.3), 0xf2eee4),
      part(B(0.05, 0.025, 0.32, 0, 0.68, 0.48), 0xd8a050),
      part(new THREE.SphereGeometry(0.045, 7, 5).scale(0.7, 0.9, 3.2).translate(0, 0.635, 0.46), 0xc89050),
      part(B(0.16, 0.04, 0.22, 0, 0.32, -0.38), 0x3a3430),
      ...[-1, 1].map((sx) => part(B(0.02, 0.2, 0.02, sx * 0.06, 0.1, 0), 0x6a6a6a)),
    ]);
    const wing = part(B(0.5, 0.02, 0.2, 0.25, 0, -0.04), 0xffffff, 1);
    const tops = this.posts.map((m) => new THREE.Vector3().setFromMatrixPosition(m)).filter((_, i) => i % 3 === 1);
    const nB = Math.min(14, tops.length);
    const kinds = Array.from({ length: nB }, (_, i) => (i % 5 === 2 ? 'pel' : 'gull'));
    const nPel = kinds.filter((k) => k === 'pel').length;
    this.birds = {
      gull: this.dyn(gull, nB - nPel, null), pel: this.dyn(pelican, nPel, null),
      wing: this.dyn(wing, nB * 2, kinds.flatMap((k) => (k === 'pel' ? [0x7a7064, 0x7a7064] : [0xb8bec4, 0xb8bec4]))),
      list: [],
    };
    let gi = 0, pi = 0;
    for (let i = 0; i < nB; i++) {
      const pel = kinds[i] === 'pel';
      const home = tops[Math.floor(i * tops.length / nB)].clone();
      home.y += 0.2;
      const yaw0 = faceM + (rnd() - 0.5) * 2;
      this.birds.list.push({
        pel, idx: pel ? pi++ : gi++, home, pos: home.clone(), vel: new THREE.Vector3(), yaw: yaw0, yaw0, state: 'perch',
        timer: 0, ph: rnd() * 6, look: 0, c: this.at(Mf, -40 + rnd() * 80, -170 - rnd() * 60).setY(WL + 14 + rnd() * 10),
      });
    }
    // Скат: ромб с «крыльями», хвост-хлыст, светлые пятна на спине
    const ray = (() => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0.05, 0.45, 0.75, 0, -0.05, 0, 0.04, -0.35, 0, 0.05, 0.45, 0, 0.04, -0.35, -0.75, 0, -0.05,
        0, -0.01, 0.45, 0, -0.01, -0.35, 0.75, -0.02, -0.05, 0, -0.01, 0.45, -0.75, -0.02, -0.05, 0, -0.01, -0.35,
      ], 3));
      g.computeVertexNormals();
      return M([
        part(g, 0x2a3440),
        part(new THREE.CylinderGeometry(0.004, 0.02, 1.4, 4).rotateX(Math.PI / 2).translate(0, 0.02, -1.05), 0x2a3440),
        ...Array.from({ length: 9 }, (_, k) => part(new THREE.CircleGeometry(0.035, 6).rotateX(-Math.PI / 2).translate((k % 3 - 1) * 0.22 * (1 - Math.floor(k / 3) * 0.25), 0.052, 0.1 - Math.floor(k / 3) * 0.14), 0xe8e8e0)),
      ]);
    })();
    this.rays = { m: this.dyn(ray, 5, null), list: [] };
    this.rays.m.castShadow = false;
    for (let i = 0; i < 5; i++) this.rays.list.push({ ca: -60 + i * 30, cb: -45 - (i % 2) * 25, r: 10 + rnd() * 8, sp: (0.08 + rnd() * 0.05) * (i % 2 ? 1 : -1), ph: rnd() * 6.28, d: 1.0 + rnd() * 0.5 });
  }

  updateFauna(t, dt, camPos) {
    const R = this.resort;
    // Крабы
    const C = this.crabs;
    C.list.forEach((c, i) => {
      const p = this.at(R, c.a, c.b);
      const near = Math.hypot(camPos.x - p.x, camPos.z - p.z) < 9 && camPos.y < p.y + 20;
      if (near && c.hide <= 0) c.hide = 6 + (i % 4);
      if (c.hide > 0) {
        // Нырнул в норку: уходит в песок, через несколько секунд выглядывает
        c.hide -= dt;
        const k = c.hide > 1.2 ? Math.max(0, 1 - (6 + (i % 4) - c.hide) * 3) : 1 - c.hide / 1.2;
        if (near && c.hide < 1.5) c.hide = 1.5;
        C.m.setMatrixAt(i, _m.compose(_v.set(p.x, p.y - 0.22 * (1 - k), p.z), _q.setFromAxisAngle(UP, c.rot), _s.setScalar(k < 0.02 ? 0 : 1)));
        return;
      }
      let bob = 0;
      if (c.run > 0) {
        c.run -= dt;
        c.a += c.da * dt; c.b += c.db * dt;
        bob = Math.abs(Math.sin(t * 40 + i)) * 0.012;
      } else {
        c.wait -= dt;
        if (c.wait <= 0) {
          // Перебежка боком в сторону от дома или обратно к нему
          const back = Math.hypot(c.a - c.ha, c.b - c.hb) > 5;
          const ang = back ? Math.atan2(c.hb - c.b, c.ha - c.a) : Math.random() * 6.28;
          const sp = 0.9 + Math.random() * 0.9;
          c.da = Math.cos(ang) * sp; c.db = Math.sin(ang) * sp;
          c.run = 0.4 + Math.random() * 1.1; c.wait = 0.6 + Math.random() * 3;
          const q = this.at(R, c.a + c.da, c.b + c.db);
          c.rot = Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2;
        }
      }
      _q.setFromEuler(_e.set(0, c.rot + Math.sin(t * 2 + c.ph) * 0.05, Math.sin(t * 40 + i) * (c.run > 0 ? 0.08 : 0)));
      C.m.setMatrixAt(i, _m.compose(_v.set(p.x, p.y + bob, p.z), _q, _s.setScalar(1)));
    });
    C.m.instanceMatrix.needsUpdate = true;
    // Птицы на сваях
    const Bd = this.birds;
    Bd.list.forEach((b, i) => {
      const dCam = b.pos.distanceTo(camPos);
      let flap = 0, fold = 1, pitch = 0;
      if (b.state === 'perch') {
        if (dCam < 13) {
          b.state = 'fly'; b.timer = 18 + (i % 5) * 3;
          _v.subVectors(b.pos, camPos).setY(0).normalize();
          b.vel.set(_v.x * 4, 4, _v.z * 4);
        }
        // Вертит головой, изредка чистит перья
        if (Math.sin(t * 0.7 + b.ph) > 0.97) b.look = Math.sin(t * 3 + b.ph) * 0.8;
        b.pos.copy(b.home);
      } else {
        b.timer -= dt;
        // Кружит над морем, потом возвращается на свою сваю
        const back = b.timer <= 0 && b.home.distanceTo(camPos) > 30;
        if (back) _v.copy(b.home);
        else { const a = t * 0.35 + b.ph; _v.set(b.c.x + Math.cos(a) * 22, b.c.y + Math.sin(a * 2) * 2, b.c.z + Math.sin(a) * 22); }
        _v.sub(b.pos);
        const d = _v.length();
        const sp = back ? Math.min(9, 1 + d * 0.8) : 9;
        _v.multiplyScalar(sp / Math.max(d, 1e-3)).sub(b.vel);
        b.vel.addScaledVector(_v, Math.min(1, dt * (back ? 4 : 1.5)));
        b.pos.addScaledVector(b.vel, dt);
        b.yaw = Math.atan2(b.vel.x, b.vel.z);
        pitch = -Math.max(-0.4, Math.min(0.4, b.vel.y * 0.08));
        const glide = !back && Math.sin(t * 0.5 + b.ph) > 0.2;
        flap = glide ? 0.1 : (b.pel ? 0.7 : 0.9) * Math.sin(t * (b.pel ? 6 : 9) + b.ph);
        fold = back && d < 3 ? 1 - d / 3 : 0;
        if (back && (d < 0.25 || b.timer < -20)) { b.state = 'perch'; b.yaw = b.yaw0; b.vel.set(0, 0, 0); }
      }
      const s = b.pel ? 1.6 : 1;
      const mesh = b.pel ? Bd.pel : Bd.gull;
      _fq.setFromEuler(_fe.set(pitch, b.yaw + (b.state === 'perch' ? b.look * 0.2 : 0), 0, 'YXZ'));
      _m.compose(b.pos, _fq, _s.setScalar(s));
      mesh.setMatrixAt(b.idx, _m);
      for (const sgn of [-1, 1]) {
        _fq2.setFromEuler(_fe.set(0, sgn * fold * 1.5, sgn * (flap * (1 - fold) - fold * 0.15), 'YZX'));
        // Сложенное крыло — вдоль бока и короче, в полёте — от плеча
        const sx = (b.pel ? 0.16 : 0.085) * fold + 0.06 * (1 - fold);
        _fm.compose(_fv.set(sgn * sx, b.pel ? 0.42 : 0.25, 0.08 * fold), _fq2, _fs.set(sgn * (b.pel ? 1.15 : 1) * (1 - 0.4 * fold), 1, 1 - 0.3 * fold));
        Bd.wing.setMatrixAt(i * 2 + (sgn > 0 ? 0 : 1), _fm.premultiply(_m));
      }
    });
    Bd.gull.instanceMatrix.needsUpdate = Bd.pel.instanceMatrix.needsUpdate = Bd.wing.instanceMatrix.needsUpdate = true;
    // Скаты
    const Y = this.rays;
    Y.list.forEach((r, i) => {
      const a = t * r.sp + r.ph;
      const p = this.at(R, r.ca + Math.cos(a) * r.r, r.cb + Math.sin(a) * r.r * 0.7);
      const q = this.at(R, r.ca + Math.cos(a + r.sp * 0.5) * r.r, r.cb + Math.sin(a + r.sp * 0.5) * r.r * 0.7);
      const yaw = Math.atan2(q.x - p.x, q.z - p.z);
      _q.setFromEuler(_e.set(Math.sin(t * 1.6 + r.ph) * 0.08, yaw, Math.sin(t * 1.6 + r.ph + 1) * 0.16, 'YXZ'));
      Y.m.setMatrixAt(i, _m.compose(_v.set(p.x, Math.max(p.y + 0.2, WL - r.d + Math.sin(t * 0.8 + r.ph) * 0.15), p.z), _q, _s.set(1 + Math.sin(t * 1.6 + r.ph) * 0.06, 1, 1)));
    });
    Y.m.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- кадр
  update(t, camPos, glowK) {
    this.globeMat.color.setScalar(0.35 + 1.6 * glowK);
    this.poolMat.emissiveIntensity = glowK * 1.3;
    const R = this.plan.resort;
    if (Math.hypot(camPos.x - R.x, camPos.z - R.z) > 3500) return;
    for (const b of this.movers) {
      const bob = Math.sin(t * 1.3 + b.ph) * 0.1 * b.amp;
      _q.setFromEuler(_e.set(Math.sin(t * 1.1 + b.ph) * 0.04 * b.amp, b.rot, Math.sin(t * 0.8 + b.ph) * 0.05 * b.amp));
      b.m.setMatrixAt(b.i, _m.compose(_v.set(b.p.x, b.p.y + bob, b.p.z), _q, _s.setScalar(1)));
    }
    for (const b of this.movers) b.m.instanceMatrix.needsUpdate = true;
    const dt = Math.min(0.1, Math.max(0, t - (this.folkT ?? t)));
    this.folkT = t;
    this.updateFolk(t, dt);
    this.updateFauna(t, dt, camPos);
    // Катамаран: эллипс по лагуне, кренится под ветром
    const K = this.cat, a = t * K.sp + K.ph;
    const P = this.isle.party;
    const ox = P.t.x * Math.cos(a) * K.ra - P.n.x * Math.sin(a) * K.rb, oz = P.t.y * Math.cos(a) * K.ra - P.n.y * Math.sin(a) * K.rb;
    const vx = -P.t.x * Math.sin(a) * K.ra - P.n.x * Math.cos(a) * K.rb, vz = -P.t.y * Math.sin(a) * K.ra - P.n.y * Math.cos(a) * K.rb;
    _q.setFromEuler(_e.set(Math.sin(t * 0.9) * 0.03, Math.atan2(vx, vz), 0.1 + Math.sin(t * 0.7) * 0.03));
    K.m.setMatrixAt(0, _m.compose(_v.set(K.c.x + ox, WL - 0.1 + Math.sin(t * 1.2) * 0.08, K.c.z + oz), _q, _s.setScalar(1)));
    K.m.instanceMatrix.needsUpdate = true;
    // Гидроциклы: круги с креном внутрь и подпрыгиванием на волне
    const S = this.skis;
    S.list.forEach((s, i) => {
      const an = t * s.w + s.ph;
      const x = s.c.x + Math.cos(an) * s.r, z = s.c.z + Math.sin(an) * s.r;
      const yaw = Math.atan2(-Math.sin(an) * s.w, Math.cos(an) * s.w);
      _q.setFromEuler(_e.set(-0.08 + Math.abs(Math.sin(t * 2.3 + i)) * -0.06, yaw, -Math.sign(s.w) * 0.3));
      S.m.setMatrixAt(i, _m.compose(_v.set(x, WL - 0.05 + Math.abs(Math.sin(t * 2.3 + i)) * 0.15, z), _q, _s.setScalar(1)));
    });
    S.m.instanceMatrix.needsUpdate = true;
  }
}
