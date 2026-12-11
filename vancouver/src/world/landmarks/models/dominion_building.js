// Dominion Building (1910), 207 W Hastings St at Cambie, facing Victory Square: thirteen storeys of
// dark red brick over a cream terracotta base, a cream top storey and cornice, and the curved dark
// Second Empire mansard roof with a row of dormers. Briefly the tallest commercial building in the
// British Empire. Footprint traced from the generic part it replaces (irregular lot, light well on
// the lane side); the scan reads 45 m at the roof and 48 m at the rooftop structure.
// World axes (+x east, +z south); origin = (-17465, -8115).
import { Builder, polyCollider } from '../kit.js';

export const id = 'dominion_building';

const BRICK = 0x8c3f30;
const BRICK_DARK = 0x763427;
const TERRA = 0xe4d6b0;
const TERRA_DARK = 0xc9b993;
const ROOF = 0x46484c;
const ROOF_DARK = 0x37393d;
const COPPER = 0x5d8c78;
const GLASS = 0x2a2f35;
const WARM = [1.0, 0.8, 0.5];

const PLAN = [[3.3, -13.2], [-2.4, -7.4], [0.1, -4.9], [-6.9, 2.3], [-9.4, -0.2], [-16.7, 7.4], [2.4, 26.8], [6.0, 26.3], [14.1, -3.2]];
const ROOFTOP = [[-0.4, 1.4], [-8.1, 9.2], [-3.9, 13.4], [3.6, 5.5]]; // stair / lift house on the roof
const BASE_TOP = 9.0; // two storeys of terracotta
const WALL_FOOT = 2.6; // below this the walls follow the ground piece by piece (the lot rises 3.3 m)
const BRICK_TOP = 36.0;
const WALL_TOP = 39.0; // cream top storey
const CORNICE_TOP = 40.2;
// curved mansard: [height, scale of the plan about its centre]
const MANSARD = [[CORNICE_TOP, 1.0], [43.5, 0.975], [46.5, 0.915], [49.0, 0.8]];
const ROOF_TOP = 49.0;

const CX = PLAN.reduce((s, p) => s + p[0], 0) / PLAN.length;
const CZ = PLAN.reduce((s, p) => s + p[1], 0) / PLAN.length;
const scaled = (k) => PLAN.map(([x, z]) => [CX + (x - CX) * k, CZ + (z - CZ) * k]);

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function offset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of PLAN) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** dormers along every long edge of the mansard, facing out */
function dormers(b) {
  const poly = scaled(0.982);
  const s = signedArea(poly) > 0 ? 1 : -1;
  const y = 41.2;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 7) continue;
    const nx = (s * dz) / len;
    const nz = (-s * dx) / len;
    const rot = Math.atan2(nx, nz);
    const count = Math.floor((len - 2) / 3.4);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const x = a[0] + dx * t - nx * 0.5;
      const z = a[1] + dz * t - nz * 0.5;
      b.box(x, y, z, 1.6, 2.4, 2.0, TERRA_DARK, { rotY: rot, top: false });
      b.box(x, y + 2.4, z, 1.9, 0.9, 2.3, COPPER, { rotY: rot, taper: [0.1, 1] });
      b.box(x, y + 0.4, z, 0.9, 1.5, 2.16, GLASS, { rotY: rot, emissive: WARM });
    }
  }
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
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `run` metres; each run's sill sits `sill` above the highest pavement along it (sampled every metre at and
 * just outside the wall, sidewalks included) and its head stays at `head` (at least `minH` of glass, never
 * above `o.cap`), so no shopfront sinks into an uphill pavement. With `o.base` (a colour) and `o.foot`, a
 * stone base course 0.12 m proud of the wall runs from 0.5 m under the lowest ground of each run (not above
 * `o.foot`) up to just under its sill and steps with it (end caps only where a run stands higher than its
 * neighbour).
 */
function streetWindows(b, ctx, poly, head, color, o = {}) {
  const g = groundFn(ctx);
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
    if (len < (o.minLen ?? 3)) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const nx = -uz; // outward normal of windowWall(A, C)
    const nz = ux;
    const runs = Math.max(1, Math.round(len / (o.run ?? 8)));
    const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const tops = [];
    const bots = [];
    for (let r = 0; r < runs; r++) {
      const steps = Math.max(2, Math.ceil(len / runs));
      let gm = -Infinity;
      let lo = Infinity;
      for (let s = 0; s <= steps; s++) {
        const m = at((r + s / steps) / runs);
        gm = Math.max(gm, g(m[0], m[1], nx, nz));
        lo = Math.min(lo, ctx.heightAt(m[0], m[1]));
      }
      bots.push(Math.max(o.foot ?? -Infinity, lo - 0.5));
      const y0 = gm + (o.sill ?? 0.4);
      const y1 = Math.min(o.cap ?? Infinity, Math.max(head, y0 + (o.minH ?? 2.2)));
      tops.push(y0 - 0.12);
      if (y1 - y0 < 1.2) continue;
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3.2)));
      b.windowWall(at(r / runs), at((r + 1) / runs), y0, y1, color, { ...o, cols, rows: y1 - y0 > 6 ? 2 : 1, seed: (o.seed ?? 0) + i * 7 + r });
    }
    if (o.base == null) continue;
    const off = 0.12;
    const top = (k) => (k >= 0 && k < runs && tops[k] > bots[k] + 0.05 ? tops[k] : -Infinity);
    for (let r = 0; r < runs; r++) {
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      const Ao = [A[0] + nx * off, A[1] + nz * off];
      const Co = [C[0] + nx * off, C[1] + nz * off];
      const yb = tops[r];
      const f = bots[r];
      if (yb <= f + 0.05) continue;
      b.quad([Ao[0], f, Ao[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [nx, 0, nz] });
      b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
      const ya = Math.max(f, top(r - 1));
      const yc = Math.max(f, top(r + 1));
      if (yb > ya + 0.01) b.quad([A[0], ya, A[1]], [Ao[0], ya, Ao[1]], [Ao[0], yb, Ao[1]], [A[0], yb, A[1]], o.base, { out: [-ux, 0, -uz] });
      if (yb > yc + 0.01) b.quad([C[0], yc, C[1]], [Co[0], yc, Co[1]], [Co[0], yb, Co[1]], [C[0], yb, C[1]], o.base, { out: [ux, 0, uz] });
    }
  }
}

/** lowest terrain along a -> c (sampled every metre), for the bottom of a base course */
function lowest(ctx, a, c) {
  const k = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1])));
  let m = Infinity;
  for (let i = 0; i <= k; i++) m = Math.min(m, ctx.heightAt(a[0] + ((c[0] - a[0]) * i) / k, a[1] + ((c[1] - a[1]) * i) / k));
  return m;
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

  if (detailed) {
    groundWalls(b, ctx, PLAN, WALL_FOOT, TERRA, 3);
    b.prism(PLAN, WALL_FOOT, BASE_TOP, TERRA, { top: false });
  } else {
    b.prism(PLAN, foot, BASE_TOP, TERRA, { top: false });
  }
  b.prism(PLAN, BASE_TOP, BRICK_TOP, BRICK, { top: false });
  b.prism(PLAN, BRICK_TOP, WALL_TOP, TERRA, { top: false });
  b.prism(offset(PLAN, 0.6), WALL_TOP, CORNICE_TOP, TERRA, { top: TERRA_DARK });
  if (detailed) {
    b.prism(offset(PLAN, 0.3), BASE_TOP - 0.2, BASE_TOP + 0.7, TERRA_DARK, { top: false });
    streetWindows(b, ctx, PLAN, 4.0, GLASS, { style: 'curtain', bay: 3.2, lit: 0.6, minLen: 3.4, seed: 2, base: TERRA_DARK, foot, minH: 2.0, cap: 4.65, run: 4 });
    b.windowRing(PLAN, 4.8, BASE_TOP - 0.6, TERRA, { style: 'punched', bay: 2.3, rows: 1, lit: 0.4, minLen: 3.4, seed: 4 });
    b.windowRing(PLAN, BASE_TOP + 1.2, WALL_TOP - 0.6, BRICK_DARK, { style: 'punched', bay: 2.1, rows: 9, lit: 0.45, minLen: 3.4, seed: 6 });
  }
  b.bakeAO({ ground: foot, height: 10, base: 0.75 });

  // the mansard (no AO)
  b.ao = false;
  for (let i = 0; i < MANSARD.length - 1; i++) {
    const [y0, k0] = MANSARD[i];
    const [y1, k1] = MANSARD[i + 1];
    const last = i === MANSARD.length - 2;
    b.prism(scaled(k0), y0, y1, i === 0 ? ROOF : ROOF_DARK, { topPoly: scaled(k1), top: last ? ROOF_DARK : false });
  }
  // iron cresting rail along the roof edge, stair house and flagpole
  b.prism(scaled(0.8), ROOF_TOP, ROOF_TOP + 0.6, ROOF_DARK, { topPoly: scaled(0.78), top: false });
  b.prism(ROOFTOP, ROOF_TOP - 0.5, ROOF_TOP + 2.2, ROOF, { top: ROOF_DARK });
  b.cylinder(-2.2, ROOF_TOP + 2.2, 7.3, 0.12, 0.06, 5, ROOF_DARK, { n: 4 });
  if (detailed) {
    dormers(b);
    b.light(-2.2, ROOF_TOP + 7.4, 7.3, [1.0, 0.15, 0.1], 1.6, { kind: 'blink', period: 3.1 });
    for (const [x, z] of [PLAN[0], PLAN[5], PLAN[7]]) b.light(x, CORNICE_TOP + 0.4, z, [1.0, 0.85, 0.6], 4);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain and the roads arrive (the footing and the shopfront steps follow the ground) */
export function signature(ctx) {
  const lm = ctx.landmark;
  const r = ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
  return Math.round(footY(ctx)) + ':' + r;
}

export function colliders(ctx) {
  return polyCollider(PLAN, footY(ctx), 6);
}

export const beacon = { x: CX, y: ROOF_TOP + 10, z: CZ };
