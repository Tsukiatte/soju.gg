// Eugenia Place (1987), 1919 Beach Ave: the slender 19-storey West End tower with a pin oak growing
// in a round planter on its roof, the tree you can see from English Bay. Massing traced from the
// generic building group it replaces (Overture group 16): a 12.7 x 18.1 m slab to 54 m, a glazed
// wing with a rounded corner to 50 m, the round roof planter (r 4.9 m) on that corner, and a low
// garden podium on the Beach Ave side. Colours from memory: pale concrete, sea-green glass.
// World axes (+x east, +z south), origin = the landmark point.
import { Builder, polyCollider } from '../kit.js';

export const id = 'eugenia_place';

const CONCRETE = 0xd9d5cb;
const CONCRETE_DARK = 0xb9b4a8;
const GLASS = 0x5f9a8c;
const GLASS_DARK = 0x4a7d72;
const ROOF = 0x8d8a84;
const SOIL = 0x4a3a2a;
const BARK = 0x4d3d2e;
const OAK = [0x3f6e2c, 0x4f7f34, 0x5c8a3a];
const STONE = 0xa9a294;
const UPLIGHT = [1.0, 0.92, 0.7];

const SLAB = [[-3.4, -4.6], [-12.2, 4.5], [0.9, 17], [10, 7.8]]; // main slab, to 54 m
const SLAB_TOP = 54;
const WING = [[0.9, 17], [-12.2, 4.5], [-16.4, 8.8], [-12.4, 12.8], [-12.8, 15.4], [-11.6, 17.1], [-9.6, 17.7], [-7.9, 17.1], [-3.2, 21.1]];
const WING_TOP = 50;
const PLANTER = { x: -9.9, z: 14.8, r: 4.9 };
const PODIUM = [[19, -2.2], [-0.6, -20.6], [-20.1, 0.1], [-13.7, 6], [-3.4, -4.6], [2.6, 0.9], [5.8, -2.7], [13.1, 4]];
const PODIUM_TOP = 3;
const BASE = [[19, -2.2], [-0.6, -20.6], [-20.1, 0.1], [-16.4, 8.8], [-12.8, 15.4], [-9.6, 17.7], [-3.2, 21.1], [0.9, 17], [10, 7.8], [13.1, 4]];

/** point-in-polygon for an [x, z] ring */
function insidePoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * Terrain-following plinth: on every edge of poly, wall pieces (at most `seg` m long) from `depth` m under the
 * ground up to yTop, so the base meets the sloping street everywhere. hAt(x, z) = terrain height in the
 * builder's frame. Returns the pieces {a, b, ha, hb, len}, a -> b as seen from outside (windowWall order).
 */
function plinth(b, poly, hAt, yTop, color, seg = 6, depth = 1.45) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    let p = poly[i];
    let q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    let nx = -(q[1] - p[1]) / len;
    let nz = (q[0] - p[0]) / len;
    if (insidePoly(poly, (p[0] + q[0]) / 2 + nx * 0.05, (p[1] + q[1]) / 2 + nz * 0.05)) {
      [p, q] = [q, p];
      nx = -nx;
      nz = -nz;
    }
    const k = Math.max(1, Math.ceil(len / seg));
    for (let j = 0; j < k; j++) {
      const a = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const c = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const ha = hAt(a[0], a[1]);
      const hc = hAt(c[0], c[1]);
      b.quad([a[0], ha - depth, a[1]], [c[0], hc - depth, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      out.push({ a, b: c, ha, hb: hc, len: len / k });
    }
  }
  return out;
}

function footY(ctx) {
  let m = 0;
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** a point a fraction t along segment p -> q */
const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

/** polygon scaled about its vertex centroid */
function grow(poly, k) {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return poly.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
}
const BAND = grow(SLAB, 1.05); // balcony edges, 0.3-0.45 m proud of the glass

/** mitred outward offset of a polygon by d metres (any winding) */
function offset(poly, d) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const q = poly[(i + 1) % poly.length];
    a2 += poly[i][0] * q[1] - q[0] * poly[i][1];
  }
  const s = a2 > 0 ? 1 : -1;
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
const COPING = 0.3; // sloped stone coping on top of the garden wall

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // podium: stone garden walls with a planted top, on a plinth that follows the slope of Beach Ave
  let pieces = [];
  if (detailed) {
    // one wall piece from under the ground to the coping, so the wall face has no seam on the slope; the
    // coping leans 0.15 m out over it (a weathered top, not a separate band) and carries the planted top
    pieces = plinth(b, PODIUM, (x, z) => ctx.heightAt(x, z), PODIUM_TOP - COPING, STONE);
    b.prism(PODIUM, PODIUM_TOP - COPING, PODIUM_TOP, STONE, { top: 0x5d7a3e, topPoly: offset(PODIUM, 0.15) });
  } else {
    b.prism(PODIUM, foot, PODIUM_TOP, STONE, { top: 0x5d7a3e });
  }

  // main slab: concrete with horizontal slab edges, sea-green glass between
  b.prism(SLAB, foot, SLAB_TOP - 1.2, GLASS, { top: false });
  b.prism(SLAB, SLAB_TOP - 1.2, SLAB_TOP, CONCRETE, { top: ROOF });
  // glazed wing to 50 m with a concrete parapet
  b.prism(WING, foot, WING_TOP - 1.0, GLASS_DARK, { top: false });
  b.prism(WING, WING_TOP - 1.0, WING_TOP, CONCRETE, { top: ROOF });

  // concrete corner piers on the slab (full height, proud of the glass)
  for (const [x, z] of SLAB) b.box(x, foot, z, 1.5, SLAB_TOP - foot + 0.4, 1.5, CONCRETE_DARK, { rotY: Math.PI / 4 });
  // lift / stair penthouse
  b.prism([lerp(SLAB[0], SLAB[2], 0.3), lerp(SLAB[1], SLAB[3], 0.3), lerp(SLAB[2], SLAB[0], 0.3), lerp(SLAB[3], SLAB[1], 0.3)], SLAB_TOP, SLAB_TOP + 3.4, CONCRETE, { top: CONCRETE_DARK });

  if (detailed) {
    // floor slabs as thin projecting bands every 2.7 m (balcony edges) on the slab and the wing
    for (let y = 6; y < SLAB_TOP - 2; y += 2.7) {
      b.prism(BAND, y, y + 0.3, CONCRETE, { bottom: CONCRETE_DARK });
    }
    b.windowRing(SLAB, 4, SLAB_TOP - 1.4, GLASS, { style: 'curtain', bay: 2.2, rows: 18, lit: 0.45, seed: 2 });
    b.windowRing(WING, 4, WING_TOP - 1.2, GLASS_DARK, { style: 'curtain', bay: 2.2, rows: 17, lit: 0.45, seed: 9, minLen: 2.5 });
    pieces.forEach((p, i) => {
      const y0 = Math.max(p.ha, p.hb) + 0.3;
      // midpoint 0.6 m out from the wall: skip the walls the slab and the wing stand against
      const mx = (p.a[0] + p.b[0]) / 2 - ((p.b[1] - p.a[1]) / p.len) * 0.6;
      const mz = (p.a[1] + p.b[1]) / 2 + ((p.b[0] - p.a[0]) / p.len) * 0.6;
      if (PODIUM_TOP - 0.5 - y0 < 1 || p.len < 3 || insidePoly(SLAB, mx, mz) || insidePoly(WING, mx, mz)) return;
      b.windowWall(p.a, p.b, y0, PODIUM_TOP - 0.5, STONE, { style: 'ribbon', cols: Math.max(1, Math.round(p.len / 4)), rows: 1, lit: 0.6, seed: 5 + i });
    });
  }

  // the roof planter on the wing corner and the pin oak growing out of it
  const P = PLANTER;
  b.cylinder(P.x, WING_TOP - 0.2, P.z, P.r, P.r, 2.4, CONCRETE, { n: detailed ? 16 : 8, top: SOIL, bottom: CONCRETE_DARK });
  b.cylinder(P.x, WING_TOP + 2.2, P.z, 0.45, 0.3, 6.5, BARK, { n: 5 });
  if (detailed) {
    for (const [dx, dz] of [[1.4, 0.6], [-1.2, 1.0], [0.2, -1.5]]) {
      b.tube([P.x, WING_TOP + 5.5, P.z], [P.x + dx * 1.8, WING_TOP + 8.0, P.z + dz * 1.8], 0.18, BARK, { n: 4 });
    }
    b.icosphere(P.x, WING_TOP + 9.6, P.z, 4.3, 2, (nn, i) => OAK[i % 3]);
    b.icosphere(P.x + 2.4, WING_TOP + 8.0, P.z + 1.0, 2.8, 1, OAK[1]);
    b.icosphere(P.x - 2.2, WING_TOP + 8.4, P.z - 1.4, 2.7, 1, OAK[2]);
    b.icosphere(P.x + 0.4, WING_TOP + 12.4, P.z - 0.4, 2.4, 1, OAK[0]);
    // the tree is floodlit at night
    b.light(P.x + 2.8, WING_TOP + 2.6, P.z + 2.8, UPLIGHT, 3);
    b.light(P.x - 3.0, WING_TOP + 2.6, P.z - 2.4, UPLIGHT, 3);
    b.light(P.x, WING_TOP + 9.5, P.z, [0.55, 0.75, 0.4], 9);
  } else {
    b.icosphere(P.x, WING_TOP + 9.6, P.z, 4.8, 1, OAK[1]);
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.72 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 6);
}

export const beacon = { x: PLANTER.x, y: 68, z: PLANTER.z };
