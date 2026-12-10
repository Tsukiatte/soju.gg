// Deterministic tiling noise for the sky's cloud layers.
// Pure ES module: no three, no DOM, typed arrays out (usable from Node export tools and workers).
//
//   makeCloudPixels(size = 128, seed = 1) -> Uint8Array RGBA (size * size * 4), tiles in both axes
//     R  cumulus  soft billowy fBm            (cloud layer A density, moon maria)
//     G  cirrus   fBm stretched 4:1 along u   (cloud layer B density: streaky high cloud)
//     B  detail   fine fBm                    (edge erosion)
//     A  255
// Every channel is stretched to the full 0..255 range so the shader thresholds are predictable.

function hash(ix, iy, s) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a, n) => ((a % n) + n) % n;

/** Periodic gradient (Perlin) noise, period (px, py) lattice cells. Returns roughly -0.7..0.7. */
function gnoise(x, y, px, py, s) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const xa = mod(x0, px);
  const xb = (xa + 1) % px;
  const ya = mod(y0, py);
  const yb = (ya + 1) % py;
  const g = (ix, iy, dx, dy) => {
    const a = hash(ix, iy, s) * 6.283185307;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const ux = fade(fx);
  const uy = fade(fy);
  const n00 = g(xa, ya, fx, fy);
  const n10 = g(xb, ya, fx - 1, fy);
  const n01 = g(xa, yb, fx, fy - 1);
  const n11 = g(xb, yb, fx - 1, fy - 1);
  const a = n00 + (n10 - n00) * ux;
  const b = n01 + (n11 - n01) * ux;
  return a + (b - a) * uy;
}

/** Tiling fBm over u,v in [0,1). (px, py) = lattice period of the first octave. */
function fbm(u, v, px, py, octaves, gain, s) {
  let amp = 1;
  let sum = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * gnoise(u * px, v * py, px, py, s + o * 31);
    amp *= gain;
    px *= 2;
    py *= 2;
  }
  return sum;
}

export function makeCloudPixels(size = 128, seed = 1) {
  const n = size * size;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let j = 0; j < size; j++) {
    const v = j / size;
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const k = j * size + i;
      // gentle domain warp makes the cumulus puffier (still tiles: the warp itself is periodic)
      const wx = gnoise(u * 4, v * 4, 4, 4, seed + 101) * 0.06;
      const wy = gnoise(u * 4, v * 4, 4, 4, seed + 202) * 0.06;
      ch[0][k] = fbm(u + wx, v + wy, 3, 3, 5, 0.52, seed);
      ch[1][k] = fbm(u, v + wx * 0.5, 2, 8, 4, 0.55, seed + 500);
      ch[2][k] = fbm(u, v, 12, 12, 3, 0.6, seed + 900);
    }
  }
  const out = new Uint8Array(n * 4);
  for (let c = 0; c < 3; c++) {
    let lo = Infinity;
    let hi = -Infinity;
    const a = ch[c];
    for (let k = 0; k < n; k++) {
      if (a[k] < lo) lo = a[k];
      if (a[k] > hi) hi = a[k];
    }
    const sc = 255 / (hi - lo || 1);
    for (let k = 0; k < n; k++) out[k * 4 + c] = Math.round((a[k] - lo) * sc);
  }
  for (let k = 0; k < n; k++) out[k * 4 + 3] = 255;
  return out;
}
