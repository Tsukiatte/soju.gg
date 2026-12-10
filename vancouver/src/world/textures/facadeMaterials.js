// Facade + roof tiles for the real-material building look (VBLD v2, docs/ARCHITECTURE.md 2.3.1).
// Pure deterministic ES module: no three, no DOM, usable from Node (tools/facade_sheet.mjs).
//
// Public surface:
//   TILE_SIZE, TINT_BASE, TILE_NAMES, TILE (name -> index), TILE_COUNT
//   generateTile(index, size = TILE_SIZE) -> Uint8Array(size*size*4)   sRGB RGBA
//   generateTiles(size = TILE_SIZE) -> { data, size, layers }          tiles stacked in index order
//
// The tile names are the ones data/bld/materials.json refers to (patterns[].tile / .ground, roofs[].tile);
// pipeline/verify_building_materials.py checks that every name used there exists here.
//
// Conventions (same as facades.js, plus the keyed tint):
//   * Row 0 is the BOTTOM of the image. A wall tile is ONE bay wide and ONE floor tall; a ground tile is
//     stretched over the ground-floor height. Column 0 and row 0 are wall / frame, never clear glass.
//   * Alpha is the glass mask: 255 = glass (sky reflection, lit at night), 0 = wall.
//   * KEYED TINT: a wall texel of grey TINT_BASE (178) is drawn in exactly the building's palette colour;
//     darker greys darken that colour (mortar, shadow lines, reveals), brighter greys blend it towards white
//     (trim, lintels, slab edges). A non-grey texel multiplies the tint per channel (wood accents, veneer).
//     Glass texels work the same way against the building's glass colour (TINT_BASE = that colour).
//   * PS2 look: 64 px, few values, chunky details that survive mip-mapping.

export const TILE_SIZE = 64;
export const TINT_BASE = 178;

export const TILE_NAMES = [
  'PLAIN',
  // glass
  'GLASS_CURTAIN', 'GLASS_FINS', 'GLASS_CONDO', 'GLASS_WINDOWWALL', 'GLASS_GRID', 'GLASS_RIBBON',
  'LOBBY', 'PODIUM_GLASS', 'SHOPFRONT',
  // concrete
  'CONC_BALCONY', 'CONC_BASE', 'CONC_RIBBON', 'CONC_BRUTAL', 'CONC_PUNCHED', 'CONC_GRID',
  // brick
  'BRICK_PUNCHED', 'BRICK_ARCHED', 'SHOP_HERITAGE', 'BRICK_WAREHOUSE', 'BRICK_HOUSE', 'BRICK_PLAIN', 'BRICK_VENEER',
  // stucco
  'STUCCO_WALKUP', 'STUCCO_HOUSE', 'STUCCO_WINDOWS', 'STUCCO_PLAIN', 'STUCCO_TUDOR',
  // wood
  'WOOD_CLAP', 'WOOD_CLAP_WIDE', 'WOOD_PLAIN', 'SHOP_WOOD', 'VINYL', 'WOOD_BATTEN',
  // modern panel
  'PANEL_MODERN', 'PANEL_HOUSE', 'PANEL_GRID',
  // stone / terracotta
  'STONE_TALL', 'STONE_ORNATE', 'STONE_BASE',
  // metal
  'METAL_CORR', 'METAL_DOORS', 'BARN', 'BARN_DOOR', 'METAL_PANEL',
  // tilt-up
  'TILTUP', 'TILTUP_STORE', 'TILTUP_DOCK', 'TILTUP_MALL', 'TILTUP_WIN',
  // storefront, cedar, greenhouse, parking
  'SHOP_UPPER', 'SHINGLE', 'WESTCOAST', 'SHINGLE_PLAIN', 'GREENHOUSE', 'PARKING_DECK',
  // roofs
  'R_GRAVEL', 'R_MEMBRANE', 'R_SHINGLE', 'R_TILE', 'R_GREEN', 'R_METAL', 'R_GLASS', 'R_SHAKE',
];
export const TILE = Object.freeze(Object.fromEntries(TILE_NAMES.map((n, i) => [n, i])));
export const TILE_COUNT = TILE_NAMES.length;

const N = 64;
const K = TINT_BASE;
const G = (v) => [v, v, v];
const W = (f) => [K * f, K * f, K * f]; // shade of the tint
const L = (t) => G(K + (255 - K) * t); // tint blended towards white
const C = (r, g, b) => [K * r, K * g, K * b]; // per-channel multiply of the tint
const DARK = W(0.3); // dark window frame
const WOODC = C(0.86, 0.62, 0.42);

function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function painter() {
  const px = new Float32Array(N * N * 4);
  const p = {
    px,
    rect(x0, y0, x1, y1, c, a = 0) {
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(N, x1); y1 = Math.min(N, y1);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * N + x) * 4;
          px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = a;
        }
      }
    },
    /** multiply rgb by a vertical gradient f0 (bottom) -> f1 (top) */
    mul(x0, y0, x1, y1, f0, f1 = f0) {
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(N, x1); y1 = Math.min(N, y1);
      for (let y = y0; y < y1; y++) {
        const f = f0 + (f1 - f0) * ((y - y0) / Math.max(1, y1 - y0 - 1));
        for (let x = x0; x < x1; x++) {
          const i = (y * N + x) * 4;
          px[i] *= f; px[i + 1] *= f; px[i + 2] *= f;
        }
      }
    },
    /** multiply by 1 - (0..amt) per cell (cw x ch); wall texels only unless all = true */
    noise(x0, y0, x1, y1, amt, seed, cw = 1, ch = 1, all = false) {
      for (let y = Math.max(0, y0); y < Math.min(N, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) {
          const i = (y * N + x) * 4;
          if (!all && px[i + 3] > 0) continue;
          const f = 1 - hash((x / cw) | 0, (y / ch) | 0, seed) * amt; // darken only: brighter than the key would bleach the tint
          px[i] *= f; px[i + 1] *= f; px[i + 2] *= f;
        }
      }
    },
    disc(cx, cy, r, c, a = 0, yMin = -1) {
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(N - 1, Math.ceil(cy + r)); y++) {
        if (y < yMin) continue;
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(N - 1, Math.ceil(cx + r)); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) {
            const i = (y * N + x) * 4;
            px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = a;
          }
        }
      }
    },
    line(x0, y0, x1, y1, c, w = 1) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
      for (let s = 0; s <= n; s++) {
        const x = Math.round(x0 + ((x1 - x0) * s) / n), y = Math.round(y0 + ((y1 - y0) * s) / n);
        p.rect(x, y, x + w, y + w, c);
      }
    },
  };
  return p;
}

// ---- elements --------------------------------------------------------------------------------------------
function glass(p, x0, y0, x1, y1, f0 = 0.78, f1 = 1.0, a = 255) {
  p.rect(x0, y0, x1, y1, G(K), a);
  p.mul(x0, y0, x1, y1, f0, f1);
}

/** framed window: o.frame colour, o.fw frame width, o.mv / o.mh muntin offsets from x0 / y0 */
function win(p, x0, y0, x1, y1, o = {}) {
  const fw = o.fw ?? 1, fc = o.frame ?? DARK;
  if (o.trim) p.rect(x0 - o.tw, y0 - o.tw, x1 + o.tw, y1 + o.tw, o.trim);
  if (o.sill) p.rect(x0 - 2 - (o.tw || 0), y0 - 2 - (o.tw || 0), x1 + 2 + (o.tw || 0), y0 - (o.tw || 0), o.sill);
  if (o.lintel) p.rect(x0 - 2, y1, x1 + 2, y1 + (o.lh || 4), o.lintel);
  p.rect(x0, y0, x1, y1, fc);
  glass(p, x0 + fw, y0 + fw, x1 - fw, y1 - fw, o.f0, o.f1);
  for (const m of o.mv || []) p.rect(x0 + m, y0 + fw, x0 + m + 1, y1 - fw, fc);
  for (const m of o.mh || []) p.rect(x0 + fw, y0 + m, x1 - fw, y0 + m + 1, fc);
  if (o.shadow !== false) p.mul(x0 + fw, y1 - fw - 2, x1 - fw, y1 - fw, 0.72); // reveal shadow under the head
}

function field(p, f = 1, amt = 0.05, seed = 1, cw = 1, ch = 1) {
  p.rect(0, 0, N, N, W(f));
  p.noise(0, 0, N, N, amt, seed, cw, ch);
}

function brick(p, x0, y0, x1, y1, seed, c = [1, 1, 1]) {
  for (let y = Math.max(0, y0); y < Math.min(N, y1); y++) {
    const course = y >> 2, off = (course & 1) * 4; // 4 px courses: 16 per floor, the bond survives tiling
    for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) {
      const mortar = (y & 3) === 0 || (x + off) % 8 === 0;
      const v = mortar ? 1.06 : 0.8 + 0.2 * hash(((x + off) / 8) | 0, course, seed);
      const i = (y * N + x) * 4;
      p.px[i] = Math.min(K * 1.1, K * v * (mortar ? 1 : c[0])); p.px[i + 1] = K * v * (mortar ? 0.98 : c[1]);
      p.px[i + 2] = K * v * (mortar ? 0.95 : c[2]); p.px[i + 3] = 0;
    }
  }
}

function boards(p, x0, y0, x1, y1, h, seed) { // horizontal lap siding
  p.rect(x0, y0, x1, y1, G(K));
  for (let y = Math.max(0, y0); y < Math.min(N, y1); y++) {
    const r = y % h;
    const f = r === 0 ? 0.66 : r === h - 1 ? 1.06 : 1 - 0.05 * (1 - r / h) + (hash(7, (y / h) | 0, seed) - 0.5) * 0.05;
    p.mul(x0, y, x1, y + 1, f);
  }
}

function vboards(p, x0, y0, x1, y1, w, seed, gap = 0.66, c = [1, 1, 1]) { // vertical boards
  for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) {
    const r = x % w, b = (x / w) | 0;
    const f = r === 0 ? gap : 0.9 + 0.1 * hash(b, 3, seed);
    p.rect(x, y0, x + 1, y1, [K * f * c[0], K * f * c[1], K * f * c[2]]);
  }
}

function shingles(p, x0, y0, x1, y1, h, seed, vary = 0.2) {
  for (let y = Math.max(0, y0); y < Math.min(N, y1); y++) {
    const row = (y / h) | 0, r = y % h;
    let sx = (hash(row, 11, seed) * 5) | 0, k = 0;
    for (let x = x0; x < x1; ) {
      const w = 3 + ((hash(row, k, seed + 5) * 3) | 0);
      const sh = 1 - vary + vary * hash(k, row, seed + 9);
      for (let j = 0; j < w && x < x1; j++, x++) {
        if (x < 0 || x >= N) continue;
        const gapx = j === 0 && (x + sx) % 1 === 0;
        const f = r === 0 ? 0.62 : gapx ? 0.78 : sh * (0.92 + 0.08 * (r / h));
        const i = (y * N + x) * 4;
        p.px[i] = p.px[i + 1] = p.px[i + 2] = K * f; p.px[i + 3] = 0;
      }
      k++;
    }
  }
}

function corrugated(p, x0, y0, x1, y1) {
  const f = [1.1, 1.0, 0.78, 0.92];
  for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) p.rect(x, y0, x + 1, y1, W(f[x & 3]));
}

function ashlar(p, x0, y0, x1, y1, bw, bh, seed, joint = 0.8) {
  for (let y = Math.max(0, y0); y < Math.min(N, y1); y++) {
    const row = (y / bh) | 0, off = (row & 1) * (bw >> 1);
    for (let x = Math.max(0, x0); x < Math.min(N, x1); x++) {
      const j = y % bh === 0 || (x + off) % bw === 0;
      const f = j ? joint : 0.93 + 0.07 * hash(((x + off) / bw) | 0, row, seed);
      const i = (y * N + x) * 4;
      p.px[i] = p.px[i + 1] = p.px[i + 2] = K * f; p.px[i + 3] = 0;
    }
  }
}

function awning(p, x0, y0, x1, y1) {
  for (let x = x0; x < x1; x++) p.rect(x, y0, x + 1, y1, ((x - x0) >> 2) & 1 ? L(0.7) : W(0.52));
  p.mul(x0, y0, x1, y0 + 2, 0.8);
}

function shopGlass(p, x0, y0, x1, y1, door = true) { // display window + door on the right
  const dx = door ? x1 - 15 : x1;
  win(p, x0, y0, dx - (door ? 2 : 0), y1, { fw: 1, frame: DARK, mv: [((dx - x0) / 2) | 0] });
  if (door) {
    p.rect(dx, 1, x1, y1, DARK);
    glass(p, dx + 2, 8, x1 - 2, y1 - 2, 0.7, 0.95);
    p.rect(dx + 2, 2, x1 - 2, 8, W(0.45));
    p.rect(dx + 3, ((y1 + 4) / 2) | 0, dx + 4, ((y1 + 4) / 2 + 3) | 0, L(0.8));
  }
}

// ---- tiles -----------------------------------------------------------------------------------------------
const T = {
  PLAIN(p) { field(p, 1, 0.05, 3, 2, 2); },

  GLASS_CURTAIN(p) {
    glass(p, 0, 0, N, N, 0.82, 1.0);
    p.rect(0, 1, N, 15, W(0.6), 255); // spandrel glass
    p.rect(0, 0, N, 1, G(K)); p.rect(0, 15, N, 16, W(0.9));
    p.rect(0, 0, 2, N, G(K)); p.rect(32, 0, 33, N, W(0.85));
  },
  GLASS_FINS(p) {
    glass(p, 0, 0, N, N, 0.8, 1.0);
    p.rect(0, 2, N, 10, W(0.62), 255);
    p.rect(0, 0, N, 2, W(0.85));
    for (const x of [0, 32]) { p.rect(x, 0, x + 2, N, L(0.25)); p.rect(x + 2, 0, x + 4, N, W(0.7)); p.rect(x + 4, 0, x + 5, N, W(0.5), 255); }
  },
  GLASS_CONDO(p) {
    glass(p, 0, 0, N, N, 0.74, 0.98);
    p.mul(0, 24, 32, N, 0.72); // recessed balcony side
    p.rect(21, 23, 22, N, W(0.8)); p.rect(47, 5, 48, N, W(0.8));
    p.rect(0, 6, 32, 23, L(0.2), 235); p.rect(0, 22, 32, 23, L(0.5)); // glass balustrade + rail
    p.rect(0, 0, N, 5, G(K)); p.rect(0, 5, N, 6, W(0.7)); // slab edge + shadow
    p.rect(32, 5, 35, N, G(K)); p.rect(0, 0, 1, N, G(K));
    p.mul(0, 58, 32, N, 0.7);
  },
  GLASS_WINDOWWALL(p) {
    glass(p, 0, 0, N, N, 0.78, 1.0);
    p.rect(0, 0, N, 6, G(K)); p.rect(0, 6, N, 7, W(0.7));
    for (let m = 0; m < 4; m++) {
      if (m % 2 === 0) p.rect(m * 16, 7, m * 16 + 16, 19, L(0.25));
      p.rect(m * 16, 6, m * 16 + 1, N, W(0.75));
    }
    p.rect(0, 19, N, 20, W(0.75));
  },
  GLASS_GRID(p) {
    glass(p, 0, 0, N, N, 0.86, 1.0);
    p.rect(0, 1, N, 12, W(0.78), 255);
    for (const v of [0, 32]) { p.rect(v, 0, v + 1, N, G(K)); p.rect(0, v, N, v + 1, G(K)); }
    p.rect(0, 12, N, 13, G(K));
  },
  GLASS_RIBBON(p) {
    p.rect(0, 0, N, 28, G(K)); p.noise(0, 0, N, 28, 0.04, 5, 2, 2);
    p.rect(0, 0, 1, 28, W(0.8)); p.rect(32, 0, 33, 28, W(0.85)); p.rect(0, 0, N, 1, W(0.8)); p.rect(0, 27, N, 28, W(0.6));
    glass(p, 0, 28, N, N, 0.85, 1.0);
    for (let x = 0; x < N; x += 16) p.rect(x, 28, x + 1, N, W(0.7));
    p.mul(0, 60, N, N, 0.7);
  },
  LOBBY(p) {
    p.rect(0, 0, N, N, G(K));
    glass(p, 3, 4, N, 55, 0.7, 1.0);
    p.rect(0, 0, N, 4, W(0.7)); p.rect(33, 4, 35, 55, W(0.8)); p.rect(3, 39, N, 40, W(0.8));
    p.rect(0, 55, N, 56, W(0.6)); p.rect(0, 0, 3, N, G(K));
    p.mul(3, 50, N, 55, 0.75);
  },
  PODIUM_GLASS(p) {
    p.rect(0, 0, N, N, G(K)); p.noise(0, 0, N, N, 0.04, 9, 2, 2);
    shopGlass(p, 9, 4, 62, 48, true);
    p.rect(0, 0, N, 4, W(0.75)); p.rect(0, 49, N, 51, W(0.55)); p.rect(0, 51, N, 55, L(0.3));
  },
  SHOPFRONT(p) {
    p.rect(0, 0, N, N, G(K)); p.noise(0, 0, N, N, 0.04, 2, 2, 2);
    p.rect(5, 0, N, 8, W(0.82));
    shopGlass(p, 5, 8, 62, 40, true);
    awning(p, 3, 41, N - 1, 49); p.rect(3, 40, N - 1, 41, W(0.4));
    p.rect(2, 51, N - 2, 60, L(0.55)); p.rect(12, 54, 40, 57, W(0.55)); p.rect(44, 54, 52, 57, W(0.7));
    p.rect(0, 61, N, 62, W(0.7));
  },

  CONC_BALCONY(p) {
    field(p, 1, 0.05, 11, 2, 2);
    win(p, 5, 21, 60, 58, { frame: W(0.45), mv: [18, 36], f0: 0.6, f1: 0.92 });
    p.rect(1, 4, N, 20, W(0.97)); p.noise(1, 4, N, 20, 0.05, 12, 2, 2); p.rect(1, 20, N, 21, L(0.3)); p.rect(1, 4, N, 5, W(0.75));
    p.rect(0, 0, N, 4, L(0.28)); p.rect(0, 58, N, N, W(0.72));
    p.rect(0, 0, 4, N, G(K)); p.rect(60, 4, N, N, W(0.94));
  },
  CONC_BASE(p) {
    field(p, 1, 0.05, 13, 2, 2);
    win(p, 12, 12, 52, 46, { frame: W(0.4), mv: [13, 26] });
    p.rect(0, 0, N, 5, W(0.78)); p.rect(0, 56, N, 58, W(0.7)); p.rect(0, 58, N, N, L(0.2));
  },
  CONC_RIBBON(p) {
    field(p, 1, 0.05, 14, 2, 2);
    p.rect(0, 0, 1, 30, W(0.8)); p.rect(0, 0, N, 1, W(0.8));
    win(p, 0, 30, N, 59, { frame: W(0.4), mv: [16, 32, 48], fw: 1 });
    p.rect(0, 29, N, 30, L(0.3)); p.rect(0, 59, N, N, W(0.86));
    p.rect(0, 30, 1, 59, W(0.4));
  },
  CONC_BRUTAL(p) {
    const f = [1.0, 0.84, 0.62, 0.84];
    for (let x = 0; x < N; x++) p.rect(x, 0, x + 1, N, W(f[x & 3]));
    p.noise(0, 0, N, N, 0.06, 15, 1, 4);
    p.rect(19, 13, 45, 53, W(0.42));
    win(p, 22, 16, 42, 50, { frame: W(0.3), mh: [17] });
    p.rect(0, 0, N, 2, W(0.7));
  },
  CONC_PUNCHED(p) {
    field(p, 1, 0.05, 16, 2, 2);
    p.rect(0, 0, 1, N, W(0.74)); p.rect(1, 0, 2, N, L(0.15)); p.rect(0, 0, N, 1, W(0.74));
    p.rect(14, 15, 50, 49, W(0.86));
    win(p, 16, 17, 48, 47, { frame: W(0.35), mv: [16] });
  },
  CONC_GRID(p) {
    glass(p, 8, 12, N, N, 0.72, 0.98);
    p.rect(36, 12, 37, N, W(0.6)); p.mul(8, 57, N, N, 0.6);
    p.rect(0, 0, N, 12, G(K)); p.rect(0, 0, 8, N, G(K)); p.noise(0, 0, N, N, 0.04, 17, 2, 2);
    p.rect(0, 11, N, 12, W(0.7)); p.rect(7, 12, 8, N, W(0.75)); p.rect(0, 0, 1, N, L(0.2)); p.rect(0, 0, N, 1, W(0.8));
  },

  BRICK_PUNCHED(p) {
    brick(p, 0, 0, N, N, 21);
    win(p, 19, 15, 45, 46, { frame: L(0.8), fw: 2, mh: [15], lintel: L(0.55), lh: 4, sill: L(0.5) });
  },
  BRICK_ARCHED(p) {
    brick(p, 0, 0, N, N, 22);
    p.disc(32, 43, 15, L(0.35), 0, 43);
    p.rect(17, 12, 47, 44, L(0.35));
    p.disc(32, 43, 12, G(K), 255, 43);
    win(p, 20, 13, 44, 44, { frame: W(0.4), fw: 1, mh: [15], mv: [12], sill: L(0.5), shadow: false });
    p.mul(20, 44, 44, 56, 0.95);
    p.rect(31, 55, 34, 60, L(0.6)); // keystone
    p.rect(0, 0, N, 6, L(0.42)); p.rect(0, 5, N, 6, W(0.7)); p.rect(0, 0, N, 1, W(0.8));
    for (let x = 1; x < N; x += 4) p.rect(x, 2, x + 2, 4, W(0.8)); // dentils
  },
  SHOP_HERITAGE(p) {
    p.rect(0, 0, N, N, W(0.92));
    p.rect(0, 0, 6, N, G(K)); p.rect(1, 0, 2, 53, L(0.3)); p.rect(5, 0, 6, 53, W(0.6));
    p.rect(6, 0, N, 10, W(0.6)); p.rect(9, 2, 22, 8, W(0.75)); p.rect(25, 2, 38, 8, W(0.75));
    win(p, 6, 10, 40, 41, { frame: W(0.35), mv: [17] });
    p.rect(42, 1, 60, 41, W(0.35)); glass(p, 45, 14, 57, 39, 0.65, 0.9); p.rect(45, 3, 57, 12, W(0.5));
    win(p, 6, 43, N, 52, { frame: W(0.35), mv: [8, 16, 24, 32, 40, 48], shadow: false });
    p.rect(0, 53, N, N, L(0.32)); p.rect(0, 53, N, 55, W(0.6)); p.rect(0, 62, N, N, L(0.6));
    for (let x = 2; x < N; x += 6) p.rect(x, 55, x + 3, 57, W(0.8));
  },
  BRICK_WAREHOUSE(p) {
    brick(p, 0, 0, N, N, 23);
    p.rect(8, 7, 62, 10, L(0.42));
    win(p, 10, 10, 60, 52, { frame: W(0.35), fw: 1, mv: [10, 20, 30, 40], mh: [14, 28] });
    for (let x = 8; x < 62; x += 3) p.rect(x, 52, x + 2, 56, W(0.84)); // soldier course
    p.rect(0, 0, 7, N, W(0.94)); p.rect(6, 0, 7, N, W(0.7)); p.noise(0, 0, 6, N, 0.06, 24, 3, 3);
  },
  BRICK_HOUSE(p) {
    brick(p, 0, 0, N, N, 25);
    win(p, 20, 19, 44, 45, { frame: L(0.9), fw: 2, mv: [12], mh: [13], trim: L(0.85), tw: 1, sill: L(0.7) });
  },
  BRICK_PLAIN(p) { brick(p, 0, 0, N, N, 26); },
  BRICK_VENEER(p) {
    brick(p, 0, 0, N, N, 27, [0.82, 0.5, 0.4]);
    win(p, 14, 22, 50, 46, { frame: L(0.6), fw: 2, mv: [18] });
    p.rect(0, 0, N, 3, W(0.7)); p.rect(0, 61, N, N, L(0.3));
  },

  STUCCO_WALKUP(p) {
    field(p, 1, 0.045, 31);
    win(p, 9, 4, 35, 46, { frame: W(0.45), mv: [13] });
    win(p, 41, 22, 57, 46, { frame: W(0.45), mh: [12] });
    p.rect(4, 4, 60, 18, W(0.8)); glass(p, 10, 5, 34, 18, 0.55, 0.7);
    for (let x = 5; x < 60; x += 3) p.rect(x, 4, x + 1, 18, W(0.42));
    p.rect(4, 18, 60, 19, W(0.35)); p.rect(2, 0, 62, 4, L(0.3)); p.rect(2, 3, 62, 4, W(0.62));
    p.mul(0, 59, N, N, 0.9);
  },
  STUCCO_HOUSE(p) {
    field(p, 1, 0.045, 32);
    win(p, 16, 19, 48, 45, { frame: L(0.85), fw: 2, mv: [10, 21], trim: L(0.6), tw: 1, sill: L(0.5) });
  },
  STUCCO_WINDOWS(p) {
    field(p, 1, 0.045, 33);
    win(p, 15, 20, 49, 46, { frame: W(0.4), mv: [17], sill: W(0.8) });
  },
  STUCCO_PLAIN(p) { field(p, 1, 0.045, 34); },
  STUCCO_TUDOR(p) {
    field(p, 1.0, 0.04, 35);
    const tb = C(0.4, 0.3, 0.24);
    p.rect(0, 0, N, 4, tb); p.rect(0, 0, 3, N, tb); p.rect(31, 0, 34, N, tb); p.rect(0, 50, N, 53, tb);
    p.line(34, 4, 62, 50, tb, 2); p.line(62, 4, 34, 50, tb, 2);
    win(p, 8, 18, 26, 46, { frame: tb, fw: 2, mv: [6, 11], mh: [9, 18] });
  },

  WOOD_CLAP(p) {
    boards(p, 0, 0, N, N, 4, 41);
    win(p, 22, 14, 42, 48, { frame: L(0.95), fw: 2, mh: [17], trim: L(0.9), tw: 2, shadow: false });
    p.rect(18, 50, 46, 52, L(0.95)); p.rect(19, 10, 45, 12, L(0.8));
  },
  WOOD_CLAP_WIDE(p) {
    boards(p, 0, 0, N, N, 4, 42);
    win(p, 13, 18, 53, 46, { frame: L(0.95), fw: 2, mv: [12, 27], trim: L(0.9), tw: 2, shadow: false });
    p.rect(10, 48, 56, 50, L(0.95));
    p.rect(0, 0, 3, N, L(0.8)); p.rect(3, 0, 4, N, W(0.7));
  },
  WOOD_PLAIN(p) { boards(p, 0, 0, N, N, 4, 43); },
  SHOP_WOOD(p) {
    boards(p, 0, 0, N, N, 4, 44);
    p.rect(0, 0, 5, N, L(0.8)); p.rect(5, 0, N, 10, G(K)); vboards(p, 5, 1, N, 9, 6, 45, 0.7);
    win(p, 5, 10, 38, 43, { frame: L(0.9), fw: 2, mv: [16] });
    p.rect(42, 1, 60, 43, L(0.9)); p.rect(44, 2, 58, 41, W(0.55)); glass(p, 46, 18, 56, 39, 0.65, 0.9);
    win(p, 5, 44, N, 51, { frame: L(0.9), mv: [11, 22, 33, 44], shadow: false });
    p.rect(2, 52, 62, 62, L(0.75)); p.rect(10, 55, 44, 59, W(0.5)); p.rect(0, 62, N, N, L(0.9)); p.rect(0, 51, N, 52, W(0.6));
  },
  VINYL(p) {
    boards(p, 0, 0, N, N, 5, 46);
    win(p, 14, 22, 50, 44, { frame: L(0.95), fw: 2, mv: [18], trim: L(0.9), tw: 1, shadow: false });
    p.rect(0, 0, 2, N, L(0.75));
  },
  WOOD_BATTEN(p) {
    for (let x = 0; x < N; x++) { const r = x % 8; p.rect(x, 0, x + 1, N, r < 2 ? L(0.12) : r === 2 ? W(0.68) : W(0.95)); }
    p.noise(0, 0, N, N, 0.05, 47, 8, 64);
    win(p, 22, 22, 42, 44, { frame: L(0.9), fw: 2, mv: [10], trim: L(0.85), tw: 2, shadow: false });
  },

  PANEL_MODERN(p) {
    field(p, 1, 0.025, 51, 4, 4);
    p.rect(0, 0, N, 1, W(0.7)); p.rect(0, 32, N, 33, W(0.78)); p.rect(10, 0, 11, N, W(0.7)); p.rect(37, 0, 38, N, W(0.82));
    vboards(p, 0, 0, 10, N, 3, 52, 0.75, [0.86, 0.62, 0.42]);
    win(p, 14, 8, 60, 56, { frame: W(0.25), fw: 2, mv: [23], mh: [12] });
  },
  PANEL_HOUSE(p) {
    field(p, 1, 0.025, 53, 4, 4);
    p.rect(0, 0, N, 1, W(0.72)); p.rect(46, 0, 47, N, W(0.7));
    vboards(p, 47, 0, N, N, 3, 54, 0.75, [0.86, 0.62, 0.42]);
    win(p, 6, 10, 42, 54, { frame: W(0.22), fw: 2, mv: [12], mh: [30] });
  },
  PANEL_GRID(p) {
    field(p, 1, 0.025, 55, 4, 4);
    p.rect(6, 6, 34, N, W(0.5)); glass(p, 8, 6, 33, 60, 0.5, 0.78); p.rect(20, 6, 21, 60, W(0.3));
    p.rect(6, 6, 34, 22, L(0.15), 225); p.rect(6, 22, 34, 23, L(0.6));
    win(p, 40, 22, 58, 52, { frame: W(0.25), fw: 1, mh: [10] });
    p.rect(35, 0, 36, N, W(0.75)); p.rect(0, 0, N, 5, L(0.2)); p.rect(0, 5, N, 6, W(0.65)); p.rect(0, 0, 1, N, W(0.85));
    p.rect(40, 8, 58, 18, WOODC);
  },

  STONE_TALL(p) {
    ashlar(p, 0, 0, N, N, 16, 8, 61);
    p.rect(20, 6, 44, 58, L(0.3));
    win(p, 22, 8, 42, 56, { frame: W(0.3), fw: 1, mv: [10], mh: [16, 32] });
    p.rect(18, 4, 46, 6, L(0.45)); p.rect(18, 58, 46, 60, L(0.45)); p.rect(18, 3, 46, 4, W(0.7));
  },
  STONE_ORNATE(p) {
    field(p, 1, 0.04, 62, 2, 2);
    p.rect(0, 0, 6, N, L(0.25)); p.rect(1, 0, 2, N, L(0.6)); p.rect(5, 0, 6, N, W(0.7));
    p.disc(35, 44, 15, L(0.4), 0, 44); p.rect(20, 14, 50, 45, L(0.4));
    p.disc(35, 44, 12, G(K), 255, 44);
    win(p, 23, 15, 47, 45, { frame: W(0.35), mv: [12], mh: [15], shadow: false });
    p.rect(33, 56, 37, 61, L(0.7));
    p.rect(8, 7, 62, 13, W(0.86)); p.rect(22, 8, 48, 12, L(0.2));
    p.rect(0, 0, N, 6, L(0.45)); p.rect(0, 5, N, 6, W(0.68)); p.rect(0, 0, N, 1, W(0.8));
    for (let x = 1; x < N; x += 4) p.rect(x, 2, x + 2, 4, W(0.78));
  },
  STONE_BASE(p) {
    ashlar(p, 0, 0, N, N, 32, 9, 63, 0.6);
    p.disc(32, 34, 19, L(0.25), 0, 34); p.rect(13, 0, 51, 35, L(0.25));
    p.disc(32, 34, 16, G(K), 255, 34);
    win(p, 16, 1, 48, 35, { frame: W(0.3), fw: 1, mv: [10, 21], mh: [22], shadow: false });
    p.mul(16, 35, 48, 52, 0.92); p.rect(26, 2, 38, 22, W(0.3)); glass(p, 28, 4, 36, 21, 0.6, 0.85);
    p.rect(0, 55, N, N, L(0.4)); p.rect(0, 55, N, 57, W(0.62)); p.rect(0, 0, N, 3, W(0.7));
  },

  METAL_CORR(p) { corrugated(p, 0, 0, N, N); p.rect(0, 0, N, 1, W(0.7)); p.noise(0, 0, N, N, 0.05, 71, 4, 16); },
  METAL_DOORS(p) {
    corrugated(p, 0, 0, N, N); p.rect(0, 0, N, 5, W(0.78));
    p.rect(9, 0, 55, 52, W(0.45));
    for (let y = 1; y < 50; y++) p.rect(11, y, 53, y + 1, y % 3 === 0 ? W(0.74) : L(0.22));
    p.rect(11, 0, 53, 2, W(0.5)); p.rect(57, 20, 62, 26, L(0.7));
  },
  BARN(p) {
    vboards(p, 0, 0, N, N, 6, 72, 0.62);
    win(p, 24, 24, 40, 40, { frame: L(0.95), fw: 2, mv: [8], mh: [8], trim: L(0.95), tw: 1, f0: 0.4, f1: 0.5 });
    p.rect(0, 0, N, 2, L(0.9));
  },
  BARN_DOOR(p) {
    vboards(p, 0, 0, N, N, 6, 73, 0.62);
    p.rect(10, 0, 54, 56, L(0.95)); vboards(p, 13, 0, 51, 53, 6, 74, 0.6);
    p.line(13, 1, 49, 51, L(0.95), 2); p.line(49, 1, 13, 51, L(0.95), 2); p.rect(13, 26, 51, 28, L(0.95));
    p.rect(31, 0, 33, 53, L(0.95));
  },
  METAL_PANEL(p) {
    field(p, 1, 0.02, 75, 4, 4);
    for (let x = 0; x < N; x += 16) { p.rect(x, 0, x + 1, N, W(0.7)); p.rect(x + 1, 0, x + 2, N, L(0.25)); }
    p.rect(0, 0, N, 1, W(0.75));
    win(p, 4, 36, 60, 50, { frame: W(0.3), mv: [14, 28, 42] });
  },

  TILTUP(p) {
    field(p, 1, 0.04, 81, 2, 2);
    p.rect(0, 0, 1, N, W(0.66)); p.rect(1, 0, 2, N, L(0.2)); p.rect(0, 20, N, 21, W(0.86)); p.rect(0, 44, N, 45, W(0.86)); p.rect(0, 0, N, 1, W(0.8));
  },
  TILTUP_STORE(p) {
    field(p, 1, 0.04, 82, 2, 2);
    win(p, 5, 1, 59, 34, { frame: W(0.35), fw: 1, mv: [13, 27, 41], mh: [24] });
    p.rect(2, 35, 62, 39, W(0.42)); p.rect(0, 0, N, 1, W(0.7));
    p.rect(0, 42, N, 58, L(0.45)); p.rect(12, 45, 52, 55, W(0.5)); p.rect(16, 48, 40, 52, L(0.8)); p.rect(0, 59, N, 60, W(0.75));
  },
  TILTUP_DOCK(p) {
    field(p, 1, 0.04, 83, 2, 2);
    p.rect(0, 0, 1, N, W(0.66)); p.rect(0, 0, N, 8, W(0.7));
    p.rect(13, 10, 51, 48, W(0.4));
    for (let y = 11; y < 47; y++) p.rect(15, y, 49, y + 1, y % 3 === 0 ? W(0.72) : L(0.3));
    p.rect(13, 5, 51, 10, W(0.35)); p.rect(11, 5, 14, 12, W(0.15)); p.rect(50, 5, 53, 12, W(0.15));
    p.rect(27, 51, 37, 57, L(0.85)); p.rect(30, 53, 34, 55, W(0.3));
  },
  TILTUP_MALL(p) {
    field(p, 1, 0.035, 84, 2, 2);
    p.rect(0, 0, 6, N, L(0.2)); p.rect(6, 0, 7, N, W(0.75));
    p.rect(0, 43, N, 52, W(0.6)); p.rect(0, 55, N, 57, L(0.5)); p.rect(0, 20, N, 21, W(0.88)); p.rect(0, 0, N, 1, W(0.8)); p.rect(0, 61, N, 62, W(0.7));
  },
  TILTUP_WIN(p) {
    field(p, 1, 0.04, 85, 2, 2);
    p.rect(0, 0, 1, N, W(0.66)); p.rect(1, 0, 2, N, L(0.2)); p.rect(0, 0, N, 1, W(0.8));
    win(p, 8, 24, 56, 46, { frame: W(0.3), mv: [12, 24, 36] });
    p.rect(6, 22, 58, 24, W(0.86));
  },

  SHOP_UPPER(p) {
    field(p, 1, 0.04, 91, 2, 2);
    p.rect(6, 16, 58, 44, W(0.55)); p.rect(8, 18, 56, 42, L(0.6)); p.rect(14, 26, 44, 34, W(0.45)); p.rect(46, 26, 50, 34, W(0.6));
    p.rect(0, 56, N, N, L(0.35)); p.rect(0, 55, N, 57, W(0.62)); p.rect(0, 0, N, 1, W(0.8)); p.rect(0, 0, 1, N, W(0.85));
  },
  SHINGLE(p) {
    shingles(p, 0, 0, N, N, 4, 92);
    win(p, 21, 17, 43, 45, { frame: L(0.9), fw: 2, mv: [10], mh: [14], trim: L(0.8), tw: 2, shadow: false });
    p.rect(17, 47, 47, 49, L(0.85));
  },
  WESTCOAST(p) {
    vboards(p, 0, 0, N, N, 5, 93, 0.68);
    win(p, 10, 5, 57, 57, { frame: W(0.22), fw: 2, mv: [23], mh: [38] });
    p.rect(0, 58, N, N, W(0.5)); p.rect(0, 0, N, 2, W(0.55));
  },
  SHINGLE_PLAIN(p) { shingles(p, 0, 0, N, N, 4, 94); },
  GREENHOUSE(p) {
    glass(p, 0, 0, N, N, 0.86, 1.04, 255);
    for (let x = 0; x < N; x += 16) p.rect(x, 0, x + 1, N, G(K));
    p.rect(0, 0, N, 2, G(K)); p.rect(0, 32, N, 33, G(K));
  },
  PARKING_DECK(p) {
    p.rect(0, 0, N, N, W(0.14), 96);
    p.rect(0, 0, N, 23, G(K)); p.noise(0, 0, N, 23, 0.05, 95, 2, 2); p.rect(0, 22, N, 23, L(0.3)); p.rect(0, 0, N, 1, W(0.75));
    p.rect(0, 0, 6, N, G(K)); p.rect(6, 23, 7, N, W(0.6));
    p.rect(0, 58, N, N, W(0.8)); p.rect(10, 30, 60, 31, W(0.5), 96); p.rect(30, 52, 44, 55, L(0.9), 255);
  },

  R_GRAVEL(p) {
    p.rect(0, 0, N, N, W(0.97)); p.noise(0, 0, N, N, 0.26, 101); p.noise(0, 0, N, N, 0.1, 102, 8, 8);
  },
  R_MEMBRANE(p) {
    p.rect(0, 0, N, N, G(K)); p.noise(0, 0, N, N, 0.05, 103, 8, 8);
    p.rect(0, 0, N, 1, W(0.86)); p.rect(0, 32, N, 33, W(0.9)); p.rect(0, 0, 1, N, W(0.92));
  },
  R_SHINGLE(p) {
    p.rect(0, 0, N, N, G(K)); p.noise(0, 0, N, N, 0.16, 104);
    for (let y = 0; y < N; y += 8) {
      p.mul(0, y, N, y + 1, 0.62); p.mul(0, y + 1, N, y + 2, 0.86);
      for (let x = (y & 8) ? 8 : 0; x < N; x += 16) p.mul(x, y + 1, x + 1, y + 8, 0.72);
    }
    p.noise(0, 0, N, N, 0.12, 105, 16, 8);
  },
  R_TILE(p) {
    const f = [1.12, 1.04, 0.96, 0.84, 0.66, 0.6, 0.78, 1.0];
    for (let x = 0; x < N; x++) p.rect(x, 0, x + 1, N, W(Math.min(1.1, f[x & 7])));
    for (let y = 0; y < N; y += 16) { p.mul(0, y, N, y + 1, 0.6); p.mul(0, y + 1, N, y + 3, 0.86); }
    p.noise(0, 0, N, N, 0.12, 106, 8, 16);
  },
  R_GREEN(p) {
    p.rect(0, 0, N, N, W(0.97)); p.noise(0, 0, N, N, 0.2, 107, 4, 4); p.noise(0, 0, N, N, 0.1, 108);
    for (let x = 0; x < N; x += 16) { p.mul(x, 0, x + 1, N, 1.12); p.mul(x + 1, 0, x + 2, N, 0.8); }
  },
  R_METAL(p) {
    p.rect(0, 0, N, N, W(0.97)); p.noise(0, 0, N, N, 0.04, 109, 16, 64);
    for (let x = 0; x < N; x += 16) { p.rect(x, 0, x + 1, N, L(0.4)); p.rect(x + 1, 0, x + 2, N, W(0.66)); }
    p.mul(0, 0, N, 1, 0.85);
  },
  R_GLASS(p) {
    glass(p, 0, 0, N, N, 0.92, 1.0, 255); p.noise(0, 0, N, N, 0.08, 110, 16, 16, true);
    for (let v = 0; v < N; v += 16) { p.rect(v, 0, v + 1, N, G(K)); p.rect(0, v, N, v + 1, G(K)); }
  },
  R_SHAKE(p) { shingles(p, 0, 0, N, N, 6, 111, 0.3); p.noise(0, 0, N, N, 0.08, 112); },
};

function paint(index) {
  const p = painter();
  T[TILE_NAMES[index]](p);
  const out = new Uint8Array(N * N * 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(p.px[i])));
  return out;
}

/** One tile as sRGB RGBA bytes, row 0 = bottom. */
export function generateTile(index, size = TILE_SIZE) {
  const src = paint(index);
  if (size === N) return src;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(N - 1, Math.floor(((y + 0.5) * N) / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(N - 1, Math.floor(((x + 0.5) * N) / size));
      out.set(src.subarray((sy * N + sx) * 4, (sy * N + sx) * 4 + 4), (y * size + x) * 4);
    }
  }
  return out;
}

/** All tiles stacked in index order (for a DataArrayTexture). */
export function generateTiles(size = TILE_SIZE) {
  const data = new Uint8Array(size * size * 4 * TILE_COUNT);
  for (let i = 0; i < TILE_COUNT; i++) data.set(generateTile(i, size), i * size * size * 4);
  return { data, size, layers: TILE_COUNT };
}
