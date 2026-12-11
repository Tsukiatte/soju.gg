// Sylvia Hotel (1912), 1154 Gilford St at Beach Ave, English Bay: the eight-storey red-brown brick and
// terracotta hotel half buried in Virginia creeper. Modelled from memory (no footprint in the generic
// data: the site is open ground in the game): a 30 x 34 m block, shallow projecting window bays on the
// Beach Ave and Gilford fronts, cream terracotta base, string course and cornice, a rear light court,
// a small roof penthouse, and big irregular ivy patches climbing the walls from the ground.
// Frame: yaw 0.80 rad (the West End grid). Local -z points north-east up Gilford St, +x south-east
// towards Morton Park (A-maze-ing Laughter), +z south-west to Beach Ave and the bay, -x north-west.
import { Builder, polyCollider } from '../kit.js';

export const id = 'sylvia_hotel';
export const yaw = 0.8;

const BRICK = 0x8b4632;
const BRICK_DARK = 0x6f3526;
const TERRA = 0xd4bd96;
const TERRA_DARK = 0xb59f7c;
const ROOF = 0x7d7a74;
const IVY = [0x3d6a28, 0x4b7a2e, 0x34601f, 0x56852f];
const DOOR_GLOW = [0.7, 0.5, 0.28];
const WARM = [1.0, 0.78, 0.48];

const HW = 15; // half width along Beach Ave (x)
const HD = 17; // half depth along Gilford (z)
const BASE_TOP = 4.6; // ground storey (terracotta)
const BODY_TOP = 25.8; // seven brick storeys above
const CORNICE_TOP = 26.9;
const PARAPET_TOP = 28.0;
// footprint with the rear light court (open to the north-east, from the second floor up)
const FOOT = [[-HW, -HD], [HW, -HD], [HW, HD], [-HW, HD]];
const UPPER = [[-HW, -HD], [-4.5, -HD], [-4.5, -8.5], [4.5, -8.5], [4.5, -HD], [HW, -HD], [HW, HD], [-HW, HD]];
const BAYS_FRONT = [-9.5, 0, 9.5]; // x of the bays on the Beach Ave front (+z)
const BAYS_SIDE = [-8, 4]; // z of the bays on the Gilford front (-x)
const BAY_W = 4.6;
const BAY_D = 0.8;

/** lowest terrain under the block (relative to the origin), minus a footing */
function footY(ctx) {
  let m = 0;
  for (const p of FOOT) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** cheap deterministic noise in [0, 1) */
function rnd(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Virginia creeper on one wall, from a to b (seen from outside, a on the left), outward normal n:
 * columns `col` m wide whose height follows a smooth random profile (gaps where it dips low), each a
 * thin slab at its own depth (0.16 .. 0.3 m off the wall) so no two faces are coplanar.
 */
function ivyWall(b, a, bb, n, seed, foot, col, top) {
  const len = Math.hypot(bb[0] - a[0], bb[1] - a[1]);
  const ux = (bb[0] - a[0]) / len;
  const uz = (bb[1] - a[1]) / len;
  const rot = Math.atan2(-uz, ux); // box width along the wall
  const cols = Math.max(1, Math.round(len / col));
  const w = len / cols;
  for (let i = 0; i < cols; i++) {
    const t = (i + 0.5) / cols;
    const f = 0.5 + 0.28 * Math.sin(t * 7.1 + seed * 2.3) + 0.22 * Math.sin(t * 15.3 + seed * 5.1) + 0.2 * (rnd(seed * 31 + i) - 0.5);
    if (f < 0.18) continue; // a gap in the creeper
    const h = Math.min(top, 3 + top * f);
    const off = 0.16 + 0.035 * ((i + seed) % 4);
    const th = 0.2;
    const c = t * len;
    const cx = a[0] + ux * c + n[0] * (off + th / 2);
    const cz = a[1] + uz * c + n[1] * (off + th / 2);
    b.box(cx, foot, cz, w + 0.5, h - foot, th, IVY[(i + seed) % IVY.length], { rotY: rot });
    // ragged top: a narrower tongue reaching higher on some columns
    if (col < 5 && rnd(seed * 7 + i) > 0.55 && h < top - 3) {
      const o2 = off + 0.02;
      b.box(a[0] + ux * c + n[0] * (o2 + th / 2), h - 0.5, a[1] + uz * c + n[1] * (o2 + th / 2), w * 0.55, 2.5 + 4 * rnd(seed + i * 3), th, IVY[(i + seed + 1) % IVY.length], { rotY: rot });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // ground storey in terracotta, brick above, cream cornice, parapet with roof inside
  b.prism(FOOT, foot, BASE_TOP, TERRA, { top: false });
  b.prism(FOOT, BASE_TOP, BASE_TOP + 0.7, TERRA_DARK, { top: ROOF }); // string course; its top is the light-court floor
  b.prism(UPPER, BASE_TOP + 0.7, BODY_TOP, BRICK, { top: false });
  const CORN = [[-HW - 0.45, -HD - 0.45], [HW + 0.45, -HD - 0.45], [HW + 0.45, HD + 0.45], [-HW - 0.45, HD + 0.45]];
  b.prism(CORN, BODY_TOP, CORNICE_TOP, TERRA, { bottom: TERRA_DARK, top: TERRA_DARK });
  b.prism(UPPER, CORNICE_TOP, PARAPET_TOP, BRICK_DARK, { top: ROOF });
  // penthouse (lift / stair house) and chimney stacks
  b.box(-4, PARAPET_TOP + 0.05, 4, 7, 3.2, 5, BRICK_DARK, { top: TERRA_DARK });
  b.box(9, PARAPET_TOP + 0.05, -12, 1.4, 2.6, 1.4, BRICK_DARK);
  b.box(-10, PARAPET_TOP + 0.05, -13, 1.4, 2.2, 1.4, BRICK_DARK);

  // projecting window bays (brick, terracotta caps) on Beach Ave and Gilford
  for (const x of BAYS_FRONT) {
    b.box(x, BASE_TOP + 0.7, HD + BAY_D / 2 - 0.1, BAY_W, BODY_TOP - BASE_TOP - 0.9, BAY_D + 0.2, BRICK, { top: TERRA });
    if (detailed) b.windowWall([x - BAY_W / 2 + 0.3, HD + BAY_D], [x + BAY_W / 2 - 0.3, HD + BAY_D], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { cols: 2, rows: 7, lit: 0.45, seed: 3 + x });
  }
  for (const z of BAYS_SIDE) {
    b.box(-HW - BAY_D / 2 + 0.1, BASE_TOP + 0.7, z, BAY_D + 0.2, BODY_TOP - BASE_TOP - 0.9, BAY_W, BRICK, { top: TERRA });
    if (detailed) b.windowWall([-HW - BAY_D, z - BAY_W / 2 + 0.3], [-HW - BAY_D, z + BAY_W / 2 - 0.3], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { cols: 2, rows: 7, lit: 0.45, seed: 9 + z });
  }

  if (detailed) {
    // punched windows between the bays (upper floors) and big ground-floor windows
    const up = { style: 'punched', rows: 7, lit: 0.4 };
    const front = [[-HW + 0.6, -12.1], [-7.0, -2.5], [2.5, 7.0], [12.1, HW - 0.6]];
    front.forEach(([x0, x1], i) => b.windowWall([x0, HD], [x1, HD], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { ...up, cols: 2, seed: 20 + i }));
    const side = [[HD - 0.6, 6.5], [1.5, -5.5], [-10.5, -HD + 0.6]];
    side.forEach(([z0, z1], i) => b.windowWall([-HW, z0], [-HW, z1], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { ...up, cols: 2, seed: 30 + i }));
    b.windowWall([HW, -HD + 0.6], [HW, HD - 0.6], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { ...up, cols: 9, seed: 40 });
    b.windowWall([-HW + 0.6, -HD], [-5, -HD], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { ...up, cols: 3, seed: 41 });
    b.windowWall([5, -HD], [HW - 0.6, -HD], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { ...up, cols: 3, seed: 42 });
    b.windowWall([-HW + 0.8, HD], [HW - 0.8, HD], 0.9, BASE_TOP - 0.6, TERRA_DARK, { style: 'ribbon', cols: 8, rows: 1, lit: 0.8, seed: 50 });
    b.windowWall([HW, -HD + 0.8], [HW, HD - 0.8], 0.9, BASE_TOP - 0.6, TERRA_DARK, { style: 'ribbon', cols: 8, rows: 1, lit: 0.7, seed: 51 });
    b.windowWall([-HW, HD - 0.8], [-HW, -HD + 0.8], 0.9, BASE_TOP - 0.6, TERRA_DARK, { style: 'punched', cols: 7, rows: 1, lit: 0.7, seed: 52 });

    // Gilford St entrance: canopy above the sidewalk (> 3 m, no collider), lit doors
    b.box(-HW - 1.5, 3.4, -1.5, 3.2, 0.35, 4.2, BRICK_DARK, { bottom: TERRA_DARK });
    b.box(-HW - 0.08, foot, -1.5, 0.12, 3.2 - foot, 2.6, BRICK_DARK, { emissive: DOOR_GLOW });
    b.light(-HW - 2.5, 3.0, -1.5, WARM, 4);
    b.light(-HW - 2.5, 3.0, 0.5, WARM, 3);
  }

  // Virginia creeper on the three street walls (Beach Ave front, Gilford, park side)
  const col = detailed ? 2.6 : 10;
  ivyWall(b, [-HW, HD], [HW, HD], [0, 1], 1, foot, col, BODY_TOP); // the bays stand proud of it
  ivyWall(b, [-HW, -HD], [-HW, HD], [-1, 0], 4, foot, col, BODY_TOP - 2);
  ivyWall(b, [HW, HD], [HW, -HD], [1, 0], 7, foot, col, BODY_TOP);
  b.bakeAO({ ground: 0, height: 8, base: 0.7 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (the footing follows the ground) */
export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider([[-HW - 1, -HD], [HW, -HD], [HW, HD + 1], [-HW - 1, HD + 1]], footY(ctx), 6);
}

export const beacon = { x: 0, y: 34, z: 0 };
