import * as THREE from 'three';
import { Portal } from '../world/portal.js';
import { WORLD } from '../config.js';
import { glowSprite, rainTexture, VEIR_LIGHT } from './props.js';

// Реквизит пролога, которого нет в props.js: луч (из глаз Ксарга), ударная волна, осколки у корабля,
// древнее кольцо Врат у Райского острова (просыпается, раскрывается, гибнет и ложится обломками на дно),
// кабина корабля изнутри (Илира укладывает сына в капсулу), красный огонь в горе (семя «ищейки»).

const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const SEA = WORLD.waterLevel ?? -1.5;

// ---------------------------------------------------------------- луч
export class Beam {
  constructor(scene, color = new THREE.Color(1.0, 0.18, 0.06)) {
    this.u = { uK: { value: 0 }, uTime: { value: 0 }, uColor: { value: color } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uK, uTime; uniform vec3 uColor; varying vec2 vUv;
        void main() { float e = 1.0 - abs(vUv.x - 0.5) * 2.0; float core = pow(e, 6.0); float a = uK * (pow(e, 1.5) * 0.7 + core) * (0.85 + 0.15 * sin(vUv.y * 80.0 - uTime * 40.0));
          gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.6) * 3.0 * a, a); }`,
    });
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0), m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  set(a, b, w, k, dt) {
    this.mesh.visible = k > 0.01;
    if (!this.mesh.visible) return;
    _d.subVectors(b, a);
    this.mesh.position.copy(a);
    this.mesh.quaternion.setFromUnitVectors(UP, _a.copy(_d).normalize());
    this.mesh.scale.set(w, _d.length(), w);
    this.u.uK.value = k;
    this.u.uTime.value += dt;
  }

  off() { this.mesh.visible = false; }
}

// ---------------------------------------------------------------- ударная волна
export class Shock {
  constructor(scene, color = new THREE.Color(1.0, 0.92, 0.8)) {
    this.u = { uK: { value: 0 }, uColor: { value: color } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec3 vN, vV; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uK; uniform vec3 uColor; varying vec3 vN, vV; void main() { float f = pow(1.0 - abs(dot(vN, vV)), 2.5); float a = uK * f; gl_FragColor = vec4(uColor * 2.5 * a, a); }',
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.t = -1;
  }

  fire(p, r, life = 2.2) { this.t = 0; this.r = r; this.life = life; this.mesh.position.copy(p); this.mesh.visible = true; }

  update(dt) {
    if (this.t < 0) return;
    this.t += dt;
    const k = Math.min(1, this.t / this.life);
    this.mesh.scale.setScalar(this.r * (0.3 + 6 * (1 - Math.pow(1 - k, 3))));
    this.u.uK.value = (1 - k) * 0.9;
    if (k >= 1) this.clear();
  }

  clear() { this.t = -1; this.mesh.visible = false; }
}

// ---------------------------------------------------------------- осколки и искры
// Точки в системе координат самого корабля: летят вместе с ним, как в вакууме, и расходятся от пробоины;
// в атмосфере их сносит назад (drift)
export class Shards {
  constructor(parent, n = 90, color = 0xffb060, size = 0.3) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(9);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ color, size, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, sizeAttenuation: true });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    parent.add(this.points);
    this.next = 0;
    this.drift = 0;
    this.life = 1.6;
  }

  burst(at, count, speed) {
    for (let k = 0; k < count; k++) {
      const i = this.next, i3 = i * 3;
      this.next = (this.next + 1) % this.n;
      this.pos[i3] = at.x; this.pos[i3 + 1] = at.y; this.pos[i3 + 2] = at.z;
      const vx = Math.random() - 0.5, vy = Math.random() - 0.2, vz = Math.random() - 0.5, l = Math.hypot(vx, vy, vz) || 1, s = speed * (0.3 + Math.random() * 0.7) / l;
      this.vel[i3] = vx * s; this.vel[i3 + 1] = vy * s; this.vel[i3 + 2] = vz * s;
      this.age[i] = 0;
    }
    this.points.visible = true;
  }

  update(dt) {
    if (!this.points.visible) return;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life) continue;
      live++;
      this.age[i] += dt;
      const i3 = i * 3;
      this.vel[i3 + 2] -= this.drift * dt;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.age[i] >= this.life) this.pos[i3 + 1] = -1e4;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    if (!live) this.points.visible = false;
  }

  clear() { this.age.fill(9); this.points.visible = false; }
}

// ---------------------------------------------------------------- древнее кольцо
// Трещины и знаки по камню: u — вдоль кольца, v — вокруг сечения. Белое — то, что светится, когда кольцо просыпается
function crackTexture() {
  const cv = document.createElement('canvas');
  cv.width = 2048; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 2048, 128);
  g.lineCap = 'round';
  // Ломаные трещины: идут вдоль кольца, ветвятся
  const crack = (x, y, len, w) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      x += 6 + Math.random() * 14;
      y = Math.max(4, Math.min(124, y + (Math.random() - 0.5) * 22));
      g.lineTo(x, y);
      if (Math.random() < 0.08 && w > 1) { g.stroke(); crack(x, y, len * 0.4 | 0, w * 0.6); g.beginPath(); g.moveTo(x, y); g.lineWidth = w; }
    }
    g.stroke();
  };
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 26; i++) crack(Math.random() * 2048, 20 + Math.random() * 88, 20 + Math.random() * 40, 1.5 + Math.random() * 2);
  // Знаки: короткие резы по внутреннему краю (сторона сечения, обращённая к центру), через равные промежутки
  g.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 64; i++) {
    const x = (i + 0.5) * 32;
    g.fillRect(x - 1, 54, 2, 20);
    if (i % 4 === 0) { g.fillRect(x - 6, 62, 12, 2); g.fillRect(x - 4, 50, 8, 2); }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// Каменное кольцо Врат-близнеца: мертво тысячи лет, наполовину в море. Собрано из сегментов, чтобы при гибели
// они разошлись и легли на дно; внутри — та же гладь, что у Врат Ксаррона (Portal), её ведёт open/k
export class OldGate {
  constructor(scene, { c, n, r }) {
    this.c = c.clone();
    this.n = n.clone().normalize();
    this.r = r;
    this.group = new THREE.Group();
    this.group.position.copy(c);
    this.group.quaternion.setFromUnitVectors(Z, this.n);
    scene.add(this.group);
    this.wake = 0;        // трещины света: 0 — мёртвый камень, 1 — проснулось
    this.wakeTo = 0;
    this.flare = 0;
    this.t = 0;
    const map = crackTexture();
    this.mat = new THREE.MeshStandardMaterial({
      color: 0x3a3f3c, roughness: 0.92, metalness: 0.05,
      emissive: new THREE.Color(0.55, 0.72, 1.25), emissiveMap: map, emissiveIntensity: 0,
    });
    // Сегменты: 24 дуги, у каждой свои «раны» и сколы (чуть разная толщина)
    const N = 24, tube = r * 0.075;
    this.segs = [];
    for (let i = 0; i < N; i++) {
      const arc = (Math.PI * 2) / N;
      const geo = new THREE.TorusGeometry(r, tube * (0.92 + Math.random() * 0.16), 10, 10, arc * 0.985);
      // UV вдоль кольца — общие для всего кольца, чтобы трещины переходили с сегмента на сегмент
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / N);
      // Сколы: вершины чуть вдавлены шумом
      const P = geo.attributes.position;
      for (let k = 0; k < P.count; k++) {
        const x = P.getX(k), y = P.getY(k), z = P.getZ(k);
        const nse = 1 - 0.06 * Math.max(0, Math.sin(x * 0.07 + i) * Math.sin(y * 0.05 + z * 0.3));
        P.setXYZ(k, x * (0.995 + 0.005 * nse), y * (0.995 + 0.005 * nse), z * nse);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.mat);
      const pivot = new THREE.Group();
      pivot.rotation.z = i * arc;
      pivot.add(m);
      this.group.add(pivot);
      // Центр сегмента (в осях кольца) — для разлёта
      const a = (i + 0.5) * arc;
      this.segs.push({ pivot, m, a, half: arc * 0.4925, rest: 0.5, vel: new THREE.Vector3(), spin: new THREE.Vector3() });
    }
    // Гладь: тот же шейдер, что у Врат Ксаррона; своя рамка не нужна — её роль играет камень
    this.portal = new Portal(scene, { c: this.c, n: this.n, r: r * 0.93 });
    this.portal.open = 0;
    this.portal.group.children[1].visible = false;
    // Свет кольца: холодный, на воду и на тех, кто рядом
    this.light = new THREE.PointLight(0x9fb8ff, 0, r * 6, 1.6);
    this.light.position.copy(c);
    scene.add(this.light);
    this.glow = glowSprite(new THREE.Color(0.55, 0.7, 1.2), r * 2.6, { soft: 0.12 });
    this.glow.position.copy(c);
    this.glow.material.opacity = 0;
    scene.add(this.glow);
    this.broken = false;
    this.brokeT = 0;
    this.group.visible = false;
  }

  show(on) { this.group.visible = on; if (!on) { this.portal.group.visible = false; this.light.intensity = 0; this.glow.material.opacity = 0; } }

  // Гибель: сегменты расходятся от центра, медленно падают и ложатся в воду; некоторые остаются торчать
  shatter() {
    this.broken = true;
    this.brokeT = 0;
    this.portal.open = 0;
    this.portal.k = 0;
    for (const s of this.segs) {
      _a.set(Math.cos(s.a), Math.sin(s.a), 0);
      s.vel.copy(_a).multiplyScalar(14 + Math.random() * 22).add(_b.set((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 30));
      s.spin.set((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.15);
      // Где ляжет: верх обломка — от чуть над водой до скрытого
      s.rest = Math.random();
    }
  }

  // Мгновенно — в то положение, к которому обломки придут (после пропуска сцены и в финальном плане)
  settle() {
    if (!this.broken) this.shatter();
    for (let i = 0; i < 400; i++) this.stepBroken(0.1);
  }

  stepBroken(dt) {
    this.brokeT += dt;
    const inv = _q.copy(this.group.quaternion).invert();
    for (const s of this.segs) {
      const P = s.pivot;
      // Падение медленное: камень огромный, воздух его будто держит; в воде — ещё медленнее
      // Середина дуги в мире: у дуги свой поворот (P.rotation), середина — на половине её угла
      const wp = _a.set(Math.cos(s.half) * this.r, Math.sin(s.half) * this.r, 0).applyEuler(P.rotation).add(P.position);
      wp.applyQuaternion(this.group.quaternion).add(this.group.position);
      const depth = SEA - wp.y;
      const floor = SEA - this.r * 0.075 * (0.4 + s.rest * 2.2);
      const g = depth > 0 ? 2.2 : 5.5;
      // Скорость — в осях кольца: тяжесть вниз по миру
      _b.copy(UP).applyQuaternion(inv);
      if (wp.y > floor) s.vel.addScaledVector(_b, -g * dt);
      else s.vel.multiplyScalar(Math.exp(-3 * dt));
      s.vel.multiplyScalar(Math.exp(-(depth > 0 ? 1.2 : 0.15) * dt));
      P.position.addScaledVector(s.vel, dt);
      P.rotation.x += s.spin.x * dt * (depth > 0 ? 0.3 : 1);
      P.rotation.y += s.spin.y * dt * (depth > 0 ? 0.3 : 1);
      s.spin.multiplyScalar(Math.exp(-(depth > 0 ? 0.6 : 0.05) * dt));
    }
  }

  reset() {
    this.broken = false;
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i];
      s.pivot.position.set(0, 0, 0);
      s.pivot.rotation.set(0, 0, i * (Math.PI * 2) / this.segs.length);
      s.vel.set(0, 0, 0);
    }
    this.wake = this.wakeTo = 0;
    this.flare = 0;
    this.portal.open = 0;
    this.portal.k = 0;
  }

  update(dt, sunDir) {
    this.t += dt;
    this.wake += (this.wakeTo - this.wake) * Math.min(1, dt * 0.9);
    this.flare = Math.max(0, this.flare - dt * 0.7);
    if (this.broken) {
      this.stepBroken(dt);
      // Трещины гаснут не сразу: камень остывает минуту
      this.wake *= Math.exp(-dt * 0.08);
    }
    // Трещины дышат и вспыхивают пробежками
    const run = 0.75 + 0.25 * Math.sin(this.t * 3.1) * Math.sin(this.t * 1.3 + 1);
    this.mat.emissiveIntensity = this.wake * run * (1.6 + 4 * this.flare);
    this.mat.emissiveMap.offset.x = this.t * 0.004;
    this.portal.update(dt, this.group.visible && !this.broken, sunDir);
    const pk = this.portal.k;
    this.light.intensity = this.group.visible ? (this.wake * 300 + pk * 3200) * (1 + 2 * this.flare) : 0;
    this.glow.material.opacity = this.group.visible ? Math.min(1, pk * 0.25 + this.flare * 0.6) : 0;
  }
}

// ---------------------------------------------------------------- кабина изнутри
// Тесная кабина разведчика: тёмный металл, тёплые нити света дома Вэйр, сбоку — окно в грозу (дождь бежит
// по стеклу, вспышки молний). Висит в осях корабля (дочерний узел его группы), у капсулы — место для Илиры
export class Cabin {
  constructor() {
    const g = this.group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.55, metalness: 0.65, side: THREE.BackSide });
    const floorM = new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 0.45, metalness: 0.5 });
    // Оболочка — половина цилиндра вдоль корабля, пол
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 7, 20, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), metal);
    shell.scale.set(1.1, 1, 1);
    g.add(shell);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 7), floorM);
    floor.position.y = -0.05;
    g.add(floor);
    const endM = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.6, metalness: 0.6 });
    for (const z of [-3.5, 3.5]) {
      const e = new THREE.Mesh(new THREE.CircleGeometry(2.3, 20, 0, Math.PI), endM);
      e.position.z = z;
      if (z > 0) e.rotation.y = Math.PI;
      g.add(e);
    }
    // Нити света вдоль стен
    const trim = new THREE.MeshBasicMaterial({ color: VEIR_LIGHT.clone().multiplyScalar(1.4), toneMapped: false });
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 6.6), trim);
      strip.position.set(s * 1.97, 1.05, 0);
      g.add(strip);
    }
    // Окно в грозу: тёмная синь, дождь бежит по стеклу; uFlash — молния
    this.winU = { uTime: { value: 0 }, uFlash: { value: 0 }, uRain: { value: rainTexture() } };
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.ShaderMaterial({
      uniforms: this.winU, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uFlash; uniform sampler2D uRain; varying vec2 vUv;
        void main() {
          vec3 sky = mix(vec3(0.012, 0.018, 0.03), vec3(0.04, 0.055, 0.08), vUv.y);
          sky += vec3(0.55, 0.62, 0.8) * uFlash * (0.4 + 0.6 * vUv.y);
          float r = texture2D(uRain, vec2(vUv.x * 1.5, vUv.y * 0.8 + uTime * 0.35)).r;
          float r2 = texture2D(uRain, vec2(vUv.x * 2.3 + 0.4, vUv.y * 1.1 + uTime * 0.6)).r;
          sky += vec3(0.25, 0.3, 0.38) * (r * 0.5 + r2 * 0.35) * (0.4 + uFlash);
          float edge = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
          gl_FragColor = vec4(sky * edge, 1.0);
        }`,
    }));
    win.position.set(-1.74, 1.3, 0.6);
    win.rotation.y = Math.PI / 2;
    g.add(win);
    // Тёплый свет кабины и холодный — от окна
    this.lamp = new THREE.PointLight(VEIR_LIGHT, 5, 8, 1.6);
    this.lamp.position.set(0.8, 1.9, -1.2);
    g.add(this.lamp);
    this.cold = new THREE.PointLight(0x8ea6d6, 1.2, 6, 1.6);
    this.cold.position.set(-1.6, 1.4, 0.6);
    g.add(this.cold);
    // Где стоит капсула и где колени Илиры (в осях кабины)
    this.podAt = new THREE.Vector3(0.2, 0.4, 0.6);
    this.kneelAt = new THREE.Vector3(0.2, 0, 1.3);   // сбоку от капсулы, лицом к ней (−Z)
    g.visible = false;
  }

  update(dt, flash) {
    this.winU.uTime.value += dt;
    this.winU.uFlash.value = flash;
    this.cold.intensity = 1.2 + flash * 14;
  }
}

// ---------------------------------------------------------------- огонь в горе
// Семя «ищейки» ушло в склон: гора на миг светится изнутри, потом в глубине тлеет красная точка
export class MountainGlow {
  constructor(scene, p) {
    this.p = p.clone();
    this.big = glowSprite(new THREE.Color(1.0, 0.16, 0.05), 2600, { soft: 0.1 });
    this.small = glowSprite(new THREE.Color(1.0, 0.2, 0.06), 260, { soft: 0.2 });
    for (const s of [this.big, this.small]) {
      s.position.copy(p);
      s.material.opacity = 0;
      s.material.depthTest = false;
      s.material.fog = false;
      s.renderOrder = 5;
      s.visible = false;
      scene.add(s);
    }
    this.k = 0;
    this.ember = 0;
    this.t = 0;
  }

  pulse() { this.k = 1; this.ember = 1; }

  update(dt) {
    this.t += dt;
    this.k = Math.max(0, this.k - dt * 0.5);
    const e = this.ember * (0.5 + 0.5 * Math.sin(this.t * 1.1) * Math.sin(this.t * 0.43 + 1));
    this.big.material.opacity = this.k * this.k * 0.8;
    this.small.material.opacity = Math.max(this.k, e * 0.55);
    this.big.visible = this.big.material.opacity > 0.005;
    this.small.visible = this.small.material.opacity > 0.005;
  }

  off() { this.k = 0; this.ember = 0; this.update(0); }
}
