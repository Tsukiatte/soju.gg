// Terrain chunk mesher + LOD pyramid (pure ES module: typed arrays in/out, no three, no DOM).
// Used by src/world/terrain.js on the page and reusable from workers / Node export tools.
//
// The world heightmap (uint16, 4097 x 4097 samples, 16 m apart) is drawn as a quadtree of chunks.
// A chunk at level L (0 = whole world ... 7 = 512 m leaf) is a GRID x GRID cell grid taking every
// (1 << (7 - L))-th height sample, so a leaf is the native 16 m grid. Every cell is split along the
// diagonal from its north-west (i, j) to its south-east (i+1, j+1) corner, at every level; heightAtGrid()
// evaluates exactly those triangles so physics touches what the finest mesh draws.
//
// Public surface:
//   GRID, VSIDE, MAX_LEVEL, VERT_COUNT, MAIN_VERTS
//   heightAtGrid(heights, x, z)                 metres, clamped to the world
//   buildIndexVariants()                        -> Uint16Array[16]; entry m draws the quadrants in bit mask m
//                                                  (bit = cz*2 + cx, cx 0 west/1 east, cz 0 north/1 south)
//                                                  plus skirts along every edge not shared with a drawn quadrant
//   buildTerrainChunk(src, level, ix, iz)       -> { position, normal, color, w0, w1, misc, minY, maxY, skirt }
//        src = { heights: Uint16Array, landclass: Uint8Array | null, canopy: Uint8Array | null }
//        position  Float32Array xyz, metres, x/z local to the chunk's north-west corner, y absolute
//        normal    Int8Array xyz (normalised, world space)
//        color     Uint8Array rgba: sRGB fallback ground colour, a = how much it overrides the basemap
//        w0, w1    Uint8Array x4: detail weights (grass, forest, farm, sand | rock, snow, concrete, gravel)
//        misc      Uint8Array x4: lake amount, sea-shore amount, canopy height (0.25 m units), 0
//   pyramidSteps(heights)                       generator; returns levels[L] = { n, min, max, E } where
//        min/max = true height range of the node and E = upper bound of the vertical error (m) made
//        when the node is drawn by its PARENT's mesh instead of full detail
//   synthLandclass(heights, out, row0, row1)    rough land classes from heights (used when landclass.bin is missing)
import { HALF, HCELL, HN, HEIGHT_SCALE, HEIGHT_OFFSET } from '../../core/config.js';
import { LC_PALETTE, LC_DETAIL, LC_NATURAL, ROCK_RGB, SNOW_RGB } from '../textures/ground.js';

export const GRID = 32; // cells per chunk side
export const VSIDE = GRID + 1;
export const MAX_LEVEL = 7; // 65536 m / 2^7 = 512 m leaf
export const MAIN_VERTS = VSIDE * VSIDE;
export const VERT_COUNT = MAIN_VERTS + 6 * VSIDE; // + 4 border skirts + 2 centre-line skirts

const HS = HN + 1;
const HALF_GRID = GRID / 2;
const SK_N = MAIN_VERTS;
const SK_S = SK_N + VSIDE;
const SK_W = SK_S + VSIDE;
const SK_E = SK_W + VSIDE;
const SK_MH = SK_E + VSIDE; // middle row (j = GRID/2)
const SK_MV = SK_MH + VSIDE; // middle column (i = GRID/2)

// skirt depth = cell size * factor, clamped (must exceed the height error of coarser neighbours)
const SKIRT_FACTOR = 2.5;
const SKIRT_MIN = 12;
const SKIRT_MAX = 600;

// procedural alpine bands (metres above sea level)
const ROCK_LO = 880;
const ROCK_HI = 1120;
const SNOW_LO = 1060;
const SNOW_HI = 1290;
const ALPINE_NOISE = 90;
/** Largest canopy height (m) the misc.z channel can hold; the renderer adds it to its bounds. */
export const CANOPY_MAX_M = 63.75;

/** Terrain height in metres at world (x, z): the triangles of the finest mesh, clamped to the world. */
export function heightAtGrid(heights, x, z) {
  let fx = (x + HALF) / HCELL;
  let fz = (z + HALF) / HCELL;
  if (!(fx > 0)) fx = 0;
  else if (fx > HN) fx = HN;
  if (!(fz > 0)) fz = 0;
  else if (fz > HN) fz = HN;
  let i = fx | 0;
  let j = fz | 0;
  if (i >= HN) i = HN - 1;
  if (j >= HN) j = HN - 1;
  fx -= i;
  fz -= j;
  const k = j * HS + i;
  const h00 = heights[k];
  const h11 = heights[k + HS + 1];
  let h;
  if (fx >= fz) {
    const h10 = heights[k + 1];
    h = h00 + (h10 - h00) * fx + (h11 - h10) * fz;
  } else {
    const h01 = heights[k + HS];
    h = h00 + (h01 - h00) * fz + (h11 - h01) * fx;
  }
  return h * HEIGHT_SCALE + HEIGHT_OFFSET;
}

export function buildIndexVariants() {
  const out = [];
  for (let mask = 0; mask < 16; mask++) {
    const idx = [];
    for (let q = 0; q < 4; q++) {
      if (!(mask & (1 << q))) continue;
      const cx = q & 1;
      const cz = q >> 1;
      const i0 = cx * HALF_GRID;
      const j0 = cz * HALF_GRID;
      const i1 = i0 + HALF_GRID;
      const j1 = j0 + HALF_GRID;
      for (let j = j0; j < j1; j++) {
        for (let i = i0; i < i1; i++) {
          const a = j * VSIDE + i;
          const b = a + VSIDE;
          idx.push(a, b, b + 1, a, b + 1, a + 1);
        }
      }
      // north edge (faces -z)
      if (!(cz === 1 && mask & (1 << cx))) {
        const sk = cz === 0 ? SK_N : SK_MH;
        for (let i = i0; i < i1; i++) {
          const t0 = j0 * VSIDE + i;
          idx.push(t0, t0 + 1, sk + i, t0 + 1, sk + i + 1, sk + i);
        }
      }
      // south edge (faces +z)
      if (!(cz === 0 && mask & (1 << (2 + cx)))) {
        const sk = cz === 1 ? SK_S : SK_MH;
        for (let i = i0; i < i1; i++) {
          const t0 = j1 * VSIDE + i;
          idx.push(t0, sk + i, t0 + 1, t0 + 1, sk + i, sk + i + 1);
        }
      }
      // west edge (faces -x)
      if (!(cx === 1 && mask & (1 << (cz * 2)))) {
        const sk = cx === 0 ? SK_W : SK_MV;
        for (let j = j0; j < j1; j++) {
          const t0 = j * VSIDE + i0;
          idx.push(t0, sk + j, t0 + VSIDE, t0 + VSIDE, sk + j, sk + j + 1);
        }
      }
      // east edge (faces +x)
      if (!(cx === 0 && mask & (1 << (cz * 2 + 1)))) {
        const sk = cx === 1 ? SK_E : SK_MV;
        for (let j = j0; j < j1; j++) {
          const t0 = j * VSIDE + i1;
          idx.push(t0, t0 + VSIDE, sk + j, t0 + VSIDE, sk + j + 1, sk + j);
        }
      }
    }
    out.push(new Uint16Array(idx));
  }
  return out;
}

function hash01(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth01 = (a, b, x) => {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
};

// per-class row: r, g, b (sRGB), lake, sea, natural, 8 detail weights
const ROW = 14;
const CLASS_ROWS = new Float32Array(16 * ROW);
for (let lc = 0; lc < 16; lc++) {
  const o = lc * ROW;
  CLASS_ROWS[o] = LC_PALETTE[lc * 3];
  CLASS_ROWS[o + 1] = LC_PALETTE[lc * 3 + 1];
  CLASS_ROWS[o + 2] = LC_PALETTE[lc * 3 + 2];
  CLASS_ROWS[o + 3] = lc === 2 ? 1 : 0;
  CLASS_ROWS[o + 4] = lc === 1 ? 1 : 0;
  CLASS_ROWS[o + 5] = LC_NATURAL[lc];
  for (let c = 0; c < 8; c++) CLASS_ROWS[o + 6 + c] = LC_DETAIL[lc * 8 + c];
}
const _mix = new Float32Array(ROW); // blended row for vertices where the four cells differ

function copyVertex(d, from, to, drop) {
  const p = d.position;
  p[to * 3] = p[from * 3];
  p[to * 3 + 1] = p[from * 3 + 1] - drop;
  p[to * 3 + 2] = p[from * 3 + 2];
  const n = d.normal;
  n[to * 3] = n[from * 3];
  n[to * 3 + 1] = n[from * 3 + 1];
  n[to * 3 + 2] = n[from * 3 + 2];
  const f = from * 4;
  const t = to * 4;
  for (let c = 0; c < 4; c++) {
    d.color[t + c] = d.color[f + c];
    d.w0[t + c] = d.w0[f + c];
    d.w1[t + c] = d.w1[f + c];
    d.misc[t + c] = d.misc[f + c];
  }
}

export function buildTerrainChunk(src, level, ix, iz) {
  const heights = src.heights;
  const landclass = src.landclass;
  const s = 1 << (MAX_LEVEL - level);
  const cell = HCELL * s;
  const canopy = src.canopy;
  const bi = ix * GRID * s;
  const bj = iz * GRID * s;
  const position = new Float32Array(VERT_COUNT * 3);
  const normal = new Int8Array(VERT_COUNT * 3);
  const color = new Uint8Array(VERT_COUNT * 4);
  const w0 = new Uint8Array(VERT_COUNT * 4);
  const w1 = new Uint8Array(VERT_COUNT * 4);
  const misc = new Uint8Array(VERT_COUNT * 4);
  const skirt = Math.min(SKIRT_MAX, Math.max(SKIRT_MIN, cell * SKIRT_FACTOR));
  let minY = Infinity;
  let maxY = -Infinity;

  let v = 0;
  for (let j = 0; j <= GRID; j++) {
    const sj = bj + j * s;
    const rowU = (sj - s < 0 ? 0 : sj - s) * HS;
    const rowD = (sj + s > HN ? HN : sj + s) * HS;
    const invLz = HEIGHT_SCALE / ((rowD - rowU) / HS * HCELL);
    const row = sj * HS;
    const crow0 = (sj > 0 ? sj - 1 : 0) * HN;
    const crow1 = (sj < HN ? sj : HN - 1) * HN;
    for (let i = 0; i <= GRID; i++, v++) {
      const si = bi + i * s;
      const siL = si - s < 0 ? 0 : si - s;
      const siR = si + s > HN ? HN : si + s;
      const h = heights[row + si] * HEIGHT_SCALE + HEIGHT_OFFSET;

      // smooth normal: central differences at this chunk's own spacing (world samples => no seams)
      let nx = ((heights[row + siL] - heights[row + siR]) * HEIGHT_SCALE) / ((siR - siL) * HCELL);
      let nz = (heights[rowU + si] - heights[rowD + si]) * invLz;
      const ny = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      nx *= ny;
      nz *= ny;

      // land classes of the four cells around the sample
      const ci0 = si > 0 ? si - 1 : 0;
      const ci1 = si < HN ? si : HN - 1;
      let T = CLASS_ROWS;
      let o = 5 * ROW; // grass when there is no land-class data
      if (landclass) {
        const a0 = landclass[crow0 + ci0] & 15;
        const a1 = landclass[crow0 + ci1] & 15;
        const a2 = landclass[crow1 + ci0] & 15;
        const a3 = landclass[crow1 + ci1] & 15;
        if (a0 === a1 && a0 === a2 && a0 === a3) {
          o = a0 * ROW;
        } else {
          const o0 = a0 * ROW;
          const o1 = a1 * ROW;
          const o2 = a2 * ROW;
          const o3 = a3 * ROW;
          for (let c = 0; c < ROW; c++) {
            _mix[c] = (CLASS_ROWS[o0 + c] + CLASS_ROWS[o1 + c] + CLASS_ROWS[o2 + c] + CLASS_ROWS[o3 + c]) * 0.25;
          }
          T = _mix;
          o = 0;
        }
      }

      // mean canopy height: the shader raises a "forest hull" by it in the distance (never the physics ground)
      const hull = canopy
        ? (canopy[crow0 + ci0] + canopy[crow0 + ci1] + canopy[crow1 + ci0] + canopy[crow1 + ci1]) * 0.25
        : 0;

      // procedural alpine bands on natural ground: forest -> rock -> snow with altitude, rock on cliffs
      let rock = 0;
      let snow = 0;
      const nat = T[o + 5];
      if (nat > 0 && h > 300) {
        const n = (hash01(si >> 2, sj >> 2) * 0.6 + hash01(si, sj) * 0.4 - 0.5) * 2 * ALPINE_NOISE;
        const steep = smooth01(0.14, 0.34, 1 - ny) * smooth01(350, 750, h);
        snow = smooth01(SNOW_LO, SNOW_HI, h + n) * (1 - 0.65 * steep) * nat;
        rock = Math.max(smooth01(ROCK_LO, ROCK_HI, h + n) * 0.75, steep) * nat * (1 - snow);
      }
      const keep = 1 - rock - snow;

      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
      const p = v * 3;
      position[p] = i * cell;
      position[p + 1] = h;
      position[p + 2] = j * cell;
      normal[p] = nx * 127;
      normal[p + 1] = ny * 127;
      normal[p + 2] = nz * 127;
      const c4 = v * 4;
      color[c4] = T[o] * keep + ROCK_RGB[0] * rock + SNOW_RGB[0] * snow;
      color[c4 + 1] = T[o + 1] * keep + ROCK_RGB[1] * rock + SNOW_RGB[1] * snow;
      color[c4 + 2] = T[o + 2] * keep + ROCK_RGB[2] * rock + SNOW_RGB[2] * snow;
      color[c4 + 3] = (rock + snow) * 255;
      const k255 = keep * 255;
      w0[c4] = T[o + 6] * k255;
      w0[c4 + 1] = T[o + 7] * k255;
      w0[c4 + 2] = T[o + 8] * k255;
      w0[c4 + 3] = T[o + 9] * k255;
      w1[c4] = T[o + 10] * k255 + rock * 255;
      w1[c4 + 1] = T[o + 11] * k255 + snow * 255;
      w1[c4 + 2] = T[o + 12] * k255;
      w1[c4 + 3] = T[o + 13] * k255;
      misc[c4] = T[o + 3] * 255;
      misc[c4 + 1] = T[o + 4] * 255;
      misc[c4 + 2] = hull;
    }
  }

  // skirts: copies of edge / centre-line vertices pushed down
  const d = { position, normal, color, w0, w1, misc, minY, maxY, skirt };
  for (let t = 0; t <= GRID; t++) {
    copyVertex(d, t, SK_N + t, skirt);
    copyVertex(d, GRID * VSIDE + t, SK_S + t, skirt);
    copyVertex(d, t * VSIDE, SK_W + t, skirt);
    copyVertex(d, t * VSIDE + GRID, SK_E + t, skirt);
    copyVertex(d, HALF_GRID * VSIDE + t, SK_MH + t, skirt);
    copyVertex(d, t * VSIDE + HALF_GRID, SK_MV + t, skirt);
  }
  return d;
}

/**
 * LOD pyramid as a generator so the caller can spread the ~25 M sample visits over several frames:
 *   const it = pyramidSteps(heights); let r; while (!(r = it.next()).done) await nextFrame(); levels = r.value;
 */
export function* pyramidSteps(heights) {
  const levels = [];
  for (let L = 0; L <= MAX_LEVEL; L++) {
    const n = 1 << L;
    levels.push({ n, min: new Float32Array(n * n), max: new Float32Array(n * n), E: new Float32Array(n * n) });
  }
  // per level: deviation of the level's own vertices from the parent's (twice as coarse) triangles
  for (let L = MAX_LEVEL; L >= 1; L--) {
    const P = levels[L];
    const n = P.n;
    const s = 1 << (MAX_LEVEL - L);
    const span = GRID * s;
    const sRow = s * HS;
    const leaf = L === MAX_LEVEL;
    for (let tz = 0; tz < n; tz++) {
      for (let tx = 0; tx < n; tx++) {
        const bi = tx * span;
        const bj = tz * span;
        let mn = 65535;
        let mx = 0;
        let e = 0;
        for (let j = 0; j <= GRID; j++) {
          const row = (bj + j * s) * HS + bi;
          const jo = j & 1;
          for (let i = 0; i <= GRID; i++) {
            const k = row + i * s;
            const hv = heights[k];
            if (leaf) {
              if (hv < mn) mn = hv;
              if (hv > mx) mx = hv;
            }
            const io = i & 1;
            if (io | jo) {
              let p;
              if (!jo) p = heights[k - s] + heights[k + s];
              else if (!io) p = heights[k - sRow] + heights[k + sRow];
              else p = heights[k - sRow - s] + heights[k + sRow + s];
              const d = Math.abs(hv - p * 0.5);
              if (d > e) e = d;
            }
          }
        }
        const t = tz * n + tx;
        P.E[t] = e * HEIGHT_SCALE;
        if (leaf) {
          P.min[t] = mn * HEIGHT_SCALE + HEIGHT_OFFSET;
          P.max[t] = mx * HEIGHT_SCALE + HEIGHT_OFFSET;
        }
      }
      if ((tz & 3) === 3) yield;
    }
  }
  // min / max up the tree; E becomes cumulative: own deviation + worst error below
  for (let L = MAX_LEVEL - 1; L >= 0; L--) {
    const P = levels[L];
    const C = levels[L + 1];
    const n = P.n;
    for (let tz = 0; tz < n; tz++) {
      for (let tx = 0; tx < n; tx++) {
        const c = tz * 2 * C.n + tx * 2;
        const t = tz * n + tx;
        P.min[t] = Math.min(C.min[c], C.min[c + 1], C.min[c + C.n], C.min[c + C.n + 1]);
        P.max[t] = Math.max(C.max[c], C.max[c + 1], C.max[c + C.n], C.max[c + C.n + 1]);
        P.E[t] += Math.max(C.E[c], C.E[c + 1], C.E[c + C.n], C.E[c + C.n + 1]);
      }
    }
  }
  return levels;
}

/** Rough land classes from heights for rows [row0, row1): sea at/below sea level, forest on slopes, grass elsewhere. */
export function synthLandclass(heights, out, row0, row1) {
  for (let j = row0; j < row1; j++) {
    for (let i = 0; i < HN; i++) {
      const k = j * HS + i;
      const h = heights[k] * HEIGHT_SCALE + HEIGHT_OFFSET;
      const slope = Math.abs(heights[k + 1] - heights[k]) + Math.abs(heights[k + HS] - heights[k]);
      out[j * HN + i] = h < 0.3 ? 1 : h > 80 || slope * HEIGHT_SCALE > 2.5 ? 6 : 5;
    }
  }
}
