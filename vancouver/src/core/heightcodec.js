// height.bin decoder (dependency-free: used by the terrain system, the exporter and Node tools).
//
// data/terrain/height.bin is a gzip stream of one of two layouts (meta.json `heightFormat`):
//   1 (raw)     uint16 LE [n * n], row-major (z rows, x columns), metres = v * 0.05 - 200
//   2 ('VHG2')  16-byte header: 'V' 'H' 'G' '2', uint32 n, uint32 predictor (1 = 2D gradient),
//               uint32 flags (1 = zigzag), then the low-byte plane [n * n] and the high-byte plane [n * n]
//               of the residuals. Residual r = zigzag16((v - left - up + upLeft) mod 65536), with
//               left / up / upLeft = 0 outside the grid; decoding is a 2D prefix sum mod 65536.
//               It gzips about 40 % smaller than the raw layout and decodes to bit-identical values.
// Public surface:
//   isPlanarHeights(buf)            true when buf (decompressed ArrayBuffer / Uint8Array) is layout 2
//   decodeHeights(buf, n)           -> Uint16Array(n * n) for either layout; throws on a size mismatch
//   decodeHeightsAsync(buf, n, yieldFn)  same, awaits yieldFn() every few hundred rows (keeps frames alive)

const MAGIC = [0x56, 0x48, 0x47, 0x32]; // 'VHG2'
const HEADER = 16;
const PRED_GRADIENT = 1;
const FLAG_ZIGZAG = 1;
const ROWS_PER_SLICE = 384;

function bytesOf(buf) {
  return buf instanceof Uint8Array ? buf : new Uint8Array(buf);
}

export function isPlanarHeights(buf) {
  const u8 = bytesOf(buf);
  return u8.length >= HEADER && u8[0] === MAGIC[0] && u8[1] === MAGIC[1] && u8[2] === MAGIC[2] && u8[3] === MAGIC[3];
}

function header(u8, n) {
  const dv = new DataView(u8.buffer, u8.byteOffset, HEADER);
  const hn = dv.getUint32(4, true);
  const pred = dv.getUint32(8, true);
  const flags = dv.getUint32(12, true);
  if (hn !== n) throw new Error(`height.bin: grid is ${hn}, expected ${n}`);
  if (pred !== PRED_GRADIENT || flags !== FLAG_ZIGZAG) throw new Error(`height.bin: unknown predictor ${pred} / flags ${flags}`);
  if (u8.length < HEADER + 2 * n * n) throw new Error(`height.bin: expected ${HEADER + 2 * n * n} bytes, got ${u8.length}`);
}

function decodeRows(u8, n, out, row0, row1) {
  const lo = HEADER;
  const hi = HEADER + n * n;
  for (let j = row0; j < row1; j++) {
    const k0 = j * n;
    let left = 0;
    let upLeft = 0;
    for (let i = 0; i < n; i++) {
      const k = k0 + i;
      const z = u8[lo + k] | (u8[hi + k] << 8);
      const r = (z >>> 1) ^ -(z & 1); // un-zigzag (signed)
      const up = j > 0 ? out[k - n] : 0;
      const v = (r + left + up - upLeft) & 0xffff;
      out[k] = v;
      left = v;
      upLeft = up;
    }
  }
}

function rawHeights(u8, n) {
  if (u8.length < n * n * 2) throw new Error(`height.bin: expected ${n * n * 2} bytes, got ${u8.length}`);
  if (u8.byteOffset % 2 === 0) return new Uint16Array(u8.buffer, u8.byteOffset, n * n);
  return new Uint16Array(u8.slice(0, n * n * 2).buffer);
}

export function decodeHeights(buf, n) {
  const u8 = bytesOf(buf);
  if (!isPlanarHeights(u8)) return rawHeights(u8, n);
  header(u8, n);
  const out = new Uint16Array(n * n);
  decodeRows(u8, n, out, 0, n);
  return out;
}

export async function decodeHeightsAsync(buf, n, yieldFn) {
  const u8 = bytesOf(buf);
  if (!isPlanarHeights(u8)) return rawHeights(u8, n);
  header(u8, n);
  const out = new Uint16Array(n * n);
  for (let row = 0; row < n; row += ROWS_PER_SLICE) {
    decodeRows(u8, n, out, row, Math.min(n, row + ROWS_PER_SLICE));
    if (yieldFn) await yieldFn();
  }
  return out;
}
