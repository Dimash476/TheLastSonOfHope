import * as THREE from 'three';
import { U, PBR_GLSL, addCloudShade, patch, use } from './shared.js';
import { DETAIL_GLSL, heightHi } from './detail.js';
import { HI, TERRAIN_RES as N, terrainHeights } from '../world/layout.js';
import { WORLD } from '../config.js';

// Горы новой графики. Сетка высот — после гидравлической эрозии (gfx/worker.js), поверх неё — гладкая форма
// и ложбины с камнями (gfx/detail.js). Вблизи рельеф рисует clip map: пять вложенных квадратов вокруг камеры,
// клетка от 2,7 м под ногами до 43 м в 3,5 км; дальше — прежние плитки, но с теми же нормалями и материалами.
// Материалы смешиваются по месту: камень на кручах, осыпь под ними, трава на пологом, снег на высоте, земля по руслам.
// Герой ходит ровно по тому, что видит: та же функция высоты считается и на процессоре (heightHi через HI.fn).
const W = N + 1, SIZE = WORLD.terrainSize, CELL = SIZE / N;
const LEVELS = 5, G = 80, C0 = CELL / 32;          // уровней, клеток до края, клетка нулевого уровня

const T = {   // униформы рельефа
  uTH: { value: null }, uTG: { value: null }, uTC: { value: null }, uTM: { value: null },
  uClip: { value: new THREE.Vector4(0, 0, 0, 0) },   // квадрат clip map: центр, полсторона, сила мелкого рельефа
  uLev: { value: Array.from({ length: LEVELS }, () => new THREE.Vector4()) },
};
const COMMON = /* glsl */`
  uniform highp sampler2D uTG; uniform vec4 uClip;
  vec2 tUV(vec2 p) { return (p / ${SIZE.toFixed(1)} + 0.5) * ${N.toFixed(1)} / ${W.toFixed(1)} + 0.5 / ${W.toFixed(1)}; }
  ${DETAIL_GLSL}`;

export class GfxTerrain {
  constructor({ scene, env, terrainFX, trees }) {
    Object.assign(this, { scene, env, fx: terrainFX, trees });
    this.on = false;
    this.fade = 0;
    const mat = env.terrainMat;
    const base = mat.onBeforeCompile;
    this.clipMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    this.clipMat.onBeforeCompile = (s, r) => base.call(mat, s, r);
    patch(mat, 'terrain', (s) => { surface(s, false); addCloudShade(s); });
    patch(this.clipMat, 'clip', (s) => { clipVertex(s); surface(s, true); addCloudShade(s); });
    this.meshes = this.buildClip();
  }

  // ---------------------------------------------------------------- данные
  // Готово из потока: высоты после эрозии, маска гор, сток. Собираем текстуры
  setData({ H, M, flow }) {
    this.data = { H, M, M0: M.slice(), flow };
    this.orig0 = this.fx.orig;            // горы без эрозии — для других режимов
    const tex = (data, format, type, filter) => {
      const t = new THREE.DataTexture(data, W, W, format, type);
      t.minFilter = t.magFilter = filter; t.generateMipmaps = false; t.needsUpdate = true;
      return t;
    };
    this.hTex = tex(new Float32Array(W * W), THREE.RedFormat, THREE.FloatType, THREE.NearestFilter);
    this.gTex = tex(new Uint16Array(W * W * 4), THREE.RGBAFormat, THREE.HalfFloatType, THREE.LinearFilter);
    this.cTex = tex(new Uint8Array(W * W * 4), THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    this.mTex = tex(new Uint8Array(W * W * 4), THREE.RGBAFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    T.uTH.value = this.hTex; T.uTG.value = this.gTex; T.uTC.value = this.cTex; T.uTM.value = this.mTex;
    // Где вообще есть горы: крупная сетка по 16 клеток — clip map включается только рядом с ними
    const B = this.B = Math.ceil(W / 16), box = this.box = new Uint8Array(B * B);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) if (M[j * W + i] > 0.02) box[(j >> 4) * B + (i >> 4)] = 1;
  }
  get ready() { return !!this.data; }

  // Поставить горы после эрозии или вернуть прежние. Проломы сохраняются: переносим, сколько было срезано
  setOn(on) {
    if (on === this.on || !this.data) return;
    this.on = on;
    const fx = this.fx, H = terrainHeights, from = fx.orig, to = on ? this.data.H : this.orig0;
    for (let k = 0; k < H.length; k++) {
      const cut = from[k] - H[k];
      H[k] = cut > 0.01 ? Math.min(to[k], H[k] + Math.max(0, to[k] - from[k])) : to[k];
    }
    fx.orig = to;
    HI.fn = on ? (x, z, fx1, fz1, tri) => heightHi(H, this.data.M, N, CELL, x, z, fx1, fz1, tri) : null;
    fx.refresh(0, 0, N, N);
    if (on) this.sync(0, 0, N, N, true);
    this.trees.reseat();
  }

  // Перенести прямоугольник сетки в текстуры (после разлома — только его)
  sync(i0, j0, i1, j1, all = false) {
    const H = terrainHeights, { M, M0, flow } = this.data, D = this.env.terrainData, O = this.fx.orig;
    const h = this.hTex.image.data, g = this.gTex.image.data, c = this.cTex.image.data, m = this.mTex.image.data, hf = THREE.DataUtils.toHalfFloat;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * W + i, k4 = k * 4;
      h[k] = H[k];
      // Свежий скол: ложбин воды на нём ещё нет, форма грубее
      const cut = O[k] - H[k];
      M[k] = cut > 2 ? M0[k] * (1 - 0.55 * Math.min(1, cut / 40)) : M0[k];
      const x0 = Math.max(0, i - 1), x1 = Math.min(N, i + 1), z0 = Math.max(0, j - 1), z1 = Math.min(N, j + 1);
      g[k4] = hf(clampS((H[j * W + x1] - H[j * W + x0]) / (2 * CELL))); g[k4 + 1] = hf(clampS((H[z1 * W + i] - H[z0 * W + i]) / (2 * CELL)));
      g[k4 + 2] = hf(M[k]); g[k4 + 3] = hf(flow[k]);
      for (let q = 0; q < 3; q++) c[k4 + q] = Math.sqrt(Math.min(1, Math.max(0, D.colors[k * 3 + q]))) * 255 + 0.5;
      c[k4 + 3] = cut > 2 ? 255 * Math.min(1, cut / 40) : 0;
      m[k4] = D.farm[k] * 255; m[k4 + 1] = D.meadow[k] * 255; m[k4 + 3] = 255;
    }
    if (all) { for (const t of [this.hTex, this.gTex, this.cTex, this.mTex]) t.needsUpdate = true; return; }
    (this.rects = this.rects || []).push([i0, j0, i1, j1]);
  }
  // Кусок текстуры — прямо в видеопамять, без перезаливки всей сетки
  upload(R) {
    if (!this.rects) return;
    const gl = R.getContext();
    for (const [i0, j0, i1, j1] of this.rects) for (const [t, f, ty] of [[this.hTex, gl.RED, gl.FLOAT], [this.gTex, gl.RGBA, gl.HALF_FLOAT], [this.cTex, gl.RGBA, gl.UNSIGNED_BYTE], [this.mTex, gl.RGBA, gl.UNSIGNED_BYTE]]) {
      const id = R.properties.get(t).__webglTexture;
      if (!id) { t.needsUpdate = true; continue; }
      R.state.activeTexture(gl.TEXTURE0); R.state.bindTexture(gl.TEXTURE_2D, id);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, i0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, j0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, i0, j0, i1 - i0 + 1, j1 - j0 + 1, f, ty, t.image.data);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    }
    this.rects = null;
  }

  // ---------------------------------------------------------------- clip map
  // Четыре четверти (чтобы не считать то, что за спиной), в каждой — все пять уровней. Вершина: клетка и номер уровня
  buildClip() {
    const out = [];
    for (let q = 0; q < 4; q++) {
      const pos = [], idx = [], qx = q & 1, qz = q >> 1;
      for (let l = 0; l < LEVELS; l++) {
        const at = pos.length / 3, a0 = qx ? 0 : -G, b0 = qz ? 0 : -G, V = G + 1, hole = l ? G / 2 - 2 : -1;
        for (let b = 0; b <= G; b++) for (let a = 0; a <= G; a++) pos.push(a0 + a, l, b0 + b);
        for (let b = 0; b < G; b++) for (let a = 0; a < G; a++) {
          const x = a0 + a, z = b0 + b;
          if (x >= -hole && x < hole && z >= -hole && z < hole) continue;
          const p = at + b * V + a;
          idx.push(p, p + V, p + 1, p + V, p + V + 1, p + 1);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
      const m = new THREE.Mesh(geo, this.clipMat);
      m.receiveShadow = true; m.frustumCulled = false; m.visible = false; m.matrixAutoUpdate = false;
      m.userData = { qx, qz };
      this.scene.add(m);
      out.push(m);
    }
    return out;
  }
  near(x, z, r) {
    const f = (v) => Math.floor((v / SIZE + 0.5) * N / 16), B = this.B;
    const i0 = Math.max(0, f(x - r)), i1 = Math.min(B - 1, f(x + r)), j0 = Math.max(0, f(z - r)), j1 = Math.min(B - 1, f(z + r));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.box[j * B + i]) return true;
    return false;
  }
  update(dt, camera, frustum, R) {
    const p = camera.position, half = G * C0 * 2 ** (LEVELS - 1), lim = SIZE / 2 - half - CELL;
    if (this.on) this.upload(R);
    const above = this.on ? p.y - terrainHeights[nodeAt(p)] : 1e9;
    const want = this.on && this.near(p.x, p.z, half * 0.95) && Math.abs(p.x) < lim && Math.abs(p.z) < lim;
    this.fade = want ? 1 - THREE.MathUtils.smoothstep(above, 3800, 5600) : 0;
    const show = this.fade > 0;
    U.uGfx.value.y = this.on ? 1 : 0;
    T.uClip.value.w = this.fade;
    if (!show) { T.uClip.value.z = 0; for (const m of this.meshes) m.visible = false; return; }
    let cx = 0, cz = 0;
    for (let l = 0; l < LEVELS; l++) {
      const c = C0 * 2 ** l;
      cx = Math.round(p.x / (2 * c)) * 2 * c; cz = Math.round(p.z / (2 * c)) * 2 * c;
      T.uLev.value[l].set(cx, cz, c, l ? G * c / 2 : 0);
    }
    for (let l = 1; l < LEVELS; l++) { const a = T.uLev.value[l - 1]; T.uLev.value[l].w = G * a.z; }
    T.uClip.value.x = cx; T.uClip.value.y = cz; T.uClip.value.z = half;
    for (const m of this.meshes) {
      const { qx, qz } = m.userData;
      _b.min.set(qx ? cx - 50 : cx - half, p.y - 6000, qz ? cz - 50 : cz - half); _b.max.set(qx ? cx + half : cx + 50, p.y + 6000, qz ? cz + half : cz + 50);
      m.visible = frustum.intersectsBox(_b);
    }
  }
}
const _b = new THREE.Box3();
const clampS = (v) => Math.max(-20, Math.min(20, v));
const nodeAt = (p) => Math.max(0, Math.min(N, Math.round((p.z / SIZE + 0.5) * N))) * W + Math.max(0, Math.min(N, Math.round((p.x / SIZE + 0.5) * N)));

// ---------------------------------------------------------------- шейдеры
function clipVertex(s) {
  Object.assign(s.uniforms, { uTH: T.uTH, uTC: T.uTC, uTM: T.uTM, uLev: T.uLev });
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>
      uniform highp sampler2D uTH; uniform sampler2D uTC, uTM; uniform vec4 uLev[${LEVELS}];
      flat varying vec4 vHole; vec3 gP, gN;
      ${COMMON}
      float nd(ivec2 q) { return texelFetch(uTH, clamp(q, ivec2(0), ivec2(${N})), 0).r; }
      vec4 cw(float t) { float a = t * t, b = a * t; return vec4(-0.5 * t + a - 0.5 * b, 1.0 - 2.5 * a + 1.5 * b, 0.5 * t + 2.0 * a - 1.5 * b, -0.5 * a + 0.5 * b); }
      float hiH(vec2 p, float px, float k, out vec2 g) {
        vec2 f = (p / ${SIZE.toFixed(1)} + 0.5) * ${N.toFixed(1)}, i = floor(f), u = f - i; ivec2 q = ivec2(i);
        float a = nd(q), b = nd(q + ivec2(1, 0)), c = nd(q + ivec2(0, 1)), d = nd(q + ivec2(1, 1));
        float tri = u.x + u.y <= 1.0 ? a + (b - a) * u.x + (c - a) * u.y : d + (c - d) * (1.0 - u.x) + (b - d) * (1.0 - u.y);
        vec4 t = textureLod(uTG, tUV(p), 0.0); g = t.xy;
        if (t.z <= 0.002 || k <= 0.0) return tri;
        vec4 wx = cw(u.x), wy = cw(u.y); float h = 0.0;
        for (int j = 0; j < 4; j++) {
          float r = 0.0;
          for (int e = 0; e < 4; e++) r += wx[e] * nd(q + ivec2(e - 1, j - 1));
          h += wy[j] * r;
        }
        vec2 dg; h = mix(tri, h, t.z) + terrainDetail(p, t.xy, t.z, px, dg); g += dg;
        return mix(tri, h, k);
      }`)
    .replace('#include <beginnormal_vertex>', `
      {
        vec4 L = uLev[int(position.y + 0.5)]; vec2 gr = position.xz, w0 = L.xy + gr * L.z;
        // К краю уровня вершины съезжают на сетку соседнего, более крупного: ни щелей, ни скачков
        vec2 ad = abs(w0 - cameraPosition.xz) / (L.z * ${G.toFixed(1)});
        float k = smoothstep(0.68, 0.93, max(ad.x, ad.y));
        gr -= mod(abs(gr), 2.0) * k;
        vec2 p = L.xy + gr * L.z, g;
        vec2 od = abs(p - uClip.xy) / uClip.z;
        float far = 1.0 - smoothstep(0.80, 0.97, max(od.x, od.y));    // у внешнего края — ровно прежние плитки
        gP = vec3(p.x, hiH(p, L.z * (1.0 + k), far * uClip.w, g), p.y); gN = normalize(vec3(-g.x, 1.0, -g.y));
        float hc = position.y > 0.5 ? L.w : 0.0; vec4 F = position.y > 0.5 ? uLev[int(position.y + 0.5) - 1] : vec4(0.0);
        vHole = vec4(F.xy, hc - F.z * 1.6, 0.0);    // чуть внахлёст: без просветов на стыке
      }
      vec3 objectNormal = gN;`)
    .replace('#include <begin_vertex>', 'vec3 transformed = gP;')
    .replace('#include <color_vertex>', `{ vec4 c = textureLod(uTC, tUV(gP.xz), 0.0); vColor = c.rgb * c.rgb; }`)
    .replace('vFarm = farm;\nvMeadow = meadow;', '{ vec4 m = textureLod(uTM, tUV(vTPos.xz), 0.0); vFarm = m.r; vMeadow = m.g; }')
    .replace('attribute float farm;\nattribute float meadow;', '');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nflat varying vec4 vHole;')
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n{ vec2 hq = abs(vTPos.xz - vHole.xy); if (max(hq.x, hq.y) < vHole.z) discard; }');
}

function surface(s, clip) {
  Object.assign(s.uniforms, { uTG: T.uTG, uTC: T.uTC, uClip: T.uClip });
  use(s, 'uGfx', 'uGWeather', 'uPbrA', 'uPbrN');
  let f = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PBR_GLSL + COMMON + `
    uniform sampler2D uTC;
    float gTR = -1.0, gTAO = 1.0; vec3 gTN = vec3(0.0);
    vec4 sA(vec2 uv, float l, vec2 dx, vec2 dy) { vec4 c = textureGrad(uPbrA, vec3(uv, l), dx, dy); c.rgb *= c.rgb; return c; }
    vec4 sN(vec2 uv, float l, vec2 dx, vec2 dy) { vec4 n = textureGrad(uPbrN, vec3(uv, l), dx, dy); n.xy = n.xy * 2.0 - 1.0; return n; }
    // Слой, положенный сверху: цвет относительно среднего, высота в a; нормаль добавляется к уклону
    void flatLayer(float l, float s, vec2 p, vec2 dx, vec2 dy, float bump, out vec4 A, out vec4 Nm) {
      A = sA(p * s, l, dx * s, dy * s); Nm = sN(p * s, l, dx * s, dy * s); Nm.xy *= bump;
    }
    // Каменная стена в плоскости q: вблизи — сколы, издали — крупный рисунок, повёрнутый и вплетённый пятнами,
    // чтобы повтор плитки не бросался в глаза
    void rockSide(vec2 q, vec2 dx, vec2 dy, float near, float mid, vec3 mr, out vec3 c, out vec2 bn, out float hh, out float o) {
      vec4 A, Nm; c = mr; bn = vec2(0.0); hh = 0.5; o = 1.0;
      if (near > 0.01) { flatLayer(0.0, 1.0 / 14.0, q, dx, dy, 1.0, A, Nm); c = mix(mr, A.rgb, max(near, 0.3)); bn = Nm.xy * near; o = mix(1.0, Nm.w, near); hh += (A.a - 0.5) * 0.4 * near; }
      if (mid > 0.01) { flatLayer(0.0, 1.0 / 93.0, q + 31.0, dx, dy, 1.1, A, Nm); c *= mix(vec3(1.0), clamp(A.rgb / mr, 0.35, 2.0), mid); bn += Nm.xy * mid; o *= mix(1.0, Nm.w, mid); hh += (A.a - 0.5) * mid; }
      mat2 rot = mat2(0.788, 0.616, -0.616, 0.788);
      flatLayer(0.0, 1.0 / 610.0, rot * q, rot * dx, rot * dy, 0.9, A, Nm);
      c *= mix(vec3(1.0), clamp(A.rgb / mr, 0.4, 1.9), 0.65); bn += transpose(rot) * Nm.xy * 0.7; hh += (A.a - 0.5) * 0.5;
    }`);
  // Террасы на холмах — по плавному уклону, а не по граням сетки: без угловатых заплаток
  f = f.replace('float sl = abs(fn.y);', `if (uGfx.y > 0.5 && max(abs(vTPos.x), abs(vTPos.z)) < ${(SIZE / 2 - 3 * CELL).toFixed(1)}) { vec4 tq = texture(uTG, tUV(vTPos.xz)); fn = normalize(vec3(-tq.x, 1.0, -tq.y)); }
            float sl = abs(fn.y);`);
  if (!clip) f = f.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uClip.z > 0.0) { vec2 cq = abs(vTPos.xz - uClip.xy); if (max(cq.x, cq.y) < uClip.z - 24.0) discard; }');
  // Вставка — после всех прежних слоёв цвета (поля, луга, террасы)
  f = f.replace('#include <alphamap_fragment>', `
    if (uGfx.y > 0.5 && max(abs(vTPos.x), abs(vTPos.z)) < ${(SIZE / 2 - 3 * CELL).toFixed(1)}) {   // дальняя земля за краем карты — прежняя
      vec2 p = vTPos.xz; vec3 dX = dFdx(vTPos), dY = dFdy(vTPos);
      float dist = length(vTPos - cameraPosition), px = max(length(dX.xz), length(dY.xz)) * 0.8 + 0.02;
      vec4 t = texture(uTG, tUV(p)); vec2 g = t.xy, dg; float m = t.z;
      float dh = terrainDetail(p, g, m, px, dg); g += dg;
      float sl = length(g), h = vTPos.y, ao = 1.0;
      vec3 n0 = normalize(vec3(-g.x, 1.0, -g.y));
      ao = mix(1.0, smoothstep(-46.0, 4.0, dh), 0.55 * m);
      if (uGfx.x > 0.5) {
        float nz = tn(p * 0.011) - 0.5, nz2 = tn(p * 0.05) - 0.5, near = 1.0 - smoothstep(250.0, 1400.0, dist), near2 = 1.0 - smoothstep(60.0, 260.0, dist);
        // Доли материалов
        float rock = smoothstep(0.62, 0.98, sl + nz * 0.30 + nz2 * 0.12) * max(m, smoothstep(0.9, 1.3, sl));
        float high = smoothstep(1500.0, 2500.0, h + nz * 700.0);
        float scree = m * max(smoothstep(0.42, 0.66, sl + nz * 0.25) * mix(0.45, 1.0, high), high * 0.85);
        float snow = max(smoothstep(3000.0, 3700.0, h + nz * 900.0 + nz2 * 250.0) * (1.0 - smoothstep(0.85 + h * 0.00010, 1.25 + h * 0.00012, sl)), smoothstep(4800.0, 6200.0, h) * (1.0 - smoothstep(1.9, 2.7, sl)));
        float cut = texture(uTC, tUV(p)).a; scree = max(scree, cut * 0.9); snow *= 1.0 - cut;      // свежий пролом — голая каменная крошка
        float soil = (1.0 - cut) * m * smoothstep(0.30, 0.75, t.w) * (1.0 - high) * 0.8;
        vec3 base = diffuseColor.rgb;
        vec2 dx = dX.xz, dy = dY.xz; vec4 A, Nm, A2, N2; vec2 add = vec2(0.0); float rough = 0.95, lao = 1.0;
        // Трава и земля — на всём рельефе: мелкая фактура, цвет места прежний
        vec3 mg = pbrMean(2.0);
        flatLayer(2.0, 1.0 / 5.0, p, dx, dy, 0.8, A, Nm); flatLayer(2.0, 1.0 / 37.0, p.yx, dx.yx, dy.yx, 0.5, A2, N2);
        float hg = A.a;
        vec3 rel = mix(vec3(1.0), clamp(A.rgb / mg, 0.2, 2.2), 0.8 * near2) * mix(vec3(1.0), clamp(A2.rgb / mg, 0.4, 1.8), 0.7 * near);
        // Голый камень и снег на прежней сетке закрашены по вершинам — под травой нужен цвет травы
        vec3 grassC = mix(vec3(0.085, 0.115, 0.035), vec3(0.15, 0.155, 0.065), smoothstep(500.0, 1700.0, h + nz * 600.0));
        float gl = smoothstep(0.005, 0.03, base.g - max(base.r * 0.96, base.b)); 
        vec3 col = mix(grassC, base, mix(1.0, gl, m)) * rel; add += Nm.xy * near2 + N2.xy * near * 0.6; lao = mix(1.0, Nm.w, near2);
        if (soil > 0.01) {
          flatLayer(7.0, 1.0 / 6.0, p, dx, dy, 1.0, A, Nm); float k = clamp(soil * 1.6 - 0.4 + (A.a - hg) * 0.5, 0.0, 1.0);
          col = mix(col, A.rgb * 1.15, k); add = mix(add, Nm.xy * near2, k);
        }
        if (scree > 0.01) {
          flatLayer(1.0, 1.0 / 9.0, p, dx, dy, 1.1, A, Nm); flatLayer(1.0, 1.0 / 61.0, p.yx, dx.yx, dy.yx, 0.7, A2, N2);
          float k = clamp(scree * 1.7 - 0.5 + (A.a - hg) * 0.45, 0.0, 1.0); vec3 ms = pbrMean(1.0);
          vec3 c = mix(ms, A.rgb, max(near, 0.25)) * mix(vec3(1.0), clamp(A2.rgb / ms, 0.4, 1.8), 0.6) * vec3(1.02, 0.98, 0.93) * (0.9 + 0.5 * nz);
          col = mix(col, c, k); add = mix(add, Nm.xy * near + N2.xy * 0.4, k); lao = mix(lao, mix(1.0, Nm.w, near), k); hg = mix(hg, A.a, k);
        }
        if (rock > 0.01) {
          // Камень на кручах ложится сбоку, с двух сторон сразу, — без растянутых полос и швов
          vec3 mr = pbrMean(0.0), c = vec3(0.0), c1, side = vec3(0.0); vec2 bn; float w = smoothstep(-0.22, 0.22, abs(n0.x) - abs(n0.z)), rh = 0.0, ro = 0.0, h1, o1;
          float mid = smoothstep(60.0, 260.0, dist) * (1.0 - smoothstep(900.0, 5000.0, dist)) * (0.45 + 0.55 * smoothstep(0.3, 0.7, tn(p * 0.0061 + 3.0)));
          if (w > 0.01) { rockSide(vTPos.zy, dX.zy, dY.zy, near, mid, mr, c1, bn, h1, o1); c += c1 * w; side += vec3(0.0, bn.y, bn.x) * w; rh += h1 * w; ro += o1 * w; }
          if (w < 0.99) { float v = 1.0 - w; rockSide(vTPos.xy, dX.xy, dY.xy, near, mid, mr, c1, bn, h1, o1); c += c1 * v; side += vec3(bn.x, bn.y, 0.0) * v; rh += h1 * v; ro += o1 * v; }
          // Пласты породы: неровные слои разного тона
          float yy = h * 0.018 + nz * 1.6 + nz2 * 0.4, st = tn(vec2(yy, 3.7)) * 0.6 + tn(vec2(yy * 3.7, 9.1)) * 0.4;
          c *= mix(vec3(0.86, 0.84, 0.84), vec3(1.22, 1.10, 0.95), st) * 1.05;
          float k = clamp(rock * 1.8 - 0.55 + (rh - 0.5) * 0.7, 0.0, 1.0);
          col = mix(col, c, k); lao = mix(lao, ro, k); rough = mix(rough, 0.86, k); hg = mix(hg, rh, k);
          add *= 1.0 - k; n0 = normalize(n0 + side * k);
          ao *= mix(1.0, 0.80 + 0.4 * rh, k * 0.7);
        }
        if (snow > 0.01) {
          flatLayer(3.0, 1.0 / 21.0, p, dx, dy, 0.7, A, Nm);
          float k = clamp(snow * 1.8 - 0.45 + (0.5 - hg) * 0.6 * near, 0.0, 1.0);
          col = mix(col, A.rgb * vec3(0.93, 0.95, 0.98), k); add = mix(add, Nm.xy * near, k); rough = mix(rough, 0.62, k); lao = mix(lao, 1.0, k); ao = mix(ao, 1.0, k * 0.5);
        }
        diffuseColor.rgb = col; ao *= lao; gTR = rough;
        n0 = normalize(n0 + vec3(add.x, 0.0, add.y));
        float wet = uGWeather.y; diffuseColor.rgb *= 1.0 - 0.35 * wet * (1.0 - snow); gTR = mix(gTR, 0.55, wet * rock);
      }
      gTN = n0; gTAO = ao;
    }
    #include <alphamap_fragment>`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (gTR >= 0.0) roughnessFactor = gTR;')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (gTN.y > 0.0) normal = normalize((viewMatrix * vec4(gTN, 0.0)).xyz);')
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= gTAO; reflectedLight.indirectSpecular *= gTAO; reflectedLight.directDiffuse *= mix(1.0, gTAO, 0.35);');
  s.fragmentShader = f;
}
