// Rogers Tower (built 2004 as Shaw Tower), 1067 W Cordova: a 41-storey sea-green glass tower on the
// Coal Harbour edge, offices below and homes above, its tall shaft rounded at the south end and
// pointed at the north end, where a vertical light strip runs up the face and glows at night.
// Stepped massing from the generic parts it replaces: shaft to 142 m with the crown to 149 m, a
// 109.5 m wing on the east and a 95 m step on the south-west; the low podium parts on the west stay
// generic. World axes, origin at the shaft.
import { Builder, polyCollider } from '../kit.js';

export const id = 'rogers_tower';

const GLASS = 0x5f9e95;
const GLASS_D = 0x4a847c;
const GLASS_L = 0x76b0a6;
const MULLION = 0x8cc2b8;
const ROOF = 0x8f9593;
const STRIP = 0xe8f4ff;
const STRIP_GLOW = [0.75, 0.95, 1.0];

// local metres, origin -18060, -8720
const SHAFT = [[-19.2, 3.9], [-8.9, 14.2], [-10.2, 17.7], [-0.3, 21.4], [1.3, 17.4], [15.8, 17.1], [17.2, -21.2], [11.3, -21.2], [6.4, -25.6],
  [-17.9, 0.3], [-16.9, 1.4]];
const CROWN = [[10.4, -19.6], [5.5, -14.9], [3.8, -16.9], [-15.1, 2.4], [-13.3, 4.1], [-14.2, 5.2], [-8.2, 11.5], [1.7, 15.3], [10.5, 15.1],
  [10.5, 12.6], [12.6, 12.6], [12.9, -13], [10.6, -13]];
const WING_E = [[1.3, 17.4], [-1.2, 23.8], [18.9, 31.5], [33.4, -4.4], [17.1, -10.8], [15.8, 17.1]];
const STEP_SW = [[2.4, -21], [-3.2, -25.7], [-23.2, -4.8], [-17.9, 0.3]];
const H_SHAFT = 142;
const H_CROWN = 149;
const H_WING = 109.5;
const H_STEP = 95.2;

/** polygon pushed out by d (mitred, clamped at sharp corners), any winding */
function grow(poly, d) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const s = a2 > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (p, q) => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i - 1 + n) % n], p);
    const b = nrm(p, poly[(i + 1) % n]);
    const m = [a[0] + b[0], a[1] + b[1]];
    const k = Math.max(0.35, a[0] * m[0] + a[1] * m[1]);
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of SHAFT.concat(WING_E, STEP_SW)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(SHAFT, foot, H_SHAFT, GLASS, { top: ROOF });
  b.prism(WING_E, foot, H_WING, GLASS_D, { top: ROOF });
  b.prism(STEP_SW, foot, H_STEP, GLASS_D, { top: ROOF });
  // crown: the rounded top storeys in lighter glass, a mechanical box and a parapet cap
  b.prism(CROWN, H_SHAFT, H_CROWN - 0.8, GLASS_L, { top: false });
  b.prism(CROWN, H_CROWN - 0.8, H_CROWN, MULLION, { top: ROOF });
  b.box(2, H_CROWN, -1, 8, 2.6, 14, ROOF, { rotY: 0.8 });
  // light strip up the north face
  b.box(14.25, 12, -21.45, 1.4, H_SHAFT - 12 + 0.6, 0.7, STRIP, { emissive: STRIP_GLOW });
  if (detailed) {
    // pale spandrel bands every four floors on the shaft and the wings
    for (let y = 16; y < H_SHAFT - 6; y += 14) {
      b.prism(grow(SHAFT, 0.22), y, y + 0.7, MULLION, { top: MULLION, bottom: GLASS_D });
      if (y < H_WING - 4) b.prism(grow(WING_E, 0.22), y + 7, y + 7.7, MULLION, { top: MULLION, bottom: GLASS_D });
    }
    b.windowRing(SHAFT, 4.5, H_SHAFT - 0.8, MULLION, { style: 'curtain', bay: 3.0, rows: 40, lit: 0.45, minLen: 2.5, seed: 2 });
    b.windowRing(WING_E, 4.5, H_WING - 0.8, MULLION, { style: 'curtain', bay: 3.0, rows: 30, lit: 0.4, minLen: 3, seed: 21 });
    b.windowRing(STEP_SW, 4.5, H_STEP - 0.8, MULLION, { style: 'curtain', bay: 3.0, rows: 26, lit: 0.4, minLen: 3, seed: 31 });
    b.windowRing(CROWN, H_SHAFT + 0.3, H_CROWN - 1.1, MULLION, { style: 'curtain', bay: 3.0, rows: 2, lit: 0.5, minLen: 2.5, seed: 41 });
    // street-level lobby glow
    b.windowRing(SHAFT, 0.4, 4.2, GLASS_D, { style: 'ribbon', bay: 4, rows: 1, lit: 0.85, minLen: 3, seed: 51, night: [0.95, 0.85, 0.65] });
  }
  b.bakeAO({ ground: foot, height: 12, base: 0.8 });
  b.ao = false;
  if (detailed) {
    for (let y = 30; y < H_SHAFT; y += 28) b.light(14.25, y, -22.3, STRIP_GLOW, 4);
  }
  b.light(2, H_CROWN + 3, -1, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.3 });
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
  const y = footY(ctx);
  return [...polyCollider(SHAFT, y, 6), ...polyCollider(WING_E, y, 6), ...polyCollider(STEP_SW, y, 6)];
}

export const beacon = { x: 2, y: 156, z: -1 };
