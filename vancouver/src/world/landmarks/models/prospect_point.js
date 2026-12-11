// Prospect Point (Stanley Park): the highest lookout in the park, 64 m above First Narrows and eye to
// eye with the Lions Gate Bridge. Built things that make the place: the stone-walled viewing terrace
// on the clifftop north of the cafe (parapet, coin telescopes, flagpole, lamp standards, the stone
// cairn), and down on the seawall the little white-and-red Prospect Point light. About 900 triangles.
//
// Measured from work/landmark_ref/prospect_point.{png,json} and the terrain: the plateau (65 m) ends
// in a cliff north and east of the cafe; the terrace sits on its northern lip at (6, -74) and looks
// north-east over the Narrows towards the bridge 150 m east. The light is the OSM part
// "prospect_point_light" at the foot of the cliff (sea level, 65.5 m below the origin on the sheet).
// The cafe / gift shop (Overture "Prospect Point", one storey) is a generic building while the
// landmark is not flagged `replace`; when `ctx.landmark.replace` is true this model draws it as a
// single-storey timber pavilion under a shingled hip roof. Frame: world axes.
import { Builder, polyCollider, boxCollider } from '../kit.js';

export const id = 'prospect_point';

const STONE = 0x7c766c;
const PAVING = 0xb4ae9f;
const BENCH = 0x6e4f33;
const CAP = 0xb9b3a6;
const IRON = 0x2d3134;
const TIMBER = 0x7a5838;
const ROOF = 0x4a3f36;
const WHITE = 0xf0eee8;
const RED = 0xb52a22;
const LAMP = [1.0, 0.9, 0.68];

const SHEET_SEA = -65.5; // sea level below the origin (reference sheet), for the viewer
const TERRACE = { x: 6, z: -74, r: 10 }; // centre of the semicircular terrace, radius
const ARC = [-105, 105]; // compass bearings the parapet spans (open to the south)
const LIGHT_PART = [81.8, -147.5];
const CAFE = [[16.4, -7.4], [10.0, -16.9], [-4.5, -20.2], [-8.8, -2.0], [-14.2, -3.2], [-18.2, 14.1], [-13.7, 15.2],
  [3.9, 19.2], [5.3, 12.8], [11.4, 14.2]];

const at = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [TERRACE.x + Math.sin(a) * r, TERRACE.z - Math.cos(a) * r];
};

function arcPts(r, n = 12) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(at(r, ARC[0] + ((ARC[1] - ARC[0]) * i) / n));
  return out;
}

function terraceLevels(ctx) {
  const poly = arcPts(TERRACE.r);
  let hi = -Infinity;
  let lo = Infinity;
  for (const [x, z] of poly.concat([[TERRACE.x, TERRACE.z]])) {
    const h = ctx.heightAt(x, z);
    hi = Math.max(hi, h);
    lo = Math.min(lo, h);
  }
  return { poly, top: hi + 0.3, foot: lo - 1.5 };
}

function seaLevel(ctx) {
  return ctx.world ? -ctx.groundY : SHEET_SEA;
}

function lampPost(b, x, y, z) {
  b.cylinder(x, y, z, 0.12, 0.09, 3.8, IRON, { n: 5 });
  b.box(x, y + 3.8, z, 0.42, 0.5, 0.42, IRON, { emissive: [0.6, 0.5, 0.3] });
  b.light(x, y + 4.0, z, LAMP, 2.4);
}

function construct(ctx, far) {
  const b = new Builder();
  const { poly, top, foot } = terraceLevels(ctx);
  // terrace: stone retaining wall down to the cliff, paved top
  b.prism(poly, foot, top, STONE, { top: PAVING });
  // parapet ring along the arc
  const outer = arcPts(TERRACE.r + 0.3);
  const inner = arcPts(TERRACE.r - 0.3).reverse();
  b.prism(outer.concat(inner), top - 0.3, top + 1.0, STONE, { top: CAP });
  // steps up from the plateau on the open (south) side
  const chordZ = at(TERRACE.r, ARC[1])[1];
  // lowest ground under the flight (corners, edges and centre): the bottom step never stands proud of it
  let g = Infinity;
  for (const dx of [-2.5, 0, 2.5]) for (const dz of [0, 1.2, 2.4]) g = Math.min(g, ctx.heightAt(TERRACE.x + dx, chordZ + dz));
  // step count from the ground at the centre of the flight, as before (the rises get a little taller)
  const gc = ctx.heightAt(TERRACE.x, chordZ + 1.3);
  if (top - g > 0.25) b.stairs(TERRACE.x, g - 0.2, chordZ + 1.2, 5, top - g + 0.2, 2.4, Math.max(2, Math.round((top - gc) / 0.18)), PAVING);
  if (!far) {
    // coin telescopes looking north-east, flagpole with a red-white-red flag, lamps, cairn
    for (const deg of [20, 60]) {
      const [x, z] = at(TERRACE.r - 1.2, deg);
      b.cylinder(x, top, z, 0.1, 0.1, 1.1, IRON, { n: 4 });
      b.save().translate(x, top + 1.2, z).yaw((deg * Math.PI) / 180);
      b.box(0, 0, 0, 0.3, 0.35, 0.75, IRON);
      b.restore();
    }
    const [fx, fz] = at(TERRACE.r - 2.2, -40);
    b.cylinder(fx, top, fz, 0.09, 0.06, 11, WHITE, { n: 5 });
    b.save().translate(fx, top + 8.9, fz).yaw(Math.PI / 2.4);
    b.box(0.7, 0, 0, 1.0, 2.0, 0.08, RED);
    b.box(2.2, 0, 0, 2.0, 2.0, 0.08, WHITE);
    b.box(3.7, 0, 0, 1.0, 2.0, 0.08, RED);
    b.restore();
    for (const deg of [-95, 95]) {
      const [x, z] = at(TERRACE.r - 0.9, deg);
      lampPost(b, x, top, z);
    }
    // park benches facing the view
    for (const deg of [-72, -12, 78]) {
      const [x, z] = at(TERRACE.r - 2.0, deg);
      b.save().translate(x, top, z).yaw((deg * Math.PI) / 180);
      b.box(0, 0.42, 0, 1.9, 0.09, 0.5, BENCH);
      b.box(0, 0.6, 0.27, 1.9, 0.5, 0.08, BENCH);
      for (const sx of [-0.8, 0.8]) b.box(sx, 0, 0.05, 0.12, 0.42, 0.45, IRON, { top: false });
      b.restore();
    }
    const [cx, cz] = at(4.2, -70);
    b.box(cx, top, cz, 1.6, 1.8, 1.2, STONE, { taper: 0.75, top: CAP });
  }
  // Prospect Point light at the foot of the cliff
  const sea = seaLevel(ctx);
  const [lx, lz] = LIGHT_PART;
  const lg = ctx.world ? Math.max(sea, ctx.heightAt(lx, lz)) : sea + 1;
  b.box(lx, lg - 1, lz, 2.4, 1.6, 2.4, STONE);
  b.box(lx, lg + 0.6, lz, 1.5, 4.2, 1.5, WHITE, { taper: 0.85 });
  b.box(lx, lg + 4.8, lz, 1.6, 0.9, 1.6, RED);
  b.light(lx, lg + 5.4, lz, [0.3, 1.0, 0.45], far ? 6 : 3.5, { kind: 'blink', period: 4 });
  // the cafe pavilion, only when the generic building has been removed
  if (ctx.landmark?.replace) {
    const cg = Math.min(...CAFE.map(([x, z]) => ctx.heightAt(x, z))) - 1.2;
    b.prism(CAFE, cg, 3.8, TIMBER, { top: false });
    b.prism(CAFE, 3.8, 6.4, ROOF, { taper: 0.55 });
    if (!far) {
      // windows per wall (as windowRing), the sill 0.4 m above the highest ground along the wall
      let area = 0;
      for (let i = 0; i < CAFE.length; i++) area += CAFE[i][0] * CAFE[(i + 1) % CAFE.length][1] - CAFE[(i + 1) % CAFE.length][0] * CAFE[i][1];
      const ccw = area < 0;
      for (let i = 0; i < CAFE.length; i++) {
        const p = ccw ? CAFE[i] : CAFE[(i + 1) % CAFE.length];
        const q = ccw ? CAFE[(i + 1) % CAFE.length] : CAFE[i];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 4) continue;
        const nx = -(q[1] - p[1]) / len; // outward (kit.windowWall convention)
        const nz = (q[0] - p[0]) / len;
        let h = -Infinity;
        for (let t = 0; t <= 4; t++) {
          const x = p[0] + ((q[0] - p[0]) * t) / 4;
          const z = p[1] + ((q[1] - p[1]) * t) / 4;
          for (const o of [0, 1]) h = Math.max(h, ctx.heightAt(x + nx * o, z + nz * o));
        }
        const y0 = Math.max(0.8, h + 0.4);
        const y1 = Math.max(3.0, Math.min(3.5, y0 + 1.6));
        if (y1 - y0 < 1.0) continue;
        b.windowWall(p, q, y0, y1, 0x3a3630, { style: 'curtain', cols: Math.max(1, Math.round(len / 3)), rows: 1, lit: 0.8, seed: i });
      }
    }
  }
  b.bakeAO({ ground: top, height: 3, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  const { top } = terraceLevels(ctx);
  return Math.round(top * 4) + (ctx.landmark?.replace ? 'r' : '') + Math.round(seaLevel(ctx));
}

export function colliders(ctx) {
  const { top, foot } = terraceLevels(ctx);
  const out = polyCollider(arcPts(TERRACE.r + 0.3), foot, top + 1.0);
  const sea = seaLevel(ctx);
  out.push(...boxCollider(LIGHT_PART[0], LIGHT_PART[1], 2.4, 2.4, sea - 2, sea + 6));
  if (ctx.landmark?.replace) out.push(...polyCollider(CAFE, -2, 4));
  return out;
}

export const beacon = { x: TERRACE.x, y: 14, z: TERRACE.z };
