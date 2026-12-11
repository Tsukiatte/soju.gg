// Shared shopping-mall kit for the suburban mall landmarks (lougheed_town_centre, coquitlam_centre,
// guildford_town_centre, ...). Not a landmark itself (no entry in data/landmarks.json, no registry line).
//
// makeMall(spec) returns { build, lod, colliders, signature, beacon } for a model module to re-export.
// The model is in world axes (no yaw): +x east, +z south, metres, origin = the landmark point.
//
// spec:
//   id
//   farBlocks: optional simpler blocks for the far LOD (same fields)
//   blocks: [{ poly: [[x, z], ...] (LiDAR outline, local m), h: roof height over the HIGHEST ground along the
//              outline, wall, fascia, roof (colours), glaze: bool (shop-front glazing at the ground),
//              upper: { rows, style, color } optional upper window band, parkade: true (open deck stripes) }]
//   entrances: [{ a, c, w, vw, out, along, text, cap, bandH, clear }]    a / c = wall ends seen from outside, a left
//   names:     [{ a, c, text, height, minY, along, color }]              letters on a wall
//   pSigns:    [{ a, c, along }]                                         blue P on a wall
//   pylons:    [{ x, z, h, text, faces: [bearing, ...], w }]             free-standing name sign by a road
//   skylights: [[x0, z0, x1, z1], ...] glazed ridge over a concourse (on the block whose roof is under it)
//   trees:     [[x, z], ...] small landscaping trees (cones on trunks)
//   plant:     [[x, z, w, d], ...] rooftop units (dropped when not inside a block)
//   extra:     (b, ctx, far, C) => {} hook for model-specific parts (drawn before bakeAO)
//   shift:     [dx, dz] optional: every coordinate above is in a site frame, local = site + shift
//   colors:    { letter, band, frame, glass, canopy, under, glow }
//
// Rules kept here (the game's no-z-fighting rule): wall pieces start 0.5 m under the lowest ground along them,
// window bands sit 6 cm off their wall (kit windowWall), letters stand 8-10 cm proud, every box that meets a
// wall either runs into it or stands >= 6 cm off it; nothing lies flat on the ground.
import { Builder, polyCollider, boxCollider } from '../kit.js';
import { addText, addTextOnWall, wallFrame } from '../lettering.js';

const DEG = Math.PI / 180;
const FASCIA = 1.3;

export const MALL_COLORS = {
  letter: 0xf6f3ea,
  band: 0x2c3e50,
  frame: 0x59616b,
  glass: 0x93b9c9,
  canopy: 0xe6e2d8,
  under: 0xb9b4a9,
  glow: [1.0, 0.9, 0.7],
  pBlue: 0x1f4f9c,
  plant: 0xaeb2b4,
  trunk: 0x5a4632,
  leaf: 0x4f7d43,
  leaf2: 0x5f8c4a,
  sky: [0.95, 0.86, 0.62],
};

export function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += poly[i][0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * poly[i][1];
  return s;
}

/** lowest and highest ground on the segment a -> c (and on the same segment moved `out` m along nx, nz) */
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

function polyGround(ctx, poly) {
  let lo = 1e9;
  let hi = -1e9;
  for (let i = 0; i < poly.length; i++) {
    const [l, h] = groundSpan(ctx, poly[i], poly[(i + 1) % poly.length]);
    lo = Math.min(lo, l);
    hi = Math.max(hi, h);
  }
  return [lo, hi];
}

/** the walls of a block as [a, c, nx, nz] (a -> c seen from outside, a on the left) */
function walls(poly) {
  const ccw = signedArea(poly) < 0;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = ccw ? poly[i] : poly[(i + 1) % poly.length];
    const q = ccw ? poly[(i + 1) % poly.length] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    out.push([p, q, -(q[1] - p[1]) / len, (q[0] - p[0]) / len, len]);
  }
  return out;
}

/** true when the wall a -> c is buried in another block (its outside 2 m out is inside one) */
function hiddenWall(blocks, self, a, c, nx, nz) {
  const m = [(a[0] + c[0]) / 2 + nx * 2, (a[1] + c[1]) / 2 + nz * 2];
  return blocks.some((bl) => bl !== self && inside(bl.poly, m[0], m[1]));
}

/**
 * One block: walls cut into pieces over which the ground varies <= 1.5 m, each from 0.5 m under the lowest
 * ground along it to the fascia; a fascia band; the roof cap; shop-front glazing above the highest ground of
 * each piece (and an upper band / parkade stripes when asked).
 */
function blockShell(b, ctx, bl, blocks, roof, far) {
  const ws = walls(bl.poly);
  for (const [p, q, nx, nz, len] of ws) {
    const hidden = hiddenWall(blocks, bl, p, q, nx, nz);
    const ns = Math.max(2, Math.ceil(len / 2));
    const g = [];
    for (let j = 0; j <= ns; j++) g.push(ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / ns, p[1] + ((q[1] - p[1]) * j) / ns));
    const k = far ? 1 : Math.min(16, Math.max(1, Math.ceil((Math.max(...g) - Math.min(...g)) / 1.5)));
    for (let m = 0; m < k; m++) {
      const gs = g.slice(Math.floor((ns * m) / k), Math.ceil((ns * (m + 1)) / k) + 1);
      const a = [p[0] + ((q[0] - p[0]) * m) / k, p[1] + ((q[1] - p[1]) * m) / k];
      const c = [p[0] + ((q[0] - p[0]) * (m + 1)) / k, p[1] + ((q[1] - p[1]) * (m + 1)) / k];
      const yb = Math.min(Math.min(...gs) - 0.5, -1.3); // every wall crosses local y = -1 (closed footprint ring)
      const yf = far ? roof : roof - FASCIA;
      b.quad([a[0], yb, a[1]], [c[0], yb, c[1]], [c[0], yf, c[1]], [a[0], yf, a[1]], bl.wall, { out: [nx, 0, nz] });
      if (far || hidden) continue;
      const pl = len / k;
      const gm = Math.max(...gs);
      if (bl.parkade) {
        // open parking decks: dark openings between concrete spandrels, one per level of 3.1 m
        for (let y = gm + 0.9; y + 1.6 < yf - 0.3; y += 3.1) {
          b.windowWall(a, c, y + 0.1, y + 1.7, 0x2a2d31, { style: 'ribbon', cols: Math.max(1, Math.round(pl / 8)), rows: 1, lit: 0.15, night: [0.9, 0.85, 0.7] });
        }
      } else if (bl.glaze && pl >= 6) {
        b.windowWall(a, c, gm + 0.4, Math.min(gm + 4.0, yf - 0.8), bl.glass ?? 0x8fb2c0, { style: 'curtain', cols: Math.max(1, Math.round(pl / 3.6)), rows: 1, lit: 0.6, seed: Math.round(a[0] * 7 + a[1]) });
      }
      if (bl.upper && pl >= 8 && yf - gm > 9) {
        b.windowWall(a, c, gm + 5.4, yf - 1.0, bl.upper.color ?? bl.wall, { style: bl.upper.style ?? 'ribbon', cols: Math.max(1, Math.round(pl / 3.4)), rows: bl.upper.rows ?? 1, lit: 0.45, seed: Math.round(a[1] * 3 + a[0]) });
      }
    }
    if (!far) b.quad([p[0], roof - FASCIA, p[1]], [q[0], roof - FASCIA, q[1]], [q[0], roof, q[1]], [p[0], roof, p[1]], bl.fascia, { out: [nx, 0, nz] });
  }
  b.prism(bl.poly, roof, roof, bl.fascia, { top: bl.roof }); // roof cap only (zero-height walls are dropped)
}

/** glazed entrance vestibule + canopy (+ lit name band) on the wall a -> c; frame: wall plane z = 0, outside -z */
function entrance(b, ctx, e, C) {
  const f = wallFrame(e.a, e.c);
  const w = Math.min(e.w ?? 16, f.length - 1);
  const vw = Math.min(e.vw ?? 9, w - 1);
  const vd = e.vd ?? 1.6;
  const out = e.out ?? 4;
  const along = e.along ?? 0;
  const cx = f.x + f.tx * along;
  const cz = f.z + f.tz * along;
  const a2 = [cx - (f.tx * w) / 2, cz - (f.tz * w) / 2];
  const c2 = [cx + (f.tx * w) / 2, cz + (f.tz * w) / 2];
  const [lo, hi] = groundSpan(ctx, a2, c2, f.nx, f.nz, out);
  const doorTop = hi + (e.door ?? 3.6);
  const hc = hi + (e.clear ?? 4.6);
  b.save().translate(cx, 0, cz).yaw(f.facing * DEG);
  b.box(0, lo - 1, (0.3 - vd) / 2, vw, doorTop + 0.5 - (lo - 1), vd + 0.3, C.frame);
  b.windowWall([vw / 2 - 0.3, -vd], [-(vw / 2 - 0.3), -vd], hi + 0.05, doorTop, C.glass, {
    style: 'curtain', cols: Math.max(2, Math.round(vw / 1.5)), rows: 2, lit: 0.95, night: C.glow });
  // tall glass front above and beside the vestibule (an atrium face), 0.12 m off the wall
  if (e.atrium) {
    // the frame stands on the ground behind the vestibule (no open bottom edge over the canopy)
    const top = hi + e.atrium;
    b.box(0, lo - 1, -0.25, w - 1, top - (lo - 1), 0.7, C.frame);
    b.windowWall([(w - 1) / 2 - 0.3, -0.6], [-((w - 1) / 2 - 0.3), -0.6], hc + 0.6, top - 0.4, C.glass, {
      style: 'curtain', cols: Math.max(2, Math.round(w / 2.2)), rows: 2, lit: 0.85, night: C.glow });
  }
  b.box(0, hc, (0.3 - out) / 2, w, 0.45, out + 0.3, C.canopy, { bottom: C.under });
  // two slim posts at the canopy's outer corners
  for (const s of [-1, 1]) b.box(s * (w / 2 - 0.6), lo - 0.6, -out + 0.6, 0.3, hc + 0.2 - (lo - 0.6), 0.3, C.frame);
  if (e.text) {
    const bh = e.bandH ?? 1.5;
    const zf = -out + 0.15;
    b.box(0, hc + 0.35, zf + 0.2, w - 0.4, bh, 0.4, C.band);
    addText(b, e.text, { x: 0, y: hc + 0.35 + bh / 2, z: zf, facing: 0, height: e.cap ?? Math.min(1, bh - 0.45),
      maxWidth: w - 1.4, color: C.letter, glow: true });
  }
  b.light(0, hc - 0.5, -out * 0.55, C.glow, 5);
  b.restore();
}

/** name letters on the wall a -> c, minY over the highest ground along it, under the fascia */
function wallName(b, ctx, n, top, C) {
  const [, hi] = groundSpan(ctx, n.a, n.c);
  const y0 = hi + (n.minY ?? 5.2);
  const h = Math.min(n.height ?? 2, top - 0.5 - y0);
  if (h < 0.8) return;
  addTextOnWall(b, n.text, n.a, n.c, { y: y0 + h / 2, height: h, color: n.color ?? C.band, glow: n.glow ?? [0.85, 0.95, 1.0],
    along: n.along ?? 0, margin: n.margin ?? 3, proud: 0.1 });
}

/** blue parking sign on the wall a -> c */
function pSign(b, ctx, s, top, C) {
  const f = wallFrame(s.a, s.c);
  const x = f.x + f.tx * (s.along ?? 0);
  const z = f.z + f.tz * (s.along ?? 0);
  const g = Math.max(ctx.heightAt(x - f.tx, z - f.tz), ctx.heightAt(x + f.tx, z + f.tz));
  // under the fascia (top = fascia bottom) and at least 2.4 m over the ground
  const y = Math.min(top - 2.9, Math.max(g + 2.4, Math.min(g + 5.4, top - 2.9)));
  b.save().translate(x, 0, z).yaw(f.facing * DEG);
  b.box(0, y, -0.15, 2.6, 2.6, 0.6, C.pBlue);
  addText(b, 'P', { x: 0, y: y + 1.3, z: -0.45, facing: 0, height: 1.8, color: C.letter, glow: true });
  b.restore();
}

/** lowest ground under a pylon's plinth corners (the blade runs across face0) */
function pylonLow(ctx, p) {
  const hw = ((p.w ?? 4.4) + 0.8) / 2;
  const a = (p.faces[0] ?? 0) * DEG;
  const ux = Math.cos(a); // blade axis (across the facing direction)
  const uz = Math.sin(a);
  const vx = Math.sin(a); // facing direction
  const vz = -Math.cos(a);
  let lo = ctx.heightAt(p.x, p.z);
  for (const s of [-1, 1]) for (const t of [-0.7, 0.7]) lo = Math.min(lo, ctx.heightAt(p.x + ux * hw * s + vx * t, p.z + uz * hw * s + vz * t));
  return lo;
}

/** free-standing pylon: plinth, a blade, a lit name panel on every face listed, a cap */
function pylon(b, ctx, p, C, far) {
  const g = ctx.heightAt(p.x, p.z);
  const h = p.h ?? 12;
  const w = p.w ?? 4.4;
  const face0 = p.faces[0];
  const lo = pylonLow(ctx, p);
  b.save().translate(p.x, 0, p.z).yaw(face0 * DEG);
  // frame: the panel's front face is the plane z = -0.45 (towards face0), back z = +0.45
  // plinth 0.6 m over the ground at the centre, its foot under the lowest ground at its corners (sloped verges)
  b.box(0, lo - 1, 0, w + 0.8, g + 1.6 - lo, 1.4, C.frame); // >= 1.6 m tall: a block, not a slab
  b.box(0, g + 0.6, 0, w, h - 2.2, 0.9, C.band);
  b.box(0, g + h - 1.6, 0, w + 0.6, 0.5, 1.2, C.canopy); // cap
  b.box(0, g + h - 1.1, 0, w - 0.4, 1.1, 0.7, C.glass, { emissive: C.glow }); // lit crown
  if (!far) {
    const lines = p.text;
    for (const fc of p.faces) {
      const back = Math.abs(((fc - face0 + 540) % 360) - 180) < 1; // the opposite face
      addText(b, lines, { x: 0, y: g + 0.6 + (h - 2.2) * 0.62, z: back ? 0.45 : -0.45, facing: back ? 180 : 0, height: p.cap ?? 0.8,
        maxWidth: w - 0.7, color: C.letter, glow: true });
      if (p.sub) addText(b, p.sub, { x: 0, y: g + 0.6 + (h - 2.2) * 0.25, z: back ? 0.45 : -0.45, facing: back ? 180 : 0, height: p.subCap ?? 0.5,
        maxWidth: w - 1, color: C.letter, glow: true });
    }
  }
  b.restore();
}

/** covered walkway along p0 -> p1: a roof slab w wide, clear m over the highest ground under it, posts every ~8 m */
function walkway(b, ctx, k, C) {
  const [p0, p1] = k.pts;
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const [lo, hi] = groundSpan(ctx, p0, p1);
  const y = hi + (k.clear ?? 3.6);
  const w = k.w ?? 4;
  const brg = Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1]));
  b.save().translate((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2).yaw(brg);
  b.box(0, y, 0, w, 0.35, len, C.canopy, { bottom: C.under });
  b.box(0, y + 0.35, 0, w - 1.2, 0.5, len - 1.2, C.glass, { taper: [0.6, 1], emissive: C.glow });
  const n = Math.max(1, Math.round(len / 8));
  for (let i = 0; i <= n; i++) {
    const t = -len / 2 + 0.6 + ((len - 1.2) * i) / n;
    for (const sx of [-1, 1]) b.box(sx * (w / 2 - 0.35), lo - 0.6, t, 0.22, y + 0.15 - (lo - 0.6), 0.22, C.frame);
    if (i % 2 === 0) b.light(0, y - 0.4, t, C.glow, 3.5);
  }
  b.restore();
}

function tree(b, ctx, x, z, s, i, C) {
  const g = ctx.heightAt(x, z);
  b.cylinder(x, g - 0.3, z, 0.16 * s, 0.12 * s, 2.0 * s + 0.3, C.trunk, { n: 4, top: false });
  b.cylinder(x, g + 1.4 * s, z, 1.6 * s, 0, 4.2 * s, i % 2 ? C.leaf : C.leaf2, { n: 5 });
}

function footOf(ctx, spec) {
  let m = 1e9;
  for (const bl of spec.blocks) m = Math.min(m, polyGround(ctx, bl.poly)[0]);
  return m - 2.5;
}

function roofs(ctx, spec) {
  return spec.blocks.map((bl) => polyGround(ctx, bl.poly)[1] + bl.h);
}

function construct(ctx, spec, far) {
  const C = { ...MALL_COLORS, ...(spec.colors || {}) };
  const b = new Builder();
  // far LOD: optional simpler outlines (farBlocks), each with its own roof rule
  const blocks = far && spec.farBlocks ? spec.farBlocks : spec.blocks;
  const R = roofs(ctx, { blocks });
  blocks.forEach((bl, i) => blockShell(b, ctx, bl, blocks, R[i], far));
  const topAt = (x, z) => {
    let t = -1e9;
    blocks.forEach((bl, i) => { if (inside(bl.poly, x, z)) t = Math.max(t, R[i]); });
    return t;
  };
  if (!far) {
    for (const e of spec.entrances || []) entrance(b, ctx, e, C);
    for (const n of spec.names || []) {
      const f = wallFrame(n.a, n.c);
      wallName(b, ctx, n, topAt(f.x - f.nx * 2, f.z - f.nz * 2) - FASCIA, C);
    }
    for (const s of spec.pSigns || []) {
      const f = wallFrame(s.a, s.c);
      pSign(b, ctx, s, topAt(f.x - f.nx * 2, f.z - f.nz * 2) - FASCIA, C);
    }
    (spec.plant || []).forEach(([x, z, w, d], i) => {
      const t = topAt(x, z);
      if (t > -1e8 && [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].every(([dx, dz]) => topAt(x + dx, z + dz) === t)) {
        b.box(x, t, z, w, 2.2 + (i % 3) * 0.4, d, C.plant);
        if (i % 2 === 0) b.box(x + w / 4, t + 2.2 + (i % 3) * 0.4, z, Math.min(2.2, w / 3), 0.8, Math.min(2.2, d / 3), 0x8e9396);
      }
    });
    for (const k of spec.walkways || []) walkway(b, ctx, k, C);
    (spec.trees || []).forEach(([x, z], i) => tree(b, ctx, x, z, 0.9 + (i % 3) * 0.15, i, C));
  }
  for (const p of spec.pylons || []) pylon(b, ctx, p, C, far);
  if (spec.extra) spec.extra(b, ctx, far, C);
  b.bakeAO({ ground: 0, height: 7, base: 0.74 });
  // glazed ridges over the concourses (not darkened)
  b.ao = false;
  for (const [si, [x0, z0, x1, z1]] of (spec.skylights || []).entries()) {
    if (far && si % 2) continue; // far LOD: every other ridge
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const t = topAt(mx, mz);
    if (t < -1e8) continue;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const brg = Math.atan2(x1 - x0, -(z1 - z0));
    b.save().translate(mx, 0, mz).yaw(brg);
    b.box(0, t, 0, 6.6, 0.5, len + 0.6, C.under);
    b.box(0, t + 0.5, 0, 6, 2.2, len, C.glass, { taper: [0.15, 1], emissive: C.sky });
    b.restore();
    if (!far) for (let s = 0.25; s < 1; s += 0.5) b.light(x0 + (x1 - x0) * s, t + 3, z0 + (z1 - z0) * s, C.sky, 9);
  }
  for (const p of spec.pylons || []) b.light(p.x, ctx.heightAt(p.x, p.z) + (p.h ?? 12) + 0.6, p.z, C.glow, far ? 10 : 6);
  return b.toObject(far ? spec.id + ':far' : spec.id);
}

/** spec written in a "site frame" moved by shift = [dx, dz] into the landmark's local frame */
function shiftSpec(spec) {
  if (!spec.shift) return spec;
  const [dx, dz] = spec.shift;
  const p = (q) => [q[0] + dx, q[1] + dz];
  const blk = (bl) => ({ ...bl, poly: bl.poly.map(p) });
  const ac = (e) => ({ ...e, a: p(e.a), c: p(e.c) });
  return {
    ...spec,
    blocks: spec.blocks.map(blk),
    farBlocks: spec.farBlocks && spec.farBlocks.map(blk),
    entrances: (spec.entrances || []).map(ac),
    names: (spec.names || []).map(ac),
    pSigns: (spec.pSigns || []).map(ac),
    pylons: (spec.pylons || []).map((q) => ({ ...q, x: q.x + dx, z: q.z + dz })),
    walkways: (spec.walkways || []).map((k) => ({ ...k, pts: k.pts.map(p) })),
    skylights: (spec.skylights || []).map(([x0, z0, x1, z1]) => [x0 + dx, z0 + dz, x1 + dx, z1 + dz]),
    plant: (spec.plant || []).map(([x, z, w, d]) => [x + dx, z + dz, w, d]),
    trees: (spec.trees || []).map(p),
    beacon: spec.beacon && { ...spec.beacon, x: spec.beacon.x + dx, z: spec.beacon.z + dz },
  };
}

export function makeMall(spec0) {
  const spec = shiftSpec(spec0);
  return {
    build: (ctx) => construct(ctx, spec, false),
    lod: { distance: spec.lodDistance ?? 700, far: (ctx) => construct(ctx, spec, true) },
    // rebuilt when the terrain under the roofs, the pylons or the trees arrives
    signature: (ctx) => roofs(ctx, spec).map((r) => Math.round(r)).join(',') + ':' + Math.round(footOf(ctx, spec)) + ':' +
      [...(spec.pylons || []), ...(spec.trees || []).map(([x, z]) => ({ x, z }))].map((p) => Math.round(ctx.heightAt(p.x, p.z) * 2)).join(','),
    colliders: (ctx) => {
      const f = footOf(ctx, spec);
      const R = roofs(ctx, spec);
      const out = [];
      spec.blocks.forEach((bl, i) => { if (!bl.noCollide) out.push(...polyCollider(bl.poly, f, Math.min(R[i], f + 30))); });
      for (const p of spec.pylons || []) {
        const g = ctx.heightAt(p.x, p.z);
        out.push(...boxCollider(p.x, p.z, (p.w ?? 4.4) + 0.8, 1.4, pylonLow(ctx, p) - 1, g + 4, -(p.faces[0] ?? 0) * DEG));
      }
      return out;
    },
    beacon: spec.beacon ?? { x: 0, y: 30, z: 0 },
  };
}
