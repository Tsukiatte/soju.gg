// Park Place (1984), 666 Burrard St: the 35-storey, 140 m office tower in copper-pink mirror glass
// with pink granite. About 700 triangles near, ~120 far.
// Massing from the generic parts it replaces: a seven-sided plan with two big 45-degree chamfered
// corners (south-west and north-east), and the north-west side stepping down in three 3 m notches
// (122 m, 106 m, 90 m), so the tower reads as a stack of staggered glass slices; a small mechanical
// penthouse set diagonally on the roof. Pink granite on the chamfers and notch returns and on the base,
// copper mirror glass on the main faces.
// Frame: yaw 45 deg (the downtown grid): -x north-west towards Burrard St, +z south-west to W Georgia.
import { Builder, polyCollider } from '../kit.js';

export const id = 'park_place';
export const yaw = Math.PI / 4;

const GLASS = 0x7e5040;
const GLASS_DARK = 0x7d4f42;
const GRANITE = 0x9d7266;
const GRANITE_DARK = 0x84594f;
const ROOF = 0x6e6361;
const MECH = 0x8e7f79;
const NIGHT = [0.95, 0.75, 0.55];

// the generic parts, in this frame (one outline; the NW strip steps back at three heights)
const T0 = [[-20.6, -18.6], [21.1, -19.1], [29.9, -10.3], [30.8, 5.1], [30.8, 22], [1.1, 22.1], [-20.4, 1]];
const T1 = [[-17.5, -18.7], [21.1, -19.1], [29.9, -10.3], [30.8, 5.1], [30.8, 22], [1.1, 22.1], [-17.5, 3.9]];
const T2 = [[-14.5, -18.9], [21.1, -19.1], [29.9, -10.3], [30.8, 5.1], [30.8, 22], [1.1, 22.1], [-14.6, 6.7]];
const T3 = [[-11.1, -18.7], [21.1, -19.1], [29.9, -10.3], [30.8, 5.1], [30.8, 22], [1.1, 22.1], [-11.5, 9.8]];
const TIERS = [[T0, 90], [T1, 106], [T2, 122], [T3, 137.5]];
const BASE_TOP = 9;
const MECH_POLY = [[-1.7, -2.5], [14.7, 13.4], [23.2, 4.9], [6.9, -11.2]];
const MECH_TOP = 142;

function footY(ctx) {
  let m = 0;
  for (const p of T0) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** windows only on the long glass faces (>= minLen); chamfers and notch returns stay granite */
function glassFaces(b, poly, y0, y1, seed) {
  b.windowRing(poly, y0, y1, GLASS, { style: 'curtain', bay: 3, rows: Math.max(1, Math.round((y1 - y0) / 3.9)), lit: 0.4, minLen: 13, seed, night: NIGHT });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // pink granite base, then the glass tiers
  b.prism(T0, foot, BASE_TOP, GRANITE_DARK, { top: false });
  let y0 = BASE_TOP;
  TIERS.forEach(([poly, top], i) => {
    b.prism(poly, y0, top - 0.8, GRANITE, { top: false });
    b.prism(poly, top - 0.8, top, GRANITE_DARK, { top: ROOF });
    if (detailed) glassFaces(b, poly, i === 0 ? BASE_TOP + 0.5 : y0 + 0.3, top - 1.0, 10 + i);
    y0 = top;
  });
  if (!detailed) {
    // far: a dark glass band on the two big faces instead of the window shader
    b.prism([[-9.5, -19.25], [19.5, -19.6], [19.5, -19.3], [-9.5, -18.95]], BASE_TOP, 135, GLASS_DARK, { top: false });
    b.prism([[3, 22.25], [29, 22.15], [29, 22.45], [3, 22.55]], BASE_TOP, 135, GLASS_DARK, { top: false });
  }
  if (detailed) {
    // base: tall glass entrance bays, granite piers
    b.windowRing(T0, Math.max(foot + 0.5, 0.3), BASE_TOP - 1, GRANITE_DARK, { style: 'ribbon', bay: 4, rows: 2, lit: 0.7, minLen: 8, seed: 3 });
  }
  // rooftop: diagonal mechanical penthouse, lifted parapet ring
  b.prism(MECH_POLY, 137.5 - 0.3, MECH_TOP, MECH, { top: ROOF });
  b.bakeAO({ ground: 0, height: 12, base: 0.75 });
  if (detailed) {
    b.light(0, MECH_TOP + 1.5, 0, [1.0, 0.15, 0.1], 2.5, { kind: 'blink', period: 2.7 });
    for (const [x, z] of [[1.1, 22.1], [30.8, 22], [21.1, -19.1], [-11.1, -18.7]]) b.light(x, 136, z, [1.0, 0.75, 0.6], 3);
  } else {
    b.light(10, MECH_TOP + 1.5, 1, [1.0, 0.15, 0.1], 5, { kind: 'blink', period: 2.7 });
  }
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
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(T0, footY(ctx), BASE_TOP);
}

export const beacon = { x: 10, y: 150, z: 1 };
