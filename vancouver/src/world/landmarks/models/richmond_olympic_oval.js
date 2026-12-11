// Richmond Olympic Oval (2008, 2010 Winter Olympics speed skating), River Road on the Fraser.
// A 214 x 110 m hall under one long arched "wave" roof that peaks 28.5 m above the ground,
// glazed walls, and a row of massive sloping concrete buttresses along the river (north) side.
// Building with `replace: true` (about 1,500 triangles, far LOD about 250).
//
// Measured from work/landmark_ref/richmond_olympic_oval.{png,json}: the wall polygon is the Overture
// footprint (local metres, +x east, +z south); the hall axis runs along bearing 80 deg. In the axis
// frame (u along 80 deg, v across towards 170 deg) the walls span u -107..107, v -54..52, the
// buttresses ("roof" parts) stand at v = -58 every 14.3 m (14 of them, LiDAR 14-18 m) plus three on
// the south entrance block, and the LiDAR section across the axis gives the roof arch: 15 m at the
// north eave, 28.5 m at v = -6, 21 m at the south eave.
import { Builder, polyCollider, boxCollider, shade } from '../kit.js';

export const id = 'richmond_olympic_oval';
// no `yaw` export: the footprint is pasted in world orientation; the roof uses b.yaw(AXIS) itself

const AXIS = (80 * Math.PI) / 180;
const CONCRETE = 0xc4c2bc;
const GLASS_FRAME = 0x8d9a9e;
const ROOF = 0xb3b8bb;
const SOFFIT = 0xb08458; // the pine-beetle wood of the roof underside, visible under the eaves
const INFILL = 0x6b8c94; // glazed end walls and clerestory under the arch
const PODIUM_ROOF = 0x8e9194;
const HALL_GLOW = [0.42, 0.38, 0.28];
const LAMP = [1.0, 0.9, 0.7];

const FOOT = -3; // walls run below the floodplain ground
const WALL_TOP = 13;
const ROOF_T = 1.3; // roof slab thickness
const U_ROOF = 111; // half length of the roof (4 m overhang at each end)
const U_HALL = 104; // half length of the glazed infill under it
const V_N = -60; // north eave (6 m overhang over the buttresses)
const V_PEAK = -6;
const V_S = 55;
const Y_N = 14.6;
const Y_PEAK = 28.6;
const Y_S = 20.5;
/** buttress stations along the axis (the 14 north "roof" parts of the sheet) */
const BUTTRESS_U = Array.from({ length: 14 }, (_, k) => -93.7 + 14.31 * k);

// Overture footprint of the Oval (simplified to ~1 m); the access road that ends at the west wall (local z ~7)
// ends in a 4.3 m deep loading bay instead of in the wall
const FOOTPRINT = [[89.3, -68.5], [87, -71], [-8.6, -53.6], [-95.7, -37.8], [-108.1, -33.2], [-103.3, -5.9], [-108.4, -4.1],
  [-108, 3.4], [-103.4, 3.4], [-103.4, 11], [-107.4, 11], [-106.2, 17.5], [-98, 45.2], [-94.2, 57.9], [-92.4, 57.6], [-90.2, 68.9], [22.5, 48.4], [25.1, 58.4],
  [65.7, 50.8], [64, 40.4], [105.5, 32.4], [106.7, 21.7], [104.1, -24.8], [100.1, -40.7], [94.7, -39.5], [92.1, -50.9]];

/** roof top height across the hall (v in the axis frame) */
function arch(v) {
  if (v <= V_PEAK) {
    const t = Math.max(0, (v - V_N) / (V_PEAK - V_N));
    return Y_N + (Y_PEAK - Y_N) * Math.sin((t * Math.PI) / 2);
  }
  const t = Math.min(1, (v - V_PEAK) / (V_S - V_PEAK));
  return Y_PEAK - (Y_PEAK - Y_S) * t * t;
}

/** world-frame local point of axis coordinates (u, v) */
function axisPoint(u, v) {
  return [u * Math.sin(AXIS) + v * Math.cos(AXIS), -u * Math.cos(AXIS) + v * Math.sin(AXIS)];
}

/** arched roof slab: silver top, wood soffit, fascia edges; in the axis frame (x = v, z = -u) */
function roof(b, segs) {
  const vs = [];
  for (let i = 0; i <= segs; i++) vs.push(V_N + ((V_S - V_N) * i) / segs);
  for (let i = 0; i < segs; i++) {
    const v0 = vs[i];
    const v1 = vs[i + 1];
    const a0 = arch(v0);
    const a1 = arch(v1);
    const nx = -(a1 - a0);
    const ny = v1 - v0;
    const panel = shade(ROOF, i % 2 ? 0.95 : 1.0);
    b.quad([v0, a0, U_ROOF], [v1, a1, U_ROOF], [v1, a1, -U_ROOF], [v0, a0, -U_ROOF], panel, { out: [nx, ny, 0] });
    b.quad([v0, a0 - ROOF_T, U_ROOF], [v1, a1 - ROOF_T, U_ROOF], [v1, a1 - ROOF_T, -U_ROOF], [v0, a0 - ROOF_T, -U_ROOF], SOFFIT, { out: [-nx, -ny, 0] });
    for (const s of [-1, 1]) {
      b.quad([v0, a0 - ROOF_T, s * U_ROOF], [v1, a1 - ROOF_T, s * U_ROOF], [v1, a1, s * U_ROOF], [v0, a0, s * U_ROOF], CONCRETE, { out: [0, 0, s] });
    }
  }
  for (const [v, s] of [[V_N, -1], [V_S, 1]]) {
    const a = arch(v);
    b.quad([v, a - ROOF_T, U_ROOF], [v, a, U_ROOF], [v, a, -U_ROOF], [v, a - ROOF_T, -U_ROOF], CONCRETE, { out: [s, 0, 0] });
  }
}

/** glazed volume under the arch, between the wall tops and the roof soffit */
function infill(b, segs, lit) {
  const prof = [];
  const v0 = -53.6;
  const v1 = 51;
  prof.push([v1, WALL_TOP - 1]);
  prof.push([v0, WALL_TOP - 1]);
  for (let i = 0; i <= segs; i++) {
    const v = v0 + ((v1 - v0) * i) / segs;
    prof.push([v, arch(v) - ROOF_T + 0.3]);
  }
  b.extrudeXY(prof, -U_HALL, U_HALL, INFILL, lit ? { emissive: HALL_GLOW } : {});
}

function buttresses(b, far) {
  const wedge = (u, vWall, vFoot, yTop, w) => {
    b.save().translate(0, 0, -u);
    const s = Math.sign(vFoot - vWall);
    b.extrudeXY([[vWall - s * 0.5, FOOT], [vFoot, FOOT], [vFoot, 0.9], [vWall + s * 3.2, yTop], [vWall - s * 0.5, yTop]], -w / 2, w / 2, CONCRETE);
    b.restore();
  };
  for (const u of BUTTRESS_U) wedge(u, -54, -64.5, arch(-57) - ROOF_T + 0.2, far ? 2.6 : 2.2);
  if (!far) for (const u of [20.7, 35.3, 49.6]) wedge(u, 61.5, 68, 12.2, 2.0);
}

/**
 * Terrain-following ground storey: every wall of poly is cut into pieces over which the ground varies by at most
 * ~1.5 m; each piece is a wall quad from 0.5 m under the lowest ground along it up to yTop, and gets its window
 * bands from bands[k].fn(highest ground along it) -> [y0, y1, rows] | null (walls at least bands[k].minLen long).
 * The caller draws the rest of the wall from yTop up. skip(i): leave out edge i -> i + 1 entirely.
 */
function groundStorey(b, ctx, poly, yTop, color, bands, skip) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const ccw = area < 0; // same rule as kit windowRing: a -> c seen from outside, a on the left
  for (let i = 0; i < n; i++) {
    if (skip && skip(i)) continue;
    const p = ccw ? poly[i] : poly[(i + 1) % n];
    const q = ccw ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    const nx = -(q[1] - p[1]) / len;
    const nz = (q[0] - p[0]) / len;
    const ns = Math.max(2, Math.ceil(len / 2));
    const g = [];
    for (let j = 0; j <= ns; j++) g.push(ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / ns, p[1] + ((q[1] - p[1]) * j) / ns));
    const k = Math.min(8, Math.max(1, Math.ceil((Math.max(...g) - Math.min(...g)) / 1.5)));
    for (let m = 0; m < k; m++) {
      const gs = g.slice(Math.floor((ns * m) / k), Math.ceil((ns * (m + 1)) / k) + 1);
      const a = [p[0] + ((q[0] - p[0]) * m) / k, p[1] + ((q[1] - p[1]) * m) / k];
      const c = [p[0] + ((q[0] - p[0]) * (m + 1)) / k, p[1] + ((q[1] - p[1]) * (m + 1)) / k];
      const yb = Math.min(...gs) - 0.5;
      if (yTop > yb) b.quad([a[0], yb, a[1]], [c[0], yb, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      bands.forEach((bd, bi) => {
        if (len < (bd.minLen ?? 3)) return;
        const r = bd.fn(Math.max(...gs));
        if (!r) return;
        const cols = Math.max(1, Math.round(len / k / (bd.bay ?? 3.2)));
        b.windowWall(a, c, r[0], r[1], bd.color, { ...bd, cols, rows: r[2], seed: (bd.seed ?? 0) + i * 7 + m + bi });
      });
    }
  }
}

function body(b, detailed, ctx) {
  if (!detailed) {
    b.prism(FOOTPRINT, FOOT, WALL_TOP, CONCRETE, { top: PODIUM_ROOF });
    return;
  }
  // the dike side (north-west) is up to 3.5 m above the origin: walls per piece from under the ground there,
  // both glazing bands from just above it; then the flat roof (zero-height prism = its cap only)
  groundStorey(b, ctx, FOOTPRINT, WALL_TOP, CONCRETE, [
    { color: GLASS_FRAME, style: 'curtain', bay: 3.4, lit: 0.8, minLen: 6, fn: (gm) => [Math.max(0.6, gm + 0.4), Math.max(0.6, gm + 0.4) + 4.6, 1] },
    { color: GLASS_FRAME, style: 'curtain', bay: 4.2, lit: 0.55, minLen: 6, seed: 30, fn: (gm) => {
      const y0 = Math.max(6.4, gm + 5.8);
      return 11.6 - y0 >= 3 ? [y0, 11.6, 11.6 - y0 > 4 ? 2 : 1] : null;
    } },
  ]);
  b.prism(FOOTPRINT, WALL_TOP, WALL_TOP, CONCRETE, { top: PODIUM_ROOF });
}

export function build(ctx) {
  const b = new Builder();
  body(b, true, ctx);
  b.save().yaw(AXIS);
  buttresses(b, false);
  b.restore();
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });

  b.ao = false;
  b.save().yaw(AXIS);
  infill(b, 12, true);
  roof(b, 14);
  b.restore();

  // eave lamps along the north (river) side and over the south entrance
  for (let k = -5; k <= 5; k++) {
    const [x, z] = axisPoint(k * 19, V_N + 0.6);
    b.light(x, Y_N - ROOF_T - 0.4, z, LAMP, 3.2);
  }
  for (let k = -3; k <= 3; k++) {
    const [x, z] = axisPoint(35 + k * 6, 63);
    b.light(x, 4.2, z, LAMP, 2.6);
  }
  return b.toObject(id);
}

export const lod = {
  distance: 1200,
  far() {
    const b = new Builder();
    body(b, false);
    b.save().yaw(AXIS);
    buttresses(b, true);
    b.restore();
    b.bakeAO({ ground: 0, height: 10, base: 0.72 });
    b.ao = false;
    b.save().yaw(AXIS);
    infill(b, 4, true);
    roof(b, 6);
    b.restore();
    return b.toObject(id + ':far');
  },
};

/** rebuilt when the terrain under the walls arrives (the window bands follow it) */
export function signature(ctx) {
  let m = -Infinity;
  for (const p of FOOTPRINT) m = Math.max(m, ctx.heightAt(p[0], p[1]));
  return String(Math.round(m * 2));
}

export function colliders() {
  const out = polyCollider(FOOTPRINT, FOOT, WALL_TOP);
  for (const u of BUTTRESS_U) {
    const [cx, cz] = axisPoint(u, -59.5);
    out.push(...boxCollider(cx, cz, 10, 2.2, FOOT, 8, -AXIS));
  }
  return out;
}
export const beacon = { x: 0, y: 38, z: 0 };
