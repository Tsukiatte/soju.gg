// The Post, 349 W Georgia St (block of W Georgia, Homer, Dunsmuir and Hamilton): the 1958 Main Post
// Office, a full-block seven-storey International Style building in pale precast with long window
// bands, converted to offices with two glass office towers standing on its roof and a planted roof
// park between them.
// Massing from the generic buildings it replaces (Overture group 30): podium part 97 to 27.2 m and the
// plans of the two towers (parts 98, 99). The LiDAR caught the towers mid-construction (70.4 m and
// 39.8 m); here they are finished, 22 and 21 storeys above the podium: about 106 m (Dunsmuir side) and
// 100 m (Georgia side). Which of the two is the taller one is an assumption.
// Frame: yaw 45 deg (downtown grid). Local +z points south-west to W Georgia St, -z north-east to
// Dunsmuir St, -x north-west to Homer St, +x south-east to Hamilton St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'the_post';
export const yaw = Math.PI / 4;

const PRECAST = 0xd8d4c8;
const PRECAST_DARK = 0xb9b4a7;
const BAND = 0x3f4a52;
const GLASS = 0x6d8ea0;
const GLASS_B = 0x7f9fb0;
const FRAME = 0xc9ced0;
const GREEN = 0x5f8b3e;
const GREEN_DARK = 0x46702c;
const PATH = 0xc2b9a3;
const ROOF = 0x8a8c8b;
const WARM = [1.0, 0.82, 0.55];

const PODIUM = [[-40, -67.6], [-38.6, 68.6], [39.1, 68.2], [39.3, -68.4]]; // part 97
const POD_TOP = 27.2;
const NORTH = [[-39.1, -66.8], [-39.2, -31], [-37.5, -31], [-37.8, -26.4], [-33.3, -26.5], [-33.4, -21.8], [32.9, -22.6],
  [32.4, -27.3], [36.7, -28.2], [36.4, -31.6], [38.6, -31.7], [38.8, -59.8], [36.4, -59.6], [36.8, -63.8], [34.9, -63.6],
  [34.9, -66.6]]; // part 98
const NORTH_TOP = 106;
const SOUTH = [[-33.7, 33.2], [-33.7, 37.8], [-36.8, 38], [-37.4, 62.7], [-34.9, 62.6], [-34.9, 66.1], [37.5, 65.9],
  [36.2, 33.1]]; // part 99
const SOUTH_TOP = 100;
const PLINTH = 4.8; // recessed ground floor height

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // 1958 post office: dark glazed ground floor, pale precast body with window bands, thin cornice
  b.prism(PODIUM, foot, PLINTH, BAND, { top: false });
  b.prism(PODIUM, PLINTH, POD_TOP - 1, PRECAST, { top: false });
  b.prism(PODIUM, POD_TOP - 1, POD_TOP, PRECAST_DARK, { top: GREEN });
  if (detailed) {
    b.windowRing(PODIUM, 0.4, PLINTH - 0.4, BAND, { style: 'curtain', bay: 6, rows: 1, lit: 0.7, minLen: 4, seed: 1 });
    b.windowRing(PODIUM, PLINTH + 1.2, POD_TOP - 1.6, PRECAST, { style: 'ribbon', bay: 3.2, rows: 6, lit: 0.4, minLen: 4, seed: 3 });
    // precast pilasters every 9.5 m on the long Homer / Hamilton walls and the street ends
    for (let z = -63; z <= 64; z += 9.5) {
      const xw = -40 + (1.4 * (z + 67.6)) / 136.2; // Homer wall at this z
      const xe = 39.3 - (0.2 * (z + 68.4)) / 136.6; // Hamilton wall
      b.box(xw - 0.25, PLINTH, z, 0.8, POD_TOP - 1 - PLINTH, 0.9, PRECAST_DARK, { top: false });
      b.box(xe + 0.25, PLINTH, z, 0.8, POD_TOP - 1 - PLINTH, 0.9, PRECAST_DARK, { top: false });
    }
    // roof park between the towers: paths, planters, trees
    b.box(0, POD_TOP + 0.15, 5, 8, 0.25, 50, PATH);
    b.box(0, POD_TOP + 0.15, 5, 60, 0.35, 6, PATH);
    for (const [x, z] of [[-26, -8], [-14, 18], [-25, 22], [14, -10], [26, 14], [20, 24], [-8, -14], [8, 24]]) {
      b.cylinder(x, POD_TOP, z, 0.25, 0.25, 2.4, 0x5a4632, { n: 4 });
      b.cylinder(x, POD_TOP + 2.2, z, 2.4, 0.3, 4.2, GREEN_DARK, { n: 6 });
    }
    // Georgia St entrance canopy (above 4 m)
    b.box(0, 5.2, 69.8, 24, 0.5, 3, FRAME, { emissive: [0.3, 0.28, 0.22] });
    b.light(0, 4.4, 70.5, WARM, 8);
  }

  // the two office towers on the roof
  const tower = (poly, top, glass, seed) => {
    b.prism(poly, POD_TOP, top - 1.2, glass, { top: false });
    b.prism(poly, top - 1.2, top, FRAME, { top: ROOF });
    if (detailed) b.windowRing(poly, POD_TOP + 0.6, top - 1.5, glass, { style: 'curtain', bay: 3.0, rows: Math.round((top - POD_TOP) / 3.6), lit: 0.45, minLen: 1.5, seed });
  };
  tower(NORTH, NORTH_TOP, GLASS, 11);
  tower(SOUTH, SOUTH_TOP, GLASS_B, 21);
  // plant screens
  b.box(0, NORTH_TOP, -44, 30, 3.5, 16, FRAME, { top: ROOF });
  b.box(0, SOUTH_TOP, 50, 24, 3, 14, FRAME, { top: ROOF });
  b.bakeAO({ ground: foot, height: 8, base: 0.8 });
  b.light(0, NORTH_TOP + 4, -44, [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 3.3 });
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
  return polyCollider(PODIUM, footY(ctx), 6);
}

export const beacon = { x: 0, y: NORTH_TOP + 12, z: -44 };
