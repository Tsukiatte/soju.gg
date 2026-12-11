// Richmond City Hall (6911 No. 3 Road at Granville Avenue, opened 2000): an eight-storey administration
// tower of glass between pale stone piers on the No. 3 Road side, joined by a long two-storey glazed galleria
// wing to the round council chamber drum; a paved civic plaza with tree rows on the north side of the galleria
// and a water garden of long reflecting pools between the building and Granville Avenue.
// Footprints from the LiDAR outline it replaces (lm_footprints, Overture group 30: tower:towers:89:194..199):
// tower core :195 (38.7 m), stepped lower block :196/:197 (22.4 - 25.6 m), stone fin :198 (30.7 m), low part and
// drum :194 (10.5 m; drum centre fitted to its arc, r 14). World axes, origin = (-19500, 5190).
// Roads (data): No. 3 Road west carriageway centre x = +70.4 (kerb ~66.6), Granville Avenue north carriageway
// z = +60.9 (kerb ~57.1), service lanes x = -81.9 and z = -69.9. Everything stays inside x -75..58, z -54..46.
// Signs (plain block letters): RICHMOND CITY HALL on a stone band of the tower block facing No. 3 Road (east)
// and on a double-sided granite monument at the No. 3 Road / Granville corner facing the intersection (SE).
import { Builder, polyCollider, circleCollider, boxCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, rectSpan, polySpan, pave, pool, tree, flagpole, lamp, bench, planter, monument } from './_cca_civic.js';

export const id = 'richmond_city_hall';

const GLASS = 0x5d7783;
const GLASS_2 = 0x6c8794;
const STONE = 0xd9d2c3;
const STONE_2 = 0xc6bead;
const ROOF = 0x9a978f;
const WHITE = 0xeeeeea;
const DRUM = 0xcfc6b5;
const GLASS_FAR = 0x637c88;

// ---- plan (model-local, world axes) -------------------------------------------------------------------
const BASE = { x0: -2.7, x1: 35.4, z0: -29.7, z1: 0, h: 22.4 }; // lower tower block
const TOWER = { x0: 6.3, x1: 30.7, z0: -25.4, z1: -5.4, h: 35.6 }; // tower core (glass)
const FIN = { x0: -2.4, x1: 4.8, z0: -28.9, z1: -13, h: 30.7 }; // stone fin west of the core
const WING = [[-66.8, -0.4], [26.8, -0.4], [26.8, 8], [4, 8], [4, 21], [-50.3, 21], [-50.3, 17.3], [-56.4, 17.3], [-56.4, 8.1], [-66.8, 8.1]];
const WING_H = 10;
const DRUMC = { x: 13.2, z: 17.8, r: 14, h: 9.2 };
const N_DRUM = 16;
const ring = (r, n = N_DRUM) => Array.from({ length: n }, (_, i) => [DRUMC.x + Math.cos((i / n) * Math.PI * 2) * r, DRUMC.z + Math.sin((i / n) * Math.PI * 2) * r]);
// paving (convex outlines), pools, trees
const PAVE_N = [[-74, -53], [-4, -53], [-4, -1.2], [-74, -1.2]]; // civic plaza
const PAVE_S = [[-62, 21.6], [50, 21.6], [50, 46], [-62, 46]]; // water garden walks
const PAVE_E = [[36, -36], [56, -36], [56, 21.6], [36, 21.6]]; // No. 3 Road forecourt
const POOLS = [[-48, -7, 26, 42.5], [-2.5, 44, 35, 42.5]];
const rect = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** glazing sill of one face a -> c (a on the left seen from outside): highest ground 0.6 m outside it + 0.45 */
function faceSill(g, a, c) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const nx = -(c[1] - a[1]) / len;
  const nz = (c[0] - a[0]) / len;
  let hi = -Infinity;
  const n = Math.max(2, Math.ceil(len / 4));
  for (let i = 0; i <= n; i++) hi = Math.max(hi, g(a[0] + ((c[0] - a[0]) * i) / n + nx * 0.6, a[1] + ((c[1] - a[1]) * i) / n + nz * 0.6));
  return hi + 0.45;
}
/** windowWall whose sill follows the ground of its own face */
function glaze(b, g, a, c, y1, color, o) {
  const y0 = faceSill(g, a, c);
  if (y1 - y0 > 1.5) b.windowWall(a, c, y0, y1, color, o);
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const bs = rectSpan(g, BASE.x0, BASE.x1, BASE.z0, BASE.z1);
  const ws = polySpan(g, WING);
  const ds = rectSpan(g, DRUMC.x - DRUMC.r, DRUMC.x + DRUMC.r, DRUMC.z - DRUMC.r, DRUMC.z + DRUMC.r);
  const y0 = bs.mid; // floor datum
  const foot = Math.min(bs.lo, ws.lo, ds.lo) - 3;
  const sill = Math.max(bs.hi, ws.hi, ds.hi) + 0.45; // glazing starts above the highest ground

  if (!detailed) {
    b.prism(rect(BASE.x0, BASE.x1, BASE.z0, BASE.z1), foot, y0 + BASE.h, STONE_2, { top: ROOF });
    b.prism(rect(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1), y0 + BASE.h - 0.4, y0 + TOWER.h + 2.6, GLASS_FAR, { top: WHITE });
    b.prism(WING, foot, y0 + WING_H, GLASS_FAR, { top: ROOF });
    b.cylinder(DRUMC.x, foot, DRUMC.z, DRUMC.r, DRUMC.r, y0 + DRUMC.h + 2.6 - foot, DRUM, { n: 8, top: ROOF });
    b.bakeAO({ ground: y0, height: 8, base: 0.78 });
    return b.toObject(id + ':far');
  }

  // ---- civic plaza, water garden, forecourt ------------------------------------------------------------
  pave(b, ctx, PAVE_N, CIVIC.paving);
  pave(b, ctx, PAVE_S, CIVIC.paving2);
  pave(b, ctx, PAVE_E, CIVIC.paving);
  for (const [x0, x1, z0, z1] of POOLS) {
    pool(b, g, x0, x1, z0, z1, { rimW: 0.6, rimH: 0.5 });
    for (let x = x0 + 4; x < x1 - 2; x += 8) b.light(x, g(x, (z0 + z1) / 2) + 0.9, (z0 + z1) / 2, [0.55, 0.85, 1.0], 2.2);
  }
  // a low cascade wall in the big pool (water spills over it)
  {
    const s = rectSpan(g, -30, -24, 30, 38.5);
    b.box(-27, s.lo - 0.3, 34.2, 6, s.hi + 1.35 - s.lo + 0.3, 1.0, STONE_2, { top: 0xd4e6ec });
  }

  // ---- lower tower block (stone and glass) --------------------------------------------------------------
  b.prism(rect(BASE.x0, BASE.x1, BASE.z0, BASE.z1), foot, y0 + BASE.h, STONE, { top: ROOF });
  const top = y0 + BASE.h - 1.2;
  const band0 = y0 + 9.4; // stone band with the name over the No. 3 Road entrance
  const band1 = y0 + 11.6;
  b.windowWall([BASE.x0, BASE.z0], [BASE.x0, BASE.z1], y0 + WING_H + 0.4, top, GLASS, { style: 'curtain', cols: 10, rows: 3, lit: 0.6, seed: 1 }); // west (above the galleria)
  glaze(b, g, [BASE.x0, BASE.z0], [BASE.x0, -0.6], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 10, rows: 2, lit: 0.8, seed: 13 }); // west, on the plaza
  glaze(b, g, [27.2, BASE.z1], [BASE.x1, BASE.z1], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 3, rows: 2, lit: 0.7, seed: 14 }); // south, east of the galleria
  glaze(b, g, [BASE.x1, BASE.z0], [BASE.x0, BASE.z0], top, GLASS, { style: 'curtain', cols: 12, rows: 6, lit: 0.6, seed: 2 }); // north
  glaze(b, g, [BASE.x1, BASE.z1], [BASE.x1, BASE.z0], band0 - 0.2, GLASS_2, { style: 'curtain', cols: 9, rows: 2, lit: 0.75, seed: 3 }); // east, ground floors
  b.windowWall([BASE.x1, BASE.z1], [BASE.x1, BASE.z0], band1 + 0.2, top, GLASS, { style: 'curtain', cols: 9, rows: 3, lit: 0.6, seed: 4 }); // east, upper
  b.windowWall([BASE.x0, BASE.z1], [BASE.x1, BASE.z1], y0 + WING_H + 0.4, top, GLASS, { style: 'curtain', cols: 12, rows: 3, lit: 0.6, seed: 5 }); // south
  // stone band (40 cm proud) across the east face, the name on it, facing No. 3 Road
  b.box(BASE.x1 + 0.2, band0, (BASE.z0 + BASE.z1) / 2, 0.4, band1 - band0, BASE.z1 - BASE.z0 - 1.0, STONE_2);
  addText(b, 'RICHMOND CITY HALL', { x: BASE.x1 + 0.4, y: (band0 + band1) / 2, z: (BASE.z0 + BASE.z1) / 2, facing: 90, valign: 'middle', height: 1.05, color: CIVIC.letter, glow: CIVIC.letterGlow, maxWidth: BASE.z1 - BASE.z0 - 3 });
  // corner piers (30 cm proud of both faces) and a roof parapet band
  for (const [x, z] of [[BASE.x0, BASE.z0], [BASE.x1, BASE.z0], [BASE.x1, BASE.z1]]) b.box(x, foot, z, 1.6, y0 + BASE.h + 0.6 - foot, 1.6, STONE_2);
  b.strip([[BASE.x0, top, BASE.z0], [BASE.x1, top, BASE.z0], [BASE.x1, top, BASE.z1], [BASE.x0, top, BASE.z1], [BASE.x0, top, BASE.z0]], -0.25, 0.25, 0, 1.75, STONE_2, { faces: 'tlr' });
  // No. 3 Road entrance: white canopy on two posts, lamps
  const cy = y0 + 4.4;
  b.box(BASE.x1 + 3.2, cy, -12.5, 6.0, 0.45, 12, WHITE, { bottom: 0xc9ccca });
  for (const z of [-17.5, -7.5]) b.box(BASE.x1 + 5.6, g(BASE.x1 + 5.6, z) - 0.3, z, 0.3, cy - g(BASE.x1 + 5.6, z) + 0.3, 0.3, WHITE);
  b.light(BASE.x1 + 3.2, cy - 0.3, -12.5, CIVIC.lamp, 4);

  // ---- tower core (glass) with stone fin, white roof plane over the plant room ----------------------------
  b.prism(rect(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1), y0 + BASE.h - 0.4, y0 + TOWER.h, GLASS_2, { top: ROOF });
  b.windowRing(rect(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1), y0 + BASE.h + 0.6, y0 + TOWER.h - 0.6, GLASS_2, { style: 'curtain', bay: 2.4, rows: 3, lit: 0.6, seed: 6 });
  b.prism(rect(FIN.x0, FIN.x1, FIN.z0, FIN.z1), y0 + BASE.h - 0.4, y0 + FIN.h, STONE, { top: ROOF });
  b.box(18.5, y0 + TOWER.h - 0.2, -15.4, 16, 2.3, 12, STONE_2, { top: ROOF }); // plant room
  b.box(18.5, y0 + TOWER.h + 2.0, -15.4, TOWER.x1 - TOWER.x0 + 2.4, 0.55, TOWER.z1 - TOWER.z0 + 2.4, WHITE, { bottom: 0xbfc2c2 }); // floating roof plane
  for (const [x, z] of [[TOWER.x0 + 1.5, TOWER.z0 + 1.5], [TOWER.x1 - 1.5, TOWER.z0 + 1.5], [TOWER.x1 - 1.5, TOWER.z1 - 1.5], [TOWER.x0 + 1.5, TOWER.z1 - 1.5]]) b.box(x, y0 + TOWER.h - 0.2, z, 0.35, 2.3, 0.35, WHITE);

  // ---- galleria wing: two storeys of glass, stone roof band ----------------------------------------------
  b.prism(WING, foot, y0 + WING_H, GLASS, { top: ROOF });
  glaze(b, g, [BASE.x0, -0.4], [-66.8, -0.4], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 26, rows: 2, lit: 0.8, seed: 7 }); // plaza face
  glaze(b, g, [-50.3, 21], [-0.6, 21], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 20, rows: 2, lit: 0.75, seed: 8 }); // water garden face
  glaze(b, g, [-66.8, -0.4], [-66.8, 8.1], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 3, rows: 2, lit: 0.7, seed: 9 });
  glaze(b, g, [-56.4, 8.1], [-56.4, 17.3], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 3, rows: 2, lit: 0.7, seed: 10 });
  glaze(b, g, [26.8, 8], [26.8, 0.2], y0 + WING_H - 1.3, GLASS_2, { style: 'curtain', cols: 3, rows: 2, lit: 0.7, seed: 11 });
  {
    const yb = y0 + WING_H - 1.3;
    const wpts = [[BASE.x0, -0.4], [-66.8, -0.4], [-66.8, 8.1], [-56.4, 8.1], [-56.4, 17.3], [-50.3, 17.3], [-50.3, 21], [1.5, 21]].map(([x, z]) => [x, yb, z]);
    b.strip(wpts, -0.3, 0.3, 0, 1.55, STONE, { faces: 'tlr' }); // roof band of the galleria
  }
  // plaza entrance: canopy on slim posts, a projecting glass vestibule
  b.box(-32, y0 + 4.6, -3.6, 12, 0.4, 6.4, WHITE, { bottom: 0xc9ccca });
  for (const x of [-37.4, -26.6]) b.box(x, g(x, -6.2) - 0.3, -6.2, 0.28, y0 + 4.6 - g(x, -6.2) + 0.3, 0.28, WHITE);
  b.light(-32, y0 + 4.3, -4.5, CIVIC.lamp, 4);

  // ---- council chamber drum -----------------------------------------------------------------------------
  const dTop = y0 + DRUMC.h;
  b.cylinder(DRUMC.x, foot, DRUMC.z, DRUMC.r, DRUMC.r, dTop - foot, DRUM, { n: N_DRUM, smooth: false, top: ROOF });
  b.windowRing(ring(DRUMC.r), sill + 0.6, dTop - 1.4, 0x55707c, { style: 'punched', bay: 2.75, rows: 2, lit: 0.5, seed: 12 });
  b.prism(ring(DRUMC.r - 0.4), dTop - 0.3, dTop + 2.2, GLASS_2, { top: false, emissive: [0.28, 0.25, 0.18] }); // glazed clerestory
  b.cylinder(DRUMC.x, dTop + 2.2, DRUMC.z, DRUMC.r + 0.9, DRUMC.r + 0.9, 0.55, WHITE, { n: N_DRUM, bottom: 0xc9ccca, top: ROOF }); // roof disc
  b.cylinder(DRUMC.x, dTop + 2.75, DRUMC.z, DRUMC.r - 1, 4, 1.4, ROOF, { n: N_DRUM, top: 0x8a8780 }); // low roof cone

  // ---- trees, flags, lamps, benches, planters --------------------------------------------------------------
  for (let x = -68; x <= -12; x += 11) tree(b, x, g(x, -42) + 0.2, -42, 7.5);
  for (const x of [-56, -42, -18]) tree(b, x, g(x, 44) + 0.2, 44.6, 7);
  for (const z of [-30, -18]) tree(b, 50, g(50, z) + 0.2, z, 8);
  for (const [x, z] of [[-60, -22], [-46, -22], [-32, -22], [-18, -22]]) planter(b, g, x, z, 6, 2.4);
  for (const [x, z] of [[-53, -22], [-39, -22], [-25, -22]]) bench(b, x, g(x, z) + 0.2, z + 2.2);
  for (const [x, z] of [[-70, -10], [-50, -10], [-62, 24], [-6, 24], [40, 24], [44, -34], [44, 6]]) lamp(b, x, g(x, z) + 0.2, z);
  const flags = [0xc8352e, 0xf2f2ee, 0x2f5f9c];
  [-27, -24, -21].forEach((z, i) => flagpole(b, 47.5, g(47.5, z) + 0.2, z, 11, flags[i]));
  monument(b, g, 51.5, 41.5, 135, 'RICHMOND\nCITY HALL', { len: 7.5, h: 2.1, height: 0.6 });

  b.bakeAO({ ground: y0, height: 8, base: 0.78 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-60, -40), g(40, 40), g(-50, 40)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const bs = rectSpan(g, BASE.x0, BASE.x1, BASE.z0, BASE.z1);
  const lo = bs.lo - 3;
  const hi = bs.hi + 5;
  return [
    ...polyCollider(rect(BASE.x0, BASE.x1, BASE.z0, BASE.z1), lo, hi),
    ...polyCollider(WING, lo, hi),
    ...circleCollider(DRUMC.x, DRUMC.z, DRUMC.r, lo, hi),
    ...POOLS.map(([x0, x1, z0, z1]) => boxCollider((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, lo, bs.hi + 1)).flat(),
  ];
}

export const beacon = { x: 18, y: 44, z: -15 };
