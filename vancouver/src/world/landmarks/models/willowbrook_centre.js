// Willowbrook Shopping Centre (Langley, Fraser Highway at the Langley Bypass): the big single-level enclosed mall
// ringed by Willowbrook Drive, with its open-air courtyard restaurant wing on the south side. World axes (no yaw),
// origin = world (14192, 10623) (LiDAR generic centroid).
//
// Outline: LiDAR generic major:22_21:0:44 (h 9.4, 131 vertices, simplified to 1.8 m by tools/htp_mlc_poly.mjs;
// far LOD at 6 m). The outline's inner pocket (x -54 .. -3, z 23 .. 67, open to the south lot through a 15 m
// passage at x -54 .. -39) is the open-air courtyard: patio umbrellas, planters, trees and a lit RESTAURANTS
// entrance on its north wall. Fraser Highway / Langley Bypass meet ~280 m south of the origin; the pylon stands
// on the mall side of that junction, ~20 m from both carriageways.
// Signs (plain block letters, no logos): WILLOWBROOK over the south (Fraser Highway side), west and north
// entrances and on the pylon; RESTAURANTS in the courtyard; DEPARTMENT STORE (east anchor) and MARKET (west
// anchor) on the walls. No parkade here (surface lots only, drawn by the game), so no P sign.
// From memory / unsure: colours, which walls carry entrances, the courtyard's furniture; no tenant names.
import { makeMall } from './_mlc_mall.js';

export const id = 'willowbrook_centre';

const MAIN = [[-18.8, -94.2], [-18.9, -77.9], [-29.6, -78.1], [-29.5, -89.7], [-61.4, -87.9], [-61, -152.9], [-76.2, -152.9], [-76.3, -143.2],
  [-126.7, -143.5], [-126.9, -130.4], [-129.9, -130.4], [-130.1, -102.4], [-127.1, -102.4], [-127.1, -88.4], [-130.9, -84.7], [-130.8, -63.7],
  [-127.4, -59.2], [-134.2, -59.3], [-134.6, -40.1], [-130.2, -39.9], [-133.5, -38.9], [-133.6, -24.5], [-131.1, -24.6], [-131.4, 22.4],
  [-140.1, 22.4], [-140.2, 28.8], [-145.2, 33.6], [-145.6, 132.4], [-83.4, 133.1], [-83.4, 125.1], [-69.4, 125.1], [-69.4, 121],
  [-54.4, 121.1], [-54.1, 98.2], [-61.9, 98.1], [-61.7, 88.8], [-69.5, 88.7], [-69.4, 83], [-61.7, 83.1], [-61.6, 74.9],
  [-53.9, 75.1], [-53.4, 29.8], [-62.7, 29.6], [-62.7, 22.6], [-36.6, 22.8], [-36.9, 30], [-3.9, 30.3], [-3.3, 65.2],
  [-29.1, 66.9], [-29.1, 80.4], [-39.1, 80.4], [-39.9, 134.5], [-37.1, 134.5], [-34, 140.1], [72, 141.4], [85, 128.6],
  [85.1, 46.5], [87.5, 47.8], [97.1, 40.1], [115.8, 19.8], [155.6, 22.2], [188.8, 22.2], [191.4, 19.8], [191.9, -74.8],
  [189.6, -77.3], [155.1, -76.4], [153.9, -89.1], [147.9, -94.5], [131.6, -94.7], [131.6, -76.6], [84.3, -76.4], [84.5, -86.9],
  [81.8, -89.9], [46.1, -90.2], [45.8, -107.7], [-23.8, -108.3], [-24.1, -149.1], [-47, -149.3], [-47.3, -120.5], [-43.2, -120.4],
  [-43.2, -104.4], [-47.4, -104.4], [-47.6, -94.5]];
const FAR = [[-18.8, -94.2], [-18.9, -77.9], [-29.6, -78.1], [-29.5, -89.7], [-61.4, -87.9], [-61, -152.9], [-76.2, -152.9], [-76.3, -143.2],
  [-126.7, -143.5], [-131.4, 22.4], [-145.2, 33.6], [-145.6, 132.4], [-83.4, 133.1], [-83.4, 125.1], [-54.4, 121.1], [-54.1, 98.2],
  [-69.5, 88.7], [-53.9, 75.1], [-53.4, 29.8], [-62.7, 22.6], [-3.9, 30.3], [-3.3, 65.2], [-29.1, 66.9], [-29.1, 80.4],
  [-39.1, 80.4], [-34, 140.1], [72, 141.4], [85, 128.6], [85.1, 46.5], [115.8, 19.8], [191.4, 19.8], [189.6, -77.3],
  [155.1, -76.4], [147.9, -94.5], [131.6, -94.7], [131.6, -76.6], [84.3, -76.4], [81.8, -89.9], [46.1, -90.2], [45.8, -107.7],
  [-23.8, -108.3], [-24.1, -149.1], [-47, -149.3], [-47.6, -94.5]];

const W = {
  south: [[-34, 140.1], [72, 141.4]], // faces Fraser Highway
  west: [[-145.2, 33.6], [-145.6, 132.4]],
  north: [[45.8, -107.7], [-23.8, -108.3]],
  east: [[191.4, 19.8], [191.9, -74.8]],
  westB: [[-131.1, -24.6], [-131.4, 22.4]],
  court: [[-36.9, 30], [-3.9, 30.3]], // courtyard, north side, faces south
};

const WALL = 0xd3c2a8;
const FASCIA = 0x3f5a48; // dark green fascia
const ROOF = 0x7c7f7c;

/** open-air courtyard: umbrellas, planters, string lights on posts */
function courtyard(b, ctx, far, C) {
  if (far) return;
  const UMB = [[-46, 36], [-46, 50], [-34, 42], [-34, 56], [-22, 40], [-22, 54], [-12, 46], [-12, 58]];
  for (const [i, [x, z]] of UMB.entries()) {
    const g = ctx.heightAt(x, z);
    const col = i % 2 ? 0xb8452f : 0xe6dcc4;
    b.cylinder(x, g - 0.3, z, 0.06, 0.06, 2.6, 0x4a4a46, { n: 4, top: false });
    b.cylinder(x, g + 2.3, z, 1.6, 0.05, 0.55, col, { n: 6 });
    b.box(x, g - 0.3, z, 1.2, 1.05, 0.8, 0x7a5a3c); // table (base below the ground)
  }
  for (const [x, z] of [[-50, 28], [-8, 28], [-50, 64], [-8, 63]]) {
    const g = ctx.heightAt(x, z);
    b.box(x, g - 0.4, z, 2.2, 1.0, 2.2, 0x9a9184, { top: 0x4f6b3a });
    b.cylinder(x, g + 0.5, z, 0.07, 0.06, 3.9, 0x3c3f3c, { n: 4, top: false }); // lamp post out of the planter
    b.box(x, g + 4.4, z, 0.35, 0.25, 0.35, C.glow);
    b.light(x, g + 3.2, z, C.glow, 7);
  }
}

const spec = {
  id,
  lodDistance: 700,
  colors: { band: 0x2e4636 },
  blocks: [{ poly: MAIN, h: 8.5, wall: WALL, fascia: FASCIA, roof: ROOF, glaze: true }],
  farBlocks: [{ poly: FAR, h: 8.5, wall: WALL, fascia: FASCIA, roof: ROOF }],
  entrances: [
    { a: W.south[0], c: W.south[1], w: 18, vw: 10, out: 3, text: 'WILLOWBROOK', bandH: 1.5, cap: 1.0, atrium: 4.5 },
    { a: W.west[0], c: W.west[1], w: 16, vw: 9, out: 3, text: 'WILLOWBROOK', bandH: 1.4, cap: 0.9 },
    { a: W.north[0], c: W.north[1], w: 16, vw: 9, out: 4, text: 'WILLOWBROOK', bandH: 1.4, cap: 0.9 },
    { a: W.court[0], c: W.court[1], w: 14, vw: 8, out: 3, text: 'RESTAURANTS', bandH: 1.3, cap: 0.8 },
  ],
  names: [
    { a: W.east[0], c: W.east[1], text: 'DEPARTMENT STORE', height: 1.8, minY: 4.6 },
    { a: W.westB[0], c: W.westB[1], text: 'MARKET', height: 2.0, minY: 4.6 },
  ],
  // pylon by the Fraser Highway / Langley Bypass junction (~ (-12, 281)), faces the junction and the mall; on the dry
  // strip between the stormwater pond and the junction (review: at (-10, 252) it stood in the pond)
  pylons: [{ x: -12, z: 261, h: 12, w: 6, faces: [200, 20], text: 'WILLOWBROOK', cap: 1.0 }],
  skylights: [[-120, -20, -8, -20], [10, -20, 178, -20], [10, -98, 10, -36]],
  plant: [[-90, -60, 10, 8], [-100, 80, 10, 8], [40, 20, 12, 8], [120, -40, 10, 10], [150, 0, 9, 8], [20, 100, 10, 8], [-30, -120, 9, 8]],
  trees: [[-52, 72], [-41, 88], [-44, 32], [-6, 36]],
  extra: courtyard,
  beacon: { x: 0, y: 25, z: 0 },
};

const M = makeMall(spec);
export const build = M.build;
export const lod = M.lod;
export const signature = M.signature;
export const colliders = M.colliders;
export const beacon = M.beacon;
