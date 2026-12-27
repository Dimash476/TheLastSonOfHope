import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../utils.js';
import * as Q from './poses.js';

// Сцены боя: вступление, смена фаз, последний размен, концовка, поражение. Каждый кадр — та же партитура, что
// и приём (duo.js), только камера режется склейками ('cut') и никто не управляет. ЛКМ — к следующему кадру:
// поэтому кадр сам ставит всё, что ему нужно (before), и не ждёт, что предыдущий доиграл.
// Свет и погода — часть рассказа: тёплый вечер, ливень со второй фазы, гроза в третьей, просвет в конце.

const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const mix = Q.mix;
const say = (text, t = 0) => (d, F) => F.say(text, t, true);
const HOVER = mix(Q.H_STAND, { fR: [-0.09, 0.02, -0.06], fL: [0.09, 0.05, 0.02], aR: 0.95, aL: 0.85, hR: [-0.34, 0.9, 0.1], hL: [0.34, 0.9, 0.1] });
const HOVER_UP = mix(HOVER, { nk: [-0.62, 0.05, 0], ch: [-0.14, 0, 0], sp: [-0.08, 0, 0] });
const HOVER_DN = mix(HOVER, { nk: [0.6, 0, 0], ch: [0.12, 0, 0] });
const LAUGH = [Q.G_SAT, mix(Q.G_SAT, { nk: [-0.3, 0, 0], ch: [-0.04, 0, 0] })];

// Струи дождя раздвинуло, пыль ушла кругом
function wave(F, p, r) {
  const W = F.world;
  W.effects.air?.(p.clone(), { type: 'shell', radius: r * 0.5, life: 0.6, amp: 0.05 });
  W.effects.shockwave(p.clone().setY(F.ground(p.x, p.z) + 0.4), { type: 'ring', radius: r, life: 1.3, opacity: 0.4 });
  W.dust.burst(p, 40, { size: [2, 8], speed: r * 0.6, life: [1.2, 3], flat: true });
}
function dustWall(F, p, n = 26, s = 1, f = null) {
  // Слоями вглубь улицы: один большой ком резался бы о мостовую ровной чертой
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.3, d = 14 * Math.sqrt(Math.random()) * s, k = 1.6 + Math.random() * 3.4 * s;
    _p.set(p.x + Math.cos(a) * d, p.y + k * 0.55 + Math.random() * 3, p.z + Math.sin(a) * d);
    if (f) _p.addScaledVector(f, -2);
    F.world.dust.burst(_p, 1, { size: [k * 1.2, k * 2.6], speed: 1.4, life: [3.5, 8], rise: 0.6, color: 0xa2937e, alpha: 0.55 });
  }
}

// ---------------------------------------------------------------- вступление
const ALT = 270;    // м над улицей: выше почти всех крыш
export function intro(F) {
  const st = F.street, G = F.gronn, W = F.world;
  const air = st.o.clone().addScaledVector(UP, ALT).addScaledVector(st.f, -22);
  const A = F.sfxOn();
  return [
    // «Тишина». Он висит над вечерним городом. Радио говорит, потом перестаёт
    {
      o: air, f: st.f, before: () => { F.veilK = 1; F.veil(0, 0.45); G.root.visible = false; F.hr.look(_p.copy(air).addScaledVector(st.f, 60).addScaledVector(UP, 2), 0.4); A.loop('wind', 0.16); },
      m: {
        len: 9.4,
        g: [[0, 0, 900, 0]], h: [[0, 0, 0, 0, Math.PI], [9.4, 0, 0.35, 0, Math.PI]], gp: [[0, Q.STAND]],
        hp: [[0, HOVER], [6.4, HOVER], [7.6, mix(HOVER, { nk: [-0.2, 0.3, 0] })], [9.4, mix(HOVER, { nk: [-0.3, 0.32, 0] })]],
        cam: [[0, 1.3, 1.62, 2.7, 'h.head', 27], [4.3, 0.9, 1.66, 2.3, 'h.head', 26], [4.31, 1.5, 2.5, -6.6, [0, -4, 40], 46, 0, 'cut'], [9.4, 1.1, 2.0, -4.6, [0, -1, 40], 44, 0, 'lin']],
        ev: [[0.6, say('МИРА (радио): Тихий вечер, город. Даже чайки куда-то делись.', 3.4)], [4.8, say('ДАНА (в эфире): Над тобой объект. Это не корабль.', 2.4)], [7.4, say('ДАНА: Оно размером с человека.', 1.8)]],
      },
    },
    // Кольцо в облаках и красная черта. Проходит мимо него так близко, что плащ встаёт стеной
    {
      o: air, f: st.f, before: () => { G.root.visible = false; F.hr.lookTo = 0; A.loop('wind', 0.22); },
      m: {
        len: 5.0,
        g: [[0, 160, 1500, 900], [1.1, 160, 1500, 900, 0, 1.2], [3.25, 3.4, 4, 9, 0, 1.4, 0, 'in'], [3.55, -6, -ALT, 22, 0, 1.5, 0, 'lin'], [5, -6, -ALT, 22]],
        h: [[0, 0, 0, 0, Math.PI], [3.2, 0, 0, 0, Math.PI], [3.32, 0.5, -0.4, -0.7, Math.PI + 0.7, 0.3, 0.2, 'out'], [4.2, 0.2, -0.2, -0.3, Math.PI, 0.15]],
        gp: [[0, Q.LEAP], [5, Q.LEAP]],
        hp: [[0, HOVER], [1.2, HOVER_UP], [3.18, HOVER_UP], [3.34, Q.H_BRACE, 'snap'], [3.9, HOVER_DN], [5, HOVER_DN]],
        rate: [[0, 1], [3.0, 1], [3.2, 0.35], [3.36, 0.3], [3.5, 1], [5, 1]],
        cam: [[0, 1.2, 0.7, -2.5, [6, 70, 90], 44], [3.0, 1.0, 0.8, -2.2, [4, 42, 60], 42], [3.4, 1.1, 1.1, -2.6, [0, 1.5, 10], 50, 0.08], [3.62, 0.9, 4.6, -3.4, [-0.6, -60, 5.5], 30, 0, 'cut'], [5, 0.8, 4.2, -3.0, [-0.6, -60, 5.2], 24, 0, 'lin']],
        ev: [
          [0.9, (d) => { const p = d.at(120, 1100, 620, new THREE.Vector3()); W.effects.shockwave(p, { type: 'disc', dir: new THREE.Vector3(0, 1, 0), radius: 420, life: 2.6, opacity: 0.9 }); F.fx.play('sonicBoom', { gain: 0.7, rate: 0.7 }); F.env && (F.env.lightning = 0.6); }],
          [1.1, () => { G.root.visible = true; F.fx.play('rush', { gain: 0.9, rate: 0.6 }); }],
          [3.2, () => { F.fx.play('flyby', { gain: 1, pos: F.heroC }); F.fx.play('bigBoom', { gain: 0.9 }); W.effects.shockwave(F.heroC.clone(), { type: 'sphere', radius: 24, life: 0.5, opacity: 0.7 }); F.hr.jolt(1, 0.6, 0.4); }],
          [3.72, () => { const p = st.o.clone(); F.breakGround(p, 11, 1, 16); W.effects.flash(p.clone().setY(p.y + 4), 60); W.impact?.(p, 26, 60); W.effects.shockwave(p.clone().setY(p.y + 1), { type: 'ring', radius: 11, life: 0.5, opacity: 0.95 }); for (let i = 0; i < 4; i++) F.fx.after(i * 0.12, () => W.dust.burst(p.clone().setY(p.y + 2), 26, { size: [10 + i * 5, 26 + i * 12], speed: 40 - i * 4, life: [2.6, 6], rise: 10 + i * 6, color: 0xa2937e, alpha: 0.7 })); F.fx.play('meteor', { gain: 1 }) || F.fx.play('slam', { gain: 1 }); dustWall(F, p, 40, 2); W.effects.impactFX(0.8, null, 0.1, 6); }],
        ],
      },
    },
    // Улица. Пыль. Сначала шаги, потом сапоги, потом весь он
    {
      o: st.o, f: st.f, before: () => { G.root.visible = true; F.theme.setSection('march', true); for (let i = 0; i < 3; i++) dustWall(F, st.o, 34, 0.8 + i * 0.25, st.f); A.loop('wind', 0.1); },
      m: {
        len: 10.4, gait: { g: 'calm' }, rays: 0.6,
        g: [[0, 0, 0, -9], [1.2, 0, 0, -9], [9.2, 0, 0, 4.2, 0, 0, 0, 'lin'], [10.4, 0, 0, 4.8, 0, 0, 0, 'out']],
        h: [[0, 0, 34, 10.5], [1.6, 0, 9, 10.5], [2.6, 0, 0, 10.5, 0, 0, 0, 'out'], [10.4, 0, 0, 10.5]],
        gp: [[0, Q.STAND], [10.4, Q.STAND]],
        hp: [[0, HOVER_DN], [2.4, HOVER], [2.7, Q.H_KNEEL, 'out'], [3.7, Q.H_STAND], [10.4, Q.H_STAND]],
        cam: [
          [0, 6.2, 0.9, 9.5, [0, 1.6, -5], 40], [3.7, 5.2, 0.8, 7.6, [0, 1.6, -4], 38, 0, 'lin'],
          [3.71, 1.15, 0.3, 1.1, [0, 0.55, -3.4], 44, 0.03, 'cut'], [6.3, 1.25, 0.34, 1.5, [0, 0.6, -0.6], 46, 0.03, 'lin'],
          [6.31, 1.5, 1.75, -3.0, [0.35, 1.35, 10.5], 22, 0, 'cut'], [10.4, 1.62, 1.8, 0.4, [0.5, 1.3, 10.5], 24, 0, 'lin'],
        ],
        ev: [
          [2.6, (d) => { const p = d.at(0, 0, 10.5, new THREE.Vector3()); W.dust.burst(p, 8, { size: [1, 3], speed: 6, life: [0.5, 1.2], flat: true }); F.fx.play('hit1', { gain: 0.5, pos: p, rate: 0.8 }); }],
          [0.3, () => dustWall(F, st.o, 40, 0.9, st.f)], [0.9, () => dustWall(F, st.o, 34, 0.8, st.f)], [1.7, () => dustWall(F, st.o, 16, 0.8, st.f)],
        ],
      },
    },
    talk(F, st),
  ];
}

// Разговор: он выше на полторы головы, поэтому камера смотрит на него снизу, на героя — сверху.
// Солнце держим сбоку от его головы: прямо за ней лицо выбеливает лучами
function talk(F, st) {
  const G = F.gronn, o = st.o.clone().addScaledVector(st.f, 6.1);
  o.y = F.ground(o.x, o.z);
  const T = [0, 3.6, 6.4, 11.0, 15.4, 18.8, 24.6, 28.4];
  return {
    o, f: st.f, before: () => { G.root.visible = true; F.sfxOn().loop('wind', 0.07); F.theme.setSection('dusk', true); },
    m: {
      len: T[7], fill: 1.7,
      g: [[0, 0, 0, 0]], h: [[0, 0, 0, 4.4]],
      gp: [[0, Q.STAND], [T[2], Q.STAND], [T[2] + 1.6, mix(Q.STAND, { nk: [0.16, 0.12, 0.06] })], [T[3], Q.STAND], [T[5] + 2, mix(Q.STAND, { nk: [0.14, -0.12, 0] })], [T[6], Q.STAND], [T[6] + 0.9, Q.STAND1], [T[6] + 1.6, Q.BECKON], [T[6] + 2.0, mix(Q.BECKON, { hR: [-0.28, 1.26, 0.34] })], [T[6] + 2.4, Q.BECKON], [T[7], Q.STAND1]],
      hp: [[0, Q.H_STAND], [T[1] + 0.6, mix(Q.H_STAND, { nk: [-0.12, 0, 0] })], [T[4], Q.H_STAND], [T[4] + 0.7, mix(Q.H_STAND, { nk: [0, 0.55, 0], ch: [0, 0.15, 0] })], [T[4] + 1.9, mix(Q.H_STAND, { nk: [-0.14, -0.05, 0] })], [T[6], Q.H_STAND], [T[7], Q.H_READY]],
      cam: [
        [0, 1.75, 1.72, 5.6, 'g.head', 27], [T[1], 1.85, 1.66, 5.0, 'g.head', 25, 0, 'lin'],
        [T[1] + 0.01, 1.15, 1.95, 2.3, 'h.head', 30, 0, 'cut'], [T[2], 1.0, 1.92, 2.5, 'h.head', 28, 0, 'lin'],
        [T[2] + 0.01, 1.0, 1.7, 2.35, 'g.head', 30, 0, 'cut'], [T[3], 0.85, 1.75, 2.0, 'g.head', 28, 0, 'lin'],
        [T[3] + 0.01, 8.2, 0.75, 2.2, [0, 1.65, 2.2], 36, 0, 'cut'], [T[4], 7.0, 0.7, 2.2, [0, 1.6, 2.2], 35, 0, 'lin'],
        [T[4] + 0.01, 1.05, 1.95, 2.7, 'h.head', 30, 0, 'cut'], [T[5], 0.95, 1.9, 2.9, 'h.head', 28, 0, 'lin'],
        [T[5] + 0.01, 1.8, 1.7, 4.7, 'g.head', 24, 0, 'cut'], [T[6], 1.9, 1.72, 4.0, 'g.head', 21, 0, 'lin'],
        [T[6] + 0.01, 1.5, 1.15, 3.4, 'g.chest', 44, 0, 'cut'], [T[7], 1.35, 1.2, 3.9, 'g.chest', 44, 0, 'lin'],
      ],
      ev: [
        [0.5, say('ГРОНН: Так вот кого прятала Илира.', 2.6)],
        [T[1] + 0.3, say('АДРИАН: Откуда ты знаешь это имя?', 2)],
        [T[2] + 0.3, say('ГРОНН: Я принимал её клятву. И видел, как она её сломала.', 3.6)],
        [T[3] + 0.3, say('ГРОНН: Меня зовут Гронн. Сто сорок миров я привёл в Круг.', 3.6)],
        [T[4] + 0.6, say('АДРИАН: Здесь люди. Давай уйдём отсюда.', 2.4)],
        [T[5] + 0.3, say('ГРОНН: Нет. Здесь ты будешь беречь удар.', 2.4)],
        [T[5] + 3.1, say('ГРОНН: А мне нужно увидеть, как ты перестанешь.', 2.4)],
        [T[6] + 1.1, say('ГРОНН: Бей. Первый удар — твой.', 2.6)],
      ],
    },
  };
}

// ---------------------------------------------------------------- первый удар
// Он не ставит блок и не делает шага. Поворачивает голову обратно. Потом отвечает — один раз
const ANSWER = (t) => ({
  g: [[t, 0, 0, 0], [t + 0.42, 0, 0, 0], [t + 0.54, 0, 0, 0.55], [t + 0.95, 0, 0, 0.7]],
  h: [[t, 0, 0, 2.5], [t + 0.53, 0, 0, 2.3], [t + 0.95, 0, 0.7, 4.2, 0, 0.3, 0, 'out']],
  gp: [[t, Q.STAND1], [t + 0.4, mix(Q.COIL, Q.HANDBACK), 'out'], [t + 0.54, mix(Q.PUNCH, Q.HANDBACK), 'snap'], [t + 0.7, mix(Q.PUNCH_T, Q.HANDBACK), 'out'], [t + 0.95, mix(Q.PUNCH_T, Q.HANDBACK)]],
  hp: [[t, Q.H_READY], [t + 0.5, Q.H_BRACE], [t + 0.62, Q.H_GUT, 'out'], [t + 0.95, Q.H_FLUNG]],
  hit: [[t + 0.54, { by: 'g.armR', at: 'h.chest', dmg: 45, k: 1, dir: [0, 0.1, 1], stop: 0.22 }]],
  rate: [[t, 1], [t + 0.38, 0.8], [t + 0.5, 0.35], [t + 0.66, 0.22], [t + 0.95, 1]],
});
const fling = (F, d) => {
  F.card('ГРОНН', 2.6);
  F.theme.hitCard?.();
  F.fling([0, 0.08, 1], 700, d);
};
const A1 = ANSWER(4.2);
export const firstBlow = {
  len: 5.15,
  g: [[0, 0, 0, 0], ...A1.g],
  h: [[0, 0, 0.1, 3.0], [0.2, 0, 0.62, 1.42, 0, 0, 0, 'in'], [0.42, 0, 0.6, 1.5], [0.8, 0, 0, 2.5, 0, 0, 0, 'out'], ...A1.h],
  gp: [[0, Q.STAND1], [0.2, Q.STAND1], [0.3, mix(Q.STAND1, { nk: [-0.02, 0.62, 0.16], ch: [-0.05, 0.12, 0] }), 'out'], [2.0, mix(Q.STAND1, { nk: [0.02, 0.6, 0.12], ch: [-0.05, 0.1, 0] })], [2.9, Q.STAND1], ...A1.gp],
  hp: [[0, Q.H_COIL], [0.12, Q.H_COIL], [0.2, Q.H_PUNCH, 'snap'], [0.42, Q.H_PUNCH], [0.85, Q.H_READY], ...A1.hp],
  hit: [[0.2, { by: 'h.armR', at: 'g.jaw', dmg: 24, k: 0.95, dir: [0, 0.05, -1], stop: 0.22, post: 0.2 }], ...A1.hit],
  rate: [[0, 0.8], [0.18, 0.5], [0.4, 0.3], [0.6, 0.9], ...A1.rate],
  cam: [
    [0, 3.4, 1.5, 1.9, 'mid', 46], [0.3, 2.6, 1.7, 1.5, 'g.head', 40, 0.04], [0.9, 2.2, 1.6, 1.9, 'g.head', 34], [3.6, 1.5, 1.65, 2.0, 'g.head', 29, 0, 'lin'],
    [4.15, 3.0, 1.2, 2.2, 'mid', 44], [4.8, 3.8, 1.0, 2.8, 'mid', 50, 0.05], [5.15, 4.2, 1.0, 2.0, 'h.chest', 54],
  ],
  ev: [[1.5, say('ГРОНН: Ты пожалел меня.', 1.7)], [3.3, say('ГРОНН: Не надо.', 1.2)]],
  end: fling,
};
const A2 = ANSWER(1.2);
export const lateBlow = {
  len: 2.15, ...A2,
  g: [[0, 0, 0, 0], ...A2.g], h: [[0, 0, 0, 2.6], ...A2.h], gp: [[0, Q.STAND1], ...A2.gp], hp: [[0, Q.H_READY], ...A2.hp],
  cam: [[0, 2.6, 1.6, 2.2, 'g.head', 36], [1.1, 2.6, 1.4, 2.4, 'mid', 42], [1.8, 3.8, 1.0, 2.8, 'mid', 50, 0.05], [2.15, 4.2, 1.0, 2.0, 'h.chest', 54]],
  ev: [[0.1, say('ГРОНН: Жаль. Тогда я.', 1.4)]],
  end: fling,
};

// ---------------------------------------------------------------- действие второе: кровь на губе, вторая рука, дождь
export function phase2(F, st) {
  const G = F.gronn, W = F.world;
  return [{
    o: st.o, f: st.f, before: () => { F.weather(1, 18.0); },
    m: {
      len: 9.0,
      g: [[0, 0, 0, 0], [9, 0, 0, 0]],
      h: [[0, 0, 0, 8.5], [9, 0, 0, 8.5]],
      gp: [[0, mix(Q.STAND1, { nk: [0.24, 0.3, 0], sp: [0.1, 0, 0] })], [0.9, Q.LIP], [1.7, Q.LIP], [2.3, Q.LOOKHAND], [3.5, Q.LOOKHAND], [3.9, Q.STAND1], [4.0, Q.STAND1], [5.0, Q.STAND], [5.3, mix(Q.STAND, { nk: [0.1, 0.2, 0] })], [5.9, Q.CLOAK_A], [6.3, Q.CLOAK_A], [6.55, Q.CLOAK_B, 'snap'], [7.2, Q.CLOAK_B], [8.0, Q.FIGHT], [9, Q.FIGHT]],
      hp: [[0, HURT], [5, HURT], [7.6, Q.H_READY], [9, Q.H_READY]],
      rate: [[0, 1], [6.4, 0.8], [6.55, 0.4], [6.9, 0.8], [9, 1]],
      cam: [
        [0, 1.15, 1.9, 2.0, 'g.head', 32], [3.7, 0.95, 1.95, 1.7, 'g.head', 28, 0, 'lin'],
        [3.71, 1.5, 1.6, -2.3, 'g.loin', 36, 0, 'cut'], [5.4, 1.25, 1.55, -2.1, 'g.loin', 34, 0, 'lin'],
        [5.41, 3.0, 0.9, 3.4, 'g.chest', 44, 0, 'cut'], [7.1, 2.8, 0.8, 3.8, 'g.chest', 46, 0.03, 'lin'],
        [7.11, 1.5, 1.5, 11.2, [0, 1.6, 0], 34, 0, 'cut'], [9, 1.1, 1.45, 10.3, [0, 1.6, 0], 33, 0, 'lin'],
      ],
      ev: [
        [2.5, say('ГРОНН: Кровь. Давно не видел своей.', 2.2)],
        [4.4, say('ГРОНН: Хорошо. Тогда обеими.', 2)],
        [6.5, () => {
          G.model.setCloak(false);
          _p.copy(G.c).addScaledVector(UP, 0.5).addScaledVector(G.facing, -0.5);
          W.dust.burst(_p, 26, { size: [0.4, 1.5], speed: 8, life: [1, 2.6], color: 0x2a120c, alpha: 0.9 });
          F.fx.play('titanTear', { gain: 0.8, pos: G.c });
          F.fx.play('whirl', { gain: 0.6, pos: G.c, rate: 0.7 });
          F.bolt(1); F.weather(2, 18.4); F.theme.stinger();
        }],
      ],
    },
    // Пропустили — плащ всё равно сорван, дождь всё равно пошёл
  }, { ...settle(F, st, () => { if (G.model.cloakOn) G.model.setCloak(false); if (F.env?.weatherIndex !== 2) F.weather(2, 18.4); }, Q.FIGHT) }];
}

// Короткий последний кадр: общий, оба в стойке — от него камера уходит к игроку
function settle(F, st, fix, pose) {
  return {
    o: st.o, f: st.f, before: () => fix(),
    m: {
      len: 0.75,
      g: [[0, 0, 0, 0]], h: [[0, 0, 0, 8.5]], gp: [[0, pose]], hp: [[0, Q.H_READY]],
      cam: [[0, 1.5, 1.95, 13.2, [0, 1.7, 0], 46], [0.75, 1.4, 1.95, 13.6, [0, 1.7, 0], 50]],
    },
  };
}

// ---------------------------------------------------------------- действие третье: рвёт форму, гроза
export function phase3(F, st) {
  const G = F.gronn, W = F.world;
  return [{
    o: st.o, f: st.f, before: () => { F.weather(2, 18.6); },
    m: {
      len: 9.6,
      g: [[0, 0, 0, 0]], h: [[0, 0, 0, 8.5], [9.6, 0, 0, 8.5]],
      gp: [[0, Q.G_KNEEL], [2.4, Q.G_KNEEL], [2.8, mix(Q.G_KNEEL, { nk: [-0.4, 0, 0] })], [4.6, Q.G_SPENT], [5.5, Q.TEAR], [6.1, mix(Q.TEAR, { ch: [0.28, 0, 0], sp: [0.2, 0, 0] })], [6.3, Q.TORN, 'snap'], [6.9, Q.ROAR], [8.4, Q.ROAR], [9.0, Q.BEAST], [9.6, Q.BEAST]],
      hp: [[0, HURT], [6.3, HURT], [6.5, Q.H_BRACE, 'out'], [8.4, Q.H_BRACE], [9.4, Q.H_READY]],
      rate: [[0, 1], [6.1, 0.8], [6.3, 0.35], [6.7, 0.5], [7.4, 1], [9.6, 1]],
      cam: [
        [0, 1.6, 0.7, 2.6, 'g.head', 36], [3.0, 1.35, 0.75, 2.2, 'g.head', 32, 0, 'lin'],
        [3.01, 1.2, 1.7, 6.4, 'h.head', 30, 0, 'cut'], [4.3, 1.1, 1.68, 6.7, 'h.head', 29, 0, 'lin'],
        [4.31, 2.4, 0.6, 3.6, 'g.chest', 42, 0.02, 'cut'], [6.6, 2.0, 0.5, 3.2, 'g.chest', 44, 0.04, 'lin'],
        [7.0, 2.3, 0.5, 3.5, 'g.chest', 48, 0.05], [8.3, 2.0, 0.55, 3.3, 'g.chest', 46, 0.05],
        [8.31, 9.0, 0.9, 4.2, [0, 1.8, 4.2], 44, 0, 'cut'], [9.6, 8.2, 0.9, 4.2, [0, 1.8, 4.2], 43, 0, 'lin'],
      ],
      ev: [
        [0.7, () => F.fx.play('hit1', { gain: 0.3, pos: G.c, rate: 0.4 })],
        [1.0, say('ГРОНН: Ха…', 1.2)],
        [2.5, say('ГРОНН: Наконец-то больно.', 2)],
        [3.4, () => F.bolt(0.6)],
        [4.7, say('ГРОНН: Двести лет никто не рвал на мне форму Круга.', 2.8)],
        [6.28, () => {
          G.model.setBare(true); G.model.setRage(1);
          if (G.model.cloakOn) G.model.setCloak(false);
          F.weather(3, 18.62); F.bolt(1); F.theme.stinger();
          wave(F, G.c.clone(), 60);
          W.dust.burst(G.c, 30, { size: [0.4, 1.4], speed: 16, life: [1, 2.6], color: 0x1a0a0a, alpha: 0.9 });
          W.debris.explode(G.pos.clone(), 5, 26);
          W.effects.impactFX(1, null, 0.12, 10);
          F.fx.play('titanTear', { gain: 1, pos: G.c, rate: 0.85 });
          F.fx.play('bigBoom', { gain: 0.8, pos: G.c });
        }],
        [7.6, () => F.bolt(0.8)], [8.7, () => F.bolt(1)],
      ],
    },
  }, { ...settle(F, st, () => { G.model.setBare(true); G.model.setRage(1); if (G.model.cloakOn) G.model.setCloak(false); if (F.env?.weatherIndex !== 3) F.weather(3, 18.62); }, Q.BEAST) }];
}

// ---------------------------------------------------------------- последний размен
// Продолжение того же боя, на том же месте: решающий удар проволок его по асфальту — он встал. Оба бегут навстречу,
// кулак в кулак, и дальше в упор. Никто не бредёт: избитые, но прямо
const HURT = mix(Q.H_STAND, { py: -0.03, pel: [0.02, -0.12, 0], sp: [0.07, 0.05, -0.04], ch: [0.05, 0.08, 0], nk: [0.02, 0.05, 0], hL: [0.05, 1.12, 0.19], eL: [1, -0.2, -0.3], gL: 0.4, hR: [-0.33, 0.86, 0.1], gR: 1, fR: [-0.14, 0, -0.1], fL: [0.13, 0, 0.1] });
const HURT_UP = mix(HURT, { nk: [-0.14, 0, 0], sp: [0.03, 0.05, -0.02] });
const WORN = mix(Q.STAND, { py: -0.05, sp: [0.08, 0, 0.02], ch: [0.06, 0, 0], nk: [0.12, 0.04, 0], hR: [-0.42, 0.9, 0.12], hL: [0.42, 0.88, 0.1], gR: 0.8, gL: 0.8 });
const SKID_G = mix(Q.LAND, { nk: [-0.45, 0.1, 0] });
const BRAWL_G = mix(Q.BEAST, { py: -0.14, pel: [0.08, -0.25, 0], sp: [0.14, -0.05, 0], ch: [0.1, -0.05, 0], nk: [-0.14, 0.25, 0], hR: [-0.26, 1.24, 0.3], hL: [0.24, 1.2, 0.46], eR: [-1, -0.5, -0.1], eL: [1, -0.5, -0.1], gR: 1, gL: 1 });
const RUN_G = mix(Q.COIL, { nk: [0, 0.3, 0] }), RUN_H = mix(Q.H_COIL, { nk: [0, 0.3, 0] });
const MEET = 1.78;

// Стёкла по обе стороны улицы: удар прошёл по ней волной
function streetGlass(F, p, r = 46) {
  const C = F.world.city, f = F.spot.f, side = new THREE.Vector3().crossVectors(UP, f).normalize(), a = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < 22; i++) for (const k of [1, -1]) {
    const y = F.ground(p.x, p.z) + 3 + Math.random() * 24, z = (Math.random() - 0.5) * 2 * r;
    let D = 4;
    for (; D < 36; D += 1.5) if (C.segAt(a.copy(p).addScaledVector(f, z).addScaledVector(side, k * D).setY(y))) break;
    if (D < 36) C.spawnGlass(a.addScaledVector(side, -k * 1.6), n.copy(side).multiplyScalar(-k), 7, 10, 3);
  }
}
function clashWave(F, p) {
  const W = F.world;
  wave(F, p, 90);
  streetGlass(F, p);
  F.breakGround(p.clone().setY(F.ground(p.x, p.z)), 9, 1);
  F.fx.play('bigBoom', { gain: 1 }); F.fx.play('clash', { gain: 1, rate: 0.5 }); F.fx.play('sonicBoom', { gain: 0.6, rate: 0.7 });
  W.effects.impactFX(1, p, 0, 10); W.effects.impactFrame?.();
  W.sparks.burst(p, 60, { size: [0.12, 0.5], speed: 26, life: [0.2, 0.7], color: 0xffd9a0 });
  W.debris.explode(p.clone(), 16, 30);
  F.dir.push(UP, 1); F.bolt(1); F.deafen(0.5);
}

export function finalIn(F, st) {
  const G = F.gronn, W = F.world;
  const look = () => { if (F.env?.weatherIndex !== 3) F.weather(3, 18.62); G.model.setBare(true); G.model.setRage(1); if (G.model.cloakOn) G.model.setCloak(false); };
  return [
    // Его несёт спиной вперёд. Пальцы рвут мостовую, пока он не останавливается
    {
      o: st.o, f: st.f, before: look,
      m: {
        len: 4.6,
        move: (d, dt) => {
          if (d.t > 1.25) return;
          d.data.a = (d.data.a || 0) + dt;
          if (d.data.a < 0.035) return;
          d.data.a = 0;
          const at = d.point('g.wristR', new THREE.Vector3());
          at.y = F.ground(at.x, at.z);
          F.gore.chunks(at, _p.copy(d.f).multiplyScalar(-0.5).addScaledVector(UP, 0.5), 5, 9, 0.75);
          W.dust.burst(at, 2, { size: [0.6, 2.4], speed: 3, life: [0.6, 1.6], color: 0x8d8070 });
          W.sparks.burst(at, 3, { size: [0.05, 0.16], speed: 9, life: [0.15, 0.4], color: 0xffb060 });
        },
        g: [[0, 0, 0, 5.4], [1.3, 0, 0, -4.4, 0, 0, 0, 'out'], [4.6, 0, 0, -4.4]],
        h: [[0, 0, 0, 13], [4.6, 0, 0, 13]],
        gp: [[0, SKID_G], [1.5, SKID_G], [2.0, mix(SKID_G, { nk: [-0.1, 0, 0] })], [2.5, mix(SKID_G, { nk: [-0.55, 0.1, 0] })], [3.7, WORN], [4.6, mix(WORN, { nk: [0.16, 0, 0], ch: [0, 0, 0] })]],
        hp: [[0, HURT], [4.6, HURT_UP]],
        rate: [[0, 1], [0.3, 0.75], [1.1, 0.9], [1.4, 1]],
        cam: [
          [0, 4.6, 0.7, 4.6, 'g.hips', 54, 0.04], [0.6, 4.2, 0.6, 0.4, 'g.hips', 52, 0.04, 'lin'], [1.4, 3.3, 0.55, -2.2, 'g.chest', 46, 0.02, 'out'], [2.5, 2.4, 0.7, -2.0, 'g.head', 40, 0, 'lin'], [4.6, 1.9, 1.05, -1.5, 'g.head', 37, 0, 'lin'],
        ],
        ev: [
          [0.02, () => { F.fx.play('brake', { gain: 1, pos: G.c }); F.fx.play('slam', { gain: 0.6, pos: G.c, rate: 0.8 }); }],
          [1.35, () => F.bolt(0.6)],
          [2.5, say('ГРОНН: Ты всё ещё бережёшь удар.', 2.2)],
        ],
      },
    },
    // Он вытер кровь. Посмотрел на улицу за спиной. Сжал кулак
    {
      o: st.o, f: st.f, before: look,
      m: {
        len: 3.3,
        g: [[0, 0, 0, -4.4]], h: [[0, 0, 0, 13]],
        gp: [[0, WORN]],
        hp: [[0, HURT], [0.35, mix(HURT_UP, { hR: [-0.02, 1.56, 0.17], eR: [-1, -0.6, 0.2], gR: 0.9, nk: [0.1, 0.12, 0] })], [0.75, mix(HURT_UP, { hR: [-0.18, 1.5, 0.2], eR: [-1, -0.4, 0], gR: 0.9, nk: [0.04, -0.2, 0] })], [1.3, mix(HURT_UP, { nk: [0.1, 0.75, 0], ch: [0, 0.3, 0] })], [2.0, mix(HURT_UP, { nk: [0, 0, 0], hL: [0.33, 0.86, 0.08], eL: [0.8, 0, -0.7], gL: 1 })], [3.3, Q.H_READY]],
        cam: [[0, 0.95, 1.6, 11.0, 'h.head', 33], [2.0, 0.8, 1.6, 11.3, 'h.head', 29, 0, 'lin'], [3.3, 1.1, 1.25, 10.6, 'h.chest', 38, 0, 'io']],
        ev: [[2.0, say('АДРИАН: Больше нет.', 1.3)], [2.9, () => F.bolt(0.8)]],
      },
    },
    // Навстречу. Кулак в кулак
    {
      o: st.o, f: st.f, before: () => { look(); F.theme.setSection('last', true); },
      m: {
        len: 4.6, gait: { g: 'grab', h: 'charge' }, name: 'charge',
        g: [[0, 0, 0, -5.2], [0.2, 0, 0, -5.2], [1.9, 0, 0, 0, 0, 0, 0, 'in'], [2.0, 0, 0, 0.05], [3.3, 0, 0, -0.35, 0, 0, 0, 'lin'], [4.6, 0, 0, 0]],
        h: [[0, 0, 0, 11.6], [0.1, 0, 0, 11.6], [1.6, 0, 0.0, 4.0, 0, 0, 0, 'in'], [1.88, 0, 0.5, MEET, 0, 0, 0, 'lin'], [2.1, 0, 0.5, MEET], [2.7, 0, 0.14, MEET - 0.05], [3.1, 0, 0.1, MEET, 0, 0, 0, 'lin'], [4.0, 0, 0, 1.85], [4.6, 0, 0, 1.85]],
        gp: [[0, BRAWL_G], [0.25, RUN_G], [1.72, RUN_G], [1.9, Q.PUNCH, 'snap'], [3.0, mix(Q.PUNCH, { py: -0.2 })], [3.5, BRAWL_G], [4.6, BRAWL_G]],
        hp: [[0, Q.H_READY], [0.2, RUN_H], [1.72, RUN_H], [1.9, Q.H_PUNCH, 'snap'], [3.0, mix(Q.H_PUNCH, { py: -0.12 })], [3.5, Q.H_READY], [4.6, Q.H_READY]],
        con: [[1.86, 3.1, 'h.armR', 'g.wristR', 0.9]],
        rate: [[0, 1], [1.6, 0.9], [1.84, 0.4], [1.9, 0.16], [2.2, 0.3], [2.6, 0.8], [3.2, 1]],
        cam: [
          [0, 12.4, 0.8, 3.2, [0, 1.6, 3.2], 44], [1.2, 10.6, 0.7, 2.6, [0, 1.6, 2.6], 44, 0, 'lin'], [1.82, 4.6, 0.95, 1.0, [0, 1.75, 0.95], 48, 0.03, 'in'],
          [2.3, 3.7, 1.0, 0.95, [0, 1.75, 0.95], 44, 0.05, 'out'], [3.1, 3.5, 1.15, 0.6, [0, 1.6, 0.95], 42, 0.02, 'lin'], [4.6, ...arc(0, 0), 'mid', 44],
        ],
        ev: [
          [1.9, (d) => { const p = d.point('g.wristR', new THREE.Vector3()); clashWave(F, p); }],
          [3.15, () => { F.fx.play('hit1', { gain: 0.5, pos: G.c, rate: 0.7 }); }],
        ],
      },
    },
  ];
}

function arc(n, u) { const a = -0.35 + n * 0.16 + u; return [Math.cos(a) * 3.3, 1.25, 0.95 + Math.sin(a) * 1.9]; }
// К четвёртому удару он уже на колене
const FACE_G = (n) => (n >= 4 ? mix(Q.G_KNEEL, { sp: [0.16, 0, 0], ch: [0.1, 0, 0], nk: [-0.3, 0, 0] }) : n === 3 ? mix(BRAWL_G, { py: -0.2, sp: [0.24, 0, 0], hR: [-0.34, 1.0, 0.26] }) : BRAWL_G);
const FACE_H = Q.H_READY;
export const tradeIdle = (n) => ({
  name: 'idle', len: 40,
  g: [[0, 0, 0, 0]], h: [[0, 0, 0, 1.85]],
  gp: [[0, FACE_G(n)]], hp: [[0, FACE_H]],
  cam: [[0, ...arc(n, 0), 'mid', 44], [40, ...arc(n, 1.6), 'mid', 42, 0, 'lin']],
});
// Каждый удар — другой: крюк, печень и крюк, коленом в лицо, сверху обеими
export const tradeHero = (n) => {
  const g0 = FACE_G(n - 1), g1 = FACE_G(n), last = (t) => ({ g: [t, 0, 0, 0], h: [t, 0, 0, 1.85, 0, 0, 0, 'out'] });
  const cam0 = [0, ...arc(n, 0), 'mid', 44];
  if (n === 1) return {
    name: 'trade', len: 0.95,
    g: [[0, 0, 0, 0], [0.27, 0, 0, 0], [0.5, 0.1, 0, -0.34, 0.35, 0, 0, 'out'], last(0.95).g],
    h: [[0, 0, 0, 1.85], [0.24, 0, 0.34, 1.42, 0, 0, 0, 'in'], [0.42, 0, 0.3, 1.4], last(0.95).h],
    gp: [[0, g0], [0.24, g0], [0.36, Q.G_HEAD, 'out'], [0.62, Q.G_HEAD], [0.95, g1]],
    hp: [[0, FACE_H], [0.14, Q.HOOK_C, 'out'], [0.25, Q.HOOK, 'snap'], [0.4, Q.HOOK_T, 'out'], [0.95, FACE_H]],
    hit: [[0.25, { by: 'h.armR', at: 'g.jaw', dmg: 0, k: 0.9, dir: [0.6, 0.1, -1], stop: 0.13 }]],
    rate: [[0, 1], [0.2, 0.7], [0.28, 0.32], [0.5, 0.7], [0.95, 1.1]],
    cam: [cam0, [0.26, 2.7, 1.7, 1.9, [0, 1.9, 0.5], 42, 0.05], [0.95, ...arc(n, 0.05), 'mid', 44]],
  };
  if (n === 2) return {
    name: 'trade', len: 1.2,
    g: [[0, 0, 0, 0], [0.2, 0, 0, 0], [0.32, 0, 0, -0.12, 0.15], [0.52, 0, 0, -0.1], [0.74, -0.12, 0, -0.42, -0.35, 0, 0, 'out'], last(1.2).g],
    h: [[0, 0, 0, 1.85], [0.18, 0, 0, 1.35, 0, 0, 0, 'in'], [0.34, 0, 0, 1.3], [0.5, 0, 0.36, 1.25, 0, 0, 0, 'in'], [0.68, 0, 0.3, 1.25], last(1.2).h],
    gp: [[0, g0], [0.18, g0], [0.28, Q.G_GUT, 'out'], [0.48, Q.G_GUT], [0.6, Q.mirror(Q.G_HEAD), 'out'], [0.86, Q.mirror(Q.G_HEAD)], [1.2, g1]],
    hp: [[0, FACE_H], [0.1, Q.BODY_C, 'out'], [0.19, Q.H_LIVER, 'snap'], [0.32, Q.H_LIVER], [0.42, Q.mirror(Q.HOOK_C), 'out'], [0.51, Q.mirror(Q.HOOK), 'snap'], [0.68, Q.mirror(Q.HOOK_T), 'out'], [1.2, FACE_H]],
    hit: [[0.19, { by: 'h.armR', at: 'g.liver', dmg: 0, k: 0.75, dir: [0.4, 0.1, -1], stop: 0.08, bone: true }], [0.51, { by: 'h.armL', at: 'g.jaw', dmg: 0, k: 0.92, dir: [-0.6, 0.1, -1], stop: 0.13 }]],
    rate: [[0, 1], [0.16, 0.75], [0.22, 0.5], [0.34, 1], [0.48, 0.7], [0.54, 0.32], [0.74, 0.8], [1.2, 1.1]],
    cam: [cam0, [0.2, 2.9, 1.1, 1.4, [0, 1.4, 0.5], 42, -0.03], [0.52, 2.6, 1.7, 1.8, [0, 1.8, 0.4], 42, 0.05], [1.2, ...arc(n, 0.05), 'mid', 44]],
    ev: [[0.8, say('ГРОНН: Ещё!', 1)]],
  };
  if (n === 3) return {
    name: 'trade', len: 1.35,
    g: [[0, 0, 0, 0], [0.4, 0, 0, 0.1], [0.62, 0, 0, -0.35, 0, -0.18, 0, 'out'], last(1.35).g],
    h: [[0, 0, 0, 1.85], [0.18, 0, 0.3, 1.1, 0, 0, 0, 'in'], [0.32, 0, 0.12, 1.02], [0.42, 0, 0.42, 0.86, 0, 0, 0, 'snap'], [0.62, 0, 0.36, 1.0], last(1.35).h],
    gp: [[0, g0], [0.14, g0], [0.32, mix(Q.G_GUT, { py: -0.3, sp: [0.55, 0, 0], ch: [0.4, 0, 0] })], [0.42, mix(Q.G_GUT, { py: -0.3, sp: [0.55, 0, 0], ch: [0.4, 0, 0] })], [0.54, Q.G_CHIN, 'out'], [0.82, Q.G_CHIN], [1.35, g1]],
    hp: [[0, FACE_H], [0.18, Q.KNEE_C, 'out'], [0.32, mix(Q.KNEE_C, { hR: [-0.1, 1.3, 0.42], hL: [0.1, 1.3, 0.42] })], [0.42, Q.KNEE, 'snap'], [0.62, Q.KNEE], [1.35, FACE_H]],
    con: [[0.16, 0.42, 'h.armR', 'g.nape', 0.9], [0.16, 0.42, 'h.armL', 'g.nape', 0.9]],
    hit: [[0.17, { at: 'g.nape', dmg: 0, k: 0.3, soft: 'grab', stop: 0.03 }], [0.42, { with: 'h.knR', at: 'g.face', dmg: 0, k: 0.95, dir: [0, 0.6, -0.8], stop: 0.15, bone: true }]],
    rate: [[0, 1], [0.36, 0.7], [0.43, 0.3], [0.62, 0.7], [1.35, 1.1]],
    cam: [cam0, [0.3, 2.8, 1.1, 0.9, [0, 1.35, 0.5], 42, 0.02], [0.5, 2.6, 1.0, 1.1, [0, 1.6, 0.4], 44, 0.06], [1.35, ...arc(n, 0.05), 'mid', 44]],
  };
  return {
    name: 'trade', len: 1.5,
    g: [[0, 0, 0, 0], [0.42, 0, 0, 0], [1.5, 0, 0, 0]],
    h: [[0, 0, 0, 1.85], [0.26, 0, 1.15, 1.6, 0, 0, 0, 'out'], [0.42, 0, 0.62, 1.12, 0, 0, 0, 'in'], [0.62, 0, 0.3, 1.2], last(1.5).h],
    gp: [[0, g0], [0.38, mix(g0, { nk: [-0.4, 0, 0] })], [0.5, mix(Q.G_KNEEL, { sp: [0.55, 0, 0], ch: [0.4, 0, 0], nk: [0.5, 0, 0] }), 'out'], [0.9, mix(Q.G_KNEEL, { sp: [0.5, 0, 0], ch: [0.35, 0, 0], nk: [0.45, 0, 0] })], [1.5, g1]],
    hp: [[0, FACE_H], [0.26, Q.H_AXE_C, 'out'], [0.42, Q.H_AXE, 'snap'], [0.7, Q.OVER], [1.5, FACE_H]],
    hit: [[0.42, { by: 'h.armR', at: 'g.crown', dmg: 0, k: 1, dir: [0, -1, -0.3], stop: 0.17, ground: 7 }]],
    rate: [[0, 1], [0.34, 0.7], [0.43, 0.26], [0.66, 0.8], [1.5, 1]],
    cam: [cam0, [0.28, 4.0, 1.0, 1.4, [0, 2.1, 0.8], 50, 0.03], [0.46, 3.3, 1.0, 1.6, [0, 1.6, 0.6], 46, 0.06], [1.5, ...arc(n, 0.05), 'mid', 44]],
    ev: [[0.42, (d, F) => F.bolt(0.9)]],
  };
};
// И его ответ — тоже каждый раз другой
export const tradeGronn = (n) => {
  const g0 = FACE_G(n), cam0 = [0, ...arc(n, 0), 'mid', 44], back = [1.05, ...arc(n, 0.05), 'mid', 44];
  if (n === 1 || n === 3) return {
    name: 'trade', len: 1.05,
    g: [[0, 0, 0, 0], [0.3, 0, 0, 0.3, 0, 0, 0, 'in'], [1.05, 0, 0, 0]],
    h: [[0, 0, 0, 1.85], [0.3, 0, 0, 1.75], [0.5, 0, 0.55, 2.0, 0, 0.1, 0, 'out'], [0.72, 0, 0, 2.2], [1.05, 0, 0, 1.85]],
    gp: [[0, g0], [0.18, Q.BODY_C, 'out'], [0.31, Q.BODY, 'snap'], [0.48, Q.BODY], [1.05, g0]],
    hp: [[0, FACE_H], [0.28, FACE_H], [0.38, Q.H_GUT, 'out'], [0.74, Q.H_GUT], [1.05, FACE_H]],
    hit: [[0.31, { by: 'g.armR', at: 'h.belly', dmg: 16, k: 0.85, dir: [0, 0.5, 0.8], stop: 0.11, bone: true }]],
    rate: [[0, 1], [0.26, 0.7], [0.36, 0.35], [0.55, 0.8], [1.05, 1]],
    cam: [cam0, [0.32, 2.8, 1.0, 1.5, [0, 1.3, 1.2], 42, -0.04], back],
  };
  if (n === 2) return {
    name: 'trade', len: 1.05,
    g: [[0, 0, 0, 0], [0.18, 0, 0, 0.1], [0.32, 0, 0, 0.55, 0, 0, 0, 'in'], [0.5, 0, 0, 0.5], [1.05, 0, 0, 0]],
    h: [[0, 0, 0, 1.85], [0.18, 0, 0.3, 1.75], [0.34, 0, 0.32, 1.62], [0.56, 0, 0.05, 2.3, 0, -0.25, 0, 'out'], [1.05, 0, 0, 1.85]],
    gp: [[0, g0], [0.2, Q.BUTT_C, 'out'], [0.32, Q.BUTT, 'snap'], [0.5, Q.BUTT], [1.05, g0]],
    hp: [[0, FACE_H], [0.3, FACE_H], [0.4, Q.H_FACE, 'out'], [0.7, Q.H_FACE], [1.05, FACE_H]],
    hit: [[0.32, { with: 'g.head', at: 'h.face', dmg: 16, k: 0.9, dir: [0, 0.1, 1], stop: 0.12, bone: true }]],
    rate: [[0, 1], [0.26, 0.7], [0.36, 0.35], [0.55, 0.8], [1.05, 1]],
    cam: [cam0, [0.32, 2.6, 1.6, 1.7, [0, 1.85, 1.1], 40, 0.05], back],
  };
  return {
    name: 'trade', len: 1.0,
    g: [[0, 0, 0, 0], [0.3, 0, 0, 0.15], [1, 0, 0, 0]],
    h: [[0, 0, 0, 1.85], [0.3, 0, 0, 1.85], [0.5, -0.3, 0, 2.35, 0.5, 0, 0, 'out'], [1, 0, 0, 1.85]],
    gp: n >= 4 ? [[0, g0], [0.18, mix(g0, { hR: [-0.6, 1.1, -0.1], eR: [-0.6, 0, -1], ch: [0.1, -0.5, 0] }), 'out'], [0.31, mix(g0, { hR: [0.1, 1.5, 0.55], eR: [-1, 0, -0.2], ch: [0, 0.5, 0], gR: 1 }), 'snap'], [0.5, mix(g0, { hR: [0.2, 1.3, 0.5], ch: [0, 0.5, 0] })], [1, g0]] : [[0, g0], [0.18, Q.HOOK_C, 'out'], [0.31, Q.HOOK, 'snap'], [0.45, Q.HOOK_T, 'out'], [1, g0]],
    hp: [[0, FACE_H], [0.28, FACE_H], [0.4, Q.mirror(Q.H_JAW), 'out'], [0.66, Q.mirror(Q.H_JAW)], [1, FACE_H]],
    hit: [[0.31, { by: 'g.armR', at: 'h.jaw', dmg: 16, k: 0.85, dir: [0.6, 0.05, 0.8], stop: 0.11 }]],
    rate: [[0, 1], [0.26, 0.7], [0.36, 0.4], [0.55, 0.8], [1, 1]],
    cam: [cam0, [0.32, 2.8, 1.5, 1.5, [0, 1.6, 1.2], 42, -0.05], [1, ...arc(n, 0.05), 'mid', 44]],
  };
};

// ---------------------------------------------------------------- в воронке: он сверху и больше не бережёт удар
const FIST_UP = mix(Q.H_SURF, { hR: [-0.3, 1.5, 0.0], eR: [-1, 0.25, -0.7], ch: [0, -0.45, 0], hL: [0.12, 0.42, 0.5], eL: [1, 0.2, 0], nk: [0.1, 0.35, 0], gR: 1 });
const FIST_DN = mix(Q.H_SURF, { hR: [-0.02, 0.66, 0.5], eR: [-1, 0.2, -0.2], ch: [0.2, 0.3, 0], sp: [0.4, 0.1, 0], hL: [0.14, 0.42, 0.5], eL: [1, 0.2, 0], nk: [-0.15, -0.3, 0], gR: 1 });
const FIST_HIT = mix(FIST_DN, { py: -0.5, sp: [0.52, 0.15, 0], hR: [-0.02, 0.42, 0.56] });
const ON_CHEST = [0, 0, 0.26, -0.55, 0], G_LIE = [0, 0, -1.1, 0, 0, -1.5];
const PCAM = [[2.5, 0.75, -1.3, 46], [2.3, 0.7, -1.7, 43], [2.05, 0.62, -1.95, 40], [1.85, 0.6, -2.1, 38], [1.7, 0.6, -2.2, 36]];
const pcam = (n) => PCAM[Math.min(n, PCAM.length - 1)];
const G_OUT = [mix(Q.H_BACKDOWN, {}), mix(Q.H_BACKDOWN, { nk: [0.1, 0.55, 0.1] }), mix(Q.H_BACKDOWN, { nk: [0.1, -0.6, -0.1] })];
export const poundIdle = (n) => ({
  name: 'idle', len: 40,
  g: [G_LIE], h: [ON_CHEST], gp: [[0, G_OUT[n % 3]]], hp: [[0, FIST_UP]],
  cam: [[0, pcam(n)[0], pcam(n)[1], pcam(n)[2], [0, 0.95, -0.75], pcam(n)[3]], [40, pcam(n)[0] * 0.5, pcam(n)[1], pcam(n)[2] - 1, [0, 0.95, -0.75], pcam(n)[3] - 3, 0, 'lin']],
});
export const poundHero = (n) => ({
  name: 'trade', len: 0.86 + n * 0.05,
  g: [G_LIE, [0.17, 0, -1.1, 0, 0, -1.5], [0.22, 0, -1.16, 0, 0, -1.5], [0.6, ...G_LIE.slice(1)]],
  h: [ON_CHEST],
  gp: [[0, G_OUT[(n - 1) % 3]], [0.17, G_OUT[(n - 1) % 3]], [0.24, G_OUT[1 + n % 2], 'out'], [0.8, G_OUT[n % 3]]],
  hp: [[0, FIST_UP], [0.08, mix(FIST_UP, { hR: [-0.34, 1.66, -0.12], ch: [-0.08, -0.6, 0], sp: [0.1, 0, 0] })], [0.17, FIST_HIT, 'snap'], [0.36, FIST_HIT], [0.8, FIST_UP]],
  hit: [[0.17, { by: 'h.armR', at: 'g.face', dmg: 0, k: 0.86 + n * 0.035, dir: [n % 2 ? 0.4 : -0.4, -1, 0], stop: 0.1 + n * 0.015, ground: 7 + n * 3, bone: true }]],
  rate: [[0, 1], [0.13, 0.7], [0.19, 0.34], [0.36, 0.8], [0.8, 1]],
  cam: [[0, pcam(n - 1)[0], pcam(n - 1)[1], pcam(n - 1)[2], [0, 0.95, -0.75], pcam(n - 1)[3]], [0.19, pcam(n)[0], pcam(n)[1] - 0.1, pcam(n)[2], [0, 0.6, -1.1], pcam(n)[3], n % 2 ? 0.05 : -0.05], [0.9, pcam(n)[0], pcam(n)[1], pcam(n)[2], [0, 0.95, -0.75], pcam(n)[3]]],
  ev: [
    ...(n === 2 ? [[0.5, say('МИРА (радио): Адриан… Он уже не встаёт.', 1.8)]] : []),
    ...(n === 3 ? [[0.4, say('МИРА (радио): Адриан, хватит!', 1.4)]] : []),
    ...(n === 4 ? [[0.45, say('ГРОНН: Вот. Вот оно.', 1.8)]] : []),
  ],
});

// Снизу в челюсть — сквозь тучи, и обратно, в асфальт. Отсюда — верхом, и дальше бьёт игрок
export const upAndDown = (F, o) => ({
  name: 'fall', len: 3.5, move: skyMove,
  g: [[0, 0, 0, 0], [0.3, 0, 0, 0], [0.7, 0, 0.8, -0.5, 0, -0.5, 0, 'out'], [1.9, 0, 0.6, -0.6, 0, -1.0], [2.3, 0, 0, 0, 0, -1.5], [2.95, 0, -1.1, 0, 0, -1.5], [3.5, ...G_LIE.slice(1)]],
  h: [[0, 0, 0, 1.85], [0.2, 0, 0, 1.2, 0, 0, 0, 'in'], [0.3, 0, 0.35, 1.05], [0.7, 0, 1.1, 0.6], [1.7, 0, 2.6, 0.9, 0, 0.3], [2.1, 0, 2.2, 0.2, 0, 0.9], [2.95, 0, 0.26, -0.55], [3.5, ...ON_CHEST.slice(1)]],
  gp: [[0, FACE_G(4)], [0.28, FACE_G(4)], [0.42, Q.G_CHIN, 'out'], [1.9, Q.G_CHIN], [2.3, Q.H_FLUNG], [3.0, Q.H_BACKDOWN], [3.5, Q.H_BACKDOWN]],
  hp: [[0, FACE_H], [0.16, Q.H_UPPER_C, 'out'], [0.31, Q.H_UPPER, 'snap'], [1.2, Q.H_UPPER], [1.8, Q.H_AXE_C], [2.1, Q.H_AXE, 'snap'], [2.95, Q.H_KNEES], [3.5, FIST_UP]],
  hit: [[0.31, { by: 'h.armR', at: 'g.jaw', dmg: 0, k: 1, dir: [0, 1, -0.2], stop: 0.22 }], [2.1, { by: 'h.armR', at: 'g.chest', dmg: 0, k: 0.95, dir: [0, -1, 0], stop: 0.16 }], [2.95, { at: 'g.back', dmg: 0, k: 1, dir: [0, -1, 0], ground: 22, stop: 0.2 }]],
  rate: [[0, 0.9], [0.26, 0.5], [0.45, 0.3], [0.8, 1], [1.8, 0.8], [2.1, 0.4], [2.3, 1], [2.94, 1.2], [3.05, 0.4], [3.5, 0.8]],
  cam: [[0, 3.4, 1.2, 0.9, 'mid', 44], [0.32, 2.9, 0.6, 1.3, 'g.head', 48, 0.05], [1.0, 4.6, -1.5, 1.6, 'mid', 58, 0.06], [2.0, 4.6, 2.4, 1.4, 'mid', 54], [2.7, 5.2, 1.4, 1.4, 'mid', 58], [3.5, pcam(0)[0], pcam(0)[1], pcam(0)[2], [0, 0.95, -0.75], pcam(0)[3]]],
  ev: [[2.96, () => { F.bolt(1); F.world.impact?.(o.clone(), 30, 60); }]],
});

// ---------------------------------------------------------------- концовка
export function ending(F, st) {
  const G = F.gronn, W = F.world, o = st.o, f = st.f;
  const lie = G_LIE, onChest = ON_CHEST;
  const clear = () => { if (F.env?.weatherIndex !== 1) F.weather(1, 18.2); };
  return [
    // Кулак останавливается у лица. Ударная волна раздвигает дождь — и становится тихо
    {
      o, f,
      m: {
        len: 7.4,
        g: [lie], h: [onChest],
        gp: [[0, Q.H_BACKDOWN], [7.4, Q.H_BACKDOWN]],
        hp: [[0, FIST_UP], [1.5, FIST_UP], [1.72, FIST_DN, 'snap'], [6.6, FIST_DN], [7.4, mix(FIST_DN, { hR: [-0.1, 0.8, 0.4], gR: 0.3 })]],
        rate: [[0, 1], [1.6, 1], [1.75, 0.3], [2.1, 0.5], [2.6, 1]],
        cam: [
          [0, 1.6, 0.55, -2.2, 'h.head', 38], [1.45, 1.4, 0.6, -2.0, 'h.head', 35, 0, 'lin'],
          [1.46, 2.1, 1.0, -1.7, 'g.face', 40, 0, 'cut'], [2.4, 1.9, 0.9, -1.8, 'g.face', 36, 0], [4.4, 1.7, 0.8, -1.9, 'g.face', 32, 0, 'lin'],
          [4.41, 0.8, 1.05, -2.3, 'h.head', 32, 0, 'cut'], [7.4, 0.7, 1.05, -2.1, 'h.head', 29, 0, 'lin'],
        ],
        ev: [
          [0.2, () => { F.hr.shake = 0.6; }],
          [1.71, () => { wave(F, F.gronn.c.clone(), 150); F.fx.play('bigBoom', { gain: 1 }); F.fx.play('sonicBoom', { gain: 0.6, rate: 0.6 }); W.effects.impactFX(0.9, null, 0.12, 10); F.dir.push(UP, -1); F.theme.setSection('void', true); F.weather(1, 18.2); F.deafen(1.6); W.impact?.(o.clone(), 60, 30); }],
          [2.4, () => { F.hr.shake = 1; }],
          [6.4, () => { F.hr.shake = 0; }],
        ],
      },
    },
    // Он смеётся. Не над ним
    {
      o, f, before: () => { clear(); F.theme.setSection('hush', true); },
      m: {
        len: 11.2,
        g: [[0, 0, 0, 0]], h: [[0, 0.3, 0, 3.0], [11.2, 0.3, 0, 3.0]],
        gp: [[0, LAUGH[0]], [0.9, LAUGH[1]], [1.2, LAUGH[0]], [1.5, LAUGH[1]], [1.8, LAUGH[0]], [2.1, LAUGH[1]], [2.8, LAUGH[0]], [11.2, LAUGH[0]]],
        hp: [[0, HURT], [5, HURT_UP], [11.2, HURT]],
        cam: [
          [0, 2.3, 0.7, 2.2, 'g.head', 40], [2.9, 1.9, 0.75, 1.9, 'g.head', 34, 0, 'lin'],
          [2.91, 1.0, 1.55, 3.9, 'g.head', 36, 0, 'cut'], [6.6, 0.9, 1.5, 3.7, 'g.head', 33, 0, 'lin'],
          [6.61, 1.1, 1.3, 1.2, 'h.head', 32, 0, 'cut'], [8.2, 1.05, 1.32, 1.3, 'h.head', 31, 0, 'lin'],
          [8.21, 1.3, 0.95, 1.5, 'g.head', 32, 0, 'cut'], [11.2, 1.15, 0.95, 1.4, 'g.head', 29, 0, 'lin'],
        ],
        ev: [
          [0.5, () => F.fx.play('hit1', { gain: 0.15, rate: 0.4 })],
          [1.2, say('ГРОНН: Остановился…', 1.5)],
          [3.2, say('ГРОНН: Ксарг сказал — мальчик сломан. А ты держишь.', 3)],
          [8.4, say('ГРОНН: Это хуже. Для него.', 2.4)],
        ],
      },
    },
    // Встал. Имя
    {
      o, f, before: clear,
      m: {
        len: 10.4,
        g: [[0, 0, 0, 0]], h: [[0, 0, 0, 3.6]],
        gp: [[0, Q.G_KNEEL], [1.4, mix(Q.G_KNEEL, { py: -0.3, sp: [0.4, 0, 0], hR: [-0.3, 0.62, 0.3], fR: [-0.2, 0, -0.2], aR: 0.4 })], [2.4, WORN], [4.4, Q.STAND], [10.4, Q.STAND]],
        hp: [[0, HURT], [3.2, HURT_UP], [5.2, Q.H_STAND], [10.4, Q.H_STAND]],
        cam: [
          [0, 7.2, 0.8, 1.8, [0, 1.5, 1.8], 38], [2.8, 6.4, 0.8, 1.8, [0, 1.6, 1.8], 36, 0, 'lin'],
          [2.81, 1.6, 1.8, 5.2, 'g.head', 34, 0, 'cut'], [5.9, 1.5, 1.78, 4.9, 'g.head', 31, 0, 'lin'],
          [5.91, 1.0, 1.95, 1.7, 'h.head', 31, 0, 'cut'], [7.9, 0.95, 1.92, 1.85, 'h.head', 28, 0, 'lin'],
          [7.91, 0.95, 1.75, 2.0, 'g.head', 32, 0, 'cut'], [10.4, 0.9, 1.75, 1.9, 'g.head', 30, 0, 'lin'],
        ],
        ev: [
          [3.0, say('ГРОНН: Круг узнает твоё имя, Арэн из дома Вэйр.', 2.8)],
          [6.3, say('АДРИАН: Адриан.', 1.4)],
          [8.1, say('ГРОНН: Пусть запомнят оба.', 2)],
        ],
      },
    },
    // Уходит — и в тучах остаётся дыра, а в ней солнце
    {
      o, f, before: clear,
      m: {
        len: 6.6,
        g: [[0, 0, 0, 0], [0.7, 0, 0, 0], [0.9, 0, 1, 0, 0, 0, 0, 'in'], [2.6, 0, 1500, 0, 0, 0, 0, 'in'], [6.6, 0, 3000, 0]],
        h: [[0, 0, 0, 3.6]],
        gp: [[0, Q.STAND], [0.5, Q.LAND], [0.75, Q.LEAP, 'snap'], [1.3, mix(HOVER, { hR: [-0.22, 0.82, 0.02], hL: [0.22, 0.82, 0.02] })], [6.6, HOVER]],
        hp: [[0, Q.H_STAND], [0.9, mix(Q.H_STAND, { nk: [-0.3, 0, 0] })], [2.2, mix(Q.H_STAND, { nk: [-0.72, 0, 0], ch: [-0.12, 0, 0] })], [6.6, mix(Q.H_STAND, { nk: [-0.72, 0, 0], ch: [-0.12, 0, 0] })]],
        cam: [[0, 1.4, 0.7, 6.4, [0, 2.2, 0], 48], [0.8, 1.35, 0.6, 6.3, [0, 3, 0], 50], [2.2, 1.3, 0.5, 6.6, [0, 7, 0], 56], [6.6, 1.2, 0.5, 7.0, [0, 6.6, 0], 52, 0, 'lin']],
        ev: [
          [0.74, () => { F.breakGround(o.clone(), 8, 0.9); F.fx.play('rush', { gain: 1, rate: 0.7 }); }],
          [2.0, () => { F.fx.play('sonicBoom', { gain: 0.7 }); W.effects.shockwave(o.clone().addScaledVector(UP, 900).addScaledVector(f, -900), { type: 'disc', dir: UP.clone(), radius: 420, life: 2.4, opacity: 0.45 }); }],
          [2.5, () => { G.root.visible = false; F.weather(0, 18.1); F.env && (F.env.lightning = 0.5); F.theme.finish(true); }],
        ],
      },
    },
    // Один на разбитой улице
    {
      o, f, before: () => { G.root.visible = false; if (F.env?.weatherIndex !== 0) F.weather(0, 18.1); },
      m: {
        len: 9.5,
        g: [[0, 0, 3000, 0]], h: [[0, 0, 0, 3.6]], gp: [[0, Q.STAND]],
        hp: [[0, mix(Q.H_STAND, { nk: [-0.3, 0, 0] })], [2.2, mix(Q.H_STAND, { nk: [0.2, 0, 0], hR: [-0.24, 0.98, 0.3], gR: 1 })], [5, mix(Q.H_STAND, { nk: [0.3, 0, 0], hR: [-0.24, 1.0, 0.32], gR: 0 })], [9.5, Q.H_STAND]],
        cam: [[0, 1.2, 1.7, 1.4, 'h.head', 34], [2.8, 1.15, 1.66, 1.6, 'h.head', 31, 0, 'lin'], [2.81, 5, 3, -3, 'h.chest', 40, 0, 'cut'], [9.5, 13, 24, -26, 'h.chest', 40, 0, 'io']],
        ev: [[3.4, say('МИРА (радио): Он стоит. Вы видите? Он стоит.', 3)], [8.0, () => F.veil(1, 0.9)]],
      },
    },
  ];
}

// Вверх за тучи и обратно: 160 метров туда, столько же — вниз, вместе с ним
function skyMove(d, dt) {
  const t = d.t, F = d.F;
  if (d.data.y0 === undefined) d.data.y0 = d.o.y;
  const top = 160, u = t < 0.45 ? 0 : t < 1.9 ? 1 - (1 - (t - 0.45) / 1.45) ** 2 : 1 - clamp((t - 2.1) / 0.84, 0, 1) ** 2;
  const y = d.data.y0 + top * u;
  d.vel.set(0, (y - d.o.y) / Math.max(dt, 1e-3), 0).clampLength(0, 500);
  d.o.y = Math.max(y, F.ground(d.o.x, d.o.z));
  void smoothstep;
}

// ---------------------------------------------------------------- поражение: он не добивает
export function lose(F, st) {
  const G = F.gronn;
  const LIE_F = [0, 0, -0.8, 5.2, 0, 1.5];
  return [{
    o: st.o, f: st.f, before: () => { G.root.visible = true; },
    m: {
      len: 9.6, gait: { g: 'calm' },
      g: [[0, 0, 0, 2.6], [2.6, 0, 0, 2.6], [3.4, 0, 0, 2.6, Math.PI * 0.9], [6.8, 0, 0, -1.2, Math.PI, 0, 0, 'lin'], [7.4, 0, 0, -1.4, Math.PI], [8.2, 0, 0, -1.4, 0], [9.6, 0, 0, -1.4, 0]],
      h: [LIE_F, [6.0, ...LIE_F.slice(1)], [7.6, 0, -0.3, 5.2, 0, 0.6], [8.4, 0, 0, 5.2], [9.6, 0, 0, 5.2]],
      gp: [[0, Q.STAND], [9.6, Q.STAND]],
      hp: [[0, Q.H_FACEDOWN], [4.4, Q.H_FACEDOWN], [5.8, Q.H_PUSHUP], [7.4, Q.H_KNEEL], [8.6, HURT_UP], [9.6, Q.H_READY]],
      cam: [
        [0, 1.9, 0.35, 6.4, 'g.head', 42], [2.7, 1.7, 0.35, 6.2, 'g.head', 40, 0, 'lin'],
        [2.71, 1.1, 0.4, 7.4, [0, 1.3, 0], 40, 0, 'cut'], [6.4, 1.0, 0.45, 7.2, [0, 1.3, 0], 38, 0, 'lin'],
        [6.41, 3.6, 0.9, 6.6, 'h.chest', 42, 0, 'cut'], [9.6, 2.2, 1.5, 9.0, [0, 1.6, 0], 48, 0, 'io'],
      ],
      ev: [[0.5, say('ГРОНН: Рано.', 1.4)], [3.0, say('ГРОНН: Встань. Я подожду.', 2.2)]],
    },
  }];
}
