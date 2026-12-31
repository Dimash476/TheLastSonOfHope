// Настройки игры: картинка, мир, звук, управление. Экран открывается из главного меню и с паузы, разметка — в index.html.
// Здесь же всё, что раньше висело на клавишах: время суток, погода, вид, жесты, радио, музыка боя, качество.
// Хранится в браузере одной записью (у новой графики своя, см. src/gfx/index.js); время, погода, вид и жесты — только на эту игру.
// Значения по умолчанию — игра ровно такая, какой была без настроек.
const KEY = 'tlsoh.settings';
const DEF = { quality: null, volume: 1, music: 1, mouse: 1, counters: 0, radio: -1, battle: 'own', story: 1, flight: 'old' };   // quality null — по видеокарте
const LIMITS = { volume: [0, 1], music: [0, 1], mouse: [0.25, 2.5] };
const ALLOWED = { quality: [0, 1, 2], counters: [0, 1], radio: [-1, 0, 1, 2], battle: ['own', 'theme', 'off'], story: [0, 1], flight: ['old', 'new'] };
const $ = (id) => document.getElementById(id);

function load() {
  const s = { ...DEF };
  try {
    const v = JSON.parse(localStorage.getItem(KEY)) || {};
    for (const k in ALLOWED) if (ALLOWED[k].includes(v[k])) s[k] = v[k];
    for (const k in LIMITS) if (Number.isFinite(v[k])) s[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v[k]));
  } catch { /* записи нет или она испорчена — по умолчанию */ }
  return s;
}

export class Settings {
  // autoQuality — качество по видеокарте; onQuality(i), onBattleMusic(kind), onStoryMusic(on) — применить;
  // flight — { now, set(kind) }: прежний или новый полёт (player/flight.js); hands — { on, set(on) }: жесты с камеры; can() — что сейчас можно в разделе «Мир»: { reset, photo }
  constructor({ audio, camRig, gfx, env, radio, flight, hands, autoQuality, onQuality, onBattleMusic, onStoryMusic, can }) {
    Object.assign(this, { audio, camRig, gfx, env, radio, flight, hands, autoQuality, onQuality, onBattleMusic, onStoryMusic, can });
    this.v = load();
    this.baseSens = camRig.sensitivity;
    this.applied = 0;   // игра стартует на высоком
    // Строки выбора: что действует сейчас и как сменить. Ключ — data-set строки, значение — data-v кнопки
    const saved = (k) => ({ get: () => this.v[k], set: (x) => this.set(k, x) });
    this.choice = {
      gfx: { get: () => (gfx.want ? 'new' : 'old'), set: (x) => gfx.setWant(x === 'new') },
      quality: { get: () => this.quality, set: (x) => this.set('quality', x) },
      counters: saved('counters'), radio: saved('radio'), battle: saved('battle'), story: saved('story'),
      time: { get: () => env.T.name, set: (x) => env.setTime(x) },
      weather: { get: () => env.weatherIndex, set: (x) => env.setWeather(x) },
      flight: { get: () => flight.now, set: (x) => this.set('flight', x) },
      view: { get: () => (camRig.first ? 1 : 0), set: (x) => { camRig.first = !!x; } },
      control: { get: () => (hands.on ? 1 : 0), set: (x) => hands.set(!!x) },
    };
    this.apply();
    this.bind();
    gfx.onChange = () => this.fill();
  }
  get quality() { return this.v.quality ?? this.autoQuality; }
  get open() { return !$('settings').classList.contains('hidden'); }

  set(k, x) {
    this.v[k] = x;
    try { localStorage.setItem(KEY, JSON.stringify(this.v)); } catch { /* только на эту игру */ }
    this.apply();
    this.fill();
  }
  apply() {
    const v = this.v;
    if (this.quality !== this.applied) { this.applied = this.quality; this.onQuality(this.quality); }
    this.audio.setVolumes(v.volume, v.music);
    this.camRig.sensitivity = this.baseSens * v.mouse;
    $('hud').classList.toggle('counters', !!v.counters);
    this.radio.tune(v.radio);
    this.onBattleMusic(v.battle);
    this.onStoryMusic(!!v.story);
    this.flight.set(v.flight);
  }
  reset() {
    this.gfx.setWant(true);
    this.v = { ...DEF };
    try { localStorage.removeItem(KEY); } catch { /* приватное окно */ }
    this.apply();
    this.fill();
  }

  bind() {
    for (const row of document.querySelectorAll('[data-set]')) {
      row.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        const x = b.dataset.v;
        this.choice[row.dataset.set].set(/^-?\d+$/.test(x) ? Number(x) : x);
        this.fill();
      });
    }
    for (const k in LIMITS) $('set-' + k).addEventListener('input', (e) => this.set(k, Number(e.target.value) / 100));
    // Отпустил ползунок громкости — короткий звук: слышно, что получилось
    $('set-volume').addEventListener('change', () => this.audio.tone({ dur: 0.25, from: 440, to: 330, gain: 0.35, type: 'triangle' }));
    $('settings-reset').addEventListener('click', () => this.reset());
  }

  // Показать на экране то, что действует сейчас
  fill() {
    if (!this.open) return;
    for (const row of document.querySelectorAll('[data-set]')) {
      const now = String(this.choice[row.dataset.set].get());
      for (const b of row.children) b.classList.toggle('on', b.dataset.v === now);
    }
    for (const k in LIMITS) {
      const p = Math.round(this.v[k] * 100), el = $('set-' + k);
      if (Number(el.value) !== p) el.value = p;
      el.style.setProperty('--p', (p - el.min) / (el.max - el.min) * 100 + '%');
      $(`set-${k}-out`).textContent = p + '%';
    }
    $('settings-gfx-note').textContent = this.gfxNote();
    const can = this.can();
    $('act-reset').disabled = !can.reset;
    $('act-photo').disabled = !can.photo;
    $('settings-world-note').textContent = !can.photo ? 'Починить город и снимать можно, когда игра начата.'
      : can.reset ? 'Починить — город снова цел, герой стоит на Земле, откуда бы ни улетел.' : 'Город чинится только в свободной игре: в бою и посреди главы — нет.';
  }
  gfxNote() {
    if (!this.gfx.want) return 'Прежняя картинка: чуть быстрее.';
    if (this.quality === 2) return 'На низком качестве новая графика не работает — выбери среднее или высокое.';
    if (!this.gfx.ready) return 'Готовится: горы и облака ещё считаются, это несколько секунд.';
    return 'Объёмные облака, отражения, дождь, комнаты за окнами, новые горы — во всех режимах.';
  }
}
