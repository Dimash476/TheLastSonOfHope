import * as THREE from 'three';
import { smoothstep, lerp, clamp } from '../utils.js';
import { loadSkinnedHero, boneShortName } from './skinned.js';
import { Cape, CAPE_W, YOKE } from './cape.js';

// Процедурная модель героя (собственный образ) + процедурная анимация.
// Модель смотрит вдоль +Z, ступни в начале координат. Правая сторона персонажа — это -X.

const JOINTS = ['pelvis', 'spine', 'chest', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ankL', 'hipR', 'knR', 'ankR'];

const POSE = {
  // Гордая стойка: грудь вперёд, подбородок приподнят, ноги чуть шире плеч
  stand: {
    spine: [-0.03, 0, 0], chest: [-0.07, 0, 0], neck: [0.05, 0, 0],
    shL: [0.04, 0, 0.16], shR: [0.04, 0, -0.16], elL: [-0.18, 0, 0], elR: [-0.18, 0, 0],
    hipL: [0, 0, 0.07], hipR: [0, 0, -0.07], ankL: [0, 0, -0.07], ankR: [0, 0, 0.07],
  },
  // Парение: грудь раскрыта, руки слегка в стороны, одно колено согнуто, носки вниз
  hover: {
    spine: [0.02, 0, 0], chest: [-0.08, 0, 0], neck: [0.02, 0, 0],
    shL: [-0.05, 0, 0.42], shR: [-0.05, 0, -0.42], elL: [-0.4, 0, 0], elR: [-0.4, 0, 0],
    hipL: [-0.55, 0, 0.06], knL: [1.05, 0, 0], ankL: [0.6, 0, 0],
    hipR: [-0.08, 0, -0.05], knR: [0.22, 0, 0], ankR: [0.65, 0, 0],
  },
  // Полёт: руки свободно вдоль тела, ноги вместе, носки вытянуты.
  // На ускорениях обе руки уходят вперёд (см. animate, p.boost)
  fly: {
    spine: [-0.06, 0, 0], chest: [-0.08, 0, 0], neck: [-0.8, 0, 0],
    shR: [0.34, 0.12, -0.1], elR: [-0.22, 0, 0],
    shL: [0.34, -0.12, 0.1], elL: [-0.22, 0, 0],
    hipL: [0.04, 0, 0.015], knL: [0.08, 0, 0], ankL: [1.05, 0, 0],
    hipR: [-0.04, 0, -0.015], knR: [0.32, 0, 0], ankR: [1.0, 0, 0],
  },
  // Падение с уступа: руки в стороны для равновесия, ноги готовятся к приземлению
  fall: {
    spine: [0.06, 0, 0], chest: [-0.04, 0, 0], neck: [0.12, 0, 0],
    shL: [-0.55, 0, 0.85], shR: [-0.45, 0, -0.8], elL: [-0.45, 0, 0], elR: [-0.5, 0, 0],
    hipL: [-0.55, 0, 0.1], knL: [0.85, 0, 0], ankL: [0.15, 0, 0],
    hipR: [-0.2, 0, -0.08], knR: [0.5, 0, 0], ankR: [0.3, 0, 0],
  },
  // Стойка «руки на поясе» после нескольких секунд покоя
  hips: {
    shL: [0.62, -0.38, 0.62], elL: [-1.6, 0, 0],
    shR: [0.62, 0.38, -0.62], elR: [-1.6, 0, 0],
  },
  // Приземление на одно колено, кулак упирается в землю
  land: {
    pelvis: [0, 0, 0], spine: [0.55, 0, 0], chest: [0.2, 0, 0], neck: [-0.55, 0, 0],
    hipL: [-1.55, 0, 0.15], knL: [1.65, 0, 0], ankL: [-0.1, 0, 0],
    hipR: [0.25, 0, -0.1], knR: [1.95, 0, 0], ankR: [0.9, 0, 0],
    shR: [-0.55, 0, -0.15], elR: [-0.15, 0, 0],
    shL: [0.35, 0, 0.75], elL: [-0.5, 0, 0],
  },
  // Воздушное торможение: корпус назад, руки и ноги вперёд
  brake: {
    spine: [-0.35, 0, 0], neck: [0.25, 0, 0],
    shL: [-1.1, 0, 0.9], shR: [-1.1, 0, -0.9], elL: [-0.35, 0, 0], elR: [-0.35, 0, 0],
    hipL: [-0.9, 0, 0.15], knL: [0.5, 0, 0], ankL: [0.3, 0, 0],
    hipR: [-0.7, 0, -0.15], knR: [0.6, 0, 0], ankR: [0.3, 0, 0],
  },
  // Блок: предплечья скрещены перед лицом, корпус собран
  guard: {
    spine: [0.14, 0, 0], chest: [0.08, 0, 0], neck: [0.14, 0, 0],
    shL: [-1.15, -0.5, 0.2], elL: [-2.0, 0, 0],
    shR: [-1.15, 0.5, -0.2], elR: [-2.0, 0, 0],
    hipL: [-0.25, 0, 0.08], knL: [0.45, 0, 0], hipR: [-0.1, 0, -0.08], knR: [0.3, 0, 0],
  },
  // Отброшен ударом: корпус сложен, руки и ноги отстают от тела
  knock: {
    spine: [0.5, 0, 0], chest: [0.32, 0, 0], neck: [0.42, 0, 0],
    shL: [-1.3, 0, 0.55], shR: [-1.05, 0, -0.7], elL: [-0.45, 0, 0], elR: [-0.8, 0, 0],
    hipL: [-1.05, 0, 0.16], knL: [0.75, 0, 0], ankL: [0.6, 0, 0],
    hipR: [-0.75, 0, -0.14], knR: [0.35, 0, 0], ankR: [0.6, 0, 0],
  },
  // Лежит без сил: руки раскинуты, ноги расслаблены
  downed: {
    spine: [0.04, 0, 0.06], neck: [-0.1, 0.5, 0],
    shL: [0.1, 0, 1.15], shR: [0.1, 0, -0.85], elL: [-0.5, 0, 0], elR: [-0.25, 0, 0],
    hipL: [0, 0, 0.2], knL: [0.2, 0, 0], ankL: [0.75, 0, 0],
    hipR: [-0.25, 0, -0.16], knR: [0.5, 0, 0], ankR: [0.75, 0, 0],
  },
  // Приподнялся на правом локте: корпус откинут, левая рука прижата к груди, ноги лежат
  prop: {
    spine: [0.26, 0, 0], chest: [0.1, 0, 0], neck: [0.4, 0, 0],
    shR: [0.75, 0, -0.35], elR: [-0.25, 0, 0],
    shL: [-0.2, -0.9, 0.25], elL: [-1.7, 0, 0],
    hipL: [-0.55, 0, 0.16], knL: [0.2, 0, 0], ankL: [0.6, 0, 0],
    hipR: [-1.0, 0, -0.12], knR: [1.15, 0, 0], ankR: [0.35, 0, 0],
  },
  // Луч давит в грудь: корпус выгнут назад, голова запрокинута, руки отброшены назад и в стороны, одна нога упирается
  pierced: {
    spine: [-0.38, 0, 0], chest: [-0.28, 0, 0], neck: [-0.55, 0, 0],
    shL: [0.55, 0, 1.2], elL: [-0.35, 0, 0], shR: [0.65, 0, -1.05], elR: [-0.5, 0, 0],
    hipL: [-0.45, 0, 0.12], knL: [0.7, 0, 0], ankL: [0.4, 0, 0],
    hipR: [0.2, 0, -0.1], knR: [0.35, 0, 0], ankR: [0.5, 0, 0],
  },
  // Удар задом: присед, корпус вперёд, зад отставлен назад, руки в стороны для равновесия, голова повёрнута через плечо
  butt: {
    spine: [0.75, 0, 0], chest: [0.25, 0, 0], neck: [-0.55, 0.9, 0],
    shL: [0.7, 0, 1.0], elL: [-0.6, 0, 0], shR: [0.7, 0, -1.0], elR: [-0.6, 0, 0],
    hipL: [-1.15, 0, 0.25], knL: [1.1, 0, 0], ankL: [0.15, 0, 0],
    hipR: [-1.15, 0, -0.25], knR: [1.1, 0, 0], ankR: [0.15, 0, 0],
  },
  // Его несут двое: руки закинуты им на плечи, корпус обвис, но голову он держит, ноги болтаются (финал Вторжения)
  carried: {
    spine: [0.3, 0, 0], chest: [0.15, 0, 0], neck: [-0.2, 0, 0],
    shL: [-0.15, 0, 1.45], elL: [-0.35, 0, 0], shR: [-0.15, 0, -1.45], elR: [-0.35, 0, 0],
    hipL: [-0.15, 0, 0.06], knL: [0.55, 0, 0], ankL: [0.8, 0, 0],
    hipR: [-0.3, 0, -0.06], knR: [0.75, 0, 0], ankR: [0.8, 0, 0],
  },
  // Несёт товарища, стоя слева от него: правая рука у него под мышкой, левая свободна
  bearL: {
    spine: [0.08, 0, 0], neck: [0.1, 0, 0],
    shR: [-0.25, 0, -1.35], elR: [-0.5, 0, 0], shL: [0.15, 0, 0.3], elL: [-0.3, 0, 0],
    hipL: [-0.15, 0, 0.05], knL: [0.35, 0, 0], ankL: [0.5, 0, 0],
    hipR: [-0.25, 0, -0.05], knR: [0.5, 0, 0], ankR: [0.5, 0, 0],
  },
  bearR: {
    spine: [0.08, 0, 0], neck: [0.1, 0, 0],
    shL: [-0.25, 0, 1.35], elL: [-0.5, 0, 0], shR: [0.15, 0, -0.3], elR: [-0.3, 0, 0],
    hipL: [-0.25, 0, 0.05], knL: [0.5, 0, 0], ankL: [0.5, 0, 0],
    hipR: [-0.15, 0, -0.05], knR: [0.35, 0, 0], ankR: [0.5, 0, 0],
  },
  slam: {
    spine: [0.3, 0, 0], neck: [0.2, 0, 0],
    shL: [-2.7, 0, 0.25], shR: [-2.7, 0, -0.25], elL: [-0.5, 0, 0], elR: [-0.5, 0, 0],
    hipL: [-1.3, 0, 0.1], knL: [1.9, 0, 0], ankL: [0.4, 0, 0],
    hipR: [-1.1, 0, -0.1], knR: [1.7, 0, 0], ankR: [0.4, 0, 0],
  },
};

// Удар всем телом, как в кино. Замах: таз и плечи скручены от цели, кулак у уха, вторая рука тянется к цели.
// Проход: таз, корпус, плечо и рука разворачиваются. Навылет: корпус перекручивает, кулак идёт дальше.
// Заданы для правой руки, для левой зеркалятся
const BLOW_R = {
  coil: {
    pelvis: [0.04, -0.22, 0], spine: [-0.2, -0.38, 0.06], chest: [-0.12, -0.3, 0.04], neck: [0.08, 0.72, 0],
    shR: [1.36, 0, -0.78], elR: [-2.75, 0, 0],
    shL: [-1.0, 0, 0.85], elL: [-0.45, 0, 0],
    hipR: [0.55, 0, -0.1], knR: [1.45, 0, 0], ankR: [0.95, 0, 0],
    hipL: [-1.05, 0, 0.1], knL: [1.2, 0, 0], ankL: [0.6, 0, 0],
  },
  // Рука отсчитывается от скрученной груди: её разворот и наклон погашены в плече, кулак идёт точно в цель
  drive: {
    pelvis: [0.08, 0.22, 0], spine: [0.22, 0.36, -0.04], chest: [0.1, 0.3, -0.03], neck: [-0.3, -0.7, 0],
    shR: [-2.0, 0, -0.8], elR: [-0.04, 0, 0],
    shL: [0.85, 0, 0.35], elL: [-1.75, 0, 0],
    hipR: [-0.6, 0, -0.06], knR: [0.55, 0, 0], ankR: [0.7, 0, 0],
    hipL: [0.5, 0, 0.1], knL: [0.95, 0, 0], ankL: [0.95, 0, 0],
  },
  through: {
    pelvis: [0.12, 0.3, 0], spine: [0.3, 0.5, -0.06], chest: [0.16, 0.4, -0.04], neck: [-0.38, -0.9, 0],
    shR: [-2.0, 0, -1.05], elR: [-0.18, 0, 0],
    shL: [1.0, 0, 0.5], elL: [-1.35, 0, 0],
    hipR: [-0.8, 0, -0.04], knR: [0.85, 0, 0], ankR: [0.75, 0, 0],
    hipL: [0.62, 0, 0.12], knL: [0.75, 0, 0], ankL: [1.0, 0, 0],
  },
};

function mirrorPose(pose) {
  const out = {};
  for (const n in pose) {
    const last = n[n.length - 1], name = last === 'L' ? n.slice(0, -1) + 'R' : last === 'R' ? n.slice(0, -1) + 'L' : n;
    out[name] = [pose[n][0], -pose[n][1], -pose[n][2]];
  }
  return out;
}

// Ноги у всех ударов одни: толчок и вынос бедра. Различаются корпус и руки
const legsOf = (p) => ({ hipR: p.hipR, knR: p.knR, ankR: p.ankR, hipL: p.hipL, knL: p.knL, ankL: p.ankL });
const withLegs = (set) => ({
  coil: { ...legsOf(BLOW_R.coil), ...set.coil },
  drive: { ...legsOf(BLOW_R.drive), ...set.drive },
  through: { ...legsOf(BLOW_R.through), ...set.through },
});

const BLOW_KINDS = {
  straight: BLOW_R,
  // Одним кадром (чистая ЛКМ по генералу), как на видео автора: на замахе герой развёрнут боком, кулак у груди,
  // локоть отведён назад, вторая рука тянется к цели. Удар от корпуса: грудь разворачивается, локоть идёт вперёд,
  // рука выпрямляется прямо в цель, вторая уходит к груди. Камера стоит со стороны бьющей руки (chain.js)
  film: {
    coil: {
      ...BLOW_R.coil, pelvis: [0.04, -0.3, 0], spine: [-0.08, -0.45, 0.06], chest: [-0.04, -0.42, 0.04], neck: [0.08, 1.05, 0],
      shR: [0.45, 0, -0.2], elR: [-2.45, 0, 0],
      shL: [-1.25, 0, 0.9], elL: [-0.3, 0, 0],
    },
    drive: { ...BLOW_R.drive, shR: [-2.0, 0, -0.4] },
    through: { ...BLOW_R.through, shR: [-2.05, 0, -0.5], elR: [-0.1, 0, 0] },
  },
  // Супер-удар (ПКМ): замах на всё тело — корпус отклонён назад и скручен, кулак заведён далеко за плечо,
  // вторая рука прямая и целится, ноги собраны для толчка. Удар: бросок всем телом вперёд, ноги вытянуты назад, как в полёте,
  // вторая рука рвётся назад. Навылет корпус перекручивает дальше за кулаком
  super: {
    coil: {
      pelvis: [0, -0.34, 0], spine: [-0.22, -0.5, 0.08], chest: [-0.12, -0.42, 0.06], neck: [0.16, 1.05, 0],
      shR: [1.75, 0, -0.6], elR: [-2.3, 0, 0],
      shL: [-1.5, 0, 0.4], elL: [-0.15, 0, 0],
      hipR: [0.45, 0, -0.1], knR: [1.5, 0, 0], ankR: [0.9, 0, 0],
      hipL: [-1.1, 0, 0.1], knL: [1.35, 0, 0], ankL: [0.6, 0, 0],
    },
    drive: {
      pelvis: [0.1, 0.22, 0], spine: [0.34, 0.36, -0.04], chest: [0.16, 0.3, -0.03], neck: [-0.4, -0.7, 0],
      shR: [-2.05, 0, -0.8], elR: [-0.02, 0, 0],
      shL: [1.15, 0, 0.6], elL: [-1.1, 0, 0],
      hipR: [0.35, 0, -0.06], knR: [0.2, 0, 0], ankR: [0.9, 0, 0],
      hipL: [0.15, 0, 0.1], knL: [0.45, 0, 0], ankL: [0.95, 0, 0],
    },
    through: {
      pelvis: [0.16, 0.5, 0], spine: [0.42, 0.7, -0.08], chest: [0.22, 0.6, -0.05], neck: [-0.45, -1.15, 0],
      shR: [-2.0, 0, -1.2], elR: [-0.1, 0, 0],
      shL: [1.25, 0, 0.7], elL: [-0.95, 0, 0],
      hipR: [0.45, 0, -0.04], knR: [0.3, 0, 0], ankR: [0.9, 0, 0],
      hipL: [0.28, 0, 0.12], knL: [0.55, 0, 0], ankL: [1.0, 0, 0],
    },
  },
  // Прямой по десантнику: на замахе вторая рука в защите у груди, а не тянется к цели.
  // Иначе за спиной героя одна рука выходит вперёд дважды подряд: своим ударом и замахом следующего
  guarded: { ...BLOW_R, coil: { ...BLOW_R.coil, shL: [0.95, 0, 0.45], elL: [-2.3, 0, 0] } },
  // Боковой: локоть в стороне, предплечье поперёк корпуса, вся сила в развороте груди
  hook: withLegs({
    coil: {
      pelvis: [0.04, -0.3, 0], spine: [-0.1, -0.5, 0.06], chest: [-0.05, -0.35, 0.04], neck: [0.05, 0.95, 0],
      shR: [0.2, 0, -1.25], elR: [-1.9, 0, 0],
      shL: [-1.1, 0, 0.6], elL: [-1.7, 0, 0],
    },
    drive: {
      pelvis: [0.08, 0.35, -0.04], spine: [0.18, 0.5, -0.12], chest: [0.06, 0.4, -0.06], neck: [-0.2, -1.0, 0],
      shR: [0, 0, -1.57], elR: [-1.75, 0, 0],
      shL: [0.8, 0, 0.45], elL: [-1.9, 0, 0],
    },
    through: {
      pelvis: [0.1, 0.55, -0.04], spine: [0.22, 0.7, -0.12], chest: [0.1, 0.55, -0.06], neck: [-0.25, -1.25, 0],
      shR: [0.1, 0, -1.45], elR: [-1.7, 0, 0],
      shL: [1.0, 0, 0.5], elL: [-1.6, 0, 0],
    },
  }),
  // С разворота: корпус делает оборот (см. blowYaw), рука в сторону приходит тыльной стороной кулака
  back: withLegs({
    coil: {
      pelvis: [0.04, 0, 0], spine: [-0.05, -0.2, 0], chest: [-0.05, -0.15, 0], neck: [0.05, -0.9, 0],
      shR: [0.3, 0, -0.9], elR: [-1.4, 0, 0],
      shL: [0.2, 0, 0.5], elL: [-1.9, 0, 0],
    },
    drive: {
      pelvis: [0.05, -0.15, 0], spine: [0.08, -0.25, -0.05], chest: [0.03, -0.2, -0.04], neck: [-0.05, -1.2, 0],
      shR: [0, 0, -1.5], elR: [-0.25, 0, 0],
      shL: [0.5, 0, 0.4], elL: [-1.9, 0, 0],
    },
    through: {
      pelvis: [0.05, -0.2, 0], spine: [0.1, -0.3, -0.05], chest: [0.05, -0.25, -0.04], neck: [-0.05, -1.3, 0],
      shR: [0.1, 0, -1.4], elR: [-0.2, 0, 0],
      shL: [0.6, 0, 0.45], elL: [-1.7, 0, 0],
    },
  }),
  // Плечом: боком к цели (см. blowYaw), руки прижаты, корпус завален в удар
  shoulder: withLegs({
    coil: {
      pelvis: [0.05, -0.1, 0], spine: [-0.1, -0.35, 0.05], chest: [-0.05, -0.25, 0], neck: [0.1, -0.5, 0],
      shR: [0.6, 0, -0.35], elR: [-2.3, 0, 0],
      shL: [0.5, 0, 0.4], elL: [-2.3, 0, 0],
    },
    drive: {
      pelvis: [0.1, 0, 0.1], spine: [0.3, 0, 0.35], chest: [0.12, 0, 0.2], neck: [0, -1.0, 0],
      shR: [0.2, 0, -0.25], elR: [-2.2, 0, 0],
      shL: [0.5, 0, 0.4], elL: [-2.3, 0, 0],
    },
    through: {
      pelvis: [0.12, 0, 0.14], spine: [0.36, 0, 0.42], chest: [0.15, 0, 0.25], neck: [0, -1.1, 0],
      shR: [0.1, 0, -0.3], elR: [-2.1, 0, 0],
      shL: [0.6, 0, 0.45], elL: [-2.2, 0, 0],
    },
  }),
  // Сверху двумя руками: руки над головой, корпус складывается в удар
  hammer: withLegs({
    coil: {
      pelvis: [-0.1, 0, 0], spine: [-0.35, 0, 0], chest: [-0.15, 0, 0], neck: [-0.05, 0, 0],
      shR: [-2.9, 0, -0.25], elR: [-0.7, 0, 0],
      shL: [-2.9, 0, 0.25], elL: [-0.7, 0, 0],
    },
    drive: {
      pelvis: [0.15, 0, 0], spine: [0.4, 0, 0], chest: [0.2, 0, 0], neck: [0.1, 0, 0],
      shR: [-1.85, 0, 0.28], elR: [-0.1, 0, 0],
      shL: [-1.85, 0, -0.28], elL: [-0.1, 0, 0],
    },
    through: {
      pelvis: [0.2, 0, 0], spine: [0.55, 0, 0], chest: [0.3, 0, 0], neck: [0.15, 0, 0],
      shR: [-1.55, 0, 0.28], elR: [-0.1, 0, 0],
      shL: [-1.55, 0, -0.28], elL: [-0.1, 0, 0],
    },
  }),
  // Снизу вверх: присед и подъём всем телом
  upper: withLegs({
    coil: {
      pelvis: [0.1, -0.2, 0], spine: [0.35, -0.3, 0], chest: [0.15, -0.2, 0], neck: [-0.25, 0.3, 0],
      shR: [0.7, 0, -0.25], elR: [-2.2, 0, 0],
      shL: [-0.5, 0, 0.6], elL: [-1.6, 0, 0],
    },
    drive: {
      pelvis: [-0.05, 0.2, 0], spine: [-0.1, 0.35, 0], chest: [-0.05, 0.25, 0], neck: [-0.2, -0.2, 0],
      shR: [-1.75, 0, -0.2], elR: [-0.7, 0, 0],
      shL: [0.6, 0, 0.3], elL: [-1.8, 0, 0],
    },
    through: {
      pelvis: [-0.08, 0.25, 0], spine: [-0.2, 0.45, 0], chest: [-0.1, 0.3, 0], neck: [-0.3, -0.2, 0],
      shR: [-2.07, 0, -0.2], elR: [-0.5, 0, 0],
      shL: [0.8, 0, 0.35], elL: [-1.6, 0, 0],
    },
  }),
};
// Чистая ЛКМ по генералу: корпус и руки как в film, а ноги как в полёте — прямые, вместе, носки вытянуты, как на видео автора.
// Толчок бедром от ударов с земли отводил назад то одну, то другую ногу (автор, 21 декабря). Комбо («Шквал», «Юпитер») бьют film, как раньше
const FLY_LEGS = legsOf(POSE.fly);
BLOW_KINDS.filmFly = {
  coil: { ...BLOW_KINDS.film.coil, ...FLY_LEGS },
  drive: { ...BLOW_KINDS.film.drive, ...FLY_LEGS },
  through: { ...BLOW_KINDS.film.through, ...FLY_LEGS },
};
const BLOW = {};
for (const kind in BLOW_KINDS) {
  const set = BLOW_KINDS[kind];
  BLOW[kind] = { R: set, L: { coil: mirrorPose(set.coil), drive: mirrorPose(set.drive), through: mirrorPose(set.through) } };
}
const LEG_JOINTS = new Set(['hipL', 'knL', 'ankL', 'hipR', 'knR', 'ankR']);

// Как тело идёт в удар: зазор до цели на контакте, наклон на замахе и в ударе, подъём над целью.
// flat: сколько высоты цели идёт в наклон корпуса. Сверху и снизу бьёт рука, а корпус остаётся стоять
export const BLOW_WAY = {
  straight: { gap: 1.12, lean: [-0.26, 0.42], rise: 0 },
  super: { gap: 1.12, lean: [-0.32, 0.62], rise: 0 },
  hook: { gap: 0.85, lean: [-0.16, 0.3], rise: 0 },
  back: { gap: 0.85, lean: [-0.08, 0.12], rise: 0, spin: true },
  shoulder: { gap: 0.6, lean: [0, 0], rise: 0 },
  hammer: { gap: 0.8, lean: [-0.3, 0.6], rise: 0.82, flat: 0.15 },
  upper: { gap: 0.5, lean: [0.28, 0.05], rise: -0.62, flat: 0.15 },
};

// Поворот корпуса вокруг своей оси на протяжении удара
function blowYaw(b) {
  const s = b.side === 'R' ? 1 : -1, f = b.f;
  if (b.kind === 'back') {
    // Спиной к цели к концу замаха, рука в сторону смотрит на цель как раз в момент удара
    const a = f < 1 ? Math.PI * f * f * (3 - 2 * f) : f < 2 ? Math.PI + (f - 1) * (f - 1) * Math.PI / 2 : Math.PI * 1.5 + (f - 2) * 0.9;
    return -s * a;
  }
  if (b.kind === 'shoulder') {
    const x = Math.min(1, f);
    return s * 1.35 * x * x * (3 - 2 * x);
  }
  return 0;
}

// f: 0..1 замах, 1..2 кулак идёт к цели, 2..3 навылет. k — вес позы, legK — насколько участвуют ноги
function blowPose(acc, side, f, pitch, k, legK = 1, kind = 'straight') {
  const set = BLOW[kind][side], arm = 'sh' + side;
  const x = f < 1 ? f : f < 2 ? f - 1 : Math.min(1, f - 2);
  const e = f < 1 ? x * x * (3 - 2 * x) : f < 2 ? x * x : 1 - (1 - x) * (1 - x) * (1 - x);
  const from = f < 2 ? set.coil : set.drive, to = f < 1 ? set.coil : f < 2 ? set.drive : set.through;
  const lift = f < 1 ? 0 : f < 2 ? e : 1;
  for (const n of JOINTS) {
    const a = acc[n], w = (LEG_JOINTS.has(n) ? legK : 1) * k * (f < 1 ? e : 1);
    if (w <= 0) continue;
    for (let i = 0; i < 3; i++) {
      let v = lerp(from[n][i], to[n][i], f < 1 ? 1 : e);
      if (i === 0 && n === arm) v -= pitch * lift;
      a[i] = lerp(a[i], v, w);
    }
  }
}

// Тело, получившее удар. k — корпус складывается сразу и с отскоком, h — голова и конечности догоняют позже
export function newReel() { return { k: 0, v: 0, h: 0, hv: 0, kind: 0, s: 1, ext: false }; }

export function reelHit(r, k = 1, kind = -1) {
  r.v += 24 * k;
  r.hv += 12 * k;
  r.kind = kind >= 0 ? kind : Math.floor(Math.random() * 3);
  r.s = Math.random() < 0.5 ? -1 : 1;
}

export function tickReel(r, dt) {
  const d = Math.min(dt, 0.05);
  r.v += (-190 * r.k - 9 * r.v) * d;
  r.k += r.v * d;
  r.hv += (-64 * r.h - 5 * r.hv) * d;
  r.h += r.hv * d;
}

function reelPose(acc, r) {
  const k = r.k, h = r.h, s = r.s, ah = Math.abs(h);
  if (Math.abs(k) + ah < 0.01) return;
  // Общее: корпус сложился, руки и ноги отстают от тела
  acc.spine[0] += 0.55 * k;
  acc.chest[0] += 0.3 * k;
  acc.shL[0] -= 0.7 * h; acc.shR[0] -= 0.6 * h;
  acc.shL[2] += 0.45 * h; acc.shR[2] -= 0.45 * h;
  acc.elL[0] -= 0.5 * ah; acc.elR[0] -= 0.35 * ah;
  acc.hipL[0] -= 0.8 * h; acc.hipR[0] -= 0.55 * h;
  acc.knL[0] += 0.7 * ah; acc.knR[0] += 0.4 * ah;
  if (r.kind === 0) {
    // В корпус: подбородок к груди, затем голову откидывает
    acc.spine[0] += 0.35 * k;
    acc.neck[0] += 0.65 * k - 0.45 * h;
  } else if (r.kind === 1) {
    // В челюсть: голова запрокидывается и уходит вбок, спина выгибается
    acc.neck[0] -= 1.05 * k;
    acc.neck[1] += s * 0.75 * k;
    acc.neck[2] += s * 0.35 * k;
    acc.chest[0] -= 0.55 * k;
    acc.spine[0] -= 0.35 * k;
    acc.chest[1] += s * 0.4 * k;
  } else {
    // Сбоку: корпус скручивает, таз уходит в другую сторону
    acc.pelvis[1] -= s * 0.4 * k;
    acc.spine[1] += s * 0.7 * k;
    acc.chest[1] += s * 0.6 * k;
    acc.neck[1] += s * 0.7 * h;
    acc.spine[2] += s * 0.25 * k;
  }
}

// Удар дошёл: кулак доходит до конца, потом рука и корпус отпускают
export function followBlow(o, dt) {
  const b = o.blow;
  if (!b || b.f < 2) return;
  if (o.driven) return;
  b.f += dt * 1.5;
  if (b.f > 2.55) b.k = Math.max(0, 1 - (b.f - 2.55) / 0.45);
  if (b.f >= 3) { o.blow = null; o.poseQ = null; }
}

// Корпус лицом по направлению dir; lean > 0 — наклон вперёд, в удар
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0);
export function blowQuat(out, dir, lean = 0, yaw = 0) {
  _by.set(0, 1, 0).addScaledVector(dir, -dir.y);
  if (_by.lengthSq() < 0.02) _by.set(0, 0, 1).addScaledVector(dir, -dir.z);
  _by.normalize();
  _bx.crossVectors(_by, dir);
  out.setFromRotationMatrix(_bm.makeBasis(_bx, _by, dir));
  if (yaw) out.multiply(_bq.setFromAxisAngle(AXIS_Y, yaw));
  return out.multiply(_bq.setFromAxisAngle(AXIS_X, lean));
}

// Корпус на протяжении удара b. Оборот ставим сразу: плавный поворот пошёл бы коротким путём, в обратную сторону
const _bq2 = new THREE.Quaternion(), _bd = new THREE.Vector3();
export function aimBlow(q, dir, b, rdt, rate) {
  const w = BLOW_WAY[b.kind] || BLOW_WAY.straight;
  _bd.copy(dir);
  if (w.flat !== undefined) { _bd.y *= w.flat; _bd.normalize(); }
  blowQuat(_bq2, _bd, w.lean[b.f < 1 ? 0 : 1], blowYaw(b));
  if (w.spin && b.f >= 0.2) q.copy(_bq2);
  else q.slerp(_bq2, 1 - Math.exp(-rate * rdt));
}

// Раскрутка: держащий в центре, вторая фигура летит по кругу на его вытянутой руке, за шею: голова у кулака,
// ноги наружу. Пишет в outC центр летящего тела, в victimQ его поворот, в holderQ поворот держащего.
// holder ({ root, model }) — тело держит именно его кулак (gripAt); без него — на расстоянии R от центра
const _wr = new THREE.Vector3(), _wt = new THREE.Vector3(), _wx = new THREE.Vector3(), _wy = new THREE.Vector3();
export const GRIP_NECK = 0.56;   // м: от центра тела до шеи
export function whirlPose(center, a, R, tilt, outC, victimQ, holderQ, holder = null) {
  const cx = Math.cos(a), sz = Math.sin(a), ct = Math.cos(tilt);
  _wr.set(cx * ct, Math.sin(tilt), sz * ct);
  _wt.set(-sz, 0, cx);
  _wy.copy(_wr).negate();
  _wx.crossVectors(_wy, _wt);
  victimQ.setFromRotationMatrix(_bm.makeBasis(_wx, _wy, _wt));
  blowQuat(holderQ, _wr, -0.22);
  if (holder && gripAt(holder.root, holder.model, holderQ, center, outC)) outC.addScaledVector(_wr, GRIP_NECK);
  else outC.copy(center).addScaledVector(_wr, R);
}

// Где окажется кулак (правый), если корпус повернуть в holderQ с центром в center, а рука в той же позе,
// что в прошлом кадре: смещение кулака в осях тела берём из последнего кадра. На быстром вращении
// так нет отставания на кадр, как если бы брали сам кулак. false — модель ещё не нарисована
const _gp = new THREE.Vector3(), _gc = new THREE.Vector3(), _gs = new THREE.Vector3(), _gq = new THREE.Quaternion();
export function gripAt(root, model, holderQ, center, out) {
  if (!root || !model?.fistWorldPos) return false;
  model.fistWorldPos('R', _gp);
  root.matrixWorld.decompose(_gc, _gq, _gs);
  _gp.sub(_gc);
  if (_gp.lengthSq() < 1e-6 || _gp.lengthSq() > 16) return false;
  _gp.applyQuaternion(_gq.invert());
  out.copy(_gp).applyQuaternion(holderQ).add(center);
  return true;
}


// Облики героя: число для шейдера костюма (uCivil) и плащ (у спасателя и у боди плаща нет — noCape, его прячет камера)
export const SKINS = {
  suit: { code: 0, cape: 0x72101a, sheen: [0.8, 0.13, 0.15], boot: [0.115, 0.011, 0.022], title: 'Костюм' },
  rescue: { code: 1, cape: 0x72101a, sheen: [0.8, 0.13, 0.15], boot: [0.115, 0.011, 0.022], noCape: true, title: 'Форма спасателя' },
  xarron: { code: 2, cape: 0x0c0c0f, sheen: [0.3, 0.21, 0.09], boot: [0.03, 0.022, 0.014], title: 'Тёмная форма Ксаррона' },
  bodysuit: { code: 3, cape: 0x0c0c0f, sheen: [0.3, 0.21, 0.09], boot: [0.012, 0.012, 0.015], noCape: true, title: 'Боди Ксаррона' },
};

const _cv = new THREE.Vector3();
const _skB = new THREE.Vector3();
const _skT = new THREE.Vector3();
const _skM = new THREE.Matrix4();
const _capeB = new THREE.Vector3();
const CAPE_TORSO = new Set(['Hips', 'Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder']);
const CAPE_RAY = new Set([...CAPE_TORSO, 'Neck', 'LeftArm', 'RightArm']);
const CAPE_LIMBS = [['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'],
  ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'],
  ['LeftFoot', 'LeftToeBase'], ['RightFoot', 'RightToeBase']];   // порядок важен: cape.js ждёт руки на 4–7
const CAPE_SPH = 0.11;   // сферы торса: радиус и шаг сетки, по которой они набраны

// Скиннинг вершины vi (исходные координаты v) сразу в оси модели: кость — произведением локальных матриц
// до группы, без мировых. На картах планет модель в миллиардах метров от нуля, и через мир кожа теряла
// точность (кокетка скакала ступеньками по четверти метра). rel — кэш матриц костей на один расчёт
function skinLocal(group, mesh, vi, v, out, rel) {
  const geo = mesh.geometry, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, sk = mesh.skeleton;
  _skB.copy(v).applyMatrix4(mesh.bindMatrix);
  out.set(0, 0, 0);
  for (let c = 0; c < 4; c++) {
    const wt = SW.getComponent(vi, c);
    if (!wt) continue;
    const bone = sk.bones[SI.getComponent(vi, c)];
    let m = rel.get(bone);
    if (!m) {
      m = bone.matrix.clone();
      for (let o = bone.parent; o && o !== group; o = o.parent) m.premultiply(o.matrix);
      rel.set(bone, m);
    }
    out.addScaledVector(_skT.copy(_skB).applyMatrix4(_skM.multiplyMatrices(m, sk.boneInverses[SI.getComponent(vi, c)])), wt);
  }
  return out;
}

// Плащ к телу (один раз, в той позе, что есть). Кожа — все сетки со скелетом (у Ксарга поверх тела латы):
// кокетка — лучами по облаку вершин (сверху на плечи, затем сзади на лопатки), каждая точка держится
// за свою вершину с её весами костей; торс — сферы, вписанные в кожу изнутри; руки и ноги — капсулы
function fitCape(model) {
  if (!model.skinned) return null;
  const meshes = [];
  model.group.traverse((o) => { if (o.isSkinnedMesh && o.geometry.attributes.normal && o.geometry.attributes.skinIndex) meshes.push(o); });
  if (!meshes.length) return null;
  const G = model.group, rel = new Map();
  const pts = [];   // { mesh, vi, bone, p, n } — p, n в осях модели в нынешней позе
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const limbBones = new Set(CAPE_LIMBS.map((l) => l[0]));
  for (const mesh of meshes) {
    const g = mesh.geometry, P = g.attributes.position, Nn = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
    const names = mesh.skeleton.bones.map((b) => boneShortName(b.name));
    for (let i = 0; i < P.count; i++) {
      let bi = 0, bw = -1;
      for (let c = 0; c < 4; c++) { const wt = SW.getComponent(i, c); if (wt > bw) { bw = wt; bi = SI.getComponent(i, c); } }
      const bone = names[bi];
      if (!CAPE_RAY.has(bone) && !limbBones.has(bone)) continue;
      v.fromBufferAttribute(P, i);
      w.fromBufferAttribute(Nn, i).multiplyScalar(0.01).add(v);
      skinLocal(G, mesh, i, _cv.copy(v), v, rel);
      skinLocal(G, mesh, i, _cv.copy(w), w, rel);
      if (!(v.lengthSq() < 9)) continue;   // вершина не там, где персонаж (вырожденный скиннинг)
      pts.push({ mesh, vi: i, bone, p: v.clone(), n: w.sub(v).normalize().clone() });
    }
  }
  if (!pts.length) return null;
  // Точка в осях модели → та же точка в исходных координатах вершины (через линейную часть её скиннинга)
  const toBind = (q, target) => {
    const b0 = new THREE.Vector3().fromBufferAttribute(q.mesh.geometry.attributes.position, q.vi);
    const sk = (x, y, z) => skinLocal(G, q.mesh, q.vi, _cv.set(b0.x + x, b0.y + y, b0.z + z), new THREE.Vector3(), rel);
    const o = sk(0, 0, 0), e = 0.05;
    const cols = [sk(e, 0, 0), sk(0, e, 0), sk(0, 0, e)].map((c) => c.sub(o).divideScalar(e));
    const A = new THREE.Matrix3().set(
      cols[0].x, cols[1].x, cols[2].x,
      cols[0].y, cols[1].y, cols[2].y,
      cols[0].z, cols[1].z, cols[2].z);
    const d = target.clone().sub(o).applyMatrix3(A.invert());
    return [b0.x + d.x, b0.y + d.y, b0.z + d.z];
  };
  // Луч по облаку вершин: ближайшая к началу вершина в 2,2 см от луча, повёрнутая к нему лицом
  const cast = (o, d) => {
    let best = null, bt = Infinity;
    for (const q of pts) {
      if (!CAPE_RAY.has(q.bone) || q.n.dot(d) > 0.1) continue;
      v.copy(q.p).sub(o);
      const t = v.dot(d);
      if (t <= 0 || t >= bt) continue;
      if (v.addScaledVector(d, -t).lengthSq() < 0.022 * 0.022) { bt = t; best = q; }
    }
    return best && { q: best, t: bt };
  };
  const cq = model.rigQuat('chest');
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cq), back = new THREE.Vector3(0, 0, -1).applyQuaternion(cq);
  const bp = (n) => model.bonePos(n, new THREE.Vector3());
  const neck = bp('Neck'), sL = bp('LeftArm'), sR = bp('RightArm');
  const side = sL.clone().sub(sR);
  const halfW = side.length() * 0.5 * (model.cape?.shoulder ?? 0.97);
  side.normalize();
  // Кокетка: верхний ряд — сверху на трапеции и плечи (на плечах чуть впереди — спереди видно, как ткань лежит
  // на них; за шеей — ниже, на спине), второй — на 6,5 см ниже, сзади
  const yoke = [], row0 = [];
  for (let x = 0; x < CAPE_W; x++) {
    const s = 1 - 2 * x / (CAPE_W - 1);
    const o = neck.clone().addScaledVector(side, s * halfW).addScaledVector(back, -0.01 + 0.105 * (1 - s * s)).addScaledVector(up, 0.4);
    const d = up.clone().negate();
    const hit = cast(o, d);
    const p = hit ? o.clone().addScaledVector(d, hit.t - 0.012) : o.clone().addScaledVector(up, -0.36);
    row0.push(p);
    yoke.push({ hit, p });
  }
  for (let x = 0; x < CAPE_W && YOKE > 1; x++) {
    const o = row0[x].clone().addScaledVector(back, 0.4).addScaledVector(up, -0.065);
    const d = back.clone().negate();
    const hit = cast(o, d);
    yoke.push({ hit, p: hit ? o.clone().addScaledVector(d, hit.t - 0.012) : row0[x].clone().addScaledVector(up, -0.065).addScaledVector(back, 0.03) });
  }
  const skinAt = (y) => skinLocal(G, y.mesh, y.vi, _cv.fromArray(y.b), new THREE.Vector3(), rel);
  // Промах луча — точка держится за ближайшую вершину торса; вершина с вырожденным скиннингом
  // (у персон скрытые части) не держит — тогда следующая по близости
  const holds = (y, q) => { y.mesh = q.mesh; y.vi = q.vi; y.b = toBind(q, y.p); return skinAt(y).distanceTo(y.p) < 0.005; };
  for (const y of yoke) {
    if (y.hit && holds(y, y.hit.q)) continue;
    const near = pts.filter((c) => CAPE_RAY.has(c.bone)).sort((a, b) => a.p.distanceToSquared(y.p) - b.p.distanceToSquared(y.p));
    for (let i = 0; i < Math.min(near.length, 24) && !holds(y, near[i]); i++);
  }
  // Торс — сферы, вписанные в кожу изнутри, по одной на ячейку сетки
  const cells = new Set(), spheres = [];
  for (const q of pts) {
    if (!CAPE_TORSO.has(q.bone)) continue;
    const key = [q.p.x, q.p.y, q.p.z].map((c) => Math.floor(c / CAPE_SPH)).join();
    if (cells.has(key) || spheres.length >= 256) continue;
    const c = q.p.clone().addScaledVector(q.n, -CAPE_SPH);
    const s = { mesh: q.mesh, vi: q.vi, r: CAPE_SPH, b: toBind(q, c) };
    // Вершина с вырожденным скиннингом (у персон бывают) даёт сферу за сотни метров — такую пропускаем
    if (!(skinAt(s).distanceTo(c) < 0.01)) continue;
    cells.add(key);
    spheres.push(s);
  }
  // Руки и ноги — капсулы по костям, радиус — по коже вокруг кости
  const caps = CAPE_LIMBS.filter(([a, b]) => model.skinned.byName[a] && model.skinned.byName[b]).map(([a, b]) => {
    const A = bp(a), B = bp(b), ab = B.clone().sub(A), L2 = ab.lengthSq() || 1;
    const ds = [];
    for (const q of pts) {
      if (q.bone !== a) continue;
      const t = clamp(v.copy(q.p).sub(A).dot(ab) / L2, 0, 1);
      ds.push(v.copy(A).addScaledVector(ab, t).distanceTo(q.p));
    }
    ds.sort((x, y) => x - y);
    return { a, b, r: ds.length ? ds[Math.floor(ds.length * 0.6)] : 0.08 };
  });
  // Длина без подсказки — от кокетки до щиколоток
  const c1 = yoke.slice(-CAPE_W).reduce((s, y) => s.add(y.p), new THREE.Vector3()).divideScalar(CAPE_W);
  const feet = bp('LeftFoot').add(bp('RightFoot')).multiplyScalar(0.5);
  // Сразу после загрузки кости бывают ещё не в позе — тогда подгонка выходит нелепой: пробуем в следующем кадре
  const yokeOk = yoke.every((y) => skinAt(y).distanceTo(y.p) < 0.01) && c1.distanceTo(neck) < 0.5;
  if (!yokeOk) return undefined;
  return { yoke, spheres, caps, length: c1.distanceTo(feet) };
}

export class HeroModel {
  // opts.external: только риг и анимация — тело подключает тот, кто создал модель (см. boss/kinmodel.js)
  constructor(opts = {}) {
    this.group = new THREE.Group();
    this.j = {};
    this.t = 0;
    this.runBob = 0;
    this.POSE = POSE;
    this.build();
    this.skinned = null;
    this.cape = null;
    if (opts.external) {
      // Манекен не нужен: убираем его сетки, остаются только суставы
      const meshes = [];
      this.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
      for (const m of meshes) { m.parent.remove(m); m.geometry.dispose(); }
      return;
    }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.loadBody();
  }

  // Человеческое тело со скелетом (Free Rigged Male Basemesh, автор Filip, CC-BY-4.0).
  // Пока грузится — виден процедурный «манекен». Сорвалась загрузка — пробуем ещё (до 4 раз);
  // ready — когда тело готово или попытки кончились (меню ждёт его)
  loadBody(tries = 4) {
    this.ready ??= new Promise((res) => { this.readyRes = res; });
    loadSkinnedHero('assets/models/hero/scene.gltf', { height: 1.88, chestScale: 1.1 }).then((sk) => {
      const body = sk.meshes.find((m) => m.geometry.attributes.position.count > 5000);
      const eyes = sk.meshes.filter((m) => m !== body);
      sculptBody(sk, body, eyes, true);
      for (const m of eyes) { growEyes(m, EYE_GROW); m.material = createEyeMaterial(m, undefined, undefined, true); }
      this.eyeMats = eyes.map((m) => m.material);
      body.material = createSuitMaterial(sk, body, eyes);
      this.suitMat = body.material;
      buildHair(sk, body);
      this.bootMat = buildBoots(sk, body);
      this.group.traverse((o) => { if (o.isMesh) o.visible = false; });
      this.group.add(sk.scene);
      sk.scene.traverse((o) => { if (o.isMesh) o.visible = true; });
      this.skinned = sk;
      // Как на снимках: широкий от плеч (ложится на дельты), тяжёлый, почти прямыми крупными складками,
      // длина как до кроя по фото — подол на 0,3 м ниже щиколоток (автор: над щиколотками «короткий»); бархат — свет скользит по складкам
      this.cape = new Cape(this.group, { shoulder: 1.18, flare: 3.2, open: 0.75, pleats: 5, hem: 0.3, roughness: 0.6, sheen: 1, sheenRoughness: 0.32, fine: true });
      slimHips(sk, body);
      this.setSkin(this.skin);
      this.readyRes(true);
    }).catch((e) => {
      if (this.skinned) { console.warn('Ошибка после загрузки модели персонажа:', e); this.readyRes(true); return; }
      if (tries > 1) { console.warn('Модель персонажа не загрузилась, пробуем ещё раз:', e); setTimeout(() => this.loadBody(tries - 1), 700); return; }
      console.warn('Модель персонажа не загрузилась, остаётся процедурная:', e);
      this.readyRes(false);
    });
  }

  // Облик: 'suit' — костюм, 'rescue' — форма спасателя, 'xarron' — тёмная форма Ксаррона, 'bodysuit' — боди Ксаррона.
  // Меняется число в шейдере
  // костюма и цвет плаща, без пересборки. Плащ спасателю прячет камера по player.noCape (player.setSkin)
  setSkin(name = 'suit') {
    this.skin = SKINS[name] ? name : 'suit';
    const s = SKINS[this.skin];
    if (this.suitMat) this.suitMat.userData.uCivil.value = s.code;
    const m = this.cape?.mesh.material;
    if (m) { m.color.setHex(s.cape); m.sheenColor.setRGB(...s.sheen); }
    this.bootMat?.color.setRGB(...s.boot);
  }

  // Глаза светятся красным, пока работает лазер
  setEyeGlow(k) {
    if (!this.eyeMats) return;
    for (const m of this.eyeMats) { m.emissive.setRGB(1, 0.12, 0.05); m.emissiveIntensity = k * 8; }
  }

  // Положение кости в координатах группы модели
  bonePos(name, out) {
    this.skinned.bone(name).getWorldPosition(out);
    return this.group.worldToLocal(out);
  }

  // gravity — тяжесть и инерция (м/с²), wind — поток воздуха относительно тела (м/с), оба в осях модели;
  // ground — земля под ногами: true — стоим на ней, число — её высота над началом группы (м, в мире), null — далеко;
  // slope — уклон вдоль спины. Кокетка и тело для ткани берутся с кожи модели (fitCape)
  updateCape(dt, gravity, wind, ground = false, slope = 0) {
    const cape = this.cape;
    if (!cape) return;
    this.group.updateWorldMatrix(true, true);   // локальные матрицы костей — в нынешней позе
    if (this.capeFit === undefined) this.capeFit = fitCape(this);
    const f = this.capeFit;
    if (!f) return;   // undefined — подгонка не удалась, повторим в следующем кадре; null — тела нет
    this.capeSkin(f);
    if (cape.length === null) cape.length = f.length + cape.hem;
    cape.floorY = ground === true ? 0.03 : typeof ground === 'number' ? ground + 0.03 : null;
    cape.floorK = slope;
    cape.hipBack = (cape.hipBack || new THREE.Vector3()).set(0, 0, -1).applyQuaternion(this.rigQuat('pelvis'));
    cape.update(dt, gravity, wind, _capeB.set(0, 0, -1).applyQuaternion(this.rigQuat('chest')));
  }

  // Кокетка, сферы и капсулы тела для ткани — с кожи в нынешней позе, в осях модели
  capeSkin(f) {
    const cape = this.cape;
    // Точка кожи: исходные координаты b через скиннинг вершины vi → оси модели
    const rel = new Map(), out = new THREE.Vector3();
    const skin = (p) => skinLocal(this.group, p.mesh, p.vi, _cv.fromArray(p.b), out, rel);
    for (let k = 0; k < f.yoke.length; k++) skin(f.yoke[k]).toArray(cape.yoke, k * 3);
    const S = cape.spheres;
    cape.nSph = f.spheres.length;
    for (let k = 0; k < f.spheres.length; k++) {
      skin(f.spheres[k]).toArray(S, k * 4);
      S[k * 4 + 3] = f.spheres[k].r;
    }
    const C = cape.caps;
    cape.nCap = f.caps.length;
    for (let k = 0; k < f.caps.length; k++) {
      const c = f.caps[k];
      this.bonePos(c.a, _cv).toArray(C, k * 7);
      this.bonePos(c.b, _cv).toArray(C, k * 7 + 3);
      C[k * 7 + 6] = c.r;
    }
  }

  rigQuat(name) {
    const q = new THREE.Quaternion();
    let o = this.j[name];
    while (o && o !== this.group) { q.premultiply(o.quaternion); o = o.parent; }
    return q;
  }

  build() {
    // Собственный образ героя: графитовый костюм, стальные пластины, изумрудные акценты
    const suit = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.55, metalness: 0.15 });
    const armor = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.3, metalness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.6 });
    const accent = new THREE.MeshStandardMaterial({ color: 0x1fbf8f, emissive: 0x0f8f68, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.4 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a47e, roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.8 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a2a2a, roughness: 0.2 });

    const joint = (name, parent, x, y, z) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      parent.add(g);
      this.j[name] = g;
      return g;
    };
    const capsule = (parent, r, len, mat, y = -len / 2, sx = 1, sz = 1) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat);
      m.position.y = y;
      m.scale.set(sx, 1, sz);
      parent.add(m);
      return m;
    };

    // Таз, пояс и торс
    const pelvis = joint('pelvis', this.group, 0, 1.0, 0);
    capsule(pelvis, 0.14, 0.12, suit, 0.0, 1.25, 0.85).rotation.z = Math.PI / 2;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.022, 8, 28), accent);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.05, 0.72, 1);
    belt.position.y = 0.06;
    pelvis.add(belt);
    const spine = joint('spine', pelvis, 0, 0.08, 0);
    capsule(spine, 0.13, 0.12, suit, 0.1, 1.15, 0.8);
    const chest = joint('chest', spine, 0, 0.2, 0);
    capsule(chest, 0.16, 0.14, suit, 0.1, 1.3, 0.78);
    // Стальной нагрудник и эмблема
    const plate = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.08, 6, 14), armor);
    plate.scale.set(1.35, 1, 0.55);
    plate.position.set(0, 0.12, 0.045);
    chest.add(plate);
    const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), accent);
    emblem.scale.set(0.8, 1.2, 0.35);
    emblem.position.set(0, 0.13, 0.125);
    chest.add(emblem);

    // Голова: открытое лицо, тёмные волосы зачёсаны назад
    const neck = joint('neck', chest, 0, 0.27, 0);
    capsule(neck, 0.055, 0.06, skin, 0.03);
    const head = new THREE.Group();
    head.position.y = 0.16;
    neck.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 18), skin);
    skull.scale.set(0.9, 1.1, 1);
    head.add(skull);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10), skin);
    jaw.scale.set(1.0, 0.7, 1.0);
    jaw.position.set(0, -0.06, 0.02);
    head.add(jaw);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), eyeMat);
      eye.position.set(s * 0.04, 0.015, 0.1);
      head.add(eye);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.01, 0.015), hairMat);
      brow.position.set(s * 0.04, 0.042, 0.103);
      brow.rotation.z = s * 0.12;
      head.add(brow);
    }
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.124, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    hair.scale.set(0.95, 1.05, 1.12);
    hair.position.set(0, 0.02, -0.02);
    hair.rotation.x = -0.35;
    head.add(hair);

    // Руки: стальные наплечники, тёмные перчатки
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const sh = joint('sh' + side, chest, s * 0.25, 0.18, 0);
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), armor);
      pad.scale.set(1.1, 0.9, 1.1);
      pad.position.y = 0.01;
      sh.add(pad);
      capsule(sh, 0.058, 0.2, suit, -0.14);
      const el = joint('el' + side, sh, 0, -0.3, 0);
      capsule(el, 0.052, 0.18, suit, -0.12);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.08, 14), dark);
      cuff.position.y = -0.2;
      el.add(cuff);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), dark);
      fist.scale.set(0.95, 1.1, 1.05);
      fist.position.y = -0.28;
      el.add(fist);
      this['fist' + side] = fist;
    }

    // Ноги: костюм и стальные сапоги
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const hip = joint('hip' + side, pelvis, s * 0.1, -0.04, 0);
      capsule(hip, 0.078, 0.3, suit, -0.21);
      const kn = joint('kn' + side, hip, 0, -0.44, 0);
      capsule(kn, 0.064, 0.3, suit, -0.2);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.067, 0.14, 4, 10), dark);
      shin.position.y = -0.33;
      kn.add(shin);
      const ank = joint('ank' + side, kn, 0, -0.43, 0);
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.12, 4, 10), dark);
      boot.rotation.x = Math.PI / 2;
      boot.position.set(0, -0.035, 0.05);
      ank.add(boot);
    }
  }

  fistWorldPos(side, out) {
    if (this.skinned) return this.skinned.bone(side === 'L' ? 'LeftHand' : 'RightHand').getWorldPosition(out);
    return this['fist' + side].getWorldPosition(out);
  }

  // p: { stand, hover, fly, slam, run, runPhase, sprint, punch:{side,t,power,pitch}|null, charge, bob }
  animate(dt, p) {
    this.t += dt;
    const acc = {};
    for (const n of JOINTS) acc[n] = [0, 0, 0];
    const add = (pose, w) => {
      if (w <= 0) return;
      for (const n in pose) { const a = acc[n], v = pose[n]; a[0] += v[0] * w; a[1] += v[1] * w; a[2] += v[2] * w; }
    };

    const total = p.stand + p.hover + p.fly + p.slam + (p.fall || 0) + 1e-6;
    add(POSE.stand, p.stand / total);
    add(POSE.hover, p.hover / total);
    add(POSE.fly, p.fly / total);
    add(POSE.slam, p.slam / total);
    add(POSE.fall, (p.fall || 0) / total);
    // Приземление на колено перекрывает стойку
    if (p.land > 0.01) for (const n in POSE.land) {
      const a = acc[n], v = POSE.land[n];
      for (let i = 0; i < 3; i++) a[i] = lerp(a[i], v[i], p.land);
    }
    // Гладим животное: опускаемся на колено, рука гладит по спине
    if (p.pet > 0.01) {
      const k = p.pet * 0.85;
      for (const n in POSE.land) {
        const a = acc[n], v = POSE.land[n];
        for (let i = 0; i < 3; i++) a[i] = lerp(a[i], v[i], k);
      }
      const stroke = Math.sin(this.t * 4.5);
      mixArm(acc, 'R', [-0.75 + stroke * 0.22, 0, -0.12], [-0.2 - stroke * 0.15, 0, 0], p.pet);
      acc.neck[0] += 0.35 * p.pet;
    }
    // Торможение накладывается поверх полётной позы
    if (p.brake > 0.01) for (const n in POSE.brake) {
      const a = acc[n], v = POSE.brake[n];
      for (let i = 0; i < 3; i++) a[i] = lerp(a[i], v[i], p.brake);
    }
    // Отброшен ударом и лежит без сил (бой с генералом и его солдатами)
    for (const [w, pose] of [[p.knock, POSE.knock], [p.downed, POSE.downed], [p.prop, POSE.prop], [p.carried, POSE.carried], [p.bearL, POSE.bearL], [p.bearR, POSE.bearR], [p.pierced, POSE.pierced], [p.butt, POSE.butt]]) {
      if (!(w > 0.01)) continue;
      for (const n in pose) {
        const a = acc[n], v = pose[n];
        for (let i = 0; i < 3; i++) a[i] = lerp(a[i], v[i], w);
      }
    }

    // Походка по биомеханике человека. Фаза u (0..1) — цикл левой ноги, 0 — касание пяткой.
    // Тазобедренный, коленный и голеностоп идут по реальным кривым шага / бега; стопа
    // в опоре стоит ровно на земле; высота таза считается из длины ног (маятник в шаге,
    // фаза полёта в беге); руки работают навстречу ногам, таз и плечи скручиваются.
    this.runBob = 0;
    const gw = (p.gait || 0) * (p.stand / total);
    if (gw > 0.001) {
      const hs = p.hs || 0, uL = fract(p.runPhase / TAU), uR = fract(uL + 0.5);
      const runK = smoothstep(2.4, 4.4, hs), sp = smoothstep(14, 45, hs);
      const G = gaitParams(runK, sp);
      const L = gaitLeg(uL, G), R = gaitLeg(uR, G);
      acc.hipL[0] -= L.hip * gw; acc.knL[0] += L.knee * gw; acc.ankL[0] += L.ank * gw;
      acc.hipR[0] -= R.hip * gw; acc.knR[0] += R.knee * gw; acc.ankR[0] += R.ank * gw;
      // Ноги ставятся почти по одной линии, а не на ширине стойки
      acc.hipL[2] -= 0.06 * gw; acc.hipR[2] += 0.06 * gw;
      acc.ankL[2] += 0.06 * gw; acc.ankR[2] -= 0.06 * gw;
      // Руки: маятник от плеча навстречу ногам; в беге локти ~90° и сильнее сгибаются впереди
      const swingL = -Math.cos(TAU * (uL - G.hipPeak)), swingR = -swingL;   // >0 — рука впереди
      const armA = lerp(0.24, lerp(0.62, 0.95, sp), runK);
      const armOff = lerp(0.06, lerp(0.12, 0.2, sp), runK);
      acc.shL[0] += (-swingL * armA + armOff) * gw;
      acc.shR[0] += (-swingR * armA + armOff) * gw;
      const elB = lerp(0.18, lerp(1.4, 1.6, sp), runK), elS = lerp(0.18, 0.3, runK);
      acc.elL[0] -= (elB - 0.18 + Math.max(0, swingL) * elS) * gw;
      acc.elR[0] -= (elB - 0.18 + Math.max(0, swingR) * elS) * gw;
      // В беге кисти чуть заходят к центру корпуса
      acc.shL[1] -= Math.max(0, swingL) * 0.18 * runK * gw; acc.shR[1] += Math.max(0, swingR) * 0.18 * runK * gw;
      acc.shL[2] -= 0.08 * runK * gw; acc.shR[2] += 0.08 * runK * gw;
      // Скручивание: таз вслед за выносимой ногой, плечи — навстречу, голова держит курс
      const yaw = Math.cos(TAU * (uL - G.hipPeak)), tw = lerp(0.07, lerp(0.11, 0.17, sp), runK);
      acc.pelvis[1] -= yaw * tw * gw;
      acc.spine[1] += yaw * tw * 0.65 * gw;
      acc.chest[1] += yaw * tw * 0.85 * gw;
      acc.neck[1] -= yaw * tw * 0.45 * gw;
      // Таз: над опорной ногой бедро выше, над маховой — чуть проседает
      const roll = Math.sin(TAU * uL) * lerp(0.045, 0.03, runK);
      acc.pelvis[2] += roll * gw;
      acc.spine[2] -= roll * 0.8 * gw;
      // Наклон корпуса растёт со скоростью, голова держит горизонт
      const lean = lerp(0.03, lerp(0.1, 0.3, sp), runK);
      acc.spine[0] += lean * gw;
      acc.chest[0] += lerp(0, 0.06, sp) * gw;
      acc.neck[0] -= lean * 0.75 * gw;
      // Высота таза: опорная стопа на земле, в беге — полёт по дуге между шагами
      this.runBob = gaitPelvis(uL, uR, L, R, G) * gw;
    }
    // Разгон / торможение и поворот: корпус наклоняется навстречу ускорению
    if (p.leanF || p.leanS) {
      const k = p.stand / total;
      acc.spine[0] += (p.leanF || 0) * k;
      acc.neck[0] -= (p.leanF || 0) * 0.6 * k;
      acc.spine[2] -= (p.leanS || 0) * 0.6 * k;
      acc.chest[2] -= (p.leanS || 0) * 0.4 * k;
      acc.neck[2] += (p.leanS || 0) * 0.5 * k;
    }
    // Присед: толчок перед взлётом и амортизация после приземления
    if (p.dip > 0.01) {
      const d = p.dip * (p.stand / total);
      acc.hipL[0] -= 0.75 * d; acc.hipR[0] -= 0.75 * d;
      acc.knL[0] += 1.25 * d; acc.knR[0] += 1.25 * d;
      acc.ankL[0] -= 0.5 * d; acc.ankR[0] -= 0.5 * d;
      acc.spine[0] += 0.35 * d; acc.neck[0] -= 0.25 * d;
      acc.shL[0] += 0.35 * d; acc.shR[0] += 0.35 * d;
      acc.elL[0] -= 0.3 * d; acc.elR[0] -= 0.3 * d;
      this.runBob -= 0.2 * d;
    }

    // Руки на поясе — уверенная поза героя в покое
    if (p.idle > 0.01) {
      mixArm(acc, 'L', POSE.hips.shL, POSE.hips.elL, p.idle);
      mixArm(acc, 'R', POSE.hips.shR, POSE.hips.elR, p.idle);
      acc.chest[0] -= 0.05 * p.idle;
      acc.hipL[2] += 0.04 * p.idle;
      acc.hipR[2] -= 0.04 * p.idle;
    }
    // Покой: дыхание, лёгкий перенос веса
    const sway = Math.sin(this.t * 0.45) * p.stand * (1 - (p.gait || 0));
    acc.pelvis[2] += sway * 0.025;
    acc.spine[2] -= sway * 0.02;

    // Полёт: ветер треплет конечности, в вираже голова и рука уходят в поворот
    if (p.fly > 0.01) {
      const w = p.fly, r = p.roll || 0, gust = (p.gust || 0) * w, f = this.t * 21;
      acc.elL[0] += Math.sin(f * 1.3 + 1) * 0.05 * gust;
      acc.shL[2] += Math.sin(f) * 0.035 * gust;
      acc.knL[0] += Math.sin(f * 0.9 + 2) * 0.06 * gust;
      acc.knR[0] += Math.sin(f * 1.1 + 4) * 0.06 * gust;
      acc.ankL[0] += Math.sin(f * 1.7) * 0.05 * gust;
      acc.neck[1] += r * 0.3 * w;
      acc.spine[1] += r * 0.12 * w;
      acc.shR[2] += r * 0.2 * w;
      acc.hipL[2] -= r * 0.1 * w;
      acc.hipR[2] -= r * 0.1 * w;
      // Набор высоты — грудь раскрыта; пике — ноги чуть сгибаются
      const climb = p.climb || 0;
      acc.chest[0] -= Math.max(0, climb) * 0.12 * w;
      // Ноги отстают от корпуса: в вираже их заносит наружу, на рывке вверх и вниз — вслед (flight.js)
      if (p.legX || p.legY) {
        const x = (p.legX || 0) * w, y = (p.legY || 0) * w;
        acc.hipL[2] += x; acc.hipR[2] += x; acc.spine[2] -= x * 0.35;
        acc.hipL[0] += y; acc.hipR[0] += y; acc.knL[0] += Math.abs(y) * 0.6; acc.knR[0] += Math.abs(y) * 0.8;
      }
      acc.knR[0] += Math.max(0, -climb) * 0.15 * w;
      // Ускорение (Shift, W+E/Q/F, рывок, гипер) — обе руки вытянуты вперёд, кулаки рядом
      const bk = Math.max(p.boost || 0, p.hyper || 0) * w;
      if (bk > 0.01) {
        mixArm(acc, 'L', [-3.0, 0, -0.11], [-0.05, 0, 0], bk);
        mixArm(acc, 'R', [-3.0, 0, 0.11], [-0.05, 0, 0], bk);
        acc.neck[0] -= 0.12 * bk;
      }
    }

    // От первого лица: обе руки согнуты перед грудью, кулаки впереди и чуть ниже глаз — их видно в кадре.
    // В разгоне руки и так вытянуты вперёд, удары и захваты ниже перекрывают эту стойку
    if (p.fp > 0.01) {
      const fk = p.fly || 0, bk = Math.max(p.boost || 0, p.hyper || 0) * fk;
      const kc = p.fp * (1 - fk), kf = p.fp * fk * (1 - bk);
      mixArm(acc, 'L', [-0.7, -0.1, 0.2], [-1.15, 0, 0], kc);
      mixArm(acc, 'R', [-0.7, 0.1, -0.2], [-1.15, 0, 0], kc);
      // В полёте корпус лежит по курсу: руки вытянуты вперёд, как в разгоне
      mixArm(acc, 'L', [-3.0, 0, -0.11], [-0.05, 0, 0], kf);
      mixArm(acc, 'R', [-3.0, 0, 0.11], [-0.05, 0, 0], kf);
    }

    // Голова смотрит туда, куда смотрит камера (на земле и в зависании)
    const lw = (p.stand / total + p.hover / total) * (1 - 0.7 * smoothstep(0, 6, p.hs || 0) * (p.gait || 0)) * (p.look ?? 1);
    acc.neck[1] += clamp(p.lookYaw || 0, -0.85, 0.85) * lw;
    acc.neck[0] += clamp(-(p.lookPitch || 0) * 0.5, -0.35, 0.4) * lw;

    // Дыхание / покачивание в воздухе
    const breathe = Math.sin(this.t * 2.2);
    acc.chest[0] += breathe * 0.02;
    acc.shL[2] += breathe * 0.03 * p.hover;
    acc.shR[2] -= breathe * 0.03 * p.hover;
    acc.knL[0] += Math.sin(this.t * 1.6) * 0.08 * p.hover;

    // Зарядка мощного удара: правый кулак отведён назад к бедру, левая ладонь раскрыта вперёд, к цели,
    // корпус скручен, голова держит цель. На земле — низкая стойка. Чем ближе полный заряд, тем сильнее дрожит рука
    if (p.charge > 0) {
      const k = smoothstep(0, 0.35, p.charge), full = smoothstep(0.9, 1.6, p.charge);
      const tr = Math.sin(this.t * 53) * 0.05 * full;
      mixArm(acc, 'R', [0.95 + 0.15 * full + tr, 0, -0.3], [-2.0 - 0.2 * full, 0, 0], k);
      mixArm(acc, 'L', [-1.3 - 0.1 * full, 0.15, 0.22], [-0.3, 0, 0], k);
      acc.spine[0] += 0.12 * k;
      acc.spine[1] += -0.55 * k;
      acc.chest[1] += -0.3 * k - 0.1 * full;
      acc.neck[1] += 0.55 * k + 0.1 * full;
      acc.neck[0] += 0.08 * k - 0.12 * full;
      const st = k * (p.stand || 0);
      acc.hipL[0] += -0.5 * st; acc.knL[0] += 0.75 * st;
      acc.hipR[0] += 0.3 * st; acc.knR[0] += 0.6 * st;
    }

    // Блок: перекрывает руки и корпус
    if (p.guard > 0.01) {
      const G = POSE.guard;
      mixArm(acc, 'L', G.shL, G.elL, p.guard);
      mixArm(acc, 'R', G.shR, G.elR, p.guard);
      for (const n of ['spine', 'chest', 'neck', 'hipL', 'knL', 'hipR', 'knR']) acc[n][0] += G[n][0] * p.guard;
    }

    // Держим тяжёлое над головой
    if (p.lift > 0.01) {
      mixArm(acc, 'L', [-2.85, 0, 0.32], [-0.55, 0, 0], p.lift);
      mixArm(acc, 'R', [-2.85, 0, -0.32], [-0.55, 0, 0], p.lift);
      acc.spine[0] -= 0.12 * p.lift;
    }
    // Несём человека на руках
    if (p.carry > 0.01) {
      mixArm(acc, 'L', [-1.2, 0, 0.1], [-1.1, 0, 0], p.carry);
      mixArm(acc, 'R', [-1.2, 0, -0.1], [-1.1, 0, 0], p.carry);
    }
    // Держит врага одной рукой за шею: рука вытянута вперёд
    if (p.grip > 0.01) mixArm(acc, 'R', [-1.72, 0, -0.08], [-0.06, 0, 0], p.grip);
    // Висит на чужой руке: своими вцепился в неё у горла
    if (p.choke > 0.01) {
      mixArm(acc, 'L', [-1.2, 0, 0.35], [-1.95, 0, 0], p.choke);
      mixArm(acc, 'R', [-1.2, 0, -0.35], [-1.95, 0, 0], p.choke);
      acc.neck[0] -= 0.35 * p.choke;
    }

    // Приветствие: рука поднята, ладонь машет
    if (p.wave > 0.01) {
      const s = Math.sin(this.t * 9);
      mixArm(acc, 'R', [-2.75, 0, -0.45 + s * 0.22], [-0.5 - s * 0.2, 0, 0], p.wave);
      acc.neck[0] -= 0.06 * p.wave;
    }
    // Ладонь вперёд: остановить машину
    if (p.palm > 0.01) {
      mixArm(acc, 'R', [-1.58, 0, -0.12], [-0.12, 0, 0], p.palm);
      acc.spine[0] += 0.06 * p.palm;
    }
    // Автограф: рука у груди, короткие росчерки
    if (p.sign > 0.01) {
      const s = Math.sin(this.t * 14);
      mixArm(acc, 'R', [-1.05 + s * 0.06, 0, -0.2 + s * 0.1], [-1.25, 0, 0], p.sign);
      mixArm(acc, 'L', [-0.95, 0, 0.25], [-1.35, 0, 0], p.sign);
      acc.neck[0] += 0.25 * p.sign;
    }
    // Бросок мяча: замах из-за головы и хлёсткий вынос руки вперёд
    if (p.throwT >= 0) {
      const t = p.throwT, k = smoothstep(0.3, 0.5, t), w = t < 0.75 ? smoothstep(0, 0.15, t) : 1 - smoothstep(0.75, 1, t);
      mixArm(acc, 'R', [lerp(-2.7, -1.15, k), 0, lerp(-0.35, -0.05, k)], [lerp(-1.8, -0.1, k), 0, 0], w);
      acc.spine[1] += lerp(-0.35, 0.3, k) * w;
      acc.spine[0] += lerp(-0.08, 0.18, k) * w;
      acc.shL[0] += -0.55 * w;
    }

    // Отозвался на удар
    if (p.reel) reelPose(acc, p.reel);

    // Удар сцены: герой или генерал в серии
    if (p.blow && p.blow.k > 0) blowPose(acc, p.blow.side, p.blow.f, p.blow.pitch || 0, p.blow.k, 1, p.blow.kind);

    // Удар
    if (p.punch && p.punch.heavy) {
      // В большом бою обычный удар тоже идёт всем телом: короткий замах, долгий проход и возврат
      const { side, t, pitch, hitAt } = p.punch;
      const f = t < hitAt ? 0.35 + 1.65 * (t / hitAt) : 2 + (t - hitAt) / (1 - hitAt);
      const air = 1 - p.stand / total;
      blowPose(acc, side, f, pitch, smoothstep(0, 0.08, t) * (1 - smoothstep(0.72, 1, t)), air, p.punch.kind);
    } else if (p.punch) {
      const { side, t, power, pitch } = p.punch;
      const s = side === 'R' ? 1 : -1;
      const strike = smoothstep(0.12, 0.3, t);
      const w = t < 0.75 ? 1 : 1 - smoothstep(0.75, 1, t);
      const windSh = [0.5, 0, s * -0.3], windEl = [-2.1, 0, 0];
      const hitSh = [-1.57 - pitch, 0, s * 0.12], hitEl = [-0.05, 0, 0];
      const sh = windSh.map((v, i) => lerp(v, hitSh[i], strike));
      const el = windEl.map((v, i) => lerp(v, hitEl[i], strike));
      mixArm(acc, side, sh, el, w);
      const twist = lerp(-0.35, 0.55 + power * 0.25, strike) * s * w;
      acc.spine[1] += twist * 0.6;
      acc.chest[1] += twist * 0.5;
      acc.pelvis[1] += twist * 0.2;
      // Вторая рука уходит назад для баланса
      const other = side === 'R' ? 'L' : 'R';
      acc['sh' + other][0] += 0.5 * strike * w;
      acc['el' + other][0] += -1.2 * w;
    }

    for (const n of JOINTS) {
      const a = acc[n];
      this.j[n].rotation.set(a[0], a[1], a[2]);
    }
    this.j.pelvis.position.y = 1.0 + (p.bob || 0) + this.runBob - 0.5 * Math.max(p.land || 0, (p.pet || 0) * 0.85);
    // Слой поз поверх рига (сюжет: рука к груди в «неуюте» космоса, позы сцен)
    this.overlay?.(this.j, dt);
    if (this.skinned) { this.skinned.sync(this); if (p.fist > 0.01) this.skinned.curl(p.fist); }
  }
}

// ---------------------------------------------------------------- походка
const TAU = Math.PI * 2;
const THIGH = 0.44, SHIN = 0.43, LEG = THIGH + SHIN, TOE = 0.17;
const fract = (x) => x - Math.floor(x);
// Периодический «колокол» вокруг фазы c шириной w
function bell(u, c, w) { const d = fract(u - c + 0.5) - 0.5; return Math.exp(-(d * d) / (2 * w * w)); }

// Параметры шага (runK 0 → ходьба, 1 → бег; sp — спринт)
function gaitParams(runK, sp) {
  const r = (walk, run, sprint) => lerp(walk, lerp(run, sprint, sp), runK);
  return {
    runK, sp,
    hipC: r(0.1, 0.15, 0.2), hipA: r(0.34, 0.55, 0.75),           // бедро: центр и размах (сгибание вперёд > 0)
    hipPeak: r(0.9, 0.84, 0.8),                                     // пик выноса бедра; в беге — раньше, потом «загребание» назад
    kStance: r(0.2, 0.5, 0.35), kSwing: r(1.0, 1.55, 2.1),         // колено: опора и мах
    kSwingAt: r(0.72, 0.64, 0.6), kBase: r(0.06, 0.12, 0.14),
    stanceEnd: r(0.62, 0.38, 0.3),                                  // конец опоры (отрыв носка)
    push: r(0.55, 0.7, 0.85),                                        // отталкивание носком
    swingAnk: r(-0.08, 0.2, 0.3),                                    // стопа в махе (относительно голени)
    flight: r(0, 0.035, 0.07),                                       // подлёт таза в беге
  };
}

// Углы одной ноги в фазе u: hip — сгибание вперёд, knee — сгибание, ank — голеностоп (+ носок вниз)
function gaitLeg(u, G) {
  const hip = G.hipC + G.hipA * Math.cos(TAU * (u - G.hipPeak));
  const knee = G.kBase + G.kStance * bell(u, 0.13, 0.07) + G.kSwing * bell(u, G.kSwingAt, 0.12);
  // Стопа в опоре: пятка → ровно → подъём на носок; угол стопы к земле
  const foot = -0.22 * bell(u, 0.0, 0.035) * (1 - G.runK * 0.8) + G.push * bell(u, G.stanceEnd - 0.03, 0.06);
  const uu = u > 0.9 ? u - 1 : u;
  const contact = smoothstep(-0.06, 0.0, uu) * (1 - smoothstep(G.stanceEnd - 0.02, G.stanceEnd + 0.07, uu));
  // В опоре голеностоп держит стопу на земле; в махе — свободная стопа
  const ankStance = foot + hip - knee;
  const ank = lerp(G.swingAnk, ankStance, contact);
  return { hip, knee, ank, foot, contact, u };
}
function legReach(l) {
  return THIGH * Math.cos(l.hip) + SHIN * Math.cos(l.hip - l.knee) + TOE * Math.max(0, Math.sin(l.foot)) * l.contact;
}
// Смещение таза по высоте: в опоре — по вытянутости опорной ноги, в полёте — дуга
function gaitPelvis(uL, uR, L, R, G) {
  const se = G.stanceEnd;
  const inL = uL < se, inR = uR < se;
  if (inL || inR) return Math.max(inL ? legReach(L) : -9, inR ? legReach(R) : -9) - LEG;
  const u = uL < 0.5 ? uL : uR;              // фаза после отрыва последней ноги
  const s = clamp((u - se) / Math.max(0.05, 0.5 - se), 0, 1);
  const y0 = legReach(gaitLeg(se, G)) - LEG, y1 = legReach(gaitLeg(0, G)) - LEG;
  return lerp(y0, y1, s) + G.flight * 4 * s * (1 - s);
}

// Плавно ведёт плечо и локоть руки к заданной позе
function mixArm(acc, side, sh, el, w) {
  const A = acc['sh' + side], B = acc['el' + side];
  for (let i = 0; i < 3; i++) {
    A[i] = lerp(A[i], sh[i], w);
    B[i] = lerp(B[i], el[i], w);
  }
}

// Рельеф (bump) по процедурной карте высот h (в метрах) — без текстур.
// Метод Mikkelsen: производные позиции и высоты по экрану дают наклон нормали.
export const BUMP_GLSL = `
  vec3 heroBump(vec3 pos, vec3 n, float h) {
    vec3 dpx = dFdx(pos), dpy = dFdy(pos);
    float dhx = dFdx(h), dhy = dFdy(h);
    vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    vec3 o = abs(det) * n - sign(det) * (dhx * r1 + dhy * r2);
    float l = length(o);
    return l > 1e-12 ? o / l : n;
  }`;

// Лепка тела и лица прямо из вершин базовой модели (в исходной позе, до скиннинга):
// атлетичная фигура (плечи, грудь, спина V-силуэтом, руки, ноги, узкая талия) и мужественное
// лицо (широкая чёткая челюсть, квадратный подбородок, скулы, надбровные дуги).
// Смещения — вдоль нормалей и «раздвиганием» по X; всё плавно затухает (без швов и складок).
// hero — лицо героя: тоньше и правильнее (Ксарг и жители Тарвэна лепятся без него)
export function sculptBody(sk, body, eyes, hero = false) {
  const g = body.geometry, P = g.attributes.position, N = g.attributes.normal;
  g.computeBoundingBox();
  const u = (g.boundingBox.max.y - g.boundingBox.min.y) / 1.88;
  const B = (n) => sk.byName[n] ? sk.bindLocal(n, body).divideScalar(u) : null;
  const bones = {};
  for (const n of ['Hips', 'Spine', 'Spine2', 'Neck', 'Head', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
    'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']) bones[n] = B(n);
  const head = bones.Head, neck = bones.Neck, chest = bones.Spine2, hips = bones.Hips;
  // Глаза (метры): высота и ширина посадки — ориентир для лепки лица
  let eyeY = head.y + 0.06, eyeZ = head.z + 0.09, eyeR = 0.012, eyeMid = head.x, eyeDX = 0.032;
  if (eyes.length) {
    const box = new THREE.Box3();
    for (const m of eyes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(sk.meshInv.get(m).clone().invert()).applyMatrix4(sk.meshInv.get(body))); }
    eyeY = (box.min.y + box.max.y) / 2 / u; eyeZ = box.max.z / u;
    eyeR = (box.max.y - box.min.y) / 2 / u;
    eyeMid = (box.min.x + box.max.x) / 2 / u;
    eyeDX = Math.max(0.02, (box.max.x - box.min.x) / 2 / u - eyeR);
  }
  const gauss = (d, r) => Math.exp(-(d / r) * (d / r));
  const seg = (p, a, b) => {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz)));
    return { d: Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t, p.z - a.z - abz * t), t };
  };
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.set(P.getX(i) / u, P.getY(i) / u, P.getZ(i) / u);
    n.set(N.getX(i), N.getY(i), N.getZ(i));
    let push = 0, sx = 1, dz = 0, dy = 0, ox = 0;
    const cx = p.x - hips.x, side = Math.sign(cx) || 1;
    const front = Math.max(0, n.z), up = Math.max(0, n.y);
    const isHead = p.y > neck.y + 0.02 && Math.abs(cx) < 0.13;
    if (!isHead) {
      // ---- тело
      for (const s of ['Left', 'Right']) {
        const arm = bones[s + 'Arm'], fore = bones[s + 'ForeArm'], hand = bones[s + 'Hand'];
        const upLeg = bones[s + 'UpLeg'], leg = bones[s + 'Leg'], foot = bones[s + 'Foot'];
        if (arm) push += 0.013 * gauss(p.distanceTo(arm), 0.085);                         // дельты
        if (arm && fore) { const q = seg(p, arm, fore); push += 0.009 * gauss(q.d, 0.07) * Math.sin(Math.PI * q.t); } // бицепс/трицепс
        if (fore && hand) { const q = seg(p, fore, hand); push += 0.005 * gauss(q.d, 0.06) * Math.sin(Math.PI * Math.min(1, q.t * 1.6)); } // предплечья
        if (upLeg && leg) { const q = seg(p, upLeg, leg); push += 0.011 * gauss(q.d, 0.1) * Math.sin(Math.PI * q.t) * (0.6 + 0.4 * front); } // бёдра
        if (leg && foot) { const q = seg(p, leg, foot); push += 0.008 * gauss(q.d, 0.08) * Math.max(0, Math.sin(Math.PI * q.t * 1.4)) * Math.max(0, -n.z); } // икры
      }
      // Грудные: две массы спереди
      for (const sgn of [-1, 1]) {
        const c = new THREE.Vector3(chest.x + sgn * 0.085, chest.y + 0.02, chest.z + 0.06);
        push += 0.012 * gauss(p.distanceTo(c), 0.085) * front;
      }
      // Широчайшие — V-силуэт; трапеции — мощная шея
      const latY = THREE.MathUtils.smoothstep(p.y, hips.y + 0.12, chest.y - 0.02) * (1 - THREE.MathUtils.smoothstep(p.y, chest.y + 0.08, chest.y + 0.14));
      push += 0.009 * latY * Math.max(0, Math.abs(n.x) - 0.3) * (Math.abs(cx) < 0.22 ? 1 : 0);
      if (neck) push += 0.008 * gauss(Math.hypot(Math.abs(cx) - 0.07, p.y - (neck.y - 0.05)), 0.06) * up;
      // Талия уже (вес ~55%): лёгкое втягивание по бокам и спереди
      push -= 0.007 * gauss(p.y - (hips.y + 0.16), 0.06) * (Math.abs(cx) < 0.2 ? 1 : 0);
    } else {
      // ---- лицо (только передняя часть головы)
      const hx = p.x - head.x, ax = Math.abs(hx), fz = THREE.MathUtils.smoothstep(p.z, head.z - 0.02, head.z + 0.05);
      // Челюсть шире и чётче: раздвигаем нижнюю треть лица
      const jaw = gauss(p.y - (eyeY - 0.105), 0.026) * fz;
      sx += (hero ? 0.03 : 0.05) * jaw;
      if (hero) {
        // Середина лица уже (под скулами), переносица прямая, нос чуть тоньше
        sx -= 0.035 * gauss(p.y - (eyeY - 0.055), 0.03) * fz;
        dz += 0.0022 * gauss(p.y - (eyeY - 0.008), 0.016) * gauss(ax, 0.008) * fz;
        sx -= 0.06 * gauss(p.y - (eyeY - 0.04), 0.022) * gauss(ax, 0.016) * fz;
        // Глаза крупнее: веки вокруг каждого глаза раздвигаются от его центра (яблоко увеличено — growEyes)
        const lidZ = THREE.MathUtils.smoothstep(p.z, eyeZ - 0.03, eyeZ - 0.008);
        for (const sg of [-1, 1]) {
          const qx = p.x - (eyeMid + sg * eyeDX), qy = p.y - eyeY;
          const w = (EYE_GROW - 1) * 1.25 * gauss(Math.hypot(qx, qy), eyeR * 1.7) * lidZ;
          ox += qx * w; dy += qy * w;
        }
      }
      // Квадратный подбородок: вперёд, чуть вниз и шире
      const chin = gauss(p.y - (eyeY - 0.13), 0.018) * gauss(ax, 0.03) * fz;
      dz += 0.006 * chin; dy -= 0.002 * chin; sx += 0.04 * chin;
      // Скулы и впадины под ними
      push += 0.0045 * gauss(p.y - (eyeY - 0.025), 0.014) * gauss(ax - 0.052, 0.014) * fz;
      push -= 0.0045 * gauss(p.y - (eyeY - 0.06), 0.015) * gauss(ax - 0.045, 0.015) * fz;
      // Надбровные дуги
      dz += 0.0032 * gauss(p.y - (eyeY + 0.021), 0.009) * gauss(ax - 0.03, 0.03) * THREE.MathUtils.smoothstep(p.z, eyeZ - 0.03, eyeZ);
    }
    const x = (head && isHead ? head.x + (p.x - head.x) * sx : p.x) + ox;
    P.setXYZ(i, (x + n.x * push) * u, (p.y + n.y * push + dy) * u, (p.z + n.z * push + dz) * u);
  }
  P.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
}

// Ягодицы меньше: всё, что выступает назад за линию «поясница — задняя сторона бедра», прижато к ней.
// Ноги, спина и бока не меняются
const HIP_KEEP = 0.27, HIP_SOFT = 0.012;   // сколько остаётся от выступа; м: у самой линии переход плавный, без ребра
function slimHips(sk, body) {
  const g = body.geometry, P = g.attributes.position, { u, hips } = bodyRefs(sk, body);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) / u - hips.x, y = P.getY(i) / u - hips.y, z = P.getZ(i) / u - hips.z;
    if (Math.abs(x) > 0.24 || y < -0.3 || y > 0.12) continue;
    const back = THREE.MathUtils.mapLinear(y, 0.1, -0.24, -0.068, -0.1), d = back - z;
    if (d <= 0) continue;
    const to = HIP_KEEP * d + (1 - HIP_KEEP) * HIP_SOFT * (1 - Math.exp(-d / HIP_SOFT));
    const w = THREE.MathUtils.smoothstep(y, -0.3, -0.2) * (1 - THREE.MathUtils.smoothstep(y, 0.07, 0.12));
    P.setZ(i, (hips.z + z + (d - to) * w) * u);
  }
  P.needsUpdate = true;
  g.computeVertexNormals();
}

// Глаза героя крупнее: каждое глазное яблоко растёт от своего центра (веки раскрывает sculptBody)
const EYE_GROW = 1.12;
function growEyes(mesh, k) {
  const g = mesh.geometry, P = g.attributes.position;
  g.computeBoundingBox();
  const bb = g.boundingBox, R = (bb.max.y - bb.min.y) / 2, mid = (bb.min.x + bb.max.x) / 2;
  const cx = Math.max(0, (bb.max.x - bb.min.x) / 2 - R), cy = (bb.min.y + bb.max.y) / 2, cz = bb.max.z - R;
  for (let i = 0; i < P.count; i++) {
    const ex = mid + Math.sign(P.getX(i) - mid) * cx;
    P.setXYZ(i, ex + (P.getX(i) - ex) * k, cy + (P.getY(i) - cy) * k, cz + (P.getZ(i) - cz) * k);
  }
  P.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

// Точки скелета в исходной позе в координатах сетки, переведённые в метры
export function bodyRefs(sk, mesh) {
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  const u = (bb.max.y - bb.min.y) / 1.88; // единиц сетки на метр
  const L = (n) => sk.bindLocal(n, mesh).divideScalar(u);
  return {
    u, top: bb.max.y / u, minY: bb.min.y / u,
    head: L('Head'), neck: L('Neck'), chest: L('Spine2'), hips: L('Hips'),
    fore: L('LeftForeArm'), hand: L('LeftHand'), knee: L('LeftLeg'), foot: L('LeftFoot'),
  };
}

// Зона волос (та же формула, что и в шейдере): > 0 — волосы, значение растёт к макушке.
// Раньше линия на висках шла почти по темени (лысые бока, «шлем» сверху): теперь виски опускаются к уху (HAIR_TEMPLE)
const HAIR_SIDE = 0.6, HAIR_TEMPLE = 0.42;
function hairZone(R, x, y, z) {
  if (y < R.neck.y + 0.015 || Math.abs(x - R.head.x) > 0.4) return -1;
  const t = (y - R.head.y) / Math.max(R.top - R.head.y, 1e-3);
  const back = THREE.MathUtils.clamp((R.head.z - z) / 0.08 + HAIR_SIDE, 0, 1);
  // Спереди — линия лба, сбоку — над ушами (не выше), сзади — низко
  const ax = Math.abs(x - R.head.x);
  const front = lerp(0.72 + 0.05 * smoothstep(0.012, 0.04, ax), HAIR_TEMPLE, smoothstep(0.045, 0.074, ax));
  return t - lerp(front, 0.05, back * back) - earCut(R.head, x, y, z);
}

// Уши не под волосами: вокруг уха волос сходит на нет (та же формула в шейдере костюма)
function earCut(H, x, y, z) {
  const d = Math.hypot((y - H.y - EAR.y) / EAR.ry, (z - H.z - EAR.z) / EAR.rz);
  return 0.5 * smoothstep(1.4, 0.85, d) * smoothstep(0.052, 0.068, Math.abs(x - H.x));
}
const EAR = { y: 0.105, ry: 0.045, z: -0.02, rz: 0.032 };

// Костюм рисуется шейдером по зонам тела (в координатах исходной позы сетки):
// белый костюм с V-образными панелями и красной окантовкой, тёмно-красные кожаные
// перчатки, сапоги и пояс, золотые кромки и пряжка, своя эмблема — круг с вытянутой
// звездой надежды. Ткань, швы и эмблема имеют рельеф. Лицо, брови, волосы.
function createSuitMaterial(sk, mesh, eyes) {
  const R = bodyRefs(sk, mesh);
  // Центр левого глаза в метрах (для бровей)
  let eye = new THREE.Vector3(0.035, R.head.y + 0.06, R.head.z + 0.09);
  if (eyes.length) {
    // Оба глаза могут быть одной сеткой: берём общий габарит и радиус глаза
    const toBody = sk.meshInv.get(mesh), box = new THREE.Box3();
    for (const m of eyes) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox.clone().applyMatrix4(sk.meshInv.get(m).clone().invert()).applyMatrix4(toBody));
    }
    box.min.divideScalar(R.u); box.max.divideScalar(R.u);
    const er = (box.max.y - box.min.y) / 2;
    eye = new THREE.Vector3(R.head.x + Math.max(0.02, (box.max.x - box.min.x) / 2 - er), (box.min.y + box.max.y) / 2, box.max.z - er);
  }

  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.62, metalness: 0.0, sheen: 0.45, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.26, 0.26, 0.27) });
  // 1 — форма спасателя вместо костюма (сюжет, глава 1); меняется без пересборки шейдера
  mat.userData.uCivil = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uHead: { value: R.head }, uNeckY: { value: R.neck.y }, uTop: { value: R.top },
      uChest: { value: R.chest }, uHipsY: { value: R.hips.y }, uCivil: mat.userData.uCivil, uElbowX: { value: Math.abs(R.fore.x - R.chest.x) }, uKneeY: { value: R.knee.y },
      uBracerX: { value: R.fore.x + (R.hand.x - R.fore.x) * 0.42 },
      uBootY: { value: R.knee.y - (R.knee.y - R.foot.y) * 0.38 },
      uU: { value: R.u }, uEye: { value: eye }, uFootTop: { value: R.minY + 0.08 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nvarying vec3 vBindN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;\nvBindN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBind;
        varying vec3 vBindN;
        uniform vec3 uHead, uChest, uEye;
        uniform float uNeckY, uTop, uHipsY, uBracerX, uBootY, uU, uFootTop, uCivil, uElbowX, uKneeY;
        float zoneRed = 0.0, zoneSkin = 0.0, zoneHair = 0.0, zoneGold = 0.0, suitH = 0.0;
        ${BUMP_GLSL}
        float segDist(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a, ba = b - a;
          return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vBind / uU;          // метры
          if (p.y < uFootTop) discard;  // ступня спрятана под сапогом
          vec3 nb = normalize(vBindN);
          // Цвета в линейном пространстве
          // Графит и винный: тёмная ткань, глубокий винный, матовое серебро
          vec3 white = vec3(0.034, 0.037, 0.042);   // графит (V-вставка)
          vec3 pearl = vec3(0.052, 0.055, 0.061);   // графит светлее (боковые панели)
          vec3 red = vec3(0.115, 0.011, 0.022);     // винный
          vec3 gold = vec3(0.56, 0.57, 0.6);        // матовое серебро
          vec3 skin = vec3(0.45, 0.272, 0.19);     // светлая европейская кожа
          vec3 hair = vec3(0.05, 0.026, 0.012);   // тёмно-каштановые волосы
          // Размер пикселя на поверхности — мелкий рельеф гасим вдали (без ряби)
          float px = length(fwidth(p));
          float fine = 1.0 - smoothstep(0.0008, 0.0025, px);

          // ---- V-панели корпуса: от плеч к поясу, спереди и сзади ----
          float beltY = uHipsY + 0.11;
          vec2 vA = vec2(sign(p.x - uChest.x) * 0.19 + uChest.x, uNeckY - 0.04);
          vec2 vB = vec2(uChest.x, beltY + 0.035);
          float torso = step(beltY, p.y) * step(p.y, uNeckY - 0.02) * step(abs(p.x - uChest.x), 0.23);
          float vd = segDist(p.xy, vA, vB);
          float piping = torso * (1.0 - smoothstep(0.0025, 0.0045, vd));
          float k = clamp((p.y - vB.y) / (vA.y - vB.y), 0.0, 1.0);
          float inside = torso * step(abs(p.x - uChest.x), k * 0.19);
          vec3 col = mix(pearl, white, max(inside, 1.0 - torso));
          col = mix(col, white * 0.94, (1.0 - torso) * step(uBootY, p.y) * smoothstep(0.3, 0.9, abs(nb.x)) * 0.5);
          suitH += piping * 0.0012 - torso * (1.0 - smoothstep(0.004, 0.007, vd)) * 0.0004;

          // ---- Перчатки с наручами и сапоги: кожа с зерном, золотая кромка ----
          float bracer = step(uBracerX, abs(p.x));
          float boot = step(p.y, uBootY);
          zoneRed = max(bracer, boot);
          float trim = max(1.0 - smoothstep(0.004, 0.007, abs(abs(p.x) - uBracerX)),
                           1.0 - smoothstep(0.004, 0.007, abs(p.y - uBootY)));
          zoneGold = max(zoneGold, trim);
          suitH += trim * 0.0018 + zoneRed * 0.0015;

          // ---- Пояс с пряжкой ----
          float bd = abs(p.y - beltY);
          float belt = step(bd, 0.03) * step(abs(p.x - uChest.x), 0.21) * (1.0 - bracer);
          zoneRed = max(zoneRed, belt);
          float front = smoothstep(0.2, 0.6, nb.z);
          float buckle = belt * front * step(length(vec2(p.x - uChest.x, p.y - beltY) / vec2(1.4, 1.0)), 0.026);
          zoneGold = max(zoneGold, buckle);
          suitH += belt * 0.002 + buckle * 0.0025 - belt * (1.0 - smoothstep(0.024, 0.03, bd)) * 0.0;
          zoneRed = max(zoneRed, piping);

          // ---- Эмблема: тёмно-красный круг, золотой обод, белая звезда надежды ----
          vec2 e = p.xy - vec2(uChest.x, uChest.y + 0.05);
          float ef = step(uChest.z + 0.02, p.z) * smoothstep(0.0, 0.3, nb.z);
          float r = length(e);
          float disc = ef * (1.0 - smoothstep(0.075, 0.078, r));
          float ring = ef * (1.0 - smoothstep(0.0035, 0.006, abs(r - 0.073)));
          vec2 q = abs(e) / vec2(0.027, 0.06);
          float star = ef * (1.0 - smoothstep(0.92, 1.0, pow(q.x, 0.55) + pow(q.y, 0.55)));
          col = mix(col, red, disc);
          col = mix(col, vec3(0.5, 0.51, 0.54), star);
          zoneGold = max(zoneGold, ring);
          suitH += disc * 0.0016 + ring * 0.001 + star * 0.0012;

          // ---- Ткань: мелкое плетение (только белые части) ----
          float suitZone = (1.0 - zoneRed) * (1.0 - zoneGold) * (1.0 - disc);
          float weave = sin(p.x * 2600.0) * sin(p.y * 2600.0 + p.z * 900.0);
          suitH += weave * 0.0002 * fine * suitZone;
          // Кожа: зерно
          float grain = fract(sin(dot(floor(p * 900.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
          suitH += (grain - 0.5) * 0.00012 * fine * zoneRed;

          // ---- Форма спасателя: красная футболка с коротким рукавом, тёмные шорты; шея, руки и голени открыты ----
          float civSkin = 0.0;
          if (uCivil > 2.5) {
            // ---- Боди Ксаррона (3): та же чёрная ткань, но облегающая и без брони. Тонкие золотые линии по V-панелям,
            // бокам корпуса и ног, по верху рук, у ворота, на талии и по краю перчаток и сапог; на груди — звезда Вэйр ----
            red = vec3(0.012, 0.012, 0.015);    // перчатки и сапоги — та же чернь, чуть глаже
            gold = vec3(0.6, 0.42, 0.13);
            float ax = abs(p.x - uChest.x);
            col = mix(vec3(0.012, 0.012, 0.016), vec3(0.0065, 0.007, 0.0095), max(inside, 1.0 - torso));
            float th = 1.0 - smoothstep(0.0011, 0.0024, vd);
            float lineV = torso * th;
            float collar = step(ax, 0.075) * (1.0 - smoothstep(0.0011, 0.0024, abs(p.y - (uNeckY - 0.012)))) * step(-0.1, nb.z);
            float waist = step(ax, 0.21) * (1.0 - bracer) * (1.0 - smoothstep(0.0011, 0.0024, bd));
            // Швы по нормали: бок корпуса и ног (наружу), верх рук
            float edgeZ = 1.0 - smoothstep(0.035, 0.075, abs(nb.z));
            float sideSeam = edgeZ * step(0.75, abs(nb.x)) * step(0.0, (p.x - uChest.x) * nb.x) * step(ax, 0.25) * step(uBootY, p.y) * step(p.y, uNeckY - 0.13);
            float armTop = edgeZ * step(0.75, nb.y) * step(0.26, ax) * (1.0 - bracer);
            float cuff = max(1.0 - smoothstep(0.0012, 0.0026, abs(abs(p.x) - uBracerX)), 1.0 - smoothstep(0.0012, 0.0026, abs(p.y - uBootY)));
            float lines = max(max(max(lineV, collar), max(waist, cuff)), max(sideSeam, armTop));
            zoneRed = max(bracer, boot);
            zoneGold = max(lines, star);
            col = mix(col, gold, star);
            // Облегающая ткань: мелкий рубчик поперёк, линии чуть выступают
            suitH = (sin(p.y * 1700.0 + p.x * 300.0) * 0.00012 * fine) * (1.0 - zoneRed) + lines * 0.0006 + star * 0.0014 + zoneRed * 0.0006;
          } else if (uCivil > 1.5) {
            // ---- Тёмная форма Ксаррона (2): почти чёрная плотная ткань под горло, тёмная бронза на плечах,
            // наручах, поясе и сапогах, тонкий бронзовый кант, на груди — золотая звезда дома Вэйр без круга ----
            red = vec3(0.16, 0.095, 0.04);      // тёмная бронза (металл: на свету темнеет, бликует медью)
            gold = vec3(0.6, 0.42, 0.13);       // золото Вэйр
            float ax = abs(p.x - uChest.x);
            col = mix(vec3(0.016, 0.016, 0.02), vec3(0.009, 0.0095, 0.012), max(inside, 1.0 - torso));
            // Стёганые горизонтальные швы на корпусе — строгая выправка Тарвэна
            float quilt = torso * (1.0 - inside) * (1.0 - smoothstep(0.0015, 0.003, abs(fract(p.y * 22.0) - 0.5) / 22.0));
            col *= 1.0 - 0.35 * quilt;
            // Наплечники: от основания шеи до плеча, сверху
            float pauld = step(uNeckY - 0.11, p.y) * step(p.y, uNeckY + 0.06) * smoothstep(0.11, 0.135, ax) * step(ax, 0.3) * smoothstep(-0.2, 0.3, nb.y);
            zoneRed = max(max(bracer, boot), max(belt, pauld));
            zoneGold = max(max(trim, buckle), star);
            col = mix(col, gold, star);
            suitH = suitH * (1.0 - disc) + star * 0.0014 + pauld * 0.0022 - quilt * 0.0003 * fine;
          } else if (uCivil > 0.5) {
            float ax = abs(p.x - uChest.x);
            // Круглый ворот у основания шеи (спереди чуть ниже), плечи закрыты
            float shirtTop = mix(uNeckY - 0.004 - 0.018 * smoothstep(0.2, 0.8, nb.z) * (1.0 - smoothstep(0.0, 0.07, ax)), uNeckY + 0.2, smoothstep(0.06, 0.11, ax));
            float sleeve = mix(0.2, uElbowX, 0.55), waist = beltY - 0.05;
            float arm = step(sleeve, ax);
            float shirt = step(waist, p.y) * step(p.y, shirtTop) * (1.0 - arm);
            float shin = step(p.y, uKneeY + 0.07) * (1.0 - arm);
            civSkin = max(max(arm, step(shirtTop, p.y)), shin);
            // Кромка рукава и ворота, светлый крест спасателя на груди слева
            float hem = shirt * max(1.0 - smoothstep(0.004, 0.008, sleeve - ax), 1.0 - smoothstep(0.004, 0.008, shirtTop - p.y));
            vec2 cq = abs(p.xy - vec2(uChest.x + 0.085, uChest.y + 0.07));
            float mark = shirt * step(uChest.z + 0.02, p.z) * smoothstep(0.2, 0.5, nb.z) * step(min(cq.x, cq.y), 0.006) * step(max(cq.x, cq.y), 0.02);
            col = mix(vec3(0.018, 0.022, 0.034), vec3(0.42, 0.028, 0.022) * (1.0 - 0.18 * hem), shirt);
            col = mix(col, vec3(0.62, 0.62, 0.6), mark);
            // Хлопок: мягкие складки; на штанах — вдоль ноги
            suitH = (sin(p.x * 900.0 + p.y * 140.0) * 0.00025 + sin(p.y * 520.0) * 0.0002 * (1.0 - shirt)) * fine * (1.0 - civSkin) + hem * 0.0008;
            zoneRed = 0.0;
            zoneGold = 0.0;
          }

          // ---- Лицо, брови, волосы ----
          zoneSkin = max(step(uNeckY + 0.015, p.y) * step(abs(p.x - uHead.x), 0.4), civSkin);
          float t = (p.y - uHead.y) / max(uTop - uHead.y, 1e-3);
          float back = clamp((uHead.z - p.z) / 0.08 + ${HAIR_SIDE.toFixed(3)}, 0.0, 1.0);
          float hFront = mix(0.72 + 0.05 * smoothstep(0.012, 0.04, abs(p.x - uHead.x)), ${HAIR_TEMPLE.toFixed(3)}, smoothstep(0.045, 0.074, abs(p.x - uHead.x)));
          float earD = length(vec2((p.y - uHead.y - ${EAR.y.toFixed(3)}) / ${EAR.ry.toFixed(3)}, (p.z - uHead.z - (${EAR.z.toFixed(3)})) / ${EAR.rz.toFixed(3)}));
          float earC = 0.5 * smoothstep(1.4, 0.85, earD) * smoothstep(0.052, 0.068, abs(p.x - uHead.x));
          float hairLine = mix(hFront, 0.05, back * back) + earC + (fract(sin(p.x * 251.7) * 437.5) - 0.5) * 0.02;
          zoneHair = zoneSkin * smoothstep(hairLine - 0.015, hairLine + 0.015, t);
          zoneHair *= mix(0.85, 1.0, smoothstep(0.04, 0.16, t));    // короткий затылок
          // Брови: густые, низко над глазом, почти прямые — лишь чуть опускаются к внешнему краю
          float ex = abs(uEye.x - uHead.x);
          float dx = abs(p.x - uHead.x) - ex;
          float browY = uEye.y + 0.0195 + 0.002 * (1.0 - (dx / 0.024) * (dx / 0.024)) - dx * 0.03;
          float bw = mix(0.0064, 0.0034, clamp(dx / 0.022 * 0.5 + 0.5, 0.0, 1.0));
          float brow = zoneSkin * step(uEye.z - 0.02, p.z) * (1.0 - smoothstep(0.017, 0.023, abs(dx + 0.002)))
                       * (1.0 - smoothstep(bw * 0.5, bw, abs(p.y - browY)));
          brow *= 0.82 + 0.18 * fract(sin(p.x * 3100.0 + p.y * 1700.0) * 43758.5);
          zoneHair = max(zoneHair, brow * 0.95);
          // Лёгкий румянец на щеках и губах
          // (пятном на скуле, а не полосой через всё лицо)
          float cheek = zoneSkin * exp(-pow((p.y - (uEye.y - 0.032)) / 0.02, 2.0)) * exp(-pow((abs(p.x - uHead.x) - 0.048) / 0.02, 2.0));
          vec3 skinC = mix(skin, skin * vec3(1.08, 0.9, 0.87), cheek * 0.45);
          // Нос и уши чуть розовее, губы — темнее и теплее
          float fdx = abs(p.x - uHead.x);
          float nose = zoneSkin * smoothstep(0.012, 0.0, fdx) * smoothstep(0.03, 0.0, abs(p.y - (uEye.y - 0.035))) * step(uEye.z, p.z);
          skinC = mix(skinC, skin * vec3(1.12, 0.86, 0.84), nose * 0.5);
          float lips = zoneSkin * smoothstep(0.026, 0.016, fdx) * smoothstep(0.009, 0.003, abs(p.y - (uEye.y - 0.083))) * step(uEye.z - 0.012, p.z);
          skinC = mix(skinC, skinC * vec3(0.9, 0.68, 0.64), lips * 0.6);
          // Лёгкая тень щетины на челюсти, подбородке и над губой
          float faceFront = smoothstep(uEye.z - 0.075, uEye.z - 0.035, p.z);
          // (в футболке шея открыта ниже — щетина сходит на нет плавно, без светлой полосы у ворота)
          float stubLow = mix(uNeckY + 0.02, uNeckY - 0.06, step(0.5, uCivil) * step(uCivil, 1.5));
          float stub = zoneSkin * faceFront * smoothstep(uEye.y - 0.06, uEye.y - 0.105, p.y) * smoothstep(stubLow, uNeckY + 0.07, p.y) * (1.0 - lips);
          stub = max(stub, 0.6 * zoneSkin * faceFront * smoothstep(0.03, 0.02, fdx) * smoothstep(0.006, 0.0, abs(p.y - (uEye.y - 0.071))));
          float stubN = fract(sin(dot(floor(p * 2200.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
          skinC = mix(skinC, skinC * vec3(0.72, 0.71, 0.76), stub * (0.26 + 0.18 * stubN));
          // Объём лица: тени глазниц, под скулами, под челюстью, у крыльев носа; линия губ
          float sockets = zoneSkin * faceFront * exp(-pow((p.y - (uEye.y + 0.007)) / 0.012, 2.0)) * exp(-pow((fdx - ex) / 0.02, 2.0));
          float underCheek = zoneSkin * faceFront * exp(-pow((p.y - (uEye.y - 0.058)) / 0.014, 2.0)) * exp(-pow((fdx - 0.05) / 0.014, 2.0));
          // под челюстью — только ниже рта (ступенькой на уровне носа через щёки шла резкая черта)
          float underJaw = zoneSkin * smoothstep(-0.15, -0.65, nb.y) * smoothstep(uEye.y - 0.085, uEye.y - 0.115, p.y);
          float nostril = zoneSkin * exp(-pow((p.y - (uEye.y - 0.055)) / 0.006, 2.0)) * exp(-pow((fdx - 0.014) / 0.006, 2.0)) * step(uEye.z - 0.01, p.z);
          float mouthLine = zoneSkin * exp(-pow((p.y - (uEye.y - 0.0835)) / 0.0018, 2.0)) * smoothstep(0.024, 0.014, fdx) * step(uEye.z - 0.012, p.z);
          float lid = zoneSkin * faceFront * exp(-pow((p.y - (uEye.y + 0.009)) / 0.0026, 2.0)) * exp(-pow((fdx - ex) / 0.017, 2.0));
          skinC *= 1.0 - 0.2 * sockets - 0.05 * underCheek - 0.3 * underJaw - 0.35 * nostril - 0.3 * mouthLine - 0.4 * lid;

          col = mix(col, red * (1.0 + grain * 0.12), zoneRed);
          col = mix(col, gold, zoneGold);
          col = mix(col, skinC, zoneSkin);
          col = mix(col, hair * (0.85 + 0.3 * fract(sin(dot(floor(p.xz * 300.0), vec2(12.9, 78.2))) * 4375.5)), zoneHair);
          suitH *= 1.0 - zoneSkin;
          diffuseColor.rgb = col;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.42, step(2.5, uCivil));    // боди — глаже ткани костюма
        roughnessFactor = mix(roughnessFactor, 0.33, zoneRed);
        roughnessFactor = mix(roughnessFactor, 0.38, zoneGold);
        roughnessFactor = mix(roughnessFactor, 0.44, zoneSkin);
        roughnessFactor = mix(roughnessFactor, 0.75, zoneHair);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 1.0, zoneGold * (1.0 - zoneSkin));
        metalnessFactor = mix(metalnessFactor, 0.85, zoneRed * step(1.5, uCivil) * step(uCivil, 2.5) * (1.0 - zoneSkin));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = heroBump(-vViewPosition, normal, suitH);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.sheenColor *= (1.0 - zoneSkin) * (1.0 - zoneRed) * (1.0 - zoneHair) * (1.0 - zoneGold);
        // Кожа: тёплое «подповерхностное» свечение по краям (свет проходит сквозь уши, нос)
        material.sheenColor += vec3(0.12, 0.04, 0.025) * zoneSkin * (1.0 - zoneHair);
        material.sheenRoughness = mix(material.sheenRoughness, 0.35, zoneSkin);`);
  };
  return mat;
}

// Объёмная причёска: участок кожи головы в зоне волос «выдавливается» по нормалям
// (сильнее к макушке и надо лбом — зачёс назад) и становится отдельной сеткой
// на том же скелете, поэтому двигается вместе с головой.
function buildHair(sk, body) {
  const R = bodyRefs(sk, body);
  const g = body.geometry, P = g.attributes.position, N = g.attributes.normal;
  const zone = new Float32Array(P.count), crown = new Float32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    zone[i] = hairZone(R, P.getX(i) / R.u, P.getY(i) / R.u, P.getZ(i) / R.u);
    crown[i] = (P.getY(i) / R.u - R.head.y) / Math.max(R.top - R.head.y, 1e-3);
  }
  const idx = g.index ? g.index.array : [...Array(P.count).keys()];
  const remap = new Map(), tris = [];
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k], b = idx[k + 1], c = idx[k + 2];
    if (Math.min(zone[a], zone[b], zone[c]) < -0.012) continue;
    for (const v of [a, b, c]) {
      if (!remap.has(v)) remap.set(v, remap.size);
      tris.push(remap.get(v));
    }
  }
  if (!tris.length) return;
  const n = remap.size;
  const pos = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  for (const [v, j] of remap) {
    const x = P.getX(v) / R.u, y = P.getY(v) / R.u, z = P.getZ(v) / R.u;
    // Ровная короткая классическая стрижка: волос одной толщины по всей голове (бока и затылок — ~1 см,
    // а не тонкая плёнка под «шапкой» сверху), сверху чуть длиннее, мягко зачёсан назад; у края — короткий скос
    const edge = Math.pow(smoothstep(-0.012, 0.07, zone[v]), 0.8);
    const sideK = smoothstep(0.2, 0.75, crown[v]);
    const top = smoothstep(0.55, 0.9, crown[v]);
    const frontK = THREE.MathUtils.clamp((z - R.head.z) / 0.1 + 0.5, 0, 1);
    // Волна: мелкие пряди сверху, едва заметные
    const wave = Math.pow(Math.sin(z * 95 + Math.sin(x * 70) * 1.8 + Math.sin(x * 23) * 2.5) * 0.5 + 0.5, 1.5);
    const thick = edge * (0.0085 + 0.0025 * sideK + top * (0.004 + 0.003 * frontK) + top * 0.0025 * wave);
    const nx = N.getX(v), ny = N.getY(v), nz = N.getZ(v);
    const sweep = edge * top;
    pos[j * 3] = (x + nx * thick + 0.002 * sweep) * R.u;                        // чуть набок
    pos[j * 3 + 1] = (y + ny * thick + 0.003 * sweep * frontK) * R.u;           // чуть приподняты надо лбом
    pos[j * 3 + 2] = (z + nz * thick - 0.003 * sweep * (0.4 + frontK)) * R.u;   // зачёс назад
    for (let c = 0; c < 4; c++) { si[j * 4 + c] = SI.getComponent(v, c); sw[j * 4 + c] = SW.getComponent(v, c); }
  }
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  hg.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  hg.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  hg.setIndex(tris);
  hg.computeVertexNormals();

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(0.047, 0.024, 0.011), roughness: 0.44,
    sheen: 0.45, sheenRoughness: 0.4, sheenColor: new THREE.Color().setRGB(0.14, 0.07, 0.03),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uU = { value: R.u };
    shader.uniforms.uHeadY = { value: R.head.y };
    shader.uniforms.uTop = { value: R.top };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHair;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHair = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vHair;\nuniform float uU, uHeadY, uTop;\n${BUMP_GLSL}\nfloat hairH = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vHair / uU;
          // Пряди идут назад (вдоль Z) с лёгкой волной
          float s = p.x * 620.0 + sin(p.z * 40.0) * 3.0;
          float strand = fract(sin(floor(s) * 91.3) * 437.5);
          float fine = 1.0 - smoothstep(0.0004, 0.0012, length(fwidth(p)));
          diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * strand, fine);
          hairH = sin(s * 6.2832) * 0.00018 * fine;
          // Короткий затылок у самой шеи: кожа чуть просвечивает только у кромки
          float crown = (p.y - uHeadY) / max(uTop - uHeadY, 1e-3);
          float fade = (1.0 - smoothstep(0.04, 0.16, crown)) * 0.3;
          // Волнистые пряди: крупные волны поперёк зачёса — светлые гребни и тёмные впадины
          float topK = smoothstep(0.35, 0.75, crown);
          float wv = sin(p.z * 95.0 + sin(p.x * 70.0) * 1.8 + sin(p.x * 23.0) * 2.5);
          float clump = sin(p.x * 160.0 + sin(p.z * 60.0) * 2.0);
          diffuseColor.rgb *= mix(1.0, 0.82 + 0.32 * (0.5 + 0.5 * wv) + 0.08 * clump, topK);
          hairH += (wv * 0.0009 + clump * 0.0004) * topK;
          // Каштановый отлив на кончиках сверху
          diffuseColor.rgb *= 1.0 + 0.35 * smoothstep(0.75, 0.97, crown) * (0.5 + 0.5 * wv);
          float dots = fract(sin(dot(floor(p * 2600.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
          vec3 skinT = vec3(0.45, 0.272, 0.19) * 0.82;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(skinT, diffuseColor.rgb, 0.35 + 0.35 * dots * fine), fade * 0.85);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = heroBump(-vViewPosition, normal, hairH);`);
  };
  const hair = new THREE.SkinnedMesh(hg, mat);
  hair.position.copy(body.position);
  hair.quaternion.copy(body.quaternion);
  hair.scale.copy(body.scale);
  hair.bind(body.skeleton, body.bindMatrix);
  hair.castShadow = true;
  hair.frustumCulled = false;
  body.parent.add(hair);
}

// Сапоги: гладкая форма по размеру ступни (узкая пятка, широкий подъём,
// закруглённый носок, плоская подошва). Ступня тела под ними скрыта шейдером.
function buildBoots(sk, body) {
  const R = bodyRefs(sk, body);
  const P = body.geometry.attributes.position;
  const toModel = sk.meshInv.get(body).clone().invert(); // сетка → система модели (метры)
  const leather = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(0.115, 0.011, 0.022), vertexColors: true,
    roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.28,
  });
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    // Вершины ступни (нижние ~6 см) этой стороны
    const pts = [], v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      if (P.getY(i) / R.u > R.minY + 0.06 || Math.sign(P.getX(i) / R.u - R.hips.x) !== s) continue;
      pts.push(v.fromBufferAttribute(P, i).applyMatrix4(toModel).clone());
    }
    if (!pts.length) continue;
    // Главная ось ступни на плоскости XZ (носок может смотреть чуть в сторону)
    let mx = 0, mz = 0, by = Infinity;
    for (const q of pts) { mx += q.x; mz += q.z; by = Math.min(by, q.y); }
    mx /= pts.length; mz /= pts.length;
    let xx = 0, xz = 0, zz = 0;
    for (const q of pts) { const dx = q.x - mx, dz = q.z - mz; xx += dx * dx; xz += dx * dz; zz += dz * dz; }
    let yaw = 0.5 * Math.atan2(2 * xz, zz - xx);
    if (Math.abs(yaw) > Math.PI / 2) yaw -= Math.sign(yaw) * Math.PI;
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    let l0 = Infinity, l1 = -Infinity;
    for (const q of pts) { const l = (q.x - mx) * ax + (q.z - mz) * az; l0 = Math.min(l0, l); l1 = Math.max(l1, l); }
    const lc = (l0 + l1) / 2;
    const L = Math.min(0.3, l1 - l0 + 0.01);
    const c = new THREE.Vector3(mx + ax * lc, by - 0.004, mz + az * lc);
    const boot = new THREE.Mesh(makeBootGeometry(L, 0.108), leather);
    sk.attach(side + 'Foot', boot, c, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
  }
  return leather;
}

// Лофт по длине стопы: сечения — суперэллипсы, подошва плоская
export function makeBootGeometry(L, W) {
  const NS = 28, NR = 24;
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;                                     // 0 — пятка, 1 — носок
    const end = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 1), 5)), 0.32);
    const w = W * (0.66 + 0.34 * smoothstep(0.0, 0.62, t)) * end * 0.5;
    const h = lerp(0.115, 0.042, smoothstep(0.28, 0.95, t)) * Math.max(end, 0.15);
    const z = (t - 0.5) * L;
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const x = Math.sign(ca) * Math.pow(Math.abs(ca), 0.55) * w;
      // Низ почти плоский (подошва), верх скруглён
      const yy = sa < 0 ? -Math.pow(Math.abs(sa), 0.18) : Math.pow(sa, 0.8);
      const y = h * 0.5 * (1 + yy);
      pos.push(x, Math.max(0, y), z);
      const sole = y < 0.012 ? 0.2 : 1;
      col.push(sole, sole, sole * 1.05);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
    const a = i * NR + j, b = i * NR + (j + 1) % NR, c = a + NR, d = b + NR;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Глаза: белок, серо-голубая радужка с тёмным ободком и лучиками, зрачок, влажный блеск
// hero — глаза героя: радужка чуть шире и живее, белок чище, блеск влажнее
export function createEyeMaterial(mesh, irisIn = 'vec3(0.2, 0.32, 0.42)', irisOut = 'vec3(0.34, 0.44, 0.5)', hero = false) {
  // Радужка и зрачок — по расстоянию от оси взгляда каждого глаза (центры из габаритов меша).
  // Оба глаза — один меш: центр глаза — на радиус внутрь от края (не четверть ширины: так зрачки сходились к носу)
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  const R = (bb.max.y - bb.min.y) / 2, cx = (bb.max.x - bb.min.x) / 2 - R, cy = (bb.max.y + bb.min.y) / 2;
  const cz = bb.max.z - R, f = (v) => v.toFixed(5);
  const mat = new THREE.MeshStandardMaterial({ roughness: hero ? 0.1 : 0.18, envMapIntensity: hero ? 0.65 : 0.4 });
  mat.customProgramCacheKey = () => 'eye-' + irisIn + irisOut + (hero ? '-h' : '');
  const IR = hero ? 0.56 : 0.5, sc = hero ? 'vec3(0.7, 0.67, 0.64)' : 'vec3(0.6, 0.57, 0.54)';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 q = vec2(abs(vBind.x - ${f(bb.min.x + bb.max.x)} * 0.5) - ${f(cx)}, vBind.y - ${f(cy)}) / ${f(R)};
          float front = step(${f(cz)}, vBind.z);
          float r = length(q);
          float iris = front * (1.0 - smoothstep(${f(IR)}, ${f(IR + 0.06)}, r));
          float pupil = front * (1.0 - smoothstep(0.2, 0.24, r));
          float ring = smoothstep(${f(IR - 0.12)}, ${f(IR + 0.04)}, r);
          float rays = 0.8 + 0.2 * sin(atan(q.y, q.x) * 37.0) * sin(atan(q.y, q.x) * 11.0 + 1.3);
          vec3 sclera = ${sc} * (0.82 + 0.18 * front);
          vec3 irisC = mix(${irisIn}, ${irisOut}, smoothstep(0.24, ${f(IR - 0.08)}, r)) * rays;
          ${hero ? 'irisC = mix(irisC * 1.25, irisC, smoothstep(0.22, 0.32, r));    // светлый венчик у зрачка' : ''}
          irisC = mix(irisC, vec3(0.05, 0.07, 0.1), ring * 0.8);
          diffuseColor.rgb = mix(mix(sclera, irisC, iris), vec3(0.01), pupil);
        }`);
  };
  return mat;
}
