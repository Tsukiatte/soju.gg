// Procedural facade + roof texture layers for the building atlas (one DataArrayTexture).
// Pure deterministic ES module: no three, no DOM — also usable from Node (PNG export).
//
// Public surface:
//   TEX_SIZE (default pixels per layer), LAYER (name -> index), LAYER_NAMES, LAYER_COUNT
//   generateLayer(index, size = TEX_SIZE) -> Uint8Array(size*size*4)   sRGB RGBA
//   generateAtlas(size = TEX_SIZE) -> { data: Uint8Array, size, layers }  layers stacked in index order
//
// Conventions (the building shader and mesher rely on them):
//   * Row 0 is the BOTTOM of the image (v = 0), matching DataArrayTexture with flipY = false.
//     Flip rows when writing a PNG.
//   * A wall layer is exactly ONE window bay wide and ONE floor tall (u = bays, v = floors).
//   * Alpha is the GLASS mask: 255 = window glass (sky reflection by day, may light up at night),
//     0 = opaque wall. In-between values are partly reflective / dimly lit (spandrel glass, garages).
//   * Column 0 and row 0 of every wall layer are wall/frame, never clear glass: the mesher parks
//     the u coordinate of walls too short for a window there, and the shader clamps v to the bottom
//     rows for the part of a wall that is below the ground line.
//   * Siding / stucco / roof layers are painted light and neutral; the per-building tint colours them.

export const TEX_SIZE = 64;

export const LAYER_NAMES = [
  'GLASS_A', // blue-green curtain wall with spandrel band
  'GLASS_B', // teal curtain wall with strong vertical fins
  'GLASS_C', // condo tower: pale green glass, white slab edges, glass balconies
  'GLASS_D', // dark blue-black office glass
  'CONCRETE_RIBBON', // concrete office with ribbon windows
  'BRICK', // brick with punched windows
  'STUCCO', // stucco walk-up apartments with balconies
  'WOOD_A', // horizontal wood siding with a sash window
  'WOOD_B', // board-and-batten siding with a small window
  'SIDING', // plain siding, no window (garages, sheds, short walls)
  'STOREFRONT', // retail ground floor: display glass, sign band
  'CORRUGATED', // corrugated metal warehouse wall
  'PARKING', // parking garage: concrete spandrel + dark open deck
  'PODIUM', // plain concrete panels
  'CIVIC', // stone with tall windows
  'GREENHOUSE', // glasshouse panes with white frames
  'ROOF_GRAVEL', // flat roof ballast
  'SHINGLE_GREY', // asphalt shingles
  'SHINGLE_BROWN',
  'SHINGLE_RED',
  'ROOF_METAL', // standing-seam metal
  'MECH', // louvred roof-top plant
];
export const LAYER = Object.freeze(Object.fromEntries(LAYER_NAMES.map((n, i) => [n, i])));
export const LAYER_COUNT = LAYER_NAMES.length;

const DESIGN = 64; // generators are written against a 64x64 grid and scaled to `size`

function hashPx(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tiny software painter over an RGBA byte array; coordinates in design units, y up. */
function painter(size) {
  const px = new Uint8ClampedArray(size * size * 4); // clamped: generators pass fractional / out-of-range values
  const k = size / DESIGN;
  const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const span = (a, b) => [Math.max(0, Math.round(a * k)), Math.min(size, Math.round(b * k))];
  return {
    px,
    size,
    rect(x0, y0, x1, y1, c, a = 0) {
      const [X0, X1] = span(x0, x1);
      const [Y0, Y1] = span(y0, y1);
      for (let y = Y0; y < Y1; y++) {
        for (let x = X0; x < X1; x++) {
          const i = (y * size + x) * 4;
          px[i] = c[0];
          px[i + 1] = c[1];
          px[i + 2] = c[2];
          px[i + 3] = a;
        }
      }
    },
    fill(c, a = 0) {
      this.rect(0, 0, DESIGN, DESIGN, c, a);
    },
    /** multiply rgb by a vertical gradient f0 (bottom) .. f1 (top) inside the rect */
    shade(x0, y0, x1, y1, f0, f1) {
      const [X0, X1] = span(x0, x1);
      const [Y0, Y1] = span(y0, y1);
      for (let y = Y0; y < Y1; y++) {
        const f = f0 + ((f1 - f0) * (y - Y0)) / Math.max(1, Y1 - Y0 - 1);
        for (let x = X0; x < X1; x++) {
          const i = (y * size + x) * 4;
          px[i] = clampByte(px[i] * f);
          px[i + 1] = clampByte(px[i + 1] * f);
          px[i + 2] = clampByte(px[i + 2] * f);
        }
      }
    },
    /** per-pixel luminance noise of +-amount (0..255) inside the rect */
    noise(amount, seed, x0 = 0, y0 = 0, x1 = DESIGN, y1 = DESIGN) {
      const [X0, X1] = span(x0, x1);
      const [Y0, Y1] = span(y0, y1);
      for (let y = Y0; y < Y1; y++) {
        for (let x = X0; x < X1; x++) {
          const i = (y * size + x) * 4;
          const n = (hashPx(x, y, seed) - 0.5) * 2 * amount;
          px[i] = clampByte(px[i] + n);
          px[i + 1] = clampByte(px[i + 1] + n);
          px[i + 2] = clampByte(px[i + 2] + n);
        }
      }
    },
  };
}

const GLASS = 255;

function curtain(p, glass, spandrel, frame, opts = {}) {
  const sp = opts.spandrelH ?? 11;
  p.fill(glass, GLASS);
  p.shade(0, sp, 64, 64, 0.8, 1.14); // brighter towards the top of each pane: fake sky gradient
  p.rect(0, 0, 64, sp, spandrel, opts.spandrelGlass ?? 96);
  p.rect(0, sp, 64, sp + 2, frame);
  p.rect(0, 62, 64, 64, frame);
  p.rect(0, 0, opts.fin ?? 2, 64, frame);
  for (const x of opts.mullions ?? [32]) p.rect(x - 1, sp + 2, x + 1, 62, opts.mullion ?? frame);
}

function window_(p, x0, y0, x1, y1, frame, glass, opts = {}) {
  p.rect(x0 - 2, y0 - 2, x1 + 2, y1 + 2, frame);
  p.rect(x0, y0, x1, y1, glass, GLASS);
  p.shade(x0, y0, x1, y1, 0.82, 1.12);
  if (opts.cross !== false) {
    const mx = (x0 + x1) / 2;
    p.rect(mx - 0.5, y0, mx + 0.5, y1, frame);
  }
  if (opts.sash) {
    const my = (y0 + y1) / 2;
    p.rect(x0, my - 0.5, x1, my + 0.5, frame);
  }
  if (opts.sill) p.rect(x0 - 4, y0 - 4, x1 + 4, y0 - 2, opts.sill);
}

function siding(p, base, plank, seed) {
  p.fill(base);
  for (let y = 0; y < 64; y += plank) p.rect(0, y, 64, y + 1, [base[0] - 38, base[1] - 38, base[2] - 36]);
  for (let y = 1; y < 64; y += plank) p.rect(0, y, 64, y + 1, [base[0] + 10, base[1] + 10, base[2] + 10]);
  p.noise(5, seed);
}

function shingles(p, base, seed) {
  p.fill(base);
  p.noise(14, seed);
  for (let row = 0; row < 8; row++) {
    const y = row * 8;
    p.rect(0, y, 64, y + 1, [base[0] * 0.55, base[1] * 0.55, base[2] * 0.55]);
    p.shade(0, y + 1, 64, y + 8, 0.9, 1.1);
    const off = row % 2 ? 4 : 0;
    for (let x = off; x < 64; x += 8) p.rect(x, y + 1, x + 1, y + 8, [base[0] * 0.72, base[1] * 0.72, base[2] * 0.72]);
  }
}

const GENERATORS = [
  // GLASS_A
  (p) => curtain(p, [62, 122, 132], [44, 88, 98], [150, 162, 166]),
  // GLASS_B
  (p) => curtain(p, [44, 108, 112], [32, 74, 80], [206, 210, 208], { fin: 4, spandrelH: 8, mullions: [22, 43], mullion: [70, 110, 112] }),
  // GLASS_C: condo window wall, white slab edge, glass balcony guard
  (p) => {
    p.fill([98, 146, 142], GLASS);
    p.shade(0, 22, 64, 64, 0.82, 1.12);
    p.rect(0, 7, 64, 22, [142, 188, 176], 150); // balcony glass
    p.rect(0, 21, 64, 22, [200, 208, 204]); // handrail
    p.rect(0, 0, 64, 7, [218, 216, 206]); // slab edge
    p.rect(0, 6, 64, 7, [150, 150, 144]);
    p.rect(0, 0, 4, 64, [212, 210, 200]); // column
    p.rect(31, 22, 33, 64, [176, 186, 184]);
    p.rect(47, 22, 48, 64, [150, 168, 166]);
  },
  // GLASS_D
  (p) => curtain(p, [30, 46, 68], [22, 32, 48], [66, 72, 80], { spandrelH: 9, spandrelGlass: 130, mullions: [22, 43] }),
  // CONCRETE_RIBBON
  (p) => {
    p.fill([178, 171, 158]);
    p.noise(7, 11);
    p.rect(0, 0, 64, 2, [140, 134, 124]);
    p.rect(0, 20, 64, 22, [120, 116, 108]);
    p.rect(0, 22, 64, 50, [58, 88, 104], GLASS);
    p.shade(0, 22, 64, 50, 0.8, 1.15);
    p.rect(0, 50, 64, 52, [120, 116, 108]);
    for (const x of [0, 21, 43]) p.rect(x, 22, x + 2, 50, [70, 72, 74]);
  },
  // BRICK
  (p) => {
    p.fill([150, 84, 64]);
    p.noise(12, 5);
    for (let row = 0; row < 16; row++) {
      const y = row * 4;
      p.rect(0, y, 64, y + 1, [172, 136, 118]); // soft mortar: full-contrast joints read as cartoon bricks
      for (let x = row % 2 ? 4 : 0; x < 64; x += 8) p.rect(x, y + 1, x + 1, y + 4, [166, 118, 100]);
    }
    p.rect(0, 0, 64, 3, [112, 104, 96]);
    window_(p, 20, 18, 44, 48, [226, 220, 204], [56, 76, 92], { sash: true, sill: [200, 194, 180] });
  },
  // STUCCO with balcony
  (p) => {
    p.fill([208, 198, 178]);
    p.noise(6, 21);
    p.rect(0, 0, 64, 3, [150, 142, 128]);
    window_(p, 10, 12, 40, 50, [236, 232, 220], [60, 80, 94], { sash: false });
    p.rect(46, 26, 56, 48, [236, 232, 220]);
    p.rect(47, 27, 55, 47, [60, 80, 94], GLASS);
    p.rect(2, 5, 62, 8, [120, 114, 104]); // balcony slab
    for (let x = 4; x < 62; x += 6) p.rect(x, 8, x + 1, 22, [78, 82, 86]); // balusters
    p.rect(2, 21, 62, 23, [78, 82, 86]);
  },
  // WOOD_A
  (p) => {
    siding(p, [226, 226, 220], 4, 31);
    p.rect(0, 0, 64, 3, [150, 148, 142]);
    p.rect(0, 0, 2, 64, [244, 244, 238]);
    window_(p, 22, 20, 42, 46, [246, 246, 240], [66, 88, 104], { sash: true, sill: [246, 246, 240] });
  },
  // WOOD_B: board and batten
  (p) => {
    p.fill([206, 206, 200]);
    p.noise(6, 41);
    for (let x = 0; x < 64; x += 8) {
      p.rect(x, 0, x + 1, 64, [160, 160, 154]);
      p.rect(x + 1, 0, x + 2, 64, [222, 222, 216]);
    }
    p.rect(0, 0, 64, 3, [140, 138, 132]);
    window_(p, 25, 24, 41, 44, [240, 240, 232], [62, 84, 100], { sash: false });
  },
  // SIDING (no window)
  (p) => {
    siding(p, [220, 220, 214], 4, 51);
    p.rect(0, 0, 64, 3, [146, 144, 138]);
  },
  // STOREFRONT
  (p) => {
    p.fill([196, 188, 172]);
    p.noise(5, 61);
    p.rect(0, 0, 64, 7, [58, 58, 60]); // kick plate
    p.rect(2, 7, 62, 42, [42, 44, 48]); // frame
    p.rect(4, 9, 40, 40, [84, 116, 126], GLASS);
    p.rect(43, 9, 60, 40, [70, 100, 112], GLASS); // door leaf
    p.shade(4, 9, 60, 40, 0.78, 1.15);
    p.rect(43, 24, 45, 26, [200, 200, 190]); // door pull
    p.rect(0, 42, 64, 45, [60, 52, 48]); // awning shadow line
    p.rect(0, 45, 64, 57, [226, 220, 204]); // sign band (kept plain: it repeats in every bay)
    p.rect(0, 45, 64, 46, [168, 160, 146]);
    p.rect(0, 57, 64, 59, [130, 124, 114]);
  },
  // CORRUGATED
  (p) => {
    p.fill([158, 166, 170]);
    for (let x = 0; x < 64; x += 4) {
      p.rect(x, 0, x + 1, 64, [112, 120, 126]);
      p.rect(x + 2, 0, x + 3, 64, [184, 192, 196]);
    }
    p.noise(5, 71);
    p.rect(0, 0, 64, 5, [122, 120, 114]);
    p.rect(0, 60, 64, 62, [120, 128, 134]);
  },
  // PARKING
  (p) => {
    p.fill([172, 168, 158]);
    p.noise(7, 81);
    p.rect(0, 26, 64, 62, [36, 38, 42], 120);
    p.shade(0, 26, 64, 62, 1.25, 0.7);
    p.rect(0, 24, 64, 26, [120, 116, 108]);
    p.rect(0, 62, 64, 64, [140, 136, 128]);
    p.rect(0, 0, 6, 64, [160, 156, 146]);
    p.rect(0, 0, 64, 2, [130, 126, 118]);
  },
  // PODIUM
  (p) => {
    p.fill([168, 163, 152]);
    p.noise(8, 91);
    p.rect(0, 0, 64, 1, [124, 120, 112]);
    p.rect(0, 32, 64, 33, [132, 128, 120]);
    p.rect(0, 0, 1, 64, [132, 128, 120]);
    p.rect(0, 0, 64, 4, [128, 124, 116]);
  },
  // CIVIC
  (p) => {
    p.fill([194, 184, 164]);
    p.noise(7, 101);
    for (let y = 0; y < 64; y += 8) p.rect(0, y, 64, y + 1, [160, 150, 132]);
    p.rect(0, 0, 64, 4, [140, 132, 118]);
    window_(p, 24, 12, 40, 54, [226, 218, 198], [52, 72, 88], { sash: true, sill: [226, 218, 198] });
  },
  // GREENHOUSE
  (p) => {
    p.fill([172, 206, 196], 200);
    p.shade(0, 0, 64, 64, 0.88, 1.08);
    p.rect(0, 0, 64, 2, [236, 238, 234]);
    p.rect(0, 31, 64, 33, [236, 238, 234]);
    p.rect(0, 0, 2, 64, [236, 238, 234]);
    p.rect(31, 0, 33, 64, [236, 238, 234]);
  },
  // ROOF_GRAVEL
  (p) => {
    p.fill([132, 130, 124]);
    p.noise(22, 111);
    p.noise(10, 112);
  },
  (p) => shingles(p, [96, 98, 104], 121),
  (p) => shingles(p, [124, 96, 72], 122),
  (p) => shingles(p, [128, 76, 62], 123),
  // ROOF_METAL
  (p) => {
    p.fill([158, 166, 170]);
    p.noise(6, 131);
    for (let x = 0; x < 64; x += 16) {
      p.rect(x, 0, x + 1, 64, [104, 112, 118]);
      p.rect(x + 1, 0, x + 2, 64, [200, 206, 210]);
    }
  },
  // MECH
  (p) => {
    p.fill([150, 152, 150]);
    p.noise(6, 141);
    for (let y = 8; y < 56; y += 4) p.rect(6, y, 58, y + 2, [92, 96, 98]);
    p.rect(0, 0, 64, 3, [108, 110, 108]);
    p.rect(0, 61, 64, 64, [176, 178, 176]);
    p.rect(0, 0, 2, 64, [176, 178, 176]);
  },
];

export function generateLayer(index, size = TEX_SIZE) {
  const gen = GENERATORS[index];
  if (!gen) throw new Error('facades: unknown layer ' + index);
  const p = painter(size);
  gen(p);
  return new Uint8Array(p.px.buffer);
}

export function generateAtlas(size = TEX_SIZE) {
  const layerBytes = size * size * 4;
  const data = new Uint8Array(layerBytes * LAYER_COUNT);
  for (let i = 0; i < LAYER_COUNT; i++) data.set(generateLayer(i, size), i * layerBytes);
  return { data, size, layers: LAYER_COUNT };
}
