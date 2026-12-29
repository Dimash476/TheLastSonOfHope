import * as THREE from 'three';
import { LAYERS } from './texgen.js';
import { U } from './shared.js';
import { TERRAIN_RES, terrainHeights } from '../world/layout.js';
import { WORLD } from '../config.js';

// Тяжёлые данные новой графики: считаются в потоках после загрузки игры, видеокарте отдаются по готовности
const SIZE = 512;
export class Assets {
  constructor(renderer) {
    this.renderer = renderer;
    this.pbr = this.clouds = this.terrain = null;    // null — ещё не готово
    this.started = false;
    this.onReady = () => {};
  }
  start() {
    if (this.started) return;
    this.started = true;
    const spawn = (msg, transfer, on) => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { if (on(e.data)) w.terminate(); };
      w.onerror = (e) => { console.warn('gfx: поток не ответил', e.message || e); w.terminate(); };
      w.postMessage(msg, transfer);
    };
    // Материалы — двумя потоками, складываются в один массив слоёв
    const n = LAYERS.length, A = new Uint8Array(SIZE * SIZE * 4 * n), N = new Uint8Array(SIZE * SIZE * 4 * n);
    let left = n;
    for (const names of [LAYERS.slice(0, n / 2), LAYERS.slice(n / 2)]) {
      let mine = names.length;
      spawn({ job: 'pbr', names, S: SIZE }, [], (d) => {
        const at = LAYERS.indexOf(d.name) * SIZE * SIZE * 4;
        A.set(d.A, at); N.set(d.N, at);
        if (--left === 0) { this.pbr = { A: arrayTex(A, n, this.renderer), N: arrayTex(N, n, this.renderer) }; U.uPbrA.value = this.pbr.A; U.uPbrN.value = this.pbr.N; this.onReady('pbr'); }
        return --mine === 0;
      });
    }
    spawn({ job: 'clouds' }, [], (d) => {
      const vol = (data, S) => {
        const t = new THREE.Data3DTexture(data, S, S, S);
        t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType;
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
        t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true;
        return t;
      };
      const map = new THREE.DataTexture(d.map, 256, 256);
      map.wrapS = map.wrapT = THREE.RepeatWrapping; map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
      this.clouds = { map, detail: vol(d.detail, 32), shape: vol(d.shape, 96) };
      this.onReady('clouds');
      return true;
    });
    const H = terrainHeights.slice();
    spawn({ job: 'terrain', H, N: TERRAIN_RES, size: WORLD.terrainSize }, [H.buffer], (d) => { this.terrain = d; this.onReady('terrain'); return true; });
  }
}
function arrayTex(data, n, renderer) {
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, n);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
