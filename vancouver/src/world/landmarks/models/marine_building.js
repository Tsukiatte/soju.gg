// Marine Building (1930), 355 Burrard St at W Hastings. "replace": true (about 1,500 triangles,
// far LOD about 250).
// Warm brick Art Deco shaft with vertical piers, terracotta bands at each wedding-cake setback
// (68 / 74 / 80 / 88 m), a stepped pyramidal crown with a finial (97.8 m), the tall arched bronze
// entrance on Burrard and the lower back wing towards the harbour.
//
// Measured from work/landmark_ref/marine_building.{png,json}: every polygon below is an Overture
// building part rotated into this frame; tier heights are the part tags, confirmed by the LiDAR
// sections (shaft 70-78 m, back wing about 25 m, annex 12-16 m). Frame: `yaw = 'data'` (45 deg), so
// local -z points north-east along Burrard St and +x towards Burrard St (south-east); W Hastings is
// the slanted +z edge.
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'marine_building';
export const yaw = 'data';

const BRICK = 0xa9764c;
const BRICK_DARK = 0x8b5f3d;
const TRIM = 0xdcc6a0;
const BRONZE = 0x4b3a2a;
const COPPER = 0x6f9a86;
const ROOF = 0x7d6a58;
const DOOR_GLOW = [0.9, 0.62, 0.28];
const FLOOD = [1.0, 0.84, 0.6];

// whole lot (Overture building outline)
const OUTLINE = [[1.5, -25.8], [-26.9, -11.1], [-16.7, 14.7], [-14.4, 20.7], [-10, 31.7], [17.4, 22.1], [17.5, 19.9],
  [17.7, -7], [18, -29.1], [18, -34.3], [7.6, -28.9]];
// back wing towards the harbour (part "40", the piece outside the shaft), front strip on Hastings (part "26")
const BACK = [[18, -29.1], [7.6, -28.9], [1.5, -25.8], [1.5, -6.4], [17.9, -6.4]];
const FRONT = [[17.4, 19.6], [-12.6, 20.3], [-14.4, 20.7], [-10.1, 31.6], [17.4, 22.1]];
// the shaft (part "68", an L) and its setbacks (parts "74", "80", "88")
const TIERS = [
  { top: 68, poly: [[17.7, -7], [1.5, -6.7], [1.6, 2], [-12.8, 2.2], [-12.7, 20.6], [17.5, 19.9]] },
  { top: 74, poly: [[15.8, -5.5], [1.5, -5.4], [1.6, 2.1], [-10.7, 2.1], [-11, 17.9], [15.4, 17.7]] },
  { top: 80, poly: [[11.2, -0.6], [1.5, -0.4], [1.6, 2.1], [-5.7, 2.1], [-6, 13.9], [11, 13.6]] },
  { top: 88, poly: [[8.4, 2.2], [-3.4, 2], [-3.7, 11], [8.1, 11.3]] },
];
const SPIRE = { x: 2.3, z: 6.6, w: 9.6, d: 7.2, top: 95, tip: 97.8 };
const ANNEX_TOP = 14;
const WING_TOP = 25;
const BAND = 1.3; // terracotta band at the top of each tier
const DOOR = { x: 17.7, z: 6.5 }; // middle of the Burrard face of the shaft

/** lowest terrain under the lot (relative to the origin): the site falls towards the harbour */
function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function tier(b, poly, y0, top, detailed, seed) {
  b.prism(poly, y0, top - BAND, BRICK, { top: false });
  b.prism(poly, top - BAND, top, TRIM, { top: ROOF });
  if (detailed && top - BAND - y0 > 4) {
    const y1 = top - BAND - 0.8;
    const ya = Math.max(y0 + 0.8, 1);
    b.windowRing(poly, ya, y1, BRICK, { style: 'punched', bay: 1.9, rows: Math.max(1, Math.round((y1 - ya) / 3.3)), lit: 0.35, minLen: 3, seed });
  }
}

/** vertical brick piers standing proud of the shaft faces (the Deco verticality) */
function piers(b, poly, y0, y1) {
  const n = poly.length;
  const ccw = poly.reduce((a, p, i) => { const q = poly[(i + 1) % n]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) < 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 8) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const s = ccw ? -1 : 1;
    const nx = uz * s;
    const nz = -ux * s; // outward normal
    const count = Math.round(len / 4.6);
    for (let k = 1; k < count; k++) {
      const t = (k / count) * len;
      const cx = p[0] + ux * t + nx * 0.3;
      const cz = p[1] + uz * t + nz * 0.3;
      b.box(cx, y0, cz, 0.75, y1 - y0, 0.75, BRICK_DARK, { rotY: Math.atan2(ux, uz), top: TRIM });
    }
  }
}

/**
 * The lot falls towards the harbour: where the ground in front of an outer wall lies more than 1.8 m under
 * the first window row (y = 1), one lower row of windows fills the wall down to 0.6 m over that ground.
 */
function lowWindows(b, ctx) {
  const n = OUTLINE.length;
  const ccw = OUTLINE.reduce((a, p, i) => { const q = OUTLINE[(i + 1) % n]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) < 0;
  for (let i = 0; i < n; i++) {
    const p = OUTLINE[i];
    const q = OUTLINE[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 3) continue;
    const a = ccw ? p : q;
    const c = ccw ? q : p;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    let g = -Infinity;
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      for (const d of [0.3, 1.5]) g = Math.max(g, ctx.heightAt(a[0] + (c[0] - a[0]) * u + nx * d, a[1] + (c[1] - a[1]) * u + nz * d));
    }
    const y0 = g + 0.6;
    if (1 - y0 < 1.8) continue;
    b.windowWall(a, c, y0, 1, BRICK, { style: 'punched', cols: Math.max(1, Math.round(len / 1.9)), rows: Math.max(1, Math.round((1 - y0) / 3.3)), lit: 0.35, seed: 40 + i });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  tier(b, OUTLINE, foot, ANNEX_TOP, detailed, 1);
  tier(b, BACK, ANNEX_TOP, WING_TOP, detailed, 2);
  tier(b, FRONT, ANNEX_TOP, WING_TOP + 1, detailed, 3);
  let y0 = ANNEX_TOP;
  TIERS.forEach((t, i) => {
    tier(b, t.poly, y0, t.top, detailed, 10 + i);
    y0 = t.top; // stacked, not overlapping: the notch faces of the tiers are flush
  });
  if (detailed) {
    piers(b, TIERS[0].poly, WING_TOP + 1, TIERS[0].top - BAND);
    lowWindows(b, ctx);
    // arched bronze entrance on Burrard: terracotta surround, lit bronze screen in the opening
    const ar = { openW: 5.4, openH: 6.5, n: 8, rotY: Math.PI / 2 };
    b.archWall(DOOR.x + 0.45, -1, DOOR.z, 9.2, 14, 0.9, TRIM, ar);
    b.box(DOOR.x + 0.12, -1, DOOR.z, 0.12, 10.4, 5.5, BRONZE, { emissive: DOOR_GLOW });
    // corner finials on the 80 m setback
    for (const [x, z] of [[11.2, -0.6], [11, 13.6], [-6, 13.9], [-5.7, 2.1]]) b.box(x, 80, z, 1.1, 2.2, 1.1, TRIM, { taper: 0.4 });
  }
  b.bakeAO({ ground: 0, height: 9, base: 0.74 });

  // crown: stepped pyramid with a green copper cap and a finial
  b.ao = false;
  const s = SPIRE;
  b.hip(s.x, 88, s.z, s.w, s.top - 88, s.d, BRICK_DARK, { ridge: 2.4, emissive: detailed ? [0.18, 0.12, 0.06] : undefined });
  b.box(s.x, s.top - 1.6, s.z, 2.0, 1.8, 1.6, COPPER);
  b.cylinder(s.x, s.top + 0.2, s.z, 0.35, 0.05, s.tip - s.top - 0.2, COPPER, { n: 4 });

  // floodlit crown at night
  const L = detailed ? 3.5 : 7;
  for (const [x, z] of TIERS[2].poly) b.light(x, 81.5, z, FLOOD, L);
  b.light(s.x, s.tip + 0.5, s.z, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.4 });
  if (detailed) b.light(DOOR.x + 1.5, 9, DOOR.z, DOOR_GLOW, 6);
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 800,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (the footing depth follows the slope) */
export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), ANNEX_TOP);
}

export const beacon = { x: SPIRE.x, y: 106, z: SPIRE.z };
