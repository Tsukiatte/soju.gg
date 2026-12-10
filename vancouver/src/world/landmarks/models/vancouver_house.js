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

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(OUTLINE, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  if (detailed) b.windowRing(OUTLINE, 0.5, PODIUM_TOP - 1.2, PODIUM, { style: 'curtain', bay: 3.4, rows: 2, lit: 0.7, minLen: 5, seed: 3 });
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
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), PODIUM_TOP);
}

export const beacon = { x: -9.4, y: 172, z: -2.9 };
