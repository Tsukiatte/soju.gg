// Procedural sprite atlas for the particle system (PS2-style chunky sprites).
//
// Pure + deterministic: buildAtlasPixels() uses only integer hashes and Math, no canvas and no
// three import, so the same bytes come out in every browser, in workers and in Node (PNG export).
//
// Layout: ATLAS_SIZE x ATLAS_SIZE RGBA8, ATLAS_GRID x ATLAS_GRID cells. Row 0 of the data is v = 0
// (texture flipY = false); cell f sits at column f % GRID, row floor(f / GRID).
// Channels are DATA, not colour:
//   R = shade     multiplies the particle colour (baked volume / outline shading)
//   G = hot       adds white (flame cores, spark centres, glints)
//   B = shade     (copy of R so an exported PNG looks sensible)
//   A = coverage
//
// Public surface:
//   ATLAS_SIZE, ATLAS_GRID, FRAME            frame ids
//   buildAtlasPixels() -> { width, height, data: Uint8Array }
//   createAtlasTexture(THREE) -> THREE.DataTexture (cached per call site; caller disposes)

export const ATLAS_SIZE = 256;
export const ATLAS_GRID = 4;

export const FRAME = Object.freeze({
  PUFF_A: 0, // lumpy smoke puffs (three variants)
  PUFF_B: 1,
  PUFF_C: 2,
  CLOD: 3, // cluster of hard dirt chunks
  SPARK: 4, // hot dot (stretched along velocity for sparks)
  GLINT: 5, // four-point sparkle (glass, shimmer)
  FLAME_A: 6,
  FLAME_B: 7,
  STAR: 8, // chunky outlined five-point star
  CONFETTI: 9, // folded paper rectangle
  CHIP: 10, // angular debris shard
  RING: 11, // thin ring (shockwaves, rain ripples)
  LEAF: 12, // leaf / petal
  DROP: 13, // water droplet cluster
  GLOW: 14, // wide soft glow
  MIST: 15, // grainy spray puff (water spray, snow powder)
});

const CELL = ATLAS_SIZE / ATLAS_GRID;
const MARGIN = 3 / (CELL / 2); // shapes are fully transparent this close to the cell border (mip bleeding)

// ------------------------------------------------------------------------------------ helpers
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
function hash(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Smooth value noise, period-free, ~1 feature per unit. */
function vnoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
const fbm = (x, y, seed) => 0.6 * vnoise(x, y, seed) + 0.3 * vnoise(x * 2.1, y * 2.1, seed + 7) + 0.1 * vnoise(x * 4.3, y * 4.3, seed + 13);
/** Keeps every shape inside the cell: 1 in the middle, 0 at the border. */
const border = (x, y) => sstep(1.0, 1.0 - MARGIN * 2, Math.max(Math.abs(x), Math.abs(y)));

// Each painter gets x, y in [-1, 1] (y up) and writes out[0..2] = shade, hot, alpha (all 0..1).
function puff(seed) {
  return (x, y, out) => {
    const r = Math.hypot(x, y);
    const n = fbm(x * 2.2 + 11, y * 2.2 + 5, seed);
    const edge = r + (n - 0.5) * 0.55;
    const a = sstep(0.86, 0.3, edge) * (0.82 + 0.18 * vnoise(x * 5, y * 5, seed + 3));
    // fake volume: lit from the upper left, darker underneath
    const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, r * r)));
    const l = clamp01(-0.35 * x + 0.62 * y + 0.7 * nz);
    out[0] = 0.66 + 0.34 * l - 0.1 * (1 - n);
    out[1] = 0;
    out[2] = a;
  };
}
function clods(x, y, out) {
  let a = 0;
  let shade = 0;
  for (let i = 0; i < 6; i++) {
    const cx = (hash(i, 1, 91) - 0.5) * 1.3;
    const cy = (hash(i, 2, 91) - 0.5) * 1.3;
    const rad = 0.12 + 0.13 * hash(i, 3, 91);
    // squarish chunk: mix of circle and box distance
    const dx = Math.abs(x - cx);
    const dy = Math.abs(y - cy);
    const d = 0.5 * Math.hypot(dx, dy) + 0.5 * Math.max(dx, dy);
    const k = sstep(rad, rad - 0.05, d);
    if (k > a) {
      a = k;
      shade = 0.6 + 0.4 * hash(i, 4, 91) + 0.25 * (y - cy) / rad * 0.3;
    }
  }
  out[0] = clamp01(shade);
  out[1] = 0;
  out[2] = a;
}
function spark(x, y, out) {
  const r2 = x * x + y * y;
  out[0] = 1;
  out[1] = Math.exp(-r2 * 9);
  out[2] = clamp01(1.25 * Math.exp(-r2 * 4.2) - 0.02);
}
function glint(x, y, out) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const armX = Math.exp(-ay * 14) * Math.pow(Math.max(0, 1 - ax / 0.92), 1.6);
  const armY = Math.exp(-ax * 14) * Math.pow(Math.max(0, 1 - ay / 0.92), 1.6);
  const core = Math.exp(-(x * x + y * y) * 22);
  const a = clamp01(Math.max(armX, armY) + core);
  out[0] = 1;
  out[1] = clamp01(core * 1.2 + 0.5 * Math.max(armX, armY));
  out[2] = a;
}
function flame(seed) {
  return (x, y, out) => {
    // teardrop: wide and round at the bottom (y = -0.75), pointed at the top
    const h = clamp01((y + 0.8) / 1.65); // 0 bottom .. 1 tip
    const wob = (fbm(x * 2.5 + 3, y * 2.0 - 9, seed) - 0.5) * 0.3 * (0.3 + h);
    const half = 0.62 * Math.pow(1 - h, 0.7) * sstep(0, 0.16, h + 0.06) + 0.001;
    const d = Math.abs(x + wob) / half;
    const body = sstep(1.0, 0.45, d) * sstep(1.0, 0.86, h) * sstep(-0.86, -0.7, y);
    out[0] = 1;
    out[1] = clamp01(sstep(0.75, 0.1, d) * sstep(0.7, 0.05, h) * 0.95);
    out[2] = body;
  };
}
function star(x, y, out) {
  // five-point star: radius of the outline as a function of the angle
  const ang = Math.atan2(x, y); // 0 = up
  const seg = (Math.PI * 2) / 5;
  let a = ((ang % seg) + seg) % seg;
  a = Math.abs(a - seg / 2); // 0 at the inner corner .. seg/2 at the tip
  const R = 0.86;
  const r0 = 0.4; // inner radius
  // line between tip (angle seg/2, radius R) and inner corner (angle 0, radius r0)
  const tipX = R * Math.sin(seg / 2);
  const tipY = R * Math.cos(seg / 2);
  const px = Math.hypot(x, y) * Math.sin(a);
  const py = Math.hypot(x, y) * Math.cos(a);
  const ex = tipX;
  const ey = tipY - r0;
  const len = Math.hypot(ex, ey);
  const dist = ((px - 0) * ey - (py - r0) * ex) / len; // signed distance to the edge (inside < 0)
  const fill = sstep(0.03, -0.03, dist);
  const rim = sstep(-0.16, -0.05, dist); // darker towards the outline
  out[0] = 1 - 0.5 * rim;
  out[1] = 0.55 * Math.exp(-((x + 0.12) * (x + 0.12) + (y - 0.14) * (y - 0.14)) * 14);
  out[2] = fill;
}
function confetti(x, y, out) {
  const dx = Math.abs(x) - 0.74;
  const dy = Math.abs(y) - 0.46;
  const d = Math.max(dx, dy);
  out[0] = y > 0.02 * Math.sin(x * 6) ? 1 : 0.68; // a fold line
  out[1] = 0;
  out[2] = sstep(0.03, -0.03, d);
}
function chip(x, y, out) {
  // convex shard from four half-planes
  const e1 = 0.8 * x + 0.6 * y - 0.5;
  const e2 = -0.95 * x + 0.3 * y - 0.55;
  const e3 = 0.2 * x - 0.98 * y - 0.45;
  const e4 = -0.5 * x + 0.86 * y - 0.62;
  const d = Math.max(e1, e2, e3, e4);
  out[0] = x * 0.6 + y * 0.5 > -0.05 ? 1 : 0.62; // two facets
  out[1] = 0;
  out[2] = sstep(0.03, -0.03, d);
}
function ring(x, y, out) {
  const r = Math.hypot(x, y);
  const band = Math.exp(-Math.pow((r - 0.76) / 0.075, 2));
  const inner = 0.22 * sstep(0.35, 0.76, r) * sstep(0.8, 0.74, r); // faint fill behind the front
  out[0] = 1;
  out[1] = band * 0.6;
  out[2] = clamp01(band + inner);
}
function leaf(x, y, out) {
  // almond: intersection of two discs, long axis along y
  const d = Math.max(Math.hypot(x - 0.52, y) - 0.98, Math.hypot(x + 0.52, y) - 0.98);
  const vein = Math.exp(-Math.abs(x) * 16);
  out[0] = clamp01(0.82 + 0.18 * (x > 0 ? 1 : 0) - 0.3 * vein);
  out[1] = 0;
  out[2] = sstep(0.03, -0.03, d) * sstep(0.9, 0.84, Math.abs(y));
}
function drops(x, y, out) {
  let a = 0;
  let hot = 0;
  for (let i = 0; i < 7; i++) {
    const cx = (hash(i, 5, 57) - 0.5) * 1.35;
    const cy = (hash(i, 6, 57) - 0.5) * 1.35;
    const rad = 0.09 + 0.14 * hash(i, 7, 57);
    const d = Math.hypot(x - cx, y - cy);
    a = Math.max(a, sstep(rad, rad * 0.45, d));
    hot = Math.max(hot, 0.5 * sstep(rad * 0.5, 0, Math.hypot(x - cx + rad * 0.25, y - cy - rad * 0.25)));
  }
  out[0] = 1;
  out[1] = hot;
  out[2] = a;
}
function glow(x, y, out) {
  const r = Math.min(1, Math.hypot(x, y) / 0.94);
  const k = 1 - r;
  out[0] = 1;
  out[1] = 0.6 * k * k * k * k;
  out[2] = k * k;
}
function mist(x, y, out) {
  const r = Math.hypot(x, y);
  const n = fbm(x * 2 + 40, y * 2 + 17, 23);
  const grain = 0.55 + 0.45 * vnoise(x * 11, y * 11, 77);
  out[0] = 0.85 + 0.15 * n;
  out[1] = 0;
  out[2] = sstep(0.9, 0.25, r + (n - 0.5) * 0.5) * grain;
}

const PAINTERS = [
  puff(1), puff(2), puff(3), clods,
  spark, glint, flame(4), flame(5),
  star, confetti, chip, ring,
  leaf, drops, glow, mist,
];

/** Deterministic RGBA8 pixels of the atlas (2x2 supersampled). */
export function buildAtlasPixels() {
  const data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const out = [0, 0, 0];
  const SS = 2;
  for (let f = 0; f < PAINTERS.length; f++) {
    const paint = PAINTERS[f];
    const cx = (f % ATLAS_GRID) * CELL;
    const cy = Math.floor(f / ATLAS_GRID) * CELL;
    for (let py = 0; py < CELL; py++) {
      for (let px = 0; px < CELL; px++) {
        let shade = 0;
        let hot = 0;
        let alpha = 0;
        for (let sy = 0; sy < SS; sy++) {
          for (let sx = 0; sx < SS; sx++) {
            const x = ((px + (sx + 0.5) / SS) / CELL) * 2 - 1;
            const y = ((py + (sy + 0.5) / SS) / CELL) * 2 - 1;
            paint(x, y, out);
            const a = clamp01(out[2]) * border(x, y);
            shade += clamp01(out[0]) * a;
            hot += clamp01(out[1]) * a;
            alpha += a;
          }
        }
        const o = ((cy + py) * ATLAS_SIZE + cx + px) * 4;
        // shade / hot are stored un-premultiplied (average weighted by coverage) so bilinear
        // filtering never drags dark fringes in from empty texels
        const inv = alpha > 1e-5 ? 1 / alpha : 0;
        const s = alpha > 1e-5 ? shade * inv : 1;
        data[o] = Math.round(s * 255);
        data[o + 1] = Math.round(hot * inv * 255);
        data[o + 2] = data[o];
        data[o + 3] = Math.round((alpha / (SS * SS)) * 255);
      }
    }
  }
  return { width: ATLAS_SIZE, height: ATLAS_SIZE, data };
}

/** Atlas as a mip-mapped, bilinear DataTexture (data, not colour: NoColorSpace). */
export function createAtlasTexture(THREE) {
  const { width, height, data } = buildAtlasPixels();
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'fx-atlas';
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
