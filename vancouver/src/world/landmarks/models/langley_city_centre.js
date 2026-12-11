// Langley City centre: Spirit Square, the covered outdoor performance stage in Douglas Park off Douglas Crescent,
// the city's main gathering place for concerts and festivals, with its paved forecourt running down to Douglas
// Crescent (north of the stage). A raised stage under a broad white canopy on steel columns, a back wall, side steps, the paved square
// (OSM pedestrian area), trees, lamps and a double-sided granite name stone SPIRIT SQUARE / DOUGLAS PARK at the
// Douglas Crescent end, and the words SPIRIT SQUARE on the stage's back wall. Outline of the canopy from OSM ("Langley Spirit Square", building=roof, ~18 x 14 m); the stage facing north
// over the square is assumed from the layout of the paving (not verified); the canopy and wall colours are from
// memory / assumed.
// Local metres, world axes, origin = world (15752, 11959). Roads kept clear: Douglas Crescent (north, carriageway
// 11.5 m, its sidewalk strip ends ~61 m north of the origin) and Park Avenue (west): nothing of the model beyond the
// pedestrian area, whose south tip stops 7 m short of the Douglas Crescent sidewalk.
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { groundFn, pave, tree, lamp, monument } from './_ccb_civic.js';

export const id = 'langley_city_centre';

const CANOPY = 0xf1f0ea;
const STEEL = 0x5d646b;
const STAGE = 0x6d5844;
const BACKWALL = 0x8d3b32;
const PAVING = 0xbdb5a6;
const STEP = 0xc4bdb0;
const LETTER_GLOW = [0.95, 0.9, 0.78];
const STAGE_GLOW = [1.0, 0.86, 0.6];

const ROOF = [[-9, 2], [-9, 4], [-7, 6], [-5, 7], [-2, 7], [2, 7], [5, 5], [7, 3], [8, 1], [9, -1], [9, -4], [8, -5],
  [5, -7], [3, -7], [0, -7], [-4, -6], [-6, -4], [-8, -1]];
const ROOF_Y = 7.4;
const ROOF_T = 0.5;
const DECK = { x0: -6.5, x1: 6.5, z0: -3.5, z1: 4.5, h: 1.1 };
const WALL = { x0: -6.5, x1: 6.5, z: 4.5, t: 0.6, h: 5.6 };
// paved square north of the stage: the convex hull of the OSM pedestrian area, its north tip pulled back from
// Douglas Crescent
const SQUARE = [[-12, -2], [14, -2], [18, -10], [-6, -56], [-14, -57], [-20, -24]]; // convex (pave clips to a convex outline)
const COLUMNS = [[-7.5, -4.5], [7.5, -4.5], [-7.5, 5.6], [7.5, 5.6]];

function deckY(g) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of [DECK.x0, 0, DECK.x1]) {
    for (const z of [DECK.z0, DECK.z1]) {
      lo = Math.min(lo, g(x, z));
      hi = Math.max(hi, g(x, z));
    }
  }
  return { lo, top: hi + DECK.h };
}

function construct(ctx, far) {
  const b = new Builder();
  const g = groundFn(ctx);
  const { lo, top } = deckY(g);
  const roofY = top - DECK.h + ROOF_Y;
  if (far) {
    b.prism(ROOF, roofY, roofY + ROOF_T, CANOPY);
    b.box(0, lo - 1, (DECK.z0 + DECK.z1) / 2, DECK.x1 - DECK.x0, top - lo + 1, DECK.z1 - DECK.z0, STAGE);
    b.box(0, top, WALL.z + WALL.t / 2, WALL.x1 - WALL.x0, WALL.h, WALL.t, BACKWALL);
    for (const [x, z] of COLUMNS) b.box(x, lo - 0.5, z, 0.4, roofY - lo + 0.5, 0.4, STEEL);
    return b.toObject(id + ':far');
  }
  // stage deck with a dark front fascia and two side flights of steps
  b.box(0, lo - 1, (DECK.z0 + DECK.z1) / 2, DECK.x1 - DECK.x0, top - lo + 1, DECK.z1 - DECK.z0, STAGE, { top: 0x7b6650 });
  b.box(0, lo - 0.9, DECK.z0 - 0.2, DECK.x1 - DECK.x0 - 0.4, top - 0.15 - lo + 0.9, 0.5, 0x3b3a3a); // front kick panel (north)
  const stairY = Math.min(g(DECK.x0 - 1.6, 0), g(DECK.x1 + 1.6, 0)) - 0.3;
  b.stairs(DECK.x0 - 1.3, stairY, 0, 2.6, top - stairY, 2.4, 4, STEP, { rotY: -Math.PI / 2 });
  b.stairs(DECK.x1 + 1.3, stairY, 0, 2.6, top - stairY, 2.4, 4, STEP, { rotY: Math.PI / 2 });
  // back wall (stands on the deck, back face 0.1 m past the deck edge) and the canopy on four columns
  b.box(0, top, WALL.z + WALL.t / 2 - 0.2, WALL.x1 - WALL.x0 + 0.6, WALL.h, WALL.t, BACKWALL, { bottom: false });
  b.box(0, lo - 1, WALL.z + WALL.t / 2 - 0.2, WALL.x1 - WALL.x0 + 0.6, top - lo + 1 - 0.05, WALL.t, STAGE);
  for (const [x, z] of COLUMNS) b.box(x, lo - 0.5, z, 0.36, roofY - 0.1 - lo + 0.5, 0.36, STEEL);
  b.box(0, roofY - 0.55, -4.5, 16, 0.45, 0.3, STEEL); // front truss beam
  b.box(0, roofY - 0.55, 5.6, 16, 0.45, 0.3, STEEL); // back beam
  b.prism(ROOF, roofY, roofY + ROOF_T, CANOPY, { bottom: 0xdedbd2 });
  b.bakeAO({ ground: lo, height: 6, base: 0.75 });
  b.ao = false;
  // stage wash lights under the front beam
  for (const x of [-4.5, 0, 4.5]) {
    b.box(x, roofY - 0.95, -4.5, 0.35, 0.45, 0.35, 0x222426, { emissive: STAGE_GLOW, bottom: true });
    b.light(x, roofY - 1.1, -4.2, STAGE_GLOW, 3.5);
  }
  // name on the back wall, read from the square (wall face z = WALL.z - 0.2, seen from the north: a = the east end)
  addTextOnWall(b, 'SPIRIT SQUARE', [WALL.x1 + 0.3, WALL.z - 0.2], [WALL.x0 - 0.3, WALL.z - 0.2], {
    y: top + WALL.h - 1.5, height: 0.9, color: 0xffffff, glow: LETTER_GLOW, proud: 0.12, margin: 0.6,
  });
  // the square
  pave(b, ctx, SQUARE, PAVING);
  monument(b, g, -12.5, -50, 345, 'SPIRIT SQUARE\nDOUGLAS PARK', { len: 5.2, h: 1.9, height: 0.42 });
  for (const [x, z] of [[-17, -40], [-16, -22], [11, -26], [14, -11], [24, -2], [-12, -6], [-26, 2], [16, 12]]) {
    tree(b, x, g(x, z) - 0.2, z, 7.5);
  }
  for (const [x, z] of [[-14, -46], [-7, -36], [-18, -14], [10, -5], [26, -5]]) lamp(b, x, g(x, z), z, 4.5);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const { top } = deckY(groundFn(ctx));
  return String(Math.round(top * 4));
}

export function colliders(ctx) {
  const { lo, top } = deckY(groundFn(ctx));
  return polyCollider([[DECK.x0 - 2.6, DECK.z0], [DECK.x1 + 2.6, DECK.z0], [DECK.x1 + 2.6, WALL.z + WALL.t], [DECK.x0 - 2.6, WALL.z + WALL.t]], lo - 1, top + WALL.h);
}

export const beacon = { x: 0, y: 12, z: 0 };
