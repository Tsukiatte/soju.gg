// Vancouver Public Library, Central Branch / Library Square (1995, Moshe Safdie). "replace": true
// (about 2,300 triangles, far LOD about 400).
// The rectangular library box (roof garden on top) wrapped by the free-standing, Colosseum-like
// elliptical wall: four tiers of arcades in reddish-tan precast, open at the north-east end where
// the wall peels away beside the 21-storey federal office tower in the same material.
//
// Measured from work/landmark_ref/vancouver_public_library.{png,json} (world axes, +x east, +z
// south): BOX = Overture part tag 34/38 (LiDAR 36-38 m); TOWER = parts tag 86/80/70 (LiDAR 75-85 m);
// the elliptical wall is fitted to the curved parts tagged 30/40 (LiDAR 30-33 m): in the box's own
// axes (u along bearing 45 deg, v along 135 deg) the wall runs at v = -23 on the north-west side,
// reaches u = -42..-47 at the south-west end and v = 36..41 on the south-east side, where it has
// drifted outwards (the "peel"). OUTLINE = the removed Overture building (whole complex).
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'vancouver_public_library';

const TAN = 0xa58268; // reddish-tan precast
const TAN_LIGHT = 0xc2a185;
const GLASS = 0x5b7280;
const ROOF = 0x8a8580;
const GARDEN = 0x6d8a55;
const PAVING = 0xb7b0a6;
const LAMP = [1.0, 0.86, 0.62];

const OUTLINE = [[-19.9, -39.6], [-29.3, -33.5], [-37.6, -26], [-44.2, -17.2], [-49.4, -7.1], [-51.5, -1.6], [-47.4, -0.2],
  [-48.9, 4], [-53, 2.9], [-53.3, 9.2], [-52.1, 15.8], [-50.1, 21.5], [-46.8, 26.7], [-42.6, 30.9], [-37.4, 34.4],
  [-31.8, 36.5], [-25.5, 37.3], [-19.8, 37.5], [-18.4, 43.1], [-24.3, 44.6], [-30.9, 45.1], [-38.3, 45.3], [-45.6, 44.5],
  [-52.4, 43.2], [-58.3, 41.5], [-59.4, 45.1], [-54, 46.9], [-54.5, 50.7], [-48.7, 51.6], [-49.3, 54], [-43.9, 54.7],
  [-44, 59.7], [-38.4, 60.1], [-38.3, 65.8], [-25.4, 64.9], [-18.6, 64.6], [-18.6, 61.6], [-13.5, 61.1], [-14.2, 57.1],
  [-8.1, 55.6], [-8.6, 52.6], [-3.2, 50.4], [-4.6, 46.5], [0.6, 44.5], [5.9, 41.5], [3.8, 38], [10.9, 33], [19.1, 26.4],
  [26.6, 17.9], [32.9, 8.1], [36.2, 0.8], [37.9, -4.2], [38.5, -5.7], [39.4, -4.8], [45.6, 1.7], [49.7, -2.3],
  [58.6, -11.2], [65.5, -18], [67.6, -20.1], [76.2, -28.7], [67.9, -36.8], [56.5, -48], [54.6, -49.8], [45.6, -58.6],
  [38.9, -52.3], [34.3, -50.7], [36.6, -40.5], [37, -36.2], [37.8, -28.5], [37.1, -18.6], [35.9, -11.1], [30.1, -13.2],
  [29.8, -18.5], [28.8, -24.5], [26.6, -30], [23.2, -35.1], [18.8, -39.5], [13.6, -42.8], [8, -44.7], [2, -45.4],
  [-4.4, -45.2], [-3.8, -41.3], [-8.2, -40.2], [-9.7, -43.9], [-14.9, -41.9]];
const BOX = [[-17.5, 32.8], [25.9, -10.5], [0.1, -35.5], [-5.3, -40.9], [-48.1, 1.7], [-42.7, 7.6], [-20.8, 29.5]];
const TOWER = [
  { top: 84, poly: [[56.5, -48], [42.5, -33.7], [47.7, -28.3], [42.2, -22.8], [56, -8.6], [65.5, -18], [61.3, -21.8], [61.2, -34.7], [65.5, -39.1]] },
  { top: 80, poly: [[34, -5.3], [39.4, -4.8], [48.1, -13.6], [53.3, -8.5], [54.7, -10], [42.2, -22.8], [47.7, -28.3], [42.5, -33.7], [55.7, -47.2], [53.8, -49], [47.9, -43.2], [40.7, -36.4], [37, -36.2], [37.8, -28.5], [37.1, -18.6], [35.9, -11.1]] },
  { top: 72, poly: [[47.9, -43.2], [38.9, -52.3], [34.3, -50.7], [36.6, -40.5], [37, -36.2], [40.7, -36.4]] },
];
const BOX_TOP = 37.5;
const WALL = { cu: 0, cv: 6, a: 43, b: 29, p: 2.6, t: 3.2, h: 31, tiers: 4, from: -40, to: -322, peel: 0.18, segs: 40 };
const C0 = [-10.35, -3.1]; // centre of the library box
const U = [Math.SQRT1_2, -Math.SQRT1_2]; // bearing 45 deg
const V = [Math.SQRT1_2, Math.SQRT1_2]; // bearing 135 deg

const toXZ = (u, v) => [C0[0] + u * U[0] + v * V[0], C0[1] + u * U[1] + v * V[1]];

/** centreline of the elliptical wall [[x, 0, z], ...]: a superellipse that drifts outwards as it goes round */
function wallLine(segs) {
  const w = WALL;
  const out = [];
  const pw = (c) => Math.sign(c) * Math.pow(Math.abs(c), 2 / w.p);
  for (let i = 0; i <= segs; i++) {
    const k = i / segs;
    const th = ((w.from + (w.to - w.from) * k) * Math.PI) / 180;
    const s = 1 + w.peel * k;
    const p = toXZ(w.cu + w.a * s * pw(Math.cos(th)), w.cv + w.b * s * pw(Math.sin(th)));
    out.push([p[0], 0, p[1]]);
  }
  return out;
}

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

/** highest terrain (relative to the origin) along a wall face pa -> pc and 1 m in front of it (outward n) */
function faceGround(ctx, pa, pc, n) {
  let h = -Infinity;
  for (let t = 0; t <= 4; t++) {
    const x = pa[0] + ((pc[0] - pa[0]) * t) / 4;
    const z = pa[1] + ((pc[1] - pa[1]) * t) / 4;
    for (const o of [0, 1]) h = Math.max(h, ctx.heightAt(x + n[0] * o, z + n[1] * o));
  }
  return h;
}

const ARC_Y0 = 0.6; // arcade openings: bottom and top of the four-tier grid
const ARC_Y1 = WALL.h - 0.9;

function colosseum(b, ctx, foot, detailed) {
  const w = WALL;
  const line = wallLine(detailed ? w.segs : 16);
  const ht = w.t / 2;
  // the wall itself, then a projecting cornice at each tier
  b.strip(line, -ht, ht, foot, w.h, TAN, { faces: 'tlr', caps: true, top: TAN_LIGHT });
  if (!detailed) return;
  const tierH = w.h / w.tiers;
  for (let k = 1; k <= w.tiers; k++) {
    const y = k * tierH;
    b.strip(line, -ht - 0.35, ht + 0.35, y - 0.7, y, TAN_LIGHT, { faces: 'tblr' });
  }
  // arcades: shader openings on both faces of every segment, one row per tier
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const c = line[i + 1];
    const dx = c[0] - a[0];
    const dz = c[2] - a[2];
    const len = Math.hypot(dx, dz);
    const rx = -dz / len; // right of the direction of travel
    const rz = dx / len;
    const cols = Math.max(1, Math.round(len / 4.2));
    for (const side of [1, -1]) {
      const o = side * ht;
      const pa = [a[0] + rx * o, a[2] + rz * o];
      const pc = [c[0] + rx * o, c[2] + rz * o];
      // seen from outside the face: left end first
      const [l, r] = side > 0 ? [pa, pc] : [pc, pa];
      const wo = { style: 'punched', cols, rows: w.tiers, lit: side > 0 ? 0.25 : 0.6, seed: i * 2 + (side > 0 ? 0 : 1) };
      const hg = faceGround(ctx, pa, pc, [rx * side, rz * side]);
      if (hg + 0.4 <= ARC_Y0) {
        b.windowWall(l, r, ARC_Y0, ARC_Y1, TAN, wo);
      } else {
        // the ground rises along this face: the ground-tier openings start 0.4 m above it, the upper three
        // tiers keep the grid of their neighbours
        const yT = ARC_Y0 + (ARC_Y1 - ARC_Y0) / w.tiers;
        if (yT - (hg + 0.4) >= 1.5) b.windowWall(l, r, hg + 0.4, yT, TAN, { ...wo, rows: 1 });
        b.windowWall(l, r, yT, ARC_Y1, TAN, { ...wo, rows: w.tiers - 1 });
      }
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // plaza paving and steps over the whole site, then the library box with its roof garden
  b.prism(OUTLINE, foot, 0.35, PAVING);
  b.prism(BOX, 0.35, BOX_TOP, TAN, { top: GARDEN });
  if (detailed) {
    b.windowRing(BOX, 1.2, BOX_TOP - 2, GLASS, { style: 'ribbon', bay: 3.6, rows: 7, lit: 0.6, minLen: 5, seed: 4 });
    b.prism(BOX.map((p) => [p[0] + (C0[0] - p[0]) * 0.04, p[1] + (C0[1] - p[1]) * 0.04]), BOX_TOP, BOX_TOP + 1.2, TAN_LIGHT, { top: false, holes: [BOX.map((p) => [p[0] + (C0[0] - p[0]) * 0.1, p[1] + (C0[1] - p[1]) * 0.1])] });
  }
  for (const [i, t] of TOWER.entries()) {
    b.prism(t.poly, 0.35, t.top, TAN, { top: ROOF });
    if (detailed) b.windowRing(t.poly, 2, t.top - 2.5, TAN, { style: 'punched', bay: 2.6, rows: Math.round((t.top - 4.5) / 3.8), lit: 0.35, minLen: 4, seed: 20 + i });
  }
  colosseum(b, ctx, foot, detailed);
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });
  b.ao = false;
  // plaza lamps along the open end and the tower's aircraft light
  for (const k of [0.1, 0.35, 0.6, 0.85]) {
    const p = toXZ(38 + 10 * k, -20 + 45 * k);
    b.box(p[0], 0.35, p[1], 0.25, 4.5, 0.25, shade(ROOF, 0.6));
    b.light(p[0], 5, p[1], LAMP, 3);
  }
  b.light(57, 86, -30, [1.0, 0.12, 0.08], detailed ? 3 : 6, { kind: 'blink', period: 2.3 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 800,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  // the arcade openings follow the ground along the wall: rebuild when the terrain there changes
  let h = 0;
  for (const p of wallLine(16)) h += ctx.heightAt(p[0], p[2]);
  return String(Math.round(footY(ctx))) + ':' + Math.round(h * 2);
}

export function colliders(ctx) {
  const foot = footY(ctx);
  const out = [...polyCollider(BOX, foot, BOX_TOP), ...TOWER.flatMap((t) => polyCollider(t.poly, foot, t.top))];
  const line = wallLine(WALL.segs);
  for (const side of [1, -1]) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const c = line[i + 1];
      const len = Math.hypot(c[0] - a[0], c[2] - a[2]);
      const rx = (-(c[2] - a[2]) / len) * side * WALL.t * 0.5;
      const rz = ((c[0] - a[0]) / len) * side * WALL.t * 0.5;
      out.push({ x1: a[0] + rx, z1: a[2] + rz, x2: c[0] + rx, z2: c[2] + rz, y0: foot, y1: WALL.h });
    }
  }
  return out;
}

export const beacon = { x: -6, y: 50, z: 2 };
