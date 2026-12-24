import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY, TRAFFIC, DEBRIS } from '../config.js';
import { HALF, BLOCK, blockAt, superAt } from './layout.js';

const SHIRTS = [0x2f3e57, 0x7a2a2a, 0xd8d6d0, 0x2b2b2d, 0x4f6b4a, 0xb08a4a, 0x5b5f66, 0x8aa6c2, 0x6d4c6e, 0xc8b89a, 0x1f4a6e, 0xa8432f, 0xe8e4da];
const PANTS = [0x22304a, 0x2b2b2b, 0x4a3b2a, 0x5a5f66, 0x1e3b5a, 0x6b6457, 0xbab3a3, 0x3a3f46];
const SKIN = [0xf1c7a5, 0xe0ac85, 0xc68a62, 0x9a6640, 0x6b4429, 0xf5d5bd, 0xd29b74];
const HAIR = [0x1b1410, 0x3b2618, 0x6b4a2a, 0xa07a48, 0x2a2a2a, 0x8a8a88, 0x5a2a18];
const SKIRTS = [0x2b2b2d, 0x7a2a3a, 0x3a4a6a, 0xc8b89a, 0x5a6b4a, 0xd8d0c8, 0x8a5a7a];
const BAGS = [0x2a2a2c, 0x3a4a5a, 0x6a3a2a, 0x8a7a5a, 0x2f4f3f, 0xa83a2a];
const COATS = [0x3a3430, 0x5a4636, 0x1f2a3a, 0x7a6a56, 0x2b2b2d, 0x6a2a2a, 0xa89a80, 0x3a4a3a];
const HATS = [0x2b2b2d, 0x6a5440, 0xd8c8a0, 0x3a4a6a, 0x8a2a2a, 0xe8e0d0];
const SHOPS = [0xc8a878, 0xe8e4dc, 0x2a2a2c, 0xc23a2b, 0x2a6f9b, 0xe0b040];
const BALLOONS = [0xe63946, 0xffd166, 0x2a9df4, 0x9b5de5, 0x06d6a0, 0xff7bac];
const SPORT = [0xff5a36, 0x1fb6ff, 0x2fbf71, 0xffd23f, 0xe8e4da, 0xd0308a];
const PAIRED = new Set(['arms', 'legs', 'bareArm', 'calf', 'legSit', 'calfSit']);
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const ICE = new THREE.Color(0xd4ecff);   // иней от холодного дыхания
const _frustum = new THREE.Frustum();
const _pv = new THREE.Matrix4();
const _sph = new THREE.Sphere(new THREE.Vector3(), 1.6);
const ALWAYS_NEAR = 60;   // ближе — рисуем всегда (их тени могут попасть в кадр)
const UP = new THREE.Vector3(0, 1, 0);
const RX = new THREE.Vector3(1, 0, 0);
const PERIM = 4 * (CITY.block - 20);
const HIP_Y = 0.92, SHOULDER_Y = 1.42, NECK_Y = 1.47;

// Люди: гуляют по тротуарам вокруг кварталов и реагируют на героя:
// задирают головы и показывают на него, когда он зависает над улицей,
// собираются вокруг, когда он приземлился (кто-то машет), разбегаются
// от опасности и отлетают от ударных волн (и поднимаются — без жестокости).
export class People {
  constructor(scene, world) {
    this.world = world;
    const N = this.N = TRAFFIC.people;
    const mat = createPeopleMaterial();
    const mk = (geo, count) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
      m.frustumCulled = false;
      scene.add(m);
      return m;
    };
    const geo = makePersonGeometry();
    this.torso = mk(geo.torso, N);
    this.head = mk(geo.head, N);
    this.hairShort = mk(geo.hairShort, N);
    this.hairLong = mk(geo.hairLong, N);
    this.hairTail = mk(geo.hairTail, N);
    this.beard = mk(geo.beard, N);
    this.glasses = mk(geo.glasses, N);
    this.beard.castShadow = this.glasses.castShadow = false;
    this.arms = mk(geo.arm, N * 2);
    this.legs = mk(geo.leg, N * 2);
    // Аксессуары: рюкзак, кепка, юбка, телефон в руке (снимают героя)
    this.bag = mk(geo.bag, N);
    this.cap = mk(geo.cap, N);
    this.skirt = mk(geo.skirt, N);
    this.phone = mk(geo.phone, N);
    this.bag.castShadow = this.cap.castShadow = this.phone.castShadow = false;
    // Одежда и вещи: голые предплечья (футболка), икры (шорты), пальто, полоски на кофте, шляпа,
    // пакет с покупками в левой руке, воздушный шарик у ребёнка
    this.bareArm = mk(geo.bareArm, N * 2);
    this.calf = mk(geo.calf, N * 2);
    // Ноги сидящего: бедро вперёд, голень вниз
    this.legSit = mk(geo.legSit, N * 2);
    this.calfSit = mk(geo.calfSit, N * 2);
    this.coat = mk(geo.coat, N);
    this.stripes = mk(geo.stripes, N);
    this.hat = mk(geo.hat, N);
    this.shop = mk(geo.shop, N);
    this.balloon = mk(geo.balloon, N);
    this.stripes.castShadow = this.shop.castShadow = this.balloon.castShadow = false;
    this.meshes = [this.torso, this.head, this.hairShort, this.hairLong, this.hairTail, this.beard, this.glasses, this.arms, this.legs, this.bag, this.cap, this.skirt, this.phone,
      this.bareArm, this.calf, this.legSit, this.calfSit, this.coat, this.stripes, this.hat, this.shop, this.balloon];
    for (const k of PAIRED) this[k].userData.paired = true;

    // Вспышки камер телефонов (селфи с героем)
    const fc = document.createElement('canvas');
    fc.width = fc.height = 64;
    const fg = fc.getContext('2d'), grd = fg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(230,240,255,0.6)'); grd.addColorStop(1, 'rgba(200,220,255,0)');
    fg.fillStyle = grd; fg.fillRect(0, 0, 64, 64);
    const fm = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(fc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.flashes = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(fm);
      s.visible = false;
      scene.add(s);
      this.flashes.push({ s, t: 0 });
    }
    this.selfieDir = new THREE.Vector3(0, 0, 1);

    this.list = [];
    this.heroCalm = 0; // сколько секунд герой спокойно стоит на земле
    const pick = (a) => new THREE.Color(a[Math.floor(Math.random() * a.length)]);
    for (let i = 0; i < N; i++) {
      const r = Math.random();
      const p = {
        slot: i, state: 'none', pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(),
        ang: new THREE.Vector3(), heading: 0, phase: Math.random() * 6, block: [0, 0], s: 0, dirSign: 1,
        speed: 1.4, timer: 0, from: new THREE.Vector3(), target: new THREE.Vector3(),
        h: Math.random() < 0.08 ? 0.6 + Math.random() * 0.14 : 0.9 + Math.random() * 0.18,   // рост (иногда — дети)
        hair: r < 0.35 ? 'long' : r < 0.92 ? 'short' : 'none',
        gesture: Math.random(),                           // кто показывает рукой, кто машет
        look: 0, armL: 0, armR: 0, wave: 0, phone: 0,
        w: 0.88 + Math.random() * 0.24,                  // телосложение
      };
      p.skirt = p.hair === 'long' && Math.random() < 0.5;
      // Часть длинноволосых — с хвостом; у взрослых коротко стриженных бывает борода; очки — у любого
      p.tail = p.hair === 'long' && Math.random() < 0.35;
      p.beard = p.hair === 'short' && p.h > 0.85 && Math.random() < 0.25;
      p.glasses = Math.random() < 0.18;
      p.bag = Math.random() < 0.22;
      p.cap = p.hair !== 'long' && Math.random() < 0.2;
      // Одежда: пальто, футболка (голые предплечья), шорты, кофта в полоску, шляпа; пакеты с покупками;
      // у части детей — воздушный шарик; бегуны в спортивном
      const kid = p.h < 0.8;
      p.coat = !p.skirt && Math.random() < 0.14;
      p.tee = !p.coat && Math.random() < 0.45;
      p.shorts = !p.skirt && !p.coat && Math.random() < (kid ? 0.5 : 0.2);
      p.stripes = !p.coat && Math.random() < 0.18;
      p.hat = !p.cap && Math.random() < 0.08;
      p.shop = !kid && Math.random() < 0.14;
      p.balloon = kid && Math.random() < 0.35;
      p.jog = !kid && !p.skirt && !p.coat && !p.bag && Math.random() < 0.08;
      if (p.jog) { p.tee = p.shorts = true; p.shop = p.hat = false; }
      const skin = pick(SKIN);
      const shirt = pick(p.jog ? SPORT : SHIRTS), pants = p.skirt ? (Math.random() < 0.5 ? skin : new THREE.Color(0x1c1a1c)) : pick(PANTS);
      // Цвета храним у человека: в кадр он попадает под разными номерами экземпляров
      p.cols = { shirt, pants, skin, hair: pick(HAIR), skirt: pick(SKIRTS), bag: pick(BAGS), cap: pick(SHIRTS),
        coat: pick(COATS), accent: pick(SHIRTS), hat: pick(HATS), shop: pick(SHOPS), balloon: pick(BALLOONS) };
      this.list.push(p);
    }
    this.drawN = 0;
    this.drawOwner = new Array(N).fill(null);
    for (const m of this.meshes) m.count = 0;
  }

  // Номер экземпляра для человека в этом кадре; цвета переписываем, только если номер сменил владельца
  drawSlot(p) {
    const i = this.drawN++;
    if (this.drawOwner[i] !== p) {
      this.drawOwner[i] = p;
      const c = p.cols;
      this.torso.setColorAt(i, c.shirt);
      const sleeve = p.coat ? c.coat : c.shirt;
      this.arms.setColorAt(i * 2, sleeve); this.arms.setColorAt(i * 2 + 1, sleeve);
      this.bareArm.setColorAt(i * 2, c.skin); this.bareArm.setColorAt(i * 2 + 1, c.skin);
      this.calf.setColorAt(i * 2, c.skin); this.calf.setColorAt(i * 2 + 1, c.skin);
      this.legSit.setColorAt(i * 2, c.pants); this.legSit.setColorAt(i * 2 + 1, c.pants);
      this.calfSit.setColorAt(i * 2, c.skin); this.calfSit.setColorAt(i * 2 + 1, c.skin);
      this.coat.setColorAt(i, c.coat); this.stripes.setColorAt(i, c.accent); this.hat.setColorAt(i, c.hat);
      this.shop.setColorAt(i, c.shop); this.balloon.setColorAt(i, c.balloon);
      this.legs.setColorAt(i * 2, c.pants); this.legs.setColorAt(i * 2 + 1, c.pants);
      this.head.setColorAt(i, c.skin);
      this.hairShort.setColorAt(i, c.hair); this.hairLong.setColorAt(i, c.hair);
      this.hairTail.setColorAt(i, c.hair); this.beard.setColorAt(i, c.hair);
      this.skirt.setColorAt(i, c.skirt);
      this.bag.setColorAt(i, c.bag);
      this.cap.setColorAt(i, c.cap);
      this.colorsDirty = true;
    }
    return i;
  }

  // Точка на тротуаре вокруг квартала по параметру s
  pathPoint(p, s, out) {
    const bx = -HALF + p.block[0] * CITY.block + 10, bz = -HALF + p.block[1] * CITY.block + 10;
    const L = CITY.block - 20;
    s = ((s % PERIM) + PERIM) % PERIM;
    const side = Math.floor(s / L), t = s - side * L;
    if (side === 0) out.set(bx + t, 0, bz);
    else if (side === 1) out.set(bx + L, 0, bz + t);
    else if (side === 2) out.set(bx + L - t, 0, bz + L);
    else out.set(bx, 0, bz + L - t);
    return out;
  }

  // Места, где люди задерживаются: скамейки (улиц и парков), остановки, тележки с едой.
  // Собираются при первом спавне (уличные вещи создаются после людей); сетка 40 м
  buildSpots() {
    const W = this.world;
    if (!W.street || !W.nature) return null;
    const grid = new Map();
    const put = (it, lx, lz, kind, y = 0, turn = 0) => {
      const c = Math.cos(it.rot), s = Math.sin(it.rot);
      const x = it.x + c * lx + s * lz, z = it.z - s * lx + c * lz;
      const key = Math.floor(x / 40) * 100000 + Math.floor(z / 40);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push({ x, z, rot: it.rot + turn, kind, y, occ: null, it });
    };
    for (const it of W.street.items) {
      if (it.type === 'bench') { put(it, -0.45, 0, 'sit', 0.5); put(it, 0.45, 0, 'sit', 0.5); }
      else if (it.type === 'stop') { put(it, -0.9, -0.55, 'sit', 0.55); put(it, 0.1, -0.55, 'sit', 0.55); put(it, 1.2, 0.3, 'wait'); put(it, -1.4, 0.4, 'wait'); }
      else if (it.type === 'cart') { put(it, 0.1, 0.8, 'vendor', 0, Math.PI); put(it, -0.2, -1.2, 'wait'); }
    }
    for (const it of W.nature.items) if (it.type === 'bench') { put(it, -0.45, 0, 'sit', 0.5); put(it, 0.45, 0, 'sit', 0.5); }
    return grid;
  }

  // Посадить человека на свободное место рядом с точкой (x, z)
  trySpot(p, x, z) {
    if (!this.spots) { this.spots = this.buildSpots(); if (!this.spots) return false; }
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40), free = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const sp of this.spots.get((cx + i) * 100000 + cz + j) || []) {
        if (sp.it.alive === false || (sp.occ && sp.occ.state === 'idle' && sp.occ.spot === sp)) continue;
        free.push(sp);
      }
    }
    if (!free.length) return false;
    const sp = free[Math.floor(Math.random() * free.length)];
    sp.occ = p; p.spot = sp; p.pose = sp.kind;
    p.state = 'idle';
    p.timer = sp.kind === 'vendor' ? 1e9 : 25 + Math.random() * 70;
    p.heading = sp.rot;
    p.pos.set(sp.x, 0, sp.z);
    p.pos.y = this.world.city.groundHeightAt(sp.x, sp.z, 1);
    return true;
  }

  spawn(p, focus) {
    for (let tries = 0; tries < 15; tries++) {
      const a = Math.random() * Math.PI * 2, r = 25 + Math.random() * Math.random() * (TRAFFIC.radius * 0.5);
      const x = focus.x + Math.cos(a) * r, z = focus.z + Math.sin(a) * r;
      const t = blockAt(x, z);
      // В сверхквартале гигантов обход квартала прошёл бы сквозь громаду
      if (t === BLOCK.EMPTY || t === BLOCK.RIVER || t === BLOCK.MEGA || superAt(x, z)) continue;
      // Часть людей сидит на скамейках, ждёт автобус, торгует у тележки
      if (!p.jog && Math.random() < 0.2 && this.trySpot(p, x, z)) return;
      p.block = [Math.floor((x + HALF) / CITY.block), Math.floor((z + HALF) / CITY.block)];
      p.s = Math.random() * PERIM;
      p.dirSign = Math.random() < 0.5 ? 1 : -1;
      p.speed = p.jog ? 2.6 + Math.random() * 0.8 : 1.1 + Math.random() * 0.7;
      p.state = 'walk';
      this.pathPoint(p, p.s, p.pos);
      p.pos.y = this.world.city.groundHeightAt(p.pos.x, p.pos.z, 1);
      // Иногда — двое-трое остановились поболтать на тротуаре
      if (!p.jog && Math.random() < 0.05) {
        const group = [p];
        for (const o of this.list) {
          if (group.length >= 2 + (Math.random() < 0.5 ? 1 : 0)) break;
          if (o.state === 'none' && o !== p && !o.jog) group.push(o);
        }
        if (group.length > 1) {
          const cx0 = p.pos.x, cz0 = p.pos.z, t = 20 + Math.random() * 40;
          group.forEach((o, k) => {
            const a = k / group.length * Math.PI * 2 + Math.random() * 0.4;
            o.state = 'idle'; o.pose = 'chat'; o.spot = null; o.timer = t + Math.random() * 5;
            o.pos.set(cx0 + Math.sin(a) * 0.65, p.pos.y, cz0 + Math.cos(a) * 0.65);
            o.heading = a + Math.PI;
          });
          return;
        }
      }
      // Иногда — парочка: второй идёт рядом, держась за руку
      if (Math.random() < 0.16) {
        const q = this.list.find((o) => o.state === 'none' && o !== p);
        if (q && !p.jog) {
          q.state = 'walk'; q.lead = p; p.mate = q;
          q.block = p.block.slice(); q.s = p.s; q.dirSign = p.dirSign; q.speed = p.speed = 1.0 + Math.random() * 0.3;
          q.pos.copy(p.pos);
        }
      }
      return;
    }
  }

  scare(p, from, time = 6) {
    if (p.state === 'walk' || p.state === 'flee' || p.state === 'watch' || p.state === 'gather') {
      p.state = 'flee';
      p.from.copy(from);
      p.timer = time + Math.random() * 3;
      p.speed = 5.5 + Math.random() * 2.5;
    }
  }

  knock(p, vel) {
    if (p.state === 'held') return;
    p.state = 'fly';
    p.vel.copy(vel);
    p.ang.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 10);
    if (!(p.quat.lengthSq() > 0)) p.quat.identity();
    p.quat.setFromAxisAngle(UP, p.heading);
  }

  impulse(center, radius, force) {
    for (const p of this.list) {
      if (p.state === 'none' || p.state === 'held') continue;
      const d = p.pos.distanceTo(center);
      if (d < radius) {
        const k = 1 - d / radius;
        const dir = _v.subVectors(p.pos, center).setY(0);
        if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        dir.normalize();
        const f = Math.min(40, force * k);
        if (f > 3) this.knock(p, new THREE.Vector3(dir.x * f, f * 0.5 + 3, dir.z * f));
        else if (force > 8) this.scare(p, center);
      } else if (force > 25 && d < radius * 3 + 40) this.scare(p, center);
    }
    // Слабые толчки (мягкая посадка, шаги) не мешают людям подойти к герою
    if (force > 25) this.heroCalm = 0;
  }

  hit(center, radius, vel) {
    let any = false;
    for (const p of this.list) {
      if (p.state === 'none' || p.state === 'held') continue;
      if (_v.copy(p.pos).setY(p.pos.y + 1).distanceTo(center) > radius + 0.6) continue;
      // Аккуратно: герой сдерживает силу против людей
      this.knock(p, vel.clone().clampLength(0, 25).add(new THREE.Vector3(0, 6, 0)));
      any = true;
    }
    return any;
  }

  findGrabbable(pos, range) {
    let best = null, bestD = range;
    for (const p of this.list) {
      if (p.state === 'none' || p.state === 'held') continue;
      const d = p.pos.distanceTo(pos);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best ? { ref: best, dist: bestD } : null;
  }

  // Испугать всех в радиусе (без толчков) — например, от лазера
  scareAround(center, r) {
    for (const p of this.list) if (p.state !== 'none' && p.pos.distanceTo(center) < r) this.scare(p, center, 4);
    this.heroCalm = 0;
  }

  // Появиться в точке и сразу убегать (например, загорающий вскочил от взрыва)
  spawnAt(pos, from) {
    const p = this.list.find((q) => q.state === 'none');
    if (!p) return;
    p.pos.copy(pos);
    p.block = [Math.floor((pos.x + HALF) / CITY.block), Math.floor((pos.z + HALF) / CITY.block)];
    p.state = 'walk';
    this.scare(p, from, 6);
  }

  // Герой идёт сквозь толпу — люди мягко расступаются (без падений)
  nudge(center, r) {
    for (const p of this.list) {
      if (p.state === 'none' || p.state === 'held' || p.state === 'fly' || p.state === 'down') continue;
      const dx = p.pos.x - center.x, dz = p.pos.z - center.z, d = Math.hypot(dx, dz);
      if (d >= r || Math.abs(p.pos.y - center.y) > 2.5) continue;
      const k = (r - d) / Math.max(d, 0.05);
      p.pos.x += dx * k; p.pos.z += dz * k;
    }
  }

  // ---------------------------------------------------------------- общение с героем
  findDown(pos, r) {
    let best = null, bd = r;
    for (const p of this.list) {
      if (p.state !== 'down') continue;
      const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  countNear(pos, r) {
    let n = 0;
    for (const p of this.list) {
      if ((p.state === 'walk' || p.state === 'watch' || p.state === 'gather') && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < r) n++;
    }
    return n;
  }

  // Герой подаёт руку: человек встаёт, благодарит и машет
  helpUp(p, hero) {
    p.pos.y = this.world.city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
    p.heading = Math.atan2(hero.x - p.pos.x, hero.z - p.pos.z);
    this.backToWalk(p);
    p.thankT = 3;
    this.world.soundscape?.thanks?.(p.pos.clone().setY(p.pos.y + 1.6));
    this.world.animals?.spawnHeart(p.pos.x, p.pos.y + 2.0 * p.h, p.pos.z);
  }

  // Герой здоровается: люди машут в ответ, радуются, снимают; двое подходят сделать селфи
  greet(center, camPos) {
    this.selfieDir.set(camPos.x - center.x, 0, camPos.z - center.z);
    if (this.selfieDir.lengthSq() < 1e-4) this.selfieDir.set(0, 0, 1);
    this.selfieDir.normalize();
    const near = [];
    for (const p of this.list) {
      if (p.state !== 'walk' && p.state !== 'watch' && p.state !== 'gather') continue;
      const d = Math.hypot(p.pos.x - center.x, p.pos.z - center.z);
      if (d > 16) continue;
      p.greetT = 2.2 + Math.random() * 1.5;
      near.push([d, p]);
    }
    near.sort((a, b) => a[0] - b[0]);
    let side = Math.random() < 0.5 ? 1 : -1;
    for (const [d, p] of near.slice(0, 2)) {
      if (d > 10 || p.lead || p.mate || p.dog) continue;
      p.state = 'selfie'; p.timer = 4.2; p.flashed = false; p.selfieSide = side; side = -side;
    }
    if (near.length) this.world.soundscape?.cheer(Math.min(1, near.length / 12) * 0.6, center.clone().setY(center.y + 1.5));
  }

  flash(pos) {
    const f = this.flashes.find((q) => q.t <= 0) || this.flashes[0];
    f.t = 0.22;
    f.s.position.copy(pos);
    f.s.visible = true;
    this.world.soundscape?.shutter?.(pos);
  }

  // Поклонник в толпе прямо перед героем — для автографа (E)
  findFan(pos, facing, r) {
    let best = null, bd = r;
    for (const p of this.list) {
      if (p.state !== 'gather' || p.lead || p.mate) continue;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d < bd && d > 0.5 && (dx * facing.x + dz * facing.z) / d > 0.55 && Math.abs(p.pos.y - pos.y) < 2) { bd = d; best = p; }
    }
    return best;
  }

  // Автограф: поклонник счастлив — машет, сердечко, вспышка телефона
  autograph(p, hero) {
    p.heading = Math.atan2(hero.x - p.pos.x, hero.z - p.pos.z);
    p.greetT = 3.5;
    p.gesture = 0.8;
    const W = this.world;
    W.soundscape?.thanks?.(p.pos.clone().setY(p.pos.y + 1.6));
    W.soundscape?.cheer?.(0.25, p.pos.clone().setY(p.pos.y + 1.6));
    W.animals?.spawnHeart(p.pos.x, p.pos.y + 2.0 * p.h, p.pos.z);
    setTimeout(() => W.animals?.spawnHeart(p.pos.x, p.pos.y + 2.1 * p.h, p.pos.z), 500);
  }

  // Бережно поставить (E): на земле — идёт дальше и машет; на крыше — стоит там и смотрит вокруг
  put(p, pos, heading, roof) {
    p.pos.copy(pos);
    p.vel.set(0, 0, 0);
    p.heading = heading;
    if (roof) { p.state = 'stand'; p.timer = 0; }
    else { this.backToWalk(p); p.thankT = 3; }
    this.world.soundscape?.thanks?.(p.pos.clone().setY(p.pos.y + 1.6));
  }

  // Актёр сцены (scenes.js): стоит и двигается, как велит сцена (поза — в p.act); не исчезает вдали
  spawnActor(pos, heading) {
    // Свободного нет — берём самого дальнего от камеры прохожего (он и так почти не виден)
    let p = this.list.find((q) => q.state === 'none' && !q.lead && !q.mate);
    if (!p && this.camPos) {
      let bd = 0;
      for (const q of this.list) {
        if (q.state !== 'walk' || q.lead || q.mate || q.dog) continue;
        const d = q.pos.distanceToSquared(this.camPos);
        if (d > bd) { bd = d; p = q; }
      }
    }
    if (!p) return null;
    p.state = 'actor';
    p.pos.copy(pos);
    p.heading = heading;
    p.act = {};
    p.lead = p.mate = null;
    p.greetT = p.thankT = p.waitT = 0;
    return p;
  }

  release(p) { if (p.state === 'actor') { this.backToWalk(p); p.act = null; } }

  hold(p) { p.state = 'held'; p.vel.set(0, 0, 0); }
  setHeld(p, pos, facingQuat) {
    p.pos.copy(pos).add(new THREE.Vector3(0, -0.6, 0));
    p.quat.copy(facingQuat).multiply(_q.setFromAxisAngle(RX, Math.PI / 2));
  }
  throwObj(p, vel) { this.knock(p, vel.clone().clampLength(0, 45)); }

  // Повернуться лицом к точке (плавно)
  face(p, x, z, dt, k = 4) {
    const want = Math.atan2(x - p.pos.x, z - p.pos.z);
    const dh = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
    p.heading += dh * Math.min(1, dt * k);
  }

  backToWalk(p) {
    p.state = 'walk';
    p.speed = p.jog ? 2.6 + Math.random() * 0.8 : 1.1 + Math.random() * 0.7;
    p.block = [Math.floor((p.pos.x + HALF) / CITY.block), Math.floor((p.pos.z + HALF) / CITY.block)];
    p.s = this.nearestS(p);
  }

  update(dt, player) {
    // Тихий город (финал боя): на руинах никого
    if (this.calm) { this.clear(); return; }
    const city = this.world.city, focus = player.pos;
    // Рисуем только тех, кто в кадре (и всех рядом); остальные не тратят видеокарту
    this.drawN = 0;
    const cam = this.world.camera;
    if (cam) {
      _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_pv);
      this.camPos = cam.position;
    }
    const inGrid = Math.abs(focus.x) < HALF + 300 && Math.abs(focus.z) < HALF + 300 && focus.y < 2000;
    const pSpeed = player.vel.length();
    // Герой стоит на земле спокойно — люди подходят посмотреть
    this.heroCalm = player.grounded && pSpeed < 4 && !player.held ? this.heroCalm + dt : 0;
    const gatherOn = this.heroCalm > 1.0;
    // Толпа держится, пока герой рядом на земле (ходит, бьёт воздух — неважно) или висит низко;
    // расходится только когда он улетел или умчался
    const heroLow = player.grounded || player.pos.y - (player.groundY || 0) < 8;
    const crowdKeep = heroLow && pSpeed < 30;
    const hoverOn = !player.grounded && pSpeed < 30;
    // Толпа вокруг героя — не больше ~28 человек (остальные смотрят издали или идут дальше)
    const room = (this.gatherCount || 0) < 28;
    let gathering = 0;

    for (const p of this.list) {
      if (p.state === 'none') {
        if (p.frozenT) this.thaw(p);
        if (inGrid && Math.random() < 0.08) this.spawn(p, focus);
        if (p.state === 'none') { this.hide(p); continue; }
      }
      const dist = p.pos.distanceTo(focus);
      if ((dist > TRAFFIC.radius * 0.6 || !inGrid) && p.state !== 'held' && p.state !== 'actor') { p.state = 'none'; this.hide(p); continue; }
      // В инее от холодного дыхания: стоит как статуя, потом оттаивает и идёт дальше
      if (p.frozenT > 0) {
        // Сбили, взяли в руки, позвала сцена — лёд слетает сразу
        p.frozenT = p.state === 'fly' || p.state === 'held' || p.state === 'actor' ? 0 : p.frozenT - dt;
        if (p.frozenT > 0) { this.write(p, 0, 0); continue; }
        this.thaw(p);
      }
      const dx = focus.x - p.pos.x, dz = focus.z - p.pos.z, flat = Math.hypot(dx, dz), above = focus.y - p.pos.y;

      // Испугались пролетающего рядом героя
      if ((p.state === 'walk' || p.state === 'watch' || p.state === 'gather' || p.state === 'idle') && dist < 20 && pSpeed > 70) this.scare(p, focus);

      // Реакции на героя
      // Испуг проходит, если герой спокойно стоит рядом — люди возвращаются посмотреть
      if (p.state === 'flee' && this.heroCalm > 3 && flat < 70) p.state = 'walk';
      if (p.state === 'walk') {
        if (gatherOn && room && flat < 70 && Math.random() < dt * 1.2) {
          p.state = 'gather';
          this.gatherCount = (this.gatherCount || 0) + 1;
          // Место в толпе — угол и расстояние от героя (толпа следует за ним)
          p.ga = Math.atan2(-dx, -dz) + (Math.random() - 0.5) * 2.2;
          p.gr = 5 + Math.random() * 7;
          p.speed = 1.5 + Math.random() * 0.6;
        } else if (hoverOn && flat < 90 && above > 2.5 && above < 250 && Math.random() < dt * 2) {
          p.state = 'watch';
          p.timer = 3 + Math.random() * 4;
        }
      }

      let swing = 0, armSwing = 0;
      let lookT = 0, armLT = 0, armRT = 0, waveT = 0, phoneT = 0;
      // Пара: если ведущий ушёл с прогулки (толпа, испуг) — пара распадается
      if (p.lead && (p.lead.state !== 'walk' || p.state !== 'walk' || p.lead.mate !== p)) { if (p.lead.mate === p) p.lead.mate = null; p.lead = null; }
      if (p.mate && p.mate.lead !== p) p.mate = null;
      p.holdSide = p.lead ? 1 : p.mate ? -1 : 0;
      if (p.state === 'walk' && (p.waitT > 0 || p.thankT > 0 || p.greetT > 0)) {
        // Ждём, пока герой гладит нашу собаку; благодарим за помощь; отвечаем на приветствие
        p.waitT = (p.waitT || 0) - dt;
        p.thankT = (p.thankT || 0) - dt;
        p.greetT = (p.greetT || 0) - dt;
        this.face(p, focus.x, focus.z, dt, 3);
        lookT = 0.15;
        if (p.thankT > 0) { armRT = -2.9; waveT = 1; }
      } else if (p.state === 'walk' && p.lead) {
        // Идём справа от ведущего, шаг в шаг, держась за руки
        const L = p.lead, rx = -Math.cos(L.heading), rz = Math.sin(L.heading);
        p.pos.x += (L.pos.x + rx * 0.62 - p.pos.x) * Math.min(1, dt * 6);
        p.pos.z += (L.pos.z + rz * 0.62 - p.pos.z) * Math.min(1, dt * 6);
        p.pos.y = L.pos.y;
        p.heading = L.heading;
        p.phase = L.phase + 0.4;
        swing = Math.sin(p.phase) * 0.45;
        armSwing = -swing * 0.5;
        p.s = L.s;
      } else if (p.state === 'walk') {
        p.s += p.speed * p.dirSign * dt;
        const target = this.pathPoint(p, p.s, _v);
        const ahead = this.pathPoint(p, p.s + p.dirSign, _v2);
        // Если сошли с маршрута (после бегства/толпы) — возвращаемся обычным шагом, без рывка
        const ox = target.x - p.pos.x, oz = target.z - p.pos.z, od = Math.hypot(ox, oz);
        const back = Math.min(od, p.speed * 1.5 * dt);
        if (od > 1e-4) { p.pos.x += ox / od * back; p.pos.z += oz / od * back; }
        p.heading = od > 1.5 ? Math.atan2(ox, oz) : Math.atan2(ahead.x - target.x, ahead.z - target.z);
        if (od > 1.5) p.s -= p.speed * p.dirSign * dt * 0.7; // пока догоняем маршрут, точка на нём почти ждёт
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
        // Бегун — шире шаг, согнутые руки и лёгкое подпрыгивание
        p.phase += dt * p.speed * (p.jog ? 3.0 : 4.5);
        swing = Math.sin(p.phase) * (p.jog ? 0.75 : 0.5);
        armSwing = -swing * (p.jog ? 0.9 : 0.7);
        if (p.jog) { armLT = armRT = -0.7; p.pos.y += Math.abs(Math.cos(p.phase)) * 0.06; }
        if (p.balloon) armRT = -0.6;
      } else if (p.state === 'idle') {
        // Сидят на скамейке, ждут автобус, болтают, торгуют у тележки
        p.timer -= dt;
        p.phase += dt;
        const ph = p.phase + p.slot;
        if (p.pose === 'sit') {
          armLT = armRT = -0.75;
          if (p.gesture < 0.3) { armRT = -1.3; phoneT = 1; lookT = -0.3; }
          else if (p.gesture > 0.8) p.heading = p.spot.rot + Math.sin(ph * 0.25) * 0.5;
        } else if (p.pose === 'wait') {
          if (p.gesture < 0.5) { armRT = -1.45; phoneT = 1; lookT = -0.3; }
          else p.heading = p.spot.rot + Math.sin(ph * 0.3) * 0.7;
        } else if (p.pose === 'vendor') {
          armLT = -0.9 + Math.sin(ph * 2.1) * 0.15; armRT = -0.9 + Math.sin(ph * 1.7 + 1) * 0.2;
        } else {
          // Разговор: кто-то жестикулирует, кто-то кивает
          if (Math.sin(ph * 0.9) > 0.4) { armRT = -0.5 - Math.max(0, Math.sin(ph * 5)) * 0.3; armLT = -0.25; }
          lookT = 0.05 + Math.sin(ph * 2.3) * 0.04;
        }
        if (p.balloon) armRT = -0.6;
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 2) + (p.pose === 'sit' ? p.spot.y - HIP_Y * p.h : 0);
        if (p.timer <= 0) { if (p.pose === 'sit') p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 2); this.backToWalk(p); }
      } else if (p.state === 'watch') {
        // Остановились, смотрят вверх; кто-то показывает пальцем
        p.timer -= dt;
        this.face(p, focus.x, focus.z, dt, 3);
        lookT = Math.min(1.1, Math.atan2(Math.max(0, above - 1.5), Math.max(flat, 1)));
        if (p.gesture < 0.35) armRT = -2.4 - lookT * 0.4;
        else if (p.gesture < 0.6) { armRT = -1.45 - lookT * 0.75; phoneT = 1; } // снимают на телефон
        if (p.timer <= 0 || !hoverOn || flat > 100) this.backToWalk(p);
      } else if (p.state === 'gather') {
        gathering++;
        p.target.set(focus.x + Math.sin(p.ga) * p.gr, 0, focus.z + Math.cos(p.ga) * p.gr);
        const tx = p.target.x - p.pos.x, tz = p.target.z - p.pos.z, td = Math.hypot(tx, tz);
        if (td > 0.4) {
          // Догоняют героя: быстрее, если он далеко ушёл
          const step = Math.min(td, p.speed * (td > 6 ? 2.2 : 1) * dt);
          const nx = p.pos.x + tx / td * step, nz = p.pos.z + tz / td * step;
          if (!city.segAt(_v.set(nx, p.pos.y + 1, nz), 0.4)) { p.pos.x = nx; p.pos.z = nz; } else p.gr = Math.max(3, p.gr - dt * 3);
          p.heading = Math.atan2(tx, tz);
          p.phase += dt * p.speed * 4.5;
          swing = Math.sin(p.phase) * 0.5;
          armSwing = -swing * 0.7;
        } else {
          // Стоят вокруг героя: смотрят на него, переминаются, кто-то машет
          this.face(p, focus.x, focus.z, dt, 3);
          lookT = Math.atan2(Math.max(0, above + 1.0), Math.max(flat, 1)) * 0.6;
          p.phase += dt;
          if (p.gesture > 0.7) { armRT = -2.9; waveT = 1; }
          else if (p.gesture < 0.15) armRT = -2.2;          // показывает
          else if (p.gesture < 0.45) { armRT = -1.5; phoneT = 1; } // снимает героя
        }
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
        if (!crowdKeep || flat > 60) this.backToWalk(p);
      } else if (p.state === 'selfie') {
        // Селфи с героем: встаёт рядом, лицом к «камере», телефон в вытянутой руке — вспышка
        p.timer -= dt;
        const D = this.selfieDir, rx = D.z, rz = -D.x;
        p.target.set(focus.x + rx * 0.8 * p.selfieSide + D.x * 0.2, 0, focus.z + rz * 0.8 * p.selfieSide + D.z * 0.2);
        const tx = p.target.x - p.pos.x, tz = p.target.z - p.pos.z, td = Math.hypot(tx, tz);
        if (td > 0.25 && p.timer > 1.8) {
          const step = Math.min(td, 2.4 * dt);
          const nx = p.pos.x + tx / td * step, nz = p.pos.z + tz / td * step;
          if (!city.segAt(_v.set(nx, p.pos.y + 1, nz), 0.4)) { p.pos.x = nx; p.pos.z = nz; }
          p.heading = Math.atan2(tx, tz);
          p.phase += dt * 11;
          swing = Math.sin(p.phase) * 0.5;
          armSwing = -swing * 0.7;
        } else {
          const want = Math.atan2(D.x, D.z);
          p.heading += Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading)) * Math.min(1, dt * 6);
          armRT = -2.3; phoneT = 1; lookT = 0.3;
          // Свободной рукой — «знак мира» или обнимает героя за плечо
          armLT = p.selfieSide > 0 ? -2.4 : -0.6;
          if (!p.flashed && p.timer < 1.3) {
            p.flashed = true;
            this.flash(_v.set(p.pos.x + Math.sin(p.heading) * 0.5, p.pos.y + 1.95 * p.h, p.pos.z + Math.cos(p.heading) * 0.5).clone());
          }
        }
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
        if (p.timer <= 0) { this.backToWalk(p); p.greetT = 1.5; }
      } else if (p.state === 'flee') {
        p.timer -= dt;
        const away = _v.subVectors(p.pos, p.from).setY(0);
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        const want = Math.atan2(away.x, away.z) + Math.sin(p.phase * 0.3 + p.slot) * 0.4;
        const dh = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
        p.heading += dh * Math.min(1, dt * 5);
        const nx = p.pos.x + Math.sin(p.heading) * p.speed * dt, nz = p.pos.z + Math.cos(p.heading) * p.speed * dt;
        if (city.segAt(_v.set(nx, p.pos.y + 1, nz), 0.4)) p.heading += Math.PI / 2;
        else { p.pos.x = nx; p.pos.z = nz; }
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
        p.phase += dt * p.speed * 2.2;
        swing = Math.sin(p.phase) * 0.9;
        // Бегут, размахивая руками; некоторые прикрывают голову
        if (p.gesture < 0.3) { armLT = -2.6; armRT = -2.6; } else armSwing = -swing * 1.2;
        if (p.timer <= 0) this.backToWalk(p);
      } else if (p.state === 'fly') {
        p.vel.y -= DEBRIS.gravity * 0.8 * dt;
        p.pos.addScaledVector(p.vel, dt);
        _e.set(p.ang.x * dt, p.ang.y * dt, p.ang.z * dt);
        p.quat.multiply(_q.setFromEuler(_e));
        if (city.segAt(_v.copy(p.pos).setY(p.pos.y + 0.8), 0.3)) { p.vel.x *= -0.3; p.vel.z *= -0.3; p.pos.addScaledVector(p.vel, dt * 2); }
        const gy = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 0.5);
        armLT = -2.8; armRT = -2.8;
        if (p.pos.y <= gy) {
          p.pos.y = gy;
          if (Math.abs(p.vel.y) > 6) { p.vel.y *= -0.3; p.vel.x *= 0.6; p.vel.z *= 0.6; }
          else {
            p.state = 'down';
            p.timer = 2.5 + Math.random() * 3;
            p.quat.setFromAxisAngle(UP, Math.random() * 6.28).multiply(_q.setFromAxisAngle(RX, Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1)));
          }
        }
      } else if (p.state === 'stand') {
        // Поставлен героем на крышу: оглядывается, машет, когда герой рядом; крыша рухнула — падает
        p.timer += dt;
        if (flat < 30 && Math.abs(above) < 20) { this.face(p, focus.x, focus.z, dt, 3); if (flat < 16) { armRT = -2.9; waveT = 1; } }
        else p.heading += Math.sin(p.timer * 0.4 + p.slot) * dt * 0.5;
        lookT = 0.1;
        const gy = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1);
        if (gy < p.pos.y - 0.6) this.knock(p, _v.set(0, 0, 0).clone());
      } else if (p.state === 'actor') {
        const A = p.act || {};
        lookT = A.look || 0; armLT = A.armL || 0; armRT = A.armR || 0; waveT = A.wave || 0; phoneT = A.phone || 0;
        if (A.walk) {
          p.phase += dt * A.walk * 4.5;
          swing = Math.sin(p.phase) * 0.5;
          armSwing = -swing * 0.7;
        } else p.phase += dt;
      } else if (p.state === 'down') {
        p.timer -= dt;
        p.pos.y = city.groundHeightAt(p.pos.x, p.pos.z, p.pos.y + 1) + 0.15;
        if (p.timer <= 0) { p.state = 'walk'; p.pos.y -= 0.15; this.scare(p, focus, 8); }
      }
      // Ответ на приветствие героя: машут, радуются (руки вверх) или снимают на телефон
      if (p.greetT > 0) {
        if (p.state !== 'walk') p.greetT -= dt;
        if (p.state === 'walk' || p.state === 'watch' || p.state === 'gather') {
          if (p.gesture > 0.5) { armRT = -2.9; waveT = 1; }
          else if (p.gesture < 0.25) { armLT = -2.7; armRT = -2.7; }
          else { armRT = -1.5; phoneT = 1; }
        }
      }
      if (p.state === 'walk' || p.state === 'watch' || p.state === 'gather' || p.state === 'flee' || p.state === 'selfie' || p.state === 'stand' || p.state === 'actor' || p.state === 'idle') p.quat.setFromAxisAngle(UP, p.heading);
      // Плавные переходы жестов
      const k = Math.min(1, dt * 6);
      p.look += (lookT - p.look) * k;
      p.armL += (armLT - p.armL) * k;
      p.armR += (armRT - p.armR) * k;
      p.wave += (waveT - p.wave) * k;
      p.phone += (phoneT - p.phone) * k;
      this.write(p, swing, armSwing);
    }
    this.gatherCount = gathering;
    for (const f of this.flashes) {
      if (f.t <= 0) continue;
      f.t -= dt;
      const k = Math.max(0, f.t / 0.22);
      f.s.scale.setScalar(0.6 + 1.6 * k);
      f.s.material.opacity = k;
      if (f.t <= 0) f.s.visible = false;
    }
    for (const m of this.meshes) {
      m.count = m.userData.paired ? this.drawN * 2 : this.drawN;
      m.instanceMatrix.needsUpdate = true;
      if (this.colorsDirty && m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.colorsDirty = false;
  }

  nearestS(p) {
    let best = 0, bestD = Infinity;
    for (let s = 0; s < PERIM; s += 4) {
      const d = this.pathPoint(p, s, _v).distanceToSquared(p.pos);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  write(p, swing, armSwing) {
    if (this.camPos && p.pos.distanceTo(this.camPos) > ALWAYS_NEAR) {
      _sph.center.set(p.pos.x, p.pos.y + 1, p.pos.z);
      if (!_frustum.intersectsSphere(_sph)) return;
    }
    const slot = this.drawSlot(p);
    const w = p.w || 1;
    _m.compose(p.pos, p.quat, _s.set(p.h * w, p.h, p.h * w));
    this.torso.setMatrixAt(slot, _m);
    this.bag.setMatrixAt(slot, p.bag ? _m : _zero);
    const sit = p.state === 'idle' && p.pose === 'sit';
    this.skirt.setMatrixAt(slot, p.skirt && !sit ? _m : _zero);
    this.coat.setMatrixAt(slot, p.coat ? _m : _zero);
    this.stripes.setMatrixAt(slot, p.stripes ? _m : _zero);
    this.balloon.setMatrixAt(slot, p.balloon ? _m : _zero);
    // Голова (с волосами) наклоняется назад, когда человек смотрит вверх; ширина плеч её не растягивает
    _m2.compose(_v.set(0, NECK_Y, 0), _q2.setFromAxisAngle(RX, -p.look), _s.set(1 / w, 1, 1 / w)).premultiply(_m);
    this.head.setMatrixAt(slot, _m2);
    this.hairShort.setMatrixAt(slot, p.hair === 'short' && !p.cap ? _m2 : _zero);
    this.hairLong.setMatrixAt(slot, p.hair === 'long' && !p.tail ? _m2 : _zero);
    this.hairTail.setMatrixAt(slot, p.hair === 'long' && p.tail ? _m2 : _zero);
    this.beard.setMatrixAt(slot, p.beard ? _m2 : _zero);
    this.glasses.setMatrixAt(slot, p.glasses ? _m2 : _zero);
    this.cap.setMatrixAt(slot, p.cap ? _m2 : _zero);
    this.hat.setMatrixAt(slot, p.hat ? _m2 : _zero);
    _s.set(1 / w, 1, 1 / w);
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      _m2.compose(_v.set(side * 0.1, HIP_Y, 0), _q2.setFromAxisAngle(RX, sit ? 0 : swing * side), _s);
      _m2.premultiply(_m);
      this.legs.setMatrixAt(slot * 2 + k, sit ? _zero : _m2);
      this.calf.setMatrixAt(slot * 2 + k, p.shorts && !sit ? _m2 : _zero);
      this.legSit.setMatrixAt(slot * 2 + k, sit ? _m2 : _zero);
      this.calfSit.setMatrixAt(slot * 2 + k, sit && p.shorts ? _m2 : _zero);
      // Руки: размах при ходьбе, жесты (поднять, показать, помахать)
      const lift = side > 0 ? p.armL : p.armR;
      let rx = (side < 0 && p.balloon ? 0 : armSwing * side) + lift, rz = 0;
      // Держатся за руки: рука тянется к партнёру
      if (p.holdSide === side && lift === 0) { rx = -0.12; rz = side * 0.38; }
      if (side < 0 && p.wave > 0.01) rz = -(0.35 + Math.sin(p.phase * 9) * 0.35) * p.wave;
      _e.set(rx, 0, rz + side * 0.06);
      _m2.compose(_v.set(side * 0.215, SHOULDER_Y, 0), _q2.setFromEuler(_e), _s);
      this.arms.setMatrixAt(slot * 2 + k, _m2.premultiply(_m));
      this.bareArm.setMatrixAt(slot * 2 + k, p.tee ? _m2 : _zero);
      if (side < 0) this.phone.setMatrixAt(slot, p.phone > 0.4 ? _m2 : _zero);
      else this.shop.setMatrixAt(slot, p.shop && p.state !== 'idle' ? _m2 : _zero);
    }
  }

  // Холодное дыхание: кто в конусе (o, d, длина len, раскрытие spread), покрывается инеем на time секунд
  freezeCone(o, d, len, spread, time) {
    let any = false;
    for (const p of this.list) {
      if (p.state === 'none' || p.state === 'held' || p.state === 'fly' || p.state === 'actor') continue;
      const along = _v.set(p.pos.x - o.x, p.pos.y + 1 - o.y, p.pos.z - o.z).dot(d);
      if (along < 0 || along > len + 2) continue;
      if (_v.addScaledVector(d, -along).length() > 1.2 + along * spread) continue;
      if (!(p.frozenT > 0)) {
        if (!p.iceCols) {
          p.warmCols = p.cols;
          p.iceCols = {};
          for (const k in p.cols) p.iceCols[k] = p.cols[k].clone().lerp(ICE, 0.72);
        }
        p.cols = p.iceCols;
        p.vel?.set(0, 0, 0);
        any = true;
        this.world.sparks.burst(_v2.set(p.pos.x, p.pos.y + 1, p.pos.z), 4, { size: [0.06, 0.18], speed: 2, life: [0.3, 0.7], color: 0xdaf2ff });
      }
      p.frozenT = Math.max(p.frozenT || 0, time);
    }
    if (any) this.drawOwner.fill(null);
  }

  thaw(p) {
    p.frozenT = 0;
    if (p.warmCols) { p.cols = p.warmCols; this.drawOwner.fill(null); }
  }

  // Неактивные просто не попадают в кадр (см. write)
  hide() {}

  clear() {
    for (const p of this.list) { if (p.frozenT) this.thaw(p); p.state = 'none'; }
    for (const m of this.meshes) m.count = 0;
  }
}

// Материал людей: атрибут tint решает, какие части берут цвет экземпляра
// (одежда, кожа, волосы), а какие остаются своего цвета (кисти, обувь)
export function createPeopleMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;')
      .replace('#include <color_vertex>', `
        vColor.rgb = color.rgb;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, tint);
        #endif`);
  };
  return mat;
}

// Человек из частей. Точки вращения: ноги — в бедре, руки — в плече, голова — в основании шеи.
export function makePersonGeometry() {
  const part = (geo, color, tint) => {
    if (geo.index) geo = geo.toNonIndexed();
    const c = new THREE.Color(color), n = geo.attributes.position.count;
    const a = new Float32Array(n * 3), t = new Float32Array(n).fill(tint);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(t, 1));
    geo.deleteAttribute('uv');
    return geo;
  };
  const merge = (list) => mergeGeometries(list);
  const S = (r, w, h, sx, sy, sz, x, y, z) => new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz).translate(x, y, z);
  // Торс: грудь шире талии, округлые плечи, воротник, ремень с пряжкой, таз, молния куртки
  const torso = merge([
    part(new THREE.CylinderGeometry(0.2, 0.165, 0.42, 12).scale(1, 1, 0.62).translate(0, 1.22, 0), 0xffffff, 1),
    part(S(0.2, 12, 5, 1.05, 0.45, 0.62, 0, 1.42, 0), 0xffffff, 1),
    part(S(0.075, 8, 6, 1, 0.9, 1, 0.19, 1.395, 0), 0xffffff, 1),
    part(S(0.075, 8, 6, 1, 0.9, 1, -0.19, 1.395, 0), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.06, 0.075, 0.05, 10).scale(1, 1, 0.9).translate(0, 1.47, 0.005), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.168, 0.168, 0.045, 12).scale(1, 1, 0.66).translate(0, 1.02, 0), 0x2a2420, 0),
    part(new THREE.BoxGeometry(0.045, 0.035, 0.012).translate(0, 1.02, 0.112), 0xb8a878, 0),
    part(new THREE.CylinderGeometry(0.165, 0.175, 0.17, 12).scale(1, 1, 0.68).translate(0, 0.94, 0), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.008, 0.36, 0.006).translate(0, 1.23, 0.126), 0x3a3a3c, 0),
  ]);
  // Голова: шея, череп, скулы, нос, уши; лицо — белки и радужки глаз, брови, губы, подбородок
  const eye = (sx) => [
    part(S(0.013, 8, 6, 1.25, 0.8, 0.5, sx * 0.034, 0.182, 0.096), 0xf2efe8, 0),
    part(S(0.0075, 6, 5, 1, 1, 0.5, sx * 0.034, 0.182, 0.1015), 0x2a1c14, 0),
    part(new THREE.BoxGeometry(0.03, 0.006, 0.01).translate(sx * 0.034, 0.1925, 0.097), 0xffffff, 1),
  ];
  const head = merge([
    part(new THREE.CylinderGeometry(0.048, 0.056, 0.1, 8).translate(0, 0.03, 0), 0xffffff, 1),
    part(S(0.1, 14, 10, 0.88, 1.08, 1, 0, 0.17, 0.005), 0xffffff, 1),
    part(S(0.045, 8, 6, 1, 0.8, 0.7, 0.045, 0.14, 0.06), 0xffffff, 1),
    part(S(0.045, 8, 6, 1, 0.8, 0.7, -0.045, 0.14, 0.06), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.022, 0.05, 0.03).translate(0, 0.16, 0.098), 0xffffff, 1),
    part(S(0.016, 6, 5, 1.2, 0.9, 1, 0, 0.14, 0.11), 0xffffff, 1),
    part(S(0.024, 6, 5, 0.45, 1, 0.8, 0.088, 0.16, 0), 0xffffff, 1),
    part(S(0.024, 6, 5, 0.45, 1, 0.8, -0.088, 0.16, 0), 0xffffff, 1),
    ...eye(1), ...eye(-1),
    part(new THREE.BoxGeometry(0.034, 0.008, 0.008).rotateZ(-0.12).translate(0.035, 0.207, 0.097), 0x2a1c14, 0),
    part(new THREE.BoxGeometry(0.034, 0.008, 0.008).rotateZ(0.12).translate(-0.035, 0.207, 0.097), 0x2a1c14, 0),
    part(S(0.02, 8, 4, 1.1, 0.28, 0.5, 0, 0.12, 0.094), 0x9a5048, 0),
    part(S(0.018, 8, 4, 1.1, 0.32, 0.5, 0, 0.112, 0.092), 0xa85a50, 0),
    part(S(0.03, 8, 5, 1.1, 0.7, 0.8, 0, 0.095, 0.07), 0xffffff, 1),
  ]);
  // Короткая стрижка с чёлкой; длинные волосы до лопаток с прядями у лица
  const hairShort = merge([
    part(new THREE.SphereGeometry(0.106, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.92, 1.0, 1.05).translate(0, 0.19, -0.008), 0xffffff, 1),
    part(S(0.05, 8, 4, 1.4, 0.35, 0.6, 0.015, 0.255, 0.075).rotateZ(-0.15), 0xffffff, 1),
    part(new THREE.SphereGeometry(0.104, 12, 5, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.3, Math.PI * 0.4).scale(0.95, 1, 1.05).translate(0, 0.17, -0.01), 0xffffff, 1),
  ]);
  const hairLong = merge([
    part(new THREE.SphereGeometry(0.108, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.95, 1.02, 1.06).translate(0, 0.185, -0.01), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.075, 0.2, 3, 10).scale(1.25, 1, 0.5).translate(0, 0.07, -0.075), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.022, 0.14, 2, 6).translate(0.085, 0.1, 0.04).rotateZ(0.05), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.022, 0.14, 2, 6).translate(-0.085, 0.1, 0.04).rotateZ(-0.05), 0xffffff, 1),
  ]);
  // Хвост на затылке (вариант длинных волос) и борода (цвет волос)
  const hairTail = merge([
    part(new THREE.SphereGeometry(0.108, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.58).scale(0.94, 1.0, 1.06).translate(0, 0.186, -0.01), 0xffffff, 1),
    part(S(0.03, 8, 6, 1, 1, 1, 0, 0.2, -0.105), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.03, 0.18, 2, 8).rotateX(0.35).translate(0, 0.1, -0.14), 0xffffff, 1),
  ]);
  const beard = merge([
    part(new THREE.SphereGeometry(0.098, 12, 6, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.32).scale(0.9, 1.1, 1.02).translate(0, 0.17, 0.008), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.05, 0.012, 0.012).translate(0, 0.128, 0.1), 0xffffff, 1),
  ]);
  const glasses = merge([
    part(new THREE.TorusGeometry(0.018, 0.0028, 4, 12).translate(0.034, 0.183, 0.106), 0x1a1a1c, 0),
    part(new THREE.TorusGeometry(0.018, 0.0028, 4, 12).translate(-0.034, 0.183, 0.106), 0x1a1a1c, 0),
    part(new THREE.BoxGeometry(0.03, 0.004, 0.004).translate(0, 0.186, 0.106), 0x1a1a1c, 0),
    part(new THREE.BoxGeometry(0.004, 0.004, 0.1).translate(0.054, 0.186, 0.058), 0x1a1a1c, 0),
    part(new THREE.BoxGeometry(0.004, 0.004, 0.1).translate(-0.054, 0.186, 0.058), 0x1a1a1c, 0),
  ]);
  // Рука из плеча: плечо и предплечье (локоть чуть согнут), манжета, кисть с большим пальцем
  const arm = merge([
    part(new THREE.CapsuleGeometry(0.05, 0.22, 3, 8).translate(0, -0.15, 0), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.044, 0.22, 3, 8).rotateX(-0.18).translate(0, -0.41, 0.025), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.047, 0.047, 0.03, 8).rotateX(-0.18).translate(0, -0.53, 0.047), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.05, 0.085, 0.07).translate(0, -0.6, 0.055), 0xc99a78, 0),
    part(S(0.03, 6, 4, 0.9, 1.1, 1.1, 0, -0.655, 0.055), 0xc99a78, 0),
    part(new THREE.CapsuleGeometry(0.012, 0.035, 1, 4).rotateX(0.5).translate(0.02, -0.6, 0.095), 0xc99a78, 0),
  ]);
  // Нога из бедра: бедро, колено, голень сужается к лодыжке, кроссовок с белой подошвой и шнуровкой
  const leg = merge([
    part(new THREE.CylinderGeometry(0.088, 0.068, 0.44, 10).translate(0, -0.22, 0), 0xffffff, 1),
    part(S(0.07, 8, 6, 1, 0.8, 1, 0, -0.45, 0.01), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.066, 0.052, 0.38, 10).translate(0, -0.64, 0), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.048, 0.15, 2, 8).rotateX(Math.PI / 2).scale(1.05, 0.8, 1).translate(0, -0.855, 0.045), 0x1c1a19, 0),
    part(new THREE.BoxGeometry(0.104, 0.025, 0.26).translate(0, -0.895, 0.045), 0xe8e4dc, 0),
    part(new THREE.BoxGeometry(0.05, 0.012, 0.08).rotateX(-0.35).translate(0, -0.82, 0.075), 0xd8d4cc, 0),
  ]);
  // Рюкзак, кепка с козырьком, юбка, телефон (в правой руке, экран к владельцу)
  const bag = merge([
    part(new THREE.BoxGeometry(0.27, 0.34, 0.13).translate(0, 1.2, -0.17), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.2, 0.12, 0.04).translate(0, 1.1, -0.25), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.035, 0.02, 0.28).translate(0.1, 1.43, -0.04), 0x222222, 0),
    part(new THREE.BoxGeometry(0.035, 0.02, 0.28).translate(-0.1, 1.43, -0.04), 0x222222, 0),
  ]);
  const cap = merge([
    part(new THREE.SphereGeometry(0.108, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.95, 0.75, 1.04).translate(0, 0.19, -0.004), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.07, 0.07, 0.008, 10).scale(1, 1, 0.75).translate(0, 0.198, 0.1), 0xffffff, 1),
  ]);
  const skirt = part(new THREE.CylinderGeometry(0.17, 0.26, 0.46, 10).scale(1, 1, 0.72).translate(0, 0.74, 0), 0xffffff, 1);
  const phone = merge([
    part(new THREE.BoxGeometry(0.072, 0.01, 0.145).translate(0, -0.65, 0.0), 0x161618, 0),
    part(new THREE.BoxGeometry(0.062, 0.002, 0.128).translate(0, -0.644, 0.0), 0xa8dcff, 0),
  ]);
  // Голые руки ниже рукава футболки и икры ниже шорт — поверх рукава и штанины, цвет кожи
  const bareArm = merge([
    part(new THREE.CapsuleGeometry(0.053, 0.05, 2, 8).translate(0, -0.27, 0), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.049, 0.22, 3, 8).rotateX(-0.18).translate(0, -0.41, 0.025), 0xffffff, 1),
  ]);
  const calf = merge([
    part(S(0.075, 8, 6, 1, 0.8, 1, 0, -0.46, 0.01), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.07, 0.056, 0.36, 10).translate(0, -0.65, 0), 0xffffff, 1),
  ]);
  // Нога сидящего из бедра: бедро вперёд, колено, голень вниз, кроссовок; и голая голень поверх
  const legSit = merge([
    part(new THREE.CylinderGeometry(0.068, 0.088, 0.44, 10).rotateX(Math.PI / 2).translate(0, 0, 0.22), 0xffffff, 1),
    part(S(0.07, 8, 6, 1, 1, 0.9, 0, 0, 0.45), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.066, 0.052, 0.38, 10).translate(0, -0.2, 0.46), 0xffffff, 1),
    part(new THREE.CapsuleGeometry(0.048, 0.15, 2, 8).rotateX(Math.PI / 2).scale(1.05, 0.8, 1).translate(0, -0.425, 0.505), 0x1c1a19, 0),
    part(new THREE.BoxGeometry(0.104, 0.025, 0.26).translate(0, -0.465, 0.505), 0xe8e4dc, 0),
  ]);
  const calfSit = merge([
    part(S(0.075, 8, 6, 1, 1, 0.9, 0, 0, 0.45), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.07, 0.056, 0.34, 10).translate(0, -0.19, 0.46), 0xffffff, 1),
  ]);
  // Босые ступни поверх кроссовок (пляж) — стоя и сидя
  const bareFoot = merge([
    part(new THREE.CapsuleGeometry(0.053, 0.15, 2, 8).rotateX(Math.PI / 2).scale(1, 0.72, 1).translate(0, -0.865, 0.045), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.108, 0.03, 0.27).translate(0, -0.893, 0.045), 0xffffff, 1),
  ]);
  const bareFootSit = merge([
    part(new THREE.CapsuleGeometry(0.053, 0.15, 2, 8).rotateX(Math.PI / 2).scale(1, 0.72, 1).translate(0, -0.435, 0.505), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.108, 0.03, 0.27).translate(0, -0.463, 0.505), 0xffffff, 1),
  ]);
  // Пальто до середины бедра: лацканы, пуговицы, карманы
  const coat = merge([
    part(new THREE.CylinderGeometry(0.212, 0.245, 0.8, 12).scale(1, 1, 0.7).translate(0, 1.04, 0), 0xffffff, 1),
    part(S(0.212, 12, 5, 1.06, 0.45, 0.68, 0, 1.42, 0), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.05, 0.24, 0.012).rotateZ(0.32).translate(0.045, 1.3, 0.152), 0xbbbbbb, 1),
    part(new THREE.BoxGeometry(0.05, 0.24, 0.012).rotateZ(-0.32).translate(-0.045, 1.3, 0.152), 0xbbbbbb, 1),
    ...[1.12, 0.98, 0.84].map((y) => part(new THREE.BoxGeometry(0.02, 0.02, 0.01).translate(0, y, 0.168), 0x1a1a1a, 0)),
    part(new THREE.BoxGeometry(0.09, 0.012, 0.01).translate(0.13, 0.86, 0.145).rotateY(0.3), 0x999999, 1),
    part(new THREE.BoxGeometry(0.09, 0.012, 0.01).translate(-0.13, 0.86, 0.145).rotateY(-0.3), 0x999999, 1),
  ]);
  // Кофта в полоску: три полосы второго цвета по торсу
  const stripes = merge([1.12, 1.24, 1.36].map((y) => {
    const r = 0.165 + (y - 1.01) / 0.42 * 0.035 + 0.006;
    return part(new THREE.CylinderGeometry(r, r, 0.04, 12, 1, true).scale(1, 1, 0.62).translate(0, y, 0), 0xffffff, 1);
  }));
  // Шляпа с полями и лентой
  const hat = merge([
    part(new THREE.CylinderGeometry(0.075, 0.09, 0.09, 12).translate(0, 0.29, -0.005), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 16).translate(0, 0.245, -0.005), 0xffffff, 1),
    part(new THREE.CylinderGeometry(0.091, 0.091, 0.022, 12).translate(0, 0.258, -0.005), 0x222222, 0),
  ]);
  // Пакет с покупками у кисти левой руки
  const shop = merge([
    part(new THREE.BoxGeometry(0.2, 0.26, 0.09).translate(0, -0.83, 0.055), 0xffffff, 1),
    part(new THREE.BoxGeometry(0.008, 0.11, 0.008).translate(0.05, -0.65, 0.055), 0x3a3a3a, 0),
    part(new THREE.BoxGeometry(0.008, 0.11, 0.008).translate(-0.05, -0.65, 0.055), 0x3a3a3a, 0),
  ]);
  // Воздушный шарик на нитке — ребёнок держит его в правой руке
  const balloon = merge([
    part(new THREE.CylinderGeometry(0.004, 0.004, 1.4, 3).translate(-0.24, 1.6, 0.33), 0xdddddd, 0),
    part(S(0.17, 12, 8, 1, 1.2, 1, -0.24, 2.45, 0.33), 0xffffff, 1),
    part(new THREE.ConeGeometry(0.03, 0.05, 6).rotateX(Math.PI).translate(-0.24, 2.23, 0.33), 0xffffff, 1),
  ]);
  return { torso, head, hairShort, hairLong, hairTail, beard, glasses, arm, leg, bag, cap, skirt, phone, bareArm, calf, legSit, calfSit, bareFoot, bareFootSit, coat, stripes, hat, shop, balloon };
}
