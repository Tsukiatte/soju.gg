// VBLD decoder (docs/ARCHITECTURE.md 2.3). Pure ES module: no three, no DOM — used by the
// building worker, the page and Node tools alike.
//
// Public surface:
//   VBLD_MAGIC, VBLD_VERSION (newest version this decoder reads; versions 1 and 2 are accepted)
//   readDirectory(arrayBuffer) -> { version, sections: [{ bx, bz, tileX, tileZ, count, offset, byteLength }] }
//       offset/byteLength delimit the building records of a section inside the buffer
//       (tileX = tileZ = 255 means "whole block").
//   decodeSection(arrayBuffer, offset, count, ox = 0, oz = 0, version) -> Building[]
//       Building = { height, minHeight (m), kind, roof, seed, levels, flags, group,
//                    material, wallStyle, roofMat, roofColor, rings: Float32Array[] }
//       version: 1 = 12-byte records, 2 = 16-byte records (ARCHITECTURE 2.3.1: material, wallStyle,
//       roofMat, roofColor follow the reserved field; all four are 0 in version 1 = legacy look).
//       When omitted it is read from the buffer's own VBLD header if there is one, else 1 — pass
//       it explicitly for buffers that hold only a slice of a file.
//       group = the record's u16 "reserved" field: part group id (docs/contracts/pipe-buildings.md).
//       0 = stand-alone; consecutive records sharing a non-zero id are parts of one real building.
//       ring = [x0, z0, x1, z1, ...] in metres relative to the section's block centre, plus (ox, oz).
//       rings[0] is the outer ring, the rest are holes (courtyards).
//   decodeBuildings(arrayBuffer) -> [{ ...section, buildings }]     convenience for tools / tests

export const VBLD_MAGIC = 0x444c4256; // bytes 56 42 4C 44 = 'VBLD', read as little-endian u32
export const VBLD_VERSION = 2;
const HEADER_BYTES = 8;
const SECTION_BYTES = 12;
const RECORD_BYTES = 12; // version 1; version 2 appends 4 material bytes
const RECORD_BYTES_V2 = 16;
const COORD_SCALE = 1 / 16;

export function readDirectory(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < HEADER_BYTES || dv.getUint32(0, true) !== VBLD_MAGIC) throw new Error('VBLD: bad magic');
  const version = dv.getUint16(4, true);
  if (version !== 1 && version !== 2) throw new Error('VBLD: unsupported version ' + version);
  const sectionCount = dv.getUint16(6, true);
  const sections = [];
  let o = HEADER_BYTES;
  for (let i = 0; i < sectionCount; i++) {
    if (o + SECTION_BYTES > dv.byteLength) throw new Error('VBLD: truncated section table');
    const count = dv.getUint32(o + 4, true);
    const byteLength = dv.getUint32(o + 8, true);
    const offset = o + SECTION_BYTES;
    if (offset + byteLength > dv.byteLength) throw new Error('VBLD: truncated section ' + i);
    sections.push({
      bx: dv.getUint8(o), bz: dv.getUint8(o + 1), tileX: dv.getUint8(o + 2), tileZ: dv.getUint8(o + 3),
      count, offset, byteLength,
    });
    o = offset + byteLength;
  }
  return { version, sections };
}

export function decodeSection(buf, offset, count, ox = 0, oz = 0, version = 0) {
  const dv = new DataView(buf);
  const end = dv.byteLength;
  if (!version) version = end >= HEADER_BYTES && dv.getUint32(0, true) === VBLD_MAGIC ? dv.getUint16(4, true) : 1;
  const v2 = version >= 2;
  const recBytes = v2 ? RECORD_BYTES_V2 : RECORD_BYTES;
  const out = new Array(count);
  let o = offset;
  for (let i = 0; i < count; i++) {
    if (o + recBytes > end) throw new Error('VBLD: truncated building record');
    const ringCount = dv.getUint8(o + 7);
    const b = {
      height: dv.getUint16(o, true) * 0.1,
      minHeight: dv.getUint16(o + 2, true) * 0.1,
      kind: dv.getUint8(o + 4),
      roof: dv.getUint8(o + 5),
      seed: dv.getUint8(o + 6),
      levels: dv.getUint8(o + 8),
      flags: dv.getUint8(o + 9),
      group: dv.getUint16(o + 10, true),
      material: v2 ? dv.getUint8(o + 12) : 0,
      wallStyle: v2 ? dv.getUint8(o + 13) : 0,
      roofMat: v2 ? dv.getUint8(o + 14) : 0,
      roofColor: v2 ? dv.getUint8(o + 15) : 0,
      rings: new Array(ringCount),
    };
    o += recBytes;
    for (let r = 0; r < ringCount; r++) {
      const n = dv.getUint16(o, true);
      o += 2;
      if (o + n * 4 > end) throw new Error('VBLD: truncated ring');
      const ring = new Float32Array(n * 2);
      for (let k = 0; k < n; k++, o += 4) {
        ring[k * 2] = dv.getInt16(o, true) * COORD_SCALE + ox;
        ring[k * 2 + 1] = dv.getInt16(o + 2, true) * COORD_SCALE + oz;
      }
      b.rings[r] = ring;
    }
    out[i] = b;
  }
  return out;
}

export function decodeBuildings(buf) {
  const dir = readDirectory(buf);
  return dir.sections.map((s) => ({ ...s, buildings: decodeSection(buf, s.offset, s.count, 0, 0, dir.version) }));
}
