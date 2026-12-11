// Vancouver House (2020, Bjarke Ingels), Beach Ave at the Granville Bridge north ramps. "replace": true
// (about 1,100 triangles, far LOD about 250).
// The tower rises from a right-angled triangle and sweeps out, floor band by floor band, into the
// full rectangle at the top: the face parallel to the bridge slides out towards it, so the tower
// seems to unfold as you drive past. The stepped bands carry the pixelated balcony grid; their
// undersides are the copper-coloured soffits. A low retail podium fills the rest of the lot.
//
// Measured from work/landmark_ref/vancouver_house.{png,json} (world axes, +x east, +z south):
//   tower part (tag 157): rectangle A-B-C-D, 43 x 29 m; the diagonal A-C runs parallel to the
//   Granville Bridge (x 20..43 east of it), so the base triangle is A-B-C and corner D (towards the
//   bridge) cantilevers out with height. Roof 153 m (LiDAR plateau), 162-167 m over the south corner.
//   podium: the Overture outline, LiDAR 10-18 m outside the tower.
import { Builder, polyCollider, mixColor } from '../kit.js';

export const id = 'vancouver_house';

const PANEL = 0xd7dadb;
const PANEL_DARK = 0xa9b0b4;
const SOFFIT = 0xb27a52;
const ROOF = 0x8e9396;
const PODIUM = 0xc9c6bf;

const OUTLINE = [[-38.3, 2.5], [-10.1, 29.7], [-7.6, 32.5], [-23.3, 48.4], [-5.2, 66.8], [18.5, -4.6], [35.2, -55.1],
  [28.7, -61.5], [-4.7, -28.4]];
const A = [-4.7, -28.4]; // north corner
const B = [-34.9, 2.7]; // west corner (right angle of the base triangle)
const C = [-14.1, 22.7]; // south corner
const D = [16.1, -8.4]; // east corner: grows out towards the bridge
const PODIUM_TOP = 9;
const ROOF_Y = 153;
const BANDS = 26; // about two floors per band
const FULL_AT = 0.68; // fraction of the height where the plan has become the full rectangle

const lerp2 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

/** plan of the tower at height fraction f: the base triangle A-B-C, the A-C face slid towards D */
function plan(f) {
  const u = Math.min(1, Math.max(0, f / FULL_AT));
  const t = 1 - (1 - u) * (1 - u); // eases out: fast at first, then settles into the rectangle
  if (t > 0.985) return [A, B, C, D];
  return [A, B, C, lerp2(C, D, t), lerp2(A, D, t)];
}

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function tower(b, foot, detailed) {
  const n = detailed ? BANDS : 8;
  const ys = [];
  for (let i = 0; i <= n; i++) ys.push(i === 0 ? foot : (ROOF_Y * i) / n);
  for (let i = 0; i < n; i++) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    const poly = plan((i + 0.5) / n);
    const k = i / (n - 1);
    const wall = mixColor(PANEL_DARK, PANEL, 0.4 + 0.6 * k);
    // plans only grow with height: a band shows its underside (the copper soffit) only where it
    // overhangs the band below; tops are hidden inside the next band except on the roof
    const grew = i > 0 && poly.length !== plan((i - 0.5) / n).length || (i > 0 && poly.length === 5);
    b.prism(poly, y0, y1, wall, { top: i === n - 1 ? ROOF : false, bottom: grew ? SOFFIT : false });
    if (detailed && y1 > PODIUM_TOP + 2) {
      const ya = Math.max(y0 + 0.5, PODIUM_TOP + 0.5);
      b.windowRing(poly, ya, y1 - 0.6, wall, { style: 'curtain', bay: 2.9, rows: Math.max(1, Math.round((y1 - ya) / 3.05)), lit: 0.4, minLen: 2.5, seed: i * 7 });
    }
  }
}

/**
 * Podium outline split where the ground slopes along a wall: every outline wall of 5 m or more is cut into
 * pieces so the ground varies by at most ~1.2 m along each piece (the extra vertices are collinear, so the
 * podium keeps its shape; its walls then reach the footing at every piece end). Returns the split ring and
 * the glazing pieces {a, c, y0} (a -> c as kit.windowWall expects, i.e. seen from outside left to right):
 * each piece's glass starts 0.4 m above the highest ground along it and 1 m in front of it, so it is
 * never cut by the rising street and never hangs high over the falling one.
 */
function podiumPieces(ctx) {
  const poly = OUTLINE;
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  const ccw = area < 0;
  const ring = [];
  const glass = [];
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const q0 = poly[(i + 1) % poly.length];
    ring.push(p0);
    const len = Math.hypot(q0[0] - p0[0], q0[1] - p0[1]);
    if (len < 5) continue;
    const p = ccw ? p0 : q0; // windowWall order
    const q = ccw ? q0 : p0;
    const nx = -(q[1] - p[1]) / len; // outward normal of a windowWall from p to q (as in kit.windowWall)
    const nz = (q[0] - p[0]) / len;
    const hAt = (m) => Math.max(ctx.heightAt(m[0], m[1]), ctx.heightAt(m[0] + nx, m[1] + nz));
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t <= 8; t++) {
      const h = hAt(lerp2(p0, q0, t / 8));
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    const k = Math.max(1, Math.ceil((hi - lo) / 1.2));
    const y0s = [];
    for (let j = 0; j < k; j++) {
      const a = lerp2(p, q, j / k);
      const c = lerp2(p, q, (j + 1) / k);
      let h = -Infinity;
      for (let t = 0; t <= 4; t++) h = Math.max(h, hAt(lerp2(a, c, t / 4)));
      y0s.push(h + 0.4);
      glass.push({ a, c, y0: h + 0.4, cols: Math.max(1, Math.round(len / k / 3.4)), seed: 3 + i * 5 + j });
    }
    // a wall vertex (down to the footing) under each split where the glass comes down near the street;
    // higher up the slope the wall stays one face (y0s run p -> q; the ring runs p0 -> q0)
    for (let j = 1; j < k; j++) {
      const jj = ccw ? j : k - j;
      if (Math.min(y0s[jj - 1], y0s[jj]) < 1.6) ring.push(lerp2(p0, q0, j / k));
    }
  }
  return { ring, glass };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  if (detailed) {
    const { ring, glass } = podiumPieces(ctx);
    b.prism(ring, foot, PODIUM_TOP, PODIUM, { top: ROOF });
    const y1 = PODIUM_TOP - 1.2;
    for (const g of glass) {
      if (y1 - g.y0 < 1.5) continue;
      b.windowWall(g.a, g.c, g.y0, y1, PODIUM, { style: 'curtain', cols: g.cols, rows: Math.max(1, Math.round((y1 - g.y0) / 3.65)), lit: 0.7, seed: g.seed });
    }
  } else {
    b.prism(OUTLINE, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  }
  tower(b, foot, detailed);
  // roof: parapet frame and the plant room over the south corner (LiDAR up to 167 m there)
  const top = [A, B, C, D];
  b.prism(top, ROOF_Y, ROOF_Y + 1.6, PANEL, { top: false, holes: [top.map((p) => lerp2(p, [-9.4, -2.9], 0.05))] });
  const pc = lerp2(B, C, 0.55);
  const pr = lerp2(pc, D, 0.28);
  b.box(pr[0], ROOF_Y, pr[1], 14, 8.5, 10, PANEL_DARK, { rotY: Math.atan2(C[0] - B[0], C[1] - B[1]), top: ROOF });
  b.bakeAO({ ground: 0, height: 8, base: 0.75 });
  b.ao = false;
  b.light(pr[0], ROOF_Y + 9.5, pr[1], [1.0, 0.12, 0.08], detailed ? 3 : 7, { kind: 'blink', period: 2.2 });
  for (const p of top) b.light(p[0], ROOF_Y + 2.2, p[1], [0.95, 0.9, 0.8], detailed ? 2.5 : 5);
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 1000,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  // the podium glass follows the ground along every wall: rebuild when the terrain under the outline changes
  let h = 0;
  for (const p of OUTLINE) h += ctx.heightAt(p[0], p[1]);
  return String(Math.round(footY(ctx))) + ':' + Math.round(h * 2);
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), PODIUM_TOP);
}

export const beacon = { x: -9.4, y: 172, z: -2.9 };
