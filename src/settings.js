// Настройки игры: графика, качество, громкость, музыка, мышь. Экран открывается из главного меню и с паузы.
// Всё, кроме новой графики (у неё своя запись, см. src/gfx/index.js), хранится в браузере одной записью.
// Значения по умолчанию — игра ровно такая, какой была без настроек.
const KEY = 'tlsoh.settings';
const DEF = { quality: null, volume: 1, music: 1, mouse: 1 };   // quality null — по видеокарте
const LIMITS = { volume: [0, 1], music: [0, 1], mouse: [0.25, 2.5] };
const $ = (id) => document.getElementById(id);

function load() {
  const s = { ...DEF };
  try {
    const v = JSON.parse(localStorage.getItem(KEY)) || {};
    if ([0, 1, 2].includes(v.quality)) s.quality = v.quality;
    for (const k in LIMITS) if (Number.isFinite(v[k])) s[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v[k]));
  } catch { /* записи нет или она испорчена — по умолчанию */ }
  return s;
}

export class Settings {
  // autoQuality — качество по видеокарте; onQuality(i) — применить
  constructor({ audio, camRig, gfx, autoQuality, onQuality }) {
    Object.assign(this, { audio, camRig, gfx, autoQuality, onQuality });
    this.v = load();
    this.baseSens = camRig.sensitivity;
    this.applied = 0;   // игра стартует на высоком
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
    if (this.quality !== this.applied) { this.applied = this.quality; this.onQuality(this.quality); }
    this.audio.setVolumes(this.v.volume, this.v.music);
    this.camRig.sensitivity = this.baseSens * this.v.mouse;
  }
  reset() {
    this.gfx.setWant(true);
    this.v = { ...DEF };
    try { localStorage.removeItem(KEY); } catch { /* приватное окно */ }
    this.apply();
    this.fill();
  }

  bind() {
    for (const b of document.querySelectorAll('[data-gfx]')) b.addEventListener('click', () => { this.gfx.setWant(b.dataset.gfx === 'new'); this.fill(); });
    for (const b of document.querySelectorAll('[data-quality]')) b.addEventListener('click', () => this.set('quality', Number(b.dataset.quality)));
    for (const k in LIMITS) $('set-' + k).addEventListener('input', (e) => this.set(k, Number(e.target.value) / 100));
    // Отпустил ползунок громкости — короткий звук: слышно, что получилось
    $('set-volume').addEventListener('change', () => this.audio.tone({ dur: 0.25, from: 440, to: 330, gain: 0.35, type: 'triangle' }));
    $('settings-reset').addEventListener('click', () => this.reset());
  }

  // Показать на экране то, что действует сейчас
  fill() {
    if (!this.open) return;
    for (const b of document.querySelectorAll('[data-gfx]')) b.classList.toggle('on', (b.dataset.gfx === 'new') === this.gfx.want);
    for (const b of document.querySelectorAll('[data-quality]')) b.classList.toggle('on', Number(b.dataset.quality) === this.quality);
    for (const k in LIMITS) {
      const p = Math.round(this.v[k] * 100), el = $('set-' + k);
      if (Number(el.value) !== p) el.value = p;
      el.style.setProperty('--p', (p - el.min) / (el.max - el.min) * 100 + '%');
      $(`set-${k}-out`).textContent = p + '%';
    }
    $('settings-gfx-note').textContent = this.gfxNote();
  }
  gfxNote() {
    if (!this.gfx.want) return 'Прежняя картинка: чуть быстрее.';
    if (this.quality === 2) return 'На низком качестве новая графика не работает — выбери среднее или высокое.';
    if (!this.gfx.ready) return 'Готовится: горы и облака ещё считаются, это несколько секунд.';
    return 'Объёмные облака, отражения, дождь, комнаты за окнами, новые горы — во всех режимах.';
  }
}
