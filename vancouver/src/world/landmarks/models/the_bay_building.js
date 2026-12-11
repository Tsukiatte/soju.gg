// Hudson's Bay department store (1913, Georgia St front 1926-27), Granville St at W Georgia: the
// six-storey cream terracotta store with a giant Corinthian colonnade along the upper floors of its
// W Georgia and Granville fronts. About 1,300 triangles near, ~150 far. No crest or lettering.
// Massing from the generic parts it replaces: the L-shaped block (79 m on W Georgia, 108 m along
// Seymour, the north corner at Granville / Dunsmuir is another building) to a 30 m cornice, a set-back
// attic storey to 36 m and two rooftop plant rooms to 42 m.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia St, -x north-west to Granville St,
// +x south-east to Seymour St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'the_bay_building';
export const yaw = Math.PI / 4;

const TERRA = 0xe1d4b8;
const TERRA_DARK = 0xc9bb9c;
const TRIM = 0xece3cf;
const ROOF = 0x7a7770;
const ATTIC = 0xcfc6b4;
const PLANT = 0x9a968e;
const SHOP = 0x3d3a36;
const CANOPY = 0x4a4640;
const WARM = [1.0, 0.82, 0.55];

const OUTLINE = [[-47.3, 46.9], [32, 46.5], [31.9, -61.9], [-0.6, -61.7], [-0.6, -29.6], [-47.4, -29.4]];
const ATTIC_POLY = [[-19.1, -29.6], [-19.3, -19.6], [-11.9, -20.1], [-12.4, 16.1], [-4.5, 15.8], [-4.9, 28.5], [24.9, 28.4],
  [24.7, 9.9], [28.8, 9.7], [29.4, -5.8], [-3.7, -5.5], [-3.6, -29.6]];
const PLANTS = [[[9.3, 1.3], [1.8, 1.6], [2.2, 10.7], [9.8, 10.3]], [[24.9, 22.8], [24.9, 7.6], [15.6, 8.3], [15.6, 14.4], [8.1, 14.5], [8.3, 23.2]]];
const GEORGIA_Z = 46.7; // front face (mean of the two corners)
const GRANVILLE_X = -47.35;
const SHOP_TOP = 7; // street storey: display windows, stepping with the slope
const PLINTH_TOP = 9.5;
const COL_TOP = 27;
const CORNICE_Y = 29.5;
const CORNICE_TOP = 32;
const ATTIC_TOP = 36;
const PLANT_TOP = 42;
const COL_BAY = 4.8;
const COL_R = 0.7;
const COL_OUT = 1.2; // column centre in front of the wall
const CAN_OUT = 2.2; // canopy depth from the wall

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/**
 * Street storey on a slope: the walls of `poly` run from 1.2 m under the terrain at each corner (sampled
 * every <= 10 m) up to y1, and the shopfront glazing of each piece starts at its own pavement, so the
 * doors step down the hill instead of sinking into it. g: windowWall options + { h, bay, minLen, skip: [edge] }
 * (null: no glazing, one wall piece per edge, for the far LOD).
 */
function streetStorey(b, ctx, poly, y1, color, g) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < poly.length; i++) {
    let a = poly[i];
    let c = poly[(i + 1) % poly.length];
    if (area > 0) [a, c] = [c, a]; // a -> c now runs left to right seen from outside
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const n = g ? Math.max(1, Math.ceil(len / 10)) : 1;
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
      const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
      const hp = ctx.heightAt(p[0], p[1]);
      const hq = ctx.heightAt(q[0], q[1]);
      b.quad([p[0], hp - 1.2, p[1]], [q[0], hq - 1.2, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, { out: [nx, 0, nz] });
      if (!g || len / n < (g.minLen ?? 3) || (g.skip && g.skip.includes(i))) continue;
      const gy0 = Math.max(hp, hq) + 0.3;
      const gy1 = Math.min(y1 - 0.3, gy0 + g.h);
      if (gy1 - gy0 > 1.2) b.windowWall(p, q, gy0, gy1, g.color ?? color, { ...g, cols: Math.max(1, Math.round(len / n / (g.bay ?? 3))), seed: (g.seed ?? 0) + i * 7 + k });
    }
  }
}

const grow = (poly, d) => {
  // outward offset of an axis-aligned-ish polygon: push each vertex along the bisector of its edges
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[(i + 1) % n];
    area += x0 * z1 - x1 * z0;
  }
  const s = area > 0 ? -1 : 1;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n];
    const c = poly[(i + 1) % n];
    const n1 = norm([(p[1] - a[1]) * s, -(p[0] - a[0]) * s]);
    const n2 = norm([(c[1] - p[1]) * s, -(c[0] - p[0]) * s]);
    const m = norm([n1[0] + n2[0], n1[1] + n2[1]]);
    const k = d / Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
};
function norm([x, z]) {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** one Corinthian column: base block, shaft, flared capital */
function column(b, x, z, detailed) {
  if (!detailed) {
    b.box(x, PLINTH_TOP, z, 1.6, COL_TOP - PLINTH_TOP, 1.6, TERRA, { top: false });
    return;
  }
  b.box(x, PLINTH_TOP, z, 1.9, 0.8, 1.9, TRIM, { top: false });
  b.cylinder(x, PLINTH_TOP + 0.8, z, COL_R, COL_R * 0.88, COL_TOP - PLINTH_TOP - 2.0, TERRA, { n: detailed ? 8 : 4, top: false });
  b.box(x, COL_TOP - 1.2, z, 1.4, 1.2, 1.4, TRIM, { taper: 1.35, top: false });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // shopfront storey, plinth band, terracotta body, entablature, heavy cornice
  streetStorey(b, ctx, OUTLINE, SHOP_TOP, TERRA_DARK, detailed ? { h: 4.6, color: SHOP, style: 'ribbon', bay: 5, rows: 1, lit: 0.85, minLen: 3, seed: 1, night: WARM } : null);
  b.prism(OUTLINE, SHOP_TOP, PLINTH_TOP, TERRA_DARK, { top: false });
  b.prism(OUTLINE, PLINTH_TOP, CORNICE_Y, TERRA, { top: false });
  b.prism(grow(OUTLINE, 0.5), COL_TOP, CORNICE_Y, TRIM, { top: false }); // entablature over the columns
  b.prism(grow(OUTLINE, 1.6), CORNICE_Y, CORNICE_TOP, TRIM, { top: ROOF });
  b.prism(ATTIC_POLY, CORNICE_TOP - 0.5, ATTIC_TOP, ATTIC, { top: ROOF });
  for (const p of PLANTS) b.prism(p, ATTIC_TOP - 0.5, PLANT_TOP, PLANT, { top: ROOF });

  if (detailed) {
    // lit display windows, the plain upper floors on the lane sides, recessed glazing behind the colonnade
    b.windowRing(OUTLINE, SHOP_TOP + 0.6, PLINTH_TOP - 0.6, TERRA_DARK, { style: 'punched', bay: 3.2, rows: 1, lit: 0.4, minLen: 10, seed: 3 });
    b.windowRing(OUTLINE, PLINTH_TOP + 1.2, COL_TOP - 0.6, TERRA, { style: 'punched', bay: COL_BAY, rows: 4, lit: 0.35, minLen: 10, seed: 5 });
    b.windowRing(ATTIC_POLY, CORNICE_TOP + 0.5, ATTIC_TOP - 0.8, ATTIC, { style: 'ribbon', bay: 4, rows: 1, lit: 0.25, minLen: 6, seed: 7 });
    // metal canopy over the sidewalk on both fronts, 2 m deep, at least 5.6 m above the pavement (no collider)
    const canopy = (poly) => {
      const cy = Math.max(5.2, ...poly.map(([x, z]) => ctx.heightAt(x, z) + 5.6));
      b.prism(poly, cy, cy + 0.4, CANOPY, { emissive: [0.18, 0.15, 0.1] });
    };
    canopy([[GRANVILLE_X - CAN_OUT, GEORGIA_Z + 0.3], [30, GEORGIA_Z + 0.3], [30, GEORGIA_Z + CAN_OUT], [GRANVILLE_X - CAN_OUT, GEORGIA_Z + CAN_OUT]]);
    canopy([[GRANVILLE_X - CAN_OUT, -27], [GRANVILLE_X - 0.3, -27], [GRANVILLE_X - 0.3, GEORGIA_Z + 0.3], [GRANVILLE_X - CAN_OUT, GEORGIA_Z + 0.3]]);
  }

  // the giant colonnade on W Georgia and Granville
  const geoN = Math.floor((32 - GRANVILLE_X - 3) / COL_BAY);
  const geoStart = (GRANVILLE_X + 32) / 2 - ((geoN - 1) * COL_BAY) / 2;
  const graN = Math.floor((GEORGIA_Z + 29.4 - 3) / COL_BAY);
  const graStart = (GEORGIA_Z - 29.4) / 2 - ((graN - 1) * COL_BAY) / 2;
  const step = detailed ? 1 : 3; // far: plain pilasters, every third column
  for (let i = 0; i < geoN; i += step) column(b, geoStart + i * COL_BAY, GEORGIA_Z + COL_OUT, detailed);
  for (let i = 0; i < graN; i += step) column(b, GRANVILLE_X - COL_OUT, graStart + i * COL_BAY, detailed);
  b.bakeAO({ ground: 0, height: 8, base: 0.75 });

  if (detailed) {
    for (const [x, z] of [[GRANVILLE_X - 1.5, GEORGIA_Z + 1.5], [0, GEORGIA_Z + 1.5], [GRANVILLE_X - 1.5, 8]]) b.light(x, ctx.heightAt(x, z) + 4, z, WARM, 5);
    // floodlit colonnade
    for (const x of [-30, -8, 14]) b.light(x, CORNICE_Y + 0.5, GEORGIA_Z + 2.2, [1.0, 0.9, 0.7], 3.5);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), SHOP_TOP);
}

export const beacon = { x: -8, y: 50, z: 8 };
