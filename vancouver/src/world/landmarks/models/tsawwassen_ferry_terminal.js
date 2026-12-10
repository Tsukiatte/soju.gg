// Tsawwassen ferry terminal (BC Ferries), at the end of the 3 km causeway into the Strait of Georgia.
// What you recognise from the causeway and the air: the big white double-ended ferries lying in
// their berths at the south-west tip, the steel loading-ramp gantries and the pile dolphins.
// Terminal buildings, parking lanes and roads come from the generic systems (`replace: false`).
// About 2,900 triangles, far LOD about 700.
//
// Berths from work/landmark_ref/tsawwassen_ferry_terminal.png: the LiDAR caught four ships in their
// berths (20-28 m tall, 100-150 m long) at the south-west end of the terminal island; their axes run
// out to sea along bearings 208-221 deg. Three ferries are placed in those berths (Spirit-class
// 160 m and Coastal-class 160 m in length are 27-28 m wide, about 28 m to the mast top); every berth
// gets its ramp gantry at the shore end and dolphins along both sides.
// Sea level is local y = -ctx.groundY (the origin stands on the terminal fill).
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'tsawwassen_ferry_terminal';

const HULL_LOW = 0x1e2d55; // navy boot-top
const WHITE = 0xf0f1ee;
const DECK = 0x8f9497;
const WIN = 0x3a4a5a;
const FUNNEL_TOP = 0x243a74;
const BOAT = 0xe2702a;
const STEEL = 0x3f6c95;
const STEEL_DARK = 0x2c4a66;
const DOLPHIN = 0x4a4642;
const LAMP = [1.0, 0.9, 0.7];
const RED = [1.0, 0.15, 0.1];
const GREEN = [0.2, 1.0, 0.35];

/** berths: shore end (local x, z), bearing out to sea (deg), ship length or 0 for an empty berth */
const BERTHS = [
  { x: -408, z: 232, brg: 221, ship: 150 },
  { x: -305, z: 228, brg: 219, ship: 0 },
  { x: -278, z: 306, brg: 219, ship: 140 },
  { x: -548, z: 418, brg: 208, ship: 156 },
];
const SHIP_GAP = 6; // between the ramp end and the ship's bow

function sea(ctx) {
  return ctx && typeof ctx.groundY === 'number' ? -ctx.groundY : -3.8;
}

/** double-ended ferry, centred on the local origin of the current transform, bow along -z */
function ferry(b, L, far) {
  const B = 27;
  const hull = [[-B / 2, -L / 2 + 16], [-B * 0.3, -L / 2], [B * 0.3, -L / 2], [B / 2, -L / 2 + 16],
    [B / 2, L / 2 - 16], [B * 0.3, L / 2], [-B * 0.3, L / 2], [-B / 2, L / 2 - 16]];
  b.prism(hull, -4, 2.2, HULL_LOW, { top: false });
  b.prism(hull, 2.2, 9.5, WHITE, { top: DECK });
  // car-deck portals at both ends
  for (const s of [-1, 1]) b.box(0, 2.6, s * (L / 2 - 0.1), B * 0.4, 5.4, 0.4, 0x2a2d31);
  // superstructure tiers
  const t1 = [[-B / 2 + 1.5, -L * 0.33], [B / 2 - 1.5, -L * 0.33], [B / 2 - 1.5, L * 0.33], [-B / 2 + 1.5, L * 0.33]];
  const t2 = [[-B / 2 + 3, -L * 0.25], [B / 2 - 3, -L * 0.25], [B / 2 - 3, L * 0.25], [-B / 2 + 3, L * 0.25]];
  b.prism(t1, 9.5, 15.5, WHITE, { top: DECK });
  b.prism(t2, 15.5, 19.5, WHITE, { top: DECK });
  if (!far) {
    b.windowRing(t1, 11.2, 14.2, WIN, { style: 'ribbon', bay: 3, rows: 1, lit: 0.85, minLen: 8 });
    b.windowRing(t2, 16.4, 18.6, WIN, { style: 'ribbon', bay: 3, rows: 1, lit: 0.7, minLen: 8, seed: 9 });
    b.windowRing(hull, 5.4, 7.6, WIN, { style: 'punched', bay: 4, rows: 1, lit: 0.6, minLen: 10, seed: 4 });
    // lifeboats along both sides
    for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) b.box(sx * (B / 2 - 0.6), 15.8, -L * 0.2 + k * L * 0.13, 1.6, 1.4, 5.5, BOAT);
  }
  // wheelhouses at both ends, funnels amidships, mast
  for (const s of [-1, 1]) {
    b.box(0, 19.5, s * (L * 0.25 - 3), B - 1, 3.2, 5, WHITE, { top: DECK });
    if (!far) b.windowWall([s > 0 ? B / 2 - 0.5 : -B / 2 + 0.5, s * (L * 0.25 - 0.5)], [s > 0 ? -B / 2 + 0.5 : B / 2 - 0.5, s * (L * 0.25 - 0.5)], 20.2, 22.2, WIN, { cols: 8, rows: 1, style: 'ribbon', lit: 0.4 });
    b.box(0, 19.5, s * 9, 4.4, 5.4, 6, WHITE, { taper: [0.9, 0.85] });
    b.box(0, 24.9, s * 9, 4.0, 1.2, 5.2, FUNNEL_TOP);
  }
  b.mast(0, 22.7, 0, 6, 0.2, WHITE, { r1: 0.1, n: 4 });
  b.light(0, 29, 0, LAMP, far ? 5 : 2.4);
  b.light(-B / 2, 12, 0, RED, far ? 4 : 2.0);
  b.light(B / 2, 12, 0, GREEN, far ? 4 : 2.0);
}

/** ramp gantry: two lattice-boxed towers either side of the ramp, a portal beam, hoist house */
function gantry(b, far) {
  const half = 10;
  for (const s of [-1, 1]) {
    b.box(s * half, -6, 0, 2.2, 28, 2.2, STEEL, { taper: [0.8, 0.8] });
    if (!far) for (let k = 0; k < 3; k++) b.box(s * half, 2 + k * 6.5, 0, 2.5, 0.5, 2.5, STEEL_DARK);
  }
  b.box(0, 20.5, 0, 2 * half + 2.6, 1.8, 2.4, STEEL_DARK, { bottom: true });
  b.box(0, 22.3, 0, 6, 2.6, 3.4, STEEL, { top: STEEL_DARK });
  b.light(0, 25.4, 0, RED, far ? 5 : 2.2, { kind: 'blink', period: 2 });
  if (!far) for (const s of [-1, 1]) b.light(s * half, 20, -1.6, LAMP, 2.4);
}

function dolphins(b, L, far) {
  const offs = far ? [0.25, 0.75] : [0.1, 0.4, 0.7, 0.95];
  for (const sx of [-1, 1]) {
    for (const f of offs) {
      const z = -(SHIP_GAP + f * L);
      b.cylinder(sx * 17.5, -8, z, 1.6, 1.3, 13.5, DOLPHIN, { n: far ? 5 : 7, top: shade(DOLPHIN, 1.2) });
    }
  }
}

function construct(ctx, far) {
  const b = new Builder();
  const y0 = sea(ctx);
  b.ao = false; // everything stands in the sea
  for (const r of BERTHS) {
    b.save().translate(r.x, y0, r.z).yaw((r.brg * Math.PI) / 180);
    gantry(b, far);
    dolphins(b, r.ship || 140, far);
    if (r.ship) {
      b.save().translate(0, 0, -(SHIP_GAP + r.ship / 2));
      ferry(b, r.ship, far);
      b.restore();
    }
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1600,
  far: (ctx) => construct(ctx, true),
};

/** gantry towers stand beside the ramps cars drive over */
export function colliders(ctx) {
  const out = [];
  const y0 = sea(ctx);
  for (const r of BERTHS) {
    const a = (r.brg * Math.PI) / 180;
    const rx = Math.cos(a); // local +x of the berth frame (right of the bearing), in world axes
    const rz = Math.sin(a);
    for (const s of [-1, 1]) out.push(...boxCollider(r.x + rx * s * 10, r.z + rz * s * 10, 2.2, 2.2, y0 - 6, y0 + 22, -a));
  }
  return out;
}
export const beacon = { x: -300, y: 40, z: 260 };
