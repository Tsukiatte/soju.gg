// Placement of the data-driven highway signs (data/signs.json, written by pipeline/signs.py). Pure ES module.
//
// Public surface:
//   SignIndex(records)          spatial index of the sign records: query(minX, minZ, maxX, maxZ) -> record[]
//   roadProbe(edges)            -> (x, z, y) => { gap, roof }   gap = metres to the nearest carriageway or
//                               sidewalk on the same level (negative = on it), roof = metres up to the lowest
//                               deck above (Infinity = open sky)
//   placeDataSigns(st, H)       called by placement.js for every class 0-2 mainline edge: snaps the records
//                               that lie on this edge (position + heading) and pushes their props
//
// Rules: a record belongs to the edge whose centreline passes within MATCH_DIST of it and runs within
// MATCH_DEG of its travel heading. Posts and masts stand SETBACK beyond the carriageway (beyond the sidewalk
// where there is one; on the parapet line of a bridge deck), never on a carriageway, ramp or sidewalk of any
// edge of the block, never in water, never under a deck with less than the sign's height (min 6 m) of headroom.
// When the spot is taken the sign slides along the edge (SLIDE steps). When no slide is free (a ramp or a merge
// lane runs beside the carriageway for longer than the slide range: bridge approaches, long weaving lanes) the
// sign moves sideways instead: beyond that parallel lane (BEYOND steps; a guide panel then hangs over the
// ramp / right lane next to its mast), or to the left edge of a one-way carriageway (the median side, mirrored
// cantilever). It is dropped only when none of these is free.
// Exit direction and advance panels always hang over the lane (cantilever): verge trees and lamp posts cannot
// stand in front of them, and they sit in the driver's line of sight.
// Offline hints of tools/hsg_tune.mjs on a record (things this module cannot see: trees, buildings, lamps, roads
// of other blocks): sl = metres to slide along the carriageway first (negative = towards the approaching
// driver), oh = 1 hang the panel on a cantilever whatever the lane count, off = 1 do not build the sign.
import { guideSpec, smallSpec, SIGN_CLEAR, GROUND_CLEAR } from './signModels.js';

const MATCH_DIST = 8, MATCH_COS = Math.cos((40 * Math.PI) / 180);
const SETBACK = 1.7; // mast / post centre beyond the carriageway edge
const SMALL_SETBACK = 1.5;
const SW_W = 2.0, SW_H = 0.15, DECK_SHELF = 0.25;
const SLIDE = [0, -18, 18, -36, 36, -54, 54, -72, 72];
const MIN_ROOF = 6;
const BEYOND = [3, 6, 9, 12, 15, 18]; // m further out than the normal post line (second pass)
const DECK_GAP = 0.1; // m a post on a deck's parapet line keeps from the deck's own sidewalk / shelf: it stands 0.15 m
// outside it by construction, so a larger value refused every sign on a deck that has a sidewalk
const MAST_KEEP = 0.45; // m between a cantilever mast and the near edge of its panel
const LEG = 1.5; // m every leg on the ground reaches below its base: the ground under the second post of a wide
// panel is not the ground under its centre (cross slopes), and a leg that ends in the air reads as a floating sign
const F = { ONEWAY: 1, BRIDGE: 2, TUNNEL: 4, LINK: 8, SWL: 2048, SWR: 4096, WATER: 32768 };
const LC_SEA = 1, LC_FRESH = 2;

export class SignIndex {
  constructor(records, cell = 512) {
    this.cell = cell;
    this.grid = new Map();
    this.count = records.length;
    for (const r of records) {
      const k = Math.floor(r.x / cell) * 65536 + Math.floor(r.z / cell);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(r);
    }
  }
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    const c = this.cell;
    for (let cx = Math.floor(minX / c); cx <= Math.floor(maxX / c); cx++) {
      for (let cz = Math.floor(minZ / c); cz <= Math.floor(maxZ / c); cz++) {
        const l = this.grid.get(cx * 65536 + cz);
        if (!l) continue;
        for (const r of l) if (r.x >= minX && r.x <= maxX && r.z >= minZ && r.z <= maxZ) out.push(r);
      }
    }
    return out;
  }
}

/** Clearance probe over a fixed edge set (the block's edges). */
export function roadProbe(edges, cell = 48) {
  const grid = new Map();
  const key = (cx, cz) => cx * 65536 + cz;
  const R = 4; // m beyond the carriageway that still counts (sidewalk + margin)
  for (const e of edges) {
    if (!e || !e.pts || e.pts.length < 6) continue;
    const p = e.pts, n = p.length / 3, r = e.width / 2 + R + 1;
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
  const res = { gap: Infinity, roof: Infinity };
  return (x, z, y) => {
    res.gap = Infinity;
    res.roof = Infinity;
    const l = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (!l) return res;
    for (let k = 0; k < l.length; k += 2) {
      const e = l[k], i = l[k + 1], p = e.pts;
      const ax = p[i * 3], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - (ax + dx * t), ez = z - (az + dz * t);
      const d = Math.hypot(ex, ez);
      const hw = e.width / 2;
      if (d > hw + R) continue;
      const ey = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
      const up = ey - y;
      if (up > 2.2) {
        if (d < hw + 1.5 && up < res.roof) res.roof = up; // a deck above
        continue;
      }
      if (up < -3.5) continue; // a road below (we stand on a deck or an embankment)
      const right = ex * -dz + ez * dx > 0;
      const sw = e.flags & (right ? F.SWR : F.SWL) ? SW_W : 0;
      const g = d - hw - sw;
      if (g < res.gap) res.gap = g;
    }
    return res;
  };
}

/** Closest point of the edge polyline to (x, z): { s, d, dx, dz } (unit direction A->B). */
function project(e, x, z) {
  const p = e.pts, n = p.length / 3, cum = e.cum;
  let best = Infinity, bs = 0, bdx = 0, bdz = 1;
  for (let i = 0; i < n - 1; i++) {
    const ax = p[i * 3], az = p[i * 3 + 2], dx = p[i * 3 + 3] - ax, dz = p[i * 3 + 5] - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    let t = ((x - ax) * dx + (z - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) {
      const l = Math.sqrt(l2);
      best = d;
      bs = cum[i] + l * t;
      bdx = dx / l;
      bdz = dz / l;
    }
  }
  return { s: bs, d: best, dx: bdx, dz: bdz };
}

/**
 * st = edge state of placement.js, H = { at, hasSidewalk, yawOf, T, BAND } helpers of placement.js.
 * Returns the number of guide panels placed on this edge.
 */
export function placeDataSigns(st, H) {
  const e = st.e, ctx = st.ctx;
  const p = e.pts, n = p.length / 3;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], z = p[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const recs = ctx.signs.query(minX - MATCH_DIST, minZ - MATCH_DIST, maxX + MATCH_DIST, maxZ + MATCH_DIST, []);
  let guides = 0;
  for (const rec of recs) {
    if (rec.off) continue;
    const q = project(e, rec.x, rec.z);
    if (q.d > MATCH_DIST) continue;
    const h = (rec.h * Math.PI) / 180;
    const dot = Math.sin(h) * q.dx - Math.cos(h) * q.dz;
    if (Math.abs(dot) < MATCH_COS) continue;
    const fwd = dot > 0;
    if (!fwd && st.oneway) continue;
    const lanes = Math.max(1, (fwd ? e.lanesF : e.lanesB) || 0);
    if (!fwd && !e.lanesB) continue;
    // the foot of the perpendicular must lie on this edge (its neighbour owns the record otherwise)
    if ((q.s <= 0.01 || q.s >= e.len - 0.01) && q.d > 2.5) continue;
    if (ctx.signTaken && ctx.signTaken(rec.id, true)) continue;
    let pr = null;
    const s0 = q.s + (fwd ? 1 : -1) * (rec.sl || 0); // hint: slide along the travel direction
    if (rec.k === 'X' || rec.k === 'A' || rec.k === 'B' || rec.k === 'V') pr = placePanel(st, H, rec, s0, fwd, lanes);
    else if (rec.k === 'G') pr = placeGore(st, H, rec, s0, fwd);
    else pr = placeSmall(st, H, rec, s0, fwd);
    if (!pr) continue;
    pr.sid = rec.id;
    pr.sk = rec.k;
    if (ctx.signTaken) ctx.signTaken(rec.id, false);
    if (rec.k === 'X' || rec.k === 'A' || rec.k === 'B') guides++;
  }
  return guides;
}

/** Frame at arclength s for traffic running `fwd`: position, travel direction, driver's right. */
function frame(st, H, s, fwd) {
  const a = H.at(st.e, s);
  const f = fwd ? 1 : -1;
  return { x: a.x, y: a.y, z: a.z, tx: a.dx * f, tz: a.dz * f, rx: -a.dz * f, rz: a.dx * f, side: f };
}

/** Ground height for a post at (x, z) beside road height ry: [base y, drop below the base]. */
function ground(st, x, z, ry, onDeck) {
  if (onDeck) return [ry, 0];
  const ctx = st.ctx;
  const lc = ctx.landclassAt(x, z);
  if (lc === LC_SEA || lc === LC_FRESH) return null;
  const t = ctx.heightAt ? ctx.heightAt(x, z) : ry - 0.25;
  if (!(t === t)) return [ry - 0.2, LEG];
  if (t > ry + 1.5) return [ry + 0.3, LEG]; // cut slope: stand at road level
  if (t < ry - 2.5) return [ry - 0.2, Math.min(14, ry - 0.2 - t) + LEG]; // embankment / viaduct: long legs
  return [t, LEG];
}

const ok = (ctx, x, z, y, gapMin, roofMin) => {
  if (!ctx.probe) return !ctx.carriageway(x, z, y, null);
  const r = ctx.probe(x, z, y);
  return r.gap >= gapMin && r.roof >= roofMin;
};

function push(st, H, t, f, x, y, z, o, c, knock, s) {
  const pr = {
    t, band: H.BAND.NEAR, x, y, z, yaw: H.yawOf(-f.tx, -f.tz), o, ry: f.y, c, knock: !!knock, edge: st.e.id, s, side: f.side,
  };
  st.ctx.out.push(pr);
  return pr;
}

/** Ground for a mast beside a deck: on the neighbour's parapet shelf, else down on the terrain beside it. */
function mastGround(st, x, z, ry, deck, gap) {
  if (!deck) return ground(st, x, z, ry, false);
  if (gap <= 1.0) return [ry, 0];
  const g = ground(st, x, z, ry, false);
  return g && g[1] <= 12 + LEG ? g : null;
}

/**
 * Cantilever at arclength s. extra = m beyond the normal mast line (a parallel ramp lies between), left = mast
 * on the left edge of a one-way carriageway with the arm towards the driver's right.
 */
function cantilever(st, H, rec, spec, s, fwd, extra, left) {
  const ctx = st.ctx, deck = st.deck;
  const f = frame(st, H, s, fwd);
  const sd = left ? -1 : 1;
  const sw = H.hasSidewalk(st, f.side * sd, s) ? SW_W : 0;
  const edge = st.hw + (deck ? (sw ? SW_W : DECK_SHELF) : sw); // from the centreline to where a post may stand (deck: the parapet line)
  const lat = edge + (deck ? 0.15 : SETBACK) + extra;
  const x = f.x + f.rx * lat * sd, z = f.z + f.rz * lat * sd;
  const top = SIGN_CLEAR + spec.h + 1.0;
  const roofMin = Math.max(MIN_ROOF, top);
  let gap = Infinity;
  if (ctx.probe) {
    const r = ctx.probe(x, z, f.y);
    gap = r.gap;
    if (!(r.gap >= (deck ? DECK_GAP : 0.6) && r.roof >= roofMin)) return null;
  } else if (ctx.carriageway(x, z, f.y, null)) return null;
  if (extra && deck && gap > 1.0 && gap < 2.2) return null; // neither on the shelf nor clear of the neighbour's deck edge
  // panel centre, mast frame (+X = towards the driver's left): its far edge 0.15 m inside the carriageway edge,
  // never across the left edge of a one-way carriageway / the centreline of a two-way road when the mast
  // clearance allows a shift. Beyond a parallel ramp the panel hangs next to its mast, over that ramp.
  let cx;
  if (extra) cx = MAST_KEEP + 0.55 + spec.w / 2;
  else {
    const reach = st.oneway ? st.hw * 2 : st.hw; // m of carriageway the panel may cover
    const shift = Math.min(Math.max(0, spec.w - 0.15 - reach), Math.max(0, lat - st.hw + 0.15 - MAST_KEEP));
    cx = lat - st.hw + spec.w / 2 + 0.15 - shift;
  }
  // nothing overhead above the panel either
  const pm = lat - cx;
  if (ctx.probe && ctx.probe(f.x + f.rx * pm * sd, f.z + f.rz * pm * sd, f.y).roof < roofMin) return null;
  const g = mastGround(st, x, z, f.y, deck, gap);
  if (!g) return null;
  const rise = f.y - g[0];
  const panel = { pw: spec.w, ph: spec.h, tabW: spec.tabW, tabH: spec.tabH, face: null, cx: cx * sd };
  const o = { mount: 1, rise, drop: g[1], p: panel, arm: (cx + spec.w / 2 - 0.5) * sd };
  const pr = push(st, H, H.T.HWGUIDE, f, x, g[0], z, o, [0.4, 0.4, 3.2, 0, 0], false, s);
  pr.face = spec;
  return { pr, f, lat, o, top, g };
}

function placePanel(st, H, rec, s0, fwd, lanes) {
  const e = st.e, ctx = st.ctx;
  const spec = guideSpec(rec, rec.k);
  const overheadWanted = rec.k === 'X' || rec.k === 'A' || !!rec.oh;
  for (const ds of SLIDE) {
    const s = s0 + ds;
    if (s < 1 || s > e.len - 1) continue;
    const deck = st.deck;
    if (overheadWanted || deck) {
      const c = cantilever(st, H, rec, spec, s, fwd, 0, false);
      if (!c) continue;
      const { pr, f, lat, o, top, g } = c;
      // gantry with a pull-through panel: one-way carriageway, both masts on free ground, both panels fit
      if (rec.k === 'X' && rec.thru && st.oneway && !deck && lanes >= 3) {
        const span = lat * 2;
        const lx = f.x - f.rx * lat, lz = f.z - f.rz * lat;
        const spec2 = guideSpec(rec.thru, 'P');
        const gl = ground(st, lx, lz, f.y, false);
        const cx1 = lat - st.hw + spec.w / 2 + 0.15;
        if (gl && span <= 34 && spec.w + spec2.w + 2.4 <= span - 2 * (lat - st.hw) && ok(ctx, lx, lz, f.y, 0.6, Math.max(MIN_ROOF, top))) {
          o.mount = 2;
          o.span = span;
          o.p.cx = cx1;
          o.arm = cx1 + spec.w / 2 - 0.5;
          o.drop2 = Math.max(0, g[0] - gl[0]) + gl[1];
          o.p2 = { pw: spec2.w, ph: spec2.h, tabW: 0, tabH: 0, face: null, cx: span - (lat - st.hw) - spec2.w / 2 - 0.6 };
          pr.face2 = spec2;
          pr.c2 = [0.4, 0.4, 3.2, span, 0];
        }
      }
      return pr;
    }
    const f = frame(st, H, s, fwd);
    const sw = H.hasSidewalk(st, f.side, s) ? SW_W : 0;
    const edge = st.hw + sw;
    // two posts on the right verge: the near panel edge 1.2 m clear of the carriageway / sidewalk
    const latC = edge + 1.2 + spec.w / 2;
    const cx = f.x + f.rx * latC, cz = f.z + f.rz * latC;
    const top = GROUND_CLEAR + spec.h + 0.5;
    let free = true;
    for (const u of [-0.5, -0.28, 0, 0.28, 0.5]) {
      if (!ok(ctx, cx + f.rx * spec.w * u, cz + f.rz * spec.w * u, f.y, u === -0.5 ? 0.9 : 0.5, Math.max(MIN_ROOF, top))) free = false;
    }
    if (!free) continue;
    const g = ground(st, cx, cz, f.y, false);
    if (!g) continue;
    const o = { mount: 0, rise: Math.max(0, f.y - g[0]), drop: g[1], p: { pw: spec.w, ph: spec.h, tabW: spec.tabW, tabH: spec.tabH, face: null, cx: 0 } };
    const pr = push(st, H, H.T.HWGUIDE, f, cx, g[0], cz, o, [0.16, 0.16, 3, -spec.w * 0.28, 0], false, s);
    pr.c2 = [0.16, 0.16, 3, spec.w * 0.28, 0];
    pr.face = spec;
    return pr;
  }
  // second pass: a lane runs beside the carriageway over the whole slide range
  for (const ds of SLIDE) {
    const s = s0 + ds;
    if (s < 1 || s > e.len - 1) continue;
    for (const extra of BEYOND) {
      const c = cantilever(st, H, rec, spec, s, fwd, extra, false);
      if (c) return c.pr;
    }
    if (st.oneway) {
      const c = cantilever(st, H, rec, spec, s, fwd, 0, true);
      if (c) return c.pr;
    }
  }
  return null;
}

function smallAt(st, H, rec, s, f, lat, gapMin) {
  const ctx = st.ctx;
  const x = f.x + f.rx * lat, z = f.z + f.rz * lat;
  const spec = smallSpec(rec);
  if (!ok(ctx, x, z, f.y, st.deck ? DECK_GAP : gapMin, MIN_ROOF)) return null;
  const g = ground(st, x, z, f.y, st.deck);
  if (!g) return null;
  const rise = Math.max(0, f.y - g[0]);
  const o = { w: spec.w, h: spec.h, y: rise + 2.1 + spec.h / 2, face: null, alpha: spec.k === 'route' || spec.k === 'merge', drop: g[1] };
  const pr = push(st, H, H.T.HWSIGN, f, x, g[0], z, o, [0.1, 0.1, 2.6, 0, 0], true, s);
  pr.face = spec;
  return pr;
}

function placeSmall(st, H, rec, s0, fwd) {
  const e = st.e;
  for (const ds of SLIDE) {
    const s = s0 + ds * 0.5;
    if (s < 1 || s > e.len - 1) continue;
    const f = frame(st, H, s, fwd);
    const sw = H.hasSidewalk(st, f.side, s) ? SW_W : 0;
    const lat = st.deck ? st.hw + (sw ? SW_W : DECK_SHELF) + 0.15 : st.hw + sw + SMALL_SETBACK;
    const pr = smallAt(st, H, rec, s, f, lat, 0.7);
    if (pr) return pr;
  }
  // second pass (a lane runs beside the carriageway): the left edge of a one-way carriageway, then the ground
  // beyond the parallel lane. Not on decks: nothing to stand on out there.
  if (st.deck) return null;
  for (const ds of SLIDE) {
    const s = s0 + ds * 0.5;
    if (s < 1 || s > e.len - 1) continue;
    const f = frame(st, H, s, fwd);
    if (st.oneway) {
      const swl = H.hasSidewalk(st, -f.side, s) ? SW_W : 0;
      const g = { ...f, rx: -f.rx, rz: -f.rz };
      const pr = smallAt(st, H, rec, s, g, st.hw + swl + SMALL_SETBACK, 0.7);
      if (pr) return pr;
    }
    const sw = H.hasSidewalk(st, f.side, s) ? SW_W : 0;
    for (const extra of BEYOND) {
      const pr = smallAt(st, H, rec, s, f, st.hw + sw + SMALL_SETBACK + extra, 0.7);
      if (pr) return pr;
    }
  }
  return null;
}

/** Gore sign: in the wedge between the mainline and the ramp, at the first spot past the nose that is wide enough. */
function placeGore(st, H, rec, s0, fwd) {
  const e = st.e;
  if (st.deck) return null;
  const dir = fwd ? 1 : -1;
  for (let k = -3; k <= 22; k++) {
    const s = s0 + dir * k * 6;
    if (s < 1 || s > e.len - 1) continue;
    const f = frame(st, H, s, fwd);
    const sd = rec.side < 0 ? -1 : 1; // left exits have their gore on the left
    const g = { ...f, rx: f.rx * sd, rz: f.rz * sd };
    const pr = smallAt(st, H, rec, s, g, st.hw + 1.3, 0.75);
    if (pr) return pr;
  }
  return null;
}
