// Deterministic street-furniture placement. Pure ES module (no three, no DOM): the same edges always give
// the same props for every player; used by src/world/props.js, tools/test_props.mjs and the exporter.
//
// Public surface:
//   T                         prop type ids
//   BAND                      level-of-detail band of a prop (NEAR <= 350 m, CLOSE <= 180 m, SKY always)
//   placeProps(edges, env)    -> Prop[]
//       edges: road edges of one block (ARCHITECTURE 2.4 / 3.3 shape: id, a, b, pts, cls, flags, extra,
//              style, width, lanesF, lanesB, trimA/B, swAL/AR/BL/BR, name, speedKmh; cum/len optional)
//       env:   { heightAt(x, z), landclassAt(x, z), edgesAt(nodeId) -> edges[],          (all optional)
//                carriageway(x, z, y, selfEdge) -> bool, signalOffset(nodeId), approachGroup(nodeId, edge),
//                signs: SignIndex of data/signs.json (highway exit signs, route markers ...: signPlacement.js),
//                probe(x, z, y) -> {gap, roof} (roadProbe), signTaken(recordId, testOnly) -> bool }
//   Prop = { t, band, x, y, z, yaw, o (options of the propMesh model), ry (road surface y at the prop),
//            c: [halfX, halfZ, height, offX, offZ] | null (collider box in the model frame),
//            knock (bool: small prop that can be knocked over), edge (id), s (arclength), side (+1 right, -1 left),
//            light: { hex, x, y, z, px, pz, ax, az, hl, hw } | undefined  (lamp position + light-pool rectangle),
//            text, text2 (street names for the sign text atlas),
//            face, face2 (face specs of data-driven signs for the sign atlas: signModels.js), sid (record id) }
//   carriagewayTester(edges)  -> (x, z, y, selfEdge) => bool   grid test for tools / fallback
import { lampOffset, CAR_STYLES, CAR_COLORS, COL } from '../mesh/propMesh.js';
import { placeDataSigns } from './signPlacement.js';

export const T = Object.freeze({
  LIGHT: 0, SIGNAL: 1, STOP: 2, BLADE: 3, SPEED: 4, ONEWAY: 5, CURVE: 6, GUIDE: 7, BUS: 8, UPOLE: 9, WIRE: 10,
  HYDRANT: 11, MAILBOX: 12, NEWS: 13, BENCH: 14, BIN: 15, RACK: 16, PLANTER: 17, BOLLARD: 18, CONE: 19,
  BARRIER: 20, CHAIN: 21, LOT: 22, BILLBOARD: 23, CRANE: 24, CAR: 25, HWGUIDE: 26, HWSIGN: 27,
});
/** propMesh model name per type (near version) and the cheap far version where one exists. */
export const MODEL_OF = Object.freeze([
  'streetLight', 'signalMast', 'stopSign', 'bladePost', 'speedSign', 'oneWaySign', 'curveSign', 'guideSign', 'busStop',
  'utilityPole', 'wireSpan', 'hydrant', 'mailbox', 'newsBox', 'bench', 'bin', 'bikeRack', 'planter', 'bollard', 'cone',
  'barrier', 'chainFence', 'lotEdge', 'billboard', 'crane', 'parkedCar', 'hwGuide', 'hwSign',
]);
export const FAR_MODEL_OF = Object.freeze({ [T.LIGHT]: 'streetLightFar', [T.SIGNAL]: 'signalMastFar', [T.CAR]: 'parkedCarFar' });
export const BAND = Object.freeze({ NEAR: 0, CLOSE: 1, SKY: 2 });

// Road format bits (ARCHITECTURE 2.4)
const F = { ONEWAY: 1, BRIDGE: 2, TUNNEL: 4, LINK: 8, ROUNDABOUT: 16, JA: 128, JB: 256, DA: 512, DB: 1024, SWL: 2048, SWR: 4096, SIGA: 8192, SIGB: 16384, WATER: 32768 };
const X = { LIT: 4, PARK_L: 8, PARK_R: 16, STOP_A: 32, STOP_B: 64 };
const STYLE_DIVIDED_LEFT = 128;
const LC = { SEA: 1, FRESH: 2, URBAN: 3, RES: 4, GRASS: 5, FOREST: 6, IND: 11 };

// Tunables (metres)
const KERB_SET = 0.62; // pole centre behind the kerb line
const SW_W = 2.0, SW_H = 0.15; // sidewalk strip (roadMesh.js)
const DECK_SHELF = 0.25, PARAPET_H = 1.05, PARAPET_W = 0.3;
const END_CLEAR = 2.5; // nothing closer than this to a junction mouth (beyond the trim)
const POLE_SPACING = 44;
const BUS_SPACING = 300;
// addSide `facing` for models that are long in local X (fences, hedges, jersey barriers): model forward towards
// the road centre, so the long axis runs ALONG the road. (With facing 0 they lay square across the kerb and a
// 12 m chain fence reached 3.6 m into the carriageway.)
const ALONG = 2;
const CAR_GAP = 0.9; // bumper to bumper
const CAR_KERB = 1.1; // car centre from the kerb line
const CAR_JUNCTION_CLEAR = 6; // no parked cars this close to a junction mouth (beyond the trim)
const CAR_LANE = 2.2; // kerb line to the street-side flank of a parked car (CAR_KERB + half a wide car + jitter)
const CAR_MIN_FREE = 5.5; // carriageway that has to stay free beside / between the parked rows (two cars can pass)
const SPEEDS = [30, 40, 50, 60, 70, 80, 90];

// ------------------------------------------------------------------------------------------ helpers
/** Integer hash of (a, b) -> uint32. */
export function h32(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x7f4a7c15) | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}
const rnd = (id, salt) => h32(id, salt) / 4294967296;
function strHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const yawOf = (dx, dz) => Math.atan2(dx, -dz);

function prep(e) {
  if (e.cum && e.len !== undefined) return;
  const p = e.pts, n = p.length / 3;
  const cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
  e.cum = cum;
  e.len = cum[n - 1];
}

const _at = { x: 0, y: 0, z: 0, dx: 0, dz: 1, i: 0 };
/** Point + unit direction (A->B) at arclength s. Returns the shared scratch object. */
function at(e, s) {
  const cum = e.cum, p = e.pts, n = cum.length;
  if (s < 0) s = 0;
  else if (s > e.len) s = e.len;
  let lo = 0, hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  const i3 = lo * 3;
  const l = cum[lo + 1] - cum[lo];
  const t = l > 1e-6 ? (s - cum[lo]) / l : 0;
  let dx = p[i3 + 3] - p[i3], dz = p[i3 + 5] - p[i3 + 2];
  const dl = Math.hypot(dx, dz) || 1;
  _at.x = p[i3] + dx * t;
  _at.y = p[i3 + 1] + (p[i3 + 4] - p[i3 + 1]) * t;
  _at.z = p[i3 + 2] + dz * t;
  _at.dx = dx / dl;
  _at.dz = dz / dl;
  _at.i = lo;
  return _at;
}

/** Road gradient (rise per metre along A->B) around arclength s. */
function slopeAt(e, s, span = 4) {
  const a = Math.max(0, s - span), b = Math.min(e.len, s + span);
  if (b - a < 0.5) return 0;
  const ya = at(e, a).y;
  return (at(e, b).y - ya) / (b - a);
}

/** Grid-accelerated "is (x, z) on a carriageway (other than selfEdge's own)?" test over a fixed edge set. */
export function carriagewayTester(edges, cell = 48) {
  const grid = new Map();
  const key = (cx, cz) => cx * 65536 + cz;
  for (const e of edges) {
    prep(e);
    const p = e.pts, n = p.length / 3, r = e.width / 2 + 1;
    for (let i = 0; i < n - 1; i++) {
      const x0 = Math.floor((Math.min(p[i * 3], p[i * 3 + 3]) - r) / cell), x1 = Math.floor((Math.max(p[i * 3], p[i * 3 + 3]) + r) / cell);
      const z0 = Math.floor((Math.min(p[i * 3 + 2], p[i * 3 + 5]) - r) / cell), z1 = Math.floor((Math.max(p[i * 3 + 2], p[i * 3 + 5]) + r) / cell);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const k = key(cx, cz);
          let l = grid.get(k);
          if (!l) grid.set(k, (l = []));
          l.push(e, i);
        }
      }
    }
  }
  return (x, z, y, self) => {
    const l = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (!l) return false;
    for (let k = 0; k < l.length; k += 2) {
      const e = l[k];
      if (e === self) continue;
      const i = l[k + 1], p = e.pts;
      const ax = p[i * 3], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ez = az + dz * t - z;
      const hw = e.width / 2;
      if (ex * ex + ez * ez >= hw * hw) continue;
      const ey = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
      if (y !== undefined && Math.abs(ey - y) > 3.5) continue; // another level (bridge over / road under)
      return true;
    }
    return false;
  };
}

// ------------------------------------------------------------------------------------- main entry
export function placeProps(edges, env = {}) {
  const out = [];
  const ctx = {
    out,
    heightAt: env.heightAt || null,
    landclassAt: env.landclassAt || (() => LC.URBAN),
    edgesAt: env.edgesAt || (() => null),
    carriageway: env.carriageway || (() => false),
    signalOffset: env.signalOffset || ((id) => h32(id, 1) % 50),
    approachGroup: env.approachGroup || (() => 0),
    allSignals: !!env.allSignals,
    legacyLinear: !!env.legacyLinear,
    signs: env.signs || null,
    probe: env.probe || null,
    signTaken: env.signTaken || null,
  };
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!e || !e.pts || e.pts.length < 6) continue;
    prep(e);
    if (e.len < 1) continue;
    placeEdge(e, ctx);
  }
  return out;
}

/** Per edge working state. */
function edgeState(e, ctx) {
  const flags = e.flags, extra = e.extra || 0;
  const m = at(e, e.len / 2);
  const lc = ctx.landclassAt(m.x, m.z);
  const deck = (flags & (F.BRIDGE | F.WATER)) !== 0;
  return {
    e, ctx, flags, extra, lc, deck,
    tunnel: (flags & F.TUNNEL) !== 0,
    hw: e.width / 2,
    oneway: (flags & F.ONEWAY) !== 0,
    s0: (e.trimA || 0) + END_CLEAR,
    s1: e.len - (e.trimB || 0) - END_CLEAR,
    urban: lc === LC.URBAN || lc === LC.IND,
    kerb: [[], []], // occupied arclength intervals in the furniture zone, per side (0 left, 1 right)
    gaps: [[], []], // intervals parked cars must leave free, per side
  };
}
const si = (side) => (side > 0 ? 1 : 0);
const SIGN_HELP = { at, hasSidewalk, yawOf, T, BAND };
function isFree(list, s, r) {
  for (let i = 0; i < list.length; i += 2) if (s + r > list[i] && s - r < list[i + 1]) return false;
  return true;
}
const take = (list, s, r) => list.push(s - r, s + r);

function hasSidewalk(st, side, s) {
  const e = st.e;
  if (!(st.flags & (side > 0 ? F.SWR : F.SWL))) return false;
  if (st.deck) return true;
  const a = side > 0 ? e.swAR : e.swAL, b = side > 0 ? e.swBR : e.swBL;
  return s >= (a ?? e.trimA ?? 0) && s <= e.len - (b ?? e.trimB ?? 0);
}

/**
 * Add a prop beside the road: `off` metres beyond the kerb line on `side`, at arclength s.
 * `facing`: 0 = model forward along A->B, 1 = against it, 2 = towards the road centre, 3 = away from it.
 * Returns the prop or null when the spot is unusable (water, another carriageway).
 */
function addSide(st, t, band, s, side, off, facing, o, c, knock) {
  const e = st.e, ctx = st.ctx;
  const p = at(e, s);
  const rx = -p.dz * side, rz = p.dx * side; // unit vector from the centreline towards `side`
  const lat = st.hw + off;
  const x = p.x + rx * lat, z = p.z + rz * lat;
  let y;
  if (st.deck) y = p.y + (hasSidewalk(st, side, s) ? SW_H : 0);
  else if (off <= SW_W && hasSidewalk(st, side, s)) y = p.y + SW_H;
  else {
    y = ctx.heightAt ? ctx.heightAt(x, z) : p.y - 0.25;
    if (!(y <= p.y + 1.2 && y >= p.y - 2.5)) y = p.y - 0.2; // cut / embankment right beside the road (or no terrain): stay near road level
    if (!st.deck) {
      const lc = ctx.landclassAt(x, z);
      if (lc === LC.SEA || lc === LC.FRESH) return null;
    }
  }
  if (ctx.carriageway(x, z, p.y, e)) return null;
  let fx, fz;
  if (facing === 0) { fx = p.dx; fz = p.dz; } else if (facing === 1) { fx = -p.dx; fz = -p.dz; } else if (facing === 2) { fx = -rx; fz = -rz; } else { fx = rx; fz = rz; }
  const prop = { t, band, x, y, z, yaw: yawOf(fx, fz), o: o || {}, ry: p.y, c: c || null, knock: !!knock, edge: e.id, s, side, kx: p.x + rx * st.hw, kz: p.z + rz * st.hw };
  ctx.out.push(prop);
  return prop;
}

/**
 * Long props (fences, barriers, lot edges) are only tested at their centre by addSide; on curves and next to
 * side streets their ends reached into a carriageway. Sample the long axis and drop the prop if any sample is on
 * a road (any edge, the own one included) or on water.
 */
function linearClear(st, pr, len) {
  if (!pr) return null;
  const ctx = st.ctx;
  if (ctx.legacyLinear) return pr; // scan tools measure the old behaviour
  const ax = Math.cos(pr.yaw), az = Math.sin(pr.yaw); // model X (the long axis) in world space
  for (const t of LINEAR_SAMPLES) {
    const x = pr.x + ax * len * t, z = pr.z + az * len * t;
    let bad = ctx.carriageway(x, z, pr.ry, null);
    if (!bad && !st.deck) {
      const lc = ctx.landclassAt(x, z);
      bad = lc === LC.SEA || lc === LC.FRESH;
    }
    if (bad) {
      const i = ctx.out.lastIndexOf(pr);
      if (i >= 0) ctx.out.splice(i, 1);
      return null;
    }
  }
  return pr;
}
const LINEAR_SAMPLES = [-0.5, -0.25, 0, 0.25, 0.5];

function placeEdge(e, ctx) {
  const st = edgeState(e, ctx);
  if (st.tunnel) return;
  const cls = e.cls;
  const ramp = cls === 7 || cls === 8 || (st.flags & F.LINK) !== 0;
  const highway = cls <= 1 || cls === 7;
  const roundabout = (st.flags & F.ROUNDABOUT) !== 0;
  if (!st.deck && !ramp && !roundabout) {
    placeSignals(st);
    placeStops(st);
  }
  const poles = !st.deck && !highway && !ramp && wantsUtilityPoles(st);
  if (st.extra & X.LIT) placeLights(st, highway, poles);
  // data-driven highway signs (exit, advance, gore, route, speed, bridge names): on decks too
  const data = ctx.signs && cls <= 2 && !ramp && !roundabout;
  st.guides = data ? placeDataSigns(st, SIGN_HELP) : 0;
  if (st.deck) return;
  if (poles) placeUtilityPoles(st);
  if (ramp || roundabout) return;
  if (highway) {
    placeGuide(st);
    if (!ctx.signs) placeSpeed(st); // with sign data the limits stand where they really change
    return;
  }
  placeBus(st);
  placeHydrant(st);
  placeGuide(st);
  placeSpeed(st);
  placeOneWay(st);
  placeBlade(st);
  placeCurves(st);
  placeFurniture(st);
  placeCars(st);
}

// -------------------------------------------------------------------------------------------- lights
function poleHex(st) {
  return st.lc === LC.URBAN && st.e.cls >= 2 && st.e.cls <= 5 ? COL.poleGreen : COL.galv;
}

function placeLights(st, highway, polesCarryLamps) {
  const e = st.e;
  let spacing, o;
  const arterial = e.cls <= 3 || e.width >= 13;
  if (highway) {
    spacing = 55;
    o = { h: 11.4, arm: 3.1, style: 1 };
  } else if (arterial) {
    spacing = 40;
    o = { h: 9.6, arm: 2.8, style: 0 };
  } else if (e.cls === 6) {
    spacing = 52;
    o = { h: 7.6, arm: 1.6, style: 0 };
  } else {
    if (polesCarryLamps) return; // residential streets with utility poles: the lamps hang on those
    spacing = 42;
    o = { h: 8.7, arm: 2.0, style: 0 };
  }
  o.pole = poleHex(st);
  o.lamp = rnd(e.id, 3) < (arterial ? 0.75 : 0.3) ? COL.led : COL.sodium;
  let a = st.s0 + 1.5, b = st.s1 - 1.5;
  if (st.deck) {
    a = 4;
    b = e.len - 4;
    o = { ...o, h: 8.2, arm: 2.2, style: 0, base: 0, pole: COL.galv };
  }
  const usable = b - a;
  if (usable < 14) {
    if (e.len < 22 || (h32(e.id, 4) & 1)) return;
    a = b = e.len / 2;
  }
  const n = Math.max(1, Math.round(usable / spacing));
  const both = st.deck ? e.width >= 9 : arterial && !st.oneway && e.width >= 15.5;
  const divided = ((e.style || 0) & STYLE_DIVIDED_LEFT) !== 0 || (st.oneway && highway);
  const flip = h32(e.id, 5) & 1;
  for (let k = 0; k < n; k++) {
    const s = n === 1 && usable < 14 ? a : a + ((k + 0.5) * usable) / n;
    const sides = both ? [1, -1] : [divided ? 1 : (k + flip) & 1 ? 1 : -1];
    for (const side of sides) {
      // prefer a side that has a sidewalk on ordinary streets
      let sd = side;
      if (!both && !divided && !st.deck && !hasSidewalk(st, sd, s) && hasSidewalk(st, -sd, s)) sd = -sd;
      const off = st.deck ? (hasSidewalk(st, sd, s) ? SW_W : DECK_SHELF) + PARAPET_W / 2 : KERB_SET;
      if (!st.deck && !isFree(st.kerb[si(sd)], s, 1.2)) continue;
      const pr = addSide(st, T.LIGHT, BAND.NEAR, s, sd, off, 2, o, st.deck ? null : [0.17, 0.17, 3, 0, 0], !st.deck);
      if (!pr) continue;
      if (st.deck) pr.y = pr.ry + PARAPET_H;
      else take(st.kerb[si(sd)], s, 1.2);
      attachLight(pr, o, st.hw, off, e, s);
    }
  }
}

/** Lamp position and light-pool rectangle of a street light prop (model forward = towards the road). */
function attachLight(pr, o, hw, off, e, s) {
  const [fwd, up] = lampOffset(o);
  const fx = Math.sin(pr.yaw), fz = -Math.cos(pr.yaw);
  const reach = Math.min(hw + off, fwd + 3.2); // pool centre: under the lamp, pulled a little into the road
  const p = at(e, s);
  const ax = p.dx, az = p.dz;
  pr.light = {
    hex: o.lamp ?? COL.sodium,
    x: pr.x + fx * fwd, y: pr.y + up, z: pr.z + fz * fwd,
    px: pr.x + fx * reach, pz: pr.z + fz * reach, py: pr.ry,
    ax, az, // along the road (A->B)
    hl: 9.5, hw: Math.min(7.5, hw + 1.0), sl: slopeAt(e, s, 9.5),
  };
  fitPool(pr.light, e, s, hw);
}

/**
 * Fit a light pool to its carriageway: the long axis follows the road profile (the height of the centreline at
 * both ends and in the middle: two flat halves instead of one 19 m plank that dives into a crest or hangs over a
 * dip), and across the road it stops at the kerb lines (v0..v1 in units of the half width): under a sidewalk the
 * pool is 15 cm below the paving and beside a bridge deck it would hang in the air.
 */
function fitPool(l, e, s, hwRoad) {
  const p = at(e, s);
  const c = (l.px - p.x) * -p.dz + (l.pz - p.z) * p.dx; // pool centre, metres left (-) / right (+) of the centreline
  l.py = p.y;
  l.v0 = Math.max(-1, (-hwRoad - c) / l.hw);
  l.v1 = Math.min(1, (hwRoad - c) / l.hw);
  if (!(l.v1 > l.v0)) l.v0 = l.v1 = 0;
  l.ya = at(e, s - l.hl).y;
  l.yb = at(e, s + l.hl).y;
  // beyond the end of the edge (a junction) the profile is unknown: carry the last slope on, capped
  const over = (d) => Math.max(-0.4, Math.min(0.4, l.sl * d));
  if (s - l.hl < 0) l.ya += over(s - l.hl);
  if (s + l.hl > e.len) l.yb += over(s + l.hl - e.len);
}

// -------------------------------------------------------------------------------- signals + stop signs
function crossName(st, nodeId) {
  const list = st.ctx.edgesAt(nodeId);
  if (!list) return '';
  const e = st.e;
  let best = '', bestCls = 99;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o === e || !o.name || o.name === e.name) continue;
    if (o.cls < bestCls) {
      bestCls = o.cls;
      best = o.name;
    }
  }
  return best;
}

/** Travel direction info for the approach that ARRIVES at end (0 = A, 1 = B), or null if nobody arrives there. */
function approach(st, end) {
  const e = st.e;
  const lanes = end ? e.lanesF : e.lanesB;
  if (end === 0 && st.oneway) return null;
  if (!lanes && !(end && st.oneway)) return null;
  return { lanes: Math.max(1, lanes), side: end ? 1 : -1, node: end ? e.b : e.a, trim: (end ? e.trimB : e.trimA) || 0 };
}

// Wide junctions (divided roads, multi-node intersections) are several signalised nodes joined by short edges.
// Such an internal edge is not an approach: its masts would stack on top of the real approach's set.
const SIGNAL_INTERNAL_LEN = 25;
const SIGNAL_MIN_GAP = 6; // no two signal poles closer than this
const SIGNAL_SAME_APPROACH = 25; // masts facing the same way within this radius serve the same approach
const SIGNAL_SAME_COS = Math.cos(Math.PI / 4);

/**
 * Cross-slice / cross-block de-duplication of signal masts. accept(prop, owner) returns false when the mast
 * is within SIGNAL_MIN_GAP of another, or within SIGNAL_SAME_APPROACH of one that faces the same way (45 deg).
 */
export class SignalRegistry {
  constructor() { this.grid = new Map(); }
  static key(cx, cz) { return cx * 65536 + cz; }
  accept(pr, owner) {
    const fx = Math.sin(pr.yaw), fz = -Math.cos(pr.yaw);
    const C = SIGNAL_SAME_APPROACH;
    const cx = Math.floor(pr.x / C), cz = Math.floor(pr.z / C);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.grid.get(SignalRegistry.key(cx + i, cz + j));
      if (!l) continue;
      for (const q of l) {
        const dx = q.x - pr.x, dz = q.z - pr.z, d2 = dx * dx + dz * dz;
        if (d2 < SIGNAL_MIN_GAP * SIGNAL_MIN_GAP) return false;
        if (d2 < C * C && q.fx * fx + q.fz * fz > SIGNAL_SAME_COS) return false;
      }
    }
    const k = SignalRegistry.key(cx, cz);
    let l = this.grid.get(k);
    if (!l) this.grid.set(k, (l = []));
    l.push({ x: pr.x, z: pr.z, fx, fz, owner });
    return true;
  }
  remove(owner) {
    for (const [k, l] of this.grid) {
      const keep = l.filter((q) => q.owner !== owner);
      if (!keep.length) this.grid.delete(k);
      else if (keep.length !== l.length) this.grid.set(k, keep);
    }
  }
}

function placeSignals(st) {
  const e = st.e, ctx = st.ctx;
  const internal = (st.flags & F.SIGA) && (st.flags & F.SIGB) && e.len < SIGNAL_INTERNAL_LEN;
  if (internal && !ctx.allSignals) return; // allSignals: scan tools measure the old behaviour
  for (let end = 0; end < 2; end++) {
    if (!(st.flags & (end ? F.SIGB : F.SIGA))) continue;
    const ap = approach(st, end);
    if (!ap) continue;
    // far right corner of the junction as seen from the arriving driver
    const p = at(e, end ? e.len : 0);
    const dx = end ? p.dx : -p.dx, dz = end ? p.dz : -p.dz; // travel direction at the node
    const rx = -dz, rz = dx;
    const nx = p.x, nz = p.z, ny = p.y;
    const lanesAll = Math.max(1, e.lanesF + e.lanesB);
    const laneW = e.width / lanesAll;
    let mast = null;
    // tries 0-2: far-side right corner; 3-4: near-side right corner before the stop line (wide junctions whose
    // far corner lands on the other carriageway would otherwise get no signal for this approach at all)
    for (let tries = 0; tries < 5 && !mast; tries++) {
      const far = tries < 3;
      const along = far ? ap.trim + 0.4 + tries * 1.6 : -(ap.trim + 1.2 + (tries - 3) * 2.0);
      const lat = far ? st.hw + 0.9 + tries * 1.3 : st.hw + 0.9;
      if (!far && -along > e.len - 2) continue;
      const x = nx + dx * along + rx * lat, z = nz + dz * along + rz * lat;
      const lc = ctx.landclassAt(x, z);
      if (lc === LC.SEA || lc === LC.FRESH) continue;
      if (ctx.carriageway(x, z, ny, null)) continue;
      const arm = Math.max(3.6, Math.min(9.5, lat + (st.oneway ? st.hw : 0) - laneW * 0.5));
      mast = {
        t: T.SIGNAL, band: BAND.NEAR, x, y: ny + SW_H, z, yaw: yawOf(-dx, -dz), ry: ny,
        o: { arm, heads: Math.min(3, ap.lanes), off: ctx.signalOffset(ap.node), group: ctx.approachGroup(ap.node, e), pole: poleHex(st), blade: COL.bladeBlue },
        c: [0.24, 0.24, 3, 0, 0], knock: false, edge: e.id, s: end ? e.len : 0, side: ap.side, node: ap.node,
      };
    }
    if (!mast) continue;
    const cn = crossName(st, ap.node);
    if (cn) mast.text = cn;
    ctx.out.push(mast);
  }
}

function placeStops(st) {
  const e = st.e, ctx = st.ctx;
  for (let end = 0; end < 2; end++) {
    if (!(st.extra & (end ? X.STOP_B : X.STOP_A))) continue;
    if (st.flags & (end ? F.SIGB : F.SIGA)) continue;
    const ap = approach(st, end);
    if (!ap) continue;
    const s = end ? e.len - ap.trim - 0.6 : ap.trim + 0.6;
    if (s < 0 || s > e.len) continue;
    // all-way: every loaded incident edge has a stop sign at this node
    const list = ctx.edgesAt(ap.node);
    let allway = !!list && list.length >= 3;
    if (allway) {
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        const stop = o.a === ap.node ? (o.extra & X.STOP_A) !== 0 : (o.extra & X.STOP_B) !== 0;
        const arrives = o.a === ap.node ? !(o.flags & F.ONEWAY) : true;
        if (arrives && !stop) allway = false;
      }
    }
    const pr = addSide(st, T.STOP, BAND.NEAR, s, ap.side, KERB_SET + 0.1, end ? 1 : 0, { allway }, [0.08, 0.08, 2.5, 0, 0], true);
    if (!pr) continue;
    take(st.kerb[si(ap.side)], s, 1.5);
    if (e.name && e.cls <= 5) {
      pr.text = e.name;
      const cn = crossName(st, ap.node);
      if (cn) pr.text2 = cn;
    }
  }
}

/** Stand-alone street-name blades at junctions that have neither a signal nor a stop sign on this approach. */
function placeBlade(st) {
  const e = st.e, ctx = st.ctx;
  if (!e.name || e.cls > 5) return;
  for (let end = 0; end < 2; end++) {
    if (!(st.flags & (end ? F.JB : F.JA))) continue;
    if (st.flags & (end ? F.SIGB : F.SIGA)) continue;
    if (st.extra & (end ? X.STOP_B : X.STOP_A)) continue;
    const node = end ? e.b : e.a;
    // one post per junction: owned by the lowest-id named edge at the node (hash vote when neighbours are unknown)
    const list = ctx.edgesAt(node);
    let owner = true;
    if (list && list.length > 1) {
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o === e || !o.name || o.cls > 5) continue;
        const sig = o.a === node ? o.flags & F.SIGA : o.flags & F.SIGB;
        const stop = o.a === node ? o.extra & X.STOP_A : o.extra & X.STOP_B;
        if (sig || stop || o.id < e.id) owner = false;
      }
    } else owner = (h32(node, 9) & 3) === 0;
    if (!owner) continue;
    const trim = (end ? e.trimB : e.trimA) || 0;
    const s = end ? e.len - trim - 0.8 : trim + 0.8;
    const side = end ? 1 : -1;
    if (!isFree(st.kerb[si(side)], s, 1.0)) continue;
    const pr = addSide(st, T.BLADE, BAND.NEAR, s, side, KERB_SET, end ? 1 : 0, { blade: st.lc === LC.URBAN && (h32(node, 10) & 3) === 0 ? COL.bladeBlue : COL.bladeGreen }, [0.08, 0.08, 2.5, 0, 0], true);
    if (!pr) continue;
    take(st.kerb[si(side)], s, 1.0);
    pr.text = e.name;
    const cn = crossName(st, node);
    if (cn) pr.text2 = cn;
  }
}

// ---------------------------------------------------------------------------------------- road signs
function placeSpeed(st) {
  const e = st.e;
  if (e.cls > 4 || e.len < 70 || !(e.speedKmh > 0)) return;
  let kmh = SPEEDS[0];
  for (const v of SPEEDS) if (Math.abs(v - e.speedKmh) < Math.abs(kmh - e.speedKmh)) kmh = v;
  for (let end = 0; end < 2; end++) {
    if (end === 1 && st.oneway) continue; // traffic entering at B only exists on two-way edges
    const major = (st.flags & (end ? F.SIGB : F.SIGA)) !== 0;
    if (!(st.flags & (end ? F.JB : F.JA))) continue;
    if (!major && h32(e.id, 20 + end) % 4 !== 0) continue;
    if (major && h32(e.id, 22 + end) % 2 !== 0 && e.cls > 1) continue;
    const s = end ? st.s1 - 16 : st.s0 + 16;
    const side = end ? -1 : 1;
    if (s < st.s0 || s > st.s1 || !isFree(st.kerb[si(side)], s, 1.2)) continue;
    const pr = addSide(st, T.SPEED, BAND.NEAR, s, side, KERB_SET + 0.15, end ? 0 : 1, { kmh }, [0.08, 0.08, 2.5, 0, 0], true);
    if (pr) take(st.kerb[si(side)], s, 1.2);
  }
}

function placeOneWay(st) {
  const e = st.e;
  if (!st.oneway || e.cls < 2 || e.cls > 6 || !(st.flags & F.JA) || e.len < 25) return;
  if (((e.style || 0) & STYLE_DIVIDED_LEFT) !== 0) return; // divided carriageways do not need them
  const s = st.s0 - 1.0;
  // on the right-hand corner, facing the cross-street traffic that comes from the left: arrow points left
  const pr = addSide(st, T.ONEWAY, BAND.NEAR, s, 1, KERB_SET + 0.25, 2, { left: true }, [0.08, 0.08, 2.5, 0, 0], true);
  if (pr) take(st.kerb[1], s, 1.0);
}

/** Overhead guide signs on trunk roads / motorways ahead of ramps and major signalised junctions. */
function placeGuide(st) {
  const e = st.e, ctx = st.ctx;
  if (e.cls > 2 || e.len < 110) return;
  if (st.guides) return; // a data-driven guide sign already stands on this edge
  const span = e.width + 2.6;
  if (span > 26) return;
  for (let end = 0; end < 2; end++) {
    if (end === 0 && st.oneway) continue;
    const node = end ? e.b : e.a;
    const list = ctx.edgesAt(node);
    if (!list || list.length < 3) continue;
    let rampName = null, cross = null;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === e) continue;
      if (o.cls === 7 || o.cls === 8 || o.flags & F.LINK) rampName = o.name || rampName || '';
      else if (o.name && o.name !== e.name && (cross === null || o.cls < cross.cls)) cross = o;
    }
    const signal = (st.flags & (end ? F.SIGB : F.SIGA)) !== 0;
    let text = null;
    // ramps: signed from data/signs.json when it is loaded (exit numbers, destinations: signPlacement.js)
    if (rampName !== null && e.cls <= 1) text = ctx.signs ? null : rampName || (cross && cross.name) || 'EXIT';
    else if (signal && cross && cross.cls <= 3 && e.cls <= 1 && (e.speedKmh || 50) >= 60 && h32(node, 30) % 2 === 0) text = cross.name;
    if (!text) continue;
    const s = end ? st.s1 - 55 : st.s0 + 55;
    if (s < st.s0 + 10 || s > st.s1 - 10) continue;
    // right post beside the arriving carriageway side; the model spans to the driver's left (+X)
    const side = end ? 1 : -1;
    const pr = addSide(st, T.GUIDE, BAND.NEAR, s, side, 1.3, end ? 1 : 0, { span }, [0.3, 0.3, 3, 0, 0], false);
    if (!pr) continue;
    // the far post must stand on free ground too
    const q = at(e, s);
    const lx = q.x + q.dz * side * (st.hw + 1.3), lz = q.z - q.dx * side * (st.hw + 1.3);
    if (ctx.carriageway(lx, lz, q.y, e) || (ctx.probe && (ctx.probe(lx, lz, q.y).gap < 0.3 || ctx.probe(pr.x, pr.z, q.y).gap < 0.3))) {
      ctx.out.pop();
      continue;
    }
    pr.c2 = [0.3, 0.3, 3, span, 0];
    pr.text = text;
    pr.text2 = e.name && e.name !== text ? e.name : rampName !== null ? 'EXIT' : '';
  }
}

function placeBus(st) {
  const e = st.e;
  if (e.cls < 2 || e.cls > 4 || e.len < 45) return;
  if (e.cls === 4 && h32(strHash(e.name || ''), 40) % 3 !== 0) return; // only some collectors carry buses
  for (const side of [1, -1]) {
    if (side < 0 && st.oneway) continue;
    if (rnd(e.id, 41 + si(side)) >= e.len / BUS_SPACING) continue;
    const s = st.s0 + 10 + rnd(e.id, 43 + si(side)) * Math.max(0, st.s1 - st.s0 - 26);
    if (s > st.s1 - 8 || !hasSidewalk(st, side, s) || !isFree(st.kerb[si(side)], s + 3, 5.5)) continue;
    const shelter = rnd(e.id, 45 + si(side)) < 0.65;
    const c = shelter ? [1.9, 0.75, 2.5, 3.0, 0.9] : [0.08, 0.08, 2.5, 0, 0];
    const pr = addSide(st, T.BUS, BAND.NEAR, s, side, 0.5, 2, { shelter, ad: h32(e.id, 46) & 1 }, c, !shelter);
    if (!pr) continue;
    take(st.kerb[si(side)], s + 2.5 * 1, 6);
    take(st.gaps[si(side)], s, 11);
  }
}

function placeHydrant(st) {
  const e = st.e;
  if (e.cls > 5 || e.len < 40 || !(st.lc === LC.URBAN || st.lc === LC.RES || st.lc === LC.IND)) return;
  if (h32(e.id, 50) % 3 !== 0) return;
  const side = h32(e.id, 51) & 1 ? 1 : -1;
  const s = st.s0 + 4 + rnd(e.id, 52) * Math.max(0, st.s1 - st.s0 - 8);
  if (s > st.s1 || !isFree(st.kerb[si(side)], s, 1.2)) return;
  const pr = addSide(st, T.HYDRANT, BAND.CLOSE, s, side, 0.5, 2, {}, [0.17, 0.17, 0.75, 0, 0], true);
  if (!pr) return;
  take(st.kerb[si(side)], s, 1.2);
  take(st.gaps[si(side)], s, 3.5);
}

function placeCurves(st) {
  const e = st.e;
  if (st.urban || e.cls > 5 || e.len < 60 || (e.speedKmh || 50) < 40) return;
  const p = e.pts, n = p.length / 3, cum = e.cum;
  // heading change over a ~35 m window
  let placedF = false, placedB = false;
  for (let i = 1; i < n - 1 && !(placedF && placedB); i++) {
    let j = i;
    while (j < n - 1 && cum[j] - cum[i] < 35) j++;
    if (j >= n - 1 || j === i) break;
    const h0 = Math.atan2(p[i * 3] - p[i * 3 - 3], -(p[i * 3 + 2] - p[i * 3 - 1]));
    const h1 = Math.atan2(p[j * 3 + 3] - p[j * 3], -(p[j * 3 + 5] - p[j * 3 + 2]));
    let d = h1 - h0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) < 0.85) continue;
    if (!placedF) {
      const s = cum[i] - 40;
      if (s > st.s0) {
        const pr = addSide(st, T.CURVE, BAND.NEAR, s, 1, KERB_SET + 0.3, 1, { left: d < 0 }, [0.08, 0.08, 2.5, 0, 0], true);
        if (pr) placedF = true;
      }
    }
    if (!placedB && !st.oneway) {
      const s = cum[j] + 40;
      if (s < st.s1) {
        const pr = addSide(st, T.CURVE, BAND.NEAR, s, -1, KERB_SET + 0.3, 0, { left: d > 0 }, [0.08, 0.08, 2.5, 0, 0], true);
        if (pr) placedB = true;
      }
    }
    i = j;
  }
}

// ------------------------------------------------------------------------------- utility poles + wires
function wantsUtilityPoles(st) {
  const e = st.e;
  if (st.lc !== LC.RES && !(st.lc === LC.IND && e.cls >= 4)) return false;
  if (e.cls === 6) return isBackLane(e, st.ctx) && h32(strHash(e.name || '') ^ (e.a * 7), 60) % 10 < 7; // back lanes: the Vancouver classic
  if (e.cls < 4 || e.cls > 5) return false;
  return h32(strHash(e.name || String(e.id)), 61) % 10 < 4;
}
/**
 * A service road that is a real back lane: straight, longer than LANE_MIN_LEN, and running from street to
 * street (both end nodes touch a cls 3-5 road). Mall parking aisles and ring roads are service roads in
 * residential cells too; they hang off other service roads or bend, and got rows of poles and wires
 * (Lansdowne Centre, Richmond). Without junction data (edgesAt) only the geometry is tested.
 */
const LANE_MIN_LEN = 60;
const LANE_STRAIGHT = 0.97; // chord / length
function isBackLane(e, ctx) {
  if (e.len <= LANE_MIN_LEN) return false;
  const p = e.pts, n = p.length / 3;
  const chord = Math.hypot(p[(n - 1) * 3] - p[0], p[(n - 1) * 3 + 2] - p[2]);
  if (chord / e.len < LANE_STRAIGHT) return false;
  const streetAt = (node) => {
    const list = ctx && ctx.edgesAt ? ctx.edgesAt(node) : null;
    if (!list) return null;
    if (list.length === 2) return true; // the lane only continues (split at a tile border): not a junction
    for (let i = 0; i < list.length; i++) if (list[i] !== e && list[i].cls >= 3 && list[i].cls <= 5) return true;
    return false;
  };
  const a = streetAt(e.a), b = streetAt(e.b);
  return (a === null || a) && (b === null || b);
}
function poleSide(e) {
  return h32(strHash(e.name || String(e.id)), 62) & 1 ? 1 : -1;
}
/** Arclengths of the poles along an edge (first at trimA + 3, last at len - trimB - 3). */
function poleStations(e) {
  const a = (e.trimA || 0) + 3, b = e.len - (e.trimB || 0) - 3;
  if (b - a < 12) return b > a ? [(a + b) / 2] : [];
  const n = Math.max(1, Math.ceil((b - a) / POLE_SPACING));
  const out = [];
  for (let k = 0; k <= n; k++) out.push(a + ((b - a) * k) / n);
  return out;
}
const poleOffset = (e, flags, side) => (e.cls === 6 ? 0.55 : flags & (side > 0 ? F.SWR : F.SWL) ? SW_W + 0.45 : 1.1);

function placeUtilityPoles(st) {
  const e = st.e, ctx = st.ctx;
  const side = poleSide(e);
  const off = poleOffset(e, st.flags, side);
  const stations = poleStations(e);
  const lit = (st.extra & X.LIT) !== 0;
  let prev = null;
  const H = 10.8;
  for (let k = 0; k < stations.length; k++) {
    const s = stations[k];
    const o = { h: H, arms: e.cls === 6 ? 1 : 2, transformer: h32(e.id, 70 + k) % 4 === 0, lamp: lit && (k & 1) === 0 && e.cls !== 6 ? side : 0 };
    // facing 0: cross-arms (model X) across the road; lamp arm towards -side * X ... X axis = right of A->B
    const pr = addSide(st, T.UPOLE, BAND.NEAR, s, side, off, 0, o, [0.2, 0.2, 3, 0, 0], false);
    if (!pr) {
      prev = null;
      continue;
    }
    if (o.lamp) {
      o.lamp = -side; // model +X is the right of A->B; the road lies towards -side
      const rx = Math.cos(pr.yaw), rz = Math.sin(pr.yaw);
      pr.light = {
        hex: COL.sodium, x: pr.x - rx * side * 2.2, y: pr.y + H - 2.3, z: pr.z - rz * side * 2.2,
        px: pr.x - rx * side * Math.min(st.hw + off, 4.5), pz: pr.z - rz * side * Math.min(st.hw + off, 4.5), py: pr.ry,
        ax: Math.sin(pr.yaw), az: -Math.cos(pr.yaw), hl: 9, hw: Math.min(7, st.hw + 1), sl: slopeAt(e, s, 9),
      };
      {
        // the pool's long axis must be the road's A->B direction for fitPool (pole yaw is along the road)
        const q = at(e, s);
        pr.light.ax = q.dx;
        pr.light.az = q.dz;
        fitPool(pr.light, e, s, st.hw);
      }
    }
    if (prev) wire(ctx, prev, pr, H);
    prev = pr;
  }
  // continue the wires across the junction at B to the same street's next edge (first pole of that edge)
  if (prev && st.flags & F.JB) {
    const list = ctx.edgesAt(e.b);
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o === e || o.name !== e.name || o.cls !== e.cls || !e.name) continue;
        prep(o);
        const os = poleStations(o);
        if (!os.length) continue;
        const fromA = o.a === e.b;
        const s = fromA ? os[0] : os[os.length - 1];
        // side of the neighbour in ITS A->B frame keeps the same physical side when it runs on; flip if reversed
        const oside = fromA ? poleSide(o) : -poleSide(o);
        if (oside !== side) continue;
        const q = at(o, s);
        const sd = poleSide(o);
        const lat = o.width / 2 + poleOffset(o, o.flags, sd);
        const x = q.x - q.dz * sd * lat, z = q.z + q.dx * sd * lat;
        if (Math.hypot(x - prev.x, z - prev.z) > 75) continue;
        const y = ctx.heightAt ? ctx.heightAt(x, z) : q.y - 0.25;
        wire(ctx, prev, { x, y: hasFlagSidewalk(o, sd) && poleOffset(o, o.flags, sd) <= SW_W ? q.y + SW_H : y, z }, H);
        break;
      }
    }
  }
}
const hasFlagSidewalk = (e, side) => (e.flags & (side > 0 ? F.SWR : F.SWL)) !== 0;

function wire(ctx, a, b, h) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l = Math.hypot(dx, dz);
  if (l < 4) return;
  ctx.out.push({
    t: T.WIRE, band: BAND.NEAR, x: a.x, y: a.y, z: a.z, yaw: 0, ry: a.y, c: null, knock: false, edge: a.edge, s: a.s, side: a.side,
    o: { dx, dy: b.y - a.y, dz, h, sag: 0.35 + l * 0.014, ax: -dz / l, az: dx / l },
  });
}

// ----------------------------------------------------------------------------------- street furniture
function placeFurniture(st) {
  const e = st.e;
  if (e.cls > 5 || e.cls < 2) return;
  const usable = st.s1 - st.s0;
  if (usable < 16) return;
  if (st.lc === LC.URBAN) {
    // downtown sidewalks: bins, benches, newspaper boxes, bike racks, planters, bollards, mailboxes
    for (const side of [1, -1]) {
      const n = Math.floor(usable / 24);
      for (let k = 0; k < n; k++) {
        const r = h32(e.id, 100 + k * 2 + si(side));
        if (r % 5 === 0) continue;
        const s = st.s0 + 3 + ((k + ((r >>> 8) % 100) / 100) * (usable - 6)) / n;
        if (!hasSidewalk(st, side, s) || !isFree(st.kerb[si(side)], s, 1.6)) continue;
        const kind = (r >>> 16) % 9;
        let pr = null;
        if (kind <= 1) pr = addSide(st, T.BIN, BAND.CLOSE, s, side, 0.6, 2, {}, [0.3, 0.3, 1.0, 0, 0], true);
        else if (kind === 2) pr = addSide(st, T.BENCH, BAND.CLOSE, s, side, 0.85, 2, {}, [0.85, 0.25, 0.9, 0, 0], false);
        else if (kind === 3) {
          const hexes = [0x1c5fb0, 0xd9b21a, 0x2f8a3c, 0xc23a1c];
          for (let j = 0; j < 2 + (r & 1); j++) {
            pr = addSide(st, T.NEWS, BAND.CLOSE, s + j * 0.56, side, 0.55, 2, { hex: hexes[(r + j) & 3] }, [0.24, 0.2, 1.2, 0, 0], true);
          }
        } else if (kind === 4) pr = addSide(st, T.RACK, BAND.CLOSE, s, side, 0.75, 0, {}, [0.85, 0.4, 0.85, 0, 0], false);
        else if (kind === 5) pr = addSide(st, T.PLANTER, BAND.CLOSE, s, side, 0.95, 2, { tree: (r & 2) !== 0 }, [0.65, 0.65, 0.6, 0, 0], false);
        else if (kind === 6) {
          for (let j = 0; j < 3; j++) pr = addSide(st, T.BOLLARD, BAND.CLOSE, s + j * 1.6, side, 0.4, 2, {}, [0.1, 0.1, 0.82, 0, 0], false);
        } else if (kind === 7) pr = addSide(st, T.MAILBOX, BAND.CLOSE, s, side, 0.7, 2, {}, [0.28, 0.25, 1.28, 0, 0], true);
        else pr = addSide(st, T.BIN, BAND.CLOSE, s, side, 0.6, 2, {}, [0.3, 0.3, 1.0, 0, 0], true);
        if (pr) take(st.kerb[si(side)], s + 0.8, 2.4);
      }
    }
    // billboards on arterials
    if (e.cls <= 3 && h32(e.id, 130) % 11 === 0 && usable > 40) {
      const side = h32(e.id, 131) & 1 ? 1 : -1;
      const pr = addSide(st, T.BILLBOARD, BAND.NEAR, st.s0 + usable * 0.5, side, 5.5, side > 0 ? 1 : 0, { ad: h32(e.id, 132) % 3 }, [2.3, 0.25, 4, 0, 0.25], false);
      if (pr) pr.needsFree = 4.2; // dropped at build time when a building stands here
    }
    // construction site with a tower crane (the downtown skyline always has a few)
    if (e.cls <= 4 && h32(e.id, 140) % 61 === 0 && usable > 50) {
      const side = h32(e.id, 141) & 1 ? 1 : -1;
      const s = st.s0 + usable * 0.5;
      const pr = addSide(st, T.CRANE, BAND.SKY, s, side, 11, 0, { h: 58 + (h32(e.id, 142) % 40), jib: 38 + (h32(e.id, 143) % 14) }, [2.4, 2.4, 6, 0, 0], false);
      if (pr) {
        pr.yaw = rnd(e.id, 144) * Math.PI * 2;
        for (let j = -1; j <= 1; j++) linearClear(st, addSide(st, T.CHAIN, BAND.NEAR, s + j * 12, side, SW_W + 0.35, ALONG, { len: 12 }, [6, 0.1, 1.8, 0, 0], false), 12);
        for (let j = 0; j < 4; j++) addSide(st, T.CONE, BAND.CLOSE, s - 16 + j * 10.5, side, 0.3, 0, {}, [0.19, 0.19, 0.7, 0, 0], true);
      }
    }
  } else if (st.lc === LC.IND) {
    // chain-link fence runs and concrete barriers
    const side = h32(e.id, 150) & 1 ? 1 : -1;
    if (h32(e.id, 151) % 3 !== 0) {
      const n = Math.min(5, Math.floor(usable / 12));
      const s0 = st.s0 + 6 + rnd(e.id, 152) * Math.max(0, usable - n * 12 - 6);
      for (let k = 0; k < n; k++) {
        const pr = linearClear(st, addSide(st, T.CHAIN, BAND.NEAR, s0 + k * 12, side, (hasSidewalk(st, side, s0) ? SW_W : 0.8) + 0.6, ALONG, { len: 12 }, [6, 0.1, 1.8, 0, 0], false), 12);
        if (pr) pr.needsFree = 1.0;
      }
    }
    if (h32(e.id, 153) % 4 === 0) {
      const s0 = st.s0 + 4 + rnd(e.id, 154) * Math.max(0, usable - 16);
      for (let k = 0; k < 3; k++) {
        const pr = linearClear(st, addSide(st, T.BARRIER, BAND.NEAR, s0 + k * 3.15, -side, (hasSidewalk(st, -side, s0) ? SW_W : 0.5) + 0.5, ALONG, { len: 3 }, [1.5, 0.3, 0.82, 0, 0], false), 3);
        if (pr) pr.needsFree = 0.8;
      }
    }
  } else if (st.lc === LC.RES && e.cls >= 4) {
    // fences and hedges along some lots (behind the sidewalk), plus the odd mailbox
    for (const side of [1, -1]) {
      const n = Math.floor(usable / 34);
      for (let k = 0; k < n; k++) {
        const r = h32(e.id, 160 + k * 2 + si(side));
        if (r % 3 !== 0) continue;
        const len = 8 + ((r >>> 8) % 5);
        const s = st.s0 + len / 2 + 1 + ((k + ((r >>> 12) % 100) / 100) * Math.max(0, usable - len - 2)) / n;
        const pr = linearClear(st, addSide(st, T.LOT, BAND.NEAR, s, side, (hasFlagSidewalk(e, side) ? SW_W : 0.9) + 1.5, ALONG, { kind: (r >>> 20) & 1, len, h: 1.2 + ((r >>> 22) % 4) * 0.15 }, null, false), len);
        if (pr) pr.needsFree = 1.2;
      }
    }
    if (h32(e.id, 170) % 9 === 0) {
      const side = h32(e.id, 171) & 1 ? 1 : -1;
      const s = st.s0 + 2;
      if (hasSidewalk(st, side, s) && isFree(st.kerb[si(side)], s, 1)) {
        const pr = addSide(st, T.MAILBOX, BAND.CLOSE, s, side, 0.75, 2, {}, [0.28, 0.25, 1.28, 0, 0], true);
        if (pr) take(st.kerb[si(side)], s, 1);
      }
    }
  }
}

// --------------------------------------------------------------------------------------- parked cars
function placeCars(st) {
  const e = st.e;
  if (e.cls < 2 || e.cls > 5) return;
  const sides = [];
  for (const side of [1, -1]) {
    const tagged = (st.extra & (side > 0 ? X.PARK_R : X.PARK_L)) !== 0;
    // without the tag: only streets wide enough to keep the travel lanes clear
    if (!tagged && !(e.width >= 12 && e.cls >= 3 && hasFlagSidewalk(e, side) && (st.lc === LC.URBAN || st.lc === LC.RES) && h32(e.id, 200 + si(side)) % 100 < 40)) continue;
    if (side < 0 && st.oneway && ((e.style || 0) & STYLE_DIVIDED_LEFT) !== 0) continue; // median side
    sides.push(side);
  }
  // narrow streets (tagged parking on a 7 m lane): give up the left row, then both, rather than box the road in
  while (sides.length && e.width - CAR_LANE * sides.length < CAR_MIN_FREE) sides.pop();
  for (const side of sides) {
    const a = (e.trimA || 0) + CAR_JUNCTION_CLEAR, b = e.len - (e.trimB || 0) - CAR_JUNCTION_CLEAR;
    if (b - a < 6) continue;
    const occupancy = st.lc === LC.RES ? 0.72 : st.lc === LC.URBAN ? 0.6 : 0.4;
    const gaps = st.gaps[si(side)];
    let s = a + rnd(e.id, 210 + si(side)) * 2.5;
    let k = 0;
    // fake driveways on residential streets: a gap every 18..30 m
    let nextDrive = st.lc === LC.RES ? s + 9 + rnd(e.id, 212 + si(side)) * 16 : Infinity;
    while (s < b) {
      const r = h32(e.id, 220 + k * 2 + si(side));
      k++;
      const style = pickStyle(r);
      const len = CAR_STYLES[style].len;
      const c = s + len / 2;
      if (c + len / 2 > b) break;
      if (c + len / 2 > nextDrive) {
        s = nextDrive + 3.6;
        nextDrive = s + 14 + ((r >>> 4) % 14);
        continue;
      }
      if (!isFree(gaps, c, len / 2 + 0.4)) {
        s += 2.2;
        continue;
      }
      if (((r >>> 10) % 1000) / 1000 < occupancy) {
        // parked in the travel direction of its side; nudged and slightly crooked like real parking
        const jitter = (((r >>> 20) % 100) / 100 - 0.5) * 0.24;
        const p = at(e, c);
        const rx = -p.dz * side, rz = p.dx * side;
        const lat = st.hw - CAR_KERB + jitter;
        const x = p.x + rx * lat, z = p.z + rz * lat;
        const fwd = st.oneway ? 1 : side; // right side faces A->B, left side B->A
        const yaw = yawOf(p.dx * fwd, p.dz * fwd) + (((r >>> 26) % 9) - 4) * 0.006;
        const cs = CAR_STYLES[style];
        const py = p.y;
        st.ctx.out.push({
          t: T.CAR, band: BAND.CLOSE, x, y: py, z, yaw, ry: py, edge: e.id, s: c, side, knock: false,
          o: { style, hex: CAR_COLORS[(r >>> 5) % CAR_COLORS.length] },
          tilt: slopeAt(e, c, len / 2) * fwd,
          c: [cs.w / 2, cs.len / 2, cs.roof, 0, 0],
          // fewer cars downtown at night: the system drops props with nightOut when it builds a cell at night
          nightOut: st.lc === LC.URBAN && ((r >>> 14) & 3) < 2,
        });
      }
      s = c + len / 2 + CAR_GAP + ((r >>> 17) % 5) * 0.12;
    }
  }
}
function pickStyle(r) {
  const v = r % 100;
  return v < 34 ? 0 : v < 50 ? 1 : v < 76 ? 2 : v < 86 ? 3 : v < 92 ? 4 : 5;
}
