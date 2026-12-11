// Ambleside Landing (West Vancouver waterfront at the foot of 14th Street): the paved landing with its
// shallow stepped water feature, the old 1913 Ferry Building (now a gallery) at its west side, trees, lamps,
// benches and a name sign towards Argyle Avenue. The Welcome Figure carving is left out on purpose.
// World axes, origin = (-20725, -12985).
// Positions: the water feature = OSM "Ambleside Landing Fountain" (local x -4.9..19.7, z -6.5..9.7); the
// Ferry Building replaces the LiDAR outline 5_9:10:61 (x -37..-29, z -24.7..-12.7, 4.8 m) with a gabled
// timber hall. Roads: Argyle Avenue's nearest kerb ~32 m north (z ~ -34), the seawall path ~55 m east; the
// Fishing Pier starts ~45 m south. Everything here stays inside x -40..24, z -28..12.
// Signs (plain block letters): AMBLESIDE LANDING on a double-sided monument at the north edge facing Argyle
// (bearing 0); FERRY BUILDING on both gable ends of the hall.
import { Builder, polyCollider, boxCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, rectSpan, pave, pool, tree, lamp, bench, monument } from './_cca_civic.js';

export const id = 'ambleside_landing';

const FB = { x0: -37, x1: -29, z0: -24.7, z1: -12.7 };
const SIDING = 0xe9e2cf;
const TRIM = 0x2f5a46;
const ROOF = 0x5c6266;
const WATER = { x0: -4, x1: 19, z0: -5.5, z1: 8.5 };

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  // ---- Ferry Building: timber hall, ridge north-south ------------------------------------------------------
  const fs = rectSpan(g, FB.x0, FB.x1, FB.z0, FB.z1);
  const fy = fs.hi + 0.45; // floor on a low plinth
  const wall = fy + 3.6;
  const ridge = wall + 2.4;
  const cx = (FB.x0 + FB.x1) / 2;
  b.box(cx, fs.lo - 0.5, (FB.z0 + FB.z1) / 2, FB.x1 - FB.x0 + 0.3, fy - fs.lo + 0.5, FB.z1 - FB.z0 + 0.3, 0x8f8a80, { top: 0x9c968b }); // plinth
  b.box(cx, fy, (FB.z0 + FB.z1) / 2, FB.x1 - FB.x0, wall - fy, FB.z1 - FB.z0, SIDING, { top: false });
  // gable roof with 0.5 m eaves (two sloped planes + gable-end triangles)
  {
    const e = 0.5;
    const xa = FB.x0 - e;
    const xb = FB.x1 + e;
    const za = FB.z0 - e;
    const zb = FB.z1 + e;
    const ye = wall - 0.25;
    b.quad([xa, ye, zb], [cx, ridge, zb], [cx, ridge, za], [xa, ye, za], ROOF, { out: [-0.6, 0.8, 0] });
    b.quad([cx, ridge, zb], [xb, ye, zb], [xb, ye, za], [cx, ridge, za], ROOF, { out: [0.6, 0.8, 0] });
    b.quad([xa, ye, za], [cx, ridge, za], [cx, ridge, zb], [xa, ye, zb], 0x6b5a48, { out: [0.6, -0.8, 0] }); // eave soffits
    b.quad([cx, ridge, za], [xb, ye, za], [xb, ye, zb], [cx, ridge, zb], 0x6b5a48, { out: [-0.6, -0.8, 0] });
    for (const [z, nz] of [[FB.z0, -1], [FB.z1, 1]]) {
      const t = nz > 0 ? [[FB.x0, wall, z], [FB.x1, wall, z], [cx, ridge - 0.15, z]] : [[FB.x1, wall, z], [FB.x0, wall, z], [cx, ridge - 0.15, z]];
      b.tri(t[0], t[1], t[2], SIDING, { out: [0, 0, nz] });
    }
  }
  if (!detailed) {
    pave(b, ctx, [[-24, -16], [22, -16], [22, 11], [-24, 11]], CIVIC.paving);
    return b.toObject(id + ':far');
  }
  // windows and doors (6 cm proud), trim boards at the corners
  b.windowWall([FB.x0, FB.z0], [FB.x0, FB.z1], fy + 0.9, wall - 0.5, 0x3a4a52, { style: 'punched', cols: 4, rows: 1, lit: 0.8, seed: 1 });
  b.windowWall([FB.x1, FB.z1], [FB.x1, FB.z0], fy + 0.9, wall - 0.5, 0x3a4a52, { style: 'punched', cols: 4, rows: 1, lit: 0.8, seed: 2 });
  for (const [x, z] of [[FB.x0, FB.z0], [FB.x1, FB.z0], [FB.x0, FB.z1], [FB.x1, FB.z1]]) b.box(x, fy, z, 0.36, wall - fy, 0.36, TRIM);
  for (const [z, f] of [[FB.z1, 180], [FB.z0, 0]]) {
    const nz = f === 180 ? 1 : -1;
    b.box(cx, fy, z + nz * 0.09, 1.8, 2.4, 0.12, TRIM, {}); // door
    addText(b, 'FERRY BUILDING', { x: cx, y: wall + 0.55, z: z + nz * 0.02, facing: f, valign: 'middle', height: 0.42, color: TRIM, glow: [0.7, 0.75, 0.65], maxWidth: 5.2 });
    b.light(cx + 1.6, fy + 2.5, z + nz * 0.6, CIVIC.lamp, 2.4); // beside the door, clear of the name
  }

  // ---- the landing: paving, stepped water feature, furniture ----------------------------------------------
  pave(b, ctx, [[-24, -16], [22, -16], [22, 11], [-24, 11]], CIVIC.paving);
  const wy = pool(b, g, WATER.x0, WATER.x1, WATER.z0, WATER.z1, { rimW: 0.6, rimH: 0.55 });
  // a low step-cascade wall across the north end of the basin
  b.box((WATER.x0 + WATER.x1) / 2, wy - 0.4, WATER.z0 + 2.2, WATER.x1 - WATER.x0 - 2.4, 0.75, 0.7, CIVIC.rim, { top: 0x9fa3a3 });
  b.light((WATER.x0 + WATER.x1) / 2, wy + 0.6, (WATER.z0 + WATER.z1) / 2, 0x9fd4ff, 6);
  for (const [x, z] of [[-20, -12], [-20, 6], [-10, 9], [20, -13], [20, 9]]) tree(b, x, g(x, z), z, 7.5);
  for (const [x, z] of [[-12, -10], [9, -12], [-12, 4], [21, -2]]) lamp(b, x, g(x, z) + 0.2, z);
  for (const [x, z, r] of [[1, 10, Math.PI], [13, 10, Math.PI], [-8, -2, Math.PI / 2]]) bench(b, x, g(x, z) + 0.2, z, r);
  monument(b, g, 8, -14, 0, 'AMBLESIDE LANDING', { len: 8, h: 1.7, height: 0.6 });
  b.bakeAO({ ground: 0, height: 4, base: 0.85 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-33, -18), g(18, 8), g(8, -14)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const fs = rectSpan(g, FB.x0, FB.x1, FB.z0, FB.z1);
  const ws = rectSpan(g, WATER.x0, WATER.x1, WATER.z0, WATER.z1);
  return [
    ...polyCollider([[FB.x0, FB.z0], [FB.x1, FB.z0], [FB.x1, FB.z1], [FB.x0, FB.z1]], fs.lo - 1, fs.hi + 6.5),
    ...boxCollider((WATER.x0 + WATER.x1) / 2, (WATER.z0 + WATER.z1) / 2, WATER.x1 - WATER.x0, WATER.z1 - WATER.z0, ws.lo - 1, ws.hi + 0.8),
  ];
}

export const beacon = { x: 0, y: 6, z: 0 };
