// Turns data/campus.json into meshes, collision and a 2D map.
import * as THREE from '../vendor/three.module.min.js';

const CELL = 16;
const ckey = (cx, cz) => (cx + 2048) * 8192 + (cz + 2048);
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function pip(x, z, r) {
  let c = false;
  for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) {
    if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
}
const ringArea = (r) => { let a = 0; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; };
const centroid = (r) => { let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; } return [x / (r.length / 2), z / (r.length / 2)]; };
const toV2 = (r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; };
const bboxOf = (r) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); } return [x0, z0, x1, z1]; };

// ---------- mesh buffers (flat geometry carries world-space UVs in metres) ----------
const buf = () => ({ pos: [], nor: [], uv: [], col: [], idx: [] });
function toMesh(T, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(T.nor, 3));
  if (T.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2));
  g.setIndex(T.idx);
  return new THREE.Mesh(g, mat);
}
// one mesh per ground tile, so off-screen and far-away parts of the campus are never drawn
function splitMesh(T, mat, size = 250) {
  const groups = new Map(), P = T.pos, I = T.idx, hasCol = T.col.length > 0, out = [];
  for (let i = 0; i < I.length; i += 3) {
    const k = Math.floor((P[I[i] * 3] + P[I[i + 1] * 3] + P[I[i + 2] * 3]) / 3 / size) * 4096 + Math.floor((P[I[i] * 3 + 2] + P[I[i + 1] * 3 + 2] + P[I[i + 2] * 3 + 2]) / 3 / size);
    let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(i);
  }
  for (const tris of groups.values()) {
    const t = buf(), remap = new Map();
    for (const i of tris) for (let k = 0; k < 3; k++) {
      const v = I[i + k]; let n = remap.get(v);
      if (n === undefined) { n = t.pos.length / 3; remap.set(v, n); t.pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); t.nor.push(T.nor[v * 3], T.nor[v * 3 + 1], T.nor[v * 3 + 2]); t.uv.push(T.uv[v * 2], T.uv[v * 2 + 1]); if (hasCol) t.col.push(T.col[v * 3], T.col[v * 3 + 1], T.col[v * 3 + 2]); }
      t.idx.push(n);
    }
    const m = toMesh(t, mat); m.geometry.computeBoundingSphere(); out.push(m);
  }
  return out;
}
function addFlat(T, ring, holes, y, col) {
  const tris = THREE.ShapeUtils.triangulateShape(toV2(ring), holes.map(toV2));
  const all = holes.length ? ring.concat(...holes) : ring;
  const base = T.pos.length / 3;
  for (let i = 0; i < all.length; i += 2) { T.pos.push(all[i], y, all[i + 1]); T.nor.push(0, 1, 0); T.col.push(col.r, col.g, col.b); T.uv.push(all[i], all[i + 1]); }
  for (const [a, b, c] of tris) {
    const ux = all[b * 2] - all[a * 2], uz = all[b * 2 + 1] - all[a * 2 + 1], vx = all[c * 2] - all[a * 2], vz = all[c * 2 + 1] - all[a * 2 + 1];
    if (uz * vx - ux * vz >= 0) T.idx.push(base + a, base + b, base + c); else T.idx.push(base + a, base + c, base + b);
  }
}
const UW = 3.4 * 4, VH = 3.6 * 4; // one facade texture tile = 4 bays x 4 floors
function addWalls(T, ring, y0, y1, col, isHole) {
  const flip = (ringArea(ring) > 0) === isHole, k0 = y0 === 0 ? 0.78 : 1; // darker at the ground line
  let u = 0;
  for (let i = 0, n = ring.length; i < n; i += 2) {
    const j = (i + 2) % n, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.02) continue;
    let nx = dz / L, nz = -dx / L; if (flip) { nx = -nx; nz = -nz; }
    const b = T.pos.length / 3;
    T.pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    T.nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    T.uv.push(u / UW, y0 / VH, (u + L) / UW, y0 / VH, (u + L) / UW, y1 / VH, u / UW, y1 / VH);
    T.col.push(col.r * k0, col.g * k0, col.b * k0, col.r * k0, col.g * k0, col.b * k0, col.r, col.g, col.b, col.r, col.g, col.b);
    if (flip) T.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else T.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    u += L;
  }
}
// ---------- terrain: split flat triangles until no edge is longer than maxEdge, then lift every vertex onto the ground ----------
function drape(T, gy, lift = 0, box = [-1e9, -1e9, 1e9, 1e9], tol = 0.12, min2 = 64) {
  const nrm = (x, z) => { const dx = (gy(x + 2, z) - gy(x - 2, z)) / 4, dz = (gy(x, z + 2) - gy(x, z - 2)) / 4, l = Math.hypot(dx, 1, dz); return [-dx / l, 1 / l, -dz / l]; };
  const P = T.pos, U = T.uv, Cc = T.col, hasCol = Cc.length > 0, out = buf();
  // vertex: x, z, u, v, r, g, b, y offset, ground height
  const vert = (i) => { const x = P[i * 3], z = P[i * 3 + 2]; return [x, z, U[i * 2], U[i * 2 + 1], hasCol ? Cc[i * 3] : 1, hasCol ? Cc[i * 3 + 1] : 1, hasCol ? Cc[i * 3 + 2] : 1, P[i * 3 + 1], gy(x, z)]; };
  const mid = (a, b) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2, (a[4] + b[4]) / 2, (a[5] + b[5]) / 2, (a[6] + b[6]) / 2, (a[7] + b[7]) / 2, 0]; m[8] = gy(m[0], m[1]); return m; };
  const emit = (a, b, c) => { const base = out.pos.length / 3; for (const v of [a, b, c]) { out.pos.push(v[0], v[7] + v[8] + lift, v[1]); const n = nrm(v[0], v[1]); out.nor.push(n[0], n[1], n[2]); out.uv.push(v[2], v[3]); if (hasCol) out.col.push(v[4], v[5], v[6]); } out.idx.push(base, base + 1, base + 2); };
  // an edge is split only where the ground between its ends departs from a straight line
  const long = (a, b) => {
    if ((a[0] < box[0] && b[0] < box[0]) || (a[0] > box[2] && b[0] > box[2]) || (a[1] < box[1] && b[1] < box[1]) || (a[1] > box[3] && b[1] > box[3])) return 0; // beyond the survey: flat
    const dx = b[0] - a[0], dz = b[1] - a[1], d2 = dx * dx + dz * dz; if (d2 < min2) return 0; if (d2 > 3600) return 1;
    const n = Math.min(16, Math.max(2, Math.ceil(Math.sqrt(d2) / 4))); for (let q = 1; q < n; q++) { const t = q / n; if (Math.abs(gy(a[0] + dx * t, a[1] + dz * t) - (a[8] + (b[8] - a[8]) * t)) > tol) return 1; }
    return 0;
  };
  const split = (a, b, c, depth) => {
    const ab = long(a, b), bc = long(b, c), ca = long(c, a), k = ab + bc + ca;
    if (!k || depth > 12) return emit(a, b, c);
    const d = depth + 1;
    if (k === 3) { const x = mid(a, b), y = mid(b, c), z = mid(c, a); split(a, x, z, d); split(x, b, y, d); split(z, y, c, d); split(x, y, z, d); }
    else if (k === 1) { if (ab) { const x = mid(a, b); split(a, x, c, d); split(x, b, c, d); } else if (bc) { const x = mid(b, c); split(a, b, x, d); split(a, x, c, d); } else { const x = mid(c, a); split(a, b, x, d); split(x, b, c, d); } }
    else if (!ab) { const y = mid(b, c), z = mid(c, a); split(z, y, c, d); split(a, b, y, d); split(a, y, z, d); }
    else if (!bc) { const x = mid(a, b), z = mid(c, a); split(a, x, z, d); split(x, b, c, d); split(x, c, z, d); }
    else { const x = mid(a, b), y = mid(b, c); split(x, b, y, d); split(a, x, y, d); split(a, y, c, d); }
  };
  for (let i = 0; i < T.idx.length; i += 3) split(vert(T.idx[i]), vert(T.idx[i + 1]), vert(T.idx[i + 2]), 0);
  T.pos = out.pos; T.nor = out.nor; T.uv = out.uv; T.col = out.col; T.idx = out.idx;
}
const liftSince = (bufs, marks, y, drop = 0) => { bufs.forEach((T, k) => { for (let i = marks[k] + 2; i < T.pos.length; i += 3) T.pos[i] = (T.pos[i] === 0 ? -drop : T.pos[i]) + y; }); };

// ---------- real massing from LiDAR: b.g is a grid of roof heights aligned to the building's long axis ----------
function lidarGrid(g) {
  const [ax, az, u0, v0, s, w, n, b64] = g, raw = atob(b64), H = new Float32Array(w * n);
  for (let k = 0; k < H.length; k++) H[k] = raw.charCodeAt(k) / 2;
  const hAt = (x, z) => { const i = Math.floor((x * ax + z * az - u0) / s), j = Math.floor((x * az - z * ax - v0) / s); return i < 0 || j < 0 || i >= w || j >= n ? 0 : H[j * w + i]; };
  return { ax, az, u0, v0, s, w, n, H, hAt };
}
// one quad, wound so it faces along (nx, ny, nz)
function pushQuad(T, P, nx, ny, nz, uv, cols) {
  const b = T.pos.length / 3;
  for (let k = 0; k < 4; k++) { T.pos.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); T.nor.push(nx, ny, nz); T.col.push(cols[k * 3], cols[k * 3 + 1], cols[k * 3 + 2]); T.uv.push(uv[k * 2], uv[k * 2 + 1]); }
  const e1x = P[3] - P[0], e1y = P[4] - P[1], e1z = P[5] - P[2], e2x = P[6] - P[0], e2y = P[7] - P[1], e2z = P[8] - P[2];
  const d = (e1y * e2z - e1z * e2y) * nx + (e1z * e2x - e1x * e2z) * ny + (e1x * e2y - e1y * e2x) * nz;
  if (d >= 0) T.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else T.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
}
// walls follow the footprint; each stretch rises to the roof height just behind it
function addWallsLidar(T, ring, G, fallback, col, isHole) {
  const flip = (ringArea(ring) > 0) === isHole; let u = 0;
  const lo = [col.r * 0.78, col.g * 0.78, col.b * 0.78], hi = [col.r, col.g, col.b];
  for (let i = 0, n = ring.length; i < n; i += 2) {
    const j = (i + 2) % n, ax = ring[i], az = ring[i + 1], dx = ring[j] - ax, dz = ring[j + 1] - az, L = Math.hypot(dx, dz);
    if (L < 0.02) continue;
    let nx = dz / L, nz = -dx / L; if (flip) { nx = -nx; nz = -nz; }
    const k = Math.max(1, Math.ceil(L / 6));
    for (let q = 0; q < k; q++) {
      const t0 = q / k, t1 = (q + 1) / k, x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const h = G.hAt(mx - nx * 1.3, mz - nz * 1.3) || G.hAt(mx - nx * 2.8, mz - nz * 2.8) || G.hAt(mx, mz) || fallback, ua = u + L * t0, ub = u + L * t1;
      pushQuad(T, [x0, 0, z0, x1, 0, z1, x1, h, z1, x0, h, z0], nx, 0, nz, [ua / UW, 0, ub / UW, 0, ub / UW, h / VH, ua / UW, h / VH], [...lo, ...lo, ...hi, ...hi]);
    }
    u += L;
  }
}
// Sutherland-Hodgman: the part of a flat [u,v,...] polygon inside an axis-aligned box
function clipBox(poly, ua, ub, va, vb) {
  let p = poly;
  for (let side = 0; side < 4 && p.length >= 6; side++) {
    const ax = side < 2 ? 0 : 1, lim = [ua, ub, va, vb][side], keep = side % 2 === 0 ? (c) => c >= lim : (c) => c <= lim, out = [];
    for (let i = 0, n = p.length; i < n; i += 2) {
      const j = (i + 2) % n, a0 = p[i], a1 = p[i + 1], b0 = p[j], b1 = p[j + 1], ca = ax ? a1 : a0, cb = ax ? b1 : b0, ka = keep(ca), kb = keep(cb);
      if (ka) out.push(a0, a1);
      if (ka !== kb) { const t = (lim - ca) / (cb - ca); out.push(a0 + (b0 - a0) * t, a1 + (b1 - a1) * t); }
    }
    p = out;
  }
  return p;
}
// Roof and walls from the LiDAR grid. Cells inside the footprint are plain squares; cells on its edge are cut to the
// footprint outline, and that outline becomes the wall, so the building keeps its exact plan with its real heights.
function addLidarBuilding(TR, TF, TS, G, ring, holes, roofCol, wallCol) {
  const { ax, az, u0, v0, s, w, n, H } = G, W1 = w + 1, EPS = 1e-4;
  const ru = []; for (let i = 0; i < ring.length; i += 2) ru.push(ring[i] * ax + ring[i + 1] * az, ring[i] * az - ring[i + 1] * ax);
  const hu = holes.map((h) => { const o = []; for (let i = 0; i < h.length; i += 2) o.push(h[i] * ax + h[i + 1] * az, h[i] * az - h[i + 1] * ax); return o; });
  const inP = (u, v) => pip(u, v, ru) && !hu.some((h) => pip(u, v, h));
  const cellH = (i, j) => (i < 0 || j < 0 || i >= w || j >= n ? 0 : H[j * w + i]);
  const bnd = new Uint8Array(w * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < w; i++) if (H[j * w + i]) { const a = u0 + i * s, b = v0 + j * s; if (!(inP(a + EPS, b + EPS) && inP(a + s - EPS, b + EPS) && inP(a + s - EPS, b + s - EPS) && inP(a + EPS, b + s - EPS))) bnd[j * w + i] = 1; }
  const isB = (i, j) => i >= 0 && j >= 0 && i < w && j < n && bnd[j * w + i];
  const C = new Float32Array(W1 * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= w; i++) {
    let mn = 1e9, mx = 0, sum = 0, k = 0;
    for (const h of [cellH(i - 1, j - 1), cellH(i, j - 1), cellH(i - 1, j), cellH(i, j)]) if (h) { mn = Math.min(mn, h); mx = Math.max(mx, h); sum += h; k++; }
    C[j * W1 + i] = k && mx - mn <= 1.6 && !isB(i - 1, j - 1) && !isB(i, j - 1) && !isB(i - 1, j) && !isB(i, j) ? sum / k : NaN;
  }
  const cor = (i, j, ci, cj) => { const c = C[cj * W1 + ci]; return Number.isNaN(c) ? H[j * w + i] : c; };
  const X = (u, v) => u * ax + v * az, Z = (u, v) => u * az - v * ax;
  const rc = [roofCol.r, roofCol.g, roofCol.b], hi = [wallCol.r, wallCol.g, wallCol.b], lo = [wallCol.r * 0.78, wallCol.g * 0.78, wallCol.b * 0.78], wc = [wallCol.r * 0.9, wallCol.g * 0.9, wallCol.b * 0.9];
  // vertical face between (ua,va) and (ub,vb), from heights ya/yb down to ba/bb, facing (nu,nv) in grid space
  const face = (ua, va, ub, vb, ya, yb, ba, bb, nu, nv) => {
    const xa = X(ua, va), za = Z(ua, va), xb = X(ub, vb), zb = Z(ub, vb), L = Math.hypot(xb - xa, zb - za); if (L < 0.02) return;
    const ex = (xb - xa) / L, ez = (zb - za) / L, pa = (xa * ex + za * ez) / UW, pb = pa + L / UW, ground = ba === 0 && bb === 0, tall = ground || (ya + yb - ba - bb) / 2 >= 3.2;
    pushQuad(tall ? TF : TS, [xa, ya, za, xb, yb, zb, xb, bb, zb, xa, ba, za], X(nu, nv), 0, Z(nu, nv), [pa, ya / VH, pb, yb / VH, pb, bb / VH, pa, ba / VH], ground ? [...hi, ...hi, ...lo, ...lo] : [...wc, ...wc, ...wc, ...wc]);
  };
  const EDGES = [[0, -1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 1], [0, 1, 1, 1, 0, 1], [-1, 0, 0, 1, 0, 0]]; // neighbour offset, then the two corners of the shared edge
  for (let j = 0; j < n; j++) for (let i = 0; i < w; i++) {
    const h = H[j * w + i]; if (!h) continue;
    const ua = u0 + i * s, ub = ua + s, va = v0 + j * s, vb = va + s;
    if (!bnd[j * w + i]) {
      const h00 = cor(i, j, i, j), h10 = cor(i, j, i + 1, j), h11 = cor(i, j, i + 1, j + 1), h01 = cor(i, j, i, j + 1);
      const x00 = X(ua, va), z00 = Z(ua, va), x10 = X(ub, va), z10 = Z(ub, va), x11 = X(ub, vb), z11 = Z(ub, vb), x01 = X(ua, vb), z01 = Z(ua, vb);
      const dx1 = x11 - x00, dy1 = h11 - h00, dz1 = z11 - z00, dx2 = x01 - x10, dy2 = h01 - h10, dz2 = z01 - z10;
      let nx = dy1 * dz2 - dz1 * dy2, ny = dz1 * dx2 - dx1 * dz2, nz = dx1 * dy2 - dy1 * dx2; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      pushQuad(TR, [x00, h00, z00, x10, h10, z10, x11, h11, z11, x01, h01, z01], nx / nl, ny / nl, nz / nl, [x00, z00, x10, z10, x11, z11, x01, z01], [...rc, ...rc, ...rc, ...rc]);
      for (const [di, dj, a0, a1, b0, b1] of EDGES) {
        const ma = cor(i, j, i + a0, j + a1), mb = cor(i, j, i + b0, j + b1), nh = cellH(i + di, j + dj);
        const na = nh ? cor(i + di, j + dj, i + a0, j + a1) : 0, nb2 = nh ? cor(i + di, j + dj, i + b0, j + b1) : 0;
        if ((ma + mb - na - nb2) / 2 < 0.3) continue;
        face(u0 + (i + a0) * s, v0 + (j + a1) * s, u0 + (i + b0) * s, v0 + (j + b1) * s, ma, mb, na, nb2, di, dj);
      }
      continue;
    }
    const poly = clipBox(ru, ua, ub, va, vb), m = poly.length / 2; if (m < 3) continue;
    let cu = 0, cv = 0; for (let k = 0; k < m; k++) { cu += poly[k * 2]; cv += poly[k * 2 + 1]; } cu /= m; cv /= m;
    const base = TR.pos.length / 3;
    for (let k = 0; k < m; k++) { const x = X(poly[k * 2], poly[k * 2 + 1]), z = Z(poly[k * 2], poly[k * 2 + 1]); TR.pos.push(x, h, z); TR.nor.push(0, 1, 0); TR.col.push(rc[0], rc[1], rc[2]); TR.uv.push(x, z); }
    const tris = m <= 4 ? (m === 3 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]]) : THREE.ShapeUtils.triangulateShape(toV2(poly), []);
    for (const [a, b, c] of tris) {
      const e1x = TR.pos[(base + b) * 3] - TR.pos[(base + a) * 3], e1z = TR.pos[(base + b) * 3 + 2] - TR.pos[(base + a) * 3 + 2], e2x = TR.pos[(base + c) * 3] - TR.pos[(base + a) * 3], e2z = TR.pos[(base + c) * 3 + 2] - TR.pos[(base + a) * 3 + 2];
      if (e1z * e2x - e1x * e2z >= 0) TR.idx.push(base + a, base + b, base + c); else TR.idx.push(base + a, base + c, base + b);
    }
    for (let k = 0; k < m; k++) {
      const q = (k + 1) % m, pu = poly[k * 2], pv = poly[k * 2 + 1], qu = poly[q * 2], qv = poly[q * 2 + 1];
      if (Math.hypot(qu - pu, qv - pv) < 0.02) continue;
      const near = (a, b, c) => Math.abs(a - c) < 1e-3 && Math.abs(b - c) < 1e-3;
      const side = near(pv, qv, va) ? 0 : near(pu, qu, ub) ? 1 : near(pv, qv, vb) ? 2 : near(pu, qu, ua) ? 3 : -1;
      if (side >= 0) {
        const [di, dj] = EDGES[side], nh = cellH(i + di, j + dj);
        if (h - nh >= 0.3) face(pu, pv, qu, qv, h, h, nh, nh, di, dj);
      } else { // a stretch of the real footprint outline: the wall
        let nu = qv - pv, nv = -(qu - pu); if (nu * ((pu + qu) / 2 - cu) + nv * ((pv + qv) / 2 - cv) < 0) { nu = -nu; nv = -nv; }
        const nl = Math.hypot(nu, nv) || 1; face(pu, pv, qu, qv, h, h, 0, 0, nu / nl, nv / nl);
      }
    }
  }
}
// sloped roof: every eave edge rises to a single apex over the centroid
function addHipRoof(T, ring, y, rise, col) {
  const [cx, cz] = centroid(ring), sgn = ringArea(ring) > 0 ? 1 : -1;
  for (let i = 0, n = ring.length; i < n; i += 2) {
    const j = (i + 2) % n, ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1], b = T.pos.length / 3;
    const ux = bx - ax, uz = bz - az, vx = cx - ax, vz = cz - az;
    let nx = -uz * rise, ny = uz * vx - ux * vz, nz = ux * rise; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    T.pos.push(ax, y, az, bx, y, bz, cx, y + rise, cz); T.uv.push(ax, az, bx, bz, cx, cz);
    for (let k = 0; k < 3; k++) { T.nor.push(nx / l, ny / l, nz / l); T.col.push(col.r, col.g, col.b); }
    if (sgn > 0) T.idx.push(b, b + 2, b + 1); else T.idx.push(b, b + 1, b + 2);
  }
}
// flat ribbon along a polyline
function addRibbon(T, p, w, col) {
  const n = p.length / 2; if (n < 2) return;
  const base = T.pos.length / 3, loop = n > 3 && Math.hypot(p[0] - p[n * 2 - 2], p[1] - p[n * 2 - 1]) < 0.06;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    let ax = 0, az = 0, bx = 0, bz = 0;
    if (i > 0) { ax = x - p[i * 2 - 2]; az = z - p[i * 2 - 1]; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
    if (i < n - 1) { bx = p[i * 2 + 2] - x; bz = p[i * 2 + 3] - z; const l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
    if (loop && i === 0) { ax = x - p[n * 2 - 4]; az = z - p[n * 2 - 3]; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
    if (loop && i === n - 1) { bx = p[2] - x; bz = p[3] - z; const l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
    if (i === 0 && !loop) { ax = bx; az = bz; } if (i === n - 1 && !loop) { bx = ax; bz = az; }
    let nx = -(az + bz), nz = ax + bx; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const s = w / Math.max(0.45, nx * -az + nz * ax);
    T.pos.push(x + nx * s, 0, z + nz * s, x - nx * s, 0, z - nz * s); T.uv.push(x + nx * s, z + nz * s, x - nx * s, z - nz * s);
    T.nor.push(0, 1, 0, 0, 1, 0); T.col.push(col.r, col.g, col.b, col.r, col.g, col.b);
    if (i < n - 1) { const b = base + i * 2; T.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
}
function addDisc(T, x, z, r, col, seg = 10) {
  const base = T.pos.length / 3;
  T.pos.push(x, 0, z); T.uv.push(x, z); T.nor.push(0, 1, 0); T.col.push(col.r, col.g, col.b);
  for (let i = 0; i < seg; i++) { const a = i / seg * 6.2832, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; T.pos.push(px, 0, pz); T.uv.push(px, pz); T.nor.push(0, 1, 0); T.col.push(col.r, col.g, col.b); T.idx.push(base, base + 1 + i, base + 1 + (i + 1) % seg); }
}
function faceUp(T) {
  for (let i = 0; i < T.idx.length; i += 3) {
    const a = T.idx[i] * 3, b = T.idx[i + 1] * 3, c = T.idx[i + 2] * 3, P = T.pos;
    if ((P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]) < 0) { const t = T.idx[i + 1]; T.idx[i + 1] = T.idx[i + 2]; T.idx[i + 2] = t; }
  }
}
// ---------- small geometry kit for props ----------
const part = (g, color, m) => { if (g.index) g = g.toNonIndexed(); if (m) g.applyMatrix4(m); const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const merge = (parts) => { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const arrs = parts.map((p) => p.attributes[k].array), out = new Float32Array(arrs.reduce((s, a) => s + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } g.setAttribute(k, new THREE.BufferAttribute(out, 3)); } return g; };
const MX = (x, y, z, ry = 0, rx = 0, rz = 0, sy = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, sy, 1));
const bx = (w, h, d, x, y, z, c, ry, rx) => part(new THREE.BoxGeometry(w, h, d), c, MX(x, y, z, ry, rx));
const cy = (r1, r2, h, x, y, z, c, seg = 8, rx = 0, rz = 0) => part(new THREE.CylinderGeometry(r1, r2, h, seg), c, MX(x, y, z, 0, rx, rz));

// ---------- procedural textures (all drawn in code; multiplied with vertex colour) ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function speckle(g, s, n, R, cols, a, tall = 0) { for (let i = 0; i < n; i++) { g.fillStyle = cols[(R() * cols.length) | 0]; g.globalAlpha = a * (0.35 + R() * 0.65); g.fillRect(R() * s, R() * s, 1 + R() * 1.4, 1 + R() * (1.4 + tall)); } g.globalAlpha = 1; }
function blobs(g, s, n, R, a) {
  for (let i = 0; i < n; i++) {
    const x = R() * s, y = R() * s, r = s * (0.07 + R() * 0.17), c = R() < 0.55 ? '0,0,0' : '255,255,255';
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); }
  }
}
function groundTex(kind, tile) {
  const R = rng(kind.length * 977 + 5), S = 256;
  const t = canvasTex(S, S, (g) => {
    if (kind === 'grass') { g.fillStyle = '#eef3e4'; g.fillRect(0, 0, S, S); blobs(g, S, 26, R, 0.045); speckle(g, S, 13000, R, ['#55732f', '#ffffff', '#86a657', '#3d5a26', '#b9cf8c'], 0.4, 3); }
    else if (kind === 'asphalt') { g.fillStyle = '#eeeeee'; g.fillRect(0, 0, S, S); blobs(g, S, 18, R, 0.07); speckle(g, S, 14000, R, ['#000', '#fff', '#777', '#333'], 0.3); }
    else if (kind === 'gravel') { g.fillStyle = '#ececea'; g.fillRect(0, 0, S, S); blobs(g, S, 12, R, 0.06); speckle(g, S, 18000, R, ['#000', '#fff', '#8a8272'], 0.42); }
    else if (kind === 'plaster') { g.fillStyle = '#f2f1ee'; g.fillRect(0, 0, S, S); blobs(g, S, 22, R, 0.07); speckle(g, S, 7000, R, ['#000', '#fff'], 0.16, 6); }
    else { // pavers / concrete slabs
      g.fillStyle = '#f3f0ea'; g.fillRect(0, 0, S, S); blobs(g, S, 16, R, 0.06); speckle(g, S, 7000, R, ['#000', '#fff', '#8a8272'], 0.2);
      const rowH = kind === 'paver' ? 32 : 128, colW = kind === 'paver' ? 64 : 128; g.fillStyle = 'rgba(70,64,54,.34)';
      for (let y = 0, r = 0; y < S; y += rowH, r++) { g.fillRect(0, y, S, 1.6); for (let x = (kind === 'paver' && r % 2 ? colW / 2 : 0); x < S; x += colW) g.fillRect(x, y, 1.6, rowH); }
    }
  });
  t.repeat.set(1 / tile, 1 / tile); return t;
}
const STYLES = ['brick', 'concrete', 'glass', 'resi', 'stone', 'grid', 'fins', 'wood', 'panel', 'blank', 'deck'];
const LAYOUT = { brick: [[34, 26, 60, 74]], concrete: [[0, 36, 128, 52]], glass: [[2, 2, 124, 98]], resi: [[12, 30, 44, 66], [72, 30, 44, 66]], stone: [[22, 20, 30, 88], [76, 20, 30, 88]], grid: [[20, 22, 88, 84]], fins: [[12, 8, 24, 112], [52, 8, 24, 112], [92, 8, 24, 112]], wood: [[46, 14, 36, 100]], panel: [[16, 34, 40, 62], [78, 34, 30, 62]], blank: [[50, 44, 28, 40]], deck: [[0, 50, 128, 54]] };
function facadeTex(style, lit) {
  const R = rng(STYLES.indexOf(style) * 31 + (lit ? 7 : 3)), S = 512, C = 128;
  return canvasTex(S, S, (g) => {
    g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, S, S);
    if (!lit) {
      if (style === 'brick') { for (let y = 0, r = 0; y < S; y += 8, r++) { g.fillStyle = 'rgba(60,30,20,.2)'; g.fillRect(0, y, S, 1.5); g.fillStyle = 'rgba(60,30,20,.13)'; for (let x = r % 2 ? 12 : 0; x < S; x += 24) g.fillRect(x, y, 1.5, 8); } speckle(g, S, 9000, R, ['#000', '#fff', '#7a3b22'], 0.14); }
      else if (style === 'resi') { g.fillStyle = 'rgba(40,40,40,.09)'; for (let y = 0; y < S; y += 10) g.fillRect(0, y, S, 1.2); speckle(g, S, 5000, R, ['#000', '#fff'], 0.1); g.fillStyle = 'rgba(40,40,40,.22)'; for (let y = 0; y < S; y += C) g.fillRect(0, y, S, 3); }
      else if (style === 'stone') { // coursed granite ashlar
        for (let y = 0; y < S; y += 16) for (let x = -R() * 20; x < S;) { const w = 18 + R() * 30; g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,' + (0.02 + R() * 0.13) + ')' : 'rgba(255,255,255,' + (0.02 + R() * 0.12) + ')'; g.fillRect(x, y, w, 16); g.fillStyle = 'rgba(50,46,40,.38)'; g.fillRect(x, y, 1.6, 16); x += w; }
        g.fillStyle = 'rgba(50,46,40,.38)'; for (let y = 0; y < S; y += 16) g.fillRect(0, y, S, 1.6); speckle(g, S, 8000, R, ['#000', '#fff'], 0.14);
      }
      else if (style === 'wood') { // blonde wood-look panels
        for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(120,70,20,' + (0.05 + R() * 0.12) + ')'; g.fillRect(R() * S, R() * S, 16 + R() * 80, 1 + R()); }
        g.fillStyle = 'rgba(40,30,20,.45)'; for (let y = 0; y < S; y += 64) g.fillRect(0, y, S, 1.6); for (let x = 0; x < S; x += C) g.fillRect(x + 2, 0, 1.6, S);
      }
      else if (style === 'panel') { // metal or fibre-cement cladding panels
        for (let y = 0; y < S; y += 64) for (let x = 0; x < S; x += 64) { g.fillStyle = R() < 0.5 ? 'rgba(0,0,0,' + R() * 0.09 + ')' : 'rgba(255,255,255,' + R() * 0.1 + ')'; g.fillRect(x, y, 64, 64); }
        g.fillStyle = 'rgba(40,44,48,.4)'; for (let i = 0; i < S; i += 64) { g.fillRect(i, 0, 1.5, S); g.fillRect(0, i, S, 1.5); } speckle(g, S, 3000, R, ['#000', '#fff'], 0.07);
      }
      else if (style !== 'glass') { // concrete family
        blobs(g, S, 20, R, 0.06); speckle(g, S, 9000, R, ['#000', '#fff'], 0.13, 10);
        if (style === 'blank') { g.fillStyle = 'rgba(40,40,40,.1)'; for (let y = 0; y < S; y += 14) g.fillRect(0, y, S, 1.2); g.fillStyle = 'rgba(40,40,40,.22)'; for (let x = 0; x < S; x += C * 2) g.fillRect(x, 0, 2, S); }
        else { g.fillStyle = 'rgba(40,40,40,.28)'; for (let i = 0; i < S; i += C) { g.fillRect(i, 0, 2, S); g.fillRect(0, i, S, 2); } }
      }
    }
    const glass = (x, y, w, h, hi = '#8fb0c4', lo = '#465c6d') => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, hi); gr.addColorStop(1, lo); g.fillStyle = gr; g.fillRect(x, y, w, h); };
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
      const ox = q * C, oy = r * C;
      if (style === 'blank' && (r * 4 + q) % 5) continue;
      if (style === 'wood' && !lit) { g.fillStyle = '#34383b'; g.fillRect(ox + 40, oy, 48, C); }
      for (const [wx, wy, ww, wh] of LAYOUT[style]) {
        const x = ox + wx, y = oy + wy, v = R();
        if (lit) { if (style !== 'deck' && v < (style === 'glass' ? 0.3 : 0.42)) { g.fillStyle = v < 0.06 ? '#bcd8ff' : v < 0.24 ? '#ffd58a' : '#ffe9bd'; g.fillRect(x, y, ww, wh); } continue; }
        if (style === 'deck') { g.fillStyle = '#1d2023'; g.fillRect(x, y, ww, wh); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y + wh, ww, 4); g.fillStyle = '#3a3e42'; g.fillRect(ox + 60, y, 8, wh); continue; }
        if (style === 'brick' || style === 'resi') { g.fillStyle = '#e9e5da'; g.fillRect(x - 4, y - 5, ww + 8, wh + 12); }
        else if (style === 'stone') { g.fillStyle = '#f1ede2'; g.fillRect(x - 4, y - 4, ww + 8, wh + 10); }
        else if (style === 'grid') { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x - 9, y - 9, ww + 18, wh + 18); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 9, y - 9, ww + 18, 9); g.fillRect(x - 9, y - 9, 9, wh + 18); }
        else if (style === 'fins') { g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 6, oy, 4, C); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(x + ww + 2, oy, 3, C); }
        else if (style === 'panel' || style === 'wood') { g.fillStyle = '#272b2f'; g.fillRect(x - 3, y - 3, ww + 6, wh + 6); }
        glass(x, y, ww, wh, style === 'glass' ? '#a9c8da' : '#8fb0c4', style === 'glass' ? '#56738a' : '#465c6d');
        g.fillStyle = style === 'glass' ? 'rgba(40,52,60,.8)' : '#e4e0d6';
        if (style === 'glass') { g.fillRect(x + ww / 3, y, 2, wh); g.fillRect(x + (2 * ww) / 3, y, 2, wh); g.fillStyle = '#4a5964'; g.fillRect(ox, oy + 100, C, 28); g.fillStyle = 'rgba(30,40,48,.85)'; g.fillRect(ox, oy, 3, C); }
        else if (style === 'concrete') { for (let m = 1; m < 4; m++) g.fillRect(x + (ww * m) / 4 - 1, y, 2.5, wh); }
        else if (style === 'stone') { g.fillRect(x, y + wh * 0.3, ww, 3); g.fillRect(x + ww / 2 - 1, y, 2.5, wh); }
        else if (style === 'grid') { g.fillStyle = '#2c3034'; g.fillRect(x + ww / 2 - 1, y, 2.5, wh); g.fillRect(x, y + wh * 0.3, ww, 2.5); }
        else if (style === 'fins') { g.fillStyle = '#3d4246'; g.fillRect(x, y + wh * 0.62, ww, 14); }
        else if (style === 'wood') { g.fillStyle = '#272b2f'; g.fillRect(x, y + wh * 0.45, ww, 2.5); g.fillRect(x + ww * 0.6, y, 2.5, wh); }
        else if (style === 'panel') { g.fillStyle = '#272b2f'; g.fillRect(x + ww * 0.62, y, 2.5, wh); }
        else if (style !== 'blank') { g.fillRect(x + ww / 2 - 1.5, y, 3, wh); g.fillRect(x, y + wh * 0.38, ww, 2.5); }
        g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y, ww, 3); // shadow under the lintel
        if (style === 'resi' && wx > 60) { g.fillStyle = 'rgba(45,50,56,.9)'; g.fillRect(x - 6, y + wh + 2, ww + 12, 4); for (let b = -6; b <= ww + 6; b += 7) g.fillRect(x + b, y + wh - 22, 1.6, 24); g.fillRect(x - 6, y + wh - 24, ww + 12, 2.5); }
      }
    }
  });
}

// wall colour + facade style
const WALLS = [['#cfc8b8', 'concrete'], ['#bcb9b1', 'concrete'], ['#a66a50', 'brick'], ['#c6a680', 'brick'], ['#bcd0d6', 'glass'], ['#e0ddd4', 'resi'], ['#9a7a5a', 'brick'], ['#b3a898', 'fins'], ['#aebbc4', 'glass'], ['#b88468', 'brick'], ['#c4bfb2', 'grid'], ['#d5d2ca', 'panel']];
const RESI = [['#d9cdb8', 'resi'], ['#c9d3cf', 'resi'], ['#d7c1ae', 'resi'], ['#bfc7d1', 'panel'], ['#e3ddcf', 'resi'], ['#b9805f', 'brick'], ['#c2b59b', 'resi'], ['#d9d6ce', 'panel']];
// Named buildings: wall colour and facade type, matched to photos of the real thing where I could find them.
const NAMED = [
  // matched against Wikimedia Commons photos (batch B)
  [/^Food, Nutrition/, '#a89f94', 'concrete'], [/Longhouse/, '#7a5a3e', 'wood'], [/^Buchanan Building/, '#8a7a66', 'brick'], [/^Chemistry Physics/, '#cfc3a6', 'stone'], [/Interactive Research on Sustainability/, '#d8c9b0', 'panel'],
  [/School of Economics/, '#9a9a96', 'stone'], [/^David Lam/, '#8a5a50', 'brick'], [/^Mathematics Building/, '#cdc5ae', 'resi'], [/^Music Building/, '#c4b194', 'panel'], [/^Asian Centre/, '#6b6a5c', 'wood'],
  [/^Thunderbird Stadium/, '#b8b08a', 'concrete'], [/^Frank Forward/, '#8d5a48', 'brick'], [/Koerner Library/, '#6fa8a2', 'glass'], [/Lasserre/, '#d9cfb8', 'panel'], [/^Old Administration/, '#b4ada0', 'resi'],
  [/Belkin/, '#b9b9b4', 'blank'], [/Choi/, '#a2584a', 'brick'], [/^Audain/, '#6c93a8', 'glass'], [/^Liu Institute/, '#7f9a8c', 'glass'], [/^Marine Drive Residence/, '#c28a58', 'resi'],
  [/^(Cedar|Maple|Oak|Arbutus|Spruce) House/, '#8a8782', 'panel'], [/Braeburn|Bartlett/, '#9a9482', 'panel'], [/^(Nootka|Dene|Haida|Salish|Kwakiutl|Shuswap)/, '#b88a56', 'brick'],
  [/^(Ross|Mackenzie|Sherwood|Robson|Okanagan|Kootenay|Tweedsmuir|Hamber|Cariboo|Korea|Tec De)/, '#b8884f', 'brick'], [/^Thunderbird Parkade/, '#d5b98a', 'deck'], [/^Cecil Green Park House/, '#cdb894', 'resi'], [/^Thea Koerner House/, '#5a3f30', 'wood'], [/^Green College/, '#6e6a66', 'resi'],
  // matched against Wikimedia Commons photos (batch A)
  [/^Biological Sciences/, '#cfc6b8', 'concrete'], [/Computing, Information/, '#6f93b5', 'glass'], [/^Forest Sciences/, '#b4a58a', 'stone'], [/^Chemistry Building/, '#a79f94', 'stone'],
  [/^Neville Scarfe/, '#d9d6cf', 'brick'], [/^War Memorial/, '#e4e4df', 'panel'], [/^Brimacombe/, '#8fb0a6', 'glass'], [/^Hennings/, '#b8ad98', 'stone'], [/^Allard/, '#efece6', 'panel'],
  [/^Henry Angus/, '#7fa59a', 'glass'], [/^Earth Sciences Building/, '#8fb5b0', 'glass'], [/^Earth & Ocean Sciences/, '#dcdcd6', 'panel'], [/Klinck/, '#a9a698', 'concrete'], [/Kenny/, '#9c9a94', 'blank'],
  [/^Geography/, '#d8d3c6', 'resi'], [/^UBC Bookstore/, '#9fb3b8', 'glass'], [/^Wesbrook Building/, '#e2ded4', 'fins'], [/^Museum of Anthropology/, '#c9c4b8', 'fins'], [/Alumni Centre/, '#9aa8b2', 'glass'], [/^Beaty/, '#cfcac2', 'concrete'],
  [/Parkade/, '#b4b1a8', 'deck'],
  [/Barber|Chemistry Building|Chemistry Physics|School of Economics|Iona/, '#aaa598', 'stone'],
  [/Tallwood/, '#e0bd80', 'wood'], [/^(Cedar|Maple|Oak|Arbutus|Spruce) House/, '#d2ab74', 'wood'], [/Longhouse/, '#a87648', 'wood'],
  [/Koerner Library/, '#86c9ae', 'glass'], [/Pharmaceutical/, '#6f8792', 'glass'], [/Nest/, '#c9d2cf', 'glass'], [/Aquatic/, '#e4eaec', 'glass'], [/Alumni Centre/, '#d5dde0', 'glass'],
  [/Henry Angus|Sauder/, '#b4c4cc', 'glass'], [/Beaty/, '#b9c4be', 'glass'], [/Earth Sciences Building/, '#c8b596', 'glass'], [/Kaiser|Chemical and Biological|Michael Smith|Brain Health|Bookstore|Technology Enterprise|Engineering Design/, '#a6bac3', 'glass'], [/Interactive Research on Sustainability/, '#b7c2a8', 'glass'],
  [/Buchanan Tower/, '#b3ada0', 'grid'], [/Buchanan/, '#c4bfb2', 'concrete'],
  [/Gage/, '#8f877b', 'fins'], [/Life Building|Museum of Anthropology|Woodward|Kenny|Lasserre|Biological Sciences|MacLeod|Scarfe Building$/, '#b9b4a8', 'fins'],
  [/Chan Centre/, '#a6abab', 'blank'], [/Belkin/, '#e3e3df', 'blank'], [/Thunderbird|Tennis|Baseball|Osborne|Frederic Wood|Stadium|Arena|Asian Centre|Energy Cent/, '#b9bcbd', 'blank'],
  [/Life Sciences|Brock Hall|Strangway|Choi|Neville Scarfe/, '#a8644a', 'brick'], [/Forest Sciences|Wood Processing|Computing|David Lam|Ritsumeikan|St\. John/, '#b2835c', 'brick'],
  [/^(Nootka|Dene|Haida|Salish|Kwakiutl|Shuswap|Ross|Mackenzie|Sherwood|Robson|Okanagan|Kootenay|Tweedsmuir|Hamber|Cariboo|Korea|Tec De)/, '#b98f6c', 'brick'],
  [/Allard/, '#cdbb9d', 'panel'], [/Braeburn|Bartlett/, '#eceae4', 'panel'], [/Exchange Residence|Brock Commons|Marine Drive|House$|Brimacombe|Swing Space/, '#c3c4c2', 'panel'],
  [/War Memorial|Hebb|Hennings|Pavilion|Wesbrook Building/, '#dcd8cc', 'concrete'], [/Mathematics|Math Annex|Geography|Auditorium|Old Administration/, '#e2dccb', 'resi'],
];
const AREA = { grass: '#86a566', farm: '#9aa468', wood: '#516e48', scrub: '#6f8a57', sand: '#d8c99e', garden: '#7dab69', pitch: '#6cab5a', parking: '#74767a', plaza: '#cbc3b2', water: '#5d9db6' };
const AREA_ORDER = ['grass', 'farm', 'scrub', 'wood', 'sand', 'garden', 'pitch', 'parking', 'plaza', 'water'];
const SOFT = { lawn: '#86b062', wild: '#5f7d4c', bed: '#5c6f44' };
const HARD = { paved: '#cfc7b6', drive: '#6c6e72', concrete: '#bdb9ae', parking: '#727478', court: '#3f7d6c', play: '#c58f5a', gravel: '#b5aa94' };
const FIELD = { astro: '#4f9a52', track: '#b5533c', field: '#79b060', concrete: '#a9aaa8', farm: '#9aa468', garden: '#7dab69', play: '#c58f5a' };
const ROADS = [{ w: 5, c: '#55585d' }, { w: 3.5, c: '#5f6267' }, { w: 2.3, c: '#6b6d72' }, { w: 3.2, c: '#d3cbb9' }, { w: 1.2, c: '#cac1ac' }];
const FENCE_H = { rail: 1.05, chain: 3.2, wall: 1.0, hedge: 1.3, low: 0.5 };

export const LANDMARKS = [
  { re: /^Irving K\. Barber/, name: 'Irving K. Barber Learning Centre', fact: 'Built around the stone core of the 1925 Main Library. Robots fetch books from its vault.' },
  { special: 'clock', name: 'Ladner Clock Tower', fact: 'Standing since 1968, with a 55-bell carillon inside.' },
  { re: /^AMS Nest/, name: 'The Nest', fact: 'The student union building, opened in 2015. Yes, there is a climbing wall.' },
  { re: /Koerner Library/, name: 'Koerner Library', fact: 'Opened in 1997. Squint and it looks like an open book.' },
  { re: /^Buchanan Tower/, name: 'Buchanan Tower', fact: 'The Arts faculty’s concrete high-rise, a landmark since the early 1970s.' },
  { area: /^Rose Garden/, name: 'Rose Garden', fact: 'On a clear day you get Howe Sound and the North Shore mountains. There is a parkade underneath.' },
  { special: 'flag', name: 'Flagpole Plaza', fact: 'The north end of Main Mall, where the campus runs out and the view takes over.' },
  { re: /^Museum of Anthropology/, name: 'Museum of Anthropology', fact: 'Arthur Erickson’s 1976 concrete echo of Northwest Coast post-and-beam houses.' },
  { re: /^Chan Centre/, name: 'Chan Centre', fact: 'A drum-shaped concert hall tucked among the evergreens, opened in 1997.' },
  { re: /^Beaty Biodiversity/, name: 'Beaty Biodiversity Museum', fact: 'Home to a 26-metre blue whale skeleton, the largest on display in Canada.' },
  { re: /^Life Sciences Centre/, name: 'Life Sciences Centre', fact: 'One of the biggest buildings on campus, with atriums you can get lost in.' },
  { re: /Tallwood House/, name: 'Brock Commons Tallwood House', fact: '18 storeys of mass timber. The tallest of its kind in the world when it opened in 2017.' },
  { re: /^Chemistry Building/, name: 'Chemistry Building', fact: 'One of the first permanent buildings on campus, finished in 1925 in Collegiate Gothic stone.' },
  { re: /^UBC Aquatic Centre/, name: 'Aquatic Centre', fact: 'Opened in 2017. Thunderbirds swimmers train here.' },
  { re: /^War Memorial Gym/, name: 'War Memorial Gym', fact: 'Opened in 1951 as a memorial to British Columbians who served in the world wars.' },
  { re: /^Doug Mitchell Thunderbird/, name: 'Thunderbird Sports Centre', fact: 'Hosted ice hockey during the 2010 Winter Olympics.' },
  { re: /^Forest Sciences Centre/, name: 'Forest Sciences Centre', fact: 'Home of Forestry, built around a soaring timber atrium.' },
  { special: 'pole', name: 'Reconciliation Pole', fact: 'A 17-metre red cedar pole carved by Haida master carver James Hart, raised in 2017.' },
  { special: 'cairn', name: 'Engineering Cairn', fact: 'Engineers paint it red. Everyone else repaints it. Repeat forever.' },
  { special: 'fountain', name: 'Martha Piper Plaza', fact: 'The fountain where Main Mall meets University Boulevard.' },
  { area: /^Wreck Beach/, name: 'Wreck Beach', fact: 'Roughly 500 steps down Trail 6 to Canada’s best-known clothing-optional beach.' },
  { road: /^UBC Exchange/, name: 'UBC Exchange', fact: 'End of the line for the 99 B-Line, one of the busiest bus routes in North America.' },
  { re: /^Henry Angus/, name: 'Henry Angus Building', fact: 'Home of the Sauder School of Business.' },
  { re: /^Allard School of Law/, name: 'Allard Hall', fact: 'Home of the law school since 2011.' },
  { re: /^Earth Sciences Building/, name: 'Earth Sciences Building', fact: 'Five storeys of wood structure, with a staircase that seems to float.' },
  { re: /^First Nations Longhouse/, name: 'First Nations Longhouse', fact: 'Opened in 1993 in the style of a Coast Salish longhouse, around the Sty-Wet-Tan Great Hall.' },
  { re: /^Asian Centre/, name: 'Asian Centre', fact: 'Its roof beams came from the Sanyo pavilion at Expo ’70 in Osaka. Nitobe Garden is next door.' },
  { re: /^Old Auditorium/, name: 'Old Auditorium', fact: 'One of the original 1925 buildings, and still hosting opera.' },
  { re: /^Cecil Green Park House/, name: 'Cecil Green Park House', fact: 'A 1912 mansion on the cliff edge, now a favourite wedding venue.' },
  { re: /^Pharmaceutical Sciences/, name: 'Pharmaceutical Sciences Building', fact: 'Opened in 2012, all cantilevered glass boxes.' },
  { area: /^UBC Farm/, name: 'UBC Farm', fact: 'A working farm and forest of about 24 hectares at the south end of campus.' },
  { re: /^Wesbrook Community Centre/, name: 'Wesbrook Village', fact: 'The neighbourhood at the south end of campus, with its own high street.' },
];

const isCanopy = (b) => b.roof && Math.hypot(b.p[0] + 126, b.p[1] + 790) < 170; // the glass platform canopies at UBC Exchange

export function buildWorld(D, scene, opts = {}) {
  const _mark = (k) => { if (opts.prof) opts.prof.push([k, Math.round(performance.now())]); };
  // ground elevation (metres relative to the campus origin); flat when terrain is not asked for
  let TRN = null;
  if (opts.terrain && D.terrain) {
    const t = D.terrain, bytes = (b64) => { const raw = atob(b64), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); return u; };
    let e;
    if (t.dd) { const c0 = new Int16Array(bytes(t.c0).buffer), dd = new Int8Array(bytes(t.dd).buffer); e = new Int16Array(t.w * t.h); for (let j = 0; j < t.h; j++) { let run = c0[j]; e[j * t.w] = run; for (let i = 1; i < t.w; i++) { run += dd[j * t.w + i]; e[j * t.w + i] = run; } } }
    else e = new Int16Array(bytes(t.d).buffer);
    TRN = { ...t, e };
  }
  const gy = TRN ? (x, z) => {
    const fx = Math.max(0, Math.min(TRN.w - 1.001, (x - TRN.x0) / TRN.s)), fz = Math.max(0, Math.min(TRN.h - 1.001, (z - TRN.z0) / TRN.s)), i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, e = TRN.e, k = j * TRN.w + i;
    return ((e[k] * (1 - a) + e[k + 1] * a) * (1 - b) + (e[k + TRN.w] * (1 - a) + e[k + TRN.w + 1] * a) * b) / 10;
  } : () => 0;
  const seaY = TRN ? -TRN.base : 0;
  const tiles = [], addTiles = (meshes, kind) => { for (const m of meshes) { const b = m.geometry.boundingSphere; tiles.push({ m, x: b.center.x, z: b.center.z, r: b.radius, kind }); scene.add(m); } return meshes; };
  const [bx0, bz0, bx1, bz1] = D.meta.bounds;
  const R = rng(20261205);
  const grid = new Map();
  const cell = (cx, cz) => { const k = ckey(cx, cz); let c = grid.get(k); if (!c) { c = { s: [], c: [], b: [], f: [] }; grid.set(k, c); } return c; };
  const addSeg = (ax, az, bx, bz, h) => {
    const x0 = Math.floor((Math.min(ax, bx) - 1) / CELL), x1 = Math.floor((Math.max(ax, bx) + 1) / CELL), z0 = Math.floor((Math.min(az, bz) - 1) / CELL), z1 = Math.floor((Math.max(az, bz) + 1) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { if (h) cell(cx, cz).f.push(ax, az, bx, bz, h); else cell(cx, cz).s.push(ax, az, bx, bz); }
  };
  const addCircle = (x, z, r) => cell(Math.floor(x / CELL), Math.floor(z / CELL)).c.push(x, z, r);
  const tmp = new THREE.Color();
  const TEX = { grass: groundTex('grass', 9), asphalt: groundTex('asphalt', 6), paver: groundTex('paver', 3.2), slab: groundTex('slab', 6), gravel: groundTex('gravel', 5), plaster: groundTex('plaster', 1) };
  TEX.plaster.repeat.set(UW / 6, VH / 6);
  const flatMat = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
  const layer = (T, order, map) => { const _t = performance.now(), _n = T.idx.length / 3; if (TRN) drape(T, gy, 0.04 + (order + 3) * 0.02, [TRN.x0, TRN.z0, TRN.x0 + (TRN.w - 1) * TRN.s, TRN.z0 + (TRN.h - 1) * TRN.s], order <= -2 ? 0.2 : 0.12, order <= -2 ? 200 : 64); if (opts.prof) opts.prof.push([order, _n, T.idx.length / 3, Math.round(performance.now() - _t)]); const mat = flatMat({ depthTest: !!TRN, depthWrite: false, map }); for (const m of addTiles(splitMesh(T, mat), 'ground')) { m.renderOrder = order; m.receiveShadow = true; } };
  const jitter = (hex, amt = 0.03) => tmp.set(hex).offsetHSL(0, 0, (R() - 0.5) * amt);
  const safeFlat = (T, o, col) => { try { addFlat(T, o.p, o.h || [], 0, col); } catch { /* degenerate polygon */ } };

  // ---------- land & sea ----------
  const chain = D.coast.filter((c) => !c.closed).sort((a, b) => b.p.length - a.p.length)[0];
  let land = chain ? chain.p.concat([30000, chain.p.at(-1), 30000, chain.p[1]]) : null;
  if (!land || !pip(-400, -500, land) || pip(-2600, -900, land)) land = [-30000, -30000, 30000, -30000, 30000, 30000, -30000, 30000];
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshLambertMaterial({ color: '#4f8aa6' }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = seaY - 0.8; sea.renderOrder = -4; scene.add(sea);
  const TL = buf(); addFlat(TL, land, [], 0, new THREE.Color('#7b9a60'));
  const landMat = flatMat({ map: TEX.grass });
  if (TRN) { // the real ground inside the survey; the flat far land is cut away there
    const x1 = TRN.x0 + (TRN.w - 1) * TRN.s, z1 = TRN.z0 + (TRN.h - 1) * TRN.s;
    landMat.clippingPlanes = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), TRN.x0), new THREE.Plane(new THREE.Vector3(1, 0, 0), -x1), new THREE.Plane(new THREE.Vector3(0, 0, -1), TRN.z0), new THREE.Plane(new THREE.Vector3(0, 0, 1), -z1)];
    landMat.clipIntersection = true;
    // the ground itself: big triangles where it is flat, small ones where it bends (the same edge rule the roads and lawns use, so they agree)
    const T0 = buf(), STEP = 48, nx = Math.ceil((x1 - TRN.x0) / STEP), nz = Math.ceil((z1 - TRN.z0) / STEP);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = Math.min(x1, TRN.x0 + i * STEP), z = Math.min(z1, TRN.z0 + j * STEP); T0.pos.push(x, 0, z); T0.nor.push(0, 1, 0); T0.uv.push(x, z); T0.col.push(1, 1, 1); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i; T0.idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2); }
    drape(T0, gy, -0.2, [-1e9, -1e9, 1e9, 1e9], 0.12, 36);
    const lawn = new THREE.Color('#7b9a60'), cliff = new THREE.Color('#a8997a'), sand = new THREE.Color('#d9cba3'), sst = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, keep = [];
    for (let i = 0; i < T0.pos.length / 3; i++) {
      const up = T0.pos[i * 3 + 1] + 0.2 + TRN.base, c = tmp.copy(lawn).lerp(sand, 1 - sst(0.6, 2.6, up)).lerp(cliff, 1 - sst(0.62, 0.86, T0.nor[i * 3 + 1]));
      T0.col[i * 3] = c.r; T0.col[i * 3 + 1] = c.g; T0.col[i * 3 + 2] = c.b;
    }
    for (let i = 0; i < T0.idx.length; i += 3) { const a = T0.idx[i], b = T0.idx[i + 1], c = T0.idx[i + 2]; if (Math.max(T0.pos[a * 3 + 1], T0.pos[b * 3 + 1], T0.pos[c * 3 + 1]) + 0.2 + TRN.base < 0.35) continue; keep.push(a, b, c); } // open water is left out
    T0.idx = keep;
    for (const tm of addTiles(splitMesh(T0, flatMat({ map: TEX.grass })), 'ground')) { tm.renderOrder = -3; tm.receiveShadow = true; }
    for (let i = 1; i < TL.pos.length; i += 3) TL.pos[i] = -1.5;
  }
  const landMesh = toMesh(TL, landMat); landMesh.renderOrder = -3; landMesh.receiveShadow = true; scene.add(landMesh);

  // ---------- ground cover: OSM areas, then UBC's surveyed lawns, beds and fields ----------
  const TA = buf(), woods = [], beds = [];
  for (const kind of AREA_ORDER) for (const a of D.areas) {
    if (a.k !== kind || a.p.length < 6) continue;
    jitter(AREA[kind], 0.035);
    if (kind === 'pitch' && /tennis|basketball|skate/.test(a.sp || '')) tmp.set(a.sp === 'tennis' ? '#4f8d7c' : '#9a9c9c');
    safeFlat(TA, a, tmp);
    if (kind === 'wood') woods.push(a.p);
  }
  for (const kind of ['lawn', 'wild', 'bed']) for (const s of D.soft || []) if (s.k === kind) { safeFlat(TA, s, jitter(SOFT[kind], kind === 'lawn' ? 0.02 : 0.05)); if (kind === 'bed') beds.push(s); }
  for (const f of D.fields || []) safeFlat(TA, f, jitter(FIELD[f.k] || FIELD.field, 0.02));
  layer(TA, -2, TEX.grass);

  // ---------- roads ----------
  const paths = [], vhash = new Map(), streetGrid = new Map();
  const vkey = (x, z) => Math.round(x) * 100003 + Math.round(z);
  const roadW = (r) => ROADS[r.c].w * (r.l && r.l > 2 ? 1.5 : 1) * (/^Main Mall/.test(r.n || '') ? 2.2 : 1);
  const TF = buf(), TV = buf(), TLn = buf();
  for (const cls of [4, 3, 2, 1, 0]) for (const r of D.roads) {
    if (r.c !== cls) continue;
    const p = r.p, n = p.length / 2; if (n < 2) continue;
    tmp.set(ROADS[cls].c); if (r.s) tmp.offsetHSL(0, 0, -0.08);
    addRibbon(cls >= 3 ? TF : TV, p, roadW(r), tmp);
    if (cls <= 2 && !r.s) for (const e of [0, n - 1]) addDisc(TV, p[e * 2], p[e * 2 + 1], roadW(r), tmp);
    if (cls <= 1 && !r.o) addRibbon(TLn, p, 0.08, tmp.set('#d9b23c'));
    if (cls >= 2) { const wi = paths.length; paths.push(p); for (let i = 0; i < n; i++) { const k = vkey(p[i * 2], p[i * 2 + 1]); let a = vhash.get(k); if (!a) vhash.set(k, (a = [])); a.push(wi, i); } }
    if (r.n) for (let i = 0; i < n; i++) { const k = ckey(Math.floor(p[i * 2] / 48), Math.floor(p[i * 2 + 1] / 48)); let a = streetGrid.get(k); if (!a) streetGrid.set(k, (a = [])); a.push(p[i * 2], p[i * 2 + 1], r.n); }
  }
  faceUp(TF); layer(TF, -1.8, TEX.paver);
  // paving, courts, playgrounds, ponds and pools
  const TH = buf(), TH2 = buf();
  for (const kind of ['drive', 'parking', 'gravel', 'concrete', 'paved', 'play', 'court']) for (const h of D.hard || []) if (h.k === kind) safeFlat(kind === 'paved' ? TH2 : TH, h, jitter(HARD[kind], 0.025));
  for (const w of D.water || []) safeFlat(TH, w, tmp.set('#5d9db6'));
  const waterC = (D.water || []).map((w) => centroid(w.p));
  for (const w of D.pools || []) { const c = centroid(w.p); if (w.k !== 'pool' && waterC.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < 12)) continue; safeFlat(TH, w, tmp.set(w.k === 'pool' ? '#58b7d6' : '#6fb3cf')); }
  for (const b of D.buildings) if (isCanopy(b)) safeFlat(TH2, b, tmp.set('#bdbab2'));
  layer(TH, -1.7, TEX.asphalt); layer(TH2, -1.6, TEX.paver);
  faceUp(TV); layer(TV, -1.4, TEX.asphalt);
  // painted lines: field markings, stair treads, zebra crossings, centre lines
  for (const m of D.marks || []) addRibbon(TLn, m, 0.09, tmp.set('#f4f4ee'));
  for (const s of D.stairs || []) addRibbon(TLn, s, 0.07, tmp.set('#8f887a'));
  const X = D.crossings || [];
  for (let i = 0; i < X.length; i += 4) {
    const x = X[i], z = X[i + 1], a = X[i + 2], w = X[i + 3], dx = Math.sin(a), dz = Math.cos(a), px = dz, pz = -dx;
    for (let k = -w + 0.5; k <= w - 0.4; k += 1) addRibbon(TLn, [x + px * k - dx * 1.5, z + pz * k - dz * 1.5, x + px * k + dx * 1.5, z + pz * k + dz * 1.5], 0.26, tmp.set('#eeeeea'));
  }
  faceUp(TLn); layer(TLn, -1.2);

  _mark("buildings");
  // ---------- buildings ----------
  const TW = Object.fromEntries(STYLES.map((s) => [s, buf()])), TP = buf(), TRf = buf();
  const B = D.buildings, named = [], canopies = [], TG = buf(); let lidarCount = 0;
  // ---------- hand-built landmarks: tiers measured from the laser survey, in each building's own frame (u along its long side, v across) ----------
  const landmarkKit = (b) => {
    const [ax, az, u0, v0] = b.g, C = (hex) => new THREE.Color(hex);
    const W = (u, v) => [(u + u0) * ax + (v + v0) * az, (u + u0) * az - (v + v0) * ax];
    const rect = (ua, ub, va, vb) => [...W(ua, va), ...W(ub, va), ...W(ub, vb), ...W(ua, vb)];
    const wallsOf = (style) => TW[style] || TP;
    const K = {
      b, W,
      base(y1, style, hex, roofHex = '#74787b') { addWalls(wallsOf(style), b.p, 0, y1, C(hex), false); try { addFlat(TRf, b.p, b.h || [], y1, C(roofHex)); } catch { /* */ } },
      tier(ua, ub, va, vb, y0, y1, style, hex, roofHex = '#74787b', parapet = 0.5) {
        const r = rect(ua, ub, va, vb); addWalls(wallsOf(style), r, y0, y1, C(hex), false);
        if (roofHex) addFlat(TRf, r, [], y1, C(roofHex));
        if (parapet) addWalls(TP, r, y1, y1 + parapet, C(hex).multiplyScalar(0.9), false);
      },
      drum(cu, cv, r, y0, y1, style, hex, roofHex = '#7e8486', n = 40) {
        const ring = []; for (let i = 0; i < n; i++) ring.push(...W(cu + Math.cos(i / n * 6.2832) * r, cv + Math.sin(i / n * 6.2832) * r));
        addWalls(wallsOf(style), ring, y0, y1, C(hex), false); addFlat(TRf, ring, [], y1, C(roofHex));
      },
      // a face through 3 or 4 points given as [u, v, y]
      face(T, pts, hex, up) {
        const P = pts.map(([u, v, y]) => { const w = W(u, v); return [w[0], y, w[1]]; }); if (P.length === 3) P.push(P[2]);
        const a = P[0], q = P[1], c = P[2]; let nx = (q[1] - a[1]) * (c[2] - a[2]) - (q[2] - a[2]) * (c[1] - a[1]), ny = (q[2] - a[2]) * (c[0] - a[0]) - (q[0] - a[0]) * (c[2] - a[2]), nz = (q[0] - a[0]) * (c[1] - a[1]) - (q[1] - a[1]) * (c[0] - a[0]);
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const h = up || [0, 1, 0]; if (nx * h[0] + ny * h[1] + nz * h[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const col = C(hex), cols = [], uv = []; for (const p of P) { cols.push(col.r, col.g, col.b); uv.push(p[0] + p[1], p[2] + p[1]); }
        pushQuad(T, P.flat(), nx, ny, nz, uv, cols);
      },
      // pitched roof over a rectangle; ridge runs along 'u' or 'v'
      gable(ua, ub, va, vb, eave, ridge, along, roofHex, wallHex) {
        const dirU = W(1, 0), o = W(0, 0), du = [dirU[0] - o[0], 0, dirU[1] - o[1]], dirV = W(0, 1), dv = [dirV[0] - o[0], 0, dirV[1] - o[1]], neg = (d) => [-d[0], 0, -d[2]];
        if (along === 'v') { const m = (ua + ub) / 2;
          K.face(TRf, [[ua, va, eave], [m, va, ridge], [m, vb, ridge], [ua, vb, eave]], roofHex); K.face(TRf, [[ub, va, eave], [m, va, ridge], [m, vb, ridge], [ub, vb, eave]], roofHex);
          K.face(TP, [[ua, va, eave], [ub, va, eave], [m, va, ridge]], wallHex, neg(dv)); K.face(TP, [[ua, vb, eave], [ub, vb, eave], [m, vb, ridge]], wallHex, dv);
        } else { const m = (va + vb) / 2;
          K.face(TRf, [[ua, va, eave], [ua, m, ridge], [ub, m, ridge], [ub, va, eave]], roofHex); K.face(TRf, [[ua, vb, eave], [ua, m, ridge], [ub, m, ridge], [ub, vb, eave]], roofHex);
          K.face(TP, [[ua, va, eave], [ua, vb, eave], [ua, m, ridge]], wallHex, neg(du)); K.face(TP, [[ub, va, eave], [ub, vb, eave], [ub, m, ridge]], wallHex, du);
        }
      },
      spire(cu, cv, r, y0, y1, hex) { const c = [[cu - r, cv - r], [cu + r, cv - r], [cu + r, cv + r], [cu - r, cv + r]]; for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; K.face(TRf, [[p[0], p[1], y0], [q[0], q[1], y0], [cu, cv, y1]], hex); } },
      // a free-standing box or textured panel; faces the -v side when turn = 0
      mesh(geo, mat, u, v, y, turn = 0) { const w = W(u, v), m = new THREE.Mesh(geo, mat); m.position.set(w[0], b.y + y, w[1]); m.rotation.y = Math.atan2(-az, ax) + turn; m.castShadow = m.receiveShadow = true; scene.add(m); return m; },
    };
    return K;
  };
  const LMK = [
    [/^Irving K\. Barber/, (K) => { // 1925 granite library front with its gable and twin turrets, glass wings either side
      const stone = '#aaa598', glass = '#9db3b0', slate = '#5d6266';
      K.tier(10, 137, 10, 59, 0, 16.5, 'glass', glass); K.tier(0, 10, 24, 43, 0, 21, 'glass', glass); K.tier(10, 21, 27, 45, 16.5, 21, 'glass', glass);
      K.tier(51, 111, 40, 55, 16.5, 21, 'glass', glass);
      K.tier(62, 97, 0, 10, 0, 13.5, 'stone', stone, '#6c6f70', 0.9);
      K.tier(63, 96, 12, 33, 16.5, 22.5, 'stone', stone, null, 0); K.gable(63, 96, 12, 33, 22.5, 27, 'u', slate, stone);
      K.tier(71, 88, -0.6, 12, 0, 15.5, 'stone', stone, null, 0); K.gable(71, 88, -0.6, 12, 15.5, 22, 'v', slate, stone);
      for (const u of [69.2, 89.8]) { K.tier(u - 1.7, u + 1.7, -1.6, 1.8, 0, 20, 'blank', stone, null, 0); K.spire(u, 0.1, 1.9, 20, 24.5, slate); }
      const tex = canvasTex(512, 512, (g) => {
        g.fillStyle = '#aaa598'; g.fillRect(0, 0, 512, 512);
        for (let y = 0; y < 512; y += 16) { g.fillStyle = 'rgba(40,36,30,.16)'; g.fillRect(0, y, 512, 1.5); for (let x = (y / 16) % 2 ? 20 : 0; x < 512; x += 40) g.fillRect(x, y, 1.5, 16); }
        const arch = (x, y, w, h, fill) => { g.fillStyle = '#d9d4c4'; g.beginPath(); g.moveTo(x - 6, y + h); g.lineTo(x - 6, y + w * 0.7); g.quadraticCurveTo(x - 6, y - 10, x + w / 2, y - 14); g.quadraticCurveTo(x + w + 6, y - 10, x + w + 6, y + w * 0.7); g.lineTo(x + w + 6, y + h); g.fill();
          g.fillStyle = fill; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w * 0.7); g.quadraticCurveTo(x, y, x + w / 2, y - 4); g.quadraticCurveTo(x + w, y, x + w, y + w * 0.7); g.lineTo(x + w, y + h); g.fill();
          g.fillStyle = '#d9d4c4'; g.fillRect(x + w / 2 - 2, y + 6, 4, h - 6); for (let k = y + w * 0.9; k < y + h; k += 34) g.fillRect(x, k, w, 3); };
        arch(196, 70, 120, 250, '#2d3a44'); arch(60, 150, 70, 170, '#2d3a44'); arch(382, 150, 70, 170, '#2d3a44');
        arch(216, 392, 80, 120, '#3b2c22'); g.fillStyle = '#d9d4c4'; g.fillRect(0, 372, 512, 8);
      }, false);
      K.mesh(new THREE.PlaneGeometry(16.6, 15.4), new THREE.MeshLambertMaterial({ map: tex }), 79.5, -0.68, 7.7, Math.PI);
    }],
    [/^AMS Nest/, (K) => { // glass student union: stepped blocks under a big timber roof that overhangs the plaza
      const glass = '#c9d2cf', wood = '#b68a57';
      K.base(16.5, 'glass', glass); K.tier(1, 30, 60, 110, 16.5, 22.5, 'glass', glass); K.tier(30, 52, 45, 110, 16.5, 25, 'fins', '#c2a57e', null, 0);
      K.tier(1, 52, 111, 122, 16.5, 19.5, 'panel', '#d8d9d4');
      K.mesh(new THREE.BoxGeometry(29, 0.9, 73), new THREE.MeshLambertMaterial({ color: wood }), 41, 77.5, 25.45);
      const col = new THREE.MeshLambertMaterial({ color: '#e8e6df' });
      for (let v = 46; v <= 110; v += 12.8) K.mesh(new THREE.CylinderGeometry(0.35, 0.35, 25, 8), col, 54.6, v, 12.5);
      K.mesh(new THREE.BoxGeometry(9, 3.2, 14), new THREE.MeshLambertMaterial({ color: '#8a8f92' }), 40, 80, 27.5);
    }],
    [/^Chan Centre/, (K) => { // zinc-clad concert-hall drum rising from a low base, glass lobby to one side, small drum for the studio theatre
      const zinc = '#9ba1a1';
      K.base(8.4, 'blank', '#a6abab'); K.tier(1.5, 24, 42, 63, 8.4, 13.5, 'glass', '#a9c2c0');
      K.drum(43.5, 47, 19.5, 8.4, 21.5, null, zinc); K.drum(43.5, 47, 20.1, 21.5, 22.3, null, '#868c8d', '#7e8486'); K.drum(43.5, 47, 9, 22.3, 23.6, null, '#8f9596');
      K.drum(59, 9.5, 8.6, 8.4, 11, null, zinc);
    }],
  ];
  const clockPart = B.find((b) => b.part && b.a < 40 && b.ht > 30); // the survey's clock-tower cap; the hand-built tower stands there instead
  const buildOne = (b, bi) => {
    b.cx = centroid(b.p);
    if (b === clockPart) return;
    if (b.ug) { // a parkade buried in the hillside: the ground above it (roads, garden) stays as it is; only where the slope falls away does a stone face with vehicle entrances show
      if (!TRN || B.some((o) => o !== b && !o.ug && pip(b.cx[0], b.cx[1], o.p))) { b.ht = 0; return; }
      const n = b.p.length, hs = []; for (let i = 0; i < n; i += 2) hs.push(gy(b.p[i], b.p[i + 1]));
      const sorted = [...hs].sort((a, c) => a - c), deck = sorted[Math.floor(sorted.length * 0.8)] - b.y, top = deck + 1.0; b.ht = top; b.deck = deck;
      const stone = new THREE.Color('#9b9a92'), dark = new THREE.Color('#1c1e21'), cap = new THREE.Color('#b9b7ad');
      const C4 = (c, k = 1) => [c.r * k, c.g * k, c.b * k, c.r * k, c.g * k, c.b * k, c.r, c.g, c.b, c.r, c.g, c.b];
      const conc = new THREE.Color('#c4c1b6'); let run = [], lastA = null;
      const strip = (T, q, s0, s1, y0, y1, off, col) => { const l = q.s1 - q.s0, a = (s0 - q.s0) / l, c = (s1 - q.s0) / l, xa = q.x0 + (q.x1 - q.x0) * a + q.nx * off, za = q.z0 + (q.z1 - q.z0) * a + q.nz * off, xb = q.x0 + (q.x1 - q.x0) * c + q.nx * off, zb = q.z0 + (q.z1 - q.z0) * c + q.nz * off; pushQuad(T, [xa, y0, za, xb, y0, zb, xb, y1, zb, xa, y1, za], q.nx, 0, q.nz, [0, 0, 1, 0, 1, 1, 0, 1], C4(col)); };
      const flush = () => { // a row of vehicle bays between concrete piers under a concrete fascia, along each exposed face long and tall enough to drive into
        const R = run; run = []; lastA = null; if (!R.length) return;
        const len = R.at(-1).s1, g = Math.max(...R.map((q) => q.g)), y0 = g + 0.05, y1 = Math.min(y0 + 2.7, deck - 0.9);
        if (len < 5.6 || y1 - y0 < 2.1) return;
        const m = Math.max(1, Math.round(len / 7.5)), bay = len / m, mid = R[Math.floor(R.length / 2)];
        (b.gates ||= []).push((mid.x0 + mid.x1) / 2, (mid.z0 + mid.z1) / 2, mid.nx, mid.nz, len);
        for (const q of R) {
          strip(TP, q, q.s0, q.s1, Math.min(q.g0, q.g1) - 0.6, y1 + 0.75, 0.05, conc);
          for (let j = 0; j < m; j++) { const s0 = Math.max(q.s0, j * bay + 0.55), s1 = Math.min(q.s1, (j + 1) * bay - 0.55); if (s1 - s0 > 0.05) strip(TP, q, s0, s1, y0, y1, 0.09, dark); }
        }
      };
      for (let i = 0; i < n; i += 2) {
        const ax = b.p[i], az = b.p[i + 1], bx = b.p[(i + 2) % n], bz = b.p[(i + 3) % n], L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L; let nx = uz, nz = -ux; if (pip(ax + ux * L / 2 + nx * 0.5, az + uz * L / 2 + nz * 0.5, b.p)) { nx = -nx; nz = -nz; }
        const k = Math.max(1, Math.ceil(L / 3)), ang = Math.atan2(ux, uz);
        if (lastA !== null && Math.abs(Math.atan2(Math.sin(ang - lastA), Math.cos(ang - lastA))) > 0.5) flush();
        for (let q = 0; q < k; q++) {
          const x0 = ax + ux * L * q / k, z0 = az + uz * L * q / k, x1 = ax + ux * L * (q + 1) / k, z1 = az + uz * L * (q + 1) / k;
          const g0 = Math.min(gy(x0 + nx * 1.5, z0 + nz * 1.5), gy(x0, z0)) - b.y, g1 = Math.min(gy(x1 + nx * 1.5, z1 + nz * 1.5), gy(x1, z1)) - b.y, g = Math.max(g0, g1);
          if (g > deck - 1.3) { flush(); continue; }
          const u0 = L * q / k / 3, u1 = L * (q + 1) / k / 3;
          pushQuad(TW.stone, [x0, g0 - 0.6, z0, x1, g1 - 0.6, z1, x1, top, z1, x0, top, z0], nx, 0, nz, [u0, (g0 - 0.6) / 3, u1, (g1 - 0.6) / 3, u1, top / 3, u0, top / 3], C4(stone, 0.8));
          pushQuad(TP, [x0 + nx * 0.12, top - 0.28, z0 + nz * 0.12, x1 + nx * 0.12, top - 0.28, z1 + nz * 0.12, x1 + nx * 0.12, top + 0.06, z1 + nz * 0.12, x0 + nx * 0.12, top + 0.06, z0 + nz * 0.12], nx, 0, nz, [0, 0, 1, 0, 1, 1, 0, 1], C4(cap));
          pushQuad(TP, [x0 + nx * 0.12, top + 0.06, z0 + nz * 0.12, x1 + nx * 0.12, top + 0.06, z1 + nz * 0.12, x1 - nx * 0.3, top + 0.06, z1 - nz * 0.3, x0 - nx * 0.3, top + 0.06, z0 - nz * 0.3], 0, 1, 0, [0, 0, 1, 0, 1, 1, 0, 1], C4(cap));
          pushQuad(TP, [x0 - nx * 0.3, deck - 1, z0 - nz * 0.3, x1 - nx * 0.3, deck - 1, z1 - nz * 0.3, x1 - nx * 0.3, top + 0.06, z1 - nz * 0.3, x0 - nx * 0.3, top + 0.06, z0 - nz * 0.3], -nx, 0, -nz, [0, 0, 1, 0, 1, 1, 0, 1], C4(stone, 0.9));
          addSeg(x0, z0, x1, z1);
          const s0 = run.length ? run.at(-1).s1 : 0; run.push({ x0, z0, x1, z1, nx, nz, g0, g1, g, s0, s1: s0 + L / k }); lastA = ang;
        }
      }
      flush();
      if (b.n) named.push(b);
      return;
    }
    if (isCanopy(b)) { canopies.push(b); addFlat(TG, b.p, [], 4.3, tmp.set('#8fcdb0')); return; }
    const h = b.ht;
    const wall = new THREE.Color(); let style = 'concrete';
    const hit = b.n ? NAMED.find(([re]) => re.test(b.n)) : b.t === 'transportation' ? [0, '#a3abae', 'glass'] : null;
    const plain = b.roof || b.part || (!hit && (h < 5.6 || /shed|garage|greenhouse|hut|carport|parking/.test(b.t || '')));
    if (hit) { wall.set(hit[1]); style = hit[2]; }
    else if (b.part) wall.set('#a9adb0');
    else { const set = /house|detached|terrace|residential|apartments|dormitory/.test(b.t || '') ? RESI : WALLS, pick = set[(R() * set.length) | 0]; wall.set(pick[0]); style = pick[1]; }
    wall.offsetHSL(0, 0, (R() - 0.5) * 0.05);
    const roof = new THREE.Color(b.roof ? '#8c9396' : ['#6a6e72', '#7b7e80', '#87837c', '#666a70'][(R() * 4) | 0]);
    const y0 = b.roof ? h - 0.45 : b.y0 || 0, T = plain ? TP : TW[style];
    const lmk = b.g && LMK.find(([re]) => re.test(b.n || ''));
    if (lmk) {
      lmk[1](landmarkKit(b));
      for (const ring of [b.p, ...(b.h || [])]) for (let i = 0, n = ring.length; i < n; i += 2) addSeg(ring[i], ring[i + 1], ring[(i + 2) % n], ring[(i + 3) % n]);
      const [x0, z0, x1, z1] = bboxOf(b.p);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) cell(cx, cz).b.push(bi);
      named.push(b); return;
    }
    if (b.g && opts.lidarRoofs) { // per-cell LiDAR roof (off: too noisy; clean extrusion at the LiDAR height instead)
      const G = lidarGrid(b.g), pitchedRoof = /stone|resi|brick|wood/.test(style) ? roof.set(['#6f6a62', '#7d7468', '#6a7074'][(R() * 3) | 0]) : roof;
      addLidarBuilding(TRf, T, TP, G, b.p, b.h || [], pitchedRoof, wall); lidarCount++;
      for (const ring of [b.p, ...(b.h || [])]) for (let i = 0, n = ring.length; i < n; i += 2) addSeg(ring[i], ring[i + 1], ring[(i + 2) % n], ring[(i + 3) % n]);
      const [x0, z0, x1, z1] = bboxOf(b.p);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) cell(cx, cz).b.push(bi);
      if (b.n) named.push(b);
      return;
    }
    addWalls(T, b.p, y0, h, wall, false);
    if (b.roof) { // a free-standing roof gets posts, so it never hangs in the air
      const n = b.p.length / 2, stepN = Math.max(1, Math.round(n / 8)), pc = new THREE.Color('#3a3f44');
      for (let i = 0; i < n; i += stepN) { const px = b.p[i * 2] + (b.cx[0] - b.p[i * 2]) * 0.06, pz = b.p[i * 2 + 1] + (b.cx[1] - b.p[i * 2 + 1]) * 0.06, r = 0.16; addWalls(TP, [px - r, pz - r, px + r, pz - r, px + r, pz + r, px - r, pz + r], 0, y0, pc, false); }
    }
    for (const hl of b.h || []) addWalls(T, hl, y0, h, wall, true);
    const hip = b.rs && !b.h && b.p.length <= 24 && pip(b.cx[0], b.cx[1], b.p);
    if (hip) addHipRoof(TRf, b.p, h, b.rs > 1 ? b.rs : Math.min(3, Math.sqrt(b.a) * 0.2), roof.set(['#5a4b42', '#4d4f55', '#6a5a4c', '#3f4a4a'][(R() * 4) | 0]));
    else try { addFlat(TRf, b.p, b.h || [], h, roof); } catch { /* degenerate footprint */ }
    if (!plain && !hip) { // parapet and rooftop plant
      if (b.p.length <= 80) { const pc = tmp.copy(wall).multiplyScalar(0.92).clone(); addWalls(TP, b.p, h, h + 0.5, pc, false); }
      if (b.a > 500) {
        const k = 1 + ((R() * 3) | 0);
        for (let i = 0; i < k; i++) {
          const px = b.cx[0] + (R() - 0.5) * Math.sqrt(b.a) * 0.5, pz = b.cx[1] + (R() - 0.5) * Math.sqrt(b.a) * 0.5, s = 2 + R() * 4, d = 2 + R() * 3;
          const ring = [px - s, pz - d, px + s, pz - d, px + s, pz + d, px - s, pz + d];
          if (!pip(px - s, pz - d, b.p) || !pip(px + s, pz + d, b.p) || !pip(px + s, pz - d, b.p) || !pip(px - s, pz + d, b.p)) continue;
          const c2 = new THREE.Color('#8b8f92'), top = h + 1.6 + R() * 1.8;
          addWalls(TP, ring, h, top, c2, false); addFlat(TRf, ring, [], top, c2);
        }
      }
    }
    if (!b.roof && !b.part) {
      for (const ring of [b.p, ...(b.h || [])]) for (let i = 0, n = ring.length; i < n; i += 2) addSeg(ring[i], ring[i + 1], ring[(i + 2) % n], ring[(i + 3) % n]);
      const [x0, z0, x1, z1] = bboxOf(b.p);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) cell(cx, cz).b.push(bi);
    }
    if (b.n) named.push(b);
  };
  const liftBufs = [...STYLES.map((st) => TW[st]), TP, TRf, TG];
  B.forEach((b, bi) => {
    const marks = liftBufs.map((T) => T.pos.length - 1);
    let mn = 1e9, cx = 0, cz = 0; const n = b.p.length;
    if (TRN) { for (let i = 0; i < n; i += 2) { const ax = b.p[i], az = b.p[i + 1], bx = b.p[(i + 2) % n], bz = b.p[(i + 3) % n], k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4)); cx += ax; cz += az; for (let q = 0; q < k; q++) mn = Math.min(mn, gy(ax + (bx - ax) * q / k, az + (bz - az) * q / k)); } mn = Math.min(mn, gy(cx / (n / 2), cz / (n / 2))); }
    b.y = TRN ? mn : 0; buildOne(b, bi); // stands on the lowest ground it touches; the uphill side is simply set into the slope
    if (TRN) liftSince(liftBufs, marks, b.y, 1.5);
  });
  const insideBuilding = (x, z) => {
    const c = grid.get(ckey(Math.floor(x / CELL), Math.floor(z / CELL))); if (!c) return null;
    for (const bi of c.b) { const b = B[bi]; if (b.ug) continue; if (pip(x, z, b.p) && !(b.h || []).some((h) => pip(x, z, h))) return b; }
    return null;
  };

  _mark("fences");
  // ---------- fences, railings, walls, hedges ----------
  const TFr = buf(), TFc = buf();
  const fenceQuad = (T, ax, az, bxx, bzz, h, u0, period) => {
    const dx = bxx - ax, dz = bzz - az, L = Math.hypot(dx, dz), b = T.pos.length / 3, nx = dz / L, nz = -dx / L;
    const ya = gy(ax, az), yb = gy(bxx, bzz); T.pos.push(ax, ya, az, bxx, yb, bzz, bxx, yb + h, bzz, ax, ya + h, az); T.nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    T.uv.push(u0 / period, 0, (u0 + L) / period, 0, (u0 + L) / period, 1, u0 / period, 1); T.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); return L;
  };
  // a wall or railing mapped straight across a carriageway is a mapping slip: leave a gap the width of the road
  const carGrid = new Map(), CG = 24;
  for (const r of D.roads) if (r.c <= 2 && !r.s) for (let i = 0; i + 3 < r.p.length; i += 2) {
    const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3], w = roadW(r);
    for (let cx = Math.floor((Math.min(ax, bx) - w) / CG); cx <= Math.floor((Math.max(ax, bx) + w) / CG); cx++) for (let cz = Math.floor((Math.min(az, bz) - w) / CG); cz <= Math.floor((Math.max(az, bz) + w) / CG); cz++) { const k = ckey(cx, cz); let c = carGrid.get(k); if (!c) carGrid.set(k, (c = [])); c.push(ax, az, bx, bz, w); }
  }
  const segD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
  const onCarriageway = (ax, az, bx, bz) => {
    const c = carGrid.get(ckey(Math.floor((ax + bx) / 2 / CG), Math.floor((az + bz) / 2 / CG))); if (!c) return false;
    for (let i = 0; i < c.length; i += 5) {
      const rx = c[i], rz = c[i + 1], sx = c[i + 2], sz = c[i + 3];
      const d1 = (bx - ax) * (rz - az) - (bz - az) * (rx - ax), d2 = (bx - ax) * (sz - az) - (bz - az) * (sx - ax), d3 = (sx - rx) * (az - rz) - (sz - rz) * (ax - rx), d4 = (sx - rx) * (bz - rz) - (sz - rz) * (bx - rx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true; // crosses the centre line
      if (segD((ax + bx) / 2, (az + bz) / 2, rx, rz, sx, sz) < c[i + 4] * 0.55) return true; // or lies in the middle of the lane
    }
    return false;
  };
  let barrierCuts = 0; setTimeout(() => console.log("barrier pieces removed from roads:", barrierCuts), 0);
  for (const f of D.barriers || []) {
    const p = f.p, h = FENCE_H[f.k] || 1.1;
    let u = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bxx = p[i + 2], bzz = p[i + 3], L = Math.hypot(bxx - ax, bzz - az); if (L < 0.05) continue;
      if (insideBuilding((ax + bxx) / 2, (az + bzz) / 2)) continue;
      if (onCarriageway(ax, az, bxx, bzz) || (opts.skipBarrier && opts.skipBarrier(ax, az, bxx, bzz, f.k))) { barrierCuts++; continue; } // opts.skipBarrier: a caller such as kart mode can clear its own course
      if (f.k === 'rail') u += fenceQuad(TFr, ax, az, bxx, bzz, h, u, 2);
      else if (f.k === 'chain') u += fenceQuad(TFc, ax, az, bxx, bzz, h, u, 3);
      else {
        const w = f.k === 'hedge' ? 0.5 : 0.17, nx = ((bzz - az) / L) * w, nz = (-(bxx - ax) / L) * w, ring = [ax + nx, az + nz, bxx + nx, bzz + nz, bxx - nx, bzz - nz, ax - nx, az - nz];
        const c = f.k === 'hedge' ? jitter('#46683f', 0.05).clone() : new THREE.Color('#b3ada0');
        const fm = [TP.pos.length - 1, TRf.pos.length - 1]; addWalls(TP, ring, 0, h, c, false); addFlat(TRf, ring, [], h, c); if (TRN) [TP, TRf].forEach((T, k) => { for (let j = fm[k] + 2; j < T.pos.length; j += 3) T.pos[j] = (T.pos[j] === 0 ? -0.6 : T.pos[j]) + gy(T.pos[j - 1], T.pos[j + 1]); }); // walls and hedges follow the slope
      }
      addSeg(ax, az, bxx, bzz, h);
    }
  }
  const railTex = canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.fillStyle = '#2b2f33'; g.fillRect(0, 0, 64, 5); g.fillRect(0, 52, 64, 4); for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, x ? 2 : 5, 64); });
  const chainTex = canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.strokeStyle = 'rgba(150,158,162,1)'; g.lineWidth = 1.2; for (let i = -64; i < 128; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.stroke(); g.beginPath(); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); } g.fillStyle = '#7d8589'; g.fillRect(0, 0, 64, 3); g.fillRect(0, 61, 64, 3); g.fillRect(0, 0, 4, 64); });
  for (const [T, tex] of [[TFr, railTex], [TFc, chainTex]]) if (T.pos.length) addTiles(splitMesh(T, new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.35, side: THREE.DoubleSide })), 'small');

  const winMats = STYLES.map((s) => new THREE.MeshLambertMaterial({ vertexColors: true, map: facadeTex(s, false), emissiveMap: facadeTex(s, true), emissive: 0xffffff, emissiveIntensity: 0 }));
  const solid = [...STYLES.flatMap((s, i) => splitMesh(TW[s], winMats[i])), ...splitMesh(TP, flatMat({ map: TEX.plaster })), ...splitMesh(TRf, flatMat({ map: TEX.gravel }))];
  for (const m of addTiles(solid, 'far')) m.castShadow = m.receiveShadow = true;
  if (TG.pos.length) { const m = toMesh(TG, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.82, side: THREE.DoubleSide })); m.castShadow = true; scene.add(m); }

  // ---------- 2D map + occupancy mask ----------
  const MS = 0.5, mw = Math.ceil((bx1 - bx0) * MS), mh = Math.ceil((bz1 - bz0) * MS);
  const mk = () => { const c = document.createElement('canvas'); c.width = mw; c.height = mh; const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(MS, 0, 0, MS, -bx0 * MS, -bz0 * MS); return [c, g]; };
  const poly = (g, p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); };
  const line = (g, p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); };
  const [mapCanvas, mg] = mk(), [, kg] = mk();
  mg.fillStyle = '#a9cfe0'; mg.fillRect(bx0, bz0, bx1 - bx0, bz1 - bz0);
  mg.fillStyle = '#e4ead9'; poly(mg, land); mg.fill();
  const MAPC = { grass: '#cfe3b8', farm: '#dbe0b4', wood: '#b4d3a4', scrub: '#c3d8ae', sand: '#efe4bf', garden: '#c4e0b0', pitch: '#b5dba2', parking: '#dcdcdc', plaza: '#eee8da', water: '#a9cfe0' };
  for (const kind of AREA_ORDER) for (const a of D.areas) if (a.k === kind && a.p.length >= 6) { mg.fillStyle = MAPC[kind]; poly(mg, a.p); mg.fill(); }
  for (const s of D.soft || []) { mg.fillStyle = s.k === 'lawn' ? '#cfe6b6' : '#b9d6a3'; poly(mg, s.p); mg.fill(); }
  for (const f of D.fields || []) { mg.fillStyle = f.k === 'track' ? '#e0b9a8' : f.k === 'concrete' || f.k === 'play' ? '#e3ddd0' : '#b5dba2'; poly(mg, f.p); mg.fill(); }
  kg.fillStyle = '#000'; kg.fillRect(bx0, bz0, bx1 - bx0, bz1 - bz0);
  kg.strokeStyle = kg.fillStyle = '#f00'; mg.lineCap = mg.lineJoin = kg.lineCap = kg.lineJoin = 'round';
  for (const cls of [4, 3]) for (const r of D.roads) if (r.c === cls) { mg.strokeStyle = '#f3ecdc'; mg.lineWidth = ROADS[cls].w * 2 + 0.6; line(mg, r.p); mg.stroke(); }
  for (const h of D.hard || []) { mg.fillStyle = h.k === 'court' ? '#a9d3c4' : h.k === 'drive' || h.k === 'parking' ? '#e4e4e4' : '#f1eadb'; poly(mg, h.p); mg.fill(); poly(kg, h.p); kg.fill(); }
  for (const w of [...(D.water || []), ...(D.pools || [])]) { mg.fillStyle = '#a9cfe0'; poly(mg, w.p); mg.fill(); poly(kg, w.p); kg.fill(); }
  for (const cls of [2, 1, 0]) for (const r of D.roads) if (r.c === cls) { mg.strokeStyle = '#ffffff'; mg.lineWidth = ROADS[cls].w * 2 + 2; line(mg, r.p); mg.stroke(); }
  for (const r of D.roads) { kg.lineWidth = ROADS[r.c].w * 2 + 3; line(kg, r.p); kg.stroke(); }
  mg.strokeStyle = 'rgba(255,255,255,.9)'; mg.lineWidth = 0.5; for (const m of D.marks || []) { line(mg, m); mg.stroke(); }
  for (const a of D.areas) if (a.k === 'water' || a.k === 'pitch' || a.k === 'parking' || a.k === 'plaza') { poly(kg, a.p); kg.fill(); }
  for (const f of D.fields || []) { poly(kg, f.p); kg.fill(); }
  mg.fillStyle = '#c9bfae'; mg.strokeStyle = '#a99f8f'; mg.lineWidth = 0.8;
  for (const b of B) { if (b.part || b.ug) continue; poly(mg, b.p); mg.fill(); mg.stroke(); kg.lineWidth = 5; poly(kg, b.p); kg.fill(); kg.stroke(); }
  const mask = kg.getImageData(0, 0, mw, mh).data;
  const blocked = (x, z) => { const px = Math.floor((x - bx0) * MS), pz = Math.floor((z - bz0) * MS); return px < 0 || pz < 0 || px >= mw || pz >= mh ? false : mask[(pz * mw + px) * 4] > 60; };

  // ---------- instancing ----------
  const dummy = new THREE.Object3D();
  // big sets are split into ground tiles so the renderer can skip tiles that are off screen or far away
  const TILE = 200;
  function instances(geo, list, stride, o = {}) {
    const n = list.length / stride; if (!n) return null;
    const mat = o.mat || new THREE.MeshLambertMaterial({ vertexColors: true }), c = new THREE.Color(), groups = new Map(), tiled = n > 300;
    for (let i = 0; i < n; i++) { const k = tiled ? Math.floor(list[i * stride] / TILE) * 4096 + Math.floor(list[i * stride + 1] / TILE) : 0; let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(i); }
    for (const ids of groups.values()) {
      const m = new THREE.InstancedMesh(geo, mat, ids.length);
      ids.forEach((i, j) => {
        const x = list[i * stride], z = list[i * stride + 1];
        dummy.position.set(x, (o.y || 0) + gy(x, z), z); dummy.rotation.set(0, o.rot ? list[i * stride + o.rot] + (o.turn || 0) : o.spin ? R() * 6.28 : 0, 0);
        const s = o.scale ? list[i * stride + o.scale] : 1;
        if (o.stretch) dummy.scale.set(1, 1, list[i * stride + o.stretch]); else dummy.scale.set(s, o.squash ? s * (0.9 + R() * 0.3) : s, s);
        dummy.updateMatrix(); m.setMatrixAt(j, dummy.matrix);
        if (o.tints) m.setColorAt(j, c.set(o.tints[(R() * o.tints.length) | 0]));
        if (o.collide) addCircle(x, z, o.collide * s);
      });
      m.computeBoundingSphere(); m.castShadow = o.cast !== false; m.receiveShadow = true; scene.add(m);
      let lo = null;
      if (tiled && o.lod) { // same instances with a cheap shape, shown instead once the tile is far away
        lo = new THREE.InstancedMesh(o.lod, mat, ids.length); lo.instanceMatrix = m.instanceMatrix; if (m.instanceColor) lo.instanceColor = m.instanceColor;
        lo.boundingSphere = m.boundingSphere; lo.castShadow = false; lo.receiveShadow = true; lo.visible = false; scene.add(lo);
      }
      if (tiled) tiles.push({ m, lo, x: m.boundingSphere.center.x, z: m.boundingSphere.center.z, r: m.boundingSphere.radius, kind: o.far ? 'far' : 'small' });
    }
    return null;
  }
  // hide tiles beyond the draw distance (small props sooner than trees)
  const cull = (px, pz, dist, lod = 170) => { for (const t of tiles) { const d = Math.hypot(t.x - px, t.z - pz) - t.r, on = d < (t.kind === 'small' ? Math.min(dist, 320) : t.kind === 'ground' ? dist * 1.6 + 200 : dist); if (t.lo) { t.m.visible = on && d < lod; t.lo.visible = on && d >= lod; } else t.m.visible = on; } };

  // ---------- trees ----------
  const conifers = [], leafy = [], cherry = [], deep = [];
  if (typeof D.trees === 'string') { // packed: x, z (int16 decimetres), kind, scale x 50
    const raw = atob(D.trees), n = raw.length / 6, a = new Array(n * 4);
    for (let i = 0, o = 0; i < n; i++, o += 6) { let x = raw.charCodeAt(o) | (raw.charCodeAt(o + 1) << 8), z = raw.charCodeAt(o + 2) | (raw.charCodeAt(o + 3) << 8); if (x > 32767) x -= 65536; if (z > 32767) z -= 65536; a[i * 4] = x / 10; a[i * 4 + 1] = z / 10; a[i * 4 + 2] = raw.charCodeAt(o + 4); a[i * 4 + 3] = raw.charCodeAt(o + 5) / 50; }
    D.trees = a;
  }
  const TD = D.trees || [];
  for (let i = 0; i < TD.length; i += 4) { const x = TD[i], z = TD[i + 1]; if (insideBuilding(x, z)) continue; [conifers, leafy, cherry, deep][TD[i + 2]].push(x, z, TD[i + 3]); }
  const surveyed = (conifers.length + leafy.length + cherry.length) / 3;
  let woodArea = 0; for (const w of woods) woodArea += Math.abs(ringArea(w));
  const step = Math.max(8.5, Math.sqrt(woodArea / 15000));
  if (!D.meta.lidarTrees) for (const w of woods) {
    const [x0, z0, x1, z1] = bboxOf(w);
    for (let x = x0; x < x1; x += step) for (let z = z0; z < z1; z += step) {
      const px = x + R() * step, pz = z + R() * step;
      if (pip(px, pz, w) && !blocked(px, pz) && pip(px, pz, land)) (R() < 0.82 ? conifers : leafy).push(px, pz, 1.3 + R() * 1.5);
    }
  }
  const coniferGeo = merge([cy(0.22, 0.34, 3.2, 0, 1.6, 0, '#5c4433', 6), part(new THREE.ConeGeometry(2.5, 5.5, 7), '#2f5a3c', MX(0, 5.2, 0)), part(new THREE.ConeGeometry(1.9, 4.6, 7), '#356644', MX(0, 8.2, 0)), part(new THREE.ConeGeometry(1.2, 3.6, 7), '#3d7350', MX(0, 10.8, 0))]);
  const leafyGeo = merge([cy(0.2, 0.3, 3.4, 0, 1.7, 0, '#6a5140', 6), part(new THREE.IcosahedronGeometry(2.6, 0), '#6f9a54', MX(0, 5.2, 0, 0, 0, 0, 0.85)), part(new THREE.IcosahedronGeometry(1.7, 0), '#7ca95e', MX(1.1, 6.6, 0.5, 0, 0, 0, 0.85))]);
  const month = new Date().getMonth(), blossom = month === 2 || month === 3;
  const cherryGeo = merge([cy(0.18, 0.28, 2.6, 0, 1.3, 0, '#4f3b33', 6), part(new THREE.IcosahedronGeometry(2.7, 0), blossom ? '#f3bcd0' : '#7d9c58', MX(0, 4.2, 0, 0, 0, 0, 0.7)), part(new THREE.IcosahedronGeometry(1.8, 0), blossom ? '#f7cfdd' : '#8aa862', MX(-1.2, 4.9, 0.6, 0, 0, 0, 0.7))]);
  const coniferLo = merge([cy(0.25, 0.36, 3, 0, 1.5, 0, '#5c4433', 4), part(new THREE.ConeGeometry(2.4, 9.6, 5), '#33603f', MX(0, 7.6, 0))]);
  const leafyLo = merge([cy(0.22, 0.3, 3.4, 0, 1.7, 0, '#6a5140', 4), part(new THREE.IcosahedronGeometry(2.9, 0), '#739f57', MX(0.3, 5.6, 0.1, 0, 0, 0, 0.85))]);
  const cherryLo = merge([cy(0.2, 0.28, 2.6, 0, 1.3, 0, '#4f3b33', 4), part(new THREE.IcosahedronGeometry(3, 0), blossom ? '#f3bcd0' : '#7d9c58', MX(-0.3, 4.4, 0.2, 0, 0, 0, 0.7))]);
  instances(merge([cy(0.25, 0.36, 3, 0, 1.5, 0, '#5c4433', 5), part(new THREE.ConeGeometry(2.5, 7, 6), '#2c5539', MX(0, 5.6, 0)), part(new THREE.ConeGeometry(1.5, 5, 6), '#356644', MX(0, 10, 0))]), deep, 3, { far: 1, lod: coniferLo, scale: 2, spin: 1, squash: 1, collide: 0.3, tints: ['#ffffff', '#e6f0e2', '#d6e6d4', '#f2f4e4'] });
  instances(coniferGeo, conifers, 3, { far: 1, lod: coniferLo, scale: 2, spin: 1, squash: 1, collide: 0.3, tints: ['#ffffff', '#e6f0e2', '#d6e6d4', '#f2f4e4'] });
  instances(leafyGeo, leafy, 3, { far: 1, lod: leafyLo, scale: 2, spin: 1, squash: 1, collide: 0.3, tints: ['#ffffff', '#f0e9c8', '#e9d0a0', '#dfeccb', '#f3c9a0'] });
  instances(cherryGeo, cherry, 3, { far: 1, lod: cherryLo, scale: 2, spin: 1, squash: 1, collide: 0.25 });
  // shrubs in planting beds
  const shrubs = [];
  for (const b of beds) {
    const a = Math.abs(ringArea(b.p)), n = Math.min(34, a / 11), [x0, z0, x1, z1] = bboxOf(b.p);
    for (let i = 0; i < n && shrubs.length < 3 * 16000; i++) { const px = x0 + R() * (x1 - x0), pz = z0 + R() * (z1 - z0); if (pip(px, pz, b.p) && !(b.h || []).some((h) => pip(px, pz, h)) && !insideBuilding(px, pz)) shrubs.push(px, pz, 0.6 + R() * 0.9); }
  }
  instances(merge([part(new THREE.IcosahedronGeometry(0.62, 0), '#4f7a44', MX(0, 0.4, 0, 0, 0, 0, 0.75))]), shrubs, 3, { scale: 2, spin: 1, squash: 1, cast: false, tints: ['#ffffff', '#dfeecf', '#c8e0c0', '#f0e6c0', '#e8c8c0', '#cfe6d8'] });

  // ---------- street furniture ----------
  const Pp = D.props || {};
  const DK = '#2d3135', WD = '#8a623f', GY = '#8d9499', WH = '#f2f2ee';
  instances(merge([bx(1.6, 0.06, 0.45, 0, 0.45, 0, WD), bx(1.6, 0.4, 0.05, 0, 0.78, -0.2, WD), bx(0.06, 0.45, 0.4, -0.7, 0.22, 0, DK), bx(0.06, 0.45, 0.4, 0.7, 0.22, 0, DK)]), Pp.bench || [], 3, { rot: 2 });
  instances(merge([cy(0.06, 0.08, 4.3, 0, 2.15, 0, DK, 6), bx(0.42, 0.1, 0.42, 0, 4.36, 0, DK), cy(0.12, 0.12, 0.2, 0, 0.1, 0, DK, 6)]), Pp.lamp || [], 2, { collide: 0.12, cast: false });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#e8e6dc' });
  instances(new THREE.SphereGeometry(0.17, 8, 6), Pp.lamp || [], 2, { y: 4.2, mat: glowMat, cast: false });
  const hoopU = (z) => [bx(0.05, 0.8, 0.05, -0.25, 0.4, z, GY), bx(0.05, 0.8, 0.05, 0.25, 0.4, z, GY), bx(0.55, 0.05, 0.05, 0, 0.8, z, GY)];
  instances(merge([...hoopU(-0.8), ...hoopU(0), ...hoopU(0.8)]), Pp.bike || [], 3, { rot: 2, cast: false });
  instances(merge([cy(0.27, 0.24, 0.9, 0, 0.45, 0, '#2f4a3a', 8), cy(0.29, 0.29, 0.06, 0, 0.93, 0, DK, 8)]), Pp.bin || [], 2, { cast: false });
  instances(merge([bx(3.4, 0.1, 1.6, 0, 2.45, 0, '#3a4046'), bx(3.3, 1.9, 0.05, 0, 1.25, -0.72, '#a9c3cc'), ...[[-1.6, -0.7], [1.6, -0.7], [-1.6, 0.7], [1.6, 0.7]].map(([x, z]) => bx(0.08, 2.4, 0.08, x, 1.2, z, DK)), bx(2.4, 0.06, 0.4, 0, 0.5, -0.45, WD), cy(0.04, 0.04, 2.8, 2.3, 1.4, 0.6, GY, 6), bx(0.5, 0.5, 0.05, 2.3, 2.6, 0.6, '#1f5fa8')]), Pp.bus || [], 3, { rot: 2 });
  instances(merge([cy(0.1, 0.12, 2.7, 0, 1.35, 0, '#1d4fa3', 8), bx(0.3, 0.45, 0.2, 0, 1.3, 0.12, '#f2c14e'), cy(0.12, 0.12, 0.22, 0, 2.82, 0, '#7fb6ff', 8)]), Pp.phone || [], 2, { collide: 0.15 });
  instances(merge([cy(0.13, 0.15, 0.6, 0, 0.3, 0, '#c8281e', 8), cy(0.09, 0.13, 0.14, 0, 0.67, 0, '#c8281e', 8), cy(0.05, 0.05, 0.42, 0, 0.42, 0, '#d9c13a', 6, 0, Math.PI / 2)]), Pp.hydrant || [], 2, { cast: false });
  instances(merge([cy(0.085, 0.1, 0.95, 0, 0.475, 0, '#33383d', 8), cy(0.09, 0.09, 0.1, 0, 0.82, 0, '#d9c13a', 8)]), Pp.bollard || [], 2, { collide: 0.12, cast: false });
  instances(merge([cy(0.035, 0.035, 2.3, 0, 1.15, 0, GY, 6), cy(0.33, 0.33, 0.04, 0, 2.2, 0, '#c8281e', 8, Math.PI / 2), cy(0.26, 0.26, 0.05, 0, 2.2, 0, '#e9e9e9', 8, Math.PI / 2), cy(0.24, 0.24, 0.06, 0, 2.2, 0, '#c8281e', 8, Math.PI / 2)]), Pp.stop || [], 3, { rot: 2, cast: false });
  instances(merge([bx(1.8, 0.06, 0.8, 0, 0.75, 0, WD), bx(1.8, 0.05, 0.28, 0, 0.45, 0.7, WD), bx(1.8, 0.05, 0.28, 0, 0.45, -0.7, WD), bx(0.08, 0.75, 1.5, -0.7, 0.37, 0, DK), bx(0.08, 0.75, 1.5, 0.7, 0.37, 0, DK)]), Pp.picnic || [], 3, { rot: 2 });
  instances(merge([bx(0.9, 0.5, 0.9, 0, 0.25, 0, '#b7b2a6'), part(new THREE.OctahedronGeometry(0.6, 0), '#8a6a3c', MX(0, 1.25, 0, 0.5, 0.3, 0, 1.4))]), Pp.art || [], 2, { collide: 0.6, spin: 1 });
  instances(merge([bx(0.5, 1.15, 0.5, 0, 0.58, 0, '#c8281e'), bx(0.56, 0.08, 0.56, 0, 1.19, 0, '#8f1c15')]), Pp.post || [], 2, { collide: 0.35 });
  instances(merge([bx(0.07, 1.9, 0.07, -0.55, 0.95, 0, DK), bx(0.07, 1.9, 0.07, 0.55, 0.95, 0, DK), bx(1.2, 0.85, 0.06, 0, 1.4, 0, '#0c2340'), bx(1.05, 0.5, 0.07, 0, 1.36, 0.005, '#e9e6dc')]), Pp.info || [], 3, { rot: 2, cast: false });
  instances(merge([cy(0.07, 0.1, 11, 0, 5.5, 0, '#e3e3e3', 8), bx(1.7, 1, 0.03, 0.9, 10.3, 0, '#0c2340')]), Pp.flag || [], 2, { collide: 0.15 });
  instances(merge([cy(0.09, 0.11, 5.2, 0, 2.6, 0, DK, 8), bx(0.34, 1, 0.3, 0, 4.6, 0.2, '#22262a'), bx(0.2, 0.2, 0.04, 0, 4.92, 0.36, '#d33a2c'), bx(0.2, 0.2, 0.04, 0, 4.6, 0.36, '#e0b030'), bx(0.2, 0.2, 0.04, 0, 4.28, 0.36, '#3aa655')]), Pp.signal || [], 2, { collide: 0.15, spin: 1 });

  // ---------- road signs and street lighting, placed by the rules a road crew follows ----------
  {
    const SG = '#9aa0a4', BLUE = '#1c4f9c', RED = '#c8281e', YG = '#d7e23a';
    const post = (h) => cy(0.035, 0.035, h, 0, h / 2, 0, SG, 6);
    const onLand = (x, z) => pip(x, z, land); const free = (x, z) => onLand(x, z) && !insideBuilding(x, z) && !onCarriageway(x - 0.2, z, x + 0.2, z);
    const taken = new Map(), claim = (x, z, r = 3) => { const k = ckey(Math.round(x / r), Math.round(z / r)); if (taken.has(k)) return false; taken.set(k, 1); return true; };
    const car = D.roads.filter((r) => r.c <= 2 && !r.s);
    // street-name blades where two differently named streets meet
    const nodes = new Map();
    for (const r of car) if (r.n) { const n = r.p.length / 2, nm = r.n.split(' - ')[0]; for (let i = 0; i < n; i++) { const k = vkey(r.p[i * 2], r.p[i * 2 + 1]); let e = nodes.get(k); if (!e) nodes.set(k, (e = { x: r.p[i * 2], z: r.p[i * 2 + 1], names: new Set(), dirs: [], w: 0 })); e.names.add(nm); e.w = Math.max(e.w, roadW(r)); if (i > 0) e.dirs.push(Math.atan2(r.p[i * 2 - 2] - e.x, r.p[i * 2 - 1] - e.z)); if (i < n - 1) e.dirs.push(Math.atan2(r.p[i * 2 + 2] - e.x, r.p[i * 2 + 3] - e.z)); } }
    const blades = [];
    for (const e of nodes.values()) {
      if (e.names.size < 2 || e.dirs.length < 3) continue;
      const d = [...e.dirs].sort((a, c) => a - c); let best = 0, gap = 0; // stand in the widest corner
      for (let i = 0; i < d.length; i++) { const g = (i + 1 < d.length ? d[i + 1] : d[0] + 6.2832) - d[i]; if (g > gap && g < 4.2) { gap = g; best = d[i] + g / 2; } }
      if (!gap) continue;
      const rr = (e.w + 1.6) / Math.max(0.5, Math.sin(Math.min(gap, 3.1416) / 2)), x = e.x + Math.sin(best) * Math.min(rr, 12), z = e.z + Math.cos(best) * Math.min(rr, 12);
      if (free(x, z) && claim(x, z, 14)) blades.push(x, z, d[0]);
    }
    instances(merge([post(3.1), bx(0.95, 0.2, 0.03, 0, 2.95, 0, BLUE), bx(0.03, 0.2, 0.95, 0, 2.72, 0, BLUE), bx(0.85, 0.05, 0.035, 0, 2.95, 0, WH), bx(0.035, 0.05, 0.85, 0, 2.72, 0, WH)]), blades, 3, { rot: 2, cast: false });
    // pedestrian-crossing signs beside zebra crossings on real carriageways
    const pedX = [];
    for (let i = 0; i < X.length; i += 4) {
      const x = X[i], z = X[i + 1], a = X[i + 2], w = X[i + 3]; if (w < 2.6 || !onCarriageway(x - Math.cos(a) * 0.5, z + Math.sin(a) * 0.5, x + Math.cos(a) * 0.5, z - Math.sin(a) * 0.5)) continue;
      const dx = Math.sin(a), dz = Math.cos(a), px = dz, pz = -dx;
      for (const sd of [1, -1]) { const sx = x + px * (w + 1.1) * sd - dx * 2.3 * sd, sz = z + pz * (w + 1.1) * sd - dz * 2.3 * sd; if (free(sx, sz) && claim(sx, sz, 5)) pedX.push(sx, sz, Math.atan2(-dx * sd, -dz * sd)); }
    }
    instances(merge([post(2.9), bx(0.62, 0.62, 0.03, 0, 2.55, 0.02, YG), bx(0.5, 0.5, 0.035, 0, 2.55, 0.022, '#f4f4ee'), bx(0.1, 0.26, 0.04, 0, 2.5, 0.024, DK), cy(0.06, 0.06, 0.04, 0, 2.7, 0.024, DK, 6, Math.PI / 2)]), pedX, 3, { rot: 2, cast: false });
    // do-not-enter at the far end of one-way lanes, speed limits and tall cobra-head lights along the main roads
    const noEntry = [], speed = [], cobra = [];
    const lampNear = new Set(); for (let i = 0; i + 1 < (Pp.lamp || []).length; i += 2) lampNear.add(ckey(Math.round(Pp.lamp[i] / 10), Math.round(Pp.lamp[i + 1] / 10)));
    for (const r of car) {
      const p = r.p, n = p.length / 2, w = roadW(r), loop = n > 3 && Math.hypot(p[0] - p[n * 2 - 2], p[1] - p[n * 2 - 1]) < 0.06;
      let len = 0; for (let i = 0; i + 3 < p.length; i += 2) len += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (r.o && !loop && len > 14 && r.c === 2) { const i = n - 1, dx = p[i * 2] - p[i * 2 - 2], dz = p[i * 2 + 1] - p[i * 2 - 1], l = Math.hypot(dx, dz) || 1, x = p[i * 2] - dx / l * 1.5 + dz / l * (w + 0.7), z = p[i * 2 + 1] - dz / l * 1.5 - dx / l * (w + 0.7); if (free(x, z) && claim(x, z, 4)) noEntry.push(x, z, Math.atan2(dx, dz)); }
      const main = r.c === 0 || /Marine Drive|Wesbrook Mall|Chancellor|16th Avenue|University Boulevard/.test(r.n || '');
      if (!(main || r.c === 1 && r.n) || loop) continue;
      let acc = (Math.abs(p[0] * 7 + p[1] * 13) % 40), side = 1;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, l = Math.hypot(dx, dz); if (l < 0.1) continue;
        for (let t = (main ? 46 : 190) - acc % (main ? 46 : 190); t < l; t += main ? 46 : 190) {
          const cx = ax + dx / l * t, cz = az + dz / l * t;
          if (main) { const x = cx + dz / l * (w + 1.3) * side, z = cz - dx / l * (w + 1.3) * side; if (free(x, z) && !lampNear.has(ckey(Math.round(x / 10), Math.round(z / 10))) && claim(x, z, 12)) cobra.push(x, z, Math.atan2(-dz * side, dx * side)); side = -side; }
          if (!main || Math.floor((acc + t) / 46) % 5 === 0) { const x = cx + dz / l * (w + 0.9), z = cz - dx / l * (w + 0.9); if (free(x, z) && claim(x, z, 5)) speed.push(x, z, Math.atan2(-dx, -dz)); }
        }
        acc += l;
      }
    }
    instances(merge([post(2.5), cy(0.32, 0.32, 0.03, 0, 2.2, 0.02, RED, 12, Math.PI / 2), bx(0.46, 0.1, 0.04, 0, 2.2, 0.03, WH)]), noEntry, 3, { rot: 2, cast: false });
    instances(merge([post(2.7), bx(0.5, 0.66, 0.03, 0, 2.35, 0.02, WH), bx(0.42, 0.04, 0.035, 0, 2.62, 0.022, DK), bx(0.26, 0.2, 0.035, 0, 2.38, 0.022, DK), bx(0.42, 0.04, 0.035, 0, 2.1, 0.022, DK)]), speed, 3, { rot: 2, cast: false });
    instances(merge([cy(0.08, 0.13, 9, 0, 4.5, 0, SG, 8), bx(0.09, 0.09, 2.4, 0, 8.95, 1.15, SG), bx(0.3, 0.14, 0.75, 0, 8.93, 2.3, '#5d6468'), bx(0.2, 0.03, 0.5, 0, 8.85, 2.3, '#f3efd8')]), cobra, 3, { rot: 2, collide: 0.15, cast: false });
    // parking: a blue P pylon at each parkade mouth and car-park entrance, yellow guard rails between parkade bays
    const pyl = [], pSign = [], guard = [];
    for (const b of B) if (b.gates) for (let i = 0; i < b.gates.length; i += 5) {
      const [x, z, nx, nz, len] = b.gates.slice(i, i + 5);
      if (i === 0) { const sx = x + nx * 7 - nz * 2, sz = z + nz * 7 + nx * 2; if (onLand(sx, sz) && !insideBuilding(sx, sz)) pyl.push(sx, sz, Math.atan2(nx, nz)); }
      const m = Math.max(1, Math.floor(len / 9)); for (let q = 0; q <= m; q++) { const t = (q / m - 0.5) * len; guard.push(x - nz * t + nx * 1.6, z + nx * t + nz * 1.6, Math.atan2(nx, nz)); }
    }
    for (const h of [...(D.hard || []), ...D.areas]) if (h.k === 'parking' && h.p.length >= 8) {
      let best = null, bd = 30; for (let i = 0; i < h.p.length; i += 2) for (const r of car) if (r.c <= 1) for (let j = 0; j < r.p.length; j += 2) { const d = Math.hypot(r.p[j] - h.p[i], r.p[j + 1] - h.p[i + 1]); if (d < bd) { bd = d; best = [h.p[i], h.p[i + 1], r.p[j], r.p[j + 1]]; } }
      if (best && free(best[0], best[1]) && claim(best[0], best[1], 25)) pSign.push(best[0], best[1], Math.atan2(best[2] - best[0], best[3] - best[1]));
    }
    const P = (y, z) => [bx(0.07, 0.34, 0.02, -0.08, y, z, WH), bx(0.2, 0.06, 0.02, 0.02, y + 0.14, z, WH), bx(0.2, 0.06, 0.02, 0.02, y, z, WH), bx(0.06, 0.2, 0.02, 0.1, y + 0.07, z, WH)];
    instances(merge([bx(0.75, 3.6, 0.22, 0, 1.8, 0, WH), bx(0.75, 0.9, 0.24, 0, 3.15, 0, BLUE), ...P(3.1, 0.125), ...P(3.1, -0.125), bx(0.6, 1.5, 0.23, 0, 1.6, 0, '#dfe5ea'), bx(0.85, 0.12, 0.3, 0, 0.06, 0, DK)]), pyl, 3, { rot: 2, collide: 0.4 });
    instances(merge([post(2.6), bx(0.5, 0.5, 0.03, 0, 2.3, 0.02, BLUE), ...P(2.27, 0.04)]), pSign, 3, { rot: 2, cast: false });
    instances(merge([cy(0.045, 0.045, 1, -0.55, 0.5, 0, '#e2b21c', 6), cy(0.045, 0.045, 1, 0.55, 0.5, 0, '#e2b21c', 6), bx(1.2, 0.07, 0.07, 0, 1, 0, '#e2b21c'), bx(1.2, 0.07, 0.07, 0, 0.55, 0, '#e2b21c')]), guard, 3, { rot: 2, collide: 0.5, cast: false });
    console.log(`signs: ${blades.length / 3} street names, ${pedX.length / 3} crossing, ${noEntry.length / 3} no-entry, ${speed.length / 3} speed, ${cobra.length / 3} tall lights, ${pyl.length / 3 + pSign.length / 3} parking`);
  }

  // UBC Exchange: glass canopies on timber beams and black steel posts, bay markers, parked buses
  {
    const beams = [], cols = [];
    for (const b of canopies) {
      const p = b.p; let best = 0, ax = 1, az = 0;
      for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; ax = dx / L; az = dz / L; } }
      let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
      for (let i = 0; i < p.length; i += 2) { const u = p[i] * ax + p[i + 1] * az, v = p[i] * az - p[i + 1] * ax; a0 = Math.min(a0, u); a1 = Math.max(a1, u); c0 = Math.min(c0, v); c1 = Math.max(c1, v); }
      for (let u = a0 + 0.8, k = 0; u <= a1 - 0.4; u += 4, k++) {
        let v0 = null, v1 = null;
        for (let v = c0; v <= c1; v += 0.25) if (pip(u * ax + v * az, u * az - v * ax, p)) { if (v0 === null) v0 = v; v1 = v; }
        if (v0 === null) continue;
        const vm = (v0 + v1) / 2, x = u * ax + vm * az, z = u * az - vm * ax;
        beams.push(x, z, Math.atan2(az, -ax), v1 - v0 + 0.5);
        if (k % 2 === 0) cols.push(x, z);
      }
    }
    instances(merge([bx(0.2, 0.42, 1, 0, 3.98, 0, '#8a5a34')]), beams, 4, { rot: 2, stretch: 3 });
    instances(merge([bx(0.3, 4.2, 0.3, 0, 2.1, 0, '#24272a'), bx(0.55, 0.1, 0.55, 0, 0.05, 0, '#24272a'), bx(0.9, 0.5, 0.06, 0, 2.6, 0.19, '#1f5fa8')]), cols, 2, { collide: 0.3 });
    const NAVY = '#1f3f8c', YEL = '#f2b705', TYRE = '#17191b';
    const section = (L, z0) => [bx(2.55, 1.05, L, 0, 0.87, z0, NAVY), bx(2.58, 0.15, L, 0, 1.46, z0, YEL), bx(2.55, 1.72, L, 0, 2.4, z0, '#f1f1ee'), bx(2.6, 0.95, L - 1.3, 0, 2.28, z0, '#1b2730'), bx(1.7, 0.28, L * 0.55, 0, 3.4, z0, '#dadad6')];
    const wheels = (z) => [cy(0.5, 0.5, 2.62, 0, 0.5, z, TYRE, 10, 0, Math.PI / 2)];
    const nose = (z) => [bx(2.3, 1.35, 0.08, 0, 2.2, z, '#141d24'), bx(1.8, 0.3, 0.1, 0, 3.02, z, '#f2a21e'), bx(2.2, 0.25, 0.3, 0, 0.75, z + 0.1, '#2a2d30')];
    const busGeo = merge([...section(12.2, 0), ...wheels(3.6), ...wheels(-3.4), ...nose(6.1)]);
    const articGeo = merge([...section(10.6, 3.85), ...section(6.3, -6), bx(2.3, 2.7, 1.3, 0, 1.75, -2.1, '#19191a'), ...wheels(7.2), ...wheels(0.2), ...wheels(-6.6), ...nose(9.15)]);
    const std = [], artic = [], signs = [...(Pp.busPole || [])];
    for (const b of D.bays || []) {
      signs.push(b.x, b.z, b.a);
      const long = /7/.test(b.name), park = long || /1|3|5|6|Unload/.test(b.name); if (!park) continue;
      (long ? artic : std).push(b.px, b.pz, b.a);
      for (let t = long ? -8 : -5; t <= (long ? 8 : 5); t += 2.5) addCircle(b.px + Math.sin(b.a) * t, b.pz + Math.cos(b.a) * t, 1.5);
    }
    instances(busGeo, std, 3, { rot: 2 }); instances(articGeo, artic, 3, { rot: 2 });
    instances(merge([cy(0.045, 0.045, 3, 0, 1.5, 0, GY, 6), cy(0.3, 0.3, 0.05, 0, 2.75, 0, '#f2c230', 12, Math.PI / 2), bx(0.5, 0.4, 0.05, 0, 2.2, 0, '#1f5fa8'), bx(0.42, 0.6, 0.05, 0, 1.55, 0, '#e9e6dc')]), signs, 3, { rot: 2, cast: false });
  }

  // goals, posts, hoops and nets, placed from each pitch's long axis
  const goals = [], uprights = [], hoops = [], nets = [];
  for (const pt of D.pitches || []) {
    const p = pt.p; let best = 0, ax = 1, az = 0;
    for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; ax = dx / L; az = dz / L; } }
    let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { const u = p[i] * ax + p[i + 1] * az, v = p[i] * az - p[i + 1] * ax; a0 = Math.min(a0, u); a1 = Math.max(a1, u); c0 = Math.min(c0, v); c1 = Math.max(c1, v); }
    const cm = (c0 + c1) / 2, W = c1 - c0, Lg = a1 - a0, at = (u, v) => [u * ax + v * az, u * az - v * ax], rot = Math.atan2(ax, az);
    const ends = (list, inset, extra) => { for (const [u, r] of [[a0 + inset, rot], [a1 - inset, rot + Math.PI]]) { const [x, z] = at(u, cm); list.push(x, z, r, ...(extra || [])); } };
    if (/tennis|volleyball|badminton|pickleball/.test(pt.sp)) { const [x, z] = at((a0 + a1) / 2, cm); nets.push(x, z, rot, W / 10); }
    else if (/basketball/.test(pt.sp)) { if (Lg > 8) ends(hoops, 0.6); }
    else if (/rugby|football/.test(pt.sp) && Lg > 60) ends(uprights, 1);
    else if (/soccer|hockey|lacrosse|multi/.test(pt.sp) && Lg > 25) ends(goals, 0.5, [/hockey/.test(pt.sp) || Lg < 55 ? 0.55 : 1]);
  }
  instances(merge([cy(0.06, 0.06, 2.44, -3.66, 1.22, 0, WH, 6), cy(0.06, 0.06, 2.44, 3.66, 1.22, 0, WH, 6), cy(0.06, 0.06, 7.44, 0, 2.44, 0, WH, 6, 0, Math.PI / 2), bx(7.3, 0.04, 0.04, 0, 0.02, -1.6, WH), bx(0.04, 2.9, 0.04, -3.66, 1.22, -0.8, WH, 0, -0.58), bx(0.04, 2.9, 0.04, 3.66, 1.22, -0.8, WH, 0, -0.58)]), goals, 4, { rot: 2, scale: 3 });
  instances(merge([cy(0.09, 0.11, 11, -2.8, 5.5, 0, WH, 8), cy(0.09, 0.11, 11, 2.8, 5.5, 0, WH, 8), cy(0.07, 0.07, 5.6, 0, 3, 0, WH, 6, 0, Math.PI / 2), cy(0.3, 0.3, 1.8, -2.8, 0.9, 0, '#1f4e9c', 8), cy(0.3, 0.3, 1.8, 2.8, 0.9, 0, '#1f4e9c', 8)]), uprights, 3, { rot: 2 });
  instances(merge([cy(0.08, 0.1, 3.3, 0, 1.65, -0.5, DK, 8), bx(1.8, 1.05, 0.05, 0, 3.3, 0.4, '#eef0f0'), bx(0.08, 0.08, 0.9, 0, 3.1, -0.05, DK), part(new THREE.TorusGeometry(0.23, 0.025, 6, 12), '#e0662a', MX(0, 3.05, 0.68, 0, Math.PI / 2))]), hoops, 3, { rot: 2 });
  instances(merge([bx(0.03, 0.95, 10, 0, 0.5, 0, '#30363b'), bx(0.05, 0.07, 10, 0, 1.0, 0, WH), cy(0.05, 0.05, 1.1, 0, 0.55, -5, DK, 6), cy(0.05, 0.05, 1.1, 0, 0.55, 5, DK, 6)]), nets, 4, { rot: 2, turn: Math.PI / 2, stretch: 3, cast: false });

  // ---------- helpers on roads ----------
  const nearestOnNamed = (re, x, z) => {
    let best = null, bd = 1e9;
    for (const r of D.roads) if (r.n && re.test(r.n)) for (let i = 0; i + 3 < r.p.length; i += 2) {
      const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 2] - ax, dz = r.p[i + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = [px, pz]; }
    }
    return best && { p: best, d: bd };
  };
  const crossing = (reA, reB) => { let best = null, bd = 1e9; for (const r of D.roads) if (r.n && reA.test(r.n)) for (let i = 0; i < r.p.length; i += 2) { const q = nearestOnNamed(reB, r.p[i], r.p[i + 1]); if (q && q.d < bd) { bd = q.d; best = q.p; } } return best; };
  const nearestStreet = (x, z) => { let best = '', bd = 90; const cx = Math.floor(x / 48), cz = Math.floor(z / 48); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = streetGrid.get(ckey(cx + i, cz + j)); if (a) for (let k = 0; k < a.length; k += 3) { const d = Math.hypot(a[k] - x, a[k + 1] - z); if (d < bd) { bd = d; best = a[k + 2]; } } } return best; };
  const freeSpot = (x, z) => { // nearest path vertex that is not inside a building
    let best = [x, z], bd = 1e9;
    for (const p of paths) for (let i = 0; i < p.length; i += 2) { const d = Math.hypot(p[i] - x, p[i + 1] - z); if (d < bd && !insideBuilding(p[i], p[i + 1])) { bd = d; best = [p[i], p[i + 1]]; } }
    return best;
  };

  _mark("special");
  // ---------- special models ----------
  const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
  const put = (mesh, x, y, z, parent) => { mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
  const special = {};
  const mmN = [1e9, 1e9], mmS = [-1e9, -1e9];
  for (const r of D.roads) if (/^Main Mall/.test(r.n || '')) for (let i = 0; i < r.p.length; i += 2) { if (r.p[i + 1] < mmN[1]) { mmN[0] = r.p[i]; mmN[1] = r.p[i + 1]; } if (r.p[i + 1] > mmS[1]) { mmS[0] = r.p[i]; mmS[1] = r.p[i + 1]; } }
  const mdL = Math.hypot(mmS[0] - mmN[0], mmS[1] - mmN[1]) || 1, md = [(mmS[0] - mmN[0]) / mdL, (mmS[1] - mmN[1]) / mdL], mperp = [-md[1], md[0]];
  const crowded = (x, z, m) => insideBuilding(x, z) || insideBuilding(x + m, z) || insideBuilding(x - m, z) || insideBuilding(x, z + m) || insideBuilding(x, z - m) || insideBuilding(x + m * 0.7, z + m * 0.7) || insideBuilding(x - m * 0.7, z - m * 0.7) || insideBuilding(x + m * 0.7, z - m * 0.7) || insideBuilding(x - m * 0.7, z + m * 0.7);
  const clear = (x, z, dx, dz, m = 3) => { for (let i = 0; i < 40 && crowded(x, z, m); i++) { x += dx * 2; z += dz * 2; } return [x, z]; };

  // clock tower
  const ikb = B.find((b) => /^Irving K\. Barber/.test(b.n || ''));
  const clockCanvas = document.createElement('canvas'); clockCanvas.width = clockCanvas.height = 128;
  const clockTex = new THREE.CanvasTexture(clockCanvas); clockTex.colorSpace = THREE.SRGBColorSpace;
  if (ikb) {
    const q = nearestOnNamed(/^Main Mall/, ikb.cx[0], ikb.cx[1]).p; let [x, z] = [ikb.cx[0] + (q[0] - ikb.cx[0]) * 0.66, ikb.cx[1] + (q[1] - ikb.cx[1]) * 0.66];
    const L = Math.hypot(q[0] - x, q[1] - z) || 1; [x, z] = clear(x, z, (q[0] - x) / L, (q[1] - z) / L, 9);
    if (clockPart) [x, z] = clockPart.cx; // surveyed position
    const g = new THREE.Group(); g.position.set(x, gy(x, z), z); g.rotation.y = Math.atan2(md[0], md[1]); scene.add(g);
    const conc = lam('#a9a498', { map: groundTex('plaster', 3) });
    put(new THREE.Mesh(new THREE.BoxGeometry(7, 0.6, 7), lam('#b7b2a6')), 0, 0.3, 0, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(4.6, 29, 4.6), conc), 0, 15, 0, g);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) put(new THREE.Mesh(new THREE.BoxGeometry(0.9, 7, 0.9), conc), sx * 1.85, 33, sz * 1.85, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(3, 7, 3), lam('#3c4046')), 0, 33, 0, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(5.2, 1, 5.2), conc), 0, 37, 0, g);
    const face = new THREE.MeshBasicMaterial({ map: clockTex });
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), face); f.position.set(Math.sin(i * Math.PI / 2) * 2.33, 25.5, Math.cos(i * Math.PI / 2) * 2.33); f.rotation.y = i * Math.PI / 2; g.add(f); }
    const rib = lam('#b9b4a8'), slat = lam('#8f8b80');
    for (let i = 0; i < 4; i++) { // ribs up each face of the shaft, louvres in the belfry
      const a = i * Math.PI / 2, sx = Math.sin(a), sz = Math.cos(a);
      for (const o of [-1.5, -0.5, 0.5, 1.5]) { const m = put(new THREE.Mesh(new THREE.BoxGeometry(0.28, 22.6, 0.22), rib), sx * 2.38 + sz * o, 11.9, sz * 2.38 - sx * o, g); m.rotation.y = a; }
      for (let y = 30; y <= 36; y += 0.75) { const m = put(new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 0.5), slat), sx * 1.75, y, sz * 1.75, g); m.rotation.y = a; m.rotation.x = 0.5; }
    }
    put(new THREE.Mesh(new THREE.BoxGeometry(5, 0.5, 5), conc), 0, 23.2, 0, g); put(new THREE.Mesh(new THREE.BoxGeometry(5, 0.5, 5), conc), 0, 28, 0, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(10, 0.25, 10), lam('#c3beb2')), 0, 0.12, 0, g);
    addCircle(x, z, 3.6); special.clock = [x, z];
  }
  const setClock = (hour) => {
    const g = clockCanvas.getContext('2d'); g.fillStyle = '#f3efe2'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#22262b'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.lineWidth = i % 3 ? 2 : 5; g.beginPath(); g.moveTo(64 + Math.sin(a) * 44, 64 - Math.cos(a) * 44); g.lineTo(64 + Math.sin(a) * 52, 64 - Math.cos(a) * 52); g.stroke(); }
    const hand = (a, l, w) => { g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.sin(a) * l, 64 - Math.cos(a) * l); g.stroke(); };
    hand((hour % 12) / 12 * Math.PI * 2, 28, 7); hand((hour % 1) * Math.PI * 2, 44, 4); clockTex.needsUpdate = true;
  };
  // fountain
  let fx = crossing(/^University Boulevard/, /^Main Mall/), fr = 6;
  if (fx) {
    let bd = 70; const o = fx;
    for (const w of D.water || []) { const c = centroid(w.p), d = Math.hypot(c[0] - o[0], c[1] - o[1]), a = Math.abs(ringArea(w.p)); if (d < bd && a > 150) { bd = d; fx = c; fr = Math.sqrt(a / Math.PI); } }
    const g = new THREE.Group(); g.position.set(fx[0], gy(fx[0], fx[1]), fx[1]); scene.add(g);
    put(new THREE.Mesh(new THREE.CylinderGeometry(fr + 0.45, fr + 0.55, 0.42, 56), lam('#a3a29d')), 0, 0.21, 0, g);
    put(new THREE.Mesh(new THREE.CylinderGeometry(fr, fr, 0.06, 56), lam('#5f9fb6', { transparent: true, opacity: 0.9 })), 0, 0.42, 0, g);
    const spray = lam('#eef7fb', { transparent: true, opacity: 0.72 });
    const jet = (x, z, h, r) => { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), spray); m.position.set(x, 0.45 + h / 2, z); g.add(m); };
    jet(0, 0, 5.2, 0.4);
    for (let i = 0; i < 6; i++) jet(Math.sin(i * 1.047) * 1.5, Math.cos(i * 1.047) * 1.5, 3.4 + (i % 2) * 0.9, 0.36);
    for (let i = 0; i < 14; i++) jet(Math.sin(i * 0.449) * fr * 0.42, Math.cos(i * 0.449) * fr * 0.42, 1.1, 0.2);
    addCircle(fx[0], fx[1], fr + 0.5); special.fountain = fx;
  }
  // flagpole at the north end of Main Mall
  {
    const [x, z] = clear(mmN[0] - md[0] * 14, mmN[1] - md[1] * 14, md[0], md[1]);
    const g = new THREE.Group(); g.position.set(x, gy(x, z), z); scene.add(g);
    put(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 26, 8), lam('#e9e9e9')), 0, 13, 0, g);
    const ft = canvasTex(128, 64, (fg) => { fg.fillStyle = '#fff'; fg.fillRect(0, 0, 128, 64); fg.fillStyle = '#d52b1e'; fg.fillRect(0, 0, 32, 64); fg.fillRect(96, 0, 32, 64); fg.beginPath(); fg.moveTo(64, 10); fg.lineTo(78, 32); fg.lineTo(64, 54); fg.lineTo(50, 32); fg.fill(); }, false);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), new THREE.MeshLambertMaterial({ map: ft, side: THREE.DoubleSide })); flag.position.set(2.6, 24.4, 0); g.add(flag);
    addCircle(x, z, 0.4); special.flag = [x, z];
  }
  // Reconciliation Pole, south end of Main Mall
  const ag = crossing(/^Agronomy Road/, /^Main Mall/);
  if (ag) {
    const [x, z] = clear(ag[0] + md[0] * 26 + mperp[0] * 7, ag[1] + md[1] * 26 + mperp[1] * 7, md[0], md[1]);
    const g = new THREE.Group(); g.position.set(x, gy(x, z), z); g.rotation.y = Math.atan2(md[0], md[1]); scene.add(g);
    put(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 16.5, 12), lam('#8a5232')), 0, 8.25, 0, g);
    for (let y = 2; y < 15; y += 2.6) put(new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.35, 12), lam(y % 5 < 2.6 ? '#3b2a22' : '#b4442f')), 0, y, 0, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 0.3), lam('#6f4128')), 0, 16.2, 0, g);
    put(new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.7), lam('#6f4128')), 0, 17, 0, g);
    addCircle(x, z, 0.9); special.pole = [x, z];
  }
  // Engineering Cairn
  const er = crossing(/^Engineering Road/, /^Main Mall/);
  if (er) {
    const [x, z] = clear(er[0] - mperp[0] * 12, er[1] - mperp[1] * 12, -mperp[0], -mperp[1]);
    const et = canvasTex(64, 64, (eg) => { eg.fillStyle = '#ecebe6'; eg.fillRect(0, 0, 64, 64); eg.fillStyle = '#c8281e'; eg.font = 'bold 52px Arial'; eg.textAlign = 'center'; eg.textBaseline = 'middle'; eg.fillText('E', 32, 36); }); et.repeat.set(4, 1);
    const m = put(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 2.4, 4), lam('#ffffff', { map: et })), x, 1.4 + gy(x, z), z, scene); m.rotation.y = Math.atan2(md[0], md[1]) + Math.PI / 4;
    put(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 2.4), lam('#a9a8a2')), x, 0.1 + gy(x, z), z, scene).rotation.y = Math.atan2(md[0], md[1]);
    addCircle(x, z, 1.5); special.cairn = [x, z];
  }

  _mark("landmarks");
  // ---------- landmarks ----------
  const landmarks = [];
  for (const L of LANDMARKS) {
    let c = null, r = 26;
    if (L.special) c = special[L.special];
    else if (L.re) { const b = B.find((x) => x.n && L.re.test(x.n)); if (b) { c = b.cx; r = Math.sqrt(b.a) * 0.62 + 16; } }
    else if (L.area) { const a = D.areas.find((x) => x.n && L.area.test(x.n)); if (a) { c = centroid(a.p); r = Math.max(26, Math.sqrt(Math.abs(ringArea(a.p))) * 0.45); } }
    else if (L.road) { const rd = D.roads.find((x) => x.n && L.road.test(x.n)); if (rd) { c = centroid(rd.p); r = 40; } }
    if (!c) continue;
    const spot = L.special ? [c[0] + md[0] * 6, c[1] + md[1] * 6] : freeSpot(c[0], c[1]);
    landmarks.push({ id: L.name, name: L.name, fact: L.fact, x: c[0], z: c[1], r: Math.max(r, Math.hypot(spot[0] - c[0], spot[1] - c[1]) + 6), spot });
  }

  // ---------- collision ----------
  function collide(p, rad) {
    for (let pass = 0; pass < 2; pass++) {
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const c = grid.get(ckey(cx + i, cz + j)); if (!c) continue;
        for (const [s, n] of [[c.s, 4], [c.f, 5]]) for (let k = 0; k < s.length; k += n) {
          if (n === 5 && p.y - gy(p.x, p.z) > s[k + 4] - 0.35) continue; // jumped clear of a low rail
          const ax = s[k], az = s[k + 1], dx = s[k + 2] - ax, dz = s[k + 3] - az;
          const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
          const qx = p.x - (ax + dx * t), qz = p.z - (az + dz * t), d = Math.hypot(qx, qz), r = n === 5 ? rad * 0.6 : rad;
          if (d < r && d > 1e-5) { p.x += (qx / d) * (r - d); p.z += (qz / d) * (r - d); }
        }
        const cc = c.c;
        for (let k = 0; k < cc.length; k += 3) { const qx = p.x - cc[k], qz = p.z - cc[k + 1], d = Math.hypot(qx, qz), m = rad + cc[k + 2]; if (d < m && d > 1e-5) { p.x += (qx / d) * (m - d); p.z += (qz / d) * (m - d); } }
      }
    }
  }
  const setNight = (v) => { for (const m of winMats) m.emissiveIntensity = v * 1.3; glowMat.color.set('#e8e6dc').lerp(tmp.set('#ffe9a8'), v); };

  return {
    groundY: gy, seaY, cull, terrain: !!TRN, bounds: D.meta.bounds, collide, insideBuilding, onLand: (x, z) => pip(x, z, land), mapCanvas, MS, landmarks, named, paths, vhash, vkey,
    nearestStreet, freeSpot, setClock, setNight, mainMall: { n: mmN, s: mmS, dir: md },
    stats: { buildings: B.filter((b) => !b.part).length, trees: (conifers.length + leafy.length + cherry.length + deep.length) / 3, surveyed, fences: (D.barriers || []).length, props: Object.values(Pp).reduce((s, a) => s + a.length, 0) },
  };
}
