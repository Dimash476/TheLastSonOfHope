import * as THREE from 'three';
import { blowQuat } from '../player/model.js';
import { Streak } from './streak.js';
import { clamp, smoothstep, lerp } from '../utils.js';

// Последний таран корабля — сцена. Корпус уже не держит, и герой не останавливается:
// облетает корабль и на сверхскорости раз за разом прошивает его с разных сторон, за ним синий шлейф.
// Кадры по порядку:
//  снаружи — общий план сбоку (паутина шлейфа вокруг корпуса) и с земли снизу вверх;
//  от первого лица — несколько секунд на обычной быстрой скорости, без сверхзвука: борт растёт навстречу, пробитие вспышкой, небо, разворот;
//  снова снаружи, монтаж на скорости: у борта, за спиной, сверху, снизу, длинным объективом из города, сбоку на лету;
//  на каждом пробитии время на миг проседает и рывком возвращается;
//  последний пролёт вдоль всего корабля от носа к корме, в замедлении на выходе;
//  общий план издалека сбоку: корабль целиком, а герой синей молнией на огромной скорости раз за разом прошивает его
//  сверху и снизу, зигзагом от кормы к носу, и последним пролётом рвёт вдоль всей длины;
//  и герой зависает лицом к нам, а за ним взрывается и падает корабль.
// Корабль рвёт на куски: на пролётах отлетают лезвия и кольцо, вдоль следа идут цепочки взрывов.
// Подсказок нет, пропуска нет: сцена ~25 с.

const UP = new THREE.Vector3(0, 1, 0);
const PASSES = 30;
const WEB_T = 8.2;              // с времени сцены: паутина пролётов — пробитие каждые ~0,14 с
const SHEAR = [[12, 'L'], [30, 'R'], [46, 'ring']];  // на каком пробитии что отрывает от корабля
// Этапы паутины (время сцены): снаружи, от первого лица, монтаж с разных сторон
const FPV_AT = 2.8;             // с времени сцены: с первого выхода из борта после этого — вид от первого лица
const FPV_LEN = 4.5;            // с: сколько длится вид от первого лица
const FPV_V = 450;              // м/с: от первого лица герой летит просто быстро, а не на сверхскорости — видно, что происходит
const CUT_T = 0.55;             // с времени сцены: смена ракурса в монтаже
const ANGLES = ['hull', 'chase', 'top', 'under', 'tele', 'side'];
const POSE_T = 1.7;             // с: герой зависает, за ним рушится корабль
const FINAL_T = 1.9;            // с: пролёт вдоль корпуса
const OUT = 360;                // м: на сколько выходит за борт между пролётами
// Таран издалека: пауза после склейки, скорость молнии (м/с), точек зигзага, сколько держится кадр после последнего пролёта
const WIDE_IN = 0.3, WIDE_V = 7000, WIDE_N = 10, WIDE_HOLD = 1.3;
const WIDE_LAST = [new THREE.Vector3(0, 60, 1500), new THREE.Vector3(0, -20, -1800)];   // последний пролёт вдоль корпуса, в осях корабля
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _l = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class ShipRun {
  constructor(inv) {
    this.inv = inv;
    this.c = null;
    this.shot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, roll: 0 };
    this.streak = new Streak(inv.scene, { color: [0.15, 0.45, 2.8], core: [1.1, 2, 4.4], n: 420, life: 1.6, width: 2.2, minW: 0.4 });
    this.drive = () => this.frame(this.inv.realDt);
  }

  get on() { return !!this.c; }

  // Последний таран: корпус сдал. false — сцену сейчас нельзя (корабль просто падает)
  tryStart() {
    const I = this.inv, P = I.player, S = I.ship;
    if (this.c || !I.active || I.ended || !I.fightOn || I.heroDown || I.finale.on || I.combo.on || I.story.busy) return false;
    if (P.captured || P.driven || S.state !== 'hover') return false;
    this.begin();
    return true;
  }

  begin() {
    const I = this.inv, P = I.player, S = I.ship;
    // Пролёты в координатах корабля: вход с одной стороны, точка в корпусе, выход с другой.
    // Стороны идут золотым углом вокруг длинной оси: каждый следующий заход — с нового бока, сверху, снизу
    const pts = [_l.copy(P.pos).add(UP).applyMatrix4(S.toL).clone()];
    const ga = Math.PI * (3 - Math.sqrt(5));
    let th = Math.atan2(pts[0].y, pts[0].x) + 0.6;
    for (let i = 0; i < PASSES; i++) {
      th += ga;
      const z = lerp(430, -430, (i + 0.5) / PASSES) * (i % 2 ? -0.6 : 1);
      const T = new THREE.Vector3(Math.cos(th) * 25, Math.sin(th) * 8, z);
      const d = new THREE.Vector3(-Math.cos(th), -Math.sin(th) * 0.55, (Math.random() - 0.5) * 0.5).normalize();
      pts.push(T.clone().addScaledVector(d, -OUT), T, T.clone().addScaledVector(d, OUT));
    }
    this.c = {
      t: 0, curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal'),
      prevL: pts[0].clone(), inside: !!S.partAt(pts[0].x, pts[0].y, pts[0].z), hits: 0, final: null,
      dir: new THREE.Vector3(), boomT: 0, wt: 0, rate: 1, rampT: 0, pose: null,
    };
    // Генерал не успеет вмешаться: сцена короткая, а схватить героя он сейчас не пробует
    if (I.xarg) I.xarg.cd.grab = Math.max(I.xarg.cd.grab, 10);
    P.driven = this.drive;
    P.punchT = -1;
    P.charge = 0;
    P.lasering = false;
    P.dashT = 0;
    P.knockT = 0;
    P.grounded = false;
    P.poseQ = P.quat.clone();
    P.lockDir = new THREE.Vector3();
    P.blow = { side: 'R', f: 1.95, k: 1, pitch: 0, kind: 'straight' };
    this.streak.clear();
    this.shot.pos.copy(I.camera.position);
    this.shot.look.copy(S.group.position);
    I.camRig.shot = this.shot;
    I.setCine(true);
    I.timeScale = 1;
    I.slowT = 0;
    I.fx.play('sonicBoom', { gain: 1.1, rate: 0.85 });
    I.fx.play('rush', { gain: 1.2 });
    I.story.radio('ШТАБ: Корпус сдал! Он… он не останавливается!', 4);
  }

  tick(realDt) {
    // Сцену перебило (финал, гибель героя): прибраться
    if (this.c && this.inv.player.driven !== this.drive) this.end(false);
    if (!this.c && this.streak.count) this.streak.update(realDt, this.inv.camera.position, this.lens());
  }

  lens() { return Math.tan(THREE.MathUtils.degToRad(this.inv.camera.fov / 2)); }

  frame(rdt) {
    const c = this.c;
    if (!c) return;
    const I = this.inv, P = I.player, S = I.ship;
    if (I.heroDown || I.finale.on) { this.end(false); return; }
    c.t += rdt;
    P.vel.set(0, 0, 0);
    if (c.pose) this.posePass(rdt);
    else if (c.wide) this.widePass(rdt);
    else if (c.wt < WEB_T) this.web(rdt);
    else this.finalPass(c.wt - WEB_T, rdt);
    if (!this.c) return;
    this.streak.update(rdt * (c.slow || 1), I.camera.position, this.lens());
    // Камера не в стене и не под землёй
    const W = I.world, sh = this.shot;
    for (let i = 0; i < 6 && sh.pos.y < 700 && W.city.isInside(sh.pos); i++) sh.pos.y += 30;
    const gy = W.city.groundHeightAt(sh.pos.x, sh.pos.z, sh.pos.y + 1) + 2;
    if (sh.pos.y < gy) sh.pos.y = gy;
  }

  // Положение героя: точка кривой в координатах корабля → мир. Шлейф досчитываем внутри кадра
  moveTo(local, sub = 6) {
    const I = this.inv, P = I.player, S = I.ship, c = this.c, M = S.group.matrixWorld;
    for (let i = 1; i <= sub; i++) {
      _a.lerpVectors(c.prevL, local, i / sub).applyMatrix4(M);
      this.streak.add(_a, (1 - i / sub) * I.realDt);
    }
    this.cross(c.prevL, local);
    _b.copy(local).applyMatrix4(M);
    c.dir.subVectors(_b, _c.copy(c.prevL).applyMatrix4(M));
    const sp = c.dir.length() / Math.max(1e-3, I.realDt);
    if (c.dir.lengthSq() > 1e-6) c.dir.normalize();
    P.pos.copy(_b).sub(UP);
    // Скорость для позы и плаща; выше — серые полосы скорости на весь экран закрыли бы корабль
    P.vel.copy(c.dir).multiplyScalar(Math.min(sp, 700));
    blowQuat(_q, c.dir, 0.9);
    P.poseQ.slerp(_q, 1 - Math.exp(-18 * I.realDt));
    P.lockDir.copy(c.dir);
    c.prevL.copy(local);
    return _b;
  }

  // Путь за кадр прошёл через борт: на входе и выходе рвётся обшивка
  cross(a, b) {
    const S = this.inv.ship, c = this.c;
    const n = Math.min(60, Math.max(1, Math.ceil(a.distanceTo(b) / 12)));
    for (let i = 1; i <= n; i++) {
      _l.lerpVectors(a, b, i / n);
      const part = S.partAt(_l.x, _l.y, _l.z);
      if (!!part === c.inside) continue;
      c.inside = !!part;
      this.blast(_l.clone(), c.inside);
    }
  }

  blast(L, entry) {
    const I = this.inv, W = I.world, S = I.ship, c = this.c;
    const p = L.clone().applyMatrix4(S.group.matrixWorld);
    const dir = c.dir.lengthSq() > 0 ? c.dir.clone() : UP.clone();
    c.hits++;
    // В монтаже время на пробитии проседает и рывком возвращается
    if (entry && c.cut0 != null) c.rampT = 0.14;
    if (!entry && c.wt >= FPV_AT && c.fpvT == null) c.fpvT = 0;
    S.addHole(L, 1500);
    S.addFire(L);
    W.fire.explosion(p, entry ? 3.2 : 4.5);
    W.effects.shockwave(p.clone(), { type: 'disc', dir, radius: entry ? 55 : 80, life: 0.8, opacity: 1, color: 0xa8d0ff });
    W.effects.shockwave(p.clone(), { type: 'sphere', radius: entry ? 34 : 50, life: 0.6, opacity: 0.55, color: 0xffa060 });
    W.sparks.burst(p, 110, { size: [0.5, 2.2], speed: 95, life: [0.3, 1.3], color: 0xffc070, dir: entry ? null : dir });
    W.sparks.burst(p, 40, { size: [0.4, 1.4], speed: 70, life: [0.2, 0.7], color: 0xcfe2ff, dir });
    W.dust.burst(p, 10, { size: [14, 34], speed: 36, life: [2, 5], color: 0x37322d, rise: 4, alpha: 0.4, plume: true });
    W.effects.flash(p, 140);
    S.chunks(p, entry ? dir.clone().negate() : dir, 18);
    // Рядом с камерой удар бьёт по кадру
    const near = p.distanceTo(I.camera.position);
    if (near < 400) {
      W.effects.impactFX(0.8, p, 0.18, 10);
      I.fx.crashZoom(entry ? 5 : 7, 0.12);
    }
    // Вокруг дыры рвёт ещё: два-три взрыва поменьше по корпусу следом
    const n = 1 + (c.hits % 2);
    for (let i = 0; i < n; i++) {
      const q = L.clone().add(_a.set((Math.random() - 0.5) * 70, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 90));
      I.fx.after(0.12 + i * 0.13 + Math.random() * 0.1, () => {
        if (!S.group.visible) return;
        const w = q.clone().applyMatrix4(S.group.matrixWorld);
        W.fire.explosion(w, 2.2);
        W.effects.shockwave(w.clone(), { type: 'sphere', radius: 30, life: 0.5, opacity: 0.45, color: 0xffa060 });
        W.effects.flash(w, 50);
        S.chunks(w, UP, 6);
        if (i === 0) I.fx.play('shipBlast', { gain: 1.2, pos: w, rate: 1.05 + Math.random() * 0.2 });
      });
    }
    // Звук: пробитие на входе, взрыв на выходе, под ними скрежет и удар в середине частот (их слышно под музыкой)
    if (entry) I.fx.play('shipRam', { gain: 2.8, pos: p, rate: 0.9 + Math.random() * 0.2 });
    else {
      I.fx.play('shipBlast', { gain: 2.4, pos: p, rate: 0.85 + Math.random() * 0.2 });
      I.fx.play('sonicBoom', { gain: 0.5, pos: p, rate: 1 + Math.random() * 0.2 });
    }
    // Скрежет — через раз: пробитий много, иначе звуковые голоса кончаются и звук начинает пропадать
    if (c.hits % 2) W.audio?.metal(1.4, p.clone());
    W.audio?.duckMusic(0.4, 0.08);
    // Корабль теряет куски: лезвия и кольцо отрывает целиком
    for (const [at, key] of SHEAR) if (c.hits === at && S.parts[key] && !S.parts[key].off) S.dropPart(key);
    // Внутри всё рвётся цепочкой
    S.blastN += 1;
    S.blastIn = Math.min(S.blastIn, 0.15);
  }

  // ---- паутина пролётов
  web(rdt) {
    const I = this.inv, S = I.ship, c = this.c, sh = this.shot;
    // Свои часы сцены: на пробитиях в монтаже — короткий провал
    const fpv = c.fpvT != null && c.cut0 == null;
    c.rampT -= rdt;
    const want = !fpv && c.rampT > 0 ? 0.22 : 1;
    c.rate += (want - c.rate) * (1 - Math.exp(-(want < c.rate ? 40 : 9) * rdt));
    c.slow = c.rate;
    I.timeScale = c.rate;
    if (fpv) {
      // От первого лица мир идёт своим темпом, а по пути герой движется со скоростью FPV_V
      if (!c.vw) c.vw = c.curve.getLength() * S.group.matrixWorld.getMaxScaleOnAxis() / (WEB_T - 0.25);
      c.wt += rdt * FPV_V / c.vw;
      c.fpvT += rdt;
      if (c.fpvT >= FPV_LEN) c.cut0 = c.wt;
    } else c.wt += rdt * c.rate;
    const t = c.wt;
    // Разгон в первые полсекунды, дальше ровно: путь по длине кривой
    const u = Math.min(1, (t - 0.25 * (1 - Math.exp(-t / 0.25))) / (WEB_T - 0.25));
    const local = c.curve.getPointAt(Math.max(0, u), new THREE.Vector3());
    const hc = this.moveTo(local, 10).clone();
    c.boomT -= rdt * c.rate;
    if (c.boomT <= 0) { c.boomT = 0.3; I.fx.play('flyby', { gain: 0.9, rate: (0.8 + Math.random() * 0.3) * (fpv ? 0.7 : 1) }); }
    const M = S.group.matrixWorld, sc = S.group.position;
    sh.roll = 0;
    sh.eyes = fpv;
    if (t < 1.8) {
      // Общий план сбоку и снизу: корабль целиком, вокруг него сплетается шлейф
      const k = smoothstep(0, 1.8, t);
      sh.pos.set(2300 - 300 * k, -320, 380).applyMatrix4(M);
      sh.look.copy(sc).addScaledVector(UP, -40);
      sh.fov = 40;
    } else if (c.fpvT == null) {
      // С земли снизу: над городом горит корабль, вокруг него мечется синий свет
      if (!c.low) {
        const W = I.world;
        _a.set(sc.x, 0, sc.z).addScaledVector(_b.set(1, 0, 0).applyMatrix4(M).sub(sc).setY(0).normalize(), 1300);
        _a.y = W.city.groundHeightAt(_a.x, _a.z, 400) + 90;
        c.low = _a.clone();
      }
      sh.pos.copy(c.low);
      sh.look.copy(sc).addScaledVector(UP, -60);
      sh.fov = 44;
    } else if (fpv) this.fpvShot(rdt);
    else this.cutShot(t, hc, rdt);
  }

  // От первого лица: камера у глаз, кулак впереди, взгляд по ходу с запаздыванием, на виражах кренит
  fpvShot(rdt) {
    const I = this.inv, P = I.player, c = this.c, sh = this.shot;
    if (!c.fd) {
      c.fd = c.dir.clone();
      c.rollV = 0;
      I.theme.duck(0.5);
    }
    const prev = _c.copy(c.fd);
    c.fd.lerp(c.dir, 1 - Math.exp(-9 * rdt)).normalize();
    // Крен по повороту: куда заворачивает, туда и валится горизонт
    _a.crossVectors(prev, c.fd);
    const turn = _a.dot(UP) / Math.max(1e-3, rdt);
    c.rollV += (clamp(-turn * 0.35, -0.6, 0.6) - c.rollV) * (1 - Math.exp(-5 * rdt));
    P.laser.eyes(P, _a, _b);
    _a.lerp(_b, 0.5);
    // Тело ещё там, где было прошлый кадр: на такой скорости глаза отстали бы от него на метры и герой влетел бы в кадр
    _a.add(_b.copy(P.pos).add(UP).sub(P.root.position));
    sh.pos.copy(_a).addScaledVector(c.fd, 0.12).addScaledVector(UP, 0.06);
    sh.look.copy(sh.pos).addScaledVector(c.fd, 60);
    sh.roll = c.rollV;
    sh.fov = 84 + (c.inside ? 10 : 0);
  }

  // Монтаж: каждые CUT_T новый ракурс, все — на скорости
  cutShot(t, hc, rdt) {
    const I = this.inv, S = I.ship, c = this.c, sh = this.shot, M = S.group.matrixWorld, sc = S.group.position, W = I.world;
    const n = Math.floor((t - c.cut0) / CUT_T);
    const fresh = n !== c.cutN;
    if (fresh) { c.cutN = n; c.angle = ANGLES[n % ANGLES.length]; }
    switch (c.angle) {
      case 'hull':
        // У самого борта: обшивка во весь кадр, герой прошивает её рядом с камерой
        sh.pos.set(n % 2 ? -260 : 260, 70, 120 - 80 * n).applyMatrix4(M);
        _a.copy(hc).lerp(sc, 0.35);
        if (fresh) sh.look.copy(_a);
        sh.look.lerp(_a, 1 - Math.exp(-7 * rdt));
        sh.fov = 58;
        break;
      case 'chase':
        // За спиной героя: борта и пробоины проносятся мимо
        sh.pos.copy(hc).addScaledVector(c.dir, -16).addScaledVector(UP, 3.5);
        _a.copy(hc).addScaledVector(c.dir, 40).lerp(sc, 0.3);
        if (fresh) sh.look.copy(_a);
        sh.look.lerp(_a, 1 - Math.exp(-10 * rdt));
        sh.fov = 66;
        break;
      case 'top':
        // Сверху: корабль внизу, по нему бегут вспышки, шлейф прошивает его крест-накрест
        sh.pos.set(120, 1500, 300).applyMatrix4(M);
        sh.look.copy(sc);
        sh.fov = 42;
        break;
      case 'under':
        // Под брюхом: обломки сыплются на камеру
        sh.pos.set(-180, -330, -260).applyMatrix4(M);
        if (fresh) sh.look.copy(hc);
        sh.look.lerp(hc, 1 - Math.exp(-6 * rdt));
        sh.fov = 60;
        break;
      case 'tele': {
        // Длинным объективом из города: корабль на весь кадр, синяя точка мечется по нему
        if (fresh || !c.tele) {
          _a.set(sc.x, 0, sc.z).addScaledVector(_b.set(0, 0, 1).applyMatrix4(M).sub(sc).setY(0).normalize().applyAxisAngle(UP, 0.9), 2600);
          _a.y = W.city.groundHeightAt(_a.x, _a.z, 400) + 160;
          c.tele = _a.clone();
        }
        sh.pos.copy(c.tele);
        _a.copy(hc).lerp(sc, 0.5);
        if (fresh) sh.look.copy(_a);
        sh.look.lerp(_a, 1 - Math.exp(-4 * rdt));
        sh.fov = 16;
        break;
      }
      default:
        // Сбоку на лету: камера несётся рядом с ним, корабль за ним полосой
        _b.crossVectors(c.dir, UP);
        if (_b.lengthSq() < 0.01) _b.set(1, 0, 0);
        _b.normalize();
        sh.pos.copy(hc).addScaledVector(_b, 22).addScaledVector(c.dir, 4).addScaledVector(UP, 2);
        sh.look.copy(hc).addScaledVector(c.dir, 6);
        sh.fov = 50;
        sh.roll = 0.18 * (n % 2 ? 1 : -1);
    }
  }

  // ---- последний пролёт: от носа к корме сквозь весь корпус; на выходе время почти встаёт
  finalPass(_, rdt) {
    const I = this.inv, W = I.world, S = I.ship, c = this.c, sh = this.shot, M = S.group.matrixWorld;
    // Свои часы: в замедлении на выходе из кормы медленно идёт и сам герой, не только мир
    c.fT = (c.fT || 0) + rdt * (c.slow || 1);
    const f = c.fT;
    if (!c.final) {
      // Заход издалека спереди: от последней точки паутины к носу
      c.final = { a: c.prevL.clone(), n: new THREE.Vector3(0, 25, 1250), s: new THREE.Vector3(0, -15, -1500), out: false };
      c.slow = 1;
      sh.roll = 0;
      I.fx.play('preHit', { gain: 0.9, rate: 0.75 });
    }
    const F = c.final;
    // 0..0.5 — к носу, 0.5..FINAL_T — вдоль корпуса и наружу; у кормы замедление
    let local;
    if (f < 0.5) local = _l.lerpVectors(F.a, F.n, smoothstep(0, 0.5, f)).clone();
    else {
      const k = (f - 0.5) / (FINAL_T - 0.5);
      // Время сцены медленнее у выхода из кормы: k ~0.6
      const e = k < 0.45 ? k / 0.45 * 0.55 : 0.55 + (k - 0.45) / 0.55 * 0.45;
      local = _l.lerpVectors(F.n, F.s, e).clone();
      c.slow = k > 0.5 && k < 0.8 ? 0.3 : 1;
    }
    const hc = this.moveTo(local, 12).clone();
    I.timeScale = c.slow || 1;
    // Внутри корпуса за ним рвётся всё подряд: дорожка взрывов от носа к корме
    if (f >= 0.5 && Math.abs(local.z) < 640) {
      F.chainT = (F.chainT || 0) - rdt;
      if (F.chainT <= 0) {
        F.chainT = 0.07;
        _a.copy(local).add(_b.set((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 22, 0)).applyMatrix4(M);
        W.fire.explosion(_a, 2.6);
        W.effects.shockwave(_a.clone(), { type: 'sphere', radius: 36, life: 0.5, opacity: 0.5, color: 0xffa060 });
        S.chunks(_a, UP, 5);
        if ((F.boomN = (F.boomN || 0) + 1) % 3 === 0) I.fx.play('shipBlast', { gain: 1.6, pos: _a, rate: 0.95 + Math.random() * 0.2 });
        if (F.boomN % 4 === 0) S.addHoleRaw(local.clone().setX((Math.random() - 0.5) * 90));
      }
    }
    if (local.z < -620 && !F.out) {
      F.out = true;
      // Вылетел из кормы: корпус рвёт по всей длине
      for (let i = 0; i < 6; i++) {
        _a.set((Math.random() - 0.5) * 120, (Math.random() - 0.5) * 30, lerp(500, -560, i / 5));
        S.addHole(_a.clone(), 1500);
      }
      S.blastN += 14;
      S.blastIn = 0;
      // Корпус взрывается по всей длине: от кормы к носу волной
      for (let i = 0; i < 9; i++) {
        const q = new THREE.Vector3((Math.random() - 0.5) * 160, (Math.random() - 0.4) * 50, lerp(-600, 560, i / 8));
        I.fx.after(0.05 + i * 0.09, () => {
          if (!S.group.visible) return;
          const w = q.applyMatrix4(S.group.matrixWorld);
          W.fire.explosion(w, 5);
          W.effects.shockwave(w.clone(), { type: 'sphere', radius: 90, life: 0.8, opacity: 0.55, color: 0xffa060 });
          W.effects.flash(w, 120);
          S.chunks(w, UP, 14);
          if (i % 2 === 0) I.fx.play('shipBlast', { gain: 2.2, pos: w, rate: 0.8 + Math.random() * 0.2 });
        });
      }
      W.effects.shockwave(hc.clone(), { type: 'ring', radius: 520, life: 1.8, opacity: 0.9, color: 0xb8d8ff });
      W.effects.shockwave(hc.clone(), { type: 'disc', dir: c.dir.clone(), radius: 160, life: 0.9, opacity: 1, color: 0xffffff });
      W.effects.flash(hc, 220);
      W.effects.impactFX(1, hc, 0.6, 22);
      I.fx.play('sonicBoom', { gain: 1.5, rate: 0.7 });
      I.fx.play('shipBlast', { gain: 3.2, rate: 0.7 });
      I.fx.play('bigBoom', { gain: 1.4, rate: 0.6 });
      W.audio?.boom(1.4);
      W.audio?.duckMusic(0.6, 0.3);
      I.fx.crashZoom(12, 0.7);
      I.theme.duck(0.8);
    }
    if (f < 0.5) {
      // Спереди: корабль идёт на камеру, герой — синяя точка, летящая в нос
      sh.pos.set(220, 120, 2100).applyMatrix4(M);
      sh.look.set(0, 0, 400).applyMatrix4(M);
      sh.fov = 38;
    } else {
      // За кормой: он вырывается из корабля прямо в камеру
      // За кормой вблизи: он вырывается из корабля и проносится мимо камеры
      sh.pos.set(55, 28, -1050).applyMatrix4(M);
      sh.look.lerp(hc, 1 - Math.exp(-6 * rdt));
      sh.fov = lerp(52, 40, smoothstep(0.6, FINAL_T, f));
    }
    if (f >= FINAL_T) this.startWide();
  }

  // ---- склейка: общий план сбоку издалека. Корабль висит целиком, горит; герой за кормой, откуда вылетел
  startWide() {
    const I = this.inv, c = this.c, sh = this.shot;
    // Путь молнии в осях корабля: зигзаг сверху вниз и снизу вверх сквозь корпус от кормы к носу,
    // разворот перед носом и последний пролёт вдоль всего корабля. Каждое колено пробивает корпус
    const pts = [c.prevL.clone()];
    for (let i = 0; i < WIDE_N; i++) {
      const s = i % 2 ? -1 : 1;
      pts.push(new THREE.Vector3((Math.random() - 0.5) * 60, s * (300 + Math.random() * 120), lerp(-650, 540, i / (WIDE_N - 1))));
    }
    pts.push(...WIDE_LAST.map((v) => v.clone()));
    const len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
    c.wide = { t: 0, pts, len, last: len[len.length - 2], run: false, done: false, out: false, outT: 0, chainT: 0, boomN: 0 };
    c.inside = !!I.ship.partAt(pts[0].x, pts[0].y, pts[0].z);
    c.rate = 1;
    c.rampT = 0;
    c.slow = 1;
    I.timeScale = 1;
    this.streak.clear();
    // Весь узор пробитий висит в небе дольше обычного шлейфа
    this.streak.life = 2.6;
    sh.roll = 0;
    sh.eyes = false;
    I.theme.duck(0.6);
    I.fx.play('preHit', { gain: 1, rate: 0.6 });
  }

  // Точка пути молнии по пройденной длине s
  widePoint(s, out) {
    const { pts, len } = this.c.wide;
    let i = 1;
    while (i < len.length - 1 && len[i] < s) i++;
    return out.lerpVectors(pts[i - 1], pts[i], clamp((s - len[i - 1]) / Math.max(1e-3, len[i] - len[i - 1]), 0, 1));
  }

  widePass(rdt) {
    const I = this.inv, W = I.world, S = I.ship, c = this.c, sh = this.shot, M = S.group.matrixWorld, F = c.wide;
    // Свои часы: на каждом пробитии время на миг проседает (rampT ставит blast), в последнем пролёте внутри корпуса — вязнет
    const lastIn = Math.max(0, F.t - WIDE_IN) * WIDE_V > F.last && !F.out && c.inside;
    c.rampT -= rdt;
    const want = lastIn ? 0.3 : F.out ? lerp(0.45, 1, smoothstep(0.2, 1.2, F.t - F.outT)) : c.rampT > 0 ? 0.22 : 1;
    c.rate += (want - c.rate) * (1 - Math.exp(-(want < c.rate ? 40 : 9) * rdt));
    c.slow = c.rate;
    I.timeScale = c.rate;
    F.t += rdt * c.rate;
    const s = Math.max(0, F.t - WIDE_IN) * WIDE_V;
    const local = this.widePoint(s, _l).clone();
    if (!F.run && s > 0) {
      F.run = true;
      I.fx.play('sonicBoom', { gain: 1.4, rate: 0.6 });
      I.fx.play('rush', { gain: 1.2 });
    }
    // Шлейф — только пока он летит: на месте точки шлейфа собрались бы в одну, и весь след пропал бы
    let hc;
    if (s > 0 && !F.done) {
      hc = this.moveTo(local, 4).clone();
      if (s >= F.len[F.len.length - 1]) F.done = true;
    } else {
      hc = _c.copy(local).applyMatrix4(M).clone();
      I.player.pos.copy(hc).sub(UP);
      c.prevL.copy(local);
    }
    // Камера далеко: полосы скорости на весь экран (их рисуют по скорости героя) закрыли бы корабль
    I.player.vel.clampLength(0, 50);
    // Свист на каждом колене зигзага
    c.boomT -= rdt * c.rate;
    if (F.run && !F.done && c.boomT <= 0) { c.boomT = 0.16; I.fx.play('flyby', { gain: 1, rate: 0.8 + Math.random() * 0.4 }); }
    // Последний пролёт: внутри корпуса за ним рвётся всё подряд
    if (lastIn) {
      F.chainT -= rdt;
      if (F.chainT <= 0) {
        F.chainT = 0.06;
        _a.copy(local).add(_b.set((Math.random() - 0.5) * 70, (Math.random() - 0.5) * 26, 0)).applyMatrix4(M);
        W.fire.explosion(_a, 3);
        W.effects.shockwave(_a.clone(), { type: 'sphere', radius: 60, life: 0.6, opacity: 0.5, color: 0xffa060 });
        S.chunks(_a, UP, 5);
        if (++F.boomN % 3 === 0) I.fx.play('shipBlast', { gain: 2, rate: 0.9 + Math.random() * 0.2 });
      }
    }
    if (s > F.last && !F.out && local.z < -640) {
      F.out = true;
      F.outT = F.t;
      // Прошил от носа до кормы: корпус лопается волной вслед за ним, и всё небо гремит
      for (let i = 0; i < 12; i++) {
        const q = new THREE.Vector3((Math.random() - 0.5) * 140, (Math.random() - 0.4) * 60, lerp(600, -600, i / 11));
        I.fx.after(0.03 + i * 0.05, () => {
          if (!S.group.visible) return;
          const w = q.applyMatrix4(S.group.matrixWorld);
          W.fire.explosion(w, 6);
          W.effects.shockwave(w.clone(), { type: 'sphere', radius: 130, life: 1, opacity: 0.6, color: 0xffa060 });
          W.effects.flash(w, 160);
          S.chunks(w, UP, 16);
          if (i % 3 === 0) I.fx.play('shipBlast', { gain: 2.6, pos: w, rate: 0.7 + Math.random() * 0.2 });
        });
      }
      for (let i = 0; i < 5; i++) S.addHole(_a.set((Math.random() - 0.5) * 100, (Math.random() - 0.5) * 30, lerp(520, -520, i / 4)).clone(), 1500);
      S.blastN += 18;
      S.blastIn = 0;
      _a.set(0, 0, 0).applyMatrix4(M);
      W.effects.shockwave(_a.clone(), { type: 'ring', radius: 900, life: 2, opacity: 0.8, color: 0xb8d8ff });
      W.effects.shockwave(hc.clone(), { type: 'disc', dir: c.dir.clone(), radius: 200, life: 0.9, opacity: 1, color: 0xffffff });
      W.effects.flash(_a, 300);
      I.fx.play('bigBoom', { gain: 1.6, rate: 0.5 });
      I.fx.play('shipBlast', { gain: 3.4, rate: 0.6 });
      W.audio?.boom(1.5);
      W.audio?.duckMusic(0.6, 0.4);
      I.fx.crashZoom(6, 0.6);
    }
    // Камера далеко сбоку, чуть ниже корабля: он во весь кадр, молния мечется по нему от кормы к носу
    sh.pos.set(2300, -150, -60).applyMatrix4(M);
    _a.set(0, 0, -60).applyMatrix4(M);
    if (F.t < 0.05) sh.look.copy(_a);
    sh.look.lerp(_a, 1 - Math.exp(-4 * rdt));
    sh.fov = lerp(44, 38, smoothstep(WIDE_IN, WIDE_IN + 2.6, F.t));
    if (F.out && F.t - F.outT >= WIDE_HOLD) {
      // Герой уже далеко за кормой: гасит ход и разворачивается к нам, за ним падает корабль
      c.prevL.copy(local);
      this.startPose();
    }
  }

  // ---- герой зависает лицом к нам, за ним взрывается и падает корабль
  startPose() {
    const I = this.inv, P = I.player, S = I.ship, c = this.c, W = I.world;
    c.pose = { t: 0, v: 220, dir: c.dir.clone() };
    this.streak.life = 1.6;
    c.slow = 0.4;
    I.timeScale = 0.4;
    P.blow = null;
    S.startFall();
    // Сердце корабля рвётся: огненная стена за спиной героя
    const sc = S.group.position.clone();
    W.fire.explosion(sc, 8);
    W.effects.shockwave(sc.clone(), { type: 'sphere', radius: 320, life: 1.6, opacity: 0.6, color: 0xffa060 });
    W.effects.flash(sc, 260);
    I.fx.play('bigBoom', { gain: 1.4, rate: 0.5 });
    W.audio?.boom(1.3);
    W.audio?.duckMusic(0.6, 0.5);
    I.theme.duck(0.9);
  }

  posePass(rdt) {
    const I = this.inv, P = I.player, S = I.ship, c = this.c, sh = this.shot, W = I.world, F = c.pose;
    F.t += rdt;
    // Гасит скорость за полсекунды и выпрямляется: стоит в воздухе
    F.v *= Math.exp(-7 * rdt);
    P.pos.addScaledVector(F.dir, F.v * rdt);
    P.vel.copy(F.dir).multiplyScalar(Math.max(F.v, 12));
    const k = smoothstep(0, 0.6, F.t);
    _a.copy(F.dir).setY(0);
    if (_a.lengthSq() < 0.01) _a.set(0, 0, 1);
    _a.normalize();
    blowQuat(_q, _a, lerp(0.9, 0, k));
    P.poseQ.slerp(_q, 1 - Math.exp(-6 * rdt));
    P.lockDir.copy(_a);
    I.timeScale = c.slow = lerp(0.4, 0.7, smoothstep(0.6, POSE_T, F.t));
    // Корабль за ним рвётся ещё
    F.boomT = (F.boomT || 0) - rdt;
    if (F.boomT <= 0 && S.group.visible) {
      F.boomT = 0.22;
      _b.set((Math.random() - 0.5) * 300, (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 1000).applyMatrix4(S.group.matrixWorld);
      W.fire.explosion(_b, 4);
      W.effects.flash(_b, 90);
      S.chunks(_b, UP, 8);
    }
    // Камера перед ним, чуть снизу: он на фоне огня, медленный наезд
    const hc = _c.copy(P.pos).addScaledVector(UP, 1.1);
    _b.crossVectors(_a, UP).normalize();
    sh.pos.copy(hc).addScaledVector(_a, lerp(8, 6, k)).addScaledVector(_b, 1.6).addScaledVector(UP, -0.9);
    sh.look.copy(hc).addScaledVector(_a, -30).addScaledVector(UP, 4);
    sh.look.lerp(hc, 0.75);
    sh.fov = lerp(40, 34, smoothstep(0, POSE_T, F.t));
    sh.roll = 0;
    if (F.t >= POSE_T) this.end(false);
  }

  // down — корабль падает (сцена дошла до конца)
  end(down) {
    const I = this.inv, P = I.player, c = this.c;
    if (!c) return;
    this.c = null;
    if (P.driven === this.drive) P.driven = null;
    P.blow = null;
    P.poseQ = null;
    P.lockDir = null;
    // Вылетает из сцены на ходу, дальше сам; после кадра с ним — стоит
    P.vel.copy(c.dir).multiplyScalar(c.pose ? 0 : 220);
    this.shot.roll = 0;
    this.shot.eyes = false;
    this.streak.life = 1.6;
    I.timeScale = 1;
    if (I.camRig.shot === this.shot) I.camRig.shot = null;
    I.setCine(false);
    if (down || I.ship.state === 'hover') I.ship.startFall();
  }

  reset() {
    if (this.c) {
      const P = this.inv.player;
      this.c = null;
      if (P.driven === this.drive) P.driven = null;
      P.blow = null;
      P.poseQ = null;
      P.lockDir = null;
      if (this.inv.camRig.shot === this.shot) this.inv.camRig.shot = null;
    }
    this.shot.eyes = false;
    this.streak.clear();
    this.streak.life = 1.6;
  }
}
