import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Personas } from '../xarron/persona.js';
import { Kin } from '../boss/kin.js';
import { HeroModel } from '../player/model.js';
import { VEIR_LIGHT } from './props.js';
import { clamp, damp } from '../utils.js';

// Люди пролога во плоти. Все — на модели героя (Filip, CC-BY-4.0) с процедурным ригом: лица, фигуры,
// волосы и одежду лепит persona.js (как жителей Тарвэна), а движение — общий риг героя (дыхание, перенос
// веса, походка по биомеханике). Поверх него — слой поз сцены: держать младенца, укачивать, присесть
// на колено, потянуться к капсуле, нести фонарь, спать, прикрыть глаза от света. Позы смешиваются
// плавно (вес каждой ведёт сцена), поэтому переходы — как у живого человека, без щелчков.
// Ксарг — та же кукла, что во Вторжении (своя фабрика), с тем же слоем поз.

const URL = 'assets/models/hero/scene.gltf';
const UP = new THREE.Vector3(0, 1, 0);
const GRAV = new THREE.Vector3(0, -14, 0);
const TAU = Math.PI * 2;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const IRIS = {
  amber: ['vec3(0.26, 0.14, 0.04)', 'vec3(0.42, 0.28, 0.1)'], brown: ['vec3(0.1, 0.05, 0.025)', 'vec3(0.22, 0.12, 0.06)'],
  grey: ['vec3(0.2, 0.26, 0.34)', 'vec3(0.36, 0.42, 0.5)'], blue: ['vec3(0.1, 0.2, 0.32)', 'vec3(0.24, 0.38, 0.52)'],
};

// Внешность (цвета линейные, как в cast.js). Илира — дом Вэйр: ночная синь и янтарь, звезда дома на груди;
// Сэм — спасатель с острова: оранжевая куртка со светоотражающим кантом; Дэрра — роба бескрылых;
// Сайрен шести лет — ночная рубашка; вестовой — латы гвардии
export const BODIES = {
  ilira: {
    sex: 'f', height: 1.74, age: 0.12, skin: [0.47, 0.31, 0.22], hair: [0.03, 0.017, 0.01], brow: [0.03, 0.02, 0.012], style: 'long', hairLen: 0.44, hairFront: 0.7,
    iris: IRIS.amber, lips: 0.42, cloth: [0.025, 0.035, 0.075], cloth2: [0.2, 0.12, 0.035], trim: [0.85, 0.62, 0.26], legs: [0.02, 0.028, 0.055],
    boot: [0.025, 0.02, 0.018], glove: [0.47, 0.31, 0.22], sigil: [2.2, 1.55, 0.7], cape: 0x0e1430, capeSheen: [0.55, 0.42, 0.2], capeLen: 1.5,
  },
  // Сэм ни в чём не похож на Ксарга (чёрный «ёжик», гладкое лицо, латы): рыжевато-русый, с полной бородой,
  // светлая обветренная кожа, голубые глаза, уже в плечах — обычный человек, не воин. В главе 1 (samOld, ~60) — седой «венчик» и седая борода
  sam: {
    sex: 'm', height: 1.8, age: 0.5, chest: 1.0, skin: [0.52, 0.31, 0.21], hair: [0.15, 0.075, 0.032], brow: [0.11, 0.055, 0.025], style: 'crop', hairFront: 0.8,
    beard: 'full', beardNeck: false, iris: IRIS.blue,
    cloth: [0.52, 0.12, 0.025], cloth2: [0.035, 0.035, 0.04], trim: [0.62, 0.62, 0.58], legs: [0.035, 0.045, 0.07], boot: [0.03, 0.025, 0.02], glove: [0.04, 0.035, 0.03],
  },
  samOld: {
    sex: 'm', height: 1.78, age: 1, chest: 1.0, skin: [0.5, 0.3, 0.21], hair: [0.36, 0.35, 0.33], brow: [0.24, 0.22, 0.2], style: 'fringe',
    beard: 'full', beardNeck: false, iris: IRIS.blue,
    cloth: [0.52, 0.12, 0.025], cloth2: [0.035, 0.035, 0.04], trim: [0.62, 0.62, 0.58], legs: [0.035, 0.045, 0.07], boot: [0.03, 0.025, 0.02], glove: [0.04, 0.035, 0.03],
  },
  derra: {
    sex: 'f', height: 1.6, age: 0, skin: [0.3, 0.18, 0.11], hair: [0.035, 0.02, 0.01], style: 'tail', hairFront: 0.69, iris: IRIS.brown, lips: 0.2,
    cloth: [0.13, 0.095, 0.06], cloth2: [0.07, 0.05, 0.035], trim: [0.32, 0.22, 0.12], legs: [0.06, 0.05, 0.04], boot: [0.05, 0.035, 0.025], glove: [0.16, 0.11, 0.07],
  },
  sairen: {
    sex: 'f', height: 1.16, age: 0, skin: [0.48, 0.32, 0.24], hair: [0.012, 0.01, 0.01], style: 'long', hairLen: 0.24, hairFront: 0.66, iris: IRIS.brown, lips: 0.5,
    cloth: [0.62, 0.62, 0.66], cloth2: [0.5, 0.5, 0.56], trim: [0.7, 0.7, 0.74], legs: [0.62, 0.62, 0.66], boot: [0.48, 0.32, 0.24], glove: [0.48, 0.32, 0.24],
  },
  guard: {
    sex: 'm', height: 1.84, age: 0.15, skin: [0.4, 0.26, 0.18], hair: [0.03, 0.025, 0.02], style: 'crop', hairFront: 0.78, iris: IRIS.brown,
    cloth: [0.025, 0.025, 0.03], cloth2: [0.12, 0.02, 0.015], trim: [0.5, 0.14, 0.07], armor: [0.05, 0.05, 0.06], legs: [0.02, 0.02, 0.025],
    boot: [0.015, 0.015, 0.018], glove: [0.02, 0.02, 0.022], sigil: [2.0, 0.35, 0.15], cape: 0x2a0606, capeSheen: [0.4, 0.08, 0.06],
  },
};

let gltfP = null;
export function loadFolk() {
  if (!gltfP) gltfP = new GLTFLoader().loadAsync(URL);
  return gltfP;
}

// ---------------------------------------------------------------- позы
// Слой поверх рига: mix — повернуть сустав к позе с весом k, add — добавить поворот
const mix = (o, v, k) => {
  if (k <= 0.001) return;
  const r = o.rotation;
  r.x += (v[0] - r.x) * k; r.y += (v[1] - r.y) * k; r.z += (v[2] - r.z) * k;
};
const add = (o, v, k) => {
  if (k <= 0.001) return;
  const r = o.rotation;
  r.x += v[0] * k; r.y += v[1] * k; r.z += v[2] * k;
};

// Углы рук для поз с ношей (подобраны по кадрам; таблица — чтобы подстраивать)
export const ARMS = {
  cradle: { shL: [-0.3, -0.62, -0.12], elL: [-1.55, 0.1, 0], shR: [-0.36, 0.66, 0.16], elR: [-1.42, -0.1, 0] },
  held: { fwd: 0.22, up: -0.09, side: 0.03, yaw: -0.3, tilt: 0.2 },
};

// w — веса поз (0…1), t — время (для дыхания и укачивания)
export function applyPoses(j, w, t) {
  const g = (n) => w[n] || 0;
  // Держит младенца: левая рука — колыбель под головой, правая поддерживает снизу; голова склонена к нему
  let k = g('cradle');
  if (k > 0.001) {
    const C = ARMS.cradle;
    mix(j.shL, C.shL, k); mix(j.elL, C.elL, k);
    mix(j.shR, C.shR, k); mix(j.elR, C.elR, k);
    add(j.neck, [0.38, 0.14, 0.07], k);
    add(j.spine, [0.03, 0, 0], k);
    // Укачивает: корпус ходит из стороны в сторону, как маятник, руки — за ним
    const r = g('rock') * k, s = Math.sin(t * 1.35);
    add(j.chest, [0, s * 0.07, s * 0.025], r);
    add(j.pelvis, [0, -s * 0.03, -s * 0.02], r);
    add(j.neck, [0, -s * 0.06, 0], r);
  }
  // Прижимает к себе, закрывает собой
  k = g('shield');
  if (k > 0.001) { add(j.spine, [0.32, 0, 0], k); add(j.chest, [0.14, 0, 0], k); add(j.neck, [0.28, 0, 0], k); add(j.shL, [-0.12, -0.1, -0.08], k); add(j.shR, [-0.12, 0.1, 0.08], k); }
  // Тянется вниз обеими руками: уложить в капсулу, поднять из неё
  k = g('reach');
  if (k > 0.001) {
    mix(j.shL, [-1.12, 0.05, 0.06], k); mix(j.elL, [-0.42, 0, 0], k);
    mix(j.shR, [-1.12, -0.05, -0.06], k); mix(j.elR, [-0.42, 0, 0], k);
    add(j.spine, [0.46, 0, 0], k); add(j.chest, [0.12, 0, 0], k); add(j.neck, [0.18, 0, 0], k);
  }
  // Ладонь на стекле
  k = g('palm');
  if (k > 0.001) { mix(j.shR, [-1.2, 0.08, -0.12], k); mix(j.elR, [-0.62, 0, 0], k); add(j.spine, [0.12, 0, 0], k); }
  // Фонарь в опущенной руке; поднят — светит вперёд, ищет
  k = g('lantern');
  if (k > 0.001) { mix(j.shL, [-0.42, 0, 0.1], k); mix(j.elL, [-0.82, 0, 0], k); }
  k = g('lanternUp');
  if (k > 0.001) { mix(j.shL, [-1.55, 0, 0.18], k); mix(j.elL, [-0.35, 0, 0], k); add(j.neck, [-0.06, 0, 0], k); }
  // Свободная рука к лицу: прикрыть глаза от света, утереть дождь
  k = g('shade');
  if (k > 0.001) { mix(j.shR, [-2.05, 0.65, 0.32], k); mix(j.elR, [-2.15, 0, 0], k); add(j.neck, [0.06, 0, 0], k); add(j.spine, [-0.05, 0, 0], k); }
  // Рычаг: правая рука вверху держит ручку; lever 0 → 1 — рвёт вниз всем телом
  k = g('lever');
  if (k > 0.001) {
    const p = g('pull');
    mix(j.shR, [-2.5 + 1.5 * p, 0, -0.25], k); mix(j.elR, [-0.35 - 0.5 * p, 0, 0], k);
    mix(j.shL, [-2.3 + 1.4 * p, 0, 0.25], k); mix(j.elL, [-0.4 - 0.5 * p, 0, 0], k);
    add(j.spine, [0.4 * p, 0, 0], k); add(j.hipL, [-0.5 * p, 0, 0], k); add(j.knL, [0.8 * p, 0, 0], k); add(j.knR, [0.5 * p, 0, 0], k);
  }
  // Спит на боку: колени поджаты, рука под щекой
  k = g('sleep');
  if (k > 0.001) {
    mix(j.shL, [-1.2, 0, 0.1], k); mix(j.elL, [-2.0, 0, 0], k);
    mix(j.shR, [-0.6, 0.2, -0.05], k); mix(j.elR, [-1.4, 0, 0], k);
    mix(j.hipL, [-0.95, 0, 0.05], k); mix(j.knL, [1.3, 0, 0], k); mix(j.hipR, [-0.8, 0, -0.05], k); mix(j.knR, [1.2, 0, 0], k);
    mix(j.ankL, [0.4, 0, 0], k); mix(j.ankR, [0.4, 0, 0], k);
    mix(j.spine, [0.25, 0, 0], k); mix(j.neck, [0.3, 0, 0.1], k);
    add(j.chest, [Math.sin(t * 1.4) * 0.03, 0, 0], k);
  }
  // Сидит (кресло кабины)
  k = g('sit');
  if (k > 0.001) {
    mix(j.hipL, [-1.5, 0, 0.1], k); mix(j.hipR, [-1.5, 0, -0.1], k); mix(j.knL, [1.45, 0, 0], k); mix(j.knR, [1.45, 0, 0], k);
    mix(j.ankL, [-0.05, 0, 0], k); mix(j.ankR, [-0.05, 0, 0], k);
  }
  // Запыхался: корпус вперёд, грудь ходит часто
  k = g('breath');
  if (k > 0.001) { add(j.spine, [0.22, 0, 0], k); add(j.neck, [-0.14, 0, 0], k); add(j.chest, [Math.sin(t * 7) * 0.05, 0, 0], k); add(j.shL, [0.1, 0, 0], k); add(j.shR, [0.1, 0, 0], k); }
  // Ксарг: рука на груди, у брони — там семя
  k = g('chest');
  if (k > 0.001) { mix(j.shR, [-0.95, 0.75, -0.05], k); mix(j.elR, [-2.0, 0, 0], k); add(j.neck, [0.22, 0, 0], k); }
  // Держит кристалл перед собой, смотрит на него
  k = g('present');
  if (k > 0.001) { mix(j.shR, [-1.2, 0.35, -0.1], k); mix(j.elR, [-1.2, 0, 0], k); add(j.neck, [0.3, 0.2, 0], k); }
  // Укрывает: склонился, руки разводят ткань над кроватью
  k = g('tuck');
  if (k > 0.001) {
    mix(j.shL, [-1.0, -0.3, 0.35], k); mix(j.elL, [-0.6, 0, 0], k);
    mix(j.shR, [-1.0, 0.3, -0.35], k); mix(j.elR, [-0.6, 0, 0], k);
    add(j.spine, [0.42, 0, 0], k); add(j.neck, [0.25, 0, 0], k);
  }
  // Сжатый кулак у бедра (вес — насколько сжат; пальцев у рига нет — работает вся рука)
  k = g('clench');
  if (k > 0.001) { add(j.elR, [-0.35, 0, 0], k); add(j.shR, [0.06, 0, 0.05], k); }
  // Глава 1. Бинокль у глаз обеими руками
  k = g('binoc');
  if (k > 0.001) { mix(j.shR, [-1.85, 0.55, 0.2], k); mix(j.elR, [-2.25, 0, 0], k); mix(j.shL, [-1.85, -0.55, -0.2], k); mix(j.elL, [-2.25, 0, 0], k); }
  // Кивок: голова вниз (вес 0 → 1 → 0 — сам кивок)
  k = g('nod');
  if (k > 0.001) { add(j.neck, [0.34, 0, 0], k); add(j.chest, [0.04, 0, 0], k); }
  // Правая рука вперёд и вверх — схватить край
  k = g('grab');
  if (k > 0.001) { mix(j.shR, [-2.3, 0.05, -0.12], k); mix(j.elR, [-0.15, 0, 0], k); add(j.spine, [-0.08, 0, 0], k); }
  // Глава 1. Пальцы на звезде манекена: рука вперёд и чуть вверх, локоть мягкий
  k = g('touch');
  if (k > 0.001) { mix(j.shR, [-1.15, 0.45, -0.1], k); mix(j.elR, [-1.0, 0, 0], k); add(j.neck, [0.15, 0, 0], k); }
  // Правая рука вперёд, почти прямая, чуть выше плеча — взять край плаща на плече манекена
  k = g('grip');
  if (k > 0.001) { mix(j.shR, [-1.7, 0, -0.05], k); mix(j.elR, [-0.25, 0, 0], k); add(j.neck, [0.1, 0, 0], k); }
  // Глава 3. Ярость: рвётся вверх — руки вниз и назад, кулаки, грудь вперёд, голова запрокинута; дрожит от натуги
  k = g('rage');
  if (k > 0.001) {
    const s = Math.sin(t * 29) * 0.02, s2 = Math.sin(t * 23 + 2) * 0.02;
    mix(j.shL, [0.42 + s, 0, 0.26], k); mix(j.elL, [-0.55, 0, 0], k);
    mix(j.shR, [0.42 + s2, 0, -0.26], k); mix(j.elR, [-0.55, 0, 0], k);
    add(j.chest, [-0.12, 0, 0], k); add(j.spine, [-0.06, 0, 0], k); add(j.neck, [-0.32 + s2, 0, 0], k);
    mix(j.hipL, [-0.08, 0, 0.02], k); mix(j.hipR, [-0.04, 0, -0.02], k); mix(j.knL, [0.18, 0, 0], k); mix(j.knR, [0.1, 0, 0], k);
  }
  // Без сознания в падении: руки и ноги свободно, голова запрокинута
  k = g('limp');
  if (k > 0.001) {
    const s = Math.sin(t * 1.1) * 0.12;
    mix(j.shL, [0.25 + s, 0, 1.15], k); mix(j.elL, [-0.7, 0, 0], k);
    mix(j.shR, [0.25 - s, 0, -1.15], k); mix(j.elR, [-0.7, 0, 0], k);
    mix(j.hipL, [-0.32, 0, 0.1], k); mix(j.knL, [0.55, 0, 0], k); mix(j.hipR, [-0.14, 0, -0.08], k); mix(j.knR, [0.35, 0, 0], k);
    add(j.neck, [-0.35, 0, 0], k);
  }
  // Глава 3. Вцепился в капсулу: обе руки над головой на поручне, локти согнуты — подтягивают тело к обшивке,
  // щека прижата, колено упёрто в корпус; мелкая дрожь от напряжения
  k = g('cling');
  if (k > 0.001) {
    mix(j.shL, [-2.55, -0.15, 0.42], k); mix(j.elL, [-1.25, 0, 0], k);
    mix(j.shR, [-2.55, 0.15, -0.42], k); mix(j.elR, [-1.25, 0, 0], k);
    add(j.spine, [0.12, 0, 0], k); add(j.chest, [0.06, 0, 0], k); add(j.neck, [0.08, 0, 0], k);
    mix(j.hipL, [-0.45, 0, 0.05], k); mix(j.knL, [0.75, 0, 0], k);
    mix(j.hipR, [-0.12, 0, -0.04], k); mix(j.knR, [0.28, 0, 0], k);
    add(j.shL, [Math.sin(t * 31) * 0.015, 0, 0], k); add(j.shR, [Math.sin(t * 37 + 1) * 0.015, 0, 0], k);
  }
  // Щекой к обшивке: голова повёрнута набок (отдельно — у иллюминатора лицо смотрит в стекло)
  k = g('cheek');
  if (k > 0.001) add(j.neck, [0, 0.55, 0], k);
  // Держит над собой раскрытыми ладонями, широко; strain — дрожь всего тела на пределе
  k = g('hold');
  if (k > 0.001) {
    mix(j.shL, [-2.8, 0, 0.5], k); mix(j.elL, [-0.35, 0, 0], k);
    mix(j.shR, [-2.8, 0, -0.5], k); mix(j.elR, [-0.35, 0, 0], k);
    add(j.spine, [-0.1, 0, 0], k); add(j.neck, [-0.42, 0, 0], k);
    const s = g('strain') * k;
    if (s > 0.001) {
      add(j.chest, [Math.sin(t * 37) * 0.02, 0, Math.sin(t * 29) * 0.015], s);
      add(j.shL, [Math.sin(t * 41) * 0.03, 0, 0], s); add(j.shR, [Math.sin(t * 43 + 1) * 0.03, 0, 0], s);
      add(j.knL, [0.25, 0, 0], s); add(j.knR, [0.2, 0, 0], s);
    }
  }
  // Глава 3. Раскрытая ладонь вверх и вперёд, к небу: на Луне в неё «ложится» Земля
  k = g('palmUp');
  if (k > 0.001) { mix(j.shR, [-2.25, 0.25, -0.2], k); mix(j.elR, [-0.12, 0, 0], k); add(j.neck, [-0.3, 0, 0], k); }
  // Упирается ладонями вперёд, наклонившись
  k = g('push');
  if (k > 0.001) { mix(j.shL, [-1.45, -0.15, 0.1], k); mix(j.elL, [-0.45, 0, 0], k); mix(j.shR, [-1.45, 0.15, -0.1], k); mix(j.elR, [-0.45, 0, 0], k); add(j.spine, [0.25, 0, 0], k); }
  // Глава 2. Микрофон у груди (Мира): правая рука согнута, кисть под подбородком
  k = g('mic');
  if (k > 0.001) { mix(j.shR, [-0.62, 0.72, -0.22], k); mix(j.elR, [-1.95, 0, 0], k); }
  // Обеими руками над головой — поднять рисунок к небу
  k = g('raise');
  if (k > 0.001) {
    mix(j.shL, [-2.75, -0.1, 0.32], k); mix(j.elL, [-0.4, 0, 0], k);
    mix(j.shR, [-2.75, 0.1, -0.32], k); mix(j.elR, [-0.4, 0, 0], k);
    add(j.spine, [-0.1, 0, 0], k); add(j.neck, [-0.35, 0, 0], k);
  }
  // Палец к губам: «никому»
  k = g('shh');
  if (k > 0.001) { mix(j.shR, [-0.9, 0.62, -0.1], k); mix(j.elR, [-2.45, 0, 0], k); add(j.neck, [0.05, 0, 0], k); }
  // Смотрит на свои руки: предплечья вперёд ладонями вверх, голова опущена
  k = g('hands');
  if (k > 0.001) {
    mix(j.shL, [-0.55, -0.1, 0.18], k); mix(j.elL, [-1.35, 0, 0], k);
    mix(j.shR, [-0.55, 0.1, -0.18], k); mix(j.elR, [-1.35, 0, 0], k);
    add(j.neck, [0.5, 0, 0], k); add(j.spine, [0.08, 0, 0], k);
  }
  // Глава 3. Присел перед толчком: колени согнуты, корпус вперёд, руки назад (ноги короче на ~0,14 м — сцена опускает героя)
  k = g('crouch');
  if (k > 0.001) {
    mix(j.hipL, [-0.62, 0, 0.08], k); mix(j.hipR, [-0.55, 0, -0.08], k); mix(j.knL, [1.1, 0, 0], k); mix(j.knR, [1.0, 0, 0], k);
    add(j.spine, [0.35, 0, 0], k); add(j.neck, [-0.3, 0, 0], k);
    mix(j.shL, [0.5, 0, 0.18], k); mix(j.elL, [-0.35, 0, 0], k); mix(j.shR, [0.5, 0, -0.18], k); mix(j.elR, [-0.35, 0, 0], k);
  }
  // Смеётся: голова откинута, грудь вздрагивает
  k = g('laugh');
  if (k > 0.001) {
    const s = Math.abs(Math.sin(t * 8.5)) * 0.07;
    add(j.neck, [-0.28 - s, 0, 0], k); add(j.chest, [-0.04 - s * 0.6, 0, 0], k); add(j.spine, [-0.05, 0, 0], k);
    mix(j.shL, [0.05, 0, 0.22], k); mix(j.elL, [-0.25, 0, 0], k); mix(j.shR, [0.05, 0, -0.22], k); mix(j.elR, [-0.25, 0, 0], k);
  }
  // Руки раскинуты в стороны, грудь открыта, голова чуть назад
  k = g('spread');
  if (k > 0.001) {
    mix(j.shL, [-0.15, 0, 1.35], k); mix(j.elL, [-0.12, 0, 0], k);
    mix(j.shR, [-0.15, 0, -1.35], k); mix(j.elR, [-0.12, 0, 0], k);
    add(j.chest, [-0.1, 0, 0], k); add(j.neck, [-0.2, 0, 0], k);
  }
  // Чинит сеть: руки перед собой на уровне пояса, кисти ходят
  k = g('mend');
  if (k > 0.001) {
    const s = Math.sin(t * 2.6) * 0.12;
    mix(j.shL, [-0.85 + s, -0.25, 0.1], k); mix(j.elL, [-1.1, 0, 0], k);
    mix(j.shR, [-0.85 - s, 0.25, -0.1], k); mix(j.elR, [-1.1, 0, 0], k);
    add(j.neck, [0.16, 0, 0], k); add(j.spine, [0.08, 0, 0], k);
  }
  // Качает головой; смотрит вверх
  k = g('headshake');
  if (k > 0.001) add(j.neck, [0, Math.sin(t * 5.5) * 0.28, 0], k);
  k = g('lookUp');
  if (k > 0.001) { add(j.neck, [-0.45, 0, 0], k); add(j.spine, [-0.08, 0, 0], k); }
  // Держится на воде: руки чуть вперёд и в стороны, медленно гребут
  k = g('tread');
  if (k > 0.001) {
    const s = Math.sin(t * 2.1) * 0.14;
    mix(j.shL, [-0.5 + s, 0, 0.62], k); mix(j.elL, [-0.55, 0, 0], k);
    mix(j.shR, [-0.5 - s, 0, -0.62], k); mix(j.elR, [-0.55, 0, 0], k);
  }
  // Кроль (корпус лежит на воде — его кладёт сцена): руки по очереди гребут под собой и проносятся над водой,
  // ноги — частая работа, голова на вдохе поворачивается к руке
  k = g('crawl');
  if (k > 0.001) {
    const a = t * 4.6, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
    // −π — рука вытянута вперёд, через −π/2 гребок под собой, 0 — у бедра, +π/2 — пронос над водой
    const aL = wrap(a - Math.PI), aR = wrap(a);
    const rec = (x) => Math.max(0, Math.sin(x));    // пронос: локоть согнут
    mix(j.shL, [aL, 0, 0.18], k); mix(j.elL, [-0.25 - 0.9 * rec(aL), 0, 0], k);
    mix(j.shR, [aR, 0, -0.18], k); mix(j.elR, [-0.25 - 0.9 * rec(aR), 0, 0], k);
    const kick = Math.sin(t * 11) * 0.28;
    mix(j.hipL, [kick, 0, 0], k); mix(j.hipR, [-kick, 0, 0], k);
    mix(j.knL, [0.2 + Math.max(0, -kick), 0, 0], k); mix(j.knR, [0.2 + Math.max(0, kick), 0, 0], k);
    add(j.neck, [-0.35, Math.sin(a) * 0.35, 0], k);
    add(j.chest, [0, Math.sin(a) * 0.18, 0], k);
  }
}

// Плавная смена угла рыскания
const dampAngle = (a, b, rate, dt) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * (1 - Math.exp(-rate * dt));
};

// ---------------------------------------------------------------- человек сцены
export class Actor {
  constructor(P, { head = 1 } = {}) {
    this.P = P;
    this.m = P.model;
    this.sk = P.sk;
    this.A = P.anim;
    this.group = P.group;
    if (head !== 1) this.sk.bone('Head').scale.setScalar(head);
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.q = null;              // поворот тела целиком (полёт, лежит) вместо рыскания
    this.t = Math.random() * 10;
    this.w = {};                // веса поз сейчас
    this.to = {};               // куда они идут
    this.rates = {};
    this.look = null;           // точка, куда смотрит голова (мир)
    this.go = null;             // шагает: { to, speed }
    this.ground = null;         // (x, z) → высота земли под ногами
    this.wind = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.holding = null;        // свёрток на руках (Object3D)
    this.lantern = null;
    this.onStep = null;
    this.stepI = 0;
    this.dipK = 0;
    this.capeOn = true;
  }

  get visible() { return this.group.visible; }
  show(on = true) { this.group.visible = on; if (this.lantern) this.lantern.visible = on; }

  // В какую сцену (мир или площадка)
  into(scene) { scene.add(this.group); if (this.lantern) scene.add(this.lantern); if (this.holding) scene.add(this.holding); }

  put(p, yawOrLook = null) {
    this.pos.copy(p);
    this.go = null;
    if (typeof yawOrLook === 'number') this.yaw = yawOrLook;
    else if (yawOrLook) this.yaw = Math.atan2(yawOrLook.x - p.x, yawOrLook.z - p.z);
    this.m.cape?.reset?.();
    return this;
  }

  face(p) { this.yaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z); return this; }

  // Поза: имя, вес, скорость перехода (больше — быстрее)
  pose(name, k = 1, rate = 3) { this.to[name] = k; this.rates[name] = rate; if (rate >= 99) this.w[name] = k; return this; }
  clearPoses(rate = 3) { for (const n in this.to) this.pose(n, 0, rate); return this; }

  walkTo(p, speed = 1.35) { this.go = { to: p.clone(), speed }; }

  // Оступился: колени подламываются на миг, корпус клонится
  stumble(k = 1) { this.dipK = Math.max(this.dipK, k); }

  update(dt) {
    if (!this.group.visible || !(dt > 0)) return;
    const A = this.A, m = this.m;
    this.t += dt;
    for (const n in this.to) this.w[n] = damp(this.w[n] || 0, this.to[n], this.rates[n] || 3, dt);
    // Шаг: к цели, с разгоном и мягкой остановкой; корпус поворачивается по ходу
    let hs = 0;
    if (this.go) {
      const g = this.go;
      _d.subVectors(g.to, this.pos).setY(0);
      const d = _d.length();
      if (d < 0.04) this.go = null;
      else {
        hs = Math.min(g.speed, 0.35 + d * 1.6);
        this.pos.addScaledVector(_d.divideScalar(d), Math.min(d, hs * dt));
        this.yaw = dampAngle(this.yaw, Math.atan2(_d.x, _d.z), 5, dt);
      }
    }
    if (this.ground) this.pos.y = damp(this.pos.y, this.ground(this.pos.x, this.pos.z), 12, dt);
    A.hs = damp(A.hs || 0, hs, 5, dt);
    A.gait = damp(A.gait || 0, hs > 0.05 ? 1 : 0, 5, dt);
    A.runPhase += dt * TAU * (0.75 + 0.95 * (1 - Math.exp(-A.hs / 7)) + 0.015 * Math.min(A.hs, 60)) * (A.gait > 0.05 ? 1 : 0);
    const step = Math.floor(A.runPhase / Math.PI);
    if (step !== this.stepI) { this.stepI = step; if (A.gait > 0.4) this.onStep?.(this); }
    // Полёт, парение, колено
    const fly = this.w.fly || 0, hover = this.w.hover || 0;
    A.fly = fly; A.hover = hover * (1 - fly); A.stand = Math.max(0, 1 - fly - A.hover);
    A.land = this.w.kneel || 0;
    A.idle = 0;
    this.dipK = Math.max(0, this.dipK - dt * 2.2);
    A.dip = Math.sin(Math.min(1, this.dipK) * Math.PI) * 0.6;
    A.leanF = (this.w.lean || 0) * 0.25;
    // Голова — к точке look (в пределах шеи)
    if (this.look) {
      this.group.updateMatrixWorld(true);
      _a.copy(this.look);
      this.group.worldToLocal(_a);
      _a.y -= 1.6 * (this.P.B.height / 1.8);
      const yaw = Math.atan2(_a.x, _a.z), pitch = Math.atan2(_a.y, Math.hypot(_a.x, _a.z));
      A.lookYaw = damp(A.lookYaw || 0, clamp(yaw, -1.1, 1.1), 3.5, dt);
      A.lookPitch = damp(A.lookPitch || 0, clamp(pitch, -0.7, 0.7), 3.5, dt);
    } else {
      A.lookYaw = damp(A.lookYaw || 0, Math.sin(this.t * 0.21) * 0.12, 2, dt);
      A.lookPitch = damp(A.lookPitch || 0, 0, 2, dt);
    }
    A.look = 1;
    // Риг, потом слой поз сцены и только затем кости модели
    const sk = this.sk;
    m.skinned = null;
    m.animate(dt, A);
    applyPoses(m.j, this.w, this.t);
    sk.sync(m);
    m.skinned = sk;
    this.group.position.copy(this.pos);
    if (this.q) this.group.quaternion.copy(this.q);
    else this.group.rotation.set(0, this.yaw, 0);
    this.group.updateMatrixWorld(true);
    // Плащ: тяжесть и ветер — в осях тела
    if (m.cape && this.capeOn) {
      _q.copy(this.group.quaternion).invert();
      _a.copy(GRAV).applyQuaternion(_q);
      _b.copy(this.wind).sub(this.vel).applyQuaternion(_q);
      _b.x += Math.sin(this.t * 0.7) * 0.6;
      _b.z += -0.8 + Math.sin(this.t * 1.3) * 0.5;
      m.updateCape(Math.min(dt, 1 / 30), _a, _b, A.stand > 0.5 && !this.q);
    }
    if (this.holding) this.placeHeld();
    if (this.lantern) {
      sk.bone('LeftHand').getWorldPosition(_a);
      this.lantern.position.copy(_a).addScaledVector(UP, -0.2);
      this.lantern.rotation.set(Math.sin(this.t * 2.1) * 0.12, this.yaw, Math.sin(this.t * 1.7) * 0.1);
    }
  }

  // Свёрток на руках: между ладонями, ближе к груди; голова — к левому локтю, лицо — к лицу матери
  placeHeld() {
    const o = this.holding, H = ARMS.held;
    this.sk.bone('Spine2').getWorldPosition(_d);
    // Оси тела целиком (лицо — +Z, левая рука — +X, макушка — +Y): так свёрток лежит на руках и в полёте
    const q = this.group.quaternion;
    _a.set(0, 0, 1).applyQuaternion(q);
    _b.set(1, 0, 0).applyQuaternion(q);
    _c.set(0, 1, 0).applyQuaternion(q);
    // Лежит поперёк тела: голова — в сгибе левого локтя, ближе к груди; ноги — вправо и вперёд, на правой ладони
    _z.copy(_b).multiplyScalar(Math.cos(H.yaw)).addScaledVector(_a, Math.sin(H.yaw)).addScaledVector(_c, H.tilt).normalize();
    // Лицом — вверх и чуть к матери
    _y.copy(_c).addScaledVector(_a, -0.35).normalize();
    _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _e.crossVectors(_y, _z).normalize();
    _m.makeBasis(_e, _y, _z);
    o.quaternion.setFromRotationMatrix(_m);
    o.position.copy(_d).addScaledVector(_a, H.fwd).addScaledVector(_c, H.up).addScaledVector(_b, H.side);
  }

  // Голова в мире (для кадра и фокуса)
  head(out) { return this.sk.bone('Head').getWorldPosition(out).addScaledVector(UP, 0.05); }
  bone(name, out) { return this.sk.bone(name).getWorldPosition(out); }
}

// Фонарь Сэма: латунная рамка, стекло, тёплый огонь внутри и свет вокруг
export function makeLantern() {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0x6a5232, metalness: 0.8, roughness: 0.4 });
  const top = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.07, 8), brass);
  top.position.y = 0.11;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.03, 8), brass);
  base.position.y = -0.11;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.19, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.38).multiplyScalar(2.2), toneMapped: false, transparent: true, opacity: 0.85 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.006, 6, 16), brass);
  ring.position.y = 0.17;
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.2, 0.008), brass);
    const a = i * Math.PI / 2 + Math.PI / 4;
    bar.position.set(Math.cos(a) * 0.062, 0, Math.sin(a) * 0.062);
    g.add(bar);
  }
  g.add(top, base, glass, ring);
  const light = new THREE.PointLight(0xffa860, 7, 16, 1.8);
  g.add(light);
  g.userData.light = light;
  g.userData.glass = glass;
  g.visible = false;
  return g;
}

// Весь состав: создаётся один раз (модель грузится асинхронно), root — куда добавить на первое время
export async function makeCast(root) {
  const gltf = await loadFolk();
  const F = new Personas(root);
  const mk = (id, opts) => new Actor(F.make(gltf.scene, { id, body: BODIES[id] }), opts);
  const cast = {
    ilira: mk('ilira'),
    sam: mk('sam'),
    derra: mk('derra', { head: 1.05 }),
    sairen: mk('sairen', { head: 1.24 }),
    guard: mk('guard'),
  };
  cast.sam.lantern = makeLantern();
  root.add(cast.sam.lantern);
  return cast;
}

// ---------------------------------------------------------------- манекен с костюмом
// Глава 1: та же модель героя (Filip) в костюме, неподвижная. Глаза и волосы спрятаны, голова — гладкая
// болванка без лица, шея — точёная. Звезду на груди рисует шейдер костюма; где она — chestStar()
export async function makeMannequin() {
  const m = new HeroModel();
  await m.ready;
  const sk = m.skinned;
  if (!sk) return null;
  m.setSkin('suit');
  const body = sk.meshes.find((o) => o.geometry.attributes.position.count > 5000);
  sk.scene.traverse((o) => { if (o.isSkinnedMesh && o !== body) o.visible = false; });
  const dummy = new THREE.MeshStandardMaterial({ color: 0x6e675f, roughness: 0.5 });
  const H = sk.byName.Head.bindPos, N = sk.byName.Neck.bindPos;
  sk.attach('Head', new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24).scale(0.1, 0.14, 0.13), dummy), H.clone().add(_a.set(0, 0.08, 0.035)));
  sk.attach('Neck', new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.076, 0.16, 20), dummy), N.clone().add(_a.set(0, 0.05, 0.01)));
  const group = new THREE.Group();
  group.add(m.group);
  group.visible = false;
  const anim = {
    stand: 1, hover: 0, fly: 0, slam: 0, fall: 0, land: 0, pet: 0, brake: 0, knock: 0, downed: 0, prop: 0, gait: 0, hs: 0, runPhase: 0,
    leanF: 0, leanS: 0, dip: 0, idle: 0, fp: 0, look: 1, lookYaw: 0, lookPitch: 0, charge: 0, guard: 0,
    lift: 0, carry: 0, grip: 0, choke: 0, wave: 0, throwT: -1, reel: null, blow: null, punch: null, bob: 0,
  };
  const a = new Actor({ model: m, sk, group, anim, B: { height: 1.88 } });
  // Встать и замереть: риг и плащ доходят до покоя, дальше манекен не обновляется (не дышит, не качается)
  a.settle = (p, yaw) => {
    a.put(p, yaw);
    a.show(true);
    a.look = null;
    for (let i = 0; i < 90; i++) { a.t = 0; a.update(1 / 30); }
  };
  // Звезда на груди костюма в мире
  a.chestStar = (out) => {
    sk.bone('Spine2').getWorldPosition(out);
    _c.set(0, 0, 1).applyQuaternion(a.group.quaternion);
    return out.addScaledVector(_c, 0.125).addScaledVector(UP, 0.07);
  };
  return a;
}

// ---------------------------------------------------------------- Ксарг
// Молодой капитан: та же модель, что у генерала во Вторжении, но плащ тёмно-красный и швы лишь тлеют.
// Телом ведёт сцена; поверх анимации — тот же слой поз, что у людей
export class Puppet extends Kin {
  constructor(shim) {
    super(shim, 'general');
    this.faceTarget = false;
    this.grounded = false;
    const cape = this.model.cape?.mesh?.material;
    if (cape) {
      cape.color.set(0x4a0c12);
      cape.sheenColor?.setRGB(0.55, 0.1, 0.08);
    }
    this.w = {};
    this.to = {};
    this.rates = {};
    this.pt = 0;
    // Холодный контровой свет над плечом и рисующий спереди: ночью иначе от Ксарга остался бы один тлеющий шов
    this.rim = new THREE.PointLight(0x8fa4d8, 0, 14, 2);
    this.rim.position.set(0, 2.6, -2.2);
    this.root.add(this.rim);
    this.key = new THREE.PointLight(0x9fb4e0, 0, 10, 2);
    this.key.position.set(1.6, 1.9, 2.6);
    this.root.add(this.key);
    // Красный свет глаз: разгорается перед выстрелом
    this.eyeLight = new THREE.PointLight(0xff3010, 0, 9, 2);
    this.eyeLight.position.set(0, 1.55, 0.3);
    this.root.add(this.eyeLight);
  }

  pose(name, k = 1, rate = 3) { this.to[name] = k; this.rates[name] = rate; if (rate >= 99) this.w[name] = k; return this; }
  clearPoses(rate = 3) { for (const n in this.to) this.pose(n, 0, rate); return this; }

  // Насколько тлеют швы брони
  rage(k) { this.model.setRage(k); }

  // Где глаза: матрицы — с прошлого кадра, а летит он километры в секунду, поэтому голова — относительно тела
  eyes(out) {
    const head = this.model.skinned?.byName?.Head?.bone;
    if (!head) return out.copy(this.c);
    head.getWorldPosition(out).sub(this.root.getWorldPosition(_e));
    return out.add(this.root.position);
  }

  // Стоит на месте: на полу комнаты, на воздухе — парит
  stand(p, face, grounded = true) {
    this.grounded = grounded;
    this.vel.set(0, 0, 0);
    this.place(p, face);
    this.root.visible = true;
  }

  tick(dt, camPos) {
    this.root.visible = true;
    this.pt += dt;
    for (const n in this.to) this.w[n] = damp(this.w[n] || 0, this.to[n], this.rates[n] || 3, dt);
    this.orient(dt);
    this.animate(dt, camPos);
    // Поза сцены — только в кадр, где риг пересчитан (дальние кадры он пропускает)
    if (this.animAcc === 0 && this.model.skinned) {
      let any = false;
      for (const n in this.w) if (this.w[n] > 0.001) { any = true; break; }
      if (any) { applyPoses(this.model.j, this.w, this.pt); this.model.skinned.sync(this.model); }
    }
  }
}

// Ткань, которой Ксарг укрывает дочь: плащ его же цвета, мягко лежит на кровати
export function makeBlanket() {
  const geo = new THREE.PlaneGeometry(1.1, 1.5, 16, 20);
  geo.rotateX(-Math.PI / 2);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i);
    // Холм над телом и складки, края свисают
    const body = Math.exp(-(x * x) / 0.08) * (0.14 + 0.05 * Math.exp(-((z - 0.35) ** 2) / 0.05));
    const edge = -0.18 * Math.max(0, Math.abs(x) - 0.42) * 6;
    P.setY(i, body + edge + 0.012 * Math.sin(z * 19 + x * 7));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: 0x3a0a0e, roughness: 0.8, sheen: 0.8, sheenColor: new THREE.Color(0.5, 0.12, 0.1), side: THREE.DoubleSide }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export { VEIR_LIGHT };
