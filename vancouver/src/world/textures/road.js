// Procedural road detail texture. Pure ES module (no three, no DOM): returns raw RGBA bytes so the
// page can wrap them in a DataTexture and the export tool can write a PNG.
//
//   makeRoadDetail(size = 128) -> { size, data: Uint8Array(size*size*4) }   (tileable in both axes)
//     R  fine aggregate grain            (sampled every ~6 m: asphalt / concrete speckle, paint wear)
//     G  soft blotches, 2 octaves        (sampled every ~50 m: tonal patches, puddles when wet)
//     B  cracks and tar seams            (255 = intact, darker along thin wandering lines)
//     A  paving-stone pattern            (running bond: per-stone tone, dark joints)
// Deterministic (fixed seed) so every client and every export produces the same pixels.

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise: `cells` lattice cells across the texture. */
function valueNoise(size, cells, rnd) {
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const y0 = Math.floor(fy), ty = fy - y0;
    const sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const x0 = Math.floor(fx), tx = fx - x0;
      const sx = tx * tx * (3 - 2 * tx);
      const a = lat[(y0 % cells) * cells + (x0 % cells)];
      const b = lat[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = lat[((y0 + 1) % cells) * cells + (x0 % cells)];
      const d = lat[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
  }
  return out;
}

export function makeRoadDetail(size = 128) {
  const rnd = mulberry(0x5eed0ad);
  const data = new Uint8Array(size * size * 4);
  const n = size * size;

  // R: grain = white noise softened with one tileable 3x3 blur pass, plus sparse light stones
  const white = new Float32Array(n);
  for (let i = 0; i < n; i++) white[i] = rnd();
  const wrap = (v) => (v + size) % size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += white[wrap(y + dy) * size + wrap(x + dx)];
      let v = 0.5 + (white[y * size + x] - 0.5) * 0.75 + (s / 9 - 0.5) * 0.9;
      if (white[y * size + x] > 0.975) v += 0.3;
      data[(y * size + x) * 4] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }

  // G: blotches
  const n1 = valueNoise(size, 4, rnd);
  const n2 = valueNoise(size, 9, rnd);
  for (let i = 0; i < n; i++) data[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, n1[i] * 0.65 + n2[i] * 0.35)) * 255);

  // B: cracks = wandering one-pixel lines, slightly feathered
  const crack = new Float32Array(n).fill(1);
  for (let c = 0; c < 7; c++) {
    let x = rnd() * size, y = rnd() * size;
    let ang = rnd() * Math.PI * 2;
    const steps = 40 + Math.floor(rnd() * 90);
    for (let s = 0; s < steps; s++) {
      ang += (rnd() - 0.5) * 0.7;
      x += Math.cos(ang);
      y += Math.sin(ang);
      const xi = wrap(Math.round(x)), yi = wrap(Math.round(y));
      crack[yi * size + xi] = Math.min(crack[yi * size + xi], 0.25);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = wrap(yi + dy) * size + wrap(xi + dx);
        crack[k] = Math.min(crack[k], 0.72);
      }
    }
  }
  for (let i = 0; i < n; i++) data[i * 4 + 2] = Math.round(crack[i] * 255);

  // A: paving stones, running bond. 8 courses x 4 stones per tile.
  const courses = 8, perRow = 4;
  const ch = size / courses, cw = size / perRow;
  const tone = new Float32Array(courses * perRow);
  for (let i = 0; i < tone.length; i++) tone[i] = 0.78 + rnd() * 0.22;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / ch);
    const fy = y - row * ch;
    for (let x = 0; x < size; x++) {
      const xs = (x + (row & 1) * cw * 0.5) % size;
      const col = Math.floor(xs / cw);
      const fxp = xs - col * cw;
      const joint = fy < 1 || fxp < 1;
      data[(y * size + x) * 4 + 3] = Math.round((joint ? 0.42 : tone[row * perRow + col]) * 255);
    }
  }
  return { size, data };
}
