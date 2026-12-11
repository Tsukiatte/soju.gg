// Burrard Street Bridge (1932): art-deco concrete towers and the central steel through truss over the
// mouth of False Creek. About 3,000 triangles, far LOD about 400.
//
// The DECK, its piers and barriers are drawn by the roads system; this model adds what makes the bridge
// recognisable: the two pairs of tall concrete pylons rising from the water at each end of the main span,
// the arched gallery joining each pair over the roadway, stepped art-deco crowns with lanterns, the
// ship's-prow balconies, the steel through truss between the towers, the steel deck trusses of the
// adjacent spans and ornamental lamp standards. Everything is placed on the real deck read from the road
// data (kit.bridgeDeck); without road data (viewer, ?only=landmarks) a plain deck is drawn too.
//
// Measured from work/landmark_ref/burrard_bridge.{png,json}: tower footprints at stations s = 95.0 and
// 196.6 m (centred on the axis, 27 m across), LiDAR tower tops 40-41 m above the water, the main-span
// top bracing 8-10 m over the deck. Research height 42 m.
//
// Frame: `yaw = 'data'` (bearing 64 deg): local -Z runs along the bridge towards downtown (north end),
// +X is to the right of that. Station s = metres from the landmark point towards the north: z = -s.
import { Builder, bridgeDeck, boxCollider } from '../kit.js';

export const id = 'burrard_bridge';
export const yaw = 'data';

const CONCRETE = 0xcbc3b1;
const CONCRETE_DARK = 0xa79f8e;
const STEEL = 0x76857f;
const STEEL_DARK = 0x56635e;
const BRONZE = 0x5a4a32;
const ASPHALT = 0x3d3f43;
const LANTERN = [1.0, 0.82, 0.52];
const LAMP = [1.0, 0.86, 0.62];
const GALLERY_GLOW = [0.75, 0.52, 0.26];

const S_TOWER = [95.0, 196.6]; // tower stations (reference sheet footprints)
const LENGTH = 880; // m of axis searched for the deck (bridge edges run s = -433..433)
const SLAB_OUT = 2.3; // roads-system deck slab beyond the carriageway edge
const TOP_ABOVE_SEA = 42; // pylon crown (research height; LiDAR 40-41 m at the gallery)
const PYLON_W = 4.2; // across the bridge
const PYLON_D = 7.0; // along the bridge
const GAP = 0.4; // pylon inner face beyond the slab edge
const CLEAR = 6.0; // headroom over the deck under the gallery
const TRUSS_H = 8.6; // main-span through truss, above the deck
const DECK_TRUSS_H = 5.5; // side-span deck trusses, below the slab
const LAMP_STEP = 36; // m between lamp standards
const LAMP_H = 8.5;

/** fallback deck profile (local y above the water) when the roads are not loaded */
function fallbackY(sea) {
  return (s) => sea + 28.9 - Math.max(0, Math.abs(s - 110) - 110) * 0.05;
}

function layout(ctx) {
  const sea = -ctx.groundY;
  const deck = bridgeDeck(ctx, { names: ['burrard'], length: LENGTH, corridor: 30, fallbackWidth: 17.5, fallbackY: fallbackY(sea) });
  const half = deck.width / 2 + SLAB_OUT;
  const C = (s) => deck.at(s);
  const P = (s, off, y) => [C(s).x + off, y, -s];
  const tIn = half + GAP; // pylon inner face
  const tC = tIn + PYLON_W / 2; // pylon centre
  return { deck, sea, half, C, P, tIn, tC, top: sea + TOP_ABOVE_SEA };
}

function pylon(b, L, ctx, s, side, far) {
  const c = L.C(s);
  const yd = c.y;
  const ground = Math.max(L.sea, ctx.heightAt(c.x + side * L.tC, -s));
  const x = c.x + side * L.tC;
  const z = -s;
  // pier footing and the shaft from the water to the crown (slight batter)
  b.box(x, ground - 4, z, PYLON_W + 2.4, 5.5, PYLON_D + 2.4, CONCRETE_DARK);
  b.box(x, ground + 1.5, z, PYLON_W + 0.8, yd - 1.5 - ground - 1.5, PYLON_D + 0.8, CONCRETE, { taper: [0.86, 0.9] });
  b.box(x, yd - 1.6, z, PYLON_W, L.top - 3.2 - (yd - 1.6), PYLON_D, CONCRETE);
  // stepped art-deco crown + lantern
  const y1 = L.top - 3.2;
  b.box(x, y1, z, PYLON_W - 0.7, 1.4, PYLON_D - 1.0, CONCRETE);
  b.box(x, y1 + 1.4, z, PYLON_W - 1.5, 1.1, PYLON_D - 2.2, CONCRETE);
  b.box(x, y1 + 2.5, z, 1.3, 0.7, 1.3, BRONZE);
  b.box(x, y1 + 3.2, z, 1.0, 1.3, 1.0, 0xf2dfb4, { emissive: LANTERN });
  b.cylinder(x, y1 + 4.5, z, 0.75, 0, 0.8, BRONZE, { n: 4, phase: Math.PI / 4 });
  b.light(x, y1 + 3.9, z, LANTERN, far ? 7 : 4.2);
  if (far) return;
  // vertical fluting on the outer and end faces (art-deco ribs)
  const xo = x + side * (PYLON_W / 2 + 0.12);
  for (const dz of [-2.2, 0, 2.2]) b.box(xo, yd + 0.6, z + dz, 0.3, y1 - 0.6 - yd - 0.6, 0.55, CONCRETE_DARK);
  for (const e of [-1, 1]) {
    const ze = z + e * (PYLON_D / 2 + 0.12);
    b.box(x, yd + 1.2, ze, 0.6, y1 - yd - 2.0, 0.3, CONCRETE_DARK);
  }
  // ship's-prow balcony on the outer face just below the deck, bronze lamp above it
  const yb = yd - 1.4;
  const xb = x + side * (PYLON_W / 2);
  const prow = [[0, -2.6], [side * 2.4, 0], [0, 2.6]].map(([dx, dz2]) => [xb + dx, z + dz2]);
  b.prism(prow, yb - 1.6, yb, CONCRETE, { top: CONCRETE_DARK });
  b.prism(prow, yb, yb + 1.0, CONCRETE_DARK, { top: CONCRETE, taper: 0.97 });
  b.box(xb + side * 0.9, yb + 1.0, z, 0.22, 2.4, 0.22, BRONZE);
  b.box(xb + side * 0.9, yb + 3.4, z, 0.6, 0.8, 0.6, 0xf2dfb4, { emissive: LAMP });
  b.light(xb + side * 0.9, yb + 3.8, z, LAMP, 2.2);
}

/** arched gallery joining the two pylons of a tower over the roadway */
function gallery(b, L, s, far) {
  const c = L.C(s);
  const yd = c.y;
  const w = L.tIn + 0.3; // reaches into the pylons
  const y0 = yd + CLEAR;
  const yTop = L.top - 3.2 - 0.6;
  const rise = 1.6;
  const n = far ? 4 : 10;
  const poly = [];
  for (let i = 0; i <= n; i++) {
    const u = -1 + (2 * i) / n;
    poly.push([u * w, y0 + rise * (1 - u * u)]);
  }
  poly.push([w, yTop], [-w, yTop]);
  b.save().translate(c.x, 0, -s);
  b.extrudeXY(poly, -PYLON_D / 2 + 0.6, PYLON_D / 2 - 0.6, CONCRETE);
  if (!far) {
    // cornice and a band of small lit openings on both faces
    // top 5 cm under the pylon shaft tops, ends 5 cm short of the gallery ends (all inside the pylons)
    b.box(0, yTop - 0.15, 0, 2 * w - 0.1, 0.7, PYLON_D - 0.4, CONCRETE_DARK);
    for (const e of [-1, 1]) {
      const zf = e * (PYLON_D / 2 - 0.6);
      const a = [-w + 1.5, zf];
      const bb = [w - 1.5, zf];
      b.windowWall(e > 0 ? a : bb, e > 0 ? bb : a, y0 + rise + 0.9, yTop - 0.9, CONCRETE, { cols: 9, rows: 1, style: 'punched', lit: 0.9, night: GALLERY_GLOW });
    }
  }
  b.restore();
}

function construct(ctx, far) {
  const L = layout(ctx);
  const { deck, P, C, half } = L;
  const b = new Builder();
  b.ao = false;
  const [sA, sB] = S_TOWER;

  for (const s of S_TOWER) {
    for (const side of [-1, 1]) pylon(b, L, ctx, s, side, far);
    gallery(b, L, s, far);
  }

  // main span: Pratt through truss each side, just outside the deck slab, with top bracing over the road
  const t0 = sA + PYLON_D / 2 - 0.3;
  const t1 = sB - PYLON_D / 2 + 0.3;
  const tt = half + 0.35;
  const panels = far ? 4 : 10;
  for (const side of [-1, 1]) {
    const p0 = P(t0, side * tt, C(t0).y - 1.0);
    const p1 = P(t1, side * tt, C(t1).y - 1.0);
    b.truss(p0, p1, TRUSS_H + 1.0, panels, STEEL, { type: 'pratt', chord: far ? 0.9 : 0.62, web: far ? 0.5 : 0.32 });
  }
  if (!far) {
    // top lateral bracing (X between portal struts) high over the lanes
    for (let i = 0; i <= panels; i += 2) {
      const s = t0 + ((t1 - t0) * i) / panels;
      const y = C(s).y + TRUSS_H;
      b.beam(P(s, -tt + 0.31, y), P(s, tt - 0.31, y), 0.36, 0.5, STEEL_DARK); // ends at the chords' inner faces
      if (i < panels) {
        const s2 = t0 + ((t1 - t0) * (i + 2)) / panels;
        const y2 = C(s2).y + TRUSS_H;
        b.beam(P(s, -tt, y), P(s2, tt, y2), 0.24, 0.24, STEEL_DARK);
        b.beam(P(s, tt, y), P(s2, -tt, y2), 0.24, 0.24, STEEL_DARK);
      }
    }
  }

  // adjacent spans: steel deck trusses under the slab
  const spans = [[-75, 10], [10, sA - PYLON_D / 2], [sB + PYLON_D / 2, 282]];
  for (const [a, e] of far ? [] : spans) {
    for (const side of [-1, 1]) {
      const off = side * (half - 1.6);
      const p0 = P(a, off, C(a).y - 1.1 - DECK_TRUSS_H);
      const p1 = P(e, off, C(e).y - 1.1 - DECK_TRUSS_H);
      b.truss(p0, p1, DECK_TRUSS_H, far ? 3 : 5, STEEL_DARK, { type: 'warren', verticals: true, chord: far ? 0.8 : 0.55, web: far ? 0.45 : 0.3 });
    }
  }

  // ornamental lamp standards outside the barriers along the whole steel bridge
  if (!far) {
    for (let s = -320; s <= 320; s += LAMP_STEP) {
      if (s > sA - 10 && s < sB + 10) continue; // the towers and the truss light the main span
      const c = C(s);
      for (const side of [-1, 1]) {
        const x = c.x + side * (half + 0.3);
        b.box(x, c.y - 1.1, -s, 0.3, LAMP_H + 1.1, 0.3, STEEL_DARK, { top: false });
        b.beam([x, c.y + LAMP_H, -s], [x - side * 1.4, c.y + LAMP_H + 0.3, -s], 0.14, 0.14, STEEL_DARK);
        b.box(x - side * 1.4, c.y + LAMP_H - 0.1, -s, 0.5, 0.35, 0.7, 0xf2e6c8, { emissive: LAMP });
        b.light(x - side * 1.4, c.y + LAMP_H - 0.3, -s, LAMP, 3.2);
      }
    }
  } else {
    for (let s = -320; s <= 320; s += LAMP_STEP * 3) {
      for (const side of [-1, 1]) b.light(C(s).x + side * (half - 1), C(s).y + LAMP_H, -s, LAMP, 6);
    }
  }

  // no road data: draw a plain deck so the bridge is whole (see lions_gate_bridge.js)
  if (deck.source === 'fallback') {
    const d = [];
    const step = far ? 32 : 16;
    for (let s = -430; s <= 430; s += step) d.push([C(s).x, C(s).y, -s]);
    const drop = far ? 0.4 : 0;
    const inset = far ? 1 : 0;
    b.strip(d, -half + inset, half - inset, -1.0 - drop, -drop, CONCRETE_DARK, { top: ASPHALT, caps: true });
    if (!far) {
      for (const side of [-1, 1]) {
        const e = side * (half - 0.15);
        b.strip(d, Math.min(e, e - side * 0.3), Math.max(e, e - side * 0.3), 0, 1.05, CONCRETE, { faces: 'tlr' });
      }
    }
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1100,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  const d = bridgeDeck(ctx, { names: ['burrard'], length: LENGTH, corridor: 30 });
  return d.source + ':' + Math.round(d.coverage * 25);
}

/** discovery marker over the middle of the main span */
export const beacon = { x: 0, y: 52, z: -146 };

export function colliders(ctx) {
  const L = layout(ctx);
  const out = [];
  for (const s of S_TOWER) {
    const c = L.C(s);
    for (const side of [-1, 1]) {
      const ground = Math.max(L.sea, ctx.heightAt(c.x + side * L.tC, -s));
      out.push(...boxCollider(c.x + side * L.tC, -s, PYLON_W + 0.8, PYLON_D + 0.8, ground - 4, L.top));
    }
  }
  return out;
}
