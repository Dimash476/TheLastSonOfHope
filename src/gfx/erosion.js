// Гидравлическая эрозия гор: капли стекают по сетке высот рельефа, вымывают ложбины
// и оставляют наносы у подножий. Работает в потоке (gfx/worker.js) над копией сетки.
// Маска mask (0..1): только горы — город, равнины, холмы, берег и острова не трогаем.
// H — высоты в метрах, W — вершин в ряду, cell — шаг сетки. Возвращает карту стока (0..1).
export function erode(H, mask, W, cell, { drops = 700000, seed = 7, max = 170 } = {}) {
  const orig = H.slice(), flow = new Float32Array(W * W), n = H.length;
  for (let k = 0; k < n; k++) H[k] /= cell;           // высота в клетках: уклон — просто разность соседей
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Капли падают только на горы
  const src = [];
  for (let j = 2; j < W - 2; j++) for (let i = 2; i < W - 2; i++) if (mask[j * W + i] > 0.05) src.push(j * W + i);
  if (!src.length) { for (let k = 0; k < n; k++) H[k] = orig[k]; return flow; }
  const INERTIA = 0.12, CAP = 0.55, MIN_SLOPE = 0.02, ERODE = 0.22, DEPOSIT = 0.18, EVAP = 0.018, LIFE = 64;
  for (let d = 0; d < drops; d++) {
    const s = src[(rnd() * src.length) | 0];
    let x = (s % W) + rnd() - 0.5, y = ((s / W) | 0) + rnd() - 0.5, dx = 0, dy = 0, v = 1, water = 1, sed = 0;
    for (let t = 0; t < LIFE; t++) {
      const i = x | 0, j = y | 0;
      if (i < 1 || j < 1 || i > W - 3 || j > W - 3) break;
      const u = x - i, w = y - j, k = j * W + i;
      const h00 = H[k], h10 = H[k + 1], h01 = H[k + W], h11 = H[k + W + 1];
      const gx = (h10 - h00) * (1 - w) + (h11 - h01) * w, gy = (h01 - h00) * (1 - u) + (h11 - h10) * u;
      const h = h00 * (1 - u) * (1 - w) + h10 * u * (1 - w) + h01 * (1 - u) * w + h11 * u * w;
      dx = dx * INERTIA - gx * (1 - INERTIA); dy = dy * INERTIA - gy * (1 - INERTIA);
      const l = Math.hypot(dx, dy);
      if (l < 1e-5) break;
      dx /= l; dy /= l;
      const nx = x + dx, ny = y + dy, ni = nx | 0, nj = ny | 0;
      if (ni < 1 || nj < 1 || ni > W - 3 || nj > W - 3) break;
      const nu = nx - ni, nw = ny - nj, q = nj * W + ni;
      const nh = H[q] * (1 - nu) * (1 - nw) + H[q + 1] * nu * (1 - nw) + H[q + W] * (1 - nu) * nw + H[q + W + 1] * nu * nw;
      const dh = nh - h, m = mask[k];
      if (m < 0.02) break;                                  // вышли с горы на равнину
      flow[k] += water;
      const cap = Math.max(-dh, MIN_SLOPE) * v * water * CAP;
      if (dh > 0 || sed > cap) {
        const dep = (dh > 0 ? Math.min(dh, sed) : (sed - cap) * DEPOSIT) * m;
        sed -= dep;
        H[k] += dep * (1 - u) * (1 - w); H[k + 1] += dep * u * (1 - w); H[k + W] += dep * (1 - u) * w; H[k + W + 1] += dep * u * w;
      } else {
        const er = Math.min((cap - sed) * ERODE, -dh * 0.5) * m;
        sed += er;
        // Вымывает не точку, а пятно 3×3 — без игл
        for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) H[k + b * W + c] -= er * (b === 0 && c === 0 ? 0.36 : b === 0 || c === 0 ? 0.11 : 0.05);
      }
      v = Math.sqrt(Math.max(0.05, Math.min(16, v * v - dh * 3)));
      water *= 1 - EVAP;
      x = nx; y = ny;
    }
  }
  // Осыпание: уклон круче ~55° сползает к соседям (2 прохода), чтобы не было зубцов
  const TAL = 1.45;
  for (let it = 0; it < 2; it++) for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    if (mask[k] < 0.3) continue;
    let lo = k, best = TAL;
    for (const q of [k - 1, k + 1, k - W, k + W]) { const s = H[k] - H[q]; if (s > best) { best = s; lo = q; } }
    // Крутизна исходных стен (карст, Великан) остаётся: срезаем только то, что добавила вода
    if (lo !== k && (orig[k] - orig[lo]) / cell < TAL) { const mv = (best - TAL) * 0.35; H[k] -= mv; H[lo] += mv; }
  }
  let mx = 0;
  for (let k = 0; k < n; k++) {
    // Метры обратно; силуэт гор прежний: глубже max не вымываем, выше max/3 не насыпаем
    const dlt = (H[k] * cell - orig[k]) * Math.min(1, mask[k] * 1.5);
    H[k] = orig[k] + (dlt < 0 ? -max * Math.tanh(-dlt / max) : max / 3 * Math.tanh(dlt / (max / 3)));
    flow[k] = Math.log2(1 + flow[k]);
    if (flow[k] > mx) mx = flow[k];
  }
  for (let k = 0; k < n; k++) flow[k] /= mx || 1;
  return flow;
}
