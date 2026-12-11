// Vancouver Harbour Flight Centre: the floating seaplane terminal on Coal Harbour, west of the
// Convention Centre. A low two-storey terminal with a green roof on a pontoon, a dock running along
// the shore with finger piers, and single-engine floatplanes (high wing, twin floats; white with a
// plain coloured stripe) moored at the fingers. Everything floats at sea level (pontoons sink 0.3-0.4 m
// below the water line); a gangway climbs from the terminal pontoon to the bank.
// Frame: yaw -0.80 rad; local -z points north-west out into the harbour, +x north-east along the shore,
// +z back towards the seawall. Origin = the terminal (the generic 4.7 m box it replaces).
import { Builder, boxCollider } from '../kit.js';

export const id = 'harbour_air_terminal';
export const yaw = -0.8;

const PONTOON = 0x8d8a84;
const DECK = 0x9b8f7c;
const WALL = 0xe4e1d8;
const GLASS = 0x4f6a78;
const ROOF_GREEN = 0x6f8f45;
const RAIL = 0xb9bcbe;
const PLANE = 0xf2f2ee;
const FLOAT = 0xc9ccce;
const DARK = 0x2c3034;
const STRIPES = [0xc0392b, 0x1f5fa8, 0xe0a020, 0x2e8b57, 0x1f5fa8];
const WARM = [1.0, 0.82, 0.55];

const T = { x: 0, z: -1, w: 18, d: 11 }; // terminal on its pontoon
const DOCK_Z = -10; // main dock centreline, parallel to the shore
const DOCK = { x0: -54, x1: 20, w: 2.6 };
const FINGERS = [-49, -34, -19, -4, 11]; // finger piers out from the dock (towards -z)
const FINGER_L = 13;
const SINK = 0.35; // draught of the pontoons below the water line
const GANG_X = T.x - 3;
const GANG_Z0 = T.z + T.d / 2 + 1;

/** where the gangway lands: the first point up the bank at least 1.6 m above the water (local z, y) */
function landing(ctx) {
  for (let z = GANG_Z0 + 3; z < GANG_Z0 + 30; z += 0.5) {
    const h = ctx.heightAt(GANG_X, z);
    if (h >= 1.6) return [z, h];
  }
  return [GANG_Z0 + 6.5, 2.2];
}

/** one floatplane, nose towards -z, centred on (x, z) at sea level */
function floatplane(b, x, z, stripe, detailed) {
  b.save().translate(x, 0, z);
  if (!detailed) {
    b.box(0, 1.2, 0.4, 1.2, 1.9, 7.6, PLANE, { taper: [0.6, 1] });
    b.box(0, 3.27, -1.4, 14.4, 0.24, 1.7, stripe);
    b.restore();
    return;
  }
  // floats and their struts
  for (const s of [-1, 1]) {
    b.box(s * 1.45, -0.2, 0.6, 0.55, 0.87, 7.6, FLOAT, { taper: [0.8, 0.94] });
    b.box(s * 1.45, -0.2, -3.4, 0.45, 0.7, 0.6, FLOAT, { taper: [0.5, 0.5] });
    if (detailed) {
      b.beam([s * 1.45, 0.65, -1.4], [s * 0.55, 1.75, -1.4], 0.09, 0.09, DARK);
      b.beam([s * 1.45, 0.65, 1.8], [s * 0.55, 1.75, 1.6], 0.09, 0.09, DARK);
    }
  }
  // fuselage: cabin, tapering tail boom, cowling
  b.box(0, 1.7, -1.2, 1.25, 1.6, 3.6, PLANE);
  b.box(0, 1.95, 2.6, 1.2, 1.25, 4.0, PLANE, { taper: [0.35, 1] });
  b.box(0, 1.85, -3.55, 1.1, 1.25, 1.1, DARK);
  // cheat line and cabin windows stand 6 cm proud of the 1.25 m cabin sides
  b.box(0, 1.9, 0.9, 1.37, 0.32, 6.2, stripe, { top: false, bottom: false }); // cheat line along the side
  b.box(0, 2.35, -1.6, 1.37, 0.6, 1.6, GLASS, { top: false, bottom: false }); // cabin windows
  // high wing on top of the cabin, wing struts, tail
  b.box(0, 3.27, -1.4, 14.4, 0.22, 1.7, PLANE);
  // stripe bands wrap the wing 5-6 cm proud of its top and leading / trailing edges
  b.box(4.8, 3.27, -1.4, 3.0, 0.27, 1.82, stripe, { bottom: false });
  b.box(-4.8, 3.27, -1.4, 3.0, 0.27, 1.82, stripe, { bottom: false });
  b.box(0, 2.5, 4.4, 3.8, 0.14, 1.0, PLANE);
  b.box(0, 2.5, 4.5, 0.14, 1.5, 1.1, stripe, { taper: [1, 0.6] });
  if (detailed) {
    for (const s of [-1, 1]) b.beam([s * 0.62, 1.8, -1.2], [s * 2.8, 3.25, -1.4], 0.08, 0.08, DARK);
    b.box(0, 1.55, -4.15, 0.12, 0.7, 0.06, DARK); // propeller (stopped)
    b.box(0, 1.85, -4.15, 1.9, 0.1, 0.06, DARK);
  }
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  // floating dock along the shore and the finger piers
  b.box((DOCK.x0 + DOCK.x1) / 2, -SINK, DOCK_Z, DOCK.x1 - DOCK.x0, 0.55 + SINK, DOCK.w, PONTOON, { top: DECK });
  for (const fx of FINGERS) b.box(fx, -SINK, DOCK_Z - DOCK.w / 2 - FINGER_L / 2, 1.6, 0.5 + SINK, FINGER_L, PONTOON, { top: DECK });
  // terminal pontoon, the building, its green roof
  b.box(T.x, -SINK, T.z, T.w + 2, 0.8 + SINK, T.d + 2, PONTOON, { top: DECK });
  b.box(T.x, 0.8, T.z, T.w, 7.0, T.d, WALL, { top: false });
  b.box(T.x, 7.8, T.z, T.w + 1.2, 0.5, T.d + 1.2, WALL, { top: ROOF_GREEN, bottom: WALL });
  b.box(T.x + 2, 8.3, T.z + 1, 6, 1.6, 4, WALL, { top: ROOF_GREEN });
  // gangway from the terminal pontoon up the bank, landing on a small concrete pad
  const [lz, lh] = landing(ctx);
  b.beam([GANG_X, 0.9, GANG_Z0], [GANG_X, lh + 0.25, lz], 1.8, 0.25, RAIL);
  b.box(GANG_X, lh - 1.2, lz + 1.0, 3.0, 1.45, 2.6, PONTOON, { top: DECK });
  if (detailed) {
    for (const sx of [-1, 1]) b.railing([[GANG_X + sx * 0.85, 1.0, GANG_Z0], [GANG_X + sx * 0.85, lh + 0.35, lz]], 1.0, RAIL, { post: 3 });
  }
  // link from the terminal to the main dock
  b.box(T.x - 5, -SINK, (T.z - T.d / 2 - 1 + DOCK_Z) / 2, 3, 0.5 + SINK, Math.abs(T.z - T.d / 2 - 1 - DOCK_Z) + 1, PONTOON, { top: DECK });
  if (detailed) {
    // glazed waiting room facing the water, doors, rails along the dock
    b.windowWall([T.x + T.w / 2, T.z - T.d / 2], [T.x - T.w / 2, T.z - T.d / 2], 1.4, 7.2, WALL, { cols: 7, rows: 2, style: 'curtain', lit: 0.7, seed: 3, night: WARM });
    b.windowWall([T.x - T.w / 2, T.z - T.d / 2], [T.x - T.w / 2, T.z + T.d / 2], 1.4, 7.2, WALL, { cols: 4, rows: 2, style: 'curtain', lit: 0.6, seed: 4, night: WARM });
    b.windowWall([T.x + T.w / 2, T.z + T.d / 2], [T.x + T.w / 2, T.z - T.d / 2], 1.4, 7.2, WALL, { cols: 4, rows: 2, style: 'curtain', lit: 0.6, seed: 5, night: WARM });
    // land side (towards the seawall): glazed on both floors, lit entrance doors at the gangway
    b.windowWall([T.x - T.w / 2, T.z + T.d / 2], [T.x + T.w / 2, T.z + T.d / 2], 1.4, 7.2, WALL, { cols: 7, rows: 2, style: 'curtain', lit: 0.6, seed: 6, night: WARM });
    b.box(GANG_X, 0.8, T.z + T.d / 2 + 0.05, 2.4, 2.6, 0.2, DARK, { emissive: WARM });
    b.box(GANG_X, 3.4, T.z + T.d / 2 + 0.55, 3.6, 0.25, 1.3, WALL, { bottom: WALL }); // canopy over the doors
    const yr = 0.55;
    b.railing([[DOCK.x0, yr, DOCK_Z + DOCK.w / 2 - 0.1], [T.x - T.w / 2 - 1, yr, DOCK_Z + DOCK.w / 2 - 0.1]], 1.0, RAIL, { post: 4 });
    for (const fx of FINGERS) for (const p of [[fx, DOCK_Z - DOCK.w / 2 - FINGER_L + 0.3]]) b.box(p[0], 0.5, p[1], 0.3, 0.9, 0.3, 0xd8c840);
  }
  // floatplanes moored beside the fingers
  FINGERS.forEach((fx, i) => floatplane(b, fx + 5.6, DOCK_Z - DOCK.w / 2 - 7.2, STRIPES[i % STRIPES.length], detailed));
  b.bakeAO({ ground: 0, height: 4, base: 0.85 });
  b.ao = false;
  if (detailed) {
    for (const fx of FINGERS) b.light(fx, 1.6, DOCK_Z - DOCK.w / 2 - FINGER_L + 0.3, [1.0, 0.9, 0.6], 2.5);
    b.light(T.x, 6, T.z - T.d / 2 - 1.5, WARM, 5);
    b.light(GANG_X, 3.2, T.z + T.d / 2 + 1.0, WARM, 3);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 550,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  const [lz, lh] = landing(ctx);
  return `${Math.round(lz * 2)}/${Math.round(lh * 4)}`;
}

export const colliders = boxCollider(T.x, T.z, T.w + 2, T.d + 2, 0, 6);

export const beacon = { x: T.x, y: 14, z: T.z };
