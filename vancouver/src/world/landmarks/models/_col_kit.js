// Shared pieces for the college / institute campus landmarks of branch htp_col (bcit_burnaby, langara_college,
// emily_carr_university, vcc_broadway, ...): campus blocks extruded on their LiDAR / OSM outlines with per-face
// window bands that stay above the sloping ground, paving draped over the terrain, trees, flagpoles with plain
// flags, lamp posts, bike shelters and campus entrance sign walls with plain block letters (no logos).
// Everything goes into the caller's kit Builder (one merged mesh). Positions are model-local metres in WORLD
// axes (origin = the landmark point, +x east, +z south); g(x, z) = terrain height relative to the origin.
// No-z-fighting rules: walls start 3 m under the lowest ground, window quads stand 6 cm off their wall (kit),
// upper masses start exactly on the roof under them (prisms have no bottom face), letters stand >= 8 cm proud,
// paving floats 0.2 m over the terrain on the terrain's own triangles, overlapping solids never share a face.
import { HALF, HCELL } from '../../../core/config.js';
import { addText } from '../lettering.js';

export const COL = {
  trunk: 0x5e4a36,
  leaf: 0x5d8a46,
  leaf2: 0x4f7c3c,
  pole: 0xd8dadb,
  lamp: [1.0, 0.88, 0.66],
  paving: 0xb4afa4,
  lawn: 0x6a9a4e,
  letter: 0xf4f2ec,
  letterGlow: [0.95, 0.93, 0.85],
  steel: 0x50565c,
  glassRoof: 0x8fb0bf,
};

export const groundFn = (ctx) => (x, z) => (ctx && ctx.heightAt ? ctx.heightAt(x, z) : 0);

/** world [x, z] rings -> local rings */
export const toLocal = (ring, ox, oz) => ring.map(([x, z]) => [+(x - ox).toFixed(2), +(z - oz).toFixed(2)]);

/** Douglas-Peucker simplification of a closed ring (tolerance in metres) */
export function simplify(ring, tol) {
  const pts = ring.slice();
  if (pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length <= 4 || tol <= 0) return pts;
  // split at the two farthest-apart vertices
  let i0 = 0;
  let i1 = 0;
  let best = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > best) { best = d; i1 = i; }
  }
  const dp = (a, b) => {
    const seg = [];
    for (let i = a; i !== b; i = (i + 1) % pts.length) seg.push(pts[i]);
    seg.push(pts[b]);
    const rec = (s) => {
      if (s.length < 3) return s;
      const [p, q] = [s[0], s[s.length - 1]];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-9;
      let m = 0;
      let k = 0;
      for (let i = 1; i < s.length - 1; i++) {
        const d = Math.abs((q[0] - p[0]) * (p[1] - s[i][1]) - (p[0] - s[i][0]) * (q[1] - p[1])) / L;
        if (d > m) { m = d; k = i; }
      }
      if (m <= tol) return [p, q];
      const left = rec(s.slice(0, k + 1));
      return left.slice(0, -1).concat(rec(s.slice(k)));
    };
    return rec(seg);
  };
  const A = dp(i0, i1);
  const B = dp(i1, i0);
  return A.slice(0, -1).concat(B.slice(0, -1));
}

/** min / max / mid terrain over a polygon (vertices, centroid and a grid of <= 8 m over its bbox) */
export function polySpan(g, poly) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  let lo = Infinity;
  let hi = -Infinity;
  const nx = Math.max(2, Math.ceil((x1 - x0) / 8));
  const nz = Math.max(2, Math.ceil((z1 - z0) / 8));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const h = g(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  for (const [x, z] of poly) {
    const h = g(x, z);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo, hi, mid: g((x0 + x1) / 2, (z0 + z1) / 2) };
}

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** the edges of a ring as outward-oriented pairs [a, c] (a on the LEFT seen from outside, like windowWall) */
export function outwardEdges(poly, minLen = 3) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < minLen) continue;
    const nx = -(q[1] - p[1]) / len; // windowWall's normal for a = p, c = q
    const nz = (q[0] - p[0]) / len;
    const mx = (p[0] + q[0]) / 2;
    const mz = (p[1] + q[1]) / 2;
    out.push(inside(poly, mx + nx * 0.3, mz + nz * 0.3) ? [q, p, len] : [p, q, len]);
  }
  return out;
}

/** highest ground along a face a -> c, read `off` metres outside it (every <= 2 m) */
export function faceGround(g, a, c, off = 0.6) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const nx = -(c[1] - a[1]) / len;
  const nz = (c[0] - a[0]) / len;
  const n = Math.max(2, Math.ceil(len / 2));
  let hi = -Infinity;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    for (const o of [0.2, off]) hi = Math.max(hi, g(a[0] + (c[0] - a[0]) * t + nx * o, a[1] + (c[1] - a[1]) * t + nz * o));
  }
  return hi;
}

/** lowest ground along a face a -> c, read 0.6 m outside it */
export function faceLow(g, a, c) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const nx = -(c[1] - a[1]) / len;
  const nz = (c[0] - a[0]) / len;
  const n = Math.max(2, Math.ceil(len / 2));
  let lo = Infinity;
  for (let k = 0; k <= n; k++) lo = Math.min(lo, g(a[0] + ((c[0] - a[0]) * k) / n + nx * 0.6, a[1] + ((c[1] - a[1]) * k) / n + nz * 0.6));
  return lo;
}

/**
 * Campus block on an outline: walls from 3 m under the lowest ground to `top` (model y), a roof colour, and
 * window bands on every face >= minLen long whose sill stays `sill` m above the highest ground along that face.
 * o: { wall, roof, glass, style, bay, rows, lit, seed, y0 (lowest sill, model y), y1 (band top, default top - 1),
 *      minLen, foot, bands: false (no windows), skip(a, c) -> true for faces that get no window band }
 * Returns { foot, top, span }.
 */
export function block(b, g, poly, top, o = {}) {
  const span = polySpan(g, poly);
  const foot = o.foot ?? span.lo - 3;
  // faces on sloping ground are cut into pieces (<= 12 m) so every piece keeps its own sill height; the cut
  // points are inserted into the wall ring too, so each window piece has wall corners running into the ground
  const cuts = (a, c) => {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < (o.minLen ?? 4) || o.bands === false) return 1;
    return faceGround(g, a, c) - faceLow(g, a, c) > 1.2 ? Math.ceil(len / 12) : 1;
  };
  const ring = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const k = cuts(a, c);
    for (let j = 0; j < k; j++) ring.push([a[0] + ((c[0] - a[0]) * j) / k, a[1] + ((c[1] - a[1]) * j) / k]);
  }
  b.prism(ring, foot, top, o.wall ?? 0xd6d2c8, { top: o.roof ?? 0x8e8f8c });
  if (o.bands !== false) {
    let seed = o.seed ?? 1;
    for (const [a, c, len] of outwardEdges(ring, o.minLen ?? 4)) {
      if (o.skip && o.skip(a, c)) continue;
      const gy = faceGround(g, a, c);
      const y0 = Math.max(gy + (o.sill ?? 0.7), o.y0 ?? -Infinity);
      const y1 = o.y1 ?? top - 1.0;
      if (y1 - y0 < 1.6) continue;
      // the quad colour is the frame / wall between the panes: punched windows sit in the wall colour
      const frame = o.frame ?? ((o.style ?? 'ribbon') === 'punched' ? o.wall ?? 0xd6d2c8 : o.glass ?? 0x3a4752);
      b.windowWall(a, c, y0, y1, frame, {
        style: o.style ?? 'ribbon',
        cols: Math.max(1, Math.round(len / (o.bay ?? 3.2))),
        rows: o.rows ?? Math.max(1, Math.round((y1 - y0) / (o.rowH ?? 3.6))),
        lit: o.lit ?? 0.5,
        seed: seed++,
      });
    }
  }
  return { foot, top, span };
}

/** paving over the terrain: the terrain's own half-cell triangles clipped to a convex outline, lifted `lift` m,
 * plus a skirt along the outline down under the terrain. ctx.landmark gives the world origin. */
export function pave(b, ctx, poly, color, o = {}) {
  const lift = o.lift ?? 0.2;
  const g = groundFn(ctx);
  const X0 = ctx && ctx.landmark ? ctx.landmark.x : 0;
  const Z0 = ctx && ctx.landmark ? ctx.landmark.z : 0;
  const area = poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0);
  const sgn = Math.sign(area) || 1;
  const clip = (subj) => {
    let out = subj;
    for (let i = 0; i < poly.length && out.length; i++) {
      const A = poly[i];
      const B = poly[(i + 1) % poly.length];
      const side = (p) => sgn * ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]));
      const inp = out;
      out = [];
      for (let k = 0; k < inp.length; k++) {
        const p = inp[k];
        const q = inp[(k + 1) % inp.length];
        const sp = side(p);
        const sq = side(q);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
    }
    return out;
  };
  const xs = poly.map((p) => p[0] + X0);
  const zs = poly.map((p) => p[1] + Z0);
  const i0 = Math.floor((Math.min(...xs) + HALF) / HCELL);
  const i1 = Math.floor((Math.max(...xs) + HALF) / HCELL);
  const j0 = Math.floor((Math.min(...zs) + HALF) / HCELL);
  const j1 = Math.floor((Math.max(...zs) + HALF) / HCELL);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const x0 = i * HCELL - HALF - X0;
      const z0 = j * HCELL - HALF - Z0;
      const x1 = x0 + HCELL;
      const z1 = z0 + HCELL;
      for (const t of [[[x0, z0], [x1, z0], [x1, z1]], [[x0, z0], [x1, z1], [x0, z1]]]) {
        const c = clip(t);
        if (c.length < 3) continue;
        const V = c.map(([x, z]) => [x, g(x, z) + lift, z]);
        for (let k = 1; k < V.length - 1; k++) b.tri(V[0], V[k], V[k + 1], color, { out: [0, 1, 0] });
      }
    }
  }
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const c = poly[(i + 1) % n];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const out = [(sgn * (c[1] - a[1])) / len, 0, (-sgn * (c[0] - a[0])) / len];
    const k = Math.max(1, Math.ceil(len / 16));
    for (let s = 0; s < k; s++) {
      const p = [a[0] + ((c[0] - a[0]) * s) / k, a[1] + ((c[1] - a[1]) * s) / k];
      const q = [a[0] + ((c[0] - a[0]) * (s + 1)) / k, a[1] + ((c[1] - a[1]) * (s + 1)) / k];
      const gp = g(p[0], p[1]);
      const gq = g(q[0], q[1]);
      b.quad([p[0], gp - 0.4, p[1]], [q[0], gq - 0.4, q[1]], [q[0], gq + lift, q[1]], [p[0], gp + lift, p[1]], o.skirt ?? color, { out });
    }
  }
}

/** deciduous tree: 4-sided trunk and an icosphere crown */
export function tree(b, g, x, z, h = 8, o = {}) {
  const y = g(x, z);
  const r = o.r ?? h * 0.3;
  b.cylinder(x, y - 0.4, z, 0.22, 0.16, h * 0.5 + 0.4, o.trunk ?? COL.trunk, { n: 4, top: false });
  b.icosphere(x, y + h - r, z, r, 1, o.leaf ?? COL.leaf);
}

/** conifer: trunk and two stacked cones */
export function conifer(b, g, x, z, h = 14, o = {}) {
  const y = g(x, z);
  b.cylinder(x, y - 0.4, z, 0.3, 0.22, h * 0.22 + 0.4, o.trunk ?? COL.trunk, { n: 4, top: false });
  b.cylinder(x, y + h * 0.18, z, h * 0.24, 0, h * 0.55, o.leaf ?? COL.leaf2, { n: 6 });
  b.cylinder(x, y + h * 0.48, z, h * 0.17, 0, h * 0.52, o.leaf ?? COL.leaf2, { n: 6 });
}

/** flagpole with a plain flag (no emblem) flying towards bearing `dir` degrees (default 90 = east) */
export function flagpole(b, g, x, z, h = 11, flag = 0xc8352e, dir = 90) {
  const y = g(x, z);
  b.cylinder(x, y - 0.4, z, 0.11, 0.07, h + 0.4, COL.pole, { n: 4 });
  b.cylinder(x, y + h, z, 0.15, 0.15, 0.16, COL.pole, { n: 4 });
  b.save().translate(x, 0, z).yaw((dir * Math.PI) / 180); // -z = the way the flag flies
  b.box(0, y + h - 1.3, -1.08, 0.05, 1.1, 1.9, flag);
  b.restore();
}

/** lamp post with a glow sprite */
export function lamp(b, g, x, z, h = 4.6) {
  const y = g(x, z);
  b.box(x, y - 0.4, z, 0.16, h + 0.4, 0.16, 0x4a4f54);
  b.box(x, y + h, z, 0.5, 0.22, 0.5, 0x3a3f44, { emissive: [0.9, 0.8, 0.6] });
  b.light(x, y + h - 0.1, z, COL.lamp, 3.2);
}

/** bike shelter: a mono-pitch steel roof on four posts, len along bearing `bearing` (deg) */
export function bikeShelter(b, g, x, z, bearing = 90, len = 7, o = {}) {
  const r = (bearing * Math.PI) / 180;
  const ux = Math.sin(r);
  const uz = -Math.cos(r);
  let hi = -Infinity;
  for (const s of [-0.5, 0, 0.5]) hi = Math.max(hi, g(x + ux * len * s, z + uz * len * s));
  const y = hi;
  // ground under a point given in the shelter frame (u across, v along; -v = the bearing)
  const gl = (u, v) => g(x + Math.cos(r) * u + ux * -v, z + Math.sin(r) * u + uz * -v);
  b.save().translate(x, 0, z).yaw(r);
  for (const s of [-0.45, 0.45]) {
    for (const [u, top] of [[-1, 2.36], [1, 2.36]]) {
      const lo = gl(u, s * len) - 0.4;
      b.box(u, lo, s * len, 0.12, y + top - lo, 0.12, COL.steel);
    }
  }
  b.box(0, y + 2.3, 0, 2.8, 0.12, len, o.roof ?? 0x7d8a93, { bottom: true, taper: [1, 1] });
  // racks
  for (let k = -2; k <= 2; k++) {
    const v = k * (len / 5.5);
    const lo = Math.min(gl(-0.7, v), gl(0.7, v)) - 0.2;
    b.box(0, lo, v, 1.4, Math.max(gl(-0.7, v), gl(0.7, v)) + 0.8 - lo, 0.08, COL.steel);
  }
  b.restore();
}

/** campus entrance sign wall: a low wall (len x h x t) standing on the ground at (x, z), its front facing compass
 * bearing `bearing` (deg); lines of text centred on the front (and optionally on the back), lit at night.
 * lines: [{ text, height, color }] top to bottom. o: { len, h, t, wall, cap, plinth, back: [{...}] | false, band } */
export function signWall(b, g, x, z, bearing, lines, o = {}) {
  const len = o.len ?? 10;
  const h = o.h ?? 2.4;
  const t = o.t ?? 0.7;
  const DEG = Math.PI / 180;
  const ux = Math.cos(bearing * DEG); // along the wall (reader's right)
  const uz = Math.sin(bearing * DEG);
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of [-0.5, -0.25, 0, 0.25, 0.5]) {
    for (const d of [-t, t]) {
      const hh = g(x + ux * len * s - uz * d, z + uz * len * s + ux * d);
      lo = Math.min(lo, hh);
      hi = Math.max(hi, hh);
    }
  }
  const base = hi + 0.35; // letters clear of the uphill ground
  b.save().translate(x, 0, z).yaw(bearing * DEG);
  // plinth footing runs 1.8 m under the lowest ground (a short box on raised ground reads as a hanging fascia)
  // built from <= 1 m pieces so there are footing vertices under the letters along the whole length
  const pl = len + 0.6;
  const np = Math.ceil(pl / 1.0);
  for (let i = 0; i < np; i++) {
    b.box(-pl / 2 + (pl * (i + 0.5)) / np, lo - 1.8, 0, pl / np, base - lo + 1.8, t + 0.4, o.plinth ?? 0x8f8a82, { top: o.plinthTop ?? 0x9c978e });
  }
  b.box(0, base, 0, len, h, t, o.wall ?? 0x5f646a, { top: o.cap ?? 0x7a7f84 });
  if (o.band) b.box(0, base + h, 0, len + 0.3, 0.18, t + 0.3, o.band); // coping band
  const write = (ls, z0, facing) => {
    const total = ls.reduce((s, l) => s + l.height * (1 + (l.gap ?? 0.5)), 0) - ls[ls.length - 1].height * (ls[ls.length - 1].gap ?? 0.5);
    let y = base + h / 2 + total / 2;
    for (const l of ls) {
      addText(b, l.text, { x: 0, y, z: z0, facing, valign: 'top', height: l.height, color: l.color ?? COL.letter, glow: l.glow ?? COL.letterGlow, maxWidth: len - 0.8, depth: l.depth ?? 0 });
      y -= l.height * (1 + (l.gap ?? 0.5));
    }
  };
  write(lines, -t / 2, 0);
  if (o.back !== false) write(o.back ?? lines, t / 2, 180);
  b.restore();
  // ground lights washing the front
  const fx = Math.sin(bearing * DEG);
  const fz = -Math.cos(bearing * DEG);
  for (const s of [-0.3, 0.3]) {
    const lx = x + ux * len * s + fx * 1.4;
    const lz = z + uz * len * s + fz * 1.4;
    b.light(lx, g(lx, lz) + 0.25, lz, COL.lamp, 2.2);
  }
  return { base, lo };
}
