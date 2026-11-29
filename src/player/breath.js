import * as THREE from 'three';
import { Particles } from '../fx/particles.js';

// Холодное дыхание (удерживать Y): изо рта героя идёт конус морозного пара с кристаллами льда.
// Гасит огонь, люди и машины в конусе покрываются инеем и на несколько секунд замирают (потом оттаивают, без вреда),
// на земле, крышах и воде остаётся ледяное пятно, которое тает. Во Вторжении десант и генерал в конусе вязнут.
// Y + ЛКМ — метель: шире, дальше и злее; во Вторжении вмораживает десант в лёд, генерала сковывает на миг.
// Тяжёлые эффекты — с частотой 10 раз в секунду.

const RANGE = [60, 150];       // м: дальность обычного и усиленного
const SPREAD = [0.14, 0.26];   // раскрытие конуса (радиус на метр пути)
const FREEZE_T = [4, 7];       // с: столько стоят в инее люди и машины
const PATCH_LIFE = 25;         // с: столько живёт ледяное пятно (последние 6 — тает)
const PATCHES = 40;
const WATER_Y = -1.5;          // уровень моря
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
const _eL = new THREE.Vector3(), _eR = new THREE.Vector3(), _e = new THREE.Vector3();
const lerp = (a, b, t) => a + (b - a) * t;

// Пятно инея: белое в середине, рваный край, мелкие кристаллы
function frostTexture() {
  const n = 128, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(240,250,255,0.95)');
  grad.addColorStop(0.55, 'rgba(215,238,255,0.75)');
  grad.addColorStop(1, 'rgba(200,230,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * n * 0.48;
    g.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.6})`;
    g.fillRect(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r, 1 + Math.random() * 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class FrostBreath {
  constructor(scene, world) {
    this.world = world;
    this.mist = new Particles(scene, { max: 1800, color: 0xe6f4ff, drag: 1.6 });
    this.power = 0;     // 0..1: дыхание набирает силу и стихает плавно
    this.boost = 0;     // усиление 0..1
    this.acc = 0;       // накопленные частицы
    this.tick = 0;
    this.lastPatch = new THREE.Vector3(1e9, 0, 0);
    // Ледяные пятна: пул плоских кругов, у каждого свой материал (своя прозрачность)
    const geo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    const map = frostTexture();
    this.patches = [];
    this.patchI = 0;
    for (let i = 0; i < PATCHES; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, color: 0xeaf6ff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.visible = false;
      m.renderOrder = 2;
      m.userData.life = 0;
      scene.add(m);
      this.patches.push(m);
    }
  }

  // Рот героя: чуть ниже глаз
  mouth(player, out) {
    player.laser.eyes(player, _eL, _eR);
    return out.addVectors(_eL, _eR).multiplyScalar(0.5).addScaledVector(UP, -0.11);
  }

  update(dt, firing, aimDir, player, boosted = false) {
    const W = this.world;
    this.power = Math.max(0, Math.min(1, this.power + (firing ? dt / 0.25 : -dt / 0.3)));
    const hard = firing && boosted;
    this.boost += ((hard ? 1 : 0) - this.boost) * (1 - Math.exp(-(hard ? 7 : 4) * dt));
    this.mist.update(dt);
    this.fadePatches(dt);
    const P = this.power, B = this.boost;
    W.audio?.setBreath?.(P, B);
    if (P < 0.01) return;

    const d = _d.copy(aimDir).normalize();
    // Пар начинается чуть впереди рта: от первого лица — дальше, чтобы не застилать кадр
    const o = this.mouth(player, _p).addScaledVector(d, player.firstPerson ? 3 : 0.6);
    const range = lerp(RANGE[0], RANGE[1], B), spread = lerp(SPREAD[0], SPREAD[1], B);
    // Поперечные оси конуса
    _r.crossVectors(d, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, d);

    // Пар: летит вдоль конуса и тормозит к его концу (v/drag ≈ дальность), расплываясь всё шире
    this.acc += dt * (170 + 330 * B) * P;
    const turb = 3 + 4 * B, v = range * 1.6;
    while (this.acc >= 1) {
      this.acc -= 1;
      const a = Math.random() * Math.PI * 2, s = Math.sqrt(Math.random()) * spread;
      _v.copy(d).addScaledVector(_r, Math.cos(a) * s).addScaledVector(_u, Math.sin(a) * s).normalize().multiplyScalar(v * (0.3 + Math.random() * 0.8) / turb);   // часть пара отстаёт: струя плотная от самого рта
      // Частицы проявляются не сразу, поэтому часть рождается уже на струе: от рта видна плотная полоса пара
      const at = Math.random() < 0.45 ? _e.copy(o).addScaledVector(_v, turb * Math.random() * Math.random() * 0.25) : o;
      this.mist.burst(at, 1, {
        size: [2 + 2 * B, 4.5 + 5 * B], speed: turb, dir: _v, life: [0.9 + 0.4 * B, 1.6 + 0.6 * B],
        color: Math.random() < 0.5 ? 0xeaf6ff : 0xc4e2ff, alpha: 0.6 + 0.2 * B,
      });
    }
    // Кристаллы льда искрятся в пару
    if (Math.random() < 0.6 + 0.4 * B) {
      const t = Math.random() * range * 0.7;
      _v.copy(o).addScaledVector(d, t).addScaledVector(_r, (Math.random() - 0.5) * t * spread).addScaledVector(_u, (Math.random() - 0.5) * t * spread);
      W.sparks.burst(_v, 1 + Math.round(2 * B), { size: [0.05, 0.16], speed: 3, life: [0.2, 0.5], color: 0xd6f2ff, dir: d });
    }

    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.1;
    // Карты планет, космос: только пар, мир Земли не трогаем
    if (W.planetMap?.cur || o.y > 3000) return;
    const hit = this.trace(o, d, range);
    const len = hit.dist;
    const t = lerp(FREEZE_T[0], FREEZE_T[1], B);
    W.people?.freezeCone?.(o, d, len, spread, t);
    W.traffic?.freezeCone?.(o, d, len, spread, t);
    W.fire?.douseCone?.(o, d, len, spread);
    W.scenes?.douseCone?.(o, d, len, spread);
    W.boss?.chill?.(o, d, len, spread, B, 0.1 * P);
    W.air?.scareBirds?.(hit.point, 60);
    if (hit.surface) this.frostAt(hit.point, lerp(3, 7, B) * (0.7 + 0.6 * len / range));
    else if (hit.wall) W.dust.burst(hit.point, 3, { size: [1.5, 3.5], speed: 3, life: [1, 2], color: 0xeaf4ff, alpha: 0.6 });
  }

  // До первой стены или земли (крыши, воды); дальше конца конуса — пустота
  trace(o, d, range) {
    const city = this.world.city;
    for (let s = 1; s < range; s += 3) {
      _v.copy(o).addScaledVector(d, s);
      if (city.segAt(_v, 0.5)) return { dist: s, point: _v.clone(), wall: true };
      const gy = Math.max(city.groundHeightAt(_v.x, _v.z, _v.y + 0.5), WATER_Y);
      if (_v.y <= gy + 0.2) return { dist: s, point: _v.clone().setY(gy), surface: true };
    }
    return { dist: range, point: _v.copy(o).addScaledVector(d, range).clone() };
  }

  // Ледяное пятно там, где пар лёг на землю, крышу или воду
  frostAt(p, r) {
    if (p.distanceTo(this.lastPatch) < r * 0.6) return;
    this.lastPatch.copy(p);
    const m = this.patches[this.patchI];
    this.patchI = (this.patchI + 1) % PATCHES;
    m.position.set(p.x, p.y + 0.06, p.z);
    m.rotation.y = Math.random() * Math.PI * 2;
    m.scale.setScalar(r);
    m.userData.life = PATCH_LIFE;
    m.material.opacity = 0.9;
    m.visible = true;
    this.world.dust.burst(m.position, 2, { size: [1, 2.5], speed: 1.5, life: [0.8, 1.6], color: 0xf0f8ff, alpha: 0.5 });
  }

  fadePatches(dt) {
    for (const m of this.patches) {
      if (!m.visible) continue;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { m.visible = false; continue; }
      m.material.opacity = 0.9 * Math.min(1, m.userData.life / 6);
    }
  }

  setScale(h, fov) { this.mist.setScale(h, fov); }

  // K и смена режима: лёд тает сразу
  clear() {
    for (const m of this.patches) m.visible = false;
    this.mist.clear();
    this.power = 0;
  }
}
