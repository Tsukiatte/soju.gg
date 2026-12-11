// Metropolis at Metrotown (Burnaby): BC's largest mall, a 550 m long three-level cream box between
// Kingsway and Central Blvd. Building model in world axes (no `yaw`), about 1,900 triangles, far LOD
// about 700.
//
// Measured from work/landmark_ref/metrotown.{png,json} (local metres, +x east, +z south):
// MALL is the Overture "Metropolis at Metrotown" outline (95,200 m2) grown 0.55 m and simplified to
// 0.25 m, so it fully encloses the generic building that is still drawn there (replace: false; its
// walls stop at 13 m): LiDAR p50 12 m => roof 14 m with a teal fascia. HALL is the separate block in
// the notch at the origin (LiDAR p50 20.8 m, p90 21.7 m => 22 m), grown the same way. Signature details: rows of ridge skylights over the concourses (the mall
// axis runs at bearing 124 deg), glazed entrance fronts, roof plant, a lit entrance pylon on the
// Kingsway side. The Metrotower offices and condo towers around it are separate generic buildings.
import { Builder, polyCollider } from '../kit.js';

export const id = 'metrotown';

const CREAM = 0xd9ceb6;
const CREAM_DARK = 0xb9ad96;
const TEAL = 0x3f7b88;
const ROOF = 0x767a7c;
const GLASS = 0x9cc0d0;
const PLANT = 0xaeb2b4;
const SKY_GLOW = [0.95, 0.86, 0.62];
const ENTRY_GLOW = [1.0, 0.9, 0.7];

const MALL_ROOF = 14;
const HALL_ROOF = 22;
const FASCIA = 1.4;
const AXIS = (124 * Math.PI) / 180; // concourse direction (compass bearing)
const SKY = { len: 13, w: 6, h: 2.4, du: 17, dv: 38, margin: 7, max: 64 };

const MALL = [[235.3, 38.2], [235.4, 47.8], [192.3, 47.3], [192.4, 45.3], [185.3, 45.5], [185.2, 43.2], [179.4, 43], [172.8, 43.1],
  [172.8, 45.5], [165.6, 45.7], [165.7, 47.5], [163, 47.7], [154.4, 39.2], [128.2, 39.3], [124.5, 43.6],
  [105.6, 43.6], [123.6, 19.7], [117, 15.1], [144.5, -25.4], [169.4, -7.3], [195.8, -43.8], [162.3, -67.7],
  [106.4, -106.3], [80.8, -70], [89, -64], [83.4, -55.6], [87, -52.7], [74.5, -36], [65.1, -22.4], [57.6, -27.4],
  [38.8, -0.3], [29.1, -7.1], [26.5, -3.5], [19.1, -8.6], [21.7, -12.3], [17.2, -15.4], [60.5, -74.1], [30.2, -94.6], [34, -101.1], [16.1, -114.7], [10.4, -115.5],
  [0, -118.2], [-5.5, -120.6], [-23.2, -133.3], [-16.7, -134.4], [-18.1, -141.2], [-29.5, -138.9], [-31, -147.9],
  [-39.6, -146.5], [-40.2, -150.4], [-38.8, -150.7], [-39.5, -154.8], [-37.5, -158.1], [-114.5, -211.3],
  [-114.1, -211.9], [-121.7, -216.9], [-129.3, -205.1], [-122.3, -200.3], [-133.3, -184.4], [-141.1, -189.4],
  [-149, -178.1], [-157.9, -165.2], [-150.5, -160.3], [-178.2, -120.7], [-185.6, -125.5], [-194.7, -112.1],
  [-187.4, -107.1], [-200.2, -88.8], [-204.9, -88], [-213.5, -75.4], [-212.7, -70.7], [-238.5, -33.9],
  [-245.9, -39.3], [-248.4, -38.5], [-253.9, -30.9], [-245.7, -25.1], [-259, -4.1],
  [-197.8, 39.5], [-141.9, 32.1], [-142.6, 28], [-139.2, 27.4], [-139.7, 24.2], [-136.3, 23.6], [-136.7, 21.4],
  [-133.3, 20.8], [-133.8, 18.1], [-125.4, 16.6], [-127.4, 1.6], [-97.1, -3.6], [-81.8, 61.2], [-78.5, 60.6],
  [-78, 63.5], [-74.7, 62.9], [-74.3, 65.4], [-70.6, 64.8], [-67.5, 83.8], [-70.1, 84.2], [-69.5, 87.7],
  [-72.4, 88.2], [-71.9, 91.4], [-75.1, 91.9], [-74.6, 94.4], [-88.2, 96.7], [-69, 109.5], [-31.2, 53.9],
  [-24.5, 58.4], [-22.3, 55.1], [-14.8, 60.1], [-17, 63.4], [-11.4, 67.2], [-63.9, 141.8], [-60, 144.5], [-73.7, 164.5], [-44.1, 184.6], [-39.4, 183.9], [-7.7, 206.1],
  [4.1, 188.5], [76.2, 85.6], [88.2, 94.7], [90.3, 92.1], [99.7, 98.4], [106.5, 89.5], [126.3, 103.3],
  [117.5, 115.8], [155.1, 144.5], [140.5, 165], [160.9, 179.4], [183.4, 147.7], [181.4, 140.2], [172.4, 134.1],
  [164.4, 133.6], [163.9, 126.7], [156.8, 121.9], [162.6, 114.1], [162.6, 112.2], [163.5, 110.8], [177.6, 111.1],
  [236.2, 110.7], [264.8, 111], [264.7, 114.3], [314.1, 113.9], [324.9, 100], [310.7, 90.6], [310.6, 72.1],
  [314.5, 72.1], [314.2, 37.6], [293.5, 22.5], [266.1, 22.7], [266.1, 26.3], [252.4, 26.1]];
// (HALL shares the MALL's notch chain from [-97.1, -3.6] to [-31.2, 53.9] vertex for vertex: the mall draws no
// wall on those edges, the hall's taller wall is the facade there)
const HALL = [[-97.1, -3.6], [-81.8, 61.2], [-78.5, 60.6], [-78, 63.5], [-74.7, 62.9], [-74.3, 65.4], [-70.6, 64.8], [-67.5, 83.8],
  [-70.1, 84.2], [-69.5, 87.7], [-72.4, 88.2], [-71.9, 91.4], [-75.1, 91.9], [-74.6, 94.4], [-88.2, 96.7],
  [-69, 109.5], [-31.2, 53.9], [25.4, -26.6]];
// Roads kept clear of the walls (all >= 1 m outside the kerb line): the Metrotown Station Loop runs between the
// mall's north-west wall and the WING (the Overture outline spanned it, the loop drove into the wall), and two
// service roads that ended in the wall at the notches north-east of the hall now end in a 4 m deep pocket.
const WING = [[-264.8, 4.1], [-203.6, 47.7], [-210.3, 55.1], [-271.9, 12.5]];
// the generic entrance canopy over the loop (cleared from the base map via the "clear" data): a slab 5.6 m up
const CANOPY = [[-210.4, 54.3], [-228.8, 41.6], [-232.4, 46.9], [-210.3, 62.4], [-199.3, 46.3], [-141.8, 35.9], [-142.6, 31.7],
  [-201.6, 41.6]];
const CANOPY_CLEAR = 5.6;
// glazed entrance fronts: [a, b] wall ends as seen from outside (a left)
const ENTRANCES = [[[-197.2, 39.4], [-142.5, 32.1]], [[163.2, 110.2], [265.4, 110.4]], [[-31.4, 53.1], [-24.9, 57.5]],
  [[-22, 54.4], [-14.9, 59.2]], [[-16.6, 62.5], [-10.6, 67]], [[-271, 12.4], [-210.4, 54.3]], [[2.2, 5.4], [-12.9, 26.9]]];
const PYLON = { x: -172, z: 47, h: 30 }; // entrance pylon on the Kingsway / Station Square side

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** order a wall's ends so that windowWall faces away from the building */
function outward(a, e) {
  const len = Math.hypot(e[0] - a[0], e[1] - a[1]);
  const n = [-(e[1] - a[1]) / len, (e[0] - a[0]) / len];
  const m = [(a[0] + e[0]) / 2 + n[0] * 3, (a[1] + e[1]) / 2 + n[1] * 3];
  return inside(MALL, m[0], m[1]) || inside(HALL, m[0], m[1]) || inside(WING, m[0], m[1]) ? [e, a] : [a, e];
}

/** skylight centres on a grid along the concourse axis, kept only where the roof surrounds them */
function skylights() {
  const ax = [Math.sin(AXIS), -Math.cos(AXIS)];
  const ac = [-ax[1], ax[0]];
  const out = [];
  for (let v = -240; v <= 240 && out.length < SKY.max; v += SKY.dv) {
    for (let u = -330; u <= 330 && out.length < SKY.max; u += SKY.du) {
      const x = ax[0] * u + ac[0] * v;
      const z = ax[1] * u + ac[1] * v;
      const m = SKY.margin + SKY.len / 2;
      const ok = [[0, 0], [m, 0], [-m, 0], [0, SKY.margin], [0, -SKY.margin]].every(([du, dv]) =>
        inside(MALL, x + ax[0] * du + ac[0] * dv, z + ax[1] * du + ac[1] * dv));
      if (ok) out.push([x, z]);
    }
  }
  return out;
}
const SKYLIGHTS = skylights();

/**
 * Terrain-following ground storey: every wall of poly is cut into pieces over which the ground varies by at most
 * ~1.5 m; each piece is a wall quad from 0.5 m under the lowest ground along it up to yTop, and gets its window
 * bands from bands[k].fn(highest ground along it) -> [y0, y1, rows] | null (walls at least bands[k].minLen long).
 * The caller draws the rest of the wall from yTop up. skip(i): leave out edge i -> i + 1 entirely.
 */
function groundStorey(b, ctx, poly, yTop, color, bands, skip) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const ccw = area < 0; // same rule as kit windowRing: a -> c seen from outside, a on the left
  for (let i = 0; i < n; i++) {
    if (skip && skip(i)) continue;
    const p = ccw ? poly[i] : poly[(i + 1) % n];
    const q = ccw ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    const nx = -(q[1] - p[1]) / len;
    const nz = (q[0] - p[0]) / len;
    const ns = Math.max(2, Math.ceil(len / 2));
    const g = [];
    for (let j = 0; j <= ns; j++) g.push(ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / ns, p[1] + ((q[1] - p[1]) * j) / ns));
    const k = Math.min(8, Math.max(1, Math.ceil((Math.max(...g) - Math.min(...g)) / 1.5)));
    for (let m = 0; m < k; m++) {
      const gs = g.slice(Math.floor((ns * m) / k), Math.ceil((ns * (m + 1)) / k) + 1);
      const a = [p[0] + ((q[0] - p[0]) * m) / k, p[1] + ((q[1] - p[1]) * m) / k];
      const c = [p[0] + ((q[0] - p[0]) * (m + 1)) / k, p[1] + ((q[1] - p[1]) * (m + 1)) / k];
      const yb = Math.min(...gs) - 0.5;
      if (yTop > yb) b.quad([a[0], yb, a[1]], [c[0], yb, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      bands.forEach((bd, bi) => {
        if (len < (bd.minLen ?? 3)) return;
        const r = bd.fn(Math.max(...gs));
        if (!r) return;
        const cols = Math.max(1, Math.round(len / k / (bd.bay ?? 3.2)));
        b.windowWall(a, c, r[0], r[1], bd.color, { ...bd, cols, rows: r[2], seed: (bd.seed ?? 0) + i * 7 + m + bi });
      });
    }
  }
}

const HALL_KEYS = new Set(HALL.map((p) => p.join(',')));
/** MALL walls (edge i -> i + 1) that are not on the chain shared with the hall, as prism would draw them */
function mallWalls(b, y0, y1, color) {
  const sign = MALL.reduce((s, p, i) => s + p[0] * MALL[(i + 1) % MALL.length][1] - MALL[(i + 1) % MALL.length][0] * p[1], 0) > 0 ? 1 : -1;
  for (let i = 0; i < MALL.length; i++) {
    const a = MALL[i];
    const e = MALL[(i + 1) % MALL.length];
    if (HALL_KEYS.has(a.join(',')) && HALL_KEYS.has(e.join(','))) continue;
    b.quad([a[0], y0, a[1]], [e[0], y0, e[1]], [e[0], y1, e[1]], [a[0], y1, a[1]], color, { out: [(e[1] - a[1]) * sign, 0, -(e[0] - a[0]) * sign] });
  }
}

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < MALL.length; i += 3) m = Math.min(m, ctx.heightAt(MALL[i][0], MALL[i][1]));
  return m - 3;
}
/** the roof stays at least 7 m over the highest ground along the walls (the site rises to the north) */
function roofLift(ctx) {
  let m = 0;
  for (let i = 0; i < MALL.length; i += 3) m = Math.max(m, ctx.heightAt(MALL[i][0], MALL[i][1]));
  return Math.max(0, m + 7 - MALL_ROOF);
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  const lift = roofLift(ctx);
  const mr = MALL_ROOF + lift;
  const hr = HALL_ROOF + lift;
  const shared = (i) => HALL_KEYS.has(MALL[i].join(',')) && HALL_KEYS.has(MALL[(i + 1) % MALL.length].join(','));
  if (far) mallWalls(b, foot, mr - FASCIA, CREAM);
  else {
    // walls per piece from under the ground, shop-front glazing just above it (the site falls ~6 m from the
    // hall to the south-east corner); the glazing also runs along the hall's walls on the shared chain
    groundStorey(b, ctx, MALL, mr - FASCIA, CREAM, [], shared);
    groundStorey(b, ctx, MALL, -1e9, CREAM, [{ color: CREAM_DARK, style: 'curtain', bay: 4, lit: 0.6, minLen: 14, fn: (gm) => [gm + 0.4, gm + 4.2, 1] }]);
  }
  mallWalls(b, mr - FASCIA, mr, TEAL);
  b.prism(MALL, mr, mr, TEAL, { top: ROOF }); // the roof cap only (zero-height walls are dropped)
  b.prism(HALL, foot, hr - FASCIA, CREAM_DARK, { top: false });
  b.prism(HALL, hr - FASCIA, hr, TEAL, { top: ROOF });
  // the wing across the station loop and the entrance canopy over the loop (no supports in the road)
  b.prism(WING, foot, mr - FASCIA, CREAM, { top: false });
  b.prism(WING, mr - FASCIA, mr, TEAL, { top: ROOF });
  let cg = -1e9;
  for (const [x, z] of CANOPY) cg = Math.max(cg, ctx.heightAt(x, z));
  b.prism(CANOPY, cg + CANOPY_CLEAR, cg + CANOPY_CLEAR + 0.5, CREAM_DARK, { top: ROOF, bottom: CREAM });
  if (!far) {
    // shop-front glazing at street level and the glass entrance fronts
    b.windowRing(HALL, 5, hr - FASCIA - 1, CREAM, { style: 'ribbon', bay: 3.5, lit: 0.45, minLen: 10, seed: 7 });
    for (const [p0, p1] of ENTRANCES) {
      const [a, e] = outward(p0, p1);
      b.windowWall(a, e, 0.5, Math.min(mr - FASCIA - 0.6, 10), GLASS, { style: 'curtain', rows: 3, lit: 0.85, offset: 0.7, night: ENTRY_GLOW });
    }
    // roof plant
    for (const [x, z, w, d] of [[-150, -120, 14, 9], [-60, -60, 10, 10], [70, 70, 12, 8], [230, 70, 16, 10], [-200, -10, 10, 8], [120, -60, 9, 12]]) {
      if (inside(MALL, x, z)) b.box(x, mr, z, w, 2.6, d, PLANT, { rotY: AXIS });
    }
  }
  // entrance pylon: a tall teal blade with a lit glass top
  const p = PYLON;
  b.box(p.x, foot, p.z, 4, p.h - foot, 1.6, TEAL);
  b.box(p.x, p.h, p.z, 4.6, 4, 2.2, GLASS, { emissive: ENTRY_GLOW });
  b.bakeAO({ ground: 0, height: 8, base: 0.72 });

  // ridge skylights over the concourses, glowing at night
  b.ao = false;
  const step = far ? 3 : 1;
  for (let i = 0; i < SKYLIGHTS.length; i += step) {
    const [x, z] = SKYLIGHTS[i];
    b.save().translate(x, 0, z).yaw(AXIS);
    b.box(0, mr, 0, SKY.w + 0.6, 0.5, SKY.len + 0.6, ROOF);
    b.box(0, mr + 0.5, 0, SKY.w, SKY.h, SKY.len, GLASS, { taper: [0.12, 1], emissive: SKY_GLOW });
    b.restore();
    if (!far && i % 2 === 0) b.light(x, mr + SKY.h + 0.6, z, SKY_GLOW, 9);
  }
  b.light(p.x, p.h + 2, p.z, ENTRY_GLOW, far ? 16 : 10);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1100, far: (ctx) => construct(ctx, true) };

/** rebuilt when the terrain under the slope arrives */
export function signature(ctx) {
  return Math.round(footY(ctx)) + ':' + Math.round(roofLift(ctx));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(MALL, f, MALL_ROOF), ...polyCollider(HALL, f, HALL_ROOF), ...polyCollider(WING, f, MALL_ROOF)];
}

export const beacon = { x: 0, y: 32, z: 0 };
