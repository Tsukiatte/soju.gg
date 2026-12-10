// Procedural tree card atlas (pure ES module: no three, no DOM; deterministic, exportable as PNG).
//
// The mid-range tree cards must not differ from the near meshes, so the atlas is not painted: it is
// a software rasterisation (orthographic side view, z-buffer, 4x4 supersampling) of the very models
// of src/world/mesh/treeMesh.js with the lighting the vertex shader would give them at midday.
//
// Public surface:
//   ATLAS                      { SIZE: 256, CELL_W: 64, CELL_H: 128, PAD: 1 }   cell (col,row) = model id (col = id % 4)
//   makeTreeAtlas() -> { width, height, data: Uint8Array RGBA, mipmaps: [{ width, height, data }] }
//        row 0 of the data is the BOTTOM of the atlas (v = 0, the ground line of the cells in row 0).
//        R = shade / 2   (baked AO x light, 1.0 = the light the card shader computes itself)
//        G = foliage mask (1 = crown, tinted by the season palette; 0 = bark)
//        B = conifers: how much the surface faces up (snow dusting) · others: twig noise (winter thinning)
//        A = coverage (alpha test at 0.5). Mip levels keep the level-0 coverage of every cell, so
//            distant trees do not dissolve.
//   bakeLight(nx, ny, nz)      the reference lighting used for the bake (shared with nothing else; exported for tests)
import { buildTreeModels, CARD } from '../mesh/treeMesh.js';

export const ATLAS = Object.freeze({ SIZE: 256, CELL_W: 64, CELL_H: 128, PAD: 1 });

const SS = 3; // supersampling per axis
const ALPHA_REF = 0.5;
// bake lighting: hemisphere ambient + a sun from the upper left front of the viewer
const SUN = (() => {
  const v = [-0.45, 0.75, 0.5];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const AMB_LO = 0.3, AMB_HI = 0.6, SUN_I = 0.95;
export const FOLIAGE_WRAP = 0.45; // share of half-lambert in the sun term of foliage (also in the tree shaders)
const CARD_N = [0, 0.8, 0.6]; // the normal the card shader lights with (up + towards the viewer)

export function bakeLight(nx, ny, nz, foliage = 1) {
  const d = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
  const lam = d > 0 ? d : 0;
  const sun = lam + (d * 0.5 + 0.5 - lam) * FOLIAGE_WRAP * foliage;
  return AMB_LO + (AMB_HI - AMB_LO) * (ny * 0.5 + 0.5) + SUN_I * sun;
}

function hash2(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Rasterise one model into a cell: returns Float32Array RGBA (0..1) of CELL_W x CELL_H, row 0 = bottom. */
function rasterCell(model) {
  const W = ATLAS.CELL_W * SS, H = ATLAS.CELL_H * SS, pad = ATLAS.PAD * SS;
  const depth = new Float32Array(W * H).fill(-Infinity);
  const shade = new Float32Array(W * H);
  const mask = new Float32Array(W * H);
  const extra = new Float32Array(W * H);
  const cover = new Uint8Array(W * H);
  const ref = bakeLight(CARD_N[0], CARD_N[1], CARD_N[2]);
  const sx = (W - 2 * pad) / (2 * CARD.HALF_W), sy = (H - 2 * pad) / CARD.HEIGHT;
  const P = model.position, N = model.normal, C = model.color;
  const conifer = model.type === 0;
  for (let t = 0; t < model.triangles; t++) {
    const o = t * 9;
    const x0 = pad + (P[o] + CARD.HALF_W) * sx, y0 = pad + P[o + 1] * sy, z0 = P[o + 2];
    const x1 = pad + (P[o + 3] + CARD.HALF_W) * sx, y1 = pad + P[o + 4] * sy, z1 = P[o + 5];
    const x2 = pad + (P[o + 6] + CARD.HALF_W) * sx, y2 = pad + P[o + 7] * sy, z2 = P[o + 8];
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-6) continue;
    const nx = N[o], ny = N[o + 1], nz = N[o + 2];
    const fol = C[t * 12 + 3] / 255;
    // faces turned away from the viewer are lit as if seen from behind (cards are double sided)
    const light = bakeLight(nx, ny, nz < 0 ? -nz * 0.5 : nz, fol) / ref;
    const a0 = C[t * 12] / 255, a1 = C[t * 12 + 4] / 255, a2 = C[t * 12 + 8] / 255;
    const up = conifer ? Math.min(1, Math.max(0, (ny - 0.1) / 0.6)) : 0;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const w0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) / area;
        const w1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * z0 + w1 * z1 + w2 * z2;
        const k = py * W + px;
        if (z <= depth[k]) continue;
        depth[k] = z;
        shade[k] = (w0 * a0 + w1 * a1 + w2 * a2) * light;
        mask[k] = fol;
        extra[k] = up;
        cover[k] = 1;
      }
    }
  }
  // box filter down to the cell resolution
  const w = ATLAS.CELL_W, h = ATLAS.CELL_H;
  const out = new Float32Array(w * h * 4);
  const inv = 1 / (SS * SS);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, m = 0, e = 0, c = 0;
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const k = (y * SS + j) * W + x * SS + i;
          if (!cover[k]) continue;
          c++;
          s += shade[k];
          m += mask[k];
          e += extra[k];
        }
      }
      const o = (y * w + x) * 4;
      if (c) {
        out[o] = s / c;
        out[o + 1] = m / c;
        out[o + 2] = e / c;
      }
      out[o + 3] = c * inv;
    }
  }
  // twig noise for deciduous crowns: denser towards the trunk axis so thinned crowns keep a core
  if (!conifer) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const axis = 1 - Math.min(1, Math.abs(x + 0.5 - w / 2) / (w * 0.42));
        out[o + 2] = Math.min(1, 0.12 + 0.62 * hash2(x + model.id * 131, y) + 0.3 * axis * hash2(y, x + 57));
      }
    }
  }
  // spread colour into empty texels so bilinear filtering and mips never pull in black
  const filled = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) filled[i] = out[i * 4 + 3] > 0.02 ? 1 : 0;
  for (let pass = 0; pass < 8; pass++) {
    const next = filled.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (filled[k]) continue;
        let s = 0, m = 0, e = 0, c = 0;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const xx = x + i, yy = y + j;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h || !filled[yy * w + xx]) continue;
            const q = (yy * w + xx) * 4;
            s += out[q];
            m += out[q + 1];
            e += out[q + 2];
            c++;
          }
        }
        if (!c) continue;
        out[k * 4] = s / c;
        out[k * 4 + 1] = m / c;
        if (conifer) out[k * 4 + 2] = e / c;
        next[k] = 1;
      }
    }
    filled.set(next);
  }
  return out;
}

function coverage(level, x0, y0, w, h, scale) {
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (level.f[((y0 + y) * level.width + x0 + x) * 4 + 3] * scale >= ALPHA_REF) n++;
  }
  return n / (w * h);
}

export function makeTreeAtlas() {
  const models = buildTreeModels();
  const S = ATLAS.SIZE;
  const base = { width: S, height: S, f: new Float32Array(S * S * 4) };
  for (const m of models) {
    const cell = rasterCell(m);
    const col = m.id % CARD.COLS, row = (m.id / CARD.COLS) | 0;
    for (let y = 0; y < ATLAS.CELL_H; y++) {
      const dst = ((row * ATLAS.CELL_H + y) * S + col * ATLAS.CELL_W) * 4;
      base.f.set(cell.subarray(y * ATLAS.CELL_W * 4, (y + 1) * ATLAS.CELL_W * 4), dst);
    }
  }
  // mip chain: alpha-weighted box filter, then per-cell alpha rescale to keep the level-0 coverage
  const levels = [base];
  while (levels[levels.length - 1].width > 1) {
    const src = levels[levels.length - 1];
    const w = src.width >> 1, h = src.height >> 1;
    const dst = { width: w, height: h, f: new Float32Array(w * h * 4) };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0, pr = 0, pg = 0, pb = 0;
        for (let j = 0; j < 2; j++) {
          for (let i = 0; i < 2; i++) {
            const q = ((y * 2 + j) * src.width + x * 2 + i) * 4;
            const al = src.f[q + 3];
            r += src.f[q] * al; g += src.f[q + 1] * al; b += src.f[q + 2] * al; a += al;
            pr += src.f[q]; pg += src.f[q + 1]; pb += src.f[q + 2];
          }
        }
        const o = (y * w + x) * 4;
        if (a > 1e-4) {
          dst.f[o] = r / a; dst.f[o + 1] = g / a; dst.f[o + 2] = b / a;
        } else {
          dst.f[o] = pr / 4; dst.f[o + 1] = pg / 4; dst.f[o + 2] = pb / 4;
        }
        dst.f[o + 3] = a / 4;
      }
    }
    const L = levels.length;
    const cw = ATLAS.CELL_W >> L, ch = ATLAS.CELL_H >> L;
    if (cw >= 1 && ch >= 2) {
      for (let c = 0; c < models.length; c++) {
        const col = c % CARD.COLS, row = (c / CARD.COLS) | 0;
        const target = coverage(base, col * ATLAS.CELL_W, row * ATLAS.CELL_H, ATLAS.CELL_W, ATLAS.CELL_H, 1);
        let lo = 1, hi = 6;
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2;
          if (coverage(dst, col * cw, row * ch, cw, ch, mid) < target) lo = mid;
          else hi = mid;
        }
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const o = ((row * ch + y) * w + col * cw + x) * 4 + 3;
            dst.f[o] = Math.min(1, dst.f[o] * hi);
          }
        }
      }
    }
    levels.push(dst);
  }
  const mipmaps = levels.map((lv) => {
    const data = new Uint8Array(lv.width * lv.height * 4);
    for (let i = 0; i < lv.width * lv.height; i++) {
      data[i * 4] = Math.max(0, Math.min(255, Math.round(lv.f[i * 4] * 127.5)));
      data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(lv.f[i * 4 + 1] * 255)));
      data[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(lv.f[i * 4 + 2] * 255)));
      data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(lv.f[i * 4 + 3] * 255)));
    }
    return { width: lv.width, height: lv.height, data };
  });
  return { width: S, height: S, data: mipmaps[0].data, mipmaps };
}
