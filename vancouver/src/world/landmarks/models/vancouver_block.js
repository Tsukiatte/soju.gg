// Vancouver Block (1912), 736 Granville St between W Georgia and Robson: a 15-storey white terracotta
// office block on an H plan, crowned by the four-faced clock tower set back from the Granville front.
// Massing traced from the generic building it replaces (Overture group 8, parts 22-26): H plan to 53 m,
// rooftop penthouse to 56 m, tower base to 60 m, clock stage to 73 m (finial added above).
// Frame: yaw 45 deg (the downtown grid). Local -z points north-east towards W Georgia, -x north-west
// to Granville St (the front), +x south-east to the lane.
import { Builder, polyCollider } from '../kit.js';

export const id = 'vancouver_block';
export const yaw = Math.PI / 4;

const TERRA = 0xe4dfd3;
const TERRA_DARK = 0xcdc6b6;
const TRIM = 0xf1ede4;
const ROOF = 0x7d7a74;
const SHOP = 0x4a4440;
const BRONZE = 0x3c352c;
const FACE = [1.0, 0.93, 0.72];
const FACE_COL = 0xf4eedd;
const WARM = [1.0, 0.82, 0.55];

// H plan (part 22), front wing on Granville at x = -19.2, light courts on the Georgia / Robson sides
const PLAN = [[-7.5, -11.9], [-19.2, -11.8], [-19.1, 11.2], [-7.5, 11], [-7.6, 7.1], [9.5, 7], [9.6, 11.5], [19.2, 11.3],
  [19.1, -12.2], [9.2, -12], [9.2, -8.2], [-7.5, -8.1]];
const MAIN_TOP = 53;
const BASE_TOP = 7.6; // two-storey shopfront base
const PENT = [[-2.3, -4.6], [4.0, -4.6], [4.0, 6.6], [-2.3, 6.6]]; // part 24, to 56 m
const REAR_PENT = [[14.6, -2.1], [18.3, -2.1], [18.3, 1.7], [14.6, 1.7]]; // part 26
const TB = { x0: -13.8, x1: -2.3, z0: -8.2, z1: 7.1, top: 59.6 }; // tower base (part 23)
const CL = { x: -9.6, z: -0.5, w: 8.6, y0: 59.6, y1: 68.2 }; // clock stage (part 25)
const CLOCK_Y = 64.0;
const CLOCK_R = 2.9;
const TOWER_TOP = 73;
const FINIAL_TOP = 78;

/** outward offset of a simple polygon (mitred) */
function grow(poly, d) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  const s = Math.sign(a) || 1;
  const nrm = (p, q) => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  const n = poly.length;
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i - 1 + n) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [p[0] + ((n1[0] + n2[0]) / k) * d, p[1] + ((n1[1] + n2[1]) / k) * d];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of PLAN) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/** one clock face on a tower wall: outward axis 'x' | 'z', sign s, wall plane at `f` */
function clockFace(b, axis, s, f, along, detailed) {
  b.save();
  if (axis === 'x') b.translate(f, CLOCK_Y, along).rotateZ(-s * Math.PI / 2);
  else b.translate(along, CLOCK_Y, f).rotateX(s * Math.PI / 2);
  // local +y now points out of the wall
  if (detailed) b.cylinder(0, 0, 0, CLOCK_R + 0.45, CLOCK_R + 0.45, 0.18, TRIM, { n: 16, smooth: false });
  b.cylinder(0, 0.18, 0, CLOCK_R, CLOCK_R, 0.16, FACE_COL, { n: detailed ? 16 : 6, smooth: false, emissive: FACE });
  if (detailed) {
    b.box(0, 0.36, -0.9, 0.22, 0.08, 1.9, BRONZE); // hour hand
    b.box(0.95, 0.36, 0.55, 0.16, 0.08, 2.4, BRONZE, { rotY: 1.1 }); // minute hand
  }
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // main H block: shopfront base, terracotta shaft, cornice
  if (detailed) {
    b.prism(PLAN, foot, BASE_TOP, TERRA_DARK, { top: false });
    b.prism(grow(PLAN, 0.35), BASE_TOP, BASE_TOP + 0.9, TRIM, { top: TERRA_DARK });
    b.prism(PLAN, BASE_TOP + 0.9, MAIN_TOP - 2.4, TERRA, { top: false });
    b.prism(PLAN, MAIN_TOP - 2.4, MAIN_TOP - 1.2, TERRA_DARK, { top: false });
  } else {
    b.prism(PLAN, foot, MAIN_TOP - 1.2, TERRA, { top: false });
  }
  b.prism(grow(PLAN, 0.9), MAIN_TOP - 1.2, MAIN_TOP, TRIM, { top: ROOF });
  if (detailed) {
    b.windowRing(PLAN, 0.4, BASE_TOP - 0.6, SHOP, { style: 'ribbon', bay: 4.5, rows: 2, lit: 0.8, minLen: 3, seed: 1 });
    b.windowRing(PLAN, BASE_TOP + 1.6, MAIN_TOP - 2.8, TERRA, { style: 'punched', bay: 2.2, rows: 12, lit: 0.4, minLen: 3, seed: 5 });
    // Granville entrance: bronze canopy over the sidewalk (above 4 m, no collider)
    b.box(-20.6, 5.2, -0.5, 2.8, 0.4, 6, BRONZE, { emissive: [0.25, 0.2, 0.12] });
    b.light(-21.2, 4.8, -0.5, WARM, 4);
  }

  // rooftop penthouses
  b.prism(PENT, MAIN_TOP, 56, TERRA_DARK, { top: ROOF });
  if (detailed) b.prism(REAR_PENT, MAIN_TOP, 56, TERRA_DARK, { top: ROOF });

  // clock tower: base with corner piers and cornice
  const tbPoly = [[TB.x0, TB.z0], [TB.x1, TB.z0], [TB.x1, TB.z1], [TB.x0, TB.z1]];
  b.prism(tbPoly, MAIN_TOP, TB.top - 0.8, TERRA, { top: false });
  b.prism(grow(tbPoly, 0.5), TB.top - 0.8, TB.top, TRIM, { top: TERRA_DARK });
  if (detailed) b.windowRing(tbPoly, MAIN_TOP + 1.2, TB.top - 1.4, TERRA, { style: 'punched', bay: 2.4, rows: 1, lit: 0.3, seed: 9 });

  // clock stage, faces on all four sides
  const h = CL.w / 2;
  b.box(CL.x, TB.top, CL.z, CL.w, CL.y1 - TB.top, CL.w, TERRA, { top: false });
  if (detailed) for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.box(CL.x + sx * (h - 0.3), TB.top, CL.z + sz * (h - 0.3), 1.2, CL.y1 - TB.top - 0.1, 1.2, TRIM, { top: false });
  }
  for (const s of [-1, 1]) {
    clockFace(b, 'x', s, CL.x + s * h, CL.z, detailed);
    clockFace(b, 'z', s, CL.z + s * h, CL.x, detailed);
  }
  b.box(CL.x, CL.y1, CL.z, CL.w + 1.2, 1.0, CL.w + 1.2, TRIM, { top: TERRA_DARK });
  // upper lantern stage and pyramidal cap
  b.box(CL.x, CL.y1 + 1.0, CL.z, CL.w - 2.2, 2.4, CL.w - 2.2, TERRA, { top: false });
  if (detailed) b.box(CL.x, CL.y1 + 3.4, CL.z, CL.w - 1.4, 0.6, CL.w - 1.4, TRIM);
  b.box(CL.x, CL.y1 + 4.0, CL.z, CL.w - 2.6, TOWER_TOP - CL.y1 - 4.0, CL.w - 2.6, TERRA_DARK, { taper: 0.25 });
  b.bakeAO({ ground: foot, height: 10, base: 0.75 });
  b.ao = false;
  b.cylinder(CL.x, TOWER_TOP, CL.z, 0.18, 0.06, FINIAL_TOP - TOWER_TOP, BRONZE, { n: 4 });

  if (detailed) {
    // floodlit tower at night
    for (const s of [-1, 1]) {
      b.light(CL.x + s * (h + 1.2), CLOCK_Y, CL.z, FACE, 5);
      b.light(CL.x, CLOCK_Y, CL.z + s * (h + 1.2), FACE, 5);
    }
  }
  b.light(CL.x, FINIAL_TOP + 0.3, CL.z, [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 2.8 });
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
  return polyCollider(PLAN, footY(ctx), 6);
}

export const beacon = { x: CL.x, y: FINIAL_TOP + 6, z: CL.z };
