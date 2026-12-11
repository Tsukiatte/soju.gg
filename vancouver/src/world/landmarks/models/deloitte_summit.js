// Deloitte Summit (2022), 410 W Georgia St at Homer: a 24-storey office tower built as a stack of six
// four-storey steel-and-glass blocks, each turned and shifted a little against its neighbours.
// Massing from the generic building it replaces (part 96, one jagged footprint about 37 x 52 m; the LiDAR
// has 91.7 m, the finished tower is about 105 m): six blocks of 17 m, a rooftop plant screen above.
// Frame: yaw 45 deg (downtown grid). The lot is on the south-west side of W Georgia, so local -z
// (north-east) faces W Georgia St; +x points south-east towards Homer St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'deloitte_summit';
export const yaw = Math.PI / 4;

const GLASS = 0x7896a6;
const GLASS_B = 0x86a5b2;
const STEEL = 0x3b4044;
const STEEL_LIGHT = 0x5a6064;
const ROOF = 0x8b8e8f;
const LOBBY = 0x4a5a63;
const WARM = [1.0, 0.82, 0.55];

// the generic footprint (part 96), used for the collider only
const FOOT = [[-15.3, -9.3], [-17.7, -9.4], [-17.3, 24.7], [16, 24.5], [14.9, 20.9], [17.7, 19.2], [16.7, 16], [19, 14.1],
  [16.3, 10.3], [18.9, -5.9], [13.4, -7], [19.1, -17.1], [17.1, -18.2], [18.5, -21.1], [3.3, -27.5], [1.3, -27.6],
  [-16.5, -21.4], [-15.2, -18.3], [-17.7, -16.6], [-14.8, -12]];
const CX = 0.6;
const CZ = -1.3;
const W = 31.5; // block width (x)
const D = 44; // block depth (z)
const LEVEL = 17; // four storeys
// per block: [dx, dz, rotation rad]
const BLOCKS = [
  [0, 0.5, 0],
  [1.2, -0.8, 0.07],
  [-1.0, 0.6, -0.05],
  [1.0, -0.4, 0.09],
  [-0.8, 0.8, -0.04],
  [0.6, -0.6, 0.06],
];
const TOP = BLOCKS.length * LEVEL;

function rectPoly(cx, cz, w, d, r) {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}

function footY(ctx) {
  let m = 0;
  for (const p of FOOT) m = Math.min(m, ctx.heightAt(p[0], p[1]));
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

  BLOCKS.forEach(([dx, dz, r], i) => {
    const y0 = i === 0 ? foot : i * LEVEL;
    const y1 = (i + 1) * LEVEL;
    const w = i === 0 ? W - 2 : W; // the ground block stays inside the lot
    const d = i === 0 ? D - 2 : D;
    const poly = rectPoly(CX + dx, CZ + dz, w, d, r);
    // a deep steel frame band at the floor of each block, slightly larger than the glass
    const band = rectPoly(CX + dx, CZ + dz, w + 0.8, d + 0.8, r);
    if (i > 0) b.prism(band, y0, y0 + 1.1, STEEL, { top: STEEL_LIGHT, bottom: STEEL });
    b.prism(poly, i > 0 ? y0 + 1.1 : y0, y1, i % 2 ? GLASS_B : GLASS, { top: i === BLOCKS.length - 1 ? ROOF : false });
    if (detailed) {
      const ya = i === 0 ? 6 : y0 + 1.3;
      b.windowRing(poly, ya, y1 - 0.2, i % 2 ? GLASS_B : GLASS, { style: 'curtain', bay: 3.0, rows: i === 0 ? 3 : 4, lit: 0.45, minLen: 2, seed: 7 * i + 1 });
      // steel corner posts
      // (on the top block they stand 8 cm proud of the roof: their tops lay in the roof plane)
      const capUp = i === BLOCKS.length - 1 ? 0.08 : 0;
      for (const [x, z] of rectPoly(CX + dx, CZ + dz, w + 0.2, d + 0.2, r)) b.box(x, i > 0 ? y0 + 1.1 : y0, z, 0.9, y1 - y0 - (i > 0 ? 1.1 : 0) + capUp, 0.9, STEEL, { rotY: r });
    }
  });
  if (detailed) {
    // double-height lobby glazing: W Georgia rises ~1.5 m across the front, so the glass steps with the
    // pavement in runs of ~7 m over a steel base course; the heads stay level at 5.6 m
    streetWindows(b, ctx, rectPoly(CX, CZ + 0.5, W - 2, D - 2, 0), 5.6, LOBBY, { style: 'curtain', bay: 3.5, lit: 0.9, sill: 0.35, minH: 2.2, minLen: 2, run: 7, base: STEEL, foot, seed: 3 });
  }
  // rooftop plant screen
  const top = BLOCKS[BLOCKS.length - 1];
  const scr = rectPoly(CX + top[0], CZ + top[1], W - 12, D - 16, top[2]);
  b.prism(scr, TOP, TOP + 4.5, STEEL_LIGHT, { top: ROOF });
  if (detailed) b.windowRing(scr, TOP + 0.3, TOP + 4.2, STEEL_LIGHT, { style: 'ribbon', bay: 2, rows: 2, lit: 0, seed: 40 });
  b.bakeAO({ ground: foot, height: 8, base: 0.8 });
  if (detailed) b.light(CX, 4.5, CZ - D / 2 - 1.5, WARM, 6);
  b.light(CX + top[0], TOP + 5, CZ + top[1], [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 2.9 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(rectPoly(CX, CZ + 0.5, W - 2, D - 2, 0), footY(ctx), 6);
}

export const beacon = { x: CX, y: TOP + 12, z: CZ };
