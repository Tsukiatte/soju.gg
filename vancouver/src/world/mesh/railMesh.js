// SkyTrain mesh builders + data/rail.bin decoder. Pure ES module: no DOM, no three import, typed
// arrays in / out, usable from the page, a worker or Node (tools/export).
// Format of rail.bin: docs/contracts/transit.md.
//
// Public surface
//   decodeRail(arrayBuffer) -> { lines, stations, paths }
//   MeshBuilder              growable flat-shaded triangle soup (positions relative to an origin)
//   buildGuideway(b, path, i0, i1, opts)   deck / ballast / rails / piers for path points i0..i1
//   buildStation(b, signs, st, opts)       platforms, canopy, concourse, stairs (+ sign quads)
//   buildCar(length) -> { positions, normals, colors(RGBA: a = part class), indices }
//   CAR_PART                 meaning of the colour alpha of buildCar vertices
//
// Conventions: world x east, y up, z south. A path "frame" at a point is (forward f, right r) with
// r = (-f.z, f.x). Cross-sections are listed clockwise as seen looking along +f (left side going
// up, top going right, right side going down), which makes every extruded quad face outwards.

export const KIND_GRADE = 0;
export const KIND_ELEVATED = 1;
export const KIND_UNDERGROUND = 2;
export const PF_SHARED = 4;
export const PF_PLATFORM = 8;
export const PF_SINGLE = 16;

// ---- dimensions (metres) ---------------------------------------------------------------
export const DECK_EDGE = 1.65; // deck half width beyond the outer track centre (7.5 m for twin track)
const DECK_TOP = -0.18; // deck surface below top of rail
const PARAPET_TOP = 0.55;
const PARAPET_W = 0.25;
const FASCIA_BOTTOM = -0.6;
const DECK_BOTTOM = -1.8; // 1.6 m deep box girder
const PIER_HALF = 0.8;
const PIER_CAP_H = 1.5;
const PIER_EVERY = 3; // path points (10 m apart) between piers
const BALLAST_EDGE = 1.75;
const RAIL_GAUGE_HALF = 0.72;
const RAIL_W = 0.14;
const PLATFORM_W = 3.6;
const PLATFORM_GAP = 1.55; // track centre to platform edge
const PLATFORM_TOP = 0.95;
const CANOPY_EAVE = 4.7;
const CANOPY_RISE = 1.1;

// ---- palette (sRGB hex; converted to the linear bytes vertex colours need) ---------------
const srgb = (hex) => {
  const f = (v) => {
    const c = v / 255;
    return Math.round(255 * (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  };
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)];
};
const C = {
  deckTop: srgb(0x9a968c), parapet: srgb(0xc9c4b6), parapetTop: srgb(0xd8d3c6), fascia: srgb(0xbdb7a8),
  girderSide: srgb(0x8f897c), girderBottom: srgb(0x6a655c), pier: srgb(0xb4ae9f), pierShade: srgb(0x8d877a),
  ballast: srgb(0x77706a), ballastSide: srgb(0x645e58), rail: srgb(0x4a4744), lim: srgb(0xa9adb0),
  platform: srgb(0xb9b4a8), platformEdge: srgb(0xe2c21c), platformSide: srgb(0x7f7a70),
  canopy: srgb(0xa9c3cf), canopyUnder: srgb(0x5d6f78), post: srgb(0x3f6f9c), band: srgb(0x0c4da2),
  concourse: srgb(0x9fb3b8), glass: srgb(0x3e6f7c), stair: srgb(0x8e9aa0), far: srgb(0xb0aa9c),
};

// ---- centre-line smoothing ----------------------------------------------------------------
// The data is a polyline resampled every ~10 m that keeps the source's corners, so the deck and
// the trains kinked at those points. Laplacian passes spread each corner over its neighbours;
// every point stays within SMOOTH_MAX_DEV of the data and the point count (stop, pier and flag
// indices) is unchanged. Straight track is a fixed point of the filter, so it does not move.
const SMOOTH_PASSES = 8;
const SMOOTH_LAMBDA = 0.5;
const SMOOTH_MAX_DEV = 0.5; // m
function smoothPath(x, z, n) {
  if (n < 3) return;
  const x0 = Float64Array.from(x);
  const z0 = Float64Array.from(z);
  const tx = new Float64Array(n);
  const tz = new Float64Array(n);
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    for (let i = 1; i < n - 1; i++) {
      tx[i] = x[i] + SMOOTH_LAMBDA * ((x[i - 1] + x[i + 1]) * 0.5 - x[i]);
      tz[i] = z[i] + SMOOTH_LAMBDA * ((z[i - 1] + z[i + 1]) * 0.5 - z[i]);
    }
    for (let i = 1; i < n - 1; i++) {
      let dx = tx[i] - x0[i];
      let dz = tz[i] - z0[i];
      const d = Math.hypot(dx, dz);
      if (d > SMOOTH_MAX_DEV) {
        dx *= SMOOTH_MAX_DEV / d;
        dz *= SMOOTH_MAX_DEV / d;
      }
      x[i] = x0[i] + dx;
      z[i] = z0[i] + dz;
    }
  }
}

// Tight curves still turn several degrees per 10 m point; extra points on a Catmull-Rom spline
// through the data split each such segment so no vertex turns much more than REFINE_DEG.
// `oi` keeps the data index of every original point (-1 for inserted ones): pier spacing uses it.
const REFINE_DEG = 2.5;
const REFINE_MAX = 3; // extra points per segment
function turnDeg(x, z, n, i) {
  if (i <= 0 || i >= n - 1) return 0;
  const a1 = Math.atan2(x[i] - x[i - 1], z[i] - z[i - 1]);
  const a2 = Math.atan2(x[i + 1] - x[i], z[i + 1] - z[i]);
  let d = Math.abs(a2 - a1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return (d * 180) / Math.PI;
}
function refineCurves(src) {
  const { n, x, z, y, g, half, flags } = src;
  const extra = new Uint8Array(Math.max(0, n - 1));
  let total = n;
  for (let i = 0; i < n - 1; i++) {
    const t = Math.max(turnDeg(x, z, n, i), turnDeg(x, z, n, i + 1));
    extra[i] = Math.min(REFINE_MAX, Math.floor(t / REFINE_DEG));
    total += extra[i];
  }
  const o = {
    n: total, x: new Float64Array(total), z: new Float64Array(total), y: new Float32Array(total), g: new Float32Array(total),
    half: new Float32Array(total), flags: new Uint8Array(total), oi: new Int32Array(total), map: new Int32Array(n),
  };
  let w = 0;
  for (let i = 0; i < n; i++) {
    o.map[i] = w;
    o.x[w] = x[i]; o.z[w] = z[i]; o.y[w] = y[i]; o.g[w] = g[i]; o.half[w] = half[i]; o.flags[w] = flags[i]; o.oi[w] = i;
    w++;
    if (i === n - 1) break;
    const e = extra[i];
    const a = Math.max(0, i - 1), d = Math.min(n - 1, i + 2), j = i + 1;
    for (let k = 1; k <= e; k++) {
      const t = k / (e + 1), t2 = t * t, t3 = t2 * t;
      // uniform Catmull-Rom (points are evenly spaced, so it stays close to centripetal)
      const c0 = -0.5 * t3 + t2 - 0.5 * t, c1 = 1.5 * t3 - 2.5 * t2 + 1, c2 = -1.5 * t3 + 2 * t2 + 0.5 * t, c3 = 0.5 * t3 - 0.5 * t2;
      o.x[w] = c0 * x[a] + c1 * x[i] + c2 * x[j] + c3 * x[d];
      o.z[w] = c0 * z[a] + c1 * z[i] + c2 * z[j] + c3 * z[d];
      o.y[w] = y[i] + (y[j] - y[i]) * t;
      o.g[w] = g[i] + (g[j] - g[i]) * t;
      o.half[w] = half[i] + (half[j] - half[i]) * t;
      o.flags[w] = t < 0.5 ? flags[i] : flags[j];
      o.oi[w] = -1;
      w++;
    }
  }
  return o;
}

// ---- decoder ------------------------------------------------------------------------------
export function decodeRail(buffer) {
  const dv = new DataView(buffer);
  let o = 0;
  const u8 = () => dv.getUint8(o++);
  const u16 = () => ((o += 2), dv.getUint16(o - 2, true));
  const i16 = () => ((o += 2), dv.getInt16(o - 2, true));
  const u32 = () => ((o += 4), dv.getUint32(o - 4, true));
  const i32 = () => ((o += 4), dv.getInt32(o - 4, true));
  const str = (n) => {
    const s = new TextDecoder().decode(new Uint8Array(buffer, o, n));
    o += n;
    return s;
  };
  if (u32() !== 0x4c415256) throw new Error('rail.bin: bad magic');
  const version = u16();
  if (version !== 1) throw new Error('rail.bin: unsupported version ' + version);
  const nLines = u8();
  const nPaths = u8();
  const nStations = u16();
  u16();
  u32();
  const lines = [];
  for (let i = 0; i < nLines; i++) {
    const id = u8();
    const color = [u8(), u8(), u8()];
    const cars = u8();
    const carLength = u8() / 10;
    const vmax = u8() / 3.6;
    u8();
    const headway = u16();
    lines.push({ id, color, cars, carLength, vmax, headway, name: str(u8()) });
  }
  const stations = [];
  for (let i = 0; i < nStations; i++) {
    const x = i32() / 8;
    const z = i32() / 8;
    const y = i16() * 0.05;
    const flags = u8();
    const yaw = (u8() / 256) * Math.PI * 2;
    const platform = u8();
    const lineBits = u8();
    stations.push({ index: i, x, z, y, kind: flags & 3, island: !!(flags & 4), yaw, platform, lineBits, name: str(u8()) });
  }
  const paths = [];
  for (let p = 0; p < nPaths; p++) {
    const line = u8();
    const kind = u8();
    const nStops = u16();
    const n = u32();
    let xq = i32();
    let zq = i32();
    const x = new Float64Array(n);
    const z = new Float64Array(n);
    const y = new Float32Array(n);
    const g = new Float32Array(n);
    const half = new Float32Array(n);
    const flags = new Uint8Array(n);
    const cum = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      xq += i16();
      zq += i16();
      x[i] = xq / 8;
      z[i] = zq / 8;
      y[i] = i16() * 0.05;
      g[i] = i16() * 0.05;
      half[i] = dv.getInt8(o++) / 8;
      flags[i] = u8();
    }
    smoothPath(x, z, n);
    const stops = [];
    for (let s = 0; s < nStops; s++) {
      const station = u16();
      u16();
      stops.push({ station, index: u32() });
    }
    const q = refineCurves({ n, x, z, y, g, half, flags });
    for (const s of stops) s.index = q.map[Math.min(n - 1, s.index)];
    const m = q.n;
    const cumR = new Float64Array(m);
    for (let i = 1; i < m; i++) cumR[i] = cumR[i - 1] + Math.hypot(q.x[i] - q.x[i - 1], q.z[i] - q.z[i - 1]);
    paths.push({ index: p, line, kind, n: m, x: q.x, z: q.z, y: q.y, g: q.g, half: q.half, flags: q.flags, oi: q.oi,
      cum: cumR, length: cumR[m - 1] || 0, stops });
  }
  return { version, lines, stations, paths };
}

// ---- triangle soup ------------------------------------------------------------------------
export class MeshBuilder {
  /** @param maxVerts capacity; quads beyond it are dropped and `overflow` is set. */
  constructor(maxVerts, withUv = false) {
    this.max = maxVerts;
    this.positions = new Float32Array(maxVerts * 3);
    this.normals = new Int8Array(maxVerts * 3);
    this.colors = new Uint8Array(maxVerts * 3);
    this.uvs = withUv ? new Float32Array(maxVerts * 2) : null;
    this.indices = new Uint32Array(Math.ceil(maxVerts * 1.5));
    this.reset(0, 0, 0);
  }
  /** Start over; later vertices are stored relative to (ox, oy, oz). */
  reset(ox, oy, oz) {
    this.ox = ox;
    this.oy = oy;
    this.oz = oz;
    this.nv = 0;
    this.ni = 0;
    this.overflow = false;
  }
  get triangles() {
    return this.ni / 3;
  }
  /** Quad a-b-c-d, counter-clockwise seen from its front. Flat normal, one colour [r,g,b] bytes. */
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col) {
    const v = this.nv;
    if (v + 4 > this.max) {
      this.overflow = true;
      return -1;
    }
    let nx = (by - ay) * (dz - az) - (bz - az) * (dy - ay);
    let ny = (bz - az) * (dx - ax) - (bx - ax) * (dz - az);
    let nz = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx = Math.round((nx / l) * 127);
    ny = Math.round((ny / l) * 127);
    nz = Math.round((nz / l) * 127);
    const P = this.positions;
    const N = this.normals;
    const K = this.colors;
    const { ox, oy, oz } = this;
    let o = v * 3;
    P[o] = ax - ox; P[o + 1] = ay - oy; P[o + 2] = az - oz;
    P[o + 3] = bx - ox; P[o + 4] = by - oy; P[o + 5] = bz - oz;
    P[o + 6] = cx - ox; P[o + 7] = cy - oy; P[o + 8] = cz - oz;
    P[o + 9] = dx - ox; P[o + 10] = dy - oy; P[o + 11] = dz - oz;
    for (let k = 0; k < 4; k++, o += 3) {
      N[o] = nx; N[o + 1] = ny; N[o + 2] = nz;
      K[o] = col[0]; K[o + 1] = col[1]; K[o + 2] = col[2];
    }
    const I = this.indices;
    const i = this.ni;
    I[i] = v; I[i + 1] = v + 1; I[i + 2] = v + 2; I[i + 3] = v; I[i + 4] = v + 2; I[i + 5] = v + 3;
    this.nv = v + 4;
    this.ni = i + 6;
    return v;
  }
  /** Copies of the filled parts (transferable). */
  finish() {
    const out = {
      positions: this.positions.slice(0, this.nv * 3),
      normals: this.normals.slice(0, this.nv * 3),
      colors: this.colors.slice(0, this.nv * 3),
      indices: this.indices.slice(0, this.ni),
      origin: [this.ox, this.oy, this.oz],
      triangles: this.ni / 3,
    };
    if (this.uvs) out.uvs = this.uvs.slice(0, this.nv * 2);
    return out;
  }
}

// A local frame: origin (x, y, z), forward (fx, fz); right = (-fz, fx).
const _us = new Float64Array(12);
const _ys = new Float64Array(12);

/** Extrude the cross-section (us[k], ys[k]) k < n from w0 to w1 along the frame's forward axis. */
function prism(b, x, z, fx, fz, n, us, ys, w0, w1, colOf, closed, caps) {
  const rx = -fz;
  const rz = fx;
  const edges = closed ? n : n - 1;
  for (let k = 0; k < edges; k++) {
    const k2 = (k + 1) % n;
    const ax = x + rx * us[k], az = z + rz * us[k];
    const bx = x + rx * us[k2], bz = z + rz * us[k2];
    b.quad(ax + fx * w0, ys[k], az + fz * w0, bx + fx * w0, ys[k2], bz + fz * w0,
      bx + fx * w1, ys[k2], bz + fz * w1, ax + fx * w1, ys[k], az + fz * w1, colOf(k));
  }
  if (!caps) return;
  // convex end caps as quads fanned from point 0 (n = 4 or 6)
  for (let k = 1; k + 2 < n + 1; k += 2) {
    const a = 0, c1 = k, c2 = k + 1, c3 = Math.min(k + 2, n - 1);
    const px = (i, w) => x + rx * us[i] + fx * w;
    const pz = (i, w) => z + rz * us[i] + fz * w;
    // front cap (faces +f): section order; back cap (faces -f): reversed
    b.quad(px(a, w1), ys[a], pz(a, w1), px(c1, w1), ys[c1], pz(c1, w1), px(c2, w1), ys[c2], pz(c2, w1), px(c3, w1), ys[c3], pz(c3, w1), caps);
    b.quad(px(a, w0), ys[a], pz(a, w0), px(c3, w0), ys[c3], pz(c3, w0), px(c2, w0), ys[c2], pz(c2, w0), px(c1, w0), ys[c1], pz(c1, w0), caps);
  }
}

/** Axis-aligned (in the frame) box: lateral u0..u1, along w0..w1, vertical y0..y1. */
function box(b, x, z, fx, fz, u0, u1, w0, w1, y0, y1, colTop, colSide, colEnd) {
  _us[0] = u0; _ys[0] = y0;
  _us[1] = u0; _ys[1] = y1;
  _us[2] = u1; _ys[2] = y1;
  _us[3] = u1; _ys[3] = y0;
  prism(b, x, z, fx, fz, 4, _us, _ys, w0, w1, (k) => (k === 1 ? colTop : colSide), true, colEnd || colSide);
}

// ---- guideway -----------------------------------------------------------------------------
const SEC_N = 10;
const _secA = new Float64Array(SEC_N);
const _secB = new Float64Array(SEC_N);
const SEC_V = [FASCIA_BOTTOM, PARAPET_TOP, PARAPET_TOP, DECK_TOP, DECK_TOP, PARAPET_TOP, PARAPET_TOP, FASCIA_BOTTOM, DECK_BOTTOM, DECK_BOTTOM];
const SEC_COL = [C.fascia, C.parapetTop, C.parapet, C.deckTop, C.parapet, C.parapetTop, C.fascia, C.girderSide, C.girderBottom, C.girderSide];
// far form: fascia, flat top at deck level, fascia, girder
const FAR_N = 6;
const FAR_V = [FASCIA_BOTTOM, PARAPET_TOP, PARAPET_TOP, FASCIA_BOTTOM, DECK_BOTTOM, DECK_BOTTOM];
const FAR_COL = [C.fascia, C.deckTop, C.fascia, C.girderSide, C.girderBottom, C.girderSide];

function deckSection(W, out, far) {
  const wb = Math.max(1.0, W * 0.48);
  if (far) {
    out[0] = -W; out[1] = -W; out[2] = W; out[3] = W; out[4] = wb; out[5] = -wb;
  } else {
    out[0] = -W; out[1] = -W; out[2] = -W + PARAPET_W; out[3] = -W + PARAPET_W;
    out[4] = W - PARAPET_W; out[5] = W - PARAPET_W; out[6] = W; out[7] = W; out[8] = wb; out[9] = -wb;
  }
}

/** Right-hand unit normal of the path at point i (central difference), into out[0..1]. */
export function pathRight(path, i, out) {
  const a = i > 0 ? i - 1 : i;
  const c = i < path.n - 1 ? i + 1 : i;
  let tx = path.x[c] - path.x[a];
  let tz = path.z[c] - path.z[a];
  const l = Math.hypot(tx, tz) || 1;
  tx /= l;
  tz /= l;
  out[0] = -tz;
  out[1] = tx;
  return out;
}

const _ra = [0, 0];
const _rb = [0, 0];

/**
 * Guideway for path points i0..i1 (inclusive). opts:
 *   y: Float32Array   render height (top of rail) per path point
 *   heightAt(x, z)    terrain height
 *   far: boolean      cheap form (flat top box girder, plain columns, every 2nd point)
 *   rails: boolean    draw running rails (+ LIM reaction rail when opts.lim)
 *   pierOk(x, z, yGround) -> boolean   optional veto (e.g. pier would stand on a road)
 *   piers: number[]   optional; receives x, z, fx, fz, half, y0, y1 per full-detail pier (colliders)
 */
export function buildGuideway(b, path, i0, i1, opts) {
  const { x, z, flags, half } = path;
  const y = opts.y;
  const far = !!opts.far;
  const step = far ? 2 : 1;
  const n = far ? FAR_N : SEC_N;
  const vs = far ? FAR_V : SEC_V;
  const cols = far ? FAR_COL : SEC_COL;
  let ua = _secA;
  let ub = _secB;
  const widthAt = (i) => Math.abs(half[i]) + DECK_EDGE;
  for (let i = i0; i < i1; i += step) {
    const j = Math.min(i + step, i1);
    const ki = flags[i] & 3;
    const kj = flags[j] & 3;
    if (ki === KIND_UNDERGROUND || kj === KIND_UNDERGROUND) continue;
    if (far && (flags[(i + j) >> 1] & 3) === KIND_UNDERGROUND) continue;
    if (flags[i] & PF_SHARED && flags[j] & PF_SHARED) continue;
    pathRight(path, i, _ra);
    pathRight(path, j, _rb);
    const ax = x[i], az = z[i], bx = x[j], bz = z[j];
    const ya = y[i], yb = y[j];
    if (ki === KIND_ELEVATED || kj === KIND_ELEVATED) {
      deckSection(widthAt(i), ua, far);
      deckSection(widthAt(j), ub, far);
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        b.quad(ax + _ra[0] * ua[k], ya + vs[k], az + _ra[1] * ua[k], ax + _ra[0] * ua[k2], ya + vs[k2], az + _ra[1] * ua[k2],
          bx + _rb[0] * ub[k2], yb + vs[k2], bz + _rb[1] * ub[k2], bx + _rb[0] * ub[k], yb + vs[k], bz + _rb[1] * ub[k], cols[k]);
      }
    } else {
      // ballast bed on the ground: shoulders run down into the terrain
      const wa = Math.abs(half[i]) + BALLAST_EDGE;
      const wb = Math.abs(half[j]) + BALLAST_EDGE;
      const da = Math.max(0.8, ya - opts.heightAt(ax, az) + 0.5);
      const db = Math.max(0.8, yb - opts.heightAt(bx, bz) + 0.5);
      const oa = wa + da * 1.5, ob = wb + db * 1.5;
      const ta = ya + DECK_TOP, tb = yb + DECK_TOP;
      b.quad(ax - _ra[0] * oa, ta - da, az - _ra[1] * oa, ax - _ra[0] * wa, ta, az - _ra[1] * wa,
        bx - _rb[0] * wb, tb, bz - _rb[1] * wb, bx - _rb[0] * ob, tb - db, bz - _rb[1] * ob, C.ballastSide);
      b.quad(ax - _ra[0] * wa, ta, az - _ra[1] * wa, ax + _ra[0] * wa, ta, az + _ra[1] * wa,
        bx + _rb[0] * wb, tb, bz + _rb[1] * wb, bx - _rb[0] * wb, tb, bz - _rb[1] * wb, C.ballast);
      b.quad(ax + _ra[0] * wa, ta, az + _ra[1] * wa, ax + _ra[0] * oa, ta - da, az + _ra[1] * oa,
        bx + _rb[0] * ob, tb - db, bz + _rb[1] * ob, bx + _rb[0] * wb, tb, bz + _rb[1] * wb, C.ballastSide);
    }
    if (opts.rails && !far) {
      const single = Math.abs(half[i]) < 0.6 && Math.abs(half[j]) < 0.6;
      for (let t = single ? 0 : -1; t <= (single ? 0 : 1); t += 2) {
        const ca = half[i] * t, cb = half[j] * t;
        for (let r = -1; r <= 1; r++) {
          if (r === 0 && !opts.lim) continue;
          const hw = r === 0 ? 0.16 : RAIL_W / 2;
          const col = r === 0 ? C.lim : C.rail;
          const dv = r === 0 ? -0.08 : -0.02;
          const a0 = ca + r * RAIL_GAUGE_HALF - hw, a1 = a0 + 2 * hw;
          const b0 = cb + r * RAIL_GAUGE_HALF - hw, b1 = b0 + 2 * hw;
          b.quad(ax + _ra[0] * a0, ya + dv, az + _ra[1] * a0, ax + _ra[0] * a1, ya + dv, az + _ra[1] * a1,
            bx + _rb[0] * b1, yb + dv, bz + _rb[1] * b1, bx + _rb[0] * b0, yb + dv, bz + _rb[1] * b0, col);
        }
        if (single) break;
      }
    }
  }
  // piers
  for (let i = i0; i <= i1; i++) {
    const oi = path.oi ? path.oi[i] : i;
    if (oi < 0 || oi % PIER_EVERY !== 0 || (flags[i] & 3) !== KIND_ELEVATED || flags[i] & PF_SHARED) continue;
    if (far && oi % (PIER_EVERY * 2) !== 0) continue;
    const px = x[i], pz = z[i];
    const ground = opts.heightAt(px, pz);
    const top = y[i] + DECK_BOTTOM;
    if (top - ground < 1.2) continue;
    if (opts.pierOk && !opts.pierOk(px, pz, ground)) continue;
    pathRight(path, i, _ra);
    const fx = _ra[1], fz = -_ra[0];
    const capH = far ? 0 : Math.min(PIER_CAP_H, (top - ground) * 0.4);
    box(b, px, pz, fx, fz, -PIER_HALF, PIER_HALF, -PIER_HALF, PIER_HALF, ground - 1.5, top - capH, C.pierShade, C.pier, C.pierShade);
    if (!far) {
      const wc = Math.max(1.4, (Math.abs(half[i]) + DECK_EDGE) * 0.62);
      _us[0] = -PIER_HALF; _ys[0] = top - capH;
      _us[1] = -wc; _ys[1] = top - 0.45;
      _us[2] = -wc; _ys[2] = top;
      _us[3] = wc; _ys[3] = top;
      _us[4] = wc; _ys[4] = top - 0.45;
      _us[5] = PIER_HALF; _ys[5] = top - capH;
      prism(b, px, pz, fx, fz, 6, _us, _ys, -PIER_HALF, PIER_HALF, (k) => (k === 0 || k === 4 ? C.pierShade : C.pier), true, C.pier);
      if (opts.piers) opts.piers.push(px, pz, fx, fz, PIER_HALF, ground - 1, top);
    }
  }
}

// ---- stations -----------------------------------------------------------------------------
/**
 * Generic station around path point `st.pointIndex` of `path`. opts:
 *   y (render heights), heightAt, far (canopy + concourse only), halfSep (max |halfSep| in the platform zone),
 *   groundOk(x, z, yGround) -> boolean   optional veto: no concourse / street stair where it would stand on a road
 * `signs` (MeshBuilder with uvs, or null) receives one name board per side; opts.signRow selects
 * the atlas row (0..rows-1) and opts.signRows the row count.
 */
export function buildStation(b, signs, st, path, opts) {
  const i = st.pointIndex;
  pathRight(path, i, _ra);
  const rx = _ra[0], rz = _ra[1];
  const fx = rz, fz = -rx;
  const cx = path.x[i], cz = path.z[i];
  const ry = opts.y[i];
  const hs = opts.halfSep;
  const L = st.platform / 2;
  const island = st.island && hs > PLATFORM_GAP + 1.2;
  const roofHalf = island ? hs + 2.7 : hs + PLATFORM_GAP + PLATFORM_W + 0.5;
  const ground = opts.heightAt(cx, cz);
  const elevated = st.kind === KIND_ELEVATED && ry - ground > 3.5;
  const pTop = ry + PLATFORM_TOP;
  const eave = ry + CANOPY_EAVE;

  // canopy: shallow five-point arch, top and underside
  const roofL = L - 2;
  const nArc = 5;
  for (let k = 0; k < nArc; k++) {
    const t = k / (nArc - 1);
    _us[k] = -roofHalf + 2 * roofHalf * t;
    _ys[k] = eave + CANOPY_RISE * Math.sin(Math.PI * t);
  }
  prism(b, cx, cz, fx, fz, nArc, _us, _ys, -roofL, roofL, () => C.canopy, false, null);
  if (!opts.far) {
    for (let k = 0; k < nArc; k++) {
      const t = 1 - k / (nArc - 1);
      _us[k] = -roofHalf + 2 * roofHalf * t;
      _ys[k] = eave - 0.18 + CANOPY_RISE * Math.sin(Math.PI * t);
    }
    prism(b, cx, cz, fx, fz, nArc, _us, _ys, -roofL, roofL, () => C.canopyUnder, false, null);
    // blue eave bands
    for (let s = -1; s <= 1; s += 2) {
      const u0 = s * roofHalf - 0.06, u1 = s * roofHalf + 0.06;
      box(b, cx, cz, fx, fz, Math.min(u0, u1), Math.max(u0, u1), -roofL, roofL, eave - 0.55, eave + 0.05, C.band, C.band, C.band);
    }
  }

  // ground-standing parts (concourse, street stairs) are left out where opts.groundOk vetoes a footprint point
  const clear = (pts) => !opts.groundOk || pts.every(([u, w]) => {
    const x = cx + rx * u + fx * w, z = cz + rz * u + fz * w;
    return opts.groundOk(x, z, opts.heightAt(x, z));
  });
  const cw = Math.min(roofHalf - 0.6, hs + DECK_EDGE + 1.5);
  if (elevated && clear([[0, 0], [-cw, 0], [cw, 0], [-cw, -9], [cw, -9], [cw, 9], [-cw, 9]])) {
    // concourse under the guideway
    const top = ry + DECK_BOTTOM - 0.05;
    box(b, cx, cz, fx, fz, -cw, cw, -9, 9, ground - 0.5, top - 1.0, C.concourse, C.concourse, C.concourse);
    box(b, cx, cz, fx, fz, -cw - 0.05, cw + 0.05, -9.05, 9.05, top - 1.0, top, C.band, C.band, C.band);
    if (!opts.far) box(b, cx, cz, fx, fz, -cw - 0.08, cw + 0.08, -6, 6, ground + 0.3, ground + 2.6, C.glass, C.glass, C.glass);
  }
  if (opts.far) return;

  // platforms
  const slabs = island ? [[-(hs - PLATFORM_GAP), hs - PLATFORM_GAP]] : [[-(hs + PLATFORM_GAP + PLATFORM_W), -(hs + PLATFORM_GAP)], [hs + PLATFORM_GAP, hs + PLATFORM_GAP + PLATFORM_W]];
  const slabBottom = elevated ? ry + FASCIA_BOTTOM : Math.min(ground - 0.5, ry - 0.6);
  for (const [u0, u1] of slabs) {
    box(b, cx, cz, fx, fz, u0, u1, -L, L, slabBottom, pTop, C.platform, C.platformSide, C.platformSide);
    // yellow safety strips at the platform edges facing a track
    const edges = island ? [u0, u1 - 0.4] : [u0 < 0 ? u1 - 0.4 : u0];
    for (const e of edges) box(b, cx, cz, fx, fz, e, e + 0.4, -L, L, pTop, pTop + 0.03, C.platformEdge, C.platformEdge, C.platformEdge);
    // canopy posts
    const pu = island ? 0 : u0 < 0 ? u0 + 0.5 : u1 - 0.5;
    for (let w = -roofL + 3; w <= roofL - 3 + 0.01; w += (2 * roofL - 6) / 4) {
      box(b, cx, cz, fx, fz, pu - 0.15, pu + 0.15, w - 0.15, w + 0.15, pTop, eave + (island ? CANOPY_RISE - 0.2 : 0.1), C.post, C.post, C.post);
    }
    // stairs from the platform down to the street (outside the platform), elevated side platforms only
    if (elevated && !island) {
      const s = u0 < 0 ? -1 : 1;
      const so = s < 0 ? u0 - 2.4 : u1;
      const rise = pTop - ground;
      const run = rise * 1.7;
      const w0 = L - 6 - run;
      // sloped enclosed stair: section in (w, y) extruded across u => build from quads directly
      const xo = (u, w) => cx + rx * u + fx * w;
      const zo = (u, w) => cz + rz * u + fz * w;
      const a = so, c = so + 2.4, h = 2.6;
      if (!clear([[a, w0], [c, w0], [a, w0 + run / 2], [c, w0 + run / 2], [a, w0 + run + 3], [c, w0 + run + 3]])) continue;
      // top (roof of the stair tube), outer side, inner side
      b.quad(xo(a, w0), ground + h, zo(a, w0), xo(c, w0), ground + h, zo(c, w0), xo(c, w0 + run), pTop + h, zo(c, w0 + run), xo(a, w0 + run), pTop + h, zo(a, w0 + run), C.stair);
      for (const sideU of [a, c]) {
        const q = [xo(sideU, w0), ground - 0.5, zo(sideU, w0), xo(sideU, w0), ground + h, zo(sideU, w0), xo(sideU, w0 + run), pTop + h, zo(sideU, w0 + run), xo(sideU, w0 + run), pTop - 0.3, zo(sideU, w0 + run)];
        // the face at the smaller u looks left (-r), the other one right (+r)
        if (sideU === a) b.quad(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[8], q[9], q[10], q[11], C.glass);
        else b.quad(q[9], q[10], q[11], q[6], q[7], q[8], q[3], q[4], q[5], q[0], q[1], q[2], C.glass);
      }
      // landing tower at the top end
      box(b, cx, cz, fx, fz, a, c, w0 + run, w0 + run + 3, ground - 0.5, pTop + h, C.stair, C.concourse, C.concourse);
    }
  }

  // name boards hanging under both eaves, facing outwards
  if (signs && opts.signRow >= 0) {
    const v0 = 1 - (opts.signRow + 1) / opts.signRows;
    const v1 = 1 - opts.signRow / opts.signRows;
    const halfLen = 8;
    const y0 = eave - 1.65, y1 = eave - 0.6;
    for (let s = -1; s <= 1; s += 2) {
      const u = s * (roofHalf + 0.12);
      // counter-clockwise seen from outside: seen from the right side, forward runs to the viewer's right
      const wA = s > 0 ? -halfLen : halfLen;
      const v = signs.quad(cx + rx * u + fx * wA, y0, cz + rz * u + fz * wA, cx + rx * u - fx * wA, y0, cz + rz * u - fz * wA,
        cx + rx * u - fx * wA, y1, cz + rz * u - fz * wA, cx + rx * u + fx * wA, y1, cz + rz * u + fz * wA, [255, 255, 255]);
      if (v >= 0) {
        const U = signs.uvs;
        U[v * 2] = 0; U[v * 2 + 1] = v0;
        U[v * 2 + 2] = 1; U[v * 2 + 3] = v0;
        U[v * 2 + 4] = 1; U[v * 2 + 5] = v1;
        U[v * 2 + 6] = 0; U[v * 2 + 7] = v1;
      }
    }
  }
}

// ---- train car ----------------------------------------------------------------------------
/** Colour alpha classes of buildCar vertices (byte values). */
export const CAR_PART = { BODY: 0, WINDOW: 85, FRONT_LIGHT: 170, REAR_LIGHT: 255 };

/**
 * One generic SkyTrain car: forward = -Z, origin on the rails under the car centre. White body,
 * blue skirt, yellow stripe, tinted window band, door panels, dark underframe, light clusters on
 * both end faces (FRONT = the -Z end). Returns typed arrays; colours are RGBA bytes (linear rgb).
 */
export function buildCar(length = 17) {
  const pos = [];
  const nrm = [];
  const col = [];
  const idx = [];
  const quad = (p, c, part = 0) => {
    const v = pos.length / 3;
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2];
    const wx = p[9] - p[0], wy = p[10] - p[1], wz = p[11] - p[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 4; k++) {
      pos.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
      nrm.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127));
      col.push(c[0], c[1], c[2], part);
    }
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  };
  const white = srgb(0xf2f3f1), blue = srgb(0x0c4da2), yellow = srgb(0xf7c600), glass = srgb(0x1b2a33);
  const roof = srgb(0xc9ced0), door = srgb(0xd9dcdc), under = srgb(0x2a2c2e), lamp = srgb(0x3a3d40);
  // half profile (x >= 0), bottom to top: [x, y, colour of the face ABOVE this point, part]
  const prof = [
    [1.18, 0.34, blue, 0], [1.3, 0.92, yellow, 0], [1.325, 1.06, white, 0], [1.325, 1.52, glass, CAR_PART.WINDOW],
    [1.3, 2.42, white, 0], [1.2, 2.95, roof, 0], [0.85, 3.25, roof, 0],
  ];
  const H = length / 2;
  const nose = 0.9; // tapered end length
  // z stations of the straight body and what the window band shows between them
  const zs = [-(H - nose), -(H - 1.7), -(H - 4.7), -(H - 6.1), H - 6.1, H - 4.7, H - 1.7, H - nose];
  const band = ['body', 'win', 'door', 'win', 'door', 'win', 'body'];
  const ring = (zv, s) => prof.map((p) => [p[0] * s, p[1], zv]);
  const side = (A, B, bandKind) => {
    // A, B: rings at z (A nearer the front, i.e. smaller z). Right side (+x) then mirrored left side.
    for (let k = 0; k < prof.length - 1; k++) {
      let c = prof[k][2];
      let part = prof[k][3];
      if (part === CAR_PART.WINDOW && bandKind !== 'win') {
        c = bandKind === 'door' ? door : white;
        part = 0;
      }
      const a0 = A[k], a1 = A[k + 1], b0 = B[k], b1 = B[k + 1];
      // right side faces +x: counter-clockwise seen from +x
      quad([a0[0], a0[1], a0[2], a1[0], a1[1], a1[2], b1[0], b1[1], b1[2], b0[0], b0[1], b0[2]], c, part);
      quad([-b0[0], b0[1], b0[2], -b1[0], b1[1], b1[2], -a1[0], a1[1], a1[2], -a0[0], a0[1], a0[2]], c, part);
    }
    const t = prof.length - 1;
    quad([A[t][0], A[t][1], A[t][2], -A[t][0], A[t][1], A[t][2], -B[t][0], B[t][1], B[t][2], B[t][0], B[t][1], B[t][2]], roof);
    quad([B[0][0], B[0][1], B[0][2], -B[0][0], B[0][1], B[0][2], -A[0][0], A[0][1], A[0][2], A[0][0], A[0][1], A[0][2]], under);
  };
  for (let s = 0; s < zs.length - 1; s++) side(ring(zs[s], 1), ring(zs[s + 1], 1), band[s]);
  // tapered noses + end faces
  for (const dir of [-1, 1]) {
    const tip = ring(dir * H, 0.86);
    const base = ring(dir * (H - nose), 1);
    if (dir < 0) side(tip, base, 'win');
    else side(base, tip, 'win');
    const zf = dir * H;
    // end face: horizontal bands between the mirrored profile points (windshield = window band)
    for (let k = 0; k < prof.length - 1; k++) {
      const p0 = tip[k], p1 = tip[k + 1];
      if (dir < 0) quad([p0[0], p0[1], zf, -p0[0], p0[1], zf, -p1[0], p1[1], zf, p1[0], p1[1], zf], prof[k][2], prof[k][3]);
      else quad([-p0[0], p0[1], zf, p0[0], p0[1], zf, p1[0], p1[1], zf, -p1[0], p1[1], zf], prof[k][2], prof[k][3]);
    }
    const part = dir < 0 ? CAR_PART.FRONT_LIGHT : CAR_PART.REAR_LIGHT;
    const zl = zf + dir * 0.03;
    for (const sx of [-1, 1]) {
      const x0 = sx * 0.8 - 0.2, x1 = sx * 0.8 + 0.2;
      if (dir < 0) quad([x1, 1.12, zl, x0, 1.12, zl, x0, 1.4, zl, x1, 1.4, zl], lamp, part);
      else quad([x0, 1.12, zl, x1, 1.12, zl, x1, 1.4, zl, x0, 1.4, zl], lamp, part);
    }
  }
  // underframe / bogies
  const ub = (z0, z1) => {
    const x = 1.05, y0 = 0.02, y1 = 0.36;
    quad([x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1], under);
    quad([-x, y0, z1, -x, y1, z1, -x, y1, z0, -x, y0, z0], under);
    quad([x, y0, z0, -x, y0, z0, -x, y1, z0, x, y1, z0], under);
    quad([-x, y0, z1, x, y0, z1, x, y1, z1, -x, y1, z1], under);
  };
  ub(-(H - 1.2), -(H - 4.6));
  ub(H - 4.6, H - 1.2);
  return {
    positions: new Float32Array(pos), normals: new Int8Array(nrm), colors: new Uint8Array(col),
    indices: new Uint16Array(idx), triangles: idx.length / 3,
  };
}
