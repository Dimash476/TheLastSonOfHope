import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';

import { createInputState, KeyboardMouseSource, HandSource, endFrame } from './input.js';
import { Environment, FAR_SHADOW_LAYER, FAR_VIEW_LAYER, FAR_LAND } from './world/environment.js';
import { TerrainFX } from './world/terrainfx.js';
import { Rocks } from './world/rocks.js';
import { City } from './world/city.js';
import { Debris } from './world/debris.js';
import { Particles } from './fx/particles.js';
import { Effects } from './fx/effects.js';
import { Player } from './player/player.js';
import { FlightFeel } from './player/flight.js';
import { SKINS } from './player/model.js';
import { ThirdPersonCamera } from './camera.js';
import { GameAudio } from './audio.js';
import { HUD } from './hud.js';
import { Fire } from './fx/fire.js';
import { Traffic } from './world/traffic.js';
import { People } from './world/people.js';
import { StreetLife } from './world/streetlife.js';
import { AirLife } from './world/air.js';
import { Beach } from './world/beach.js';
import { Island } from './world/island.js';
import { Axis } from './world/axis.js';
import { Asteroid } from './world/asteroid.js';
import { Pier } from './world/pier.js';
import { Nature } from './world/nature.js';
import { Animals } from './world/animals.js';
import { WaterLife } from './world/waterlife.js';
import { Critters } from './world/critters.js';
import { Countryside } from './world/countryside.js';
import { Props } from './world/props.js';
import { Space } from './world/space.js';
import { BlackHole, WHITE_HOLE } from './world/blackhole.js';
import { setRegion, regionAt } from './world/bodies.js';
import { SPACE, WORLD } from './config.js';
import { Wormhole } from './world/wormhole.js';
import { XARRON_GATE } from './world/portal.js';
import { PlanetMap } from './world/planetmap.js';
import { Trees } from './world/trees.js';
import { Soundscape } from './soundscape.js';
import { WildSound } from './wildsound.js';
import { BossBattle } from './boss/battle.js';
import { DIFFICULTY, Invasion } from './boss/invasion.js';
import { GronnFight } from './gronn/fight.js';
import { Inspect } from './inspect.js';
import { installSunFog, createGodRaysPass, createGradePass, updateCinematic } from './fx/cinematic.js';
import { cityShape, URBAN_K } from './world/layout.js';
import { Galaxy } from './world/galaxy.js';
import { XarronLife } from './xarron/index.js';
import { Radio } from './radio.js';
import { Menu } from './menu.js';
import { Settings } from './settings.js';
import { Scenes } from './world/scenes.js';
import { Campaign } from './story/campaign.js';
import { CHAPTERS } from './story/chapters.js';
import { SimGraphics } from './gfx/index.js';

// Туман со светом солнца — до создания и компиляции материалов
installSunFog();

// Матрица объекта пересчитывается, только если он сдвинулся, повернулся или изменил размер.
// В сцене ~20 тыс. объектов, почти все неподвижны, а three.js пересобирал их матрицы каждый кадр
{
  const P = THREE.Object3D.prototype;
  P.updateMatrix = function () {
    const p = this.position, q = this.quaternion, s = this.scale;
    let c = this._mc;
    if (c !== undefined && c[0] === p.x && c[1] === p.y && c[2] === p.z && c[3] === q._x && c[4] === q._y && c[5] === q._z && c[6] === q._w && c[7] === s.x && c[8] === s.y && c[9] === s.z) return;
    if (c === undefined) c = this._mc = new Float64Array(10);
    c[0] = p.x; c[1] = p.y; c[2] = p.z; c[3] = q._x; c[4] = q._y; c[5] = q._z; c[6] = q._w; c[7] = s.x; c[8] = s.y; c[9] = s.z;
    this.matrix.compose(p, q, s);
    this.matrixWorldNeedsUpdate = true;
  };
}

// ---------------------------------------------------------------- рендер
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.5;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.5, 60000);
scene.add(camera);

const space = new Space();
const composer = new EffectComposer(renderer);
// Сглаживание краёв (MSAA): буфер постобработки хранит несколько выборок на пиксель —
// края домов, столбов и плаща без лесенки, окна и мелкие детали не размываются
function setMSAA(n) {
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
    if (rt.samples === n) continue;
    rt.samples = n;
    rt.dispose();
  }
}
setMSAA(4);
const spacePass = new RenderPass(space.scene, space.camera);
composer.addPass(spacePass);
// Чёрная дыра: искривляет уже нарисованный космос (до основной сцены — герой и город поверх)
const blackHole = new BlackHole(scene);
composer.addPass(blackHole.pass);
// Белая дыра — у системы Ксаррона; в нашей системе её проход выключен (и наоборот)
const whiteHole = new BlackHole(scene, WHITE_HOLE);
composer.addPass(whiteHole.pass);
// Дальний вид: с высоты рельеф, дальняя земля за краем карты и вода — своей камерой с дальней
// плоскостью в сотни км (у основной она 60 км при ближней 0,5 м: так вблизи хватает точности глубины).
// Основная сцена рисуется поверх, ближний рельеф — ещё раз, уже точно
const farCam = new THREE.PerspectiveCamera(70, 1, 100, FAR_LAND * 1.2);
farCam.layers.set(FAR_VIEW_LAYER);
const farPass = new RenderPass(scene, farCam);
farPass.clear = false;
farPass.clearDepth = true;
farPass.enabled = false;
// Карты теней этот проход не пересчитывает — их обновит основной (иначе тени считались бы дважды)
const farRender = farPass.render.bind(farPass);
farPass.render = (...a) => {
  const sm = renderer.shadowMap, au = sm.autoUpdate, nu = sm.needsUpdate;
  sm.autoUpdate = sm.needsUpdate = false;
  farRender(...a);
  sm.autoUpdate = au; sm.needsUpdate = nu;
};
composer.addPass(farPass);
const mainPass = new RenderPass(scene, camera);
mainPass.clear = false;      // не стираем цвет космоса
mainPass.clearDepth = true;  // но глубину — стираем
composer.addPass(mainPass);
// Глубина резкости — только в крупных планах сцен сюжета (Campaign включает и ставит фокус)
const bokeh = new BokehPass(scene, camera, { focus: 5, aperture: 0.0025, maxblur: 0.009 });
bokeh.enabled = false;
composer.addPass(bokeh);
// Плавающее начало координат: у Луны и планет (сотни и тысячи км от центра) основную сцену
// рисуем со сдвигом к камере — иначе float32 в матрицах костей героя заметно дрожит.
// Ближе 65 км не сдвигаем: город и рельеф считают узоры по мировым координатам
// (а дальше 60 км их всё равно отсекает дальняя плоскость камеры)
const FAR_ORIGIN = 65000;
function renderFrame() {
  // Площадка сюжета (Тарвэн ночью, комнаты): своя сцена вместо мира, без космоса за ней
  const stage = campaign.stageScene;
  if (stage) {
    const was = [spacePass.enabled, blackHole.pass.enabled, whiteHole.pass.enabled, godRays.enabled, mainPass.clear];
    spacePass.enabled = blackHole.pass.enabled = whiteHole.pass.enabled = godRays.enabled = false;
    mainPass.scene = stage;
    mainPass.clear = true;
    camera.updateMatrixWorld();
    composer.render();
    mainPass.scene = scene;
    [spacePass.enabled, blackHole.pass.enabled, whiteHole.pass.enabled, godRays.enabled, mainPass.clear] = was;
    return;
  }
  const far = camera.position.lengthSq() > FAR_ORIGIN * FAR_ORIGIN;
  if (!far) {
    // Тысячи скрытых заготовок (ближние детали улиц, деревьев, домов) пересчитывать незачем —
    // их матрицы обновятся, когда они появятся
    updateVisibleWorld(scene, false);
    scene.matrixWorldAutoUpdate = false;
    gfx.beforeRender();
    composer.render();
    scene.matrixWorldAutoUpdate = true;
    return;
  }
  // Сдвиг сцены пересчитывал бы мировые матрицы всех ~20 тыс. объектов дважды за кадр.
  // Невидимые (город, рельеф и прочее земное — отсюда их не видно) не трогаем: их матрицы остаются верными
  scene.position.copy(camera.position).negate();
  updateVisibleWorld(scene, false);
  scene.matrixWorldAutoUpdate = false;
  composer.render();
  scene.matrixWorldAutoUpdate = true;
  scene.position.set(0, 0, 0);
  updateVisibleWorld(scene, false);
}
// Как Object3D.updateMatrixWorld, но без невидимых веток
function updateVisibleWorld(o, force) {
  if (o.isCamera || o.isSkinnedMesh) { o.updateMatrixWorld(force); return; }
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.parent === null) o.matrixWorld.copy(o.matrix);
    else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const ch = o.children;
  for (let i = 0; i < ch.length; i++) {
    if (ch[i].visible) updateVisibleWorld(ch[i], force);
    // Родитель сдвинулся, а скрытый потомок пропущен — пересчитать его, когда появится
    else if (force) ch[i].matrixWorldNeedsUpdate = true;
  }
}
// Страховка: битые пиксели (NaN/бесконечность) обнуляем до bloom,
// иначе он раздувает их в чёрные прямоугольники
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      bool bad = any(isnan(c)) || any(isinf(c));
      gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : max(c, vec4(0.0));
    }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.3, 0.4, 1.0);
composer.addPass(bloom);
// Лучи солнца (по яркому небу, до тонмаппинга)
const godRays = createGodRaysPass();
composer.addPass(godRays);
// Эффект удара и скорости: радиальное размытие, цветовой сдвиг, вспышка, виньетка
// Волны искажения от ударов (effects.airScene) — сдвиги картинки в своей текстуре в половину разрешения
const airRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
const impactPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, uImpact: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uSpeed: { value: 0 }, uFlash: { value: 0 }, uCharge: { value: 0 }, uSlow: { value: 0 },
    tAir: { value: null }, uAir: { value: 0 }, uFrame: { value: 0 },
    uSpeedBlur: { value: 1 },   // сила радиального смаза на скорости: в новой графике (gfx) движение размывает свой проход
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse, tAir; uniform float uImpact, uSpeed, uFlash, uCharge, uSlow, uAir, uFrame, uSpeedBlur; uniform vec2 uCenter; varying vec2 vUv;
    void main() {
      // Волна удара в самом мире: за кромкой сжатого воздуха картинка сдвигается
      vec2 air = uAir > 0.5 ? texture2D(tAir, vUv).xy : vec2(0.0);
      vec2 uv = vUv - air;
      vec4 base = texture2D(tDiffuse, uv);
      vec2 dir = uv - uCenter;
      float blur = uImpact * 0.06 + uSpeed * 0.035 * uSpeedBlur * length(vUv - 0.5);
      vec3 col = base.rgb;
      if (blur > 0.0008) {
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 10; i++) acc += texture2D(tDiffuse, uv - dir * blur * (float(i) / 9.0)).rgb;
        col = acc / 10.0;
        float ca = uImpact * 0.012;
        col.r = mix(col.r, texture2D(tDiffuse, uv + dir * ca).r, 0.7);
        col.b = mix(col.b, texture2D(tDiffuse, uv - dir * ca).b, 0.7);
      }
      // На кромке волны — лёгкая радуга и чуть светлее, как дрожащий воздух
      float airK = length(air);
      if (airK > 1e-4) {
        col.r = mix(col.r, texture2D(tDiffuse, uv - air * 0.5).r, 0.6);
        col.b = mix(col.b, texture2D(tDiffuse, uv + air * 0.5).b, 0.6);
        col *= 1.0 + airK * 5.0;
      }
      float r = length((vUv - 0.5) * vec2(1.6, 1.0));
      col *= 1.0 - (uSpeed * 0.45 + uImpact * 0.25 + uCharge * 0.4 + uSlow * 0.5) * smoothstep(0.35, 1.0, r);
      // Время вязнет: цвет уходит и холодеет, остаётся только сам удар
      col = mix(col, dot(col, vec3(0.3, 0.59, 0.11)) * vec3(0.93, 0.98, 1.08), uSlow * 0.38);
      col += uFlash * vec3(1.0, 0.96, 0.9);
      // Кадр удара: два кадра — жёсткий чёрно-белый негатив, третий — цветной негатив.
      // Середина — средняя яркость кадра (по сетке 5×4): и днём, и в дыму пополам светлого и тёмного
      if (uFrame > 0.5) {
        vec3 c = col * 0.5 / (1.0 + col * 0.5);
        float m = 0.0;
        for (int i = 0; i < 5; i++) for (int j = 0; j < 4; j++) {
          vec3 s = texture2D(tDiffuse, vec2((float(i) + 0.5) / 5.0, (float(j) + 0.5) / 4.0)).rgb;
          m += dot(s * 0.5 / (1.0 + s * 0.5), vec3(0.2126, 0.7152, 0.0722));
        }
        m = max(m / 20.0, 0.03);
        if (uFrame > 1.5) col = vec3(1.0 - smoothstep(m * 0.85, m * 1.1, dot(c, vec3(0.2126, 0.7152, 0.0722)))) * 9.0;
        else {
          vec3 n = clamp(m + 1.25 * (m - c), 0.0, 0.97);
          col = mix(col, 2.0 * n / (1.0 - n), 0.85);
        }
      }
      gl_FragColor = vec4(col, base.a);
    }`,
});
// Рисует волны искажения в airRT перед impactPass. Пока волн нет — ничего (кроме первого кадра: собрать шейдер)
// ShaderPass копирует uniforms, а текстуру цели рендера скопировать нельзя (стала бы null) — даём её после
impactPass.uniforms.tAir.value = airRT.texture;
const _clearColor = new THREE.Color();
class AirPass extends Pass {
  constructor() { super(); this.needsSwap = false; this.warm = true; }
  setSize(w, h) { airRT.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }
  render(renderer) {
    const on = effects.airOn;
    impactPass.uniforms.uAir.value = on ? 1 : 0;
    if (!on && !this.warm) return;
    this.warm = false;
    const air = effects.airScene, was = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.getClearColor(_clearColor);
    air.position.copy(scene.position);   // плавающее начало: волны сдвигаются вместе с миром
    renderer.setRenderTarget(airRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(air, camera);
    renderer.setRenderTarget(was);
    renderer.setClearColor(_clearColor, alpha);
  }
}
composer.addPass(new AirPass());
composer.addPass(impactPass);
composer.addPass(new OutputPass());
// Цветокоррекция по времени суток и зерно — в самом конце
const grade = createGradePass();
composer.addPass(grade);

// ---------------------------------------------------------------- мир
const hud = new HUD();
const audio = new GameAudio();
const soundscape = new Soundscape(audio);
const wild = new WildSound(audio, soundscape);
const debris = new Debris(scene);
const dust = new Particles(scene, { max: 6000, color: 0x9a8f80, drag: 1.1 });
const glass = new Debris(scene, { max: 2500, glass: true });
const sparks = new Particles(scene, { max: 1500, additive: true, color: 0xffd28a, drag: 2.5 });
const effects = new Effects(scene, camera);
effects.warmup();
effects.sparkSink = sparks;

const fx = { debris, glass, dust, sparks, effects, audio };
const city = new City(scene, fx);
debris.city = city;
glass.city = city;
const env = new Environment(scene, renderer);
env.onThunder = () => setTimeout(() => audio.thunder(), 300 + Math.random() * 1200);

const fire = new Fire(scene, dust);
const world = { ...fx, city, fire, camera, space, toast: (t, d) => hud.toast(t, d) };
const planetMap = world.planetMap = new PlanetMap(scene, space, world);
// Общее событие «удар/взрыв в точке»: разлетаются машины, люди, ломаются фонари
// Дома города отбрасывают дальние тени (env.farSun)
for (const m of city.meshes) m.layers.enable(FAR_SHADOW_LAYER);
world.impact = (point, radius, force, source) => {
  env.farShadowHit();
  traffic.impulse(point, radius, force, source);
  people.impulse(point, radius, force);
  props.impulse(point, radius, force);
  trees.impulse(point, radius, force);
  street.impulse(point, radius, force);
  air.impulse(point, radius, force);
  beach?.impulse(point, radius, force);
  nature.impulse(point, radius, force);
  animals.impulse(point, radius, force);
  rocks.explode(point, radius, force);
  world.xarron?.impulse(point, radius, force);
};
const traffic = world.traffic = new Traffic(scene, world);
const people = world.people = new People(scene, world);
const props = world.props = new Props(scene, world, city.gasSpots);
const trees = world.trees = new Trees(scene, world);
const street = world.street = new StreetLife(scene, world);
const air = world.air = new AirLife(scene, world);
const beach = world.beach = new Beach(scene, world);
const island = world.island = new Island(scene, world);
const axis = world.axis = new Axis(scene, world);
const asteroid = world.asteroid = new Asteroid(scene, world);
const pier = world.pier = new Pier(scene, world);
const nature = world.nature = new Nature(scene, world);
const animals = world.animals = new Animals(scene, world);
const waterlife = world.waterlife = new WaterLife(scene, world);
const critters = world.critters = new Critters(scene, world);
const countryside = world.countryside = new Countryside(scene, world);
// Горы ломаются как здания: таран и удар разваливают склон на глыбы, края осыпаются
const rocks = world.rocks = new Rocks(scene, world);
const terrainFX = world.terrainFX = new TerrainFX(world, env);
blackHole.world = whiteHole.world = world;
world.soundscape = soundscape;
city.onImpact = (p, r, f) => world.impact(p, r, f);
debris.onImpact = (p, r, f) => world.impact(p, r, f);
debris.onLand = (p, r, v) => audio.debrisLand(r, v, p);
const player = new Player(scene, world);
const camRig = new ThirdPersonCamera(camera);
// Ощущение полёта: камера, воздух, тело и ветер отвечают на разгон, вираж и близкие стены. Выбор — в настройках, «Полёт»
const feel = player.feel = camRig.flight = new FlightFeel(scene, world, player, camera, env);
const battle = new BossBattle(scene, world, player, hud, camera);
const invasion = new Invasion(scene, world, player, hud, camera, camRig);
invasion.onWarm = () => renderer.compile(scene, camera);
// Гронн: один ксарронец до Вторжения (src/gronn); способности героя — те же, что во Вторжении
const gronn = new GronnFight(scene, world, player, hud, camera, camRig, env);
gronn.onWarm = () => renderer.compile(scene, camera);
// Бой с тяжестью удара (Вторжение или Гронн): у обоих свой fx и замедление времени
const heavyFight = () => (invasion.active ? invasion : gronn.active ? gronn : null);
planetMap.blocked = () => battle.active || invasion.active || gronn.active;
// Нора к Ксаррону: открывается победой над Ксаргом; пока идёт бой, чёрная дыра ведёт себя по-старому
const wormhole = world.wormhole = new Wormhole(world, blackHole, whiteHole);
wormhole.blocked = planetMap.blocked;
wormhole.build(scene, space, env);
// Галактики: небо (полоса Млечного Пути, туманности, соседние галактики) и полёт между ними на W + Shift + Tab
const galaxy = world.galaxy = new Galaxy(renderer, space.scene, world);
// Столица Ксаррона Тарвэн — на карте его поверхности: город, жители, персонажи и разговоры
const xarron = world.xarron = new XarronLife(scene, world, { player, camRig, wormhole });
planetMap.decor.xarron = xarron;
// Радио: станции и новости о делах героя (только в Симуляторе)
world.hud = hud;
const radio = world.radio = new Radio(audio, world);
world.news = (kind, d) => radio.event(kind, d);
// Сцены на улицах: погоня, авария с огнём, котёнок на дереве, уличный музыкант
const scenes = world.scenes = new Scenes(scene, world);
// Режим «Сюжет»: главы, сцены, музыка (src/story)
const campaign = new Campaign(scene, world, { player, camRig, camera, hud, env, bokeh, renderer, composer });
// Жизнь города «как в ГТА» (сцены на улицах, радио): в Симуляторе и в свободном времени Сюжета после главы 2
const townLife = () => simLike() || (mode === 'story' && campaign.free && campaign.save.done.includes(2));

// Новая графика (в настройках можно сравнить с прежней): облака, рассеяние, материалы, отражения, горы после эрозии
// Тема боя сама подключается к audio.muffle. Чтобы её слушался ползунок «Музыка», подставляем ей канал музыки
invasion.theme.audio = new Proxy(audio, { get: (a, k) => (k === 'muffle' ? a.musicOut : a[k]) });
const gfx = world.gfx = new SimGraphics({ renderer, scene, camera, composer, bloom, mainPass, impactPass, env, city, props, traffic, player, trees, nature, dust, sparks, terrainFX, effects });
gfx.firstPerson = () => camRig.first && !photo.on && !inspect.active;
{ const draw = bokeh.render; bokeh.render = function (...a) { gfx.hideOwn(true); draw.apply(this, a); gfx.hideOwn(false); }; }
// Новая графика — во всех режимах; облака и горы считаются в фоне уже в меню, к началу игры всё готово
player.model.ready.then(() => gfx.setMode(true));
// Противники: отражаются в мокром асфальте и воде, а когда летят рядом с героем — не смазываются
gfx.refl.foes = () => (mode === 'boss' ? [battle.titan.root] : mode === 'gronn' && gronn.gronn ? [gronn.gronn.root] : mode === 'invasion' && invasion.xarg ? [invasion.xarg.root] : []);
const _foe = { c: null, r: 0 }, _foes = [_foe];
function foesNow() {
  const k = mode === 'gronn' ? gronn.gronn : mode === 'invasion' ? invasion.xarg : null;
  if (!k?.root?.visible) return null;
  _foe.c = k.c; _foe.r = mode === 'gronn' ? 3.8 : 2.9;
  return _foes;
}

// ---------------------------------------------------------------- ввод и пауза
const input = createInputState();
const kbm = new KeyboardMouseSource(renderer.domElement, input);
// Управление с камеры (в настройках): включить — запускает GameTracking/Moves.py через server.py, выключить — останавливает
const hands = new HandSource(input);
const ctrlBadge = document.getElementById('ctrl-badge');
let ctrlText = '';
function setControl(cam, quiet) {
  hands.setEnabled(cam);
  ctrlBadge.classList.toggle('show', cam);
  ctrlText = '';
  if (!quiet) hud.toast(cam ? 'УПРАВЛЕНИЕ: КАМЕРА' : 'УПРАВЛЕНИЕ: ПК');
}
function updateCtrlBadge() {
  if (!hands.enabled) return;
  const t = hands.status();
  if (t !== ctrlText) { ctrlText = t; ctrlBadge.textContent = t; ctrlBadge.classList.toggle('live', hands.live); }
}


const overlay = document.getElementById('overlay');
const playBtn = document.getElementById('play-btn');
const $ = (id) => document.getElementById(id);
// Меню — только когда готово тело героя: иначе в игре остался бы процедурный «манекен»
$('modes').style.visibility = 'hidden';
player.model.ready.then(() => {
  $('loading').classList.add('hidden');
  $('modes').style.visibility = '';
});

// Сложность Вторжения: в главном меню и на паузе во Вторжении; помнится в браузере
const DIFF_KEY = 'tlsoh.difficulty';
let diffKey = 'normal';
try { const s = localStorage.getItem(DIFF_KEY); if (DIFFICULTY[s]) diffKey = s; } catch { /* без памяти — обычная */ }
invasion.diff = DIFFICULTY[diffKey];
function fillDiff() {
  for (const b of document.querySelectorAll('[data-diff]')) b.classList.toggle('on', b.dataset.diff === diffKey);
}
for (const b of document.querySelectorAll('[data-diff]')) {
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    diffKey = b.dataset.diff;
    invasion.diff = DIFFICULTY[diffKey];
    try { localStorage.setItem(DIFF_KEY, diffKey); } catch { /* только на эту игру */ }
    fillDiff();
  });
}
// Главное меню: выбор режима. Симулятор, битва с боссом, Вторжение и Сюжет.
let paused = true;
let photoNext = false;      // «Фоторежим» в настройках: включится, как только игра снова пойдёт
let mode = null;            // 'sim' | 'boss' | 'invasion' | 'gronn' | 'story' | 'debug'
// «Отладка» — точная копия Симулятора: здесь сперва пробуем новое. Пробу включать по mode === 'debug', общее — по simLike()
const simLike = () => mode === 'sim' || mode === 'debug';
// Экран: main — выбор режима, story — меню сюжета, pause — пауза, end — итог битвы, settings — настройки, moves — приёмы
const menu = new Menu();
const MODE_NAMES = { sim: 'Симулятор', debug: 'Отладка', boss: 'Битва', invasion: 'Вторжение', gronn: 'Гронн', story: 'Сюжет' };
const showMenu = (which) => {
  photoNext = false;
  if (which === 'pause') {
    fillWardrobe();
    $('pause-mode').textContent = MODE_NAMES[mode];
    $('pause-diff').classList.toggle('hidden', mode !== 'invasion');
    $('skip-btn').parentElement.classList.toggle('hidden', !canSkip());
  }
  if (which === 'story') fillStoryMenu();
  fillDiff();
  $('story-confirm').classList.add('hidden');
  menu.show(which, mode);
  if (which === 'settings') settings.fill();
};
// Перемотка Вторжения: с паузы — сразу бой с генералом, пока он ещё не начался
const canSkip = () => mode === 'invasion' && !invasion.ended && !!invasion.pool && !!invasion.xarg?.alive && invasion.stage !== 'duel' && invasion.stage !== 'badend' && !invasion.finale.on;
showMenu('main');
// Облик героя (костюм, форма спасателя, тёмная форма Ксаррона) — на паузе, во всех режимах; помнится в браузере.
// Пока идёт глава сюжета, облик держит она (у сцены свой костюм), выбранный наденется после главы
const SKIN_KEY = 'tlsoh.skin';
try { const s = localStorage.getItem(SKIN_KEY); if (SKINS[s]) player.wardrobe = s; } catch { /* без памяти — костюм */ }
player.setSkin(player.wardrobe);
const skinHeld = () => mode === 'story' && !!campaign.chapter?.run && !campaign.free;
function fillWardrobe() {
  for (const b of $('wardrobe').querySelectorAll('[data-skin]')) b.classList.toggle('on', b.dataset.skin === player.wardrobe);
  $('wardrobe-note').textContent = skinHeld() && player.model.skin !== player.wardrobe ? '— наденется после главы' : '';
}
for (const b of $('wardrobe').querySelectorAll('[data-skin]')) {
  b.addEventListener('click', () => {
    player.wardrobe = b.dataset.skin;
    try { localStorage.setItem(SKIN_KEY, player.wardrobe); } catch { /* только на эту игру */ }
    if (!skinHeld()) player.setSkin(player.wardrobe);
    fillWardrobe();
  });
}
function startPlaying() {
  audio.init();
  kbm.requestLock();
}
// Битва всегда начинается в целом городе; из битвы в симулятор — тоже с чистого листа
function enterMode(m, storyAt = {}) {
  if (battle.active) battle.stop();
  if (invasion.active) invasion.stop();
  if (gronn.active) gronn.stop();
  if (campaign.active) campaign.stop();
  // Саундтрек боя из music/ — только во Вторжении; в Сюжете — своя музыка сюжета (src/story/score.js)
  audio.allowMusic(m === 'invasion');
  if (m === 'boss') { resetWorld(true); battle.start(); }
  else if (m === 'invasion') { resetWorld(true); invasion.start(); }
  else if (m === 'gronn') { resetWorld(true); gronn.start(); }
  else if (m === 'story') { resetWorld(true); campaign.start(storyAt); }
  else if (mode === 'boss' || mode === 'invasion' || mode === 'gronn' || mode === 'story') resetWorld(true);
  mode = m;
  // С Гронном, как в Битве, — одна Солнечная система: чёрной дыры до Вторжения нет
  setCosmos(m !== 'boss' && m !== 'gronn');
  kbm.spinF = m === 'invasion' || m === 'gronn';
  battleMusic(settings.v.battle);
  feel.stop();
  inspect.off();
}
// Полёт (настройки): один выбор на все режимы
function setFlight(kind) { feel.want = kind === 'new'; }
// Музыка боя (настройки). Свой трек из music/ — только во Вторжении, с Гронном вместо него его тема
function battleMusic(kind) {
  const T = invasion.active ? invasion.theme : gronn.active ? gronn.theme : null;
  const theme = kind === 'theme' || (gronn.active && kind === 'own');
  if (T) T.muted = !theme;
  audio.musicOn = kind === 'own';
  audio.holdMusic(theme || kind === 'off');
  T?.applyVolume();
}
// Чёрная дыра, галактики, система Ксаррона, W + Shift + R и Tab — во Вторжении и в Симуляторе; в Битве — одна Солнечная система.
// В Симуляторе дыра ведёт к Ксаррону, только когда герой сам туда долетел (wormhole.flown), до того — выбрасывает над Землёй
let cosmos = true;
function setCosmos(on) {
  const was = cosmos;
  cosmos = on;
  blackHole.off = whiteHole.off = !on;
  // Во Вторжении дыра появляется, только когда флот Ксаррона уходит через неё (invasion.openHole)
  if (on && invasion.active && invasion.hideHole) blackHole.off = true;
  // В Сюжете дыры нет до Вторжения: его глава поставит флаг hole (campaign.flag('hole', true)) и покажет её сама
  if (on && mode === 'story' && !campaign.flag('hole')) blackHole.off = true;
  galaxy.off = !on;
  kbm.tabOK = on;
  // Герой был у Ксаррона, в межгалактике или падал в дыру — домой, к городу
  if ((was && !on && (regionAt(player.pos) !== 'sol' || whiteHole.fall)) || (blackHole.off && blackHole.fall)) resetWorld(true);
}
setCosmos(false);
// Прогрев шейдеров: песок, рельеф, прозрачный с 11 км (растворяется в шар Земли), и прочее, чего с земли не видно,
// собирали шейдер в миг первого показа — первый подъём к космосу подвисал на ~0,3 с. Теперь всё собирается
// при старте, в фоне (compileAsync обходит и скрытые объекты)
let warmed = false;
function warmWorld() {
  if (warmed) return;
  warmed = true;
  // Мир рисуется в буфер постобработки (без тонмаппинга и sRGB) — шейдеры собираются под него, а не под экран
  const rt = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.readBuffer);
  try {
    renderer.compileAsync(scene, camera).catch(() => {});
    const tm = env.terrainMat;
    tm.transparent = !tm.transparent; tm.needsUpdate = true;
    renderer.compileAsync(env.terrain, camera, scene).catch(() => {});
    tm.transparent = !tm.transparent; tm.needsUpdate = true;
  } catch { /* без прогрева шейдер соберётся при первом показе, как раньше */ }
  renderer.setRenderTarget(rt);
}
function startMode(m, storyAt) {
  enterMode(m, storyAt);
  warmWorld();
  wormhole.newGame();   // новая игра: коллапса нет, земные врата закрыты, пока не прилетишь через них с Ксаррона
  startPlaying();
}
$('mode-sim').addEventListener('click', () => startMode('sim'));
$('mode-boss').addEventListener('click', () => startMode('boss'));
$('mode-invasion').addEventListener('click', () => startMode('invasion'));
$('mode-gronn').addEventListener('click', () => startMode('gronn'));
$('mode-debug').addEventListener('click', () => startMode('debug'));
$('mode-story').addEventListener('click', () => showMenu('story'));
// Меню сюжета: «Продолжить» — с сохранения, «Новая игра» — с пролога (с подтверждением, если есть прогресс),
// главы — пролог, пройденные и текущая, остальные закрыты
function fillStoryMenu() {
  campaign.preload();
  const save = campaign.hasSave ? campaign.save : null;
  const at = save ? Math.min(save.chapter, CHAPTERS.length - 1) : 0;
  $('story-continue').disabled = !save;
  $('story-continue-sub').textContent = save ? (campaign.finished ? 'сюжет пройден' : `${CHAPTERS[at].act} · ${CHAPTERS[at].title}`) : 'сохранения нет';
  const list = $('story-chapters');
  list.textContent = '';
  let act = '';
  for (const c of CHAPTERS) {
    // Подпись акта — перед его первой главой
    if (c.act !== act && c.act.startsWith('АКТ')) list.insertAdjacentHTML('beforeend', `<div class="orb act"><span class="txt">${c.act}</span></div>`);
    act = c.act;
    const open = c.n === 0 || (!!save && (save.done.includes(c.n) || c.n === at));
    const num = c.n === 0 ? 'Пролог' : c.n === CHAPTERS.length - 1 ? 'Эпилог' : 'Глава ' + c.n;
    list.insertAdjacentHTML('beforeend', `<div class="orb"><button${open ? '' : ' disabled'}><span class="dot"></span><span class="txt"><small>${num}</small><b>${c.title}</b>${c.run ? '' : '<i>в работе</i>'}</span></button></div>`);
    const orb = list.lastElementChild;
    if (c.n === (campaign.finished ? 0 : at)) orb.classList.add('on');
    if (open) orb.firstElementChild.addEventListener('click', () => startMode('story', { n: c.n }));
  }
}
$('story-continue').addEventListener('click', () => startMode('story', {}));
$('story-new').addEventListener('click', () => {
  if (campaign.hasSave) $('story-confirm').classList.remove('hidden');
  else startMode('story', { fresh: true });
});
$('story-confirm-yes').addEventListener('click', () => startMode('story', { fresh: true }));
$('story-confirm-no').addEventListener('click', () => $('story-confirm').classList.add('hidden'));
$('story-back').addEventListener('click', () => showMenu('main'));
// Настройки и приёмы: из главного меню и с паузы, «Назад» и Esc — туда, откуда пришли
let openedFrom = 'main';
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => { openedFrom = menu.which; showMenu(b.dataset.open); });
const goBack = () => showMenu(menu.which === 'story' ? 'main' : openedFrom);
$('settings-back').addEventListener('click', goBack);
$('moves-back').addEventListener('click', goBack);
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && paused && ['settings', 'moves', 'story'].includes(menu.which)) goBack(); });
// Мир в настройках: починить город (издалека — заодно вернуться на Землю) и фоторежим — сразу обратно в игру
$('act-reset').addEventListener('click', () => { resetWorld(); startPlaying(); });
$('act-photo').addEventListener('click', () => { photoNext = true; startPlaying(); });
$('skip-btn').addEventListener('click', () => { invasion.skipToDuel(); startPlaying(); });
playBtn.addEventListener('click', startPlaying);
$('end-retry').addEventListener('click', () => startMode(mode));
$('end-menu').addEventListener('click', () => { enterMode('sim'); mode = null; showMenu('main'); });
battle.onEnd = invasion.onEnd = gronn.onEnd = (win, title, sub) => {
  // Победа во Вторжении и над Гронном: без экрана итога — сразу обратно в мир. Бой закончен, город как есть, дальше свободный полёт
  if (win && mode === 'gronn') {
    gronn.stop();
    mode = 'sim';
    kbm.spinF = false;
    hud.toast(title, 3);
    return;
  }
  if (win && mode === 'invasion') {
    invasion.stop();
    mode = 'sim';
    audio.allowMusic(false);
    kbm.spinF = false;
    hud.toast(title, 3);
    xarron.rumor();
    return;
  }
  $('end-title').textContent = title;
  $('end-sub').textContent = sub;
  $('battle-end').classList.toggle('lose', !win);
  document.exitPointerLock();
  showMenu('end');
};
$('menu-btn').addEventListener('click', () => {
  // Из сюжета в меню: глава останавливается, прогресс уже сохранён
  if (mode === 'story') { enterMode('sim'); mode = null; }
  showMenu('main');
  // В меню — без замедления
  if (slow.on) { slow.on = false; audio.setMuffle?.(0); slowBadge.classList.remove('show'); }
});
const modeEnded = () => (mode === 'invasion' ? invasion.ended : mode === 'gronn' ? gronn.ended : battle.ended);
renderer.domElement.addEventListener('click', () => { if (paused && mode && !modeEnded()) startPlaying(); });
document.addEventListener('pointerlockchange', () => {
  paused = !kbm.locked;
  overlay.classList.toggle('hidden', !paused);
  hud.show(!paused);
  // Фоторежим — из настроек, Esc из него — снова на паузу
  if (photo.on || photoNext) setPhoto(!paused);
  photoNext = false;
  if (paused && mode) showMenu(modeEnded() ? 'end' : 'pause');
});

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
});

// ---------------------------------------------------------------- адаптивное качество
// Разрешение всегда полное — герой и даль остаются чёткими. Когда видеокарта не успевает
// (FPS ниже ~54), по ступеням и временно упрощаем то, что глазу почти незаметно:
//   1 — тени обновляются через кадр;
//   2 — плюс дальние деревья и мелкие детали упрощаются ближе;
//   3 — плюс тени раз в 3 кадра.
// Как только появляется запас — ступень за ступенью обратно. Нагрузку меряем таймером
// видеокарты (если браузер его даёт), иначе — по времени кадра. На паузе и в фоторежиме — максимум.
const dyn = { level: 0, base: Math.min(window.devicePixelRatio, 1.25), acc: 0, frames: 0, gpu: 0, gpuN: 0, calm: 0, slow: 0, queries: [], active: null, frame: 0 };
const _gl = renderer.getContext();
const _timer = _gl.getExtension('EXT_disjoint_timer_query_webgl2');
const LEVELS = [
  { shadowEvery: 1, lod: 350, streetSmall: 480, facade: 600 },
  { shadowEvery: 2, lod: 350, streetSmall: 480, facade: 600 },
  { shadowEvery: 2, lod: 230, streetSmall: 380, facade: 450 },
  { shadowEvery: 3, lod: 200, streetSmall: 340, facade: 420 },
];
function applyScale() {
  renderer.setPixelRatio(dyn.base);
  composer.setPixelRatio?.(dyn.base);
  composer.setSize(window.innerWidth, window.innerHeight);
  // Лёгкая резкость: мелкие детали чуть чётче
  grade.uniforms.uTexel.value.set(1 / Math.max(1, Math.round(window.innerWidth * dyn.base)), 1 / Math.max(1, Math.round(window.innerHeight * dyn.base)));
  grade.uniforms.uSharp.value = 0.25;
}
function applyLevel() {
  const L = LEVELS[dyn.level];
  trees.lodNear = L.lod;
  street.smallView = L.streetSmall;
  city.smallAttachView = L.facade;
  hud.qualityLevel = dyn.level;
}
// Перед кадром: обновлять ли карту теней в этом кадре
function shadowTick() {
  const every = LEVELS[dyn.level].shadowEvery;
  dyn.frame++;
  renderer.shadowMap.autoUpdate = every === 1;
  if (every > 1) renderer.shadowMap.needsUpdate = dyn.frame % every === 0;
}
function gpuBegin() {
  if (!_timer || dyn.active) return;
  dyn.active = _gl.createQuery();
  _gl.beginQuery(_timer.TIME_ELAPSED_EXT, dyn.active);
}
function gpuEnd() {
  if (!dyn.active) return;
  _gl.endQuery(_timer.TIME_ELAPSED_EXT);
  dyn.queries.push(dyn.active);
  dyn.active = null;
}
function gpuPoll() {
  while (dyn.queries.length && _gl.getQueryParameter(dyn.queries[0], _gl.QUERY_RESULT_AVAILABLE)) {
    const q = dyn.queries.shift();
    if (!_gl.getParameter(_timer.GPU_DISJOINT_EXT)) { dyn.gpu += _gl.getQueryParameter(q, _gl.QUERY_RESULT) / 1e6; dyn.gpuN++; }
    _gl.deleteQuery(q);
  }
  if (dyn.queries.length > 8) { for (const q of dyn.queries) _gl.deleteQuery(q); dyn.queries.length = 0; }
}
function setLevel(l) {
  l = THREE.MathUtils.clamp(l, 0, LEVELS.length - 1);
  if (l === dyn.level) return;
  dyn.level = l;
  applyLevel();
}
function updateAdaptiveQuality(dt) {
  if (_timer) gpuPoll();
  if (paused || photo.on) {
    setLevel(0);
    dyn.acc = dyn.frames = 0;
    return;
  }
  dyn.acc += dt; dyn.frames++;
  if (dyn.acc < 0.5) return;
  const frameMs = dyn.acc / dyn.frames * 1000;
  const gpuMs = dyn.gpuN ? dyn.gpu / dyn.gpuN : 0;
  dyn.acc = dyn.frames = dyn.gpu = dyn.gpuN = 0;
  // Тормозим (две проверки подряд) и виновата видеокарта (если тормозит процессор,
  // упрощение графики не поможет)
  if (frameMs > 18.5 && (!gpuMs || gpuMs > 13)) {
    dyn.calm = 0;
    if (++dyn.slow >= 2) { dyn.slow = 0; setLevel(dyn.level + 1); }
  } else {
    dyn.slow = 0;
    // Запас есть — возвращаем качество (с осторожностью: ступень назад стоит ~1–3 мс)
    const room = gpuMs ? gpuMs < 11.5 : frameMs < 17.5;
    dyn.calm = room ? dyn.calm + 1 : 0;
    if (dyn.calm >= (gpuMs ? 3 : 8)) { dyn.calm = 0; setLevel(dyn.level - 1); }
  }
}
window.addEventListener('resize', () => applyScale());
applyScale();

// Качество графики: для слабых видеокарт
const QUALITY = [
  { pr: 1.25, shadows: true, shadowMap: 2048, bloom: true, msaa: 4 },
  { pr: 1.0, shadows: true, shadowMap: 1024, bloom: true, msaa: 2 },
  { pr: 0.75, shadows: false, shadowMap: 512, bloom: false, msaa: 0 },
];
function applyQuality(i) {
  const q = QUALITY[i];
  dyn.base = Math.min(window.devicePixelRatio, q.pr);
  setMSAA(q.msaa);
  applyScale();
  if (renderer.shadowMap.enabled !== q.shadows) {
    renderer.shadowMap.enabled = q.shadows;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  env.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
  env.sun.shadow.map?.dispose();
  env.sun.shadow.map = null;
  env.setFarShadowSize(q.shadowMap * 2);
  bloom.enabled = q.bloom;
  blackHole.setQuality(i);
  whiteHole.setQuality(i);
  space.setQuality(i);
  galaxy.setQuality(i);
  gfx.setQuality(i);
}
// Встроенная графика (Intel и т.п.) — среднее качество, пока игрок не выбрал своё
let autoQuality = 0;
{
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  if (/Intel|UHD|Iris|Mali|Adreno|SwiftShader/i.test(gpu)) autoQuality = 1;
}
const settings = new Settings({
  audio, camRig, gfx, env, radio, autoQuality, flight: { get now() { return feel.want ? 'new' : 'old'; }, set: setFlight }, onQuality: applyQuality, onBattleMusic: battleMusic, onStoryMusic: (on) => { if (campaign.score.muted === on) campaign.score.setMuted(!on); },
  hands: { get on() { return hands.enabled; }, set: setControl },
  can: () => ({ reset: (simLike() || mode === 'story') && campaign.resetOK, photo: !!mode }),
});
// ---------------------------------------------------------------- фоторежим (из настроек)
// Мир замирает, камера свободно облетает героя, фильтры, снимок сохраняется в PNG
const FILTERS = ['Без фильтра', 'Кино', 'Нуар', 'Тёплый закат', 'Винтаж', 'Холод'];
const photo = { on: false, yaw: 0, pitch: 0.15, dist: 5, lift: 0, filter: 0, letter: false };
const photoUI = document.getElementById('photo-ui');
const photoFilterEl = document.getElementById('photo-filter');
const photoFlash = document.getElementById('photo-flash');
const _pc = new THREE.Vector3();
// Осмотр героя на P: мир живёт, камера ходит вокруг героя (src/inspect.js)
const inspect = new Inspect(camera, camRig, player, city);
function setPhoto(on) {
  photo.on = on;
  if (on) {
    inspect.off();
    _pc.copy(player.pos).setY(player.pos.y + 1.1);
    const off = camera.position.clone().sub(_pc);
    photo.dist = THREE.MathUtils.clamp(off.length(), 1.2, 60);
    photo.yaw = Math.atan2(off.x, off.z);
    photo.pitch = Math.asin(THREE.MathUtils.clamp(off.y / Math.max(off.length(), 1e-3), -1, 1));
    photo.lift = 0;
    // Снимок — со стороны: герой целиком, с головой и плащом, даже если играли от первого лица
    camRig.showBody(player);
    photo.near = camRig.baseNear ?? camera.near;
  } else if (photo.near) {
    camera.near = photo.near;
    camera.updateProjectionMatrix();
  }
  photoUI.classList.toggle('hidden', !on);
  hud.show(!on && !paused);
  grade.uniforms.uFilter.value = on ? photo.filter : 0;
  grade.uniforms.uLetter.value = on && photo.letter ? 1 : 0;
  photoFilterEl.textContent = FILTERS[photo.filter];
}
function updatePhotoCamera(dt) {
  const look = 0.004 * settings.v.mouse;
  photo.yaw -= input.lookDX * look + input.moveX * dt * 1.2;
  photo.pitch = THREE.MathUtils.clamp(photo.pitch + input.lookDY * look, -1.2, 1.45);
  photo.dist = THREE.MathUtils.clamp(photo.dist * (1 - input.moveZ * dt * 1.6), 0.9, 120);
  photo.lift = THREE.MathUtils.clamp(photo.lift + input.moveY * dt * 2.5, -1.5, 40);
  _pc.copy(player.pos).setY(player.pos.y + 1.1 + photo.lift);
  const cp = Math.cos(photo.pitch);
  camera.position.set(_pc.x + Math.sin(photo.yaw) * cp * photo.dist, _pc.y + Math.sin(photo.pitch) * photo.dist, _pc.z + Math.cos(photo.yaw) * cp * photo.dist);
  camera.near = 0.08;
  camera.lookAt(_pc);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
function savePhoto() {
  renderFrame();
  renderer.domElement.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `last-son-of-hope-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }, 'image/png');
  photoFlash.classList.add('on');
  requestAnimationFrame(() => requestAnimationFrame(() => photoFlash.classList.remove('on')));
  audio.ctx && soundscape.shutter?.(camera.position.clone());
}
renderer.domElement.addEventListener('wheel', (e) => {
  if (!photo.on) { if (!paused) inspect.zoom(e.deltaY); return; }
  photo.dist = THREE.MathUtils.clamp(photo.dist * (e.deltaY > 0 ? 1.12 : 0.89), 0.9, 120);
}, { passive: true });

// ---------------------------------------------------------------- замедление времени (V)
// Мир живёт в 4 раза медленнее, герой — в обычном темпе; звук приглушён
const slow = { on: false, k: 1 };
const slowBadge = document.getElementById('slowmo-badge');

// Фоторежим: фильтры, рамка, снимок
window.addEventListener('keydown', (e) => {
  if (paused) return;
  if (!photo.on) {
    // Подсказка — только вне боёв и Сюжета: там клавиши живут на экране «Приёмы»
    if (e.code === 'KeyP' && !e.repeat && inspect.toggle() && simLike()) hud.toast('Осмотр: мышь — вокруг героя, колесо — ближе и дальше, ↑ ↓ — выше и ниже, P — назад', 4);
    return;
  }
  const n = e.code.startsWith('Digit') ? Number(e.code.slice(5)) : 0;
  if (n >= 1 && n <= FILTERS.length) { photo.filter = n - 1; grade.uniforms.uFilter.value = photo.filter; photoFilterEl.textContent = FILTERS[photo.filter]; }
  if (e.code === 'KeyL') { photo.letter = !photo.letter; grade.uniforms.uLetter.value = photo.letter ? 1 : 0; }
  if (e.code === 'Enter') savePhoto();
  if (e.code === 'KeyH') photoUI.classList.toggle('min');
  if (e.code === 'KeyP') setPhoto(false);
});

function resetWorld(quiet = false) {
  // Издалека (космос, Ксаррон, межгалактика) — заодно возврат на Землю
  const away = regionAt(player.pos) !== 'sol' || player.pos.y > SPACE.atmosphere || planetMap.active;
  city.reset();
  debris.clear();
  glass.clear();
  dust.clear();
  sparks.clear();
  player.breath.clear();
  player.laser.heat.clear();
  effects.clear();
  invasion.combo?.clearScars();
  fire.clear();
  traffic.clear();
  people.clear();
  animals.clear();
  props.reset();
  trees.reset();
  terrainFX.reset();
  asteroid.clear();
  blackHole.reset();
  whiteHole.reset();
  street.reset();
  air.reset();
  beach?.reset();
  nature.reset();
  xarron.reset();
  radio.reset();
  scenes.reset();
  planetMap.leave();
  planetMap.repair();
  player.spawn();
  // Регион — сразу: иначе в этом же кадре «беговая дорожка» межгалактики вернула бы героя обратно
  // и сдвинула всё небо (герой будто проваливался вниз)
  setRegion(regionAt(player.pos));
  galaxy.hasPrev = false;
  if (!quiet) hud.toast(away ? 'ВОЗВРАТ НА ЗЕМЛЮ' : 'ГОРОД ВОССТАНОВЛЕН');
}

// ---------------------------------------------------------------- цикл
const clock = new THREE.Clock();
const _camRight = new THREE.Vector3();
let hitstop = 0;

function frame() {
  requestAnimationFrame(frame);
  const dt = clock.getDelta();
  hud.frameDt = dt;   // настоящая длина кадра: скорость на экране сравнивает с ней, сколько герой пролетел за обрезанный шаг
  step(Math.min(dt, 0.05), !paused);
  shadowTick();
  gpuBegin();
  renderFrame();
  gpuEnd();
  updateAdaptiveQuality(Math.min(dt, 0.1));
}

// Один шаг симуляции (отдельно от рендера — удобно для тестов)
function step(dt, active) {
  // Кадр с нулевым шагом времени пропускаем: деление на dt дало бы NaN
  if (!(dt > 1e-5)) return;
  // В какой системе герой: наша или Ксаррона (физика, свет и космос берут тела оттуда)
  setRegion(regionAt(player.pos));
  if (active && photo.on) {
    // Фоторежим: мир стоит, крутится только камера
    kbm.update();
    updatePhotoCamera(dt);
  } else if (active) {
    kbm.update();
    inspect.take(input);
    hands.update(dt, player, camRig.sensitivity);
    updateCtrlBadge();
    if (input.slowmo) {
      slow.on = !slow.on;
      audio.setMuffle?.(slow.on ? 1 : 0);
      slowBadge.classList.toggle('show', slow.on);
    }

    // Хит-стоп: на долю секунды замедляем время при сильном ударе
    if (player.hitstop > 0) { hitstop = Math.max(hitstop, player.hitstop); player.hitstop = 0; }
    let gdt = dt;
    if (hitstop > 0) { hitstop -= dt; gdt = dt * 0.08; }
    // Замедление времени после полностью заряженного удара
    if (player.slowmo > 0) { player.slowmo -= dt; gdt *= 0.25; }
    // Вторжение само замедляет время: окно серии, уклонение, финальный удар
    if (invasion.active) gdt *= invasion.timeScale;
    if (gronn.active) gdt *= gronn.timeScale;
    // Сцены сюжета тоже замедляют мир (выстрел, кадры-«картины»); реплики и музыка живут в своём темпе
    if (mode === 'story') gdt *= campaign.timeScale;
    // Замедление: мир медленнее, герой в своём темпе
    slow.k += ((slow.on ? 0.25 : 1) - slow.k) * Math.min(1, dt * 6);
    const pdt = gdt;
    gdt *= slow.k;

    // Сюжет до главы 3: только обычный полёт и W+E (глава может закрыть и способности) — до хода героя
    if (mode === 'story') campaign.preUpdate(input);
    invasion.preUpdate(input, dt);
    gronn.preUpdate(input, dt);
    // Притяжение дыры — до хода героя: иначе модель встаёт на старое место, а камера уходит вперёд
    blackHole.tick(dt, player, camRig);
    whiteHole.tick(dt, player, camRig);
    wormhole.update(dt, player, camRig);
    galaxy.preTick(player);
    player.update(pdt, input, camRig);
    planetMap.tick(player);
    xarron.update(gdt, dt, input);
    galaxy.postTick(dt, player, input);
    if (mode === 'boss') battle.update(gdt, dt);
    if (mode === 'invasion') invasion.update(gdt, dt, input);
    if (mode === 'gronn') gronn.update(gdt, dt, input);
    if (mode === 'story') campaign.update(gdt, dt, input);
    // Астероид — только в Симуляторе и только у Земли
    asteroid.update({ dt: gdt, player, camera, active: simLike() && regionAt(player.pos) === 'sol' && !planetMap.active });
    city.update(gdt);
    debris.update(gdt);
    glass.update(gdt);
    traffic.update(gdt, player.pos);
    people.update(gdt, player);
    scenes.update(gdt, player, townLife() && regionAt(player.pos) === 'sol' && !planetMap.active);
    animals.update(gdt, player);
    waterlife.update(gdt, player, camera.position);
    critters.update(gdt, player, camera.position, env.night);
    countryside.update(gdt, camera.position);
    terrainFX.update(gdt);
    planetMap.fx(gdt);
    rocks.update(gdt, player);
    fire.update(gdt);
    dust.update(gdt);
    sparks.update(gdt);
    effects.update(gdt, player, heavyFight() ? dt : gdt);
    air.update(gdt, player, camera.position, env.night, env.W.rain);
    feel.height = renderer.domElement.height;
    feel.update(dt, input, camRig.direction, { planet: planetMap.active, region: regionAt(player.pos) });
    hud.update(dt, player);
  }

  if (!photo.on) camRig.update(dt, input, player, city, effects.shakeOffset);
  if (!photo.on) inspect.update(dt);
  // Гронн: один режиссёр кадра на весь бой — стыки без прыжков
  if (gronn.active && !photo.on) gronn.afterCamera(dt);
  env.update(dt, player.pos, camera, !paused && !photo.on);
  heavyFight()?.fx.applyEnv(env, scene, camera);
  planetMap.update(paused || photo.on ? 0 : dt, camera, env, player);
  space.update(dt, camera, env.sunDir, env.altitudeK, env.night, player);
  // Небо галактик: в системах — в космосе и ночью (как звёзды), в межгалактике — всегда; звёзды-точки — только внутри галактики
  galaxy.D.uK.value = space.uniforms.uStars.value;
  galaxy.update(dt, camera, space.camera);
  space.uniforms.uStars.value *= galaxy.starK;
  blackHole.update(paused ? 0 : dt, camera, space.camera, space.earthCenter, space.earthR);
  whiteHole.update(paused ? 0 : dt, camera, space.camera, space.earthCenter, space.earthR);
  // Днём дыра — призрак сквозь небо; в коллапсе — заметнее
  env.setSkyHole(blackHole.skyHole(camera.position), blackHole.here ? (1 - env.night) * (1 + 1.4 * blackHole.u) : 0);
  wormhole.drone(player, paused);
  hud.markers(camera, player, !paused && !photo.on && !planetMap.active && !blackHole.fall && !whiteHole.fall);
  // Космос рисуем, только когда небо хоть немного прозрачное
  // (и днём, если в кадре чёрная дыра — она проглядывает сквозь небо призраком)
  spacePass.enabled = env.sky.material.uniforms.uOpacity.value < 0.995 || blackHole.pass.enabled;
  blackHole.pass.enabled = blackHole.pass.enabled && spacePass.enabled;
  // Дальний вид (с высоты): камера та же, но ближняя плоскость далеко — точности хватает до горизонта.
  // Небо уходит в этот проход: иначе небо основного прохода закрасило бы дальнюю землю
  farPass.enabled = !!env.farView;
  if (farPass.enabled) {
    farCam.position.copy(camera.position);
    farCam.quaternion.copy(camera.quaternion);
    farCam.fov = camera.fov;
    farCam.aspect = camera.aspect;
    farCam.near = THREE.MathUtils.clamp(camera.position.y * 0.5, 100, 20000);
    farCam.updateProjectionMatrix();
    farCam.updateMatrixWorld();
  }
  env.sky.layers.set(farPass.enabled ? FAR_VIEW_LAYER : 0);
  whiteHole.pass.enabled = whiteHole.pass.enabled && spacePass.enabled;
  farPass.clear = !spacePass.enabled;
  mainPass.clear = !spacePass.enabled && !farPass.enabled;
  props.update(camera.position);
  city.updateView(camera.position, dt);
  trees.update(dt, camera.position);
  street.update(dt, camera.position);
  beach?.update(dt);
  island?.update(paused || photo.on ? 0 : dt * slow.k, camera.position, env, player);
  axis.update(paused || photo.on ? 0 : dt * slow.k, camera.position, env);
  pier?.update(paused || photo.on ? 0 : dt * slow.k, env.night, camera.position);
  nature.update(dt, camera.position);
  // На высоком и среднем качестве (со свечением) картинка чуть темнее
  renderer.toneMappingExposure = env.exposure * (1 - env.altitudeK * 0.25) * (bloom.enabled ? 0.88 : 1) * (1 - 0.32 * (env.glare || 0)) * (heavyFight() ? 1 - 0.18 * heavyFight().fx.smog : 1);
  city.material.userData.uNight.value = env.night;
  props.setNight(env.night);
  traffic.setNight(env.night);
  street.setNight(env.night);
  nature.setNight(env.night, env.lightDir);
  const h = renderer.domElement.height;
  dust.setScale(h, camera.fov);
  sparks.setScale(h, camera.fov);
  player.breath.setScale(h, camera.fov);
  fire.setScale(h, camera.fov);
  // Пост-эффекты удара/скорости и «толчки» камеры
  impactPass.uniforms.uImpact.value = effects.impact;
  impactPass.uniforms.uCenter.value.copy(effects.impactCenter);
  impactPass.uniforms.uFlash.value = effects.screenFlash;
  impactPass.uniforms.uFrame.value = effects.frame;
  impactPass.uniforms.uCharge.value = effects.chargeK;
  impactPass.uniforms.uSlow.value = heavyFight()?.fx.slowK ?? 0;
  impactPass.uniforms.uSpeed.value = THREE.MathUtils.smoothstep(player.vel.length(), 150, 3000) * (1 - env.altitudeK * 0.6) * (feel.live ? feel.rush : 1) * (1 - inspect.k);
  camRig.extraFov = effects.fovKick - effects.chargeK * 9 - (heavyFight()?.fx.zoom ?? 0);
  gfx.update(dt, { paused, photo: photo.on, planet: planetMap.active, region: regionAt(player.pos), stage: !!campaign.stageScene,
    film: mode === 'story' && !campaign.free, smog: heavyFight()?.fx.smog || 0, foes: foesNow() });
  updateCinematic({ env, camera, godRays, grade, dt, quality: settings.quality });
  // Гронн стоит против низкого солнца: лучи не должны съедать лица
  if (gronn.active) godRays.uniforms.uStrength.value *= gronn.raysK;
  // Лёгкая виньетка всегда (киношный кадр), сильнее — в фоторежиме и замедлении
  grade.uniforms.uVig.value = photo.on ? 0.35 : 0.16 + (1 - slow.k) * 0.5;
  heavyFight()?.fx.applyGrade(grade);
  // Свечение: мягче днём, сильнее на закате и ночью — огни города «дышат»
  bloom.strength = 0.26 + env.night * 0.26;
  // Цвет кадра сцены сюжета — поверх коррекции игры; площадка, фокус, пауза музыки
  if (mode === 'story') campaign.applyGrade(grade, bloom);
  campaign.render(paused ? 0 : dt, paused || mode !== 'story', settings.quality >= 2);
  audio.listener = camera.position;
  // Звуки Земли (город, птицы, сверчки, прибой) — только над земным миром: у Ксаррона, в межгалактике,
  // на картах планет, в космосе вдали от Земли и под ней высота бывает «низкой», и природа включалась там
  const cp = camera.position;
  const away = regionAt(player.pos) !== 'sol' || planetMap.active || !!campaign.stageScene || (campaign.active && campaign.indoor) || cp.y < -500 || Math.max(Math.abs(cp.x), Math.abs(cp.z)) > WORLD.terrainSize / 2 + 2000;
  // Фон мегаполиса: громче в центре и у земли, тише в пригороде и с высотой, нет в космосе
  {
    // По форме города (cityShape: 0 — центр, URBAN_K — край плотной застройки, 1 — край пригорода)
    const k = cityShape(cp.x, cp.z);
    const inCity = 1 - THREE.MathUtils.smoothstep(k, URBAN_K, URBAN_K + 0.15);
    const inSuburb = THREE.MathUtils.smoothstep(k, URBAN_K - 0.05, URBAN_K + 0.05) * (1 - THREE.MathUtils.smoothstep(k, 1, 1.15));
    const low = away ? 0 : 1 - THREE.MathUtils.smoothstep(cp.y, 150, 1800);
    audio.setAmbience(Math.max(inCity, inSuburb * 0.45) * low, inSuburb * low, env.night, env.W.rain);
  }
  audio.listenerRight = _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  radio.update(dt, townLife() && !paused && !photo.on, { player, city, air, planetMap, blackHole, xarron, env, region: regionAt(player.pos) });
  soundscape.update({ dt, player, camera, people, traffic, city, env, paused, away });
  wild.update({ dt: dt * slow.k, camera, env, world, paused: paused || photo.on, menu: paused, slow: slow.k, away, quiet: mode === 'story' && campaign.active && campaign.scene.on });
  if (paused) air.mute();
  invasion.setPaused(paused || invasion.ended);
  gronn.setPaused(paused || gronn.ended);
  audio.update(player.vel.length(), paused, player.pos.y < 1500 ? env.W.rain : 0, env.altitudeK);
  endFrame(input);
}

// Первый кадр — до клика, чтобы за меню был виден город
camRig.update(0.016, input, player, city, effects.shakeOffset);
frame();

// Для отладки из консоли
const _look = (d) => { d.normalize(); camRig.yaw = Math.atan2(-d.x, -d.z); camRig.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)); };
window.game = {
  gfx, scene, camera, renderer, player, city, battle, invasion, gronn, hands, xarron, setControl, wild, island, axis, asteroid, debris, glass, effects, input, camRig, traffic, people, props, trees, street, air, beach, pier, nature, animals, waterlife, critters, countryside, soundscape, fire, composer, bloom, godRays, grade, env, audio, space, planetMap, blackHole, whiteHole, wormhole, galaxy, radio, scenes, campaign,
  // В межгалактику: к галактике по id (снаружи, на расстоянии d её радиусов) или в точку p (координаты галактик), для проверок
  toDeep(id = 'milky', d = 2.5, p = null) {
    const g = galaxy.galaxies.find((x) => x.id === id);
    const at = p ? new THREE.Vector3(...p) : g.c.clone().addScaledVector(g.B.z, g.r * d * 0.6).addScaledVector(g.B.x, g.r * d * 0.8);
    galaxy.teleport(at, player);
    _look(g.c.clone().sub(at));
  },
  // Открыть путь к Ксаррону без боя (как после победы) и закрыть обратно
  openGate() { wormhole.unlock(); },
  closeGate() { wormhole.lock(); },
  // Как будто уже вернулся с Ксаррона: дыра спокойна, над Землёй врата
  settleGate() { wormhole.settle(); },
  // К вратам Ксаррона (снаружи, лицом к ним), для проверок
  toGate(d = 30000) {
    const G = XARRON_GATE;
    player.pos.copy(G.c).addScaledVector(G.n, d);
    player.vel.set(0, 0, 0); player.grounded = false; player.falling = false; player.onBody = player.nearBody = null;
    setRegion(regionAt(player.pos));
    camRig.yaw = Math.atan2(G.n.x, G.n.z); camRig.pitch = -Math.asin(G.n.y);
  },
  // Перенести героя в систему Ксаррона (к белой дыре или к телу по id), для проверок
  toXarron(id) {
    const H = WHITE_HOLE, b = space.bodies.find((x) => x.id === id);
    if (b) player.pos.copy(b.c).add(new THREE.Vector3(0, b.r * 1.6, b.r * 2.4));
    else player.pos.copy(H.c).addScaledVector(H.toward, H.rs * 12);
    player.vel.set(0, 0, 0); player.grounded = false; player.falling = false; player.onBody = player.nearBody = null;
    setRegion(regionAt(player.pos));
  },
  // Сразу в Тарвэн: на карту Ксаррона, к краю города (with — сторона подлёта, как касание шара)
  toTarven(nx = 1, nz = 0) {
    const b = space.bodies.find((x) => x.id === 'xarron');
    planetMap.leave();
    player.pos.copy(b.c).addScaledVector(new THREE.Vector3(nx, 0.2, nz).normalize(), b.r + 10);
    setRegion(regionAt(player.pos));
    planetMap.enter(player, b, new THREE.Vector3(nx, 0.2, nz).normalize(), 50);
    setRegion(regionAt(player.pos));
  },
  // Запуск без захвата мыши (для автотестов)
  unpause() { paused = false; overlay.classList.add('hidden'); hud.show(true); },
  // Начать режим без захвата мыши (для автотестов)
  mode(m, storyAt) { enterMode(m, storyAt); },
  campaign,
  // Прогнать n кадров симуляции с фиксированным шагом
  sim(n, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt, true); renderFrame(); },
  // То же без рендера: шаги логики для проверок боя
  steps(n, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt, true); },
  // Кадр с адаптивным качеством (frameDt — сколько «длился» кадр), состояние — в quality
  quality: dyn,
  frameQ(frameDt) { shadowTick(); gpuBegin(); renderFrame(); gpuEnd(); updateAdaptiveQuality(frameDt); },
};
