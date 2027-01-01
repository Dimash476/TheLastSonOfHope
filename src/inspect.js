import * as THREE from 'three';
import { damp, clamp } from './utils.js';
import { groundHeight } from './world/layout.js';
import { WORLD } from './config.js';

// Осмотр героя (P), во всех режимах, кроме сцен со своим кадром. Мир и герой живут как обычно — летит, бьёт, жжёт лазером, — а мышь водит камеру вокруг
// него: плащ, фигуру и луч видно с любой стороны, вплотную или издалека. Куда герой смотрит и летит, держится с момента входа.
// Мышь — вокруг, колесо — ближе и дальше, стрелки вверх и вниз — выше и ниже по телу, P — назад.
const NEAR = 0.8, FAR = 150;     // м: ближе и дальше камера не отходит
const FOV = 46;                  // угол уже обычного: вблизи тело не искажается
const BLEND = 0.35;              // с: переход к осмотру и обратно

const _c = new THREE.Vector3(), _o = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Inspect {
  constructor(camera, camRig, player, city) {
    Object.assign(this, { camera, camRig, player, city });
    this.on = false;
    this.k = 0;          // 0 — обычная камера, 1 — осмотр
    this.dx = this.dy = 0;
    this.keys = new Set();
    this.hud = document.getElementById('hud');
    window.addEventListener('keydown', (e) => { if (this.on && /^Arrow(Up|Down)$/.test(e.code)) { this.keys.add(e.code); e.preventDefault(); } });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  get active() { return this.on || this.k > 0; }

  toggle() {
    if (!this.on && this.camRig.shot) return false;   // идёт сцена со своим кадром
    this.on = !this.on;
    if (this.on) {
      this.start = this.k === 0;                      // углы возьмём от обычной камеры в первом же кадре
      this.lift = 0;
      this.keys.clear();
    }
    this.hud.classList.toggle('look', this.on);
    return this.on;
  }

  off() {
    this.on = false;
    this.k = 0;
    this.hud.classList.remove('look');
  }

  zoom(dir) { if (this.on) this.wantDist = clamp(this.wantDist * (dir > 0 ? 1.15 : 0.87), NEAR, FAR); }

  // До хода героя: мышь забирает осмотр, прицел и направление полёта не трогаем
  take(input) {
    if (!this.on) return;
    this.dx += input.lookDX; this.dy += input.lookDY;
    input.lookDX = input.lookDY = 0;
  }

  // После обычной камеры: она уже поставила свой кадр, осмотр уводит из него и возвращает в него
  update(dt) {
    if (!this.active) return;
    const { camera, camRig, player } = this;
    if (camRig.shot) { this.off(); return; }
    const first = camRig.first;
    if (first) camRig.showBody(player);
    _c.copy(player.pos); _c.y += 1.0;
    // Обычный кадр в тех же координатах: углы и расстояние от героя
    _o.subVectors(camera.position, _c);
    let rd = _o.length(), ry = Math.atan2(_o.x, _o.z), rp = Math.asin(clamp(_o.y / Math.max(rd, 1e-3), -1, 1));
    if (first) { rd = 5; ry = camRig.yaw; rp = 0.1; }
    if (this.start) { this.start = false; this.yaw = ry; this.pitch = rp; this.dist = this.wantDist = clamp(rd, 3.2, 8); }

    const s = camRig.sensitivity * 1.7;
    this.yaw -= this.dx * s;
    this.pitch = clamp(this.pitch + this.dy * s, -1.35, 1.45);
    this.dx = this.dy = 0;
    this.lift = clamp(this.lift + ((this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('ArrowDown') ? 1 : 0)) * dt * 0.9, -1, 0.95);
    this.dist = damp(this.dist, this.wantDist, 10, dt);

    this.k = clamp(this.k + (this.on ? dt : -dt) / BLEND, 0, 1);
    if (this.k === 0) return;
    const e = this.k * this.k * (3 - 2 * this.k);
    const yaw = ry + turn(this.yaw - ry) * e, pitch = rp + (this.pitch - rp) * e, cp = Math.cos(pitch);
    let dist = rd + (this.dist - rd) * e;
    _c.y += this.lift * e;
    _o.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
    // В дом камера не заходит: встаёт перед стеной
    for (let i = 1; i <= 16; i++) {
      const t = dist * i / 16;
      if (this.city.isInside(_p.copy(_c).addScaledVector(_o, t))) { dist = Math.max(NEAR * 0.7, t - dist / 16 - 0.2); break; }
    }
    _p.copy(_c).addScaledVector(_o, dist);
    const map = player.world.planetMap;
    if (map.active) _p.y = Math.max(_p.y, map.heightAt(_p.x, _p.z) + 0.3);
    else if (_p.y < 9000 && Math.max(Math.abs(_p.x), Math.abs(_p.z)) < WORLD.terrainSize / 2) _p.y = Math.max(_p.y, groundHeight(_p.x, _p.z) + 0.25);
    _q.copy(camera.quaternion);
    camera.position.copy(_p);
    camera.up.set(0, 1, 0);
    camera.lookAt(_c);
    camera.quaternion.slerpQuaternions(_q, camera.quaternion.clone(), e);
    camera.fov += (FOV - camera.fov) * e;
    camera.near = Math.min(camera.near, Math.max(0.06, dist * 0.08));
    camera.updateProjectionMatrix();
    if (player.model?.cape) player.model.cape.camDist = dist;
    // Конус звука и линии скорости нарисованы для камеры за спиной: сбоку они только застилают героя
    const fx = player.world.effects;
    fx.cone.visible = fx.lines.visible = false;
  }
}
