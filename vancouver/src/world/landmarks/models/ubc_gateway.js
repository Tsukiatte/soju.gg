// UBC main entrance sign at University Boulevard and Wesbrook Mall (south-east corner of the junction, on the
// open lawn between Wesbrook Mall and Western Parkway). The real marker here is a set of big freestanding
// stainless-steel letters U B C (UBC News 2018: the Robson Square sign is "identical" to it), so this is
// three solid steel block letters, 2.4 m caps and 0.6 m deep, standing on a low dark granite plinth with
// THE UNIVERSITY OF BRITISH COLUMBIA in small plain letters on the plinth front, a clipped hedge behind (a dark
// backdrop for the steel), a low planting bed in front and uplights; the letters glow at night. Plain block
// letters only (no crest, no logo, not the university's typeface).
// The letters face bearing 65 deg: towards the traffic arriving westbound along University Boulevard (seen
// across the boulevard, 40 - 120 m out) and the junction. From behind the solid letters read mirrored, as
// real freestanding letters do.
// Model in world axes; the sign is built in a yawed frame (local -z = the facing bearing).
// Placement checked against the road data (htp_ubca): University Blvd south kerb + sidewalk at z = -6270,
// Wesbrook Mall east sidewalk at x = -27335, Western Parkway at x = -27240; no generic building within 35 m.
// gatewaySign() / gatewayLights() are exported for a wall-style variant (the former Chancellor Boulevard
// sign was removed: no real marker there could be confirmed).
import { Builder, boxCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'ubc_gateway';

const CONCRETE = 0xbdb6a8;
const CAP = 0x77736c;
const FOOTING = 0x8f8a80;
const GRANITE = 0x3f4247;
const GRANITE_TOP = 0x55585d;
const STEEL = 0xdfe3e6;
const STEEL_SIDE = 0x9ea4a9;
const STEEL_GLOW = [0.95, 0.96, 1.0];
const NAME = 0xf1efe8;
const SOIL = 0x4a3c2c;
const COVER = 0x4d7337;
const HEDGE = 0x35552a;
const SHRUB = 0x4f7a3c;
const SHRUB_2 = 0x5f8c45;
const FLOWER = 0xd8c04a;
const FLOWER_2 = 0x9d5fa8;
const LAMP = [1.0, 0.9, 0.72];
const DEG = Math.PI / 180;

const FACING = 65; // compass bearing the lettering faces

/** sign-local (x right of the facing direction, z behind) -> model-local world-axis offset */
function toModel(F, x, z) {
  const f = F * DEG;
  return [x * Math.cos(f) - z * Math.sin(f), x * Math.sin(f) + z * Math.cos(f)];
}

/** ground span over a sign-local rectangle (x0..x1, z0..z1) */
function groundSpan(ctx, F, x0, x1, z0, z1) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 4; i++) {
    for (let k = 0; k <= 2; k++) {
      const [mx, mz] = toModel(F, x0 + ((x1 - x0) * i) / 4, z0 + ((z1 - z0) * k) / 2);
      const h = ctx.heightAt ? ctx.heightAt(mx, mz) : 0;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { lo, hi };
}

/**
 * Entrance sign wall in a frame yawed to `F` (letters face local -z). o: { L wall length, H wall height above the
 * footing top, T thickness, big cap height, small cap height, detailed, panel (wall face colour), frame (cap and
 * pier colour) }. Returns the footing top y.
 */
export function gatewaySign(b, ctx, F, o) {
  const { L, H, T, big, small, detailed } = o;
  const panel = o.panel ?? CONCRETE;
  const frame = o.frame ?? CAP;
  // ground over the wall and the planter (sign-local), highest decides the footing top
  const { lo, hi } = groundSpan(ctx, F, -L / 2 - 1, L / 2 + 1, -T / 2 - 3.8, T / 2 + 0.6);
  const y0 = hi + 0.3; // footing top = wall foot
  const yb = lo - 1.2; // footing bottom, below the lowest ground
  b.save().yaw(F * DEG);
  // footing course (wider than the wall), then the wall and its cap
  b.box(0, yb, 0, L + 0.8, y0 - yb, T + 0.8, FOOTING, { top: FOOTING });
  b.box(0, y0 - 0.02, 0, L + 0.2, H + 0.02, T, panel, { top: false }); // ends run 10 cm into the piers
  b.box(0, y0 + H, 0, L + 0.24, 0.28, T + 0.24, frame, { bottom: true });
  // end piers a little taller and proud of the wall (frame the lettering)
  for (const s of [-1, 1]) b.box(s * (L / 2 + 0.35), yb, 0, 0.7, y0 + H + 0.55 - yb, T + 0.5, frame);
  if (detailed) {
    // raised planting bed in front of the wall: kerb ring, soil, shrubs and a row of flowers
    const pz0 = -T / 2 - 0.45;
    const pz1 = -T / 2 - 3.6;
    const pd = pz0 - pz1;
    const pzc = (pz0 + pz1) / 2;
    const ky = y0 + 0.42;
    b.box(0, yb, pzc, L + 0.6, ky - yb, pd, FOOTING); // kerb block, its top shows as a 25 cm rim
    b.box(0, ky - 0.08, pzc, L + 0.1, 0.16, pd - 0.5, SOIL); // soil top 8 cm over the rim
    // shrubs: low clipped boxes and cones, kept below the bottom line of the lettering
    const n = Math.max(4, Math.round(L / 2.6));
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + 1.2 + (i * (L - 2.4)) / (n - 1);
      const c = i % 2 ? SHRUB : SHRUB_2;
      if (i % 3 === 1) b.cylinder(x, ky + 0.02, pzc + 0.4, 0.55, 0.1, 0.62, c, { n: 6 });
      else b.box(x, ky + 0.02, pzc + 0.3, 1.5, 0.42, 0.9, c);
      // flowers along the front edge (bottoms sunk into the soil)
      if (x + 0.9 < L / 2 - 0.3) b.box(x + 0.9, ky + 0.02, pz1 + 0.6, 0.9, 0.2, 0.5, i % 2 ? FLOWER : FLOWER_2);
    }
  }
  // lettering: UBC big and raised (steel, lit), the full name beneath (flat, light)
  const bigY = y0 + 0.62 + small + 0.5; // baseline of UBC
  addText(b, 'UBC', { x: 0, y: bigY, z: -T / 2, facing: 0, valign: 'bottom', height: big, depth: detailed ? 0.16 : 0, color: STEEL, sideColor: STEEL_SIDE, glow: STEEL_GLOW, spacing: 0.24 });
  if (detailed) addText(b, 'THE UNIVERSITY OF BRITISH COLUMBIA', { x: 0, y: y0 + 0.62, z: -T / 2, facing: 0, valign: 'bottom', height: small, color: NAME, glow: [0.85, 0.84, 0.8], maxWidth: L - 1.2 });
  b.restore();
  return y0;
}

/** uplights in the planter (sprites), sign frame */
export function gatewayLights(b, F, y0, L, T) {
  b.save().yaw(F * DEG);
  for (const x of [-L * 0.3, 0, L * 0.3]) b.light(x, y0 + 0.8, -T / 2 - 1.2, LAMP, 2.2);
  b.restore();
}

// ---- the freestanding letters (this landmark) ----------------------------------------------------------
const P = { L: 10, T: 1.8, up: 0.85, cap: 2.4, depth: 0.3, small: 0.34 }; // plinth length / depth / top over ground
const HEDGE_Z = [1.25, 2.45]; // hedge band behind the plinth (sign-local z)
const BED_Z = [-1.0, -2.8]; // planting bed in front of the plinth

/** one set of solid letters: front half built normally, back half as its mirror image through z = -0.06 */
function steelLetters(b, y, detailed) {
  const o = { x: 0, y, z: 0, facing: 0, valign: 'bottom', height: P.cap, depth: detailed ? P.depth : 0, proud: 0.06, color: STEEL, sideColor: STEEL_SIDE, glow: STEEL_GLOW, spacing: 0.24 };
  addText(b, 'UBC', o); // spans z = -0.06 .. -0.06 - depth
  b.save().translate(0, 0, -0.12);
  const e = b.m.elements; // mirror the local z axis (post-multiply by diag(1, 1, -1)); the kit re-winds faces
  e[8] = -e[8];
  e[9] = -e[9];
  e[10] = -e[10];
  e[11] = -e[11];
  addText(b, 'UBC', o); // spans z = -0.06 .. -0.06 + depth: the back half, reading mirrored from behind
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  const F = FACING;
  const g = groundSpan(ctx, F, -P.L / 2 - 1, P.L / 2 + 1, BED_Z[1] - 0.3, HEDGE_Z[1] + 0.3);
  const y0 = g.hi + P.up; // plinth top
  const yb = g.lo - 1.2; // plinth and kerb bottoms, below the lowest ground
  b.save().yaw(F * DEG);
  // dark granite plinth with a lighter top face
  b.box(0, yb, 0, P.L, y0 - yb, P.T, GRANITE, { top: GRANITE_TOP });
  steelLetters(b, y0 + 0.02, detailed);
  if (detailed) {
    // full name on the plinth front (flat, light, lit at night)
    addText(b, 'THE UNIVERSITY OF BRITISH COLUMBIA', { x: 0, y: y0 - 0.28, z: -P.T / 2, facing: 0, valign: 'top', height: P.small, color: NAME, glow: [0.85, 0.84, 0.8], maxWidth: P.L - 0.8 });
    // clipped hedge behind: a dark backdrop for the steel letters, lower than their tops
    b.box(0, yb, (HEDGE_Z[0] + HEDGE_Z[1]) / 2, P.L + 2.4, g.hi + 1.9 - yb, HEDGE_Z[1] - HEDGE_Z[0], HEDGE);
    // shrubs at the two ends of the plinth
    for (const s of [-1, 1]) {
      b.box(s * (P.L / 2 + 0.9), yb, 0.1, 1.4, g.hi + 1.1 - yb, 1.6, SHRUB);
      b.cylinder(s * (P.L / 2 + 0.8), g.hi + 1.05, -0.5, 0.6, 0.1, 0.7, SHRUB_2, { n: 6 });
    }
    // low planting bed in front: kerb (12 cm over the highest ground), ground cover, flower tufts at the ends
    const zc = (BED_Z[0] + BED_Z[1]) / 2;
    const d = BED_Z[0] - BED_Z[1];
    const ky = g.hi + 0.12;
    b.box(0, yb, zc, P.L + 1.6, ky - yb, d, FOOTING);
    b.box(0, ky - 0.08, zc, P.L + 1.2, 0.14, d - 0.4, COVER, { bottom: false }); // top 6 cm over the rim
    for (const s of [-1, 1]) {
      for (let k = 0; k < 2; k++) b.box(s * (P.L / 2 - 0.3 - k * 1.1), ky + 0.02, zc - 0.25 + k * 0.4, 0.9, 0.18, 0.6, k ? FLOWER_2 : FLOWER);
    }
  }
  b.restore();
  b.bakeAO({ ground: g.hi, height: 3, base: 0.75 });
  if (detailed) {
    b.save().yaw(F * DEG);
    for (const x of [-2.2, 0, 2.2]) b.light(x, g.hi + 0.5, BED_Z[0] - 0.5, LAMP, 2.2);
    b.restore();
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  return String(Math.round((ctx.heightAt ? ctx.heightAt(0, 0) : 0) * 10));
}

/** plinth + hedge band (the bed kerb is 12 cm high, a car rolls onto it and stops at the plinth) */
export function colliders() {
  const zc = (-P.T / 2 + HEDGE_Z[1]) / 2;
  return boxCollider(...toModel(FACING, 0, zc), P.L + 2.4, HEDGE_Z[1] + P.T / 2, -2, 4, -FACING * DEG);
}

export const beacon = { x: 0, y: 8, z: 0 };
