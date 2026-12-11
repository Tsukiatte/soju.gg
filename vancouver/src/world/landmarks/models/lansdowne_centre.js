// Lansdowne Centre (Richmond): the long single-storey mall in a sea of parking between No. 3 Road and
// Kwantlen Street, Alderbridge Way to Lansdowne Road, beside Lansdowne station. Model in world axes (no `yaw`).
// Like park_royal / richmond_centre this DRESSES the generic LiDAR building (major:6_17:0:216, h 7.3 m,
// 57,300 m2, with its two round rotundas major:6_17:0:217 / 218): a service ring road hugs the walls 1.4 - 6 m
// out on every side, so the pieces here stay shallow: glazed vestibules with canopies on the two west
// entrances (towards No. 3 Road), LANSDOWNE CENTRE in plain block letters on the west and north (Alderbridge
// Way) walls, anchor words (generic: MARKET, DEPARTMENT STORE, FOOD COURT), blue P signs, rooftop plant,
// a skylight ridge, and a double-sided LANSDOWNE CENTRE pylon at the lot corner on Alderbridge Way.
import { Builder, boxCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { MALL_SIGN, entrance, pSign, pylon, roofUnits, genericRoof, groundSpan } from './_mlb_mall.js';

export const id = 'lansdowne_centre';

const OX = -19130;
const OZ = 3830;
const L = (x, z) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)];

const C = { ...MALL_SIGN, band: 0x7a2a2a, glow: [1.0, 0.9, 0.72] };
const WALL_LETTER = 0x6e2424;
const SKY = 0x8fbccc;

const RING = [[-19260.9, 3727.1], [-19260.9, 3728.4], [-19264.4, 3728.4], [-19265.4, 3812], [-19262.2, 3812], [-19262.4, 3825.4],
  [-19232.3, 3825.6], [-19232.2, 3817.8], [-19213.1, 3817.9], [-19213.2, 3837.9], [-19262.2, 3837.3], [-19262.3, 3856], [-19265.7, 3856],
  [-19265.9, 3871.4], [-19277.7, 3871.3], [-19277.9, 3932.1], [-19279.8, 3932.1], [-19279.9, 3937.9], [-19274.7, 3937.9], [-19274.7, 3935],
  [-19264.9, 3935.1], [-19264.9, 3937.3], [-19192.7, 3938.1], [-19192.7, 3936.2], [-19186.6, 3936.3], [-19186.4, 3934.8], [-19192.6, 3928.8],
  [-19192.6, 3926.3], [-19178.2, 3913.8], [-19165.3, 3926.6], [-19158.7, 3926.7], [-19159, 3940.8], [-19143.1, 3940.9], [-19143.1, 3936.9],
  [-19126.4, 3937], [-19125.8, 3916.9], [-19116.2, 3916.9], [-19080.7, 3917.4], [-19080.9, 3941.6], [-18985.8, 3942.3], [-18985.1, 3876.8],
  [-18988.7, 3876.8], [-18988.4, 3846.4], [-19037.1, 3845.9], [-19036.9, 3820.4], [-19017.7, 3820.5], [-19017.7, 3822.9], [-18986.2, 3823.4],
  [-18985.7, 3783.2], [-18983.4, 3783.3], [-18983.2, 3770.8], [-18986.2, 3770.6], [-18985.7, 3721.3], [-19045.7, 3720.6], [-19045.7, 3722.3],
  [-19065.8, 3722.1], [-19065.9, 3731.9], [-19090.5, 3731.6], [-19090.4, 3718.3], [-19107.1, 3718.1], [-19107.1, 3722.1], [-19123.4, 3722],
  [-19123.6, 3741], [-19170.6, 3740.3], [-19169.9, 3718.4], [-19252.5, 3716.9], [-19252.6, 3720.3], [-19254.2, 3720.3], [-19254.2, 3719.4],
  [-19262.2, 3719], [-19261.8, 3727.1]].map(([x, z]) => L(x, z));

// walls, ends seen from outside with a on the left
const W1 = [L(-19264.4, 3728.4), L(-19265.4, 3812)]; // west, south of the entrance court (faces west)
const W2 = [L(-19277.7, 3871.3), L(-19277.9, 3932.1)]; // west, north end (faces west)
const N1 = [L(-19169.9, 3718.4), L(-19252.5, 3716.9)]; // Alderbridge Way side (faces north)
const S1 = [L(-19080.9, 3941.6), L(-18985.8, 3942.3)]; // Lansdowne Road side (faces south)
const E1 = [L(-18986.2, 3770.6), L(-18985.7, 3721.3)]; // east (faces east)

// pylon at the north-west corner of the lot beside Alderbridge Way (kerb 7.4 m from its planter, 48 m east of
// No. 3 Road): the first spot, 29 m east of No. 3 Road, stood behind the Canada Line guideway and its street trees
// and could not be seen from No. 3 Road in either direction
const PYLON = L(-19370, 3650);

const VEST = [
  [W1, { along: 0, w: 14, vw: 9, vd: 1.2, out: 1.6, clear: 4.6, text: 'LANSDOWNE CENTRE', cap: 0.7, bandH: 1.1 }],
  [W2, { along: 0, w: 14, vw: 9, vd: 1.2, out: 2.4, clear: 4.6, text: 'LANSDOWNE CENTRE', cap: 0.7, bandH: 1.1 }],
];

function construct(ctx, far) {
  const b = new Builder();
  const roof = genericRoof(ctx, RING, 7.3);
  for (const [w, o] of VEST) entrance(b, ctx, ...w, { ...o, colors: C, far });
  if (!far) {
    const lit = [0.97, 0.9, 0.82];
    const yWall = (a, c) => Math.min(groundSpan(ctx, a, c)[1] + 4.4, roof - 1.3);
    addTextOnWall(b, 'LANSDOWNE CENTRE', ...N1, { y: yWall(...N1), height: 1.7, depth: 0.12, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 4 });
    addTextOnWall(b, 'LANSDOWNE', ...W1, { y: yWall(...W1), height: 1.4, depth: 0.12, proud: 0.3, along: -28, color: WALL_LETTER, glow: lit, margin: 2 });
    addTextOnWall(b, 'FOOD COURT', ...W2, { y: yWall(...W2), height: 1.0, proud: 0.3, along: 20, color: WALL_LETTER, glow: lit, margin: 2 });
    addTextOnWall(b, 'DEPARTMENT STORE', ...S1, { y: yWall(...S1), height: 1.3, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 6 });
    addTextOnWall(b, 'MARKET', ...E1, { y: yWall(...E1), height: 1.5, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 4 });
    pSign(b, ctx, ...W1, 28, 4.6, C);
    pSign(b, ctx, ...N1, 30, 4.6, C);
    pSign(b, ctx, ...S1, -38, 4.6, C);
  }
  // pylon: front faces east (read by westbound drivers on Alderbridge Way), back faces west
  pylon(b, ctx, PYLON[0], PYLON[1], 90, 'LANSDOWNE\nCENTRE', { colors: C, far, w: 6.4, h: 11, cap: 0.75, panelH: 3.2 });
  roofUnits(b, RING, roof, [[-100, -60, 10, 8], [-40, -40, 9, 7], [30, -85, 12, 8], [100, -30, 9, 9], [80, 60, 10, 7],
    [-60, 70, 8, 8], [10, 75, 9, 6]], MALL_SIGN.plant, 0.6);
  if (!far) {
    b.ao = false;
    // skylight ridge along the east - west concourse, its base 0.6 m inside the roof
    b.box(-5, roof - 0.6, 0, 150, 2, 5, SKY, { taper: [1, 0.35], emissive: [0.85, 0.78, 0.6] });
    b.ao = true;
  }
  b.bakeAO({ ground: 0, height: 5, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 750, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const out = [];
  const tmp = new Builder();
  for (const [w, o] of VEST) {
    const [cx, cz, vw, vd, r] = entrance(tmp, ctx, ...w, { ...o, far: true });
    const y = ctx.heightAt(cx, cz);
    out.push(...boxCollider(cx, cz, vw, vd, y - 1, y + 3.5, -r));
  }
  const y = ctx.heightAt(PYLON[0], PYLON[1]);
  out.push(...boxCollider(PYLON[0], PYLON[1], 1.5, 7.2, y - 1, y + 11));
  return out;
}

export function signature(ctx) {
  return String(Math.round(genericRoof(ctx, RING, 7.3) * 2));
}

export const beacon = { x: 0, y: 20, z: 0 };
