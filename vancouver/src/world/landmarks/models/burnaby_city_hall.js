// Burnaby City Hall (4949 Canada Way, Deer Lake; 1956 modernist): a four-storey office slab with strong
// horizontal spandrel bands over dark ribbon windows and a recessed glazed ground floor, a two-storey council
// wing to the west joined by a covered walkway, the lawn towards Canada Way with flagpoles and a paved
// entrance court with a flat canopy.
// Massing = the LiDAR outline it replaces (lm_footprints 12_14:0:13, 16.2 m: slab x -7475.6..-7451.8,
// z -3712.2..-3657; low wing on its west side) and the walkway roof 12_14:1:4 (5 m incl. trees; drawn at 3.9 m).
// World axes, origin = (-7480, -3700). Roads: Canada Way 60+ m east (bearing 128.5), the service drive that
// ends at x = +1, z = +30 (west of the slab), service lane z = -7 west of x = -49. The slab keeps x >= 4.4.
// Signs (plain block letters): BURNABY CITY HALL on the top band of the slab's east face (towards the lawn and
// Canada Way) and on a double-sided monument on the lawn by Canada Way facing the road (bearing 38.5).
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { CIVIC, groundFn, rectSpan, pave, tree, flagpole, lamp, bench, planter, monument } from './_cca_civic.js';

export const id = 'burnaby_city_hall';

const SPANDREL = 0xe6e3da;
const BAND = 0x2f3940;
const GLASS = 0x56707c;
const STONE = 0xc9c1b0;
const ROOF = 0x9a978f;
const WHITE = 0xeceeec;
const DARK = 0x6b6f72;

const SLAB = { x0: 4.4, x1: 28.2, z0: -12.2, z1: 43, h: 16.2 };
const WING = { x0: -34.4, x1: 4.8, z0: -25.3, z1: -4.1, h: 8.2 };
const LINK = { x0: 1.4, x1: 5.6, z0: -4.4, z1: 7.1, h: 7.6 };
const WALK = { x0: -42.8, x1: -34.0, z0: -4.0, z1: -0.4, y: 3.9 };
const rect = ({ x0, x1, z0, z1 }) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const ss = rectSpan(g, SLAB.x0, SLAB.x1, SLAB.z0, SLAB.z1);
  const ws = rectSpan(g, WING.x0, WING.x1, WING.z0, WING.z1);
  const y0 = ss.mid;
  const foot = Math.min(ss.lo, ws.lo) - 3;

  // ---- slab: recessed glass ground floor, three banded office floors, roof penthouse -------------------------
  const gf = y0 + 4.2; // first floor line
  const inset = 1.0;
  b.box((SLAB.x0 + SLAB.x1) / 2, foot, (SLAB.z0 + SLAB.z1) / 2, SLAB.x1 - SLAB.x0 - 2 * inset, gf - foot + 0.3, SLAB.z1 - SLAB.z0 - 2 * inset, GLASS, { top: false });
  b.box((SLAB.x0 + SLAB.x1) / 2, gf, (SLAB.z0 + SLAB.z1) / 2, SLAB.x1 - SLAB.x0, y0 + SLAB.h - gf, SLAB.z1 - SLAB.z0, SPANDREL, { top: ROOF, bottom: 0xbdb8ad });
  b.box(16.3, y0 + SLAB.h - 0.2, 15, 10, 3.0, 16, STONE, { top: ROOF }); // penthouse
  if (!detailed) {
    b.box((WING.x0 + WING.x1) / 2, foot, (WING.z0 + WING.z1) / 2, WING.x1 - WING.x0, y0 + WING.h - foot, WING.z1 - WING.z0, STONE, { top: ROOF });
    for (const [a, c] of [[[SLAB.x1, SLAB.z1], [SLAB.x1, SLAB.z0]], [[SLAB.x0, SLAB.z0], [SLAB.x0, SLAB.z1]]]) {
      for (let k = 0; k < 3; k++) {
        const yb = gf + 0.9 + k * 3.8;
        const nx = a[1] > c[1] ? 1 : -1;
        b.quad([a[0] + nx * 0.1, yb, a[1]], [c[0] + nx * 0.1, yb, c[1]], [c[0] + nx * 0.1, yb + 1.8, c[1]], [a[0] + nx * 0.1, yb + 1.8, a[1]], BAND, { out: [nx, 0, 0] });
      }
    }
    b.bakeAO({ ground: y0, height: 8, base: 0.8 });
    return b.toObject(id + ':far');
  }
  // ground floor glazing on the recessed box (sill over the highest ground at each face)
  const gx0 = SLAB.x0 + inset;
  const gx1 = SLAB.x1 - inset;
  const gz0 = SLAB.z0 + inset;
  const gz1 = SLAB.z1 - inset;
  const sill = (x, z) => g(x, z) + 0.45;
  b.windowWall([gx1, gz1], [gx1, gz0], Math.max(sill(gx1 + 1, gz0), sill(gx1 + 1, gz1)), gf - 0.3, GLASS, { style: 'curtain', cols: 18, rows: 1, lit: 0.8, seed: 1 });
  b.windowWall([gx0, gz0], [gx0, gz1], Math.max(sill(gx0 - 1, gz0), sill(gx0 - 1, gz1)), gf - 0.3, GLASS, { style: 'curtain', cols: 18, rows: 1, lit: 0.8, seed: 2 });
  b.windowWall([gx1, gz0], [gx0, gz0], sill(15, gz0 - 1), gf - 0.3, GLASS, { style: 'curtain', cols: 7, rows: 1, lit: 0.8, seed: 3 });
  b.windowWall([gx0, gz1], [gx1, gz1], sill(15, gz1 + 1), gf - 0.3, GLASS, { style: 'curtain', cols: 7, rows: 1, lit: 0.8, seed: 4 });
  // pilotis along the long faces under the slab edge
  for (let z = SLAB.z0 + 0.4; z <= SLAB.z1 - 0.3; z += 5.5) for (const x of [SLAB.x0 + 0.35, SLAB.x1 - 0.35]) b.box(x, g(x, z) - 0.3, z, 0.5, gf - g(x, z) + 0.35, 0.5, STONE);
  // office floors: dark ribbon windows on every face between spandrel bands (quads 6 cm out = windowWall)
  for (let k = 0; k < 3; k++) {
    const yb = gf + 0.9 + k * 3.8;
    b.windowWall([SLAB.x1, SLAB.z1], [SLAB.x1, SLAB.z0], yb, yb + 1.9, BAND, { style: 'ribbon', cols: 22, rows: 1, lit: 0.6, seed: 10 + k });
    b.windowWall([SLAB.x0, SLAB.z0], [SLAB.x0, SLAB.z1], yb, yb + 1.9, BAND, { style: 'ribbon', cols: 22, rows: 1, lit: 0.6, seed: 20 + k });
    b.windowWall([SLAB.x1, SLAB.z0], [SLAB.x0, SLAB.z0], yb, yb + 1.9, BAND, { style: 'ribbon', cols: 8, rows: 1, lit: 0.6, seed: 30 + k });
    b.windowWall([SLAB.x0, SLAB.z1], [SLAB.x1, SLAB.z1], yb, yb + 1.9, BAND, { style: 'ribbon', cols: 8, rows: 1, lit: 0.6, seed: 40 + k });
  }
  // stone end walls on the two short faces (35 cm proud, full height of the office floors)
  b.box((SLAB.x0 + SLAB.x1) / 2, gf, SLAB.z0 - 0.15, 6, y0 + SLAB.h - gf + 0.4, 0.5, STONE);
  b.box((SLAB.x0 + SLAB.x1) / 2, gf, SLAB.z1 + 0.15, 6, y0 + SLAB.h - gf + 0.4, 0.5, STONE);
  // the name on the top band of the east face (letters 8 cm off the spandrel)
  addText(b, 'BURNABY CITY HALL', { x: SLAB.x1, y: y0 + SLAB.h - 0.95, z: (SLAB.z0 + SLAB.z1) / 2, facing: 90, valign: 'middle', height: 1.0, color: 0x2a3238, glow: [0.85, 0.8, 0.7], maxWidth: SLAB.z1 - SLAB.z0 - 6 });

  // ---- council wing, link and covered walkway ----------------------------------------------------------------
  b.box((WING.x0 + WING.x1) / 2, foot, (WING.z0 + WING.z1) / 2, WING.x1 - WING.x0, y0 + WING.h - foot, WING.z1 - WING.z0, STONE, { top: ROOF });
  b.box((WING.x0 + WING.x1) / 2, y0 + WING.h - 0.7, (WING.z0 + WING.z1) / 2, WING.x1 - WING.x0 + 1.2, 0.8, WING.z1 - WING.z0 + 1.2, WHITE, { bottom: 0xbdb8ad, top: ROOF }); // roof slab
  b.windowRing(rect(WING), ws.hi + 0.45, y0 + WING.h - 1.1, GLASS, { style: 'ribbon', bay: 3.4, rows: 2, lit: 0.7, seed: 50 });
  b.box((LINK.x0 + LINK.x1) / 2, foot, (LINK.z0 + LINK.z1) / 2, LINK.x1 - LINK.x0, y0 + LINK.h - foot, LINK.z1 - LINK.z0, GLASS, { top: ROOF, emissive: [0.3, 0.26, 0.18] });
  {
    const wy = g(-38, -2.2) + WALK.y;
    b.box((WALK.x0 + WALK.x1) / 2, wy, (WALK.z0 + WALK.z1) / 2, WALK.x1 - WALK.x0, 0.3, WALK.z1 - WALK.z0, WHITE, { bottom: 0xc9ccca });
    for (const x of [WALK.x0 + 0.4, (WALK.x0 + WALK.x1) / 2]) b.box(x, g(x, WALK.z1 - 0.3) - 0.3, WALK.z1 - 0.3, 0.22, wy - g(x, WALK.z1 - 0.3) + 0.3, 0.22, DARK);
  }

  // ---- entrance court, canopy, lawn furniture ----------------------------------------------------------------
  const COURT = [[SLAB.x1 - 0.8, -6], [44, -6], [44, 30], [SLAB.x1 - 0.8, 30]];
  pave(b, ctx, COURT, CIVIC.paving);
  {
    const cy = y0 + 3.6;
    b.box(SLAB.x1 + 2.6, cy, 14, 5.2, 0.4, 12, WHITE, { bottom: 0xc9ccca });
    for (const z of [9, 19]) b.box(SLAB.x1 + 4.8, g(SLAB.x1 + 4.8, z) - 0.3, z, 0.25, cy - g(SLAB.x1 + 4.8, z) + 0.3, 0.25, DARK);
    b.light(SLAB.x1 + 2.5, cy - 0.3, 14, CIVIC.lamp, 4);
  }
  const flags = [0xc8352e, 0xf2f2ee, 0x2f5f9c];
  [35, 38.5, 42].forEach((x, i) => flagpole(b, x, g(x, 28.5) + 0.2, 28.5, 12, flags[i])); // south end of the court, clear of the name
  planter(b, g, 36, 21, 5, 2.2);
  for (const [x, z] of [[33, -4], [33, 28], [42, 18]]) lamp(b, x, g(x, z) + 0.2, z);
  bench(b, 38, g(38, 22) + 0.2, 22, Math.PI / 2);
  for (const [x, z] of [[52, 0], [55, 22], [48, 40], [-8, 20], [-20, 12]]) tree(b, x, g(x, z), z, 9);
  monument(b, g, 68, -38, 38.5, 'BURNABY\nCITY HALL', { len: 7.5, h: 2.1, height: 0.6 });

  b.bakeAO({ ground: y0, height: 8, base: 0.78 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 650, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(16, 15), g(-15, -15), g(60, -30)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const s = rectSpan(g, WING.x0, SLAB.x1, WING.z0, SLAB.z1);
  return [...polyCollider(rect(SLAB), s.lo - 3, s.hi + 5), ...polyCollider(rect(WING), s.lo - 3, s.hi + 5), ...polyCollider(rect(LINK), s.lo - 3, s.hi + 5)];
}

export const beacon = { x: 16, y: 26, z: 15 };
