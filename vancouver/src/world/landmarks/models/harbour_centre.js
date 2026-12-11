// Harbour Centre / Vancouver Lookout (1977), W Hastings at Seymour. "replace": true (about 2,000
// triangles, far LOD about 300).
// A 28-storey beige concrete office tower with bronze ribbon glazing on a full-block podium, the
// elevator fin on the Hastings face (two glass cabs ride its sides) and the flying-saucer lookout:
// a two-band glass disc on a neck, a stepped roof and the antenna mast (177 m).
//
// Measured from work/landmark_ref/harbour_centre.{png,json}. Frame: `yaw = 'data'` (135 deg), so the
// street grid is axis-aligned: local +x = across the block towards W Hastings (south-west), local -z
// = towards Richards St (south-east). Sheet polygons are converted by `R()` below.
//   outline (Overture building): x -40..41, z -7.4..40 (podium; LiDAR 13 m on Hastings, 26-30 m behind)
//   tower part: x -15.3..20.3, z -1.5..34 (35 x 35.5 m), roof about 100 m (LiDAR outside the disc)
//   elevator fin part: x 20.3..40.7, z 11.2..20.6, LiDAR p50 116 m
//   disc parts: centre (15.6, 16), radii 19.5 / 17 / 15 m, LiDAR max 146.9 m; antenna r 1.8 m
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'harbour_centre';
export const yaw = 'data';

const S = Math.SQRT1_2;
/** reference-sheet point (+x east, +z south) -> this model's rotated frame */
const R = (p) => [(-p[0] + p[1]) * S, -(p[0] + p[1]) * S];

const CONCRETE = 0xcdc3ae;
const CONCRETE_DARK = 0xa79c86;
const BRONZE = 0x6b5640;
const POD_WHITE = 0xe4e2dc;
const POD_UNDER = 0xb9b8b2;
const POD_GLASS = 0x3b4650;
const MAST = 0xb0b4b8;
const CAB_GLASS = 0x8a7a46;
const CAB_GLOW = [0.9, 0.72, 0.35];
const RIM_LIGHT = [1.0, 0.9, 0.7];
const BEACON_RED = [1.0, 0.12, 0.08];

const HASTINGS_X = 40.1; // local x of the Hastings face (sidewalk strip starts at 40.45)
const SEYMOUR_Z = 40.6; // local z limit on the Seymour side (sidewalk strip starts at 41.4)
// whole building (Overture outline, sheet coordinates)
const OUTLINE = [[-6.1, -49.7], [-19, -37.1], [-37.4, -19.1], [-44.8, -11.9], [-40.2, -7.5], [-53.8, -7.5], [-54, 4.2],
  [-51.4, 4.2], [-52.4, 5.4], [-43, 14.6], [-36.6, 21], [-27.6, 29.8], [-26.7, 29], [-25, 28.9], [-23.1, 32.3],
  [-22.4, 32.9], [-9.2, 19.6], [25.5, -15.2], [32.8, -22.6], [28.9, -26.5], [29.7, -27.4], [5.8, -51.1], [4.5, -52.4],
  [3.4, -51.4], [-0.4, -55.2], [-2.9, -52.8]].map(R)
  // the Overture outline reaches into the 2 m sidewalk strips of W Hastings (0.3 m) and Seymour (a 2 m spike at
  // the corner): its Hastings face stands 0.35 m behind the sidewalk, the Seymour corner 0.8 m behind it
  .map(([x, z]) => [Math.min(x, HASTINGS_X), Math.min(z, SEYMOUR_Z)]);

const LOW_TOP = 13; // Hastings-side podium and entrance
const PODIUM_TOP = 27; // podium behind the tower (LiDAR 25-30 m)
const PODIUM = { x0: -40.2, x1: 20.0, z0: -7.3, z1: 39.5 };
const TOWER = { x0: -15.3, x1: 20.3, z0: -1.5, z1: 34.0, chamfer: 2.6 };
const TOWER_TOP = 100;
const FIN = { x0: 20.0, x1: 31.5, z0: 11.2, z1: 20.6, top: 114 };
const DISC = { x: 15.6, z: 16 };
const NECK_R = 9.5;
const UNDER_Y = 107; // neck meets the underside of the disc
const BAND0 = 117.5; // restaurant glazing
const BAND1 = 132; // top of the lookout glazing
const DISC_R = 20;
const CAP_TOP = 146.9;
const MAST_TOP = 177;

function chamferRect(r) {
  const { x0, x1, z0, z1, chamfer: c } = r;
  return [[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]];
}

function ringPoly(cx, cz, r, n, phase = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

/** lowest terrain under the outline (relative to the origin), so the walls reach the ground on the slope */
function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function tower(b, detailed) {
  const poly = chamferRect(TOWER);
  b.prism(poly, LOW_TOP, TOWER_TOP, CONCRETE, { top: CONCRETE_DARK });
  if (detailed) {
    // 26 office floors: bronze ribbon windows between concrete spandrels
    b.windowRing(poly, PODIUM_TOP + 1, TOWER_TOP - 2.5, CONCRETE, { style: 'ribbon', bay: 3.4, rows: 25, lit: 0.4, minLen: 6 });
    // parapet and roof plant
    b.prism(chamferRect({ ...TOWER, x0: TOWER.x0 + 0.4, x1: TOWER.x1 - 0.4, z0: TOWER.z0 + 0.4, z1: TOWER.z1 - 0.4 }),
      TOWER_TOP - 0.2, TOWER_TOP + 1.3, CONCRETE, { top: CONCRETE_DARK });
    b.box(-6, TOWER_TOP + 1.3, 8, 9, 3.2, 12, CONCRETE_DARK);
    b.box(-6, TOWER_TOP + 1.3, 25, 7, 2.4, 6, shade(CONCRETE_DARK, 0.9));
  }
}

function disc(b, detailed) {
  const { x, z } = DISC;
  const n = detailed ? 20 : 10;
  // neck from the tower roof (partly carried by the elevator fin)
  b.cylinder(x, TOWER_TOP - 1, z, NECK_R, NECK_R, UNDER_Y - TOWER_TOP + 1.5, CONCRETE, { n: detailed ? 12 : 8, top: false });
  // underside: a shallow inverted cone, pale ribbed panels
  b.lathe([[NECK_R - 0.2, 0], [DISC_R - 4, 6.5], [DISC_R, BAND0 - UNDER_Y]], x, UNDER_Y, z, POD_UNDER, { n });
  // the two glazed bands with a white fascia between them, drawn as a 20-sided wall + shader windows
  const ring = ringPoly(x, z, DISC_R, n, Math.PI / n);
  b.prism(ring, BAND0 - 0.1, BAND1, POD_GLASS, { top: false });
  if (detailed) {
    b.windowRing(ring, BAND0 + 0.4, 124.1, POD_WHITE, { style: 'curtain', bay: 3, rows: 1, lit: 0.9, minLen: 2, night: [1.0, 0.82, 0.55] });
    b.windowRing(ring, 125.5, BAND1 - 0.5, POD_WHITE, { style: 'curtain', bay: 3, rows: 1, lit: 0.95, minLen: 2, night: [0.95, 0.92, 0.85], seed: 9 });
  }
  b.lathe([[DISC_R - 0.1, 0], [DISC_R + 0.6, 0], [DISC_R + 0.6, 0.9], [DISC_R - 0.1, 0.9]], x, 124.25, z, POD_WHITE, { n });
  // roof: white rim, sloping roof, the drum and its cap
  b.lathe([[DISC_R - 0.3, 0], [DISC_R + 0.5, 0], [DISC_R + 0.5, 1.6], [DISC_R - 1.5, 2.6], [11, 7.2], [7.0, 8.0]], x, BAND1, z, POD_WHITE, { n });
  b.cylinder(x, BAND1 + 7.6, z, 7.2, 6.2, CAP_TOP - BAND1 - 7.6, POD_UNDER, { n: detailed ? 12 : 8, top: POD_WHITE });
  // antenna mast
  b.cylinder(x, CAP_TOP, z, 1.6, 1.1, 6, MAST, { n: 6 });
  b.tube([x, CAP_TOP + 6, z], [x, MAST_TOP, z], 0.75, MAST, { n: 4, r1: 0.25 });
  b.light(x, MAST_TOP + 0.8, z, BEACON_RED, detailed ? 5 : 9, { kind: 'blink', period: 2.0 });
  if (detailed) b.light(x, CAP_TOP + 14, z, BEACON_RED, 3.5, { kind: 'blink', period: 2.0, phase: 0.5 });
}

function fin(b, detailed) {
  const { x0, x1, z0, z1, top } = FIN;
  b.box((x0 + x1) / 2, LOW_TOP - 0.5, (z0 + z1) / 2, x1 - x0, top - LOW_TOP + 0.5, z1 - z0, CONCRETE, { top: CONCRETE_DARK });
  if (!detailed) return;
  // narrow lit slot up the outer face, glass cabs and their dark rails on both side faces
  b.windowWall([x1, z1 - 2.6], [x1, z0 + 2.6], LOW_TOP + 2, top - 6, CONCRETE, { style: 'ribbon', cols: 1, rows: 30, lit: 0.8 });
  const cab = (zFace, side, y) => {
    const zc = zFace + side * 1.3;
    b.box(x1 - 4.2, LOW_TOP, zFace + side * 0.35, 0.45, top - LOW_TOP - 2, 0.7, BRONZE, { top: false });
    b.box(x1 - 6.4, LOW_TOP, zFace + side * 0.35, 0.45, top - LOW_TOP - 2, 0.7, BRONZE, { top: false });
    b.box(x1 - 5.3, y, zc, 3.0, 3.2, 2.4, CAB_GLASS, { emissive: CAB_GLOW, top: shade(CAB_GLASS, 0.7), bottom: true });
    b.light(x1 - 5.3, y + 1.6, zc + side * 1.4, CAB_GLOW, 4);
  };
  cab(z0, -1, 52);
  cab(z1, 1, 84);
}

/**
 * Street-level storefront glazing that follows the slope (Hastings falls about 7 m to Cordova): every outer
 * wall is cut into its 3.2 m glazing bays, each bay's sill sits 0.2 m over the highest pavement along it
 * (bays within SILL_BAND of each other share one panel; a base course closes any gap under a raised sill) and the head stays at 5.2 m (at least 4.2 m of
 * glass, never above 6.4 m: the podium office ribbons start at 7 m).
 */
const SILL_BAND = 1.0; // bays whose sills differ by less than this share one storefront panel
function storefrontRuns(ctx) {
  // pavement: the terrain, or a road / sidewalk surface drawn there once the roads are loaded (the higher)
  const roads = ctx.roads && ctx.roads.surfaceAt ? ctx.roads : null;
  const gy = ctx.groundY || 0;
  const tmp = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
  const pave = (x, z) => {
    const h = ctx.heightAt(x, z);
    if (!roads || !ctx.toWorld) return h;
    const [wx, wz] = ctx.toWorld(x, z);
    try {
      if (roads.surfaceAt(wx, wz, h + gy + 0.5, tmp) && tmp.y - gy > h) return tmp.y - gy;
    } catch {
      /* roads not ready */
    }
    return h;
  };
  const n = OUTLINE.length;
  const ccw = OUTLINE.reduce((a, p, i) => { const q = OUTLINE[(i + 1) % n]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) < 0;
  const runs = [];
  for (let i = 0; i < n; i++) {
    const p = OUTLINE[i];
    const q = OUTLINE[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 6) continue;
    const a = ccw ? p : q;
    const c = ccw ? q : p;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const cols = Math.max(1, Math.round(len / 3.2));
    const sill = [];
    const low = [];
    for (let k = 0; k < cols; k++) {
      let g = -Infinity;
      let l = Infinity;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const u = (k + t) / cols;
        const px = a[0] + (c[0] - a[0]) * u;
        const pz = a[1] + (c[1] - a[1]) * u;
        for (const d of [0.1, 0.5]) g = Math.max(g, pave(px + nx * d, pz + nz * d));
        l = Math.min(l, ctx.heightAt(px, pz));
      }
      sill.push(g + 0.2);
      low.push(l);
    }
    // neighbouring bays within SILL_BAND share one panel (at the highest of their sills)
    for (let k0 = 0; k0 < cols;) {
      let k1 = k0 + 1;
      let lo = sill[k0];
      let hi = sill[k0];
      while (k1 < cols && Math.max(hi, sill[k1]) - Math.min(lo, sill[k1]) <= SILL_BAND) {
        lo = Math.min(lo, sill[k1]);
        hi = Math.max(hi, sill[k1]);
        k1++;
      }
      const at = (k) => [a[0] + ((c[0] - a[0]) * k) / cols, a[1] + ((c[1] - a[1]) * k) / cols];
      let l = Infinity;
      for (let k = k0; k < k1; k++) l = Math.min(l, low[k]);
      runs.push({ a: at(k0), c: at(k1), cols: k1 - k0, y0: Math.round(hi * 100) / 100, lo: l, nx, nz, seed: i + k0 / 17, whole: k0 === 0 && k1 === cols });
      k0 = k1;
    }
  }
  return runs;
}

function storefronts(b, ctx) {
  for (const r of storefrontRuns(ctx)) {
    const y1 = Math.min(6.4, Math.max(5.2, r.y0 + 4.2));
    if (y1 - r.y0 < 1.5) continue;
    b.windowWall(r.a, r.c, r.y0, y1, BRONZE, { style: 'curtain', cols: r.cols, rows: y1 - r.y0 > 7 ? 2 : 1, lit: 0.75, seed: r.seed });
    // where a stepped sill stands clear of the ground (a raised sidewalk, a steep bay), a dark base course
    // 0.12 m proud of the wall closes the gap from under the ground to just below the glass (a panel that
    // spans its whole wall keeps the plain podium wall under it, as before)
    if (!r.whole && r.y0 - r.lo > 0.4) {
      const o = 0.12;
      const yt = r.y0 - 0.1;
      const yb = r.lo - 0.5;
      const A = [r.a[0] + r.nx * o, r.a[1] + r.nz * o];
      const C = [r.c[0] + r.nx * o, r.c[1] + r.nz * o];
      b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [C[0], yt, C[1]], [A[0], yt, A[1]], CONCRETE_DARK, { out: [r.nx, 0, r.nz] });
      b.quad([r.a[0], yt, r.a[1]], [r.c[0], yt, r.c[1]], [C[0], yt, C[1]], [A[0], yt, A[1]], CONCRETE_DARK, { out: [0, 1, 0] });
    }
  }
}

function podium(b, ctx, detailed) {
  const foot = footY(ctx);
  b.prism(OUTLINE, foot, LOW_TOP, CONCRETE, { top: CONCRETE_DARK });
  const p = PODIUM;
  const back = [[p.x0, p.z0], [p.x1, p.z0], [p.x1, p.z1], [p.x0, p.z1]];
  b.prism(back, LOW_TOP - 0.5, PODIUM_TOP, CONCRETE, { top: CONCRETE_DARK });
  if (detailed) {
    // storefront glazing at street level and the podium office floors
    storefronts(b, ctx);
    b.windowRing(OUTLINE, 7, LOW_TOP - 1.2, CONCRETE, { style: 'ribbon', bay: 3.4, rows: 2, lit: 0.4, minLen: 6, seed: 3 });
    // only the outer walls of the back podium (the -x side and the two short ends)
    b.windowWall([p.x0, p.z1], [p.x0, p.z0], LOW_TOP + 1, PODIUM_TOP - 1.5, CONCRETE, { style: 'ribbon', cols: 14, rows: 4, lit: 0.4, seed: 5 });
    b.windowWall([p.x0, p.z0], [TOWER.x0, p.z0], LOW_TOP + 1, PODIUM_TOP - 1.5, CONCRETE, { style: 'ribbon', cols: 7, rows: 4, lit: 0.4, seed: 6 });
    b.windowWall([TOWER.x0, p.z1], [p.x0, p.z1], LOW_TOP + 1, PODIUM_TOP - 1.5, CONCRETE, { style: 'ribbon', cols: 7, rows: 4, lit: 0.4, seed: 7 });
    // entrance canopy on Hastings under the fin
    b.box(38.15, 4.6, 15.9, 4.5, 0.5, 14, BRONZE, { bottom: shade(BRONZE, 0.7) });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  podium(b, ctx, detailed);
  tower(b, detailed);
  fin(b, detailed);
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });
  b.ao = false;
  disc(b, detailed);
  if (detailed) {
    // ring of lamps under the disc rim
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      b.light(DISC.x + Math.cos(a) * (DISC_R + 0.8), BAND0 - 0.6, DISC.z + Math.sin(a) * (DISC_R + 0.8), RIM_LIGHT, 3.2);
    }
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 1100,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain under the slope arrives (the footing depth depends on it) */
export function signature(ctx) {
  const lm = ctx.landmark;
  const r = ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
  return Math.round(footY(ctx)) + ':' + r + ':' + storefrontRuns(ctx).map((q) => Math.round(q.y0 * 4)).join(',');
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), LOW_TOP);
}

export const beacon = { x: DISC.x, y: MAST_TOP + 8, z: DISC.z };
