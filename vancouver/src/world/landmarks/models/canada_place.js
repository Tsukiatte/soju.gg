// Canada Place (Expo 86): the cruise-ship pier with five white fabric sails over its convention hall,
// the curved Pan Pacific hotel tower and the World Trade Centre offices at its landward end.
//
// Measured from work/landmark_ref/canada_place.{png,json} (local metres, +x east, +z south, origin =
// the landmark point under the sails). PIER is the whole removed Overture building; the other
// polygons are its Overture parts with LiDAR p50/p90 heights: hotel tower 82-90 m, offices 43-48 m,
// landward podium 20-31 m, the sail hall roof 34-37 m, the east terminal 22 m, the rounded bow block
// 25-27 m. The pier deck itself stands about 12 m over the water. Sail peaks: 40 m fabric, masts to
// 47 m (research height). The sails are laid out along the pier axis (bearing 55 deg).
import { Builder, polyCollider } from '../kit.js';

export const id = 'canada_place';

const WHITE = 0xeceeec;
const SAIL = 0xf6f7f5;
const SAIL_SHADE = 0xdfe3e2;
const CONCRETE = 0xc9c7c0;
const DECK = 0x9c9a94;
const GLASS = 0x46647a;
const HOTEL = 0xd9d4c8;
const HOTEL_GLASS = 0x3c5a6e;
const OFFICE = 0xb8bcbe;
const STEEL = 0x8d9599;
const SAIL_GLOW = [0.32, 0.34, 0.42];
const LAMP = [1.0, 0.9, 0.7];
const MAST_LIGHT = [1.0, 0.25, 0.15];

const AXIS = (55 * Math.PI) / 180;
const FOOT = -8; // walls run down into the harbour
const DECK_Y = 12;

// The landward (south-west) end is cut back from the Overture outline so the roads under it stay drivable:
// the south edge runs 4.5 m off the West Waterfront Road centreline (8 m carriageway + 0.5 m), and a notch
// keeps the ramp down to the terminal level (6 m, x -115..-92) clear by 0.5 m.
const PIER = [[-207.7, 61.2], [-221.6, 68.6], [-195.0, 86.95], [-190.1, 89.4], [-161.2, 104.0],
  [-148.05, 110.7], [-136.1, 117.6], [-125.4, 123.3], [-118.4, 126.6], [-115.6, 129.4], [-112.6, 122.8], [-101.6, 102.1],
  [-99.4, 98.9], [-96.3, 96.9], [-92.0, 93.0], [-73.8, 83.0], [-67.9, 79.7], [-59.9, 75.3], [100.0, -11.2],
  [149.1, -37.0], [202.9, -66.1], [260.0, -97.0], [262.1, -99.2], [263.2, -100.9], [263.7, -103.1], [263.7, -105.5],
  [262.9, -107.9], [261.8, -109.8], [260.2, -111.5], [257.9, -112.7], [255.8, -113.3], [253.4, -113.2], [219.8, -108.3],
  [196.2, -104.9], [150.9, -98.3], [128.5, -95.1], [94.7, -90.1], [64.0, -85.7]];
// landward podium of the hotel / office complex (p50 20-31 m)
const PODIUM = [[-59.9, 75.3], [-64.7, 66.3], [-57.3, 62.4], [-53.7, 58.6], [-53.1, 53.5], [-55.4, 48.0], [-110.9, 22.5],
  [-115.0, 23.5], [-171.7, 54.1], [-170.7, 55.6], [-177.1, 59.1], [-161.5, 87.8], [-164.2, 89.4], [-164.3, 91.2],
  [-159.6, 99.9], [-155.5, 99.3], [-136.3, 107.6], [-130.2, 103.0], [-120.4, 107.7]];
// Pan Pacific hotel: the long curved slab and its round north end
const HOTEL_SLAB = [[-147.9, 94.9], [-130.2, 103.0], [-83.2, 76.0], [-80.3, 70.9], [-80.6, 64.8], [-84.8, 60.9], [-91.4, 59.8],
  [-117.5, 74.3], [-132.1, 67.8], [-152.9, 78.6], [-151.1, 82.3], [-154.7, 84.2]];
const HOTEL_ROUND = [[-144.5, 90.8], [-139.2, 95.0], [-132.9, 95.1], [-129.9, 93.6], [-126.2, 88.4], [-126.4, 82.1], [-128.0, 79.3],
  [-133.3, 75.8], [-136.7, 75.5], [-142.9, 78.2], [-146.0, 84.2]];
// World Trade Centre offices (two stepped slabs)
const OFFICE_A = [[-115.0, 23.5], [-118.8, 25.5], [-111.9, 25.6], [-65.5, 46.8], [-59.0, 55.9], [-59.7, 61.0], [-63.4, 65.8],
  [-53.7, 58.6], [-54.0, 50.5], [-58.4, 46.2], [-108.5, 23.0]];
const OFFICE_B = [[-167.6, 51.9], [-153.5, 77.4], [-129.0, 64.2], [-113.4, 71.6], [-82.1, 54.8], [-75.5, 55.9], [-70.7, 60.8],
  [-71.2, 68.2], [-75.8, 72.4], [-67.5, 67.6], [-64.9, 61.7], [-66.0, 55.8], [-75.9, 46.4], [-119.5, 26.9]];
// convention hall under the sails (union of the four roof parts) and the block west of it
const HALL = [[-71.0, 8.9], [-49.5, -2.5], [-27.6, -14.2], [-6.0, -25.8], [15.5, -37.9], [48.3, -56.0], [51.8, -49.7], [63.0, -43.8],
  [75.0, -42.0], [82.8, -44.5], [89.8, -44.8], [96.8, -40.1], [98.7, -31.2], [94.2, -23.7], [95.0, -20.8], [83.9, -14.4],
  [62.6, -3.2], [41.9, 8.6], [18.5, 20.5], [-2.0, 32.2], [-51.7, 57.4], [-75.4, 11.1]];
// rounded bow block and the east cruise terminal
const BOW = [[48.3, -56.0], [59.3, -61.6], [64.6, -61.1], [73.6, -63.3], [84.6, -66.3], [102.9, -66.6], [105.4, -50.9],
  [104.9, -38.7], [104.6, -29.3], [102.1, -24.1], [96.0, -18.8], [95.0, -20.8], [83.9, -14.4], [62.6, -3.2]];
const TERMINAL = [[107.0, -76.8], [114.1, -30.0], [195.6, -73.3], [198.3, -76.1], [199.5, -80.7], [196.8, -87.0], [191.3, -89.5]];

// sails: [station along the axis (m), offset to the right of it (m), half-width across, half-length along, peak]
const SAILS = [[-50, -2, 27, 20, 41], [-15, -8, 28, 20, 42], [20, -12, 28, 20, 41.5], [54, -16, 25, 19, 40], [84, -18, 20, 16, 38]];
const SAIL_BASE = 21.5;

/** tent-shaped sail: elliptical base, concave sides, a mast through the peak */
function sail(b, s, t, ra, rl, peak, far) {
  b.save().yaw(AXIS).translate(t, 0, -s);
  const n = far ? 8 : 14;
  const h = peak - SAIL_BASE;
  const prof = far ? [[1, 0], [0.32, 0.6], [0, 1]] : [[1, 0], [0.52, 0.36], [0.24, 0.66], [0.08, 0.9], [0, 1]];
  const P = (i, k) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * ra * prof[k][0], SAIL_BASE + h * prof[k][1], Math.sin(a) * rl * prof[k][0]];
  };
  for (let k = 0; k < prof.length - 1; k++) {
    for (let i = 0; i < n; i++) {
      const am = ((i + 0.5) / n) * Math.PI * 2;
      const c = (i + k) % 2 ? SAIL : SAIL_SHADE;
      const out = [Math.cos(am), 0.6, Math.sin(am)];
      if (prof[k + 1][0] === 0) b.tri(P(i, k), P(i + 1, k), P(i, k + 1), c, { out, emissive: SAIL_GLOW });
      else b.quad(P(i, k), P(i + 1, k), P(i + 1, k + 1), P(i, k + 1), c, { out, emissive: SAIL_GLOW });
    }
  }
  if (!far) b.tube([0, peak - 3, 0], [0, peak + 7, 0], 0.35, STEEL, { n: 4, r1: 0.15 });
  b.light(0, peak + 7.6, 0, MAST_LIGHT, far ? 6 : 3, { kind: 'blink', period: 2.4, phase: s * 0.01 });
  b.restore();
}

/** signed area sign of a footprint (kit convention: < 0 = counter-clockwise seen from above) */
const ccwOf = (poly) => poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2 < 0;

/** windowRing without the walls listed in `skip` (indices of the edge poly[i] -> poly[i + 1]) */
function ringExcept(b, poly, skip, y0, y1, color, o) {
  const ccw = ccwOf(poly);
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    if (skip.includes(i)) continue;
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 3)) continue;
    const cols = Math.max(1, Math.round(len / (o.bay ?? 3.2)));
    b.windowWall(ccw ? p : q, ccw ? q : p, y0, y1, color, { ...o, cols, seed: (o.seed ?? 0) + i });
  }
}

// terminal-level ribbon windows on the pier walls: two rows between these heights, one row per ROW_H
const PIER_WIN = { y0: 2.5, y1: DECK_Y - 1.5, rows: 2, bay: 6, minLen: 8 };
/**
 * Per window column of every pier wall: how many ribbon rows the ground in front cuts off (0, 1 or 2), so
 * no pane sinks into the bank at the landward end (the walls themselves run down to FOOT).
 */
function pierCuts(ctx) {
  const h = (PIER_WIN.y1 - PIER_WIN.y0) / PIER_WIN.rows;
  const ccw = ccwOf(PIER);
  const n = PIER.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = PIER[i];
    const q = PIER[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < PIER_WIN.minLen) { out.push(null); continue; }
    const cols = Math.max(1, Math.round(len / PIER_WIN.bay));
    const a = ccw ? p : q;
    const c = ccw ? q : p;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const cut = [];
    for (let k = 0; k < cols; k++) {
      let g = -Infinity;
      for (const t of [0, 0.5, 1]) {
        const u = (k + t) / cols;
        for (const d of [0.3, 1.5]) g = Math.max(g, ctx && ctx.heightAt ? ctx.heightAt(a[0] + (c[0] - a[0]) * u + nx * d, a[1] + (c[1] - a[1]) * u + nz * d) : -Infinity);
      }
      cut.push(Math.min(PIER_WIN.rows, Math.max(0, Math.ceil((g + 0.3 - PIER_WIN.y0) / h))));
    }
    out.push({ a, c, cols, cut });
  }
  return out;
}

function pierWindows(b, ctx) {
  const h = (PIER_WIN.y1 - PIER_WIN.y0) / PIER_WIN.rows;
  pierCuts(ctx).forEach((e, i) => {
    if (!e) return;
    const at = (k) => [e.a[0] + ((e.c[0] - e.a[0]) * k) / e.cols, e.a[1] + ((e.c[1] - e.a[1]) * k) / e.cols];
    for (let k0 = 0; k0 < e.cols;) {
      let k1 = k0 + 1;
      while (k1 < e.cols && e.cut[k1] === e.cut[k0]) k1++;
      const rows = PIER_WIN.rows - e.cut[k0];
      if (rows > 0) {
        b.windowWall(at(k0), at(k1), PIER_WIN.y0 + e.cut[k0] * h, PIER_WIN.y1, CONCRETE,
          { style: 'ribbon', cols: k1 - k0, rows, lit: 0.4, seed: i + k0 / 17 });
      }
      k0 = k1;
    }
  });
}

function construct(far, ctx) {
  const b = new Builder();
  // pier deck: white walls with a glazed terminal level, promenade deck on top
  b.prism(PIER, FOOT, DECK_Y, CONCRETE, { top: DECK });
  b.prism(PODIUM, DECK_Y - 0.5, 24, WHITE);
  b.prism(HALL, DECK_Y - 0.5, SAIL_BASE + 0.6, WHITE, { top: 0xd2d4d2 });
  b.prism(BOW, DECK_Y - 0.5, 25.5, WHITE);
  b.prism(TERMINAL, DECK_Y - 0.5, 22, WHITE);
  b.prism(OFFICE_B, 23.5, 47, OFFICE);
  b.prism(OFFICE_A, 23.5, 44, OFFICE);
  b.prism(HOTEL_SLAB, 23.5, 86, HOTEL, { top: STEEL });
  b.prism(HOTEL_ROUND, 23.5, 89, HOTEL, { top: STEEL });
  if (!far) {
    pierWindows(b, ctx);
    // the hall's two south walls east of (62.6, -3.2) are the bow block's walls too: glazed once, by the bow
    ringExcept(b, HALL, [14, 15], DECK_Y + 1, SAIL_BASE - 1, WHITE, { style: 'curtain', bay: 5, rows: 2, lit: 0.6, minLen: 6, seed: 5 });
    b.windowRing(BOW, DECK_Y + 1, 24.5, GLASS, { style: 'curtain', bay: 4, rows: 3, lit: 0.6, minLen: 4, seed: 11 });
    b.windowRing(TERMINAL, DECK_Y + 1, 21, WHITE, { style: 'ribbon', bay: 6, rows: 2, lit: 0.5, minLen: 6, seed: 13 });
    b.windowRing(PODIUM, DECK_Y + 1, 23, WHITE, { style: 'ribbon', bay: 4, rows: 3, lit: 0.5, minLen: 6, seed: 17 });
    b.windowRing(OFFICE_A, 25, 43, OFFICE, { style: 'ribbon', bay: 3.5, rows: 5, lit: 0.35, minLen: 4, seed: 19 });
    b.windowRing(OFFICE_B, 25, 46, OFFICE, { style: 'ribbon', bay: 3.5, rows: 6, lit: 0.35, minLen: 4, seed: 23 });
    b.windowRing(HOTEL_SLAB, 26, 84, HOTEL_GLASS, { style: 'punched', bay: 3.6, rows: 20, lit: 0.55, minLen: 3, seed: 29 });
    b.windowRing(HOTEL_ROUND, 26, 87, HOTEL_GLASS, { style: 'punched', bay: 3.6, rows: 21, lit: 0.55, minLen: 3, seed: 31 });
  }
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });

  b.ao = false;
  for (const [s, t, ra, rl, peak] of SAILS) sail(b, s, t, ra, rl, peak, far);

  if (!far) {
    // promenade railing and lamp standards along the long east edge of the pier deck
    const edge = [[100.0, -11.2], [149.1, -37.0], [202.9, -66.1], [258.5, -96.2]];
    const inset = (p) => [p[0] - 0.9 * Math.cos(AXIS), DECK_Y, p[1] - 0.9 * Math.sin(AXIS)];
    b.railing(edge.map(inset), 1.1, STEEL, { post: 3, size: 0.09 });
    for (let k = 0; k <= 8; k++) {
      const u = k / 8;
      const x = 100 + (258 - 100) * u - 3 * Math.cos(AXIS);
      const z = -11.2 + (-96.2 + 11.2) * u - 3 * Math.sin(AXIS);
      b.cylinder(x, DECK_Y, z, 0.14, 0.09, 5, STEEL, { n: 4 });
      b.light(x, DECK_Y + 5.2, z, LAMP, 2.2);
    }
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(false, ctx);
}

export const lod = {
  distance: 1400,
  far: (ctx) => construct(true, ctx),
};

/** rebuilt when the terrain arrives (the landward ribbon windows stop above the bank) */
export function signature(ctx) {
  return pierCuts(ctx).map((e) => (e ? e.cut.join('') : '')).join('/').replace(/0/g, '');
}

export const colliders = polyCollider(PIER, FOOT, DECK_Y);
export const beacon = { x: 0, y: 56, z: 0 };
