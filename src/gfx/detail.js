// Мелкий рельеф гор поверх сетки высот (ячейка 87 м): ложбины от воды, идущие вниз по склону
// и ветвящиеся, и каменные неровности. Одна и та же функция — в шейдере (вид) и здесь, в JS
// (по ней ходит герой), поэтому всё на целочисленном хеше: на видеокарте и процессоре он совпадает бит в бит.
//
// Данные: H — сетка высот, M — маска гор (0 — город, поля, холмы, острова: там всё как было).

export const GULLY = { wl: 260, step: 0.46, amp: 0.085, oct: 4 };

export const DETAIL_GLSL = /* glsl */`
  uvec2 dHash(ivec2 q) {
    uint h = uint(q.x) * 374761393u + uint(q.y) * 668265263u;
    h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u;
    return uvec2(h & 0xffffu, h >> 16u);
  }
  // Ложбины: x — высота (-1..1), yz — производные по p. dir — единичный вектор поперёк склона
  vec3 dGully(vec2 p, vec2 dir) {
    vec2 ip = floor(p), fp = p - ip;
    vec3 a = vec3(0.0); float wt = 1e-4;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 pp = fp - o - 0.1 - 0.8 * vec2(dHash(ivec2(ip) + ivec2(i, j))) / 65535.0;
      float w = 1.0 - dot(pp, pp) / 1.21;
      if (w <= 0.0) continue;
      w = w * w * w; wt += w;
      float f = 6.2831853 * dot(pp, dir);
      a += vec3(cos(f), -sin(f) * 6.2831853 * dir) * w;
    }
    return a / wt;
  }
  // Каменные бугры: шум значений с производной
  vec3 dRock(vec2 p) {
    vec2 ip = floor(p), f = p - ip, u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
    ivec2 q = ivec2(ip);
    float a = float(dHash(q).x) / 65535.0, b = float(dHash(q + ivec2(1, 0)).x) / 65535.0, c = float(dHash(q + ivec2(0, 1)).x) / 65535.0, d = float(dHash(q + ivec2(1, 1)).x) / 65535.0;
    return vec3(mix(mix(a, b, u.x), mix(c, d, u.x), u.y) - 0.5, du.x * mix(b - a, d - c, u.y), du.y * mix(c - a, d - b, u.x));
  }
  // Добавка к высоте; g — уклон крупного рельефа (dh/dx, dh/dz), m — маска, px — размер ячейки или пикселя (м):
  // узоры мельче него гаснут. dg — добавка к уклону
  float terrainDetail(vec2 p, vec2 g, float m, float px, out vec2 dg) {
    dg = vec2(0.0);
    float s = length(g), k = m * smoothstep(0.16, 0.65, s);
    if (k < 0.002) return 0.0;
    float h = 0.0, wl = ${GULLY.wl.toFixed(1)}, sl = min(s, 1.5);
    // Ложбины не прямые, а извилистые: место чуть сдвинуто плавным шумом
    vec2 gg = g, q = p + 46.0 * vec2(dRock(p / 210.0 + 5.0).x, dRock(p / 210.0 + 77.0).x);
    for (int o = 0; o < ${GULLY.oct}; o++) {
      float w = 1.0 - smoothstep(0.2, 0.45, px / wl);
      if (w <= 0.0) break;
      vec2 dir = normalize(vec2(-gg.y, gg.x) + 1e-5);
      vec3 e = dGully(q / wl + float(o) * 17.25, dir);
      float A = wl * ${GULLY.amp.toFixed(3)} * sl * k * w;
      h += (e.x - 1.0) * A; dg += e.yz * A / wl;
      gg = g + dg * 0.9;
      wl *= ${GULLY.step.toFixed(2)};
    }
    float w1 = k * (1.0 - smoothstep(5.0, 11.0, px)), w2 = k * (1.0 - smoothstep(1.6, 3.6, px));
    if (w1 > 0.0) { vec3 r = dRock(p / 21.0); h += r.x * 4.2 * sl * w1; dg += r.yz * 0.2 * sl * w1; }
    if (w2 > 0.0) { vec3 r = dRock(p / 6.5 + 31.0); h += r.x * 1.3 * sl * w2; dg += r.yz * 0.2 * sl * w2; }
    return h;
  }`;

const _h = [0, 0];
function hash(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  _h[0] = (h & 0xffff) / 65535; _h[1] = (h >>> 16) / 65535;
  return _h;
}
const _e = [0, 0, 0];
function gully(px, py, dx, dy) {
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
  let a = 0, b = 0, c = 0, wt = 1e-4;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const r = hash(ix + i, iy + j), qx = fx - i - 0.1 - 0.8 * r[0], qy = fy - j - 0.1 - 0.8 * r[1];
    let w = 1 - (qx * qx + qy * qy) / 1.21;
    if (w <= 0) continue;
    w = w * w * w; wt += w;
    const f = 6.2831853 * (qx * dx + qy * dy), s = -Math.sin(f) * 6.2831853;
    a += Math.cos(f) * w; b += s * dx * w; c += s * dy * w;
  }
  _e[0] = a / wt; _e[1] = b / wt; _e[2] = c / wt;
  return _e;
}
function rock(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy)[0], b = hash(ix + 1, iy)[0], c = hash(ix, iy + 1)[0], d = hash(ix + 1, iy + 1)[0];
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v - 0.5;
}
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function detailAt(x, z, gx, gz, m) {
  const s = Math.hypot(gx, gz), k = m * ss(0.16, 0.65, s);
  if (k < 0.002) return 0;
  const sl = Math.min(s, 1.5);
  const qx = x + 46 * rock(x / 210 + 5, z / 210 + 5), qz = z + 46 * rock(x / 210 + 77, z / 210 + 77);
  let h = 0, wl = GULLY.wl, dx = 0, dz = 0, ax = gx, az = gz;
  for (let o = 0; o < GULLY.oct; o++) {
    let ux = -az + 1e-5, uz = ax + 1e-5; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l;
    const e = gully(qx / wl + o * 17.25, qz / wl + o * 17.25, ux, uz), A = wl * GULLY.amp * sl * k;
    h += (e[0] - 1) * A; dx += e[1] * A / wl; dz += e[2] * A / wl;
    ax = gx + dx * 0.9; az = gz + dz * 0.9;
    wl *= GULLY.step;
  }
  return h + rock(x / 21, z / 21) * 4.2 * sl * k + rock(x / 6.5 + 31, z / 6.5 + 31) * 1.3 * sl * k;
}

// Высота в точке: крупная сетка (в горах — гладкая, по 16 узлам) плюс мелкий рельеф.
// fx, fz — координаты в клетках; tri — высота по прежней триангуляции
const cat = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
export function heightHi(H, M, N, cell, x, z, fx, fz, tri) {
  const W = N + 1, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 2 || j < 2 || i > N - 3 || j > N - 3) return tri;
  const u = fx - i, v = fz - j, k = j * W + i;
  const m = (M[k] * (1 - u) + M[k + 1] * u) * (1 - v) + (M[k + W] * (1 - u) + M[k + W + 1] * u) * v;
  if (m <= 0.002) return tri;
  let h = cat(row(H, k - W, u), row(H, k, u), row(H, k + W, u), row(H, k + 2 * W, u), v);
  h = tri + (h - tri) * m;
  // Уклон — разности соседних узлов, между узлами линейно (как текстура с фильтром)
  const c2 = 1 / (2 * cell), a00 = (1 - u) * (1 - v), a10 = u * (1 - v), a01 = (1 - u) * v, a11 = u * v;
  const gx = ((H[k + 1] - H[k - 1]) * a00 + (H[k + 2] - H[k]) * a10 + (H[k + W + 1] - H[k + W - 1]) * a01 + (H[k + W + 2] - H[k + W]) * a11) * c2;
  const gz = ((H[k + W] - H[k - W]) * a00 + (H[k + W + 1] - H[k - W + 1]) * a10 + (H[k + 2 * W] - H[k]) * a01 + (H[k + 2 * W + 1] - H[k + 1]) * a11) * c2;
  return h + detailAt(x, z, gx, gz, m);
}
const row = (H, k, u) => cat(H[k - 1], H[k], H[k + 1], H[k + 2], u);
