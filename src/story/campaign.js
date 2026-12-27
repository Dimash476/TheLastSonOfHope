import { CHAPTERS } from './chapters.js';
import { loadSave, writeSave, freshSave } from './save.js';
import { Scene } from './scene.js';
import { Beacon } from './beacon.js';
import { StoryScore } from './score.js';
import { StorySFX } from './sfx.js';
import { LightKeeper } from './lights.js';
import { Unease } from './unease.js';
import { KinFactory } from '../boss/kinmodel.js';

// Режим «Сюжет»: главы по порядку, между ними свободное время.
// Глава — модуль с методами start(C), update(C, dt, realDt, input), stop(C); закончив, она зовёт C.complete().
// Пока у главы нет модуля, она показывает титр и отпускает в свободное время (сохранение остаётся на ней).
// В свободное время зов к следующей главе — радио и знак в мире; глава начинается, когда герой долетел.
//
// Площадка (stage): у сцен, которых нет в мире (Тарвэн ночью, комнаты, док), своя трёхмерная сцена со своим
// светом. Пока площадка включена, main.js рисует её вместо мира (космос и мир за ней не рисуются).
// Глубина резкости — BokehPass из main.js: сцена сюжета задаёт фокус (Scene.focus), здесь он уходит в проход.

const RADIO_DELAY = 6;    // с: через сколько после конца главы звучит зов
// Что герою уже можно — по главам, к Гронну (глава 5) и Вторжению (глава 6) открыто всё (docs/story.md, раздел 2).
// gear — старшая ступень без Shift, boost — Shift, shiftGear — старшая ступень с Shift (1 — +E, 2 — +Q, 3 — +F, без R и Tab),
// interact — действия на E, grab — захват R, powers — удары, X, F, J, лазер, дыхание, boostPowers — Z+ЛКМ и Y+ЛКМ,
// combos — цифра + ЛКМ, uneasy — неуют в космосе (выше 20–30 км — обморок, unease.js)
const LADDER = [
  null,
  { gear: 1, boost: false, interact: false, grab: false, powers: false, uneasy: true },                 // 1 «Падение»
  { gear: 2, boost: false, grab: true, powers: false, uneasy: true },                                   // 2 «Надежда»
  { gear: 3, boost: true, shiftGear: 3, grab: true, powers: false },                                    // 3 «Выше неба»
  { gear: 3, boost: true, shiftGear: 3, grab: true, powers: true, boostPowers: false, combos: false },  // 4 «Колосс»
];
LADDER[0] = LADDER[1];

export class Campaign {
  constructor(scene, world, { player, camRig, camera, hud, env, bokeh = null, renderer = null, composer = null }) {
    this.root = scene;
    this.world = world;
    this.env = env;
    this.score = new StoryScore(world.audio);
    this.sfx = new StorySFX(world.audio);
    this.player = player;
    this.camRig = camRig;
    this.camera = camera;
    this.hud = hud;
    this.bokeh = bokeh;
    this.renderer = renderer;
    this.composer = composer;
    this.lights = new LightKeeper();   // свет сюжета постоянным числом ламп (lights.js)
    this.unease = new Unease(world.audio, player, camRig);
    this.scene = new Scene({ player, camRig });
    this.beacon = new Beacon(scene);
    this.stage = null;        // площадка: { scene, on, update(dt, camera) }
    this.active = false;
    this.save = loadSave() || freshSave();
    this.chapter = null;      // идущая глава: { def, run }
    this.free = false;        // свободное время между главами
    this.indoor = false;      // сцена в помещении: звуки мира (прибой, птицы, город) молчат
    this.callT = -1;         // отсчёт до радио-зова
    this.token = 0;           // номер запуска: старая сцена после смены главы ничего не трогает
  }

  // Модели ксарронитов для сцен сюжета: своя фабрика (Вторжение не трогаем), грузится один раз
  kinShim() {
    if (!this._shim) {
      this._shim = new Promise((resolve) => {
        const factory = new KinFactory();
        factory.whenReady(() => resolve({ world: this.world, scene: this.root, factory, fx: { hit() {}, crash() {} } }));
      });
    }
    return this._shim;
  }

  // Заранее, пока игрок в меню сюжета: модель Ксарга грузится, первая музыка собирается
  preload() {
    this.kinShim();
    const def = CHAPTERS[Math.min(this.save.chapter, CHAPTERS.length - 1)];
    if (def?.cues) this.score.prepare(def.cues.slice(0, 2));
  }

  get hasSave() { return !!loadSave(); }
  get current() { return CHAPTERS[Math.min(this.save.chapter, CHAPTERS.length - 1)]; }
  get finished() { return this.save.chapter >= CHAPTERS.length; }

  // Начать: с сохранения, с новой игры (fresh) или с выбранной главы (n — только пройденные и текущая)
  start({ fresh = false, n = null } = {}) {
    this.active = true;
    if (fresh) { this.save = freshSave(); writeSave(this.save); }
    else this.save = loadSave() || this.save;
    // «Продолжить» к главе с зовом — в свободное время у знака: к ней герой летит сам
    if (n === null && !this.finished && this.current.call) { this.goFree(true); this.callT = 2; return; }
    const at = n ?? (this.finished ? CHAPTERS.length - 1 : this.save.chapter);
    this.runChapter(at);
  }

  stop() {
    if (!this.active) return;
    this.stopChapter();
    this.scene.end();
    this.scene.clearRadio();
    this.beacon.hide();
    this.score.stop(0.4);
    this.sfx.stopAll(0.4);
    this.setStage(null);
    this.unease.reset();
    this.free = false;
    this.indoor = false;
    this.active = false;
  }

  // Что герою уже можно: идущая глава решает сама (caps), иначе — лестница LADDER. Уровень — идущая глава,
  // а в свободное время — последняя пройденная (то, чему герой научится в главе, до неё закрыто)
  get caps() {
    if (!this.active) return null;
    if (this.chapter?.run?.caps) return this.chapter.run.caps(this);
    const lvl = this.chapter ? this.chapter.def.n : Math.max(0, ...this.save.done);
    return LADDER[lvl] ?? null;
  }

  // До хода героя: срезать то, что пока нельзя (ЛКМ в сцене не трогаем — она пропускает сцену)
  preUpdate(input) {
    const c = this.caps;
    if (!c) return;
    if (c.boost === false) input.boost = false;
    const top = input.boost ? (c.shiftGear ?? 5) : (c.gear ?? 5);
    if (input.gear > top) input.gear = 0;
    if (this.scene.on) return;
    if (c.interact === false) input.interact = false;
    if (c.grab === false) input.grab = false;
    if (c.powers === false) {
      input.punch = input.heavyHeld = input.slam = input.slamHeld = input.laser = input.laserBoost = false;
      input.breath = input.breathBoost = input.spin = input.dash = false;
      input.combo = 0;
    }
    if (c.boostPowers === false) input.laserBoost = input.breathBoost = false;
    if (c.combos === false) input.combo = 0;
    // Глава сама ловит нажатия до героя (глава 2: R по люльке мойщиков)
    this.chapter?.run?.preUpdate?.(this, input);
  }

  stopChapter() {
    this.token++;
    if (this.chapter?.run?.stop) this.chapter.run.stop(this);
    this.chapter = null;
  }

  async runChapter(n) {
    this.stopChapter();
    this.free = false;
    this.beacon.hide();
    this.callT = -1;
    const def = CHAPTERS[n];
    const token = this.token;
    let run = null;
    if (def.run) {
      try { run = (await def.run()).default; } catch (e) { console.error('Глава не загрузилась:', e); }
      if (token !== this.token || !this.active) return;
    }
    this.chapter = { def, run };
    if (run) { run.start(this); return; }
    this.score.stop(1);
    // Главы ещё нет: только титр
    await this.scene.play(async (S) => {
      await S.fade(false, 0.6);
      await S.card(def.act, def.title, 3.6);
      S.line('', 'Эта глава ещё в работе. Пока — свободный полёт.', 3.5);
    });
    if (token === this.token) this.goFree(false);
  }

  // Глава пройдена: отметить, сохранить и дальше — следующая глава или свободное время
  complete() {
    const def = this.chapter?.def;
    if (!def) return;
    if (!this.save.done.includes(def.n)) this.save.done.push(def.n);
    // Переигранная старая глава не отматывает прогресс назад
    this.save.chapter = Math.max(this.save.chapter, def.n + 1);
    writeSave(this.save);
    this.stopChapter();
    const next = CHAPTERS[def.n + 1];
    if (next && next.next === 'auto' && this.save.chapter === def.n + 1) this.runChapter(next.n);
    else this.goFree(true);
  }

  // Свободное время: если впереди глава с зовом — ставим знак и чуть позже даём радио
  goFree(call) {
    this.free = true;
    this.chapter = null;
    const next = CHAPTERS[this.save.chapter];
    if (call && next?.call) {
      this.beacon.show(next.call);
      this.callT = RADIO_DELAY;
    }
  }

  // Флаги сюжета: что уже случилось (сохраняются)
  flag(name, v) {
    if (v === undefined) return this.save.flags[name];
    this.save.flags[name] = v;
    writeSave(this.save);
  }

  // Собрать шейдеры заранее, под чёрным экраном: pairs — [что, в какой сцене оно будет видно].
  // Мир и площадка рисуются в буфер постобработки — собираем под него, как warmWorld в main.js
  warm(pairs) {
    const R = this.renderer;
    if (!R) return Promise.resolve();
    const rt = R.getRenderTarget(), all = [];
    if (this.composer) R.setRenderTarget(this.composer.readBuffer);
    try {
      for (const [obj, target] of pairs) if (obj) all.push(R.compileAsync(obj, this.camera, target || null).catch(() => {}));
    } catch { /* без прогрева шейдер соберётся при первом показе */ }
    R.setRenderTarget(rt);
    return Promise.all(all);
  }

  // Площадка вместо мира (или null — снова мир)
  setStage(stage) {
    if (this.stage && this.stage !== stage) this.stage.on = false;
    this.stage = stage;
    if (stage) stage.on = true;
  }

  // Что рисовать вместо мира: сцена площадки или null
  get stageScene() { return this.active && this.stage?.on ? this.stage.scene : null; }

  // K: в главе не работает (её сцены держат мир), в свободное время — как в Симуляторе
  get resetOK() { return !this.active || this.free; }

  // Темп мира в сцене (замедление в ударах): main.js умножает на него шаг мира
  get timeScale() { return this.active && this.scene.on ? this.scene.rateK : 1; }

  // Цвет кадра сцены поверх коррекции игры (зовёт main после своей)
  applyGrade(grade, bloom) {
    if (this.active && this.scene.on) this.scene.applyGrade(grade, bloom);
    if (this.active) this.unease.applyGrade(grade);
  }

  update(dt, realDt, input) {
    if (!this.active) return;
    const S = this.scene;
    if (S.on && input.punch) S.skip();
    S.update(realDt);
    if (this.chapter?.run?.update) this.chapter.run.update(this, dt, realDt, input);
    // Ручная камера поверх кадра — после того, как глава поставила кадр
    S.finish(realDt);
    this.unease.update(realDt, !!this.caps?.uneasy && !S.on, input);
    if (this.free) {
      if (this.callT > 0) {
        this.callT -= realDt;
        const call = CHAPTERS[this.save.chapter]?.call;
        if (this.callT <= 0 && call?.radio) S.radio(call.radio[0], call.radio[1]);
      }
      if (this.beacon.on && this.beacon.reached(this.player.pos)) this.runChapter(this.save.chapter);
    }
  }

  // Каждый кадр, и на паузе: площадка, знак, глубина резкости, доплер звуков сцены
  render(dt, paused, lowQuality = false) {
    const cp = this.camera.position;
    if (this._camPrev && dt > 1e-4) this.sfx.listenerVel.subVectors(cp, this._camPrev).divideScalar(dt).clampLength(0, 4000);
    (this._camPrev ||= cp.clone()).copy(cp);
    this.beacon.update(dt, this.camera);
    if (this.stage?.on) this.stage.update(dt, this.camera);
    // Глава — поверх мира перед кадром (после окружения: туман под водой, Земля в небе Луны)
    if (this.active) this.chapter?.run?.render?.(this, dt);
    this.lights.update(this.camera);
    this.score.setPaused(!!paused);
    const B = this.bokeh, F = this.scene.focus;
    if (B) {
      B.enabled = this.active && this.scene.on && F.on && !lowQuality;
      if (B.enabled) {
        B.scene = this.stageScene || this.root;
        const u = B.uniforms;
        u.focus.value = F.dist;
        u.aperture.value = F.aperture;
        u.maxblur.value = F.maxblur;
      }
    }
  }
}
