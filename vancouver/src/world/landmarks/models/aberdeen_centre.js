// Aberdeen Centre (Richmond): the 2004 mall between Cambie Road and Browngate Road whose long glass
// front sweeps around the curve of Hazelbridge Way, glazed in clear panes mixed with coloured ones.
// Building model in world axes (no `yaw`), about 1,500 triangles near, about 300 far.
//
// Footprint: the generic building major:6_17:0:64 (data/bld, tools/lm_footprints.mjs), which this
// model replaces through the entry's `clear` circle: 14,400 m2, LiDAR height 20.6 m. The convex east
// edge (points 14..32) runs along Hazelbridge Way; the bite on the south side is kept as in the data.
// The rectangular block to the west (major:6_17:0:63) is a separate generic building and stays.
import { Builder, polyCollider, rgb } from '../kit.js';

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

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(MALL, footY(ctx), ROOF_Y);
}

export const beacon = { x: -10, y: 30, z: 0 };
