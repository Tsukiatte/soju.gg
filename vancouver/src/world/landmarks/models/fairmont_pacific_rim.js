// Fairmont Pacific Rim, 1038 Canada Place (2010): a 48-storey glass tower on the Coal Harbour
// waterfront, hotel below and residences above. The hotel floors are wrapped by white horizontal
// bands (the real ones carry an artwork's lettering; here they are plain white), the tower top steps
// in to a slimmer residential crown, and a low glass podium sits along Canada Place Way.
// Plans and heights from the generic parts it replaces (two tower parts at 128 and 140 m, two 15 m
// podium parts); world axes, origin at the tower.
import { Builder, polyCollider } from '../kit.js';

export const id = 'fairmont_pacific_rim';

const GLASS = 0x7fa6b4;
const GLASS_D = 0x5d8796;
const MULLION = 0xa3c0ca;
const BAND = 0xf3f3ee;
const PODIUM = 0xd8d6cf;
const ROOF = 0x9a9b98;
const LOBBY = [0.95, 0.8, 0.55];

// local metres, origin -17958, -8682
const LOW = [[25.9, -14], [8.5, -20.4], [2.6, -19.1], [-14.1, -5.1], [-24.8, 5.4], [-18.1, 15.3], [11.3, 27]]; // to 128 m
const TOP = [[19.5, -16.0], [8.5, -19.8], [2.8, -18.5], [-13.9, -4.4], [-23.9, 5.4], [-14.6, 14.0], [5.1, 20.5]]; // to 140 m
const POD_W = [[0.8, -23.3], [-31.5, -35.6], [-34.4, -28.2], [-38.4, -29.6], [-45.9, -8.7], [-22.1, -0.7]];
const POD_E = [[11.3, 27], [43.9, -7.5], [25.9, -14]];
const H_LOW = 128;
const H_TOP = 140;
const POD_H = 15;
const BANDS = [40, 51, 62, 73, 84]; // white bands round the hotel floors

/** polygon pushed out by d (mitred), any winding */
function offset(poly, d) {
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
    const k = (a[0] * m[0] + a[1] * m[1]) || 1;
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of LOW.concat(POD_W)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // tower: full plan to 128 m, slimmer residential top to 140 m
  b.prism(LOW, foot, H_LOW, GLASS, { top: ROOF });
  b.prism(TOP, H_LOW, H_TOP, GLASS_D, { top: ROOF });
  const out = offset(LOW, 0.3);
  for (const y of BANDS) b.prism(out, y, y + 1.5, BAND, { top: BAND, bottom: BAND });
  // crown: a glass screen round the roof with the mechanical box behind it
  b.prism(offset(TOP, 0.1), H_TOP, H_TOP + 3.5, GLASS_D, { top: GLASS, holes: [offset(TOP, -0.6)] });
  b.box(-2, H_TOP, 0, 12, 3, 10, ROOF, { top: ROOF, rotY: -0.7 });
  // podium
  b.prism(POD_W, foot, POD_H, PODIUM, { top: ROOF });
  b.prism(POD_E, foot, POD_H, PODIUM, { top: ROOF });
  if (detailed) {
    // slim white fins on the tower corners, full height
    for (const p of offset(LOW, 0.15)) b.box(p[0], POD_H, p[1], 0.7, H_LOW - POD_H + 0.6, 0.7, BAND);
    // drop-off canopy on the Canada Place side of the podium
    b.box(-15, 5.6, -31.4, 14, 0.5, 4.6, BAND, { bottom: PODIUM, rotY: -0.36 });
    b.windowRing(LOW, 16, BANDS[0] - 0.3, MULLION, { style: 'curtain', bay: 3.0, rows: 7, lit: 0.5, seed: 1 });
    for (let i = 0; i < BANDS.length - 1; i++) {
      b.windowRing(LOW, BANDS[i] + 1.8, BANDS[i + 1] - 0.3, MULLION, { style: 'curtain', bay: 3.0, rows: 2, lit: 0.55, seed: 3 + i });
    }
    b.windowRing(LOW, BANDS[BANDS.length - 1] + 1.8, H_LOW - 0.8, MULLION, { style: 'curtain', bay: 3.0, rows: 13, lit: 0.4, seed: 11 });
    b.windowRing(TOP, H_LOW + 0.4, H_TOP - 0.6, MULLION, { style: 'curtain', bay: 3.0, rows: 3, lit: 0.4, seed: 17 });
    for (const [poly, s] of [[POD_W, 21], [POD_E, 23]]) {
      b.windowRing(poly, 0.6, 5.6, PODIUM, { style: 'ribbon', bay: 4, rows: 1, lit: 0.85, seed: s, night: LOBBY });
      b.windowRing(poly, 7.0, POD_H - 1.0, PODIUM, { style: 'ribbon', bay: 3.2, rows: 2, lit: 0.5, seed: s + 1 });
    }
  }
  b.bakeAO({ ground: foot, height: 12, base: 0.8 });
  b.ao = false;
  if (detailed) {
    for (const p of TOP) b.light(p[0], H_TOP + 3.6, p[1], [0.85, 0.92, 1.0], 3);
    b.light(-30, 4, -6, LOBBY, 6);
  }
  b.light(0, H_TOP + 4.5, 0, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.4 });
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
  return [...polyCollider(LOW, y, 6), ...polyCollider(POD_W, y, 6), ...polyCollider(POD_E, y, 6)];
}

export const beacon = { x: 0, y: 150, z: 0 };
