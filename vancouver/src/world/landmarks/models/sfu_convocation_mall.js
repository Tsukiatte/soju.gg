// Simon Fraser University, Convocation Mall: the great glazed roof over the mall between the W.A.C. Bennett
// Library (north) and the Maggie Benston Centre / Student Union (south), carried on four concrete towers,
// each a pair of piers joined by tie beams. White steel trusses (two primary trusses on the towers along
// the mall, transverse trusses across it) under a shallow glass gable that glows at night.
// North of the mall: the W.A.C. Bennett Library block (replaces its generic LiDAR box, 30.7 m): glazed ground
// floor, ribbon windows on the mall side, deep vertical concrete fins on the north side.
// West of the roof, on the plaza by the Rotunda: "SFU" in large plain red block letters (the game's block
// face, not the university's wordmark) on a concrete plinth beside the plaza fountain (OSM outline), read
// from Gaglardi Way coming up from the south-west.
//
// Placement from the generic LiDAR box it replaces (major 14_12:0:22, 89 x 39 m, turned 13.3 deg like
// the Academic Quadrangle): origin = its centroid (world -3562.35, -7705.75). The roof is built in the
// mall frame (b.yaw(13.3 deg): local +x along the mall towards the AQ, -z towards the library). The
// library (south face 0.7 m off the mall edge) and the MBC stay generic buildings; the roof stops 0.9 m
// short of both. Roof heights are from memory of photos (no LiDAR: the glass is not in the DSM).
import { Builder, boxCollider, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'sfu_convocation_mall';

const DEG = Math.PI / 180;
const AXIS = 13.3; // bearing of the mall frame's -z (towards the library); +x runs along bearing 103.3
const CONCRETE = 0xb2aea5;
const CONCRETE_2 = 0xa8a49b;
const STEEL = 0xdfe2e2;
const STEEL_FAR = 0xc9cdcd;
const GLASS_TOP = 0x86a8b6;
const GLASS_UNDER = 0xc5d8df;
const GLASS_GLOW = [0.55, 0.56, 0.5];
const PLANTED = 0x587f45;
const RED = 0xb01c2e;
const RED_GLOW = [0.85, 0.12, 0.16];
const LAMP = [1.0, 0.9, 0.72];

const HL = 46.3; // half length of the roof (local x)
const HW = 19.1; // half width (local z)
const EAVE = 20.3; // underside of the glass at the eaves (m over the origin ground)
const RIDGE = 21.6; // underside at the ridge (z = 0)
const SLAB = 0.18;
const PIER = 1.5; // pier section
const PIER_TOP = 17.4;
const TOWERS = [[-28, -16.6], [28, -16.6], [-28, 16.6], [28, 16.6]];
const PAIR = 1.7; // half distance between the two piers of a tower (along x)
const TRUSS_X = [-44, -33, -22, -11, 0, 11, 22, 33, 44];

// "SFU": world-axis offsets from the origin (plaza west of the roof, facing Gaglardi Way where it comes up
// from the south-west; read through the gap between the Rotunda and the mall). It stands just west of the
// plaza fountain (OSM way 737376181), clear of the basin.
const SFU = { x: -63.65, z: -12.25, facing: 248, cap: 3.2, depth: 0.45 };
// the decorative fountain on the plaza (OSM way 737376181, amenity=fountain), world-axis offsets from the origin
const FOUNTAIN = [[-59.95, -13.25], [-59.35, -15.75], [-61.05, -16.15], [-60.55, -18.55], [-59.05, -18.15], [-58.55, -20.45],
  [-56.45, -19.95], [-56.05, -21.85], [-52.95, -21.15], [-53.35, -19.45], [-50.85, -18.85], [-51.35, -16.75], [-50.05, -16.45],
  [-50.75, -13.45], [-52.25, -13.85], [-52.85, -11.35], [-54.95, -11.85], [-55.45, -10.15], [-58.35, -10.85], [-57.85, -12.75]];
const WATER = 0x4f8fa3;
const WATER_GLOW = [0.18, 0.32, 0.4];
const PLINTH = { len: 9.6, dep: 1.9, h: 0.75 };

/** mall frame (local) -> model offsets in world axes */
function M(x, z) {
  const c = Math.cos(AXIS * DEG);
  const s = Math.sin(AXIS * DEG);
  return [x * c - z * s, x * s + z * c];
}

function glassY(z) {
  return RIDGE - ((RIDGE - EAVE) * Math.abs(z)) / HW;
}

function roof(b, far) {
  // glass gable: top and underside, eave edges and gable ends in steel
  const e0 = EAVE;
  const r0 = RIDGE;
  const t = SLAB;
  const top = GLASS_TOP;
  for (const sz of [-1, 1]) {
    const zE = sz * HW;
    b.quad([-HL, e0 + t, zE], [HL, e0 + t, zE], [HL, r0 + t, 0], [-HL, r0 + t, 0], top, { out: [0, 1, sz * 0.07], emissive: GLASS_GLOW });
    b.quad([-HL, e0, zE], [HL, e0, zE], [HL, r0, 0], [-HL, r0, 0], GLASS_UNDER, { out: [0, -1, -sz * 0.07], emissive: GLASS_GLOW });
    b.quad([-HL, e0, zE], [HL, e0, zE], [HL, e0 + t, zE], [-HL, e0 + t, zE], STEEL, { out: [0, 0, sz] });
  }
  for (const sx of [-1, 1]) {
    b.tri([sx * HL, e0 + t, -HW], [sx * HL, e0 + t, HW], [sx * HL, r0 + t, 0], STEEL, { out: [sx, 0, 0] });
    b.tri([sx * HL, e0, -HW], [sx * HL, e0, HW], [sx * HL, e0 + t, HW], STEEL, { out: [sx, 0, 0] });
    b.tri([sx * HL, e0, -HW], [sx * HL, e0 + t, HW], [sx * HL, e0 + t, -HW], STEEL, { out: [sx, 0, 0] });
  }
  if (far) return;
  // glazing bars on top of the glass (sit 0.03 m into the slab: no shared planes)
  for (let x = -HL + 3.85; x < HL - 1; x += 7.7) {
    for (const sz of [-1, 1]) b.beam([x, e0 + t + 0.06, sz * (HW - 0.1)], [x, r0 + t + 0.06, 0], 0.16, 0.18, STEEL);
  }
  b.beam([-HL + 0.1, r0 + t + 0.1, 0], [HL - 0.1, r0 + t + 0.1, 0], 0.4, 0.26, STEEL);
}

function structure(b) {
  // primary trusses along the mall on the towers, transverse trusses across it (offset in y: no shared planes)
  for (const z of [-16.6, 16.6]) {
    b.truss([-HL + 0.4, PIER_TOP + 0.25, z], [HL - 0.4, PIER_TOP + 0.25, z], 2.3, 12, STEEL, { chord: 0.5, web: 0.28 });
  }
  for (const x of TRUSS_X) {
    b.truss([x, PIER_TOP + 0.62, -HW + 0.3], [x, PIER_TOP + 0.62, HW - 0.3], 1.75, 6, STEEL, { chord: 0.34, web: 0.2 });
  }
}

function towers(b, ctx, far) {
  for (const [tx, tz] of TOWERS) {
    let g = Infinity;
    for (const dx of [-PAIR - 1, PAIR + 1]) for (const dz of [-1, 1]) {
      const [wx, wz] = M(tx + dx, tz + dz);
      g = Math.min(g, ctx.heightAt(wx, wz));
    }
    const y0 = g - 1.2;
    if (far) {
      b.box(tx, y0, tz, PAIR * 2 + PIER, PIER_TOP - y0, PIER, CONCRETE, { top: false });
      continue;
    }
    for (const sx of [-1, 1]) b.box(tx + sx * PAIR, y0, tz, PIER, PIER_TOP + 0.1 - y0, PIER, CONCRETE, { top: CONCRETE_2 });
    // tie beams: 1.3 m deep (the piers are 1.5: no shared side planes)
    for (const [ya, h] of [[PIER_TOP - 1.4, 1.3], [9.2, 0.9]]) b.box(tx, ya, tz, PAIR * 2 - PIER + 0.3, h, 1.3, CONCRETE_2, { bottom: true });
  }
}

/** "SFU" in red block letters, solid from every side: raised front, mirrored flat back caps */
function sfuLetters(b, ctx, far) {
  const { x, z, facing, cap, depth } = SFU;
  const c = Math.cos(facing * DEG);
  const s = Math.sin(facing * DEG);
  const W = (lx, lz) => [x + lx * c - lz * s, z + lx * s + lz * c];
  let gLo = Infinity;
  let gHi = -Infinity;
  for (const lx of [-PLINTH.len / 2, 0, PLINTH.len / 2]) for (const lz of [-PLINTH.dep / 2, PLINTH.dep / 2]) {
    const [wx, wz] = W(lx, lz);
    const g = ctx.heightAt(wx, wz);
    gLo = Math.min(gLo, g);
    gHi = Math.max(gHi, g);
  }
  const pTop = gHi + PLINTH.h;
  b.save().translate(x, 0, z).yaw(facing * DEG);
  segBox(b, 0, 0, PLINTH.len, PLINTH.dep, gLo - 0.8, pTop, CONCRETE, CONCRETE, true);
  if (far) {
    b.box(0, pTop - 0.05, 0, PLINTH.len - 1.6, cap, depth, RED, { emissive: RED_GLOW });
    b.restore();
    return;
  }
  b.ao = false;
  const proud = 0.06;
  const base = pTop - 0.04; // letters start 4 cm inside the plinth top: no shared plane, no gap
  // anchor plane at z = depth / 2 - proud: the letter faces span z = -depth / 2 .. depth / 2 (centred on the plinth)
  addText(b, 'SFU', { x: 0, y: base, z: depth / 2 - proud, valign: 'bottom', facing: 0, height: cap, depth, proud, color: RED, glow: RED_GLOW, spacing: 0.22 });
  // back caps: the same layout mirrored in x, facing +z, closing the letters at their back plane z = depth / 2 - 2 * proud
  b.save();
  b.m.multiply(MIRROR_X);
  addText(b, 'SFU', { x: 0, y: base, z: depth / 2 - 3 * proud, valign: 'bottom', facing: 180, height: cap, proud, color: RED, glow: RED_GLOW, spacing: 0.22 });
  b.restore();
  b.ao = true;
  for (const lx of [-3.2, 3.2]) b.light(lx, pTop + 0.2, -PLINTH.dep / 2 - 0.4, LAMP, 2.2);
  b.restore();
}

let MIRROR_X = null;

/** polygon offset inwards by d (mitred corners); ring without a repeated last point, any winding */
function inset(poly, d) {
  const n = poly.length;
  let a = 0;
  for (let i = 0; i < n; i++) a += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const s = a > 0 ? 1 : -1;
  const nrm = (p, q) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(s * -(q[1] - p[1])) / l, (s * (q[0] - p[0])) / l];
  };
  return poly.map((v, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], v);
    const n2 = nrm(v, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [v[0] + (n1[0] + n2[0]) * k, v[1] + (n1[1] + n2[1]) * k];
  });
}

/** ground range under the fountain outline */
function fountainGround(ctx) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, z] of FOUNTAIN) {
    const g = ctx.heightAt(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return [lo, hi];
}

/**
 * The plaza fountain: a low concrete basin on the OSM outline, a 0.35 m kerb (top ring + inner wall) and the
 * water 0.12 m under the kerb top. The water solid is inset 0.3 m, so its sides stay hidden inside the kerb
 * (the kerb's inner wall is at 0.35 m): no shared planes.
 */
function fountain(b, ctx, far) {
  const [lo, hi] = fountainGround(ctx);
  const rim = hi + 0.45;
  const wTop = rim - 0.12;
  const kIn = inset(FOUNTAIN, 0.35);
  b.prism(FOUNTAIN, lo - 0.5, rim, CONCRETE_2, { top: far ? WATER : false });
  if (far) return;
  b.prism(inset(FOUNTAIN, 0.3), lo - 0.5, wTop, WATER, { top: WATER, bottom: true, emissive: WATER_GLOW });
  const n = FOUNTAIN.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, az] = FOUNTAIN[i];
    const [cx, cz] = FOUNTAIN[j];
    const [ix, iz] = kIn[i];
    const [jx, jz] = kIn[j];
    b.quad([ax, rim, az], [cx, rim, cz], [jx, rim, jz], [ix, rim, iz], CONCRETE, { out: [0, 1, 0] });
    // inner wall faces the water: outward vector = from the kerb towards the inset ring
    const mx = (ix + jx) / 2 - (ax + cx) / 2;
    const mz = (iz + jz) / 2 - (az + cz) / 2;
    b.quad([ix, wTop - 0.15, iz], [jx, wTop - 0.15, jz], [jx, rim, jz], [ix, rim, iz], CONCRETE_2, { out: [mx, 0, mz] });
  }
  // underwater lamps (the fountain is lit)
  for (const [x, z] of [[-55.5, -16.0], [-58.2, -15.6], [-52.8, -16.4], [-55.1, -13.2], [-55.9, -18.8]]) b.light(x, wTop + 0.1, z, [0.55, 0.85, 1.0], 1.6);
}

/**
 * Box centred on (cx, cz) of the current frame, len along x, dep along z, from y0 to y1, no bottom; the long
 * sides are cut into <= 1.2 m pieces edge to edge (vertices along the foot for the ground checks).
 */
function segBox(b, cx, cz, len, dep, y0, y1, color, top, bottom = false) {
  const hl = len / 2;
  const hd = dep / 2;
  const ns = Math.max(1, Math.ceil(len / 1.2));
  for (let k = 0; k < ns; k++) {
    const xa = cx - hl + (len * k) / ns;
    const xb = cx - hl + (len * (k + 1)) / ns;
    for (const sz of [-1, 1]) b.quad([xa, y0, cz + sz * hd], [xb, y0, cz + sz * hd], [xb, y1, cz + sz * hd], [xa, y1, cz + sz * hd], color, { out: [0, 0, sz] });
  }
  for (const sx of [-1, 1]) b.quad([cx + sx * hl, y0, cz - hd], [cx + sx * hl, y0, cz + hd], [cx + sx * hl, y1, cz + hd], [cx + sx * hl, y1, cz - hd], color, { out: [sx, 0, 0] });
  b.quad([cx - hl, y1, cz - hd], [cx + hl, y1, cz - hd], [cx + hl, y1, cz + hd], [cx - hl, y1, cz + hd], top, { out: [0, 1, 0] });
  // buried underside (closes the solid for the seating audit, never seen)
  if (bottom) b.quad([cx - hl, y0, cz - hd], [cx + hl, y0, cz - hd], [cx + hl, y0, cz + hd], [cx - hl, y0, cz + hd], color, { out: [0, -1, 0] });
}

// W.A.C. Bennett Library, north of the mall (mall frame): the generic LiDAR box major 14_12:0:21 (30.7 m) in
// local x -53..54, z -56.8..-19.4 (north face kept 4.4 m short of it, clear of the end of the service road); modelled as one block with a glazed ground floor, ribbon windows on the
// mall side and the ends, and vertical concrete fins in front of a glass wall on the north side.
const LIB = { x0: -52.5, x1: 53.5, z0: -52.4, z1: -19.8, top: 27.2 };
const DOCK_X = 31.3; // the library's service road (road data, unnamed cls 6) ends at the north face here: no fins
const GLASS = 0x56707a;
const LIB_STEP = 3.0;

function library(b, ctx, far) {
  const { x0, x1, z0, z1, top } = LIB;
  let lo = Infinity;
  for (let k = 0; k <= 10; k++) for (const z of [z0, (z0 + z1) / 2, z1]) {
    const [wx, wz] = M(x0 + ((x1 - x0) * k) / 10, z);
    lo = Math.min(lo, ctx.heightAt(wx, wz));
  }
  const foot = lo - 1.5;
  const poly = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  b.prism(poly, foot, top, CONCRETE, { top: CONCRETE_2 });
  // cornice and roof plant room: overlap the block (no shared planes)
  b.prism([[x0 - 0.4, z0 - 0.4], [x1 + 0.4, z0 - 0.4], [x1 + 0.4, z1 + 0.4], [x0 - 0.4, z1 + 0.4]], top - 0.9, top + 0.35, CONCRETE_2, { bottom: true });
  if (far) return;
  b.box((x0 + x1) / 2 + 12, top + 0.3, (z0 + z1) / 2, 24, 3.2, 12, CONCRETE_2);
  // ground floor glazing on every side from 0.2 m over the highest ground along that side
  const sides = [[[x0, z1], [x1, z1]], [[x1, z1], [x1, z0]], [[x1, z0], [x0, z0]], [[x0, z0], [x0, z1]]];
  for (const [a, c] of sides) {
    let hi = -Infinity;
    for (let k = 0; k <= 12; k++) {
      const [wx, wz] = M(a[0] + ((c[0] - a[0]) * k) / 12, a[1] + ((c[1] - a[1]) * k) / 12);
      hi = Math.max(hi, ctx.heightAt(wx, wz));
    }
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    b.windowWall(a, c, hi + 0.2, lo + 4.6, GLASS, { style: 'curtain', cols: Math.round(len / 4), rows: 1, lit: 0.6, seed: 3 });
  }
  // upper floors: ribbon windows on the mall (south) side and the ends
  b.windowWall([x0, z1], [x1, z1], lo + 5.9, top - 1.6, CONCRETE, { style: 'ribbon', cols: 26, rows: 5, lit: 0.55, seed: 5 });
  b.windowWall([x1, z1], [x1, z0], lo + 5.9, top - 1.6, CONCRETE, { style: 'ribbon', cols: 9, rows: 5, lit: 0.55, seed: 6 });
  b.windowWall([x0, z0], [x0, z1], lo + 5.9, top - 1.6, CONCRETE, { style: 'ribbon', cols: 9, rows: 5, lit: 0.55, seed: 7 });
  // north side: dark glass wall behind deep vertical fins (0.1 m into the wall, 0.9 m out, up into the cornice)
  b.windowWall([x1, z0], [x0, z0], lo + 5.9, top - 1.6, GLASS, { style: 'curtain', cols: 35, rows: 5, lit: 0.6, seed: 8 });
  for (let x = x0 + LIB_STEP; x < x1 - 1; x += LIB_STEP) if (Math.abs(x - DOCK_X) > 4.5) b.box(x, lo + 5.2, z0 - 0.4, 0.45, top - 0.85 - (lo + 5.2), 1.0, CONCRETE, { bottom: true });
}

/** two rows of low planter benches down the middle of the mall (mall frame), each in three level pieces */
function planters(b, ctx) {
  for (const z of [-7, 7]) {
    for (const [x0, x1] of [[-14, -5.5], [-4.25, 4.25], [5.5, 14]]) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k <= 4; k++) for (const dz of [-1, 1]) {
        const [wx, wz] = M(x0 + ((x1 - x0) * k) / 4, z + dz);
        const g = ctx.heightAt(wx, wz);
        lo = Math.min(lo, g);
        hi = Math.max(hi, g);
      }
      segBox(b, (x0 + x1) / 2, z, x1 - x0, 2, lo - 0.5, hi + 0.5, CONCRETE, PLANTED);
    }
  }
}

function construct(ctx, far) {
  const b = new Builder();
  if (!MIRROR_X) MIRROR_X = b.m.clone().identity().makeScale(-1, 1, 1);
  b.save().yaw(AXIS * DEG);
  towers(b, ctx, far);
  library(b, ctx, far);
  if (!far) {
    structure(b);
    planters(b, ctx);
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 8, base: 0.72 });
  b.ao = false;
  b.save().yaw(AXIS * DEG);
  roof(b, far);
  b.restore();
  b.ao = true;
  sfuLetters(b, ctx, far);
  fountain(b, ctx, far);
  if (!far) {
    b.save().yaw(AXIS * DEG);
    for (const [tx, tz] of TOWERS) b.light(tx, PIER_TOP - 2, tz - Math.sign(tz) * 1.2, LAMP, 3);
    for (const x of [-38.5, -16.5, 5.5, 27.5]) b.light(x, PIER_TOP - 0.5, 0, LAMP, 4);
    b.restore();
  } else {
    b.save().yaw(AXIS * DEG);
    for (const x of [-40, 0, 40]) b.light(x, RIDGE, 0, LAMP, 10);
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

/** the eight piers, the planter benches, the library block and the letters' plinth */
export function colliders(ctx) {
  const out = [];
  for (const [tx, tz] of TOWERS) {
    for (const sx of [-1, 1]) {
      const [x, z] = M(tx + sx * PAIR, tz);
      const g = ctx.heightAt(x, z);
      out.push(...boxCollider(x, z, PIER, PIER, g - 1, g + 6, -AXIS * DEG));
    }
  }
  for (const zp of [-7, 7]) {
    for (const [x0, x1] of [[-14, -5.5], [-4.25, 4.25], [5.5, 14]]) {
      const [x, z] = M((x0 + x1) / 2, zp);
      const gp = ctx.heightAt(x, z);
      out.push(...boxCollider(x, z, x1 - x0, 2, gp - 1, gp + 0.6, -AXIS * DEG));
    }
  }
  {
    const { x0, x1, z0, z1 } = LIB;
    const ring = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => M(x, z));
    const [cx, cz] = M((x0 + x1) / 2, (z0 + z1) / 2);
    const gl = ctx.heightAt(cx, cz);
    out.push(...polyCollider(ring, gl - 3, gl + 6));
  }
  const g = ctx.heightAt(SFU.x, SFU.z);
  out.push(...boxCollider(SFU.x, SFU.z, PLINTH.len, PLINTH.dep, g - 1, g + PLINTH.h + SFU.cap, -SFU.facing * DEG));
  const [flo, fhi] = fountainGround(ctx);
  out.push(...polyCollider(FOUNTAIN, flo - 1, fhi + 0.45));
  return out;
}

export const beacon = { x: 0, y: 26, z: 0 };
