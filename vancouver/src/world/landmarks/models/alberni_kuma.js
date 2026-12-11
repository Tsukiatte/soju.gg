// Alberni by Kengo Kuma (2024), 1550-1568 Alberni St at Cardero: a 43-storey, ~133 m rectangular tower
// with two deep curved scoops carved out of opposite faces (low on the Alberni St side, high on the
// lane side), silver aluminium fins and glass, warm wood-coloured soffits inside the scoops.
// Newer than the LiDAR: the generic data only has the 2.9 m construction hoarding on the lot (a
// 36.6 m square), which is what this replaces. Shape from memory; scoop heights and depths are
// estimates. Frame: yaw 0.785 (the downtown grid): local -z = north-east (Alberni St), +x = south-east
// along Alberni, -x = north-west (Cardero side), +z = south-west (the lane).
import { Builder, polyCollider } from '../kit.js';

export const id = 'alberni_kuma';
export const yaw = 0.785;

const ALU = 0xc9ccd0;
const ALU_DARK = 0xa7abb1;
const GLASS = 0x7f97a8;
const WOOD = 0xb07a48;
const WOOD_DARK = 0x8f5f36;
const ROOF = 0x8a8c8f;
const STONE = 0x8f8b84;
const WARM = [1.0, 0.75, 0.45];

const HX = 15; // tower half length along Alberni
const HZ = 12; // tower half depth
const TOP = 130; // roof slab
const CROWN = 133.5; // parapet / screen
const PX = 17; // podium half sizes (inside the 36.6 m lot)
const PZ = 17;
const PODIUM_TOP = 5.2;
const A = 10.5; // scoops span x = -A..A (piers of 4.5 m at the corners)
// scoops: face -1 = -z (Alberni), +1 = +z (lane); y range and maximum depth
const SCOOPS = [
  { face: -1, y0: 3, y1: 39, depth: 8.5 },
  { face: 1, y0: 92, y1: 126, depth: 8.0 },
];

function footY(ctx) {
  let m = 0;
  for (const [x, z] of [[-PX, -PZ], [PX, -PZ], [PX, PZ], [-PX, PZ]]) m = Math.min(m, ctx.heightAt(x, z));
  return m - 2;
}

/** depth of the scoop at height y (circular arc in section, deepest in the middle) */
function depthAt(s, y) {
  const r = (s.y1 - s.y0) / 2;
  const t = (y - (s.y0 + r)) / r;
  return t <= -1 || t >= 1 ? 0 : s.depth * Math.sqrt(1 - t * t);
}

/** slice footprint with a notch of depth dN on the -z face and dS on the +z face */
function slicePoly(dN, dS) {
  const p = [[-HX, -HZ]];
  if (dN > 0.05) p.push([-A, -HZ], [-A, -HZ + dN], [A, -HZ + dN], [A, -HZ]);
  p.push([HX, -HZ], [HX, HZ]);
  if (dS > 0.05) p.push([A, HZ], [A, HZ - dS], [-A, HZ - dS], [-A, HZ]);
  p.push([-HX, HZ]);
  return p;
}

function curtain(b, a, c, y0, y1, seed, rows) {
  b.windowWall(a, c, y0, y1, ALU, { style: 'curtain', cols: Math.max(1, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 1.6)), rows, lit: 0.42, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const slices = detailed ? 14 : 3;

  // podium: dark stone base with a glazed lobby and a wood soffit along Alberni
  b.prism([[-PX, -PZ], [PX, -PZ], [PX, PZ], [-PX, PZ]], foot, PODIUM_TOP, STONE, { top: ROOF });

  // tower: plain blocks between the scoop zones, stacked slices through them
  const zones = [];
  let y = PODIUM_TOP;
  for (const s of SCOOPS) {
    const s0 = Math.max(s.y0, PODIUM_TOP);
    if (s0 > y) zones.push({ y0: y, y1: s0 });
    zones.push({ y0: s0, y1: s.y1, scoop: s });
    y = s.y1;
  }
  zones.push({ y0: y, y1: TOP });

  const FULL = slicePoly(0, 0);
  for (const z of zones) {
    if (!z.scoop) {
      b.prism(FULL, z.y0 - (z.y0 === PODIUM_TOP ? 0.3 : 0), z.y1, ALU_DARK, { top: z.y1 === TOP ? ROOF : WOOD, bottom: WOOD_DARK });
      continue;
    }
    const s = z.scoop;
    const h = (z.y1 - z.y0) / slices;
    for (let i = 0; i < slices; i++) {
      const ya = z.y0 + i * h;
      const d = depthAt(s, ya + h / 2);
      const poly = s.face < 0 ? slicePoly(d, 0) : slicePoly(0, d);
      b.prism(poly, ya - (i === 0 && ya === PODIUM_TOP ? 0.3 : 0), ya + h, ALU_DARK, { top: WOOD, bottom: WOOD_DARK });
      if (detailed && d > 0.3) {
        // glazing on the recessed face of the slice
        const zf = s.face * (HZ - d);
        const a = s.face < 0 ? [A, zf] : [-A, zf];
        const c = s.face < 0 ? [-A, zf] : [A, zf];
        b.windowWall(a, c, ya + 0.15, ya + h - 0.15, WOOD, { style: 'ribbon', cols: 8, rows: 1, lit: 0.55, seed: 60 + i });
      }
    }
    if (detailed) {
      // scoop glows warm at night
      b.light(0, (z.y0 + z.y1) / 2, s.face * (HZ - s.depth + 1.5), WARM, 10);
    }
  }

  if (detailed) {
    // curtain wall on every full-height face; the scooped faces only on their piers and outside the scoop
    const rowsAll = Math.round((TOP - PODIUM_TOP) / 3.1);
    curtain(b, [HX, HZ], [HX, -HZ], PODIUM_TOP + 0.3, TOP - 0.4, 11, rowsAll); // +x face
    curtain(b, [-HX, -HZ], [-HX, HZ], PODIUM_TOP + 0.3, TOP - 0.4, 12, rowsAll); // -x face
    for (const s of [-1, 1]) {
      const sc = SCOOPS.find((q) => q.face === s);
      const zf = s * HZ;
      // windowWall a/b order: a on the left seen from outside
      const L = (x0, x1) => (s < 0 ? [[x1, zf], [x0, zf]] : [[x0, zf], [x1, zf]]);
      for (const [x0, x1] of [[-HX, -A], [A, HX]]) {
        const [a, c] = L(x0, x1);
        curtain(b, a, c, PODIUM_TOP + 0.3, TOP - 0.4, 20 + s + x0, rowsAll);
      }
      const [a, c] = L(-A, A);
      const lo = Math.max(sc.y0, PODIUM_TOP);
      if (lo > PODIUM_TOP + 3) curtain(b, a, c, PODIUM_TOP + 0.3, lo - 0.2, 30 + s, Math.round((lo - PODIUM_TOP) / 3.1));
      if (TOP - sc.y1 > 3) curtain(b, a, c, sc.y1 + 0.2, TOP - 0.4, 40 + s, Math.round((TOP - sc.y1) / 3.1));
    }
    // vertical aluminium fins at the four corners (proud of the glass)
    for (const [x, z] of [[-HX, -HZ], [HX, -HZ], [HX, HZ], [-HX, HZ]]) b.box(x, PODIUM_TOP, z, 0.9, TOP - PODIUM_TOP + 0.5, 0.9, ALU);
    // lobby glazing and a wood soffit canopy along Alberni (above 4 m, over the forecourt)
    b.windowWall([PX, -PZ], [-PX, -PZ], 0.4, PODIUM_TOP - 0.6, STONE, { style: 'curtain', cols: 12, rows: 1, lit: 0.8, seed: 7 });
    b.windowWall([-PX, PZ], [PX, PZ], 0.4, PODIUM_TOP - 0.6, STONE, { style: 'ribbon', cols: 8, rows: 1, lit: 0.5, seed: 8 });
    b.windowWall([-PX, -PZ], [-PX, PZ], 0.4, PODIUM_TOP - 0.6, STONE, { style: 'curtain', cols: 10, rows: 1, lit: 0.7, seed: 9 });
    b.windowWall([PX, PZ], [PX, -PZ], 0.4, PODIUM_TOP - 0.6, STONE, { style: 'ribbon', cols: 8, rows: 1, lit: 0.5, seed: 10 });
  }

  // roof: mechanical screen in aluminium, set back from the edge
  b.prism([[-HX + 2, -HZ + 2], [HX - 2, -HZ + 2], [HX - 2, HZ - 2], [-HX + 2, HZ - 2]], TOP, CROWN, ALU, { top: ROOF });
  b.light(0, CROWN + 0.6, 0, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.4 });
  b.bakeAO({ ground: 0, height: 8, base: 0.72 });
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
  return polyCollider([[-PX, -PZ], [PX, -PZ], [PX, PZ], [-PX, PZ]], footY(ctx), 6);
}

export const beacon = { x: 0, y: 142, z: 0 };
