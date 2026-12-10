// H.R. MacMillan Space Centre / Museum of Vancouver (1968), Vanier Park: the round building under the
// white conical "hat" roof (after a Haida woven cedar hat) and the steel crab in its pool. About
// 800 triangles near, ~300 far.
// The drum is the round generic building it replaces (43 m across, cleared via the data "clear"
// circle together with the 25 m crown part); the low museum wings either side stay generic buildings.
// Frame: world axes (+x east, +z south), origin = the centre of the drum.
import { Builder, polyCollider } from '../kit.js';

export const id = 'space_centre';

const DRUM = [[19.4, 9], [21.4, 1], [20.1, -7.2], [15.8, -14.4], [9.1, -19.3], [1.1, -21.3], [-7, -20.2], [-14.1, -16],
  [-19.1, -9.5], [-21.3, -1.5], [-20.3, 6.8], [-16, 14.1], [-9.3, 19.1], [-1.2, 21.3], [7.1, 20.1], [14.4, 15.8]];
const WALL = 0xd8d2c5;
const HAT = 0xe8e6df;
const HAT_UNDER = 0xa9a59c;
const CROWN = 0xc8c4b9;
const WALL_TOP = 9.0;
// hat: flared cone from the brim (overhanging the drum) up to the crown, then the crown drum (25.2 m)
const HAT_PROFILE = [[24.2, 9.6], [19.5, 11.4], [14.5, 14.2], [9.5, 18.0], [6.0, 21.4], [4.3, 22.6]];
const CROWN_R = 4.3;
const CROWN_TOP = 25.2;

function footY(ctx) {
  let m = 0;
  for (const p of DRUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

// "The Crab" (George Norris, 1968): stainless steel crab in the pool north of the building (the pool
// is the water polygon there; placed by its centre)
const CRAB = { x: -36.9, z: -76.0, s: 1.0 };
const STEEL = 0xb9bec3;

function crab(b, ctx, detailed) {
  const y = ctx.heightAt(CRAB.x, CRAB.z);
  b.save().translate(CRAB.x, y, CRAB.z).yaw(Math.PI); // claws towards the building
  b.cylinder(0, -0.6, 0, 1.3, 1.1, 1.6, 0x8e8b84, { n: 8 }); // plinth in the pool
  b.lathe([[0.3, -0.5], [2.3, -0.2], [2.7, 0.2], [2.2, 0.9], [1.1, 1.35], [0, 1.45]], 0, 2.2, 0, STEEL, { n: detailed ? 10 : 6, smooth: false });
  if (detailed) {
    for (const sx of [-1, 1]) {
      for (const lz of [-1.2, -0.3, 0.6, 1.5]) {
        const hip = [sx * 2.0, 2.4, lz * 0.9];
        const knee = [sx * 3.9, 3.4, lz * 1.25];
        const foot = [sx * 5.0, 0.9, lz * 1.6];
        b.beam(hip, knee, 0.3, 0.3, STEEL);
        b.beam(knee, foot, 0.26, 0.26, STEEL);
      }
      // raised claw: arm up and forward, then the two pincers
      const sh = [sx * 1.3, 2.7, -1.9];
      const el = [sx * 2.4, 4.6, -3.0];
      const wr = [sx * 2.1, 5.6, -3.7];
      b.beam(sh, el, 0.4, 0.4, STEEL);
      b.beam(el, wr, 0.5, 0.5, STEEL);
      b.beam(wr, [sx * 1.6, 6.8, -4.3], 0.3, 0.3, STEEL);
      b.beam(wr, [sx * 2.7, 6.5, -4.4], 0.3, 0.3, STEEL);
    }
  }
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const n = detailed ? 32 : 16;
  b.prism(DRUM, foot, WALL_TOP + 0.4, WALL, { top: false });
  if (detailed) b.windowRing(DRUM, 1.0, 4.2, WALL, { style: 'ribbon', bay: 3, rows: 1, lit: 0.5, minLen: 4, seed: 5 });
  b.bakeAO({ ground: 0, height: 6, base: 0.8 });
  b.ao = false;
  crab(b, ctx, detailed);
  // underside of the brim (faces down), then the flared hat and its crown
  b.lathe([[19.6, WALL_TOP], [HAT_PROFILE[0][0], HAT_PROFILE[0][1]]], 0, 0, 0, HAT_UNDER, { n, smooth: false });
  b.lathe(HAT_PROFILE, 0, 0, 0, HAT, { n });
  b.cylinder(0, HAT_PROFILE[HAT_PROFILE.length - 1][1], 0, CROWN_R, CROWN_R * 0.97, CROWN_TOP - HAT_PROFILE[HAT_PROFILE.length - 1][1], CROWN, { n: detailed ? 16 : 8 });
  if (detailed) {
    // the crown lit at night
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.light(Math.cos(a) * (CROWN_R + 0.4), CROWN_TOP - 1.2, Math.sin(a) * (CROWN_R + 0.4), [0.75, 0.85, 1.0], 3);
    }
  }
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
  return polyCollider(DRUM, footY(ctx), WALL_TOP);
}

export const beacon = { x: 0, y: 33, z: 0 };
