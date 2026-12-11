// Vogue Theatre (1941), 918 Granville St: a white streamline moderne front with horizontal speed lines,
// a tall neon pylon sign in the middle of the facade topped by a small statue of the goddess Diana, and a
// marquee over the sidewalk; a plain auditorium box behind.
// Massing from the generic building it replaces (part 35, 37 x 24.6 m, 19.5 m).
// Frame: yaw 45 deg (downtown grid). Local -x points north-west to Granville St (front wall x = -18.4),
// -z north-east towards Smithe St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'vogue_theatre';
export const yaw = Math.PI / 4;

const WHITE = 0xece8de;
const WHITE_DARK = 0xd4cfc2;
const HALL = 0xc4bba9;
const ROOF = 0x76726b;
const SIGN = 0xf3f0e8;
const LETTER = 0xd8392f;
const TRIM_BLUE = 0x3d6f9e;
const GOLD = 0xd7b46a;
const DARK = 0x2e2a28;
const NEON_RED = [1.0, 0.2, 0.15];
const NEON_BLUE = [0.35, 0.65, 1.0];
const BULB = [1.0, 0.88, 0.6];

const PLAN = [[18.5, -12.4], [-18.4, -12.2], [-18.3, 12.4], [18.5, 12.1]]; // part 35
const FX = -18.35; // front wall
const FRONT_D = 7; // depth of the white front block
const TOP = 19.5;
const PY = { z: 0, x0: FX - 3.2, y0: 7.8, y1: 30, t: 1.3 }; // pylon fin, centre of the front
const MARQ = { y0: 5.2, h: 2.0, d: 3.6, w: 13 };

function footY(ctx) {
  let m = 0;
  for (const p of PLAN) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // auditorium box behind, white front block with a raised centre parapet
  const hall = [[FX + FRONT_D - 0.5, -12.0], [18.5, -12.4], [18.5, 12.1], [FX + FRONT_D - 0.5, 12.0]];
  b.prism(hall, foot, TOP - 1.5, HALL, { top: ROOF });
  const front = [[FX, -12.25], [FX + FRONT_D, -12.25], [FX + FRONT_D, 12.35], [FX, 12.35]];
  b.prism(front, foot, TOP, WHITE, { top: WHITE_DARK });
  b.box(FX + 2.5, TOP, PY.z, 5, 2.6, 7, WHITE, { top: WHITE_DARK });
  if (detailed) {
    // horizontal speed lines either side of the pylon
    for (const y of [10, 11.4, 12.8, 14.2, 15.6, 17]) {
      for (const s of [-1, 1]) b.box(FX - 0.12, y, PY.z + s * 7.2, 0.3, 0.35, 8.6, WHITE_DARK);
    }
    // a blue stripe along the parapet and a band of windows in the upper front
    b.box(FX - 0.1, TOP - 1.6, 0.05, 0.3, 0.5, 24.4, TRIM_BLUE, { emissive: [0.1, 0.25, 0.45] });
    b.windowWall([FX, -11.6], [FX, -4.0], 8.4, 9.4, WHITE, { style: 'ribbon', cols: 3, rows: 1, lit: 0.6, seed: 3 });
    b.windowWall([FX, 4.0], [FX, 11.8], 8.4, 9.4, WHITE, { style: 'ribbon', cols: 3, rows: 1, lit: 0.6, seed: 4 });
    // sills under the upper windows, a projecting cornice lip and corner piers above the marquee level
    for (const [z0, z1] of [[-11.6, -4.0], [4.0, 11.8]]) b.box(FX - 0.12, 8.05, (z0 + z1) / 2, 0.3, 0.3, z1 - z0 + 0.4, WHITE_DARK);
    b.box(FX + FRONT_D / 2 - 0.1, TOP - 0.35, 0.05, FRONT_D + 0.8, 0.5, 25.0, WHITE_DARK);
    for (const z of [-11.95, 12.05]) {
      const y0 = Math.max(6, ctx.heightAt(FX - 0.5, z) + 5.8);
      b.box(FX - 0.1, y0, z, 0.7, TOP + 0.4 - y0, 0.7, WHITE, { top: WHITE_DARK });
    }
    // glazed lobby doors and shop fronts in four bays: each bay's threshold sits just above the highest
    // sidewalk point in front of it (Granville St rises ~1.5 m along the front), heads stay level
    const GZ = [-11.8, -5.8, 0.05, 5.95, 11.9];
    for (let i = 0; i < 4; i++) {
      let hg = -Infinity;
      for (let k = 0; k <= 6; k++) hg = Math.max(hg, ctx.heightAt(FX - 0.4, GZ[i] + ((GZ[i + 1] - GZ[i]) * k) / 6));
      const y0 = Math.max(0.3, hg + 0.2);
      b.windowWall([FX, GZ[i]], [FX, GZ[i + 1]], y0, 5.0, DARK, { style: 'curtain', cols: 2, rows: 1, lit: 0.95, seed: 5 + i });
    }
    b.windowRing(hall, 2, TOP - 3, HALL, { style: 'punched', bay: 6, rows: 2, lit: 0.2, minLen: 20, seed: 8 });
  }
  b.bakeAO({ ground: foot, height: 7, base: 0.78 });
  b.ao = false;

  // marquee over the sidewalk, its underside at least 5.5 m above the pavement
  const mx = FX - MARQ.d / 2 + 0.1;
  const my = Math.max(MARQ.y0, ...[-MARQ.w / 2, 0, MARQ.w / 2].map((z) => ctx.heightAt(FX - MARQ.d, PY.z + z) + 5.5));
  b.box(mx, my, PY.z, MARQ.d, MARQ.h, MARQ.w, DARK, { bottom: DARK });
  // sign shell: same street face as before, its back face 5 cm short of the marquee's back face (no coplanar pair)
  b.box(mx - 0.175, my + 0.35, PY.z, MARQ.d + 0.25, MARQ.h - 0.7, MARQ.w + 0.3, SIGN, { emissive: BULB, top: false });

  // pylon (starting just above the marquee): white fin with red letter panels on both faces and blue neon
  // edging, Diana on top
  const py0 = Math.max(PY.y0, my + MARQ.h + 0.4);
  const ph = PY.y1 - py0;
  const pcx = (PY.x0 + FX + 0.3) / 2;
  const pd = FX + 0.3 - PY.x0;
  b.box(pcx, py0, PY.z, pd, ph, PY.t, SIGN);
  b.box(PY.x0 - 0.15, py0, PY.z, 0.3, ph, PY.t + 0.2, TRIM_BLUE, { emissive: NEON_BLUE });
  b.box(pcx - 0.1, PY.y1, PY.z, pd + 0.4, 0.5, PY.t + 0.4, TRIM_BLUE, { emissive: NEON_BLUE });
  const letters = detailed ? 5 : 1;
  const step = (ph - 2.6) / letters;
  for (let i = 0; i < letters; i++) {
    const y = PY.y1 - 1.3 - (i + 1) * step + 0.3;
    for (const s of [-1, 1]) b.box(pcx - 0.2, y, PY.z + s * (PY.t / 2 + 0.08), pd - 1.0, step - 0.6, 0.12, LETTER, { emissive: NEON_RED });
  }
  // the statue: plinth, robed figure, raised arm
  const sx = pcx;
  const sy = PY.y1 + 0.5;
  b.box(sx, sy, PY.z, 1.4, 0.6, 1.4, GOLD);
  b.cylinder(sx, sy + 0.6, PY.z, 0.45, 0.22, 1.9, GOLD, { n: 6 });
  if (detailed) {
    b.icosphere(sx, sy + 2.75, PY.z, 0.28, 1, GOLD);
    b.tube([sx, sy + 2.2, PY.z + 0.2], [sx - 0.2, sy + 3.3, PY.z + 0.55], 0.09, GOLD);
    b.tube([sx, sy + 2.2, PY.z - 0.2], [sx + 0.4, sy + 1.6, PY.z - 0.5], 0.09, GOLD);
  }
  b.light(sx, sy + 2, PY.z, BULB, detailed ? 3 : 5);
  b.light(pcx, PY.y1 - 4, PY.z, NEON_RED, detailed ? 7 : 12);
  b.light(pcx, py0 + 5, PY.z, NEON_RED, detailed ? 6 : 10);
  if (detailed) {
    b.light(mx - 1.5, my - 0.3, PY.z, BULB, 7);
    b.light(pcx, (py0 + PY.y1) / 2, PY.z, NEON_BLUE, 5);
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
  return polyCollider(PLAN, footY(ctx), 6);
}

export const beacon = { x: -10, y: 38, z: 0 };
