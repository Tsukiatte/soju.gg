// Peace Arch (1921), on the Canada / US border between Surrey and Blaine. A white concrete
// triumphal arch 20.5 m tall: two massive piers with pilasters, a round-headed passage whose iron
// gates stand fixed open, a heavy cornice, an attic block, a stepped crown and the two national
// flags side by side on top. Monument, `replace: true` (about 600 triangles).
//
// Measured from work/landmark_ref/peace_arch.{png,json}: footprint 17 x 9 m (Overture polygon
// "Peace Arch International Monument", long side along bearing 77 deg), research height 20.5 m.
// Frame: yaw = 167 deg (the long axis, bearing 77, becomes local +x; the passage runs along z,
// north-south across the border).
import { Builder, boxCollider } from '../kit.js';

export const id = 'peace_arch';
export const yaw = (167 * Math.PI) / 180;

const WHITE = 0xebe8df;
const WHITE_SHADE = 0xd6d2c6;
const STONE = 0xa9a69c;
const IRON = 0x24262a;
const POLE = 0xd8dadc;
const RED = 0xc8202a;
const FLAG_WHITE = 0xf2f2f0;
const NAVY = 0x23336e;
const FLOOD = [1.0, 0.94, 0.82];
const FLOODLIT = [0.34, 0.33, 0.29]; // the white faces glow under the floodlights at night

const W = 17; // along the border
const T = 8.4; // through the passage
const BODY_H = 12.6;
const OPEN_W = 5;
const OPEN_H = 6.8; // straight jambs; the round head adds OPEN_W / 2
const PIER_X = (W / 2 + OPEN_W / 2) / 2; // centre of each pier

function flag(b, x, kind) {
  const pole = 6.5;
  const y0 = 20.2;
  b.mast(x, y0, 0, pole, 0.09, POLE, { r1: 0.06, n: 5 });
  b.cylinder(x, y0 + pole, 0, 0.14, 0.14, 0.2, POLE, { n: 5 });
  // the flag flies towards +x from the pole top. The fields are tiled from blocks that only touch at
  // their edges (no block lies on another); the leaf sits 5 cm proud of the white field.
  const fy = y0 + pole - 1.9;
  const fw = 3.0;
  const fh = 1.6;
  const x0 = x + 0.1;
  if (kind === 'ca') {
    for (const s of [0, 1]) b.box(x0 + fw / 8 + s * (fw * 0.75), fy, 0, fw / 4, fh, 0.14, RED);
    b.box(x0 + fw / 2, fy, 0, fw / 2, fh, 0.08, FLAG_WHITE);
    b.box(x0 + fw / 2, fy + fh * 0.3, 0, fw * 0.2, fh * 0.4, 0.18, RED); // leaf, as a plain block
  } else {
    // 7 stripes (red at the bottom and top); the navy canton covers the upper 4 at the hoist
    const sh = fh / 7;
    const cw = fw * 0.4;
    for (let k = 0; k < 7; k++) {
      const c = k % 2 ? FLAG_WHITE : RED;
      const top = k === 6 ? undefined : false; // inner tops are covered by the stripe above
      if (k < 3) b.box(x0 + fw / 2, fy + k * sh, 0, fw, sh, 0.1, c, { top });
      else b.box(x0 + cw + (fw - cw) / 2, fy + k * sh, 0, fw - cw, sh, 0.1, c, { top });
    }
    b.box(x0 + cw / 2, fy + 3 * sh, 0, cw, 4 * sh, 0.1, NAVY);
  }
}

export function build() {
  const b = new Builder();
  // plinth and steps
  b.box(0, -1.6, 0, W + 3, 1.6 + 0.35, T + 4, STONE);
  b.box(0, 0.35, 0, W + 1.2, 0.35, T + 1.6, WHITE_SHADE);
  // arch body
  b.archWall(0, 0.7, 0, W, BODY_H, T, WHITE, { count: 1, openW: OPEN_W, openH: OPEN_H, n: 8, emissive: FLOODLIT });
  // pilasters on both faces of each pier, a plinth course, keystone
  for (const s of [-1, 1]) {
    for (const f of [-1, 1]) {
      b.box(s * PIER_X, 0.7, f * (T / 2 + 0.2), 4.2, BODY_H - 1.2, 0.4, WHITE_SHADE, { top: false });
      b.box(s * PIER_X, 0.7, f * (T / 2 + 0.25), 5.4, 1.4, 0.5, WHITE_SHADE);
    }
    // iron gates, swung open against the passage walls
    b.box(s * (OPEN_W / 2 - 0.16), 0.7, 0, 0.12, OPEN_H - 0.4, T * 0.5, IRON, { bottom: true });
  }
  for (const f of [-1, 1]) b.box(0, OPEN_H + OPEN_W / 2 + 0.2, f * (T / 2 + 0.15), 1.2, 1.6, 0.3, WHITE_SHADE, { taper: [1.25, 1] });
  // cornice, attic, upper cornice, stepped crown
  const y1 = 0.7 + BODY_H;
  b.box(0, y1, 0, W + 1.0, 0.9, T + 1.0, WHITE_SHADE, { bottom: true });
  b.box(0, y1 + 0.9, 0, W - 1.6, 3.6, T - 1.6, WHITE, { emissive: FLOODLIT });
  b.box(0, y1 + 4.5, 0, W - 0.8, 0.7, T - 0.8, WHITE_SHADE, { bottom: true });
  b.box(0, y1 + 5.2, 0, W * 0.55, 1.6, T * 0.55, WHITE);
  b.box(0, y1 + 6.8, 0, W * 0.55 + 0.5, 0.4, T * 0.55 + 0.5, WHITE_SHADE, { bottom: true });
  b.bakeAO({ ground: 0.7, height: 6, base: 0.72 });
  b.ao = false;
  flag(b, -3.6, 'ca'); // both flags stream east from two poles on the crown
  flag(b, 0.9, 'us');
  // floodlights: the arch glows white at night from lamps in the lawn
  for (const s of [-1, 1]) for (const f of [-1, 1]) b.light(s * PIER_X, 1.0, f * (T / 2 + 3.5), FLOOD, 2.2);
  return b.toObject(id);
}

export const colliders = [
  ...boxCollider(-PIER_X, 0, W / 2 - OPEN_W / 2, T, -1.6, BODY_H),
  ...boxCollider(PIER_X, 0, W / 2 - OPEN_W / 2, T, -1.6, BODY_H),
];
export const beacon = { x: 0, y: 30, z: 0 };
