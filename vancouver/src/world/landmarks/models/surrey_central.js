// Surrey Central City (Bing Thom, 2003), King George Blvd & 102 Ave: the curved, prow-shaped glass office tower,
// the SFU Surrey podium and galleria (long timber roof with a glazed lens ridge) built on top of the Central City
// shopping centre, the shopping centre itself (low, flat-roofed, beige, with roof skylights), and the paved plaza on
// its north side between the tower, the curved glass SFU front and the mall's north entrance wing that faces
// Surrey Central station and the bus loop. Building model in world axes (no `yaw`).
//
// Signs (plain block letters, no logos): SFU SURREY / SIMON FRASER UNIVERSITY on a dark band over the curved glass
// SFU front facing the plaza (north), CENTRAL CITY on the white fascia of the mall's north entrance wing (faces
// north-north-east, towards the station and the bus loop).
//
// Measured (local metres, +x east, +z south, origin = landmark point): TOWER = Overture part "Central City Office
// Tower" grown 0.8 m (LiDAR roof 106.5 m); PODIUM = the part wrapping its south side (LiDAR p50 30 m); GALLERIA = the
// long wedge part (LiDAR p50 25.1 m) and LENS its glazed ridge; SKIRT = generic part tower:85:32 (26.8 m), the
// curved glass band in front of the podium on the plaza side; MALL = generic part tower:85:25 (the whole shopping
// centre outline, 11 m). Civic Plaza (City Hall, library, 3 Civic Plaza) is the separate surrey_civic_plaza model.
// Roads kept clear: 102 Ave north of the plaza (paving >= 6 m from its centreline), the mall lane along the west
// wall (fl 0), Mall Access along the east wall, Mall Entrance west of the tower.
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, pave, tree, lamp, bench, planter } from './_ccb_civic.js';

export const id = 'surrey_central';

const GLASS = 0x5c8c9e;
const FRAME = 0xa8c0ca;
const WHITE = 0xe4e6e4;
const CREAM = 0xd4cfc3;
const TIMBER = 0xa5845a;
const ROOF = 0x878b8d;
const SKY_GLASS = 0x9cc3d2;
const MALL_WALL = 0xd2c8b4;
const MALL_BAND = 0xb3ab9c;
const MALL_ROOF = 0x9a9b97;
const SKIRT_GLASS = 0x6e98a8;
const BAND_DARK = 0x2e3338;
const FASCIA = 0xeeeeea;
const CANOPY = 0x9fb8c2;
const PAVING = 0xb7b1a5;
const PLANT = 0x7d7a74;
const CROWN_GLOW = [0.7, 0.88, 1.0];
const WARM = [1.0, 0.86, 0.6];
const SIGN_GLOW = [0.95, 0.95, 0.9];
const BEACON_RED = [1.0, 0.12, 0.08];
const DEG = Math.PI / 180;

const TOWER_TOP = 106.5;
const CROWN = 101;
const PODIUM_TOP = 30.8;
const GALLERIA_TOP = 27;
const LENS_TOP = 31.5;
const LENS_WALL = 29.6;
const SKIRT_TOP = 26.8;
const MALL_TOP = 9.6; // wall top; the parapet band runs to MALL_TOP + 1.1
const ROOF_Y = MALL_TOP + 1.1;

const TOWER = [[10, -136.3], [9.5, -141.1], [9.9, -144.7], [7.6, -146.5], [9.8, -151.4], [9.4, -152.4], [8.8, -152.5], [0.2, -149.1],
  [-7, -145.3], [-13.7, -139.8], [-27.3, -120.5], [-33.2, -107.4], [-35.2, -100.5], [-35.6, -87.7], [-33.6, -81], [-28.6, -76.3],
  [-21.8, -76], [-8.8, -83.9], [-3.6, -90.6], [4.2, -102.5]];
const PODIUM = [[-34.6, -69.3], [-26.6, -54.7], [-0.8, -50.7], [36.1, -53.9], [64, -62.7], [70.2, -66.7], [59.1, -79.2], [37, -80.9],
  [30.1, -84.8], [25.3, -90], [20.3, -106.1], [19.7, -131.5], [9.4, -136.8], [3, -103.1], [-4.7, -91.3], [-9.6, -85], [-23.3, -75.2]];
const GALLERIA = [[64.3, -63.3], [35.9, -54.9], [11.9, -51.6], [6.1, 13.4], [5.9, 31.6], [8.1, 43.3], [18.1, 76], [43.9, 30.2],
  [55.7, 52.5], [56.6, 52.4], [65, 25.1], [69.3, -0.6]];
const LENS = [[42.3, -38.4], [41.7, -38.5], [35.5, -11.6], [30.7, 12.9], [31.3, 35.5], [35.8, 25.8], [38.9, 14.1]];
// curved glass band in front of the podium (generic tower:85:32, a closed band polygon)
const SKIRT = [[62.7, -75.2], [67.8, -88.9], [53.2, -86.2], [42.5, -86.5], [31.8, -89.3], [25.9, -96.7], [22.1, -106.7], [20.7, -119.6],
  [21.1, -134.8], [8.7, -141.1], [9.2, -136.4], [19.2, -131.6], [18.9, -119.4], [19.8, -106], [21.5, -98], [24.9, -89.8], [29.9, -84.4],
  [36.8, -80.4], [45.4, -79.1], [58.8, -78.8]];
// the shopping centre (generic tower:85:25)
const MALL = [[83.6, -52.3], [83.5, -53.6], [76.4, -53.4], [76.4, -88], [93.9, -93.1], [118.3, -103.4], [97.2, -107.4], [72.8, -115.4],
  [58.7, -98.5], [54.8, -94.8], [47, -89.5], [46.9, -87.3], [38.2, -88.9], [35, -90.3], [29.8, -94.6], [26.4, -100.4], [23.7, -109.1],
  [22.8, -115.4], [22.4, -122.4], [23.1, -135.1], [18.8, -137.2], [18.8, -138.1], [16.2, -139.3], [17.1, -145.3], [8.4, -149.9],
  [9.1, -151.8], [0.5, -148.4], [-7.6, -153.4], [-5.3, -157.4], [-32.3, -171.3], [-37.5, -171.8], [-39.2, -169.5], [-54.8, -152.6],
  [-55.2, -152.9], [-88.9, -118.9], [-100.6, -104.5], [-76.4, -90.8], [-70.6, -86.7], [-53.1, -78.4], [-35.3, -68.3], [-27.5, -54.8],
  [-31.4, -44.3], [-76.5, 41.4], [-79.1, 39.9], [-83.4, 48.2], [-109.5, 34], [-122, 62], [-118, 84], [-11.8, 152.9], [-7.8, 145.6],
  [44.1, 174.4], [62.2, 156.6], [65.2, 159.7], [164.9, 160.4], [165.2, 125.5], [166.3, 125.4], [166.6, 92.6], [164.7, 92.6],
  [164.7, 89.5], [156.4, 89.6], [156.4, 86.6], [158.8, 86.6], [158.7, 78.3], [157.1, 78.2], [157.2, 73.3], [158.6, 73.3],
  [158.7, 61.7], [156.9, 61.7], [157.2, 22], [158.4, 21.1], [158.4, 16], [157.3, 14.6], [157.3, 11.6], [160.7, 11.5], [162, 10.1],
  [162.9, 7.9], [162.9, -3.6], [164.7, -3.6], [164.7, -4.8], [165.3, -4.8], [165.5, -33.5], [166.9, -34.4], [167.1, -49.1],
  [166.2, -50.3], [164.4, -51.2], [169.4, -51.3], [164.6, -66.4], [134, -66.9], [132.8, -68.5], [127.2, -68.5], [125.3, -62.9],
  [127.4, -62.9], [127.4, -58.4], [126.2, -58.4], [126.2, -53.8], [116.2, -53.9], [116.2, -55.8], [115.2, -56.5], [109.7, -56.4],
  [109.1, -54], [95.4, -54.2], [95.4, -52.1]];
// west podium wrapping the tower foot (generic tower:85:27, LiDAR 49.5 m is the tower spilling into it: modelled at
// the SFU podium height) and the raised anchor-store block on the east side (generic tower:85:30, 14.3 m)
const WEST = [[0.5, -148.4], [-7.6, -153.4], [-5.3, -157.4], [-32.3, -171.3], [-37.5, -171.8], [-39.2, -169.5], [-54.8, -152.6],
  [-88.9, -118.9], [-100.6, -104.5], [-76.4, -90.8], [-70.6, -86.7], [-53.1, -78.4], [-35.3, -68.3], [-22.9, -74.8], [-28.1, -76.9],
  [-32.8, -81.3], [-34.8, -87.8], [-34.4, -100.3], [-32.4, -107.2], [-26.6, -120.1], [-13.1, -139.2], [-6.6, -144.6]];
const WEST_TOP = 21.5;
// far LOD subsets (same winding)
const TOWER_FAR = [[10, -136.3], [9.8, -151.4], [0.2, -149.1], [-13.7, -139.8], [-27.3, -120.5], [-35.2, -100.5], [-35.6, -87.7],
  [-28.6, -76.3], [-21.8, -76], [-3.6, -90.6]];
const WEST_FAR = [[0.5, -148.4], [-37.5, -171.8], [-100.6, -104.5], [-35.3, -68.3], [-22.9, -74.8], [-34.4, -100.3], [-13.1, -139.2]];
const ANCHOR = [[100.4, 9.2], [100.2, 44.1], [91.6, 44], [91.6, 62.1], [99.9, 62.1], [99.7, 88.4], [118.9, 88.6], [119.2, 9.2]];
const ANCHOR_TOP = 14.3;
// far LOD outline of the mall (a subset of the vertices above, same winding)
const MALL_FAR = [[83.6, -52.3], [76.4, -88], [118.3, -103.4], [72.8, -115.4], [58.7, -98.5], [23.1, -135.1], [-37.5, -171.8],
  [-100.6, -104.5], [-27.5, -54.8], [-31.4, -44.3], [-76.5, 41.4], [-109.5, 34], [-122, 62], [-118, 84], [-11.8, 152.9], [44.1, 174.4],
  [62.2, 156.6], [164.9, 160.4], [166.6, 92.6], [167.1, -49.1], [164.6, -66.4], [127.2, -68.5], [95.4, -52.1]];
// plaza between the tower, the SFU front and the mall's entrance wing (two convex pieces, >= 1 m off every wall)
const PLAZA_A = [[24, -133], [48, -135], [62, -118], [56, -100.5], [47, -91.2], [38, -91.2], [30.2, -96.2], [25.2, -108]];
const PLAZA_B = [[62, -118], [70.5, -117.8], [62.5, -103.5], [56, -100.5]];
// signs: [a, c] = wall chord seen from outside, a on the left
const SFU_A = [53.2, -86.2];
const SFU_C = [31.8, -89.3];
const CC_A = [97.2, -107.4];
const CC_C = [72.8, -115.4];

function footY(ctx) {
  let m = 0;
  for (const poly of [TOWER, PODIUM, GALLERIA, MALL_FAR]) for (const p of poly) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** local frame of a wall chord a -> c: origin at its middle, builder yawed so local -z points out of the wall */
function wallYaw(b, a, c) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz);
  // outward normal of a wall seen from outside with a on the left = (-dz, dx) / len (as kit windowWall)
  const nx = -dz / len;
  const nz = dx / len;
  const bearing = Math.atan2(nx, -nz);
  b.save().translate((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2).yaw(bearing);
  return { len, nx, nz, bearing };
}

/** ground-floor shop windows on every mall wall longer than 5 m, the band 0.5 m over the higher end of the wall */
function storefronts(b, ctx) {
  const ccw = MALL.reduce((s, p, i) => s + p[0] * MALL[(i + 1) % MALL.length][1] - MALL[(i + 1) % MALL.length][0] * p[1], 0) < 0;
  for (let i = 0; i < MALL.length; i++) {
    const p = MALL[i];
    const q = MALL[(i + 1) % MALL.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 5) continue; // (the plaza-side curve is made of 6 - 9 m chords: they get glass too)
    const y0 = Math.max(ctx.heightAt(p[0], p[1]), ctx.heightAt(q[0], q[1]), ctx.heightAt((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) + 0.5;
    if (y0 + 3.6 > MALL_TOP - 0.5) continue;
    // (curtain: full-height shop glazing; the old 'ribbon' band read as a thin stripe on a blank 10 m wall)
    b.windowWall(ccw ? p : q, ccw ? q : p, y0, y0 + 3.4, MALL_WALL, { style: 'curtain', cols: Math.max(1, Math.round(len / 3.5)), rows: 1, lit: 0.7, seed: i });
  }
}

function plaza(b, ctx) {
  const g = groundFn(ctx);
  pave(b, ctx, PLAZA_A, PAVING, { skirt: CIVIC.paving2 });
  pave(b, ctx, PLAZA_B, PAVING, { skirt: CIVIC.paving2 });
  const lift = 0.2;
  for (const [x, z] of [[30, -128], [40, -129.5], [52, -125], [58, -112], [33, -104], [44, -97]]) tree(b, x, g(x, z) + lift, z, 7.5);
  for (const [x, z] of [[27, -118], [46, -112], [60, -108], [36, -130]]) lamp(b, x, g(x, z) + lift, z, 5);
  bench(b, 38, g(38, -110) + lift, -110);
  bench(b, 50, g(50, -104) + lift, -104, 0.6);
  bench(b, 30, g(30, -112) + lift, -112, Math.PI / 2);
  planter(b, g, 41, -120, 6, 2.2, { color: PLANT });
  planter(b, g, 53, -116, 2.2, 6, { color: PLANT });
}

function signs(b, ctx, foot) {
  // SFU front: a dark band standing on the curved glass, 0.4 m outside the chord (the glass bows in behind it)
  const s = wallYaw(b, SFU_A, SFU_C);
  b.box(0, 20.2, 1.1, s.len - 0.6, 3.6, 3.0, BAND_DARK, { bottom: true });
  addText(b, 'SFU SURREY', { x: 0, y: 22.75, z: -0.4, facing: 0, height: 1.55, color: 0xffffff, glow: SIGN_GLOW, maxWidth: s.len - 3 });
  addText(b, 'SIMON FRASER UNIVERSITY', { x: 0, y: 20.95, z: -0.4, facing: 0, height: 0.62, color: 0xdfe3e6, glow: SIGN_GLOW, maxWidth: s.len - 3 });
  // entrance canopy under it (glass on a timber edge beam), doors behind
  b.box(0, 4.3, -1.3, 13, 0.4, 3.4, TIMBER, { top: CANOPY, bottom: true });
  // glazed entrance doors under the canopy (the mall wall stands 0.15 - 0.55 m out of this chord here: the door
  // front at 1.1 m stays >= 0.25 m proud of it); without them the canopy read as a loose timber bar
  b.box(0, foot, -0.95, 9, 4.25 - foot, 0.3, 0x2f3c44, { emissive: [0.55, 0.5, 0.4] });
  b.restore();
  // mall entrance wing: white fascia rising above the parapet, glass canopy over the doors
  const c = wallYaw(b, CC_A, CC_C);
  b.box(0, 5.2, -0.1, c.len - 2, 8.3, 1.4, FASCIA);
  addText(b, 'CENTRAL CITY', { x: 0, y: 10.2, z: -0.8, facing: 0, height: 2.0, color: 0x23465e, sideColor: 0x1a3445, depth: 0.15, glow: [0.85, 0.92, 1.0], maxWidth: c.len - 5 });
  b.box(0, 4.6, -2.6, 16, 0.35, 3.6, CANOPY, { emissive: [0.4, 0.45, 0.5], bottom: true });
  b.box(0, foot, -0.9, 10, 4.45 - foot, 0.4, 0x2f3c44, { emissive: [0.55, 0.5, 0.4] }); // glazed doors
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  if (far) {
    b.prism(MALL_FAR, foot, ROOF_Y, MALL_WALL, { top: MALL_ROOF });
    b.prism(GALLERIA, ROOF_Y - 0.5, GALLERIA_TOP, TIMBER, { top: TIMBER });
    b.prism(PODIUM, ROOF_Y - 0.5, PODIUM_TOP, CREAM, { top: ROOF });
    b.prism(WEST_FAR, ROOF_Y, WEST_TOP, CREAM, { top: ROOF });
    b.prism(TOWER_FAR, foot, TOWER_TOP, GLASS, { top: ROOF, emissive: [0.12, 0.16, 0.2] });
    b.prism(LENS, GALLERIA_TOP - 0.2, LENS_TOP, SKY_GLASS, { taper: 0.5, emissive: WARM });
    b.light(-16, TOWER_TOP + 4, -110, BEACON_RED, 10, { kind: 'blink', period: 2.2 });
    return b.toObject(id + ':far');
  }
  // shopping centre: beige walls, darker parapet band, grey roof with skylights and plant
  b.prism(MALL, foot, MALL_TOP, MALL_WALL, { top: false });
  b.prism(MALL, MALL_TOP, ROOF_Y, MALL_BAND, { top: MALL_ROOF });
  storefronts(b, ctx);
  b.box(83, ROOF_Y - 0.3, 20, 24, 1.3, 5, SKY_GLASS, { taper: [1, 0.35], emissive: WARM });
  b.box(137, ROOF_Y - 0.3, 45, 5, 1.2, 190, SKY_GLASS, { taper: [0.35, 1], emissive: WARM });
  b.box(-40, ROOF_Y - 0.3, 60, 5, 1.2, 70, SKY_GLASS, { taper: [0.35, 1], emissive: WARM, rotY: -0.49 });
  b.prism(ANCHOR, ROOF_Y - 0.5, ANCHOR_TOP, MALL_BAND, { top: MALL_ROOF });
  b.prism(WEST, ROOF_Y, WEST_TOP - 1, CREAM, { top: false }); // (its outer edges are mall edges: start on the parapet, no overlap)
  b.prism(WEST, WEST_TOP - 1, WEST_TOP, WHITE, { top: ROOF });
  b.windowRing(WEST, ROOF_Y + 0.6, WEST_TOP - 1.6, CREAM, { style: 'ribbon', bay: 4, rows: 3, lit: 0.45, minLen: 8, seed: 41 });
  for (const [x, z, w, d] of [[-60, 90, 9, 6], [-20, 60, 7, 7], [100, 130, 10, 6], [140, -30, 8, 8], [90, 60, 7, 5], [-60, -120, 8, 6]]) {
    b.box(x, ROOF_Y - 0.2, z, w, 2.4, d, 0x8c8f90);
  }
  // galleria: cream walls above the mall roof, timber roof deck, glass lens ridge
  b.prism(GALLERIA, ROOF_Y - 0.5, GALLERIA_TOP - 1.5, CREAM, { top: false });
  b.prism(GALLERIA, GALLERIA_TOP - 1.5, GALLERIA_TOP, TIMBER, { top: TIMBER });
  // SFU podium and the curved glass skirt on the plaza side
  b.prism(PODIUM, foot, PODIUM_TOP - 1.2, CREAM, { top: false }); // (its west corner stands 1 m out of the mall)
  b.prism(PODIUM, PODIUM_TOP - 1.2, PODIUM_TOP, WHITE, { top: ROOF });
  b.prism(SKIRT, foot, SKIRT_TOP, SKIRT_GLASS, { top: WHITE });
  // tower: glass shaft, a white band, the glowing crown and roof
  b.prism(TOWER, foot, CROWN, GLASS, { top: false });
  b.prism(TOWER, CROWN, CROWN + 1.2, WHITE, { top: false });
  b.prism(TOWER, CROWN + 1.2, TOWER_TOP - 0.8, GLASS, { top: false, emissive: CROWN_GLOW });
  b.prism(TOWER, TOWER_TOP - 0.8, TOWER_TOP, WHITE, { top: ROOF, taper: 0.97 });
  b.windowRing(TOWER, PODIUM_TOP + 0.5, CROWN - 0.6, FRAME, { style: 'curtain', bay: 3.4, lit: 0.4, minLen: 4 });
  b.windowRing(PODIUM, ROOF_Y + 0.5, PODIUM_TOP - 2, CREAM, { style: 'ribbon', bay: 4, rows: 4, lit: 0.45, minLen: 8, seed: 5 });
  b.windowRing(GALLERIA, ROOF_Y + 0.5, GALLERIA_TOP - 3, CREAM, { style: 'ribbon', bay: 4.5, rows: 2, lit: 0.5, minLen: 12, seed: 17 });
  b.windowRing(SKIRT, 0.4, SKIRT_TOP - 1, FRAME, { style: 'curtain', bay: 3.2, rows: 6, lit: 0.55, minLen: 6, seed: 9 });
  b.box(-16, TOWER_TOP, -110, 8, 3, 14, ROOF, { rotY: -0.45 });
  plaza(b, ctx);
  b.bakeAO({ ground: 0, height: 9, base: 0.72 });
  b.ao = false;
  signs(b, ctx, foot);
  b.prism(LENS, GALLERIA_TOP - 0.2, LENS_WALL, SKY_GLASS, { top: false, emissive: WARM });
  b.prism(LENS, LENS_WALL, LENS_TOP, SKY_GLASS, { taper: 0.5, emissive: WARM });
  b.light(-16, TOWER_TOP + 4, -110, BEACON_RED, 6, { kind: 'blink', period: 2.2 });
  for (const [x, z] of [[-35, -94], [9, -148], [-3, -91]]) b.light(x, CROWN + 3, z, CROWN_GLOW, 8);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(MALL, f, ROOF_Y), ...polyCollider(TOWER, f, 30)];
}

export const beacon = { x: 30, y: 40, z: -20 };

// (exported for the scratch checks of branch htp_ccb)
export const _plan = { MALL, PLAZA_A, PLAZA_B, SKIRT, DEG };
