import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U, CLOUD_SHADE_GLSL } from './shared.js';

// Небо новой графики: объёмные облака (лучи шагают сквозь слой в уменьшенном разрешении, кадры накапливаются),
// их тени на земле, лучи солнца сквозь разрывы и размытие движения.
//
// Порядок в кадре (gfx/index.js): основной проход → облака (по его глубине) → наложение на кадр → размытие.

const VERT = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }';
// Плотность облаков в точке. w — карта погоды: густота и высота макушек
const DENSITY = /* glsl */`
  uniform highp sampler3D tShape, tDetail; uniform sampler2D tMap;
  uniform float uCover, uB, uT; uniform vec3 uWind; uniform float uFlat;
  float remap(float x, float a, float b) { return clamp((x - a) / (b - a), 0.0, 1.0); }
  float densLo(vec3 p, float lod, out float hf) {
    hf = (p.y - uB) / (uT - uB);
    if (hf <= 0.0 || hf >= 1.0) return 0.0;
    vec2 w = textureLod(tMap, (p.xz + uWind.xz) / 34000.0, 0.0).rg;
    float edge = 1.0 - uCover;
    float cov = remap(w.r, edge - 0.04, edge + mix(0.42, 0.16, uFlat));
    if (cov <= 0.0) return 0.0;
    float top = mix(0.30 + 0.70 * w.g, 0.85, uFlat) * mix(sqrt(cov), 1.0, uFlat * 0.6);
    float prof = smoothstep(0.0, 0.09, hf) * (1.0 - smoothstep(top * 0.45, top, hf));
    float s = textureLod(tShape, (p + uWind) * vec3(1.0, 1.25, 1.0) / 5200.0, lod).r;
    s = mix(s, textureLod(tShape, (p + uWind * 1.3) * vec3(1.0, 1.3, 1.0) / 1730.0, lod).r, 0.28);
    return remap(s * (0.62 + 0.38 * prof), 1.0 - prof * (0.42 + 0.44 * cov), 1.0) * mix(1.0, 0.75, uFlat);
  }
  float dens(vec3 p, float t, out float hf) {
    float d = densLo(p, clamp(t / 16000.0, 0.0, 2.0), hf);
    if (d <= 0.0) return 0.0;
    // Кромка: у днища — рваные клочья, у макушки — клубы; вдали мелочь не нужна
    float k = 1.0 - smoothstep(9000.0, 22000.0, t);
    if (k > 0.0) {
      float e = textureLod(tDetail, (p + uWind * 1.6) / 760.0, clamp(t / 6000.0, 0.0, 3.0)).r;
      e = mix(1.0 - e, e, clamp(hf * 4.0, 0.0, 1.0));
      d = remap(d, (1.0 - e) * 0.42 * k * (1.0 - d * 0.5), 1.0);
    }
    return d;
  }`;
const RAYS = /* glsl */`
  uniform sampler2D tDepth; uniform mat3 uRot; uniform vec2 uTan, uNF; uniform vec3 uCam;
  vec3 viewRay(vec2 uv) { return vec3((uv * 2.0 - 1.0) * uTan, -1.0); }
  // Расстояние до поверхности по буферу глубины (небо — 1e9)
  float sceneDist(float d, float len) { return d >= 0.9999999 ? 1e9 : uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)) * len; }`;

const SIGMA = 0.030;   // ослабление света в облаке, 1/м при плотности 1

export class SkyFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.ready = false;
    this.quad = new FullScreenQuad();
    this.size = new THREE.Vector2();
    this.scale = 0.42;
    this.frame = 0;
    this.foes = [];   // противники: { c — центр, r — радиус }, не больше двух
    this.prev = { pos: new THREE.Vector3(), rot: new THREE.Matrix3(), hero: new THREE.Vector3(), ok: false };
    this.wind = new THREE.Vector3();
    this.cover = null;
    const V3 = () => ({ value: new THREE.Vector3() }), C = () => ({ value: new THREE.Color() });
    // Общие для проходов
    this.cu = { tShape: { value: null }, tDetail: { value: null }, tMap: { value: null }, uCover: { value: 0.4 }, uB: { value: 1500 }, uT: { value: 2900 }, uWind: { value: this.wind }, uFlat: { value: 0 } };
    this.ru = { tDepth: { value: null }, uRot: { value: new THREE.Matrix3() }, uTan: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() }, uCam: V3() };
    this.lu = { uSunDir: V3(), uSunCol: C(), uAmbTop: C(), uAmbBot: C(), uFog: C(), uHaze: { value: 2e-5 }, uFrameN: { value: 0 }, uShaft: { value: 0 }, uFlash: { value: 0 }, uFade: { value: 1 } };
    const G3 = { glslVersion: THREE.GLSL3, vertexShader: VERT, depthTest: false, depthWrite: false };

    // ---- тени облаков: вид сверху, 40 км вокруг камеры
    this.shadowRT = new THREE.WebGLRenderTarget(384, 384, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false });
    U.uCShadow.value = this.shadowRT.texture;
    this.shadowMat = new THREE.ShaderMaterial({ ...G3, uniforms: { ...this.cu, uCShadowR: U.uCShadowR, uCSun: U.uCSun },
      fragmentShader: `precision highp float; in vec2 vUv; out vec4 o; uniform vec4 uCShadowR, uCSun; ${DENSITY}
        void main() {
          vec2 q = (vUv - 0.5) / uCShadowR.z + uCShadowR.xy;
          float od = 0.0, hf, n = 9.0, k = length(vec3(uCSun.x, 1.0, uCSun.y));
          for (float i = 0.0; i < n; i++) { float y = mix(uB, uT, (i + 0.5) / n); od += densLo(vec3(q.x + uCSun.x * y, y, q.y + uCSun.y * y), 1.0, hf); }
          od *= (uT - uB) / n * k * ${(SIGMA * 0.55).toFixed(4)};
          o = vec4(vec3(0.12 + 0.88 * exp(-od)), 1.0);
        }` });

    // ---- сами облака
    this.cloudMat = new THREE.ShaderMaterial({ ...G3, defines: { STEPS: 46 }, uniforms: { ...this.cu, ...this.ru, ...this.lu, uCShadow: U.uCShadow, uCShadowR: U.uCShadowR, uCSun: U.uCSun },
      fragmentShader: `precision highp float; in vec2 vUv; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
        ${DENSITY} ${RAYS} ${CLOUD_SHADE_GLSL.replace('texture2D', 'texture')}
        uniform vec3 uSunDir, uSunCol, uAmbTop, uAmbBot, uFog; uniform float uHaze, uFrameN, uShaft, uFlash, uFade;
        float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5) * 0.25; }
        void main() {
          vec3 vr = viewRay(vUv); float len = length(vr); vec3 rd = uRot * vr / len;
          float sd = sceneDist(texture(tDepth, vUv).r, len);
          // Близкие предметы (герой, дома рядом) луч не обрывают: облако за ними нужно соседним пикселям
          float lim = sd < 350.0 ? 1e9 : sd;
          float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrameN, vec2(0.06711056, 0.00583715))));
          if (abs(rd.y) < 1e-4) rd.y = 1e-4;
          float ta = (uB - uCam.y) / rd.y, tb = (uT - uCam.y) / rd.y;
          float t0 = max(0.0, min(ta, tb)), t1 = min(max(ta, tb), lim);
          t1 = min(t1, t0 + 24000.0);
          vec3 L = vec3(0.0); float T = 1.0, dA = 0.0, wA = 0.0;
          if (t1 > t0 && t0 < 62000.0 && uFade > 0.001) {
            float c = dot(rd, uSunDir), ph = max(hg(c, 0.78) * 0.9, 0.0) + hg(c, 0.12) * 1.5 + hg(c, -0.25) * 0.35;
            float base = clamp((t1 - t0) / float(STEPS) * 1.05, 38.0, 420.0);
            float t = t0 + jit * base;
            for (int i = 0; i < STEPS; i++) {
              if (t > t1 || T < 0.02) break;
              vec3 p = uCam + rd * t; float hf;
              float d = dens(p, t, hf);
              if (d > 0.003) {
                float od = 0.0, h2, s = 45.0, at = 0.0;
                for (int j = 0; j < 5; j++) { at += s; od += densLo(p + uSunDir * at, 0.0, h2) * s; s *= 1.75; }
                od *= ${SIGMA.toFixed(3)};
                // Свет солнца: прямой и многократно рассеянный (проходит глубже), в гуще — «пудра» по краям
                float sun = exp(-od) + 0.42 * exp(-od * 0.28) + 0.14 * exp(-od * 0.07);
                float powder = mix(1.0, 1.0 - exp(-d * 5.0 - od * 0.6), 0.55);
                vec3 S = uSunCol * sun * powder * ph + mix(uAmbBot, uAmbTop, clamp(hf * 0.9 + 0.1, 0.0, 1.0)) * (1.0 - 0.35 * d);
                S += uFlash * vec3(0.8, 0.85, 1.0) * (1.0 - hf);
                float a = 1.0 - exp(-d * ${SIGMA.toFixed(3)} * base);
                L += T * a * S; dA += T * a * t; wA += T * a;
                T *= 1.0 - a;
                t += base;
              } else t += base * 1.45;
            }
          }
          float dm = wA > 1e-3 ? dA / wA : 6000.0;
          if (T < 0.02) T = 0.0;
          // Вдали облака тонут в той же дымке, что и земля; у горизонта растворяются
          float hz = exp(-pow(dm * uHaze, 1.3)), fd = (1.0 - smoothstep(38000.0, 60000.0, dm)) * uFade;
          L = mix(uFog * (1.0 - T), L, hz) * fd; T = mix(1.0, T, fd);
          // Лучи солнца в воздухе под облаками: доля освещённого пути
          float vis = 0.0;
          if (uShaft > 0.002) {
            float far = min(sd, 15000.0);
            for (float i = 0.0; i < 14.0; i++) { float t = (i + jit) / 14.0 * far; vis += cloudShade(uCam + rd * t) * exp(-t * 0.00007); }
            vis = vis / 14.0 * (1.0 - exp(-far * 0.00016));
          }
          o0 = vec4(L, T); o1 = vec4(dm * 0.001, vis, min(sd, 60000.0) * 0.001, 1.0);
        }` });

    // ---- накопление кадров
    this.taaMat = new THREE.ShaderMaterial({ ...G3, uniforms: { ...this.ru, tCur: { value: null }, tAux: { value: null }, tH: { value: null }, tHA: { value: null }, uPrevRot: { value: new THREE.Matrix3() }, uDelta: V3(), uKeep: { value: 0.9 } },
      fragmentShader: `precision highp float; in vec2 vUv; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
        ${RAYS} uniform sampler2D tCur, tAux, tH, tHA; uniform mat3 uPrevRot; uniform vec3 uDelta; uniform float uKeep;
        void main() {
          ivec2 q = ivec2(gl_FragCoord.xy), sz = textureSize(tCur, 0) - 1;
          vec4 c = texelFetch(tCur, q, 0), a = texelFetch(tAux, q, 0), mn = c, mx = c, av = c; float v0 = a.y, v1 = a.y;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            if (i == 0 && j == 0) continue;
            ivec2 k = clamp(q + ivec2(i, j), ivec2(0), sz); vec4 s = texelFetch(tCur, k, 0); float v = texelFetch(tAux, k, 0).y;
            mn = min(mn, s); mx = max(mx, s); av += s; v0 = min(v0, v); v1 = max(v1, v);
          }
          vec3 vr = viewRay(vUv);
          vec3 w = uRot * normalize(vr) * a.x * 1000.0 + uDelta, pv = transpose(uPrevRot) * w;
          vec2 uvp = pv.xy / max(-pv.z, 1e-3) / uTan * 0.5 + 0.5;
          float k = uKeep * step(pv.z, 0.0) * step(max(abs(uvp.x - 0.5), abs(uvp.y - 0.5)), 0.5);
          vec4 h = clamp(texture(tH, uvp), mn - (mx - mn) * 0.25, mx + (mx - mn) * 0.25);
          vec4 ha = texture(tHA, uvp);
          o0 = mix(c, h, k); o1 = vec4(mix(a.x, ha.x, k * 0.8), mix(a.y, clamp(ha.y, v0, v1), k), a.z, 1.0);
        }` });

    // ---- наложение на кадр: рисуется в него же (умножить на прозрачность, добавить свет)
    this.mixMat = new THREE.ShaderMaterial({ ...G3, transparent: true, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { ...this.ru, tC: { value: null }, tA: { value: null }, uSunDir: this.lu.uSunDir, uShaftCol: C(), uShaft: this.lu.uShaft },
      fragmentShader: `precision highp float; in vec2 vUv; out vec4 o; ${RAYS} uniform sampler2D tC, tA; uniform vec3 uSunDir, uShaftCol; uniform float uShaft;
        void main() {
          vec3 vr = viewRay(vUv); float len = length(vr), sd = sceneDist(texture(tDepth, vUv).r, len);
          // Из четырёх соседних точек уменьшенной картинки берём те, где глубина как у нашего пикселя, — без ореолов
          vec2 sz = vec2(textureSize(tC, 0)), g = vUv * sz - 0.5, f = fract(g); ivec2 b = ivec2(floor(g)), m = ivec2(sz) - 1;
          vec4 c = vec4(0.0), a = vec4(0.0); float ws = 0.0, z = log2(min(sd, 60000.0) * 0.001 + 0.01);
          for (int k = 0; k < 4; k++) {
            ivec2 d = ivec2(k & 1, k >> 1), q = clamp(b + d, ivec2(0), m);
            vec4 aa = texelFetch(tA, q, 0);
            float w = (d.x == 1 ? f.x : 1.0 - f.x) * (d.y == 1 ? f.y : 1.0 - f.y) + 0.002;
            w /= 0.06 + abs(log2(aa.z + 0.01) - z);
            c += texelFetch(tC, q, 0) * w; a += aa * w; ws += w;
          }
          c /= ws; a /= ws;
          float cd = a.x * 1000.0, k = sd < 350.0 ? smoothstep(cd * 0.3, cd * 0.85, sd) : 1.0;
          vec3 rd = uRot * vr / len; float mu = max(dot(rd, uSunDir), 0.0);
          vec3 shaft = uShaftCol * uShaft * a.y * (0.10 + 0.5 * pow(mu, 5.0) + 1.1 * pow(mu, 28.0));
          o = vec4(c.rgb * k + shaft * mix(1.0, c.a, 0.6 * k), mix(1.0, c.a, k));
        }` });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mixMat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;

    // ---- размытие движения: по глубине находим, где точка была кадром раньше, и смазываем вдоль этого пути.
    // Герой движется вместе с камерой: он остаётся чётким и сам на фон не «размазывается». Так же и противник в бою (foes)
    this.blurMat = new THREE.ShaderMaterial({ ...G3, uniforms: { ...this.ru, tDiffuse: { value: null }, uPrevRot: this.taaMat.uniforms.uPrevRot, uDelta: this.taaMat.uniforms.uDelta, uHero: V3(), uHeroR: { value: 2.9 }, uFoe: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uShutter: { value: 0 }, uAspect: { value: 1.6 } },
      fragmentShader: `precision highp float; in vec2 vUv; out vec4 o; ${RAYS} uniform sampler2D tDiffuse; uniform mat3 uPrevRot; uniform vec3 uDelta, uHero; uniform vec4 uFoe[2]; uniform float uHeroR, uShutter, uAspect;
        float heroK(vec2 uv, out vec3 rel, out bool sky) {
          vec3 vr = viewRay(uv); float len = length(vr), sd = sceneDist(texture(tDepth, uv).r, len); sky = sd > 1e8;
          rel = uRot * vr / len * min(sd, 1e7);
          float k = uHeroR > 0.0 ? 1.0 - smoothstep(uHeroR * 0.85, uHeroR, length((rel - uHero) * vec3(1.0, 0.85, 1.0))) : 0.0;
          for (int i = 0; i < 2; i++) if (uFoe[i].w > 0.0) k = max(k, 1.0 - smoothstep(uFoe[i].w * 0.85, uFoe[i].w, length(rel - uFoe[i].xyz)));
          return k;
        }
        // Битый пиксель (NaN у обломков вблизи) смаз растянул бы белыми плашками: страховка кадра стоит после этого прохода
        vec3 clean(vec3 c) { return any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : clamp(c, 0.0, 30.0); }
        void main() {
          vec3 rel; bool sky; float hk = heroK(vUv, rel, sky);
          vec4 c0 = texture(tDiffuse, vUv);
          vec3 pv = transpose(uPrevRot) * (rel + (sky ? vec3(0.0) : uDelta));
          vec2 v = pv.z < -0.01 ? (vUv - (pv.xy / -pv.z / uTan * 0.5 + 0.5)) * uShutter * (1.0 - hk) : vec2(0.0);
          float l = length(v * vec2(uAspect, 1.0)), mx = 0.034;
          if (l > mx) { v *= mx / l; l = mx; }
          if (l < 0.0011) { o = c0; return; }
          float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          vec3 s = clean(c0.rgb); float w = 1.0;
          for (int i = 0; i < 12; i++) {
            vec2 q = vUv + v * ((float(i) + 0.5 + j) / 12.0 - 0.5);
            vec3 r2; bool s2; float k = 1.0 - heroK(q, r2, s2);
            s += clean(texture(tDiffuse, q).rgb) * k; w += k;
          }
          o = vec4(s / w, c0.a);
        }` });
  }

  // Сколько солнца проходит сквозь облака к точке мира: то же, что карта теней, но на процессоре (по тем же шумам)
  shadeAt(p) {
    const { uB, uT, uCover, uFlat } = this.cu, B = uB.value, Tt = uT.value, S = U.uCSun.value, w = this.wind;
    if (!this.ready || p.y > Tt) return 1;
    const map = this.cu.tMap.value.image, sh = this.cu.tShape.value.image, n = 9, k = Math.hypot(S.x, 1, S.y), flat = uFlat.value, edge = 1 - uCover.value;
    const rm = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a))), st = (a, b, x) => { const t = rm(x, a, b); return t * t * (3 - 2 * t); };
    let od = 0;
    for (let i = 0; i < n; i++) {
      const hf = (i + 0.5) / n, y = B + (Tt - B) * hf;
      if (y < p.y) continue;
      const x = p.x + S.x * (y - p.y), z = p.z + S.y * (y - p.y);
      const [r, g] = bil(map, (x + w.x) / 34000, (z + w.z) / 34000);
      const cov = rm(r, edge - 0.04, edge + 0.42 + (0.16 - 0.42) * flat);
      if (cov <= 0) continue;
      const m1 = 0.30 + 0.70 * g, a1 = Math.sqrt(cov), top = (m1 + (0.85 - m1) * flat) * (a1 + (1 - a1) * flat * 0.6);
      const prof = st(0, 0.09, hf) * (1 - st(top * 0.45, top, hf));
      const s = tri(sh, (x + w.x) / 5200, (y + w.y) * 1.25 / 5200, (z + w.z) / 5200) * 0.72 + tri(sh, (x + w.x * 1.3) / 1730, (y + w.y * 1.3) * 1.3 / 1730, (z + w.z * 1.3) / 1730) * 0.28;
      od += rm(s * (0.62 + 0.38 * prof), 1 - prof * (0.42 + 0.44 * cov), 1) * (1 - 0.25 * flat);
    }
    return 0.12 + 0.88 * Math.exp(-od * (Tt - B) / n * k * SIGMA * 0.55);
  }

  setAssets(a) {
    this.cu.tShape.value = a.shape; this.cu.tDetail.value = a.detail; this.cu.tMap.value = a.map;
    this.ready = true;
  }
  setSize(w, h) {
    this.size.set(w, h);
    this.resize();
  }
  setScale(k) { if (k !== this.scale) { this.scale = k; this.resize(); } }
  setSteps(n) { if (this.cloudMat.defines.STEPS !== n) { this.cloudMat.defines.STEPS = n; this.cloudMat.needsUpdate = true; } }
  resize() {
    const w = Math.max(8, Math.round(this.size.x * this.scale)), h = Math.max(8, Math.round(this.size.y * this.scale));
    if (this.raw) { if (this.raw.width === w && this.raw.height === h) return; for (const r of [this.raw, ...this.hist]) r.dispose(); }
    const mk = () => {
      const rt = new THREE.WebGLMultipleRenderTargets(w, h, 2, { depthBuffer: false });
      for (const t of rt.texture) { t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; }
      return rt;
    };
    this.raw = mk(); this.hist = [mk(), mk()];
    this.prev.ok = false;
  }

  // Состояние неба на этот кадр: погода, свет, ветер (env — world/environment.js)
  update(dt, env, camera, { cityK = 0, flash = 0 } = {}) {
    const W = env.W, T = env.T, night = env.night, gold = env.golden, rain = W.rain, storm = W.storm ? 1 : 0;
    const flat = W.deck ? (rain > 0 ? 1 : 0.55) : 0;
    const want = { cover: (rain > 0 ? 0.93 + 0.15 * storm : W.deck ? 0.66 : 0.36) + 0.06 * (env.tropicK || 0), flat, b: rain > 0 ? 1050 : W.deck ? 1300 : 1550, t: rain > 0 ? 2700 + 900 * storm : W.deck ? 2650 : 3050 };
    const k = this.cover === null ? 1 : Math.min(1, dt * 0.7);
    const c = this.cu;
    this.cover = c.uCover.value += (want.cover - c.uCover.value) * k;
    c.uFlat.value += (want.flat - c.uFlat.value) * k;
    c.uB.value += (want.b - c.uB.value) * k; c.uT.value += (want.t - c.uT.value) * k;
    this.wind.x = (this.wind.x + dt * (9 + 10 * rain)) % (34000 * 5200); this.wind.z += dt * (5 + 5 * rain); this.wind.y -= dt * 1.2;
    const l = this.lu, up = THREE.MathUtils.smoothstep(env.sunDir.y, -0.05, 0.1);
    l.uSunDir.value.copy(up > 0.02 ? env.sunDir : env.lightDir).normalize();
    if (l.uSunDir.value.y < 0.03) { l.uSunDir.value.y = 0.03; l.uSunDir.value.normalize(); }
    // Солнце — его цвет (на закате горячее), ночью — слабая луна
    l.uSunCol.value.copy(T.sun).multiplyScalar(up * (3.3 + 1.1 * gold) * (1 - 0.72 * rain)).add(_c.setRGB(0.10, 0.13, 0.21).multiplyScalar((1 - up) * (1 - 0.6 * rain)));
    const day = 1 - night;
    // Рассеянный свет: сверху — небо, снизу — дымка; ночью снизу подсвечивает город
    l.uAmbTop.value.setRGB(0.34, 0.46, 0.66).multiplyScalar(0.10 + 1.0 * day).lerp(_c.copy(T.fog).multiplyScalar(0.8), 0.25 + 0.4 * gold).multiplyScalar((1 - 0.42 * rain) * (1 - 0.35 * storm) * (0.16 + 0.84 * day));
    l.uAmbBot.value.copy(env.baseFog).multiplyScalar((0.72 - 0.34 * rain) * (0.35 + 0.65 * day)).add(_c.setRGB(0.20, 0.115, 0.055).multiplyScalar(night * cityK * (0.75 + 0.6 * rain)));
    l.uFog.value.copy(env.baseFog);
    l.uHaze.value = 2.1e-5 * (1 + 1.4 * rain);
    l.uFlash.value = flash;
    const alt = camera.position.y;
    l.uFade.value = 1 - THREE.MathUtils.smoothstep(alt, 17000, 24000);
    l.uShaft.value = up * day * (1 - rain) * (1 - THREE.MathUtils.smoothstep(alt, c.uB.value, c.uT.value + 800)) * (W.deck ? 1 : 0.62) * (0.5 + 0.8 * gold);
    this.mixMat.uniforms.uShaftCol.value.copy(T.sun).multiplyScalar(0.62);
    // Наклон лучей: у самого горизонта тени не уводим на десятки километров
    const d = l.uSunDir.value, sy = Math.max(d.y, 0.16);
    U.uCSun.value.set(d.x / sy, d.z / sy, c.uB.value, c.uT.value);
    this.frame++;
  }

  // Склейка или вспышка сменила погоду разом: облака не плывут к новому виду, а сразу такие
  cut() { this.cover = null; this.prev.ok = false; }

  // Карта теней облаков — раз в 3 кадра (облака плывут медленно)
  renderShadow(camera, force) {
    if (!force && this.frame % 3) return;
    const S = 40000, g = S / 384;
    U.uCShadowR.value.set(Math.round(camera.position.x / g) * g, Math.round(camera.position.z / g) * g, 1 / S, 0);
    this.blit(this.shadowMat, this.shadowRT);
  }
  blit(mat, rt) {
    const R = this.renderer, was = R.getRenderTarget(), ac = R.autoClear;
    R.autoClear = false;
    R.setRenderTarget(rt);
    this.quad.material = mat;
    this.quad.render(R);
    R.setRenderTarget(was);
    R.autoClear = ac;
  }
  // Камера кадра: лучи, глубина, где была кадром раньше
  setCamera(camera, depthTex, hero) {
    const r = this.ru, t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / (camera.zoom || 1);
    r.tDepth.value = depthTex;
    r.uRot.value.setFromMatrix4(_m.makeRotationFromQuaternion(camera.quaternion));
    r.uTan.value.set(t * camera.aspect, t); r.uNF.value.set(camera.near, camera.far); r.uCam.value.copy(camera.position);
    const P = this.prev, u = this.taaMat.uniforms;
    if (!P.ok) { P.pos.copy(camera.position); P.rot.copy(r.uRot.value); }
    u.uPrevRot.value.copy(P.rot);
    u.uDelta.value.subVectors(camera.position, P.pos);
    this.blurMat.uniforms.uHero.value.copy(hero).sub(camera.position);
    this.blurMat.uniforms.uFoe.value.forEach((v, i) => {
      const f = this.foes[i];
      if (f) v.set(f.c.x - camera.position.x, f.c.y - camera.position.y, f.c.z - camera.position.z, f.r); else v.w = 0;
    });
  }
  endCamera(camera) {
    this.prev.pos.copy(camera.position); this.prev.rot.copy(this.ru.uRot.value); this.prev.ok = true;
  }
  renderClouds() {
    if (!this.ready) return;
    this.lu.uFrameN.value = this.frame % 64;
    this.blit(this.cloudMat, this.raw);
    const u = this.taaMat.uniforms, [a, b] = this.hist;
    u.tCur.value = this.raw.texture[0]; u.tAux.value = this.raw.texture[1]; u.tH.value = a.texture[0]; u.tHA.value = a.texture[1];
    u.uKeep.value = this.prev.ok && this.histOK ? 0.9 : 0;
    this.blit(this.taaMat, b);
    this.histOK = true;
    this.hist = [b, a];
    this.mixMat.uniforms.tC.value = b.texture[0]; this.mixMat.uniforms.tA.value = b.texture[1];
  }
  renderBlur(src, dst, shutter, aspect, heroR) {
    const u = this.blurMat.uniforms;
    u.tDiffuse.value = src; u.uShutter.value = shutter; u.uAspect.value = aspect; u.uHeroR.value = heroR;
    this.blit(this.blurMat, dst);
  }
}
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _rg = [0, 0];
const wrap = (i, n) => ((i % n) + n) % n;
function bil({ data, width: W }, u, v) {
  const x = u * W - 0.5, y = v * W - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const k = (p, q) => (wrap(j + q, W) * W + wrap(i + p, W)) * 4, k0 = k(0, 0), k1 = k(1, 0), k2 = k(0, 1), k3 = k(1, 1);
  for (let c = 0; c < 2; c++) _rg[c] = ((data[k0 + c] * (1 - a) + data[k1 + c] * a) * (1 - b) + (data[k2 + c] * (1 - a) + data[k3 + c] * a) * b) / 255;
  return _rg;
}
function tri({ data, width: W }, u, v, w) {
  const x = u * W - 0.5, y = v * W - 0.5, z = w * W - 0.5, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), a = x - i, b = y - j, c = z - k;
  let s = 0;
  for (let n = 0; n < 8; n++) {
    const p = n & 1, q = (n >> 1) & 1, r = n >> 2;
    s += data[(wrap(k + r, W) * W + wrap(j + q, W)) * W + wrap(i + p, W)] * (p ? a : 1 - a) * (q ? b : 1 - b) * (r ? c : 1 - c);
  }
  return s / 255;
}
