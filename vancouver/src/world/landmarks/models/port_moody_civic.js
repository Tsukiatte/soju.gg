// Port Moody Civic Centre (100 Newport Drive, Inlet Centre): City Hall, the public library and the Inlet Theatre in
// one low complex, linked inside by a long glazed galleria (modelled as a glass gable running north-south over the
// roof), with the outdoor amphitheatre on its south-west side; east of it, the NewPort Village roundabout on
// Newport Drive with a four-dial post clock on its planted island.
// Signs (plain block letters): CITY HALL on the east facade (faces the roundabout), PORT MOODY / CIVIC CENTRE on a
// double-sided granite monument between the building and the roundabout.
// Outline = the generic LiDAR part it replaces (major 17_12:0:12, 12.8 m), which follows the OSM "Civic Centre
// Complex" ring. Facade colours, the galleria's line and the clock's design are from memory / assumed (not verified).
// Local metres, world axes, origin = world (2917, -8054). Roads kept clear: the Newport Drive roundabout (centre
// (44.5, 20.5), ring radius ~14.7, carriageway 8.5 m, sidewalks: nothing of the model within 21.5 m of the centre
// except the clock on the island, which stays inside 3 m of the centre), Knowles Street (east, >= 17 m).
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { groundFn, tree, lamp, monument } from './_ccb_civic.js';

export const id = 'port_moody_civic';

const BRICK = 0xc4a27c;
const BRICK_DK = 0xa9855f;
const TRIM = 0xe7e2d6;
const ROOF = 0x868a88;
const GLASS = 0x8fb4bd;
const GREEN = 0x3f6f5a;
const CLOCK_FACE = 0xf4f2ea;
const HAND = 0x24292e;
const STEP = 0xc2bbad;
const SIGN_GLOW = [0.95, 0.92, 0.82];
const GALLERIA_GLOW = [1.0, 0.88, 0.62];
const DIAL_GLOW = [1.0, 0.95, 0.82];
const DEG = Math.PI / 180;

const RING = [[30, -6], [36, -7], [34, -13], [36, -13], [36, -18], [38, -19], [38, -21], [37, -23], [35, -23], [35, -46], [32, -46],
  [32, -50], [29, -50], [21, -48], [13, -45], [11, -47], [9, -48], [7, -48], [5, -46], [5, -42], [4, -42], [2, -45], [-2, -43],
  [-7, -38], [-12, -34], [-6, -29], [0, -22], [-2, -20], [-10, -28], [-16, -21], [-15, -19], [-13, -18], [-17, -12], [-21, -5],
  [-23, 3], [-25, 13], [-22, 14], [-21, 16], [-22, 25], [-24, 27], [-27, 28], [-28, 30], [-28, 34], [-25, 40], [-23, 41],
  [-19, 43], [-13, 43], [-8, 41], [-6, 38], [-2, 37], [1, 39], [2, 39], [4, 43], [10, 50], [21, 42], [18, 36], [15, 28],
  [15, 20], [16, 13], [18, 8], [22, 2]];
const RING_FAR = [[30, -6], [36, -7], [35, -46], [29, -50], [5, -46], [-12, -34], [0, -22], [-16, -21], [-23, 3], [-25, 13],
  [-28, 30], [-19, 43], [10, 50], [21, 42], [15, 20], [22, 2]];
const TOP = 12.8;
const PARAPET = 0.9;
const GALLERIA = { x: 0, z0: -19, z1: 38, w: 8, h: 4.2 };
const LANTERN = { x: 26, z: -10, w: 7, h: 17 }; // glazed corner entrance over the roundabout side
const RB = { x: 44.5, z: 20.5 };
const AMPHI = { x: -36, z: 37, r: 5.5 };

function footY(ctx) {
  const g = groundFn(ctx);
  let m = 0;
  for (const p of RING) m = Math.min(m, g(p[0], p[1]));
  return m - 3;
}

/** windows wall by wall, following the slope (the north side stands up to 2.3 m higher): a glazed ground floor
 * 0.5 m over the highest ground along the wall, punched windows above it */
function ringWindows(b, g) {
  const n = RING.length;
  const ccw = RING.reduce((t, p, i) => t + p[0] * RING[(i + 1) % n][1] - RING[(i + 1) % n][0] * p[1], 0) < 0;
  for (let i = 0; i < n; i++) {
    const p = RING[i];
    const q = RING[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 4) continue;
    let hi = -Infinity;
    for (let k = 0; k <= 4; k++) hi = Math.max(hi, g(p[0] + ((q[0] - p[0]) * k) / 4, p[1] + ((q[1] - p[1]) * k) / 4));
    const y0 = Math.max(0, hi) + 0.5;
    const A = ccw ? p : q;
    const B = ccw ? q : p;
    b.windowWall(A, B, y0, y0 + 3.4, BRICK, { style: 'curtain', cols: Math.max(1, Math.round(len / 3)), rows: 1, lit: 0.7, seed: 5 + i });
    if (TOP - 0.6 - (y0 + 4.4) > 2.5) {
      b.windowWall(A, B, y0 + 4.4, TOP - 0.6, BRICK, { style: 'punched', cols: Math.max(1, Math.round(len / 2.8)), rows: 2, lit: 0.5, seed: 9 + i });
    }
  }
}

/** the outer walls as quads whose foot follows the hillside (1.2 m under the ground at every 6 m), so the uphill
 * end is not a wall sunk 3 m deep and the downhill end does not float; the roof cap comes from the parapet prism */
function slopeWalls(b, g, ring, top, color) {
  const n = ring.length;
  const ccw = ring.reduce((t, p, i) => t + p[0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * p[1], 0) < 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const k = Math.max(1, Math.ceil(len / 6));
    // outward normal: for a ring with negative signed area (x,z) the outside is on the left of p->q
    const nx = ((ccw ? -1 : 1) * (q[1] - p[1])) / len;
    const nz = ((ccw ? 1 : -1) * (q[0] - p[0])) / len;
    for (let j = 0; j < k; j++) {
      const ax = p[0] + ((q[0] - p[0]) * j) / k;
      const az = p[1] + ((q[1] - p[1]) * j) / k;
      const bx = p[0] + ((q[0] - p[0]) * (j + 1)) / k;
      const bz = p[1] + ((q[1] - p[1]) * (j + 1)) / k;
      const ya = Math.min(g(ax, az), g(ax + nx * 0.6, az + nz * 0.6)) - 1.2;
      const yb = Math.min(g(bx, bz), g(bx + nx * 0.6, bz + nz * 0.6)) - 1.2;
      b.quad([ax, ya, az], [bx, yb, bz], [bx, top, bz], [ax, top, az], color, { out: [nx, 0, nz] });
    }
  }
}

function postClock(b, g) {
  const y = g(RB.x, RB.z);
  b.cylinder(RB.x, y - 1.5, RB.z, 1.1, 1.1, 2.1, BRICK_DK, { n: 8 }); // planter plinth
  b.cylinder(RB.x, y + 0.6, RB.z, 0.22, 0.22, 4.2, GREEN, { n: 6 });
  const hy = y + 4.8;
  b.box(RB.x, hy, RB.z, 1.5, 1.5, 1.5, GREEN, { bottom: true });
  b.box(RB.x, hy + 1.5, RB.z, 1.6, 0.9, 1.6, GREEN, { taper: 0.1 });
  b.ao = false;
  for (const f of [0, 90, 180, 270]) {
    b.save().translate(RB.x, 0, RB.z).yaw(f * DEG);
    b.save().translate(0, hy + 0.75, -0.75 - 0.08).rotateX(-Math.PI / 2);
    b.cylinder(0, -0.06, 0, 0.6, 0.6, 0.12, CLOCK_FACE, { n: 10, emissive: DIAL_GLOW });
    b.restore();
    b.box(0, hy + 0.7, -0.75 - 0.2, 0.08, 0.5, 0.04, HAND, { bottom: true });
    b.save().translate(0, hy + 0.75, -0.75 - 0.2).rotateZ(-118 * DEG);
    b.box(0, -0.04, 0, 0.08, 0.36, 0.04, HAND, { bottom: true });
    b.restore();
    b.restore();
  }
  b.ao = true;
  b.light(RB.x, hy + 0.75, RB.z, DIAL_GLOW, 2.2);
}

function amphitheatre(b, g) {
  // three seating steps on an arc west of a small round stage, built as short straight stair runs
  for (const deg of [150, 180, 210, 240]) {
    const a = deg * DEG;
    const x = AMPHI.x + Math.cos(a) * AMPHI.r;
    const z = AMPHI.z + Math.sin(a) * AMPHI.r;
    const y = Math.min(g(x - 2.2, z), g(x + 2.2, z), g(x, z - 1.6), g(x, z + 1.6)) - 0.35;
    // stairs rise towards their local -z: turn local -z to point away from the stage
    b.stairs(x, y, z, 4.2, 1.5, 3, 3, STEP, { rotY: Math.atan2(-Math.cos(a), -Math.sin(a)) });
  }
  const sy = g(AMPHI.x, AMPHI.z);
  b.cylinder(AMPHI.x, sy - 1, AMPHI.z, 2.6, 2.6, 1.55, STEP, { n: 10 }); // stage, 0.55 m over the ground
}

function construct(ctx, far) {
  const b = new Builder();
  const g = groundFn(ctx);
  const foot = footY(ctx);
  if (far) {
    b.prism(RING_FAR, foot, TOP + PARAPET, BRICK, { top: ROOF });
    b.box(LANTERN.x, foot, LANTERN.z, LANTERN.w, LANTERN.h - foot, LANTERN.w, GLASS, { emissive: GALLERIA_GLOW });
    b.extrudeXY([[GALLERIA.x - GALLERIA.w / 2, TOP], [GALLERIA.x + GALLERIA.w / 2, TOP], [GALLERIA.x, TOP + GALLERIA.h]], GALLERIA.z0, GALLERIA.z1, GLASS);
    return b.toObject(id + ':far');
  }
  slopeWalls(b, g, RING, TOP, BRICK);
  b.prism(RING, TOP, TOP + PARAPET, TRIM, { top: ROOF });
  ringWindows(b, g);
  // galleria: glass gable over the roof, white ridge beam
  const gw = GALLERIA.w / 2;
  b.ao = false;
  b.extrudeXY([[GALLERIA.x - gw, TOP + PARAPET - 0.3], [GALLERIA.x + gw, TOP + PARAPET - 0.3], [GALLERIA.x, TOP + GALLERIA.h]], GALLERIA.z0, GALLERIA.z1, GLASS, { emissive: GALLERIA_GLOW });
  b.box(GALLERIA.x, TOP + GALLERIA.h - 0.15, (GALLERIA.z0 + GALLERIA.z1) / 2, 0.35, 0.35, GALLERIA.z1 - GALLERIA.z0 + 0.6, TRIM);
  b.ao = true;
  // glazed corner lantern with a green cap
  b.box(LANTERN.x, foot, LANTERN.z, LANTERN.w, LANTERN.h - foot, LANTERN.w, GLASS, { top: false, emissive: [0.32, 0.27, 0.18] });
  b.box(LANTERN.x, LANTERN.h, LANTERN.z, LANTERN.w + 1.2, 0.7, LANTERN.w + 1.2, GREEN, { bottom: true });
  b.box(LANTERN.x, LANTERN.h + 0.7, LANTERN.z, LANTERN.w + 1.2, 2.4, LANTERN.w + 1.2, GREEN, { taper: 0.08 });
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.box(LANTERN.x + (dx * LANTERN.w) / 2, foot, LANTERN.z + (dz * LANTERN.w) / 2, 0.5, LANTERN.h - foot, 0.5, TRIM);
  }
  b.box(-6, TOP + PARAPET, -30, 8, 2.2, 6, 0x8a8d8e);
  b.box(9, TOP + PARAPET, 9, 5, 2, 6, 0x8a8d8e); // (was at x 14 - 16.5: hung over the east wall, through the sign)
  postClock(b, g);
  b.bakeAO({ ground: 0, height: 7, base: 0.74 });
  b.ao = false;
  // name on a green sign panel standing on the east parapet (seen from the east, a = the south end on the left): the
  // post clock on the roundabout island hid a sign at 9.4 m from Newport Drive; the panel sits 0.3 m into the
  // parapet, its face 0.35 m proud of the wall line, its back 0.1 m inside it
  b.box(15.125, TOP + PARAPET - 0.3, 24, 0.45, 1.75, 7.6, GREEN);
  addTextOnWall(b, 'CITY HALL', [15.35, 28], [15.35, 20], { y: TOP + PARAPET + 0.55, height: 0.9, color: 0xffffff, glow: SIGN_GLOW, proud: 0.08, margin: 0.4 });
  // plaza between the building and the roundabout, the amphitheatre, trees and lamps
  const lift = 0.2;
  monument(b, g, 20.6, 10.5, 75, 'PORT MOODY\nCIVIC CENTRE', { len: 4.6, h: 1.8, height: 0.42 });
  amphitheatre(b, g);
  for (const [x, z] of [[-31, 22], [-36, 30], [-20, 48], [-4, 46], [10, -54], [24, -54], [-14, -42]]) tree(b, x, g(x, z) + lift - 0.2, z, 7);
  for (const [x, z] of [[24, 4], [-26, 44], [6, 46], [-10, -42]]) lamp(b, x, g(x, z), z, 4.6);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 600, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx) * 2));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(RING_FAR, f, TOP), ...circleCollider(RB.x, RB.z, 1.1, f, 6)];
}

export const beacon = { x: 5, y: 26, z: 0 };
