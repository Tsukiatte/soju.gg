// Pacific Central Station (1919), Station St facing Thornton Park: the Beaux-Arts railway and bus
// terminus. About 900 triangles, far LOD about 250.
// A long symmetrical buff stone range facing west over the park: corner pavilions, a taller central
// pavilion with the arched entrance window behind a six-column portico, an attic carrying the red
// sign band (plain, no lettering) that glows at night; behind it the lower middle hall and the
// flat-roofed concourse towards the tracks (east).
//
// Measured from work/landmark_ref/pacific_central_station.{png,json} (world axes, +x east, +z south):
// OUTLINE = the removed Overture building (containsOrigin, LiDAR max 23.5 m); the parts' LiDAR
// heights give the tiers: central pavilion 22-23.5 m, portico 18 m, front range 17 m, middle hall
// 14-15 m, east concourse 6-9 m. `replace: true` (pipeline/landmarks.py): the model covers the whole
// removed outline.
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'pacific_central_station';

const STONE = 0xcdc4ad;
const STONE_LIGHT = 0xddd5c1;
const ROOF = 0x6e6c67;
const COLUMN = 0xd8d0bb;
const SIGN = 0xa3241c;
const SIGN_GLOW = [1.0, 0.16, 0.1];
const LAMP = [1.0, 0.86, 0.6];

const OUTLINE = [[-10.1, -48.2], [-19.9, -48.5], [-20.1, -39.9], [-20.9, -10.9], [-21.0, -7.5], [-24.7, -7.6],
  [-27.8, -7.7], [-27.9, -0.5], [-28.2, 7.9], [-25.2, 8.0], [-21.1, 8.1], [-21.2, 10.3], [-22.0, 38.4], [-22.3, 47.3],
  [-13.7, 47.6], [8.6, 48.2], [8.6, 47.3], [21.1, 47.7], [21.2, 44.8], [21.8, 23.4], [22.0, 18.1], [22.0, 15.7],
  [22.1, 13.2], [22.4, 4.0], [22.5, -0.8], [22.8, -10.4], [23.0, -15.6], [23.3, -24.8], [23.9, -45.7], [11.4, -46.1],
  [11.4, -47.6]];
const CONCOURSE_TOP = 8.6;
const HALL = [[-12.4, -47.9], [10.9, -47.2], [10.2, 47.6], [-12.9, 47.4]];
const HALL_TOP = 14.6;
const FRONT = [[-20.1, -48.5], [-11.6, -48.3], [-12.2, 47.6], [-22.1, 47.3], [-20.9, -10.9]];
const FRONT_TOP = 17.2;
const CORNER_Z = 40; // corner pavilions beyond |z| = CORNER_Z
const CORNER_TOP = 18.4;
const CENTRE = [[-25.1, -10.9], [-11.0, -10.6], [-11.6, 10.6], [-25.3, 10.4]];
const CENTRE_TOP = 22.2;
const ATTIC_TOP = 23.5;
const PORTICO_X = [-28.0, -25.0];
const PORTICO_Z = [-7.6, 7.9];
const PORTICO_TOP = 16.6;

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // east concourse over the whole removed outline, then the stepped tiers on top of it
  b.prism(OUTLINE, foot, CONCOURSE_TOP, STONE, { top: ROOF });
  b.prism(HALL, CONCOURSE_TOP - 0.5, HALL_TOP, STONE, { top: ROOF });
  b.prism(FRONT, foot, FRONT_TOP, STONE, { top: ROOF });
  b.prism(CENTRE, foot, CENTRE_TOP, STONE, { top: ROOF });
  // corner pavilions, slightly proud and taller
  for (const zs of [-1, 1]) {
    const z0 = zs < 0 ? -48.7 : CORNER_Z;
    const z1 = zs < 0 ? -CORNER_Z : 47.8;
    b.box(-17, foot, (z0 + z1) / 2, 11.6, CORNER_TOP - foot, z1 - z0, STONE, { top: ROOF });
  }
  if (detailed) {
    // cornices: a lighter band just proud of each tier's top
    b.box(-16.6, FRONT_TOP - 0.9, 0, 11.4, 1.3, 97.2, STONE_LIGHT, { top: ROOF });
    b.box(-18.2, CENTRE_TOP - 1.0, 0, 15.0, 1.4, 22.4, STONE_LIGHT, { top: ROOF });
    b.box(-0.9, HALL_TOP - 0.6, 0, 24.6, 0.9, 96.2, STONE_LIGHT, { top: ROOF });
    // rusticated base course along the front
    b.box(-21.9, foot, 0, 1.0, 4.2 - foot, 94, shade(STONE, 0.9), { top: STONE_LIGHT });
    // windows: front range (west face, seen from the park: left = north), pavilion sides, hall clerestory
    b.windowWall([-22.45, -38.5], [-22.45, -12], 5.5, 15.4, STONE, { cols: 9, rows: 3, style: 'punched', lit: 0.5, seed: 3 });
    b.windowWall([-22.45, 12], [-22.45, 38.5], 5.5, 15.4, STONE, { cols: 9, rows: 3, style: 'punched', lit: 0.5, seed: 4 });
    for (const [z0, z1] of [[-48.7, -CORNER_Z], [CORNER_Z, 47.8]]) b.windowWall([-22.85, z0 + 1.5], [-22.85, z1 - 1.5], 5.5, 15.4, STONE, { cols: 2, rows: 3, style: 'punched', lit: 0.4, seed: 5 });
    b.windowRing(HALL, CONCOURSE_TOP + 1.2, HALL_TOP - 1.2, STONE, { style: 'ribbon', bay: 4, rows: 1, lit: 0.6, minLen: 20, seed: 6 });
    // the great arched entrance window of the central pavilion, behind the portico
    b.windowWall([-25.25, -6.5], [-25.25, 6.8], 4.0, 15.6, STONE_LIGHT, { cols: 5, rows: 4, style: 'curtain', lit: 0.8, seed: 7 });
    // portico: six columns, entablature, steps
    const zc = (PORTICO_Z[0] + PORTICO_Z[1]) / 2;
    for (let i = 0; i < 6; i++) {
      const z = PORTICO_Z[0] + 0.9 + ((PORTICO_Z[1] - PORTICO_Z[0] - 1.8) * i) / 5;
      b.cylinder(-27.2, 1.2, z, 0.62, 0.52, PORTICO_TOP - 2.4 - 1.2, COLUMN, { n: 8 });
      b.box(-27.2, PORTICO_TOP - 2.5, z, 1.5, 0.3, 1.5, STONE_LIGHT);
    }
    b.box(-26.5, PORTICO_TOP - 2.2, zc, 3.6, 2.2, PORTICO_Z[1] - PORTICO_Z[0] + 1.0, STONE_LIGHT, { top: ROOF, bottom: shade(STONE, 0.8) });
    b.box(-26.5, foot, zc, 3.8, 1.2 - foot, PORTICO_Z[1] - PORTICO_Z[0] + 1.6, shade(STONE, 0.85), { top: STONE_LIGHT });
    b.stairs(-29.6, 0, zc, PORTICO_Z[1] - PORTICO_Z[0] - 2, 1.2, 2.4, 4, STONE_LIGHT, { rotY: -Math.PI / 2 });
  } else {
    b.box(-26.5, foot, (PORTICO_Z[0] + PORTICO_Z[1]) / 2, 3.6, PORTICO_TOP - foot, PORTICO_Z[1] - PORTICO_Z[0], STONE, { top: ROOF });
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });
  // attic over the central pavilion carrying the red sign band (no lettering)
  b.ao = false;
  b.box(-18.2, CENTRE_TOP, 0, 13.6, ATTIC_TOP - CENTRE_TOP, 20.4, STONE_LIGHT, { top: ROOF });
  b.box(-25.15, CENTRE_TOP - 4.0, 0, 0.3, 2.6, 17, SIGN, { emissive: SIGN_GLOW });
  if (detailed) {
    for (let i = -3; i <= 3; i++) b.light(-25.6, CENTRE_TOP - 2.7, i * 2.4, SIGN_GLOW, 2.6);
    // park-side lanterns either side of the steps
    for (const z of [-10, 10]) {
      b.cylinder(-31, 0, z, 0.12, 0.09, 4.2, 0x2f3437, { n: 5 });
      b.light(-31, 4.4, z, LAMP, 2.0);
    }
  } else {
    b.light(-25.6, CENTRE_TOP - 2.7, 0, SIGN_GLOW, 9);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return [
    ...polyCollider(OUTLINE, footY(ctx), CONCOURSE_TOP),
    ...polyCollider([[-28.3, PORTICO_Z[0] - 0.4], [-24.6, PORTICO_Z[0] - 0.4], [-24.6, PORTICO_Z[1] + 0.4], [-28.3, PORTICO_Z[1] + 0.4]], footY(ctx), 4),
  ];
}

export const beacon = { x: -20, y: 30, z: 0 };
