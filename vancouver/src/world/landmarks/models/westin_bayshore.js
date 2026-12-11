// Westin Bayshore, 1601 Bayshore Drive on Coal Harbour: the white 1970 hotel tower (59.7 m, about
// twenty floors) with a continuous balcony band on every floor wrapped round dark recessed glass, a
// recessed dark mechanical crown under a thin white cap, and the low white wing that runs from its
// south-west face towards the marina and Bayshore Drive.
// Massing from the generic data it replaces (cleared by two small "clear" circles on their centroids):
// tower:towers:16:16 (a 35 x 35 m diamond on the downtown grid with a projecting bay on the north-west and
// south-east faces, 59.7 m) and major:6_11:0:340 (the 10.7 m wing; its north-east wall is the tower's
// south-west face). Outlines are the LiDAR rings in world axes minus the origin (the tower centroid).
// About 1,900 triangles near, ~200 far.
// Frame: world axes (+x east, +z south), no yaw.
import { Builder, polyCollider } from '../kit.js';

export const id = 'westin_bayshore';

const WHITE = 0xe8e6df;
const WHITE_SHADE = 0xd2d0c8;
const SOFFIT = 0xbdbbb3;
const GLASS = 0x2c3742;
const GLASS_DARK = 0x1e252c;
const CROWN = 0x30363c;
const ROOF = 0x8d8e8b;
const WARM = [1.0, 0.8, 0.5];

// tower outline (balcony edge), local metres
const TOWER = [[17.5, -0.5], [-0.2, -17.7], [-4.8, -13.1], [-6.8, -15.1], [-15.5, -6.3], [-13.1, -4], [-17.5, 0.4],
  [0.2, 17.5], [4.5, 13], [6.9, 15.3], [15.4, 6.6], [12.9, 4.2]];
// low wing (10.7 m); edge 14 ([16.5, 33.4] -> [-22.6, -4.6]) is the wall shared with the tower
const WING = [[-35.4, 46.8], [-26, 55.9], [-23, 52.9], [24.6, 99.1], [29, 94.6], [-23.3, 43.9], [-16, 36.4], [-12.5, 39.9],
  [-7.1, 34.4], [33.5, 73.7], [34.1, 73.2], [31, 70.3], [48.4, 52.5], [22.4, 27.3], [16.5, 33.4], [-22.6, -4.6],
  [-26.2, -1], [-22.6, 2.5], [-54.4, 34.9], [-38.6, 50.1]];
const WING_SHARED = 14;
const WING_TOP = 10.7;

const LOBBY_TOP = 6.0;
const FLOOR_H = 2.75;
const FLOORS = 18; // balcony floors, 6.0 -> 55.5 m
const BAND_H = 1.05; // slab + solid balustrade
const ROOM_TOP = LOBBY_TOP + FLOORS * FLOOR_H; // 55.5
const ROOF_SLAB = [ROOM_TOP, ROOM_TOP + 0.8];
const MECH_TOP = 58.9;
const TOP = 59.7;

const signedArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
};

/** polygon offset inwards by d (mitred corners; fine for these outlines) */
function inset(poly, d) {
  const n = poly.length;
  const s = Math.sign(signedArea(poly));
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(-dz / l) * s, (dx / l) * s];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i - 1 + n) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

const CORE = inset(TOWER, 1.5); // glass line behind the balconies
const LOBBY = inset(TOWER, 1.1);
const MECH = inset(TOWER, 2.6);
const CAP = inset(TOWER, 1.9);

/** lowest terrain under the tower and wing (relative to the origin), minus a footing */
function footY(ctx) {
  let m = 0;
  for (const p of TOWER.concat(WING)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 1.5;
}

const ROW_Y0 = 1.2; // the wing's window rows: 1.2 -> 9.4 m in three floors
const ROW_H = (WING_TOP - 1.3 - ROW_Y0) / 3;
const PIECE = 6; // wall pieces of at most 6 m step with the ground (the same pieces as groundWalls)

/**
 * Street-level ground at local (x, z): the terrain at the wall and 0.5 / 1 m out along (nx, nz), or a road /
 * sidewalk surface drawn there when the roads are loaded (the highest of these), relative to the origin.
 */
function groundFn(ctx) {
  const roads = ctx.roads && ctx.roads.surfaceAt ? ctx.roads : null;
  const gy = ctx.groundY || 0;
  const tmp = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
  return (x, z, nx = 0, nz = 0) => {
    let g = -Infinity;
    for (const d of [0, 0.5, 1]) {
      const px = x + nx * d;
      const pz = z + nz * d;
      const h = ctx.heightAt(px, pz);
      if (h > g) g = h;
      if (!roads) continue;
      const [wx, wz] = ctx.toWorld(px, pz);
      try {
        if (roads.surfaceAt(wx, wz, h + gy + 0.5, tmp) && tmp.y - gy > g) g = tmp.y - gy;
      } catch {
        /* roads not ready */
      }
    }
    return g;
  };
}

/**
 * Wing windows that step with the ground: every edge except the one shared with the tower is cut into
 * pieces of at most PIECE m; each piece keeps the three floor rows that start at least 0.2 m above the
 * highest ground along it (window heads stay on the floor grid). Where the ground has risen more than
 * 2.2 m under the first kept row (the uphill side towards Georgia / Cardero), an at-grade glass storefront
 * fills the gap from just above the pavement. A stone base course steps with the lowest window.
 */
function wingWindows(b, ctx, foot) {
  const g = groundFn(ctx);
  const ccw = signedArea(WING) < 0;
  for (let i = 0; i < WING.length; i++) {
    if (i === WING_SHARED) continue;
    const p = ccw ? WING[i] : WING[(i + 1) % WING.length];
    const q = ccw ? WING[(i + 1) % WING.length] : WING[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 4) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const nx = -uz; // outward normal of windowWall(p, q)
    const nz = ux;
    const parts = edgePieces(ctx, p, q);
    const tops = []; // base course top / bottom per piece
    const bots = [];
    const ends = [];
    for (let j = 0; j < parts.length; j++) {
      const [A, C] = parts[j];
      const pl = Math.hypot(C[0] - A[0], C[1] - A[1]);
      const steps = Math.max(2, Math.ceil(pl));
      let hi = -Infinity;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        hi = Math.max(hi, g(A[0] + (C[0] - A[0]) * t, A[1] + (C[1] - A[1]) * t, nx, nz));
      }
      const first = Math.max(0, Math.ceil((hi + 0.2 - ROW_Y0) / ROW_H - 1e-6));
      const y0 = ROW_Y0 + first * ROW_H;
      const cols = Math.max(1, Math.round(pl / 3.2));
      const seed = 40 + i * 7 + j;
      if (first < 3) b.windowWall(A, C, y0, WING_TOP - 1.3, WHITE, { style: 'ribbon', cols, rows: 3 - first, lit: 0.35, seed });
      let yb = y0; // lowest glass of the piece
      if (y0 - hi > 2.2) {
        const s0 = hi + 0.3;
        b.windowWall(A, C, s0, y0 - 0.15, GLASS_DARK, { style: 'curtain', cols: Math.max(1, Math.round(pl / 2.4)), rows: 1, lit: 0.6, seed: seed + 100 });
        yb = s0;
      }
      tops.push(yb - 0.12);
      bots.push(lowest(ctx, A, C) - 0.45); // 0.15 m above the bottom of the wall piece behind it
      ends.push([A, C]);
    }
    baseCourse(b, ends, tops, bots, SOFFIT, ux, uz, nx, nz);
  }
}

/**
 * Stone base course 0.12 m proud of the wall along one edge, on piece j from bots[j] (0.5 m under the lowest
 * ground along it) to tops[j] (just under its glass), so it steps with the street. End caps only where a
 * piece stands higher than its neighbour (no coplanar caps).
 */
function baseCourse(b, ends, tops, bots, color, ux, uz, nx, nz) {
  const off = 0.12;
  const o = (P) => [P[0] + nx * off, P[1] + nz * off];
  const top = (k) => (k >= 0 && k < ends.length && tops[k] > bots[k] + 0.05 ? tops[k] : -Infinity);
  for (let j = 0; j < ends.length; j++) {
    const [A, C] = ends[j];
    const yt = tops[j];
    const y0 = bots[j];
    if (yt <= y0 + 0.05) continue;
    const Ao = o(A);
    const Co = o(C);
    b.quad([Ao[0], y0, Ao[1]], [Co[0], y0, Co[1]], [Co[0], yt, Co[1]], [Ao[0], yt, Ao[1]], color, { out: [nx, 0, nz] });
    b.quad([A[0], yt, A[1]], [C[0], yt, C[1]], [Co[0], yt, Co[1]], [Ao[0], yt, Ao[1]], color, { out: [0, 1, 0] });
    const ya = Math.max(y0, top(j - 1));
    const yc = Math.max(y0, top(j + 1));
    if (yt > ya + 0.01) b.quad([A[0], ya, A[1]], [Ao[0], ya, Ao[1]], [Ao[0], yt, Ao[1]], [A[0], yt, A[1]], color, { out: [-ux, 0, -uz] });
    if (yt > yc + 0.01) b.quad([C[0], yc, C[1]], [Co[0], yc, Co[1]], [Co[0], yt, Co[1]], [C[0], yt, C[1]], color, { out: [ux, 0, uz] });
  }
}

/** lowest terrain along a -> c (sampled every metre), for the bottom of a base course */
function lowest(ctx, a, c) {
  return span(ctx, a, c)[0];
}

/** [lowest, highest] terrain along a -> c, sampled every metre */
function span(ctx, a, c) {
  const k = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1])));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= k; i++) {
    const h = ctx.heightAt(a[0] + ((c[0] - a[0]) * i) / k, a[1] + ((c[1] - a[1]) * i) / k);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return [lo, hi];
}

/**
 * An edge p -> q cut into pieces of at most PIECE m, halved again (down to 1.5 m) wherever the terrain along
 * a piece varies by more than 0.8 m, so a piece's wall bottom (0.6 m under its lowest ground) is never deep
 * under its uphill end. groundWalls and wingWindows use the same pieces.
 */
function edgePieces(ctx, p, q) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const k = Math.max(1, Math.ceil(len / PIECE));
  const out = [];
  const cut = (A, C, l) => {
    const [lo, hi] = span(ctx, A, C);
    if (hi - lo > 0.8 && l > 3) {
      const M = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2];
      cut(A, M, l / 2);
      cut(M, C, l / 2);
    } else out.push([A, C]);
  };
  for (let j = 0; j < k; j++) {
    cut([p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k], [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k], len / k);
  }
  return out;
}

/**
 * Walls that follow the ground: every edge of `poly` cut into edgePieces, each from 0.6 m under
 * the lowest terrain along it up to yTop, so no corner of the building stands metres under an uphill pavement
 * (the storeys above start at yTop).
 */
function groundWalls(b, ctx, poly, yTop, color) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    const nx = -(q[1] - p[1]) / len;
    const nz = (q[0] - p[0]) / len;
    for (const [A, C] of edgePieces(ctx, p, q)) {
      const y0 = lowest(ctx, A, C) - 0.6;
      if (y0 >= yTop - 0.05) continue;
      b.quad([A[0], y0, A[1]], [C[0], y0, C[1]], [C[0], yTop, C[1]], [A[0], yTop, A[1]], color, { out: [nx, 0, nz] });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // low wing: white walls, ribbon windows, grey roof behind a white fascia
  if (detailed) {
    // walls from just under the ground of each piece (the lot rises 5 m towards Georgia St), and a solid
    // core 0.3 m inside them from 1.55 to 3.1 m that keeps the wing a closed footprint where the uphill walls
    // start higher (hidden: inside the walls on the low side, under the ground on the high side)
    groundWalls(b, ctx, WING, WING_TOP - 0.9, WHITE);
    b.prism(inset(WING, 0.3), 1.55, 3.1, WHITE, { bottom: false });
  } else {
    b.prism(WING, foot, WING_TOP - 0.9, WHITE, { top: false });
  }
  b.prism(WING, WING_TOP - 0.9, WING_TOP, WHITE_SHADE, { top: ROOF });
  if (detailed) wingWindows(b, ctx, foot);

  if (!detailed) {
    b.prism(TOWER, foot, ROOM_TOP + 0.8, WHITE, { top: false });
    b.windowRing(TOWER, LOBBY_TOP, ROOM_TOP, WHITE, { style: 'ribbon', bay: 3.5, rows: FLOORS, lit: 0.4, minLen: 3, seed: 3 });
    b.prism(MECH, ROOM_TOP + 0.8, MECH_TOP, CROWN, { top: false });
    b.prism(CAP, MECH_TOP, TOP, WHITE, { top: ROOF });
    b.bakeAO({ ground: 0, height: 8, base: 0.8 });
    return b.toObject(id + ':far');
  }

  // lobby floors: dark glass set back under the first balcony
  b.prism(LOBBY, foot, LOBBY_TOP, GLASS_DARK, { top: false });
  b.windowRing(LOBBY, 0.3, LOBBY_TOP - 0.4, GLASS_DARK, { style: 'curtain', bay: 2.4, rows: 1, lit: 0.6, minLen: 2.5, seed: 1 });
  // the glass line of the room floors
  b.prism(CORE, LOBBY_TOP, ROOM_TOP, GLASS, { top: false });
  b.windowRing(CORE, LOBBY_TOP, ROOM_TOP, GLASS, { style: 'curtain', bay: 3.1, rows: FLOORS, lit: 0.45, minLen: 2.5, seed: 5 });
  // a continuous white balcony band on every floor (slab + solid balustrade), shadowed soffit below
  for (let k = 0; k < FLOORS; k++) {
    const y = LOBBY_TOP + k * FLOOR_H;
    b.prism(TOWER, y, y + BAND_H, WHITE, { top: WHITE_SHADE, bottom: SOFFIT });
  }
  // roof slab, recessed dark mechanical floor, thin white cap, roof plant
  b.prism(TOWER, ROOF_SLAB[0], ROOF_SLAB[1], WHITE, { top: WHITE_SHADE, bottom: SOFFIT });
  b.prism(MECH, ROOF_SLAB[1], MECH_TOP, CROWN, { top: false });
  b.windowRing(MECH, ROOF_SLAB[1] + 0.4, MECH_TOP - 0.5, CROWN, { style: 'ribbon', bay: 4, rows: 1, lit: 0.2, minLen: 3, seed: 9 });
  b.prism(CAP, MECH_TOP, TOP, WHITE, { top: ROOF });
  b.box(-1.5, TOP, 1.0, 7, 2.2, 5, WHITE_SHADE);
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });

  b.ao = false;
  for (const [x, z] of [[17.5, -0.5], [-0.2, -17.7], [-17.5, 0.4], [0.2, 17.5]]) b.light(x * 0.92, LOBBY_TOP - 0.6, z * 0.92, WARM, 3);
  b.light(-1.5, TOP + 2.6, 1.0, [1.0, 0.15, 0.1], 2.5, { kind: 'blink', period: 2.4 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain and the roads arrive (the footing and the window steps follow the ground) */
export function signature(ctx) {
  const lm = ctx.landmark;
  const r = ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
  return Math.round(footY(ctx)) + ':' + r;
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(TOWER, f, LOBBY_TOP), ...polyCollider(WING, f, WING_TOP)];
}

export const beacon = { x: 0, y: TOP + 6, z: 0 };
