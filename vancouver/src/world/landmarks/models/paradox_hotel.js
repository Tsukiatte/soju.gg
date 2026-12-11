// Paradox Hotel Vancouver (2016, Arthur Erickson concept), 1161 W Georgia St: the 63-storey, 188 m
// twisting tower. About 1,900 triangles near, ~200 far.
// Massing from the generic LiDAR parts it replaces (one group, 12 stacked 15 m slices + 2 podium
// parts): every slice is the same rounded-triangle plan (lobes ~18 m from the centre, flats ~13.5 m),
// and the plan turns steadily clockwise (seen from above) by ~46 deg from the ground to the roof.
// Here the plan is the hull of three 8.5 m circles 9.5 m from the centre, cut into 24 slices that
// each turn a little further. The low podium fills the rest of the lot (14 m west part, 10 m east).
// World axes (+x east, +z south), origin = the tower centroid.
import { Builder, polyCollider } from '../kit.js';

export const id = 'paradox_hotel';

const GLASS = 0x9aa7af;
const GLASS_EDGE = 0xc3ccd1;
const GLASS_FLAT = 0x6f7d87;
const ROOF = 0x6d7378;
const PODIUM = 0x4d535a;
const PODIUM_TRIM = 0x8a9096;
const CANOPY = 0x2f3438;
const TOP_GLOW = [0.75, 0.85, 1.0];
const DOOR_GLOW = [0.7, 0.55, 0.32];

// tower plan
const CX = -0.9;
const CZ = 0.8;
const LOBE_D = 9.5; // lobe circle centre from the tower centre
const LOBE_R = 8.5; // lobe circle radius (lobe tip 18 m, flats 13.5 m)
const ARC_PTS = 5; // points per lobe arc
const TWIST0 = 80.2; // lobe bearing (deg, atan2(z, x)) at the ground
const TWIST_PER_M = 0.2456; // deg per metre of height (LiDAR slice fit)
const TOWER_Y0 = 8; // tower walls start inside the podium
const ROOF_Y = 186.5;
const PARAPET_Y = 188;
const SLICES_NEAR = 24;
const SLICES_FAR = 5;
const FIN_SEGS = 12; // straight segments per helical lobe fin (near only)
const FIN = 0xd3dade;

// lot (generic parts, squared up): west podium to 14 m, east wedge to 10 m; they meet inside the tower
// corners: north, west, south, east; the long W -> S2 edge is the W Georgia frontage
const LOT_S = [-18.5, -43.9];
const LOT_W = [-47.1, -15.4];
const LOT_N = [-2.8, 27.3];
const LOT_E = [24.2, -1.4];
const LOT_S2 = LOT_N;
const SPLIT_A = [-7.7, -12.3];
const SPLIT_B = [5.7, 18.3];
const LOT = [LOT_S, LOT_W, LOT_N, LOT_E];
const PODIUM_W = [LOT_S, LOT_W, LOT_N, SPLIT_B, [CX, CZ], SPLIT_A];
const PODIUM_E = [LOT_S, SPLIT_A, [CX, CZ], SPLIT_B, LOT_E];
const PODIUM_W_TOP = 14;
const PODIUM_E_TOP = 10;
const STREET_TOP = 6; // street storey (shopfronts, lobby)
const CANOPY_D = 2.2; // canopy depth out from the wall (the sidewalk here is about 2.4 m)

/** rounded-triangle plan at height y, grown by `grow` metres */
function plan(y, grow = 0) {
  const phi = (TWIST0 + TWIST_PER_M * y) * Math.PI / 180;
  const pts = [];
  for (let k = 0; k < 3; k++) {
    const a = phi + k * 2 * Math.PI / 3;
    const ox = CX + LOBE_D * Math.cos(a);
    const oz = CZ + LOBE_D * Math.sin(a);
    for (let i = 0; i < ARC_PTS; i++) {
      const t = a - Math.PI / 3 + (i / (ARC_PTS - 1)) * (2 * Math.PI / 3);
      pts.push([ox + (LOBE_R + grow) * Math.cos(t), oz + (LOBE_R + grow) * Math.sin(t)]);
    }
  }
  return pts;
}

/** quad hugging the outside of wall a -> c (lot is to the left of a -> c ... any side: uses the lot centre), d0..d1 m out, inset `trim` m at both ends */
function outset(a, c, d0, d1, trim) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  let nx = -uz;
  let nz = ux;
  const mx = (a[0] + c[0]) / 2;
  const mz = (a[1] + c[1]) / 2;
  const lc = LOT.reduce((s, p) => [s[0] + p[0] / LOT.length, s[1] + p[1] / LOT.length], [0, 0]);
  if ((mx - lc[0]) * nx + (mz - lc[1]) * nz < 0) { nx = -nx; nz = -nz; }
  const t = len * trim;
  const p = (s, d) => [a[0] + ux * s + nx * d, a[1] + uz * s + nz * d];
  return [p(t, d0), p(len - t, d0), p(len - t, d1), p(t, d1)];
}

function footY(ctx) {
  let m = 0;
  for (const p of LOT) m = Math.min(m, ctx.heightAt(p[0], p[1]));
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

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // podium: a street storey of shopfronts that steps with the slope, then dark glass and granite, a trim
  // band, and the entrance canopy on the Georgia side
  streetStorey(b, ctx, LOT, STREET_TOP, PODIUM, detailed ? { h: 4.6, color: PODIUM, style: 'curtain', bay: 3, lit: 0.75, minLen: 4, seed: 2 } : null);
  b.prism(PODIUM_W, STREET_TOP, PODIUM_W_TOP - 1, PODIUM, { top: false });
  b.prism(PODIUM_W, PODIUM_W_TOP - 1, PODIUM_W_TOP, PODIUM_TRIM, { top: ROOF });
  b.prism(PODIUM_E, STREET_TOP, PODIUM_E_TOP - 1, PODIUM, { top: false });
  b.prism(PODIUM_E, PODIUM_E_TOP - 1, PODIUM_E_TOP, PODIUM_TRIM, { top: ROOF });
  if (detailed) {
    b.windowRing(PODIUM_W, STREET_TOP + 0.5, PODIUM_W_TOP - 1.5, PODIUM, { style: 'curtain', bay: 3, rows: 2, lit: 0.6, minLen: 6, seed: 3 });
    b.windowRing(PODIUM_E, STREET_TOP + 0.5, PODIUM_E_TOP - 1.5, PODIUM, { style: 'curtain', bay: 3, rows: 1, lit: 0.6, minLen: 6, seed: 9 });
    // canopy along the SW (W Georgia) face over the sidewalk only, at least 5.6 m above it (no collider)
    const can = outset(LOT_W, LOT_S2, 0.3, CANOPY_D, 0.25);
    const cy = Math.max(5.4, ...can.map(([x, z]) => ctx.heightAt(x, z) + 5.6));
    b.prism(can, cy, cy + 0.5, CANOPY, { emissive: [0.2, 0.18, 0.15] });
  }

  // the twisting tower: stacked slices, each turned a little further
  const n = detailed ? SLICES_NEAR : SLICES_FAR;
  const h = (ROOF_Y - TOWER_Y0) / n;
  for (let i = 0; i < n; i++) {
    const y0 = TOWER_Y0 + i * h;
    const y1 = y0 + h;
    const poly = plan(y0 + h / 2);
    const last = i === n - 1;
    b.prism(poly, y0, y1, GLASS, { top: last ? ROOF : (detailed ? GLASS_EDGE : false) });
    if (detailed && y1 > PODIUM_W_TOP) {
      // light silver on the rounded lobes, darker glass on the three flat faces: the stripes spiral up
      const ya = Math.max(y0, PODIUM_W_TOP + 0.5);
      const rows = Math.max(1, Math.round((y1 - ya) / 2.95));
      for (let e = 0; e < poly.length; e++) {
        const p = poly[e];
        const q = poly[(e + 1) % poly.length];
        const flat = e % ARC_PTS === ARC_PTS - 1;
        const cols = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
        b.windowWall(q, p, ya, y1, flat ? GLASS_FLAT : GLASS_EDGE, { style: 'curtain', cols, rows, lit: 0.45, seed: 20 + i * 15 + e });
      }
    }
  }
  if (detailed) {
    // glass parapet ring above the roof (slightly larger plan, so no shared faces) and a mechanical box
    b.prism(plan(ROOF_Y + 1, 0.15), ROOF_Y - 0.5, PARAPET_Y, GLASS_EDGE, { top: false });
    b.box(CX, ROOF_Y, CZ, 9, 2.8, 9, ROOF, { rotY: (TWIST0 + TWIST_PER_M * ROOF_Y) * Math.PI / 180 });
    // pale fins spiralling up the three lobe tips: they make the twist read from the street
    const tip = LOBE_D + LOBE_R + 0.35;
    for (let k = 0; k < 3; k++) {
      let prev = null;
      for (let i = 0; i <= FIN_SEGS; i++) {
        const y = PODIUM_W_TOP + (PARAPET_Y - PODIUM_W_TOP) * (i / FIN_SEGS);
        const a = (TWIST0 + TWIST_PER_M * y) * Math.PI / 180 + k * 2 * Math.PI / 3;
        const p = [CX + tip * Math.cos(a), y, CZ + tip * Math.sin(a)];
        if (prev) b.beam(prev, p, 1.1, 0.9, FIN, { emissive: [0.22, 0.27, 0.33] });
        prev = p;
      }
    }
  }
  b.bakeAO({ ground: 0, height: 12, base: 0.75 });

  if (detailed) {
    // lit crown at night: a glow at each lobe tip
    for (let k = 0; k < 3; k++) {
      const a = (TWIST0 + TWIST_PER_M * PARAPET_Y) * Math.PI / 180 + k * 2 * Math.PI / 3;
      b.light(CX + 17.5 * Math.cos(a), PARAPET_Y + 0.3, CZ + 17.5 * Math.sin(a), TOP_GLOW, 3.5);
    }
    {
      const c = outset(LOT_W, LOT_S2, 1.5, 1.5, 0.5)[0];
      b.light(c[0], 4, c[1], DOOR_GLOW, 6);
    }
  }
  b.light(CX, PARAPET_Y + 3.5, CZ, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.4 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(LOT, footY(ctx), PODIUM_E_TOP);
}

export const beacon = { x: CX, y: 196, z: CZ };
