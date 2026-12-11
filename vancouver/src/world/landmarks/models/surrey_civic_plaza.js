// Surrey Civic Plaza (City Centre, 104 Ave / University Dr / Central Ave / City Pkwy): Surrey City Hall (Kasian with
// Moriyama & Teshima, 2014) on the north side, the City Centre Library (Bing Thom, 2011) on the west side, the 3 Civic
// Plaza tower (51 storeys, 164 m) on the east side, and the paved plaza between them.
//   City Hall: a long six-storey glass block (LiDAR 33.6 m) with a white roof fascia, a tall glazed atrium standing
//     forward of the plaza face, the council chamber as a white box cantilevered over a reflecting pool (LiDAR part
//     19.2 m, OSM fountain under it), a glass canopy on posts along the plaza side to a small glass pavilion, three
//     flagpoles (plain flags), broad seating steps under the atrium. The parkade lane of the road data runs under the
//     east end: the ground floor stops 1 m short of it and the floors above bridge it.
//   Library: four canted white floor bands with dark ribbon glazing between them, each floor projecting a little
//     further than the one below (white, flowing, horizontal: the read of the real building, simplified).
//   3 Civic Plaza: slim chamfered glass tower on a podium, a glowing crown and a red beacon.
// Signs (plain block letters): SURREY CITY HALL on the council-chamber box (faces the plaza, south) and on the north
// facade (faces 104 Ave), CITY CENTRE LIBRARY on the library's top band (faces the plaza, east), SURREY CIVIC PLAZA
// on a double-sided granite monument at the Central Ave entrance.
// Plan from OSM (Surrey City Hall, SL: City Centre Branch, 3 Civic Plaza, Surrey Civic Plaza area, fountain) and the
// generic LiDAR parts it replaces (major 16_17:0:29..35, tower:towers:85:16). Local metres, world axes, origin =
// world (1520, 2130). Roads kept clear: 104 Ave (north), University Dr (west), Central Ave (south, its north sidewalk
// strip starts at z = 54.6), City Pkwy (east, sidewalk from x = 89.7), the service lane x = 36..43 (east of the plaza,
// under City Hall's east end).
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addText, addTextOnWall } from '../lettering.js';
import { CIVIC, groundFn, pave, pool, tree, lamp, bench, planter, flagpole, monument } from './_ccb_civic.js';

export const id = 'surrey_civic_plaza';

const GLASS = 0x6a8c9b;
const GLASS_LT = 0x86a6b3;
const MULLION = 0xb9cbd2;
const WHITE = 0xeceae4;
const SOFFIT = 0xb08a5c;
const ROOF = 0x8d9092;
const LIB_WHITE = 0xf0efea;
const LIB_GLASS = 0x2f3d46;
const TOWER_GLASS = 0x6d93a8;
const PAVING = 0xbcb6aa;
const CANOPY_GLASS = 0xa9c3cc;
const STEP = 0xc9c3b6;
const LETTER_DARK = 0x253645;
const SIGN_GLOW = [0.95, 0.92, 0.82];
const CROWN_GLOW = [0.65, 0.85, 1.0];
const ATRIUM_GLOW = [1.0, 0.88, 0.62];
const BEACON_RED = [1.0, 0.12, 0.08];

// ---- City Hall ---------------------------------------------------------------------------------------------
const CH = [[-69, -72], [48, -72], [48, -33], [22, -33], [5, -36], [-54, -42]];
const CH_LO = [[-69, -72], [38, -72], [38, -33], [22, -33], [5, -36], [-54, -42]]; // ground floor, west of the lane
const CH_FLOOR1 = 5.5;
const CH_TOP = 30.5;
const CH_ROOF = [[-71.5, -73.5], [49.5, -73.5], [49.5, -31.6], [22.1, -31.6], [5.1, -34.6], [-55.2, -40.7]]; // fascia, 1.2-1.5 m out
// atrium: stands 1.5 m forward of the slanted south face between x = -30 and 2, rises above the roof
const AT = [[-30, -58], [2, -58], [2.15, -34.8], [-29.85, -38.1]];
const AT_TOP = 34.6;
// council chamber box cantilevered over the pool, its south face at z = -24
const CB = { x0: 21.5, x1: 47, z0: -34, z1: -24, y0: 8, y1: 19.4 };
// glass canopy (OSM / LiDAR part 3.2 m) and pavilion (6.5 m)
const CANOPY = [[-52, -40.5], [4, -35], [0, -25], [-11, -28], [-16, -20]];
const PAV = [[-11, -28], [-16, -20], [-6, -14], [0, -25]];
// ---- Library ------------------------------------------------------------------------------------------------
const LIB = [[7.6, 54], [-1, 5], [-46, -19], [-40, -1], [-33, 25], [-32, 38], [-31.5, 54]];
const LIB_FLOOR = 4.8;
// ---- 3 Civic Plaza --------------------------------------------------------------------------------------------
const TW = [[56, -1], [82, -1], [85, 2], [85, 37], [82, 40], [56, 40], [53, 37], [53, 2]];
const TW_TOP = 164;
const TW_CROWN = 157;
const PODIUM = [[52, 36], [86, 36], [86, 57], [52, 57]];
const PODIUM_TOP = 14;
// ---- plaza (convex pieces) ------------------------------------------------------------------------------------
const P1 = [[-50, -39.5], [4, -34.5], [0, -24.5], [-16, -19.5], [-44, -21]];
const P2 = [[4, -31.5], [34, -31.5], [34, -18], [31.5, 5], [-1, 5], [-7, -14]];
const P3 = [[-1, 5], [31.5, 5], [31.5, 54], [8, 54]];

const centroid = (poly) => poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
const scalePoly = (poly, k) => {
  const [cx, cz] = centroid(poly);
  return poly.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
};

function footY(ctx) {
  const g = groundFn(ctx);
  let m = 0;
  for (const poly of [CH, LIB, TW, PODIUM]) for (const p of poly) m = Math.min(m, g(p[0], p[1]));
  for (let x = 16; x <= 50; x += 3) for (let z = -76; z <= -28; z += 3) m = Math.min(m, g(x, z)); // the parkade ramp cut
  return m - 3;
}

function cityHall(b, ctx, foot, far) {
  if (far) {
    b.prism(CH, foot, CH_TOP, GLASS, { top: ROOF });
    b.prism(AT, foot, AT_TOP, GLASS_LT, { top: WHITE, emissive: ATRIUM_GLOW });
    b.box((CB.x0 + CB.x1) / 2, CB.y0, (CB.z0 + CB.z1) / 2, CB.x1 - CB.x0, CB.y1 - CB.y0, CB.z1 - CB.z0, WHITE);
    return;
  }
  b.prism(CH_LO, foot, CH_FLOOR1, GLASS_LT, { top: false });
  b.prism(CH, CH_FLOOR1, CH_TOP, GLASS, { top: false, bottom: SOFFIT });
  b.prism(CH_ROOF, CH_TOP, CH_TOP + 1.2, WHITE, { top: ROOF, bottom: WHITE });
  // ground floor glazing on every wall but the east one, which lines the parkade ramp (ground 4-5 m lower there)
  const ccw = CH_LO.reduce((t, p, i) => t + p[0] * CH_LO[(i + 1) % CH_LO.length][1] - CH_LO[(i + 1) % CH_LO.length][0] * p[1], 0) < 0;
  for (let i = 0; i < CH_LO.length; i++) {
    if (i === 1) continue; // (38, -72) -> (38, -33): the ramp wall
    const p = CH_LO[i];
    const q = i === 0 ? [16, -72] : CH_LO[(i + 1) % CH_LO.length]; // north wall: blank along the ramp cut (x > 16)
    const cols = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
    b.windowWall(ccw ? p : q, ccw ? q : p, 0.4, CH_FLOOR1 - 0.3, MULLION, { style: 'curtain', cols, rows: 1, lit: 0.75, seed: 2 + i });
  }
  // dark pier closing the north glazing where the ground starts to fall towards the ramp (back face inside the wall)
  b.box(16.3, foot, -72.15, 0.6, CH_FLOOR1 - foot, 0.4, MULLION);
  b.windowRing(CH, CH_FLOOR1 + 0.4, CH_TOP - 0.4, MULLION, { style: 'curtain', bay: 3.2, rows: 6, lit: 0.45, minLen: 4, seed: 7 });
  // roof plant
  b.box(-20, CH_TOP + 1.2, -60, 18, 2.6, 8, 0x8a8d8e);
  b.box(25, CH_TOP + 1.2, -58, 10, 2.2, 8, 0x8a8d8e);
  // atrium
  b.prism(AT, foot, AT_TOP - 0.8, GLASS_LT, { top: false, emissive: [0.32, 0.28, 0.2] });
  b.prism(AT, AT_TOP - 0.8, AT_TOP, WHITE, { top: WHITE });
  b.windowWall([-29.85, -38.1], [2.15, -34.8], 0.4, AT_TOP - 1.2, MULLION, { style: 'curtain', cols: 10, rows: 8, lit: 0.85, offset: 0.08 });
  // council chamber box over the pool, two columns at its plaza edge
  const cx = (CB.x0 + CB.x1) / 2;
  const cz = (CB.z0 + CB.z1) / 2;
  b.box(cx, CB.y0, cz, CB.x1 - CB.x0, CB.y1 - CB.y0, CB.z1 - CB.z0, WHITE, { bottom: SOFFIT });
  b.windowWall([CB.x0, CB.z1], [CB.x1, CB.z1], CB.y0 + 0.6, CB.y0 + 4.4, MULLION, { style: 'ribbon', cols: 8, rows: 1, lit: 0.8 });
  for (const x of [23.5, 33.5]) b.cylinder(x, foot, CB.z1 - 1.2, 0.35, 0.35, CB.y0 - foot + 0.1, WHITE, { n: 6, top: false });
  addText(b, 'SURREY CITY HALL', { x: cx, y: 15.6, z: CB.z1, facing: 180, height: 1.45, color: LETTER_DARK, sideColor: 0x1a2733, depth: 0.12, glow: SIGN_GLOW, maxWidth: CB.x1 - CB.x0 - 2.4 });
  // north name on a dark band (white letters straight on the glass grid did not read from 104 Ave, by day or among
  // the lit windows at night): band face 0.3 m out of the wall, its back 0.1 m inside it
  b.box(-10, 25.0, -72.1, 23.5, 3.2, 0.4, LETTER_DARK);
  addText(b, 'SURREY CITY HALL', { x: -10, y: 26.6, z: -72.3, facing: 0, height: 1.7, color: 0xffffff, glow: SIGN_GLOW, proud: 0.08 });
  // canopy (glass on a white frame) on posts, and the glass pavilion
  b.prism(CANOPY, 3.6, 4.0, WHITE, { top: CANOPY_GLASS, bottom: WHITE });
  for (const [x, z] of [[-42, -35.3], [-30, -28.7], [-18, -21.9], [-4, -26.5]]) b.box(x, foot, z, 0.3, 3.6 - foot, 0.3, WHITE);
  b.prism(PAV, foot, 6.0, GLASS_LT, { top: false, emissive: [0.3, 0.26, 0.18] });
  b.prism(scalePoly(PAV, 1.12), 6.0, 6.6, WHITE, { top: ROOF, bottom: WHITE });
  b.windowRing(PAV, 0.4, 5.6, MULLION, { style: 'curtain', bay: 2.5, rows: 2, lit: 0.8, minLen: 3, seed: 4 });
}

function library(b, ctx, foot, far) {
  if (far) {
    b.prism(LIB, foot, LIB_FLOOR * 4, LIB_WHITE, { top: 0xd9d9d4 });
    return;
  }
  for (let k = 0; k < 4; k++) {
    const y0 = k * LIB_FLOOR;
    const glass = scalePoly(LIB, 0.975 + 0.022 * k);
    const slab = scalePoly(LIB, 1 + 0.022 * k);
    b.prism(glass, k === 0 ? foot : y0, y0 + 3.0, LIB_GLASS, { top: false });
    b.windowRing(glass, (k === 0 ? 0.3 : y0) + 0.1, y0 + 2.9, 0x9aa7ad, { style: 'ribbon', bay: 3, rows: 1, lit: 0.7, minLen: 4, seed: 30 + k });
    b.prism(slab, y0 + 3.0, y0 + LIB_FLOOR, LIB_WHITE, { top: k === 3 ? 0xd9d9d4 : false, bottom: true });
  }
  // a sloped roof sail over the reading room (white, rising to the plaza side)
  const top = scalePoly(LIB, 1.066);
  b.box(-20, LIB_FLOOR * 4, 18, 18, 2.2, 22, LIB_WHITE, { taper: [0.6, 0.7] });
  // name on the top band, facing the plaza: wall a -> c seen from outside (east), a on the left (south)
  addTextOnWall(b, 'CITY CENTRE LIBRARY', top[0], top[1], { y: LIB_FLOOR * 3 + 3.9, height: 0.95, color: LETTER_DARK, glow: SIGN_GLOW, margin: 4 });
}

function tower(b, ctx, foot, far) {
  b.prism(TW, foot, TW_CROWN, TOWER_GLASS, { top: false, emissive: far ? [0.1, 0.13, 0.16] : undefined });
  b.prism(TW, TW_CROWN, TW_TOP - 0.8, GLASS_LT, { top: false, emissive: CROWN_GLOW });
  b.prism(scalePoly(TW, 0.96), TW_TOP - 0.8, TW_TOP, WHITE, { top: ROOF });
  b.prism(PODIUM, foot, PODIUM_TOP, far ? GLASS : 0xd5d2ca, { top: ROOF });
  if (far) return;
  b.windowRing(TW, PODIUM_TOP + 0.4, TW_CROWN - 0.6, 0xa6c0cc, { style: 'curtain', bay: 3.3, lit: 0.42, minLen: 3, seed: 11 });
  b.windowRing(PODIUM, 0.4, PODIUM_TOP - 0.6, 0xd5d2ca, { style: 'punched', bay: 3.4, rows: 3, lit: 0.6, minLen: 6, seed: 12 });
  // white corner fins up the chamfers
  for (const [x, z] of [[54.5, 0.5], [83.5, 0.5], [83.5, 38.5], [54.5, 38.5]]) b.box(x, PODIUM_TOP, z, 0.7, TW_CROWN - PODIUM_TOP, 0.7, WHITE, { rotY: Math.PI / 4 });
}

function plaza(b, ctx) {
  const g = groundFn(ctx);
  const lift = 0.2;
  for (const P of [P1, P2, P3]) pave(b, ctx, P, PAVING, { skirt: CIVIC.paving2 });
  pool(b, g, 20, 33.4, -31, -26.5, { rimH: 0.4 }); // (0.5 m inside the paving edges: no rim face in a skirt plane)
  // seating steps climbing to the atrium (3 steps), aligned with its slanted face
  const sx = -13.6;
  const sz = -34.7;
  // seated on the lowest ground under the flight (the plaza falls ~0.5 m along it), 0.4 m extra rise to keep the top
  const sy = Math.min(g(sx, sz), g(sx - 14.5, sz - 1.5), g(sx + 14.5, sz + 1.5)) - 0.3;
  b.stairs(sx, sy, sz, 30, 0.9 + (g(sx, sz) + 0.12 - sy), 4, 3, STEP, { rotY: -Math.atan2(3.3, 32) });
  // flagpoles in front of the west end of City Hall (plain flags)
  // (south of the canopy edge, which runs from (-52, -40.5) to (-16, -20))
  for (const [i, x] of [-46, -41, -36].entries()) {
    const z = -33 + (x + 46) * 0.57;
    flagpole(b, x, g(x, z) + lift, z, 12, [0xc8352e, 0xf2f2f2, 0x2c5a9e][i]);
  }
  // street trees: double row along the east edge, one row along the library
  for (let z = 10; z <= 50; z += 8) {
    tree(b, 28.5, g(28.5, z) + lift, z, 7.5);
    // inner row stops short of the Central Ave entrance: its last two trees hid the SURREY CITY HALL sign on the
    // council chamber from Central Ave
    if (z <= 34) tree(b, 14 + (z - 10) * 0.17, g(14, z) + lift, z, 6.5);
  }
  for (const [x, z] of [[-32, -26], [-26, -21.5], [10, -12], [27, -22]]) tree(b, x, g(x, z) + lift, z, 6.5);
  for (const [x, z] of [[2, -20], [30, -20], [21, 2], [21, 30], [5, 30], [21, 50]]) lamp(b, x, g(x, z) + lift, z, 5);
  for (const [x, z, r] of [[21, 16, Math.PI / 2], [21, 40, Math.PI / 2], [-26, -30, 0.55], [12, 0, 0]]) bench(b, x, g(x, z) + lift, z, r);
  planter(b, g, 21, -14, 7, 2.4);
  monument(b, g, 20, 51, 180, 'SURREY\nCIVIC PLAZA', { len: 6.5, h: 2.2, height: 0.62 });
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  cityHall(b, ctx, foot, far);
  library(b, ctx, foot, far);
  tower(b, ctx, foot, far);
  if (far) {
    b.light(69, TW_TOP + 3, 19.5, BEACON_RED, 12, { kind: 'blink', period: 2.4 });
    return b.toObject(id + ':far');
  }
  b.ao = false;
  plaza(b, ctx);
  b.ao = true;
  b.bakeAO({ ground: 0, height: 8, base: 0.74 });
  b.light(69, TW_TOP + 3, 19.5, BEACON_RED, 7, { kind: 'blink', period: 2.4 });
  for (const [x, z] of [[53, -1], [85, 40], [53, 40], [85, -1]]) b.light(x, TW_CROWN + 3, z, CROWN_GLOW, 7);
  for (const [x, z] of [[-14, -37], [2, -36], [-29, -39]]) b.light(x, AT_TOP + 0.6, z, ATRIUM_GLOW, 4);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 750, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx) * 2));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [
    ...polyCollider(CH_LO, f, CH_FLOOR1),
    ...polyCollider(scalePoly(LIB, 0.975), f, 3),
    ...polyCollider(TW, f, 20),
    ...polyCollider(PODIUM, f, PODIUM_TOP),
    ...polyCollider(PAV, f, 6),
    ...circleCollider(23.5, CB.z1 - 1.2, 0.4, f, CB.y0),
    ...circleCollider(33.5, CB.z1 - 1.2, 0.4, f, CB.y0),
  ];
}

export const beacon = { x: 10, y: 40, z: -10 };
