// Pure wheel generators (no three.js): detailed wheel mesh with polar UVs for the rim texture,
// a crude merged wheel for LOD1, and the procedural rim-face textures.
//
// Wheel local frame: axle along X, outer face at +X, centre at the origin.
//   buildWheel(mb, {radius, width, rimRadius, sides})   adds a detailed wheel to a MeshBuilder
//   addWheelLod1(mb, cx, cy, cz, side, {radius, width, rimRadius}, rimMat)   8-sided wheel, vertex colours only
//   rimTexturePixels(style, size) -> Uint8Array RGBA (rgb = grey level, a = "metal" mask that takes the rim colour)
//   RIM_STYLES : names accepted by rimTexturePixels
import { mat } from './_mesh.js';

/** Fraction of the texture radius where the rim ends and the tyre sidewall begins. */
export const RIM_UV = 0.72;
const RUBBER_UV = [0.012, 0.012]; // a texel in the texture corner = plain rubber

const TYRE = mat(0xffffff, { r: 0.0, m: 1, g: 20, cr: 75 });
const TYRE_L1 = mat(0x17171a, { r: 0.0, m: 1, g: 20, cr: 75 });

export function wheelSides(radius) {
  return radius > 0.37 ? 16 : radius > 0.3 ? 14 : 12;
}

export function buildWheel(mb, w) {
  const R = w.radius;
  const hw = w.width / 2;
  const rr = Math.min(w.rimRadius, R - 0.035);
  const n = w.sides || wheelSides(R);
  const bev = Math.min(0.02, hw * 0.3);
  const dish = Math.min(0.05, w.width * 0.22);
  // rings: [x, radius, uvRadius (0..1 of the texture half-size) or -1 for plain rubber]
  const rings = [
    [-hw, R * 0.6, -1],
    [-hw, R - bev, -1],
    [-hw + bev, R, -1],
    [hw - bev, R, -1],
    [hw, R - bev, 1 - (bev / (R - rr)) * (1 - RIM_UV)],
    [hw - 0.004, rr + 0.004, RIM_UV + 0.01],
    [hw - 0.014, rr, RIM_UV],
    [hw - dish, rr * 0.8, RIM_UV * 0.8],
  ];
  const pt = (ring, i) => {
    const a = (i / n) * Math.PI * 2;
    return [ring[0], Math.cos(a) * ring[1], Math.sin(a) * ring[1]];
  };
  const uvOf = (ring, i) => {
    if (ring[2] < 0) return RUBBER_UV;
    const a = (i / n) * Math.PI * 2;
    return [0.5 + 0.5 * ring[2] * Math.cos(a), 0.5 + 0.5 * ring[2] * Math.sin(a)];
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k];
    const B = rings[k + 1];
    for (let i = 0; i < n; i++) {
      const j = i + 1;
      mb.quad(pt(A, i), pt(A, j), pt(B, j), pt(B, i), TYRE, uvOf(A, i), uvOf(A, j), uvOf(B, j), uvOf(B, i));
    }
  }
  // inner cap (dark) and hub fan (textured)
  const inner = rings[0];
  const last = rings[rings.length - 1];
  const hubX = hw - dish * 0.7;
  for (let i = 0; i < n; i++) {
    const j = i + 1;
    mb.tri([-hw, 0, 0], pt(inner, j), pt(inner, i), TYRE, RUBBER_UV, RUBBER_UV, RUBBER_UV);
    mb.tri([hubX, 0, 0], pt(last, i), pt(last, j), TYRE, [0.5, 0.5], uvOf(last, i), uvOf(last, j));
  }
}

/** Crude wheel merged into the LOD1 body: tread + tyre ring + rim disc, vertex colours only. */
export function addWheelLod1(mb, cx, cy, cz, side, w, rimMat, n = 8) {
  const R = w.radius;
  const hw = w.width / 2;
  const rr = Math.min(w.rimRadius, R - 0.04);
  const P = (x, r, i) => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return [cx + side * x, cy + Math.cos(a) * r, cz + Math.sin(a) * r];
  };
  const ref = [cx, cy, cz];
  for (let i = 0; i < n; i++) {
    const j = i + 1;
    mb.quadOut(P(-hw, R, i), P(hw, R, i), P(hw, R, j), P(-hw, R, j), TYRE_L1, ref);
    mb.quadOut(P(hw, R, i), P(hw - 0.01, rr, i), P(hw - 0.01, rr, j), P(hw, R, j), TYRE_L1, [cx - side, cy, cz]);
    mb.triOut([cx + side * (hw - 0.03), cy, cz], P(hw - 0.01, rr, i), P(hw - 0.01, rr, j), rimMat, [cx - side, cy, cz]);
  }
}

export const RIM_STYLES = ['steel', 'five', 'twin5', 'six', 'seven', 'multi', 'mesh', 'aero', 'offroad', 'truck'];

/**
 * Wheel face texture: tyre sidewall outside RIM_UV, rim inside. rgb is a grey level that the
 * wheel material multiplies with the rim colour where alpha (metal mask) is set.
 */
export function rimTexturePixels(style = 'five', size = 128) {
  const px = new Uint8Array(size * size * 4);
  const S = {
    steel: { spokes: 0, holes: 8, hub: 0.2 },
    five: { spokes: 5, w0: 0.13, w1: 0.09, hub: 0.17 },
    twin5: { spokes: 5, w0: 0.1, w1: 0.11, split: 0.045, hub: 0.15 },
    six: { spokes: 6, w0: 0.1, w1: 0.075, hub: 0.16 },
    seven: { spokes: 7, w0: 0.085, w1: 0.06, hub: 0.16 },
    multi: { spokes: 10, w0: 0.05, w1: 0.04, hub: 0.14 },
    mesh: { spokes: 14, w0: 0.032, w1: 0.03, hub: 0.13, cross: true },
    aero: { spokes: 5, w0: 0.26, w1: 0.2, hub: 0.2 },
    offroad: { spokes: 6, w0: 0.14, w1: 0.12, hub: 0.24, bolts: 12 },
    truck: { spokes: 0, holes: 5, hub: 0.34, bolts: 10 },
  }[style] || { spokes: 5, w0: 0.13, w1: 0.09, hub: 0.17 };
  const rim = RIM_UV;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const th = Math.atan2(dy, dx);
      let g = 22; // rubber
      let a = 0;
      if (r > rim) {
        // sidewall: a faint raised ring and a lighter shoulder
        g = 20 + (r > 0.8 && r < 0.83 ? 14 : 0) + (r > 0.95 ? 6 : 0);
      } else {
        const rn = r / rim; // 0..1 inside the rim
        let metal = rn > 0.9; // rim lip
        let shade = rn > 0.9 ? 1 - (rn - 0.9) * 2.5 : 0.86;
        if (rn < S.hub) {
          metal = true;
          shade = rn < S.hub * 0.45 ? 0.55 : 0.8;
        } else if (S.spokes) {
          const seg = (Math.PI * 2) / S.spokes;
          let d = (((th % seg) + seg) % seg) - seg / 2; // angle to the nearest spoke centre
          if (S.cross) d += (rn - 0.5) * 0.5 * (Math.floor(th / seg) % 2 ? 1 : -1);
          const w = S.w0 + (S.w1 - S.w0) * rn;
          let dist = Math.abs(d) * rn;
          if (S.split) dist = Math.abs(dist - S.split);
          if (dist < w * (S.split ? 0.38 : 1)) {
            metal = true;
            shade = 0.8 + 0.2 * (1 - dist / w);
          }
        } else if (S.holes) {
          metal = true;
          shade = 0.72;
          const seg = (Math.PI * 2) / S.holes;
          const d = (((th % seg) + seg) % seg) - seg / 2;
          const hx = d * 0.66;
          const hy = rn - 0.66;
          if (hx * hx + hy * hy < 0.012) metal = false;
        }
        if (S.bolts && rn > 0.8 && rn < 0.9) {
          const seg = (Math.PI * 2) / S.bolts;
          const d = (((th % seg) + seg) % seg) - seg / 2;
          if (Math.abs(d) < 0.08) shade = 0.5;
        }
        if (metal) {
          g = Math.round(255 * shade);
          a = 255;
        } else {
          g = rn < 0.62 ? 46 : 12; // brake disc glimpse behind the spokes, then shadow
        }
      }
      const i = (y * size + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = g;
      px[i + 3] = a;
    }
  }
  return px;
}
