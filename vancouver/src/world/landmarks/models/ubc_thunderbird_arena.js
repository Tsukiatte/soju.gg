// Doug Mitchell Thunderbird Sports Centre, UBC (Wesbrook Mall at Thunderbird Blvd): the main ice arena
// (Thunderbird Arena, the 2010 Olympic ice hockey venue) under a long curved roof, and the lower practice-rink /
// sports wing wrapped round its south-west side. Built on the generic LiDAR outlines it replaces:
// major 2_13:0:224 (the arena oval, LiDAR 20.5 m) and 2_13:0:223 (the wing, 12 m). The Chan Gunn Pavilion
// (2_13:0:177) south of the wing is a separate building and stays generic.
// Arena: pale precast walls to 13 m with a clerestory glazing band, a vaulted roof whose ridge runs along the
// oval's long axis (bearing ~62 / 242) up to 20.5 m, hipped round the rounded ends.
// Wing: grey metal-clad box to 11 m with a glass entrance and canopy on the face towards Wesbrook Mall.
// Sign: DOUG MITCHELL / THUNDERBIRD SPORTS CENTRE in white block letters on the wing's Wesbrook face (bearing 60),
// THUNDERBIRD ARENA on a navy band across the arena's Wesbrook end.
// From memory / unsure: the cladding colours, the exact roof shape (a vault approximates the real curved roof),
// the entrance position (placed on the face towards Wesbrook Mall).
// World axes (+x east, +z south). Origin = arena oval centroid (-27079.7, -5562.5).
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'ubc_thunderbird_arena';

const OX = -27079.7;
const OZ = -5562.5;
const L = (p) => [+(p[0] - OX).toFixed(2), +(p[1] - OZ).toFixed(2)];

// arena oval (generic 2_13:0:224 outer ring), world metres
const ARENA = [[-27119.1, -5579.6], [-27124.2, -5574.9], [-27128.4, -5568.4], [-27130.6, -5561.1], [-27130.7, -5553.1], [-27128.9, -5545.6],
  [-27121.1, -5531], [-27115.7, -5525.4], [-27109.2, -5521.3], [-27101.7, -5519.1], [-27094, -5518.8], [-27086.5, -5520.6],
  [-27040.9, -5545.1], [-27035.3, -5550.4], [-27031.2, -5557], [-27029, -5564.4], [-27028.7, -5572.1], [-27030.6, -5579.7],
  [-27038.2, -5594.3], [-27045.4, -5601.5], [-27058.3, -5605.8], [-27066.4, -5606.4], [-27072.4, -5604.7]].map(L);
// wing (generic 2_13:0:223); the edge it shares with the oval is pushed 0.5 m into the oval (no coplanar walls), and
// its west face is set 1.6 m back from the generic line, off the service stub (road 64793) that ends against it
const WING_W = [[-27127, -5583.9], [-27122.9, -5576.2], [-27118.8, -5579.2], [-27072.2, -5604.2], [-27066.4, -5605.9], [-27058.3, -5605.3],
  [-27045.6, -5601.0], [-27043.3, -5602.6], [-27048.2, -5612.4], [-27062.2, -5636.6], [-27074.1, -5631.1], [-27100.9, -5680.1],
  [-27129.8, -5664.6], [-27130.7, -5666.4], [-27134.3, -5664.6], [-27133.6, -5663.3], [-27138.6, -5660.6], [-27145.8, -5674.1],
  [-27178.8, -5656.4], [-27174.5, -5648.4], [-27177.0, -5647.0], [-27150.6, -5597.9], [-27143.6, -5582.9],
  [-27132, -5589.1], [-27128.7, -5583]];
const WING = WING_W.map(L);

const AXIS = (() => { // long axis of the oval (along its straight sides)
  const d = [-27119.1 - -27072.4, -5579.6 - -5604.7];
  const l = Math.hypot(d[0], d[1]);
  return [d[0] / l, d[1] / l];
})();
const ACROSS = [-AXIS[1], AXIS[0]];

const EAVE = 14.5;
const PEAK = 20.5;
const WING_TOP = 11.0;

const PRECAST = 0xd2cec5;
const PRECAST_DK = 0xb5b1a8;
const ROOF = 0xdfe2e2;
const ROOF_RIB = 0xc4c9cb;
const METAL = 0x7f8a93;
const METAL_TOP = 0x9ca1a4;
const GLASS = 0x3d4b57;
const NAVY = 0x1b2f5e;
const WHITE = 0xf3f1ea;
const GOLD = 0xd9b13b;
const SIGN_GLOW = [0.9, 0.9, 0.85];
const LAMP = [1.0, 0.92, 0.75];

function ground(ctx) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of [...ARENA, ...WING]) {
    const h = ctx.heightAt(p[0], p[1]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo: lo - 2.5, hi };
}

/** the vaulted roof: rings squeezed across the long axis, rising to the ridge */
function vault(b, detailed) {
  const fs = detailed ? [1, 0.82, 0.6, 0.33, 0] : [1, 0.6, 0];
  const ring = (f) => ARENA.map(([x, z]) => {
    const a = x * AXIS[0] + z * AXIS[1];
    const c = (x * ACROSS[0] + z * ACROSS[1]) * f;
    return [AXIS[0] * a + ACROSS[0] * c, AXIS[1] * a + ACROSS[1] * c];
  });
  const y = (f) => EAVE + 0.6 + (PEAK - EAVE - 0.6) * (1 - f * f);
  const n = ARENA.length;
  for (let k = 0; k < fs.length - 1; k++) {
    const r0 = ring(fs[k]);
    const r1 = ring(fs[k + 1]);
    const y0 = y(fs[k]);
    const y1 = y(fs[k + 1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const mx = (r0[i][0] + r0[j][0]) / 2;
      const mz = (r0[i][1] + r0[j][1]) / 2;
      b.quad([r0[i][0], y0, r0[i][1]], [r0[j][0], y0, r0[j][1]], [r1[j][0], y1, r1[j][1]], [r1[i][0], y1, r1[i][1]], k % 2 ? ROOF_RIB : ROOF, { out: [mx, 3, mz] });
    }
  }
  // eave: a fascia ring standing 0.3 m proud of the walls, carrying the roof edge
  const out = ARENA.map(([x, z]) => {
    const l = Math.hypot(x, z) || 1;
    return [x + (x / l) * 0.3, z + (z / l) * 0.3];
  });
  if (detailed) b.prism(out, EAVE - 0.4, EAVE + 0.6, PRECAST_DK, { top: PRECAST_DK, bottom: PRECAST_DK });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = ground(ctx);
  // arena walls; the vault starts on the fascia ring
  b.prism(ARENA, g.lo, detailed ? EAVE - 0.4 : EAVE + 0.6, PRECAST, { top: false });
  vault(b, detailed);
  // wing
  b.prism(WING, g.lo, WING_TOP, METAL, { top: METAL_TOP });

  if (detailed) {
    // clerestory band round the oval, above the wing roof
    b.windowRing(ARENA, WING_TOP + 0.8, EAVE - 0.9, GLASS, { style: 'ribbon', bay: 3.5, rows: 1, lit: 0.8, minLen: 4, seed: 3 });
    // wing: a glazing band on its long outer faces, above the highest ground
    const sill = g.hi + 4.0;
    for (const [p, q, sd] of [[[-27074.1, -5631.1], [-27100.9, -5680.1], 11], [[-27145.8, -5674.1], [-27178.8, -5656.4], 12], [[-27150.6, -5597.9], [-27177.0, -5647.0], 13],
      [[-27100.9, -5680.1], [-27129.8, -5664.6], 14]]) {
      wallWindows(b, L(p), L(q), sill, WING_TOP - 1.2, sd);
    }
    // east face of the north-west wing corner (it looks into the notch, so the interior-point test does not apply):
    // windowWall(a, c) faces (-(c.z - a.z), c.x - a.x) = east here
    b.windowWall(L([-27138.6, -5660.6]), L([-27145.8, -5674.1]), sill, WING_TOP - 1.2, GLASS, { style: 'ribbon', cols: 4, rows: 1, lit: 0.45, seed: 15 });
    // the long face towards Thunderbird Blvd also gets a ground-floor glazing band (it was a blank street wall)
    {
      const p = L([-27100.9, -5680.1]);
      const q = L([-27129.8, -5664.6]);
      const y0 = Math.max(groundAt(ctx, p), groundAt(ctx, q), groundAt(ctx, lerp(p, q, 0.5))) + 0.6;
      if (sill - 0.6 > y0 + 2) wallWindows(b, p, q, y0, sill - 0.6, 16);
    }
    // rooftop plant on the wing
    for (const [x, z, w, d] of [[-27110, -5640, 8, 5], [-27150, -5625, 6, 6], [-27090, -5610, 5, 4]]) {
      const [lx, lz] = L([x, z]);
      b.box(lx, WING_TOP + 0.6, lz, w, 2.2, d, PRECAST_DK, { rotY: Math.atan2(AXIS[1], AXIS[0]) });
    }
    entrance(b, ctx, g);
    arenaBand(b);
    // night: lamps along the wing front and over the entrance
    for (let k = 0; k <= 3; k++) {
      const p = lerp(L([-27048.2, -5612.4]), L([-27062.2, -5636.6]), (k + 0.5) / 4);
      b.light(p[0] + 3.6, groundAt(ctx, p) + 4.2, p[1] - 2.1, LAMP, 4);
    }
  }
  b.bakeAO({ ground: g.hi - 3, height: 7, base: 0.72 });
  return b.toObject(detailed ? id : id + ':far');
}

/** ribbon band on the wall p-q of the wing, on its outside (the side away from the wing's interior point) */
function wallWindows(b, p, q, y0, y1, seed) {
  const inside = L([-27110, -5630]);
  const nx = -(q[1] - p[1]);
  const nz = q[0] - p[0];
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const outward = (m[0] - inside[0]) * nx + (m[1] - inside[1]) * nz > 0;
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (outward) b.windowWall(p, q, y0, y1, GLASS, { style: 'ribbon', cols: Math.round(len / 4), rows: 1, lit: 0.45, seed });
  else b.windowWall(q, p, y0, y1, GLASS, { style: 'ribbon', cols: Math.round(len / 4), rows: 1, lit: 0.45, seed });
}

const lerp = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
const groundAt = (ctx, p) => ctx.heightAt(p[0], p[1]);

/** glass entrance, canopy and name on the wing face towards Wesbrook Mall */
function entrance(b, ctx, g) {
  const a = L([-27048.2, -5612.4]);
  const c = L([-27062.2, -5636.6]);
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const t = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
  const n = [-t[1], t[0]]; // outward (east-north-east) for a wall seen from outside with c on the left
  // seen from outside the left end is c (south), the right end is a (north)
  const gMax = Math.max(groundAt(ctx, a), groundAt(ctx, c), groundAt(ctx, lerp(a, c, 0.5)));
  const y0 = gMax + 0.3;
  b.windowWall(a, c, y0, y0 + 4.6, GLASS, { style: 'curtain', cols: 9, rows: 2, lit: 0.9, seed: 21 });
  // canopy over the doors, 3.5 m deep, on two posts
  const m = lerp(a, c, 0.5);
  const rot = Math.atan2(-n[1], n[0]);
  b.box(m[0] + n[0] * 1.8, y0 + 4.9, m[1] + n[1] * 1.8, 3.6, 0.45, 16, PRECAST, { rotY: rot, bottom: PRECAST_DK });
  for (const s of [-7, 7]) {
    const p = [m[0] + n[0] * 3.3 + t[0] * s, m[1] + n[1] * 3.3 + t[1] * s];
    b.cylinder(p[0], groundAt(ctx, p) - 0.4, p[1], 0.18, 0.18, y0 + 4.95 - groundAt(ctx, p) + 0.4, PRECAST_DK, { n: 6, top: false });
  }
  // name over the canopy
  const facing = (Math.atan2(n[0], -n[1]) * 180) / Math.PI;
  addText(b, 'DOUG MITCHELL\nTHUNDERBIRD SPORTS CENTRE', { x: m[0], y: y0 + 7.9, z: m[1], facing, height: 1.15, color: WHITE, glow: SIGN_GLOW, maxWidth: len - 2.2, depth: 0.1 });
  b.light(m[0] + n[0] * 2.5, y0 + 4.6, m[1] + n[1] * 2.5, LAMP, 5);
}

/** THUNDERBIRD ARENA on a navy band across the oval's Wesbrook end (a chord standing off the curved wall) */
function arenaBand(b) {
  const a = L([-27028.7, -5572.1]);
  const c = L([-27038.2, -5594.3]);
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const t = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
  const n = [-t[1], t[0]]; // away from the oval
  // the wall vertex between a and c bulges out: put the band 0.4 m in front of it
  const v = L([-27030.6, -5579.7]);
  const bulge = (v[0] - a[0]) * n[0] + (v[1] - a[1]) * n[1];
  const off = Math.max(0, bulge) + 0.4;
  const m = [(a[0] + c[0]) / 2 + n[0] * off, (a[1] + c[1]) / 2 + n[1] * off];
  const rot = Math.atan2(-n[1], n[0]);
  const y = WING_TOP + 1.0;
  b.box(m[0] - n[0] * 0.15, y, m[1] - n[1] * 0.15, 0.3, 1.9, len - 0.6, NAVY, { rotY: rot });
  b.ao = false;
  b.box(m[0] - n[0] * 0.18, y - 0.18, m[1] - n[1] * 0.18, 0.42, 0.23, len - 0.4, GOLD, { rotY: rot });
  b.ao = true;
  const facing = (Math.atan2(n[0], -n[1]) * 180) / Math.PI;
  addText(b, 'THUNDERBIRD ARENA', { x: m[0], y: y + 0.95, z: m[1], facing, height: 1.1, color: WHITE, glow: SIGN_GLOW, maxWidth: len - 1.6 });
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const g = ground(ctx);
  return [...polyCollider(ARENA, g.lo, EAVE), ...polyCollider(WING, g.lo, WING_TOP)];
}

export function signature(ctx) {
  return String(Math.round(ground(ctx).lo));
}

export const beacon = { x: 0, y: 26, z: 0 };
