// Traffic and road obstacles for a race: moving cars and buses, parked cars and delivery trucks, cones,
// barriers, puddles, oil, potholes, speed bumps and people on crossings.
//
// Everything is a pure function of (track, seed, level, race time): where each thing is placed comes from a
// seeded generator and where a moving thing is now is s0 + speed * time. Every player in an online race is
// given the same seed by the server, so they all see the same traffic in the same place without any of it
// being sent over the network. Only "this cone was knocked over" travels as a race event.
//
// Drawing is a handful of instanced meshes (one per shape), whatever the density.
import * as THREE from '../vendor/three.module.min.js';
import { sitOn, ROAD_Y } from './track.js?v=e2ded48976';

export const LEVELS = ['off', 'light', 'normal', 'heavy'];
const DENSITY = { off: 0, light: 0.55, normal: 1, heavy: 1.6 };
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// merged boxes with per-vertex colour; white parts take the instance colour, dark parts stay dark
function boxes(list) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [w, h, d, x, y, z, color] of list) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z); c.set(color);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
    g.dispose();
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
}
const GLASS = '#1c2733', TYRE = '#111214', LAMP = '#fff6c2', TAIL = '#c2261c';
const wheels = (hw, zs, r = 0.36) => zs.flatMap((z) => [[0.28, r * 2, r * 2, -hw, r, z, TYRE], [0.28, r * 2, r * 2, hw, r, z, TYRE]]);
const SHAPES = { // forward is +z; hl / hw are half length and half width for collisions
  car: { hl: 2.1, hw: 0.95, geo: () => boxes([[1.9, 0.62, 4.2, 0, 0.67, 0, '#fff'], [1.7, 0.56, 2.1, 0, 1.24, -0.25, GLASS], [1.74, 0.08, 2.14, 0, 1.55, -0.25, '#fff'], [0.5, 0.16, 0.06, -0.6, 0.72, 2.1, LAMP], [0.5, 0.16, 0.06, 0.6, 0.72, 2.1, LAMP], [0.5, 0.14, 0.06, -0.6, 0.76, -2.1, TAIL], [0.5, 0.14, 0.06, 0.6, 0.76, -2.1, TAIL], ...wheels(0.86, [1.3, -1.3])]) },
  bus: { hl: 5.3, hw: 1.3, geo: () => boxes([[2.6, 2.5, 10.6, 0, 1.75, 0, '#fff'], [2.64, 0.85, 9.6, 0, 2.15, -0.1, GLASS], [2.3, 0.9, 0.08, 0, 2.1, 5.3, GLASS], [2.62, 0.3, 10.62, 0, 0.72, 0, '#30343c'], [0.5, 0.2, 0.06, -0.85, 0.95, 5.31, LAMP], [0.5, 0.2, 0.06, 0.85, 0.95, 5.31, LAMP], [0.4, 0.3, 0.06, -0.9, 1.0, -5.31, TAIL], [0.4, 0.3, 0.06, 0.9, 1.0, -5.31, TAIL], ...wheels(1.2, [3.4, -3.2], 0.5)]) },
  truck: { hl: 3.5, hw: 1.2, geo: () => boxes([[2.3, 2.5, 4.6, 0, 1.85, -1.1, '#fff'], [2.1, 1.7, 1.9, 0, 1.35, 2.5, '#d9dde2'], [1.9, 0.7, 0.08, 0, 1.75, 3.46, GLASS], [0.4, 0.18, 0.06, -0.75, 0.8, 3.46, LAMP], [0.4, 0.18, 0.06, 0.75, 0.8, 3.46, LAMP], [2.3, 0.12, 0.5, 0, 0.5, -3.5, '#8b9098'], ...wheels(1.08, [2.4, -2.2], 0.45)]) },
  ped: { hl: 0.6, hw: 0.6, geo: () => boxes([[0.5, 0.75, 0.32, 0, 1.2, 0, '#fff'], [0.3, 0.3, 0.3, 0, 1.75, 0, '#e2b48c'], [0.2, 0.8, 0.24, -0.13, 0.4, 0, '#2b3140'], [0.2, 0.8, 0.24, 0.13, 0.4, 0, '#2b3140']]) },
  barrier: { hl: 0.4, hw: 1.15, geo: () => boxes([[2.3, 0.9, 0.55, 0, 0.45, 0, '#fff'], [2.34, 0.2, 0.59, 0, 0.62, 0, '#f4f1ea'], [2.5, 0.14, 0.8, 0, 0.07, 0, '#3a3d44']]) },
  bump: { hl: 0.5, hw: 1, geo: () => boxes([[2, 0.13, 0.8, 0, 0.065, 0, '#fff'], [0.3, 0.14, 0.82, -0.5, 0.066, 0, '#1b1c20'], [0.3, 0.14, 0.82, 0.5, 0.066, 0, '#1b1c20']]) },
};
const PAINT = ['#d94a3d', '#2f6fd0', '#f0f0ee', '#22252b', '#8a9199', '#e6b422', '#2f9e68', '#c9612a', '#6b4fc4'];
const SHIRT = ['#e2574c', '#3fb6c9', '#f2b33d', '#7d5fd0', '#f0f0ee', '#2f9e68'];

export function makeTraffic({ scene, track, seed = 1, level = 'normal', groundY }) {
  const gy = groundY || (() => 0);
  const dens = DENSITY[level] ?? 1, L = track.L, R = rng((seed >>> 0) ^ 0x9e3779b9), km = L / 1000;
  const list = [], wrapD = (d) => track.wrap(d + L / 2) - L / 2, P = {};
  if (!dens) return { level, list, update() {}, collide() {}, plan: (k, o) => { o.lat = null; o.slow = 99; return o; }, knock() {}, dispose() {} };
  const kapAt = (s) => Math.abs(track.at(s, 0, P).k), wAt = (s) => track.at(s, 0, P).w;

  // ---------- where things may go ----------
  const keep = []; // [s, radius] zones nothing static may sit in: the grid, crate rows, boost pads
  keep.push([L - 20, 45], [40, 55]); for (const s of track.rowS) keep.push([s, 16]); for (const p of track.pads) keep.push([p.s, 16]);
  const clear = (s, r) => keep.every(([a, b]) => Math.abs(wrapD(s - a)) > b + r);
  let id = 0; const at0 = {}, add = (o) => { o.id = id++; o.s = o.s0 = track.wrap(o.s0); o.vs = o.vs || 0; o.vl = 0; if (!o.vs && track.inOpen) { track.at(o.s0, o.lat || 0, at0); if (track.inOpen(at0.x, at0.z)) return o; } list.push(o); return o; }; // nothing is parked or laid in an open zone

  // Fairness rule: the middle of the road (|lat| < 1.9 m) never holds anything solid. Moving traffic keeps to its lane
  // either side of it (laneOf), and parked vehicles, cones and barriers stay outside the traffic lanes, against the
  // border. So there is always a way through; what sits in the middle is only what can be driven over or timed
  // (puddles, oil, potholes, speed bumps, people crossing).
  const laneOf = (hw, w) => Math.min(Math.max(hw + 1.9, w * 0.45), w + 0.5 - hw);
  // ---------- static obstacles, spread evenly round the lap ----------
  const KINDS = [['parked', 2.2], ['truck', 0.8], ['cones', 1.3], ['barrier', 0.7], ['puddle', 1.0], ['oil', 0.6], ['bump', 0.5], ['hole', 0.9], ['ped', 0.7]], total = KINDS.reduce((a, k) => a + k[1], 0);
  const N = Math.round(km * total * dens);
  for (let i = 0; i < N; i++) {
    let r = R() * total, kind = 'cones'; for (const [k, wgt] of KINDS) { r -= wgt; if (r <= 0) { kind = k; break; } }
    let s = ((i + 0.15 + 0.7 * R()) / N) * L, ok = false;
    for (let tries = 0; tries < 4 && !ok; tries++) { ok = clear(s, 10) && (kind === 'puddle' || kind === 'oil' || kind === 'hole' ? kapAt(s) < 0.05 : kapAt(s) < 0.022 && kapAt(s - 18) < 0.03); if (!ok) s += 17; }
    if (!ok) continue;
    const w = wAt(s), side = R() < 0.62 ? 1 : -1, u = R(), u2 = R();
    if ((kind === 'parked' && w < 6.2) || (kind === 'truck' && w < 6.6)) kind = 'cones';
    keep.push([s, kind === 'ped' ? 22 : 16]);
    if (kind === 'parked') { const n = u < 0.35 ? 2 : 1; for (let j = 0; j < n; j++) add({ type: 'car', kind: 'solid', s0: s + j * 5.4, lat: side * (w - 0.6), ...dim('car'), flip: side < 0, color: PAINT[(u2 * 97 + j * 3 | 0) % PAINT.length] }); }
    else if (kind === 'truck') add({ type: 'truck', kind: 'solid', s0: s, lat: side * (w - 0.75), ...dim('truck'), flip: side < 0, color: ['#f0f0ee', '#e6b422', '#7fa66a'][u2 * 3 | 0] });
    else if (kind === 'cones') { const inner = laneOf(1.3, w) + 1.8, taper = Math.floor((w - 0.3 - inner) / 0.85) + 1, n = 3 + (u * 3 | 0); for (let j = 0; j < n; j++) add({ type: 'cone', kind: 'cone', s0: s + j * 2.4, lat: side * (w - 0.3 - (taper > 1 ? Math.min(j, taper - 1) * 0.85 : 0)), hl: 0.45, hw: 0.45 }); }
    else if (kind === 'barrier') { const n = u < 0.6 ? 2 : 1; for (let j = 0; j < n; j++) add({ type: 'barrier', kind: 'solid', s0: s + j * 14, lat: (j ? -side : side) * (w - 0.9), ...dim('barrier'), color: j % 2 ? '#f4f1ea' : '#f08a24' }); }
    else if (kind === 'puddle' || kind === 'oil') { const oil = kind === 'oil', drv = w - 1.05, r2 = Math.min(oil ? 1.5 + u * 0.5 : 1.9 + u * 0.9, Math.max(0.9, drv * 0.5)); add({ type: 'slick', kind: 'slick', oil, s0: s, lat: side * (drv - r2 * 0.7), /* against one border, at most half the road: there is always a dry way past */ hl: r2, hw: r2, r: r2, color: oil ? '#1a1420' : '#4f86b8' }); }
    else if (kind === 'bump') add({ type: 'bump', kind: 'bump', s0: s, lat: side * w * 0.45, hl: 0.5, hw: w * 0.55, color: '#f2c12e' }); // from one border to just past the middle
    else if (kind === 'hole') { const n = u < 0.4 ? 2 : 1; for (let j = 0; j < n; j++) add({ type: 'hole', kind: 'hole', s0: s + j * 3.2, lat: (u2 * 2 - 1) * (w - 2) + j * 1.6 * (u2 < 0.5 ? 1 : -1), hl: 0.9, hw: 0.9, r: 0.9, color: '#0d0e11' }); }
    else if (kind === 'ped') { const n = u < 0.45 ? 2 : 1; for (let j = 0; j < n; j++) add({ type: 'ped', kind: 'ped', s0: s + j * 1.3, lat: 0, ...dim('ped'), span: w + 1.6, speed: 1.35 + 0.5 * R(), phase: R() * 40 + j * 0.9, color: SHIRT[R() * SHIRT.length | 0] }); }
  }
  function dim(t) { return { hl: SHAPES[t].hl, hw: SHAPES[t].hw }; }

  // ---------- moving traffic: one platoon with the racers, one against them ----------
  // Everything in a lane moves at that lane's speed, so vehicles never run into each other; karts (35 m/s) pass them all.
  const lanes = [{ dir: 1, speed: 10.5 + R() * 3, n: Math.round(km * 2.1 * dens), from: 70, to: L - 80 }, { dir: -1, speed: 8 + R() * 2.5, n: Math.round(km * 1.2 * dens), from: 280, to: L - 30 }];
  for (const ln of lanes) {
    const span = ln.to - ln.from; if (span < 60 || !ln.n) continue; const slot = span / ln.n;
    for (let i = 0; i < ln.n; i++) {
      const bus = R() < 0.2 && slot > 30, type = bus ? 'bus' : 'car', s0 = ln.from + (i + 0.2 + 0.6 * R()) * slot;
      add({ type, kind: 'solid', mover: true, s0, vs: ln.dir * ln.speed, dir: ln.dir, lat: 0, ...dim(type), flip: ln.dir < 0, color: bus ? ['#2f6fd0', '#f0f0ee', '#2f9e68'][R() * 3 | 0] : PAINT[R() * PAINT.length | 0] });
    }
  }
  // lane position for a mover: right-hand traffic, squeezed towards the middle where the road narrows
  const laneLat = (o, w) => o.dir * laneOf(o.hw, w);

  // ---------- meshes ----------
  const group = new THREE.Group(); scene.add(group);
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true }), flatMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), coneMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const disc = new THREE.CircleGeometry(1, 16); disc.rotateX(-Math.PI / 2);
  const coneGeo = new THREE.ConeGeometry(0.42, 1.0, 9); coneGeo.translate(0, 0.5, 0);
  const GEO = { car: null, bus: null, truck: null, ped: null, barrier: null, bump: null, cone: coneGeo, slick: disc, hole: disc };
  const byMesh = new Map(), d = new THREE.Object3D(), col = new THREE.Color(), meshes = [];
  for (const o of list) { const key = o.type === 'hole' ? 'slick' : o.type; let a = byMesh.get(key); if (!a) byMesh.set(key, a = []); o.ix = a.length; o.mk = key; a.push(o); }
  for (const [key, a] of byMesh) {
    const geo = GEO[key] || (GEO[key] = SHAPES[key].geo()), mat = key === 'slick' ? flatMat : key === 'cone' ? coneMat : solidMat;
    const im = new THREE.InstancedMesh(geo, mat, a.length); im.frustumCulled = false; im.userData.kart = true; if (key === 'slick') im.renderOrder = -0.5;
    a.forEach((o) => { o.mesh = im; im.setColorAt(o.ix, col.set(key === 'cone' ? '#ff6a13' : o.color || '#ffffff')); });
    group.add(im); meshes.push(im);
  }
  function place(o, t) {
    const w = track.at(o.s, 0, P).w; if (o.mover) o.lat = laneLat(o, w);
    const q = track.at(o.s, o.lat, P); o.x = q.x; o.z = q.z;
    const yaw = q.h + (o.flip ? Math.PI : 0) + (o.kind === 'ped' ? (o.vl >= 0 ? -1 : 1) * Math.PI / 2 : 0), flatType = o.type === 'slick' || o.type === 'hole';
    if (o.kind === 'ped' || o.type === 'cone') { d.rotation.order = 'YXZ'; d.position.set(q.x, gy(q.x, q.z) + ROAD_Y + (o.kind === 'ped' ? Math.abs(Math.sin(t * 7 + o.phase)) * 0.07 : 0), q.z); d.rotation.set(o.down ? 1.45 : 0, yaw, 0); }
    else sitOn(d, gy, q.x, q.z, yaw, flatType ? o.r : (o.hl || 1), flatType ? o.r : (o.hw || 1), flatType ? 0.06 : 0);
    o.y = d.position.y;
    if (o.type === 'slick' || o.type === 'hole') d.scale.set(o.r, 1, o.r * (o.type === 'hole' ? 0.8 : 1.25)); else if (o.type === 'bump') d.scale.set(o.hw, 1, 1); else d.scale.set(1, 1, 1);
    d.updateMatrix(); o.mesh.setMatrixAt(o.ix, d.matrix);
  }
  for (const o of list) place(o, 0);
  for (const m of meshes) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  const live = list.filter((o) => o.mover || o.kind === 'ped'), liveMeshes = [...new Set(live.map((o) => o.mesh))];

  // t is race time in seconds (0 until the green light), the same on every client
  function update(t) {
    for (const o of live) {
      if (o.mover) o.s = track.wrap(o.s0 + o.vs * t);
      else { // a person walks across, waits 3 s on the far kerb, walks back
        const leg = (o.span * 2) / o.speed, cyc = (leg + 3) * 2, u = (t + o.phase) % cyc;
        if (u < leg) { o.lat = -o.span + u * o.speed; o.vl = o.speed; } else if (u < leg + 3) { o.lat = o.span; o.vl = 0; } else if (u < leg * 2 + 3) { o.lat = o.span - (u - leg - 3) * o.speed; o.vl = -o.speed; } else { o.lat = -o.span; o.vl = 0; }
      }
      place(o, t);
    }
    for (const m of liveMeshes) m.instanceMatrix.needsUpdate = true;
  }

  // ---------- collisions: cb(obstacle, ds, dl) for everything the kart is touching ----------
  function collide(k, cb) {
    for (const o of list) {
      const ds = wrapD(o.s - k.s); if (ds > 8 || ds < -8) continue; const dl = k.lat - o.lat, ads = Math.abs(ds), adl = Math.abs(dl);
      if (o.kind === 'solid') { if (ads < o.hl + 0.95 && adl < o.hw + 0.8) cb(o, ds, dl); }
      else if (o.kind === 'cone') { if (!o.down && ads < 0.9 && adl < 0.9) cb(o, ds, dl); }
      else if (o.kind === 'bump') { if (ads < 0.7) cb(o, ds, dl); }
      else if (o.kind === 'ped') { if (ds * ds + dl * dl < 1.7) cb(o, ds, dl); }
      else if (ds * ds + dl * dl < (o.r + 0.35) ** 2) cb(o, ds, dl);
    }
  }

  // ---------- AI: which lateral position is clear ahead, and how slow must I go if none is ----------
  const iv = [];
  function plan(k, out) {
    out.lat = null; out.slow = 99; iv.length = 0; const W = Math.max(0.5, k.w - 1.3); let nearT = 9, nearVs = 0;
    for (const o of list) {
      if (o.kind === 'bump' || o.down) continue;
      const ds = wrapD(o.s - k.s); if (ds < -1.5 || ds > 120) continue;
      const closing = Math.max(1, k.v - o.vs), reach = Math.max(0, ds - o.hl - 1) / closing; if (reach > 2.6 && ds > o.hl + 9) continue;
      const m = o.kind === 'solid' ? 1.35 : o.kind === 'ped' ? 1.2 : 0.9; let lo = o.lat - o.hw - m, hi = o.lat + o.hw + m;
      if (o.kind === 'ped' && o.vl) { const fut = o.lat + o.vl * Math.min(reach, 2); lo = Math.min(lo, fut - o.hw - m); hi = Math.max(hi, fut + o.hw + m); }
      if (hi < -W || lo > W) continue; iv.push([lo, hi]); if (reach < nearT) { nearT = reach; nearVs = o.vs; }
    }
    if (!iv.length) return out;
    iv.sort((a, b) => a[0] - b[0]); let best = null, bd = 1e9, cur = -W, move = 0;
    const tryGap = (lo, hi) => { if (hi - lo < 0.5) return; const tgt = hi - lo < 1.2 ? (lo + hi) / 2 : Math.max(lo + 0.5, Math.min(hi - 0.5, k.lat)), dd = Math.abs(tgt - k.lat) + (hi - lo < 1.6 ? 3.5 : 0); if (dd < bd) { bd = dd; best = tgt; move = Math.abs(tgt - k.lat); } }; // a squeeze past is a last resort
    for (const [lo, hi] of iv) { if (lo > cur) tryGap(cur, lo); cur = Math.max(cur, hi); } if (cur < W) tryGap(cur, W);
    if (best == null) { out.lat = k.lat; out.slow = Math.max(3, nearVs > 0 ? nearVs - 1 : 3); return out; }
    out.lat = best; if (move > 0.6 + nearT * 5.5) out.slow = Math.max(5, nearVs > 0 ? nearVs : 5); // cannot get across in time: ease off
    return out;
  }

  function knock(idn) { const o = list[idn]; if (!o || o.kind !== 'cone' || o.down) return null; o.down = true; place(o, 0); o.mesh.instanceMatrix.needsUpdate = true; return o; }
  function dispose() { scene.remove(group); for (const m of meshes) m.dispose(); for (const k in GEO) if (GEO[k]) GEO[k].dispose(); solidMat.dispose(); flatMat.dispose(); coneMat.dispose(); }
  return { level, list, update, collide, plan, knock, dispose, counts: () => list.reduce((a, o) => { a[o.mover ? (o.dir > 0 ? o.type + '_with' : o.type + '_oncoming') : o.type] = (a[o.mover ? (o.dir > 0 ? o.type + '_with' : o.type + '_oncoming') : o.type] || 0) + 1; return a; }, {}) };
}
