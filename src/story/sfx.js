import * as THREE from 'three';

// Звук сцен сюжета: всё, что не музыка. Двигатели, пронос, луч, огонь, врата, гром, прибой, всплеск, шаги,
// щелчок связи, стук в дверь, зажимы дока, сирены Тарвэна, хлопок воздуха, плач младенца, звон в ушах. Синтез на живом контексте движка (audio.js): одиночные звуки идут через его шины по дальности
// (audio.out(pos)), петли (двигатель, огонь, гул врат, ветер, прибой) сами считают громкость и доплер по
// расстоянию до слушателя — камера сцены движется вместе с кораблём, и слушатель тоже.

const SOUND = 340;
const _d = new THREE.Vector3();

export class StorySFX {
  constructor(audio) {
    this.A = audio;
    this.loops = new Set();
    this.listenerVel = new THREE.Vector3();
  }

  get ctx() { return this.A.ctx; }

  // Общий вход: мимо «тяжёлого» слоя ударов, но через насыщение и лимитер движка
  bus() {
    const A = this.A;
    if (!A.ctx || !A.master) return null;
    if (!this.out) {
      this.out = A.ctx.createGain();
      this.out.gain.value = 1;
      this.out.connect(A.master);
      this.send = A.ctx.createGain();
      this.send.gain.value = 0.35;
      this.out.connect(this.send).connect(A.reverb);
    }
    return this.out;
  }

  // Громкость и глухость по расстоянию от слушателя
  spatial(pos) {
    const L = this.A.listener;
    const d = L && pos ? pos.distanceTo(L) : 0;
    return { d, gain: 1 / (1 + d / 55), cut: Math.max(300, 16000 * Math.exp(-d / 520)) };
  }

  noise(brown = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = brown ? this.A.brown : this.A.noise;
    s.loop = true;
    return s;
  }

  filt(type, f, q = 1) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }

  // ---------------------------------------------------------------- петли
  // Петля: источники, общий гейн и фильтр; set(...) каждый кадр, stop() — убрать
  loop(build) {
    const ctx = this.ctx, out = this.bus();
    if (!ctx || !out) return { set() {}, stop() {}, place() {}, crackle() {}, dead: true };
    const g = ctx.createGain(), lp = this.filt('lowpass', 12000, 0.6), pan = ctx.createStereoPanner();
    g.gain.value = 0;
    g.connect(lp).connect(pan).connect(out);
    const L = { g, lp, pan, srcs: [], params: [], t: ctx.currentTime, k: 1 };
    build(L, g);
    for (const s of L.srcs) s.start();
    const self = this;
    L.stop = (fade = 0.4) => {
      if (L.stopped) return;
      L.stopped = true;
      const t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, fade * 0.3);
      setTimeout(() => { for (const s of L.srcs) { try { s.stop(); } catch { /* уже */ } } }, fade * 1000 + 200);
      self.loops.delete(L);
    };
    // Громкость k и положение pos (с доплером по скорости vel) — плавно
    L.place = (k, pos = null, vel = null) => {
      const t = ctx.currentTime, S = pos ? self.spatial(pos) : { gain: 1, cut: 12000 };
      g.gain.setTargetAtTime(Math.max(0, k * S.gain * L.k), t, 0.08);
      lp.frequency.setTargetAtTime(S.cut, t, 0.1);
      if (pos && self.A.listener && self.A.listenerRight) {
        _d.subVectors(pos, self.A.listener);
        const dist = _d.length() || 1;
        pan.pan.setTargetAtTime(dist < 3 ? 0 : (_d.dot(self.A.listenerRight) / dist) * 0.8, t, 0.1);
        if (vel) {
          // Доплер: сближение поднимает тон, удаление — опускает (не больше ±40 %)
          _d.divideScalar(dist);
          const closing = self.listenerVel.dot(_d) - vel.dot(_d);
          const f = Math.min(1.4, Math.max(0.6, SOUND / (SOUND - Math.max(-SOUND * 0.6, Math.min(SOUND * 0.4, closing)))));
          for (const p of L.params) p.node.setTargetAtTime(p.base * f, t, 0.12);
        }
      }
    };
    this.loops.add(L);
    return L;
  }

  // Двигатель корабля: низкий гул в две расстроенные пилы, турбина шумом, тонкий свист
  engine() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      for (const [f, type, a] of [[46, 'sawtooth', 0.22], [46.8, 'sawtooth', 0.22], [92, 'sine', 0.3], [1380, 'sine', 0.012]]) {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = type; o.frequency.value = f; og.gain.value = a;
        o.connect(og).connect(g);
        L.srcs.push(o); L.params.push({ node: o.frequency, base: f });
      }
      const n = this.noise(true), bp = this.filt('bandpass', 320, 0.9), ng = ctx.createGain();
      ng.gain.value = 0.5;
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n); L.params.push({ node: bp.frequency, base: 320 });
      // Свист чуть плавает
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 0.37; lg.gain.value = 40;
      lfo.connect(lg).connect(L.params[3].node);
      L.srcs.push(lfo);
    });
  }

  // Полёт Ксарга: рокот воздуха и низкий тон
  flyer() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(true), bp = this.filt('bandpass', 180, 0.7), ng = ctx.createGain();
      ng.gain.value = 0.9;
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n); L.params.push({ node: bp.frequency, base: 180 });
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 38; og.gain.value = 0.16;
      o.connect(this.filt('lowpass', 120)).connect(og).connect(g);
      L.srcs.push(o); L.params.push({ node: o.frequency, base: 38 });
    });
  }

  // Огонь на крыле: рёв низом и треск сверху
  fire() {
    const self = this;
    const L = this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(true), lp = this.filt('lowpass', 420, 0.8), ng = ctx.createGain();
      ng.gain.value = 1.1;
      n.connect(lp).connect(ng).connect(g);
      L.srcs.push(n);
      const n2 = this.noise(false), bp = this.filt('bandpass', 2400, 0.5), g2 = ctx.createGain();
      g2.gain.value = 0.06;
      n2.connect(bp).connect(g2).connect(g);
      L.srcs.push(n2);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 2.3; lg.gain.value = 180;
      lfo.connect(lg).connect(lp.frequency);
      L.srcs.push(lfo);
    });
    // Треск: случайные гранулы
    L.crackle = (k) => {
      if (!self.ctx || Math.random() > 0.35 * k) return;
      self.A.grain(L.g, Math.random() * 0.05, 1500 + Math.random() * 3000, 4, 0.01 + Math.random() * 0.02, 0.3);
    };
    return L;
  }

  // Гул врат: два низких тона и мерцающий верх, электрическая дрожь
  gate() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      for (const [f, type, a] of [[41.2, 'sine', 0.5], [82.4, 'sine', 0.3], [164.8, 'sawtooth', 0.08], [2093, 'sine', 0.01]]) {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = type; o.frequency.value = f; og.gain.value = a;
        o.connect(og).connect(g);
        L.srcs.push(o); L.params.push({ node: o.frequency, base: f });
      }
      const tr = ctx.createOscillator(), tg = ctx.createGain();
      tr.frequency.value = 7.3; tg.gain.value = 0.008;
      tr.connect(tg).connect(g.gain);
      L.srcs.push(tr);
      const n = this.noise(false), bp = this.filt('bandpass', 900, 3), ng = ctx.createGain();
      ng.gain.value = 0.05;
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 0.21; lg.gain.value = 500;
      lfo.connect(lg).connect(bp.frequency);
      L.srcs.push(lfo);
    });
  }

  // Ветер: шум с порывами
  wind() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(false), bp = this.filt('bandpass', 520, 0.5), ng = ctx.createGain();
      ng.gain.value = 0.7;
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n);
      const l1 = ctx.createOscillator(), g1 = ctx.createGain(), l2 = ctx.createOscillator(), g2 = ctx.createGain();
      l1.frequency.value = 0.13; g1.gain.value = 220; l1.connect(g1).connect(bp.frequency);
      l2.frequency.value = 0.071; g2.gain.value = 0.3; l2.connect(g2).connect(ng.gain);
      L.srcs.push(l1, l2);
    });
  }

  // Прибой: волны накатывают раз в несколько секунд
  surf() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(false), lp = this.filt('lowpass', 1100, 0.6), ng = ctx.createGain();
      ng.gain.value = 0.5;
      n.connect(lp).connect(ng).connect(g);
      L.srcs.push(n);
      const l1 = ctx.createOscillator(), g1 = ctx.createGain(), l2 = ctx.createOscillator(), g2 = ctx.createGain();
      l1.frequency.value = 0.12; g1.gain.value = 0.3; l1.connect(g1).connect(ng.gain);
      l2.frequency.value = 0.09; g2.gain.value = 500; l2.connect(g2).connect(lp.frequency);
      L.srcs.push(l1, l2);
      // Шипение пены
      const n2 = this.noise(false), hp = this.filt('highpass', 3500, 0.6), g3 = ctx.createGain();
      g3.gain.value = 0.08;
      n2.connect(hp).connect(g3).connect(g);
      L.srcs.push(n2);
      const l3 = ctx.createOscillator(), g4 = ctx.createGain();
      l3.frequency.value = 0.12; g4.gain.value = 0.06; l3.connect(g4).connect(g3.gain);
      L.srcs.push(l3);
    });
  }

  // Дождь по стеклу кабины и по корпусу: близкий, мелкий
  rainClose() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(false), hp = this.filt('highpass', 2600, 0.7), ng = ctx.createGain();
      ng.gain.value = 0.35;
      n.connect(hp).connect(ng).connect(g);
      L.srcs.push(n);
    });
  }

  stopAll(fade = 0.5) {
    for (const L of [...this.loops]) L.stop(fade);
    this.loops.clear();
  }

  // ---------------------------------------------------------------- одиночные
  dest(pos) { return pos ? this.A.out(pos) : this.bus(); }

  // Пронос корабля мимо камеры: шум поднимается и падает, тон проваливается (доплер), панорама слева направо
  flyby(k = 1, side = 1, dur = 1.6) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus(), t = ctx.currentTime;
    const n = this.noise(true), bp = this.filt('bandpass', 260, 0.8), g = ctx.createGain(), p = ctx.createStereoPanner();
    bp.frequency.setValueAtTime(260, t);
    bp.frequency.exponentialRampToValueAtTime(1600, t + dur * 0.45);
    bp.frequency.exponentialRampToValueAtTime(180, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * k, t + dur * 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.1);
    p.pan.setValueAtTime(-0.9 * side, t);
    p.pan.linearRampToValueAtTime(0.9 * side, t + dur * 0.8);
    n.connect(bp).connect(g).connect(p).connect(out);
    n.start(t); n.stop(t + dur * 1.2);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(52, t + dur * 0.7);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.25 * k, t + dur * 0.4);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(this.filt('lowpass', 500)).connect(og).connect(p);
    o.start(t); o.stop(t + dur + 0.05);
    A.noiseBurst({ dur: 0.5, freq: 120, gain: 0.5 * k, attack: 0.1, brown: true, delay: dur * 0.3, dest: out });
  }

  // Зарядка луча: тон поднимается, дрожит, сверху шипение
  charge(dur = 1.2, k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(), tr = ctx.createOscillator(), tg = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(1900, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28 * k, t + dur * 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
    tr.frequency.setValueAtTime(14, t); tr.frequency.linearRampToValueAtTime(60, t + dur);
    tg.gain.value = 0.1;
    tr.connect(tg).connect(g.gain);
    o.connect(this.filt('lowpass', 2600)).connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.2); tr.start(t); tr.stop(t + dur + 0.2);
    this.A.noiseBurst({ dur: dur * 1.05, freq: 1500, sweepTo: 6000, type: 'bandpass', q: 1.5, gain: 0.12 * k, attack: dur * 0.9, dest: out });
  }

  // Выстрел луча: треск, луч гудит, пока держится
  beam(dur = 0.9, k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    this.A.noiseBurst({ dur: 0.08, freq: 3000, type: 'highpass', gain: 0.8 * k, attack: 0.002, dest: out });
    this.A.noiseBurst({ dur: dur, freq: 700, type: 'bandpass', q: 2, gain: 0.3 * k, attack: 0.03, dest: out });
    for (const f of [96, 193, 1480]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = f > 1000 ? 'sine' : 'sawtooth';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime((f > 1000 ? 0.04 : 0.16) * k, t + 0.03);
      g.gain.setValueAtTime((f > 1000 ? 0.04 : 0.16) * k, t + dur - 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
      o.connect(this.filt('lowpass', 1800)).connect(g).connect(out);
      o.start(t); o.stop(t + dur + 0.15);
    }
  }

  // Попадание в крыло: взрыв, визг металла, искры
  hit(k = 1, pos = null) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    A.explosion(0.9 * k, pos);
    A.metal(1.1 * k, pos);
    // Визг: пила сквозь узкий фильтр вниз
    const o = ctx.createOscillator(), g = ctx.createGain(), bp = this.filt('bandpass', 2600, 7);
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(2600, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.9);
    bp.frequency.setValueAtTime(2600, t); bp.frequency.exponentialRampToValueAtTime(300, t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * k, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(bp).connect(g).connect(out);
    o.start(t); o.stop(t + 1.2);
    for (let i = 0; i < 40; i++) A.grain(out, Math.random() * 1.2, 2000 + Math.random() * 5000, 6, 0.01 + Math.random() * 0.03, 0.25 * k);
    A.noiseBurst({ dur: 1.6, freq: 500, sweepTo: 120, gain: 0.5 * k, attack: 0.01, brown: true, dest: out });
  }

  // Врата открываются: подъём снизу вверх с дрожью, потом звон
  gateOpen(k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    for (const [f0, f1, a, type] of [[30, 180, 0.4, 'sawtooth'], [60, 360, 0.2, 'sawtooth'], [400, 2400, 0.05, 'sine']]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 2.6);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * k, t + 1.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
      o.connect(this.filt('lowpass', 1400)).connect(g).connect(out);
      o.start(t); o.stop(t + 3.7);
    }
    this.A.noiseBurst({ dur: 3, freq: 200, sweepTo: 4000, type: 'bandpass', q: 1.2, gain: 0.2 * k, attack: 2.4, dest: out });
    for (let i = 0; i < 24; i++) this.A.grain(out, 1.2 + Math.random() * 2, 900 + Math.random() * 3000, 8, 0.03, 0.12 * k);
  }

  // Удар врат и переход: бум, суб, белый шум рвётся вверх
  gateHit(k = 1) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus();
    A.boom(1.4 * k, null);
    A.explosion(0.8 * k, null);
    A.noiseBurst({ dur: 2.6, freq: 300, sweepTo: 9000, type: 'highpass', gain: 0.55 * k, attack: 0.02, dest: out });
    A.noiseBurst({ dur: 4, freq: 90, gain: 0.6 * k, attack: 0.05, brown: true, dest: out });
    A.tone({ dur: 3.5, from: 70, to: 24, gain: 0.5 * k, dest: out });
  }

  // Выход из врат: обратный рывок — шум падает в тишину
  emerge(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    A.noiseBurst({ dur: 1.8, freq: 8000, sweepTo: 150, type: 'lowpass', gain: 0.6 * k, attack: 0.01, dest: out });
    A.tone({ dur: 1.4, from: 400, to: 40, gain: 0.3 * k, type: 'sawtooth', dest: out });
  }

  // Гром: близкий — сперва треск, потом раскат; далёкий — только раскат с задержкой по расстоянию
  thunder(dist = 800, k = 1) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const delay = dist / SOUND, out = this.bus();
    const near = Math.max(0, 1 - dist / 1500);
    if (near > 0.3) {
      A.noiseBurst({ dur: 0.09, freq: 2500, type: 'highpass', gain: 0.9 * k * near, attack: 0.002, delay, dest: out });
      A.noiseBurst({ dur: 0.35, freq: 900, type: 'bandpass', q: 0.8, gain: 0.6 * k * near, attack: 0.01, delay: delay + 0.03, dest: out });
    }
    A.noiseBurst({ dur: 4 + 3 * (1 - near), freq: 220 - 100 * (1 - near), sweepTo: 45, gain: 0.85 * k, attack: 0.05 + 0.4 * (1 - near), brown: true, delay: delay + 0.12, dest: out });
    for (let i = 0; i < 24; i++) A.grain(out, delay + 0.2 + Math.random() * 2.2, 70 + Math.random() * 260, 1.5, 0.15 + Math.random() * 0.35, 0.25 * k);
    A.tone({ dur: 3, from: 55, to: 28, gain: 0.35 * k * (0.4 + near), delay: delay + 0.1, dest: out });
  }

  // Всплеск: удар о воду, шипение, капли
  splash(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.noiseBurst({ dur: 0.7, freq: 1600, sweepTo: 350, gain: 0.7 * k, attack: 0.01, dest: out });
    A.noiseBurst({ dur: 1.6, freq: 3000, type: 'highpass', gain: 0.25 * k, attack: 0.15, dest: out });
    A.tone({ dur: 0.5, from: 90, to: 40, gain: 0.5 * k, dest: out });
    for (let i = 0; i < 30; i++) A.grain(out, 0.2 + Math.random() * 1.4, 2500 + Math.random() * 3500, 10, 0.015, 0.14 * k);
  }

  // Обрушение врат: стон металла, втягивание, удар и волна
  collapse(k = 1) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus(), t = ctx.currentTime;
    // Стон: две пилы падают через резонанс
    for (const [f0, f1] of [[210, 55], [330, 80]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), bp = this.filt('bandpass', 420, 5);
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 2.2);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3 * k, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      o.connect(bp).connect(g).connect(out);
      o.start(t); o.stop(t + 2.5);
    }
    // Втягивание: шум набухает к удару
    A.noiseBurst({ dur: 1.6, freq: 150, sweepTo: 3000, type: 'bandpass', q: 1.5, gain: 0.5 * k, attack: 1.5, dest: out });
    setTimeout(() => {
      A.boom(1.5 * k, null);
      A.explosion(1 * k, null);
      A.noiseBurst({ dur: 3, freq: 2000, sweepTo: 80, gain: 0.6 * k, attack: 0.01, brown: true, dest: out });
      A.tone({ dur: 4, from: 60, to: 22, gain: 0.6 * k, dest: out });
      for (let i = 0; i < 50; i++) A.grain(out, 0.3 + Math.random() * 2.5, 300 + Math.random() * 4000, 6, 0.02 + Math.random() * 0.05, 0.2 * k);
    }, 1600);
  }

  // Звуковой удар: Ксарг рвёт с места
  sonic(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    A.noiseBurst({ dur: 0.07, freq: 1800, type: 'highpass', gain: 0.7 * k, attack: 0.002, dest: out });
    A.noiseBurst({ dur: 0.9, freq: 140, gain: 0.9 * k, attack: 0.02, brown: true, dest: out });
    A.tone({ dur: 1.2, from: 80, to: 30, gain: 0.5 * k, dest: out });
  }

  // Шаг по мокрому песку
  step(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.noiseBurst({ dur: 0.09, freq: 700, sweepTo: 300, gain: 0.22 * k, attack: 0.004, dest: out });
    for (let i = 0; i < 5; i++) A.grain(out, Math.random() * 0.06, 1800 + Math.random() * 2500, 6, 0.012, 0.05 * k);
  }

  // Скрип фонаря
  creak(k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(), bp = this.filt('bandpass', 1100, 9);
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(410, t + 0.28);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * k, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(bp).connect(g).connect(out);
    o.start(t); o.stop(t + 0.35);
  }

  // Засов: железо скребёт по скобам и стукает в упор
  bolt(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.noiseBurst({ dur: 0.35, freq: 2600, sweepTo: 1700, type: 'bandpass', q: 4, gain: 0.12 * k, attack: 0.03, dest: out });
    A.metal(0.22 * k, pos);
  }

  // Связь: щелчок и шипение эфира перед фразой
  radio(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    A.noiseBurst({ dur: 0.025, freq: 2200, type: 'bandpass', q: 1, gain: 0.35 * k, attack: 0.001, dest: out });
    A.noiseBurst({ dur: 0.3, freq: 1800, type: 'bandpass', q: 0.7, gain: 0.07 * k, attack: 0.02, dest: out });
    A.tone({ dur: 0.05, from: 1200, to: 900, gain: 0.05 * k, type: 'square', dest: out });
  }

  // Пульс капсулы: мягкий низкий толчок
  pulse(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    A.tone({ dur: 0.35, from: 64, to: 44, gain: 0.25 * k, dest: this.dest(pos) });
  }

  // Люк капсулы: защёлка и шипение
  hatch(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.metal(0.35 * k, pos);
    A.noiseBurst({ dur: 0.9, freq: 3500, type: 'highpass', gain: 0.25 * k, attack: 0.05, dest: out });
    A.tone({ dur: 0.3, from: 180, to: 90, gain: 0.2 * k, type: 'triangle', dest: out });
  }

  // Удар корабля о воздух при выходе из врат: хлопок и свист
  burstOut(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    A.noiseBurst({ dur: 0.25, freq: 600, type: 'bandpass', q: 0.8, gain: 0.7 * k, attack: 0.005, dest: out });
    A.noiseBurst({ dur: 1.4, freq: 2400, sweepTo: 500, type: 'bandpass', q: 1.5, gain: 0.3 * k, attack: 0.02, dest: out });
  }

  // ---------------------------------------------------------------- Тарвэн
  // Стук в дверь: три удара костяшками по тяжёлому дереву, глухо
  knock(k = 1, n = 3) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    for (let i = 0; i < n; i++) {
      const d = i * 0.32 + (i === n - 1 ? 0.06 : 0);
      A.tone({ dur: 0.12, from: 150, to: 80, gain: 0.5 * k, delay: d, dest: out });
      A.noiseBurst({ dur: 0.05, freq: 900, sweepTo: 300, type: 'bandpass', q: 1.4, gain: 0.35 * k, attack: 0.002, delay: d, dest: out });
    }
  }

  // Рычаг и зажимы дока: лязг, тяжёлый удар отходящих замков, шипение гидравлики
  clamps(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.metal(0.6 * k, pos);
    for (const d of [0.35, 0.55, 0.7]) {
      A.tone({ dur: 0.4, from: 90, to: 40, gain: 0.45 * k, delay: d, dest: out });
      A.noiseBurst({ dur: 0.12, freq: 1200, sweepTo: 400, type: 'bandpass', q: 1, gain: 0.3 * k, delay: d, dest: out });
    }
    A.noiseBurst({ dur: 1.8, freq: 4200, type: 'highpass', gain: 0.18 * k, attack: 0.1, delay: 0.8, dest: out });
  }

  // Сирены над Тарвэном: два низких воющих тона, далеко над городом (на Ксарроне можно — это не Земля)
  siren() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      for (const [f, det] of [[220, 0], [277, 9]]) {
        const o = ctx.createOscillator(), og = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; og.gain.value = 0.06;
        lfo.frequency.value = 0.21 + det * 0.004; lg.gain.value = f * 0.28;
        lfo.connect(lg).connect(o.frequency);
        o.connect(this.filt('bandpass', 700, 0.8)).connect(og).connect(g);
        L.srcs.push(o, lfo);
      }
      // Эхо над городом: сирена звучит отовсюду
      const d = ctx.createDelay(1.5), fb = ctx.createGain();
      d.delayTime.value = 0.7; fb.gain.value = 0.35;
      g.connect(d).connect(fb).connect(d);
      fb.connect(this.filt('lowpass', 900)).connect(L.lp);
    });
  }

  // Хлопок воздуха: Ксарг уходит в окно — удар, свист и сразу тишина
  clap(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    A.noiseBurst({ dur: 0.18, freq: 500, type: 'bandpass', q: 0.7, gain: 0.9 * k, attack: 0.002, dest: out });
    A.tone({ dur: 0.35, from: 90, to: 32, gain: 0.6 * k, dest: out });
    A.noiseBurst({ dur: 0.9, freq: 3000, sweepTo: 600, type: 'bandpass', q: 1.2, gain: 0.18 * k, attack: 0.01, delay: 0.05, dest: out });
    for (let i = 0; i < 12; i++) A.grain(out, 0.05 + Math.random() * 0.4, 2500 + Math.random() * 3000, 7, 0.02, 0.1 * k);
  }

  // Плач младенца: тонкий голос с формантами «а-а», дрожит и срывается; n — сколько всхлипов
  cry(k = 1, n = 3) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus(), t0 = ctx.currentTime;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.95 + Math.random() * 0.15, dur = 0.55 + Math.random() * 0.25;
      const o = ctx.createOscillator(), g = ctx.createGain(), vib = ctx.createOscillator(), vg = ctx.createGain();
      o.type = 'sawtooth';
      const f = 430 + Math.random() * 60;
      o.frequency.setValueAtTime(f * 0.85, t);
      o.frequency.linearRampToValueAtTime(f * 1.12, t + dur * 0.3);
      o.frequency.linearRampToValueAtTime(f * 0.8, t + dur);
      vib.frequency.value = 7 + Math.random() * 3; vg.gain.value = f * 0.03;
      vib.connect(vg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11 * k, t + 0.06);
      g.gain.setValueAtTime(0.11 * k, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const mix = ctx.createGain();
      for (const [ff, a] of [[1000, 1], [1700, 0.6], [3100, 0.25]]) { const bp = this.filt('bandpass', ff, 5), bg = ctx.createGain(); bg.gain.value = a; o.connect(bp).connect(bg).connect(mix); }
      mix.connect(g).connect(out);
      o.start(t); o.stop(t + dur + 0.05); vib.start(t); vib.stop(t + dur + 0.05);
    }
  }

  // Звон в ушах после гибели Врат: высокий чистый тон, медленно гаснет; под ним — ничего
  ring(dur = 7, k = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus(), t = ctx.currentTime;
    for (const [f, a] of [[3520, 0.05], [3534, 0.035], [7040, 0.008]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(a * k, t + 0.05);
      g.gain.setTargetAtTime(0.0001, t + dur * 0.35, dur * 0.25);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + dur + 1);
    }
  }

  // Семя «ищейки» уходит к горам: свист падает вдаль; через delay — далёкий удар в склон
  seed(k = 1, delay = 3.4) {
    const A = this.A, ctx = this.ctx;
    if (!ctx) return;
    const out = this.bus(), t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(260, t + delay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 * k, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + delay);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + delay + 0.1);
    A.noiseBurst({ dur: delay, freq: 2000, sweepTo: 300, type: 'bandpass', q: 2, gain: 0.12 * k, attack: 0.05, dest: out });
    A.tone({ dur: 3, from: 50, to: 22, gain: 0.5 * k, delay, dest: out });
    A.noiseBurst({ dur: 3.5, freq: 160, sweepTo: 50, gain: 0.35 * k, attack: 0.08, brown: true, delay: delay + 0.1, dest: out });
  }

  // Ветер в комнате у раскрытого окна, плащ хлопает: петля
  draft() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(false), bp = this.filt('bandpass', 600, 0.5), ng = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      ng.gain.value = 0.25;
      lfo.frequency.value = 0.23; lg.gain.value = 260;
      lfo.connect(lg).connect(bp.frequency);
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n, lfo);
    });
  }

  // ---------------------------------------------------------------- глава 1
  // Кашель двигателя вдалеке: два-три глухих хлопка с провалом рёва между ними
  cough(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    for (const [d, a] of [[0, 1], [0.38, 0.7], [0.9, 0.5]]) {
      A.noiseBurst({ dur: 0.35, freq: 260, sweepTo: 90, gain: 0.45 * k * a, attack: 0.01, brown: true, delay: d, dest: out });
      A.tone({ dur: 0.3, from: 70, to: 38, gain: 0.3 * k * a, delay: d, dest: out });
    }
    A.noiseBurst({ dur: 1.8, freq: 900, sweepTo: 350, type: 'bandpass', q: 0.8, gain: 0.08 * k, attack: 0.4, delay: 0.2, dest: out });
  }

  // Лайнер на одном двигателе: рёв турбины, вой лопаток, сбивчивый «кашель» второго
  liner() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      const n = this.noise(true), bp = this.filt('bandpass', 420, 0.7), ng = ctx.createGain();
      ng.gain.value = 0.9;
      n.connect(bp).connect(ng).connect(g);
      L.srcs.push(n); L.params.push({ node: bp.frequency, base: 420 });
      for (const [f, a] of [[2650, 0.016], [3980, 0.008]]) {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.frequency.value = f; og.gain.value = a;
        o.connect(og).connect(g);
        L.srcs.push(o); L.params.push({ node: o.frequency, base: f });
      }
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = 58; og.gain.value = 0.12;
      o.connect(this.filt('lowpass', 220)).connect(og).connect(g);
      L.srcs.push(o); L.params.push({ node: o.frequency, base: 58 });
      // Сбой: рёв проседает толчками
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.type = 'square'; lfo.frequency.value = 0.31; lg.gain.value = 0.25;
      lfo.connect(this.filt('lowpass', 4)).connect(lg).connect(ng.gain);
      L.srcs.push(lfo);
    });
  }

  // Стон обшивки: низкий металлический вой, медленно ползущий вниз
  groan(k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    for (const [f0, f1, q] of [[140, 92, 7], [233, 170, 9], [610, 480, 12]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), bp = this.filt('bandpass', f0 * 2, q);
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 1.6);
      bp.frequency.setValueAtTime(f0 * 2, t); bp.frequency.exponentialRampToValueAtTime(f1 * 2, t + 1.6);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * k, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      o.connect(bp).connect(g).connect(out);
      o.start(t); o.stop(t + 2);
    }
    this.A.noiseBurst({ dur: 1.4, freq: 300, sweepTo: 120, gain: 0.2 * k, attack: 0.2, brown: true, dest: out });
  }

  // Рвётся металл: треск заклёпок, визг, хлопок
  tear(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.metal(0.9 * k, pos);
    for (let i = 0; i < 26; i++) A.grain(out, i * 0.018 + Math.random() * 0.01, 1400 + Math.random() * 3600, 5, 0.012, 0.3 * k);
    A.noiseBurst({ dur: 0.6, freq: 3200, sweepTo: 700, type: 'bandpass', q: 2.5, gain: 0.4 * k, attack: 0.005, dest: out });
    A.noiseBurst({ dur: 0.25, freq: 500, type: 'bandpass', q: 0.8, gain: 0.6 * k, attack: 0.003, delay: 0.45, dest: out });
  }

  // Брюхо лайнера о воду: долгий тяжёлый удар, шипение и плеск
  bigSplash(k = 1, pos = null) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.dest(pos);
    A.boom(0.9 * k, pos);
    A.noiseBurst({ dur: 3.2, freq: 1200, sweepTo: 200, gain: 0.8 * k, attack: 0.05, dest: out });
    A.noiseBurst({ dur: 4, freq: 3500, type: 'highpass', gain: 0.3 * k, attack: 0.4, dest: out });
    A.tone({ dur: 2.5, from: 60, to: 26, gain: 0.55 * k, dest: out });
    for (let i = 0; i < 60; i++) A.grain(out, 0.5 + Math.random() * 3.5, 1800 + Math.random() * 4000, 9, 0.02, 0.12 * k);
  }

  // Шипение остывающего металла в воде
  steam(k = 1, pos = null) {
    if (!this.ctx) return;
    const out = this.dest(pos);
    this.A.noiseBurst({ dur: 4.5, freq: 4200, type: 'highpass', gain: 0.22 * k, attack: 0.3, dest: out });
    this.A.noiseBurst({ dur: 3, freq: 1500, sweepTo: 900, type: 'bandpass', q: 0.6, gain: 0.08 * k, attack: 0.5, dest: out });
  }

  // Толпа на пирсе: гомон, без слов
  crowd() {
    return this.loop((L, g) => {
      const ctx = this.ctx;
      for (const [f, q, a] of [[520, 1.6, 0.35], [1150, 2, 0.2], [2400, 2.5, 0.06]]) {
        const n = this.noise(false), bp = this.filt('bandpass', f, q), ng = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        ng.gain.value = a;
        lfo.frequency.value = 0.4 + Math.random() * 0.6; lg.gain.value = a * 0.5;
        lfo.connect(lg).connect(ng.gain);
        n.connect(bp).connect(ng).connect(g);
        L.srcs.push(n, lfo);
      }
    });
  }

  // Гудок спасательного катера: короткий, хриплый
  horn(k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    for (const [f, a] of [[196, 0.2], [247, 0.14]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * k, t + 0.08);
      g.gain.setValueAtTime(a * k, t + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(this.filt('lowpass', 1400)).connect(g).connect(out);
      o.start(t); o.stop(t + 1.5);
    }
  }

  // Щелчки камер телефонов: россыпь коротких сухих «чк»
  clicks(k = 1) {
    const A = this.A;
    if (!this.ctx) return;
    const out = this.bus();
    for (let i = 0; i < 16 * k; i++) A.grain(out, Math.random() * 1.8, 3000 + Math.random() * 2500, 4, 0.008, 0.07);
  }

  // Гора отвечает: далёкий низкий тон, почти ниже слуха
  mtTone(k = 1) {
    if (!this.ctx) return;
    const out = this.bus();
    this.A.tone({ dur: 3.5, from: 44, to: 30, gain: 0.35 * k, dest: out });
    this.A.noiseBurst({ dur: 3, freq: 120, sweepTo: 50, gain: 0.25 * k, attack: 0.4, brown: true, dest: out });
  }

  // Звезда Вэйр теплеет: тонкий звон и вздох
  shimmer(k = 1, pos = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.dest(pos), t = ctx.currentTime;
    for (const [f, a] of [[1318.5, 0.04], [1975.5, 0.025], [2637, 0.012]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * k, t + 0.8); g.gain.setTargetAtTime(0.0001, t + 1.5, 1.2);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + 6);
    }
  }
}
