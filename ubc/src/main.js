import * as THREE from '../vendor/three.module.min.js';
import { buildWorld } from './world.js?v=fe9fad0950';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); }); // timeout keeps loading going in a background tab

// ---------- saved state ----------
const SAVE_KEY = 'ubcwander.v1';
const save = { found: [], best: {}, time: 'live', weather: 'live', shadows: 'on', gfx: 'auto', look: { skin: '#e0b08a', hair: '#3a2a20', top: '#1f5d7a', legs: '#2b2f36', toque: false, pack: true, umbrella: true } };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); Object.assign(save, s, { look: { ...save.look, ...(s.look || {}) } }); } catch { /* fresh start */ }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* storage unavailable */ } };
const found = new Set(save.found);

// ---------- renderer ----------
// ---------- graphics quality: low / medium / high, or picked automatically and adjusted to the measured frame rate ----------
const weakDevice = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const GFX = { low: { px: 0.75, shadow: 0, far: 520, map: 1024, fog: 0.0026 }, medium: { px: 1, shadow: 1, far: 1000, map: 1024, fog: 0.0012 }, high: { px: 2, shadow: 1, far: 2600, map: 2048, fog: 0 } };
const gfx = { level: save.gfx === 'auto' ? (weakDevice ? 'low' : 'high') : save.gfx, scale: 1, far: 2600, t: 0, n: 0, slow: 0, fast: 0 };
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: gfx.level !== 'low', powerPreference: 'high-performance' });
function applyGfx() {
  const q = GFX[gfx.level]; gfx.far = q.far; scene.fog.density = Math.max(scene.fog.density, q.fog);
  renderer.setPixelRatio(Math.max(0.5, Math.min(devicePixelRatio, q.px) * gfx.scale)); renderer.setSize(innerWidth, innerHeight, false);
  const sh = !!q.shadow && save.shadows === 'on'; renderer.shadowMap.enabled = sun.castShadow = sh;
  if (sun.shadow.mapSize.x !== q.map) { sun.shadow.mapSize.set(q.map, q.map); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
  const el = $('gfxnote'); if (el) el.textContent = save.gfx === 'auto' ? 'Auto: ' + gfx.level : '';
}
// in auto mode, step the quality down when frames are slow and back up when there is headroom
function watchGfx(dt) {
  gfx.t += dt; gfx.n++; if (gfx.t < 2.5) return;
  const fps = gfx.n / gfx.t; gfx.t = gfx.n = 0; if (save.gfx !== 'auto' || document.hidden) return;
  if (fps < 27) { gfx.fast = 0; if (++gfx.slow < 2) return; gfx.slow = 0;
    if (gfx.level === 'high') gfx.level = 'medium'; else if (gfx.level === 'medium') gfx.level = 'low'; else if (gfx.scale > 0.7) gfx.scale -= 0.15; else return; applyGfx();
  } else if (fps > 56) { gfx.slow = 0; if (++gfx.fast < 6) return; gfx.fast = 0;
    if (gfx.scale < 1) gfx.scale = Math.min(1, gfx.scale + 0.15); else if (gfx.level === 'low' && !weakDevice) gfx.level = 'medium'; else return; applyGfx();
  } else gfx.slow = gfx.fast = 0;
}
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xcfe3f2, 0.00022);
const camera = new THREE.PerspectiveCamera(58, 1, 0.4, 16000);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

const hemi = new THREE.HemisphereLight(0xdfeeff, 0x6f7a5c, 1.2); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2dc, 2.4); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 1, far: 900 });
const lamp = new THREE.PointLight(0xffdfae, 0, 30, 1.4); scene.add(lamp);

// ---------- sky, mountains, stars ----------
const skyGeo = new THREE.SphereGeometry(12000, 24, 14);
skyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(skyGeo.attributes.position.count * 3), 3));
const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(300, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false, depthWrite: false }));
sunDisc.renderOrder = -9; scene.add(sunDisc);
const starPos = []; { let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 600; i++) { const a = r() * 6.283, e = Math.asin(r() * 0.95 + 0.05); starPos.push(Math.cos(a) * Math.cos(e) * 11000, Math.sin(e) * 11000, Math.sin(a) * Math.cos(e) * 11000); } }
const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.8, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false }));
stars.renderOrder = -9; stars.frustumCulled = false; scene.add(stars);
const sunDir = new THREE.Vector3(), lightDir = new THREE.Vector3(), cTop = new THREE.Color(), cHor = new THREE.Color(), cA = new THREE.Color(), cB = new THREE.Color();
function ridge(radius, lo, hi, snow, seed, low, high) {
  const pos = [], col = [], idx = [], N = 220, cl = new THREE.Color(low), ch = new THREE.Color(high), cs = new THREE.Color('#f1f5f8');
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = (t - 0.5) * 2.9, n = 0.5 + 0.28 * Math.sin(a * 5.1 + seed) + 0.16 * Math.sin(a * 13.7 + seed * 2.3) + 0.09 * Math.sin(a * 31 + seed * 5) + 0.05 * Math.sin(a * 67 + seed);
    const h = lo + (hi - lo) * clamp(n, 0, 1) * (0.55 + 0.45 * Math.sin(t * Math.PI));
    const x = Math.sin(a) * radius, z = -Math.cos(a) * radius, line = lo + (hi - lo) * 0.42, top = snow ? cB.copy(ch).lerp(cs, smooth(line, line + 260, h)) : ch;
    pos.push(x, -60, z, x, Math.min(h, line), z, x, h, z); col.push(cl.r, cl.g, cl.b, ch.r, ch.g, ch.b, top.r, top.g, top.b);
    if (i < N) { const b = i * 3; idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); m.frustumCulled = false; scene.add(m); return m;
}
const mountains = [ridge(11000, 500, 1650, true, 1.7, '#5f7f8c', '#6c8794'), ridge(9500, 250, 900, false, 4.2, '#40616a', '#4b6c70')];

// ---------- time & weather ----------
const WX = { clear: { label: 'Clear', cloud: 0, fog: 0.00022 }, cloud: { label: 'Overcast', cloud: 1, fog: 0.00042 }, rain: { label: 'Rain', cloud: 1, fog: 0.0009 }, snow: { label: 'Snow', cloud: 1, fog: 0.0013 }, fog: { label: 'Fog', cloud: 1, fog: 0.004 } };
const live = { kind: 'cloud', temp: null };
const vanFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function vancouverHour() { const p = vanFmt.formatToParts(new Date()); return (+p.find((x) => x.type === 'hour').value % 24) + +p.find((x) => x.type === 'minute').value / 60; }
const doy = Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 0)) / 864e5);
const season = Math.cos((2 * Math.PI * (doy - 172)) / 365), dayLen = 12 + 4.2 * season, sunrise = 12.3 - dayLen / 2, sunset = 12.3 + dayLen / 2;
const maxElev = Math.sin(((90 - 49.26 + 23.44 * season) * Math.PI) / 180);
const gameHour = () => ({ live: vancouverHour(), morning: sunrise + 1.6, midday: 12.3, golden: sunset - 0.7, night: 22.5 })[save.time] ?? vancouverHour();
const weatherKind = () => (save.weather === 'live' ? live.kind : save.weather);
fetch('https://api.open-meteo.com/v1/forecast?latitude=49.2606&longitude=-123.246&current=temperature_2m,weather_code', { signal: AbortSignal.timeout(6000) })
  .then((r) => r.json()).then((j) => { const c = j.current.weather_code; live.temp = Math.round(j.current.temperature_2m); live.kind = c === 0 || c === 1 ? 'clear' : c <= 3 ? 'cloud' : c <= 48 ? 'fog' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain'; })
  .catch(() => { /* offline: keep the default overcast */ });

let dayness = 1;
function applySky() {
  const h = gameHour(), t = (h - sunrise) / dayLen, wx = WX[weatherKind()], cloud = wx.cloud;
  const e = t >= 0 && t <= 1 ? Math.sin(Math.PI * t) * maxElev : -Math.min(0.6, Math.min(Math.abs(t), Math.abs(t - 1)) * 2.2);
  dayness = smooth(-0.1, 0.16, e);
  const glow = clamp(1 - Math.abs(e - 0.03) / 0.24, 0, 1) * (1 - cloud * 0.8);
  if (e > -0.02) sunDir.set(Math.cos(Math.PI * t), Math.max(e, 0.04), 0.75 * Math.sin(Math.PI * t) + 0.25).normalize();
  else sunDir.set(-0.45, 0.7, -0.4).normalize(); // moonlight
  lightDir.copy(sunDir); lightDir.y = Math.max(lightDir.y, 0.42); lightDir.normalize(); // keep winter noon from looking like dusk
  cTop.set('#060c1a').lerp(cA.set('#4f92d6'), dayness); cHor.set('#152238').lerp(cA.set('#cfe3f2'), dayness);
  cHor.lerp(cA.set('#ff9c5e'), glow * 0.75); cTop.lerp(cA.set('#7a6fa8'), glow * 0.35);
  if (cloud) { cTop.lerp(cA.set('#9aa5ae').multiplyScalar(0.12 + 0.88 * dayness), 0.85); cHor.lerp(cA.set('#c3cad0').multiplyScalar(0.14 + 0.86 * dayness), 0.85); }
  const pos = skyGeo.attributes.position, col = skyGeo.attributes.color;
  for (let i = 0; i < pos.count; i++) { const k = Math.pow(clamp(pos.getY(i) / 12000, 0, 1), 0.55); cB.copy(cHor).lerp(cTop, k); col.setXYZ(i, cB.r, cB.g, cB.b); }
  col.needsUpdate = true;
  scene.fog.color.copy(cHor); scene.fog.density = Math.max(wx.fog, GFX[gfx.level].fog);
  sun.color.set('#ffb070').lerp(cA.set('#fff4e2'), smooth(0, 0.4, e)); if (e <= -0.02) sun.color.set('#9db8ff');
  sun.intensity = e > -0.02 ? 3.8 * dayness * (cloud ? 0.3 : 1) : 0.5;
  hemi.intensity = 0.45 + (cloud ? 2.5 : 1.7) * dayness; hemi.color.copy(cTop).lerp(cA.set('#ffffff'), 0.55); hemi.groundColor.set('#6f7a5c').multiplyScalar(0.4 + 0.6 * dayness);
  lamp.intensity = (1 - dayness) * 26;
  sunDisc.visible = !cloud; sunDisc.material.color.set(e > -0.02 ? '#fff3c4' : '#dfe8ff'); sunDisc.scale.setScalar(e > -0.02 ? 1 : 0.6);
  stars.material.opacity = (1 - dayness) * (1 - cloud);
  for (const m of mountains) m.material.color.set('#ffffff').lerp(cHor, 0.45 + cloud * 0.35).multiplyScalar(0.25 + 0.75 * dayness);
  if (world) { world.setNight(1 - dayness); world.setClock(h); }
  const hh = Math.floor(h), mm = Math.floor((h % 1) * 60);
  $('time').textContent = `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
  $('wx').textContent = wx.label + (live.temp != null && save.weather === 'live' ? `, ${live.temp}°` : '');
}

// ---------- precipitation ----------
const RAIN_N = 1500, rainPos = new Float32Array(RAIN_N * 6), rainSeed = new Float32Array(RAIN_N * 3);
for (let i = 0; i < RAIN_N * 3; i++) rainSeed[i] = Math.random();
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xcfe0ee, transparent: true, opacity: 0.45, depthWrite: false })); rain.frustumCulled = false; scene.add(rain);
const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_N * 3), 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.9, depthWrite: false })); snow.frustumCulled = false; scene.add(snow);
function updatePrecip(time) {
  const k = weatherKind(); rain.visible = k === 'rain'; snow.visible = k === 'snow';
  if (!rain.visible && !snow.visible) return;
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, B = 36, wrap = (v, c) => c + ((((v - c) % (2 * B)) + 3 * B) % (2 * B)) - B;
  const sp = snow.geometry.attributes.position.array;
  for (let i = 0; i < RAIN_N; i++) {
    const sx = rainSeed[i * 3] * 2 * B, sz = rainSeed[i * 3 + 1] * 2 * B, ph = rainSeed[i * 3 + 2];
    if (rain.visible) { const x = wrap(sx, cx), z = wrap(sz, cz), y = cy - 12 + (((ph * 40 - time * 30) % 40) + 40) % 40; rainPos.set([x, y, z, x + 0.12, y + 1.0, z + 0.05], i * 6); }
    else { const y = cy - 10 + (((ph * 30 - time * 1.8) % 30) + 30) % 30; sp[i * 3] = wrap(sx + Math.sin(time * 0.6 + ph * 40) * 1.5, cx); sp[i * 3 + 1] = y; sp[i * 3 + 2] = wrap(sz + Math.cos(time * 0.5 + ph * 31) * 1.5, cz); }
  }
  (rain.visible ? rainGeo : snowGeo).attributes.position.needsUpdate = true;
}

// ---------- people ----------
const box = (w, h, d, mat, x, y, z, parent) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
function makePerson(look) {
  const g = new THREE.Group(), M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const skin = M(look.skin), hair = M(look.hair), top = M(look.top), legs = M(look.legs), shoe = M('#1d2024');
  const limb = (x, y, w, h, d, mat, endMat, endH) => { const p = new THREE.Group(); p.position.set(x, y, 0); g.add(p); box(w, h, d, mat, 0, -h / 2, 0, p); box(w + 0.01, endH, d + (endMat === shoe ? 0.08 : 0.01), endMat, 0, -h - endH / 2, endMat === shoe ? 0.04 : 0, p); return p; };
  g.legL = limb(0.115, 0.84, 0.17, 0.72, 0.19, legs, shoe, 0.12); g.legR = limb(-0.115, 0.84, 0.17, 0.72, 0.19, legs, shoe, 0.12);
  g.armL = limb(0.3, 1.42, 0.13, 0.5, 0.15, top, skin, 0.1); g.armR = limb(-0.3, 1.42, 0.13, 0.5, 0.15, top, skin, 0.1);
  box(0.46, 0.62, 0.26, top, 0, 1.14, 0, g); box(0.12, 0.06, 0.12, skin, 0, 1.47, 0, g);
  box(0.3, 0.3, 0.28, skin, 0, 1.64, 0, g); box(0.32, 0.1, 0.3, hair, 0, 1.82, 0, g); box(0.32, 0.22, 0.08, hair, 0, 1.7, -0.13, g);
  const eye = M('#1a1a1a'); box(0.045, 0.045, 0.02, eye, 0.07, 1.67, 0.141, g); box(0.045, 0.045, 0.02, eye, -0.07, 1.67, 0.141, g);
  if (look.toque) { const t = M('#c8402f'); box(0.34, 0.15, 0.32, t, 0, 1.84, 0, g); box(0.1, 0.1, 0.1, M('#f4f1e8'), 0, 1.96, 0, g); }
  if (look.pack) box(0.34, 0.42, 0.16, M('#3d4a3f'), 0, 1.16, -0.21, g);
  const u = new THREE.Group(); u.position.set(-0.3, 0, 0.12); g.add(u); g.umbrella = u;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 6), M('#2a2a2a')); pole.position.y = 1.65; u.add(pole);
  const can = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.3, 10, 1, true), new THREE.MeshLambertMaterial({ color: '#f2c14e', side: THREE.DoubleSide })); can.position.set(0.2, 2.35, -0.1); can.castShadow = true; u.add(can); pole.position.x = 0.2; pole.position.z = -0.1;
  return g;
}
function makeBike() {
  const g = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: '#1c1f22' }), frame = new THREE.MeshLambertMaterial({ color: '#3fb6a8' });
  for (const z of [0.56, -0.56]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 8, 20), dark); w.rotation.y = Math.PI / 2; w.position.set(0, 0.36, z); w.castShadow = true; g.add(w); }
  box(0.04, 0.04, 1.0, frame, 0, 0.66, 0, g); const d1 = box(0.04, 0.5, 0.04, frame, 0, 0.5, -0.3, g); d1.rotation.x = 0.5; const d2 = box(0.04, 0.6, 0.04, frame, 0, 0.62, 0.46, g); d2.rotation.x = -0.35;
  box(0.2, 0.05, 0.3, dark, 0, 0.9, -0.3, g); box(0.5, 0.04, 0.04, dark, 0, 0.98, 0.42, g); box(0.04, 0.26, 0.04, frame, 0, 0.78, -0.3, g);
  return g;
}
const player = new THREE.Group(); scene.add(player);
let body = null; const bike = makeBike(); bike.visible = false; player.add(bike);
function rebuildBody() { if (body) player.remove(body); body = makePerson(save.look); player.add(body); }
rebuildBody();

// instanced passers-by
const NPC_N = 40, npcs = [];
const iGeo = (w, h, d, oy) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, oy, 0); return g; };
const iMesh = (geo) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), NPC_N); m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };
const nTorso = iMesh(iGeo(0.46, 0.66, 0.26, 1.15)), nHead = iMesh(iGeo(0.29, 0.29, 0.27, 1.64)), nHair = iMesh(iGeo(0.31, 0.13, 0.29, 1.81)), nLegL = iMesh(iGeo(0.17, 0.84, 0.19, -0.42)), nLegR = iMesh(iGeo(0.17, 0.84, 0.19, -0.42));
const PICK = (a) => a[(Math.random() * a.length) | 0];
{ const c = new THREE.Color(); for (let i = 0; i < NPC_N; i++) {
  nTorso.setColorAt(i, c.set(PICK(['#1f5d7a', '#7a2e2e', '#2f5d3a', '#d9a441', '#3b3f52', '#8a8f98', '#b5523b', '#e6e2d6', '#26303a', '#5a3d6e'])));
  nHead.setColorAt(i, c.set(PICK(['#e8c1a0', '#d19a72', '#a6744e', '#7a5236', '#f1d3b8', '#c58d62'])));
  nHair.setColorAt(i, c.set(PICK(['#1c1714', '#3a2a20', '#6b4a2e', '#c9a35a', '#2a2a2e', '#7c3a2a', '#c8402f', '#1f5d7a'])));
  const l = c.set(PICK(['#2b2f36', '#3a4350', '#4a4034', '#1f2328', '#55606e'])); nLegL.setColorAt(i, l); nLegR.setColorAt(i, l);
  npcs.push({ active: false, x: 0, z: 0, way: 0, i: 0, dir: 1, speed: 1.1 + Math.random() * 0.7, phase: Math.random() * 6, h: 0 });
} }

// ---------- world ----------
let world = null;
const S = { playing: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), vy: 0, heading: 0, yaw: 2.4, pitch: 0.32, dist: 9, camDist: 9, bike: false, phase: 0, orbit: 0, lastLm: null, way: null, dash: null, tick: 0, mapTick: 0, skyTick: 0 };
const camTarget = new THREE.Vector3();
const beacons = new Map();
const wayBeacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 140, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x4fe0d0, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
wayBeacon.visible = false; scene.add(wayBeacon);
const pathGrid = new Map(), pgKey = (x, z) => Math.floor(x / 64) * 9973 + Math.floor(z / 64);

async function boot() {
  const bar = document.querySelector('#loadbar i'), msg = $('loadmsg');
  const say = async (t, p) => { msg.textContent = t; bar.style.width = p + '%'; await nextFrame(); await nextFrame(); };
  await say('Unrolling the map…', 15);
  const D = await (await fetch('data/campus.json')).json();
  await say('Pouring concrete, planting firs…', 55);
  world = buildWorld(D, scene, { terrain: true }); renderer.localClippingEnabled = world.terrain;
  await say('Hanging the clock…', 90);
  world.paths.forEach((p, wi) => { for (let i = 0; i < p.length; i += 2) { const k = pgKey(p[i], p[i + 1]); let a = pathGrid.get(k); if (!a) pathGrid.set(k, (a = [])); a.push(wi, i / 2); } });
  const beaconGeo = new THREE.CylinderGeometry(0.7, 0.7, 90, 10, 1, true);
  for (const lm of world.landmarks) {
    const b = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }));
    b.position.set(lm.spot[0], 45 + world.groundY(lm.spot[0], lm.spot[1]), lm.spot[1]); b.visible = !found.has(lm.id); scene.add(b); beacons.set(lm.id, b);
  }
  const start = world.landmarks.find((l) => l.name === 'Ladner Clock Tower') || world.landmarks[0];
  const sp = start ? world.freeSpot(start.spot[0] + world.mainMall.dir[0] * 30, start.spot[1] + world.mainMall.dir[1] * 30) : world.freeSpot(-560, -700);
  S.pos.set(sp[0], 0, sp[1]); S.home = start ? [start.x, start.z] : sp; camTarget.copy(S.pos);
  S.yaw = Math.atan2(world.mainMall.dir[0], world.mainMall.dir[1]);
  applySky(); buildLandmarkList(); syncChips(); buildSwatches();
  $('blurb').textContent = `A walkable University of British Columbia campus: ${world.stats.buildings.toLocaleString()} buildings, ${(Math.round(world.stats.trees / 100) * 100).toLocaleString()} trees, ${world.stats.fences.toLocaleString()} fences and railings, and ${world.landmarks.length} landmarks to find, drawn in code from UBC's own survey data and OpenStreetMap.`;
  $('loadbar').classList.add('hidden'); msg.classList.add('hidden'); $('titleBtns').classList.remove('hidden');
  window.__game = { S, world, save, net, scene, camera, renderer, sim: (dt, n = 1) => { for (let i = 0; i < n; i++) { stepPlayer(dt); stepNpcs(dt); stepCamera(dt); } } }; // debug hook
}

// ---------- input ----------
function joyMove(e) { let dx = (e.clientX - joy.ox) / 50, dy = (e.clientY - joy.oy) / 50; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; } const k = m < 0.12 ? 0 : 1; joy.x = dx * k; joy.y = dy * k; document.querySelector('#stick i').style.transform = `translate(${dx * 34}px,${dy * 34}px)`; }
const keys = new Set(), joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 }, look = { id: null, x: 0, y: 0 }, pinch = { id: null, x: 0, y: 0, d: 0 };
const jump = () => { if (S.playing && !overlayOpen() && S.pos.y - world.groundY(S.pos.x, S.pos.z) <= 0.001 && !S.bike) S.vy = 5.7; };
const overlayOpen = () => ['mapOverlay', 'menuOverlay'].some((id) => !$(id).classList.contains('hidden'));
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { if (overlayOpen() || !$('lookOverlay').classList.contains('hidden')) closeOverlays(); else if (S.playing) open('menuOverlay'); return; }
  if (!S.playing || e.repeat && e.code !== 'Space') { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === 'KeyM') { overlayOpen() ? closeOverlays() : openMap(); }
  if (overlayOpen()) return;
  if (e.code === 'KeyB') toggleBike();
  if (e.code === 'KeyC') open('lookOverlay');
  if (e.code === 'KeyR') startDash();
  if (e.code === 'Space') { e.preventDefault(); jump(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const cv = $('view');
cv.addEventListener('pointerdown', (e) => {
  if (!S.playing) return; try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.4 && e.clientY > innerHeight * 0.45 && joy.id == null) { joy.id = e.pointerId; const sr = $('stick').getBoundingClientRect(); joy.ox = sr.left + sr.width / 2; joy.oy = sr.top + sr.height / 2; joyMove(e); } // the stick stays put: input is measured from its centre
  else if (look.id == null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; }
  else if (e.pointerType === 'touch' && pinch.id == null) { pinch.id = e.pointerId; pinch.x = e.clientX; pinch.y = e.clientY; pinch.d = Math.hypot(pinch.x - look.x, pinch.y - look.y) || 1; } // second finger: pinch to zoom
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) joyMove(e);
  else if (pinch.id != null && (e.pointerId === look.id || e.pointerId === pinch.id)) {
    const p = e.pointerId === look.id ? look : pinch; p.x = e.clientX; p.y = e.clientY;
    const d = Math.hypot(pinch.x - look.x, pinch.y - look.y) || 1; S.dist = clamp(S.dist * pinch.d / d, 3, 220); pinch.d = d;
  }
  else if (e.pointerId === look.id) { S.yaw -= (e.clientX - look.x) * 0.0055; S.pitch = clamp(S.pitch + (e.clientY - look.y) * 0.004, 0.04, 1.4); look.x = e.clientX; look.y = e.clientY; }
});
const release = (e) => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; document.querySelector('#stick i').style.transform = ''; }
  if (e.pointerId === look.id) { look.id = pinch.id; look.x = pinch.x; look.y = pinch.y; pinch.id = null; } else if (e.pointerId === pinch.id) pinch.id = null; };
$('bJump').addEventListener('pointerdown', (e) => { e.preventDefault(); jump(); });
cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);
cv.addEventListener('wheel', (e) => { e.preventDefault(); S.dist = clamp(S.dist * (e.deltaY > 0 ? 1.12 : 0.89), 3, 220); }, { passive: false });
cv.addEventListener('contextmenu', (e) => e.preventDefault());

function toggleBike() { S.bike = !S.bike; bike.visible = S.bike; $('bBike').classList.toggle('on', S.bike); if (S.bike) toast('On your bike. Mind the pedestrians.'); }

// ---------- HUD ----------
let cardTimer = 0, toastTimer = 0;
function showCard(tag, name, fact, ms = 7000) { $('cardTag').textContent = tag; $('cardName').textContent = name; $('cardFact').textContent = fact || ''; $('card').classList.remove('off'); clearTimeout(cardTimer); cardTimer = setTimeout(() => $('card').classList.add('off'), ms); }
function toast(t, ms = 3200) { $('toast').textContent = t; $('toast').classList.remove('off'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('off'), ms); }
function open(id) { closeOverlays(); $(id).classList.remove('hidden'); keys.clear(); }
function closeOverlays() { for (const id of ['mapOverlay', 'menuOverlay', 'lookOverlay']) $(id).classList.add('hidden'); }
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeOverlays));
document.querySelectorAll('.overlay').forEach((o) => o.addEventListener('pointerdown', (e) => { if (e.target === o && o.id !== 'lookOverlay') closeOverlays(); }));
$('bMenu').onclick = () => open('menuOverlay'); $('bBike').onclick = toggleBike; $('bLook').onclick = () => open('lookOverlay'); $('bDash').onclick = () => startDash();
$('minimap').onclick = () => openMap(); $('wayX').onclick = () => { setWaypoint(null); S.dash = null; };
function startWander() { if (S.playing) return; S.playing = true; $('title').classList.add('hidden'); $('hud').classList.remove('hidden'); setTimeout(() => ($('hint').style.opacity = 0), 14000); showCard('Welcome to', 'Main Mall', 'Gold beams mark landmarks you have not found yet. Walk into one to discover it.', 9000); };
$('play').onclick = () => { if (pickedMode === 'kart') location.href = 'kart.html?play=solo'; else startWander(); };
$('custom').onclick = () => open('lookOverlay');

// ---------- start screen: mode, then single or multiplayer, then queue / open a room / join by code ----------
let pickedMode = 'wander';
const showStep = (n) => document.querySelectorAll('#title .step').forEach((e) => e.classList.toggle('hidden', e.dataset.step !== n));
document.querySelectorAll('#title [data-mode]').forEach((b) => (b.onclick = () => { pickedMode = b.dataset.mode; $('modeName').textContent = $('modeName2').textContent = pickedMode === 'kart' ? 'Kart racing' : 'Wander'; $('custom').classList.toggle('hidden', pickedMode === 'kart'); $('mpName').parentElement.classList.toggle('hidden', pickedMode === 'kart'); showStep('players'); }));
document.querySelectorAll('#title [data-back]').forEach((b) => (b.onclick = () => { $('mpMsg').textContent = ''; showStep(b.dataset.back); }));
$('multi').onclick = () => { $('mpName').value = save.name || ''; showStep('mp'); };
$('mpCode').oninput = () => { $('mpCode').value = $('mpCode').value.toUpperCase().replace(/[^A-Z]/g, ''); };
$('mpCode').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') $('mpJoin').click(); }; $('mpName').onkeydown = (e) => e.stopPropagation();
const mpGo = (kind) => {
  const code = $('mpCode').value;
  if (kind === 'join' && code.length !== 4) { $('mpMsg').textContent = 'Type the 4-letter room code.'; return; }
  if (pickedMode === 'kart') { location.href = 'kart.html?play=' + (kind === 'quick' ? 'queue' : kind === 'host' ? 'host' : 'join&code=' + code); return; }
  save.name = $('mpName').value.trim().slice(0, 16) || save.name || 'Wanderer ' + (100 + Math.floor(Math.random() * 900)); persist();
  $('mpMsg').textContent = kind === 'quick' ? 'Finding a room…' : 'Connecting…'; netJoin(kind, code);
};
$('mpQuick').onclick = () => mpGo('quick'); $('mpHost').onclick = () => mpGo('host'); $('mpJoin').onclick = () => mpGo('join');

// ---------- walking together: other people in the same room ----------
const net = { ws: null, id: 0, code: '', peers: new Map(), sent: 0 };
function nameTag(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '600 30px system-ui, sans-serif'; const w = Math.min(244, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(8,22,28,.72)'; g.beginPath(); g.roundRect((256 - w) / 2, 10, w, 44, 14); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 33, 232);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true })); s.scale.set(2.4, 0.6, 1); s.position.y = 2.45; return s;
}
function addPeer(p) {
  if (net.peers.has(p.id)) return;
  const g = new THREE.Group(), b = makePerson(p.look), bk = makeBike(); b.umbrella.visible = false; bk.visible = false;
  b.traverse((o) => { if (o.isMesh) o.castShadow = true; }); g.add(b, bk, nameTag(p.name)); g.visible = false; scene.add(g);
  net.peers.set(p.id, { g, b, bk, name: p.name, x: 0, y: 0, z: 0, h: 0, tx: 0, ty: 0, tz: 0, th: 0, bike: 0, sp: 0, phase: 0, seen: false });
}
function dropPeer(id) { const p = net.peers.get(id); if (!p) return; scene.remove(p.g); p.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); net.peers.delete(id); }
function roomUi() { $('roomChip').classList.toggle('hidden', !net.code || !S.playing); $('roomCode').textContent = net.code; const n = net.peers.size + 1; $('roomCount').textContent = n === 1 ? 'just you so far' : n + ' here'; }
function netLeave(msg) { const ws = net.ws; net.ws = null; if (ws) { ws.onclose = null; try { ws.close(); } catch { /* */ } } for (const id of [...net.peers.keys()]) dropPeer(id); net.code = ''; roomUi(); if (msg) toast(msg, 5000); }
function netJoin(kind, code) {
  netLeave();
  let ws; try { ws = new WebSocket(window.UBC_SERVERS?.wander || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch { $('mpMsg').textContent = 'Multiplayer is not available here.'; return; }
  net.ws = ws; let joined = false;
  ws.onopen = () => ws.send(JSON.stringify({ t: kind, code, name: save.name, look: save.look }));
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'err') { $('mpMsg').textContent = m.msg; netLeave(); }
    else if (m.t === 'room') { joined = true; net.id = m.id; net.code = m.code; for (const p of m.peers) addPeer(p); $('mpMsg').textContent = ''; startWander(); roomUi(); toast(m.open ? `You are in open room ${m.code}. Anyone in the queue lands here.` : `Room ${m.code} is open. Share the code with friends.`, 7000); }
    else if (m.t === 'in') { addPeer(m); roomUi(); toast(`${m.name} joined.`); }
    else if (m.t === 'out') { const p = net.peers.get(m.id); if (p) toast(`${p.name} left.`); dropPeer(m.id); roomUi(); }
    else if (m.t === 's') { const p = net.peers.get(m.id); if (!p) return; [p.tx, p.ty, p.tz, p.th, p.bike, p.sp] = m.p; if (!p.seen) { p.seen = true; p.x = p.tx; p.y = p.ty; p.z = p.tz; p.h = p.th; p.g.visible = true; } }
  };
  ws.onclose = () => { if (net.ws !== ws) return; net.ws = null; if (joined) netLeave('Lost the connection to the room. You can keep walking on your own.'); else $('mpMsg').textContent = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? 'Could not reach the multiplayer server. Start the site with "node tools/serve.mjs".' : 'Multiplayer is not switched on for this site yet. Singleplayer works.'; };
}
function stepNet(dt, now) {
  if (!net.ws) return;
  if (net.code && net.ws.readyState === 1 && now - net.sent > 100) { net.sent = now; const r = (v) => Math.round(v * 100) / 100; net.ws.send(JSON.stringify({ t: 's', p: [r(S.pos.x), r(S.pos.y), r(S.pos.z), r(S.heading), S.bike ? 1 : 0, r(Math.hypot(S.vel.x, S.vel.z))] })); }
  const k = Math.min(1, dt * 10);
  for (const p of net.peers.values()) {
    if (!p.seen) continue;
    if (Math.hypot(p.tx - p.x, p.tz - p.z) > 30) { p.x = p.tx; p.y = p.ty; p.z = p.tz; }
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += (p.tz - p.z) * k; p.h = lerpAngle(p.h, p.th, k);
    p.g.position.set(p.x, p.y, p.z); p.g.rotation.y = p.h; p.phase += p.sp * dt * (p.bike ? 0.9 : 2.6);
    const b = p.b, sw = Math.sin(p.phase) * Math.min(1, p.sp / 3) * 0.8; p.bk.visible = !!p.bike;
    if (p.bike) { b.position.y = 0.16; b.rotation.x = 0.22; b.legL.rotation.x = -0.9 + Math.sin(p.phase) * 0.5; b.legR.rotation.x = -0.9 - Math.sin(p.phase) * 0.5; b.armL.rotation.x = b.armR.rotation.x = -1; }
    else { b.position.y = 0; b.rotation.x = p.sp > 5 ? 0.12 : 0; b.legL.rotation.x = sw; b.legR.rotation.x = -sw; b.armL.rotation.x = -sw; b.armR.rotation.x = sw; }
  }
}
$('roomLeave').onclick = () => netLeave('You left the room.');
$('roomCopy').onclick = () => {
  const url = new URL(`index.html?join=${net.code}`, location.href).href;
  if (navigator.share) navigator.share({ title: 'UBC Wander', text: `Walk UBC with me! Room ${net.code}`, url }).catch(() => {});
  else navigator.clipboard?.writeText(url).then(() => toast('Invite link copied.'), () => toast(url));
};
// invite links: index.html?join=ABCD drops the friend straight into that room (asking for a name first if we have none)
{ const jc = new URLSearchParams(location.search).get('join'); const code = (jc || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (code.length === 4) { history.replaceState(null, '', location.pathname); pickedMode = 'wander'; $('mpName').value = save.name || ''; $('mpCode').value = code; showStep('mp');
    if (save.name) mpGo('join'); else { $('mpMsg').textContent = `Invited to room ${code}: pick a name, then Join with code.`; $('mpName').focus(); } } }
$('reset').onclick = () => { found.clear(); save.found = []; save.best = {}; persist(); for (const b of beacons.values()) b.visible = true; updateFound(); buildLandmarkList(); toast('Progress cleared.'); };
function updateFound() { $('found').textContent = `${found.size} of ${world.landmarks.length} found`; }

function syncChips() {
  document.querySelectorAll('[data-set]').forEach((g) => g.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', save[g.dataset.set] === b.dataset.v); b.onclick = () => { save[g.dataset.set] = b.dataset.v; persist(); syncChips(); applySky(); if (g.dataset.set === 'gfx') { gfx.level = save.gfx === 'auto' ? (weakDevice ? 'low' : 'high') : save.gfx; gfx.scale = 1; } applyGfx(); }; }));
  applyGfx();
  $('extras').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', !!save.look[b.dataset.x]); b.onclick = () => { save.look[b.dataset.x] = !save.look[b.dataset.x]; persist(); rebuildBody(); syncChips(); }; });
  updateFound();
}
const SW = { skin: ['#f1d3b8', '#e0b08a', '#c58d62', '#a6744e', '#7a5236', '#4f3524'], hair: ['#1c1714', '#3a2a20', '#6b4a2e', '#c9a35a', '#b9b9b9', '#c8402f', '#3fb6a8', '#7a5fb0'], top: ['#1f5d7a', '#0c2340', '#f2c14e', '#7a2e2e', '#2f5d3a', '#e6e2d6', '#26303a', '#b5523b', '#5a3d6e'], legs: ['#2b2f36', '#3a4350', '#4a4034', '#6d7682', '#1f3a5c', '#8a7a5c'] };
function buildSwatches() {
  document.querySelectorAll('[data-look]').forEach((g) => { const k = g.dataset.look; g.innerHTML = ''; for (const c of SW[k]) { const i = document.createElement('i'); i.style.background = c; i.classList.toggle('on', save.look[k] === c); i.onclick = () => { save.look[k] = c; persist(); rebuildBody(); buildSwatches(); }; g.append(i); } });
}

// ---------- waypoints, landmarks, dash ----------
function setWaypoint(w) { S.way = w; wayBeacon.visible = !!w; $('way').classList.toggle('hidden', !w); if (w) wayBeacon.position.set(w.x, 70 + world.groundY(w.x, w.z), w.z); }
function teleport(x, z) { S.pos.set(x, 0, z); S.vel.set(0, 0, 0); camTarget.copy(S.pos); for (const n of npcs) n.active = false; }
function buildLandmarkList() {
  const rows = $('lmrows'); rows.innerHTML = '';
  const list = [...world.landmarks].sort((a, b) => Number(found.has(b.id)) - Number(found.has(a.id)) || a.name.localeCompare(b.name));
  for (const lm of list) {
    const ok = found.has(lm.id), d = document.createElement('div'); d.className = 'lm' + (ok ? '' : ' todo');
    d.innerHTML = `<span></span><span>${ok ? 'Travel' : 'Guide me'}</span>`; d.firstChild.textContent = (ok ? '● ' : '○ ') + lm.name;
    d.onclick = () => { closeOverlays(); if (ok) { teleport(lm.spot[0], lm.spot[1]); showCard('Landmark', lm.name, lm.fact); } else { setWaypoint({ x: lm.spot[0], z: lm.spot[1], name: lm.name, lm }); toast(`Follow the teal beam to ${lm.name}.`); } };
    rows.append(d);
  }
}
function startDash() {
  if (S.dash) { S.dash = null; setWaypoint(null); toast('Dash cancelled.'); return; }
  const here = world.landmarks.find((l) => Math.hypot(l.x - S.pos.x, l.z - S.pos.z) < l.r + 8);
  const opts = world.landmarks.filter((l) => { const d = Math.hypot(l.x - S.pos.x, l.z - S.pos.z); return d > 250 && d < 900; });
  if (!opts.length) { toast('Nothing close enough to dash to from here.'); return; }
  const t = PICK(opts);
  S.dash = { t0: performance.now(), target: t, key: here ? `${here.name} → ${t.name}` : null };
  setWaypoint({ x: t.spot[0], z: t.spot[1], name: t.name, lm: t });
  const best = S.dash.key && save.best[S.dash.key];
  toast(`Dash to ${t.name}. Go!` + (best ? ` Best: ${best.toFixed(1)} s` : here ? '' : ' (Start at a landmark to set a record.)'), 5000);
}
function nearbyChecks() {
  const p = S.pos; let inside = null, bd = 1e9;
  for (const lm of world.landmarks) { const d = Math.hypot(lm.x - p.x, lm.z - p.z); if (d < lm.r && d < bd) { bd = d; inside = lm; } }
  if (inside && inside !== S.lastLm) {
    const fresh = !found.has(inside.id);
    if (fresh) { found.add(inside.id); save.found = [...found]; persist(); beacons.get(inside.id).visible = false; updateFound(); buildLandmarkList(); toast(found.size === world.landmarks.length ? 'That is every landmark on campus. Tuum est!' : `Discovered ${found.size} of ${world.landmarks.length}`); }
    showCard(fresh ? 'Discovered' : 'Landmark', inside.name, inside.fact);
  }
  S.lastLm = inside;
  if (S.dash && Math.hypot(S.dash.target.x - p.x, S.dash.target.z - p.z) < S.dash.target.r) {
    const t = (performance.now() - S.dash.t0) / 1000, k = S.dash.key, prev = k && save.best[k];
    if (k && (!prev || t < prev)) { save.best[k] = t; persist(); toast(`${t.toFixed(1)} s. New best for ${k}!`, 6000); } else toast(`${t.toFixed(1)} s` + (prev ? `. Best is ${prev.toFixed(1)} s.` : '.'), 5000);
    S.dash = null; setWaypoint(null);
  } else if (S.way && Math.hypot(S.way.x - p.x, S.way.z - p.z) < (S.way.lm ? S.way.lm.r : 10) && !S.dash) { toast('You have arrived.'); setWaypoint(null); }
  let near = '', nd = 1e9;
  for (const b of world.named) { const d = Math.hypot(b.cx[0] - p.x, b.cx[1] - p.z) - Math.sqrt(b.a) * 0.6; if (d < 22 && d < nd) { nd = d; near = b.n; } }
  $('near').textContent = near.length > 22 ? near.slice(0, 21) + '…' : near;
  $('street').textContent = world.nearestStreet(p.x, p.z) || 'Off the beaten path';
  if (S.way) {
    const dx = S.way.x - p.x, dz = S.way.z - p.z, d = Math.hypot(dx, dz);
    $('wayText').textContent = `${S.way.name} · ${Math.round(d)} m` + (S.dash ? ` · ${((performance.now() - S.dash.t0) / 1000).toFixed(0)} s` : '');
    $('wayArrow').style.transform = `rotate(${S.yaw + Math.PI - Math.atan2(dx, dz)}rad)`;
  }
}

// ---------- maps ----------
const mini = $('minimap').getContext('2d');
function drawMini() {
  const W = 360, span = 320, [bx0, bz0] = world.bounds, MS = world.MS, k = W / span, p = S.pos;
  mini.fillStyle = '#a9cfe0'; mini.fillRect(0, 0, W, W);
  const sx = (p.x - span / 2 - bx0) * MS, sy = (p.z - span / 2 - bz0) * MS, sw = span * MS, mc = world.mapCanvas;
  const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(mc.width, sx + sw), y1 = Math.min(mc.height, sy + sw);
  if (x1 > x0 && y1 > y0) mini.drawImage(mc, x0, y0, x1 - x0, y1 - y0, ((x0 - sx) / sw) * W, ((y0 - sy) / sw) * W, ((x1 - x0) / sw) * W, ((y1 - y0) / sw) * W);
  const dot = (x, z, c, r) => { let mx = (x - p.x) * k, mz = (z - p.z) * k; const d = Math.hypot(mx, mz), lim = W / 2 - 10; if (d > lim) { mx *= lim / d; mz *= lim / d; } mini.fillStyle = c; mini.strokeStyle = '#10242b'; mini.lineWidth = 2; mini.beginPath(); mini.arc(W / 2 + mx, W / 2 + mz, r, 0, 7); mini.fill(); mini.stroke(); };
  for (const lm of world.landmarks) if (Math.hypot(lm.x - p.x, lm.z - p.z) < span * 0.75) dot(lm.x, lm.z, found.has(lm.id) ? '#3fb6a8' : '#f2c14e', 6);
  for (const n of npcs) if (n.active) { mini.fillStyle = 'rgba(16,36,43,.55)'; mini.fillRect(W / 2 + (n.x - p.x) * k - 2, W / 2 + (n.z - p.z) * k - 2, 4, 4); }
  for (const q of net.peers.values()) if (q.seen) dot(q.x, q.z, '#ff7a59', 7);
  if (S.way) dot(S.way.x, S.way.z, '#4fe0d0', 9);
  mini.save(); mini.translate(W / 2, W / 2); mini.rotate(Math.atan2(Math.sin(S.heading), -Math.cos(S.heading)));
  mini.fillStyle = '#e8483a'; mini.strokeStyle = '#fff'; mini.lineWidth = 3; mini.beginPath(); mini.moveTo(0, -15); mini.lineTo(10, 11); mini.lineTo(0, 5); mini.lineTo(-10, 11); mini.closePath(); mini.stroke(); mini.fill(); mini.restore();
}
function openMap() {
  open('mapOverlay');
  const mc = world.mapCanvas, big = $('bigmap'), g = big.getContext('2d'), [bx0, bz0] = world.bounds, MS = world.MS;
  big.width = mc.width; big.height = mc.height; g.drawImage(mc, 0, 0);
  const P = (x, z) => [(x - bx0) * MS, (z - bz0) * MS];
  g.font = '600 15px "Segoe UI",system-ui,sans-serif'; g.textAlign = 'center'; g.lineJoin = 'round';
  for (const lm of world.landmarks) {
    const [x, y] = P(lm.x, lm.z), ok = found.has(lm.id); g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = ok ? '#3fb6a8' : '#f2c14e'; g.strokeStyle = '#10242b'; g.lineWidth = 2; g.fill(); g.stroke();
    if (ok) { g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(lm.name, x, y - 12); g.fillStyle = '#10242b'; g.fillText(lm.name, x, y - 12); }
  }
  if (S.way) { const [x, y] = P(S.way.x, S.way.z); g.beginPath(); g.arc(x, y, 11, 0, 7); g.strokeStyle = '#0e8f83'; g.lineWidth = 4; g.stroke(); }
  const [px, py] = P(S.pos.x, S.pos.z); g.beginPath(); g.arc(px, py, 9, 0, 7); g.fillStyle = '#e8483a'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.fill(); g.stroke();
  big.onclick = (e) => { const r = big.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * mc.width / MS + bx0, z = ((e.clientY - r.top) / r.height) * mc.height / MS + bz0; setWaypoint({ x, z, name: 'Map pin' }); closeOverlays(); toast('Pin dropped. Follow the teal beam.'); };
}

// ---------- simulation ----------
const dummy = new THREE.Object3D();
function lerpAngle(a, b, t) { let d = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }
function stepPlayer(dt) {
  const blocked = overlayOpen(), K = (c) => !blocked && keys.has(c);
  let ix = (K('KeyD') || K('ArrowRight') ? 1 : 0) - (K('KeyA') || K('ArrowLeft') ? 1 : 0) + joy.x, iz = (K('KeyW') || K('ArrowUp') ? 1 : 0) - (K('KeyS') || K('ArrowDown') ? 1 : 0) - joy.y;
  const mag = Math.min(1, Math.hypot(ix, iz)); if (mag > 0) { const l = Math.hypot(ix, iz); ix /= l; iz /= l; }
  const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw), rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
  const run = K('ShiftLeft') || K('ShiftRight') || (joy.id != null && mag > 0.9), top = (S.bike ? 11 : run ? 6.6 : 3.4) * mag;
  const k = Math.min(1, (S.bike ? 2.6 : 11) * dt);
  S.vel.x += ((fx * iz + rx * ix) * top - S.vel.x) * k; S.vel.z += ((fz * iz + rz * ix) * top - S.vel.z) * k;
  const px = S.pos.x, pz = S.pos.z, sp = Math.hypot(S.vel.x, S.vel.z);
  const sub = Math.max(1, Math.ceil((sp * dt) / 0.2)); // small steps so thin fences cannot be skipped through
  for (let i = 0; i < sub; i++) { S.pos.x += (S.vel.x * dt) / sub; S.pos.z += (S.vel.z * dt) / sub; world.collide(S.pos, 0.4); }
  const [bx0, bz0, bx1, bz1] = world.bounds;
  S.pos.x = clamp(S.pos.x, bx0 + 5, bx1 - 5); S.pos.z = clamp(S.pos.z, bz0 + 5, bz1 - 5);
  if (!world.onLand(S.pos.x, S.pos.z) || world.insideBuilding(S.pos.x, S.pos.z)) { S.pos.x = px; S.pos.z = pz; S.vel.x = S.vel.z = 0; }
  const g0 = world.groundY(S.pos.x, S.pos.z); S.vy -= 14 * dt; S.pos.y = Math.max(g0, S.pos.y + S.vy * dt); if (S.vy <= 0 && S.pos.y - g0 < 0.6) S.pos.y = g0; if (S.pos.y === g0) S.vy = 0;
  if (sp > 0.25) S.heading = lerpAngle(S.heading, Math.atan2(S.vel.x, S.vel.z), Math.min(1, (S.bike ? 6 : 12) * dt));
  S.phase += sp * dt * (S.bike ? 0.9 : 2.6);
  player.position.copy(S.pos); player.rotation.y = S.heading;
  const sw = Math.sin(S.phase) * Math.min(1, sp / 3) * (run ? 1.0 : 0.7), air = S.pos.y - g0 > 0.01;
  body.position.y = S.bike ? 0.16 : Math.abs(Math.sin(S.phase)) * 0.035 * Math.min(1, sp);
  if (S.bike) { body.legL.rotation.x = -0.9 + Math.sin(S.phase) * 0.5; body.legR.rotation.x = -0.9 - Math.sin(S.phase) * 0.5; body.armL.rotation.x = body.armR.rotation.x = -1.0; body.rotation.x = 0.22; }
  else { body.rotation.x = air ? -0.1 : sp > 5 ? 0.12 : 0; body.legL.rotation.x = air ? 0.5 : sw; body.legR.rotation.x = air ? -0.3 : -sw; body.armL.rotation.x = air ? -2.2 : -sw; body.armR.rotation.x = air ? -2.2 : sw; }
  const umb = save.look.umbrella && (weatherKind() === 'rain' || weatherKind() === 'snow') && !S.bike; body.umbrella.visible = umb; if (umb) body.armR.rotation.x = -1.5;
}
function spawnNpc(n) {
  const cx = S.pos.x + (Math.random() - 0.5) * 380, cz = S.pos.z + (Math.random() - 0.5) * 380, a = pathGrid.get(pgKey(cx, cz));
  if (!a) return; const j = ((Math.random() * a.length) / 2 | 0) * 2, p = world.paths[a[j]], i = a[j + 1], x = p[i * 2], z = p[i * 2 + 1], d = Math.hypot(x - S.pos.x, z - S.pos.z);
  if (d < 28 || world.insideBuilding(x, z)) return;
  Object.assign(n, { active: true, way: a[j], i, x, z, dir: Math.random() < 0.5 ? 1 : -1 });
}
function stepNpcs(dt) {
  for (let q = 0; q < NPC_N; q++) {
    const n = npcs[q];
    if (!n.active) spawnNpc(n);
    if (n.active) {
      const p = world.paths[n.way], cnt = p.length / 2; let j = n.i + n.dir;
      if (j < 0 || j >= cnt) { n.dir = -n.dir; j = n.i + n.dir; if (j < 0 || j >= cnt) { n.active = false; } }
      if (n.active) {
        const tx = p[j * 2], tz = p[j * 2 + 1], dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz), stepLen = n.speed * dt;
        if (d <= stepLen) {
          n.x = tx; n.z = tz; n.i = j;
          const hops = world.vhash.get(world.vkey(tx, tz));
          if (hops && hops.length > 2 && (Math.random() < 0.4 || j === 0 || j === cnt - 1)) { const h = ((Math.random() * hops.length) / 2 | 0) * 2; if (hops[h] !== n.way) { n.way = hops[h]; n.i = hops[h + 1]; n.dir = Math.random() < 0.5 ? 1 : -1; } }
        } else { n.x += (dx / d) * stepLen; n.z += (dz / d) * stepLen; n.h = lerpAngle(n.h, Math.atan2(dx, dz), Math.min(1, 8 * dt)); }
        n.phase += n.speed * dt * 2.6;
        if (Math.hypot(n.x - S.pos.x, n.z - S.pos.z) > 270) n.active = false;
      }
    }
    const y = n.active ? world.groundY(n.x, n.z) : -500, sw = Math.sin(n.phase) * 0.6, ox = Math.cos(n.h) * 0.115, oz = -Math.sin(n.h) * 0.115;
    dummy.rotation.set(0, n.h, 0); dummy.position.set(n.x, y, n.z); dummy.updateMatrix();
    nTorso.setMatrixAt(q, dummy.matrix); nHead.setMatrixAt(q, dummy.matrix); nHair.setMatrixAt(q, dummy.matrix);
    dummy.rotation.set(sw, n.h, 0, 'YXZ'); dummy.position.set(n.x + ox, y + 0.84, n.z + oz); dummy.updateMatrix(); nLegL.setMatrixAt(q, dummy.matrix);
    dummy.rotation.set(-sw, n.h, 0, 'YXZ'); dummy.position.set(n.x - ox, y + 0.84, n.z - oz); dummy.updateMatrix(); nLegR.setMatrixAt(q, dummy.matrix);
  }
  for (const m of [nTorso, nHead, nHair, nLegL, nLegR]) m.instanceMatrix.needsUpdate = true;
}
function stepCamera(dt) {
  if (!S.playing) {
    S.orbit += dt * 0.045; const [hx, hz] = S.home;
    const hy = world.groundY(hx, hz); camera.position.set(hx + Math.sin(S.orbit) * 170, hy + 62, hz + Math.cos(S.orbit) * 170); camera.lookAt(hx, hy + 16, hz); return;
  }
  camTarget.x += (S.pos.x - camTarget.x) * Math.min(1, 14 * dt); camTarget.z += (S.pos.z - camTarget.z) * Math.min(1, 14 * dt); camTarget.y += (S.pos.y + 1.6 - camTarget.y) * Math.min(1, 8 * dt);
  const cp = Math.cos(S.pitch), dx = Math.sin(S.yaw) * cp, dy = Math.sin(S.pitch), dz = Math.cos(S.yaw) * cp;
  let d = S.dist;
  for (let t = 1; t <= S.dist; t += 0.6) { const b = world.insideBuilding(camTarget.x + dx * t, camTarget.z + dz * t); if (b && camTarget.y + dy * t < b.ht + (b.y || 0) + 0.8) { d = Math.max(0.9, t - 0.8); break; } }
  S.camDist += (d - S.camDist) * Math.min(1, (d < S.camDist ? 22 : 4) * dt);
  camera.position.set(camTarget.x + dx * S.camDist, camTarget.y + dy * S.camDist, camTarget.z + dz * S.camDist); camera.position.y = Math.max(camera.position.y, world.groundY(camera.position.x, camera.position.z) + 0.5); camera.lookAt(camTarget);
  player.visible = S.camDist > 1.7; // squeezed against a wall: go first-person rather than stare at the back of a head
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!world) return;
  if (S.playing) { stepPlayer(dt); stepNpcs(dt); }
  stepNet(dt, now);
  stepCamera(dt);
  const focus = S.playing ? S.pos : camera.position, gx = Math.round(focus.x / 4) * 4, gz = Math.round(focus.z / 4) * 4;
  const gyF = world.groundY(gx, gz); sun.target.position.set(gx, gyF, gz); sun.position.set(gx + lightDir.x * 400, gyF + lightDir.y * 400, gz + lightDir.z * 400);
  lamp.position.set(S.pos.x, S.pos.y + 3.2, S.pos.z);
  sky.position.copy(camera.position); stars.position.copy(camera.position); sunDisc.position.copy(camera.position).addScaledVector(sunDir, 10500);
  for (const m of mountains) m.position.set(camera.position.x * 0.9, world.seaY, camera.position.z * 0.9);
  updatePrecip(now / 1000);
  if (S.playing && now - S.tick > 250) { S.tick = now; nearbyChecks(); }
  if (S.playing && now - S.mapTick > 90) { S.mapTick = now; drawMini(); }
  if (now - S.skyTick > 5000) { S.skyTick = now; applySky(); }
  watchGfx(dt); if ((gfx.tick = (gfx.tick || 0) + 1) % 12 === 1) world.cull(camera.position.x, camera.position.z, gfx.far, gfx.level === 'low' ? 70 : gfx.level === 'medium' ? 130 : 230);
  renderer.render(scene, camera);
}
boot().then(() => requestAnimationFrame(frame)).catch((e) => { console.error(e); $('loadmsg').textContent = 'Could not load the campus: ' + e.message; });
