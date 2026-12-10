// Race-track dressing: PURE placement maths (contract C.3, docs/contracts/race-track.md).
// No three, no DOM: plain objects / typed arrays in and out, so it runs in Node
// (tools/test_track.mjs), in workers and on the page.
//
// Public surface:
//   T, DEF                         piece type ids and their footprints / triangle costs
//   buildPath(route, pathY?)       -> Path { n, closed, total, cum, at(s,out), project(x,z,out), ... }
//   layoutTrack(route, opts?)      -> { pieces, walls, decals, checkpoints, chunks, start, stats, path }
//        opts: { seed, pathY (road-surface y per path point), triBudget, chunkLen,
//                isBlocked(x, z, yaw, hx, hz) -> bool   (buildings etc. in the way of a set piece),
//                roadProbe(x, z) -> bool                (true when (x,z) is drivable asphalt) }
//   footprints(piece, out[])       -> count of ground-contact boxes {x,z,ux,uz,hx,hz} written to out
//   obbOverlap(a, b)               -> bool
//   makeFixtureRoute(opts?)        -> a believable circuit in the routes.json C.1 schema (stand-in / tests)
//   fixtureHeight(x, z)            -> rolling test terrain used with the fixture route
//
// Conventions (engine): yaw = compass bearing, 0 = -Z (north), + towards +X (east);
// forward = (sin yaw, -cos yaw), right = (cos yaw, sin yaw). Model frame: +X right, -Z forward.
// Side pieces face the track (their -Z points at the corridor); spanning pieces (gantry, arch,
// bunting, banner) sit on the path with yaw = heading of travel and their legs at local x = +-w/2.
// "side" is +1 = right of the direction of travel, -1 = left.

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export const CHUNK_LEN = 250; // metres of track per merged mesh
export const TRI_BUDGET = 90000; // whole route
export const CORRIDOR_TOLERANCE = 0.3; // pieces may intrude this far past the kerb line
const WALL_CORRIDOR_DEPTH = 0.8; // a collider segment deeper than this inside the corridor is dropped (self-crossing routes)
export const SKIRT = 0.35; // every model extends this far below its origin (hides ground mismatch)

export const T = Object.freeze({
  JERSEY: 0, WATER: 1, TYRES: 2, CONE: 3, CHEVRON: 4, ARROW: 5, CLOSED: 6, FENCE: 7, BUNTING: 8,
  FLAG: 9, HAY: 10, FOAM: 11, DIST: 12, GANTRY: 13, HUT: 14, STAND: 15, CROWD: 16, TOWER: 17,
  CANNON: 18, ARCH: 19, PYLON: 20, BANNER: 21, TRUCK: 22, RAIL: 23,
});

// hx / hz: ground footprint half extents along local X / Z (metres). len: nominal length used when
// lining pieces up. tris: upper bound of the model's triangle count (tools/test_track.mjs checks
// the real templates against it); span pieces cost tris + trisPerM * w. prio: 0 essential (closures,
// corner walls, start, checkpoints) .. 3 decoration (dropped first when over budget).
export const DEF = Object.freeze({
  [T.JERSEY]: { name: 'jersey', hx: 1.5, hz: 0.3, h: 0.81, tris: 28, solid: true, prio: 0 },
  [T.WATER]: { name: 'water', hx: 1.0, hz: 0.25, h: 1.0, tris: 36, solid: true, prio: 0 },
  [T.TYRES]: { name: 'tyres', hx: 0.33, hz: 0.33, h: 1.0, tris: 16, solid: true, prio: 0 },
  [T.CONE]: { name: 'cone', hx: 0.19, hz: 0.19, h: 0.7, tris: 14, solid: true, prio: 1 },
  [T.CHEVRON]: { name: 'chevron', hx: 0.8, hz: 0.1, h: 2.3, tris: 20, prio: 0 }, // v bit1 = big (hx 1.2)
  [T.ARROW]: { name: 'arrow', hx: 0.65, hz: 0.12, h: 2.4, tris: 20, prio: 1 },
  [T.CLOSED]: { name: 'closed', hx: 1.25, hz: 0.4, h: 2.0, tris: 44, solid: true, prio: 0 },
  [T.FENCE]: { name: 'fence', hx: 1.75, hz: 0.26, h: 2.0, tris: 16, solid: true, prio: 3, blockTest: true },
  [T.BUNTING]: { name: 'bunting', span: true, hx: 0.12, hz: 0.12, h: 7, tris: 40, trisPerM: 3, prio: 3 },
  [T.FLAG]: { name: 'flag', hx: 0.3, hz: 0.3, h: 4.2, tris: 14, prio: 3 },
  [T.HAY]: { name: 'hay', hx: 0.5, hz: 0.25, h: 0.8, tris: 20, solid: true, prio: 2 },
  [T.FOAM]: { name: 'foam', hx: 0.5, hz: 0.3, h: 0.6, tris: 10, solid: true, prio: 2 },
  [T.DIST]: { name: 'dist', hx: 0.5, hz: 0.1, h: 1.7, tris: 16, prio: 1 },
  [T.GANTRY]: { name: 'gantry', span: true, hx: 0.3, hz: 0.3, h: 7.2, tris: 150, trisPerM: 6, prio: 0 },
  [T.HUT]: { name: 'hut', hx: 1.6, hz: 1.25, h: 2.9, tris: 70, solid: true, prio: 2 },
  [T.STAND]: { name: 'stand', hx: 6.2, hz: 2.4, h: 4.6, tris: 330, solid: true, prio: 2 },
  [T.CROWD]: { name: 'crowd', hx: 2.0, hz: 0.45, h: 1.9, tris: 16, prio: 3 },
  [T.TOWER]: { name: 'tower', hx: 0.95, hz: 0.95, h: 6.4, tris: 80, solid: true, prio: 2 },
  [T.CANNON]: { name: 'cannon', hx: 0.3, hz: 0.35, h: 0.9, tris: 26, prio: 1 },
  [T.ARCH]: { name: 'arch', span: true, hx: 0.5, hz: 0.5, h: 5.6, tris: 70, trisPerM: 1, prio: 0 },
  [T.PYLON]: { name: 'pylon', hx: 0.28, hz: 0.28, h: 4.2, tris: 30, prio: 0 },
  [T.BANNER]: { name: 'banner', span: true, hx: 0.12, hz: 0.12, h: 7, tris: 30, trisPerM: 0, prio: 2 },
  [T.TRUCK]: { name: 'truck', hx: 1.05, hz: 2.75, h: 2.2, tris: 130, solid: true, prio: 2 },
  // low barrier closing the kerb line wherever nothing else stands on it (v0 red / white plastic, v1 low concrete)
  [T.RAIL]: { name: 'rail', hx: 1.75, hz: 0.27, h: 0.85, tris: 28, solid: true, prio: 0, blockTest: true },
});

export const BRAND_COUNT = 12; // fictional sponsor banners in the atlas (trackModels.js)

/** Triangle cost (upper bound) of one placed piece. */
export function pieceTris(p) {
  const d = DEF[p.t];
  return d.tris + (d.span ? Math.ceil((d.trisPerM || 0) * p.w) : 0);
}

// ------------------------------------------------------------------------------------ helpers

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Separating-axis test of two oriented boxes {x, z, ux, uz, hx, hz} (ux,uz = local +X axis). */
export function obbOverlap(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const avx = -a.uz, avz = a.ux, bvx = -b.uz, bvz = b.ux; // local +Z axes
  const c00 = Math.abs(a.ux * b.ux + a.uz * b.uz), c01 = Math.abs(a.ux * bvx + a.uz * bvz);
  const c10 = Math.abs(avx * b.ux + avz * b.uz), c11 = Math.abs(avx * bvx + avz * bvz);
  if (Math.abs(dx * a.ux + dz * a.uz) > a.hx + b.hx * c00 + b.hz * c01) return false;
  if (Math.abs(dx * avx + dz * avz) > a.hz + b.hx * c10 + b.hz * c11) return false;
  if (Math.abs(dx * b.ux + dz * b.uz) > b.hx + a.hx * c00 + a.hz * c10) return false;
  if (Math.abs(dx * bvx + dz * bvz) > b.hz + a.hx * c01 + a.hz * c11) return false;
  return true;
}

/** Ground-contact boxes of a piece (two legs for spanning pieces). Returns the count. */
export function footprints(p, out) {
  const d = DEF[p.t];
  const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw);
  if (d.span) {
    const h = p.w * 0.5;
    for (let k = 0; k < 2; k++) {
      const sgn = k ? 1 : -1;
      const o = out[k] || (out[k] = {});
      o.x = p.x + ux * h * sgn; o.z = p.z + uz * h * sgn; o.ux = ux; o.uz = uz; o.hx = d.hx; o.hz = d.hz;
    }
    return 2;
  }
  const o = out[0] || (out[0] = {});
  o.x = p.x; o.z = p.z; o.ux = ux; o.uz = uz;
  o.hx = p.t === T.CHEVRON && (p.v & 2) ? 1.2 : d.hx;
  o.hz = d.hz;
  return 1;
}

// --------------------------------------------------------------------------------------- path

/**
 * Preprocess a route path. pathY (optional) = road-surface elevation per path point.
 * at(s, out) -> out {x, y, z, tx, tz, rx, rz, yaw, hw, grade, curv, s, k}   (wraps on circuits)
 * project(x, z, out) -> out {s, lateral (+ = right), dist, hw, k}            (global nearest)
 */
export function buildPath(route, pathY) {
  const raw = route.path;
  const n = raw.length >> 1;
  const closed = route.type !== 'sprint';
  const px = new Float64Array(n), pz = new Float64Array(n);
  for (let i = 0; i < n; i++) { px[i] = raw[2 * i]; pz[i] = raw[2 * i + 1]; }
  const hw = new Float32Array(n);
  const hwIn = route.halfWidth || [];
  for (let i = 0; i < n; i++) hw[i] = hwIn[i] > 0 ? hwIn[i] : 5;
  const m = closed ? n : n - 1; // segment count
  const cum = new Float64Array(m + 1);
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % n;
    cum[k + 1] = cum[k] + Math.hypot(px[j] - px[k], pz[j] - pz[k]);
  }
  const total = cum[m];
  const idx = (i) => (closed ? ((i % n) + n) % n : i < 0 ? 0 : i > n - 1 ? n - 1 : i);
  const tx = new Float32Array(n), tz = new Float32Array(n), curv = new Float32Array(n), grade = new Float32Array(n);
  const py = pathY && pathY.length >= n ? pathY : null;
  for (let i = 0; i < n; i++) {
    const a = idx(i - 1), b = idx(i + 1);
    const dx = px[b] - px[a], dz = pz[b] - pz[a];
    const l = Math.hypot(dx, dz) || 1;
    tx[i] = dx / l; tz[i] = dz / l;
  }
  for (let i = 0; i < n; i++) {
    const a = idx(i - 2), b = idx(i + 2);
    const cross = tx[a] * tz[b] - tz[a] * tx[b];
    const dot = tx[a] * tx[b] + tz[a] * tz[b];
    const ds = Math.hypot(px[b] - px[a], pz[b] - pz[a]) || 1;
    curv[i] = Math.atan2(cross, dot) / ds; // + = right turn
    if (py) grade[i] = (py[b] - py[a]) / ds;
  }

  // spatial hash of segments for projection
  const CELL = 20;
  const grid = new Map();
  const key = (cx, cz) => cx * 73856093 + cz * 19349663;
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % n;
    const c0x = Math.floor(Math.min(px[k], px[j]) / CELL), c1x = Math.floor(Math.max(px[k], px[j]) / CELL);
    const c0z = Math.floor(Math.min(pz[k], pz[j]) / CELL), c1z = Math.floor(Math.max(pz[k], pz[j]) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const kk = key(cx, cz);
      let a = grid.get(kk);
      if (!a) grid.set(kk, (a = []));
      a.push(k);
    }
  }

  const P = { n, closed, px, pz, hw, cum, total, tx, tz, curv, grade, py, m };

  P.wrap = (s) => {
    if (closed) { s %= total; if (s < 0) s += total; return s; }
    return s < 0 ? 0 : s > total ? total : s;
  };

  P.at = (s, o) => {
    s = P.wrap(s);
    let lo = 0, hi = m;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const k = lo, j = (k + 1) % n;
    const sl = cum[k + 1] - cum[k];
    const f = sl > 0 ? (s - cum[k]) / sl : 0;
    o.x = px[k] + (px[j] - px[k]) * f;
    o.z = pz[k] + (pz[j] - pz[k]) * f;
    let ax = tx[k] + (tx[j] - tx[k]) * f, az = tz[k] + (tz[j] - tz[k]) * f;
    const l = Math.hypot(ax, az) || 1;
    ax /= l; az /= l;
    o.tx = ax; o.tz = az; o.rx = -az; o.rz = ax;
    o.yaw = Math.atan2(ax, -az);
    o.hw = hw[k] + (hw[j] - hw[k]) * f;
    o.y = py ? py[k] + (py[j] - py[k]) * f : 0;
    o.grade = grade[k] + (grade[j] - grade[k]) * f;
    o.curv = curv[k] + (curv[j] - curv[k]) * f;
    o.s = s; o.k = k;
    return o;
  };

  const testSeg = (k, x, z, best) => {
    const j = (k + 1) % n;
    const ax = px[k], az = pz[k], dx = px[j] - ax, dz = pz[j] - az;
    const l2 = dx * dx + dz * dz;
    let f = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const qx = ax + dx * f, qz = az + dz * f;
    const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    if (d2 < best.d2) { best.d2 = d2; best.k = k; best.f = f; }
  };
  const best = { d2: 0, k: -1, f: 0 };
  P.project = (x, z, o) => {
    best.d2 = Infinity; best.k = -1;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const a = grid.get(key(cx + dx, cz + dz));
      if (a) for (let i = 0; i < a.length; i++) testSeg(a[i], x, z, best);
    }
    if (best.k < 0 || best.d2 > 4 * CELL * CELL) for (let k = 0; k < m; k++) testSeg(k, x, z, best);
    const k = best.k, j = (k + 1) % n, f = best.f;
    const dx = px[j] - px[k], dz = pz[j] - pz[k];
    const l = Math.hypot(dx, dz) || 1;
    const qx = px[k] + dx * f, qz = pz[k] + dz * f;
    o.s = cum[k] + l * f;
    o.lateral = ((x - qx) * -dz + (z - qz) * dx) / l;
    o.dist = Math.sqrt(best.d2);
    o.hw = hw[k] + (hw[j] - hw[k]) * f;
    o.k = k;
    return o;
  };
  return P;
}

// ------------------------------------------------------------------------------------- layout

/**
 * Place every dressing piece for a route. See the header for opts. Deterministic for a given
 * route + seed. Guarantees (asserted by tools/test_track.mjs):
 *  * every opening is covered by one continuous collider chain,
 *  * no two piece footprints overlap,
 *  * no footprint reaches more than CORRIDOR_TOLERANCE inside the corridor,
 *  * the triangle total stays under opts.triBudget.
 */
export function layoutTrack(route, opts = {}) {
  const P = buildPath(route, opts.pathY);
  const rnd = mulberry32(opts.seed ?? hashStr(String(route.id || 'route')));
  const chunkLen = opts.chunkLen || CHUNK_LEN;
  const triBudget = opts.triBudget || TRI_BUDGET;
  const isBlocked = opts.isBlocked || null;
  const roadProbe = opts.roadProbe || null;
  const total = P.total, closed = P.closed;
  const A = {}, B = {}, C = {}; // scratch samples
  const pr = {};

  const pieces = [];
  const walls = [];
  const decals = [];
  const dropped = { overlap: 0, corridor: 0, blocked: 0, budget: 0 };

  // ---- occupancy claims per side (index 0 = left, 1 = right), in stations along the path
  const claims = [[], []];
  const shifts = closed ? [-total, 0, total] : [0];
  const sideIdx = (side) => (side > 0 ? 1 : 0);
  const claim = (side, a, b) => {
    if (b < a) { const t = a; a = b; b = t; }
    if (closed) { const w = P.wrap(a); b += w - a; a = w; }
    claims[sideIdx(side)].push([a, b]);
  };
  /** Free sub-intervals of [a, b] (a < b, may run past total on circuits) not claimed on a side. */
  const freeSpans = (side, a, b, pad = 0) => {
    const cuts = [];
    const cl = claims[sideIdx(side)];
    for (let i = 0; i < cl.length; i++) for (let k = 0; k < shifts.length; k++) {
      const c0 = cl[i][0] + shifts[k] - pad, c1 = cl[i][1] + shifts[k] + pad;
      if (c1 > a && c0 < b) cuts.push([Math.max(a, c0), Math.min(b, c1)]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    const out = [];
    let cur = a;
    for (const c of cuts) {
      if (c[0] > cur + 1e-6) out.push([cur, c[0]]);
      if (c[1] > cur) cur = c[1];
    }
    if (cur < b - 1e-6) out.push([cur, b]);
    return out;
  };
  const isFree = (side, a, b, pad = 0) => {
    const f = freeSpans(side, a, b, pad);
    return f.length === 1 && f[0][0] <= a + 1e-6 && f[0][1] >= b - 1e-6;
  };
  const clampSpan = (a, b) => (closed ? [a, b] : [Math.max(0, a), Math.min(total, b)]);

  // ---- piece insertion with the two hard invariants (corridor + no overlap)
  const HASH = 4;
  const occ = new Map();
  const hkey = (cx, cz) => cx * 73856093 + cz * 19349663;
  const fp = [{}, {}];
  const corner = { x: 0, z: 0 };
  const insideCorridor = (b) => {
    // any corner (or the centre) of the box deeper than the tolerance inside the corridor?
    for (let k = 0; k < 5; k++) {
      const sx = k === 4 ? 0 : k & 1 ? 1 : -1, sz = k === 4 ? 0 : k & 2 ? 1 : -1;
      corner.x = b.x + b.ux * b.hx * sx - b.uz * b.hz * sz;
      corner.z = b.z + b.uz * b.hx * sx + b.ux * b.hz * sz;
      P.project(corner.x, corner.z, pr);
      if (pr.dist < pr.hw - CORRIDOR_TOLERANCE) return true;
    }
    return false;
  };
  const boxFree = (b) => {
    const r = Math.hypot(b.hx, b.hz);
    const c0x = Math.floor((b.x - r) / HASH), c1x = Math.floor((b.x + r) / HASH);
    const c0z = Math.floor((b.z - r) / HASH), c1z = Math.floor((b.z + r) / HASH);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const a = occ.get(hkey(cx, cz));
      if (a) for (let i = 0; i < a.length; i++) if (obbOverlap(a[i], b)) return false;
    }
    return true;
  };
  const boxAdd = (b) => {
    const r = Math.hypot(b.hx, b.hz);
    const c0x = Math.floor((b.x - r) / HASH), c1x = Math.floor((b.x + r) / HASH);
    const c0z = Math.floor((b.z - r) / HASH), c1z = Math.floor((b.z + r) / HASH);
    const copy = { x: b.x, z: b.z, ux: b.ux, uz: b.uz, hx: b.hx, hz: b.hz };
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const k = hkey(cx, cz);
      let a = occ.get(k);
      if (!a) occ.set(k, (a = []));
      a.push(copy);
    }
  };
  /**
   * Try to add a piece. p = { t, x, z, yaw, v?, w?, cp?, far?, grp? }. Returns the piece or null.
   * Station, surface height and slope come from the path profile (the road has no cross slope).
   */
  const add = (p, force = false) => {
    const d = DEF[p.t];
    p.v = p.v | 0;
    p.w = p.w || 0;
    const nb = footprints(p, fp);
    for (let k = 0; k < nb && !force; k++) {
      if (insideCorridor(fp[k])) { dropped.corridor++; return null; }
      if (!boxFree(fp[k])) { dropped.overlap++; return null; }
    }
    if (!force && isBlocked && d.checkBlocked !== false && (p.far || d.prio >= 2 || d.blockTest || p.t === T.CHEVRON || p.t === T.ARROW || p.t === T.DIST)) {
      for (let k = 0; k < nb; k++) {
        if (isBlocked(fp[k].x, fp[k].z, p.yaw, fp[k].hx, fp[k].hz)) { dropped.blocked++; return null; }
      }
    }
    for (let k = 0; k < nb; k++) boxAdd(fp[k]);
    P.project(p.x, p.z, pr);
    p.s = pr.s;
    p.lat = pr.lateral;
    P.at(pr.s, A);
    p.y = A.y;
    p.gx = A.grade * A.tx; // surface gradient dy/dx, dy/dz (level across the road)
    p.gz = A.grade * A.tz;
    p.prio = p.prio ?? d.prio;
    p.far = p.far ? 1 : 0; // 1 = ask the world for the ground height at the piece itself
    pieces.push(p);
    return p;
  };
  const yawFacingTrack = (pathYaw, side) => pathYaw - side * Math.PI * 0.5;
  /**
   * Piece spanning the road at station s (gantry, arch, bunting, banner). Each leg takes the first
   * offset beyond the kerb where it is clear of the corridor and of everything already placed, so
   * the span may be asymmetric: p.cx = local x of the road centre. force: never give up (gantry).
   */
  const legBox = {};
  const spanPiece = (type, s, offsets, fields, force = false, maxW = 60) => {
    P.at(s, A);
    const d = DEF[type];
    const bx = A.x, bz = A.z, rx = A.rx, rz = A.rz, yaw = A.yaw, hwS = A.hw;
    const ext = [0, 0];
    for (const side of [-1, 1]) {
      let found = -1;
      for (const off of offsets) {
        const dd = hwS + off;
        legBox.x = bx + rx * side * dd; legBox.z = bz + rz * side * dd;
        legBox.ux = Math.cos(yaw); legBox.uz = Math.sin(yaw); legBox.hx = d.hx; legBox.hz = d.hz;
        if (!insideCorridor(legBox) && boxFree(legBox) && !(isBlocked && isBlocked(legBox.x, legBox.z, yaw, d.hx, d.hz))) { found = dd; break; }
      }
      if (found < 0) { if (!force) return null; found = hwS + offsets[0]; }
      ext[side > 0 ? 1 : 0] = found;
    }
    const w = ext[0] + ext[1], shift = (ext[1] - ext[0]) * 0.5;
    if (w > maxW && !force) return null;
    return add({ t: type, x: bx + rx * shift, z: bz + rz * shift, yaw, w, cx: -shift, hw: hwS, ...fields }, force);
  };

  /** Point on the corridor edge: station s, `off` metres outside the kerb line on `side`. */
  const edgePoint = (s, side, off, o) => {
    P.at(s, C);
    const d = side * (C.hw + off);
    o.x = C.x + C.rx * d; o.z = C.z + C.rz * d; o.yaw = C.yaw; o.hw = C.hw; o.y = C.y; o.curv = C.curv;
    return o;
  };
  const wallY = (x1, z1, x2, z2, h, extra) => {
    P.project(x1, z1, pr); P.at(pr.s, A); const ya = A.y;
    P.project(x2, z2, pr); P.at(pr.s, A); const yb = A.y;
    return Object.assign({ x1, z1, x2, z2, y0: Math.min(ya, yb) - 0.6, y1: Math.max(ya, yb) + h, h }, extra);
  };

  /**
   * Line of pieces following the corridor edge from station s0 to s1 on a side.
   * o: { type, len, gap, off (piece centre beyond the kerb), wallOff, wallH, variant(k) -> v,
   *      jitter, tag, prio, lateral (absolute distance from the path instead of hw + off) }
   */
  const pa = {}, pb = {};
  const edgeLine = (side, s0, s1, o) => {
    const placed = [];
    const chain = [];
    const chainOk = []; // per chain segment: its piece was placed (a dropped piece leaves no collider behind)
    const offOf = (s) => (o.lateral != null ? (P.at(s, C), o.lateral - C.hw) : o.off);
    let s = s0, k = 0;
    const wOff = (o.wallOff ?? o.off);
    const pushChain = (st) => {
      const e = edgePoint(st, side, o.lateral != null ? offOf(st) + (wOff - o.off) : wOff, {});
      chain.push(e.x, e.z);
    };
    let guard = 0;
    while (s < s1 - 0.05 && guard++ < 5000) {
      edgePoint(s, side, offOf(s), pa);
      const speed = Math.max(0.35, 1 - side * pa.curv * (pa.hw + o.off)); // offset-curve metres per station metre
      let sb = s + o.len / speed;
      for (let it = 0; it < 3; it++) {
        edgePoint(sb, side, offOf(sb), pb);
        const d = Math.hypot(pb.x - pa.x, pb.z - pa.z);
        sb += (o.len - d) / speed;
      }
      if (sb > s1 + o.len * 0.35) break;
      edgePoint(sb, side, offOf(sb), pb);
      const heading = Math.atan2(pb.x - pa.x, -(pb.z - pa.z));
      const j = o.jitter || 0;
      const p = add({
        t: o.type,
        x: (pa.x + pb.x) * 0.5 + (rnd() - 0.5) * j * 0.6,
        z: (pa.z + pb.z) * 0.5 + (rnd() - 0.5) * j * 0.6,
        yaw: yawFacingTrack(heading, side) + (rnd() - 0.5) * j * 0.5,
        v: o.variant ? o.variant(k) : 0,
        prio: o.prio, tag: o.tag,
      });
      if (p) placed.push(p);
      if (!chain.length) pushChain(s);
      pushChain(sb);
      chainOk.push(!!p);
      s = sb + (o.gap || 0) / speed;
      k++;
    }
    if (o.wallH && chain.length >= 4) {
      for (let i = 0; i + 3 < chain.length; i += 2) {
        if (!chainOk[i >> 1]) continue;
        walls.push(wallY(chain[i], chain[i + 1], chain[i + 2], chain[i + 3], o.wallH, { kind: o.tag || 'edge', side }));
      }
    }
    return placed;
  };

  // ============================================================================ 1. closures
  const openings = route.openings || [];
  const closures = [];
  for (let oi = 0; oi < openings.length; oi++) {
    const o = openings[oi];
    const W = Math.max(1.2, o.width || 8);
    const ux = Math.sin(o.yaw), uz = -Math.cos(o.yaw); // along the barrier line
    P.project(o.x, o.z, pr);
    const side = pr.lateral >= 0 ? 1 : -1;
    const sC = pr.s;
    P.at(sC, A);
    let nx = -uz, nz = ux; // outward normal of the line (away from the track)
    let dx = o.x - A.x, dz = o.z - A.z;
    if (Math.hypot(dx, dz) < 0.5) { dx = A.rx * side; dz = A.rz * side; }
    if (nx * dx + nz * dz < 0) { nx = -nx; nz = -nz; }
    const kind = o.kind || 'side';
    const along = Math.abs(ux * A.tx + uz * A.tz); // 1 = line runs along the track
    P.project(o.x - ux * W * 0.5, o.z - uz * W * 0.5, pr); const sa = pr.s;
    P.project(o.x + ux * W * 0.5, o.z + uz * W * 0.5, pr); const sb = pr.s;
    // station interval the mouth occupies on its side (shortest way round on circuits)
    let s0 = Math.min(sa, sb), s1 = Math.max(sa, sb);
    if (closed && s1 - s0 > total * 0.5) { const t = s0; s0 = s1; s1 = t + total; }
    if (s1 - s0 < 2) { s0 = sC - 1.5; s1 = sC + 1.5; }
    // a row right at the kerb line replaces whatever else would stand on that stretch of the edge;
    // a row set back in the side street leaves the corridor edge to corner walls and fences
    P.project(o.x, o.z, pr);
    const near = pr.dist - pr.hw < 2.5;
    closures.push({ o, oi, W, ux, uz, nx, nz, side, sC, s0, s1, kind, along, near });
    if (near) claim(side, s0 - 1.2, s1 + 1.2);
  }

  const rowYaw = (nx, nz) => Math.atan2(-nx, nz); // piece forward (-Z) = -outward normal
  for (const c of closures) {
    const { o, W, ux, uz, nx, nz, side, kind } = c;
    const longLine = (kind === 'oncoming' || kind === 'median') && W > 45 && c.along > 0.8;
    if (longLine) {
      // a long barrier line that follows the corridor edge (keeps its distance from the path)
      P.project(o.x, o.z, pr);
      const lateral = Math.max(pr.hw + 0.15, Math.abs(pr.lateral)); // piece centres stay this far from the path
      const type = kind === 'median' ? T.JERSEY : T.WATER;
      const len = type === T.JERSEY ? 3.0 : 2.0;
      const [a, b] = clampSpan(c.s0, c.s1);
      if (!c.near) claim(side, a - 1.2, b + 1.2);
      edgeLine(side, a, b, {
        type, len, gap: 0.06, off: lateral - pr.hw, wallOff: lateral - pr.hw - 0.15, lateral,
        wallH: 1.15, variant: (k) => (type === T.WATER ? k & 1 : (k % 4 === 0 ? 1 : 0)), jitter: 0.04, tag: 'opening', prio: 0,
      });
      // nose protection facing the traffic
      edgePoint(a - 1.3, side, lateral - pr.hw + 0.1, pa);
      add({ t: T.FOAM, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: 1, tag: 'nose' });
      for (let i = walls.length - 1; i >= 0 && walls[i].kind === 'opening' && walls[i].opening == null; i--) walls[i].opening = c.oi;
      continue;
    }

    // ---- straight row across the mouth. The spec'd line may cut into the corridor (mouths on the
    // inside of tight corners, oblique side streets): first move the row out until its centre is
    // clear, then trim the ends that would still stand on the track; if hardly anything is left,
    // push the whole row back into the side street instead.
    const type = kind === 'median' ? T.JERSEY : kind === 'oncoming' ? T.WATER : W < 5.6 ? T.WATER : rnd() < 0.72 ? T.JERSEY : T.WATER;
    const d = DEF[type];
    const intrusion = (t, sh) => {
      P.project(o.x + ux * t + nx * (sh - d.hz), o.z + uz * t + nz * (sh - d.hz), pr);
      return pr.hw - CORRIDOR_TOLERANCE + 0.12 - pr.dist;
    };
    let shift = 0;
    for (let it = 0; it < 3; it++) { const w0 = intrusion(0, shift); if (w0 <= 0) break; shift += w0 + 0.05; }
    let t0 = 0, t1 = 0;
    while (t1 < W * 0.5 - 1e-6 && intrusion(Math.min(W * 0.5, t1 + 0.25), shift) <= 0) t1 = Math.min(W * 0.5, t1 + 0.25);
    while (t0 > -W * 0.5 + 1e-6 && intrusion(Math.max(-W * 0.5, t0 - 0.25), shift) <= 0) t0 = Math.max(-W * 0.5, t0 - 0.25);
    if (t1 - t0 < Math.min(W, 2.4)) {
      t0 = -W * 0.5; t1 = W * 0.5;
      for (let it = 0; it < 4; it++) {
        let worst = 0;
        for (let q = 0; q <= 8; q++) worst = Math.max(worst, intrusion((q / 8 - 0.5) * W, shift));
        if (worst <= 0) break;
        shift += worst + 0.05;
      }
    }
    c.shift = shift; c.t0 = t0; c.t1 = t1;
    const Wc = t1 - t0, tm = (t0 + t1) * 0.5;
    const cx = o.x + ux * tm + nx * shift, cz = o.z + uz * tm + nz * shift;
    const yaw = rowYaw(nx, nz);
    const L = d.hx * 2;
    let n = Math.floor((Wc + 0.3) / (L + 0.04));
    if (n >= 1) {
      const pitch = Math.max(L + 0.04, Wc / n);
      for (let k = 0; k < n; k++) {
        const t = (k - (n - 1) / 2) * pitch;
        const v = type === T.WATER ? (k + (c.oi & 1)) & 1 : (k === 0 || k === n - 1) && n > 2 ? 1 : 0;
        add({
          t: type, x: cx + ux * t + (rnd() - 0.5) * 0.04, z: cz + uz * t + (rnd() - 0.5) * 0.04,
          yaw: yaw + (rnd() - 0.5) * 0.03, v, tag: 'closure', grp: c.oi,
        });
        // a cone in every gap that is wide enough to notice
        if (k > 0 && pitch - L > 0.45) add({ t: T.CONE, x: cx + ux * (t - pitch / 2), z: cz + uz * (t - pitch / 2), yaw, tag: 'closure' });
      }
    } else {
      n = Math.max(2, Math.round(Wc / 0.7));
      for (let k = 0; k < n; k++) {
        const t = (k - (n - 1) / 2) * (Wc / n);
        add({ t: T.CONE, x: cx + ux * t, z: cz + uz * t, yaw, tag: 'closure' });
      }
    }
    // one continuous collider across the whole mouth (+0.35 m each end), on the track-side face
    const face = Math.max(0, d.hz - 0.15), ext = Wc * 0.5 + 0.35;
    walls.push(wallY(cx - ux * ext - nx * face, cz - uz * ext - nz * face, cx + ux * ext - nx * face, cz + uz * ext - nz * face,
      1.15, { kind: 'opening', opening: c.oi, side }));
    c.rowWidth = Wc;
    // A mouth line that hugs the kerb (oblique side street on a bend) can leave the corridor again beyond the
    // trimmed row: such end pieces get a line of cones with their own collider (lions_gate_grouse_run opening 2
    // had 1.1 m open at one end).
    for (const dir of [-1, 1]) {
      const tEdge = dir < 0 ? t0 : t1, tEnd = dir * W * 0.5;
      let a = null;
      const flush = (b) => {
        if (a == null) return;
        const lo = Math.min(a, b), hi = Math.max(a, b);
        a = null;
        if (hi - lo < 0.5) return;
        const nC = Math.max(2, Math.round((hi - lo) / 0.7) + 1);
        for (let k = 0; k < nC; k++) {
          const t = lo + ((hi - lo) * k) / (nC - 1);
          add({ t: T.CONE, x: o.x + ux * t + nx * (shift + 0.05), z: o.z + uz * t + nz * (shift + 0.05), yaw, tag: 'closure', prio: 0 });
        }
        walls.push(wallY(o.x + ux * (lo - 0.2) + nx * shift, o.z + uz * (lo - 0.2) + nz * shift, o.x + ux * (hi + 0.2) + nx * shift, o.z + uz * (hi + 0.2) + nz * shift,
          1.0, { kind: 'opening', opening: c.oi, side }));
      };
      for (let t = tEdge + dir * 0.25; dir * (tEnd - t) >= -1e-6; t += dir * 0.25) {
        const okHere = intrusion(t, shift + 0.25) <= 0;
        if (okHere && a == null) a = t;
        if (!okHere) flush(t - dir * 0.25);
      }
      flush(tEnd);
    }

    if (kind !== 'side') continue;
    // ---- set dressing behind the row (in the closed street)
    const behind = (t, dist) => ({ x: cx + ux * t + nx * dist, z: cz + uz * t + nz * dist });
    if (Wc >= 4.5) {
      const count = Wc >= 17 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const q = behind(count === 2 ? (k ? Wc / 4 : -Wc / 4) : (rnd() - 0.5) * Math.min(2, Wc * 0.15), 1.25);
        add({ t: T.CLOSED, x: q.x, z: q.z, yaw: yaw + (rnd() - 0.5) * 0.12, v: c.oi % 3 === 2 ? 1 : 0, tag: 'closure', far: 1 });
      }
    }
    const coneN = Wc >= 9 ? 3 : 2;
    const sgn = rnd() < 0.5 ? -1 : 1;
    for (let k = 0; k < coneN; k++) {
      const q = behind(sgn * (Wc * 0.5 - 0.6 - k * 1.1), 0.95 + k * 0.9);
      add({ t: T.CONE, x: q.x, z: q.z, yaw: yaw + rnd() * TAU, tag: 'closure', far: 1 });
    }
    const roll = rnd();
    if (Wc >= 8.5 && roll < 0.38) {
      const q = behind(-sgn * Wc * 0.14, 5.2);
      add({ t: T.TRUCK, x: q.x, z: q.z, yaw: yaw + Math.PI * 0.5 + (rnd() - 0.5) * 0.5, v: (rnd() * 3) | 0, tag: 'closure', far: 1 });
    } else if (Wc >= 7.5 && roll < 0.7) {
      const nf = Math.min(3, Math.floor((Wc - 0.4) / 3.56));
      for (let k = 0; k < nf; k++) {
        const q = behind((k - (nf - 1) / 2) * 3.56, 3.1);
        add({ t: T.FENCE, x: q.x, z: q.z, yaw, v: 1 + ((c.oi * 5 + k * 3) % BRAND_COUNT), tag: 'closure', far: 1, prio: 2 });
      }
    }
  }

  // ====================================================================== 2. start / finish
  const start = route.start || (P.at(0, A), { x: A.x, z: A.z, yaw: A.yaw });
  P.project(start.x, start.z, pr);
  const sStart = pr.s;
  P.at(sStart, A);
  const startHw = A.hw, startYaw = A.yaw;
  const startInfo = { x: A.x, z: A.z, yaw: startYaw, s: sStart, hw: startHw };
  decals.push({ kind: 'checker', x: A.x, z: A.z, yaw: startYaw, hx: startHw - 0.15, hz: 1.0, s: sStart });
  const SPAN_OFFS = [0.95, 1.7, 2.5, 3.3, 4.2, 5.2, 6.4];
  startInfo.gantry = spanPiece(T.GANTRY, sStart, SPAN_OFFS, { tag: 'start' }, true);
  claim(1, sStart - 1.3, sStart + 1.3);
  claim(-1, sStart - 1.3, sStart + 1.3);
  const grid = route.grid || [];
  for (let i = 0; i < grid.length; i++) {
    const g = grid[i];
    P.project(g.x, g.z, pr);
    decals.push({ kind: 'grid', x: g.x, z: g.z, yaw: g.yaw ?? startYaw, hx: 1.25, hz: 2.5, n: i + 1, s: pr.s });
  }
  // confetti cannons and impact bales at the gantry legs
  for (const side of [-1, 1]) {
    edgePoint(sStart + 1.5, side, 0.95, pa);
    add({ t: T.CANNON, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), tag: 'start' });
    edgePoint(sStart - 1.45, side, 0.62, pa);
    add({ t: T.HAY, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: 1, tag: 'start' });
  }
  /** Try a set piece beside the track: first free + unblocked candidate wins. */
  const setPiece = (type, stations, sides, gapToKerb, o = {}, want = 1) => {
    const d = DEF[type];
    const got = [];
    for (const ds of stations) for (const side of sides) {
      if (got.length >= want) return got;
      const s = sStart + ds;
      if (!closed && (s < d.hx || s > total - d.hx)) continue;
      if (!isFree(side, s - d.hx - 0.6, s + d.hx + 0.6)) continue;
      edgePoint(s, side, gapToKerb + d.hz, pa);
      if (Math.abs(pa.curv) > 1 / 60) continue;
      const p = add({ t: type, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), far: 1, tag: 'start', ...o, v: (o.v | 0) + got.length });
      if (p) { claim(side, s - d.hx - 0.6, s + d.hx + 0.6); p.side = side; got.push(p); }
    }
    return got;
  };
  // Without a synchronous isBlocked (layout in a worker) extra candidates are placed as alternatives:
  // pieces sharing p.alt are tried in order by the client, which keeps the first altKeep[p.alt]
  // that are clear of buildings.
  const altKeep = { hut: 1, stand: 2, tower: 1 };
  const spare = isBlocked ? 0 : 2;
  const hut = setPiece(T.HUT, [-5.5, 6, -12, 14], [1, -1], 0.9, { alt: 'hut' }, 1 + spare)[0];
  setPiece(T.STAND, [20, -24, 40, -44, 62, 84, -66], [1, -1], 1.5, { alt: 'stand' }, 2 + spare * 2);
  setPiece(T.TOWER, [13, -14, 30, -32, 48], hut ? [-hut.side, hut.side] : [-1, 1], 1.0, { alt: 'tower' }, 1 + spare);
  // street banner on the approach to the line
  {
    const s = sStart - 64;
    if ((closed || s > 10) && isFree(1, s - 1, s + 1) && isFree(-1, s - 1, s + 1)) {
      if (spanPiece(T.BANNER, s, [1.05, 1.8, 2.6], { tag: 'start' }, false, 34)) {
        claim(1, s - 0.8, s + 0.8);
        claim(-1, s - 0.8, s + 0.8);
      }
    }
  }

  // ========================================================================= 3. checkpoints
  const cps = [];
  const cpIdx = route.checkpoints || [];
  for (let k = 0; k < cpIdx.length; k++) {
    const i = clamp(cpIdx[k] | 0, 0, P.n - 1);
    const s = P.cum[Math.min(i, P.m)];
    P.at(s, A);
    const cp = { k, i, s, x: A.x, y: A.y, z: A.z, yaw: A.yaw, hw: A.hw, kind: 'line' };
    cps.push(cp);
    if (k === 0 && Math.abs(s - sStart) < 12) { cp.kind = 'gantry'; continue; }
    const wantArch = k % 2 === 0 || cpIdx.length <= 4;
    const free = isFree(1, s - 1.2, s + 1.2) && isFree(-1, s - 1.2, s + 1.2);
    let placed = false;
    if (wantArch && free && A.hw <= 11) {
      placed = !!spanPiece(T.ARCH, s, [0.85, 1.5, 2.3], { v: k % 4, cp: k, tag: 'checkpoint' }, false, 30);
      if (placed) cp.kind = 'arch';
      P.at(s, A);
    }
    if (!placed) {
      let any = false;
      for (const side of [-1, 1]) {
        // slide along the kerb out of a closure if the checkpoint sits in a mouth
        let sp = s;
        if (!isFree(side, s - 0.6, s + 0.6)) {
          const f = freeSpans(side, s - 14, s + 14, 0.4);
          let bestD = Infinity;
          for (const iv of f) {
            if (iv[1] - iv[0] < 0.6) continue;
            const cnd = clamp(s, iv[0] + 0.3, iv[1] - 0.3);
            if (Math.abs(cnd - s) < bestD) { bestD = Math.abs(cnd - s); sp = cnd; }
          }
          if (bestD === Infinity) continue;
        }
        edgePoint(sp, side, 0.58, pa);
        if (add({ t: T.PYLON, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: side > 0 ? 1 : 0, cp: k, tag: 'checkpoint' })) {
          any = true;
          claim(side, sp - 0.7, sp + 0.7);
        }
      }
      if (any) cp.kind = 'pylon';
    } else {
      claim(1, s - 1.3, s + 1.3);
      claim(-1, s - 1.3, s + 1.3);
      for (const side of [-1, 1]) {
        edgePoint(s - 1.5, side, 0.62, pa);
        add({ t: T.HAY, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: k & 1, tag: 'checkpoint' });
      }
    }
  }

  // ============================================================================= 4. corners
  const corners = (route.corners || []).map((c, ci) => {
    const s = P.cum[clamp(c.i | 0, 0, P.m)];
    const ang = Math.abs(c.angle || 0), R = Math.max(4, c.radius || 20);
    const arc = clamp(R * ang * DEG, 8, 90);
    const cat = ang >= 135 || (ang >= 100 && R < 14) ? 3 : ang >= 60 ? 2 : ang >= 30 ? 1 : 0;
    return { ci, s, ang, R, arc, cat, dir: c.dir >= 0 ? 1 : -1, out: c.dir >= 0 ? -1 : 1 };
  }).sort((a, b) => a.s - b.s);
  const prevCornerExit = (c) => {
    let bestS = -Infinity;
    for (const o of corners) {
      if (o === c) continue;
      for (const sh of shifts) {
        const e = o.s + o.arc * 0.5 + sh;
        if (e < c.s - c.arc * 0.5 && e > bestS) bestS = e;
      }
    }
    return bestS;
  };
  for (const c of corners) {
    if (c.cat === 0 && c.ang < 15) continue;
    const side = c.out;
    const sIn = c.s - c.arc * 0.5, sOut = c.s + c.arc * 0.5;
    // protective wall along the outside, clipped by closures / gantry / arches
    if (c.cat >= 1) {
      const tyres = c.cat >= 2 && c.R < 42;
      const [w0, w1] = clampSpan(sIn - 4, sOut + Math.min(22, 6 + c.arc * 0.5));
      for (const [a, b] of freeSpans(side, w0, w1, 0.3)) {
        if (b - a < 1.4) continue;
        // tyres only where cars actually arrive (apex to exit, max 44 m); the rest concrete
        let ta = a, tb = a;
        if (tyres) { ta = Math.max(a, c.s - Math.min(c.arc * 0.35, 12)); tb = Math.min(b, ta + 44); if (tb - ta < 2) tb = ta; }
        const concrete = (x0, x1) => {
          if (x1 - x0 < 3.1) return;
          edgeLine(side, x0, x1, { type: T.JERSEY, len: 3.0, gap: 0.05, off: 0.15, wallOff: 0, wallH: 1.15, variant: (k) => (k % 3 === 0 ? 1 : 0), jitter: 0.05, tag: 'corner' });
        };
        concrete(a, ta - 0.2);
        if (tb > ta) {
          edgeLine(side, ta, tb, { type: T.TYRES, len: 0.66, gap: 0.03, off: 0.36, wallOff: 0.03, wallH: 1.25, variant: (k) => (k % 5 === 2 ? 1 : k % 5 === 4 ? 2 : 0), jitter: 0.03, tag: 'corner' });
        }
        concrete(tb + 0.2, b);
        claim(side, a, b);
      }
    }
    // chevron boards behind the wall, facing the arriving cars
    const nBoard = [1, 2, 4, 5][c.cat];
    const big = c.cat >= 2 ? 2 : 0;
    const b0 = c.cat === 0 ? c.s : c.s - c.arc * 0.3, b1 = c.cat === 0 ? c.s : c.s + c.arc * 0.55;
    for (let k = 0; k < nBoard; k++) {
      const s = nBoard === 1 ? (b0 + b1) * 0.5 : b0 + ((b1 - b0) * k) / (nBoard - 1);
      if (!closed && (s < 0 || s > total)) continue;
      for (const off of [1.35, 0.95]) {
        edgePoint(s, side, off, pa);
        if (add({ t: T.CHEVRON, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side) - side * 0.35, v: big | (c.dir < 0 ? 1 : 0), tag: 'corner' })) break;
      }
    }
    // warning boards on the approach
    if (c.cat >= 2) {
      const room = sIn - prevCornerExit(c);
      const signAt = (dist, type, v) => {
        if (room < dist + 12) return;
        let s = sIn - dist;
        if (!closed && s < 2) return;
        if (!isFree(side, s - 0.8, s + 0.8)) {
          const f = freeSpans(side, s - 16, s + 16, 0.5).filter((iv) => iv[1] - iv[0] > 1.4);
          if (!f.length) return;
          let bestD = Infinity, bs = s;
          for (const iv of f) { const cnd = clamp(s, iv[0] + 0.7, iv[1] - 0.7); if (Math.abs(cnd - s) < bestD) { bestD = Math.abs(cnd - s); bs = cnd; } }
          s = bs;
        }
        edgePoint(s, side, 0.75, pa);
        if (add({ t: type, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side) - side * 0.7, v, tag: 'corner' })) claim(side, s - 0.7, s + 0.7);
      };
      signAt(clamp(room - 14, 60, 100) | 0, T.ARROW, c.dir < 0 ? 1 : 0);
      if (c.cat === 3) { signAt(150, T.DIST, 0); signAt(100, T.DIST, 1); signAt(50, T.DIST, 2); }
    }
  }

  // ======================================== 5. corridor narrower than the road: continuous line
  if (roadProbe) {
    const STEP = 4, PROBE = 2.4, MIN_RUN = 10;
    for (const side of [-1, 1]) {
      const runs = [];
      let runStart = -1;
      const nSteps = Math.floor(total / STEP);
      for (let i = 0; i <= nSteps; i++) {
        const s = i * STEP;
        edgePoint(s, side, PROBE, pa);
        const on = i < nSteps && roadProbe(pa.x, pa.z);
        if (on && runStart < 0) runStart = s;
        if (!on && runStart >= 0) { if (s - runStart >= MIN_RUN) runs.push([runStart, s - STEP * 0.5]); runStart = -1; }
      }
      for (const [r0, r1] of runs) {
        for (const [a, b] of freeSpans(side, r0, r1, 0.4)) {
          if (b - a < 6) continue;
          const long = b - a > 30;
          edgeLine(side, a, b, long
            ? { type: T.JERSEY, len: 3.0, gap: 0.05, off: 0.15, wallOff: 0, wallH: 1.15, variant: (k) => (k % 4 === 1 ? 1 : 0), jitter: 0.05, tag: 'partial' }
            : { type: T.WATER, len: 2.0, gap: 0.06, off: 0.12, wallOff: 0, wallH: 1.15, variant: (k) => k & 1, jitter: 0.04, tag: 'partial' });
          claim(side, a, b);
        }
      }
    }
  }

  // ============================================================== 6. fences, crowd, flags, bunting
  // score = distance to the nearest point of interest (start line, checkpoint, corner): runs far from
  // everything are the first to go when the triangle budget is tight.
  const poi = [sStart, ...cps.map((c) => c.s), ...corners.filter((c) => c.cat >= 1).map((c) => c.s)];
  const poiDist = (s) => {
    let d = Infinity;
    for (const q of poi) {
      let v = Math.abs(q - s);
      if (closed) v = Math.min(v, total - v);
      if (v < d) d = v;
    }
    return d;
  };
  const startDist = (s) => { const v = Math.abs(s - sStart); return closed ? Math.min(v, total - v) : v; };
  const PANEL = 3.56;
  const fenceCover = [[], []]; // station intervals covered by placed fence panels, per side
  for (const side of [-1, 1]) {
    const [f0, f1] = [0, total];
    for (const [a, b] of freeSpans(side, f0, f1, 1.0)) {
      let s = a + 0.5 + rnd() * 6;
      while (s < b - PANEL * 3) {
        const nearStart = startDist(s) < 150;
        const nPan = Math.min(Math.floor((b - s) / PANEL), nearStart ? 9 + ((rnd() * 4) | 0) : 4 + ((rnd() * 5) | 0));
        if (nPan < 3) break;
        const e = s + nPan * PANEL;
        const score = poiDist((s + e) * 0.5);
        const brand0 = (rnd() * BRAND_COUNT) | 0;
        const bannerEvery = nearStart ? 1 : 2;
        const run = edgeLine(side, s, e, {
          // prio 0: a fence panel carries a collider, so the budget must never take the panel and leave the wall
          type: T.FENCE, len: 3.5, gap: 0.06, off: 0.95, wallOff: 0.8, wallH: 2.0, jitter: 0.03, tag: 'fence', prio: 0,
          variant: (k) => (k % bannerEvery === 0 ? 1 + ((brand0 + ((k / bannerEvery) | 0)) % BRAND_COUNT) : 0),
        });
        for (const p of run) { p.score = score; fenceCover[sideIdx(side)].push([p.s - DEF[T.FENCE].hx - 0.1, p.s + DEF[T.FENCE].hx + 0.1]); }
        // spectators behind the fence near the action
        if (score < 70 || nearStart) {
          for (let q = s + 2.2; q < e - 2; q += 4.3) {
            if (rnd() < (nearStart ? 0.85 : 0.5)) {
              edgePoint(q, side, 2.05, pa);
              const p = add({ t: T.CROWD, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: (rnd() * 4) | 0, far: 1, tag: 'crowd', prio: 3 });
              if (p) p.score = score + 5;
            }
          }
        }
        if (nearStart || rnd() < 0.3) {
          edgePoint(e + 0.9, side, 1.0, pa);
          const p = add({ t: T.FLAG, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: (rnd() * BRAND_COUNT) | 0, tag: 'flag', prio: 3 });
          if (p) p.score = score;
        }
        s = e + (nearStart ? 6 + rnd() * 8 : 24 + rnd() * 30);
      }
    }
  }
  // ---- close the kerb line: every stretch of edge that is neither claimed (closures, corner walls, set
  // pieces, partial lines) nor covered by fence panels gets a low barrier, so the corridor edge race.js holds
  // (_holdInCorridor) is always a wall the player can see. Wide roads get low concrete, the rest red / white
  // plastic. A barrier dropped because a building stands there leaves the building as the visible wall.
  const RAIL_LEN = DEF[T.RAIL].hx * 2;
  const RAIL_BRIDGE = 3.2; // m: claims shorter than this between two rail spans get a collider across them
  for (const side of [-1, 1]) {
    const si = sideIdx(side);
    for (const iv of fenceCover[si]) claims[si].push(iv);
    const [f0, f1] = clampSpan(0, total);
    let prevEnd = -Infinity;
    for (const [a, b] of freeSpans(side, f0, f1, 0.05)) {
      if (b - a < 0.8) continue;
      // a short claim between two filled spans (checkpoint pylon, sign, gantry leg) keeps the collider line
      // closed: the piece standing there is the visible part (a 1.5 m slot beside a pylon let a car out)
      if (a - prevEnd < RAIL_BRIDGE) {
        const e0 = edgePoint(prevEnd, side, 0.12, {}), e1 = edgePoint(a, side, 0.12, {});
        walls.push(wallY(e0.x, e0.z, e1.x, e1.z, 1.0, { kind: 'rail', side }));
      }
      prevEnd = b;
      P.at((a + b) * 0.5, A);
      const concrete = A.hw >= 7 ? 1 : 0;
      const placed = edgeLine(side, a, b, {
        type: T.RAIL, len: RAIL_LEN, gap: 0.04, off: 0.36, wallOff: 0.12, wallH: 1.0, jitter: 0.02, tag: 'rail', prio: 0,
        variant: () => concrete,
      });
      // the line stops up to 0.65 of a panel before the end of the span: a short plastic block closes it
      const last = placed.length ? placed[placed.length - 1].s + DEF[T.RAIL].hx : a;
      if (b - last > 0.5) {
        const sm = Math.max(a + 1.0, b - 1.0);
        edgePoint(sm, side, 0.36, pa);
        const q = add({ t: T.WATER, x: pa.x, z: pa.z, yaw: yawFacingTrack(pa.yaw, side), v: placed.length & 1, tag: 'rail', prio: 0 });
        if (q) {
          const e0 = edgePoint(sm - 1.0, side, 0.12, {}), e1 = edgePoint(sm + 1.0, side, 0.12, {});
          walls.push(wallY(e0.x, e0.z, e1.x, e1.z, 1.0, { kind: 'rail', side }));
        }
      }
      claim(side, a, b);
    }
  }
  // bunting across a few straights
  {
    let last = -Infinity, count = 0;
    for (let s = 60; s < total - 40 && count < 5; s += 20) {
      if (s - last < 320) continue;
      P.at(s, A);
      if (Math.abs(A.curv) > 1 / 250 || poiDist(s) < 36 || A.hw > 12) continue;
      if (!isFree(1, s - 0.8, s + 0.8) || !isFree(-1, s - 0.8, s + 0.8)) continue;
      const p = spanPiece(T.BUNTING, s, [1.1, 1.9], { v: count, tag: 'bunting', prio: 3 }, false, 34);
      if (p) { p.score = 0; last = s; count++; }
    }
  }

  // ================================================================== 7. triangle budget
  let tris = 0, essentialTris = 0;
  for (const p of pieces) { tris += pieceTris(p); if (p.prio === 0) essentialTris += pieceTris(p); }
  if (tris > triBudget) {
    for (let prio = 3; prio >= 1 && tris > triBudget; prio--) {
      const cand = pieces.filter((p) => p.prio === prio).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      for (const p of cand) {
        if (tris <= triBudget) break;
        p.dead = true;
        tris -= pieceTris(p);
        dropped.budget++;
      }
    }
  }
  const kept = pieces.filter((p) => !p.dead);

  // ================================================================== 8. chunks + stats
  const nChunks = Math.max(1, Math.ceil(total / chunkLen));
  const chunks = [];
  for (let i = 0; i < nChunks; i++) chunks.push({ i, s0: i * chunkLen, s1: Math.min(total, (i + 1) * chunkLen), pieces: [], tris: 0, cx: 0, cz: 0, r: 0 });
  const counts = {};
  for (const p of kept) {
    p.chunk = clamp(Math.floor(p.s / chunkLen), 0, nChunks - 1);
    const c = chunks[p.chunk];
    c.pieces.push(p);
    c.tris += pieceTris(p);
    const nm = DEF[p.t].name;
    counts[nm] = (counts[nm] || 0) + 1;
  }
  for (const c of chunks) {
    P.at((c.s0 + c.s1) * 0.5, A);
    c.cx = A.x; c.cz = A.z; c.cy = A.y;
    let r = 0;
    for (const p of c.pieces) r = Math.max(r, Math.hypot(p.x - c.cx, p.z - c.cz) + (p.w ? p.w * 0.5 : 0) + 7);
    c.r = r;
  }
  // A collider must never stand in the carriageway: where the route crosses or doubles back on itself, a
  // barrier line of one stretch can cut through the corridor of the other. Such segments are dropped.
  dropped.wallsInCorridor = 0;
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i];
    let inside = false;
    for (let k = 0; k <= 2 && !inside; k++) {
      P.project(w.x1 + (w.x2 - w.x1) * k * 0.5, w.z1 + (w.z2 - w.z1) * k * 0.5, pr);
      if (pr.dist < pr.hw - WALL_CORRIDOR_DEPTH) inside = true;
    }
    if (inside) { walls.splice(i, 1); dropped.wallsInCorridor++; }
  }
  for (const w of walls) {
    P.project((w.x1 + w.x2) * 0.5, (w.z1 + w.z2) * 0.5, pr);
    w.chunk = clamp(Math.floor(pr.s / chunkLen), 0, nChunks - 1);
  }
  return {
    pieces: kept, walls, decals, checkpoints: cps, chunks, start: startInfo, corners, closures, path: P, altKeep,
    stats: { tris, essentialTris, pieces: kept.length, walls: walls.length, counts, dropped, chunks: nChunks, length: total },
  };
}

// ------------------------------------------------------------------------------------ fixture

/** Rolling test ground for the fixture route (max grade about 6 %). */
export function fixtureHeight(x, z) {
  return 24 + 0.035 * x + 3.5 * Math.sin(z / 85) + 1.5 * Math.sin((x + z) / 140);
}

/**
 * A believable 1.6 km street circuit in the routes.json C.1 schema: long main straight, 90 degree
 * junction corners, a hairpin, a kink, side-street mouths on both sides, an 'oncoming' stretch
 * (corridor = half of a wide two-way road) and a 'median' gap. opts: { cx, cz, id }.
 */
export function makeFixtureRoute(opts = {}) {
  const ox = opts.cx || 0, oz = opts.cz || 0;
  // control polygon (x east, z south), fillet radius, half width of the leg that STARTS at the vertex
  const V = [
    [-210, 0, 30, 7.5], [220, 0, 24, 6.5], [220, -170, 18, 6], [110, -170, 14, 6], [110, -330, 11.5, 6],
    [87, -330, 11.5, 6], [87, -250, 16, 6.5], [-60, -250, 45, 6.5], [-130, -290, 45, 6.5], [-210, -290, 26, 7],
  ];
  const nV = V.length;
  // fillet every vertex, then resample at 4 m
  const poly = []; // {x, z, hw}
  const arcs = [];
  for (let i = 0; i < nV; i++) {
    const p0 = V[(i - 1 + nV) % nV], p1 = V[i], p2 = V[(i + 1) % nV];
    let ax = p1[0] - p0[0], az = p1[1] - p0[1], bx = p2[0] - p1[0], bz = p2[1] - p1[1];
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    ax /= la; az /= la; bx /= lb; bz /= lb;
    const cross = ax * bz - az * bx, dot = ax * bx + az * bz;
    const turn = Math.atan2(cross, dot); // + = right
    const r = p1[2];
    const tlen = Math.min(r * Math.tan(Math.abs(turn) / 2), la * 0.49, lb * 0.49);
    const rr = tlen / Math.tan(Math.abs(turn) / 2);
    const sx = p1[0] - ax * tlen, sz = p1[1] - az * tlen;
    const sgn = turn >= 0 ? 1 : -1;
    const cxx = sx + -az * rr * sgn, czz = sz + ax * rr * sgn; // centre = start + right*r*sgn
    const steps = Math.max(2, Math.ceil((rr * Math.abs(turn)) / 2));
    const a0 = Math.atan2(sz - czz, sx - cxx);
    const first = poly.length;
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (turn * k) / steps;
      poly.push({ x: cxx + Math.cos(a) * rr, z: czz + Math.sin(a) * rr, hw: k < steps / 2 ? p0[3] : p1[3] });
    }
    arcs.push({ mid: first + (steps >> 1), turn, r: rr });
  }
  // resample closed polyline every 4 m, starting at the start line on the main straight
  const closedPoly = poly.concat([poly[0]]);
  const cum = [0];
  for (let i = 1; i < closedPoly.length; i++) cum.push(cum[i - 1] + Math.hypot(closedPoly[i].x - closedPoly[i - 1].x, closedPoly[i].z - closedPoly[i - 1].z));
  const total = cum[cum.length - 1];
  const n = Math.round(total / 4);
  const step = total / n;
  const sampleAt = (s) => {
    s = ((s % total) + total) % total;
    let k = 1;
    while (k < cum.length - 1 && cum[k] < s) k++;
    const f = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
    const a = closedPoly[k - 1], b = closedPoly[k];
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, hw: a.hw + (b.hw - a.hw) * f };
  };
  // station of the start line: x = -60 on the leg V0 -> V1 (z = 0, heading east)
  let sStart = 0;
  for (let s = 0; s < total; s += 0.5) {
    const p = sampleAt(s);
    if (Math.abs(p.z) < 0.01 && Math.abs(p.x + 60) < 0.3) { sStart = s; break; }
  }
  const path = [], halfWidth = [], pts = [];
  for (let i = 0; i < n; i++) {
    const p = sampleAt(sStart + i * step);
    pts.push(p);
    path.push(Math.round((p.x + ox) * 100) / 100, Math.round((p.z + oz) * 100) / 100);
    halfWidth.push(Math.round(p.hw * 4) / 4);
  }
  const idxOfStation = (s) => Math.round((((s - sStart) % total) + total) % total / step) % n;
  const corners = [];
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    corners.push({ i: idxOfStation(cum[a.mid]), dir: a.turn >= 0 ? 1 : -1, angle: Math.round(Math.abs(a.turn) / DEG), radius: Math.round(a.r * 10) / 10 });
  }
  // merge the two halves of the hairpin (V4, V5) into one 180 degree corner
  const h1 = corners[4], h2 = corners[5];
  h1.i = Math.round((h1.i + h2.i) / 2); h1.angle = h1.angle + h2.angle; h1.radius = 12;
  corners.splice(5, 1);
  corners.sort((a, b) => a.i - b.i);

  const openings = [];
  const mouth = (x, z, yawDeg, width, kind = 'side') => openings.push({ x: x + ox, z: z + oz, yaw: yawDeg * DEG, width, kind });
  // main straight (heading east, z = 0, hw 7.5): side streets north (z < 0) and south (z > 0)
  mouth(-120, 7.5, 90, 12); mouth(30, 7.5, 90, 14); mouth(130, 7.5, 90, 9);
  mouth(-120, -7.5, 90, 12); mouth(60, -7.5, 90, 5);
  // junction V1 (east -> north): the street continues east and south
  mouth(220 + 6.5, 2, 0, 15); mouth(214, 7.5, 90, 13);
  // junction V2 (north -> west): continues north and east
  mouth(220, -170 - 6, 90, 13); mouth(226.5, -168, 0, 12);
  // leg V2 -> V3 (heading west): alley on the north side
  mouth(165, -176, 90, 4.5);
  // V3 (west -> north): continues west
  mouth(110 - 6, -172, 0, 12);
  // leg V3 -> V4 (north): side street east
  mouth(116, -250, 0, 11);
  // hairpin legs share a wide boulevard: median gap between them
  mouth(98.5, -285, 0, 9, 'median');
  // leg V6 (heading west, z = -250): streets south
  mouth(20, -243.5, 90, 12); mouth(-40, -256.5, 90, 10);
  // last leg (heading south along x = -210, hw 7): corridor uses the west half of a wide road
  mouth(-203, -150, 180, 150, 'oncoming');
  mouth(-217, -120, 0, 11); mouth(-217, -230, 0, 8);
  // V0 (south -> east): street continues south and west
  mouth(-210, 7.5, 90, 14); mouth(-217.5, 2, 0, 12);

  const yawAt = (i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    return Math.atan2(b.x - a.x, -(b.z - a.z));
  };
  const checkpoints = [0];
  for (let s = 190; s < total - 120; s += 205) checkpoints.push(Math.round(s / step));
  const startYaw = yawAt(0);
  const fx = Math.sin(startYaw), fz = -Math.cos(startYaw), rx = Math.cos(startYaw), rz = Math.sin(startYaw);
  const grid = [];
  for (let k = 0; k < 8; k++) {
    const back = 6 + k * 5.5, lat = k % 2 ? 2.4 : -2.4;
    grid.push({ x: pts[0].x + ox - fx * back + rx * lat, z: pts[0].z + oz - fz * back + rz * lat, yaw: startYaw });
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x + ox); maxX = Math.max(maxX, p.x + ox); minZ = Math.min(minZ, p.z + oz); maxZ = Math.max(maxZ, p.z + oz); }
  return {
    id: opts.id || 'fixture_circuit', name: 'Fixture Street Circuit', city: 'Vancouver', type: 'circuit', laps: 3,
    difficulty: 2, description: 'Synthetic stand-in circuit for the track dressing.', lengthM: Math.round(total), landmarks: [],
    path, halfWidth, start: { x: pts[0].x + ox, z: pts[0].z + oz, yaw: startYaw }, grid, checkpoints, openings, corners,
    itemRows: [Math.round(400 / step), Math.round(1000 / step)], boostPads: [{ i: Math.round(300 / step), lateral: -2.5 }],
    bounds: { minX: minX - 20, minZ: minZ - 20, maxX: maxX + 20, maxZ: maxZ + 20 },
  };
}
