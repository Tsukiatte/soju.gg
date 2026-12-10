// Terrain export: heightmaps, colour maps stitched from the basemap pyramid, land-class material maps
// and 512 m terrain mesh tiles. Pure ES module (browser + Node); image decoding goes through `io`.
//
// Public surface:
//   decodeHeights(arrayBuffer) -> Uint16Array(4097 * 4097)        heightMetres(v) = v * 0.05 - 200
//   sampleHeight(heights, x, z) -> metres (bilinear, clamped to the world)
//   resampleHeights(heights, region, W, H) -> { metres: Float32Array(W*H), min, max }   pixel centres
//   quantizeHeights(metres, lo, hi, bits) -> Uint16Array | Uint8Array
//   cropRawHeights(heights, region) -> { data: Uint16Array, width, height, bounds }      native 16 m samples
//   pickBasemapLevel(index, metresPerPixel) -> level
//   await renderBasemap(io, index, box, W, H) -> Uint8Array RGB (row 0 = north)
//   cropLandclass(landclass, region, W, H) -> Uint8Array ids (nearest)
//   landclassToRGB(ids, palette) -> Uint8Array RGB
//   terrainTilePrimitive(heights, tx, tz, stepM) -> { prim (local to the tile's north-west corner at y = 0), tile box }
import { HALF, HCELL, HN, HEIGHT_SCALE, HEIGHT_OFFSET, TILE, WORLD } from '../core/config.js';

const HS = HN + 1;

export const heightMetres = (v) => v * HEIGHT_SCALE + HEIGHT_OFFSET;

export function decodeHeights(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.byteLength < HS * HS * 2) throw new Error(`height.bin: expected ${HS * HS * 2} bytes, got ${u8.byteLength}`);
  // copy when the buffer is not 2-byte aligned (Node Buffers from a pool)
  if (u8.byteOffset % 2 === 0) return new Uint16Array(u8.buffer, u8.byteOffset, HS * HS);
  return new Uint16Array(u8.slice(0, HS * HS * 2).buffer);
}

export function sampleHeight(heights, x, z) {
  let fx = (x + HALF) / HCELL, fz = (z + HALF) / HCELL;
  fx = fx < 0 ? 0 : fx > HN ? HN : fx;
  fz = fz < 0 ? 0 : fz > HN ? HN : fz;
  let i = Math.floor(fx), j = Math.floor(fz);
  if (i >= HN) i = HN - 1;
  if (j >= HN) j = HN - 1;
  const tx = fx - i, tz = fz - j;
  const o = j * HS + i;
  const a = heights[o], b = heights[o + 1], c = heights[o + HS], d = heights[o + HS + 1];
  return (a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz) * HEIGHT_SCALE + HEIGHT_OFFSET;
}

export function resampleHeights(heights, region, W, H) {
  const metres = new Float32Array(W * H);
  const sx = (region.maxX - region.minX) / W, sz = (region.maxZ - region.minZ) / H;
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < H; j++) {
    const z = region.minZ + (j + 0.5) * sz;
    for (let i = 0; i < W; i++) {
      const h = sampleHeight(heights, region.minX + (i + 0.5) * sx, z);
      metres[j * W + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { metres, min, max };
}

export function quantizeHeights(metres, lo, hi, bits = 16) {
  const top = bits === 16 ? 65535 : 255;
  const out = bits === 16 ? new Uint16Array(metres.length) : new Uint8Array(metres.length);
  const k = hi > lo ? top / (hi - lo) : 0;
  for (let i = 0; i < metres.length; i++) {
    const v = Math.round((metres[i] - lo) * k);
    out[i] = v < 0 ? 0 : v > top ? top : v;
  }
  return out;
}

/** The stored uint16 samples covering the region (no resampling): exact, metres = v * 0.05 - 200. */
export function cropRawHeights(heights, region) {
  const i0 = Math.max(0, Math.floor((region.minX + HALF) / HCELL)), i1 = Math.min(HN, Math.ceil((region.maxX + HALF) / HCELL));
  const j0 = Math.max(0, Math.floor((region.minZ + HALF) / HCELL)), j1 = Math.min(HN, Math.ceil((region.maxZ + HALF) / HCELL));
  const width = i1 - i0 + 1, height = j1 - j0 + 1;
  const data = new Uint16Array(width * height);
  for (let j = 0; j < height; j++) data.set(heights.subarray((j0 + j) * HS + i0, (j0 + j) * HS + i0 + width), j * width);
  return { data, width, height, bounds: { minX: -HALF + i0 * HCELL, minZ: -HALF + j0 * HCELL, maxX: -HALF + i1 * HCELL, maxZ: -HALF + j1 * HCELL } };
}

// ---------------------------------------------------------------------------------------- basemap
export function pickBasemapLevel(index, metresPerPixel) {
  const tile = index.tileSize || 512;
  const maxLevel = index.maxLevel ?? 6;
  let level = Math.ceil(Math.log2(WORLD / tile / Math.max(metresPerPixel, 1e-3)));
  if (!Number.isFinite(level)) level = maxLevel;
  return Math.max(0, Math.min(maxLevel, level));
}

function hexRGB(hex) {
  const v = parseInt(String(hex || '#21445a').replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * Sample the basemap pyramid over `box` into a W x H RGB image (pixel centres, nearest texel of the
 * finest listed level that is not finer than needed). Missing tiles walk up the pyramid as
 * docs/contracts/pipe-basemap.md prescribes.
 */
export async function renderBasemap(io, index, box, W, H, onProgress) {
  const out = new Uint8Array(W * H * 3);
  const mpp = Math.min((box.maxX - box.minX) / W, (box.maxZ - box.minZ) / H);
  const level = pickBasemapLevel(index, mpp);
  const T = index.tileSize || 512;
  const listed = {};
  for (const [l, keys] of Object.entries(index.tiles || {})) listed[l] = new Set(keys);
  const voidRGB = hexRGB(index.voidColor);
  const resolve = (L, x, y) => {
    for (let l = L; l >= 0; l--, x >>= 1, y >>= 1) if (listed[l]?.has(x + '_' + y)) return { l, x, y };
    return null;
  };
  const S = WORLD / (1 << level);
  const tx0 = Math.max(0, Math.floor((box.minX + HALF) / S)), tx1 = Math.min((1 << level) - 1, Math.floor((box.maxX + HALF - 1e-6) / S));
  const ty0 = Math.max(0, Math.floor((box.minZ + HALF) / S)), ty1 = Math.min((1 << level) - 1, Math.floor((box.maxZ + HALF - 1e-6) / S));
  // decode every source tile once
  const want = new Map();
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const r = resolve(level, tx, ty);
      if (r) want.set(`${r.l}/${r.x}_${r.y}`, r);
    }
  }
  const rels = [...want.keys()].map((k) => `map/${k}.webp`);
  if (io.prefetchImages) await io.prefetchImages(rels);
  const sx = (box.maxX - box.minX) / W, sz = (box.maxZ - box.minZ) / H;
  let done = 0;
  const total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const r = resolve(level, tx, ty);
      const img = r ? await io.decodeImage(`map/${r.l}/${r.x}_${r.y}.webp`) : null;
      const comps = img ? Math.round((img.rgba || img.data).length / (img.width * img.height)) : 0;
      const px = img ? img.rgba || img.data : null;
      const tMinX = -HALF + tx * S, tMinZ = -HALF + ty * S;
      // output pixel range whose centres fall into this tile
      const i0 = Math.max(0, Math.ceil((tMinX - box.minX) / sx - 0.5)), i1 = Math.min(W, Math.ceil((tMinX + S - box.minX) / sx - 0.5));
      const j0 = Math.max(0, Math.ceil((tMinZ - box.minZ) / sz - 0.5)), j1 = Math.min(H, Math.ceil((tMinZ + S - box.minZ) / sz - 0.5));
      const SR = r ? WORLD / (1 << r.l) : S; // size of the source tile actually used
      const rMinX = r ? -HALF + r.x * SR : tMinX, rMinZ = r ? -HALF + r.y * SR : tMinZ;
      for (let j = j0; j < j1; j++) {
        const z = box.minZ + (j + 0.5) * sz;
        const v = img ? Math.min(img.height - 1, Math.max(0, Math.floor(((z - rMinZ) / SR) * img.height))) : 0;
        for (let i = i0; i < i1; i++) {
          const o = (j * W + i) * 3;
          if (!img) {
            out[o] = voidRGB[0];
            out[o + 1] = voidRGB[1];
            out[o + 2] = voidRGB[2];
            continue;
          }
          const x = box.minX + (i + 0.5) * sx;
          const u = Math.min(img.width - 1, Math.max(0, Math.floor(((x - rMinX) / SR) * img.width)));
          const s = (v * img.width + u) * comps;
          out[o] = px[s];
          out[o + 1] = px[s + 1];
          out[o + 2] = px[s + 2];
        }
      }
      if (onProgress) onProgress(++done / total);
    }
  }
  // anything outside the world square
  if (box.minX < -HALF || box.maxX > HALF || box.minZ < -HALF || box.maxZ > HALF) {
    for (let j = 0; j < H; j++) {
      const z = box.minZ + (j + 0.5) * sz;
      for (let i = 0; i < W; i++) {
        const x = box.minX + (i + 0.5) * sx;
        if (x >= -HALF && x < HALF && z >= -HALF && z < HALF) continue;
        out.set(voidRGB, (j * W + i) * 3);
      }
    }
  }
  return { rgb: out, level, T };
}

// -------------------------------------------------------------------------------------- landclass
export function cropLandclass(landclass, region, W, H) {
  const out = new Uint8Array(W * H);
  if (!landclass) return out;
  const sx = (region.maxX - region.minX) / W, sz = (region.maxZ - region.minZ) / H;
  for (let j = 0; j < H; j++) {
    const cj = Math.min(HN - 1, Math.max(0, Math.floor((region.minZ + (j + 0.5) * sz + HALF) / HCELL)));
    for (let i = 0; i < W; i++) {
      const ci = Math.min(HN - 1, Math.max(0, Math.floor((region.minX + (i + 0.5) * sx + HALF) / HCELL)));
      out[j * W + i] = landclass[cj * HN + ci];
    }
  }
  return out;
}

export function landclassToRGB(ids, paletteOf) {
  const out = new Uint8Array(ids.length * 3);
  for (let i = 0; i < ids.length; i++) {
    const c = paletteOf(ids[i]);
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  return out;
}

// ------------------------------------------------------------------------------------- mesh tiles
/**
 * One 512 m terrain tile as an indexed grid (step metres between vertices, a divisor of 512 and a
 * multiple of 16). Positions are relative to the tile's north-west corner (x east, z south, y absolute
 * metres). UV (0,0) = north-west corner, matching a north-up texture of the tile. Cells are split along
 * the NW-SE diagonal exactly like the game's terrain mesh.
 */
export function terrainTilePrimitive(heights, tx, tz, step = 16) {
  const n = Math.round(TILE / step);
  const side = n + 1;
  const x0 = -HALF + tx * TILE, z0 = -HALF + tz * TILE;
  const position = new Float32Array(side * side * 3);
  const normal = new Float32Array(side * side * 3);
  const uv = new Float32Array(side * side * 2);
  const hAt = (x, z) => sampleHeight(heights, x, z);
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const k = j * side + i;
      const x = x0 + i * step, z = z0 + j * step;
      position[k * 3] = i * step;
      position[k * 3 + 1] = hAt(x, z);
      position[k * 3 + 2] = j * step;
      const dx = hAt(x + HCELL, z) - hAt(x - HCELL, z), dz = hAt(x, z + HCELL) - hAt(x, z - HCELL);
      const nx = -dx, ny = 2 * HCELL, nz = -dz;
      const l = Math.hypot(nx, ny, nz);
      normal[k * 3] = nx / l;
      normal[k * 3 + 1] = ny / l;
      normal[k * 3 + 2] = nz / l;
      uv[k * 2] = i / n;
      uv[k * 2 + 1] = j / n;
    }
  }
  const index = new Uint32Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * side + i, b = a + 1, c = a + side, d = c + 1;
      // counter-clockwise seen from above (+y): a (NW), c (SW), d (SE) and a, d, b (NE)
      index[o++] = a; index[o++] = c; index[o++] = d;
      index[o++] = a; index[o++] = d; index[o++] = b;
    }
  }
  return { prim: { position, normal, uv, index }, box: { minX: x0, minZ: z0, maxX: x0 + TILE, maxZ: z0 + TILE } };
}
