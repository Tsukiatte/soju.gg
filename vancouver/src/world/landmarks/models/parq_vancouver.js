// Parq Vancouver (2017), 39 Smithe St beside BC Place: a casino resort whose hotel towers stand at
// both ends of a big podium. Towers and podium are wrapped in angled copper-bronze glass; the podium
// roof is a planted terrace.
// Massing from the generic buildings it replaces (Overture group 77): taller hotel tower part 254 to
// 81.8 m, second tower part 253 to 57 m with the link wedge part 255 to 46.3 m, podium part 251 to 35.6 m.
// The 59.3 m slab at the far west end of the group (part 252) is read as the second hotel tower.
// Frame: yaw 45 deg (downtown grid). Local -z points north-east, +x south-east (towards BC Place).
import { Builder, polyCollider } from '../kit.js';

export const id = 'parq_vancouver';
export const yaw = Math.PI / 4;

const BRONZE = 0x9a6c45;
const BRONZE_B = 0xb07e50;
const BRONZE_DARK = 0x5e4430;
const GLASS = 0x6b6156;
const GREEN = 0x5c8a3c;
const GREEN_DARK = 0x45702b;
const ROOF = 0x7f7a73;
const WARM = [1.0, 0.75, 0.45];
const GOLD = [1.0, 0.7, 0.35];

const T1 = [[13.8, -27.6], [21.9, -72.5], [19.1, -73.7], [-0.8, -47.9], [-8.6, -41.6], [-8.8, -40.2], [-2.5, -29.3],
  [7, -21.8], [9.1, -21.7]]; // part 254
const T1_TOP = 81.8;
const T2 = [[0.1, -25.7], [0.8, -26.7], [-2.5, -29.3], [-8.8, -40.2], [-8.6, -41.6], [-18.7, -33.6], [-18.9, 22.6],
  [-17.8, 24.5], [-16.5, 25.7], [-0.7, 25.7], [1.6, 15.1], [1.1, -24.7]]; // part 253
const T2_TOP = 57;
const LINK = [[1.6, 15.1], [13.8, -27.6], [9.1, -21.7], [7, -21.8], [0.8, -26.7], [0.1, -25.7], [1.1, -24.7]]; // part 255
const LINK_TOP = 46.3;
const T3 = [[-134.5, 25.1], [-69.3, 24.6], // Smithe St face pulled 1.1 m back off the sidewalk
  [-67.2, 23.9], [-66.4, 21.8], [-70.4, 8.7], [-72.2, 7.4], [-132.4, 7.8],
  [-133.7, 8], [-135.6, 10.5]]; // part 252, the second hotel tower at the west end
const T3_TOP = 59.3;
const POD = [[-16.5, 25.7], [-17.8, 24.5], [-18.9, 22.6], [-18.7, -33.6], [-25.8, -33], [-27.2, -31.2], [-58.5, -18.4],
  [-66.7, -18.5], [-67.6, -24.3], [-92.3, -24], [-114.1, -26.5], [-129.9, -29.6], [-131.5, -28.4], [-136.5, -3.7],
  [-136.3, 3.3], [-134.8, 8.9], [-132.4, 7.8], [-72.2, 7.4], [-70.4, 8.7], [-66.4, 21.8], [-67.2, 23.9], [-69.3, 24.6]]; // part 251 (Smithe St corner pulled 1.1 m off the sidewalk)
const POD_TOP = 35.6;
const STREET_TOP = 7; // lit street storey

function footY(ctx) {
  let m = 0;
  for (const p of POD.concat(T1)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/**
 * Street storey on a slope: the walls of `poly` run from 1.2 m under the terrain (and at least down to local
 * y 1.8) at each corner (sampled every <= 10 m) up to y1, and the shopfront glazing of each piece starts at its own pavement, so the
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
      // footing at least down to local y 1.8 (the ground climbs ~4 m along the north-east face of the podium)
      b.quad([p[0], Math.min(hp - 1.2, 1.8), p[1]], [q[0], Math.min(hq - 1.2, 1.8), q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, { out: [nx, 0, nz] });
      if (!g || len / n < (g.minLen ?? 3) || (g.skip && g.skip.includes(i))) continue;
      const gy0 = Math.max(hp, hq) + 0.3;
      const gy1 = Math.min(y1 - 0.3, gy0 + g.h);
      if (gy1 - gy0 > 1.2) b.windowWall(p, q, gy0, gy1, g.color ?? color, { ...g, cols: Math.max(1, Math.round(len / n / (g.bay ?? 3))), seed: (g.seed ?? 0) + i * 7 + k });
    }
  }
}

/** a glass volume: lit street storey stepping with the slope, then bronze glass with a dark crown band */
function volume(b, ctx, poly, y1, color, detailed, seed, rows, roof = ROOF) {
  if (!detailed) {
    b.prism(poly, footY(ctx), y1, color, { top: roof });
    return;
  }
  streetStorey(b, ctx, poly, STREET_TOP, GLASS, { h: 5.4, style: 'curtain', bay: 4, rows: 1, lit: 0.9, minLen: 3, seed: seed + 50 });
  b.prism(poly, STREET_TOP, y1 - 1.4, color, { top: false });
  b.prism(poly, y1 - 1.4, y1, BRONZE_DARK, { top: roof });
  b.windowRing(poly, STREET_TOP + 0.4, y1 - 1.8, color, { style: 'curtain', bay: 2.4, rows, lit: 0.5, minLen: 1.2, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // towers rise from the ground at the east end; the link wedge between them
  volume(b, ctx, T1, T1_TOP, BRONZE, detailed, 3, 21);
  volume(b, ctx, T2, T2_TOP, BRONZE_B, detailed, 11, 14);
  volume(b, ctx, LINK, LINK_TOP, GLASS, detailed, 19, 11);
  volume(b, ctx, T3, T3_TOP, BRONZE_B, detailed, 23, 15);
  // podium: lit street storey, bronze body, planted terrace on top
  volume(b, ctx, POD, POD_TOP, BRONZE, detailed, 30, 7, GREEN);
  if (detailed) {
    // roof terrace: lawn paths, planters, trees, a glass pavilion
    b.box(-90, POD_TOP + 0.15, -8, 70, 0.25, 4, 0xbfb49c);
    for (const [x, z] of [[-40, -10], [-55, -4], [-75, -14], [-100, 0], [-115, -14], [-125, -2], [-30, 5], [-48, 14]]) {
      b.cylinder(x, POD_TOP, z, 0.25, 0.25, 2.2, 0x5a4632, { n: 4 });
      b.cylinder(x, POD_TOP + 2, z, 2.3, 0.3, 4, GREEN_DARK, { n: 6 });
    }
    b.box(-60, POD_TOP, 2, 14, 4, 8, GLASS, { top: BRONZE_DARK });
    // tower plant screens
    b.box(8, T1_TOP, -48, 8, 3, 10, BRONZE_DARK, { rotY: -0.65, top: ROOF });
    b.box(-9, T2_TOP, 0, 10, 3, 18, BRONZE_DARK, { top: ROOF });
    b.box(-100, T3_TOP, 17, 24, 3, 8, BRONZE_DARK, { top: ROOF });
    for (const [x, z] of [[-17, 24], [-17, -30], [20, -72]]) b.light(x, 8, z, GOLD, 6);
  }
  b.bakeAO({ ground: foot, height: 8, base: 0.8 });
  // gold night glow along the tower crowns
  b.ao = false;
  b.light(8, T1_TOP + 3.5, -48, [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 3.0 });
  b.light(12, T1_TOP - 3, -40, WARM, detailed ? 5 : 9);
  b.light(-9, T2_TOP - 3, 0, WARM, detailed ? 5 : 9);
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(POD, f, 6), ...polyCollider(T1, f, 6), ...polyCollider(T2, f, 6), ...polyCollider(LINK, f, 6), ...polyCollider(T3, f, 6)];
}

export const beacon = { x: 5, y: T1_TOP + 12, z: -45 };
