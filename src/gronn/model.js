import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { HeroModel, sculptBody, bodyRefs, BUMP_GLSL, makeBootGeometry, createEyeMaterial } from '../player/model.js';
import { SkinnedHero } from '../player/skinned.js';
import { Cape, CAPE_W } from '../player/cape.js';
import { smoothstep } from '../utils.js';

// Гронн, «Жнец клятвы»: старейший боец Ксаррона. Та же базовая модель и тот же риг, что у героя,
// но собран заново: тело лепится в 1,88 м и всё целиком растёт до GRONN_H (группа модели масштабирована).
// Лепка — бык: грудь бочкой, трапеции до ушей, руки и предплечья толще, кисти крупнее, бычья шея,
// тяжёлое лицо с перебитым носом. Седые волосы коротко, тяжёлые седые усы подковой, шрам через переносицу.
// Одет в форму Круга клятвы: облегающий чёрный костюм, тёмно-красная кокетка клином к груди, красные полосы
// по бокам, бронзовый кант, на груди — знак Круга (кольцо с чертой); перчатки, сапоги, длинный тёмно-красный плащ.
// По ходу боя: кровь (setBlood), плащ сорван (setCloak), в третьей фазе форма рвётся в клочья (setBare) —
// под ней старые шрамы, на груди выжжен тот же знак Круга.

export const GRONN_H = 2.7;               // м, рост: на полторы головы выше героя
export const GRONN_S = GRONN_H / 1.88;    // во сколько раз он больше модели героя
const URL = 'assets/models/hero/scene.gltf';
const OPTS = { height: 1.88, chestScale: 1.24 };

const glslVec = (a) => `vec3(${a.map((v) => v.toFixed(4)).join(', ')})`;
const BRONZE = [0.34, 0.2, 0.08], SKIN = [0.42, 0.262, 0.188], BEARD = [0.15, 0.142, 0.134];
const SUIT = [0.016, 0.017, 0.02], CRIMSON = [0.15, 0.014, 0.014], GLOVE = [0.022, 0.02, 0.02], HAIR = [0.15, 0.145, 0.14];

const gauss = (d, r) => Math.exp(-(d / r) * (d / r));
// Расстояние от точки до отрезка ab и положение на нём (0..1)
function seg(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz)));
  const ox = a.x + abx * t, oy = a.y + aby * t, oz = a.z + abz * t;
  return { d: Math.hypot(p.x - ox, p.y - oy, p.z - oz), t, ox, oy, oz };
}

function eyeRefs(sk, body, eyes, R) {
  let eyeY = R.head.y + 0.06, eyeZ = R.head.z + 0.09;
  if (eyes.length) {
    const box = new THREE.Box3();
    for (const m of eyes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(sk.meshInv.get(m).clone().invert()).applyMatrix4(sk.meshInv.get(body))); }
    eyeY = (box.min.y + box.max.y) / 2 / R.u; eyeZ = box.max.z / R.u;
  }
  return { eyeY, eyeZ };
}

// ---------------------------------------------------------------- лепка
function sculptGronn(sk, body, eyes) {
  const g = body.geometry, P = g.attributes.position, N = g.attributes.normal;
  const R = bodyRefs(sk, body), u = R.u;
  const B = (n) => sk.bindLocal(n, body).divideScalar(u);
  const bones = {};
  for (const n of ['Neck', 'Head', 'Spine2', 'Hips', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
    'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']) bones[n] = B(n);
  const { eyeY, eyeZ } = eyeRefs(sk, body, eyes, R);
  const head = bones.Head, neck = bones.Neck, chest = bones.Spine2, hips = bones.Hips;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), off = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.set(P.getX(i) / u, P.getY(i) / u, P.getZ(i) / u);
    n.set(N.getX(i), N.getY(i), N.getZ(i));
    off.set(0, 0, 0);
    let push = 0;
    const cx = p.x - hips.x, side = Math.sign(cx) || 1, ax = Math.abs(p.x - chest.x);
    const front = Math.max(0, n.z), up = Math.max(0, n.y);
    const isHead = p.y > neck.y + 0.02 && Math.abs(cx) < 0.13;
    // Бычья шея: всё вокруг оси шеи раздвигается наружу, к затылку и под челюсть
    const nk = smoothstep(neck.y - 0.1, neck.y - 0.03, p.y) * (1 - smoothstep(neck.y + 0.03, neck.y + 0.09, p.y)) * (ax < 0.13 ? 1 : 0);
    if (nk > 0) {
      const fz = smoothstep(head.z, head.z + 0.06, p.z) * (p.y > neck.y + 0.0 ? 1 : 0);   // лицо не трогаем
      off.x += (p.x - head.x) * 0.36 * nk * (1 - fz);
      off.z += (p.z - (head.z - 0.012)) * 0.3 * nk * (1 - fz);
    }
    if (!isHead) {
      for (const s of ['Left', 'Right']) {
        const sg = s === 'Left' ? 1 : -1;
        const arm = bones[s + 'Arm'], fore = bones[s + 'ForeArm'], hand = bones[s + 'Hand'];
        const upLeg = bones[s + 'UpLeg'], leg = bones[s + 'Leg'], foot = bones[s + 'Foot'];
        // Дельты — шарами поверх плеча
        push += 0.03 * gauss(p.distanceTo(arm), 0.095);
        // Плечо и предплечье толще: от оси кости наружу, к суставам слабее
        let q = seg(p, arm, fore);
        if (q.d < 0.11 && Math.sign(p.x - chest.x) === sg) {
          const w = smoothstep(0.03, 0.28, q.t) * (0.62 + 0.38 * Math.sin(Math.PI * q.t)) * gauss(q.d, 0.09);
          off.x += (p.x - q.ox) * 0.42 * w; off.y += (p.y - q.oy) * 0.42 * w; off.z += (p.z - q.oz) * 0.42 * w;
        }
        q = seg(p, fore, hand);
        if (q.d < 0.1 && Math.sign(p.x - chest.x) === sg) {
          const w = smoothstep(0.0, 0.15, q.t) * (1 - 0.45 * smoothstep(0.7, 1, q.t)) * gauss(q.d, 0.08);
          off.x += (p.x - q.ox) * 0.4 * w; off.y += (p.y - q.oy) * 0.4 * w; off.z += (p.z - q.oz) * 0.4 * w;
        }
        // Кисти крупнее: от запястья наружу
        if (Math.sign(p.x - chest.x) === sg && ax > Math.abs(hand.x - chest.x) - 0.02) {
          const w = smoothstep(Math.abs(hand.x - chest.x) - 0.02, Math.abs(hand.x - chest.x) + 0.02, ax);
          off.x += (p.x - hand.x) * 0.2 * w; off.y += (p.y - hand.y) * 0.24 * w; off.z += (p.z - hand.z) * 0.24 * w;
        }
        // Бёдра и икры: изнутри меньше, чтобы ноги не сходились
        const inner = Math.max(0, -n.x * sg);
        q = seg(p, upLeg, leg);
        push += 0.026 * gauss(q.d, 0.11) * Math.sin(Math.PI * q.t) * (1 - 0.7 * inner);
        q = seg(p, leg, foot);
        push += 0.016 * gauss(q.d, 0.08) * Math.max(0, Math.sin(Math.PI * q.t * 1.4)) * (0.4 + 0.6 * Math.max(0, -n.z)) * (1 - 0.6 * inner);
      }
      // Грудь бочкой, живот старого бойца, широчайшие и трапеции до ушей
      for (const sgn of [-1, 1]) push += 0.026 * gauss(p.distanceTo(_v.set(chest.x + sgn * 0.09, chest.y + 0.02, chest.z + 0.07)), 0.1) * front;
      push += 0.02 * gauss(p.y - (hips.y + 0.2), 0.08) * front * (ax < 0.17 ? 1 : 0);
      push += 0.014 * gauss(p.y - (hips.y + 0.16), 0.07) * (ax < 0.22 ? 1 : 0);   // талия не тонкая, как у героя
      const lat = smoothstep(hips.y + 0.12, chest.y - 0.02, p.y) * (1 - smoothstep(chest.y + 0.08, chest.y + 0.15, p.y));
      push += 0.02 * lat * Math.max(0, Math.abs(n.x) - 0.25) * (ax < 0.23 ? 1 : 0);
      push += 0.02 * Math.max(0, -n.z) * gauss(p.y - (chest.y + 0.05), 0.12) * (ax < 0.2 ? 1 : 0);   // спина горбом мышц
      push += 0.045 * gauss(Math.hypot(Math.abs(p.x - chest.x) - 0.085, p.y - (neck.y - 0.045)), 0.075) * (0.35 + 0.65 * up);
    } else {
      // ---- лицо: тяжёлое, грубое
      const hx = p.x - head.x, axh = Math.abs(hx);
      const fz = smoothstep(head.z - 0.02, head.z + 0.05, p.z), fe = smoothstep(eyeZ - 0.03, eyeZ, p.z);
      let sx = 1, dz = 0, dy = 0, ox = 0;
      sx += 0.1 * gauss(p.y - (eyeY - 0.105), 0.032) * (0.45 + 0.55 * fz);                  // челюсть квадратом
      const chin = gauss(p.y - (eyeY - 0.13), 0.02) * gauss(axh, 0.035) * fz;
      dz += 0.008 * chin; dy -= 0.004 * chin; sx += 0.05 * chin;
      dz += 0.009 * gauss(p.y - (eyeY + 0.022), 0.011) * gauss(axh - 0.03, 0.036) * fe;      // надбровья козырьком
      push -= 0.0045 * gauss(p.y - (eyeY + 0.002), 0.012) * gauss(axh - 0.034, 0.018) * fz; // глаза глубоко
      push += 0.005 * gauss(p.y - (eyeY - 0.024), 0.016) * gauss(axh - 0.056, 0.016) * fz;   // скулы
      const nose = gauss(p.y - (eyeY - 0.042), 0.022) * gauss(axh, 0.016) * fz;
      ox += hx * 0.55 * nose;                                                                  // нос широкий
      ox += 0.0035 * gauss(p.y - (eyeY - 0.028), 0.012) * gauss(axh, 0.012) * fz;            // и перебит вбок
      dz += 0.002 * gauss(p.y - (eyeY - 0.03), 0.01) * gauss(axh, 0.01) * fz;                // горбинка
      push += 0.003 * gauss(p.y - (eyeY + 0.06), 0.03) * fz;                                   // лоб тяжелее
      const x = head.x + (p.x - head.x) * sx + ox;
      p.x = x; p.y += dy; p.z += dz;
    }
    P.setXYZ(i, (p.x + n.x * push + off.x) * u, (p.y + n.y * push + off.y) * u, (p.z + n.z * push + off.z) * u);
  }
  P.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
}
const _v = new THREE.Vector3();

// Поверхность тела в исходной позе: перед и спина по сетке 1 см (x, y) — к ней прилегают ремень, пряжка, накладки
function surfaceOf(body, R) {
  const P = body.geometry.attributes.position, front = new Map(), back = new Map(), C = 0.01;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) / R.u, y = P.getY(i) / R.u, z = P.getZ(i) / R.u;
    const k = Math.round(x / C) * 4096 + Math.round(y / C);
    if (!(front.get(k) >= z)) front.set(k, z);
    if (!(back.get(k) <= z)) back.set(k, z);
  }
  const look = (m, x, y, best) => {
    let r = null;
    const ix = Math.round(x / C), iy = Math.round(y / C);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const v = m.get((ix + dx) * 4096 + iy + dy);
      if (v !== undefined && (r === null || best(v, r))) r = v;
    }
    return r;
  };
  return { front: (x, y) => look(front, x, y, (a, b) => a > b), back: (x, y) => look(back, x, y, (a, b) => a < b) };
}

// ---------------------------------------------------------------- кожа, форма и шрамы — в шейдере
// Зоны — по координатам исходной позы (метры), как у ксарронитов: руки в этой позе идут вдоль X
function createGronnMaterial(sk, mesh, eyes) {
  const R = bodyRefs(sk, mesh);
  const { eyeY, eyeZ } = eyeRefs(sk, mesh, eyes, R);
  const eye = new THREE.Vector3(R.head.x + 0.032, eyeY, eyeZ - 0.012);
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.6, metalness: 0, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.2, 0.2, 0.22) });
  const U = mat.userData;
  U.uRage = { value: 0 }; U.uBlood = { value: 0 }; U.uBare = { value: 0 };
  mat.customProgramCacheKey = () => 'gronn-body';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uHead: { value: R.head }, uNeckY: { value: R.neck.y }, uTop: { value: R.top }, uChest: { value: R.chest }, uHipsY: { value: R.hips.y },
      uKneeY: { value: R.knee.y }, uElbowX: { value: Math.abs(R.fore.x - R.chest.x) }, uWristX: { value: Math.abs(R.hand.x - R.chest.x) },
      uArm: { value: new THREE.Vector2(R.fore.y, R.fore.z) }, uU: { value: R.u }, uEye: { value: eye }, uFootTop: { value: R.minY + 0.08 },
      uRage: U.uRage, uBlood: U.uBlood, uBare: U.uBare,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nvarying vec3 vBindN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;\nvBindN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBind;
        varying vec3 vBindN;
        uniform vec3 uHead, uChest, uEye;
        uniform vec2 uArm;
        uniform float uNeckY, uTop, uHipsY, uKneeY, uElbowX, uWristX, uU, uFootTop, uRage, uBlood, uBare;
        float zSuit = 0.0, zTrim = 0.0, zSkin = 0.0, zLeather = 0.0, zHair = 0.0, zWet = 0.0, gH = 0.0;
        ${BUMP_GLSL}
        float groove(float d, float w) { return 1.0 - smoothstep(w * 0.55, w, d); }
        float hash31(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        float vnoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        // Расстояние от точки до отрезка на плоскости
        float segD(vec2 p, vec2 a, vec2 b) { vec2 ab = b - a; float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0); return length(p - a - ab * t); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vBind / uU;
          if (p.y < uFootTop) discard;   // ступня — под сапогом
          vec3 nb = normalize(vBindN);
          float px = length(fwidth(p));
          float fine = 1.0 - smoothstep(0.0008, 0.0025, px);
          float ax = abs(p.x - uChest.x);
          float frontK = smoothstep(-0.05, 0.25, nb.z);
          float beltY = uHipsY + 0.1;
          float isArm = step(0.235, ax);
          float fdx = abs(p.x - uHead.x);
          // Голова и шея — выше ворота формы; трапеции у шеи (они «до ушей») остаются под формой
          float collarY = uNeckY + 0.025;
          float headZ = (1.0 - isArm) * step(collarY, p.y) * max(step(fdx, 0.095), step(uNeckY + 0.07, p.y));
          float n1 = vnoise(p * 34.0), n2 = vnoise(p * 9.0 + 7.0);
          vec3 skin = ${glslVec(SKIN)} * (0.9 + 0.2 * n2);
          vec3 col = skin;
          float skinK = 0.0, scar = 0.0;

          // ---- форма Круга: облегающий костюм от шеи до кистей и сапог. Чёрный; тёмно-красная кокетка на плечах
          // клином к знаку на груди, красные полосы по бокам, бронзовый кант; на груди — знак Круга: кольцо с чертой
          if (headZ < 0.5) {
            float lat = abs(nb.x);
            float outer = step(0.0, nb.x * sign(p.x - uChest.x));
            float legs = (1.0 - isArm) * step(p.y, beltY - 0.03);
            float yokeY = mix(uChest.y + 0.05 + ax * 0.6, uChest.y + 0.08, 1.0 - frontK);
            float yoke = (1.0 - isArm) * smoothstep(yokeY - 0.003, yokeY + 0.003, p.y);
            yoke = max(yoke, isArm * (1.0 - smoothstep(0.287, 0.293, ax)));
            float stripe = (1.0 - isArm) * smoothstep(0.62, 0.7, lat) * mix(1.0, outer, legs);
            float red = max(yoke, stripe);
            float belt = (1.0 - isArm) * step(abs(p.y - beltY), 0.03);
            float glove = isArm * step(uElbowX + 0.03, ax);
            float cuff = glove * (1.0 - step(uElbowX + 0.075, ax));
            float boot = (1.0 - isArm) * step(p.y, uKneeY - 0.1);
            float bootTop = boot * step(uKneeY - 0.145, p.y);
            // Кант: по вороту, по краю кокетки, по поясу, по краю перчаток и сапог
            float pipe = (1.0 - isArm) * groove(abs(p.y - yokeY), 0.0065) * step(beltY + 0.03, p.y);
            pipe = max(pipe, (1.0 - isArm) * groove(abs(p.y - collarY + 0.006), 0.0055) * step(fdx, 0.1));
            pipe = max(pipe, isArm * groove(abs(ax - 0.29), 0.0065));
            pipe = max(pipe, (1.0 - isArm) * groove(abs(abs(p.y - beltY) - 0.03), 0.0055));
            pipe = max(pipe, isArm * groove(abs(ax - uElbowX - 0.03), 0.005));
            pipe = max(pipe, (1.0 - isArm) * groove(abs(p.y - uKneeY + 0.1), 0.005));
            vec2 eq = vec2(p.x - uChest.x, p.y - (uChest.y + 0.02));
            float emb = frontK * (1.0 - isArm) * max(groove(abs(length(eq) - 0.05), 0.009), groove(abs(eq.x), 0.0075) * step(abs(eq.y), 0.068));
            float bronze = max(pipe, emb);
            // Тонкие швы панелей и мелкое плетение ткани
            float seam = (1.0 - isArm) * groove(abs(lat - 0.62), 0.03) * (1.0 - red) * mix(1.0, outer, legs);
            float weave = (vnoise(p * 700.0) - 0.5) * fine;
            col = ${glslVec(SUIT)} * (0.85 + 0.3 * n2);
            col = mix(col, ${glslVec(CRIMSON)} * (0.85 + 0.3 * n2), red);
            col = mix(col, ${glslVec(SUIT)} * 0.7, belt);
            col = mix(col, ${glslVec(GLOVE)} * (0.85 + 0.3 * n1), max(glove, boot));
            col = mix(col, ${glslVec(CRIMSON)} * 0.9, max(cuff, bootTop));
            col = mix(col, ${glslVec(BRONZE)} * (0.8 + 0.4 * n1), bronze);
            col *= 1.0 - seam * 0.35;
            gH += weave * 0.00012 + bronze * 0.0009 + emb * 0.0008 - seam * 0.0004;
            // Кровь на костяшках перчаток
            float knuck = glove * smoothstep(uWristX + 0.05, uWristX + 0.09, ax) * smoothstep(0.0, 0.5, n2);
            col = mix(col, vec3(0.13, 0.015, 0.012), uBlood * knuck * 0.85);
            zWet = max(zWet, uBlood * knuck * 0.6);
            zSuit = 1.0 - max(glove, boot);
            zLeather = max(glove, boot) * (1.0 - bronze);
            zTrim = bronze;

            // Третья фаза: форма в клочьях — рукава оторваны у плеч, через грудь косой разрыв (знак Круга пополам),
            // на боку дыра; края рваные и махрятся. Под формой кожа в шрамах
            // tearD — расстояние до края разрыва (меньше нуля — кожа); перчатки целы
            float rag = vnoise(p * 60.0) * 0.03 + vnoise(p * 17.0 + 3.0) * 0.045 - 0.03;
            vec2 cq = vec2(p.x - uChest.x, p.y - uChest.y);
            float tearD = 0.3 - ax;
            if (isArm < 0.5) {
              float slash = segD(cq, vec2(0.17, 0.12), vec2(-0.12, -0.2)) - 0.055;
              float hole = length((cq - vec2(-0.12, -0.07)) * vec2(1.0, 1.4)) - 0.06;
              tearD = nb.z > -0.35 ? min(slash, hole) : 1.0;
            }
            tearD -= rag;
            float keep = 1.0 - glove;
            float torn = uBare * keep * step(tearD, 0.0);
            float fray = uBare * keep * (1.0 - step(tearD, 0.0)) * (1.0 - smoothstep(0.0, 0.022, tearD)) * step(0.35, vnoise(p * 240.0));
            col = mix(col, col * 0.35 + vec3(0.012), fray);
            gH += fray * 0.0006 * (0.5 + n1);
            if (torn > 0.5) {
              col = skin;
              skinK = 1.0;
              zSuit = 0.0; zLeather = 0.0; zTrim = 0.0;
              gH -= 0.0012 + weave * 0.00012 + bronze * 0.0009 + emb * 0.0008;
              if (isArm < 0.5) {
                // Грудь: рубец через левую грудь, ожог справа, клеймо Круга над сердцем, седой волос
                vec2 q = vec2(p.x - uChest.x, p.y);
                scar = max(scar, frontK * groove(segD(q, vec2(0.02, uChest.y + 0.1), vec2(0.17, uChest.y - 0.08)), 0.006));
                scar = max(scar, frontK * groove(segD(q, vec2(-0.05, uChest.y - 0.16), vec2(-0.14, uChest.y - 0.02)), 0.004));
                float brand = frontK * groove(abs(length(q - vec2(0.085, uChest.y + 0.03)) - 0.032), 0.005);
                brand = max(brand, frontK * groove(abs(q.x - 0.085), 0.0035) * step(abs(q.y - uChest.y - 0.03), 0.03));
                scar = max(scar, brand);
                float burn = smoothstep(0.55, 0.75, vnoise(p * 18.0)) * smoothstep(-0.05, -0.12, q.x) * step(q.y, uChest.y) * frontK;
                col = mix(col, skin * vec3(1.2, 0.85, 0.8), burn * 0.6);
                float hair = step(0.82, hash31(floor(p * 900.0))) * frontK * smoothstep(0.14, 0.04, ax) * step(uChest.y - 0.12, p.y) * fine;
                col = mix(col, vec3(0.13, 0.125, 0.12), hair * 0.6);
              } else {
                // Руки: насечки-счёт, группы по четыре и пятая наискось, и старые порезы
                float topSide = smoothstep(0.15, 0.4, nb.y);
                float across = step(abs(p.z - uArm.y), 0.022);
                float rowA = step(0.27, ax) * step(ax, uElbowX - 0.025);
                float s = (ax - 0.27) / 0.0105;
                float slot = mod(floor(s), 6.0), fs = fract(s);
                float mark = slot < 3.5 ? groove(abs(fs - 0.5) * 0.0105, 0.0017) : 0.0;
                float slash = slot > 3.5 && slot < 4.5 ? 1.0 : 0.0;
                float sx = ((ax - 0.27) - (floor(s / 6.0) * 6.0 + 2.0) * 0.0105) / 0.022;
                mark = max(mark, slash * groove(abs(sx - (p.z - uArm.y) / 0.022) * 0.022, 0.0022));
                scar = max(scar, mark * across * topSide * rowA * fine);
              }
            }
          }

          // ---- голова: седые волосы коротко, тяжёлое лицо, шрам через переносицу
          if (headZ > 0.5) {
            skinK = 1.0;
            float t = (p.y - uHead.y) / max(uTop - uHead.y, 1e-3);
            float ex = abs(uEye.x - uHead.x), dx = fdx - ex;
            float faceFront = step(uEye.z - 0.05, p.z);
            // Волосы: спереди — линия над лбом с залысинами на висках, сзади и с боков — до затылка и висков
            float back = 1.0 - smoothstep(uEye.z - 0.09, uEye.z - 0.03, p.z);
            float lineF = 0.58 + 0.14 * smoothstep(0.02, 0.05, fdx);
            float hairLine = mix(lineF, -0.3, back);
            float hairK = smoothstep(hairLine - 0.05, hairLine + 0.02, t) * step(uNeckY + 0.03, p.y);
            float strand = vnoise(p * vec3(420.0, 140.0, 70.0)) * 0.6 + vnoise(p * 1300.0) * 0.4;
            vec3 hair = ${glslVec(HAIR)} * (0.62 + 0.55 * strand);
            // Брови: тяжёлые, седые
            float browY = uEye.y + 0.02 + dx * 0.15;
            float brow = step(uEye.z - 0.02, p.z) * (1.0 - smoothstep(0.02, 0.026, abs(dx + 0.001))) * (1.0 - smoothstep(0.0045, 0.0075, abs(p.y - browY)));
            // Тени: глазницы глубоко, складки у носа, морщины на лбу и у глаз
            float sockets = faceFront * exp(-pow((p.y - (uEye.y + 0.004)) / 0.018, 2.0)) * exp(-pow((fdx - ex) / 0.026, 2.0));
            float fold = faceFront * exp(-pow(((fdx - 0.018 - (uEye.y - 0.05 - p.y) * 0.5)) / 0.0026, 2.0)) * smoothstep(uEye.y - 0.045, uEye.y - 0.055, p.y) * smoothstep(uEye.y - 0.1, uEye.y - 0.08, p.y);
            float fore = faceFront * groove(abs(fract((p.y - uEye.y - 0.045) / 0.011) - 0.5) * 0.011, 0.0012) * step(uEye.y + 0.04, p.y) * step(p.y, uEye.y + 0.075) * step(fdx, 0.045);
            float crow = faceFront * groove(abs(fract(((p.y - uEye.y) - (fdx - ex - 0.02) * 0.5) / 0.006) - 0.5) * 0.006, 0.0009) * step(ex + 0.016, fdx) * step(fdx, ex + 0.03) * step(abs(p.y - uEye.y), 0.012);
            float lips = smoothstep(0.026, 0.017, fdx) * smoothstep(0.007, 0.002, abs(p.y - (uEye.y - 0.086))) * step(uEye.z - 0.012, p.z);
            col = mix(col, col * vec3(0.72, 0.52, 0.5), lips * 0.7);
            col *= 1.0 - 0.36 * sockets - 0.3 * fold - 0.22 * fore * (1.0 - hairK) - 0.25 * crow;
            // Шрам через переносицу: от левой брови на правую щёку
            vec2 fq = vec2(p.x - uHead.x, p.y);
            scar = max(scar, faceFront * groove(segD(fq, vec2(ex + 0.012, uEye.y + 0.03), vec2(-0.05, uEye.y - 0.045)), 0.0018));
            // След ошейника Арены: бледная полоса вокруг шеи
            scar = max(scar, 0.55 * groove(abs(p.y - (uNeckY + 0.048)), 0.007) * step(p.y, uHead.y - 0.04));
            // Седая щетина по челюсти и подбородку
            float jaw = smoothstep(uEye.y - 0.07, uEye.y - 0.095, p.y) * step(uNeckY + 0.02, p.y) * (1.0 - lips);
            float dots = step(0.5, hash31(floor(p * 2400.0)));
            col = mix(col, col * vec3(0.8, 0.8, 0.82), jaw * 0.5);
            col = mix(col, vec3(0.13, 0.125, 0.12), jaw * dots * 0.55 * fine);
            col = mix(col, vec3(0.11, 0.105, 0.1), brow * 0.9);
            // Кровь: из носа на губу и рассечённая бровь
            float nose = faceFront * smoothstep(0.006, 0.002, abs(fdx - 0.009)) * step(uEye.y - 0.088, p.y) * step(p.y, uEye.y - 0.05) * step(0.5, p.x - uHead.x + 0.5);
            float cut = faceFront * groove(abs(p.y - browY - 0.004), 0.004) * step(abs(dx - 0.004), 0.01) * step(0.0, uHead.x - p.x);
            float run = faceFront * smoothstep(0.005, 0.0015, abs(fdx - ex - 0.012 + (uEye.y - p.y) * 0.08)) * step(uEye.y - 0.06, p.y) * step(p.y, browY) * step(0.0, uHead.x - p.x);
            float blood = max(nose * smoothstep(0.15, 0.5, uBlood), max(cut, run * 0.8) * smoothstep(0.4, 0.8, uBlood));
            col = mix(col, vec3(0.14, 0.012, 0.01), blood * 0.9);
            zWet = max(zWet, blood);
            gH += brow * 0.0006;
            // Волосы поверх: шрамы и морщины под ними не видны
            col = mix(col, hair, hairK);
            scar *= 1.0 - hairK;
            skinK = 1.0 - hairK;
            zHair = hairK;
            gH += hairK * (0.0012 + (strand - 0.5) * 0.0005 * fine);
          }
          // Шрамы: светлая натянутая кожа, чуть выпуклая
          col = mix(col, skin * vec3(1.25, 0.95, 0.9), scar * skinK * 0.8);
          gH += scar * skinK * 0.0007;
          // Ярость: кровь приливает к коже
          col = mix(col, col * vec3(1.22, 0.86, 0.82), uRage * skinK * 0.45);
          zSkin = skinK;
          gH += skinK * (n1 - 0.5) * 0.0004 * fine;
          diffuseColor.rgb = col;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, zSuit);
        roughnessFactor = mix(roughnessFactor, 0.38, zLeather);
        roughnessFactor = mix(roughnessFactor, 0.3, zTrim);
        roughnessFactor = mix(roughnessFactor, 0.5, zSkin);
        roughnessFactor = mix(roughnessFactor, 0.62, zHair);
        roughnessFactor = mix(roughnessFactor, 0.22, zWet);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 1.0, zTrim);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = heroBump(-vViewPosition, normal, gH);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // Ткань формы — с мягким отливом; кожа и волосы — свой тёплый и серый
        material.sheenColor = vec3(0.16, 0.14, 0.15) * zSuit + vec3(0.1, 0.035, 0.022) * zSkin + vec3(0.12, 0.12, 0.12) * zHair;`);
  };
  return mat;
}

// ---------------------------------------------------------------- жёсткие и мягкие детали
// Всё сливается в сетки на скелете тела. rigid — деталь целиком на своей кости (пряжка);
// иначе каждая вершина берёт веса ближайшей вершины кожи и гнётся с телом
class Parts {
  constructor(sk, body) {
    this.sk = sk;
    this.body = body;
    this.toMesh = sk.meshInv.get(body);
    this.nm = new THREE.Matrix3().getNormalMatrix(this.toMesh);
    this.pos = []; this.nrm = []; this.col = []; this.si = []; this.sw = []; this.idx = [];
  }

  bone(name) { return this.body.skeleton.bones.indexOf(this.sk.bone(name)); }
  at(name) { return this.sk.byName[name].bindPos.clone(); }

  // Ближайшая вершина кожи (в осях сетки): по сетке 4 см
  nearest(v) {
    if (!this.grid) {
      const P = this.body.geometry.attributes.position, G = new Map(), C = 0.04 * bodyRefs(this.sk, this.body).u;
      this.gc = C;
      for (let i = 0; i < P.count; i++) {
        const k = `${Math.floor(P.getX(i) / C)},${Math.floor(P.getY(i) / C)},${Math.floor(P.getZ(i) / C)}`;
        (G.get(k) || G.set(k, []).get(k)).push(i);
      }
      this.grid = G;
    }
    const P = this.body.geometry.attributes.position, C = this.gc;
    const gx = Math.floor(v.x / C), gy = Math.floor(v.y / C), gz = Math.floor(v.z / C);
    let best = 0, bd = Infinity;
    for (let r = 1; r <= 3 && bd === Infinity; r++) {
      for (let x = gx - r; x <= gx + r; x++) for (let y = gy - r; y <= gy + r; y++) for (let z = gz - r; z <= gz + r; z++) {
        const list = this.grid.get(`${x},${y},${z}`);
        if (!list) continue;
        for (const i of list) {
          const d = (P.getX(i) - v.x) ** 2 + (P.getY(i) - v.y) ** 2 + (P.getZ(i) - v.z) ** 2;
          if (d < bd) { bd = d; best = i; }
        }
      }
    }
    return best;
  }

  // color: [r, g, b] (линейный) — поверх цвета вершин детали
  add(geo, boneName, matrix, { color = [1, 1, 1], rigid = true } = {}) {
    const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
    const base = this.pos.length / 3, bi = rigid ? this.bone(boneName) : -1;
    const SI = this.body.geometry.attributes.skinIndex, SW = this.body.geometry.attributes.skinWeight;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const nmx = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(matrix).applyMatrix4(this.toMesh);
      n.fromBufferAttribute(N, i).applyMatrix3(nmx).applyMatrix3(this.nm).normalize();
      this.pos.push(v.x, v.y, v.z);
      this.nrm.push(n.x, n.y, n.z);
      const c = C ? [C.getX(i), C.getY(i), C.getZ(i)] : [1, 1, 1];
      this.col.push(c[0] * color[0], c[1] * color[1], c[2] * color[2]);
      if (rigid) { this.si.push(bi, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
      else {
        const k = this.nearest(v);
        for (let c2 = 0; c2 < 4; c2++) { this.si.push(SI.getComponent(k, c2)); this.sw.push(SW.getComponent(k, c2)); }
      }
    }
    const I = geo.index;
    if (I) for (let i = 0; i < I.count; i++) this.idx.push(base + I.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    return g;
  }
}

const M = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz),
);
function tint(geo, c) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// Усы: тяжёлые, седые, подковой — из-под носа по верхней губе и вниз до челюсти. Лежат на коже (по поверхности
// лица в исходной позе), прижаты к ней, толще посередине каждой половины и тоньше к концам
function mustacheGeometry(S, R, eyeY, eyeZ, sg) {
  const hx = R.head.x;
  const pts = [[0.002, -0.063], [0.014, -0.067], [0.026, -0.075], [0.034, -0.092], [0.037, -0.114]].map(([dx, dy]) => {
    const x = hx + sg * dx, y = eyeY + dy;
    return new THREE.Vector3(x, y, (S.front(x, y) ?? eyeZ + 0.01) + 0.003);
  });
  const curve = new THREE.CatmullRomCurve3(pts);
  const TS = 24, RS = 10, geo = new THREE.TubeGeometry(curve, TS, 0.0088, RS, false);
  const P = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const t = i / TS, prof = t < 0.35 ? 0.75 + 0.45 * (t / 0.35) : 1.2 - 0.75 * ((t - 0.35) / 0.65);
    curve.getPointAt(t, c);
    for (let j = 0; j <= RS; j++) {
      const k = i * (RS + 1) + j;
      v.fromBufferAttribute(P, k).sub(c).multiplyScalar(prof);
      v.z *= 0.6;
      P.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z);
    }
  }
  geo.computeVertexNormals();
  return tint(geo, BEARD);
}

function buildParts(sk, body, eyes) {
  const R = bodyRefs(sk, body);
  const { eyeY, eyeZ } = eyeRefs(sk, body, eyes, R);
  const S = surfaceOf(body, R);
  const fixed = new Parts(sk, body), soft = new Parts(sk, body);
  const toModel = sk.meshInv.get(body).clone().invert();
  const chest = R.chest, beltY = R.hips.y + 0.1;

  // ---- сапоги: по ступне, как у ксарронитов, чёрная кожа в цвет перчаток
  const P = body.geometry.attributes.position;
  for (const [side, s] of [['Left', 1], ['Right', -1]]) {
    const pts = [], v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      if (P.getY(i) / R.u > R.minY + 0.06 || Math.sign(P.getX(i) / R.u - R.hips.x) !== s) continue;
      pts.push(v.fromBufferAttribute(P, i).applyMatrix4(toModel).clone());
    }
    if (!pts.length) continue;
    let mx = 0, mz = 0, by = Infinity;
    for (const q of pts) { mx += q.x; mz += q.z; by = Math.min(by, q.y); }
    mx /= pts.length; mz /= pts.length;
    let xx = 0, xz = 0, zz = 0;
    for (const q of pts) { const dx = q.x - mx, dz = q.z - mz; xx += dx * dx; xz += dx * dz; zz += dz * dz; }
    let yaw = 0.5 * Math.atan2(2 * xz, zz - xx);
    if (Math.abs(yaw) > Math.PI / 2) yaw -= Math.sign(yaw) * Math.PI;
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    let l0 = Infinity, l1 = -Infinity;
    for (const q of pts) { const l = (q.x - mx) * ax + (q.z - mz) * az; l0 = Math.min(l0, l); l1 = Math.max(l1, l); }
    const lc = (l0 + l1) / 2, L = Math.min(0.31, l1 - l0 + 0.02);
    soft.add(makeBootGeometry(L, 0.122), side + 'Foot', M(mx + ax * lc, by - 0.004, mz + az * lc, 1, 1.1, 1, 0, yaw, 0), { color: GLOVE.map((x) => x * 1.4) });
  }

  // ---- пряжка: бронзовый диск со знаком Круга
  {
    const z = (S.front(chest.x, beltY) ?? chest.z + 0.12) + 0.01;
    fixed.add(tint(new THREE.CylinderGeometry(0.05, 0.05, 0.016, 28), [1, 1, 1]), 'Hips', M(chest.x, beltY, z, 1, 1, 1, Math.PI / 2, 0, 0), { color: BRONZE });
    fixed.add(tint(new THREE.TorusGeometry(0.032, 0.006, 6, 24), [1, 1, 1]), 'Hips', M(chest.x, beltY, z + 0.009, 1), { color: BRONZE.map((v) => v * 0.7) });
    fixed.add(tint(new THREE.BoxGeometry(0.008, 0.05, 0.006), [1, 1, 1]), 'Hips', M(chest.x, beltY, z + 0.01, 1), { color: BRONZE.map((v) => v * 0.7) });
  }

  // ---- усы — на кости головы
  for (const sg of [-1, 1]) soft.add(mustacheGeometry(S, R, eyeY, eyeZ, sg), 'Head', new THREE.Matrix4());
  return { fixed: fixed.build(), soft: soft.build() };
}

function createMetalMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.86, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'gronn-metal';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float pn = fract(sin(dot(floor(vPart * 1500.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
        float pm = fract(sin(dot(floor(vPart * 160.0), vec3(39.3, 11.7, 83.1))) * 43758.5);
        roughnessFactor += (pn - 0.5) * 0.08 + pm * 0.12;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pc = fract(sin(dot(floor(vPart * 220.0), vec3(19.3, 41.7, 7.1))) * 43758.5);
        diffuseColor.rgb *= 0.82 + 0.3 * pc;`);
  };
  return mat;
}

function createSoftMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, sheen: 0.6, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.3, 0.3, 0.3), side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'gronn-soft';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPart;\n${BUMP_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Пряди: тонкие светлые и тёмные волоски вдоль высоты
        float strand = fract(sin(floor(vPart.x * 2600.0 + vPart.z * 1900.0) * 12.9) * 43758.5);
        diffuseColor.rgb *= 0.78 + 0.42 * strand;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float sh = fract(sin(floor(vPart.x * 2600.0 + vPart.z * 1900.0) * 12.9) * 43758.5) * 0.0004;
        normal = heroBump(-vViewPosition, normal, sh);`);
  };
  return mat;
}

// ---------------------------------------------------------------- фабрика
export class GronnFactory {
  constructor() {
    this.ready = false;
    this.waiting = [];
    new GLTFLoader().loadAsync(URL).then((gltf) => {
      this.source = gltf.scene;
      this.proto = this.prepare();
      this.ready = true;
      for (const fn of this.waiting) fn();
      this.waiting = [];
    }).catch((e) => console.warn('Модель Гронна не загрузилась:', e));
  }

  whenReady(fn) { if (this.ready) fn(); else this.waiting.push(fn); }

  prepare() {
    const scene = cloneSkinned(this.source);
    const geos = [];
    scene.traverse((o) => { if (o.isSkinnedMesh) { o.geometry = o.geometry.clone(); geos.push(o.geometry); } });
    const sk = new SkinnedHero({ scene }, OPTS);
    const body = sk.meshes.find((m) => m.geometry.attributes.position.count > 5000);
    const eyes = sk.meshes.filter((m) => m !== body);
    sculptBody(sk, body, eyes);
    sculptGronn(sk, body, eyes);
    return {
      geos,
      bodyMat: createGronnMaterial(sk, body, eyes),
      parts: buildParts(sk, body, eyes),
      metalMat: createMetalMaterial(),
      softMat: createSoftMaterial(),
      // Глаза: светлый янтарь, почти жёлтые
      eyeMat: createEyeMaterial(eyes[0], 'vec3(0.36, 0.24, 0.08)', 'vec3(0.52, 0.4, 0.16)'),
    };
  }

  // Модель с тем же интерфейсом, что у ксарронитов (HeroModel на внешнем теле)
  make() {
    const P = this.proto;
    const scene = cloneSkinned(this.source);
    let i = 0;
    scene.traverse((o) => { if (o.isSkinnedMesh) o.geometry = P.geos[i++]; });
    const sk = new SkinnedHero({ scene }, OPTS);
    const body = sk.meshes.find((m) => m.geometry.attributes.position.count > 5000);
    const eyes = sk.meshes.filter((m) => m !== body);
    body.material = P.bodyMat;
    const attach = (geometry, material, shadow = true) => {
      const m = new THREE.SkinnedMesh(geometry, material);
      m.position.copy(body.position);
      m.quaternion.copy(body.quaternion);
      m.scale.copy(body.scale);
      m.bind(body.skeleton, body.bindMatrix);
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.frustumCulled = false;
      body.parent.add(m);
      return m;
    };
    attach(P.parts.fixed, P.metalMat);
    attach(P.parts.soft, P.softMat);
    for (const m of eyes) m.material = P.eyeMat;
    const model = new HeroModel({ external: true });
    model.eyeMats = [P.eyeMat];
    // Длинный плащ до икр, тёмно-красный, в цвет кокетки. Ткань считается в метрах мира (с масштабом тела), поэтому
    // длина задана сразу в них; подол вдвое шире кокетки, лишнее — в складках
    model.cape = new Cape(model.group, { color: 0x2e0709, sheenColor: new THREE.Color(0.4, 0.08, 0.08), shoulder: 1.2, length: 1.95, flare: 2.2, open: 0.9, pleats: 4, roughness: 0.72, sheen: 0.6 });
    // Кокетка по коже: на его трапециях часть лучей подгонки проходит между вершинами и цепляется за грудь
    // на полметра ниже — кокетка зигзагом, и плащ встаёт крыльями. Такие точки ведём между соседями по ряду
    const skinYoke = model.capeSkin.bind(model);
    let bad = null;
    model.capeSkin = (f) => {
      skinYoke(f);
      const Y = model.cape.yoke, rows = f.yoke.length / CAPE_W;
      if (!bad) {
        bad = [];
        for (let r = 0; r < rows; r++) {
          const ys = [];
          for (let x = 0; x < CAPE_W; x++) ys.push(Y[(r * CAPE_W + x) * 3 + 1]);
          const mid = [...ys].sort((a, b) => a - b)[CAPE_W >> 1];
          bad.push(ys.map((y) => y < mid - 0.12));
        }
      }
      for (let r = 0; r < rows; r++) {
        const B = bad[r], o = r * CAPE_W;
        for (let x = 0; x < CAPE_W; x++) {
          if (!B[x]) continue;
          let l = x - 1, h = x + 1;
          while (l >= 0 && B[l]) l--;
          while (h < CAPE_W && B[h]) h++;
          if (l < 0) l = h;
          if (h >= CAPE_W) h = l;
          if (l < 0 || h >= CAPE_W) continue;
          const t = h === l ? 0 : (x - l) / (h - l);
          for (let c = 0; c < 3; c++) Y[(o + x) * 3 + c] = Y[(o + l) * 3 + c] * (1 - t) + Y[(o + h) * 3 + c] * t;
        }
      }
    };
    model.group.add(scene);
    model.skinned = sk;
    const U = P.bodyMat.userData;
    model.setRage = (k) => { U.uRage.value = k; };
    model.setBlood = (k) => { U.uBlood.value = k; };
    // Форма в клочья: под ней кожа в шрамах
    model.setBare = (on) => { U.uBare.value = on ? 1 : 0; };
    model.setCloak = (on) => { if (model.cape) model.cape.mesh.visible = on; model.cloakOn = on; };
    model.cloakOn = true;
    return model;
  }
}
