// Vancouver Aquarium, Stanley Park (845 Avison Way): the entrance plaza with the leaping bronze orca in
// its pool (stylised, after Bill Reid's 1984 "Chief of the Undersea World"). About 500 triangles near,
// ~120 far. The low aquarium pavilions themselves stay the generic buildings around the plaza (their
// footprints are already right); this model adds only the plaza piece people know the place by.
// Placement: the small round pool on the paved plaza south-east of the pavilions (top-down ground image).
// Frame: world axes (+x east, +z south), origin = the centre of the pool.
import { Builder, circleCollider } from '../kit.js';

export const id = 'vancouver_aquarium';

const POOL_R = 5.2;
const RIM = 0xb7b2a8;
const WATER = 0x2f5566;
const BRONZE = 0x27312e;
const BELLY = 0x3a4642;
const PATCH = 0xdedcd5;

function levels(ctx) {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = ctx.heightAt(Math.cos(a) * POOL_R, Math.sin(a) * POOL_R);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo, hi };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const { lo, hi } = levels(ctx);
  const water = hi + 0.25;
  const n = detailed ? 20 : 10;
  // pool: outer rim wall, rim top, inner wall, water surface (all different radii / heights)
  b.lathe([[POOL_R + 0.5, lo - 0.6], [POOL_R + 0.5, hi + 0.55], [POOL_R, hi + 0.6], [POOL_R - 0.05, water]], 0, 0, 0, RIM, { n, smooth: false, colors: [RIM, RIM, shadeRim()] });
  b.cylinder(0, water - 0.4, 0, POOL_R - 0.05, POOL_R - 0.05, 0.4, WATER, { n, top: WATER });

  // the orca: a lathed body rising out of the water, leaning back, with dorsal and pectoral fins
  b.save().translate(0, water - 1.0, 0.8).rotateY(2.35).rotateX(-0.62); // side on to the plaza approach
  b.lathe([[0.2, 0], [0.6, 1.0], [0.95, 2.4], [1.0, 3.8], [0.82, 5.1], [0.45, 6.0], [0, 6.4]], 0, 0, 0, BRONZE,
    { n: detailed ? 10 : 6, colors: [BRONZE, BELLY, BRONZE, BRONZE, BRONZE, BRONZE] });
  if (detailed) {
    // dorsal fin on the back (+z of the body frame), a thin plate in the body's y-z plane
    b.save().rotateY(Math.PI / 2);
    b.extrudeXY([[-0.85, 2.5], [-0.7, 4.1], [-3.1, 3.0]], -0.12, 0.12, BRONZE);
    b.restore();
    // pectoral fins and the jaw line
    for (const s of [-1, 1]) {
      b.save().translate(s * 0.85, 2.3, -0.3).rotateZ(s * 0.35);
      b.box(s * 0.45, 0, 0, 1.0, 0.14, 0.7, BRONZE);
      b.restore();
      b.box(s * 0.9, 4.5, 0.05, 0.14, 0.38, 0.7, PATCH); // the orca's eye patch
    }
    b.box(0, 5.35, -0.52, 1.0, 0.12, 0.9, BELLY);
    // tail flukes breaking the water behind the body
    b.save().translate(0, 0.9, 0.5).rotateX(0.9);
    b.box(0, 0, 0, 2.6, 0.16, 0.9, BRONZE, { taper: [0.4, 1] });
    b.restore();
  }
  b.restore();
  if (detailed) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      b.light(Math.cos(a) * (POOL_R - 0.6), water + 0.2, Math.sin(a) * (POOL_R - 0.6), [0.6, 0.85, 1.0], 2.2);
    }
  }
  return b.toObject(detailed ? id : id + ':far');
}

function shadeRim() {
  return 0x9e998f;
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 450,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  const { lo, hi } = levels(ctx);
  return `${Math.round(lo * 4)},${Math.round(hi * 4)}`;
}

export function colliders(ctx) {
  const { lo, hi } = levels(ctx);
  return circleCollider(0, 0, POOL_R + 0.5, lo - 0.6, hi + 0.55, 12);
}

export const beacon = { x: 0, y: 12, z: 0 };
