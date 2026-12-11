// Vancouver Community College, Broadway campus (1155 East Broadway at Glen Drive, by VCC - Clark station):
// Building A, the 1980s brown-brick complex of four-storey wings round courtyards that fronts Broadway, and the
// newer seven-storey glass Building B to the north towards 7th Avenue. VCC in raised plain letters on the
// Broadway face of Building A, a sign wall with the full name on the Broadway verge, a bike shelter by B.
// Outlines: generic LiDAR parts 8_13 majors 134 (A, 19.9 m) and 78 (B, 31 m). The brick colour and B's
// cladding are from memory, not checked against photos. Model in world axes, origin = world (-15340, -5930).
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { COL, groundFn, toLocal, simplify, polySpan, block, signWall, lamp, bikeShelter, flagpole } from './_col_kit.js';

export const id = 'vcc_broadway';

const OX = -15340;
const OZ = -5930;
const L = (ring) => toLocal(ring, OX, OZ);

const A_BLD = L([[-15357.6, -5942.3], [-15384.6, -5942.6], [-15385.7, -5849.2], [-15343.2, -5848.7], [-15342.9, -5866.7], [-15350.6, -5866.8], [-15350.3, -5888.4], [-15295.2, -5887.7], [-15295.4, -5873.9], [-15296.6, -5873.9], [-15296.7, -5869.6], [-15286.1, -5869.4], [-15286.1, -5873.2], [-15277.1, -5873.1], [-15275.9, -5965], [-15294.6, -5965.2], [-15294.9, -5941.3], [-15350.9, -5942], [-15351.2, -5922.4], [-15293.2, -5921.7], [-15293.4, -5909.6], [-15351.1, -5910.3], [-15351.2, -5898.9], [-15358.1, -5899]]);
const B_BLD = L([[-15363.6, -6018.7], [-15383.7, -6019.1], [-15384.5, -5966.3], [-15375.9, -5966.2], [-15375.9, -5964.9], [-15369.6, -5964.9], [-15369.5, -5967.4], [-15352.7, -5967.1], [-15352.7, -5965.1], [-15338.1, -5964.9], [-15337.3, -6018.9], [-15359.1, -6019.2], [-15359.2, -6016.2], [-15363.7, -6016.3]]);

const BRICK = 0x8a5a46;
const BRICK2 = 0x7b4f3e;
const ROOF = 0x8a8a86;
const GLASS = 0x33414c;
const B_CLAD = 0xd9dcdc;
const B_GLASS = 0x5f87a0;
const VCC_RED = 0xb3282d; // plain accent colour on the sign wall
const H = { a: 19.9, b: 31 };
// centred in the 10 m gap between the Broadway boulevard trees at x -15311.3 and -15301.1 (z -5842), so no trunk or
// conifer stands in front of the lettering as seen from Broadway
const SIGN = { x: -15306.2 - OX, z: -5852 - OZ, bearing: 180, len: 10 };

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const S = (r) => simplify(r, detailed ? 0.4 : 3);
  // Building A follows the Broadway end of the slope: its height is measured from the high (south) ground
  const aSpan = polySpan(g, A_BLD);
  const aTop = Math.max(aSpan.mid, g(-15330 - OX, -5860 - OZ)) + H.a - 2;
  const bSpan = polySpan(g, B_BLD);
  const bTop = bSpan.mid + H.b;

  if (detailed) {
    block(b, g, S(A_BLD), aTop, { wall: BRICK, roof: ROOF, glass: GLASS, style: 'punched', bay: 2.8, seed: 1 });
    block(b, g, S(B_BLD), bTop, { wall: B_CLAD, roof: ROOF, glass: B_GLASS, style: 'curtain', bay: 2.4, lit: 0.6, seed: 50 });
    b.box(-15364.4 - OX, aTop, -5895 - OZ, 18, 2.4, 14, BRICK2, { top: 0x7c7c78 }); // rooftop plant room on A
    b.box(-15360.5 - OX, bTop, -5992 - OZ, 14, 3, 18, 0xb8bbbb, { top: 0x8c8e8e }); // plant screen on B
    // VCC in raised letters high on the Broadway face of A's west wing (face at z = -5848.7 .. -5849.2)
    addText(b, 'VCC', { x: -15364.4 - OX, y: aTop - 1.0, z: -5849.0 - OZ, facing: 180, valign: 'top', height: 3.2, depth: 0.25, proud: 0.12, color: 0xf2f2ee, sideColor: 0xc8c8c2, glow: [0.95, 0.9, 0.85] });
    // sign wall on the Broadway verge, bike shelter by Building B, lamps, flags
    signWall(b, g, SIGN.x, SIGN.z, SIGN.bearing, [
      { text: 'VCC', height: 1.0, gap: 0.45 },
      { text: 'VANCOUVER COMMUNITY COLLEGE', height: 0.32 },
    ], { len: SIGN.len, h: 2.4, t: 0.7, wall: 0x3e4247, cap: VCC_RED, band: VCC_RED, plinth: 0x9a958c, back: [{ text: 'VCC', height: 1.0 }] });
    bikeShelter(b, g, -15322 - OX, -5994 - OZ, 90, 8); // long axis east-west, along the slope's contour
    for (const [x, z] of [[-15330, -5852], [-15296, -5852], [-15325, -6005]]) lamp(b, g, x - OX, z - OZ);
    [[-15297.5, -5857], [-15294.5, -5857]].forEach(([x, z], i) => flagpole(b, g, x - OX, z - OZ, 9.5, i ? 0xf2f2ee : VCC_RED, 90));
  } else {
    b.prism(S(A_BLD), aSpan.lo - 3, aTop, BRICK, { top: ROOF });
    b.prism(S(B_BLD), bSpan.lo - 3, bTop, B_CLAD, { top: ROOF });
    b.box(SIGN.x, g(SIGN.x, SIGN.z) - 0.6, SIGN.z, SIGN.len, 3.4, 0.8, 0x3e4247);
  }

  b.bakeAO({ ground: aSpan.mid, height: 7, base: 0.82 });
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
  for (const [poly, h] of [[A_BLD, 12], [B_BLD, 12]]) {
    const s = polySpan(g, poly);
    out.push(...polyCollider(simplify(poly, 0.4), s.lo - 3, s.hi + h));
  }
  const y = g(SIGN.x, SIGN.z);
  out.push(...polyCollider([[SIGN.x - SIGN.len / 2 - 0.3, SIGN.z - 0.6], [SIGN.x + SIGN.len / 2 + 0.3, SIGN.z - 0.6], [SIGN.x + SIGN.len / 2 + 0.3, SIGN.z + 0.6], [SIGN.x - SIGN.len / 2 - 0.3, SIGN.z + 0.6]], y - 2, y + 3));
  return out;
}

export const beacon = { x: 0, y: 34, z: 0 };
