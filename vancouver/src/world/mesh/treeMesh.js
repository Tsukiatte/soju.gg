// Tree geometry builders (pure ES module: typed arrays in/out, no three, no DOM).
// Used by src/world/trees.js on the page, by src/world/textures/trees.js (card atlas is rasterised
// from these very models), by tools/tree_viewer and reusable from workers / the Node export tool.
//
// Public surface:
//   MODELS                         [{ id, name, type }]  the 8 tree models (variant order = atlas cell order)
//   modelFor(type, seed) -> id     which model draws a tree record
//   buildTreeModels() -> Model[]   Model = { id, name, type, position: Float32Array xyz, normal: Float32Array xyz,
//                                            color: Uint8Array rgba, triangles }
//        non-indexed, flat shaded, UNIT space: y 0..1 = ground..top, crown radius 1 (x/z about -1..1).
//        The instance scale is (crownRadius, height, crownRadius). color.rgb = baked ambient occlusion
//        (grey), color.a = 255 foliage (tinted by the season palette) / 0 bark.
//   LOD                            distances shared by the CPU (draw ranges) and the card shader
//   CARD                           card extents relative to the unit model + atlas layout
//   trunkHalf(height, radius)      half side of the square trunk collider (m)
//   assembleTile(opts) -> Tile     merges the pipeline's trees of one 512 m tile with procedural forest
//        infill (canopy hull cells without stored trees), samples the ground, assigns LOD cull
//        distances and sorts by them (farthest-visible first). See the function for the fields.
//   buildCardBatch(tile, sink) -> { position, tree, tree2, corner, index, count, minY, maxY }
//        the mid-range mesh of a tile: two crossed quads per tree (8 vertices, 4 triangles).
import { HN, HCELL, TILE } from '../../core/config.js';

export const MODELS = Object.freeze([
  { id: 0, name: 'Douglas-fir', type: 0 },
  { id: 1, name: 'Cedar / hemlock', type: 0 },
  { id: 2, name: 'Broadleaf (maple)', type: 1 },
  { id: 3, name: 'Broadleaf (alder)', type: 1 },
  { id: 4, name: 'Street tree', type: 2 },
  { id: 5, name: 'Cherry', type: 3 },
  { id: 6, name: 'Shrub', type: 4 },
  { id: 7, name: 'Poplar', type: 5 },
]);

/** Model id for a tree record. */
export function modelFor(type, seed) {
  switch (type) {
    case 0: return (seed & 7) < 5 ? 0 : 1;
    case 1: return seed & 2 ? 3 : 2;
    case 2: return 4;
    case 3: return 5;
    case 4: return 6;
    case 5: return 7;
    default: return 2;
  }
}

/**
 * Level of detail, in metres at drawDistance 1 (everything is multiplied by the setting):
 *   near meshes fade out over [NEAR - NEAR_FADE, NEAR]; cards take over with the complementary dither.
 *   A card is drawn out to its cull distance = min(MID, height * SIZE_K, density distance).
 *   Forest trees (in a canopy hull cell) thin out linearly between D0 and D1 down to the share KMIN,
 *   the survivors grow by 1/sqrt(share) so the forest stays closed.
 */
export const LOD = Object.freeze({
  NEAR: 220, NEAR_FADE: 34, MID: 1500, MID_FADE: 60,
  SIZE_K: 70, SIZE_MIN: 280, D0: 420, D1: 1400, KMIN: 0.34, GROW_MAX: 1.7,
  CULL_UNIT: 8, // metres per unit of the u8 cull distance
  TILE_CAP: 2600, // cards per tile
});

/** Card quad extents in unit-model space and the atlas layout (cell = model id). */
export const CARD = Object.freeze({ HALF_W: 1.14, HEIGHT: 1.04, COLS: 4, ROWS: 2 });

export const FLAG_HULL = 1; // stands in a canopy hull cell (forest): distance thinning applies
export const FLAG_INFILL = 2; // procedural, not from the tree files

export function trunkHalf(height, radius) {
  const h = 0.2 + radius * 0.035 + height * 0.006;
  return h < 0.25 ? 0.25 : h > 0.45 ? 0.45 : h;
}

// ---------------------------------------------------------------------------------------------
// model construction

function hash(i, salt) {
  let h = (Math.imul(i + 1, 374761393) + Math.imul(salt + 7, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

class Builder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.col = [];
  }
  /** Flat triangle; wound so its normal points away from the hint point (hx, hy, hz). */
  tri(a, b, c, aoA, aoB, aoC, mask, hx, hy, hz) {
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    let vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    const mx = (a[0] + b[0] + c[0]) / 3 - hx, my = (a[1] + b[1] + c[1]) / 3 - hy, mz = (a[2] + b[2] + c[2]) / 3 - hz;
    let p1 = b, p2 = c, o1 = aoB, o2 = aoC;
    if (nx * mx + ny * my + nz * mz < 0) {
      p1 = c; p2 = b; o1 = aoC; o2 = aoB;
      nx = -nx; ny = -ny; nz = -nz;
    }
    nx /= len; ny /= len; nz /= len;
    this.pos.push(a[0], a[1], a[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let k = 0; k < 3; k++) this.nrm.push(nx, ny, nz);
    const m = mask ? 255 : 0;
    for (const ao of [aoA, o1, o2]) {
      const g = Math.max(0, Math.min(255, Math.round(ao * 255)));
      this.col.push(g, g, g, m);
    }
  }
  /** Tapered prism between two points (trunks, limbs). No caps. */
  limb(p0, p1, r0, r1, sides, ao0, ao1, phase = 0) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const al = Math.hypot(ax, ay, az) || 1;
    // two axes perpendicular to the limb
    let ux = ay / al, uy = -ax / al, uz = 0;
    if (Math.hypot(ux, uy) < 0.3) { ux = 1; uy = 0; uz = 0; }
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul; uy /= ul; uz /= ul;
    const wx = (ay * uz - az * uy) / al, wy = (az * ux - ax * uz) / al, wz = (ax * uy - ay * ux) / al;
    const ring = (p, r) => {
      const out = [];
      for (let i = 0; i < sides; i++) {
        const a = ((i + phase) / sides) * Math.PI * 2;
        const c = Math.cos(a) * r, s = Math.sin(a) * r;
        out.push([p[0] + ux * c + wx * s, p[1] + uy * c + wy * s, p[2] + uz * c + wz * s]);
      }
      return out;
    };
    const A = ring(p0, r0), B = ring(p1, r1);
    const hx = (p0[0] + p1[0]) / 2, hy = (p0[1] + p1[1]) / 2, hz = (p0[2] + p1[2]) / 2;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri(A[i], A[j], B[j], ao0, ao0, ao1, 0, hx, hy, hz);
      this.tri(A[i], B[j], B[i], ao0, ao1, ao1, 0, hx, hy, hz);
    }
  }
  /** One conifer tier: ragged cone with an optional concave underside. */
  cone(cx, cz, yBase, rBase, yApex, sides, o) {
    const ring = [];
    for (let i = 0; i < sides; i++) {
      const a = ((i + o.phase) / sides) * Math.PI * 2;
      const r = rBase * (1 + o.rag * (hash(i, o.salt) * 2 - 1));
      ring.push([cx + Math.cos(a) * r, yBase + o.droop * (hash(i, o.salt + 31) * 2 - 1), cz + Math.sin(a) * r]);
    }
    const apex = [cx + (o.apexX || 0), yApex, cz + (o.apexZ || 0)];
    const hy = yBase + (yApex - yBase) * 0.3;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.tri(ring[i], ring[j], apex, o.aoRim, o.aoRim, o.aoApex, 1, cx, hy, cz);
    }
    if (o.under) {
      const c = [cx, yBase + (yApex - yBase) * 0.16, cz];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.tri(ring[i], ring[j], c, o.aoUnder, o.aoUnder, o.aoUnder * 0.7, 1, cx, yApex, cz);
      }
    }
  }
  /** Faceted crown blob: squashed, slightly irregular ellipsoid. lats = ring latitudes in degrees, top to bottom. */
  blob(cx, cy, cz, rx, ry, rz, segs, lats, o) {
    const top = [cx, cy + ry, cz];
    const bottom = [cx, cy - ry * (o.flatBottom ?? 0.8), cz];
    const rings = lats.map((deg, k) => {
      const lat = (deg * Math.PI) / 180;
      const out = [];
      for (let i = 0; i < segs; i++) {
        const a = ((i + o.phase + k * 0.5) / segs) * Math.PI * 2;
        const j = 1 + o.jitter * (hash(i + k * 17, o.salt) * 2 - 1);
        out.push([cx + Math.cos(a) * Math.cos(lat) * rx * j, cy + Math.sin(lat) * ry, cz + Math.sin(a) * Math.cos(lat) * rz * j]);
      }
      return out;
    });
    const ao = (p) => {
      const t = Math.max(0, Math.min(1, (p[1] - (cy - ry)) / (2 * ry)));
      const s = t * t * (3 - 2 * t);
      const out = Math.min(1, Math.hypot(p[0], p[2]) / 0.9);
      return (o.aoBottom + (o.aoTop - o.aoBottom) * s) * (0.8 + 0.2 * out);
    };
    const T = (a, b, c) => this.tri(a, b, c, ao(a), ao(b), ao(c), 1, cx, cy, cz);
    for (let i = 0; i < segs; i++) T(top, rings[0][i], rings[0][(i + 1) % segs]);
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        T(rings[k][i], rings[k + 1][i], rings[k + 1][j]);
        T(rings[k][i], rings[k + 1][j], rings[k][j]);
      }
    }
    if (!o.open) {
      const last = rings[rings.length - 1];
      for (let i = 0; i < segs; i++) T(bottom, last[(i + 1) % segs], last[i]);
    }
  }
  finish(def) {
    return {
      id: def.id, name: def.name, type: def.type,
      position: new Float32Array(this.pos), normal: new Float32Array(this.nrm), color: new Uint8Array(this.col),
      triangles: this.pos.length / 9,
    };
  }
}

function fir(b) {
  b.limb([0, 0, 0], [0, 0.42, 0], 0.085, 0.05, 5, 0.8, 0.5);
  b.cone(0, 0, 0.3, 1.0, 0.68, 7, { phase: 0.1, rag: 0.1, droop: 0.012, salt: 1, aoRim: 0.92, aoApex: 0.5, under: true, aoUnder: 0.42 });
  b.cone(0, 0, 0.51, 0.76, 0.87, 6, { phase: 0.6, rag: 0.1, droop: 0.01, salt: 2, aoRim: 0.96, aoApex: 0.58, under: true, aoUnder: 0.4 });
  b.cone(0, 0, 0.71, 0.5, 1.0, 6, { phase: 0.3, rag: 0.08, droop: 0.008, salt: 3, aoRim: 0.98, aoApex: 1.0, under: false });
}

function cedar(b) {
  b.limb([0, 0, 0], [0, 0.3, 0], 0.1, 0.06, 5, 0.8, 0.5);
  b.cone(0, 0, 0.13, 1.0, 0.56, 7, { phase: 0.4, rag: 0.12, droop: 0.02, salt: 11, aoRim: 0.9, aoApex: 0.5, under: true, aoUnder: 0.4 });
  b.cone(0, 0, 0.36, 0.8, 0.8, 6, { phase: 0.0, rag: 0.12, droop: 0.016, salt: 12, aoRim: 0.95, aoApex: 0.56, under: true, aoUnder: 0.4 });
  b.cone(0, 0, 0.6, 0.54, 1.0, 6, { phase: 0.7, rag: 0.1, droop: 0.012, salt: 13, aoRim: 0.98, aoApex: 1.0, under: false, apexX: 0.07, apexZ: 0.03 });
}

const BLOB = { jitter: 0.1, aoTop: 1.0, aoBottom: 0.62, flatBottom: 0.9 };
const R2 = [44, -12]; // ring latitudes of a two-ring crown blob (dome over a tapered underside)

function maple(b) {
  b.limb([0, 0, 0], [0, 0.46, 0], 0.075, 0.05, 5, 0.8, 0.5);
  b.blob(0.02, 0.69, 0.0, 0.74, 0.31, 0.74, 6, R2, { ...BLOB, phase: 0.2, salt: 21 });
  b.blob(0.5, 0.56, 0.16, 0.5, 0.22, 0.48, 6, R2, { ...BLOB, phase: 0.5, salt: 22 });
  b.blob(-0.42, 0.58, -0.3, 0.56, 0.24, 0.52, 6, R2, { ...BLOB, phase: 0.8, salt: 23 });
}

function alder(b) {
  b.limb([0, 0, 0], [0, 0.4, 0], 0.07, 0.045, 5, 0.8, 0.5);
  b.blob(0, 0.52, 0, 0.92, 0.25, 0.92, 6, R2, { ...BLOB, phase: 0.1, salt: 31 });
  b.blob(0.06, 0.79, -0.04, 0.64, 0.21, 0.64, 6, R2, { ...BLOB, phase: 0.6, salt: 32 });
}

function street(b) {
  b.limb([0, 0, 0], [0, 0.5, 0], 0.062, 0.045, 5, 0.82, 0.5);
  b.blob(0, 0.71, 0, 1.0, 0.29, 1.0, 7, [54, 14, -30], { ...BLOB, jitter: 0.07, phase: 0.3, salt: 41 });
}

function cherry(b) {
  b.limb([0, 0, 0], [0.02, 0.34, 0], 0.07, 0.055, 5, 0.8, 0.55);
  b.limb([0.02, 0.32, 0], [0.42, 0.56, 0.14], 0.04, 0.025, 3, 0.6, 0.45);
  b.limb([0.02, 0.32, 0], [-0.4, 0.58, -0.2], 0.04, 0.025, 3, 0.6, 0.45);
  const o = { ...BLOB, aoBottom: 0.66 };
  b.blob(0, 0.76, 0, 0.66, 0.24, 0.66, 6, [38, -30], { ...o, phase: 0.2, salt: 51 });
  b.blob(0.52, 0.62, 0.18, 0.5, 0.19, 0.48, 6, R2, { ...o, phase: 0.6, salt: 52 });
  b.blob(-0.46, 0.64, -0.26, 0.54, 0.2, 0.5, 6, R2, { ...o, phase: 0.9, salt: 53 });
  b.blob(-0.06, 0.6, 0.52, 0.46, 0.18, 0.46, 5, R2, { ...o, phase: 0.4, salt: 54 });
}

function shrub(b) {
  b.blob(0, 0.5, 0, 1.0, 0.5, 1.0, 6, [48, 4], { ...BLOB, jitter: 0.14, aoBottom: 0.5, phase: 0.2, salt: 61, open: true });
  // skirt down to the ground so the blob never floats on slopes
  const segs = 6;
  const lat = (4 * Math.PI) / 180;
  for (let i = 0; i < segs; i++) {
    const ring = (n) => {
      const a = ((n + 0.2 + 0.5) / segs) * Math.PI * 2;
      const j = 1 + 0.14 * (hash((n % segs) + 17, 61) * 2 - 1);
      return [Math.cos(a) * Math.cos(lat) * j, 0.5 + Math.sin(lat) * 0.5, Math.sin(a) * Math.cos(lat) * j];
    };
    const p = ring(i), q = ring(i + 1);
    const p0 = [p[0] * 0.84, -0.04, p[2] * 0.84], q0 = [q[0] * 0.84, -0.04, q[2] * 0.84];
    b.tri(p, p0, q0, 0.74, 0.5, 0.5, 1, 0, 0.3, 0);
    b.tri(p, q0, q, 0.74, 0.5, 0.74, 1, 0, 0.3, 0);
  }
}

function poplar(b) {
  b.limb([0, 0, 0], [0, 0.2, 0], 0.12, 0.09, 4, 0.8, 0.5);
  const segs = 6;
  const rings = [[0.13, 0.5, 0.55], [0.36, 1.0, 0.8], [0.72, 0.78, 0.96]]; // y, radius, ao
  const pts = rings.map(([y, r], k) => {
    const out = [];
    for (let i = 0; i < segs; i++) {
      const a = ((i + k * 0.5) / segs) * Math.PI * 2;
      const j = 1 + 0.08 * (hash(i + k * 13, 71) * 2 - 1);
      out.push([Math.cos(a) * r * j, y, Math.sin(a) * r * j]);
    }
    return out;
  });
  const apex = [0, 1, 0];
  const base = [0, 0.16, 0];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    b.tri(base, pts[0][j], pts[0][i], 0.4, 0.5, 0.5, 1, 0, 0.5, 0);
    for (let k = 0; k < 2; k++) {
      b.tri(pts[k][i], pts[k + 1][i], pts[k + 1][j], rings[k][2], rings[k + 1][2], rings[k + 1][2], 1, 0, 0.5, 0);
      b.tri(pts[k][i], pts[k + 1][j], pts[k][j], rings[k][2], rings[k + 1][2], rings[k][2], 1, 0, 0.5, 0);
    }
    b.tri(pts[2][i], apex, pts[2][j], 0.96, 1.0, 0.96, 1, 0, 0.5, 0);
  }
}

const MAKERS = [fir, cedar, maple, alder, street, cherry, shrub, poplar];

let _models = null;
export function buildTreeModels() {
  if (_models) return _models;
  _models = MODELS.map((def) => {
    const b = new Builder();
    MAKERS[def.id](b);
    return b.finish(def);
  });
  return _models;
}

// ---------------------------------------------------------------------------------------------
// tile assembly

const CELLS = TILE / HCELL; // 32 canopy cells per tile side
const INFILL_PER_CELL = 2;
const INFILL_MIN_CANOPY_M = 6;
const CANOPY_UNIT = 0.25;
const SEA_SKIP_Y = 0.15; // trees whose ground is at / below sea level stand in carved water
const CONIFER_ONLY_ABOVE_M = 220;

function hash3(i, j, salt) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(salt, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const _occ = new Uint8Array(CELLS * CELLS);
const _bins = new Uint32Array(257);

/**
 * opts = {
 *   tx, tz            tile indices (world grid of 512 m tiles), originX/originZ = the tile's min corner (world m)
 *   data              decoded block (formats/trees.js) or null, with start/end = record range of this tile
 *   dataOffsetX/Z     block min corner minus tile min corner (m): record x + offset = tile-local x
 *   canopy, landclass Uint8Array HN*HN or null (data/terrain)
 *   heightAt(x, z)    ground elevation callback (world metres)
 * }
 * Tile = { count, x, z (Float32, tile-local m), y (ground), h, r (m), model, type, seed, cull (u8, LOD.CULL_UNIT m),
 *          flags (FLAG_*), dataCount, infillCount, skippedWater, minY, maxY }  sorted by cull descending.
 */
export function assembleTile(opts) {
  const { tx, tz, originX, originZ, data, canopy, landclass, heightAt } = opts;
  const start = data ? opts.start : 0;
  const end = data ? opts.end : 0;
  const nData = end - start;
  const ci0 = tx * CELLS;
  const cj0 = tz * CELLS;
  const inWorld = ci0 >= 0 && cj0 >= 0 && ci0 + CELLS <= HN && cj0 + CELLS <= HN;
  const useCanopy = canopy && inWorld;

  // which canopy cells already hold stored trees
  _occ.fill(0);
  for (let i = start; i < end; i++) {
    const cx = Math.min(CELLS - 1, Math.max(0, ((data.x[i] + opts.dataOffsetX) / HCELL) | 0));
    const cz = Math.min(CELLS - 1, Math.max(0, ((data.z[i] + opts.dataOffsetZ) / HCELL) | 0));
    if (_occ[cz * CELLS + cx] < 255) _occ[cz * CELLS + cx]++;
  }
  let nInfill = 0;
  if (useCanopy) {
    for (let j = 0; j < CELLS; j++) {
      const row = (cj0 + j) * HN + ci0;
      for (let i = 0; i < CELLS; i++) {
        if (canopy[row + i] * CANOPY_UNIT >= INFILL_MIN_CANOPY_M && !_occ[j * CELLS + i]) nInfill += INFILL_PER_CELL;
      }
    }
  }
  const cap = nData + nInfill;
  const X = new Float32Array(cap), Z = new Float32Array(cap), Y = new Float32Array(cap);
  const H = new Float32Array(cap), R = new Float32Array(cap);
  const model = new Uint8Array(cap), type = new Uint8Array(cap), seed = new Uint8Array(cap);
  const cull = new Uint8Array(cap), flags = new Uint8Array(cap), rank = new Uint8Array(cap);
  let n = 0;
  let skippedWater = 0;
  let hullCount = 0;

  const push = (x, z, h, r, t, s, fl, rk) => {
    const y = heightAt(originX + x, originZ + z);
    if (y < SEA_SKIP_Y) return false;
    if (landclass && inWorld) {
      const lc = landclass[(cj0 + Math.min(CELLS - 1, (z / HCELL) | 0)) * HN + ci0 + Math.min(CELLS - 1, (x / HCELL) | 0)];
      if (lc === 2) return false;
    }
    X[n] = x; Z[n] = z; Y[n] = y; H[n] = h; R[n] = r;
    type[n] = t; seed[n] = s; model[n] = modelFor(t, s); flags[n] = fl; rank[n] = rk;
    if (fl & FLAG_HULL) hullCount++;
    n++;
    return true;
  };

  for (let i = start; i < end; i++) {
    const x = Math.min(TILE - 0.01, Math.max(0, data.x[i] + opts.dataOffsetX));
    const z = Math.min(TILE - 0.01, Math.max(0, data.z[i] + opts.dataOffsetZ));
    let fl = 0;
    if (useCanopy && canopy[(cj0 + ((z / HCELL) | 0)) * HN + ci0 + ((x / HCELL) | 0)]) fl = FLAG_HULL;
    const t = data.type[i] > 5 ? 1 : data.type[i];
    // rank: stable per tree; hull trees thin out with distance in rank order
    const rk = (Math.imul(data.seed[i] + 1, 197) + Math.imul(i - start, 59)) & 255;
    if (!push(x, z, data.height[i], data.radius[i], t, data.seed[i], fl, rk)) skippedWater++;
  }
  const dataCount = n;

  if (useCanopy && nInfill) {
    for (let j = 0; j < CELLS; j++) {
      const gj = cj0 + j;
      for (let i = 0; i < CELLS; i++) {
        const gi = ci0 + i;
        const mean = canopy[gj * HN + gi] * CANOPY_UNIT;
        if (mean < INFILL_MIN_CANOPY_M || _occ[j * CELLS + i]) continue;
        const lc = landclass ? landclass[gj * HN + gi] : 6;
        for (let s = 0; s < INFILL_PER_CELL; s++) {
          const salt = s * 16;
          const x = (i + (s + 0.12 + 0.76 * hash3(gi, gj, salt + 1)) / INFILL_PER_CELL) * HCELL;
          const z = (j + 0.08 + 0.84 * hash3(gi, gj, salt + 2)) * HCELL;
          let h = mean * (1.1 + 0.34 * hash3(gi, gj, salt + 3));
          const u = hash3(gi, gj, salt + 4);
          const sd = (hash3(gi, gj, salt + 5) * 256) | 0;
          let t = u < (lc === 6 ? 0.16 : 0.45) ? 1 : 0;
          let r;
          if (t === 1) {
            h = Math.min(h, 27);
            r = Math.min(8.5, 1.2 + 0.27 * h);
          } else {
            h = Math.min(h, 62);
            r = (1.2 + 0.11 * h) * 1.22;
          }
          push(x, z, h, r, t, sd, FLAG_HULL | FLAG_INFILL, (hash3(gi, gj, salt + 6) * 256) | 0);
        }
      }
    }
  }

  // high ground: conifers only (broadleaf infill / lowland typing does not apply on the mountains)
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (Y[i] > CONIFER_ONLY_ABOVE_M && type[i] === 1 && flags[i] & FLAG_INFILL) {
      type[i] = 0;
      model[i] = modelFor(0, seed[i]);
      R[i] = Math.min(R[i], (1.2 + 0.11 * H[i]) * 1.22);
    }
    if (Y[i] < minY) minY = Y[i];
    if (Y[i] + H[i] > maxY) maxY = Y[i] + H[i];
  }

  // LOD cull distances. Forest trees thin out by rank; if the tile is over the card cap the kept
  // share shrinks further (cards of the survivors are widened by the shader / below).
  const others = n - hullCount;
  const hullShare = hullCount > 0 ? Math.min(1, Math.max(0.15, (LOD.TILE_CAP - others) / hullCount)) : 1;
  const widen = hullShare < 1 ? Math.min(LOD.GROW_MAX, 1 / Math.sqrt(hullShare)) : 1;
  for (let i = 0; i < n; i++) {
    let c = Math.min(LOD.MID, Math.max(LOD.SIZE_MIN, H[i] * LOD.SIZE_K));
    if (flags[i] & FLAG_HULL) {
      const rk = (rank[i] + 0.5) / 256;
      if (rk >= hullShare) c = 0; // over the cap: never a card
      else {
        const q = rk / hullShare; // 0..1 among the kept
        if (q > LOD.KMIN) c = Math.min(c, LOD.D0 + ((1 - q) / (1 - LOD.KMIN)) * (LOD.D1 - LOD.D0));
      }
    }
    cull[i] = Math.min(255, Math.floor(c / LOD.CULL_UNIT));
  }

  // counting sort by cull, descending
  _bins.fill(0);
  for (let i = 0; i < n; i++) _bins[255 - cull[i]]++;
  let acc = 0;
  for (let b = 0; b < 256; b++) {
    const c = _bins[b];
    _bins[b] = acc;
    acc += c;
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[_bins[255 - cull[i]]++] = i;
  const take = (src, Ctor) => {
    const out = new Ctor(n);
    for (let i = 0; i < n; i++) out[i] = src[order[i]];
    return out;
  };
  const tile = {
    count: n,
    x: take(X, Float32Array), z: take(Z, Float32Array), y: take(Y, Float32Array),
    h: take(H, Float32Array), r: take(R, Float32Array),
    model: take(model, Uint8Array), type: take(type, Uint8Array), seed: take(seed, Uint8Array),
    cull: take(cull, Uint8Array), flags: take(flags, Uint8Array),
    widen, dataCount, infillCount: n - dataCount, skippedWater,
    minY: n ? minY : 0, maxY: n ? maxY : 0,
  };
  // number of trees that ever get a card (cull > 0) = prefix of the sorted arrays
  let cards = n;
  while (cards > 0 && tile.cull[cards - 1] === 0) cards--;
  tile.cardCount = cards;
  return tile;
}

/** Number of leading (sorted) trees whose cull distance exceeds `dist` metres (already divided by drawDistance). */
export function cardsWithin(tile, dist) {
  const q = Math.floor(dist / LOD.CULL_UNIT);
  let lo = 0, hi = tile.cardCount;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tile.cull[mid] > q) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Mid-range geometry of a tile: two crossed quads per tree, vertices shared by nothing.
 *   position  Float32 xyz   the tree's base (tile-local x/z, absolute y minus `sink`), same for its 8 vertices
 *   tree      Uint8 x4      height (0.25 m), card half-width (0.1 m, crown radius incl. cap widening), model, seed
 *   tree2     Uint8 x4      cull distance (LOD.CULL_UNIT m), forest flag (0 / 1), 0, 0
 *   corner    Int8 x4       normalised: lateral x, lateral z, u (0 / 1), v (0 / 1)
 *   index     Uint16        12 per tree, in cull order (so a draw range is a distance LOD)
 */
export function buildCardBatch(tile, sink = 0) {
  const n = Math.min(tile.cardCount, 8191);
  const position = new Float32Array(n * 24);
  const tree = new Uint8Array(n * 32);
  const tree2 = new Uint8Array(n * 32);
  const corner = new Int8Array(n * 32);
  const index = new Uint16Array(n * 12);
  for (let i = 0; i < n; i++) {
    const a = (tile.seed[i] / 256) * Math.PI + i * 0.37;
    const c = Math.cos(a), s = Math.sin(a);
    const forest = tile.flags[i] & FLAG_HULL ? 1 : 0;
    const hq = Math.min(255, Math.max(1, Math.round(tile.h[i] * 4)));
    const rq = Math.min(255, Math.max(1, Math.round(tile.r[i] * (forest ? tile.widen : 1) * 10)));
    for (let k = 0; k < 8; k++) {
      const v = i * 8 + k;
      const quad = k >> 2;
      const cornerId = k & 3; // 0 bottom-left, 1 bottom-right, 2 top-right, 3 top-left
      const side = cornerId === 1 || cornerId === 2 ? 1 : -1;
      const top = cornerId >= 2 ? 1 : 0;
      const dx = quad ? -s : c, dz = quad ? c : s;
      position[v * 3] = tile.x[i];
      position[v * 3 + 1] = tile.y[i] - sink;
      position[v * 3 + 2] = tile.z[i];
      tree[v * 4] = hq;
      tree[v * 4 + 1] = rq;
      tree[v * 4 + 2] = tile.model[i];
      tree[v * 4 + 3] = tile.seed[i];
      tree2[v * 4] = tile.cull[i];
      tree2[v * 4 + 1] = forest;
      corner[v * 4] = Math.round(side * dx * 127);
      corner[v * 4 + 1] = Math.round(side * dz * 127);
      corner[v * 4 + 2] = side > 0 ? 127 : 0;
      corner[v * 4 + 3] = top ? 127 : 0;
    }
    const o = i * 12, b = i * 8;
    index[o] = b; index[o + 1] = b + 1; index[o + 2] = b + 2;
    index[o + 3] = b; index[o + 4] = b + 2; index[o + 5] = b + 3;
    index[o + 6] = b + 4; index[o + 7] = b + 5; index[o + 8] = b + 6;
    index[o + 9] = b + 4; index[o + 10] = b + 6; index[o + 11] = b + 7;
  }
  return { position, tree, tree2, corner, index, count: n, minY: tile.minY, maxY: tile.maxY };
}
