import * as THREE from 'three';
import { PLAYER } from './config.js';
import { ALL_BODIES, REGION } from './world/bodies.js';
import { BLACK_HOLE, WHITE_HOLE } from './world/blackhole.js';
import { XARRON_GATE, EARTH_GATE } from './world/portal.js';
import { GAL_MARKS } from './world/galaxy.js';

const _p = new THREE.Vector3(), _up = new THREE.Vector3();
// Скорость словами экрана: км/ч до 1000 м/с, дальше км/с, миллионы и миллиарды км/с; тысячи — через тонкий пробел
const group = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u2009');
const short = (x) => (x < 9.95 ? x.toFixed(1).replace('.', ',') : group(Math.round(x)));
const fmtSpeed = (v) => {
  if (v < 1000) { const k = v * 3.6; return [group(k < 1000 ? Math.round(k) : Math.round(k / 10) * 10), 'км/ч']; }
  if (v < 1e9) return [short(v / 1e3), 'км/с'];
  return v < 1e12 ? [short(v / 1e9), 'млн км/с'] : [short(v / 1e12), 'млрд км/с'];
};
const fmtKm = (m) => {
  const km = m / 1000;
  if (km >= 1e9) return `${(km / 1e9).toFixed(km < 1e10 ? 1 : 0).replace('.', ',')} млрд км`;
  if (km >= 1e7) return `${(km / 1e6).toFixed(km < 1e8 ? 1 : 0).replace('.', ',')} млн км`;
  return km < 10 ? `${km.toFixed(1).replace('.', ',')} км` : `${Math.round(km).toLocaleString('ru-RU')} км`;
};

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), heroUI: $('hero-ui'), speed: $('speed'), speedNum: $('speed-value'), speedUnit: $('speed-unit'), fps: $('fps-value'), toast: $('toast'),
      chargeWrap: $('charge-wrap'), chargeFill: $('charge-fill'), interact: $('interact'),
    };
    this.speedT = 0; this.still = 9;
    this.fpsAcc = 0; this.fpsFrames = 0;
    this.toastTimer = 0;
    // Метки Луны и планет в космосе: название и расстояние до поверхности
    this.bodyMarks = [...ALL_BODIES, BLACK_HOLE, WHITE_HOLE, XARRON_GATE, EARTH_GATE, ...GAL_MARKS].map((b) => {
      const el = document.createElement('div');
      el.className = 'body-marker hidden';
      el.innerHTML = `<span class="name">${b.name}</span><span class="dist"></span><div class="pin"></div>`;
      this.el.hud.appendChild(el);
      return { b, el, dist: el.querySelector('.dist'), last: '' };
    });
  }

  // Метки ставим над диском тела; рядом с телом и позади камеры — прячем
  markers(camera, player, show) {
    show = show && camera.position.y > 25000;
    camera.updateMatrixWorld();
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const w = window.innerWidth, h = window.innerHeight;
    for (const m of this.bodyMarks) {
      const b = m.b;
      // Метки — только тел системы, где сейчас герой
      let vis = show && b.sys === REGION && !b.hidden && player.nearBody?.id !== b.id;
      if (vis) {
        // «Перед камерой» — по знаку z в её системе (project() не годится: тела дальше far)
        vis = _p.copy(b.c).applyMatrix4(camera.matrixWorldInverse).z < 0;
        _p.applyMatrix4(camera.projectionMatrix);
        vis = vis && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1;
      }
      if (vis) {
        const x = Math.min(w - 50, Math.max(50, (_p.x * 0.5 + 0.5) * w)), y = (0.5 - _p.y * 0.5) * h;
        _p.copy(b.c).addScaledVector(_up, b.r * (b.rings ? 1.2 : 1)).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
        const top = Math.min(y, (0.5 - _p.y * 0.5) * h);
        vis = y - top < h * 0.35;   // тело уже во весь экран — метка не нужна
        m.el.style.transform = `translate(${x.toFixed(1)}px, ${(top - 6).toFixed(1)}px) translate(-50%, -100%)`;
        const txt = fmtKm(Math.max(0, player.pos.distanceTo(b.c) - b.r));
        if (txt !== m.last) { m.dist.textContent = txt; m.last = txt; }
      }
      m.el.classList.toggle('hidden', !vis);
    }
  }

  // До 1000 м/с на экране — сколько герой на самом деле пролетел за настоящее время, а не скорость в расчёте:
  // при низком FPS шаг обрезан до 0,05 с и герой летит медленнее, а у земли или стены скорость в цифрах есть, а движения нет.
  // Выше — по расчёту: там плавающее начало и «беговая дорожка» межгалактики, а перелёт глазом не измерить
  // Смещение делится на длину того же кадра (frameDt из main.js), а не на часы, замеренные в другой миг: иначе цифры дрожат
  trueSpeed(player, dt) {
    const v = player.vel.length();
    const fdt = this.frameDt ?? dt;   // шаги без кадра (проверка ботом) идут без frameDt
    this.frameDt = null;
    if (!this.lastPos) { this.lastPos = player.pos.clone(); this.shownV = v; return v; }
    const moved = this.lastPos.distanceTo(player.pos);
    this.lastPos.copy(player.pos);
    // Пауза, перенос (K, врата, смена региона) — не скорость
    if (!(dt > 1e-5) || !(fdt > 1e-5)) return v < 1000 ? this.shownV : v;
    const real = moved / fdt;
    if (v >= 1000 || fdt > 0.5 || real > v * 2 + 50) { this.shownV = v; return v; }
    // Сглаживание ~0,4 с: при неровном FPS каждый кадр даёт свою скорость, цифры не должны прыгать
    this.shownV += (real - this.shownV) * (1 - Math.exp(-fdt / 0.4));
    return this.shownV < 0.3 ? 0 : this.shownV;
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }

  toast(text, t = 1.6) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    this.toastTimer = t;
  }

  // Просто число: меняется 12 раз в секунду, чтобы цифры читались, а не мелькали; герой встал — скорость уходит с экрана
  speed(dt, v) {
    this.still = v < 1 ? this.still + dt : 0;
    this.el.speed.classList.toggle('off', this.still > 1);
    if ((this.speedT -= dt) > 0) return;
    this.speedT = 1 / 12;
    const [n, u] = fmtSpeed(v);
    if (n !== this.speedN) { this.el.speedNum.textContent = n; this.speedN = n; }
    if (u !== this.speedU) { this.el.speedUnit.textContent = u; this.speedU = u; }
  }

  update(dt, player) {
    this.speed(dt, this.trueSpeed(player, dt));
    // Прицел-звезда — в бою и когда есть чем целиться; в свободном полёте центр кадра чистый
    this.el.hud.classList.toggle('aim', !this.el.heroUI.classList.contains('hidden') || player.charge > 0 || player.lasering || player.breathing || !!player.held);
    const nb = player.nearBody;

    // Подсказка: можно погладить собаку или кошку
    const pet = player.petting || player.petTarget;
    const it = player.interactTarget;
    const act = it ? `<kbd>E</kbd> ${it.label ? it.label : it.type === 'help' ? 'помочь подняться' : it.type === 'ball' ? 'бросить мяч' : 'поприветствовать'}` : '';
    const petTxt = pet ? `<kbd>ПКМ</kbd> погладить ${pet.kind === 'dog' ? 'собаку' : 'кошку'}` : '';
    // Посадка: сверху — на сам шар, сбоку и снизу — перенос на отдельную карту. С карты — вверх, в космос
    const land = player.grounded ? ''
      : player.world.planetMap.active ? (player.bodyAlt > 200 ? `выше ${Math.ceil(player.world.planetMap.exitAlt / 1000)} км — выход в космос` : '')
      : nb && player.belowCap ? 'сверху — посадка на шар, сбоку — перенос на карту планеты' : '';
    const txt = player.petting ? '♥' : [petTxt, act, land].filter(Boolean).join(' &nbsp;·&nbsp; ');
    if (txt && txt !== this.lastInteract) { this.el.interact.innerHTML = txt; this.lastInteract = txt; }   // пустую не пишем: гаснет вместе с текстом
    this.el.interact.classList.toggle('show', !!txt);

    const c = player.charge / PLAYER.heavyMaxCharge;
    this.el.chargeWrap.classList.toggle('active', c > 0);
    this.el.chargeFill.style.strokeDasharray = `${Math.round(c * 100)} 100`;

    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      // Если включилось адаптивное качество — показываем ступень рядом с FPS
      const ql = this.qualityLevel || 0;
      this.el.fps.textContent = Math.round(this.fpsFrames / this.fpsAcc) + (ql > 0 ? ` · эконом ${ql}` : '');
      this.fpsAcc = 0; this.fpsFrames = 0;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }
  }
}
