// The Arc (Concord Pacific), 89 Nelson St at the north end of the Cambie Bridge: two slim glass
// residential towers of 29 storeys standing 25 m apart, joined across their top three floors by a
// bridging block so the pair reads as a squared arch. White slab edges on every floor; a glass-bottomed
// pool in the bridge (a lit blue panel under it). About 770 triangles near, ~170 far.
// Newer than the LiDAR: no generic building on the site. Placed on the empty triangle between Expo
// Blvd (north), Pacific Blvd (south) and the Cambie Bridge deck (east), at least 7 m from every road
// edge and 11 m from the bridge deck. Frame: world axes (+x east, +z south); the towers stand side by
// side along x.
import { Builder, boxCollider } from '../kit.js';

export const id = 'the_arc';

const GLASS = 0x6f8a97;
const FRAME = 0xc9d3d8;
const SLAB = 0xedeeea;
const ROOF = 0x8d9194;
const LOBBY_GLASS = 0x4f5f66;
const POOL = 0x2c8fd0;
const POOL_GLOW = [0.25, 0.65, 1.0];
const WARM = [1.0, 0.85, 0.6];

const TW = 19; // tower width (x)
const GAP = 25; // clear gap between the towers
const Z0 = -11.5; // tower depth range (z)
const Z1 = 9.5;
const XI = GAP / 2; // inner faces
const XO = GAP / 2 + TW; // outer faces
const LOBBY_H = 5.6;
const FLOOR = 3.1;
const BRIDGE_Y = LOBBY_H + 25 * FLOOR; // 83.1: the top three floors span the gap
const FLOORS = 27; // slab edges k = 0..27 (lobby + 28 floors = 29 storeys)
const ROOF_Y = LOBBY_H + 28 * FLOOR; // 92.4
const LIP = 0.35; // slab edge projection

const rect = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const TOWERS = [rect(-XO, -XI, Z0, Z1), rect(XI, XO, Z0, Z1)];
const BLOCK = rect(-XO, XO, Z0, Z1);

function footY(ctx) {
  let m = 0;
  for (const t of TOWERS) for (const p of t) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // the two shafts, and the bridging block across the top three floors
  for (const t of TOWERS) {
    b.prism(t, foot, BRIDGE_Y, GLASS, { top: false });
  }
  b.prism(BLOCK, BRIDGE_Y, ROOF_Y, GLASS, { top: ROOF });
  // white slab edges: separate rings on the shafts, one ring round the whole block at the top
  const grow = (r) => [[r[0][0] - LIP, r[0][1] - LIP], [r[1][0] + LIP, r[1][1] - LIP], [r[2][0] + LIP, r[2][1] + LIP], [r[3][0] - LIP, r[3][1] + LIP]];
  const step = detailed ? 1 : 6;
  for (let k = 0; k <= FLOORS; k += step) {
    const y = LOBBY_H + k * FLOOR;
    if (y < BRIDGE_Y - 0.5) {
      for (const t of TOWERS) b.prism(grow(t), y - 0.15, y + 0.2, SLAB, { bottom: true });
    } else {
      // y = BRIDGE_Y: this ring is also the soffit of the bridge
      b.prism(grow(BLOCK), y - 0.3, y + 0.05, SLAB, { bottom: true });
    }
  }
  b.prism(grow(BLOCK), ROOF_Y - 0.05, ROOF_Y + 0.9, SLAB, { top: ROOF }); // parapet
  if (detailed) {
    for (const [i, t] of TOWERS.entries()) {
      b.windowRing(t, 0.4, LOBBY_H - 0.4, LOBBY_GLASS, { style: 'curtain', bay: 3, rows: 1, lit: 0.85, seed: 2 + i });
      b.windowRing(t, LOBBY_H + 0.25, BRIDGE_Y - 0.35, FRAME, { style: 'curtain', bay: 1.9, rows: 24, lit: 0.4, seed: 5 + i * 9 });
    }
    b.windowRing(BLOCK, BRIDGE_Y + 0.1, ROOF_Y - 0.1, FRAME, { style: 'curtain', bay: 1.9, rows: 3, lit: 0.55, seed: 29 });
    // rooftop plant rooms over each shaft
    for (const s of [-1, 1]) b.box(s * (XI + TW / 2), ROOF_Y + 0.9, -1, 10, 3.2, 9, 0xb7bcbe, { top: ROOF });
    // canopies over the two lobby doors (south faces)
    for (const s of [-1, 1]) b.box(s * (XI + TW / 2), 5.1, Z1 + 1.3, 8, 0.35, 2.4, SLAB, { bottom: 0xb9bcbc });
    for (const s of [-1, 1]) b.light(s * (XI + TW / 2), 3.6, Z1 + 1.8, WARM, 6);
  }
  // glass-bottomed pool: a lit blue panel hung 0.2 m under the bridge soffit
  b.ao = false;
  const soffit = BRIDGE_Y - 0.3;
  b.box(0, soffit - 0.45, -1, 16, 0.25, 10, POOL, { emissive: [0.12, 0.42, 0.75], bottom: POOL });
  b.ao = true;
  if (detailed) b.light(0, soffit - 1.2, -1, POOL_GLOW, 12);
  b.bakeAO({ ground: foot + 2, height: 9, base: 0.75 });
  for (const s of [-1, 1]) b.light(s * (XI + TW / 2), ROOF_Y + (detailed ? 4.6 : 1.5), -1, [1.0, 0.15, 0.1], detailed ? 2.2 : 4.5, { kind: 'blink', period: 2.9, phase: s > 0 ? 0.5 : 0 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return TOWERS.flatMap((t) => boxCollider((t[0][0] + t[1][0]) / 2, (Z0 + Z1) / 2, TW, Z1 - Z0, f, 6));
}

export const beacon = { x: 0, y: ROOF_Y + 9, z: -1 };
