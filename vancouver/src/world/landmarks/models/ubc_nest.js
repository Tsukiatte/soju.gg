// UBC University Boulevard heart, north side: the AMS Student Nest (student union, 2015), the UBC Life
// Building (the 1968 old SUB) behind it and the Robert H. Lee Alumni Centre (2012) on the plaza.
// * Nest: a big glass box on the campus grid, four storeys of curtain wall with vertical timber fins, a fifth
//   floor stepped back over an L, a green roof with a planted terrace, a white roof edge, and the raised
//   south-east wing over the plaza and the drop-off loop (LiDAR 2_12:0:105 south part and 106 / 107 / 108:
//   18.9 m top, 5.5 m clear underneath) on round columns, with a timber soffit and the name band facing
//   University Boulevard.
// * Life Building: long, low brutalist concrete, three storeys of deep concrete bands over dark ribbon windows,
//   mechanical penthouse on the roof.
// * Alumni Centre: three storeys of glass in a pale stone frame with a timber soffit, a taller glass atrium.
// Footprints = the LiDAR outlines (lm_footprints, records 2_12:0:104/109/105 Nest, :103 Life, :122 Alumni) in
// the campus grid frame: u along bearing 62 (University Blvd, east-north-east), v along bearing 152 (south-
// south-east), origin = the landmark point (-27680, -6290). Heights from LiDAR (26.9 / 19.5 / 12.7 / 16.9 m).
// Lettering (plain block letters): AMS STUDENT NEST on the timber band of the south-east wing, ROBERT H. LEE
// ALUMNI CENTRE on the Alumni Centre's south-west roof band. About 1,600 triangles near, ~100 far.
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'ubc_nest';

const DEG = Math.PI / 180;
const GRID = 332; // builder yaw: local +x = u (bearing 62), local +z = v (bearing 152)
const CU = Math.cos(28 * DEG);
const SU = Math.sin(28 * DEG);
/** grid (u, v) -> model-local world-axis (x, z) */
const W = (u, v) => [u * CU + v * SU, -u * SU + v * CU];

const GLASS = 0x5f7884;
const GLASS_2 = 0x6d8794;
const FRAME = 0xe4e2dc;
const WOOD = 0xa9733f;
const WOOD_DARK = 0x7f5430;
const ROOF = 0x9a978f;
const GREEN = 0x6a8c4c;
const GREEN_2 = 0x58793f;
const CONCRETE = 0xc6bfb1;
const CONCRETE_DARK = 0x9d978b;
const BAND = 0x343a3f;
const STONE = 0xd9d3c6;
const LETTER_GLOW = [0.95, 0.93, 0.85];
const LETTER_DARK = 0x2a2522;
const LAMP = [1.0, 0.88, 0.66];

// ---- plan (u, v) -------------------------------------------------------------------------------------
const NEST = { u0: -22, u1: 26.6, v0: -51, v1: 39.6 };
const NEST_Y4 = 19.5; // podium roof (four storeys)
const NEST_Y5 = 26.9; // fifth floor roof
// fifth floor: L over the north part and the east side (LiDAR 26.9 m part), set back 1.2 m from the podium edge
const NEST_UP = [[-20.6, -49.8], [25.4, -49.8], [25.4, 38.4], [3.2, 38.4], [3.2, 7.8], [-20.6, 7.8]];
// raised south-east wing (LiDAR outline 105 south part + 106 / 107 / 108), starts 0.6 m inside the podium; it
// spans the service loop (road 165911, u 12.5 - 27.5, v 60.5 - 68.3), so its underside stays >= 5.4 m up
const WING = [[0.5, 39.0], [28.4, 39.0], [32.4, 58.3], [32.6, 70.25], [10.4, 70.25], [8, 68.4]];
const WING_Y1 = 18.9; // roof over the landmark ground
const WING_CLEAR = 5.4; // underside over the highest ground below it
const WING_COLS = [[3, 43], [16, 43], [29.6, 50], [31, 68.4], [20, 69.2]]; // off the loop road
const WING_BAND = { u0: 11.2, u1: 32.4, v: 70.25 }; // timber name band on the south face
const LIFE = [[-12.3, -126.8], [10.4, -126.9], [27.6, -128.5], [80.5, -128.7], [80.9, -57.1], [-11.9, -56.8]];
const LIFE_H = 12.7;
const ALUM = [[-10.3, 48.1], [-62.2, 48], [-62.2, 69], [-46.1, 69], [-13.9, 77.5], [-14, 65.9], [-10.3, 65.8]];
const ALUM_H = 13.2;
const ATRIUM = { u0: -30, u1: -14.5, v0: 50, v1: 72, h: 16.9 };

function groundFn(ctx) {
  return (u, v) => (ctx.heightAt ? ctx.heightAt(...W(u, v)) : 0);
}

function span(g, poly) {
  let lo = Infinity;
  let hi = -Infinity;
  let sx = 0;
  let sz = 0;
  for (const [u, v] of poly) {
    sx += u / poly.length;
    sz += v / poly.length;
  }
  for (const [u, v] of [...poly, [sx, sz]]) {
    const h = g(u, v);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo, hi, mid: g(sx, sz) };
}

const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

/** vertical timber fins on a straight face a -> c (grid, seen from outside, a on the left), 27 cm out; each fin
 * starts 0.3 m under the ground at its own foot (g = ground in grid coordinates) */
function fins(b, g, a, c, y1, step, color) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const tu = (c[0] - a[0]) / len;
  const tv = (c[1] - a[1]) / len;
  const nu = -tv; // outward normal (same side as Builder.windowWall)
  const nv = tu;
  const n = Math.floor(len / step);
  for (let i = 1; i < n; i++) {
    const s = (i * len) / n;
    const u = a[0] + tu * s + nu * 0.12; // 3 cm into the wall, 27 cm out
    const v = a[1] + tv * s + nv * 0.12;
    const y0 = g(u, v) - 0.3;
    b.box(u, y0, v, Math.abs(nu) > 0.5 ? 0.3 : 0.22, y1 - y0, Math.abs(nu) > 0.5 ? 0.22 : 0.3, color);
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  b.save().yaw(GRID * DEG);

  // ---- Nest ----------------------------------------------------------------------------------------
  const nestPoly = rect(NEST.u0, NEST.u1, NEST.v0, NEST.v1);
  const ns = span(g, nestPoly);
  const nFoot = ns.lo - 3;
  const nBase = ns.hi + 0.4; // glazing starts above the highest ground
  const y4 = ns.mid + NEST_Y4;
  const y5 = ns.mid + NEST_Y5;
  b.prism(nestPoly, nFoot, y4, GLASS, { top: GREEN });
  b.prism(NEST_UP, y4, y5, GLASS_2, { top: ROOF });
  if (detailed) {
    // curtain wall: storeys of 4.5 m on the podium, the fifth floor taller
    const podRows = Math.max(3, Math.round((y4 - nBase) / 4.5));
    b.windowWall([NEST.u0, NEST.v1], [NEST.u1, NEST.v1], nBase, y4 - 1.0, GLASS, { style: 'curtain', cols: 16, rows: podRows, lit: 0.7, seed: 1 });
    b.windowWall([NEST.u1, NEST.v1], [NEST.u1, NEST.v0], nBase, y4 - 1.0, GLASS, { style: 'curtain', cols: 28, rows: podRows, lit: 0.65, seed: 2 });
    b.windowWall([NEST.u1, NEST.v0], [NEST.u0, NEST.v0], nBase, y4 - 1.0, GLASS, { style: 'curtain', cols: 16, rows: podRows, lit: 0.6, seed: 3 });
    b.windowWall([NEST.u0, NEST.v0], [NEST.u0, NEST.v1], nBase, y4 - 1.0, GLASS, { style: 'curtain', cols: 28, rows: podRows, lit: 0.65, seed: 4 });
    b.windowRing(NEST_UP, y4 + 0.6, y5 - 1.0, GLASS_2, { style: 'curtain', bay: 3.0, rows: 1, lit: 0.6, seed: 9 });
    // white roof edges (fascia bands 25 cm proud) on both levels
    for (const [poly, y] of [[nestPoly, y4 - 1.0], [NEST_UP, y5 - 1.0]]) {
      b.strip([...poly, poly[0]].map(([u, v]) => [u, y, v]), -0.25, 0.25, 0, 1.15, FRAME, { faces: 'tblr', caps: false });
    }
    // timber fins on the long east and west faces and the plaza face
    fins(b, g, [NEST.u1, NEST.v1], [NEST.u1, NEST.v0], y4 - 1.0, 3.6, WOOD);
    fins(b, g, [NEST.u0, NEST.v0], [NEST.u0, NEST.v1], y4 - 1.0, 3.6, WOOD);
    // green roof: planting beds and the terrace deck on the podium roof (west of the fifth floor L)
    b.box(-9, y4, 23, 18, 0.35, 12, WOOD_DARK); // terrace deck (stands 35 cm on the roof)
    for (const [u, v, w, d] of [[-16, 12, 5, 3], [-3, 12, 5, 3], [-17, 33, 5, 4], [-2, 33, 3, 4]]) b.box(u, y4, v, w, 0.7, d, CONCRETE_DARK, { top: GREEN_2 });
    for (const [u, v] of [[-16, 12], [-3, 12], [-17, 33]]) b.cylinder(u, y4 + 0.6, v, 1.4, 0, 3.2, GREEN_2, { n: 5 });
    // rooftop plant room on the fifth floor
    b.box(14, y5, -20, 14, 2.6, 12, CONCRETE_DARK, { top: ROOF });
  }

  // ---- south-east wing on columns -------------------------------------------------------------------
  const ws = span(g, WING);
  const wy0 = ws.hi + WING_CLEAR;
  const wy1 = ns.mid + WING_Y1;
  b.prism(WING, wy0, wy1, GLASS, { top: ROOF, bottom: WOOD }); // timber soffit
  if (detailed) {
    b.windowRing(WING, wy0 + 0.9, wy1 - 1.0, GLASS, { style: 'curtain', bay: 3.0, rows: 3, lit: 0.7, seed: 12, minLen: 4 });
    b.strip([...WING, WING[0]].map(([u, v]) => [u, wy1 - 1.0, v]), -0.25, 0.25, 0, 1.15, FRAME, { faces: 'tblr', caps: false });
    b.strip([...WING, WING[0]].map(([u, v]) => [u, wy0, v]), -0.2, 0.2, -0.05, 0.85, FRAME, { faces: 'tblr', caps: false });
    for (const [u, v] of WING_COLS) b.cylinder(u, g(u, v) - 0.5, v, 0.38, 0.38, wy0 - g(u, v) + 0.6, FRAME, { n: 8 });
    // timber name band across the south face (35 cm proud), the name in dark letters, lit at night
    const wb = WING_BAND;
    const by0 = wy1 - 4.6;
    b.box((wb.u0 + wb.u1) / 2, by0, wb.v + 0.15, wb.u1 - wb.u0, 3.4, 0.4, WOOD, { bottom: WOOD_DARK });
    for (let u = wb.u0 + 0.8; u < wb.u1 - 0.4; u += 1.7) b.box(u, by0 + 2.75, wb.v + 0.37, 0.22, 0.55, 0.12, WOOD_DARK);
    addText(b, 'AMS STUDENT NEST', { x: (wb.u0 + wb.u1) / 2, y: by0 + 0.5, z: wb.v + 0.35, facing: 180, valign: 'bottom', height: 1.5, color: LETTER_DARK, glow: LETTER_GLOW, maxWidth: wb.u1 - wb.u0 - 1.6 });
    // entrance lights under the soffit
    for (const [u, v] of [[6, 45], [18, 47], [26, 55]]) b.light(u, wy0 - 0.25, v, LAMP, 3.0);
  }

  // ---- Life Building (old SUB) ------------------------------------------------------------------------
  const ls = span(g, LIFE);
  const lFoot = ls.lo - 3;
  const lTop = ls.mid + LIFE_H;
  b.prism(LIFE, lFoot, lTop, CONCRETE, { top: ROOF });
  if (detailed) {
    const lBase = ls.hi + 0.4;
    // three storeys: dark ribbon windows under deep concrete bands (bands 45 cm proud)
    const story = (lTop - 1.2 - lBase) / 3;
    for (let k = 0; k < 3; k++) {
      const y = lBase + k * story;
      b.windowRing(LIFE, y + 0.2, y + story - 1.0, BAND, { style: 'ribbon', bay: 3.4, rows: 1, lit: 0.55, seed: 20 + k, minLen: 6 });
      b.strip([...LIFE, LIFE[0]].map(([u, v]) => [u, y + story - 1.0, v]), -0.45, 0.05, 0, 1.0, CONCRETE, { faces: 'tbl', caps: false });
    }
    b.strip([...LIFE, LIFE[0]].map(([u, v]) => [u, lTop - 0.9, v]), -0.3, 0.12, 0, 1.2, CONCRETE_DARK, { faces: 'tlr', caps: false }); // parapet
    b.box(34, lTop, -92, 30, 3.2, 18, CONCRETE_DARK, { top: ROOF }); // mechanical penthouse
    b.box(10, lTop, -75, 10, 2.0, 8, CONCRETE_DARK, { top: ROOF });
  }

  // ---- Alumni Centre ---------------------------------------------------------------------------------
  const as = span(g, ALUM);
  const aFoot = as.lo - 3;
  const aTop = as.mid + ALUM_H;
  b.prism(ALUM, aFoot, aTop, GLASS_2, { top: ROOF });
  const at = ATRIUM;
  b.box((at.u0 + at.u1) / 2, aTop - 0.3, (at.v0 + at.v1) / 2, at.u1 - at.u0, as.mid + at.h - aTop + 0.3, at.v1 - at.v0, GLASS, { top: FRAME });
  if (detailed) {
    const aBase = as.hi + 0.4;
    b.windowRing(ALUM, aBase, aTop - 1.1, GLASS_2, { style: 'curtain', bay: 2.8, rows: 3, lit: 0.7, seed: 30 });
    b.windowRing(rect(at.u0, at.u1, at.v0, at.v1), aTop + 0.3, as.mid + at.h - 0.8, GLASS, { style: 'curtain', bay: 2.6, rows: 1, lit: 0.75, seed: 31 });
    // stone frame: roof slab edge (strip 30 cm proud), corner piers
    b.strip([...ALUM, ALUM[0]].map(([u, v]) => [u, aTop - 1.1, v]), -0.3, 0.3, 0, 1.3, STONE, { faces: 'tblr', caps: false });
    for (const [u, v] of [[-62.2, 48], [-62.2, 69], [-10.3, 48.1], [-10.3, 65.8]]) b.box(u, aFoot, v, 1.4, aTop - 1.1 - aFoot, 1.4, STONE);
    // timber soffit under the plaza-side overhang
    b.box(-36, aTop - 1.35, 47.2, 50, 0.3, 2.4, WOOD, { bottom: WOOD_DARK });
    // the name on the stone roof band of the south-west face (band front 30 cm out at v = 69.3)
    // dark letters on the pale stone (light letters did not read); clear of the corner pier at u = -62.2
    addText(b, 'ROBERT H. LEE ALUMNI CENTRE', { x: -53.6, y: aTop - 1.0, z: 69.3, facing: 180, valign: 'bottom', height: 0.75, color: LETTER_DARK, glow: LETTER_GLOW, maxWidth: 14.4 });
  }

  // ---- far LOD extras: dark glazing bands so the boxes read as glass at a distance --------------------
  if (!detailed) {
    const band = (a, c, y0, y1, col) => {
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const nu = (c[1] - a[1]) / len;
      const nv = -(c[0] - a[0]) / len;
      const o = 0.1;
      b.quad([a[0] + nu * o, y0, a[1] + nv * o], [c[0] + nu * o, y0, c[1] + nv * o], [c[0] + nu * o, y1, c[1] + nv * o], [a[0] + nu * o, y1, a[1] + nv * o], col, { out: [nu, 0, nv] });
    };
    const lBase = ls.hi + 0.4;
    for (let i = 0; i < LIFE.length; i++) {
      const a = LIFE[(i + 1) % LIFE.length];
      const c = LIFE[i];
      if (Math.hypot(c[0] - a[0], c[1] - a[1]) > 6) band(a, c, lBase + 1, lBase + 2.4, BAND);
    }
    const wb = WING_BAND;
    band([wb.u1, wb.v], [wb.u0, wb.v], ns.mid + WING_Y1 - 4.6, ns.mid + WING_Y1 - 1.2, WOOD);
  }
  b.restore();
  b.bakeAO({ ground: Math.min(ns.lo, ls.lo, as.lo), height: 8, base: 0.78 });
  if (detailed) {
    for (const [u, v] of [[-20, 41], [4, 48], [21, 44], [27, -10], [-23, -20]]) {
      const [x, z] = W(u, v);
      b.light(x, g(u, v) + 4, z, LAMP, 2.4);
    }
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(30, -90), g(-36, 60)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const out = [];
  for (const poly of [rect(NEST.u0, NEST.u1, NEST.v0, NEST.v1), LIFE, ALUM]) {
    const s = span(g, poly);
    out.push(...polyCollider(poly.map(([u, v]) => W(u, v)), s.lo - 3, s.hi + 4));
  }
  for (const [u, v] of WING_COLS) {
    const y = g(u, v);
    out.push(...polyCollider(rect(u - 0.4, u + 0.4, v - 0.4, v + 0.4).map(([a, c]) => W(a, c)), y - 1, y + 4));
  }
  return out;
}

export const beacon = { x: 0, y: 34, z: 0 };
