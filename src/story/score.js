// Музыка режима «Сюжет». Своя партитура: у каждого героя свой мотив, сцена берёт нужную реплику (cue).
// Все мелодии написаны для этой игры. Реплика заранее рендерится в буфер (OfflineAudioContext) и в игре
// просто проигрывается — кадровой частоте это ничего не стоит.
//
// Оркестр (всё синтез, без сэмплов):
//  · струнные секции — много расстроенных голосов с запоздалым вибрато, корпусом (резонансы) и шорохом смычка;
//  · «педал-стил» — чистые обертоны, нота въезжает снизу и долго набухает в зале (самый киношный пласт);
//  · медь — валторны и низкая медь с «подъездом» к ноте, перегрузом и раскрывающимся фильтром;
//  · ансамбль барабанов — большие тайко в несколько «рук», томы, дроби-нарастания, суб-удар;
//  · хор — форманты гласных поверх голосов, медленная атака;
//  · рояль — негармоничные обертоны, молоточек, две струны с хорусом;
//  · голос Илиры — колыбельная без слов (формантный «у-а» с портаменто);
//  · колокол Арены — бронза с негармоничными обертонами.
//
// Лейтмотивы (полностью — в docs/story.md, раздел «Музыка»):
//  · Илира (колыбельная) — ми дорийский, голос без слов: подъём на квинту, спуск, тоска на до-диезе;
//  · Ксарг — два низких тона меди с паузой, как шаг: ми и си-бемоль, тритон вниз, без разрешения;
//  · Надежда (тема героя) — четыре ноты рояля: ми — си — до-диез — соль-диез, просто и открыто.
//
// Громкость реплик не выравнивается по RMS: у музыки есть динамика от шёпота до полного оркестра,
// у каждой реплики свой пик (peak). Моменты, под которые режет сцену, — в marks (секунды).

const note = (m) => 440 * Math.pow(2, (m - 69) / 12);
const TAIL = 8;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- зал
// Стерео-импульс: предзадержка, несколько ранних отражений, плотный хвост, который темнеет к концу
const IRS = new Map();
function impulse(rate, seconds = 7) {
  const key = rate * 100 + seconds;
  if (IRS.has(key)) return IRS.get(key);
  const pre = Math.floor(rate * 0.028), n = Math.floor(rate * seconds);
  const buf = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: rate });
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0, lp2 = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / (n - pre);
      const w = Math.random() * 2 - 1;
      // Два фильтра: хвост глухнет со временем, как в большом каменном зале
      const a = 0.62 - 0.55 * Math.min(1, t * 1.6);
      lp += (w - lp) * a;
      lp2 += (lp - lp2) * (a * 0.8 + 0.1);
      d[i] = lp2 * Math.pow(1 - t, 1.35) * Math.exp(-t * 3.2);
    }
    // Ранние отражения: несколько чётких приходов в первые 90 мс
    for (let k = 0; k < 9; k++) {
      const at = pre + Math.floor(rate * (0.008 + k * 0.009 + Math.random() * 0.006));
      if (at < n) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.045);
    }
  }
  IRS.set(key, buf);
  return buf;
}

function noiseBuffer(c, sec = 2) {
  const n = Math.floor(c.sampleRate * sec), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function filter(c, type, freq, q = 0.7, gain = 0) {
  const f = c.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = gain;
  return f;
}

function shaper(c, k = 1.5) {
  const s = c.createWaveShaper(), n = 512, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * k) / Math.tanh(k); }
  s.curve = curve;
  s.oversample = '2x';
  return s;
}

// Оркестр: сухой выход и зал. o.dest(wet) даёт вход с нужной долей зала (0 — сухо, 1 — весь в зале)
function orchestra(c, hallSeconds = 7) {
  const conv = c.createConvolver(), hp = filter(c, 'highpass', 120), lp = filter(c, 'lowpass', 7000, 0.5), wet = c.createGain();
  conv.buffer = impulse(c.sampleRate, hallSeconds);
  wet.gain.value = 0.9;
  conv.connect(hp).connect(lp).connect(wet).connect(c.destination);
  const dests = new Map();
  return {
    c, nz: noiseBuffer(c), pending: [],
    // Сыграть «запечённый» звук: fn(o2) рисует его один раз в маленьком буфере (ключ key), дальше он ставится
    // в партитуру как готовый сэмпл. Так тысячи ударов и нот стоят по два узла, а не по двадцать
    shot(key, sec, fn, t, gain = 1, wet = 0.5, pan = 0) {
      const self = this;
      this.pending.push(bake(c.sampleRate, key, sec, fn).then((buf) => {
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = buf;
        g.gain.value = gain;
        src.connect(g);
        if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(self.dest(wet)); } else g.connect(self.dest(wet));
        src.start(Math.max(0, t - BAKE_PRE));
      }));
    },
    dest(w = 0.5) {
      const key = Math.round(w * 20);
      if (dests.has(key)) return dests.get(key);
      const g = c.createGain(), dry = c.createGain(), send = c.createGain();
      dry.gain.value = 1 - w * 0.55;
      send.gain.value = w;
      g.connect(dry).connect(c.destination);
      g.connect(send).connect(conv);
      dests.set(key, g);
      return g;
    },
  };
}

// Банк запечённых звуков: ключ → буфер. Звук рисуется сухим (зал добавит партитура), с запасом BAKE_PRE в начале
const BANK = new Map(), BAKE_PRE = 0.02;
function bake(rate, key, sec, fn) {
  const k = `${rate}|${key}`;
  if (!BANK.has(k)) {
    const c = new OfflineAudioContext(2, Math.ceil((sec + BAKE_PRE + 0.05) * rate), rate);
    const o = { c, nz: noiseBuffer(c), dest: () => c.destination, baking: true };
    fn(o, BAKE_PRE);
    BANK.set(k, c.startRendering());
  }
  return BANK.get(k);
}

// Огибающая громкости: атака, спад к сустейну, затухание в конце
function envelope(g, t, dur, { attack = 0.01, peak = 1, sustain = peak, decay = 0.3, release = 0.3 } = {}) {
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  if (sustain !== peak) g.gain.setTargetAtTime(sustain, t + attack, decay);
  const relAt = Math.max(t + attack, t + dur - release);
  g.gain.setValueAtTime(sustain, relAt);
  g.gain.linearRampToValueAtTime(0, relAt + release);
}

// ---------------------------------------------------------------- инструменты
// Три панорамы на группу голосов (слева, центр, справа): у каждого голоса своя стоила бы втрое дороже в рендере
function fan(c, dest, width = 0.5) {
  return [-width, 0, width].map((p) => { const n = c.createStereoPanner(); n.pan.value = p; n.connect(dest); return n; });
}

// Вибрато на группу: два генератора с разной частотой, голоса берут их по очереди. Параметр detune считается
// раз в квант (k-rate) — на слух то же, а рендер вдвое быстрее
function vibrato(c, t0, end) {
  return [0, 1].map(() => {
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = rnd(4.7, 5.7);
    depth.gain.value = 0;
    lfo.connect(depth);
    lfo.start(t0); lfo.stop(end + 0.1);
    return depth;
  });
}

// Корпус струнных: срез низа, два резонанса, фильтр яркости
function body(c, cut, dark) {
  const hp = filter(c, 'highpass', dark ? 50 : 75, 0.6), lp = filter(c, 'lowpass', cut, 0.5);
  const b1 = filter(c, 'peaking', dark ? 180 : 260, 1.1, 4.5), b3 = filter(c, 'peaking', 2600, 1.1, 3);
  lp.frequency.automationRate = 'k-rate';
  hp.connect(b1).connect(b3).connect(lp);
  return { in: hp, out: lp, lp };
}

// Струнная секция: одна линия нот (легато), голосов много, вибрато вступает с опозданием;
// корпус из резонансов, сверху шорох смычка. line — [нота MIDI | null, доли]
function section_(o, t0, line, beat, { oct = 0, gain = 0.09, cut = 3000, vib = 10, n = 6, spread = 9, pan = 0, swell = 0.35, wet = 0.6, attack = 0.1, trem = 0, dark = false } = {}) {
  const c = o.c, env = c.createGain(), out = o.dest(wet), B = body(c, cut, dark), lp = B.lp;
  const p = c.createStereoPanner();
  p.pan.value = pan;
  B.out.connect(p).connect(out);
  let total = 0;
  for (const [, len] of line) total += len;
  const end = t0 + total * beat;
  // Тремоло — быстрое дрожание громкости (струнные «в страхе»)
  if (trem > 0) {
    const tl = c.createOscillator(), tg = c.createGain(), mix = c.createGain();
    tl.frequency.value = 9 + Math.random() * 2;
    tg.gain.value = trem * 0.5;
    mix.gain.value = 1 - trem * 0.5;
    tl.connect(tg).connect(mix.gain);
    env.connect(mix).connect(B.in);
    tl.start(t0); tl.stop(end + 0.1);
  } else env.connect(B.in);
  const V = vibrato(c, t0, end), F = fan(c, env, 0.5), oscs = [];
  for (let i = 0; i < n; i++) {
    const k = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.automationRate = 'k-rate';
    osc.detune.value = k * spread + rnd(-2, 2);
    V[i % 2].connect(osc.detune);
    osc.connect(F[i % 3]);
    osc.start(t0); osc.stop(end + 0.1);
    oscs.push(osc);
  }
  // Шорох смычка
  const s = c.createBufferSource(), a = c.createGain();
  s.buffer = o.nz; s.loop = true; a.gain.value = 0.009 * Math.sqrt(n / 6);
  s.connect(filter(c, 'bandpass', 3400, 0.8)).connect(a).connect(env);
  s.start(t0, Math.random()); s.stop(end + 0.1);
  env.gain.setValueAtTime(0, t0);
  let b = 0, first = true;
  for (const [m, len] of line) {
    const t = t0 + b * beat, dur = len * beat;
    b += len;
    if (m === null) { env.gain.setTargetAtTime(0, Math.max(t0, t - 0.02), 0.18); continue; }
    const f = note(m + oct);
    for (const osc of oscs) {
      if (first) osc.frequency.setValueAtTime(f, t0);
      else osc.frequency.setTargetAtTime(f, Math.max(t0, t - 0.03), 0.045);
    }
    for (const vg of V) { vg.gain.setTargetAtTime(vib * 0.1, t, 0.05); vg.gain.setTargetAtTime(vib, t + 0.5, 0.7); }
    const a0 = first ? attack : 0.05;
    first = false;
    env.gain.setTargetAtTime(gain * 0.5, Math.max(t0, t - 0.01), a0);
    env.gain.setTargetAtTime(gain, t + a0, dur * swell);
    lp.frequency.setTargetAtTime(cut * 0.5, Math.max(t0, t - 0.01), 0.05);
    lp.frequency.setTargetAtTime(cut, t + 0.1, dur * swell);
  }
  env.gain.setTargetAtTime(0, end - 0.25, 0.22);
}

// Аккорд струнных: все ноты в одном корпусе, медленная атака и уход
function strings_(o, t, dur, notes, { gain = 0.05, attack = 2, release = 2.5, cut = 2600, n = 4, wet = 0.7, oct = 0, trem = 0, dark = false } = {}) {
  const c = o.c, env = c.createGain(), B = body(c, cut, dark), end = t + dur + release;
  envelope(env, t, dur + release, { attack, peak: gain * 1.5 / Math.sqrt(notes.length), release });
  B.out.connect(o.dest(wet));
  if (trem > 0) {
    const tl = c.createOscillator(), tg = c.createGain(), mix = c.createGain();
    tl.frequency.value = 9 + Math.random() * 2;
    tg.gain.value = trem * 0.5;
    mix.gain.value = 1 - trem * 0.5;
    tl.connect(tg).connect(mix.gain);
    env.connect(mix).connect(B.in);
    tl.start(t); tl.stop(end + 0.1);
  } else env.connect(B.in);
  B.lp.frequency.setValueAtTime(cut * 0.5, t);
  B.lp.frequency.setTargetAtTime(cut, t + 0.1, attack * 0.6);
  const V = vibrato(c, t, end), F = fan(c, env, 0.55);
  for (const vg of V) { vg.gain.setValueAtTime(1, t); vg.gain.setTargetAtTime(9, t + 0.6, 0.9); }
  let i = 0;
  for (const m of notes) {
    for (let v = 0; v < n; v++, i++) {
      const k = n > 1 ? (v / (n - 1)) * 2 - 1 : 0;
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = note(m + oct);
      osc.detune.automationRate = 'k-rate';
      osc.detune.value = k * 9 + rnd(-2, 2);
      V[i % 2].connect(osc.detune);
      osc.connect(F[i % 3]);
      osc.start(t); osc.stop(end + 0.1);
    }
  }
  const s = c.createBufferSource(), a = c.createGain();
  s.buffer = o.nz; s.loop = true; a.gain.value = 0.01;
  s.connect(filter(c, 'bandpass', 3400, 0.8)).connect(a).connect(env);
  s.start(t, Math.random()); s.stop(end + 0.1);
}

// «Педал-стил»: чистые обертоны, нота въезжает снизу, медленно набухает и дрожит; весь в зале
function steel_(o, t, dur, notes, { gain = 0.05, attack = 1.6, release = 3, glide = 2, from = null, wet = 0.9, trem = 0.14, pan = 0 } = {}) {
  const c = o.c, out = o.dest(wet);
  notes.forEach((m, i) => {
    const f = note(m), g = c.createGain(), p = c.createStereoPanner(), lp = filter(c, 'lowpass', 3200, 0.4);
    p.pan.value = pan + (notes.length > 1 ? ((i / (notes.length - 1)) * 2 - 1) * 0.3 : 0);
    envelope(g, t, dur, { attack, peak: gain / Math.sqrt(notes.length), release });
    g.connect(lp).connect(p).connect(out);
    // Тремоло вступает после атаки
    const tl = c.createOscillator(), tg = c.createGain();
    tl.frequency.value = rnd(4.2, 5.2);
    tg.gain.setValueAtTime(0, t);
    tg.gain.linearRampToValueAtTime(trem * 0.5, t + attack * 1.5);
    tl.connect(tg).connect(g.gain);
    tl.start(t); tl.stop(t + dur + release);
    for (const [r, a, type] of [[1, 1, 'sine'], [2, 0.42, 'sine'], [3, 0.17, 'sine'], [4, 0.07, 'sine'], [1.002, 0.6, 'triangle']]) {
      const osc = c.createOscillator(), og = c.createGain();
      osc.type = type;
      const f0 = (from !== null ? note(from) : f * Math.pow(2, -glide / 12)) * r;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f * r, t + Math.min(0.9, attack * 0.5));
      og.gain.value = a * (1 - 0.5 * trem * 0);
      osc.connect(og).connect(g);
      osc.start(t); osc.stop(t + dur + release + 0.1);
    }
  });
}

// Медь: каждая нота — пилы и прямоугольник через перегруз и фильтр, который раскрывается с перебором («бра-а»);
// нота въезжает снизу («подъезд»), на длинных нотах вступает вибрато. low — низкая медь: больше грязи
function horns_(o, t0, line, beat, { oct = 0, gain = 0.08, n = 5, spread = 10, open = 1800, shut = 420, rip = 0.07, drive = 1.6, low = false, wet = 0.55, pan = 0, cresc = 0 } = {}) {
  const c = o.c, out = o.dest(wet);
  let b = 0, total = 0;
  for (const [, len] of line) total += len;
  for (const [m, len] of line) {
    const t = t0 + b * beat, dur = len * beat, k = cresc ? 1 - cresc + cresc * (b / total) : 1;
    b += len;
    if (m === null) continue;
    const g = c.createGain(), lp = filter(c, 'lowpass', shut, 1.1), hp = filter(c, 'highpass', low ? 45 : 90, 0.7);
    const bodyF = filter(c, 'peaking', low ? 320 : 520, 1.2, 3.5), edge = filter(c, 'peaking', 2400, 1.1, low ? 1.5 : 2.5);
    const drv = shaper(c, low ? drive * 1.4 : drive), p = c.createStereoPanner();
    lp.frequency.automationRate = 'k-rate';
    p.pan.value = pan;
    const a = 0.06 + rip * 0.4;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain * k * 1.15, t + a);
    g.gain.setTargetAtTime(gain * k * 0.82, t + a + 0.05, 0.35);
    g.gain.setTargetAtTime(0, t + dur - 0.1, 0.07);
    lp.frequency.setValueAtTime(shut, t);
    lp.frequency.linearRampToValueAtTime(open * 1.2, t + a + 0.06);
    lp.frequency.setTargetAtTime(open * 0.7, t + a + 0.1, 0.6);
    g.connect(hp).connect(drv).connect(bodyF).connect(edge).connect(lp).connect(p).connect(out);
    const f = note(m + oct), F = fan(c, g, 0.45);
    // Вибрато одно на ноту, вступает на длинных
    const lfo = c.createOscillator(), vg = c.createGain();
    lfo.frequency.value = rnd(4.8, 5.6);
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(dur > 1.2 ? 9 : 2, t + Math.min(dur * 0.6, 1.1));
    lfo.connect(vg);
    lfo.start(t); lfo.stop(t + dur + 0.4);
    for (let i = 0; i < n; i++) {
      const kk = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      const osc = c.createOscillator();
      osc.type = i === Math.floor(n / 2) ? 'square' : 'sawtooth';
      osc.detune.automationRate = 'k-rate';
      osc.detune.value = kk * spread + rnd(-3, 3) - (osc.type === 'square' && low ? 1200 : 0);
      // Подъезд: из-под ноты
      osc.frequency.setValueAtTime(f * (1 - rip * (0.55 + Math.random() * 0.4)), t);
      osc.frequency.exponentialRampToValueAtTime(f, t + a + 0.02);
      vg.connect(osc.detune);
      osc.connect(F[i % 3]);
      osc.start(t); osc.stop(t + dur + 0.4);
    }
  }
}

// Аккорд меди: все ноты одинаковой длины
function brassChord_(o, t, dur, notes, opts = {}) {
  notes.forEach((m, i) => horns(o, t, [[m, 1]], dur, { ...opts, n: opts.n ?? 4, gain: (opts.gain ?? 0.08) / Math.sqrt(notes.length) * 1.4, pan: notes.length > 1 ? ((i / (notes.length - 1)) * 2 - 1) * 0.35 : 0 }));
}

// Короткий штрих струнных (остинато): быстрая атака, короткий спад
function stab_(o, t, m, dur, { gain = 0.06, oct = 0, n = 4, cut = 1800, wet = 0.4, pan = 0 } = {}) {
  if (!o.baking) return o.shot(`stab|${m + oct}|${Math.round(dur * 100)}|${cut}|${n}|${Math.floor(Math.random() * 2)}`, dur + 0.3, (b, t0) => stab(b, t0, m, dur, { gain: 1, oct, n, cut }), t, gain, wet, pan);
  const c = o.c, g = c.createGain(), lp = filter(c, 'lowpass', cut, 0.8), hp = filter(c, 'highpass', 55), body = filter(c, 'peaking', 230, 1.2, 4), p = c.createStereoPanner();
  p.pan.value = pan;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.025);
  g.gain.setTargetAtTime(gain * 0.5, t + 0.05, dur * 0.4);
  g.gain.setTargetAtTime(0, t + dur * 0.8, 0.05);
  lp.frequency.setValueAtTime(cut, t);
  lp.frequency.setTargetAtTime(cut * 0.4, t + 0.03, dur * 0.5);
  g.connect(hp).connect(body).connect(lp).connect(p).connect(o.dest(wet));
  const f = note(m + oct), F = fan(c, g, 0.4);
  for (let i = 0; i < n; i++) {
    const k = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    osc.detune.value = k * 11 + rnd(-2, 2);
    osc.connect(F[i % 3]);
    osc.start(t); osc.stop(t + dur + 0.2);
  }
  // Щелчок смычка в начале штриха
  burst(o, t, 0.03, { type: 'bandpass', freq: 2600, q: 1.2, gain: gain * 0.4, wet: 0.3 });
}

// Хор: голоса через три форманты гласной; медленная атака; vowel: 'ah' | 'oh' | 'oo' | 'ee'
const VOWELS = { ah: [[700, 1], [1220, 0.5], [2600, 0.25]], oh: [[450, 1], [800, 0.6], [2830, 0.12]], oo: [[325, 1], [700, 0.35], [2530, 0.08]], ee: [[270, 1], [2300, 0.35], [3000, 0.2]] };
function choir_(o, t, dur, notes, { gain = 0.04, attack = 1.8, release = 2.2, vowel = 'ah', n = 3, wet = 0.8, oct = 0, cut = 4200 } = {}) {
  const c = o.c, out = o.dest(wet), V = VOWELS[vowel] || VOWELS.ah;
  const env = c.createGain(), mix = c.createGain(), lp = filter(c, 'lowpass', cut, 0.5);
  envelope(env, t, dur, { attack, peak: gain, release });
  mix.connect(lp).connect(env).connect(out);
  const src = c.createGain();
  for (const [f, a] of V) {
    const bp = filter(c, 'bandpass', f, f < 1000 ? 5 : 8), g = c.createGain();
    g.gain.value = a * 2.2;
    src.connect(bp).connect(g).connect(mix);
  }
  const dry = c.createGain(); dry.gain.value = 0.12; src.connect(dry).connect(mix);
  // Дыхание хора
  const s = c.createBufferSource(), a = c.createGain();
  s.buffer = o.nz; s.loop = true; a.gain.value = 0.02;
  s.connect(filter(c, 'bandpass', 1800, 0.6)).connect(a).connect(src);
  s.start(t, Math.random()); s.stop(t + dur + release);
  const VB = vibrato(c, t, t + dur + release), og = c.createGain(), F = fan(c, og, 0.6);
  for (const vg of VB) { vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(11, t + attack); }
  og.gain.value = 1 / Math.sqrt(notes.length * n);
  og.connect(src);
  let i = 0;
  for (const m of notes) {
    for (let v = 0; v < n; v++, i++) {
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = note(m + oct);
      osc.detune.automationRate = 'k-rate';
      osc.detune.value = rnd(-9, 9);
      VB[i % 2].connect(osc.detune);
      osc.connect(F[i % 3]);
      osc.start(t); osc.stop(t + dur + release + 0.1);
    }
  }
}

// Голос Илиры: колыбельная без слов. Один голос, портаменто между нотами, вибрато с опозданием, гласная плывёт
// от «у» к «а» на длинных нотах, дыхание между фразами
function voice_(o, t0, line, beat, { gain = 0.07, oct = 0, wet = 0.7, vib = 13, pan = 0 } = {}) {
  const c = o.c, out = o.dest(wet), env = c.createGain(), p = c.createStereoPanner(), src = c.createGain(), mix = c.createGain();
  p.pan.value = pan;
  mix.connect(filter(c, 'lowpass', 3800, 0.5)).connect(env).connect(p).connect(out);
  // Две гласные и плавный переход между ними
  const uu = c.createGain(), aa = c.createGain();
  for (const [f, a] of VOWELS.oo) { const bp = filter(c, 'bandpass', f, 6), g = c.createGain(); g.gain.value = a * 2.4; src.connect(bp).connect(g).connect(uu); }
  for (const [f, a] of VOWELS.ah) { const bp = filter(c, 'bandpass', f, 6), g = c.createGain(); g.gain.value = a * 1.6; src.connect(bp).connect(g).connect(aa); }
  uu.connect(mix); aa.connect(mix);
  const dry = c.createGain(); dry.gain.value = 0.1; src.connect(dry).connect(mix);
  let total = 0;
  for (const [, len] of line) total += len;
  const end = t0 + total * beat;
  const oscs = [];
  for (const d of [-4, 4]) {
    const osc = c.createOscillator(), vg = c.createGain(), lfo = c.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.automationRate = 'k-rate';
    osc.detune.value = d;
    lfo.frequency.value = rnd(5, 5.6);
    vg.gain.value = 0;
    lfo.connect(vg).connect(osc.detune);
    osc.connect(src);
    osc.start(t0); osc.stop(end + 0.3);
    lfo.start(t0); lfo.stop(end + 0.3);
    oscs.push({ osc, vg });
  }
  const br = c.createBufferSource(), bg = c.createGain();
  br.buffer = o.nz; br.loop = true; bg.gain.value = 0;
  br.connect(filter(c, 'bandpass', 2200, 0.7)).connect(bg).connect(mix);
  br.start(t0, Math.random()); br.stop(end + 0.3);
  env.gain.setValueAtTime(0, t0);
  let b = 0, first = true;
  for (const [m, len] of line) {
    const t = t0 + b * beat, dur = len * beat;
    b += len;
    if (m === null) {
      env.gain.setTargetAtTime(0, Math.max(t0, t - 0.04), 0.12);
      // Вдох
      bg.gain.setTargetAtTime(0.03, t + dur * 0.3, 0.15);
      bg.gain.setTargetAtTime(0, t + dur * 0.8, 0.1);
      continue;
    }
    const f = note(m + oct);
    for (const { osc, vg } of oscs) {
      if (first) osc.frequency.setValueAtTime(f * 0.985, t0);
      osc.frequency.setTargetAtTime(f, Math.max(t0, t - 0.02), first ? 0.08 : 0.07);
      vg.gain.setTargetAtTime(vib * 0.1, t, 0.05);
      vg.gain.setTargetAtTime(vib, t + 0.45, 0.5);
    }
    first = false;
    env.gain.setTargetAtTime(gain * 0.6, Math.max(t0, t - 0.01), 0.09);
    env.gain.setTargetAtTime(gain, t + 0.1, dur * 0.4);
    // «у» → «а» на долгой ноте
    uu.gain.setValueAtTime(1, t); aa.gain.setValueAtTime(0.1, t);
    if (dur > 1.5) { uu.gain.setTargetAtTime(0.45, t + 0.3, dur * 0.4); aa.gain.setTargetAtTime(0.9, t + 0.3, dur * 0.4); }
  }
  env.gain.setTargetAtTime(0, end - 0.3, 0.25);
}

// Рояль: негармоничные обертоны, две струны с хорусом, молоточек; k — громкость (и яркость)
function piano_(o, t, m, k, { len = 5, pan = 0, wet = 0.5 } = {}) {
  if (!o.baking) { const kq = Math.max(0.01, Math.round(k * 100) / 100); return o.shot(`piano|${m}|${kq}|${len}`, len * 1.45, (b, t0) => piano(b, t0, m, kq, { len }), t, k / kq, wet, pan); }
  const c = o.c, f = note(m), p = c.createStereoPanner(), lp = filter(c, 'lowpass', 1800 + 6000 * k, 0.5);
  p.pan.value = pan;
  lp.connect(p).connect(o.dest(wet));
  const B = 0.0004 * Math.pow(f / 220, 1.2);  // негармоничность: верх чуть завышен, как у настоящих струн
  for (const [r, a, d] of [[1, 1, 1], [2, 0.44, 0.62], [3, 0.2, 0.42], [4, 0.1, 0.3], [5, 0.045, 0.22], [6, 0.02, 0.18]]) {
    for (const det of [-1.6, 1.6]) {
      const osc = c.createOscillator(), g = c.createGain(), end = t + len * d * (f < 200 ? 1.4 : 1);
      osc.frequency.value = f * r * Math.sqrt(1 + B * r * r);
      osc.detune.value = det;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(k * a * 0.5, t + 0.003 + 0.002 * r);
      g.gain.exponentialRampToValueAtTime(k * a * 0.22, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(g).connect(lp);
      osc.start(t); osc.stop(end + 0.02);
    }
  }
  burst(o, t, 0.025, { type: 'bandpass', freq: Math.min(f * 5, 5500), q: 0.9, gain: k * 0.14, pan, wet: 0.3 });
  burst(o, t, 0.012, { type: 'lowpass', freq: 400, gain: k * 0.1, pan, wet: 0.2 });
}

function burst_(o, t, dur, { type = 'lowpass', freq = 800, to = null, q = 1, gain = 0.3, attack = 0.002, pan = 0, wet = 0.5, curve = 'exp' } = {}) {
  const c = o.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = o.nz; s.loop = true;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(gain, t + attack);
  else g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g);
  const p = c.createStereoPanner(); p.pan.value = pan;
  g.connect(p).connect(o.dest(wet));
  s.start(t, Math.random()); s.stop(t + dur + 0.02);
}

// Большой барабан (тайко): мембрана падает по тону, «кожа» — шум, сверху щелчок палки. players — сколько рук,
// у каждой свой сдвиг во времени и панорама; size — размер (1 — большой, 1.6 — томы)
function taiko_(o, t, k, { size = 1, players = 3, decay = 1.1, wet = 0.6, pan = 0, spread = 0.5 } = {}) {
  if (!o.baking) return o.shot(`taiko|${size}|${players}|${decay}|${spread}|${Math.floor(Math.random() * 3)}`, decay + 0.1, (b, t0) => taiko(b, t0, 1, { size, players, decay, spread }), t, k, wet, pan);
  const c = o.c, out = o.dest(wet);
  for (let i = 0; i < players; i++) {
    const pp = pan + (players > 1 ? ((i / (players - 1)) * 2 - 1) * spread : 0), at = t + (i ? rnd(0.002, 0.014) : 0), kk = k * rnd(0.85, 1);
    const osc = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(), drv = shaper(c, 1.3);
    const f0 = 92 * size, f1 = 44 * size;
    osc.frequency.setValueAtTime(f0 * 1.6, at);
    osc.frequency.exponentialRampToValueAtTime(f0, at + 0.012);
    osc.frequency.exponentialRampToValueAtTime(f1, at + 0.09 / size);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(kk * 0.75, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay / Math.sqrt(size));
    p.pan.value = pp;
    osc.connect(g).connect(drv).connect(p).connect(out);
    osc.start(at); osc.stop(at + decay + 0.05);
    burst(o, at, 0.14 / Math.sqrt(size), { type: 'bandpass', freq: 170 * size, q: 1.4, gain: kk * 0.5, pan: pp, wet });
    burst(o, at, 0.018, { type: 'bandpass', freq: 2600, q: 1.5, gain: kk * 0.16, pan: pp, wet: wet * 0.5 });
  }
}

// Малые барабаны ансамблем: шум и короткое тело
function snare_(o, t, k, { players = 3, wet = 0.5, tight = false } = {}) {
  if (!o.baking) return o.shot(`snare|${players}|${tight}|${Math.floor(Math.random() * 3)}`, 0.3, (b, t0) => snare(b, t0, 1, { players, tight }), t, k, wet);
  for (let i = 0; i < players; i++) {
    const pan = ((i / Math.max(1, players - 1)) * 2 - 1) * 0.5, at = t + (i ? rnd(0.002, 0.011) : 0), kk = k * rnd(0.8, 1);
    burst(o, at, tight ? 0.09 : 0.16, { type: 'bandpass', freq: 1250, q: 0.7, gain: kk * 0.42, pan, wet });
    burst(o, at, 0.07, { type: 'bandpass', freq: 190, q: 1.6, gain: kk * 0.35, pan, wet: wet * 0.6 });
  }
}

// Дробь: удары всё чаще и громче к концу (нарастание в точку t0 + dur)
function roll_(o, t0, dur, k0, k1, { rate0 = 6, rate1 = 22, size = 1.6, players = 2, snares = false } = {}) {
  let t = 0, i = 0;
  while (t < dur) {
    const u = t / dur, k = k0 + (k1 - k0) * u * u;
    if (snares) snare(o, t0 + t, k, { players: 2, tight: true });
    else taiko(o, t0 + t, k, { size, players, decay: 0.5, pan: (i % 2 ? 0.35 : -0.35), spread: 0.15 });
    t += 1 / (rate0 + (rate1 - rate0) * u);
    i++;
  }
}

// Суб-удар: синус падает по тону, чуть перегружен; слышен телом
function sub_(o, t, k, { from = 58, to = 30, decay = 2.6 } = {}) {
  const c = o.c, osc = c.createOscillator(), g = c.createGain(), drv = shaper(c, 1.8);
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + 0.7);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(k * 0.9, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  osc.connect(g).connect(drv).connect(o.dest(0.1));
  osc.start(t); osc.stop(t + decay + 0.05);
}

// Удар-«бум»: тайко в четыре руки, суб, шумовая волна и долгий хвост
function boom_(o, t, k = 1) {
  taiko(o, t, k * 1.1, { size: 0.7, players: 4, decay: 3.2, wet: 0.85, spread: 0.7 });
  sub(o, t, k, { from: 64, to: 26, decay: 4.5 });
  burst(o, t, 3.5, { type: 'lowpass', freq: 2600, to: 70, gain: k * 0.32, attack: 0.012, wet: 0.9 });
  burst(o, t, 0.5, { type: 'highpass', freq: 3000, gain: k * 0.12, attack: 0.002, wet: 0.9 });
}

// Тарелка/шиммер: шум с высоким фильтром набухает к концу (как удар тарелки наоборот)
function shimmer_(o, t, dur, k = 0.1, { freq = 5000 } = {}) {
  burst(o, t, dur, { type: 'highpass', freq, gain: k, attack: dur * 0.92, wet: 0.85, curve: 'lin' });
}

// Нарастание в точку t + dur: шум с поднимающимся фильтром, кластер тонов вверх, дробь всё чаще, хор
function riser_(o, t, dur, k = 0.25, { drums = true, choirUp = true } = {}) {
  burst(o, t, dur, { type: 'bandpass', freq: 220, to: 6500, q: 1.3, gain: k, attack: dur * 0.9, wet: 0.7, curve: 'lin' });
  const c = o.c, g = c.createGain(), lp = filter(c, 'lowpass', 2800, 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(k * 0.35, t + dur * 0.96);
  g.gain.linearRampToValueAtTime(0, t + dur + 0.03);
  g.connect(lp).connect(o.dest(0.6));
  for (const [m, det] of [[40, -6], [40, 6], [47, 0], [52, -4]]) {
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.detune.value = det;
    osc.frequency.setValueAtTime(note(m), t);
    osc.frequency.exponentialRampToValueAtTime(note(m + 12), t + dur);
    osc.connect(g);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  if (drums) roll(o, t, dur, 0.25, 0.85, { rate0: 5, rate1: 24 });
  if (choirUp) choir(o, t, dur, [59, 64, 67], { gain: 0.035, attack: dur * 0.8, release: 0.3, vowel: 'ah' });
}

// Гул: низкие расстроенные пилы и суб-синус под тёмным фильтром, который медленно дышит
function drone_(o, t, dur, m, { gain = 0.05, attack = 4, release = 4, cut = 220, wet = 0.5 } = {}) {
  const c = o.c, g = c.createGain(), lp = filter(c, 'lowpass', cut, 0.8), lfo = c.createOscillator(), lg = c.createGain();
  envelope(g, t, dur, { attack, peak: gain, release });
  lfo.frequency.value = 0.07; lg.gain.value = cut * 0.4;
  lp.frequency.automationRate = 'k-rate';
  lfo.connect(lg).connect(lp.frequency);
  lfo.start(t); lfo.stop(t + dur + release);
  g.connect(lp).connect(o.dest(wet));
  for (const [det, type, a] of [[-7, 'sawtooth', 0.5], [7, 'sawtooth', 0.5], [0, 'sine', 1.3], [1200, 'triangle', 0.25]]) {
    const osc = c.createOscillator(), og = c.createGain();
    osc.type = type; osc.frequency.value = note(m); osc.detune.value = det; og.gain.value = a;
    osc.connect(og).connect(g);
    osc.start(t); osc.stop(t + dur + release + 0.1);
  }
}

// «Орган» (глава 3 — небо): свои трубы — регистры 16', 8', 4', 2 2/3', 2' синусами и треугольниками,
// медленная атака трубы, лёгкое тремоло и дыхание мехов (шум воздуха, набухает и опадает вместе с аккордом)
function organ_(o, t, dur, notes, { gain = 0.04, attack = 1.8, release = 3, cut = 2600, wet = 0.85, breath = 0.5, ranks = 1, pan = 0 } = {}) {
  const c = o.c, g = c.createGain(), lp = filter(c, 'lowpass', cut, 0.6), trem = c.createOscillator(), tg = c.createGain();
  envelope(g, t, dur, { attack, peak: gain / Math.sqrt(notes.length), release });
  trem.frequency.value = 4.6; tg.gain.value = gain * 0.03;
  trem.connect(tg).connect(g.gain);
  trem.start(t); trem.stop(t + dur + release + 0.1);
  let out = g.connect(lp);
  if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; out = out.connect(p); }
  out.connect(o.dest(wet));
  const RANKS = [[0.5, 'sine', 0.55], [1, 'sine', 1], [1, 'triangle', 0.35], [2, 'sine', 0.45], [3, 'sine', 0.18 * ranks], [4, 'sine', 0.2 * ranks]];
  for (const m of notes) {
    for (const [r, type, a] of RANKS) {
      if (!a) continue;
      const osc = c.createOscillator(), og = c.createGain();
      osc.type = type; osc.frequency.value = note(m) * r; osc.detune.value = rnd(-4, 4);
      og.gain.value = a;
      // Труба «заговаривает» не сразу: верхние регистры чуть позже
      if (r > 1) { og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(a, t + attack * (0.6 + r * 0.15)); }
      osc.connect(og).connect(g);
      osc.start(t); osc.stop(t + dur + release + 0.1);
    }
  }
  if (breath > 0) {
    const n = c.createBufferSource(), ng = c.createGain(), bp = filter(c, 'bandpass', 1100, 0.5);
    n.buffer = o.nz; n.loop = true;
    envelope(ng, t, dur, { attack: attack * 0.7, peak: gain * 0.25 * breath, release: release * 0.6 });
    n.connect(bp).connect(ng).connect(o.dest(wet));
    n.start(t); n.stop(t + dur + release + 0.1);
  }
}

// Сердце: двойной глухой удар (тук-тук) — суб и мягкий шлепок
function heart_(o, t, k = 0.3) {
  for (const [d, a] of [[0, 1], [0.24, 0.7]]) {
    sub_(o, t + d, k * a, { from: 62, to: 38, decay: 0.32 });
    burst_(o, t + d, 0.06, { type: 'lowpass', freq: 180, gain: k * a * 0.5, wet: 0.15 });
  }
}

// Металлический «тик»: часы, механизм, холод
function tick_(o, t, k = 0.05, pan = 0) {
  burst(o, t, 0.03, { type: 'highpass', freq: 6000, gain: k, pan, wet: 0.6 });
  const c = o.c, osc = c.createOscillator(), g = c.createGain();
  osc.frequency.value = 3100 + rnd(-200, 200);
  g.gain.setValueAtTime(k * 0.5, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  osc.connect(g).connect(o.dest(0.6));
  osc.start(t); osc.stop(t + 0.1);
}

// Колокол Арены: негармоничные обертоны бронзы с долгим спадом, удар языка — короткий шум; запекается один раз
function bell_(o, t, m, k = 0.2, { wet = 0.9, pan = 0 } = {}) {
  const f0 = note(m);
  o.shot(`bell${m}`, 9, (b, t0) => {
    const c = b.c, out = b.dest();
    for (const [r, a, d] of [[0.5, 0.5, 8], [1, 1, 6], [1.19, 0.55, 4.5], [1.5, 0.35, 3.5], [2, 0.5, 3], [2.74, 0.3, 2.2], [3.0, 0.22, 1.8], [4.07, 0.16, 1.2], [5.4, 0.1, 0.8]]) {
      const osc = c.createOscillator(), g = c.createGain();
      osc.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.002);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(a * 0.25, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      osc.connect(g).connect(out);
      osc.start(t0); osc.stop(t0 + d + 0.05);
    }
    const n = c.createBufferSource(), ng = c.createGain(), bp = filter(c, 'bandpass', f0 * 3, 2);
    n.buffer = b.nz;
    ng.gain.setValueAtTime(0.12, t0);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
    n.connect(bp).connect(ng).connect(out);
    n.start(t0); n.stop(t0 + 0.1);
  }, t, k, wet, pan);
}

// Ленивая сборка: партитура пишется целиком, но узлы каждого звука создаются только к его времени — рендер
// встаёт на паузу раз в SLICE секунд и достраивает то, что начнётся в следующем отрезке. Иначе тысячи ещё
// не начавшихся узлов считались бы каждый квант, и минутная реплика собиралась бы десятки секунд
const SLICE = 4;
const lazy = (fn) => (o, t, ...a) => { if (!(o.defer && o.defer(t, () => fn(o, t, ...a)))) return fn(o, t, ...a); };
const section = lazy(section_);
const strings = lazy(strings_);
const steel = lazy(steel_);
const horns = lazy(horns_);
const brassChord = lazy(brassChord_);
const stab = lazy(stab_);
const choir = lazy(choir_);
const voice = lazy(voice_);
const piano = lazy(piano_);
const burst = lazy(burst_);
const taiko = lazy(taiko_);
const snare = lazy(snare_);
const roll = lazy(roll_);
const sub = lazy(sub_);
const boom = lazy(boom_);
const shimmer = lazy(shimmer_);
const riser = lazy(riser_);
const drone = lazy(drone_);
const tick = lazy(tick_);
const bell = lazy(bell_);
const organ = lazy(organ_);
const heart = lazy(heart_);

// ---------------------------------------------------------------- лейтмотивы [нота MIDI | null, доли]
// Надежда — четыре ноты, просто и открыто: ми — си — до-диез — соль-диез (ми мажор с секстой, без разрешения).
// Тихо — в комнате Илиры, во весь оркестр — на титре. Тема героя на всю игру
export const HOPE4 = [64, 71, 73, 68];
export const HOPE = [[64, 2], [71, 2], [73, 3], [68, 5]];
// Ответная фраза Надежды: вверх к ми и домой
const HOPE_B = [[64, 2], [71, 2], [76, 3], [75, 1], [73, 2], [71, 6]];
// Колыбельная Илиры (ми дорийский): квинта вверх, спуск по ступеням; вторая фраза дотягивается до до-диеза и домой
export const LULLABY_A = [[64, 3], [67, 1], [71, 4], [69, 2], [67, 1], [66, 1], [64, 4]];
export const LULLABY_B = [[62, 2], [64, 1], [66, 1], [67, 3], [69, 1], [71, 2], [74, 2], [73, 5], [71, 1], [64, 8]];
// Ксарг — два низких тона меди с паузой, как шаг: ми и си-бемоль (тритон вниз, не разрешается)
export const XARG = [[40, 2.5], [null, 1.2], [34, 4]];
// Остинато Надежды для рояля (под титром): та же четвёрка по кругу, вверх по октавам
const HOPE_OST = [64, 71, 73, 68, 76, 71];

// Аккорды как наборы нот
const Em = [40, 52, 55, 59, 64], Cmaj7 = [36, 52, 55, 59, 64], D = [38, 50, 57, 62, 66], G = [43, 50, 55, 59, 62];
const Bm = [35, 50, 54, 59, 62], Am = [45, 52, 57, 60, 64];
const E = [40, 52, 56, 59, 64], Amaj = [45, 52, 57, 61, 64], Badd = [47, 54, 59, 63, 66], Csm = [49, 56, 61, 64, 68];

// Остинато 3+3+2 ансамбля барабанов на такт из восьми восьмых
const PAT = [1, 0, 0, 1, 0, 0, 1, 0];

// ---------------------------------------------------------------- реплики (cue)
// sec — длина (без хвоста зала), peak — пик громкости (0…1), marks — секунды, под которые режет сцена,
// build(o) — партитура
export const CUES = {
  // Чёрный экран: колокол Арены — мерный удар каждые 5 с всю ночь (отсчёт до рассвета). Под ним гул и низкий
  // мужской хор; на третьем ударе вступает голос глашатая (сцена). Длинный хвост — до орбиты
  'pro-herald': {
    sec: 24, peak: 0.55, marks: { bell: [1, 6, 11, 16, 21], herald: 6.6 },
    build(o) {
      drone(o, 0, 24, 28, { gain: 0.06, attack: 6, release: 5, cut: 170 });
      for (const t of [1, 6, 11, 16, 21]) bell(o, t, 40, t < 11 ? 0.32 : 0.26, { wet: 0.95 });
      choir(o, 9, 15, [40, 47], { gain: 0.04, attack: 5, release: 4, vowel: 'oh', n: 4 });
      strings(o, 13, 11, [28, 40], { gain: 0.03, attack: 6, release: 4, cut: 500, dark: true });
    },
  },
  // Ксаррон с орбиты и спуск к Тарвэну. Струнные и педал-стил набухают к восходу Вэлкара (marks.star): удар суба,
  // хор раскрывается в мажор. Потом спуск — колокол издалека, хор держит, рояль впервые трогает Надежду
  'pro-velkar': {
    sec: 42, peak: 0.72, marks: { star: 9, descent: 18 },
    build(o) {
      drone(o, 0, 42, 28, { gain: 0.055, attack: 4, release: 6, cut: 200 });
      strings(o, 0, 20, [40, 47, 52, 59], { gain: 0.05, attack: 6, release: 5, cut: 2200, n: 5, dark: true });
      steel(o, 0.5, 12, [52, 59, 64], { gain: 0.045, attack: 5, release: 4, glide: 3 });
      shimmer(o, 3, 6, 0.06, { freq: 4500 });
      // Восход
      sub(o, 9, 0.4, { from: 48, to: 28, decay: 4 });
      taiko(o, 9, 0.35, { size: 0.7, players: 3, decay: 3.4, wet: 0.95 });
      steel(o, 8.8, 12, [76, 83], { gain: 0.032, attack: 1.2, release: 5, glide: 1 });
      choir(o, 9, 20, [52, 56, 59, 64], { gain: 0.035, attack: 2.5, release: 5, vowel: 'ah', n: 3 });
      brassChord(o, 9.2, 8, [40, 47, 52, 56], { gain: 0.05, open: 1100, shut: 300, rip: 0.04 });
      strings(o, 10, 22, [52, 56, 59, 64], { gain: 0.04, attack: 3, release: 6, cut: 2800, n: 5 });
      // Спуск: колокол Арены вдалеке, рояль — Надежда, едва-едва
      for (const t of [18, 23, 28, 33, 38]) bell(o, t, 40, 0.14, { wet: 1 });
      HOPE.reduce((b, [m, len]) => { if (m !== null) piano(o, 22 + b * 0.9, m + 12, 0.05, { len: 6, wet: 0.8, pan: 0.2 }); return b + len; }, 0);
      strings(o, 26, 16, [40, 52, 55, 59], { gain: 0.025, attack: 4, release: 5, cut: 1600, dark: true });
    },
  },
  // Казарма гвардии: полутьма, тишина, далёкий колокол. Тема Ксарга — два тона меди, низко и глухо (marks.xarg)
  'pro-barracks': {
    sec: 26, peak: 0.5, marks: { xarg: 9 },
    build(o) {
      drone(o, 0, 26, 28, { gain: 0.05, attack: 2, release: 5, cut: 160 });
      strings(o, 0.5, 24, [40, 47], { gain: 0.025, attack: 4, release: 5, cut: 900, dark: true, n: 4 });
      bell(o, 2, 40, 0.12, { wet: 1 });
      bell(o, 17, 40, 0.12, { wet: 1 });
      horns(o, 9, XARG, 1, { oct: -12, gain: 0.1, low: true, open: 800, shut: 200 });
      sub(o, 9, 0.25, { from: 44, to: 30, decay: 3 });
      sub(o, 12.7, 0.25, { from: 40, to: 28, decay: 3 });
      piano(o, 20, 52, 0.03, { len: 6, wet: 0.8 });
    },
  },
  // Комната Илиры. Надежда — четыре ноты рояля, её же Илира напевает без слов, под ней тихий струнный пласт.
  // На стуке (marks.knock) — гул темнеет, медь Ксарга глухо, издали; на звезде (marks.star) — вздох педал-стила
  // и высокий звон; к концу — тишина перед окном
  'pro-room': {
    sec: 66, peak: 0.45, marks: { knock: 20, star: 44 },
    build(o) {
      drone(o, 0, 66, 40, { gain: 0.025, attack: 4, release: 5, cut: 300, wet: 0.7 });
      strings(o, 1, 18, [52, 56, 59], { gain: 0.02, attack: 4, release: 4, cut: 1500, n: 4 });
      for (let r = 0; r < 3; r++) HOPE4.forEach((m, i) => piano(o, 2 + r * 6 + i * 1.25, m + (r === 2 ? 12 : 0), 0.06 - r * 0.008, { len: 6, wet: 0.7, pan: 0.15 }));
      voice(o, 8.2, [[64, 2], [71, 2], [73, 3], [68, 5]], 0.95, { gain: 0.05, vib: 11 });
      // Стук: всё темнеет, медь Ксарга издали
      drone(o, 20, 46, 28, { gain: 0.045, attack: 1.5, release: 5, cut: 170 });
      strings(o, 20.5, 22, [40, 47, 52], { gain: 0.028, attack: 3, release: 4, cut: 1100, dark: true, n: 4 });
      horns(o, 23, XARG, 1, { oct: -12, gain: 0.06, low: true, open: 650, shut: 180 });
      piano(o, 33, 52, 0.03, { len: 7, wet: 0.8 });
      piano(o, 38, 50, 0.03, { len: 7, wet: 0.8 });
      // Звезда на пелёнке: педал-стил, звон, Надежда наверху
      steel(o, 44, 14, [64, 71, 76], { gain: 0.035, attack: 1.5, release: 5, glide: 1.5 });
      bell(o, 44.05, 88, 0.05, { wet: 0.9 });
      HOPE4.forEach((m, i) => piano(o, 46 + i * 1.1, m + 12, 0.05, { len: 6, wet: 0.8, pan: -0.15 }));
      choir(o, 46, 14, [52, 56, 59, 64], { gain: 0.018, attack: 4, release: 5, vowel: 'oo', n: 3 });
    },
  },
  // Окно и прыжок: две секунды вдоха (marks.leap), удар — и полёт над ночным городом: струнные взлетают,
  // валторны берут Надежду, остинато струнных разгоняется к доку (переход в pro-escape)
  'pro-leap': {
    sec: 18, peak: 0.85, marks: { leap: 2.2 },
    build(o) {
      riser(o, 0, 2.2, 0.18, { drums: false, choirUp: true });
      sub(o, 2.2, 0.5, { from: 56, to: 30, decay: 3 });
      taiko(o, 2.2, 0.55, { size: 0.75, players: 4, decay: 2.6, wet: 0.9 });
      strings(o, 2.2, 15, [52, 59, 64, 68], { gain: 0.05, attack: 0.8, release: 4, cut: 3400, n: 5 });
      horns(o, 3, HOPE, 0.85, { oct: -12, gain: 0.08, open: 1500, shut: 320 });
      section(o, 3, HOPE, 0.85, { gain: 0.05, cut: 3600, n: 6 });
      choir(o, 2.4, 14, [52, 56, 59, 64], { gain: 0.03, attack: 1.2, release: 4, vowel: 'ah', n: 3 });
      const st = 60 / 120 / 2;
      for (let i = 0; i * st < 12; i++) stab(o, 6 + i * st, [52, 52, 56, 52][i % 4], st * 0.9, { gain: 0.03 + 0.02 * Math.min(1, i / 16), cut: 1600, pan: i % 2 ? 0.25 : -0.25 });
    },
  },
  // Побег: док верфей и тревога. Остинато низких струн 120 в минуту, барабаны 3+3+2; у Дэрры — светлее
  // (педал-стил), рычаг — удар (marks.lever); корабль поднимается — валторны. На тревоге (marks.alarm) колокол
  // бьёт часто, медь Ксарга; звезда Вэйр гаснет (marks.out) — один тяжёлый удар колокола и почти тишина
  'pro-escape': {
    sec: 52, peak: 0.8, marks: { lever: 15, alarm: 26, out: 36 },
    build(o) {
      const beat = 0.5, st = beat / 2;
      drone(o, 0, 50, 28, { gain: 0.05, attack: 1.5, release: 3, cut: 170 });
      for (let i = 0; i * st < 36; i++) {
        const t = i * st, acc = PAT[i % 8], k = t < 15 ? 0.5 : 0.8;
        stab(o, t, [40, 40, 41, 40][Math.floor(i / 8) % 4], st * 0.95, { oct: -12, gain: (acc ? 0.06 : 0.035) * k, cut: acc ? 1900 : 1200, pan: i % 2 ? 0.2 : -0.2 });
        if (acc && t > 3) taiko(o, t, 0.4 * k, { size: 0.9, players: 2, decay: 0.9, spread: 0.6 });
      }
      steel(o, 6, 9, [64, 71], { gain: 0.03, attack: 2.5, release: 3 });
      // Рычаг: удар, корабль встаёт — валторны и хор
      boom(o, 15, 0.7);
      horns(o, 15.5, HOPE, 0.8, { oct: -12, gain: 0.08, open: 1600 });
      choir(o, 15.5, 10, [52, 56, 59, 64], { gain: 0.03, attack: 1, release: 3, vowel: 'ah' });
      // Тревога: частый колокол, медь Ксарга
      for (let t = 26; t < 36; t += 1.25) bell(o, t, 40, 0.18, { wet: 0.85 });
      horns(o, 27, XARG, 1, { oct: -12, gain: 0.1, low: true });
      roll(o, 31, 5, 0.2, 0.7, { rate0: 6, rate1: 24, snares: true });
      // Звезда гаснет: один удар — и пустота
      bell(o, 36, 28, 0.42, { wet: 1 });
      sub(o, 36, 0.5, { from: 40, to: 24, decay: 5 });
      strings(o, 36.5, 15, [40, 47], { gain: 0.03, attack: 3, release: 5, cut: 800, dark: true });
    },
  },
  // «Папа… почему башня погасла?» — «Спи». Рояль, одна фраза колыбельной в низах, медь Ксарга на «Спи»
  'pro-sleep': {
    sec: 20, peak: 0.42, marks: { xarg: 8 },
    build(o) {
      drone(o, 0, 20, 28, { gain: 0.035, attack: 2, release: 4, cut: 160 });
      piano(o, 0.5, 64, 0.05, { len: 7, wet: 0.8 });
      piano(o, 3.5, 67, 0.04, { len: 7, wet: 0.8 });
      horns(o, 8, XARG, 0.9, { oct: -12, gain: 0.085, low: true, open: 700, shut: 200 });
      riser(o, 15.5, 2.5, 0.12, { drums: true, choirUp: false });
    },
  },
  // Погоня у Ксаррона, 104 удара в минуту: ансамбль барабанов 3+3+2, штрихи низких струн, медь Ксарга всё выше,
  // в середине Илира отвечает виолончелью (колыбельная). Накал растёт к концу; финального удара нет — его даёт pro-gate
  'pro-chase': {
    sec: 72, peak: 0.9, marks: { bpm: 104 },
    build(o) {
      const beat = 60 / 104, st = beat / 2, bars = Math.floor(70 / (beat * 4));
      const roots = [40, 40, 41, 40, 40, 41, 43, 41];
      drone(o, 0, 72, 28, { gain: 0.05, attack: 1.5, release: 3, cut: 160 });
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * beat * 4, r = roots[bar % 8], k = Math.min(1, 0.55 + bar * 0.018);
        for (let i = 0; i < 8; i++) {
          const t = t0 + i * st, acc = PAT[i];
          if (acc) taiko(o, t, 0.55 * k, { size: i === 0 ? 0.8 : 1, players: 3, decay: 0.9, spread: 0.6 });
          else if (bar > 1) taiko(o, t, 0.18 * k, { size: 1.7, players: 1, decay: 0.35, pan: i % 2 ? 0.4 : -0.4 });
          stab(o, t, r, st * 0.95, { oct: -12, gain: (acc ? 0.065 : 0.038) * k, cut: acc ? 2000 : 1300, pan: i % 2 ? 0.2 : -0.2 });
          if (bar >= 4 && (i === 3 || i === 6)) snare(o, t, 0.22 * k, { players: 2, tight: true });
        }
        if (bar % 2 === 0) sub(o, t0, 0.5 * k, { from: 56, to: 32, decay: 1.6 });
        if (bar % 4 === 3) roll(o, t0 + beat * 2.5, beat * 1.5, 0.2, 0.6 * k, { rate0: 8, rate1: 20, snares: bar > 10 });
        if (bar % 8 === 6) shimmer(o, t0, beat * 8, 0.05 * k);
      }
      choir(o, 18, 54, [52, 59, 64], { gain: 0.025, attack: 5, release: 3, vowel: 'oh', n: 3 });
      strings(o, 30, 42, [52, 59, 64], { gain: 0.03, attack: 6, release: 3, cut: 2400, trem: 0.6, n: 4 });
      // Медь Ксарга — трижды, каждый раз выше и шире
      horns(o, 2.3, XARG, beat * 1.4, { oct: -12, gain: 0.11, low: true });
      horns(o, 14.2, XARG, beat * 1.3, { gain: 0.09 });
      horns(o, 26.5, XARG, beat * 1.2, { oct: 12, gain: 0.055, n: 4 });
      horns(o, 26.5, XARG, beat * 1.2, { oct: -12, gain: 0.08, low: true });
      // Илира отвечает поверх остинато
      section(o, 33.5, LULLABY_A, beat * 1.5, { oct: -12, gain: 0.085, cut: 2600, n: 5 });
      steel(o, 44, 8, [64, 71], { gain: 0.035, attack: 2.5, release: 3 });
      horns(o, 48.5, XARG, beat, { oct: 12, gain: 0.07 });
      horns(o, 48.5, XARG, beat, { gain: 0.1, low: true });
      brassChord(o, 60, 6, [40, 47, 52, 56], { gain: 0.1, open: 1500, rip: 0.1, cresc: 0 });
      roll(o, 64, 6, 0.3, 0.9, { rate0: 6, rate1: 28, snares: true });
    },
  },
  // Выстрел: мир замирает. Суб-провал, дрожь высоких струн, обратный вздох — и удар на 1,6-й с: бум, визг металла;
  // после — медь Ксарга тяжело и низко, струнные держат тьму. Сцена возвращает погоню с того места, где прервала
  'pro-shot': {
    sec: 12, peak: 0.95, marks: { hit: 1.6 },
    build(o) {
      const c = o.c;
      sub(o, 0, 0.6, { from: 110, to: 28, decay: 2.2 });
      strings(o, 0, 12, [76, 77, 79], { gain: 0.03, attack: 0.3, release: 4, cut: 5000, trem: 0.8, n: 5 });
      shimmer(o, 0, 1.6, 0.14, { freq: 2500 });
      burst(o, 0, 1.6, { type: 'bandpass', freq: 90, to: 1800, q: 2, gain: 0.3, attack: 1.5, wet: 0.8, curve: 'lin' });
      boom(o, 1.6, 1.25);
      // Визг металла: пила падает сквозь узкий фильтр
      {
        const osc = c.createOscillator(), g = c.createGain(), bp = filter(c, 'bandpass', 2200, 6), drv = shaper(c, 3);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(2400, 1.6);
        osc.frequency.exponentialRampToValueAtTime(180, 2.6);
        bp.frequency.setValueAtTime(2400, 1.6);
        bp.frequency.exponentialRampToValueAtTime(240, 2.6);
        g.gain.setValueAtTime(0.0001, 1.6);
        g.gain.exponentialRampToValueAtTime(0.22, 1.64);
        g.gain.exponentialRampToValueAtTime(0.0001, 2.9);
        osc.connect(bp).connect(drv).connect(g).connect(o.dest(0.8));
        osc.start(1.6); osc.stop(3);
      }
      for (let i = 0; i < 18; i++) tick(o, 1.62 + Math.random() * 0.8, 0.04, rnd(-0.8, 0.8));
      horns(o, 2.3, XARG, 0.8, { oct: -12, gain: 0.11, low: true, rip: 0.12 });
      strings(o, 2.4, 9.6, [40, 47, 52], { gain: 0.05, attack: 1.5, release: 4, cut: 1600, dark: true, n: 5 });
      sub(o, 2.3, 0.3, { from: 44, to: 30, decay: 4 });
    },
  },
  // Врата: четыре секунды нарастания (шум, кластер, дробь, хор), на 4-й с удар и долгий хвост с хором и педал-стилом.
  // Сцена ставит его ровно за 4 с до вспышки — у Ксаррона, когда врата раскрываются и корабль ныряет в кольцо
  'pro-gate': {
    sec: 14, peak: 0.95, marks: { hit: 4 },
    build(o) {
      riser(o, 0, 4, 0.3);
      horns(o, 1.6, [[40, 1.2], [41, 1.2]], 1, { oct: -12, gain: 0.09, low: true });
      sub(o, 0, 0.4, { from: 40, to: 30, decay: 4 });
      boom(o, 4, 1.3);
      burst(o, 4.05, 3.2, { type: 'highpass', freq: 600, to: 9000, gain: 0.2, attack: 0.05, wet: 0.9 });
      choir(o, 4.1, 9, [40, 47, 52, 59], { gain: 0.05, attack: 0.6, release: 4, vowel: 'oh', n: 4 });
      steel(o, 4.2, 8, [64, 71, 76], { gain: 0.04, attack: 0.8, release: 4, glide: 5 });
      strings(o, 4.3, 8, [52, 59, 64], { gain: 0.04, attack: 1, release: 4, cut: 3000, n: 5 });
      drone(o, 4, 10, 28, { gain: 0.05, attack: 0.1, release: 5, cut: 200 });
    },
  },
  // Земля, гроза: тише и ниже погони. Глухой удар на каждую долю (92 в минуту), суб, тремоло струнных,
  // дроби малого барабана, медь Ксарга глухо, издали; высокие «капли» рояля
  'pro-storm': {
    sec: 56, peak: 0.7, marks: { bpm: 92 },
    build(o) {
      const beat = 60 / 92, bars = Math.floor(54 / (beat * 4));
      const roots = [40, 40, 41, 40, 40, 41, 43, 44];
      drone(o, 0, 56, 28, { gain: 0.06, attack: 1, release: 4, cut: 170 });
      strings(o, 0, 56, [40, 47, 52], { gain: 0.045, attack: 2, release: 4, cut: 1500, trem: 0.7, n: 5, dark: true });
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * beat * 4, r = roots[bar % 8];
        for (let i = 0; i < 4; i++) {
          const t = t0 + i * beat;
          taiko(o, t, i === 0 ? 0.5 : 0.3, { size: 0.8, players: 2, decay: 1.4, wet: 0.9 });
          stab(o, t, r, beat * 0.5, { oct: -12, gain: 0.04, cut: 900, pan: i % 2 ? 0.25 : -0.25 });
          if (i === 2) taiko(o, t + beat * 0.5, 0.2, { size: 1.6, players: 1, decay: 0.4, pan: 0.3 });
        }
        if (bar % 2 === 1) sub(o, t0, 0.4, { from: 50, to: 30, decay: 1.8 });
        if (bar % 4 === 2) roll(o, t0 + beat * 3, beat, 0.1, 0.35, { rate0: 10, rate1: 22, snares: true });
        if (bar % 3 === 0) piano(o, t0 + beat * rnd(1, 3), [83, 86, 88, 90][bar % 4], 0.03, { len: 4, pan: rnd(-0.5, 0.5), wet: 0.8 });
      }
      choir(o, 6, 48, [52, 59], { gain: 0.02, attack: 6, release: 4, vowel: 'oo', n: 3 });
      horns(o, 3, XARG, beat * 1.4, { oct: -12, gain: 0.07, low: true, open: 700, shut: 200 });
      horns(o, 18, XARG, beat * 1.3, { gain: 0.045, open: 800, shut: 220 });
      horns(o, 36, XARG, beat * 1.4, { oct: -12, gain: 0.08, low: true, open: 900, shut: 200 });
      steel(o, 28, 10, [64, 71], { gain: 0.03, attack: 3, release: 4 });
    },
  },
  // Колыбельная, впервые целиком: гроза будто стихает. Илира напевает без слов, под ней рояль редкими нотами
  // и тихий струнный пласт; на 18-й с вздох педал-стила. Под конец (marks.sigh), когда крышка закрыта, — вздох струн
  'pro-lullaby': {
    sec: 40, peak: 0.42, marks: { sigh: 30 },
    build(o) {
      const beat = 0.98;
      drone(o, 0, 40, 40, { gain: 0.03, attack: 3, release: 5, cut: 300, wet: 0.7 });
      strings(o, 0.5, 38, [55, 59, 64], { gain: 0.022, attack: 4, release: 5, cut: 1500, n: 4 });
      voice(o, 1.6, LULLABY_A, beat, { gain: 0.075, vib: 12 });
      voice(o, 1.6 + 16 * beat + 1.2, [...LULLABY_B, [null, 1]], beat, { gain: 0.07, vib: 12 });
      for (const [t, m, k] of [[1.6, 76, 0.035], [5.5, 71, 0.03], [9.4, 74, 0.032], [13.3, 73, 0.03], [17.2, 76, 0.034], [21.1, 71, 0.03], [25, 74, 0.028], [28.9, 73, 0.026]]) piano(o, t, m, k, { len: 6, pan: 0.25, wet: 0.7 });
      for (const [t, m] of [[3.5, 52], [11.3, 48], [19.1, 50], [27, 52]]) piano(o, t, m, 0.03, { len: 7, pan: -0.3, wet: 0.7 });
      steel(o, 18, 9, [71, 76], { gain: 0.03, attack: 3, release: 4, glide: 2 });
      section(o, 30, [[52, 3], [50, 5]], 1, { oct: -12, gain: 0.04, cut: 1400, n: 5, dark: true, wet: 0.8 });
      strings(o, 31, 9, [40, 47], { gain: 0.025, attack: 2.5, release: 4, cut: 900, dark: true });
      piano(o, 34, 64, 0.04, { len: 7, wet: 0.8 });
      piano(o, 34, 52, 0.035, { len: 7, wet: 0.8 });
    },
  },
  // Последний разговор и семя: под Илирой — рояль арпеджио (прощание), под Ксаргом — медь его темы.
  // Бросок семени (marks.seed): низкий удар, далёкий гул, гора отвечает (marks.mountain) — суб и хор вниз
  'pro-seed': {
    sec: 44, peak: 0.6, marks: { seed: 22, mountain: 25.5 },
    build(o) {
      const beat = 1.05;
      const ch = [[Em, 4], [Cmaj7, 4], [D, 4], [Bm, 4], [Em, 6]];
      let t = 0;
      for (const [chord, len] of ch) {
        const dur = len * beat;
        strings(o, t, dur + 1.5, chord.slice(1), { gain: 0.028, attack: 1.4, release: 1.8, cut: 1700, n: 3 });
        drone(o, t, dur + 1, chord[0] - 12, { gain: 0.04, attack: 1, release: 1.5, cut: 240 });
        const arp = [chord[1], chord[2], chord[3], chord[4], chord[2] + 12];
        for (let i = 0; i < len * 2; i++) piano(o, t + i * beat / 2, arp[i % arp.length] + 12, 0.045 + 0.01 * (i % 2), { len: 4, pan: i % 2 ? 0.3 : -0.3, wet: 0.65 });
        t += dur;
      }
      horns(o, 11, XARG, 1, { oct: -12, gain: 0.08, low: true, open: 800, shut: 200 });
      // Семя: удар, гул над морем, гора
      boom(o, 22, 0.55);
      drone(o, 22, 20, 28, { gain: 0.05, attack: 0.2, release: 6, cut: 150 });
      sub(o, 25.5, 0.45, { from: 36, to: 22, decay: 5 });
      choir(o, 25.5, 12, [40, 46], { gain: 0.035, attack: 1, release: 5, vowel: 'oh', n: 4 });
      horns(o, 30, XARG, 1.1, { oct: -12, gain: 0.09, low: true });
      strings(o, 30, 14, [28, 40, 46], { gain: 0.03, attack: 3, release: 5, cut: 700, dark: true });
    },
  },
  // Гибель Врат: Илира направляет корабль в кольцо. Нарастание всем оркестром, Надежда у меди поверх
  // (marks.duty — «Сила — это долг»), удар (marks.hit) — и музыка обрывается: дальше тишина и звон (сцена)
  'pro-duty': {
    sec: 12.2, peak: 0.95, marks: { duty: 4.5, hit: 9 },
    build(o) {
      strings(o, 0, 9, [52, 56, 59, 64], { gain: 0.05, attack: 3, release: 0.05, cut: 3200, trem: 0.4, n: 5 });
      choir(o, 0.5, 8.5, [52, 59, 64, 68], { gain: 0.04, attack: 4, release: 0.05, vowel: 'ah', n: 3 });
      horns(o, 1, HOPE, 0.9, { oct: -12, gain: 0.09, open: 1700, shut: 320, cresc: 0.5 });
      section(o, 1, HOPE, 0.9, { gain: 0.06, cut: 3800, n: 6 });
      roll(o, 5, 4, 0.2, 0.9, { rate0: 6, rate1: 30, snares: true });
      riser(o, 6, 3, 0.28, { drums: false, choirUp: true });
      boom(o, 9, 1.4);
    },
  },
  // По ту сторону: в гаснущем кольце гибнет корабль, лицо Ксарга. Только рояль, одна нота — и долгий хвост
  'pro-after': {
    sec: 16, peak: 0.3, marks: {},
    build(o) {
      piano(o, 1, 52, 0.06, { len: 9, wet: 0.85 });
      piano(o, 1, 64, 0.05, { len: 9, wet: 0.85 });
      strings(o, 3, 12, [40, 47, 52], { gain: 0.015, attack: 5, release: 5, cut: 900, dark: true });
      piano(o, 9, 71, 0.03, { len: 8, wet: 0.9 });
    },
  },
  // Берег на рассвете: тишина после грозы. Прибой в музыке — тихий шум, качающийся как волна; рояль один
  // повторяет колыбельную (её подхватывает тот, кто нашёл ребёнка), педал-стил; на голосе капсулы (marks.voice)
  // — высокая нота и вздох; на «Адриан» (marks.name) — Надежда, едва слышно
  'pro-shore': {
    sec: 58, peak: 0.46, marks: { voice: 30, name: 40 },
    build(o) {
      const c = o.c;
      {
        const s = c.createBufferSource(), g = c.createGain(), bp = filter(c, 'bandpass', 420, 0.5), lfo = c.createOscillator(), lg = c.createGain();
        s.buffer = o.nz; s.loop = true;
        g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.026, 4); g.gain.setValueAtTime(0.026, 52); g.gain.linearRampToValueAtTime(0, 58);
        lfo.frequency.value = 0.11; lg.gain.value = 260;
        lfo.connect(lg).connect(bp.frequency);
        s.connect(bp).connect(g).connect(o.dest(0.7));
        s.start(0); s.stop(58.5); lfo.start(0); lfo.stop(58.5);
      }
      drone(o, 0, 58, 40, { gain: 0.022, attack: 5, release: 6, cut: 260, wet: 0.7 });
      LULLABY_A.reduce((b, [m, len]) => { if (m !== null) piano(o, 5 + b * 1.25, m + 12, 0.09, { len: 6, wet: 0.75 }); return b + len; }, 0);
      strings(o, 8, 18, [52, 55, 59], { gain: 0.017, attack: 5, release: 4, cut: 1500, n: 4 });
      steel(o, 22, 12, [64, 71, 76], { gain: 0.03, attack: 4, release: 5, glide: 2 });
      // Голос капсулы: высокая нота рояля и вздох
      piano(o, 30, 83, 0.07, { len: 7, pan: 0.2, wet: 0.8 });
      section(o, 31, [[64, 3], [62, 4]], 1, { gain: 0.035, cut: 2400, n: 4, wet: 0.8 });
      strings(o, 36, 22, [48, 52, 55, 59], { gain: 0.02, attack: 4, release: 6, cut: 1700, n: 4 });
      // «Адриан»: Надежда, впервые на Земле — рояль и педал-стил
      HOPE4.forEach((m, i) => piano(o, 40 + i * 1.6, m + 12, 0.09, { len: 7, wet: 0.8 }));
      steel(o, 44, 14, [68, 76], { gain: 0.028, attack: 2.5, release: 6, glide: 1 });
      choir(o, 42, 16, [52, 56, 59, 64], { gain: 0.018, attack: 5, release: 6, vowel: 'oo', n: 3 });
    },
  },
  // Кран вверх, восход, название игры и «Двадцать лет спустя». Нарастание на минуту: остинато рояля (Надежда),
  // педал-стил, суб; струнные; Надежда у валторн и всего оркестра (marks.peak) под восход; на marks.card —
  // название; с marks.twenty — последний аккорд ми мажор у меди и хора, барабаны уходят
  'title': {
    sec: 66, peak: 0.95, marks: { horns: 18, peak: 30, card: 38, twenty: 52 },
    build(o) {
      const bpm = 66, beat = 60 / bpm, st = beat / 2;
      const ch = [[E, 8], [Amaj, 4], [Badd, 4], [E, 8], [Csm, 4], [Amaj, 4], [E, 8], [Badd, 4], [Amaj, 4], [E, 8]];
      for (let i = 0; i * st < 52; i++) {
        const t = i * st, k = 0.03 + 0.04 * Math.min(1, t / 26);
        piano(o, t, HOPE_OST[i % 6] + (i % 12 >= 6 ? 0 : -12), k, { len: 2.5, pan: i % 2 ? 0.25 : -0.25, wet: 0.55 });
      }
      drone(o, 0, 58, 28, { gain: 0.06, attack: 2, release: 8, cut: 200 });
      steel(o, 0.5, 10, [64, 71], { gain: 0.04, attack: 3, release: 4, glide: 2 });
      let t = 0;
      for (const [chord, len] of ch) {
        const dur = len * beat;
        if (t >= 6) strings(o, t, dur + 1.2, chord.slice(1), { gain: 0.03 + 0.03 * Math.min(1, t / 30), attack: 1, release: 1.5, cut: 2800, n: 4 });
        if (t >= 18) brassChord(o, t, dur, [chord[0], chord[0] + 12, chord[2]], { gain: 0.05 + 0.03 * Math.min(1, (t - 18) / 14), low: true, open: 1200, shut: 300, rip: 0.05 });
        if (t >= 6 && t < 52) {
          for (let b = 0; b < len; b++) {
            const tb = t + b * beat;
            if (t >= 18) {
              taiko(o, tb, b % 2 === 0 ? 0.6 : 0.4, { size: 0.85, players: 3, decay: 1.0, spread: 0.6 });
              snare(o, tb + st, 0.25, { players: 2, tight: true });
              if (b % 4 === 3) roll(o, tb + st, st, 0.15, 0.5, { rate0: 12, rate1: 24, snares: true });
            } else taiko(o, tb, b % 2 === 0 ? 0.35 : 0.2, { size: 0.9, players: 2, decay: 1.3, wet: 0.8 });
            if (b % 4 === 0) sub(o, tb, t >= 18 ? 0.6 : 0.4, { from: 54, to: 32, decay: 1.8 });
          }
        }
        t += dur;
      }
      // Тема: струнные (6), валторны (18) и во всю силу (30) — под восход и название
      section(o, 6, HOPE, beat, { gain: 0.07, cut: 3400, n: 6 });
      section(o, 6 + 12 * beat, HOPE_B, beat, { gain: 0.06, cut: 3400, n: 6 });
      choir(o, 6, 24, [52, 56, 59, 64], { gain: 0.035, attack: 4, release: 4, vowel: 'ah', n: 3 });
      horns(o, 18, HOPE, beat, { oct: -12, gain: 0.095, open: 1500, shut: 320, n: 5 });
      section(o, 18, HOPE, beat, { gain: 0.05, cut: 3600, n: 6, pan: -0.2 });
      horns(o, 18 + 12 * beat, HOPE_B, beat, { oct: -12, gain: 0.09, open: 1500, shut: 320, n: 5 });
      shimmer(o, 26, 4, 0.1);
      horns(o, 30, HOPE, beat, { gain: 0.1, open: 1900, shut: 380, n: 5 });
      horns(o, 30, HOPE, beat, { oct: -12, gain: 0.08, low: true });
      section(o, 30, HOPE, beat, { oct: 12, gain: 0.06, cut: 4200, n: 6, pan: 0.2 });
      horns(o, 30 + 12 * beat, HOPE_B, beat, { gain: 0.1, open: 1900, shut: 380, n: 5 });
      section(o, 30 + 12 * beat, HOPE_B, beat, { oct: 12, gain: 0.055, cut: 4200, n: 6 });
      choir(o, 30, 22, [64, 68, 71, 76], { gain: 0.04, attack: 2, release: 6, vowel: 'ah', n: 3 });
      steel(o, 30, 18, [76, 83], { gain: 0.035, attack: 2, release: 6 });
      boom(o, 52, 0.9);
      brassChord(o, 52, 10, [40, 52, 56, 59, 64], { gain: 0.1, open: 1600, shut: 350, rip: 0.08 });
      choir(o, 52, 14, [52, 56, 59, 64, 68], { gain: 0.045, attack: 1.5, release: 8, vowel: 'ah', n: 3 });
      steel(o, 53, 13, [64, 71, 76], { gain: 0.04, attack: 2, release: 8 });
      shimmer(o, 48, 4, 0.12);
    },
  },

  // ================================================================ глава 1 «Падение»
  // Остров, полдень: светло и просто. Педал-стил, рояль ведёт колыбельную в мажоре (её Сэм пел двадцать лет),
  // лёгкие струнные; к концу (marks.dim) — свет уходит, остаётся один тон
  'c1-isle': {
    sec: 64, peak: 0.4, marks: { dim: 52 },
    build(o) {
      drone(o, 0, 60, 40, { gain: 0.018, attack: 5, release: 5, cut: 320, wet: 0.7 });
      steel(o, 0.5, 18, [64, 71, 76], { gain: 0.03, attack: 4, release: 5, glide: 2 });
      const ch = [[E, 8], [Amaj, 8], [E, 8], [Badd, 8], [Csm, 8], [Amaj, 8]];
      let t = 2;
      for (const [chord, len] of ch) {
        strings(o, t, len + 1.5, chord.slice(1, 4), { gain: 0.016, attack: 2.5, release: 2, cut: 1800, n: 4 });
        for (let i = 0; i < len; i += 2) piano(o, t + i, chord[1 + (i / 2) % 3] + 12, 0.028, { len: 4, pan: i % 4 ? 0.3 : -0.3, wet: 0.6 });
        t += len;
      }
      LULLABY_A.reduce((b, [m, len]) => { if (m !== null) piano(o, 10 + b * 1.1, m + 12, 0.05, { len: 5, wet: 0.7, pan: 0.1 }); return b + len; }, 0);
      steel(o, 30, 14, [68, 76], { gain: 0.025, attack: 3, release: 5, glide: 1 });
      strings(o, 50, 12, [52, 59], { gain: 0.014, attack: 3, release: 4, cut: 900, dark: true });
    },
  },
  // Лайнер: свет темнеет. Суб и тремоло высоких струн, медь кластером; пролёт над пляжем (marks.over) —
  // глухой удар и провал; потом «Иди» — тихо, и разгон к взлёту (marks.go)
  'c1-plane': {
    sec: 46, peak: 0.85, marks: { over: 9, go: 38 },
    build(o) {
      drone(o, 0, 44, 28, { gain: 0.06, attack: 1, release: 4, cut: 180 });
      strings(o, 0, 12, [76, 77, 79], { gain: 0.03, attack: 1.5, release: 3, cut: 5000, trem: 0.8, n: 5 });
      strings(o, 0.5, 11, [40, 41, 47], { gain: 0.05, attack: 2, release: 3, cut: 1300, trem: 0.5, dark: true, n: 5 });
      brassChord(o, 4, 6, [40, 41, 46, 52], { gain: 0.06, open: 900, shut: 250, cresc: 1 });
      roll(o, 5, 4, 0.1, 0.6, { rate0: 6, rate1: 22, snares: false });
      boom(o, 9, 1.1);
      sub(o, 9, 0.6, { from: 48, to: 24, decay: 5 });
      choir(o, 9.2, 10, [40, 46, 52], { gain: 0.035, attack: 0.8, release: 5, vowel: 'oh', n: 4 });
      // «Иди»: рояль, две ноты Надежды
      piano(o, 22, 64, 0.06, { len: 7, wet: 0.8 });
      piano(o, 24, 71, 0.05, { len: 7, wet: 0.8 });
      strings(o, 21, 17, [52, 56, 59], { gain: 0.025, attack: 4, release: 2, cut: 2000, n: 4 });
      riser(o, 33, 5, 0.22, { drums: true, choirUp: true });
      taiko(o, 38, 0.6, { size: 0.75, players: 4, decay: 2.4, wet: 0.9 });
      sub(o, 38, 0.5, { from: 56, to: 30, decay: 3 });
      strings(o, 38, 8, [52, 59, 64, 68], { gain: 0.045, attack: 0.5, release: 3, cut: 3400, n: 5 });
    },
  },
  // Погоня: 112 в минуту, остинато низких струн 3+3+2, барабаны; Надежда пробивается у валторн обрывками
  // (две ноты, три ноты), но не целиком — он ещё не тот, кем станет. Сцена играет её по кругу, пока погоня идёт
  'c1-chase': {
    sec: 96, peak: 0.82, marks: { bpm: 112, loop: 14 },
    build(o) {
      const beat = 60 / 112, st = beat / 2, bars = Math.floor(94 / (beat * 4));
      const roots = [40, 40, 45, 43, 40, 40, 45, 47];
      drone(o, 0, 96, 28, { gain: 0.05, attack: 1.5, release: 3, cut: 170 });
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * beat * 4, r = roots[bar % 8], k = Math.min(1, 0.5 + bar * 0.02);
        for (let i = 0; i < 8; i++) {
          const t = t0 + i * st, acc = PAT[i];
          if (acc) taiko(o, t, 0.45 * k, { size: 0.9, players: 3, decay: 0.9, spread: 0.6 });
          stab(o, t, r, st * 0.95, { oct: -12, gain: (acc ? 0.06 : 0.035) * k, cut: acc ? 2000 : 1300, pan: i % 2 ? 0.2 : -0.2 });
          if (bar >= 6 && (i === 3 || i === 6)) snare(o, t, 0.18 * k, { players: 2, tight: true });
        }
        if (bar % 2 === 0) sub(o, t0, 0.4 * k, { from: 56, to: 32, decay: 1.5 });
        if (bar % 8 === 7) roll(o, t0 + beat * 2.5, beat * 1.5, 0.15, 0.55 * k, { rate0: 8, rate1: 22, snares: true });
      }
      strings(o, 8, 86, [52, 59, 64], { gain: 0.028, attack: 6, release: 3, cut: 2600, trem: 0.5, n: 4 });
      // Обрывки Надежды: две ноты, потом три, выше
      horns(o, 16, [[64, 2], [71, 4]], beat, { oct: -12, gain: 0.08, open: 1400, shut: 320 });
      horns(o, 38, [[64, 2], [71, 2], [73, 4]], beat, { oct: -12, gain: 0.085, open: 1500, shut: 320 });
      section(o, 60, [[64, 2], [71, 2], [73, 4]], beat, { gain: 0.05, cut: 3400, n: 6 });
      horns(o, 60, [[64, 2], [71, 2], [73, 4]], beat, { gain: 0.07, open: 1700, shut: 360 });
      choir(o, 40, 50, [52, 59, 64], { gain: 0.022, attack: 6, release: 3, vowel: 'ah', n: 3 });
    },
  },
  // Захват: металл стонет, тянет вниз. Низкие струны, медь давит; предел над набережной — тишина под тремоло,
  // и на marks.horn валторна берёт первые две ноты Надежды; ровно — оркестр выдыхает, Надежда целиком у струн
  'c1-hold': {
    sec: 62, peak: 0.88, marks: { horn: 24, level: 34 },
    build(o) {
      drone(o, 0, 60, 28, { gain: 0.06, attack: 0.5, release: 4, cut: 180 });
      strings(o, 0, 22, [40, 41, 47, 52], { gain: 0.05, attack: 1, release: 2, cut: 1600, trem: 0.6, dark: true, n: 5 });
      for (let i = 0; i < 8; i++) taiko(o, 1 + i * 2.4, 0.4 + i * 0.03, { size: 0.8, players: 3, decay: 1.6, wet: 0.85 });
      brassChord(o, 6, 8, [40, 46, 52], { gain: 0.07, low: true, open: 900, shut: 250, cresc: 1 });
      brassChord(o, 14, 8, [41, 47, 53], { gain: 0.08, low: true, open: 1000, shut: 260, cresc: 1 });
      roll(o, 18, 5, 0.15, 0.8, { rate0: 6, rate1: 28, snares: true });
      // Предел: всё уходит, одно тремоло — и валторна
      strings(o, 22.5, 12, [76, 79], { gain: 0.025, attack: 0.3, release: 3, cut: 5000, trem: 0.9, n: 5 });
      horns(o, 24, [[64, 2], [71, 5]], 0.9, { oct: -12, gain: 0.1, open: 1600, shut: 320 });
      sub(o, 24, 0.4, { from: 40, to: 28, decay: 4 });
      // Ровно: оркестр выдыхает, Надежда целиком
      boom(o, 34, 0.6);
      strings(o, 34, 26, [52, 56, 59, 64], { gain: 0.05, attack: 1.2, release: 5, cut: 3200, n: 5 });
      section(o, 34.5, HOPE, 1.0, { gain: 0.06, cut: 3600, n: 6 });
      horns(o, 35, HOPE, 1.0, { oct: -12, gain: 0.07, open: 1500, shut: 320 });
      choir(o, 34.5, 22, [52, 56, 59, 64], { gain: 0.03, attack: 2, release: 5, vowel: 'ah', n: 3 });
      steel(o, 46, 14, [64, 71, 76], { gain: 0.03, attack: 2, release: 5 });
    },
  },
  // Посадка: удар (marks.hit) и долгий хвост — до тишины, в которой слышно только шипение
  'c1-water': {
    sec: 16, peak: 0.8, marks: { hit: 1 },
    build(o) {
      riser(o, 0, 1, 0.15, { drums: false, choirUp: false });
      boom(o, 1, 1.0);
      sub(o, 1, 0.5, { from: 44, to: 24, decay: 6 });
      choir(o, 1.2, 10, [40, 47, 52], { gain: 0.035, attack: 0.4, release: 6, vowel: 'oh', n: 4 });
      strings(o, 1.3, 12, [52, 59, 64], { gain: 0.035, attack: 0.6, release: 6, cut: 2400, n: 5 });
    },
  },
  // После: телефоны, эфир, вечер. Рояль один — Надежда медленно и тихо, струнные тёплым пластом, педал-стил;
  // к горам (marks.mountain) — темнее, медь Ксарга где-то очень глубоко
  'c1-news': {
    sec: 74, peak: 0.42, marks: { mountain: 58 },
    build(o) {
      drone(o, 0, 72, 40, { gain: 0.022, attack: 4, release: 5, cut: 300, wet: 0.7 });
      strings(o, 2, 30, [52, 56, 59], { gain: 0.02, attack: 4, release: 4, cut: 1700, n: 4 });
      for (let r = 0; r < 2; r++) HOPE4.forEach((m, i) => piano(o, 4 + r * 9 + i * 1.6, m + 12 * r, 0.05, { len: 6, wet: 0.75, pan: 0.15 }));
      steel(o, 20, 14, [64, 71, 76], { gain: 0.03, attack: 3, release: 5, glide: 2 });
      strings(o, 30, 26, [49, 52, 56, 61], { gain: 0.022, attack: 4, release: 4, cut: 1800, n: 4 });
      piano(o, 36, 76, 0.04, { len: 6, wet: 0.8 });
      piano(o, 44, 73, 0.035, { len: 6, wet: 0.8 });
      // Горы
      drone(o, 56, 16, 28, { gain: 0.04, attack: 2, release: 5, cut: 160 });
      strings(o, 57, 15, [40, 47], { gain: 0.025, attack: 3, release: 5, cut: 800, dark: true });
      horns(o, 60, XARG, 1, { oct: -12, gain: 0.05, low: true, open: 600, shut: 180 });
    },
  },
  // Маяк, ночь: рояль колыбельной в низах, струнные тихо; спуск в подвал — темнее; сундук и звезда (marks.star) —
  // педал-стил и высокий звон; отблеск под водой (marks.glint) — хор вздохом
  'c1-night': {
    sec: 110, peak: 0.4, marks: { star: 74, glint: 92 },
    build(o) {
      drone(o, 0, 108, 40, { gain: 0.022, attack: 5, release: 6, cut: 280, wet: 0.7 });
      strings(o, 1, 30, [52, 55, 59], { gain: 0.018, attack: 5, release: 4, cut: 1400, n: 4 });
      LULLABY_A.reduce((b, [m, len]) => { if (m !== null) piano(o, 4 + b * 1.3, m, 0.05, { len: 6, wet: 0.8 }); return b + len; }, 0);
      piano(o, 28, 64, 0.035, { len: 8, wet: 0.85 });
      strings(o, 30, 30, [48, 52, 55, 59], { gain: 0.018, attack: 4, release: 5, cut: 1500, n: 4 });
      // Подвал: ниже и темнее
      drone(o, 46, 30, 28, { gain: 0.03, attack: 3, release: 4, cut: 170 });
      strings(o, 48, 24, [40, 47, 52], { gain: 0.02, attack: 4, release: 4, cut: 900, dark: true });
      piano(o, 56, 52, 0.03, { len: 7, wet: 0.85 });
      // Звезда теплеет
      steel(o, 74, 14, [64, 71, 76], { gain: 0.035, attack: 1.5, release: 5, glide: 1.5 });
      bell(o, 74.05, 88, 0.05, { wet: 0.9 });
      HOPE4.forEach((m, i) => piano(o, 76 + i * 1.2, m + 12, 0.045, { len: 6, wet: 0.8, pan: -0.15 }));
      // Отблеск
      choir(o, 92, 14, [52, 56, 59, 64], { gain: 0.025, attack: 2, release: 6, vowel: 'oo', n: 3 });
      shimmer(o, 92.5, 4, 0.05, { freq: 5000 });
    },
  },
  // Костюм: рояль — Надежда, одна; на втором круге — струнные, педал-стил и хор, без барабанов.
  // Это не титр, а вдох: громко будет потом
  'c1-hope': {
    sec: 30, peak: 0.6, marks: { strings: 8, end: 26 },
    build(o) {
      drone(o, 0, 30, 40, { gain: 0.025, attack: 3, release: 6, cut: 300, wet: 0.7 });
      HOPE4.forEach((m, i) => piano(o, 1 + i * 1.6, m + 12, 0.07, { len: 7, wet: 0.75 }));
      strings(o, 8, 20, [52, 56, 59, 64], { gain: 0.04, attack: 3, release: 6, cut: 3000, n: 5 });
      section(o, 8.5, HOPE, 1.2, { gain: 0.055, cut: 3600, n: 6 });
      section(o, 8.5 + 12 * 1.2, HOPE_B.slice(0, 4), 1.2, { gain: 0.045, cut: 3600, n: 6 });
      steel(o, 9, 18, [64, 71, 76], { gain: 0.03, attack: 3, release: 6, glide: 2 });
      choir(o, 10, 18, [52, 56, 59, 64], { gain: 0.028, attack: 3, release: 6, vowel: 'ah', n: 3 });
      sub(o, 8, 0.25, { from: 40, to: 28, decay: 4 });
    },
  },

  // ================================================================ глава 2 «Надежда»
  // Пирс, утро: тихий светлый пласт струнных и педал-стил, рояль редкими нотами — город ждёт.
  // Рисунок к небу (marks.horn) — одна валторна, одна нота, и тишина вокруг; взлёт (marks.lift) — вдох струнных
  'c2-pier': {
    sec: 100, peak: 0.42, marks: { horn: 44, lift: 84 },
    build(o) {
      drone(o, 0, 98, 40, { gain: 0.02, attack: 6, release: 5, cut: 300, wet: 0.7 });
      steel(o, 1, 22, [64, 71, 76], { gain: 0.028, attack: 5, release: 6, glide: 2 });
      const ch = [[E, 10], [Csm, 10], [Amaj, 10], [E, 10]];
      let t = 3;
      for (const [chord, len] of ch) {
        strings(o, t, len + 2, chord.slice(1, 4), { gain: 0.016, attack: 3.5, release: 3, cut: 1700, n: 4 });
        piano(o, t + 1, chord[2] + 12, 0.03, { len: 6, wet: 0.75, pan: 0.25 });
        piano(o, t + 5.5, chord[3] + 12, 0.024, { len: 6, wet: 0.75, pan: -0.25 });
        t += len;
      }
      // Рисунок: всё стихает до одного тона — и валторна
      strings(o, 41, 10, [76], { gain: 0.012, attack: 2, release: 4, cut: 4000, trem: 0.3, n: 4 });
      horns(o, 44, [[64, 6]], 1, { oct: -12, gain: 0.085, open: 1300, shut: 300 });
      steel(o, 46, 14, [64, 71], { gain: 0.025, attack: 3, release: 6, glide: 1.5 });
      // Девочка, вопрос Миры: тёплое, рояль Надежды наполовину
      strings(o, 54, 26, [52, 56, 59, 64], { gain: 0.02, attack: 4, release: 4, cut: 2000, n: 4 });
      [64, 71].forEach((m, i) => piano(o, 58 + i * 1.6, m + 12, 0.045, { len: 7, wet: 0.8 }));
      // Рация, взлёт: вдох и подъём
      riser(o, 80, 4, 0.14, { drums: false, choirUp: true });
      strings(o, 84, 14, [52, 59, 64, 68], { gain: 0.035, attack: 0.6, release: 5, cut: 3200, n: 5 });
      sub(o, 84, 0.3, { from: 48, to: 30, decay: 3 });
    },
  },
  // День в городе: светлое остинато 96 в минуту без барабанов войны — пиццикато и рояль восьмыми, педал-стил,
  // Надежда у струнных обрывками (две ноты). Пока день идёт, сцена запускает реплику по кругу
  'c2-day': {
    sec: 100, peak: 0.5, marks: { bpm: 96 },
    build(o) {
      const beat = 60 / 96, st = beat / 2, bars = Math.floor(98 / (beat * 4));
      const prog = [E, E, Csm, Amaj, E, Badd, Amaj, Amaj];
      drone(o, 0, 100, 40, { gain: 0.018, attack: 3, release: 4, cut: 260, wet: 0.6 });
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * beat * 4, ch = prog[bar % 8], k = Math.min(1, 0.55 + bar * 0.02);
        for (let i = 0; i < 8; i++) {
          const t = t0 + i * st;
          stab(o, t, ch[1 + (i % 3)], st * 0.6, { gain: (i % 4 === 0 ? 0.035 : 0.022) * k, cut: 2400, pan: i % 2 ? 0.25 : -0.25, wet: 0.5 });
          if (i % 2 === 0) piano(o, t + 0.01, ch[1 + ((i / 2) % 4 === 3 ? 2 : (i / 2) % 3)] + 12, 0.02 * k, { len: 2.5, wet: 0.5, pan: 0.1 });
        }
        if (bar % 2 === 0) strings(o, t0, beat * 8.5, ch.slice(1, 4), { gain: 0.015 * k, attack: 2, release: 2, cut: 2000, n: 4 });
        if (bar % 8 === 4) taiko(o, t0, 0.12, { size: 0.6, players: 2, decay: 1.4, wet: 0.8 });
      }
      steel(o, 6, 30, [64, 71, 76], { gain: 0.022, attack: 4, release: 5, glide: 2 });
      section(o, 20, [[64, 2], [71, 6]], beat, { gain: 0.035, cut: 3000, n: 5 });
      section(o, 52, [[64, 2], [71, 2], [73, 6]], beat, { gain: 0.035, cut: 3200, n: 5 });
      steel(o, 64, 30, [68, 76], { gain: 0.02, attack: 4, release: 5, glide: 2 });
      section(o, 80, [[64, 2], [71, 6]], beat, { gain: 0.038, cut: 3200, n: 5 });
    },
  },
  // Мост: отбойник рвётся (marks.snap) — тремоло, глухой удар у воды (marks.splash), тянущий низ
  'c2-drop': {
    sec: 14, peak: 0.75, marks: { snap: 0.8, splash: 2.6 },
    build(o) {
      strings(o, 0, 4, [76, 77], { gain: 0.03, attack: 0.3, release: 2, cut: 5000, trem: 0.9, n: 5 });
      riser(o, 0, 0.8, 0.12, { drums: false, choirUp: false });
      boom(o, 2.6, 0.9);
      sub(o, 2.6, 0.5, { from: 44, to: 26, decay: 4 });
      strings(o, 2.7, 10, [40, 41, 47], { gain: 0.04, attack: 0.5, release: 4, cut: 1200, dark: true, n: 5 });
      choir(o, 2.8, 9, [40, 46], { gain: 0.025, attack: 0.6, release: 5, vowel: 'oh', n: 3 });
    },
  },
  // Поймал: струнные подхватывают две ноты Надежды, тепло и коротко
  'c2-lift': {
    sec: 16, peak: 0.55,
    build(o) {
      drone(o, 0, 15, 40, { gain: 0.02, attack: 1, release: 4, cut: 300 });
      strings(o, 0, 14, [52, 56, 59], { gain: 0.035, attack: 1, release: 5, cut: 2800, n: 5 });
      section(o, 0.8, [[64, 2], [71, 6]], 0.9, { gain: 0.06, cut: 3600, n: 6 });
      steel(o, 1.5, 12, [64, 71, 76], { gain: 0.03, attack: 2, release: 5, glide: 1.5 });
    },
  },
  // Вечер на острове: рояль внизу, тёплые струнные, колыбельная Сэма в мажоре — тише, чем в главе 1.
  // Второй толчок (marks.quake) — один низкий тон меди, длиннее, чем в главе 1, и ничего больше
  'c2-sam': {
    sec: 96, peak: 0.4, marks: { quake: 74 },
    build(o) {
      drone(o, 0, 72, 40, { gain: 0.02, attack: 5, release: 5, cut: 280, wet: 0.7 });
      const ch = [[Amaj, 9], [E, 9], [Csm, 9], [Amaj, 9], [Badd, 9], [E, 9], [Amaj, 10]];
      let t = 2;
      for (const [chord, len] of ch) {
        strings(o, t, len + 2, chord.slice(1, 4), { gain: 0.015, attack: 3, release: 3, cut: 1500, n: 4 });
        piano(o, t + 0.5, chord[0] + 12, 0.03, { len: 7, wet: 0.7 });
        piano(o, t + 4.5, chord[2], 0.024, { len: 6, wet: 0.7, pan: 0.2 });
        t += len;
      }
      LULLABY_A.reduce((b, [m, len]) => { if (m !== null) piano(o, 30 + b * 1.4, m + 12, 0.04, { len: 6, wet: 0.8, pan: -0.1 }); return b + len; }, 0);
      // Толчок: свет уходит, медь Ксарга — одна нота, долго
      drone(o, 72, 22, 28, { gain: 0.045, attack: 1.5, release: 6, cut: 150 });
      horns(o, 74, [[40, 9]], 1, { oct: -12, gain: 0.06, low: true, open: 520, shut: 160 });
      strings(o, 75, 18, [40, 47], { gain: 0.02, attack: 3, release: 6, cut: 700, dark: true });
    },
  },
  // Имя: ночь, окна в звёздах. Рояль — Надежда медленно, струнные растут; эфир (marks.name) — «Надежда»:
  // фортепиано, струнные и валторны берут тему целиком, впервые как тему героя, но без барабанов титра.
  // Шпиль (marks.spire), к концу (marks.end) — тема уходит вместе с кадром
  'c2-name': {
    sec: 96, peak: 0.66, marks: { name: 50, spire: 54, end: 88 },
    build(o) {
      drone(o, 0, 94, 40, { gain: 0.022, attack: 5, release: 6, cut: 300, wet: 0.7 });
      for (let r = 0; r < 2; r++) HOPE4.forEach((m, i) => piano(o, 3 + r * 10 + i * 2.0, m + 12 * r, 0.045, { len: 7, wet: 0.8, pan: 0.12 }));
      strings(o, 6, 26, [52, 56, 59], { gain: 0.018, attack: 5, release: 4, cut: 1700, n: 4 });
      steel(o, 22, 20, [64, 71, 76], { gain: 0.025, attack: 4, release: 5, glide: 2 });
      strings(o, 30, 22, [49, 52, 56, 61], { gain: 0.024, attack: 4, release: 3, cut: 2200, n: 5 });
      riser(o, 46, 4, 0.1, { drums: false, choirUp: true });
      // «…Надежда»
      sub(o, 50, 0.25, { from: 40, to: 28, decay: 5 });
      HOPE4.forEach((m, i) => piano(o, 50 + i * 1.25, m + 12, 0.07, { len: 7, wet: 0.75 }));
      strings(o, 50, 40, [52, 56, 59, 64], { gain: 0.045, attack: 2.5, release: 7, cut: 3400, n: 5 });
      section(o, 54, HOPE, 1.25, { gain: 0.06, cut: 3600, n: 6 });
      horns(o, 54.2, HOPE, 1.25, { oct: -12, gain: 0.075, open: 1500, shut: 320 });
      section(o, 54 + 12 * 1.25, HOPE_B, 1.25, { gain: 0.05, cut: 3600, n: 6 });
      horns(o, 54.2 + 12 * 1.25, HOPE_B, 1.25, { oct: -12, gain: 0.06, open: 1500, shut: 320 });
      choir(o, 56, 30, [52, 56, 59, 64], { gain: 0.03, attack: 3, release: 7, vowel: 'ah', n: 3 });
      steel(o, 58, 30, [64, 71, 76], { gain: 0.03, attack: 3, release: 7, glide: 2 });
    },
  },
  // ---------------------------------------------------------------- глава 3 «Выше неба»
  // Вышка, полдень: светлая педаль, рояль; рация «удар по корпусу» (marks.hit) — тикающий метроном (часы
  // в рации, свой ход, не мелодия), низ темнеет. «Я не скажу „иди“» — одна нота струн. Барьер (marks.go) — вдох и удар
  'c3-tower': {
    sec: 62, peak: 0.5, marks: { hit: 17, go: 47 },
    build(o) {
      drone(o, 0, 18, 40, { gain: 0.016, attack: 4, release: 3, cut: 280, wet: 0.7 });
      steel(o, 1, 16, [64, 71, 76], { gain: 0.022, attack: 4, release: 4, glide: 2 });
      [[E, 0], [Amaj, 6], [E, 12]].forEach(([ch, d]) => { piano(o, 2 + d, ch[2] + 12, 0.026, { len: 6, wet: 0.75, pan: 0.2 }); piano(o, 4.5 + d, ch[3] + 12, 0.02, { len: 6, wet: 0.75, pan: -0.2 }); });
      // Удар: тик то слева, то справа, всё чаще; низ — ми и фа рядом
      for (let i = 0, t = 17; t < 46; i++) { tick(o, t, 0.045 + i * 0.0012, i % 2 ? 0.35 : -0.35); t += Math.max(0.36, 1.0 - i * 0.012); }
      drone(o, 17, 30, 40, { gain: 0.03, attack: 3, release: 2, cut: 200, wet: 0.6 });
      strings(o, 18, 28, [40, 41], { gain: 0.022, attack: 6, release: 2, cut: 900, dark: true, n: 5 });
      strings(o, 30, 16, [76], { gain: 0.012, attack: 4, release: 2, cut: 4000, trem: 0.25, n: 4 });
      riser(o, 44, 3, 0.16, { drums: false, choirUp: false });
      // Барьер: всё срывается в один удар и широкий аккорд струн
      boom(o, 47, 0.7);
      sub(o, 47, 0.4, { from: 50, to: 28, decay: 3.5 });
      strings(o, 47.1, 13, [52, 59, 64, 68], { gain: 0.04, attack: 0.4, release: 4, cut: 3400, n: 5 });
      section(o, 48, [[64, 2], [71, 6]], 0.9, { gain: 0.05, cut: 3400, n: 6 });
    },
  },
  // Подъём — у игрока: остинато 120 в минуту, которое всё время «поднимается» (струнные ступенями вверх,
  // как бесконечная лестница), тик-метроном, сердце. Без темы — только давление. Играет, пока он летит
  'c3-climb': {
    sec: 110, peak: 0.48, marks: { bpm: 120 },
    build(o) {
      const beat = 0.5, bars = Math.floor(108 / (beat * 4));
      drone(o, 0, 110, 40, { gain: 0.022, attack: 4, release: 4, cut: 240, wet: 0.6 });
      for (let bar = 0; bar < bars; bar++) {
        const t0 = bar * beat * 4, k = Math.min(1, 0.45 + bar * 0.012);
        for (let i = 0; i < 4; i++) tick(o, t0 + i * beat, 0.03 * k, i % 2 ? 0.3 : -0.3);
        // Восьмые струнных: ми — си, каждые 4 такта на полтона выше, потом снова снизу (не упирается в потолок)
        const up = (bar >> 2) % 6;
        for (let i = 0; i < 8; i++) stab(o, t0 + i * beat / 2, (i % 2 ? 59 : 52) + up, beat * 0.4, { gain: 0.02 * k, cut: 1800, pan: i % 2 ? 0.2 : -0.2, wet: 0.45 });
        if (bar % 2 === 0) heart(o, t0, 0.2 * k);
        if (bar % 4 === 0) strings(o, t0, beat * 17, [40 + up, 47 + up], { gain: 0.018 * k, attack: 3, release: 2, cut: 900, dark: true, n: 4 });
        if (bar % 8 === 6) riser(o, t0, beat * 8, 0.06 * k, { drums: false, choirUp: false });
      }
      steel(o, 30, 30, [64, 71], { gain: 0.018, attack: 6, release: 6, glide: 2 });
      steel(o, 70, 30, [66, 73], { gain: 0.02, attack: 6, release: 6, glide: 2 });
    },
  },
  // Предел: иней и сердце, вспышки памяти — колокольчик и обрыв (marks.flash); тишина, только сердце
  // (marks.silence); звезда теплеет — орган тихо берёт Надежду (marks.warm); космос — Надежда на органе
  // и струнах во всю ширину (marks.space), без барабанов
  'c3-limit': {
    sec: 40, peak: 0.6, marks: { flash: 5, silence: 8, warm: 11, space: 18 },
    build(o) {
      strings(o, 0, 8, [76, 77], { gain: 0.012, attack: 2, release: 0.5, cut: 5000, trem: 0.5, n: 4 });
      drone(o, 0, 8, 40, { gain: 0.025, attack: 1, release: 0.6, cut: 200 });
      for (let i = 0; i < 6; i++) heart(o, 0.3 + i * 0.95, 0.3 + i * 0.05);
      shimmer(o, 4.6, 0.6, 0.08, { freq: 6000 });
      bell(o, 5, 76, 0.08, { wet: 0.95 });
      // Тишина — сердце сбивается и редеет
      heart(o, 8.4, 0.4); heart(o, 10.0, 0.3);
      // Тепло: орган из ниоткуда — ми мажор, потом Надежда четырьмя нотами в верхнем регистре
      organ(o, 11, 10, [40, 52, 59, 64], { gain: 0.05, attack: 3.5, release: 3, cut: 1800, breath: 0.8 });
      HOPE4.forEach((m, i) => organ(o, 12.5 + i * 1.3, 1.8, [m + 12], { gain: 0.02, attack: 0.4, release: 1.6, cut: 4000, breath: 0.3, ranks: 0.5 }));
      // Космос: Надежда — орган и струны, широко
      sub(o, 18, 0.25, { from: 40, to: 28, decay: 6 });
      organ(o, 18, 20, [28, 40, 52, 56, 59, 64], { gain: 0.08, attack: 2, release: 6, cut: 2600, breath: 1 });
      section(o, 18.5, HOPE, 1.4, { gain: 0.055, cut: 3600, n: 6 });
      organ(o, 18.5, 20, [76, 83], { gain: 0.015, attack: 5, release: 6, cut: 5000, breath: 0.2 });
      strings(o, 19, 20, [52, 56, 59, 64, 68], { gain: 0.04, attack: 3, release: 7, cut: 3200, n: 5 });
      steel(o, 22, 16, [64, 71, 76], { gain: 0.03, attack: 3, release: 6, glide: 2 });
      choir(o, 24, 14, [52, 59, 64], { gain: 0.02, attack: 4, release: 6, vowel: 'oo', n: 3 });
    },
  },
  // Щит: капсула входит в атмосферу. Ансамбль барабанов 3+3+2, низкая медь, хор; бесконечный подъём
  // струн; на пике (marks.peak) — две ноты Надежды у меди сквозь шум
  'c3-orbit': {
    sec: 26, peak: 0.85, marks: { peak: 12 },
    build(o) {
      const beat = 0.42;
      for (let b = 0; b < 56; b++) {
        const t = 0.5 + b * beat / 2, k = Math.min(1, 0.4 + b * 0.012);
        if (PAT[b % 8]) taiko(o, t, 0.28 * k, { size: 0.9, players: 3, decay: 1.3, wet: 0.6 });
      }
      roll(o, 9, 3, 0.1, 0.4, { rate0: 8, rate1: 24, size: 1.2, players: 2, snares: false });
      drone(o, 0, 26, 28, { gain: 0.05, attack: 1.5, release: 4, cut: 180 });
      horns(o, 1, [[40, 4], [41, 4], [40, 4]], 1, { oct: -12, gain: 0.07, low: true, open: 700, shut: 220 });
      for (let i = 0; i < 4; i++) strings(o, 1 + i * 2.8, 3.4, [52 + i * 2, 59 + i * 2], { gain: 0.028 + i * 0.006, attack: 1.2, release: 1, cut: 2400 + i * 400, trem: 0.4, n: 5 });
      choir(o, 4, 18, [40, 47, 52], { gain: 0.03, attack: 3, release: 5, vowel: 'oh', n: 3 });
      riser(o, 9, 3, 0.2, { drums: true, choirUp: true });
      boom(o, 12, 1);
      sub(o, 12, 0.6, { from: 48, to: 26, decay: 5 });
      horns(o, 12.2, [[64, 2], [71, 7]], 1, { oct: -12, gain: 0.11, open: 2200, shut: 400, cresc: 0.4 });
      strings(o, 12.1, 13, [52, 56, 59, 64], { gain: 0.05, attack: 0.5, release: 5, cut: 3600, n: 6 });
      organ(o, 12.2, 12, [28, 40, 52], { gain: 0.05, attack: 1, release: 5, cut: 1500, breath: 0.6 });
    },
  },
  // Парашюты и вода: напряжение отпускает. Купол (начало) — струны выдыхают, рояль; на воде Сэм (marks.sam)
  // — колыбельная у рояля, и тихая Надежда в конце (marks.talk)
  'c3-fire': {
    sec: 48, peak: 0.45, marks: { sam: 14, talk: 26 },
    build(o) {
      strings(o, 0, 14, [52, 56, 59, 64], { gain: 0.035, attack: 0.3, release: 5, cut: 3000, n: 5 });
      steel(o, 0.5, 16, [64, 71, 76], { gain: 0.03, attack: 2, release: 5, glide: 1.5 });
      sub(o, 0, 0.2, { from: 44, to: 30, decay: 4 });
      drone(o, 4, 44, 40, { gain: 0.018, attack: 5, release: 5, cut: 260, wet: 0.7 });
      LULLABY_A.reduce((b, [m, len]) => { if (m !== null) piano(o, 14 + b * 0.9, m + 12, 0.035, { len: 6, wet: 0.8, pan: -0.1 }); return b + len; }, 0);
      strings(o, 14, 14, [45, 52, 57, 61], { gain: 0.016, attack: 4, release: 4, cut: 1500, n: 4 });
      strings(o, 26, 20, [52, 56, 59], { gain: 0.018, attack: 4, release: 5, cut: 1700, n: 4 });
      HOPE4.forEach((m, i) => piano(o, 30 + i * 1.6, m + 12, 0.035, { len: 7, wet: 0.8, pan: 0.15 }));
      organ(o, 32, 14, [52, 59, 64], { gain: 0.02, attack: 4, release: 5, cut: 1600, breath: 0.4 });
    },
  },
  // Луна: почти тишина. Тихий орган и одно фортепиано, далеко. Земля в ладони (начало) — Надежда по нотам,
  // медленно; искра (marks.spark) — три удара высоких колокольчиков в такт пульсу
  'c3-moon': {
    sec: 64, peak: 0.36, marks: { spark: 22 },
    build(o) {
      organ(o, 0, 60, [40, 52, 59], { gain: 0.03, attack: 6, release: 6, cut: 1100, breath: 0.5 });
      HOPE4.forEach((m, i) => piano(o, 3 + i * 2.6, m + 12, 0.04, { len: 8, wet: 0.9 }));
      piano(o, 14, 64 + 24, 0.02, { len: 8, wet: 0.95, pan: 0.3 });
      for (let i = 0; i < 3; i++) bell(o, 22 + i * 1.3, 83, 0.05, { wet: 0.95, pan: 0.2 });
      steel(o, 26, 26, [64, 71, 76], { gain: 0.02, attack: 6, release: 6, glide: 2 });
      HOPE.reduce((b, [m, len]) => { organ(o, 34 + b * 1.5, len * 1.5, [m + 12], { gain: 0.014, attack: 0.8, release: 2, cut: 3800, breath: 0.2, ranks: 0.4 }); return b + len; }, 0);
    },
  },
  // Дно: глухой низ, хор «у»; обломки поют (marks.hum) — три ноты колыбельной стеклом и колоколом;
  // вспышка памяти (marks.palm) — голос Илиры одной нотой, обрывается
  'c3-deep': {
    sec: 34, peak: 0.45, marks: { hum: 12, palm: 23 },
    build(o) {
      drone(o, 0, 34, 28, { gain: 0.04, attack: 3, release: 4, cut: 160, wet: 0.8 });
      choir(o, 2, 30, [40, 47], { gain: 0.02, attack: 5, release: 5, vowel: 'oo', n: 3 });
      [[64, 0], [67, 1.4], [71, 2.4]].forEach(([m, d]) => { bell(o, 12 + d, m + 12, 0.06, { wet: 0.95 }); steel(o, 12 + d, 9 - d, [m], { gain: 0.02, attack: 0.6, release: 5, glide: 0.4 }); });
      organ(o, 15, 18, [40, 52, 55, 59], { gain: 0.03, attack: 3, release: 5, cut: 1200, breath: 0.6 });
      voice(o, 23, [[64, 1.4]], 1, { gain: 0.05, wet: 0.9 });
    },
  },
  // Гора: перекрёстный монтаж на остинато, которое сжимается (каждая склейка — удар), сердце; раскол
  // (marks.split) — обрыв: суб, хор вниз, тишина; он выныривает (marks.xarg) — тема Ксарга целиком,
  // два низких тона меди, как шаг, без разрешения
  'c3-rift': {
    sec: 30, peak: 0.9, marks: { split: 9.3, xarg: 15 },
    build(o) {
      const cuts = [0, 1.6, 3.0, 4.3, 5.3, 6.2, 7.4, 8.0, 8.55, 8.95];
      cuts.forEach((t, i) => { taiko(o, t, 0.16 + i * 0.03, { size: 0.8, players: 2, decay: 1, wet: 0.55 }); heart(o, t + 0.05, 0.15 + i * 0.02); });
      for (let t = 0, i = 0; t < 9.2; i++) { tick(o, t, 0.035 + i * 0.002, i % 2 ? 0.3 : -0.3); t += Math.max(0.12, 0.5 - i * 0.012); }
      strings(o, 0, 9.3, [40, 41, 46], { gain: 0.03, attack: 3, release: 0.15, cut: 1400, dark: true, trem: 0.5, n: 5 });
      riser(o, 6.3, 3, 0.22, { drums: true, choirUp: true });
      // Раскол
      boom(o, 9.3, 1);
      sub(o, 9.3, 0.8, { from: 40, to: 22, decay: 7 });
      choir(o, 9.4, 5, [40, 34], { gain: 0.04, attack: 0.2, release: 4, vowel: 'oh', n: 3 });
      drone(o, 10, 20, 28, { gain: 0.035, attack: 2, release: 5, cut: 140, wet: 0.8 });
      // Тема Ксарга — шагом
      horns(o, 15, XARG, 1.6, { oct: -12, gain: 0.12, low: true, open: 600, shut: 180, drive: 2 });
      strings(o, 15.2, 12, [28, 34], { gain: 0.025, attack: 1, release: 6, cut: 500, dark: true, n: 4 });
      taiko(o, 15, 0.3, { size: 1.4, players: 4, decay: 3, wet: 0.85 });
      taiko(o, 15 + 3.7 * 1.6, 0.3, { size: 1.4, players: 4, decay: 3, wet: 0.85 });
    },
  },
};

async function renderCue(def, rate) {
  const total = Math.ceil((def.sec + TAIL) * rate);
  const c = new OfflineAudioContext(2, total, rate);
  const o = orchestra(c, 7);
  const tb = performance.now();
  // Отрезки: всё, что начинается позже текущего, ждёт своей паузы рендера
  const buckets = new Map();
  o.horizon = SLICE;
  o.defer = (t, fn) => {
    if (!(t >= o.horizon)) return false;
    const k = Math.floor(t / SLICE);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(fn);
    return true;
  };
  def.build(o);
  await Promise.all(o.pending.splice(0));
  const slices = Math.ceil((def.sec + TAIL) / SLICE);
  for (let k = 1; k < slices; k++) {
    c.suspend(k * SLICE - 0.06).then(async () => {
      try {
        o.horizon = (k + 1) * SLICE;
        for (const fn of buckets.get(k) || []) fn();
        buckets.delete(k);
        await Promise.all(o.pending.splice(0));
      } catch (e) { console.warn('Музыка: отрезок не собрался', e); }
      c.resume();
    });
  }
  def.buildMs = Math.round(performance.now() - tb);
  const res = await c.startRendering();
  // Пик реплики — к заданному: динамика внутри остаётся как написана
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = res.getChannelData(ch);
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
  }
  const k = (def.peak ?? 0.9) / Math.max(peak, 1e-5);
  for (let ch = 0; ch < 2; ch++) { const d = res.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= k; }
  return res;
}

// ---------------------------------------------------------------- проигрыватель
export class StoryScore {
  constructor(audio) {
    this.audio = audio;
    this.buffers = new Map();
    this.jobs = new Map();
    this.cur = null;          // { name, src, gain, t0, offset }
    this.paused = false;
    this.muted = false;       // N в сюжете
    this.rate = 44100;
  }

  // Отрендерить реплики заранее (глава зовёт при старте); повторный вызов ничего не делает. Реплики собираются
  // по одной: так первая из списка готова через секунды, а не после всех
  prepare(names) {
    return Promise.all(names.map((n) => {
      if (this.buffers.has(n)) return this.buffers.get(n);
      if (!this.jobs.has(n)) {
        // По очереди, в порядке просьбы: первая реплика готова быстро, остальные дособираются, пока она звучит
        this.queue = (this.queue || Promise.resolve()).then(() => renderCue(CUES[n], this.rate))
          .then((b) => { this.buffers.set(n, b); return b; })
          .catch((e) => { console.warn('Музыка не собралась:', n, e); return null; });
        this.jobs.set(n, this.queue);
      }
      return this.jobs.get(n);
    }));
  }

  marks(name) { return CUES[name]?.marks || {}; }

  bus() {
    const A = this.audio;
    if (!A.ctx || !A.muffle) return null;
    if (!this.out) {
      this.out = A.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 0.8;
      // Мягкий «клей»: ловит только пики, динамику не давит
      const limit = A.ctx.createDynamicsCompressor();
      limit.threshold.value = -4; limit.knee.value = 8; limit.ratio.value = 5; limit.attack.value = 0.004; limit.release.value = 0.25;
      this.out.connect(limit).connect(A.musicOut);
    }
    return this.out;
  }

  // Играть реплику с начала (или с offset секунд). fade — кроссфейд с прошлой.
  // Если реплика ещё собирается, прошлая звучит до её готовности (а не обрывается в тишину);
  // catchUp — начать не с начала, а с того места, где реплика была бы, начнись она вовремя
  async play(name, { fade = 1.2, offset = 0, catchUp = false } = {}) {
    const token = (this.token = (this.token || 0) + 1);
    const asked = performance.now();
    const buf = this.buffers.get(name) || (await this.prepare([name]))[0];
    if (!buf || token !== this.token) return;
    if (catchUp) offset += (performance.now() - asked) / 1000;
    this.stop(fade);
    const out = this.bus();
    if (!out) { this.cur = { name, offset, t0: 0, src: null, gain: null, lost: true }; return; }
    this.audio.holdMusic(true);
    this.cur = { name, offset, t0: 0, src: null, gain: null };
    if (!this.paused) this.startSrc(this.cur);
  }

  // Где сейчас текущая реплика (секунды от её начала)
  get at() {
    const cur = this.cur;
    if (!cur) return 0;
    if (!cur.src || !this.audio.ctx) return cur.offset;
    return this.audio.ctx.currentTime - cur.t0;
  }

  startSrc(cur) {
    const A = this.audio, ctx = A.ctx, buf = this.buffers.get(cur.name);
    if (!buf || cur.offset >= buf.duration) return;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf;
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.08);
    s.connect(g).connect(this.out);
    s.start(ctx.currentTime, cur.offset);
    cur.src = s; cur.gain = g; cur.t0 = ctx.currentTime - cur.offset;
    s.onended = () => { if (this.cur === cur && cur.src === s) { this.cur = null; this.audio.holdMusic(false); } };
  }

  stopSrc(cur, fade) {
    if (!cur?.src) return;
    const ctx = this.audio.ctx, s = cur.src, g = cur.gain;
    cur.src = null;
    s.onended = null;
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0, ctx.currentTime + Math.max(0.02, fade));
    try { s.stop(ctx.currentTime + Math.max(0.03, fade) + 0.02); } catch { /* уже остановлен */ }
  }

  stop(fade = 1.2) {
    this.token = (this.token || 0) + 1;
    if (!this.cur) return;
    this.stopSrc(this.cur, fade);
    this.cur = null;
    this.audio.holdMusic(false);
  }

  // Приглушить на время (удар, переход): k 0…1 — доля громкости, t — за сколько вернуться
  duck(k = 0.4, t = 1.5) {
    if (!this.out) return;
    const now = this.audio.ctx.currentTime, full = this.muted ? 0 : 0.8;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(this.out.gain.value, now);
    this.out.gain.linearRampToValueAtTime(full * k, now + 0.06);
    this.out.gain.linearRampToValueAtTime(full, now + t);
  }

  // Пауза игры: музыка встаёт и потом идёт с того же места, чтобы не разойтись со сценой
  setPaused(p) {
    if (this.paused === p) return;
    this.paused = p;
    const cur = this.cur;
    if (!cur || !this.audio.ctx) return;
    if (p) {
      if (cur.src) { cur.offset = this.audio.ctx.currentTime - cur.t0; this.stopSrc(cur, 0.15); }
    } else if (this.bus()) this.startSrc(cur);
  }

  // N: музыка сюжета вкл/выкл
  toggle() { return this.setMuted(!this.muted); }

  // Один выключатель с фоновой музыкой игры (soundscape.scoreOn): main.js держит их в согласии
  setMuted(m) {
    this.muted = !!m;
    if (this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.audio.ctx.currentTime, 0.3);
    return !this.muted;
  }
}
