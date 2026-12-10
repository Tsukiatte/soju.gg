// The Amazing Brentwood (Burnaby, Willingdon Ave & Lougheed Hwy): slim glass condo towers with
// rounded corners rising from a multi-level open-air mall. Building model in world axes (no `yaw`),
// about 1,500 triangles, far LOD about 400.
//
// Measured from work/landmark_ref/amazing_brentwood.{png,json} (local metres, +x east, +z south):
// tower outlines are the Overture parts "Brentwood One" (tag 186.2 m) and "Brentwood Two" (tag
// 187.2 m), grown 0.8 m with round joins so the slab corners read as the real rounded glass corners;
// PODIUM is "The Amazing Brentwood" outline (LiDAR p50 16.8 m => 18 m). Brentwood Three (sheet x 77..142,
// z 17..70) is left to the generic building: its height is not in the data (the LiDAR predates it) and
// the generic extrusion covers its whole base, so a slimmer hand model would only intersect it.
import { Builder, polyCollider } from '../kit.js';

export const id = 'amazing_brentwood';

const GLASS = 0x6f9bb0;
const GLASS_DARK = 0x4d7488;
const WHITE = 0xe8eaea;
const PODIUM_C = 0xd8d3c8;
const ROOF = 0x8a8f92;
const GREEN = 0x5d8a4e;
const CROWN_GLOW = [0.75, 0.9, 1.0];
const BEACON_RED = [1.0, 0.12, 0.08];

const PODIUM_TOP = 18;

const ONE = { top: 188, // tag 186.2 m + a 1.8 m parapet over the generic tower on this footprint
  poly: [[-116.7, -77.8], [-117.5, -77], [-117.6, -67.2], [-119.1, -67], [-119.3, -66.4], [-119.5, -57.2],
  [-119.3, -56.6], [-117.6, -56.4], [-117.8, -43.7], [-117, -42.9], [-114.4, -42.8], [-114.2, -37.9], [-106.6, -37.8],
  [-106.3, -41.4], [-84.5, -41.3], [-84.1, -75.3], [-102.8, -75.7], [-102.8, -77], [-103.6, -77.8]] };
const TWO = { top: 189, // tag 187.2 m + parapet
  poly: [[3.8, 33.3], [3, 34.1], [2.9, 55.2], [0.3, 55.2], [-0.5, 56], [-0.3, 63.8], [5, 64], [5, 66.3],
  [5.8, 67.1], [39.9, 67], [40.3, 52.9], [39.5, 52.1], [38.2, 52.1], [38, 33.6]] };
const PODIUM = [[-122.6, 34.9], [-108.6, 48.2], [-106, 46.9], [-96.5, 48.9], [-92.4, 42.7], [-90.4, 42.7], [-83.8, 23.1],
  [-80.2, 17.2], [-69.2, 2.9], [-52.2, -15.4], [-49.9, -5.7], [-51.3, -5.1], [-50.7, 4.8], [-38.2, 10.2], [-36, 8.1],
  [-20.6, 14.8], [-12, 6.5], [-10.6, 7.8], [-7.3, 4.6], [-5, 5.9], [8.5, -7.6], [5.7, -11.4], [13.5, -19.3], [-13.3, -45.5],
  [2.4, -60.9], [-1.5, -66.7], [-17.3, -53.2], [-21.1, -66.1], [-26.4, -65.4], [-34.5, -77.5], [-49.6, -71.7], [-50.1, -56.1],
  [-62.2, -48.9], [-62.3, -67.1], [-63.8, -67.6], [-64.7, -75], [-103.1, -75.5], [-103.6, -77.6], [-121, -77.5],
  [-121.2, -66.5], [-119.1, -65.8], [-118.5, -56.6], [-118.6, -49], [-121.1, -48.4], [-121.2, 18.2], [-117.5, 18.8]];
function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    z += p[1] / poly.length;
  }
  return [x, z];
}

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function tower(b, t, base, far) {
  const crown = t.top - 9;
  b.prism(t.poly, base, crown, GLASS, { top: false });
  if (!far) {
    b.windowRing(t.poly, base + 1, crown - 0.5, 0xb4c6cf, { style: 'curtain', bay: 3.6, lit: 0.42, minLen: 4, seed: Math.round(t.top) });
  }
  // crown: a setback glass lantern that glows at night, white roof slab and a plant screen
  const [cx, cz] = centroid(t.poly);
  const inner = t.poly.map(([x, z]) => [cx + (x - cx) * 0.9, cz + (z - cz) * 0.9]);
  b.prism(t.poly, crown, crown + 1.2, WHITE, { top: false });
  b.prism(inner, crown + 1.2, t.top - 1, GLASS_DARK, { top: false, emissive: CROWN_GLOW });
  b.prism(t.poly, t.top - 1, t.top, WHITE, { top: ROOF });
  if (!far) b.prism(inner.map(([x, z]) => [cx + (x - cx) * 0.6, cz + (z - cz) * 0.6]), t.top, t.top + 3.5, ROOF);
  b.light(cx, t.top + 4.5, cz, BEACON_RED, far ? 9 : 5, { kind: 'blink', period: 2.0, phase: t.top % 1 });
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  // podium mall
  b.prism(PODIUM, foot, PODIUM_TOP - 1.2, PODIUM_C, { top: false });
  b.prism(PODIUM, PODIUM_TOP - 1.2, PODIUM_TOP, WHITE, { top: ROOF });
  if (!far) {
    b.windowRing(PODIUM, 0.5, 5.5, PODIUM_C, { style: 'curtain', bay: 4, rows: 1, lit: 0.75, minLen: 8 });
    b.windowRing(PODIUM, 7.5, PODIUM_TOP - 2.5, PODIUM_C, { style: 'ribbon', bay: 4, rows: 2, lit: 0.5, minLen: 10, seed: 3 });
    // roof gardens on the podium decks
    b.box(-70, PODIUM_TOP, -25, 30, 0.6, 30, GREEN, { rotY: 0.75 });
    b.box(-105, PODIUM_TOP, 0, 18, 0.6, 26, GREEN);
  }
  tower(b, ONE, PODIUM_TOP - 0.5, far);
  tower(b, TWO, foot, far);
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });

  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1000, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(PODIUM, f, PODIUM_TOP), ...polyCollider(TWO.poly, f, 30)];
}

export const beacon = { x: -50, y: 30, z: 0 };
