// Bloedel Conservatory (1969), summit of Queen Elizabeth Park: the triodetic dome of clear acrylic
// bubbles on an aluminium lattice, on a concrete ring base in a paved plaza with a fountain pool and
// a two-piece bronze sculpture. About 770 triangles, far LOD about 140.
//
// Measured from work/landmark_ref/bloedel_conservatory.{png,json}: the footprint is a 43 m circle
// centred on the origin. LiDAR sees the clear dome only up to 13 m (the beams pass through the
// acrylic) while the research height is 21 m; photos show a low cap, so the crown is set to 15 m:
// sphere radius 23 m, centre 8 m below the plaza.
import { Builder, circleCollider, boxCollider, shade, mixColor } from '../kit.js';

export const id = 'bloedel_conservatory';

const BASE_R = 21.6; // concrete ring around the bottom of the dome (footprint radius 21.5)
const CROWN = 15;
const R = (BASE_R * BASE_R + CROWN * CROWN) / (2 * CROWN);
const CY = CROWN - R;
const PLAZA_R = 34;
const CONCRETE = 0xb9b5aa;
const PAVING = 0xa59f92;
const GLASS_SKY = 0xe6f0f2;
const GLASS_LOW = 0x9fb8b4;
const LATTICE = 0x7f8a8c;
const BRONZE = 0x4b3b2a;
const WATER = 0x3f7f96;
const GLOW = [0.32, 0.5, 0.36];
const LAMP = [1.0, 0.86, 0.6];
const FOUNTAIN = { x: -19.8, z: 19.8, w: 16, d: 6, rot: -0.75 };

const hash = (i) => {
  const v = Math.sin(i * 91.17 + 2.3) * 43758.5453;
  return v - Math.floor(v);
};

/** acrylic bubbles: brighter towards the sky, every few panels a darker lattice-heavy one */
function bubble(n, i) {
  const c = mixColor(GLASS_LOW, GLASS_SKY, Math.min(1, Math.max(0, n[1] * 1.3)));
  return hash(i) < 0.12 ? mixColor(c, LATTICE, 0.45) : shade(c, 0.9 + 0.14 * hash(i + 7));
}

/** lowest terrain (relative to the origin) on a circle of radius r around the origin */
function lowOnCircle(ctx, r) {
  let lo = Infinity;
  for (let k = 0; k < 48; k++) lo = Math.min(lo, ctx.heightAt(Math.cos((k / 48) * Math.PI * 2) * r, Math.sin((k / 48) * Math.PI * 2) * r));
  return lo;
}

function dome(b, ctx, freq) {
  // drop facets whose centre is below the top of the ring wall's footing. A facet glows at night only
  // where its lower edge clears the summit (on the uphill north side the lowest row sits in the slope)
  const glow = (n) => {
    if (freq < 6) return GLOW; // far LOD: unchanged
    const x = n[0] * R;
    const y = CY + n[1] * R;
    const z = n[2] * R;
    return y - (R * 0.62) / freq > ctx.heightAt(x, z) - 0.25 ? GLOW : [0, 0, 0]; // R * 0.62 / freq: centroid to lowest corner
  };
  b.icosphere(0, CY, 0, R, freq, bubble, { minY: -CY - 1.2, emissive: glow });
  // ring wall reaches 0.5 m below the lowest ground around it
  const foot = Math.min(-2.5, lowOnCircle(ctx, BASE_R + 0.6) - 0.5);
  b.cylinder(0, foot, 0, BASE_R + 0.6 + (0.6 * (-2.5 - foot)) / 4.1, BASE_R, 1.6 - foot, CONCRETE, { n: 24, top: shade(CONCRETE, 0.8) });
}

export function build(ctx) {
  const b = new Builder();
  // plaza: a paved disc that steps down where the summit falls away
  const plazaFoot = Math.min(-3, lowOnCircle(ctx, PLAZA_R) - 0.5);
  b.cylinder(0, plazaFoot, 0, PLAZA_R, PLAZA_R, 0.12 - plazaFoot, PAVING, { n: 28, smooth: false });
  dome(b, ctx, 8);
  // entrance pavilion on the south side (its footing runs down into the plaza disc)
  let pav = 0;
  for (const [x, z] of [[-4, BASE_R - 0.8], [4, BASE_R - 0.8], [4, BASE_R + 3.2], [-4, BASE_R + 3.2], [0, BASE_R + 3.2]]) pav = Math.min(pav, ctx.heightAt(x, z) - 0.5);
  b.box(0, pav, BASE_R + 1.2, 8, 3.4 - pav, 4, CONCRETE, { top: shade(CONCRETE, 0.85) });
  b.windowWall([-3.6, BASE_R + 3.2], [3.6, BASE_R + 3.2], 0.2, 2.8, LATTICE, { style: 'curtain', cols: 4, rows: 1, lit: 1 });
  // fountain pool with jets
  const f = FOUNTAIN;
  b.save().translate(f.x, 0, f.z).rotateY(f.rot);
  b.box(0, 0.1, 0, f.w + 1, 0.65, f.d + 1, CONCRETE, { top: false });
  b.box(0, 0.1, 0, f.w, 0.5, f.d, WATER, { emissive: [0.1, 0.25, 0.35] });
  for (let i = 0; i < 5; i++) {
    const x = -f.w / 2 + 1.6 + (i * (f.w - 3.2)) / 4;
    b.puff(x, 0.7, 0, 0xf2f8fa, 1.1, { period: 1.8, phase: i * 0.21 });
    b.light(x, 0.9, 0, [0.6, 0.85, 1.0], 1.6);
  }
  b.restore();
  // two-piece bronze sculpture on the east side of the plaza
  b.save().translate(23, 0.1, 6).rotateY(0.5);
  b.box(0, 0, 0, 0.9, 1.0, 1.6, 0x5e5c58);
  b.box(-0.2, 1.0, 0, 0.7, 2.9, 2.6, BRONZE, { taper: [0.4, 0.5] });
  b.box(1.9, 0, 0.4, 0.9, 1.0, 1.4, 0x5e5c58);
  b.box(1.9, 1.0, 0.4, 0.6, 2.3, 2.0, BRONZE, { taper: [0.3, 0.6] });
  b.restore();
  // lamp standards around the plaza
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const x = Math.cos(a) * (PLAZA_R - 1.5);
    const z = Math.sin(a) * (PLAZA_R - 1.5);
    b.cylinder(x, 0.12, z, 0.09, 0.07, 3.6, 0x3b3f42, { n: 4 });
    b.light(x, 3.8, z, LAMP, 2.4);
  }
  b.bakeAO({ ground: 0, height: 4, base: 0.72 });
  // a soft glow at the crown at night
  b.light(0, CROWN + 0.6, 0, [0.7, 1.0, 0.75], 5, { kind: 'night' });
  return b.toObject(id);
}

export const lod = {
  distance: 700,
  far(ctx) {
    const b = new Builder();
    dome(b, ctx, 3);
    b.light(0, CROWN + 0.6, 0, [0.7, 1.0, 0.75], 8);
    return b.toObject(id + ':far');
  },
};

export const colliders = [
  ...circleCollider(0, 0, BASE_R + 0.6, -2.5, 6, 16),
  ...boxCollider(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.w + 1, FOUNTAIN.d + 1, 0, 0.75, FOUNTAIN.rot),
];
export const beacon = { x: 0, y: CROWN + 8, z: 0 };
