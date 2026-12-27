import { clamp, lerp, smoothstep } from '../utils.js';

// Походка бойца: от шага до бега. Опорная ступня стоит на земле ровно столько, сколько тело над ней идёт,
// поэтому ноги не едут по асфальту; таз переваливается с ноги на ногу, корпус скручивается навстречу, руки
// качаются от плеча, голова держится ровно. Всё — в росте героя (м, м/с); фаза 0 — левая пятка коснулась земли.
//   style: { lean — наклон корпуса, crouch — присед, stride — длина шага, width — ширина постановки ног, sway — перевал,
//            arms — сколько рук берёт походка (0 — остаются в стойке), wide — руки от тела, swing — размах, bend — локоть,
//            head — наклон головы, fist, trunk — сколько корпуса, limp — хромает на правую, heavy — вес шага }

const TAU = Math.PI * 2, LEG = 0.87, HIP = 0.97, UA = 0.29, FA = 0.26, SHY = 1.47, SHX = 0.2;
const cos = (u) => Math.cos(TAU * u), fr = (x) => x - Math.floor(x);
const PL = 0, SP = 6, CH = 9, NK = 12, AR = 15, AL = 22, LR = 29, LL = 37;
const st = { y: 0, z: 0, pitch: 0, on: 0 };

export const GAITS = {
  // Гронн: незачем спешить. Широкий тяжёлый шаг, плечи развёрнуты
  calm: { lean: -0.02, crouch: 0.0, stride: 1.06, width: 0.13, sway: 1.35, arms: 1, wide: 0.17, swing: 0.85, bend: 0.3, head: 0.06, fist: 0.5, trunk: 1, heavy: 1.3 },
  // Идёт убивать: корпус вперёд, подбородок вниз, кулаки сжаты
  stalk: { lean: 0.14, crouch: 0.03, stride: 1.08, width: 0.14, sway: 1.5, arms: 0.8, wide: 0.2, swing: 0.95, bend: 0.55, head: 0.1, fist: 1, trunk: 0.85, heavy: 1.5 },
  // Зверь: низко, вес впереди
  beast: { lean: 0.34, crouch: 0.09, stride: 1.12, width: 0.17, sway: 1.6, arms: 0.7, wide: 0.28, swing: 1.1, bend: 0.7, head: -0.12, fist: 0.7, trunk: 0.8, heavy: 1.7 },
  // Бежит, а правая рука держит героя
  grab: { lean: 0.2, crouch: 0.06, stride: 1.1, width: 0.16, sway: 1.4, arms: 0.8, armR: 0, wide: 0.24, swing: 1, bend: 0.7, head: -0.1, fist: 0.8, trunk: 0.5, heavy: 1.7 },
  // Герой бежит в удар: правый кулак отведён
  charge: { lean: 0.3, crouch: 0.05, stride: 1.05, width: 0.09, sway: 1, arms: 0.9, armR: 0, wide: 0.12, swing: 1.1, bend: 0.8, head: -0.16, fist: 1, trunk: 0.5, heavy: 1.1 },
  // В стойке: ноги идут, руки держат защиту
  guard: { lean: 0.08, crouch: 0.05, stride: 0.86, width: 0.15, sway: 0.8, arms: 0.12, wide: 0.1, swing: 0.4, bend: 0.8, head: 0, fist: 1, trunk: 0.35, heavy: 0.9 },
  // Герой
  hero: { lean: 0.0, crouch: 0.0, stride: 1.0, width: 0.075, sway: 0.9, arms: 1, wide: 0.08, swing: 1, bend: 0.3, head: 0.02, fist: 0.6, trunk: 1, heavy: 0.8 },
  // Избит, но идёт прямо: хромает, рука у рёбер остаётся за позой
  hurt: { lean: 0.05, crouch: 0.02, stride: 0.86, width: 0.11, sway: 1.5, arms: 0.75, wide: 0.1, swing: 0.6, bend: 0.4, head: 0.05, fist: 0.9, trunk: 0.9, limp: 0.55, heavy: 0.9 },
};

// Одна нога в фазе u: высота, вынос вперёд и наклон подошвы. T — сколько она стоит за телом
function foot(u, se, L, run, lift) {
  const T = L * se, off = lerp(-0.05, -0.08, run);
  if (u < se) {
    const k = u / se;
    st.on = 1;
    st.y = 0;
    st.z = T * (0.5 - k) + off;
    // Пятка → вся ступня → подъём на носок
    st.pitch = -0.3 * (1 - run) * (1 - smoothstep(0, 0.13, k)) + lerp(0.8, 1.0, run) * smoothstep(lerp(0.52, 0.42, run), 1.02, k) ** 1.3;
  } else {
    const s = (u - se) / (1 - se), e = s * s * (3 - 2 * s), m = lerp(e, s, 0.25);
    st.on = 0;
    // Нога проносится чуть дальше места и подаётся назад: ставится, а не втыкается
    st.z = T * (m - 0.5) + off + Math.sin(Math.PI * s) * s * lerp(0.05, 0.12, run);
    st.y = lift * Math.sin(Math.PI * Math.pow(s, lerp(0.8, 0.62, run)));
    st.pitch = lerp(0.8, 1.25, run) * (1 - smoothstep(lerp(0, 0.2, run), lerp(0.5, 0.75, run), s)) - 0.3 * (1 - run) * smoothstep(0.5, 0.9, s);
  }
  return st;
}

const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); };

// out — поза (rig.js), phase — фаза шага, v — скорость, adv — пройдено за кадр, way — куда идёт относительно корпуса.
// Возвращает новую фазу
export function gaitPose(out, phase, v, adv, way, S, time) {
  const O = out.v, W = out.w, run = smoothstep(2.3, 3.9, v), side = Math.abs(Math.sin(way)), backw = Math.cos(way) < -0.1 ? 1 : 0;
  const L = Math.max(0.5, lerp(0.72 + 0.5 * v, 1.25 + 0.37 * v, run) * S.stride * (1 - 0.42 * side - 0.22 * backw));
  phase = fr(phase + adv / L);
  const limp = S.limp || 0, ph = fr(phase + limp * 0.09 * Math.sin(TAU * phase));
  const se = Math.min(lerp(0.62, 0.38, run), 1.06 / L), amp = clamp(v / 1.3, 0.35, 1), sw = S.sway;
  const uL = ph, uR = fr(ph + 0.5), sn = Math.sin(way), cs = Math.cos(way);
  const lean = S.lean + 0.02 * v * (1 - run) * (cs > 0 ? 1 : -0.5) + run * clamp(0.13 + 0.028 * v, 0, 0.42) * Math.max(cs, -0.3);

  // Таз: вес на опорной ноге
  const px = 0.036 * sw * amp * (1 - 0.6 * run) * cos(ph - 0.3), yaw = -0.13 * amp * cos(ph) * (1 - 0.5 * side), roll = 0.062 * sw * amp * (1 - 0.4 * run) * cos(ph - 0.24);
  let py = -0.012 - S.crouch;
  for (const [i, u, x, s] of [[LL, uL, 1, 1], [LR, uR, -1, 0]]) {
    const lim = s ? 0 : limp, f = foot(u, se, L * (1 - 0.18 * lim), run, lerp(0.05, 0.27, run) * (1 - 0.6 * lim) + 0.012 * S.heavy);
    const wd = lerp(S.width, S.width * 0.6, run);
    O[i] = x * wd + sn * f.z; O[i + 1] = f.y; O[i + 2] = cs * f.z;
    O[i + 3] = x * 0.22; O[i + 4] = 0; O[i + 5] = 1;
    O[i + 6] = backw ? Math.max(0, f.pitch) * 0.6 : f.pitch;
    O[i + 7] = lerp(0.2, 0.06, run) + (S.width - 0.075) * 1.5;
    if (f.on && !run) {
      // Насколько высоко таз может быть над этой ногой: он идёт по дуге, как перевёрнутый маятник
      const pt = Math.max(0, f.pitch), az = Math.hypot(O[i] - x * 0.1 - px, f.z + (pt > 0 ? 0.17 * (1 - Math.cos(pt)) + 0.1 * Math.sin(pt) : 0)), ay = 0.1 * Math.cos(pt) + 0.17 * Math.sin(pt);
      py = smin(py, ay + Math.sqrt(Math.max(0.2, (LEG * 0.988) ** 2 - az * az)) - HIP, 0.02);
    }
  }
  // Бег: провал на опоре, полёт между шагами
  const bounce = -0.055 - 0.05 * Math.cos(TAU * 2 * (ph - se / 2)) - S.crouch - 0.012 * v * 0.4;
  py = lerp(py, bounce, run) - 0.022 * S.heavy * amp * Math.exp(-(((fr(ph * 2) - 0.12) / 0.09) ** 2)) - limp * 0.045 * Math.max(0, cos(ph - 0.78));
  O[0] = py; O[1] = px; O[2] = lerp(0.0, 0.03, run);
  O[PL + 3] = lean * 0.35; O[PL + 4] = yaw; O[PL + 5] = roll;
  // Корпус скручивается навстречу тазу
  const tw = 1 + 0.35 * run;
  O[SP] = lean * 0.4; O[SP + 1] = -yaw * 0.85 * tw; O[SP + 2] = -roll * 0.75 - limp * 0.06;
  O[CH] = lean * 0.3 - 0.04 + 0.018 * amp * Math.cos(TAU * 2 * (ph - 0.05)); O[CH + 1] = -yaw * 1.05 * tw; O[CH + 2] = -roll * 0.35;
  // Голова ровно: смотрит туда, куда идёт
  O[NK] = -lean * 0.95 + 0.03 + S.head - 0.012 * Math.cos(TAU * 2 * (ph - 0.12)); O[NK + 1] = yaw * 0.95 * tw; O[NK + 2] = roll * 0.15 + limp * 0.04;

  // Руки: маятник от плеча, локоть догоняет
  const shy = SHY + py - 0.5 * (1 - Math.cos(lean)), shz = 0.5 * Math.sin(lean);
  for (const [i, x, u] of [[AL, 1, ph], [AR, -1, ph + 0.5]]) {
    const c = -cos(u - 0.045), c2 = -cos(u - 0.09), th = lerp(0.04 + 0.33 * c * amp, -0.16 + 0.84 * c, run) * S.swing + shz * 0.2;
    const el = lerp(S.bend + 0.2 * Math.max(0, c2) * amp, 1.55 + 0.25 * c2, run);
    const ez = shz - x * Math.sin(-yaw * tw) * 0.18 * 0 + UA * Math.sin(th), ey = shy - UA * Math.cos(th);
    O[i] = x * (SHX + S.wide * lerp(1, 0.65, run) - 0.05 * run * Math.max(0, c)) + px * 0.5;
    O[i + 1] = ey - FA * Math.cos(th + el);
    O[i + 2] = ez + FA * Math.sin(th + el) + 0.02;
    O[i + 3] = x * (0.55 + S.wide); O[i + 4] = -0.25; O[i + 5] = -1;
    O[i + 6] = S.fist;
  }
  W[0] = W[1] = W[2] = W[3] = S.trunk;
  for (const [c, a] of [[4, S.armR ?? S.arms], [5, S.armL ?? S.arms]]) W[c] = lerp(a, Math.max(a, 0.85), run * (a > 0.2 ? 1 : 0));
  W[6] = W[7] = 1;
  void time;
  return phase;
}
