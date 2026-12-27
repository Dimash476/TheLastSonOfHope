import * as THREE from 'three';
import { clamp, lerp } from '../utils.js';

// Один режиссёр на весь бой. Кадр просят несколько: сцена (вступление, фазы, концовка), приём (рельсы в осях
// поединка), серия ЛКМ героя — и обычная камера за его спиной. Настоящий кадр ставит только он, а любой стык
// проходит без склейки: камера не прыгает, а за треть секунды облетает героя на новое место. Склейки — только
// в сценах, там их ставит режиссёр нарочно.

const UP = new THREE.Vector3(0, 1, 0);
const _r = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3(), _x = new THREE.Vector3();
const _q = new THREE.Quaternion();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Для серии ЛКМ (src/boss/chain.js) камера та же, только кадр она не ставит, а просит
export class CamDesk {
  constructor(real) { this.real = real; this.shot = null; }
  get direction() { return this.real.direction; }
  get yaw() { return this.real.yaw; }
  set yaw(v) { this.real.yaw = v; }
  get pitch() { return this.real.pitch; }
  set pitch(v) { this.real.pitch = v; }
  get focus() { return this.real.focus; }
  set focus(v) { this.real.focus = v; }
}

export class Director {
  constructor(fight, real) {
    this.F = fight;
    this.real = real;
    this.desk = new CamDesk(real);
    this.reset();
  }

  reset() {
    this.scene = null;       // кадр сцены { pos, look, fov, roll }
    this.rail = null;        // кадр приёма
    this.desk.shot = null;
    this.src = null;
    this.t = 1;
    this.T = 1;
    this.has = false;
    this.cutNow = false;
    this.wall = 1;
    this.off = { a: 0, b: 0, l: 0, y: 0, p: 0, r: 0, f: 0 };
    this.last = null;
    this.raw = null;
    this.kick = new THREE.Vector3();
  }

  // Следующий кадр — склейка, без облёта
  cut() { this.cutNow = true; }

  // Лёгкий толчок от удара: камеру отжимает по ходу удара и возвращает. Без тряски
  push(dir, k = 1) { this.kick.addScaledVector(dir, 0.16 * k).clampLength(0, 0.4); }

  update() {
    const s = this.scene || this.rail || this.desk.shot;
    this.real.shot = s;
    this.now = this.scene ? 'scene' : this.rail ? 'rail' : s ? 'chain' : 'free';
  }

  // Камера в углах вокруг героя: где стоит (a, b, l), куда смотрит (y, p), крен и угол кадра
  read(cam) {
    const h = this.F.heroC;
    _r.subVectors(cam.position, h);
    const l = Math.max(_r.length(), 0.05);
    _f.set(0, 0, -1).applyQuaternion(cam.quaternion);
    _x.set(1, 0, 0).applyQuaternion(cam.quaternion);
    // Крен: насколько ось X камеры ушла от горизонта
    const roll = Math.asin(clamp(_x.y / Math.max(0.05, Math.hypot(_f.x, _f.z)), -1, 1));
    return {
      a: Math.atan2(_r.x, _r.z), b: Math.asin(clamp(_r.y / l, -1, 1)), l: Math.log(l),
      y: Math.atan2(-_f.x, -_f.z), p: Math.asin(clamp(_f.y, -1, 1)), r: roll, f: cam.fov,
    };
  }

  write(cam, s) {
    const l = Math.exp(s.l), cb = Math.cos(s.b), cp = Math.cos(s.p);
    cam.position.copy(this.F.heroC).add(_r.set(Math.sin(s.a) * cb * l, Math.sin(s.b) * l, Math.cos(s.a) * cb * l));
    _f.set(-Math.sin(s.y) * cp, Math.sin(s.p), -Math.cos(s.y) * cp);
    cam.up.copy(UP);
    cam.lookAt(_t.copy(cam.position).add(_f));
    if (Math.abs(s.r) > 1e-4) cam.rotateZ(s.r);
    cam.fov = s.f;
  }

  // После обычной камеры (camRig.update): стык, стены, толчок
  after(rdt) {
    const F = this.F, cam = F.camera;
    if (!Number.isFinite(cam.position.x + cam.fov)) return;
    const raw = this.read(cam), P = this.raw, now = this.now;
    let jump = this.src !== now;
    // Скачок внутри того же источника (серия сменила ракурс): тоже облёт
    if (!jump && P && now !== 'free' && now !== 'scene') {
      const da = Math.abs(wrap(raw.y - P.y)) * Math.cos(raw.p) + Math.abs(raw.p - P.p), dp = Math.abs(wrap(raw.a - P.a)) * Math.cos(raw.b) + Math.abs(raw.b - P.b);
      jump = da > 0.32 || (dp > 0.5 && raw.l > 0.6) || Math.abs(raw.l - P.l) > 0.6;
    }
    const O = this.off;
    if (this.cutNow || !this.last) {
      this.t = this.T = 1;
      for (const k in O) O[k] = 0;
    } else if (jump) {
      const L = this.last;
      O.a = wrap(L.a - raw.a); O.b = L.b - raw.b; O.l = L.l - raw.l;
      O.y = wrap(L.y - raw.y); O.p = L.p - raw.p; O.r = L.r - raw.r; O.f = L.f - raw.f;
      // Облёт и взгляд идут в одну сторону, иначе герой уходит из кадра
      if (Math.abs(O.a) > 2 && Math.abs(O.y) > 2 && O.a * O.y < 0) O.y += O.a > 0 ? Math.PI * 2 : -Math.PI * 2;
      const big = Math.max(Math.abs(O.y), Math.abs(O.a) * 0.8, Math.abs(O.l) * 0.4);
      this.t = 0;
      this.T = (now === 'rail' ? clamp(0.18 + big * 0.14, 0.2, 0.5) : clamp(0.24 + big * 0.2, 0.26, 0.85)) * (now === 'free' ? 1.25 : 1) * (now === 'scene' || this.src === 'scene' ? 1.4 : 1);
    }
    this.src = now;
    this.raw = raw;
    this.cutNow = false;
    this.t = Math.min(this.T, this.t + rdt);
    const u = this.T > 0 ? this.t / this.T : 1, w = 1 - u * u * u * (u * (u * 6 - 15) + 10);
    const s = { a: raw.a + O.a * w, b: clamp(raw.b + O.b * w, -1.5, 1.5), l: raw.l + O.l * w, y: raw.y + O.y * w, p: clamp(raw.p + O.p * w, -1.5, 1.5), r: raw.r + O.r * w, f: raw.f + O.f * w };
    if (w > 1e-4) this.write(cam, s);
    this.last = s;
    if (now !== 'scene') {
      this.walls(cam, rdt);
      if (this.kick.lengthSq() > 1e-5) {
        cam.position.add(this.kick);
        this.kick.multiplyScalar(Math.exp(-11 * rdt));
      }
    }
    // Нигде не проваливаемся под землю
    if (cam.position.y < 900) {
      const gy = F.world.city.groundHeightAt(cam.position.x, cam.position.z, cam.position.y + 0.6) + 0.35;
      if (cam.position.y < gy) cam.position.y = gy;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  // Между героем и камерой стена: подъезжаем к герою, отъезжаем не спеша
  walls(cam, rdt) {
    // Удар домом снят от Гронна: герой далеко, и край площади между ними — не повод бросать кадр
    const F = this.F, city = F.world.city, h = F.duo.on && F.duo.m.maul ? F.gronn.c : F.heroC;
    let k = 1;
    if (Math.min(h.y, cam.position.y) < 700 && !city.isInside(h)) {
      for (let i = 2; i <= 12; i++) {
        if (city.isInside(_p.lerpVectors(h, cam.position, i / 12))) { k = Math.max(0.12, (i - 1.3) / 12); break; }
      }
    }
    this.wall = k < this.wall ? lerp(this.wall, k, 1 - Math.exp(-22 * rdt)) : lerp(this.wall, k, 1 - Math.exp(-3 * rdt));
    if (this.wall < 0.995) cam.position.lerpVectors(h, cam.position, this.wall);
  }
}
