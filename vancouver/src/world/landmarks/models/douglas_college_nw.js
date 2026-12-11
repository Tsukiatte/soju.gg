// Douglas College, New Westminster campus (700 Royal Avenue at Eighth Street, 1982): the concrete megastructure
// that steps down the hill from Royal Avenue towards Carnarvon Street, each lower block's roof carrying a
// greenhouse-style sloped glazing terrace against the wall of the block above it, with a taller glazed atrium in
// the middle. DOUGLAS COLLEGE in plain raised letters on the Royal Avenue face and on a sign wall on the Royal
// Avenue verge. Outline: the generic LiDAR outline it replaces (14_16 majors 160, 20.7 m, and 161, 27.2 m), cut
// into four terraces across the slope; storey heights and the number of terraces are a simplification.
// Frame: world axes, origin = world (-3105, 690). The campus grid is turned: u runs down the hill (bearing 140),
// w along Royal Avenue (bearing 50); the outline is given in (u, w).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { COL, groundFn, polySpan, block, signWall, lamp, flagpole } from './_col_kit.js';

export const id = 'douglas_college_nw';

const DEG = Math.PI / 180;
const DU = [Math.sin(140 * DEG), -Math.cos(140 * DEG)];
const DW = [Math.sin(50 * DEG), -Math.cos(50 * DEG)];
const P = ([u, w]) => [+(u * DU[0] + w * DW[0]).toFixed(2), +(u * DU[1] + w * DW[1]).toFixed(2)];

// outline in (u, w) metres (world outline [[-3185.3, 722.9], ...] turned into the slope frame)
const UW = [[-26, -83], [10, -83], [10, -53], [33, -53], [33, -73], [75, -74], [75, -52], [76, 24], [71, 24], [71, 32], [57, 32], [57, 26], [33, 26], [33, 2], [18, 2], [18, 47], [2, 47], [2, 52], [-13, 52], [-13, 55], [-23, 56], [-23, 61], [-39, 61], [-39, 78], [-59, 78], [-59, 68], [-51, 59], [-51, 26], [-48, 26], [-48, 8], [-55, 8], [-55, -46], [-26, -47]];
const CUTS = [-59.5, -30, 5, 40, 76.5]; // terrace boundaries along u (each cut crosses the outline twice)
const STOREYS = 13.5; // block height over its highest ground

const CONCRETE = 0xbdb7aa;
const ROOF = 0x8f8d86;
const GLASS = 0x36434d;
const GREEN_GLASS = 0x86aeb5;
// sign wall between two street trees of Royal Avenue (trunks at w -12 and -31 measured in game, u -67)
const SIGN = { u: -67, w: -21.5, len: 11 };

/** clip a (u, w) polygon to u0 <= u <= u1 (Sutherland-Hodgman, two half-planes) */
function clipU(poly, u0, u1) {
  const half = (pts, keep, c) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const ip = keep(p[0]);
      const iq = keep(q[0]);
      if (ip) out.push(p);
      if (ip !== iq) {
        const t = (c - p[0]) / (q[0] - p[0]);
        out.push([c, p[1] + (q[1] - p[1]) * t]);
      }
    }
    return out;
  };
  return half(half(poly, (u) => u >= u0, u0), (u) => u <= u1, u1);
}

/** w-range where the outline crosses the line u = c */
function crossW(c) {
  const ws = [];
  for (let i = 0; i < UW.length; i++) {
    const p = UW[i];
    const q = UW[(i + 1) % UW.length];
    if ((p[0] - c) * (q[0] - c) < 0) ws.push(p[1] + ((q[1] - p[1]) * (c - p[0])) / (q[0] - p[0]));
  }
  return [Math.min(...ws), Math.max(...ws)];
}

function terraces(g) {
  const out = [];
  for (let i = 0; i < CUTS.length - 1; i++) {
    const uw = clipU(UW, CUTS[i], CUTS[i + 1]);
    const poly = uw.map(P);
    const span = polySpan(g, poly);
    out.push({ uw, poly, span, top: span.hi + STOREYS, u0: CUTS[i], u1: CUTS[i + 1] });
  }
  // every terrace stays at least 3.5 m below the one above it (the steps read from the street)
  for (let i = 1; i < out.length; i++) out[i].top = Math.min(out[i].top, out[i - 1].top - 3.5);
  return out;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const T = terraces(g);
  const onCut = (a, c) => CUTS.slice(1, -1).some((cu) => {
    const ua = a[0] * DU[0] + a[1] * DU[1];
    const uc = c[0] * DU[0] + c[1] * DU[1];
    return Math.abs(ua - cu) < 0.3 && Math.abs(uc - cu) < 0.3;
  });
  T.forEach((t, i) => {
    // ribbon windows set in the concrete (frame = wall colour), not a wall of glass stripes
    if (detailed) block(b, g, t.poly, t.top, { wall: CONCRETE, frame: CONCRETE, roof: ROOF, glass: GLASS, style: 'ribbon', rows: 3, bay: 3.4, seed: 10 * i + 1, skip: onCut });
    else b.prism(t.poly, t.span.lo - 3, t.top, CONCRETE, { top: ROOF });
  });
  // greenhouse terraces: sloped glazing on each lower roof leaning against the wall of the block above
  for (let i = 1; i < T.length; i++) {
    const up = T[i - 1];
    const lo = T[i];
    const c = CUTS[i];
    const [w0, w1] = crossW(c);
    const wa = w0 + 1.5;
    const wb = w1 - 1.5;
    if (wb - wa < 4) continue;
    const yl = lo.top + 0.15;
    const yh = Math.min(up.top - 0.8, yl + 4.2);
    const run = 4.6;
    const A = (u, w, y) => { const p = P([u, w]); return [p[0], y, p[1]]; };
    const b0 = A(c + run, wa, yl);
    const b1 = A(c + run, wb, yl);
    const t0 = A(c + 0.12, wa, yh);
    const t1 = A(c + 0.12, wb, yh);
    const out = [DU[0] * 0.67, 0.74, DU[1] * 0.67];
    const glow = detailed ? [0.55, 0.62, 0.5] : undefined;
    b.quad(b0, b1, t1, t0, GREEN_GLASS, { out, emissive: glow });
    b.tri(b0, t0, A(c + 0.12, wa, yl), GREEN_GLASS, { out: [-DW[0], 0, -DW[1]], emissive: glow });
    b.tri(b1, A(c + 0.12, wb, yl), t1, GREEN_GLASS, { out: [DW[0], 0, DW[1]], emissive: glow });
    if (detailed) {
      // glazing bars and the exposed wall of the block above, glazed behind the greenhouse
      const n = Math.max(2, Math.round((wb - wa) / 4));
      for (let k = 0; k <= n; k++) {
        const w = wa + ((wb - wa) * k) / n;
        b.beam(A(c + run - 0.02, w, yl + 0.06), A(c + 0.14, w, yh + 0.06), 0.09, 0.09, 0xe8ebec);
      }
      const ya = lo.top + 0.3;
      const yb = up.top - 0.8;
      if (yb - ya > 1.4) {
        const pa = P([c, w0 + 0.5]); // a on the left seen from downhill: the face looks down the hill (bearing 140)
        const pc = P([c, w1 - 0.5]);
        b.windowWall(pa, pc, ya, yb, GLASS, { style: 'curtain', cols: Math.round((w1 - w0) / 3), rows: Math.max(1, Math.round((yb - ya) / 3.4)), lit: 0.7, seed: 90 + i });
      }
      b.light(...A(c + 2, (wa + wb) / 2, yl + 1.5), [0.8, 0.95, 0.75], 6);
    }
  }
  // taller glazed atrium over the middle (LiDAR part 161, 27.2 m)
  const at = P([-18, -10]);
  const atTop = T[1].top + 5.5;
  b.box(at[0], T[1].top - 0.5, at[1], 16, atTop - T[1].top + 0.5, 16, GREEN_GLASS, { rotY: -(50 - 90) * DEG, top: 0xdfe3e4, emissive: detailed ? [0.5, 0.56, 0.48] : undefined });

  if (detailed) {
    // DOUGLAS COLLEGE on the Royal Avenue face (u = -55, faces bearing 320)
    const a = P([-55, 8]);
    const c = P([-55, -46]);
    addTextOnWall(b, 'DOUGLAS COLLEGE', a, c, { y: T[0].top - 2.2, height: 1.6, depth: 0.2, proud: 0.12, color: 0xf3f1ea, sideColor: 0xc9c5bb, glow: [0.95, 0.92, 0.85] });
    const s = P([SIGN.u, SIGN.w]);
    signWall(b, g, s[0], s[1], 320, [
      { text: 'DOUGLAS', height: 0.85, gap: 0.4 },
      { text: 'COLLEGE', height: 0.85 },
    ], { len: SIGN.len, h: 2.6, t: 0.7, wall: 0x45494e, cap: 0x7a9c3a, band: 0x7a9c3a, plinth: 0x9a958c, back: false });
    for (const [u, w] of [[-66, 4], [-66, -6]]) {
      const p = P([u, w]);
      lamp(b, g, p[0], p[1]);
    }
    [[-64, -1], [-64, 2]].forEach(([u, w], i) => {
      const p = P([u, w]);
      flagpole(b, g, p[0], p[1], 10, i ? 0xf2f2ee : 0x7a9c3a, 50);
    });
  }

  b.bakeAO({ ground: 0, height: 8, base: 0.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(groundFn(ctx)(0, 0) * 4));
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const out = [];
  for (const t of terraces(g)) out.push(...polyCollider(t.poly, t.span.lo - 3, t.top));
  const s = P([SIGN.u, SIGN.w]);
  const y = g(s[0], s[1]);
  const hl = SIGN.len / 2 + 0.3;
  const r = 320 * DEG;
  const ux = Math.cos(r);
  const uz = Math.sin(r);
  const fx = Math.sin(r) * 0.6;
  const fz = -Math.cos(r) * 0.6;
  out.push(...polyCollider([[-hl, -1], [hl, -1], [hl, 1], [-hl, 1]].map(([a, f]) => [s[0] + ux * a + fx * f, s[1] + uz * a + fz * f]), y - 2, y + 3));
  return out;
}

export const beacon = { x: 0, y: 30, z: 0 };
