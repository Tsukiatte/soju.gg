// MacMillan Bloedel Building (1968-69, Arthur Erickson with Francis Donaldson), 1075 W Georgia St:
// two offset 27-storey slabs of bare concrete with deep-set square windows ("the waffle"), joined by a
// central core. About 900 triangles near, ~110 far.
// Massing from the generic part it replaces (one 102 m footprint): the W Georgia slab (50 x 13 m) and
// the rear slab (43 x 12.6 m) overlap by two thirds of their length, the core fills the gap. The real
// concrete piers taper as they rise so the windows grow towards the top; here each slab steps in twice
// (0.4 m at 34 m and 68 m) and the window grid gets wider per tier. Plant room on the core.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia St, +x south-east to Thurlow St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'macmillan_bloedel_building';
export const yaw = Math.PI / 4;

// pale grey-beige board-formed concrete (it must not read as the dark brown towers around it)
const CONCRETE = 0xd0c9b9;
const CONCRETE_DARK = 0xb6af9f;
const ROOF = 0xa8a295;
const GLASS = 0x2e3438;

const FRONT = { x0: -17.7, x1: 32.8, z0: 3.1, z1: 16.2 }; // W Georgia slab
const REAR = { x0: -29.9, x1: 13.3, z0: -17.7, z1: -5.1 };
const CORE = { x0: -15.8, x1: 11.4, z0: -5.4, z1: 3.4 };
const TOP = 102;
const TIERS = [[0, 34, 0, 1.95], [34, 68, 0.4, 2.15], [68, TOP, 0.8, 2.4]]; // y0, y1, inset, window bay
const LOBBY_TOP = 5;
const PIER_STEP = 6; // m between piers on the long faces
const PIER_W = [1.3, 1.0, 0.75]; // pier width per tier
const PIER_D = 0.7; // pier depth out of the wall
const PLANT_TOP = 106.5;

const rect = (r, d = 0) => [[r.x0 + d, r.z0 + d], [r.x1 - d, r.z0 + d], [r.x1 - d, r.z1 - d], [r.x0 + d, r.z1 - d]];
const OUTLINE = [[REAR.x0, REAR.z0], [REAR.x1, REAR.z0], [REAR.x1, REAR.z1], [CORE.x1, REAR.z1], [CORE.x1, FRONT.z0],
  [FRONT.x1, FRONT.z0], [FRONT.x1, FRONT.z1], [FRONT.x0, FRONT.z1], [FRONT.x0, FRONT.z0], [CORE.x0, FRONT.z0],
  [CORE.x0, REAR.z1], [REAR.x0, REAR.z1]];

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function slab(b, r, foot, detailed, seed) {
  for (const [y0, y1, inset, bay] of TIERS) {
    const poly = rect(r, inset);
    const ya = y0 === 0 ? foot : y0;
    b.prism(poly, ya, y1, CONCRETE, { top: y1 === TOP ? ROOF : CONCRETE_DARK });
    if (detailed) {
      const wy0 = y0 === 0 ? LOBBY_TOP + 0.8 : y0 + 0.3;
      b.windowRing(poly, wy0, y1 - 0.4, CONCRETE, { style: 'punched', bay, rows: Math.round((y1 - 0.4 - wy0) / 3.75), lit: 0.4, minLen: 4, seed: seed + y0 });
    }
  }
  if (detailed) b.windowRing(rect(r), Math.max(foot + 0.4, 0.3), LOBBY_TOP, GLASS, { style: 'ribbon', bay: 4, rows: 1, lit: 0.7, minLen: 4, seed });
  // deep concrete piers on the long faces: thick at the base, thinning tier by tier (the waffle reveals)
  if (!detailed) return;
  const len = r.x1 - r.x0;
  const n = Math.round(len / PIER_STEP);
  TIERS.forEach(([y0, y1, inset], t) => {
    const w = PIER_W[t];
    for (let i = 1; i < n; i++) {
      const x = r.x0 + (len * i) / n;
      for (const [z, s] of [[r.z0 + inset, -1], [r.z1 - inset, 1]]) {
        b.box(x, y0 === 0 ? LOBBY_TOP : y0, z + s * (PIER_D / 2 - 0.05), w, (y1 - (y0 === 0 ? LOBBY_TOP : y0)) - 0.25, PIER_D, CONCRETE, { top: CONCRETE_DARK, taper: [0.85, 1] });
      }
    }
  });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  slab(b, FRONT, foot, detailed, 1);
  slab(b, REAR, foot, detailed, 40);
  // the core between the slabs, slightly recessed, darker
  b.prism(rect(CORE), foot, TOP - 0.5, CONCRETE_DARK, { top: false });
  b.prism(rect(CORE, 2.5), TOP - 0.8, PLANT_TOP, CONCRETE_DARK, { top: ROOF });
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });
  b.light((CORE.x0 + CORE.x1) / 2, PLANT_TOP + 0.5, (CORE.z0 + CORE.z1) / 2, [1.0, 0.15, 0.1], detailed ? 2.2 : 4.5, { kind: 'blink', period: 3.1 });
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
  return polyCollider(OUTLINE, footY(ctx), LOBBY_TOP);
}

export const beacon = { x: 0, y: 114, z: 0 };
