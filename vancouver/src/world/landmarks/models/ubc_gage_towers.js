// Walter Gage Residence, UBC (1972, by the north bus loop off Student Union Blvd): three 17-storey concrete towers
// on a common two-storey base (the Gage commons block), plus Brock Commons Tallwood House (2017), the 18-storey
// mass-timber residence 100 m west on Walter Gage Road.
// Built on the generic LiDAR outlines it replaces: towers = towers:26:12 / :13 / :15 (LiDAR 50.6 - 52.2 m, the
// stepped near-square plans pasted as they are), base = major 2_12:0:83 (7.7 m), Tallwood = towers:26:5 (53 m;
// its south side moved 0.8 m in, off the service drive 103224 that runs 2.9 m from the generic line).
// Look: pale precast concrete with dark ribbon windows on every face, a plant room on each roof; Tallwood in warm
// brown wood-look panels with punched windows and a dark top.
// Sign: WALTER GAGE / RESIDENCE in white block letters on the base's north-west face (bearing 332), facing
// Walter Gage Road between the north-west tower and the base's east corner.
// From memory / unsure: facade colours and the window pattern, the sign (invented), Tallwood's cladding tone.
// World axes (+x east, +z south). Origin = base centroid (-27676.4, -6621.4).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';

export const id = 'ubc_gage_towers';

const OX = -27676.4;
const OZ = -6621.4;
const L = (p) => [+(p[0] - OX).toFixed(2), +(p[1] - OZ).toFixed(2)];
const Ls = (a) => a.map(L);

const T12 = Ls([[-27703.9, -6663.8], [-27709.4, -6660.9], [-27707, -6660.4], [-27705.3, -6657.3], [-27704.6, -6657.7], [-27701.6, -6652.1], [-27699.7, -6653.1], [-27697.4, -6648.8], [-27699.8, -6647.6], [-27696.9, -6642.2], [-27698.6, -6641.3], [-27695.6, -6635.7], [-27695.2, -6638.1], [-27692.2, -6639.7], [-27692.6, -6640.6], [-27687.1, -6643.6], [-27688.2, -6645.7], [-27683.9, -6648], [-27682.7, -6645.9], [-27677.3, -6648.8], [-27676.6, -6647.4], [-27671.1, -6650.4], [-27673.5, -6650.9], [-27675.2, -6654], [-27675.9, -6653.6], [-27678.9, -6659.2], [-27680.7, -6658.2], [-27683.1, -6662.5], [-27680.7, -6663.7], [-27683.6, -6669.1], [-27682, -6670], [-27685, -6675.5], [-27685.4, -6673.2], [-27688.4, -6671.6], [-27687.9, -6670.7], [-27693.4, -6667.7], [-27692.3, -6665.6], [-27696.6, -6663.3], [-27697.7, -6665.4], [-27703.2, -6662.4]]);
const T13 = Ls([[-27682.3, -6592.3], [-27687.7, -6589.4], [-27685.3, -6588.9], [-27683.7, -6585.9], [-27683, -6586.2], [-27679.9, -6580.6], [-27678.1, -6581.6], [-27675.8, -6577.3], [-27678.1, -6576.1], [-27675.2, -6570.7], [-27676.9, -6569.8], [-27673.9, -6564.3], [-27673.6, -6566.6], [-27670.5, -6568.2], [-27671, -6569.1], [-27665.4, -6572.1], [-27666.6, -6574.2], [-27662.2, -6576.5], [-27661.1, -6574.4], [-27655.7, -6577.3], [-27654.9, -6575.9], [-27649.4, -6578.9], [-27651.9, -6579.5], [-27653.5, -6582.6], [-27654.2, -6582.1], [-27657.2, -6587.7], [-27659.1, -6586.7], [-27661.4, -6591.1], [-27659.1, -6592.3], [-27662, -6597.6], [-27660.4, -6598.5], [-27663.4, -6604.1], [-27663.7, -6601.7], [-27666.7, -6600.1], [-27666.2, -6599.2], [-27671.8, -6596.2], [-27670.7, -6594.1], [-27675, -6591.8], [-27676.1, -6593.9], [-27681.6, -6590.9]]);
const T15 = Ls([[-27641.4, -6640.6], [-27646.9, -6637.7], [-27644.4, -6637.2], [-27642.8, -6634.1], [-27642.1, -6634.5], [-27639.1, -6628.9], [-27637.2, -6629.9], [-27634.9, -6625.6], [-27637.2, -6624.4], [-27634.4, -6619.1], [-27636.1, -6618.1], [-27633.1, -6612.6], [-27632.6, -6614.9], [-27629.6, -6616.5], [-27630.1, -6617.4], [-27624.6, -6620.4], [-27625.7, -6622.4], [-27621.4, -6624.8], [-27620.2, -6622.7], [-27614.8, -6625.6], [-27614.1, -6624.2], [-27608.6, -6627.2], [-27611, -6627.7], [-27612.6, -6630.8], [-27613.3, -6630.4], [-27616.4, -6636.1], [-27618.2, -6635.1], [-27620.6, -6639.3], [-27618.2, -6640.6], [-27621.1, -6645.9], [-27619.4, -6646.8], [-27622.5, -6652.3], [-27622.9, -6650], [-27625.9, -6648.4], [-27625.4, -6647.5], [-27630.9, -6644.5], [-27629.7, -6642.4], [-27634.1, -6640.1], [-27635.2, -6642.2], [-27640.7, -6639.2]]);
const TOWERS = [[T12, 52.0, 1], [T13, 52.0, 2], [T15, 50.6, 3]];
const BASE = Ls([[-27655.8, -6651.8], [-27711.7, -6622.1], [-27705.6, -6610.8], [-27709.6, -6608.7], [-27703.4, -6597.2], [-27699.4, -6599.3], [-27695.4, -6591.9], [-27639.6, -6621.6]]);
// Tallwood House: south side 0.8 m in from the generic line
const TW = (() => {
  const P = [[-27757.6, -6623.4], [-27765.7, -6638.8], [-27819.4, -6609.9], [-27811.1, -6594.7]];
  const d = [-27811.1 - -27757.6, -6594.7 - -6623.4];
  const l = Math.hypot(d[0], d[1]);
  const n = [-d[1] / l, d[0] / l]; // perpendicular; pick the one pointing into the slab (north)
  const s = n[1] < 0 ? 0.8 : -0.8;
  return Ls([[P[0][0] + n[0] * s, P[0][1] + n[1] * s], P[1], P[2], [P[3][0] + n[0] * s, P[3][1] + n[1] * s]]);
})();
const TW_H = 53.0;
const BASE_H = 7.7;

const CONC = 0xd3d0c8;
const CONC_DK = 0xaaa79f;
const ROOFC = 0x8e9294;
const GLASS = 0x37424c;
const WOOD = 0x8b6c50;
const WOOD_DK = 0x4a3a2e;
const WHITE = 0xf3f1ea;
const GLOW = [0.9, 0.9, 0.85];
const LAMP = [1.0, 0.9, 0.72];

function gRange(ctx, poly) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const h = ctx.heightAt(p[0], p[1]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return [lo, hi];
}

function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    z += p[1] / poly.length;
  }
  return [x, z];
}

/** far LOD outline of a stepped tower: its bounding square in the tower's own grid */
function hull(poly) {
  const u = [0.882, -0.471]; // grid of the campus here (edges run at bearings ~62 / 152)
  const v = [0.471, 0.882];
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (const p of poly) {
    const a = p[0] * u[0] + p[1] * u[1];
    const c = p[0] * v[0] + p[1] * v[1];
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, c);
    b1 = Math.max(b1, c);
  }
  const P = (a, c) => [u[0] * a + v[0] * c, u[1] * a + v[1] * c];
  const k = 0.18 * (a1 - a0); // cut the corners like the real stepped plan
  return [P(a0 + k, b0), P(a1 - k, b0), P(a1, b0 + k), P(a1, b1 - k), P(a1 - k, b1), P(a0 + k, b1), P(a0, b1 - k), P(a0, b0 + k)];
}

function construct(ctx, detailed) {
  const b = new Builder();
  const [bLo, bHi] = gRange(ctx, BASE);
  b.prism(BASE, bLo - 2.5, BASE_H, CONC_DK, { top: ROOFC });
  if (detailed) b.windowRing(BASE, bHi + 0.6, BASE_H - 0.9, GLASS, { style: 'curtain', bay: 3, minLen: 4, lit: 0.6, seed: 5, rows: 2 });
  for (const [poly, h, seed] of TOWERS) {
    const P = detailed ? poly : hull(poly);
    const [lo, hi] = gRange(ctx, P);
    b.prism(P, lo - 2.5, h, CONC, { top: ROOFC });
    const c = centroid(poly);
    if (detailed) {
      b.windowRing(poly, Math.max(hi, BASE_H) + 0.8, h - 1.6, CONC, { style: 'ribbon', bay: 3.0, minLen: 2.6, lit: 0.45, seed: seed * 10, rows: 15 });
      b.box(c[0], h - 0.4, c[1], 10, 3.6, 10, CONC_DK, { top: ROOFC, rotY: Math.atan2(0.471, 0.882) });
      b.light(c[0], h + 3.6, c[1], [1, 0.25, 0.2], 2.2, { kind: 'blink', period: 2.2, phase: seed });
    }
  }
  // Tallwood House
  const [tLo, tHi] = gRange(ctx, TW);
  b.prism(TW, tLo - 2.5, TW_H - 1.5, WOOD, { top: false });
  b.prism(TW, TW_H - 1.5, TW_H, WOOD_DK, { top: ROOFC });
  if (detailed) {
    b.windowRing(TW, tHi + 1.0, TW_H - 2.2, WOOD, { style: 'punched', bay: 2.8, minLen: 4, lit: 0.5, seed: 40, rows: 17 });
    // name on the base, north-west face, east of the north-west tower (a = east corner, seen from outside)
    addTextOnWall(b, 'WALTER GAGE\nRESIDENCE', L([-27655.8, -6651.8]), L([-27711.7, -6622.1]), { y: 4.6, height: 0.85, color: WHITE, glow: GLOW, along: -25.1, margin: 0.4, proud: 0.1, depth: 0.08 });
    for (const p of [[-27662, -6649.5], [-27668, -6646.3]]) {
      const q = L(p);
      b.light(q[0] - 0.9, ctx.heightAt(q[0], q[1]) + 3.2, q[1] - 1.6, LAMP, 3);
    }
  }
  b.bakeAO({ ground: bHi - 2, height: 8, base: 0.75 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 800,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const out = [];
  for (const p of [BASE, T12, T13, T15, TW]) {
    const [lo] = gRange(ctx, p);
    out.push(...polyCollider(p, lo - 2.5, lo + 6));
  }
  return out;
}

export function signature(ctx) {
  return String(Math.round(gRange(ctx, BASE)[0]));
}

export const beacon = { x: 0, y: 60, z: 0 };
