// Kitsilano Pool: Canada's longest pool, 137 m of heated salt water lying east-west on the Kits
// Beach seawall. Pale turquoise water in a long white concrete lagoon that wraps the Showboat stage,
// a white deck with a low fence, lane ropes at the west end, lifeguard chairs, the cream bathhouse
// in the south-east corner and deck lamps; the water glows at night. About 1,000 triangles, far ~160.
//
// World axes (+x east, +z south). The basin outline is traced from the basemap (the pool is clearly
// drawn there; LiDAR sees water as ground): 130 m from x = -71 to +59, 25..36 m wide. The bathhouse
// stands on the Overture footprint south of the east end (tag 3.9 m, `replace: false`): its walls sit
// 0.4 m outside that footprint and its roof above 3.9 m, so the generic box stays hidden.
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'kitsilano_pool';

const DECK = 0xe2ddd2;
const WATER = 0x55c6d2;
const WATER_GLOW = [0.08, 0.42, 0.5];
const LANE_A = 0xd83a32;
const LANE_B = 0xf2f2ee;
const HOUSE = 0xe9dfc4;
const HOUSE_TRIM = 0x2f7f86;
const ROOF = 0x9aa0a2;
const FENCE = 0x8c9296;
const CHAIR = 0xf4f4f0;
const LAMP = [1.0, 0.9, 0.7];

const POOL = [[-71, 2], [-68, -10], [-58, -15], [-30, -17], [0, -17], [30, -16], [52, -14], [58, -10], [59, 6], [30, 9],
  [14, 13], [4, 19], [-4, 15], [-24, 14], [-50, 13], [-66, 10]];
const DECK_RING = [[-80, 3], [-76, -15], [-62, -23], [-30, -25], [0, -25], [30, -24], [56, -22], [66, -15], [67, 10], [30, 14],
  [14, 20], [0, 24], [-24, 22], [-52, 20], [-72, 16]];
/** bathhouse: the Overture footprint (simplified), pushed 0.4 m outwards */
const HOUSE_POLY = [[16.8, 22.0], [17.0, 24.8], [63.3, 20.7], [62.4, 10.3], [40.4, 6.5], [29.6, 7.9], [27.7, 17.9], [22.8, 21.1]];
const HOUSE_TOP = 4.6;
/** Kitsilano Showboat stage on the south deck edge: the generic building's outline (simplified, grown
 *  0.3 m; the generic itself is cleared), a white platform with a navy band and a backdrop on the south */
const SHOWBOAT = [[-23.1, 16.3], [-23.4, 22.2], [-19.7, 26.8], [-6.4, 29.4], [-2.5, 28.6], [0.9, 19.8], [-3.0, 16.3], [-17.5, 14.6]];
const SHOWBOAT_FAR = [[-23.4, 16.0], [-23.4, 22.4], [-19.6, 27.0], [-2.4, 29.0], [1.0, 16.2]]; // far LOD: 5 corners
const SHOWBOAT_BACK = [[-19.4, 26.3], [-6.4, 28.9], [-2.7, 28.1]];
const STAGE_TOP = 1.6;
const NAVY = 0x22406e;
const DECK_TOP = 0.5;
const WATER_Y = 0.14; // above the terrain the basin is painted on

/**
 * Level of the pool site above the origin: the terrain under the west end is higher than at the
 * origin, so the deck is set on the highest terrain sample under the basin (0 in the viewer).
 */
function siteLevel(ctx) {
  let h = 0;
  for (const [x, z] of POOL) h = Math.max(h, ctx.heightAt(x, z));
  for (let x = -66; x <= 54; x += 12) h = Math.max(h, ctx.heightAt(x, -4));
  return Math.min(h, 3);
}

function basin(b) {
  b.prism(DECK_RING, -3.5, DECK_TOP, shade(DECK, 0.85), { top: DECK, holes: [POOL] });
  b.prism(POOL, -3.5, WATER_Y, WATER, { emissive: WATER_GLOW });
}

function bathhouse(b, detailed) {
  b.prism(HOUSE_POLY, -3.5, HOUSE_TOP, HOUSE, { top: detailed ? false : ROOF });
  if (!detailed) return;
  // teal fascia band and a low parapet cap
  b.prism(HOUSE_POLY.map(([x, z]) => [x + (x > 40 ? 0.12 : -0.12), z + (z > 15 ? 0.12 : -0.12)]), HOUSE_TOP - 0.7, HOUSE_TOP + 0.25, HOUSE_TRIM, { top: ROOF });
  b.windowRing(HOUSE_POLY, 0.9, 2.8, HOUSE, { style: 'ribbon', bay: 3, rows: 1, lit: 0.6, minLen: 6 });
  // entrance canopy facing the pool
  b.box(34, 2.9, 6.6, 9, 0.3, 3.2, HOUSE_TRIM, { bottom: true });
  for (const x of [30.2, 37.8]) b.box(x, DECK_TOP, 5.4, 0.2, 2.6, 0.2, CHAIR, { top: false });
}

/** polygon moved outwards by d (mitred corners; every edge ends up exactly d outside its original) */
function offsetPoly(poly, d) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const sg = area > 0 ? 1 : -1;
  const nrm = (p, q) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(sg * (q[1] - p[1])) / l, (-sg * (q[0] - p[0])) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i + n - 1) % n], p);
    const c = nrm(p, poly[(i + 1) % n]);
    const mx = a[0] + c[0];
    const mz = a[1] + c[1];
    const k = d / Math.max(0.3, (mx * a[0] + mz * a[1]));
    return [p[0] + mx * k, p[1] + mz * k];
  });
}

function showboat(b, detailed) {
  if (!detailed) {
    b.prism(SHOWBOAT_FAR, -3.5, STAGE_TOP, LANE_B, { top: DECK });
    return;
  }
  b.prism(SHOWBOAT, -3.5, STAGE_TOP, LANE_B, { top: DECK });
  // navy band 6 cm proud of the platform walls, and the backdrop wall along the south edge
  b.prism(offsetPoly(SHOWBOAT, 0.07), STAGE_TOP - 0.55, STAGE_TOP - 0.2, NAVY, { top: false });
  b.strip(SHOWBOAT_BACK.map(([x, z]) => [x, 0, z]), -0.25, 0.25, STAGE_TOP, 4.2, LANE_B, { faces: 'tlr' });
}

export function build(ctx) {
  const b = new Builder();
  b.translate(0, siteLevel(ctx), 0);
  basin(b);
  bathhouse(b, true);
  showboat(b, true);
  // fence on the deck edge (seawall side and ends), lamps every few posts
  const ring = DECK_RING.map(([x, z]) => [x, DECK_TOP, z]);
  const north = ring.slice(0, 9);
  b.railing(north, 1.4, FENCE, { post: 6, rails: 2, size: 0.08 });
  // south side: either side of the Showboat stage (which stands on the deck edge)
  b.railing(ring.slice(9, 12), 1.4, FENCE, { post: 6, rails: 2, size: 0.08 });
  b.railing(ring.slice(13).concat([ring[0]]), 1.4, FENCE, { post: 6, rails: 2, size: 0.08 });
  for (const i of [1, 3, 5, 7, 11, 13]) {
    const [x, , z] = ring[i];
    b.cylinder(x, DECK_TOP, z, 0.1, 0.08, 4.2, 0x4a4f52, { n: 4 });
    b.light(x, 4.5, z, LAMP, 2.6);
  }
  // lifeguard chairs along the north deck, facing the water
  for (const x of [-40, 0, 38]) {
    b.save().translate(x, DECK_TOP, -20.5);
    for (const sx of [-1, 1]) b.beam([sx * 0.6, 0, -0.5], [sx * 0.45, 2.2, 0.1], 0.1, 0.1, CHAIR);
    b.box(0, 2.2, 0, 1.2, 0.12, 0.9, CHAIR);
    b.box(0, 2.3, -0.4, 1.2, 0.9, 0.1, CHAIR);
    b.box(0, 3.2, -0.1, 1.6, 0.06, 1.4, 0xd8402e, { bottom: true });
    b.restore();
  }
  b.bakeAO({ ground: siteLevel(ctx), height: 3, base: 0.8 });
  b.ao = false;
  // lane ropes over the lap area at the west end
  for (let k = 0; k < 6; k++) {
    const z = -12 + k * 4;
    const pts = [];
    for (let x = -64; x <= -12; x += 13) pts.push([x, WATER_Y + 0.04, z]);
    b.strip(pts, -0.09, 0.09, 0, 0.06, k % 2 ? LANE_A : LANE_B, { faces: 't' });
  }
  for (let x = -60; x <= 50; x += 22) b.light(x, WATER_Y + 0.3, -2, [0.5, 0.95, 1.0], 3.2);
  return b.toObject(id);
}

export const lod = {
  distance: 800,
  far(ctx) {
    const b = new Builder();
    b.translate(0, siteLevel(ctx), 0);
    basin(b);
    bathhouse(b, false);
    showboat(b, false);
    return b.toObject(id + ':far');
  },
};

export function colliders(ctx) {
  const y = siteLevel(ctx);
  return [...polyCollider(HOUSE_POLY, y - 3.5, y + HOUSE_TOP), ...polyCollider(DECK_RING, y + DECK_TOP - 2, y + DECK_TOP + 1.4),
    ...polyCollider(SHOWBOAT, y - 3.5, y + STAGE_TOP)];
}
export const beacon = { x: -6, y: 14, z: -2 };
