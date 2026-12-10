// Building mesh builder (ARCHITECTURE 2.3 / 3.6 / 5). Pure ES module: typed arrays in/out, no three,
// no DOM — runs in the building worker, on the page and in Node export tools.
//
// Public surface:
//   CLS = { MINOR, MAJOR, TOWER }                      visibility class of the group being meshed
//   FLOOR_H, BAY_W                                      UV units: u = window bays, v = floors
//   MATERIAL_LAYER_BASE                                 atlas layer of facadeMaterials.js tile 0
//   buildGroup(buildings, bases, { cls, originX, originZ, materials }) ->
//     { position Float32Array(3n), uv Float32Array(2n), nrm Int8Array(4n), color Uint8Array(4n),
//       style Uint8Array(4n), glass Uint8Array(4n), index Uint32Array, vertexCount, triangles,
//       bounds: { min:[x,y,z], max:[x,y,z] },          mesh-local
//       segs Float32Array(6m),                          collision walls [x1,z1,x2,z2,y0,y1] in WORLD metres
//       segBox [minX,minZ,maxX,maxZ], failed }          bounds of segs; buildings that threw while meshing
//     buildings: records from formats/buildings.js whose ring coordinates are already mesh-local
//     (decodeSection(..., blockCentre - origin)); bases[i] = ground elevation of building i.
//
// Vertex layout (see the shader in world/buildings.js):
//   nrm   = normal xyz (snorm8) + baked ambient occlusion in w (0..127)
//   color = tint rgb (128 = neutral, so tints can brighten) + fraction of windows lit at night in a
//   style = upper layer, ground-floor layer, building seed, ground-floor height in floors * 32
//           (0 for roofs: no ground-floor logic, uv is planar metres / ROOF_TILE)
//   glass = all 0: legacy look (color.rgb multiplies the texture, 128 = neutral).
//           a = 255: material mode (VBLD v2, docs/contracts/bld-materials.md): color.rgb = wall
//           colour (sRGB) keyed into the tile, glass.rgb = colour of the glazing (sRGB).
//
// Materials (optional): opts.materials = parsed data/bld/materials.json. Buildings whose record
// carries material and roofMat bytes (VBLD v2) then take tile layers MATERIAL_LAYER_BASE + tile
// index and palette colours from that table; without the table, or for records with material 0,
// the legacy kind/seed look of pickStyle() applies unchanged.
//
// Geometry rules: walls reach SKIRT m below the base so slopes never show gaps; flat roofs sit below
// the wall top inside a bevelled parapet rim (never coplanar with anything); volumes with
// minHeight > 0 float and get an underside; holes become courtyards.
import earcut from '../../../vendor/earcut.js';
import { LAYER, LAYER_COUNT } from '../textures/facades.js';
import { TILE } from '../textures/facadeMaterials.js';

export const CLS = Object.freeze({ MINOR: 0, MAJOR: 1, TOWER: 2 });
export const FLOOR_H = 3.2;
export const BAY_W = 3.2;
export const MATERIAL_LAYER_BASE = LAYER_COUNT; // the atlas holds the legacy layers, then the material tiles

const SKIRT = 3.0; // walls extend this far below the base elevation
const COS_SMOOTH = 0.93; // corners sharper than ~21 deg split a wall run (hard edge, new bay grid)
const MIN_WINDOW_WALL = 1.9; // shorter wall runs get no window bay
const ROOF_TILE = 1 / 2.6; // roof texture repeats every 2.6 m
// ridge height above the eaves; mirrors pipeline/buildings.py, which subtracted this rise from the
// measured total height to get the stored wall height
const roofRise = (area) => Math.max(1.0, Math.min(2.5, 0.15 * Math.sqrt(area)));
const EAVE = 0.4; // eave overhang (m)
const RECT_FILL = 0.78; // footprint area / min bounding rectangle area above which a roof uses the rectangle
const POST = 0.16; // half width of canopy posts (m)
const SILO_MAX_AREA = 200; // m2: round footprints below this (and taller than 9 m) are silos / tanks
const PART_INSET = 0.025; // m per part index, see addBuilding
// Records of DIFFERENT buildings (podium + tower, mall wings, duplicated footprints) often share a wall
// plane or a roof height exactly, which z-fights. Every building gets a hash step 0..31 of ...
const JIT_INSET = 0.0006; // ... this much wall inset (m, up to 1.9 cm; not for houses) and
const JIT_LIFT = 0.003; // ... this much roof lift (m, up to 9.3 cm): one surface wins everywhere
const AO_BASE = 0.58; // baked occlusion at the bottom of walls
const AO_EAVE = 0.84; // wall top under an overhanging roof
const KIND = { HOUSE: 0, GARAGE: 1, APARTMENTS: 2, COMMERCIAL: 3, OFFICE: 4, INDUSTRIAL: 5, CIVIC: 6, PARKING: 7, CANOPY: 8, GREENHOUSE: 9, OTHER: 10 };
const ROOF = { FLAT: 0, HIP: 1, GABLE: 2, PYRAMID: 3, DOME: 4 };

// tints: 1.0 = neutral (stored as 128)
const HOUSE_TINTS = [
  [1.0, 0.95, 0.8], [0.76, 0.86, 0.96], [0.78, 0.87, 0.74], [0.8, 0.8, 0.8], [1.0, 0.92, 0.66], [0.74, 0.38, 0.32],
  [1.06, 1.06, 1.06], [0.86, 0.76, 0.62], [0.52, 0.62, 0.74], [0.62, 0.49, 0.4], [0.47, 0.58, 0.49], [0.48, 0.49, 0.52],
];
const GLASS_TINTS = [[1, 1, 1], [0.84, 1.0, 0.98], [1.04, 1.04, 0.92], [0.8, 0.92, 1.12], [1.1, 1.06, 1.0], [0.72, 0.84, 0.9], [0.9, 1.08, 1.0], [0.96, 0.9, 0.86]];
const TOWER_CONCRETE_TINTS = [[1, 1, 1], [0.9, 0.9, 0.92], [1.04, 0.98, 0.9], [0.82, 0.84, 0.86], [1.0, 0.92, 0.88], [0.9, 0.96, 1.0]];
const MASONRY_TINTS = [[1, 1, 1], [0.92, 0.9, 0.86], [1.08, 1.04, 0.98], [0.84, 0.86, 0.9], [1.0, 0.94, 0.86], [0.9, 0.96, 0.92]];
const BRICK_TINTS = [[1, 1, 1], [0.86, 0.8, 0.78], [1.12, 1.0, 0.9], [0.92, 0.72, 0.62], [1.2, 1.12, 0.98]];
const METAL_TINTS = [[1, 1, 1], [0.78, 0.9, 1.04], [1.08, 1.04, 0.92], [0.8, 0.82, 0.84], [0.72, 0.86, 0.78], [1.1, 0.78, 0.7]];
const GRAVEL_TINTS = [[1, 1, 1], [0.8, 0.8, 0.83], [1.1, 1.08, 1.0], [0.66, 0.67, 0.71], [1.24, 1.24, 1.24]];
const WHITE = [1, 1, 1];
const BLACK = [0, 0, 0];
const DEFAULT_FRAME = [0.84, 0.85, 0.84]; // mullions of glass walls / glass roofs without their own colour
const DEFAULT_GLAZING = [0.22, 0.3, 0.36];
const GLASS_WALL_MATERIALS = { 1: true, 12: true }; // glass, greenhouse: the palette colour tints the glazing
const GLASS_LAYERS = [LAYER.GLASS_A, LAYER.GLASS_B, LAYER.GLASS_C, LAYER.GLASS_A, LAYER.GLASS_D, LAYER.GLASS_C];
const SHINGLES = [LAYER.SHINGLE_GREY, LAYER.SHINGLE_BROWN, LAYER.SHINGLE_RED, LAYER.SHINGLE_GREY];

// ---------------------------------------------------------------------------------------------
// growable vertex / index buffers

class Writer {
  constructor(cap = 4096) {
    this.cap = cap;
    this.icap = cap * 2;
    this.pos = new Float32Array(cap * 3);
    this.uv = new Float32Array(cap * 2);
    this.nrm = new Int8Array(cap * 4);
    this.col = new Uint8Array(cap * 4);
    this.sty = new Uint8Array(cap * 4);
    this.gls = new Uint8Array(cap * 4);
    this.idx = new Uint32Array(this.icap);
    this.nv = 0;
    this.ni = 0;
    this.s0 = 0; this.s1 = 0; this.s2 = 0; this.s3 = 0;
    this.c0 = 128; this.c1 = 128; this.c2 = 128; this.c3 = 0;
    this.g0 = 0; this.g1 = 0; this.g2 = 0; this.g3 = 0;
    this.cs = 128; // tint scale: 128 = legacy multiplier, 255 = material-mode colour
    this.gw = BLACK; this.gr = BLACK;
    this.min = [Infinity, Infinity, Infinity];
    this.max = [-Infinity, -Infinity, -Infinity];
  }
  _growV() {
    const grow = (a, n) => { const b = new a.constructor(n); b.set(a); return b; };
    this.cap *= 2;
    this.pos = grow(this.pos, this.cap * 3);
    this.uv = grow(this.uv, this.cap * 2);
    this.nrm = grow(this.nrm, this.cap * 4);
    this.col = grow(this.col, this.cap * 4);
    this.sty = grow(this.sty, this.cap * 4);
    this.gls = grow(this.gls, this.cap * 4);
  }
  /** material mode on/off for the next vertices; glazing colour of walls and of the roof (0..1 sRGB) */
  mode(on, wallGlass = BLACK, roofGlass = BLACK) {
    this.cs = on ? 255 : 128;
    this.g3 = on ? 255 : 0;
    this.gw = on ? wallGlass : BLACK;
    this.gr = on ? roofGlass : BLACK;
  }
  /** layers + seed + ground-floor height (in floors; 0 = roof-style planar uv) for the next vertices */
  style(upper, ground, seed, groundFloors) {
    this.s0 = upper; this.s1 = ground; this.s2 = seed;
    this.s3 = Math.min(255, Math.round(groundFloors * 32));
    const g = groundFloors === 0 ? this.gr : this.gw;
    this.g0 = Math.round(g[0] * 255); this.g1 = Math.round(g[1] * 255); this.g2 = Math.round(g[2] * 255);
  }
  tint(t, lit = 0, k = 1) {
    const s = this.cs;
    this.c0 = Math.min(255, Math.round(t[0] * k * s));
    this.c1 = Math.min(255, Math.round(t[1] * k * s));
    this.c2 = Math.min(255, Math.round(t[2] * k * s));
    this.c3 = Math.min(255, Math.round(lit * 255));
  }
  v(x, y, z, u, v, nx, ny, nz, ao) {
    if (this.nv === this.cap) this._growV();
    const i = this.nv++;
    const p = i * 3, q = i * 4;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    this.nrm[q] = Math.round(nx * 127); this.nrm[q + 1] = Math.round(ny * 127); this.nrm[q + 2] = Math.round(nz * 127);
    this.nrm[q + 3] = Math.round(ao * 127);
    this.col[q] = this.c0; this.col[q + 1] = this.c1; this.col[q + 2] = this.c2; this.col[q + 3] = this.c3;
    this.sty[q] = this.s0; this.sty[q + 1] = this.s1; this.sty[q + 2] = this.s2; this.sty[q + 3] = this.s3;
    this.gls[q] = this.g0; this.gls[q + 1] = this.g1; this.gls[q + 2] = this.g2; this.gls[q + 3] = this.g3;
    const mn = this.min, mx = this.max;
    if (x < mn[0]) mn[0] = x; if (x > mx[0]) mx[0] = x;
    if (y < mn[1]) mn[1] = y; if (y > mx[1]) mx[1] = y;
    if (z < mn[2]) mn[2] = z; if (z > mx[2]) mx[2] = z;
    return i;
  }
  tri(a, b, c) {
    if (this.ni + 3 > this.icap) {
      this.icap *= 2;
      const n = new Uint32Array(this.icap);
      n.set(this.idx);
      this.idx = n;
    }
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
}

// ---------------------------------------------------------------------------------------------
// 2D ring helpers. Rings are flat [x, z, ...] arrays. Canonical orientation: outer rings are
// counter-clockwise seen from above (signed area in x/z NEGATIVE), holes clockwise. With that,
// for an edge direction (dx, dz) the normal pointing away from the solid is (-dz, dx) and the
// normal pointing into the solid ("left") is (dz, -dx), for outer rings and holes alike.

function signedArea(r, n) {
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return a * 0.5;
}

/** Drop duplicate and near-collinear vertices, then orient. Returns Float32Array (may have < 3 points). */
function cleanRing(src, tol, wantNegative) {
  let n = src.length >> 1;
  if (n > 1 && Math.abs(src[0] - src[n * 2 - 2]) < 0.03 && Math.abs(src[1] - src[n * 2 - 1]) < 0.03) n--;
  let a = [];
  for (let i = 0; i < n; i++) {
    const x = src[i * 2], z = src[i * 2 + 1], m = a.length;
    if (m && Math.abs(x - a[m - 2]) < 0.06 && Math.abs(z - a[m - 1]) < 0.06) continue;
    a.push(x, z);
  }
  n = a.length >> 1;
  let changed = true;
  while (changed && n > 4) {
    changed = false;
    const b = [];
    let lastRemoved = false;
    let firstRemoved = false;
    for (let i = 0; i < n; i++) {
      const p = (i + n - 1) % n, q = (i + 1) % n;
      const ax = a[p * 2], az = a[p * 2 + 1];
      const dx = a[q * 2] - ax, dz = a[q * 2 + 1] - az;
      const len = Math.hypot(dx, dz);
      const d = len < 1e-6 ? 0 : Math.abs((a[i * 2] - ax) * dz - (a[i * 2 + 1] - az) * dx) / len;
      const remaining = (b.length >> 1) + (n - i);
      if (d < tol && !lastRemoved && remaining > 4 && !(i === n - 1 && firstRemoved)) {
        lastRemoved = true;
        if (i === 0) firstRemoved = true;
        changed = true;
      } else {
        b.push(a[i * 2], a[i * 2 + 1]);
        lastRemoved = false;
      }
    }
    a = b;
    n = a.length >> 1;
  }
  const out = new Float32Array(a);
  if (n >= 3 && signedArea(out, n) < 0 !== wantNegative) {
    for (let i = 0, j = n - 1; i < j; i++, j--) {
      const x = out[i * 2], z = out[i * 2 + 1];
      out[i * 2] = out[j * 2]; out[i * 2 + 1] = out[j * 2 + 1];
      out[j * 2] = x; out[j * 2 + 1] = z;
    }
  }
  return out;
}

// per-edge scratch: unit direction and length of edge i (vertex i -> i+1)
let EX = new Float32Array(256);
let EZ = new Float32Array(256);
let EL = new Float32Array(256);
function edges(ring, n) {
  if (n > EX.length) {
    EX = new Float32Array(n * 2);
    EZ = new Float32Array(n * 2);
    EL = new Float32Array(n * 2);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j * 2] - ring[i * 2], dz = ring[j * 2 + 1] - ring[i * 2 + 1];
    const l = Math.hypot(dx, dz) || 1e-6;
    EX[i] = dx / l; EZ[i] = dz / l; EL[i] = l;
  }
}

/** Offset a ring by d towards the solid. Returns false when the result is degenerate. */
function insetRing(ring, n, d, out) {
  edges(ring, n);
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const dot = EX[p] * EX[i] + EZ[p] * EZ[i];
    const k = d / Math.max(1 + dot, 0.3);
    out[i * 2] = ring[i * 2] + (EZ[p] + EZ[i]) * k;
    out[i * 2 + 1] = ring[i * 2 + 1] - (EX[p] + EX[i]) * k;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if ((out[j * 2] - out[i * 2]) * EX[i] + (out[j * 2 + 1] - out[i * 2 + 1]) * EZ[i] <= 0.02) return false;
  }
  return true;
}

const RECT = { cx: 0, cz: 0, ux: 1, uz: 0, a: 0, b: 0, area: 0 };
/** Minimum-area bounding rectangle over the ring's edge directions. u = long axis, a/b = half extents. */
function minAreaRect(ring, n) {
  edges(ring, n);
  let best = Infinity;
  for (let e = 0; e < n; e++) {
    if (EL[e] < 0.5) continue;
    const ux = EX[e], uz = EZ[e];
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = ring[i * 2], z = ring[i * 2 + 1];
      const s = x * ux + z * uz, t = -x * uz + z * ux;
      if (s < s0) s0 = s; if (s > s1) s1 = s;
      if (t < t0) t0 = t; if (t > t1) t1 = t;
    }
    const area = (s1 - s0) * (t1 - t0);
    if (area < best) {
      best = area;
      const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2;
      RECT.cx = ux * sm - uz * tm; RECT.cz = uz * sm + ux * tm;
      if (s1 - s0 >= t1 - t0) { RECT.ux = ux; RECT.uz = uz; RECT.a = (s1 - s0) / 2; RECT.b = (t1 - t0) / 2; }
      else { RECT.ux = -uz; RECT.uz = ux; RECT.a = (t1 - t0) / 2; RECT.b = (s1 - s0) / 2; }
      RECT.area = area;
    }
  }
  return best < Infinity ? RECT : null;
}

// ---------------------------------------------------------------------------------------------
// primitive emitters

/**
 * Walls of one ring. u runs along each wall run in whole bays (smooth corners continue the run and
 * share vertices with averaged normals), v is linear in height: vBot at yBot, vTop at yTop.
 * topY (optional, per ring vertex) raises individual wall tops to meet a pitched roof.
 * Returns the next free u offset so every wall of a building hashes to different lit windows.
 */
function addWalls(w, ring, n, yBot, yTop, topY, vScale, vBot, vTop, aoBot, aoTop, uBase) {
  edges(ring, n);
  let s = -1;
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    if (EX[p] * EX[i] + EZ[p] * EZ[i] < COS_SMOOTH) { s = i; break; }
  }
  const round = s < 0; // no hard corner at all: one closed smooth run
  if (round) s = 0;
  let k = 0;
  while (k < n) {
    let m = 1;
    let len = EL[(s + k) % n];
    while (k + m < n) {
      const e = (s + k + m) % n, p = (e + n - 1) % n;
      if (EX[p] * EX[e] + EZ[p] * EZ[e] < COS_SMOOTH) break;
      len += EL[e];
      m++;
    }
    const bays = len < MIN_WINDOW_WALL ? 0 : Math.max(1, Math.round(len / BAY_W));
    let t = 0;
    let prev = -1;
    for (let c = 0; c <= m; c++) {
      const vi = (s + k + c) % n;
      const e1 = vi, e0 = (vi + n - 1) % n;
      let nx, nz;
      if (c === 0 && !round) { nx = -EZ[e1]; nz = EX[e1]; }
      else if (c === m && !round) { nx = -EZ[e0]; nz = EX[e0]; }
      else {
        nx = -(EZ[e0] + EZ[e1]); nz = EX[e0] + EX[e1];
        const l = Math.hypot(nx, nz) || 1;
        nx /= l; nz /= l;
      }
      const u = uBase + (bays ? (t / len) * bays : 0.02);
      const x = ring[vi * 2], z = ring[vi * 2 + 1];
      const yt = topY ? topY[vi] : yTop;
      const a = w.v(x, yBot, z, u, vBot, nx, 0, nz, aoBot);
      w.v(x, yt, z, u, vTop + (yt - yTop) * vScale, nx, 0, nz, aoTop);
      if (prev >= 0) { w.tri(prev, a, a + 1); w.tri(prev, a + 1, prev + 1); }
      prev = a;
      if (c < m) t += EL[e1];
    }
    uBase += Math.max(bays, 1) + 1;
    k += m;
  }
  return uBase;
}

const CO = []; // earcut scratch
const HO = [];
const BEST = [{ r: 0, x: 0, z: 0 }, { r: 0, x: 0, z: 0 }, { r: 0, x: 0, z: 0 }];
/**
 * Horizontal polygon (rings[0] outer + holes) at height y, facing up or down, planar roof uv.
 * With rank = true the three roomiest triangles (by inscribed radius) are left in BEST for
 * placing roof-top plant.
 */
function addCap(w, rings, y, up, ao, rank) {
  CO.length = 0;
  HO.length = 0;
  for (let r = 0; r < rings.length; r++) {
    if (r > 0) HO.push(CO.length >> 1);
    const ring = rings[r];
    for (let i = 0; i < ring.length; i++) CO.push(ring[i]);
  }
  const tris = earcut(CO, HO.length ? HO : undefined, 2);
  const base = w.nv;
  const ny = up ? 1 : -1;
  for (let i = 0; i < CO.length; i += 2) w.v(CO[i], y, CO[i + 1], CO[i] * ROOF_TILE, CO[i + 1] * ROOF_TILE, 0, ny, 0, ao);
  if (rank) BEST[0].r = BEST[1].r = BEST[2].r = 0;
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i], b = tris[i + 1], c = tris[i + 2];
    const ax = CO[a * 2], az = CO[a * 2 + 1], bx = CO[b * 2], bz = CO[b * 2 + 1], cx = CO[c * 2], cz = CO[c * 2 + 1];
    const cross = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(cross) < 1e-5) continue;
    if (cross < 0 === up) w.tri(base + a, base + b, base + c);
    else w.tri(base + a, base + c, base + b);
    if (rank) {
      const r = Math.abs(cross) / (Math.hypot(bx - ax, bz - az) + Math.hypot(cx - bx, cz - bz) + Math.hypot(ax - cx, az - cz));
      let slot = BEST[0].r <= BEST[1].r ? (BEST[0].r <= BEST[2].r ? 0 : 2) : BEST[1].r <= BEST[2].r ? 1 : 2;
      if (r > BEST[slot].r) {
        BEST[slot].r = r;
        // incentre
        const la = Math.hypot(cx - bx, cz - bz), lb = Math.hypot(ax - cx, az - cz), lc = Math.hypot(bx - ax, bz - az);
        const sum = la + lb + lc;
        BEST[slot].x = (la * ax + lb * bx + lc * cx) / sum;
        BEST[slot].z = (la * az + lb * bz + lc * cz) / sum;
      }
    }
  }
}

const FP = new Float64Array(12);
/** Flat-shaded sloped roof face from FP (k = 3 or 4 points, any winding): made to face upwards. */
function roofFace(w, k, ao) {
  const ux = FP[3] - FP[0], uy = FP[4] - FP[1], uz = FP[5] - FP[2];
  const l3 = k * 3 - 3;
  const vx = FP[l3] - FP[0], vy = FP[l3 + 1] - FP[1], vz = FP[l3 + 2] - FP[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-6) return;
  nx /= l; ny /= l; nz /= l;
  const flip = ny < 0;
  if (flip) { nx = -nx; ny = -ny; nz = -nz; }
  let hx = nz, hz = -nx; // horizontal tangent (along the eave)
  const hl = Math.hypot(hx, hz);
  if (hl < 1e-4) { hx = 1; hz = 0; } else { hx /= hl; hz /= hl; }
  const sx = ny * hz, sy = nz * hx - nx * hz, sz = -ny * hx; // up-slope tangent
  const i0 = w.nv;
  for (let i = 0; i < k; i++) {
    const x = FP[i * 3], y = FP[i * 3 + 1], z = FP[i * 3 + 2];
    w.v(x, y, z, (x * hx + z * hz) * ROOF_TILE, (x * sx + y * sy + z * sz) * ROOF_TILE, nx, ny, nz, ao);
  }
  if (!flip) { w.tri(i0, i0 + 1, i0 + 2); if (k === 4) w.tri(i0, i0 + 2, i0 + 3); }
  else { w.tri(i0, i0 + 2, i0 + 1); if (k === 4) w.tri(i0, i0 + 3, i0 + 2); }
}
function fp(i, x, y, z) {
  FP[i * 3] = x; FP[i * 3 + 1] = y; FP[i * 3 + 2] = z;
}

/** Vertical triangle (gable end) facing (nx, nz); u along the wall in bays, v continues the wall's floors. */
function gableTri(w, ax, az, bx, bz, cx, cz, y1, yR, nx, nz, vTop, vScale, u0) {
  const lenAB = Math.hypot(bx - ax, bz - az);
  const bays = Math.max(1, Math.round(lenAB / BAY_W));
  const a = w.v(ax, y1, az, u0, vTop, nx, 0, nz, AO_EAVE);
  const b = w.v(bx, y1, bz, u0 + bays, vTop, nx, 0, nz, AO_EAVE);
  const c = w.v(cx, yR, cz, u0 + bays / 2, vTop + (yR - y1) * vScale, nx, 0, nz, 1);
  // front face must look along (nx, nz): (b-a) x (c-a) has horizontal part (-dz*h, dx*h)
  const facing = (bx - ax) * nz - (bz - az) * nx;
  if (facing > 0) w.tri(a, b, c); else w.tri(a, c, b);
}

// ---------------------------------------------------------------------------------------------
// style

const S = {
  upper: 0, ground: 0, groundH: 0, tint: WHITE, lit: 0.3, roof: LAYER.ROOF_GRAVEL, roofTint: WHITE, aoBase: AO_BASE,
  mode: 0, plain: LAYER.PODIUM, glassTint: BLACK, roofGlass: BLACK, // material mode (VBLD v2), see applyMaterial
};
const pick = (arr, seed, salt) => arr[((seed * 2654435761 + salt * 40503) >>> 8) % arr.length];

// materials.json resolved to atlas layers and 0..1 colours; null = legacy look for everything
let MAT = null;
let MAT_SRC = null;
const c01 = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
function setMaterials(table) {
  if (table === MAT_SRC) return;
  MAT_SRC = table;
  MAT = null;
  if (!table || !Array.isArray(table.materials) || !Array.isArray(table.roofs)) return;
  const plain = MATERIAL_LAYER_BASE + TILE.PLAIN;
  const layer = (name) => (name && TILE[name] !== undefined ? MATERIAL_LAYER_BASE + TILE[name] : -1);
  const mats = [];
  const roofs = [];
  for (const m of table.materials) {
    if (!m || !(m.id > 0) || !m.colors || !m.colors.length || !m.patterns || !m.patterns.length) continue;
    mats[m.id] = {
      colors: m.colors.map(c01),
      glass: m.glass ? c01(m.glass) : DEFAULT_GLAZING,
      glassWalls: !!GLASS_WALL_MATERIALS[m.id],
      patterns: m.patterns.map((p) => {
        const upper = layer(p.tile);
        const ground = layer(p.ground);
        return {
          upper: upper < 0 ? plain : upper,
          ground: ground < 0 || upper < 0 ? (upper < 0 ? plain : upper) : ground,
          groundH: ground < 0 ? 0 : +p.groundH || 0,
          lit: upper < 0 ? 0 : +p.lit || 0,
          frame: p.frame ? c01(p.frame) : DEFAULT_FRAME,
        };
      }),
    };
  }
  for (const r of table.roofs) {
    if (!r || !(r.id > 0) || !r.colors || !r.colors.length || layer(r.tile) < 0) continue;
    roofs[r.id] = { layer: layer(r.tile), colors: r.colors.map(c01), glass: r.tile === 'R_GLASS' };
  }
  MAT = { mats, roofs, plain };
}

/** VBLD v2 material bytes -> S (after pickStyle). Leaves the legacy style alone when they are 0 / unknown. */
function applyMaterial(b) {
  S.mode = 0;
  S.plain = LAYER.PODIUM;
  S.glassTint = S.roofGlass = BLACK;
  if (!MAT || !b.material || !b.roofMat) return;
  const m = MAT.mats[b.material];
  const r = MAT.roofs[b.roofMat];
  if (!m || !r) return;
  const col = m.colors[(b.wallStyle & 15) % m.colors.length];
  const p = m.patterns[(b.wallStyle >> 4) % m.patterns.length];
  S.mode = 1;
  S.plain = MAT.plain;
  S.upper = p.upper;
  S.ground = p.ground;
  S.groundH = p.groundH;
  S.lit = p.lit;
  if (m.glassWalls) { S.tint = p.frame; S.glassTint = col; } else { S.tint = col; S.glassTint = m.glass; }
  if (b.kind === KIND.CANOPY) { S.upper = S.ground = S.plain; S.lit = 0; }
  const rc = r.colors[b.roofColor % r.colors.length];
  S.roof = r.layer;
  if (r.glass) { S.roofTint = DEFAULT_FRAME; S.roofGlass = rc; } else { S.roofTint = rc; S.roofGlass = S.glassTint; }
}

function pickStyle(b, cls) {
  const seed = b.seed;
  const tower = cls === CLS.TOWER || b.height >= 35;
  S.groundH = 0;
  S.lit = 0.32;
  S.aoBase = AO_BASE;
  S.roof = LAYER.ROOF_GRAVEL;
  S.roofTint = pick(GRAVEL_TINTS, seed, 3);
  let upper;
  let ground = -1;
  let tint = WHITE;
  switch (b.kind) {
    case KIND.HOUSE:
      upper = seed % 3 ? LAYER.WOOD_A : LAYER.WOOD_B;
      tint = pick(HOUSE_TINTS, seed, 1);
      S.roof = pick(SHINGLES, seed, 2);
      S.roofTint = WHITE;
      S.lit = 0.34;
      break;
    case KIND.GARAGE:
      upper = LAYER.SIDING;
      tint = pick(HOUSE_TINTS, seed, 1);
      S.roof = pick(SHINGLES, seed, 2);
      S.roofTint = WHITE;
      S.lit = 0;
      break;
    case KIND.APARTMENTS:
      if (tower) {
        // glass condos, with a share of older concrete slab towers (the West End look)
        const t = seed % 8;
        if (t < 3) { upper = LAYER.GLASS_C; tint = pick(GLASS_TINTS, seed, 1); }
        else if (t < 5) { upper = pick(GLASS_LAYERS, seed, 5); tint = pick(GLASS_TINTS, seed, 1); }
        else if (t < 7) { upper = LAYER.STUCCO; tint = pick(TOWER_CONCRETE_TINTS, seed, 1); }
        else { upper = LAYER.CONCRETE_RIBBON; tint = pick(TOWER_CONCRETE_TINTS, seed, 1); }
        ground = LAYER.PODIUM;
        S.groundH = 4.2;
        S.lit = 0.3;
      } else if (seed % 3 === 0) { upper = LAYER.BRICK; tint = pick(BRICK_TINTS, seed, 1); S.lit = 0.3; }
      else { upper = LAYER.STUCCO; tint = pick(MASONRY_TINTS, seed, 1); S.lit = 0.3; }
      break;
    case KIND.COMMERCIAL:
      if (tower) { upper = pick(GLASS_LAYERS, seed, 5); tint = pick(GLASS_TINTS, seed, 1); }
      else if (seed % 3 === 0) { upper = LAYER.BRICK; tint = pick(BRICK_TINTS, seed, 1); }
      else if (seed % 3 === 1) { upper = LAYER.CONCRETE_RIBBON; tint = pick(MASONRY_TINTS, seed, 1); }
      else { upper = LAYER.STUCCO; tint = pick(MASONRY_TINTS, seed, 1); }
      ground = LAYER.STOREFRONT;
      S.groundH = 4.3;
      S.lit = 0.2;
      break;
    case KIND.OFFICE:
      if (tower || seed % 4 !== 0) { upper = pick(GLASS_LAYERS, seed, 5); tint = pick(GLASS_TINTS, seed, 1); }
      else { upper = LAYER.CONCRETE_RIBBON; tint = pick(MASONRY_TINTS, seed, 1); }
      ground = LAYER.STOREFRONT;
      S.groundH = 4.8;
      S.lit = 0.2;
      break;
    case KIND.INDUSTRIAL:
      upper = LAYER.CORRUGATED;
      tint = pick(METAL_TINTS, seed, 1);
      S.roof = LAYER.ROOF_METAL;
      S.roofTint = pick(METAL_TINTS, seed, 2);
      S.lit = 0;
      break;
    case KIND.CIVIC:
      upper = tower ? LAYER.CONCRETE_RIBBON : LAYER.CIVIC;
      tint = pick(MASONRY_TINTS, seed, 1);
      S.lit = 0.2;
      break;
    case KIND.PARKING:
      upper = LAYER.PARKING;
      tint = pick(MASONRY_TINTS, seed, 1);
      S.lit = 0.85;
      break;
    case KIND.CANOPY:
      upper = LAYER.PODIUM;
      tint = pick(MASONRY_TINTS, seed, 1);
      S.roof = LAYER.ROOF_METAL;
      S.lit = 0;
      break;
    case KIND.GREENHOUSE:
      upper = LAYER.GREENHOUSE;
      S.roof = LAYER.GREENHOUSE;
      S.roofTint = WHITE;
      S.lit = 0.05;
      break;
    default:
      if (tower) { upper = pick(GLASS_LAYERS, seed, 5); tint = pick(GLASS_TINTS, seed, 1); ground = LAYER.PODIUM; S.groundH = 4.2; }
      else if (cls === CLS.MINOR) { upper = seed & 1 ? LAYER.SIDING : LAYER.STUCCO; tint = pick(HOUSE_TINTS, seed, 1); S.roof = pick(SHINGLES, seed, 2); S.roofTint = WHITE; S.lit = 0.25; }
      else { upper = seed & 1 ? LAYER.CONCRETE_RIBBON : LAYER.BRICK; tint = seed & 1 ? pick(MASONRY_TINTS, seed, 1) : pick(BRICK_TINTS, seed, 1); }
  }
  S.upper = upper;
  S.ground = ground < 0 ? upper : ground;
  S.tint = tint;
  return S;
}

// ---------------------------------------------------------------------------------------------
// roofs

const TOPY = { a: new Float32Array(256) };
const INSET = { a: new Float32Array(512), b: [] };

/** Hip / gable / pyramid roof on the minimum bounding rectangle; fills topY so walls meet it. */
function addRectRoof(w, ring, n, R, type, y1, seed, vTop, vScale, uBase, topY, rise) {
  const { cx, cz, ux, uz, a, b } = R;
  const vx = -uz, vz = ux;
  const tanE = rise / b;
  const A = a + EAVE, B = b + EAVE;
  const yE = y1 - EAVE * tanE;
  const yR = y1 + rise;
  const pyramid = type === ROOF.PYRAMID || (type === ROOF.HIP && a - b < 0.4);
  const gable = type === ROOF.GABLE && !pyramid;
  for (let i = 0; i < n; i++) {
    const dx = ring[i * 2] - cx, dz = ring[i * 2 + 1] - cz;
    const s = Math.abs(dx * ux + dz * uz), t = Math.abs(dx * vx + dz * vz);
    let h;
    if (pyramid) h = rise * Math.max(0, Math.min(1 - t / b, 1 - s / a));
    else if (gable) h = tanE * Math.max(0, b - t);
    else h = tanE * Math.max(0, Math.min(b - t, a - s));
    topY[i] = y1 + h;
  }
  // overhung eave corners
  const c0x = cx - A * ux - B * vx, c0z = cz - A * uz - B * vz;
  const c1x = cx + A * ux - B * vx, c1z = cz + A * uz - B * vz;
  const c2x = cx + A * ux + B * vx, c2z = cz + A * uz + B * vz;
  const c3x = cx - A * ux + B * vx, c3z = cz - A * uz + B * vz;
  w.style(S.roof, S.roof, seed, 0);
  w.tint(S.roofTint, 0);
  if (pyramid) {
    fp(0, c0x, yE, c0z); fp(1, c1x, yE, c1z); fp(2, cx, yR, cz); roofFace(w, 3, 1);
    fp(0, c1x, yE, c1z); fp(1, c2x, yE, c2z); fp(2, cx, yR, cz); roofFace(w, 3, 1);
    fp(0, c2x, yE, c2z); fp(1, c3x, yE, c3z); fp(2, cx, yR, cz); roofFace(w, 3, 1);
    fp(0, c3x, yE, c3z); fp(1, c0x, yE, c0z); fp(2, cx, yR, cz); roofFace(w, 3, 1);
    return uBase;
  }
  const r = gable ? A : a - b; // ridge half length
  const r0x = cx - r * ux, r0z = cz - r * uz, r1x = cx + r * ux, r1z = cz + r * uz;
  fp(0, c0x, yE, c0z); fp(1, c1x, yE, c1z); fp(2, r1x, yR, r1z); fp(3, r0x, yR, r0z); roofFace(w, 4, 1);
  fp(0, c2x, yE, c2z); fp(1, c3x, yE, c3z); fp(2, r0x, yR, r0z); fp(3, r1x, yR, r1z); roofFace(w, 4, 1);
  if (!gable) {
    fp(0, c1x, yE, c1z); fp(1, c2x, yE, c2z); fp(2, r1x, yR, r1z); roofFace(w, 3, 1);
    fp(0, c3x, yE, c3z); fp(1, c0x, yE, c0z); fp(2, r0x, yR, r0z); roofFace(w, 3, 1);
    return uBase;
  }
  // gable ends in the wall material, on the rectangle's short sides
  w.style(S.upper, S.upper, seed, 1);
  w.tint(S.tint, S.lit);
  gableTri(w, cx + a * ux - b * vx, cz + a * uz - b * vz, cx + a * ux + b * vx, cz + a * uz + b * vz, cx + a * ux, cz + a * uz, y1, yR, ux, uz, vTop, vScale, uBase);
  gableTri(w, cx - a * ux + b * vx, cz - a * uz + b * vz, cx - a * ux - b * vx, cz - a * uz - b * vz, cx - a * ux, cz - a * uz, y1, yR, -ux, -uz, vTop, vScale, uBase + 9);
  return uBase + 18;
}

/** Hipped roof for irregular footprints: inset the outline, raise it, cap it. False if it degenerates. */
function addInsetRoof(w, ring, n, area, y1, seed) {
  const d = Math.max(1.0, Math.min(3.0, 0.22 * Math.sqrt(area)));
  if (INSET.a.length < n * 2) INSET.a = new Float32Array(n * 4);
  const ins = INSET.a;
  if (!insetRing(ring, n, d, ins)) return false;
  const insArea = -signedArea(ins, n);
  if (!(insArea > area * 0.12)) return false;
  const yR = y1 + roofRise(area);
  w.style(S.roof, S.roof, seed, 0);
  w.tint(S.roofTint, 0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    fp(0, ring[i * 2], y1, ring[i * 2 + 1]); fp(1, ring[j * 2], y1, ring[j * 2 + 1]);
    fp(2, ins[j * 2], yR, ins[j * 2 + 1]); fp(3, ins[i * 2], yR, ins[i * 2 + 1]);
    roofFace(w, 4, 1);
  }
  INSET.b[0] = ins.subarray(0, n * 2);
  INSET.b.length = 1;
  addCap(w, INSET.b, yR, true, 1, false);
  return true;
}

/** Dome: the outline shrinks towards its centre along an elliptical profile. */
function addDome(w, ring, n, R, y1, seed) {
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; }
  cx /= n; cz /= n;
  const h = Math.min(R.b * 0.85, 14);
  w.style(S.roof, S.roof, seed, 0);
  w.tint(S.roofTint, 0);
  const STEPS = [[1, 0], [0.82, 0.5], [0.5, 0.87], [0, 1]];
  for (let s = 0; s < 3; s++) {
    const k0 = STEPS[s][0], h0 = y1 + h * STEPS[s][1], k1 = STEPS[s + 1][0], h1 = y1 + h * STEPS[s + 1][1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = ring[i * 2] - cx, az = ring[i * 2 + 1] - cz, bx = ring[j * 2] - cx, bz = ring[j * 2 + 1] - cz;
      fp(0, cx + ax * k0, h0, cz + az * k0); fp(1, cx + bx * k0, h0, cz + bz * k0);
      if (k1 === 0) { fp(2, cx, h1, cz); roofFace(w, 3, 1); }
      else { fp(2, cx + bx * k1, h1, cz + bz * k1); fp(3, cx + ax * k1, h1, cz + az * k1); roofFace(w, 4, 1); }
    }
  }
}

const BOX = new Float32Array(8);
/** Roof-top plant: up to three louvred boxes inside the roomiest roof triangles, a mast on the tallest towers. */
function addRoofPlant(w, b, cls, area, yRoof, dirX, dirZ, height) {
  w.mode(0); // roof plant always uses the legacy layers and tints
  const want = area > 1500 ? 3 : area > 600 ? 2 : 1;
  const count = Math.min(want, 1 + (b.seed % 3));
  let mastDone = false;
  for (let i = 0; i < count; i++) {
    // i-th roomiest triangle
    let bi = -1;
    for (let k = 0; k < 3; k++) if (BEST[k].r > 0 && (bi < 0 || BEST[k].r > BEST[bi].r)) bi = k;
    if (bi < 0 || BEST[bi].r < 1.6) break;
    const r = BEST[bi].r, x = BEST[bi].x, z = BEST[bi].z;
    BEST[bi].r = 0;
    const hx = Math.min(r * 0.78, 7), hz = Math.min(r * 0.55, 4.5);
    const h = (cls === CLS.TOWER ? 2.6 : 1.6) + ((b.seed >> (i * 2)) & 3) * 0.7;
    const px = -dirZ, pz = dirX;
    BOX[0] = x - hx * dirX - hz * px; BOX[1] = z - hx * dirZ - hz * pz;
    BOX[2] = x + hx * dirX - hz * px; BOX[3] = z + hx * dirZ - hz * pz;
    BOX[4] = x + hx * dirX + hz * px; BOX[5] = z + hx * dirZ + hz * pz;
    BOX[6] = x - hx * dirX + hz * px; BOX[7] = z - hx * dirZ + hz * pz;
    if (signedArea(BOX, 4) > 0) { // make it counter-clockwise seen from above
      let t = BOX[2]; BOX[2] = BOX[6]; BOX[6] = t;
      t = BOX[3]; BOX[3] = BOX[7]; BOX[7] = t;
    }
    w.style(LAYER.MECH, LAYER.MECH, b.seed, 1);
    w.tint(WHITE, 0);
    addWalls(w, BOX, 4, yRoof, yRoof + h, null, 1 / h, 0, 1, 0.62, 1, 0);
    w.style(LAYER.ROOF_METAL, LAYER.ROOF_METAL, b.seed, 0);
    INSET.b[0] = BOX;
    INSET.b.length = 1;
    addCap(w, INSET.b, yRoof + h, true, 0.95, false);
    if (!mastDone && height >= 100) {
      mastDone = true;
      const mh = 14 + (b.seed % 5) * 4, mr = 0.55, y0 = yRoof + h;
      w.tint([1.3, 1.3, 1.3], 0);
      fp(0, x - mr, y0, z - mr); fp(1, x + mr, y0, z - mr); fp(2, x, y0 + mh, z); roofFace(w, 3, 1);
      fp(0, x + mr, y0, z - mr); fp(1, x + mr, y0, z + mr); fp(2, x, y0 + mh, z); roofFace(w, 3, 1);
      fp(0, x + mr, y0, z + mr); fp(1, x - mr, y0, z + mr); fp(2, x, y0 + mh, z); roofFace(w, 3, 1);
      fp(0, x - mr, y0, z + mr); fp(1, x - mr, y0, z - mr); fp(2, x, y0 + mh, z); roofFace(w, 3, 1);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// one building

const RINGS = [];
const ROOF_RINGS = [];

// Footprints that are open underneath in reality but came without a usable min_height, so they would stand
// as walls (and colliders) across a street. Every record taller than hMin whose outer ring contains the
// world point is left out: [x, z, hMin]. The right fix is in the data (pipeline/buildings.py: min_height);
// remove the entry then.
//   Smithe Street between Hornby and Howe (reported by race-pass3): of the three stacked Law Courts /
//   Robson Square parts the upper two (3.2-6.4 m and "0"-9.6 m) reach across the carriageway, 1.6 m above
//   the road and from the ground; the 3.2 m podium beside the street stays.
const DROP_AT = [[-18408.5, -7944.5, 4.0]];

function droppedAt(ring, h, ox, oz) {
  const n = ring.length >> 1;
  for (let k = 0; k < DROP_AT.length; k++) {
    if (!(h > DROP_AT[k][2])) continue;
    const x = DROP_AT[k][0] - ox, z = DROP_AT[k][1] - oz;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = ring[i * 2], zi = ring[i * 2 + 1], xj = ring[j * 2], zj = ring[j * 2 + 1];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

function addBuilding(w, b, base, cls, ox, oz, segs) {
  const H = b.height;
  if (!(H > 0.4)) return;
  if (cls !== CLS.MINOR && droppedAt(b.rings[0], H, ox, oz)) return;
  const minH = b.minHeight > 0.05 && b.minHeight < H - 0.3 ? b.minHeight : 0;
  const tol = cls === CLS.MINOR ? 0.3 : cls === CLS.MAJOR ? 0.25 : 0.2;
  let outer = cleanRing(b.rings[0], tol, true);
  const n = outer.length >> 1;
  if (n < 3) return;
  const jit = ((Math.imul((b.seed | 0) + 1, 0x9e3779b1) ^ Math.imul(Math.round(outer[0] * 8) | 0, 40503) ^ Math.imul(Math.round(outer[1] * 8) | 0, 69069)) >>> 7) & 31;
  if (b.part > 0 || (jit > 0 && cls !== CLS.MINOR)) {
    // nested parts of one building often share a wall plane with the part around them: pull every
    // later part in by a few centimetres so the outer one wins cleanly instead of z-fighting
    // (plus the per-building hash step, see JIT_INSET)
    const ins = new Float32Array(n * 2);
    // (b.part is undefined on plain buildings: a NaN distance would silently drop the whole building)
    const d = PART_INSET * Math.min(b.part > 0 ? b.part : 0, 12) + (cls !== CLS.MINOR ? JIT_INSET * jit : 0);
    if (d > 0 && insetRing(outer, n, d, ins)) outer = ins;
  }
  const area = -signedArea(outer, n);
  if (!(area > 1.5)) return;
  RINGS.length = 0;
  RINGS.push(outer);
  for (let r = 1; r < b.rings.length; r++) {
    const hole = cleanRing(b.rings[r], tol, false);
    if (hole.length >= 6 && signedArea(hole, hole.length >> 1) > 3) RINGS.push(hole);
  }
  pickStyle(b, cls);
  applyMaterial(b);
  w.mode(S.mode, S.glassTint, S.roofGlass);
  if (n >= 10 && area < SILO_MAX_AREA && H > 9 && RINGS.length === 1 && b.kind !== KIND.CIVIC) {
    // small tall cylinder (silo, tank, stack): plain concrete, no windows
    edges(outer, n);
    let perimeter = 0;
    for (let i = 0; i < n; i++) perimeter += EL[i];
    if ((4 * Math.PI * area) / (perimeter * perimeter) > 0.94) {
      S.upper = S.ground = S.plain;
      if (!S.mode) S.tint = pick(MASONRY_TINTS, b.seed, 1);
      S.lit = 0;
    }
  }
  const seed = b.seed;
  const yB = base + minH;
  const yT = base + H + JIT_LIFT * jit;
  const span = H - minH;
  const floating = minH > 0;

  // collision: everything a car can hit (not canopies, not volumes floating above a truck)
  if (b.kind !== KIND.CANOPY && minH < 2.6) {
    for (let r = 0; r < RINGS.length; r++) {
      const ring = RINGS[r], m = ring.length >> 1;
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        segs.push(ring[i * 2] + ox, ring[i * 2 + 1] + oz, ring[j * 2] + ox, ring[j * 2 + 1] + oz, yB, yT);
      }
    }
  }

  if (b.kind === KIND.CANOPY) { // open roof: a slab on nothing
    const y0 = yT - Math.min(0.4, span);
    w.style(S.upper, S.upper, seed, 1);
    w.tint(S.tint, 0);
    for (let r = 0; r < RINGS.length; r++) addWalls(w, RINGS[r], RINGS[r].length >> 1, y0, yT, null, 0.2, 0.1, 0.2, 0.8, 1, 0);
    w.style(S.roof, S.roof, seed, 0);
    w.tint(S.roofTint, 0);
    addCap(w, RINGS, yT, true, 1, false);
    w.tint(S.roofTint, 0, 0.8);
    addCap(w, RINGS, y0, false, 0.6, false);
    // four posts under roughly rectangular canopies so they do not hover
    const R = RINGS.length === 1 && span > 1.5 ? minAreaRect(outer, n) : null;
    if (R && area / R.area > 0.7 && R.b > 0.8) {
      const { cx, cz, ux, uz } = R;
      const ia = R.a - 0.45, ib = R.b - 0.45;
      w.style(S.plain, S.plain, seed, 1);
      w.tint(S.tint, 0, 0.85);
      for (let k = 0; k < 4; k++) {
        const sa = k & 1 ? ia : -ia, sb = k & 2 ? ib : -ib;
        const px = cx + ux * sa - uz * sb, pz = cz + uz * sa + ux * sb;
        BOX[0] = px - POST; BOX[1] = pz - POST; BOX[2] = px - POST; BOX[3] = pz + POST;
        BOX[4] = px + POST; BOX[5] = pz + POST; BOX[6] = px + POST; BOX[7] = pz - POST;
        addWalls(w, BOX, 4, yB - SKIRT, y0, null, 0.3, 0.05, 0.9, 0.6, 0.85, 0);
      }
    }
    return;
  }

  // vertical texture mapping: whole floors between the volume's bottom and its wall top
  const hasGround = S.ground !== S.upper && !floating;
  const total = span / FLOOR_H;
  let gF = 1;
  let vTop;
  if (hasGround) {
    gF = S.groundH / FLOOR_H;
    if (total <= gF + 0.5) { gF = Math.max(total, 0.3); vTop = gF; }
    else vTop = gF + (b.levels > 1 && span / b.levels > 2.4 && span / b.levels < 5.2 ? b.levels - 1 : Math.max(1, Math.round(total - gF)));
  } else {
    vTop = b.levels > 0 && !floating && span / b.levels > 2.4 && span / b.levels < 5.2 ? b.levels : Math.max(1, Math.round(total));
  }
  const vScale = vTop / span;
  const yBot = floating ? yB : yB - SKIRT;
  const vBot = (yBot - yB) * vScale;

  // roof type
  let roofType = b.roof;
  let rect = null;
  let topY = null;
  const simple = RINGS.length === 1;
  if (roofType === ROOF.HIP || roofType === ROOF.GABLE || roofType === ROOF.PYRAMID) {
    rect = simple ? minAreaRect(outer, n) : null;
    if (!rect || rect.b < 1.2) roofType = ROOF.FLAT;
    else if (area / rect.area >= RECT_FILL && rect.b <= 16) {
      if (TOPY.a.length < n) TOPY.a = new Float32Array(n * 2);
      topY = TOPY.a;
    } else rect = null; // irregular: inset roof
  } else if (roofType === ROOF.DOME) {
    rect = simple ? minAreaRect(outer, n) : null;
    if (!rect) roofType = ROOF.FLAT;
  }

  let uBase = 0;
  if (topY) uBase = addRectRoof(w, outer, n, rect, roofType, yT, seed, vTop, vScale, uBase, topY, roofRise(area));

  // walls
  const pitched = roofType !== ROOF.FLAT;
  w.style(S.upper, hasGround ? S.ground : S.upper, seed, gF);
  w.tint(S.tint, S.lit);
  for (let r = 0; r < RINGS.length; r++) {
    uBase = addWalls(w, RINGS[r], RINGS[r].length >> 1, yBot, yT, r === 0 ? topY : null, vScale, vBot, vTop, S.aoBase, pitched ? AO_EAVE : 1, uBase);
  }

  if (floating) { // underside
    w.style(S.plain, S.plain, seed, 0);
    w.tint(S.tint, 0, 0.8);
    addCap(w, RINGS, yB, false, 0.55, false);
  }

  if (topY) return;
  if (roofType === ROOF.DOME) {
    if (!S.mode) {
      S.roof = LAYER.ROOF_METAL;
      S.roofTint = seed & 1 ? [0.62, 0.92, 0.82] : [1.05, 1.02, 0.95]; // verdigris copper or pale stone
    }
    addDome(w, outer, n, rect, yT, seed);
    return;
  }
  if (pitched && addInsetRoof(w, outer, n, area, yT, seed)) return;

  // flat roof: recessed deck inside a bevelled parapet, roof-top plant on big ones
  const parapet = cls !== CLS.MINOR && area > 40 && span > 2.5;
  const plant = cls !== CLS.MINOR && area > 250 && H >= 9 && b.kind !== KIND.GREENHOUSE && b.kind !== KIND.HOUSE;
  w.style(S.roof, S.roof, seed, 0);
  let yRoof = yT;
  ROOF_RINGS.length = 0;
  if (parapet) {
    const drop = cls === CLS.TOWER ? 0.9 : 0.5;
    const d = cls === CLS.TOWER ? 0.6 : 0.4;
    let ok = true;
    for (let r = 0; r < RINGS.length && ok; r++) {
      const ring = RINGS[r], m = ring.length >> 1;
      const ins = new Float32Array(m * 2);
      ok = insetRing(ring, m, d, ins);
      ROOF_RINGS.push(ins);
    }
    if (ok && -signedArea(ROOF_RINGS[0], n) > area * 0.35) {
      yRoof = yT - drop;
      w.tint(S.tint, 0, 0.9); // rim in the wall colour
      w.style(S.plain, S.plain, seed, 0);
      for (let r = 0; r < RINGS.length; r++) {
        const ring = RINGS[r], ins = ROOF_RINGS[r], m = ring.length >> 1;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          fp(0, ring[i * 2], yT, ring[i * 2 + 1]); fp(1, ring[j * 2], yT, ring[j * 2 + 1]);
          fp(2, ins[j * 2], yRoof, ins[j * 2 + 1]); fp(3, ins[i * 2], yRoof, ins[i * 2 + 1]);
          roofFace(w, 4, 0.8);
        }
      }
      w.style(S.roof, S.roof, seed, 0);
    } else {
      ROOF_RINGS.length = 0;
    }
  }
  w.tint(S.roofTint, 0);
  addCap(w, ROOF_RINGS.length ? ROOF_RINGS : RINGS, yRoof, true, parapet ? 0.88 : 1, plant);
  if (plant) {
    // align plant with the longest wall
    edges(outer, n);
    let le = 0;
    for (let i = 1; i < n; i++) if (EL[i] > EL[le]) le = i;
    addRoofPlant(w, b, cls, area, yRoof, EX[le], EZ[le], H);
  }
}

/**
 * Parts of one real building (consecutive records sharing a non-zero part group id) get ONE base
 * elevation (the lowest) so stacked volumes do not tear apart on slopes, and the seed and kind of
 * the first (largest) part, so nested volumes read as one building. b.part = index inside the group.
 */
export function unifyParts(buildings, bases) {
  for (let i = 0; i < buildings.length; ) {
    const id = buildings[i].group;
    let j = i + 1;
    if (id) {
      let base = bases[i];
      while (j < buildings.length && buildings[j].group === id) {
        if (bases[j] < base) base = bases[j];
        j++;
      }
      const lead = buildings[i];
      for (let k = i; k < j; k++) {
        const b = buildings[k];
        b.part = k - i;
        bases[k] = base;
        b.seed = lead.seed;
        if (b.kind !== KIND.CANOPY && lead.kind !== KIND.CANOPY) b.kind = lead.kind;
      }
    }
    i = j;
  }
}

export function buildGroup(buildings, bases, opts) {
  const cls = opts.cls ?? CLS.MAJOR;
  const ox = opts.originX ?? 0, oz = opts.originZ ?? 0;
  const w = new Writer(Math.max(1024, buildings.length * 24));
  const segs = [];
  let failed = 0;
  setMaterials(opts.materials || null);
  unifyParts(buildings, bases);
  for (let i = 0; i < buildings.length; i++) {
    const nv = w.nv, ni = w.ni, ns = segs.length;
    try {
      addBuilding(w, buildings[i], bases[i] || 0, cls, ox, oz, segs);
    } catch (err) {
      w.nv = nv; w.ni = ni; segs.length = ns; // drop the half-built building, keep the rest
      failed++;
    }
  }
  const nv = w.nv;
  const segBox = [Infinity, Infinity, -Infinity, -Infinity]; // world bounds of the collision walls
  for (let i = 0; i < segs.length; i += 6) {
    const x0 = Math.min(segs[i], segs[i + 2]), x1 = Math.max(segs[i], segs[i + 2]);
    const z0 = Math.min(segs[i + 1], segs[i + 3]), z1 = Math.max(segs[i + 1], segs[i + 3]);
    if (x0 < segBox[0]) segBox[0] = x0;
    if (z0 < segBox[1]) segBox[1] = z0;
    if (x1 > segBox[2]) segBox[2] = x1;
    if (z1 > segBox[3]) segBox[3] = z1;
  }
  return {
    position: w.pos.slice(0, nv * 3),
    uv: w.uv.slice(0, nv * 2),
    nrm: w.nrm.slice(0, nv * 4),
    color: w.col.slice(0, nv * 4),
    style: w.sty.slice(0, nv * 4),
    glass: w.gls.slice(0, nv * 4),
    index: w.idx.slice(0, w.ni),
    vertexCount: nv,
    triangles: w.ni / 3,
    bounds: nv ? { min: w.min, max: w.max } : { min: [0, 0, 0], max: [0, 0, 0] },
    segs: new Float32Array(segs),
    segBox,
    failed,
  };
}
