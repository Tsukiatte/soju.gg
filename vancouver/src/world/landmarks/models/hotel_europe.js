// Hotel Europe (1909), 43 Powell St: the six-storey flatiron of buff-yellow brick whose rounded point
// faces Maple Tree Square in Gastown, under a heavy cream cornice. Said to be the first reinforced
// concrete hotel in Canada. Footprint traced from the generic parts it replaces (walls 21 m, the
// cornice outline 22 m, a small roof house to 25 m).
// World axes (+x east, +z south); origin = (-17010, -8165).
import { Builder, polyCollider } from '../kit.js';

export const id = 'hotel_europe';

const BRICK = 0xd3b878;
const BRICK_DARK = 0xb89d62;
const CREAM = 0xebe2cb;
const CREAM_DARK = 0xc9bfa6;
const ROOF = 0x6e6a64;
const SHOP = 0x2f3336;
const WARM = [1.0, 0.8, 0.5];

const PLAN = [[21.1, -7.3], [-20.2, 2.7], [-21.5, 3.9], [-21.5, 4.8], [-20.4, 6.1], [20.4, 8.2]];
const PENTHOUSE = [[11.9, -2.6], [6.7, -2.8], [6.7, 1.8], [11.9, 1.8]];
const SHOP_TOP = 4.4;
const WALL_TOP = 20.0;
const FRIEZE_TOP = 21.0;
const CORNICE_TOP = 22.0;
const PARAPET_TOP = 22.8;
const PENTHOUSE_TOP = 25.0;

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function offset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of PLAN) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  b.prism(PLAN, foot, SHOP_TOP, detailed ? CREAM_DARK : BRICK, { top: false });
  b.prism(PLAN, SHOP_TOP, WALL_TOP, BRICK, { top: false });
  b.prism(offset(PLAN, 0.15), WALL_TOP, FRIEZE_TOP, CREAM, { top: false });
  b.prism(offset(PLAN, 0.9), FRIEZE_TOP, CORNICE_TOP, CREAM, { top: ROOF });
  b.prism(offset(PLAN, -0.3), CORNICE_TOP, PARAPET_TOP, CREAM_DARK, { top: ROOF });
  b.prism(PENTHOUSE, PARAPET_TOP - 0.4, PENTHOUSE_TOP, CREAM_DARK, { top: ROOF });
  if (detailed) {
    // storefront band, a cream sill course above it and over the fifth floor
    b.prism(offset(PLAN, 0.3), SHOP_TOP, SHOP_TOP + 0.7, CREAM, { top: false });
    b.prism(offset(PLAN, 0.12), 16.6, 17.1, CREAM, { top: false });
    b.windowRing(PLAN, Math.max(foot + 0.5, 0.4), SHOP_TOP - 0.5, SHOP, { style: 'curtain', bay: 3.2, rows: 1, lit: 0.7, minLen: 3, seed: 41 });
    b.windowRing(PLAN, SHOP_TOP + 1.4, WALL_TOP - 0.6, BRICK_DARK, { style: 'punched', bay: 2.2, rows: 5, lit: 0.45, minLen: 3, seed: 43 });
    // brackets under the cornice
    const ring = offset(PLAN, 0.4);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const c = ring[(i + 1) % ring.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 6) continue;
      const count = Math.floor(len / 2.4);
      for (let k = 1; k < count; k++) {
        const t = k / count;
        b.box(a[0] + (c[0] - a[0]) * t, FRIEZE_TOP - 0.6, a[1] + (c[1] - a[1]) * t, 0.55, 0.58, 0.55, CREAM_DARK, { top: false });
      }
    }
    // lamps at the point on Maple Tree Square
    b.light(-22.3, 4.4, 4.3, WARM, 3);
    b.light(-22.6, CORNICE_TOP - 0.3, 4.3, [1.0, 0.9, 0.7], 5);
  }
  b.bakeAO({ ground: foot, height: 8, base: 0.75 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(PLAN, footY(ctx), 6);
}

export const beacon = { x: -12, y: 32, z: 3 };
