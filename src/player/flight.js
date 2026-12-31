import * as THREE from 'three';
import { WORLD, SPACE } from '../config.js';
import { clamp, damp, lerp, smoothstep } from '../utils.js';

// Ощущение полёта. Глаз и ухо привыкают ко всему постоянному: пока угол обзора, ветер и дистанция камеры
// зависели только от скорости, через пару секунд на ровной скорости на экране не менялось ничего.
// Здесь всё отвечает на изменения — разгон, торможение, вираж, порыв, близкую стену и землю:
//   • камера (camera.js читает fov, dist, side, up, roll): герой крупно, на рывке уходит вперёд, камера его догоняет;
//   • воздух — клочья и струи стоят в мире, а не приклеены к экрану: в вираже идут наискось;
//   • тело — крен, ноги отстают в повороте, порывы качают героя, а не камеру;
//   • звук ветра (audio.js, soundscape.js) — тише на ровном ходу, поднимается на рывке и у стен;
//   • низко над водой и землёй — стена брызг и пыли по бокам.
// Скорости, разгон и управление (player.fly, config.js) не меняются. Включается в настройках («Полёт: новый»), работает во всех режимах; выключен — полёт прежний.
// Когда героем управляет сцена или удар (P.driven), новое молчит, а камера отпускает кадр плавно.

const SPRAY = 1300;              // клоков в стене брызг и пыли
const WISPS = 520, BOX = new THREE.Vector3(150, 80, 150);
const TRAIL = 26;                // точек в струе за ступнями
const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3(), _r = new THREE.Vector3(), _a = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _w = new THREE.Vector3();
const _segs = [];

// Пружина: догоняет цель с перелётом
function spring(o, goal, w, z, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
  for (let i = 0; i < n; i++) { o.v += (w * w * (goal - o.x) - 2 * z * w * o.v) * h; o.x += o.v * h; }
  if (!Number.isFinite(o.x) || !Number.isFinite(o.v)) { o.x = goal; o.v = 0; }
  return o.x;
}
// Плавный «шум» 0-го порядка: сумма несоизмеримых синусов, −1..1
const drift = (t, s) => (Math.sin(t * 0.37 + s) + 0.6 * Math.sin(t * 0.83 + s * 2.3) + 0.35 * Math.sin(t * 1.71 + s * 4.1)) / 1.95;

export class FlightFeel {
  constructor(scene, world, player, camera, env) {
    Object.assign(this, { scene, world, player, camera, env });
    this.want = false;     // настройка «Полёт» (main.js, setFlight)
    this.live = false;     // действует в этом кадре: выбран, и герой летит сам
    this.t = 0;
    this.prevV = new THREE.Vector3();
    this.sway = new THREE.Vector3();    // порыв сдвигает тело (м), камера стоит
    this.reset();
    this.buildWake();
    this.buildAir();
    this.buildTrails();
  }
  reset() {
    this.k = 0;            // 0 — кадр земли и зависания, 1 — кадр полёта
    this.acc = 0;          // разгон (+) и торможение (−), −1..1
    this.turn = 0;         // вираж: + вправо
    this.pitch = 0;        // задирает нос (+) или клюёт (−)
    this.near = 0;         // стена рядом 0..1
    this.low = 0;          // земля рядом 0..1
    this.gust = 0; this.gustT = 2; this.gustA = 0; this.gustL = 1; this.gustAt = -1; this.gustS = 1;
    this.pull = { x: 0, v: 0 };
    this.legX = { x: 0, v: 0 }; this.legY = { x: 0, v: 0 };
    this.fov = 70; this.dist = 5.5; this.side = 0.55; this.up = 0; this.roll = 0; this.swayRoll = 0;
    this.pulse = 0;
    this.sway.set(0, 0, 0);
    this.was = false; this.hadV = false;
  }

  // Новая игра: с чистого листа, без перехода
  stop() { this.release(); this.reset(); }
  // Героя забрала сцена (или выбран прежний полёт): воздух, след, ветер — сразу прочь
  release() {
    this.live = this.hadV = false;
    this.air.visible = this.wakeMesh.visible = this.trailMesh.visible = false;
    this.wakeK = 0;
    for (const t of this.trails) t.clear();
    if (this.world.audio) this.world.audio.windMod = null;
  }

  // ---------------------------------------------------------------- кадр: после хода героя, до камеры
  update(dt, input, camDir, { planet, region }) {
    const P = this.player;
    if (!(dt > 0)) return;
    if (!this.want || P.driven || P.captured) {
      if (this.live) this.release();
      // Кадр и сдвиг тела уходят плавно: иначе в начале удара картинка дёргалась бы
      if (this.k > 0) {
        this.k = damp(this.k, 0, 6, dt);
        this.sway.multiplyScalar(Math.exp(-dt * 10));
        if (this.k < 0.01) this.reset();
      }
      return;
    }
    this.live = true;
    this.t += dt;
    const speed = P.vel.length(), flying = !P.grounded && !P.slamming && !P.falling;
    const spaceK = planet ? 0 : region !== 'sol' ? 1 : smoothstep(SPACE.atmosphere, SPACE.spaceAlt, P.pos.y);
    this.airK = planet || region !== 'sol' ? 0 : 1 - smoothstep(8000, 14000, P.pos.y);

    // ---- что изменилось за кадр
    if (!this.hadV) { this.prevV.copy(P.vel); this.hadV = true; }
    _d.copy(speed > 1 ? P.vel : camDir).normalize();
    _r.crossVectors(_d, UP);
    if (_r.lengthSq() < 1e-4) _r.crossVectors(camDir, UP);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _a.subVectors(P.vel, this.prevV).divideScalar(dt);
    this.prevV.copy(P.vel);
    // Разгон: и 150 м/с², и миллионы (W + Shift + F) должны читаться — насыщение, а не доля
    const along = _a.dot(_d), rel = Math.abs(along) / (110 + 0.35 * speed);
    let acc = Math.sign(along) * (1 - Math.exp(-rel * 1.15));
    acc *= flying ? lerp(0.3, 1, smoothstep(75, 240, Math.max(speed, along < 0 ? this.wasSpeed || 0 : 0))) : 0;
    this.wasSpeed = damp(this.wasSpeed || 0, speed, speed > (this.wasSpeed || 0) ? 30 : 2.5, dt);
    this.acc = damp(this.acc, acc, Math.abs(acc) > Math.abs(this.acc) ? 14 : 3.2, dt);
    // Вираж: как быстро повёрнут путь, плюс насколько взгляд ушёл вбок (на огромной скорости дуга широкая, а тело уже тянет)
    const lead = speed > 20 ? clamp(camDir.dot(_r), -1, 1) * (input.moveZ > 0 ? 1 : 0) : 0;
    const w = this.turnRate = speed > 12 ? _a.dot(_r) / speed : 0;
    const turn = flying ? clamp(Math.tanh(w * 0.85) * 0.8 + lead * 0.75 + input.moveX * 0.22, -1, 1) * smoothstep(15, 60, speed) : 0;
    this.turn = damp(this.turn, turn, 5, dt);
    const rise = speed > 12 ? _w.crossVectors(_r, _d).dot(_a) / speed : 0;
    this.pitch = damp(this.pitch, flying ? Math.tanh(rise * 0.9) : 0, 5, dt);

    // ---- земля и стены рядом
    const alt = P.pos.y - Math.max(P.groundY, planet ? -1e9 : WORLD.waterLevel);
    this.low = damp(this.low, flying ? (1 - smoothstep(6, 60, alt)) * smoothstep(-1.2, 0.2, alt) * smoothstep(50, 200, speed) : 0, 5, dt);
    this.findWalls(dt, speed, planet || region !== 'sol');
    this.gusts(dt, flying ? smoothstep(60, 300, speed) * this.airK : 0);

    // ---- камера
    const goal = flying && !P.charge ? smoothstep(14, 48, speed) : 0;
    this.k = damp(this.k, goal, goal > this.k ? 2.6 : 2.0, dt);
    if (goal > 0.99 && this.k > 0.995) this.k = 1;
    // Пик скорости Shift — герой рвётся от камеры, она догоняет; торможение — он налетает на неё
    spring(this.pull, this.acc > 0 ? 3.4 * this.acc : 1.7 * this.acc, 5.2, 0.62, dt);
    this.pulse *= Math.exp(-dt * 4);
    const t = this.t, fast = smoothstep(150, 900, speed), dive = clamp(-_d.y, 0, 1), climb = clamp(_d.y, 0, 1);
    const steady = 1 - Math.min(1, Math.abs(this.acc) * 1.4 + Math.abs(this.turn));
    // На ровном ходу камера медленно обходит героя: ракурс живёт, но не трясётся
    const roam = (0.35 + 0.65 * steady) * lerp(0.45, 1, fast);
    this.dist = Math.max(2.9, lerp(4.7, 4.25, fast) + this.pull.x + 0.45 * drift(t * 0.8, 1.7) * roam + 0.5 * climb - 0.5 * dive * fast);
    this.side = 0.5 + 1.0 * drift(t * 0.62, 0.4) * roam - 0.85 * this.turn;
    this.up = lerp(1.3, 1.15, fast) + 0.42 * drift(t * 0.7, 3.1) * roam + 0.35 * dive - 0.3 * climb - 0.25 * this.low;
    // Угол обзора: своя ступень на каждой скорости, а главное — толчок на разгоне
    const gear = speed > 900 ? Math.log10(speed / 900) * 4.5 : 0;
    const wide = lerp(67, 77, smoothstep(70, 900, speed)) + Math.min(14, gear) + 5 * this.low + 3 * dive * fast;
    this.fov = clamp(wide + (this.acc > 0 ? 13 : 8) * this.acc + 2.5 * this.near + 3 * this.pulse, 56, 102);
    // Горизонт заваливается в вираже; на прямой — едва заметно дышит
    this.roll = damp(this.roll, -0.34 * this.turn + 0.022 * drift(t * 0.9, 5.2) * roam * (1 - 0.5 * spaceK), 6, dt);
    // Насколько картинку «тянет» к краям (радиальный смаз и виньетка в main.js)
    this.rush = clamp(0.35 + 0.95 * Math.max(0, this.acc) + 0.3 * this.near + 0.25 * this.low, 0, 1.25);

    // ---- тело: ноги отстают в повороте и на рывке по вертикали
    spring(this.legX, this.turn * 0.24, 7, 0.5, dt);
    spring(this.legY, clamp(this.pitch * 0.3, -0.25, 0.3), 7, 0.5, dt);

    // ---- рывок с Shift: воздух хлопает за спиной, у земли — кольцо пыли или воды
    if (P.boosting && !this.was && this.airK > 0.3) this.kick(alt);
    this.was = P.boosting;

    // ---- звук
    const A = this.world.audio;
    if (A) {
      const m = A.windMod ||= { g: 1, f: 1 };
      const up = Math.max(0, this.acc), dn = Math.max(0, -this.acc);
      m.g = clamp(0.52 + 0.75 * up + 0.55 * this.gust + 0.4 * this.near + 0.35 * this.low + 0.3 * Math.abs(this.turn) - 0.35 * dn + 0.1 * drift(t * 2.6, 0), 0.1, 1.9);
      m.f = clamp(0.8 + 0.55 * up + 0.5 * this.gust + 0.35 * this.near + 0.3 * Math.abs(this.turn) - 0.3 * dn, 0.4, 2);
    }

    this.wake(dt, flying && !planet && region === 'sol', speed, alt);
    this.updateAir(dt, speed);
    this.updateTrails(dt, flying ? smoothstep(150, 320, speed) * this.airK * smoothstep(0.3, 0.75, Math.abs(this.turn) + 0.8 * Math.abs(this.pitch) + 0.55 * Math.max(0, this.acc)) : 0);
  }

  // Порыв раз в несколько секунд: качает тело (крен и сдвиг), сгущает воздух, поднимает ветер
  gusts(dt, k) {
    this.gustT -= dt * (0.3 + 0.7 * k);
    if (this.gustT <= 0 && k > 0.1) {
      this.gustT = 2.2 + Math.random() * 4.2;
      this.gustL = 0.55 + Math.random() * 0.7;
      this.gustA = 0.45 + Math.random() * 0.55;
      this.gustAt = 0;
      this.gustS = Math.random() < 0.5 ? -1 : 1;
      this.gustY = Math.random() * 2 - 1;
    }
    let g = 0;
    if (this.gustAt >= 0) {
      this.gustAt += dt;
      const u = this.gustAt / this.gustL;
      if (u >= 1) this.gustAt = -1; else g = Math.sin(Math.PI * Math.pow(u, 0.6)) * this.gustA;
    }
    this.gust = g * k;
    const t = this.t, m = k * 0.05;
    this.swayRoll = damp(this.swayRoll, this.gustS * this.gust * 0.3 + 0.04 * k * Math.sin(t * 3.1), 9, dt);
    // Сдвиг — в осях полёта, в мир переводит герой (player.updateOrientation)
    this.sway.x = damp(this.sway.x, this.gustS * this.gust * 0.3 + m * Math.sin(t * 2.3), 8, dt);
    this.sway.y = damp(this.sway.y, (this.gustY || 0) * this.gust * 0.24 + m * Math.sin(t * 1.7 + 1), 8, dt);
  }

  // Ближайшая стена: чем ближе и быстрее, тем шире кадр и громче воздух. Раз в два кадра
  findWalls(dt, speed, off) {
    const P = this.player, city = this.world.city;
    this.skip = !this.skip;
    if (this.skip) {
      let best = 1e9;
      if (!off && speed > 60 && P.pos.y < 700 && !P.grounded) {
        const c = _p.copy(P.pos); c.y += 1;
        city.sphereQuery(c, 45, _segs);
        for (const s of _segs) { const d = city.closestPoint(s, c, _s).distanceTo(c); if (d < best) best = d; }
      }
      const g = (1 - smoothstep(6, 42, best)) * smoothstep(60, 260, speed);
      // Стена проскочила мимо — короткий толчок угла
      if (this.nearGoal > 0.45 && g < this.nearGoal - 0.25) this.pulse = Math.max(this.pulse, this.nearGoal);
      this.nearGoal = g;
    }
    this.near = damp(this.near, this.nearGoal || 0, (this.nearGoal || 0) > this.near ? 16 : 5, dt);
  }

  kick(alt) {
    const W = this.world, P = this.player;
    this.pull.v -= 7;          // миг перед рывком камера прижимается к спине
    W.audio?.noiseBurst?.({ dur: 0.95, freq: 170, sweepTo: 1500, type: 'bandpass', q: 0.7, gain: 0.34, attack: 0.42 });
    W.audio?.noiseBurst?.({ dur: 0.7, freq: 220, gain: 0.4, attack: 0.3, brown: true });
    if (alt < 26) {
      const k = 1 - alt / 26, sea = this.overWater(), y = sea ? WORLD.waterLevel : P.groundY;
      W.dust.burst(_p.set(P.pos.x, y + 0.6, P.pos.z), Math.round(16 + 26 * k), { size: [3, 7 + 5 * k], speed: 26 + 20 * k, life: [0.7, 1.8], flat: true, color: sea ? 0xe9f3f6 : undefined });
    }
  }

  // Река и море: дно ниже уровня воды
  overWater() { return this.player.groundY < WORLD.waterLevel - 0.25; }

  // Низко над водой и землёй: давление воздуха поднимает стены брызг и пыли по обе стороны.
  // Считает видеокарта в осях героя: поток рождается чуть впереди него и уходит назад мимо камеры.
  // Обычные частицы не годятся — воздух тормозит их, и на сверхзвуке они за камерой уже в следующем кадре
  buildWake() {
    const g = new THREE.InstancedBufferGeometry(), r = new Float32Array(SPRAY * 4);
    for (let i = 0; i < r.length; i++) r[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4));
    g.instanceCount = SPRAY;
    this.wakeU = { uC: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0, 0, 1) }, uK: { value: 0 }, uFlow: { value: 0 }, uSea: { value: 1 }, uLen: { value: 40 }, uBend: { value: 0 }, uCol: { value: new THREE.Color() } };
    this.wakeMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.wakeU,
      vertexShader: /* glsl */`
        in vec4 aR; uniform vec3 uC, uDir; uniform float uK, uFlow, uSea, uLen, uBend; out vec2 vP; out float vA; out float vS;
        void main() {
          float r2 = fract(aR.w * 37.0), r3 = fract(aR.w * 113.0), s = aR.x < 0.5 ? -1.0 : 1.0;
          float u = fract(aR.y + uFlow * (0.8 + 0.4 * r2)), back = u * uLen - 11.0;
          vec3 side = vec3(-uDir.z, 0.0, uDir.x);
          // Дуга струи: взлетает и опадает по длине следа, веером наружу
          float top = (0.35 + 0.65 * aR.z) * mix(4.5, 9.5, uSea) * (0.35 + 0.65 * uK);
          float q = pow(u, 0.5), h = top * 4.0 * q * (1.0 - q);
          float off = 1.9 + 1.3 * r3 + u * (4.0 + 13.0 * r2);
          vec3 p = uC - uDir * back + side * (s * off + uBend * back * back) + vec3(0.0, h, 0.0);
          vec3 to = cameraPosition - p; float dist = max(length(to), 0.01); to /= dist;
          vec3 ax = normalize(uDir - vec3(0.0, 0.35 * (1.0 - 2.0 * u), 0.0)), w = normalize(cross(ax, to) + 1e-4);
          float sz = mix(0.12, 0.75, u) * (0.5 + 1.0 * r3), len = sz * mix(6.0, 3.0, u);
          vA = uK * smoothstep(0.0, 0.05, u) * (1.0 - u) * smoothstep(2.0, 8.0, dist) * mix(0.14, 0.5, uSea);
          vP = position.xy; vS = aR.w * 50.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + ax * position.y * len + w * position.x * sz, 1.0);
        }`,
      fragmentShader: /* glsl */`
        in vec2 vP; in float vA, vS; out vec4 o; uniform vec3 uCol;
        void main() {
          float d = dot(vP, vP);
          // Рваный клок: край неровный, внутри — прожилки
          float n = 0.5 + 0.25 * sin(vP.x * 7.0 + vS) + 0.25 * sin(vP.y * 5.0 + vP.x * 4.0 - vS * 1.7);
          float a = vA * smoothstep(1.0, 0.1, d + 0.45 * n);
          if (!(a > 0.003)) discard;
          o = vec4(uCol, min(a, 1.0));
        }`,
    }));
    this.wakeMesh.frustumCulled = false; this.wakeMesh.matrixAutoUpdate = false; this.wakeMesh.visible = false; this.wakeMesh.renderOrder = 6;
    this.scene.add(this.wakeMesh);
    this.wakeK = 0; this.bend = 0;
  }
  wake(dt, ok, speed, alt) {
    const P = this.player, u = this.wakeU, night = this.env.night || 0;
    this.wakeK = damp(this.wakeK, ok ? (1 - smoothstep(5, 32, alt)) * smoothstep(-1.2, 0.2, alt) * smoothstep(55, 240, speed) : 0, 7, dt);
    this.wakeMesh.visible = this.wakeK > 0.02;
    if (!this.wakeMesh.visible) return;
    const sea = this.overWater();
    if (speed > 20) {
      _w.copy(P.vel).setY(0);
      if (_w.lengthSq() > 1) u.uDir.value.copy(_w).normalize();
    }
    u.uC.value.set(P.pos.x, (sea ? WORLD.waterLevel : P.groundY) + 0.1, P.pos.z);
    u.uK.value = this.wakeK;
    u.uSea.value = damp(u.uSea.value, sea ? 1 : 0, 10, dt);
    u.uLen.value = lerp(26, 60, smoothstep(100, 900, speed));
    // Поток назад медленнее героя (воздух тащит брызги за ним), иначе глаз видит только мельтешение
    u.uFlow.value = (u.uFlow.value + dt * Math.min(260, 20 + speed * 0.3) / u.uLen.value) % 4096;
    this.bend = damp(this.bend, clamp(this.turnRate / Math.max(speed, 60) * 0.5, -0.02, 0.02), 6, dt);
    u.uBend.value = this.bend;
    const day = 1 - 0.8 * night, v = u.uSea.value;
    u.uCol.value.setRGB(lerp(0.52, 0.9, v) * day, lerp(0.46, 0.94, v) * day, lerp(0.38, 0.97, v) * day);
  }

  // ---------------------------------------------------------------- воздух
  // Струи и клочья дымки стоят в мире (коробка вокруг камеры замкнута сама на себя), всё считает видеокарта
  buildAir() {
    const g = new THREE.InstancedBufferGeometry(), r = new Float32Array(WISPS * 4);
    for (let i = 0; i < r.length; i++) r[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4));
    g.instanceCount = WISPS;
    this.airU = { uBox: { value: BOX }, uVel: { value: new THREE.Vector3() }, uK: { value: 0 }, uPx: { value: 0.001 }, uCol: { value: new THREE.Color() }, uTime: { value: 0 } };
    this.air = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.airU,
      vertexShader: /* glsl */`
        in vec4 aR; uniform vec3 uBox, uVel; uniform float uK, uPx, uTime; out vec2 vP; out float vA;
        void main() {
          vec3 p = aR.xyz * uBox + vec3(uTime * 1.6, 0.0, uTime * 0.9);
          p = cameraPosition + mod(p - cameraPosition, uBox) - uBox * 0.5;
          vec3 to = cameraPosition - p; float dist = max(length(to), 0.01), sp = max(length(uVel), 0.01);
          vec3 ax = uVel / sp, side = normalize(cross(ax, to / dist) + 1e-4);
          // Каждая шестая — мягкий клок дымки, остальные — тонкие струи
          float puff = step(aR.w, 0.17);
          float len = mix(clamp(sp * 0.0065, 0.15, 6.5), clamp(sp * 0.005, 0.8, 5.0), puff) * (0.55 + 0.9 * fract(aR.w * 57.0));
          float w = mix(max(0.011, dist * uPx * 0.75), 0.35 + 0.8 * fract(aR.w * 91.0), puff);
          // Воздух неровный: полосы дымки по 200–700 м, герой влетает в них и вылетает
          float q = sin(p.x * 0.0123 + 1.3 * sin(p.z * 0.0071)) + sin(p.z * 0.0157 + 1.7 * sin(p.y * 0.021 + p.x * 0.004));
          float patchK = mix(0.3, 1.0, smoothstep(-0.5, 1.2, q));
          float edge = 1.0 - smoothstep(uBox.x * 0.3, uBox.x * 0.48, dist);
          vA = uK * patchK * edge * smoothstep(2.6, 9.0, dist) * mix(0.9 * min(1.0, 0.02 / w + 0.4), 0.085, puff);
          vP = position.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + ax * position.y * len + side * position.x * w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        in vec2 vP; in float vA; out vec4 o; uniform vec3 uCol;
        void main() {
          float a = vA * max(1.0 - vP.x * vP.x, 0.0) * max(1.0 - vP.y * vP.y, 0.0);
          if (!(a > 0.002)) discard;
          o = vec4(uCol, min(a, 1.0));
        }`,
    }));
    this.air.frustumCulled = false; this.air.matrixAutoUpdate = false; this.air.visible = false; this.air.renderOrder = 7;
    this.scene.add(this.air);
  }
  updateAir(dt, speed) {
    const u = this.airU, env = this.env;
    const k = smoothstep(35, 220, speed) * this.airK * clamp(0.6 + 0.75 * Math.max(0, this.acc) + 0.6 * this.gust + 0.25 * Math.abs(this.turn) + 0.3 * this.near, 0, 1.5);
    this.air.visible = k > 0.02;
    if (!this.air.visible) return;
    u.uK.value = k;
    u.uTime.value = this.t % 3600;
    // Не быстрее 1500 м/с: выше струи и так сливаются
    u.uVel.value.copy(this.player.vel).clampLength(0, 1500);
    u.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / Math.max(1, this.height || 720);
    u.uCol.value.copy(env.baseFog).multiplyScalar(1.35).addScalar(0.05 + 0.2 * (1 - (env.night || 0)));
  }

  // ---------------------------------------------------------------- струи пара за ступнями
  // Рвутся в крутом вираже и на рывке: видно, что поворот стоит силы
  buildTrails() {
    const g = new THREE.BufferGeometry(), nV = TRAIL * 2 * 2;
    this.tPos = new Float32Array(nV * 3); this.tA = new Float32Array(nV);
    g.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.tA, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let s = 0; s < 2; s++) for (let i = 0; i < TRAIL - 1; i++) { const o = (s * TRAIL + i) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    g.setIndex(idx);
    this.trailMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uCol: this.airU.uCol },
      vertexShader: 'attribute float aA; varying float vA, vE; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vE = mod(float(gl_VertexID), 2.0) * 2.0 - 1.0; vA = aA * smoothstep(1.2, 4.5, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uCol; varying float vA, vE; void main() { float e = 1.0 - vE * vE, a = vA * e * e; if (!(a > 0.003)) discard; gl_FragColor = vec4(uCol, min(a, 1.0)); }',
    }));
    this.trailMesh.frustumCulled = false; this.trailMesh.visible = false; this.trailMesh.renderOrder = 7;
    this.scene.add(this.trailMesh);
    this.trails = [0, 1].map(() => {
      const pts = Array.from({ length: TRAIL }, () => ({ p: new THREE.Vector3(), k: 0, t: 0 }));
      return { pts, n: 0, clear() { this.n = 0; for (const q of pts) q.k = 0; } };
    });
  }
  updateTrails(dt, k) {
    const sk = this.player.model.skinned, M = this.trailMesh, cam = this.camera.position;
    if (!sk) return;
    let any = k > 0.02;
    for (const T of this.trails) for (let i = 0; i < T.n; i++) { T.pts[i].t += dt; if (T.pts[i].k * (1 - T.pts[i].t / 0.55) > 0.01) any = true; }
    M.visible = any;
    if (!any) { for (const T of this.trails) T.n = 0; return; }
    M.position.copy(this.player.pos);
    this.trails.forEach((T, s) => {
      const last = T.pts.pop();
      sk.bone(s ? 'RightToeBase' : 'LeftToeBase').getWorldPosition(last.p);
      last.k = k; last.t = 0;
      T.pts.unshift(last);
      T.n = Math.min(TRAIL, T.n + 1);
      for (let i = 0; i < TRAIL; i++) {
        const q = T.pts[Math.min(i, T.n - 1)], b = T.pts[Math.min(i + 1, T.n - 1)], a = T.pts[Math.max(0, Math.min(i, T.n - 1) - 1)], o = (s * TRAIL + i) * 2;
        _a.subVectors(a.p, b.p); _w.subVectors(cam, q.p); _s.crossVectors(_a, _w);
        const l = _s.length(), age = clamp(q.t / 0.55, 0, 1), wd = 0.03 + 0.2 * age;
        if (l > 1e-5) _s.multiplyScalar(wd / l); else _s.set(0, 0, 0);
        _p.subVectors(q.p, M.position);
        this.tPos[o * 3] = _p.x + _s.x; this.tPos[o * 3 + 1] = _p.y + _s.y; this.tPos[o * 3 + 2] = _p.z + _s.z;
        this.tPos[o * 3 + 3] = _p.x - _s.x; this.tPos[o * 3 + 4] = _p.y - _s.y; this.tPos[o * 3 + 5] = _p.z - _s.z;
        this.tA[o] = this.tA[o + 1] = i < T.n - 1 ? q.k * (1 - age) * (1 - age) * 0.34 : 0;
      }
    });
    M.geometry.attributes.position.needsUpdate = M.geometry.attributes.aA.needsUpdate = true;
  }
}
