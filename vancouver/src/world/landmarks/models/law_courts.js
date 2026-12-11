// Law Courts (Arthur Erickson, 1979), 800 Smithe St: the south block of the Robson Square complex,
// between Nelson and Smithe, Hornby and Howe. A long, low concrete building: the courtrooms stack in
// stepped tiers along the Howe side, and one huge sloping glass roof on a white space frame covers
// the public Great Hall, falling from about 35 m to the Hornby side over seven concrete terraces
// planted with greenery. Robson Square proper (across Smithe) is not part of this model.
// Massing from the generic parts it replaces (Overture group 17): tower:towers:28:97..102.
// Built in the street-grid frame: rotateY(PI/4) -> local +x = north-east (towards Smithe),
// local +z = south-east (towards Howe). Origin = world (-18487, -7867).
import { Builder, polyCollider } from '../kit.js';

export const id = 'law_courts';

const CONCRETE = 0xbdb7ab;
const CONCRETE_DARK = 0xa39d91;
const ROOFC = 0x8c8a84;
const FRAME = 0xe2e4e2; // white space frame
const GLASS_FRAME = 0xc9d2d6;
const GREEN = 0x5e8c4c;
const GREEN_DARK = 0x4b7a3e;
const LAWN = 0x6f9a58;
const GLASS_FAR = 0x71828e;
const HALL_GLOW = [1.0, 0.86, 0.62];

const rect = (u0, u1, w0, w1) => [[u0, w0], [u1, w0], [u1, w1], [u0, w1]];
const PODIUM = rect(-59, 58, -29, 40);
const PODIUM_TOP = 6;
const END_SW = rect(-71, -58.5, -15, 33); // Nelson end, 10 m
const END_NE = rect(57.5, 70, -22, 27); // Smithe end, 16 m
const BACK_HI = { w0: 12, w1: 27.4, top: 33 };
const BACK_LO = { w0: 27.4, w1: 40, top: 25 };
const U0 = -59;
const U1 = 58;
// the glass roof: a plane from (w = 13, y = 34.4) down to (w = -28, y = 6.8)
const R_HI = { w: 13, y: 34.4 };
const R_LO = { w: -28, y: 6.8 };
const roofY = (w) => R_LO.y + ((w - R_LO.w) / (R_HI.w - R_LO.w)) * (R_HI.y - R_LO.y);
const RU0 = -57.5;
const RU1 = 56.5;

const toWorld = ([u, w]) => [(u + w) * Math.SQRT1_2, (w - u) * Math.SQRT1_2];

/** point-in-polygon for a [u, w] ring */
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
 * Terrain-following plinth: on every edge of poly, wall pieces (at most `seg` m long) from `depth` m under the
 * ground up to yTop, so the base meets the sloping street everywhere. hAt(u, w) = terrain height in the
 * builder's frame. Returns the pieces {a, b, ha, hb, len, n}, a -> b as seen from outside (windowWall order).
 */
function plinth(b, poly, hAt, yTop, color, seg = 6, depth = 1.45) {
  const out = [];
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
      const ha = hAt(a[0], a[1]);
      const hc = hAt(c[0], c[1]);
      b.quad([a[0], ha - depth, a[1]], [c[0], hc - depth, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      out.push({ a, b: c, ha, hb: hc, len: len / k, n: [nx, nz] });
    }
  }
  return out;
}

function footY(ctx) {
  let m = 0;
  for (const p of [...PODIUM, ...END_SW, ...END_NE]) {
    const [x, z] = toWorld(p);
    m = Math.min(m, ctx.heightAt(x, z));
  }
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.save().rotateY(Math.PI / 4);

  // concrete podium and the two end blocks, on plinths that follow the sloping streets, ribbon windows
  // with their sills above the local ground
  const BLOCKS = [[PODIUM, PODIUM_TOP, ROOFC, 1], [END_SW, 10, LAWN, 2], [END_NE, 16, LAWN, 3]];
  if (detailed) {
    const hAt = (u, w) => ctx.heightAt(...toWorld([u, w]));
    let yP = -Infinity;
    for (const [poly] of BLOCKS) for (const p of poly) yP = Math.max(yP, hAt(p[0], p[1]) + 0.6);
    for (const [poly, top, cap, rows] of BLOCKS) {
      const pieces = plinth(b, poly, hAt, yP, CONCRETE);
      b.prism(poly, yP, top, CONCRETE, { top: cap, bottom: false });
      pieces.forEach((p, i) => {
        const mx = (p.a[0] + p.b[0]) / 2 + p.n[0] * 0.6;
        const mz = (p.a[1] + p.b[1]) / 2 + p.n[1] * 0.6;
        if (BLOCKS.some(([q]) => q !== poly && insidePoly(q, mx, mz))) return; // a wall hidden inside its neighbour
        const y0 = Math.max(p.ha, p.hb) + 0.7;
        const y1 = top - 1;
        if (y1 - y0 < 1.5) return;
        b.windowWall(p.a, p.b, y0, y1, CONCRETE, { style: 'ribbon', cols: Math.max(1, Math.round(p.len / 4)), rows: Math.max(1, Math.min(rows, Math.round((y1 - y0) / 3.4))), lit: 0.55, seed: rows * 40 + i });
      });
    }
  } else {
    b.prism(PODIUM, foot, PODIUM_TOP, CONCRETE, { top: ROOFC });
    b.prism(END_SW, foot, 10, CONCRETE, { top: LAWN });
    b.prism(END_NE, foot, 16, CONCRETE, { top: LAWN });
  }
  // the courtroom backbone along Howe, stepped, with roof gardens
  const hi = rect(U0, U1, BACK_HI.w0, BACK_HI.w1);
  const lo = rect(U0 + 0.4, U1 - 0.4, BACK_LO.w0, BACK_LO.w1);
  b.prism(hi, PODIUM_TOP, BACK_HI.top, CONCRETE, { top: ROOFC });
  b.prism(lo, PODIUM_TOP, BACK_LO.top, CONCRETE_DARK, { top: LAWN });

  // seven terraces under the glass, each a slice stepping down towards Hornby
  const tiers = 7;
  const tw = (R_HI.w - 1 - (R_LO.w + 4)) / tiers;
  for (let k = 0; k < tiers; k++) {
    const w0 = R_LO.w + 4 + k * tw;
    const top = roofY(w0) - 2.2;
    const inset = 3 + (k % 2) * 0.3;
    b.box((U0 + U1) / 2, PODIUM_TOP, w0 + tw / 2, U1 - U0 - inset * 2, top - PODIUM_TOP, tw, CONCRETE, { top: CONCRETE_DARK });
    if (detailed) {
      b.box((U0 + U1) / 2, top, w0 + 0.9, U1 - U0 - inset * 2 - 1, 0.9, 1.2, GREEN); // planter on the terrace edge
      b.box((U0 + U1) / 2, top - 1.6, w0 - 0.12, U1 - U0 - inset * 2 - 1, 1.5, 0.2, GREEN_DARK); // hanging greenery
    }
  }

  // the sloped glass roof (window grid = glazing bars), lit from the hall at night
  const A = [RU0, R_LO.y, R_LO.w];
  const B = [RU1, R_LO.y, R_LO.w];
  const C = [RU1, R_HI.y, R_HI.w];
  const D = [RU0, R_HI.y, R_HI.w];
  const slope = Math.hypot(R_HI.w - R_LO.w, R_HI.y - R_LO.y);
  const out = [0, R_HI.w - R_LO.w, -(R_HI.y - R_LO.y)];
  b.quad(A, B, C, D, detailed ? GLASS_FRAME : GLASS_FAR, detailed
    ? { out, uv: [[0, 0], [24, 0], [24, Math.round(slope / 4)], [0, Math.round(slope / 4)]], win: { style: 'curtain', lit: 0.85 }, emissive: HALL_GLOW }
    : { out, shade: 0.75 });
  // glazed gable walls closing the two ends of the Great Hall under the sloping roof (glazing bars from the
  // window grid, an affine uv so the grid stays square on the trapezoid); lit from inside at night
  for (const [u, sx] of [[RU0, -1], [RU1, 1]]) {
    const P = [[u, PODIUM_TOP, R_LO.w], [u, PODIUM_TOP, R_HI.w], [u, R_HI.y, R_HI.w], [u, R_LO.y, R_LO.w]];
    const uv = P.map(([, y, w]) => [(sx * (w - R_LO.w)) / 3.2, (y - PODIUM_TOP) / 3.6]);
    b.quad(P[0], P[1], P[2], P[3], detailed ? GLASS_FRAME : GLASS_FAR, detailed
      ? { out: [sx, 0, 0], uv, win: { style: 'curtain', lit: 0.8 }, emissive: HALL_GLOW }
      : { out: [sx, 0, 0], shade: 0.8 });
  }
  // white space-frame ribs standing on the glass and a fascia along the top edge
  const ribs = detailed ? 13 : 5;
  for (let i = 0; i < ribs; i++) {
    const u = RU0 + ((RU1 - RU0) * i) / (ribs - 1);
    b.beam([u, R_LO.y + 0.55, R_LO.w], [u, R_HI.y + 0.55, R_HI.w], 0.6, 0.9, FRAME);
  }
  b.box((RU0 + RU1) / 2, R_HI.y - 0.6, R_HI.w + 0.2, RU1 - RU0 + 0.6, 1.4, 1.0, FRAME);
  b.box((RU0 + RU1) / 2, PODIUM_TOP, R_LO.w + 0.3, RU1 - RU0 + 0.6, R_LO.y - PODIUM_TOP + 0.4, 0.8, FRAME);
  if (detailed) {
    // open glazed ends: posts under the roof edge
    for (const u of [RU0, RU1]) {
      for (let w = R_LO.w + 6; w < R_HI.w; w += 6.5) b.box(u, PODIUM_TOP, w, 0.4, roofY(w) - PODIUM_TOP, 0.4, FRAME);
    }
    // ribbon windows on the backbone (Howe side) and on its stepped ends
    b.windowWall([U0 + 0.4, BACK_LO.w1], [U1 - 0.4, BACK_LO.w1], PODIUM_TOP + 1, BACK_LO.top - 2, CONCRETE_DARK, { cols: 30, rows: 5, style: 'ribbon', lit: 0.5, seed: 4 });
    b.windowWall([U0, BACK_HI.w0], [U0, BACK_HI.w1], PODIUM_TOP + 1, BACK_HI.top - 2, CONCRETE, { cols: 4, rows: 7, style: 'ribbon', lit: 0.5, seed: 5 });
    b.windowWall([U1, BACK_HI.w1], [U1, BACK_HI.w0], PODIUM_TOP + 1, BACK_HI.top - 2, CONCRETE, { cols: 4, rows: 7, style: 'ribbon', lit: 0.5, seed: 6 });
    b.windowWall([U0 + 0.4, BACK_LO.w0], [U0 + 0.4, BACK_LO.w1], PODIUM_TOP + 1, BACK_LO.top - 2, CONCRETE_DARK, { cols: 3, rows: 5, style: 'ribbon', lit: 0.5, seed: 7 });
    b.windowWall([U1 - 0.4, BACK_LO.w1], [U1 - 0.4, BACK_LO.w0], PODIUM_TOP + 1, BACK_LO.top - 2, CONCRETE_DARK, { cols: 3, rows: 5, style: 'ribbon', lit: 0.5, seed: 8 });
    // trees in the roof gardens of the backbone
    for (let u = U0 + 6; u < U1 - 4; u += 11) b.cylinder(u, BACK_LO.top, (BACK_LO.w0 + BACK_LO.w1) / 2, 2.2, 0, 4.5, GREEN_DARK, { n: 5 });
    for (let u = -40; u <= 40; u += 20) b.light(u, roofY(-8), -8, HALL_GLOW, 8);
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 6, base: 0.78 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [PODIUM, END_SW, END_NE].flatMap((p) => polyCollider(p.map(toWorld), f, PODIUM_TOP));
}

export const beacon = { x: 0, y: 44, z: 0 };
