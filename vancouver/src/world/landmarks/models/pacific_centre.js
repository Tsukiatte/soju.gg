// Pacific Centre (downtown Vancouver, W Georgia St between Howe and Granville): the street pieces of
// the mall that a driver sees. The mall itself is mostly below ground. The two black glass office
// towers (700 W Georgia, the TD tower, south-west of Georgia, and 701 W Georgia on the north-east
// side) and the tower on Howe are generic buildings that already read as dark glass slabs: they stay
// generic. This model replaces only the generic podium of the north-east block (tower:towers:29:9 and
// its duplicate 17:171, cleared by a small circle at their centroid) and adds:
//   * the podium: the same outline, 3 storeys of dark glass with lit shopfronts, a parapet and roof
//     plant; its edges that coincide with the generic towers' faces are pulled 0.5 - 1 m back;
//   * the two-storey glass retail pavilion at the Howe / Georgia corner (2020s, on the site of the old
//     glass rotunda, which was demolished in spring 2020): a chamfered glass box with a double-height
//     curtain wall to both streets, a thin white roof slab and a small corner forecourt; no tenant name;
//   * the Howe Street mall entrance on the podium's Howe wall (glass doors, canopy with a PACIFIC CENTRE
//     band);
//   * the Granville Street mall entrance on the podium's Granville wall (glass doors, a canopy with a
//     PACIFIC CENTRE sign band, and a lit sign panel higher up);
//   * a canopy entrance with the name under 701 W Georgia on the Georgia frontage.
// Positions are measured in the street frame of W Georgia St (u along Georgia from the Howe St
// centre line towards Granville, v to the south-west, metres; Georgia and Howe centre lines from
// data/roads, the podium's chamfer and walls from the generic outlines tower:towers:29:9 / 29:10 via
// tools/lm_footprints.mjs). The pavilion's exact plan and height are approximate (city filings: two storeys,
// double-height glass facade to Georgia and Howe; htp_mlar).
// Frame: yaw 135 deg, so local -z = +u (south-east along Georgia) and local +x = +v (south-west).
import { Builder, polyCollider } from '../kit.js';
import { addText, wallFrame } from '../lettering.js';

export const id = 'pacific_centre';
const DEG = Math.PI / 180;
export const yaw = 135 * DEG;

const U0 = 20.5; // old rotunda centre in the street frame (the model origin), on the podium's chamfer
const V0 = -24.5;
/** street frame (u, v) -> model local [x, z] */
const L = (u, v) => [v - V0, -(u - U0)];

const NAME = 'PACIFIC CENTRE';
const GLASS = 0x8fb4c3;
const CANOPY_C = 0xdedcd6;
const PANEL = 0x22262b;
const POD_WALL = 0x2e3b44; // dark glass
const PARAPET = 0x3a444b;
const ROOF = 0x6e7173;
const FRAME = 0x4c5257;
const LETTER = 0xffffff;
const GLOW = [1.0, 0.9, 0.72];
const SIGN = { frame: FRAME, glass: GLASS, canopy: CANOPY_C, under: 0xb9b6ae, band: PANEL, text: LETTER, glow: GLOW };

const R = 9; // radius of the ground sample ring at the corner (the old rotunda's)
const POD_TOP = 16; // podium roof over the highest ground at the rotunda (3 storeys)
// [a, c] wall ends seen from outside (a on the left), local
const W_GRANVILLE = [L(88.5, -62), L(88.5, -112)]; // podium wall on Granville St
// the podium: the generic 29:9 outline with the three generic towers that stand in it notched out (the notch
// corners 0.3 m inside each tower, so the tower's own walls are the facade there and nothing is coplanar):
// 701 W Georgia (29:10) on Georgia, the Howe St tower (17:173) and the Granville / Dunsmuir tower (29:11);
// the Granville wall 0.5 m behind the towers' faces, the Dunsmuir edge 0.7 m back off the sidewalk
const POD = [[29, -16], [42, -29], [48, -23], [48, -22], [54.2, -22], [54.2, -52.6], [88.5, -52.6], [88.5, -125.6],
  [53.9, -125.6], [53.9, -163], [45, -163], [41, -168.3], [10.5, -168.3], [10.5, -107], [42, -107], [42.4, -80.6],
  [10.5, -80.6], [10.5, -61], [25, -46], [12, -33]].map(([u, v]) => L(u, v));
const PLANT = [[60, -100, 12, 9], [35, -140, 10, 8], [70, -140, 8, 8], [30, -75, 7, 10]];
const W_HOWE = [L(10.5, -80.6), L(10.5, -61)]; // the podium's Howe St wall between the Howe tower and the Robson-side block
// the corner pavilion (street frame): 1.5 - 2 m behind the building lines (Howe u 10.5, Georgia v -14), its back
// corners on the podium's chamfer, the street corner cut back for a small forecourt
const PAV = [[12, -22], [18, -16], [29, -16], [29, -33], [12, -33]].map(([u, v]) => L(u, v));
const PAV_H = 10.5; // two storeys over the highest ground along its front
const PAV_WHITE = 0xe8e6e0;
const PAV_FRAME = 0x9aa3a8;
const W_GEORGIA = [L(58, -15.2), L(84, -15.2)]; // inside 701 W Georgia's base on Georgia St (its face is at v -13.9 .. -14.6)

/** lowest and highest ground on the segment a -> c, and on the same segment moved `out` m along (nx, nz) */
function groundSpan(ctx, a, c, nx = 0, nz = 0, out = 0) {
  let lo = 1e9;
  let hi = -1e9;
  for (const o of out ? [0, out] : [0]) {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const g = ctx.heightAt(a[0] + (c[0] - a[0]) * t + nx * o, a[1] + (c[1] - a[1]) * t + nz * o);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
  }
  return [lo, hi];
}

/** ground range at the corner (ring of 16 points plus the centre) */
function drumGround(ctx) {
  let lo = ctx.heightAt(0, 0);
  let hi = lo;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const g = ctx.heightAt(Math.cos(a) * (R + 1), Math.sin(a) * (R + 1));
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return [lo, hi];
}

/**
 * Entrance on the wall a -> c (ends seen from outside, a on the left): a glazed vestibule `vd` m deep
 * standing on the ground, a canopy `out` m deep with its underside `clear` m over the highest ground
 * in front, and with o.text a lit sign band on the canopy's front edge. Frame inside: the wall is the
 * plane z = 0, outside -z.
 */
function entrance(b, ctx, a, c, o) {
  const f = wallFrame(a, c);
  const C = o.colors;
  const w = Math.min(o.w ?? 16, f.length - 1);
  const vw = Math.min(o.vw ?? 9, w - 1);
  const vd = o.vd ?? 1.4;
  const out = o.out ?? 4;
  const along = o.along ?? 0;
  const cx = f.x + f.tx * along;
  const cz = f.z + f.tz * along;
  const a2 = [cx - (f.tx * w) / 2, cz - (f.tz * w) / 2];
  const c2 = [cx + (f.tx * w) / 2, cz + (f.tz * w) / 2];
  const [lo, hi] = groundSpan(ctx, a2, c2, f.nx, f.nz, out);
  const doorTop = hi + 3.4;
  const hc = hi + (o.clear ?? 4.4);
  b.save().translate(cx, 0, cz).yaw(f.facing * DEG);
  b.box(0, lo - 1, (0.3 - vd) / 2, vw, doorTop + 0.5 - (lo - 1), vd + 0.3, C.frame);
  b.windowWall([vw / 2 - 0.3, -vd], [-(vw / 2 - 0.3), -vd], hi + 0.05, doorTop, C.glass, {
    style: 'curtain', cols: Math.max(2, Math.round(vw / 1.5)), rows: 2, lit: 0.95, night: C.glow });
  b.box(0, hc, (0.3 - out) / 2, w, 0.45, out + 0.3, C.canopy, { bottom: C.under });
  if (o.text) {
    const bh = o.bandH ?? 1.5;
    const zf = -out + 0.15;
    b.box(0, hc + 0.35, zf + 0.2, w - 0.4, bh, 0.4, C.band);
    addText(b, o.text, { x: 0, y: hc + 0.35 + bh / 2, z: zf, facing: 0, height: o.cap ?? Math.min(1, bh - 0.45),
      maxWidth: w - 1.4, color: C.text, glow: true });
  }
  b.light(0, hc - 0.5, -out * 0.55, C.glow, 5);
  b.restore();
  return hi;
}

/** podium roof: POD_TOP over the ground at the rotunda, and at least 12 m over the highest corner */
function roofY(ctx) {
  let g = -1e9;
  for (const [x, z] of POD) g = Math.max(g, ctx.heightAt(x, z));
  return Math.max(drumGround(ctx)[1] + POD_TOP, g + 12);
}
function podFoot(ctx) {
  let g = 1e9;
  for (const [x, z] of POD) g = Math.min(g, ctx.heightAt(x, z));
  return g - 2;
}

/** the podium: dark glass walls, lit shopfronts over the local ground, parapet, roof plant */
function podium(b, ctx, top, far) {
  const foot = podFoot(ctx);
  b.prism(POD, foot, top - 1.2, POD_WALL, { top: false });
  b.prism(POD, top - 1.2, top, PARAPET, { top: ROOF });
  if (far) return;
  let area = 0;
  for (let i = 0; i < POD.length; i++) area += POD[i][0] * POD[(i + 1) % POD.length][1] - POD[(i + 1) % POD.length][0] * POD[i][1];
  const ccw = area < 0;
  for (let i = 0; i < POD.length; i++) {
    const p = POD[i];
    const q = POD[(i + 1) % POD.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 4) continue;
    const a0 = ccw ? p : q;
    const c0 = ccw ? q : p;
    // pieces of at most ~10 m, each with its own ground, so the shopfronts follow the sloping streets
    const n = Math.ceil(len / 10);
    for (let k = 0; k < n; k++) {
      const a = [a0[0] + ((c0[0] - a0[0]) * k) / n, a0[1] + ((c0[1] - a0[1]) * k) / n];
      const c = [a0[0] + ((c0[0] - a0[0]) * (k + 1)) / n, a0[1] + ((c0[1] - a0[1]) * (k + 1)) / n];
      const [, hi] = groundSpan(ctx, a, c);
      const cols = Math.max(1, Math.round(len / n / 3.6));
      b.windowWall(a, c, hi + 0.3, hi + 4.6, POD_WALL, { style: 'curtain', cols, rows: 1, lit: 0.8, seed: i * 7 + k });
      if (top - 1.6 - (hi + 5.6) > 2.5) {
        b.windowWall(a, c, hi + 5.6, top - 1.6, POD_WALL, { style: 'curtain', cols, rows: Math.max(1, Math.round((top - 7.2 - hi) / 3.8)), lit: 0.4, seed: i * 7 + k + 40 });
      }
    }
  }
  for (const [u, v, w, d] of PLANT) {
    const [x, z] = L(u, v);
    b.box(x, top, z, d, 2.4, w, 0x9a9ea0);
  }
}

/** ground range along the pavilion's outline */
function pavGround(ctx) {
  let lo = 1e9;
  let hi = -1e9;
  for (let i = 0; i < PAV.length; i++) {
    const [lo1, hi1] = groundSpan(ctx, PAV[i], PAV[(i + 1) % PAV.length]);
    lo = Math.min(lo, lo1);
    hi = Math.max(hi, hi1);
  }
  return [lo, hi];
}

/** the outline grown `d` m outwards (convex, any winding) */
function grow(poly, d) {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return poly.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz);
    return [x + ((x - cx) / l) * d, z + ((z - cz) / l) * d];
  });
}

/** the two-storey glass pavilion on the corner: glass walls, white roof slab, doors to the forecourt */
function pavilion(b, ctx, far) {
  const [lo, hi] = pavGround(ctx);
  const yp = hi + PAV_H;
  b.prism(PAV, lo - 1.5, yp - 0.9, PAV_FRAME, { top: false });
  b.prism(grow(PAV, 0.9), yp - 0.9, yp, PAV_WHITE, { top: ROOF });
  if (far) return;
  let area = 0;
  for (let i = 0; i < PAV.length; i++) area += PAV[i][0] * PAV[(i + 1) % PAV.length][1] - PAV[(i + 1) % PAV.length][0] * PAV[i][1];
  const ccw = area < 0;
  for (let i = 0; i < PAV.length; i++) {
    const p = PAV[i];
    const q = PAV[(i + 1) % PAV.length];
    const a = ccw ? p : q;
    const c = ccw ? q : p;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [, h1] = groundSpan(ctx, a, c);
    // double-height curtain wall from the local ground to under the roof slab, a mullion every ~2.6 m
    b.windowWall(a, c, h1 + 0.15, yp - 1.1, GLASS, { style: 'curtain', cols: Math.max(2, Math.round(len / 2.6)), rows: 2, lit: 0.9, night: GLOW, seed: 90 + i });
  }
  // doors to the corner forecourt: a shallow glazed frame on the chamfer (PAV[0] -> PAV[1])
  const f = wallFrame(...(ccw ? [PAV[0], PAV[1]] : [PAV[1], PAV[0]]));
  const [, hf] = groundSpan(ctx, PAV[0], PAV[1]);
  b.save().translate(f.x, 0, f.z).yaw(f.facing * DEG);
  b.box(0, lo - 1, -0.35, 5.2, hf + 3.3 - (lo - 1), 0.7, FRAME);
  b.windowWall([2.3, -0.75], [-2.3, -0.75], hf + 0.05, hf + 3.0, GLASS, { style: 'curtain', cols: 3, rows: 1, lit: 0.95, night: GLOW });
  b.light(0, hf + 3.8, -1.6, GLOW, 5);
  b.restore();
  for (const [x, z] of PAV) b.light(x, yp + 0.6, z, GLOW, 3);
}

function construct(ctx, far) {
  const b = new Builder();
  const top = roofY(ctx);
  podium(b, ctx, top, far);
  pavilion(b, ctx, far);
  if (!far) {
    // Granville Street mall entrance and the sign panel over it; the Georgia entrance under 701
    const gh = entrance(b, ctx, ...W_GRANVILLE, { colors: SIGN, w: 20, vw: 10, vd: 0.6, out: 2.5, text: NAME, bandH: 1.5, cap: 1.0 });
    const f = wallFrame(...W_GRANVILLE);
    b.save().translate(f.x, 0, f.z).yaw(f.facing * DEG);
    b.box(0, gh + 9, -0.1, 22, 2.8, 0.8, PANEL);
    addText(b, NAME, { x: 0, y: gh + 10.4, z: -0.5, facing: 0, height: 1.6, maxWidth: 20.4, color: LETTER, glow: true });
    b.restore();
    // the vestibule front stands 0.2 - 0.8 m proud of the tower's face; the canopy is high (5.2 m) over the sidewalk
    entrance(b, ctx, ...W_GEORGIA, { colors: SIGN, w: 16, vw: 8, vd: 1.4, out: 1.7, clear: 5.2, text: NAME, bandH: 1.4, cap: 0.9 });
    // the Howe Street mall entrance (canopy high over the sidewalk)
    entrance(b, ctx, ...W_HOWE, { colors: SIGN, w: 14, vw: 8, vd: 0.5, out: 1.7, clear: 5.7, text: NAME, bandH: 1.4, cap: 0.9 });
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const [lo, hi] = drumGround(ctx);
  return Math.round(lo * 2) + ':' + Math.round(hi * 2) + ':' + Math.round(roofY(ctx) * 2);
}

export function colliders(ctx) {
  const [lo, hi] = pavGround(ctx);
  // podium and the corner pavilion
  return [...polyCollider(POD, podFoot(ctx), roofY(ctx)), ...polyCollider(PAV, lo - 1.5, hi + PAV_H)];
}

export const beacon = { x: 0, y: POD_TOP + 12, z: 0 };
