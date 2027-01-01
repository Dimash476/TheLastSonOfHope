import * as THREE from 'three';
import { BUMP_GLSL } from './model.js';

// Плащ героя тяжёлой тканью, а не гладкой плёнкой. Считается та же сетка точек, что и раньше (cape.js), меняется то,
// что видно: сетка сглажена и мельче втрое (складки круглые, без граней), в складках тень, там, где ткань собрана, — мелкие
// морщины вдоль неё, вблизи — плетение, против солнца ткань чуть просвечивает, по краю — подшитый кант.

const K = 3;   // во столько раз мельче сетка на экране

// Веса Катмулла — Рома (кривая проходит через точки) и их производные для каждого деления шага
const WG = [], WD = [];
for (let s = 0; s < K; s++) {
  const t = s / K, t2 = t * t, t3 = t2 * t;
  WG.push([(-t + 2 * t2 - t3) / 2, (2 - 5 * t2 + 3 * t3) / 2, (t + 4 * t2 - 3 * t3) / 2, (t3 - t2) / 2]);
  WD.push([(-1 + 4 * t - 3 * t2) / 2, (-10 * t + 9 * t2) / 2, (1 + 8 * t - 9 * t2) / 2, (3 * t2 - 2 * t) / 2]);
}
const CH = 5;   // каналы точки: x, y, z, собранность, впадина

export class CapeSurface {
  constructor(w, h, src) {
    this.w = w; this.h = h;
    this.fw = (w - 1) * K + 1; this.fh = (h - 1) * K + 1;
    this.ctl = new Float32Array(w * h * CH);
    this.row = new Float32Array(this.fw * h * CH);    // уже сглажено поперёк
    this.rowD = new Float32Array(this.fw * h * 3);    // производная поперёк
    this.geo = new THREE.PlaneGeometry(1, 1, this.fw - 1, this.fh - 1);
    this.fold = new THREE.BufferAttribute(new Float32Array(this.fw * this.fh * 2), 2);
    this.geo.setAttribute('aFold', this.fold);
    this.geo.attributes.position.array.fill(0);
    this.mat = clothMaterial(src);
  }

  // V — точки сетки в осях симуляции, e — матрица в оси модели, rest(y) — шаг точек поперёк в ряду по выкройке, м
  write(V, e, rest) {
    const { w, h, fw, fh, ctl, row, rowD } = this;
    for (let k = 0, n = w * h; k < n; k++) {
      const i = k * 3, o = k * CH, x = V[i], y = V[i + 1], z = V[i + 2];
      ctl[o] = e[0] * x + e[4] * y + e[8] * z;
      ctl[o + 1] = e[1] * x + e[5] * y + e[9] * z;
      ctl[o + 2] = e[2] * x + e[6] * y + e[10] * z;
    }
    // Углы кокетки на плечах скруглены: край верхнего ряда уходит к нижнему, а не торчит уголком
    for (const [x, q] of [[0, 0.72], [1, 0.3], [2, 0.08], [w - 1, 0.72], [w - 2, 0.3], [w - 3, 0.08]]) {
      for (let n = 0; n < 3; n++) ctl[x * CH + n] += (ctl[(w + x) * CH + n] - ctl[x * CH + n]) * q;
    }
    // Собранность (насколько соседи ближе, чем на ровной ткани) и впадина (точка ниже соседей — туда не доходит свет)
    for (let y = 0; y < h; y++) {
      const r = rest(y);
      for (let x = 0; x < w; x++) {
        const xa = Math.max(0, x - 2), xb = Math.min(w - 1, x + 2), o = (y * w + x) * CH, a = (y * w + xa) * CH, b = (y * w + xb) * CH;
        const ux = ctl[b] - ctl[a], uy = ctl[b + 1] - ctl[a + 1], uz = ctl[b + 2] - ctl[a + 2], L = Math.hypot(ux, uy, uz);
        const u = (Math.max(0, y - 1) * w + x) * CH, d = (Math.min(h - 1, y + 1) * w + x) * CH;
        const vx = ctl[d] - ctl[u], vy = ctl[d + 1] - ctl[u + 1], vz = ctl[d + 2] - ctl[u + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
        const mx = (ctl[a] + ctl[b]) / 2 - ctl[o], my = (ctl[a + 1] + ctl[b + 1]) / 2 - ctl[o + 1], mz = (ctl[a + 2] + ctl[b + 2]) / 2 - ctl[o + 2];
        ctl[o + 3] = Math.max(0, 1 - L / (r * (xb - xa) + 1e-6));
        ctl[o + 4] = x > 0 && x < w - 1 ? Math.max(-1, Math.min(1, -(mx * nx + my * ny + mz * nz) / nl / 0.045)) : 0;
      }
    }
    // Поперёк, потом вдоль
    for (let y = 0; y < h; y++) for (let x = 0; x < fw; x++) {
      const c = Math.min(w - 2, (x / K) | 0), s = x - c * K, last = s === K, o = (y * fw + x) * CH, od = (y * fw + x) * 3;
      const g = last ? END : WG[s], q = last ? END_D : WD[s];
      const i0 = (y * w + Math.max(0, c - 1)) * CH, i1 = (y * w + c) * CH, i2 = i1 + CH, i3 = (y * w + Math.min(w - 1, c + 2)) * CH;
      for (let n = 0; n < CH; n++) row[o + n] = ctl[i0 + n] * g[0] + ctl[i1 + n] * g[1] + ctl[i2 + n] * g[2] + ctl[i3 + n] * g[3];
      for (let n = 0; n < 3; n++) rowD[od + n] = ctl[i0 + n] * q[0] + ctl[i1 + n] * q[1] + ctl[i2 + n] * q[2] + ctl[i3 + n] * q[3];
    }
    const P = this.geo.attributes.position.array, N = this.geo.attributes.normal.array, F = this.fold.array;
    for (let y = 0; y < fh; y++) {
      const c = Math.min(h - 2, (y / K) | 0), s = y - c * K, last = s === K, g = last ? END : WG[s], q = last ? END_D : WD[s];
      const r0 = Math.max(0, c - 1) * fw, r1 = c * fw, r2 = r1 + fw, r3 = Math.min(h - 1, c + 2) * fw;
      for (let x = 0; x < fw; x++) {
        const k = y * fw + x, i = k * 3, a = (r0 + x) * CH, b = (r1 + x) * CH, cc = (r2 + x) * CH, d = (r3 + x) * CH;
        P[i] = row[a] * g[0] + row[b] * g[1] + row[cc] * g[2] + row[d] * g[3];
        P[i + 1] = row[a + 1] * g[0] + row[b + 1] * g[1] + row[cc + 1] * g[2] + row[d + 1] * g[3];
        P[i + 2] = row[a + 2] * g[0] + row[b + 2] * g[1] + row[cc + 2] * g[2] + row[d + 2] * g[3];
        F[k * 2] = row[b + 3] * g[1] + row[cc + 3] * g[2];
        F[k * 2 + 1] = row[b + 4] * g[1] + row[cc + 4] * g[2];
        const vx = row[a] * q[0] + row[b] * q[1] + row[cc] * q[2] + row[d] * q[3];
        const vy = row[a + 1] * q[0] + row[b + 1] * q[1] + row[cc + 1] * q[2] + row[d + 1] * q[3];
        const vz = row[a + 2] * q[0] + row[b + 2] * q[1] + row[cc + 2] * q[2] + row[d + 2] * q[3];
        const a3 = (r0 + x) * 3, b3 = (r1 + x) * 3, c3 = (r2 + x) * 3, d3 = (r3 + x) * 3;
        const ux = rowD[a3] * g[0] + rowD[b3] * g[1] + rowD[c3] * g[2] + rowD[d3] * g[3];
        const uy = rowD[a3 + 1] * g[0] + rowD[b3 + 1] * g[1] + rowD[c3 + 1] * g[2] + rowD[d3 + 1] * g[3];
        const uz = rowD[a3 + 2] * g[0] + rowD[b3 + 2] * g[1] + rowD[c3 + 2] * g[2] + rowD[d3 + 2] * g[3];
        // Лицевая сторона сетки — против «поперёк × вдоль», как и у прежней
        const nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy, l = 1 / (Math.hypot(nx, ny, nz) || 1);
        N[i] = nx * l; N[i + 1] = ny * l; N[i + 2] = nz * l;
        // Между точками кокетки ткань выгибается наружу по плечу, а не режет его прямой
        if (y < YOKE_ROWS) {
          const t = y / YOKE_ROWS, ed = Math.abs(2 * x / (fw - 1) - 1), b = 4 * t * (1 - t) * (0.008 + 0.026 * ed * ed) * l;
          P[i] += nx * b; P[i + 1] += ny * b; P[i + 2] += nz * b;
        }
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = this.fold.needsUpdate = true;
  }
}
const YOKE_ROWS = 3 * K;   // рядов сетки от верха кокетки, где ткань лежит на плечах
const END = [0, 0, 1, 0], END_D = [0, -0.5, 0, 0.5];

function clothMaterial(src) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: src.color.clone(), roughness: 0.88, metalness: 0, side: THREE.DoubleSide,
    sheen: 0.38, sheenRoughness: 0.6, sheenColor: src.sheenColor.clone(),
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aFold; varying vec2 vCapeUv, vFold;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCapeUv = vec2(uv.x, 1.0 - uv.y); vFold = aFold;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vCapeUv, vFold;
        ${BUMP_GLSL}
        float cHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float cNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + 1.0), f.x), f.y);
        }
        float capeH = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // Место на ткани в метрах; мелкое гаснет раньше, чем становится мельче пикселя
          vec2 m = vec2((vCapeUv.x - 0.5) * mix(0.55, 1.7, vCapeUv.y), vCapeUv.y * 1.78);
          float px = max(length(dFdx(m)), length(dFdy(m)));
          float gather = smoothstep(0.015, 0.22, vFold.x);
          float warp = cNoise(m * vec2(5.0, 2.2)) * 1.6;
          // Морщины вдоль собранной ткани и под кокеткой, откуда она расходится складками
          float yoke = (1.0 - smoothstep(0.05, 0.42, vCapeUv.y)) * smoothstep(0.0, 0.05, vCapeUv.y);
          float w1 = cNoise(vec2(m.x * 34.0 + warp, m.y * 2.6)), w2 = cNoise(vec2(m.x * 71.0 - warp * 1.7, m.y * 5.5 + 9.0));
          capeH += (w1 - 0.5) * (0.0055 * gather + 0.0030 * yoke) * (1.0 - smoothstep(0.008, 0.022, px));
          capeH += (w2 - 0.5) * (0.0018 * gather + 0.0009 * yoke + 0.0004) * (1.0 - smoothstep(0.004, 0.011, px));
          // Помятость: крупные пологие вмятины
          capeH += (cNoise(m * 11.0 + warp) - 0.5) * 0.0036 * (1.0 - smoothstep(0.02, 0.05, px));
          // Плетение: нить через нить
          float near = 1.0 - smoothstep(0.0005, 0.0014, px);
          float weave = sin(m.x * 3000.0) * sin(m.y * 3000.0);
          capeH += weave * 0.00011 * near;
          // Подшитый край: валик и строчка
          vec2 e = vec2(min(vCapeUv.x, 1.0 - vCapeUv.x) * mix(0.55, 1.7, vCapeUv.y), min(vCapeUv.y, 1.0 - vCapeUv.y) * 1.78);
          float ed = min(e.x, e.y), hem = 1.0 - smoothstep(0.02, 0.026, ed), fade = 1.0 - smoothstep(0.006, 0.014, px);
          capeH += hem * 0.0016 * fade;
          float stitch = (1.0 - smoothstep(0.0010, 0.0022, abs(ed - 0.021))) * (1.0 - smoothstep(0.0015, 0.004, px));
          capeH -= stitch * 0.0009;
          // Цвет: нити окрашены неровно, изнанка темнее, во впадинах складок — тень
          float tone = 0.90 + 0.13 * cNoise(m * vec2(9.0, 4.0) + 3.0) + 0.07 * cNoise(m * 160.0) * (1.0 - smoothstep(0.003, 0.008, px)) + 0.06 * weave * near;
          float pit = gl_FrontFacing ? vFold.y : -vFold.y;
          diffuseColor.rgb *= tone * (1.0 - 0.55 * smoothstep(0.0, 0.9, pit)) * (1.0 + 0.10 * smoothstep(0.1, 0.9, -pit));
          diffuseColor.rgb *= 1.0 - 0.18 * hem - 0.25 * stitch;
          if (!gl_FrontFacing) diffuseColor.rgb *= 0.55;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = heroBump(-vViewPosition, normal, capeH * faceDirection);`)
      // Свет с обратной стороны проходит сквозь ткань: тёплый и густой, только там, куда он дошёл мимо тела
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', `
        reflectedLight.directDiffuse += directLight.color * max(0.0, -dot(geometryNormal, directLight.direction)) * diffuseColor.rgb * vec3(0.34, 0.16, 0.12) * RECIPROCAL_PI;
        RE_Direct( directLight,`));
  };
  mat.customProgramCacheKey = () => 'cape-fine';
  return mat;
}
