// Living Shangri-La (2008), W Georgia at Thurlow: Vancouver's tallest tower (62 storeys, 201 m).
// About 700 triangles, far LOD about 150.
// A slender blue-green glass wedge: a flat west face on the lane and two glass faces meeting in a
// sharp prow to the east, stepping in twice (about 150 m and 182 m) towards the slim glass crown;
// a low podium with the hotel entrance fills the rest of the lot.
//
// Measured from work/landmark_ref/living_shangri_la.{png,json} (world axes, +x east, +z south):
// BODY = Overture part tag 189 (LiDAR p50 178 m), its east prow strip tops out at about 150 m (LiDAR
// p50 145-150); CROWN = part tag 201 (LiDAR 193-197 m); PODIUM = the building outline.
//
// NOTE: data/landmarks.json has "replace": false for this landmark, so the generic extruded building
// is still drawn on the same footprint. Register this module only after the id is added to REPLACE
// in pipeline/landmarks.py and pipeline/buildings.py has been rerun (see docs/status/lm-towers.md).
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'living_shangri_la';

const GLASS = 0x3f7f92;
const GLASS_DARK = 0x3a6674;
const MULLION = 0x6f98a4;
const PODIUM = 0xbfc3c2;
const ROOF = 0x7f878a;
const CROWN_GLOW = [0.55, 0.85, 1.0];

const OUTLINE = [[-4.7, -28], [-6.7, -30], [-6.7, -17.6], [-8.8, -17.4], [-8.6, -6.5], [-12.8, -6], [-24.8, -2.3],
  [-23.8, -1.1], [-26, -0.4], [-26.1, 1.6], [-9.8, 15.5], [-8.6, 14.5], [-8, 17.6], [-5.3, 17.6], [0.9, 23.1],
  [-0.9, 26.2], [2.6, 30], [29.6, 3.7], [26, 0.2], [22.1, -3.6], [-3.8, -28.9]];
const BODY = [[26, 0.2], [22.1, -3.6], [-3.8, -28.9], [-6.7, -30], [-6.7, -17.6], [-8.8, -17.4], [-8.6, -6.5],
  [-8, 17.6], [-5.3, 17.6], [1.2, 23.4], [21.6, 4.4]];
const CROWN = [[12.1, 0.5], [6.7, -4.9], [12, -10.1], [3.7, -18.1], [-2.5, -13.6], [-8, 17.6], [0.9, 8.6], [2.9, 10.6]];
const PODIUM_TOP = 14;
const STEP1 = 150;
const STEP2 = 182;
const ROOF_Y = 197;
const CROWN_TOP = 201;

const centroid = (poly) => poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
/** the plan between the body and the crown: body pulled 45% of the way towards the crown's centroid, prow cut back */
function midPlan() {
  const c = centroid(CROWN);
  return BODY.map((p) => [p[0] + (c[0] - p[0]) * 0.28, p[1] + (c[1] - p[1]) * 0.28]);
}

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function glassTier(b, poly, y0, y1, detailed, seed) {
  b.prism(poly, y0, y1, GLASS, { top: ROOF });
  if (detailed) b.windowRing(poly, y0 + 0.4, y1 - 0.8, MULLION, { style: 'curtain', bay: 2.6, rows: Math.round((y1 - y0) / 3.15), lit: 0.35, minLen: 2.5, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(OUTLINE, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  if (detailed) b.windowRing(OUTLINE, 0.5, PODIUM_TOP - 1.5, PODIUM, { style: 'curtain', bay: 3.2, rows: 2, lit: 0.7, minLen: 4, seed: 1 });
  glassTier(b, BODY, PODIUM_TOP, STEP1, detailed, 10);
  const mid = midPlan();
  glassTier(b, mid, STEP1, STEP2, detailed, 20);
  glassTier(b, CROWN, STEP2, ROOF_Y, detailed, 30);
  b.bakeAO({ ground: 0, height: 9, base: 0.75 });
  // crown: a glass screen standing proud of the roof, lit from inside at night
  b.ao = false;
  const c = centroid(CROWN);
  const screen = CROWN.map((p) => [p[0] + (c[0] - p[0]) * 0.06, p[1] + (c[1] - p[1]) * 0.06]);
  const inner = CROWN.map((p) => [p[0] + (c[0] - p[0]) * 0.2, p[1] + (c[1] - p[1]) * 0.2]);
  b.prism(screen, ROOF_Y, CROWN_TOP, GLASS_DARK, { top: shade(MULLION, 0.9), holes: [inner], emissive: detailed ? CROWN_GLOW : undefined });
  b.light(c[0], CROWN_TOP + 1, c[1], [1.0, 0.12, 0.08], detailed ? 3 : 7, { kind: 'blink', period: 2.0 });
  if (detailed) for (const p of [BODY[0], mid[0], CROWN[0]]) b.light(p[0], p === BODY[0] ? STEP1 + 0.8 : p === mid[0] ? STEP2 + 0.8 : CROWN_TOP, p[1], CROWN_GLOW, 3);
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 1100,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), PODIUM_TOP);
}

export const beacon = { x: 2, y: 210, z: 0 };
