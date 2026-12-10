// Procedural ground textures + land-class look-up tables (pure ES module: no three, no DOM).
//
// Public surface:
//   DETAIL_CHANNELS            names of the 8 greyscale detail patterns (order = weight order)
//   makeDetailTextures(size)   -> { size, a: Uint8Array RGBA, b: Uint8Array RGBA }
//                                 a = grass, forest floor, farmland rows, sand   (R,G,B,A)
//                                 b = rock, snow, urban concrete, industrial gravel
//                                 every channel tiles seamlessly and has mean 0.5 (shader does albedo * 2 * d)
//   makeRippleTexture(size)    -> { size, data: Uint8Array RGBA }  four tileable wave fields for water
//   LC_PALETTE                 Uint8Array[16*3] sRGB ground colour per land class (fallback when no basemap)
//   LC_DETAIL                  Float32Array[16*8] detail-pattern weights per land class
//   LC_NATURAL                 Uint8Array[16] 1 where procedural alpine rock / snow may replace the class
//   ROCK_RGB, SNOW_RGB         sRGB colours of the procedural alpine bands
// Everything is deterministic (seeded) so the textures can also be exported as PNG by Node tools.

export const DETAIL_CHANNELS = ['grass', 'forest', 'farm', 'sand', 'rock', 'snow', 'concrete', 'gravel'];

export const ROCK_RGB = [126, 122, 118];
export const SNOW_RGB = [238, 243, 250];

// sRGB, indexed by land class id (docs/ARCHITECTURE.md 2.1)
export const LC_PALETTE = new Uint8Array([
  112, 132, 92, // 0 void / unknown
  150, 142, 112, // 1 sea-level water: the visible part is the wet shore slope
  52, 98, 128, // 2 fresh water
  150, 146, 138, // 3 urban
  118, 146, 96, // 4 residential
  98, 160, 72, // 5 grass / park
  44, 88, 52, // 6 forest
  160, 166, 88, // 7 farmland
  212, 196, 142, // 8 sand / beach
  132, 128, 122, // 9 bare rock
  238, 243, 250, // 10 snow
  140, 136, 132, // 11 industrial
  88, 172, 78, // 12 golf / pitch
  104, 136, 90, // 13 wetland
  152, 152, 148, // 14 airport apron
  92, 124, 68, // 15 shrub
]);

// rows: class, columns: grass, forest, farm, sand, rock, snow, concrete, gravel
export const LC_DETAIL = new Float32Array([
  0, 0, 0, 0, 0, 0, 0, 0, // 0 void
  0, 0, 0, 1, 0, 0, 0, 0, // 1 sea (shore slope)
  0, 0, 0, 0, 0, 0, 0, 0, // 2 fresh water
  0, 0, 0, 0, 0, 0, 1, 0, // 3 urban
  0.7, 0, 0, 0, 0, 0, 0.3, 0, // 4 residential
  1, 0, 0, 0, 0, 0, 0, 0, // 5 grass
  0, 1, 0, 0, 0, 0, 0, 0, // 6 forest
  0, 0, 1, 0, 0, 0, 0, 0, // 7 farmland
  0, 0, 0, 1, 0, 0, 0, 0, // 8 sand
  0, 0, 0, 0, 1, 0, 0, 0, // 9 rock
  0, 0, 0, 0, 0, 1, 0, 0, // 10 snow
  0, 0, 0, 0, 0, 0, 0.3, 0.7, // 11 industrial
  1, 0, 0, 0, 0, 0, 0, 0, // 12 pitch
  0.7, 0.3, 0, 0, 0, 0, 0, 0, // 13 wetland
  0, 0, 0, 0, 0, 0, 1, 0, // 14 airport
  0.5, 0.5, 0, 0, 0, 0, 0, 0, // 15 shrub
]);

export const LC_NATURAL = new Uint8Array([1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1]);

// ---------------------------------------------------------------------------------------------
// noise helpers (all tile seamlessly over [0, size))

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise on an fx × fy lattice, smoothstep interpolated. Values 0..1. */
function valueNoise(size, fx, fy, seed) {
  const r = mulberry(seed);
  const lat = new Float32Array(fx * fy);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * fy;
    const y0 = Math.floor(v);
    const y1 = (y0 + 1) % fy;
    let ty = v - y0;
    ty = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < size; x++) {
      const u = (x / size) * fx;
      const x0 = Math.floor(u);
      const x1 = (x0 + 1) % fx;
      let tx = u - x0;
      tx = tx * tx * (3 - 2 * tx);
      const a = lat[y0 * fx + x0];
      const b = lat[y0 * fx + x1];
      const c = lat[y1 * fx + x0];
      const d = lat[y1 * fx + x1];
      out[y * size + x] = a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty;
    }
  }
  return out;
}

function fbm(size, fx, fy, octaves, seed) {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise(size, Math.min(fx << o, size), Math.min(fy << o, size), seed + o * 101);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Tileable Voronoi: f1 = distance to the nearest site, edge = f2 - f1 (both in cell units). */
function voronoi(size, cells, seed) {
  const r = mulberry(seed);
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let i = 0; i < px.length; i++) {
    px[i] = r();
    py[i] = r();
  }
  const f1 = new Float32Array(size * size);
  const edge = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * cells;
    const cy = Math.floor(v);
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells;
      const cx = Math.floor(u);
      let d1 = 9;
      let d2 = 9;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox;
          const gy = cy + oy;
          const k = ((gy + cells) % cells) * cells + ((gx + cells) % cells);
          const ddx = gx + px[k] - u;
          const ddy = gy + py[k] - v;
          const d = Math.sqrt(ddx * ddx + ddy * ddy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) d2 = d;
        }
      }
      f1[y * size + x] = d1;
      edge[y * size + x] = d2 - d1;
    }
  }
  return { f1, edge };
}

const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Write pattern n (any range) into channel ch of rgba with mean 0.5 and the given contrast. */
function writeChannel(rgba, ch, n, contrast) {
  let mean = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n.length; i++) {
    mean += n[i];
    if (n[i] < lo) lo = n[i];
    if (n[i] > hi) hi = n[i];
  }
  mean /= n.length;
  const span = Math.max(hi - mean, mean - lo, 1e-6);
  for (let i = 0; i < n.length; i++) {
    const v = 0.5 + ((n[i] - mean) / span) * contrast;
    rgba[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
}

export function makeDetailTextures(size = 128) {
  const a = new Uint8Array(size * size * 4);
  const b = new Uint8Array(size * size * 4);
  const N = size * size;
  const p = new Float32Array(N);
  const TAU = Math.PI * 2;

  // grass: short blades (stretched noise) over soft mottling
  {
    const blades = valueNoise(size, size / 2, size / 8, 11);
    const fine = valueNoise(size, size / 2, size / 2, 12);
    const mott = fbm(size, 4, 4, 3, 13);
    for (let i = 0; i < N; i++) p[i] = blades[i] * 0.5 + fine[i] * 0.2 + mott[i] * 0.6;
    writeChannel(a, 0, p, 0.3);
  }
  // forest floor: dark blotches, needles and twigs
  {
    const blot = fbm(size, 5, 5, 4, 21);
    const speck = valueNoise(size, size / 2, size / 2, 22);
    const twig = valueNoise(size, size / 16, size / 2, 23);
    for (let i = 0; i < N; i++) {
      p[i] = blot[i] * 0.9 + (speck[i] > 0.78 ? 0.35 : 0) - (twig[i] > 0.8 ? 0.3 : 0) + speck[i] * 0.2;
    }
    writeChannel(a, 1, p, 0.36);
  }
  // farmland: furrows running along v (north-south), 6 per tile
  {
    const n1 = fbm(size, 8, 8, 3, 31);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        p[i] = Math.sin((x / size) * TAU * 6 + (n1[i] - 0.5) * 1.2) * 0.5 + n1[i] * 0.5;
      }
    }
    writeChannel(a, 2, p, 0.26);
  }
  // sand: fine grain with gentle wind ripples
  {
    const grain = valueNoise(size, size / 2, size / 2, 41);
    const soft = fbm(size, 3, 3, 2, 42);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const rip = Math.sin((y / size) * TAU * 5 + Math.sin((x / size) * TAU) * 1.3);
        p[i] = grain[i] * 0.5 + soft[i] * 0.4 + rip * 0.14;
      }
    }
    writeChannel(a, 3, p, 0.16);
  }
  // rock: slanted strata and rough facets, a few fine cracks
  {
    const vor = voronoi(size, 7, 51);
    const rough = fbm(size, 8, 8, 4, 52);
    const strata = valueNoise(size, 3, 20, 53);
    const tone = valueNoise(size, 5, 5, 54);
    for (let i = 0; i < N; i++) {
      p[i] = rough[i] * 0.7 + strata[i] * 0.45 + tone[i] * 0.3 + sstep(0.0, 0.05, vor.edge[i]) * 0.2;
    }
    writeChannel(b, 0, p, 0.34);
  }
  // snow: soft drifts, a few sparkles
  {
    const drift = fbm(size, 3, 3, 3, 61);
    const spark = valueNoise(size, size / 2, size / 2, 62);
    for (let i = 0; i < N; i++) p[i] = drift[i] + (spark[i] > 0.93 ? 0.6 : 0);
    writeChannel(b, 1, p, 0.1);
  }
  // urban concrete: 2 m slabs with expansion joints and stains
  {
    const speck = valueNoise(size, size / 2, size / 2, 71);
    const stain = fbm(size, 4, 4, 3, 72);
    const slab = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const joint = x % slab < 2 || y % slab < 2 ? 1 : 0;
        p[i] = speck[i] * 0.35 + stain[i] * 0.5 - joint * 0.55;
      }
    }
    writeChannel(b, 2, p, 0.2);
  }
  // industrial gravel: pebbles
  {
    const vor = voronoi(size, 22, 81);
    const tone = valueNoise(size, 22, 22, 82);
    const dirt = fbm(size, 4, 4, 2, 83);
    for (let i = 0; i < N; i++) p[i] = (1 - sstep(0.0, 0.6, vor.f1[i])) * 0.5 + tone[i] * 0.4 + dirt[i] * 0.4;
    writeChannel(b, 3, p, 0.3);
  }
  return { size, a, b };
}

/** Four tileable wave fields (sums of integer-frequency sinusoids), mean 0.5. */
export function makeRippleTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const p = new Float32Array(size * size);
  const TAU = Math.PI * 2;
  for (let ch = 0; ch < 4; ch++) {
    const r = mulberry(900 + ch * 17);
    const waves = [];
    for (let k = 0; k < 11; k++) {
      let fx = 0;
      let fy = 0;
      while (fx * fx + fy * fy < 2 || fx * fx + fy * fy > 40) {
        fx = Math.round((r() * 2 - 1) * 6);
        fy = Math.round((r() * 2 - 1) * 6);
      }
      waves.push([fx, fy, r() * TAU, 1 / Math.sqrt(fx * fx + fy * fy)]);
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let s = 0;
        for (let k = 0; k < waves.length; k++) {
          const w = waves[k];
          s += Math.cos(((w[0] * x + w[1] * y) / size) * TAU + w[2]) * w[3];
        }
        p[y * size + x] = s;
      }
    }
    writeChannel(data, ch, p, 0.48);
  }
  return { size, data };
}
