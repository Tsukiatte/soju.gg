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
const T3 = [[-134.5, 26.2], [-69.3, 25.7], [-67.2, 23.9], [-66.4, 21.8], [-70.4, 8.7], [-72.2, 7.4], [-132.4, 7.8],
  [-133.7, 8], [-135.6, 10.5]]; // part 252, the second hotel tower at the west end
const T3_TOP = 59.3;
const POD = [[-16.5, 25.7], [-17.8, 24.5], [-18.9, 22.6], [-18.7, -33.6], [-25.8, -33], [-27.2, -31.2], [-58.5, -18.4],
  [-66.7, -18.5], [-67.6, -24.3], [-92.3, -24], [-114.1, -26.5], [-129.9, -29.6], [-131.5, -28.4], [-136.5, -3.7],
  [-136.3, 3.3], [-134.8, 8.9], [-132.4, 7.8], [-72.2, 7.4], [-70.4, 8.7], [-66.4, 21.8], [-67.2, 23.9], [-69.3, 25.7]]; // part 251
const POD_TOP = 35.6;

function footY(ctx) {
  let m = 0;
  for (const p of POD.concat(T1)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** a glass volume with a dark crown band and window grid */
function volume(b, poly, y0, y1, color, detailed, seed, rows) {
  if (!detailed) {
    b.prism(poly, y0, y1, color, { top: ROOF });
    return;
  }
  b.prism(poly, y0, y1 - 1.4, color, { top: false });
  b.prism(poly, y1 - 1.4, y1, BRONZE_DARK, { top: ROOF });
  b.windowRing(poly, Math.max(y0, 0) + 0.4, y1 - 1.8, color, { style: 'curtain', bay: 2.4, rows, lit: 0.5, minLen: 1.2, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // towers rise from the ground at the east end; the link wedge between them
  volume(b, T1, foot, T1_TOP, BRONZE, detailed, 3, 22);
  volume(b, T2, foot, T2_TOP, BRONZE_B, detailed, 11, 15);
  volume(b, LINK, foot, LINK_TOP, GLASS, detailed, 19, 12);
  volume(b, T3, foot, T3_TOP, BRONZE_B, detailed, 23, 16);
  // podium: dark glass base, bronze body, planted terrace on top
  if (detailed) {
    b.prism(POD, foot, 6, GLASS, { top: false });
    b.prism(POD, 6, POD_TOP - 1.2, BRONZE, { top: false });
    b.prism(POD, POD_TOP - 1.2, POD_TOP, BRONZE_DARK, { top: GREEN });
  } else {
    b.prism(POD, foot, POD_TOP, BRONZE, { top: GREEN });
  }
  if (detailed) {
    b.windowRing(POD, 0.4, 5.6, GLASS, { style: 'curtain', bay: 4, rows: 1, lit: 0.9, minLen: 3, seed: 30 });
    b.windowRing(POD, 7, POD_TOP - 1.6, BRONZE, { style: 'curtain', bay: 3.2, rows: 7, lit: 0.35, minLen: 3, seed: 31 });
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
