import * as THREE from 'three';
import { groundHeight } from '../world/layout.js';
import { clamp, smoothstep } from '../utils.js';

// Лазер героя настоящим жаром. Луч — не трубка с краями, а светящийся объём: раскалённая нить, вокруг неё
// сияние, которое сходит на нет; по лучу бегут языки плазмы, воздух рядом дрожит. Стена и земля в точке попадания плавятся:
// за лучом тянется раскалённая борозда, остывает от белого к тёмно-красному, а копоть остаётся навсегда — пока цела стена и город
// не починили. Рядом всё освещено, летят
// искры, капает расплав, поднимается дым. Куда бьёт луч и какой у него урон — по-прежнему решает laser.js.

const BEAM_SEG = 96;                    // звеньев ленты луча: у глаз густо, дальше реже
const CORE = 0.0135, GLOW = 0.30;       // м: раскалённая нить и сияние вокруг неё
const MARKS = 6000;                     // отрезков борозды; кончатся — новые ложатся на место самых старых
const MARK_LEN = 5, MARK_STEPS = 14;    // м: на неровной земле длинный отрезок ломается на части, не больше стольких за кадр
const MARK_JOIN = 6;                    // м: пока луч идёт прямо, растёт последний отрезок, а не добавляется новый
const LIGHT = 0xffd9a0;                 // обычный цвет общей вспышки (effects.flashLight)
const BODY_LIGHT = 0.1;                 // луч упёрся в противника: лампа у самого тела, в полную силу она выбелила бы его целиком

const NOISE = /* glsl */`
  float hN(float n) { return fract(sin(n) * 43758.5453); }
  float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hN(i), hN(i + 1.0), f); }
  float hQ(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n2(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hQ(i), hQ(i + vec2(1.0, 0.0)), f.x), mix(hQ(i + vec2(0.0, 1.0)), hQ(i + 1.0), f.x), f.y);
  }`;
// Свет прибавляется к кадру, но яркая середина ещё и закрывает фон — иначе над светлым небом луч выцветал бы
const premul = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();

export class HeatRay {
  constructor(scene, world) {
    this.world = world;
    this.t = 0;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.makeBeams();
    this.makeGlares();
    this.makeMarks(scene);
    this.last = null;      // где борозда оборвалась: { p, n, seg }
    this.smoke = 0;
  }

  // ---------------------------------------------------------------- лучи
  makeBeams() {
    // Лента, всегда повёрнутая ребром от камеры: x — поперёк (−1..1), y — доля длины
    const pos = [], idx = [];
    for (let i = 0; i <= BEAM_SEG; i++) {
      const s = i / BEAM_SEG, y = s * s * s;
      pos.push(-1, y, 0, 1, y, 0);
      if (i < BEAM_SEG) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const vert = /* glsl */`
      uniform vec3 uTo; uniform float uCore, uGlow, uPx;
      varying float vX, vZ, vA, vDim, vPath, vNear, vDist;
      void main() {
        vec3 p = uTo * position.y, toCam = cameraPosition - (modelMatrix * vec4(p, 1.0)).xyz;
        float dist = max(length(toCam), 1e-3), len = max(length(uTo), 1e-3);
        vec3 ax = uTo / len, side = cross(ax, toCam / dist);
        float s = max(length(side), 1e-3);
        // Нить не тоньше пикселя: издали луч не рябит и не рвётся
        // У самых глаз поток тонкий и раскрывается на первых полуметрах
        float open = smoothstep(0.0, 0.7, position.y * len), c = uCore * mix(0.45, 1.0, open);
        vA = max(c, uPx * dist * 0.8);
        vDim = mix(1.0, sqrt(c / vA), 0.6);
        float hw = max(uGlow, vA * 5.0);
        vX = position.x * hw; vZ = position.y * len;
        vPath = min(1.0 / s, 2.2);              // смотрим вдоль луча — света на пути взгляда больше
        vNear = smoothstep(0.12, 0.7, dist); vDist = dist;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + side / s * vX, 1.0);
      }`;
    this.beamU = { uTo: null, uCore: { value: CORE }, uGlow: { value: GLOW }, uPx: { value: 0.001 }, uT: { value: 0 }, uP: { value: 0 }, uB: { value: 0 }, uFlare: { value: 0 }, uSeed: null };
    const beam = (seed) => new THREE.ShaderMaterial({
      ...premul, side: THREE.DoubleSide,
      uniforms: { ...this.beamU, uTo: { value: new THREE.Vector3() }, uSeed: { value: seed } },
      vertexShader: vert,
      fragmentShader: /* glsl */`
        uniform float uT, uP, uB, uFlare, uSeed, uGlow; varying float vX, vZ, vA, vDim, vPath, vNear;
        ${NOISE}
        void main() {
          // Мелкое вдоль луча гаснет, когда становится чаще пикселя
          float fz = fwidth(vZ), k1 = 1.0 - smoothstep(0.35, 1.2, fz), k2 = 1.0 - smoothstep(0.08, 0.3, fz);
          float s1 = mix(0.5, n1(vZ * 0.8 - uT * 34.0 + uSeed), k1), s2 = mix(0.5, n1(vZ * 3.3 - uT * 90.0 + uSeed * 3.0), k2);
          float born = smoothstep(0.0, 0.5, vZ);
          // Усиленный луч — прямой, как струна: мощь в толщине и жаре, а не в извивах
          float x = vX - (s1 - 0.5) * vA * 0.7 * (1.0 - uB) * born;
          float r = abs(x) / (vA * mix(0.8 + 0.4 * s2, 1.0, uB));
          float core = exp(-r * r), body = exp(-r * r * mix(0.10, 0.075, uB));
          float w = 1.0 - (vX * vX) / (uGlow * uGlow); w = max(w, 0.0); w *= w;
          float h = abs(x) / (uGlow * 0.16), halo = w / (1.0 + h * h) * smoothstep(0.0, 0.8, vZ);
          // Языки плазмы вьются вокруг нити и рвутся; у усиленного их нет — сплошной поток
          float fil = 0.0;
          for (int i = 0; i < 3; i++) {
            float fi = float(i), a = n1(vZ * (0.5 + 0.23 * fi) - uT * (26.0 + 9.0 * fi) + fi * 31.0 + uSeed);
            float off = (a - 0.5) * vA * 9.0;
            float q = (vX - off) / (vA * 0.5);
            fil += exp(-q * q) * smoothstep(0.45, 0.85, n1(vZ * 1.1 - uT * 44.0 + fi * 17.0 + uSeed));
          }
          fil *= k1 * born * 0.35 * (1.0 - uB);
          float live = mix(0.84 + 0.64 * s1 * s2, 1.04 + 0.16 * s1, uB) * (1.0 + 0.9 * uFlare) * uP * vDim;
          vec3 hot = mix(vec3(7.0, 4.6, 2.5), vec3(6.2, 1.15, 0.55), uB);
          vec3 mid = mix(vec3(3.4, 0.95, 0.10), vec3(3.0, 0.10, 0.04), uB);
          vec3 far = mix(vec3(1.25, 0.24, 0.02), vec3(1.15, 0.022, 0.012), uB);
          vec3 col = hot * core + mid * (body * 0.75 + fil) + far * halo * 0.62 * vPath;
          float a = clamp(core + body * mix(0.55, 0.85, uB) + halo * 0.22 + fil * 0.4, 0.0, 1.0);
          gl_FragColor = vec4(max(col, 0.0) * live * vNear, clamp(a * live, 0.0, 1.0) * vNear);
        }`,
    });
    // Дрожащий горячий воздух вокруг луча — в текстуру сдвигов ударных волн (effects.airScene)
    const haze = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { ...this.beamU, uTo: { value: new THREE.Vector3() }, uSeed: { value: 0 }, uGlow: { value: 0.75 } },
      vertexShader: vert,
      fragmentShader: /* glsl */`
        uniform float uT, uP, uB, uGlow; varying float vX, vZ, vA, vNear, vDist;
        ${NOISE}
        void main() {
          float w = max(0.0, 1.0 - (vX * vX) / (uGlow * uGlow)), k = 1.0 - smoothstep(0.1, 0.5, fwidth(vZ));
          vec2 q = vec2(vX * 7.0, vZ * 3.0 - uT * 5.0);
          vec2 s = vec2(n2(q), n2(q + 41.0)) - 0.5;
          // Дрожит только воздух вокруг: сам луч сдвигать нельзя — он пойдёт зигзагом. Вдали сдвиг мельче самого луча
          float around = smoothstep(0.10 + 0.16 * uB, 0.34 + 0.20 * uB, abs(vX));
          gl_FragColor = vec4(s * w * around * k * uP * min(0.0075, 0.05 / vDist) * smoothstep(0.4, 1.6, vZ) * vNear, 0.0, 1.0);
        }`,
    });
    this.beams = [0, 1].map((i) => {
      const m = new THREE.Mesh(geo, beam(i * 57.3));
      m.frustumCulled = false;
      m.renderOrder = 8;
      this.group.add(m);
      return m;
    });
    this.haze = new THREE.Mesh(geo, haze);
    this.haze.frustumCulled = false;
    this.haze.visible = false;
    this.world.effects.airScene.add(this.haze);
  }

  // ---------------------------------------------------------------- блики: глаза и точка попадания
  makeGlares() {
    const plane = new THREE.PlaneGeometry(2, 2);
    const glare = () => {
      const m = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        ...premul,
        uniforms: { uSize: { value: 0.1 }, uPush: { value: 0.05 }, uK: { value: 0 }, uB: this.beamU.uB, uStreak: { value: 0 }, uT: this.beamU.uT, uRough: { value: 0 } },
        vertexShader: /* glsl */`
          uniform float uSize, uPush; varying vec2 vP;
          void main() {
            vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mv.xyz -= normalize(mv.xyz) * min(uPush, length(mv.xyz) * 0.6);   // к камере: блик не режет о лицо и стену
            mv.xy += position.xy * uSize; vP = position.xy;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */`
          uniform float uK, uB, uStreak, uT, uRough; varying vec2 vP;
          ${NOISE}
          void main() {
            float r = length(vP); if (r > 1.0) discard;
            float an = atan(vP.y, vP.x), e = 1.0 - r;
            // Кипящий край у точки попадания: лучики разной длины, каждый миг другие
            float ray = mix(1.0, 0.55 + 0.9 * n2(vec2(an * 5.0, uT * 17.0)) , uRough * smoothstep(0.02, 0.35, r));
            float core = exp(-r * r * 90.0), mid = exp(-r * r * 16.0) * ray, halo = e * e * e * ray;
            float line = exp(-abs(vP.y) * 34.0) * exp(-vP.x * vP.x * 5.0) * e * uStreak;
            vec3 hot = mix(vec3(8.0, 5.6, 3.2), vec3(7.5, 2.4, 1.4), uB), c1 = mix(vec3(3.2, 0.95, 0.12), vec3(3.0, 0.12, 0.05), uB), c2 = mix(vec3(0.85, 0.17, 0.015), vec3(0.85, 0.02, 0.01), uB);
            vec3 col = hot * core + c1 * (mid + line) + c2 * halo;
            gl_FragColor = vec4(col * uK, clamp((core + mid * 0.6) * uK, 0.0, 1.0));
          }`,
      }));
      m.frustumCulled = false;
      m.renderOrder = 9;
      this.group.add(m);
      return m;
    };
    this.eyeGlare = [glare(), glare()];
    for (const m of this.eyeGlare) { m.material.uniforms.uStreak.value = 0.5; m.material.uniforms.uPush.value = 0.035; }
    this.hitGlare = glare();
    this.hitGlare.material.uniforms.uRough.value = 1;
  }

  // ---------------------------------------------------------------- борозда: кольцо отрезков, остывают сами в шейдере
  makeMarks(scene) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (n) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; };
    this.mA = at('aA');   // начало отрезка, когда луч там был
    this.mB = at('aB');   // конец, радиус
    this.mN = at('aN');   // нормаль поверхности, когда луч был в конце
    g.instanceCount = 0;
    this.markGeo = g;
    this.markSeg = new Array(MARKS).fill(null);
    this.markAt = 0;
    this.checkAt = 0;     // какие отрезки на земле проверяем в этот кадр
    this.marks = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...premul, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      uniforms: { uT: this.beamU.uT, uPx: this.beamU.uPx },
      vertexShader: /* glsl */`
        attribute vec4 aA, aB, aN; uniform float uT, uPx; varying vec2 vP; varying float vL, vR, vAge, vS, vFar;
        void main() {
          vR = aB.w; vS = fract(dot(aA.xyz, vec3(0.137, 0.291, 0.173)));
          if (vR <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          vec3 ab = aB.xyz - aA.xyz, n = aN.xyz; vL = length(ab);
          vec3 u = vL > 1e-3 ? ab / vL : normalize(abs(n.y) > 0.9 ? cross(n, vec3(1.0, 0.0, 0.0)) : cross(n, vec3(0.0, 1.0, 0.0)));
          vec3 v = normalize(cross(n, u));
          vP = vec2((position.x * 0.5 + 0.5) * (vL + 2.0 * vR) - vR, position.y * vR);
          vAge = max(0.0, uT - mix(aA.w, aN.w, vL > 1e-3 ? clamp(vP.x / vL, 0.0, 1.0) : 1.0));
          vec3 p = aA.xyz + u * vP.x + v * vP.y;
          float d = length(cameraPosition - (modelMatrix * vec4(p, 1.0)).xyz);
          vFar = smoothstep(0.3, 1.1, vR / (d * uPx));   // тоньше пикселя — гаснет, а не рябит
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + n * (0.05 + d * 0.0012), 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uT; varying vec2 vP; varying float vL, vR, vAge, vS, vFar;
        ${NOISE}
        void main() {
          float d = length(vec2(vP.x - clamp(vP.x, 0.0, vL), vP.y)) / vR;
          vec2 q = vP / vR + vS * 37.0;
          float rough = n2(q * 2.3) * 0.6 + n2(q * 6.1) * 0.4;
          float r = d + (rough - 0.5) * 0.42;
          if (r > 1.0) discard;
          // Жар: середина белая, к краям холоднее; остывает за секунды, дольше всего светятся трещины
          float heat = clamp(1.0 - r / 0.44, 0.0, 1.0), crack = smoothstep(0.56, 0.74, n2(q * 9.0 + 5.0));
          float T = sqrt(heat) * (exp(-vAge * 1.15) + 0.38 * crack * exp(-vAge * 0.38)) * (0.72 + 0.5 * rough);
          vec3 glow = vec3(1.5, 0.16, 0.012) * smoothstep(0.04, 0.42, T) + vec3(2.4, 1.05, 0.14) * smoothstep(0.34, 0.74, T) + vec3(3.6, 3.0, 2.0) * smoothstep(0.7, 1.05, T);
          // Пока раскалено — светится и копоть вокруг
          glow += vec3(0.55, 0.08, 0.006) * exp(-vAge * 1.7) * (1.0 - smoothstep(0.25, 0.95, d));
          float soot = (1.0 - smoothstep(0.30, 1.0, r)) * 0.88;
          gl_FragColor = vec4(vec3(0.012, 0.010, 0.009) * soot + glow, soot) * vFar;
        }`,
    }));
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 2;
    this.marks.visible = false;
    scene.add(this.marks);
  }

  // На видеокарту уходят только тронутые отрезки
  touchMark(i) { for (const m of [this.mA, this.mB, this.mN]) { m.addUpdateRange(i * 4, 4); m.needsUpdate = true; } }

  mark(a, b, n, r, seg, t0 = this.t) {
    const i = this.markAt, k = i * 4;
    this.markAt = (i + 1) % MARKS;
    this.mA.array.set([a.x, a.y, a.z, t0], k);
    this.mB.array.set([b.x, b.y, b.z, r], k);
    this.mN.array.set([n.x, n.y, n.z, this.t], k);
    this.markSeg[i] = seg;
    this.markGeo.instanceCount = Math.max(this.markGeo.instanceCount, i + 1);
    this.touchMark(i);
    return i;
  }

  // Борозда от прошлой точки к новой: по той же стене или по земле — сплошная, иначе с новой точки
  burn(p, n, seg, r) {
    const L = this.last;
    // Дом собран из секций: на стыке двух, стоящих в одной плоскости, борозда не рвётся
    const flush = L && L.seg !== seg && L.seg && seg && L.n.dot(n) > 0.99 && Math.abs(_d.subVectors(p, L.p).dot(n)) < 0.08;
    const same = L && (L.seg === seg || flush) && L.n.dot(n) > 0.6 && L.p.distanceTo(p) < MARK_LEN * MARK_STEPS;
    if (!same) { this.last = { p: p.clone(), n: n.clone(), seg, t: this.t, i: this.mark(p, p, n, r, seg) }; return; }
    const d = L.p.distanceTo(p), A = this.mA.array, B = this.mB.array, N = this.mN.array, k = L.i * 4;
    _a.set(A[k], A[k + 1], A[k + 2]);
    const len = _a.distanceTo(L.p);
    if (d < r * 0.22 && !flush) {
      // Луч стоит на месте — точка горячая, а пятно медленно растёт. Длинный отрезок целиком не раздуваем — ставим на его конец пятно
      if (len > r * 0.5) L.i = this.mark(L.p, L.p, n, r, seg);
      else { A[k + 3] = N[k + 3] = this.t; B[k + 3] = Math.min(r * 1.7, B[k + 3] + r * 0.006); this.touchMark(L.i); }
      L.t = this.t;
      return;
    }
    // Идёт прямо — тянем последний отрезок: насколько его нынешний конец отойдёт от новой прямой
    const whole = _a.distanceTo(p);
    if (!flush && whole < MARK_JOIN && L.n.dot(n) > 0.995 && Math.abs(B[k + 3] - r) < r * 0.2) {
      const t = clamp(_d.subVectors(p, _a).dot(_b.subVectors(L.p, _a)) / (whole * whole || 1), 0, 1);
      if (whole > len && _b.copy(_a).addScaledVector(_d, t).distanceTo(L.p) < r * 0.12) {
        B[k] = p.x; B[k + 1] = p.y; B[k + 2] = p.z; N[k + 3] = this.t;
        this.touchMark(L.i);
        L.p.copy(p); L.n.copy(n); L.t = this.t;
        return;
      }
    }
    // Стена и ровная земля — один отрезок; по рельефу — ломаная
    let m = 1;
    if (!seg) for (let i = 1; i < 4 && m === 1; i++) { _b.lerpVectors(L.p, p, i / 4); if (Math.abs(groundHeight(_b.x, _b.z) - _b.y) > 0.06) m = clamp(Math.ceil(d / MARK_LEN), 2, MARK_STEPS); }
    _a.copy(L.p);
    for (let i = 1, t = L.t; i <= m; i++) {
      _b.lerpVectors(L.p, p, i / m);
      if (!seg && i < m) _b.y = groundHeight(_b.x, _b.z);
      L.i = this.mark(_a, _b, n, r, seg, t);
      t += (this.t - L.t) / m;
      _a.copy(_b);
    }
    L.p.copy(p); L.n.copy(n); L.t = this.t; L.seg = seg;
  }

  // Стена рухнула, земля просела — борозды там больше нет
  drop(i) {
    this.markSeg[i] = null;
    this.mB.array[i * 4 + 3] = 0;
    this.touchMark(i);
    if (this.last?.i === i) this.last = null;
  }

  clear() {
    this.mB.array.fill(0);
    this.mB.clearUpdateRanges();
    this.mB.needsUpdate = true;
    this.markSeg.fill(null);
    this.markAt = this.markGeo.instanceCount = 0;
    this.last = null;
    this.marks.visible = false;
  }

  // ---------------------------------------------------------------- каждый кадр
  // Остывание идёт и без луча
  tick(dt) {
    this.t += dt;
    const count = this.markGeo.instanceCount;
    if (this.t > 3600) {
      // Время в шейдере — float32: раз в час сдвигаем начало отсчёта, возраст борозд прежний
      this.t -= 3000;
      for (let i = 0; i < count; i++) { this.mA.array[i * 4 + 3] -= 3000; this.mN.array[i * 4 + 3] -= 3000; }
      for (const m of [this.mA, this.mN]) { m.clearUpdateRanges(); m.needsUpdate = true; }
      if (this.last) this.last.t -= 3000;
    }
    const cam = this.world.camera;
    this.beamU.uT.value = this.t;
    this.beamU.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / Math.max(1, innerHeight * Math.min(devicePixelRatio, 1.25));
    this.marks.visible = count > 0 && !this.world.planetMap?.active;
    if (!this.marks.visible) return;
    for (let i = 0; i < count; i++) { const s = this.markSeg[i]; if (s && !s.alive) this.drop(i); }
    // Земля под бороздой могла осыпаться (горы ломаются) — проверяем понемногу
    for (let j = Math.min(60, count); j > 0; j--) {
      const i = this.checkAt = (this.checkAt + 1) % count, k = i * 4, A = this.mA.array;
      if (!this.markSeg[i] && this.mB.array[k + 3] > 0 && Math.abs(groundHeight(A[k], A[k + 2]) - A[k + 1]) > 1.2) this.drop(i);
    }
  }

  hide() {
    if (!this.group.visible) return;
    this.group.visible = this.haze.visible = false;
    this.world.effects.haze = false;
    this.last = null;
    const F = this.world.effects.flashLight;
    if (F) F.color.setHex(LIGHT);
  }

  // s: eL, eR — глаза, end — куда долетел луч, hit, dir; on — луч есть, P — мощность, B — усиление, flare — вспышка включения,
  // eyeK — свет глаз, arrived — достал до цели, res — что задел (laser.trace), first — вид из глаз
  update(dt, s) {
    const W = this.world, cam = W.camera, U = this.beamU, { P, B } = s;
    this.group.visible = true;
    const breath = 1 + 0.06 * Math.sin(this.t * 41) + 0.04 * Math.sin(this.t * 67);
    U.uP.value = s.on ? (0.35 + 0.65 * P) * breath : 0;
    U.uB.value = B;
    U.uFlare.value = s.flare;
    U.uCore.value = CORE * (0.45 + 0.55 * P) * (1 + 1.9 * B);
    U.uGlow.value = GLOW * (0.6 + 0.4 * P) * (1 + 0.8 * B) * (s.first ? 0.45 : 1);
    // Из глаз камера стоит в самом луче: лучи начинаются за краем кадра, по сторонам и чуть ниже взгляда, — среза не видно
    const side = _d.subVectors(s.eR, s.eL).normalize();
    [s.eL, s.eR].forEach((e, i) => {
      const m = this.beams[i];
      m.visible = s.on;
      m.position.copy(e);
      if (s.first) { m.position.addScaledVector(side, (i ? 1 : -1) * 0.39).addScaledVector(s.dir, 0.08); m.position.y -= 0.16; }
      m.material.uniforms.uTo.value.subVectors(s.end, m.position);
      const G = this.eyeGlare[i], u = G.material.uniforms;
      G.visible = !s.first;
      G.position.copy(e).addScaledVector(s.dir, 0.004);
      // Блик виден тому, кому светят в лицо; сбоку и сзади — слабее
      const face = smoothstep(-0.35, 0.75, _a.subVectors(cam.position, e).normalize().dot(s.dir));
      u.uK.value = s.eyeK * (0.3 + 0.7 * face) * (1 + s.flare);
      u.uSize.value = (0.035 + 0.075 * s.eyeK * (0.4 + 0.6 * face)) * (1 + 0.7 * B);
    });
    this.haze.visible = s.on && !s.first;
    W.effects.haze = this.haze.visible;
    this.haze.position.copy(s.eL).add(s.eR).multiplyScalar(0.5);
    this.haze.material.uniforms.uTo.value.subVectors(s.end, this.haze.position);

    // Точка попадания
    const far = s.res.dist, on = s.arrived && s.on, H = this.hitGlare, u = H.material.uniforms;
    const size = Math.min(7, 0.9 + far * 0.011) * (0.35 + 0.65 * P) * (1 + 0.8 * B) * s.glowK;
    H.visible = on;
    H.position.copy(s.hit);
    u.uSize.value = size * (0.92 + 0.16 * Math.random());
    u.uPush.value = size * 0.4;
    u.uK.value = (0.5 + 0.5 * P) * (1 + s.flare);

    // Настоящий свет — один на всю игру (вспышка): у цели, а если она далеко — у лица героя
    const F = W.effects.flashLight;
    if (F && s.on) {
      const toCam = cam.position.distanceTo(s.hit), near = on && toCam < 260;
      // Ночью и в вечернем бою кадр светлее, а вплотную лампа заняла бы его весь: в обоих случаях она слабее
      const soft = Math.min(1, 0.52 / (W.gfx?.env.exposure || 0.5)) ** 1.5 * clamp(0.15 + toCam / 40, 0, 1) * (s.res.boss ? BODY_LIGHT : 1);
      F.color.setRGB(1, 0.42 - 0.34 * B, 0.1 - 0.06 * B);
      // Вода — зеркало: лампа над ней отразилась бы отдельным пятном, поэтому слабее и у самой поверхности
      if (near && s.water) { F.position.copy(s.hit).y += 0.3; F.intensity = Math.max(F.intensity, 3 + 5 * P); }
      else if (near) { F.position.copy(s.hit).addScaledVector(s.n || _n.copy(s.dir).negate(), 1.6 + size * 0.3); F.intensity = Math.max(F.intensity, (60 + 160 * P) * soft * (1 + 0.8 * B) * (0.85 + 0.3 * Math.random())); }
      else { F.position.copy(s.eL).add(s.eR).multiplyScalar(0.5).addScaledVector(s.dir, 0.55); F.intensity = Math.max(F.intensity, (0.7 + 1.1 * P) * (1 + 0.6 * B) * breath); }
    }
    if (!on) { this.last = null; return; }
    this.impact(dt, s, far);
  }

  // Плавление: борозда, искры, капли, дым
  impact(dt, s, far) {
    const W = this.world, { P, B, hit, n, res } = s;
    const k = Math.min(4, 1 + far * 0.008);   // издали мелкое не видно — искры крупнее
    const inWorld = Math.max(Math.abs(hit.x), Math.abs(hit.y), Math.abs(hit.z)) < 60000 && !W.planetMap?.active;
    if (n && inWorld && !s.water && (res.ground || (res.seg && (res.seg.type !== 'shape' || res.n)))) this.burn(hit, n, res.wall || res.seg || null, Math.min(2.4, 0.42 + far * 0.0022) * (0.6 + 0.4 * P) * (1 + 0.8 * B));
    else this.last = null;
    const out = _n.copy(n || _p.copy(s.dir).negate());
    // Искры — веером от поверхности и немного назад по лучу
    const N = (1.2 + 3.6 * P + 5 * B) * dt * 60, cnt = Math.floor(N) + (Math.random() < N % 1 ? 1 : 0);
    _p.copy(hit).addScaledVector(out, 0.12 * k);
    if (!s.water) {
      _d.copy(out).multiplyScalar(0.75).addScaledVector(s.dir, -0.2);
      W.sparks.burst(_p, cnt, { size: [0.05 * k, 0.15 * k], speed: (8 + 10 * B) * Math.sqrt(k), dir: _d, life: [0.25, 0.85], color: B > 0.4 ? 0xff5a28 : 0xffb060, gravity: 20 });
      if (Math.random() < dt * (9 + 14 * B)) W.sparks.burst(_p, 1, { size: [0.14 * k, 0.26 * k], speed: 2.6 * Math.sqrt(k), dir: _d.copy(out).multiplyScalar(0.5), life: [0.9, 1.7], color: B > 0.4 ? 0xff3010 : 0xff7a24, gravity: 12 });
    }
    this.smoke -= dt * (0.4 + 0.6 * P);
    if (this.smoke > 0) return;
    this.smoke = 0.09;
    if (s.water) W.dust.burst(_p, 2 + Math.round(2 * B), { size: [1.4 * k, 3.4 * k], speed: 2.5, dir: _d.set(0, 0.8, 0), life: [0.9, 2.2], color: 0xdfe7ea, rise: 3, alpha: 0.55 });
    else W.dust.burst(_p, 1 + Math.round(1.5 * B), { size: [0.7 * k, 2.2 * k], speed: 1.1, dir: _d.copy(out).multiplyScalar(0.8), life: [1.6, 3.6], color: 0x2b2826, rise: 2.4, alpha: 0.42, plume: true });
  }
}
