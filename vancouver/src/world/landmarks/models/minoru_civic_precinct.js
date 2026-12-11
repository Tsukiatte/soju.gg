// Minoru civic precinct, Richmond (Minoru Park, north of Granville Avenue between Minoru Boulevard and the
// Minoru track): two buildings grouped in one entry.
// * Minoru Centre for Active Living (2019; aquatic centre, older adults' centre, fitness): glass walls under a
//   big swooping roof whose timber soffit carries on past the walls as deep overhangs; the roof rises over the
//   pool hall, dips over the older adults' wing and lifts again over the Granville entrance. Massing traced on the
//   OSM outline "Minoru Centre for Active Living" (= generic 6_18:0:257, LiDAR older than the building: 2.7 m),
//   split into rectangles; roof heights 9 - 14 m (from memory, no LiDAR of the new building).
// * Richmond Library and Cultural Centre (7700 Minoru Gate): a two-storey pale block (generic 6_18:0:111,
//   LiDAR 13.4 m) with a taller glazed spine (6_18:0:112, 16 m) and the round glazed entrance on the Minoru Gate
//   side (the arc of :111). The west face is pulled 2 m east, off the Minoru Gate lane (centre x = -19802).
// World axes, origin = (-19940, 5130). Roads: Minoru Gate lane x = -19802 and z = 5147.4 (w 6), Granville Ave
// north carriageway z = 5249 (kerb ~5245); everything stays 3 m or more off them.
// Signs (plain block letters): MINORU CENTRE FOR ACTIVE LIVING on the white fascia over the Granville entrance
// and on a monument by Granville; RICHMOND PUBLIC LIBRARY / CULTURAL CENTRE over the library entrance.
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, rectSpan, polySpan, pave, pool, tree, lamp, bench, planter, monument } from './_cca_civic.js';

export const id = 'minoru_civic_precinct';

const X0 = -19940;
const Z0 = 5130;
const L = ([x, z]) => [x - X0, z - Z0];

const GLASS = 0x5f7a86;
const GLASS_2 = 0x6e8a97;
const WHITE = 0xeceeec;
const WOOD = 0xb07a45;
const WOOD_DARK = 0x8a5a32;
const ROOF = 0xa7aeaa;
const PANEL = 0xdedad2;
const LIB = 0xd8d0bf;
const LIB_2 = 0xc2b9a6;
const LIB_ROOF = 0x9a978f;

// ---- Minoru Centre for Active Living (rectangles, world -> local) --------------------------------------
const R = (x0, x1, z0, z1) => { const a = L([x0, z0]); const c = L([x1, z1]); return { x0: a[0], x1: c[0], z0: a[1], z1: c[1] }; };
// the middle hall's roof sits 0.45 m lower so the overlapping overhangs never share a plane
const MC_HALLS = [R(-20122, -20067, 5083, 5146), { ...R(-20121, -20047, 5146, 5182), dy: -0.45 }, R(-20101, -20058, 5182, 5213)];
const MC_LOW = [R(-20137, -20122, 5099, 5146), R(-20080, -20049, 5106, 5146)]; // flat-roofed side wings
const OVER = 3.0; // roof overhang
const SOFFIT = 0.8; // roof slab depth
/** swooping roof: height above the floor datum along z (local) */
const roofH = (z) => 12.2 + 3.4 * Math.sin((Math.PI * (z + Z0 - 5070)) / 75);

// ---- library (world -> local) ------------------------------------------------------------------------------
const LIBP = [[-19798, 5059.5], [-19745, 5059.5], [-19745, 5072], [-19737.5, 5072], [-19737.5, 5079], [-19735.6, 5079], [-19736, 5121.2], [-19798, 5121.2]].map(L);
const LIB_H = 11.8;
const SPINE = R(-19761.6, -19749.4, 5081, 5115.4);
const SPINE_H = 15.6;
const ROT = { ...(([x, z]) => ({ x, z }))(L([-19749.5, 5121.4])), r: 7.2, h: 9.4 };
const rect = ({ x0, x1, z0, z1 }) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** wave roof over a hall rectangle (local, overhang added): top metal, timber underside, white fascia */
function waveRoof(b, y0, h, detailed) {
  y0 += h.dy || 0;
  const x0 = h.x0 - OVER;
  const x1 = h.x1 + OVER;
  const z0 = h.z0 - OVER;
  const z1 = h.z1 + OVER;
  const n = Math.max(2, Math.ceil((z1 - z0) / (detailed ? 5 : 12)));
  const P = (x, z, d) => [x, y0 + roofH(z) - d, z];
  for (let i = 0; i < n; i++) {
    const za = z0 + ((z1 - z0) * i) / n;
    const zb = z0 + ((z1 - z0) * (i + 1)) / n;
    b.quad(P(x0, za, 0), P(x1, za, 0), P(x1, zb, 0), P(x0, zb, 0), ROOF, { out: [0, 1, 0] });
    if (detailed) b.quad(P(x0, za, SOFFIT), P(x0, zb, SOFFIT), P(x1, zb, SOFFIT), P(x1, za, SOFFIT), WOOD, { out: [0, -1, 0] });
    if (!detailed) continue;
    b.quad(P(x1, za, SOFFIT), P(x1, zb, SOFFIT), P(x1, zb, 0), P(x1, za, 0), WHITE, { out: [1, 0, 0] });
    b.quad(P(x0, zb, SOFFIT), P(x0, za, SOFFIT), P(x0, za, 0), P(x0, zb, 0), WHITE, { out: [-1, 0, 0] });
  }
  b.quad(P(x1, z0, SOFFIT), P(x0, z0, SOFFIT), P(x0, z0, 0), P(x1, z0, 0), WHITE, { out: [0, 0, -1] });
  b.quad(P(x0, z1, SOFFIT), P(x1, z1, SOFFIT), P(x1, z1, 0), P(x0, z1, 0), WHITE, { out: [0, 0, 1] });
}

/** glazed hall under the wave roof: solid base box to `wall`, then clerestory glass panels whose tops follow the
 * roof (trapezoids on the east / west faces), windows drawn on the lower part */
/** true when the face a -> c lies against another hall or wing (sampled 1 m outside its middle) */
function covered(a, c) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const x = (a[0] + c[0]) / 2 - ((c[1] - a[1]) / len) * 1.0;
  const z = (a[1] + c[1]) / 2 + ((c[0] - a[0]) / len) * 1.0;
  return [...MC_HALLS, ...MC_LOW].some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
}

function hall(b, g, y0, foot, h, detailed, seed) {
  const wall = y0 + 7.6;
  const dy = h.dy || 0;
  b.box((h.x0 + h.x1) / 2, foot, (h.z0 + h.z1) / 2, h.x1 - h.x0, wall - foot, h.z1 - h.z0, PANEL, { top: ROOF });
  const top = (z) => y0 + dy + roofH(z) - SOFFIT + 0.3; // panels run 0.3 m up into the roof slab
  const n = Math.max(2, Math.ceil((h.z1 - h.z0) / (detailed ? 8 : 18)));
  for (let i = 0; i < n; i++) {
    const za = h.z0 + ((h.z1 - h.z0) * i) / n;
    const zb = h.z0 + ((h.z1 - h.z0) * (i + 1)) / n;
    b.quad([h.x1, wall, zb], [h.x1, wall, za], [h.x1, top(za), za], [h.x1, top(zb), zb], GLASS_2, { out: [1, 0, 0], emissive: [0.32, 0.27, 0.18] });
    b.quad([h.x0, wall, za], [h.x0, wall, zb], [h.x0, top(zb), zb], [h.x0, top(za), za], GLASS_2, { out: [-1, 0, 0], emissive: [0.32, 0.27, 0.18] });
  }
  b.quad([h.x0, wall, h.z0], [h.x1, wall, h.z0], [h.x1, top(h.z0), h.z0], [h.x0, top(h.z0), h.z0], GLASS_2, { out: [0, 0, -1], emissive: [0.32, 0.27, 0.18] });
  b.quad([h.x1, wall, h.z1], [h.x0, wall, h.z1], [h.x0, top(h.z1), h.z1], [h.x1, top(h.z1), h.z1], GLASS_2, { out: [0, 0, 1], emissive: [0.32, 0.27, 0.18] });
  if (!detailed) return;
  const faces = [[[h.x1, h.z0], [h.x0, h.z0]], [[h.x1, h.z1], [h.x1, h.z0]], [[h.x0, h.z1], [h.x1, h.z1]], [[h.x0, h.z0], [h.x0, h.z1]]];
  faces.forEach(([a, c], k) => {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    let hi = -Infinity;
    for (let s = 0; s <= 6; s++) hi = Math.max(hi, g(a[0] + ((c[0] - a[0]) * s) / 6 + nx * 0.6, a[1] + ((c[1] - a[1]) * s) / 6 + nz * 0.6));
    if (covered(a, c)) return; // face hidden inside a neighbouring hall
    if (wall - 0.6 - (hi + 0.4) > 1.5) b.windowWall(a, c, hi + 0.4, wall - 0.6, GLASS, { style: 'curtain', cols: Math.round(len / 3), rows: 2, lit: 0.75, seed: seed + k });
  });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);

  // ---- Minoru Centre for Active Living -------------------------------------------------------------------
  const all = [...MC_HALLS, ...MC_LOW];
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of all) {
    const s = rectSpan(g, h.x0, h.x1, h.z0, h.z1);
    lo = Math.min(lo, s.lo);
    hi = Math.max(hi, s.hi);
  }
  const my0 = rectSpan(g, MC_HALLS[0].x0, MC_HALLS[1].x1, MC_HALLS[0].z0, MC_HALLS[1].z1).mid;
  const mfoot = lo - 3;
  MC_HALLS.forEach((h, i) => {
    hall(b, g, my0, mfoot, h, detailed, 10 * i);
    waveRoof(b, my0, h, detailed);
  });
  for (const h of MC_LOW) {
    const yt = my0 + 6.2;
    b.box((h.x0 + h.x1) / 2, mfoot, (h.z0 + h.z1) / 2, h.x1 - h.x0, yt - 0.3 - mfoot, h.z1 - h.z0, PANEL, { top: false });
    b.box((h.x0 + h.x1) / 2, yt - 0.9, (h.z0 + h.z1) / 2, h.x1 - h.x0 + 2.4, 0.9, h.z1 - h.z0 + 2.4, WHITE, { bottom: WOOD, top: ROOF }); // roof slab, timber soffit
    if (detailed) {
      const P = rect(h);
      P.forEach((a, k) => {
        const c = P[(k + 1) % 4];
        if (!covered(c, a)) b.windowWall(c, a, hi + 0.4, yt - 1.4, GLASS, { style: 'curtain', cols: Math.max(1, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 3)), rows: 1, lit: 0.7, seed: 40 + k });
      });
    }
  }
  if (detailed) {
    // Granville entrance: white fascia band under the roof edge of the south hall with the name
    const S = MC_HALLS[2];
    const fy = my0 + 4.6;
    b.box((S.x0 + S.x1) / 2, fy, S.z1 + 0.25, S.x1 - S.x0 - 4, 1.6, 0.5, WHITE);
    addText(b, 'MINORU CENTRE FOR ACTIVE LIVING', { x: (S.x0 + S.x1) / 2, y: fy + 0.8, z: S.z1 + 0.5, facing: 180, valign: 'middle', height: 0.8, color: 0x3c4a52, glow: [0.85, 0.8, 0.7], maxWidth: S.x1 - S.x0 - 6 });
    // entrance plaza toward Granville: paving, trees, lamps, benches, monument sign
    const PZ = [[S.x0 - 8, S.z1 + 3.2], [S.x1 + 8, S.z1 + 3.2], [S.x1 + 8, S.z1 + 23], [S.x0 - 8, S.z1 + 23]];
    pave(b, ctx, PZ, CIVIC.paving);
    for (const x of [S.x0 - 4, S.x1 + 4]) tree(b, x, g(x, S.z1 + 17) + 0.2, S.z1 + 17, 7.5);
    for (const x of [S.x0 + 2, S.x1 - 2]) lamp(b, x, g(x, S.z1 + 9) + 0.2, S.z1 + 9);
    for (const x of [S.x0 + 14, S.x1 - 14]) bench(b, x, g(x, S.z1 + 12) + 0.2, S.z1 + 12);
    monument(b, g, (S.x0 + S.x1) / 2, S.z1 + 20, 180, 'MINORU CENTRE\nFOR ACTIVE LIVING', { len: 8.5, h: 2.0, height: 0.5 });
    for (const h of MC_HALLS) b.light((h.x0 + h.x1) / 2, my0 + 6.5, h.z1 + 1.5, CIVIC.lamp, 3);
  }

  // ---- Richmond Library and Cultural Centre --------------------------------------------------------------
  const ls = polySpan(g, LIBP);
  const ly0 = ls.mid;
  const lfoot = ls.lo - 3;
  b.prism(LIBP, lfoot, ly0 + LIB_H, LIB, { top: LIB_ROOF });
  b.prism(rect(SPINE), ly0 + LIB_H - 0.4, ly0 + SPINE_H, GLASS_2, { top: WHITE });
  b.cylinder(ROT.x, lfoot, ROT.z, ROT.r, ROT.r, ly0 + ROT.h - lfoot, GLASS_2, { n: detailed ? 12 : 6, smooth: false, top: false });
  b.cylinder(ROT.x, ly0 + ROT.h, ROT.z, ROT.r + 1.2, ROT.r + 1.2, 0.6, WHITE, { n: detailed ? 12 : 6, bottom: LIB_2, top: LIB_ROOF });
  if (detailed) {
    // two storeys of window bands under a stone parapet band
    const ring = [...LIBP];
    b.windowRing(ring, ls.hi + 0.45, ly0 + 4.6, GLASS, { style: 'ribbon', bay: 3.2, rows: 1, lit: 0.75, seed: 50, minLen: 6 });
    b.windowRing(ring, ly0 + 5.6, ly0 + LIB_H - 1.8, GLASS, { style: 'ribbon', bay: 3.2, rows: 1, lit: 0.7, seed: 51, minLen: 6 });
    b.strip([...ring, ring[0]].map(([x, z]) => [x, ly0 + LIB_H - 1.5, z]), -0.3, 0.3, 0, 1.9, LIB_2, { faces: 'tlr' });
    b.windowRing(rect(SPINE), ly0 + LIB_H + 0.2, ly0 + SPINE_H - 0.6, GLASS_2, { style: 'curtain', bay: 2.6, rows: 1, lit: 0.8, seed: 52 });
    // rotunda glazing (12 facets, 6 cm proud) and a lantern glow
    const rring = Array.from({ length: 12 }, (_, i) => [ROT.x + Math.cos((i / 12) * Math.PI * 2) * ROT.r, ROT.z + Math.sin((i / 12) * Math.PI * 2) * ROT.r]);
    b.windowRing(rring, ls.hi + 0.45, ly0 + ROT.h - 0.6, GLASS_2, { style: 'curtain', bay: 1.9, rows: 2, lit: 0.85, seed: 53 });
    // names on the stone parapet band of the south face (band front 30 cm proud), facing Minoru Gate
    const zS = LIBP[6][1] + 0.3;
    addText(b, 'RICHMOND PUBLIC LIBRARY', { x: LIBP[7][0] + 18, y: ly0 + LIB_H - 0.55, z: zS, facing: 180, valign: 'middle', height: 0.85, color: 0x3a4248, glow: [0.85, 0.8, 0.7], maxWidth: 26 });
    addText(b, 'CULTURAL CENTRE', { x: ROT.x + 4, y: ly0 + LIB_H - 0.55, z: zS, facing: 180, valign: 'middle', height: 0.85, color: 0x3a4248, glow: [0.85, 0.8, 0.7], maxWidth: 12 });
    // forecourt on Minoru Gate: paving, a round fountain pool, planters, trees, lamps
    const FC = [[LIBP[7][0] + 2, ROT.z + 0.5], [LIBP[6][0] - 1, ROT.z + 0.5], [LIBP[6][0] - 1, 11.2], [LIBP[7][0] + 2, 11.2]];
    pave(b, ctx, FC, CIVIC.paving2);
    pool(b, g, LIBP[7][0] + 12, LIBP[7][0] + 26, ROT.z + 3, ROT.z + 9.5, { rimW: 0.5, rimH: 0.45 });
    for (const x of [LIBP[7][0] + 6, LIBP[7][0] + 32, ROT.x + 12]) tree(b, x, g(x, ROT.z + 7) + 0.2, ROT.z + 7, 7);
    for (const x of [LIBP[7][0] + 29]) lamp(b, x, g(x, ROT.z + 4) + 0.2, ROT.z + 4);
    planter(b, g, ROT.x - 12, ROT.z + 6.5, 5, 2.2);
    b.light(ROT.x, ly0 + 3, ROT.z + ROT.r + 1, CIVIC.lamp, 4);
  }

  b.bakeAO({ ground: Math.min(my0, ly0), height: 8, base: 0.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 750, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-150, 0), g(170, -30), g(-130, 90)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const out = [];
  for (const h of [...MC_HALLS, ...MC_LOW]) {
    const s = rectSpan(g, h.x0, h.x1, h.z0, h.z1);
    out.push(...polyCollider(rect(h), s.lo - 3, s.hi + 5));
  }
  const ls = polySpan(g, LIBP);
  out.push(...polyCollider(LIBP, ls.lo - 3, ls.hi + 5));
  out.push(...circleCollider(ROT.x, ROT.z, ROT.r, ls.lo - 3, ls.hi + 5));
  return out;
}

export const beacon = { x: -140, y: 22, z: 20 };
