// Ladner Clock Tower (1968), UBC Main Mall: a slender 37 m square concrete tower made of four
// corner piers with deep vertical slots between them, a closed shaft below, the open carillon
// chamber with its bells higher up, a lit clock face on each side near the top and a flat cap,
// on a low granite plinth in the plaza. About 1,000 triangles, far LOD about 20.
//
// Reference: work/landmark_ref/ubc_clock_tower.json: footprint ~4.5 m square, sides on the UBC
// campus grid (bearing 62 / 152 deg); LiDAR p90 32.5 m on 4 m cells under-reads the thin top, so
// the research height (37 m, 121 ft) is used.
import { Builder, boxCollider } from '../kit.js';

export const id = 'ubc_clock_tower';
/** faces square to the campus grid */
export const yaw = (62 * Math.PI) / 180;

const CONCRETE = 0xc9c4b8;
const CONCRETE_DARK = 0x8f8b82;
const VOID = 0x2e2f31;
const BRONZE = 0x7a5a2e;
const GRANITE = 0x8a8884;
const DIAL = 0xf2efe6;
const HAND = 0x1a1a1c;
const DIAL_GLOW = [1.0, 0.92, 0.72];

const H = 37;
const HALF = 2.3; // half width over the piers
const PIER = 1.25;
const SHAFT_TOP = 21;
const BELL_TOP = 30.5;
const CLOCK_Y0 = 30.5;
const CLOCK_Y1 = 35.2;
const DIAL_R = 1.45;

function dial(b, k) {
  b.save().rotateY((k * Math.PI) / 2).translate(0, (CLOCK_Y0 + CLOCK_Y1) / 2, HALF + 0.02).rotateX(Math.PI / 2);
  b.ao = false;
  b.cylinder(0, 0, 0, DIAL_R + 0.12, DIAL_R + 0.12, 0.08, CONCRETE_DARK, { n: 16, smooth: false });
  b.cylinder(0, 0.08, 0, DIAL_R, DIAL_R, 0.06, DIAL, { n: 16, smooth: false, emissive: DIAL_GLOW });
  for (let h = 0; h < 12; h += 3) {
    b.save().rotateY((h / 12) * Math.PI * 2);
    b.box(0, 0.14, -(DIAL_R - 0.3), 0.1, 0.05, 0.4, HAND);
    b.restore();
  }
  // ten past ten
  for (const [ang, len, w] of [[-Math.PI / 3, 0.8, 0.14], [Math.PI / 3, 1.15, 0.1]]) {
    b.save().rotateY(ang);
    b.box(0, 0.16, -len / 2 + 0.1, w, 0.06, len, HAND);
    b.restore();
  }
  b.light(0, 0.5, 0, DIAL_GLOW, 3.5);
  b.ao = true;
  b.restore();
}

function tower(b, detailed) {
  // granite plinth with a step
  b.box(0, -1.2, 0, 7.5, 1.5, 7.5, GRANITE, { top: 0x9a9894 });
  b.box(0, 0.3, 0, 5.8, 0.35, 5.8, GRANITE);
  const y0 = 0.65;
  // four corner piers, full height
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box(sx * (HALF - PIER / 2), y0, sz * (HALF - PIER / 2), PIER, CLOCK_Y0 - y0, PIER, CONCRETE, { top: false });
  }
  // recessed shaft between the piers (the slots read as shadow lines)
  const inner = 2 * (HALF - 0.35);
  b.box(0, y0, 0, inner, SHAFT_TOP - 0.2 - y0, inner, CONCRETE_DARK, { top: false }); // up to the chamber floor (no overlap with its sides)
  // carillon chamber: dark open void with bells
  b.box(0, SHAFT_TOP - 0.2, 0, inner, 0.4, inner, CONCRETE_DARK); // chamber floor
  b.box(0, SHAFT_TOP, 0, 2.0, BELL_TOP - SHAFT_TOP, 2.0, VOID, { top: false });
  if (detailed) {
    for (let i = 0; i < 3; i++) {
      const y = SHAFT_TOP + 1.2 + i * 2.8;
      for (const [x, z] of [[0, 1.4], [0, -1.4], [1.4, 0], [-1.4, 0]]) {
        const r = 0.5 - i * 0.1;
        b.cylinder(x, y, z, r, r * 0.45, r * 1.5, BRONZE, { n: 6, bottom: true });
      }
      // horizontal louvres / frame across each face of the chamber
      b.box(0, y + 1.8, 0, 2 * HALF - 0.2, 0.25, 2 * HALF - 0.2, CONCRETE, { bottom: true });
    }
  }
  // clock head and the flat overhanging cap
  b.box(0, CLOCK_Y0, 0, 2 * HALF, CLOCK_Y1 - CLOCK_Y0, 2 * HALF, CONCRETE, { top: false });
  b.box(0, CLOCK_Y1, 0, 2 * HALF + 0.6, 0.5, 2 * HALF + 0.6, CONCRETE, { bottom: CONCRETE_DARK, top: false });
  b.box(0, CLOCK_Y1 + 0.5, 0, 2 * HALF - 0.4, H - CLOCK_Y1 - 0.5, 2 * HALF - 0.4, CONCRETE, { top: CONCRETE_DARK });
}

export function build() {
  const b = new Builder();
  tower(b, true);
  b.bakeAO({ ground: 0, height: 8, base: 0.7 });
  for (let k = 0; k < 4; k++) dial(b, k);
  // warm uplights at the foot of the piers and a soft glow in the bell chamber
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.light(sx * 2.9, 1.0, sz * 2.9, [1.0, 0.86, 0.6], 1.8);
  b.light(0, (SHAFT_TOP + BELL_TOP) / 2, 0, [1.0, 0.75, 0.4], 4.5);
  return b.toObject(id);
}

export const lod = {
  distance: 700,
  far() {
    const b = new Builder();
    b.box(0, -1, 0, 2 * HALF, CLOCK_Y1 + 1, 2 * HALF, CONCRETE, { top: false });
    b.box(0, CLOCK_Y1, 0, 2 * HALF + 0.6, H - CLOCK_Y1, 2 * HALF + 0.6, CONCRETE, { top: CONCRETE_DARK });
    b.bakeAO({ ground: 0, height: 8, base: 0.7 });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      b.light(Math.sin(a) * (HALF + 0.3), (CLOCK_Y0 + CLOCK_Y1) / 2, Math.cos(a) * (HALF + 0.3), DIAL_GLOW, 4);
    }
    return b.toObject(id + ':far');
  },
};

export const colliders = boxCollider(0, 0, 7.5, 7.5, -1.2, 4);
export const beacon = { x: 0, y: H + 7, z: 0 };
