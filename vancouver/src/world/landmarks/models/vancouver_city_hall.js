// Vancouver City Hall (1936): Art Deco civic building on the 12th Avenue hill. Cream stone wings
// step up in setbacks to a central tower with a clock on each face (neon-lit at night), a stepped
// crown and a flag mast.
//
// Measured from work/landmark_ref/vancouver_city_hall.{png,json} (local metres, +x east, +z south):
// WINGS is the removed Overture outline (14 m), the setbacks are its Overture parts with LiDAR
// heights: outer blocks 20-21 m, inner blocks 31 m, tower shaft 47-48 m, upper tower 57 m, crown
// 60 m. The tower is symmetric, so the clocks need no orientation (yaw 0 in the data).
import { Builder, polyCollider } from '../kit.js';

export const id = 'vancouver_city_hall';

const STONE = 0xd9ceb2;
const STONE_LIGHT = 0xe6ddc6;
const STONE_DARK = 0xb9ad91;
const ROOF = 0x7e8a86;
const WIN = 0x5a6460;
const DIAL = 0xf2efe4;
const HAND = 0x1a1a1a;
const DIAL_GLOW = [0.85, 0.95, 1.0];
const NEON = [0.3, 0.75, 1.0];
const BEACON = [1.0, 0.15, 0.1];

const FOOT = -6; // the hill falls to the north
const WING_TOP = 14;

const WINGS = [[-30.9, 11.0], [-30.9, 14.1], [-16.0, 14.8], [-15.9, 12.0], [-9.0, 12.3], [-8.5, 18.5], [-4.2, 18.8], [-2.6, 17.4],
  [2.1, 17.5], [2.7, 19.1], [7.0, 19.1], [7.2, 12.3], [14.5, 12.4], [14.5, 15.4], [29.9, 15.8], [29.9, 12.7], [34.3, 12.5],
  [34.5, 9.5], [38.2, 9.6], [38.6, -6.3], [34.9, -6.4], [35.0, -10.9], [31.2, -11.0], [31.1, -14.4], [15.3, -14.8], [15.1, -11.1],
  [8.1, -11.4], [8.1, -18.1], [-7.9, -18.5], [-8.2, -12.0], [-15.2, -12.2], [-15.3, -15.7], [-29.9, -16.1], [-30.0, -12.6],
  [-34.6, -12.7], [-34.7, -8.2], [-38.3, -8.2], [-38.5, -3.9], [-38.7, 6.2], [-35.2, 6.4], [-35.2, 10.8]];
// setbacks: [polygon, top]
const BLOCKS = [
  [[[16.1, -7.3], [15.7, 7.3], [30.6, 7.9], [30.9, -6.9]], 21],
  [[[-29.5, -8.5], [-29.9, 5.6], [-15.3, 6.2], [-14.8, -8.2]], 21],
  [[[16.1, -6.5], [8.2, -6.7], [7.9, 6.3], [15.7, 6.5]], 31],
  [[[-15.2, 5.4], [-7.8, 5.7], [-7.3, -7.3], [-14.9, -7.4]], 31],
];
const SHAFT = [[-7.2, -8.0], [-7.8, 6.5], [-5.8, 6.6], [-5.9, 9.0], [5.8, 9.4], [5.9, 7.0], [7.8, 7.1], [8.3, -7.6], [6.2, -7.6],
  [6.2, -9.8], [-5.4, -10.1], [-5.4, -7.9]];
const SHAFT_TOP = 47;
const UPPER = { w: 11.4, d: 14.2, top: 55 }; // upper tower (clock stage), centred at (0.2, -0.4)
const UX = 0.2;
const UZ = -0.4;
const DIAL_R = 2.3;
const DIAL_Y = 51.4;

function clock(b, faceAngle, half) {
  b.save().translate(UX, 0, UZ).rotateY(faceAngle).translate(0, DIAL_Y, half).rotateX(Math.PI / 2);
  b.cylinder(0, 0, 0, DIAL_R + 0.35, DIAL_R + 0.35, 0.15, STONE_DARK, { n: 12, smooth: false, emissive: NEON });
  b.cylinder(0, 0.15, 0, DIAL_R, DIAL_R, 0.1, DIAL, { n: 12, smooth: false, emissive: DIAL_GLOW });
  for (const [ang, len, w] of [[-0.9, 1.3, 0.28], [0.6, 1.9, 0.2]]) {
    b.save().rotateY(ang);
    b.box(0, 0.25, -len / 2 + 0.2, w, 0.12, len, HAND);
    b.restore();
  }
  b.light(0, 0.8, 0, DIAL_GLOW, 4.5);
  b.restore();
}

/** lowest / highest terrain (relative to the origin) along a-b, sampled about every metre */
function groundAlong(ctx, a, c) {
  const n = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1])));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= n; i++) {
    const h = ctx.heightAt(a[0] + ((c[0] - a[0]) * i) / n, a[1] + ((c[1] - a[1]) * i) / n);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo, hi };
}

/** punched windows on the wings: 1.2 m sills, raised where the ground is higher along a wall and
 *  lowered (to 0.3 m over its highest ground) where the hill falls more than 3.3 m below the sill */
function wingWindows(b, ctx) {
  const y1 = WING_TOP - 1.2;
  const rowH = (y1 - 1.2) / 3;
  const ccw = WINGS.reduce((a, p, i) => { const q = WINGS[(i + 1) % WINGS.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0;
  WINGS.forEach((p, i) => {
    const q = WINGS[(i + 1) % WINGS.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 3) return;
    const g = groundAlong(ctx, p, q);
    let y0 = 1.2;
    if (g.hi + 0.3 > y0 || y0 - g.lo > 3.3) y0 = Math.max(FOOT + 0.5, g.hi + 0.3);
    if (y1 - y0 < 2) return;
    const rows = Math.max(1, Math.round((y1 - y0) / rowH));
    const cols = Math.max(1, Math.round(len / 2.6));
    b.windowWall(ccw ? p : q, ccw ? q : p, y0, y1, STONE, { style: 'punched', cols, rows, lit: 0.45, seed: i });
  });
}

function construct(ctx, far) {
  const b = new Builder();
  b.prism(WINGS, FOOT, WING_TOP, STONE, { top: ROOF });
  for (const [poly, top] of BLOCKS) b.prism(poly, WING_TOP - 1, top, STONE_LIGHT, { top: ROOF });
  b.prism(SHAFT, 20, SHAFT_TOP, STONE_LIGHT, { top: STONE_DARK });
  b.box(UX, SHAFT_TOP - 0.5, UZ, UPPER.w, UPPER.top - SHAFT_TOP + 0.5, UPPER.d, STONE_LIGHT, { top: STONE_DARK });
  // stepped crown and lantern
  b.box(UX, UPPER.top, UZ, 8.6, 1.6, 10.4, STONE, { top: STONE_DARK });
  b.box(UX, UPPER.top + 1.6, UZ, 6, 1.6, 7.4, STONE_LIGHT, { top: STONE_DARK });
  b.box(UX, UPPER.top + 3.2, UZ, 3.6, 2.2, 4.4, STONE, { top: ROOF });
  if (!far) {
    // window bays: tall vertical strips on the setbacks and the shaft, punched rows on the wings
    wingWindows(b, ctx);
    for (const [poly, top] of BLOCKS) b.windowRing(poly, WING_TOP + 1, top - 1.5, STONE_LIGHT, { style: 'punched', bay: 2.2, rows: Math.round((top - WING_TOP) / 3.4), lit: 0.4, minLen: 3, seed: top });
    b.windowRing(SHAFT, 32, SHAFT_TOP - 1.5, STONE_LIGHT, { style: 'punched', bay: 1.9, rows: 4, lit: 0.35, minLen: 2, seed: 7 });
    // pilasters on the four tower corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) b.box(UX + sx * (UPPER.w / 2 - 0.3), SHAFT_TOP - 0.5, UZ + sz * (UPPER.d / 2 - 0.3), 1.0, UPPER.top - SHAFT_TOP + 1.4, 1.0, STONE);
    }
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.72 });

  b.ao = false;
  for (let k = 0; k < 4; k++) {
    const half = (k % 2 ? UPPER.w : UPPER.d) / 2 + 0.02;
    if (!far) clock(b, (k * Math.PI) / 2, half);
    else {
      b.save().translate(UX, 0, UZ).rotateY((k * Math.PI) / 2);
      b.box(0, DIAL_Y - DIAL_R, half, DIAL_R * 2, DIAL_R * 2, 0.3, DIAL, { emissive: DIAL_GLOW });
      b.restore();
    }
  }
  // flag mast with an aircraft light
  b.tube([UX, UPPER.top + 5.2, UZ], [UX, UPPER.top + 12, UZ], 0.16, STONE_DARK, { n: 4, r1: 0.08 });
  b.light(UX, UPPER.top + 12.4, UZ, BEACON, far ? 5 : 2.5, { kind: 'blink', period: 2 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, true),
};

export const colliders = polyCollider(WINGS, FOOT, WING_TOP);
export const beacon = { x: 0, y: 72, z: 0 };
