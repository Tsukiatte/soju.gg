// Cypress Mountain base area (2010 Olympic freestyle / snowboard venue), top of Cypress Bowl Road.
// What you recognise: Cypress Creek Lodge, a long timber day lodge on a stone base under big dark
// green gable roofs, with the two detachable quad chairlifts climbing out of the bowl from beside it:
// the Eagle Express up Black Mountain (west-south-west) and the Lions Express up Mt Strachan
// (north-north-east), with lit towers for night skiing. About 3,500 triangles, far LOD about 900.
//
// Measured from work/landmark_ref/cypress_mountain.{png,json}: the lodge footprint is a 77 x 28 m
// hall along bearing 139 deg with a 12 x 24 m wing on its south-west side (Overture polygon, rotated
// into the hall frame below); LiDAR roof 10-15 m (ridge 15.4 m). The three 10 m circles west of the
// lodge are the lift terminals; two are used as the bottom stations. Lift bearings and lengths come
// from the terrain (Black Mountain rises ~280 m within 1 km at 245 deg, Mt Strachan ~400 m within
// 1.3 km at 20 deg); towers follow ctx.heightAt and are raised wherever the rope would clip a ridge.
//
// `replace: false` in the data: the generic 15 m flat-roofed lodge box is still drawn by the
// buildings system, so unless the landmark is flagged `replace` this model ENCLOSES it (walls 0.4 m
// outside the footprint, eaves above 15 m). When `ctx.landmark.replace` is true the lodge is drawn at
// its real proportions (eaves 9.5 m, ridge 15.4 m). Frame: world axes; the hall uses its own yaw.
import { Builder, boxCollider, polyCollider } from '../kit.js';

export const id = 'cypress_mountain';

const STONE = 0x86827a;
const TIMBER = 0x6a4a30;
const LOG = 0x9a7550;
const ROOF = 0x2f4b3c;
const WIN = 0x2c3640;
const TOWER = 0x8d9398;
const LIFT_GREEN = 0x3d6b4f;
const CHAIR = 0x2b2f36;
const CABLE = 0x3a3d40;
const LAMP = [1.0, 0.92, 0.72];
const FLOOD = [1.0, 0.97, 0.88];
const RED = [1.0, 0.15, 0.1];

const HALL_BRG = (139 * Math.PI) / 180;
// hall frame (after yaw(HALL_BRG)): +x = right of 139 deg (south-west), -z = towards 139 deg
const HALL = { x0: -17.2, x1: 13.0, z0: -39.0, z1: 39.1 };
const WING = { x0: 12.8, x1: 24.2, z0: -5.1, z1: 19.7 };
const GENERIC_TOP = 15.0; // height of the generic building the buildings system draws here
const SPAN = 95; // nominal tower spacing (m)
const ROPE_HALF = 2.6; // up / down line either side of the lift axis
const CLEAR = 6.5; // minimum rope clearance over the terrain between towers

/** chairlifts: bottom station (local x, z), bearing (deg), slope length (m), chairs per line */
const LIFTS = [
  { name: 'eagle', x: -63, z: -1, brg: 245, len: 1000, chairs: 6 },
  { name: 'lions', x: -56, z: -41, brg: 20, len: 1300, chairs: 6 },
];

/** Terrain relative to the origin; a synthetic bowl in the viewer so the lifts still climb. */
function terrain(ctx) {
  if (ctx.world) return (x, z) => ctx.heightAt(x, z);
  return (x, z) => 0.27 * Math.max(0, Math.hypot(x, z) - 110);
}

function lodgeDims(ctx) {
  const real = !!ctx.landmark?.replace;
  return real ? { eave: 9.5, rise: 5.9, wingRise: 4.2 } : { eave: GENERIC_TOP + 0.4, rise: 4.6, wingRise: 3.4 };
}

/** hall-frame point -> model local (world axes) */
function hallToLocal(x, z) {
  const c = Math.cos(HALL_BRG);
  const s = Math.sin(HALL_BRG);
  return [x * c - z * s, x * s + z * c];
}

function lodge(b, ctx, T, far) {
  const { eave, rise, wingRise } = lodgeDims(ctx);
  let gmin = 0;
  for (const [x, z] of [[HALL.x0, HALL.z0], [HALL.x1, HALL.z0], [HALL.x1, HALL.z1], [HALL.x0, HALL.z1], [WING.x1, WING.z0], [WING.x1, WING.z1]]) {
    const [lx, lz] = hallToLocal(x, z);
    gmin = Math.min(gmin, T(lx, lz));
  }
  const foot = gmin - 1.5;
  const hw = (HALL.x1 - HALL.x0) / 2;
  const hd = (HALL.z1 - HALL.z0) / 2;
  const hx = (HALL.x0 + HALL.x1) / 2;
  const hz = (HALL.z0 + HALL.z1) / 2;
  const ww = WING.x1 - WING.x0;
  const wd = WING.z1 - WING.z0;
  const wx = (WING.x0 + WING.x1) / 2;
  const wz = (WING.z0 + WING.z1) / 2;
  b.save().yaw(HALL_BRG);
  // stone base (proud of the timber walls by 15 cm) and timber walls
  b.box(hx, foot, hz, 2 * hw + 0.3, 3.2 - foot, 2 * hd + 0.3, STONE, { top: false });
  b.box(wx + 0.05, foot, wz, ww + 0.5, 3.2 - foot, wd + 0.3, STONE, { top: false }); // starts 0.2 m inside the hall
  b.box(hx, 3.0, hz, 2 * hw, eave - 3.0, 2 * hd, TIMBER, { top: false });
  b.box(wx, 3.0, wz, ww, eave - 3.0, wd, TIMBER, { top: false });
  // roofs: main gable along the hall, a lower cross gable over the wing
  b.gable(hx, eave, hz, 2 * hw, rise, 2 * hd, ROOF, { axis: 'z', overhang: 2.0, end: LOG });
  b.gable(wx + 1.2, eave, wz, ww + 2.4, wingRise, wd, ROOF, { axis: 'x', overhang: 1.6, end: LOG });
  // stone chimney through the ridge
  b.box(hx - 4, eave, hz + 12, 2.6, rise + 2.6, 2.6, STONE, { top: 0x4a4744 });
  if (!far) {
    const rows = eave > 12 ? 3 : 2;
    const y0 = 4.0;
    const y1 = eave - 1.0;
    const W = (a, c, cols, style, lit, seed) => b.windowWall(a, c, y0, y1, WIN, { cols, rows, style, lit, seed });
    W([HALL.x0, HALL.z0], [HALL.x0, HALL.z1], 22, 'punched', 0.55, 1); // north-east long wall
    W([HALL.x1, HALL.z1], [HALL.x1, WING.z1], 6, 'punched', 0.55, 2); // south-west, beside the wing
    W([HALL.x1, WING.z0], [HALL.x1, HALL.z0], 10, 'punched', 0.55, 3);
    W([WING.x1, WING.z1], [WING.x1, WING.z0], 6, 'curtain', 0.7, 4); // wing end: glazed
    // glazed gable ends of the hall (towards the slopes and the parking)
    b.windowWall([HALL.x0 + 3, HALL.z1], [HALL.x1 - 3, HALL.z1], 3.6, eave - 0.6, WIN, { cols: 8, rows, style: 'curtain', lit: 0.7, seed: 5 });
    b.windowWall([HALL.x1 - 3, HALL.z0], [HALL.x0 + 3, HALL.z0], 3.6, eave - 0.6, WIN, { cols: 8, rows, style: 'curtain', lit: 0.7, seed: 6 });
    // lower skirt roof on heavy log posts along the long walls: the two-tier lodge silhouette
    const sy = eave > 12 ? 7.4 : 5.2; // skirt top at the wall
    const out = 3.2;
    const drop = 1.3;
    const skirt = (x, za, zb, dir) => {
      const xo = x + dir * out;
      const q = (pa, pb, pc, pd, c, n) => b.quad(pa, pb, pc, pd, c, { out: n });
      q([x, sy, za], [x, sy, zb], [xo, sy - drop, zb], [xo, sy - drop, za], ROOF, [dir * 0.4, 1, 0]);
      q([x, sy - 0.35, za], [x, sy - 0.35, zb], [xo, sy - drop - 0.35, zb], [xo, sy - drop - 0.35, za], LOG, [0, -1, 0]);
      q([xo, sy - drop - 0.35, za], [xo, sy - drop - 0.35, zb], [xo, sy - drop, zb], [xo, sy - drop, za], LOG, [dir, 0, 0]);
      for (const z of [za, zb]) {
        q([x, sy - 0.35, z], [xo, sy - drop - 0.35, z], [xo, sy - drop, z], [x, sy, z], LOG, [0, 0, z === za ? -1 : 1]);
      }
      const n = Math.max(1, Math.round((zb - za) / 8));
      for (let i = 0; i <= n; i++) {
        const z = za + 0.5 + ((zb - za - 1) * i) / n;
        b.box(x + dir * (out - 0.5), foot, z, 0.7, sy - drop - 0.35 - foot, 0.7, LOG, { top: false });
      }
    };
    skirt(HALL.x0 - 0.15, HALL.z0 + 1, HALL.z1 - 1, -1);
    skirt(HALL.x1 + 0.15, WING.z1 + 0.6, HALL.z1 - 1, 1);
    skirt(HALL.x1 + 0.15, HALL.z0 + 1, WING.z0 - 0.6, 1);
    // entrance canopy on the north-west gable
    b.box(hx, 4.6, HALL.z1 + 2.5, 9, 0.5, 5, ROOF, { bottom: LOG });
    for (const sx of [-1, 1]) b.box(hx + sx * 4, foot, HALL.z1 + 4.6, 0.6, 4.6 - foot, 0.6, LOG, { top: false });
    for (const sx of [-1, 1]) b.light(hx + sx * 4, 4.2, HALL.z1 + 4.6, LAMP, 2.4);
  }
  b.restore();
  return eave + rise;
}

/** Tower positions and rope heights along a lift: towers raised wherever the rope would clip the ground. */
function liftLine(L, T) {
  const a = (L.brg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dz = -Math.cos(a);
  const n = Math.max(3, Math.round(L.len / SPAN));
  const st = [];
  for (let i = 0; i <= n; i++) {
    const s = (L.len * i) / n;
    const x = L.x + dx * s;
    const z = L.z + dz * s;
    st.push({ s, x, z, g: T(x, z), h: i === 0 || i === n ? 4.6 : 10 });
  }
  for (let it = 0; it < 4; it++) {
    for (let i = 0; i < n; i++) {
      const p = st[i];
      const q = st[i + 1];
      let need = 0;
      for (let k = 1; k < 8; k++) {
        const f = k / 8;
        const rope = p.g + p.h + (q.g + q.h - p.g - p.h) * f - 4 * 1.2 * f * (1 - f);
        const ground = T(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f);
        need = Math.max(need, ground + CLEAR - rope);
      }
      if (need > 0) {
        if (i > 0) p.h = Math.min(22, p.h + need);
        if (i + 1 < n) q.h = Math.min(22, q.h + need);
      }
    }
  }
  return { a, dx, dz, st };
}

function terminal(b, g, top, far) {
  // bull-wheel housing on two portal frames, rope at `top` above the ground
  const y = g + top - 1.7;
  b.box(0, y, 0, 7.6, 3.0, 13, LIFT_GREEN, { bottom: 0x2a3a30, top: 0xd8dcd8 });
  if (!far) {
    for (const z of [-4, 4]) for (const sx of [-1, 1]) b.box(sx * 2.6, g - 1, z, 0.6, y - g + 1, 0.6, TOWER, { top: false });
    b.box(-6.5, g - 0.5, 3, 3.2, 3.3, 3.2, 0xc9c3b4, { top: 0x3b3f44 }); // operator hut
    b.light(-6.5, g + 3.4, 1.2, LAMP, 2.2);
  }
}

function tower(b, g, top, far) {
  b.cylinder(0, g - 1, 0, 0.5, 0.36, top + 1 - 0.6, TOWER, { n: far ? 4 : 6, smooth: false });
  b.box(0, g + top - 0.6, 0, 2 * ROPE_HALF + 1.2, 0.6, 0.7, TOWER);
  if (!far) {
    for (const sx of [-1, 1]) b.box(sx * ROPE_HALF, g + top - 0.25, 0, 0.5, 0.35, 2.6, 0x55595e, { bottom: true });
  }
}

function chair(b, p, side, far) {
  // hanger + quad seat, facing down the hill on the up line
  const [x, y, z] = p;
  b.box(x, y - 2.7, z, 0.12, 2.6, 0.12, CHAIR, { top: false });
  b.box(x, y - 3.4, z, 2.4, 0.18, 0.75, CHAIR, { bottom: true });
  if (!far) b.box(x, y - 3.25, z + side * 0.36, 2.4, 0.9, 0.12, CHAIR);
}

function lift(b, L, T, far) {
  const { a, st } = liftLine(L, T);
  const n = st.length - 1;
  // stations live in the lift's own frame: -z uphill, +x right
  const local = (p) => {
    const ux = p.x - L.x;
    const uz = p.z - L.z;
    return [ux * Math.cos(a) + uz * Math.sin(a), -ux * Math.sin(a) + uz * Math.cos(a)];
  };
  b.save().translate(L.x, 0, L.z).yaw(a);
  const ropes = [[], []];
  st.forEach((p, i) => {
    const [, lz] = local(p);
    b.save().translate(0, 0, lz);
    if (i === 0 || i === n) terminal(b, p.g, p.h, far);
    else if (!far || i % 2 === 0) tower(b, p.g, p.h, far);
    if (i > 0 && i < n) b.light(0, p.g + p.h + 0.6, 0.6, FLOOD, far ? 7 : 4, { kind: 'night' });
    b.restore();
    ropes[0].push([-ROPE_HALF, p.g + p.h - 0.15, lz]);
    ropes[1].push([ROPE_HALF, p.g + p.h - 0.15, lz]);
  });
  b.light(0, st[n].g + st[n].h + 3, local(st[n])[1], RED, far ? 6 : 3, { kind: 'blink', period: 2.4 });
  for (const rope of ropes) {
    for (let i = 0; i < n; i++) {
      const p = rope[i];
      const q = rope[i + 1];
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 1.2, (p[2] + q[2]) / 2];
      b.tube(p, m, far ? 0.14 : 0.07, CABLE, { n: 3 });
      b.tube(m, q, far ? 0.14 : 0.07, CABLE, { n: 3 });
    }
  }
  if (!far) {
    // chairs spread along both lines (up line on the right)
    const total = L.chairs;
    for (let side = 0; side < 2; side++) {
      for (let k = 0; k < total; k++) {
        const f = (k + 0.5 + side * 0.5) / (total + 0.5);
        const fi = f * n;
        const i = Math.min(n - 1, Math.floor(fi));
        const t = fi - i;
        const p = ropes[side][i];
        const q = ropes[side][i + 1];
        const y = p[1] + (q[1] - p[1]) * t - 4 * 1.2 * t * (1 - t);
        chair(b, [p[0], y, p[2] + (q[2] - p[2]) * t], side ? -1 : 1, far);
      }
    }
  }
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  const T = terrain(ctx);
  lodge(b, ctx, T, far);
  b.bakeAO({ ground: 0, height: 6, base: 0.72 });
  b.ao = false;
  for (const L of LIFTS) lift(b, L, T, far);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1100,
  far: (ctx) => construct(ctx, true),
};

/** rebuilt when the terrain arrives (towers follow it) or the replace flag changes */
export function signature(ctx) {
  const T = terrain(ctx);
  return (ctx.landmark?.replace ? 'r' : 'e') + LIFTS.map((L) => Math.round(T(L.x + Math.sin((L.brg * Math.PI) / 180) * L.len, L.z))).join(',');
}

export function colliders(ctx) {
  const ring = [[HALL.x0, HALL.z0], [HALL.x1, HALL.z0], [HALL.x1, WING.z0], [WING.x1, WING.z0], [WING.x1, WING.z1],
    [HALL.x1, WING.z1], [HALL.x1, HALL.z1], [HALL.x0, HALL.z1]].map(([x, z]) => hallToLocal(x, z));
  const out = polyCollider(ring, -3, 8);
  const T = terrain(ctx);
  for (const L of LIFTS) {
    const { a, st } = liftLine(L, T);
    st.forEach((p, i) => {
      const end = i === 0 || i === st.length - 1;
      out.push(...boxCollider(p.x, p.z, end ? 7.6 : 1.0, end ? 13 : 1.0, p.g - 1, p.g + 4, -a));
    });
  }
  return out;
}

export const beacon = { x: 0, y: 30, z: 0 };
