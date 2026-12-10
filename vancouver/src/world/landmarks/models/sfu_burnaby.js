// Simon Fraser University, Burnaby Mountain: Arthur Erickson's Academic Quadrangle (1965), a square
// ring of raw grey concrete oversailing a glazed ground floor on a column line, around a lawn
// with a long reflecting pond. Building model in world axes (no `yaw`), about 1,500 triangles,
// far LOD about 200.
//
// Measured from work/landmark_ref/sfu_burnaby.{png,json} (local metres, +x east, +z south):
// OUTER / COURT are the Overture "Academic Quadrangle" outline and its hole (the ring is turned
// 13.4 deg from the compass), LiDAR p50 12.9 m / p90 15.9 m => roof 15.5 m, cornice to 16.6 m.
// The library, Convocation Mall and science buildings around it are generic buildings.
import { Builder, polyCollider } from '../kit.js';

export const id = 'sfu_burnaby';

const CONCRETE = 0xa7a49c;
const CONCRETE_DARK = 0x8a877f;
const ROOF = 0x7d7d78;
const GLASS = 0x5d7680;
const WATER = 0x3f6f84;
const LAMP = [1.0, 0.88, 0.66];

const BODY_Y = 5.5; // first-floor line (underside of the overhang)
const ROOF_Y = 15.5;
const CORNICE = 1.1;
const GROW = 0.8; // radial growth of the outline (>= 0.55 m perpendicular at the corners)
const LEDGE = 3.2; // depth of the first-floor overhang beyond the outline
const COL_STEP = 9;

const OUTER = [[14.5, 52.5], [81.7, 68.5], [111.9, 75.7], [127.7, 9.8], [143.2, -55], [13.7, -85.8], [6.6, -56], [-1.6, -21.9],
  [-5.2, -6.7], [-17.6, 44.9], [12.9, 52.2]];
const COURT = [[11.3, -18.8], [19.5, -52.9], [23.5, -69.5], [127.2, -44.9], [114.9, 6.7], [102.2, 59.6], [-1.6, 35]];
const U = [Math.cos(0.234), Math.sin(0.234)]; // along the ring's east-west sides
const V = [-U[1], U[0]];

function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    z += p[1] / poly.length;
  }
  return [x, z];
}
const C = centroid(COURT);
/** grow (d > 0) or shrink a nearly square ring outline about the courtyard centre */
const grow = (poly, d) => poly.map(([x, z]) => {
  const r = Math.hypot(x - C[0], z - C[1]);
  return [C[0] + ((x - C[0]) * (r + d)) / r, C[1] + ((z - C[1]) * (r + d)) / r];
});
const rect = (cx, cz, hu, hv) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) =>
  [cx + U[0] * a * hu + V[0] * c * hv, cz + U[1] * a * hu + V[1] * c * hv]);
const POND = rect(C[0] - V[0] * -27, C[1] - V[1] * -27, 30, 4.5);

function footY(ctx) {
  let m = 0;
  for (const p of OUTER) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2.5;
}

/** column stations along a closed outline, every COL_STEP metres */
function columns(poly) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / COL_STEP);
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, a[1] + ((b[1] - a[1]) * (k + 0.5)) / n]);
  }
  return out;
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  // the concrete ring, grown GROW m round the generic building that is still drawn on this outline
  // (replace: false), so that building stays hidden inside it
  const out = grow(OUTER, GROW);
  const court = grow(COURT, -GROW);
  b.prism(out, foot, ROOF_Y, CONCRETE, { top: false, holes: [court] });
  // first-floor overhang: the upper storeys oversail a glazed ground floor carried on a column line
  b.prism(grow(OUTER, LEDGE), BODY_Y - 0.7, BODY_Y, CONCRETE_DARK, { bottom: true, holes: [grow(COURT, -LEDGE)] });
  b.prism(grow(OUTER, GROW + 0.7), ROOF_Y, ROOF_Y + CORNICE, CONCRETE_DARK, { top: ROOF, holes: [grow(COURT, -GROW - 0.7)] });
  if (!far) {
    // glazed ground floor and deep horizontal window bands on both faces of the ring
    b.windowRing(out, 0.3, BODY_Y - 1, GLASS, { style: 'curtain', bay: 4.5, rows: 1, lit: 0.65, minLen: 20, seed: 4 });
    b.windowRing(court, 0.3, BODY_Y - 1, GLASS, { style: 'curtain', bay: 4.5, rows: 1, lit: 0.65, minLen: 20, seed: 8 });
    b.windowRing(out, BODY_Y + 1.4, ROOF_Y - 1.2, CONCRETE, { style: 'ribbon', bay: 4.5, rows: 2, lit: 0.5, minLen: 20 });
    b.windowRing(court, BODY_Y + 1.4, ROOF_Y - 1.2, CONCRETE, { style: 'ribbon', bay: 4.5, rows: 2, lit: 0.5, minLen: 20, seed: 11 });
    // columns under the overhang on both faces
    for (const [poly, d] of [[OUTER, LEDGE - 0.7], [COURT, -(LEDGE - 0.7)]]) {
      for (const [x, z] of columns(grow(poly, d))) {
        const g = Math.min(0, ctx.heightAt(x, z)) - 1;
        b.box(x, g, z, 0.9, BODY_Y - 0.7 - g + 0.05, 0.9, CONCRETE, { top: false });
      }
    }
    // roof plant boxes on the north and south wings
    b.prism(rect(C[0] - V[0] * 62, C[1] - V[1] * 62, 10, 4), ROOF_Y + CORNICE, ROOF_Y + CORNICE + 2.2, CONCRETE_DARK);
    b.prism(rect(C[0] + V[0] * 62, C[1] + V[1] * 62, 14, 4), ROOF_Y + CORNICE, ROOF_Y + CORNICE + 2.2, CONCRETE_DARK);
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.7 });

  // reflecting pond: a concrete kerb and the water just inside it
  const [px, pz] = centroid(POND);
  const pg = ctx.heightAt(px, pz);
  b.ao = false;
  b.prism(grow2(POND, 1.2), pg - 1, pg + 0.45, CONCRETE, { top: false });
  b.prism(POND, pg - 1, pg + 0.3, WATER, { top: WATER });
  // night: lamps along the courtyard side of the ring
  if (!far) for (const [x, z] of columns(grow(COURT, 3)).filter((_, i) => i % 3 === 0)) b.light(x, BODY_Y - 0.6, z, LAMP, 3);
  else for (const [x, z] of grow(OUTER, 2)) b.light(x, ROOF_Y, z, LAMP, 8);
  return b.toObject(far ? id + ':far' : id);
}

/** grow a convex quad about its own centre */
function grow2(poly, d) {
  const [cx, cz] = centroid(poly);
  return poly.map(([x, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    const su = Math.sign(dx * U[0] + dz * U[1]);
    const sv = Math.sign(dx * V[0] + dz * V[1]);
    return [x + (U[0] * su + V[0] * sv) * d, z + (U[1] * su + V[1] * sv) * d];
  });
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

/** cars hit the glazed ground-floor walls */
export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(grow(OUTER, GROW), f, BODY_Y), ...polyCollider(grow(COURT, -GROW), f, BODY_Y)];
}

export const beacon = { x: C[0], y: 26, z: C[1] };
