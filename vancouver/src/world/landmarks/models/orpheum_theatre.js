// Orpheum (1927), Smithe and Seymour with its entrance at 884 Granville St: a big brown brick
// auditorium box near Seymour, reached from Granville through a long narrow lobby building that bridges
// the lane, with the tall vertical neon blade sign and the marquee on the Granville front.
// Massing from the generic buildings it replaces (Overture group 4): auditorium part 40 and lobby parts
// 41 / 43, both 17 m in the data, lane bridge parts 42, 44, 45.
// Frame: yaw 45 deg (downtown grid). Local -x points north-west to Granville St (lobby front x = -52.1),
// +x south-east to Seymour St, +z south-west towards Smithe St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'orpheum_theatre';
export const yaw = Math.PI / 4;

const BRICK = 0x7b4b34;
const BRICK_DARK = 0x64392a;
const TERRA = 0xd8c8a6;
const TERRA_DARK = 0xbfae8a;
const ROOF = 0x6f6a64;
const SIGN = 0x2a2522;
const SIGN_FACE = 0xf2c84a;
const NEON_RED = [1.0, 0.18, 0.12];
const NEON_YEL = [1.0, 0.8, 0.25];
const BULB = [1.0, 0.88, 0.6];

const HALL = [[-9.2, 28], [24.5, 27.8], [24.6, 24.5], [26.5, 24.5], [26.5, -40.9], [-9.3, -40.8]]; // part 40
const HALL_TOP = 17;
const LOBBY = [[-52.1, 5.4], [-52.1, 14.6], [-16, 14.4], [-16, 5.2]]; // parts 41 / 43
const LOBBY_TOP = 17;
const FRONT_X1 = -45; // cream terracotta front block on Granville
const BRIDGE = { x0: -16.5, x1: -8.6, z0: 5.4, z1: 14.2, y0: 6.2 }; // over the lane (parts 42, 44, 45)
const BLADE = { x: -54.1, z: 10.0, y0: 7.6, y1: 25.5, depth: 4.2, t: 0.9 };
const MARQ = { x: -54.2, z: 10.0, y0: 5.2, h: 2.2, d: 4.4, w: 9.0 };

/** outward offset of a simple polygon (mitred) */
function grow(poly, d) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  const s = Math.sign(a) || 1;
  const nrm = (p, q) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(s * (q[1] - p[1])) / l, (-s * (q[0] - p[0])) / l];
  };
  const n = poly.length;
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i - 1 + n) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [p[0] + ((n1[0] + n2[0]) / k) * d, p[1] + ((n1[1] + n2[1]) / k) * d];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of HALL.concat(LOBBY)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // brick auditorium with a stepped parapet and brick pilasters
  b.prism(HALL, foot, HALL_TOP - 1, BRICK, { top: false });
  b.prism(HALL, HALL_TOP - 1, HALL_TOP, BRICK_DARK, { top: ROOF });
  if (detailed) {
    // corbelled brick band under the parapet, and the stepped parapet in the middle of the Seymour wall
    b.prism(grow(HALL, 0.35), HALL_TOP - 2.2, HALL_TOP - 1.6, BRICK_DARK, { top: BRICK_DARK, bottom: true });
    b.box(25.9, HALL_TOP, -8.2, 1.2, 1.6, 14, BRICK_DARK, { top: TERRA_DARK });
    b.box(25.9, HALL_TOP + 1.6, -8.2, 1.2, 1.2, 7, BRICK_DARK, { top: TERRA_DARK });
  }
  if (detailed) {
    // brick pilasters on the Seymour side (the Ackery's Alley wall stands right on the lane: kept flat)
    for (let z = -36; z <= 24; z += 7.5) b.box(26.9, foot, z, 0.8, HALL_TOP - foot - 0.6, 1.2, BRICK_DARK, { top: false });
    b.windowRing(HALL, 0.5, 4, BRICK, { style: 'punched', bay: 6, rows: 1, lit: 0.3, minLen: 6, seed: 2 });
    // roof plant and the stage-end roof hatch
    b.box(8, HALL_TOP, -30, 12, 2.4, 6, ROOF, { top: 0x7c7770 });
    b.box(8, HALL_TOP, 15, 6, 1.8, 6, ROOF, { top: 0x7c7770 });
  }

  // lobby building: terracotta front on Granville, brick behind, bridge over the lane
  const front = [[-52.1, 5.4], [-52.1, 14.6], [FRONT_X1, 14.6], [FRONT_X1, 5.4]];
  const back = [[FRONT_X1 - 0.5, 5.6], [FRONT_X1 - 0.5, 14.4], [-16, 14.4], [-16, 5.6]];
  b.prism(front, foot, LOBBY_TOP - 0.8, TERRA, { top: false });
  b.prism([[-52.6, 4.9], [-52.6, 15.1], [FRONT_X1 + 0.3, 15.1], [FRONT_X1 + 0.3, 4.9]], LOBBY_TOP - 0.8, LOBBY_TOP + 0.4, TERRA_DARK, { top: ROOF });
  b.prism(back, foot, LOBBY_TOP - 1.2, BRICK, { top: ROOF });
  // the lobby crosses Ackery's Alley at least 5.8 m above the lane (delivery trucks pass under it)
  const by0 = Math.max(BRIDGE.y0, ...[[BRIDGE.x0, BRIDGE.z0], [BRIDGE.x1, BRIDGE.z0], [BRIDGE.x0, BRIDGE.z1], [BRIDGE.x1, BRIDGE.z1]].map(([x, z]) => ctx.heightAt(x, z) + 5.8));
  // roof 10 cm over the top of the hall's corbel band it runs through (it was level with it: coplanar tops)
  b.box((BRIDGE.x0 + BRIDGE.x1) / 2, by0, (BRIDGE.z0 + BRIDGE.z1) / 2, BRIDGE.x1 - BRIDGE.x0, LOBBY_TOP - 1.5 - by0, BRIDGE.z1 - BRIDGE.z0, BRICK, { top: ROOF, bottom: BRICK_DARK });
  if (detailed) {
    b.windowWall([-52.1, 5.6], [-52.1, 14.4], 7.6, 16, TERRA, { style: 'punched', cols: 3, rows: 2, lit: 0.6, seed: 5 });
    b.windowWall([-52.1, 6.5], [-52.1, 13.5], 0.3, 5.0, 0x3a2a20, { style: 'curtain', cols: 4, rows: 1, lit: 0.95, seed: 6 });
  }
  b.bakeAO({ ground: foot, height: 7, base: 0.78 });
  b.ao = false;

  // marquee over the Granville sidewalk (underside above 5 m), bulb-lit edge band
  b.box(MARQ.x, MARQ.y0, MARQ.z, MARQ.d, MARQ.h, MARQ.w, SIGN, { bottom: SIGN });
  b.box(MARQ.x - 0.2, MARQ.y0 + 0.4, MARQ.z, MARQ.d + 0.3, MARQ.h - 0.8, MARQ.w + 0.3, SIGN_FACE, { emissive: NEON_YEL, top: false });

  // vertical blade sign: dark frame, lit yellow letter panels on both faces, red neon edging
  const bx = BLADE.x;
  const bh = BLADE.y1 - BLADE.y0;
  b.box(bx, BLADE.y0, BLADE.z, BLADE.depth, bh, BLADE.t, SIGN);
  b.box(bx - BLADE.depth / 2 - 0.15, BLADE.y0, BLADE.z, 0.35, bh + 0.2, BLADE.t + 0.3, 0xb8302a, { emissive: NEON_RED });
  b.box(bx, BLADE.y1, BLADE.z, BLADE.depth + 0.6, 0.6, BLADE.t + 0.3, 0xb8302a, { emissive: NEON_RED });
  const letters = detailed ? 7 : 1;
  const step = (bh - 1.4) / letters;
  for (let i = 0; i < letters; i++) {
    const y = BLADE.y1 - 0.8 - (i + 1) * step + 0.25;
    for (const s of [-1, 1]) {
      b.box(bx + 0.2, y, BLADE.z + s * (BLADE.t / 2 + 0.08), BLADE.depth - 1.4, step - 0.5, 0.12, SIGN_FACE, { emissive: NEON_YEL });
    }
  }
  b.light(bx, BLADE.y1 - 3, BLADE.z, NEON_RED, detailed ? 7 : 12);
  b.light(bx, BLADE.y0 + 5, BLADE.z, NEON_YEL, detailed ? 6 : 10);
  if (detailed) {
    b.light(MARQ.x - 2.5, MARQ.y0 - 0.3, MARQ.z, BULB, 7);
    b.light(bx, (BLADE.y0 + BLADE.y1) / 2, BLADE.z, NEON_YEL, 6);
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
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(HALL, f, 6), ...polyCollider(LOBBY, f, 6)];
}

export const beacon = { x: -40, y: 32, z: 10 };
