// Robson Square (Arthur Erickson, 1978-83): the provincial government offices and public square on the
// block between Smithe St and Robson St, Hornby St and Howe St, plus the plaza that carries on across the
// 800 block of Robson (a pedestrian plaza, not a road in the data) to the south side of the Art Gallery.
// A long, low concrete building in three levels stepping down towards Robson St; every roof is a public
// garden with planters, trees and long reflecting pools that spill from level to level and finally drop as
// a waterfall sheet into a basin on the lower plaza. On the Hornby side the "stramps" (zig-zag ramps woven
// through a broad flight of steps) climb from the plaza to the roof gardens. North of the building: the
// skating rink, the dome deck with the first acrylic dome, and the second dome across the Robson plaza.
// Smithe St passes under the complex: the garden bridge over it meets the Law Courts (law_courts model).
// The terrain cannot be cut, so the "sunken" plaza is a paved plaza at grade: the rink is framed by the raised
// dome deck (with steps) on the Howe side and a stepped seating rim on the Hornby side.
// Massing from the generic parts it replaces (Overture group 2: major 7_12:0:3..10, the two decagonal domes
// minor 7_12:0:1 / :2 and two kiosks minor 7_12:0:3 / :4).
// Built in the street-grid frame like law_courts: rotateY(PI/4) -> builder +x = u (north-east, towards
// Robson), builder +z = w (south-east, towards Howe). Origin = world (-18370, -7985). Street centrelines in
// this frame: Hornby w = -50.5, Howe w = +49.6, Smithe u = -84.5, Robson u = +83.2; Smithe kerb u = -79.9;
// the service lane along Howe (road data, a ramp to the parkade) runs at w = 40.3..40.7 from u = 13 to the
// Smithe end, so the building stops at w = 35 and is chamfered at its Smithe / Howe corner.
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { HALF, HCELL } from '../../../core/config.js';

export const id = 'robson_square';

const CONCRETE = 0xcbc5b8; // pale board-formed concrete
const SPANDREL = 0xd6d0c3;
const BAND = 0x353c43; // dark recessed glazing band
const PLINTH = 0xa9a397;
const GARDEN = 0x6f9a58;
const GREEN = 0x5e8c4c;
const GREEN_DARK = 0x4b7a3e;
const SHRUB = 0x587f45;
const WATER = 0x3f7690;
const FALLS = 0xd4e6ec;
const FALLS_2 = 0xc0d9e3;
const PAVING = 0xb1aca1;
const STEP = 0xc4beb2;
const ICE = 0xeef4f7;
const BOARDS = 0xf2f2ee;
const DOME_GLASS = 0x9db7c4;
const RIB = 0xe6eaec;
const POLE = 0x5b6166;
const GLASS_FAR = 0x5f6c74;
const POOL_GLOW = [0.12, 0.42, 0.58];
const FALLS_GLOW = [0.3, 0.5, 0.6];
const DOME_GLOW = [0.62, 0.72, 0.8];
const LAMP = [1.0, 0.88, 0.66];
const POOL_LAMP = [0.55, 0.85, 1.0];

const S2 = Math.SQRT1_2;
const toWorld = ([u, w]) => [(u + w) * S2, (w - u) * S2];

// ---- plan (u, w) -----------------------------------------------------------------------------------------
const U_S = -76.5; // Smithe face
const U_N = 42; // north face of the lowest level (faces the plaza)
const U_12 = 8; // north face of the middle level
const U_23 = -34; // north face of the top level
const Y0 = 5.8; // roof of the lowest level
const Y1 = 9.5;
const Y2 = 13.5;
// lowest level, chamfered at the Smithe / Howe corner for the service lane, notched on the Hornby side for
// the stramps
// (the Howe face stays at w = 32: the street trees of the data stand at w = 35..36, the lane edge at w = 38.2)
const L0 = [[U_S, -30], [U_12, -30], [U_12, -22], [U_N, -22], [U_N, 32], [-73.5, 32], [U_S, 29.5]];
const L1 = [[U_S, -26], [U_12, -26], [U_12, 28], [-74.5, 28], [U_S, 26]];
const L2 = [[U_S, -22], [U_23, -22], [U_23, 24], [U_S, 24]];
// garden bridge over Smithe St to the Law Courts (whose Smithe-end block faces u = -96.2): a deck slab
// (generic 7_12:0:6 / :7, 5.5-6.4 m), a raised glazed middle (:10, to 9.6 m) and a concrete pier against the
// Law Courts frontage (:9 / :5) that stays 7.6 m from the Smithe centreline (outside carriageway and kerb strip)
const BR = { u0: -96.0, u1: -76.0, w0: -21, w1: 19.2, y0: 5.4, y1: 6.6 };
const BRM = { w0: -7.6, w1: 11, y1: Y1 };
const PIER = { u0: -96.0, u1: -92.5, w0: -19.5, w1: 11 };
// stramps: steps from the plaza (u = 42) up to a landing at the lowest roof (u = 8.3..14.3); the cherry trees of
// the data along Hornby (w = -41..-43) stay outside
const ST = { u0: 14.3, u1: U_N, w0: -38, w1: -22 }; // flush with the building's Hornby face (was 0.2 m into it: coplanar riser)
const LANDING = { u0: 8.3, u1: 14.3 };
// reflecting pools on the three roofs (u0, u1, w0, w1, roof y)
const POOLS = [[-72, -34.4, 8, 20, Y2], [-33.6, 7.6, 8, 20, Y1], [8.4, 41.6, 8, 28, Y0]];
// lower plaza
const PLAZA = { u0: 42.3, u1: 104, w0: -41, w1: 38, cell: 9.5 };
const BASIN = { u0: 41.9, u1: 47.5, w0: 7, w1: 29 };
// the rink sits on the old Robson St line, where the data has no trees (the conifer grove of the data stands at
// u = 41..70, w = -32..-22)
const RINK = { u0: 75, u1: 97, w0: -31, w1: -13 };
const DECK = { u0: 50, u1: 80, w0: 2, w1: 38 }; // raised dome deck (Howe side)
const RIM = { u0: 72, u1: 100, w0: -41, w1: -35 }; // stepped seating rim (Hornby side of the rink)
const DOMES = [{ u: 64.1, w: 17.2, r: 8.8 }, { u: 101.2, w: 16.3, r: 8.8 }];
const KIOSKS = [{ u: 70.1, w: 34.0 }, { u: 95.6, w: 34.0 }];
const RAISE = 1.2; // dome deck / rim above the rink
const PAVE_LIFT = 0.2; // paving over the terrain

const rect = (u0, u1, w0, w1) => [[u0, w0], [u1, w0], [u1, w1], [u0, w1]];

function hAtFn(ctx) {
  return (u, w) => ctx.heightAt(...toWorld([u, w]));
}

/** min / max terrain over a rectangle (corners, edge midpoints, centre) */
function range(hAt, u0, u1, w0, w1) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const a of [0, 0.5, 1]) {
    for (const c of [0, 0.5, 1]) {
      const h = hAt(u0 + (u1 - u0) * a, w0 + (w1 - w0) * c);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return [lo, hi];
}

function footY(ctx) {
  const hAt = hAtFn(ctx);
  let m = 0;
  for (const p of [...L0, [BR.u0, BR.w0], [BR.u0, BR.w1], [PLAZA.u1, PLAZA.w0], [PLAZA.u1, PLAZA.w1], [PLAZA.u0, PLAZA.w0]]) m = Math.min(m, hAt(p[0], p[1]));
  return m - 3;
}

/** paving over the terrain: every 16 m terrain triangle (cells split north-west -> south-east, like the terrain
 * mesh and heightAt) clipped to a convex (u, w) outline, lifted by `lift` */
function drapedPaving(b, ctx, poly, lift, color) {
  const X0 = ctx.landmark.x;
  const Z0 = ctx.landmark.z;
  const P = poly.map(toWorld);
  const area = P.reduce((s, p, i) => s + p[0] * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * p[1], 0);
  const sgn = Math.sign(area) || 1;
  const clip = (subj) => {
    let out = subj;
    for (let i = 0; i < P.length && out.length; i++) {
      const A = P[i];
      const B = P[(i + 1) % P.length];
      const side = (p) => sgn * ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]));
      const inp = out;
      out = [];
      for (let k = 0; k < inp.length; k++) {
        const p = inp[k];
        const q = inp[(k + 1) % inp.length];
        const sp = side(p);
        const sq = side(q);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
    }
    return out;
  };
  const xs = P.map((p) => p[0] + X0);
  const zs = P.map((p) => p[1] + Z0);
  const i0 = Math.floor((Math.min(...xs) + HALF) / HCELL);
  const i1 = Math.floor((Math.max(...xs) + HALF) / HCELL);
  const j0 = Math.floor((Math.min(...zs) + HALF) / HCELL);
  const j1 = Math.floor((Math.max(...zs) + HALF) / HCELL);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const x0 = i * HCELL - HALF - X0;
      const z0 = j * HCELL - HALF - Z0;
      const x1 = x0 + HCELL;
      const z1 = z0 + HCELL;
      for (const t of [[[x0, z0], [x1, z0], [x1, z1]], [[x0, z0], [x1, z1], [x0, z1]]]) {
        const c = clip(t);
        if (c.length < 3) continue;
        const V = c.map(([x, z]) => [(x - z) * S2, ctx.heightAt(x, z) + lift, (x + z) * S2]);
        for (let k = 1; k < V.length - 1; k++) b.tri(V[0], V[k], V[k + 1], color, { out: [0, 1, 0] });
      }
    }
  }
}

/** ground-floor glazing band along a face a -> b (seen from outside, a on the left): one sill line per face, above
 * the highest ground (read 0.5 m outside the face); where the ground falls away (the parkade ramp dips 2.4 m along
 * Howe) a stone plinth course fills in under the sill. Pieces <= 20 m.
 * e0 / e1: plinth course lengthened (+) or shortened (-) at a / c: -0.06 keeps its end 6 cm off a wall it meets,
 * +0.31 carries it 6 cm past the neighbouring face's plinth at a corner (no coplanar end faces); plinth = false:
 * glazing only (behind the stramps the plinth top lay on a stair tread). */
function groundBand(b, hAt, a, c, y1, seed, e0 = -0.06, e1 = -0.06, plinth = true) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const nu = -(c[1] - a[1]) / len;
  const nw = (c[0] - a[0]) / len;
  const at = (t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
  const g = (t) => {
    const p = at(t);
    return hAt(p[0] + nu * 0.5, p[1] + nw * 0.5);
  };
  const k = Math.max(1, Math.ceil(len / 20));
  const ns = Math.max(2, Math.ceil(len / 3));
  let top = -Infinity;
  for (let s = 0; s <= ns; s++) top = Math.max(top, g(s / ns));
  const y0 = top + 0.55;
  if (y1 - y0 < 1.2) return;
  const cuts = [];
  for (let j = 0; j < k; j++) {
    const hs = [];
    for (let s = 0; s <= 4; s++) hs.push(g((j + s / 4) / k));
    cuts.push([j / k, (j + 1) / k, hs]);
  }
  cuts.forEach(([t0, t1, hs], j) => {
    const p = at(t0);
    const q = at(t1);
    const pl = (t1 - t0) * len;
    // stone plinth course under the glazing, from under the ground to the sill (axis-aligned faces only)
    const yLo = Math.min(...hs) - 0.6;
    const x0 = j === 0 ? e0 : 0; // lengthening at a / at c (only the face's end pieces)
    const x1 = j === k - 1 ? e1 : 0;
    const du = (c[0] - a[0]) / len;
    const dw = (c[1] - a[1]) / len;
    const mu = (p[0] + q[0]) / 2 + (du * (x1 - x0)) / 2;
    const mw = (p[1] + q[1]) / 2 + (dw * (x1 - x0)) / 2;
    const plx = pl + x0 + x1;
    if (plinth) {
      if (Math.abs(nu) < 0.5) b.box(mu, yLo, mw + nw * 0.1, plx, y0 - 0.02 - yLo, 0.3, PLINTH);
      else b.box(mu + nu * 0.1, yLo, mw, 0.3, y0 - 0.02 - yLo, plx, PLINTH);
    }
    const rows = y1 - y0 > 4.2 ? 2 : 1;
    b.windowWall(p, q, y0, y1, BAND, { style: 'ribbon', cols: Math.max(1, Math.round(pl / 3.2)), rows, lit: 0.6, seed: seed + j });
  });
}

/** projecting concrete fascia along a straight face (u or w constant), n = outward normal [nu, nw] */
function fascia(b, a, c, n, y, h, color) {
  const cu = (a[0] + c[0]) / 2 + n[0] * 0.15;
  const cw = (a[1] + c[1]) / 2 + n[1] * 0.15;
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  if (n[0] !== 0) b.box(cu, y, cw, 0.5, h, len + 0.5, color);
  else b.box(cu, y, cw, len + 0.5, h, 0.5, color);
}

function tree(b, u, y, w, s, c) {
  b.cylinder(u, y + 0.2, w, 2.0 * s, 0, 4.8 * s, c, { n: 6 }); // planted in the roof soil (no trunk)
}

function pool(b, u0, u1, w0, w1, y, detailed) {
  if (!detailed) {
    b.box((u0 + u1) / 2, y, (w0 + w1) / 2, u1 - u0, 0.35, w1 - w0, WATER, { emissive: POOL_GLOW });
    return;
  }
  const outer = rect(u0 - 0.5, u1 + 0.5, w0 - 0.5, w1 + 0.5);
  const inner = rect(u0, u1, w0, w1);
  b.prism(outer, y, y + 0.6, CONCRETE, { holes: [inner], top: SPANDREL });
  b.box((u0 + u1) / 2, y, (w0 + w1) / 2, u1 - u0 + 0.2, 0.42, w1 - w0 + 0.2, WATER, { emissive: POOL_GLOW }); // sides tucked into the rim
  for (let u = u0 + 6; u < u1 - 3; u += 12) b.light(u, y + 0.6, (w0 + w1) / 2, POOL_LAMP, 3.2);
}

/** water sheet falling down a face at u = uFace (falling towards +u side when dir = 1) */
function falls(b, uFace, dir, w0, w1, yLo, yHi, off = 0.32, detailed = true) {
  if (!detailed) {
    b.box(uFace + dir * off, yLo, (w0 + w1) / 2, 0.3, yHi - yLo, w1 - w0, FALLS, { emissive: FALLS_GLOW });
    return;
  }
  // streaky sheet: strips of two water tones, their fronts staggered by 5 cm (no coplanar faces)
  const n = Math.max(2, Math.round((w1 - w0) / 0.95));
  const sw = (w1 - w0) / n;
  for (let i = 0; i < n; i++) {
    const k = i % 3;
    b.box(uFace + dir * (off + k * 0.05), yLo, w0 + sw * (i + 0.5), 0.3, yHi - yLo - k * 0.04, sw, i % 2 ? FALLS : FALLS_2, { emissive: FALLS_GLOW });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const hAt = hAtFn(ctx);
  const foot = footY(ctx);
  b.save().rotateY(Math.PI / 4);

  // ---- the office building: three stepped levels -------------------------------------------------------
  b.prism(L0, foot, Y0, CONCRETE, { top: GARDEN });
  b.prism(L1, Y0, Y1, CONCRETE, { top: GARDEN });
  b.prism(L2, Y1, Y2, CONCRETE, { top: GARDEN });
  // garden bridge over Smithe St: deck slab, raised glazed middle, pier against the Law Courts frontage
  const bu = (BR.u0 + BR.u1) / 2;
  const bl = BR.u1 - BR.u0;
  b.box(bu, BR.y0, (BR.w0 + BR.w1) / 2, bl, BR.y1 - BR.y0, BR.w1 - BR.w0, CONCRETE, { top: GARDEN, bottom: SPANDREL });
  b.box(bu, BR.y1, (BRM.w0 + BRM.w1) / 2, bl, BRM.y1 - BR.y1, BRM.w1 - BRM.w0, CONCRETE, { top: GARDEN });
  // pier face recessed 6 cm behind the deck's end face (it was flush with it where the pier runs up into the deck)
  b.box((PIER.u0 + 0.06 + PIER.u1) / 2, foot, (PIER.w0 + PIER.w1) / 2, PIER.u1 - PIER.u0 - 0.06, BR.y0 + 0.3 - foot, PIER.w1 - PIER.w0, CONCRETE);

  if (detailed) {
    // ground-floor glazing (sills follow the sloping streets) and the fascia over it
    groundBand(b, hAt, [U_12, -30], [U_S, -30], 4.1, 1); // Hornby
    groundBand(b, hAt, [U_N, -22], [U_12, -22], 4.1, 7, 0, 0, false); // Hornby, behind the stramps (upper part shows)
    groundBand(b, hAt, [-73.5, 32], [U_N, 32], 4.1, 11); // Howe
    groundBand(b, hAt, [U_N, 6.6], [U_N, -22], 4.1, 19); // plaza front, beside the waterfall
    groundBand(b, hAt, [U_N, 32], [U_N, 29.4], 4.1, 23, 0.31); // round the Howe corner past the Howe plinth
    groundBand(b, hAt, [U_S, -30], [U_S, 29.5], 4.1, 27, 0.31); // Smithe, round the Hornby corner
    fascia(b, [U_S, -30], [U_12, -30], [0, -1], 4.1, 0.9, SPANDREL);
    fascia(b, [-73.5, 32], [U_N, 32], [0, 1], 4.1, 0.9, SPANDREL);
    fascia(b, [U_N, -22], [U_N, 32], [1, 0], 4.1, 0.9, SPANDREL);
    // upper bands
    b.windowWall([U_12, -26], [U_S, -26], Y0 + 0.5, Y1 - 0.9, BAND, { style: 'ribbon', cols: 26, rows: 1, lit: 0.55, seed: 41 });
    b.windowWall([-74.5, 28], [U_12, 28], Y0 + 0.5, Y1 - 0.9, BAND, { style: 'ribbon', cols: 25, rows: 1, lit: 0.55, seed: 42 });
    b.windowWall([U_12, 28], [U_12, 20.6], Y0 + 0.5, Y1 - 0.9, BAND, { style: 'ribbon', cols: 2, rows: 1, lit: 0.55, seed: 43 });
    b.windowWall([U_12, 8.4], [U_12, -26], Y0 + 0.5, Y1 - 0.9, BAND, { style: 'ribbon', cols: 10, rows: 1, lit: 0.55, seed: 52 });
    b.windowWall([U_S, -26], [U_S, -21.4], Y0 + 0.5, Y1 - 0.9, BAND, { style: 'ribbon', cols: 2, rows: 1, lit: 0.5, seed: 44 });
    b.windowWall([U_23, -22], [U_S, -22], Y1 + 0.5, Y2 - 0.9, BAND, { style: 'ribbon', cols: 13, rows: 1, lit: 0.55, seed: 45 });
    b.windowWall([U_S, 24], [U_23, 24], Y1 + 0.5, Y2 - 0.9, BAND, { style: 'ribbon', cols: 13, rows: 1, lit: 0.55, seed: 46 });
    b.windowWall([U_23, 24], [U_23, 20.6], Y1 + 0.5, Y2 - 0.9, BAND, { style: 'ribbon', cols: 1, rows: 1, lit: 0.55, seed: 47 });
    b.windowWall([U_23, 8.4], [U_23, -22], Y1 + 0.5, Y2 - 0.9, BAND, { style: 'ribbon', cols: 9, rows: 1, lit: 0.55, seed: 48 });
    b.windowWall([U_S, -22], [U_S, 24], Y1 + 0.5, Y2 - 0.9, BAND, { style: 'ribbon', cols: 15, rows: 1, lit: 0.5, seed: 49 });
    // garden bridge: glazed sides of the raised middle, a band on the deck slab edge
    b.windowWall([BR.u1, BRM.w0], [BR.u0, BRM.w0], BR.y1 + 0.4, BRM.y1 - 0.6, BAND, { style: 'ribbon', cols: 6, rows: 1, lit: 0.5, seed: 50 });
    b.windowWall([BR.u0, BRM.w1], [BR.u1, BRM.w1], BR.y1 + 0.4, BRM.y1 - 0.6, BAND, { style: 'ribbon', cols: 6, rows: 1, lit: 0.5, seed: 51 });
    for (const w of [-16, 15]) b.box(bu, BR.y1, w, bl - 2, 0.7, 2.2, CONCRETE, { top: SHRUB });

    // terrace planters along the roof edges, greenery hanging over the fascias
    const planterU = (u0, u1, w, y, n) => {
      b.box((u0 + u1) / 2, y, w, u1 - u0, 0.8, 1.4, CONCRETE, { top: SHRUB });
      b.box((u0 + u1) / 2, y - 0.65, w + n * 1.1, u1 - u0 - 1, 0.9, 0.25, GREEN_DARK); // hangs over the edge
    };
    planterU(U_S + 1, U_12 - 0.5, -29.1, Y0, -1);
    planterU(-72.5, U_12 - 0.5, 31.1, Y0, 1);
    planterU(U_12 + 0.5, U_N - 0.6, 31.1, Y0, 1);
    planterU(U_S + 1, U_23 - 0.5, -25.1, Y1, -1);
    planterU(-73.5, U_12 - 0.5, 27.1, Y1, 1);
    planterU(U_S + 1, U_23 - 0.5, 23.1, Y2, 1);
    planterU(U_S + 1, U_23 - 0.5, -21.1, Y2, -1);
    // planter along the plaza edge of the lowest roof (beside the pool)
    b.box(U_N - 1.4, Y0, -8, 1.4, 0.8, 26, CONCRETE, { top: SHRUB });
    b.box(U_N + 0.2, Y0 - 0.65, -8, 0.25, 0.9, 25, GREEN_DARK);

    // roof gardens: pools (spilling from level to level), lawns with trees and shrub beds
    for (const [u0, u1, w0, w1, y] of POOLS) pool(b, u0, u1, w0, w1, y, true);
    falls(b, U_23, 1, 9, 19, Y1 + 0.42, Y2 + 0.5);
    falls(b, U_12, 1, 9, 19, Y0 + 0.42, Y1 + 0.5);
    // the big waterfall: the lowest pool drops over the plaza front into the basin
    const [bLo, bHi] = range(hAt, BASIN.u0, BASIN.u1, BASIN.w0, BASIN.w1);
    const basinTop = bHi + 0.55;
    falls(b, U_N, 1, 8.5, 27.5, bLo - 0.5, Y0 + 0.45, 0.7); // falls into the basin, clear of its rim
    // spill lip over the roof edge: front 6 cm behind the nearest falls strips, ends 6 cm inside the sheet's sides
    b.box(U_N + 0.22, Y0 + 0.2, 18, 1.14, 0.3, 18.88, FALLS, { emissive: FALLS_GLOW });
    b.prism(rect(BASIN.u0, BASIN.u1, BASIN.w0, BASIN.w1), bLo - 1, basinTop, CONCRETE, { holes: [rect(BASIN.u0 + 0.45, BASIN.u1 - 0.45, BASIN.w0 + 0.45, BASIN.w1 - 0.45)], top: SPANDREL });
    b.box((BASIN.u0 + BASIN.u1) / 2, bLo - 1, (BASIN.w0 + BASIN.w1) / 2, BASIN.u1 - BASIN.u0 - 0.7, basinTop - 0.15 - (bLo - 1), BASIN.w1 - BASIN.w0 - 0.7, WATER, { emissive: POOL_GLOW });
    for (const w of [11, 18, 25]) b.light(BASIN.u0 + 1.2, basinTop + 0.4, w, POOL_LAMP, 3.5);
    for (const w of [12, 18, 24]) b.puff(U_N + 1.4, basinTop + 0.2, w, 0xf4f8fa, 2.4, { period: 2.8, phase: w * 0.13 }); // spray

    const trees = [
      [-68, -14, Y2], [-58, -9, Y2], [-48, -15, Y2], [-38, -9, Y2], [-70, -6, Y2], [-53, -16, Y2],
      [-28, -18, Y1], [-17, -12, Y1], [-6, -19, Y1], [3, -11, Y1], [-24, 24, Y1], [-8, 24, Y1], [2, 24.5, Y1],
      [16, -15, Y0], [26, -9, Y0], [35, -16, Y0],
    ];
    trees.forEach(([u, w, y], i) => tree(b, u, y, w, 0.9 + (i % 3) * 0.12, i % 2 ? GREEN : GREEN_DARK));
    // shrub beds (raised planters) on the roof lawns
    for (const [u, w, y, lu, lw] of [[-60, -2, Y2, 14, 3], [-42, -2, Y2, 10, 3], [-14, -2, Y1, 18, 3], [22, 0, Y0, 14, 3], [-16, 23.5, Y1, 8, 2.6]]) {
      b.box(u, y, w, lu, 0.7, lw, CONCRETE, { top: SHRUB });
    }

    // ---- stramps ---------------------------------------------------------------------------------------------
    const [sLo] = range(hAt, ST.u0, ST.u1, ST.w0, ST.w1);
    const yb = sLo - 0.1;
    const sw = ST.w1 - ST.w0;
    const yTop = Y0 + 0.15; // landing a step above the roof garden (no coplanar overlap with the roof)
    b.stairs((ST.u0 + ST.u1) / 2, yb, (ST.w0 + ST.w1) / 2, sw, yTop - yb, ST.u1 - ST.u0, 16, STEP, { rotY: Math.PI / 2 });
    // landing up to the top step (it ran 0.1 m into the flight: coplanar sides and top)
    b.box((LANDING.u0 - 0.1 + ST.u0) / 2, foot, (ST.w0 + ST.w1) / 2, ST.u0 - LANDING.u0 + 0.1, yTop - foot, sw, STEP, { top: STEP });
    // three ramp legs zig-zagging across the flight
    const lineY = (u) => yb + ((ST.u1 - u) / (ST.u1 - ST.u0)) * (yTop - yb);
    // hidden sloped soffit just under the step nosings (closes the flight from below)
    b.quad([ST.u1, yb - 0.05, ST.w0], [ST.u1, yb - 0.05, ST.w1], [ST.u0, yTop - 0.05, ST.w1], [ST.u0, yTop - 0.05, ST.w0], STEP, { out: [0.2, 1, 0] });
    const legs = [[41.2, -36.6], [32, -23.4], [22.8, -36.6], [ST.u0 + 0.6, -23.4]];
    for (let i = 0; i < legs.length - 1; i++) {
      const [ua, wa] = legs[i];
      const [ub, wb] = legs[i + 1];
      // ramp slab cut into the flight (no underside: it lies on the steps)
      b.strip([[ua, lineY(ua), wa], [ub, lineY(ub), wb]], -1.2, 1.2, -0.03, 0.45, SPANDREL, { faces: 'tlr', caps: true });
      // switchback landing: its top kept 6 cm or more off every tread top under it (one lay 1.5 cm over a tread)
      const run = (ST.u1 - ST.u0) / 16;
      const rise = (yTop - yb) / 16;
      let top = lineY(ub) + 0.45;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < 16; i++) {
          const tu0 = ST.u1 - (i + 1) * run;
          const tu1 = ST.u1 - i * run;
          const ty = yb + (i + 1) * rise;
          if (tu1 > ub - 1.5 && tu0 < ub + 1.5 && Math.abs(top - ty) < 0.06) top = ty + 0.07;
        }
      }
      b.box(ub, lineY(ub) - 0.3, wb, 3.0, top - (lineY(ub) - 0.3), 3.0, SPANDREL);
    }
    // low parapet on the Hornby side of the flight
    b.strip([[ST.u1, yb, ST.w0 - 0.15], [ST.u0, yTop, ST.w0 - 0.15]], -0.2, 0.2, -0.6, 1.0, CONCRETE, { faces: 'tlr', caps: true });

    // ---- lower plaza -----------------------------------------------------------------------------------------
    // paving draped over the terrain (no cut possible): each 16 m terrain triangle under the plaza, clipped to the
    // plaza outline and lifted PAVE_LIFT m, so it is exactly parallel to the ground (no poke-through, no float)
    drapedPaving(b, ctx, rect(PLAZA.u0, PLAZA.u1, PLAZA.w0, PLAZA.w1), PAVE_LIFT, PAVING);
    // a kerb skirt along the open plaza edges (the paving edge stands PAVE_LIFT above the ground)
    for (const [a, c] of [[[PLAZA.u0, PLAZA.w0], [PLAZA.u1, PLAZA.w0]], [[PLAZA.u1, PLAZA.w0], [PLAZA.u1, PLAZA.w1]], [[PLAZA.u1, PLAZA.w1], [PLAZA.u0, PLAZA.w1]]]) {
      const n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 6);
      for (let k = 0; k < n; k++) {
        const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
        const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
        const out = [q[1] - p[1], 0, -(q[0] - p[0])];
        b.quad([p[0], hAt(p[0], p[1]) - 0.4, p[1]], [q[0], hAt(q[0], q[1]) - 0.4, q[1]], [q[0], hAt(q[0], q[1]) + PAVE_LIFT + 0.04, q[1]], [p[0], hAt(p[0], p[1]) + PAVE_LIFT + 0.04, p[1]], STEP, { out });
      }
    }
    // the rink: ice slab, low white boards with a gate towards Robson, four light masts
    const [rLo, rHi] = range(hAt, RINK.u0, RINK.u1, RINK.w0, RINK.w1);
    const iceY = rHi + 0.35;
    b.box((RINK.u0 + RINK.u1) / 2, rLo - 0.6, (RINK.w0 + RINK.w1) / 2, RINK.u1 - RINK.u0 + 0.3, iceY - rLo + 0.6, RINK.w1 - RINK.w0 + 0.3, STEP, { top: ICE });
    const bt = 0.3;
    const bh = 1.05;
    const bY = iceY - 0.25;
    const ru = RINK.u1 - RINK.u0;
    const rw = RINK.w1 - RINK.w0;
    b.box((RINK.u0 + RINK.u1) / 2, bY, RINK.w0 - bt / 2, ru + bt * 2, bh + 0.25, bt, BOARDS);
    b.box((RINK.u0 + RINK.u1) / 2, bY, RINK.w1 + bt / 2, ru + bt * 2, bh + 0.25, bt, BOARDS);
    b.box(RINK.u1 + bt / 2, bY, (RINK.w0 + RINK.w1) / 2, bt, bh + 0.25, rw, BOARDS);
    const gate = 4.5;
    const seg = (rw - gate) / 2;
    b.box(RINK.u0 - bt / 2, bY, RINK.w0 + seg / 2, bt, bh + 0.25, seg, BOARDS); // gate towards the plaza
    b.box(RINK.u0 - bt / 2, bY, RINK.w1 - seg / 2, bt, bh + 0.25, seg, BOARDS);
    for (const [u, w] of [[RINK.u0 - 1.2, RINK.w0 - 1.2], [RINK.u1 + 1.2, RINK.w0 - 1.2], [RINK.u0 - 1.2, RINK.w1 + 1.2], [RINK.u1 + 1.2, RINK.w1 + 1.2]]) {
      const g = hAt(u, w);
      b.cylinder(u, g - 0.5, w, 0.16, 0.12, 7.5, POLE, { n: 4, top: false });
      b.light(u, g + 7.2, w, LAMP, 5);
    }

    // stepped seating rim on the Hornby side (three steps up to a walk), the "sunken" edge of the rink
    const [mLo, mHi] = range(hAt, RIM.u0, RIM.u1, RIM.w0, RIM.w1);
    const rimTop = mHi + RAISE;
    // rim block 6 cm proud of the plaza kerb skirt and of the flight's sides (its faces lay in their planes)
    b.box((RIM.u0 + RIM.u1) / 2, mLo - 0.8, RIM.w0 + 1.47, RIM.u1 - RIM.u0 + 0.12, rimTop - mLo + 0.8, 3.06, STEP);
    b.stairs((RIM.u0 + RIM.u1) / 2, mLo - 0.2, RIM.w1 - 2.05, RIM.u1 - RIM.u0, rimTop - mLo + 0.2, 4.1, 4, STEP);
    // shrub planters on the rim walk (the data's street trees along Hornby stand in it)
    for (const u of [RIM.u0 + 10, RIM.u0 + 17]) b.box(u, rimTop, RIM.w0 + 1.5, 4, 0.6, 1.8, CONCRETE, { top: SHRUB });

    // raised dome deck (street level over the lower concourse) with broad steps down to the rink
    const [dLo, dHi] = range(hAt, DECK.u0, DECK.u1, DECK.w0, DECK.w1);
    const deckTop = dHi + 0.6;
    b.box((DECK.u0 + DECK.u1) / 2, dLo - 0.8, (DECK.w0 + DECK.w1) / 2, DECK.u1 - DECK.u0, deckTop - dLo + 0.8, DECK.w1 - DECK.w0, STEP, { top: PAVING });
    b.stairs((DECK.u0 + DECK.u1) / 2, dLo - 0.2, DECK.w0 - 1.6, DECK.u1 - DECK.u0, deckTop - dLo + 0.2, 3.2, 4, STEP, { rotY: Math.PI });
    b.stairs(DECK.u1 + 1.6, dLo - 0.2, (DECK.w0 + DECK.w1) / 2 - 4, DECK.w1 - DECK.w0 - 10, deckTop - dLo + 0.2, 3.2, 4, STEP, { rotY: Math.PI / 2 });

    // ---- domes and kiosks --------------------------------------------------------------------------------
    DOMES.forEach((d, i) => {
      const base = i === 0 ? deckTop : range(hAt, d.u - d.r, d.u + d.r, d.w - d.r, d.w + d.r)[1] + 0.2;
      const lo = i === 0 ? dLo - 0.8 : range(hAt, d.u - d.r, d.u + d.r, d.w - d.r, d.w + d.r)[0] - 0.6;
      b.cylinder(d.u, lo, d.w, d.r + 0.4, d.r + 0.4, base + 0.7 - lo, CONCRETE, { n: 12, top: SPANDREL });
      b.cylinder(d.u, base + 0.7, d.w, d.r, d.r, 1.5, DOME_GLASS, { n: 12, top: false, emissive: DOME_GLOW });
      const y = base + 2.2;
      b.dome(d.u, y, d.w, d.r, d.r * 0.62, DOME_GLASS, { n: 12, rings: 4, emissive: DOME_GLOW });
      b.cylinder(d.u, y, d.w, d.r + 0.08, d.r + 0.08, 0.35, RIB, { n: 12, top: false });
      // ribs over the dome (on the outside of the shell)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 12;
        const pts = [];
        for (let s = 0; s <= 3; s++) {
          const t = (s / 3) * Math.PI * 0.5;
          const rr = Math.cos(t) * (d.r + 0.12);
          pts.push([d.u + Math.cos(a) * rr, y + Math.sin(t) * (d.r * 0.62 + 0.12), d.w + Math.sin(a) * rr]);
        }
        for (let s = 0; s < 3; s++) b.tube(pts[s], pts[s + 1], 0.14, RIB, { n: 3 });
      }
      b.light(d.u, y + 1.5, d.w, DOME_GLOW, d.r * 1.6);
    });
    KIOSKS.forEach((k, i) => {
      const [kLo, kHi] = range(hAt, k.u - 4, k.u + 4, k.w - 4, k.w + 4);
      const y0 = i === 0 ? deckTop : kHi + 0.2;
      const base = i === 0 ? dLo - 0.8 : kLo - 0.6;
      b.box(k.u, base, k.w, 7.6, y0 + 3.6 - base, 7.6, CONCRETE, { top: SPANDREL });
      b.windowRing(rect(k.u - 3.8, k.u + 3.8, k.w - 3.8, k.w + 3.8), y0 + 0.3, y0 + 3.0, BAND, { style: 'curtain', bay: 2.5, rows: 1, lit: 0.8, seed: 60 + i });
    });

    // night: lamps along the Robson edge of the plaza and under the bridge
    for (const w of [-30, -8, 10, 30]) {
      const g = hAt(84, w);
      b.cylinder(84, g - 0.3, w, 0.13, 0.1, 4.6, POLE, { n: 4, top: false });
      b.light(84, g + 4.4, w, LAMP, 3.5);
    }
    b.light(-86, 5.0, 0, LAMP, 4);
    b.light(-86, 5.0, 12, LAMP, 4);
  } else {
    // far LOD: glazing bands as dark strips, pools, falls, rink, domes, the stramp flight as one slope
    const band = (a, c, y0, y1, n) => b.quad([a[0] + n[0] * 0.1, y0, a[1] + n[1] * 0.1], [c[0] + n[0] * 0.1, y0, c[1] + n[1] * 0.1], [c[0] + n[0] * 0.1, y1, c[1] + n[1] * 0.1], [a[0] + n[0] * 0.1, y1, a[1] + n[1] * 0.1], GLASS_FAR, { out: [n[0], 0, n[1]] });
    band([U_S, -30.05], [U_12, -30.05], 1.5, 4.1, [0, -1]);
    band([-73.5, 32.05], [U_N, 32.05], 1.5, 4.1, [0, 1]);
    band([U_N + 0.05, -22], [U_N + 0.05, 32], 1.5, 4.1, [1, 0]);
    for (const [u0, u1, w0, w1, y] of POOLS) pool(b, u0, u1, w0, w1, y, false);
    falls(b, U_N, 1, 8.5, 27.5, 0.2, Y0 + 0.3, 0.32, false);
    const P = [[ST.u1, 0, ST.w0], [ST.u1, 0, ST.w1], [ST.u0, Y0, ST.w1], [ST.u0, Y0, ST.w0]];
    b.quad(P[0], P[1], P[2], P[3], STEP, { out: [1, 1, 0] });
    const [fLo, fHi] = range(hAt, RINK.u0, RINK.u1, RINK.w0, RINK.w1);
    b.box((RINK.u0 + RINK.u1) / 2, fLo - 0.5, (RINK.w0 + RINK.w1) / 2, RINK.u1 - RINK.u0, fHi - fLo + 0.85, RINK.w1 - RINK.w0, ICE);
    for (const d of DOMES) {
      b.cylinder(d.u, -1, d.w, d.r, d.r, 3.4, CONCRETE, { n: 8, top: false });
      b.dome(d.u, 2.4, d.w, d.r, d.r * 0.62, DOME_GLASS, { n: 8, rings: 2, emissive: DOME_GLOW });
    }
    for (const [u, w, y] of [[-60, -12, Y2], [-45, -12, Y2], [-20, -15, Y1], [0, -15, Y1], [22, -12, Y0], [-70, -2, Y2]]) b.cylinder(u, y, w, 2.2, 0, 5, GREEN_DARK, { n: 4 });
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 6, base: 0.8 });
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
  const f = footY(ctx);
  const hAt = hAtFn(ctx);
  const W = (poly) => poly.map(toWorld);
  const out = [];
  out.push(...polyCollider(W(L0), f, Y0));
  out.push(...polyCollider(W(rect(LANDING.u0, ST.u1, ST.w0 - 0.4, ST.w1)), f, Y0)); // stramps: blocked, not climbable
  out.push(...polyCollider(W(rect(BASIN.u0, BASIN.u1, BASIN.w0, BASIN.w1)), f, 2));
  out.push(...polyCollider(W(rect(RIM.u0, RIM.u1, RIM.w0, RIM.w1)), f, 2.5));
  out.push(...polyCollider(W(rect(DECK.u0, DECK.u1 + 3.2, DECK.w0 - 3.2, DECK.w1)), f, 2.5));
  // rink boards with the gate towards Robson
  const t = 0.3;
  const gate = 4.5;
  const seg = (RINK.w1 - RINK.w0 - gate) / 2;
  for (const r of [
    rect(RINK.u0 - t, RINK.u1 + t, RINK.w0 - t, RINK.w0),
    rect(RINK.u0 - t, RINK.u1 + t, RINK.w1, RINK.w1 + t),
    rect(RINK.u1, RINK.u1 + t, RINK.w0, RINK.w1),
    rect(RINK.u0 - t, RINK.u0, RINK.w0, RINK.w0 + seg),
    rect(RINK.u0 - t, RINK.u0, RINK.w1 - seg, RINK.w1),
  ]) out.push(...polyCollider(W(r), f, 2));
  out.push(...polyCollider(W(rect(PIER.u0, PIER.u1, PIER.w0, PIER.w1)), f, BR.y0));
  const d = DOMES[1];
  const [dx, dz] = toWorld([d.u, d.w]);
  out.push(...circleCollider(dx, dz, d.r + 0.4, f, hAt(d.u, d.w) + 4, 10));
  const k = KIOSKS[1];
  out.push(...polyCollider(W(rect(k.u - 3.8, k.u + 3.8, k.w - 3.8, k.w + 3.8)), f, 4));
  return out;
}

export const beacon = { x: 0, y: 24, z: 0 };
