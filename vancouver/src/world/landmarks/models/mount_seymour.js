// Mount Seymour ski area: the base at the end of Mount Seymour Road, ~1,000 m up. The parking lots
// and the small generic buildings come from the map; this model adds what says "ski hill": the
// Mystery Peak Express chairlift (bottom terminal with its bullwheel, a line of steel towers with
// cross-arms, haul rope and chairs climbing 640 m north up the slope), a brown timber day lodge with
// a steep roof, floodlight poles for night skiing along the run, and a trail-map board.
//
// Frame: world axes (no `yaw` export). The bottom terminal stands on part
// mystery_peak_express_base (local -20.7, -117.9); the lift climbs on bearing LIFT_BEARING. Every
// tower, pole and building is seated with ctx.heightAt (flat in the viewer).
import { Builder, boxCollider, circleCollider, polyCollider } from '../kit.js';

export const id = 'mount_seymour';

const STEEL = 0x7f868b;
const STEEL_DARK = 0x4f5559;
const ROPE = 0x34373a;
const CHAIR = 0x2b4f8c;
const SEAT = 0x1d1f22;
const TIMBER = 0x5d412c;
const TIMBER_DARK = 0x3f2c1f;
const ROOF = 0x7a2f25;
const STONE = 0x85817a;
const BOARD = 0x2f5d3a;
const WARM = [1.0, 0.84, 0.58];
const FLOOD = [1.0, 0.96, 0.86];

const BASE = [-20.7, -117.9];
const LIFT_BEARING = (348 * Math.PI) / 180;
const LIFT_LEN = 640;
const TOWER_STEP = 64;
const TOWER_H = 10;
const ROPE_HALF = 2.4; // up and down ropes each side of the line
const CHAIR_STEP = 32;
const LODGE = { x: 52, z: -72, w: 34, d: 16, rot: 0.55 };
/** timber base shed of the bottom terminal: the generic building's outline (cleared) grown 0.3 m */
const SHED = [[-20.4, -107.5], [-13.3, -124.3], [-14.8, -125.8], [-18.9, -127.6], [-21.2, -127.6], [-28.4, -110.8]];
const SHED_H = 3.4;

const ground = (ctx, x, z) => (ctx.world ? ctx.heightAt(x, z) : 0);

/** polygon moved outwards by d (mitred corners) */
function grow(poly, d) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const sg = area > 0 ? 1 : -1;
  const nrm = (p, q) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(sg * (q[1] - p[1])) / l, (-sg * (q[0] - p[0])) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i + n - 1) % n], p);
    const c = nrm(p, poly[(i + 1) % n]);
    const k = d / Math.max(0.3, 1 + a[0] * c[0] + a[1] * c[1]);
    return [p[0] + (a[0] + c[0]) * k, p[1] + (a[1] + c[1]) * k];
  });
}

function lineAt(s, off = 0) {
  const ux = Math.sin(LIFT_BEARING);
  const uz = -Math.cos(LIFT_BEARING);
  return [BASE[0] + ux * s - uz * off, BASE[1] + uz * s + ux * off];
}

function terminal(b, ctx) {
  const g = ground(ctx, BASE[0], BASE[1]);
  // base shed under the bullwheel (walls down to the lowest corner on the slope), low hipped roof
  let gs = g;
  for (const [x, z] of SHED) gs = Math.min(gs, ground(ctx, x, z));
  b.prism(SHED, gs - 1.5, g + SHED_H, TIMBER, { top: false });
  b.prism(grow(SHED, 0.4), g + SHED_H, g + SHED_H + 0.9, ROOF, { taper: 0.7, bottom: TIMBER_DARK });
  b.save().translate(BASE[0], g, BASE[1]).yaw(LIFT_BEARING);
  // bullwheel housing on a steel portal, the loading ramp under it
  for (const sx of [-1, 1]) b.box(sx * 3.4, -1.5, 2, 0.8, 7.5, 0.8, STEEL);
  b.box(0, 6, 2, 8.4, 1.6, 3.0, STEEL_DARK, { bottom: true });
  b.cylinder(0, 7.6, 2, ROPE_HALF + 0.4, ROPE_HALF + 0.4, 0.5, STEEL, { n: 12 });
  b.box(0, 8.1, 4.5, 4, 1.4, 6, 0xd6d2c6);
  b.box(0, -0.8, -4, 7, 1.2, 8, 0x9c968c);
  // operator hut
  b.box(6, -1, 6, 3.2, 3.8, 3.2, TIMBER);
  b.hip(6, 2.8, 6, 3.8, 1.2, 3.8, ROOF, { ridge: 0 });
  b.light(6, 2.4, 4.3, WARM, 2.4);
  b.restore();
  return g + 7.6 + 0.25;
}

function liftLine(b, ctx, far) {
  const y0 = terminal(b, ctx);
  const pts = [{ s: 0, y: y0 }];
  for (let s = TOWER_STEP; s <= LIFT_LEN; s += TOWER_STEP) {
    const [x, z] = lineAt(s);
    const g = ground(ctx, x, z);
    pts.push({ s, y: g + TOWER_H, g });
    b.save().translate(x, g, z).yaw(LIFT_BEARING);
    b.cylinder(0, -1.5, 0, 0.42, 0.33, TOWER_H + 0.9, STEEL, { n: 6 }); // ends under the cross-arm (no faces in its planes)
    b.box(0, TOWER_H - 0.6, 0, 2 * ROPE_HALF + 1.6, 0.6, 0.6, STEEL_DARK, { bottom: true });
    if (!far) for (const sx of [-1, 1]) b.box(sx * ROPE_HALF, TOWER_H - 0.15, 0, 0.5, 0.35, 3.2, STEEL_DARK);
    b.restore();
  }
  // ropes: straight between sheave trains (the real ones sag a little; at this tower spacing it reads)
  for (const side of [-1, 1]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = lineAt(pts[i].s, side * ROPE_HALF);
      const c = lineAt(pts[i + 1].s, side * ROPE_HALF);
      b.tube([a[0], pts[i].y, a[1]], [c[0], pts[i + 1].y, c[1]], far ? 0.25 : 0.07, ROPE, { n: 3 });
    }
  }
  // chairs on both ropes (up-going side carries skiers facing uphill: no figures, just chairs)
  const ropeY = (s) => {
    let i = 0;
    while (i < pts.length - 2 && pts[i + 1].s < s) i++;
    const u = (s - pts[i].s) / (pts[i + 1].s - pts[i].s);
    return pts[i].y + (pts[i + 1].y - pts[i].y) * u;
  };
  if (!far) {
    for (const side of [-1, 1]) {
      for (let s = 14 + (side > 0 ? CHAIR_STEP / 2 : 0); s < LIFT_LEN - 8; s += CHAIR_STEP) {
        const [x, z] = lineAt(s, side * ROPE_HALF);
        const y = ropeY(s);
        b.save().translate(x, y, z).yaw(LIFT_BEARING);
        b.box(0, -2.6, 0, 0.1, 2.6, 0.1, STEEL_DARK);
        b.box(0, -2.75, 0, 2.6, 0.18, 0.7, SEAT);
        b.box(0, -2.6, 0.38, 2.6, 0.9, 0.12, CHAIR);
        b.box(0, -2.0, -0.55, 2.4, 0.08, 0.08, STEEL_DARK);
        b.restore();
      }
    }
  }
  // night-skiing floodlights along the run, west of the lift
  for (let s = 40; s <= LIFT_LEN; s += far ? 120 : 60) {
    const [x, z] = lineAt(s, -28);
    const g = ground(ctx, x, z);
    if (!far) {
      b.cylinder(x, g - 1, z, 0.2, 0.13, 13, STEEL_DARK, { n: 4 });
      b.box(x, g + 12, z, 1.6, 0.5, 0.5, STEEL_DARK, { rotY: LIFT_BEARING });
    }
    b.light(x, g + 12.6, z, FLOOD, far ? 14 : 7);
  }
}

function lodge(b, ctx) {
  const L = LODGE;
  let gmin = 0;
  const c = Math.cos(L.rot);
  const s = Math.sin(L.rot);
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = (dx * L.w) / 2;
    const z = (dz * L.d) / 2;
    gmin = Math.min(gmin, ground(ctx, L.x + x * c + z * s, L.z - x * s + z * c) - ground(ctx, L.x, L.z));
  }
  const g = ground(ctx, L.x, L.z);
  b.save().translate(L.x, g, L.z).rotateY(L.rot);
  b.box(0, gmin - 2, 0, L.w, 1.2 - gmin + 2, L.d, STONE, { top: false });
  b.box(0, 1.2, 0, L.w, 4.6, L.d, TIMBER, { top: false });
  b.gable(0, 5.8, 0, L.w + 1.6, 6.5, L.d + 2.4, ROOF, { axis: 'x', end: TIMBER_DARK, overhang: 0.4 });
  b.windowWall([-L.w / 2 + 1, L.d / 2], [L.w / 2 - 1, L.d / 2], 1.8, 5.2, TIMBER_DARK, { style: 'curtain', cols: 12, rows: 1, lit: 0.8 });
  b.windowWall([L.w / 2 - 1, -L.d / 2], [-L.w / 2 + 1, -L.d / 2], 1.8, 5.2, TIMBER_DARK, { style: 'punched', cols: 8, rows: 1, lit: 0.6 });
  b.box(-L.w / 2 + 5, 5, -2, 2.2, 8.5, 2.2, STONE); // chimney through the roof
  for (const x of [-10, 0, 10]) b.light(x, 4.6, L.d / 2 + 1.2, WARM, 2.6);
  b.restore();
  // trail-map board by the lift
  const bx = BASE[0] + 14;
  const bz = BASE[1] + 16;
  const gb = ground(ctx, bx, bz);
  for (const sx of [-1, 1]) b.box(bx + sx * 1.8, gb - 0.5, bz, 0.25, 3.4, 0.25, TIMBER_DARK);
  b.box(bx, gb + 1.2, bz, 4.2, 2.0, 0.2, BOARD);
}

function construct(ctx, far) {
  const b = new Builder();
  if (!far) lodge(b, ctx);
  else {
    const L = LODGE;
    const g = ground(ctx, L.x, L.z);
    b.box(L.x, g - 2, L.z, L.w, 7.8, L.d, TIMBER, { rotY: L.rot });
    b.save().translate(L.x, 0, L.z).rotateY(L.rot);
    b.gable(0, g + 5.8, 0, L.w + 1.6, 6.5, L.d + 2.4, ROOF, { axis: 'x', end: TIMBER_DARK });
    b.restore();
  }
  b.bakeAO({ ground: ground(ctx, LODGE.x, LODGE.z), height: 4, base: 0.75 });
  b.ao = false;
  liftLine(b, ctx, far);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 800,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  return ctx.world ? String(Math.round(ground(ctx, BASE[0], BASE[1]))) : 'viewer';
}

export function colliders(ctx) {
  const L = LODGE;
  const g = ground(ctx, L.x, L.z);
  const out = boxCollider(L.x, L.z, L.w, L.d, g - 2, g + 5.8, L.rot);
  for (let s = TOWER_STEP; s <= LIFT_LEN; s += TOWER_STEP) {
    const [x, z] = lineAt(s);
    const gt = ground(ctx, x, z);
    out.push(...circleCollider(x, z, 0.45, gt - 1.5, gt + 4, 6));
  }
  const gb = ground(ctx, BASE[0], BASE[1]);
  out.push(...boxCollider(BASE[0], BASE[1], 8.4, 9, gb - 1.5, gb + 4, -LIFT_BEARING));
  out.push(...polyCollider(SHED, gb - 1.5, gb + SHED_H));
  return out;
}

export const beacon = { x: BASE[0], y: 24, z: BASE[1] };
