// Cathedral Place (1991), 925 W Georgia St next to Christ Church Cathedral: the pale stone postmodern
// office tower whose steep green copper roof echoes the Hotel Vancouver across the street.
// About 1,500 triangles, ~200 far.
// Massing from the two generic parts it replaces: the main block (33.5 x 53 m, to 80 m) and the
// narrower top tier (19.6 x 28.6 m), which carries the steep copper hip roof up to 116 m. Chamfered
// corners, a darker granite base with an arcade, a cornice and copper mansard at the setback, rows of
// copper dormers and a finial on the roof.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia, +x south-east to Hornby St,
// -x north-west to the cathedral.
import { Builder, polyCollider } from '../kit.js';

export const id = 'cathedral_place';
export const yaw = Math.PI / 4;

const STONE = 0xd6ccb8;
const STONE_DARK = 0xb3a88f;
const GRANITE = 0x8d8175;
const TRIM = 0xe6dece;
const COPPER = 0x5f9f86;
const COPPER_DARK = 0x4b8670;
const ROOF_FLAT = 0x6f706c;
const WARM = [1.0, 0.8, 0.5];

const X0 = -16;
const X1 = 17.4;
const Z0 = -28.6;
const Z1 = 23.9;
const CH = 3.2; // corner chamfer
const BASE_TOP = 12;
const BODY_TOP = 76;
const CORNICE_TOP = 77.5;
const MANSARD_TOP = 81;
const TIER = { x0: -9.7, x1: 9.7, z0: -14.1, z1: 14.3 };
const TIER_TOP = 98;
const ROOF_H = 16; // to 114, finial to 118
const FINIAL = 4;

const chamfer = (x0, x1, z0, z1, c) => [[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]];
const BODY = chamfer(X0, X1, Z0, Z1, CH);
const TIER_POLY = chamfer(TIER.x0, TIER.x1, TIER.z0, TIER.z1, 1.6);

function footY(ctx) {
  let m = 0;
  for (const p of BODY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** copper dormer, front face at `f` on the axis of the outward normal `dir` ('-z' | '+z' | '-x' | '+x') */
function dormer(b, dir, f, along, y) {
  const w = 2.0;
  const h = 2.6;
  const deep = 3;
  const axisZ = dir === '-z' || dir === '+z';
  const sgn = dir[0] === '-' ? 1 : -1;
  const c = f + sgn * deep / 2;
  if (axisZ) {
    b.box(along, y, c, w, h, deep, TRIM, { top: false });
    b.gable(along, y + h, c, w + 0.3, 1.4, deep, COPPER_DARK, { axis: 'z' });
    b.box(along, y + 0.4, f - sgn * 0.08, w * 0.55, h - 0.8, 0.1, 0x3a3328, { emissive: WARM });
  } else {
    b.box(c, y, along, deep, h, w, TRIM, { top: false });
    b.gable(c, y + h, along, deep, 1.4, w + 0.3, COPPER_DARK);
    b.box(f - sgn * 0.08, y + 0.4, along, 0.1, h - 0.8, w * 0.55, 0x3a3328, { emissive: WARM });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // granite base, stone shaft, cornice
  b.prism(BODY, foot, BASE_TOP, GRANITE, { top: false });
  b.prism(chamfer(X0 - 0.3, X1 + 0.3, Z0 - 0.3, Z1 + 0.3, CH), BASE_TOP, BASE_TOP + 1, TRIM, { top: false });
  b.prism(BODY, BASE_TOP + 1, BODY_TOP, STONE, { top: false });
  b.prism(chamfer(X0 - 0.5, X1 + 0.5, Z0 - 0.5, Z1 + 0.5, CH), BODY_TOP, CORNICE_TOP, TRIM, { top: ROOF_FLAT });
  // copper mansard on the setback (frustum, lifted off the cornice top)
  b.box((X0 + X1) / 2, CORNICE_TOP + 0.15, (Z0 + Z1) / 2, X1 - X0 - 1.5, MANSARD_TOP - CORNICE_TOP - 0.15, Z1 - Z0 - 1.5, COPPER,
    { taper: [(TIER.x1 - TIER.x0 + 3) / (X1 - X0 - 1.5), (TIER.z1 - TIER.z0 + 3) / (Z1 - Z0 - 1.5)], top: ROOF_FLAT });
  // top tier and its cornice
  b.prism(TIER_POLY, MANSARD_TOP - 1, TIER_TOP - 1.2, STONE, { top: false });
  b.prism(chamfer(TIER.x0 - 0.4, TIER.x1 + 0.4, TIER.z0 - 0.4, TIER.z1 + 0.4, 1.6), TIER_TOP - 1.2, TIER_TOP, TRIM, { top: STONE_DARK });

  // vertical stone piers on the long faces and corner pilasters (the postmodern verticality)
  const pier = (x, z, w, d, y0, y1) => b.box(x, y0, z, w, y1 - y0, d, STONE_DARK, { top: false });
  for (const s of detailed ? [-1, 1] : []) {
    const xf = s > 0 ? X1 : X0;
    for (const z of [-17, -6, 5, 15]) pier(xf + s * 0.35, z, 0.7, 1.6, BASE_TOP + 1, BODY_TOP);
    const zf = s > 0 ? Z1 : Z0;
    for (const x of [-7, 0.7, 8.4]) pier(x, zf + s * 0.35, 1.6, 0.7, BASE_TOP + 1, BODY_TOP);
  }

  if (detailed) {
    // arcade of tall openings in the base, punched windows above
    b.windowRing(BODY, Math.max(foot + 0.5, 0.3), BASE_TOP - 1, GRANITE, { style: 'punched', bay: 4.2, rows: 2, lit: 0.7, minLen: 4, seed: 2 });
    b.windowRing(BODY, BASE_TOP + 2, BODY_TOP - 1, STONE, { style: 'punched', bay: 2.6, rows: 16, lit: 0.4, minLen: 4, seed: 5 });
    b.windowRing(TIER_POLY, MANSARD_TOP + 0.5, TIER_TOP - 2, STONE, { style: 'punched', bay: 2.6, rows: 4, lit: 0.45, minLen: 3, seed: 9 });
    // entrance canopy on Georgia: over the sidewalk only, at least 5.6 m above it (no collider)
    const cy = Math.max(5.2, ...[-4.3, 0.7, 5.7].map((x) => ctx.heightAt(x, Z1 + 2.25) + 5.6));
    b.box(0.7, cy, Z1 + 1.15, 10, 0.5, 2.2, 0x3e3a34, { emissive: [0.25, 0.2, 0.12] });
  }
  b.bakeAO({ ground: 0, height: 12, base: 0.75 });

  // steep copper hip roof (ridge along z) with finial
  b.ao = false;
  const glow = detailed ? [0.05, 0.11, 0.08] : undefined;
  const rx = (TIER.x0 + TIER.x1) / 2;
  const rz = (TIER.z0 + TIER.z1) / 2;
  const rw = TIER.x1 - TIER.x0 + 0.6;
  const rd = TIER.z1 - TIER.z0 + 0.6;
  b.hip(rx, TIER_TOP + 0.15, rz, rw, ROOF_H, rd, COPPER, { axis: 'z', emissive: glow });
  b.cylinder(rx, TIER_TOP + ROOF_H - 0.4, rz, 0.35, 0.06, FINIAL + 0.4, COPPER_DARK, { n: 4 });
  for (const [x, z] of TIER_POLY.filter((_, i) => i % 2 === 0)) b.box(x, TIER_TOP, z, 1.2, 2.6, 1.2, TRIM, { taper: 0.35 });

  if (detailed) {
    // dormers: two rows on the long (Hornby / cathedral) slopes, one on each hip end
    const t = (y) => (y - TIER_TOP) / ROOF_H;
    const xAt = (y) => (rw / 2) * (1 - t(y));
    const rl = (rd - rw) / 2;
    const zAt = (y) => rl + (rd / 2 - rl) * (1 - t(y));
    for (const [y, zs] of [[TIER_TOP + 2, [-8, -2.7, 2.7, 8]], [TIER_TOP + 7, [-4.5, 0, 4.5]]]) {
      for (const z of zs) {
        dormer(b, '+x', rx + xAt(y) + 0.3, rz + z, y);
        dormer(b, '-x', rx - xAt(y) - 0.3, rz + z, y);
      }
    }
    dormer(b, '+z', rz + zAt(TIER_TOP + 3) + 0.3, rx, TIER_TOP + 3);
    dormer(b, '-z', rz - zAt(TIER_TOP + 3) - 0.3, rx, TIER_TOP + 3);
    for (const [x, z] of TIER_POLY.filter((_, i) => i % 2 === 0)) b.light(x, TIER_TOP + 3, z, [0.75, 0.95, 0.8], 4);
    b.light(0.7, 4.5, Z1 + 1.5, WARM, 5);
  }
  b.light(rx, TIER_TOP + ROOF_H + FINIAL + 0.3, rz, [1.0, 0.15, 0.1], detailed ? 2.2 : 4.5, { kind: 'blink', period: 2.9 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BODY, footY(ctx), BASE_TOP);
}

export const beacon = { x: 0, y: 124, z: 0 };
