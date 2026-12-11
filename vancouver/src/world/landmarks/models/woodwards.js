// Woodward's, W Hastings St at Abbott: the 1903 red brick department-store building on the corner,
// restored in the 2010 redevelopment, with the big red "W" on its small Eiffel-style steel lattice
// tower (a replica of the 1927 original) lit red at night; and W43, the 43-storey triangular
// flatiron tower of the same redevelopment on the Cordova side of the block.
// Footprints traced from the generic parts they replace: the heritage block (24 m, rooftop storey to
// 28 m, lattice tower to 42 m, sign to 51 m on the scan) and W43 (114 m, crown to 121 m).
// The other low blocks of the redevelopment stay generic.
// World axes (+x east, +z south); origin = (-17320, -8075).
import { Builder, polyCollider } from '../kit.js';

export const id = 'woodwards';

const BRICK = 0x9a4a38;
const BRICK_DARK = 0x7f3c2e;
const CREAM = 0xdcd0b4;
const ROOFTOP = 0x6b6e70;
const CONCRETE = 0xbdb9b0;
const CONCRETE_DARK = 0x8f8c86;
const RUST = 0x7a3f2c;
const GREEN = 0x4f7a3a;
const STEEL = 0x34302d;
const SIGN = 0xc4261d;
const SIGN_GLOW = [1.0, 0.1, 0.06];
const GLASS = 0x2b3137;

// W43 (flatiron point to the west)
const W43 = [[-10.9, -46.8], [-51.2, -58.5], [-52.6, -58.4], [-54.1, -56.6], [-50.8, -45.6], [-22.9, -17.1], [-15.2, -15.0], [-12.7, -15.4], [-11.6, -17.7]];
const W43_CROWN = [[-10.9, -46.8], [-31.3, -52.7], [-35.0, -37.1], [-11.3, -30.2]];
const W43_CAP = [[-33.2, -44.8], [-35.0, -37.1], [-26.3, -34.6], [-24.2, -42.4]];
const W43_PODIUM = 6.0;
const W43_TOP = 114.0;
const CROWN_TOP = 120.0;
const CAP_TOP = 121.5;
// heritage block on the Hastings / Abbott corner
const HERITAGE = [[20.9, 9.6], [10.6, 47.5], [29.5, 53.2], [40.2, 14.7]];
const ROOF_STOREY = [[20.9, 9.6], [10.6, 47.5], [23.1, 51.3], [33.7, 13.0]];
const H_TOP = 22.6;
const H_CORNICE = 24.0;
const RS_TOP = 28.0;
// W tower: square lattice on the rooftop storey, rotated with the block
const WT = { x: 23.0, z: 32.9, rot: -0.269, base: RS_TOP, half0: 4.2, half1: 1.2, top: 44.0 };
const W_BOTTOM = 46.6;
const W_TOP = 51.6;

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function offset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

function footOf(ctx, poly) {
  let m = 0;
  for (const p of poly) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** a vertical strip (fin / planted wall) standing proud of the wall from a to b, sunk 0.3 m into it */
function stripOn(b, a, c, t0, t1, y0, y1, color, out) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const mx = a[0] + ux * (t0 + t1) / 2 + out[0] * 0.15;
  const mz = a[1] + uz * (t0 + t1) / 2 + out[1] * 0.15;
  b.box(mx, y0, mz, t1 - t0, y1 - y0, 0.9, color, { rotY: Math.atan2(out[0], out[1]) });
}

/** the W: four beams in a vertical plane, local x across, at the tower axis */
function letterW(b, w, detailed) {
  const pts = [[-2.6, W_TOP], [-1.3, W_BOTTOM], [0, W_TOP - 1.4], [1.3, W_BOTTOM], [2.6, W_TOP]];
  for (const rot of [0, Math.PI / 2]) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const P = ([u, y]) => [u * c, y, -u * s];
    for (let i = 0; i < 4; i++) b.beam(P(pts[i]), P(pts[i + 1]), w, w * 0.6, SIGN, { emissive: SIGN_GLOW, caps: detailed });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const fW = footOf(ctx, W43);
  const fH = footOf(ctx, HERITAGE);

  // ---- W43
  b.prism(W43, fW, W43_PODIUM, GLASS, { top: false });
  b.prism(W43, W43_PODIUM, W43_TOP, CONCRETE, { top: false });
  b.prism(offset(W43, 0.35), W43_TOP, W43_TOP + 0.9, CONCRETE_DARK, { top: CONCRETE_DARK });
  b.prism(offset(W43_CROWN, -0.4), W43_TOP + 0.9, CROWN_TOP, CONCRETE_DARK, { top: CONCRETE });
  b.prism(offset(W43_CAP, -0.4), CROWN_TOP, CAP_TOP, CONCRETE_DARK, { top: CONCRETE });
  // red-brown corner piers at the three corners of the triangle, green planted strip on the long face
  const corners = [[-11.5, -46.5], [-52.0, -57.2], [-13.0, -16.2]];
  for (const [x, z] of corners) b.box(x, W43_PODIUM, z, 2.2, W43_TOP + 0.4 - W43_PODIUM, 2.2, RUST, { top: false });
  const hypA = [-50.8, -45.6];
  const hypB = [-22.9, -17.1];
  const hypOut = [-0.714, 0.7]; // outward normal of the long (south-west) face
  stripOn(b, hypA, hypB, 16.5, 20.5, W43_PODIUM + 2, W43_TOP - 8, GREEN, hypOut);
  if (detailed) {
    stripOn(b, hypA, hypB, 7.0, 9.0, W43_PODIUM + 2, 70, RUST, hypOut);
    stripOn(b, hypA, hypB, 29.0, 31.0, 40, W43_TOP - 2, RUST, hypOut);
    // green planted strip on the Cordova face too
    stripOn(b, [-10.9, -46.8], [-51.2, -58.5], 18, 21, W43_PODIUM + 2, W43_TOP - 14, GREEN, [-0.279, -0.96]);
    b.windowRing(W43, W43_PODIUM + 0.8, W43_TOP - 0.8, CONCRETE, { style: 'ribbon', bay: 3.0, rows: 38, lit: 0.4, minLen: 4, seed: 21 });
    b.windowRing(W43, Math.max(fW + 0.5, 0.4), W43_PODIUM - 0.6, GLASS, { style: 'curtain', bay: 4.0, rows: 1, lit: 0.75, minLen: 4, seed: 23 });
    b.windowRing(offset(W43_CROWN, -0.4), W43_TOP + 1.5, CROWN_TOP - 0.8, CONCRETE_DARK, { style: 'ribbon', bay: 2.0, rows: 2, lit: 0.1, minLen: 4, seed: 25 });
  }

  // ---- heritage block
  b.prism(HERITAGE, fH, H_TOP, BRICK, { top: false });
  b.prism(offset(HERITAGE, 0.6), H_TOP, H_CORNICE, CREAM, { top: BRICK_DARK });
  b.prism(offset(ROOF_STOREY, -0.4), H_CORNICE, RS_TOP, ROOFTOP, { top: CONCRETE_DARK });
  if (detailed) {
    b.prism(offset(HERITAGE, 0.25), 4.8, 5.6, CREAM, { top: false });
    b.windowRing(HERITAGE, Math.max(fH + 0.5, 0.4), 4.4, GLASS, { style: 'curtain', bay: 3.6, rows: 1, lit: 0.7, minLen: 4, seed: 31 });
    b.windowRing(HERITAGE, 6.4, H_TOP - 0.8, BRICK, { style: 'punched', bay: 2.5, rows: 5, lit: 0.45, minLen: 4, seed: 33 });
    b.windowRing(offset(ROOF_STOREY, -0.4), H_CORNICE + 0.6, RS_TOP - 0.6, ROOFTOP, { style: 'curtain', bay: 3.0, rows: 1, lit: 0.5, minLen: 4, seed: 35 });
  }
  b.bakeAO({ ground: Math.min(fW, fH), height: 10, base: 0.78 });

  // ---- the W tower (no AO)
  b.ao = false;
  b.save().translate(WT.x, 0, WT.z).rotateY(WT.rot);
  const half = (y) => WT.half0 + (WT.half1 - WT.half0) * ((y - WT.base) / (WT.top - WT.base));
  const corner = (y, i) => {
    const h = half(y);
    return [[-h, y, -h], [h, y, -h], [h, y, h], [-h, y, h]][i];
  };
  if (detailed) {
    for (let i = 0; i < 4; i++) b.beam(corner(WT.base, i), corner(WT.top, i), 0.45, 0.45, STEEL);
    const levels = [WT.base + 0.3, 32.5, 36.5, 40.0, WT.top];
    for (const y of levels) for (let i = 0; i < 4; i++) b.beam(corner(y, i), corner(y, (i + 1) % 4), 0.3, 0.3, STEEL);
    for (let l = 0; l < levels.length - 1; l++) {
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        b.beam(corner(levels[l], i), corner(levels[l + 1], j), 0.18, 0.18, STEEL);
        b.beam(corner(levels[l], j), corner(levels[l + 1], i), 0.18, 0.18, STEEL);
      }
    }
    // observation-style deck at 36.5 m and the sign mast
    b.box(0, 36.3, 0, half(36.5) * 2 + 0.6, 0.4, half(36.5) * 2 + 0.6, STEEL);
    b.cylinder(0, WT.top, 0, 0.35, 0.25, W_BOTTOM - WT.top + 0.4, STEEL, { n: 6 });
    b.light(0, W_BOTTOM + 2.4, 0, [1.0, 0.15, 0.1], 9);
    b.light(0, W_TOP, 0, [1.0, 0.2, 0.1], 4);
  } else {
    b.box(0, WT.base, 0, WT.half0 * 2, WT.top - WT.base, WT.half0 * 2, STEEL, { taper: WT.half1 / WT.half0 });
    b.cylinder(0, WT.top, 0, 0.35, 0.25, W_BOTTOM - WT.top + 0.4, STEEL, { n: 4 });
    b.light(0, W_BOTTOM + 2.4, 0, [1.0, 0.15, 0.1], 14);
  }
  letterW(b, detailed ? 0.7 : 0.9, detailed);
  b.restore();
  b.light(-31, CAP_TOP + 0.5, -41, [1.0, 0.15, 0.1], detailed ? 2 : 4, { kind: 'blink', period: 2.4 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return `${Math.round(footOf(ctx, W43))}/${Math.round(footOf(ctx, HERITAGE))}`;
}

export function colliders(ctx) {
  return [...polyCollider(W43, footOf(ctx, W43), 6), ...polyCollider(HERITAGE, footOf(ctx, HERITAGE), 6)];
}

export const beacon = { x: WT.x, y: W_TOP + 6, z: WT.z };
