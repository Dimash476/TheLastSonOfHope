import { PBR_GLSL, addCloudShade, patch, use } from './shared.js';
import { QUAY_X } from '../world/layout.js';

// Поверхности города: асфальт, тротуары, газоны, фасады и комнаты за окнами, вода.
// Всё добавлено поверх прежних шейдеров и включается униформой uGfx (выключено — прежняя картинка).

// Отражение плоскостью: свой кадр мира «из-под земли» (gfx/reflect.js), размытый шероховатостью
const REFL_GLSL = /* glsl */`
  uniform sampler2D uRefl; uniform mat4 uReflM; uniform vec4 uReflP;
  vec4 planar(vec3 p, vec2 push, float lod, float streak) {
    vec4 c = uReflM * vec4(p, 1.0); vec2 uv = c.xy / c.w + push;
    vec4 s = vec4(0.0); float w = 0.0;
    // Мокрый асфальт вытягивает огни к зрителю — столбик выборок по вертикали
    for (float i = -3.0; i <= 3.0; i++) { float k = exp(-i * i * 0.16); s += min(textureLod(uRefl, uv + vec2(push.y * i * 0.3, streak * i), lod), vec4(24.0)) * k; w += k; }
    vec2 e = smoothstep(vec2(0.0), vec2(0.03), uv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - uv);
    return s / w * e.x * e.y;
  }
  // Круги от капель: две сетки, у каждой клетки своё время
  float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 ripples(vec2 p, float t) {
    vec2 g = vec2(0.0);
    for (float k = 0.0; k < 2.0; k++) {
      vec2 q = p * (1.7 + k * 0.9) + k * 7.3, id = floor(q), f = fract(q) - 0.5;
      float r = rh(id + k), ph = fract(t * (1.1 + 0.5 * r) + r * 7.0); f -= (vec2(rh(id + floor(t * (1.1 + 0.5 * r) + r * 7.0) + 3.1), rh(id + 9.7)) - 0.5) * 0.4;
      float d = length(f), w = (d - ph * 0.45) * 26.0;
      g += f / max(d, 1e-3) * sin(w) * exp(-w * w * 0.12) * (1.0 - ph) * smoothstep(0.5, 0.35, d);
    }
    return g;
  }`;

export function patchGround(mat) {
  patch(mat, 'ground', (s) => {
    use(s, 'uGfx', 'uGWeather', 'uPbrA', 'uPbrN', 'uRefl', 'uReflM', 'uReflP');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PBR_GLSL + REFL_GLSL)
      .replace('float groundWet = 0.0, puddle = 0.0, gAO = 1.0;', 'float groundWet = 0.0, puddle = 0.0, gAO = 1.0, gRough = 0.92, gRoad = 0.0; vec2 gNrm = vec2(0.0);')
      .replace('diffuseColor.rgb = col;', `
            if (uGfx.x > 0.5) {
              // Материал по месту: проезжая часть — асфальт, зелёное — трава, остальное — бетон и камень.
              // Цвет места прежний, текстура добавляет к нему зерно, трещины и рельеф
              gRoad = isRoad * roads;
              float green = smoothstep(0.015, 0.05, col.g - max(col.r, col.b));
              float layer = gRoad > 0.5 ? 4.0 : green > 0.5 ? 2.0 : 5.0;
              vec2 uv1 = p / 3.6, uv2 = mat2(0.83, -0.56, 0.56, 0.83) * p / 23.0;
              vec4 tA = pbrA(uv1, layer), tN = pbrN(uv1, layer);
              vec3 mean = pbrMean(layer);
              float big = dot(pbrA(uv2, layer).rgb, vec3(0.33)) / dot(mean, vec3(0.33));
              vec3 rel = clamp(tA.rgb / mean, 0.0, 2.6) * mix(1.0, big, 0.6);
              // Наезженные полосы: гладкие и темнее, между ними — светлее
              if (gRoad > 0.5) {
                float lane = min(abs(abs(d.x - 3.6) - 0.85), 9.0), lane2 = min(abs(abs(d.y - 3.6) - 0.85), 9.0);
                float tr = (1.0 - smoothstep(0.1, 0.55, d.x < d.y ? lane : lane2)) * step(uWalk, max(d.x, d.y));
                rel *= 1.0 - 0.14 * tr; tN.z -= 0.10 * tr; tN.xy *= 1.0 - 0.4 * tr;
              }
              col *= mix(vec3(1.0), rel, 0.85);
              gNrm = tN.xy * (green > 0.5 ? 0.8 : 1.0); gRough = tN.z; gAO *= mix(1.0, tN.w, 0.8);
              // Лужи стоят в низинах самой текстуры и вдоль бордюра, край — по щебню, а не по линейке
              float gut = gRoad * (1.0 - smoothstep(0.3, 2.2, uRoad - minD));
              float low = vnoise(p * 0.06) * 0.62 + vnoise(p * 0.31) * 0.28 + gut * 0.14 - tA.a * 0.10;
              puddle = max(puddle * 0.6, uWet * smoothstep(0.47, 0.54, low) * roads * (1.0 - green));
              groundWet = max(groundWet, uWet * (0.55 + 0.35 * gRoad) * (1.0 - 0.7 * green));
              col *= 1.0 - 0.30 * uWet * (1.0 - green * 0.6);
              gNrm *= 1.0 - 0.94 * puddle; gNrm *= 1.0 - 0.68 * uWet;   // вода затягивает ямки: иначе против света мокрый асфальт блестел, как кожа
            }
            diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uGfx.x > 0.5) roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 gWN = vec3(0.0, 1.0, 0.0);
        if (uGfx.x > 0.5) {
          vec2 n = gNrm;
          float cd = length(vWPos - cameraPosition);
          if (uGWeather.x > 0.01 && cd < 45.0) n += ripples(vWPos.xz, uGWeather.z) * uGWeather.x * 0.35 * max(puddle, 0.25 * groundWet) * (1.0 - smoothstep(20.0, 45.0, cd));
          gWN = normalize(vec3(n.x, 1.0, n.y));
          normal = normalize((viewMatrix * vec4(gWN, 0.0)).xyz);
        }`)
      .replace('#include <opaque_fragment>', `
        if (uGfx.z > 0.001 && max(groundWet, puddle) > 0.02 && uReflP.x > -0.5) {
          vec3 vd = cameraPosition - vWPos; float dl = length(vd); vd /= dl;
          float fr = pow(1.0 - clamp(vd.y, 0.0, 1.0), 5.0), film = groundWet * (1.0 - puddle);
          float F = puddle * (0.09 + 0.91 * fr) + film * (0.07 + 0.55 * fr);
          float fade = (1.0 - smoothstep(uReflP.y * 0.6, uReflP.y, dl)) * uGfx.z;
          vec4 r = planar(vWPos, gWN.xz * vec2(0.05, 0.12) * mix(1.4, 0.45, puddle), mix(2.6, 0.4, puddle), mix(0.022, 0.0025, puddle) * clamp(12.0 / dl, 0.25, 1.0));
          float k = clamp(F * fade, 0.0, 1.0);
          outgoingLight = outgoingLight * (1.0 - r.a * k * 0.6) + r.rgb * k;
        }
        if (uGfx.x > 0.5) outgoingLight = min(outgoingLight, vec3(20.0));
        #include <opaque_fragment>`);
    addCloudShade(s);
  });
}

// ---------------------------------------------------------------- фасады
// Комната за окном в метрах: свои стены на 1–3 окна, пол, потолок с лампами, мебель, иногда человек.
// Лучи пересекают коробки по-настоящему — при движении камеры видно, что внутри есть глубина
const ROOM_GLSL = /* glsl */`
  float rh1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float rbox(vec3 ro, vec3 rd, vec3 c, vec3 h, inout vec3 n) {
    vec3 m = 1.0 / rd, k = abs(m) * h, q = (ro - c) * m, t1 = -q - k, t2 = -q + k;
    float a = max(max(t1.x, t1.y), t1.z), b = min(min(t2.x, t2.y), t2.z);
    if (a > b || a < 0.0) return 1e9;
    n = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
    return a;
  }
  // Корешки и коробки: в основном бумага, дерево и серое, изредка цвет
  vec3 spine(float k) {
    vec3 c = mix(vec3(0.62, 0.56, 0.46), vec3(0.20, 0.17, 0.15), rh1(k * 91.0));
    return mix(c, vec3(rh1(k * 37.0), rh1(k * 53.0), rh1(k * 13.0)) * 0.6, 0.65 * step(0.6, rh1(k * 71.0)));
  }
  // kind: 0 — жильё, 1 — офис, 2 — витрина. day — цвет при свете из окна, lit — при включённой лампе
  void room2(vec3 ro, vec3 rd, float W, float H, float D, float r, float kind, out vec3 day, out vec3 lit) {
    float r1 = rh1(r + 1.7), r2 = rh1(r + 5.3), r3 = rh1(r + 9.1), r4 = rh1(r + 13.7);
    vec3 t3 = vec3(((rd.x > 0.0 ? W : 0.0) - ro.x) / rd.x, ((rd.y > 0.0 ? H : 0.0) - ro.y) / rd.y, (D - ro.z) / rd.z);
    float t = min(t3.x, min(t3.y, t3.z)); vec3 p = ro + rd * t, alb; vec3 n = vec3(0.0); float glow = 0.0;
    vec3 paint = kind > 1.5 ? mix(vec3(0.80, 0.74, 0.66), vec3(0.62, 0.66, 0.72), r1) : mix(mix(vec3(0.80, 0.75, 0.66), vec3(0.58, 0.66, 0.70), step(0.5, r1)), vec3(0.72, 0.56, 0.48), step(0.82, r1));
    if (t == t3.y) {
      if (rd.y > 0.0) {
        alb = vec3(0.86);
        vec2 lq = kind > 0.5 ? abs(fract(p.xz / vec2(1.8, 1.8)) - 0.5) : abs((p.xz - vec2(W, D) * 0.5) / vec2(1.4, 1.4));
        glow = step(max(lq.x * (kind > 0.5 ? 1.2 : 1.0), lq.y * (kind > 0.5 ? 2.6 : 1.0)), kind > 0.5 ? 0.36 : 0.2);
      } else {
        float pl = fract(p.x * 5.5 + floor(p.z * 0.8) * 0.37);
        alb = kind > 0.5 ? vec3(0.34, 0.35, 0.37) * (0.92 + 0.08 * step(0.5, fract(p.x) + fract(p.z) - floor(fract(p.x) + fract(p.z)))) : mix(vec3(0.42, 0.28, 0.17), vec3(0.55, 0.42, 0.28), r2) * (0.86 + 0.14 * smoothstep(0.0, 0.08, pl));
        vec2 rug = abs(p.xz - vec2(W * 0.5, D * 0.5)) - vec2(W * 0.3, D * 0.22);
        if (kind < 0.5 && max(rug.x, rug.y) < 0.0) alb = mix(vec3(0.5, 0.16, 0.13), vec3(0.18, 0.28, 0.42), step(0.5, r3)) * (0.8 + 0.2 * step(-0.12, max(rug.x, rug.y)));
      }
    } else if (t == t3.z) {
      alb = paint;
      // Картина или доска на стене, дверь сбоку
      vec2 q = abs(p.xy - vec2(W * (0.35 + 0.3 * r2), 1.75)) - vec2(0.35 + 0.5 * r3, 0.28 + 0.22 * r4);
      float in1 = max(q.x, q.y);
      if (in1 < 0.0) alb = in1 > -0.05 ? vec3(0.12, 0.1, 0.09) : mix(vec3(0.75, 0.7, 0.6), vec3(rh1(r + 20.0), rh1(r + 21.0), rh1(r + 22.0)) * 0.7, 0.6 + 0.4 * sin(p.x * 7.0 + p.y * 9.0 + r * 50.0));
      vec2 dr = vec2(abs(p.x - W * 0.86) - 0.45, p.y - 2.1);
      if (max(dr.x, dr.y) < 0.0) alb = vec3(0.30, 0.22, 0.16);
    } else {
      alb = paint * 0.9;
      // Стеллаж вдоль боковой стены: полки и корешки
      if (r4 > 0.72 && p.y < 2.2 && p.z > 0.8 && p.z < D - 0.5) {
        vec2 sh = vec2(p.z / 0.11, p.y / 0.42); float bk = rh1(floor(sh.x) + floor(sh.y) * 31.0 + r * 7.0);
        alb = fract(sh.y) < 0.09 || fract(sh.y) > 0.45 + 0.5 * bk ? vec3(0.20, 0.15, 0.11) : spine(bk);
      }
    }
    // Мебель: стол или диван, шкаф, монитор или торшер
    vec3 nb = vec3(0.0); float tb;
    if (kind > 1.5) {
      for (float i = 0.0; i < 2.0; i++) {
        tb = rbox(ro, rd, vec3(W * (0.3 + 0.42 * i), 0.55, 1.5 + 1.1 * r2 + 1.7 * i), vec3(0.55, 0.55, 0.45), nb);
        if (tb < t) { t = tb; n = nb; alb = mix(vec3(0.75, 0.72, 0.68), vec3(rh1(r + i), rh1(r + i + 2.0), rh1(r + i + 4.0)), 0.55); }
      }
      tb = rbox(ro, rd, vec3(W * 0.5, 1.15, D - 0.35), vec3(W * 0.42, 1.15, 0.3), nb);
      if (tb < t) { t = tb; n = nb; vec3 q = ro + rd * t; vec2 g = vec2(q.x / 0.3, q.y / 0.5); alb = fract(g.y) < 0.12 ? vec3(0.8) : spine(rh1(floor(g.x) + floor(g.y) * 17.0 + r)) * 1.3; }
    } else if (kind > 0.5) {
      for (float i = 0.0; i < 2.0; i++) {
        vec3 c = vec3(W * (0.28 + 0.44 * i), 0.72, 1.3 + 1.6 * i * r2 + r3);
        tb = rbox(ro, rd, c, vec3(0.75, 0.035, 0.38), nb); if (tb < t) { t = tb; n = nb; alb = vec3(0.62, 0.55, 0.45); }
        tb = rbox(ro, rd, c + vec3(0.1, 0.27, 0.08), vec3(0.28, 0.17, 0.025), nb); if (tb < t) { t = tb; n = nb; alb = vec3(0.05, 0.06, 0.08); glow = step(0.5, -nb.z) * 0.35 * step(0.4, r1); }
        tb = rbox(ro, rd, c + vec3(0.2, -0.25, 0.75), vec3(0.24, 0.45, 0.24), nb); if (tb < t) { t = tb; n = nb; alb = vec3(0.09, 0.10, 0.12); }
      }
    } else {
      tb = rbox(ro, rd, vec3(W * (0.3 + 0.4 * r3), 0.36, D * 0.62), vec3(min(1.0, W * 0.32), 0.36, 0.42), nb);
      if (tb < t) { t = tb; n = nb; alb = mix(vec3(0.42, 0.36, 0.30), vec3(0.24, 0.30, 0.38), step(0.5, r2)); }
      tb = rbox(ro, rd, vec3(W * (0.3 + 0.4 * r3), 0.62, D * 0.62 + 0.35), vec3(min(1.0, W * 0.32), 0.3, 0.12), nb);
      if (tb < t) { t = tb; n = nb; alb = mix(vec3(0.38, 0.32, 0.27), vec3(0.21, 0.27, 0.34), step(0.5, r2)); }
      tb = rbox(ro, rd, vec3(W * (0.88 - 0.76 * step(0.5, r3)), 0.95, D * 0.45), vec3(0.16, 0.2, 0.16), nb);
      if (tb < t) { t = tb; n = nb; alb = vec3(0.95, 0.85, 0.65); glow = 0.8; }
    }
    // Человек: силуэт на плоскости, стоит или прохаживается
    if (r2 > 0.78) {
      float zc = 1.0 + 1.6 * r1, tp = (zc - ro.z) / rd.z; vec3 q = ro + rd * tp;
      q.x -= W * (0.3 + 0.4 * r4) + 0.4 * sin(uGWeather.z * 0.12 + r * 40.0);
      float b = min(length((q.xy - vec2(0.0, 1.60)) * vec2(1.15, 1.0)) - 0.12, max(abs(q.x) - 0.20 + 0.05 * smoothstep(1.0, 0.2, q.y), max(q.y - 1.45, -q.y)));
      if (tp < t && b < 0.0) { t = tp; n = vec3(0.0, 0.0, -1.0); glow = 0.0; alb = q.y > 1.47 ? vec3(0.42, 0.29, 0.22) : q.y > 0.85 ? mix(vec3(0.7), vec3(rh1(r + 30.0), rh1(r + 31.0), rh1(r + 32.0)), 0.7) * 0.7 : vec3(0.08, 0.09, 0.13); }
    }
    p = ro + rd * t;
    vec3 dl = vec3(W * 0.5, H - 0.25, D * 0.5) - p; float dd = dot(dl, dl);
    float nd = n == vec3(0.0) ? 0.75 : 0.35 + 0.65 * max(dot(n, dl) / sqrt(dd + 1e-3), 0.0);
    float corner = smoothstep(0.0, 0.5, min(min(p.x, W - p.x), min(p.y, D - p.z)));
    day = alb * exp(-p.z * 0.40) * (0.6 + 0.4 * corner) * (0.55 + 0.45 * max(-n.z, step(dot(n, n), 0.5) * 0.7));
    lit = alb * (0.22 + 1.15 * nd / (1.0 + 0.20 * dd)) * (0.6 + 0.4 * corner) + glow * vec3(1.5);
  }`;

export function patchBuildings(mat) {
  patch(mat, 'building', (s) => {
    use(s, 'uGfx', 'uGWeather', 'uPbrA', 'uPbrN');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PBR_GLSL + ROOM_GLSL)
      .replace('step(4.4, vBPos.y)', 'step(uGfx.x > 0.5 ? 3.6 : 4.4, vBPos.y)')   // витрина не залезает полосой на второй этаж
      .replace('float winMask = 0.0;', 'float winMask = 0.0, gShop = 0.0, gWall = 0.0; vec3 gLit = vec3(0.0), gBN = vec3(0.0); float gBR = -1.0;')
      // Стена: штукатурка или бетон с рельефом, крыша — бетон с гравием
      .replace('// ---- Комната за окном (interior mapping) ----', `
          if (uGfx.x > 0.5) {
            vec2 tuv = wall > 0.5 ? fuv / 3.4 : vBPos.xz / 4.2;
            float ly = wall > 0.5 ? (isRes + isBrick > 0.5 ? 6.0 : 5.0) : 5.0;
            vec4 ta = pbrA(tuv, ly), tn = pbrN(tuv, ly); vec3 mean = pbrMean(ly);
            float big = dot(pbrA(tuv * 0.13 + 0.37, 5.0).rgb, vec3(0.33)) / dot(pbrMean(5.0), vec3(0.33));
            wallCol *= mix(vec3(1.0), clamp(ta.rgb / mean, 0.0, 2.0) * big, 0.75 * (1.0 - isGlass));
            // Швы плит у офисов, потёки под окнами
            float under = smoothstep(0.0, 0.5, f.y) * (1.0 - smoothstep(rect.z - 0.02, rect.z, f.y)) * step(rect.x, f.x) * step(f.x, rect.y);
            wallCol *= 1.0 - 0.16 * under * bh21(vec2(floor(fuv.x * 9.0), id.y)) * (1.0 - wFar) * wall * (1.0 - isGlass);
            // Бетон между стёклами чуть темнее стыка: проём утоплен, сверху и слева — тень
            vec3 TT = wall > 0.5 ? (xFace ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) : vec3(1.0, 0.0, 0.0), BB = wall > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
            vec2 nn = tn.xy * 0.75 * (1.0 - isGlass);
            // Швы кладки дают свет и тень
            nn += isBrick * bfade * vec2(step(bf.x, 0.10) - step(0.97, bf.x), step(bf.y, 0.16) - step(0.94, bf.y)) * 0.30;
            nn *= 1.0 - winMask;
            // Стёкла стоят не идеально ровно: отражение на каждой панели чуть своё, как у настоящих башен
            vec2 tilt = (vec2(bh21(id + 3.7), bh21(id + 11.3)) - 0.5) * 0.030 + (f - 0.5) * vec2(0.020, 0.012);
            nn += tilt * winMask * (1.0 - wFar) * step(0.5, wall);
            gBN = TT * nn.x + BB * nn.y;
            gBR = mix(tn.z, 0.78, isGlass); gWall = 1.0;
          }

          // ---- Комната за окном (interior mapping) ----`)
      .replace('interior = mix(room, vec3(0.3, 0.29, 0.27) * (0.55 + 0.9 * winMacro), wFar);', `
          if (uGfx.x > 0.5 && wall > 0.5 && winMask > 0.01 && wFar < 0.99) {
            // Сколько окон у комнаты: в офисах 2–3, в квартирах 1–2 (свой набор на каждом этаже)
            float fl = id.y + floor(vBPos.x * 0.01) * 7.0 + floor(vBPos.z * 0.01) * 13.0;
            float nW = isGlass > 0.5 ? 4.0 : isOffice > 0.5 ? 2.0 + step(0.5, bh21(vec2(fl, 2.0))) : 1.0 + step(0.45, bh21(vec2(fl, 3.0)));
            float off = floor(bh21(vec2(fl, 5.0)) * nW), gx = floor((id.x + off) / nW);
            float rr = bh21(vec2(gx, fl) + (xFace ? 17.0 : 0.0));
            gShop = storefront * step(id.y, 0.5);
            vec3 r0 = vec3(fuv.x - (gx * nW - off) * cellSize.x, fuv.y - id.y * cellSize.y, 0.0);
            vec3 dir = normalize(rd), dayC, litC;
            dir.z = max(dir.z, 0.05);
            room2(r0, dir, nW * cellSize.x, 3.45, mix(3.6, 6.8, bh21(vec2(gx, fl + 0.5))), rr * 91.0, gShop > 0.5 ? 2.0 : isGlass + isOffice > 0.5 ? 1.0 : 0.0, dayC, litC);
            winRnd = mix(gShop > 0.5 ? 0.35 + 0.65 * rr : rr, winRnd, wFar);
            // Шторы по бокам и жалюзи, опущенные до разной высоты, — у каждого окна свои
            float w1 = bh21(id + 5.1), w2 = bh21(id + 8.9);
            float cur = isRes + isBrick > 0.5 && gShop < 0.5 ? 0.42 * w1 * step(0.25, w2) : 0.0;
            float side = step(min(wuv.x, 1.0 - wuv.x), cur * 0.5);
            float bl = (isOffice > 0.5 && gShop < 0.5 ? 1.0 : 0.0) * step(1.0 - 0.8 * w1 * step(0.5, w2), wuv.y);
            vec3 cloth = mix(vec3(0.82, 0.78, 0.70), mix(vec3(0.60, 0.36, 0.30), vec3(0.38, 0.46, 0.52), step(0.5, w2)), step(0.6, w1)) * (0.80 + 0.20 * sin(wuv.x * 75.0 + w1 * 9.0));
            vec3 slat = vec3(0.78, 0.77, 0.74) * (0.72 + 0.28 * smoothstep(0.1, 0.6, fract(wuv.y * 26.0)));
            dayC = mix(mix(dayC, cloth * 0.75, side), slat * 0.75, bl); litC = mix(mix(litC, cloth * 0.55, side), slat * 0.42, bl);
            // Проём утоплен в стену: тень сверху и сбоку
            float rev = smoothstep(0.0, 0.09, 1.0 - wuv.y) * mix(0.75, 1.0, smoothstep(0.0, 0.07, wuv.x));
            room = dayC * mix(0.45, 1.0, rev);
            gLit = litC;
          } else gLit = room;
          interior = mix(room, vec3(0.3, 0.29, 0.27) * (0.55 + 0.9 * winMacro), wFar);
          gLit = mix(gLit, interior, wFar);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (gBR >= 0.0) roughnessFactor = mix(gBR, 0.5, uGWeather.y * 0.6);')
      // Стекло чуть мягче прежнего, а солнце в нём ограничено: панели стоят под разным углом, и блик ловит то одна,
      // то другая — без предела одна точка заливала бы свечением полкадра
      .replace('roughnessFactor = mix(roughnessFactor, 0.05, winMask);', 'roughnessFactor = mix(roughnessFactor, uGfx.x > 0.5 ? 0.11 : 0.05, winMask);')
      .replace('#include <opaque_fragment>', 'if (uGfx.x > 0.5) outgoingLight = min(outgoingLight, vec3(14.0));\n#include <opaque_fragment>')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (gWall > 0.5) normal = normalize(normal + (viewMatrix * vec4(gBN, 0.0)).xyz);')
      .replace('(interior * 1.4 + 0.08)', '((uGfx.x > 0.5 ? gLit * 0.92 : interior * 1.4) + 0.08)');
    addCloudShade(s);
  });
}

// Вода: отражения берегов и домов (когда плоскость отражения — вода) и тени облаков
export function patchWater(mat) {
  patch(mat, 'water', (s) => {
    use(s, 'uGfx', 'uRefl', 'uReflM', 'uReflP', 'uSeaN');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uGfx;\nuniform float uSeaN;\n' + REFL_GLSL)
      // Карта неба одна на весь кадр, и ночью у её горизонта — зарево города: открытое море его не отражает
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (uGfx.x > 0.5 && uSeaN > 0.0) {
          // У набережной зарево видно, только если отражённый взгляд идёт к городу (на запад); дальше от берега — ниоткуда
          float sx = vWaterPos.x - ${QUAY_X.toFixed(1)}, ex = (vec4(reflect(-normalize(vViewPosition), normal), 0.0) * viewMatrix).x;
          radiance *= 1.0 - uSeaN * max(smoothstep(100.0, 2200.0, sx), smoothstep(-0.35, 0.35, ex) * smoothstep(-250.0, 150.0, sx));
        }`)
      // Склон волны, отвёрнутый от зрителя, отражал бы небо «под горизонтом» — чёрные чёрточки вдали.
      // Настоящая вода отразит там соседнюю волну: не даём отражённому лучу уйти ниже горизонта
      .replace('#include <lights_physical_fragment>', `
        if (uGfx.x > 0.5) {
          vec3 wV = normalize(vViewPosition), wU = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, wR = reflect(-wV, normal);
          float wy = dot(wR, wU);
          if (wy < 0.03 && dot(wV, wU) > 0.0) normal = normalize(normalize(wR + wU * (0.03 - wy)) + wV);
        }
        #include <lights_physical_fragment>`)
      .replace('#include <opaque_fragment>', `
        if (uGfx.z > 0.001) {
          vec3 vd = cameraPosition - vWaterPos; float dl = length(vd); vd /= dl;
          vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz;
          float F = 0.05 + 0.95 * pow(1.0 - clamp(vd.y, 0.0, 1.0), 4.0);
          vec4 r = planar(vWaterPos, wn.xz * vec2(0.10, 0.22) * clamp(30.0 / dl, 0.15, 1.0), 0.8, 0.004);
          float k = clamp(F * (1.0 - smoothstep(uReflP.y * 0.6, uReflP.y, dl)) * uGfx.z, 0.0, 1.0) * (1.0 - isleFoam);
          outgoingLight = outgoingLight * (1.0 - r.a * k) + r.rgb * k;
        }
        #include <opaque_fragment>`);
    addCloudShade(s);
  });
}
export const patchShade = (mat, key) => patch(mat, 'shade-' + key, (s) => addCloudShade(s));
