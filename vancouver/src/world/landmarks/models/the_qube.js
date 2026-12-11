// The Qube (1969, Rhone & Iredale, built as the Westcoast Transmission Building), 1333 W Georgia St:
// a dark glass box of office floors hung on cables from the top of a single concrete core, floating
// about 10 m above an open plaza where only the core touches the ground. About 600 triangles, ~150 far.
// Massing from the generic parts it replaces: the hung box (33 x 33 m, 9.6 m to 48 m) and the core
// (11.4 m square, to 70 m as in the generic data). The core rises well clear of the box roof; from the
// cap ring on its top the suspension cables run out and down to saddles on the roof edge, then straight
// down the four faces to the transfer frame under the box.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia St.
import { Builder, boxCollider } from '../kit.js';

export const id = 'the_qube';
export const yaw = Math.PI / 4;

const GLASS = 0x2f3538;
const FRAME = 0x6b6f70;
const CONCRETE = 0xb4afa6;
const CONCRETE_DARK = 0x8f8a81;
const STEEL = 0x34383b;
const SOFFIT = 0x55595b;
const ROOF = 0x6a6966;

const HALF = 16.6; // box half width
const CORE = 5.7; // core half width
const BOX_Y0 = 9.6;
const BOX_Y1 = 48;
const TRANSFER = 1.6; // depth of the transfer frame under the box
const CORE_TOP = 70;
const CAP = 2.2; // depth of the cap ring on the core top
const CABLES = [-6.5, 6.5]; // cable lines on each face (offset from the face centre)

function footY(ctx) {
  let m = 0;
  for (const [x, z] of [[-CORE, -CORE], [CORE, -CORE], [CORE, CORE], [-CORE, CORE]]) m = Math.min(m, ctx.heightAt(x, z));
  return m - 2;
}

/**
 * Street storey on a slope: the walls of `poly` run from 1.2 m under the terrain at each corner (sampled
 * every <= 10 m) up to y1, and the shopfront glazing of each piece starts at its own pavement, so the
 * doors step down the hill instead of sinking into it. g: windowWall options + { h, bay, minLen, skip: [edge] }
 * (null: no glazing, one wall piece per edge, for the far LOD).
 */
function streetStorey(b, ctx, poly, y1, color, g) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < poly.length; i++) {
    let a = poly[i];
    let c = poly[(i + 1) % poly.length];
    if (area > 0) [a, c] = [c, a]; // a -> c now runs left to right seen from outside
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const n = g ? Math.max(1, Math.ceil(len / 10)) : 1;
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
      const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
      const hp = ctx.heightAt(p[0], p[1]);
      const hq = ctx.heightAt(q[0], q[1]);
      b.quad([p[0], hp - 1.2, p[1]], [q[0], hq - 1.2, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, { out: [nx, 0, nz] });
      if (!g || len / n < (g.minLen ?? 3) || (g.skip && g.skip.includes(i))) continue;
      const gy0 = Math.max(hp, hq) + 0.3;
      const gy1 = Math.min(y1 - 0.3, gy0 + g.h);
      if (gy1 - gy0 > 1.2) b.windowWall(p, q, gy0, gy1, g.color ?? color, { ...g, cols: Math.max(1, Math.round(len / n / (g.bay ?? 3))), seed: (g.seed ?? 0) + i * 7 + k });
    }
  }
}

const sq = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];

function construct(ctx, detailed) {
  const b = new Builder();

  // the core: the only thing that reaches the ground (lobby glazing at plaza level, stepping with the slope)
  streetStorey(b, ctx, sq(CORE), BOX_Y0, CONCRETE, detailed ? { h: 6.5, color: CONCRETE_DARK, style: 'ribbon', bay: 3.8, rows: 1, lit: 0.8, minLen: 3, seed: 2 } : null);
  b.prism(sq(CORE), BOX_Y0, CORE_TOP - CAP, CONCRETE, { top: false });
  // cap ring on the core top that the cables hang from
  b.prism(sq(CORE + 0.8), CORE_TOP - CAP, CORE_TOP, CONCRETE_DARK, { top: ROOF, bottom: SOFFIT });
  if (detailed) {
    // board-formed ribs on the exposed core above the box
    for (const t of [-2.6, 2.6]) {
      for (const [x, z, w, d] of [[t, -CORE - 0.2, 1.0, 0.4], [t, CORE + 0.2, 1.0, 0.4], [-CORE - 0.2, t, 0.4, 1.0], [CORE + 0.2, t, 0.4, 1.0]]) {
        b.box(x, BOX_Y1 + 1.2, z, w, CORE_TOP - CAP - BOX_Y1 - 1.2, d, CONCRETE_DARK, { top: false });
      }
    }
  }
  // hung box: transfer frame (with soffit), dark glass floors, roof edge
  b.prism(sq(HALF + 0.3), BOX_Y0, BOX_Y0 + TRANSFER, CONCRETE_DARK, { top: false, bottom: SOFFIT });
  b.prism(sq(HALF), BOX_Y0 + TRANSFER, BOX_Y1, GLASS, { top: false });
  b.prism(sq(HALF + 0.3), BOX_Y1, BOX_Y1 + 1.2, CONCRETE_DARK, { top: ROOF });
  if (detailed) {
    b.windowRing(sq(HALF), BOX_Y0 + TRANSFER + 0.3, BOX_Y1 - 0.3, FRAME, { style: 'curtain', bay: 2.2, rows: 12, lit: 0.45, minLen: 3, seed: 7 });
    // corner mullion posts of the curtain wall
    for (const [x, z] of sq(HALF)) b.box(x, BOX_Y0 + TRANSFER, z, 0.7, BOX_Y1 - BOX_Y0 - TRANSFER, 0.7, FRAME, { top: false });
    // and a slimmer mullion fin down the middle of each face
    for (const [x, z, w, d] of [[0, -HALF - 0.15, 0.4, 0.3], [0, HALF + 0.15, 0.4, 0.3], [-HALF - 0.15, 0, 0.3, 0.4], [HALF + 0.15, 0, 0.3, 0.4]]) {
      b.box(x, BOX_Y0 + TRANSFER, z, w, BOX_Y1 - BOX_Y0 - TRANSFER, d, FRAME, { top: false });
    }
    // soffit lights over the plaza
    for (const [x, z] of [[-10, -10], [10, -10], [10, 10], [-10, 10]]) b.light(x, BOX_Y0 - 0.4, z, [1.0, 0.85, 0.6], 3);
  }
  // suspension cables: from the cap ring out and down to a saddle on the roof edge, then down the face
  const off = HALF + 0.45;
  const roofY = BOX_Y1 + 1.2;
  const anchor = CORE + 0.8;
  for (const t of detailed ? CABLES : [0]) {
    const ta = Math.max(-CORE + 0.7, Math.min(CORE - 0.7, t)); // anchor point along the cap ring
    for (const [ax, az, ux, uz] of [[1, 0, 0, -1], [1, 0, 0, 1], [0, 1, -1, 0], [0, 1, 1, 0]]) {
      // (ax, az): direction along the face, (ux, uz): outward normal of the face
      const top = [ax * ta + ux * anchor, CORE_TOP - CAP / 2, az * ta + uz * anchor];
      const edge = [ax * t + ux * off, roofY + 0.4, az * t + uz * off];
      const low = [edge[0], BOX_Y0, edge[2]];
      b.beam(top, edge, 0.42, 0.42, STEEL);
      b.beam(edge, low, 0.45, 0.45, STEEL);
      if (detailed) b.box(edge[0], roofY - 0.3, edge[2], 1.0, 1.1, 1.0, STEEL);
    }
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.7 });
  b.light(0, CORE_TOP + 0.6, 0, [1.0, 0.15, 0.1], detailed ? 2.2 : 4.5, { kind: 'blink', period: 2.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 550,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return boxCollider(0, 0, 2 * CORE, 2 * CORE, footY(ctx), BOX_Y0);
}

export const beacon = { x: 0, y: CORE_TOP + 8, z: 0 };
