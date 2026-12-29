import { CITY, WORLD } from '../config.js';
import { mulberry32, clamp, smoothstep, lerp } from '../utils.js';

// Общая раскладка карты: типы кварталов, районы, река, мосты, набережная,
// парк с прудом, городки вдали, рельеф (горы, озёра, острова).
// Этим модулем пользуются генератор города, шейдер земли, транспорт и физика.

export const BLOCK = {
  URBAN: 0, PARK: 1, SUBURB: 2, RIVER: 3, EMPTY: 4,
  BIGPARK: 5, INDUSTRIAL: 6, PORT: 7, STADIUM: 8, BEACH: 9, MEGA: 10,
};

export const HALF = CITY.grid * CITY.block * 0.5;          // 12 000 м — край сетки
// Прежняя сетка 192×192 (9,6 км в каждую сторону, до 24 декабря). Город вырос на север и юг новыми рядами
// кварталов, а внутри прежней сетки всё стоит как стояло: те же кварталы, дома и случайность (FRESH ниже).
// Западнее и восточнее прежней сетки город не растёт: там горы с Великаном и море
export const CORE_GRID = 192;
export const CORE_OFF = (CITY.grid - CORE_GRID) / 2;       // новых рядов с каждой стороны
export const CORE_HALF = CORE_GRID * CITY.block * 0.5;     // 9600 м
export const CORE_PLANE = CORE_HALF + 250;                  // прежний край городской земли: по нему берег и набережная
// Восточный край города — набережная (прежний край сетки 8,8 км): за ней море, пляж, пирс, остров.
// Город растёт на запад, север и юг; на восток сетка уходит в море и там пустая
export const EAST = 4400;
export const PLANE_HALF = HALF + 250;                      // плоская «городская» земля (на востоке — до EAST + 250)
export const RIVER_Z = -HALF + CITY.riverRow * CITY.block + CITY.block / 2; // центр русла
export const RIVER_HALF_W = CITY.block / 2 - CITY.road / 2 - CITY.sidewalk; // 38 м
export const QUAY_X = EAST + CITY.road / 2 + CITY.sidewalk + 12; // набережная: восточнее — море
// «Расстояние» в форме городской плоскости: меньше PLANE_HALF — под городом (плоская земля),
// больше — за его неровным краем (PLANE_HALF + метры до края). Считается по CITY_SDF ниже
export const cityD = (x, z) => PLANE_HALF + citySDF(x, z);
export const SEA_BED = -14;

// Районы (центры и радиусы, м). Центры новых районов — в центрах кварталов.
export const DISTRICTS = {
  downtown: { x: 0, z: 0, r: 560, h: 340 },
  midtown: { x: 1250, z: -1100, r: 380, h: 280 },
  westgate: { x: -2050, z: -850, r: 400, h: 300 },     // деловой квартал на западе с башнями-близнецами
  southside: { x: 1650, z: 2050, r: 420, h: 300 },     // южный деловой квартал между стадионом и пляжем
  newcity: { x: -3450, z: -3350, r: 520, h: 420 },     // «новый сити» на северо-западной окраине: самые высокие башни
  oldtown: { x: -1100, z: 1000, r: 450 },
  sleeper: { x: -2250, z: 2350, r: 760 },              // спальный район: панельные корпуса и дворы
  campus: { x: 850, z: -2550, r: 250 },                // университетский городок
  // Новые районы большого города (14 декабря): в духе Нью-Йорка — кирпич и известняк, уступы
  // ар-деко, шпили; «Футура» — стеклянные башни, сужающиеся кверху, как в новых азиатских столицах
  manhattan: { x: -4200, z: 1350, r: 1000, h: 380, style: 'deco' },
  uptown: { x: 600, z: -4300, r: 650, h: 270, style: 'deco' },
  futura: { x: -5600, z: -2600, r: 750, h: 470, style: 'future' },
  // Ещё шире (14 декабря): «Гудзон» — каменный Нью-Йорк на дальнем западе по обоим берегам реки,
  // «Гавань» — стеклянные башни у порта на северо-востоке, «Сенчури» — стеклянный центр
  // среди калифорнийского юга
  hudson: { x: -7050, z: 750, r: 800, h: 430, style: 'deco' },
  harbor: { x: 2650, z: -3050, r: 550, h: 360, style: 'future' },
  century: { x: -2850, z: 5250, r: 600, h: 260, style: 'future' },
};
const STYLED = Object.values(DISTRICTS).filter((D) => D.style);
// Кварталы расширения (24 декабря): 1 — новый квартал (раньше там была природа или его не было в сетке),
// 2 — был пригородом, стал плотным городом. Город строит их после прежних и своим потоком случайности,
// районы расширения (EXT_TALL) влияют только на них — прежние кварталы не меняются ни на дом
export const FRESH = new Uint8Array(CITY.grid * CITY.grid);
const freshAt = (x, z) => {
  const i = Math.floor((x + HALF) / CITY.block), j = Math.floor((z + HALF) / CITY.block);
  return i >= 0 && j >= 0 && i < CITY.grid && j < CITY.grid && FRESH[j * CITY.grid + i] > 0;
};
// Районы башен расширения: «Норд» — стекло над северными озёрами, «Нортгейт» — камень и уступы,
// «Бэйвью» — стекло у моря на юге, за «Атласом»
export const EXT_TALL = [
  { x: 900, z: -7800, r: 700, h: 420, style: 'future' },
  { x: -2300, z: -7100, r: 550, h: 320, style: 'deco' },
  { x: 1500, z: 9000, r: 650, h: 380, style: 'future' },
];
// Стиль застройки: у районов-кластеров свой; центр — наполовину нью-йоркский; юг у моря — Калифорния
export function styleAt(x, z) {
  const d = DISTRICTS;
  if (freshAt(x, z)) for (const D of EXT_TALL) if (Math.hypot(x - D.x, z - D.z) < D.r * 1.15) return D.style;
  for (const D of STYLED) if (Math.hypot(x - D.x, z - D.z) < D.r * 1.15) return D.style;
  if (Math.hypot(x - d.newcity.x, z - d.newcity.z) < d.newcity.r * 1.2) return 'future';
  if (Math.hypot(x - d.downtown.x, z - d.downtown.z) < d.downtown.r * 1.6 || Math.hypot(x - d.midtown.x, z - d.midtown.z) < d.midtown.r * 1.4) return 'deco';
  if (z > 3200) return 'cal';
  return null;
}
// Телебашня «Надежда» — на своей площади у южного берега реки (центр квартала)
export const TV_TOWER = { x: -1650, z: 450 };
export const LANDMARK = { x: -50, z: -150 };                // главный небоскрёб
export const BIG_PARK = { minX: -700, minZ: -1500, maxX: -300, maxZ: -1100 };
export const POND = { x: -500, z: -1300, r: 58 };
export const STADIUM = { x: 850, z: 950 };
// Городской пляж на юго-востоке: от прибрежной улицы (x = EAST − 100) песок уходит в море
export const BEACH = { x0: EAST - 100 + CITY.road / 2 + CITY.sidewalk, minZ: 2000, maxZ: EAST, x1: EAST + 250 };
export const inBeach = (x, z) => x > BEACH.x0 - 0.5 && z > BEACH.minZ && z < BEACH.maxZ && x < BEACH.x1 + 400;
// Пирс развлечений: от набережной над пляжем в море, в конце — широкая площадка с аттракционами
export const PIER = { z: 2750, len: 370, w: 18, platFrom: 230, platW: 66 };
// Высота настила: пологий пандус от набережной до ~4 м над водой
export function pierDeckY(x) {
  const t = x - BEACH.x0;
  return t < 110 ? 0.3 + t * 0.034 : 4.04;
}
// Кромка воды не по линейке: пологие бухточки, а к концам пляж сужается к набережной.
// Сдвиг профиля пляжа к морю (м) в точке z
export function beachShift(z) {
  const ends = Math.min(1, smoothstep(BEACH.minZ + 320, BEACH.minZ, z) + smoothstep(BEACH.maxZ - 320, BEACH.maxZ, z));
  return Math.sin(z * 0.0045) * 24 + Math.sin(z * 0.013 + 1.3) * 8 - ends * 70;
}
// Профиль пляжа: почти ровный сухой песок, потом пологий спуск под воду (z — с изгибом кромки)
export function beachHeight(x, z = null) {
  const t = Math.max(0, x - BEACH.x0 - (z === null ? 0 : beachShift(z)));
  return t < 90 ? -0.05 - t * 0.004 : -0.41 - (t - 90) * 0.026;
}

// Городки вдали (центры кратны 100 м — дороги совпадают с сеткой шейдера)
export const TOWNS = [
  { x: -13500, z: -7000, grid: 10, seed: 11 },
  { x: -3000, z: 11600, grid: 8, seed: 22 },
  { x: 9000, z: -11000, grid: 6, seed: 33 },
  { x: -11500, z: 1500, grid: 8, seed: 44 },
  { x: 1500, z: -14500, grid: 6, seed: 55 },
];

// Парадная ось левого берега (в духе новой столицы): цепочка площадей 3×3 вдоль одной линии —
// шатёр, бульвар с фонтанами, башня с золотым шаром, бульвар, золотые башни, бульвар, дворец.
// На правом берегу напротив — пирамида, к северо-западу — большая мечеть.
export const AXIS = { z: 750, kinds: [[-550, 'tent'], [-250, 'boulevard'], [50, 'crownTower'], [350, 'boulevard'], [650, 'twinGold'], [950, 'boulevard'], [1250, 'palace']] };
// Мечеть — южнее прежнего места гигантской сферы (−1150; −150), чтобы сфера стояла там же, где всегда
export const AXIS_EXTRA = [[1250, -50, 'pyramid'], [-1250, -750, 'mosque']];
export const RIVERSIDE_HALF = 2600;                 // набережные-скверы: |x| меньше этого
const inRect = (x, z, R) => x > R.minX && x < R.maxX && z > R.minZ && z < R.maxZ;
const inCircle = (x, z, D) => Math.hypot(x - D.x, z - D.z) < D.r;
export const inOldTown = (x, z) => inCircle(x, z, DISTRICTS.oldtown);
export const inSleeper = (x, z) => inCircle(x, z, DISTRICTS.sleeper);
export const inCampus = (x, z) => inCircle(x, z, DISTRICTS.campus);
export const inNewCity = (x, z) => inCircle(x, z, DISTRICTS.newcity);
// Районы башен, которые застраиваются сплошь, где бы ни прошёл край города
const inTallDistrict = (x, z) => inNewCity(x, z) || STYLED.some((D) => inCircle(x, z, D));

// ---------------------------------------------------------------- форма города
// Город не квадрат: неровный контур с выступами и заливами зелени (0 — центр, 1 — край застройки).
// Шум по углу берётся на окружности — без шва
export const URBAN_K = 0.68;   // ближе — плотный город, дальше — пригород
// zr — z, по которой берётся радиус (у вытянутой формы — сжатая), tall — районы, вокруг которых город разрастается
function shapeCore(x, z, zr, tall) {
  const a = Math.atan2(zr, x), ca = Math.cos(a), sa = Math.sin(a);
  const R = 8300 + (fbm(ca * 1.4 + 5.3, sa * 1.4 - 2.1, 3) - 0.5) * 4200 + (fbm(ca * 4.1 - 1.7, sa * 4.1 + 8.8, 2) - 0.5) * 1500;
  // Вокруг районов-кластеров город разрастается сам: башни не стоят островом среди полей
  let pull = 0;
  for (const D of tall) pull = Math.max(pull, Math.exp(-((Math.hypot(x - D.x, z - D.z) / (D.r * 2.4)) ** 2)));
  return Math.hypot(x, zr) / R + (fbm(x * 0.0006 + 2.2, z * 0.0006 - 6.4, 3) - 0.5) * 0.22 - pull * 0.45;
}
// Форма до расширения: по ней стоят прежние кварталы
export const baseShape = (x, z) => shapeCore(x, z, z, STYLED);
// Расширение (24 декабря): восточнее x ≈ −4 км город вытянут по z в 1 / EXT_SQ раза — на север к озёрам, на юг
// к городку; западнее (горы, Великан) форма прежняя. Озёра и городок город обходит, у края сетки сходит на нет
const EXT_SQ = 0.72;
const EXT_AVOID = [{ x: 2500, z: -10300, r: 1600 }, { x: -4200, z: -10500, r: 1500 }, { x: -3000, z: 11600, r: 1700 }];
const EXT_PULL = [...STYLED, ...EXT_TALL];
export function cityShape(x, z) {
  const base = baseShape(x, z), w = smoothstep(-6500, -4000, x);
  if (w <= 0) return base;
  let k = shapeCore(x, z, z * EXT_SQ, EXT_PULL);
  for (const A of EXT_AVOID) k += 1.4 * Math.exp(-((Math.hypot(x - A.x, z - A.z) / A.r) ** 2));
  k += smoothstep(CORE_HALF + 1300, HALF - 100, Math.abs(z)) * 1.2;
  return base + w * Math.min(0, k - base);
}
// Зелёные клинья внутри пригородов: рощи и луга без улиц
const greenWedge = (x, z) => fbm(x * 0.00045 - 9.1, z * 0.00045 + 3.7, 3) > 0.62;
// Форма по кварталам (центр квартала) — для фонарей, светофоров и прочего по всей сетке
const SHAPE = (() => {
  const g = CITY.grid, a = new Float32Array(g * g);
  for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) a[j * g + i] = cityShape(-HALF + (i + 0.5) * CITY.block, -HALF + (j + 0.5) * CITY.block);
  return a;
})();
// Плотный город в точке: квартал ближе URBAN_K к центру формы и не за набережной
export function urbanAt(x, z) {
  const i = Math.floor((x + HALF) / CITY.block), j = Math.floor((z + HALF) / CITY.block);
  if (i < 0 || j < 0 || i >= CITY.grid || j >= CITY.grid || x > EAST) return false;
  return SHAPE[j * CITY.grid + i] < URBAN_K;
}

// ---------------------------------------------------------------- кварталы
export const blockTypes = (() => {
  const g = CITY.grid, rnd = mulberry32(CITY.seed + 5);
  const t = new Uint8Array(g * g).fill(BLOCK.EMPTY);
  // Прежняя сетка — в прежнем порядке, по прежним правилам и с прежней случайностью
  for (let i0 = 0; i0 < CORE_GRID; i0++) for (let j0 = 0; j0 < CORE_GRID; j0++) {
    const i = i0 + CORE_OFF, j = j0 + CORE_OFF;
    const cx = -HALF + (i + 0.5) * CITY.block, cz = -HALF + (j + 0.5) * CITY.block;
    let type;
    if (j === CITY.riverRow) type = BLOCK.RIVER;
    else if (inRect(cx, cz, BIG_PARK)) type = BLOCK.BIGPARK;
    else if (Math.abs(cx - STADIUM.x) < 50 && Math.abs(cz - STADIUM.z) < 50) type = BLOCK.STADIUM;
    else if (cx > EAST) type = BLOCK.EMPTY;                                         // за набережной — море
    else if (cx > EAST - 100 && cz > BEACH.minZ && cz < BEACH.maxZ) type = BLOCK.BEACH; // пляж
    else if (cx > EAST - 100 && Math.abs(cz) < EAST) type = BLOCK.PORT;            // последняя колонна у моря
    else if (cx > EAST - 700 && cz > -(EAST - 300) && cz < 1400 && (cz < RIVER_Z || cx > EAST - 400)) type = BLOCK.INDUSTRIAL; // промзона у порта
    else if (inCampus(cx, cz)) type = BLOCK.URBAN;                                  // кампус — сплошь корпуса и дворы
    else if (inSleeper(cx, cz)) type = rnd() < 0.08 ? BLOCK.PARK : BLOCK.URBAN;     // спальный район (и скверы)
    else if (inTallDistrict(cx, cz)) type = BLOCK.URBAN;                            // «новый сити», «Манхэттен», «Футура»
    // Набережные: по обоим берегам реки в центре — полосы скверов вместо застройки
    else if (Math.abs(j - CITY.riverRow) === 1 && Math.abs(cx) < RIVERSIDE_HALF) type = BLOCK.PARK;
    else {
      const k = baseShape(cx, cz);
      if (k > 1) type = BLOCK.EMPTY;                                                 // за городом — природа
      else if (k < URBAN_K) type = Math.hypot(cx, cz) > 260 && rnd() < 0.06 ? BLOCK.PARK : BLOCK.URBAN;
      else if (greenWedge(cx, cz)) type = BLOCK.EMPTY;
      else type = rnd() < 0.06 ? BLOCK.PARK : BLOCK.SUBURB;
    }
    t[j * g + i] = type;
  }
  // Сквер у центрального парка: во Вторжении здесь стоит камера подлёта корабля (−263; −935) и
  // смотрит вверх на него — дома закрывали корабль. Ставится после раздачи, чтобы не сбить случайность
  for (const [x, z] of [[-350, -1050], [-250, -1050], [-350, -950], [-250, -950]]) {
    t[Math.floor((z + HALF) / CITY.block) * g + Math.floor((x + HALF) / CITY.block)] = BLOCK.PARK;
  }
  // Расширение: природа (и новые ряды) по вытянутой форме становится городом, пригород в вытянутой части —
  // плотным городом. Своя случайность: прежние кварталы не сдвигаются
  const rndExt = mulberry32(CITY.seed + 2412);
  for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
    const cx = -HALF + (i + 0.5) * CITY.block, cz = -HALF + (j + 0.5) * CITY.block, n = j * g + i;
    if (Math.abs(cx) > CORE_HALF || cx > EAST) continue;
    const old = t[n];
    if (old !== BLOCK.EMPTY && old !== BLOCK.SUBURB) continue;
    const tall = EXT_TALL.some((D) => inCircle(cx, cz, D)), k = cityShape(cx, cz);
    if (old === BLOCK.SUBURB) {
      if (tall || k < URBAN_K) { t[n] = BLOCK.URBAN; FRESH[n] = 2; }
      continue;
    }
    let type;
    if (tall) type = BLOCK.URBAN;
    else if (k > 1) continue;
    else if (k < URBAN_K) type = rndExt() < 0.06 ? BLOCK.PARK : BLOCK.URBAN;
    else if (greenWedge(cx, cz)) continue;
    else type = rndExt() < 0.06 ? BLOCK.PARK : BLOCK.SUBURB;
    t[n] = type;
    FRESH[n] = 1;
  }
  return t;
})();


export function blockAt(x, z) {
  const i = Math.floor((x + HALF) / CITY.block), j = Math.floor((z + HALF) / CITY.block);
  if (i < 0 || j < 0 || i >= CITY.grid || j >= CITY.grid) return BLOCK.EMPTY;
  return blockTypes[j * CITY.grid + i];
}

// Высотность: кластеры небоскрёбов — все районы с высотой h (деловой центр, мидтаун, западный и южный кварталы,
// «новый сити»). 1 — высота делового центра; в «новом сити» башни выше, там больше 1
const TALL = Object.values(DISTRICTS).filter((D) => D.h);
const towerK = (x, z, D) => Math.exp(-((Math.hypot(x - D.x, z - D.z) / D.r) ** 2)) * (D.h / DISTRICTS.downtown.h);
function skyline0(x, z) {
  let m = 0;
  for (const D of TALL) m = Math.max(m, towerK(x, z, D));
  return m;
}
export function skylineAt(x, z) {
  let m = skyline0(x, z);
  if (freshAt(x, z)) for (const D of EXT_TALL) m = Math.max(m, towerK(x, z, D));
  return m;
}

// ---------------------------------------------------------------- район гигантов
// «Атлас» (23 декабря; контур — по снимку автора): весь южный берег от реки до z ≈ 7500, от x ≈ −2200
// до моря. Высоты — гроздьями: в сердцевинах гроздей башни за километр, между ними 250–500 м, к краю ниже.
// Кварталы, дороги и случайность остального города не меняются: city.js строит здесь обычные кварталы
// вхолостую и ставит гигантов. Старый город, спальный район, стадион и пляж с набережной остаются
const ATLAS_POLY = [[4600, 480], [3030, 540], [2040, 610], [1140, 750], [320, 940], [-120, 1120], [-580, 1270], [-840, 1410],
  [-1070, 2070], [-1240, 2610], [-1690, 3270], [-2070, 3900], [-2220, 4440], [-2220, 5210], [-2090, 5880], [-1770, 6400],
  [-1040, 7070], [-290, 7340], [570, 7270], [1740, 7380], [3130, 7510], [4600, 7560]];
// Грозди сверхвысоких: прежняя сердцевина у стадиона, юг, восток у Майами, запад у спального района, дальний юг
const ATLAS_PEAKS = [{ x: 900, z: 2600, r: 1300, k: 1 }, { x: 600, z: 5000, r: 1100, k: 0.95 }, { x: 2600, z: 4000, r: 850, k: 0.85 },
  { x: -900, z: 4300, r: 800, k: 0.8 }, { x: 2400, z: 6500, r: 800, k: 0.7 }];
// Флорида (23 декабря): полоса вдоль пляжа и набережной к югу — пастельные отели ар-деко у моря, за ними
// белые кондо-башни и пальмы. Гиганты начинаются западнее
export const FLORIDA = { x0: EAST - 800, z0: 1500, z1: 7600 };
export const inFlorida = (x, z) => x > FLORIDA.x0 && x < EAST + 100 && z > FLORIDA.z0 && z < FLORIDA.z1;
export const ATLAS = { x: 1100, z: 4000 };   // середина района (для камер и проверок)
function atlasInside(x, z) {
  let inside = false, best = Infinity;
  const P = ATLAS_POLY, n = P.length;
  for (let a = 0, b = n - 1; a < n; b = a++) {
    const [xa, za] = P[a], [xb, zb] = P[b];
    if ((za > z) !== (zb > z) && x < (xb - xa) * (z - za) / (zb - za) + xa) inside = !inside;
    if (b === n - 1 && a === 0) continue;   // ребро по морю: к берегу башни не стихают — там Флорида
    const ex = xb - xa, ez = zb - za, t = clamp(((x - xa) * ex + (z - za) * ez) / (ex * ex + ez * ez), 0, 1);
    best = Math.min(best, Math.hypot(x - xa - ex * t, z - za - ez * t));
  }
  return inside ? best : -best;
}
// 0 — вне района, внутри — доля высоты (к сердцевинам гроздей растёт до 1)
export function atlasK(x, z) {
  if (inFlorida(x, z)) return 0;
  const din = atlasInside(x, z);
  if (din <= 0) return 0;
  const O = DISTRICTS.oldtown, S = DISTRICTS.sleeper;
  const keep = Math.min(
    smoothstep(O.r + 60, O.r + 260, Math.hypot(x - O.x, z - O.z)),
    smoothstep(S.r + 40, S.r + 240, Math.hypot(x - S.x, z - S.z)),
    // к Флориде башни стихают
    1 - smoothstep(FLORIDA.x0 - 700, FLORIDA.x0, x) * 0.75 * smoothstep(FLORIDA.z0 - 300, FLORIDA.z0, z),
  );
  if (keep <= 0.02) return 0;
  let peak = 0;
  for (const P of ATLAS_PEAKS) peak = Math.max(peak, Math.exp(-((Math.hypot(x - P.x, z - P.z) / P.r) ** 2)) * P.k);
  const ramp = 0.18 + 0.82 * smoothstep(0, 1100, din + (fbm(x * 0.0011 + 4.1, z * 0.0011 - 7.3, 2) - 0.5) * 500);
  return ramp * (0.28 + 0.72 * peak) * keep;
}
export const inAtlas = (x, z) => atlasK(x, z) > 0.02;

// ---------------------------------------------------------------- мега-площади
// Несколько мест, где квартал 3×3 (≈300 м с дорогами по краям) — одна огромная площадь без
// внутренних дорог с гигантской постройкой. Только там, где нет высоток: вне делового
// центра, старого города и реки, на городской или пригородной застройке.
// Площади 5×5 (≈500 м): гигантская сфера и новые гиганты BIG_KINDS (см. landmarks.js)
export const BIG_KINDS = ['gate', 'chalice', 'spiral', 'ring', 'halo'];
// Место высадки Вторжения (SITE в boss/invasion.js) и его сцены: мега-площади обходят его стороной
const INVASION_SITE = { x: -400, z: -1050 };
export const MEGA_SITES = (() => {
  const g = CITY.grid, rnd = mulberry32(CITY.seed + 777), B = CITY.block, O = CORE_OFF, G0 = CORE_GRID;
  const cell = (x) => Math.floor((x + HALF) / B);
  // Тип квартала до расширения: места площадей выбираются по прежнему городу
  const typeOld = (k) => (FRESH[k] ? (FRESH[k] === 2 ? BLOCK.SUBURB : BLOCK.EMPTY) : blockTypes[k]);
  // Площадь телебашни 3×3 — первой, остальные обходят её стороной
  const tower = { i: cell(TV_TOWER.x), j: cell(TV_TOWER.z), x: TV_TOWER.x, z: TV_TOWER.z, half: B * 1.5, tower: true, n: 1 };
  const axisSite = (x, z, kind) => ({ i: cell(x), j: cell(z), x, z, half: B * 1.5, n: 1, kind, axis: true });
  // Ось и её соседи — раньше остальных площадей; случайные площади их обходят
  const axis = [];
  for (const [x, kind] of AXIS.kinds) axis.push(axisSite(x, AXIS.z, kind));
  for (const [x, z, kind] of AXIS_EXTRA) axis.push(axisSite(x, z, kind));
  for (const s of axis) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) blockTypes[(s.j + b) * g + (s.i + a)] = BLOCK.MEGA;
  const free = (i, j, n) => {
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
      const t = typeOld((j + b) * g + (i + a));
      if (t !== BLOCK.URBAN && t !== BLOCK.SUBURB) return false;
    }
    return true;
  };
  // Гигантская сфера: площадь 5×5 кварталов примерно в километре от главного небоскрёба
  let giant = null, giantScore = Infinity;
  for (let i = O + 3; i < O + G0 - 3; i++) for (let j = O + 3; j < O + G0 - 3; j++) {
    if (Math.abs(j - CITY.riverRow) < 4 || !free(i, j, 2)) continue;
    const x = -HALF + (i + 0.5) * B, z = -HALF + (j + 0.5) * B;
    if (inOldTown(x, z) || Math.hypot(x - tower.x, z - tower.z) < 700) continue;
    // У центрального парка во Вторжении садится корабль и стоит камера сцены — гигантов там нет
    if (Math.hypot(x - INVASION_SITE.x, z - INVASION_SITE.z) < 900) continue;
    const score = Math.abs(Math.hypot(x - LANDMARK.x, z - LANDMARK.z) - 1100);
    if (score < giantScore) { giantScore = score; giant = { i, j, x, z, half: B * 2.5, giant: true, n: 2 }; }
  }
  // Место под площадь (n — полуширина в кварталах): только городская или пригородная застройка,
  // вдали от реки, небоскрёбов, старого города, спального района и кампуса
  const fits = (i, j, n) => {
    if (i - O < n + 1 || j - O < n + 1 || i - O >= G0 - n - 1 || j - O >= G0 - n - 1 || Math.abs(j - CITY.riverRow) < n + 2 || !free(i, j, n)) return false;
    const x = -HALF + (i + 0.5) * B, z = -HALF + (j + 0.5) * B;
    if (skyline0(x, z) > 0.3 || inOldTown(x, z) || Math.hypot(x - LANDMARK.x, z - LANDMARK.z) < 700) return false;
    if (Math.hypot(x - INVASION_SITE.x, z - INVASION_SITE.z) < 700 + n * 100) return false;
    if (Math.hypot(x - DISTRICTS.sleeper.x, z - DISTRICTS.sleeper.z) < DISTRICTS.sleeper.r + 150 + n * 100) return false;
    return Math.hypot(x - DISTRICTS.campus.x, z - DISTRICTS.campus.z) >= DISTRICTS.campus.r + 150 + n * 100;
  };
  const sites = giant ? [tower, giant, ...axis] : [tower, ...axis];
  const far = (c, d) => !sites.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < d + (s.n - 1) * 150);
  // Новые гиганты на площадях 5×5 — кольцом в 1,6–3,8 км от главного небоскрёба, далеко друг от друга
  const big = [];
  for (let i = O; i < O + G0; i++) for (let j = O; j < O + G0; j++) {
    if (!fits(i, j, 2)) continue;
    const x = -HALF + (i + 0.5) * B, z = -HALF + (j + 0.5) * B, d = Math.hypot(x - LANDMARK.x, z - LANDMARK.z);
    if (d > 1600 && d < 3800) big.push({ i, j, x, z, r: rnd() });
  }
  big.sort((p, q) => p.r - q.r);
  for (const kind of BIG_KINDS) {
    const c = big.find((c) => far(c, 1300));
    if (c) sites.push({ i: c.i, j: c.j, x: c.x, z: c.z, half: B * 2.5, n: 2, kind });
  }
  const cands = [];
  for (let i = O; i < O + G0; i++) for (let j = O; j < O + G0; j++) if (fits(i, j, 1)) cands.push({ i, j, x: -HALF + (i + 0.5) * B, z: -HALF + (j + 0.5) * B, r: rnd() });
  cands.sort((p, q) => p.r - q.r);
  let reg = 0;
  for (const c of cands) {
    if (reg >= 6) break;   // (было 15: случайные фигуры на площадях делали город набором геометрии)
    if (!far(c, 850)) continue;
    sites.push({ i: c.i, j: c.j, x: c.x, z: c.z, half: B * 1.5, n: 1, reg: reg++ });
  }
  for (const s of sites) for (let a = -s.n; a <= s.n; a++) for (let b = -s.n; b <= s.n; b++) {
    blockTypes[(s.j + b) * g + (s.i + a)] = BLOCK.MEGA;
    FRESH[(s.j + b) * g + (s.i + a)] = 0;
  }
  return sites;
})();

// ---------------------------------------------------------------- сверхкварталы района гигантов
// 3×2, 2×2 и 2×1 квартала без внутренних улиц: на них встают широкие громады прямо на землю (опор под
// домами нет — автор: «лучше расстояния больше, а не узкие ноги»). Внутренних улиц нет ни для машин,
// людей и фонарей (inMega), ни на земле (ATLAS_MERGE: 1 — слит с соседом по +x, 2 — по −x, 4 — по +z, 8 — по −z)
export const ATLAS_SUPER = [];
export const ATLAS_MERGE = new Uint8Array(CITY.grid * CITY.grid);
const SUPER_AT = new Int32Array(CITY.grid * CITY.grid);
{
  const g = CITY.grid, B = CITY.block, rnd = mulberry32(CITY.seed + 1301);
  const ok = (i, j) => {
    if (i < 0 || j < 0 || i >= g || j >= g || SUPER_AT[j * g + i] || FRESH[j * g + i] || blockTypes[j * g + i] !== BLOCK.URBAN) return false;
    const x = -HALF + (i + 0.5) * B, z = -HALF + (j + 0.5) * B;
    return !inOldTown(x, z) && !inSleeper(x, z) && inAtlas(x, z);
  };
  const fits = (i, j, [nx, nz]) => {
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) if (!ok(i + a, j + b)) return false;
    return true;
  };
  const SIZES = [[3, 2], [2, 3], [2, 2], [2, 1], [1, 2]];
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
    if (!ok(i, j)) continue;
    const K = atlasK(-HALF + (i + 1) * B, -HALF + (j + 1) * B), r = rnd();
    // Чем ближе к сердцевине грозди, тем чаще громады и тем они шире
    const from = K > 0.55 && r < 0.14 ? (rnd() < 0.5 ? 0 : 1) : r < 0.12 + 0.3 * K ? 2 : r < 0.48 ? (rnd() < 0.5 ? 3 : 4) : -1;
    if (from < 0) continue;
    const size = SIZES.slice(from).find((q) => fits(i, j, q));
    if (!size) continue;
    const [nx, nz] = size, id = ATLAS_SUPER.length + 1;
    ATLAS_SUPER.push({ i, j, nx, nz, x: -HALF + (i + nx / 2) * B, z: -HALF + (j + nz / 2) * B, hx: nx * B / 2, hz: nz * B / 2 });
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const k = (j + b) * g + i + a;
      SUPER_AT[k] = id;
      ATLAS_MERGE[k] = (a < nx - 1 ? 1 : 0) | (a > 0 ? 2 : 0) | (b < nz - 1 ? 4 : 0) | (b > 0 ? 8 : 0);
    }
  }
}
// Сверхквартал, в который входит квартал точки
export function superAt(x, z) {
  const g = CITY.grid, i = Math.floor((x + HALF) / CITY.block), j = Math.floor((z + HALF) / CITY.block);
  if (i < 0 || j < 0 || i >= g || j >= g) return null;
  const id = SUPER_AT[j * g + i];
  return id ? ATLAS_SUPER[id - 1] : null;
}

// ---------------------------------------------------------------- край города
// Плоская городская земля лежит только под городом: под непустыми кварталами и полосой в один
// квартал вокруг них (на восток — до первой колонны моря, там набережная). Дальше — настоящий рельеф.
// CITY_SDF — расстояние со знаком (м) от центра квартала до края этой области: < 0 внутри
const EXT_SDF = new Float32Array(CITY.grid * CITY.grid);
export const CITY_SDF = (() => {
  const g = CITY.grid, B = CITY.block, R = 10;
  const core = (i, j) => i >= 0 && j >= 0 && i < g && j < g && blockTypes[j * g + i] !== BLOCK.EMPTY;
  const inside = new Uint8Array(g * g);
  for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
    if (-HALF + i * B >= EAST + B) continue;    // дальше первой колонны моря — только море
    if (-HALF + (i + 1) * B <= -CORE_HALF) continue; // западнее прежней сетки — горы
    let k = 0;
    for (let a = -1; a <= 1 && !k; a++) for (let b = -1; b <= 1 && !k; b++) k = core(i + a, j + b) ? 1 : 0;
    inside[j * g + i] = k;
  }
  const s = new Float32Array(g * g);
  for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
    const me = inside[j * g + i];
    let best = R * B;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const ii = i + a, jj = j + b;
      const other = ii < 0 || jj < 0 || ii >= g || jj >= g ? 0 : inside[jj * g + ii];
      if (other !== me) best = Math.min(best, Math.hypot(a, b) * B);
    }
    s[j * g + i] = me ? -(best - B / 2) : best - B / 2;
  }
  // Кварталы расширения — точное расстояние без предела R: новые ряды на севере и юге и новые кварталы
  // внутри прежней сетки (FRESH). Без последних за краем сетки до новых окраин считалось бы только
  // по прямой на юг или север, и в предгорьях по линии переключения шёл бы излом «пилой»
  const ext = new Uint8Array(g * g);
  const fresh = (i, j) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ii = i + a, jj = j + b;
      if (ii >= 0 && jj >= 0 && ii < g && jj < g && FRESH[jj * g + ii]) return true;
    }
    return false;
  };
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
    const k = j * g + i;
    if (inside[k] && (j < CORE_OFF || j >= CORE_OFF + CORE_GRID || fresh(i, j))) ext[k] = 1;
  }
  const dOut = edt2(ext, g, 1), dIn = edt2(ext, g, 0);
  for (let k = 0; k < g * g; k++) EXT_SDF[k] = ext[k] ? -(Math.sqrt(dIn[k]) * B - B / 2) : Math.sqrt(dOut[k]) * B - B / 2;
  return s;
})();
// Квадраты расстояний (в кварталах) от центра каждой клетки до ближайшей клетки, где mask === want
// (Felzenszwalb–Huttenlocher: по столбцам, потом по строкам)
function edt2(mask, g, want) {
  const INF = 1e10, f = new Float64Array(g), d = new Float64Array(g), v = new Int32Array(g), zb = new Float64Array(g + 1);
  const out = new Float64Array(g * g);
  const pass = () => {
    let k = 0; v[0] = 0; zb[0] = -INF; zb[1] = INF;
    for (let q = 1; q < g; q++) {
      let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= zb[k]) { k--; s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; zb[k] = s; zb[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < g; q++) { while (zb[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let i = 0; i < g; i++) {
    for (let j = 0; j < g; j++) f[j] = mask[j * g + i] === want ? 0 : INF;
    pass();
    for (let j = 0; j < g; j++) out[j * g + i] = d[j];
  }
  for (let j = 0; j < g; j++) {
    for (let i = 0; i < g; i++) f[i] = out[j * g + i];
    pass();
    for (let i = 0; i < g; i++) out[j * g + i] = d[i];
  }
  return out;
}
// Значение в точке по кварталам с центрами в [lo, hi] (индексы); за ними — ещё расстояние до них
function sampleSDF(S, fx, fz, lo, hi) {
  const g = CITY.grid;
  const cx = clamp(fx, lo, hi), cz = clamp(fz, lo, hi);
  const i = Math.floor(cx), j = Math.floor(cz), u = cx - i, v = cz - j;
  const h = lerp(lerp(S[j * g + i], S[j * g + i + 1], u), lerp(S[(j + 1) * g + i], S[(j + 1) * g + i + 1], u), v);
  return h + Math.hypot(fx - cx, fz - cz) * CITY.block;
}
export function citySDF(x, z) {
  const B = CITY.block, fx = (x + HALF) / B - 0.5, fz = (z + HALF) / B - 0.5, hi = CORE_OFF + CORE_GRID - 1;
  // Как до расширения: внутри прежней сетки — по CITY_SDF, за ней — расстояние до её края (иначе рельеф в
  // полосе 9,6–12 км, где CITY_SDF упирается в предел R, лёг бы ровно, и ближние горы бы осели)
  const core = sampleSDF(CITY_SDF, fx, fz, CORE_OFF, hi - 0.001);
  if (fx >= CORE_OFF && fx <= hi && fz >= CORE_OFF && fz <= hi) return core;
  // За прежней сеткой — ещё новые ряды города: где они ближе, считаем от них (рельеф отступает от новых окраин)
  return Math.min(core, sampleSDF(EXT_SDF, fx, fz, 0, CITY.grid - 1.001));
}

// Мега-площадь или сверхквартал гигантов, в который попадает точка (pad > 0 — отступ внутрь от краёв,
// например под тротуары): внутри нет улиц
export function inMega(x, z, pad = 0) {
  for (const s of MEGA_SITES) if (Math.abs(x - s.x) < s.half - pad && Math.abs(z - s.z) < s.half - pad) return s;
  const s = superAt(x, z);
  return s && Math.abs(x - s.x) < s.hx - pad && Math.abs(z - s.z) < s.hz - pad ? s : null;
}

// Дороги вдоль оси Z (x = -HALF + k*block) пересекают реку. Мост — на каждой второй,
// только в городе: не в море и не там, где по обоим берегам природа
export const isBridgeRoad = (k) => {
  if (k % 2 !== 0) return false;
  const x = -HALF + k * CITY.block;
  if (x > EAST) return false;
  return [[-50, -100], [50, -100], [-50, 100], [50, 100]].some(([dx, dz]) => blockAt(x + dx, RIVER_Z + dz) !== BLOCK.EMPTY);
};
// Есть ли дорога на ребре сетки с серединой (mx; mz): по краю хотя бы одного не пустого квартала
export function roadAt(mx, mz, alongX) {
  return alongX ? blockAt(mx, mz - 50) !== BLOCK.EMPTY || blockAt(mx, mz + 50) !== BLOCK.EMPTY
    : blockAt(mx - 50, mz) !== BLOCK.EMPTY || blockAt(mx + 50, mz) !== BLOCK.EMPTY;
}

// ---------------------------------------------------------------- шум
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}
export function fbm(x, z, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}
// «Хребтовый» шум — острые гребни гор
function ridged(x, z, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { const n = 1 - Math.abs(vnoise(x * f, z * f) * 2 - 1); s += a * n * n; f *= 2.1; a *= 0.5; }
  return s;
}

// Береговая линия: у города море подходит прямо к набережной, дальше — неровный берег
export const coastX = (z) => {
  // Вдали на севере и юге берег уходит на восток — широкие полуострова с лесами и бухтами
  const wild = EAST + 750 + (fbm(z * 0.0004, 3.7, 3) - 0.5) * 900
    + smoothstep(20000, 34000, Math.abs(z)) * (9000 + (fbm(z * 0.00008, 9.1, 3) - 0.5) * 8000)
    // За краем карты (только дальняя земля) берег уходит далеко на восток — море становится заливом
    + smoothstep(51000, 90000, Math.abs(z)) * (fbm(z * 0.000012, 2.3, 3) * 120000 - 20000);
  return lerp(QUAY_X, wild, smoothstep(CORE_PLANE, CORE_PLANE + 2500, Math.abs(z)));
};

// Равнины (0..1): широкие луга и поля между горными массивами
export function plainK(x, z) {
  const far = smoothstep(PLANE_HALF + 300, PLANE_HALF + 2200, cityD(x, z));
  return far * smoothstep(0.6, 0.44, fbm(x * 0.00011 + 3.3, z * 0.00011 - 5.1, 3));
}

// Лес на холмах вокруг города (маска 0..1): нужна и рельефу (цвет), и деревьям
export function forestMask(x, z, h) {
  const d = Math.hypot(x, z);
  // Пояс лесов вокруг города; за 15 км — дикие земли, там лес снова гуще
  const belt = Math.max(1 - smoothstep(10000, 15000, d), 0.9 * smoothstep(15000, 22000, d));
  const ring = smoothstep(PLANE_HALF + 200, PLANE_HALF + 900, cityD(x, z)) * belt * (1 - 0.85 * plainK(x, z));
  let n = smoothstep(0.47 - 0.06 * smoothstep(18000, 26000, d), 0.56, fbm(x * 0.0009 + 13.1, z * 0.0009 - 7.7, 4));
  // За краем карты сетка редкая (км): мелкий узор рябил бы — там леса крупными массивами
  const far = smoothstep(50000, 60000, Math.max(Math.abs(x), Math.abs(z)));
  if (far > 0) n = lerp(n, smoothstep(0.4, 0.55, fbm(x * 0.00005 - 3.9, z * 0.00005 + 8.4, 4)), far);
  // Хвойный пояс поднимается по склонам до ~1,7 км, выше — альпийские луга
  return ring * n * (1 - smoothstep(1300, 1800, h)) * smoothstep(2, 10, h);
}

const LAKES = [
  { x: -10900, z: 2600, r: 950 },
  { x: 2500, z: -10300, r: 700 },
  { x: -4200, z: -10500, r: 600 },
  // Дикие земли за 20 км: озёра в широких долинах (горы вокруг них расступаются)
  { x: -24000, z: 7000, r: 1700, wild: true },
  { x: -30000, z: -17000, r: 1300, wild: true },
  { x: -9000, z: 28000, r: 2000, wild: true },
  { x: -35000, z: 25000, r: 1400, wild: true },
  { x: 6000, z: -38000, r: 1500, wild: true },
  { x: -19000, z: -35000, r: 1100, wild: true },
];
const ISLANDS = [
  { x: 6400, z: 1600, r: 520, h: 45 },
  { x: 7800, z: -2600, r: 850, h: 140 },
  { x: 5600, z: 4600, r: 420, h: 30 },
  // Дальние вулканические островки — силуэты на фоне заката за райским островом
  { x: 17500, z: -300, r: 950, h: 640 },
  { x: 15600, z: 2600, r: 700, h: 380 },
  { x: 14300, z: -2100, r: 520, h: 250 },
  { x: 13700, z: 4300, r: 320, h: 95 },
];

// ---------------------------------------------------------------- райский остров
// Тропический остров в океане на востоке — прямо по курсу заката. Вулкан с зелёными
// гребнями, широкий золотой пляж на восточном берегу (тусовка) и тихая бухта среди
// чёрных лавовых скал (там никого нет). Свою детальную сетку рисует island.js,
// а высоты отсюда нужны и сетке, и физике (по пляжу можно ходить).
export const ISLE = { x: 9400, z: 400, rx: 1750, rz: 1050, rot: 0.3, size: 4400 };
const isleC = Math.cos(ISLE.rot), isleS = Math.sin(ISLE.rot);
export const isleToLocal = (x, z) => { const dx = x - ISLE.x, dz = z - ISLE.z; return [dx * isleC + dz * isleS, -dx * isleS + dz * isleC]; };
export const isleToWorld = (u, v) => [ISLE.x + u * isleC - v * isleS, ISLE.z + u * isleS + v * isleC];
// Точка берега эллипса под углом phi и наружная нормаль (в локальных координатах острова)
function isleShore(phi, inset = 0) {
  const u = ISLE.rx * Math.cos(phi), v = ISLE.rz * Math.sin(phi);
  let nu = u / (ISLE.rx * ISLE.rx), nv = v / (ISLE.rz * ISLE.rz);
  const l = Math.hypot(nu, nv); nu /= l; nv /= l;
  return { u: u - nu * inset, v: v - nv * inset, nu, nv };
}
// Бухта пляжа-тусовки (смотрит на закат) и тихая бухта (в километре, за скалами)
const partyShore = isleShore(0.22, 140), coveShore = isleShore(-0.78, 40);
export const ISLE_BAYS = [
  { ...partyShore, r: 400, cu: partyShore.u + partyShore.nu * 330, cv: partyShore.v + partyShore.nv * 330 },
  { ...coveShore, r: 95, cu: coveShore.u + coveShore.nu * 60, cv: coveShore.v + coveShore.nv * 60 },
];
const coveT = [-ISLE_BAYS[1].nv, ISLE_BAYS[1].nu];
// Лавовые скалы — мысы по краям тихой бухты и россыпь у берега
export const ISLE_ROCKS = [
  { u: ISLE_BAYS[1].u + coveT[0] * 105, v: ISLE_BAYS[1].v + coveT[1] * 105, r: 55, h: 16 },
  { u: ISLE_BAYS[1].u - coveT[0] * 105, v: ISLE_BAYS[1].v - coveT[1] * 105, r: 60, h: 19 },
  { u: ISLE_BAYS[1].u + coveT[0] * 140 + ISLE_BAYS[1].nu * 40, v: ISLE_BAYS[1].v + coveT[1] * 140 + ISLE_BAYS[1].nv * 40, r: 28, h: 9 },
  { u: ISLE_BAYS[1].u - coveT[0] * 150 + ISLE_BAYS[1].nu * 45, v: ISLE_BAYS[1].v - coveT[1] * 150 + ISLE_BAYS[1].nv * 45, r: 30, h: 10 },
];
const ISLE_PEAK = { u: -0.38 * ISLE.rx, v: 0.12 * ISLE.rz, h: 980, r: 1400 };
// Песок у воды и пляж: где начинается пляж (от уреза), его ширина
const SAND_W = 115;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// Подробные данные точки острова: высота, расстояние от берега (м, > 0 — суша), скалы
function isleSD(u, v) {
  const ang = Math.atan2(v / ISLE.rz, u / ISLE.rx);
  let e = Math.hypot(u / ISLE.rx, v / ISLE.rz);
  // Неровный берег: шум по углу (непрерывен по кругу)
  e *= 1 + (fbm(Math.cos(ang) * 1.8 + 3.1, Math.sin(ang) * 1.8 - 2.3, 3) - 0.5) * 0.2;
  let sd = (1 - e) * 1250;
  for (const B of ISLE_BAYS) sd = smin(sd, Math.hypot(u - B.cu, v - B.cv) - B.r, 70);
  return sd;
}
// Настоящая кромка берега под углом phi (шум сдвигает её от эллипса): точка и нормаль к морю
export function isleShoreAt(phi, out = 0) {
  const S = isleShore(phi);
  let lo = -400, hi = 400;                 // смещение вдоль нормали: sd(lo) > 0, sd(hi) < 0
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (isleSD(S.u + S.nu * m, S.v + S.nv * m) > 0) lo = m; else hi = m; }
  return { u: S.u + S.nu * (lo + out), v: S.v + S.nv * (lo + out), nu: S.nu, nv: S.nv };
}
// Точка в системе пляжа тусовки (как Island.at: a — вдоль берега, b — вглубь суши), локально
function partyLocal(a, b) {
  const B0 = ISLE_BAYS[0], k = B0.r + 50;
  const pu = B0.cu - B0.nu * k, pv = B0.cv - B0.nv * k;
  return { u: pu - B0.nv * a - B0.nu * b, v: pv + B0.nu * a - B0.nv * b };
}
// Водопад в джунглях за пляжем тусовки: озерцо у подножия обрыва (чаша в рельефе)
export const ISLE_FALL = { ...partyLocal(250, 440), r: 30, h: null };
// Мыс маяка: лавовая скала у кромки к северу от пляжа тусовки
const lhShore = isleShoreAt(0.95, 25);
export const ISLE_LIGHTHOUSE = { u: lhShore.u, v: lhShore.v, nu: lhShore.nu, nv: lhShore.nv };
ISLE_ROCKS.push({ u: lhShore.u, v: lhShore.v, r: 62, h: 24 });

export function islandSample(x, z, noPool = false) {
  const [u, v] = isleToLocal(x, z);
  if (Math.abs(u) > ISLE.size / 2 + 2 || Math.abs(v) > ISLE.size / 2 + 2) return null;
  const sd = isleSD(u, v);
  const wl = WORLD.waterLevel;
  let h;
  if (sd < 0) {
    // Пологий шельф: бирюзовое мелководье на сотни метров, дальше — глубина
    // У кромки шельф плавно поднимается к песку (без уступа: сетка рельефа 17 м рисовала бы его пилой)
    h = wl - 0.4 + sd * 0.032 + 0.65 * smoothstep(-40, 0, sd) - Math.max(0, -sd - 650) * 0.12;
    h = Math.max(h, -70);
  } else if (sd < SAND_W) {
    h = wl + 0.25 + Math.pow(sd / SAND_W, 1.25) * 3.4;
  } else {
    const base = wl + 3.65 + (sd - SAND_W) * 0.035 + fbm(u * 0.004 + 7, v * 0.004 - 3, 3) * 22 * smoothstep(SAND_W, 420, sd);
    // Пологий щитовой вулкан и второй, меньший пик; вершины неровные
    const dp = Math.hypot(u - ISLE_PEAK.u, v - ISLE_PEAK.v);
    const d2 = Math.hypot(u - 0.12 * ISLE.rx, v + 0.38 * ISLE.rz);
    const shield = (d, r) => { const k = Math.max(0, 1 - d / r); return k * k * (3 - 2 * k); };
    let hv = Math.max(ISLE_PEAK.h * Math.pow(shield(dp, ISLE_PEAK.r), 1.15), 520 * Math.pow(shield(d2, 760), 1.2));
    hv *= 0.82 + 0.3 * fbm(u * 0.0025 + 4, v * 0.0025 - 1, 4);
    // Радиальные гребни и глубокие зелёные ущелья, как на гавайских вулканах
    const th = Math.atan2(v - ISLE_PEAK.v, u - ISLE_PEAK.u);
    const rid = Math.pow(Math.abs(Math.sin(th * 13 + fbm(u * 0.002, v * 0.002, 3) * 5)), 0.45);
    hv *= 0.58 + 0.42 * rid;
    h = base + hv * smoothstep(80, 600, sd);
  }
  // Чаша озерца под водопадом: дно на 3 м ниже уровня воды, берег плавно сходит к ней
  let pool = 0;
  if (!noPool) {
    const F = ISLE_FALL, dp = Math.hypot(u - F.u, v - F.v);
    if (dp < F.r * 2.6) {
      if (F.h === null) { const [fx, fz] = isleToWorld(F.u, F.v); F.h = islandSample(fx, fz, true).h; }
      const bowl = F.h - 3.2 * Math.max(0, 1 - (dp / F.r) ** 2) + 0.6;
      h = lerp(h, Math.min(h, bowl), smoothstep(F.r * 2.6, F.r * 1.05, dp));
      pool = smoothstep(F.r * 1.6, F.r * 1.0, dp);
    }
  }
  // Чёрные лавовые скалы
  let rock = 0;
  for (const R of ISLE_ROCKS) {
    const d = Math.hypot(u - R.u, v - R.v) * (1 + 0.35 * (fbm(u * 0.03, v * 0.03, 2) - 0.5));
    if (d < R.r) {
      const k = 1 - (d / R.r) ** 2;
      h = Math.max(h, wl - 2 + (R.h + 2) * Math.sqrt(k) * (0.75 + 0.5 * fbm(u * 0.06 + 2, v * 0.06, 2)));
      rock = Math.max(rock, smoothstep(0, 0.5, k));
    }
  }
  return { h, sd, rock, u, v, pool };
}
export function islandHeight(x, z) {
  const s = islandSample(x, z);
  return s ? s.h : null;
}

// ---------------------------------------------------------------- горы
// Хребты растут с расстоянием от города: у окраин ~1,5 км, дальше 4–6 км
function ridgesAt(x, z, pk) {
  const mask = smoothstep(4000, 9800, Math.hypot(x * 0.9, z));
  const amp = 4600 + 2000 * smoothstep(9000, 17000, Math.hypot(x, z));
  return Math.pow(ridged(x * 0.00018 + 7.1, z * 0.00018 - 3.3, 6), 1.3) * amp * mask * (1 - 0.94 * pk);
}
// Прежние, более низкие хребты (до ~3 км) — на западе за городом, где река уходит в горы
const OLD_WEST = { x: -14500, z: -4000, r0: 6500, r1: 9500 };
function oldRidgesAt(x, z, pk) {
  const mask = smoothstep(3200, 9000, Math.hypot(x * 0.9, z));
  return Math.pow(ridged(x * 0.00018 + 7.1, z * 0.00018 - 3.3, 5), 1.25) * 3300 * mask * (1 - 0.94 * pk);
}
// Великан на северо-западе — высочайшая вершина (~8,8 км): тот же массив, что был здесь,
// только шире в GIANT.s раз и выше в GIANT.hs раз
export const GIANT = { x: -14500, z: -16500, s: 1.6, hs: 1.51, r0: 5500, r1: 9000 };
// Дикие земли (0..1): за ~20 км прежнее сплошное море хребтов сменяется лесистыми холмами,
// долинами и озёрами, а горы стоят отдельными цепями. У Великана всё как было (его снимают в сюжете)
export function wildK(x, z) {
  const k = smoothstep(19000, 27000, Math.hypot(x, z));
  return k > 0 ? k * smoothstep(GIANT.r1, GIANT.r1 + 6000, Math.hypot(x - GIANT.x, z - GIANT.z)) : 0;
}
// Горы диких земель: цепи вдоль крупного узора и стена хребтов у края карты (за ней ничего нет)
function wildMountainsAt(x, z, pk) {
  const chain = smoothstep(0.5, 0.64, fbm(x * 0.00004 + 1.7, z * 0.00004 - 8.2, 3));
  // Стена хребтов у края карты; за краем (дальняя земля, только для вида) она расходится в обычные цепи
  const mx = Math.max(Math.abs(x), Math.abs(z));
  const wall = smoothstep(37000, 47000, mx) * (1 - smoothstep(60000, 85000, mx));
  const k = Math.max(chain, wall);
  if (k <= 0) return 0;
  let calm = 1;
  for (const L of LAKES) if (L.wild) calm = Math.min(calm, smoothstep(L.r * 1.3, L.r * 3.2, Math.hypot(x - L.x, z - L.z)));
  const r = Math.pow(ridged(x * 0.00013 - 2.9, z * 0.00013 + 6.4, 6), 1.35);
  return r * (5200 + 1800 * wall) * k * calm * (1 - 0.9 * pk * (1 - wall));
}
function mountainsAt(x, z, pk, wk) {
  let h = 0;
  // Прежние хребты нужны, пока дикие земли не взяли своё целиком
  if (wk < 1) {
    h = ridgesAt(x, z, pk);
    const dw = Math.hypot(x - OLD_WEST.x, z - OLD_WEST.z);
    if (dw < OLD_WEST.r1) h = lerp(oldRidgesAt(x, z, pk), h, smoothstep(OLD_WEST.r0, OLD_WEST.r1, dw));
  }
  if (wk > 0) h = lerp(h, wildMountainsAt(x, z, pk), wk);
  // Дальние хребты за краем карты (только для вида): цепи по 20–80 км со снежными вершинами,
  // между ними — лесистые долины
  const mx = Math.max(Math.abs(x), Math.abs(z));
  if (mx > 55000) {
    const chain = smoothstep(0.46, 0.6, fbm(x * 0.000011 + 4.1, z * 0.000011 - 2.7, 3)) * smoothstep(55000, 80000, mx);
    if (chain > 0) h = Math.max(h, Math.pow(ridged(x * 0.000032 + 1.3, z * 0.000032 - 5.2, 5), 1.3) * 4600 * chain);
  }
  const G = GIANT, dg = Math.hypot(x - G.x, z - G.z);
  if (dg < G.r1) {
    const gx = G.x + (x - G.x) / G.s, gz = G.z + (z - G.z) / G.s;
    const big = ridgesAt(gx, gz, plainK(gx, gz)) * G.hs;
    h = Math.max(h, big * (1 - smoothstep(G.r0, G.r1, dg)));
  }
  return h;
}

// ---------------------------------------------------------------- рельеф (аналитический)
// Используется для построения меша рельефа. Внутри плоской городской зоны не важен.
export const terrainHeightRaw = (x, z) => terrainCore(x, z, true);
// Та же земля без гор: луга, холмы, долины, озёра. Ниже неё гору не проломить —
// за городом ломаются только горы, а равнины и холмы остаются целыми
export const terrainBaseRaw = (x, z) => terrainCore(x, z, false);
const BASE_KEEP = 120;
function terrainCore(x, z, withMountains) {
  const dCity = cityD(x, z);
  // Под городской плоскостью рельеф прячем глубже русла (иначе он закрыл бы реку и море)
  if (dCity < PLANE_HALF - 150) return x > QUAY_X ? SEA_BED : WORLD.riverBed - 3;

  // На равнинах горы и холмы сглаживаются в пологие луга
  const pk = plainK(x, z), wk = wildK(x, z);
  let hills = fbm(x * 0.0007, z * 0.0007, 4) * 70 * (1 - 0.55 * pk);
  // В диких землях — широкие лесистые холмы до ~300 м
  if (wk > 0) hills += wk * fbm(x * 0.00022 - 4.4, z * 0.00022 + 1.9, 4) * 330 * (1 - 0.6 * pk);
  let h = hills * smoothstep(PLANE_HALF, PLANE_HALF + 1500, dCity);
  // Горы отступают от края города: сперва ~4 км предгорий
  const m = mountainsAt(x, z, pk, wk) * smoothstep(PLANE_HALF + 300, PLANE_HALF + 4500, dCity);
  // Неломаемая часть: на равнинах — весь рельеф (там «горный» шум даёт только холмы),
  // у гор — нижние BASE_KEEP м: подножие и холмы вокруг остаются целыми
  h += withMountains ? m : Math.max(Math.min(m, BASE_KEEP), m * smoothstep(0.12, 0.4, pk));

  // Долина реки: на запад к горам и на восток к морю
  {
    const w = RIVER_HALF_W + 40 + Math.min(1, Math.max(0, -x / 8000)) * 120;
    const dz = Math.abs(z - RIVER_Z - Math.sin(x * 0.0006) * 300 * smoothstep(-CORE_HALF, -CORE_HALF - 3000, x));
    const valley = 1 - smoothstep(w, w * 3.5, dz);
    h = lerp(h, WORLD.riverBed + 1, valley);
  }

  // Озёра в долинах
  for (const L of LAKES) {
    // Дальше 1,45 r озеро рельеф не меняет (шум сдвигает край не больше чем на 12,5%)
    if (Math.abs(x - L.x) > L.r * 1.45 || Math.abs(z - L.z) > L.r * 1.45) continue;
    const d = Math.hypot(x - L.x, z - L.z) * (1 + 0.25 * (fbm(x * 0.002, z * 0.002, 2) - 0.5));
    h = lerp(-10, h, smoothstep(L.r * 0.65, L.r * 1.25, d));
  }

  // Плоские площадки под дальние городки
  for (const t of TOWNS) {
    const r = t.grid * CITY.block * 0.5;
    const d = Math.max(Math.abs(x - t.x), Math.abs(z - t.z));
    h = lerp(-0.3, h, smoothstep(r + 100, r + 1400, d));
  }

  // Плавный переход к плоскому городу
  const flat = 1 - smoothstep(PLANE_HALF - 100, PLANE_HALF + 600, dCity);
  h = lerp(h, -0.3, flat);

  // Море на востоке (поверх всего): у города — сразу глубина за набережной
  const cx = coastX(z);
  const width = lerp(60, 1200, smoothstep(CORE_PLANE, CORE_PLANE + 2500, Math.abs(z)));
  const sea = smoothstep(cx - 20, cx + width, x);
  h = lerp(h, Math.min(SEA_BED, -45 - (x - cx) * 0.01), sea);

  // Острова в море
  for (const I of ISLANDS) {
    if (Math.abs(x - I.x) > I.r * 1.2 || Math.abs(z - I.z) > I.r * 1.2) continue;
    const d = Math.hypot(x - I.x, z - I.z) * (1 + 0.3 * (fbm(x * 0.003 + 5, z * 0.003, 2) - 0.5));
    const k = 1 - smoothstep(0, I.r, d);
    if (k > 0) h = Math.max(h, -20 + (I.h + 20) * k * k * (0.8 + 0.4 * fbm(x * 0.004, z * 0.004, 3)));
  }
  // Карст: крутые известняковые башни на равнине у реки и прямо из моря
  const kh = karstAt(x, z) * (1 - smoothstep(200, 700, h));   // только на низинах и в море, не на горах
  if (kh > 0) {
    const top = withMountains ? kh : Math.min(kh, BASE_KEEP);
    h = Math.max(h + (h > -2 ? top : 0), -20 + top);
  }
  return h;
}

// ---------------------------------------------------------------- карст (в духе Гуйлиня и бухты Халонг)
// Отдельные башни 240–660 м с почти отвесными боками и скруглённой макушкой — по одной на ячейку
// 520 м (не в каждой). На суше — западнее города у реки и озера, в море — на северо-востоке
const KARST = [{ x: -14000, z: 3200, r: 5400 }, { x: 13500, z: -15500, r: 6500 }];
function karstAt(x, z) {
  let best = 0;
  for (const K of KARST) {
    const dk = Math.hypot(x - K.x, z - K.z);
    if (dk > K.r) continue;
    let fade = 1 - smoothstep(K.r * 0.55, K.r, dk);
    // В городках и на краю большого города башен нет
    for (const t of TOWNS) fade *= smoothstep(t.grid * CITY.block * 0.5 + 100, t.grid * CITY.block * 0.5 + 900, Math.max(Math.abs(x - t.x), Math.abs(z - t.z)));
    fade *= smoothstep(PLANE_HALF + 400, PLANE_HALF + 1600, cityD(x, z));
    // В долине реки башен нет — иначе они перегораживают русло (та же извилина, что в terrainCore)
    const rw = RIVER_HALF_W + 40 + Math.min(1, Math.max(0, -x / 8000)) * 120;
    const rdz = Math.abs(z - RIVER_Z - Math.sin(x * 0.0006) * 300 * smoothstep(-CORE_HALF, -CORE_HALF - 3000, x));
    fade *= smoothstep(rw * 2, rw * 4 + 300, rdz);
    if (fade <= 0) continue;
    const C = 520, ci = Math.floor(x / C), cj = Math.floor(z / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const i = ci + a, j = cj + b;
      if (hash2(i * 7 + 3, j * 13 + 1) > 0.7) continue;
      const px = (i + 0.2 + 0.6 * hash2(i, j + 99)) * C, pz = (j + 0.2 + 0.6 * hash2(i + 51, j)) * C;
      const r = 170 + 150 * hash2(i + 7, j + 3), H = (240 + 420 * hash2(i + 2, j + 11)) * fade;
      const d = Math.hypot(x - px, z - pz) / r;
      // Почти отвесные стены (сетка рельефа 87 м — стена в одну-две ячейки) и куполок наверху
      if (d < 1) best = Math.max(best, H * (1 - smoothstep(0.5, 1, d)) * (0.82 + 0.18 * (1 - d * d)));
    }
  }
  return best;
}

// ---------------------------------------------------------------- сетка высот для физики
export const TERRAIN_RES = 1152;  // ячейка ~87 м
export const TERRAIN_TILE = 128;  // плитка сетки рельефа (9×9 плиток по ~11 км; вдали рисуются реже — см. environment.js)
// 1,3 млн точек в одном потоке — ~3,5 с загрузки, поэтому полосы строк считают потоки
// (terrainworker.js); если потоки недоступны — по-старому здесь. В самом потоке сетка не нужна
async function buildHeights() {
  const N = TERRAIN_RES, size = WORLD.terrainSize, W = N + 1;
  const a = new Float32Array(W * W);
  const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  try {
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise((res, rej) => {
      const j0 = Math.floor(W * k / n), j1 = Math.floor(W * (k + 1) / n);
      const w = new Worker(new URL('./terrainworker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { a.set(e.data, j0 * W); w.terminate(); res(); };
      w.onerror = (e) => { w.terminate(); rej(e); };
      w.postMessage({ j0, j1, N, size });
    })));
  } catch {
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) a[j * W + i] = terrainHeightRaw(-size / 2 + (i / N) * size, -size / 2 + (j / N) * size);
  }
  return a;
}
export const terrainHeights = typeof window === 'undefined' ? null : await buildHeights();

// Высоты в произвольных точках (xz подряд) — потоками; для дальней земли за краем карты
export async function farHeights(pts) {
  const n = pts.length / 2, out = new Float32Array(n);
  const nw = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  try {
    await Promise.all(Array.from({ length: nw }, (_, k) => new Promise((res, rej) => {
      const i0 = Math.floor(n * k / nw), i1 = Math.floor(n * (k + 1) / nw);
      const w = new Worker(new URL('./terrainworker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { out.set(e.data, i0); w.terminate(); res(); };
      w.onerror = (e) => { w.terminate(); rej(e); };
      w.postMessage({ pts: pts.slice(i0 * 2, i1 * 2) });
    })));
  } catch {
    for (let i = 0; i < n; i++) out[i] = terrainHeightRaw(pts[i * 2], pts[i * 2 + 1]);
  }
  return out;
}

// Новая графика подставляет сюда свою высоту гор: гладкие склоны с ложбинами вместо треугольников сетки
// (gfx/terrain.js). fn(x, z, fx, fz, h): место, оно же в клетках, высота по прежней триангуляции. null — всё как раньше
export const HI = { fn: null };
export function sampleTerrain(x, z) {
  const N = TERRAIN_RES, size = WORLD.terrainSize;
  const fx = clamp((x / size + 0.5) * N, 0, N - 0.001), fz = clamp((z / size + 0.5) * N, 0, N - 0.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const A = terrainHeights, W = N + 1;
  // Та же триангуляция, что у PlaneGeometry
  const h00 = A[j * W + i], h10 = A[j * W + i + 1], h01 = A[(j + 1) * W + i], h11 = A[(j + 1) * W + i + 1];
  const h = u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  return HI.fn ? HI.fn(x, z, fx, fz, h) : h;
}

// Центр русла и полуширина реки в точке x (в приморском городе река прямая)
export const riverZAt = () => RIVER_Z;
export const riverHWAt = () => RIVER_HALF_W;
export const inRiver = (x, z) => Math.abs(z - riverZAt(x)) < riverHWAt(x) && Math.abs(x) < CORE_PLANE;
// Шейдерные функции реки: riverZ(x), riverHW(x)
export const RIVER_GLSL = `
  float riverZ(float x) { return ${RIVER_Z.toFixed(1)}; }
  float riverHW(float x) { return ${RIVER_HALF_W.toFixed(1)}; }`;
export const inPond = (x, z) => Math.hypot(x - POND.x, z - POND.z) < POND.r;

// ---------------------------------------------------------------- дорожки парков
// (те же формулы в шейдере земли — деревья, скамейки и фонари стоят вдоль них)
// Маленький парк-квартал: площадь с фонтаном в центре, кольцо клумб, кольцевая дорожка
// и две аллеи крест-накрест. Возвращает расстояние до ближайшей дорожки (м).
export const PARK_PLAZA = 9, PARK_RING = 12.2;
export function parkPathDist(x, z) {
  const lx = ((x + HALF) % CITY.block) - CITY.block / 2, lz = ((z + HALF) % CITY.block) - CITY.block / 2;
  const r = Math.hypot(lx, lz);
  const cross = r > PARK_RING ? Math.min(Math.abs(lx), Math.abs(lz)) : 1e9;
  return Math.min(cross, Math.abs(r - PARK_RING));
}
// Центральный парк: две извилистые аллеи и дорожка вокруг пруда
export const bigParkPaths = [
  (x, z) => Math.abs(z - (BIG_PARK.minZ + BIG_PARK.maxZ) * 0.5 - 60 * Math.sin(x * 0.012)),
  (x, z) => Math.abs(x - (BIG_PARK.minX + BIG_PARK.maxX) * 0.5 - 50 * Math.sin(z * 0.015 + 1)),
  (x, z) => Math.abs(Math.hypot(x - POND.x, z - POND.z) - POND.r - 9),
];
export const bigParkPathDist = (x, z) => Math.min(...bigParkPaths.map((f) => f(x, z)));

// Высота земли в точке (без зданий): река, пруд, море у набережной, город, рельеф
export function groundHeight(x, z) {
  if (cityD(x, z) < PLANE_HALF) {
    if (inBeach(x, z)) return beachHeight(x, z);
    if (x > QUAY_X) return SEA_BED;
    return inRiver(x, z) || inPond(x, z) ? WORLD.riverBed : 0;
  }
  // Райский остров — точная высота (пляж, скалы, склоны вулкана)
  const ih = islandHeight(x, z);
  if (ih !== null) return ih;
  return sampleTerrain(x, z);
}
