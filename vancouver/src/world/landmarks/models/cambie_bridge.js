// Cambie Bridge (1985): six-lane prestressed-concrete box-girder bridge over the east end of False
// Creek. Thin config over _girder_bridge.js: smooth light-grey box girder under the real road deck,
// deepened (haunched) over the two river piers of the navigation span, slender twin-column piers,
// lamp standards along both edges, channel lights. The deck itself is the roads system's.
//
// Road data: the bridge edges are named "Cambie Street Bridge" (7.5 m and 10.75 m); the north end
// curves away to the Nelson / Smithe ramps, so only edges within 20 deg of the fitted axis are used
// (deckModel) and the sampled length stops short of the ramps. Main span: the middle of the longest
// run over water (False Creek); span length is an estimate from photos (no drawings at hand).
//
// Deck window: at both ends the bridge edges fork and the "Cambie Street Ramp" (north) and the West 2nd /
// West 1st ramps (south) run beside and under the slab edges, lower than the deck or level with it: the box
// girder cut through their lanes and lamp poles stood in them. deckWindow() hands the shared builder only the
// run of the deck with no other road under the girders within headroom, and the lamp standards are drawn here
// (same design), each one only where its pole stands clear of every other road and sidewalk, merged into the
// builder's mesh (still one body + one sprite batch). Girder depth 2.45 m (+2.75 m haunch: same 5.2 m at the
// main piers as before).
import { Builder, merge } from '../kit.js';
import { girderBridge } from './_girder_bridge.js';
import { deckModel } from './_cable_stayed.js';

export const id = 'cambie_bridge';
export const yaw = 'data';

const CFG = {
  name: id,
  names: ['cambie street bridge'],
  length: 820,
  corridor: 70,
  fallback: { width: 21.5, gap: 0, y: () => 14 },
  fallbackCenter: 0,
  span: 110,
  girder: { type: 'box', depth: 2.45, haunch: 2.75, haunchLen: 50, color: 0xc3c0b8, soffit: 0xa9a69f },
  pier: { style: 'twin', color: 0xbdb9b0, cap: 0x9d9a93, thick: 2.6 },
  lamps: { every: 40, h: 10.5, color: 0x8a9096, light: [1.0, 0.86, 0.62] },
  lodDistance: 1200,
};
const G = girderBridge({ ...CFG, lamps: false });

const BRIDGE_FLAG = 1 << 1;
const HEADROOM = 4.8; // m kept free under the girders and lamp poles over other roads (4.6 + margin)
const SCAN_STEP = 4; // m between scanned deck stations
const LAMP_PAD = 0.4; // m around a lamp pole (r 0.17) that must be free of other roads
const OVERHANG = 2.2; // slab cantilever beyond the box girder webs (as in _girder_bridge.js)
const MIN_COVER = 0.66; // window / sampled length below which the length is cut to the window (builder: 0.6)
const MAX_GAP = 20; // m without deck stations that ends a run (the builder would interpolate across it)

const isDeck = (e) => !!(e && e.flags & BRIDGE_FLAG && e.name && CFG.names.some((n) => e.name.toLowerCase().includes(n)));

let cache = { key: null, win: null };
const probeOut = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };

/** highest road / sidewalk surface (local y) at (s, t) of deck model D, at or below local yTop, that is not this deck */
function below(ctx, D, s, t, yTop) {
  const p = D.P(s, t, 0);
  const w = ctx.toWorld(p[0], p[2]);
  let top = yTop + ctx.groundY;
  for (let k = 0; k < 4; k++) {
    if (!ctx.roads.surfaceAt(w[0], w[1], top - 1.2, probeOut)) return -Infinity;
    if (!isDeck(probeOut.edge)) return probeOut.y - ctx.groundY;
    top = probeOut.y - 0.3;
  }
  return -Infinity;
}

/** another road or sidewalk under the box girders at station s (slab pieces less the overhang) within headroom */
function girderConflict(ctx, D, s) {
  const a = D.at(s);
  const ps = a.g && a.g[1] - a.g[0] > 0.8 ? [[a.l, a.g[0]], [a.g[1], a.r]] : [[a.l, a.r]];
  for (const [l, r] of ps) {
    for (let t = l + OVERHANG - 0.5; t <= r - OVERHANG + 0.51; t += 1) {
      if (below(ctx, D, s, t, a.y - 0.6) > a.y - 1.05 - CFG.girder.depth - HEADROOM) return true;
    }
  }
  return false;
}

/** { ctx, cfg }: ctx whose road edges are this deck's edges cut to stations [lo, hi] of frame D, and the config
 * for it: the full sampled length unless the window covers too little of it for the shared builder's coverage
 * check (it falls back to a deck of its own below 0.6), then the length cut to the window */
function cutCtx(ctx, D, lo, hi) {
  const o = D.P(0, 0, 0);
  const sOf = (wx, wz) => {
    const l = ctx.toLocal(wx, wz);
    return (l[0] - o[0]) * D.fwd[0] + (l[1] - o[2]) * D.fwd[1];
  };
  const edges = new Map();
  let k = 0;
  for (const e of ctx.roads.edges.values()) {
    if (!isDeck(e) || !e.pts) continue;
    const p = e.pts;
    const n = Math.floor(p.length / 3);
    const ss = [];
    for (let i = 0; i < n; i++) ss.push(sOf(p[i * 3], p[i * 3 + 2]));
    const inside = (i) => ss[i] >= lo && ss[i] <= hi;
    // the point where segment i -> j crosses the window edge
    const cross = (i, j) => {
      const lim = (inside(i) ? ss[j] : ss[i]) > hi ? hi : lo;
      const f = Math.min(1, Math.max(0, (lim - ss[i]) / (ss[j] - ss[i] || 1)));
      return [0, 1, 2].map((c) => p[i * 3 + c] + (p[j * 3 + c] - p[i * 3 + c]) * f);
    };
    let cur = [];
    const flush = () => {
      if (cur.length >= 6) edges.set('win' + k++, { id: e.id, name: e.name, flags: e.flags, width: e.width, pts: Float32Array.from(cur), n: cur.length / 3 });
      cur = [];
    };
    for (let i = 0; i < n; i++) {
      if (inside(i)) {
        if (!cur.length && i > 0) cur.push(...cross(i - 1, i));
        cur.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      } else if (cur.length) {
        cur.push(...cross(i - 1, i));
        flush();
      }
    }
    flush();
  }
  const w = Object.create(ctx);
  w.roads = { edges };
  const length = (hi - lo) / CFG.length >= MIN_COVER ? CFG.length : 2 * (Math.max(-lo, hi) + 8);
  return { ctx: w, cfg: { ...CFG, lamps: false, length } };
}

/**
 * Station window [lo, hi] (frame of the full deck model) the shared builder may dress: the longest run with
 * deck data (no interpolation across gaps) and no other road or sidewalk under the girders within headroom.
 * null without road data or without any conflict (then the plain ctx is used).
 */
function deckRange(ctx) {
  const roads = ctx.roads;
  if (!roads || !roads.surfaceAt || !roads.edges) return null;
  const D = deckModel(ctx, CFG);
  if (D.source === 'fallback') return null;
  const key = D.source + ':' + Math.round(D.coverage * 100) + ':' + D.st.length + ':' + roads.edges.size;
  if (cache.key === key) return cache.win;
  const sts = D.st.map((q) => q.s);
  const hasData = (s) => {
    let lo = -Infinity;
    let hi = Infinity;
    for (const q of sts) {
      if (q <= s) lo = q;
      else if (hi === Infinity) hi = q;
    }
    return hi - lo <= MAX_GAP || Math.abs(s - lo) < 0.01;
  };
  let best = null;
  let run = null;
  let any = false;
  for (let s = D.sMin; s <= D.sMax + 0.01; s += SCAN_STEP) {
    if (hasData(s) && !girderConflict(ctx, D, s)) {
      if (!run) run = { lo: s, hi: s };
      run.hi = s;
      if (!best || run.hi - run.lo > best.hi - best.lo) best = { ...run };
    } else {
      any = true;
      run = null;
    }
  }
  const win = any && best && best.hi - best.lo >= CFG.span ? [best.lo - SCAN_STEP / 2, best.hi + SCAN_STEP / 2] : null;
  cache = { key, win };
  return win;
}

/** { ctx, cfg }: the ctx and config the shared builder gets (the plain ones without a window) */
function deckWindow(ctx) {
  const win = deckRange(ctx);
  if (!win) return { ctx, cfg: { ...CFG, lamps: false } };
  return cutCtx(ctx, deckModel(ctx, CFG), win[0], win[1]);
}

/**
 * Lamp standards outside the slab edges with their arms over the shoulder, as the shared builder draws them,
 * but each one only where its pole stands clear of every other road and sidewalk (ramps joining beside the
 * slab at deck level, streets under it within headroom). ctx: the real one (road queries); wctx: the windowed one.
 */
function lamps(ctx, wctx, cfg, far) {
  const D = deckModel(wctx, cfg);
  const L = CFG.lamps;
  const b = new Builder();
  b.ao = false;
  const every = far ? L.every * 2 : L.every;
  const check = !!(ctx.roads && ctx.roads.surfaceAt && D.source !== 'fallback');
  const tOf = (a, side) => (side < 0 ? a.l - 0.45 : a.r + 0.45);
  const free = (s, side) => {
    if (!check) return true;
    const a = D.at(s);
    return ![-LAMP_PAD, 0, LAMP_PAD].some((dt) => below(ctx, D, s, tOf(a, side) + dt, a.y + 1) > a.y - 1.1 - HEADROOM);
  };
  // spacing phase that keeps the most lamp standards (the builder's own phase on ties)
  let phase = every / 2;
  if (check) {
    let most = -1;
    for (let ph = every / 2; ph < every * 1.5 - 0.1; ph += 4) {
      let n = 0;
      for (let s = D.sMin + ph; s < D.sMax; s += every) n += (free(s, -1) ? 1 : 0) + (free(s, 1) ? 1 : 0);
      if (n > most) {
        most = n;
        phase = ph;
      }
    }
  }
  for (let s = D.sMin + phase; s < D.sMax; s += every) {
    const a = D.at(s);
    for (const side of [-1, 1]) {
      const t = tOf(a, side);
      if (!free(s, side)) continue;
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
  return b.toObject('lamps');
}

/** the shared builder's model with the lamps merged into its body / sprite batch (still one mesh + one batch) */
function assemble(ctx, far) {
  const W = deckWindow(ctx);
  const g = girderBridge(W.cfg);
  const obj = far ? g.lod.far(W.ctx) : g.build(W.ctx);
  const add = lamps(ctx, W.ctx, W.cfg, far);
  for (const name of ['body', 'sprites']) {
    const a = obj.getObjectByName(name);
    const b = add.getObjectByName(name);
    if (!b) continue;
    if (!a) {
      obj.add(b);
      continue;
    }
    const merged = merge([a.geometry, b.geometry]);
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    if (name === 'sprites') merged.boundingSphere.radius += 12;
    a.geometry.dispose();
    b.geometry.dispose();
    a.geometry = merged;
  }
  obj.userData.triangles = (obj.userData.triangles || 0) + (add.userData.triangles || 0);
  obj.userData.sprites = (obj.userData.sprites || 0) + (add.userData.sprites || 0);
  return obj;
}

export const build = (ctx) => assemble(ctx, false);
export const lod = { distance: G.lod.distance, far: (ctx) => assemble(ctx, true) };
export function signature(ctx) {
  // the window and the lamp checks need the street blocks around the bridge, not only the deck (bridges.bin)
  const ready = ctx.roads && ctx.roads.readyAround ? ctx.roads.readyAround(ctx.landmark.x, ctx.landmark.z, CFG.length / 2) : false;
  return G.signature(ctx) + ':' + (ready ? 1 : 0);
}
export const colliders = (ctx) => {
  const W = deckWindow(ctx);
  return girderBridge(W.cfg).colliders(W.ctx);
};
export const beacon = { x: 0, y: 26, z: 0 };
