import * as THREE from 'three';
import { U, CLOUD_SHADE_GLSL } from './shared.js';
import { CITY } from '../config.js';
import { HALF, PLANE_HALF, QUAY_X, cityD } from '../world/layout.js';

// Дождь, брызги и пылинки целиком на видеокарте: процессор не двигает ни одной капли — только сдвиг времени.
// Плюс объёмный свет: конусы под фонарями и у фар, ярче в дождь и ночью.

const DROPS = 22000, SPLASH = 2600, MOTES = 1400;
const BOX = new THREE.Vector3(64, 44, 64);

// Свет ближайшего фонаря в точке: фонари стоят по правилу (см. Props.createLamps), поэтому ищем их формулой, без списка
const LAMP_GLSL = /* glsl */`
  float lampAt(vec3 p) {
    const float B = ${CITY.block.toFixed(1)}, OFF = ${(CITY.road / 2 + 0.8 - 1.6).toFixed(2)}, HB = ${HALF.toFixed(1)};
    vec2 g = p.xz + HB, l = floor(g / B + 0.5) * B, q = g - l;      // до ближайших осей улиц
    vec2 s = floor(g / B) * B, f = g - s;
    vec2 a = min(abs(f - 33.0), abs(f - 66.0));
    float y = 7.4 - p.y;
    float d1 = length(vec3(a.x, abs(abs(q.y) - OFF), y)), d2 = length(vec3(a.y, abs(abs(q.x) - OFF), y));
    float d = min(d1, d2);
    return step(0.0, y) / (1.0 + 0.22 * d * d);
  }`;

export class Weather {
  constructor(scene) {
    const r = Math.random, seed = (n, k) => { const a = new Float32Array(n * k); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
    const quad = (n) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('aR', new THREE.InstancedBufferAttribute(seed(n, 4), 4));
      g.instanceCount = n;
      return g;
    };
    const add = (geo, u, vs, fs, additive, order) => {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide, uniforms: u, vertexShader: vs, fragmentShader: fs }));
      m.frustumCulled = false; m.visible = false; m.renderOrder = order; m.matrixAutoUpdate = false;
      scene.add(m);
      return m;
    };
    this.offs = [0, 0, 0, 0]; this.windX = 0; this.windZ = 0;
    const V3 = () => ({ value: new THREE.Vector3() }), C = () => ({ value: new THREE.Color() });
    const u = this.u = {
      uBox: { value: BOX }, uFall: { value: new THREE.Vector4() }, uDrift: { value: new THREE.Vector2() }, uRel: V3(), uRain: { value: 0 },
      uAmb: C(), uLamp: C(), uPx: { value: 0.001 }, uTime: { value: 0 }, uFlash: { value: 0 },
    };
    // ---- капли: полоски вдоль скорости относительно камеры — в полёте дождь летит навстречу
    this.rain = add(quad(DROPS), u, `
      in vec4 aR; uniform vec3 uBox, uRel; uniform vec4 uFall; uniform vec2 uDrift; uniform float uPx, uRain; out vec2 vP; out float vA; out float vL;
      ${LAMP_GLSL}
      void main() {
        float j = floor(aR.w * 4.0), fall = j < 1.0 ? uFall.x : j < 2.0 ? uFall.y : j < 3.0 ? uFall.z : uFall.w;
        vec3 p = aR.xyz * uBox + vec3(uDrift.x, -fall, uDrift.y);
        p = cameraPosition + mod(p - cameraPosition, uBox) - uBox * vec3(0.5, 0.42, 0.5);
        vec3 v = uRel * (1.0 + 0.22 * j); v.y -= j * 1.2;
        float len = clamp(length(v) * 0.021, 0.12, 5.0); vec3 ax = normalize(v);
        vec3 to = cameraPosition - p; float dist = length(to);
        vec3 side = normalize(cross(ax, to / dist) + 1e-5);
        float w = max(0.0022, dist * uPx * 0.62);
        vA = min(1.0, 0.0034 / w + 0.22) * smoothstep(0.3, 1.6, dist) * (1.0 - smoothstep(uBox.x * 0.34, uBox.x * 0.5, dist)) * step(aR.w * 0.999, 0.35 + uRain * 0.65) * step(0.1, p.y);
        vL = lampAt(p); vP = vec2(position.x, position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p - ax * position.y * len + side * position.x * w, 1.0);
      }`, `
      in vec2 vP; in float vA, vL; out vec4 o; uniform vec3 uAmb, uLamp;
      void main() {
        float a = vA * (1.0 - vP.x * vP.x * 0.7) * smoothstep(0.0, 0.25, vP.y) * smoothstep(1.0, 0.7, vP.y);
        o = vec4(uAmb + uLamp * vL, min(a * 0.46 * (1.0 + 1.6 * vL), 1.0));
      }`, false, 7);
    // ---- брызги на земле города: коронка живёт доли секунды и появляется в новом месте
    this.splash = add(quad(SPLASH), u, `
      in vec4 aR; uniform float uTime, uRain, uPx; out vec2 vP; out float vA, vL, vT;
      ${LAMP_GLSL}
      float h(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float per = 0.34 + 0.2 * aR.z, t = uTime / per + aR.w * 9.0, id = floor(t); vT = t - id;
        vec2 r = vec2(h(id * 12.989 + aR.x * 311.7), h(id * 78.233 + aR.y * 127.1)) * 46.0;
        vec2 xz = cameraPosition.xz + mod(r - cameraPosition.xz, 46.0) - 23.0;
        vec3 p = vec3(xz.x, 0.03, xz.y), to = cameraPosition - p; float dist = length(to);
        vec3 side = normalize(vec3(to.z, 0.0, -to.x)); float s = mix(0.025, 0.07, sqrt(vT)) * (0.6 + 0.8 * aR.z);
        s = max(s, dist * uPx * 1.6);
        vA = (1.0 - vT) * (1.0 - smoothstep(15.0, 23.0, dist)) * step(aR.w, uRain); vL = lampAt(p); vP = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * s + vec3(0.0, position.y * s * 1.1, 0.0), 1.0);
      }`, `
      in vec2 vP; in float vA, vL, vT; out vec4 o; uniform vec3 uAmb, uLamp;
      void main() {
        // Коронка: низкая юбка воды и несколько капель, взлетающих над ней
        float y = vP.y, x = vP.x, a = smoothstep(0.30, 0.0, y) * smoothstep(1.0, 0.3, abs(x)) * 0.8;
        for (float i = 0.0; i < 5.0; i++) {
          float u = (i - 2.0) * 0.42 * (0.3 + vT), h = (0.45 + 0.4 * fract(i * 0.618)) * 4.0 * vT * (1.0 - vT);
          a += smoothstep(0.15, 0.03, length(vec2(x - u, (y - h) * 0.8)));
        }
        o = vec4(uAmb * 1.6 + uLamp * vL * 1.6, clamp(a, 0.0, 1.0) * vA * 0.42);
      }`, false, 6);
    // ---- пылинки и пыльца в солнечном воздухе: видны, когда смотришь к солнцу, и только на свету
    this.mu = { uTime: u.uTime, uPx: u.uPx, uSunDir: V3(), uSunCol: C(), uK: { value: 0 }, uCShadow: U.uCShadow, uCShadowR: U.uCShadowR, uCSun: U.uCSun };
    this.motes = add(quad(MOTES), this.mu, `
      in vec4 aR; uniform float uTime, uPx, uK; uniform vec3 uSunDir; out vec2 vP; out float vA;
      ${CLOUD_SHADE_GLSL.replace('texture2D', 'texture')}
      void main() {
        const vec3 B = vec3(26.0, 14.0, 26.0); float t = uTime * (0.5 + aR.w);
        vec3 p = aR.xyz * B + vec3(t * 0.35 + 0.7 * sin(t * 0.5 + aR.x * 40.0), 0.5 * sin(t * 0.37 + aR.y * 40.0) + t * 0.05, t * 0.22 + 0.7 * cos(t * 0.43 + aR.z * 40.0));
        p = cameraPosition + mod(p - cameraPosition, B) - B * 0.5;
        vec3 to = p - cameraPosition; float dist = length(to), mu = max(dot(to / dist, uSunDir), 0.0);
        float s = max(0.006 + 0.010 * aR.w, dist * uPx * 1.1);
        vec3 side = normalize(cross(to, vec3(0.0, 1.0, 0.0))), up = normalize(cross(side, to));
        vA = uK * (0.10 + 1.5 * pow(mu, 6.0)) * smoothstep(1.0, 2.5, dist) * (1.0 - smoothstep(9.0, 13.0, dist)) * (0.45 + 0.55 * sin(t * 1.7 + aR.w * 50.0)) * cloudShade(p);
        vP = vec2(position.x, position.y * 2.0 - 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + side * vP.x * s + up * vP.y * s, 1.0);
      }`, `
      in vec2 vP; in float vA; out vec4 o; uniform vec3 uSunCol;
      void main() { float d = 1.0 - smoothstep(0.1, 1.0, length(vP)); o = vec4(uSunCol, max(vA, 0.0) * d * d); }`, true, 7);
  }

  update(dt, { on, env, camera, camVel, height, cityK }) {
    const u = this.u, W = env.W, alt = camera.position.y, rain = on && W.rain > 0 && alt < 1500;
    u.uTime.value = (u.uTime.value + dt) % 1000;
    u.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, height);
    this.rain.visible = rain;
    const inCity = cityD(camera.position.x, camera.position.z) < PLANE_HALF && camera.position.x < QUAY_X;
    this.splash.visible = rain && alt < 45 && inCity;
    const wx = 2.6 + 3 * W.rain, wz = 1.4, v = 15;
    if (rain) {
      for (let j = 0; j < 4; j++) this.offs[j] = (this.offs[j] + dt * v * (1 + 0.22 * j)) % BOX.y;
      this.windX = (this.windX + wx * dt) % BOX.x; this.windZ = (this.windZ + wz * dt) % BOX.z;
      u.uFall.value.fromArray(this.offs); u.uDrift.value.set(this.windX, this.windZ);
      u.uRel.value.set(wx, -v, wz).sub(camVel);
      u.uRain.value = W.rain;
      u.uAmb.value.copy(env.baseFog).multiplyScalar(1.25 + 0.6 * env.night).add(_c.setRGB(0.075, 0.07, 0.075).multiplyScalar(env.night * (inCity ? 1 : 2.6))).addScalar(0.02 + (env.lightning > 0 ? env.lightning * 0.8 : 0));
      u.uLamp.value.setRGB(1, 0.80, 0.5).multiplyScalar(env.night * 3.2 * (inCity ? 1 : 0));
    }
    const mk = on && W.rain === 0 ? (1 - env.night) * (1 - THREE.MathUtils.smoothstep(alt, 60, 160)) * THREE.MathUtils.clamp(1 - camVel.length() / 40, 0, 1) * (0.55 + 0.6 * env.golden) : 0;
    this.motes.visible = mk > 0.02;
    this.mu.uK.value = mk; this.mu.uSunDir.value.copy(env.sunDir); this.mu.uSunCol.value.copy(env.T.sun).multiplyScalar(1.5);
  }
}

const _c = new THREE.Color();

// ---------------------------------------------------------------- объёмный свет
// Конус воздуха под лампой. Всё считается в своих координатах лампы: луч взгляда входит в конус и выходит из него,
// между точками — пять проб яркости. Матрицы берутся у самих плафонов: сломали фонарь — пропал и его свет
function coneMaterial(axis, apex, k, len, color) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    uniforms: { uK: { value: 0 }, uCol: { value: new THREE.Color(...color) }, uFar: { value: 420 } },
    vertexShader: `out vec3 vL; out vec3 vC; out float vD;
      void main() {
        mat3 R = mat3(instanceMatrix); vec3 t = instanceMatrix[3].xyz; vec4 w = instanceMatrix * vec4(position, 1.0);
        vL = position; vC = transpose(R) * (cameraPosition - t); vD = length(w.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `in vec3 vL; in vec3 vC; in float vD; out vec4 o; uniform float uK, uFar; uniform vec3 uCol;
      const vec3 A = vec3(${apex.map((v) => v.toFixed(3)).join(',')}); const float K = ${k.toFixed(3)}, LEN = ${len.toFixed(2)};
      vec3 ax(vec3 p) { return ${axis === 'y' ? 'vec3(p.x, -p.y, p.z)' : 'vec3(p.x, p.z, p.y)'}; }   // ось конуса — в y
      void main() {
        vec3 q1 = ax(vL - A), q0 = ax(vC - A), d = q1 - q0; float L = length(d); d /= L;
        // Вход луча в конус: корни квадратного уравнения; камера внутри — начинаем от неё
        float K2 = K * K, a = dot(d.xz, d.xz) - K2 * d.y * d.y, b = dot(q0.xz, d.xz) - K2 * q0.y * d.y, c = dot(q0.xz, q0.xz) - K2 * q0.y * q0.y;
        float D = max(b * b - a * c, 0.0), t0 = 0.0;
        if (!(c < 0.0 && q0.y > 0.0 && q0.y < LEN)) {
          float s = sqrt(D), r1 = (-b - s) / a, r2 = (-b + s) / a; if (abs(a) < 1e-5) { r1 = r2 = L - 2.0; }
          float lo = min(r1, r2), hi = max(r1, r2);
          t0 = lo > 0.0 && lo < L - 0.01 && q0.y + d.y * lo > 0.0 ? lo : hi > 0.0 && hi < L - 0.01 && q0.y + d.y * hi > 0.0 ? hi : max(L - 2.0, 0.0);
          if (abs(d.y) > 1e-4) { float tc = ((d.y > 0.0 ? 0.0 : LEN) - q0.y) / d.y; t0 = max(t0, min(tc, L)); }
        }
        float s = 0.0, st = max(L - t0, 0.0) / 5.0;
        for (float i = 0.5; i < 5.0; i++) {
          vec3 p = q0 + d * (t0 + st * i); float h = max(p.y, 0.05), r = length(p.xz) / (K * h);
          float e = max(1.0 - r * r, 0.0); s += e * e * sqrt(e) / (0.35 + h * h * ${(5 / (len * len)).toFixed(3)}) * smoothstep(LEN, LEN * 0.55, h);
        }
        float fade = (1.0 - smoothstep(uFar * 0.55, uFar, vD)) * smoothstep(0.3, 2.0, vD);
        o = vec4(uCol * min(s * st, 6.0) * uK * fade, 1.0);
        if (!(o.r >= 0.0)) o = vec4(0.0);
      }`,
  });
}
const coneGeo = (k, len, apex, axis) => {
  const g = new THREE.CylinderGeometry(0.02, k * len, len, 14, 1, false).translate(0, -len / 2, 0);
  if (axis === 'z') g.rotateX(-Math.PI / 2);
  return g.translate(...apex);
};
export class LightCones {
  constructor(scene, props, traffic) {
    this.props = props; this.traffic = traffic;
    const lamp = [0, 7.6, 1.6];
    this.lampMat = coneMaterial('y', lamp, 0.62, 7.5, [1, 0.76, 0.46]);
    const geo = coneGeo(0.62, 7.5, lamp, 'y');
    this.lamps = props.lampChunks.map((c) => {
      const m = new THREE.InstancedMesh(geo, this.lampMat, 0);
      m.instanceMatrix = c.b.instanceMatrix; m.count = c.b.count;
      m.boundingSphere = c.pool.boundingSphere; m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = 6;
      scene.add(m);
      return { m, c };
    });
    const car = [0, 0.72, 2.0];
    this.carMat = coneMaterial('z', car, 0.20, 15, [0.92, 0.95, 1.0]);
    const b = traffic.beams;
    this.cars = new THREE.InstancedMesh(coneGeo(0.20, 15, car, 'z'), this.carMat, 0);
    this.cars.instanceMatrix = b.instanceMatrix; this.cars.count = b.count;
    this.cars.frustumCulled = false; this.cars.matrixAutoUpdate = false; this.cars.visible = false; this.cars.renderOrder = 6;
    scene.add(this.cars);
  }
  update(on, env, camera, far) {
    const night = THREE.MathUtils.smoothstep(env.night, 0.25, 0.8), k = on ? night * (0.13 + 0.42 * env.W.rain) : 0, p = camera.position;
    this.lampMat.uniforms.uK.value = k; this.lampMat.uniforms.uFar.value = far;
    this.carMat.uniforms.uK.value = k * 0.9; this.carMat.uniforms.uFar.value = far * 0.7;
    for (const { m, c } of this.lamps) m.visible = k > 0.004 && p.y < 260 && Math.hypot(c.x - p.x, c.z - p.z) < far + 260;
    this.cars.visible = k > 0.004 && this.traffic.beams.visible && p.y < 200;
  }
}
