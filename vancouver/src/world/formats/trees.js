// VTRE decoder (docs/ARCHITECTURE.md 2.7). Pure ES module: no three, no DOM — used by the
// tree system, its worker-free tile builders, Node tools and the export tool alike.
//
// Public surface:
//   VTRE_MAGIC, VTRE_VERSION, HEADER_BYTES, RECORD_BYTES, TILES_PER_BLOCK
//   TREE_TYPE                      { CONIFER:0, BROADLEAF:1, STREET:2, CHERRY:3, SHRUB:4, POPLAR:5 }
//   TREE_TYPE_NAMES                ['conifer', 'broadleaf', 'street', 'cherry', 'shrub', 'poplar']
//   decodeTrees(arrayBuffer) -> {
//       version, bx, bz, count,
//       tileStart: Uint32Array(17)  records of tile t (= tz*4 + tx) are [tileStart[t], tileStart[t+1])
//       x, z:   Float32Array        metres from the block's min (north-west) corner, 0..2048
//       height: Float32Array        metres (0.25 m steps)
//       radius: Float32Array        crown radius in metres (0.1 m steps)
//       type, seed: Uint8Array }
//   encodeTrees(bx, bz, trees) -> Uint8Array   raw (not gzipped) VTRE bytes; trees = [{x, z, height, radius, type, seed}]
//       with x, z in metres from the block's min corner. Sorts by tile like the pipeline does.

export const VTRE_MAGIC = 0x45525456; // bytes 56 54 52 45 = 'VTRE', read as little-endian u32
export const VTRE_VERSION = 1;
export const TILES_PER_BLOCK = 16;
export const HEADER_BYTES = 8 + TILES_PER_BLOCK * 4;
export const RECORD_BYTES = 8;

const POS_UNIT = 1 / 32; // metres per x/z unit
const HEIGHT_UNIT = 0.25;
const RADIUS_UNIT = 0.1;
const TILE_SHIFT = 14; // 512 m * 32 units = 2^14

export const TREE_TYPE = Object.freeze({ CONIFER: 0, BROADLEAF: 1, STREET: 2, CHERRY: 3, SHRUB: 4, POPLAR: 5 });
export const TREE_TYPE_NAMES = Object.freeze(['conifer', 'broadleaf', 'street', 'cherry', 'shrub', 'poplar']);

export function decodeTrees(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < HEADER_BYTES || dv.getUint32(0, true) !== VTRE_MAGIC) throw new Error('VTRE: bad magic');
  const version = dv.getUint16(4, true);
  if (version !== VTRE_VERSION) throw new Error('VTRE: unsupported version ' + version);
  const tileStart = new Uint32Array(TILES_PER_BLOCK + 1);
  let count = 0;
  for (let t = 0; t < TILES_PER_BLOCK; t++) {
    tileStart[t] = count;
    count += dv.getUint32(8 + t * 4, true);
  }
  tileStart[TILES_PER_BLOCK] = count;
  if (HEADER_BYTES + count * RECORD_BYTES > dv.byteLength) throw new Error('VTRE: truncated records');
  const x = new Float32Array(count);
  const z = new Float32Array(count);
  const height = new Float32Array(count);
  const radius = new Float32Array(count);
  const type = new Uint8Array(count);
  const seed = new Uint8Array(count);
  let o = HEADER_BYTES;
  for (let i = 0; i < count; i++, o += RECORD_BYTES) {
    x[i] = dv.getUint16(o, true) * POS_UNIT;
    z[i] = dv.getUint16(o + 2, true) * POS_UNIT;
    height[i] = dv.getUint8(o + 4) * HEIGHT_UNIT;
    radius[i] = dv.getUint8(o + 5) * RADIUS_UNIT;
    type[i] = dv.getUint8(o + 6);
    seed[i] = dv.getUint8(o + 7);
  }
  return { version, bx: dv.getUint8(6), bz: dv.getUint8(7), count, tileStart, x, z, height, radius, type, seed };
}

export function encodeTrees(bx, bz, trees) {
  const recs = trees.map((t) => {
    const xq = Math.min(65535, Math.max(0, Math.floor(t.x / POS_UNIT)));
    const zq = Math.min(65535, Math.max(0, Math.floor(t.z / POS_UNIT)));
    return {
      xq, zq, tile: (zq >> TILE_SHIFT) * 4 + (xq >> TILE_SHIFT),
      h: Math.min(255, Math.max(1, Math.round(t.height / HEIGHT_UNIT))),
      r: Math.min(255, Math.max(1, Math.round(t.radius / RADIUS_UNIT))),
      type: t.type & 255, seed: t.seed & 255,
    };
  });
  recs.sort((a, b) => a.tile - b.tile || a.zq - b.zq || a.xq - b.xq);
  const out = new Uint8Array(HEADER_BYTES + recs.length * RECORD_BYTES);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, VTRE_MAGIC, true);
  dv.setUint16(4, VTRE_VERSION, true);
  dv.setUint8(6, bx);
  dv.setUint8(7, bz);
  const counts = new Uint32Array(TILES_PER_BLOCK);
  let o = HEADER_BYTES;
  for (const r of recs) {
    counts[r.tile]++;
    dv.setUint16(o, r.xq, true);
    dv.setUint16(o + 2, r.zq, true);
    dv.setUint8(o + 4, r.h);
    dv.setUint8(o + 5, r.r);
    dv.setUint8(o + 6, r.type);
    dv.setUint8(o + 7, r.seed);
    o += RECORD_BYTES;
  }
  for (let t = 0; t < TILES_PER_BLOCK; t++) dv.setUint32(8 + t * 4, counts[t], true);
  return out;
}
