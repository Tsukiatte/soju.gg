// Queensborough Bridge (1960): four-lane high-level steel bridge (Hwy 91A) over the North Arm of
// the Fraser from New Westminster to Queensborough. Green steel deck trusses under the steep
// approaches and a through tied arch over the crest of the main span (per the research notes).
//
// The DECK is the roads system's (edges "Highway 91A", flagged bridge). This module reads it with
// deckModel() from _cable_stayed.js and adds, all outside or under the slab: two arch ribs just
// outside the slab edges over the deck crest, tie girders along the slab edges, hangers, top
// bracing only where the ribs are at least CLEAR_TOP over the road, Warren deck trusses under the
// approach spans, lamp standards. Without road data it draws a straight humped deck itself.
//
// Main span: centred on the highest deck station (the crest), SPAN long; the arch rise is an
// estimate from photos.
import { Builder } from '../kit.js';
import { deckModel } from './_cable_stayed.js';

export const id = 'queensborough_bridge';
export const yaw = 'data';

const GREEN = 0x5b775c;
const GREEN_DARK = 0x465d48;
const CONCRETE = 0xaba79e;
const LAMP_POLE = 0x6f777c;
const LAMP = [1.0, 0.82, 0.55];
const SPAN = 132; // arch span (m)
const RISE = 24; // rib crown above the deck at mid-span
const RIB_OUT = 0.9; // rib centre beyond the slab edge
const CLEAR_TOP = 7.2; // top bracing only where the ribs are this high over the deck
const TRUSS_D = 5.0; // approach deck truss depth under the slab
const TRUSS_PANEL = 12;
const APPROACH_PIER = 60; // m between truss bearings on the approaches
const CFG = {
  names: ['highway 91a'],
  length: 900,
  corridor: 45,
  fallback: { width: 17, gap: 0, y: (s) => 38 - Math.abs(s) * 0.07 },
};

function deck(ctx) {
  const D = deckModel(ctx, CFG);
  let crest = 0;
  if (D.source !== 'fallback') {
    let best = -Infinity;
    for (const q of D.st) if (q.y > best + 0.05) { best = q.y; crest = q.s; }
    // centre of the flat crest, not its first station
    const top = D.st.filter((q) => q.y > best - 0.6);
    crest = (top[0].s + top[top.length - 1].s) / 2;
  }
  return { D, crest };
}

function construct(ctx, far) {
  const { D, crest } = deck(ctx);
  const b = new Builder();
  b.ao = false;
  const s0 = crest - SPAN / 2;
  const s1 = crest + SPAN / 2;
  const yd = (s) => D.at(s).y;
  const baseY = Math.min(yd(s0), yd(s1));
  const ribY = (s) => {
    const u = (s - s0) / SPAN;
    return baseY + (yd(crest) + RISE - baseY) * 4 * u * (1 - u);
  };
  const edgeT = (s, side) => {
    const a = D.at(s);
    return side < 0 ? a.l - RIB_OUT : a.r + RIB_OUT;
  };
  const nSeg = far ? 8 : 16;
  const rib = (side, s) => D.P(s, edgeT(s, side), ribY(s));

  // arch ribs + tie girders
  for (const side of [-1, 1]) {
    for (let i = 0; i < nSeg; i++) {
      const sa = s0 + (SPAN * i) / nSeg;
      const sb = s0 + (SPAN * (i + 1)) / nSeg;
      b.beam(rib(side, sa), rib(side, sb), 1.3, 1.7, GREEN, { up: [0, 1, 0] });
      const ta = D.P(sa, edgeT(sa, side), yd(sa) - 0.6);
      const tb = D.P(sb, edgeT(sb, side), yd(sb) - 0.6);
      b.beam(ta, tb, 1.1, 1.9, GREEN_DARK, { up: [0, 1, 0] });
    }
    // hangers
    if (!far) {
      for (let s = s0 + 8; s < s1 - 4; s += 8) {
        const top = rib(side, s);
        const bot = D.P(s, edgeT(s, side), yd(s) + 0.3);
        if (top[1] - bot[1] > 1.5) b.tube(bot, [top[0], top[1] - 0.8, top[2]], 0.13, GREEN_DARK, { n: 3 });
      }
    }
  }
  // top lateral bracing between the ribs, only high over the lanes
  const nb = far ? 4 : 8;
  for (let i = 1; i < nb; i++) {
    const s = s0 + (SPAN * i) / nb;
    if (ribY(s) - yd(s) < CLEAR_TOP) continue;
    b.beam(rib(-1, s), rib(1, s), 0.7, 0.9, GREEN_DARK, { up: [0, 1, 0] });
    if (!far && i + 1 < nb) {
      const s2 = s0 + (SPAN * (i + 1)) / nb;
      if (ribY(s2) - yd(s2) >= CLEAR_TOP) b.beam(rib(-1, s), rib(1, s2), 0.45, 0.5, GREEN_DARK, { up: [0, 1, 0] });
    }
  }
  // arch springing blocks on the main piers (under the deck, outside the slab)
  for (const s of [s0, s1]) {
    const a = D.at(s);
    const p = D.P(s, (a.l + a.r) / 2, 0);
    const g = Math.max(D.sea, ctx.heightAt(p[0], p[2]));
    b.save().translate(p[0], 0, p[2]).rotateY(D.angle);
    b.box(0, g - 4, 0, a.r - a.l + 2 * RIB_OUT + 3, a.y - 1.1 - g + 4, 6, CONCRETE, { taper: [0.9, 1] });
    b.restore();
    b.light(...D.P(s, (a.l + a.r) / 2, g + 3), [1, 0.12, 0.08], far ? 5 : 3);
  }
  // crown beacons
  for (const side of [-1, 1]) {
    const c = rib(side, crest);
    b.light(c[0], c[1] + 1.4, c[2], [1, 0.15, 0.08], far ? 6 : 3.5, { kind: 'blink', period: 2.2 });
  }

  // approach deck trusses: Warren trusses under both slab edges between bearings, where clear
  const piers = [];
  for (let s = s0; s > D.sMin; s -= APPROACH_PIER) piers.unshift(s);
  for (let s = s1; s < D.sMax; s += APPROACH_PIER) piers.push(s);
  const clearAt = (s) => {
    const a = D.at(s);
    const p = D.P(s, (a.l + a.r) / 2, 0);
    return a.y - 1.1 - TRUSS_D - Math.max(D.sea, ctx.heightAt(p[0], p[2]));
  };
  for (let k = 0; k + 1 < piers.length; k++) {
    const a = piers[k];
    const e = piers[k + 1];
    if (a >= s0 - 1 && e <= s1 + 1) continue; // the arch span
    if (far) continue; // sub-pixel beyond the LOD distance: the far version keeps the arch only
    if (clearAt(a) < 1.5 || clearAt(e) < 1.5) continue;
    // short straight pieces (3 panels each) so the chords follow vertical and horizontal curves
    const pieces = far ? 1 : Math.max(1, Math.round((e - a) / (3 * TRUSS_PANEL)));
    for (let j = 0; j < pieces; j++) {
      const sa = a + ((e - a) * j) / pieces;
      const se = a + ((e - a) * (j + 1)) / pieces;
      for (const side of [-1, 1]) {
        const ta = side < 0 ? D.at(sa).l + 1.6 : D.at(sa).r - 1.6;
        const te = side < 0 ? D.at(se).l + 1.6 : D.at(se).r - 1.6;
        const p0 = D.P(sa, ta, yd(sa) - 1.05 - TRUSS_D);
        const p1 = D.P(se, te, yd(se) - 1.05 - TRUSS_D);
        b.truss(p0, p1, TRUSS_D, 3, GREEN, { type: 'warren', verticals: false, chord: far ? 0.9 : 0.6, web: far ? 0.5 : 0.32 });
      }
    }
  }

  // lamp standards on both edges
  const every = far ? 96 : 48;
  for (let s = D.sMin + 20; s < D.sMax - 10; s += every) {
    const a = D.at(s);
    for (const side of [-1, 1]) {
      const t = side < 0 ? a.l - 0.45 : a.r + 0.45;
      if (s > s0 - 2 && s < s1 + 2) continue; // the arch carries no lamp posts
      const p = D.P(s, t, a.y);
      const arm = D.P(s, t - side * 2.3, a.y + 10.5);
      if (!far) {
        b.cylinder(p[0], p[1] - 1.1, p[2], 0.16, 0.1, 11.6, LAMP_POLE, { n: 4, top: false });
        b.tube([p[0], p[1] + 10.3, p[2]], arm, 0.08, LAMP_POLE, { n: 3 });
      }
      b.light(arm[0], arm[1] - 0.45, arm[2], LAMP, far ? 8 : 5.5);
    }
  }
  // the arch floodlit from the tie at night
  if (!far) for (let s = s0 + 16; s < s1; s += 33) for (const side of [-1, 1]) b.light(...D.P(s, edgeT(s, side), yd(s) + 1.2), [0.85, 1.0, 0.8], 2.4);

  if (D.source === 'fallback') {
    const st = far ? 48 : 24;
    for (let s = D.sMin; s + st <= D.sMax + 0.01; s += st) {
      const A = D.at(s);
      const B = D.at(s + st);
      const q = [D.P(s, A.l, A.y), D.P(s, A.r, A.y), D.P(s + st, B.r, B.y), D.P(s + st, B.l, B.y)];
      b.quad(q[0], q[1], q[2], q[3], 0x3d3f43, { out: [0, 1, 0] });
      const lo = (p) => [p[0], p[1] - 1.0, p[2]];
      b.quad(lo(q[0]), lo(q[1]), lo(q[2]), lo(q[3]), CONCRETE, { out: [0, -1, 0] });
      const rv = [D.right[0], 0, D.right[1]];
      b.quad(lo(q[1]), lo(q[2]), q[2], q[1], CONCRETE, { out: rv });
      b.quad(lo(q[3]), lo(q[0]), q[0], q[3], CONCRETE, { out: [-rv[0], 0, -rv[2]] });
    }
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1300, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const { D, crest } = deck(ctx);
  return D.source + ':' + Math.round(D.coverage * 25) + ':' + Math.round(crest);
}

export const beacon = { x: 0, y: 50, z: 0 };
// no colliders: the ribs and ties stand outside the slab barriers, the trusses under the deck
