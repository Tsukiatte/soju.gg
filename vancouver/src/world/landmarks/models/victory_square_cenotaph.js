// Victory Square Cenotaph (1924), Hastings St at Cambie: a tall three-sided grey granite shaft on a
// stepped base in the sloping park, the city's main Remembrance Day memorial, with period lamp
// standards around its plaza. A small monument; no generic building stood here.
// Built in a frame turned so one point faces Hastings St (north); origin = the cenotaph.
import { Builder, circleCollider } from '../kit.js';

export const id = 'victory_square_cenotaph';

const GRANITE = 0x9a9a96;
const GRANITE_LIGHT = 0xb4b3ae;
const GRANITE_DARK = 0x7e7e7a;
const PAVING = 0xa29a8c;
const IRON = 0x24282a;
const LAMP = [1.0, 0.85, 0.55];

const tri = (r) => [0, 1, 2].map((i) => {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3; // first point to the north (-z)
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const STEPS = [[5.0, 0.4], [4.1, 0.4], [3.3, 0.4]]; // [circumradius, rise]
const SHAFT_R0 = 1.75;
const SHAFT_R1 = 1.15;
const SHAFT_H = 8.2;
const CAP_H = 0.9;
const BASE_R = 5.0; // ground sampled under the lowest step
const LAMP_R = 6.6;
const LAMPS = 4;

function levels(ctx) {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const h = ctx.heightAt(Math.cos(a) * BASE_R, Math.sin(a) * BASE_R);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { foot: lo - 0.6, top: hi };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const { foot, top } = levels(ctx);
  // stepped granite base: the lowest step is sunk into the slope and shows at least 0.25 m uphill
  const plaza = top + 0.25;
  let y = foot;
  STEPS.forEach(([r, rise], i) => {
    const y1 = plaza + i * rise;
    b.prism(tri(r), y, y1, i === 0 ? PAVING : GRANITE_LIGHT, { top: GRANITE });
    y = y1;
  });
  y += STEPS[STEPS.length - 1][1];
  b.prism(tri(STEPS[STEPS.length - 1][0] - 0.6), y - STEPS[STEPS.length - 1][1], y, GRANITE_LIGHT, { top: GRANITE });
  b.prism(tri(SHAFT_R0), y, y + SHAFT_H, GRANITE, { topPoly: tri(SHAFT_R1), top: false });
  b.prism(tri(SHAFT_R1 + 0.15), y + SHAFT_H, y + SHAFT_H + 0.35, GRANITE_LIGHT, { top: false });
  b.prism(tri(SHAFT_R1 + 0.15), y + SHAFT_H + 0.35, y + SHAFT_H + 0.35 + CAP_H, GRANITE_DARK, { topPoly: tri(0.05), top: false });
  if (detailed) {
    // raised panels on the three faces and the wreath ledge
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; // face normals point between the corners
      const d = SHAFT_R0 * 0.5 - 0.05;
      b.box(Math.cos(a) * d, y + 1.2, Math.sin(a) * d, 1.4, 3.2, 0.3, GRANITE_LIGHT, { rotY: Math.PI / 2 - a });
    }
    // period lamp standards around the plaza
    for (let i = 0; i < LAMPS; i++) {
      const a = Math.PI / 4 + (i * Math.PI * 2) / LAMPS;
      const x = Math.cos(a) * LAMP_R;
      const z = Math.sin(a) * LAMP_R;
      const g = ctx.heightAt(x, z);
      b.box(x, g - 0.5, z, 0.45, 1.1, 0.45, IRON, { top: false });
      b.cylinder(x, g + 0.6, z, 0.11, 0.08, 3.3, IRON, { n: 5 });
      b.box(x, g + 3.9, z, 0.42, 0.6, 0.42, 0xf0e2b8, { taper: 1.2, emissive: LAMP });
      b.box(x, g + 4.5, z, 0.6, 0.25, 0.6, IRON, { taper: 0.3 });
      b.light(x, g + 4.2, z, LAMP, 2.6);
    }
    b.light(0, plaza + 1.5, -4.2, [1.0, 0.95, 0.85], 6);
  }
  b.bakeAO({ ground: plaza, height: 3, base: 0.8 });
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
  const l = levels(ctx);
  return `${Math.round(l.foot * 4)}/${Math.round(l.top * 4)}`;
}

export function colliders(ctx) {
  const l = levels(ctx);
  return circleCollider(0, 0, STEPS[0][0] * 0.6, l.foot, l.top + 3);
}

export const beacon = { x: 0, y: 16, z: 0 };
