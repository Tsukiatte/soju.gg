// St. Paul's Hospital, Burrard Building (1913, wings added later), 1081 Burrard St: the red-brick
// Renaissance Revival front of the hospital behind its lawn on Burrard, opposite the Wall Centre.
// An E plan: a central block with a projecting entrance pavilion between the South Wing and the
// North Wing, red brick over a cream terracotta base, with cream cornices, quoins and a pedimented
// entrance portico facing Burrard.
// Massing from the generic parts it replaces: major:6_12:0:212 (centre block), :217 (entrance
// pavilion), :213 (South Wing), :216 (North Wing).
// Built in the street-grid frame: rotateY(PI/4) -> local +x = north-east along Burrard,
// local +z = south-east (towards Burrard). Origin = world (-18815, -7843).
import { Builder, polyCollider } from '../kit.js';

export const id = 'st_pauls_hospital';

const BRICK = 0x9b4b3a;
const BRICK_DARK = 0x86402f;
const CREAM = 0xe2d5b6;
const ROOFC = 0x5f5a54;
const GLASS = 0x2b3238;
const WARM = [1.0, 0.85, 0.6];

const rect = (u0, u1, w0, w1) => [[u0, w0], [u1, w0], [u1, w1], [u0, w1]];
// [u0, u1, w0, w1, top]
const BLOCKS = [
  { name: 'south', r: [-43, -28.5, -35.8, 40.6], top: 26 },
  { name: 'north', r: [30, 46, -30.5, 40.4], top: 23.5 },
  { name: 'centre', r: [-30, 31.5, -6.3, 9.6], top: 22.9 }, // 10 cm under the north wing's cornice top (was in its plane)
  { name: 'pavilion', r: [-6.4, 8.9, -30.3, 19.5], top: 26 },
  // inner: its w0 wall (rect edge 0) lies inside the pavilion, so it gets no upper windows and no corner quoins
  // (they sat 1 cm from the pavilion's own window wall and quoins: coplanar faces)
  { name: 'front', r: [-6.0, 8.5, 19.0, 40.4], top: 18, inner: 0 },
];
const BASE_H = 4.2;

const toWorld = ([u, w]) => [(u + w) * Math.SQRT1_2, (w - u) * Math.SQRT1_2];

function footY(ctx) {
  let m = 0;
  for (const bl of BLOCKS) {
    for (const p of rect(...bl.r)) {
      const [x, z] = toWorld(p);
      m = Math.min(m, ctx.heightAt(x, z));
    }
  }
  return m - 3;
}

/**
 * Cream terracotta base storey of a block outline, in pieces of at most 7 m that follow the ground: each piece's
 * wall runs from 1.2 m under the terrain up to BASE_H, and (on walls of 5 m or more, as windowRing did) its
 * windows have their sills 0.6 m above the highest ground 0.4 m in front of the piece, heads at `head`.
 */
function groundFloor(b, poly, hAt, head, seed) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < poly.length; i++) {
    let a = poly[i];
    let c = poly[(i + 1) % poly.length];
    if (area > 0) [a, c] = [c, a]; // a -> c left to right seen from outside (windowRing order)
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const n = Math.max(1, Math.ceil(len / 7));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
      const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
      b.quad([p[0], hAt(p[0], p[1]) - 1.2, p[1]], [q[0], hAt(q[0], q[1]) - 1.2, q[1]], [q[0], BASE_H, q[1]], [p[0], BASE_H, p[1]], CREAM, { out: [nx, 0, nz] });
      if (len < 5) continue;
      let hg = -Infinity;
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        hg = Math.max(hg, hAt(p[0] + (q[0] - p[0]) * t + nx * 0.4, p[1] + (q[1] - p[1]) * t + nz * 0.4));
      }
      const y0 = hg + 0.6;
      if (head - y0 < 1.2) continue;
      b.windowWall(p, q, y0, head, CREAM, { style: 'punched', cols: Math.max(1, Math.round(len / n / 3.1)), rows: head - y0 > 3.4 ? 2 : 1, lit: 0.6, seed: seed + i * 3 + k });
    }
  }
}

function block(b, bl, foot, detailed, seed, hAt) {
  const [u0, u1, w0, w1] = bl.r;
  const poly = rect(u0, u1, w0, w1);
  const t = bl.top;
  // cream terracotta base, red brick body, cream cornice and parapet
  if (!detailed) b.prism(poly, foot, BASE_H, CREAM, { top: false });
  b.prism(poly, BASE_H, t - 1.6, BRICK, { top: false });
  b.prism(poly, t - 1.6, t, CREAM, { top: ROOFC });
  const g = rect(u0 - 0.35, u1 + 0.35, w0 - 0.35, w1 + 0.35);
  b.prism(g, t - 1.2, t - 0.5, CREAM, { top: CREAM, bottom: true }); // projecting cornice
  if (detailed) {
    // windowRing (same cols / seeds) minus the inner wall
    const ro = { style: 'punched', rows: Math.max(2, Math.round((t - BASE_H - 3) / 3.6)), lit: 0.6 };
    for (let i = 0; i < 4; i++) {
      if (i === bl.inner) continue;
      const p = poly[i];
      const q = poly[(i + 1) % 4];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 5) continue;
      b.windowWall(q, p, BASE_H + 0.8, t - 2.2, BRICK, { ...ro, cols: Math.max(1, Math.round(len / 3.1)), seed: seed + i });
    }
    // raised ground floor on the slope (the ground falls almost 4 m across the site):
    // per wall piece of <= 7 m the sills sit 0.6 m above the highest ground in front of it, the heads stay
    // level; where the ground falls away a lower window row (the basement storey) shows under them
    groundFloor(b, poly, hAt, BASE_H - 0.5, seed + 50);
    // cream quoins at the corners
    for (let i = 0; i < 4; i++) {
      if (bl.inner === i || bl.inner === (i + 3) % 4) continue; // both ends of the inner wall
      const [u, w] = poly[i];
      b.box(u, BASE_H, w, 1.1, t - 1.6 - BASE_H, 1.1, CREAM, { top: false });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.save().rotateY(Math.PI / 4);
  const hAt = (u, w) => ctx.heightAt(...toWorld([u, w]));
  BLOCKS.forEach((bl, i) => block(b, bl, foot, detailed, 3 + i * 7, hAt));
  // entrance portico on the Burrard face of the front pavilion: columns and a pediment
  const front = BLOCKS[4];
  const pu = (front.r[0] + front.r[1]) / 2;
  const pw = front.r[3];
  b.box(pu, 9.4, pw + 1.6, 11.5, 1.4, 3.6, CREAM, { top: ROOFC, bottom: true });
  b.gable(pu, 10.8, pw + 1.6, 11.5, 2.8, 3.6, CREAM, { axis: 'z', end: CREAM });
  // pediment parapet on the pavilion roof line
  b.gable(pu, front.top, pw - 0.6, front.r[1] - front.r[0] + 0.7, 3.2, 1.6, CREAM, { axis: 'z', end: CREAM });
  if (detailed) {
    for (const du of [-4.8, -1.6, 1.6, 4.8]) {
      const g = hAt(pu + du, pw + 2.8) - 0.3;
      b.cylinder(pu + du, g, pw + 2.8, 0.5, 0.45, 9.4 - g, CREAM, { n: 8 });
    }
    const gd = hAt(pu, pw + 0.7) - 0.1;
    b.box(pu, gd, pw + 0.7, 3.2, 4.1 - gd, 0.2, GLASS, { emissive: WARM });
    b.light(pu, 8.6, pw + 2.4, WARM, 4);
    for (const du of [-4, 4]) b.light(pu + du, 3.2, pw + 3.6, WARM, 2.2);
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 8, base: 0.75 });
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
  const f = footY(ctx);
  return BLOCKS.flatMap((bl) => polyCollider(rect(...bl.r).map(toWorld), f, BASE_H));
}

export const beacon = { x: toWorld([1.2, 10])[0], y: 34, z: toWorld([1.2, 10])[1] };
