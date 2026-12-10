// Fort Langley National Historic Site: the reconstructed 1840s Hudson's Bay Company post. This model
// adds what the generic buildings do not have: the palisade of upright pointed logs, the two
// squared-log corner bastions, the river gate and the flag mast. The whitewashed post buildings
// inside (Big House, Storehouse, Cooperage...) stay generic buildings. About 2,300 triangles, far
// LOD about 500.
//
// Placed from work/landmark_ref/fort_langley.json (local metres, +x east, +z south): the Overture
// "Northwest bastion" (33, -59) and "Northeast bastion" (85, -25) fix the river (north) wall, bearing 123.2 deg;
// the walls run 160 m up the slope (bearing 213.2 deg) so the Big House (-32, 70), Depot,
// Exhibits Building and Servants' Quarters stay inside. The west wall leans in towards the north so
// it clears the Servants' Quarters. The palisade steps with the terrain every ~10 m.
import { Builder, polyCollider } from '../kit.js';

export const id = 'fort_langley';

const LOG = 0x7a6249;
const LOG_DARK = 0x5d4a37;
const SHINGLE = 0x4b4039;
const WHITE = 0xe6e2d8;
const RED = 0xa52a22;
const LANTERN = [1.0, 0.78, 0.45];

const NW = [33, -59];
const U = [0.837, 0.547]; // along the river wall (bearing 123.2 deg)
const V = [-0.547, 0.837]; // up the slope, away from the river (bearing 213.2 deg)
const P = (u, v) => [NW[0] + U[0] * u + V[0] * v, NW[1] + U[1] * u + V[1] * v];
// palisade corners (u, v): NW bastion, NE bastion, SE, SW
const CORNERS = [P(0, 0), P(62, 0), P(66, 160), P(-17, 160)];
const GATE = { u: 31, w: 4.6 }; // river gate in the north wall
const WALL_H = 4.6;
const TOOTH = 2.4; // log points along the top
const PIECE = 10; // m of wall per terrain step

/** one straight run of pointed palisade from a to c ([x, z]) standing on ground level g */
function piece(b, a, c, g) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const L = Math.hypot(dx, dz);
  if (L < 0.5) return;
  const k = Math.max(1, Math.round(L / TOOTH));
  const yb = g - 1.2;
  const yt = g + WALL_H;
  const prof = [[0, yb], [L, yb], [L, yt]];
  for (let i = k - 1; i >= 0; i--) prof.push([((i + 0.5) * L) / k, yt + 0.9], [(i * L) / k, yt]);
  b.save().translate(a[0], 0, a[1]).yaw(Math.atan2(dx, -dz) - Math.PI / 2);
  b.extrudeXY(prof, -0.22, 0.22, LOG);
  b.restore();
}

/** a wall from a to c split into terrain-following pieces */
function wall(b, ctx, a, c, far) {
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const n = Math.max(1, Math.round(L / (far ? PIECE * 3 : PIECE)));
  for (let i = 0; i < n; i++) {
    const p0 = [a[0] + ((c[0] - a[0]) * i) / n, a[1] + ((c[1] - a[1]) * i) / n];
    const p1 = [a[0] + ((c[0] - a[0]) * (i + 1)) / n, a[1] + ((c[1] - a[1]) * (i + 1)) / n];
    const g = Math.min(ctx.heightAt(p0[0], p0[1]), ctx.heightAt(p1[0], p1[1]));
    if (far) {
      b.save().translate(p0[0], 0, p0[1]).yaw(Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])) - Math.PI / 2);
      b.box(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2, g - 1.2, 0, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), WALL_H + 1.6, 0.5, LOG);
      b.restore();
    } else piece(b, p0, p1, g);
  }
}

function bastion(b, ctx, x, z, far) {
  const g = ctx.heightAt(x, z);
  b.save().translate(x, g, z).yaw(Math.atan2(U[0], -U[1]));
  b.box(0, -1.5, 0, 7, 5.6, 7, LOG_DARK); // lower storey
  b.box(0, 4.1, 0, 8.4, 3.2, 8.4, LOG); // overhanging upper storey
  b.hip(0, 7.3, 0, 9.2, 3.0, 9.2, SHINGLE, { ridge: 0 });
  if (!far) {
    for (let k = 0; k < 4; k++) {
      b.save().rotateY((k * Math.PI) / 2);
      b.box(-1.5, 5.3, 4.22, 0.7, 0.5, 0.06, 0x1c1814); // gun ports
      b.box(1.5, 5.3, 4.22, 0.7, 0.5, 0.06, 0x1c1814);
      b.restore();
    }
  }
  b.restore();
  b.light(x, g + 4.0, z, LANTERN, far ? 6 : 3);
}

function construct(ctx, far) {
  const b = new Builder();
  const [nw, ne, se, sw] = CORNERS;
  // river wall with the gate gap, then east, south and west walls
  const g0 = P(GATE.u - GATE.w / 2, 0);
  const g1 = P(GATE.u + GATE.w / 2, 0);
  wall(b, ctx, nw, g0, far);
  wall(b, ctx, g1, ne, far);
  wall(b, ctx, ne, se, far);
  wall(b, ctx, se, sw, far);
  wall(b, ctx, sw, nw, far);

  // gate: two tall posts, a lintel with a small gable and the doors swung open
  const [gx, gz] = P(GATE.u, 0);
  const gg = Math.min(ctx.heightAt(g0[0], g0[1]), ctx.heightAt(g1[0], g1[1]));
  b.save().translate(gx, gg, gz).yaw(Math.atan2(U[0], -U[1]) - Math.PI / 2);
  for (const sx of [-1, 1]) b.box(sx * (GATE.w / 2 + 0.25), -1.2, 0, 0.6, WALL_H + 2.8, 0.6, LOG_DARK);
  b.box(0, WALL_H + 1.2, 0, GATE.w + 1.6, 0.6, 0.8, LOG_DARK);
  b.gable(0, WALL_H + 1.8, 0, GATE.w + 1.8, 1.1, 1.6, SHINGLE, { end: LOG });
  if (!far) {
    for (const sx of [-1, 1]) b.box(sx * (GATE.w / 2 - 0.1), 0, 1.15, 0.2, WALL_H - 0.4, 2.2, LOG, { rotY: sx * 0.15 }); // doors open inwards
  }
  b.restore();
  b.light(gx, gg + WALL_H + 0.8, gz, LANTERN, far ? 6 : 3);

  bastion(b, ctx, nw[0], nw[1], far);
  bastion(b, ctx, ne[0], ne[1], far);
  b.bakeAO({ ground: 0, height: 3, base: 0.78 });

  // flag mast on the parade square with a plain red flag
  const [fx, fz] = P(30, 60);
  const fg = ctx.heightAt(fx, fz);
  b.ao = false;
  b.cylinder(fx, fg - 0.5, fz, 0.16, 0.08, 14.5, WHITE, { n: 5 });
  if (!far) {
    b.save().translate(fx, fg + 11.8, fz).yaw(Math.atan2(U[0], -U[1]));
    b.box(1.6, 0, 0, 3.0, 1.9, 0.08, RED);
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return CORNERS.map(([x, z]) => Math.round(ctx.heightAt(x, z) * 2)).join(',');
}

export function colliders(ctx) {
  let lo = 0;
  let hi = 0;
  for (const [x, z] of CORNERS) {
    lo = Math.min(lo, ctx.heightAt(x, z));
    hi = Math.max(hi, ctx.heightAt(x, z));
  }
  const [nw, ne, se, sw] = CORNERS;
  const g0 = P(GATE.u - GATE.w / 2, 0);
  const g1 = P(GATE.u + GATE.w / 2, 0);
  const seg = (a, c) => ({ x1: a[0], z1: a[1], x2: c[0], z2: c[1], y0: lo - 1.2, y1: hi + WALL_H });
  return [seg(nw, g0), seg(g1, ne), seg(ne, se), seg(se, sw), seg(sw, nw),
    ...polyCollider([P(-3.5, -3.5), P(3.5, -3.5), P(3.5, 3.5), P(-3.5, 3.5)], lo - 1.5, hi + 4),
    ...polyCollider([P(58.5, -3.5), P(65.5, -3.5), P(65.5, 3.5), P(58.5, 3.5)], lo - 1.5, hi + 4)];
}

export const beacon = { x: P(30, 60)[0], y: 22, z: P(30, 60)[1] };
