// The Drop (Inges Idee, 2009): a 20 m bright blue raindrop on the Convention Centre's waterfront walk,
// a slim stem rising from a small base and swelling into a round drop head, the whole thing curving
// and leaning out towards the water. The ground here falls steeply towards the harbour, so the drop
// stands on a level round concrete base sunk into the bank.
// Frame: yaw 0 (world axes); the lean is towards -z (north, Coal Harbour). Origin = the base.
import { Builder, circleCollider } from '../kit.js';

export const id = 'the_drop';

const BLUE = 0x2a78cf;
const BASE = 0x8a8780;
const GLOW = [0.12, 0.28, 0.55];

const H = 20;
const SIDES = 14;
// centreline: rises from the base and bends north; radius: thin stem, round head near the top
const centre = (t) => [0, H * t, -6.5 * t * t * t];
const radius = (t) => {
  if (t < 0.05) return 0.75 - 2 * t; // flared foot
  if (t < 0.55) return 0.65 + 0.5 * ((t - 0.05) / 0.5) ** 2;
  if (t < 0.93) {
    const k = (t - 0.55) / 0.38; // swell into the head
    return 1.15 + 1.55 * Math.sin(k * Math.PI * 0.62);
  }
  const k = (t - 0.93) / 0.07; // round top
  return 2.48 * Math.sqrt(Math.max(0, 1 - k * k));
};
const BASE_R = 1.25;
const T_STEPS = [0, 0.05, 0.15, 0.3, 0.45, 0.55, 0.63, 0.7, 0.76, 0.82, 0.87, 0.91, 0.94, 0.965, 0.985, 1];

/** level base: top just above the highest ground under it, footing below the lowest */
function levels(ctx) {
  let lo = ctx.heightAt(0, 0);
  let hi = lo;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = ctx.heightAt(Math.cos(a) * BASE_R, Math.sin(a) * BASE_R);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { foot: lo - 0.5, top: hi + 0.15 };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const { foot, top } = levels(ctx);
  b.cylinder(0, foot, 0, BASE_R, BASE_R - 0.1, top - foot, BASE, { n: 10 });
  const n = detailed ? SIDES : 8;
  const steps = detailed ? T_STEPS : [0, 0.15, 0.45, 0.63, 0.76, 0.87, 0.94, 1];
  const rings = steps.map((t) => {
    const c = centre(t);
    // ring plane perpendicular to the centreline
    const a = centre(Math.max(0, t - 0.01));
    const d = centre(Math.min(1, t + 0.01));
    const ty = d[1] - a[1];
    const tz = d[2] - a[2];
    const tl = Math.hypot(ty, tz) || 1;
    const nY = -tz / tl; // in-plane direction (y, z) perpendicular to the tangent
    const nZ = ty / tl;
    const r = Math.max(0.02, radius(t));
    const pts = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const cx = Math.cos(ang) * r;
      const cs = Math.sin(ang) * r;
      pts.push([c[0] + cx, top + c[1] + cs * nY, c[2] + cs * nZ]);
    }
    return { c: [c[0], top + c[1], c[2]], pts };
  });
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k].pts;
    const B = rings[k + 1].pts;
    const mid = [(rings[k].c[0] + rings[k + 1].c[0]) / 2, (rings[k].c[1] + rings[k + 1].c[1]) / 2, (rings[k].c[2] + rings[k + 1].c[2]) / 2];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const m = [(A[i][0] + B[j][0]) / 2 - mid[0], (A[i][1] + B[j][1]) / 2 - mid[1], (A[i][2] + B[j][2]) / 2 - mid[2]];
      b.quad(A[i], A[j], B[j], B[i], BLUE, { out: m, emissive: detailed ? GLOW : undefined });
    }
  }
  b.bakeAO({ ground: top, height: 3, base: 0.85 });
  b.ao = false;
  if (detailed) {
    b.light(1.8, top + 0.3, 1.2, [0.7, 0.85, 1.0], 3);
    b.light(-1.8, top + 0.3, 1.2, [0.7, 0.85, 1.0], 3);
  }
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
  return circleCollider(0, 0, BASE_R, l.foot, l.top + 3);
}

export const beacon = { x: 0, y: 24, z: -6 };
