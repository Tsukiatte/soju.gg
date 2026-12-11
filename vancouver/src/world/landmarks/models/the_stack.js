// The Stack (2022, James K.M. Cheng Architects for Oxford Properties), 1133 Melville St: a 36-storey
// office tower made of four glass boxes stacked on top of each other, each one shifted and turned a
// little against the one below, so the tower steps in and out. The exposed steps are planted roof
// terraces; a recessed "pocket" deck is cut into the corner of the top box. Clear low-iron glass with
// fine light-grey mullions. About 900 triangles near, ~100 far.
// Footprint: the generic part it replaces (Overture outline "The Stack", tower:towers:17:49, 147 m):
// a 60 x 34 m rectangle on the north-east side of Melville St between Thurlow and Bute, on the
// downtown grid (45 deg). Frame: world axes; inside the file the boxes are laid out in lot axes
// u (along Melville, towards Thurlow = south-east) and v (away from Melville, towards Pender = north-east).
import { Builder, polyCollider } from '../kit.js';

export const id = 'the_stack';

const GLASS = 0x8fa5ae;
const MULLION = 0xd3d9db;
const BAND = 0x3a4044; // recessed floors between the boxes
const SOFFIT = 0xb8bec0;
const TERRACE = 0x7d8f63;
const PLANTER = 0x9a9890;
const SHRUB = 0x4f7a3a;
const SHRUB_DARK = 0x3f6630;
const DECK = 0x8a7458;
const ROOF = 0x8b8f92;
const PLANT = 0xb5babd;
const PLINTH = 0x767c80; // concrete base course under the lobby glass
const WARM = [1.0, 0.82, 0.55];
const LOBBY = [0.85, 0.78, 0.6];

const C45 = Math.SQRT1_2;
const LOT_U = 29.9; // lot half length along Melville
const LOT_V = 17.2; // lot half depth

/** lot axes (u, v) -> local world [x, z] */
const uv = (u, v) => [C45 * (u + v), C45 * (u - v)];

/** a box outline: centre (cu, cv), size w (along u) x d (along v), turned by rot degrees; optional
 * cut list in box coordinates replaces the plain rectangle (for the pocket deck notch) */
function boxPoly(bx, ring) {
  const a = (bx.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const hw = bx.w / 2;
  const hd = bx.d / 2;
  const pts = ring || [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  return pts.map(([pu, pv]) => uv(bx.cu + pu * c - pv * s, bx.cv + pu * s + pv * c));
}

// the four boxes, bottom to top (y0 of the first box is the footing)
const BOXES = [
  { cu: 0, cv: 0, w: 56, d: 30, rot: 0, y0: 0, y1: 40 },
  { cu: 4.5, cv: 2.4, w: 54, d: 29, rot: 3.5, y0: 41.6, y1: 79 },
  { cu: -4.0, cv: -2.4, w: 55, d: 29.5, rot: -3.0, y0: 80.6, y1: 117 },
  { cu: 3.5, cv: 2.6, w: 50, d: 28, rot: 4.5, y0: 118.6, y1: 149 },
];
const POCKET_Y0 = 133; // recessed corner deck in the top box (Melville / Thurlow corner)
const POCKET_Y1 = 141;
const POCKET = { u0: 13, v1: -5 }; // notch: box coordinates u > u0, v < v1
const TOP = 149;
const GF_HEAD = 4.5; // head of the street-level glazing (the curtain wall rows start here)
const ROW = 3.9; // curtain wall row height of the bottom box
const PLANT_Y1 = 156;

const BASE = boxPoly(BOXES[0]);
const LOT = [uv(-LOT_U, -LOT_V), uv(LOT_U, -LOT_V), uv(LOT_U, LOT_V), uv(-LOT_U, LOT_V)];

function inside(p, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

function footY(ctx) {
  let m = 0;
  for (const p of LOT) m = Math.min(m, ctx.heightAt(p[0], p[1]));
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

/** planters and shrubs along the exposed edge of box i's roof (where box i + 1 does not cover it) */
function terraces(b, lower, upper, y, seed) {
  const poly = boxPoly(lower);
  const cover = boxPoly({ ...upper, w: upper.w + 1.2, d: upper.d + 1.2 });
  const clear = boxPoly({ ...upper, w: upper.w + 6.4, d: upper.d + 6.4 }); // shrubs stay off the box above
  const n = poly.length;
  let k = seed;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const tx = (q[0] - p[0]) / len;
    const tz = (q[1] - p[1]) / len;
    // inward normal: test which side the box centre is on
    let nx = -tz;
    let nz = tx;
    const c = uv(lower.cu, lower.cv);
    if ((c[0] - p[0]) * nx + (c[1] - p[1]) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    const seg = 4.2;
    const count = Math.floor(len / seg);
    for (let s = 0; s < count; s++) {
      const t0 = (len - count * seg) / 2 + s * seg + 0.4;
      const t1 = t0 + seg - 0.8;
      const mid = [p[0] + tx * (t0 + t1) / 2 + nx * 1.0, p[1] + tz * (t0 + t1) / 2 + nz * 1.0];
      if (inside(mid, cover)) continue;
      const a0 = [p[0] + tx * t0 + nx * 0.35, p[1] + tz * t0 + nz * 0.35];
      const a1 = [p[0] + tx * t1 + nx * 0.35, p[1] + tz * t1 + nz * 0.35];
      const planter = [a0, a1, [a1[0] + nx * 1.2, a1[1] + nz * 1.2], [a0[0] + nx * 1.2, a0[1] + nz * 1.2]];
      b.prism(planter, y, y + 0.9, PLANTER, { top: SHRUB_DARK });
      k++;
      if (k % 2 === 0) {
        const m = [mid[0] + nx * 1.5, mid[1] + nz * 1.5];
        if (!inside(m, clear)) b.cylinder(m[0], y, m[1], 1.3, 0, 3.2 + (k % 3) * 0.6, SHRUB, { n: 5 });
      }
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  BOXES.forEach((bx, i) => {
    const y0 = i === 0 ? foot : bx.y0;
    const poly = boxPoly(bx);
    const roof = i === BOXES.length - 1 ? ROOF : TERRACE;
    const bottom = i === 0 ? undefined : SOFFIT;
    if (i < BOXES.length - 1) {
      b.prism(poly, y0, bx.y1, GLASS, { top: roof, bottom });
      if (detailed) {
        const ya = i === 0 ? GF_HEAD : y0 + 0.4;
        const rows = Math.round((bx.y1 - 0.4 - ya) / (i === 0 ? ROW : 4.1));
        b.windowRing(poly, ya, bx.y1 - 0.4, MULLION, { style: 'curtain', bay: 1.6, rows, lit: i === 0 ? 0.55 : 0.45, seed: 3 + i * 5 });
        // street storey: the lot falls ~3.5 m from Melville St to the lane behind, so the lobby glass steps
        // with the ground in runs of ~7 m (taller on the lane side) over a concrete base course
        if (i === 0) streetWindows(b, ctx, poly, GF_HEAD, MULLION, { style: 'curtain', bay: 1.6, rowH: ROW, lit: 0.6, sill: 0.35, minH: 2.2, run: 7, base: PLINTH, foot, seed: 61 });
      }
    } else {
      // top box with the pocket deck notch
      const hw = bx.w / 2;
      const hd = bx.d / 2;
      const L = boxPoly(bx, [[-hw, -hd], [POCKET.u0, -hd], [POCKET.u0, POCKET.v1], [hw, POCKET.v1], [hw, hd], [-hw, hd]]);
      b.prism(poly, y0, POCKET_Y0, GLASS, { top: DECK, bottom });
      b.prism(L, POCKET_Y0, POCKET_Y1, GLASS, { top: false });
      b.prism(poly, POCKET_Y1, bx.y1, GLASS, { top: roof, bottom: SOFFIT });
      if (detailed) {
        b.windowRing(poly, y0 + 0.4, POCKET_Y0 - 0.3, MULLION, { style: 'curtain', bay: 1.6, rows: 3, lit: 0.45, seed: 31 });
        b.windowRing(L, POCKET_Y0 + 0.3, POCKET_Y1 - 0.3, MULLION, { style: 'curtain', bay: 1.6, rows: 2, lit: 0.6, seed: 37 });
        b.windowRing(poly, POCKET_Y1 + 0.3, bx.y1 - 0.4, MULLION, { style: 'curtain', bay: 1.6, rows: 2, lit: 0.45, seed: 41 });
      }
    }
    // recessed dark floor under the next box
    const next = BOXES[i + 1];
    if (next) {
      const band = boxPoly({ ...next, w: next.w - 3.2, d: next.d - 3.2 });
      b.prism(band, bx.y1, next.y0, BAND, { top: false });
      if (detailed) terraces(b, bx, next, bx.y1, i * 7);
    }
  });

  // rooftop plant screen
  const plant = boxPoly({ ...BOXES[3], w: 26, d: 14 });
  b.prism(plant, TOP, PLANT_Y1, PLANT, { top: ROOF });
  if (detailed) {
    b.windowRing(plant, TOP + 0.8, PLANT_Y1 - 0.8, 0x9aa0a3, { style: 'ribbon', bay: 2.5, rows: 3, lit: 0, seed: 50 });
    // Melville St entrance canopy (5.4 m up, over the lot edge only)
    const c0 = uv(-9, -15.2);
    const c1 = uv(9, -15.2);
    const c2 = uv(9, -17.1);
    const c3 = uv(-9, -17.1);
    b.prism([c0, c1, c2, c3], 5.4, 5.8, 0xc7cccf, { bottom: 0x9ea4a7 });
    // pocket deck: shrubs and a warm glow
    const top = BOXES[3];
    const a = (top.rot * Math.PI) / 180;
    const pu = 19;
    const pv = -10;
    const pc = uv(top.cu + pu * Math.cos(a) - pv * Math.sin(a), top.cv + pu * Math.sin(a) + pv * Math.cos(a));
    b.cylinder(pc[0], POCKET_Y0, pc[1], 1.4, 0, 3.6, SHRUB, { n: 5 });
    b.light(pc[0], POCKET_Y0 + 2.5, pc[1], WARM, 7);
    const lob = uv(0, -16.2);
    b.light(lob[0], 3.5, lob[1], LOBBY, 9);
  }
  b.bakeAO({ ground: foot + 2, height: 10, base: 0.75 });
  const tc = uv(BOXES[3].cu, BOXES[3].cv);
  b.light(tc[0], PLANT_Y1 + 0.6, tc[1], [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.7 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 8);
}

export const beacon = { x: 0, y: PLANT_Y1 + 8, z: 0 };
