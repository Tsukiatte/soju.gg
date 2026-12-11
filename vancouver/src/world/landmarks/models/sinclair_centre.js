// Sinclair Centre, Hastings / Granville / Cordova / Howe: four federal heritage buildings joined by a
// glass-roofed atrium lane in 1986. The 1910 Post Office (granite, Edwardian Baroque) holds the
// Hastings / Granville corner with its copper-capped clock tower (four lit clock faces); the Winch
// Building (1911) is next to it on Hastings, the Customs Examining Warehouse (1913) on the Howe /
// Cordova corner under a copper hip roof, the Federal (Kent) Building (1939) on Cordova / Granville.
// Massing traced from the generic parts it replaces (world axes, origin = block centre); the clock
// tower stands on the 8 m corner part of the data.
import { Builder, polyCollider } from '../kit.js';

export const id = 'sinclair_centre';

const GRANITE = 0xaaa69b;
const GRANITE_D = 0x8f8b80;
const TRIM = 0xc9c4b6;
const WINCH = 0xb3ad9e;
const BRICK = 0x9a7258;
const SAND = 0xc6bca2;
const COPPER = 0x5f9f86;
const COPPER_D = 0x4b8670;
const GLASS = 0x6f8c96;
const DIAL = 0xece6d2;
const DIAL_GLOW = [1.0, 0.93, 0.7];
const WARM = [1.0, 0.82, 0.5];
const ATRIUM_GLOW = [0.55, 0.5, 0.36];

// generic parts (local metres, origin -17765, -8450)
const PO = [[-40, 19.8], [-5.8, 53.8], [19.8, 28.3], [-14.4, -5.7]]; // Post Office, 25.2 m
const WINCH_P = [[-60.8, -1.2], [-40, 19.8], [-14.4, -5.7], [-35.4, -26.4]]; // Winch Building, 28.1 m
const CUSTOMS = [[-8.2, -53.7], [-30.7, -31.1], [-3.9, -4.6], [18.6, -27.1]]; // walls to 27 m
const CUSTOMS_TOP = [[-8.4, -49.9], [-27.3, -31.2], [-4, -8.2], [15.3, -27]]; // 27-30 m, hip roof to 36 m
const FEDERAL = [[24.2, -25.7], [11.8, -13.6], [24.9, -0.4], [12.7, 11.6], [21.3, 20.4], [19.9, 21.8], [23.5, 25.4], [49.2, 0.1]];
const FED_INNER = [[11.8, -13.6], [10.7, -12.6], [17.6, -5.6], [17.8, 3.5], [11.1, 10], [12.7, 11.6], [24.9, -0.4]];
const FED_PH = [[[18.6, -20.3], [11.8, -13.6], [31.7, 6.3], [38.6, -0.4]], [[12.7, 11.6], [19.4, 18.4], [38.6, -0.4], [31.9, -7.2]]];
const LANE = [[13.9, -15.7], [10.6, -19.1], [-3.9, -4.6], [-25.7, -26.1], [-30.4, -21.4], [16.6, 25.1], [21.3, 20.4], [-0.6, -1.4]];
const COURT = [[17.6, -5.6], [10.7, -12.6], [-0.6, -1.4], [11.1, 10], [17.8, 3.5]];
const BLOCK = [[-60.8, -1.2], [-5.8, 53.8], [49.2, 0.1], [-8.2, -53.7]];
const TOWER = { x: -5.6, z: 48.05, s: 8.6 };
const T_SHAFT = 33.0; // the clock stage stands a full storey clear of the Post Office mansard (25.6 m)
const T_CORN = 34.2;
const DIAL_Y = 29.6;
const DIAL_R = 2.3;
const UPPER = 6.2; // first upper-floor window row; the ground floor glazing steps with the street

/** frame along a rectangle edge: local x from p0 to p1, centred at c */
function frame(b, c, p0, p1, fn) {
  const a = Math.atan2(-(p1[1] - p0[1]), p1[0] - p0[0]);
  b.save().translate(c[0], 0, c[1]).rotateY(a);
  fn();
  b.restore();
}
const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);

function footY(ctx) {
  let m = 0;
  for (const p of BLOCK) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function block(b, ctx, poly, y0, y1, color, trim, detailed, seed, rows) {
  if (!detailed) {
    b.prism(poly, y0, y1, color, { top: shadeTop(color) });
    return;
  }
  b.prism(poly, y0, y1 - 1.3, color, { top: false });
  b.prism(poly, y1 - 1.3, y1, trim, { top: shadeTop(color) });
  const yb = y1 - 2.4;
  b.windowRing(poly, UPPER, yb, color, { style: 'punched', bay: 3.0, rows: rows ?? Math.max(2, Math.round((yb - UPPER) / 3.8)), lit: 0.35, minLen: 4, seed });
  streetWindows(b, ctx, poly, UPPER - 1.0, GRANITE_D, { style: 'ribbon', bay: 3.4, lit: 0.8, minLen: 4, seed: seed + 50, night: WARM, base: GRANITE_D, foot: y0 });
}

/**
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `run` metres; each run's sill sits `sill` above the highest ground under it and its head stays at
 * `head` (at least `minH` of glass), so no shopfront sinks into an uphill pavement. With `o.base`
 * (a colour) and `o.foot`, a stone base course 0.12 m proud of the wall runs from the footing up to
 * just under each run's sill and steps with it.
 */
function streetWindows(b, ctx, poly, head, color, o = {}) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 3)) continue;
    const runs = Math.max(1, Math.round(len / (o.run ?? 8)));
    const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    for (let r = 0; r < runs; r++) {
      let g = -Infinity;
      for (const t of [0, 0.5, 1]) {
        const m = at((r + t) / runs);
        g = Math.max(g, ctx.heightAt(m[0], m[1]));
      }
      const y0 = g + (o.sill ?? 0.4);
      const y1 = Math.max(head, y0 + (o.minH ?? 2.2));
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3.2)));
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      b.windowWall(A, C, y0, y1, color, { ...o, cols, rows: y1 - y0 > 6 ? 2 : 1, seed: (o.seed ?? 0) + i * 7 + r });
      if (o.base != null) {
        const ux = (q[0] - p[0]) / len;
        const uz = (q[1] - p[1]) / len;
        const off = 0.12;
        const Ao = [A[0] - uz * off, A[1] + ux * off]; // outward normal of windowWall(A, C) is (-uz, ux)
        const Co = [C[0] - uz * off, C[1] + ux * off];
        const yb = y0 - 0.12;
        const f = o.foot;
        b.quad([Ao[0], f, Ao[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [-uz, 0, ux] });
        b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
        b.quad([A[0], f, A[1]], [Ao[0], f, Ao[1]], [Ao[0], yb, Ao[1]], [A[0], yb, A[1]], o.base, { out: [-ux, 0, -uz] });
        b.quad([C[0], f, C[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [C[0], yb, C[1]], o.base, { out: [ux, 0, uz] });
      }
    }
  }
}
const shadeTop = (c) => (c === BRICK ? 0x7d6a5c : GRANITE_D);

function clockTower(b, foot, detailed) {
  const { x, z, s } = TOWER;
  b.save().translate(x, 0, z).rotateY(Math.PI / 4);
  b.box(0, foot, 0, s, T_SHAFT - foot, s, GRANITE, { top: false });
  b.box(0, 26.0, 0, s + 0.4, 0.8, s + 0.4, TRIM); // belt course under the clock stage
  b.box(0, T_SHAFT, 0, s + 0.6, T_CORN - T_SHAFT, s + 0.6, TRIM, { top: GRANITE_D });
  // copper bell cap (four-sided ogee) and lantern
  const k = Math.SQRT2;
  b.save().rotateY(Math.PI / 4);
  b.lathe([[4.1 * k, 0], [3.7 * k, 1.6], [2.6 * k, 3.4], [1.5 * k, 4.6], [1.1 * k, 5.4]], 0, T_CORN, 0, COPPER, { n: 4, smooth: false });
  b.restore();
  b.cylinder(0, T_CORN + 5.2, 0, 1.2, 1.0, 2.1, COPPER_D, { n: 6 });
  b.cylinder(0, T_CORN + 7.3, 0, 1.25, 0, 1.6, COPPER, { n: 6 });
  if (detailed) b.cylinder(0, T_CORN + 8.9, 0, 0.12, 0.05, 1.8, COPPER_D, { n: 4 });
  // four clock faces
  for (let i = 0; i < 4 && !detailed; i++) {
    b.save().rotateY((i * Math.PI) / 2);
    b.box(0, DIAL_Y - DIAL_R, s / 2 + 0.05, DIAL_R * 1.8, DIAL_R * 2, 0.2, DIAL, { emissive: DIAL_GLOW, top: false });
    b.restore();
  }
  for (let i = 0; i < 4 && detailed; i++) {
    b.save().rotateY((i * Math.PI) / 2).translate(0, DIAL_Y, s / 2 + 0.02).rotateX(Math.PI / 2);
    b.cylinder(0, 0, 0, DIAL_R + 0.35, DIAL_R + 0.35, 0.22, TRIM, { n: 12, smooth: false });
    b.cylinder(0, 0.22, 0, DIAL_R, DIAL_R, 0.12, DIAL, { n: 12, smooth: false, emissive: DIAL_GLOW });
    b.box(0, 0.34, -0.6, 0.2, 0.08, 1.4, 0x2a2620); // hands
    b.box(0.55, 0.34, 0, 1.1, 0.08, 0.18, 0x2a2620);
    b.restore();
  }
  if (detailed) {
    // arched corner entrance and stone quoins
    b.box(0, foot, s / 2 + 0.05, 3.2, 6.2 - foot, 0.12, 0x3a3226, { emissive: WARM, top: false });
    b.windowWall([-s / 2 + 0.6, s / 2], [s / 2 - 0.6, s / 2], 8, 22, GRANITE, { cols: 2, rows: 4, lit: 0.3, seed: 41 });
    b.windowWall([s / 2, s / 2 - 0.6], [s / 2, -s / 2 + 0.6], 8, 22, GRANITE, { cols: 2, rows: 4, lit: 0.3, seed: 42 });
  }
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  block(b, ctx, PO, foot, 23.7, GRANITE, TRIM, detailed, 1, 4);
  block(b, ctx, WINCH_P, foot, 28.1, WINCH, TRIM, detailed, 5, 5);
  block(b, ctx, CUSTOMS, foot, 27, BRICK, SAND, detailed, 9, 5);
  b.prism(CUSTOMS_TOP, 27, 30, SAND, { top: false });
  block(b, ctx, FEDERAL, foot, 36, SAND, TRIM, detailed, 13, 7);
  b.prism(FED_INNER, foot, 30, SAND, { top: GRANITE_D });
  if (detailed) {
    b.prism(FED_PH[0], 36, 40, SAND, { top: GRANITE_D });
    b.prism(FED_PH[1], 36, 39.6, SAND, { top: GRANITE_D });
  }
  // atrium lane and court: low walls (hidden between the buildings, open at the street ends)
  b.prism(LANE, foot, 17.2, GLASS, { top: false, emissive: detailed ? ATRIUM_GLOW : undefined });
  clockTower(b, foot, detailed);
  b.bakeAO({ ground: foot, height: 10, base: 0.78 });

  b.ao = false;
  // Post Office copper mansard and the Customs hip roof
  b.prism(PO, 23.85, 25.6, COPPER, { taper: 0.9, top: COPPER_D });
  frame(b, mid(CUSTOMS_TOP[0], CUSTOMS_TOP[2]), CUSTOMS_TOP[1], CUSTOMS_TOP[2], () => {
    b.hip(0, 30, 0, dist(CUSTOMS_TOP[1], CUSTOMS_TOP[2]), 6, dist(CUSTOMS_TOP[0], CUSTOMS_TOP[1]), COPPER);
  });
  // glass roofs over the lane (main run Howe -> Granville, branch to Cordova) and the court
  const lane = (p0, p1, w) => frame(b, mid(p0, p1), p0, p1, () => {
    b.gable(0, 17.2, 0, dist(p0, p1), 3.2, w, GLASS, { end: 0x8fa6ad, emissive: detailed ? ATRIUM_GLOW : undefined });
  });
  lane(mid(LANE[3], LANE[4]), mid(LANE[5], LANE[6]), 6.6);
  lane([-4.0, -1.2], mid(LANE[0], LANE[1]), 4.6);
  frame(b, [9.2, -0.8], COURT[2], COURT[3], () => b.hip(0, 17.25, 0, 16.4, 4.1, 16.4, GLASS, { ridge: 0 }));
  if (detailed) {
    b.light(TOWER.x, T_CORN + 1, TOWER.z, [0.75, 0.95, 0.8], 5);
    for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1]]) b.light(TOWER.x + dx * 4.4, 25.4, TOWER.z + dz * 4.4, [1.0, 0.93, 0.75], 4); // floods on the clock stage
    b.light(TOWER.x + 3.4, 3, TOWER.z + 3.4, WARM, 5);
    for (const p of [[-14, 30], [6, 40], [30, 10], [-40, 4]]) b.light(p[0], 9, p[1], [1.0, 0.85, 0.6], 3);
  }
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
  return polyCollider(BLOCK, footY(ctx), 6);
}

export const beacon = { x: TOWER.x, y: 49, z: TOWER.z };
