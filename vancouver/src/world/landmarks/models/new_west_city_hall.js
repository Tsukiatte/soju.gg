// New Westminster City Hall (511 Royal Avenue, 1954): a long, low modernist civic block, three storeys of
// banded windows under a white parapet, a flat canopy over the main doors on the Royal Avenue (south-east)
// side, flagpoles and a lawn towards Royal Avenue.
// Massing = the LiDAR outline it replaces (lm_footprints 14_16:0:201, 11 m: an 80 m bar along bearing ~130
// plus a short annex at its east end). World axes, origin = (-2978, 358). Roads: the parking lane (4.5 m) 15.7 m
// off the south-east face, Sixth Street ~45 m south-west, Royal Avenue ~75 m south-east; everything here
// stays between the building and the parking lane.
// Signs (plain block letters): NEW WESTMINSTER CITY HALL on the parapet over the main doors (facing 140.5)
// and a double-sided lawn monument by the parking lane.
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { CIVIC, groundFn, polySpan, faceSill, tree, flagpole, lamp, monument } from './_cca_civic.js';

export const id = 'new_west_city_hall';

const STONE = 0xd8d2c4;
const WHITE = 0xeeeeea;
const GLASS = 0x4f6873;
const ROOF = 0x989590;

const POLY = [[20.4, -35.1], [-41.1, 15.6], [-26.8, 32.9], [23.5, -8.6], [27.5, -3.8], [39.6, -13.7], [32.7, -22.1], [31.8, -21.3]];
const H = 11;
const FA = [-26.8, 32.9]; // south-east (front) face
const FC = [23.5, -8.6];
const FN = [0.636, 0.771]; // its outward normal
const FT = [0.771, -0.636]; // along it
const at = (t, off) => [FA[0] + (FC[0] - FA[0]) * t + FN[0] * off, FA[1] + (FC[1] - FA[1]) * t + FN[1] * off];

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const s = polySpan(g, POLY);
  const y0 = s.mid;
  const foot = s.lo - 3;
  b.prism(POLY, foot, y0 + H, STONE, { top: ROOF });
  if (!detailed) {
    b.bakeAO({ ground: y0, height: 6, base: 0.8 });
    return b.toObject(id + ':far');
  }
  // three window bands on every face (per-face sill over the highest ground outside it)
  POLY.forEach((a, k) => {
    const c = POLY[(k + 1) % POLY.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 6) return;
    const sill = faceSill(g, a, c);
    const rows = Math.max(1, Math.floor((y0 + H - 1.4 - sill) / 3.2));
    b.windowWall(a, c, sill, sill + rows * 3.2 - 0.6, GLASS, { style: 'ribbon', cols: Math.round(len / 2.4), rows, lit: 0.65, seed: 3 + k });
  });
  // white parapet band, 25 cm proud all round
  b.strip([...POLY, POLY[0]].map(([x, z]) => [x, y0 + H - 1.2, z]), -0.1, 0.25, 0, 1.5, WHITE, { faces: 'tlr' });
  // main doors: canopy on two posts and the name on the parapet above
  {
    const [cx, cz] = at(0.5, 2.6);
    const cy = Math.max(g(cx, cz), g(...at(0.5, 0.6))) + 3.4;
    b.box(cx, cy, cz, 14, 0.4, 5.0, WHITE, { rotY: (39.5 * Math.PI) / 180, bottom: 0xc9ccca });
    for (const t of [0.41, 0.59]) {
      const [px, pz] = at(t, 4.6);
      b.box(px, g(px, pz) - 0.3, pz, 0.25, cy - g(px, pz) + 0.3, 0.25, 0x5d6266);
    }
    b.light(cx, cy - 0.3, cz, CIVIC.lamp, 4);
    const ta = at(0.28, 0.3);
    const tc = at(0.72, 0.3);
    addTextOnWall(b, 'NEW WESTMINSTER CITY HALL', ta, tc, { y: y0 + H - 0.45, height: 0.75, color: 0x2a3238, glow: [0.85, 0.8, 0.7], margin: 0.5 });
  }
  // forecourt furniture between the building and the parking lane (lane centre 15.7 m off the face, kerb ~13.4)
  const flags = [0xc8352e, 0xf2f2ee, 0x2f5f9c];
  [0.3, 0.34, 0.38].forEach((t, i) => {
    const [x, z] = at(t, 7.5);
    flagpole(b, x, g(x, z) + 0.2, z, 11, flags[i]);
  });
  for (const t of [0.15, 0.85]) {
    const [x, z] = at(t, 6.5);
    tree(b, x, g(x, z), z, 8);
  }
  for (const t of [0.62, 0.7]) {
    const [x, z] = at(t, 7);
    lamp(b, x, g(x, z) + 0.2, z);
  }
  {
    const [x, z] = at(0.5, 10.5);
    monument(b, g, x, z, 140.5, 'NEW WESTMINSTER\nCITY HALL', { len: 8, h: 2.1, height: 0.55 });
  }
  // second monument on the lawn at Royal Avenue (the building sits back up the slope and its own sign is small
  // from the avenue): 13 m off the Royal Avenue centreline (carriageway 7.5 - 10.75 m), facing the avenue
  monument(b, g, 27.6, 69.4, 140.5, 'NEW WESTMINSTER\nCITY HALL', { len: 8, h: 2.1, height: 0.55 });
  b.bakeAO({ ground: y0, height: 6, base: 0.8 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 600, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-30, 15), g(25, -20), g(...at(0.5, 10.5))].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const s = polySpan(g, POLY);
  return polyCollider(POLY, s.lo - 3, s.hi + 5);
}

export const beacon = { x: 0, y: 15, z: 0 };
