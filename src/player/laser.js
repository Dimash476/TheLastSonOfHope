import * as THREE from 'three';
import { groundHeight } from '../world/layout.js';
import { WORLD } from '../config.js';
import { HeatRay } from './heatray.js';

// Лазер из глаз (удерживать Z): два раскалённых луча от глаз героя в точку прицела.
// Луч «шагает» вдоль направления камеры до первого препятствия: здание, земля, машина (взрывается), вертолёт (сбит),
// деревья и фонари. Людей не ранит — только пугает. Все тяжёлые эффекты — с частотой ~8 раз в секунду.
// Обычный луч героя дома режет: на стене остаётся борозда. Z + ЛКМ — усиление, пока держишь: толще, краснее, бьёт
// сильнее и рушит дома, звук грубее и плотнее. Вид луча героя — heatray.js.
// У генерала (boss/xarg.js) наведение то же, а луч прежний: раскалённо-белая трубка, дома под ним рушатся.

const RANGE = 3000;        // луч героя
const XARG_RANGE = 1200;   // луч генерала
const STEP = 2.0;          // шаг поиска препятствия у глаз; дальше он растёт (STEP_GROW на метр), иначе 3 км не по карману
const STEP_GROW = 0.004;
const DPS = 650;          // урон по зданию в секунду
const CAR_DPS = 260;
const CHARGE_T = 0.85;    // накопление энергии, с
const RAMP_T = 1.1;       // нарастание мощности после выстрела, с
const BOOST_DMG = 1.6;    // усиленный луч бьёт во столько раз сильнее
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _left = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);
const HERO_VOLUME = 5;       // луч героя громче (по замеру +6 дБ на слышимых частотах); у генерала — как был

// Где луч входит в коробку секции: расстояние и нормаль грани
function enter(s, o, d) {
  let t = -Infinity, far = Infinity, axis = 'x';
  for (const [a, lo, hi] of [['x', s.x - s.w / 2, s.x + s.w / 2], ['y', s.y0, s.y0 + s.h], ['z', s.z - s.d / 2, s.z + s.d / 2]]) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo || o[a] > hi) return null; continue; }
    const t0 = ((d[a] > 0 ? lo : hi) - o[a]) / d[a], t1 = ((d[a] > 0 ? hi : lo) - o[a]) / d[a];
    if (t0 > t) { t = t0; axis = a; }
    far = Math.min(far, t1);
  }
  if (t > far || t < 0) return null;
  const n = new THREE.Vector3();
  n[axis] = -Math.sign(d[axis]);
  return { t, n };
}

export class EyeLaser {
  // hero — луч героя (heatray.js). Без него — луч генерала
  constructor(scene, world, { hero = false } = {}) {
    this.world = world;
    this.range = hero ? RANGE : XARG_RANGE;
    this.heat = hero ? new HeatRay(scene, world) : null;
    this.loudT = 0;           // сколько ещё держать громкость героя после выстрела, с
    this.charge = 0;          // накопление 0..1
    this.power = 0;           // мощность луча 0..1
    this.boost = 0;           // усиление 0..1
    this.kicked = false;      // удар от включения усиления уже был
    this.kickT = -1;
    this.lit = false;         // луч выпущен
    this.front = 0;           // сколько метров пролетел фронт луча
    this.t = 0;
    this.tick = 0;            // таймер «тяжёлых» эффектов
    this.acc = 0;             // накопленный урон по текущей секции
    this.accSeg = null;
    this.lastScorch = new THREE.Vector3(1e9, 0, 0);
    this.hit = new THREE.Vector3();
    this.group = new THREE.Group();
    this.group.visible = false;
    if (hero) return;
    scene.add(this.group);

    const mk = (color, opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    // Цилиндр длиной 1 вдоль +Z, начало в 0 — растягиваем на длину луча
    const tube = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.coreMat = mk(new THREE.Color(5, 2.2, 1.6), 1);
    this.glowMat = mk(new THREE.Color(3, 0.25, 0.12), 0.45);
    this.coreMat.fog = this.glowMat.fog = false;
    this.beams = [0, 1].map(() => {
      const core = new THREE.Mesh(tube, this.coreMat), glow = new THREE.Mesh(tube, this.glowMat);
      core.frustumCulled = glow.frustumCulled = false;
      glow.renderOrder = 2;
      core.renderOrder = 3;
      this.group.add(core, glow);
      return { core, glow };
    });
    const ball = new THREE.SphereGeometry(1, 12, 8);
    this.eyeGlow = [0, 1].map(() => { const m = new THREE.Mesh(ball, mk(new THREE.Color(4, 0.6, 0.35), 0.9)); this.group.add(m); return m; });
    this.hitGlow = new THREE.Mesh(ball, mk(new THREE.Color(5, 1.6, 0.7), 0.85));
    this.hitHalo = new THREE.Mesh(ball, mk(new THREE.Color(2.5, 0.3, 0.1), 0.35));
    this.group.add(this.hitGlow, this.hitHalo);
  }

  // Башни-конусы, купола и статуи город хранит коробками, и луч гас бы в воздухе у их угла. Здесь — касание самой формы:
  // false — луч прошёл мимо неё. Точка и нормаль — в res
  touch(origin, dir, res) {
    const s = res.seg;
    if (!s.mesh || !(s.slot >= 0)) return true;
    const ray = this.ray ??= new THREE.Raycaster();
    const probe = this.probe ??= new THREE.Mesh(s.mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    probe.geometry = s.mesh.geometry;
    s.mesh.getMatrixAt(s.slot, probe.matrixWorld);
    ray.set(origin, dir);
    const h = ray.intersectObject(probe, false)[0];
    if (!h) return false;
    res.dist = h.distance;
    // Форма растянута по осям неравномерно — нормаль поворачиваем обратной матрицей
    res.n = h.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(probe.matrixWorld)).normalize();
    if (res.n.dot(dir) > 0) res.n.negate();
    return true;
  }

  // Поиск препятствия шагает на метры и заходит за поверхность: для борозды и света нужна точная точка на ней и нормаль
  refine(origin, dir, res) {
    const city = this.world.city;
    this.hitN = null;
    this.water = false;
    if (!res.seg && !res.ground) return;
    if (res.n) { this.hitN = res.n; return; }
    if (res.seg) {
      // Секция — коробка: грань, через которую вошёл луч. Поиск берёт секции с запасом, и на стыке этажей настоящая — соседняя
      let s = res.seg, h = enter(s, origin, dir);
      for (let d = Math.max(0, res.dist - 1); !h && d < res.dist + 3; d += 0.15) {
        s = city.segAt(_v.copy(origin).addScaledVector(dir, d));
        h = s && s.type !== 'shape' ? enter(s, origin, dir) : null;
      }
      if (h) { res.dist = h.t; res.wall = s; this.hitN = h.n; }
      else this.hitN = city.faceNormal(res.seg, _v.copy(origin).addScaledVector(dir, res.dist));
      return;
    }
    const inside = (d) => { _v.copy(origin).addScaledVector(dir, d); return _v.y <= groundHeight(_v.x, _v.z); };
    if (inside(res.dist)) {
      let a = Math.max(0, res.dist - STEP - res.dist * STEP_GROW - 0.5), b = res.dist;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (inside(m)) b = m; else a = m; }
      res.dist = b;
    }
    if (res.ground && dir.y < -1e-3) {
      const w = (WORLD.waterLevel - origin.y) / dir.y;   // над водой луч упирается в неё, а не в дно
      if (w > 0 && w < res.dist) { res.dist = w; this.water = true; }
    }
    const p = _v.copy(origin).addScaledVector(dir, res.dist);
    if (this.water) this.hitN = new THREE.Vector3(0, 1, 0);
    else {
      const e = 0.6, h = groundHeight(p.x, p.z);
      this.hitN = new THREE.Vector3(h - groundHeight(p.x + e, p.z), e, h - groundHeight(p.x, p.z + e)).normalize();
    }
  }

  // Луч режет стену: мелкая крошка, осколки стекла, изредка язычок огня. Прочность секции прежняя
  chip(s, p) {
    const W = this.world, n = this.hitN || W.city.faceNormal(s, p);
    if (W.city.isGlass(s)) W.city.spawnGlass(p, n, 1, 3, 0.3);
    if (Math.random() < 0.35) {
      const k = 0.08 + Math.random() * 0.16;
      W.debris.spawn(p.x + n.x * 0.3, p.y + n.y * 0.3, p.z + n.z * 0.3, k, k * 0.7, k,
        n.x * 3 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, n.z * 3 + (Math.random() - 0.5) * 3, W.city.buildings[s.b].color, 0);
    }
    if (Math.random() < 0.05) W.fire.add(p.clone().addScaledVector(n, 0.3), { size: 0.5, life: 6 });
  }

  // Луч генерала: тёмно-красный → раскалённо-белый по мощности; ширина растёт и «дышит». hs — размер вспышки у цели
  draw(eyes, end, { on, P, pulse, hs }) {
    this.coreMat.color.setRGB(3 + 2 * P, 0.35 + 1.9 * P, 0.2 + 1.4 * P);
    this.glowMat.opacity = 0.25 + 0.3 * P;
    const w = on ? (0.22 + 0.78 * P) * (1 + (0.1 + 0.15 * P) * Math.sin(this.t * 60) + 0.08 * Math.sin(this.t * 23)) : 0;
    eyes.forEach((e, i) => {
      const b = this.beams[i], len = Math.max(0.1, e.distanceTo(end));
      for (const m of [b.core, b.glow]) {
        m.visible = on;
        m.position.copy(e);
        m.quaternion.setFromUnitVectors(Z, _v.subVectors(end, e).normalize());
      }
      b.core.scale.set(0.022 * w, 0.022 * w, len);
      b.glow.scale.set(0.09 * w, 0.09 * w, len);
      this.eyeGlow[i].position.copy(e);
      this.eyeGlow[i].scale.setScalar(on ? 0.035 * (0.6 + 0.4 * P) : 0.012 + 0.03 * this.charge * pulse);
    });
    this.hitGlow.position.copy(this.hit);
    this.hitHalo.position.copy(this.hit);
    this.hitGlow.scale.setScalar(hs * (0.8 + 0.3 * Math.random()));
    this.hitHalo.scale.setScalar(hs * 2.6);
    this.hitGlow.visible = this.hitHalo.visible = hs > 0;
  }

  // Положение глаз в мире (по кости головы модели)
  eyes(player, outL, outR) {
    const model = player.model;
    const head = model.skinned ? model.skinned.bone('Head') : null;
    if (head) head.getWorldPosition(_v);
    else _v.copy(player.pos).add(_v2.set(0, 1.65, 0));
    model.group.getWorldQuaternion(_q);
    _fwd.set(0, 0, 1).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q);
    _left.set(1, 0, 0).applyQuaternion(_q);
    const base = _v.addScaledVector(_up, 0.085).addScaledVector(_fwd, 0.1);
    outL.copy(base).addScaledVector(_left, 0.033);
    outR.copy(base).addScaledVector(_left, -0.033);
  }

  // Ищем первое препятствие вдоль луча
  // skip — секции, мимо которых луч прошёл, from — откуда продолжить поиск
  trace(origin, dir, skip = null, from = 1.5) {
    const W = this.world, city = W.city;
    const range = this.range, grow = range > XARG_RANGE ? STEP_GROW : 0;
    let dist = range, seg = null, ground = false;
    for (let d = from; d < range; d += STEP + d * grow) {
      _v.copy(origin).addScaledVector(dir, d);
      const s = city.segAt(_v, 0.3);
      if (s && !skip?.has(s)) { dist = d; seg = s; break; }
      if (_v.y <= groundHeight(_v.x, _v.z)) { dist = d; ground = true; break; }
    }
    // Машины и вертолёт — ближе ли они, чем найденная точка
    let car = null, heli = false;
    for (const c of W.traffic.cars) {
      if (c.state === 'none' || c.state === 'held') continue;
      _v2.copy(c.pos).setY(c.pos.y + 0.8).sub(origin);
      const along = _v2.dot(dir);
      if (along < 1 || along > dist) continue;
      if (_v2.addScaledVector(dir, -along).lengthSq() < 2.4 * 2.4) { dist = along; car = c; seg = null; ground = false; }
    }
    const H = W.air?.heli;
    if (H && H.g.visible && (H.state === 'orbit' || H.state === 'patrol')) {
      _v2.copy(H.g.position).sub(origin);
      const along = _v2.dot(dir);
      if (along > 1 && along < dist && _v2.addScaledVector(dir, -along).lengthSq() < 16) { dist = along; heli = true; car = null; seg = null; ground = false; }
    }
    // Босс
    const B = W.boss?.rayHit(origin, dir, dist);
    if (B) return { dist: B.dist, seg: null, ground: false, car: null, heli: false, boss: true };
    return { dist, seg, ground, car, heli };
  }

  update(dt, firing, aimDir, player, boosted = false) {
    const W = this.world, heat = this.heat;
    heat?.tick(dt);
    // Усиление раскрывается быстро и спадает чуть медленнее
    const hard = firing && boosted;
    this.boost += ((hard ? 1 : 0) - this.boost) * (1 - Math.exp(-(hard ? 9 : 5) * dt));
    const B = this.boost;
    // Фазы: накопление энергии в глазах → вспышка, луч «вылетает» к цели → мощность нарастает.
    // Отпустили Z на зарядке — энергия рассеивается без выстрела.
    if (firing) {
      if (!this.lit) {
        this.charge = Math.min(1, this.charge + dt / CHARGE_T);
        if (this.charge >= 1) {
          this.lit = true;
          this.front = 0;
          W.audio?.laserIgnite();
        }
      } else this.power = Math.min(1, this.power + (1 + 2 * B) * dt / RAMP_T);
    } else {
      this.lit = false;
      this.charge = Math.max(0, this.charge - dt * 3);
      this.power = Math.max(0, this.power - dt * 4);
    }
    this.t += dt;
    // Включил усиление — поток вспыхивает, как второй выстрел
    const kick = hard && this.lit;
    if (kick && !this.kicked && this.t - this.kickT > 0.3) {
      this.kickT = this.t;
      W.audio?.laserBoostHit?.();
    }
    this.kicked = kick;
    const P = this.power * this.power * (3 - 2 * this.power); // плавное нарастание
    const beamOn = this.lit || this.power > 0.01;
    // Глаза: на зарядке пульсируют всё чаще, при выстреле — ровный яркий свет
    const pulse = 0.65 + 0.35 * Math.sin(this.t * (8 + 45 * this.charge));
    const eyeK = Math.max(this.charge * this.charge * pulse, beamOn ? 0.5 + 0.5 * P : 0);
    player.model.setEyeGlow?.(eyeK);
    // Голос у лазера один на всех: громче он, только пока жжёт герой
    if (heat) {
      this.loudT = firing || this.charge > 0 || beamOn ? 0.15 : Math.max(0, this.loudT - dt);
      W.audio?.setLaserVolume?.(this.loudT > 0 ? HERO_VOLUME : 1);
    }
    W.audio?.setLaserBoost?.(B);
    W.audio?.setLaser(this.lit ? 1 : this.charge, beamOn ? Math.max(0.15, P) * (this.lit ? 1 : this.power) : 0);
    if (eyeK < 0.02 && !beamOn) { this.group.visible = false; heat?.hide(); this.accSeg = null; this.acc = 0; return; }
    this.group.visible = !heat;

    const eL = new THREE.Vector3(), eR = new THREE.Vector3();
    this.eyes(player, eL, eR);
    const mid = eL.clone().add(eR).multiplyScalar(0.5);
    const dir = aimDir.clone().normalize();
    let res = this.lit ? this.trace(mid, dir) : { dist: this.hit.distanceTo(mid) };
    if (heat && this.lit) {
      let skip = null;
      while (res.seg?.type === 'shape' && !this.touch(mid, dir, res) && (skip?.size || 0) < 12) res = this.trace(mid, dir, (skip ??= new Set()).add(res.seg), res.dist);
      this.refine(mid, dir, res);
    }
    if (this.lit) this.hit.copy(mid).addScaledVector(dir, res.dist);

    // Зарядка: искры срываются с глаз
    if (!beamOn && this.charge > 0.3 && Math.random() < this.charge * 0.6) {
      W.sparks.burst(Math.random() < 0.5 ? eL : eR, 1, { size: [0.03, 0.08], speed: 1.5, life: [0.08, 0.2], color: 0xff5030, gravity: 0 });
    }
    if (this.lit && this.front === 0) W.effects.flash?.(mid, 3);
    // Фронт луча летит к цели; у героя разгоняется: вблизи как раньше, до 3 км — за секунду
    this.front = this.lit ? this.front + (900 + (this.range > XARG_RANGE ? 2 * this.front : 0)) * dt : this.front;
    const reach = Math.min(res.dist, Math.max(this.front, 0.1));
    const arrived = this.lit && this.front >= res.dist;

    const end = new THREE.Vector3().copy(mid).addScaledVector(dir, reach), atHit = arrived && res.dist < this.range - 1;
    const flare = B * Math.max(0, 1 - (this.t - this.kickT) / 0.25);
    // glowK — сцена может ужать свечение в точке попадания, когда камера рядом с ней
    const glowK = this.glowK ?? 1;
    if (heat) heat.update(dt, { eL, eR, end, hit: this.hit, dir, n: this.hitN, water: this.water, res, on: beamOn, P, B, flare, eyeK, arrived: atHit, first: !!player.firstPerson, glowK });
    else this.draw([eL, eR], end, { on: beamOn, P, pulse, hs: beamOn && atHit ? Math.min(3, 0.25 + res.dist * 0.004) * (0.3 + 0.7 * P) * glowK : 0 });
    if (!atHit) return;

    // ---- воздействие
    const p = this.hit.clone();
    const dmg = Math.pow(P, 1.5) * (1 + (BOOST_DMG - 1) * B);
    // Обычный луч героя дома не рушит, а режет: на стене остаётся борозда (heatray.js). Рушит усиленный
    const cut = heat && B < 0.5;
    if (!heat && Math.random() < 0.3 + 0.5 * P) W.sparks.burst(p, 3, { size: [0.15, 0.45], speed: 12, life: [0.2, 0.6], color: 0xffb070, gravity: 20 });
    if (res.seg) {
      if (this.accSeg !== res.seg) { this.accSeg = res.seg; this.acc = 0; }
      if (!cut) this.acc += DPS * dmg * dt;
    } else if (res.boss) W.boss.takeHit(DPS * 0.5 * dmg * dt, p, dir, 'laser', W.boss.rayHit(this.hit.clone().addScaledVector(dir, -3), dir, 6)?.cap, B);
    else if (res.car) W.traffic.damageCar(res.car, CAR_DPS * dmg * dt);
    else if (res.heli && P > 0.5) W.air.crashHeli(dir.clone().multiplyScalar(15));

    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.12;
    if (res.seg && cut) {
      this.acc = 0;
      this.chip(res.wall || res.seg, p);
    } else if (res.seg && this.acc > 1) {
      // Плавим секцию: урон порциями, подпалина на стене
      const s = res.seg;
      const n = W.city.faceNormal(s, p);
      W.city.damage(s, this.acc, p, n.clone().negate(), 4, !!heat);
      this.acc = 0;
      if (!heat) W.dust.burst(p, 2, { size: [1.5, 3.5], speed: 3, life: [1, 2.5], color: 0x3a3634, rise: 1.5 });
      if (Math.random() < 0.08 + 0.2 * B) W.fire.add(p.clone().addScaledVector(n, 0.5), { size: 0.7, life: 8 });
    } else if (res.ground && !heat) {
      if (p.distanceTo(this.lastScorch) > 1.6) { W.effects.crater?.(p, 1.2); this.lastScorch.copy(p); }
      W.dust.burst(p, 2, { size: [1, 2.5], speed: 4, life: [0.6, 1.4], color: 0x4a4440 });
    }
    // Деревья и фонари у точки попадания, люди и птицы пугаются
    W.trees?.hit(p, 1.2, dir.clone().multiplyScalar(20));
    W.props?.hit(p, 0.8, dir.clone().multiplyScalar(20), 40);
    W.street?.impulse(p, 2, 12);
    W.people?.scareAround?.(p, 30);
    W.air?.scareBirds?.(p, 120);
  }
}
