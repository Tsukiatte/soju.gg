// Langara College (West 49th Avenue between Main and Cambie, Vancouver): the 1970 board-formed concrete A
// Building (three storeys of deep punched windows, plant room on the roof), the glass-and-concrete Library with a
// row of tall ventilation chimneys on its roof, and the Science and Technology Building (T Building) whose upper
// floors cantilever out over the entrance plaza towards 49th Avenue. In front: the LANGARA sign wall on the 49th
// Avenue verge, flagpoles, lamps and the paved entrance plaza under the cantilever.
// Outlines: OSM / generic outlines of the three buildings (world metres below), heights from LiDAR (A 18.9 with
// the plant room, Library 14.9); the T Building is modelled at 30 m (six tall storeys; the generic data says 45,
// which looks like a tag value, not a measurement). Model in world axes, origin = world (-17430, -1660).
// Lettering: plain block letters only, no logo.
import { Builder, polyCollider } from '../kit.js';
import { COL, groundFn, toLocal, simplify, polySpan, block, signWall, flagpole, lamp, pave, faceGround } from './_col_kit.js';

export const id = 'langara_college';

const OX = -17430;
const OZ = -1660;
const L = (ring) => toLocal(ring, OX, OZ);

const A_BLD = L([[-17371.1, -1621.7], [-17366.7, -1621.4], [-17321.8, -1618.7], [-17324.1, -1579.3], [-17282.3, -1576.8], [-17280, -1615.1], [-17270.2, -1614.5], [-17269.7, -1622.6], [-17268.1, -1622.5], [-17264.9, -1676.4], [-17267.1, -1676.6], [-17266.6, -1683.8], [-17275.5, -1684.3], [-17279.3, -1684.6], [-17278.6, -1697.1], [-17298.2, -1698.2], [-17299, -1685.7], [-17315.3, -1686.7], [-17367, -1689.8], [-17369.9, -1642.5]]);
const LIB = L([[-17512.1, -1591.4], [-17508, -1591.2], [-17508.1, -1588.1], [-17504.8, -1588], [-17504.8, -1589.3], [-17500.8, -1589.1], [-17500.9, -1586.3], [-17501.1, -1580.9], [-17478.6, -1580.2], [-17478.3, -1586.6], [-17478.1, -1592.9], [-17475.1, -1592.8], [-17473.7, -1632.2], [-17473.6, -1636.1], [-17472.2, -1677.2], [-17488.6, -1677.7], [-17504.3, -1678.3], [-17506.6, -1609.6], [-17511.5, -1609.8]]);
const T_BLD = L([[-17556.1, -1687.7], [-17549.2, -1687.4], [-17543, -1687.1], [-17539.6, -1687], [-17510.4, -1685.6], [-17507.4, -1685.4], [-17504.7, -1739.7], [-17538.5, -1741.3], [-17545, -1741.6], [-17550.9, -1741.9], [-17553.5, -1742]]);

const CONCRETE = 0xc8c0b0;
const CONCRETE_DARK = 0xa9a294;
const ROOF = 0x8d8d89;
const GLASS = 0x34424e;
const GLASS_LIGHT = 0x6f93a8;
const T_CLAD = 0xe2e4e3; // pale metal panels of the science building
const SOFFIT = 0x8a6a4a; // warm wood soffit under the cantilever
const ORANGE = 0xd9762b; // the college's orange on the sign band (plain colour)

const H = { a: 14.6, aPlant: 18.9, lib: 13.2, t: 30 };
// T Building north face (east end E, west end W, world) and the cantilever over the entrance
const TE = [-17504.7 - OX, -1739.7 - OZ];
const TW = [-17553.5 - OX, -1742 - OZ];
const CANT = { out: 9, in: 0.6, endE: 2.5, endW: 2.5, y0: 9.5 }; // m out from the face, m into it, inset at ends
const SIGN = { x: -17440 - OX, z: -1749.5 - OZ, bearing: 0, len: 14 };

function frame() {
  const dx = TW[0] - TE[0];
  const dz = TW[1] - TE[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  // outward (north) normal of the face
  const nx = -uz;
  const nz = ux;
  return { len, ux, uz, nx, nz };
}

function cantPoly() {
  const f = frame();
  const P = (s, o) => [TE[0] + f.ux * s + f.nx * o, TE[1] + f.uz * s + f.nz * o];
  return [P(CANT.endE, -CANT.in), P(f.len - CANT.endW, -CANT.in), P(f.len - CANT.endW, CANT.out), P(CANT.endE, CANT.out)];
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const S = (r) => simplify(r, detailed ? 0.5 : 4);

  // ---- A Building -----------------------------------------------------------------------------------------
  const aSpan = polySpan(g, A_BLD);
  const aTop = aSpan.mid + H.a;
  if (detailed) {
    block(b, g, S(A_BLD), aTop, { wall: CONCRETE, roof: ROOF, glass: GLASS, style: 'punched', bay: 3.0, rows: 3, seed: 1 });
  } else b.prism(S(A_BLD), aSpan.lo - 3, aTop, CONCRETE, { top: ROOF });
  // rooftop plant room
  b.box(-17318 - OX, aTop, -1650 - OZ, 30, aSpan.mid + H.aPlant - aTop, 22, CONCRETE_DARK, { top: 0x7e7e7a });

  // ---- Library: glass with concrete ends, ventilation chimneys ------------------------------------------
  const lSpan = polySpan(g, LIB);
  const lTop = lSpan.mid + H.lib;
  if (detailed) {
    block(b, g, S(LIB), lTop, { wall: 0xd9d6cf, roof: 0xb8b6b0, glass: GLASS_LIGHT, style: 'curtain', bay: 2.4, rows: 3, lit: 0.6, seed: 20 });
  } else b.prism(S(LIB), lSpan.lo - 3, lTop, 0xd9d6cf, { top: 0xb8b6b0 });
  const nCh = detailed ? 6 : 3;
  for (let i = 0; i < nCh; i++) {
    const z = -1598 - OZ + (i * 74) / (nCh - 1);
    const x = -17490.5 - OX + (i * 1.5) / (nCh - 1); // the library edge leans 1.5 m over its length
    b.box(x, lTop, z, 3.2, 6.5, 1.4, CONCRETE, { top: 0x6a6c6e });
    if (detailed) b.box(x, lTop + 5.2, z, 3.6, 0.5, 1.8, 0x44494e, { bottom: true }); // vent cap
  }

  // ---- T Building with the cantilever --------------------------------------------------------------------
  const tSpan = polySpan(g, T_BLD);
  const tTop = tSpan.mid + H.t;
  if (detailed) {
    // the north face (under / behind the cantilever) gets its own glazing below
    const onNorth = (p) => Math.abs((p[0] - TE[0]) * (TW[1] - TE[1]) - (p[1] - TE[1]) * (TW[0] - TE[0])) / Math.hypot(TW[0] - TE[0], TW[1] - TE[1]) < 0.3;
    block(b, g, S(T_BLD), tTop, { wall: T_CLAD, roof: ROOF, glass: GLASS, style: 'ribbon', bay: 3.2, rows: 6, lit: 0.55, seed: 40, skip: (a, c) => onNorth(a) && onNorth(c) });
  } else b.prism(S(T_BLD), tSpan.lo - 3, tTop, T_CLAD, { top: ROOF });
  const cp = cantPoly();
  const gFace = faceGround(g, TE, TW, 1.0);
  const cy0 = gFace + CANT.y0;
  b.prism(cp, cy0, tTop + 0.5, T_CLAD, { top: 0x9a9a96, bottom: SOFFIT });
  if (detailed) {
    // full curtain glass on the cantilever's north face (towards 49th) and its two ends
    const [p0, p1, p2, p3] = cp;
    b.windowWall(p3, p2, cy0 + 0.6, tTop - 0.4, GLASS_LIGHT, { style: 'curtain', cols: 14, rows: 5, lit: 0.7, seed: 50 });
    b.windowWall(p2, p1, cy0 + 0.6, tTop - 0.4, GLASS_LIGHT, { style: 'curtain', cols: 3, rows: 5, lit: 0.7, seed: 51 });
    b.windowWall(p0, p3, cy0 + 0.6, tTop - 0.4, GLASS_LIGHT, { style: 'curtain', cols: 3, rows: 5, lit: 0.7, seed: 52 });
    // lights in the soffit over the entrance plaza
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const x = p3[0] + (p2[0] - p3[0]) * t + (p0[0] - p3[0]) * 0.4;
      const z = p3[1] + (p2[1] - p3[1]) * t + (p0[1] - p3[1]) * 0.4;
      b.light(x, cy0 - 0.4, z, COL.lamp, 3.4);
    }
    // entrance plaza paving under the cantilever (stays 3 m south of the 49th Ave sidewalk)
    const f = frame();
    const P = (s, o) => [TE[0] + f.ux * s + f.nx * o, TE[1] + f.uz * s + f.nz * o];
    pave(b, ctx, [P(1, 0.15), P(f.len - 1, 0.15), P(f.len - 1, 10.5), P(1, 10.5)], COL.paving, { skirt: 0x9e998f });
    // glazed lobby wall at grade under the cantilever
    b.windowWall(P(4, 0), P(f.len - 4, 0), gFace + 0.4, cy0 - 0.8, GLASS_LIGHT, { style: 'curtain', cols: 10, rows: 2, lit: 0.9, seed: 53 });
  }

  // ---- sign wall, flags, lamps ------------------------------------------------------------------------------
  if (detailed) {
    signWall(b, g, SIGN.x, SIGN.z, SIGN.bearing, [
      { text: 'LANGARA', height: 1.5, gap: 0.45 },
      { text: 'COLLEGE', height: 0.5 },
    ], { len: SIGN.len, h: 3.1, t: 0.8, wall: 0x3b3f44, cap: ORANGE, band: ORANGE, plinth: 0x9a958c, back: [{ text: 'LANGARA', height: 1.5 }] });
    const flagC = [ORANGE, 0xf2f2ee, 0xc8352e];
    [[-17428, -1739], [-17424, -1739], [-17420, -1739]].forEach(([x, z], i) => flagpole(b, g, x - OX, z - OZ, 10, flagC[i], 90));
    for (const [x, z] of [[-17470, -1748], [-17395, -1746], [-17500, -1751]]) lamp(b, g, x - OX, z - OZ);
  } else {
    b.box(SIGN.x, g(SIGN.x, SIGN.z) - 0.6, SIGN.z, SIGN.len, 3.6, 0.9, 0x3b3f44);
  }

  b.bakeAO({ ground: aSpan.mid, height: 7, base: 0.8 });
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
  return String(Math.round(groundFn(ctx)(0, 0) * 4));
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const out = [];
  for (const [poly, h] of [[A_BLD, H.a], [LIB, H.lib], [T_BLD, H.t]]) {
    const s = polySpan(g, poly);
    out.push(...polyCollider(simplify(poly, 0.5), s.lo - 3, s.mid + h));
  }
  const s = SIGN;
  const y = g(s.x, s.z);
  out.push(...polyCollider([[s.x - s.len / 2 - 0.3, s.z - 0.6], [s.x + s.len / 2 + 0.3, s.z - 0.6], [s.x + s.len / 2 + 0.3, s.z + 0.6], [s.x - s.len / 2 - 0.3, s.z + 0.6]], y - 2, y + 3));
  return out;
}

export const beacon = { x: -40, y: 36, z: -30 };
