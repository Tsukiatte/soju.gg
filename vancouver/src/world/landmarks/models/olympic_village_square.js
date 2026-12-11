// Olympic Village square, Southeast False Creek: the paved plaza on the block between Manitoba St, Salt St, Walter
// Hardwick Ave and Athletes Way (Milton Wong Plaza in OSM), with the two giant house sparrows of "The Birds" (2010)
// in its north half, and the restored Salt Building south of it across Walter Hardwick Ave: a long red timber
// shed (1930) with a steep gable roof running north - south, now a restaurant opening onto the square.
// Positions: The Birds from the two OSM artwork nodes; the plaza edges kept 0.5 m inside the sidewalk strips of
// the four streets around it (road data); the Salt Building on the generic LiDAR outline major 7_12:0:915 (LiDAR:
// eaves ~5 m, ridge 14 m), narrowed 0.6 m on each long side and stopped short of the south strip (917) so that
// nothing of it stands on the Manitoba St / Salt St / W 1st Ave sidewalks.
// The plaza is a paved slab that follows the ground (grid of 0.2 m-proud tiles with a granite kerb), with two long
// planters, benches, lamp posts. The sparrows are simple low-poly birds (body of revolution, round head, beak,
// wings, tail, legs), one standing tall, one bent forward.
// From memory / unsure: colours (red walls / dark roof of the Salt Building, the birds' plumage), the window and door
// pattern, the planter / bench / lamp layout. No lettering: no signs on the square that could be checked.
// World axes (+x east, +z south). Origin = world (-17222, -6810), the middle of the square.
import { Builder, polyCollider, boxCollider, circleCollider } from '../kit.js';

export const id = 'olympic_village_square';

const OX = -17222;
const OZ = -6810;
// plaza extent (local), 0.5 m inside the sidewalk strips
const PX0 = -13.3;
const PX1 = 14.2;
const PZ0 = -28.6;
const PZ1 = 27.6;
const NXC = 5; // tile grid
const NZC = 10;
const PAVE_UP = 0.2;
// The Birds (OSM nodes), yaw = compass bearing the bird faces, pose
const BIRDS = [
  { x: -17212 - OX, z: -6827.5 - OZ, yaw: 230, pose: 'tall' },
  { x: -17230.5 - OX, z: -6828.2 - OZ, yaw: 115, pose: 'peck' },
];
// Salt Building frame: centre, rotation (its long axis runs 1.8 deg west of south), size
const SALT = { x: -17223.5 - OX, z: -6736.8 - OZ, rot: -0.0308, w: 26.6, d: 47.6, eave: 5.0, ridge: 9.0 };
const PLANTERS = [
  { x: -11.2, z: 5, w: 1.6, d: 26 },
  { x: 12.1, z: 5, w: 1.6, d: 26 },
];
const BENCHES = [[-8.4, -2], [-8.4, 12], [9.3, -2], [9.3, 12], [0, 22.5], [0, -26]];
const LAMPS = [[-11.6, -25.5], [12.4, -25.5], [-11.6, -12], [12.4, -12], [-11.6, 22], [12.4, 22]];

const PAVE_A = 0xb8b2a6;
const PAVE_B = 0xa49d91;
const KERB = 0x8f8b84;
const CONC = 0xb4aea2;
const HEDGE = 0x4f7a3a;
const WOOD = 0x8a6440;
const STEEL = 0x4b4f54;
const RED = 0xa3352b;
const TRIM = 0xe8e2d4;
const ROOF = 0x46484b;
const BROWN = 0x8b6744;
const BROWN_DK = 0x5e4430;
const CREAM = 0xd8c7a3;
const GREY_HEAD = 0x8a8178;
const BEAK = 0x3b3631;
const LEG = 0x9b7c66;
const EYE = 0x161414;
const LAMP = [1.0, 0.9, 0.72];
const WARM = [1.0, 0.82, 0.55];

/** plaza surface: tile grid following the ground, PAVE_UP over the highest of the tile's corners */
function plaza(b, ctx, detailed) {
  const nx = detailed ? NXC : 1;
  const nz = detailed ? NZC : 1;
  const X = (i) => PX0 + ((PX1 - PX0) * i) / nx;
  const Z = (k) => PZ0 + ((PZ1 - PZ0) * k) / nz;
  const H = [];
  for (let i = 0; i <= nx; i++) {
    H.push([]);
    for (let k = 0; k <= nz; k++) {
      // the ground can bump between samples: take the highest of a small neighbourhood
      let g = -Infinity;
      for (const [dx, dz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) g = Math.max(g, ctx.heightAt(X(i) + dx, Z(k) + dz));
      H[i].push(g + PAVE_UP);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const c = (i + k) % 2 === 0 ? PAVE_A : PAVE_B;
      b.quad([X(i), H[i][k + 1], Z(k + 1)], [X(i + 1), H[i + 1][k + 1], Z(k + 1)], [X(i + 1), H[i + 1][k], Z(k)], [X(i), H[i][k], Z(k)], c, { out: [0, 1, 0] });
    }
  }
  // granite kerb: the slab's outer edge down into the ground
  const edge = (pts, out) => {
    for (let j = 0; j < pts.length - 1; j++) {
      const [x0, z0, y0] = pts[j];
      const [x1, z1, y1] = pts[j + 1];
      b.quad([x0, Math.min(y0, ctx.heightAt(x0, z0)) - 0.5, z0], [x1, Math.min(y1, ctx.heightAt(x1, z1)) - 0.5, z1], [x1, y1, z1], [x0, y0, z0], KERB, { out });
    }
  };
  const row = (k, rev) => {
    const p = [];
    for (let i = 0; i <= nx; i++) p.push([X(i), Z(k), H[i][k]]);
    return rev ? p.reverse() : p;
  };
  const col = (i, rev) => {
    const p = [];
    for (let k = 0; k <= nz; k++) p.push([X(i), Z(k), H[i][k]]);
    return rev ? p.reverse() : p;
  };
  edge(row(nz, false), [0, 0, 1]);
  edge(row(0, true), [0, 0, -1]);
  edge(col(nx, true), [1, 0, 0]);
  edge(col(0, false), [-1, 0, 0]);
  // surface height at a local point (bilinear in the tile grid)
  return (x, z) => {
    const fi = Math.min(nx - 1e-6, Math.max(0, ((x - PX0) / (PX1 - PX0)) * nx));
    const fk = Math.min(nz - 1e-6, Math.max(0, ((z - PZ0) / (PZ1 - PZ0)) * nz));
    const i = Math.floor(fi);
    const k = Math.floor(fk);
    const u = fi - i;
    const v = fk - k;
    return H[i][k] * (1 - u) * (1 - v) + H[i + 1][k] * u * (1 - v) + H[i][k + 1] * (1 - u) * v + H[i + 1][k + 1] * u * v;
  };
}

/** the highest plaza surface under a w x d footprint centred on (x, z) */
function topUnder(top, x, z, w, d) {
  let m = -Infinity;
  for (const sx of [-0.5, 0, 0.5]) for (const sz of [-0.5, 0, 0.5]) m = Math.max(m, top(x + sx * w, z + sz * d));
  return m;
}

/** one low-poly house sparrow standing at (x, y, z) facing `yaw` (compass bearing); about 5.4 m tall */
function sparrow(b, x, y, z, yaw, pose) {
  const S = 1.15;
  const tall = pose === 'tall';
  b.save().translate(x, y, z).yaw((yaw * Math.PI) / 180).scale(S);
  // frame: -z = forward, +y = up. Body: a body of revolution laid along its axis by rotateX
  const pitch = tall ? 38 : 8; // body axis above horizontal, degrees
  const ax = (-(90 - pitch) * Math.PI) / 180;
  const dir = [0, Math.sin((pitch * Math.PI) / 180), -Math.cos((pitch * Math.PI) / 180)];
  const tail = tall ? [0, 1.45, 1.25] : [0, 1.75, 1.55];
  const L = 3.15;
  b.save().translate(...tail).rotateX(ax);
  b.lathe([[0, 0], [0.62, 0.22], [1.02, 0.85], [1.12, 1.6], [0.98, 2.35], [0.6, 2.9], [0, 3.15]], 0, 0, 0, BROWN, { n: 8, colors: [BROWN_DK, BROWN, BROWN, CREAM, CREAM, CREAM] });
  b.restore();
  const chest = [tail[0] + dir[0] * L, tail[1] + dir[1] * L, tail[2] + dir[2] * L];
  // head on a short neck in front of / above the chest; the pecking bird holds it low and forward
  const head = tall ? [0, chest[1] + 0.75, chest[2] - 0.15] : [0, chest[1] - 0.05, chest[2] - 0.55];
  b.icosphere(head[0], head[1], head[2], 0.82, 1, (n) => (n[1] > 0.35 ? GREY_HEAD : n[1] < -0.45 ? CREAM : BROWN));
  // beak (a four-sided cone) and eyes
  const bt = tall ? [0, head[1] - 0.1, head[2] - 1.45] : [0, head[1] - 0.55, head[2] - 1.3];
  b.tube([0, head[1] - 0.05, head[2] - 0.62], bt, 0.26, BEAK, { n: 4, r1: 0.03 });
  for (const s of [-1, 1]) b.icosphere(s * 0.66, head[1] + 0.12, head[2] - 0.35, 0.14, 1, EYE);
  // wings along the body sides, tail fan behind
  for (const s of [-1, 1]) {
    b.beam([s * 0.88, tail[1] + dir[1] * 2.3, tail[2] + dir[2] * 2.3], [s * 0.72, tail[1] + 0.1, tail[2] + 0.45], 0.22, 1.05, BROWN_DK, { up: [0, 1, 0], caps: true });
  }
  b.beam([0, tail[1] + 0.25, tail[2] - 0.1], [0, tail[1] - (tall ? 0.6 : 0.1), tail[2] + 1.55], 0.95, 0.16, BROWN_DK, { up: [0, 1, 0.3], caps: true });
  // legs and toes, standing on y = 0
  const hip = tail[1] + dir[1] * 1.3 - 0.75;
  for (const s of [-1, 1]) {
    const lz = tail[2] + dir[2] * 1.3;
    b.tube([s * 0.34, hip + 0.4, lz], [s * 0.4, 0.12, lz + 0.05], 0.09, LEG, { n: 4 });
    b.beam([s * 0.4, 0.06, lz + 0.3], [s * 0.46, 0.06, lz - 0.75], 0.13, 0.12, LEG, { caps: true });
    b.beam([s * 0.4, 0.06, lz + 0.05], [s * 0.85, 0.06, lz - 0.55], 0.12, 0.12, LEG, { caps: true });
  }
  b.restore();
}

function saltBuilding(b, ctx, detailed) {
  const S = SALT;
  const hw = S.w / 2;
  const hd = S.d / 2;
  const corner = (u, v) => [S.x + u * Math.cos(S.rot) + v * Math.sin(S.rot), S.z - u * Math.sin(S.rot) + v * Math.cos(S.rot)];
  let lo = Infinity;
  let hi = -Infinity;
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [0, 0]]) {
    const g = ctx.heightAt(...corner(u, v));
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  const base = ctx.heightAt(S.x, S.z);
  const eave = base + S.eave;
  b.save().translate(S.x, 0, S.z).rotateY(S.rot);
  b.box(0, lo - 1.5, 0, S.w, eave - lo + 1.5, S.d, RED, { top: false });
  b.gable(0, eave, 0, S.w, S.ridge, S.d, ROOF, { axis: 'z', overhang: 0.4, end: RED });
  if (detailed) {
    // tall industrial windows along both long sides, one row
    const gs = (u, v) => ctx.heightAt(...corner(u, v));
    const sill = Math.max(gs(hw + 1, -hd), gs(hw + 1, hd), gs(-hw - 1, -hd), gs(-hw - 1, hd), gs(hw + 1, 0), gs(-hw - 1, 0)) + 0.9;
    b.windowWall([hw, hd - 2], [hw, -hd + 2], sill, eave - 0.6, RED, { style: 'punched', cols: 11, rows: 1, lit: 0.7, seed: 3 });
    b.windowWall([-hw, -hd + 2], [-hw, hd - 2], sill, eave - 0.6, RED, { style: 'punched', cols: 11, rows: 1, lit: 0.7, seed: 7 });
    // north end onto the square: glazed doors at the ground, a big window in the gable; the same gable window south
    const gN = Math.max(gs(-6, -hd - 1), gs(0, -hd - 1), gs(6, -hd - 1)) + 0.15;
    b.windowWall([9, -hd], [-9, -hd], gN, eave - 0.5, TRIM, { style: 'curtain', cols: 6, rows: 1, lit: 0.85, seed: 11 });
    for (const s of [-1, 1]) {
      const zg = s * (hd + 0.4);
      const a = s < 0 ? [4.2, zg] : [-4.2, zg];
      const c = s < 0 ? [-4.2, zg] : [4.2, zg];
      b.windowWall(a, c, eave + 0.7, eave + 4.6, TRIM, { style: 'curtain', cols: 4, rows: 2, lit: 0.8, seed: 13 + s });
    }
    // white trim boards at the corners (0.12 m proud of the siding)
    for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) b.box(u, lo - 0.5, v, 0.5, eave - lo + 0.5, 0.5, TRIM, { top: false });
    b.light(0, eave - 0.6, -hd - 1.2, WARM, 3.5);
    b.light(-6, eave - 0.6, -hd - 1.2, WARM, 2.5);
    b.light(6, eave - 0.6, -hd - 1.2, WARM, 2.5);
  }
  b.restore();
  return { lo, base, corner };
}

function furniture(b, ctx, top) {
  for (const p of PLANTERS) {
    const y = topUnder(top, p.x, p.z, p.w, p.d) - 0.3;
    b.box(p.x, y, p.z, p.w, 0.85, p.d, CONC, { top: HEDGE });
    b.box(p.x, y + 0.85, p.z, p.w - 0.5, 0.45, p.d - 0.5, HEDGE, { top: HEDGE });
  }
  for (const [x, z] of BENCHES) {
    const along = Math.abs(x) > 5; // benches by the planters run north - south
    const w = along ? 0.6 : 3.2;
    const d = along ? 3.2 : 0.6;
    const y = topUnder(top, x, z, w, d) - 0.1;
    b.box(x, y, z, w * (along ? 0.7 : 0.9), 0.55, d * (along ? 0.9 : 0.7), CONC, { top: CONC });
    b.box(x, y + 0.55, z, w, 0.12, d, WOOD, { top: WOOD });
  }
  for (const [x, z] of LAMPS) {
    const y = top(x, z) - 0.2;
    b.cylinder(x, y, z, 0.2, 0.2, 0.6, CONC, { n: 6 });
    b.cylinder(x, y + 0.6, z, 0.09, 0.07, 5.0, STEEL, { n: 6 });
    b.box(x, y + 5.5, z, 0.5, 0.3, 0.5, STEEL, { emissive: [0.9, 0.82, 0.6] });
    b.light(x, y + 5.4, z, LAMP, 4.5);
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const top = plaza(b, ctx, detailed);
  const salt = saltBuilding(b, ctx, detailed);
  if (detailed) {
    furniture(b, ctx, top);
    for (const bd of BIRDS) sparrow(b, bd.x, topUnder(top, bd.x, bd.z, 1.4, 1.4) - 0.03, bd.z, bd.yaw, bd.pose);
  } else {
    for (const bd of BIRDS) b.box(bd.x, top(bd.x, bd.z), bd.z, 2.2, 5.2, 3.4, BROWN, { top: GREY_HEAD });
  }
  b.bakeAO({ ground: salt.lo, height: 4, base: 0.78 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const out = [];
  const S = SALT;
  const g = ctx.heightAt(S.x, S.z);
  const hw = S.w / 2 - 0.2;
  const hd = S.d / 2 - 0.2;
  const corner = (u, v) => [S.x + u * Math.cos(S.rot) + v * Math.sin(S.rot), S.z - u * Math.sin(S.rot) + v * Math.cos(S.rot)];
  out.push(...polyCollider([corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)], g - 3, g + 5));
  for (const p of PLANTERS) {
    const y = ctx.heightAt(p.x, p.z);
    out.push(...boxCollider(p.x, p.z, p.w, p.d, y - 1, y + 1.3));
  }
  for (const bd of BIRDS) {
    const y = ctx.heightAt(bd.x, bd.z);
    out.push(...circleCollider(bd.x, bd.z, 1.1, y - 1, y + 3, 6));
  }
  return out;
}

export function signature(ctx) {
  return String(Math.round(ctx.heightAt(SALT.x, SALT.z) * 4));
}

export const beacon = { x: 0, y: 12, z: -18 };
