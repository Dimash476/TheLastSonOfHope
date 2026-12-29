import * as THREE from 'three';
import { U } from './shared.js';
import { RIVER_Z, QUAY_X, POND, PLANE_HALF, cityD } from '../world/layout.js';
import { WORLD } from '../config.js';

// Плоские отражения: мир ещё раз, глазами камеры, отражённой в земле или воде, в уменьшенный кадр.
// Рисуются только ближние дома, вывески, фонари, машины и герой: список детей сцены на время прохода
// подменяется коротким — обход тысяч остальных объектов не нужен, а свет и материалы те же.
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Vector4(), _plane = new THREE.Plane(), _cp = new THREE.Vector4();
export class Reflections {
  constructor({ renderer, scene, city, props, traffic, player, landmarks = [] }) {
    Object.assign(this, { renderer, scene, city, props, traffic, player, landmarks });
    this.cam = new THREE.PerspectiveCamera();
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    U.uRefl.value = this.rt.texture;
    this.lights = null; this.lightsT = 0;
    this.k = 0;            // сила (плавно)
    this.far = 420;
    this.list = [];
    this.foes = () => [];   // противники в бою: корни их моделей в сцене
    this.clear = new THREE.Color();
  }
  setSize(w, h) { this.rt.setSize(Math.max(8, Math.round(w * 0.42)), Math.max(8, Math.round(h * 0.42))); }

  // Что отражает: мокрая земля города (y = 0) или вода рядом
  plane(cam, wet) {
    const { x, y, z } = cam.position;
    if (y > 130 || y < -1) return null;
    const inCity = cityD(x, z) < PLANE_HALF && x < QUAY_X;
    if (wet > 0.3 && inCity) return 0.02;
    const near = Math.abs(z - RIVER_Z) < 260 && x > -PLANE_HALF || (x > QUAY_X - 260 && x < QUAY_X + 1500 && Math.abs(z) < 9000) || Math.hypot(x - POND.x, z - POND.z) < 260;
    return near ? WORLD.waterLevel : null;
  }

  render(camera, dt, wet, on) {
    const y = on ? this.plane(camera, wet) : null;
    const want = y === null ? 0 : 1 - THREE.MathUtils.smoothstep(camera.position.y, 80, 130);
    this.k += (want - this.k) * Math.min(1, dt * 4);
    if (y === null) { if (this.k < 0.01) this.k = 0; U.uGfx.value.z = this.k; return; }
    U.uGfx.value.z = this.k;
    U.uReflP.value.set(y, this.far, 0, 0);
    // Камера, отражённая в плоскости (как в three.js Reflector)
    const V = this.cam, w = camera.position;
    V.position.set(w.x, 2 * y - w.y, w.z);
    _t.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _p.set(0, 1, 0).applyQuaternion(camera.quaternion);
    V.up.set(_p.x, -_p.y, _p.z);
    V.lookAt(w.x + _t.x, V.position.y - _t.y, w.z + _t.z);
    V.updateMatrixWorld();
    V.fov = camera.fov; V.aspect = camera.aspect; V.near = 0.5; V.far = 1400;
    V.updateProjectionMatrix();
    U.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(V.projectionMatrix).multiply(V.matrixWorldInverse);
    // Ближняя плоскость — сама поверхность: что под ней, в отражение не попадает
    _plane.setFromNormalAndCoplanarPoint(_p.set(0, 1, 0), _t.set(w.x, y, w.z)).applyMatrix4(V.matrixWorldInverse);
    _cp.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const m = V.projectionMatrix, e = m.elements;
    _q.set((Math.sign(_cp.x) + e[8]) / e[0], (Math.sign(_cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    _cp.multiplyScalar(2 / _cp.dot(_q));
    e[2] = _cp.x; e[6] = _cp.y; e[10] = _cp.z + 1 - 0.003; e[14] = _cp.w;
    V.projectionMatrixInverse.copy(m).invert();

    const L = this.list; L.length = 0;
    const S = this.scene, R = this.renderer;
    if (!this.lights || (this.lightsT -= dt) < 0) { this.lights = []; S.traverse((o) => { if (o.isLight) this.lights.push(o); }); this.lightsT = 2; }
    for (const l of this.lights) { let v = true; for (let o = l; o; o = o.parent) if (!o.visible) { v = false; break; } if (v) L.push(l); }
    const add = (o, r) => { const b = o.boundingSphere || o.geometry?.boundingSphere; if (o.visible && (!b || Math.hypot(b.center.x - w.x, b.center.z - w.z) - b.radius < r)) L.push(o); };
    for (const o of this.city.meshes) add(o, this.far + 250);
    for (const c of this.city.attachChunks) if (Math.hypot(c.x - w.x, c.z - w.z) < this.far + 200) for (const o of c.meshes) if (/board|neon|beacon/.test(o.name)) add(o, this.far);
    for (const c of this.props.lampChunks) if (c.m.visible && Math.hypot(c.x - w.x, c.z - w.z) < this.far) L.push(c.m, c.b);
    for (const o of this.traffic.meshes) L.push(o);
    for (const o of this.landmarks) if (o.visible) L.push(o);
    for (const o of this.foes()) if (o.visible && Math.hypot(o.position.x - w.x, o.position.z - w.z) < this.far) L.push(o);
    L.push(this.player.root);

    const kids = S.children, sm = R.shadowMap, au = sm.autoUpdate, nu = sm.needsUpdate, was = R.getRenderTarget(), al = R.getClearAlpha(), mw = S.matrixWorldAutoUpdate, tc = R.toneMapping;
    R.getClearColor(this.clear);
    S.children = L; S.matrixWorldAutoUpdate = false; sm.autoUpdate = sm.needsUpdate = false;
    R.setRenderTarget(this.rt); R.setClearColor(0x000000, 0);
    try { R.clear(); R.render(S, V); } finally {
      S.children = kids; S.matrixWorldAutoUpdate = mw; sm.autoUpdate = au; sm.needsUpdate = nu; R.toneMapping = tc;
      R.setRenderTarget(was); R.setClearColor(this.clear, al);
    }
  }
}
