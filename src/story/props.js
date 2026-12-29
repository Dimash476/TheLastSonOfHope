import * as THREE from 'three';

// Предметы сюжета, которых нет в мире: корабль Илиры, капсула с младенцем, звезда дома Вэйр, древние врата у острова,
// молния, блик звезды в объективе, пылинки-штрихи скорости, след двигателя. Всё процедурное, без новых моделей.

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

// Тёплый белый свет дома Вэйр: им светятся корабль, капсула и знак
export const VEIR_LIGHT = new THREE.Color(1.0, 0.86, 0.62);

const glowMat = (color, k = 3) => new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(k), toneMapped: false });

// Свечение-«капля» вокруг точки (двигатель, огонь капсулы): спрайт с мягким краем
export function glowSprite(color, size, { soft = 0.25 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(soft, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const m = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), color: color.clone().multiplyScalar(2.2), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

// Обшивка корабля: светлые панели, тёмные швы, заклёпки; та же картинка — карта шероховатости (швы матовые)
function hullTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#d6cfc2';
  g.fillRect(0, 0, 512, 256);
  // Панели разной ширины, чуть разного тона
  let x = 0;
  while (x < 512) {
    const w = 40 + Math.floor(Math.random() * 60);
    let y = 0;
    while (y < 256) {
      const h = 36 + Math.floor(Math.random() * 44);
      const t = 200 + Math.floor(Math.random() * 22);
      g.fillStyle = `rgb(${t + 8},${t + 2},${t - 8})`;
      g.fillRect(x + 1, y + 1, w - 2, h - 2);
      y += h;
    }
    x += w;
  }
  // Швы
  g.strokeStyle = 'rgba(40,36,34,0.85)';
  g.lineWidth = 1.5;
  x = 0;
  while (x < 512) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); x += 40 + Math.floor(Math.random() * 60); }
  for (let y = 0; y < 256; y += 48 + Math.floor(Math.random() * 30)) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  // Заклёпки и мелкие люки
  g.fillStyle = 'rgba(60,56,52,0.7)';
  for (let i = 0; i < 260; i++) g.fillRect(Math.random() * 512, Math.random() * 256, 1.5, 1.5);
  g.strokeStyle = 'rgba(70,64,60,0.6)';
  for (let i = 0; i < 14; i++) g.strokeRect(Math.random() * 480, Math.random() * 230, 10 + Math.random() * 20, 6 + Math.random() * 10);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Плазма двигателя: кольца, бегущие к центру, по краю ярче
const PLASMA_F = `uniform float uTime, uK; uniform vec3 uColor; varying vec2 vUv;
  void main() { vec2 p = vUv - 0.5; float r = length(p) * 2.0; if (r > 1.0) discard;
    float rings = 0.5 + 0.5 * sin(r * 26.0 - uTime * 30.0 + sin(atan(p.y, p.x) * 3.0 + uTime * 4.0));
    float core = pow(1.0 - r, 0.6); float edge = smoothstep(1.0, 0.55, r);
    float a = uK * edge * (0.55 + 0.45 * core + 0.3 * rings * (1.0 - core));
    gl_FragColor = vec4(uColor * (2.2 + 2.5 * core) * a, a); }`;
const PLAIN_V = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

// Дождь на стекле: вертикальные штрихи, текстура бежит вниз
export function rainTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 256;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 128, 256);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 128, y = Math.random() * 256, l = 8 + Math.random() * 40;
    const grd = g.createLinearGradient(x, y, x, y + l);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.7, `rgba(255,255,255,${0.25 + Math.random() * 0.5})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(x, y, 1 + Math.random() * 1.5, l);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// ---------------------------------------------------------------- корабль Илиры
// Светлая игла ~38 м: вытянутый фюзеляж с панелями обшивки, два отведённых назад крыла с горящей кромкой,
// две гондолы с плазмой, V-образные кили, тёплые швы света дома Вэйр, стеклянная кабина с силуэтом внутри,
// навигационные огни. Нос смотрит по +Z
export class Ship {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const tex = hullTexture();
    const hullMat = new THREE.MeshStandardMaterial({ map: tex, roughnessMap: tex, color: 0x66625c, metalness: 0.8, roughness: 0.58 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x24221f, metalness: 0.7, roughness: 0.45 });
    const trim = glowMat(VEIR_LIGHT, 0.7);
    // Фюзеляж: тело вращения по профилю, сплющенное по высоте
    const prof = [[-19, 0.9], [-16, 1.9], [-12, 2.6], [-7, 3.0], [-2, 3.05], [3, 2.8], [7, 2.3], [11, 1.6], [15, 0.9], [18.5, 0.3], [19.6, 0.02]];
    const pts = prof.map(([z, r]) => new THREE.Vector2(r, z));
    const hullGeo = new THREE.LatheGeometry(pts, 36);
    hullGeo.rotateX(Math.PI / 2);
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.scale.set(1, 0.6, 1);
    tex.repeat.set(3, 7);
    g.add(hull);
    // Нижний киль-гондола и хребет
    const belly = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 14), darkMat);
    belly.position.set(0, -1.6, -4);
    g.add(belly);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 16), darkMat);
    spine.position.set(0, 1.7, -7);
    g.add(spine);
    // Крылья: плоские дельты, отведены назад; по кромке — свет
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 4); wingShape.lineTo(13.5, -5.5); wingShape.lineTo(15, -9.5); wingShape.lineTo(4.5, -10.5); wingShape.lineTo(0, -8);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.12, bevelSegments: 2 });
    wingGeo.rotateX(Math.PI / 2);
    this.navLights = [];
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, hullMat);
      w.scale.set(s, 1, 1);
      w.position.set(s * 1.8, -0.35, -2);
      g.add(w);
      // Кромка: тонкая светящаяся полоса вдоль передней грани
      const edge = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.07, 0.09), trim);
      edge.position.set(s * 8.5, -0.1, -2.9);
      edge.rotation.y = s * Math.atan2(9.5, 13.5);
      g.add(edge);
      // Гондола под крылом
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.35, 7.5, 14), darkMat);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(s * 5.2, -1.1, -9.5);
      g.add(eng);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.12, 8, 24), hullMat);
      lip.position.set(s * 5.2, -1.1, -13.2);
      g.add(lip);
      // Плазма сопла
      const u = { uTime: { value: 0 }, uK: { value: 1 }, uColor: { value: new THREE.Color(0.62, 0.78, 1.0) } };
      const plasma = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLAIN_V, fragmentShader: PLASMA_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
      plasma.position.set(s * 5.2, -1.1, -13.3);
      plasma.rotation.y = Math.PI;
      g.add(plasma);
      this.plasma = this.plasma || [];
      this.plasma.push(u);
      const fl = glowSprite(new THREE.Color(0.6, 0.76, 1.0), 5.5);
      fl.position.set(s * 5.2, -1.1, -14.4);
      g.add(fl);
      this.flames = this.flames || [];
      this.flames.push(fl);
      // Кили V-образно
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.6, 4.2), hullMat);
      fin.position.set(s * 2.2, 2.6, -14);
      fin.rotation.z = -s * 0.5;
      fin.rotation.x = -0.25;
      g.add(fin);
      // Навигационные огни: красный слева, зелёный справа — на концах крыльев
      const nav = glowSprite(new THREE.Color(s < 0 ? 1 : 0.2, s < 0 ? 0.15 : 1, 0.15), 1.6, { soft: 0.4 });
      nav.position.set(s * 16.2, -0.2, -11.4);
      g.add(nav);
      this.navLights.push(nav);
    }
    // Хвостовой строб
    this.strobe = glowSprite(new THREE.Color(1, 1, 1), 2.2, { soft: 0.4 });
    this.strobe.position.set(0, 2.4, -16.5);
    g.add(this.strobe);
    // Швы света рода: по хребту и вдоль бортов
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 20), trim);
    line.position.set(0, 2.08, -6);
    g.add(line);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 13), trim);
      side.position.set(s * 2.75, 0.2, -3);
      side.rotation.y = -s * 0.07;
      g.add(side);
    }
    // Кабина: стеклянный колпак, внутри тёплый свет и тёмный силуэт Илиры
    const cabin = new THREE.Group();
    cabin.position.set(0, 1.22, 8);
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x8fa6bf, metalness: 0.05, roughness: 0.04, transparent: true, opacity: 0.28, side: THREE.FrontSide, depthWrite: false, reflectivity: 1, clearcoat: 1 });
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
    glass.scale.set(0.9, 0.72, 1.35);
    glass.renderOrder = 3;
    cabin.add(glass);
    // Дождь на стекле (виден только в грозе)
    this.rainTex = rainTexture();
    this.rainMat = new THREE.MeshBasicMaterial({ map: this.rainTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: 0x9fb8d0 });
    const wet = new THREE.Mesh(new THREE.SphereGeometry(1.26, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), this.rainMat);
    wet.scale.copy(glass.scale);
    wet.renderOrder = 4;
    cabin.add(wet);
    this.rainTex.repeat.set(3, 2);
    // Свет внутри: тёплая панель за спиной Илиры — на её фоне она читается силуэтом, если смотреть спереди
    this.innerMat = new THREE.MeshBasicMaterial({ map: cabinGlow(), color: VEIR_LIGHT.clone().multiplyScalar(1.5), toneMapped: false });
    const back = new THREE.Mesh(new THREE.CircleGeometry(1, 28), this.innerMat);
    back.scale.set(0.92, 0.72, 1);
    back.position.set(0, 0, -0.95);
    cabin.add(back);
    // Пол кабины: тёмный, чтобы под стеклом не просвечивала обшивка
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: 0x0d0b0a }));
    floor.scale.set(1.02, 1.55, 1);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.3;
    cabin.add(floor);
    // Световые нити вдоль бортов
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 1.9), glowMat(VEIR_LIGHT, 1.2));
      strip.position.set(sx * 0.88, 0.36, 0.1);
      cabin.add(strip);
    }
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.7, roughness: 0.4 });
    for (const z of [-1.0, 0.95]) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(1.27, 0.025, 6, 28, Math.PI), frameMat);
      arc.position.set(0, 0, z);
      const kz = Math.sqrt(1 - (z / 1.69) ** 2);
      arc.scale.set(0.9 * kz, 0.72 * kz, 1);
      cabin.add(arc);
    }
    // Силуэт: сидит лицом к носу, видна по грудь; голова склонена к свёртку на руках, волосы до плеч
    const shade = new THREE.MeshBasicMaterial({ color: 0x040303 });
    this.ilena = new THREE.Group();
    this.ilena.position.set(0, -0.02, -0.3);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 4, 10), shade);
    torso.position.set(0, 0.3, 0);
    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.3, 4, 10), shade);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.set(0, 0.52, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.12, 8), shade);
    neck.position.set(0, 0.62, 0.02);
    neck.rotation.x = 0.3;
    const headG = new THREE.Group();
    headG.position.set(0.02, 0.76, 0.07);
    headG.rotation.set(0.5, 0.25, 0.1);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), shade);
    head.scale.set(0.9, 1.1, 1);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 6), shade);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.01, 0.11);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), shade);
    hair.position.set(0, 0.02, -0.05);
    hair.scale.set(1, 1.1, 1);
    headG.add(head, nose, hair);
    for (const sx of [-1, 1]) {
      const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), shade);
      lock.position.set(sx * 0.1, -0.14, -0.06);
      headG.add(lock);
    }
    // Руки кольцом и свёрток
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.3, 4, 8), shade);
      arm.position.set(sx * 0.2, 0.42, 0.14);
      arm.rotation.set(1.2, 0, sx * 0.55);
      this.ilena.add(arm);
    }
    const bundle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), shade);
    bundle.position.set(0.03, 0.46, 0.24);
    bundle.scale.set(1.5, 0.85, 0.9);
    this.ilena.add(torso, shoulders, neck, headG, bundle);
    this.ilenaHead = headG;
    cabin.add(this.ilena);
    // Приборы: огоньки на панели перед ней
    for (let i = 0; i < 5; i++) {
      const dot = glowSprite(new THREE.Color(i % 2 ? 0.5 : 1, i % 2 ? 0.8 : 0.7, i % 3 ? 1 : 0.5), 0.035, { soft: 0.5 });
      dot.position.set(-0.24 + i * 0.12, 0.36, 0.7);
      cabin.add(dot);
    }
    this.cabin = cabin;
    g.add(cabin);
    // Пробоина на правом крыле: огонь (виден, когда корабль ранен — burn), рваный край
    this.fire = glowSprite(new THREE.Color(1.0, 0.42, 0.1), 7);
    this.fire.position.set(7.4, 0.1, -7.5);
    this.fire.visible = false;
    g.add(this.fire);
    this.fire2 = glowSprite(new THREE.Color(1.0, 0.7, 0.3), 3, { soft: 0.15 });
    this.fire2.position.copy(this.fire.position);
    this.fire2.visible = false;
    g.add(this.fire2);
    this.scar = new THREE.Mesh(new THREE.CircleGeometry(1.4, 9), new THREE.MeshBasicMaterial({ color: 0x1a0a06 }));
    this.scar.position.set(7.4, 0.02, -7.5);
    this.scar.rotation.x = -Math.PI / 2;
    this.scar.visible = false;
    g.add(this.scar);
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 60, 2);
    this.fireLight.position.copy(this.fire.position);
    g.add(this.fireLight);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    this.light = new THREE.PointLight(VEIR_LIGHT, 0, 160, 2);
    this.light.position.set(0, 7, -2);
    g.add(this.light);
    // Холодный заполняющий свет снизу-спереди: ночью в грозе без него корабль — чёрное пятно с огнями
    this.fill = new THREE.PointLight(0x8fa8d8, 0, 140, 1.6);
    this.fill.position.set(10, -9, 16);
    g.add(this.fill);
    this.cabinLight = new THREE.PointLight(VEIR_LIGHT, 14, 10, 2);
    this.cabinLight.position.set(0, 1.75, 8.5);
    g.add(this.cabinLight);
    g.visible = false;
    scene.add(g);
    this.vel = new THREE.Vector3();
    this.t = 0;
    this.thrust = 1;
    this.jolt = 0;
  }

  // Поставить и повернуть носом по направлению dir (крен roll вокруг оси носа)
  place(pos, dir, roll = 0) {
    this.group.position.copy(pos);
    _a.copy(dir).normalize();
    _m.lookAt(_a, _b.set(0, 0, 0), UP);
    this.group.quaternion.setFromRotationMatrix(_m);
    if (roll) this.group.rotateZ(roll);
  }

  // Огонь пробоины: k 0..1, t — время для мерцания
  burn(k, t) {
    const on = k > 0.01;
    this.fire.visible = this.fire2.visible = this.scar.visible = on;
    const f = k * (0.7 + 0.3 * Math.sin(t * 17) * Math.sin(t * 6.3));
    this.fire.material.opacity = f;
    this.fire2.material.opacity = f * (0.8 + 0.2 * Math.sin(t * 31));
    this.fire.scale.setScalar(8 + 5 * f);
    this.fireLight.intensity = 300 * f;
  }

  // Живое: плазма, огни, дождь по стеклу, толчок кабины при попадании
  update(dt, { rain = 0 } = {}) {
    this.t += dt;
    for (const u of this.plasma) { u.uTime.value = this.t; u.uK.value = this.thrust * (0.85 + 0.15 * Math.sin(this.t * 23)); }
    for (const fl of this.flames) fl.material.opacity = this.thrust * (0.7 + 0.3 * Math.sin(this.t * 19 + 1));
    const strobe = (this.t % 1.3) < 0.07 || ((this.t + 0.15) % 1.3) < 0.05;
    this.strobe.material.opacity = strobe ? 1 : 0;
    for (const n of this.navLights) n.material.opacity = 0.6 + 0.4 * Math.sin(this.t * 2.1);
    this.rainMat.opacity = rain * 0.55;
    if (rain > 0) this.rainTex.offset.y -= dt * 0.9;
    // Толчок: кабина и силуэт дёргаются и успокаиваются
    if (this.jolt > 0) {
      this.jolt = Math.max(0, this.jolt - dt * 1.6);
      const j = this.jolt * this.jolt;
      this.ilena.rotation.x = Math.sin(this.t * 38) * 0.25 * j;
      this.ilena.position.x = Math.sin(this.t * 27) * 0.08 * j;
      this.ilena.position.y = Math.abs(Math.sin(this.t * 41)) * 0.06 * j;
    }
  }

  // Точка корабля в координатах сцены — сразу по положению и повороту, не дожидаясь матриц кадра
  at(v) { return v.applyQuaternion(this.group.quaternion).add(this.group.position); }

  get nose() { return this.at(_c.set(0, 0, 19)); }
  get cockpit() { return this.at(_c.set(0, 1.4, 8)); }
  get wound() { return this.at(_c.copy(this.fire.position)); }
  get tail() { return this.at(_c.set(0, -1.1, -14)); }
  get hatch() { return this.at(_c.set(0, -1.9, -2)); }
}

// Свет в кабине: ярче к середине стенки, к краям темнеет — так силуэт стоит в пятне света
function cabinGlow() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d'), grd = g.createRadialGradient(32, 32, 4, 32, 32, 40);
  grd.addColorStop(0, '#fff');
  grd.addColorStop(0.6, '#7a6a58');
  grd.addColorStop(1, '#1e1814');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

// ---------------------------------------------------------------- звезда дома Вэйр
// Кристалл с золотым огнём внутри: восьмилучевая звезда из граней (четыре длинных луча, четыре коротких),
// под гранями — светящееся ядро. Её носила Илира, её она кладёт сыну: в ней последняя карта Земли.
// k — насколько горит ядро (0 — погасший кристалл, 1 — ровный огонь, больше — вспышка)
export class VeirStar {
  constructor(size = 0.07) {
    const g = this.group = new THREE.Group();
    const shape = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, r = i % 2 ? 0.34 : (i % 4 === 0 ? 1 : 0.62);
      shape.push([Math.sin(a) * r, Math.cos(a) * r]);
    }
    // Двойная пирамида по контуру звезды: грани ловят свет
    const pos = [];
    for (let i = 0; i < 16; i++) {
      const [x0, y0] = shape[i], [x1, y1] = shape[(i + 1) % 16];
      pos.push(0, 0, 0.28, x0, y0, 0, x1, y1, 0);
      pos.push(0, 0, -0.12, x1, y1, 0, x0, y0, 0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    geo.scale(size, size, size);
    this.mat = new THREE.MeshPhysicalMaterial({
      color: 0xffe6b0, metalness: 0.1, roughness: 0.08, transmission: 0, clearcoat: 1, clearcoatRoughness: 0.05,
      emissive: VEIR_LIGHT.clone(), emissiveIntensity: 1.2, flatShading: true,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    g.add(this.mesh);
    this.glow = glowSprite(VEIR_LIGHT, size * 5, { soft: 0.18 });
    this.glow.position.z = size * 0.3;
    g.add(this.glow);
    this.light = new THREE.PointLight(VEIR_LIGHT, 0, size * 60, 2);
    this.light.position.z = size * 2;
    g.add(this.light);
    this.k = 1;
    this.flare = 0;
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    this.flare = Math.max(0, this.flare - dt * 0.7);
    const f = this.k * (0.85 + 0.15 * Math.sin(this.t * 1.7) * Math.sin(this.t * 0.6)) + this.flare * 3;
    this.mat.emissiveIntensity = 0.15 + 1.6 * f;
    this.glow.material.opacity = Math.min(1, 0.35 * f);
    this.glow.scale.setScalar(this.glowSize ?? 0.35 * (1 + this.flare));
    this.light.intensity = 0.6 * f * (this.lightK ?? 1);
  }
}

// ---------------------------------------------------------------- младенец
// Лицо: мягкий овал, щёки, бровки; глаза закрыты (спит) или открыты (смотрит)
function babyFace(open) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#d9a688';
  g.fillRect(0, 0, 128, 128);
  // Щёки и нос
  const blush = (x, y, r, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(222,120,110,${a})`); gr.addColorStop(1, 'rgba(222,120,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); };
  blush(40, 76, 22, 0.35); blush(88, 76, 22, 0.35); blush(64, 70, 8, 0.25);
  g.strokeStyle = 'rgba(90,50,40,0.75)';
  g.lineCap = 'round';
  if (open) {
    for (const x of [44, 84]) {
      g.fillStyle = '#f2ece6'; g.beginPath(); g.ellipse(x, 60, 9, 6, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#26303a'; g.beginPath(); g.arc(x, 60, 5.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 1.8, 58, 1.6, 0, Math.PI * 2); g.fill();
      g.lineWidth = 1.6; g.beginPath(); g.ellipse(x, 60, 9.5, 6.5, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    }
  } else {
    g.lineWidth = 2.2;
    for (const x of [44, 84]) { g.beginPath(); g.arc(x, 56, 8, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); }
  }
  // Бровки и рот
  g.strokeStyle = 'rgba(150,100,80,0.45)'; g.lineWidth = 2;
  for (const x of [44, 84]) { g.beginPath(); g.arc(x, 52, 12, Math.PI * 1.25, Math.PI * 1.75); g.stroke(); }
  g.strokeStyle = 'rgba(150,70,70,0.8)'; g.lineWidth = 2.4;
  g.beginPath(); g.arc(64, 88, 6, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Свёрток: пелёнка складками (тело вращения с бороздами), край у лица, голова с лицом; на груди — место для звезды.
// Длина ~0,55 м; голова по +Z, лицо смотрит вверх (+Y)
export class Baby {
  constructor() {
    const g = this.group = new THREE.Group();
    const prof = [[-0.27, 0.001], [-0.265, 0.035], [-0.25, 0.068], [-0.22, 0.095], [-0.16, 0.115], [-0.06, 0.125], [0.06, 0.12], [0.15, 0.108], [0.2, 0.098], [0.22, 0.06]];
    const cloth = new THREE.LatheGeometry(prof.map(([z, r]) => new THREE.Vector2(r, z)), 28, 0, Math.PI * 2);
    cloth.rotateX(Math.PI / 2);
    // Складки: волны по окружности и наискосок
    const P = cloth.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(y, x);
      const k = 1 + 0.05 * Math.sin(a * 5 + z * 22) + 0.03 * Math.sin(a * 9 - z * 40);
      P.setXYZ(i, x * k, y * k * 0.82, z);
    }
    cloth.computeVertexNormals();
    this.clothMat = new THREE.MeshPhysicalMaterial({ color: 0xc4baa8, roughness: 0.9, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.8, 0.75, 0.66) });
    const body = new THREE.Mesh(cloth, this.clothMat);
    g.add(body);
    // Край пелёнки вокруг лица — откинутый капюшон
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.028, 8, 20, Math.PI * 1.4), this.clothMat);
    hood.position.set(0, 0.03, 0.22);
    hood.rotation.set(-0.35, 0, Math.PI * 0.8);
    g.add(hood);
    // Голова и лицо
    this.faces = { shut: babyFace(false), open: babyFace(true) };
    this.faceMat = new THREE.MeshStandardMaterial({ map: this.faces.shut, roughness: 0.6 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.063, 24, 16), new THREE.MeshStandardMaterial({ color: 0xd9a688, roughness: 0.6 }));
    head.position.set(0, 0.03, 0.262);
    head.scale.set(1, 0.95, 1.05);
    g.add(head);
    // Лицо — отдельная «маска» на передней полусфере
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.0634, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.3), this.faceMat);
    face.position.copy(head.position);
    face.scale.copy(head.scale);
    face.rotation.x = -0.15;
    g.add(face);
    // Тёмный пушок на макушке: шапочка не заходит на маску лица (иначе их края мерцают)
    const fuzz = new THREE.Mesh(new THREE.SphereGeometry(0.066, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.28), new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 1 }));
    fuzz.position.copy(head.position);
    fuzz.scale.copy(head.scale);
    fuzz.rotation.x = Math.PI / 2 + 0.3;
    g.add(fuzz);
    this.head = head;
    this.star = null;
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  // Звезда на пелёнке, на груди
  setStar(star) {
    this.star = star;
    if (!star) return;
    star.group.position.set(0, 0.115, 0.06);
    star.group.rotation.set(-Math.PI / 2, 0, 0);
    this.group.add(star.group);
  }

  eyes(open) { this.faceMat.map = open ? this.faces.open : this.faces.shut; this.faceMat.needsUpdate = true; }
}

// ---------------------------------------------------------------- капсула
// Тёмная гладкая капсула ~1,5 м, сверху — стекло над колыбелью: внутри младенец, у него на груди звезда.
// Крышка откидывается на петле (lidK 0…1). Нос по +X
const POD_K = 0.64;
export class Pod {
  constructor(scene) {
    const g = this.group = new THREE.Group();
    const shell = new THREE.MeshStandardMaterial({ color: 0x1c1a1a, metalness: 0.85, roughness: 0.28 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 1.25, 8, 24), shell);
    body.rotation.z = Math.PI / 2;
    body.scale.set(1, 1, 0.82);
    g.add(body);
    // Колыбель: тёплый мягкий ложемент, видимый сквозь стекло
    const bed = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 6, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.95 }));
    bed.scale.set(1, 0.4, 1);
    bed.position.set(0, 0.3, 0);
    g.add(bed);
    this.baby = new Baby();
    this.baby.group.position.set(0, 0.42, 0);
    this.baby.group.rotation.set(0, Math.PI / 2, 0);
    g.add(this.baby.group);
    // Крышка: стеклянный купол на петле у заднего края
    this.lid = new THREE.Group();
    this.lid.position.set(-0.62, 0.42, 0);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({
      color: 0xb8c8d8, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.22, clearcoat: 1, depthWrite: false,
    }));
    glass.scale.set(1.3, 0.55, 0.8);
    glass.position.set(0.62, 0, 0);
    glass.renderOrder = 3;
    this.wetMat = new THREE.MeshBasicMaterial({ map: rainTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: 0x9fb8d0 });
    const wet = new THREE.Mesh(glass.geometry, this.wetMat);
    wet.scale.copy(glass.scale).multiplyScalar(1.01);
    wet.position.copy(glass.position);
    wet.renderOrder = 4;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 6, 40), new THREE.MeshStandardMaterial({ color: 0x3a3634, metalness: 0.8, roughness: 0.35 }));
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1.3, 0.8, 1);
    rim.position.copy(glass.position);
    this.lid.add(glass, wet, rim);
    g.add(this.lid);
    // Пояс света дома Вэйр и знак-звезда на боку
    const mat = glowMat(VEIR_LIGHT, 1.5);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.61, 0.02, 6, 40), mat);
    band.rotation.y = Math.PI / 2;
    band.position.x = 0.75;
    band.scale.set(1, 1, 0.82);
    g.add(band);
    for (let i = 0; i < 4; i++) {
      const ray = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.02), mat);
      ray.position.set(0.15, 0, 0.5);
      ray.rotation.z = (i * Math.PI) / 4;
      g.add(ray);
    }
    this.glow = glowSprite(VEIR_LIGHT, 1.6);
    this.glow.position.set(0, 0.55, 0);
    g.add(this.glow);
    this.light = new THREE.PointLight(VEIR_LIGHT, 0, 30, 2);
    this.light.position.set(0, 0.9, 0);
    g.add(this.light);
    // Корпус — ~1,5 м: всё, кроме младенца, ужато; младенец остаётся в свой рост и ложится на ложемент
    for (const o of g.children) {
      if (o === this.baby.group) continue;
      o.position.multiplyScalar(POD_K);
      o.scale.multiplyScalar(POD_K);
    }
    this.baby.group.position.y = 0.42 * POD_K;
    g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    g.visible = false;
    scene.add(g);
    this.lidK = 0;
    this.t = 0;
  }

  // Мерцание: k 0..1 — насколько ярко горит; пульс как сердце — два толчка и пауза
  shine(k, t) {
    const ph = (t * 1.15) % 1;
    const beat = Math.exp(-ph * 9) + 0.6 * Math.exp(-Math.max(0, ph - 0.28) * 9) * (ph > 0.28 ? 1 : 0);
    const f = k * (0.55 + 0.45 * Math.min(1, beat));
    this.glow.material.opacity = f * 0.4;
    this.light.intensity = 20 * f;
    this.lid.rotation.z = this.lidK * 1.7;
    return ph < 0.03;   // начало удара — для звука
  }
}

export class Trail {
  constructor(scene, color, width = 2, n = 48) {
    this.n = n;
    this.width = width;
    this.pts = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3);
    this.alpha = new Float32Array(n * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1));
    // Поперёк ленты: -1 и 1 по краям — край тает, середина горячее
    const sd = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { sd[i * 2] = -1; sd[i * 2 + 1] = 1; }
    geo.setAttribute('aS', new THREE.BufferAttribute(sd, 1));
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color.clone() }, uK: { value: 1 } },
      vertexShader: 'attribute float aA, aS; varying float vA, vS; void main() { vA = aA; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uK; varying float vA, vS; void main() { float e = max(1.0 - vS * vS, 0.0); float a = clamp(vA, 0.0, 1.0) * uK * e * (0.55 + 0.9 * e * e * e); if (a < 0.003) discard; gl_FragColor = vec4(uColor * a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.step = 0;
  }

  clear() { this.pts.length = 0; this.mesh.visible = false; }

  // Добавить точку не чаще, чем раз в minStep метров
  push(p, minStep = 4) {
    const last = this.pts[0];
    if (last && last.distanceToSquared(p) < minStep * minStep) { last.copy(p); return; }
    this.pts.unshift(p.clone());
    if (this.pts.length > this.n) this.pts.pop();
  }

  update(camPos) {
    const P = this.pts, n = P.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    // Вершины — от первой точки: у Ксаррона мировые координаты в миллиардах метров, float32 их не удержит
    const off = this.mesh.position.copy(P[0]);
    for (let i = 0; i < this.n; i++) {
      const j = Math.min(i, n - 1), p = P[j], q = P[Math.min(j + 1, n - 1)], r = P[Math.max(j - 1, 0)];
      _a.subVectors(r, q);
      if (_a.lengthSq() < 1e-6) _a.set(0, 0, 1);
      _b.subVectors(camPos, p);
      _a.cross(_b).normalize();
      const k = i < n ? 1 - i / (n - 1) : 0, w = this.width * (0.3 + 0.7 * k);
      for (const s of [0, 1]) {
        const o = (i * 2 + s) * 3, sg = s ? 1 : -1;
        this.pos[o] = p.x - off.x + _a.x * w * sg;
        this.pos[o + 1] = p.y - off.y + _a.y * w * sg;
        this.pos[o + 2] = p.z - off.z + _a.z * w * sg;
        // У самого тела след только начинается: иначе вблизи он закрывает того, кто летит
        this.alpha[i * 2 + s] = i < n ? k * k * Math.min(1, i / 6) : 0;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aA.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- молния
// Ломаная ветвящаяся линия от туч к воде, лента развёрнута к камере, толщина тает к ветвям; живёт ~0,4 с
// с двумя-тремя повторными разрядами, внизу — свет на воде
const MAX_SEG = 160;
export class Lightning {
  constructor(scene) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 4 * 3);
    this.alpha = new Float32Array(MAX_SEG * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1));
    const idx = [];
    for (let i = 0; i < MAX_SEG; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.u = { uK: { value: 0 } };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; varying float vA; void main() { float a = vA * uK; if (a < 0.003) discard; gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * 6.0 * a, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.light = new THREE.PointLight(0x9fb4ff, 0, 3000, 1.2);
    scene.add(this.light);
    this.glow = glowSprite(new THREE.Color(0.8, 0.88, 1), 120, { soft: 0.2 });
    this.glow.visible = false;
    scene.add(this.glow);
    this.segs = [];     // { a, b, w }
    this.t = -1;
    this.strikes = 0;
  }

  // Разряд от a (в тучах) к b (вода/земля): главный канал и 2–3 ветви
  strike(a, b) {
    this.segs.length = 0;
    const main = this.channel(a, b, 6, 0.22);
    for (let i = 0; i < main.length - 1; i++) this.segs.push({ a: main[i], b: main[i + 1], w: 3.2 });
    const branches = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < branches; k++) {
      const i0 = 2 + Math.floor(Math.random() * (main.length - 5));
      const start = main[i0], dir = _a.subVectors(b, a).normalize().clone();
      const end = start.clone().addScaledVector(dir, a.distanceTo(b) * (0.18 + Math.random() * 0.2))
        .add(_b.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.3, Math.random() - 0.5).multiplyScalar(a.distanceTo(b) * 0.25));
      const br = this.channel(start, end, 4, 0.3);
      for (let i = 0; i < br.length - 1; i++) this.segs.push({ a: br[i], b: br[i + 1], w: 1.3 * (1 - i / br.length) + 0.3 });
      if (this.segs.length > MAX_SEG - 40) break;
    }
    this.end = b.clone();
    this.t = 0;
    this.strikes = 2 + Math.floor(Math.random() * 2);
    this.mesh.visible = true;
    this.light.position.copy(b).addScaledVector(UP, 40);
    this.glow.position.copy(b).addScaledVector(UP, 20);
    this.glow.visible = true;
  }

  // Ломаная: середина каждого отрезка сдвигается поперёк, несколько раз
  channel(a, b, depth, k) {
    let pts = [a.clone(), b.clone()];
    for (let d = 0; d < depth; d++) {
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1], m = p.clone().lerp(q, 0.5);
        const L = p.distanceTo(q);
        m.add(_b.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).multiplyScalar(L * k));
        next.push(m, q);
      }
      pts = next;
    }
    return pts;
  }

  update(dt, camPos) {
    if (this.t < 0) return 0;
    this.t += dt;
    const life = 0.45;
    const k = this.t / life;
    if (k >= 1) { this.t = -1; this.mesh.visible = false; this.glow.visible = false; this.light.intensity = 0; return 0; }
    // Мерцание: разряд гаснет и бьёт снова
    const flick = Math.pow(Math.max(0, Math.sin(k * Math.PI * this.strikes)), 0.4) * (1 - k * 0.7);
    this.u.uK.value = flick;
    this.light.intensity = 9000 * flick;
    this.glow.material.opacity = flick * 0.8;
    // Лента к камере
    const off = this.mesh.position.copy(this.segs[0].a);
    let n = 0;
    for (const s of this.segs) {
      if (n >= MAX_SEG) break;
      _a.subVectors(s.b, s.a);
      _b.subVectors(camPos, s.a);
      _a.cross(_b).normalize();
      for (const [p, j] of [[s.a, 0], [s.b, 2]]) {
        for (const side of [0, 1]) {
          const o = (n * 4 + j + side) * 3, sg = side ? 1 : -1;
          this.pos[o] = p.x - off.x + _a.x * s.w * sg;
          this.pos[o + 1] = p.y - off.y + _a.y * s.w * sg;
          this.pos[o + 2] = p.z - off.z + _a.z * s.w * sg;
          this.alpha[n * 4 + j + side] = 1;
        }
      }
      n++;
    }
    for (let i = n; i < MAX_SEG; i++) for (let j = 0; j < 4; j++) this.alpha[i * 4 + j] = 0;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aA.needsUpdate = true;
    return flick;
  }
}

// ---------------------------------------------------------------- блик в объективе
// Звезда в кадре: ореол, горизонтальная анаморфотная полоса и цепочка «призраков» по оси через центр кадра.
// Всё — спрайты, расставленные в мире перед камерой по спроецированным координатам
function ringTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d'), grd = g.createRadialGradient(64, 64, 40, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.5)');
  grd.addColorStop(0.85, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}
export class Flare {
  constructor(scene, color = new THREE.Color(0.75, 0.86, 1.0)) {
    this.group = new THREE.Group();
    this.items = [];
    const add = (sprite, s, size, tint = 1) => { sprite.material.depthTest = false; sprite.renderOrder = 50; this.group.add(sprite); this.items.push({ sprite, s, size, tint }); };
    add(glowSprite(color, 1, { soft: 0.12 }), 1, 0.9, 1);                       // ореол
    const streak = glowSprite(color, 1, { soft: 0.1 }); streak.scale.set(1, 1, 1);
    add(streak, 1, 1.0, 0.8); this.streak = this.items[this.items.length - 1];  // анаморфотная полоса
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color: color.clone().multiplyScalar(0.7), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, transparent: true }));
    add(ring, -0.4, 0.35, 0.3);
    for (const [s, size, t] of [[0.6, 0.05, 0.5], [0.3, 0.09, 0.3], [-0.15, 0.04, 0.5], [-0.7, 0.12, 0.25], [-1.1, 0.07, 0.35], [0.85, 0.03, 0.6]]) {
      const c = color.clone().offsetHSL((Math.random() - 0.5) * 0.12, 0, 0);
      add(glowSprite(c, 1, { soft: 0.5 }), s, size, t);
    }
    this.group.visible = false;
    scene.add(this.group);
    this.k = 0;
  }

  // star — мировая точка звезды, k — яркость (0 — звезда закрыта), camera — камера сцены; camPos — где камера
  // будет в этом кадре (матрицы камеры — с прошлого, а она летит километры в секунду)
  update(camera, star, k, camPos = camera.position) {
    this.k += (k - this.k) * 0.25;
    if (this.k < 0.01) { this.group.visible = false; return; }
    _a.copy(star).project(camera);
    const behind = _a.z > 1 || Math.abs(_a.x) > 1.6 || Math.abs(_a.y) > 1.6;
    if (behind) { this.group.visible = false; return; }
    this.group.visible = true;
    const fade = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(_a.x), Math.abs(_a.y)), 1.0, 1.5);
    const depth = 50;   // м перед камерой
    const h = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), w = h * camera.aspect;
    for (const it of this.items) {
      _b.set(_a.x * it.s, _a.y * it.s, 0.5);
      // Точка на расстоянии depth вдоль луча через эту точку экрана
      _b.unproject(camera).sub(camera.position).normalize();
      it.sprite.position.copy(camPos).addScaledVector(_b, depth);
      const sz = it.size * h;
      if (it === this.streak) it.sprite.scale.set(sz * 4.5 * camera.aspect, sz * 0.09, 1);
      else it.sprite.scale.set(sz, sz, 1);
      it.sprite.material.opacity = this.k * it.tint * fade;
    }
  }
}

// ---------------------------------------------------------------- штрихи скорости
// Пылинки в коробке вокруг камеры; относительная скорость вытягивает их в штрихи. Камера летит с кораблём —
// без них в чёрном космосе скорости не видно
export class Streaks {
  constructor(scene, n = 420, box = 260) {
    this.n = n; this.box = box;
    this.pts = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) this.pts[i] = (Math.random() - 0.5) * box;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.7, 0.78, 0.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
    this.k = 0;
  }

  // camPos — камера, vel — её скорость (м/с), k — видимость; штрих длиной в 1/40 с пути
  update(camPos, vel, k, dt) {
    this.k += (k - this.k) * Math.min(1, dt * 4);
    this.lines.visible = this.k > 0.01;
    if (!this.lines.visible) return;
    this.mat.opacity = 0.28 * this.k;
    const half = this.box / 2, L = Math.min(60, vel.length() * 0.025);
    _a.copy(vel).normalize();
    this.lines.position.copy(camPos);
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3;
      // Пылинки стоят в мире: сдвигаем их на обратный ход камеры и заворачиваем в коробку
      this.pts[i3] -= vel.x * dt; this.pts[i3 + 1] -= vel.y * dt; this.pts[i3 + 2] -= vel.z * dt;
      for (let c = 0; c < 3; c++) { if (this.pts[i3 + c] > half) this.pts[i3 + c] -= this.box; else if (this.pts[i3 + c] < -half) this.pts[i3 + c] += this.box; }
      const o = i * 6;
      this.pos[o] = this.pts[i3]; this.pos[o + 1] = this.pts[i3 + 1]; this.pos[o + 2] = this.pts[i3 + 2];
      this.pos[o + 3] = this.pts[i3] - _a.x * L; this.pos[o + 4] = this.pts[i3 + 1] - _a.y * L; this.pos[o + 5] = this.pts[i3 + 2] - _a.z * L;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
