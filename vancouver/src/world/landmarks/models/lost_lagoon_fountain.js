// Jubilee Fountain, Lost Lagoon (1936, for Vancouver's 50th anniversary): a round basin out in the
// lagoon near the Georgia St entrance to Stanley Park, a tall central jet ringed by smaller jets,
// lit in colours at night. Origin = the fountain centre on the water (y 0 = water surface).
// Basin size and jet heights are estimates. World axes.
import { Builder, circleCollider } from '../kit.js';

export const id = 'lost_lagoon_fountain';

const CONCRETE = 0xc9c4b8;
const CONCRETE_DARK = 0x9d978b;
const BASIN_WATER = 0x5b8e98;
const SPRAY = 0xeef4f6;
const SPRAY_DIM = 0xd6e4e8;
const BASIN_R = 7.5;
const JET_TOP = 12;
const RING_JETS = 8;
const NIGHT = [[1.0, 0.45, 0.6], [0.45, 0.7, 1.0], [0.6, 1.0, 0.55], [1.0, 0.8, 0.4]];

function construct(ctx, detailed) {
  const b = new Builder();
  const n = detailed ? 24 : 10;
  // basin: concrete rim standing out of the lagoon, water inside a little higher than the lagoon
  b.lathe([[BASIN_R + 0.5, -1.5], [BASIN_R + 0.5, 0.55], [BASIN_R + 0.2, 0.75], [BASIN_R - 0.3, 0.75], [BASIN_R - 0.3, 0.3]], 0, 0, 0, CONCRETE, { n });
  b.cylinder(0, -1.5, 0, BASIN_R - 0.32, BASIN_R - 0.32, 1.8, CONCRETE_DARK, { n, top: BASIN_WATER });
  // central pedestal (two tiers) and the main jet: a tall slim white plume
  b.cylinder(0, 0.3, 0, 1.6, 1.3, 0.9, CONCRETE, { n: detailed ? 12 : 6 });
  b.cylinder(0, 1.2, 0, 0.7, 0.55, 0.6, CONCRETE_DARK, { n: detailed ? 10 : 6 });
  b.ao = false;
  b.cylinder(0, 1.8, 0, 0.55, 0.12, JET_TOP - 1.8, SPRAY, { n: detailed ? 8 : 5, emissive: [0.25, 0.3, 0.35] });
  // falling water: a wide inverted bell of spray round the jet
  b.lathe([[0.4, JET_TOP - 1.2], [1.6, JET_TOP - 2.2], [2.8, JET_TOP - 4.6], [3.4, JET_TOP - 7.5], [3.3, 0.5]], 0, 0, 0, SPRAY_DIM, { n: detailed ? 12 : 6, colors: [SPRAY, SPRAY, SPRAY_DIM, SPRAY_DIM], emissive: [0.15, 0.18, 0.22] });
  if (detailed) {
    // ring of smaller arching jets aimed at the centre
    for (let i = 0; i < RING_JETS; i++) {
      const a = (i / RING_JETS) * Math.PI * 2;
      const x = Math.cos(a) * (BASIN_R - 1.4);
      const z = Math.sin(a) * (BASIN_R - 1.4);
      const mx = Math.cos(a) * (BASIN_R - 3.6);
      const mz = Math.sin(a) * (BASIN_R - 3.6);
      b.tube([x, 0.35, z], [mx, 4.2, mz], 0.16, SPRAY, { n: 4, r1: 0.12, emissive: [0.2, 0.24, 0.28] });
      b.tube([mx, 4.2, mz], [Math.cos(a) * 1.9, 1.2, Math.sin(a) * 1.9], 0.12, SPRAY_DIM, { n: 4, r1: 0.22, emissive: [0.2, 0.24, 0.28] });
      b.puff(mx, 4.0, mz, 0xffffff, 1.6, { period: 1.8, phase: i * 0.37 });
      b.light(x, 0.9, z, NIGHT[i % NIGHT.length], 2.6);
    }
    // spray at the top of the main jet and mist round the bell
    b.puff(0, JET_TOP - 0.6, 0, 0xffffff, 3.2, { period: 2.2 });
    b.puff(0, JET_TOP - 2.5, 0, 0xffffff, 2.6, { period: 2.6, phase: 1.1 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      b.puff(Math.cos(a) * 3.2, 1.6, Math.sin(a) * 3.2, 0xffffff, 2.4, { period: 2.0, phase: i * 0.5 });
    }
    // coloured floodlights under the main jet
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      b.light(Math.cos(a) * 1.9, 1.5, Math.sin(a) * 1.9, NIGHT[i], 4);
    }
    b.light(0, JET_TOP * 0.6, 0, [0.7, 0.8, 1.0], 9);
  } else {
    b.light(0, JET_TOP * 0.5, 0, [0.7, 0.8, 1.0], 12);
  }
  b.ao = true;
  b.bakeAO({ ground: 0, height: 2, base: 0.85 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export const colliders = circleCollider(0, 0, BASIN_R + 0.5, -1.5, 1.0, 10);

export const beacon = { x: 0, y: JET_TOP + 4, z: 0 };
