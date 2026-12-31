// Меню на орбите: главное, сюжет, пауза, итог, настройки, приёмы. Здесь — только показ и выбор пункта,
// что делает каждая кнопка, решает main.js. Экран — в data-screen у #overlay (фон, тень и место орбиты — в style.css)
import { MOVES } from './moves.js';

const $ = (id) => document.getElementById(id);
const SCREENS = {
  main: ['modes'], story: ['story-chapters', 'story-menu'], pause: ['pause-btns', 'wardrobe'],
  end: ['battle-end'], settings: ['settings'], moves: ['moves'],
};
// Шаг между пунктами, градусы; мелкие пункты стоят теснее
const STEP = { modes: 8.3, 'pause-btns': 7, 'story-chapters': 2.25, tabs: 5.6 }, MINOR = 5.4;
const MODE_MOVES = { sim: 'hit', debug: 'hit', boss: 'boss', invasion: 'invasion', gronn: 'gronn', story: 'story' };

const shownOrbs = (nav) => [...nav.children].filter((o) => !o.classList.contains('hidden'));

// Расставить видимые пункты по дуге, середина — напротив центра
function layout(nav) {
  const step = STEP[nav.id] ?? STEP.tabs, orbs = shownOrbs(nav);
  let a = 0;
  const at = orbs.map((o, i) => (i ? (a += o.classList.contains('minor') ? MINOR : step) : 0));
  orbs.forEach((o, i) => o.style.setProperty('--a', `${(at[i] - a / 2).toFixed(2)}deg`));
}

export class Menu {
  constructor() {
    this.overlay = $('overlay');
    this.which = 'main';
    this.buildMoves();
    // Навёл, перешёл стрелкой или Tab — пункт выбран
    for (const type of ['pointerover', 'focusin']) {
      this.overlay.addEventListener(type, (e) => {
        const orb = e.target.closest?.('.orb');
        if (orb && !orb.closest('.tabs') && !orb.querySelector('button')?.disabled) this.activate(orb);
      });
    }
    for (const nav of document.querySelectorAll('.tabs')) {
      nav.addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) this.page(nav, b.dataset.page); });
    }
    this.page(document.querySelector('[data-tabs="settings"]'), 'picture');
    window.addEventListener('keydown', (e) => this.arrows(e));
    this.activate($('mode-invasion').parentElement);
  }

  show(which, mode) {
    this.which = which;
    this.overlay.dataset.screen = which;
    for (const s in SCREENS) for (const id of SCREENS[s]) $(id).classList.toggle('hidden', s !== which);
    if (which === 'pause') this.activate($('play-btn').parentElement);
    if (which === 'main' && mode) this.activate($('mode-' + mode).parentElement);
    if (which === 'moves') this.page(document.querySelector('[data-tabs="moves"]'), MODE_MOVES[mode] || 'fly');
    this.layout();
  }
  layout() { for (const nav of document.querySelectorAll('.orbit-nav')) layout(nav); }

  activate(orb) {
    if (orb.classList.contains('on')) return;
    for (const o of orb.parentElement.children) o.classList.toggle('on', o === orb);
  }

  // Раздел настроек или приёмов
  page(nav, id) {
    for (const o of nav.children) o.classList.toggle('on', o.querySelector('button').dataset.page === id);
    const pages = nav.parentElement.querySelector('.pages');
    for (const s of pages.children) s.classList.toggle('hidden', s.dataset.page !== id);
    pages.scrollTop = 0;
  }

  // Стрелки вверх и вниз — по орбите (ползунок в фокусе забирает их себе)
  arrows(e) {
    const d = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    if (!d || this.overlay.classList.contains('hidden') || e.target.tagName === 'INPUT') return;
    const nav = SCREENS[this.which].map($).find((n) => n.classList.contains('orbit-nav')) || $(this.which).querySelector?.('.tabs');
    if (!nav) return;
    e.preventDefault();
    const btns = shownOrbs(nav).map((o) => o.querySelector('button')).filter((b) => b && !b.disabled);
    const i = btns.findIndex((b) => b.parentElement.classList.contains('on'));
    const b = btns[(i + d + btns.length) % btns.length];
    b.focus();
    if (nav.classList.contains('tabs')) b.click();
  }

  buildMoves() {
    const keys = (s) => s.replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
    const nav = document.querySelector('[data-tabs="moves"]'), pages = $('moves').querySelector('.pages');
    nav.innerHTML = MOVES.map((m) => `<div class="orb"><button data-page="${m.id}"><span class="dot"></span><span class="txt"><b>${m.name}</b></span></button></div>`).join('');
    pages.innerHTML = MOVES.map((m) => `<section data-page="${m.id}">${m.groups.map((g) => `<div class="group"><h3>${g.name}</h3>${
      g.rows.map(([k, name, text]) => `<div class="move"><span class="keys">${keys(k)}</span><span><b>${name}</b>${text ? `<small>${keys(text)}</small>` : ''}</span></div>`).join('')}</div>`).join('')}</section>`).join('');
  }
}
