// The race itself: kart handling, drifting, items, bots, lap counting, camera and particles.
// One code path serves solo and online: a kart is simulated by whoever has "authority" over it
// (your own kart; bots on the host), and every gameplay event goes through emit()/handle().
import * as THREE from '../vendor/three.module.min.js';
import { buildKart, animateKart, BY_ID } from './cosmetics.js?v=c712557722';
import * as A from './audio.js?v=c712557722';
import { makeTraffic } from './traffic.js?v=c712557722';
import { ROAD_Y } from './track.js?v=c712557722';

export const VMAX = 35;
const ACC = 17, BRAKE = 36, KR = 1.05;
export const ITEMS = {
  espresso: { name: 'Espresso', icon: '☕', tip: 'A shot of speed' },
  triple: { name: 'Triple Shot', icon: '☕', tip: 'Three shots of speed', n: 3 },
  puck: { name: 'Puck', icon: '⬤', tip: 'Slides straight, bounces off walls' },
  gull: { name: 'Gull', icon: '🕊️', tip: 'Chases the racer ahead' },
  cone: { name: 'Cone', icon: '⚠️', tip: 'Drop it behind you' },
  brolly: { name: 'Umbrella', icon: '☂️', tip: 'Blocks one hit' },
  horn: { name: 'Foghorn', icon: '📣', tip: 'Blasts everyone nearby' },
  storm: { name: 'Downpour', icon: '⛈️', tip: 'Soaks and slows every rival' },
  tailwind: { name: 'Tailwind', icon: '💨', tip: 'Autopilot at silly speed' },
  crow: { name: 'Storm Crow', icon: '🐦‍⬛', tip: 'Hunts down first place' },
};
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DRIFT_COL = [null, new THREE.Color('#5ad1ff'), new THREE.Color('#ffa62e'), new THREE.Color('#c66bff')];

function pickItem(f, n, trial) { // f: 0 = leading .. 1 = last
  if (trial) return 'espresso';
  const W = { espresso: 2 + 2 * f, triple: 4 * f, puck: 3 - f, gull: f < 0.01 ? 0.3 : 2 + 2 * f, cone: 4 - 3.5 * f, brolly: 2.5 - 1.5 * f, horn: 1.2, storm: f > 0.5 && n > 2 ? 1.3 * f : 0, tailwind: f > 0.7 ? 2.6 * f : 0, crow: f > 0.3 && n > 2 ? 0.8 : 0 };
  let t = 0; for (const k in W) t += W[k]; let r = Math.random() * t; for (const k in W) { r -= W[k]; if (r <= 0) return k; } return 'espresso';
}

// ---------- particles ----------
export function makeParticles(scene, N = 900) {
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N), vel = new Float32Array(N * 3), life = new Float32Array(N), max = new Float32Array(N), grav = new Float32Array(N);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('pcol', new THREE.BufferAttribute(col, 4)); g.setAttribute('psize', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'attribute vec4 pcol; attribute float psize; varying vec4 vC; void main(){ vC=pcol; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=psize*(320.0/max(1.0,-mv.z)); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'varying vec4 vC; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.28,d); if(a<0.02) discard; gl_FragColor=vec4(vC.rgb, vC.a*a); }' });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
  let head = 0; const c = new THREE.Color();
  return {
    spawn(x, y, z, vx, vy, vz, color, sz = 0.5, lf = 0.6, gr = 0) { const i = head; head = (head + 1) % N; pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz; c.set(color); col[i * 4] = c.r; col[i * 4 + 1] = c.g; col[i * 4 + 2] = c.b; col[i * 4 + 3] = 1; size[i] = sz; life[i] = max[i] = lf; grav[i] = gr; },
    burst(x, y, z, n, colors, speed = 8, sz = 0.6, lf = 0.8, gr = 12) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, u = Math.random(); this.spawn(x, y, z, Math.cos(a) * speed * u, speed * (0.4 + Math.random() * 0.8), Math.sin(a) * speed * u, colors[i % colors.length], sz * (0.6 + Math.random() * 0.8), lf * (0.6 + Math.random() * 0.7), gr); } },
    update(dt) { for (let i = 0; i < N; i++) { if (life[i] <= 0) continue; life[i] -= dt; if (life[i] <= 0) { col[i * 4 + 3] = 0; size[i] = 0; continue; } vel[i * 3 + 1] -= grav[i] * dt; pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt; if (pos[i * 3 + 1] < 0.05 && grav[i] > 0) { pos[i * 3 + 1] = 0.05; vel[i * 3 + 1] *= -0.4; } col[i * 4 + 3] = Math.min(1, life[i] / max[i] * 2); } g.attributes.position.needsUpdate = g.attributes.pcol.needsUpdate = g.attributes.psize.needsUpdate = true; },
    dispose() { scene.remove(pts); g.dispose(); m.dispose(); },
  };
}

function nameSprite(text, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '800 30px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = Math.min(240, g.measureText(text).width + 28);
  g.fillStyle = 'rgba(12,16,24,.62)'; g.beginPath(); g.roundRect(128 - w / 2, 12, w, 40, 20); g.fill(); g.fillStyle = color; g.fillText(text, 128, 33, 220);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(4.2, 1.05, 1); s.position.y = 3.1; s.renderOrder = 6; return s;
}

export function createRace(o) {
  const { scene, camera, track, mode, racers, hud, net = null, settings = {} } = o;
  // o.solid(p, rad): the world's own collision (buildings, fences, trees); o.surface(x, z): 1 on grass or dirt, 0 on paving; o.fxLevel(): 'low' | 'medium' | 'high'
  const solid = o.solid || null, surface = o.surface || (() => 1), lowFx = () => (o.fxLevel ? o.fxLevel() === 'low' : false), cp = { x: 0, y: 0, z: 0 };
  const calm = () => settings.reduceMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const laps = o.laps || track.def.laps, L = track.L, trial = mode === 'trial';
  // the sim is 2D; heights are added when things are drawn. Particle heights are given above the ground.
  const gy = o.groundY || track.gy || (() => 0);
  const fx0 = makeParticles(scene), fx = Object.create(fx0); fx.spawn = (x, y, z, ...a) => fx0.spawn(x, y + gy(x, z), z, ...a);
  const root = new THREE.Group(); scene.add(root);
  const R = { phase: 'grid', t: 0, time: 0, count: 4.2, karts: [], order: [], me: null, finished: [], wrongWay: 0, shake: 0, flash: 0, slipFx: 0, done: false, laps, mode, lastBeep: 4, events: [] };
  const projs = new Map(), hazards = new Map(); let idc = 0;
  const say = (type, data) => hud && hud.event && hud.event(type, data);
  const tmp = {}, tmp2 = {}, pl = {};
  // traffic and road obstacles: same seed for every player in the race, positions are a function of race time
  const traffic = trial || !o.traffic || o.traffic.level === 'off' ? null : makeTraffic({ scene, track, seed: o.traffic.seed, level: o.traffic.level, groundY: gy });

  // ---------- karts ----------
  racers.forEach((r, gi) => {
    const mesh = buildKart(r.equip, r.seed ?? gi * 7 + 1); root.add(mesh);
    const row = Math.floor(gi / 2), side = gi % 2, s0 = L - 7 - row * 6.5 - side * 3.2, lat0 = (side ? 1 : -1) * Math.min(2.8, track.at(s0).w - 2.2), p = track.at(s0, lat0, {});
    const k = { slot: r.slot, name: r.name, kind: r.kind, equip: r.equip, skill: r.skill ?? 1, mesh, x: p.x, z: p.z, h: p.h, v: 0, i: Math.floor(s0 / track.ds) % track.n, s: s0, lat: lat0, w: p.w, lapsDone: -1, steer: 0,
      drift: null, boostT: 0, boostMax: 1, spinT: 0, spinDir: 1, invT: 0, shieldT: 0, slowT: 0, autoT: 0, item: null, itemN: 0, roul: 0, slipT: 0, hopT: 0, padCd: 0, bumpCd: 0, y: 0, vy: 0, scale: 1, yawVis: 0,
      finished: false, ms: null, best: null, lapStart: 0, lapTimes: [], gasAt: null, stats: {}, trailT: 0, wrongT: 0, flags: 0,
      ai: { lane: (Math.random() * 2 - 1) * 0.5, laneT: 0, itemT: 2 + Math.random() * 3, drift: 0 }, net: null, trail: BY_ID[r.equip.trail], rank: gi + 1 };
    if (r.kind !== 'local') { k.tag = nameSprite(r.name, r.kind === 'remote' ? '#9fe3ff' : '#ffffff'); mesh.add(k.tag); k.tag.scale.multiplyScalar(1 / 1.15); }
    if (r.kind === 'local') R.me = k;
    if (trial && r.kind === 'local') { k.item = 'triple'; k.itemN = 3; }
    R.karts.push(k);
  });
  if (trial) for (const c of track.crates) { c.mesh.visible = false; c.off = 1e9; }
  const bySlot = (s) => R.karts.find((k) => k.slot === s);
  const auth = (k) => k.kind === 'local' || (k.kind === 'bot' && (!net || net.host));
  const prog = (k) => k.lapsDone * L + k.s;
  const stat = (k, name, n = 1) => { if (k === R.me) k.stats[name] = (k.stats[name] || 0) + n; };
  const near = (k, range = 60) => { if (!R.me) return 0; const d = Math.hypot(k.x - R.me.x, k.z - R.me.z); return k === R.me ? 1 : clamp(1.15 - d / range, 0, 1); };

  // ---------- events ----------
  function emit(ev) { handle(ev); if (net) net.send({ t: 'ev', ev }); }
  function boost(k, t, lvl = 1) { k.boostT = Math.max(k.boostT, t); k.boostMax = Math.max(t, 0.6); if (k === R.me) { R.fovKick = Math.max(R.fovKick || 0, 0.55 + 0.15 * lvl); } }
  function applyHit(k, kind, by) {
    if (!auth(k) || k.invT > 0 || k.autoT > 0 || k.finished) return;
    if (k.shieldT > 0) { k.shieldT = 0; k.invT = 0.9; emit({ k: 'fx', n: 'block', slot: k.slot }); return; }
    k.spinT = kind === 'crow' ? 1.7 : 1.2; k.spinDir = Math.random() < 0.5 ? -1 : 1; k.v *= 0.35; k.drift = null; k.boostT = 0; k.invT = 2.6; k.vy = kind === 'crow' ? 9 : 5;
    emit({ k: 'fx', n: 'hit', slot: k.slot, by });
  }
  function handle(ev) {
    const k = ev.slot != null ? bySlot(ev.slot) : null;
    if (ev.k === 'proj') { spawnProj(ev); if (k) A.sfx('throw', 0, near(k)); }
    else if (ev.k === 'haz') { const m = new THREE.Group(); const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.3, 10), new THREE.MeshLambertMaterial({ color: '#ff6a13' })); cone.position.y = 0.7; const band = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.4, 0.22, 10), new THREE.MeshBasicMaterial({ color: '#ffffff' })); band.position.y = 0.72; const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 1.2), new THREE.MeshLambertMaterial({ color: '#e65a0c' })); base.position.y = 0.05; m.add(cone, band, base); m.position.set(ev.x, gy(ev.x, ev.z) + ROAD_Y, ev.z); root.add(m); hazards.set(ev.id, { id: ev.id, x: ev.x, z: ev.z, owner: ev.slot, arm: 0.5, mesh: m }); if (k) A.sfx('drop', 0, near(k)); }
    else if (ev.k === 'obs') { const ob = traffic && traffic.knock(ev.id); if (ob) { fx.burst(ob.x, 0.6, ob.z, 10, ['#ff6a13', '#ffffff'], 6, 0.45); if (k) A.sfx('drop', 0, near(k)); } }
    else if (ev.k === 'hazhit') { const hz = hazards.get(ev.id); if (hz) { root.remove(hz.mesh); hazards.delete(ev.id); fx.burst(hz.x, 0.8, hz.z, 14, ['#ff6a13', '#ffffff'], 7, 0.5); } if (k) applyHit(k, 'cone', ev.by); }
    else if (ev.k === 'hit') { const p = projs.get(ev.pid); if (p) { if (p.type === 'crow') { fx.burst(p.mesh.position.x, 1, p.mesh.position.z, 50, ['#8ad0ff', '#ffffff', '#20253a'], 14, 0.9, 1.2); A.sfx('storm', 0, clamp(1.3 - Math.hypot(p.mesh.position.x - camera.position.x, p.mesh.position.z - camera.position.z) / 90, 0, 1)); for (const q of R.karts) if (q !== k && auth(q) && Math.hypot(q.x - p.mesh.position.x, q.z - p.mesh.position.z) < 8.5) applyHit(q, 'crow', p.owner); } killProj(p); } if (k) applyHit(k, ev.kind, ev.by); }
    else if (ev.k === 'blast') { fx.burst(ev.x, 1.2, ev.z, 46, ['#ffffff', '#ffe9a0', '#9fe3ff'], 20, 0.8, 0.6, 2); if (k) A.sfx('horn2', 0, near(k, 90)); for (const q of R.karts) if (q.slot !== ev.slot && auth(q) && Math.hypot(q.x - ev.x, q.z - ev.z) < 15) applyHit(q, 'horn', ev.slot); for (const p of [...projs.values()]) if (Math.hypot(p.mesh.position.x - ev.x, p.mesh.position.z - ev.z) < 15 && p.owner !== ev.slot) killProj(p); if (k && R.me && k !== R.me && near(k) > 0.5) R.shake = Math.max(R.shake, 0.5); }
    else if (ev.k === 'storm') { R.flash = 1; R.stormT = 4.5; A.sfx('storm'); say('toast', { text: k === R.me ? 'Downpour! Everyone else is soaked' : `${k ? k.name : 'Someone'} called a Downpour`, kind: k === R.me ? 'good' : 'bad' }); for (const q of R.karts) { if (q.slot === ev.slot || !auth(q) || q.finished || q.autoT > 0) continue; if (q.shieldT > 0) { q.shieldT = 0; emit({ k: 'fx', n: 'block', slot: q.slot }); continue; } q.slowT = 4.5; q.boostT = 0; if (q.kind === 'bot') { q.item = null; q.item2 = null; q.roul = 0; q.roulN = 0; } } }
    else if (ev.k === 'honk') { if (k) { A.horn(k.equip.horn, near(k, 70)); for (const q of R.karts) if (q !== k && q.kind === 'bot' && auth(q) && q.y === 0 && Math.hypot(q.x - k.x, q.z - k.z) < 14) q.vy = 4; } }
    else if (ev.k === 'fin') { if (k && !R.finished.includes(k)) { k.finished = true; k.ms = ev.ms; k.best = ev.best; R.finished.push(k); R.finished.sort((a, b) => a.ms - b.ms); say('finisher', { kart: k, place: R.finished.indexOf(k) + 1 }); } }
    else if (ev.k === 'fx') {
      if (!k) return; const g = near(k);
      if (ev.n === 'hit') { fx.burst(k.x, 1.2, k.z, 26, ['#ffe94d', '#ffffff', '#ff6a3d'], 9, 0.7); A.sfx('hit', 0, g); if (k === R.me) { R.shake = 1; say('toast', { text: 'Ouch!', kind: 'bad' }); } else if (ev.by === R.me?.slot) { stat(R.me, 'hits'); say('toast', { text: `Hit ${k.name}!`, kind: 'good' }); A.sfx('posUp'); } if (!auth(k)) { k.spinT = 1.2; } }
      else if (ev.n === 'block') { fx.burst(k.x, 1.4, k.z, 18, ['#e2574c', '#ffffff'], 8, 0.5); A.sfx('block', 0, g); if (k === R.me) say('toast', { text: 'Umbrella blocked it', kind: 'good' }); }
      else if (ev.n === 'crate') { fx.burst(ev.x, 1.3, ev.z, 16, ['#39d9ff', '#b678ff', '#ffcf4a', '#ffffff'], 7, 0.55, 0.6); if (k === R.me) A.sfx('box'); }
      else if (ev.n === 'boost') { if (k !== R.me) A.sfx('mini', 1, g * 0.8); }
      else if (ev.n === 'splash') { fx.burst(k.x, 0.3, k.z, 18, ev.oil ? ['#2a2033', '#6b4fc4', '#39d9c8'] : ['#9fd0ff', '#ffffff', '#5f9fd0'], 7, 0.5, 0.5, 14); if (k !== R.me) A.sfx('splash', 0, g * 0.7); }
      else if (ev.n === 'thud') { fx.burst(k.x, 0.6, k.z, 10, ['#ffe9a0', '#ffffff', '#8b9098'], 6, 0.4, 0.4); if (k !== R.me) A.sfx('bump', 0.7, g * 0.7); }
    }
  }
  function spawnProj(ev) {
    let mesh;
    if (ev.type === 'puck') { mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.32, 16), new THREE.MeshLambertMaterial({ color: '#17181c', emissive: '#3a1010' })); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 6, 18), new THREE.MeshBasicMaterial({ color: '#ff5a3d' })); ring.rotation.x = Math.PI / 2; mesh.add(ring); }
    else { const dark = ev.type === 'crow'; mesh = new THREE.Group(); const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshLambertMaterial({ color: dark ? '#20253a' : '#f4f4f0', emissive: dark ? '#17305a' : '#000' })); body.scale.set(0.8, 0.8, 1.4); const beak = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.4, 6), new THREE.MeshLambertMaterial({ color: '#ffb02e' })); beak.rotation.x = Math.PI / 2; beak.position.z = 0.85; mesh.add(body, beak); mesh.userData.wings = [-1, 1].map((s) => { const w = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.6), new THREE.MeshLambertMaterial({ color: dark ? '#2b3350' : '#cfd3d6' })); w.geometry.translate(0.75 * s, 0, 0); w.position.y = 0.15; mesh.add(w); return w; }); if (dark) mesh.scale.setScalar(1.5); }
    root.add(mesh);
    const p = { id: ev.id, type: ev.type, owner: ev.slot, s: ev.s, lat: ev.lat, vs: ev.vs, vl: ev.vl || 0, ttl: ev.type === 'puck' ? 9 : ev.type === 'crow' ? 30 : 7, age: 0, bounces: 0, target: ev.target, mesh, i: 0, warned: 0 };
    projs.set(p.id, p);
  }
  function killProj(p) { root.remove(p.mesh); projs.delete(p.id); }

  function useItem(k) {
    if (!k.item || k.spinT > 0 || R.phase !== 'race' || k.finished) return;
    const it = k.item, id = `${k.slot}-${idc++}`; k.itemN--; if (k.itemN <= 0) { k.item = k.item2 || null; k.itemN = k.item2 ? k.itemN2 : 0; k.item2 = null; k.itemN2 = 0; if (k === R.me && k.item) say('item', k.item); }
    stat(k, 'itemsUsed');
    const rel = wrapA(k.h - track.at(k.s, 0, tmp).h);
    if (it === 'espresso' || it === 'triple') { boost(k, it === 'triple' ? 1.35 : 1.7); if (k === R.me) A.sfx('boost'); else emit({ k: 'fx', n: 'boost', slot: k.slot }); }
    else if (it === 'puck') emit({ k: 'proj', type: 'puck', id, slot: k.slot, s: k.s + 2.5, lat: k.lat, vs: 62 * Math.cos(rel), vl: -62 * Math.sin(rel) });
    else if (it === 'gull' || it === 'crow') { const order = R.order, me = order.indexOf(k); const tgt = it === 'crow' ? (order[0] !== k ? order[0] : null) : (me > 0 ? order[me - 1] : null); emit({ k: 'proj', type: it, id, slot: k.slot, s: k.s + 2.5, lat: k.lat, vs: it === 'crow' ? 92 : 60, target: tgt ? tgt.slot : null }); }
    else if (it === 'cone') emit({ k: 'haz', id, slot: k.slot, x: k.x - Math.sin(k.h) * 3.2, z: k.z - Math.cos(k.h) * 3.2 });
    else if (it === 'brolly') { k.shieldT = 10; if (k === R.me) A.sfx('shield'); }
    else if (it === 'horn') emit({ k: 'blast', slot: k.slot, x: k.x, z: k.z });
    else if (it === 'storm') emit({ k: 'storm', slot: k.slot });
    else if (it === 'tailwind') { k.autoT = 3.6; k.spinT = 0; k.slowT = 0; boost(k, 3.6); if (k === R.me) A.sfx('boost', 2); }
  }

  // ---------- controls ----------
  const ctl = { steer: 0, gas: 0, brake: 0, drift: false, item: false };
  function botControl(k, dt, c) {
    const ai = k.ai, v = Math.max(k.v, 4), auto = k.autoT > 0;
    // a bot that has snagged on something off the course and stopped is put back on it
    if (R.phase === 'race' && !k.finished && k.spinT <= 0 && R.time > 4) { k.stallT = (k.stallT || 0) + dt; if (k.stallT >= 3) { if (k.stallS != null && Math.abs(track.wrap(k.s - k.stallS + L / 2) - L / 2) < 8) respawn(k, true); k.stallS = k.s; k.stallT = 0; } } // under 8 m in 3 s = stuck
    // lane: hug the inside of whatever corner is coming, drift around traffic
    const kAhead = track.at(k.s + 14 + v * 0.5, 0, tmp).k; ai.laneT -= dt;
    if (ai.laneT <= 0) { ai.laneT = 1.5 + Math.random() * 3; ai.base = (Math.random() * 2 - 1) * 0.55; }
    let lane = clamp((ai.base || 0) * (1 - Math.min(1, Math.abs(kAhead) * 60)) - Math.sign(kAhead) * Math.min(0.72, Math.abs(kAhead) * 34), -0.85, 0.85);
    if (!auto) for (const q of R.karts) { if (q === k) continue; const ds = track.wrap(q.s - k.s + L / 2) - L / 2; if (ds > 0 && ds < 13 && Math.abs(q.lat - k.lat) < 2.4 && q.v < k.v + 2) lane += (k.lat >= q.lat ? 1 : -1) * 0.5; }
    for (const hz of hazards.values()) { const d = Math.hypot(hz.x - k.x, hz.z - k.z); if (d < 26) { const q = track.locate(hz.x, hz.z, k.i, 12, tmp2); if (Math.abs(q.lat - k.lat) < 2.6) lane += (k.lat >= q.lat ? 1 : -1) * 0.6; } }
    let slowTo = 99, dodge = false;
    if (traffic && !auto) { traffic.plan(k, pl); if (pl.lat != null) { lane = pl.lat / Math.max(1.5, k.w - 2.4); dodge = true; slowTo = pl.slow; } }
    if (auto) lane = 0;
    ai.lane = lerp(ai.lane, clamp(lane, -0.95, 0.95), Math.min(1, dt * (dodge ? 6 : 2.2)));
    const look = 9 + v * 0.5, tp = track.at(k.s + look, 0, tmp), tx = tp.x - Math.cos(tp.h) * ai.lane * (tp.w - 2.4), tz = tp.z + Math.sin(tp.h) * ai.lane * (tp.w - 2.4);
    const err = wrapA(Math.atan2(tx - k.x, tz - k.z) - k.h); c.steer = clamp(err * 2.6, -1, 1);
    // speed: brake for the tightest corner within stopping distance
    const alat = 36 * k.skill * k.skill * (auto ? 3 : 1); let vAllow = 99; // (lowered further below when traffic blocks the way)
    for (let d = 4; d < 90; d += 7) { const kk = Math.abs(track.at(k.s + d, 0, tmp).k); if (kk > 0.004) vAllow = Math.min(vAllow, Math.sqrt(alat / kk + 2 * BRAKE * 0.55 * Math.max(0, d - 8))); }
    vAllow = Math.min(vAllow, slowTo);
    c.gas = k.v < vAllow ? 1 : 0; c.brake = k.v > vAllow + 2.5 ? 1 : 0;
    // drifting: good bots drift long corners for the boost
    const kNow = track.at(k.s + 10, 0, tmp).k;
    if (!k.drift && k.skill > 0.88 && Math.abs(kNow) > 0.014 && Math.abs(kNow) < 0.05 && k.v > VMAX * 0.55 && Math.sign(kNow) === Math.sign(c.steer) && Math.abs(c.steer) > 0.3) ai.drift = 1;
    if (k.drift && (Math.abs(kNow) < 0.007 || Math.sign(kNow) !== k.drift.dir || k.drift.t > 3.1)) ai.drift = 0;
    if (!k.drift && ai.drift && Math.abs(kNow) < 0.007) ai.drift = 0;
    c.drift = !!ai.drift && !auto;
    // items
    c.item = false;
    if (k.item && !k.roul && k.kind === 'bot') { ai.itemT -= dt; if (ai.itemT <= 0) { const straight = Math.abs(kAhead) < 0.006, it = k.item, first = R.order[0] === k; let go = false;
      if (it === 'espresso' || it === 'triple') go = straight; else if (it === 'puck') go = straight && R.karts.some((q) => { const ds = track.wrap(q.s - k.s + L / 2) - L / 2; return q !== k && ds > 4 && ds < 45 && Math.abs(q.lat - k.lat) < 3; });
      else if (it === 'gull' || it === 'crow') go = !first; else if (it === 'cone') go = R.karts.some((q) => { const ds = track.wrap(k.s - q.s + L / 2) - L / 2; return q !== k && ds > 3 && ds < 26; }) || ai.itemT < -6;
      else if (it === 'horn') go = R.karts.some((q) => q !== k && Math.hypot(q.x - k.x, q.z - k.z) < 11) || ai.itemT < -8; else go = true;
      if (ai.itemT < -12) go = true; if (go) { c.item = true; ai.itemT = 1.2 + Math.random() * 3.5; } } }
  }

  const OOB = 24; // metres past the racing width before a kart is put back
  function respawn(k, mid) {
    const sOn = k.sOn ?? k.s, lat0 = mid ? 0 : clamp(k.latOn || 0, -3, 3), p = track.at(sOn, lat0, tmp2); k.x = p.x; k.z = p.z; k.h = p.h; k.v = 0; k.drift = null; k.boostT = 0; k.spinT = 0; k.oobT = 0; k.offT = 0; k.offF = 1; k.invT = 1.2; k.i = Math.floor(track.wrap(sOn) / track.ds) % track.n; k.s = track.wrap(sOn); k.lat = lat0; k.stallS = null;
    if (k === R.me) { R.flash = 0.7; cam.init = false; say('toast', { text: 'Too far off course: back on track', kind: 'bad' }); }
  }
  function stepKart(k, dt, c) {
    const racing = R.phase === 'race' || R.phase === 'finish'; // after the flag everyone keeps rolling: finished karts coast on with no input
    // timers
    k.boostT = Math.max(0, k.boostT - dt); k.invT = Math.max(0, k.invT - dt); k.shieldT = Math.max(0, k.shieldT - dt); k.slowT = Math.max(0, k.slowT - dt); k.autoT = Math.max(0, k.autoT - dt); k.padCd = Math.max(0, k.padCd - dt); k.bumpCd = Math.max(0, k.bumpCd - dt);
    if (k.roul > 0) { k.roul -= dt; if (k === R.me) { const tick = Math.floor(k.roul * 12); if (tick !== k.roulTick) { k.roulTick = tick; A.sfx('roul', tick); } } if (k.roul <= 0) { k.roul = 0; const f = R.karts.length > 1 ? (k.rank - 1) / (R.karts.length - 1) : 0; for (let q = Math.max(1, k.roulN || 1); q > 0; q--) { const it = pickItem(f, R.karts.length, trial); if (!k.item) { k.item = it; k.itemN = ITEMS[it].n || 1; } else if (!k.item2) { k.item2 = it; k.itemN2 = ITEMS[it].n || 1; } } k.roulN = 0; if (k === R.me) { A.sfx('got'); say('item', k.item); } } }
    if (!racing) { // on the grid: remember when the throttle went down for the launch boost
      if (k.kind === 'local') { if (c.gas && k.gasAt == null) k.gasAt = R.count; if (!c.gas) k.gasAt = null; }
      return;
    }
    let steer = c.steer, gas = c.gas, brake = c.brake;
    if (k.spinT > 0) { k.spinT -= dt; steer = 0; gas = 0; brake = 0; k.v = Math.max(0, k.v - k.v * 2.4 * dt); }
    if (k.finished) { brake = 0; }
    k.obsCd = Math.max(0, (k.obsCd || 0) - dt);
    if (k.skidT > 0) { k.skidT -= dt; steer = k.skidDir * 0.55 + steer * 0.2; k.drift = null; } // sliding on water or oil: the wheel barely answers
    k.steer = lerp(k.steer, steer, Math.min(1, dt * 12));
    const boosting = k.boostT > 0;
    let vmax = VMAX * k.skill * (boosting ? 1.34 : 1) * (k.slowT > 0 ? 0.66 : 1) * (k.autoT > 0 ? 1.25 : 1) * (k.finished ? Math.max(0.5, 1 - (R.time - k.ms / 1000) * 0.2) : 1) * (k.rubber || 1) * (k.offF ?? 1); // a finisher carries its speed over the line and eases down to a cruise
    if (gas && k.v < vmax) k.v = Math.min(vmax, k.v + (boosting ? 44 : ACC * (1.08 - k.v / (vmax * 1.02))) * dt);
    if (k.v > vmax) k.v = Math.max(vmax, k.v - (13 + 22 * (1 - (k.offF ?? 1))) * dt);
    // hills: a mild, deterministic pull along the slope under the kart (same ground for every racer)
    if (Math.abs(k.v) > 2) { const sh = Math.sin(k.h) * 4, ch = Math.cos(k.h) * 4, g = clamp((gy(k.x + sh, k.z + ch) - gy(k.x - sh, k.z - ch)) / 8, -0.14, 0.14); k.slope = g; k.v -= 9.8 * 0.45 * g * dt; }
    if (brake) k.v = k.v > 0.5 ? Math.max(0, k.v - BRAKE * dt) : Math.max(-9, k.v - 12 * dt);
    else if (!gas) k.v -= Math.sign(k.v) * Math.min(Math.abs(k.v), 7 * dt);
    const sp = Math.abs(k.v) / VMAX, rate = lerp(2.7, 1.5, clamp(sp, 0, 1));
    // jump: about 1.4 m up, enough to clear kerb walls, rails and hedges beside the course (the world's collision lets a kart
    // that is above a low barrier pass; chain fences and buildings stay solid). From a standstill it also gives a small shove forward.
    k.jumpCd = Math.max(0, (k.jumpCd || 0) - dt);
    if (c.jump && k.y <= 0.02 && k.vy === 0 && k.spinT <= 0 && k.jumpCd <= 0 && R.phase === 'race') { k.vy = 9.5; k.jumpCd = 0.9; if (c.gas && Math.abs(k.v) < 7) k.v = 7; if (k === R.me) A.sfx('hop', 0, 1); }
    // drift
    if (c.drift && !k.drift && k.spinT <= 0 && !(k.skidT > 0) && Math.abs(steer) > 0.25 && k.v > VMAX * 0.42 && !k.driftLock) { k.drift = { dir: Math.sign(steer), t: 0, lvl: 0 }; k.vy = 4.2; k.driftLock = true; if (k === R.me) A.sfx('hop'); }
    if (!c.drift) k.driftLock = false;
    let turn;
    if (k.drift) {
      const d = k.drift; d.t += dt * (0.7 + 0.6 * Math.max(0, steer * d.dir));
      const lvl = d.t > 2.9 ? 3 : d.t > 1.7 ? 2 : d.t > 0.75 ? 1 : 0; if (lvl > d.lvl) { d.lvl = lvl; if (k === R.me) A.sfx('charge', lvl); }
      turn = d.dir * rate * (0.74 + 0.5 * steer * d.dir);
      if (!c.drift || k.v < VMAX * 0.3) { if (d.lvl > 0) { boost(k, [0, 0.55, 1.0, 1.6][d.lvl], d.lvl); stat(k, 'driftBoosts'); if (d.lvl === 3) stat(k, 'ultra'); if (k === R.me) A.sfx('mini', d.lvl); else emit({ k: 'fx', n: 'boost', slot: k.slot }); } k.drift = null; }
    } else turn = steer * rate * clamp(k.v / 5, -1, 1);
    k.h += turn * dt;
    k.x += Math.sin(k.h) * k.v * dt; k.z += Math.cos(k.h) * k.v * dt;
    if (k === R.me) stat(k, 'km', Math.abs(k.v) * dt / 1000);
    // off course: no wall. Past the racing width the kart is slowed, more the further out it is and more on grass or dirt than on paving
    const prevS = k.s, q = track.locate(k.x, k.z, k.i, 16, tmp); k.i = q.i; k.s = q.s; k.lat = q.lat; k.w = q.w;
    const lim = q.w - 0.3, out = Math.abs(q.lat) - lim; // the slowdown starts once the wheels are over the edge line
    // computer-driven karts (bots, a finisher coasting, Tailwind autopilot) are eased back at the edge so a shove cannot strand them; a driver is free to leave
    const guided = k.kind === 'bot' || k.finished || k.autoT > 0 || !!o.autopilot;
    if (guided && Math.abs(q.lat) > q.w + 0.9) { const tp = track.at(k.s, 0, tmp2), sgn = Math.sign(q.lat), over = Math.abs(q.lat) - (q.w + 0.9), nx = -Math.cos(tp.h), nz = Math.sin(tp.h); k.x -= nx * over * sgn; k.z -= nz * over * sgn; k.lat = (q.w + 0.9) * sgn; k.h += wrapA(tp.h - k.h) * Math.min(1, dt * 3); }
    if (out > 0) {
      const far = clamp(out / 6, 0, 1), soft = surface(k.x, k.z); let pen = 0.06 + 0.2 * far + soft * (0.16 + 0.2 * far); if (boosting) pen *= 0.45; // paving 6-26 %, grass 22-62 %, about half that on a boost
      k.offF = lerp(k.offF ?? 1, 1 - pen, Math.min(1, dt * 6)); k.offSoft = soft;
      if (!(k.offT > 0) && k === R.me && Math.abs(k.v) > 8) { R.dip = 1; R.shake = Math.max(R.shake, 0.22); }
      k.offT = (k.offT || 0) + dt;
      // dust on paving, grass and dirt on the soft stuff, thrown up behind the rear wheels
      k.dustT = (k.dustT || 0) - dt; const v = Math.abs(k.v);
      if (v > 5 && k.dustT <= 0 && (k === R.me || (!lowFx() && R.me && (k.x - R.me.x) ** 2 + (k.z - R.me.z) ** 2 < 3600))) { k.dustT = lowFx() ? 0.09 : 0.035; const sh = Math.sin(k.h), ch = Math.cos(k.h), sd = Math.random() < 0.5 ? 0.7 : -0.7, col = soft ? ['#5f8a3c', '#7a6a45', '#8fae5a', '#6b5a3a'][Math.random() * 4 | 0] : ['#b9b4a8', '#d6d0c2'][Math.random() * 2 | 0];
        fx.spawn(k.x - sh * 1.1 + ch * sd, 0.25, k.z - ch * 1.1 - sh * sd, -sh * v * 0.15 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5 * Math.min(1, v / 20), -ch * v * 0.15 + (Math.random() - 0.5) * 3, col, 0.3 + Math.random() * 0.35, 0.35 + Math.random() * 0.35, 9); }
      // buildings, fences outside the course, trees and street furniture are still solid
      if (solid && !guided && Math.abs(q.lat) > q.w + 0.3) { cp.x = k.x; cp.z = k.z; cp.y = gy(k.x, k.z) + k.y; solid(cp, 0.9); const mx = cp.x - k.x, mz = cp.z - k.z, m = Math.hypot(mx, mz);
        if (m > 1e-4) { k.x = cp.x; k.z = cp.z; const into = -(Math.sin(k.h) * mx + Math.cos(k.h) * mz) / m * Math.sign(k.v || 1);
          if (into > 0) { const impact = Math.abs(k.v) * into; k.v *= clamp(1 - impact / 40, 0.45, 1); if (impact > 5 && k.bumpCd <= 0) { k.bumpCd = 0.35; if (impact > 12) k.drift = null; fx.burst(k.x - mx / m, 0.5, k.z - mz / m, 8, ['#ffe9a0', '#ffffff'], 5, 0.3, 0.35); if (k === R.me) { A.sfx('bump', clamp(impact / 20, 0.4, 1)); R.shake = Math.max(R.shake, clamp(impact / 30, 0.15, 0.6)); } } } } }
      // far from the course (a shortcut across a block, or lost): put back where the kart left it
      k.oobT = out > OOB ? (k.oobT || 0) + dt : 0; if (k.oobT > 1.2) respawn(k);
    } else { k.offF = lerp(k.offF ?? 1, 1, Math.min(1, dt * 5)); k.offT = 0; k.oobT = 0; k.sOn = q.s; k.latOn = q.lat; }
    // traffic and road obstacles (a kart on Tailwind autopilot ghosts through them)
    if (traffic && k.autoT <= 0 && !k.finished) traffic.collide(k, (ob, ds, dl) => {
      if (ob.kind === 'solid') {
        const tp = track.at(k.s, 0, tmp2), nx = -Math.cos(tp.h), nz = Math.sin(tp.h), penL = ob.hw + 0.8 - Math.abs(dl), penS = ob.hl + 0.95 - Math.abs(ds), closing = Math.abs(k.v - ob.vs), side = penL < penS;
        if (side) { const sg = dl >= 0 ? 1 : -1; k.x += nx * penL * sg; k.z += nz * penL * sg; k.lat += penL * sg; }
        else { const sg = ds > 0 ? -1 : 1; k.x += Math.sin(tp.h) * penS * sg; k.z += Math.cos(tp.h) * penS * sg; if (ds > 0) k.v = Math.min(k.v, Math.max(0, ob.vs) * 0.9); else if (ob.vs > k.v) k.v = ob.vs;
          // nose to nose (or tail to nose) the kart is nudged sideways out of the vehicle's path, towards whichever side has room, so nobody gets bulldozed or pinned
          let dir = Math.abs(dl) > 0.4 ? Math.sign(dl) : -Math.sign(ob.lat || 1); if (Math.abs(ob.lat + dir * (ob.hw + 0.85)) > k.w - 1.05) dir = -dir;
          const sh = 7 * dt; k.x += nx * sh * dir; k.z += nz * sh * dir; k.lat += sh * dir; }
        if (k.bumpCd <= 0) { k.bumpCd = 0.5; k.drift = null; stat(k, 'crashes');
          if (!side && closing > (ob.vs < 0 ? 11 : 20) && k.invT <= 0 && k.shieldT <= 0) { applyHit(k, 'traffic', -1); if (k === R.me) { A.sfx('carhorn'); say('toast', { text: ob.vs < 0 ? 'Head-on! Stay out of the oncoming lane' : ob.type === 'barrier' ? 'Straight into the barrier' : 'Rear-ended the traffic', kind: 'bad' }); } }
          else { if (k.shieldT > 0 && !side && closing > 11) { k.shieldT = 0; k.invT = 0.9; emit({ k: 'fx', n: 'block', slot: k.slot }); } k.v *= side ? 0.82 : 0.6; emit({ k: 'fx', n: 'thud', slot: k.slot }); if (k === R.me) { A.sfx('bump', 1); if (ob.mover) A.sfx('carhorn'); R.shake = Math.max(R.shake, 0.45); } } }
      } else if (k.y > 0.5) { /* airborne over the small stuff */ }
      else if (ob.kind === 'cone') { k.v *= 0.84; emit({ k: 'obs', id: ob.id, slot: k.slot }); if (k === R.me) R.shake = Math.max(R.shake, 0.2); }
      else if (ob.kind === 'slick') { if (!(k.skidT > 0) && k.invT <= 0 && k.v > 9) { k.skidT = ob.oil ? 1.15 : 0.7; k.skidDir = Math.abs(k.steer) > 0.1 ? Math.sign(k.steer) : (Math.random() < 0.5 ? -1 : 1); k.v *= ob.oil ? 0.92 : 0.8; k.boostT = Math.min(k.boostT, 0.2); emit({ k: 'fx', n: 'splash', slot: k.slot, oil: ob.oil ? 1 : 0 }); if (k === R.me) { A.sfx(ob.oil ? 'slip' : 'splash'); say('toast', { text: ob.oil ? 'Oil! Hold on' : 'Puddle!', kind: 'bad' }); } } }
      else if (k.obsCd > 0) { /* one jolt at a time */ }
      else if (ob.kind === 'bump') { if (k.v > 15) { k.obsCd = 0.5; k.vy = 5.2; k.v *= 0.86; if (k === R.me) { A.sfx('bump', 0.6); R.shake = Math.max(R.shake, 0.25); } } }
      else if (ob.kind === 'hole') { k.obsCd = 0.7; k.v *= 0.62; k.vy = 3.2; k.drift = null; emit({ k: 'fx', n: 'thud', slot: k.slot }); if (k === R.me) { A.sfx('bump', 1); R.shake = Math.max(R.shake, 0.5); say('toast', { text: 'Pothole!', kind: 'bad' }); } }
      else if (ob.kind === 'ped') { k.obsCd = 1; k.v *= 0.4; k.drift = null; k.boostT = 0; emit({ k: 'fx', n: 'thud', slot: k.slot }); if (k === R.me) { A.sfx('kart'); A.sfx('whoa'); R.shake = Math.max(R.shake, 0.3); say('toast', { text: 'People crossing! Give way', kind: 'bad' }); } }
    });
    // laps
    if (prevS > L * 0.75 && k.s < L * 0.25) lapCross(k, 1); else if (prevS < L * 0.25 && k.s > L * 0.75) lapCross(k, -1);
    // crates, pads, hazards, projectiles
    if (!trial) for (const cr of track.crates) { if (cr.off > 0) continue; if ((cr.x - k.x) ** 2 + (cr.z - k.z) ** 2 < 4.4) { cr.off = 3; emit({ k: 'fx', n: 'crate', slot: k.slot, x: cr.x, z: cr.z }); const free = 2 - (k.item ? 1 : 0) - (k.item2 ? 1 : 0) - (k.roulN || 0), add = Math.min(free, cr.dbl ? 2 : 1); if (add > 0) { k.roulN = (k.roulN || 0) + add; if (!k.roul) k.roul = 1.5; stat(k, 'boxes'); } } }
    if (k.padCd <= 0) for (const p of track.pads) if (Math.abs(p.x - k.x) < 4 && Math.abs(p.z - k.z) < 4 && (p.x - k.x) ** 2 + (p.z - k.z) ** 2 < 11) { k.padCd = 1.2; boost(k, 1.15); stat(k, 'pads'); if (k === R.me) A.sfx('pad'); else emit({ k: 'fx', n: 'boost', slot: k.slot }); }
    for (const hz of hazards.values()) if (hz.arm <= 0 && (hz.x - k.x) ** 2 + (hz.z - k.z) ** 2 < 2.9 && k.autoT <= 0) { emit({ k: 'hazhit', id: hz.id, slot: k.slot, by: hz.owner }); break; }
    for (const p of projs.values()) { if (p.owner === k.slot && p.age < 0.6) continue; if (p.type !== 'puck' && p.target != null && p.target !== k.slot) continue; const m = p.mesh.position; if ((m.x - k.x) ** 2 + (m.z - k.z) ** 2 < (p.type === 'crow' ? 9 : 5.3) && (p.type !== 'crow' || (p.yr ?? 9) < 2.2)) { emit({ k: 'hit', pid: p.id, slot: k.slot, kind: p.type, by: p.owner }); break; } }
    // slipstream
    let drafting = false;
    if (k.v > VMAX * 0.6 && !boosting) for (const o2 of R.karts) { if (o2 === k) continue; const ds = track.wrap(o2.s - k.s + L / 2) - L / 2; if (ds > 4 && ds < 24 && Math.abs(o2.lat - k.lat) < 2.1) { drafting = true; break; } }
    k.slipT = drafting ? k.slipT + dt : Math.max(0, k.slipT - dt * 2);
    if (k.slipT > 1.5) { k.slipT = 0; boost(k, 1.0); stat(k, 'slip'); if (k === R.me) { A.sfx('boost', 0.6); say('toast', { text: 'Slipstream!', kind: 'good' }); } }
    if (c.item) useItem(k);
    // hop physics
    if (k.vy !== 0 || k.y > 0) { k.vy -= 30 * dt; k.y += k.vy * dt; if (k.y <= 0) { k.y = 0; k.vy = 0; } }
  }
  function lapCross(k, dir) {
    k.lapsDone += dir; if (dir < 0) return;
    if (k.lapsDone > (k.maxLap ?? -1)) {
      k.maxLap = k.lapsDone;
      if (k.lapsDone > 0) { const ms = Math.round((R.time - k.lapStart) * 1000); k.lapTimes.push(ms); if (!k.best || ms < k.best) { k.best = ms; if (k === R.me) k.bestNow = true; } say('lap', { kart: k, ms, lap: k.lapsDone }); if (k === R.me) stat(k, 'laps'); }
      if (k.lapsDone > 0) k.lapStart = R.time; // lap 1 is timed from GO (lapStart 0), the same clock for every racer, not from crossing the line
      if (k.lapsDone >= laps && !k.finished) { emit({ k: 'fin', slot: k.slot, ms: Math.round(R.time * 1000), best: k.best }); if (k === R.me) finishMe(); }
      else if (k === R.me && k.lapsDone > 0) { if (k.lapsDone === laps - 1) { A.sfx('final'); A.musicPlay('final'); say('banner', { text: 'FINAL LAP', sub: '' }); } else { A.sfx('lap'); say('banner', { text: `LAP ${k.lapsDone + 1}`, sub: `of ${laps}` }); } if (k.bestNow) { k.bestNow = false; if (k.lapsDone > 1) A.sfx('best'); } }
    }
  }
  function finishMe() {
    const me = R.me, place = R.finished.indexOf(me) + 1; R.phase = 'finish'; R.finT = 0; R.myPlace = place;
    A.engineStop(); A.musicStop(); A.sfx(place <= 3 || trial ? 'finish' : 'lose');
    for (let i = 0; i < 4; i++) fx.burst(me.x + (Math.random() - 0.5) * 8, 3 + Math.random() * 3, me.z + (Math.random() - 0.5) * 8, 40, ['#ff4d6d', '#ffcf4a', '#39d9ff', '#7dff9a', '#ffffff'], 9, 0.7, 2.2, 6);
    say('finish', { place });
  }

  // ---------- remote karts ----------
  function stepRemote(k, dt) {
    const n = k.net; if (!n) return;
    n.x += Math.sin(n.h) * n.v * dt; n.z += Math.cos(n.h) * n.v * dt;
    const a = Math.min(1, dt * 10); k.x = lerp(k.x, n.x, a); k.z = lerp(k.z, n.z, a); k.h += wrapA(n.h - k.h) * a; k.v = n.v;
    const q = track.locate(k.x, k.z, k.i, 20, tmp); k.i = q.i; k.s = q.s; k.lat = q.lat;
    const f = k.flags; k.drift = f & 1 ? (k.drift || { dir: f & 2 ? 1 : -1, t: 0, lvl: (f >> 7) & 3 }) : null; if (k.drift) k.drift.lvl = (f >> 7) & 3;
    k.boostT = f & 4 ? 0.3 : 0; k.shieldT = f & 8 ? 0.3 : 0; if (f & 16 && k.spinT <= 0) k.spinT = 0.3; k.spinT = Math.max(0, k.spinT - dt); k.slowT = f & 32 ? 0.3 : 0; k.autoT = f & 64 ? 0.3 : 0;
    if (!trial) for (const cr of track.crates) if (cr.off <= 0 && (cr.x - k.x) ** 2 + (cr.z - k.z) ** 2 < 4.4) cr.off = 3;
  }
  let sendT = 0;
  function netSend(dt) {
    sendT -= dt; if (sendT > 0) return; sendT = 1 / 15;
    const ks = []; for (const k of R.karts) if (auth(k)) { const f = (k.drift ? 1 : 0) | (k.drift && k.drift.dir > 0 ? 2 : 0) | (k.boostT > 0 ? 4 : 0) | (k.shieldT > 0 ? 8 : 0) | (k.spinT > 0 ? 16 : 0) | (k.slowT > 0 ? 32 : 0) | (k.autoT > 0 ? 64 : 0) | ((k.drift ? k.drift.lvl : 0) << 7); ks.push([k.slot, Math.round(k.x * 100) / 100, Math.round(k.z * 100) / 100, Math.round(k.h * 1000) / 1000, Math.round(k.v * 10) / 10, f, k.lapsDone]); }
    net.send({ t: 'st', ks });
  }
  function onNet(m) {
    if (m.t === 'ev') handle(m.ev);
    else if (m.t === 'st') for (const a of m.ks) { const k = bySlot(a[0]); if (!k || auth(k)) continue; if (!k.net) { k.x = a[1]; k.z = a[2]; k.h = a[3]; } k.net = { x: a[1], z: a[2], h: a[3], v: a[4] }; k.flags = a[5]; k.lapsDone = a[6]; }
    else if (m.t === 'left') { const k = bySlot(m.slot); if (k && k.kind === 'remote') { k.kind = 'bot'; k.skill = 0.92; say('toast', { text: `${k.name} left. A bot took the wheel`, kind: 'info' }); } }
    else if (m.t === 'host') { net.host = true; }
  }

  // ---------- visuals ----------
  function poseKart(k, dt) {
    const m = k.mesh, u = m.userData;
    const dv = k.drift ? k.drift.dir * 0.48 : k.skidT > 0 ? Math.sin(R.t * 13) * 0.4 : 0; k.yawVis = lerp(k.yawVis, dv, Math.min(1, dt * 9));
    let spin = 0; if (k.spinT > 0) spin = (1.2 - k.spinT) * 11 * k.spinDir;
    const yaw = k.h + k.yawVis + spin, sy = Math.sin(yaw), cy = Math.cos(yaw), gf = gy(k.x + sy * 1.3, k.z + cy * 1.3), gb = gy(k.x - sy * 1.3, k.z - cy * 1.3), gl = gy(k.x + cy * 0.8, k.z - sy * 0.8), gr = gy(k.x - cy * 0.8, k.z + sy * 0.8), g0 = (gf + gb + gl + gr) / 4 + ROAD_Y, ta = Math.min(1, dt * 12);
    if (k.gyv == null || Math.abs(g0 - k.gyv) > 3) { k.gyv = g0; k.pit = 0; k.rol = 0; }
    k.gyv = lerp(k.gyv, g0, Math.min(1, dt * 18)); k.pit = lerp(k.pit, -Math.atan2(gf - gb, 2.6), ta); k.rol = lerp(k.rol, Math.atan2(gl - gr, 1.6), ta);
    m.rotation.order = 'YXZ'; m.position.set(k.x, k.gyv + k.y, k.z); m.rotation.set(k.pit, yaw, k.rol);
    u.tilt.rotation.z = lerp(u.tilt.rotation.z, k.steer * 0.07 * clamp(k.v / 15, 0, 1) + (k.drift ? -k.drift.dir * 0.09 : 0), Math.min(1, dt * 8));
    u.tilt.rotation.x = lerp(u.tilt.rotation.x, k.boostT > 0 ? -0.07 : 0, Math.min(1, dt * 6));
    k.scale = lerp(k.scale, k.slowT > 0 ? 0.68 : 1, Math.min(1, dt * 6)); m.scale.setScalar(1.15 * k.scale);
    u.shadow.position.y = 0.04 - k.y / 1.15; m.visible = !(k.invT > 0 && k.spinT <= 0 && Math.floor(R.t * 14) % 2 === 0);
    animateKart(m, dt, k.v, k.steer, R.t);
    // shield
    if (k.shieldT > 0 && !k.shieldMesh) { const g = new THREE.Group(); const cone = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.7, 10, 1, true), new THREE.MeshLambertMaterial({ color: '#e2574c', side: THREE.DoubleSide, flatShading: true, transparent: true, opacity: 0.92 })); cone.position.y = 2.35; const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 6), new THREE.MeshLambertMaterial({ color: '#4a3a2a' })); stick.position.y = 1.75; const bub = new THREE.Mesh(new THREE.SphereGeometry(1.9, 16, 10), new THREE.MeshBasicMaterial({ color: '#9fe3ff', transparent: true, opacity: 0.13, depthWrite: false })); bub.position.y = 0.9; g.add(cone, stick, bub); m.add(g); k.shieldMesh = g; }
    if (k.shieldMesh) { k.shieldMesh.visible = k.shieldT > 0 && (k.shieldT > 2 || Math.floor(R.t * 8) % 2 === 0); k.shieldMesh.rotation.y += dt * 2; }
    // particles
    const sh = Math.sin(k.h + k.yawVis), ch = Math.cos(k.h + k.yawVis), bx = k.x - sh * 1.35, bz = k.z - ch * 1.35;
    if (k.drift && k.y === 0) { const col = DRIFT_COL[k.drift.lvl] || '#d8d8d8'; for (const s of [-1, 1]) if (Math.random() < 0.8) fx.spawn(bx + ch * 0.85 * s, 0.15, bz - sh * 0.85 * s, -sh * 3 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, -ch * 3 + (Math.random() - 0.5) * 3, col, k.drift.lvl ? 0.34 : 0.5, k.drift.lvl ? 0.35 : 0.5, k.drift.lvl ? 9 : -1); }
    if (k.boostT > 0) for (const s of [-1, 1]) fx.spawn(bx + ch * 0.28 * s, 0.62, bz - sh * 0.28 * s, -sh * 9 + (Math.random() - 0.5) * 2, Math.random() * 1.5, -ch * 9 + (Math.random() - 0.5) * 2, Math.random() < 0.5 ? '#ffb21f' : '#ff5a1f', 0.6, 0.28);
    if (k.slowT > 0 && Math.random() < 0.5) fx.spawn(k.x + (Math.random() - 0.5) * 2, 4, k.z + (Math.random() - 0.5) * 2, 0, -14, 0, '#7cc8ff', 0.2, 0.3);
    if (k.trail && k.trail.cols.length && k.v > 9) { k.trailT -= dt; if (k.trailT <= 0) { k.trailT = 0.045; const cs = k.trail.cols; fx.spawn(bx + (Math.random() - 0.5) * 1.2, 0.35 + Math.random() * 0.5, bz + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.6, (Math.random() - 0.5) * 1.6, cs[(Math.random() * cs.length) | 0], k.trail.id === 't_pixel' ? 0.34 : 0.46, 0.9, k.trail.id === 't_leaf' || k.trail.id === 't_petal' ? 2.5 : 0.4); } }
  }
  function stepProjs(dt) {
    for (const p of [...projs.values()]) {
      p.age += dt; p.ttl -= dt; if (p.ttl <= 0) { killProj(p); continue; }
      const here = track.at(p.s, 0, tmp), lim = here.w - 0.8; let y = 0.4;
      if (p.type === 'puck') { p.lat += p.vl * dt; if (Math.abs(p.lat) > lim) { p.lat = Math.sign(p.lat) * lim; p.vl *= -1; p.bounces++; A.sfx('bounce', 0, clamp(1.2 - Math.hypot(p.mesh.position.x - camera.position.x, p.mesh.position.z - camera.position.z) / 50, 0, 1)); if (p.bounces > 5) { killProj(p); continue; } } p.mesh.rotation.y += dt * 14; }
      else {
        const tg = p.target != null ? bySlot(p.target) : null; y = p.type === 'crow' ? 6 : 1.5;
        if (tg) { const ds = track.wrap(tg.s - p.s + L / 2) - L / 2; p.lat = lerp(p.lat, Math.abs(ds) < 45 ? tg.lat : 0, Math.min(1, dt * (Math.abs(ds) < 45 ? 5 : 1.5))); if (p.type === 'crow' && ds < 30 && ds > -5) y = lerp(0.8, 6, clamp(ds / 30, 0, 1)); if (p.type === 'gull' && ds < 12) y = 0.9; if (ds < -6 && ds > -60) { killProj(p); continue; }
          if (tg === R.me && ds < (p.type === 'crow' ? 110 : 50) && ds > 0 && R.t - p.warned > (ds < 20 ? 0.16 : 0.4)) { p.warned = R.t; A.sfx('warn'); R.warn = 0.5; }
          if (tg.finished) p.target = null; }
        p.lat = clamp(p.lat, -lim, lim); p.mesh.userData.wings[0].rotation.z = -Math.sin(R.t * 18) * 0.6; p.mesh.userData.wings[1].rotation.z = Math.sin(R.t * 18) * 0.6;
        if (Math.random() < 0.6) fx.spawn(p.mesh.position.x, p.yr ?? y, p.mesh.position.z, 0, 0.5, 0, p.type === 'crow' ? '#8ad0ff' : '#ffffff', 0.4, 0.35);
      }
      p.s = track.wrap(p.s + p.vs * dt); const q = track.at(p.s, p.lat, tmp);
      p.yr = lerp(p.yr ?? y, y, Math.min(1, dt * 5)); p.mesh.position.set(q.x, gy(q.x, q.z) + ROAD_Y + p.yr, q.z); if (p.type !== 'puck') p.mesh.rotation.y = q.h;
    }
    for (const hz of hazards.values()) hz.arm = Math.max(0, hz.arm - dt);
  }

  // ---------- camera ----------
  const cam = { h: R.me ? R.me.h : 0, fov: 66, x: 0, y: 0, z: 0, init: false };
  function stepCamera(dt) {
    const k = (R.spec && R.specK) || R.me || R.karts[0];
    if (R.phase === 'grid') { const a = R.t * 0.55 + 1.2, d = 15 - R.t * 2.2; const gx = k.x + Math.sin(k.h + Math.PI + a) * d, gz = k.z + Math.cos(k.h + Math.PI + a) * d, kg = gy(k.x, k.z); camera.position.set(gx, Math.max(kg + 4.5 + (3 - R.t) * 1.5, gy(gx, gz) + 1.5), gz); camera.lookAt(k.x, kg + 1.2, k.z); camera.fov = 60; camera.updateProjectionMatrix(); cam.h = k.h; cam.init = false; return; }
    if (R.phase === 'finish' && !R.spec) { const a = R.finT * 0.7; cam.fov = lerp(cam.fov, 54, dt * 2); const tx = k.x + Math.sin(k.h + 2.4 + a) * 8.5, tz = k.z + Math.cos(k.h + 2.4 + a) * 8.5; const kg = gy(k.x, k.z); camera.position.set(lerp(camera.position.x, tx, Math.min(1, dt * 2.5)), lerp(camera.position.y, Math.max(kg + 3.2, gy(tx, tz) + 1.5), dt * 2), lerp(camera.position.z, tz, Math.min(1, dt * 2.5))); camera.lookAt(k.x, kg + 1.3, k.z); camera.fov = cam.fov; camera.updateProjectionMatrix(); return; }
    const target = k.h + (k.drift ? k.drift.dir * 0.2 : 0); const sp = clamp(k.v / VMAX, 0, 1.4), b = k.boostT > 0 ? 1 : 0, rm = calm() ? 0.3 : 1, isMe = k === R.me;
    cam.h += wrapA(target - cam.h) * Math.min(1, dt * (k.spinT > 0 ? 2 : lerp(6.5, 4.4, Math.min(1, sp)))); // the camera trails a little more at speed
    // field of view: opens up with speed, punches out when a boost or mini-turbo fires and eases back; tucks in a touch in the slowdown zone
    R.fovKick = Math.max(0, (R.fovKick || 0) - dt * 1.5); R.dip = Math.max(0, (R.dip || 0) - dt * 2.6);
    const kick = isMe ? R.fovKick : 0, offA = isMe ? 1 - (k.offF ?? 1) : 0, fovT = 62 + (Math.pow(Math.min(sp, 1), 1.7) * 10 + b * 7 + kick * 8 - offA * 6) * rm; // 62 standing, 72 flat out, 79 on a boost, 85 at the punch
    cam.fov = lerp(cam.fov, fovT, Math.min(1, dt * (fovT > cam.fov ? 6.5 : 2.4)));
    const dist = 6.5 + sp * 1.5 - b * 0.5 + kick * 0.9 * rm, dip = isMe ? R.dip * rm : 0, hgt = 3.0 + sp * 0.25 - dip * 0.4;
    // shake: knocks (R.shake), a fine buzz near top speed and on boost, a rougher rumble off course
    const on = settings.shake !== false && !calm(), buzz = on ? Math.max(0, sp - 0.82) * 0.1 + b * 0.035 + offA * (0.1 + 0.12 * (k.offSoft || 0)) * Math.min(1, sp * 1.6) : 0, sh = on ? R.shake : 0, T = R.t;
    const jx = (Math.random() - 0.5) * sh * 0.7 + (Math.sin(T * 61) + Math.sin(T * 97.3)) * 0.5 * buzz, jy = (Math.random() - 0.5) * sh * 0.5 + (Math.sin(T * 73.1) + Math.sin(T * 113.7)) * 0.5 * buzz;
    const tx = k.x - Math.sin(cam.h) * dist, tz = k.z - Math.cos(cam.h) * dist;
    if (!cam.init) { cam.init = true; cam.x = tx; cam.z = tz; }
    cam.x = lerp(cam.x, tx, Math.min(1, dt * 14)); cam.z = lerp(cam.z, tz, Math.min(1, dt * 14));
    const kg = k.gyv ?? gy(k.x, k.z), ax = k.x + Math.sin(cam.h) * 5, az = k.z + Math.cos(cam.h) * 5, cyT = Math.max(kg + hgt, gy(cam.x, cam.z) + 1.4), lyT = (kg + gy(ax, az)) / 2 + 1.5;
    if (cam.gy == null || Math.abs(cam.gy - cyT) > 6) { cam.gy = cyT; cam.ly = lyT; }
    cam.gy = lerp(cam.gy, cyT, Math.min(1, dt * 8)); cam.ly = lerp(cam.ly, lyT, Math.min(1, dt * 8));
    camera.position.set(cam.x + jx, cam.gy + jy + k.y * 0.3, cam.z + jx);
    camera.lookAt(ax, cam.ly + k.y * 0.3 - dip * 0.5, az);
    if (Math.abs(camera.fov - cam.fov) > 0.05) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  }

  // ---------- main update ----------
  function update(dt, input) {
    dt = Math.min(dt, 0.05); R.t += dt; R.shake = Math.max(0, R.shake - dt * 2.4); R.flash = Math.max(0, R.flash - dt * 1.8); R.warn = Math.max(0, (R.warn || 0) - dt); R.stormT = Math.max(0, (R.stormT || 0) - dt);
    if (R.phase === 'grid' && R.t > 2.6) { R.phase = 'count'; A.engineStart(); }
    if (R.phase === 'count') {
      R.count -= dt; const c = Math.ceil(R.count - 0.6);
      if (c < R.lastBeep && c >= 1 && c <= 3) { R.lastBeep = c; A.sfx('count'); say('count', c); }
      if (R.count <= 0.6) { R.phase = 'race'; R.time = 0; A.sfx('go'); A.musicPlay('race'); say('count', 0);
        for (const k of R.karts) { if (!auth(k)) continue; if (k.kind === 'local') { const held = k.gasAt != null ? k.gasAt - 0.6 : -1; if (held > 0.2 && held < 1.05) { boost(k, 1.5); k.v = 12; stat(k, 'startBoost'); A.sfx('boost'); say('toast', { text: 'Perfect launch!', kind: 'good' }); } else if (held >= 2.3) { k.spinT = 0.9; A.sfx('stall'); say('toast', { text: 'Engine flooded. Too early!', kind: 'bad' }); } } else if (Math.random() < 0.25 + (k.skill - 0.85) * 2) { boost(k, 0.9 + Math.random() * 0.6); k.v = 9; } } }
    }
    if (R.phase === 'race' || R.phase === 'finish') R.time += dt;
    // order + rubber banding
    R.order = [...R.finished, ...R.karts.filter((k) => !k.finished).sort((a, b) => prog(b) - prog(a))];
    R.order.forEach((k, i) => { k.rank = i + 1; });
    const me = R.me;
    if (me && !net) for (const k of R.karts) if (k.kind === 'bot') k.rubber = 1 + clamp((prog(me) - prog(k)) / 380, -0.04, 0.11);
    for (const k of R.karts) {
      if (auth(k)) {
        if (k.kind === 'local' && !k.finished && k.autoT <= 0 && !o.autopilot) { ctl.steer = input.steer; ctl.gas = input.gas; ctl.brake = input.brake; ctl.drift = input.drift; ctl.item = input.item; ctl.jump = input.jump; if (input.horn && R.phase === 'race') { emit({ k: 'honk', slot: k.slot }); stat(k, 'horn'); } if (input.reset && R.phase === 'race' && k.spinT <= 0) respawn(k); }
        else { ctl.jump = false; botControl(k, dt, ctl); if (k.kind === 'local' && k.autoT > 0) ctl.item = input.item && !!k.item; }
        stepKart(k, dt, ctl);
      } else stepRemote(k, dt);
    }
    // kart vs kart
    for (let i = 0; i < R.karts.length; i++) for (let j = i + 1; j < R.karts.length; j++) {
      const a = R.karts[i], b = R.karts[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d > KR * 2 || d < 1e-4) continue;
      const push = (KR * 2 - d), ux = dx / d, uz = dz / d, aa = auth(a), ab = auth(b), wa = a.autoT > 0 ? 0 : 1, wb = b.autoT > 0 ? 0 : 1, tot = (aa ? wa : 0) + (ab ? wb : 0) || 1;
      if (aa) { a.x -= ux * push * wa / tot; a.z -= uz * push * wa / tot; } if (ab) { b.x += ux * push * wb / tot; b.z += uz * push * wb / tot; }
      if (a.autoT > 0 && ab) applyHit(b, 'ram', a.slot); if (b.autoT > 0 && aa) applyHit(a, 'ram', b.slot);
      if ((a === me || b === me) && me.bumpCd <= 0 && R.phase === 'race') { me.bumpCd = 0.4; A.sfx('kart'); R.shake = Math.max(R.shake, 0.18); }
    }
    stepProjs(dt); if (traffic) traffic.update(R.phase === 'race' || R.phase === 'finish' ? R.time : 0);
    for (const k of R.karts) poseKart(k, dt);
    // player-only feedback
    if (me && R.phase === 'race') {
      const tp = track.at(me.s, 0, tmp), wrong = Math.cos(wrapA(me.h - tp.h)) < -0.35 && me.v > 4;
      me.wrongT = wrong ? me.wrongT + dt : 0; const ww = me.wrongT > 1; if (ww && !R.wrongWay) A.sfx('wrong'); R.wrongWay = ww;
      if (me.rank !== R.lastRank && R.lastRank && R.time > 1.5) A.sfx(me.rank < R.lastRank ? 'posUp' : 'posDown'); R.lastRank = me.rank;
      A.engineUpdate(clamp(Math.abs(me.v) / VMAX, 0, 1.4), input.gas || me.autoT > 0 ? 1 : 0, !!me.drift, me.boostT > 0, me.drift ? me.drift.lvl : 0, { off: Math.min(1, (1 - (me.offF ?? 1)) * 2.2), soft: me.offSoft ?? 1, slip: me.skidT > 0 ? 1 : 0, line: Math.min(me.s, L - me.s) });
      A.engineOthers(R.karts, me, camera, VMAX);
    } else if (me && R.phase === 'count') A.engineUpdate(input.gas ? 0.25 + Math.random() * 0.03 : 0, input.gas, false, false);
    if (R.phase === 'finish') { R.finT += dt; if (Math.random() < 0.3) fx.burst(me.x + (Math.random() - 0.5) * 10, 5 + Math.random() * 2, me.z + (Math.random() - 0.5) * 10, 8, ['#ff4d6d', '#ffcf4a', '#39d9ff', '#7dff9a'], 4, 0.6, 2, 5); 
      // a short finish card, then watch whoever is still racing; the results come when everyone is home, on request, or after a while
      if (!R.spec && R.finT > 3.2 && !R.done) { const left = R.order.filter((q) => !q.finished); if (left.length && !trial) { R.spec = true; R.specK = left[0]; cam.init = false; say('spectate', { kart: R.specK }); } else endNow(); }
      if (R.spec && !R.done) { if (R.specK.finished) { const left = R.order.filter((q) => !q.finished); if (left.length) { R.specK = left[0]; say('spectate', { kart: R.specK }); } else if (R.allT == null) R.allT = R.finT + 2; } if ((R.allT != null && R.finT > R.allT) || R.finT > 75) endNow(); } }
    track.update(dt, R.t); fx.update(dt); stepCamera(dt);
    if (net) netSend(dt);
  }
  function endNow() { if (R.done || R.phase !== 'finish') return; R.done = true; o.onDone && o.onDone(result()); }
  function spectate(dir) { if (!R.spec || R.done) return; const list = R.order.filter((q) => !q.finished || q === R.specK); if (list.length < 2) return; R.specK = list[((list.indexOf(R.specK) + dir) % list.length + list.length) % list.length]; say('spectate', { kart: R.specK }); }
  function result(forfeit = false) {
    const me = R.me, order = R.order.slice(), avg = (k) => Math.max(12, (prog(k) + 10) / Math.max(1, R.time));
    const rows = order.map((k, i) => ({ slot: k.slot, name: k.name, kind: k.kind, me: k === me, place: i + 1, ms: k.finished ? k.ms : null, est: k.finished ? null : Math.round((R.time + (laps * L - prog(k)) / avg(k)) * 1000), best: k.best, equip: k.equip }));
    let floor = 0; for (const r of rows) { if (r.ms) floor = Math.max(floor, r.ms); else { r.est = Math.max(r.est, floor + 400); floor = r.est; } } // estimates never undercut a real finish
    if (forfeit) { const i = rows.findIndex((r) => r.me); const [r] = rows.splice(i, 1); r.dnf = true; rows.push(r); rows.forEach((x, j) => { x.place = j + 1; }); }
    let fastest = null; for (const k of R.karts) if (k.best && (!fastest || k.best < fastest.best)) fastest = k;
    const mine = rows.find((r) => r.me);
    return { rows, place: mine.place, n: rows.length, finished: !forfeit && me.finished, ms: me.ms, bestLap: me.best, lapTimes: me.lapTimes, fastest: fastest === me, fastestRow: fastest ? { name: fastest.name, ms: fastest.best, me: fastest === me } : null, stats: { ...me.stats, km: Math.round((me.stats.km || 0) * 100) / 100 }, botLaps: R.karts.filter((k) => k.kind === 'bot' && k.best).map((k) => ({ name: k.name, ms: k.best })) };
  }
  function dispose() { A.engineStop(); fx.dispose(); if (traffic) traffic.dispose(); scene.remove(root); root.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); for (const c of track.crates) { c.off = 0; c.mesh.visible = true; } }
  return { R, update, dispose, onNet, result, track, traffic, endNow, spectate };
}
