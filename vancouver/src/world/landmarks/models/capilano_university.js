// Capilano University, North Vancouver campus (2055 Purcell Way, Lynnmour): the core of the hillside campus in the
// forest, the Library with the Birch, Arbutus, Cedar and Children's Centre buildings round it, between Greg Lee Way
// (west) and Monashee Drive (east). Outlines and heights are the LiDAR outlines they replace (10_10 majors 82 to 86);
// building names from OpenStreetMap. The Library east wing, Cedar and the Children's Centre are trimmed back
// from the campus access road off Monashee Drive (the LiDAR outlines reach over its kerbs). Cladding, glazing and the planting are a simplification. CAPILANO UNIVERSITY
// on a sign wall on the Greg Lee Way verge, LIBRARY in plain raised letters on the library's west face.
// Frame: world axes, origin = world (-10915, -11880).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { groundFn, simplify, polySpan, block, signWall, flagpole, lamp, conifer, tree } from './_col_kit.js';

export const id = 'capilano_university';

const LIBRARY = [[12.4, -70.1], [9.1, -68.7], [4.9, -65.4], [3.3, -61.8], [0.1, -62.1], [0.3, -64.4], [-16.1, -65.6], [-16.9, -56.3], [-9.8, -52.2], [-9.9, -42.8], [-42.1, -43.1], [-42.3, -24.8], [-48.6, -24.9], [-48.8, -7.4], [-15.5, -7.1], [-9.4, -1.2], [-9.7, 11.9], [49, 13.4], [49, -27], [30.1, -27.7], [30.3, -32.9], [20.8, -33.2], [21.3, -43.2], [26.5, -48.4], [28.6, -52.2], [29.4, -56.5], [26.6, -65.8], [22.6, -68.6], [17.4, -70.4]];
const ARBUTUS = [[-30.6, 17.3], [-30.4, 1.2], [-44.9, 1.1], [-45, 4], [-57.9, 3.9], [-58.2, 40.4], [-43, 40.5], [-43.1, 56.4], [-18.9, 56.6], [-18.6, 17.4]];
const BIRCH = [[-7.6, 88.9], [2.6, 105.3], [46.6, 79.8], [42.6, 72.9], [42.5, 69.8], [52.1, 69.6], [51.9, 58.8], [-6.4, 58.1], [-6.9, 49.9], [-12, 50.1], [-11.8, 57.6], [-18.2, 57.8], [-18.2, 63], [-45.6, 63.5], [-45.6, 58.3], [-59.4, 62.2], [-58.2, 88.6], [-63.6, 91.6], [-63.6, 94.7], [-36.7, 94.3], [-33.9, 99.1], [-11.9, 86.9], [-13.9, 83.7], [-9.6, 81.2], [-5.7, 88.1]];
const CEDAR = [[86.1, -13.2], [94.8, -13.1], [95, -60.3], [86.4, -60.4], [86.4, -65.1], [68.9, -65.2], [68.8, -27.9], [59.8, -23.9], [59.1, -19.9], [61.7, -16.9], [68.5, -16.8], [68.5, -12.8], [86.1, -12.8]];
const CHILDREN = [[84.4, 2.6], [60.3, 2.6], [60.4, 19.8], [84.5, 19.6], [84.5, 21.9], [102.9, 21.8], [102.8, 5.1], [84.4, 5.2]];

const CONCRETE = 0xcbc4b5;
const TIMBER = 0x8a6447;
const GLASS = 0x2e4450;
const ROOF = 0x6f7a72;
// [outline, LiDAR height m, wall colour, window style]
const BLOCKS = [
  [LIBRARY, 14.4, CONCRETE, 'curtain'],
  [ARBUTUS, 16, TIMBER, 'ribbon'],
  [BIRCH, 21.6, CONCRETE, 'ribbon'],
  [CEDAR, 15.1, TIMBER, 'ribbon'],
  [CHILDREN, 8, TIMBER, 'punched'],
];
const SIGN = { x: -55, z: -20, bearing: 279, len: 10 };

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  BLOCKS.forEach(([ring, h, wall, style], i) => {
    const sp = polySpan(g, ring);
    const poly = simplify(ring, detailed ? 0.8 : 5);
    // ribbon windows set in the cladding (frame = wall colour); the Library keeps its dark curtain-wall frame
    if (detailed) block(b, g, poly, sp.mid + h, { wall, frame: style === 'ribbon' ? wall : undefined, roof: ROOF, glass: GLASS, style, rows: Math.max(2, Math.round(h / 4)), bay: 3.4, minLen: 6, lit: 0.5, seed: 11 * i + 5 });
    else b.prism(poly, sp.lo - 3, sp.mid + h, wall, { top: ROOF });
  });
  if (detailed) {
    // LIBRARY on the west face, towards Greg Lee Way (a on the left seen from the west = north end)
    const libTop = polySpan(g, LIBRARY).mid + 14.4;
    addTextOnWall(b, 'LIBRARY', [-48.6, -24.9], [-48.8, -7.4], { y: libTop - 2.6, height: 1.5, depth: 0.2, proud: 0.12, color: 0xf2efe6, sideColor: 0xc4bfb3, glow: [0.95, 0.92, 0.82] });
    signWall(b, g, SIGN.x, SIGN.z, SIGN.bearing, [
      { text: 'CAPILANO', height: 0.95, gap: 0.4 },
      { text: 'UNIVERSITY', height: 0.55 },
    ], { len: SIGN.len, h: 2.5, t: 0.7, wall: 0x33413a, cap: 0x8a6447, band: 0x8a6447, plinth: 0x8f8a80, back: false });
    // forest planting round the courtyard between the Library, Arbutus and Birch
    for (const [x, z, h] of [[0, 38, 18], [42, 40, 16], [-6, 26, 15], [12, 44, 20], [56, 30, 17]]) conifer(b, g, x, z, h);
    for (const [x, z] of [[30, 34], [-12, 40]]) tree(b, g, x, z, 8);
    for (const [x, z] of [[20, 30], [-8, 48]]) lamp(b, g, x, z);
    [[-56, -9], [-56.5, -5.5]].forEach(([x, z], i) => flagpole(b, g, x, z, 9, i ? 0xf2f2ee : 0x2f5d45, 90));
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
  const r = (SIGN.bearing * Math.PI) / 180;
  const ux = Math.cos(r);
  const uz = Math.sin(r);
  const fx = Math.sin(r) * 0.6;
  const fz = -Math.cos(r) * 0.6;
  const hl = SIGN.len / 2 + 0.3;
  const y = g(SIGN.x, SIGN.z);
  out.push(...polyCollider([[-hl, -1], [hl, -1], [hl, 1], [-hl, 1]].map(([a, f]) => [SIGN.x + ux * a + fx * f, SIGN.z + uz * a + fz * f]), y - 2, y + 3));
  return out;
}

export const beacon = { x: 0, y: 30, z: 0 };
