// Gulf of Georgia Cannery (1894, the "Monster Cannery"), Steveston waterfront, Richmond.
// A rambling timber cannery of gabled sheds: white-painted board walls with red trim, grey
// corrugated roofs with ridge ventilators, big loading doors, and a wharf on pilings along the
// Fraser (south) side. About 1,300 triangles, far LOD about 250.
//
// Measured from work/landmark_ref/gulf_of_georgia_cannery.{png,json} (local metres, +x east, +z
// south): the Overture footprint "Gulf of Georgia Cannery National Historic Site" covers x -27..45,
// z -42.5..41. LiDAR shows the long main shed with its ridge at x = -12 (12-13.5 m), a cross shed at
// the north end (z -40..-22), a lower middle block, the south-east wing (x 3..45, z 10..23, ~10 m)
// and a low south block. The sheds below are boxes and gables laid over those parts.
import { Builder, polyCollider } from '../kit.js';

export const id = 'gulf_of_georgia_cannery';

const WALL = 0xd9d4c6;
const TRIM = 0x9a3226;
const ROOF = 0x7c8186;
const DOOR = 0x5a3b2a;
const PILE = 0x4a3a2c;
const DECK = 0x8a7a64;
const WIN_FRAME = 0xc9c3b4;
const LAMP = [1.0, 0.82, 0.55];

const FOOT = -3; // the south end stands over the tide flats

/** gabled sheds: walls x0..x1, z0..z1, eave height, ridge height, ridge axis */
const SHEDS = [
  { x0: -27, z0: -42.5, x1: 3, z1: 37, eave: 8.6, ridge: 13.2, axis: 'z' }, // main shed
  { x0: 3, z0: -42.5, x1: 21, z1: -22, eave: 8.0, ridge: 11.6, axis: 'x' }, // north cross shed
  { x0: 3, z0: -22, x1: 24.5, z1: 10, eave: 6.0, ridge: 8.6, axis: 'z' }, // middle block
  { x0: 3, z0: 10, x1: 45, z1: 23, eave: 7.0, ridge: 10.4, axis: 'x' }, // south-east wing
  { x0: 3, z0: 23, x1: 19, z1: 40.5, eave: 5.6, ridge: 8.0, axis: 'z' }, // south block
];

// Overture footprint (simplified), for the collider
const OUTLINE = [[-26.9, -42.6], [-27.5, 37.3], [-23.4, 40.5], [8.8, 41.2], [15.2, 37.8], [19.4, 36.4], [19.4, 23.9],
  [17.1, 22.8], [45.1, 23.1], [45.2, 10.1], [29.6, 9.9], [29.7, 5.6], [25, 3.7], [26.8, -3.7], [24.5, -7.8], [21.4, -7.8],
  [21.1, -21.7], [21.4, -42.5]];

function shed(b, s, detailed, k) {
  const cx = (s.x0 + s.x1) / 2;
  const cz = (s.z0 + s.z1) / 2;
  const w = s.x1 - s.x0;
  const d = s.z1 - s.z0;
  b.box(cx, FOOT, cz, w, s.eave - FOOT, d, WALL, { top: false });
  b.box(cx, s.eave - 0.45, cz, w + 0.3, 0.45, d + 0.3, TRIM, { top: false, bottom: true });
  b.gable(cx, s.eave, cz, w, s.ridge - s.eave, d, ROOF, { axis: s.axis, overhang: 0.8, end: WALL });
  if (!detailed) return;
  // windows along the long walls, loading doors on the gable ends
  const long = s.axis === 'z';
  const rows = s.eave > 7 ? 2 : 1;
  const wy0 = 1.4;
  const wy1 = s.eave - 1.2;
  if (long) {
    b.windowWall([s.x1, s.z1], [s.x1, s.z0], wy0, wy1, WIN_FRAME, { cols: Math.round(d / 4.5), rows, style: 'punched', lit: 0.35, seed: k });
    b.windowWall([s.x0, s.z0], [s.x0, s.z1], wy0, wy1, WIN_FRAME, { cols: Math.round(d / 4.5), rows, style: 'punched', lit: 0.35, seed: k + 5 });
  } else {
    b.windowWall([s.x0, s.z0], [s.x1, s.z0], wy0, wy1, WIN_FRAME, { cols: Math.round(w / 4.5), rows, style: 'punched', lit: 0.35, seed: k });
    b.windowWall([s.x1, s.z1], [s.x0, s.z1], wy0, wy1, WIN_FRAME, { cols: Math.round(w / 4.5), rows, style: 'punched', lit: 0.35, seed: k + 5 });
  }
  // ridge ventilators (the cannery's roof louvres)
  const n = Math.max(1, Math.floor((long ? d : w) / 16));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n - 0.5;
    const vx = long ? cx : cx + t * (w - 6);
    const vz = long ? cz + t * (d - 6) : cz;
    b.box(vx, s.ridge - 0.6, vz, long ? 2.4 : 3.6, 1.8, long ? 3.6 : 2.4, WALL);
    b.gable(vx, s.ridge + 1.2, vz, long ? 3.2 : 4.4, 0.9, long ? 4.4 : 3.2, ROOF, { axis: s.axis });
  }
}

function construct(detailed) {
  const b = new Builder();
  SHEDS.forEach((s, k) => shed(b, s, detailed, k * 11));
  if (detailed) {
    // big sliding doors: north (street) end of the main shed and the cross shed, south wharf end
    b.box(-12, 0, -42.75, 6, 5.2, 0.4, DOOR);
    b.box(12, 0, -42.75, 5, 4.6, 0.4, DOOR);
    b.box(-12, 0, 37.25, 7, 5.6, 0.4, DOOR);
    b.box(46.0 - 0.75, 0, 16.5, 0.4, 4.6, 5, DOOR);
    // trim boards on the main shed's gable ends
    for (const z of [-42.8, 37.3]) b.box(-12, 8.6, z, 30.6, 0.35, 0.3, TRIM);
  }
  // wharf on pilings along the river front
  const wz0 = 40.5;
  const wz1 = 49;
  b.box(-5.5, 1.2, (wz0 + wz1) / 2, 57, 0.5, wz1 - wz0, DECK, { bottom: true }); // x -34..23: the lane east of it curves past x 24..32
  if (detailed) {
    for (let x = -32; x <= 22; x += 4.8) for (const z of [wz0 + 0.8, wz1 - 0.6]) b.cylinder(x, FOOT, z, 0.22, 0.22, 1.2 - FOOT + 1.1, PILE, { n: 5 });
    const rail = [[-34, 1.7, wz1 - 0.3], [23, 1.7, wz1 - 0.3]];
    b.railing(rail, 1.0, TRIM, { post: 3, size: 0.1 });
  }
  b.bakeAO({ ground: 0, height: 5, base: 0.68 });
  // gooseneck lamps over the doors
  for (const [x, y, z] of [[-12, 6.2, -43.6], [12, 5.6, -43.6], [-12, 6.6, 38.1], [8, 3.2, 48.6], [-20, 3.2, 48.6]]) b.light(x, y, z, LAMP, 2.0);
  return b;
}

export function build() {
  return construct(true).toObject(id);
}

export const lod = {
  distance: 700,
  far() {
    return construct(false).toObject(id + ':far');
  },
};

export const colliders = polyCollider(OUTLINE, FOOT, 8);
export const beacon = { x: -12, y: 20, z: 0 };
