import * as THREE from 'three';

// Большой длинный плащ: ткань из сетки точек (Verlet) с ограничениями длины.
// Книзу плащ шире, чем у плеч, — поэтому сам ложится крупными складками.
// Симуляция идёт в локальных координатах персонажа, поэтому плащ остаётся
// стабильным даже на скорости в тысячи м/с: скорость полёта превращается
// во «встречный ветер», а гравитация поворачивается вместе с телом.

const W = 17, H = 30;     // точек по ширине и длине
const LENGTH = 2.05;      // длина от плеч, м (почти до земли)
const FLARE = 4.4;        // во сколько раз низ шире верха (расширяется в основном к подолу)
// «Память ширины»: каждая колонка мягко тянется к своему месту поперёк плаща —
// края не перекрещиваются, подол не скручивается, складки остаются живыми
const LATERAL_K = 6;      // 1/с²
const LATERAL_W = 0.72;   // доля полной ширины подола, к которой тянется ткань (остальное — складки)

const FWD_MAX = 4;        // м/с²: больше этого поток и инерция не тянут ткань вперёд, на грудь (поток при отбросе спиной — до 75)

const _tmp = new THREE.Vector3();
const _ext = new THREE.Vector3();
const _back = new THREE.Vector3(0, 0, -1);
const _bk = new THREE.Vector3();
const _ho = new THREE.Vector3();

export class Cape {
  // opts: { color, sheenColor } — цвет ткани (по умолчанию винный плащ героя);
  // flare, length — у плащей жителей Ксаррона свои (по умолчанию как у героя)
  constructor(parent, opts = {}) {
    this.parent = parent; // группа модели персонажа (локальная система координат)
    this.flare = opts.flare ?? FLARE;
    this.length = opts.length ?? LENGTH;
    const n = W * H;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.restLat = new Float32Array(n);   // место колонки поперёк плаща (от середины)
    this.t = 0;
    this.floorY = null;   // высота земли в локальных координатах (когда стоим)

    // Ограничения: соседи по горизонтали, вертикали, диагонали и через одну (жёсткость на изгиб)
    const cons = [];
    const add = (a, b) => cons.push(a, b, 0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x < W - 1) add(i, i + 1);
      if (y < H - 1) add(i, i + W);
      if (x < W - 1 && y < H - 1) { add(i, i + W + 1); add(i + 1, i + W); }
      if (y < H - 2) add(i, i + 2 * W);
      if (x < W - 2) add(i, i + 2);
    }
    // Связи в типизированных массивах: индексы (×3), длина покоя, «вес» концов
    const nc = cons.length / 3;
    this.ca = new Int32Array(nc); this.cb = new Int32Array(nc);
    this.cr = new Float32Array(nc); this.cw = new Float32Array(nc);
    for (let k = 0; k < nc; k++) {
      const a = cons[k * 3], b = cons[k * 3 + 1];
      this.ca[k] = a * 3; this.cb[k] = b * 3;
      // Верхний ряд закреплён: тогда двигаем только второй конец (вес 1), иначе пополам
      this.cw[k] = a < W ? 1 : b < W ? -1 : 0.5;
    }

    const geo = new THREE.PlaneGeometry(1, 1, W - 1, H - 1);
    this.geo = geo;
    // Тяжёлая красная ткань с отливом; изнутри темнее, по краю — тёмная кайма
    const mat = new THREE.MeshPhysicalMaterial({
      color: opts.color ?? 0x5e1424, roughness: 0.65, metalness: 0.0, side: THREE.DoubleSide,
      sheen: 0.7, sheenRoughness: 0.45, sheenColor: opts.sheenColor ?? new THREE.Color(0.5, 0.16, 0.2),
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
    parent.add(this.mesh);

    // Застёжки спрятаны: плащ крепится поверх плеч, крепления не видно
    const claspMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.35, metalness: 0.95 });
    this.clasps = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20).rotateX(Math.PI / 2), claspMat);
      m.castShadow = true;
      m.visible = false;
      parent.add(m);
      return m;
    });

    this.anchorL = new THREE.Vector3();
    this.anchorR = new THREE.Vector3();
    this.initialized = false;
    this.colliders = []; // [{ c: Vector3, r }] в локальных координатах
    this.capsules = [];  // [{ a: Vector3, b: Vector3, r }] — руки и ноги по костям
  }

  // Начальное положение: висит от плеч, книзу расширяется
  reset() {
    const mid = new THREE.Vector3().lerpVectors(this.anchorL, this.anchorR, 0.5);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const v = y / (H - 1), t = x / (W - 1);
      const flare = 1 + (this.flare - 1) * Math.pow(v, 1.35);
      const a = new THREE.Vector3().lerpVectors(this.anchorL, this.anchorR, t);
      this.restLat[i / 3] = (a.x - mid.x) * flare;
      this.pos[i] = this.prev[i] = mid.x + (a.x - mid.x) * flare;
      this.pos[i + 1] = this.prev[i + 1] = a.y - v * this.length;
      // Чуть выгнут назад — будто лежит на спине
      this.pos[i + 2] = this.prev[i + 2] = a.z - 0.05 - Math.sin(v * Math.PI) * 0.12;
    }
    // Длины покоя (широкий низ задаёт ширину ткани → складки)
    const P = this.pos;
    for (let k = 0; k < this.ca.length; k++) {
      const a = this.ca[k], b = this.cb[k];
      const dx = P[a] - P[b], dy = P[a + 1] - P[b + 1], dz = P[a + 2] - P[b + 2];
      this.cr[k] = Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    this.initialized = true;
  }

  // Тело повернулось на q (старая система → новая): ткань остаётся в мире, т.е. в локальных
  // координатах поворачивается обратно. pivot — точка вращения тела в этих координатах.
  applyFrameRotation(q, pivot) {
    if (!this.initialized) return;
    const P = this.pos, Q = this.prev, v = _tmp;
    for (let k = W; k < W * H; k++) {
      const i = k * 3;
      for (const A of [P, Q]) {
        v.set(A[i] - pivot.x, A[i + 1] - pivot.y, A[i + 2] - pivot.z).applyQuaternion(q);
        A[i] = v.x + pivot.x; A[i + 1] = v.y + pivot.y; A[i + 2] = v.z + pivot.z;
      }
    }
  }

  // anchorL/R — точки крепления на плечах (локально); gravity, wind — ускорения в локальных координатах;
  // back — куда смотрит спина (локально, по груди); hipBack, hipO — то же у таза и точка на его спине
  update(dt, anchorL, anchorR, gravity, wind, back = _back, hipBack = back, hipO = null) {
    this.anchorL.copy(anchorL);
    this.anchorR.copy(anchorR);
    if (!this.initialized) this.reset();
    if (!(dt > 1e-5) || !Number.isFinite(gravity.x + gravity.y + gravity.z + wind.x + wind.y + wind.z)) return;
    const steps = 2, h = Math.min(dt, 1 / 30) / steps;
    const P = this.pos, Q = this.prev;
    const windLen = wind.length();
    // Поток и инерция торможения почти не тянут ткань вперёд, на грудь: иначе, когда героя отбросило спиной,
    // плащ ложится ему на грудь. Тяжесть не трогаем: в полёте лицом к земле она прижимает плащ к спине и держит его парусом
    const ext = _ext.copy(wind);
    for (const b of [back, hipBack]) {
      const f = -ext.dot(b);
      if (f > FWD_MAX) ext.addScaledVector(b, f - FWD_MAX);
    }
    ext.add(gravity);
    // Направления «поперёк» потока — вдоль них ткань волнуется
    const wDir = windLen > 0.1 ? wind.clone().divideScalar(windLen) : new THREE.Vector3(0, 0, -1);
    const side = new THREE.Vector3(1, 0, 0).addScaledVector(wDir, -wDir.x).normalize();
    const lift = new THREE.Vector3().crossVectors(wDir, side).normalize();
    const flutterK = Math.min(1, windLen / 35);
    const midX = (anchorL.x + anchorR.x) / 2;
    // Плащ всегда за спиной: если ткань оказалась впереди плоскости плеч (резкий разворот),
    // её уводит назад — она огибает бока, а не застревает на груди. Плоскость повёрнута по телу:
    // у плеч — по груди, ниже поясницы — по тазу; когда корпус наклонён или изогнут, «за спиной» — за его спиной
    const my = (anchorL.y + anchorR.y) / 2, mz = (anchorL.z + anchorR.z) / 2;
    const ho = hipO || _ho.set(midX, my, mz);
    // ...и не задирается выше плеч, пока нет сильного потока
    const topY = (anchorL.y + anchorR.y) / 2 + 0.06, upK = 1 - flutterK;
    const latK = LATERAL_K * (1 - 0.75 * flutterK);
    // Без потока воздух гасит раскачку сильнее — ткань успокаивается, а не хлещет
    const damp = 0.988 - 0.008 * (1 - flutterK);

    for (let s = 0; s < steps; s++) {
      this.t += h;
      const t = this.t;
      // Лёгкий ветерок, когда стоим: медленно меняет силу и направление
      const breeze = (1 - flutterK) * (1.6 + 1.2 * Math.sin(t * 0.7) + 0.6 * Math.sin(t * 1.9));
      for (let y = 1; y < H; y++) {
        const v = y / (H - 1), hw = THREE.MathUtils.smoothstep(v, 0.1, 0.35);
        const bx = back.x + (hipBack.x - back.x) * hw, by = back.y + (hipBack.y - back.y) * hw, bz = back.z + (hipBack.z - back.z) * hw;
        const bl = Math.hypot(bx, by, bz) || 1;
        _bk.set(bx / bl, by / bl, bz / bl);
        const ox = midX + (ho.x - midX) * hw, oy = my + (ho.y - my) * hw, oz = mz + (ho.z - mz) * hw;
        for (let x = 0; x < W; x++) {
          const k = y * W + x, i = k * 3;
          const u = x / (W - 1) - 0.5;
          // Волны бегут от плеч к низу; к нижнему краю амплитуда растёт
          const freq = 6 + windLen * 0.015;
          const wave = Math.sin(t * freq - v * 9 + u * 2.5) + 0.55 * Math.sin(t * freq * 1.7 - v * 15 - u * 4.0);
          const amp = (flutterK * (4 + Math.min(windLen, 200) * 0.06) + breeze * 0.6) * (0.25 + v);
          const lat = (midX + this.restLat[k] * LATERAL_W - P[i]) * latK * (0.3 + 0.7 * v);
          // Впереди плоскости спины — тянет назад; ветерок тоже дует за спину
          const ahead = -((P[i] - ox) * _bk.x + (P[i + 1] - oy) * _bk.y + (P[i + 2] - oz) * _bk.z) + 0.02;
          const pb = breeze * 1.2 + (ahead > 0 ? ahead * 140 + 10 : 0);
          const fx = ext.x + side.x * wave * amp * 0.5 + lift.x * wave * amp + lat + _bk.x * pb;
          const over = P[i + 1] - topY;
          const fy = ext.y + side.y * wave * amp * 0.5 + lift.y * wave * amp - (over > 0 ? (over * 60 + 8) * upK : 0) + _bk.y * pb;
          const fz = ext.z + side.z * wave * amp * 0.5 + lift.z * wave * amp + _bk.z * pb;
          let vx = (P[i] - Q[i]) * damp, vy = (P[i + 1] - Q[i + 1]) * damp, vz = (P[i + 2] - Q[i + 2]) * damp;
          Q[i] = P[i]; Q[i + 1] = P[i + 1]; Q[i + 2] = P[i + 2];
          P[i] += vx + fx * h * h;
          P[i + 1] += vy + fy * h * h;
          P[i + 2] += vz + fz * h * h;
        }
      }
      // Верхний ряд закреплён на плечах
      for (let x = 0; x < W; x++) {
        const tt = x / (W - 1), i = x * 3;
        P[i] = Q[i] = anchorL.x + (anchorR.x - anchorL.x) * tt;
        P[i + 1] = Q[i + 1] = anchorL.y + (anchorR.y - anchorL.y) * tt;
        P[i + 2] = Q[i + 2] = anchorL.z + (anchorR.z - anchorL.z) * tt;
      }
      this.solve(6);
      this.collide();
    }
    // Самовосстановление: если ткань «сломалась» (NaN), начинаем заново
    if (!Number.isFinite(P[(W * H - 1) * 3 + 1])) { this.reset(); }

    // Застёжки на точках крепления, повёрнуты по направлению спины
    this.clasps[0].position.copy(anchorL).add(new THREE.Vector3(-0.03, 0, 0.02));
    this.clasps[1].position.copy(anchorR).add(new THREE.Vector3(0.03, 0, 0.02));
    this.writeGeometry();
  }

  solve(iterations) {
    const P = this.pos, CA = this.ca, CB = this.cb, CR = this.cr, CW = this.cw, n = CA.length;
    for (let it = 0; it < iterations; it++) {
      for (let k = 0; k < n; k++) {
        const a = CA[k], b = CB[k];
        const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
        const diff = (d - CR[k]) / d;
        const w = CW[k];
        // w = 1: двигаем только b; w = -1: только a; 0.5: оба поровну
        const ka = w === 1 ? 0 : w === -1 ? diff : diff * 0.5;
        const kb = w === -1 ? 0 : w === 1 ? diff : diff * 0.5;
        P[a] += dx * ka; P[a + 1] += dy * ka; P[a + 2] += dz * ka;
        P[b] -= dx * kb; P[b + 1] -= dy * kb; P[b + 2] -= dz * kb;
      }
    }
  }

  // Ткань не проходит сквозь тело и ложится на землю
  collide() {
    const P = this.pos;
    for (const { c, r } of this.colliders) {
      for (let k = W; k < W * H; k++) {
        const i = k * 3;
        const dx = P[i] - c.x, dy = P[i + 1] - c.y, dz = P[i + 2] - c.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r && d2 > 1e-8) {
          const d = Math.sqrt(d2), s = (r - d) / d;
          P[i] += dx * s; P[i + 1] += dy * s; P[i + 2] += dz * s;
        }
      }
    }
    // Капсулы (бедро, голень, плечо): ткань выталкивается от отрезка кости
    for (const { a, b, r } of this.capsules) {
      const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
      const L2 = abx * abx + aby * aby + abz * abz + 1e-9;
      for (let k = W; k < W * H; k++) {
        const i = k * 3;
        const px = P[i] - a.x, py = P[i + 1] - a.y, pz = P[i + 2] - a.z;
        const t = Math.max(0, Math.min(1, (px * abx + py * aby + pz * abz) / L2));
        const dx = px - abx * t, dy = py - aby * t, dz = pz - abz * t;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r && d2 > 1e-8) {
          const d = Math.sqrt(d2), s = (r - d) / d;
          P[i] += dx * s; P[i + 1] += dy * s; P[i + 2] += dz * s;
        }
      }
    }
    if (this.floorY !== null) {
      const Q = this.prev;
      for (let k = W; k < W * H; k++) {
        const i = k * 3;
        if (P[i + 1] < this.floorY) {
          P[i + 1] = this.floorY;
          // трение о землю
          P[i] = Q[i] + (P[i] - Q[i]) * 0.5;
          P[i + 2] = Q[i + 2] + (P[i + 2] - Q[i + 2]) * 0.5;
        }
      }
    }
  }

  writeGeometry() {
    const a = this.geo.attributes.position.array, P = this.pos;
    // PlaneGeometry нумерует строки сверху вниз — как и наша сетка
    for (let k = 0; k < W * H; k++) {
      a[k * 3] = P[k * 3]; a[k * 3 + 1] = P[k * 3 + 1]; a[k * 3 + 2] = P[k * 3 + 2];
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
