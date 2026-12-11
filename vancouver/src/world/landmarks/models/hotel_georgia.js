// Rosewood Hotel Georgia, 801 W Georgia St at Howe: the 1927 twelve-storey brick hotel (restored 2011)
// and, behind it on Howe St, the 48-storey Hotel Georgia Private Residences tower (2011, about 157 m)
// with its faceted glass crown. About 1,600 triangles near, ~220 far.
// Massing from the generic parts it replaces: the hotel is an L (35 m on W Georgia, a wing 40 m deep
// along the Howe side) to 48 m with a small rooftop penthouse; the tower footprint (31 x 27 m) is the
// generic part to 154 m, here glass to 141 m and a tapering two-stage crystalline crown to 157 m.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia St, +x south-east to Howe St,
// -z north-east (the tower).
import { Builder, polyCollider } from '../kit.js';

export const id = 'hotel_georgia';
export const yaw = Math.PI / 4;

const BRICK = 0x7b4d3a;
const BRICK_DARK = 0x683f30;
const STONE = 0xcbbba0;
const STONE_DARK = 0xa99a80;
const ROOF = 0x5b5652;
const GLASS = 0x6f8c9c;
const GLASS_LIGHT = 0xa9c2cf;
const MULLION = 0xc4ced3;
const GLASS_FRAME = 0x5f7a88;
const CROWN_GLOW = [0.65, 0.85, 1.0];
const WARM = [1.0, 0.78, 0.48];

// 1927 hotel
const HOTEL = [[-7.8, -11.6], [-7.8, 5.9], [27.7, 5.5], [26.8, -39.4], [10.4, -39.7], [10.4, -11.1]];
const HOTEL_BASE = 11; // stone base (three storeys)
const HOTEL_TOP = 46; // brick shaft
const CORNICE_TOP = 48;
const PENTHOUSE = [[12.1, -37.7], [11.9, -15], [7.6, -11.2], [7.5, -3.4], [19.5, -3.8], [19, -15.3], [21.5, -23.2], [21.4, -37.8]];
const PENT_TOP = 52;

// residences tower
const TOWER = [[-6.4, -68.2], [-8.0, -62.4], [-7.8, -43.2], [22.6, -42.9], [22.4, -57.8], [24.6, -57.8], [24.3, -67], [17.5, -68.9]];
const TC = [11.15, -58.5]; // tower centroid
const PODIUM_TOP = 9;
const TOWER_TOP = 141;
const CROWN1_TOP = 151;
const CROWN2_TOP = 157;
const BAND_STEP = 12.6; // four floors

function footY(ctx) {
  let m = 0;
  for (const p of [...HOTEL, ...TOWER]) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

const grow = (poly, d) => {
  let cx = 0;
  let cz = 0;
  for (const [x, z] of poly) { cx += x; cz += z; }
  cx /= poly.length;
  cz /= poly.length;
  return poly.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz) || 1;
    return [x + (x - cx) / l * d, z + (z - cz) / l * d];
  });
};

/**
 * Outline moved d m out along every wall's normal (mitred corners, mitre capped at 2.5 d). grow() above moves the
 * corners radially, which on the hotel's inner L edges and the tower's short notch edge leaves a band only
 * 0-1.4 cm off (or behind) the wall: coplanar faces. Used for the belt course and the tower slab bands.
 */
const offset = (poly, d) => {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const sg = Math.sign(area) || 1;
  const nrm = (a, c) => {
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    return [((c[1] - a[1]) * sg) / l, (-(c[0] - a[0]) * sg) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const mx = n1[0] + n2[0];
    const mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz) || 1;
    const k = Math.min(2.5 * d, d / Math.max(0.2, (mx / ml) * n1[0] + (mz / ml) * n1[1]));
    return [p[0] + (mx / ml) * k, p[1] + (mz / ml) * k];
  });
};

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // ---- the 1927 hotel: stone base, brown brick shaft, stone cornice and attic
  b.prism(HOTEL, foot, HOTEL_BASE, STONE, { top: false });
  b.prism(grow(HOTEL, 0.3), HOTEL_BASE, HOTEL_BASE + 0.8, STONE_DARK, { top: false });
  b.prism(HOTEL, HOTEL_BASE + 0.8, HOTEL_TOP - 4, BRICK, { top: false });
  b.prism(HOTEL, HOTEL_TOP - 4, HOTEL_TOP, STONE, { top: false }); // stone-trimmed top storey
  b.prism(grow(HOTEL, 0.6), HOTEL_TOP, CORNICE_TOP, STONE_DARK, { top: ROOF });
  b.prism(PENTHOUSE, CORNICE_TOP - 0.5, PENT_TOP, BRICK_DARK, { top: ROOF });
  // brick corner piers on the Georgia front
  for (const x of [-7.8, 27.7]) b.box(x, HOTEL_BASE + 0.8, 5.7, 1.6, HOTEL_TOP - HOTEL_BASE - 4.8, 1.0, BRICK_DARK, { top: false });

  if (detailed) {
    b.windowRing(HOTEL, Math.max(foot + 0.4, 0.3), HOTEL_BASE - 1, STONE, { style: 'punched', bay: 3.6, rows: 2, lit: 0.7, minLen: 4, seed: 1, night: WARM });
    b.windowRing(HOTEL, HOTEL_BASE + 1.6, HOTEL_TOP - 4.4, BRICK, { style: 'punched', bay: 2.4, rows: 9, lit: 0.45, minLen: 4, seed: 4, night: WARM });
    b.windowRing(HOTEL, HOTEL_TOP - 3.4, HOTEL_TOP - 0.6, STONE, { style: 'punched', bay: 2.4, rows: 1, lit: 0.5, minLen: 4, seed: 7, night: WARM });
    // entrance canopy on Georgia: over the sidewalk only, at least 5.5 m above it (no collider)
    const cy = Math.max(5.2, ...[[5.5, 8.2], [14.5, 8.2], [10, 8.2]].map(([x, z]) => ctx.heightAt(x, z) + 6.2)); // the pavement sits ~0.6 m over the terrain here
    b.box(10, cy, 7.05, 9, 0.5, 2.2, 0x2f2a26, { emissive: [0.3, 0.22, 0.12] });
    // stone portal under it: two pilasters and a lintel framing the lit doors
    for (const x of [6, 14]) b.box(x, foot, 6.05, 1.0, cy - foot, 0.6, STONE_DARK, { top: false });
    // lintel between the pilasters' outer faces (5 cm in) and 5 cm behind their backs: no shared face planes
    b.box(10, cy - 1.2, 6.075, 8.9, 1.2, 0.75, STONE_DARK, { top: false, bottom: true });
    // brick pilasters dividing the Georgia front into bays, and a belt course under the stone top storey
    for (const x of [-0.6, 6.6, 13.8, 21]) b.box(x, HOTEL_BASE + 0.8, 5.75 - (x + 7.8) * 0.0113 + 0.3, 1.1, HOTEL_TOP - HOTEL_BASE - 4.8, 0.6, BRICK_DARK, { top: false });
    b.prism(offset(HOTEL, 0.25), HOTEL_TOP - 4.3, HOTEL_TOP - 3.8, STONE_DARK, { top: false, bottom: true });
  }

  // ---- residences tower: low glass podium, glass shaft with mullion bands
  b.prism(TOWER, foot, PODIUM_TOP, GLASS, { top: false });
  b.prism(grow(TOWER, 0.5), PODIUM_TOP, PODIUM_TOP + 1, MULLION, { top: false });
  b.prism(TOWER, PODIUM_TOP + 1, TOWER_TOP, GLASS, { top: false });
  if (detailed) {
    b.windowRing(TOWER, Math.max(foot + 0.4, 0.3), PODIUM_TOP - 0.5, GLASS, { style: 'curtain', bay: 3, rows: 2, lit: 0.6, minLen: 4, seed: 11 });
    b.windowRing(TOWER, PODIUM_TOP + 1.5, TOWER_TOP - 0.5, GLASS_FRAME, { style: 'curtain', bay: 2.8, rows: 40, lit: 0.4, minLen: 4, seed: 13 });
    // pale slab-edge bands every four floors and mullion fins up the corners
    for (let y = PODIUM_TOP + 1 + BAND_STEP; y < TOWER_TOP - 4; y += BAND_STEP) b.prism(offset(TOWER, 0.22), y, y + 0.45, MULLION, { top: false, bottom: true });
    for (const [x, z] of TOWER) b.box(x, PODIUM_TOP + 1, z, 0.7, TOWER_TOP - PODIUM_TOP - 1, 0.7, MULLION, { top: false });
  }
  b.bakeAO({ ground: 0, height: 12, base: 0.75 });

  // crystalline crown: two tapering glass stages, lit from inside at night
  b.ao = false;
  b.prism(TOWER, TOWER_TOP, CROWN1_TOP, GLASS_LIGHT, { taper: 0.72, top: false, emissive: CROWN_GLOW.map((c) => c * 0.35) });
  // second stage: offset towards the Howe corner for the faceted, off-centre point
  const inner = TOWER.map(([x, z]) => [x * 0.6 + 0.4 * TC[0] + 1.2, z * 0.6 + 0.4 * TC[1] + 0.8]);
  b.prism(inner, CROWN1_TOP - 0.4, CROWN2_TOP, GLASS_LIGHT, { taper: 0.25, top: MULLION, emissive: CROWN_GLOW.map((c) => c * 0.45) });
  if (detailed) {
    for (const [x, z] of TOWER.filter((_, i) => i % 2 === 0)) b.light(x, TOWER_TOP + 0.5, z, CROWN_GLOW, 3);
    b.light(10, 4.3, 7.2, WARM, 5);
  }
  b.light(TC[0] + 1.2, CROWN2_TOP + 0.6, TC[1] + 0.8, [1.0, 0.15, 0.1], detailed ? 2.3 : 4.5, { kind: 'blink', period: 2.5 });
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
  const y = footY(ctx);
  return [...polyCollider(HOTEL, y, HOTEL_BASE), ...polyCollider(TOWER, y, PODIUM_TOP)];
}

export const beacon = { x: TC[0], y: 164, z: TC[1] };
