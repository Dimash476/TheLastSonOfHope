import * as THREE from 'three';

// Зарядка мощного удара (удерживать ПКМ): герой втягивает энергию в правый кулак.
//  · со всех сторон к кулаку летят полосы света, всё гуще и быстрее с зарядом;
//  · вокруг кулака сходятся кольца, каждое быстрее предыдущего;
//  · у земли пыль и мусор тянет по кругу к герою;
//  · полный заряд — звон, вспышка и короткая волна; отпустил — энергия выплёскивается из кулака.
// Полосы и кольца живут в координатах кулака: на любой дальности от начала мира не дрожат.

const STREAKS = 72;
const RINGS = 3;
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();

export class EnergyDraw {
  constructor(scene, world) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);

    // Полосы: голова яркая, хвост гаснет в чёрный (смешивание сложением — чёрный не виден)
    this.pos = new Float32Array(STREAKS * 6);
    this.col = new Float32Array(STREAKS * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 7;
    this.group.add(this.lines);
    this.s = [];
    for (let i = 0; i < STREAKS; i++) this.s.push({ dir: new THREE.Vector3(), r0: 0, u: 1, rate: 1, len: 1, warm: 0 });

    // Сходящиеся кольца
    const ringGeo = new THREE.RingGeometry(0.92, 1, 48);
    this.rings = [];
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd6a0, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.renderOrder = 7;
      m.frustumCulled = false;
      this.group.add(m);
      this.rings.push({ mesh: m, u: i / RINGS, axis: new THREE.Vector3().randomDirection() });
    }

    this.k = 0;        // заряд 0..1
    this.shown = 0;    // плавное появление и угасание
    this.full = false;
    this.dustT = 0;
    this.time = 0;
  }

  spawn(s, k) {
    s.dir.randomDirection();
    // Больше полос идёт спереди и сбоку, чем сзади и снизу
    if (s.dir.y < -0.5) s.dir.y *= -0.4;
    s.dir.normalize();
    s.r0 = 4 + Math.random() * (6 + 8 * k);
    s.u = 0;
    s.rate = (0.9 + Math.random() * 0.8) * (1 + 1.8 * k);
    s.len = 0.25 + Math.random() * 0.3;
    s.warm = Math.random();
  }

  // fist — мировая точка кулака, ck — заряд 0..1, hero — герой (для пыли у земли)
  update(dt, ck, fist, hero) {
    const W = this.world;
    this.time += dt;
    const was = this.k;
    this.k = ck;
    this.shown += ((ck > 0 ? 1 : 0) - this.shown) * Math.min(1, dt * (ck > 0 ? 10 : 6));
    if (this.shown < 0.01 && ck <= 0) {
      this.group.visible = false;
      this.full = false;
      W.audio?.setChargeAir?.(0);
      return;
    }
    this.group.visible = true;
    this.group.position.copy(fist);
    W.audio?.setChargeAir?.(ck);

    // ---- полосы
    const live = Math.round(STREAKS * Math.min(1, 0.25 + ck * 0.9));
    const P = this.pos, C = this.col;
    for (let i = 0; i < STREAKS; i++) {
      const s = this.s[i];
      if (s.u >= 1) {
        if (i < live && ck > 0) this.spawn(s, ck);
        else { for (let j = 0; j < 6; j++) { P[i * 6 + j] = 0; C[i * 6 + j] = 0; } continue; }
      }
      s.u = Math.min(1, s.u + dt * s.rate);
      // Разгоняется к кулаку: путь по квадрату, у самого кулака гаснет
      const e = s.u * s.u, r = s.r0 * (1 - e), tail = Math.min(s.r0, r + s.r0 * s.len * (0.4 + e));
      const a = Math.sin(Math.PI * s.u) * this.shown * (0.5 + 0.7 * ck);
      const o = i * 6;
      P[o] = s.dir.x * r; P[o + 1] = s.dir.y * r; P[o + 2] = s.dir.z * r;
      P[o + 3] = s.dir.x * tail; P[o + 4] = s.dir.y * tail; P[o + 5] = s.dir.z * tail;
      // Тёплый белый в голове, чуть оранжевее у части полос
      C[o] = a; C[o + 1] = a * (0.82 + 0.12 * (1 - s.warm)); C[o + 2] = a * (0.55 + 0.3 * (1 - s.warm));
      C[o + 3] = C[o + 4] = C[o + 5] = 0;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;

    // ---- кольца: сходятся к кулаку, с зарядом всё чаще
    for (const R of this.rings) {
      R.u += dt * (0.9 + 2.4 * ck);
      if (R.u >= 1) { R.u -= 1; R.axis.randomDirection(); }
      // Небольшие: камера за плечом стоит в паре метров от кулака, большие кольца закрыли бы кадр
      const sc = 0.15 + (1 - R.u) * (1 - R.u) * (0.9 + 0.7 * ck);
      R.mesh.scale.setScalar(sc);
      _q.setFromUnitVectors(_d.set(0, 0, 1), R.axis);
      R.mesh.quaternion.copy(_q);
      R.mesh.material.opacity = Math.sin(Math.PI * R.u) * this.shown * (0.08 + 0.3 * ck);
    }

    // ---- пыль у земли тянет по кругу к герою
    this.dustT -= dt;
    if (hero && ck > 0.15 && this.dustT <= 0) {
      const gy = W.city.groundHeightAt(hero.pos.x, hero.pos.z, hero.pos.y + 0.5);
      if (hero.pos.y - gy < 8) {
        this.dustT = 0.1 - 0.05 * ck;
        for (let i = 0; i < 2; i++) {
          const ang = Math.random() * Math.PI * 2, rr = 6 + Math.random() * 6;
          _v.set(hero.pos.x + Math.cos(ang) * rr, gy + 0.3, hero.pos.z + Math.sin(ang) * rr);
          _d.set(-Math.cos(ang), 0.08, -Math.sin(ang));
          W.dust.burst(_v, 1, { size: [1.2, 3], speed: 5 + 9 * ck, life: [0.5, 1.0], color: 0xa89a88, dir: _d.clone() });
        }
      }
    }
    // Искры срываются с кулака
    if (ck > 0 && Math.random() < ck * 0.9) W.sparks.burst(fist, 1, { size: [0.2, 0.5], speed: 3, life: [0.2, 0.4], color: 0xffc860 });

    // ---- полный заряд: звон, вспышка, короткая волна
    if (ck >= 0.999 && was < 0.999 && !this.full) {
      this.full = true;
      W.effects.flash(fist, 22);
      W.effects.shockwave(fist.clone(), { type: 'sphere', radius: 6, life: 0.35, opacity: 0.45, color: 0xffe0b0 });
      W.sparks.burst(fist, 30, { size: [0.25, 0.9], speed: 18, life: [0.2, 0.6], color: 0xfff0d0 });
      W.audio?.chargeFull?.();
    }
    if (ck <= 0) this.full = false;
  }

  // ПКМ отпущена: энергия выплёскивается из кулака по направлению удара
  release(fist, aim, c) {
    if (c < 0.25) return;
    const W = this.world;
    W.effects.shockwave(fist.clone(), { type: 'disc', dir: aim.clone(), radius: 4 + 10 * c, life: 0.3, opacity: 0.6, color: 0xffe2b8 });
    W.sparks.burst(fist, Math.round(20 + 40 * c), { size: [0.3, 1.1], speed: 30 + 30 * c, life: [0.15, 0.5], color: 0xffd8a0, dir: aim.clone() });
    // Оставшиеся полосы гаснут сразу: всё ушло в удар
    for (const s of this.s) s.u = 1;
    this.shown = 0;
    this.group.visible = false;
  }
}
