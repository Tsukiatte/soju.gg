// Ironworkers Memorial Second Narrows Crossing (1960): the steel cantilever truss over the Second Narrows
// of Burrard Inlet. About 3,000 triangles, far LOD about 600.
//
// The DECK, its approach piers and barriers are drawn by the roads system; this model adds the steel
// that makes the crossing recognisable from both shores: the two cantilever truss planes, highest over
// the two main piers (about 80 m above the water), dipping to the suspended span in the middle of the
// 335 m main span and running down to the deck along the anchor arms; the top lateral bracing over the
// roadway, the massive main piers, red aircraft beacons and lamp standards.
//
// Measured from work/landmark_ref/ironworkers_memorial_bridge.{png,json}: the through-truss section
// (LiDAR 55-63 m above the water on the axis = the top bracing) runs from station s = 170 to 500 m;
// research height 80 m. The bridge carries two carriageways on one deck: the truss planes stand
// outside BOTH of them, measured from the loaded road edges (deckHalf), never inside the lanes.
//
// Frame: `yaw = 'data'` (bearing 179 deg): local -Z runs along the bridge towards the south shore
// (Vancouver), +X to its right. Station s = metres from the landmark point towards the south: z = -s.
import { Builder, bridgeDeck, boxCollider } from '../kit.js';

export const id = 'ironworkers_memorial_bridge';
export const yaw = 'data';

const STEEL = 0x8b9d98;
const STEEL_DARK = 0x66776f;
const CONCRETE = 0xa9a69e;
const ASPHALT = 0x3d3f43;
const BEACON_RED = [1.0, 0.12, 0.08];
const LAMP = [1.0, 0.84, 0.58];

const NAMES = ['ironworkers', 'second narrows'];
const LENGTH = 1300;
const SLAB_OUT = 2.3;
const S_ANCHOR_N = 40; // north end of the truss (anchor arm)
const S_PIER_N = 170; // main piers
const S_PIER_S = 500;
const S_ANCHOR_S = 615;
const SUSP = [270, 400]; // suspended span (shallow truss)
const PEAK_H = 32; // truss top over the main piers, above the deck (about 80 m above the water)
const SUSP_H = 12; // truss height above the deck at the suspended span
const END_H = 4; // ... at the anchor-arm ends
const BELOW = 2.6; // bottom chord below the deck
const PIER_DROP = 9; // bottom chord dips to the pier bearing
const CLEAR = 7; // no bracing over the road below deck + this
const FALLBACK_HALF = 15.5; // outer slab edge when there are no road edges

function deckOf(ctx, sea) {
  return bridgeDeck(ctx, {
    names: NAMES, length: LENGTH, corridor: 40, fallbackWidth: 22,
    fallbackY: sea == null ? undefined : (s) => sea + 19 + Math.max(-0.3, Math.min(0.66, s / 1000)) * 50,
  });
}

/** outer edge of the deck slab (both carriageways) measured from the road edges, local metres */
function deckHalf(ctx, deck) {
  const edges = ctx.roads && ctx.roads.edges;
  if (deck.source !== 'roads' || !edges) return FALLBACK_HALF;
  let half = 0;
  for (const e of edges.values()) {
    if (!(e.flags & 2) || !e.pts) continue;
    const nm = (e.name || '').toLowerCase();
    if (nm && !NAMES.some((n) => nm.includes(n))) continue;
    const p = e.pts;
    for (let i = 0; i < p.length; i += 3) {
      const l = ctx.toLocal(p[i], p[i + 2]);
      const s = -l[1];
      if (s < S_ANCHOR_N - 20 || s > S_ANCHOR_S + 20) continue;
      const off = Math.abs(l[0] - deck.at(s).x);
      if (off > 40) continue;
      half = Math.max(half, off + (e.width || 0) / 2 + SLAB_OUT);
    }
  }
  return half > 6 ? half : FALLBACK_HALF;
}

function layout(ctx) {
  const sea = -ctx.groundY;
  const deck = deckOf(ctx, sea);
  const half = deckHalf(ctx, deck);
  const C = (s) => deck.at(s);
  const P = (s, off, y) => [C(s).x + off, y, -s];
  const peakAt = (s) => C(s).y + PEAK_H;
  /** top chord height at station s */
  const top = (s) => {
    const d = C(s).y;
    const peak = peakAt(s < (S_PIER_N + S_PIER_S) / 2 ? S_PIER_N : S_PIER_S);
    if (s <= S_PIER_N) return d + END_H + (peak - d - END_H) * ((s - S_ANCHOR_N) / (S_PIER_N - S_ANCHOR_N));
    if (s >= S_PIER_S) return d + END_H + (peak - d - END_H) * ((S_ANCHOR_S - s) / (S_ANCHOR_S - S_PIER_S));
    if (s < SUSP[0]) return peak + (d + SUSP_H - peak) * ((s - S_PIER_N) / (SUSP[0] - S_PIER_N));
    if (s > SUSP[1]) return peak + (d + SUSP_H - peak) * ((S_PIER_S - s) / (S_PIER_S - SUSP[1]));
    return d + SUSP_H;
  };
  const bottom = (s) => {
    const d = C(s).y - BELOW;
    const k = Math.max(0, 1 - Math.min(Math.abs(s - S_PIER_N), Math.abs(s - S_PIER_S)) / 45);
    return d - PIER_DROP * k;
  };
  // panel points: anchor arm, main span, anchor arm (always including piers and suspended-span ends)
  const nodes = [];
  const seg = (a, e, n) => {
    for (let i = nodes.length ? 1 : 0; i <= n; i++) nodes.push(a + ((e - a) * i) / n);
  };
  seg(S_ANCHOR_N, S_PIER_N, 6);
  seg(S_PIER_N, SUSP[0], 4);
  seg(SUSP[0], SUSP[1], 6);
  seg(SUSP[1], S_PIER_S, 4);
  seg(S_PIER_S, S_ANCHOR_S, 5);
  return { deck, sea, half, C, P, top, bottom, nodes };
}

function construct(ctx, far) {
  const L = layout(ctx);
  const { deck, P, C, half, top, bottom, nodes } = L;
  const b = new Builder();
  b.ao = false;
  const tt = half + 0.6; // truss planes just outside the slab
  const cw = far ? 1.6 : 1.0;
  const ww = far ? 0.9 : 0.55;
  const step = far ? 2 : 1;
  const ns = [];
  for (let i = 0; i < nodes.length; i += step) ns.push(nodes[i]);
  if (ns[ns.length - 1] !== nodes[nodes.length - 1]) ns.push(nodes[nodes.length - 1]);

  for (const side of [-1, 1]) {
    const x = side * tt;
    const T = (s) => P(s, x, top(s));
    const B = (s) => P(s, x, bottom(s));
    const up = [1, 0, 0];
    for (let i = 0; i < ns.length; i++) {
      const s = ns[i];
      b.beam(B(s), T(s), ww, ww, STEEL, { up });
      if (i === ns.length - 1) continue;
      const s2 = ns[i + 1];
      b.beam(T(s), T(s2), cw, cw, STEEL, { up });
      b.beam(B(s), B(s2), cw, cw, STEEL, { up });
      // diagonals slope down towards the main piers (cantilever pattern)
      const toPierA = Math.abs(s - S_PIER_N) < Math.abs(s - S_PIER_S) ? S_PIER_N : S_PIER_S;
      if ((s + s2) / 2 < toPierA) b.beam(T(s), B(s2), ww, ww, STEEL, { up });
      else b.beam(B(s), T(s2), ww, ww, STEEL, { up });
    }
  }

  // top lateral bracing and portals over the roadway, only where the truss is well above the lanes
  for (let i = 0; i < ns.length; i++) {
    const s = ns[i];
    const y = top(s);
    if (y - C(s).y < CLEAR) continue;
    b.beam(P(s, -tt, y), P(s, tt, y), far ? 0.9 : 0.65, far ? 0.9 : 0.8, STEEL_DARK); // near: 5 cm beyond the 0.55 m posts
    if (!far && i < ns.length - 1 && top(ns[i + 1]) - C(ns[i + 1]).y >= CLEAR) {
      const s2 = ns[i + 1];
      b.beam(P(s, -tt, y), P(s2, tt, top(s2)), 0.35, 0.35, STEEL_DARK);
      b.beam(P(s, tt, y), P(s2, -tt, top(s2)), 0.35, 0.35, STEEL_DARK);
    }
  }
  // bottom lateral struts under the deck at the panel points
  if (!far) for (const s of ns) b.beam(P(s, -tt, bottom(s)), P(s, tt, bottom(s)), 0.45, 0.5, STEEL_DARK); // 5 cm inside the posts

  // main piers: concrete from the water to the truss bearings, red beacons on the peaks
  for (const s of [S_PIER_N, S_PIER_S]) {
    const c = C(s);
    const ground = Math.max(L.sea, ctx.heightAt(c.x, -s));
    const yb = bottom(s) - 0.3;
    b.box(c.x, ground - 4, -s, 2 * tt + 5, yb - ground + 4, 12, CONCRETE, { taper: [0.9, 0.85] });
    for (const side of [-1, 1]) b.light(c.x + side * tt, top(s) + 1.5, -s, BEACON_RED, far ? 9 : 5, { kind: 'blink', period: 2.0, phase: side > 0 ? 0.5 : 0 });
  }

  // lamp standards along the outer barriers
  if (!far) {
    for (let s = -560; s <= 640; s += 50) {
      const c = C(s);
      for (const side of [-1, 1]) {
        // pole inner face 5 cm inside the truss chords' inner faces (tt - cw / 2 = half + 0.1)
        const x = c.x + side * (half + 0.2);
        b.box(x, c.y - 1.1, -s, 0.3, 10.6, 0.3, STEEL_DARK, { top: false });
        b.beam([x, c.y + 9.3, -s], [x - side * 2.2, c.y + 9.7, -s], 0.14, 0.14, STEEL_DARK);
        b.light(x - side * 2.4, c.y + 9.5, -s, LAMP, 3.4);
      }
    }
  } else {
    for (let s = -560; s <= 640; s += 100) for (const side of [-1, 1]) b.light(C(s).x + side * half, C(s).y + 9.5, -s, LAMP, 7);
  }

  if (deck.source === 'fallback') {
    const d = [];
    for (let s = -640; s <= 650; s += far ? 50 : 25) d.push([C(s).x, C(s).y, -s]);
    const drop = far ? 0.4 : 0;
    const inset = far ? 1 : 0;
    b.strip(d, -half + inset, half - inset, -1.0 - drop, -drop, CONCRETE, { top: ASPHALT, caps: true });
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1400,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  const d = deckOf(ctx, null);
  return d.source + ':' + Math.round(d.coverage * 25) + ':' + Math.round(deckHalf(ctx, d));
}

/** discovery marker over the middle of the main span */
export const beacon = { x: 0, y: 95, z: -335 };

export function colliders(ctx) {
  const L = layout(ctx);
  const out = [];
  for (const s of [S_PIER_N, S_PIER_S]) {
    const c = L.C(s);
    const ground = Math.max(L.sea, ctx.heightAt(c.x, -s));
    out.push(...boxCollider(c.x, -s, 2 * (L.half + 0.6) + 5, 12, ground - 4, ground + 6));
  }
  return out;
}
