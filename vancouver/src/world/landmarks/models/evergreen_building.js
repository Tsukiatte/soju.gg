// Evergreen Building (1980, Arthur Erickson), 1285 W Pender St: a 10-storey trapezoid office block
// whose harbour-facing (north) side steps back floor by floor in zigzag (sawtooth) terraces, every
// terrace edged with planters whose greenery spills over the edge. Concrete bands and dark glass
// ribbons. About 860 triangles near, ~130 far.
// Massing: the generic parts it replaces, one per floor (group 57, tower:towers:16:236 .. 16:245, from
// the Overture building parts "Evergreen Building"): the full trapezoid on Pender St, then floors that
// alternate between a sawtooth edge and the straight line through its notches, each one stepping
// back towards Pender; a small plant room on the roof. The part heights (3.2 m per floor up to 25.6 m,
// then 35.4 / 39.2 / 44.1 m) are evened out to 4.4 m floors under the same 35.4 / 39.2 / 44.1 m tops.
// Frame: world axes (+x east, +z south; Pender St is on the south side, Coal Harbour to the north).
import { Builder, polyCollider } from '../kit.js';

export const id = 'evergreen_building';

const CONCRETE = 0xc9c2b4;
const CONCRETE_DARK = 0xa9a294;
const PAVING = 0x9b978c;
const PLANTER = 0xb1a998;
const GREEN = 0x4d7437;
const GREEN_DARK = 0x3d5f2c;
const ROOF = 0x87857f;
const WARM = [1.0, 0.82, 0.55];

// [top height, outline] per floor, local metres from the landmark point
const LEVELS = [
  [4.4, [[28.8, -7.5], [0.8, -19.8], [-32.2, -7.4], [-29, 4.2], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7]]],
  [8.9, [[-36, 1.1], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7], [28.8, -7.5], [14, -14.1], [13.1, -12.3], [-1.8, -18.5], [-4.9, -11.7], [-11.8, -14.9], [-15, -8.1], [-21.8, -11.1], [-25.1, -4.3], [-32.2, -7.4]]],
  [13.3, [[28.8, -7.5], [14, -14.1], [13.1, -12.3], [5.2, -15.6], [-25.2, -4.4], [-29, 4.2], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7]]],
  [17.7, [[-29, 4.2], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7], [28.8, -7.5], [21, -11], [20.1, -9.1], [5.2, -15.6], [2, -8.8], [-4.9, -12.1], [-8.1, -5.1], [-15, -8.1], [-18, -1.2], [-25.2, -4.4]]],
  [22.1, [[28.8, -7.5], [21, -11], [20.1, -9.1], [12.3, -12.6], [-18.2, -1.1], [-21.8, 7.4], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7]]],
  [26.6, [[-21.8, 7.4], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7], [28.1, -5.6], [12.3, -12.6], [9.2, -5.8], [2, -8.8], [-1.1, -2.1], [-8, -4.9], [-11.1, 1.9], [-18.2, -1.1]]],
  [31.0, [[28.1, -5.6], [18.8, -9.6], [-11.5, 2], [-15.2, 10.4], [14.9, 23.7], [17.7, 17.5], [18.2, 17.7]]],
  [35.4, [[-15.2, 10.4], [14.9, 23.7], [28.1, -5.6], [19.2, -9.6], [15.8, -2.8], [8.9, -5.7], [5.9, 1.1], [-1.2, -1.9], [-4.2, 5.1], [-11.5, 2]]],
  [39.2, [[28.1, -5.6], [26.3, -6.4], [-4.2, 5.4], [-7.8, 13.6], [7.8, 20.6], [16.7, 17.1], [17.7, 17.5]]],
];
const PLANT_ROOM = [[15, 1.5], [11.4, 9.6], [17.3, 12.2], [15.3, 16.5], [18.2, 17.7], [25.5, 1], [22.7, -0.3], [20.8, 4]];
const PLANT_TOP = 44.1;
const BASE = LEVELS[0][1];

function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

function inside(p, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

function footY(ctx) {
  let m = 0;
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** planter boxes along the edges of `poly` (roof at y) that the floor above (`above`) leaves open,
 * with a sheet of greenery hanging over the edge below each one */
function planters(b, poly, above, y) {
  const s = Math.sign(area(poly));
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 2.2) continue;
    const tx = (q[0] - p[0]) / len;
    const tz = (q[1] - p[1]) / len;
    // outward normal (independent of winding)
    const ox = tz * s;
    const oz = -tx * s;
    const mid = [(p[0] + q[0]) / 2 - ox * 1.3, (p[1] + q[1]) / 2 - oz * 1.3];
    if (above && inside(mid, above)) continue;
    const e0 = 0.5;
    const e1 = len - 0.5;
    const at = (t, o) => [p[0] + tx * t + ox * o, p[1] + tz * t + oz * o];
    b.prism([at(e0, -0.25), at(e1, -0.25), at(e1, -1.25), at(e0, -1.25)], y, y + 0.85, PLANTER, { top: GREEN_DARK });
    const a0 = at(e0 + 0.2, 0.22);
    const a1 = at(e1 - 0.2, 0.22);
    const drop = len > 5 ? 2.0 : 1.4;
    b.quad([a0[0], y - drop, a0[1]], [a1[0], y - drop, a1[1]], [a1[0], y + 0.6, a1[1]], [a0[0], y + 0.6, a0[1]], GREEN, { out: [ox, 0, oz] });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  let y0 = foot;
  LEVELS.forEach(([top, poly], k) => {
    const last = k === LEVELS.length - 1;
    if (!detailed && k % 2 === 1) return; // far: the sawtooth floors fold into the straight floor above
    b.prism(poly, y0, top, k === 0 ? CONCRETE_DARK : CONCRETE, { top: last ? ROOF : PAVING });
    if (detailed) {
      const ya = k === 0 ? 0.3 : y0 + 0.1;
      b.windowRing(poly, ya, top - 0.1, CONCRETE, { style: k === 0 ? 'curtain' : 'ribbon', bay: 2.4, rows: 1, lit: k === 0 ? 0.7 : 0.4, minLen: 2, seed: 3 + k * 7 });
      if (!last) planters(b, poly, LEVELS[k + 1][1], top);
    }
    y0 = top;
  });
  b.prism(PLANT_ROOM, LEVELS[LEVELS.length - 1][0], PLANT_TOP, CONCRETE_DARK, { top: ROOF });
  if (detailed) {
    b.windowRing(PLANT_ROOM, LEVELS[LEVELS.length - 1][0] + 0.6, PLANT_TOP - 0.8, CONCRETE_DARK, { style: 'ribbon', bay: 2.5, rows: 1, lit: 0.1, minLen: 3, seed: 90 });
    // Pender St entrance glow (south face)
    b.light(16.3, 3, 21.6, WARM, 7);
  }
  b.bakeAO({ ground: foot + 2, height: 8, base: 0.72 });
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
  return polyCollider(BASE, footY(ctx), 5);
}

export const beacon = { x: 5, y: 52, z: 5 };
