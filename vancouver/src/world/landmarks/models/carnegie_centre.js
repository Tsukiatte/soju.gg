// Carnegie Library, now the Carnegie Community Centre (1903), Main St at E Hastings: three storeys
// of grey sandstone under a slate mansard, with the round corner entrance at the intersection: a ring
// of Ionic columns, an entablature, a drum and a small copper dome with a lantern. Built with a gift
// from Andrew Carnegie; Vancouver's main library until 1957.
// Plan from the generic parts it replaces (body 17 m with the roof, the round corner 18 m on the scan).
// World axes (+x east, +z south); origin = (-16768, -7908). Main St is the east side, Hastings north.
import { Builder, polyCollider } from '../kit.js';

export const id = 'carnegie_centre';

const STONE = 0xb0a68f;
const STONE_DARK = 0x958b75;
const TRIM = 0xc9c0aa;
const SLATE = 0x575c5f;
const SLATE_DARK = 0x474b4e;
const COPPER = 0x5f9c80;
const COPPER_DARK = 0x4c8269;
const GLASS = 0x2b3036;
const WARM = [1.0, 0.8, 0.5];

// body with the corner cut off where the round entrance stands
const BODY = [[-16.3, 6.1], [-15.9, 7.1], [-14.2, 8.4], [13.8, 9.3], [15.1, 8.3], [15.3, -0.1], [15.3, -2.6], [8.4, -8.9],
  [0.1, -9.0], [0.1, -10.5], [-10.5, -10.8], [-10.6, -8.7], [-15.4, -8.8]];
const GROUND_POLY = [[-15.8, 6.1], [-15.9, 7.1], [-14.2, 8.4], [13.8, 9.3], [15.1, 8.3], [15.3, -0.1], [15.3, -5.1], [15.3, -6.9],
  [14.4, -8.4], [11.4, -10.0], [8.3, -8.8], [0.1, -9.0], [0.1, -10.5], [-10.5, -10.8], [-10.6, -8.7], [-15.4, -8.8], [-16.3, 6.1]];
const RC = [11.2, -5.8]; // round corner centre
const FACING = Math.atan2(-0.739, 0.674); // towards the intersection (north-east)
const WALL_TOP = 12.6;
const CORNICE_TOP = 13.4;
const MANSARD_TOP = 17.0;
const COL_TOP = 10.2;
const ENT_TOP = 11.6;
const DRUM_TOP = 14.6;
const DOME_TOP = 18.2;

const CX = BODY.reduce((s, p) => s + p[0], 0) / BODY.length;
const CZ = BODY.reduce((s, p) => s + p[1], 0) / BODY.length;
const scaled = (k) => BODY.map(([x, z]) => [CX + (x - CX) * k, CZ + (z - CZ) * k]);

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

/** point-in-polygon for an [x, z] ring */
function insidePoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * Terrain-following base wall: on every edge of poly, pieces (at most `seg` m long) from `depth` m under the
 * ground at each end up to yTop, so the wall meets the sloping street everywhere without a deep footing
 * where the pavement is high
 */
function plinth(b, ctx, poly, yTop, color, seg = 6, depth = 1.2) {
  for (let i = 0; i < poly.length; i++) {
    let p = poly[i];
    let q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    let nx = -(q[1] - p[1]) / len;
    let nz = (q[0] - p[0]) / len;
    if (insidePoly(poly, (p[0] + q[0]) / 2 + nx * 0.05, (p[1] + q[1]) / 2 + nz * 0.05)) {
      [p, q] = [q, p];
      nx = -nx;
      nz = -nz;
    }
    const k = Math.max(1, Math.ceil(len / seg));
    for (let j = 0; j < k; j++) {
      const a = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const c = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      b.quad([a[0], ctx.heightAt(a[0], a[1]) - depth, a[1]], [c[0], ctx.heightAt(c[0], c[1]) - depth, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
    }
  }
}

function footY(ctx) {
  let m = 0;
  for (const p of GROUND_POLY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/**
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `run` metres; each run's sill sits `sill` above the highest ground along it (sampled on the wall line
 * and 0.6 m outside it, never under `minY`) and its head stays at `head` (at least `minH` of glass), so
 * no shopfront sinks into an uphill pavement and none hangs over a downhill one. With `o.base` (a colour),
 * a base course 0.12 m proud of the wall runs from 0.6 m under the lowest ground of each run up to just
 * under its sill (end faces only where a run's base reaches past its neighbour's, so no two faces overlap).
 */
function streetWindows(b, ctx, poly, head, color, o = {}) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  const off = 0.12;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 3)) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const runs = Math.max(1, Math.round(len / (o.run ?? 7)));
    const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const pieces = [];
    for (let r = 0; r < runs; r++) {
      let g = -Infinity;
      let gl = Infinity;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const m = at((r + t) / runs);
        for (const d of [0, 0.6]) {
          const h = ctx.heightAt(m[0] - uz * d, m[1] + ux * d);
          g = Math.max(g, h);
          gl = Math.min(gl, h);
        }
      }
      const y0 = Math.max(g + (o.sill ?? 0.4), o.minY ?? -Infinity);
      const y1 = Math.max(head, y0 + (o.minH ?? 2.2));
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3.2)));
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      b.windowWall(A, C, y0, y1, color, { ...o, cols, rows: o.rowH ? Math.max(1, Math.round((y1 - y0) / o.rowH)) : (y1 - y0 > 6 ? 2 : 1), seed: (o.seed ?? 0) + i * 7 + r });
      pieces.push({ A, C, yf: gl - 0.6, yb: y0 - 0.08 });
    }
    if (o.base == null) continue;
    const out = (P) => [P[0] - uz * off, P[1] + ux * off]; // outward normal of windowWall(A, C) is (-uz, ux)
    const cap = (P, y0, y1, nx, nz) => {
      if (y1 - y0 < 0.01) return;
      const Po = out(P);
      b.quad([P[0], y0, P[1]], [Po[0], y0, Po[1]], [Po[0], y1, Po[1]], [P[0], y1, P[1]], o.base, { out: [nx, 0, nz] });
    };
    pieces.forEach(({ A, C, yf, yb }, r) => {
      const Ao = out(A);
      const Co = out(C);
      b.quad([Ao[0], yf, Ao[1]], [Co[0], yf, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [-uz, 0, ux] });
      b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
      // end faces: the part of this run's base its neighbour does not cover (all of it at the wall ends)
      for (const [P, nb, nx, nz] of [[A, pieces[r - 1], -ux, -uz], [C, pieces[r + 1], ux, uz]]) {
        if (!nb) {
          cap(P, yf, yb, nx, nz);
          continue;
        }
        cap(P, yf, Math.min(yb, nb.yf), nx, nz);
        cap(P, Math.max(yf, nb.yb), yb, nx, nz);
      }
    });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  if (detailed) {
    plinth(b, ctx, BODY, 1.6, STONE_DARK);
    b.prism(BODY, 1.6, WALL_TOP, STONE, { top: false });
    b.prism(offset(BODY, 0.5), WALL_TOP, CORNICE_TOP, TRIM, { top: SLATE_DARK });
  } else {
    b.prism(BODY, foot, CORNICE_TOP, STONE, { top: false });
  }
  // round corner: recessed wall behind the colonnade
  if (detailed) {
    // its foot follows the corner's slope, then the drum wall rises level from 2.6 m
    const ring = Array.from({ length: 14 }, (_, i) => [RC[0] + Math.cos((i / 14) * Math.PI * 2) * 3.2, RC[1] + Math.sin((i / 14) * Math.PI * 2) * 3.2]);
    plinth(b, ctx, ring, 2.6, STONE_DARK, 4, 0.9);
    b.cylinder(RC[0], 2.6, RC[1], 3.2, 3.2, ENT_TOP - 2.6, STONE_DARK, { n: 14, top: false, bottom: false });
  } else {
    b.cylinder(RC[0], foot, RC[1], 3.2, 3.2, ENT_TOP - foot, STONE_DARK, { n: 8, top: false });
  }
  if (detailed) {
    b.prism(offset(BODY, 0.2), 4.6, 5.2, TRIM, { top: false });
    // Main St stands ~1.8 m above the Hastings / lane side: the raised ground-floor windows keep a 1.8 m sill on
    // the low side and 0.9 m over the high pavement, under the belt course at 4.6 m
    streetWindows(b, ctx, BODY, 4.2, STONE, { style: 'punched', bay: 2.6, sill: 0.9, minY: 1.8, minH: 1.4, lit: 0.55, minLen: 4, seed: 61, base: STONE_DARK, foot });
    b.windowRing(BODY, 5.8, WALL_TOP - 0.6, STONE, { style: 'punched', bay: 2.6, rows: 2, lit: 0.45, minLen: 4, seed: 63 });
    // Ionic colonnade on the corner: one level row of pedestals 0.45 m over the highest pavement under them
    // (the corner sits on the slope up to Main St), so no column base sinks into the sidewalk
    const cols = [];
    for (let i = 0; i < 6; i++) {
      const t = FACING + ((i - 2.5) * Math.PI) / 6;
      cols.push([RC[0] + Math.cos(t) * 3.9, RC[1] + Math.sin(t) * 3.9, t]);
    }
    let colG = -Infinity;
    for (const [x, z] of cols) for (const [dx, dz] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) colG = Math.max(colG, ctx.heightAt(x + dx, z + dz));
    const colBase = Math.max(1.4, colG + 0.45);
    for (const [x, z, t] of cols) {
      let pg = Infinity;
      for (const [dx, dz] of [[0, 0], [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) pg = Math.min(pg, ctx.heightAt(x + dx, z + dz));
      const py = Math.min(pg - 0.5, colBase - 0.5);
      b.box(x, py, z, 1.0, colBase - py, 1.0, TRIM, { top: false, rotY: -t });
      b.cylinder(x, colBase, z, 0.38, 0.32, COL_TOP - 0.5 - colBase, TRIM, { n: 6 });
      b.box(x, COL_TOP - 0.5, z, 0.95, 0.5, 0.95, TRIM, { top: false, rotY: -t });
    }
    // the corner door, lit: its threshold follows the pavement in front of it
    const dX = RC[0] + Math.cos(FACING) * 3.2;
    const dZ = RC[1] + Math.sin(FACING) * 3.2;
    const tx = -Math.sin(FACING) * 1.2;
    const tz = Math.cos(FACING) * 1.2;
    const dG = Math.min(ctx.heightAt(dX, dZ), ctx.heightAt(dX + tx, dZ + tz), ctx.heightAt(dX - tx, dZ - tz));
    const dY = dG - 0.15;
    b.box(dX, dY, dZ, 2.4, 4.6 - dY, 0.5, GLASS, { rotY: Math.PI / 2 - FACING, emissive: WARM });
    b.light(RC[0] + Math.cos(FACING) * 4.6, 4.2, RC[1] + Math.sin(FACING) * 4.6, WARM, 3.5);
  }
  // entablature ring, drum, copper dome and lantern
  b.cylinder(RC[0], COL_TOP, RC[1], 4.35, 4.35, ENT_TOP - COL_TOP, TRIM, { n: detailed ? 16 : 8, top: STONE_DARK });
  b.cylinder(RC[0], ENT_TOP, RC[1], 3.3, 3.3, DRUM_TOP - ENT_TOP, STONE, { n: detailed ? 14 : 8, top: false });
  b.bakeAO({ ground: foot, height: 6, base: 0.78 });

  b.ao = false;
  // slate mansard
  if (detailed) {
    b.prism(scaled(1.0), CORNICE_TOP, 15.6, SLATE, { topPoly: scaled(0.93), top: false });
    b.prism(scaled(0.93), 15.6, MANSARD_TOP, SLATE_DARK, { topPoly: scaled(0.84), top: SLATE_DARK });
  } else {
    b.prism(scaled(1.0), CORNICE_TOP, MANSARD_TOP, SLATE, { topPoly: scaled(0.86), top: SLATE_DARK });
  }
  b.cylinder(RC[0], DRUM_TOP, RC[1], 3.55, 3.55, 0.5, COPPER_DARK, { n: detailed ? 14 : 8, top: false });
  b.dome(RC[0], DRUM_TOP + 0.5, RC[1], 3.45, DOME_TOP - DRUM_TOP - 0.5, COPPER, { n: detailed ? 14 : 8, rings: detailed ? 4 : 3, emissive: detailed ? [0.04, 0.1, 0.07] : undefined });
  b.cylinder(RC[0], DOME_TOP - 0.2, RC[1], 0.75, 0.75, 1.2, COPPER_DARK, { n: 6, top: COPPER });
  b.cylinder(RC[0], DOME_TOP + 1.0, RC[1], 0.12, 0.04, 1.6, COPPER_DARK, { n: 4 });
  if (detailed) {
    b.windowWall(
      [RC[0] + Math.cos(FACING + 0.35) * 3.36, RC[1] + Math.sin(FACING + 0.35) * 3.36],
      [RC[0] + Math.cos(FACING - 0.35) * 3.36, RC[1] + Math.sin(FACING - 0.35) * 3.36],
      12.2, 14.0, STONE, { cols: 1, rows: 1, lit: 0.8, seed: 65 },
    );
    // dormers on the Hastings and Main slopes
    for (const [x, z, rot] of [[-6, -10.1, Math.PI], [-1.5, -8.6, Math.PI], [4.5, -8.6, Math.PI], [14.7, 3.5, Math.PI / 2], [14.7, -0.5, Math.PI / 2]]) {
      b.box(x, 13.6, z, 1.4, 1.9, 1.6, TRIM, { rotY: rot, top: false });
      b.box(x, 15.5, z, 1.7, 0.8, 1.9, SLATE_DARK, { rotY: rot, taper: [0.1, 1] });
    }
    b.light(RC[0], DRUM_TOP + 0.2, RC[1] - 4.2, [0.7, 1.0, 0.8], 4);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(GROUND_POLY, footY(ctx), 6);
}

export const beacon = { x: RC[0], y: 26, z: RC[1] };
