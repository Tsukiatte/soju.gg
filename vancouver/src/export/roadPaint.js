// Lane markings as real geometry for export. In the game the paint is computed analytically in the
// road fragment shader (src/world/roadMaterial.js); other engines get thin strips floating LIFT metres
// above the asphalt instead. The layout maths below mirrors that shader line by line (centre line,
// double yellow, lane dashes 3 m on / 6 m off, edge lines, divided-road yellow edge, stop lines, zebra
// crosswalks), all kept between the junction trims. Pure ES module (browser + Node).
//
// Public surface:
//   PAINT_LIFT                                     metres above the road surface (0.02)
//   buildRoadPaint(edges, { originX, originZ, lift }) -> Primitive | null
//       edges: RawEdge[] of src/world/formats/roads.js. Positions are relative to (originX, 0, originZ).
//       Vertex colour = white / yellow (linear), normal = up.
import { ROAD_COLORS } from './convert.js';

export const PAINT_LIFT = 0.02;
const STYLE = { CENTRE: 1, LANES: 2, EDGES: 4, STOP_A: 8, STOP_B: 16, CROSS_A: 32, CROSS_B: 64, DIVIDED_LEFT: 128 };
const DASH_PERIOD = 9, DASH_ON = 3;
const ZEBRA_PERIOD = 1.2, ZEBRA_ON = 0.6;
const toByte = (c) => c.map((v) => Math.round(Math.min(1, v) * 255));
const WHITE = toByte(ROAD_COLORS.white), YELLOW = toByte(ROAD_COLORS.yellow);

export function buildRoadPaint(edges, opts = {}) {
  const ox = opts.originX || 0, oz = opts.originZ || 0;
  const lift = opts.lift ?? PAINT_LIFT;
  const pos = [], col = [], idx = [];
  let nv = 0;

  for (const e of edges) {
    const st = e.style | 0;
    if (!st) continue;
    const p = e.pts;
    const n = p.length / 3;
    if (n < 2) continue;
    // cumulative length + per-point right vector (bisector of the neighbouring segments)
    const cum = new Float64Array(n);
    const rx = new Float64Array(n), rz = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
    const len = cum[n - 1];
    if (!(len > 0.5)) continue;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let fx = p[b * 3] - p[a * 3], fz = p[b * 3 + 2] - p[a * 3 + 2];
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
      rx[i] = -fz;
      rz[i] = fx;
    }
    /** Point on the centreline at arclength s -> [x, y, z, rightX, rightZ]. */
    const at = (s) => {
      let i = 0;
      while (i < n - 2 && cum[i + 1] < s) i++;
      const seg = cum[i + 1] - cum[i] || 1;
      const t = Math.min(1, Math.max(0, (s - cum[i]) / seg));
      let qx = rx[i] + (rx[i + 1] - rx[i]) * t, qz = rz[i] + (rz[i + 1] - rz[i]) * t;
      const l = Math.hypot(qx, qz) || 1;
      qx /= l;
      qz /= l;
      return [p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t, p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t, p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t, qx, qz];
    };
    /** Strip between arclengths s0..s1, lateral range [u - hw, u + hw] (u = metres right of the centreline). */
    const strip = (s0, s1, u, hw, c) => {
      if (!(s1 - s0 > 0.05) || !(hw > 0.005)) return;
      const stations = [s0];
      for (let i = 1; i < n - 1; i++) if (cum[i] > s0 + 0.05 && cum[i] < s1 - 0.05) stations.push(cum[i]);
      stations.push(s1);
      const first = nv;
      for (const s of stations) {
        const q = at(s);
        pos.push(q[0] + q[3] * (u - hw) - ox, q[1] + lift, q[2] + q[4] * (u - hw) - oz, q[0] + q[3] * (u + hw) - ox, q[1] + lift, q[2] + q[4] * (u + hw) - oz);
        col.push(c[0], c[1], c[2], 255, c[0], c[1], c[2], 255);
        nv += 2;
      }
      for (let k = 0; k + 1 < stations.length; k++) {
        const l0 = first + k * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3;
        idx.push(l0, r0, r1, l0, r1, l1);
      }
    };

    const F = e.lanesF, B = e.lanesB, W = e.width;
    const laneW = W / Math.max(F + B, 1);
    const c0 = laneW * (B - F) * 0.5; // lateral position of the centre line
    const hwE = W * 0.5 - 0.3; // edge-line offset
    const sA = e.trimA, sB = len - e.trimB;
    const stopA = !!(st & STYLE.STOP_A), stopB = !!(st & STYLE.STOP_B), crossA = !!(st & STYLE.CROSS_A), crossB = !!(st & STYLE.CROSS_B);
    const a0 = sA + (crossA ? 3.5 : 0), b0 = sB - (crossB ? 3.5 : 0);
    const s0 = a0 + (stopA ? 0.3 : 0), s1 = b0 - (stopB ? 0.3 : 0);
    const divided = !!(st & STYLE.DIVIDED_LEFT);

    if (st & STYLE.CENTRE && B > 0.5) {
      if (F > 1.5 && B > 1.5) {
        strip(s0, s1, c0 - 0.14, 0.055, YELLOW);
        strip(s0, s1, c0 + 0.14, 0.055, YELLOW);
      } else strip(s0, s1, c0, 0.06, YELLOW);
    }
    if (divided) strip(s0, s1, -hwE, 0.06, YELLOW);
    if (st & STYLE.EDGES) {
      strip(s0, s1, hwE, 0.06, WHITE);
      if (!divided) strip(s0, s1, -hwE, 0.06, WHITE);
    }
    if (st & STYLE.LANES) {
      const lines = [];
      for (let k = 1; k <= F - 1; k++) lines.push(c0 + k * laneW);
      for (let k = 1; k <= B - 1; k++) lines.push(c0 - k * laneW);
      for (const u of lines) {
        for (let d = Math.floor(s0 / DASH_PERIOD) * DASH_PERIOD; d < s1; d += DASH_PERIOD) strip(Math.max(d, s0), Math.min(d + DASH_ON, s1), u, 0.055, WHITE);
      }
    }
    // stop lines across the approaching lanes (traffic towards A drives on the left half of the edge)
    if (stopA) strip(a0 + 0.3, a0 + 0.75, (-hwE + c0 - 0.1) / 2, (c0 - 0.1 + hwE) / 2, WHITE);
    if (stopB) strip(b0 - 0.75, b0 - 0.3, (c0 + 0.1 + hwE) / 2, (hwE - c0 - 0.1) / 2, WHITE);
    const zebra = (z0, z1) => {
      for (let u = -hwE; u < hwE; u += ZEBRA_PERIOD) {
        const u1 = Math.min(u + ZEBRA_ON, hwE);
        strip(z0, z1, (u + u1) / 2, (u1 - u) / 2, WHITE);
      }
    };
    if (crossA) zebra(sA + 0.5, sA + 3.0);
    if (crossB) zebra(sB - 3.0, sB - 0.5);
  }
  if (!idx.length) return null;
  const normal = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) normal[i * 3 + 1] = 1;
  return { position: new Float32Array(pos), normal, color: new Uint8Array(col), index: new Uint32Array(idx) };
}
