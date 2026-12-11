// Granville Street Bridge (1954): the long, flat, eight-lane high-level crossing of False Creek. About
// 2,600 triangles, far LOD about 300.
//
// The DECK, its piers and barriers are drawn by the roads system; this model adds the character: the
// continuous steel deck trusses under the main spans over False Creek and Granville Island, the
// concrete pier caps they bear on, and the rows of tall lamp standards along both edges.
// Everything sits on the real deck read from the road data (kit.bridgeDeck); without road data
// (viewer, ?only=landmarks) a plain deck is drawn too.
//
// DATA NOTE: data/landmarks.json gives this bridge orientation 37 deg, but the main span road (the
// 21.75 m "Granville Bridge" edge from Granville Island to the north shore, and the reference sheet)
// runs at 44.7 deg. The module therefore exports its own bearing and hands it to bridgeDeck, so the
// deck search corridor follows the real road.
//
// Frame: `yaw` = 44.7 deg: local -Z runs along the bridge towards downtown, +X to the right.
// Station s = metres from the landmark point towards the north: z = -s.
import { Builder, bridgeDeck } from '../kit.js';

export const id = 'granville_bridge';
const BEARING = (44.7 * Math.PI) / 180;
export const yaw = BEARING;

const STEEL = 0x6d7a76;
const STEEL_DARK = 0x505c58;
const CONCRETE = 0xb9b4a8;
const ASPHALT = 0x3d3f43;
const POLE = 0x7c8388;
const LAMP = [1.0, 0.84, 0.58];

const LENGTH = 660; // m of axis searched for the deck (main edge s = -333..220)
const CORRIDOR = 18; // keeps the ramps out of the deck search
const SLAB_OUT = 2.3;
const PIERS = [-150, -62, 25, 112, 200]; // truss bearings over False Creek and Granville Island
const TRUSS_D = 7.5; // deck truss depth below the slab
const LAMP_STEP = 34;
const LAMP_S = [-325, 212];
const LAMP_H = 11;

function deckOf(ctx, fallback) {
  const c = { ...ctx, landmark: { ...ctx.landmark, yaw: BEARING } };
  return bridgeDeck(c, { names: ['granville'], length: LENGTH, corridor: CORRIDOR, fallbackWidth: 21.75, fallbackY: fallback });
}

function layout(ctx) {
  const sea = -ctx.groundY;
  const deck = deckOf(ctx, (s) => sea + 28 - Math.max(0, -s - 260) * 0.05);
  const half = deck.width / 2 + SLAB_OUT;
  const C = (s) => deck.at(s);
  const P = (s, off, y) => [C(s).x + off, y, -s];
  return { deck, sea, half, C, P };
}

function construct(ctx, far) {
  const L = layout(ctx);
  const { deck, P, C, half } = L;
  const b = new Builder();
  b.ao = false;

  // continuous deck trusses: two planes under the slab edges, cross frames at every panel point
  const tt = half - 2.2;
  const panelsPer = far ? 2 : 6;
  for (let k = 0; k < PIERS.length - 1; k++) {
    const a = PIERS[k];
    const e = PIERS[k + 1];
    for (const side of [-1, 1]) {
      const p0 = P(a, side * tt, C(a).y - 1.05 - TRUSS_D);
      const p1 = P(e, side * tt, C(e).y - 1.05 - TRUSS_D);
      b.truss(p0, p1, TRUSS_D, panelsPer, STEEL, { type: 'warren', verticals: !far, chord: far ? 1.0 : 0.7, web: far ? 0.6 : 0.38 });
    }
    if (!far) {
      for (let i = 1; i < panelsPer; i++) {
        const s = a + ((e - a) * i) / panelsPer;
        const y = C(s).y - 1.05 - TRUSS_D;
        b.beam(P(s, -tt + 0.35, y), P(s, tt - 0.35, y), 0.35, 0.35, STEEL_DARK); // ends at the chords' inner faces
      }
    }
  }
  // pier caps (cross heads) under the trusses: the roads system draws the shafts below
  for (const s of PIERS) {
    const c = C(s);
    const y = c.y - 1.05 - TRUSS_D;
    b.box(c.x, y - 2.4, -s, 2 * tt + 3.2, 2.4, 3.4, CONCRETE, { rotY: 0 });
    if (!far) for (const side of [-1, 1]) b.box(c.x + side * tt, y - 0.05, -s, 1.4, 0.9, 1.6, STEEL_DARK);
  }

  // lamp standards on both edges, arms reaching over the outer lanes
  if (!far) {
    for (let s = LAMP_S[0]; s <= LAMP_S[1]; s += LAMP_STEP) {
      const c = C(s);
      for (const side of [-1, 1]) {
        const x = c.x + side * (half + 0.3);
        b.box(x, c.y - 1.2, -s, 0.34, LAMP_H + 1.2, 0.34, POLE, { top: false, taper: 0.7 });
        b.beam([x, c.y + LAMP_H - 0.2, -s], [x - side * 2.6, c.y + LAMP_H + 0.4, -s], 0.16, 0.16, POLE);
        b.box(x - side * 2.9, c.y + LAMP_H + 0.1, -s, 0.55, 0.3, 1.1, 0xeeeae0, { emissive: LAMP });
        b.light(x - side * 2.9, c.y + LAMP_H - 0.1, -s, LAMP, 3.6);
      }
    }
  } else {
    for (let s = LAMP_S[0]; s <= LAMP_S[1]; s += LAMP_STEP * 2) {
      for (const side of [-1, 1]) b.light(C(s).x + side * (half - 2), C(s).y + LAMP_H, -s, LAMP, 7);
    }
  }

  if (deck.source === 'fallback') {
    const d = [];
    const step = far ? 40 : 20;
    for (let s = -330; s <= 220; s += step) d.push([C(s).x, C(s).y, -s]);
    const drop = far ? 0.4 : 0;
    const inset = far ? 1 : 0;
    b.strip(d, -half + inset, half - inset, -1.0 - drop, -drop, CONCRETE, { top: ASPHALT, caps: true });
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
  const d = deckOf(ctx);
  return d.source + ':' + Math.round(d.coverage * 25);
}

/** discovery marker over the False Creek span */
export const beacon = { x: 0, y: 46, z: -20 };
// no colliders: everything stands outside or under the deck slab, out of reach of traffic
