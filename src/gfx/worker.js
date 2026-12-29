// Поток новой графики: текстуры, облака и эрозия гор считаются в фоне, игра не ждёт
import { pbrLayer, cloudShape, cloudDetail, cloudMap } from './texgen.js';
import { erode } from './erosion.js';

self.onmessage = async ({ data }) => {
  if (data.job === 'pbr') {
    for (const name of data.names) {
      const { A, N } = pbrLayer(name, data.S);
      self.postMessage({ name, A, N }, [A.buffer, N.buffer]);
    }
    return;
  }
  if (data.job === 'clouds') {
    const map = cloudMap(256), detail = cloudDetail(32), shape = cloudShape(96);
    self.postMessage({ map, detail, shape }, [map.buffer, detail.buffer, shape.buffer]);
    return;
  }
  if (data.job === 'terrain') {
    // Маска гор: где над «землёй без гор» есть камень или где просто высоко. Город, поля, озёра и берег — 0
    const { terrainBaseRaw, islandHeight, cityD, PLANE_HALF } = await import('../world/layout.js');
    const { H, N, size } = data, W = N + 1, M = new Float32Array(W * W);
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const cell = size / N;
    for (let j = 2; j < W - 2; j++) for (let i = 2; i < W - 2; i++) {
      const k = j * W + i, h = H[k];
      if (h < 25) continue;
      const x = -size / 2 + i * cell, z = -size / 2 + j * cell, hi = ss(220, 520, h);
      const s = Math.hypot(H[k + 1] - H[k - 1], H[k + W] - H[k - W]) / (2 * cell);
      let m = Math.max(hi, ss(0.22, 0.5, s) * ss(25, 90, h));
      if (m < 1) m = Math.max(m, ss(15, 140, h - terrainBaseRaw(x, z)));
      // Город и острова — прежние до сантиметра
      if (m > 0) m *= ss(120, 420, cityD(x, z) - PLANE_HALF);
      if (m > 0 && islandHeight(x, z) !== null) m = 0;
      M[k] = m;
    }
    // Края маски мягче: горы переходят в холмы без шва
    for (let t = 0; t < 2; t++) {
      const S = M.slice();
      for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) {
        const k = j * W + i, b = (S[k] * 4 + (S[k - 1] + S[k + 1] + S[k - W] + S[k + W]) * 2 + S[k - W - 1] + S[k - W + 1] + S[k + W - 1] + S[k + W + 1]) / 16;
        M[k] = Math.min(b, S[k] > 0 ? 1 : 0);
      }
    }
    const flow = erode(H, M, W, size / N);
    self.postMessage({ H, M, flow }, [H.buffer, M.buffer, flow.buffer]);
  }
};
