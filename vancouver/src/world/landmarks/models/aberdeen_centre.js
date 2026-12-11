// Aberdeen Centre (Richmond): the 2004 mall between Cambie Road and Browngate Road whose long glass
// front sweeps around the curve of Hazelbridge Way, glazed in clear panes mixed with coloured ones.
// Building model in world axes (no `yaw`), about 1,500 triangles near, about 300 far.
//
// Footprint: the generic building major:6_17:0:64 (data/bld, tools/lm_footprints.mjs), which this
// model replaces through the entry's `clear` circle: 14,400 m2, LiDAR height 20.6 m. The convex east
// edge (points 14..32) runs along Hazelbridge Way; the bite on the south side is kept as in the data.
// The rectangular block to the west (major:6_17:0:63) is a separate generic building and stays.
import { Builder, polyCollider, rgb } from '../kit.js';
import { addText, addTextOnWall, wallFrame, measureText } from '../lettering.js';

export const id = 'aberdeen_centre';

const OX = -19210;
const OZ = 2900;

const WALL = 0xe4e1da;
const WALL_DARK = 0xc4c1ba;
const ROOF = 0x7d8184;
const EAVE = 0xf2f1ec;
const GLASS = 0x7fb2c4;
const MULLION = 0xd8dcdc;
const PLANT = 0xa9adaf;
// the coloured panes mixed into the curved front
const TINTS = [0xc9637f, 0xe2c04f, 0xd98a4a, 0x86b865, 0x6a8cc9, 0x9a78bd];
const GLOW = [1.0, 0.9, 0.72];

const ROOF_Y = 19;
const FASCIA = 1.2;
const GLASS_TOP = 17.6;
const EAVE_OUT = 3.2;

// world metres, outer ring of major:6_17:0:64
const RING_W = [[-19229.2, 2990.7], [-19235.2, 2987.1], [-19240.2, 2981.4], [-19243.8, 2974.3], [-19245.3, 2969.4],
  [-19245.4, 2964.4], [-19244.2, 2960.3], [-19242.1, 2957.9], [-19240.6, 2957.1], [-19236.6, 2956.8], [-19233.4, 2957.3],
  [-19227.9, 2960.4], [-19221.2, 2967.3], [-19217.8, 2973.4], [-19215.9, 2982.4], [-19212.6, 2976], [-19206.9, 2962.4],
  [-19198.7, 2944.9], [-19190.8, 2933.8], [-19182.6, 2923.7], [-19172.1, 2914.5], [-19170.1, 2909.4], [-19160.2, 2906.3],
  [-19157.6, 2903.9], [-19156.8, 2899.3], [-19158.9, 2892.1], [-19153.9, 2890.6], [-19148.8, 2882.1], [-19144.3, 2868.3],
  [-19142.2, 2854.4], [-19142.2, 2838.6], [-19144.7, 2833.4], [-19150.9, 2829.9], [-19208.8, 2829.8], [-19212.5, 2830.3],
  [-19216.2, 2832.6], [-19219.7, 2837.8], [-19219.8, 2843.8], [-19228.8, 2846], [-19232.1, 2839.2], [-19239.1, 2832.5],
  [-19246.9, 2829.4], [-19255.6, 2829.9], [-19267.7, 2829.8], [-19269.4, 2994], [-19244.4, 2994.6]];
const MALL = RING_W.map(([x, z]) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)]);
const CURVE_FROM = 14;
const CURVE_TO = 32;
const SKY_AT = [17, 19, 21, 27, 29];
// Street-level pass (htp_mla): ABERDEEN CENTRE in plain block letters set one letter per pane along the
// curved glass front (facing Hazelbridge Way) and on the Cambie Road wall, glazed entrance vestibules
// under canopies at door height on both, FOOD COURT on the Browngate Road wall, blue P signs at the
// parkade side. Wall ends from tools/htp_mla_walls.mjs. The musical fountain is indoors (not modelled).
const DEG = Math.PI / 180;
const NAME = 'ABERDEEN CENTRE';
const LETTER = 0xffffff;
const WALL_LETTER = 0x2c4d5e;
const SIGN_BLUE = 0x1f4f9c;
const PANEL = 0x2c4d5e;
const SIGN = { frame: 0x5b6670, glass: GLASS, canopy: EAVE, under: 0xc9ccca, band: PANEL, text: LETTER, glow: [1.0, 0.9, 0.72] };
const W_CAMBIE = [[59.1, -70.1], [1.2, -70.2]]; // faces Cambie Road (N)
const W_HAZEL = [[19.2, 33.8], [27.4, 23.7]]; // middle of the curved front, faces Hazelbridge Way
const W_BROWNGATE = [[-59.4, 94], [-34.4, 94.6]]; // faces Browngate Road (S)
const W_WEST = [[-57.7, -70.2], [-59.4, 94]]; // long west wall towards the parkade block
const NAME_ALONG = [16, 22]; // the curved name runs over these ring edges (arc centre = their middle)

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** outward unit normal of the wall a -> e */
function outNormal(a, e) {
  const len = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1;
  const n = [-(e[1] - a[1]) / len, (e[0] - a[0]) / len];
  const m = [(a[0] + e[0]) / 2 + n[0] * 0.8, (a[1] + e[1]) / 2 + n[1] * 0.8];
  return inside(MALL, m[0], m[1]) ? [-n[0], -n[1]] : n;
}

/** wall ends ordered for windowWall (a on the left seen from outside) */
function outward(a, e) {
  const n = outNormal(a, e);
  const d = [e[0] - a[0], e[1] - a[1]];
  // windowWall puts the panel on the left normal (-dz, dx) of a -> e
  return -d[1] * n[0] + d[0] * n[1] > 0 ? [a, e] : [e, a];
}

const hash = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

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

/**
 * Entrance on the wall a -> c (ends seen from outside, a on the left): a glazed vestibule standing on the
 * ground, a canopy `out` m deep with its underside `clear` m over the highest ground in front, and with
 * o.text a lit sign band on the canopy's front edge. Frame inside: the wall is the plane z = 0, outside -z.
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
}

/** blue parking sign on the wall a -> c, `along` m from its middle, about 6 m over the ground and under `top` */
function pSign(b, ctx, a, c, along, top) {
  const f = wallFrame(a, c);
  const x = f.x + f.tx * along;
  const z = f.z + f.tz * along;
  const g = Math.max(ctx.heightAt(x - f.tx, z - f.tz), ctx.heightAt(x + f.tx, z + f.tz));
  const y = Math.max(g + 4.5, Math.min(g + 5.4, top - 2.9));
  b.save().translate(x, 0, z).yaw(f.facing * DEG);
  b.box(0, y, -0.15, 2.6, 2.6, 0.6, SIGN_BLUE);
  addText(b, 'P', { x: 0, y: y + 1.3, z: -0.45, facing: 0, height: 1.8, color: LETTER, glow: true });
  b.restore();
}

/**
 * The name set letter by letter along the curved front (ring edges NAME_ALONG[0] .. NAME_ALONG[1]), each
 * letter flat on the edge under its centre and `proud` m out from the wall (the panes are 0.25 m out).
 * The front is convex, so a letter's ends only ever move further away from the glass.
 */
function curvedName(b, y, cap, proud) {
  const pts = MALL.slice(NAME_ALONG[0], NAME_ALONG[1] + 1);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = measureText(NAME, cap);
  let s0 = cum[cum.length - 1] / 2 - total / 2;
  for (let i = 0; i < NAME.length; i++) {
    const ch = NAME[i];
    const left = i ? measureText(NAME.slice(0, i), cap) + 0.2 * cap : 0;
    const s = s0 + left + measureText(ch, cap) / 2;
    if (ch === ' ') continue;
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const a = pts[k];
    const e = pts[k + 1];
    const t = (s - cum[k]) / (cum[k + 1] - cum[k]);
    const n = outNormal(a, e);
    addText(b, ch, { x: a[0] + (e[0] - a[0]) * t, y, z: a[1] + (e[1] - a[1]) * t, facing: (Math.atan2(n[0], -n[1]) / DEG + 360) % 360,
      height: cap, proud, color: LETTER, glow: true });
  }
}

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < MALL.length; i += 2) m = Math.min(m, ctx.heightAt(MALL[i][0], MALL[i][1]));
  return m - 2.5;
}

/** curved front: panes 0.25 m proud of the wall, clear glass with coloured panes mixed in */
function curvedFront(b, far) {
  const rows = far ? 1 : 5;
  const y0 = 0.4;
  let k = 0;
  for (let i = CURVE_FROM; i < CURVE_TO; i++) {
    const a = MALL[i];
    const e = MALL[i + 1];
    const n = outNormal(a, e);
    const len = Math.hypot(e[0] - a[0], e[1] - a[1]);
    const cols = far ? 1 : Math.max(1, Math.round(len / 3.2));
    const off = 0.25;
    for (let c = 0; c < cols; c++) {
      const t0 = c / cols;
      const t1 = (c + 1) / cols;
      const p0 = [a[0] + (e[0] - a[0]) * t0 + n[0] * off, a[1] + (e[1] - a[1]) * t0 + n[1] * off];
      const p1 = [a[0] + (e[0] - a[0]) * t1 + n[0] * off, a[1] + (e[1] - a[1]) * t1 + n[1] * off];
      for (let r = 0; r < rows; r++) {
        const ya = y0 + ((GLASS_TOP - y0) * r) / rows;
        const yb = y0 + ((GLASS_TOP - y0) * (r + 1)) / rows;
        const h = hash(k++);
        const tinted = !far && h < 0.2;
        const col = tinted ? TINTS[Math.floor(hash(k * 3 + 7) * TINTS.length)] : GLASS;
        // lit from inside at night: clear panes a soft white, coloured panes in their own colour
        const glow = tinted ? rgb(col).map((v) => v * 0.6) : [0.12, 0.15, 0.17];
        b.quad([p0[0], ya, p0[1]], [p1[0], ya, p1[1]], [p1[0], yb, p1[1]], [p0[0], yb, p0[1]], col, {
          out: [n[0], 0, n[1]],
          emissive: glow,
        });
      }
    }
    if (!far) {
      // a mullion at each wall vertex and a transom band over the entrance level
      b.box(a[0] + n[0] * 0.35, y0, a[1] + n[1] * 0.35, 0.35, GLASS_TOP - y0, 0.35, MULLION);
    }
  }
}

/** the eave that follows the curve: a slab sticking out over the sidewalk */
function eave(b, far) {
  const pts = [];
  for (let i = CURVE_FROM; i <= CURVE_TO; i++) pts.push([MALL[i][0], ROOF_Y - FASCIA, MALL[i][1]]);
  // strip offsets are to the right of the travel direction: pick the side that points outwards
  const n = outNormal(MALL[CURVE_FROM], MALL[CURVE_FROM + 1]);
  const d = [MALL[CURVE_FROM + 1][0] - MALL[CURVE_FROM][0], MALL[CURVE_FROM + 1][1] - MALL[CURVE_FROM][1]];
  const rightIsOut = -d[1] * n[0] + d[0] * n[1] < 0; // right of (dx, dz) is (-dz, dx)
  const s = rightIsOut ? 1 : -1;
  const t0 = s > 0 ? -0.6 : -EAVE_OUT;
  const t1 = s > 0 ? EAVE_OUT : 0.6;
  b.strip(pts, t0, t1, 0, FASCIA + 0.35, EAVE, { faces: far ? 'tb' + (s > 0 ? 'r' : 'l') : 'tblr', caps: !far });
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(MALL, foot, ROOF_Y - FASCIA, WALL, { top: false });
  b.prism(MALL, ROOF_Y - FASCIA, ROOF_Y, WALL_DARK, { top: ROOF });
  if (!far) {
    // street-level shop fronts and upper ribbon windows on the plain walls
    for (let i = CURVE_TO; i < MALL.length + CURVE_FROM; i++) {
      const p = MALL[i % MALL.length];
      const q = MALL[(i + 1) % MALL.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 9) continue;
      const [a, e] = outward(p, q);
      const cols = Math.max(1, Math.round(len / 4));
      b.windowWall(a, e, 0.6, 4.6, WALL_DARK, { style: 'curtain', rows: 1, cols, lit: 0.6, seed: i });
      b.windowWall(a, e, 9, 12.2, WALL, { style: 'ribbon', rows: 1, cols, lit: 0.4, seed: i + 50 });
    }
    // roof plant and a long skylight over the concourse that follows the curve
    for (const [x, z, w, d] of [[-30, -35, 12, 8], [-40, 40, 10, 10], [10, -50, 9, 7], [-48, 70, 8, 12]]) {
      if (inside(MALL, x, z)) b.box(x, ROOF_Y, z, w, 2.4, d, PLANT);
    }
  }
  curvedFront(b, far);
  if (!far) {
    curvedName(b, 14.6, 1.9, 0.65); // clear of the 0.35 m mullion boxes (out to 0.53 m)
    entrance(b, ctx, ...W_HAZEL, { colors: SIGN, w: 12, vw: 8, vd: 1.6, out: 3 });
    entrance(b, ctx, ...W_CAMBIE, { colors: SIGN, w: 20, vw: 10, out: 3, text: NAME, bandH: 1.5, cap: 1.0, along: -12 });
    addTextOnWall(b, NAME, ...W_CAMBIE, { y: 15, height: 2, color: WALL_LETTER, glow: [0.85, 0.95, 1.0], margin: 4, proud: 0.1 });
    addTextOnWall(b, 'FOOD COURT', ...W_BROWNGATE, { y: 15, height: 2, color: WALL_LETTER, glow: [0.85, 0.95, 1.0], margin: 2, proud: 0.1 });
    pSign(b, ctx, ...W_BROWNGATE, -9, ROOF_Y - FASCIA);
    pSign(b, ctx, ...W_WEST, -40, ROOF_Y - FASCIA);
    pSign(b, ctx, ...W_WEST, 40, ROOF_Y - FASCIA);
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.74 });
  b.ao = false;
  eave(b, far);
  // skylights over the concourse that follows the curve, 20 m in from the front
  for (const i of SKY_AT) {
    const a = MALL[i];
    const n = outNormal(MALL[i], MALL[i + 1]);
    const x = a[0] - n[0] * 20;
    const z = a[1] - n[1] * 20;
    // the box's depth runs along the front (tangent = normal turned 90 degrees)
    b.box(x, ROOF_Y, z, 5, 1.5, 13, GLASS, { rotY: Math.atan2(-n[1], n[0]), taper: [0.3, 1], emissive: [0.9, 0.82, 0.6] });
    if (!far) b.light(x, ROOF_Y + 2.4, z, GLOW, 8);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(MALL, footY(ctx), ROOF_Y);
}

export const beacon = { x: -10, y: 30, z: 0 };
