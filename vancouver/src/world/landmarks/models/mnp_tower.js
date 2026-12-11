// MNP Tower, 1021 W Hastings (2014): a slender 35-storey office tower of blue glass whose long west
// face bows outward in a smooth curve, on a low glass lobby, next to the Marine Building.
// Plan (the curved part above a 9.6 m lobby base) and the 144 m roof from the generic parts it
// replaces; world axes, origin at the tower. The Marine Building next door is its own landmark.
import { Builder, polyCollider } from '../kit.js';

export const id = 'mnp_tower';

const GLASS = 0x3f6f9f;
const GLASS_D = 0x2f5680;
const MULLION = 0x6d8fb6;
const LOBBY_W = 0xbfc3c4;
const ROOF = 0x8d9196;
const LOBBY = [0.95, 0.82, 0.6];

// local metres, origin -18044, -8632
const TOWER = [[10.3, 1.8], [16.4, -16.6], [12.9, -18.7], [1.3, -16.1], [-3.8, -14.2], [-8.6, -11.5], [-13, -6.7], [-16.1, -0.4],
  [-17.6, 7], [-16.7, 9.9], [-12, 13.6], [-6.5, 16.1], [1.5, 17.6], [8.4, 17.5], [9.6, 16.3]];
// east lobby annex (the 9.6 m base part outside the tower); the stale 58.9 m part that overlapped the
// tower's south half is cleared and left as the forecourt
const ANNEX = [[16.4, -16.6], [28.3, -15.1], [17.2, 10.4], [10.04, 7.2], [10.3, 1.8]];
const BASE = TOWER.slice(1).concat([ANNEX[3], ANNEX[2], ANNEX[1]]); // whole ground outline (collider)
const BASE_H = 9.6;
const ROOF_Y = 144;

/** polygon pushed out by d (mitred), any winding */
function offset(poly, d) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const s = a2 > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (p, q) => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i - 1 + n) % n], p);
    const b = nrm(p, poly[(i + 1) % n]);
    const m = [a[0] + b[0], a[1] + b[1]];
    const k = (a[0] * m[0] + a[1] * m[1]) || 1;
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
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

/**
 * The annex's tall lobby glass, stepping with the street (the corner falls 2.8 m towards Hastings): every
 * annex wall of 3 m or more is cut into pieces of at most 6 m; each piece's sill sits 0.3 m above the highest
 * pavement along it and the head stays level under the roof fascia.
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

function lobbyGlass(b, ctx, foot) {
  const g = groundFn(ctx);
  let a2 = 0;
  for (let i = 0; i < ANNEX.length; i++) {
    const p = ANNEX[i];
    const q = ANNEX[(i + 1) % ANNEX.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = ANNEX.length;
  const head = BASE_H - 1.2;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? ANNEX[i] : ANNEX[(i + 1) % n];
    const q = a2 < 0 ? ANNEX[(i + 1) % n] : ANNEX[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 3) continue;
    const nx = -(q[1] - p[1]) / len; // outward normal of windowWall(p, q)
    const nz = (q[0] - p[0]) / len;
    const k = Math.max(1, Math.ceil(len / 6)); // the same pieces as groundWalls
    const tops = [];
    const bots = [];
    const ends = [];
    for (let j = 0; j < k; j++) {
      const A = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const C = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const steps = Math.max(2, Math.ceil(len / k));
      let hi = -Infinity;
      for (let s = 0; s <= steps; s++) hi = Math.max(hi, g(A[0] + ((C[0] - A[0]) * s) / steps, A[1] + ((C[1] - A[1]) * s) / steps, nx, nz));
      const y0 = hi + 0.3;
      tops.push(y0 - 0.12);
      bots.push(Math.max(foot, lowest(ctx, A, C) - 0.45)); // 0.15 m above the bottom of the wall piece behind it
      ends.push([A, C]);
      if (head - y0 < 2) continue;
      b.windowWall(A, C, y0, head, LOBBY_W, { style: 'curtain', cols: Math.max(1, Math.round(len / k / 4)), rows: 1, lit: 0.85, seed: 9 + i * 5 + j, night: LOBBY });
    }
    baseCourse(b, ends, tops, bots, ROOF, (q[0] - p[0]) / len, (q[1] - p[1]) / len, nx, nz);
  }
}

/**
 * Walls that follow the ground: every edge of `poly` cut into pieces of at most `seg` m, each from 0.6 m under
 * the lowest terrain along it up to yTop, so no corner of the building stands metres under an uphill pavement
 * (the storeys above start at yTop).
 */
function groundWalls(b, ctx, poly, yTop, color, seg = 6) {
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
    const k = Math.max(1, Math.ceil(len / seg));
    for (let j = 0; j < k; j++) {
      const A = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const C = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const y0 = lowest(ctx, A, C) - 0.6;
      if (y0 >= yTop - 0.05) continue;
      b.quad([A[0], y0, A[1]], [C[0], y0, C[1]], [C[0], yTop, C[1]], [A[0], yTop, A[1]], color, { out: [nx, 0, nz] });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // the tower floats over a recessed glass lobby; the east annex holds the lobby to the street
  if (detailed) {
    groundWalls(b, ctx, ANNEX, BASE_H - 0.6, LOBBY_W);
    b.prism(ANNEX, BASE_H - 0.6, BASE_H, LOBBY_W, { top: ROOF });
  } else {
    b.prism(ANNEX, foot, BASE_H, LOBBY_W, { top: ROOF });
  }
  b.prism(offset(TOWER, -1.6), foot, BASE_H, GLASS_D, { top: false, emissive: detailed ? [0.5, 0.42, 0.3] : undefined });
  b.prism(TOWER, BASE_H, ROOF_Y, GLASS, { top: ROOF, bottom: LOBBY_W });
  // floor-edge bands every five floors and a glass screen above the roof
  const ring = offset(TOWER, 0.25);
  if (detailed) {
    for (let y = BASE_H + 20; y < ROOF_Y - 8; y += 20) b.prism(ring, y, y + 0.6, MULLION, { top: MULLION, bottom: GLASS_D });
  }
  b.prism(offset(TOWER, 0.12), ROOF_Y, ROOF_Y + 4.5, GLASS_D, { top: MULLION, holes: [offset(TOWER, -0.5)] });
  b.box(-2, ROOF_Y, 0, 14, 3.2, 12, ROOF, { top: ROOF });
  if (detailed) {
    b.windowRing(TOWER, BASE_H + 1.2, ROOF_Y - 0.8, MULLION, { style: 'curtain', bay: 2.8, rows: 32, lit: 0.45, minLen: 2, seed: 5 });
    lobbyGlass(b, ctx, foot);
  }
  b.bakeAO({ ground: foot, height: 10, base: 0.8 });
  b.ao = false;
  if (detailed) {
    for (const i of [1, 5, 8, 12]) b.light(TOWER[i][0], ROOF_Y + 4.6, TOWER[i][1], [0.75, 0.85, 1.0], 3);
  }
  b.light(-2, ROOF_Y + 3.6, 0, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.0 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain and the roads arrive (the footing and the lobby glass follow the ground) */
export function signature(ctx) {
  const lm = ctx.landmark;
  const r = ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
  return Math.round(footY(ctx)) + ':' + r;
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 6);
}

export const beacon = { x: 0, y: 152, z: 0 };
