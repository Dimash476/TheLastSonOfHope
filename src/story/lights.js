import * as THREE from 'three';

// Свет сюжета без пересборки шейдеров.
// Число источников света входит в шейдер каждого материала: стоило показать или спрятать что-то со своей
// лампой (комнату, корабль, Ксарга), и на склейке пересобирались десятки шейдеров — кадр стоял секунды.
// Поэтому свои лампы сцены сами не светят: в мире и на площадке висит постоянный набор «гнёзд»,
// и каждый кадр в гнёзда переписываются самые заметные из видимых ламп. Пустое гнездо — чёрное.

const _p = new THREE.Vector3();
const _t = new THREE.Vector3();

// Корень, если лампа видна (сама и все предки), иначе null
function rootOf(L, on) {
  if (!on) return null;
  for (let o = L.parent; o; o = o.parent) {
    if (!o.visible) return null;
    if (!o.parent) return o;
  }
  return null;
}

export class LightKeeper {
  constructor() {
    this.masters = [];      // { L, on }
    this.pools = [];        // { scene, point: [], spot: [] }
    this.list = [];
  }

  get active() { return this.pools.length > 0; }

  // scenes: [{ scene, point, spot }] — сколько гнёзд держать в сцене; lights — лампы сюжета
  attach(scenes, lights) {
    this.release();
    for (const L of lights) {
      if (!L.isPointLight && !L.isSpotLight) continue;
      // Сама лампа рендеру не видна; что ей ставит сценарий (visible), запоминаем
      const m = { L, on: L.visible };
      Object.defineProperty(L, 'visible', { configurable: true, get: () => false, set: (v) => { m.on = v; } });
      this.masters.push(m);
    }
    for (const s of scenes) {
      const pool = { scene: s.scene, point: [], spot: [] };
      for (let i = 0; i < s.point; i++) {
        const l = new THREE.PointLight(0x000000, 0, 1, 2);
        l.name = 'story-slot';
        s.scene.add(l);
        pool.point.push(l);
      }
      for (let i = 0; i < s.spot; i++) {
        const l = new THREE.SpotLight(0x000000, 0, 1, 0.5, 0.5, 2);
        l.name = 'story-slot';
        s.scene.add(l, l.target);
        pool.spot.push(l);
      }
      this.pools.push(pool);
    }
  }

  // Лампы — снова сами по себе, гнёзд нет
  release() {
    for (const m of this.masters) { delete m.L.visible; m.L.visible = m.on; }
    for (const p of this.pools) for (const l of [...p.point, ...p.spot]) { p.scene.remove(l); if (l.target) p.scene.remove(l.target); l.dispose(); }
    this.masters = [];
    this.pools = [];
  }

  // Каждый кадр, перед рисованием: самые заметные лампы — в гнёзда своей сцены
  update(camera) {
    if (!this.pools.length) return;
    const cam = camera.position, list = this.list;
    list.length = 0;
    for (const m of this.masters) {
      const L = m.L;
      if (L.intensity <= 0) continue;
      const root = rootOf(L, m.on);
      if (!root) continue;
      L.updateWorldMatrix(true, false);
      const d = _p.setFromMatrixPosition(L.matrixWorld).distanceTo(cam), r = L.distance > 0 ? L.distance : 1e5;
      m.score = L.intensity * Math.max(L.color.r, L.color.g, L.color.b) / (1 + (d / r) * (d / r));
      m.root = root;
      list.push(m);
    }
    list.sort((a, b) => b.score - a.score);
    for (const pool of this.pools) {
      let ip = 0, is = 0;
      for (const m of list) {
        if (m.root !== pool.scene) continue;
        const L = m.L, spot = L.isSpotLight;
        const slot = spot ? pool.spot[is] : pool.point[ip];
        if (!slot) continue;
        if (spot) is++; else ip++;
        slot.color.copy(L.color);
        slot.intensity = L.intensity;
        slot.distance = L.distance;
        slot.decay = L.decay;
        slot.position.setFromMatrixPosition(L.matrixWorld);
        if (spot) {
          slot.angle = L.angle;
          slot.penumbra = L.penumbra;
          L.target.updateWorldMatrix(true, false);
          slot.target.position.copy(_t.setFromMatrixPosition(L.target.matrixWorld));
        }
      }
      for (; ip < pool.point.length; ip++) pool.point[ip].intensity = 0;
      for (; is < pool.spot.length; is++) pool.spot[is].intensity = 0;
    }
  }
}
