// Vancouver Art Gallery, the former provincial courthouse (1906-12, Francis Rattenbury), on
// W Georgia St between Hornby and Howe. "replace": true (about 1,600 triangles, far LOD about 250).
// Grey stone neoclassical block: the central pavilion with its Ionic portico, pediment and broad
// steps to the Georgia St plaza (two stone lions on the steps), the copper-green dome on a drum,
// the two side wings with balustraded parapets and the long south wing towards Robson Square.
//
// Measured from work/landmark_ref/vancouver_art_gallery.{png,json}: every block is an Overture part
// rotated into this frame (tags 14-18 m on the wings, 20-22.8 m on the pavilion, 26.5 m dome).
// Frame: `yaw = 'data'` (45 deg): local -z = north-east towards W Georgia St, +x = south-east
// towards Howe St, +z towards Robson St.
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'vancouver_art_gallery';
export const yaw = 'data';

const STONE = 0xc3beb1;
const STONE_DARK = 0xa29c8f;
const ROOF = 0x7c817f;
const COPPER = 0x6f9e88;
const DOOR = 0x3a3430;
const LAMP = [1.0, 0.85, 0.6];

const OUTLINE = [[-7.2, 48.8], [-1.7, 48.9], [-2.1, 14.1], [26.3, 13.2], [26.4, 10.7], [28.8, 10.5], [31.3, 8.9],
  [32.3, 6.4], [31.6, 3.9], [29.4, 2.3], [27.9, 2.2], [28, 0.8], [35.6, 0.6], [35.6, -9.7], [34.9, -9.6], [34.6, -21.7],
  [35.3, -21.7], [35.2, -31.7], [13.4, -31.3], [13.2, -32.3], [12.3, -32.4], [12.3, -36.6], [-4, -36.6], [-4, -32.5],
  [-5, -32.5], [-4.9, -32], [-26.2, -31.7], [-26.4, -21.7], [-25.7, -21.7], [-25.9, -9.3], [-26.4, -9.3], [-26.6, 1.3],
  [-21.6, 1.3], [-21.3, 14.4], [-25.7, 14.4], [-26.2, 48.6], [-21.2, 48.8], [-21.3, 53.2], [-7.1, 53.5]];
const PAVILION = [[13.9, 2.3], [13.4, -31.3], [13.2, -32.3], [-4.9, -32.3], [-4.4, 2.3]]; // part tag 20
const WEST = [[-4.6, -31.8], [-26.2, -31.7], [-26.6, 1.3], [-4.4, 1.3]];
const EAST = [[13.6, -31.4], [35.2, -31.7], [35.6, 0.7], [13.8, 0.9]];
const SOUTH = [[-21.3, 53.2], [-7.1, 53.5], [-7.4, 14.1], [-21.3, 14.4]];
const SOUTH_X = [[-25.8, 24.3], [-26, 39.5], [-1.8, 39.7], [-1.9, 24.1]];
const DOME = { x: 4.4, z: -15.4, r: 6.2 };
const PORTICO = { x0: -4, x1: 12.3, z: -34.6, depth: 4.2 };
const WING_TOP = 15.5;
const PAV_TOP = 20.5;
const PLINTH = 1.6; // raised ground floor: the steps climb this from the Georgia St plaza
// far LOD: the terraces between the wings (the plinth outline minus the parts the wing blocks cover, its
// south edge tucked inside them); the blocks themselves run down to the foot there
const TERRACE = [[-21.6, 0.8], [28, 0.8], [28.8, 10.5], [26.3, 13.2], [-2.1, 14.1], [-21.3, 14.4], [-21.6, 1.3]];
const STEPS = { depth: 9.6, rise: 0.27 }; // Georgia St flight: from the plaza (about 1-1.6 m under y = 0) to PLINTH

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function block(b, poly, top, detailed, seed, foot) {
  if (!detailed) {
    b.prism(poly, foot, top, STONE, { top: ROOF }); // far LOD (budget 250): one prism from the foot
    return;
  }
  b.prism(poly, PLINTH, top - 1.4, STONE, { top: false });
  b.prism(poly, top - 1.4, top, STONE_DARK, { top: ROOF }); // cornice + balustrade band
  if (detailed) b.windowRing(poly, PLINTH + 1.2, top - 2.2, STONE, { style: 'punched', bay: 3.6, rows: 3, lit: 0.45, minLen: 5, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // rusticated plinth under the whole building (far LOD: the terraces only, the blocks reach the foot)
  if (detailed) b.prism(OUTLINE, foot, PLINTH, STONE_DARK, { top: ROOF });
  else b.prism(TERRACE, foot, PLINTH, STONE_DARK, { top: ROOF });
  block(b, WEST, WING_TOP, detailed, 1, foot);
  block(b, EAST, WING_TOP, detailed, 2, foot);
  block(b, SOUTH, 17.5, detailed, 3, foot);
  block(b, SOUTH_X, 17, detailed, 4, foot);
  block(b, PAVILION, PAV_TOP, detailed, 5, foot);
  // south-east apse (round bay) on the Robson side
  const ay = detailed ? PLINTH : foot;
  b.cylinder(28.4, ay, 6.4, 4, 4, WING_TOP - 2 - ay, STONE, { n: detailed ? 10 : 6, top: ROOF });

  // Ionic portico on Georgia St: six columns, entablature, pediment
  const p = PORTICO;
  const cx = (p.x0 + p.x1) / 2;
  const w = p.x1 - p.x0;
  const colH = 11;
  const py = detailed ? PLINTH : foot; // far LOD: no plinth under the portico
  b.box(cx, py, p.z, w, PLINTH + 0.5 - py, p.depth, STONE_DARK);
  for (let i = 0; i < 6; i++) {
    const x = p.x0 + 1.3 + ((w - 2.6) * i) / 5;
    b.cylinder(x, PLINTH + 0.5, p.z - 0.6, 0.62, 0.55, colH, STONE, { n: detailed ? 8 : 4, top: detailed }); // far: cap hidden under the entablature
  }
  b.box(cx, PLINTH + 0.5 + colH, p.z, w + 0.4, 2.0, p.depth + 0.4, STONE_DARK);
  b.gable(cx, PLINTH + 2.5 + colH, p.z, w + 0.4, 3.4, p.depth + 0.4, STONE, { end: shade(STONE, 0.92) });
  if (detailed) {
    // doorway behind the columns, lit at night
    b.box(cx, PLINTH, -32.25, 3.2, 5.2, 0.3, DOOR, { emissive: [0.55, 0.4, 0.22] });
    // broad steps down to the plaza and the two stone lions. The plaza lies 0.9-1.6 m under y = 0 here, so the
    // flight starts 0.15 m under the lowest ground under it (it used to start at y = 0, floating up to 1.6 m with
    // open sides) and keeps its ~0.27 m risers over a deeper run
    const sw = w + 6;
    const sz = p.z - p.depth / 2 - STEPS.depth / 2;
    let sLo = Infinity;
    for (let i = 0; i <= 8; i++) {
      for (let k = 0; k <= 4; k++) sLo = Math.min(sLo, ctx.heightAt(cx - sw / 2 + (sw * i) / 8, sz - STEPS.depth / 2 + (STEPS.depth * k) / 4));
    }
    const sy = Math.min(0, sLo - 0.15);
    b.stairs(cx, sy, sz, sw, PLINTH - sy, STEPS.depth, Math.max(6, Math.round((PLINTH - sy) / STEPS.rise)), STONE, { rotY: Math.PI });
    for (const sx of [-1, 1]) {
      const x = cx + sx * (w / 2 + 4.4);
      const z = p.z - p.depth / 2 - 4.2;
      // pedestal standing on the plaza: from 0.3 m under its lowest ground to 1.3 m over its highest
      let lo = Infinity;
      let hi = -Infinity;
      for (const [ax, az] of [[-1.1, -2.1], [1.1, -2.1], [1.1, 2.1], [-1.1, 2.1], [0, 0]]) {
        const h = ctx.heightAt(x + ax, z + az);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      const ly = hi + 1.3;
      b.box(x, lo - 0.3, z, 2.2, ly - (lo - 0.3), 4.2, STONE_DARK); // pedestal
      // the lion's boxes run down inside the pedestal (hidden) so their lowest vertices are not read as
      // geometry floating over the plaza
      b.box(x, lo - 0.3, z + 0.2, 1.2, ly + 1.1 - (lo - 0.3), 2.6, STONE); // couchant body
      b.box(x, lo - 0.3, z - 1.3, 1.3, ly + 1.6 - (lo - 0.3), 1.0, STONE); // head and mane
    }
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.72 });

  // dome: square base, drum, copper dome, lantern
  b.ao = false;
  const d = DOME;
  b.box(d.x, PAV_TOP, d.z, 12.4, 1.2, 12.4, STONE_DARK);
  b.cylinder(d.x, PAV_TOP + 1.2, d.z, d.r, d.r, 2.6, STONE, { n: detailed ? 16 : 8, top: false });
  b.dome(d.x, PAV_TOP + 3.8, d.z, d.r + 0.3, 4.6, COPPER, { n: detailed ? 16 : 8, rings: detailed ? 4 : 2 });
  b.cylinder(d.x, PAV_TOP + 8.2, d.z, 0.9, 0.9, 1.6, COPPER, { n: detailed ? 6 : 4 });
  b.cylinder(d.x, PAV_TOP + 9.8, d.z, 1.1, 0, 1.4, COPPER, { n: detailed ? 6 : 4 });
  if (detailed) {
    for (const sx of [-1, 1]) b.light(cx + sx * (w / 2 + 3.5), 4.5, p.z - 5, LAMP, 3.5);
    for (let i = 0; i < 6; i++) b.light(p.x0 + 1.3 + ((w - 2.6) * i) / 5, PLINTH + 0.6, p.z - 2.4, LAMP, 2.2);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), WING_TOP);
}

export const beacon = { x: DOME.x, y: 40, z: DOME.z };
