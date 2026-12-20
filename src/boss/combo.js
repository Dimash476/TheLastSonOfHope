import * as THREE from 'three';
import { aimBlow, blowQuat, reelHit, whirlPose } from '../player/model.js';
import { ALL_BODIES } from '../world/bodies.js';
import { spaceK } from './kin.js';
import { Streak } from './streak.js';
import { GROUND_HOLES } from '../world/environment.js';
import { clamp, lerp, smoothstep } from '../utils.js';

// Комбо: ЛКМ с зажатой цифрой. Каждое — сцена со своими кадрами, как приём в фильме.
// Подсказок и счётчиков нет: приёмы описаны только в панели H. Пока комбо идёт, героя не ранить и не сбить.
//  1 + ЛКМ «Метеор»  — апперкот, потом герой жонглирует целью в воздухе тяжёлыми ударами (каждый — хлопок воздуха,
//                      цель отлетает сквозь крыши), за ним светлый шлейф; издалека — шквал десятков ударов на сверхскорости,
//                      вокруг цели сплетается паутина света; наверху сальто и молот: цель падает огненным метеором, воронка;
//  2 + ЛКМ «Шквал»   — удар в корпус, время почти встаёт, десять ударов со всех сторон всё быстрее; раскрутка
//                      и бросок вверх, герой уже ждёт на пути и встречает плечом; последний удар — вниз сквозь дома;
//  3 + ЛКМ «Юпитер»  — герой на сверхскорости кружит вокруг цели, синий шлейф и пыль встают воронкой; уходит вверх,
//                      мимо Луны к Юпитеру, разворачивается и летит обратно огненным шаром сквозь атмосферу:
//                      в городе яма, по кварталам расходится волна, земля дрожит, бегут трещины;
//  4 + ЛКМ «Таран»   — разгон по городу сквозь дома, прыжок, разворот в воздухе и удар задом, в глубоком замедлении.
//  5 + ЛКМ «Пинбол»  — удар отправляет цель сквозь верхние этажи высотки, герой обгоняет и бьёт с другой стороны
//                      в следующую, и так от дома к дому; апперкот над крышами, последний — сверху в улицу.
// Цель — та же, что у серии ЛКМ; посреди серии комбо можно начать в окне между ударами. Паузы между комбо нет.

const COOLDOWN = 0;                                                  // с
const DMG = { meteor: 110, flurry: 120, jupiter: 200, butt: 80, pinball: 150 };   // по генералу; десантника любое комбо валит
const KIND = [null, 'meteor', 'flurry', 'jupiter', 'butt', 'pinball'];
const GAP = { meteor: 1.7, flurry: 2.2, jupiter: 9, butt: 0, pinball: 1.6 };   // м: где герой останавливается после рывка
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion();

// ---- 1: Метеор
// Жонглирование: куда летит цель после удара (доли D, S, UP), с какой скоростью и каким ударом
const JUGGLE = [
  { d: [0.3, 1, 0.7], sp: 62, kind: 'hook', side: 'L' },
  { d: [0.2, -1, 0.8], sp: 68, kind: 'hook', side: 'R' },
  { d: [0, 0, 1], sp: 70, kind: 'upper', side: 'L' },
  { d: [1, 0.2, 0.1], sp: 74, kind: 'back', side: 'R' },
  { d: [-0.7, 0.6, 0.5], sp: 66, kind: 'straight', side: 'L' },
  { d: [0.5, -0.6, 0.6], sp: 74, kind: 'shoulder', side: 'R' },
  { d: [0.1, 0.3, 1], sp: 82, kind: 'upper', side: 'L' },
];
const J0 = 0.45, J_STEP = 0.5, J_HIT = 0.3;                         // начало жонглирования, шаг, удар внутри шага
const B0 = J0 + J_STEP * JUGGLE.length, B_STEP = 0.08, B_N = 32;   // шквал издалека: начало, шаг, число ударов
const B1 = B0 + B_STEP * B_N + 0.15;                                 // последний удар шквала подбрасывает наверх
const BLITZ_KINDS = ['straight', 'hook', 'upper', 'back', 'hook'];

// ---- 2: Шквал
// Откуда приходит каждый удар (угол вокруг цели от стороны героя, высота) и каким ударом
const FLURRY = [
  { a: 0.6, h: 0.2, kind: 'hook' },
  { a: -1.7, h: -0.2, kind: 'hook' },
  { a: Math.PI, h: 0.2, kind: 'back' },
  { a: 0.7, h: 2.1, kind: 'hammer' },
  { a: -0.8, h: -1.3, kind: 'upper' },
  { a: 2.6, h: 0.1, kind: 'straight' },
  { a: -2.4, h: 0.4, kind: 'hook' },
  { a: 1.4, h: -0.9, kind: 'upper' },
  { a: -0.3, h: 1.6, kind: 'hammer' },
  { a: 2.1, h: 0.3, kind: 'back' },
];
const F_OPEN = 0.24;                                       // удар в корпус
const F_T = [];                                            // когда приходит каждый удар: всё чаще
{ let t = 0.42; for (let i = 0; i < FLURRY.length; i++) { F_T.push(t); t += lerp(0.2, 0.085, i / (FLURRY.length - 1)); } }
const F_SPIN = F_T[F_T.length - 1] + 0.14, F_SPIN_T = 1.0; // раскрутка
const F_THROW = F_SPIN + F_SPIN_T, F_CATCH = F_THROW + 0.6; // бросок и встреча плечом
const F_COIL = F_CATCH + 0.45, F_FIN = F_COIL + 0.55;       // последний замах и удар

// ---- 3: Юпитер
const V_END = 4.6;                       // вихрь
const UP1 = 5.05, UP_END = 5.85;         // взлёт: снизу, потом сверху над городом навстречу
const ORBIT_END = 7.0;                   // с орбиты: синяя черта уходит от Земли
const MOON_END = 7.85, CRUISE_END = 9.35; // мимо Луны; к Юпитеру — мимо камеры и тормоз у самой планеты
const JA_END = 10.55, J_GO = 11.55, JB_END = 11.65;
const R1_END = 12.75, ENTRY_END = 13.45, R2_END = 13.85;   // обратно; огненный шар в атмосфере; в него
const PIT_R = 46, PIT_D = 24;            // м: яма — радиус выреза в земле и глубина
// Цвет шлейфа: свечение и сердцевина
const BLUE = [[0.25, 0.58, 2.1], [2.3, 2.9, 3.8]];
const FIRE = [[2.6, 0.7, 0.15], [3.2, 1.7, 0.7]];

// ---- 4: Таран
const RUN_D = 220, RUN_T = 1.6, JUMP_T = 0.4, HOLD_T = 1.5;   // разгон (м, с сцены), прыжок, замедление в касании (с)
const BUTT_GAP = 0.14;   // м между центрами в касании: зад героя упирается в цель
const BUTT_UP = 0.42;    // м: зад героя на высоте груди цели, а не таза

// ---- 5: Пинбол
const ORANGE = [[1.7, 0.55, 0.14], [3.2, 1.7, 0.6]];   // след генерала
const PIN_LEGS = 6;                        // сколько домов насквозь
const PIN_NEAR = 120, PIN_FAR = 380;       // м: где искать следующую высотку
const PIN_TALL = 70, PIN_LOW = 40;         // м: ниже дом не годится (нет высоких рядом — хотя бы такой)
const PIN_FLOOR = 0.5;                     // доля высоты дома: ниже не бьём — полёт идёт над низкой застройкой
const PIN_HIGH = 300;                      // м над землёй: выше — пинбола нет, обычный удар
const PIN_GAP = 1.6;                       // м: герой за целью перед ударом
const PIN_V = 330;                         // м/с полёта цели
const PIN_STOP = 0.16;                     // с: хит-стоп на каждом ударе
const PIN_SLOW = 0.28, PIN_SLOW_T = 0.4;   // вылет из стены: во сколько раз медленнее и сколько секунд
const PIN_KINDS = ['hook', 'back', 'upper', 'hook', 'straight', 'back'];
const PIN_COUNTER = 3;                     // перед этим ударом генерал успевает ударить сам — герой уходит под руку
// Кадр каждого полёта: 'god' — высоко над кварталом, 'exit' — снаружи у стены, из которой он вылетит, 'hero' — из-за плеча героя
const PIN_SHOTS = ['god', 'hero', 'god', 'exit', 'hero', 'god'];
const PIN_HERO_CAM = [[10, 6], [7, 11], [5, 17], [10, 22], [3, 30]];   // м: камера «из-за героя» — назад и вверх, по очереди
const PIN_UP = 130;                        // м: после последнего дома — апперкот над крышами
const PIN_UP_T = 0.9;                      // с: столько он летит вверх

// Воронка вокруг цели: полосы пыли и воздуха закручиваются, внизу уже, вверху шире.
// Края плотнее середины (смотрим на стенку вскользь), на высоте круга героя стенку подсвечивает синий шлейф
const FUNNEL_V = `varying vec2 vUv; varying float vF;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vF = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }`;
const FUNNEL_F = `uniform float uT, uK, uSpin, uBand, uGlow; varying vec2 vUv; varying float vF;
  void main() {
    float a = vUv.x * 6.2831853, y = vUv.y, w = uT * uSpin;
    float s = sin(a * 3.0 - w * 0.6 + y * 9.0) * 0.3 + sin(a * 5.0 - w * 0.9 + y * 15.0 + 1.3) * 0.25
            + sin(a * 8.0 - w * 1.3 + y * 21.0 + 2.1) * 0.2 + sin(a * 13.0 - w * 1.8 + y * 30.0 + 0.4) * 0.15
            + sin(a * 21.0 - w * 2.6 + y * 44.0 + 3.3) * 0.1;
    float st = smoothstep(0.1, 0.62, s);
    float fade = smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.72, 1.0, y));
    float edge = 0.3 + 0.9 * vF * vF;
    // Пыльная буря: тёмные жгуты на светлом, чтобы вихрь читался и на фоне неба
    vec3 col = mix(vec3(0.16, 0.15, 0.14), vec3(0.7, 0.66, 0.6), st * 0.85 + y * 0.15);
    float band = uGlow * exp(-pow((y - uBand) * 9.0, 2.0));
    col += vec3(0.35, 0.65, 1.6) * band * (0.5 + st);
    gl_FragColor = vec4(col, clamp((0.12 + 0.8 * st) * fade * edge * uK + band * 0.3 * uK, 0.0, 1.0));
  }`;

// Трещины от удара: тёмная щель, в первые секунды в глубине светится жар. Растут от ямы наружу (uGrow, м)
const CRACK_V = 'attribute float aD; attribute float aS; varying float vD; varying float vS; void main() { vD = aD; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const CRACK_F = `uniform float uGrow, uGlow; varying float vD; varying float vS;
  void main() {
    if (vD > uGrow) discard;
    float core = 1.0 - abs(vS);
    float hot = uGlow * smoothstep(0.3, 1.0, core) * (1.0 - 0.6 * smoothstep(0.0, 60.0, uGrow - vD));
    vec3 col = mix(vec3(0.035, 0.03, 0.026), vec3(1.7, 0.6, 0.16), hot);
    gl_FragColor = vec4(col, 0.93 * smoothstep(0.0, 0.3, core + 0.1));
  }`;

export class Combo {
  constructor(inv) {
    this.inv = inv;
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, roll: 0 };
    this.c = null;
    this.cd = 0;
    this.scars = [];      // ямы и трещины «Юпитера»: лежат до восстановления города
    this.funnel = null;
    // Шлейф света за героем («Метеор», «Юпитер») и огненный след за генералом, падающим метеором
    this.streak = new Streak(inv.scene, { n: 360, life: 0.5 });
    this.fireTrail = new Streak(inv.scene, { color: FIRE[0], core: FIRE[1], n: 160, life: 0.9, width: 2.4, minW: 0.5 });
    // След генерала, когда он сам летит от дома к дому («Пинбол»)
    this.xTrail = new Streak(inv.scene, { color: ORANGE[0], core: ORANGE[1], n: 200, life: 0.9, width: 1.6, minW: 0.4 });
    this.plasma = null;
    this.plasmaK = 0;
    this.beacon = null;   // далёкий герой — синяя звезда (beaconTick)
    // Движение героя на время комбо (player.driven): вся сцена считается здесь, до хода врагов
    this.drive = () => this.frame(this.inv.realDt);
  }

  get on() { return !!this.c; }

  reset() {
    if (this.c) this.abort();
    this.cd = 0;
  }

  tick(realDt) {
    this.cd -= realDt;
    // Героем перестали управлять отсюда (сцену перебило): прибраться
    if (this.c && this.inv.player.driven !== this.drive) this.abort();
    this.funnelTick(realDt);
    // Шлейфы дотлевают и после сцены
    if (!this.c) {
      const cam = this.inv.camera.position, lens = this.lens();
      if (this.streak.count) this.streak.update(realDt, cam, lens);
      if (this.fireTrail.count) this.fireTrail.update(realDt, cam, lens);
      if (this.xTrail.count) this.xTrail.update(realDt, cam, lens);
      this.plasmaK = 0;
    }
    this.plasmaTick(realDt);
    // Яма вне сцены: трещины дорастают, жар в них остывает
    for (const s of this.scars) {
      if (this.c && this.c.kind === 'jupiter' && s === this.scars[this.scars.length - 1]) continue;
      const U = s.cracks.material.uniforms;
      U.uGrow.value += (330 - U.uGrow.value) * Math.min(1, realDt * 2);
      U.uGlow.value *= Math.exp(-0.45 * realDt);
      s.rim.scale.y = Math.min(1, s.rim.scale.y + realDt * 3);
      s.glow.material.opacity = 0.85 * Math.max(U.uGlow.value, 0.12);
    }
  }

  // ЛКМ с зажатой цифрой n. false — комбо сейчас нельзя: это обычный удар
  tryStart(n) {
    const I = this.inv, P = I.player, C = I.chain, kind = KIND[n];
    if (!kind || this.c || this.cd > 0 || !I.fightOn || !I.pool || I.heroDown || I.finale.on) return false;
    if (I.story.busy || I.story.brawlOn || I.seize.kin || P.captured || P.held || I.flung) return false;
    let kin;
    if (C.kin) {
      if (C.state !== 'window' || !C.kin.alive) return false;
      kin = C.kin;
    } else kin = C.pickTarget();
    if (!kin || !kin.alive) return false;
    // Пинбол — только в городе: низко и с высотками вокруг. Иначе это обычный удар
    this.pinPlan = null;
    if (kind === 'pinball') {
      if (kin.c.y - I.world.city.groundHeightAt(kin.c.x, kin.c.z, -1e9) > PIN_HIGH) return false;
      const legs = this.planPinball(kin.c);
      if (legs.length < 2) return false;
      this.pinPlan = legs;
    }
    if (C.kin) C.end(true);
    this.begin(kind, kin);
    return true;
  }

  begin(kind, kin) {
    const I = this.inv, P = I.player;
    if (kin.kind === 'general') {
      kin.chainEnd();
      kin.releaseHero?.();
      kin.boosting = false;
      kin.go('scene');
    } else {
      kin.state = 'held';
      kin.comboLock = true;
    }
    kin.lasering = false;
    kin.charge = 0;
    kin.guardK = 0;
    kin.knock = 0;
    kin.vel.set(0, 0, 0);
    kin.poseQ = kin.quat.clone();
    kin.reel.ext = true;
    P.driven = this.drive;
    P.punchT = -1;
    P.charge = 0;
    P.lasering = false;
    P.dashT = 0;
    P.slamming = false;
    P.falling = false;
    P.knockT = 0;
    P.boosting = false;
    P.grounded = false;
    P.blow = null;
    P.poseQ = P.quat.clone();
    P.lockDir = new THREE.Vector3();
    const hc = _a.copy(P.pos).add(UP);
    const dir = new THREE.Vector3().subVectors(kin.c, hc);
    const d = dir.length();
    dir.y *= 0.3;
    if (dir.lengthSq() < 0.01) dir.copy(I.camRig.direction).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, -1);
    dir.normalize();
    // Разгон «Тарана» идёт по земле: направление строго горизонтальное
    if (kind === 'butt') dir.setY(0).normalize();
    const side = Math.random() < 0.5 ? -1 : 1;
    const s = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(side);
    this.c = {
      kind, kin, t: 0, cue: {}, dir, s, side,
      from: P.pos.clone(), rush: kind !== 'butt' && d > GAP[kind] + 3 ? clamp(d / 650, 0.2, 0.5) : 0,
      ghost: 0, prev: kin.pos.clone(), vel: new THREE.Vector3(), spin: 0, land: -1, g: null,
      kc: kin.c.clone(), k0: kin.c.clone(), bv: new THREE.Vector3(), hd: new THREE.Vector3(),
    };
    I.slowT = 0;
    I.timeScale = 1;
    I.camRig.shot = this.shot;
    I.setCine(true);
    if (kind !== 'butt') {
      I.fx.chainRush(hc, dir);
      // Рывок к цели — тоже с синим следом (у «Тарана» следа нет)
      this.streak.setColor(...BLUE);
      this.streak.life = 0.5;
      this.streak.width = 1.2;
    }
    this.frame(0);
  }

  // ---------------------------------------------------------------- кадр
  frame(rdt) {
    const c = this.c;
    if (!c) return;
    const I = this.inv, P = I.player;
    P.vel.set(0, 0, 0);
    P.idleT = 0;
    if (I.heroDown || I.finale.on || I.story.busy || I.story.brawlOn || !c.kin.root.visible) { this.abort(); return; }
    c.t += rdt;
    this.shot.roll = 0;
    if (!c.kin.poseQ) c.kin.poseQ = c.kin.quat.clone();
    if (!P.poseQ) P.poseQ = P.quat.clone();
    if (c.t < c.rush) this.rushFrame(rdt);
    else this[c.kind](c.t - c.rush, rdt);
    if (!this.c) return;
    // «Шквал» своего шлейфа не ведёт: синий след просто идёт за героем
    if (c.kind === 'flurry') this.trail(this.heroC(_d), 3);
    this.placeShot();
    // Камера этого кадра, а не прошлого: на большой скорости она за кадр уходит далеко, и голова шлейфа раздувалась бы на пол-экрана
    const cam = this.shot.pos, lens = this.lens(), fwd = _d.subVectors(this.shot.look, cam).normalize();
    this.streak.update(rdt, cam, lens, fwd);
    this.fireTrail.update(rdt, cam, lens, fwd);
    this.xTrail.update(rdt, cam, lens, fwd);
  }

  lens() { return Math.tan(THREE.MathUtils.degToRad(this.inv.camera.fov / 2)); }

  // Шлейф за героем: точки между прошлым положением и новым (to — центр тела)
  trail(to, n = 4) {
    const c = this.c;
    if (!c.tp) c.tp = to.clone();
    for (let i = 1; i <= n; i++) this.streak.add(_e.lerpVectors(c.tp, to, i / n), (1 - i / n) * this.inv.realDt);
    c.tp.copy(to);
  }

  // Огненный шар вокруг героя на входе в атмосферу: светится по краю, вытянут назад
  // Далёкий герой — синяя звезда, растёт по мере приближения. Шлейф дальше дальней плоскости
  // основной камеры (60 км) не рисуется, а через полсистемы героя должно быть видно. cam — позиция камеры кадра
  beaconTick(hc, cam) {
    if (!this.beacon) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.18, 'rgba(160,205,255,0.9)');
      gr.addColorStop(0.45, 'rgba(60,120,255,0.35)');
      gr.addColorStop(1, 'rgba(30,60,255,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(cv);
      this.beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, transparent: true }));
      this.beacon.frustumCulled = false;
      this.beacon.renderOrder = 7;
      this.inv.scene.add(this.beacon);
    }
    const B = this.beacon;
    _e.subVectors(hc, cam);
    const d = _e.length(), k = smoothstep(400, 3000, d);
    if (k <= 0) { B.visible = false; return; }
    const at = Math.min(d, 30000);
    B.position.copy(cam).addScaledVector(_e.normalize(), at);
    // Угловой размер: точка вдали, ближе — крупнее
    B.scale.setScalar(clamp(2.5e4 / d, 0.006, 0.06) * at * 2);
    B.material.opacity = k;
    B.visible = true;
  }

  // Огненный хвост поверх синего следа (вход в атмосферу)
  fire(to, n = 4) {
    const c = this.c;
    if (!c.ftp) c.ftp = to.clone();
    for (let i = 1; i <= n; i++) this.fireTrail.add(_e.lerpVectors(c.ftp, to, i / n), (1 - i / n) * this.inv.realDt);
    c.ftp.copy(to);
  }

  plasmaTick(dt) {
    const k = this.plasmaK;
    if (!this.plasma) {
      if (k <= 0) return;
      this.plasma = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 }, uT: { value: 0 } },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying float vZ;
          void main() {
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vV = normalize(-mv.xyz);
            vZ = position.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `uniform float uK, uT; varying vec3 vN; varying vec3 vV; varying float vZ;
          void main() {
            float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
            float fl = 0.8 + 0.2 * sin(uT * 47.0 + vZ * 7.0) * sin(uT * 31.0 - vZ * 4.0);
            float a = (pow(f, 1.6) * 0.9 + 0.12) * uK * fl * (0.5 + 0.5 * smoothstep(-1.0, 0.6, vZ));
            vec3 col = mix(vec3(2.8, 0.9, 0.22), vec3(3.4, 2.7, 1.9), smoothstep(0.2, 1.0, vZ));
            gl_FragColor = vec4(col * a, a);
          }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      }));
      this.plasma.frustumCulled = false;
      this.plasma.renderOrder = 6;
      this.inv.scene.add(this.plasma);
    }
    const M = this.plasma, U = M.material.uniforms;
    U.uK.value += (k - U.uK.value) * Math.min(1, dt * 10);
    U.uT.value += dt;
    M.visible = U.uK.value > 0.01;
    if (!M.visible) return;
    // Нос шара — перед героем, хвост тянется назад по ходу
    const P = this.inv.player, c = this.c, dir = c && c.e ? c.e : _e.copy(P.vel).normalize();
    M.quaternion.setFromUnitVectors(_e.set(0, 0, 1), dir);
    M.position.copy(P.pos).add(UP).addScaledVector(dir, -1.6);
    M.scale.set(2.4, 2.4, 4.6);
  }

  // Рывок к цели: за героем остаточные изображения, камера за плечом
  rushFrame(rdt) {
    const I = this.inv, P = I.player, c = this.c, kin = c.kin;
    const u = smoothstep(0, c.rush, c.t);
    _a.copy(kin.c).addScaledVector(c.dir, -GAP[c.kind]).sub(UP);
    P.pos.lerpVectors(c.from, _a, u);
    P.vel.copy(c.dir).multiplyScalar(300);
    blowQuat(_q, c.dir, 0.9);
    P.poseQ.slerp(_q, 1 - Math.exp(-14 * rdt));
    P.lockDir.copy(c.dir);
    this.ghost(rdt, 0.035);
    c.kc.copy(kin.c);
    c.k0.copy(kin.c);
    const sh = this.shot, hc = _b.copy(P.pos).add(UP);
    this.trail(hc, 4);
    sh.pos.copy(hc).addScaledVector(c.dir, -5).addScaledVector(c.s, 1.6).addScaledVector(UP, 1.1);
    sh.look.copy(kin.c);
    sh.fov = 52;
  }

  // ---------------------------------------------------------------- 1 + ЛКМ: Метеор
  meteor(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('start')) {
      c.kc.copy(kin.c);
      c.k0.copy(kin.c);
      // Апперкот снизу: герой ныряет под него
      c.base = kin.c.clone().addScaledVector(D, -1.5).addScaledVector(UP, -1.1);
      c.kv = 0;
      this.streak.clear();
      this.streak.setColor(...BLUE);
      this.streak.life = 0.4;
      this.streak.width = 1;
      c.tp = null;
      P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'upper' };
    }
    // ---- апперкот
    if (u < 0.32) {
      const hc = this.heroC(_c);
      I.timeScale = 0.6;
      P.blow.f = u < 0.2 ? u / 0.2 : Math.min(2, 1 + (u - 0.2) / 0.12);
      hc.lerp(_a.copy(c.base).addScaledVector(UP, u * 2), 1 - Math.exp(-20 * rdt));
      this.hero(hc);
      aimBlow(P.poseQ, _a.subVectors(c.kc, hc).normalize(), P.blow, rdt, 18);
      sh.pos.copy(c.k0).addScaledVector(D, -3.2).addScaledVector(S, 5).addScaledVector(UP, -0.9);
      sh.look.copy(c.k0).addScaledVector(UP, 1);
      sh.fov = 44;
      return;
    }
    if (once('up')) {
      I.timeScale = 1;
      const pt = _a.copy(c.kc).addScaledVector(D, -0.35).addScaledVector(UP, -0.3).clone();
      I.fx.chainHit(pt, UP.clone(), 5, false, kin);
      I.fx.play('bigBoom', { gain: 0.8, rate: 1.05 });
      I.fx.airRing(pt, UP, 18, 0.5, 0.45, 0xffe2c4);
      W.effects.shockwave(pt.clone(), { type: 'sphere', radius: 7, life: 0.35, opacity: 0.5, color: 0xffd8b0 });
      reelHit(kin.reel, 1.3, 1);
      kin.knock = 1;
      c.bv.set(0, 40, 0).addScaledVector(D, 3);
    }
    if (u < B0) { this.juggle(u, rdt); return; }
    if (u < B1) { this.blitz(u - B0, rdt); return; }
    this.meteorEnd(u - B1 + 0.55, rdt);
  }

  // Цель летит, как мяч: лёгкая тяжесть, воздух гасит скорость, от земли отскакивает. center — держать у точки
  ball(rdt, slow, center = null) {
    const I = this.inv, W = I.world, c = this.c, kin = c.kin;
    const h = rdt * slow;
    c.bv.y -= 7 * h;
    c.bv.multiplyScalar(Math.exp(-0.6 * h));
    if (center) {
      c.bv.addScaledVector(_e.subVectors(center, c.kc), 7 * h);
      c.bv.multiplyScalar(Math.exp(-2.5 * h));
    }
    c.prev.copy(c.kc);
    c.kc.addScaledVector(c.bv, h);
    const gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y) + 2;
    if (c.kc.y < gy) { c.kc.y = gy; if (c.bv.y < 0) c.bv.y = -c.bv.y * 0.5; }
    const sp = c.bv.length();
    if (c.kc.y < 700 && sp > 25) I.chain.ram(c.prev, c.kc, sp);
    c.spin += h * (1.5 + sp * 0.05);
    blowQuat(kin.poseQ, _e.copy(c.dir).negate(), -0.4 - c.spin, c.spin * 0.3);
    this.syncKin();
  }

  // Жонглирование: герой догоняет цель и бьёт снова, каждый раз с новой стороны и новым ударом
  juggle(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    if (u < J0) {
      // Апперкот ушёл: он летит вверх, герой с поднятым кулаком следом
      this.ball(rdt, 1);
      P.blow.f = Math.min(2.4, P.blow.f + rdt * 2);
      const hc = this.heroC(_c);
      hc.lerp(_a.copy(c.kc).addScaledVector(D, -2).addScaledVector(UP, -1.5), 1 - Math.exp(-8 * rdt));
      this.hero(hc);
      _a.lerpVectors(hc, c.kc, 0.5);
      sh.pos.copy(_a).addScaledVector(S, 12).addScaledVector(D, -3).addScaledVector(UP, -1);
      sh.look.copy(_a);
      sh.fov = 48;
      return;
    }
    const i = Math.min(JUGGLE.length - 1, Math.floor((u - J0) / J_STEP)), J = JUGGLE[i];
    const s = u - J0 - i * J_STEP;
    if (c.ji !== i) {
      c.ji = i;
      c.jHit = false;
      c.jFrom = this.heroC(new THREE.Vector3());
      c.hd.copy(D).multiplyScalar(J.d[0]).addScaledVector(S, J.d[1]).addScaledVector(UP, J.d[2]).normalize();
      P.blow = { side: J.side, f: 0.4, k: 1, pitch: 0, kind: J.kind };
      c.view = i % 3;
      I.fx.play('swing', { gain: 0.55, rate: 1.05 + i * 0.03 });
      this.ghostNow();
    }
    // Миг удара — короткое замедление, остальное своим темпом
    const since = c.jHit ? s - J_HIT : -1;
    const slow = since >= 0 && since < 0.1 ? 0.2 : 1;
    I.timeScale = slow;
    this.ball(rdt, slow);
    const hc = this.heroC(_c);
    const k = smoothstep(0, J_HIT, s);
    if (!c.jHit) {
      // Подлёт дугой к месту удара: точка напротив того, куда его отправит кулак
      _a.copy(c.kc).addScaledVector(c.hd, -1.9);
      hc.lerpVectors(c.jFrom, _a, k).addScaledVector(UP, Math.sin(Math.PI * k) * 2.5);
      if (k < 0.97) this.ghost(rdt, 0.045);
    } else hc.addScaledVector(c.bv, rdt * slow * 0.3);
    this.trail(hc, 3);
    this.hero(hc);
    const toK = _d.subVectors(c.kc, hc).normalize();
    P.blow.f = !c.jHit ? lerp(0.4, 1.95, k) : Math.min(2.5, 1.95 + since * 3);
    aimBlow(P.poseQ, toK, P.blow, rdt, 22);
    P.lockDir.copy(toK);
    if (!c.jHit && s >= J_HIT) {
      c.jHit = true;
      const pt = _a.copy(c.kc).addScaledVector(c.hd, -0.45).clone();
      c.bv.copy(c.hd).multiplyScalar(J.sp);
      // Тяжёлый удар: хлопок воздуха кольцом и сферой, облачко пыли, искры по ходу
      W.sparks.burst(pt, 60, { size: [0.3, 1.3], speed: 44, life: [0.15, 0.6], color: 0xffdcae, dir: c.hd.clone() });
      W.effects.impactFX(1, pt, 0.12, 10);
      W.effects.flash(pt, 45);
      I.fx.airRing(pt, c.hd, 17, 0.5, 0.45, 0xffe2c4);
      W.effects.shockwave(pt.clone(), { type: 'sphere', radius: 6, life: 0.32, opacity: 0.5, color: 0xffe0c0 });
      W.dust.burst(pt, 6, { size: [2, 5], speed: 22, life: [0.4, 0.9], color: 0xd8d0c4, alpha: 0.4 });
      I.fx.play(`chain${i % 3}`, { gain: 0.95, rate: 1 + i * 0.03 });
      I.fx.play(`hit${i % 3}`, { gain: 0.6 });
      I.fx.play('bigBoom', { gain: 0.4, rate: 1.3 + i * 0.03 });
      reelHit(kin.reel, 1.2, i % 3);
      I.theme.duck(0.6);
      I.fx.crashZoom(8, 0.14);
    }
    // Камера: общий план сбоку, через плечо, снизу с другой стороны — по очереди
    _a.lerpVectors(hc, c.kc, 0.5);
    if (c.view === 0) {
      sh.pos.copy(_a).addScaledVector(S, 22).addScaledVector(D, -5).addScaledVector(UP, 4);
      sh.fov = 50;
    } else if (c.view === 1) {
      sh.pos.copy(hc).addScaledVector(toK, -8).addScaledVector(S, 3).addScaledVector(UP, 1.4);
      sh.fov = 52;
    } else {
      // Сверху: под ними город, цель улетает в крыши
      sh.pos.copy(_a).addScaledVector(S, -15).addScaledVector(D, 6).addScaledVector(UP, 10);
      sh.fov = 54;
    }
    sh.look.copy(_a);
  }

  // Шквал издалека: с другой стороны, длинным объективом. Герой на сверхскорости бьёт, тут же уходит и бьёт снова
  blitz(s, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('blitz')) {
      c.bc = c.kc.clone();
      c.bcam = c.bc.clone().addScaledVector(S, -60).addScaledVector(D, 22).addScaledVector(UP, -5);
      c.bi = -1;
      c.bFrom = new THREE.Vector3();
      c.bv.multiplyScalar(0.2);
      sh.look.copy(c.kc);
      this.streak.setColor(...BLUE);
      this.streak.life = 0.7;
      this.streak.width = 1.2;
      I.fx.play('rush');
      I.fx.play('sonicBoom', { gain: 0.5, rate: 1.2 });
      I.theme.duck(0.8);
    }
    I.timeScale = 1;
    const i = Math.min(B_N - 1, Math.floor(s / B_STEP)), last = i === B_N - 1;
    if (i !== c.bi) {
      c.bi = i;
      this.heroC(c.bFrom);
      if (last) c.hd.set(0, 1, 0).addScaledVector(D, 0.15).normalize();
      else {
        c.hd.randomDirection();
        c.hd.y *= 0.5;
        if (c.hd.lengthSq() < 0.01) c.hd.copy(S);
        c.hd.normalize();
      }
      P.blow = { side: i % 2 ? 'L' : 'R', f: 1.2, k: 1, pitch: 0, kind: last ? 'upper' : BLITZ_KINDS[i % BLITZ_KINDS.length] };
      c.bHit = false;
    }
    const ss = s - i * B_STEP, hitAt = B_STEP * 0.55, k = smoothstep(0, hitAt, ss);
    this.ball(rdt, 1, c.bc);
    const hc = this.heroC(_c);
    hc.lerpVectors(c.bFrom, _a.copy(c.kc).addScaledVector(c.hd, -1.8), k);
    // Между ударами он уходит дугой на десятки метров: шлейф рисует вокруг цели паутину
    if (ss < hitAt) hc.addScaledVector(c.hd, -Math.sin(Math.PI * k) * 14);
    this.trail(hc, 4);
    this.hero(hc);
    this.ghost(rdt, 0.045);
    const toK = _d.subVectors(c.kc, hc).normalize();
    P.blow.f = ss < hitAt ? lerp(1.2, 1.95, k) : 2.3;
    aimBlow(P.poseQ, toK, P.blow, rdt, 40);
    P.lockDir.copy(toK);
    if (!c.bHit && ss >= hitAt) {
      c.bHit = true;
      const pt = _a.copy(c.kc).addScaledVector(c.hd, -0.45).clone();
      c.bv.copy(c.hd).multiplyScalar(last ? 0 : 30);
      W.sparks.burst(pt, 22, { size: [0.3, 1.2], speed: 30, life: [0.1, 0.4], color: 0xffdcae, dir: c.hd.clone() });
      W.effects.flash(pt, 30);
      W.effects.impactFX(0.45, pt, 0.05, 3);
      I.fx.play(i % 2 ? `chain${i % 3}` : `hit${i % 3}`, { gain: 0.55, rate: 0.95 + Math.random() * 0.25 });
      I.fx.airRing(pt, c.hd, i % 3 === 0 ? 10 : 6, 0.3, 0.35, 0xffe2c4);
      reelHit(kin.reel, 0.9, i % 3);
      if (last) {
        c.kv = 150;
        I.fx.play('sonicBoom', { gain: 0.9 });
        I.fx.play('bigBoom', { gain: 0.8, rate: 1.05 });
        I.fx.airRing(pt, UP, 34, 0.6, 0.5);
        W.effects.flash(pt, 60);
      }
    }
    // Камера стоит, только поворачивается за ними
    sh.pos.copy(c.bcam);
    sh.look.lerp(c.kc, 1 - Math.exp(-8 * rdt));
    sh.fov = 16;
  }

  // Наверху: герой обгоняет его, сальто вперёд, молот сверху; падение в землю и воронка
  meteorEnd(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    const apex = u > 1.0 && u < 1.95;
    I.timeScale = apex ? 0.15 : 1;
    const slow = apex ? 0.15 : 1;
    if (c.land < 0 && !c.cue.hammer) {
      c.kc.addScaledVector(UP, c.kv * rdt * slow);
      c.kv *= Math.exp(-3 * rdt * slow);
      c.spin += rdt * slow * 3.2;
      blowQuat(kin.poseQ, _b.copy(D).negate(), -0.4 - c.spin);
      this.syncKin();
    }
    const hc = this.heroC(_c);
    if (u < 1.0) {
      // Герой уходит вверх с поднятым кулаком и обгоняет его
      if (once('launch')) {
        P.blow = { side: 'R', f: 2, k: 1, pitch: 0, kind: 'upper' };
        I.fx.play('rush');
        I.fx.airRing(hc, UP, 20, 0.5, 0.4);
        c.lift = hc.clone();
        c.k0.copy(c.kc);
      }
      P.blow.f = Math.min(2.3, P.blow.f + rdt * 1.5);
      const k = smoothstep(0.55, 1.0, u);
      hc.lerpVectors(c.lift, _a.copy(c.kc).addScaledVector(UP, 11).addScaledVector(D, -1.2), k);
      this.hero(hc);
      this.ghost(rdt, 0.03);
      blowQuat(_q, D, 0);
      P.poseQ.slerp(_q, 1 - Math.exp(-10 * rdt));
      // Общий план сбоку: оба уходят вверх
      _a.lerpVectors(hc, c.kc, 0.5);
      sh.pos.copy(c.k0).addScaledVector(S, 17).addScaledVector(D, -4).addScaledVector(UP, 4 + (_a.y - c.k0.y) * 0.8);
      sh.look.copy(_a);
      sh.fov = 50;
      return;
    }
    if (u < 1.87) {
      // Наверху: сальто вперёд над ним, замах молотом, кулак набирает свет
      const k = smoothstep(1.0, 1.45, u);
      hc.lerp(_a.copy(c.kc).addScaledVector(UP, lerp(10, 3.4, smoothstep(1.0, 1.5, u))).addScaledVector(D, -1.3), 1 - Math.exp(-12 * rdt));
      this.hero(hc);
      if (u < 1.45) {
        P.blow.kind = 'upper';
        P.blow.f = 2.4;
        blowQuat(P.poseQ, D, k * Math.PI * 2);
      } else {
        if (once('coil')) { P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'hammer' }; I.fx.play('preHit', { gain: 0.7 }); }
        P.blow.f = u < 1.75 ? smoothstep(1.45, 1.75, u) : 1 + (u - 1.75) / 0.12;
        aimBlow(P.poseQ, _b.copy(D).addScaledVector(DOWN, 1.4).normalize(), P.blow, rdt, 20);
      }
      P.chargeFx = smoothstep(1.4, 1.8, u);
      // Сверху из-за его спины: внизу он, под ним — весь город
      sh.pos.copy(hc).addScaledVector(UP, 2.5).addScaledVector(D, -7).addScaledVector(S, 3);
      sh.look.lerpVectors(hc, c.kc, 0.6).addScaledVector(UP, -2.5);
      sh.fov = 50;
      return;
    }
    if (once('hammer')) {
      // Молот сверху: его вбивает вниз
      P.chargeFx = 0;
      const pt = _a.copy(c.kc).addScaledVector(UP, 0.4).clone();
      I.fx.chainHit(pt, DOWN.clone(), 6, true, kin);
      I.fx.play('sonicBoom', { gain: 0.9, rate: 0.85 });
      this.damage(DMG.meteor, pt, DOWN);
      if (!this.c) return;
      c.vel.copy(DOWN).multiplyScalar(650).addScaledVector(D, 60);
      c.prev.copy(c.kc);
      c.gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y);
      c.g = new THREE.Vector3(c.kc.x, c.gy, c.kc.z);
      c.high = c.kc.y - c.gy > 500 || spaceK(c.kc.y) > 0;
      this.fireTrail.clear();
      this.fireTrail.life = 0.9;
      this.fireTrail.width = 2.4;
      I.fx.play('meteor', { gain: 0.6, rate: 1.3 });
    }
    if (P.blow) P.blow.f = Math.min(2.6, P.blow.f + rdt * 1.2);
    // ---- падение и удар о землю
    if (c.land < 0) {
      c.kc.addScaledVector(c.vel, rdt);
      if (c.kc.y < 700) I.chain.ram(c.prev, c.kc, 650);
      // Огненный след и искры: он падает метеором
      for (let i = 1; i <= 4; i++) this.fireTrail.add(_b.lerpVectors(c.prev, c.kc, i / 4), (1 - i / 4) * rdt);
      W.sparks.burst(c.kc, 4, { size: [0.4, 1.4], speed: 14, life: [0.3, 0.8], color: 0xff9a40 });
      c.prev.copy(c.kc);
      c.spin += rdt * 4;
      blowQuat(kin.poseQ, UP, -0.3 - c.spin * 0.2);
      const gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y);
      if (!c.high && c.kc.y <= gy + 1.3) {
        c.kc.y = gy + 1.3;
        c.g.set(c.kc.x, gy, c.kc.z);
        c.land = u;
        this.meteorImpact(c.g);
      }
      this.syncKin();
      if (c.high) {
        // Высоко над землёй или в космосе: его уносит вниз, дальше обычный полёт
        sh.pos.copy(hc).addScaledVector(UP, 3).addScaledVector(D, -4).addScaledVector(S, 2);
        sh.look.copy(c.kc);
        sh.fov = 50;
        if (u > 2.5) this.finish(DOWN.clone(), 650);
        return;
      }
      // Внизу, у земли, широко, взгляд чуть вверх: сверху в улицу падает огненный метеор
      // Дома между камерой и воронкой: камера поднимается, пока не увидит место падения
      if (!c.gcam) c.gcam = this.clearView(c.g.clone().addScaledVector(D, -110).addScaledVector(S, 70).addScaledVector(UP, 55), c.g.clone().addScaledVector(UP, 10), 20);
      sh.pos.copy(c.gcam);
      sh.look.copy(c.g).addScaledVector(UP, 30);
      sh.fov = 52;
      this.hero(hc.addScaledVector(DOWN, rdt * 4));
      return;
    }
    // ---- лежит в воронке; герой спускается к краю
    this.lieDown(u - c.land, rdt, 11, 8);
    // Первую секунду — тот же общий план сверху: удар, кольцо, обломки; вблизи кадр закрыли бы летящие куски
    if (c.gcam && u - c.land < 1.1) {
      sh.pos.copy(c.gcam);
      sh.look.copy(c.g).addScaledVector(UP, 8);
      sh.fov = 52;
    }
    if (u - c.land > 2.2) this.finish(null, 0);
  }

  // Лежит в воронке c.g; герой спускается к краю на высоту h, отступив на back метров
  lieDown(v, rdt, back, h) {
    const I = this.inv, P = I.player, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    I.timeScale = v < 0.55 ? 0.3 : 1;
    c.kc.copy(c.g).addScaledVector(UP, 1.3);
    this.syncKin();
    blowQuat(kin.poseQ, UP, 0);
    kin.downK = 1;
    kin.knock = 0;
    const hc = this.heroC(_c);
    hc.lerp(_a.copy(c.g).addScaledVector(UP, h).addScaledVector(D, -back), 1 - Math.exp(-2.2 * rdt));
    this.hero(hc);
    blowQuat(_q, _b.subVectors(c.g, hc).setY(0).normalize(), 0.15);
    P.poseQ.slerp(_q, 1 - Math.exp(-5 * rdt));
    if (P.blow) { P.blow.f = Math.min(3, P.blow.f + rdt * 1.5); if (P.blow.f >= 3) P.blow = null; }
    sh.pos.copy(c.g).addScaledVector(D, -30).addScaledVector(S, 18).addScaledVector(UP, 9);
    sh.look.lerpVectors(c.g, hc, smoothstep(0.3, 1.3, v) * 0.6).addScaledVector(UP, 1.5);
    sh.fov = 52;
  }

  meteorImpact(g) {
    const I = this.inv, W = I.world, kin = this.c.kin;
    kin.crashFX(g.clone(), 1);
    W.effects.crater(g.clone(), 42);
    W.city.damageRadius(_a.copy(g).addScaledVector(UP, 3).clone(), 58, 2600, 100);
    W.effects.shockwave(_a.copy(g).addScaledVector(UP, 1).clone(), { type: 'ring', radius: 260, life: 1.6, opacity: 0.9 });
    W.effects.shockwave(_a.clone(), { type: 'sphere', radius: 42, life: 0.6, opacity: 0.5, color: 0xffb070 });
    W.dust.burst(_a, 60, { size: [10, 28], speed: 90, life: [2, 6], flat: true });
    W.dust.burst(_a, 18, { size: [12, 28], speed: 20, life: [3, 7], rise: 6, color: 0x7a7266, alpha: 0.6 });
    W.fire.explosion(g, 2.5);
    W.sparks.burst(g, 70, { size: [0.4, 1.6], speed: 70, life: [0.3, 1.1], color: 0xffb060 });
    W.debris.explode(g, 50, 130);
    W.effects.flash(g, 100);
    W.effects.impactFX(1, g, 0.4, 16);
    W.impact?.(g, 110, 60);
    I.fx.launchFrags(g, 4);
    I.fx.play('slam', { gain: 1.4 });
    I.fx.play('bigBoom', { gain: 1.4, rate: 0.68 });
    I.fx.play('shipQuake', { gain: 1.1, rate: 1.1 });
    W.audio?.crumble(1, 'concrete', g.clone());
    I.fx.crashZoom(12, 0.4);
    I.theme.duck(1);
    I.theme.stinger();
  }

  // ---------------------------------------------------------------- 2 + ЛКМ: Шквал
  flurry(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('start')) {
      c.kc.copy(kin.c);
      c.k0.copy(kin.c);
      c.i = -1;
      P.blow = { side: 'R', f: 0.3, k: 1, pitch: 0, kind: 'straight' };
      I.fx.play('preHit', { gain: 0.6, rate: 1.2 });
      I.theme.duck(0.7);
    }
    const hc = this.heroC(_c);
    // ---- удар в корпус: его складывает пополам, и время почти встаёт
    if (u < F_T[0] - 0.12) {
      I.timeScale = u < F_OPEN ? 0.7 : 0.08;
      hc.copy(c.k0).addScaledVector(D, -2.1);
      this.hero(hc);
      P.blow.f = u < F_OPEN ? lerp(0.3, 2, smoothstep(0, F_OPEN, u)) : Math.min(2.4, 2 + (u - F_OPEN) * 3);
      aimBlow(P.poseQ, D, P.blow, rdt, 26);
      P.lockDir.copy(D);
      if (u >= F_OPEN && once('open')) {
        const pt = _a.copy(c.kc).addScaledVector(D, -0.45).clone();
        W.sparks.burst(pt, 30, { size: [0.25, 1.0], speed: 30, life: [0.1, 0.4], color: 0xffdcae, dir: D.clone() });
        W.effects.impactFX(0.9, pt, 0.2, 10);
        I.fx.play('chain0', { gain: 0.9, rate: 0.9 });
        I.fx.play('bigBoom', { gain: 0.5, rate: 1.2 });
        reelHit(kin.reel, 1.3, 0);
        kin.knock = 0.6;
        blowQuat(kin.poseQ, _b.copy(D).negate(), 0.55);
        I.theme.duck(1);
      }
      sh.pos.copy(hc).addScaledVector(D, -3.2).addScaledVector(S, 1.5).addScaledVector(UP, 0.3);
      sh.look.copy(c.kc);
      sh.fov = 40;
      return;
    }
    // ---- десять ударов со всех сторон, всё чаще; камера обходит их по кругу
    if (u < F_SPIN) {
      I.timeScale = 0.08;
      let i = 0;
      while (i < FLURRY.length - 1 && u >= F_T[i + 1] - 0.12) i++;
      if (i > c.i) {
        c.i = i;
        const F = FLURRY[i];
        this.ghostNow();
        _a.copy(D).negate().multiplyScalar(Math.cos(F.a)).addScaledVector(S, Math.sin(F.a)).multiplyScalar(F.kind === 'hammer' ? 1.1 : 1.9);
        hc.copy(c.kc).add(_a).addScaledVector(UP, F.h);
        this.hero(hc);
        P.blow = { side: i % 2 ? 'L' : 'R', f: 0.55, k: 1, pitch: 0, kind: F.kind };
        _b.subVectors(c.kc, hc).normalize();
        blowQuat(P.poseQ, _b.y > 0.7 || _b.y < -0.7 ? D : _b, 0);
        I.fx.play('swing', { gain: 0.5, rate: 1.2 + i * 0.03 });
        c.hit = false;
      }
      const b = P.blow, t0 = F_T[c.i];
      const dirK = _b.subVectors(c.kc, hc).normalize();
      b.f = u < t0 ? lerp(0.55, 1.9, smoothstep(t0 - 0.12, t0, u)) : Math.min(2.4, 1.9 + (u - t0) * 4);
      aimBlow(P.poseQ, dirK, b, rdt, 30);
      P.lockDir.copy(dirK);
      if (u >= t0 && !c.hit) {
        c.hit = true;
        const pt = _d.copy(c.kc).addScaledVector(dirK, -0.45).clone();
        // Без волн и колец: во времени, которое почти стоит, они повисли бы на весь кадр
        W.sparks.burst(pt, 26, { size: [0.25, 1.0], speed: 30, life: [0.1, 0.4], color: 0xffdcae, dir: dirK.clone() });
        W.effects.impactFX(0.7, pt, 0.12, 6);
        I.fx.play(`chain${c.i % 3}`, { gain: 0.8, rate: 1 + c.i * 0.04 });
        I.theme.duck(0.7);
        reelHit(kin.reel, 1.05, c.i % 3);
        c.kc.addScaledVector(dirK, 0.22);
        this.syncKin();
        blowQuat(_q, _e.copy(dirK).negate(), -0.35);
        kin.poseQ.slerp(_q, 0.45);
      }
      const ang = c.side * (0.4 + u * 2.3);
      sh.pos.copy(c.kc).addScaledVector(D, -Math.cos(ang) * 7.5).addScaledVector(S, Math.sin(ang) * 7.5 * c.side).addScaledVector(UP, 1.3 + 0.7 * Math.sin(u * 1.7));
      sh.look.copy(c.kc);
      sh.fov = 42;
      return;
    }
    // ---- раскрутка: схватил, три оборота всё быстрее
    if (u < F_THROW) {
      I.timeScale = 1;
      if (once('grab')) {
        c.pivot = c.kc.clone().addScaledVector(D, -2.4);
        c.half = 0;
        P.blow = { side: 'R', f: 2, k: 1, pitch: 0, kind: 'straight' };
        I.fx.play('clash', { gain: 0.6 });
        kin.knock = 1;
      }
      const k = (u - F_SPIN) / F_SPIN_T, phi = Math.PI * 6 * k * k;
      const rad = _b.copy(D).multiplyScalar(Math.cos(phi)).addScaledVector(S, Math.sin(phi) * c.side);
      hc.copy(c.pivot);
      this.hero(hc);
      // Цель на вытянутой руке, за шею: голова у кулака, ноги наружу; чем быстрее, тем выше уходят
      const a = Math.atan2(rad.z, rad.x);
      whirlPose(hc, a, 2.4, 0.3 * k * 0.4, c.kc, kin.poseQ, _q, P);
      this.syncKin();
      P.poseQ.copy(_q);
      P.lockDir.copy(rad);
      // Свист на каждом полуобороте, всё выше
      const half = Math.floor(phi / Math.PI);
      if (half > c.half) { c.half = half; I.fx.play('whirl', { gain: 0.45 + 0.3 * k, rate: 0.8 + 0.9 * k }); }
      const gy = W.city.groundHeightAt(hc.x, hc.z, hc.y);
      if (hc.y - gy < 14 && Math.random() < 0.5) {
        _a.set(hc.x + Math.cos(phi) * 6, gy + 0.3, hc.z + Math.sin(phi) * 6);
        W.dust.burst(_a, 2, { size: [1.5, 4], speed: 10 + 14 * k, life: [0.5, 1.2], flat: true });
      }
      const oa = -c.side * k * 0.8;
      sh.pos.copy(c.pivot).addScaledVector(UP, 7).addScaledVector(D, -6 * Math.cos(oa)).addScaledVector(S, 5 + 4 * Math.sin(oa));
      sh.look.copy(c.pivot);
      sh.fov = 56;
      return;
    }
    // ---- бросок вверх; герой исчезает и уже ждёт на пути
    if (u < F_CATCH) {
      if (once('throw')) {
        c.vel.copy(D).multiplyScalar(80).addScaledVector(UP, 130);
        c.tv = c.vel.clone().normalize();
        c.meet = c.kc.clone().addScaledVector(c.vel, F_CATCH - F_THROW);
        I.fx.play('sonicBoom', { gain: 0.8, rate: 1.1 });
        I.fx.airRing(c.kc, c.tv, 20, 0.5, 0.4);
        c.throwCam = c.pivot.clone().addScaledVector(S, -26).addScaledVector(UP, 2);
      }
      c.prev.copy(c.kc);
      c.kc.addScaledVector(c.vel, rdt);
      if (c.kc.y < 700) I.chain.ram(c.prev, c.kc, c.vel.length());
      c.spin += rdt * 5;
      blowQuat(kin.poseQ, _b.copy(D).negate(), -0.6 - c.spin);
      this.syncKin();
      const v = u - F_THROW;
      if (v > 0.25) {
        if (once('vanish')) { this.ghostNow(); I.fx.play('flyby', { gain: 0.6 }); P.blow = { side: 'L', f: 0.3, k: 1, pitch: 0, kind: 'shoulder' }; }
        hc.copy(c.meet).addScaledVector(c.tv, 1.6);
        this.hero(hc);
        P.blow.f = lerp(0.3, 1, smoothstep(0.25, 0.6, v));
        blowQuat(_q, _b.copy(c.tv).negate().setY(0).normalize(), 0.2);
        P.poseQ.slerp(_q, 1 - Math.exp(-14 * rdt));
      } else {
        P.blow.f = Math.min(2.5, P.blow.f + rdt * 2);
      }
      sh.pos.copy(c.throwCam);
      sh.look.lerpVectors(c.kc, c.meet, smoothstep(0, 0.6, v) * 0.6);
      sh.fov = 50;
      return;
    }
    // ---- встретил плечом: он встаёт в воздухе как вкопанный
    if (u < F_COIL) {
      if (once('catch')) {
        const pt = _a.lerpVectors(c.kc, c.meet, 0.5).clone();
        c.kc.copy(c.meet);
        this.syncKin();
        W.effects.flash(pt, 70);
        W.effects.impactFX(1, pt, 0.3, 14);
        W.sparks.burst(pt, 60, { size: [0.3, 1.3], speed: 50, life: [0.2, 0.7], color: 0xffdcae });
        I.fx.airRing(pt, c.tv, 40, 0.35, 0.45, 0xffe2c4);
        I.fx.play('collide', { gain: 1 });
        I.fx.play('sonicBoom', { gain: 0.9, rate: 0.9 });
        reelHit(kin.reel, 1.4, 1);
        I.fx.crashZoom(10, 0.25);
      }
      I.timeScale = 0.6;
      P.blow.f = Math.min(2.4, P.blow.f + rdt * 4);
      blowQuat(kin.poseQ, _b.copy(c.tv).negate().setY(0).normalize(), 0.7);
      sh.pos.copy(c.meet).addScaledVector(S, 9).addScaledVector(UP, 1.5).addScaledVector(D, -2);
      sh.look.copy(c.meet);
      sh.fov = 46;
      return;
    }
    // ---- последний: над ним и сзади, кулак набирает силу, время почти встало; удар вниз
    const D2 = c.D2 || (c.D2 = D.clone().addScaledVector(DOWN, 0.55).normalize());
    if (u < F_FIN) {
      I.timeScale = 0.05;
      if (once('front')) {
        c.hc = _a.copy(c.kc).addScaledVector(D2, -2.7).clone();
        P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'film' };
        I.fx.play('preHit', { gain: 0.9 });
        I.theme.duck(1);
        this.ghostNow();
      }
      const b = P.blow, k = smoothstep(F_COIL, F_FIN, u);
      b.f = u < F_FIN - 0.1 ? smoothstep(F_COIL, F_FIN - 0.1, u) : 1 + (u - F_FIN + 0.1) / 0.1;
      hc.copy(c.hc).addScaledVector(D2, 1.3 * smoothstep(F_FIN - 0.1, F_FIN, u));
      this.hero(hc);
      aimBlow(P.poseQ, D2, b, rdt, 20);
      P.lockDir.copy(D2);
      P.chargeFx = smoothstep(F_COIL, F_FIN - 0.15, u);
      sh.pos.copy(c.hc).addScaledVector(D2, -3).addScaledVector(S, 1.4).addScaledVector(UP, 0.8);
      sh.look.copy(c.kc);
      sh.fov = lerp(38, 31, k);
      return;
    }
    if (once('final')) {
      I.timeScale = 1;
      P.chargeFx = 0;
      const pt = _a.copy(c.kc).addScaledVector(D2, -0.4).clone();
      I.fx.chainHit(pt, D2.clone(), 6, true, kin);
      I.fx.play('sonicBoom', { gain: 1, rate: 0.85 });
      I.fx.play('smash', { gain: 0.9 });
      I.theme.stinger();
      this.damage(DMG.flurry, pt, D2);
      if (!this.c) return;
      c.vel.copy(D2).multiplyScalar(480);
      c.prev.copy(kin.pos);
      c.fly = u;
      kin.knock = 1;
      // Где он врежется в землю: туда вторая камера
      c.crash = c.kc.clone();
      for (let i = 0; i < 400; i++) {
        c.crash.addScaledVector(D2, 4);
        if (c.crash.y <= W.city.groundHeightAt(c.crash.x, c.crash.z, c.crash.y + 2)) break;
      }
    }
    const v = u - c.fly;
    this.flyAway(v, rdt, 480, 0.12, 22);
    if (v < 0.45) {
      sh.pos.copy(hc).addScaledVector(D2, -4).addScaledVector(S, 1.2).addScaledVector(UP, 1);
      sh.look.copy(hc).addScaledVector(D2, 40);
      sh.fov = 46;
    } else {
      // С земли: он врезается в квартал и пашет улицу
      sh.pos.copy(c.crash).addScaledVector(S, 34).addScaledVector(D, -16).addScaledVector(UP, 9);
      sh.look.lerp(c.kc, 1 - Math.exp(-10 * rdt));
      sh.fov = 50;
    }
    if (v > 1.3) this.finish(D.clone(), c.vel.length());
  }

  // ---------------------------------------------------------------- 3 + ЛКМ: Юпитер
  jupiter(t, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot, ST = this.streak;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('start')) {
      c.kc.copy(kin.c);
      c.k0.copy(kin.c);
      _a.subVectors(this.heroC(_b), c.kc);
      c.phi = Math.atan2(_a.dot(S), _a.dot(D));
      c.wt = 0;
      c.dust = 0;
      c.junk = 0;
      this.showFunnel(c.kc);
      ST.clear();
      ST.setColor(...BLUE);
      ST.width = 3;
      c.tp = null;
      I.fx.play('rush');
      I.theme.duck(0.6);
      // Путь: мимо Луны к Юпитеру и по прямой от Юпитера обратно в него
      const J = ALL_BODIES.find((b) => b.id === 'jupiter'), M = ALL_BODIES.find((b) => b.id === 'moon');
      c.e = new THREE.Vector3().subVectors(c.kc, J.c).normalize();
      c.jp = J.c.clone().addScaledVector(c.e, J.r * 2.2);
      c.jside = new THREE.Vector3().crossVectors(c.e, UP).normalize();
      c.jup = new THREE.Vector3().crossVectors(c.jside, c.e).normalize();
      c.eFlat = c.e.clone().setY(0).normalize();
      c.sFlat = new THREE.Vector3().crossVectors(c.eFlat, UP).normalize();
      c.mDir = new THREE.Vector3().subVectors(J.c, M.c).normalize();
      c.mUp = UP.clone().addScaledVector(c.mDir, -UP.dot(c.mDir)).normalize();
      c.mW = new THREE.Vector3().crossVectors(c.mDir, c.mUp).normalize();
      c.mF = M.c.clone().addScaledVector(c.mUp, M.r + 2600);
      c.mc = M.c.clone();
      c.p2 = c.kc.clone().addScaledVector(c.e, -60000);
      c.p3 = c.kc.clone().addScaledVector(c.e, -3000);
    }
    const hc = this.heroC(_c);
    if (this.beacon) this.beacon.visible = false;
    // ---- вихрь: герой кружит всё быстрее; круги шлейфа ложатся спиралью — встаёт воронка света, в ней пыль и обломки
    if (t < V_END) {
      I.timeScale = 1;
      const ramp = smoothstep(0, 3.6, t), big = smoothstep(1.4, 4.2, t);
      const omega = 3 + 80 * ramp * ramp, phi0 = c.phi;
      c.phi += omega * rdt;
      c.kc.copy(c.k0).addScaledVector(UP, 5 * smoothstep(0, 2.8, t));
      kin.guardK = t < 1.4 ? 0.8 : 0;
      kin.knock = t < 1.4 ? 0 : 0.4;
      blowQuat(kin.poseQ, _b.copy(D).negate().applyAxisAngle(UP, c.phi * 0.05 * ramp), -0.15 * ramp, Math.sin(t * 3) * 0.2 * ramp);
      this.syncKin();
      const R = lerp(9, 6.5, ramp);
      const at = (phi, out) => out.copy(c.kc).addScaledVector(D, Math.cos(phi) * R).addScaledVector(S, Math.sin(phi) * R)
        .addScaledVector(UP, (Math.sin(phi * 0.13) * 3.2 + 1) * ramp);
      // За кадр герой проходит до полутора оборотов: шлейф досчитываем по дуге, иначе вместо круга ломаная
      ST.life = lerp(0.12, 0.42, ramp);
      const m = Math.min(28, Math.max(1, Math.ceil((c.phi - phi0) / 0.18)));
      for (let j = 1; j <= m; j++) ST.add(at(phi0 + (c.phi - phi0) * j / m, _e), (1 - j / m) * rdt);
      at(c.phi, hc);
      this.hero(hc);
      const tan = _d.copy(S).multiplyScalar(Math.cos(c.phi)).addScaledVector(D, -Math.sin(c.phi));
      P.vel.copy(tan).multiplyScalar(omega * R);
      blowQuat(P.poseQ, tan, 1.1);
      if (omega > 8 && omega < 40) this.ghost(rdt, 0.04);
      this.funnelK = smoothstep(0.3, 1.6, t);
      this.funnelSpin = 4 + omega * 0.25;
      this.funnelGlow = ramp;
      // Воронка растёт: вширь почти вдвое, ввысь — в два с половиной раза
      this.funnelSX = lerp(1, 1.9, big);
      this.funnelSY = lerp(1, 2.6, big);
      this.funnel.position.copy(c.kc);
      this.funnel.visible = true;
      // Свист всё чаще и выше, под ним нарастает гул
      c.wt -= rdt;
      if (c.wt <= 0) { c.wt = lerp(0.35, 0.06, ramp); I.fx.play('whirl', { gain: 0.3 + 0.45 * ramp, rate: 0.7 + 1.3 * ramp }); }
      if (t > 1.2 && once('roar')) I.fx.play('rush', { gain: 1.1, rate: 0.6 });
      // Пыль по стенке воронки на разной высоте и по земле у основания
      const gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y);
      c.dust -= rdt;
      if (c.dust <= 0 && t > 0.5) {
        c.dust = 0.035;
        for (let i = 0; i < 2 + Math.round(2 * big); i++) {
          const a = Math.random() * Math.PI * 2, y = Math.random() * (42 + 70 * big) - 6, r = (9 + Math.max(0, y) * 0.3 + Math.random() * 3) * this.funnelSX;
          _b.set(c.kc.x + Math.cos(a) * r, Math.max(gy + 0.5, c.kc.y + y), c.kc.z + Math.sin(a) * r);
          _e.set(-Math.sin(a), 0.45, Math.cos(a));
          W.dust.burst(_b, 1, { size: [3, 9], speed: 18 + 30 * ramp, life: [0.6, 1.4], color: 0x9c9080, alpha: 0.55, dir: _e.clone() });
        }
        if (c.kc.y - gy < 70) {
          const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 22;
          _b.set(c.kc.x + Math.cos(a) * r, gy + 0.5, c.kc.z + Math.sin(a) * r);
          _e.set(-Math.sin(a), 0.3, Math.cos(a));
          W.dust.burst(_b, 2, { size: [3, 8], speed: 14 + 24 * ramp, life: [0.8, 1.8], color: 0xa89a88, dir: _e.clone() });
        }
      }
      // Обломки с земли срывает и уносит по спирали
      c.junk -= rdt;
      if (t > 0.9 && c.kc.y - gy < 70 && c.junk <= 0) {
        c.junk = lerp(0.05, 0.02, big);
        const a = Math.random() * Math.PI * 2, r = 12 + Math.random() * 16, v = 20 + 30 * ramp;
        W.debris.spawn(c.kc.x + Math.cos(a) * r, gy + 0.6, c.kc.z + Math.sin(a) * r, 0.4 + Math.random(), 0.3 + Math.random() * 0.5, 0.4 + Math.random(),
          -Math.sin(a) * v - Math.cos(a) * 5, 18 + 26 * ramp, Math.cos(a) * v - Math.sin(a) * 5, 0x6a6058, 0);
      }
      if (t > 1.8 && once('blast')) W.impact?.(c.kc, 50, 16);
      // Вихрь бьёт по кварталу толчками: машины и люди летят, стёкла лопаются, ближние дома рушатся
      c.pulse = (c.pulse ?? 1.4) - rdt;
      if (t > 1.4 && c.pulse <= 0) {
        c.pulse = lerp(0.6, 0.32, ramp);
        _b.set(c.kc.x, gy + 0.5, c.kc.z);
        W.impact?.(_b, 40 + 80 * big, 8 + 16 * big);
        W.effects.shockwave(_b.clone(), { type: 'ring', radius: 60 + 140 * big, life: 1.1, opacity: 0.5, color: 0xc8d8f0 });
        let n = 0;
        for (const s of W.city.sphereQuery(c.kc, 70 + 130 * big, I.fx.hits)) { W.city.shatterWindows(s, c.kc, UP); if (++n > 10) break; }
        c.pn = (c.pn || 0) + 1;
        if (c.pn % 3 === 0 && c.kc.y - gy < 90) W.city.damageRadius(_b.clone().addScaledVector(UP, 10), 30 + 40 * big, 900, 40);
        I.fx.play('rush', { gain: 0.5 + 0.6 * big, rate: 0.5 + 0.2 * Math.random() });
      }
      if (t < 1.2) {
        // Низко и широко: вокруг него закручивается свет
        sh.pos.copy(c.k0).addScaledVector(D, -34).addScaledVector(S, 12).addScaledVector(UP, -3);
        sh.look.copy(c.kc).addScaledVector(UP, 3);
        sh.fov = 50;
      } else if (t < 2.3) {
        const ang = c.side * (t - 1.2) * 0.55;
        sh.pos.copy(c.kc).addScaledVector(D, -Math.cos(ang) * 32).addScaledVector(S, Math.sin(ang) * 32).addScaledVector(UP, 7);
        sh.look.copy(c.kc).addScaledVector(UP, 2);
        sh.fov = 44;
      } else if (t < 3.45) {
        // Издалека снизу: над кварталом встаёт столб вихря выше домов, вокруг летит город
        // Над крышами: внизу квартал, из него встаёт вихрь
        if (!c.farV) c.farV = this.clearView(c.k0.clone().addScaledVector(D, -190).addScaledVector(S, -80 * c.side).setY(Math.max(gy + 150, c.k0.y - 30)), c.kc.clone().addScaledVector(UP, 30), 60);
        const k = smoothstep(2.3, 3.45, t);
        sh.pos.copy(c.farV).addScaledVector(D, 35 * k);
        sh.look.copy(c.kc).addScaledVector(UP, 20 + 25 * k);
        sh.fov = 62;
      } else {
        // Внутри воронки, у его ног: кольцо света носится вокруг камеры, наверху горло воронки
        sh.pos.copy(c.kc).addScaledVector(D, -4.2).addScaledVector(S, 1.6).addScaledVector(UP, -2.6);
        sh.look.copy(c.kc).addScaledVector(UP, 9).addScaledVector(D, 2);
        sh.fov = 72;
      }
      return;
    }
    // ---- срывается вверх: хлопок, кольцо, воронка рассыпается; сверху над городом он летит прямо в камеру
    if (t < UP_END) {
      if (once('break')) {
        c.up0 = hc.clone();
        c.tp = hc.clone();
        ST.life = 1;
        ST.width = 1.6;
        this.funnelK = 0;
        P.blow = { side: 'R', f: 2, k: 1, pitch: 0, kind: 'upper' };
        I.fx.play('sonicBoom', { gain: 1.2, rate: 0.85 });
        I.fx.play('rush');
        I.fx.airRing(c.kc, UP, 70, 0.8, 0.55);
        W.effects.shockwave(hc.clone(), { type: 'sphere', radius: 30, life: 0.5, opacity: 0.5, color: 0xa8d0ff });
        W.effects.flash(hc, 80);
        this.ghostNow();
      }
      const s = t - V_END;
      hc.copy(c.up0).addScaledVector(UP, 40 * (Math.exp(6.5 * s) - 1));
      // Пробивает облака: по небу расходится кольцо
      if (hc.y - c.k0.y > 1700 && once('cloud')) {
        W.effects.shockwave(new THREE.Vector3(hc.x, c.k0.y + 1700, hc.z), { type: 'disc', dir: UP.clone(), radius: 1100, life: 1.6, opacity: 0.75, color: 0xffffff });
        I.fx.play('sonicBoom', { gain: 1, rate: 0.6 });
      }
      this.trail(hc, 6);
      this.hero(hc);
      P.vel.set(0, 260 * Math.exp(6.5 * s), 0);
      blowQuat(_q, D, 0);
      P.poseQ.slerp(_q, 1 - Math.exp(-12 * rdt));
      this.dizzy(t, rdt);
      if (t < UP1) {
        // Снизу, от него: герой уходит в небо синей чертой
        sh.pos.copy(c.kc).addScaledVector(D, -8).addScaledVector(S, 4).addScaledVector(UP, -1);
        sh.look.lerp(hc, 1 - Math.exp(-10 * rdt));
        sh.fov = 50;
      } else {
        if (once('upcam')) {
          c.upCam = c.k0.clone().addScaledVector(UP, 2600).addScaledVector(D, 45).addScaledVector(S, 30);
          sh.look.copy(c.k0);
          I.fx.play('flyby', { gain: 1, rate: 0.75 });
        }
        sh.pos.copy(c.upCam);
        sh.look.lerp(hc, 1 - Math.exp(-12 * rdt));
        sh.fov = 55;
      }
      return;
    }
    // ---- с орбиты: внизу изгиб Земли, от города вверх уходит синяя черта — к Луне
    if (t < ORBIT_END) {
      if (once('orbit')) {
        ST.clear();
        c.tp = null;
        c.oDir = new THREE.Vector3().subVectors(c.mc, c.k0).normalize();
        const side = new THREE.Vector3().crossVectors(c.oDir, UP);
        if (side.lengthSq() < 0.01) side.set(1, 0, 0);
        side.normalize();
        // Камера высоко впереди на его пути, смотрит назад на Землю: черта поднимается от города прямо к нам
        // и проносится мимо. Камера выше 100 км (ниже шар Земли не рисуется), а черта ближе 60 км от неё:
        // дальше дальней плоскости основной камеры шлейф не рисуется
        c.oCam = c.k0.clone().addScaledVector(c.oDir, 150000).addScaledVector(side, 7000 * c.side);
        c.o0 = c.k0.clone().addScaledVector(c.oDir, 100000);
        sh.look.copy(c.k0);
        ST.life = 1.4;
        ST.width = 2.6;
        I.fx.play('flyby', { gain: 0.8, rate: 0.45 });
      }
      const k = (t - UP_END) / (ORBIT_END - UP_END);
      hc.lerpVectors(c.o0, _a.copy(c.k0).addScaledVector(c.oDir, 230000), k * k);
      this.trail(hc, 12);
      this.hero(hc);
      P.vel.copy(c.oDir).multiplyScalar(20000);
      blowQuat(_q, c.oDir, 0.9);
      P.poseQ.slerp(_q, 1 - Math.exp(-10 * rdt));
      this.dizzy(t, rdt);
      sh.pos.copy(c.oCam);
      sh.look.lerp(_a.lerpVectors(c.k0, hc, 0.45), 1 - Math.exp(-4 * rdt));
      sh.fov = 50;
      return;
    }
    // ---- мимо Луны: из-за края Луны вылетает синяя черта и уходит к Юпитеру
    if (t < MOON_END) {
      if (once('moon')) {
        ST.clear();
        c.tp = null;
        ST.life = 1.4;
        ST.width = 3;
        c.mCam = c.mF.clone().addScaledVector(c.mDir, 900).addScaledVector(c.mW, 45).addScaledVector(c.mUp, 18);
        sh.look.copy(c.mF).addScaledVector(c.mDir, -4000).addScaledVector(c.mUp, -2000);
        P.blow = { side: 'R', f: 1.95, k: 1, pitch: 0, kind: 'straight' };
      }
      const k = (t - UP_END) / (MOON_END - UP_END);
      hc.copy(c.mF).addScaledVector(c.mDir, lerp(-6000, 6000, k));
      this.trail(hc, 10);
      this.hero(hc);
      P.vel.copy(c.mDir).multiplyScalar(14000);
      blowQuat(_q, c.mDir, 0.9);
      P.poseQ.copy(_q);
      this.dizzy(t, rdt);
      if (k > 0.5 && once('mpass')) I.fx.play('flyby', { gain: 1.2, rate: 0.6 });
      // Взгляд опущен к Луне: её край занимает низ кадра, над ним проносится черта
      sh.pos.copy(c.mCam);
      if (k < 0.56) _a.copy(c.mF).addScaledVector(c.mDir, -4000);
      else _a.copy(hc);
      _a.addScaledVector(c.mUp, -0.5 * _a.distanceTo(c.mCam));
      sh.look.lerp(_a, 1 - Math.exp(-7 * rdt));
      sh.fov = 55;
      return;
    }
    // ---- к Юпитеру: камера ждёт у самой планеты. Из звёзд летит синяя точка, проносится мимо камеры,
    // взгляд срывается за ней — и герой встаёт как вкопанный на фоне Юпитера во весь кадр
    if (t < CRUISE_END) {
      if (once('cruise')) {
        c.cr0 = hc.clone();
        c.crD = new THREE.Vector3().subVectors(c.jp, c.cr0).normalize();
        c.crCam = c.jp.clone().addScaledVector(c.crD, -150).addScaledVector(c.jside, 16).addScaledVector(c.jup, 5);
        sh.look.copy(c.cr0);
        ST.life = 1.6;
        ST.width = 3;
      }
      const k = (t - MOON_END) / (CRUISE_END - MOON_END), x = Math.min(1, k / 0.8);
      hc.lerpVectors(c.cr0, c.jp, 1 - Math.pow(1 - x, 4));
      this.trail(hc, 10);
      this.hero(hc);
      P.vel.copy(c.crD).multiplyScalar(x < 1 ? 20000 * (1 - x) + 60 : 0);
      blowQuat(_q, c.crD, x < 1 ? 0.9 : 0.15);
      P.poseQ.slerp(_q, 1 - Math.exp(-(x < 1 ? 14 : 5) * rdt));
      this.dizzy(t, rdt);
      if (hc.distanceTo(c.crCam) < 600 && once('pass')) {
        I.fx.play('flyby', { gain: 1.4, rate: 0.6 });
        I.fx.play('sonicBoom', { gain: 0.9, rate: 0.75 });
      }
      if (x >= 1 && once('arrive')) {
        // Тормоз: хлопок впереди него, кольцо расходится к планете (не на камеру)
        W.effects.flash(hc, 140);
        W.effects.shockwave(hc.clone().addScaledVector(c.crD, 6), { type: 'sphere', radius: 9, life: 0.45, opacity: 0.45, color: 0xb8d8ff });
        W.effects.shockwave(hc.clone().addScaledVector(c.crD, 14), { type: 'disc', dir: c.crD.clone(), radius: 60, life: 0.9, opacity: 0.6, color: 0xb8d8ff });
        I.fx.play('brake', { gain: 1 }) || I.fx.play('sonicBoom', { gain: 0.7, rate: 0.7 });
        this.ghostNow();
      }
      // После тормоза камера подъезжает к нему вплотную
      const dk = smoothstep(0.84, 1, k);
      _a.copy(c.jp).addScaledVector(c.e, 13).addScaledVector(c.jside, 4.5).addScaledVector(c.jup, 1.5);
      sh.pos.lerpVectors(c.crCam, _a, dk);
      this.beaconTick(hc, sh.pos);
      sh.look.lerp(hc, 1 - Math.exp(-16 * rdt));
      sh.fov = lerp(48, 55, dk);
      return;
    }
    // ---- у Юпитера: разворачивается к Земле и набирает силу
    if (t < JB_END) {
      if (once('jup')) {
        P.poseQ.copy(blowQuat(_q, _b.copy(c.e).negate(), 0));
        P.blow = null;
        ST.life = 0.6;
      }
      I.timeScale = 1;
      hc.copy(c.jp);
      c.tp = hc.clone();
      this.hero(hc);
      this.dizzy(t, rdt);
      blowQuat(_q, c.e, 0);
      P.poseQ.slerp(_q, 1 - Math.exp(-3 * rdt));
      const coil = JA_END - 0.6;
      if (t > coil && once('coil')) { P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'film' }; I.fx.play('preHit', { gain: 0.8, rate: 0.8 }); }
      if (P.blow) P.blow.f = smoothstep(coil, J_GO - 0.2, t) * 0.98;
      P.chargeFx = smoothstep(coil - 0.1, J_GO - 0.3, t);
      if (t > coil && t < J_GO) {
        c.jw = (c.jw || 0) - rdt;
        if (c.jw <= 0) {
          c.jw = 0.22;
          W.effects.shockwave(hc.clone().addScaledVector(c.e, -40), { type: 'disc', dir: c.e.clone(), radius: 120 + 260 * smoothstep(coil, J_GO, t), life: 0.6, opacity: 0.35, color: 0x9cc4ff });
        }
      }
      if (t > J_GO && once('go')) {
        W.effects.flash(hc, 120);
        I.fx.airRing(hc, c.e, 30, 0.4, 0.5, 0xb8d8ff);
        W.effects.shockwave(hc.clone().addScaledVector(c.e, -60), { type: 'disc', dir: c.e.clone(), radius: 700, life: 1.2, opacity: 0.7, color: 0xd0e4ff });
        I.fx.play('sonicBoom', { gain: 1, rate: 0.8 });
        I.fx.play('rush', { gain: 1.2 });
        this.ghostNow();
      }
      if (t < JA_END) {
        // Герой на фоне Юпитера: камера со стороны Земли
        sh.pos.copy(hc).addScaledVector(c.e, 13).addScaledVector(c.jside, 4.5).addScaledVector(c.jup, 1.5);
        sh.look.copy(hc);
        sh.fov = 55;
      } else {
        // Через плечо — туда, где Земля
        const k = smoothstep(JA_END, JB_END, t);
        sh.pos.copy(hc).addScaledVector(c.e, -3.2 + k * 0.8).addScaledVector(c.jside, 1).addScaledVector(c.jup, 0.5);
        sh.look.copy(hc).addScaledVector(c.e, 1000);
        sh.fov = 45;
      }
      return;
    }
    // ---- обратно: через всю систему к Земле
    if (t < R1_END) {
      if (once('back')) {
        P.blow.f = 1.95;
        ST.life = 1.2;
        c.bCam = c.jp.clone().addScaledVector(c.e, 36).addScaledVector(c.jside, 9).addScaledVector(c.jup, 2.5);
        sh.look.copy(c.jp);
      }
      const s = t - JB_END;
      P.chargeFx = 1;
      blowQuat(_q, c.e, 0);
      P.poseQ.slerp(_q, 1 - Math.exp(-10 * rdt));
      this.dizzy(t, rdt);
      if (s < 0.45) {
        // Юпитер за его спиной, он срывается прямо в камеру и проносится мимо
        hc.copy(c.jp).addScaledVector(c.e, 5 * (Math.exp(9 * s) - 1));
        this.trail(hc, 8);
        this.hero(hc);
        P.vel.copy(c.e).multiplyScalar(3e4);
        if (s > 0.18 && once('bpass')) I.fx.play('flyby', { gain: 1.5, rate: 0.55 });
        sh.pos.copy(c.bCam);
        sh.look.lerp(hc, 1 - Math.exp(-(s < 0.2 ? 4 : 14) * rdt));
        sh.fov = 52;
        return;
      }
      // У Земли: камера смотрит на планету, из-за спины вырывается черта и уходит вниз, к городу
      if (once('earth')) {
        ST.clear();
        c.tp = null;
        c.rCam = c.kc.clone().addScaledVector(c.e, -320000).addScaledVector(c.jside, 26000 * c.side).addScaledVector(c.jup, 9000);
        c.r0 = c.kc.clone().addScaledVector(c.e, -450000);
        sh.look.copy(c.kc);
      }
      const k = (s - 0.45) / (R1_END - JB_END - 0.45);
      hc.lerpVectors(c.r0, c.p2, k);
      this.trail(hc, 10);
      this.hero(hc);
      P.vel.copy(c.e).multiplyScalar(3e5);
      if (k > 0.3 && once('epass0')) I.fx.play('flyby', { gain: 1.1, rate: 0.5 });
      sh.pos.copy(c.rCam);
      this.beaconTick(hc, sh.pos);
      sh.look.lerp(_a.lerpVectors(c.kc, hc, 0.35), 1 - Math.exp(-6 * rdt));
      sh.fov = 45;
      return;
    }
    // ---- вход в атмосферу: огненный шар растёт в небе, проносится мимо камеры к городу
    if (t < ENTRY_END) {
      if (once('entry')) {
        ST.clear();
        c.tp = null;
        ST.life = 1.2;
        ST.width = 2.2;
        // Синий след остаётся, вокруг него — огненный хвост
        this.fireTrail.clear();
        this.fireTrail.life = 1.1;
        this.fireTrail.width = 5;
        c.ftp = null;
        c.eCam = new THREE.Vector3().lerpVectors(c.p2, c.p3, 0.82).addScaledVector(c.jside, 260).addScaledVector(c.jup, -60);
        sh.look.copy(c.p2);
        I.fx.play('meteor', { gain: 0.8, rate: 1.2 });
      }
      const k = (t - R1_END) / (ENTRY_END - R1_END);
      hc.lerpVectors(c.p2, c.p3, k);
      this.trail(hc, 10);
      this.fire(hc, 6);
      this.hero(hc);
      P.vel.copy(c.e).multiplyScalar(80000);
      blowQuat(_q, c.e, 0);
      P.poseQ.slerp(_q, 1 - Math.exp(-10 * rdt));
      this.plasmaK = smoothstep(0, 0.25, k);
      if (k > 0.78 && once('epass')) I.fx.play('flyby', { gain: 1.3, rate: 0.5 });
      this.dizzy(t, rdt);
      sh.pos.copy(c.eCam);
      sh.look.lerp(hc, 1 - Math.exp(-9 * rdt));
      sh.fov = 50;
      return;
    }
    // ---- сверху в него: с земли видно, как с неба падает огонь
    if (t < R2_END) {
      if (once('dive')) {
        // За его спиной и чуть ниже: он на переднем плане, свет падает на него с неба
        c.diveCam = c.kc.clone().addScaledVector(c.eFlat, 9).addScaledVector(c.sFlat, 3.5).addScaledVector(UP, -1);
        c.tp = c.p3.clone();
        I.fx.play('flyby', { gain: 1, rate: 0.7 });
      }
      const k = (t - ENTRY_END) / (R2_END - ENTRY_END);
      hc.lerpVectors(c.p3, _a.copy(c.kc).addScaledVector(c.e, -1.4), k);
      this.trail(hc, 8);
      this.fire(hc, 6);
      this.hero(hc);
      P.vel.copy(c.e).multiplyScalar(11000);
      this.ghost(rdt, 0.02);
      W.effects.flash(hc, 40 * k);
      this.plasmaK = 1 - 0.6 * k;
      blowQuat(kin.poseQ, _b.copy(c.eFlat).negate(), -0.4);
      this.syncKin();
      sh.pos.copy(c.diveCam);
      sh.look.lerpVectors(c.kc, hc, 0.4 - 0.25 * k);
      sh.fov = 60;
      return;
    }
    if (once('hit')) {
      P.chargeFx = 0;
      this.plasmaK = 0;
      const pt = _a.copy(c.kc).addScaledVector(c.e, -0.4).clone();
      P.absorb?.release(P.model.fistWorldPos('R', new THREE.Vector3()), c.e, 1);
      I.fx.chainHit(pt, c.e.clone(), 6, true, kin);
      I.fx.play('sonicBoom', { gain: 1.3, rate: 0.6 });
      I.fx.play('bigBoom', { gain: 1.5, rate: 0.55 });
      W.effects.flash(pt, 180);
      W.effects.shockwave(pt.clone(), { type: 'sphere', radius: 70, life: 0.6, opacity: 0.7, color: 0xffd8b0 });
      I.fx.airRing(pt, c.e, 90, 0.7, 0.6);
      reelHit(kin.reel, 1.5, 0);
      this.damage(DMG.jupiter, pt, c.e);
      if (!this.c) return;
      c.hitT = t;
      c.vel.copy(c.e).multiplyScalar(1400);
      c.prev.copy(c.kc);
      kin.knock = 1;
      // Куда его вобьёт: там будет яма. Нет земли рядом (космос) — просто уносит
      c.gEst = null;
      if (spaceK(c.kc.y) <= 0) {
        _b.copy(c.kc);
        for (let i = 0; i < 600; i++) {
          _b.addScaledVector(c.e, 5);
          if (_b.y <= W.city.groundHeightAt(_b.x, _b.z, _b.y + 2)) { c.gEst = _b.clone(); break; }
        }
      }
      if (c.gEst) {
        c.farCam = this.clearView(c.gEst.clone().addScaledVector(c.sFlat, 170).addScaledVector(c.eFlat, -40).addScaledVector(UP, 60), c.gEst, 115);
        c.wideCam = c.gEst.clone().addScaledVector(c.eFlat, -700).addScaledVector(c.sFlat, 260).addScaledVector(UP, 430);
      }
    }
    const v = t - c.hitT;
    // ---- стоп-кадр: кулак в нём, всё висит
    if (v < 0.35) {
      I.timeScale = 0.03;
      sh.pos.copy(c.diveCam);
      sh.look.copy(c.kc);
      sh.fov = 40;
      return;
    }
    if (!c.gEst) {
      // Удар в космосе или слишком высоко: его просто уносит
      I.timeScale = 1;
      this.flyAway(v - 0.35, rdt, 1400, 0, 0);
      sh.pos.copy(hc).addScaledVector(c.e, -4).addScaledVector(c.sFlat, 1.4).addScaledVector(UP, 0.6);
      sh.look.copy(c.kc);
      sh.fov = 46;
      if (v > 1.4) this.finish(c.e.clone(), 1400);
      return;
    }
    // ---- его вбивает в землю
    if (c.land < 0) {
      I.timeScale = 1;
      c.prev.copy(c.kc);
      c.kc.addScaledVector(c.vel, rdt);
      if (c.kc.y < 700) I.chain.ram(c.prev, c.kc, 1400);
      c.spin += rdt * 4;
      blowQuat(kin.poseQ, _b.copy(c.eFlat).negate(), -0.6 - c.spin * 0.3);
      const gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y + 2);
      if (c.kc.y <= gy + 1.3 || c.kc.distanceTo(c.gEst) < 8) {
        c.g = new THREE.Vector3(c.kc.x, gy, c.kc.z);
        c.land = t;
        this.bigImpact(c.g);
      }
      this.syncKin();
      hc.copy(c.kc).addScaledVector(c.e, -6);
      this.hero(hc);
      sh.pos.copy(c.farCam);
      sh.look.copy(c.gEst).addScaledVector(UP, 10);
      sh.fov = 50;
      return;
    }
    // ---- яма: земля дрожит, бегут трещины, по городу расходится волна
    const w = t - c.land;
    this.quake(w, rdt);
    c.kc.copy(c.g).addScaledVector(UP, 1.3 - PIT_D);
    this.syncKin();
    blowQuat(kin.poseQ, UP, 0);
    kin.downK = 1;
    if (P.blow) { P.blow.f = Math.min(3, P.blow.f + rdt); if (P.blow.f >= 3) P.blow = null; }
    if (w < 1.6) {
      I.timeScale = w < 0.5 ? 0.3 : 1;
      hc.lerp(_a.copy(c.g).addScaledVector(UP, 16).addScaledVector(c.eFlat, -4), 1 - Math.exp(-3 * rdt));
      this.hero(hc);
      blowQuat(_q, c.eFlat, 0.2);
      P.poseQ.slerp(_q, 1 - Math.exp(-4 * rdt));
      // Дрожь земли: камеру трясёт этим ударом, быстро стихает
      const amp = 1.6 * Math.exp(-1.8 * w);
      sh.pos.copy(c.farCam).add(_b.set(Math.sin(w * 63), Math.sin(w * 71 + 1), Math.sin(w * 57 + 2)).multiplyScalar(amp));
      sh.look.copy(c.g).addScaledVector(UP, 4);
      sh.roll = Math.sin(w * 41) * 0.012 * amp;
      sh.fov = 50;
      return;
    }
    if (w < 3.4) {
      // Высоко и широко: от ямы по кварталам уходит кольцо пыли, вокруг дрожит весь центр
      const k = smoothstep(1.6, 3.4, w);
      hc.lerp(_a.copy(c.g).addScaledVector(UP, 6).addScaledVector(c.eFlat, -5), 1 - Math.exp(-1.5 * rdt));
      this.hero(hc);
      const amp = 0.8 * Math.exp(-0.9 * (w - 1.6));
      sh.pos.copy(c.wideCam).addScaledVector(c.eFlat, 160 * k).addScaledVector(UP, -60 * k)
        .add(_b.set(Math.sin(w * 37), Math.sin(w * 43 + 1), 0).multiplyScalar(amp));
      sh.look.copy(c.g).addScaledVector(c.eFlat, 60);
      sh.fov = 50;
      return;
    }
    // Ближе: край ямы, он лежит на дне, герой над ним
    const k = smoothstep(3.4, 5.4, w);
    I.timeScale = 1;
    hc.lerp(_a.copy(c.g).addScaledVector(UP, 6).addScaledVector(c.eFlat, -5), 1 - Math.exp(-1.5 * rdt));
    this.hero(hc);
    // Сверху над пылью: видно дно ямы, вал и трещины
    sh.pos.copy(c.g).addScaledVector(c.eFlat, -lerp(95, 70, k)).addScaledVector(c.sFlat, lerp(40, 30, k)).addScaledVector(UP, lerp(78, 58, k));
    sh.look.lerpVectors(c.kc, hc, 0.3);
    sh.fov = 48;
    if (w > 5.4) this.finish(null, 0);
  }

  // Пока героя нет, цель висит над городом и приходит в себя
  dizzy(t, rdt) {
    const c = this.c, kin = c.kin;
    c.kc.copy(c.k0).addScaledVector(UP, 4 + Math.sin(t * 1.3) * 0.4);
    kin.knock = 0.4;
    kin.guardK = 0;
    blowQuat(kin.poseQ, _e.copy(c.dir).negate(), 0.25 + Math.sin(t * 2.1) * 0.08, Math.sin(t * 0.9) * 0.3);
    this.syncKin();
  }

  // Удар с Юпитера пришёл в землю
  bigImpact(g) {
    const I = this.inv, W = I.world, kin = this.c.kin;
    kin.crashFX(g.clone(), 1);
    // Как падение с орбиты, только пыль светлее и реже: тёмный столб закрыл бы яму и его на дне
    W.city.damageRadius(_a.copy(g).addScaledVector(UP, 10).clone(), 150, 3000, 140);
    W.impact?.(g, 480, 80);
    // Пятна гари — за валом: в саму яму они не ложатся (их видно поверх выреза)
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random(), r = PIT_R * 1.9 + Math.random() * 40;
      W.effects.crater(_a.set(g.x + Math.cos(a) * r, g.y, g.z + Math.sin(a) * r).clone(), 22 + Math.random() * 14);
    }
    _b.copy(g).addScaledVector(UP, 1);
    W.effects.shockwave(_b.clone(), { type: 'ring', radius: 900, life: 3.4, opacity: 1 });
    W.effects.shockwave(_b.clone().addScaledVector(UP, 20), { type: 'sphere', radius: 260, life: 1.4, opacity: 0.45, color: 0xffe0c0 });
    W.effects.shockwave(_b.clone(), { type: 'ring', radius: 300, life: 1.8, opacity: 0.9, color: 0xffd0a0 });
    W.effects.shockwave(_b.clone(), { type: 'sphere', radius: 150, life: 1, opacity: 0.8, color: 0xffb070 });
    W.effects.shockwave(_b.clone().addScaledVector(UP, 40), { type: 'sphere', radius: 620, life: 2.2, opacity: 0.3, color: 0xfff0e0 });
    W.effects.shockwave(_b.clone(), { type: 'ring', radius: 1600, life: 4.5, opacity: 0.7, color: 0xd8ccb8 });
    // Огненный шар над ямой (без столба пыли: он закрыл бы яму)
    W.fire.explosion(_b.clone().addScaledVector(UP, 25), 6);
    W.dust.burst(_b, 110, { size: [20, 60], speed: 210, life: [4, 9], flat: true, color: 0xa69b8c, alpha: 0.35 });
    W.dust.burst(_b, 16, { size: [30, 80], speed: 24, rise: 18, life: [6, 11], color: 0x8a8174, alpha: 0.3, plume: true });
    W.fire.explosion(g, 5);
    W.debris.explode(g, 66, 100);
    W.sparks.burst(g, 120, { size: [0.5, 2], speed: 110, life: [0.3, 1.4], color: 0xffc080 });
    W.effects.flash(g, 160);
    W.effects.impactFX(1, g, 0.95, 30);
    let n = 0;
    for (const s of W.city.sphereQuery(g, 440, I.fx.hits)) { W.city.shatterWindows(s, g, UP); if (++n > 70) break; }
    I.fx.smokeAt(g.clone(), 1.2);
    I.fx.launchFrags(g, 8);
    I.fx.play('meteor', { gain: 1 });
    I.theme.duck(1);
    I.theme.stinger();
    I.fx.crashZoom(18, 0.8);
    I.fx.cineFor(5);
    I.fx.play('shipQuake', { gain: 2.2, rate: 0.85 });
    I.fx.play('bigBoom', { gain: 1.4, rate: 0.5 });
    I.fx.play('shipCrash', { gain: 1.6, rate: 0.9 });
    W.audio?.boom(1.6, g.clone());
    W.audio?.duckMusic(0.6, 0.6);
    this.makeScar(g, PIT_R);
    this.c.q = { ring: 0, jump: 0 };
  }

  // Земля дрожит после удара: кольца пыли уходят всё дальше, вокруг подпрыгивают обломки, трещины растут
  quake(w, rdt) {
    const I = this.inv, W = I.world, c = this.c, g = c.g, Q = c.q;
    const scar = this.scars[this.scars.length - 1];
    if (scar) {
      scar.cracks.material.uniforms.uGrow.value = 320 * (1 - Math.exp(-2.2 * w));
      scar.cracks.material.uniforms.uGlow.value = Math.exp(-0.45 * w);
      scar.rim.scale.set(1, smoothstep(0, 0.3, w), 1);
      scar.glow.material.opacity = 0.85 * Math.max(Math.exp(-0.45 * w), 0.12);
    }
    const RINGS = [0.12, 0.3, 0.55, 0.85, 1.3, 1.9];
    while (Q.ring < RINGS.length && w >= RINGS[Q.ring]) {
      const R = 200 + Q.ring * 120;
      W.effects.shockwave(_a.copy(g).addScaledVector(UP, 1.5).clone(), { type: 'ring', radius: R, life: 1.8, opacity: 0.55, color: 0xc8b8a0 });
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2, r = R * (0.4 + Math.random() * 0.45);
        _b.set(g.x + Math.cos(a) * r, 0, g.z + Math.sin(a) * r);
        _b.y = W.city.groundHeightAt(_b.x, _b.z, g.y + 20) + 0.5;
        W.dust.burst(_b, 3, { size: [12, 30], speed: 24, life: [1.8, 4], flat: true, color: 0x8a8174, alpha: 0.6 });
      }
      Q.ring++;
    }
    Q.jump -= rdt;
    if (w < 2.4 && Q.jump <= 0) {
      Q.jump = 0.08;
      const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * (180 + 160 * Math.min(1, w));
      _b.set(g.x + Math.cos(a) * r, 0, g.z + Math.sin(a) * r);
      _b.y = W.city.groundHeightAt(_b.x, _b.z, g.y + 20) + 0.3;
      W.debris.explode(_b, 6, 26);
      W.dust.burst(_b, 3, { size: [3, 8], speed: 10, life: [0.8, 1.8], flat: true });
    }
  }

  // ---------------------------------------------------------------- 4 + ЛКМ: Таран
  butt(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, D = c.dir, S = c.s, sh = this.shot;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('start')) {
      c.kc.copy(kin.c);
      c.k0.copy(kin.c);
      c.st = 0;
      // Старт на земле в двухстах метрах: герой уже там, на низком старте
      const gk = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y);
      c.jd = Math.max(18, (c.kc.y - gk) * 0.9 + 14);   // откуда прыжок
      // Генерал высоко: прыжок дальше разбега, и герой бежал бы назад спиной. Тогда старт отодвигается
      c.rd =Math.max(RUN_D, c.jd + RUN_D * 0.8);
      c.s0 = c.kc.clone().addScaledVector(D, -c.rd);
      c.s0.y = W.city.groundHeightAt(c.s0.x, c.s0.z, gk + 40) + 1;
      c.cp = c.kc.clone().addScaledVector(D, -BUTT_GAP).addScaledVector(UP, BUTT_UP);  // где он в касании: зад вплотную к груди цели
      c.prevH = c.s0.clone();
      this.hero(c.s0);
      P.grounded = true;
      P.buttK = 0;
      I.fx.play('preHit', { gain: 0.7, rate: 0.7 });
      // Генерал оборачивается к нему
      blowQuat(kin.poseQ, _a.copy(D).negate(), 0);
      this.syncKin();
    }
    // Время сцены: в прыжке оно замедляется, в касании почти встаёт
    if (c.st < RUN_T + JUMP_T) {
      const slow = c.st < RUN_T ? 1 : lerp(1, 0.18, smoothstep(RUN_T, RUN_T + JUMP_T * 0.8, c.st));
      I.timeScale = slow;
      c.st += rdt * slow;
    }
    const st = c.st, hc = this.heroC(_c);
    // ---- разгон по городу сквозь дома
    if (st < RUN_T) {
      const k = st / RUN_T, dist = (c.rd - c.jd) * Math.pow(k, 1.6);
      hc.copy(c.s0).addScaledVector(D, dist);
      hc.y = W.city.groundHeightAt(hc.x, hc.z, hc.y + 1) + 1;
      this.hero(hc);
      const sp = (c.rd - c.jd) * 1.6 * Math.pow(k, 0.6) / RUN_T;
      P.grounded = true;
      P.vel.copy(D).multiplyScalar(sp);
      if (sp > 40) I.chain.ram(c.prevH, hc, sp);
      c.prevH.copy(hc);
      blowQuat(_q, D, 0.12 + 0.2 * k);
      P.poseQ.slerp(_q, 1 - Math.exp(-12 * rdt));
      P.lockDir.copy(D);
      if (sp > 120 && once('boom')) { I.fx.play('sonicBoom', { gain: 0.7, rate: 1.1 }); I.fx.airRing(hc, D, 14, 0.5, 0.35); }
      if (st < 0.8) {
        sh.pos.copy(hc).addScaledVector(S, 5).addScaledVector(D, 1.5).addScaledVector(UP, 0.2);
        sh.look.copy(hc).addScaledVector(D, 6);
        sh.fov = 55;
      } else {
        // Спереди: он несётся прямо на камеру, за ним рушатся дома
        sh.pos.copy(hc).addScaledVector(D, lerp(14, 9, smoothstep(0.8, RUN_T, st))).addScaledVector(S, -2).addScaledVector(UP, 1.2);
        sh.look.copy(hc);
        sh.fov = 50;
      }
      return;
    }
    // ---- прыжок: в воздухе разворачивается спиной и выставляет зад
    if (st < RUN_T + JUMP_T) {
      if (once('jump')) {
        c.j0 = hc.clone();
        P.grounded = false;
        I.fx.play('rush', { gain: 0.8 });
        W.dust.burst(_a.copy(hc).addScaledVector(UP, -1), 12, { size: [2, 6], speed: 16, life: [0.6, 1.4], flat: true });
      }
      const k = (st - RUN_T) / JUMP_T;
      hc.lerpVectors(c.j0, c.cp, k).addScaledVector(UP, Math.sin(Math.PI * k) * 6);
      this.hero(hc);
      P.grounded = false;
      P.buttK = smoothstep(0.1, 0.75, k);
      blowQuat(P.poseQ, D, 0, Math.PI * smoothstep(0.05, 0.8, k));
      // Встречный поток задирает плащ на спину: зад открыт камере
      P.vel.copy(D).multiplyScalar(70).addScaledVector(DOWN, 50);
      _a.lerpVectors(c.j0, c.cp, 0.5);
      sh.pos.copy(_a).addScaledVector(S, 18).addScaledVector(UP, 3);
      sh.look.lerpVectors(_a, c.kc, 0.5);
      sh.fov = 45;
      return;
    }
    // ---- касание: время почти стоит, камера медленно обходит их сбоку
    if (once('contact')) {
      c.ct = u;
      c.cc = c.kc.clone().addScaledVector(D, -0.2).addScaledVector(UP, BUTT_UP);
      P.buttK = 1;
      // Вспышка и волна небольшие: сам удар должен быть виден
      W.effects.impactFX(0.8, c.cc, 0.1, 16);
      W.effects.flash(c.cc, 40);
      W.effects.shockwave(c.cc.clone().addScaledVector(UP, 0.4), { type: 'disc', dir: D.clone(), radius: 9, life: 0.6, opacity: 0.25, color: 0xffe2c4 });
      W.sparks.burst(c.cc, 50, { size: [0.3, 1.2], speed: 26, life: [0.3, 1.0], color: 0xffdcae, dir: D.clone() });
      I.fx.play('slam', { gain: 1.3, rate: 0.6 });
      I.fx.play('bigBoom', { gain: 1.2, rate: 0.55 });
      I.fx.play('clash', { gain: 0.8, rate: 0.7 });
      I.fx.crashZoom(10, 0.6);
      I.theme.duck(1);
      reelHit(kin.reel, 1.5, 0);
      kin.knock = 1;
    }
    const v = u - c.ct;
    if (v < HOLD_T) {
      I.timeScale = 0.03;
      // Зад вдавливается в него, его складывает, лицо перекошено
      const k = smoothstep(0, HOLD_T, v);
      c.kc.copy(c.k0).addScaledVector(D, 0.35 * k);
      blowQuat(kin.poseQ, _a.copy(D).negate(), -0.25 - 0.35 * k);
      this.syncKin();
      // Зад идёт за грудью: его откидывает назад, и герой дожимает следом
      hc.copy(c.cp).addScaledVector(D, 0.55 * k);
      this.hero(hc);
      blowQuat(P.poseQ, D, 0, Math.PI);
      P.vel.copy(D).multiplyScalar(70).addScaledVector(DOWN, 50);
      const ang = c.side * lerp(0.35, -0.35, k);
      sh.pos.copy(c.cc).addScaledVector(S, Math.cos(ang) * lerp(4.6, 3.4, k) * c.side).addScaledVector(D, Math.sin(ang) * 3.6).addScaledVector(UP, lerp(0.3, 0.6, k));
      sh.look.copy(c.cc).addScaledVector(UP, -0.1);
      sh.fov = lerp(40, 32, k);
      return;
    }
    if (once('release')) {
      I.timeScale = 1;
      c.vel.copy(D).multiplyScalar(520).addScaledVector(UP, 30);
      c.prev.copy(kin.pos);
      c.fly = u;
      this.damage(DMG.butt, c.cc, D);
      if (!this.c) return;
      I.fx.chainRelease(c.kc.clone(), D.clone(), 6, true, kin);
      I.fx.play('sonicBoom', { gain: 1.1, rate: 0.85 });
      I.fx.play('smash', { gain: 0.9 });
      I.theme.stinger();
      c.hvy = 0;
      c.tail = hc.clone().addScaledVector(D, -6).addScaledVector(UP, 1).addScaledVector(S, 1.4);
    }
    const f = u - c.fly;
    this.flyAway(f, rdt, 520, 0);
    // Герой падает на ноги, выпрямляется и смотрит вслед
    c.hvy -= 20 * rdt;
    hc.y += c.hvy * rdt;
    const gy = W.city.groundHeightAt(hc.x, hc.z, hc.y + 1) + 1;
    if (hc.y <= gy) { hc.y = gy; c.hvy = 0; P.grounded = true; }
    this.hero(hc);
    P.buttK = Math.max(0, 1 - f * 2.5);
    blowQuat(_q, D, 0);
    P.poseQ.slerp(_q, 1 - Math.exp(-5 * rdt));
    sh.pos.copy(c.tail);
    sh.look.lerp(c.kc, 1 - Math.exp(-6 * rdt));
    sh.fov = 50;
    if (f > 1.5) this.finish(D.clone(), 520);
  }

  // ---------------------------------------------------------------- 5 + ЛКМ: Пинбол
  // Следующий дом: высотка в PIN_NEAR–PIN_FAR от точки; после первого — с поворотом на 45–127°, не по той же прямой и не назад
  pickTower(from, prev, used, tall = PIN_TALL) {
    const city = this.inv.world.city, tops = new Map();
    for (const s of city.sphereQuery(from, PIN_FAR, this.towerQ || (this.towerQ = []))) {
      if (!s.alive || s.type !== 'building' || used.has(s.b)) continue;
      const t = tops.get(s.b), top = s.y0 + s.h, r = Math.max(s.w, s.d) / 2;
      if (!t) tops.set(s.b, { b: s.b, x: s.x, z: s.z, r, top });
      else { if (top > t.top) t.top = top; if (r > t.r) t.r = r; }
    }
    let best = null, bestS = -Infinity;
    for (const t of tops.values()) {
      const dx = t.x - from.x, dz = t.z - from.z, d = Math.hypot(dx, dz);
      if (d < PIN_NEAR || d > PIN_FAR || t.r > 45) continue;
      t.ground = city.groundHeightAt(t.x, t.z, -1e9);
      if (t.top - t.ground < tall) continue;
      const cos = prev ? (dx * prev.x + dz * prev.z) / (d * Math.max(1e-4, Math.hypot(prev.x, prev.z))) : 0;
      if (prev && (cos > 0.7 || cos < -0.6)) continue;
      const sc = Math.min(t.top - t.ground, 220) * 0.55 - Math.abs(d - 220) * 0.2 + (prev ? (1 - Math.abs(cos)) * 40 : 0) + Math.random() * 15;
      if (sc > bestS) { bestS = sc; best = t; }
    }
    return best;
  }

  // Весь путь заранее: от точки удара сквозь дом, за домом — следующий удар. w — где он вылетит из стены
  planPinball(from) {
    const legs = [], used = new Set(), city = this.inv.world.city;
    let a = from.clone(), prev = null;
    for (let i = 0; i < PIN_LEGS; i++) {
      const t = this.pickTower(a, prev, used) || this.pickTower(a, prev, used, PIN_LOW);
      if (!t) break;
      used.add(t.b);
      // Сквозь верхние этажи: над крышами низких домов, их стены не закрывают кадр
      const lo = t.ground + Math.max(24, (t.top - t.ground) * PIN_FLOOR), hi = Math.max(lo, t.top - 8);
      const p = new THREE.Vector3(t.x, clamp(Math.max(a.y, lo + (hi - lo) * 0.35) + (Math.random() - 0.4) * 20, lo, hi), t.z);
      const dir = p.clone().sub(a).normalize();
      const e = p.clone().addScaledVector(dir, t.r + 18);
      e.y = Math.max(e.y, city.groundHeightAt(e.x, e.z, -1e9) + 24);
      // Где стена выхода: первая точка вне дома от его середины по ходу
      let wd = t.r * 0.8;
      for (let d = 0; d < t.r * 1.6; d += 2) if (!city.isInside(_a.copy(p).addScaledVector(dir, d))) { wd = Math.max(0, d - 1); break; }
      legs.push({ a: a.clone(), p, e, dir, t, w: p.clone().addScaledVector(dir, wd), len: a.distanceTo(e) });
      prev = dir;
      a = e;
    }
    return legs;
  }

  pinball(u, rdt) {
    const I = this.inv, P = I.player, W = I.world, c = this.c, kin = c.kin, sh = this.shot, ST = this.streak, XT = this.xTrail;
    const once = (k) => (c.cue[k] ? false : (c.cue[k] = true));
    if (once('start')) {
      c.legs = this.pinPlan || this.planPinball(kin.c);
      this.pinPlan = null;
      if (!c.legs.length) { this.abort(); return; }
      c.kc.copy(kin.c);
      c.k0.copy(kin.c);
      c.leg = -1;            // ещё не ударил
      c.legT = 0;
      c.stop = 0;
      c.slowT = 0;
      c.ph = 'aim';
      c.hs = this.heroC(new THREE.Vector3());
      ST.clear();
      ST.setColor(...BLUE);
      ST.width = 1.4;
      ST.life = 1.0;
      c.tp = null;
      // За ним рыжая черта: путь сквозь дома читается, даже когда его самого закрыла стена
      XT.clear();
      XT.width = 1.3;
      XT.life = 1.4;
      c.xtp = null;
      I.theme.duck(0.4);
    }
    const hc = this.heroC(_c), L = c.legs;
    this.trail(hc, 4);
    if (!c.xtp) c.xtp = c.kc.clone();
    for (let i = 1; i <= 4; i++) XT.add(_e.lerpVectors(c.xtp, c.kc, i / 4), (1 - i / 4) * rdt);
    c.xtp.copy(c.kc);
    // Хит-стоп: всё висит, камера вплотную к удару
    if (c.stop > 0) {
      c.stop -= rdt;
      I.timeScale = 0.05;
      return;
    }
    // Вылет из стены — в замедлении
    c.slowT -= rdt;
    const slow = c.slowT > 0 ? PIN_SLOW : 1, dt = rdt * slow;
    I.timeScale = slow;
    // Где герой встаёт перед ударом i: за целью, по ту сторону от следующего полёта
    const standAt = (i, out) => out.copy(L[i].a).addScaledVector(L[i].dir, -PIN_GAP).addScaledVector(UP, -0.1);
    // ---- замах первого удара: герой заходит за цель
    if (c.ph === 'aim') {
      const k = smoothstep(0, 0.4, u);
      hc.lerpVectors(c.hs, standAt(0, _a), k);
      this.hero(hc);
      if (once('coil0')) { P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: PIN_KINDS[0] }; I.fx.play('preHit', { gain: 0.7, rate: 0.9 }); }
      P.blow.f = k * 0.98;
      aimBlow(P.poseQ, L[0].dir, P.blow, rdt, 14);
      blowQuat(kin.poseQ, _a.copy(L[0].dir).negate(), 0);
      this.syncKin();
      _b.crossVectors(L[0].dir, UP).normalize();
      sh.pos.copy(hc).addScaledVector(L[0].dir, -3.5).addScaledVector(_b, 1.4 * c.side).addScaledVector(UP, 0.8);
      sh.look.copy(c.kc);
      sh.fov = 48;
      if (u >= 0.4) this.pinHit(0);
      return;
    }
    // ---- полёт сквозь дом: цель кувыркается, герой облетает дом и ждёт её с той стороны
    if (c.ph === 'fly') {
      const g = L[c.leg], T = c.legDur;
      c.legT += dt;
      const k = Math.min(1, c.legT / T);
      c.prev.copy(c.kc);
      c.kc.lerpVectors(g.a, g.e, k);
      // Внутри ли — до тарана: таран сносит ту секцию, где он сейчас
      const inside = W.city.isInside(c.kc);
      I.chain.ram(c.prev, c.kc, PIN_V);
      if (inside && !c.wasIn) {
        c.wasIn = true;
        if (once('in' + c.leg)) {
          I.fx.play('smash', { gain: 1.1 });
          W.dust.burst(c.kc, 16, { size: [3, 9], speed: 30, life: [1, 2.6], dir: _a.copy(g.dir).negate() });
        }
      } else if (!inside && c.wasIn) {
        c.wasIn = false;
        // Замедление — один раз за полёт, на выходе из главного дома (между секциями он тоже выходит на миг)
        if (k > 0.35 && once('burst' + c.leg)) this.pinBurst(g);
      }
      c.spin += dt * 7;
      blowQuat(kin.poseQ, _a.copy(g.dir).negate(), -0.5 - c.spin);
      this.syncKin();
      c.smoke = (c.smoke || 0) - dt;
      if (c.smoke <= 0) {
        c.smoke = 0.04;
        W.dust.burst(c.kc, 2, { size: [2, 5], speed: 2, life: [1.2, 2.4], color: 0x3a3430, rise: 2 });
        W.sparks.burst(c.kc, 3, { size: [0.3, 0.9], speed: 8, life: [0.3, 0.8], color: 0xff8a50 });
      }
      // Герой — по дуге мимо дома (с той стороны, куда ему дальше), к точке следующего удара
      const last = c.leg === L.length - 1;
      if (!c.hTo) {
        c.hFrom = hc.clone();
        c.hTo = last
          ? g.e.clone().addScaledVector(g.dir, 2.2).addScaledVector(UP, -0.8)
          : standAt(c.leg + 1, new THREE.Vector3());
        const side = _b.crossVectors(g.dir, UP).normalize();
        const sgn = Math.sign(_d.subVectors(c.hTo, g.p).dot(side)) || c.side;
        c.hQ = g.p.clone().addScaledVector(side, sgn * (g.t.r + 40)).addScaledVector(UP, 12);
      }
      const hk = Math.min(1, c.legT / (T * 0.8)), he = hk * hk * (3 - 2 * hk), m = 1 - he;
      hc.set(0, 0, 0).addScaledVector(c.hFrom, m * m).addScaledVector(c.hQ, 2 * m * he).addScaledVector(c.hTo, he * he);
      this.hero(hc);
      this.ghost(rdt, 0.05);
      const nd = last ? UP : L[c.leg + 1].dir;
      if (hk < 1) {
        // Летит: лицом по ходу
        _a.set(0, 0, 0).addScaledVector(c.hFrom, -2 * m).addScaledVector(c.hQ, 2 * (m - he)).addScaledVector(c.hTo, 2 * he);
        if (_a.lengthSq() > 1e-6) { blowQuat(_q, _a.normalize(), 0.8); P.poseQ.slerp(_q, 1 - Math.exp(-14 * rdt)); }
      } else {
        // Ждёт и замахивается: цель вылетает из стены прямо на него
        if (once('coil' + c.leg)) {
          const kind = last ? 'upper' : PIN_KINDS[(c.leg + 1) % PIN_KINDS.length];
          P.blow = { side: (c.leg + 1) % 2 ? 'L' : 'R', f: 0, k: 1, pitch: 0, kind };
          I.fx.play('preHit', { gain: 0.5, rate: 1 });
        }
        P.blow.f = Math.min(0.98, (c.legT - T * 0.8) / (T * 0.2));
        aimBlow(P.poseQ, nd, P.blow, rdt, 14);
      }
      this.pinShot(g, hc, rdt);
      if (k >= 1) {
        if (last) this.pinUp();
        else if (c.leg + 1 === PIN_COUNTER && !c.countered) this.pinCounter();
        else this.pinHit(c.leg + 1);
      }
      return;
    }
    // ---- он успел собраться и бьёт навстречу: герой ныряет под руку — и снизу в челюсть
    if (c.ph === 'counter') {
      c.cT += rdt;
      const t = c.cT, g = L[c.leg + 1];
      I.timeScale = 0.35;
      _a.subVectors(hc, c.kc).setY(0);
      if (_a.lengthSq() < 1e-4) _a.copy(g.dir).negate();
      const toH = _a.normalize();
      if (kin.blow) {
        kin.blow.f = Math.min(3, t / 0.5 * 3);
        aimBlow(kin.poseQ, toH, kin.blow, rdt, 16);
        if (kin.blow.f >= 3) kin.blow = null;
      }
      if (t > 0.2 && once('cmiss')) I.fx.play('swing', { gain: 1.1, rate: 0.75 });
      this.syncKin();
      const dk = smoothstep(0.08, 0.26, t) * (1 - smoothstep(0.42, 0.56, t));
      hc.copy(c.cH).addScaledVector(UP, -0.75 * dk).addScaledVector(c.cS, 0.55 * dk);
      this.hero(hc);
      P.blow.f = 0.98 * smoothstep(0.3, 0.56, t);
      aimBlow(P.poseQ, _b.copy(toH).negate(), P.blow, rdt, 14);
      // Сбоку вплотную: его кулак проходит над головой героя
      _a.lerpVectors(c.kc, hc, 0.5);
      sh.pos.copy(_a).addScaledVector(c.cS, -4.4).addScaledVector(UP, 0.5);
      sh.look.copy(_a).addScaledVector(UP, -0.1);
      sh.fov = 38;
      if (t >= 0.6) {
        c.countered = true;
        kin.blow = null;
        this.pinHit(c.leg + 1, true);
      }
      return;
    }
    // ---- апперкот после последнего дома: он уходит над крышами, герой обгоняет и ждёт наверху
    if (c.ph === 'up') {
      c.upT += dt;
      const k = Math.min(1, c.upT / PIN_UP_T), e = 1 - Math.pow(1 - k, 2.4);
      c.prev.copy(c.kc);
      c.kc.lerpVectors(c.up0, c.top, e);
      I.chain.ram(c.prev, c.kc, PIN_V);
      c.spin += dt * 6 * (1 - 0.7 * k);
      blowQuat(kin.poseQ, _a.copy(c.fl).negate(), -0.5 - c.spin);
      this.syncKin();
      // Герой по дуге мимо него — и над ним, молот над головой
      const hk = Math.min(1, c.upT / (PIN_UP_T * 0.75)), he = hk * hk * (3 - 2 * hk), m = 1 - he;
      hc.set(0, 0, 0).addScaledVector(c.hFrom, m * m).addScaledVector(c.hQ, 2 * m * he).addScaledVector(c.hTo, he * he);
      this.hero(hc);
      this.ghost(rdt, 0.05);
      if (hk < 1) {
        _a.set(0, 0, 0).addScaledVector(c.hFrom, -2 * m).addScaledVector(c.hQ, 2 * (m - he)).addScaledVector(c.hTo, 2 * he);
        if (_a.lengthSq() > 1e-6) { blowQuat(_q, _a.normalize(), 0.8); P.poseQ.slerp(_q, 1 - Math.exp(-14 * rdt)); }
      } else {
        if (once('hammer')) {
          P.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'hammer' };
          I.fx.play('preHit', { gain: 0.8, rate: 0.8 });
        }
        P.blow.f = Math.min(0.98, (c.upT - PIN_UP_T * 0.75) / (PIN_UP_T * 0.25));
        aimBlow(P.poseQ, DOWN, P.blow, rdt, 14);
      }
      if (k < 0.6) {
        // Снизу, от крыш: он взлетает в небо, за ним рыжая черта
        sh.pos.copy(c.upCam);
        sh.look.lerp(c.kc, 1 - Math.exp(-10 * rdt));
        sh.fov = 50;
      } else {
        // Наверху, в замедлении: под ними весь квартал, герой над ним
        I.timeScale = 0.4;
        if (once('apex')) { sh.look.copy(c.top); I.fx.play('flyby', { gain: 0.9, rate: 0.7 }); }
        sh.pos.copy(c.top).addScaledVector(c.fs, 9).addScaledVector(UP, 1.5).addScaledVector(c.fl, -5);
        sh.look.lerp(_a.lerpVectors(c.kc, hc, 0.45), 1 - Math.exp(-10 * rdt));
        sh.fov = 44;
      }
      if (k >= 1 && hk >= 1 && P.blow?.f >= 0.98) this.pinFinal();
      return;
    }
    // ---- последний: сверху вниз, в асфальт
    if (c.ph === 'fall') {
      c.prev.copy(c.kc);
      c.kc.addScaledVector(c.vel, rdt);
      I.chain.ram(c.prev, c.kc, PIN_V);
      c.spin += rdt * 4;
      blowQuat(kin.poseQ, _a.copy(c.fl).negate(), -0.8 - c.spin * 0.3);
      if (c.kc.y <= c.g.y + 1.3 || c.kc.distanceTo(c.g) < 3) {
        c.kc.copy(c.g).addScaledVector(UP, 1.3);
        c.ph = 'down';
        c.downT = u;
        this.meteorImpact(c.g);
      }
      this.syncKin();
      // Герой камнем вниз за ним
      hc.lerp(_a.copy(c.kc).addScaledVector(UP, 14), 1 - Math.exp(-3 * rdt));
      this.hero(hc);
      if (P.blow) { P.blow.f = Math.min(3, P.blow.f + rdt * 0.8); if (P.blow.f >= 3) P.blow = null; }
      sh.pos.copy(c.fallCam);
      sh.look.lerp(c.kc, 1 - Math.exp(-10 * rdt));
      sh.fov = 50;
      return;
    }
    // ---- лежит в воронке
    const v = u - c.downT;
    this.lieDown(v, rdt, 6, 12);
    if (v > 2.3) this.finish(null, 0);
  }

  // Удар i: цель уходит по своей прямой к дому i. big — после встречного удара, сильнее
  pinHit(i, big = false) {
    const I = this.inv, W = I.world, c = this.c, kin = c.kin, g = c.legs[i];
    c.leg = i;
    c.legT = 0;
    c.legDur = clamp(g.len / PIN_V, 0.55, 1.1);
    c.ph = 'fly';
    c.hTo = null;
    c.wasIn = false;
    c.stop = PIN_STOP * (big ? 1.8 : 1);
    c.kc.copy(g.a);
    this.syncKin();
    if (this.inv.player.blow) this.inv.player.blow.f = 1.95;
    const pt = _a.copy(g.a).addScaledVector(g.dir, -0.4).clone();
    I.fx.chainHit(pt, g.dir.clone(), big ? 5 : i + 1, false, kin);
    W.effects.flash(pt, big ? 60 : 30);
    I.fx.airRing(pt, g.dir, (big ? 18 : 10) + 2 * i, 0.4, 0.4);
    if (big) I.fx.play('bigBoom', { gain: 0.9, rate: 0.9 });
    reelHit(kin.reel, big ? 1.6 : 1.2, i % 3);
    kin.knock = 1;
    I.fx.crashZoom(big ? 12 : 5 + i, big ? 0.3 : 0.15);
    // Ракурс этого полёта — всегда снаружи, откуда видно и дом, и героя
    const side = _b.crossVectors(g.dir, UP).normalize().multiplyScalar(c.side);
    const mid = _d.lerpVectors(g.a, g.e, 0.5);
    c.shotKind = PIN_SHOTS[i % PIN_SHOTS.length];
    c.camSide = side.clone();
    if (c.shotKind === 'exit') {
      // У стены, из которой он вылетит: стена лопается, он летит на нас — а там уже ждёт герой
      c.camFix = this.openCam(g.w, this.camRing(g.e, g.dir, [[40, 30, 10], [55, 22, 16], [30, 44, 14], [70, 12, 22], [45, 55, 28], [24, 34, 8], [80, 30, 38], [26, 60, 42]]), 6, false, g.e);
      // Вокруг выхода всё застроено — из-за плеча героя: он всегда на открытом месте
      if (!c.camFix) c.shotKind = 'hero';
    } else if (c.shotKind === 'god') {
      // Высоко над кварталом: видно, как рыжая черта прошивает дом
      c.camFix = new THREE.Vector3(mid.x, Math.max(g.t.top, mid.y) + 110, mid.z).addScaledVector(side, -45).addScaledVector(g.dir, -55);
    }
    // Пока висит хит-стоп — кадр вплотную к удару
    const sh = this.shot;
    sh.pos.copy(pt).addScaledVector(side, 3.5).addScaledVector(UP, 0.6).addScaledVector(g.dir, -1.5);
    sh.look.copy(pt);
    sh.fov = 36;
  }

  // Вылет из стены: всё в замедлении — стекло, бетон, пыль, а с той стороны его уже ждёт герой
  pinBurst(g) {
    const I = this.inv, W = I.world, c = this.c, p = c.kc.clone();
    c.slowT = PIN_SLOW_T;
    W.dust.burst(p, 30, { size: [4, 14], speed: 50, life: [1.6, 3.8], dir: g.dir.clone() });
    W.sparks.burst(p, 50, { size: [0.2, 0.8], speed: 70, life: [0.6, 1.6], color: 0xd8ecff, dir: g.dir.clone() });
    for (const s of W.city.sphereQuery(p, 30, this.winQ || (this.winQ = []))) W.city.shatterWindows?.(s, p, g.dir);
    W.effects.flash(p, 20);
    I.fx.launchFrags(p, 2);
    I.fx.play('smash', { gain: 1.4, rate: 0.85 });
    W.audio?.crumble?.(0.9, 'concrete', p);
  }

  // Встречный удар: он поймал себя в воздухе у героя и бьёт с разворота
  pinCounter() {
    const I = this.inv, c = this.c, kin = c.kin, g = c.legs[c.leg + 1];
    c.ph = 'counter';
    c.cT = 0;
    c.cH = this.heroC(new THREE.Vector3());
    c.cS = new THREE.Vector3().crossVectors(g.dir, UP).normalize().multiplyScalar(c.side);
    kin.blow = { side: 'R', f: 0, k: 1, pitch: 0, kind: 'hook' };
    kin.knock = 0;
    reelHit(kin.reel, 0.3, 2);
    I.fx.play('brake', { gain: 0.7, rate: 1.2 });
    I.player.blow = { side: 'L', f: 0, k: 1, pitch: 0, kind: 'upper' };
  }

  // После последнего дома: апперкот, он уходит над крышами. Под вершиной — улица, не дом: туда он и упадёт
  pinUp() {
    const I = this.inv, W = I.world, P = I.player, c = this.c, kin = c.kin, city = W.city, g = c.legs[c.legs.length - 1];
    let free = null;
    for (const r of [0, 25, 50, 75]) {
      for (let j = 0; j < (r ? 8 : 1) && !free; j++) {
        const a = (j / 8) * Math.PI * 2, x = c.kc.x + Math.cos(a) * r, z = c.kc.z + Math.sin(a) * r, gy = city.groundHeightAt(x, z, -1e9);
        if ([4, 15, 35, 70, 120].every((h) => !city.isInside(_a.set(x, gy + h, z)))) free = new THREE.Vector3(x, gy, z);
      }
      if (free) break;
    }
    c.g = free || new THREE.Vector3(c.kc.x, city.groundHeightAt(c.kc.x, c.kc.z, -1e9), c.kc.z);
    c.top = new THREE.Vector3(c.g.x, Math.max(c.kc.y, c.g.y + 40) + PIN_UP, c.g.z);
    c.up0 = c.kc.clone();
    c.upT = 0;
    c.ph = 'up';
    c.stop = PIN_STOP;
    c.fl = _a.copy(g.dir).setY(0).normalize().clone();
    c.fs = new THREE.Vector3().crossVectors(c.fl, UP).normalize().multiplyScalar(c.side);
    if (P.blow) P.blow.f = 1.95;
    const pt = c.kc.clone().addScaledVector(DOWN, 0.4);
    I.fx.chainHit(pt, UP.clone(), 5, false, kin);
    W.effects.flash(pt, 40);
    I.fx.airRing(pt, UP, 18, 0.45, 0.45);
    reelHit(kin.reel, 1.4, 1);
    kin.knock = 1;
    I.fx.crashZoom(9, 0.2);
    // Герой — дугой мимо него, наверх
    c.hFrom = this.heroC(new THREE.Vector3());
    c.hTo = c.top.clone().addScaledVector(UP, 2.6);
    c.hQ = _a.lerpVectors(c.up0, c.top, 0.5).addScaledVector(c.fs, 24).clone();
    c.upCam = this.clearView(c.up0.clone().addScaledVector(c.fs, -38).addScaledVector(c.fl, -18).addScaledVector(UP, -8), c.up0, 6);
    const sh = this.shot;
    sh.pos.copy(pt).addScaledVector(c.fs, 4).addScaledVector(UP, -1.5);
    sh.look.copy(pt);
    sh.fov = 38;
  }

  // Ракурсы полёта: высоко над кварталом, снаружи у стены выхода, из-за плеча героя
  pinShot(g, hc, rdt) {
    const c = this.c, sh = this.shot, inside = this.inv.world.city.isInside(c.kc);
    if (c.shotKind === 'hero') {
      _a.subVectors(c.hTo, hc);
      if (_a.lengthSq() < 1) _a.copy(g.dir);
      // За ним и выше; упёрлась в дом — выше и ближе, пока между камерой и героем не станет пусто
      _a.normalize();
      const city = this.inv.world.city;
      for (const [b, h] of PIN_HERO_CAM) {
        sh.pos.copy(hc).addScaledVector(_a, -b).addScaledVector(UP, h);
        let ok = !city.isInside(sh.pos);
        for (let i = 1; i < 8 && ok; i++) ok = !city.isInside(_e.lerpVectors(hc, sh.pos, i / 8));
        if (ok) break;
      }
      // Пока он внутри дома — смотрим между героем и стеной, откуда он вылетит: в кадре и стена, и герой
      sh.look.lerp(inside ? _b.lerpVectors(g.w, hc, 0.45) : c.kc, 1 - Math.exp(-10 * rdt));
      sh.fov = 58;
      return;
    }
    sh.pos.copy(c.camFix);
    // У стены выхода: пока он не вылетел (летит к дому или внутри) — смотрим между проломом и героем, который его там ждёт.
    // Вылетел — сразу за ним, без отставания: на 330 м/с плавный взгляд терял его за край кадра
    const god = c.shotKind === 'god', out = _e.subVectors(c.kc, g.w).dot(g.dir) > 0;
    if (god) sh.look.lerp(inside ? g.w : _a.lerpVectors(c.kc, hc, 0.35), 1 - Math.exp(-9 * rdt));
    else sh.look.lerp(inside || !out ? _b.lerpVectors(g.w, hc, 0.5) : _a.lerpVectors(c.kc, hc, 0.3), 1 - Math.exp(-18 * rdt));
    sh.fov = c.shotKind === 'god' ? 52 : 48;
  }

  // Последний удар: молотом сверху, цель уходит в асфальт
  pinFinal() {
    const I = this.inv, W = I.world, c = this.c, kin = c.kin;
    c.vel.subVectors(c.g, c.kc).normalize().multiplyScalar(PIN_V * 0.7);
    c.ph = 'fall';
    c.stop = PIN_STOP * 2.5;
    const P = I.player;
    if (P.blow) P.blow.f = 1.95;
    const pt = c.kc.clone().addScaledVector(UP, 0.5);
    I.fx.chainHit(pt, c.vel.clone().normalize(), 6, true, kin);
    W.effects.flash(pt, 60);
    I.fx.airRing(pt, DOWN, 22, 0.5, 0.5);
    reelHit(kin.reel, 1.6, 1);
    this.damage(DMG.pinball, pt, DOWN);
    if (!this.c) return;
    I.fx.crashZoom(10, 0.3);
    c.fallCam = this.clearView(c.g.clone().addScaledVector(c.fs, 45).addScaledVector(c.fl, -20).addScaledVector(UP, 8), c.g, 30);
    // Стоп-кадр снизу: герой над ним, кулаки над головой
    const sh = this.shot;
    sh.pos.copy(pt).addScaledVector(c.fs, 6).addScaledVector(UP, -2.5);
    sh.look.lerpVectors(pt, this.heroC(_d), 0.4);
    sh.fov = 44;
  }

  // Цель уносит по прямой сквозь дома, она кувыркается назад, за ней дым и брызги. g — тяжесть
  flyAway(v, rdt, speed, hold, g = 14) {
    const I = this.inv, W = I.world, c = this.c, kin = c.kin;
    const k = hold > 0 ? smoothstep(0, hold, v) : 1;
    c.vel.y -= g * (1 - spaceK(c.kc.y)) * rdt;
    c.prev.copy(c.kc);
    c.kc.addScaledVector(c.vel, rdt * k);
    const gy = W.city.groundHeightAt(c.kc.x, c.kc.z, c.kc.y + 1) + 1;
    if (c.kc.y < gy) {
      c.kc.y = gy;
      if (c.vel.y < 0) c.vel.y = 0;
      c.vel.multiplyScalar(Math.exp(-1.2 * rdt));
    }
    if (c.kc.y < 700) I.chain.ram(c.prev, c.kc, speed);
    c.spin += rdt * 3.5 * k;
    blowQuat(kin.poseQ, _a.copy(c.dir).negate(), -0.5 - c.spin);
    this.syncKin();
    c.smoke = (c.smoke || 0) - rdt;
    if (c.smoke <= 0) {
      c.smoke = 0.04;
      W.dust.burst(c.kc, 2, { size: [2, 5], speed: 2, life: [1.2, 2.4], color: 0x3a3430, rise: 2 });
      W.sparks.burst(c.kc, 3, { size: [0.3, 0.9], speed: 8, life: [0.3, 0.8], color: 0xff8a50 });
    }
    // Рука героя медленно опускается
    const P = I.player;
    if (P.blow) { P.blow.f = Math.min(3, P.blow.f + rdt * 0.6); if (P.blow.f >= 3) P.blow = null; }
  }

  // ---------------------------------------------------------------- воронка, яма и трещины
  showFunnel(at) {
    if (!this.funnel) {
      const mat = () => new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uK: { value: 0 }, uSpin: { value: 4 }, uBand: { value: 0.3 }, uGlow: { value: 0 } },
        vertexShader: FUNNEL_V, fragmentShader: FUNNEL_F,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      this.funnel = new THREE.Group();
      // На высоте цели внешняя стенка — чуть дальше круга героя (~10 м), внутренняя — ближе (~6 м); вверху горло шире
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(24, 3, 90, 64, 8, true), mat());
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(13, 2, 70, 48, 6, true), mat());
      outer.position.y = 20;
      inner.position.y = 10;
      // Где на стенке круг героя (доля высоты): там синяя полоса
      outer.material.uniforms.uBand.value = 25 / 90;
      inner.material.uniforms.uBand.value = 25 / 70;
      for (const m of [outer, inner]) { m.frustumCulled = false; m.renderOrder = 6; this.funnel.add(m); }
      this.funnel.visible = false;
      this.inv.scene.add(this.funnel);
    }
    this.funnel.position.copy(at);
    this.funnelSX = this.funnelSY = 1;
    this.funnelK = 0;
    this.funnelShown = 0;
    this.funnelSpin = 4;
    this.funnel.visible = true;
  }

  funnelTick(dt) {
    const F = this.funnel;
    if (!F || !F.visible) return;
    this.funnelShown += ((this.funnelK || 0) - this.funnelShown) * Math.min(1, dt * (this.funnelK > this.funnelShown ? 3 : 2.2));
    const [outer, inner] = F.children;
    outer.material.uniforms.uT.value += dt;
    inner.material.uniforms.uT.value += dt * 1.3;
    outer.material.uniforms.uSpin.value = this.funnelSpin;
    inner.material.uniforms.uSpin.value = this.funnelSpin * 1.4;
    outer.material.uniforms.uK.value = this.funnelShown;
    inner.material.uniforms.uK.value = this.funnelShown * 0.8;
    outer.material.uniforms.uGlow.value = inner.material.uniforms.uGlow.value = (this.funnelGlow || 0) * this.funnelShown;
    // Рассыпаясь, воронка расходится вширь
    const s = (1 + (this.funnelK > 0 ? 0 : (1 - this.funnelShown) * 0.6)) * (this.funnelSX || 1);
    F.scale.set(s, this.funnelSY || 1, s);
    if (this.funnelK <= 0 && this.funnelShown < 0.01) F.visible = false;
  }

  // Яма: в земле вырез радиусом R (GROUND_HOLES), под ним чаша глубиной PIT_D, по краю вал вывороченной земли,
  // на дне жар; трещины во все стороны
  makeScar(g, R) {
    const W = this.inv.world, city = W.city, scene = this.inv.scene;
    // Слот выреза: свободный или самый старый
    const slot = [0, 1, 2].find((i) => !this.scars.some((s) => s.slot === i)) ?? this.scars[0].slot;
    GROUND_HOLES.value[slot].set(g.x, g.z, R, 0);
    // Чаша: от края выреза вниз, неровная
    const bowlP = [[0, -1], [0.25, -0.97], [0.5, -0.86], [0.7, -0.64], [0.86, -0.36], [0.96, -0.12], [1.005, 0.02]].map(([r, y]) => new THREE.Vector2(r * R, y * PIT_D));
    const bg = new THREE.LatheGeometry(bowlP, 72);
    const bp = bg.attributes.position, col = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i), z = bp.getZ(i), y = bp.getY(i), th = Math.atan2(z, x);
      const rr = Math.hypot(x, z) / R;
      if (rr < 0.99) bp.setY(i, y + (Math.sin(th * 5 + rr * 9) + Math.sin(th * 11)) * 0.9 * rr + (Math.random() - 0.5) * 1.2);
      // Дно чёрное, обожжённое, стенки — бурый вывороченный грунт пятнами
      const d = 1 - Math.min(1, -bp.getY(i) / PIT_D), v = (0.035 + 0.1 * d * d) * (0.7 + 0.6 * Math.random());
      col[i * 3] = v * 1.25; col[i * 3 + 1] = v; col[i * 3 + 2] = v * 0.78;
    }
    bg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    bg.computeVertexNormals();
    const bowl = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
    bowl.position.copy(g);
    bowl.receiveShadow = true;
    // Глыбы и плиты: по стенкам ямы и на валу
    const ROCKS = 90;
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x4a443d, roughness: 1, flatShading: true }), ROCKS);
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
    for (let i = 0; i < ROCKS; i++) {
      const a = Math.random() * Math.PI * 2, rr = i < 60 ? 0.2 + Math.random() * 0.8 : 1.05 + Math.random() * 0.45;
      // Высота на профиле чаши или вала
      const y = rr < 1 ? -PIT_D * (1 - rr * rr) * 0.98 : 13 * Math.max(0, 1 - Math.abs(rr - 1.2) / 0.45);
      v4.set(Math.cos(a) * rr * R, y, Math.sin(a) * rr * R);
      const k = 0.8 + Math.random() * (rr < 1 ? 3.2 : 2.4);
      s4.set(k * (0.8 + Math.random() * 0.6), k * (0.5 + Math.random() * 0.4), k * (0.8 + Math.random() * 0.6));
      q4.setFromEuler(e4.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
      rocks.setMatrixAt(i, m4.compose(v4, q4, s4));
    }
    rocks.castShadow = rocks.receiveShadow = true;
    bowl.add(rocks);
    scene.add(bowl);
    // Жар на дне: светится и остывает (tick)
    const glow = new THREE.Mesh(new THREE.CircleGeometry(R * 0.45, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: 0xff6a20, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    glow.position.copy(g).addScaledVector(UP, 0.6 - PIT_D);
    scene.add(glow);
    // Вал: профиль от края выреза наружу, по кругу неровный
    const prof = [[0.98, -0.3], [1.02, 0.5], [1.12, 0.95], [1.22, 1], [1.38, 0.62], [1.62, 0.2], [1.95, -0.25]].map(([r, y]) => new THREE.Vector2(r * R, y * 13));
    const geo = new THREE.LatheGeometry(prof, 72);
    const p = geo.attributes.position, f1 = Math.random() * 6, f2 = Math.random() * 6;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), th = Math.atan2(z, x);
      const f = 1 + 0.3 * Math.sin(3 * th + f1) + 0.18 * Math.sin(7 * th + f2) + 0.1 * Math.sin(13 * th);
      p.setY(i, p.getY(i) * f + (p.getY(i) > 0 ? (Math.random() - 0.5) * 0.8 : 0));
    }
    geo.computeVertexNormals();
    const rim = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x5b5248, roughness: 1, flatShading: true }));
    rim.position.copy(g);
    rim.scale.set(1, 0.01, 1);
    rim.receiveShadow = true;
    scene.add(rim);
    // Трещины: от края ямы, ломаные, с ответвлениями; ширина сходит на нет к концу
    const pos = [], aD = [], aS = [], idx = [];
    let vi = 0;
    const jobs = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      jobs.push([g.x + Math.cos(a) * R * 1.8, g.z + Math.sin(a) * R * 1.8, a, 150 + Math.random() * 200, 2.8, 0]);
    }
    while (jobs.length) {
      let [px, pz, a, len, w0, d] = jobs.shift();
      const n = Math.max(2, Math.ceil(len / 6));
      for (let i = 0; i <= n; i++) {
        const k = i / n, w = w0 * (1 - k) + 0.15;
        const nx = -Math.sin(a), nz = Math.cos(a);
        const y = city.groundHeightAt(px, pz, g.y + 2) + 0.15;
        pos.push(px + nx * w, y, pz + nz * w, px - nx * w, y, pz - nz * w);
        aD.push(d, d);
        aS.push(1, -1);
        if (i > 0) idx.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi);
        vi += 2;
        if (i === n) break;
        const step = 4 + Math.random() * 4;
        a += (Math.random() - 0.5) * 0.6;
        px += Math.cos(a) * step;
        pz += Math.sin(a) * step;
        d += step;
        if (w0 > 0.8 && Math.random() < 0.08) jobs.push([px, pz, a + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5), len * (1 - k) * 0.5, w * 0.6, d]);
      }
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.setAttribute('aD', new THREE.Float32BufferAttribute(aD, 1));
    cg.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
    cg.setIndex(idx);
    const cracks = new THREE.Mesh(cg, new THREE.ShaderMaterial({
      uniforms: { uGrow: { value: 0 }, uGlow: { value: 1 } },
      vertexShader: CRACK_V, fragmentShader: CRACK_F,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    cracks.frustumCulled = false;
    cracks.renderOrder = 2;
    scene.add(cracks);
    // Больше трёх ям сразу не держим: старая уходит (её слот выреза уже занят новой)
    if (this.scars.length >= 3) this.dropScar(this.scars.shift(), true);
    this.scars.push({ rim, cracks, bowl, glow, slot });
  }

  // keep — слот выреза уже отдан новой яме
  dropScar(s, keep = false) {
    const scene = this.inv.scene;
    for (const m of [s.rim, s.cracks, s.bowl, s.glow]) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    const r = s.bowl.children[0];
    if (r) { r.geometry.dispose(); r.material.dispose(); r.dispose?.(); }
    if (!keep) GROUND_HOLES.value[s.slot].set(0, 0, 0, 0);
  }

  // Город восстановили (K, новый бой): ямы и трещины уходят
  clearScars() {
    for (const s of this.scars) this.dropScar(s);
    this.scars.length = 0;
  }

  // ---------------------------------------------------------------- помощники
  damage(dmg, pt, dir) {
    const I = this.inv, kin = this.c.kin;
    if (kin.kind === 'general') kin.damage(dmg, pt, dir, 'chain');
    else if (kin.hp > 0) {
      kin.hp = 0;
      I.onSoldierDown(kin);
    }
    I.bestChain = Math.max(I.bestChain, 6);
  }

  // Центр тела героя и цели: позицию храним по ногам, сцены считают по центру
  heroC(out) { return out.copy(this.inv.player.pos).add(UP); }
  hero(center) { this.inv.player.pos.copy(center).sub(UP); }
  syncKin(at) { const c = this.c, p = at || c.kc; c.kin.pos.copy(p).sub(UP); c.kin.c.copy(p); }

  ghost(rdt, every) {
    this.c.ghost -= rdt;
    if (this.c.ghost > 0) return;
    this.c.ghost = every;
    this.inv.world.effects.ghost(this.inv.player.root);
  }

  ghostNow() { this.inv.world.effects.ghost(this.inv.player.root); }

  // Между камерой и целью не должно быть домов: поднимаем камеру, пока линия не станет свободной.
  // skip — сколько метров у цели не проверять (эти дома удар всё равно снесёт)
  clearView(pos, look, skip = 0) {
    const city = this.inv.world.city, dist = pos.distanceTo(look);
    for (let tries = 0; tries < 8; tries++) {
      let blocked = false;
      for (let i = 1; i < 24 && !blocked; i++) {
        if ((i / 24) * dist < skip) continue;
        _e.lerpVectors(look, pos, i / 24);
        blocked = _e.y < 700 && city.isInside(_e);
      }
      if (!blocked) break;
      pos.y += 40;
    }
    return pos;
  }

  // Первая из точек cands, откуда до look ничего не заслоняет (skip метров у look не проверяем).
  // Ни одной — первая, поднятая над домами (lift = false — тогда null)
  // also — вторая точка, которую тоже должно быть видно
  openCam(look, cands, skip = 0, lift = true, also = null) {
    const city = this.inv.world.city;
    const seen = (p, at, sk) => {
      const dist = p.distanceTo(at);
      for (let i = 1; i < 24; i++) {
        if ((i / 24) * dist < sk) continue;
        _e.lerpVectors(at, p, i / 24);
        if (_e.y < 700 && city.isInside(_e)) return false;
      }
      return true;
    };
    for (const p of cands) {
      if (p.y < 700 && city.isInside(p)) continue;
      if (seen(p, look, skip) && (!also || seen(p, also, 0))) return p;
    }
    return lift ? this.clearView(cands[0], look, skip) : null;
  }

  // Точки вокруг at для openCam: вперёд по dir на a, вбок на b (обе стороны), вверх на h
  camRing(at, dir, list) {
    const s = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(this.c.side), out = [];
    for (const [a, b, h] of list) {
      out.push(at.clone().addScaledVector(dir, a).addScaledVector(s, b).addScaledVector(UP, h));
      if (b) out.push(at.clone().addScaledVector(dir, a).addScaledVector(s, -b).addScaledVector(UP, h));
    }
    return out;
  }

  // Камера не уходит под землю и в стену: подтягиваем её к тому, на что она смотрит
  placeShot() {
    const W = this.inv.world, sh = this.shot;
    for (let i = 0; i < 8 && sh.pos.y < 700 && W.city.isInside(sh.pos); i++) sh.pos.lerp(sh.look, 0.18);
    const gy = W.city.groundHeightAt(sh.pos.x, sh.pos.z, sh.pos.y + 1) + 1;
    if (sh.pos.y < gy) sh.pos.y = gy;
    sh.fov -= this.inv.fx.zoom;
  }

  // Комбо закончилось: дальше обычный бой. Генерала можно сразу добить серией: он летит с той же скоростью
  finish(dir, speed) {
    const I = this.inv, P = I.player, c = this.c, kin = c.kin;
    this.release();
    if (!kin.alive && kin.kind === 'general') return;
    if (kin.kind === 'general') {
      if (dir) {
        kin.go('knock');
        I.chain.open(kin, dir, 'heavy', 1);
        kin.vel.copy(c.vel);
        kin.spinRate = c.side * 2;
      } else {
        // Лежит в воронке: поднимется сам
        kin.go('knock');
        kin.knock = 0.5;
        kin.vel.set(0, 0, 0);
      }
    } else {
      kin.state = 'fight';
      if (dir) kin.launch(dir, speed, 1.5);
      else kin.launch(UP, 1, 0.4);
    }
    P.vel.set(0, 0, 0);
  }

  // Сцену перебило: всё на место, без передачи серии
  abort() {
    const c = this.c, kin = c.kin, P = this.inv.player;
    // Герой мог остаться у Юпитера: возвращаем к цели
    if (c.kind === 'jupiter' && P.pos.distanceTo(c.kc) > 2000) this.hero(_a.copy(c.kc).addScaledVector(c.dir, -12));
    this.release();
    if (!kin.alive) return;
    if (kin.kind === 'general') { kin.go('recover'); kin.recoverT = 0.3; }
    else kin.state = 'fight';
  }

  release() {
    const I = this.inv, P = I.player, kin = this.c.kin;
    this.c = null;
    this.cd = COOLDOWN;
    this.funnelK = 0;
    this.funnelGlow = 0;
    if (P.driven === this.drive) P.driven = null;
    P.blow = null;
    P.poseQ = null;
    P.lockDir = null;
    P.charge = 0;
    P.chargeFx = 0;
    P.buttK = 0;
    if (P.beamHold) { P.beamHold = null; P.laserAim = null; }
    P.laser.glowK = 1;
    kin.poseQ = null;
    kin.anim.pierced = 0;
    kin.downK = 0;
    kin.guardK = 0;
    kin.reel.ext = false;
    kin.comboLock = false;
    if (kin.kind === 'general') kin.model.setRage(kin.rage || 0);
    kin.blow = null;
    I.timeScale = 1;
    this.shot.roll = 0;
    this.plasmaK = 0;
    if (this.beacon) this.beacon.visible = false;
    if (I.camRig.shot === this.shot) I.camRig.shot = null;
    I.setCine(false);
  }
}
