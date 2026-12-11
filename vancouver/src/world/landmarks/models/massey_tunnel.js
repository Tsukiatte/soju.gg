// George Massey Tunnel (1959): Hwy 99 under the South Arm of the Fraser. The roads system draws the
// road and, on the tunnel edges, a closed concrete tube (walls to road + 5.6 m) for their whole
// length. This module adds what stands at each end of the tube: a concrete portal headwall framing
// both directions, the boxy ventilation / control building over the tube mouth with its vent
// stacks, retaining walls lining the approach (stepping down away from the portal), and the
// overhead lane-control gantry (lane signals: green over the tube that is entered, red over the exit tube) clear above the lanes.
// Nothing is placed in the lanes.
//
// Frame: world axes (+x east, +z south), origin = the landmark point (mid-river). The portal
// geometry is pinned to the measured ends of the tube from the road data (OSM way "George Massey
// Tunnel", both carriageways): PORTALS below are world offsets from the landmark point, road
// heights in world metres, the outward bearing of the road, and the centre-to-centre spread of the
// two carriageway centrelines at the tube end. Since tools/hw99_patch.mjs the two tubes run parallel, 10 m
// centre to centre, with one 1 m divider between them (the tool prints these values: "PORTAL n / s").
import { Builder, polyCollider } from '../kit.js';

export const id = 'massey_tunnel';

const CONCRETE = 0xb4b0a6;
const CONCRETE_DARK = 0x8f8b83;
const BUILDING = 0xc9c4b8;
const LOUVRE = 0x5e625f;
const STEEL = 0x6c7378;
const SIGNAL = 0x2a2c2e;
const WALL_LAMP = [1.0, 0.85, 0.6];

const TUBE_TOP = 5.6; // roads-system tube roof over the road (TUBE_H 5.2 + 0.4)
const TUBE_SIDE = 4.3; // carriageway centreline -> 0.15 m inside the tube's outer wall (inner face 4.5, outer 4.8):
// with the 0.35 m of half() the headwall piers stand on the wall end, leaving no slit beside the tube
// rise = how far the tube road climbs from the portal to the back of the control building (BLDG_DEPTH + 0.4 m in;
// measured with tools/hwf1_rise.mjs after the floor profile of fix round 2: north 2.204-2.212, south 1.108-1.112
// world metres, both tubes; the lower tube counts, so the building starts inside the roof slab of both)
const PORTALS = [
  { name: 'north', dx: -239.7, dz: -290.8, y: 1.65, bearing: 321.3, spread: 10.0, rise: 0.554 },
  { name: 'south', dx: 233.6, dz: 295.3, y: 0.65, bearing: 141.3, spread: 10.0, rise: 0.458 },
];
const WALL_LEN = 70; // approach retaining walls beyond the headwall
const WALL_H0 = 6.2; // wall height at the portal
const WALL_H1 = 1.1; // ... and at its far end
const BLDG_DEPTH = 24; // control building over the tube mouth, along the road
const BLDG_H = 14.5; // building roof over the road
const BLDG_FOOT = 3; // underside of the building's wings beside the tube, over the portal road
const BLDG_WING = 4; // the building reaches this far beyond half() on each side
const BLDG_SINK = 0.1; // its part over the tube starts this far below the tube's roof top at the back wall
const GANTRY_Z = -26; // lane-control gantry, outward of the headwall
const GANTRY_Y = 6.7; // underside of the gantry beam over the road
const CRANE_YELLOW = 0xd9a924;
const CRANE_OFF = 32; // tower crane: m beside the approach wall (replacement-tunnel works, east side)
const CRANE_Z = -45; // ... and m out along the approach
const CRANE_H = 46; // mast height over the road
const CRANE_JIB = 40;

function half(P) {
  return P.spread / 2 + TUBE_SIDE + 0.35;
}

/** landmark-local [x, z] of a point of the portal frame (x right looking outward, z inward = -outward) */
function framePt(P, x, z) {
  const a = (P.bearing * Math.PI) / 180;
  const fx = Math.sin(a);
  const fz = -Math.cos(a);
  return [P.dx - fz * x - fx * z, P.dz + fx * x - fz * z];
}

/** underside of the building wing on one side (frame y, road = 0): BLDG_FOOT, or lower where the ground beside the
 * tube is lower (the tube stands above the flats at both portals: a wing at BLDG_FOOT hung over the grass) */
function wingFoot(ctx, P, side) {
  const W = half(P);
  const y0 = P.y - ctx.groundY;
  let lo = Infinity;
  for (const x of [W, W + BLDG_WING / 2, W + BLDG_WING]) {
    for (let z = 0.4; z <= BLDG_DEPTH + 0.41; z += BLDG_DEPTH / 4) lo = Math.min(lo, ctx.heightAt(...framePt(P, side * x, z)) - y0);
  }
  return Math.min(BLDG_FOOT, lo - 0.6);
}

function portal(b, ctx, P, far) {
  const W = half(P);
  const y0 = P.y - ctx.groundY;
  b.save().translate(P.dx, y0, P.dz).yaw((P.bearing * Math.PI) / 180);
  // inside: -z = outward along the road, +x = right looking outward, y = 0 at the road surface
  // headwall: two piers and the lintel over the tube mouth (overlaps the tube end by 0.4 m)
  b.box(-W - 1.6, -3, -0.4, 3.2, 13, 1.6, CONCRETE);
  b.box(W + 1.6, -3, -0.4, 3.2, 13, 1.6, CONCRETE);
  b.box(0, TUBE_TOP + 0.2, -0.4, 2 * W + 0.4, 10 - TUBE_TOP - 0.2, 1.6, CONCRETE, { bottom: CONCRETE_DARK });
  b.box(0, 10, -0.5, 2 * W + 7.2, 0.7, 2.2, CONCRETE_DARK);
  // control / ventilation building over the tube mouth. Nothing of it may reach into the tube: as one box from
  // y = 3 its front and back walls hung 2.2-2.5 m below the tube ceiling across both tubes (the "block in the
  // centre" seen from inside). Now: the part over the tube starts inside the tube's roof slab at the back wall
  // (the roof climbs with the road: P.rise), two wings stand beside the tube with their inner faces inside its
  // outer walls, and a strip behind the lintel closes the wedge between the roof and that part at the front.
  const zB = BLDG_DEPTH / 2 + 0.4;
  const base = P.rise + TUBE_TOP - BLDG_SINK;
  // (floor: where the roofs of the two tubes meet at slightly different heights a hairline crack let the sky show
  // through the building from the approach; the floor lies in the cavity over the tube roof, never seen otherwise)
  b.box(0, base, zB, 2 * W + 2 * BLDG_WING, BLDG_H - base, BLDG_DEPTH, BUILDING, { top: CONCRETE_DARK, bottom: CONCRETE_DARK });
  for (const side of [-1, 1]) {
    // the wing stands on the ground beside the tube (its inner face 0.15 m inside the tube's outer wall)
    const wf = wingFoot(ctx, P, side);
    b.box(side * (W + BLDG_WING / 2), wf, zB, BLDG_WING, base - wf, BLDG_DEPTH, BUILDING, { top: false, bottom: CONCRETE_DARK });
  }
  b.box(0, TUBE_TOP - 0.2, 0.7, 2 * W + 0.4, base - TUBE_TOP + 0.2, 0.3, CONCRETE_DARK, { top: false });
  if (!far) {
    // [x, z] ends as seen from outside, left first (outward face looks along -z)
    b.windowWall([W + 3.5, 0.4], [-W - 3.5, 0.4], 11, 13.8, BUILDING, { cols: 10, rows: 1, style: 'ribbon', lit: 0.6 });
    b.windowWall([W + 4, BLDG_DEPTH + 0.2], [W + 4, 0.6], 8.5, 13.8, BUILDING, { cols: 6, rows: 2, style: 'punched', lit: 0.5 });
    b.windowWall([-W - 4, 0.6], [-W - 4, BLDG_DEPTH + 0.2], 8.5, 13.8, BUILDING, { cols: 6, rows: 2, style: 'punched', lit: 0.5 });
  }
  // vent stacks with louvres on the roof
  for (const side of [-1, 1]) {
    b.box(side * W * 0.45, BLDG_H, BLDG_DEPTH * 0.6, W * 0.55, 5.5, 8, BUILDING, { top: CONCRETE_DARK });
    if (!far) b.box(side * W * 0.45, BLDG_H + 1.2, BLDG_DEPTH * 0.6 - 4.06, W * 0.45, 3.2, 0.1, LOUVRE);
  }
  // approach retaining walls stepping down away from the portal
  const seg = far ? 2 : 5;
  for (const side of [-1, 1]) {
    const xi = side * (W + 0.3);
    for (let i = 0; i < seg; i++) {
      const z0 = -1.2 - (WALL_LEN * i) / seg;
      const z1 = -1.2 - (WALL_LEN * (i + 1)) / seg;
      const h = WALL_H0 + ((WALL_H1 - WALL_H0) * (i + 0.5)) / seg;
      b.box(xi + side * 0.4, -2.5, (z0 + z1) / 2, 0.8, h + 2.5, Math.abs(z1 - z0) + 0.02 * i, CONCRETE, { top: CONCRETE_DARK });
      if (!far) b.light(xi - side * 0.05, Math.min(h - 0.4, 4.5), (z0 + z1) / 2, WALL_LAMP, 1.6);
    }
  }
  // lane-control gantry: posts outside the walls, beam clear over the lanes, four signal heads
  const xg = W + 1.6;
  for (const side of [-1, 1]) b.box(side * xg, -1, GANTRY_Z, 0.6, GANTRY_Y + 2, 0.6, STEEL, { top: false });
  b.box(0, GANTRY_Y, GANTRY_Z, 2 * xg + 0.6, 1.0, 0.9, STEEL, { bottom: true });
  const lanes = [-0.75, -0.25, 0.25, 0.75];
  for (let i = 0; i < lanes.length; i++) {
    const x = lanes[i] * (W - 1.2);
    if (!far) b.box(x, GANTRY_Y - 0.75, GANTRY_Z - 0.1, 1.0, 0.76, 0.5, SIGNAL, { bottom: true });
    // The signals face the approaching driver. Traffic keeps right, so seen from outside the tube that is entered
    // here is on the left (x < 0, +x = right looking outward) and the tube traffic comes out of on the right:
    // green over the two lanes going in, red over the two lanes of the exit tube.
    const red = lanes[i] > 0;
    b.light(x, GANTRY_Y - 0.37, GANTRY_Z - 0.45, red ? [1, 0.1, 0.06] : [0.25, 1.0, 0.4], far ? 2.5 : 1.3, { kind: 'always' });
  }
  // portal floodlights under the lintel edge
  if (!far) for (const x of [-W * 0.6, 0, W * 0.6]) b.light(x, TUBE_TOP + 0.1, -1.3, [1.0, 0.9, 0.7], 2.2);
  // dark reveal inside the mouth above the tube roof line (reads as depth from the approach)
  if (!far) b.box(0, TUBE_TOP + 0.2, 0.45, 2 * W + 0.3, 0.9, 0.12, CONCRETE_DARK, { bottom: CONCRETE_DARK });
  // works for the replacement tunnel on the east side: a tower crane beside the approach
  const cx = (P.name === 'north' ? 1 : -1) * (W + CRANE_OFF);
  b.box(cx, -4, CRANE_Z, 2.0, CRANE_H + 4, 2.0, CRANE_YELLOW, { top: false });
  b.box(cx, CRANE_H, CRANE_Z, 2.6, 3.2, 2.6, CRANE_YELLOW, { top: STEEL });
  const jx = cx; // the jib points along the road, over the works
  b.beam([jx, CRANE_H + 2.6, CRANE_Z + 12], [jx, CRANE_H + 2.6, CRANE_Z - CRANE_JIB], 1.2, 1.4, CRANE_YELLOW, { up: [0, 1, 0] });
  b.box(jx, CRANE_H + 1.0, CRANE_Z + 10, 2.4, 2.4, 3.5, CONCRETE_DARK);
  if (!far) b.tube([jx, CRANE_H + 1.9, CRANE_Z - CRANE_JIB * 0.7], [jx, CRANE_H - 18, CRANE_Z - CRANE_JIB * 0.7], 0.08, STEEL, { n: 3 });
  b.light(jx, CRANE_H + 4.0, CRANE_Z, [1, 0.12, 0.08], far ? 5 : 3, { kind: 'blink', period: 1.6 });
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  for (const P of PORTALS) portal(b, ctx, P, far);
  b.bakeAO({ height: 12 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

/** rebuilt when the terrain beside the tube mouths (under the building wings) arrives */
export function signature(ctx) {
  return PORTALS.map((P) => [-1, 1].map((s) => Math.round(wingFoot(ctx, P, s) * 2)).join(',')).join(';');
}

/** wall segments (local metres): headwall piers + retaining walls of each portal, crane masts */
export const colliders = (ctx) => {
  const out = [];
  for (const P of PORTALS) {
    const W = half(P);
    const a = (P.bearing * Math.PI) / 180;
    const fx = Math.sin(a); // outward unit vector in world x / z
    const fz = -Math.cos(a);
    const rx = -fz; // right of outward
    const rz = fx;
    const pt = (x, zOut) => [P.dx + rx * x + fx * zOut, P.dz + rz * x + fz * zOut];
    const y0 = P.y - ctx.groundY;
    for (const side of [-1, 1]) {
      const xi = side * (W + 0.3);
      const xo = side * (W + 3.2);
      out.push(...polyCollider([pt(xi, 1.2 + WALL_LEN), pt(xi, -0.4), pt(xo, -0.4), pt(xo, 1.2 + WALL_LEN)], y0 - 3, y0 + 6));
    }
    // building wings beside the tube (they now reach the ground)
    for (const side of [-1, 1]) {
      const wf = wingFoot(ctx, P, side);
      if (wf > 1.5) continue; // still over the road / a cut: nothing to drive into
      const x0 = side * (W + 0.05);
      const x1 = side * (W + BLDG_WING);
      const q = [framePt(P, x0, 0.4), framePt(P, x1, 0.4), framePt(P, x1, BLDG_DEPTH + 0.4), framePt(P, x0, BLDG_DEPTH + 0.4)];
      out.push(...polyCollider(q, y0 + wf, y0 + BLDG_H));
    }
    const cx = (P.name === 'north' ? 1 : -1) * (W + CRANE_OFF);
    out.push(...polyCollider([pt(cx - 1, -CRANE_Z - 1), pt(cx + 1, -CRANE_Z - 1), pt(cx + 1, -CRANE_Z + 1), pt(cx - 1, -CRANE_Z + 1)], y0 - 4, y0 + 6));
  }
  return out;
};

export const beacon = { x: PORTALS[0].dx, y: 22, z: PORTALS[0].dz };
