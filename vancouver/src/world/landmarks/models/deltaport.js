// Deltaport (Roberts Bank), Canada's largest container terminal: the row of giant ship-to-shore
// container cranes along the wharf, red and white, booms reaching out over the berths, plus two
// container ships alongside. The yard, roads and sheds stay with the generic systems
// (`replace: false`). About 2,300 triangles, far LOD about 700.
//
// Crane positions are the LiDAR crane signatures on work/landmark_ref/deltaport.png (local metres,
// +x east, +z south): five on the southern berths (x 230..490, z 484..54) and four on the northern
// berth (x 611..698, z -185..-337; LiDAR peak 84 m on a raised boom there). The wharf face runs
// along bearing 26.5 deg; booms point out to sea along 116.5 deg. Proportions of a super-post-
// Panamax crane: 30 m rail gauge, boom 45 m up with 65 m outreach, A-frame apex about 75 m.
import { Builder, boxCollider } from '../kit.js';

export const id = 'deltaport';

const RED = 0xc0392b;
const WHITE = 0xe9eaea;
const GREY = 0x7d858c;
const HOUSE = 0xd8dadb;
const HULL = 0x26303c;
const HULL_RED = 0x8b2a22;
const BRIDGE = 0xf0f0ec;
const BOX_COLOURS = [0xb5432f, 0x2f5f8f, 0x3d7a4c, 0xd9a032, 0x8a8f94, 0x6b3a6b, 0xc9c4b6];
const RED_LIGHT = [1.0, 0.12, 0.08];
const FLOOD = [1.0, 0.92, 0.75];

const SEAWARD = (116.5 * Math.PI) / 180; // boom direction
// [319, 328]: LiDAR peak at (317, 332), slid 4 m along the wharf so its landside leg clears the terminal road there;
// [607, -187]: LiDAR (611, -185), set 4 m landward so the yard road along the wharf runs between its leg rows
const CRANES = [[491, 54], [437, 136], [319, 328], [279, 402], [230, 484], [607, -187], [654, -261], [682, -304], [698, -337]];
const GAUGE = 30; // m between the waterside and landside leg rows
const SPAN = 18; // m between legs along the wharf
const BOOM_Y = 45;
const OUTREACH = 65;
const BACKREACH = 8; // beyond the landside rail
const APEX_Y = 74;
const SHIPS = [{ at: [372, 232], len: 300 }, { at: [672, -262], len: 260 }];
const SHIP_OFF = -58; // ship centreline seaward of the waterside leg row (local z in the crane frame)

function h(ctx, x, z) {
  return ctx && ctx.heightAt ? ctx.heightAt(x, z) : 0;
}

/** crane in a frame where -z points seaward, z = 0 is the waterside rail, +x along the wharf */
function crane(b, far) {
  const legs = [[-SPAN / 2, 0], [SPAN / 2, 0], [-SPAN / 2, GAUGE], [SPAN / 2, GAUGE]];
  for (const [x, z] of legs) {
    if (far) {
      b.box(x, -2, z, 2.4, BOOM_Y - 1, 2.4, RED, { top: false });
      continue;
    }
    b.box(x, -2, z, 2.2, 22, 2.2, RED, { top: false });
    b.box(x, 20, z, 2.0, BOOM_Y - 20, 2.0, WHITE, { top: false });
  }
  // portal and sill beams
  for (const z of far ? [GAUGE] : [0, GAUGE]) b.box(0, BOOM_Y - 3, z, SPAN + 2.2, 3, 2.4, WHITE, { bottom: true });
  for (const x of [-SPAN / 2, SPAN / 2]) {
    if (!far) b.box(x, BOOM_Y - 3, GAUGE / 2, 2.4, 3, GAUGE, WHITE, { bottom: true });
    if (!far) b.box(x, 16, GAUGE / 2, 1.6, 2, GAUGE, RED, { bottom: true });
  }
  // boom / trolley girder, seaward over the ship and back over the yard
  b.box(0, BOOM_Y, (GAUGE + BACKREACH - OUTREACH) / 2, SPAN * 0.6, 3.2, OUTREACH + GAUGE + BACKREACH, WHITE, { bottom: true });
  // A-frame and forestays
  const az = 4;
  for (const x of far ? [0] : [-SPAN * 0.3, SPAN * 0.3]) {
    b.beam([x, BOOM_Y + 3, az - 8], [x * 0.3, APEX_Y, az], 1.6, 1.6, RED);
    b.beam([x, BOOM_Y + 3, az + 14], [x * 0.3, APEX_Y, az], 1.6, 1.6, RED);
  }
  b.box(0, APEX_Y - 1, az, SPAN * 0.25, 2.4, 2.4, RED);
  if (!far) {
    b.tube([0, APEX_Y, az], [0, BOOM_Y + 3, -OUTREACH + 4], 0.35, GREY, { n: 4 });
    b.tube([0, APEX_Y, az], [0, BOOM_Y + 3, -OUTREACH * 0.45], 0.3, GREY, { n: 4 });
    b.tube([0, APEX_Y, az], [0, BOOM_Y + 3, GAUGE + BACKREACH - 2], 0.3, GREY, { n: 4 });
    // trolley and spreader hanging over the ship
    b.box(0, BOOM_Y - 2.2, -32, 5, 2.2, 6, GREY, { bottom: true });
    b.box(0, BOOM_Y - 16, -32, 4, 0.8, 12.2, GREY, { bottom: true });
    for (const s of [-1, 1]) b.tube([s * 1.5, BOOM_Y - 2.2, -32], [s * 1.5, BOOM_Y - 15.2, -32], 0.08, GREY, { n: 3 });
  }
  // machinery house on the backreach, operator cab under the boom
  b.box(0, BOOM_Y + 3.2, GAUGE * 0.7, SPAN * 0.7, 6, 12, HOUSE, { top: GREY });
  if (!far) b.box(2.5, BOOM_Y - 5, -4, 3, 3, 3.4, HOUSE, { emissive: [0.4, 0.35, 0.25] });
  b.light(0, APEX_Y + 1.8, az, RED_LIGHT, far ? 10 : 5, { kind: 'blink', period: 2 });
  b.light(0, BOOM_Y + 3.8, -OUTREACH + 1, RED_LIGHT, far ? 8 : 4, { kind: 'blink', period: 2, phase: 0.5 });
  if (!far) for (const z of [-20, -45]) b.light(0, BOOM_Y - 0.8, z, FLOOD, 5);
}

/** container ship alongside: dark hull, red boot-top, stacked boxes, white bridge aft; bow along -z */
function ship(b, L, far) {
  const B = 42;
  const poly = [[-B / 2, L / 2], [-B / 2, -L / 2 + 40], [0, -L / 2], [B / 2, -L / 2 + 40], [B / 2, L / 2]];
  b.prism(poly, -6, 0.5, HULL_RED, { top: false });
  b.prism(poly, 0.5, 14, HULL, { top: GREY });
  const bays = far ? 3 : 9;
  const z0 = -L / 2 + 44;
  const z1 = L / 2 - 46;
  const bl = (z1 - z0) / bays;
  for (let i = 0; i < bays; i++) {
    const tiers = 3 + ((i * 7) % 3);
    const rows = far ? 1 : 3;
    for (let r = 0; r < rows; r++) {
      const w = (B - 4) / rows;
      const col = BOX_COLOURS[(i * 3 + r * 5) % BOX_COLOURS.length];
      b.box(-B / 2 + 2 + w * (r + 0.5), 14, z0 + bl * (i + 0.5), w - 0.4, tiers * 2.6, bl - 1.2, col);
    }
  }
  // bridge house aft
  b.box(0, 14, L / 2 - 26, B - 6, 22, 12, BRIDGE, { top: GREY });
  if (!far) b.windowWall([B / 2 - 3, L / 2 - 32.05], [-B / 2 + 3, L / 2 - 32.05], 32, 35, 0x34404c, { cols: 10, rows: 1, style: 'ribbon', lit: 0.7 });
  b.box(0, 36, L / 2 - 26, B + 2, 1, 6, BRIDGE, { bottom: true });
  b.box(0, 14, L / 2 - 12, 6, 26, 6, HULL_RED);
  b.light(0, 41, L / 2 - 26, FLOOD, far ? 6 : 3);
}

function frameAt(b, x, y, z) {
  b.save().translate(x, y, z).yaw(SEAWARD);
}

function construct(ctx, far) {
  const b = new Builder();
  for (const [x, z] of CRANES) {
    frameAt(b, x, h(ctx, x, z), z);
    crane(b, far);
    b.restore();
  }
  b.bakeAO({ ground: 0, height: 20, base: 0.85 });
  b.ao = false;
  const sea = ctx && typeof ctx.groundY === 'number' ? -ctx.groundY : -3.9;
  for (const s of SHIPS) {
    // ship lies along the wharf (bow towards bearing 26.5 = seaward frame rotated -90 deg)
    frameAt(b, s.at[0], sea, s.at[1]);
    b.translate(0, 0, SHIP_OFF).rotateY(Math.PI / 2);
    ship(b, s.len, far);
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 2200,
  far: (ctx) => construct(ctx, true),
};

/** the crane legs stand on the wharf where trucks drive */
export function colliders(ctx) {
  const out = [];
  const ax = Math.cos(SEAWARD); // local +x of the crane frame (along the wharf), world axes
  const az = Math.sin(SEAWARD);
  const bx = -Math.sin(SEAWARD); // local +z (landward)
  const bz = Math.cos(SEAWARD);
  for (const [x, z] of CRANES) {
    const g = h(ctx, x, z);
    for (const lx of [-SPAN / 2, SPAN / 2]) {
      for (const lz of [0, GAUGE]) out.push(...boxCollider(x + ax * lx + bx * lz, z + az * lx + bz * lz, 2.2, 2.2, g - 2, g + 20, -SEAWARD));
    }
  }
  return out;
}
export const beacon = { x: 470, y: 95, z: 100 };
