import * as THREE from 'three';
import { CapeSurface } from './capefine.js';

// Длинный тяжёлый плащ: ткань из сетки точек (Verlet + ограничения длины).
// Верхние ряды — кокетка: лежит на плечах и вокруг основания шеи, каждая её точка привязана
// к коже модели (model.updateCape кладёт их в yoke) — крепление двигается вместе с телом.
// Остальная ткань считается в мировых осях, сдвинутых к персонажу: повернулся корпус — ткань
// догоняет его через крепление сама, как настоящая. Перемещение персонажа вычтено (сверхскорость
// и плавающее начало координат не мешают), вместо него — встречный поток и инерция (gravity).
// Воздух давит на ткань по тому, как она к нему повёрнута: парус надувается, на скорости ткань
// ложится по потоку и полощется от порывов, бегущих по ней волнами от плеч к подолу.

export const CAPE_W = 23, CAPE_H = 30;   // точек по ширине и длине
export const YOKE = 2;                   // верхние ряды — кокетка на плечах
const W = CAPE_W, H = CAPE_H, N = W * H, F0 = YOKE * W;   // F0 — первая свободная точка
const FLARE = 3.8;        // во сколько раз ткань у подола шире кокетки (лишняя ширина уходит в складки)
const SUB = 3, ITER = 2;  // подшаги за кадр и проходы ограничений на подшаг
// Экономия: в зависании (форму держит осадка) и дальше FAR_CAM м от камеры хватает двух подшагов
const SUB_LITE = 2, FAR_CAM = 40;
const BEND = 0.3;         // жёсткость на изгиб вдоль (0..1): ткань тяжёлая, не ломается поперёк
const BEND_X = 0.1;       // ...и поперёк: мягче — лишняя ширина уходит в вертикальные складки
const SHEAR = 0.15;       // по косой нити ткань подаётся легко — так она и драпируется (жёсткая косая — это бумага)
const SLACK = 1.015;      // привязи: дальше этого от кокетки точка не уходит — ткань не тянется резиной
const DAMP = 0.9985;      // потеря скорости за подшаг (остальное гасит воздух)
const HEM = 0.9;          // обратная масса двух нижних рядов: подол чуть плотнее, но ткань лёгкая
// Воздух: сила поперёк ткани k·(v·n)|v·n|, вдоль — трение; v — поток относительно точки, м/с
const AIR_N = 0.11, AIR_T = 0.006, A_MAX = 500;
// Порывы: волны по потоку длиной WAVE_L, бегут не быстрее WAVE_C (иначе мельтешат чаще кадров)
const WAVE_L = 0.95, WAVE_C = 8, GUST = 0.17, GUST_MAX = 9;
const MAX_TURN = 9;       // рад/с: быстрее этого (рывок позы в сцене, кувырок) ткань уносит вместе с телом
const THICK = 0.022;      // зазор между тканью и телом
const BACK_PULL = 40;     // 1/с²: ткань, оказавшаяся впереди корпуса, мягко уходит за спину
// Плащ всегда снаружи тела со стороны спины: внутри ноги, руки или торса и чуть впереди них ткань выходит назад,
// а не в ближайшую сторону — иначе после быстрого шага или удара нога оставалась поверх плаща
const OUT_MAX = 0.4;      // м: дальше этого за подшаг ткань не переставляем
const OUT_VEL = 0.03;     // м за подшаг: больше этой скорости выход из тела ткани не даёт — иначе она отлетала бы хлопком
const OUT_LEG = 1.1, OUT_ARM = 0.14;   // м: насколько впереди тела ткань ещё считается провалившейся
const OUT_SIDE = 0.26, OUT_SLOPE = 1.3;   // м: рядом с ногой ткань тоже держится позади — скатом, а не обрывом
const SMOOTH = 0.6;       // там, где ткань легла на тело или землю, сетка разглаживается по соседям (только картинка)
const OUT_PAD = 0.018;    // м: сверх THICK — между точками сетки ткань прогибается к телу
// Осадка: в покое ткань мягко тянется к форме висящего плаща — лишняя ширина в складках;
// встречный поток её снимает (DRAPE_AIR м/с — совсем), и плащ раскрывается парусом во всю ширину
const DRAPE = 0.04, DRAPE_AIR = 22;   // доля поправки к форме висящего плаща за проход решателя
const PLEATS = 4;         // складок поперёк висящего плаща
// Складки к подолу: в зависании и на малой скорости ткань медленно собирается в LOBES глубоких складок
// (растут к подолу, медленно дышат — не трепет на ветру), края заворачиваются вперёд. На скорости гаснет
const BILLOW = 28, LOBES = 4, BILLOW_HZ = 0.13, EDGE_WRAP = 0.35, BILLOW_ON = 5, BILLOW_OFF = 45;
const DRAPE_CALM = 12;    // м/с: до такого потока (подъём в зависании) осадка держит складки целиком
// Плащ героя (fine). На скорости ткань не раскрывается плоским листом: ширина собрана (FINE_OPEN — раскрытие
// подола сверх плеч), поперёк — продольные складки (FINE_PLEAT), по ним к подолу бежит волна (FINE_WAVE); силы — доли напора воздуха
const FINE_OPEN = 0.42, FINE_GATHER = 0.035, FINE_PLEAT = 0.13, FINE_WAVE = 0.12;
const FINE_FLAT = 0.02;                   // ряд ткани держится вместе: углы подола не улетают от середины шипами
const FINE_ON = 12, FINE_FULL = 34;       // м/с: с какого потока складки полёта появляются и где они уже целиком
const FINE_PAD = 0.03;                    // м: зазор до ног и рук больше — ткань крупной сеткой не прорезается сапогами

const _v = new THREE.Vector3();
const _g = new THREE.Vector3();
const _air = new THREE.Vector3();
const _bk = new THREE.Vector3();
const _up = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _ad = new THREE.Vector3();
const _pc = new THREE.Vector3();
const _u = new THREE.Vector3(), _w = new THREE.Vector3(), _hb = new THREE.Vector3(), _hu = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _qI = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _o = new THREE.Vector3();
const _mr = new THREE.Matrix4();
const _mi = new THREE.Matrix4();

export class Cape {
  // opts: { color, sheenColor } — цвет ткани (по умолчанию винный плащ героя);
  // flare, length — у плащей жителей Ксаррона свои (length — от кокетки до подола; без него модель
  // подбирает длину: hem — на сколько метров ниже щиколоток подол), shoulder — ширина кокетки в долях
  // расстояния между плечевыми суставами (больше 1 — ткань ложится и на дельты)
  constructor(parent, opts = {}) {
    this.parent = parent; // группа модели персонажа (локальная система координат)
    this.flare = opts.flare ?? FLARE;
    this.length = opts.length ?? null;
    this.hem = opts.hem ?? 0.3;
    this.open = opts.open ?? 1.6;       // насколько висящий плащ раскрыт к подолу (доли ширины плеч сверх неё)
    this.pleats = opts.pleats ?? PLEATS;
    this.shoulder = opts.shoulder ?? 0.97;
    this.camDist = 0;     // от камеры, м (ставит камера; дальше FAR_CAM ткань считается проще)
    this.pos = new Float32Array(N * 3);    // в мировых осях, начало — в начале группы модели
    this.prev = new Float32Array(N * 3);
    this.nrm = new Float32Array(N * 3);    // нормали ткани для воздуха
    this.w = new Float32Array(N);          // обратная масса: 0 у кокетки
    for (let k = F0; k < N; k++) this.w[k] = k >= N - 2 * W ? HEM : 1;
    // Кокетка: точки в осях модели (кладёт model.updateCape), они же в осях симуляции сейчас и в прошлом кадре
    this.yoke = new Float32Array(F0 * 3);
    this.yNow = new Float32Array(F0 * 3);
    this.yOld = new Float32Array(F0 * 3);
    // Тело: сферы по торсу (x, y, z, r) и капсулы по рукам и ногам (a, b, r) — в осях модели
    this.spheres = new Float32Array(4 * 256); this.nSph = 0;
    this.caps = new Float32Array(7 * 16); this.nCap = 0;
    this.sSph = new Float32Array(4 * 256);
    this.sCap = new Float32Array(7 * 16);
    // Земля под ногами в мировых осях: высота от начала группы модели, м (null — далеко внизу), и уклон вдоль спины
    this.floorY = null;
    this.floorK = 0;
    this.hipBack = null;  // куда смотрит спина таза (оси модели): для ног — своя, корпус бывает согнут
    this.touch = new Float32Array(N); this.view = new Float32Array(N * 3);   // контакт точки и сетка для показа
    this.capU = new Float32Array(9 * 16);  // у каждой капсулы: ось, «назад» и «вбок» (оси симуляции)
    this.capL = new Float32Array(16); this.capD = new Float32Array(16);  // длина; глубина «впереди» (0 — толкает в ближайшую сторону)
    this.t = 0;
    this.initialized = false;
    this.q0 = new THREE.Quaternion();

    // Ограничения: [a, b, жёсткость]; длины покоя — по выкройке, когда известна кокетка (init)
    const cons = [];
    const add = (x0, y0, x1, y1, k) => {
      if (x1 < 0 || x1 >= W || y1 >= H || (y0 < YOKE && y1 < YOKE)) return;
      cons.push(y0 * W + x0, y1 * W + x1, k);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      add(x, y, x + 1, y, 1);
      add(x, y, x, y + 1, 1);
      add(x, y, x + 1, y + 1, SHEAR);
      add(x + 1, y, x, y + 1, SHEAR);
      add(x, y, x + 2, y, BEND_X);
      if (y >= YOKE - 1) add(x, y, x, y + 2, BEND);   // от плеч ткань свободно спадает, а не продолжает их наклон
    }
    const nc = cons.length / 3;
    this.ca = new Int32Array(nc); this.cb = new Int32Array(nc);
    this.ck = new Float32Array(nc); this.cr = new Float32Array(nc);
    this.cwa = new Float32Array(nc); this.cwb = new Float32Array(nc);
    for (let k = 0; k < nc; k++) {
      const a = cons[k * 3], b = cons[k * 3 + 1], wa = this.w[a], wb = this.w[b];
      this.ca[k] = a * 3; this.cb[k] = b * 3; this.ck[k] = cons[k * 3 + 2];
      this.cwa[k] = wa / (wa + wb) * this.ck[k]; this.cwb[k] = wb / (wa + wb) * this.ck[k];
    }
    this.tr = new Float32Array(N);   // длины привязей к нижнему ряду кокетки (своя колонка)
    this.hang = new Float32Array(N); // место точки поперёк висящего плаща (от середины кокетки), м
    this.hangZ = new Float32Array(N); // ...глубина складки за спиной
    this.hangY = new Float32Array(N); // ...и сколько ниже кокетки, м
    // Покойная форма (то же, без колыхания): складки, подол и ширина каждый кадр медленно живут вокруг неё
    this.hang0 = new Float32Array(N); this.hangZ0 = new Float32Array(N); this.hangY0 = new Float32Array(N);
    this.hangP = new Float32Array(N);  // фаза складки по столбцу
    this.sd = new Float32Array(12);  // ось поперёк плаща, середина кокетки, спина и низ (оси симуляции)
    this.drape = 0;

    const geo = new THREE.PlaneGeometry(1, 1, W - 1, H - 1);
    this.geo = geo;
    // Тяжёлая ткань с отливом; изнутри темнее, по краю — тёмная кайма (сверху — шов кокетки)
    const mat = new THREE.MeshPhysicalMaterial({
      color: opts.color ?? 0x5e1424, roughness: opts.roughness ?? 0.68, metalness: 0.0, side: THREE.DoubleSide,
      sheen: opts.sheen ?? 0.7, sheenRoughness: opts.sheenRoughness ?? 0.45, sheenColor: opts.sheenColor ?? new THREE.Color(0.5, 0.16, 0.2),
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCapeUv;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCapeUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vCapeUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec2 e = min(vCapeUv, 1.0 - vCapeUv);
            float hem = 1.0 - smoothstep(0.012, 0.03, min(e.x, e.y * 0.6));
            diffuseColor.rgb *= 1.0 - hem * 0.45;
            if (!gl_FrontFacing) diffuseColor.rgb *= 0.6;
          }`);
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // До первого кадра с кокеткой ткань схлопнута в точку (видимость каждый кадр ставит камера)
    geo.attributes.position.array.fill(0);
    // Плащ героя: своя сетка и ткань на экране (capefine.js), неровные складки, складки на скорости
    this.fine = !!opts.fine;
    if (this.fine) {
      this.surface = new CapeSurface(W, H, mat);
      this.mesh.geometry = this.surface.geo;
      this.mesh.material = this.surface.mat;
    }
    parent.add(this.mesh);
  }

  // Шаг точек поперёк в ряду y по выкройке, м
  rowStep(y) {
    if (y < YOKE - 1) return this.wTop / (W - 1);
    return this.w0 * (1 + (this.flare - 1) * Math.pow((y - (YOKE - 1)) / (H - YOKE), 1.3)) / (W - 1);
  }

  // Повесить заново (сцена переставила персонажа): со следующего кадра ткань висит от кокетки
  reset() { this.initialized = false; }

  // Выкройка: точка (x, y) на плоском крое, м. Нижний ряд кокетки — y = 0, книзу шире
  pattern(x, y, out) {
    const c = (W - 1) / 2;
    if (y < YOKE - 1) return out.set((x - c) / (W - 1) * this.wTop, this.gap * (YOKE - 1 - y), 0);
    const v = (y - (YOKE - 1)) / (H - YOKE);
    const rw = this.w0 * (1 + (this.flare - 1) * Math.pow(v, 1.3));
    return out.set((x - c) / (W - 1) * rw, -v * this.len, 0);
  }

  // Длины покоя по выкройке и начальное положение: висит от кокетки по тяжести складками
  init(g, back) {
    const Y = this.yNow, P = this.pos, Q = this.prev;
    const r0 = (YOKE - 1) * W * 3;
    const arc = (o) => { let s = 0; for (let x = 1; x < W; x++) s += Math.hypot(Y[o + x * 3] - Y[o + x * 3 - 3], Y[o + x * 3 + 1] - Y[o + x * 3 - 2], Y[o + x * 3 + 2] - Y[o + x * 3 - 1]); return s; };
    this.w0 = arc(r0);
    this.wTop = YOKE > 1 ? arc(0) : this.w0;
    let gap = 0;
    for (let x = 0; YOKE > 1 && x < W; x++) gap += Math.hypot(Y[x * 3] - Y[W * 3 + x * 3], Y[x * 3 + 1] - Y[W * 3 + x * 3 + 1], Y[x * 3 + 2] - Y[W * 3 + x * 3 + 2]) / W;
    this.gap = gap;
    this.len = this.length ?? 1.6;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let k = 0; k < this.ca.length; k++) {
      const ia = this.ca[k] / 3, ib = this.cb[k] / 3;
      this.pattern(ia % W, (ia / W) | 0, a);
      this.cr[k] = a.distanceTo(this.pattern(ib % W, (ib / W) | 0, b));
    }
    for (let k = F0; k < N; k++) {
      const x = k % W, y = (k / W) | 0;
      this.tr[k] = this.pattern(x, y, a).distanceTo(this.pattern(x, YOKE - 1, b)) * SLACK;
    }
    // Начальная форма: вниз по тяжести, поперёк — вдоль кокетки; ширина ткани собрана в пять складок
    // (глубина — чтобы длина по складкам совпала с кроем), иначе ткань раскрывается плоским шатром
    const down = g.lengthSq() > 0.25 ? g.clone().normalize() : back.clone().cross(_v.set(1, 0, 0)).normalize();
    const side = new THREE.Vector3(Y[r0 + (W - 1) * 3] - Y[r0], Y[r0 + (W - 1) * 3 + 1] - Y[r0 + 1], Y[r0 + (W - 1) * 3 + 2] - Y[r0 + 2]).normalize();
    for (let k = 0; k < F0 * 3; k++) P[k] = Q[k] = Y[k];
    for (let k = F0; k < N; k++) {
      const x = k % W, y = (k / W) | 0, i = k * 3;
      const v = (y - (YOKE - 1)) / (H - YOKE);
      this.pattern(x, y, a); this.pattern(x, YOKE - 1, b);
      // Висящий плащ — колоколом: у плеч узко, к подолу раскрывается (до 2,6 ширины плеч), плавно; лишняя ширина — в складках,
      // они глубже к подолу; подол волной, края к низу заворачиваются вперёд
      const rw = this.w0 * (1 + (this.flare - 1) * Math.pow(v, 1.3)), cm = Math.min(1, this.w0 * (1 + this.open * Math.pow(v, 1.4)) / rw);
      const lam = rw * cm / this.pleats, amp = lam / (2 * Math.PI) * Math.sqrt(2 * (1 / (cm * cm) - 1));
      // У нового плаща складки разной ширины: фаза идёт неровно, глубина — по ширине складки (длина ткани та же)
      const u1 = x / (W - 1), uw = this.fine ? u1 + 0.034 * Math.sin(6.283 * u1 + 0.8) + 0.021 * Math.sin(15.1 * u1 + 2.1) - 0.0245 - 0.018 : u1;
      const wide = this.fine ? 1 / (1 + 0.034 * 6.283 * Math.cos(6.283 * u1 + 0.8) + 0.021 * 15.1 * Math.cos(15.1 * u1 + 2.1)) : 1;
      const pp = uw * Math.PI * 2 * this.pleats, pleat = amp * wide * (1 - Math.cos(pp));
      const edge = Math.max(0, Math.abs(x / (W - 1) - 0.5) * 2 - 0.7) / 0.3;
      this.hang[k] = this.hang0[k] = a.x * cm;
      this.hangZ[k] = this.hangZ0[k] = 0.04 * v + 0.22 * v * v + pleat - 0.22 * edge * edge * v * v;
      this.hangY[k] = this.hangY0[k] = -a.y * 0.98 + 0.1 * v * v * v * Math.cos(pp);
      this.hangP[k] = pp;
      const o = r0 + x * 3;
      for (let c = 0; c < 3; c++) {
        const sc = c === 0 ? side.x : c === 1 ? side.y : side.z;
        const dc = c === 0 ? down.x : c === 1 ? down.y : down.z;
        const bc = c === 0 ? back.x : c === 1 ? back.y : back.z;
        P[i + c] = Q[i + c] = Y[o + c] + sc * (a.x * cm - b.x) + dc * -a.y * 0.97 + bc * (0.04 * v + pleat);
      }
    }
    this.yOld.set(Y);
    this.initialized = true;
  }

  // gravity — тяжесть и инерция (ускорение, м/с²), wind — поток воздуха относительно тела (м/с),
  // back — куда смотрит спина; всё в осях модели. yoke, spheres, caps, floorY заполнены моделью
  update(dt, gravity, wind, back) {
    const M = this.parent.matrixWorld;
    M.decompose(_o, _q, _s);
    _mr.copy(M).setPosition(0, 0, 0);
    _mi.copy(_mr).invert();
    // Кокетка и тело — в оси симуляции
    const Yl = this.yoke, Y = this.yNow;
    for (let k = 0; k < F0 * 3; k += 3) {
      _v.set(Yl[k], Yl[k + 1], Yl[k + 2]).applyMatrix4(_mr);
      Y[k] = _v.x; Y[k + 1] = _v.y; Y[k + 2] = _v.z;
    }
    if (!Number.isFinite(Y[0] + Y[F0 * 3 - 1])) return;
    const sc = (_s.x + _s.y + _s.z) / 3;
    const S = this.spheres, SS = this.sSph;
    let bx = 0, by = 0, bz = 0;
    for (let j = 0; j < this.nSph * 4; j += 4) {
      _v.set(S[j], S[j + 1], S[j + 2]).applyMatrix4(_mr);
      SS[j] = _v.x; SS[j + 1] = _v.y; SS[j + 2] = _v.z; SS[j + 3] = S[j + 3] * sc + THICK;
      bx += _v.x; by += _v.y; bz += _v.z;
    }
    // Граница торса: точки дальше неё со сферами не сверяем
    let br = 0;
    if (this.nSph) {
      bx /= this.nSph; by /= this.nSph; bz /= this.nSph;
      for (let j = 0; j < this.nSph * 4; j += 4) br = Math.max(br, Math.hypot(SS[j] - bx, SS[j + 1] - by, SS[j + 2] - bz) + SS[j + 3]);
    }
    const C = this.caps, SC = this.sCap;
    for (let j = 0; j < this.nCap * 7; j += 7) {
      _v.set(C[j], C[j + 1], C[j + 2]).applyMatrix4(_mr); SC[j] = _v.x; SC[j + 1] = _v.y; SC[j + 2] = _v.z;
      _v.set(C[j + 3], C[j + 4], C[j + 5]).applyMatrix4(_mr); SC[j + 3] = _v.x; SC[j + 4] = _v.y; SC[j + 5] = _v.z;
      SC[j + 6] = C[j + 6] * sc + THICK;
    }
    const g = _g.copy(gravity).applyQuaternion(_q);
    const air = _air.copy(wind).applyQuaternion(_q);
    const up = _up.set(0, 1, 0).applyQuaternion(_q);
    // Спина — поперёк оси тела: в гордой стойке грудь подана вперёд, и отвесно висящая ткань не «впереди»
    const bk = _bk.copy(back).applyQuaternion(_q);
    bk.addScaledVector(up, -bk.dot(up)).normalize();
    if (!Number.isFinite(g.x + g.y + g.z + air.x + air.y + air.z)) return;
    // Земля — горизонтальна (или по уклону), как бы ни был повёрнут персонаж: лёжа, в прыжке, в ударе
    let fnx = 0, fny = 0, fnz = 0, fd = -Infinity;
    if (this.floorY !== null) {
      const bl = Math.hypot(bk.x, bk.z) || 1, k = this.floorK;
      _v.set(-k * bk.x / bl, 1, -k * bk.z / bl).normalize();
      fnx = _v.x; fny = _v.y; fnz = _v.z;
      fd = this.floorY * fny;
    }
    this.outside(bk, up);

    const P = this.pos, Q = this.prev, Wm = this.w, NR = this.nrm;
    const airLen = air.length();
    const sub = this.camDist > FAR_CAM || airLen < DRAPE_AIR ? SUB_LITE : SUB;
    const h = Math.min(Math.max(dt, 0), 1 / 30) / sub;
    if (!this.initialized) { this.init(g, bk); this.q0.copy(_q); }
    // Центр кокетки — ось, вокруг которой тело уносит ткань при рывке
    _pc.set(0, 0, 0);
    for (let k = 0; k < F0 * 3; k += 3) _pc.x += Y[k], _pc.y += Y[k + 1], _pc.z += Y[k + 2];
    _pc.multiplyScalar(1 / F0);
    // Корпус повернулся быстрее MAX_TURN — лишнее ткань поворачивает вместе с ним
    _dq.copy(_q).multiply(this.q0.invert());
    this.q0.copy(_q);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_dq.w))), lim = MAX_TURN * h * sub;
    if (h > 0 && ang > lim) {
      _dq.slerp(_qI, lim / ang);
      for (const A of [P, Q]) for (let k = F0; k < N; k++) {
        const i = k * 3;
        _v.set(A[i] - _pc.x, A[i + 1] - _pc.y, A[i + 2] - _pc.z).applyQuaternion(_dq);
        A[i] = _v.x + _pc.x; A[i + 1] = _v.y + _pc.y; A[i + 2] = _v.z + _pc.z;
      }
    }
    if (!(h > 1e-6)) { this.yOld.set(Y); this.writeGeometry(); return; }
    // hold (0..1) — рывок с ударом: крепление за пару кадров уходит на метр и встаёт. Ткань уносим вместе с ним
    // и гасим размах — иначе она хлещет через голову и закрывает сам удар
    if (this.hold > 0) {
      const O = this.yOld, k = this.hold / F0, kv = 1 - 0.35 * this.hold;
      let mx = 0, my = 0, mz = 0;
      for (let i = 0; i < F0 * 3; i += 3) mx += Y[i] - O[i], my += Y[i + 1] - O[i + 1], mz += Y[i + 2] - O[i + 2];
      const m = [mx * k, my * k, mz * k];
      for (let i = F0 * 3; i < N * 3; i++) {
        P[i] += m[i % 3]; Q[i] += m[i % 3];
        Q[i] = P[i] + (Q[i] - P[i]) * kv;
      }
    }

    // Порывы бегут по потоку; поперёк — две оси
    const ad = airLen > 0.3 ? _ad.copy(air).divideScalar(airLen) : _ad.set(0, 0, 0);
    _e1.crossVectors(ad, up);
    if (_e1.lengthSq() < 1e-4) _e1.crossVectors(ad, bk);
    if (_e1.lengthSq() < 1e-4) _e1.set(1, 0, 0);
    _e1.normalize();
    _e2.crossVectors(_e1, ad);
    const gust = Math.min(GUST * airLen, GUST_MAX), wc = Math.min(WAVE_C, 0.7 * airLen), kw = Math.PI * 2 / WAVE_L;
    const idle = Math.max(0, 1 - airLen / 6);
    const bil = BILLOW * Math.min(1, airLen / BILLOW_ON) * Math.max(0, 1 - airLen / BILLOW_OFF);
    const iW1 = 1 / (W - 1), ivH = 1 / (H - YOKE);
    // Новый плащ на скорости: силы складок и волны — доли напора (см. FINE_*)
    const fk = this.fine ? Math.min(1, Math.max(0, (airLen - FINE_ON) / (FINE_FULL - FINE_ON))) : 0, press = AIR_N * airLen * airLen;
    const fPleat = FINE_PLEAT * press * fk, fWave = FINE_WAVE * press * fk;
    this.gather = FINE_GATHER * fk;
    this.pad = this.fine ? FINE_PAD : 0;

    const YO = this.yOld;
    const adx = ad.x, ady = ad.y, adz = ad.z, e1x = _e1.x, e1y = _e1.y, e1z = _e1.z, e2x = _e2.x, e2y = _e2.y, e2z = _e2.z;
    const airx = air.x, airy = air.y, airz = air.z, gx = g.x, gy = g.y, gz = g.z, bkx = bk.x, bky = bk.y, bkz = bk.z;
    const pcx = _pc.x, pcy = _pc.y, pcz = _pc.z, h2 = h * h, ih = 1 / h, gusty = gust > 0;
    // Ось поперёк плаща — по нижнему ряду кокетки, от левого края к правому
    const r0 = (YOKE - 1) * W * 3, rl0 = r0 + (W - 1) * 3;
    _v.set(Y[rl0] - Y[r0], Y[rl0 + 1] - Y[r0 + 1], Y[rl0 + 2] - Y[r0 + 2]).normalize();
    const sdx = _v.x, sdy = _v.y, sdz = _v.z;
    const mdx = (Y[rl0] + Y[r0]) / 2, mdy = (Y[rl0 + 1] + Y[r0 + 1]) / 2, mdz = (Y[rl0 + 2] + Y[r0 + 2]) / 2;
    this.drape = DRAPE * Math.min(1, Math.max(0, 1 - (airLen - DRAPE_CALM) / (DRAPE_AIR - DRAPE_CALM)));
    if (this.drape > 0) this.fold(bil / BILLOW);
    this.sd[0] = sdx; this.sd[1] = sdy; this.sd[2] = sdz; this.sd[3] = mdx; this.sd[4] = mdy; this.sd[5] = mdz;
    this.sd[6] = bk.x; this.sd[7] = bk.y; this.sd[8] = bk.z;
    _v.copy(g).addScaledVector(bk, -g.dot(bk));
    if (_v.lengthSq() < 0.25) _v.copy(up).negate();
    _v.normalize();
    this.sd[9] = _v.x; this.sd[10] = _v.y; this.sd[11] = _v.z;
    for (let s = 0; s < sub; s++) {
      this.t += h;
      const t = this.t, al = (s + 1) / sub;
      // Лёгкий ветерок, когда стоим: медленно меняет силу и направление
      const bs = idle * (0.7 + 0.5 * Math.sin(t * 0.63)), bxw = Math.sin(t * 0.11) * bs, bzw = Math.cos(t * 0.13) * bs;
      const wt = Math.PI * 2 * BILLOW_HZ * t, wt2 = wt * 1.618;
      for (let k = 0; k < F0 * 3; k++) P[k] = Q[k] = YO[k] + (Y[k] - YO[k]) * al;
      this.normals();
      for (let k = F0; k < N; k++) {
        const i = k * 3;
        const px = P[i], py = P[i + 1], pz = P[i + 2];
        let vx = (px - Q[i]) * DAMP, vy = (py - Q[i + 1]) * DAMP, vz = (pz - Q[i + 2]) * DAMP;
        // Поток относительно точки: встречный + порыв + ветерок − собственная скорость
        const lat = px * e1x + py * e1y + pz * e1z;
        let g1 = 0, g2 = 0;
        if (gusty) {
          const ph = kw * (px * adx + py * ady + pz * adz - wc * t);
          g1 = gust * (Math.sin(ph + 1.7 * lat) + 0.35 * Math.sin(2.1 * ph - 3.1 * lat + 0.6));
          g2 = gust * 0.8 * Math.sin(1.37 * ph - 2.3 * lat + 1.1);
        }
        if (idle > 0) g1 += idle * 0.35 * Math.sin(t * 1.9 + py * 3.1 + lat * 2.3);
        const rx = airx + e1x * g1 + e2x * g2 + bxw - vx * ih;
        const ry = airy + e1y * g1 + e2y * g2 - vy * ih;
        const rz = airz + e1z * g1 + e2z * g2 + bzw - vz * ih;
        const nx = NR[i], ny = NR[i + 1], nz = NR[i + 2];
        const vn = rx * nx + ry * ny + rz * nz;
        const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz;
        const rl = Math.hypot(rx, ry, rz);
        let ax = AIR_N * vn * Math.abs(vn) * nx + AIR_T * rl * tx;
        let ay = AIR_N * vn * Math.abs(vn) * ny + AIR_T * rl * ty;
        let az = AIR_N * vn * Math.abs(vn) * nz + AIR_T * rl * tz;
        const al2 = ax * ax + ay * ay + az * az;
        const wk = Wm[k] * (al2 > A_MAX * A_MAX ? A_MAX / Math.sqrt(al2) : 1);
        ax = ax * wk + gx; ay = ay * wk + gy; az = az * wk + gz;
        if (bil > 0) {
          // Гребни поперёк плаща: фаза по столбцу ткани, к подолу наклонена и сдвинута во времени — волна бежит вниз
          const xu = (k % W) * iW1 - 0.5, v = (((k / W) | 0) - (YOKE - 1)) * ivH;
          const ph = LOBES * Math.PI * 2 * xu + 3.2 * v - wt;
          const b = bil * v * v * Wm[k];
          const f = b * (Math.sin(ph) + 0.45 * Math.sin(2.3 * ph + 1.3 - wt2));
          // Края (крайняя пятая часть) — вперёд, вокруг ног
          const edge = Math.max(0, Math.abs(xu) * 2 - 0.8) * 5;
          const fb = f - b * EDGE_WRAP * edge * (1.2 + Math.sin(wt2 * 0.7 + 4 * v));
          const fs = b * 0.35 * Math.cos(ph);
          ax += bkx * fb + sdx * fs; ay += bky * fb + sdy * fs; az += bkz * fb + sdz * fs;
        }
        if (fk > 0) {
          // Продольные складки медленно блуждают поперёк, волна бежит по потоку к подолу и растёт к нему
          const x = k % W, v = (((k / W) | 0) - (YOKE - 1)) * ivH, up1 = x * iW1, r = Math.min(1, v * 3.2);
          const ph = this.hangP[k] + 0.7 * Math.sin(t * 0.9 + v * 2.3) + 0.5 * Math.sin(t * 1.7 + up1 * 5.0);
          const wv = kw * 0.8 * (px * adx + py * ady + pz * adz - wc * t);
          const ed = Math.abs(up1 * 2 - 1), f = fPleat * r * (1 - 0.75 * ed * ed * ed) * Math.cos(ph) + fWave * v * (0.35 + 0.65 * v) * (Math.sin(wv + 2.6 * up1) + 0.5 * Math.sin(1.83 * wv - 5.2 * up1 + 0.9));
          ax -= nx * f; ay -= ny * f; az -= nz * f;
        }
        // Впереди корпуса — мягко за спину
        const ahead = -((px - pcx) * bkx + (py - pcy) * bky + (pz - pcz) * bkz);
        if (ahead > 0) { const f = Math.min(ahead, 0.3) * BACK_PULL; ax += bkx * f; ay += bky * f; az += bkz * f; }
        Q[i] = px; Q[i + 1] = py; Q[i + 2] = pz;
        P[i] = px + vx + ax * h2;
        P[i + 1] = py + vy + ay * h2;
        P[i + 2] = pz + vz + az * h2;
      }
      for (let it = 0; it < ITER; it++) this.solve();
      this.collide(bx, by, bz, br, fnx, fny, fnz, fd, bkx, bky, bkz);
    }
    this.yOld.set(Y);
    // Самовосстановление: если ткань «сломалась» (NaN), вешаем заново
    if (!Number.isFinite(P[N * 3 - 2] + P[(F0 + W) * 3])) { this.initialized = false; return; }
    this.writeGeometry();
  }

  // Куда выходит ткань у каждой ноги и руки: назад поперёк её оси. Нога уходит назад — ткань ложится на неё сверху;
  // поднята вперёд (колено, ступня стоящей ноги) — там плаща нет, толкаем просто в ближайшую сторону
  outside(bk, up) {
    const SC = this.sCap, U = this.capU;
    const hb = _hb.copy(this.hipBack || bk);
    if (this.hipBack) hb.applyQuaternion(_q);
    const hu = _hu.copy(up).addScaledVector(hb, -up.dot(hb)).normalize();
    for (let k = 0; k < this.nCap; k++) {
      const j = k * 7, o = k * 9, arm = k >= 4 && k < 8;
      _u.set(SC[j + 3] - SC[j], SC[j + 4] - SC[j + 1], SC[j + 5] - SC[j + 2]);
      const len = _u.length() || 1e-6;
      _u.divideScalar(len);
      const base = arm ? bk : hb, d = _u.dot(base);
      _w.copy(base).addScaledVector(arm ? up : hu, Math.max(0, d) * 0.9);
      _w.addScaledVector(_u, -_w.dot(_u));
      const l = _w.length();
      this.capL[k] = len;
      this.capD[k] = d < -0.6 || l < 0.2 ? 0 : arm ? OUT_ARM : OUT_LEG;
      _w.divideScalar(l || 1);
      _s.crossVectors(_u, _w);
      U[o] = _u.x; U[o + 1] = _u.y; U[o + 2] = _u.z;
      U[o + 3] = _w.x; U[o + 4] = _w.y; U[o + 5] = _w.z;
      U[o + 6] = _s.x; U[o + 7] = _s.y; U[o + 8] = _s.z;
    }
  }

  // Складки к подолу живут: две большие волны поперёк медленно перекатываются (подол уходит то назад, то вперёд),
  // по подолу бежит волна вниз-вверх, ширина дышит. k — сила (0 — покойная форма)
  fold(k) {
    const t = this.t * Math.PI * 2 * BILLOW_HZ, HG = this.hang, HZ = this.hangZ, HY = this.hangY, PP = this.hangP;
    const breathe = 1 + 0.07 * k * Math.sin(t * 0.7);
    for (let n = F0; n < N; n++) {
      const v = (((n / W) | 0) - (YOKE - 1)) / (H - YOKE), v2 = v * v * k, pp = PP[n];
      HG[n] = this.hang0[n] * (1 + (breathe - 1) * v);
      HZ[n] = this.hangZ0[n] + 0.34 * v2 * Math.sin(pp / this.pleats * 2 + 2.4 * v - t);
      HY[n] = this.hangY0[n] + 0.16 * v2 * v * Math.sin(pp + 2.2 * v - t * 1.3);
    }
  }

  // Нормали ткани по соседям (для воздуха)
  normals(P = this.pos) {
    const NR = this.nrm;
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - 1) * W, y1 = Math.min(H - 1, y + 1) * W;
      for (let x = 0; x < W; x++) {
        const x0 = (y * W + Math.max(0, x - 1)) * 3, x1 = (y * W + Math.min(W - 1, x + 1)) * 3;
        const a = (y0 + x) * 3, b = (y1 + x) * 3;
        const ux = P[x1] - P[x0], uy = P[x1 + 1] - P[x0 + 1], uz = P[x1 + 2] - P[x0 + 2];
        const vx = P[b] - P[a], vy = P[b + 1] - P[a + 1], vz = P[b + 2] - P[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        const i = (y * W + x) * 3;
        NR[i] = nx / l; NR[i + 1] = ny / l; NR[i + 2] = nz / l;
      }
    }
  }

  solve() {
    // Доли поправки концов (обратная масса × жёсткость) посчитаны заранее: cwa, cwb
    const P = this.pos, CA = this.ca, CB = this.cb, CR = this.cr, WA = this.cwa, WB = this.cwb, n = CA.length;
    for (let k = 0; k < n; k++) {
      const a = CA[k], b = CB[k];
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
      const c = (d - CR[k]) / d, ca = c * WA[k], cb = c * WB[k];
      P[a] += dx * ca; P[a + 1] += dy * ca; P[a + 2] += dz * ca;
      P[b] -= dx * cb; P[b + 1] -= dy * cb; P[b + 2] -= dz * cb;
    }
    // Осадка: к форме висящего плаща — ширина, глубина складок и спад вниз по тяжести (одна ширина без формы
    // не годится: ткань сужается, повернувшись боком или задрав край)
    const dr = this.drape;
    if (dr > 0) {
      const HG = this.hang, HZ = this.hangZ, HY = this.hangY, [sx, sy, sz, mx, my, mz, bx, by, bz, ux, uy, uz] = this.sd;
      for (let k = F0; k < N; k++) {
        const i = k * 3;
        const dx = P[i] - mx, dy = P[i + 1] - my, dz = P[i + 2] - mz, wk = dr * this.w[k];
        const e = (HG[k] - (dx * sx + dy * sy + dz * sz)) * wk, f = (HZ[k] - (dx * bx + dy * by + dz * bz)) * wk;
        const d = (HY[k] - (dx * ux + dy * uy + dz * uz)) * wk;
        P[i] += sx * e + bx * f + ux * d; P[i + 1] += sy * e + by * f + uy * d; P[i + 2] += sz * e + bz * f + uz * d;
      }
    }
    // Новый плащ на скорости: ширина мягко собирается к середине — лишняя ткань уходит в продольные складки
    if (this.gather > 0) {
      const [sx, sy, sz, mx, my, mz, bx, by, bz] = this.sd, c = (W - 1) / 2, flat = FINE_FLAT * this.gather / FINE_GATHER;
      for (let y = YOKE; y < H; y++) {
        const v = (y - (YOKE - 1)) / (H - YOKE), i0 = y * W * 3;
        let mid = 0;
        for (let i = i0; i < i0 + W * 3; i += 3) mid += P[i] * bx + P[i + 1] * by + P[i + 2] * bz;
        mid /= W;
        for (let x = 0; x < W; x++) {
          const i = i0 + x * 3, ed = Math.abs(x - c) / c;
          const want = (x - c) / (W - 1) * this.w0 * (1 + FINE_OPEN * v), at = (P[i] - mx) * sx + (P[i + 1] - my) * sy + (P[i + 2] - mz) * sz;
          const e = (want - at) * this.gather, f = (mid - P[i] * bx - P[i + 1] * by - P[i + 2] * bz) * flat * (0.4 + 1.6 * ed * ed);
          P[i] += sx * e + bx * f; P[i + 1] += sy * e + by * f; P[i + 2] += sz * e + bz * f;
        }
      }
    }
    // Привязи: от нижнего ряда кокетки по своей колонке не дальше длины кроя
    const TR = this.tr, r0 = (YOKE - 1) * W;
    for (let k = F0; k < N; k++) {
      const i = k * 3, a = (r0 + k % W) * 3;
      const dx = P[i] - P[a], dy = P[i + 1] - P[a + 1], dz = P[i + 2] - P[a + 2];
      const d2 = dx * dx + dy * dy + dz * dz, L = TR[k];
      if (d2 > L * L) {
        const s = L / Math.sqrt(d2);
        P[i] = P[a] + dx * s; P[i + 1] = P[a + 1] + dy * s; P[i + 2] = P[a + 2] + dz * s;
      }
    }
  }

  // Ткань не проходит сквозь тело и ложится на землю; у тела — лёгкое трение
  collide(bx, by, bz, br, fnx, fny, fnz, fd, bkx, bky, bkz) {
    const P = this.pos, Q = this.prev, SS = this.sSph, SC = this.sCap, ns = this.nSph * 4, nc = this.nCap * 7;
    const U = this.capU, CL = this.capL, CD = this.capD;
    const br2 = br * br;
    for (let k = F0; k < N; k++) {
      const i = k * 3;
      let px = P[i], py = P[i + 1], pz = P[i + 2], hit = false;
      const ox = px - bx, oy = py - by, oz = pz - bz;
      if (ox * ox + oy * oy + oz * oz < br2) {
        for (let j = 0; j < ns; j += 4) {
          const dx = px - SS[j], dy = py - SS[j + 1], dz = pz - SS[j + 2], r = SS[j + 3];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= r * r || d2 < 1e-10) continue;
          // Перед сферой — выходит на спину, позади — в ближайшую сторону
          const b = dx * bkx + dy * bky + dz * bkz;
          if (b < 0) {
            const s = Math.min(OUT_MAX, Math.sqrt(Math.max(0, r * r - d2 + b * b)) - b);
            px += bkx * s; py += bky * s; pz += bkz * s;
          } else {
            const s = r / Math.sqrt(d2) - 1;
            px += dx * s; py += dy * s; pz += dz * s;
          }
          hit = true;
        }
      }
      for (let j = 0; j < nc; j += 7) {
        const ax = SC[j], ay = SC[j + 1], az = SC[j + 2], r = SC[j + 6];
        const abx = SC[j + 3] - ax, aby = SC[j + 4] - ay, abz = SC[j + 5] - az;
        const qx = px - ax, qy = py - ay, qz = pz - az, c = j / 7, D = CD[c];
        if (D > 0) {
          const o = c * 9, t = qx * U[o] + qy * U[o + 1] + qz * U[o + 2], L = CL[c];
          const e = t < 0 ? -t : t > L ? t - L : 0, R = r + OUT_PAD + (this.pad || 0), M = c < 4 || c > 7 ? R + OUT_SIDE : R;
          if (e >= M) continue;
          const l = qx * U[o + 6] + qy * U[o + 7] + qz * U[o + 8], q2 = l * l + e * e;
          if (q2 >= M * M) continue;
          const s = qx * U[o + 3] + qy * U[o + 4] + qz * U[o + 5];
          if (s < -D) continue;
          const need = (q2 < R * R ? Math.sqrt(R * R - q2) : (R - Math.sqrt(q2)) * OUT_SLOPE) - s;
          if (need <= 0) continue;
          const m = Math.min(need, OUT_MAX);
          px += U[o + 3] * m; py += U[o + 4] * m; pz += U[o + 5] * m; hit = true;
          continue;
        }
        const tt = Math.max(0, Math.min(1, (qx * abx + qy * aby + qz * abz) / (abx * abx + aby * aby + abz * abz + 1e-9)));
        const dx = qx - abx * tt, dy = qy - aby * tt, dz = qz - abz * tt;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r && d2 > 1e-10) {
          const s = r / Math.sqrt(d2) - 1;
          px += dx * s; py += dy * s; pz += dz * s; hit = true;
        }
      }
      if (hit) {
        const mx = px - P[i], my = py - P[i + 1], mz = pz - P[i + 2], ml = Math.sqrt(mx * mx + my * my + mz * mz);
        if (ml > OUT_VEL) { const q = 1 - OUT_VEL / ml; Q[i] += mx * q; Q[i + 1] += my * q; Q[i + 2] += mz * q; }
      }
      const fh = px * fnx + py * fny + pz * fnz - fd;
      if (fh < 0) {
        px -= fnx * fh; py -= fny * fh; pz -= fnz * fh;
        // трение о землю
        Q[i] += (px - Q[i]) * 0.5; Q[i + 1] += (py - Q[i + 1]) * 0.5; Q[i + 2] += (pz - Q[i + 2]) * 0.5;
      } else if (hit) {
        Q[i] += (px - Q[i]) * 0.15; Q[i + 1] += (py - Q[i + 1]) * 0.15; Q[i + 2] += (pz - Q[i + 2]) * 0.15;
      }
      this.touch[k] = Math.max(this.touch[k] * 0.9, hit || fh < 0 ? 1 : 0);
      P[i] = px; P[i + 1] = py; P[i + 2] = pz;
    }
  }

  // Что видно: на контакте соседние точки сетки толкает в разные стороны, и ткань выглядит рваной — разгладить
  smooth() {
    const P = this.pos, V = this.view, TC = this.touch;
    V.set(P);
    for (let y = YOKE; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, c = TC[k];
      if (c < 0.05) continue;
      const a = k * 3, l = (x > 0 ? k - 1 : k) * 3, r = (x < W - 1 ? k + 1 : k) * 3, u = (k - W) * 3, d = (y < H - 1 ? k + W : k) * 3, w = c * SMOOTH;
      for (let n = 0; n < 3; n++) V[a + n] += ((P[l + n] + P[r + n] + P[u + n] + P[d + n]) * 0.25 - P[a + n]) * w;
    }
    return V;
  }

  // Новый плащ: мелкая рябь поперёк края (точка вверх, точка вниз) — не складка, а дрожь сетки: вдоль ткани разглаживаем
  calm(V) {
    const T = this.tmp ??= new Float32Array(N * 3), S = W * 3;
    T.set(V);
    for (let i = F0 * 3; i < (N - W) * 3; i++) V[i] = T[i] * 0.5 + (T[i - S] + T[i + S]) * 0.25;
    return V;
  }

  // Из осей симуляции — в оси модели (сетка висит в группе модели)
  writeGeometry() {
    if (this.fine) { this.surface.write(this.calm(this.smooth()), _mi.elements, (y) => this.rowStep(y)); return; }
    const a = this.geo.attributes.position.array, an = this.geo.attributes.normal.array, P = this.smooth(), NR = this.nrm, e = _mi.elements;
    this.normals(P);
    // PlaneGeometry нумерует строки сверху вниз — как и наша сетка; её лицевая сторона — против наших нормалей
    for (let i = 0; i < N * 3; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      a[i] = e[0] * x + e[4] * y + e[8] * z;
      a[i + 1] = e[1] * x + e[5] * y + e[9] * z;
      a[i + 2] = e[2] * x + e[6] * y + e[10] * z;
      const nx = NR[i], ny = NR[i + 1], nz = NR[i + 2];
      const mx = e[0] * nx + e[4] * ny + e[8] * nz, my = e[1] * nx + e[5] * ny + e[9] * nz, mz = e[2] * nx + e[6] * ny + e[10] * nz;
      const l = -1 / (Math.hypot(mx, my, mz) || 1);
      an[i] = mx * l; an[i + 1] = my * l; an[i + 2] = mz * l;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}
