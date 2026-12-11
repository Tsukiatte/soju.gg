// The Qube (1969, Rhone & Iredale, built as the Westcoast Transmission Building), 1333 W Georgia St:
// a dark glass box of office floors hung on cables from the top of a single concrete core, floating
// about 10 m above an open plaza where only the core touches the ground. About 700 triangles, ~120 far.
// Massing from the generic parts it replaces: the hung box (33 x 33 m, 9.6 m to 48 m) and the core
// (11.4 m square; the generic part tops out at 70 m, here the core stops at the cable anchor beams,
// see below). Cable bundles drop down the four faces from the cantilevered roof beams to the
// transfer frame under the box.
// Frame: yaw 45 deg (the downtown grid): +z south-west to W Georgia St.
import { Builder, boxCollider } from '../kit.js';

export const id = 'the_qube';
export const yaw = Math.PI / 4;

const GLASS = 0x2f3538;
const FRAME = 0x6b6f70;
const CONCRETE = 0xb4afa6;
const CONCRETE_DARK = 0x8f8a81;
const STEEL = 0x34383b;
const SOFFIT = 0x55595b;
const ROOF = 0x6a6966;

const HALF = 16.6; // box half width
const CORE = 5.7; // core half width
const BOX_Y0 = 9.6;
const BOX_Y1 = 48;
const TRANSFER = 1.6; // depth of the transfer frame under the box
const BEAM_Y0 = 49.5; // cantilevered roof beams
const BEAM_Y1 = 53;
const CORE_TOP = 56;

function footY(ctx) {
  let m = 0;
  for (const [x, z] of [[-CORE, -CORE], [CORE, -CORE], [CORE, CORE], [-CORE, CORE]]) m = Math.min(m, ctx.heightAt(x, z));
  return m - 2;
}

const sq = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // the core: the only thing that reaches the ground
  b.prism(sq(CORE), foot, CORE_TOP, CONCRETE, { top: ROOF });
  if (detailed) {
    b.windowRing(sq(CORE), 1.0, BOX_Y0 - 1.2, CONCRETE_DARK, { style: 'ribbon', bay: 3.8, rows: 1, lit: 0.8, minLen: 3, seed: 2 });
  }
  // hung box: transfer frame (with soffit), dark glass floors, roof edge
  b.prism(sq(HALF + 0.3), BOX_Y0, BOX_Y0 + TRANSFER, CONCRETE_DARK, { top: false, bottom: SOFFIT });
  b.prism(sq(HALF), BOX_Y0 + TRANSFER, BOX_Y1, GLASS, { top: false });
  b.prism(sq(HALF + 0.3), BOX_Y1, BOX_Y1 + 1.2, CONCRETE_DARK, { top: ROOF });
  if (detailed) {
    b.windowRing(sq(HALF), BOX_Y0 + TRANSFER + 0.3, BOX_Y1 - 0.3, FRAME, { style: 'curtain', bay: 2.2, rows: 12, lit: 0.45, minLen: 3, seed: 7 });
    // soffit lights over the plaza
    for (const [x, z] of [[-10, -10], [10, -10], [10, 10], [-10, 10]]) b.light(x, BOX_Y0 - 0.4, z, [1.0, 0.85, 0.6], 3);
  }
  // cantilevered roof beams crossing over the core, and the cable bundles down each face
  for (const t of [-6.5, 6.5]) {
    b.box(t, BEAM_Y0, 0, 1.4, BEAM_Y1 - BEAM_Y0, 2 * HALF + 1.2, STEEL, { taper: [1, 0.8] });
    b.box(0, BEAM_Y0, t, 2 * HALF + 1.2, BEAM_Y1 - BEAM_Y0 - 0.35, 1.4, STEEL, { taper: [0.8, 1] });
  }
  const off = HALF + 0.45;
  const cables = detailed ? [-6.5, 6.5] : [0];
  for (const t of cables) {
    for (const [x, z] of [[t, -off], [t, off], [-off, t], [off, t]]) {
      b.beam([x, BOX_Y0, z], [x, BEAM_Y0 + 0.5, z], 0.45, 0.45, STEEL);
    }
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.7 });
  b.light(0, CORE_TOP + 0.6, 0, [1.0, 0.15, 0.1], detailed ? 2.2 : 4.5, { kind: 'blink', period: 2.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 550,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return boxCollider(0, 0, 2 * CORE, 2 * CORE, footY(ctx), BOX_Y0);
}

export const beacon = { x: 0, y: 64, z: 0 };
