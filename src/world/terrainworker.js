// Поток для сетки высот рельефа: считает свою полосу строк (см. terrainHeights в layout.js)
import { terrainHeightRaw } from './layout.js';

self.onmessage = ({ data: { j0, j1, N, size, pts } }) => {
  // Отдельные точки (дальняя земля): xz подряд
  if (pts) {
    const h = new Float32Array(pts.length / 2);
    for (let i = 0; i < h.length; i++) h[i] = terrainHeightRaw(pts[i * 2], pts[i * 2 + 1]);
    self.postMessage(h, [h.buffer]);
    return;
  }
  const W = N + 1, a = new Float32Array((j1 - j0) * W);
  for (let j = j0; j < j1; j++) for (let i = 0; i <= N; i++) {
    a[(j - j0) * W + i] = terrainHeightRaw(-size / 2 + (i / N) * size, -size / 2 + (j / N) * size);
  }
  self.postMessage(a, [a.buffer]);
};
