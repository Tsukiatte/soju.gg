// Sylvia Hotel (1912), 1154 Gilford St at Beach Ave, English Bay: the eight-storey red-brown brick and
// terracotta hotel half buried in Virginia creeper. Modelled from memory (no footprint in the generic
// data: the site is open ground in the game): a 30 x 34 m block, shallow projecting window bays on the
// Beach Ave and Gilford fronts, cream terracotta base, string course and cornice, a rear light court,
// a small roof penthouse, and the creeper: overlapping patches of different widths and heights in three
// greens with a touch of autumn red, thick at the ground and thinning towards the cornice, on the faces
// that look out over English Bay. The game has no Beach Ave here, so a paved forecourt and a low clipped
// hedge run along the two street fronts to seat the hotel on its lot.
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
const IVY = [0x355f22, 0x4a7a2c, 0x5e8b34, 0x2c5320, 0x44702a];
const IVY_RED = [0x8a3324, 0xa0462a];
const HEDGE = 0x2f5626;
const HEDGE_TOP = 0x3d6a2f;
const PAVING = 0xa8a195;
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
// the cornice follows UPPER, 0.45 m proud (so it does not bridge the light court)
const CORN = [[-HW - 0.45, -HD - 0.45], [-4.05, -HD - 0.45], [-4.05, -8.95], [4.05, -8.95], [4.05, -HD - 0.45],
  [HW + 0.45, -HD - 0.45], [HW + 0.45, HD + 0.45], [-HW - 0.45, HD + 0.45]];
const BAYS_FRONT = [-9.5, 0, 9.5]; // x of the bays on the Beach Ave front (+z)
const BAYS_SIDE = [-8, 4]; // z of the bays on the Gilford front (-x)
const BAY_W = 4.6;
const BAY_D = 0.8;
const ENTRY_Z = -1.5; // Gilford St entrance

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

/** windowWall turned to face `out` ([nx, nz]) whatever order the two ends come in */
function win(b, a, c, out, y0, y1, color, o) {
  const ok = -(c[1] - a[1]) * out[0] + (c[0] - a[0]) * out[1] > 0;
  b.windowWall(ok ? a : c, ok ? c : a, y0, y1, color, o);
}

/**
 * Terrain-following ground storey: on each wall of the block, pieces (at most `seg` m long) from 1.45 m under
 * the ground up to yTop. Returns the pieces {a, b, ha, hb, len, n} (a -> b as seen from outside).
 */
function plinth(b, hAt, yTop, color, seg = 5) {
  const out = [];
  const walls = [[[-HW, HD], [HW, HD], [0, 1]], [[HW, HD], [HW, -HD], [1, 0]], [[HW, -HD], [-HW, -HD], [0, -1]], [[-HW, -HD], [-HW, HD], [-1, 0]]];
  for (const [p, q, n] of walls) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const k = Math.max(1, Math.ceil(len / seg));
    for (let j = 0; j < k; j++) {
      const a = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const c = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const ha = hAt(a[0], a[1]);
      const hc = hAt(c[0], c[1]);
      b.quad([a[0], ha - 1.45, a[1]], [c[0], hc - 1.45, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [n[0], 0, n[1]] });
      out.push({ a, b: c, ha, hb: hc, len: len / k, n });
    }
  }
  return out;
}

/**
 * Virginia creeper on one wall, from a to c, outward normal n: overlapping patches (thin slabs). Three layers:
 * a wide, dense mass climbing from the ground, narrower patches over the middle floors, and a few tongues
 * reaching towards the cornice. density scales the patch count; the patches thin out with height.
 * avoid = [s0, s1]: a stretch of the wall (metres from a) kept clear up to 5 m (a door).
 * Depth: each patch sits on its own layer 0.14 m + k * IVY_STEP off the wall; a patch that overlaps another
 * (seen face-on) never shares its layer, so no two patch fronts lie in one plane (no z-fighting).
 */
const IVY_STEP = 0.06;
function ivyWall(b, a, c, n, seed, hAt, top, density, detailed, avoid = null) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const ux = (c[0] - a[0]) / len;
  const uz = (c[1] - a[1]) / len;
  const rot = Math.atan2(-uz, ux); // box width along the wall
  const count = detailed ? Math.max(3, Math.round((len / 1.5) * density)) : 3;
  const th = 0.12;
  const placed = []; // {s0, s1, y0, y1, k} of the patches already emitted
  for (let i = 0; i < count; i++) {
    const k = seed * 1000 + i * 13;
    const layer = detailed ? i % 3 : (i % 3 === 2 ? 1 : 0);
    let w;
    let y0;
    let y1;
    if (layer === 0) {
      w = (detailed ? 2.6 : 6) + 3.4 * rnd(k + 1);
      y1 = 5 + top * 0.42 * rnd(k + 2);
      y0 = null; // from the ground
    } else if (layer === 1) {
      w = 1.6 + 2.6 * rnd(k + 1);
      y0 = 4 + 8 * rnd(k + 3);
      y1 = y0 + 5 + 9 * rnd(k + 2);
    } else {
      w = 0.9 + 1.5 * rnd(k + 1);
      y0 = 9 + (top - 14) * rnd(k + 3);
      y1 = y0 + 2.5 + 5.5 * rnd(k + 2);
    }
    if (y1 > top - 0.4) y1 = top - 0.4 - 0.37 * rnd(k + 6);
    const half = Math.min(w, len) / 2;
    const s = half + (len - 2 * half) * rnd(k + 4);
    if (avoid && (y0 === null || y0 < 5) && s + half > avoid[0] && s - half < avoid[1]) continue;
    const pa = [a[0] + ux * s, a[1] + uz * s];
    if (y0 === null) {
      const e0 = [pa[0] - ux * half, pa[1] - uz * half];
      const e1 = [pa[0] + ux * half, pa[1] + uz * half];
      y0 = Math.min(hAt(e0[0], e0[1]), hAt(e1[0], e1[1]), hAt(pa[0], pa[1])) - 0.3;
    }
    if (y1 - y0 < 1) continue;
    // depth layer: start from the patch's own preferred layer, step out past every overlapping patch's layer
    const busy = new Set(placed.filter((q) => q.s0 < s + half && q.s1 > s - half && q.y0 < y1 && q.y1 > y0).map((q) => q.k));
    let kl = (i * 5 + seed) % 6;
    while (busy.has(kl)) kl++;
    placed.push({ s0: s - half, s1: s + half, y0, y1, k: kl });
    const off = 0.14 + IVY_STEP * kl;
    const cx = pa[0] + n[0] * (off + th / 2);
    const cz = pa[1] + n[1] * (off + th / 2);
    const r = rnd(k + 5);
    const color = r < 0.1 ? IVY_RED[i % 2] : IVY[(i + seed) % IVY.length];
    b.box(cx, y0, cz, 2 * half, y1 - y0, th, color, { rotY: rot, bottom: false });
  }
}

/** a band that follows the ground along a polyline of [x, z] points (paving or hedge) */
function groundStrip(b, hAt, pts, t0, t1, y0, y1, color, o) {
  const P = pts.map(([x, z], i) => {
    // highest ground across the band, so the band never sinks into the slope
    const nb = pts[Math.min(pts.length - 1, i + 1)];
    const pv = pts[Math.max(0, i - 1)];
    const dx = nb[0] - pv[0];
    const dz = nb[1] - pv[1];
    const l = Math.hypot(dx, dz) || 1;
    const rx = -dz / l;
    const rz = dx / l;
    const h = Math.max(hAt(x + rx * t0, z + rz * t0), hAt(x, z), hAt(x + rx * t1, z + rz * t1));
    return [x, h, z];
  });
  b.strip(P, t0, t1, y0, y1, color, o);
}

/** points every ~step m from p to q */
function line(p, q, step) {
  const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
  const out = [];
  for (let i = 0; i <= n; i++) out.push([p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n]);
  return out;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const hAt = (x, z) => ctx.heightAt(x, z);

  // ground storey in terracotta (a plinth that follows the slope), string course, brick above, cornice,
  // parapet with the roof inside
  let pieces = [];
  if (detailed) {
    const yB = Math.max(...FOOT.map(([x, z]) => hAt(x, z))) + 0.6;
    pieces = plinth(b, hAt, yB, TERRA);
    b.prism(FOOT, yB, BASE_TOP, TERRA, { top: false, bottom: false });
  } else {
    b.prism(FOOT, foot, BASE_TOP, TERRA, { top: false });
  }
  b.prism(FOOT, BASE_TOP, BASE_TOP + 0.7, TERRA_DARK, { top: ROOF }); // string course; its top is the light-court floor
  b.prism(UPPER, BASE_TOP + 0.7, BODY_TOP, BRICK, { top: false });
  b.prism(CORN, BODY_TOP, CORNICE_TOP, TERRA, { bottom: TERRA_DARK, top: TERRA_DARK });
  b.prism(UPPER, CORNICE_TOP, PARAPET_TOP, BRICK_DARK, { top: ROOF });
  // penthouse (lift / stair house) and chimney stacks
  b.box(-4, PARAPET_TOP + 0.05, 4, 7, 3.2, 5, BRICK_DARK, { top: TERRA_DARK });
  if (detailed) {
    b.box(9, PARAPET_TOP + 0.05, -12, 1.4, 2.6, 1.4, BRICK_DARK);
    b.box(-10, PARAPET_TOP + 0.05, -13, 1.4, 2.2, 1.4, BRICK_DARK);
  }

  // projecting window bays (brick, terracotta caps) on Beach Ave and Gilford
  for (const x of BAYS_FRONT) {
    b.box(x, BASE_TOP + 0.7, HD + BAY_D / 2 - 0.1, BAY_W, BODY_TOP - BASE_TOP - 0.9, BAY_D + 0.2, BRICK, { top: TERRA });
    if (detailed) win(b, [x - BAY_W / 2 + 0.3, HD + BAY_D], [x + BAY_W / 2 - 0.3, HD + BAY_D], [0, 1], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { cols: 2, rows: 7, lit: 0.45, seed: 3 + x });
  }
  for (const z of BAYS_SIDE) {
    b.box(-HW - BAY_D / 2 + 0.1, BASE_TOP + 0.7, z, BAY_D + 0.2, BODY_TOP - BASE_TOP - 0.9, BAY_W, BRICK, { top: TERRA });
    if (detailed) win(b, [-HW - BAY_D, z - BAY_W / 2 + 0.3], [-HW - BAY_D, z + BAY_W / 2 - 0.3], [-1, 0], BASE_TOP + 1.2, BODY_TOP - 0.5, BRICK, { cols: 2, rows: 7, lit: 0.45, seed: 9 + z });
  }

  if (detailed) {
    // punched windows between the bays on the upper floors, all four sides and the light court
    const up = { style: 'punched', rows: 7, lit: 0.4 };
    const y0 = BASE_TOP + 1.2;
    const y1 = BODY_TOP - 0.5;
    [[-HW + 0.6, -12.1], [-7.0, -2.5], [2.5, 7.0], [12.1, HW - 0.6]].forEach(([x0, x1], i) => win(b, [x0, HD], [x1, HD], [0, 1], y0, y1, BRICK, { ...up, cols: 2, seed: 20 + i }));
    [[HD - 0.6, 6.5], [1.5, -5.5], [-10.5, -HD + 0.6]].forEach(([z0, z1], i) => win(b, [-HW, z0], [-HW, z1], [-1, 0], y0, y1, BRICK, { ...up, cols: 2, seed: 30 + i }));
    win(b, [HW, -HD + 0.6], [HW, HD - 0.6], [1, 0], y0, y1, BRICK, { ...up, cols: 9, seed: 40 });
    win(b, [-HW + 0.6, -HD], [-5, -HD], [0, -1], y0, y1, BRICK, { ...up, cols: 3, seed: 41 });
    win(b, [5, -HD], [HW - 0.6, -HD], [0, -1], y0, y1, BRICK, { ...up, cols: 3, seed: 42 });
    win(b, [-4.5, -HD + 0.5], [-4.5, -9.0], [1, 0], y0, y1, BRICK, { ...up, cols: 2, seed: 43 });
    win(b, [4.5, -HD + 0.5], [4.5, -9.0], [-1, 0], y0, y1, BRICK, { ...up, cols: 2, seed: 44 });
    win(b, [-4.0, -8.5], [4.0, -8.5], [0, -1], y0, y1, BRICK, { ...up, cols: 2, seed: 45 });
    // ground floor: the lounge and lobby windows, one panel per plinth piece, sill above the local ground
    pieces.forEach((p, i) => {
      if (p.n[0] < -0.5 && Math.abs((p.a[1] + p.b[1]) / 2 - ENTRY_Z) < 3) return; // the entrance
      const ys = Math.max(p.ha, p.hb) + 0.5;
      if (BASE_TOP - 0.6 - ys < 1.2) return;
      b.windowWall(p.a, p.b, ys, BASE_TOP - 0.6, TERRA_DARK, { style: p.n[1] > 0.5 ? 'ribbon' : 'punched', cols: 2, rows: 1, lit: 0.75, seed: 50 + i });
    });

    // Gilford St entrance: canopy above the steps (> 3 m, no collider), lit doors
    const hE = hAt(-HW - 0.1, ENTRY_Z);
    b.box(-HW - 1.5, hE + 3.4, ENTRY_Z, 3.2, 0.35, 4.2, BRICK_DARK, { bottom: TERRA_DARK });
    b.box(-HW - 0.08, hE - 0.3, ENTRY_Z, 0.12, 3.5, 2.6, BRICK_DARK, { emissive: DOOR_GLOW });
    b.light(-HW - 2.5, hE + 3.0, ENTRY_Z, WARM, 4);
    b.light(-HW - 2.5, hE + 3.0, ENTRY_Z + 2, WARM, 3);
    // lamps on the forecourt
    for (const x of [-11, 0, 11]) b.light(x, hAt(x, HD + 3.2) + 2.2, HD + 3.2, WARM, 2.5);

    // paved forecourt and a clipped hedge along Beach Ave (+z) and Gilford (-x), gaps at the doors
    const pave = { faces: 'tlr', top: PAVING };
    groundStrip(b, hAt, line([-HW - 3.4, HD + 2.2], [HW + 0.6, HD + 2.2], 3), -1.2, 1.2, -0.6, 0.2, TERRA_DARK, pave);
    groundStrip(b, hAt, line([-HW - 2.2, HD + 1.0], [-HW - 2.2, -HD - 0.5], 3), -1.2, 1.2, -0.6, 0.22, TERRA_DARK, pave);
    const hedge = { faces: 'tlr', caps: true, top: HEDGE_TOP };
    groundStrip(b, hAt, line([-HW - 4.2, HD + 3.9], [-1.6, HD + 3.9], 3), -0.45, 0.45, -0.4, 1.0, HEDGE, hedge);
    groundStrip(b, hAt, line([1.6, HD + 3.9], [HW + 0.6, HD + 3.9], 3), -0.45, 0.45, -0.4, 1.0, HEDGE, hedge);
    groundStrip(b, hAt, line([-HW - 3.9, HD + 3.6], [-HW - 3.9, ENTRY_Z + 2.6], 3), -0.45, 0.45, -0.4, 0.9, HEDGE, hedge);
    groundStrip(b, hAt, line([-HW - 3.9, ENTRY_Z - 2.6], [-HW - 3.9, -HD - 0.5], 3), -0.45, 0.45, -0.4, 0.9, HEDGE, hedge);
  }

  // Virginia creeper, densest on the faces that look out over English Bay (Beach Ave and Gilford)
  ivyWall(b, [-HW, HD], [HW, HD], [0, 1], 1, hAt, BODY_TOP, 1.25, detailed);
  ivyWall(b, [-HW, -HD], [-HW, HD], [-1, 0], 4, hAt, BODY_TOP - 1, 1.1, detailed, [ENTRY_Z + HD - 2.4, ENTRY_Z + HD + 2.4]);
  ivyWall(b, [HW, HD], [HW, -HD], [1, 0], 7, hAt, BODY_TOP - 6, 0.5, detailed);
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
  return String(Math.round(footY(ctx) * 4));
}

export function colliders(ctx) {
  return polyCollider([[-HW - 1, -HD], [HW, -HD], [HW, HD + 1], [-HW - 1, HD + 1]], footY(ctx), 6);
}

export const beacon = { x: 0, y: 34, z: 0 };
