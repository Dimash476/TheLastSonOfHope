import * as THREE from 'three';
import { damp, smoothstep, clamp } from './utils.js';
import { BODIES } from './world/bodies.js';
import { HI, groundHeight } from './world/layout.js';
import { WORLD } from './config.js';

const _b = new THREE.Vector3();
const _f = new THREE.Vector3();
const TURN_MAX = 4.5;   // рад/с: быстрее камера сама к цели не поворачивает

// Камера от третьего лица: вращение мышью, отдаление и FOV растут со скоростью,
// не проваливается в здания, под землю и под поверхность Луны и планет.
export class ThirdPersonCamera {
  constructor(camera) {
    this.camera = camera;
    this.yaw = Math.PI;      // смотрим на +Z... затем повернём в сторону центра
    this.pitch = -0.15;
    this.sensitivity = 0.0022;
    this.dist = 6;
    this.lag = new THREE.Vector3();
    this.direction = new THREE.Vector3(0, 0, -1);
    this.fov = camera.fov;
    this.focus = null;   // { pos, k, rate, dist, side, lift, fov } — камера поворачивается к цели, подходит к плечу и сужает угол
    this.shot = null;    // { pos, look, fov } — готовый кадр кинематографической сцены
    this.flight = null;  // FlightFeel (player/flight.js): кадр полёта — дистанция, сдвиг, угол и крен отвечают на разгон и вираж
    this.gap = 0;        // насколько стена придвинула камеру (в кадре полёта)
  }

  update(dt, input, player, city, shake) {
    this.yaw -= input.lookDX * this.sensitivity;
    this.pitch = clamp(this.pitch - input.lookDY * this.sensitivity, -1.45, 1.45);

    // Цель в кадре: поворачиваем к ней поверх мыши; k — насколько сильно
    const F = this.focus, fk = F ? F.k : 0;
    if (fk > 0.001) {
      _f.copy(F.pos).sub(player.pos);
      _f.y -= 1.5;
      const tYaw = Math.atan2(-_f.x, -_f.z), tPitch = Math.atan2(_f.y, Math.hypot(_f.x, _f.z));
      let dy = tYaw - this.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const r = (1 - Math.exp(-(F.rate ?? 9) * dt)) * fk;
      // Доворот к цели плавный: даже если она за спиной, не быстрее TURN_MAX, чтобы экран не дёргало
      const lim = TURN_MAX * dt;
      this.yaw += clamp(dy * r, -lim, lim);
      this.pitch = clamp(this.pitch + clamp((tPitch - this.pitch) * r, -lim, lim), -1.45, 1.45);
    }

    const cp = Math.cos(this.pitch);
    this.direction.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    const speed = player.vel.length();
    const k = smoothstep(40, 800, speed);
    // Кадр полёта (настройка «Полёт»): w — его вес, old — доля прежней камеры от скорости. Прежний полёт: w = 0, old = 1.
    // Героя забрала сцена — live снят, а k ещё гаснет: кадр переходит к прежнему без рывка
    const FL = this.flight && (this.flight.live || this.flight.k > 0) && !this.shot ? this.flight : null, w = FL ? FL.k * (1 - fk) : 0;
    const old = FL?.live ? 0 : 1;
    const distGoal = 5.5 + k * 7 * old;
    this.dist = damp(this.dist, F ? distGoal + ((F.dist ?? distGoal) - distGoal) * fk : distGoal, F && fk > 0.3 ? 8 : 3, dt);

    // Камера чуть отстаёт на большой скорости — ощущение рывка
    const lagTarget = player.vel.clone().multiplyScalar(-0.006);
    if (lagTarget.length() > 5) lagTarget.setLength(5);
    lagTarget.multiplyScalar((1 - fk) * old);
    this.lag.x = damp(this.lag.x, lagTarget.x, 4, dt);
    this.lag.y = damp(this.lag.y, lagTarget.y, 4, dt);
    this.lag.z = damp(this.lag.z, lagTarget.z, 4, dt);

    const target = player.pos.clone().add(new THREE.Vector3(0, 1.5 - 0.5 * w + (F?.lift ?? 0) * fk, 0));
    const right = new THREE.Vector3(-this.direction.z, 0, this.direction.x).normalize();
    let side = 0.55 + ((F?.side ?? 0.55) - 0.55) * fk; // камера чуть через правое плечо
    if (w > 0) {
      // Полёт: камера выше спины и вбок — тело видно целиком, а не одни ступни; прицел остаётся в центре
      side += (FL.side - side) * w;
      _f.copy(target).addScaledVector(right, side).addScaledVector(_b.crossVectors(right, this.direction), FL.up * w);
      if (!city.isInside(_f)) target.copy(_f);
    } else target.addScaledVector(right, side);
    const dist = this.dist + ((FL ? FL.dist : 0) - this.dist) * w;

    // Не заходим внутрь зданий: идём от персонажа к камере и останавливаемся перед стеной
    let d = dist;
    const p = new THREE.Vector3();
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * dist;
      p.copy(target).addScaledVector(this.direction, -t);
      if (city.isInside(p)) { d = Math.max(0.8, t - 0.6); break; }
    }

    // К стене приближаемся сразу (чтобы не заглядывать внутрь), отдаляемся плавно
    if (FL && this.curDist !== undefined) {
      // В полёте сглаживаем только сам отъезд от стены: рывок и торможение должны читаться сразу
      const g = dist - d;
      this.gap = g > this.gap ? g : damp(this.gap, g, 3, dt);
      this.curDist = Math.max(0.8, dist - this.gap);
    } else {
      this.curDist = this.curDist === undefined ? d : (d < this.curDist ? d : damp(this.curDist, d, 3, dt));
      this.gap = 0;
    }
    const pos = target.clone().addScaledVector(this.direction, -this.curDist).add(this.lag);
    pos.y = Math.max(pos.y, 0.4);
    const map = player.world.planetMap;
    if (map.active) pos.y = Math.max(pos.y, map.heightAt(pos.x, pos.z) + 0.8);
    else {
      for (const b of BODIES) {
        _b.subVectors(pos, b.c);
        const l = _b.length();
        if (l < b.r + 0.4) pos.copy(b.c).addScaledVector(_b, (b.r + 0.4) / l);
      }
    }
    // Новый рельеф (gfx/terrain.js) неровный: на склоне камера не должна уходить под землю
    if (HI.fn && !map.active && pos.y < 9000 && Math.max(Math.abs(pos.x), Math.abs(pos.z)) < WORLD.terrainSize / 2) pos.y = Math.max(pos.y, groundHeight(pos.x, pos.z) + 0.7);
    pos.add(shake);
    this.camera.position.copy(pos);
    this.camera.lookAt(pos.clone().add(this.direction));

    if (w > 0 && FL.roll) this.camera.rotateZ(FL.roll * w);

    let fovTarget = 70 + ((FL ? (FL.fov - 70) * w : 0) + 28 * k * old * (1 - w)) * (1 - 0.5 * fk);
    if (F?.fov) fovTarget += (F.fov - fovTarget) * fk;
    this.baseFov = damp(this.baseFov ?? 70, fovTarget, F?.fov ? 9 : 4 + 14 * w, dt);
    // extraFov — толчки от ударов и «прицеливание» при зарядке
    this.camera.fov = this.baseFov + (this.extraFov || 0);
    // От первого лица (выбор — в настройках): глаза героя, взгляд — мышью. Голову срезает ближняя плоскость, плащ прячем.
    // Сцены Вторжения всё равно снимаются своим кадром
    const first = this.first && !this.shot;
    player.firstPerson = first;
    // Кадр сцены «глазами героя» (shot.eyes): голова и плащ так же убраны
    const hide = first || !!this.shot?.eyes;
    const cape = player.model?.cape?.mesh;
    if (cape) {
      cape.visible = !hide && !player.noCape;
      player.model.cape.camDist = this.camera.position.distanceTo(player.pos);
    }
    // Руки в кадре ближе прежней ближней плоскости — от первого лица она ближе; голову сжимаем в точку, чтобы не лезла в кадр
    this.baseNear ??= this.camera.near;
    this.camera.near = hide ? 0.12 : this.baseNear;
    const head = player.model?.skinned?.bone('Head');
    if (head) head.scale.setScalar(hide ? 0.001 : 1);
    if (first) {
      if (head) head.getWorldPosition(_b).sub(player.pos);
      else _b.set(0, 1.6, 0);
      // Сглаживаем покачивание головы на бегу и в ударах
      if (!this.eye) this.eye = _b.clone();
      this.eye.x = damp(this.eye.x, _b.x, 18, dt);
      this.eye.y = damp(this.eye.y, _b.y, 18, dt);
      this.eye.z = damp(this.eye.z, _b.z, 18, dt);
      pos.copy(player.pos).add(this.eye).addScaledVector(this.direction, 0.12).add(shake);
      pos.y += 0.06;
      this.camera.position.copy(pos);
      this.camera.lookAt(pos.add(this.direction));
      if (w > 0 && FL.roll) this.camera.rotateZ(FL.roll * w * 0.8);
    } else this.eye = null;
    // Кинематографический кадр: камера стоит там, где задумано
    if (this.shot) {
      this.camera.position.copy(this.shot.pos);
      this.camera.lookAt(this.shot.look);
      if (this.shot.roll) this.camera.rotateZ(this.shot.roll);
      this.camera.fov = this.shot.fov ?? this.camera.fov;
    }
    this.camera.updateProjectionMatrix();
  }

  // Вернуть герою голову и плащ (фоторежим снимает со стороны)
  showBody(player) {
    player.firstPerson = false;
    if (player.model?.cape?.mesh) player.model.cape.mesh.visible = !player.noCape;
    player.model?.skinned?.bone('Head')?.scale.setScalar(1);
  }
}
