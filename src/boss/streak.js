import * as THREE from 'three';

// Шлейф света за героем: яркая белая сердцевина, по краям цветное свечение, к хвосту гаснет.
// Точки добавляет тот, кто ведёт героя (за кадр можно несколько: на сверхскорости иначе выйдет ломаная).
// Точки хранятся от своего начала (origin): и у Юпитера шлейф не дрожит.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const REBASE = 20000;   // м: дальше от начала точки переносятся к новому

export class Streak {
  // color — свечение по краям, core — сердцевина (обе ярче 1: их подхватывает bloom), life — с, width — множитель толщины
  constructor(scene, { color = [0.3, 0.62, 1.9], core = [2.4, 2.9, 3.6], n = 240, life = 0.8, width = 1, minW = 0.22 } = {}) {
    this.n = n;
    this.life = life;
    this.width = width;
    this.minW = minW;
    this.pts = Array.from({ length: n }, () => new THREE.Vector3());
    this.ages = new Float32Array(n).fill(99);
    this.head = 0;
    this.count = 0;
    this.origin = new THREE.Vector3();
    this.pos = new Float32Array(n * 6);
    this.alpha = new Float32Array(n * 2);
    const side = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { side[i * 2] = 1; side[i * 2 + 1] = -1; }
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aS', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uColor: { value: new THREE.Vector3(...color) }, uCore: { value: new THREE.Vector3(...core) } },
      vertexShader: 'attribute float aA; attribute float aS; varying float vA; varying float vS; void main() { vA = aA; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uColor, uCore; varying float vA; varying float vS;
        void main() {
          float e = 1.0 - abs(vS);
          vec3 col = uColor * e * e + uCore * pow(e, 7.0) * smoothstep(0.15, 0.7, vA);
          gl_FragColor = vec4(col * vA, vA * e);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  setColor(color, core) {
    this.mat.uniforms.uColor.value.set(...color);
    if (core) this.mat.uniforms.uCore.value.set(...core);
  }

  clear() {
    this.count = 0;
    this.ages.fill(99);
    this.mesh.visible = false;
  }

  get alive() { return this.count > 0 && this.mesh.visible; }

  // Новая точка шлейфа (мир); age — сколько ей уже (для точек, досчитанных внутри кадра)
  add(p, age = 0) {
    if (this.count === 0) this.origin.copy(p);
    else if (p.distanceToSquared(this.origin) > REBASE * REBASE) {
      _a.subVectors(this.origin, p);
      for (const q of this.pts) q.add(_a);
      this.origin.copy(p);
    }
    this.head = (this.head + 1) % this.n;
    this.pts[this.head].subVectors(p, this.origin);
    this.ages[this.head] = age;
    this.count = Math.min(this.n, this.count + 1);
  }

  // cam — позиция камеры (мир), lens — тангенс половины угла камеры: толщина на экране почти постоянна.
  // fwd — куда смотрит камера (необязательно): точки за её спиной гаснут, иначе шлейф, ушедший назад мимо камеры,
  // растягивается через весь кадр серым листом
  update(dt, cam, lens, fwd = null) {
    const n = this.n;
    for (let i = 0; i < n; i++) this.ages[i] += dt;
    if (!this.count) { this.mesh.visible = false; return; }
    _c.subVectors(cam, this.origin);
    let any = false, last = 0;
    for (let i = 0; i < this.count; i++) {
      const k = (this.head - i + n) % n, a = this.pts[k];
      const b = this.pts[(this.head - Math.min(this.count - 1, i + 1) + n) % n];
      const kn = (this.head - Math.max(0, i - 1) + n) % n;
      // Направление вдоль шлейфа: у точки берём соседей с обеих сторон, так стыки без заломов
      _a.subVectors(i > 0 ? this.pts[kn] : a, b);
      _b.subVectors(_c, a);
      const far = _b.length();
      const front = fwd ? Math.min(1, Math.max(0, (-_b.dot(fwd) - 2) / 10)) : 1;
      _a.cross(_b);
      if (_a.lengthSq() < 1e-8) _a.set(0, 0.001, 0); else _a.normalize();
      const fade = Math.max(0, 1 - this.ages[k] / this.life);
      // Голова тонкая: шлейф выходит из тела, а не накрывает его
      const headK = Math.min(1, (i + 0.5) / 4);
      const w = Math.max(this.minW, far * lens * 0.011 * this.width) * (0.3 + 0.7 * fade) * headK;
      const o = i * 6;
      this.pos[o] = a.x + _a.x * w; this.pos[o + 1] = a.y + _a.y * w; this.pos[o + 2] = a.z + _a.z * w;
      this.pos[o + 3] = a.x - _a.x * w; this.pos[o + 4] = a.y - _a.y * w; this.pos[o + 5] = a.z - _a.z * w;
      // У самой камеры шлейф гаснет: в погоне сзади он идёт сквозь камеру и закрыл бы кадр белым листом
      const near = Math.min(1, Math.max(0, (far - 6) / 30));
      const al = i === this.count - 1 ? 0 : Math.pow(fade, 1.4) * near * near * front;
      this.alpha[i * 2] = this.alpha[i * 2 + 1] = al;
      if (al > 0.004) { any = true; last = i; }
    }
    // Все точки отжили: шлейф пуст, следующая точка начнёт новый
    if (!any) { this.count = 0; this.mesh.visible = false; return; }
    this.mesh.visible = true;
    this.mesh.position.copy(this.origin);
    this.mesh.geometry.setDrawRange(0, Math.max(0, last + 1) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aA.needsUpdate = true;
  }
}
