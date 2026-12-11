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
const STONE = 0x8d877b; // base course under the ground-floor glass
const GF_CLEAR = 4.0; // ground storey height above the highest pavement (Pender St)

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

/** highest ground along the base outline (sampled every ~2 m, 0.4 m outside) */
function topGround(ctx) {
  let a2 = 0;
  for (let i = 0; i < BASE.length; i++) {
    const p = BASE[i];
    const q = BASE[(i + 1) % BASE.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const s = Math.sign(a2);
  const ground = groundFn(ctx);
  let m = -Infinity;
  for (let i = 0; i < BASE.length; i++) {
    const p = BASE[i];
    const q = BASE[(i + 1) % BASE.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.01) continue;
    const nx = ((q[1] - p[1]) / len) * s;
    const nz = (-(q[0] - p[0]) / len) * s;
    const k = Math.max(1, Math.ceil(len / 2));
    for (let j = 0; j <= k; j++) {
      const t = j / k;
      m = Math.max(m, ground(p[0] + (q[0] - p[0]) * t + nx * 0.4, p[1] + (q[1] - p[1]) * t + nz * 0.4));
    }
  }
  return m;
}

/**
 * The whole stack stands on Pender St (the high, south side): the ground storey is GF_CLEAR tall above
 * the highest pavement, so the at-grade lobby is a full storey and the low harbour side gets a taller,
 * double-height ground floor instead of a half-buried one. Returns the lift applied to every level.
 */
function liftY(ctx) {
  return Math.max(0, topGround(ctx) + GF_CLEAR - LEVELS[0][0]);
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

/**
 * Ground height at local (x, z): the terrain, or the road / sidewalk surface drawn there when the roads
 * are loaded (the higher of the two), relative to the origin. Sidewalks here sit up to 1.5 m over the
 * terrain, so sills are measured from them.
 */
function groundFn(ctx) {
  const roads = ctx.roads && ctx.roads.surfaceAt ? ctx.roads : null;
  const gy = ctx.groundY || 0;
  const tmp = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
  return (x, z) => {
    let g = ctx.heightAt(x, z);
    if (!roads || !ctx.toWorld) return g;
    const [wx, wz] = ctx.toWorld(x, z);
    try {
      if (roads.surfaceAt(wx, wz, g + gy + 0.5, tmp) && tmp.y - gy > g) g = tmp.y - gy;
    } catch {
      /* roads not ready */
    }
    return g;
  };
}

/** 1 when the roads around the landmark are loaded (part of the signature, so the model is rebuilt then) */
function roadsReady(ctx) {
  const lm = ctx.landmark;
  return ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
}

/**
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `o.run` metres; each run's sill sits `o.sill` above the highest ground just outside it (terrain or
 * sidewalk, sampled 0.4 m out about every metre) and its head stays at `head` (at least `o.minH` of glass), so no
 * shopfront sinks into an uphill pavement and none floats over a downhill one. A base course
 * 0.12 m proud of the wall (colour `o.base`) runs from `o.foot` up to just under each run's sill.
 */
function streetGlass(b, ctx, poly, head, color, o = {}) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  const ground = groundFn(ctx);
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 2)) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const nx = -uz; // outward normal of windowWall(p, q)
    const nz = ux;
    const runs = Math.max(1, Math.round(len / (o.run ?? 7)));
    const at = (t, d = 0) => [p[0] + (q[0] - p[0]) * t + nx * d, p[1] + (q[1] - p[1]) * t + nz * d];
    const sills = [];
    for (let r = 0; r < runs; r++) {
      let g = -Infinity;
      const ns = Math.max(4, Math.ceil(len / runs));
      for (let k = 0; k <= ns; k++) {
        const m = at((r + k / ns) / runs, 0.4);
        g = Math.max(g, ground(m[0], m[1]));
      }
      sills.push(g + (o.sill ?? 0.45));
    }
    const off = 0.12;
    const f = o.foot;
    for (let r = 0; r < runs; r++) {
      const y0 = sills[r];
      const y1 = Math.max(head, y0 + (o.minH ?? 2.4));
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3)));
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      b.windowWall(A, C, y0, y1, color, { ...o, cols, rows: y1 - y0 > 6 ? 2 : 1, seed: (o.seed ?? 0) + i * 7 + r });
      if (o.base == null) continue;
      const Ao = at(r / runs, off);
      const Co = at((r + 1) / runs, off);
      const yb = y0 - 0.12;
      b.quad([Ao[0], f, Ao[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [nx, 0, nz] });
      b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
      // end caps: full height at the wall ends, only the step between two runs at a joint
      if (r === 0) b.quad([A[0], f, A[1]], [Ao[0], f, Ao[1]], [Ao[0], yb, Ao[1]], [A[0], yb, A[1]], o.base, { out: [-ux, 0, -uz] });
      if (r === runs - 1) b.quad([C[0], f, C[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [C[0], yb, C[1]], o.base, { out: [ux, 0, uz] });
      else {
        const yn = sills[r + 1] - 0.12;
        if (Math.abs(yn - yb) > 0.01) {
          const lo = Math.min(yb, yn);
          const hi = Math.max(yb, yn);
          const s = yb > yn ? 1 : -1; // faces the lower run
          b.quad([C[0], lo, C[1]], [Co[0], lo, Co[1]], [Co[0], hi, Co[1]], [C[0], hi, C[1]], o.base, { out: [ux * s, 0, uz * s] });
        }
      }
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const lift = liftY(ctx);

  let y0 = foot;
  LEVELS.forEach(([top0, poly], k) => {
    const top = top0 + lift;
    const last = k === LEVELS.length - 1;
    if (!detailed && k % 2 === 1) return; // far: the sawtooth floors fold into the straight floor above
    b.prism(poly, y0, top, k === 0 ? CONCRETE_DARK : CONCRETE, { top: last ? ROOF : PAVING });
    if (detailed) {
      if (k === 0) {
        // ground-floor glass steps with the pavement: sill just above the highest ground of each run
        streetGlass(b, ctx, poly, top - 0.15, CONCRETE, { style: 'curtain', bay: 2.4, lit: 0.7, minLen: 2, run: 6, seed: 3, base: STONE, foot });
      } else {
        b.windowRing(poly, y0 + 0.1, top - 0.1, CONCRETE, { style: 'ribbon', bay: 2.4, rows: 1, lit: 0.4, minLen: 2, seed: 3 + k * 7 });
      }
      if (!last) planters(b, poly, LEVELS[k + 1][1], top);
    }
    y0 = top;
  });
  const roofY = LEVELS[LEVELS.length - 1][0] + lift;
  b.prism(PLANT_ROOM, roofY, PLANT_TOP + lift, CONCRETE_DARK, { top: ROOF });
  if (detailed) {
    b.windowRing(PLANT_ROOM, roofY + 0.6, PLANT_TOP + lift - 0.8, CONCRETE_DARK, { style: 'ribbon', bay: 2.5, rows: 1, lit: 0.1, minLen: 3, seed: 90 });
    // Pender St entrance glow (south face)
    b.light(16.3, groundFn(ctx)(16.3, 22.4) + 2.8, 21.6, WARM, 7);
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
  return Math.round(footY(ctx)) + ':' + liftY(ctx).toFixed(1) + ':' + roadsReady(ctx);
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), liftY(ctx) + 5);
}

export const beacon = { x: 5, y: 52, z: 5 };
