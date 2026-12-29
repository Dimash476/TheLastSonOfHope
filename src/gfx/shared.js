import * as THREE from 'three';
import { LAYERS } from './texgen.js';

// Общее для всей новой графики. Униформы — одни объекты на все материалы: изменили здесь — видно везде.
// Пока графика выключена (другие режимы, клавиша L), uGfx = 0 и шейдеры рисуют ровно то же, что раньше.
export const U = {
  uGfx: { value: new THREE.Vector4() },        // x — поверхности, y — рельеф, z — сила отражений, w — тени облаков
  uPbrA: { value: null }, uPbrN: { value: null },   // материалы: цвет + высота; нормаль, шероховатость, AO
  uCShadow: { value: null }, uCShadowR: { value: new THREE.Vector4(0, 0, 1, 0) },   // тени облаков: центр, 1 / размер
  uCSun: { value: new THREE.Vector4(0, 1, 1500, 2800) },    // наклон луча (dx/dy, dz/dy), низ и верх облаков
  uSeaN: { value: 0 },   // ночь в городе: сколько его зарева убрать из отражений открытого моря
  uRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflP: { value: new THREE.Vector4() },  // отражение: картинка, матрица; x — плоскость, y — дальность
  uGWeather: { value: new THREE.Vector4() },   // x — дождь, y — мокро, z — время, w — ночь
};

export const L = Object.fromEntries(LAYERS.map((n, i) => [n, i + '.0']));

// Куски шейдеров
export const PBR_GLSL = /* glsl */`
  uniform vec4 uGfx, uGWeather;
  uniform highp sampler2DArray uPbrA, uPbrN;
  vec4 pbrA(vec2 uv, float l) { vec4 c = texture(uPbrA, vec3(uv, l)); c.rgb *= c.rgb; return c; }
  vec3 pbrMean(float l) { vec3 c = textureLod(uPbrA, vec3(0.5, 0.5, l), 12.0).rgb; return c * c; }
  vec4 pbrN(vec2 uv, float l) { vec4 n = texture(uPbrN, vec3(uv, l)); n.xy = n.xy * 2.0 - 1.0; return n; }`;

export const CLOUD_SHADE_GLSL = /* glsl */`
  uniform sampler2D uCShadow; uniform vec4 uCShadowR, uCSun;
  // Тень облаков в точке мира: карта хранит, сколько солнца проходит вдоль луча, приведённого к земле
  float cloudShade(vec3 p) {
    vec2 q = p.xz - uCSun.xy * p.y;
    vec2 uv = (q - uCShadowR.xy) * uCShadowR.z + 0.5;
    vec2 e = abs(uv - 0.5);
    float s = texture2D(uCShadow, uv).r;
    s = mix(s, 1.0, smoothstep(0.42, 0.5, max(e.x, e.y)));
    return mix(s, 1.0, smoothstep(uCSun.z, uCSun.w, p.y));
  }`;

// Обернуть onBeforeCompile материала. Ключ программы — свой: у одинаковых обёрток three.js иначе спутал бы шейдеры
export function patch(mat, key, fn) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => { prev.call(mat, shader, r); fn(shader); };
  const was = prev.toString().length;
  mat.customProgramCacheKey = () => 'gfx-' + key + '-' + was;
}
export const use = (shader, ...names) => { for (const n of names) shader.uniforms[n] = U[n]; };

// Тень облаков на солнечном свете материала (солнце — направленный свет № 0)
export function addCloudShade(shader, uniformsOnly = false) {
  use(shader, 'uGfx', 'uCShadow', 'uCShadowR', 'uCSun');
  let f = shader.fragmentShader;
  if (!f.includes('uniform vec4 uGfx')) f = f.replace('#include <common>', '#include <common>\nuniform vec4 uGfx;');
  f = f.replace('#include <common>', '#include <common>\n' + CLOUD_SHADE_GLSL);
  if (!uniformsOnly) {
    f = f.replace('#include <lights_fragment_begin>', `
      float gCloud = uGfx.w > 0.001 ? mix(1.0, cloudShade(cameraPosition + vFogDir), uGfx.w) * uCShadowR.w : 1.0;   // w — свет у героя: солнце уже ослаблено им
      ` + THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
      #if UNROLLED_LOOP_INDEX == 0
      directLight.color *= gCloud;
      #endif`));
  }
  shader.fragmentShader = f;
}
