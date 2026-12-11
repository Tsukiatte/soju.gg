// Jameson House, 838 W Hastings (2011): flat glass office floors to about 40 m, then residential
// floors whose west face is four bulging curved glass bays, rising to 118 m, with two small heritage
// fronts kept on Hastings St (one in front of the office floors, one as the low building beside it).
// Plans and heights from the generic parts it replaces; world axes, origin at the tower.
import { Builder, polyCollider } from '../kit.js';

export const id = 'jameson_house';

const GLASS = 0x86a9b4;
const GLASS_D = 0x5e8592;
const FRAME = 0xd9e1e2;
const OFFICE = 0x9fb5bc;
const STONE = 0xb59c7c;
const STONE_L = 0xcbb89a;
const BRICK = 0x9c6f55;
const ROOF = 0x8f9294;
const WARM = [0.95, 0.8, 0.55];

// local metres, origin -17903, -8465
const RESI = [[20.8, -4], [8.6, -16], [6.2, -17.2], [3.6, -16.4], [2.4, -15.2], [2.4, -11.9], [3.4, -10.7], [2.5, -9.9], [-0.2, -12.6],
  [-3.2, -12.9], [-4.5, -12.3], [-5.8, -10], [-5.4, -7.5], [-4.3, -6.4], [-5, -5.7], [-8.1, -8.5], [-10.7, -8.8], [-12, -8.4], [-13.7, -5.1],
  [-12.1, -2.1], [-13, -1.2], [-15.8, -3.7], [-18.5, -4.4], [-20.9, -3], [-21.7, 0.3], [-20.2, 2.8], [-2.2, 19.7]]; // 40 -> 115 m
const OFFICE_P = [[20.8, -4], [8.6, -16], [2.5, -9.9], [0.9, -11.6], [-5, -5.7], [-6.7, -7.4], [-13, -1.2], [-14.6, -2.7], [-20.2, 2.8],
  [-2.2, 19.7]]; // 0 -> 40 m
const CAP = [[10.9, -5.7], [9.4, -7.1], [4.8, -2.4], [2.3, -4.7], [-1.7, -0.5], [-3.9, -2.6], [-8, 1.8], [-10.9, -1.1], [-12.8, 0.9], [-8, 5.4],
  [-6.9, 4.3], [-1.6, 9.4], [-2.7, 10.6], [-0.7, 12.6], [3.7, 7.9], [2, 6.4], [3.8, 4.6], [5.4, 6.1], [9.3, 1.9], [6.3, -1]]; // 115 -> 119 m
const HERITAGE = [[8.6, -16], [-0.1, -24.7], [-24.1, -1], [-20.2, 2.8], [-14.6, -2.7], [-13, -1.2], [-6.7, -7.4], [-5, -5.7], [0.9, -11.6],
  [2.5, -9.9]]; // the low heritage building beside the tower, 10 m
const H_OFF = 40;
const H_RES = 115;
const H_CAP = 119;
const H_HER = 10;
// Hastings St front of the office floors (A -> B, seen from the street) and of the low building
const FRONT_A = [20.8, -4];
const FRONT_B = [8.6, -16];
const FRONT2_A = [8.6, -16];
const FRONT2_B = [-0.1, -24.7];

function footY(ctx) {
  let m = 0;
  for (const p of OFFICE_P.concat(HERITAGE)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** a heritage stone front standing just proud of the wall a -> b (a left as seen from outside) */
function heritageFront(b, foot, a, c, top, color, detailed, seed) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz);
  const ang = Math.atan2(-dz, dx);
  const nx = -dz / len; // outward normal (the street side), same convention as windowWall
  const nz = dx / len;
  const mx = (a[0] + c[0]) / 2 + nx * 0.1;
  const mz = (a[1] + c[1]) / 2 + nz * 0.1;
  b.save().translate(mx, 0, mz).rotateY(ang);
  // the cornice sits on the front and covers its top (which would lie in the low building's roof)
  b.box(0, foot, 0, len - 0.4, top - foot, 0.5, color, { top: false });
  b.box(0, top, 0, len - 0.1, 0.9, 0.9, STONE_L, { top: STONE_L, bottom: STONE_L }); // cornice
  b.restore();
  if (detailed) {
    const off = 0.36;
    const A = [a[0] + nx * off + (dx / len) * 0.4, a[1] + nz * off + (dz / len) * 0.4];
    const C = [c[0] + nx * off - (dx / len) * 0.4, c[1] + nz * off - (dz / len) * 0.4];
    b.windowWall(A, C, 0.6, 4.4, color, { cols: Math.max(2, Math.round(len / 3.5)), rows: 1, style: 'ribbon', lit: 0.85, seed, night: WARM });
    b.windowWall(A, C, 5.2, top - 0.6, color, { cols: Math.max(2, Math.round(len / 2.6)), rows: Math.max(1, Math.round((top - 5.8) / 3.4)), style: 'punched', lit: 0.4, seed: seed + 1 });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // office floors, the bulging residential tower above, roof cap
  b.prism(OFFICE_P, foot, H_OFF, OFFICE, { top: ROOF });
  b.prism(RESI, H_OFF, H_RES, GLASS, { top: ROOF, bottom: detailed ? FRAME : false });
  b.prism(CAP, H_RES, H_CAP, GLASS_D, { top: ROOF });
  // white slab edges every three floors on the curved residential face
  if (detailed) {
    const ring = offsetOut(RESI, 0.22);
    for (let y = H_OFF + 6.4; y < H_RES - 2; y += 6.4) b.prism(ring, y, y + 0.4, FRAME, { top: FRAME });
  }
  // the low heritage building beside the tower (brick, stone front on Hastings)
  b.prism(HERITAGE, foot, H_HER, BRICK, { top: ROOF });
  heritageFront(b, foot, FRONT_A, FRONT_B, 13, STONE, detailed, 3);
  heritageFront(b, foot, FRONT2_A, FRONT2_B, H_HER, STONE_L, detailed, 7);
  if (detailed) {
    b.windowRing(OFFICE_P, 14.5, H_OFF - 0.8, FRAME, { style: 'ribbon', bay: 3.0, rows: 7, lit: 0.45, minLen: 3, seed: 11 });
    b.windowRing(RESI, H_OFF + 0.6, H_RES - 0.8, 0xa9c6cd, { style: 'curtain', bay: 2.6, rows: 24, lit: 0.45, minLen: 1.5, seed: 13 });
    b.windowRing(HERITAGE, 1.0, H_HER - 1.2, BRICK, { style: 'punched', bay: 3.2, rows: 2, lit: 0.35, minLen: 5, seed: 17 });
  }
  b.bakeAO({ ground: foot, height: 10, base: 0.78 });
  b.ao = false;
  if (detailed) b.light(14.7, 3, -11.5, WARM, 5);
  b.light(0, H_CAP + 1.5, 2, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.5 });
  return b.toObject(detailed ? id : id + ':far');
}

/** polygon pushed out by d along each vertex's mitred normal (any winding) */
function offsetOut(poly, d) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const s = a2 > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (p, q) => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i - 1 + n) % n], p);
    const b = nrm(p, poly[(i + 1) % n]);
    const m = [a[0] + b[0], a[1] + b[1]];
    const k = Math.max(0.35, a[0] * m[0] + a[1] * m[1]);
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const y = footY(ctx);
  return [...polyCollider(OFFICE_P, y, 6), ...polyCollider(HERITAGE, y, 6)];
}

export const beacon = { x: 0, y: 126, z: 2 };
