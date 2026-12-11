// North Vancouver Civic Plaza (the closed block of 14th Street west of Lonsdale Avenue, City of North
// Vancouver): a paved pedestrian plaza between the City Library (north side) and City Hall (south side), with a
// round fountain, two rows of trees, lamps and benches, and a lawn-sign at the Lonsdale end.
// Nothing here replaces a building: the library and city hall stay as the LiDAR buildings (8_9:0:272 and
// 8_9:0:234); this model adds the plaza floor and furniture and the two building name signs on backing bands
// fixed 0.4 m off their LiDAR walls. World axes, origin = (-14810, -12340).
// Edges: library south wall z = -17.2 (x -56..-1), the next block's south wall z = -19 (x 7..46), City Hall's
// entrance block north wall z = +7.8 (x -32.4..-21.9), the tower podium north wall z = +5.6 (x 11..50); Lonsdale Avenue's kerb at
// x = +57.3 (sidewalk to ~55; the ground is graded to it from x ~45). The plaza is kept to x -50..41, z -16.4..+4.8.
// Signs (plain block letters): CIVIC PLAZA monument at the Lonsdale end facing the avenue (bearing 90);
// NORTH VANCOUVER CITY LIBRARY over the library's plaza doors (facing 180); CITY HALL over City Hall's plaza
// doors (facing 0).
import { Builder, circleCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, pave, tree, lamp, bench, monument } from './_cca_civic.js';

export const id = 'north_van_civic_plaza';

const PLAZA = [[-50, -16.4], [41, -16.4], [41, 4.8], [-50, 4.8]]; // east end stops short of the graded Lonsdale sidewalk
const FOUNT = { x: 26.8, z: -6, r: 4.6 };
const BAND = 0x37434a;

const circle = (cx, cz, r, n) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((-i / n) * 2 * Math.PI), cz + r * Math.sin((-i / n) * 2 * Math.PI)]);

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  pave(b, ctx, PLAZA, CIVIC.paving);
  if (!detailed) return b.toObject(id + ':far');

  // round fountain: granite rim ring, water disc, centre bowl and jet
  {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, z] of circle(FOUNT.x, FOUNT.z, FOUNT.r, 8)) {
      lo = Math.min(lo, g(x, z));
      hi = Math.max(hi, g(x, z));
    }
    const rim = hi + 0.2 + 0.45;
    b.prism(circle(FOUNT.x, FOUNT.z, FOUNT.r, 12), lo - 0.4, rim, CIVIC.rim, { holes: [circle(FOUNT.x, FOUNT.z, FOUNT.r - 0.5, 12)] });
    b.cylinder(FOUNT.x, lo - 0.3, FOUNT.z, FOUNT.r - 0.45, FOUNT.r - 0.45, rim - 0.15 - (lo - 0.3), CIVIC.water, { n: 12, emissive: CIVIC.waterGlow });
    b.cylinder(FOUNT.x, rim - 0.2, FOUNT.z, 0.5, 1.3, 0.9, CIVIC.rim, { n: 8 });
    b.cylinder(FOUNT.x, rim + 0.7, FOUNT.z, 0.12, 0.05, 1.6, 0xdff2f8, { n: 6, emissive: [0.3, 0.4, 0.45] });
    b.light(FOUNT.x, rim + 0.4, FOUNT.z, 0x9fd4ff, 5);
  }
  // trees: one row along each side of the plaza, clear of the fountain and the doors
  for (const x of [-44, -30, -6, 8, 36]) tree(b, x, g(x, -12.5), -12.5, 8);
  for (const x of [-46, -8, 6, 20, 31]) tree(b, x, g(x, 1.2), 1.2, 8);
  for (const x of [-38, -1, 36]) lamp(b, x, g(x, -5.6) + 0.2, -5.6);
  for (const [x, z, r] of [[-30, -9, 0], [-16, 0, Math.PI], [12, -9, 0], [33, -9, 0]]) bench(b, x, g(x, z) + 0.2, z, r);
  // at the south-east corner, so it does not hide the fountain from Lonsdale Avenue
  monument(b, g, 39.5, 0.4, 90, 'CIVIC PLAZA', { len: 6.5, h: 1.6, height: 0.6 });

  // name bands on the two LiDAR buildings (dark backing 0.15 m thick, 0.4 m off the wall, letters on it)
  {
    const zL = -17.2 + 0.4;
    const yL = g(-19, zL + 1) + 4.6;
    b.box(-19, yL - 0.55, zL + 0.075, 30, 1.1, 0.15, BAND, { bottom: BAND });
    addText(b, 'NORTH VANCOUVER CITY LIBRARY', { x: -19, y: yL, z: zL + 0.15, facing: 180, valign: 'middle', height: 0.62, color: 0xf2efe6, glow: [1.0, 0.95, 0.85], maxWidth: 28.6 });
    const zH = 7.8 - 0.4;
    const yH = g(-27.15, zH - 1) + 4.2; // City Hall's entrance block: north wall x -32.4..-21.9
    b.box(-27.15, yH - 0.55, zH - 0.075, 9.6, 1.1, 0.15, BAND, { bottom: BAND });
    addText(b, 'CITY HALL', { x: -27.15, y: yH, z: zH - 0.15, facing: 0, valign: 'middle', height: 0.7, color: 0xf2efe6, glow: [1.0, 0.95, 0.85], maxWidth: 9 });
    b.light(-19, yL - 1.2, zL + 1.0, CIVIC.lamp, 3);
    b.light(-27.15, yH - 1.2, zH - 1.0, CIVIC.lamp, 3);
  }
  b.bakeAO({ ground: 0, height: 4, base: 0.85 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-40, -10), g(40, 0), g(26.8, -6)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const y = g(FOUNT.x, FOUNT.z);
  return circleCollider(FOUNT.x, FOUNT.z, FOUNT.r, y - 1, y + 1.2);
}

export const beacon = { x: 26.8, y: 6, z: -6 };
