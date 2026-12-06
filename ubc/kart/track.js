// Runtime circuit: a centreline + half-widths from kart/tracks.json give the (s, lat) track coordinates
// everything else (walls, AI, items, traffic, lap counting) is built on. Nothing is painted on the ground:
// the campus keeps its own road surface and markings, and the course is shown only by its borders
// (low chevron barriers along both edges, arrow boards on the outside of corners, the start gantry).
// Everything stands on the real ground: makeTrack takes groundY(x, z) and the sim stays 2D on top of it.
import * as THREE from '../vendor/three.module.min.js';

const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
let TEX = null;
// how far above the surveyed ground the road surface is drawn (roads are draped a few cm over the terrain)
export const ROAD_Y = 0.09;
// stand an Object3D on sloping ground: height from the middle, pitch and roll from the ground under its ends
export function sitOn(d, gy, x, z, yaw, hl, hw, lift = 0) {
  const s = Math.sin(yaw), c = Math.cos(yaw), f = gy(x + s * hl, z + c * hl), b = gy(x - s * hl, z - c * hl), l = gy(x + c * hw, z - s * hw), r = gy(x - c * hw, z + s * hw);
  d.rotation.order = 'YXZ'; d.position.set(x, (f + b + l + r) / 4 + ROAD_Y + lift, z); d.rotation.set(-Math.atan2(f - b, hl * 2), yaw, Math.atan2(l - r, hw * 2)); return d;
}
function textures() {
  if (TEX) return TEX;
  TEX = {
    road: tex(128, 256, (g, w, h) => { g.fillStyle = '#4b4f55'; g.fillRect(0, 0, w, h); let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 2600; i++) { const v = 60 + rnd() * 50 | 0; g.fillStyle = `rgba(${v},${v + 2},${v + 6},.5)`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } g.fillStyle = 'rgba(30,32,36,.25)'; g.fillRect(w * 0.27, 0, w * 0.12, h); g.fillRect(w * 0.61, 0, w * 0.12, h); g.fillStyle = '#e9e6dc'; g.fillRect(5, 0, 3, h); g.fillRect(w - 8, 0, 3, h); g.fillStyle = 'rgba(233,230,220,.8)'; g.fillRect(w / 2 - 1, 0, 2, h * 0.4); }),
    arrow: tex(128, 64, (g, w, h) => { g.fillStyle = '#16181d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffd23d'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6); g.fillStyle = '#ffd23d'; for (const x of [12, 46, 80]) { g.beginPath(); g.moveTo(x, 12); g.lineTo(x + 16, 12); g.lineTo(x + 34, 32); g.lineTo(x + 16, 52); g.lineTo(x, 52); g.lineTo(x + 18, 32); g.fill(); } }),
    wall: tex(128, 32, (g, w, h) => { g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, 5); g.fillStyle = '#c9c6bd'; g.fillRect(0, h - 4, w, 4); g.fillStyle = '#1d2026'; g.beginPath(); g.moveTo(20, 8); g.lineTo(52, 8); g.lineTo(68, 16); g.lineTo(52, 24); g.lineTo(20, 24); g.lineTo(36, 16); g.fill(); g.beginPath(); g.moveTo(84, 8); g.lineTo(116, 8); g.lineTo(132, 16); g.lineTo(116, 24); g.lineTo(84, 24); g.lineTo(100, 16); g.fill(); }),
    check: tex(64, 32, (g) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) & 1 ? '#111' : '#fff'; g.fillRect(x * 16, y * 16, 16, 16); } }),
    pad: tex(64, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ff9d1f'); gr.addColorStop(1, '#ff4d6d'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff7d6'; g.lineWidth = 7; g.lineJoin = 'round'; for (const y of [8, 40]) { g.beginPath(); g.moveTo(10, y); g.lineTo(32, y + 18); g.lineTo(54, y); g.stroke(); } }),
    crate: tex(64, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#39d9ff'); gr.addColorStop(0.5, '#b678ff'); gr.addColorStop(1, '#ffcf4a'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 5; g.strokeRect(3, 3, w - 6, h - 6); g.fillStyle = '#fff'; g.font = '900 40px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('★', w / 2, h / 2 + 2); }),
  };
  return TEX;
}

export function makeTrack(def, scene, gy = () => 0) {
  const n = def.w.length, px = new Float32Array(n), pz = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n), kap = new Float32Array(n), w = Float32Array.from(def.w);
  for (let i = 0; i < n; i++) { px[i] = def.pts[i * 2]; pz[i] = def.pts[i * 2 + 1]; }
  let L = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; L += Math.hypot(px[j] - px[i], pz[j] - pz[i]); }
  const ds = L / n;
  for (let i = 0; i < n; i++) { const a = (i - 1 + n) % n, b = (i + 1) % n; const dx = px[b] - px[a], dz = pz[b] - pz[a], l = Math.hypot(dx, dz) || 1; tx[i] = dx / l; tz[i] = dz / l; }
  for (let i = 0; i < n; i++) { const a = (i - 2 + n) % n, b = (i + 2) % n; let d = Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]); d = Math.atan2(Math.sin(d), Math.cos(d)); kap[i] = d / (4 * ds); }
  // right-hand normal for a kart facing along the tangent
  const nxOf = (i) => -tz[i], nzOf = (i) => tx[i];
  const wrap = (s) => ((s % L) + L) % L;

  // coarse grid for "where on the track is this world point"
  const G = 32, grid = new Map(), gk = (x, z) => Math.floor(x / G) * 65537 + Math.floor(z / G);
  for (let i = 0; i < n; i++) { const k = gk(px[i], pz[i]); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); }

  function project(i, x, z) { // onto segment i -> i+1
    const j = (i + 1) % n, dx = px[j] - px[i], dz = pz[j] - pz[i], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - px[i]) * dx + (z - pz[i]) * dz) / l2)), qx = x - (px[i] + dx * t), qz = z - (pz[i] + dz * t);
    return [qx * qx + qz * qz, t, qx, qz];
  }
  const out = { i: 0, s: 0, lat: 0, w: 8 };
  function locate(x, z, hint, span = 14, o = out) {
    let bi = hint, bd = 1e12, bt = 0, bqx = 0, bqz = 0;
    for (let k = -span; k <= span; k++) { const i = ((hint + k) % n + n) % n, r = project(i, x, z); if (r[0] < bd) { bd = r[0]; bi = i; bt = r[1]; bqx = r[2]; bqz = r[3]; } }
    const j = (bi + 1) % n, nx = -(tz[bi] + (tz[j] - tz[bi]) * bt), nz = tx[bi] + (tx[j] - tx[bi]) * bt;
    o.i = bi; o.s = (bi + bt) * ds; o.lat = bqx * nx + bqz * nz >= 0 ? Math.sqrt(bd) : -Math.sqrt(bd); o.w = w[bi] + (w[j] - w[bi]) * bt; return o;
  }
  function nearestIndex(x, z) {
    let best = -1, bd = 1e12; const cx = Math.floor(x / G), cz = Math.floor(z / G);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get((cx + a) * 65537 + cz + b) || []) { const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  }
  const P = { x: 0, z: 0, h: 0, w: 8, k: 0 };
  function at(s, lat = 0, o = P) {
    s = wrap(s); const f = s / ds, i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    const ax = tx[i] + (tx[j] - tx[i]) * t, az = tz[i] + (tz[j] - tz[i]) * t;
    o.x = px[i] + (px[j] - px[i]) * t - az * lat; o.z = pz[i] + (pz[j] - pz[i]) * t + ax * lat; o.h = Math.atan2(ax, az); o.w = w[i] + (w[j] - w[i]) * t; o.k = kap[i] + (kap[j] - kap[i]) * t; return o;
  }

  // ---------- meshes ----------
  const T = textures(), group = new THREE.Group(); scene.add(group);
  // a small painted patch (start line, boost pad) laid over the ground in 1 m cells so it follows the slope
  function decal(cx, cz, h, wid, len, map) {
    const nu = Math.max(1, Math.round(wid)), nv = Math.max(1, Math.round(len)), pos = [], uv = [], idx = [], s = Math.sin(h), c = Math.cos(h);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, a = (u - 0.5) * wid, b = (v - 0.5) * len, x = cx - c * a + s * b, z = cz + s * a + c * b; pos.push(x, gy(x, z) + ROAD_Y + 0.05, z); uv.push(u, 1 - v); } // v = 1 at the near end: the texture's "down" is the direction of travel
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * (nu + 1) + i; idx.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); m.renderOrder = 1; m.frustumCulled = false; group.add(m); return m;
  }
  // borders: a low chevron barrier along each edge, tinted with the track colour. On the inside of a tight corner it
  // is pulled in so the strip does not fold over itself.
  // border offsets: on the inside of a bend tighter than the road is wide the border is pulled in so it cannot fold over itself, then eased along the road so it runs as one clean curve
  const EDGE = 0.7, edgeOff = [1, -1].map((sd) => { let o = new Float32Array(n); for (let k = 0; k < n; k++) { let c = 0; for (let j = -3; j <= 3; j++) { const q = kap[(k + j + n) % n]; if (Math.sign(q) === -sd) c = Math.max(c, Math.abs(q)); } o[k] = c > 0 ? Math.min(w[k] + EDGE, Math.max(1.6, 1 / c - 0.8)) : w[k] + EDGE; }
    for (let it = 0; it < 8; it++) { const p = o.slice(); for (let k = 0; k < n; k++) o[k] = Math.min(p[k], (p[(k - 1 + n) % n] + p[k] * 2 + p[(k + 1) % n]) / 4); } return o; });
  const edgeAt = (k, sd) => sd * edgeOff[sd > 0 ? 0 : 1][k];
  // the course itself: one asphalt surface from border to border, laid over whatever the map has there (pavers, grass, verge)
  { const NU = 6, pos = [], uv = [], idx = []; let v = 0;
    for (let i = 0; i <= n; i++) { const k = i % n, a = edgeAt(k, -1), b = edgeAt(k, 1); for (let j = 0; j <= NU; j++) { const u = j / NU, o = a + (b - a) * u, x = px[k] + nxOf(k) * o, z = pz[k] + nzOf(k) * o; pos.push(x, gy(x, z) + ROAD_Y - 0.03, z); uv.push(u, v); } v += ds / 12;
      if (i < n) for (let j = 0; j < NU; j++) { const q = i * (NU + 1) + j; idx.push(q, q + NU + 1, q + 1, q + 1, q + NU + 1, q + NU + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: T.road, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; m.frustumCulled = false; m.renderOrder = -1; group.add(m); }
  const wallMat = new THREE.MeshBasicMaterial({ map: T.wall, side: THREE.DoubleSide, color: new THREE.Color(def.theme).lerp(new THREE.Color('#ffffff'), 0.55) });
  for (const sd of [-1, 1]) {
    const pos = [], uv = [], nor = [], idx = [], H = 0.8;
    for (let i = 0; i <= n; i++) { const k = i % n, o = edgeAt(k, sd), x = px[k] + nxOf(k) * o, z = pz[k] + nzOf(k) * o; const y = gy(x, z); pos.push(x, y - 0.5, z, x, y + H, z); uv.push(i * ds / 5 * sd, -0.4, i * ds / 5 * sd, 1); nor.push(-nxOf(k) * sd, 0.3, -nzOf(k) * sd, -nxOf(k) * sd, 0.3, -nzOf(k) * sd); if (i < n) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, wallMat); m.frustumCulled = false; group.add(m);
  }
  // arrow boards on the outside of every real corner, facing the racers coming into it (one instanced mesh)
  { const spots = []; let lastI = -99;
    for (let i = 0; i < n; i++) { const a = Math.abs(kap[i]); if (a < 0.03 || a < Math.abs(kap[(i - 1 + n) % n]) || a < Math.abs(kap[(i + 1) % n]) || i - lastI < 8) continue; lastI = i; const left = kap[i] > 0, side = left ? 1 : -1; // a left turn has its outside on the right (lat +)
      for (const d of [-3, 0, 3]) { const k = ((i + d) % n + n) % n, o = (w[k] + EDGE + 0.5) * side, b = ((k - 6) % n + n) % n; spots.push([px[k] + nxOf(k) * o, pz[k] + nzOf(k) * o, Math.atan2(tx[b], tz[b]), left ? -1 : 1]); } }
    if (spots.length) { const g = new THREE.PlaneGeometry(2.6, 1.3), im = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: T.arrow, side: THREE.DoubleSide }), spots.length), d = new THREE.Object3D(); im.userData.kart = true;
      spots.forEach(([x, z, h, dir], j) => { d.position.set(x, gy(x, z) + 1.75, z); d.rotation.set(0, h + Math.PI, 0); d.scale.set(dir > 0 ? 1 : -1, 1, 1); d.updateMatrix(); im.setMatrixAt(j, d.matrix); }); im.frustumCulled = false; group.add(im); } }
  // start line + gantry
  { const p = at(0), ck = T.check.clone(); ck.repeat.set(p.w / 1.2, 1); ck.needsUpdate = true; decal(p.x, p.z, p.h, p.w * 2, 1.2, ck);
    const gl = at(0, -(p.w + 1.4), {}), gr = at(0, p.w + 1.4, {}), gy0 = Math.max(gy(gl.x, gl.z), gy(gr.x, gr.z), gy(p.x, p.z));
    const gan = new THREE.Group(); gan.position.set(p.x, gy0, p.z); gan.rotation.y = p.h; const pm = new THREE.MeshLambertMaterial({ color: '#2a2e36' });
    for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 11, 0.5), pm); post.position.set((p.w + 1.4) * s, 1.5, 0); gan.add(post); }
    const banner = tex(512, 64, (g, W, H) => { g.fillStyle = def.theme; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(0,0,0,.25)'; for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 16, 8), g.fillRect(x + 16, H - 8, 16, 8); g.fillStyle = '#fff'; g.font = '900 34px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(def.name.toUpperCase(), W / 2, H / 2 + 2); });
    banner.wrapS = THREE.ClampToEdgeWrapping; const beam = new THREE.Mesh(new THREE.BoxGeometry(p.w * 2 + 3.4, 1.5, 0.4), [pm, pm, pm, pm, new THREE.MeshBasicMaterial({ map: banner }), new THREE.MeshBasicMaterial({ map: banner })]); beam.position.y = 6.6; gan.add(beam); group.add(gan); }

  // ---------- item crates ----------
  const crates = [], crateGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5), crateMat = new THREE.MeshBasicMaterial({ map: T.crate, transparent: true, opacity: 0.9 });
  const rows = Math.max(3, Math.round(L / 420));
  const rowS = []; for (let r = 0; r < rows; r++) rowS.push(wrap(130 + (r * L) / rows));
  const crateMat2 = new THREE.MeshBasicMaterial({ map: T.crate, transparent: true, opacity: 0.95, color: '#ffe08a' });
  for (const [ri, s] of rowS.entries()) { const p = at(s), m = p.w > 7 ? 5 : 4; for (let k = 0; k < m; k++) { const lat = ((k / (m - 1)) * 2 - 1) * (p.w - 1.8), q = at(s, lat, {}); const dbl = k === ri % m || (ri % 2 === 0 && k === (ri + 2) % m), y0 = gy(q.x, q.z); let mesh = new THREE.Mesh(crateGeo, dbl ? crateMat2 : crateMat);
      if (dbl) { const top = new THREE.Mesh(crateGeo, crateMat2); top.position.y = 1.7; top.rotation.y = 0.6; top.scale.setScalar(0.85); const g2 = new THREE.Group(); g2.add(mesh, top); mesh = g2; }
      mesh.position.set(q.x, y0 + 1.25, q.z); if (!dbl) mesh.rotation.set(0.6, k, 0.3); group.add(mesh); crates.push({ x: q.x, z: q.z, y0, dbl, s, mesh, off: 0, ph: k * 1.3 + s }); } }

  // ---------- boost pads: on the straightest stretch between crate rows ----------
  const pads = [], padGeo = new THREE.PlaneGeometry(3.6, 7), padMats = [];
  for (let r = 0; r < rows; r++) {
    const a = rowS[r] + 60, span = L / rows - 120; let best = -1, bk = 1e9;
    for (let s = a; s < a + span; s += 9) { let k = 0; for (let q = -24; q <= 36; q += 12) k = Math.max(k, Math.abs(at(s + q).k)); if (k < bk) { bk = k; best = s; } }
    if (best < 0 || bk > 0.012) continue;
    const p = at(best), lat = (r % 2 ? 1 : -1) * Math.min(3.2, p.w - 2.6), q = at(best, lat, {});
    const pm2 = T.pad.clone(); pm2.needsUpdate = true; padMats.push(decal(q.x, q.z, q.h, 3.6, 7, pm2).material);
    pads.push({ s: wrap(best), lat, x: q.x, z: q.z });
  }

  // ---------- clear street furniture and trees out of the racing surface ----------
  const hidden = [], cleared = [], M = new THREE.Matrix4(), V = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0), loc = {};
  scene.traverse((o) => {
    if (!o.isInstancedMesh || o.userData.kart) return; let touched = false;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox, slim = Math.max(Math.abs(bb.min.x), bb.max.x, Math.abs(bb.min.z), bb.max.z) < 1.8; // posts, signs and street lights: they may stay beside the border
    if (o.geometry.boundingBox.max.y < 0.45) return; // flat things (painted markings, crossings) stay exactly as the campus has them
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M); V.setFromMatrixPosition(M); const k = nearestIndex(V.x, V.z); if (k < 0) continue; locate(V.x, V.z, k, 6, loc); if (Math.abs(loc.lat) < (slim ? loc.w - 0.2 : loc.w + 2.2)) { if (o.geometry.boundingBox.max.y > 5 && Math.abs(loc.lat) < loc.w - 1.05) cleared.push([Math.round(V.x * 10) / 10, Math.round(V.z * 10) / 10, Math.round(loc.lat * 10) / 10]); hidden.push([o, i, M.clone()]); o.setMatrixAt(i, zero); touched = true; } }
    if (touched) o.instanceMatrix.needsUpdate = true;
  });

  function update(dt, t) {
    for (const c of crates) { if (c.off > 0) { c.off -= dt; c.mesh.visible = false; if (c.off <= 0) { c.mesh.visible = true; c.mesh.scale.setScalar(0.01); } } else { const sc = c.mesh.scale.x; if (sc < 1) c.mesh.scale.setScalar(Math.min(1, sc + dt * 4)); c.mesh.rotation.y += dt * 1.6; if (!c.dbl) c.mesh.rotation.x += dt * 0.9; c.mesh.position.y = c.y0 + 1.3 + Math.sin(t * 2.4 + c.ph) * 0.18; } }
    for (const m of padMats) m.map.offset.y = (t * 1.6) % 1;
  }
  function dispose() {
    const seen = new Set(); for (const [o, i, m] of hidden) { o.setMatrixAt(i, m); seen.add(o); } for (const o of seen) o.instanceMatrix.needsUpdate = true;
    scene.remove(group); group.traverse((o) => { if (o.geometry && o.geometry !== crateGeo && o.geometry !== padGeo) o.geometry.dispose(); });
  }
  // 2D outline for minimaps and track cards
  let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9; for (let i = 0; i < n; i++) { bx0 = Math.min(bx0, px[i]); bx1 = Math.max(bx1, px[i]); bz0 = Math.min(bz0, pz[i]); bz1 = Math.max(bz1, pz[i]); }
  return { def, n, L, ds, px, pz, w, kap, gy, cleared, locate, nearestIndex, at, wrap, crates, pads, rowS, update, dispose, group, box: [bx0, bz0, bx1, bz1] };
}

// outline drawing that needs no scene (track cards use this before a track is built)
export function drawOutline(g, def, W, H, pad = 10, o = {}) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const p = def.pts;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  const sc = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (z1 - z0)), ox = (W - (x1 - x0) * sc) / 2 - x0 * sc, oz = (H - (z1 - z0) * sc) / 2 - z0 * sc;
  const tf = (x, z) => [x * sc + ox, z * sc + oz];
  if (o.map) { g.save(); g.globalAlpha = o.mapAlpha ?? 0.5; const [bx, bz] = o.mapOrigin, ms = o.mapScale; g.drawImage(o.map, (x0 - bx) * ms - (ox + x0 * sc) / sc * ms, (z0 - bz) * ms - (oz + z0 * sc) / sc * ms, W / sc * ms, H / sc * ms, 0, 0, W, H); g.restore(); }
  g.beginPath(); for (let i = 0; i < p.length; i += 2) { const [u, v] = tf(p[i], p[i + 1]); i ? g.lineTo(u, v) : g.moveTo(u, v); } g.closePath();
  g.lineJoin = 'round'; g.strokeStyle = o.edge || 'rgba(10,14,20,.85)'; g.lineWidth = (o.width || 4) + 3; g.stroke(); g.strokeStyle = o.color || '#fff'; g.lineWidth = o.width || 4; g.stroke();
  const [sx, sz] = tf(p[0], p[1]); g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1.5; g.fillRect(sx - 3, sz - 3, 6, 6); g.strokeRect(sx - 3, sz - 3, 6, 6);
  return tf;
}
