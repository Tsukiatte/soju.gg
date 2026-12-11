// One Wall Centre (2001), 1088 Burrard St at Nelson: the 48-storey, 150 m elliptical tower of the
// Sheraton Wall Centre. Known for its two-tone glass: almost black on the lower two thirds and a
// lighter silver-blue glass on the top floors (the result of a dispute with the city over the glass
// colour), and a slim elliptical crown that glows at night.
// Massing from the generic parts it replaces (Overture group 18): tower:towers:28:107/108/109
// (ellipse about 43 x 22 m, roof 150 m) and the 9.6 m podium tower:towers:28:103.
// World axes (+x east, +z south); origin = the ellipse centre at world (-18620, -7843).
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'one_wall_centre';

// The window shader paints every pane in one shared glass colour (a mid blue-grey), so the two tones come
// from the walls: the lower shaft is near-black with small punched panes (29 % glass), the top floors are
// pale silver with thin ribbon panes. DARK_FAR / SILVER_FAR are those blends for the far LOD.
const DARK = 0x0d1013; // near-black glass, lower floors
const DARK_FRAME = 0x090b0d;
const DARK_FAR = 0x353b42;
const SILVER = 0xc6cfd7; // pale silver glass, top floors
const SILVER_FRAME = 0xdce3e9;
const SILVER_FAR = 0xaab4bd;
const METAL = 0xa9b1b8;
const ROOF = 0x5d646a;
const PODIUM = 0x2a3038;
const PODIUM_TRIM = 0x8c939a;
const CROWN_GLOW = [0.75, 0.88, 1.0];

// ellipse fitted to the generic outline (tower:towers:28:108)
const CX = 0.7;
const CZ = 0.1;
const A = 21.6; // half length (roughly east-west)
const B = 11.2; // half width
const ROT = 0.09; // long axis turned slightly clockwise from east (towards +z)
const PODIUM_TOP = 9.6;
const TONE_Y = 104; // dark -> light glass
const ROOF_Y = 146;
const CROWN_TOP = 150.5;

// generic podium outline (tower:towers:28:103), relative to the origin
const PODIUM_POLY = [[22.1, 1.5], [19.3, -1.8], [11.7, -7.6], [4, -10.5], [5.1, -16.4], [0.6, -17.2], [-5.4, -17.1],
  [-11.2, -16.4], [-21.7, -11.8], [-25.7, -8.4], [-22.5, -2.8], [-26.5, -0.2], [-37.9, 9.3], [-10.1, 37], [-7.4, 33.3],
  [-8.2, 32.6], [15.1, 9.8], [15.6, 7.9]];

/** ellipse ring, scaled by k (k < 1 shrinks towards the centre) */
function ellipse(k, n, grow = 0) {
  const out = [];
  const c = Math.cos(ROT);
  const s = Math.sin(ROT);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const ex = Math.cos(t) * (A * k + grow);
    const ez = Math.sin(t) * (B * k + grow);
    out.push([CX + ex * c - ez * s, CZ + ex * s + ez * c]);
  }
  return out;
}

/** point-in-polygon for an [x, z] ring */
function insidePoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/**
 * Terrain-following plinth: on every edge of poly, wall pieces (at most `seg` m long) from `depth` m under the
 * ground up to yTop, so the base meets the sloping street everywhere. hAt(x, z) = terrain height in the
 * builder's frame. Returns the pieces {a, b, ha, hb, len}, a -> b as seen from outside (windowWall order).
 */
function plinth(b, poly, hAt, yTop, color, seg = 6, depth = 1.45) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    let p = poly[i];
    let q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    let nx = -(q[1] - p[1]) / len;
    let nz = (q[0] - p[0]) / len;
    if (insidePoly(poly, (p[0] + q[0]) / 2 + nx * 0.05, (p[1] + q[1]) / 2 + nz * 0.05)) {
      [p, q] = [q, p];
      nx = -nx;
      nz = -nz;
    }
    const k = Math.max(1, Math.ceil(len / seg));
    for (let j = 0; j < k; j++) {
      const a = [p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k];
      const c = [p[0] + ((q[0] - p[0]) * (j + 1)) / k, p[1] + ((q[1] - p[1]) * (j + 1)) / k];
      const ha = hAt(a[0], a[1]);
      const hc = hAt(c[0], c[1]);
      b.quad([a[0], ha - depth, a[1]], [c[0], hc - depth, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      out.push({ a, b: c, ha, hb: hc, len: len / k });
    }
  }
  return out;
}

/** highest terrain under a polygon's corners */
function topY(ctx, poly) {
  let m = -Infinity;
  for (const p of poly) m = Math.max(m, ctx.heightAt(p[0], p[1]));
  return m;
}

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM_POLY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  for (const p of ellipse(1, 8)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  if (!detailed) return far(b, foot);
  const n = 32;
  const shaft = ellipse(1, n);
  const lobby = ellipse(0.9, n);

  // podium (dark glass and granite) on a plinth that follows the street slope (the lot rises ~4 m to the
  // west), a light trim band, the recessed ring under the tower; shopfront glazing per plinth piece
  const yP = Math.max(topY(ctx, PODIUM_POLY) + 0.6, 1.6);
  const pieces = plinth(b, PODIUM_POLY, (x, z) => ctx.heightAt(x, z), yP, PODIUM);
  // ground-floor slab inside the podium walls: the plinth starts above local y 2 where the ground rises over 3.45 m
  // (west corner), so this closed slice keeps the podium a solid footprint for the city clearing
  // (drawn 1.5 % in from the walls so its edges never lie in a wall plane)
  const pcx = PODIUM_POLY.reduce((t, q) => t + q[0], 0) / PODIUM_POLY.length;
  const pcz = PODIUM_POLY.reduce((t, q) => t + q[1], 0) / PODIUM_POLY.length;
  b.prism(PODIUM_POLY.map(([x, z]) => [pcx + (x - pcx) * 0.985, pcz + (z - pcz) * 0.985]), 1.9, 2.0, PODIUM, { bottom: false });
  b.prism(PODIUM_POLY, yP, PODIUM_TOP - 0.8, PODIUM, { top: false, bottom: false });
  b.prism(PODIUM_POLY, PODIUM_TOP - 0.8, PODIUM_TOP, PODIUM_TRIM, { top: ROOF });
  b.prism(lobby, PODIUM_TOP - 0.4, PODIUM_TOP + 0.5, DARK, { top: false, bottom: false });
  pieces.forEach((s, i) => {
    const y0 = Math.max(s.ha, s.hb) + 0.4;
    const y1 = PODIUM_TOP - 1.4;
    if (y1 - y0 < 1.5 || s.len < 2) return;
    b.windowWall(s.a, s.b, y0, y1, PODIUM_TRIM, { style: 'curtain', cols: Math.max(1, Math.round(s.len / 3.2)), rows: y1 - y0 > 5 ? 2 : 1, lit: 0.7, seed: 3 + i });
  });

  // the shaft: dark glass below, silver glass above (a slim metal band at the change)
  b.prism(shaft, PODIUM_TOP + 0.5, TONE_Y, DARK, { top: false, bottom: shade(DARK, 0.7) });
  b.prism(shaft, TONE_Y, ROOF_Y, SILVER, { top: false });
  b.prism(ellipse(1, n, 0.25), TONE_Y - 0.6, TONE_Y + 0.4, METAL, { top: METAL, bottom: true });
  // punched panes keep the lower shaft near-black; thin ribbons keep the crown floors pale
  b.windowRing(shaft, PODIUM_TOP + 1, TONE_Y - 0.8, DARK_FRAME, { style: 'punched', bay: 4.2, rows: 30, lit: 0.32, minLen: 2, seed: 11 });
  b.windowRing(shaft, TONE_Y + 0.6, ROOF_Y - 0.6, SILVER_FRAME, { style: 'ribbon', bay: 3.4, rows: 13, lit: 0.4, minLen: 2, seed: 41 });
  // roof: a metal cornice ring, then the elliptical crown drum set back, lit at night
  b.prism(ellipse(1, n, 0.3), ROOF_Y, ROOF_Y + 1.2, METAL, { top: ROOF, bottom: true });
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });
  b.ao = false;
  const drum = ellipse(0.78, n);
  b.prism(drum, ROOF_Y + 1.2, CROWN_TOP - 0.9, SILVER, { top: false, emissive: detailed ? [0.25, 0.3, 0.36] : undefined });
  b.prism(ellipse(0.8, n), CROWN_TOP - 0.9, CROWN_TOP, METAL, { top: ROOF, bottom: true, emissive: CROWN_GLOW });
  if (detailed) {
    // vertical crown fins round the drum
    const fins = ellipse(0.8, 16);
    for (const [x, z] of fins) b.box(x, ROOF_Y + 1.2, z, 0.5, CROWN_TOP - ROOF_Y - 1.4, 0.5, METAL);
    // crown glow
    for (const [x, z] of ellipse(0.82, 8)) b.light(x, CROWN_TOP - 2, z, CROWN_GLOW, 6);
  }
  b.light(CX, CROWN_TOP + 0.8, CZ, [1.0, 0.15, 0.1], detailed ? 2.5 : 6, { kind: 'blink', period: 2.4 });
  return b.toObject(detailed ? id : id + ':far');
}

/** far LOD: podium, the two-tone shaft and the crown drum, about 150 triangles */
function far(b, foot) {
  const n = 12;
  b.prism(PODIUM_POLY, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  b.prism(ellipse(1, n), PODIUM_TOP, TONE_Y, DARK_FAR, { top: false });
  b.prism(ellipse(1, n), TONE_Y, ROOF_Y, SILVER_FAR, { top: ROOF });
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });
  b.ao = false;
  b.prism(ellipse(0.8, n), ROOF_Y, CROWN_TOP, METAL, { top: ROOF, emissive: CROWN_GLOW });
  b.light(CX, CROWN_TOP + 0.8, CZ, [1.0, 0.15, 0.1], 6, { kind: 'blink', period: 2.4 });
  return b.toObject(id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(PODIUM_POLY, f, PODIUM_TOP), ...polyCollider(ellipse(1, 16), f, PODIUM_TOP)];
}

export const beacon = { x: CX, y: CROWN_TOP + 8, z: CZ };
