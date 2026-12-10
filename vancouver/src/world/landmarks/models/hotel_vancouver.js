// Fairmont Hotel Vancouver (1939), 900 W Georgia St at Burrard: the chateau-style stone tower with the
// steep green copper roof. About 2,600 triangles near, ~300 far.
// Massing from the generic building data it replaces (one Overture group, 17 parts, cleared via the
// data "clear" circle): an H plan on a 20 m podium that fills the lot. The central block (39 x 24 m)
// rises to 80 m under a steep copper hip roof to 105 m (flagpole finial to 111 m); the two wings on the
// Burrard and Hornby sides rise to 60 m (40 m outer setback) under their own copper hip roofs with a
// big gabled bay on the outer face. Rows of copper dormers on the roofs.
// Frame: yaw 0.768 rad (44 deg, the downtown grid); local -z points north-east to W Georgia St,
// -x north-west to Burrard St, +x south-east to Hornby St, +z towards Robson St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'hotel_vancouver';
export const yaw = 0.768;

const STONE = 0xbdb5a3;
const STONE_DARK = 0xa59c88;
const TRIM = 0xd6cfbf;
const COPPER = 0x5f9f86;
const COPPER_DARK = 0x4b8670;
const BRONZE = 0x3e3328;
const FLOOD = [0.75, 0.95, 0.8];
const WARM = [1.0, 0.8, 0.5];
const DOOR_GLOW = [0.62, 0.46, 0.27];

const rect = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

// podium (whole lot, 20.2 m): the generic part outline, squared to the grid
const PODIUM = [[39.5, -28.9], [-38.6, -28.9], [-38.6, 28.4], [-28.1, 28.4], [-28.1, 38.9], [-39.2, 38.9], [-39.2, 51],
  [-14.4, 51], [-14.4, 46], [31.5, 46], [31.5, 28.4], [39.5, 28.4]];
const PODIUM_TOP = 20.2;
const SKIRTS = [rect(-38.6, -19.0, -28.9, 28.4), rect(19.0, 39.5, -28.9, 28.4)]; // to 40 m
const SKIRT_TOP = 40;
const WINGS = [rect(-36.0, -19.0, -25.6, 24.2), rect(19.0, 36.0, -25.6, 24.2)]; // to 60 m
const WING_TOP = 60;
const WING_ROOF_H = 12;
const CENTRE = rect(-19.4, 19.5, -13.0, 11.4); // to 80 m
const CENTRE_TOP = 80;
const ROOF = { x: 0.05, z: -1.0, w: 36, d: 21.2, h: 25 }; // main copper roof, 80 -> 105 m
const ROOF_RIDGE = ROOF.w - ROOF.d;
const FINIAL_TOP = 111;

/** lowest terrain under the lot (relative to the origin), minus a footing */
function footY(ctx) {
  let m = 0;
  for (const p of PODIUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

/** one copper dormer: front face at `f` on the axis of the outward normal `dir` ('-z' | '+z' | '-x' | '+x') */
function dormer(b, dir, f, along, y, w, h, deep) {
  const axisZ = dir === '-z' || dir === '+z';
  const sgn = dir[0] === '-' ? 1 : -1; // the body runs from the front face back into the roof
  const c = f + sgn * deep / 2;
  if (axisZ) {
    b.box(along, y, c, w, h, deep, TRIM, { top: false });
    b.gable(along, y + h, c, w + 0.3, 1.6, deep, COPPER_DARK, { axis: 'z' });
    b.box(along, y + 0.5, f - sgn * 0.08, w * 0.55, h - 1.0, 0.1, BRONZE, { emissive: WARM });
  } else {
    b.box(c, y, along, deep, h, w, TRIM, { top: false });
    b.gable(c, y + h, along, deep, 1.6, w + 0.3, COPPER_DARK);
    b.box(f - sgn * 0.08, y + 0.5, along, 0.1, h - 1.0, w * 0.55, BRONZE, { emissive: WARM });
  }
}

/** a block with a stone cornice band at the top and punched windows on every face */
function block(b, poly, y0, y1, color, detailed, seed) {
  b.prism(poly, y0, y1 - 1.2, color, { top: false });
  b.prism(poly, y1 - 1.2, y1, TRIM, { top: STONE_DARK });
  if (detailed && y1 - y0 > 6) {
    const ya = Math.max(y0 + 1, 2.5);
    const yb = y1 - 2.2;
    b.windowRing(poly, ya, yb, color, { style: 'punched', bay: 2.7, rows: Math.max(1, Math.round((yb - ya) / 3.2)), lit: 0.4, minLen: 4, seed });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // stacked stone volumes (stacked, never overlapping on a shared face)
  block(b, PODIUM, foot, PODIUM_TOP, STONE_DARK, detailed, 1);
  SKIRTS.forEach((p, i) => block(b, p, PODIUM_TOP, SKIRT_TOP, STONE, detailed, 3 + i));
  WINGS.forEach((p, i) => block(b, p, SKIRT_TOP, WING_TOP, STONE, detailed, 6 + i));
  block(b, CENTRE, PODIUM_TOP, CENTRE_TOP, STONE, detailed, 9);

  // projecting gabled bays on the outer faces of the wings (Burrard / Hornby)
  for (const s of [-1, 1]) {
    const xf = s * 36.6;
    b.box(s * 36.2, SKIRT_TOP, -2.1, 0.8, WING_TOP - SKIRT_TOP, 10, STONE, { top: false });
    b.gable(s * 32.05, WING_TOP, -2.1, 9.1, 10, 10, COPPER); // inner end buried under the wing ridge
    if (detailed) b.windowWall(s > 0 ? [xf, 1.4] : [xf, -5.6], s > 0 ? [xf, -5.6] : [xf, 1.4], SKIRT_TOP + 2, WING_TOP - 2, STONE, { cols: 3, rows: 6, lit: 0.45, seed: 20 + s });
  }

  // Georgia St entrance: bronze canopy and lit doors on the podium front
  if (detailed) {
    b.box(0.05, 4.6, -30.1, 16, 0.6, 2.6, BRONZE);
    b.box(0.05, -1, -29.0, 9, 5.4, 0.2, BRONZE, { emissive: DOOR_GLOW });
  }
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });

  // copper roofs (no AO)
  b.ao = false;
  const glow = detailed ? [0.05, 0.11, 0.08] : undefined;
  b.hip(ROOF.x, CENTRE_TOP, ROOF.z, ROOF.w, ROOF.h, ROOF.d, COPPER, { emissive: glow });
  for (const s of [-1, 1]) {
    b.hip(s * 27.5, WING_TOP, -0.7, 17, WING_ROOF_H, 49.8, COPPER, { axis: 'z', emissive: glow });
    b.hip(s * 37.6, SKIRT_TOP, -1.7, 3.6, 6, 33, COPPER, { axis: 'z' }); // mansard on the 40 m setback
  }
  // ridge lantern and flagpole finial
  b.box(ROOF.x, CENTRE_TOP + ROOF.h - 1.2, ROOF.z, 6, 2.4, 2.2, COPPER_DARK);
  b.cylinder(ROOF.x, CENTRE_TOP + ROOF.h + 1.2, ROOF.z, 0.28, 0.08, FINIAL_TOP - CENTRE_TOP - ROOF.h - 1.2, COPPER_DARK, { n: 4 });
  // stone corner pinnacles at the base of the main roof
  for (const [x, z] of CENTRE) b.box(x, CENTRE_TOP, z, 1.4, 3.2, 1.4, TRIM, { taper: 0.35 });

  if (detailed) {
    const hd = ROOF.d / 2;
    const rl = ROOF_RIDGE / 2;
    const zAt = (y) => hd * (1 - (y - CENTRE_TOP) / ROOF.h); // half depth of the main roof at height y
    const xAt = (y) => rl + (ROOF.w / 2 - rl) * (1 - (y - CENTRE_TOP) / ROOF.h);
    // two rows of dormers on the long faces (Georgia / Robson), one per hip end
    for (const [y, xs, w] of [[83, [-12, -6, 0, 6, 12], 2.4], [91, [-8, 0, 8], 2.0]]) {
      for (const x of xs) {
        dormer(b, '-z', ROOF.z - zAt(y) - 0.3, ROOF.x + x, y, w, 2.8, 3);
        dormer(b, '+z', ROOF.z + zAt(y) + 0.3, ROOF.x + x, y, w, 2.8, 3);
      }
    }
    for (const s of [-1, 1]) dormer(b, s < 0 ? '-x' : '+x', ROOF.x + s * (xAt(84) + 0.3), ROOF.z, 84, 2.4, 2.8, 3);
    // wing dormers on the outer slopes and the Georgia ends
    for (const s of [-1, 1]) {
      const xf = s * (27.5 + 8.5 * (1 - 1.5 / WING_ROOF_H) + 0.3);
      for (const z of [-19, -12, 8, 15]) dormer(b, s < 0 ? '-x' : '+x', xf, z, WING_TOP + 1.5, 2.2, 2.6, 3);
    }
    // night: floodlit roof, warm entrance
    for (const [x, z] of CENTRE) b.light(x, CENTRE_TOP + 2, z, FLOOD, 4);
    b.light(0.05, 4, -31.5, WARM, 6);
  }
  b.light(ROOF.x, FINIAL_TOP + 0.4, ROOF.z, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.6 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (the footing follows the slope) */
export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(PODIUM, footY(ctx), PODIUM_TOP);
}

export const beacon = { x: ROOF.x, y: 118, z: ROOF.z };
