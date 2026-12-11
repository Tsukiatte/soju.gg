// Shared builder for the girder bridges (Cambie, Knight Street, Oak Street, Arthur Laing).
// Not a landmark module itself (no `id`, not in registry.js): each bridge module calls
// girderBridge(config) and re-exports { build, lod, signature, colliders }.
//
// The DECK slab, its barriers and the generic pier shafts are drawn by the roads system. This file
// adds the character UNDER and BESIDE the real deck: the girders hanging below the slab (concrete
// box girders or steel plate girders, haunched over the main piers), the main river piers, lamp
// standards outside the slab edges with their arms high over the shoulder, and navigation lights.
// Nothing is placed in the lanes. The deck is read with deckModel() from _cable_stayed.js (axis
// fitted to the named road edges, outer slab edges per station, median gap); without road data
// (viewer, far away) it falls back to a straight deck from the config and draws a plain deck too.
//
// Main span: the longest run of stations over water (ground <= WATER_Y under the deck centre) gives
// the channel; the main piers stand `span / 2` either side of its middle (or cfg.mainCenter in the
// fallback). Girders are only drawn where the deck is at least MIN_CLEAR over the ground.
//
// config: {
//   name, names: ['oak street bridge'], length, corridor,
//   fallback: { width, gap, y(s) }, fallbackCenter (s of the main span without road data),
//   girder: { type: 'box' | 'plate', depth, haunch (extra depth at the main piers), haunchLen,
//             count (plate girders per carriageway), color, soffit },
//   span (main span m), pier: { style: 'twin' | 'wall' | 'hammer', color, cap },
//   lamps: { every, h, color, light } | false, nav: true, lodDistance
// }
import { Builder, polyCollider } from '../kit.js';
import { deckModel } from './_cable_stayed.js';

const SLAB_BOTTOM = -1.05; // top of the girders: 5 cm under the roads-system slab (1 m thick)
const OVERHANG = 2.2; // slab cantilever beyond the outer box web (sidewalk + barrier zone)
const WATER_Y = 0.3; // ground at or below this (local, sea at -groundY) counts as channel
const MIN_CLEAR = 3.0; // m of air under the deck before a girder is drawn
const STEP_NEAR = 16;
const STEP_FAR = 48;
const NAV_GREEN = [0.25, 1.0, 0.45];
const NAV_RED = [1.0, 0.12, 0.08];

function smooth(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function groundAt(ctx, D, s, t) {
  const p = D.P(s, t, 0);
  return Math.max(D.sea, ctx.heightAt(p[0], p[2]));
}

const HEADROOM = 4.8; // m kept free under the girders over another road (4.6 + margin)
const BRIDGE_FLAG = 1 << 1;
const _probe = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };

/**
 * cfg.rampCheck: is there another road or sidewalk (not this deck) under the girders at station s within headroom
 * (ramps that merge beside the slab at deck level, streets under the bridge ends)? Needs the live road queries.
 */
function otherRoadUnder(ctx, D, cfg, s, d) {
  const roads = ctx.roads;
  if (!roads || !roads.surfaceAt || D.source === 'fallback') return false;
  const isDeck = (e) => !!(e && e.flags & BRIDGE_FLAG && e.name && cfg.names.some((n) => e.name.toLowerCase().includes(n)));
  const a = D.at(s);
  const limit = a.y + SLAB_BOTTOM - d - HEADROOM;
  for (const [l, r] of pieces(a)) {
    for (let t = l + 0.5; t <= r - 0.49; t += 1) {
      const p = D.P(s, t, 0);
      const w = ctx.toWorld(p[0], p[2]);
      let top = a.y - 0.6 + ctx.groundY;
      for (let k = 0; k < 4; k++) {
        if (!roads.surfaceAt(w[0], w[1], top - 1.2, _probe)) break;
        if (!isDeck(_probe.edge)) {
          if (_probe.y - ctx.groundY > limit) return true;
          break;
        }
        top = _probe.y - 0.3;
      }
    }
  }
  return false;
}

/** main pier stations: around the middle of the longest water run (or the fallback centre) */
function mainPiers(ctx, D, cfg) {
  let c = cfg.fallbackCenter ?? 0;
  if (D.source !== 'fallback' && ctx.world) {
    let best = null;
    let run = null;
    for (const q of D.st) {
      const wet = groundAt(ctx, D, q.s, (q.l + q.r) / 2) <= D.sea + WATER_Y;
      if (wet) {
        if (!run) run = { a: q.s, b: q.s };
        run.b = q.s;
        if (!best || run.b - run.a > best.b - best.a) best = { ...run };
      } else run = null;
    }
    if (best && best.b - best.a >= cfg.span * 0.6) c = (best.a + best.b) / 2;
  }
  c += cfg.mainShift ?? 0;
  return [c - cfg.span / 2, c + cfg.span / 2];
}

function depthAt(cfg, piers, s) {
  const g = cfg.girder;
  let h = 0;
  for (const p of piers) h = Math.max(h, smooth(1 - Math.abs(s - p) / g.haunchLen));
  // the main span itself sags back to the base depth at mid-span
  return g.depth + g.haunch * h;
}

/** carriageway pieces [tl, tr] (outer slab edges) at station a */
function pieces(a) {
  if (a.g && a.g[1] - a.g[0] > 0.8) return [[a.l, a.g[0]], [a.g[1], a.r]];
  return [[a.l, a.r]];
}

/** cross-section polygons (t, y offset from the deck surface) of the girders under one piece */
function sections(cfg, tl, tr, d, far) {
  const g = cfg.girder;
  if (g.type === 'plate') {
    const out = [];
    const n = far ? 2 : g.count ?? 4; // far: only the two fascia girders
    const a = tl + 1.4;
    const b = tr - 1.4;
    for (let i = 0; i < n; i++) {
      const tc = a + ((b - a) * i) / (n - 1);
      out.push([[tc - 0.28, SLAB_BOTTOM], [tc + 0.28, SLAB_BOTTOM], [tc + 0.28, SLAB_BOTTOM - d], [tc - 0.28, SLAB_BOTTOM - d]]);
    }
    return out;
  }
  const w0 = tl + OVERHANG;
  const w1 = tr - OVERHANG;
  const batter = Math.min(d * 0.32, (w1 - w0) * 0.2);
  return [[[w0, SLAB_BOTTOM], [w1, SLAB_BOTTOM], [w1 - batter, SLAB_BOTTOM - d], [w0 + batter, SLAB_BOTTOM - d]]];
}

/** sweep the girder sections between two stations (sides + soffit; tops hide under the slab) */
function sweep(b, D, cfg, s0, s1, a0, a1, d0, d1, far, capStart, capEnd) {
  const p0 = pieces(a0);
  const p1 = pieces(a1);
  const np = Math.min(p0.length, p1.length);
  const rv = [D.right[0], 0, D.right[1]];
  for (let k = 0; k < np; k++) {
    const k0 = p0.length === np ? k : (k === 0 ? 0 : p0.length - 1);
    const k1 = p1.length === np ? k : (k === 0 ? 0 : p1.length - 1);
    const S0 = sections(cfg, p0[k0][0], p0[k0][1], d0, far);
    const S1 = sections(cfg, p1[k1][0], p1[k1][1], d1, far);
    for (let j = 0; j < S0.length; j++) {
      const A = S0[j].map(([t, y]) => D.P(s0, t, a0.y + y));
      const B = S1[j].map(([t, y]) => D.P(s1, t, a1.y + y));
      const n = A.length;
      const ct = S0[j].reduce((u, q) => u + q[0], 0) / n;
      const cy = S0[j].reduce((u, q) => u + q[1], 0) / n;
      for (let i = 0; i < n; i++) {
        const i2 = (i + 1) % n;
        const e0 = S0[j][i];
        const e1 = S0[j][i2];
        if (e0[1] === SLAB_BOTTOM && e1[1] === SLAB_BOTTOM) continue; // top: under the slab
        const mt = (e0[0] + e1[0]) / 2 - ct;
        const my = (e0[1] + e1[1]) / 2 - cy;
        const out = [rv[0] * mt, my, rv[2] * mt];
        const color = my < -0.01 && Math.abs(mt) < 0.01 ? cfg.girder.soffit : cfg.girder.color;
        b.quad(A[i], A[i2], B[i2], B[i], color, { out });
      }
      const fw = [D.fwd[0], 0, D.fwd[1]];
      if (capStart && !far) b.quad(A[0], A[1], A[2], A[3], cfg.girder.color, { out: [-fw[0], 0, -fw[2]] });
      if (capEnd && !far) b.quad(B[0], B[1], B[2], B[3], cfg.girder.color, { out: fw });
    }
  }
}

function pierAt(b, ctx, D, cfg, sP, d, far) {
  const a = D.at(sP);
  const pc = cfg.pier;
  const top = a.y + SLAB_BOTTOM - d + 0.05;
  const ps = pieces(a);
  const tl = ps[0][0] + OVERHANG;
  const tr = ps[ps.length - 1][1] - OVERHANG;
  const g = Math.min(groundAt(ctx, D, sP, tl), groundAt(ctx, D, sP, tr), groundAt(ctx, D, sP, (tl + tr) / 2));
  if (top - g < 3) return [];
  const foot = g - 4;
  const base = D.P(sP, 0, 0);
  const colliders = [];
  const cols = [];
  b.save().translate(base[0], 0, base[2]).rotateY(D.angle);
  // inside this frame: x' = t, z' = -(s - sP)
  const dd = pc.thick ?? 3.2;
  if (pc.style === 'twin') {
    for (const p of ps) {
      for (const t of [p[0] + OVERHANG + 1.6, p[1] - OVERHANG - 1.6]) cols.push([t, 1.9]);
    }
    for (const [t, w] of cols) b.box(t, foot, 0, w, top - foot, dd, pc.color, { taper: [0.96, 1] });
    // waterline footing joining each pair
    b.box((tl + tr) / 2, foot, 0, tr - tl + 1.0, g + 1.6 - foot, dd + 3, pc.cap ?? pc.color);
  } else if (pc.style === 'wall') {
    for (const p of ps) {
      const w = p[1] - p[0] - 2 * OVERHANG - 2.4;
      cols.push([(p[0] + p[1]) / 2, w]);
      b.box((p[0] + p[1]) / 2, foot, 0, w, top - foot, dd, pc.color, { taper: [0.82, 1] });
    }
    b.box((tl + tr) / 2, foot, 0, tr - tl + 2, g + 1.4 - foot, dd + 3, pc.cap ?? pc.color);
  } else {
    // hammerhead: one stout column per carriageway, a cap across all girders
    for (const p of ps) {
      const tc = (p[0] + p[1]) / 2;
      const w = Math.max(3, (p[1] - p[0]) * 0.32);
      cols.push([tc, w]);
      b.box(tc, foot, 0, w, top - 2.6 - foot, dd, pc.color, { taper: [0.9, 1] });
      b.box(tc, top - 2.65, 0, p[1] - p[0] - 2.2, 2.6, dd + 0.6, pc.cap ?? pc.color, { taper: [1, 0.45] });
    }
  }
  b.restore();
  if (!far) {
    // red pier lights for river traffic
    for (const t of [tl, tr]) {
      const p = D.P(sP, t, g + 3);
      b.light(p[0], p[1], p[2], NAV_RED, 2.6);
    }
  }
  for (const [t, w] of cols) {
    const p0 = D.P(sP, t - w / 2, 0);
    const p1 = D.P(sP, t + w / 2, 0);
    const fw = D.fwd;
    const h = dd / 2;
    colliders.push(...polyCollider([
      [p0[0] - fw[0] * h, p0[2] - fw[1] * h], [p1[0] - fw[0] * h, p1[2] - fw[1] * h],
      [p1[0] + fw[0] * h, p1[2] + fw[1] * h], [p0[0] + fw[0] * h, p0[2] + fw[1] * h]], foot, Math.min(top, g + 6)));
  }
  return colliders;
}

function construct(ctx, cfg, far) {
  const D = deckModel(ctx, cfg);
  const b = new Builder();
  b.ao = false;
  const piers = mainPiers(ctx, D, cfg);
  const step = far ? STEP_FAR : STEP_NEAR;
  const ss = [];
  for (let s = D.sMin; s <= D.sMax + 0.01; s += step) ss.push(s);

  // girders, in runs where the deck stands clear of the ground (and, with cfg.rampCheck, of other roads)
  const clear = ss.map((s) => {
    const a = D.at(s);
    if (cfg.rampCheck && otherRoadUnder(ctx, D, cfg, s, depthAt(cfg, piers, s))) return false;
    return a.y - depthAt(cfg, piers, s) - 1.2 > groundAt(ctx, D, s, (a.l + a.r) / 2) + MIN_CLEAR - 3;
  });
  for (let i = 0; i + 1 < ss.length; i++) {
    if (!clear[i] || !clear[i + 1]) continue;
    const a0 = D.at(ss[i]);
    const a1 = D.at(ss[i + 1]);
    sweep(b, D, cfg, ss[i], ss[i + 1], a0, a1, depthAt(cfg, piers, ss[i]), depthAt(cfg, piers, ss[i + 1]), far, i === 0 || !clear[i - 1], i + 2 >= ss.length || !clear[i + 2]);
  }

  // main piers
  for (const sP of piers) pierAt(b, ctx, D, cfg, sP, depthAt(cfg, piers, sP), far);

  // lamp standards outside the slab edges, arms reaching over the shoulder
  const L = cfg.lamps;
  if (L) {
    const every = far ? L.every * 2 : L.every;
    for (let s = D.sMin + every / 2; s < D.sMax; s += every) {
      const a = D.at(s);
      for (const side of L.median && a.g ? [0] : [-1, 1]) {
        if (side === 0) {
          // twin davits on the median barrier
          const tm = (a.g[0] + a.g[1]) / 2;
          const p = D.P(s, tm, a.y);
          if (!far) b.cylinder(p[0], p[1] - 0.2, p[2], 0.17, 0.11, L.h + 0.6, L.color, { n: 4, top: false });
          for (const dir of [-1, 1]) {
            const arm = D.P(s, tm + dir * 2.4, a.y + L.h + 0.5);
            if (!far) b.tube([p[0], p[1] + L.h + 0.3, p[2]], arm, 0.08, L.color, { n: 3 });
            b.light(arm[0], arm[1] - 0.4, arm[2], L.light, far ? 8 : 5.5);
          }
          continue;
        }
        const t = side < 0 ? a.l - 0.45 : a.r + 0.45;
        const p = D.P(s, t, a.y);
        const arm = D.P(s, t - side * 2.4, a.y + L.h + 0.5);
        if (!far) {
          b.cylinder(p[0], p[1] - 1.1, p[2], 0.17, 0.1, L.h + 1.7, L.color, { n: 4, top: false });
          b.tube([p[0], p[1] + L.h + 0.4, p[2]], arm, 0.08, L.color, { n: 3 });
          b.box(arm[0], arm[1] - 0.35, arm[2], 0.5, 0.25, 0.9, 0xe8e4da, { emissive: L.light });
        }
        b.light(arm[0], arm[1] - 0.45, arm[2], L.light, far ? 8 : 5.5);
      }
    }
  }

  // navigation lights under mid-span (green = channel centre)
  if (cfg.nav !== false) {
    const sm = (piers[0] + piers[1]) / 2;
    const a = D.at(sm);
    const d = depthAt(cfg, piers, sm);
    for (const t of [a.l + OVERHANG + 1, a.r - OVERHANG - 1]) {
      const p = D.P(sm, t, a.y + SLAB_BOTTOM - d - 0.4);
      b.light(p[0], p[1], p[2], NAV_GREEN, far ? 6 : 3.5);
    }
  }

  // own plain deck only without road data
  if (D.source === 'fallback') {
    const dstep = far ? 48 : 24;
    const drop = far ? 0.4 : 0;
    const rv = [D.right[0], 0, D.right[1]];
    for (let s = D.sMin; s + dstep <= D.sMax + 0.01; s += dstep) {
      const A = D.at(s);
      const B = D.at(s + dstep);
      const pa = pieces(A);
      const pb = pieces(B);
      for (let k = 0; k < Math.min(pa.length, pb.length); k++) {
        const t0 = D.P(s, pa[k][0], A.y - drop);
        const t1 = D.P(s, pa[k][1], A.y - drop);
        const t2 = D.P(s + dstep, pb[k][1], B.y - drop);
        const t3 = D.P(s + dstep, pb[k][0], B.y - drop);
        b.quad(t0, t1, t2, t3, 0x3d3f43, { out: [0, 1, 0] });
        const lo = (p) => [p[0], p[1] - 1.0, p[2]];
        b.quad(lo(t0), lo(t1), lo(t2), lo(t3), cfg.girder.soffit, { out: [0, -1, 0] });
        b.quad(lo(t1), lo(t2), t2, t1, cfg.girder.color, { out: rv });
        b.quad(lo(t3), lo(t0), t0, t3, cfg.girder.color, { out: [-rv[0], 0, -rv[2]] });
      }
    }
  }
  return b.toObject(far ? cfg.name + ':far' : cfg.name);
}

export function girderBridge(cfg) {
  return {
    build: (ctx) => construct(ctx, cfg, false),
    lod: { distance: cfg.lodDistance ?? 1300, far: (ctx) => construct(ctx, cfg, true) },
    signature(ctx) {
      const D = deckModel(ctx, cfg);
      return D.source + ':' + Math.round(D.coverage * 25) + ':' + (ctx.world ? Math.round(mainPiers(ctx, D, cfg)[0]) : 0);
    },
    colliders(ctx) {
      const D = deckModel(ctx, cfg);
      const piers = mainPiers(ctx, D, cfg);
      const scratch = new Builder();
      const out = [];
      for (const sP of piers) out.push(...pierAt(scratch, ctx, D, cfg, sP, depthAt(cfg, piers, sP), true));
      return out;
    },
  };
}
