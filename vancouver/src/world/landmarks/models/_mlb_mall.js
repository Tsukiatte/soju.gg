// Shared street-furniture pieces for the mall landmarks of branch htp_mlb (park_royal, richmond_centre,
// lansdowne_centre, ...): glazed entrance vestibules under canopies, blue P signs, double-sided pylon signs,
// rooftop plant. Everything is emitted into the caller's kit Builder (one merged mesh, no extra draw calls).
// All positions are model-local metres (origin = landmark point, +x east, +z south); `ctx.heightAt` seats
// every piece on the terrain. Wall ends a, c are [x, z] seen from OUTSIDE with a on the LEFT (Builder.windowWall
// and lettering.js convention). Letters: plain block face of lettering.js only, no logos.
import { addText, wallFrame } from '../lettering.js';

const DEG = Math.PI / 180;

export const MALL_SIGN = {
  frame: 0x5b6670,
  glass: 0x7fb2c4,
  canopy: 0xeeeeea,
  under: 0xc9ccca,
  band: 0x2b3238,
  text: 0xffffff,
  glow: [1.0, 0.9, 0.72],
  pblue: 0x1f4f9c,
  planter: 0x8d8a82,
  shrub: 0x4f7a3a,
  plant: 0xa3a7aa,
};

/** point-in-polygon (local [x, z] ring) */
export function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** lowest / highest ground on the segment a -> c, and on the same segment moved `out` m along (nx, nz) */
export function groundSpan(ctx, a, c, nx = 0, nz = 0, out = 0) {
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

/** lowest / highest ground in a square of half size r around (x, z) */
export function groundBox(ctx, x, z, r) {
  let lo = 1e9;
  let hi = -1e9;
  for (const dx of [-r, 0, r]) {
    for (const dz of [-r, 0, r]) {
      const g = ctx.heightAt(x + dx, z + dz);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
  }
  return [lo, hi];
}

/** roof height of a generic building over `ring` (local): its base is the lowest terrain under its outer ring */
export function genericRoof(ctx, ring, h) {
  let lo = 1e9;
  for (const [x, z] of ring) lo = Math.min(lo, ctx.heightAt(x, z));
  return lo + h;
}

/**
 * Entrance on the wall a -> c: a glazed vestibule standing on the ground (it runs 0.3 m into the wall), a canopy
 * `out` m deep with its underside `clear` m over the highest ground in front, and with o.text a lit sign band
 * on the canopy's front edge. o: { along, w, vw, vd, out, clear, text, cap, bandH, colors, far }.
 * Returns the vestibule's collider box in local metres [cx, cz, w, d, rotY] (rotY for boxCollider).
 */
export function entrance(b, ctx, a, c, o = {}) {
  const f = wallFrame(a, c);
  const C = o.colors || MALL_SIGN;
  const w = Math.min(o.w ?? 14, f.length - 1);
  const vw = Math.min(o.vw ?? 8, w - 1);
  const vd = o.vd ?? 1.4;
  const out = o.out ?? 3;
  const along = o.along ?? 0;
  const cx = f.x + f.tx * along;
  const cz = f.z + f.tz * along;
  const a2 = [cx - (f.tx * w) / 2, cz - (f.tz * w) / 2];
  const c2 = [cx + (f.tx * w) / 2, cz + (f.tz * w) / 2];
  const [lo, hi] = groundSpan(ctx, a2, c2, f.nx, f.nz, out);
  const doorTop = hi + 3.4;
  const hc = hi + (o.clear ?? 5.2);
  b.save().translate(cx, 0, cz).yaw(f.facing * DEG);
  if (!o.far) {
    b.box(0, lo - 1, (0.3 - vd) / 2, vw, doorTop + 0.5 - (lo - 1), vd + 0.3, C.frame);
    b.windowWall([vw / 2 - 0.3, -vd], [-(vw / 2 - 0.3), -vd], hi + 0.05, doorTop, C.glass, {
      style: 'curtain', cols: Math.max(2, Math.round(vw / 1.5)), rows: 2, lit: 0.95, night: C.glow });
  }
  b.box(0, hc, (0.3 - out) / 2, w, 0.45, out + 0.3, C.canopy, { bottom: C.under });
  if (o.text && !o.far) {
    const bh = o.bandH ?? 1.5;
    const zf = -out + 0.15;
    b.box(0, hc + 0.35, zf + 0.2, w - 0.4, bh, 0.4, C.band);
    addText(b, o.text, { x: 0, y: hc + 0.35 + bh / 2, z: zf, facing: 0, height: o.cap ?? Math.min(1, bh - 0.45),
      maxWidth: w - 1.4, color: C.text, glow: true });
  }
  if (!o.far) b.light(0, hc - 0.5, -out * 0.55, C.glow, 5);
  b.restore();
  // vestibule footprint: centre vd/2 out from the wall
  return [cx + f.nx * (vd / 2), cz + f.nz * (vd / 2), vw, vd, f.facing * DEG];
}

/** blue P sign on the wall a -> c, `along` m from its middle, its centre `up` m over the ground (default 5.4) */
export function pSign(b, ctx, a, c, along, up = 5.4, colors = MALL_SIGN) {
  const f = wallFrame(a, c);
  const x = f.x + f.tx * along;
  const z = f.z + f.tz * along;
  const g = Math.max(ctx.heightAt(x - f.tx, z - f.tz), ctx.heightAt(x + f.tx, z + f.tz));
  const y = g + up - 1.3;
  b.save().translate(x, 0, z).yaw(f.facing * DEG);
  b.box(0, y, -0.15, 2.6, 2.6, 0.6, colors.pblue);
  addText(b, 'P', { x: 0, y: y + 1.3, z: -0.45, facing: 0, height: 1.8, color: colors.text, glow: true });
  b.restore();
}

/**
 * Double-sided pylon sign at (x, z): front faces compass bearing `facing`, back faces the opposite way.
 * lines: text ('\n' for two lines). o: { w (board width), h (top over ground), cap, band (board colour),
 * accent (face panel colour), sub (small second text), far }. Returns its collider [cx, cz, w, d, rotY].
 */
export function pylon(b, ctx, x, z, facing, text, o = {}) {
  const C = o.colors || MALL_SIGN;
  const W = o.w ?? 3.4;
  const H = o.h ?? 9;
  const [lo, hi] = groundBox(ctx, x, z, W / 2 + 0.6);
  const g = hi;
  b.save().translate(x, 0, z).yaw(facing * DEG);
  // planter base, board, face panels 0.1 m proud of the board on both sides, cap
  b.box(0, lo - 0.8, 0, W + 0.8, g + 0.55 - (lo - 0.8), 1.5, o.planter ?? C.planter);
  if (!o.far) b.box(0, g + 0.55, 0, W + 0.4, 0.35, 1.1, C.shrub);
  b.box(0, g + 0.4, 0, W, H - 0.4, 0.6, o.band ?? C.band);
  const top = g + H;
  const panelY0 = top - (o.panelH ?? 3.4) - 0.35;
  const panelH = o.panelH ?? 3.4;
  b.box(0, panelY0, 0, W - 0.3, panelH, 0.8, o.accent ?? C.band, { emissive: o.far ? undefined : [0.06, 0.06, 0.07] });
  b.box(0, top, 0, W + 0.3, 0.35, 0.9, C.canopy);
  if (!o.far) {
    const cap = o.cap ?? 0.8;
    const ty = panelY0 + panelH / 2;
    for (const [zz, fc] of [[-0.4, 0], [0.4, 180]]) {
      addText(b, text, { x: 0, y: ty, z: zz, facing: fc, height: cap, maxWidth: W - 0.8, color: C.text, glow: true });
      if (o.sub) addText(b, o.sub, { x: 0, y: g + 2.4, z: zz - Math.sign(zz) * 0.1, facing: fc, height: o.subCap ?? 0.4, maxWidth: W - 0.8, color: C.text, glow: true });
    }
    b.light(0, top + 0.6, 0, C.glow, 4);
  }
  b.restore();
  const s = Math.sin(facing * DEG);
  const cth = Math.cos(facing * DEG);
  return { box: [x, z, W + 0.8, 1.5, facing * DEG], y0: lo - 0.8, y1: top, s, c: cth };
}

/** rooftop plant boxes at local [x, z, w, d] whose centre lies inside `ring`, standing on roof height y (base `sink` m under it) */
export function roofUnits(b, ring, y, list, color = MALL_SIGN.plant, sink = 1.2) {
  for (const [x, z, w, d, h = 2.2] of list) if (inside(ring, x, z)) b.box(x, y - sink, z, w, h + sink, d, color);
}
