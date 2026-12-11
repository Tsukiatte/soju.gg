// Westin Bayshore, 1601 Bayshore Drive on Coal Harbour: the white 1970 hotel tower (59.7 m, about
// twenty floors) with a continuous balcony band on every floor wrapped round dark recessed glass, a
// recessed dark mechanical crown under a thin white cap, and the low white wing that runs from its
// south-west face towards the marina and Bayshore Drive.
// Massing from the generic data it replaces (cleared by two small "clear" circles on their centroids):
// tower:towers:16:16 (a 35 x 35 m diamond on the downtown grid with a projecting bay on the north-west and
// south-east faces, 59.7 m) and major:6_11:0:340 (the 10.7 m wing; its north-east wall is the tower's
// south-west face). Outlines are the LiDAR rings in world axes minus the origin (the tower centroid).
// About 1,900 triangles near, ~200 far.
// Frame: world axes (+x east, +z south), no yaw.
import { Builder, polyCollider } from '../kit.js';

export const id = 'westin_bayshore';

const WHITE = 0xe8e6df;
const WHITE_SHADE = 0xd2d0c8;
const SOFFIT = 0xbdbbb3;
const GLASS = 0x2c3742;
const GLASS_DARK = 0x1e252c;
const CROWN = 0x30363c;
const ROOF = 0x8d8e8b;
const WARM = [1.0, 0.8, 0.5];

// tower outline (balcony edge), local metres
const TOWER = [[17.5, -0.5], [-0.2, -17.7], [-4.8, -13.1], [-6.8, -15.1], [-15.5, -6.3], [-13.1, -4], [-17.5, 0.4],
  [0.2, 17.5], [4.5, 13], [6.9, 15.3], [15.4, 6.6], [12.9, 4.2]];
// low wing (10.7 m); edge 14 ([16.5, 33.4] -> [-22.6, -4.6]) is the wall shared with the tower
const WING = [[-35.4, 46.8], [-26, 55.9], [-23, 52.9], [24.6, 99.1], [29, 94.6], [-23.3, 43.9], [-16, 36.4], [-12.5, 39.9],
  [-7.1, 34.4], [33.5, 73.7], [34.1, 73.2], [31, 70.3], [48.4, 52.5], [22.4, 27.3], [16.5, 33.4], [-22.6, -4.6],
  [-26.2, -1], [-22.6, 2.5], [-54.4, 34.9], [-38.6, 50.1]];
const WING_SHARED = 14;
const WING_TOP = 10.7;

const LOBBY_TOP = 6.0;
const FLOOR_H = 2.75;
const FLOORS = 18; // balcony floors, 6.0 -> 55.5 m
const BAND_H = 1.05; // slab + solid balustrade
const ROOM_TOP = LOBBY_TOP + FLOORS * FLOOR_H; // 55.5
const ROOF_SLAB = [ROOM_TOP, ROOM_TOP + 0.8];
const MECH_TOP = 58.9;
const TOP = 59.7;

const signedArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
};

/** polygon offset inwards by d (mitred corners; fine for these outlines) */
function inset(poly, d) {
  const n = poly.length;
  const s = Math.sign(signedArea(poly));
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(-dz / l) * s, (dx / l) * s];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i - 1 + n) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

const CORE = inset(TOWER, 1.5); // glass line behind the balconies
const LOBBY = inset(TOWER, 1.1);
const MECH = inset(TOWER, 2.6);
const CAP = inset(TOWER, 1.9);

/** lowest terrain under the tower and wing (relative to the origin), minus a footing */
function footY(ctx) {
  let m = 0;
  for (const p of TOWER.concat(WING)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 1.5;
}

/** window walls on every edge of the wing except the one shared with the tower */
function wingWindows(b, y0, y1, rows) {
  const ccw = signedArea(WING) < 0;
  for (let i = 0; i < WING.length; i++) {
    if (i === WING_SHARED) continue;
    const p = WING[i];
    const q = WING[(i + 1) % WING.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 4) continue;
    b.windowWall(ccw ? p : q, ccw ? q : p, y0, y1, WHITE, { style: 'ribbon', cols: Math.max(1, Math.round(len / 3.2)), rows, lit: 0.35, seed: 40 + i });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // low wing: white walls, ribbon windows, grey roof behind a white fascia
  b.prism(WING, foot, WING_TOP - 0.9, WHITE, { top: false });
  b.prism(WING, WING_TOP - 0.9, WING_TOP, WHITE_SHADE, { top: ROOF });
  if (detailed) wingWindows(b, 1.2, WING_TOP - 1.3, 3);

  if (!detailed) {
    b.prism(TOWER, foot, ROOM_TOP + 0.8, WHITE, { top: false });
    b.windowRing(TOWER, LOBBY_TOP, ROOM_TOP, WHITE, { style: 'ribbon', bay: 3.5, rows: FLOORS, lit: 0.4, minLen: 3, seed: 3 });
    b.prism(MECH, ROOM_TOP + 0.8, MECH_TOP, CROWN, { top: false });
    b.prism(CAP, MECH_TOP, TOP, WHITE, { top: ROOF });
    b.bakeAO({ ground: 0, height: 8, base: 0.8 });
    return b.toObject(id + ':far');
  }

  // lobby floors: dark glass set back under the first balcony
  b.prism(LOBBY, foot, LOBBY_TOP, GLASS_DARK, { top: false });
  b.windowRing(LOBBY, 0.3, LOBBY_TOP - 0.4, GLASS_DARK, { style: 'curtain', bay: 2.4, rows: 1, lit: 0.6, minLen: 2.5, seed: 1 });
  // the glass line of the room floors
  b.prism(CORE, LOBBY_TOP, ROOM_TOP, GLASS, { top: false });
  b.windowRing(CORE, LOBBY_TOP, ROOM_TOP, GLASS, { style: 'curtain', bay: 3.1, rows: FLOORS, lit: 0.45, minLen: 2.5, seed: 5 });
  // a continuous white balcony band on every floor (slab + solid balustrade), shadowed soffit below
  for (let k = 0; k < FLOORS; k++) {
    const y = LOBBY_TOP + k * FLOOR_H;
    b.prism(TOWER, y, y + BAND_H, WHITE, { top: WHITE_SHADE, bottom: SOFFIT });
  }
  // roof slab, recessed dark mechanical floor, thin white cap, roof plant
  b.prism(TOWER, ROOF_SLAB[0], ROOF_SLAB[1], WHITE, { top: WHITE_SHADE, bottom: SOFFIT });
  b.prism(MECH, ROOF_SLAB[1], MECH_TOP, CROWN, { top: false });
  b.windowRing(MECH, ROOF_SLAB[1] + 0.4, MECH_TOP - 0.5, CROWN, { style: 'ribbon', bay: 4, rows: 1, lit: 0.2, minLen: 3, seed: 9 });
  b.prism(CAP, MECH_TOP, TOP, WHITE, { top: ROOF });
  b.box(-1.5, TOP, 1.0, 7, 2.2, 5, WHITE_SHADE);
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });

  b.ao = false;
  for (const [x, z] of [[17.5, -0.5], [-0.2, -17.7], [-17.5, 0.4], [0.2, 17.5]]) b.light(x * 0.92, LOBBY_TOP - 0.6, z * 0.92, WARM, 3);
  b.light(-1.5, TOP + 2.6, 1.0, [1.0, 0.15, 0.1], 2.5, { kind: 'blink', period: 2.4 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (the footing follows the ground) */
export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(TOWER, f, LOBBY_TOP), ...polyCollider(WING, f, WING_TOP)];
}

export const beacon = { x: 0, y: TOP + 6, z: 0 };
