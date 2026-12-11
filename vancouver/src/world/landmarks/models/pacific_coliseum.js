// Pacific Coliseum (1968), Hastings Park / PNE grounds: the round white arena. About 1,900 triangles
// near, ~350 far.
// A 114 m drum (the round part of the generic building it replaces, cleared via the data "clear"
// circle; LiDAR 28.4 m): a recessed glass concourse at street level, a dark upper wall wrapped in a ring
// of white precast fins, a white fascia ring and the shallow roof. The low block on the north and west
// sides is the rest of the same generic footprint.
// Frame: world axes (+x east, +z south), origin = the centre of the drum.
import { Builder, polyCollider, circleCollider } from '../kit.js';

export const id = 'pacific_coliseum';

const R = 57.2; // drum radius (outer face of the fins about R + 0.7)
const N = 48; // fins and drum facets
const FIN = 0xebe8e0;
const WALL = 0x59616a;
const GLASS = 0x3c4955;
const ROOF_C = 0xcfcdc6;
const ANNEX_C = 0xb3ada2;
const WARM = [1.0, 0.82, 0.55];
const GLASS_GLOW = [0.4, 0.32, 0.2]; // the concourse glass at night (dimmer than a lamp)
const BASE_TOP = 6.5; // top of the glass concourse
const FIN_Y0 = 4.0;
const FIN_Y1 = 27.0;
const FASCIA = [26.2, 28.4];
const ANNEX_H = 9;
const ANNEX = [
  // north block; its north-east corner is cut back along Miller Drive (>= 5 m from the road's centreline)
  [[-55.1, -69.9], [24, -69.9], [33.5, -62.9], [41.6, -55], [44.8, -50.8], [-55.1, -50.8]],
  [[-61.6, -54.8], [-55.1, -54.8], [-55.1, 11.0], [-61.6, 11.0]], // west block
];

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    m = Math.min(m, ctx.heightAt(Math.cos(a) * R, Math.sin(a) * R));
  }
  for (const p of ANNEX) for (const q of p) m = Math.min(m, ctx.heightAt(q[0], q[1]));
  return m - 3;
}

/**
 * Terrain-following ground storey: every wall of poly is cut into pieces over which the ground varies by at most
 * ~1.5 m; each piece is a wall quad from 0.5 m under the lowest ground along it up to yTop, and gets its window
 * bands from bands[k].fn(highest ground along it) -> [y0, y1, rows] | null (walls at least bands[k].minLen long).
 * The caller draws the rest of the wall from yTop up. skip(i): leave out edge i -> i + 1 entirely.
 */
function groundStorey(b, ctx, poly, yTop, color, bands, skip) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const ccw = area < 0; // same rule as kit windowRing: a -> c seen from outside, a on the left
  for (let i = 0; i < n; i++) {
    if (skip && skip(i)) continue;
    const p = ccw ? poly[i] : poly[(i + 1) % n];
    const q = ccw ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    const nx = -(q[1] - p[1]) / len;
    const nz = (q[0] - p[0]) / len;
    const ns = Math.max(2, Math.ceil(len / 2));
    const g = [];
    for (let j = 0; j <= ns; j++) g.push(ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / ns, p[1] + ((q[1] - p[1]) * j) / ns));
    const k = Math.min(8, Math.max(1, Math.ceil((Math.max(...g) - Math.min(...g)) / 1.5)));
    for (let m = 0; m < k; m++) {
      const gs = g.slice(Math.floor((ns * m) / k), Math.ceil((ns * (m + 1)) / k) + 1);
      const a = [p[0] + ((q[0] - p[0]) * m) / k, p[1] + ((q[1] - p[1]) * m) / k];
      const c = [p[0] + ((q[0] - p[0]) * (m + 1)) / k, p[1] + ((q[1] - p[1]) * (m + 1)) / k];
      const yb = Math.min(...gs) - 0.5;
      if (yTop > yb) b.quad([a[0], yb, a[1]], [c[0], yb, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      bands.forEach((bd, bi) => {
        if (len < (bd.minLen ?? 3)) return;
        const r = bd.fn(Math.max(...gs));
        if (!r) return;
        const cols = Math.max(1, Math.round(len / k / (bd.bay ?? 3.2)));
        b.windowWall(a, c, r[0], r[1], bd.color, { ...bd, cols, rows: r[2], seed: (bd.seed ?? 0) + i * 7 + m + bi });
      });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const n = detailed ? N : 24;

  // annex blocks (flat roofs, below the drum)
  for (const p of ANNEX) {
    if (!detailed) b.prism(p, foot, ANNEX_H, ANNEX_C, { top: 0x8f8a82 });
    else {
      // the site falls ~9 m from west to east: walls per piece from under the ground there, ribbon windows
      // from just above it; the flat roof as a zero-height prism (its cap only)
      groundStorey(b, ctx, p, ANNEX_H, ANNEX_C, [{ color: ANNEX_C, style: 'ribbon', bay: 4, lit: 0.3, minLen: 6, seed: 3, fn: (gm) => {
        const y0 = gm + 0.9; // follows the ground down the east end too (no sill floating over Miller Drive)
        return ANNEX_H - 1.5 - y0 >= 2 ? [y0, ANNEX_H - 1.5, ANNEX_H - 1.5 - y0 > 4 ? 2 : 1] : null;
      } }]);
      b.prism(p, ANNEX_H, ANNEX_H, ANNEX_C, { top: 0x8f8a82 });
    }
  }
  // glass concourse, the soffit of the overhang, dark upper wall
  b.cylinder(0, foot, 0, R - 1.6, R - 1.6, BASE_TOP - foot, GLASS, { n, top: false, emissive: detailed ? GLASS_GLOW : undefined });
  b.lathe([[R - 1.6, BASE_TOP], [R - 1.0, BASE_TOP]], 0, 0, 0, WALL, { n, smooth: false });
  b.cylinder(0, BASE_TOP, 0, R - 1.0, R - 1.0, FASCIA[0] - BASE_TOP + 0.4, WALL, { n, top: false });
  // the ring of white fins (centred between the drum facets so no face lies on the drum)
  const fins = detailed ? N : 24;
  for (let i = 0; i < fins; i++) {
    const t = ((i + 0.5) / fins) * Math.PI * 2;
    b.box(Math.cos(t) * (R - 0.3), FIN_Y0, Math.sin(t) * (R - 0.3), detailed ? 2.3 : 4.2, FIN_Y1 - FIN_Y0, 2.0, FIN, { rotY: Math.PI / 2 - t });
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });

  // fascia ring and the shallow roof (no AO)
  b.ao = false;
  b.lathe([[R - 1.0, FASCIA[0]], [R + 0.9, FASCIA[0]], [R + 0.9, FASCIA[1]], [R - 4, FASCIA[1] + 0.6], [22, 31.4], [0, 32.4]], 0, 0, 0, FIN,
    { n, smooth: false, colors: [FIN, FIN, ROOF_C, ROOF_C, ROOF_C] });
  if (detailed) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.light(Math.cos(a) * (R + 2), 2.5, Math.sin(a) * (R + 2), WARM, 5);
    }
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...circleCollider(0, 0, R - 1.6, f, BASE_TOP, 24), ...ANNEX.flatMap((p) => polyCollider(p, f, ANNEX_H))];
}

export const beacon = { x: 0, y: 40, z: 0 };
