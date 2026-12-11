// Surrey Central City (Bing Thom, 2003), King George Blvd & 102 Ave: a curved, prow-shaped glass office
// tower over a podium, and the SFU Surrey galleria with its long timber roof and lens skylight
// running south through the mall. Building model in world axes (no `yaw`), about 600 triangles, far
// LOD about 250.
//
// Measured from work/landmark_ref/surrey_central.{png,json} (local metres, +x east, +z south):
// TOWER = Overture part "Central City Office Tower" grown 0.8 m (LiDAR p50 98.2, max 105.3 m => roof
// 106.5 m); PODIUM = the part wrapping its south side (LiDAR p50 30 m); GALLERIA = the long wedge part
// (LiDAR p50 25.1 m, p90 28.9 m) and LENS its glazed ridge (30.9 m). Civic Plaza (City Hall, the
// library, 3 Civic Plaza), 450 m north, is outside this model.
import { Builder, polyCollider } from '../kit.js';

export const id = 'surrey_central';

const GLASS = 0x5c8c9e;
const FRAME = 0xa8c0ca;
const WHITE = 0xe4e6e4;
const CREAM = 0xd4cfc3;
const TIMBER = 0xa5845a;
const ROOF = 0x878b8d;
const SKY_GLASS = 0x9cc3d2;
const CROWN_GLOW = [0.7, 0.88, 1.0];
const WARM = [1.0, 0.86, 0.6];
const BEACON_RED = [1.0, 0.12, 0.08];

const TOWER_TOP = 106.5;
const CROWN = 101;
const PODIUM_TOP = 30.8; // LiDAR p50 30 m; kept above the generic part (30 m) still drawn here
const GALLERIA_TOP = 27;
const LENS_TOP = 31.5;
const LENS_WALL = 29.6; // vertical glazing up to here hides the generic lens part (29 m)

const TOWER = [[10, -136.3], [9.5, -141.1], [9.9, -144.7], [7.6, -146.5], [9.8, -151.4], [9.4, -152.4], [8.8, -152.5], [0.2, -149.1],
  [-7, -145.3], [-13.7, -139.8], [-27.3, -120.5], [-33.2, -107.4], [-35.2, -100.5], [-35.6, -87.7], [-33.6, -81], [-28.6, -76.3],
  [-21.8, -76], [-8.8, -83.9], [-3.6, -90.6], [4.2, -102.5]];
// (its west wall stands 1 m east of the Overture line so the end of the Mall Entrance road beside it stays clear)
const PODIUM = [[-34.6, -69.3], [-26.6, -54.7], [-0.8, -50.7], [36.1, -53.9], [64, -62.7], [70.2, -66.7], [59.1, -79.2], [37, -80.9],
  [30.1, -84.8], [25.3, -90], [20.3, -106.1], [19.7, -131.5], [9.4, -136.8], [3, -103.1], [-4.7, -91.3], [-9.6, -85], [-23.3, -75.2]];
const GALLERIA = [[64.3, -63.3], [35.9, -54.9], [11.9, -51.6], [6.1, 13.4], [5.9, 31.6], [8.1, 43.3], [18.1, 76], [43.9, 30.2],
  [55.7, 52.5], [56.6, 52.4], [65, 25.1], [69.3, -0.6]];
const LENS = [[42.3, -38.4], [41.7, -38.5], [35.5, -11.6], [30.7, 12.9], [31.3, 35.5], [35.8, 25.8], [38.9, 14.1]];

function footY(ctx) {
  let m = 0;
  for (const poly of [TOWER, PODIUM, GALLERIA]) for (const p of poly) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  // galleria: cream walls, timber roof deck, glass lens ridge
  b.prism(GALLERIA, foot, GALLERIA_TOP - 1.5, CREAM, { top: false });
  b.prism(GALLERIA, GALLERIA_TOP - 1.5, GALLERIA_TOP, TIMBER, { top: TIMBER });
  // podium wrapping the tower foot
  b.prism(PODIUM, foot, PODIUM_TOP - 1.2, CREAM, { top: false });
  b.prism(PODIUM, PODIUM_TOP - 1.2, PODIUM_TOP, WHITE, { top: ROOF });
  // tower: glass shaft, a white band, the glowing crown and roof
  b.prism(TOWER, foot, CROWN, GLASS, { top: false });
  b.prism(TOWER, CROWN, CROWN + 1.2, WHITE, { top: false });
  b.prism(TOWER, CROWN + 1.2, TOWER_TOP - 0.8, GLASS, { top: false, emissive: CROWN_GLOW });
  b.prism(TOWER, TOWER_TOP - 0.8, TOWER_TOP, WHITE, { top: ROOF, taper: 0.97 });
  if (!far) {
    b.windowRing(TOWER, PODIUM_TOP + 0.5, CROWN - 0.6, FRAME, { style: 'curtain', bay: 3.4, lit: 0.4, minLen: 4 });
    b.windowRing(PODIUM, 1, PODIUM_TOP - 2, CREAM, { style: 'ribbon', bay: 4, rows: 6, lit: 0.45, minLen: 8, seed: 5 });
    b.windowRing(GALLERIA, 0.6, 5, CREAM, { style: 'curtain', bay: 4, rows: 1, lit: 0.75, minLen: 8, seed: 13 });
    b.windowRing(GALLERIA, 9, GALLERIA_TOP - 3, CREAM, { style: 'ribbon', bay: 4.5, rows: 3, lit: 0.5, minLen: 12, seed: 17 });
    // roof plant on the tower
    b.box(-16, TOWER_TOP, -110, 8, 3, 14, ROOF, { rotY: -0.45 });
  }
  b.bakeAO({ ground: 0, height: 9, base: 0.72 });
  b.ao = false;
  b.prism(LENS, GALLERIA_TOP - 0.2, LENS_WALL, SKY_GLASS, { top: false, emissive: WARM });
  b.prism(LENS, LENS_WALL, LENS_TOP, SKY_GLASS, { taper: 0.5, emissive: WARM });
  b.light(-16, TOWER_TOP + 4, -110, BEACON_RED, far ? 10 : 6, { kind: 'blink', period: 2.2 });
  for (const [x, z] of [[-35, -94], [9, -148], [-3, -91]]) b.light(x, CROWN + 3, z, CROWN_GLOW, far ? 14 : 8);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1100, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(TOWER, f, 30), ...polyCollider(PODIUM, f, PODIUM_TOP), ...polyCollider(GALLERIA, f, GALLERIA_TOP)];
}

export const beacon = { x: 30, y: 40, z: -20 };
