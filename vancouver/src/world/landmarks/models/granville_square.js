// Granville Square, 200 Granville St (1973): a 30-storey office slab of buff precast concrete with a
// deep grid of recessed windows, standing on the plaza deck built over the rail tracks at the foot of
// Granville St. Plan, roof (129 m) and the round rooftop drum (to 142 m) from the generic parts it
// replaces; the surrounding plaza deck stays a generic building.
import { Builder, polyCollider } from '../kit.js';

export const id = 'granville_square';

const CONC = 0xc9c2b2;
const CONC_D = 0xa9a294;
const ROOF = 0x8e8a82;
const GLASS = 0x3e4b53;
const LOBBY = [0.85, 0.75, 0.55];

// tower plan (local metres, origin -17660, -8533): a 44 x 29.6 m rectangle turned off the street grid
const PLAN = [[5.1, 25.6], [21.9, -14.3], [-4.7, -26.7], [-22.4, 13.9]];
const C = [-0.03, -0.38];
const W = 43.8; // along PLAN[1] -> PLAN[0]
const D = 29.6;
const ANG = Math.atan2(-(25.6 - -14.3), 5.1 - 21.9);
const ROOF_Y = 129.4;
const GRID0 = 24; // first office floor above the plaza deck
const DRUM = { x: 4.2, z: -5.7, r: 4.3 };

function footY(ctx) {
  let m = 0;
  for (const p of PLAN) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.save().translate(C[0], 0, C[1]).rotateY(ANG);
  // lobby (recessed glass) under the slab, then the slab
  b.box(0, foot, 0, W - 3, GRID0 - foot, D - 3, GLASS, { top: false, emissive: detailed ? LOBBY : undefined });
  b.box(0, GRID0, 0, W, ROOF_Y - GRID0, D, CONC, { top: ROOF, bottom: CONC_D });
  // perimeter columns down to the plaza
  const nx = detailed ? 7 : -1;
  const nz = 5;
  for (let i = 0; i <= nx; i++) {
    for (const s of [-1, 1]) b.box(-W / 2 + 0.5 + (i * (W - 1)) / nx, foot, s * (D / 2 - 0.5), 1.0, GRID0 - foot, 1.0, CONC, { top: false });
  }
  for (let i = 1; i < nz && detailed; i++) {
    for (const s of [-1, 1]) b.box(s * (W / 2 - 0.5), foot, -D / 2 + 0.5 + (i * (D - 1)) / nz, 1.0, GRID0 - foot, 1.0, CONC, { top: false });
  }
  if (detailed) {
    const yTop = ROOF_Y - 3.2;
    const rows = 28;
    const faces = [
      [[-W / 2, D / 2], [W / 2, D / 2], 14],
      [[W / 2, -D / 2], [-W / 2, -D / 2], 14],
      [[W / 2, D / 2], [W / 2, -D / 2], 9],
      [[-W / 2, -D / 2], [-W / 2, D / 2], 9],
    ];
    faces.forEach(([a, c, cols], i) => b.windowWall(a, c, GRID0 + 1.2, yTop, CONC, { cols, rows, style: 'punched', lit: 0.4, seed: 7 + i }));
    // the deep precast grid: projecting mullion fins and a ledge every third floor
    const fin = (x, z, w, d) => b.box(x, GRID0 + 0.4, z, w, yTop - GRID0, d, CONC);
    for (let i = 0; i <= 14; i++) {
      const x = -W / 2 + (i * W) / 14;
      fin(x, D / 2 + 0.35, 0.45, 0.9);
      fin(x, -D / 2 - 0.35, 0.45, 0.9);
    }
    for (let i = 1; i < 9; i++) {
      const z = -D / 2 + (i * D) / 9;
      fin(W / 2 + 0.35, z, 0.9, 0.45);
      fin(-W / 2 - 0.35, z, 0.9, 0.45);
    }
    for (let k = 1; k <= 9; k++) {
      const y = GRID0 + k * 11.2;
      if (y > yTop - 2) break;
      b.box(0, y, 0, W + 1.0, 0.5, D + 1.0, CONC, { top: CONC, bottom: CONC_D });
    }
  }
  // rooftop: mechanical penthouse
  b.box(0, ROOF_Y, 0, W - 12, 6.2, D - 10, CONC_D, { top: ROOF });
  b.restore();
  b.cylinder(DRUM.x, ROOF_Y + 6.2, DRUM.z, DRUM.r, DRUM.r, 6.4, CONC, { n: detailed ? 12 : 8, top: ROOF });
  b.bakeAO({ ground: foot, height: 14, base: 0.8 });
  b.ao = false;
  b.cylinder(DRUM.x, ROOF_Y + 12.6, DRUM.z, 0.25, 0.08, 6, 0x6a6a6a, { n: 4 });
  b.light(DRUM.x, ROOF_Y + 18.8, DRUM.z, [1.0, 0.15, 0.1], detailed ? 3 : 6, { kind: 'blink', period: 2.2 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(PLAN, footY(ctx), 6);
}

export const beacon = { x: DRUM.x, y: 150, z: DRUM.z };
