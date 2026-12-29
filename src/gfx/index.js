import * as THREE from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { U } from './shared.js';
import { Assets } from './assets.js';
import { SkyFX } from './skyfx.js';
import { Reflections } from './reflect.js';
import { patchGround, patchBuildings, patchWater, patchShade } from './surfaces.js';
import { Weather, LightCones } from './weather.js';
import { GfxTerrain } from './terrain.js';
import { GpuParticles } from './puffs.js';
import { AERO } from '../fx/cinematic.js';
import { SPACE } from '../config.js';
import { coastX } from '../world/layout.js';

// Новая графика: объёмные облака и их тени, рассеяние в воздухе, размытие движения, материалы PBR,
// отражения на мокром асфальте и воде, комнаты за окнами, дождь и частицы на видеокарте, горы после эрозии.
// Работает во всех режимах над Землёй; на планетах, в космосе и на площадках сюжета картинка своя.
// Включается в настройках и клавишей L (во Вторжении L — перемотка).
// Выключено — все шейдеры рисуют ровно то же, что раньше.
const ss = THREE.MathUtils.smoothstep;
const KEY = 'tlsoh.gfx';

export class SimGraphics {
  constructor(o) {
    Object.assign(this, o);   // renderer, scene, camera, composer, env, city, props, traffic, player, bloom, mainPass, impactPass
    this.want = true;         // выбор игрока (L), помнится в браузере
    try { this.want = localStorage.getItem(KEY) !== '0'; } catch { /* по умолчанию включено */ }
    this.mode = false;        // герой загружен, можно готовить и включать
    this.quality = 0;
    this.on = false;          // работает прямо сейчас (режим, качество, высота, место)
    this.assets = new Assets(this.renderer);
    this.sky = new SkyFX(this.renderer);
    this.refl = new Reflections({ ...o, landmarks: [] });
    this.assets.onReady = (what) => { if (what === 'clouds') this.sky.setAssets(this.assets.clouds); if (what === 'terrain') this.land.setData(this.assets.terrain); this.refresh(); };
    patchGround(this.env.groundMat);
    patchBuildings(this.city.material);
    patchWater(this.env.water.material);
    this.land = new GfxTerrain(this);
    this.terrainFX.onChange = (...r) => { if (this.land.on) this.land.sync(...r, r[2] - r[0] > 400); };
    this.installClouds();
    this.installBlur();
    this.weather = new Weather(this.scene);
    this.cones = new LightCones(this.scene, this.props, this.traffic);
    this.puffs = [[this.dust, { max: 24000, drag: 1.1, order: 5 }, 1.6], [this.sparks, { max: 9000, additive: true, drag: 2.5, order: 6 }, 3]].map(([p, o, more]) => {
      const g = p.gpu = new GpuParticles(this.scene, o);
      g.on = false; g.more = more;
      g.u.tDepth = this.sky.ru.tDepth; g.u.uNF = this.sky.ru.uNF;   // глубина и плоскости камеры — те, что у облаков в этом же кадре
      return g;
    });
    this.installIBL();
    this.camPrev = this.camera.position.clone(); this.camVel = new THREE.Vector3();
  }
  // Свет окружения (IBL): снизу — отражённый землёй, ночью — зарево города; без него герой ночью был чёрным силуэтом
  installIBL() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false,
      uniforms: { uGround: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uGround, uGlow; varying vec3 vP;
        void main() { float y = normalize(vP).y; gl_FragColor = vec4(mix(uGround, uGlow * exp(-max(y, 0.0) * 3.5), smoothstep(-0.02, 0.02, y)), 1.0 - smoothstep(-0.03, 0.02, y)); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 24), mat);
    this.env.envHook = (sc) => {
      if (!this.active) return;
      const e = this.env, n = e.night, ck = this.cityK ?? 1, day = (1 - n) * (1 - 0.6 * e.W.rain);
      this.cityKUsed = ck;
      mat.uniforms.uGround.value.copy(e.baseFog).multiplyScalar(0.30 * (1 - n)).add(_c.copy(e.T.sun).multiplyScalar(0.10 * day * ss(e.sunDir.y, 0, 0.5))).add(_c.setRGB(0.42, 0.29, 0.17).multiplyScalar(n * ck));
      mat.uniforms.uGlow.value.setRGB(0.42, 0.29, 0.19).multiplyScalar(n * ck * (1 + 0.6 * e.W.rain));
      sc.add(ball);
    };
  }
  start() { this.assets.start(); }

  // ---------------------------------------------------------------- включение
  setMode(on) { this.mode = on; this.refresh(); }
  setQuality(q) { this.quality = q; this.sky.ru.tDepth.value = null; this.sky.setScale(q ? 0.3 : 0.42); this.sky.setSteps(q ? 32 : 46); this.refresh(); }
  // Выбор игрока: клавиша L или экран настроек
  setWant(on) {
    if (this.want === on) return;
    this.want = on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* только на эту игру */ }
    this.refresh();
  }
  toggle() {
    this.setWant(!this.want);
    return this.want ? (this.quality >= 2 ? 'НОВАЯ ГРАФИКА: НУЖНО КАЧЕСТВО ВЫШЕ (G)' : 'НОВАЯ ГРАФИКА: ВКЛ') : 'НОВАЯ ГРАФИКА: ВЫКЛ';
  }
  get ready() { return !!(this.sky.ready && this.assets.pbr && this.land.ready); }
  get active() { return this.mode && this.want && this.quality < 2; }
  // Смена состояния: что включается разом, а не каждый кадр
  refresh() {
    const a = this.active;
    if (a) this.start();
    const clouds = a && this.sky.ready, pbr = a && !!this.assets.pbr;
    U.uGfx.value.x = pbr ? 1 : 0;
    if (clouds && !this.depthOn) this.attachDepth();
    if (this.envOn !== a) { this.envOn = a; this.env.envDirty = true; }
    this.cloudsOn = clouds;
    if (this.assets.clouds) for (const g of this.puffs) g.u.tDetail.value = this.assets.clouds.detail;
    this.landWant = a && this.land.ready;
    this.land.setOn(this.landWant);
    this.onChange?.();   // экран настроек
  }
  // Глубина кадра текстурой: по ней работают облака и размытие. Заводится при первом включении
  attachDepth() {
    this.depthOn = true;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType);
      rt.dispose();
    }
  }

  // ---------------------------------------------------------------- облака
  // Рисуются внутри основного прохода: после непрозрачного мира, неба и воды, но до пыли, огня и дождя —
  // так дым на фоне неба не пропадает за облаком
  installClouds() {
    const M = this.sky.mesh;
    this.scene.add(M);
    M.visible = false;
    M.onBeforeRender = (R, scene, camera) => {
      const rt = R.getRenderTarget();
      if (!rt || !rt.depthTexture) return;
      this.resolveDepth(rt);
      this.sky.setCamera(camera, rt.depthTexture, this.heroCenter());
      this.sky.renderClouds();
      R.setRenderTarget(rt);
    };
  }
  heroCenter() { return _h.copy(this.player.pos).setY(this.player.pos.y + 1.0); }
  // Глубина из буфера с MSAA — в текстуру, не дожидаясь конца прохода
  resolveDepth(rt) {
    if (!rt.samples) return;
    const R = this.renderer, gl = R.getContext(), p = R.properties.get(rt);
    R.state.bindFramebuffer(gl.READ_FRAMEBUFFER, p.__webglMultisampledFramebuffer);
    R.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.__webglFramebuffer);
    gl.blitFramebuffer(0, 0, rt.width, rt.height, 0, 0, rt.width, rt.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    R.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    R.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.__webglMultisampledFramebuffer);
  }

  // ---------------------------------------------------------------- размытие движения
  installBlur() {
    const self = this;
    this.blurPass = new (class extends Pass {
      constructor() { super(); this.enabled = false; }
      render(R, write, read) {
        if (!read.depthTexture) { this.needsSwap = false; return; }
        this.needsSwap = true;
        self.sky.setCamera(self.camera, read.depthTexture, self.heroCenter());
        self.sky.renderBlur(read.texture, this.renderToScreen ? null : write, self.shutter, self.camera.aspect, self.firstPerson() ? 0 : 2.9);
        self.sky.endCamera(self.camera);
      }
      setSize(w, h) { self.sky.ru.tDepth.value = null; self.sky.setSize(w, h); self.refl.setSize(w, h); }
    })();
    this.composer.insertPass(this.blurPass, this.composer.passes.indexOf(this.mainPass) + 1);
  }

  // ---------------------------------------------------------------- кадр
  // Вызывается в step после camRig и env: где камера, какая погода, что видно
  // userWeather — погоду сменил игрок (U): облака плывут к новой плавно; film — сцены и задания глав: кадр ставит режиссёр,
  // размытие там прежнее; smog — дым боя 0..1; foes — противники, чёткие в движении, как герой
  update(dt, { paused, photo, planet, region, stage, userWeather, film, smog = 0, foes }) {
    this.dt = dt;
    const { env, camera, sky } = this, alt = camera.position.y;
    this.cut = this.cutCheck();
    if (env.W !== this.wasW) { if (this.wasW && !userWeather) { sky.cut(); this.cut = true; } this.wasW = env.W; }
    if (this.cut) sky.prev.ok = false;
    sky.foes = foes || [];
    const here = this.active && region === 'sol' && !planet && !stage && alt < SPACE.spaceAlt;
    this.on = here;
    const G = U.uGfx.value;
    G.x = here && this.assets.pbr ? 1 : 0;
    // Рассеяние в воздухе: выше 8–14 км плавно уступает прежней дымке
    AERO.x = here ? 1 - ss(alt, 8000, 14000) : 0;
    if (here) {
      const m = env.fogMul / 0.65;
      AERO.y = 1.25 + 0.35 * env.W.rain;                 // чистый воздух (Рэлей): чем дальше, тем голубее
      AERO.z = 1.15e-5 * Math.pow(m, 1.75) * (1 + 11 * smog);   // влага и пыль (Ми): туман, дождь, дым боя
      AERO.w = 1;
    }
    const clouds = here && this.cloudsOn && alt < 26000;
    // Зарево города: гаснет вдали от него, а над открытым морем — уже через пару километров (ночное море чёрное, не бурое)
    this.cityK = (1 - ss(Math.hypot(camera.position.x, camera.position.z), 9000, 16000)) * (1 - 0.9 * ss(camera.position.x - coastX(camera.position.z), 300, 2200));
    U.uSeaN.value = 0.85 * env.night * this.cityK;
    // Свечение нарастает плавно: с резким порогом в полдень по небу шла дуга, где яркость его переходила
    this.bloom.highPassUniforms.smoothWidth.value = here ? 0.7 : 0.01;
    if (here && Math.abs(this.cityK - (this.cityKUsed ?? this.cityK)) > 0.35 && env.night > 0.2) env.envDirty = true;
    this.camVel.subVectors(camera.position, this.camPrev).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 900);
    this.camPrev.copy(camera.position);
    const h = this.renderer.domElement.height;
    this.weather.update(paused || photo ? 0 : dt, { on: here, env, camera, camVel: photo ? _z : this.camVel, height: h, cityK: this.cityK });
    if (here) {
      env.rain.visible = false;
      env.hemi.intensity += 0.30 * env.night * this.cityK * (1 - ss(alt, 1500, 5000));   // ночной город сам себе подсветка
    }
    this.cones.update(here, env, camera, this.quality ? 260 : 420);
    // Без облаков глубину кадра частицам не даём: иначе они читали бы буфер, в который сами рисуют
    if (!clouds) this.sky.ru.tDepth.value = null;
    for (const g of this.puffs) {
      g.on = here && !!g.u.tDetail.value;
      const u = g.u;
      u.uSoft.value = clouds ? 1 : 0;
      u.uRes.value.set(this.composer.renderTarget1.width, this.composer.renderTarget1.height);
      u.uSun.value.copy(env.lightDir).transformDirection(camera.matrixWorldInverse); u.uSunK.value = (1 - 0.7 * env.night) * (1 - 0.7 * env.W.rain) * (this.heroShade ?? 1);
    }
    this.paint(clouds);
    if (clouds) {
      sky.update(paused ? 0 : dt, env, camera, { cityK: this.cityK, flash: env.lightning > 0 ? env.lightning * (0.5 + 0.5 * Math.sin(env.time * 60)) * 1.6 : 0 });
      sky.renderShadow(camera, !this.shadowOK);
      this.shadowOK = true;
      // Свет у героя — под своим облаком; патченые поверхности делят на него и берут тень своей точки
      const day = ss(env.sunDir.y, -0.02, 0.12);
      G.w = 0.92 * day * (1 - 0.75 * env.W.rain);
      const s = this.heroShade = THREE.MathUtils.damp(this.heroShade ?? 1, 1 + (sky.shadeAt(this.player.pos) - 1) * G.w, this.cut ? 1e3 : 3, dt);
      env.sun.intensity *= s;
      U.uCShadowR.value.w = 1 / s;
    } else { G.w = 0; this.shadowOK = false; this.heroShade = 1; U.uCShadowR.value.w = 1; }
    const W = U.uGWeather.value;
    this.time = ((this.time || 0) + (paused ? 0 : dt)) % 3600;
    W.set(env.W.rain, env.W.wet, this.time, env.night);
    // Выдержка: доля пути за кадр, приведённая к 1/110 с, — смаз одинаков при 40 и при 120 кадрах
    this.shutter = paused || photo ? 0 : THREE.MathUtils.clamp(1 / 110 / Math.max(dt, 1 / 240), 0, 1);
    if (here) _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.land.update(dt, camera, _f, this.renderer);
    this.blurPass.enabled = here && this.depthOn && alt < 40000 && !film;
    if (!this.blurPass.enabled) sky.prev.ok = false;
    this.impactPass.uniforms.uSpeedBlur.value = this.blurPass.enabled ? 0.35 : 1;
  }
  // Склейка: камера прыгнула, а не пролетела. Обычный полёт — ровный шаг или прыжок вместе с героем
  cutCheck() {
    const c = this.camera, L = (this.last ||= { p: c.position.clone(), h: this.player.pos.clone(), q: c.quaternion.clone(), d: new THREE.Vector3(), a: 0 });
    const d = _h.subVectors(c.position, L.p), len = d.length(), a = c.quaternion.angleTo(L.q);
    const jump = _z.subVectors(d, L.d).length() > 4 + 0.6 * L.d.length() && _z.subVectors(this.player.pos, L.h).sub(d).length() > 4 + 0.1 * len;
    const turn = a > 0.35 && a > 3 * L.a;
    L.d.copy(d); L.a = a; L.p.copy(c.position); L.h.copy(this.player.pos); L.q.copy(c.quaternion);
    _z.set(0, 0, 0);
    return jump || turn;
  }
  // Что рисуется и в каком порядке, пока облака включены
  paint(on) {
    const { env, sky } = this;
    sky.mesh.visible = on;
    if (on) { env.clouds.visible = env.deck.visible = false; }
    if (this.painted === on) return;
    this.painted = on;
    env.sky.renderOrder = on ? -3000 : 0;
    env.water.renderOrder = on ? -2000 : 0;
  }
  // Глубина резкости (сцены сюжета) рисует мир ещё раз одним простым материалом: свои сетки в этот проход не даём —
  // их форму задают шейдеры, без них они легли бы плоскостью посреди кадра
  hideOwn(on) {
    this.own ||= [this.sky.mesh, ...this.puffs.map((g) => g.points), this.weather.rain, this.weather.splash, this.weather.motes, this.cones.cars, ...this.cones.lamps.map((l) => l.m)].filter(Boolean);
    const all = this.land.meshes ? [...this.own, ...this.land.meshes] : this.own;
    if (on) { this.shown = all.filter((m) => m.visible); for (const m of this.shown) m.visible = false; }
    else { for (const m of this.shown) m.visible = true; }
  }
  // Перед отрисовкой кадра (композер ещё не начал)
  beforeRender(dt = this.dt || 0.016) {
    if (!this.on) { if (this.refl.k) { this.refl.k = 0; U.uGfx.value.z = 0; } return; }
    this.refl.render(this.camera, this.cut ? 1 : dt, this.env.W.wet, this.quality === 0);
  }
}
const _h = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Color(), _f = new THREE.Frustum(), _m = new THREE.Matrix4();
