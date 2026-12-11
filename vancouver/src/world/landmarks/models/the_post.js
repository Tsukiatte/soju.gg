// The Post, 349 W Georgia St (block of W Georgia, Homer, Dunsmuir and Hamilton): the 1958 Main Post
// Office, a full-block seven-storey International Style building in pale precast with long window
// bands, converted to offices with two glass office towers standing on its roof and a planted roof
// park between them.
// Massing from the generic buildings it replaces (Overture group 30): podium part 97 to 27.2 m and the
// plans of the two towers (parts 98, 99). The LiDAR caught the towers mid-construction (70.4 m and
// 39.8 m); here they are finished, 22 and 21 storeys above the podium: about 106 m (Dunsmuir side) and
// 100 m (Georgia side). Which of the two is the taller one is an assumption.
// Frame: yaw 45 deg (downtown grid). Local +z points south-west to W Georgia St, -z north-east to
// Dunsmuir St, -x north-west to Homer St, +x south-east to Hamilton St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'the_post';
export const yaw = Math.PI / 4;

const PRECAST = 0xd8d4c8;
const PRECAST_DARK = 0xb9b4a7;
const BAND = 0x3f4a52;
const GLASS = 0x6d8ea0;
const GLASS_B = 0x7f9fb0;
const FRAME = 0xc9ced0;
const GREEN = 0x5f8b3e;
const GREEN_DARK = 0x46702c;
const PATH = 0xc2b9a3;
const ROOF = 0x8a8c8b;
const WARM = [1.0, 0.82, 0.55];

const PODIUM = [[-40, -67.6], [-38.6, 68.6], [39.1, 68.2], [39.3, -68.4]]; // part 97
const POD_TOP = 27.2;
const NORTH = [[-39.1, -66.8], [-39.2, -31], [-37.5, -31], [-37.8, -26.4], [-33.3, -26.5], [-33.4, -21.8], [32.9, -22.6],
  [32.4, -27.3], [36.7, -28.2], [36.4, -31.6], [38.6, -31.7], [38.8, -59.8], [36.4, -59.6], [36.8, -63.8], [34.9, -63.6],
  [34.9, -66.6]]; // part 98
const NORTH_TOP = 106;
const SOUTH = [[-33.7, 33.2], [-33.7, 37.8], [-36.8, 38], [-37.4, 62.7], [-34.9, 62.6], [-34.9, 66.1], [37.5, 65.9],
  [36.2, 33.1]]; // part 99
const SOUTH_TOP = 100;
const PLINTH = 4.8; // recessed ground floor height
const SHOP_HEAD = 4.4; // shopfront head (the glass steps with the street below it)
const CANOPY_W = 24;

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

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

/** highest street-level ground along a -> c (sampled every metre), with the outward normal n */
function highest(g, a, c, n) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const k = Math.max(2, Math.ceil(len));
  let m = -Infinity;
  for (let i = 0; i <= k; i++) m = Math.max(m, g(a[0] + ((c[0] - a[0]) * i) / k, a[1] + ((c[1] - a[1]) * i) / k, n[0], n[1]));
  return m;
}

/**
 * The glazed ground floor, stepping with the streets (the block falls 4.8 m from Homer / Dunsmuir to
 * Hamilton / Georgia): every podium wall is cut into pieces of about 8 m; each piece's sill sits 0.3 m above
 * the highest pavement along it and its head stays at SHOP_HEAD (at least 2 m of glass, never into the
 * precast above). On the low side the glass runs down to the pavement in two rows (a full-height lobby
 * front) instead of leaving a blank dark wall.
 */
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
  const k = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1])));
  let m = Infinity;
  for (let i = 0; i <= k; i++) m = Math.min(m, ctx.heightAt(a[0] + ((c[0] - a[0]) * i) / k, a[1] + ((c[1] - a[1]) * i) / k));
  return m;
}

function shopfronts(b, ctx, foot) {
  const g = groundFn(ctx);
  let a2 = 0;
  for (let i = 0; i < PODIUM.length; i++) {
    const p = PODIUM[i];
    const q = PODIUM[(i + 1) % PODIUM.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = PODIUM.length;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? PODIUM[i] : PODIUM[(i + 1) % n];
    const q = a2 < 0 ? PODIUM[(i + 1) % n] : PODIUM[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const nrm = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len]; // outward normal of windowWall(p, q)
    const k = Math.max(1, Math.round(len / 8));
    const tops = [];
    const bots = [];
    const ends = [];
    for (let j = 0; j < k; j++) {
      const A = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const C = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const y0 = highest(g, A, C, nrm) + 0.3;
      const y1 = Math.min(PLINTH - 0.15, Math.max(SHOP_HEAD, y0 + 2.0));
      tops.push(y0 - 0.12);
      bots.push(Math.max(foot, lowest(ctx, A, C) - 0.5));
      ends.push([A, C]);
      if (y1 - y0 < 1.2) continue;
      b.windowWall(A, C, y0, y1, BAND, { style: 'curtain', cols: Math.max(1, Math.round(len / k / 6)), rows: y1 - y0 > 5.5 ? 2 : 1, lit: 0.7, seed: 1 + i * 17 + j });
    }
    baseCourse(b, ends, tops, bots, PRECAST_DARK, (q[0] - p[0]) / len, (q[1] - p[1]) / len, nrm[0], nrm[1]);
  }
}

/** height of the Georgia St entrance canopy: 5.6 m clear of the highest pavement under it */
function canopyY(ctx) {
  const g = groundFn(ctx);
  let m = -Infinity;
  for (let x = -CANOPY_W / 2; x <= CANOPY_W / 2; x += 1) for (const z of [68.8, 70, 71.3]) m = Math.max(m, g(x, z));
  return Math.max(5.2, m + 5.6);
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // 1958 post office: dark glazed ground floor, pale precast body with window bands, thin cornice
  b.prism(PODIUM, foot, PLINTH, BAND, { top: false });
  b.prism(PODIUM, PLINTH, POD_TOP - 1, PRECAST, { top: false });
  b.prism(PODIUM, POD_TOP - 1, POD_TOP, PRECAST_DARK, { top: GREEN });
  if (detailed) {
    shopfronts(b, ctx, foot);
    b.windowRing(PODIUM, PLINTH + 1.2, POD_TOP - 1.6, PRECAST, { style: 'ribbon', bay: 3.2, rows: 6, lit: 0.4, minLen: 4, seed: 3 });
    // precast pilasters every 9.5 m on the long Homer / Hamilton walls and the street ends
    for (let z = -63; z <= 64; z += 9.5) {
      const xw = -40 + (1.4 * (z + 67.6)) / 136.2; // Homer wall at this z
      const xe = 39.3 - (0.2 * (z + 68.4)) / 136.6; // Hamilton wall
      b.box(xw - 0.25, PLINTH, z, 0.8, POD_TOP - 1 - PLINTH, 0.9, PRECAST_DARK, { top: false });
      b.box(xe + 0.25, PLINTH, z, 0.8, POD_TOP - 1 - PLINTH, 0.9, PRECAST_DARK, { top: false });
    }
    // roof park between the towers: paths, planters, trees
    b.box(0, POD_TOP + 0.15, 5, 8, 0.25, 50, PATH);
    b.box(0, POD_TOP + 0.15, 5, 60, 0.35, 6, PATH);
    for (const [x, z] of [[-26, -8], [-14, 18], [-25, 22], [14, -10], [26, 14], [20, 24], [-8, -14], [8, 24]]) {
      b.cylinder(x, POD_TOP, z, 0.25, 0.25, 2.4, 0x5a4632, { n: 4 });
      b.cylinder(x, POD_TOP + 2.2, z, 2.4, 0.3, 4.2, GREEN_DARK, { n: 6 });
    }
    // Georgia St entrance canopy (5.6 m clear of the sloping pavement)
    const cy = canopyY(ctx);
    b.box(0, cy, 69.8, CANOPY_W, 0.5, 3, FRAME, { emissive: [0.3, 0.28, 0.22] });
    b.light(0, cy - 0.8, 70.5, WARM, 8);
  }

  // the two office towers on the roof
  const tower = (poly, top, glass, seed) => {
    b.prism(poly, POD_TOP, top - 1.2, glass, { top: false });
    b.prism(poly, top - 1.2, top, FRAME, { top: ROOF });
    if (detailed) b.windowRing(poly, POD_TOP + 0.6, top - 1.5, glass, { style: 'curtain', bay: 3.0, rows: Math.round((top - POD_TOP) / 3.6), lit: 0.45, minLen: 1.5, seed });
  };
  tower(NORTH, NORTH_TOP, GLASS, 11);
  tower(SOUTH, SOUTH_TOP, GLASS_B, 21);
  // plant screens
  b.box(0, NORTH_TOP, -44, 30, 3.5, 16, FRAME, { top: ROOF });
  b.box(0, SOUTH_TOP, 50, 24, 3, 14, FRAME, { top: ROOF });
  b.bakeAO({ ground: foot, height: 8, base: 0.8 });
  b.light(0, NORTH_TOP + 4, -44, [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 3.3 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain and the roads arrive (the footing and the shopfront steps follow the ground) */
export function signature(ctx) {
  const lm = ctx.landmark;
  const r = ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
  return Math.round(footY(ctx)) + ':' + r;
}

export function colliders(ctx) {
  return polyCollider(PODIUM, footY(ctx), 6);
}

export const beacon = { x: 0, y: NORTH_TOP + 12, z: -44 };
