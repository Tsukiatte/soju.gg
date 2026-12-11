// Digital Orca (Douglas Coupland, 2009) on Jack Poole Plaza: a breaching killer whale about 8 m tall
// built entirely of black and white cubes, like a video game sprite. Here it stands on its tail
// flukes and arches forward towards the harbour: a black body with a white belly and chin, a white eye
// patch on each side, a grey saddle and white flank patches behind the tall dorsal fin, two black
// paddle-shaped pectoral fins. Every cube is the same size (0.45 m); only the exposed cube faces are
// drawn, and neighbouring cubes alternate between two close shades so the cube grid reads up close.
// Frame: yaw -0.37 rad; local -z (the leap direction, where the belly faces) points NNW towards Coal
// Harbour. Origin = the sculpture; it stands on a low dark plinth seated on the plaza.
import { Builder, boxCollider } from '../kit.js';

export const id = 'digital_orca';
export const yaw = -0.37;

const V = 0.45; // cube size
const BLACK = [0x17181b, 0x23252a];
const WHITE = [0xeeeeea, 0xdcdcd6];
const GREY = [0x8d9094, 0x7f8286];
const PLINTH = 0x4a4a4c;
const PLINTH_TOP = 0x5a5a5c;
const WHITE_GLOW = [0.16, 0.16, 0.16];
const FLOOD = [0.85, 0.92, 1.0];
const PL = { w: 5.0, d: 1.4, cz: 0.25 }; // plinth slab (x across, z along the leap) under the flukes

// spine in the (u = forward = -z, y up) plane, s = 0 at the flukes, s = 1 at the snout
// (a quarter ellipse: the tail rises vertically, the body arches forward and the head ends about 25 deg up)
const ARC = 1.38;
const spine = (s) => {
  const f = Math.PI - s * ARC;
  return [-0.3 + 3.1 * (1 + Math.cos(f)), 0.2 + 7.6 * Math.sin(f)];
};
/** dorso-ventral half depth of the body at s (the lateral half width is 0.85 of it) */
function radius(s) {
  if (s < 0.12) return 0.3 + (s / 0.12) * 0.12;
  if (s < 0.5) return 0.42 + 0.66 * Math.sin(((s - 0.12) / 0.38) * Math.PI * 0.5);
  if (s < 0.85) return 1.08 - 0.2 * ((s - 0.5) / 0.35);
  return 0.4 + 0.48 * Math.cos(((s - 0.85) / 0.15) * Math.PI * 0.5);
}
const N_SPINE = 120;
const SPINE = Array.from({ length: N_SPINE + 1 }, (_, i) => spine(i / N_SPINE));

/** nearest spine sample to (u, y): s, tangent-aligned offset and belly-side offset */
function project(u, y) {
  let best = Infinity;
  let bi = 0;
  for (let i = 0; i <= N_SPINE; i++) {
    const d = (u - SPINE[i][0]) ** 2 + (y - SPINE[i][1]) ** 2;
    if (d < best) {
      best = d;
      bi = i;
    }
  }
  const a = SPINE[Math.max(0, bi - 1)];
  const c = SPINE[Math.min(N_SPINE, bi + 1)];
  const tl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const t = [(c[0] - a[0]) / tl, (c[1] - a[1]) / tl];
  const belly = [t[1], -t[0]]; // forward for the rising body: the belly faces the leap direction
  const du = u - SPINE[bi][0];
  const dy = y - SPINE[bi][1];
  return { s: bi / N_SPINE, along: du * t[0] + dy * t[1], side: du * belly[0] + dy * belly[1] };
}

/** point on the spine at s pushed `k` metres out of the back (k = 0: on the back surface), plus the frame */
function backPoint(s, k) {
  const i = Math.round(s * N_SPINE);
  const a = SPINE[Math.max(0, i - 1)];
  const c = SPINE[Math.min(N_SPINE, i + 1)];
  const tl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const t = [(c[0] - a[0]) / tl, (c[1] - a[1]) / tl];
  const out = -(radius(s) + k);
  return { p: [SPINE[i][0] + t[1] * out, SPINE[i][1] - t[0] * out], t };
}
// dorsal fin: a tall triangle on the back (one cube thick), its tip swept back towards the tail
const FIN = (() => {
  const a = backPoint(0.38, -0.35).p;
  const c = backPoint(0.66, -0.35).p;
  const m = backPoint(0.47, 1.9);
  return [a, c, [m.p[0] - m.t[0] * 0.7, m.p[1] - m.t[1] * 0.7]];
})();
function inTri(u, y, [a, b, c]) {
  const d1 = (u - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (y - b[1]);
  const d2 = (u - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (y - c[1]);
  const d3 = (u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1]);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** colour index of the cube centred at (u, y above the plinth, w across), or null when empty */
function classify(u, y, w) {
  const { s, along, side } = project(u, y);
  const r = radius(s);
  const rw = 0.85 * r;
  const aw = Math.abs(w);
  let inBody = (side / r) ** 2 + (w / rw) ** 2 <= 1;
  if (s >= 1 && along > 0) inBody = (along / 0.55) ** 2 + (side / r) ** 2 + (w / rw) ** 2 <= 1; // round snout
  if (s <= 0 && along < 0) inBody = false;
  // tail flukes: a flat fan spread sideways at the bottom, one cube thick in the leap direction
  const fluke = y < 1.6 && Math.abs(u - SPINE[0][0]) < 0.3 && aw < 2.1 - 1.15 * y;
  const fin = aw < 0.2 && inTri(u, y, FIN);
  // pectoral fins: paddles below the mid-line behind the head, swept down and back towards the tail
  const e = (aw - rw * 0.8) / 1.1;
  const pec = e > 0 && e < 1 && side > 0.1 * r && side < 0.1 * r + 0.5 && s > 0.65 - 0.2 * e && s < 0.75 - 0.2 * e - 0.03 * e * e;
  if (!inBody && !fluke && !fin && !pec) return null;
  if (inBody) {
    if (side > 0.45 * r && s > 0.5 && aw < (s > 0.88 ? 0.8 : 0.62) * rw) return 'w'; // belly and chin
    if (s > 0.81 && s < 0.9 && aw > 0.5 * rw && side > -0.65 * r && side < 0.05 * r) return 'w'; // eye patch
    if (s > 0.18 && s < 0.32 && side > 0.15 * r && aw > 0.45 * rw) return 'w'; // flank patch
    if (s > 0.3 && s < 0.4 && side < -0.55 * r) return 'g'; // saddle behind the fin
  }
  return 'b';
}

/** voxel grid: Map "i,j,k" -> colour index; u = (i + 0.5) V, y = (j + 0.5) V, w = k V */
function voxels(cell) {
  const out = new Map();
  const n = Math.round(V / cell);
  for (let i = -8 * n; i <= 10 * n; i++) {
    for (let j = 0; j <= 21 * n; j++) {
      for (let k = -7 * n; k <= 7 * n; k++) {
        const c = classify((i + 0.5) * cell, (j + 0.5) * cell, k * cell);
        if (c) out.set(`${i},${j},${k}`, c);
      }
    }
  }
  return out;
}

let cacheNear = null;
let cacheFar = null;

function levels(ctx) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const sx of [-0.5, 0, 0.5]) {
    for (const sz of [-0.5, 0, 0.5]) {
      const h = ctx.heightAt(sx * PL.w, PL.cz + sz * PL.d);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { foot: lo - 0.6, top: hi + 0.3 };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const { foot, top } = levels(ctx);
  // plinth: a prism whose long sides are cut every 0.5 m, so the footing follows the whole slab
  const z0 = PL.cz - PL.d / 2;
  const z1 = PL.cz + PL.d / 2;
  const xs = Array.from({ length: 11 }, (_, i) => -PL.w / 2 + i * 0.5);
  const slab = [...xs.map((x) => [x, z0]), ...xs.slice().reverse().map((x) => [x, z1])];
  if (detailed) b.prism(slab, foot, top, PLINTH, { top: PLINTH_TOP });
  else b.box(0, foot, PL.cz, PL.w, top - foot, PL.d, PLINTH, { top: PLINTH_TOP });

  const cell = detailed ? V : V * 2;
  if (detailed && !cacheNear) cacheNear = voxels(V);
  if (!detailed && !cacheFar) cacheFar = voxels(V * 2);
  const cells = detailed ? cacheNear : cacheFar;
  const has = (i, j, k) => cells.has(`${i},${j},${k}`);
  for (const [key, c] of cells) {
    const [i, j, k] = key.split(',').map(Number);
    const pal = c === 'w' ? WHITE : c === 'g' ? GREY : BLACK;
    const color = detailed ? pal[(i + j + k) & 1] : pal[0];
    const em = c === 'w' && detailed ? { emissive: WHITE_GLOW } : {};
    const x0 = k * cell - cell / 2;
    const x1 = x0 + cell;
    const y0 = top + j * cell;
    const y1 = y0 + cell;
    const z1 = -i * cell;
    const z0 = z1 - cell;
    const q = (a, bb, cc, dd, out) => b.quad(a, bb, cc, dd, color, { out, ...em });
    if (!has(i, j + 1, k)) q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]);
    if (j > 0 && !has(i, j - 1, k)) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
    if (!has(i, j, k + 1)) q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
    if (!has(i, j, k - 1)) q([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0]);
    if (!has(i + 1, j, k)) q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]);
    if (!has(i - 1, j, k)) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  }
  b.bakeAO({ ground: top, height: 2.5, base: 0.85 });
  b.ao = false;
  if (detailed) {
    // ground floods on the plaza in front of and behind the sculpture
    b.light(0, top + 0.4, -3.6, FLOOD, 3.5);
    b.light(2.2, top + 0.4, 1.4, FLOOD, 3);
    b.light(-2.2, top + 0.4, 1.4, FLOOD, 3);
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
  return boxCollider(0, PL.cz, PL.w, PL.d, l.foot, l.top + 3);
}

export const beacon = { x: 0, y: 11, z: -2 };
