// Kwantlen Polytechnic University, Surrey campus (12666 72 Avenue): six low teaching blocks (Surrey Main, Cedar,
// Birch, Arbutus, Fir, Spruce) round a central courtyard, entered from 72 Avenue by Kwantlen Way. Outlines and
// heights are the LiDAR outlines they replace (15_20 majors 101 to 106); building names from OpenStreetMap.
// Cladding colours, the ribbon glazing and the entrance canopy are a simplification. KWANTLEN in plain raised
// letters on the Surrey Main face towards 72 Avenue and on a sign wall on the 72 Avenue verge west of Kwantlen Way.
// Frame: world axes, origin = world (-90, 8620); 72 Avenue runs east-west at local z -153 (north of the campus).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { COL, groundFn, simplify, polySpan, block, pave, signWall, flagpole, lamp, tree } from './_col_kit.js';

export const id = 'kpu_surrey';

const MAIN = [[-24.4, -34], [-20.9, -32], [-8.7, -32], [-8.7, -36.8], [0.3, -36.8], [0.3, -32], [46.1, -32], [46.1, -45.7], [38.2, -45.7], [38.2, -51.4], [30.6, -51.4], [30.6, -53.1], [27.8, -53.1], [27.8, -51.4], [20.1, -51.4], [20.1, -64.2], [46.1, -64.2], [46.1, -86.4], [10.7, -86.4], [10.7, -89.9], [0.2, -92.5], [-21.9, -93.3], [-21.2, -85.1], [-19.1, -75.1], [-19.1, -52.4], [-24.4, -52.4]];
const CEDAR = [[-49.4, -42], [-43.9, -42], [-43.9, -47.7], [-31.6, -47.7], [-31.6, -99.1], [-42.7, -99.1], [-42.7, -105.5], [-48.7, -105.5], [-48.7, -117.8], [-81.4, -117.8], [-81.4, -129], [-113.6, -129], [-113.6, -117.1], [-130.3, -117.1], [-130.3, -98.9], [-123.2, -98.9], [-123.4, -93.7], [-121.7, -87.4], [-118.9, -82.5], [-109.5, -74.3], [-100.4, -92], [-93.3, -87.4], [-91.6, -91.2], [-84.5, -87.4], [-82.7, -90.9], [-76.1, -87.4], [-71.7, -94.6], [-49.1, -94.6], [-49.1, -57.1], [-58.2, -57.1], [-58.2, -61.4], [-122.4, -61.4], [-122.4, -41], [-104.4, -41], [-104.4, -37.9], [-49.4, -37.9]];
const BIRCH = [[-67.8, 4.1], [-67.8, 17.1], [-58.5, 17.1], [-58.5, 11.8], [-48.6, 11.8], [-48.6, 8.4], [-31.7, 8.4], [-31.7, -22.3], [-34.5, -26.7], [-63.9, -26.7], [-63.9, -5.1], [-62.3, -5.1], [-62.3, 4.1]];
const ARBUTUS = [[-13.3, 26.4], [-26.5, 26.3], [-26.6, 53.9], [-35.4, 53.1], [-38.9, 92.6], [-13.3, 94.9], [-13.1, 92.5], [-8.3, 92.5], [-8.3, 94.1], [-1.1, 94.1], [-1.1, 92.6], [11.3, 92.6], [11.4, 61.3], [8.3, 61.3], [8.3, 49.8], [16.4, 49.8], [16.4, 26.4], [2.9, 26.4], [2.9, 25], [4.9, 25], [5, 14.5], [-15.4, 14.4], [-15.4, 24.6], [-13.3, 24.6]];
const FIR = [[25.3, 61], [25.3, 84.8], [30.6, 84.8], [30.6, 78], [38.5, 78], [38.5, 63.7], [39.9, 63.7], [39.9, 51.1], [44.3, 51.1], [44.3, 48.1], [48.8, 43.6], [51.8, 43.6], [51.8, 39.6], [115.9, 39.6], [115.9, 31.3], [113.3, 31.3], [113.3, 24.4], [109.1, 24.4], [109.1, 19.3], [90, 19.3], [90, 20.3], [33.9, 20.3], [33.9, 29.9], [30.8, 32.9], [22.2, 32.9], [22.2, 61]];
const SPRUCE = [[46, 107.6], [73.4, 107.6], [73.4, 98], [59.3, 98], [59.3, 93.3], [94.4, 93.3], [94.4, 83.5], [59.8, 83.5], [59.8, 59.6], [80.6, 59.6], [80.6, 76.9], [99.8, 76.9], [100, 46.6], [92.8, 46.6], [92.8, 45.9], [58.3, 45.7], [58.3, 47.3], [56.9, 47.3], [55.8, 45.9], [51.6, 48.5], [48.6, 51.5], [46.4, 55.4], [47.6, 56.7], [47.4, 57.9], [46, 57.9]];

// [outline, LiDAR height m, wall colour, window band colour]
const BLOCKS = [
  [MAIN, 14.1, 0xd9d3c5, 0x2f4652],
  [CEDAR, 12.3, 0xcfc8b8, 0x2f4652],
  [BIRCH, 8.9, 0xb9533f, 0x2f4652],
  [ARBUTUS, 13.3, 0xd9d3c5, 0x2f4652],
  [FIR, 12.5, 0xcfc8b8, 0x2f4652],
  [SPRUCE, 8.9, 0xb9533f, 0x2f4652],
];
const ROOF = 0x8e8c86;
const COURT = [[-28, -28], [18, -28], [18, 11], [-28, 11]];
const SIGN = { x: -32, z: -132, len: 11 };
const LINK = { x0: 88, x1: 94, z0: 77.05, z1: 83.35 };
const CANOPY = { x: -6, z: -95.6, w: 14, d: 4.6 };

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  BLOCKS.forEach(([ring, h, wall, glass], i) => {
    const poly = simplify(ring, detailed ? 0.8 : 6);
    const top = polySpan(g, ring).mid + h;
    // ribbon windows set in the cladding (frame = wall colour) so the blocks read as walls, not glass stripes
    if (detailed) block(b, g, poly, top, { wall, frame: wall, roof: ROOF, glass, style: 'ribbon', rows: Math.max(2, Math.round(h / 4.2)), bay: 3.6, minLen: 6, lit: 0.5, seed: 7 * i + 3 });
    else b.prism(poly, polySpan(g, ring).lo - 3, top, wall, { top: ROOF });
  });
  // glazed link closing the east end of the Spruce courtyard (between its north and south wings)
  const spTop = polySpan(g, SPRUCE).mid + 8.9;
  const lg = Math.min(g(LINK.x0, LINK.z0), g(LINK.x1, LINK.z1));
  b.box((LINK.x0 + LINK.x1) / 2, lg - 1, (LINK.z0 + LINK.z1) / 2, LINK.x1 - LINK.x0, spTop - 0.6 - lg + 1, LINK.z1 - LINK.z0, 0x41606d, { top: ROOF, emissive: detailed ? [0.35, 0.4, 0.38] : undefined });
  if (detailed) {
    const mainTop = polySpan(g, MAIN).mid + 14.1;
    // KWANTLEN on the Surrey Main face towards 72 Avenue (a on the left seen from the north)
    // (on a dark sign band: straight on the cladding the letters crossed a ribbon window, and at night the K was
    // lost against the lit glass)
    b.box(28.4, mainTop - 4.55, -86.47, 15.4, 2.9, 0.24, 0x2c363c);
    addTextOnWall(b, 'KWANTLEN', [46.1, -86.4], [10.7, -86.4], { y: mainTop - 3.1, height: 2.0, depth: 0.2, proud: 0.24, color: 0xf2efe6, sideColor: 0xc4bfb3, glow: [0.95, 0.92, 0.82] });
    // entrance canopy on the north face, on two posts
    const cy = g(CANOPY.x, CANOPY.z - 1) + 3.6;
    b.box(CANOPY.x, cy, CANOPY.z - CANOPY.d / 2 + 0.6, CANOPY.w, 0.45, CANOPY.d, 0xe6e3dc, { bottom: true });
    for (const dx of [-CANOPY.w / 2 + 0.6, CANOPY.w / 2 - 0.6]) {
      const px = CANOPY.x + dx;
      const pz = CANOPY.z - CANOPY.d + 1.1;
      const py = g(px, pz);
      b.box(px, py - 0.4, pz, 0.3, cy - py + 0.4, 0.3, 0x5a6066);
    }
    b.light(CANOPY.x, cy - 0.3, CANOPY.z - 2, COL.lamp, 6);
    // courtyard: paving, trees and lamps
    pave(b, ctx, COURT, 0xb8b4aa);
    for (const [x, z] of [[-20, -20], [10, -20], [-20, 4], [10, 4], [-5, -8]]) tree(b, g, x, z, 8);
    for (const [x, z] of [[-5, -24], [-5, 8]]) lamp(b, g, x, z);
    // 72 Avenue sign wall, flags, lamps
    signWall(b, g, SIGN.x, SIGN.z, 0, [
      { text: 'KWANTLEN', height: 0.95, gap: 0.4 },
      { text: 'POLYTECHNIC UNIVERSITY', height: 0.36, gap: 0.3 },
      { text: 'SURREY CAMPUS', height: 0.3 },
    ], { len: SIGN.len, h: 2.9, t: 0.7, wall: 0x2b3a44, cap: 0xb9533f, band: 0xb9533f, plinth: 0x9a958c, back: [{ text: 'KWANTLEN', height: 0.95 }] });
    [[-22, -129], [-19, -129], [-16, -129]].forEach(([x, z], i) => flagpole(b, g, x, z, 10, [0xb9533f, 0xf2f2ee, 0x2b3a44][i], 90));
    for (const [x, z] of [[-44, -128], [10, -126]]) lamp(b, g, x, z);
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(groundFn(ctx)(0, 0) * 4));
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const out = [];
  for (const [ring, h] of BLOCKS) {
    const sp = polySpan(g, ring);
    out.push(...polyCollider(simplify(ring, 0.6), sp.lo - 3, sp.mid + h));
  }
  const hl = SIGN.len / 2 + 0.3;
  const y = g(SIGN.x, SIGN.z);
  out.push(...polyCollider([[SIGN.x - hl, SIGN.z - 0.6], [SIGN.x + hl, SIGN.z - 0.6], [SIGN.x + hl, SIGN.z + 0.6], [SIGN.x - hl, SIGN.z + 0.6]], y - 2, y + 3));
  return out;
}

export const beacon = { x: 0, y: 22, z: -40 };
