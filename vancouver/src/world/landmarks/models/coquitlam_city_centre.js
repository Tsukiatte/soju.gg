// Coquitlam City Hall (1998, 3000 Guildford Way at Pinetree Way) and Buchanan Square, the civic plaza in the crook of
// its L. Two three-storey wings in pale precast with bands of blue-green glass and a teal cornice: one along Guildford
// Way, one along Pinetree Way, meeting at the corner over the intersection in a glazed rotunda with a teal cone roof.
// A square clock tower (four plain white dials, no emblem) stands at the inner corner, over the main entrance on the
// square. The square: paving, a fountain basin, trees, lamps, benches, three flagpoles with plain flags.
// Signs (plain block letters): COQUITLAM CITY HALL on the Guildford Way facade (faces north) and on a double-sided
// granite monument at the Guildford / Pinetree corner (faces the intersection, north-east); BUCHANAN SQUARE on a low
// monument at the square's west entrance.
// From memory and OSM: the outline is the OSM "Coquitlam City Hall" ring (simplified; the rounded north-east corner
// is the rotunda), the square the OSM "Buchanan Square" place polygon; heights from the generic LiDAR part it replaces
// (major 18_11:0:146, 15.8 m). Facade materials and the clock tower's exact place are from memory (not verified).
// Local metres, world axes, origin = world (5600, -8250). Roads kept clear: Guildford Way (north, its sidewalk strip
// from z = -68), both Pinetree Way carriageways (east, from x = 24 at the north end), Burlington Drive (south).
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addText, addTextOnWall } from '../lettering.js';
import { CIVIC, groundFn, pave, pool, tree, lamp, bench, flagpole, monument, planter } from './_ccb_civic.js';

export const id = 'coquitlam_city_centre';

const PRECAST = 0xddd3bf;
const PRECAST_DK = 0xc6baa2;
const GLASS = 0x4f8584;
const TEAL = 0x3f7c78;
const ROOF = 0x8d9090;
const ROT_GLASS = 0x7fa9ad;
const CLOCK_FACE = 0xf4f2ea;
const HAND = 0x24292e;
const PAVING = 0xbdb5a5;
const PAVING_BAND = 0xa39a8a;
const SIGN_GLOW = [0.95, 0.92, 0.82];
const ROT_GLOW = [1.0, 0.86, 0.6];
const DIAL_GLOW = [1.0, 0.95, 0.82];
const DEG = Math.PI / 180;

// OSM ring, simplified (the rotunda arc replaced by a cylinder)
const CQ = [[-51, 19], [-43, 24], [-42, 22], [-34, 24], [-36, 29], [-30, 31], [-16, 34], [-12, 30], [4, -13], [8, -18], [10, -26],
  [11, -31], [4, -35], [-6, -52], [-8, -58], [-14, -60], [-24, -60], [-41, -60], [-43, -42], [-30, -31], [-23, -23], [-46, 11]];
const TOP = 13.2;
const CORNICE = 1.2;
const ROT = { x: -2.5, z: -43.5, r: 9.2, h: 19.5, cone: 6.5 };
const CLOCK = { x: -31, z: -37, w: 5.2, h: 27 };
// Buchanan Square (convex paving piece inside the OSM square polygon, >= 1 m off the walls)
const SQ = [[-66, -22], [-44, -36], [-31, -30.5], [-24, -23], [-46, 9], [-60, 19], [-90, 6]];
const FOUNTAIN = { x0: -62, x1: -50, z0: -6, z1: 6 };

function footY(ctx) {
  const g = groundFn(ctx);
  let m = 0;
  for (const p of CQ) m = Math.min(m, g(p[0], p[1]));
  return m - 3;
}

function clockTower(b, ctx, foot) {
  const { x, z, w, h } = CLOCK;
  b.box(x, foot, z, w, h - 3 - foot, w, PRECAST_DK);
  b.box(x, h - 3, z, w + 0.8, 0.8, w + 0.8, TEAL, { bottom: true });
  b.box(x, h - 2.2, z, w + 0.8, 2.6, w + 0.8, TEAL, { taper: 0.05 }); // pyramid cap
  b.box(x, TOP + 0.5, z, w + 0.5, 1.0, w + 0.5, PRECAST, { bottom: true }); // band at the roof line
  // four dials: a white disc 0.12 m proud of each face, hands 0.08 m proud of the disc
  const yc = h - 6.2;
  for (const f of [0, 90, 180, 270]) {
    b.save().translate(x, 0, z).yaw(f * DEG);
    b.ao = false;
    b.save().translate(0, yc, -w / 2 - 0.08).rotateX(-Math.PI / 2); // disc axis along -z: its top cap is the dial face
    b.cylinder(0, -0.06, 0, 1.7, 1.7, 0.12, CLOCK_FACE, { n: 12, emissive: DIAL_GLOW });
    b.restore();
    b.box(0, yc - 0.1, -w / 2 - 0.2, 0.16, 1.3, 0.04, HAND, { bottom: true }); // minute hand (to 12)
    b.save().translate(0, yc, -w / 2 - 0.2).rotateZ(-62 * DEG);
    b.box(0, -0.08, 0, 0.16, 0.95, 0.04, HAND, { bottom: true }); // hour hand (towards 2)
    b.restore();
    b.ao = true;
    b.restore();
  }
}

function construct(ctx, far) {
  const b = new Builder();
  const g = groundFn(ctx);
  const foot = footY(ctx);
  b.prism(CQ, foot, TOP, PRECAST, { top: false });
  b.prism(CQ, TOP, TOP + CORNICE, TEAL, { top: ROOF });
  b.cylinder(ROT.x, foot, ROT.z, ROT.r, ROT.r, ROT.h - foot, ROT_GLASS, { n: far ? 8 : 16, top: false, emissive: [0.3, 0.26, 0.18] });
  b.cylinder(ROT.x, ROT.h, ROT.z, ROT.r + 0.6, 0, ROT.cone, TEAL, { n: far ? 8 : 16 });
  if (far) {
    b.box(CLOCK.x, foot, CLOCK.z, CLOCK.w, CLOCK.h - foot, CLOCK.w, PRECAST_DK);
    return b.toObject(id + ':far');
  }
  b.cylinder(ROT.x, ROT.h - 0.6, ROT.z, ROT.r + 0.3, ROT.r + 0.3, 0.6, PRECAST, { n: 16, bottom: true });
  // floor slab edges across the rotunda glass (it read as a painted drum by day and a solid lamp at night)
  for (const y of [4.6, 9.0, 13.4]) b.cylinder(ROT.x, y, ROT.z, ROT.r + 0.16, ROT.r + 0.16, 0.4, PRECAST, { n: 16, bottom: false });
  // glass bands: two upper rows of ribbon windows, a taller ground-floor glazing
  b.windowRing(CQ, 0.5, 4.2, PRECAST, { style: 'curtain', bay: 3, rows: 1, lit: 0.7, minLen: 4, seed: 3 });
  b.windowRing(CQ, 5.2, TOP - 0.8, PRECAST, { style: 'ribbon', bay: 3.2, rows: 2, lit: 0.5, minLen: 4, seed: 8 });
  // rotunda mullions (8 white fins) proud of the glass
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 16;
    b.box(ROT.x + Math.cos(a) * (ROT.r + 0.1), foot, ROT.z + Math.sin(a) * (ROT.r + 0.1), 0.35, ROT.h - 0.6 - foot, 0.35, PRECAST, { rotY: -a });
  }
  // roof plant
  b.box(-28, TOP + CORNICE, -52, 9, 2.2, 5, 0x8a8d8e);
  b.box(-6, TOP + CORNICE, 4, 5, 2, 8, 0x8a8d8e, { rotY: -0.35 });
  clockTower(b, ctx, foot);
  b.bakeAO({ ground: 0, height: 7, base: 0.74 });
  b.ao = false;
  // name on the teal cornice of the Guildford Way facade (wall a -> c seen from outside, north: a = east end), above
  // the street trees of Guildford Way (their crowns hid a sign at 9.6 m from the road)
  addTextOnWall(b, 'COQUITLAM CITY HALL', [-14, -60], [-41, -60], { y: TOP + CORNICE / 2, height: 0.85, color: 0xf4f1e6, glow: SIGN_GLOW, proud: 0.15, margin: 1 });
  // ---- Buchanan Square ----
  const lift = 0.2;
  pave(b, ctx, SQ, PAVING, { skirt: PAVING_BAND });
  pool(b, g, FOUNTAIN.x0, FOUNTAIN.x1, FOUNTAIN.z0, FOUNTAIN.z1, { rimH: 0.45 });
  const fc = [(FOUNTAIN.x0 + FOUNTAIN.x1) / 2, (FOUNTAIN.z0 + FOUNTAIN.z1) / 2];
  const wy = g(fc[0], fc[1]) + 0.1;
  b.cylinder(fc[0], wy - 1, fc[1], 0.9, 0.6, 2.6, CIVIC.rim, { n: 8 });
  b.puff(fc[0], wy + 2.4, fc[1], 0xdfeef2, 1.6, { period: 1.4 });
  for (const [x, z] of [[-72, -12], [-80, 2], [-66, 12], [-54, 14], [-40, 0], [-36, -16], [-46, -26], [-58, -20]]) tree(b, x, g(x, z) + lift, z, 7);
  for (const [x, z] of [[-68, -2], [-44, 6], [-46, -14], [-58, 10]]) lamp(b, x, g(x, z) + lift, z, 4.8);
  for (const [x, z, r] of [[-56, -10, 0], [-56, 10, 0], [-66, 0, Math.PI / 2], [-46, -2, Math.PI / 2]]) bench(b, x, g(x, z) + lift, z, r);
  for (const [i, [x, z]] of [[-40, -30], [-37, -28], [-34, -26]].entries()) flagpole(b, x, g(x, z) + lift, z, 11, [0xc8352e, 0xf2f2f2, 0x2f7a55][i], { dir: -1 });
  planter(b, g, -30, -6, 2.4, 8, { color: PRECAST_DK });
  monument(b, g, -84, 4, 300, 'BUCHANAN\nSQUARE', { len: 5, h: 1.6, height: 0.5 });
  // corner monument at Guildford / Pinetree, facing the intersection
  monument(b, g, 18, -55, 45, 'COQUITLAM\nCITY HALL', { len: 6.5, h: 2.0, height: 0.62 });
  b.light(ROT.x, ROT.h + ROT.cone + 0.6, ROT.z, ROT_GLOW, 3.5);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 650, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx) * 2));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(CQ, f, TOP), ...circleCollider(ROT.x, ROT.z, ROT.r, f, ROT.h)];
}

export const beacon = { x: -20, y: 30, z: -20 };
