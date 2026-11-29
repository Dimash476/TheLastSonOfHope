import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHull, createHullMaterial, SHIP } from './warship.js';
import { clamp, lerp, smoothstep } from '../utils.js';

// Флот Ксаррона после боя (финал Вторжения).
// Строй — сотни таких же кораблей, как корабль вторжения: один InstancedMesh из упрощённого корпуса и огни.
// Флагман — свой корабль, ~6 км: клин корпуса, две вилки вперёд, ступенчатая спина со шпилями, нимб на корме.
// Корабли выходят из прыжка со вспышкой (вытянутые, на скорости) и так же уходят; флагман уходит последним,
// с огромной вспышкой и кольцом ударной волны.

const FLEET = 240;
const HOVER = 2600;               // м над землёй: центр флагмана
const ARRIVE = 7;                 // с: снижение флагмана
const WARP = 0.7;                 // с: выход корабля строя из прыжка
const H = SHIP.length / 2;
// Ходовые огни корабля строя (локально): нос, кольцо двигателей, концы лезвий, ангар
const LIGHTS = [[0, 12, H - 30], [0, 8, -H - 10], [268, 2, -H + 20], [-268, 2, -H + 20], [0, -76, -120]];
// Брюхо флагмана: проём ангара (локально)
const HANGAR = new THREE.Vector3(0, -404, -700);   // под днищем киля (низ киля на −395)
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _f = new THREE.Vector3();

// Деталь корпуса: только позиции, плоские нормали и свечение aGlow (как у корабля вторжения)
function prep(g, glow = 0) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const a of Object.keys(n.attributes)) if (a !== 'position') n.deleteAttribute(a);
  n.computeVertexNormals();
  n.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count).fill(glow), 1));
  return n;
}

// Труба по сечениям [z, cx, cy, w, h]: восьмиугольник со срезанными углами, с торцами
function tube(secs, cut = 0.32) {
  const ring = ([z, cx, cy, w, h]) => {
    const a = w / 2, b = h / 2, c = Math.min(a, b) * cut * 2;
    return [[a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c], [-a + c, -b], [a - c, -b], [a, -b + c]].map(([x, y]) => new THREE.Vector3(cx + x, cy + y, z));
  };
  const rings = secs.map(ring), pos = [];
  const tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < 8; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % 8], c = rings[i + 1][(k + 1) % 8], d = rings[i + 1][k];
      tri(a, b, c); tri(a, c, d);
    }
  }
  for (const [r, back] of [[rings[0], true], [rings[rings.length - 1], false]]) {
    const o = r.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(8);
    for (let k = 0; k < 8; k++) back ? tri(o, r[(k + 1) % 8], r[k]) : tri(o, r[k], r[(k + 1) % 8]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const CORE = [[-2900, 0, 0, 700, 380], [-2700, 0, 0, 1050, 460], [-2000, 0, 10, 1250, 520], [-800, 0, 20, 1300, 540],
  [400, 0, 10, 1150, 480], [1400, 0, 0, 850, 380], [2300, 0, -10, 480, 240], [2900, 0, -20, 120, 80]];
// Полуширина и середина корпуса на отметке z (для огней по борту)
function coreAt(z) {
  for (let i = 0; i < CORE.length - 1; i++) {
    const a = CORE[i], b = CORE[i + 1];
    if (z <= b[0]) { const t = (z - a[0]) / (b[0] - a[0]); return [lerp(a[3], b[3], t) / 2, lerp(a[2], b[2], t)]; }
  }
  return [0, 0];
}

function buildFlagship() {
  const rnd = mulberry(5521);
  const hull = [], glow = [];
  hull.push(prep(tube(CORE)));
  // Две вилки вперёд: силуэт, которого нет ни у одного корабля строя
  for (const s of [-1, 1]) {
    hull.push(prep(tube([[300, s * 520, -40, 320, 240], [1400, s * 760, -50, 260, 180], [2300, s * 800, -60, 200, 130], [3100, s * 700, -60, 110, 70], [3500, s * 600, -60, 16, 12]])));
    for (const z of [500, 1000]) hull.push(prep(new THREE.BoxGeometry(560, 60, 160).translate(s * 400, -40, z)));
    // Огонь на острие вилки и полоса вдоль неё
    glow.push(prep(new THREE.SphereGeometry(14, 8, 6).translate(s * 600, -60, 3500), 1));
    for (let i = 0; i < 14; i++) {
      const t = i / 14, z = lerp(400, 3000, t), x = s * (lerp(520, 800, Math.min(1, t * 1.6)) + lerp(160, 60, t));
      glow.push(prep(new THREE.BoxGeometry(5, 5, 120).translate(x, -40, z), 1));
    }
  }
  // Ступенчатая спина: шесть ярусов, выше и уже к корме
  for (let i = 0; i < 6; i++) {
    const z0 = -2300 + i * 140, z1 = 700 - i * 260, y = 270 + i * 62, w = 760 - i * 115;
    hull.push(prep(tube([[z0, 0, y, w * 0.7, 70], [z0 + 160, 0, y, w, 70], [z1 - 160, 0, y, w, 70], [z1, 0, y, w * 0.6, 70]])));
    glow.push(prep(new THREE.BoxGeometry(w * 0.92, 4, 4).translate(0, y + 20, z1 - 150), 1));
  }
  // Шпили
  for (const [x, z, h] of [[0, -1500, 560], [0, -900, 380], [230, -1200, 300], [-230, -1200, 300], [0, -2100, 260]]) {
    const y0 = Math.abs(x) > 0 ? 520 : 640;
    hull.push(prep(new THREE.ConeGeometry(h * 0.08, h, 6).translate(x, y0 + h / 2, z)));
    glow.push(prep(new THREE.SphereGeometry(6, 6, 4).translate(x, y0 + h, z), 1));
  }
  // Киль снизу: в нём ангар
  hull.push(prep(tube([[-2400, 0, -290, 300, 160], [-1500, 0, -320, 380, 150], [-100, 0, -320, 380, 150], [900, 0, -290, 240, 120], [1700, 0, -250, 60, 50]])));
  // Нимб на корме: кольцо и огненный обод внутри, четыре распорки к корпусу
  hull.push(prep(new THREE.TorusGeometry(1150, 80, 12, 96).translate(0, 150, -3150)));
  glow.push(prep(new THREE.TorusGeometry(1050, 16, 8, 96).translate(0, 150, -3150), 1));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    hull.push(prep(new THREE.BoxGeometry(60, 820, 60).translate(0, 560, 0).rotateZ(a).translate(0, 150, -3100)));
  }
  // Сопла
  for (const [x, y] of [[0, 0], [380, 40], [-380, 40], [220, -140], [-220, -140]]) {
    hull.push(prep(new THREE.CylinderGeometry(100, 130, 160, 16, 1, true).rotateX(Math.PI / 2).translate(x, y, -2960)));
    glow.push(prep(new THREE.CircleGeometry(98, 16).rotateY(Math.PI).translate(x, y, -3030), 1));
  }
  // Огни по бортам: две цепочки, повторяют форму корпуса
  for (const s of [-1, 1]) {
    for (let z = -2600; z < 2200; z += 200) {
      const [hw, cy] = coreAt(z + 100);
      for (const dy of [55, -55]) glow.push(prep(new THREE.BoxGeometry(6, 5, 170).translate(s * (hw + 2), cy + dy, z + 100), 1));
    }
  }
  // Надстройки и россыпь огней по спине
  for (let i = 0; i < 260; i++) {
    const z = lerp(-2500, 1600, rnd()), [hw, cy] = coreAt(z);
    const x = (rnd() * 2 - 1) * hw * 0.7, w = 20 + rnd() * 70, d = 30 + rnd() * 140, h = 10 + rnd() * 40;
    hull.push(prep(new THREE.BoxGeometry(w, h, d).translate(x, cy + 250 + h / 2, z)));
    if (rnd() < 0.5) glow.push(prep(new THREE.BoxGeometry(4, 4, 4).translate(x, cy + 252 + h, z), 1));
  }
  return { hull: mergeGeometries(hull, false), glow: mergeGeometries(glow, false) };
}

// Вспышки прыжка: точки с размером в метрах (своим у каждой) и яркостью
function flashMaterial(uScale) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uScale },
    vertexShader: `
      uniform float uScale;
      attribute float aSize, aAlpha;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = aAlpha;
        gl_PointSize = aAlpha < 0.004 ? 0.0 : min(aSize * uScale / max(1.0, -mv.z), 900.0);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = dot(q, q);
        float core = exp(-r * 22.0), halo = exp(-r * 3.5) * 0.3;
        float streak = exp(-abs(q.y) * 46.0) * max(0.0, 1.0 - abs(q.x)) * 0.7;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.72) * (core + halo + streak) * vA * 1.8, 1.0);
      }`,
  });
}

export class Fleet {
  constructor(scene, ship, world) {
    this.scene = scene;
    this.ship = ship;            // корабль вторжения: от него колонна света
    this.world = world;
    this.built = false;
    this.on = false;
    this.center = new THREE.Vector3();
    this.flagFrom = new THREE.Vector3();
    this.flagAt = new THREE.Vector3();
    this.flagPos = new THREE.Vector3();
    this.wavePos = new THREE.Vector3(0, -1e7, 0);
    this.fwd = new THREE.Vector3(0, 0, 1);
    this.hangarK = 0;            // ангар открыт (0..1): ставит сцена
    this.beamDrop = 0;           // колонна дошла до земли (0..1)
  }

  build() {
    if (this.built) return;
    this.built = true;
    const lite = buildHull(true);
    this.fleetMat = createHullMaterial();
    this.ships = new THREE.InstancedMesh(mergeGeometries(Object.values(lite), false), this.fleetMat, FLEET);
    this.ships.frustumCulled = false;
    this.ships.visible = false;
    this.scene.add(this.ships);
    const n = FLEET * LIGHTS.length;
    this.lightPos = new Float32Array(n * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.lightPos, 3));
    this.lights = new THREE.Points(lg, new THREE.PointsMaterial({ color: new THREE.Color(3, 1.2, 0.4), size: 5, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.lights.frustumCulled = false;
    this.lights.visible = false;
    this.scene.add(this.lights);

    // Флагман: тёмный корпус, огни отдельной сеткой
    const F = buildFlagship();
    this.flagMat = createHullMaterial();
    this.flagMat.color.set(0x24262f);
    this.flag = new THREE.Group();
    this.flag.visible = false;
    const hull = new THREE.Mesh(F.hull, this.flagMat);
    hull.frustumCulled = false;
    this.glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.25, 0.35), toneMapped: false });
    const glow = new THREE.Mesh(F.glow, this.glowMat);
    glow.frustumCulled = false;
    this.flag.add(hull, glow);
    // Ангар: створки расходятся, изнутри свет
    this.hangarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0), toneMapped: false, side: THREE.DoubleSide });
    this.hangar = new THREE.Mesh(new THREE.PlaneGeometry(240, 760).rotateX(Math.PI / 2).translate(HANGAR.x, HANGAR.y + 6, HANGAR.z), this.hangarMat);
    this.hangar.frustumCulled = false;
    this.flag.add(this.hangar);
    this.doors = [-1, 1].map((s) => {
      const d = new THREE.Mesh(new THREE.BoxGeometry(124, 10, 780), this.flagMat);
      d.position.set(s * 62, HANGAR.y + 2, HANGAR.z);
      d.userData.s = s;
      d.frustumCulled = false;
      this.flag.add(d);
      return d;
    });
    this.scene.add(this.flag);

    // Колонна света из ангара: по ней поднимаются генерал и десант
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uK: { value: 0 } },
      vertexShader: `
        varying vec2 vUv; varying float vFace;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Середина колонны (бок смотрит на камеру) яркая, края мягко гаснут
          vFace = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec2 vUv; varying float vFace;
        uniform float uTime, uK;
        void main() {
          // Кольца бегут вниз; у самой земли светлое основание, у ангара колонна ярче
          float rings = 0.72 + 0.28 * sin(vUv.y * 160.0 + uTime * 7.0);
          float streak = 0.85 + 0.15 * sin(vUv.x * 6.2832 * 11.0 + uTime * 0.7);
          float core = 0.2 + 0.8 * pow(vFace, 1.6);
          float foot = 1.0 + 0.6 * (1.0 - smoothstep(0.0, 0.012, vUv.y));
          float top = mix(0.75, 1.15, vUv.y);
          vec3 col = mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.86, 0.62), core);
          gl_FragColor = vec4(col * uK * core * rings * streak * foot * top * 0.55, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(14, 5, 1, 32, 1, true), this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.scene.add(this.beam);

    // Вспышки прыжков: по одной на корабль строя и большая — флагмана
    const fn = FLEET + 1;
    this.flashPos = new Float32Array(fn * 3);
    this.flashSize = new Float32Array(fn);
    this.flashA = new Float32Array(fn);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(this.flashPos, 3));
    fg.setAttribute('aSize', new THREE.BufferAttribute(this.flashSize, 1));
    fg.setAttribute('aAlpha', new THREE.BufferAttribute(this.flashA, 1));
    this.flashes = new THREE.Points(fg, flashMaterial(this.world.dust.material.uniforms.uScale));
    this.flashes.frustumCulled = false;
    this.flashes.visible = false;
    this.scene.add(this.flashes);
    // Кольцо ударной волны, когда флагман уходит в прыжок
    this.waveMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.1, 0.8), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
    this.wave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 96), this.waveMat);
    this.wave.frustumCulled = false;
    this.wave.visible = false;
    this.scene.add(this.wave);

    this.list = [];
    for (let i = 0; i < FLEET; i++) this.list.push({ pos: new THREE.Vector3(), yaw: 0, tIn: 0, tOut: Infinity });
  }

  // Флот над точкой c; строй смотрит по yaw
  begin(c, yaw) {
    this.build();
    this.on = true;
    this.t = 0;
    this.center.copy(c);
    this.yaw = yaw;
    this.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    for (const s of this.list) {
      // Кольцо вокруг города: ближние ниже, дальние выше, чтобы с земли небо было заполнено до горизонта
      const a = Math.random() * Math.PI * 2, r = 3500 + Math.pow(Math.random(), 0.8) * 17000;
      s.pos.set(c.x + Math.cos(a) * r, c.y + 2200 + Math.random() * 5200 + r * 0.16, c.z + Math.sin(a) * r);
      s.yaw = yaw + (Math.random() - 0.5) * 0.16;
      s.tIn = 0.3 + Math.pow(Math.random(), 1.6) * 5;
      s.tOut = Infinity;
    }
    // Ангар (он в корме) встаёт точно над точкой: колонна света падает на неё
    this.flagAt.copy(c).addScaledVector(UP, HOVER).addScaledVector(this.fwd, -HANGAR.z);
    this.flagFrom.copy(this.flagAt).addScaledVector(this.fwd, -9000).addScaledVector(UP, 15000);
    this.flagPos.copy(this.flagFrom);
    this.flagT = null;
    this.flagOut = null;
    this.warpT = null;
    this.wavePos.set(0, -1e7, 0);
    this.beamK = 0;
    this.beamDrop = 0;
    this.hangarK = 0;
    this.beamOn = false;
    this.ships.visible = this.lights.visible = this.flashes.visible = true;
    this.flag.visible = false;
    this.wave.visible = false;
    this.fleetMat.userData.uTime.value = this.flagMat.userData.uTime.value = 0;
  }

  // Флагман пошёл на снижение
  callFlagship() { this.flagT = 0; this.flag.visible = true; }

  // Все уходят в прыжок: строй вразнобой, флагман последним
  leave() {
    for (const s of this.list) s.tOut = this.t + 0.6 + Math.random() * 3.4;
    this.flagOut = 0;
  }

  // Проём ангара (мировые координаты)
  bellyPos(out) {
    return out.copy(HANGAR).applyMatrix4(this.flag.matrixWorld);
  }

  get flagHere() { return this.flagT !== null && this.flagT >= ARRIVE * 0.85 && this.flagOut === null; }

  // Яркость вспышки через x секунд после прыжка
  static flashK(x) { return x < 0 ? 0 : x < 0.07 ? x / 0.07 : Math.exp(-(x - 0.07) * 5); }

  update(dt) {
    if (!this.on) return;
    this.t += dt;
    this.fleetMat.userData.uTime.value += dt;
    this.flagMat.userData.uTime.value += dt;
    const L = LIGHTS.length;
    // Строй: корабль выходит из прыжка вытянутым и гасит скорость, уходит так же
    for (let i = 0; i < FLEET; i++) {
      const s = this.list[i];
      _q.setFromAxisAngle(UP, s.yaw);
      _f.set(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      const kIn = clamp((this.t - s.tIn) / WARP, 0, 1), uOut = clamp((this.t - s.tOut) / 0.9, 0, 1);
      this.flashA[i] = Math.max(Fleet.flashK(this.t - s.tIn), Fleet.flashK(this.t - s.tOut - 0.15));
      this.flashSize[i] = 2400;
      const lag = (1 - kIn) * (1 - kIn);
      _p.copy(s.pos).addScaledVector(_f, -lag * 9000 + uOut * uOut * uOut * 60000);
      _p.y += Math.sin(this.t * 0.3 + i) * 6;
      this.flashPos[i * 3] = _p.x; this.flashPos[i * 3 + 1] = _p.y; this.flashPos[i * 3 + 2] = _p.z;
      if (kIn <= 0 || uOut >= 1) {
        this.ships.setMatrixAt(i, _m.makeScale(0, 0, 0));
        for (let j = 0; j < L; j++) this.lightPos[(i * L + j) * 3 + 1] = -1e7;
        continue;
      }
      const stretch = 1 + lag * 9 + uOut * 14;
      _s.set(1 / Math.sqrt(stretch), 1 / Math.sqrt(stretch), stretch);
      this.ships.setMatrixAt(i, _m.compose(_p, _q, _s));
      for (let j = 0; j < L; j++) {
        const Lj = LIGHTS[j], o = (i * L + j) * 3;
        _f.set(Lj[0], Lj[1], Lj[2]).applyMatrix4(_m);
        this.lightPos[o] = _f.x; this.lightPos[o + 1] = _f.y; this.lightPos[o + 2] = _f.z;
      }
    }
    this.ships.instanceMatrix.needsUpdate = true;
    this.lights.geometry.attributes.position.needsUpdate = true;

    // Флагман: медленно опускается с высоты, висит, потом поднимает нос и уходит в прыжок
    this.flashA[FLEET] = 0;
    if (this.flagT !== null) {
      this.flagT += dt;
      const k = clamp(this.flagT / ARRIVE, 0, 1), e = 1 - Math.pow(1 - k, 3);
      this.flagPos.lerpVectors(this.flagFrom, this.flagAt, e);
      this.flagPos.y += Math.sin(this.flagT * 0.25) * 8 * k;
      let pitch = (1 - e) * 0.12, stretch = 1;
      if (this.flagOut !== null) {
        this.flagOut += dt;
        const u = this.flagOut, go = Math.max(0, u - 1.2);
        pitch = -0.28 * smoothstep(0, 2.5, u);
        _s.crossVectors(this.fwd, UP).normalize();
        _f.copy(this.fwd).applyAxisAngle(_s, -pitch);
        this.flagPos.addScaledVector(UP, 25 * u * u).addScaledVector(_f, 90 * go * go * go);
        stretch = 1 + 16 * smoothstep(4.2, 4.5, u);
        if (u > 4.5 && this.warpT === null) this.warp();
        if (u > 4.6) this.flag.visible = false;
      }
      this.flag.position.copy(this.flagPos);
      this.flag.rotation.set(pitch, this.yaw, 0, 'YXZ');
      this.flag.scale.set(1 / Math.sqrt(stretch), 1 / Math.sqrt(stretch), stretch);
      this.flag.updateMatrixWorld();
      // Створки ангара расходятся, свет внутри разгорается
      for (const d of this.doors) d.position.x = d.userData.s * (62 + 130 * this.hangarK);
      this.hangarMat.color.setRGB(3.6 * this.hangarK, 1.5 * this.hangarK, 0.5 * this.hangarK);
      this.glowMat.color.setRGB(3.4, 1.25, 0.35).multiplyScalar(1 + 0.8 * smoothstep(0, 1.5, this.flagOut ?? 0));
    }
    if (this.warpT !== null) {
      // Вспышка флагмана и кольцо, которое уходит по небу
      this.warpT += dt;
      const w = this.warpT;
      this.flashA[FLEET] = Fleet.flashK(w) * 1.6;
      this.flashSize[FLEET] = 16000;
      this.wave.scale.setScalar(1200 + 16000 * (1 - Math.exp(-w * 1.4)));
      this.waveMat.opacity = 0.9 * Math.exp(-w * 1.1);
      this.wave.visible = this.waveMat.opacity > 0.01;
    }
    this.flashPos[FLEET * 3] = this.wavePos.x; this.flashPos[FLEET * 3 + 1] = this.wavePos.y; this.flashPos[FLEET * 3 + 2] = this.wavePos.z;
    const fa = this.flashes.geometry.attributes;
    fa.position.needsUpdate = fa.aSize.needsUpdate = fa.aAlpha.needsUpdate = true;

    // Колонна света: опускается из ангара до земли и так же втягивается
    const on = this.beamOn && this.flagHere;
    this.beamK += ((on ? 1 : 0) - this.beamK) * (1 - Math.exp(-3 * dt));
    this.beamDrop = clamp(this.beamDrop + (on ? dt / 1.6 : -dt / 1.2), 0, 1);
    this.beam.visible = this.beamK > 0.01 && this.beamDrop > 0.001;
    if (this.beam.visible) {
      this.bellyPos(_p);
      const full = Math.max(1, _p.y - this.center.y), len = full * (1 - Math.pow(1 - this.beamDrop, 2));
      this.beam.position.set(_p.x, _p.y - len / 2, _p.z);
      this.beam.scale.set(1, len, 1);
      this.beamMat.uniforms.uTime.value += dt;
      this.beamMat.uniforms.uK.value = this.beamK * 0.85;
    }
  }

  // Флагман ушёл в прыжок
  warp() {
    this.warpT = 0;
    this.wavePos.copy(this.flagPos);
    this.wave.position.copy(this.flagPos);
    // Кольцо поперёк его хода
    this.wave.quaternion.setFromUnitVectors(_s.set(0, 0, 1), _f.copy(this.fwd).addScaledVector(UP, 0.3).normalize());
  }

  hide() {
    this.on = false;
    this.beamOn = false;
    if (!this.built) return;
    this.ships.visible = this.lights.visible = this.flashes.visible = false;
    this.flag.visible = false;
    this.beam.visible = false;
    this.wave.visible = false;
  }
}
