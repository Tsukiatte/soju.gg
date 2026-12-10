// Road block decoder/encoder for data/roads/*.bin (format v2, docs/ARCHITECTURE.md 2.4).
// Pure ES module: no three, no DOM. Used by the page, the road worker and Node tools.
//
// Public surface:
//   FLAG, STYLE, EXTRA            bit constants of the edge record
//   decodeRoads(arrayBuffer)      -> { version, bx, bz, global, names, edges: RawEdge[], piers: Pier[] }
//        Pier = { x, z, yTop, yBottom, width, kind, yaw (rad, deck heading), global (also in bridges.bin) }
//   createRoadDecoder(buf)        -> incremental decoder { header, names, edgeCount, done, next(maxEdges, out) }
//   encodeRoads({bx, bz, edges, piers}) -> Uint8Array (raw bytes, NOT gzipped; for fixtures/tools)
//
// RawEdge = { id, a, b, cls, lanesF, lanesB, speedKmh, flags, width, layer, trimA, trimB,
//             swAL, swAR, swBL, swBR, style, extra, name, pts: Float32Array [x,y,z,...] WORLD metres }
// All lengths are converted to metres. World x/z at 1/8 m are exactly representable in float32.

export const ROADS_MAGIC = 0x53445256; // 'VRDS' little-endian
export const ROADS_VERSION = 2;
const HALF = 32768;
const BLOCK = 2048;
// Fixed part of an edge record. The field list of ARCHITECTURE 2.4 adds up to 32 bytes (the prose
// there says 30, which does not match its own field list).
const EDGE_HEADER = 32;

export const FLAG = Object.freeze({
  ONEWAY: 1 << 0, BRIDGE: 1 << 1, TUNNEL: 1 << 2, LINK: 1 << 3, ROUNDABOUT: 1 << 4,
  RENDER_GLOBAL: 1 << 5, NO_TRAFFIC: 1 << 6, JUNCTION_A: 1 << 7, JUNCTION_B: 1 << 8,
  DEADEND_A: 1 << 9, DEADEND_B: 1 << 10, SIDEWALK_L: 1 << 11, SIDEWALK_R: 1 << 12,
  SIGNAL_A: 1 << 13, SIGNAL_B: 1 << 14, OVER_WATER: 1 << 15,
});
export const STYLE = Object.freeze({
  CENTRE: 1 << 0, LANES: 1 << 1, EDGES: 1 << 2, STOP_A: 1 << 3, STOP_B: 1 << 4,
  CROSS_A: 1 << 5, CROSS_B: 1 << 6, DIVIDED_LEFT: 1 << 7,
});
export const EXTRA = Object.freeze({
  SURFACE_MASK: 3, LIT: 1 << 2, PARKING_L: 1 << 3, PARKING_R: 1 << 4, STOP_SIGN_A: 1 << 5, STOP_SIGN_B: 1 << 6,
});

const utf8 = new TextDecoder();

function readHeader(dv) {
  if (dv.byteLength < 24) throw new Error('roads: file too short');
  const magic = dv.getUint32(0, true);
  if (magic !== ROADS_MAGIC) throw new Error('roads: bad magic 0x' + magic.toString(16));
  const version = dv.getUint16(4, true);
  if (version !== ROADS_VERSION) throw new Error('roads: unsupported version ' + version);
  const bx = dv.getUint8(6);
  const bz = dv.getUint8(7);
  return {
    version, bx, bz,
    global: bx === 255 && bz === 255,
    edgeCount: dv.getUint32(8, true),
    pierCount: dv.getUint32(12, true),
    nameCount: dv.getUint32(16, true),
    namesBytes: dv.getUint32(20, true),
  };
}

/**
 * Incremental decoder so the main thread can spread edge-object creation over frames.
 * next(maxEdges, out) appends up to maxEdges RawEdge objects to out and returns the number added.
 * Piers are available as `piers` once `done` is true (they follow the edges in the file).
 */
// ---- corner rounding ------------------------------------------------------------------------
// Edge polylines keep the data's corners, so surface, kerbs and lane lines kinked at every vertex.
// Each interior corner turning more than ROUND_MIN_DEG becomes a quadratic Bezier (x, y and z)
// between points cut back along both segments; the curve passes within ROUND_DEV of the data
// corner and never uses more than ROUND_SEG_FRAC of a segment, so end points and end tangents
// (junction geometry, trims) are unchanged. Done here so the mesh worker, traffic, collision and
// the race corridor all read the same line.
const ROUND_MIN_DEG = 8;
const ROUND_DEV = 0.5; // m, max distance between the curve and the data corner
const ROUND_SEG_FRAC = 0.45;
const ROUND_MAX_CUT = 20; // m
const ROUND_STEP_DEG = 12; // one curve segment per this much turn
const ROUND_MIN_CUT = 1.2; // m: shorter cut-backs (densely sampled curves) are left as they are
const ROUND_MAX_PTS = 8;
export function roundCorners(pts) {
  const n = pts.length / 3;
  if (n < 3) return pts;
  const cosMin = Math.cos((ROUND_MIN_DEG * Math.PI) / 180);
  let out = null;
  for (let i = 1; i < n - 1; i++) {
    const px = pts[i * 3 - 3], pz = pts[i * 3 - 1], vx = pts[i * 3], vz = pts[i * 3 + 2], nx = pts[i * 3 + 3], nz = pts[i * 3 + 5];
    const lp = Math.hypot(vx - px, vz - pz), ln = Math.hypot(nx - vx, nz - vz);
    let c = -2;
    if (lp > 1e-3 && ln > 1e-3) c = ((vx - px) * (nx - vx) + (vz - pz) * (nz - vz)) / (lp * ln);
    if (c > cosMin || c < -0.5) {
      // straight enough, or a hairpin (> 120 deg) that rounding would mangle: keep the vertex
      if (out) out.push(vx, pts[i * 3 + 1], vz);
      continue;
    }
    const phi = Math.acos(Math.max(-1, Math.min(1, c)));
    const k = Math.min(ROUND_MAX_PTS, Math.max(1, Math.ceil((phi * 180) / Math.PI / ROUND_STEP_DEG)));
    // k = 1 is a chamfer (its chord sits d*sin(phi/2) off the corner), else a Bezier (half that)
    const dev = (k === 1 ? 1 : 2) * ROUND_DEV;
    const d = Math.min(dev / Math.max(1e-3, Math.sin(phi / 2)), lp * ROUND_SEG_FRAC, ln * ROUND_SEG_FRAC, ROUND_MAX_CUT);
    if (d < ROUND_MIN_CUT) {
      if (out) out.push(vx, pts[i * 3 + 1], vz);
      continue;
    }
    if (!out) out = Array.from(pts.subarray(0, i * 3));
    const vy = pts[i * 3 + 1], py = pts[i * 3 - 2], ny = pts[i * 3 + 4];
    const ta = d / lp, tb = d / ln;
    const ax = vx + (px - vx) * ta, ay = vy + (py - vy) * ta, az = vz + (pz - vz) * ta;
    const bx = vx + (nx - vx) * tb, by = vy + (ny - vy) * tb, bz = vz + (nz - vz) * tb;
    for (let j = 0; j <= k; j++) {
      const t = j / k, u = 1 - t, w0 = u * u, w1 = 2 * u * t, w2 = t * t;
      out.push(w0 * ax + w1 * vx + w2 * bx, w0 * ay + w1 * vy + w2 * by, w0 * az + w1 * vz + w2 * bz);
    }
  }
  if (!out) return pts;
  out.push(pts[n * 3 - 3], pts[n * 3 - 2], pts[n * 3 - 1]);
  return out.length / 3 > 65535 ? pts : new Float32Array(out);
}

export function createRoadDecoder(buf) {
  const dv = new DataView(buf);
  const header = readHeader(dv);
  const u8 = new Uint8Array(buf);
  let o = 24;
  const names = new Array(header.nameCount);
  for (let i = 0; i < header.nameCount; i++) {
    const n = u8[o++];
    names[i] = n ? utf8.decode(u8.subarray(o, o + n)) : '';
    o += n;
  }
  o = 24 + header.namesBytes; // trust the header for the start of the edge table
  const ox = header.global ? 0 : -HALF + header.bx * BLOCK + BLOCK / 2;
  const oz = header.global ? 0 : -HALF + header.bz * BLOCK + BLOCK / 2;
  let read = 0;
  const dec = {
    header, names, edgeCount: header.edgeCount, done: header.edgeCount === 0, piers: [],
    next(maxEdges, out) {
      let n = 0;
      while (read < header.edgeCount && n < maxEdges) {
        const flags = dv.getUint16(o + 16, true);
        const pc = dv.getUint16(o + 30, true);
        const pts = new Float32Array(pc * 3);
        let p = o + EDGE_HEADER;
        if (header.global) {
          for (let i = 0; i < pc; i++, p += 10) {
            pts[i * 3] = dv.getInt32(p, true) * 0.125;
            pts[i * 3 + 2] = dv.getInt32(p + 4, true) * 0.125;
            pts[i * 3 + 1] = dv.getInt16(p + 8, true) * 0.05;
          }
        } else {
          for (let i = 0; i < pc; i++, p += 6) {
            pts[i * 3] = ox + dv.getInt16(p, true) * 0.125;
            pts[i * 3 + 2] = oz + dv.getInt16(p + 2, true) * 0.125;
            pts[i * 3 + 1] = dv.getInt16(p + 4, true) * 0.05;
          }
        }
        out.push({
          id: dv.getUint32(o, true),
          a: dv.getUint32(o + 4, true),
          b: dv.getUint32(o + 8, true),
          cls: u8[o + 12],
          lanesF: u8[o + 13],
          lanesB: u8[o + 14],
          speedKmh: u8[o + 15],
          flags,
          width: u8[o + 18] * 0.25,
          layer: dv.getInt8(o + 19),
          trimA: u8[o + 20] * 0.25,
          trimB: u8[o + 21] * 0.25,
          swAL: u8[o + 22] * 0.25,
          swAR: u8[o + 23] * 0.25,
          swBL: u8[o + 24] * 0.25,
          swBR: u8[o + 25] * 0.25,
          style: u8[o + 26],
          extra: u8[o + 27],
          name: names[dv.getUint16(o + 28, true)] ?? '',
          pts: roundCorners(pts),
        });
        o = p;
        read++;
        n++;
      }
      if (read >= header.edgeCount && !dec.done) {
        dec.done = true;
        const step = header.global ? 16 : 12;
        for (let i = 0; i < header.pierCount && o + step <= dv.byteLength; i++, o += step) {
          let x, z, q;
          if (header.global) {
            x = dv.getInt32(o, true) * 0.125;
            z = dv.getInt32(o + 4, true) * 0.125;
            q = o + 8;
          } else {
            x = ox + dv.getInt16(o, true) * 0.125;
            z = oz + dv.getInt16(o + 2, true) * 0.125;
            q = o + 4;
          }
          dec.piers.push({
            x, z,
            yTop: dv.getInt16(q, true) * 0.05,
            yBottom: dv.getInt16(q + 2, true) * 0.05,
            width: u8[q + 4] * 0.25,
            kind: u8[q + 5],
            yaw: (u8[q + 6] / 256) * Math.PI * 2,
            // pad byte bit 0 (docs/contracts/pipe-roads.md): the pier is also stored in bridges.bin
            global: !header.global && (u8[q + 7] & 1) !== 0,
          });
        }
      }
      return n;
    },
  };
  if (dec.done) dec.next(0, []); // edge-less file: still read the piers
  return dec;
}

/** Decode a whole file at once. */
export function decodeRoads(buf) {
  const dec = createRoadDecoder(buf);
  const edges = [];
  dec.next(Infinity, edges);
  const h = dec.header;
  return { version: h.version, bx: h.bx, bz: h.bz, global: h.global, names: dec.names, edges, piers: dec.piers };
}

/**
 * Encode a block (or the global bridges file when bx = bz = 255). Edges use the RawEdge shape
 * (metres, world coordinates, `name` string). Returns raw bytes; gzip them before writing.
 */
export function encodeRoads({ bx, bz, edges, piers = [] }) {
  const global = bx === 255 && bz === 255;
  const enc = new TextEncoder();
  const names = [''];
  const nameIdx = new Map([['', 0]]);
  for (const e of edges) {
    const nm = e.name || '';
    if (!nameIdx.has(nm)) {
      nameIdx.set(nm, names.length);
      names.push(nm);
    }
  }
  const nameBytes = names.map((s) => enc.encode(s).subarray(0, 255));
  const namesLen = nameBytes.reduce((n, b) => n + 1 + b.length, 0);
  const ptStep = global ? 10 : 6;
  const pierStep = global ? 16 : 12;
  let size = 24 + namesLen + piers.length * pierStep;
  for (const e of edges) size += EDGE_HEADER + (e.pts.length / 3) * ptStep;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, ROADS_MAGIC, true);
  dv.setUint16(4, ROADS_VERSION, true);
  out[6] = bx;
  out[7] = bz;
  dv.setUint32(8, edges.length, true);
  dv.setUint32(12, piers.length, true);
  dv.setUint32(16, names.length, true);
  dv.setUint32(20, namesLen, true);
  let o = 24;
  for (const b of nameBytes) {
    out[o++] = b.length;
    out.set(b, o);
    o += b.length;
  }
  const ox = global ? 0 : -HALF + bx * BLOCK + BLOCK / 2;
  const oz = global ? 0 : -HALF + bz * BLOCK + BLOCK / 2;
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 4)));
  for (const e of edges) {
    const pc = e.pts.length / 3;
    dv.setUint32(o, e.id, true);
    dv.setUint32(o + 4, e.a, true);
    dv.setUint32(o + 8, e.b, true);
    out[o + 12] = e.cls;
    out[o + 13] = e.lanesF;
    out[o + 14] = e.lanesB;
    out[o + 15] = e.speedKmh;
    dv.setUint16(o + 16, e.flags, true);
    out[o + 18] = q(e.width);
    dv.setInt8(o + 19, e.layer || 0);
    out[o + 20] = q(e.trimA);
    out[o + 21] = q(e.trimB);
    out[o + 22] = q(e.swAL || 0);
    out[o + 23] = q(e.swAR || 0);
    out[o + 24] = q(e.swBL || 0);
    out[o + 25] = q(e.swBR || 0);
    out[o + 26] = e.style || 0;
    out[o + 27] = e.extra || 0;
    dv.setUint16(o + 28, nameIdx.get(e.name || ''), true);
    dv.setUint16(o + 30, pc, true);
    o += EDGE_HEADER;
    for (let i = 0; i < pc; i++) {
      const x = Math.round((e.pts[i * 3] - ox) * 8);
      const z = Math.round((e.pts[i * 3 + 2] - oz) * 8);
      const y = Math.round(e.pts[i * 3 + 1] * 20);
      if (global) {
        dv.setInt32(o, x, true);
        dv.setInt32(o + 4, z, true);
        dv.setInt16(o + 8, y, true);
      } else {
        dv.setInt16(o, x, true);
        dv.setInt16(o + 2, z, true);
        dv.setInt16(o + 4, y, true);
      }
      o += ptStep;
    }
  }
  for (const p of piers) {
    const x = Math.round((p.x - ox) * 8);
    const z = Math.round((p.z - oz) * 8);
    let k;
    if (global) {
      dv.setInt32(o, x, true);
      dv.setInt32(o + 4, z, true);
      k = o + 8;
    } else {
      dv.setInt16(o, x, true);
      dv.setInt16(o + 2, z, true);
      k = o + 4;
    }
    dv.setInt16(k, Math.round(p.yTop * 20), true);
    dv.setInt16(k + 2, Math.round(p.yBottom * 20), true);
    out[k + 4] = q(p.width);
    out[k + 5] = p.kind || 0;
    out[k + 6] = Math.round((((p.yaw || 0) / (Math.PI * 2)) % 1 + 1) % 1 * 256) & 255;
    out[k + 7] = p.global ? 1 : 0;
    o += pierStep;
  }
  return out;
}
