// Gastown Steam Clock (1977), Water St at Cambie St. Small-monument exemplar (about 800 triangles).
// A 5 m bronze clock: granite plinth, bronze pedestal with brass plaques, glazed case showing the
// lit mechanism, four illuminated dials, copper roof and five steam whistles that puff.
// Reference: work/landmark_ref/gastown_steam_clock.png (Water St runs along bearing 104/284 deg).
import { Builder, boxCollider } from '../kit.js';

export const id = 'gastown_steam_clock';
/** dials square to Water Street */
export const yaw = (104 * Math.PI) / 180;

const BRONZE = 0x4a3a28;
const BRONZE_DARK = 0x2e241a;
const BRASS = 0xb8913e;
const GRANITE = 0x77767a;
const GLASS = 0x24424c;
const DIAL = 0xf3ecd9;
const COPPER = 0x4f9080;
const HAND = 0x15130f;
const DIAL_GLOW = [1.0, 0.86, 0.6];
const CASE_GLOW = [0.55, 0.36, 0.14];

const PLINTH_TOP = 0.55; // sidewalks sit ~0.4 m above the terrain the model is snapped to
const HEAD_Y = 3.55;
const HEAD_H = 1.0;
const HEAD_W = 1.16;
const DIAL_R = 0.43;

function dial(b, faceAngle) {
  // frame: origin at the dial centre on the head face, +y = out of the face, -z = up on the dial
  b.save().rotateY(faceAngle).translate(0, HEAD_Y + HEAD_H * 0.5, HEAD_W / 2).rotateX(Math.PI / 2);
  b.cylinder(0, 0, 0, DIAL_R + 0.07, DIAL_R + 0.05, 0.06, BRASS, { n: 12, smooth: false });
  b.ao = false;
  b.cylinder(0, 0.06, 0, DIAL_R, DIAL_R, 0.06, DIAL, { n: 12, smooth: false, emissive: DIAL_GLOW });
  for (let h = 0; h < 12; h++) {
    const big = h % 3 === 0;
    b.save().rotateY((h / 12) * Math.PI * 2);
    const w = big ? 0.035 : 0.018;
    const r0 = DIAL_R - (big ? 0.13 : 0.09);
    const r1 = DIAL_R - 0.03;
    b.quad([-w, 0.17, -r0], [w, 0.17, -r0], [w, 0.17, -r1], [-w, 0.17, -r1], HAND, { out: [0, 1, 0] });
    b.restore();
  }
  // ten past ten: symmetric, so the dial reads the same on all four faces
  for (const [ang, len, w] of [[-Math.PI / 3, 0.24, 0.05], [Math.PI / 3, 0.36, 0.035]]) {
    b.save().rotateY(ang);
    b.box(0, 0.12, -len / 2 + 0.03, w, 0.1, len, HAND);
    b.restore();
  }
  b.ao = true;
  b.light(0, 0.3, 0, [1.0, 0.8, 0.5], 1.5);
  b.restore();
}

export function build() {
  const b = new Builder();

  // plinth (extends below ground so it never floats) and a low paving kerb around it
  b.box(0, -0.6, 0, 2.3, 0.6 + 0.42, 2.3, GRANITE, { taper: 0.97 });
  b.box(0, 0.42, 0, 1.5, PLINTH_TOP - 0.42 + 0.02, 1.5, 0x8a898c);

  // pedestal with a brass plaque on each face
  b.box(0, PLINTH_TOP, 0, 1.12, 0.95, 1.12, BRONZE, { taper: 0.94 });
  b.box(0, PLINTH_TOP + 0.95, 0, 1.3, 0.12, 1.3, BRONZE_DARK);
  for (let k = 0; k < 4; k++) {
    b.save().rotateY((k * Math.PI) / 2);
    b.box(0, PLINTH_TOP + 0.28, 0.56, 0.6, 0.42, 0.06, BRASS, { shade: 0.85 });
    b.restore();
  }

  // glazed case: corner posts, lit mechanism behind dark glass
  const caseY = PLINTH_TOP + 1.07;
  const caseH = HEAD_Y - 0.12 - caseY;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 0.47, caseY, sz * 0.47, 0.13, caseH, 0.13, BRONZE, { top: false });
  b.box(0, caseY, 0, 0.84, caseH, 0.84, GLASS, { top: false, emissive: CASE_GLOW });
  for (let k = 0; k < 4; k++) {
    // brass weight tube + ball chain hint in front of the glass, mid rail
    b.save().rotateY((k * Math.PI) / 2);
    b.box(0, caseY + caseH * 0.5 - 0.04, 0.445, 0.84, 0.08, 0.06, BRONZE_DARK);
    b.box(0.18, caseY + 0.1, 0.47, 0.07, caseH - 0.2, 0.05, BRASS, { emissive: [0.25, 0.17, 0.05] });
    b.restore();
  }
  b.box(0, HEAD_Y - 0.12, 0, 1.34, 0.12, 1.34, BRONZE_DARK);

  // clock head, four dials
  b.box(0, HEAD_Y, 0, HEAD_W, HEAD_H, HEAD_W, BRONZE);
  for (let k = 0; k < 4; k++) dial(b, (k * Math.PI) / 2);

  // copper roof and whistles
  const roofY = HEAD_Y + HEAD_H;
  b.box(0, roofY, 0, 1.36, 0.08, 1.36, BRONZE_DARK);
  b.hip(0, roofY + 0.08, 0, 1.3, 0.34, 1.3, COPPER, { ridge: 0 });
  const whistle = (x, z, y, r, h) => {
    b.cylinder(x, y, z, r, r, h, BRASS, { n: 6 });
    b.cylinder(x, y + h, z, r * 1.35, 0, r * 2.2, BRASS, { n: 6, bottom: true });
  };
  whistle(0, 0, roofY + 0.3, 0.085, 0.5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) whistle(sx * 0.46, sz * 0.46, roofY + 0.12, 0.05, 0.3);

  b.bakeAO({ ground: 0, height: 2.2, base: 0.7 });

  // steam from the big whistle (three overlapping puffs = a continuous plume)
  const top = roofY + 1.0;
  for (let i = 0; i < 3; i++) b.puff(0, top, 0, 0xf4f6f8, 0.55, { period: 2.7, phase: i / 3 });
  b.puff(0.46, roofY + 0.55, 0.46, 0xf4f6f8, 0.3, { period: 3.4, phase: 0.5 });
  return b.toObject(id);
}

export const colliders = boxCollider(0, 0, 1.5, 1.5, 0, 5);
