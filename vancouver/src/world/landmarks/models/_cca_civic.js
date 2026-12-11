// Shared civic-plaza pieces for the city-centre landmarks of branch htp_cca (richmond_city_hall,
// burnaby_city_hall, north_van_civic_plaza, ...): paving draped over the terrain, reflecting pools with stone
// rims, street trees, flagpoles with plain flags, lamp posts, benches, planters and double-sided monument signs.
// Everything is emitted into the caller's kit Builder (one merged mesh, no extra draw calls). Positions are
// model-local metres in WORLD axes (origin = landmark point, +x east, +z south); g(x, z) is the terrain height
// relative to the origin (ctx.heightAt, 0 in the viewer).
// No-z-fighting rules kept here: paving floats 0.2 m over the terrain (constant: the terrain is planar per
// 16 m half-cell and the paving is clipped to the same triangles), pool water stands 0.15 m below the rim
// top, rim pieces overlap each other by 0.1 m instead of meeting face to face, nothing is coplanar.
import { HALF, HCELL } from '../../../core/config.js';
import { addText } from '../lettering.js';

export const CIVIC = {
  paving: 0xb9b3a6,
  paving2: 0xa8a296,
  rim: 0xc9c2b4,
  water: 0x3f7690,
  waterGlow: [0.1, 0.36, 0.5],
  trunk: 0x5e4a36,
  leaf: 0x5d8a46,
  leaf2: 0x4f7c3c,
  pole: 0xd8dadb,
  lamp: [1.0, 0.88, 0.66],
  bench: 0x7a5a3c,
  planter: 0x9b968b,
  shrub: 0x557d40,
  granite: 0x6e6a66,
  letter: 0xf2efe6,
  letterGlow: [0.95, 0.92, 0.82],
};

export const groundFn = (ctx) => (x, z) => (ctx && ctx.heightAt ? ctx.heightAt(x, z) : 0);

/** min / max / centre terrain over a rectangle (3 x 3 samples plus a 10 m grid inside) */
export function rectSpan(g, x0, x1, z0, z1) {
  let lo = Infinity;
  let hi = -Infinity;
  const nx = Math.max(2, Math.ceil((x1 - x0) / 10));
  const nz = Math.max(2, Math.ceil((z1 - z0) / 10));
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const h = g(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { lo, hi, mid: g((x0 + x1) / 2, (z0 + z1) / 2) };
}

/** terrain span over a polygon (vertices, centroid, and a 10 m grid over its bounding box) */
export function polySpan(g, poly) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const r = rectSpan(g, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
  let cx = 0;
  let cz = 0;
  for (const [x, z] of poly) {
    cx += x / poly.length;
    cz += z / poly.length;
  }
  return { lo: r.lo, hi: r.hi, mid: g(cx, cz) };
}

/** paving over the terrain: every terrain half-cell triangle (cells split NW -> SE like the terrain mesh)
 * clipped to a convex outline [[x, z], ...] and lifted by `lift`, plus a skirt down to 0.4 m under the terrain
 * along the outline so the slab edge never shows a gap. ox, oz = landmark world position. */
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
  // skirt: outward-facing strips from the paving edge down under the terrain
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const c = poly[(i + 1) % n];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const out = [sgn * (c[1] - a[1]) / len, 0, -sgn * (c[0] - a[0]) / len];
    const k = Math.max(1, Math.ceil(len / 8));
    for (let s = 0; s < k; s++) {
      const p = [a[0] + ((c[0] - a[0]) * s) / k, a[1] + ((c[1] - a[1]) * s) / k];
      const q = [a[0] + ((c[0] - a[0]) * (s + 1)) / k, a[1] + ((c[1] - a[1]) * (s + 1)) / k];
      const gp = g(p[0], p[1]);
      const gq = g(q[0], q[1]);
      b.quad([p[0], gp - 0.4, p[1]], [q[0], gq - 0.4, q[1]], [q[0], gq + lift, q[1]], [p[0], gp + lift, p[1]], o.skirt ?? color, { out });
    }
  }
}

/** reflecting pool: four stone rims (rimW wide, top `top`) and a water slab 0.15 m under the rim top.
 * Rims overlap at the corners (the short ones run 0.1 m into the long ones). Returns the water top y. */
export function pool(b, g, x0, x1, z0, z1, o = {}) {
  const rimW = o.rimW ?? 0.5;
  const s = rectSpan(g, x0, x1, z0, z1);
  const top = o.top ?? s.hi + 0.2 + (o.rimH ?? 0.45);
  const foot = s.lo - 0.4;
  const rim = o.rim ?? CIVIC.rim;
  const h = top - foot;
  b.box((x0 + x1) / 2, foot, z0 + rimW / 2, x1 - x0 + 0.16, h, rimW, rim); // long rims stand 8 cm past the short ones' outer faces
  b.box((x0 + x1) / 2, foot, z1 - rimW / 2, x1 - x0 + 0.16, h, rimW, rim);
  const dz = z1 - z0 - 2 * rimW; // short rims end flush against the long rims' inner faces (no overlapping tops)
  b.box(x0 + rimW / 2, foot, (z0 + z1) / 2, rimW, h, dz, rim);
  b.box(x1 - rimW / 2, foot, (z0 + z1) / 2, rimW, h, dz, rim);
  const wy = top - 0.15;
  b.box((x0 + x1) / 2, foot + 0.05, (z0 + z1) / 2, x1 - x0 - 2 * rimW + 0.2, wy - foot - 0.05, z1 - z0 - 2 * rimW + 0.2, o.water ?? CIVIC.water, { emissive: o.glow ?? CIVIC.waterGlow });
  return wy;
}

/** deciduous street tree standing on y: 4-sided trunk and a low-poly ball crown (~28 triangles) */
export function tree(b, x, y, z, h = 7, o = {}) {
  const r = o.r ?? h * 0.32;
  b.cylinder(x, y - 0.3, z, 0.22, 0.16, h * 0.5 + 0.3, o.trunk ?? CIVIC.trunk, { n: 4, top: false });
  b.icosphere(x, y + h - r, z, r, 1, o.leaf ?? CIVIC.leaf);
}

/** conifer: trunk and two stacked cones */
export function conifer(b, x, y, z, h = 9, o = {}) {
  b.cylinder(x, y - 0.3, z, 0.25, 0.2, h * 0.25 + 0.3, o.trunk ?? CIVIC.trunk, { n: 4, top: false });
  b.cylinder(x, y + h * 0.2, z, h * 0.26, 0, h * 0.55, o.leaf ?? CIVIC.leaf2, { n: 6 });
  b.cylinder(x, y + h * 0.5, z, h * 0.18, 0, h * 0.5, o.leaf ?? CIVIC.leaf2, { n: 6 });
}

/** flagpole with a plain coloured flag (no emblem) flying towards +x (bearing 90) unless o.dir = -1 */
export function flagpole(b, x, y, z, h = 12, flag = 0xc8352e, o = {}) {
  b.cylinder(x, y - 0.3, z, 0.11, 0.07, h + 0.3, CIVIC.pole, { n: 4 });
  b.cylinder(x, y + h, z, 0.16, 0.16, 0.18, CIVIC.pole, { n: 4 });
  const d = o.dir ?? 1;
  b.box(x + d * 1.05, y + h - 1.35, z, 1.9, 1.15, 0.05, flag, { bottom: true });
}

/** lamp post with a glow sprite */
export function lamp(b, x, y, z, h = 4.5) {
  b.box(x, y - 0.3, z, 0.16, h + 0.3, 0.16, 0x4a4f54);
  b.box(x, y + h, z, 0.5, 0.25, 0.5, 0x3a3f44, { emissive: [0.9, 0.8, 0.6] });
  b.light(x, y + h - 0.1, z, CIVIC.lamp, 3.2);
}

/** plaza bench (seat slab on two legs), long side along x unless rot */
export function bench(b, x, y, z, rot = 0) {
  b.box(x, y + 0.42, z, 1.8, 0.08, 0.45, CIVIC.bench, { rotY: rot });
  b.box(x, y - 0.1, z, 0.3, 0.52, 0.4, 0x6c6a66, { rotY: rot });
}

/** raised planter box with a low shrub mass */
export function planter(b, g, x, z, w, d, o = {}) {
  const s = rectSpan(g, x - w / 2, x + w / 2, z - d / 2, z + d / 2);
  const top = s.hi + 0.2 + (o.h ?? 0.55);
  b.box(x, s.lo - 0.3, z, w, top - s.lo + 0.3, d, o.color ?? CIVIC.planter, { top: o.soil ?? 0x5b4a38 });
  b.box(x, top - 0.1, z, w - 0.5, 0.5, d - 0.5, o.shrub ?? CIVIC.shrub, { taper: 0.75 });
  return top;
}

/** double-sided monument sign: a granite slab (len x h x 0.6) standing on the terrain at (x, z), its front
 * facing compass bearing `bearing` (degrees); text on both faces, lit at night. lines: string ('\n' ok). */
export function monument(b, g, x, z, bearing, text, o = {}) {
  const len = o.len ?? 8;
  const h = o.h ?? 1.8;
  const t = o.t ?? 0.6;
  const DEG = Math.PI / 180;
  const ux = Math.cos(bearing * DEG); // along the slab (reader's right of the front)
  const uz = Math.sin(bearing * DEG);
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of [-0.5, 0, 0.5]) {
    const hh = g(x + ux * len * s, z + uz * len * s);
    lo = Math.min(lo, hh);
    hi = Math.max(hi, hh);
  }
  const base = hi + 0.25; // letters clear of the uphill ground
  b.save().translate(x, 0, z).yaw(bearing * DEG);
  b.box(0, lo - 1.6, 0, len + 0.5, base - lo + 1.6 + 0.12, t + 0.3, o.plinth ?? 0x8d8880); // plinth, sunk deep for sloping lawns
  b.box(0, base, 0, len, h, t, o.color ?? CIVIC.granite, { top: o.cap ?? 0x8a857f });
  const th = o.height ?? Math.min(0.62, (h - 0.4) / Math.max(1, text.split('\n').length * 1.5));
  const opts = { y: base + h / 2, valign: 'middle', height: th, color: o.letter ?? CIVIC.letter, glow: o.glow ?? CIVIC.letterGlow, maxWidth: len - 0.8, depth: o.depth ?? 0 };
  addText(b, text, { ...opts, x: 0, z: -t / 2, facing: 0 });
  if (o.back !== false) addText(b, o.backText ?? text, { ...opts, x: 0, z: t / 2, facing: 180 });
  b.restore();
  b.light(x + Math.sin(bearing * DEG) * 1.6, lo + 0.4, z - Math.cos(bearing * DEG) * 1.6, CIVIC.lamp, 2.4);
}

/** glazing sill of one wall a -> c (a on the left seen from outside): highest ground 0.6 m outside it + 0.45 */
export function faceSill(g, a, c) {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const nx = -(c[1] - a[1]) / len;
  const nz = (c[0] - a[0]) / len;
  let hi = -Infinity;
  const n = Math.max(2, Math.ceil(len / 4));
  for (let i = 0; i <= n; i++) hi = Math.max(hi, g(a[0] + ((c[0] - a[0]) * i) / n + nx * 0.6, a[1] + ((c[1] - a[1]) * i) / n + nz * 0.6));
  return hi + 0.45;
}
