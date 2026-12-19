import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY } from '../config.js';
import { mulberry32 } from '../utils.js';
import { HALF, BLOCK, blockTypes, BIG_PARK, POND, PARK_PLAZA, PARK_RING, bigParkPathDist, parkPathDist } from './layout.js';
import { createGlowPoolMaterial } from './props.js';

// Живая природа и уют города: фонтаны на площадях парков, клумбы, кусты, живые изгороди,
// скамейки и фонари вдоль аллей (центральный парк и парки-кварталы), палисадники у домов.
// Всё инстансное, разбито на чанки и рисуется только рядом с камерой.

const CHUNK = 500;   // крупные участки — меньше вызовов отрисовки
const VIEW = 750;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const FLOWERS = [0xe63946, 0xf4a261, 0xffd166, 0xe76f9a, 0x9b5de5, 0xffffff, 0xff7b00, 0xc9184a];
const GREENS = [0x2f5a22, 0x3a6a2a, 0x335f25, 0x46752e, 0x2c4f20];
const GRASSES = [0x6f8a3c, 0x8a9a52, 0xb3a46a, 0x5e7d3a];
// Фонтаны: классическая чаша, ярусный восьмигранный с дугами струй, «сухой» — струи из-под плитки
const FOUNTAINS = ['fountain', 'fountainTier', 'fountainSplash', 'fountain', 'fountainTier'];
const FOUNTAIN = new Set(FOUNTAINS);
const SMALL = new Set(['bush', 'flowerbed', 'hedge', 'bloom', 'grass', 'topiary']);

export class Nature {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.uTime = { value: 0 };
    this.uNight = { value: 0 };
    this.items = [];
    this.cells = new Map();
    const rnd = mulberry32(CITY.seed + 91);
    const groups = new Map();
    const add = (type, x, z, rot = 0, color = 0xffffff, sx = 1, sy = 1, sz = 1) => {
      const it = { type, x, z, rot, color, sx, sy, sz, alive: true };
      this.items.push(it);
      const key = Math.floor(x / CHUNK) * 1000 + Math.floor(z / CHUNK);
      if (!groups.has(key)) groups.set(key, {});
      const g = groups.get(key);
      (g[type] = g[type] || []).push(it);
      if (type === 'bench' || type === 'lamp') {
        const ck = Math.floor(x / 40) * 100000 + Math.floor(z / 40);
        if (!this.cells.has(ck)) this.cells.set(ck, []);
        this.cells.get(ck).push(it);
      }
      return it;
    };
    const face = (dx, dz) => Math.atan2(dx, dz); // поворот, чтобы смотреть в направлении (dx, dz)
    const flower = () => FLOWERS[Math.floor(rnd() * FLOWERS.length)];
    const green = () => GREENS[Math.floor(rnd() * GREENS.length)];
    // Куст, цветущий куст или куртина декоративной травы
    const shrub = (x, z) => {
      const r = rnd();
      if (r < 0.3) add('bloom', x, z, rnd() * 6.28, flower(), 0.8 + rnd() * 0.6, 0.8 + rnd() * 0.4, 0.8 + rnd() * 0.6);
      else if (r < 0.45) add('grass', x, z, rnd() * 6.28, GRASSES[Math.floor(rnd() * GRASSES.length)], 0.8 + rnd() * 0.5, 0.8 + rnd() * 0.5, 0.8 + rnd() * 0.5);
      else add('bush', x, z, rnd() * 6.28, green(), 0.8 + rnd() * 0.8, 0.7 + rnd() * 0.5, 0.8 + rnd() * 0.8);
    };

    // ---- парки-кварталы
    const g = CITY.grid, B = CITY.block;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      if (blockTypes[j * g + i] !== BLOCK.PARK) continue;
      const cx = -HALF + i * B + B / 2, cz = -HALF + j * B + B / 2;
      add(FOUNTAINS[(i * 7 + j * 13) % FOUNTAINS.length], cx, cz, rnd() * 6.28);
      // Кольцо клумб вокруг площади (с проходами к аллеям)
      for (let k = 0; k < 16; k++) {
        const a = (k + 0.5) / 16 * Math.PI * 2;
        if (k % 4 === 1 || k % 4 === 2) {
          add('flowerbed', cx + Math.cos(a) * (PARK_PLAZA + 1.3), cz + Math.sin(a) * (PARK_PLAZA + 1.3), -a, flower(), 1.6, 1, 0.9);
        }
      }
      // Стриженые шары в кадках по бокам входов на площадь
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const s of [-1, 1]) add('topiary', cx + ax * (PARK_RING + 1.6) - az * s * 3.2, cz + az * (PARK_RING + 1.6) + ax * s * 3.2, 0, green());
      }
      // Скамейки на площади — лицом к фонтану
      for (let k = 0; k < 4; k++) {
        const a = (k + 0.5) * Math.PI / 2, x = cx + Math.cos(a) * (PARK_PLAZA - 1.8), z = cz + Math.sin(a) * (PARK_PLAZA - 1.8);
        add('bench', x, z, face(cx - x, cz - z));
      }
      // Вдоль аллей: скамейки с одной стороны, фонари с другой
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const t of [20, 34]) {
          const px = cx + ax * t, pz = cz + az * t, nx = -az, nz = ax;
          add('bench', px + nx * 2.6, pz + nz * 2.6, face(-nx, -nz));
          add('lamp', px - nx * 2.4, pz - nz * 2.4, 0);
        }
      }
      // Живая изгородь по краю (разрывы у аллей)
      const e = B / 2 - 12.5;
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const half of [-1, 1]) {
          // Отрезок изгороди от прохода аллеи (3.5 м) до угла
          const along = half * (e + 3.5) / 2;
          add('hedge', cx + sx * e + (sz ? along : 0), cz + sz * e + (sx ? along : 0), sx ? Math.PI / 2 : 0, green(), e - 3.5, 1, 1);
        }
      }
      // Кусты в рощах
      for (let k = 0; k < 10; k++) {
        const x = cx + (rnd() - 0.5) * 70, z = cz + (rnd() - 0.5) * 70;
        if (parkPathDist(x, z) > 4 && Math.hypot(x - cx, z - cz) > PARK_RING + 3) shrub(x, z);
      }
    }

    // ---- центральный парк: скамейки и фонари вдоль аллей, клумбы, кусты
    const P = BIG_PARK, cxP = (P.minX + P.maxX) / 2, czP = (P.minZ + P.maxZ) / 2;
    const inP = (x, z) => x > P.minX + 12 && x < P.maxX - 12 && z > P.minZ + 12 && z < P.maxZ - 12 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 2;
    const alley = (fx, fz, from, to) => {
      let k = 0;
      for (let u = from; u < to; u += 15, k++) {
        const x = fx(u), z = fz(u), tx = fx(u + 1) - x, tz = fz(u + 1) - z, tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl;
        const s = k % 2 ? 1 : -1;
        if (k % 2 === 0 && inP(x + nx * s * 2.8, z + nz * s * 2.8)) add('bench', x + nx * s * 2.8, z + nz * s * 2.8, face(-nx * s, -nz * s));
        if (k % 2 === 1 && inP(x - nx * s * 2.6, z - nz * s * 2.6)) add('lamp', x - nx * s * 2.6, z - nz * s * 2.6, 0);
      }
    };
    alley((u) => u, (u) => czP + 60 * Math.sin(u * 0.012), P.minX, P.maxX);
    alley((u) => cxP + 50 * Math.sin(u * 0.015 + 1), (u) => u, P.minZ, P.maxZ);
    alley((u) => POND.x + Math.cos(u / (POND.r + 9)) * (POND.r + 9), (u) => POND.z + Math.sin(u / (POND.r + 9)) * (POND.r + 9), 0, Math.PI * 2 * (POND.r + 9));
    for (let k = 0; k < 900; k++) {
      const x = P.minX + 14 + rnd() * (P.maxX - P.minX - 28), z = P.minZ + 14 + rnd() * (P.maxZ - P.minZ - 28);
      const d = bigParkPathDist(x, z);
      if (!inP(x, z) || d < 4) continue;
      if (k < 60 && d < 12) add('flowerbed', x, z, rnd() * 6.28, flower(), 2 + rnd() * 2, 1, 1 + rnd());
      else if (rnd() < 0.35) shrub(x, z);
    }

    // ---- палисадники у домов пригорода
    for (const b of world.city.buildings) {
      if (b.kind !== 'building' || !b.roof || b.roof.kind !== 'gable') continue;
      const s = world.city.segs[b.segs[0]];
      if (Math.abs(b.x) > HALF + 50 || Math.abs(b.z) > HALF + 50) continue;
      for (let k = 0; k < 2; k++) {
        const sx = rnd() < 0.5 ? -1 : 1, sz = rnd() < 0.5 ? -1 : 1;
        add('bush', s.x + sx * (s.w / 2 + 0.9), s.z + sz * (s.d / 2 - 1 - rnd() * 2), rnd() * 6.28, green(), 0.6 + rnd() * 0.5, 0.6 + rnd() * 0.4, 0.6 + rnd() * 0.5);
      }
      if (rnd() < 0.7) {
        const side = Math.floor(rnd() * 4), a = side * Math.PI / 2;
        const nx = Math.round(Math.sin(a)), nz = Math.round(Math.cos(a));
        add('flowerbed', s.x + nx * (s.w / 2 + 1.1), s.z + nz * (s.d / 2 + 1.1), a, flower(), (nx ? s.d : s.w) * 0.25, 1, 0.7);
      }
    }

    // ---- сетки по чанкам
    const geos = makeGeometries();
    this.mat = createNatureMaterial(this.uTime, this.uNight);
    this.uSun = { value: new THREE.Vector3(0.4, 0.8, 0.3) };
    this.uFog = { value: new THREE.Color(0xa9bccb) };
    this.jetMat = createJetMaterial(this.uTime, this.uNight);
    this.waterMat = createPoolWaterMaterial(this.uTime, this.uNight, this.uSun, this.uFog);
    this.poolMat = createGlowPoolMaterial(0xffd9a0, 0.5);
    const poolGeo = new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2).translate(0, 0.07, 0);
    this.chunks = [];
    for (const gr of groups.values()) {
      const meshes = [], night = [];
      for (const type in gr) {
        const list = gr[type];
        const mesh = new THREE.InstancedMesh(geos[type], this.mat, list.length);
        // Мелкая зелень без теней (заметно дешевле), крупные вещи — с тенями
        mesh.castShadow = type === 'bench' || type === 'lamp' || FOUNTAIN.has(type);
        mesh.userData.small = SMALL.has(type);
        mesh.receiveShadow = true;
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3).fill(1), 3);
        list.forEach((it, i) => { it.mesh = mesh; it.slot = i; mesh.setColorAt(i, _c.set(it.color)); });
        meshes.push(mesh);
        // Вода и струи фонтанов, пятна света фонарей — свои сетки той же раскладки
        if (FOUNTAIN.has(type)) {
          const water = new THREE.InstancedMesh(geos[type + 'Water'], this.waterMat, list.length);
          const jets = new THREE.InstancedMesh(geos[type + 'Jets'], this.jetMat, list.length);
          list.forEach((it) => { it.water = water; it.jets = jets; });
          meshes.push(water, jets);
        }
        if (type === 'lamp') {
          const pool = new THREE.InstancedMesh(poolGeo, this.poolMat, list.length);
          pool.renderOrder = 2;
          list.forEach((it) => { it.pool = pool; });
          meshes.push(pool); night.push(pool);
        }
        list.forEach((it) => this.write(it));
      }
      for (const m of meshes) { m.computeBoundingSphere(); this.scene.add(m); }
      const c = meshes[0].boundingSphere.center;
      this.chunks.push({ meshes, night, x: c.x, z: c.z });
    }
    this.createFireflies();
  }

  // Светлячки в парках: ночью плавают над травой и мерцают
  createFireflies() {
    const pts = [], seeds = [];
    const g = CITY.grid, B = CITY.block, rnd = mulberry32(CITY.seed + 93);
    const put = (x, z) => { pts.push(x, 0.4 + rnd() * 2.2, z); seeds.push(rnd() * 100); };
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      if (blockTypes[j * g + i] !== BLOCK.PARK) continue;
      for (let k = 0; k < 30; k++) put(-HALF + i * B + 14 + rnd() * 72, -HALF + j * B + 14 + rnd() * 72);
    }
    const P = BIG_PARK;
    for (let k = 0; k < 900; k++) put(P.minX + 10 + rnd() * (P.maxX - P.minX - 20), P.minZ + 10 + rnd() * (P.maxZ - P.minZ - 20));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uNight: this.uNight },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float seed; uniform float uTime, uNight; varying float vA;
        void main() {
          vec3 p = position;
          float t = uTime * 0.35 + seed;
          p += vec3(sin(t * 1.3) * 1.6 + sin(t * 0.37) * 2.5, sin(t * 0.9) * 0.6, cos(t * 1.1) * 1.6 + cos(t * 0.29) * 2.5);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // Мерцание: вспыхивают и гаснут каждый в своём ритме
          vA = uNight * pow(max(0.0, sin(uTime * (0.8 + fract(seed) * 0.9) + seed * 7.0)), 3.0);
          gl_PointSize = 90.0 / max(-mv.z, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.45) * a * 2.2, a);
        }`,
    });
    this.fireflies = new THREE.Points(geo, mat);
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);
  }

  write(it) {
    if (it.alive) _m.compose(_v.set(it.x, 0, it.z), _q.setFromAxisAngle(UP, it.rot), _s.set(it.sx, it.sy, it.sz));
    else _m.copy(_zero);
    it.mesh.setMatrixAt(it.slot, _m);
    it.mesh.instanceMatrix.needsUpdate = true;
    for (const extra of [it.water, it.jets, it.pool]) if (extra) { extra.setMatrixAt(it.slot, _m); extra.instanceMatrix.needsUpdate = true; }
  }

  // Ударная волна ломает скамейки и фонари
  impulse(center, radius, force) {
    const W = this.world;
    const x0 = Math.floor((center.x - radius) / 40), x1 = Math.floor((center.x + radius) / 40);
    const z0 = Math.floor((center.z - radius) / 40), z1 = Math.floor((center.z + radius) / 40);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      for (const it of this.cells.get(i * 100000 + j) || []) {
        if (!it.alive) continue;
        const d = Math.hypot(it.x - center.x, it.z - center.z);
        if (d > radius || force * (1 - d / radius) < 7) continue;
        it.alive = false;
        this.write(it);
        const dir = _v.set(it.x - center.x, 0, it.z - center.z).normalize(), f = Math.min(30, force);
        const sz = it.type === 'lamp' ? [0.2, 4, 0.2] : [1.8, 0.5, 0.5];
        W.debris?.spawn(it.x, sz[1] / 2 + 0.3, it.z, sz[0], sz[1], sz[2], dir.x * f, 3 + f * 0.3, dir.z * f, new THREE.Color(0x4a3a2a), 0);
      }
    }
  }

  update(dt, camPos) {
    this.uTime.value += dt;
    if (this.scene.fog) this.uFog.value.copy(this.scene.fog.color);
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - camPos.x, c.z - camPos.z);
      const v = camPos.y < 900 && d < VIEW;
      // Кусты и клумбы — только вблизи
      const vs = camPos.y < 500 && d < VIEW * 0.65;
      for (const m of c.meshes) m.visible = m.userData.small ? vs : v;
      for (const m of c.night) m.visible = v && this.uNight.value > 0.05;
    }
    if (this.fireflies) this.fireflies.visible = this.uNight.value > 0.4 && camPos.y < 400;
  }

  setNight(k, light) {
    this.uNight.value = k; this.poolMat.uniforms.uK.value = k;
    if (light) this.uSun.value.copy(light);
  }

  reset() { for (const it of this.items) if (!it.alive) { it.alive = true; this.write(it); } }
}

const _c = new THREE.Color();

// Материал: tint — цвет экземпляра (цветы, оттенок зелени), glow — светится ночью (плафоны),
// sway — покачивание (кусты и цветы на ветру)
function createNatureMaterial(uTime, uNight) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uNight = uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nattribute float glow;\nattribute float sway;\nuniform float uTime;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float ph = 0.0;
          #ifdef USE_INSTANCING
            ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          #endif
          transformed.x += sin(uTime * 1.7 + ph) * 0.05 * sway;
          transformed.z += cos(uTime * 1.3 + ph) * 0.04 * sway;
        }`)
      .replace('#include <color_vertex>', `
        vColor.rgb = color.rgb;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, tint);
        #endif
        vGlow = glow;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * vGlow * mix(0.15, 3.2, uNight);`);
  };
  return mat;
}

// Струи фонтана (атрибут kind): 0 — падающая плёнка-«зонтик», струйки бегут вниз; 1 — брызги у воды;
// 2 — дуга и бьющая вверх струя, капли бегут по ходу. pulse ≥ 0 — струя из-под плитки
// поднимается и опадает со своим сдвигом. Ночью вода подсвечена снизу.
function createJetMaterial(uTime, uNight) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uNight },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float kind; attribute float pulse; uniform float uTime; varying vec2 vUv; varying float vKind;
      void main() {
        vUv = uv; vKind = kind;
        vec4 p = vec4(position, 1.0);
        if (pulse >= 0.0) p.y *= 0.15 + 0.85 * smoothstep(-0.5, 1.0, sin(uTime * 1.1 + pulse));
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `uniform float uTime, uNight; varying vec2 vUv; varying float vKind;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float a;
        if (vKind < 0.5) {
          float streak = 0.5 + 0.5 * sin(vUv.x * 62.83 + sin(vUv.y * 9.0 + uTime * 3.0) * 1.5);
          float flow = 0.55 + 0.45 * sin(vUv.y * 22.0 + uTime * 9.0 + vUv.x * 12.0);
          a = streak * flow * 0.55 * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        } else if (vKind < 1.5) {
          float n = noise(vec2(vUv.x * 70.0, vUv.y * 4.0 - uTime * 5.0)) * noise(vec2(vUv.x * 31.0 + 3.0, vUv.y * 3.0 - uTime * 2.6));
          a = smoothstep(0.1, 0.45, n) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.5) * 0.85;
        } else {
          float flow = 0.6 + 0.4 * sin(vUv.y * 34.0 - uTime * 13.0 + vUv.x * 6.28);
          float drops = smoothstep(0.35, 0.7, noise(vec2(vUv.x * 12.0, vUv.y * 40.0 - uTime * 16.0)));
          a = mix(flow, drops, smoothstep(0.6, 1.0, vUv.y)) * 0.62 * smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        }
        vec3 c = vec3(0.88, 0.94, 1.0) * mix(1.0, 0.2, uNight) + vec3(0.35, 0.62, 1.0) * uNight;
        gl_FragColor = vec4(c, a);
      }`,
  });
}

// Вода в чашах фонтанов (атрибут wave = вид, радиус кольца падающей воды, радиус и число точек,
// куда бьют струи): рябь, кольца от падающей воды и пена, плитка дна сквозь воду с бликами-каустикой,
// отражение неба по Френелю, блик солнца, ночью — подводная подсветка. Вид 2 — мокрая плитка
// «сухого» фонтана: тонкая плёнка, капли и решётки струй.
function createPoolWaterMaterial(uTime, uNight, uSun, uFog) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uNight, uSun, uFog },
    vertexShader: `attribute vec4 wave; varying vec4 vWave; varying vec2 vL; varying vec3 vW;
      void main() {
        vWave = wave; vL = position.xz;
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        vec4 w = modelMatrix * p;
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `uniform float uTime, uNight; uniform vec3 uSun, uFog;
      varying vec4 vWave; varying vec2 vL; varying vec3 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      // Расстояние до ближайшей из n точек на окружности радиуса r
      float spotD(vec2 p, float r, float n) {
        float sec = 6.2832 / n, a = atan(p.y, p.x);
        a = mod(a + sec * 0.5, sec) - sec * 0.5;
        return length(vec2(cos(a), sin(a)) * length(p) - vec2(r, 0.0));
      }
      float wh(vec2 p) {
        float t = uTime;
        float v = sin(p.x * 3.1 + t * 1.7) * 0.25 + sin(p.y * 2.7 - t * 1.3) * 0.25
          + sin((p.x + p.y) * 5.3 + t * 2.9) * 0.12 + sin((p.x - p.y) * 7.9 - t * 3.7) * 0.08;
        if (vWave.y > 0.0) {
          float e = length(p) - vWave.y;
          v += sin(abs(e) * 13.0 - t * 7.0) * exp(-abs(e) * 1.1) * 0.9;
        }
        if (vWave.w > 0.0) {
          float s = spotD(p, vWave.z, vWave.w);
          v += sin(s * 16.0 - t * 8.0) * exp(-s * 2.2) * 0.8;
        }
        if (vWave.x > 1.5) {
          vec2 q = p * 1.3, c = floor(q);
          vec2 f = fract(q) - 0.5 - (vec2(hash(c), hash(c + 5.3)) - 0.5) * 0.5;
          float ph = fract(t * 0.6 + hash(c + 1.7)), rr = length(f) - ph * 0.45;
          v += sin(rr * 45.0) * exp(-abs(rr) * 18.0) * (1.0 - ph) * 0.7;
        }
        return v;
      }
      void main() {
        vec2 p = vL;
        float e = 0.04, amp = vWave.x > 1.5 ? 0.012 : 0.03;
        vec3 N = normalize(vec3(-(wh(p + vec2(e, 0.0)) - wh(p - vec2(e, 0.0))) / (2.0 * e) * amp, 1.0,
          -(wh(p + vec2(0.0, e)) - wh(p - vec2(0.0, e))) / (2.0 * e) * amp));
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        float day = 1.0 - uNight * 0.92;
        vec3 sky = mix(uFog, vec3(0.3, 0.5, 0.82) * day, smoothstep(0.0, 0.6, R.y));
        vec2 tp = p + N.xz * 0.12;
        vec3 bottom, glow;
        if (vWave.x > 1.5) {
          float gr = min(length(p), min(spotD(p, 2.0, 6.0), spotD(p, 4.0, 12.0)));
          bottom = mix(vec3(0.03), vec3(0.15, 0.15, 0.16), smoothstep(0.13, 0.16, gr));
          fres = fres * 0.7 + 0.22;
          glow = vec3(0.6, 0.8, 1.0) * exp(-gr * gr * 25.0) * 1.6;
        } else {
          vec2 g = abs(fract(tp * 2.2) - 0.5);
          bottom = mix(vec3(0.15, 0.32, 0.34), vec3(0.11, 0.25, 0.28), smoothstep(0.45, 0.49, max(g.x, g.y)));
          float cau = pow(0.5 + 0.5 * sin(tp.x * 9.0 + uTime * 1.1 + sin(tp.y * 7.3 - uTime * 0.9) * 1.6), 8.0)
            * pow(0.5 + 0.5 * sin(tp.y * 9.4 - uTime * 1.3 + sin(tp.x * 6.7 + uTime) * 1.6), 8.0);
          bottom += cau * 0.45;
          float L = vWave.y > 0.0 ? exp(-pow(length(p) - vWave.y * 1.15, 2.0) * 0.8) : 0.6;
          glow = vec3(0.35, 0.65, 1.0) * (0.25 + L * 0.9);
        }
        vec3 col = mix(bottom * day, sky, fres) + glow * uNight;
        float sp = pow(max(dot(R, normalize(uSun)), 0.0), 220.0) * 6.0 * smoothstep(-0.02, 0.1, uSun.y) * (1.0 - uNight);
        col += vec3(1.0, 0.95, 0.85) * sp;
        float fo = 0.0;
        if (vWave.y > 0.0) fo += exp(-abs(length(p) - vWave.y) * 6.0);
        if (vWave.w > 0.0) fo += exp(-spotD(p, vWave.z, vWave.w) * 7.0) * 0.8;
        fo *= 0.55 + 0.45 * sin(p.x * 23.0 + uTime * 6.0) * sin(p.y * 19.0 - uTime * 5.0);
        col = mix(col, vec3(0.9, 0.94, 0.96) * max(day, 0.35), clamp(fo, 0.0, 1.0) * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function makeGeometries() {
  const part = (geo, color, { tint = 0, glow = 0, sway = 0 } = {}) => {
    if (geo.index) geo = geo.toNonIndexed();
    if (geo.attributes.uv) geo.deleteAttribute('uv');
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const n = geo.attributes.position.count, c = new THREE.Color(color), P = geo.attributes.position;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n).fill(tint), 1));
    geo.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
    const sw = new Float32Array(n);
    if (sway) for (let i = 0; i < n; i++) sw[i] = Math.max(0, P.getY(i)) * sway;
    geo.setAttribute('sway', new THREE.BufferAttribute(sw, 1));
    return geo;
  };
  const B = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const C = (rt, rb, h, x, y, z, s = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open).translate(x, y, z);
  const M = (l) => mergeGeometries(l);
  const ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);
  const STONE = 0xc9c2b4, RIM = 0xddd6c9, STEP = 0xaea697;
  // Струя (см. createJetMaterial): along — у трубки длина идёт по u, меняем местами с v
  const jet = (geo, kind, pulse = -1, along = false) => {
    if (geo.index) geo = geo.toNonIndexed();
    const n = geo.attributes.position.count, uv = geo.attributes.uv;
    if (along) for (let i = 0; i < n; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
    geo.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
    geo.setAttribute('pulse', new THREE.BufferAttribute(new Float32Array(n).fill(pulse), 1));
    return geo;
  };
  const sheet = (rt, rb, h, y, kind = 0, s = 24) => jet(new THREE.CylinderGeometry(rt, rb, h, s, 1, true).translate(0, y, 0), kind);
  // Дуга струи от сопла (r0, y0) к точке падения (r1, y1) с подъёмом top, по азимуту phi
  const arc = (phi, r0, y0, r1, y1, top, rad = 0.045) => {
    const sx = Math.sin(phi), sz = Math.cos(phi), pts = [];
    for (let k = 0; k <= 16; k++) {
      const u = k / 16, r = r0 + (r1 - r0) * u;
      pts.push(new THREE.Vector3(sx * r, y0 + (y1 - y0) * u + 4 * top * u * (1 - u), sz * r));
    }
    return jet(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, rad, 5, false), 2, -1, true);
  };
  // Зеркало воды (см. createPoolWaterMaterial)
  const pool = (r, y, segs, kind, ringR = 0, spotR = 0, spotN = 0) => {
    const g = new THREE.CircleGeometry(r, segs).rotateX(-Math.PI / 2).translate(0, y, 0);
    const n = g.attributes.position.count, w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) w.set([kind, ringR, spotR, spotN], i * 4);
    g.setAttribute('wave', new THREE.BufferAttribute(w, 4));
    return g;
  };
  // Чаша — профиль вращения [радиус, высота] от дна у оси через бортик наружу
  const bowl = (pts, segs) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const ring = (n, f) => Array.from({ length: n }, (_, k) => f(k / n * Math.PI * 2, k));
  const fountains = {};

  // Классический: ступень, чаша с бортиком, колонна с поясом, верхняя чаша, навершие;
  // вокруг колонны в нижней чаше бьют восемь невысоких струй
  fountains.fountain = M([
    part(C(4.9, 5.0, 0.12, 0, 0.06, 0, 32), STEP),
    part(bowl([[0, 0.25], [3.95, 0.25], [4.0, 0.74], [4.1, 0.8], [4.45, 0.8], [4.55, 0.72], [4.45, 0.1]], 32), STONE),
    part(C(0.35, 0.45, 2.0, 0, 1.3, 0, 12), STONE),
    part(C(0.5, 0.5, 0.14, 0, 1.55, 0, 12), RIM),
    part(bowl([[0, 2.3], [1.15, 2.36], [1.3, 2.5], [1.42, 2.5], [1.44, 2.44], [0.45, 2.12]], 20), STONE),
    part(C(0.12, 0.18, 0.7, 0, 2.8, 0, 8), STONE),
  ]);
  fountains.fountainWater = M([pool(4.15, 0.62, 48, 0, 3.18, 1.8, 8), pool(1.22, 2.45, 24, 1, 1.0)]);
  fountains.fountainJets = M([
    sheet(0.08, 0.12, 1.6, 3.9, 2, 10),
    sheet(0.15, 1.25, 1.1, 3.1, 0, 18),
    sheet(1.3, 3.5, 2.2, 1.4),
    sheet(3.38, 3.15, 0.5, 0.86, 1, 32),
    ...ring(8, (a) => sheet(0.03, 0.05, 0.8, 0.95, 2, 6).translate(Math.sin(a) * 1.8, 0, Math.cos(a) * 1.8)),
  ]);

  // Ярусный: восьмигранная чаша, на углах сопла бьют дугами к центру, две чаши друг над другом
  const T = 0xbdb5a6;
  fountains.fountainTier = M([
    part(C(5.9, 6.0, 0.12, 0, 0.06, 0, 8), STEP),
    part(bowl([[0, 0.25], [4.95, 0.25], [5.0, 0.78], [5.1, 0.84], [5.45, 0.84], [5.55, 0.76], [5.4, 0.1]], 8), T),
    ...ring(8, (a) => part(C(0.07, 0.1, 0.22, Math.sin(a) * 5.25, 0.94, Math.cos(a) * 5.25, 6), 0x8a7a5a)),
    part(C(0.6, 0.85, 1.6, 0, 1.4, 0, 8), T),
    part(bowl([[0, 2.0], [1.85, 2.2], [2.0, 2.42], [2.18, 2.42], [2.2, 2.36], [0.7, 1.92]], 16), T),
    part(C(0.25, 0.35, 1.2, 0, 2.95, 0, 8), T),
    part(bowl([[0, 3.55], [0.9, 3.62], [1.0, 3.82], [1.12, 3.82], [1.14, 3.76], [0.35, 3.5]], 14), T),
    part(C(0.1, 0.15, 0.5, 0, 4.05, 0, 8), T),
    part(ico(0.14, 1).translate(0, 4.35, 0), RIM),
  ]);
  fountains.fountainTierWater = M([pool(5.15, 0.66, 8, 0, 3.07, 3.7, 8), pool(2.0, 2.36, 24, 1, 1.75), pool(1.0, 3.76, 18, 1, 0)]);
  fountains.fountainTierJets = M([
    sheet(0.06, 0.09, 1.0, 4.9, 2, 8),
    sheet(1.1, 1.75, 1.5, 3.05, 0, 18),
    sheet(2.18, 3.2, 2.0, 1.4),
    sheet(3.25, 3.0, 0.5, 0.9, 1, 32),
    ...ring(8, (a) => arc(a, 5.25, 1.02, 3.7, 0.66, 1.3)),
    ...ring(8, (a) => sheet(0.3, 0.12, 0.3, 0.8, 1, 10).translate(Math.sin(a) * 3.7, 0, Math.cos(a) * 3.7)),
  ]);

  // «Сухой» фонтан: гранитный круг с кольцами, струи из решёток в плитке поднимаются
  // и опадают волной по кругу (в нём бегают дети)
  fountains.fountainSplash = M([
    part(C(6.3, 6.4, 0.08, 0, 0.04, 0, 40), 0x8f8b86),
    part(C(6.15, 6.15, 0.09, 0, 0.045, 0, 40), 0xb9b3a8),
    part(C(5.2, 5.2, 0.1, 0, 0.05, 0, 40), 0x5d5a57),
  ]);
  fountains.fountainSplashWater = pool(5.05, 0.105, 48, 2);
  fountains.fountainSplashJets = M([
    jet(new THREE.CylinderGeometry(0.07, 0.1, 3.2, 10, 1, true).translate(0, 1.6, 0), 2, 0),
    sheet(0.35, 0.12, 0.3, 0.25, 1, 10),
    // шестёрка — от оси x, как решётки в шейдере воды
    ...ring(6, (a, k) => jet(new THREE.CylinderGeometry(0.05, 0.07, 2.0, 8, 1, true).translate(Math.cos(a) * 2, 1.0, Math.sin(a) * 2), 2, 2 + k * 1.05)),
    ...ring(12, (a, k) => jet(new THREE.CylinderGeometry(0.04, 0.06, 1.3, 6, 1, true).translate(Math.sin(a) * 4, 0.65, Math.cos(a) * 4), 2, k * 0.52)),
    ...ring(6, (a) => sheet(0.22, 0.08, 0.2, 0.2, 1, 8).translate(Math.cos(a) * 2, 0, Math.sin(a) * 2)),
  ]);
  const bench = M([
    part(B(1.8, 0.07, 0.45, 0, 0.45, 0), 0x7a5a3a), part(B(1.8, 0.4, 0.06, 0, 0.75, -0.22), 0x7a5a3a),
    part(B(0.07, 0.45, 0.45, -0.8, 0.22, 0), 0x2b2e32), part(B(0.07, 0.45, 0.45, 0.8, 0.22, 0), 0x2b2e32),
  ]);
  const lamp = M([
    part(C(0.07, 0.09, 3.6, 0, 1.8, 0, 8), 0x22262a), part(C(0.18, 0.12, 0.12, 0, 3.6, 0, 8), 0x22262a),
    part(C(0.22, 0.16, 0.45, 0, 3.88, 0, 8), 0xfff2d8, { glow: 1 }), part(new THREE.ConeGeometry(0.3, 0.25, 8).translate(0, 4.22, 0), 0x22262a),
  ]);
  // Клумба 1×1 (масштабируется): бордюр, земля, низкая зелень и цветы на стеблях разной высоты —
  // чашечки и шарики (цвет экземпляра)
  const fl = [part(B(1, 0.22, 1, 0, 0.11, 0), 0xb8b0a0), part(B(0.9, 0.04, 0.9, 0, 0.23, 0), 0x4a3424)];
  const r = mulberry32(5);
  for (let k = 0; k < 9; k++) fl.push(part(ico(0.13, 0).scale(1, 0.6, 1).translate((r() - 0.5) * 0.75, 0.29, (r() - 0.5) * 0.75), k % 2 ? 0x3f7a2c : 0x335f25, { sway: 0.3 }));
  for (let k = 0; k < 18; k++) {
    const x = (r() - 0.5) * 0.8, z = (r() - 0.5) * 0.8, h = 0.12 + r() * 0.22;
    fl.push(part(B(0.015, h, 0.015, x, 0.25 + h / 2, z), 0x3f7a2c, { sway: 0.4 }));
    const head = k % 3 ? new THREE.ConeGeometry(0.055, 0.08, 6, 1, true).rotateX(Math.PI) : new THREE.OctahedronGeometry(0.06);
    fl.push(part(head.translate(x, 0.27 + h, z), 0xffffff, { tint: 1, sway: 0.4 }));
  }
  const flowerbed = M(fl);
  // Куст из нескольких масс: светлая макушка, тени в глубине (оттенок — цвет экземпляра)
  const bush = M([
    part(ico(0.9, 1).scale(1, 0.75, 1).translate(0, 0.6, 0), 0xffffff, { tint: 1, sway: 0.25 }),
    part(ico(0.6, 1).translate(0.55, 0.5, 0.25), 0xd2d2d2, { tint: 1, sway: 0.25 }),
    part(ico(0.55, 1).translate(-0.5, 0.45, -0.3), 0xc4c4c4, { tint: 1, sway: 0.25 }),
    part(ico(0.42, 0).translate(0.15, 1.05, -0.15), 0xffffff, { tint: 1, sway: 0.25 }),
  ]);
  // Цветущий куст: листва своя, цветы — цвет экземпляра
  const bl = [
    part(ico(0.85, 1).scale(1, 0.8, 1).translate(0, 0.65, 0), 0x3a6a2a, { sway: 0.25 }),
    part(ico(0.55, 1).translate(0.5, 0.5, 0.3), 0x2f5a22, { sway: 0.25 }),
    part(ico(0.5, 1).translate(-0.45, 0.55, -0.25), 0x335f25, { sway: 0.25 }),
  ];
  for (let k = 0; k < 40; k++) {
    const a = r() * Math.PI * 2, y = r() * 0.95 - 0.15, q = Math.sqrt(1 - y * y);
    bl.push(part(new THREE.OctahedronGeometry(0.075).translate(Math.cos(a) * q * 0.87, 0.65 + y * 0.7, Math.sin(a) * q * 0.87), 0xffffff, { tint: 1, sway: 0.25 }));
  }
  const bloom = M(bl);
  // Декоративная трава: пучок узких листьев веером, у части — светлые метёлки
  const gr = [];
  for (let k = 0; k < 11; k++) {
    const a = k / 11 * Math.PI * 2 + r() * 0.4, h = 0.8 + r() * 0.5, lean = 0.2 + r() * 0.25;
    gr.push(part(new THREE.ConeGeometry(0.06, h, 3).translate(0, h / 2, 0).rotateZ(lean).rotateY(a), 0xffffff, { tint: 1, sway: 0.6 }));
    if (k % 3 === 0) gr.push(part(new THREE.ConeGeometry(0.04, 0.25, 4).translate(0, h + 0.05, 0).rotateZ(lean).rotateY(a), 0xe6dcbc, { sway: 0.6 }));
  }
  const grass = M(gr);
  // Стриженый шар в бетонной кадке
  const topiary = M([
    part(B(1.1, 0.6, 1.1, 0, 0.3, 0), 0x9a958c), part(B(1.16, 0.06, 1.16, 0, 0.62, 0), 0xb3ada2),
    part(B(1.0, 0.04, 1.0, 0, 0.62, 0), 0x3b2a1c), part(C(0.06, 0.07, 0.5, 0, 0.85, 0, 6), 0x5a4030),
    part(ico(0.55, 2).translate(0, 1.45, 0), 0xffffff, { tint: 1 }),
  ]);
  const hedge = part(B(1, 0.9, 0.8, 0, 0.45, 0), 0xffffff, { tint: 1 });
  return { ...fountains, bench, lamp, flowerbed, bush, bloom, grass, topiary, hedge };
}
