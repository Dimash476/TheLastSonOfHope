// Генераторы текстур новой графики: чистая математика без DOM и three.js —
// работают в потоке (gfx/worker.js). Файлов-картинок у игры нет: все материалы считаются здесь.
//
//   pbrLayer(id, S) — бесшовный материал S×S: цвет + высота и нормаль + шероховатость + AO;
//   cloudShape(S)   — бесшовный объём облаков (перлин-ворли), cloudDetail(S) — мелкая кромка;
//   cloudMap(S)     — карта погоды: где облака гуще.

// ---------------------------------------------------------------- шум
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 1911520717);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
const sm = (t) => t * t * (3 - 2 * t);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const step = (a, b, x) => sm(clamp01((x - a) / (b - a)));
const mix = (a, b, t) => a + (b - a) * t;

// Шум значений на решётке с периодом p (координаты в клетках)
function vn(x, y, px, py, s) {
  const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j);
  const i0 = mod(i, px), i1 = mod(i + 1, px), j0 = mod(j, py), j1 = mod(j + 1, py);
  const a = hash3(i0, j0, s), b = hash3(i1, j0, s), c = hash3(i0, j1, s), d = hash3(i1, j1, s);
  return mix(mix(a, b, u), mix(c, d, u), v);
}
function fbm(x, y, p, oct, s) {
  let r = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { r += a * vn(x * p, y * p, p, p, s + o * 17); n += a; p *= 2; a *= 0.5; }
  return r / n;
}
// Ворли: [расстояние до ближайшей точки, до второй, случайное число ячейки]
const _w = [0, 0, 0];
function worley(x, y, p, s, jit = 0.9) {
  const cx = x * p, cy = y * p, i = Math.floor(cx), j = Math.floor(cy);
  let d1 = 9, d2 = 9, id = 0;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const qi = mod(i + a, p), qj = mod(j + b, p);
    const dx = i + a + 0.5 + (hash3(qi, qj, s) - 0.5) * jit - cx, dy = j + b + 0.5 + (hash3(qi, qj, s + 1) - 0.5) * jit - cy;
    const d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; id = hash3(qi, qj, s + 2); } else if (d < d2) d2 = d;
  }
  _w[0] = Math.sqrt(d1); _w[1] = Math.sqrt(d2); _w[2] = id;
  return _w;
}

// Грани сколов: [высота наклонной плоскости ячейки, её тон, расстояние до края]
const _f = [0, 0, 0];
function facet(x, y, p, s) {
  const cx = x * p, cy = y * p, i = Math.floor(cx), j = Math.floor(cy);
  let d1 = 9, d2 = 9, t = 0, hs = 0, ts = 0, ws = 1e-9;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const qi = mod(i + a, p), qj = mod(j + b, p);
    const dx = cx - (i + a + 0.5 + (hash3(qi, qj, s) - 0.5) * 0.95), dy = cy - (j + b + 0.5 + (hash3(qi, qj, s + 1) - 0.5) * 0.95);
    const d = Math.max(Math.abs(dx * 0.92 + dy * 0.39), Math.abs(dy * 0.92 - dx * 0.39)) * 0.6 + Math.hypot(dx, dy) * 0.4;
    // Соседние грани сходятся скошенным ребром, а не отвесной щелью
    const w = Math.exp(-d * 17);
    t = hash3(qi, qj, s + 2);
    hs += w * (t * 0.6 + 0.2 + (hash3(qi, qj, s + 3) - 0.5) * dx * 1.3 + (hash3(qi, qj, s + 4) - 0.5) * dy * 1.3); ts += w * t; ws += w;
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  _f[0] = hs / ws; _f[1] = ts / ws; _f[2] = d2 - d1;
}

// ---------------------------------------------------------------- материалы
export const LAYERS = ['rock', 'scree', 'grass', 'snow', 'asphalt', 'concrete', 'plaster', 'soil'];
// Функция точки пишет в o: r, g, b (линейный цвет), h (высота 0..1), rough; bump — сила рельефа
const F = {
  rock: { bump: 16, fn(x, y, o) {
    // Сколотый камень: в каждой ячейке — своя наклонная грань, три размера сколов друг на друге
    const wx = x + 0.20 * (fbm(x, y, 3, 5, 11) - 0.5), wy = y + 0.16 * (fbm(x, y, 3, 5, 23) - 0.5);
    let h = 0, tone = 0, e = 1;
    for (const [p, s, k] of [[4, 31, 0.42], [9, 47, 0.28], [21, 59, 0.18], [47, 73, 0.09]]) {
      facet(wx, wy, p, s);
      h += _f[0] * k; tone += _f[1] * k;
      if (p === 9) e = _f[2];
    }
    const n = fbm(x, y, 6, 6, 5), rid = 1 - Math.abs(fbm(wx, wy, 5, 5, 83) * 2 - 1) * 2, fine = fbm(x, y, 64, 3, 7);
    const crack = (1 - step(0.0, 0.09, e)) * step(0.58, 0.74, fbm(x, y, 5, 4, 67)) * 0.35;
    // Слоистость: неровные уступы поперёк склона
    const sy = wy * 14 + 1.2 * (n - 0.5), led = sy - Math.floor(sy), ledge = (step(0.0, 0.75, led) - step(0.75, 1.0, led)) * step(0.35, 0.7, vn(wx * 5, wy * 14, 5, 14, 97));
    o.h = clamp01(0.27 + 0.78 * (0.60 * h + 0.16 * rid + 0.14 * ledge + 0.26 * (n - 0.5) + 0.10 * (fine - 0.5) - 0.16 * crack));
    let v = (0.13 + 0.11 * tone + 0.13 * n + 0.05 * fine) * (0.72 + 0.5 * o.h); v *= 1 - 0.45 * crack;
    const warm = step(0.35, 0.7, fbm(x, y, 3, 4, 71));
    o.r = v * mix(0.98, 1.12, warm); o.g = v * mix(0.99, 1.01, warm); o.b = v * mix(1.0, 0.87, warm);
    const li = step(0.60, 0.72, fbm(x, y, 9, 5, 91)) * 0.3;   // лишайник
    o.r = mix(o.r, 0.20, li); o.g = mix(o.g, 0.21, li); o.b = mix(o.b, 0.13, li);
    o.rough = 0.80 + 0.15 * fine;
  } },
  scree: { bump: 6, fn(x, y, o) {
    let h = 0, tone = 0.5, gap = 1;
    for (const [p, s, k] of [[9, 3, 1], [19, 13, 0.62], [41, 29, 0.36]]) {
      const w = worley(x, y, p, s), dome = 1 - step(0.18, 0.62, w[0]);
      const hh = dome * (0.5 + 0.5 * w[2]) * k;
      if (hh > h) { h = hh; tone = w[2]; gap = 1 - dome; }
    }
    const n = fbm(x, y, 32, 4, 41);
    o.h = clamp01(h * 0.85 + 0.12 * n);
    const v = mix(0.10, 0.18 + 0.22 * tone, step(0.05, 0.3, h)) * (0.85 + 0.3 * n);
    const w2 = hash3(Math.floor(tone * 997), 5, 9);
    o.r = v * (1.0 + 0.12 * w2); o.g = v * 0.98; o.b = v * (0.92 - 0.06 * w2);
    o.rough = 0.9;
  } },
  grass: { bump: 3.2, fn(x, y, o) {
    // Травинки: вытянутый шум в нескольких направлениях, кочки и проплешины
    const cl = fbm(x, y, 6, 4, 3), cl2 = fbm(x, y, 18, 3, 9);
    const b1 = vn(x * 160 + y * 40, y * 36, 160, 36, 21), b2 = vn(x * 44, y * 150 + x * 50, 44, 150, 22), b3 = vn((x + y) * 96, (y - x) * 48 + 96, 96, 48, 27);
    const bl = Math.max(b1, b2, b3) * 0.7 + 0.3 * vn(x * 128, y * 128, 128, 128, 31);
    o.h = clamp01(0.15 + 0.5 * bl + 0.35 * cl2);
    const v = 0.45 + 0.75 * bl * (0.7 + 0.6 * cl2);
    const dry = step(0.5, 0.75, cl);
    o.r = v * mix(0.085, 0.17, dry); o.g = v * mix(0.145, 0.165, dry); o.b = v * mix(0.040, 0.070, dry);
    o.rough = 0.92;
  } },
  snow: { bump: 1.6, fn(x, y, o) {
    const n = fbm(x, y, 4, 5, 3), r = fbm(x + 0.1 * n, y * 1, 10, 3, 8), f = vn(x * 200, y * 200, 200, 200, 5);
    o.h = clamp01(0.55 * n + 0.35 * r + 0.1 * f);
    const v = 0.80 + 0.12 * n;
    o.r = v * 0.97; o.g = v * 0.99; o.b = v * 1.03;
    o.rough = 0.55 + 0.25 * f;
  } },
  asphalt: { bump: 3.0, fn(x, y, o) {
    // Щебень в битуме: мелкие камешки разного тона, сетка трещин, маслянистые пятна
    const w = worley(x, y, 90, 3), st = 1 - step(0.25, 0.5, w[0]), id = w[2];
    const w2 = worley(x, y, 170, 13), st2 = 1 - step(0.2, 0.5, w2[0]);
    const cx = x + 0.04 * (fbm(x, y, 7, 3, 61) - 0.5), cy = y + 0.04 * (fbm(x, y, 7, 3, 67) - 0.5);
    const c = worley(cx, cy, 4, 77), cr = (1 - step(0.003, 0.014, c[1] - c[0])) * step(0.66, 0.76, fbm(x, y, 3, 3, 5)) * 0.5;   // трещины редкие и тонкие: частые выдавали бы повтор плитки
    const n = fbm(x, y, 5, 5, 19);
    o.h = clamp01(0.35 + 0.32 * st * (0.4 + 0.6 * id) + 0.12 * st2 + 0.18 * (n - 0.5) - 0.6 * cr);
    let v = 0.038 + st * (0.012 + 0.075 * id * id) + 0.012 * st2 + 0.03 * (n - 0.4);
    v *= 1 - 0.65 * cr;
    o.r = v * 1.02; o.g = v; o.b = v * 0.99;
    o.rough = 0.86 - 0.16 * step(0.55, 0.75, n) + 0.08 * st;
  } },
  concrete: { bump: 2.2, fn(x, y, o) {
    const n = fbm(x, y, 4, 6, 3), m = fbm(x, y, 32, 4, 13);
    const w = worley(x, y, 60, 7, 1.0), pore = (1 - step(0.05, 0.06 + 0.16 * w[2], w[0])) * (w[2] > 0.62 ? 1 : 0) * step(0.42, 0.6, fbm(x, y, 5, 3, 55));
    o.h = clamp01(0.6 + 0.25 * (m - 0.5) + 0.15 * (n - 0.5) - 0.3 * pore);
    let v = 0.36 + 0.26 * (n - 0.5) + 0.12 * (m - 0.5); v *= 1 - 0.25 * pore;
    o.r = v * 1.02; o.g = v; o.b = v * 0.96;
    o.rough = 0.85 + 0.1 * (m - 0.5);
  } },
  plaster: { bump: 2.4, fn(x, y, o) {
    const n = fbm(x, y, 5, 5, 3), m = fbm(x, y, 40, 4, 13), g = fbm(x, y, 110, 2, 17);
    o.h = clamp01(0.5 + 0.4 * (m - 0.5) + 0.35 * (g - 0.5) + 0.1 * (n - 0.5));
    const v = 0.40 + 0.16 * (n - 0.5) + 0.10 * (m - 0.5) + 0.06 * (g - 0.5);
    o.r = v * 1.02; o.g = v; o.b = v * 0.97;
    o.rough = 0.9;
  } },
  soil: { bump: 4, fn(x, y, o) {
    const n = fbm(x, y, 6, 6, 3), f = fbm(x, y, 48, 3, 9), w = worley(x, y, 40, 15, 1.0), p = (1 - step(0.05, 0.1 + 0.3 * f, w[0])) * (w[2] > 0.8 ? 1 : 0);
    o.h = clamp01(0.45 * n + 0.3 * f + 0.4 * p);
    const v = 0.08 + 0.13 * n + 0.05 * f + 0.12 * p;
    o.r = v * mix(1.25, 1.02, p); o.g = v; o.b = v * mix(0.68, 0.94, p);
    o.rough = 0.95;
  } },
};

// Материал целиком: A — цвет (корень из линейного — без ступенек в тёмном) и высота,
// N — нормаль xy, шероховатость, AO
export function pbrLayer(name, S) {
  const { fn, bump } = F[name], o = {}, H = new Float32Array(S * S);
  const A = new Uint8Array(S * S * 4), N = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i;
    fn((i + 0.5) / S, (j + 0.5) / S, o);
    H[k] = o.h;
    A[k * 4] = Math.sqrt(clamp01(o.r)) * 255 + 0.5; A[k * 4 + 1] = Math.sqrt(clamp01(o.g)) * 255 + 0.5; A[k * 4 + 2] = Math.sqrt(clamp01(o.b)) * 255 + 0.5;
    A[k * 4 + 3] = o.h * 255 + 0.5;
    N[k * 4 + 2] = clamp01(o.rough) * 255 + 0.5;
  }
  // Размытая высота: ниже неё — ямка, там темнее (AO)
  const R = Math.max(2, S >> 6), blur = boxBlur(boxBlur(H, S, R, true), S, R, false);
  const at = (i, j) => H[mod(j, S) * S + mod(i, S)];
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i;
    const nx = -(at(i + 1, j) - at(i - 1, j)) * bump, ny = -(at(i, j + 1) - at(i, j - 1)) * bump, l = Math.hypot(nx, ny, 1);
    N[k * 4] = (nx / l * 0.5 + 0.5) * 255 + 0.5; N[k * 4 + 1] = (ny / l * 0.5 + 0.5) * 255 + 0.5;
    N[k * 4 + 3] = clamp01(1 - 2.2 * Math.max(0, blur[k] - H[k])) * 255 + 0.5;
  }
  return { A, N };
}
function boxBlur(src, S, r, horiz) {
  const out = new Float32Array(S * S), n = 2 * r + 1;
  const get = horiz ? (a, b) => src[b * S + mod(a, S)] : (a, b) => src[mod(a, S) * S + b];
  for (let b = 0; b < S; b++) {
    let s = 0;
    for (let a = -r; a <= r; a++) s += get(a, b);
    for (let a = 0; a < S; a++) {
      out[horiz ? b * S + a : a * S + b] = s / n;
      s += get(a + r + 1, b) - get(a - r, b);
    }
  }
  return out;
}

// ---------------------------------------------------------------- облака
function hashGrad(i, j, k, s, x, y, z) {
  const h = Math.floor(hash3(i + s * 131, j, k) * 12) % 12;
  switch (h) {
    case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y;
    case 4: return x + z; case 5: return -x + z; case 6: return x - z; case 7: return -x - z;
    case 8: return y + z; case 9: return -y + z; case 10: return y - z; default: return -y - z;
  }
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function perlin3(x, y, z, p, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), fx = x - i, fy = y - j, fz = z - k;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const i0 = mod(i, p), i1 = mod(i + 1, p), j0 = mod(j, p), j1 = mod(j + 1, p), k0 = mod(k, p), k1 = mod(k + 1, p);
  return mix(
    mix(mix(hashGrad(i0, j0, k0, s, fx, fy, fz), hashGrad(i1, j0, k0, s, fx - 1, fy, fz), u), mix(hashGrad(i0, j1, k0, s, fx, fy - 1, fz), hashGrad(i1, j1, k0, s, fx - 1, fy - 1, fz), u), v),
    mix(mix(hashGrad(i0, j0, k1, s, fx, fy, fz - 1), hashGrad(i1, j0, k1, s, fx - 1, fy, fz - 1), u), mix(hashGrad(i0, j1, k1, s, fx, fy - 1, fz - 1), hashGrad(i1, j1, k1, s, fx - 1, fy - 1, fz - 1), u), v), w);
}
function worley3(x, y, z, p, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let d1 = 9;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const qi = mod(i + a, p), qj = mod(j + b, p), qk = mod(k + c, p);
    const dx = i + a + hash3(qi + s, qj, qk) - x, dy = j + b + hash3(qi + s + 57, qj, qk) - y, dz = k + c + hash3(qi + s + 113, qj, qk) - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < d1) d1 = d;
  }
  return 1 - Math.min(1, Math.sqrt(d1));
}
// Клубы: перлин, «надутый» ворли, — крупная форма кучевых облаков
export function cloudShape(S) {
  const out = new Uint8Array(S * S * S);
  for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S, y = j / S, z = k / S;
    let pf = 0, a = 0.5, n = 0;
    for (let o = 0, p = 4; o < 4; o++, p *= 2) { pf += a * perlin3(x * p, y * p, z * p, p, 3 + o); n += a; a *= 0.5; }
    pf = clamp01(pf / n * 0.95 + 0.5);
    const w1 = worley3(x * 4, y * 4, z * 4, 4, 11), w2 = worley3(x * 8, y * 8, z * 8, 8, 23), w3 = worley3(x * 16, y * 16, z * 16, 16, 37);
    const wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
    const pw = clamp01((pf - (wf - 1) * -1 * 0.62) / (1 - (1 - wf) * 0.62));   // remap(pf, (1-wf)·0,62, 1, 0, 1)
    out[(k * S + j) * S + i] = clamp01(pw * 1.15) * 255 + 0.5;
  }
  return out;
}
export function cloudDetail(S) {
  const out = new Uint8Array(S * S * S);
  for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S, y = j / S, z = k / S;
    out[(k * S + j) * S + i] = clamp01(worley3(x * 3, y * 3, z * 3, 3, 5) * 0.625 + worley3(x * 6, y * 6, z * 6, 6, 15) * 0.25 + worley3(x * 12, y * 12, z * 12, 12, 25) * 0.125) * 255 + 0.5;
  }
  return out;
}
// Карта погоды (бесшовная): r — густота, g — высота макушек
export function cloudMap(S) {
  const out = new Uint8Array(S * S * 4);
  const lo = [], v = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S, y = j / S, big = fbm(x, y, 3, 3, 7), mid = fbm(x + 0.06 * big, y - 0.05 * big, 9, 4, 19), w = 1 - worley(x, y, 14, 5)[0];
    v[j * S + i] = big * 0.42 + mid * 0.38 + w * 0.2;
    lo.push(v[j * S + i]);
  }
  // Ровное распределение: доля неба под облаками = порогу (покрытие 0,4 — это 40% неба)
  lo.sort((a, b) => a - b);
  const rank = (x) => { let a = 0, b = lo.length - 1; while (a < b) { const m = (a + b) >> 1; if (lo[m] < x) a = m + 1; else b = m; } return a / lo.length; };
  for (let k = 0; k < S * S; k++) {
    const i = k % S, j = (k - i) / S;
    out[k * 4] = rank(v[k]) * 255 + 0.5;
    out[k * 4 + 1] = clamp01((fbm(i / S, j / S, 6, 3, 41) - 0.25) * 2) * 255 + 0.5;
    out[k * 4 + 3] = 255;
  }
  return out;
}
