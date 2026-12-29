// Тема Гронна. Не марш армии, как во Вторжении, а барабаны Арены: огромные низкие бочки рисунком 3+3+2,
// медь долбит один и тот же полутон до — ре-бемоль (фригийский лад, тяжело и упрямо), низкий мужской хор
// тянет «а», на второй фазе вступают струнные шестнадцатыми, на третьей — наковальня на каждую вторую долю.
// Мелодия валторн написана для этой игры. Форма на 16 тактов: до — ре-бемоль — до — ля-бемоль — си-бемоль минор —
// ре-бемоль — соль. Всё рендерится заранее в петли (OfflineAudioContext) и в игре только микшируется.

const BPM = 100;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const STEP = BEAT / 4;
const BARS = 16;
const TAIL = 6;
const RATE = 22050;
const note = (m) => 440 * Math.pow(2, (m - 69) / 12);

// [бас MIDI, голоса аккорда, тактов]
const FORM = [
  [36, [48, 55, 60, 63], 4],   // до минор, пусто и низко
  [37, [49, 56, 61, 65], 2],   // ре-бемоль
  [36, [48, 55, 60, 63], 2],
  [32, [48, 56, 60, 63], 2],   // ля-бемоль
  [34, [49, 53, 58, 61], 2],   // си-бемоль минор
  [37, [49, 56, 61, 65], 2],
  [31, [50, 55, 59, 62], 2],   // соль: вопрос перед новым кругом
];
function eachChord(fn) {
  let bar = 0;
  for (const [bass, v, bars] of FORM) { fn(bass, v, bar * BAR, bars, bar); bar += bars; }
}
// Валторны: [нота или null, долей]
const HORN = [
  [55, 2], [56, 2], [55, 4], [51, 2], [53, 1], [55, 1], [48, 4],
  [56, 2], [58, 2], [56, 2], [53, 2], [55, 4], [null, 4],
  [60, 2], [63, 2], [60, 2], [56, 2], [61, 2], [60, 1], [58, 1], [53, 4],
  [56, 2], [61, 2], [60, 4], [59, 2], [62, 2], [55, 4],
];

function noiseBuffer(c) {
  const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

// Зал: свёртка с затухающим шумом, ранние отражения погуще
function room(c, wet, len = 3.2) {
  const n = Math.floor(c.sampleRate * len), ir = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const t = i / c.sampleRate;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.2) * (t < 0.08 ? 1.6 : 1) * 0.5;
    }
  }
  const inp = c.createGain(), dry = c.createGain(), conv = c.createConvolver(), wg = c.createGain();
  conv.buffer = ir;
  dry.gain.value = 1;
  wg.gain.value = wet;
  inp.connect(dry).connect(c.destination);
  inp.connect(conv).connect(wg).connect(c.destination);
  return inp;
}

function filter(c, type, freq, q = 0.7) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function shaper(c, k) {
  const s = c.createWaveShaper(), n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(x * k) / Math.tanh(k); }
  s.curve = curve;
  return s;
}

// Несколько расстроенных пил на одной ноте, с атакой и затуханием; pan — разброс по стерео
function stack(c, dest, t, dur, f, { n = 3, spread = 10, gain = 0.1, attack = 0.05, release = 0.3, type = 'sawtooth', pan = 0, width = 0.6 } = {}) {
  for (let i = 0; i < n; i++) {
    const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = n > 1 ? (i / (n - 1) - 0.5) * 2 * spread : 0;
    p.pan.value = Math.max(-1, Math.min(1, pan + (n > 1 ? (i / (n - 1) - 0.5) * 2 * width : 0)));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain / n, t + attack);
    g.gain.setValueAtTime(gain / n, Math.max(t + attack, t + dur - release));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(p).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

// Большой барабан: тон падает, сверху — шлепок шума
function drum(c, dest, noise, t, k, { from = 90, to = 34, fall = 0.18, decay = 1.1, slap = 1400 } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + fall);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.9 * k, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + decay + 0.05);
  const s = c.createBufferSource(), sg = c.createGain(), sf = filter(c, 'bandpass', slap, 0.9);
  s.buffer = noise;
  sg.gain.setValueAtTime(0.5 * k, t);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  s.connect(sf).connect(sg).connect(dest);
  s.start(t, Math.random());
  s.stop(t + 0.2);
}

// Наковальня: негармонические обертоны и звон
function anvil(c, dest, noise, t, k, pan = 0) {
  const p = c.createStereoPanner();
  p.pan.value = pan;
  p.connect(dest);
  for (const [r, a] of [[1, 1], [2.76, 0.6], [5.4, 0.4], [8.93, 0.25]]) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.value = 620 * r;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25 * a * k, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9 / r + 0.15);
    o.connect(g).connect(p);
    o.start(t);
    o.stop(t + 1.2);
  }
  const s = c.createBufferSource(), sg = c.createGain();
  s.buffer = noise;
  sg.gain.setValueAtTime(0.3 * k, t);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  s.connect(filter(c, 'highpass', 3000)).connect(sg).connect(p);
  s.start(t, Math.random());
  s.stop(t + 0.08);
}

// Хор: пилы через две полосы гласной «а»
function choir(c, dest, t, dur, m, gain) {
  const f1 = filter(c, 'bandpass', 720, 6), f2 = filter(c, 'bandpass', 1150, 7), g = c.createGain();
  g.gain.value = 1;
  f1.connect(g);
  f2.connect(g);
  g.connect(dest);
  const mix = c.createGain();
  mix.connect(f1);
  mix.connect(f2);
  mix.connect(filter(c, 'lowpass', 500)).connect(g);
  stack(c, mix, t, dur, note(m), { n: 5, spread: 16, gain, attack: 0.9, release: 1.1, width: 0.9 });
}

const STEMS = {
  drums: { wet: 0.5, level: 0.16, build(c, dest, noise) {
    const sat = shaper(c, 2.2);
    sat.connect(dest);
    const L = 'x..x..x.x..x..x.', ghost = '......x.......x.';
    for (let bar = 0; bar < BARS; bar++) {
      for (let s = 0; s < 16; s++) {
        const t = bar * BAR + s * STEP;
        if (L[s] === 'x') drum(c, sat, noise, t, s === 0 ? 1 : 0.75);
        if (ghost[s] === 'x' && bar % 2 === 1) drum(c, sat, noise, t + STEP, 0.4, { from: 70, to: 40, decay: 0.6 });
      }
      // Каждые четыре такта — раскат на всю долю
      if (bar % 4 === 3) for (let s = 12; s < 16; s++) drum(c, sat, noise, bar * BAR + s * STEP, 0.45 + (s - 12) * 0.12, { from: 110, to: 50, decay: 0.5 });
    }
  } },
  toms: { wet: 0.6, level: 0.09, build(c, dest, noise) {
    const P = 'x.x..x.x..x.xxx.';
    for (let bar = 0; bar < BARS; bar++) {
      for (let s = 0; s < 16; s++) {
        if (P[s] !== 'x') continue;
        const t = bar * BAR + s * STEP, hi = s % 3 === 0;
        drum(c, dest, noise, t, hi ? 0.6 : 0.45, { from: hi ? 220 : 160, to: hi ? 120 : 85, fall: 0.1, decay: 0.45, slap: 2600 });
      }
    }
  } },
  anvil: { wet: 0.7, level: 0.05, build(c, dest, noise) {
    for (let bar = 0; bar < BARS; bar++) {
      anvil(c, dest, noise, bar * BAR + BEAT, 1, -0.3);
      anvil(c, dest, noise, bar * BAR + 3 * BEAT, 0.85, 0.3);
      if (bar % 2 === 1) anvil(c, dest, noise, bar * BAR + 3.5 * BEAT, 0.5, 0.1);
    }
  } },
  // Медь: полутон вверх и назад, восьмыми, с упором на первую долю
  brass: { wet: 0.55, level: 0.12, build(c, dest) {
    const lp = filter(c, 'lowpass', 900, 0.9), sat = shaper(c, 1.8);
    lp.connect(sat).connect(dest);
    eachChord((bass, v, t0, bars) => {
      const fig = [0, 0, 1, 0, 0, 0, 1, -5];
      for (let b = 0; b < bars; b++) {
        for (let e = 0; e < 8; e++) {
          const t = t0 + b * BAR + e * BEAT / 2, m = bass + 12 + fig[e];
          stack(c, lp, t, BEAT / 2 * 0.92, note(m), { n: 4, spread: 12, gain: e === 0 ? 0.32 : 0.22, attack: 0.012, release: 0.08, width: 0.5 });
          stack(c, lp, t, BEAT / 2 * 0.92, note(m - 12), { n: 2, spread: 6, gain: 0.18, attack: 0.012, release: 0.08, width: 0.2 });
        }
      }
    });
  } },
  choir: { wet: 1.1, level: 0.07, build(c, dest) {
    eachChord((bass, v, t0, bars) => {
      for (const m of [v[0] - 12, v[1] - 12, v[0]]) choir(c, dest, t0, bars * BAR + 0.6, m, 0.12);
    });
  } },
  strings: { wet: 0.8, level: 0.06, build(c, dest) {
    const lp = filter(c, 'lowpass', 2600, 0.6);
    lp.connect(dest);
    eachChord((bass, v, t0, bars) => {
      const seq = [v[0], v[2], v[1], v[2], v[3], v[2], v[1], v[2]];
      for (let s = 0; s < bars * 16; s++) {
        stack(c, lp, t0 + s * STEP, STEP * 0.9, note(seq[s % 8] + 12), { n: 3, spread: 9, gain: s % 4 === 0 ? 0.1 : 0.07, attack: 0.006, release: 0.05, width: 0.7 });
      }
      stack(c, dest, t0, bars * BAR + 0.4, note(bass + 12), { n: 3, spread: 8, gain: 0.08, attack: 0.4, release: 0.5, width: 0.3 });
    });
  } },
  horn: { wet: 1, level: 0.07, build(c, dest) {
    const lp = filter(c, 'lowpass', 1500, 0.7), sat = shaper(c, 1.4);
    lp.connect(sat).connect(dest);
    let beat = 0;
    for (const [m, len] of HORN) {
      if (m !== null) {
        const t = beat * BEAT, dur = len * BEAT + 0.15;
        stack(c, lp, t, dur, note(m), { n: 5, spread: 14, gain: 0.2, attack: 0.16, release: 0.35, width: 0.6 });
        stack(c, lp, t, dur, note(m - 12), { n: 3, spread: 10, gain: 0.14, attack: 0.2, release: 0.35, width: 0.4 });
      }
      beat += len;
    }
  } },
};

// Партии ожидания: ими держатся вступление, разговор и тишина между действиями
Object.assign(STEMS, {
  // Дальняя бочка раз в два такта: тишина держится на ней
  pulse: { wet: 0.35, level: 0.0245, build(c, dest, noise) {
    for (let bar = 0; bar < BARS; bar++) {
      if (bar % 2 === 0) drum(c, dest, noise, bar * BAR, 0.32, { from: 82, to: 50, fall: 0.2, decay: 0.9, slap: 300 });
    }
  } },
  // Виолончели и басы волнами по два такта: приходят, наливаются и уходят. Ровного гула нет нигде
  swell: { wet: 0.9, level: 0.08, build(c, dest) {
    eachChord((bass, v, t0, bars) => {
      for (let b = 0; b < bars; b += 2) {
        const t = t0 + b * BAR, len = 2 * BAR, f = filter(c, 'lowpass', 180, 0.8), g = c.createGain();
        f.frequency.setValueAtTime(180, t);
        f.frequency.linearRampToValueAtTime(780, t + len * 0.62);
        f.frequency.linearRampToValueAtTime(160, t + len);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + len * 0.62);
        g.gain.linearRampToValueAtTime(0.0001, t + len);
        f.connect(g).connect(dest);
        for (const m of [bass, bass + 12, bass + 19]) stack(c, f, t, len, note(m), { n: 4, spread: 11, gain: 0.2, attack: 0.3, release: 0.3, width: 0.5 });
        // Полутон сверху на гребне волны: тот самый ре-бемоль, который не даёт успокоиться
        stack(c, f, t + len * 0.4, len * 0.35, note(bass + 25), { n: 3, spread: 8, gain: 0.1, attack: 0.5, release: 0.5, width: 0.7 });
      }
    });
  } },
  // Скрипки тремоло, высоко и тихо
  trem: { wet: 1, level: 0.035, build(c, dest) {
    const lp = filter(c, 'lowpass', 5200, 0.5), am = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
    am.gain.value = 0.62;
    lfo.frequency.value = 11.2;
    depth.gain.value = 0.38;
    lfo.connect(depth).connect(am.gain);
    lfo.start(0);
    lp.connect(am).connect(dest);
    eachChord((bass, v, t0, bars) => {
      for (const m of [v[1] + 24, v[3] + 24]) stack(c, lp, t0, bars * BAR + 0.5, note(m), { n: 4, spread: 13, gain: 0.1, attack: 1.2, release: 1.2, width: 0.9 });
    });
  } },
});

const SHOTS = {
  // Удар всем низом: до и соль, бочка и наковальня
  stinger: { sec: 6, wet: 1, level: 0.2, build(c, dest, noise) {
    const sat = shaper(c, 2.4), f = filter(c, 'lowpass', 300, 1);
    f.frequency.setValueAtTime(300, 0);
    f.frequency.exponentialRampToValueAtTime(2400, 0.25);
    f.frequency.exponentialRampToValueAtTime(400, 3.4);
    f.connect(sat).connect(dest);
    for (const m of [24, 36, 43, 48, 55]) stack(c, f, 0, 4, note(m), { n: 5, spread: 14, gain: 0.14, attack: 0.03, release: 2.2, width: 0.6 });
    drum(c, sat, noise, 0, 1, { from: 80, to: 24, fall: 0.6, decay: 3.4, slap: 900 });
    anvil(c, dest, noise, 0.02, 1, 0);
  } },
  // Победа: тот же полутон наконец уходит вверх — ля-бемоль, си-бемоль и до мажор, широко, без барабанного рисунка
  victory: { sec: BAR * 8, wet: 1.2, level: 0.1, build(c, dest, noise) {
    const lp = filter(c, 'lowpass', 2600, 0.5);
    lp.connect(dest);
    let bar = 0;
    for (const [bass, v, bars] of [[32, [48, 56, 60, 63], 2], [34, [50, 58, 62, 65], 2], [36, [48, 55, 60, 64, 67], 4]]) {
      const t = bar * BAR, dur = bars * BAR + 0.8, last = bars === 4;
      for (const m of v) stack(c, lp, t, dur, note(m), { n: 4, spread: 12, gain: 0.07, attack: 0.7, release: last ? 3 : 0.8, width: 0.85 });
      for (const m of [v[0], v[2]]) choir(c, dest, t, dur, m, 0.1);
      stack(c, dest, t, dur, note(bass), { n: 1, gain: 0.22, attack: 0.3, release: 1, type: 'sine', width: 0 });
      drum(c, dest, noise, t, last ? 1 : 0.5, { from: 70, to: 28, fall: 0.5, decay: 2.6, slap: 500 });
      bar += bars;
    }
    let beat = 0;
    for (const [m, len] of [[60, 2], [63, 2], [67, 4], [65, 2], [62, 2], [64, 8], [64, 12]]) {
      stack(c, lp, beat * BEAT, len * BEAT + 0.2, note(m), { n: 5, spread: 12, gain: 0.16, attack: 0.25, release: 0.5, width: 0.6 });
      beat += len;
    }
  } },
};

async function renderStem(def, loop) {
  const seconds = loop ? BARS * BAR : def.sec;
  const total = Math.ceil((seconds + TAIL) * RATE);
  const c = new OfflineAudioContext(2, total, RATE);
  const noise = noiseBuffer(c);
  def.build(c, room(c, def.wet), noise);
  const out = await c.startRendering();
  let res = out;
  if (loop) {
    // Хвост зала заворачивается в начало: петля без шва
    const len = Math.round(seconds * RATE);
    res = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: RATE });
    for (let ch = 0; ch < 2; ch++) {
      const from = out.getChannelData(ch), to = res.getChannelData(ch);
      to.set(from.subarray(0, len));
      for (let i = len; i < total; i++) to[(i - len) % len] += from[i];
    }
  }
  let sum = 0, peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = res.getChannelData(ch);
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); sum += v * v; if (v > peak) peak = v; }
  }
  const rms = Math.sqrt(sum / (res.length * 2));
  const k = Math.min(def.level / Math.max(rms, 1e-5), 0.98 / Math.max(peak, 1e-5));
  for (let ch = 0; ch < 2; ch++) {
    const d = res.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
  return res;
}

// Порядок — по нужде: сперва пульс и струнные вступления, потом удар титра, бой, последними — финалы.
// Каждая готовая партия сразу отдаётся игре: вступление не ждёт всей партитуры
const ORDER = ['pulse', 'swell', 'trem', 'stinger', 'drums', 'toms', 'choir', 'brass', 'strings', 'anvil', 'horn', 'victory'];
async function renderAll(ready) {
  const jobs = [...ORDER];
  const worker = async () => {
    while (jobs.length) {
      const k = jobs.shift();
      ready(k, await renderStem(STEMS[k] || SHOTS[k], !!STEMS[k]));
      await new Promise((r) => setTimeout(r));
    }
  };
  await Promise.all([worker(), worker()]);
}

// Фазы боя: громкость партий. Третья фаза — всё сразу; последний размен — хор и валторны поверх
const MIX = {
  dusk: { pulse: 1, swell: 0.75, trem: 0.55 },
  march: { pulse: 0.9, swell: 1.1, toms: 0.3, choir: 0.55, trem: 0.5 },
  hush: { swell: 0.6, trem: 0.7, choir: 0.35, pulse: 0.45 },
  void: { trem: 0.35 },
  p1:   { drums: 0.85, toms: 0.45, brass: 0.65, choir: 0.45, swell: 0.7, pulse: 0.5 },
  p2:   { drums: 1, toms: 0.8, anvil: 0.3, brass: 0.85, choir: 0.6, strings: 0.6, horn: 0.65, swell: 0.4 },
  p3:   { drums: 1.1, toms: 1.1, anvil: 0.85, brass: 1, choir: 0.85, strings: 1, horn: 0.9, trem: 0.8 },
  last: { drums: 0.55, toms: 0.35, brass: 0.65, choir: 1.15, strings: 1, horn: 1.15, pulse: 0.8 },
};

export class GronnTheme {
  constructor(audio) {
    this.audio = audio;
    this.buffers = null;
    this.playing = false;
    this.muted = true;
    this.section = null;
    this.wantStart = null;
    this.gains = {};
    this.shots = new Set();
  }

  prepare() {
    if (this.preparing) return this.preparing;
    const b = {};
    this.preparing = renderAll((k, buf) => {
      b[k] = buf;
      // Пульс и струнные готовы — можно начинать; остальные партии входят, когда поспеют, такт в такт
      if (!this.buffers && b.pulse && b.swell) {
        this.buffers = b;
        if (this.wantStart) { const s = this.wantStart; this.wantStart = null; this.start(s); }
      } else if (this.playing && STEMS[k]) this.attach(k);
    }).then(() => b);
    return this.preparing;
  }

  buildGraph() {
    const A = this.audio, ctx = A.ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.duckG = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.35; comp.knee.value = 12;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -4; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.1; limit.knee.value = 0;
    this.bus.connect(this.duckG).connect(comp).connect(limit).connect(A.musicOut);
    for (const k of Object.keys(STEMS)) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.bus);
      this.gains[k] = g;
    }
  }

  // Партитура идёт всегда, с начала боя: N только открывает шину, и тема входит в нужном месте
  start(section = 'p1') {
    const A = this.audio;
    if (!A.ctx) return;
    if (!this.buffers) { this.wantStart = section; this.prepare(); return; }
    if (this.playing) { this.setSection(section); return; }
    if (!this.bus) this.buildGraph();
    const ctx = A.ctx;
    this.playing = true;
    this.t0 = ctx.currentTime + 0.12;
    this.sources = [];
    for (const k of Object.keys(STEMS)) this.attach(k);
    A.themeOn = true;
    this.section = null;
    this.setSection(section, true);
    this.applyVolume();
  }

  // Партия вступает в общий такт, даже если дорисовалась позже остальных
  attach(k) {
    if (!this.buffers[k]) return;
    const ctx = this.audio.ctx, s = ctx.createBufferSource(), late = ctx.currentTime + 0.05 - this.t0;
    s.buffer = this.buffers[k];
    s.loop = true;
    s.connect(this.gains[k]);
    if (late <= 0) s.start(this.t0);
    else s.start(ctx.currentTime + 0.05, late % s.buffer.duration);
    this.sources.push(s);
  }

  // Смена раздела — с ближайшего начала такта
  setSection(name, instant = false) {
    if (this.section === name || !this.playing || this.section === 'end') return;
    const ctx = this.audio.ctx, mix = MIX[name];
    if (!mix) return;
    this.section = name;
    const at = instant ? ctx.currentTime : this.t0 + Math.ceil((ctx.currentTime - this.t0) / BAR) * BAR;
    for (const k of Object.keys(STEMS)) {
      const g = this.gains[k].gain;
      g.cancelScheduledValues(ctx.currentTime);
      // В бой музыка врывается, в тишину уходит не спеша
      g.setTargetAtTime(mix[k] || 0, at, !instant ? 1.2 : name[0] === 'p' || name === 'last' ? 0.35 : 0.9);
    }
  }

  shot(name, when, gain = 1) {
    const ctx = this.audio.ctx;
    if (!ctx || !this.buffers?.[name] || !this.bus) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(), now = ctx.currentTime;
    s.buffer = this.buffers[name];
    g.gain.value = gain;
    s.connect(g).connect(this.bus);
    s.onended = () => { this.shots.delete(s); s.disconnect(); g.disconnect(); };
    this.shots.add(s);
    s.start(Math.max(now, when ?? now));
  }

  // Титр: удар всем низом
  hitCard() { if (this.playing && !this.muted) { this.shot('stinger', undefined, 1); this.duck(0.5); } }

  // Режим начался: тема открыта сразу, N её закрывает
  arm() {
    this.muted = false;
    this.audio.holdMusic(true);
    this.applyVolume();
  }

  stinger() { if (this.playing && !this.muted && this.section !== 'end') this.shot('stinger', undefined, 0.95); }

  duck(k) {
    if (!this.playing || !this.duckG) return;
    const g = this.duckG.gain, t = this.audio.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - 0.7 * k, t, 0.006);
    g.setTargetAtTime(1, t + 0.06 + 0.1 * k, 0.42);
  }

  finish(win) {
    if (!this.playing) return;
    const ctx = this.audio.ctx;
    for (const k of Object.keys(STEMS)) {
      const g = this.gains[k].gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setTargetAtTime(0, ctx.currentTime + 0.2, 1);
    }
    this.section = 'end';
    if (win) this.shot('victory', ctx.currentTime + 0.4, 0.95);
  }

  applyVolume() {
    if (!this.bus) return;
    const t = this.audio.ctx.currentTime;
    const off = this.muted || (this.paused && this.section !== 'end');
    this.bus.gain.setTargetAtTime(off ? 0 : 0.62, t, this.paused ? 0.15 : 0.4);
  }

  setPaused(p) {
    if (this.paused === p) return;
    this.paused = p;
    this.applyVolume();
  }

  // N: выключить и включить
  toggle() {
    this.muted = !this.muted;
    this.audio.holdMusic(!this.muted);
    if (!this.muted && !this.playing) this.start('p1');
    this.applyVolume();
    return !this.muted;
  }

  stop() {
    const A = this.audio;
    this.muted = true;
    if (!this.playing) { this.wantStart = null; A.holdMusic(false); return; }
    // Последние такты победы дозвучат уже в свободном полёте
    const ring = this.section === 'end' && this.shots.size > 0;
    this.playing = false;
    this.paused = false;
    this.section = null;
    const t = A.ctx.currentTime;
    for (const k of Object.keys(STEMS)) this.gains[k].gain.cancelScheduledValues(t);
    if (!ring) {
      this.bus.gain.cancelScheduledValues(t);
      this.bus.gain.setTargetAtTime(0, t, 0.3);
    }
    const S = this.sources, Sh = [...this.shots];
    this.shots.clear();
    setTimeout(() => {
      for (const s of [...S, ...Sh]) { try { s.stop(); s.disconnect(); } catch { /* уже остановлен */ } }
      for (const k of Object.keys(STEMS)) if (!this.playing) this.gains[k].gain.value = 0;
    }, ring ? 16000 : 1600);
    A.themeOn = false;
    A.holdMusic(false);
  }
}
