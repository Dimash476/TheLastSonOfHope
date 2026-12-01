import * as THREE from 'three';
import { clamp, smoothstep } from '../utils.js';

// Режиссёр сцен режима «Сюжет». Сцена — обычная async-функция: она ставит кадры, говорит реплики
// и ждёт (await S.wait / S.say / S.move), а время ей отсчитывает update из общего цикла.
// Пока сцена идёт: кинорамка, приборы спрятаны, герой стоит (или им ведёт сама сцена через P.driven),
// камера снимает кадр camRig.shot. ЛКМ пропускает сцену: все ожидания сразу выполняются,
// сцена доходит до конца без пауз и оставляет мир в том виде, в каком он был бы после неё.
//
// Кино: кадр (shot) — то, что поставил режиссёр; поверх него «ручная камера» (hand) — дрейф и микродрожь
// оператора с плеча, итог уходит в camRig (out). rate — темп мира (замедление в ударах), grade — цвет кадра
// (тени, света, насыщенность, зерно), fade — затемнение в чёрное или в белое, rain — дождь на объективе.
// Рамка кадра — 2,39:1; на самых больших кадрах она раскрывается почти на весь экран (S.frame(0)), как переход
// на IMAX. focus — глубина резкости в крупных планах (её рисует campaign через BokehPass), snap — резкий наезд.

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const ease = (k) => smoothstep(0, 1, k);
// Шум из несоизмеримых синусов: похож на дыхание руки, не повторяется заметно
const wobble = (t, s) => Math.sin(t * 0.9 + s) * 0.5 + Math.sin(t * 2.3 + s * 1.7) * 0.3 + Math.sin(t * 5.1 + s * 0.4) * 0.14 + Math.sin(t * 11.7 + s * 2.9) * 0.06;

// Цвет кадра по умолчанию (как у игры) и заготовки сцен
export const GRADES = {
  none: { shadow: [0, 0, 0], high: [0, 0, 0], sat: 0, contrast: 0, grain: 0.02, vig: 0.16, bloom: 0 },
  // Ксаррон: холодная сталь в тенях, тёплый свет корабля в светах
  xarron: { shadow: [-0.03, 0.0, 0.07], high: [0.06, 0.03, -0.04], sat: -0.1, contrast: 0.08, grain: 0.035, vig: 0.3, bloom: 0.12 },
  // Тарвэн ночью: сталь и голубой Вэлкар в тенях, янтарь дома Вэйр в светах
  tarven: { shadow: [-0.035, 0.0, 0.08], high: [0.07, 0.035, -0.05], sat: -0.14, contrast: 0.1, grain: 0.04, vig: 0.38, bloom: 0.16 },
  // Комната Илиры: тёплая лампа против холодного окна, мягче контраст
  veir: { shadow: [-0.02, 0.0, 0.06], high: [0.08, 0.045, -0.03], sat: -0.08, contrast: 0.06, grain: 0.04, vig: 0.42, bloom: 0.14 },
  // Гроза: обесцвеченная серо-синяя, контрастная
  storm: { shadow: [0.0, 0.02, 0.07], high: [-0.02, 0.0, 0.03], sat: -0.3, contrast: 0.12, grain: 0.045, vig: 0.34, bloom: 0.1 },
  // Берег: янтарь фонаря против холодного моря
  shore: { shadow: [-0.03, -0.01, 0.06], high: [0.08, 0.04, -0.03], sat: -0.12, contrast: 0.06, grain: 0.04, vig: 0.36, bloom: 0.08 },
  // Рассвет: золото солнца над холодной водой
  dawn: { shadow: [-0.02, 0.0, 0.05], high: [0.09, 0.05, -0.04], sat: -0.04, contrast: 0.06, grain: 0.035, vig: 0.32, bloom: 0.12 },
  // Титры: золото
  title: { shadow: [0, 0, 0.02], high: [0.06, 0.04, -0.02], sat: 0, contrast: 0.04, grain: 0.03, vig: 0.3, bloom: 0.1 },
};

export class Scene {
  constructor({ player, camRig }) {
    this.player = player;
    this.camRig = camRig;
    this.on = false;
    this.skipping = false;
    this.skippable = true;
    this.t = 0;                 // реальное время с начала сцены
    this.waits = [];            // [момент, resolve]
    this.tween = null;          // { from, to, t0, dur, curve }
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0 };
    this.out = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0 };
    this.hand = 0.6;            // ручная камера: 0 — штатив, 1 — заметно с плеча
    this.handK = 0.6;
    this.handSeed = Math.random() * 100;
    this.rate = 1;              // темп мира: 1 — обычный, 0.25 — замедление
    this.rateK = 1;
    this.rateLag = 6;
    this.rain = 0;              // дождь на объективе 0..1
    this.grade = { ...GRADES.none };
    this.gradeTo = null;
    this.still = () => { this.player.vel.set(0, 0, 0); };
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), bars: $('cine-bars'), fade: $('story-fade'),
      sub: $('story-sub'), who: $('story-sub-who'), text: $('story-sub-text'),
      radio: $('story-radio'), card: $('story-card'), kicker: $('story-card-kicker'), title: $('story-card-title'),
    };
    this.gen = 0;               // номер запуска: старая сцена после новой ничего не трогает
    this.subT = 0;
    this.radioT = 0;
    this.radioQ = [];
    this.drops = null;
    this.frameK = 1;            // рамка: 1 — 2,39:1, 0 — «IMAX» (почти весь экран)
    this.fovAdd = 0;            // снап-зум: добавка к углу кадра
    this.fovAddTo = 0;
    this.fovRate = 8;
    // Глубина резкости: on — включена, dist — до чего фокус (м), aperture — сила размытия
    this.focus = { on: false, dist: 5, aperture: 0.0025, maxblur: 0.009 };
  }

  // Запустить сцену. fn(S) — async-функция; промис выполнится, когда сцена кончится (или её пропустят)
  async play(fn, { skippable = true, camera = true, hold = true } = {}) {
    if (this.on) this.end();
    const gen = ++this.gen;
    this.on = true;
    this.skipping = false;
    this.skippable = skippable;
    this.t = 0;
    this.rate = this.rateK = 1;
    this.hand = this.handK = 0.6;
    this.rain = 0;
    this.fovAdd = this.fovAddTo = 0;
    this.focus.on = false;
    const P = this.player;
    if (hold) P.driven = this.still;
    // Кадр по умолчанию — за спиной героя, пока сцена не поставит свой
    if (camera) {
      this.cut(_a.copy(P.pos).add(_b.set(0, 3, 9)), _b.copy(P.pos).setY(P.pos.y + 1.4), 45);
      this.camRig.shot = this.out;
    }
    this.setCine(true);
    // Сцена получает не сам режиссёр, а его «пульт»: если сцену сменила другая (или её остановили),
    // любой вызов старой больше не возвращается — старый сценарий замирает и не тронет ни кадр, ни новую сцену
    const S = new Proxy(this, {
      get: (t, k) => {
        const v = t[k];
        if (typeof v !== 'function') return v;
        return gen === t.gen ? v.bind(t) : () => new Promise(() => {});
      },
      set: (t, k, v) => { if (gen === t.gen) t[k] = v; return true; },
    });
    try { await fn(S); } catch (e) { console.error('Сцена упала:', e); }
    const mine = gen === this.gen;
    if (mine) this.end();
    return mine;
  }

  end() {
    if (!this.on) return;
    this.on = false;
    this.gen++;
    this.skipping = false;
    this.tween = null;
    for (const [, r] of this.waits) r();
    this.waits.length = 0;
    if (this.player.driven === this.still) this.player.driven = null;
    if (this.camRig.shot === this.out) this.camRig.shot = null;
    this.setCine(false);
    this.hideSub();
    this.el.card.classList.remove('on');
    this.el.fade.classList.remove('white');
    this.rate = this.rateK = 1;
    this.rain = 0;
    this.focus.on = false;
    this.fovAdd = this.fovAddTo = 0;
    this.frame(1, 0);
    this.setGrade('none', 0);
    this.drawRain(0);
  }

  skip() {
    if (!this.on || !this.skippable || this.skipping) return;
    this.skipping = true;
    this.hideSub();
    this.el.card.classList.remove('on');
    if (this.tween) { this.applyTween(1); this.tween = null; }
    for (const [, r] of this.waits) r();
    this.waits.length = 0;
  }

  setCine(on) {
    this.el.hud.classList.toggle('cine', on);
    this.el.hud.classList.toggle('story-cine', on);
    this.el.bars.classList.toggle('on', on);
    if (on) this.frame(this.frameK, 0);
    else for (const b of this.el.bars.children) { b.style.transition = ''; b.style.height = ''; }
  }

  // Рамка кадра: k = 1 — кино 2,39:1, k = 0 — «IMAX» 1,9:1 (почти весь экран); t — за сколько раскрыть
  frame(k, t = 1.6) {
    this.frameK = k;
    if (!this.on) return;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const ratio = 2.39 + (1.9 - 2.39) * (1 - k);
    const h = Math.max(0, (1 - aspect / ratio) / 2) * 100;
    for (const b of this.el.bars.children) {
      b.style.transition = this.skipping || t <= 0 ? 'none' : `height ${t}s cubic-bezier(0.45, 0, 0.25, 1)`;
      b.style.height = `${h.toFixed(2)}vh`;
    }
  }

  // Замедление-«рамп» (Снайдер): темп падает до rate, держится hold секунд и плавно возвращается
  ramp(rate = 0.25, hold = 1.6, lagIn = 5, lagOut = 1.6) {
    this.slow(rate, lagIn);
    const gen = this.gen;
    this.wait(hold).then(() => { if (gen === this.gen) this.slow(1, lagOut); });
  }

  // Резкий наезд: угол кадра уже на d градусов за доли секунды (d < 0 — наезд), держится, пока не сбросят snap(0)
  snap(d, rate = 9) { this.fovAddTo = d; this.fovRate = rate; if (this.skipping) this.fovAdd = d; }

  // ---------------------------------------------------------------- время
  wait(t) {
    if (this.skipping || !this.on || !(t > 0)) return Promise.resolve();
    return new Promise((r) => this.waits.push([this.t + t, r]));
  }

  // Темп мира: slow(0.25) — всё, что движется в сцене, в четыре раза медленнее (реплики и музыка — нет);
  // lag — за сколько темп доходит (6 — быстро, 1.5 — плавно)
  slow(rate, lag = 6) { this.rate = rate; this.rateLag = lag; }

  // ---------------------------------------------------------------- камера
  cut(pos, look, fov = this.shot.fov, roll = 0) {
    this.tween = null;
    this.shot.pos.copy(pos);
    this.shot.look.copy(look);
    this.shot.fov = fov;
    this.shot.roll = roll;
    this.camRig.shot = this.out;
    // После склейки оператор «ловит» кадр: короткий рывок дрожи
    this.catchT = 0.5;
  }

  // Плавный проезд камеры от нынешнего кадра (или from) к to за t секунд; ждёт конца проезда
  move(to, t, from = null) {
    const f = from || this.shot;
    this.tween = {
      p0: f.pos.clone(), l0: f.look.clone(), f0: f.fov ?? this.shot.fov, r0: f.roll ?? 0,
      p1: to.pos.clone(), l1: to.look.clone(), f1: to.fov ?? this.shot.fov, r1: to.roll ?? 0,
      t0: this.t, dur: Math.max(0.01, t), curve: to.curve || ease,
    };
    this.camRig.shot = this.out;
    if (this.skipping) { this.applyTween(1); this.tween = null; }
    return this.wait(t);
  }

  applyTween(k) {
    const T = this.tween, c = T.curve(clamp(k, 0, 1));
    this.shot.pos.lerpVectors(T.p0, T.p1, c);
    this.shot.look.lerpVectors(T.l0, T.l1, c);
    this.shot.fov = T.f0 + (T.f1 - T.f0) * c;
    this.shot.roll = T.r0 + (T.r1 - T.r0) * c;
  }

  // Ручная камера поверх кадра: дрейф взгляда и лёгкий крен, сильнее при длинном фокусе и после склейки
  finish(dt) {
    if (!this.on) return;
    this.handK += (this.hand - this.handK) * Math.min(1, dt * 3);
    this.fovAdd += (this.fovAddTo - this.fovAdd) * Math.min(1, dt * this.fovRate);
    this.rateK += (this.rate - this.rateK) * Math.min(1, dt * this.rateLag);
    this.catchT = Math.max(0, (this.catchT || 0) - dt);
    const S = this.shot, O = this.out, t = this.t, s = this.handSeed;
    O.pos.copy(S.pos);
    O.fov = Math.max(4, S.fov + this.fovAdd);
    O.eyes = S.eyes;
    _f.subVectors(S.look, S.pos);
    const d = _f.length() || 1;
    _f.divideScalar(d);
    _r.crossVectors(_f, _u.set(0, 1, 0));
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, _f);
    // Угловая дрожь (радианы): основа 0,35°, после склейки больше, в длинном фокусе кадр дрожит сильнее
    const tele = 45 / Math.max(14, S.fov);
    const amp = (0.0045 + this.catchT * 0.012) * this.handK * tele;
    const ax = wobble(t, s) * amp, ay = wobble(t * 1.13, s + 31) * amp * 0.8;
    O.look.copy(S.pos).addScaledVector(_f, d).addScaledVector(_r, Math.tan(ax) * d).addScaledVector(_u, Math.tan(ay) * d);
    O.roll = S.roll + wobble(t * 0.7, s + 77) * 0.004 * this.handK;
    // Положение чуть плавает: сантиметры
    O.pos.addScaledVector(_r, wobble(t * 0.8, s + 9) * 0.03 * this.handK).addScaledVector(_u, wobble(t * 0.9, s + 51) * 0.02 * this.handK);
    this.drawRain(dt);
  }

  // ---------------------------------------------------------------- цвет кадра
  // Перейти к заготовке (имя из GRADES или свой объект) за t секунд
  setGrade(g, t = 2) {
    const to = typeof g === 'string' ? GRADES[g] || GRADES.none : g;
    if (t <= 0 || this.skipping) { Object.assign(this.grade, GRADES.none, to); this.gradeTo = null; return; }
    this.gradeTo = { from: { ...this.grade }, to: { ...GRADES.none, ...to }, t0: this.t, dur: t };
  }

  // Наложить цвет сцены на проход цветокоррекции (зовёт main после своей коррекции)
  applyGrade(grade, bloom) {
    const G = this.grade;
    if (this.gradeTo) {
      const T = this.gradeTo, k = ease(clamp((this.t - T.t0) / T.dur, 0, 1));
      for (const key of ['sat', 'contrast', 'grain', 'vig', 'bloom']) G[key] = T.from[key] + (T.to[key] - T.from[key]) * k;
      for (const key of ['shadow', 'high']) G[key] = T.from[key].map((v, i) => v + (T.to[key][i] - v) * k);
      if (k >= 1) this.gradeTo = null;
    }
    const u = grade.uniforms;
    u.uShadow.value.x += G.shadow[0]; u.uShadow.value.y += G.shadow[1]; u.uShadow.value.z += G.shadow[2];
    u.uHigh.value.x += G.high[0]; u.uHigh.value.y += G.high[1]; u.uHigh.value.z += G.high[2];
    u.uSat.value += G.sat;
    u.uContrast.value += G.contrast;
    u.uGrain.value = G.grain;
    u.uVig.value = Math.max(u.uVig.value, G.vig);
    if (bloom) bloom.strength += G.bloom;
  }

  // ---------------------------------------------------------------- дождь на объективе
  // Полоски капель по экрану: холст поверх кадра, рисуется каждый кадр, пока rain > 0
  drawRain(dt) {
    let cv = this.rainCv;
    if (!cv) {
      if (this.rain <= 0) return;
      cv = this.rainCv = document.createElement('canvas');
      cv.id = 'story-rain';
      document.getElementById('hud').appendChild(cv);
      this.drops = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), l: 0.02 + Math.random() * 0.06, v: 0.5 + Math.random() * 0.9, a: 0.3 + Math.random() * 0.7 }));
    }
    const k = this.on ? this.rain : 0;
    this.rainK = (this.rainK || 0) + (k - (this.rainK || 0)) * Math.min(1, dt * 2);
    if (this.rainK < 0.01) { if (cv.style.display !== 'none') { cv.style.display = 'none'; } return; }
    cv.style.display = '';
    const w = window.innerWidth, h = Math.round(window.innerHeight * 0.75);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d');
    g.clearRect(0, 0, w, h);
    g.lineCap = 'round';
    for (const d of this.drops) {
      d.y += d.v * dt * 0.6;
      if (d.y > 1.1) { d.y = -0.1; d.x = Math.random(); d.v = 0.5 + Math.random() * 0.9; }
      const x = d.x * w + Math.sin(d.y * 9) * 2, y = d.y * h;
      g.strokeStyle = `rgba(200,215,235,${0.15 * d.a * this.rainK})`;
      g.lineWidth = 1 + d.a;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 3 * d.v, y + d.l * h); g.stroke();
      g.strokeStyle = `rgba(255,255,255,${0.06 * d.a * this.rainK})`;
      g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x + 1, y); g.lineTo(x + 1 - 3 * d.v, y + d.l * h * 0.9); g.stroke();
    }
  }

  // ---------------------------------------------------------------- слова
  // Реплика с именем говорящего; ждёт, пока её дочитают
  say(who, text, t = 0) {
    if (this.skipping) return Promise.resolve();
    const dur = Math.max(t, 1.8 + text.length * 0.06);
    this.line(who, text, dur);
    return this.wait(dur);
  }

  // То же без ожидания (реплика поверх действия)
  line(who, text, t = 0) {
    if (this.skipping) return;
    this.el.who.textContent = who || '';
    this.el.who.classList.toggle('hidden', !who);
    this.el.text.textContent = text;
    this.el.sub.classList.remove('hidden');
    this.el.sub.classList.add('on');
    this.subT = Math.max(t, 1.8 + text.length * 0.06);
  }

  hideSub() {
    this.subT = 0;
    this.el.sub.classList.remove('on');
  }

  // Радио — строка сбоку, живёт и вне сцен (зов к следующей главе, диспетчер)
  radio(text, t = 5.5) {
    if (this.radioT > 0) { this.radioQ.push([text, t]); return; }
    this.el.radio.textContent = text;
    this.el.radio.classList.remove('hidden');
    this.radioT = t;
  }

  clearRadio() {
    this.radioQ.length = 0;
    this.radioT = 0;
    this.el.radio.classList.add('hidden');
  }

  // Затемнение: on — в чёрное (или белое: white), off — обратно, за t секунд
  fade(on, t = 1.2, white = false) {
    const el = this.el.fade;
    el.style.transition = this.skipping ? 'none' : `opacity ${t}s ${on ? 'ease-in' : 'ease-out'}`;
    el.classList.toggle('white', white);
    el.classList.toggle('on', on);
    return this.wait(t);
  }

  // Вспышка: мгновенно белое и медленный уход за t секунд
  flash(t = 1.6) {
    const el = this.el.fade;
    el.classList.add('white');
    el.style.transition = 'none';
    el.classList.add('on');
    // Следующий кадр — плавный уход
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transition = `opacity ${t}s cubic-bezier(0.2, 0.6, 0.3, 1)`;
      el.classList.remove('on');
    }));
  }

  // Титр главы: маленькая строка сверху и большое название
  async card(kicker, title, t = 4.2) {
    if (this.skipping) return;
    this.el.kicker.textContent = kicker;
    this.el.title.textContent = title;
    this.el.card.classList.remove('big');
    this.el.card.classList.add('on');
    await this.wait(t);
    this.el.card.classList.remove('on');
    await this.wait(1.2);
  }

  // Название игры: крупно, буквы медленно разъезжаются
  async titleCard(title, t = 8) {
    if (this.skipping) return;
    this.el.kicker.textContent = '';
    this.el.title.textContent = title;
    this.el.card.classList.add('big');
    this.el.card.classList.add('on');
    await this.wait(t);
    this.el.card.classList.remove('on');
    await this.wait(1.6);
    this.el.card.classList.remove('big');
  }

  // ---------------------------------------------------------------- кадр
  update(dt) {
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) this.hideSub(); }
    if (this.radioT > 0) {
      this.radioT -= dt;
      if (this.radioT <= 0) {
        this.el.radio.classList.add('hidden');
        const next = this.radioQ.shift();
        if (next) this.radio(next[0], next[1]);
      }
    }
    if (!this.on) return;
    this.t += dt;
    if (this.tween) {
      const k = (this.t - this.tween.t0) / this.tween.dur;
      this.applyTween(k);
      if (k >= 1) this.tween = null;
    }
    if (this.waits.length) {
      const due = this.waits.filter((w) => w[0] <= this.t);
      if (due.length) {
        this.waits = this.waits.filter((w) => w[0] > this.t);
        for (const [, r] of due) r();
      }
    }
  }
}
