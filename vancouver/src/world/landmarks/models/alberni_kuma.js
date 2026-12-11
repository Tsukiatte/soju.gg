// Alberni by Kengo Kuma (2024), 1550-1568 Alberni St at Cardero: a 43-storey, ~133 m rectangular tower
// with two deep curved scoops carved out of opposite faces (low on the Alberni St side, high on the
// lane side), silver aluminium fins and glass, warm wood-coloured soffits inside the scoops. Each scoop
// is a half ellipsoid cut more than half way through the plan, built as one slice per storey.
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
const A = 13.4; // widest half width of a scoop (1.6 m aluminium piers left at the corners)
// the two scoops: half-ellipsoid bowls carved into opposite faces. face -1 = -z (Alberni St, low),
// +1 = +z (the lane, high); y0..y1 = vertical extent, depth = deepest cut (past the middle of the plan)
const SCOOPS = [
  { face: -1, y0: 9, y1: 60, depth: 13.5 },
  { face: 1, y0: 78, y1: 127, depth: 13 },
];
const PODIUM = [[-PX, -PZ], [PX, -PZ], [PX, PZ], [-PX, PZ]];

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
  for (const [x, z] of PODIUM) m = Math.min(m, ctx.heightAt(x, z));
  return m - 2;
}

/** half width of the scoop opening at height y (0 outside the scoop) */
function halfWidthAt(s, y) {
  const r = (s.y1 - s.y0) / 2;
  const t = (y - (s.y0 + r)) / r;
  return t <= -1 || t >= 1 ? 0 : A * Math.sqrt(1 - t * t);
}

/** depth of the scoop at (x, y): a half ellipsoid, deepest in the middle */
function depthAt(s, x, y) {
  const r = (s.y1 - s.y0) / 2;
  const t = (y - (s.y0 + r)) / r;
  const q = 1 - t * t - (x / A) * (x / A);
  return q <= 0 ? 0 : s.depth * Math.sqrt(q);
}

/**
 * Plan of one storey slice through a scoop: the tower rectangle with a curved bay cut into the scoop face.
 * Returns { poly, arc } where arc = the curved back wall [x, z] points, left to right seen from outside.
 */
function slicePoly(s, y, k) {
  const w = halfWidthAt(s, y);
  const zf = s.face * HZ;
  const arc = [];
  for (let i = 0; i <= k; i++) {
    const x = -w + (2 * w * i) / k;
    arc.push([x, zf - s.face * depthAt(s, x, y)]);
  }
  arc[0][1] = zf;
  arc[k][1] = zf;
  if (s.face < 0) {
    // -z face runs -x -> +x in the ring; seen from outside (looking +z) left is +x
    return { poly: [[-HX, -HZ], ...arc, [HX, -HZ], [HX, HZ], [-HX, HZ]], arc: [...arc].reverse(), w };
  }
  return { poly: [[-HX, -HZ], [HX, -HZ], [HX, HZ], ...[...arc].reverse(), [-HX, HZ]], arc, w };
}

function curtain(b, a, c, y0, y1, seed, rows) {
  b.windowWall(a, c, y0, y1, ALU, { style: 'curtain', cols: Math.max(1, Math.round(Math.hypot(c[0] - a[0], c[1] - a[1]) / 1.6)), rows, lit: 0.42, seed });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const sliceH = detailed ? 3.9 : 17;
  const arcK = detailed ? 6 : 2;

  // podium: stone base on a plinth that follows the street, glazed lobby all round
  if (detailed) {
    const yP = Math.max(...PODIUM.map(([x, z]) => ctx.heightAt(x, z))) + 0.6;
    const pieces = plinth(b, PODIUM, (x, z) => ctx.heightAt(x, z), yP, STONE);
    b.prism(PODIUM, yP, PODIUM_TOP, STONE, { top: ROOF, bottom: false });
    pieces.forEach((p, i) => {
      const y0 = Math.max(p.ha, p.hb) + 0.3;
      if (PODIUM_TOP - 0.6 - y0 < 1.2) return;
      b.windowWall(p.a, p.b, y0, PODIUM_TOP - 0.6, STONE, { style: 'curtain', cols: Math.max(1, Math.round(p.len / 2.4)), rows: 1, lit: 0.8, seed: 7 + i });
    });
  } else {
    b.prism(PODIUM, foot, PODIUM_TOP, STONE, { top: ROOF });
  }

  // tower: plain blocks between the scoop zones, storey slices through them
  const zones = [];
  let y = PODIUM_TOP;
  for (const s of SCOOPS) {
    if (s.y0 > y) zones.push({ y0: y, y1: s.y0 });
    zones.push({ y0: s.y0, y1: s.y1, scoop: s });
    y = s.y1;
  }
  zones.push({ y0: y, y1: TOP });

  const FULL = [[-HX, -HZ], [HX, -HZ], [HX, HZ], [-HX, HZ]];
  const rowsOf = (h) => Math.max(1, Math.round(h / 3.1));
  for (const z of zones) {
    if (!z.scoop) {
      b.prism(FULL, z.y0 - (z.y0 === PODIUM_TOP ? 0.3 : 0), z.y1, ALU_DARK, { top: z.y1 === TOP ? ROOF : WOOD, bottom: WOOD_DARK });
      if (detailed) {
        for (const [a, c] of [[[HX, HZ], [HX, -HZ]], [[-HX, -HZ], [-HX, HZ]], [[HX, -HZ], [-HX, -HZ]], [[-HX, HZ], [HX, HZ]]]) {
          curtain(b, a, c, z.y0 + 0.3, z.y1 - 0.3, 11 + z.y0, rowsOf(z.y1 - z.y0));
        }
      }
      continue;
    }
    const s = z.scoop;
    const n = Math.max(2, Math.round((z.y1 - z.y0) / sliceH));
    const h = (z.y1 - z.y0) / n;
    const zf = s.face * HZ;
    for (let i = 0; i < n; i++) {
      const ya = z.y0 + i * h;
      const sl = slicePoly(s, ya + h / 2, arcK);
      b.prism(sl.poly, ya, ya + h, ALU_DARK, { top: WOOD, bottom: WOOD_DARK });
      if (!detailed) continue;
      // glazing on the curved back wall of the bay
      for (let k = 0; k < sl.arc.length - 1; k++) {
        const p = sl.arc[k];
        const q = sl.arc[k + 1];
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.4) continue;
        b.windowWall(p, q, ya + 0.35, ya + h - 0.35, WOOD, { style: 'ribbon', cols: 1, rows: 1, lit: 0.6, seed: 60 + i * 9 + k });
      }
      // curtain wall on the untouched faces of the slice: the two side faces, the back face and the
      // scoop face either side of the bay
      const rows = rowsOf(h);
      curtain(b, [HX, HZ], [HX, -HZ], ya + 0.15, ya + h - 0.15, 70 + i, rows);
      curtain(b, [-HX, -HZ], [-HX, HZ], ya + 0.15, ya + h - 0.15, 80 + i, rows);
      if (s.face < 0) curtain(b, [-HX, HZ], [HX, HZ], ya + 0.15, ya + h - 0.15, 90 + i, rows);
      else curtain(b, [HX, -HZ], [-HX, -HZ], ya + 0.15, ya + h - 0.15, 90 + i, rows);
      const L = (x0, x1) => (s.face < 0 ? [[x1, zf], [x0, zf]] : [[x0, zf], [x1, zf]]);
      for (const [x0, x1] of [[-HX, -sl.w], [sl.w, HX]]) {
        if (x1 - x0 < 1) continue;
        const [a, c] = L(x0, x1);
        curtain(b, a, c, ya + 0.15, ya + h - 0.15, 100 + i + x0, rows);
      }
    }
    // the bay glows warm at night
    b.light(0, (z.y0 + z.y1) / 2, s.face * (HZ - s.depth + 2), WARM, detailed ? 12 : 16);
    if (detailed) b.light(0, (z.y0 + z.y1) / 2 - 12, s.face * (HZ - s.depth * 0.6), WARM, 8);
  }

  // vertical aluminium fins at the four corners (proud of the glass)
  if (detailed) for (const [x, z] of FULL) b.box(x, PODIUM_TOP, z, 0.9, TOP - PODIUM_TOP + 0.5, 0.9, ALU);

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
  return polyCollider(PODIUM, footY(ctx), 6);
}

export const beacon = { x: 0, y: 142, z: 0 };
