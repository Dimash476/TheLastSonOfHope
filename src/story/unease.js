import * as THREE from 'three';
import { clamp, damp, smoothstep } from '../utils.js';
import { REGION } from '../world/bodies.js';

// «Неуют» в космосе до главы 3 (docs/story.md, раздел 6). Долететь можно, ничего не запрещено, но выше ~12 км
// тело говорит, что он здесь чужой: мир глохнет, остаются сердце и дыхание, всё громче; по краям кадра ползёт
// иней, кадр темнеет в такт сердцу; рука прижата к груди, плечи сжаты. Камера не трясётся, урона нет,
// при спуске всё проходит. В главе 3 «Выше неба» он переступит этот страх.
// Выше 20–30 км (порог свой на каждый подъём) он теряет сознание: падает обмякшим, кадр почти чёрный,
// сердце редкое — и приходит в себя около 5 км над землёй (над горами — в 1,5 км над склоном).
// Сам обморок — короткая сцена (~7 с, ЛКМ пропускает): крупно в профиль — рука к груди, дыхание срывается, иней;
// тело обмякает; общим планом сверху он уходит вниз, к Земле, — и темнота. Дальше падение идёт как прежде.

const FROM = 9000, FULL = 17000;   // м: где неуют начинается и где он в полную силу
const FAINT = [20000, 30000];      // м: где теряет сознание (случайно в этих пределах)
const WAKE = 5000, WAKE_GAP = 1500;
const FALL_V = 1400, LOW_V = 120;  // м/с: скорость падения в вышине и у пробуждения
const CINE = { sick: 2.8, wide: 3.4, dark: 5.0, end: 6.8 };   // с: плохо — обмяк — общий план — темнеет — конец
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _f = new THREE.Vector3(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Unease {
  constructor(audio, player, camRig = null) {
    this.A = audio;
    this.player = player;
    this.camRig = camRig;
    this.cine = null;        // сцена обморока: { t, shot, ... }
    this.k = 0;
    this.beatT = 0;
    this.breathT = 1.5;
    this.pulse = 0;          // 0..1 — удар сердца (тёмный кадр), гаснет между ударами
    this.muffled = false;
    this.el = null;
    this.hand = 0;           // вес позы «рука к груди»
    this.out = false;        // без сознания: телом ведёт падение (P.driven)
    this.black = 0;          // 0..1 — темнота обморока (this.dark — элемент виньетки)
    this.limp = 0;           // вес обмякшей позы
    this.faintAt = this.pickFaint();
  }

  pickFaint() { return FAINT[0] + Math.random() * (FAINT[1] - FAINT[0]); }

  // on — неуют разрешён (сюжет до главы 3 и герой не в сцене)
  update(dt, on, input = null) {
    const P = this.player, W = P.world;
    // Обморок только над Землёй: на картах планет и в других системах высота не та
    const earth = !W.planetMap?.active && REGION === 'sol';
    if (this.out && P.driven !== this.drive) { this.out = false; this.endCine(); }   // телом завладела сцена — обморок кончился
    if (this.cine) this.cineTick(dt, input);
    const c = this.cine, sick = !!c && c.t < CINE.sick;
    if (!this.out && on && earth && P.pos.y > this.faintAt && !P.driven) this.faint();
    if (!this.out && P.pos.y < FROM) this.faintAt = this.pickFaint();
    // hold — сцена держит неуют сама (глава 3, «Предел»): иней и сердце в её руках; noHand — руки заняты сценой
    const target = this.hold != null ? this.hold : on || this.out ? smoothstep(FROM, FULL, P.pos.y) : 0;
    this.k = damp(this.k, target, target > this.k ? 0.8 : 1.6, dt);
    // В сцене: сперва плохо (рука к груди, темнеет только в такт сердцу), потом обмяк, темнота — в конце
    this.black = damp(this.black, this.out && (!c || c.t > CINE.dark) ? 1 : 0, this.out ? 1.6 : 0.9, dt);
    this.limp = damp(this.limp, this.out && !sick ? 1 : 0, this.out ? 2.5 : 1.5, dt);
    const k = Math.max(this.k < 0.002 ? 0 : this.k, this.black < 0.002 ? 0 : this.black);
    this.hand = damp(this.hand, sick ? 1 : !this.out && !this.noHand && this.k > 0.15 ? Math.min(1, this.k * 1.4) : 0, sick ? 5 : 3, dt);
    // Затухшее — в ноль: главы ставят свои позы, только когда руки героя свободны (hand == 0)
    if (this.hand < 1e-3) this.hand = 0;
    if (this.limp < 1e-3) this.limp = 0;
    this.sound(dt, k);
    this.draw(dt, k);
    // Поза поверх рига героя: ставим, пока есть что ставить, и снимаем, когда прошло
    const m = P.model;
    if (this.hand > 0.01 || this.limp > 0.01) m.overlay = this.overlay ||= (j) => this.pose(j);
    else if (m.overlay === this.overlay) m.overlay = null;
  }

  // Потерял сознание: подъём обрывается, тело падает само, медленно переворачиваясь
  faint() {
    const P = this.player;
    this.out = true;
    this.t = 0;
    this.yaw = Math.atan2(P.vel.x, P.vel.z) || Math.random() * 6.28;
    P.vel.set(P.vel.x * 0.3, Math.min(0, P.vel.y), P.vel.z * 0.3);
    P.boosting = false;
    this.drive ||= (dt) => this.fall(dt);
    P.driven = this.drive;
    this.beatT = 0.9;
    this.startCine();
  }

  // ---------------------------------------------------------------- сцена обморока
  startCine() {
    const P = this.player;
    if (!this.camRig) return;
    // Лицо — по корпусу героя; камера сбоку, на уровне глаз
    _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.cine = { t: 0, f: _f.clone(), s: _s.crossVectors(UP, _f).normalize().clone(), shot: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 30 }, wide: null, gasp: false, thud: false };
    this.camRig.shot = this.cine.shot;
    this.hudCine(true);
    this.placeClose(0);
    const A = this.A;
    // Вдох срывается: короткий судорожный вдох
    if (A.ctx) A.noiseBurst({ dur: 0.5, freq: 1100, sweepTo: 1900, type: 'bandpass', q: 1.2, gain: 0.14, attack: 0.04, dest: A.master });
  }

  placeClose(t) {
    const P = this.player, c = this.cine, sh = c.shot;
    const head = P.model.skinned?.bone('Head')?.getWorldPosition(_v) || _v.copy(P.pos).addScaledVector(UP, 1.7);
    head.addScaledVector(UP, 0.06);
    // Медленный наезд в профиль: 1,1 → 0,75 м
    const d = 1.1 - 0.35 * Math.min(1, t / CINE.sick);
    sh.pos.copy(head).addScaledVector(c.s, d).addScaledVector(c.f, 0.38).addScaledVector(UP, 0.04);
    sh.look.copy(head);
    sh.fov = 30 - 4 * Math.min(1, t / CINE.sick);
  }

  cineTick(dt, input) {
    const c = this.cine, P = this.player, A = this.A;
    c.t += dt;
    if (input?.punch && c.t > 0.3) { c.t = Math.max(c.t, CINE.end); }
    if (c.t < CINE.wide) this.placeClose(c.t);
    else {
      // Общий план сверху и сбоку: он уходит вниз, к Земле; объектив сужается, чтобы держать его в кадре
      if (!c.wide) {
        c.wide = P.pos.clone().addScaledVector(c.s, 16).addScaledVector(c.f, -6).addScaledVector(UP, 9);
        c.shot.pos.copy(c.wide);
      }
      c.shot.look.lerp(_v.copy(P.pos).addScaledVector(UP, 1.0), 0.25);
      const dist = c.shot.pos.distanceTo(P.pos);
      c.shot.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(7 / dist)), 6, 42);
    }
    // Последний удар сердца — глухой, с провалом: он обмякает
    if (!c.thud && c.t > CINE.sick && A.ctx) {
      c.thud = true;
      A.tone({ dur: 0.5, from: 50, to: 26, gain: 0.6, dest: A.master });
      A.noiseBurst({ dur: 0.9, freq: 160, sweepTo: 60, gain: 0.3, attack: 0.01, brown: true, dest: A.master });
    }
    if (c.t >= CINE.end) this.endCine();
  }

  endCine() {
    if (!this.cine) return;
    if (this.camRig && this.camRig.shot === this.cine.shot) this.camRig.shot = null;
    this.cine = null;
    this.hudCine(false);
  }

  // Приборы прячутся и кинорамка — как в сценах сюжета (scene.setCine)
  hudCine(on) {
    document.getElementById('hud')?.classList.toggle('cine', on);
    document.getElementById('hud')?.classList.toggle('story-cine', on);
    document.getElementById('cine-bars')?.classList.toggle('on', on);
  }

  fall(dt) {
    const P = this.player, W = P.world, c = this.cine;
    if (c && c.t < CINE.sick) {
      // Ещё в сознании: зависает, сгибается, рука к груди
      P.vel.multiplyScalar(Math.exp(-2.5 * dt));
      P.pos.addScaledVector(P.vel, dt);
      P.grounded = false;
      P.falling = false;
      _e.set(0.22 * Math.min(1, c.t / 1.5), this.yaw, 0.05 * Math.sin(c.t * 1.3), 'YXZ');
      P.poseQ = (P.poseQ || new THREE.Quaternion()).copy(_q.setFromEuler(_e));
      this.t = 0;
      return;
    }
    this.t += dt;
    const y = P.pos.y;
    // В общем плане сцены — медленнее, чтобы видно было, как он уходит вниз
    const vt = c ? 30 + 25 * (c.t - CINE.sick) : LOW_V + (FALL_V - LOW_V) * smoothstep(WAKE, 12000, y);
    P.vel.y = damp(P.vel.y, -vt, 1.1, dt);
    P.vel.x = damp(P.vel.x, 0, 0.4, dt);
    P.vel.z = damp(P.vel.z, 0, 0.4, dt);
    P.pos.addScaledVector(P.vel, dt);
    P.grounded = false;
    P.falling = false;
    // На спине, обмякший, медленно поворачивается
    const t = this.t;
    _e.set(-1.25 + 0.22 * Math.sin(t * 0.7), this.yaw + t * 0.32, 0.3 * Math.sin(t * 0.45), 'YXZ');
    P.poseQ = (P.poseQ || new THREE.Quaternion()).copy(_q.setFromEuler(_e));
    const ground = W.city?.groundHeightAt ? W.city.groundHeightAt(P.pos.x, P.pos.z, y) : 0;
    if (y < Math.max(WAKE, ground + WAKE_GAP)) this.wake();
  }

  // Пришёл в себя: резкий вдох, падение гаснет, управление снова у игрока
  wake() {
    const P = this.player;
    this.out = false;
    this.endCine();
    if (P.driven === this.drive) P.driven = null;
    P.poseQ = null;
    P.vel.multiplyScalar(0.35);
    this.faintAt = this.pickFaint();
    const A = this.A;
    if (A.ctx) {
      A.noiseBurst({ dur: 0.55, freq: 900, sweepTo: 2200, type: 'bandpass', q: 0.9, gain: 0.16, attack: 0.05, dest: A.master });
      A.noiseBurst({ dur: 1.3, freq: 1000, sweepTo: 420, type: 'bandpass', q: 0.7, gain: 0.08, attack: 0.15, delay: 0.7, dest: A.master });
    }
  }

  // Правая рука прижата к груди, плечи сжаты, голова чуть ниже; в обмороке — руки и голова обмякли
  pose(j) {
    const mix = (o, v, w) => { const r = o.rotation; r.x += (v[0] - r.x) * w; r.y += (v[1] - r.y) * w; r.z += (v[2] - r.z) * w; };
    const l = this.limp;
    if (l > 0.01) {
      const s = Math.sin((this.t || 0) * 1.1) * 0.12;
      mix(j.shL, [0.25 + s, 0, 1.15], l); mix(j.elL, [-0.7, 0, 0], l);
      mix(j.shR, [0.25 - s, 0, -1.15], l); mix(j.elR, [-0.7, 0, 0], l);
      j.neck.rotation.x -= 0.35 * l;
    }
    const k = this.hand;
    if (k < 0.01) return;
    mix(j.shR, [-0.55, 0.95, 0.15], k);
    mix(j.elR, [-2.0, 0.2, 0], k);
    j.chest.rotation.x += 0.12 * k;
    j.neck.rotation.x += 0.1 * k;
    j.shL.rotation.z += 0.12 * k;
    j.shR.rotation.z -= 0.06 * k;
  }

  // Сердце (двойной толчок «тук-тук») и дыхание — изнутри, мимо приглушения; мир глохнет через фильтр движка
  sound(dt, k) {
    const A = this.A;
    if (!A.ctx) return;
    if (k > 0.01) {
      A.muffle?.frequency.setTargetAtTime(20000 * Math.pow(0.03, k), A.ctx.currentTime, 0.3);
      this.muffled = true;
    } else if (this.muffled) {
      A.muffle?.frequency.setTargetAtTime(20000, A.ctx.currentTime, 0.4);
      this.muffled = false;
    }
    this.pulse = Math.max(0, this.pulse - dt * 2.6);
    if (k <= 0.03) { this.beatT = 0.4; this.breathT = 1.2; return; }
    const out = A.master;
    this.beatT -= dt;
    if (this.beatT <= 0) {
      // В обмороке сердце редкое и глухое
      this.beatT = this.out ? 60 / 46 : 60 / (68 + 62 * k);
      const g = 0.18 + 0.5 * k;
      A.tone({ dur: 0.2, from: 62, to: 36, gain: g, dest: out });
      A.noiseBurst({ dur: 0.12, freq: 140, gain: g * 0.5, attack: 0.008, brown: true, dest: out });
      A.tone({ dur: 0.2, from: 52, to: 32, gain: g * 0.7, delay: 0.24, dest: out });
      this.pulse = 1;
    }
    // Дыхание: вдох-выдох, чаще и громче к пределу
    this.breathT -= dt;
    if (this.breathT <= 0) {
      this.breathT = 3.4 - 1.6 * k;
      const g = 0.03 + 0.09 * k;
      A.noiseBurst({ dur: 0.9, freq: 700, sweepTo: 1300, type: 'bandpass', q: 0.8, gain: g, attack: 0.5, dest: out });
      A.noiseBurst({ dur: 1.1, freq: 900, sweepTo: 450, type: 'bandpass', q: 0.7, gain: g * 0.8, attack: 0.1, delay: 1.0, dest: out });
    }
  }

  // Иней по краям кадра (холст с кристаллами, рисуется один раз) и тёмная виньетка в такт сердцу
  draw(dt, k) {
    if (!this.el) {
      if (k <= 0) return;
      // Под приборами и затемнением сцен (story-fade — z 2)
      this.el = document.createElement('div');
      this.el.id = 'story-frost';
      this.el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;overflow:hidden';
      const cv = document.createElement('canvas');
      cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;transform-origin:50% 50%';
      frost(cv);
      const dark = document.createElement('div');
      dark.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 38%, rgba(2,4,10,0.95) 100%)';
      this.el.append(cv, dark);
      this.dark = dark;
      document.body.appendChild(this.el);
    }
    this.el.style.display = k > 0 ? '' : 'none';
    if (k <= 0) return;
    // В общем плане сцены обморока иней реже: фигура уходит вниз, её должно быть видно
    const fk = this.cine && this.cine.t > CINE.wide ? 0.4 : 1;
    this.el.firstChild.style.opacity = (clamp(k * 1.1, 0, 0.92) * fk).toFixed(3);
    // Иней «ползёт»: края сужают окно к середине
    this.el.firstChild.style.transform = `scale(${(1.22 - 0.22 * k).toFixed(3)})`;
    this.dark.style.opacity = Math.max(k * (0.35 + 0.4 * this.pulse), this.black * (0.9 + 0.08 * this.pulse)).toFixed(3);
  }

  // Цвет кадра: холоднее, бледнее, контрастнее
  applyGrade(grade) {
    const k = this.k;
    if (k < 0.002) return;
    const u = grade.uniforms;
    u.uShadow.value.z += 0.05 * k;
    u.uShadow.value.x -= 0.02 * k;
    u.uSat.value -= 0.3 * k;
    u.uContrast.value += 0.08 * k;
    u.uVig.value = Math.max(u.uVig.value, 0.2 + 0.4 * k);
  }

  reset() {
    this.endCine();
    if (this.out) { this.out = false; if (this.player.driven === this.drive) this.player.driven = null; this.player.poseQ = null; }
    this.k = this.black = this.limp = 0;
    this.hand = 0;
    this.update(0.016, false);
    if (this.player.model.overlay === this.overlay) this.player.model.overlay = null;
  }
}

// Иней: ветвистые кристаллы растут от краёв к середине, середина чистая
function frost(cv) {
  const W = 1024, H = 640;
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const edge = g.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, W * 0.62);
  edge.addColorStop(0, 'rgba(200,225,255,0)');
  edge.addColorStop(1, 'rgba(215,235,255,0.55)');
  g.fillStyle = edge;
  g.fillRect(0, 0, W, H);
  g.lineCap = 'round';
  // Ветвь: шаг к середине с изломом, отростки в стороны
  const branch = (x, y, a, len, w, depth) => {
    let px = x, py = y;
    for (let s = 0; s < 6; s++) {
      const nx = px + Math.cos(a) * len / 6, ny = py + Math.sin(a) * len / 6;
      g.strokeStyle = `rgba(235,245,255,${0.35 + 0.3 * Math.random()})`;
      g.lineWidth = w;
      g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
      if (depth > 0 && Math.random() < 0.55) branch(nx, ny, a + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.5), len * 0.45, w * 0.7, depth - 1);
      px = nx; py = ny;
      a += (Math.random() - 0.5) * 0.35;
    }
  };
  for (let i = 0; i < 140; i++) {
    // Точка на краю и направление к середине
    const side = i % 4, t = Math.random();
    const x = side === 0 ? 0 : side === 1 ? W : t * W, y = side === 2 ? 0 : side === 3 ? H : t * H;
    const a = Math.atan2(H / 2 - y, W / 2 - x) + (Math.random() - 0.5) * 0.9;
    branch(x, y, a, 60 + Math.random() * 150, 1.4 + Math.random(), 3);
  }
}
