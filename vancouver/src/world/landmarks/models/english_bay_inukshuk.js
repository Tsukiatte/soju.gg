// English Bay Inukshuk (Alvin Kanak, Expo 86), on the small rocky point at the south end of English
// Bay Beach: six metres of stacked grey granite: two legs, a pelvis slab, the torso, the long
// outstretched arm slab that the 2010 Olympic emblem was drawn from, the shoulders and the head.
// About 330 triangles (no far LOD: it is small and its view range is 600 m).
//
// The sheet (work/landmark_ref/english_bay_inukshuk.{png,json}) shows only the beach and the trees
// (the 4 x 2 m figure is below the LiDAR resolution); dimensions from the research entry (6 m, 4 x 2 m
// footprint, arm slab ~5 m) and photos. It faces out over the bay to the west-south-west, arms along
// the shore. Every stone is a slightly tapered, slightly turned box with its own shade, so the figure
// reads as hewn rock rather than a stack of crates. Frame: `yaw` = the facing bearing.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'english_bay_inukshuk';
/** the figure faces the bay (local -z), arms along local x */
export const yaw = (245 * Math.PI) / 180;

const GRANITE = 0x8f8d87;
const GRANITE_DARK = 0x6f6c66;
const GRASS_ROCK = 0x76746c;
const SPOT = [1.0, 0.88, 0.66];

/** stones bottom to top: [x, y, w, h, d, turn (rad), shade] */
const STONES = [
  [-0.95, 0.0, 1.05, 1.15, 0.95, 0.05, 0.9], // left leg, lower
  [0.95, 0.0, 1.0, 1.1, 0.9, -0.06, 1.05], // right leg, lower
  [-0.92, 1.15, 0.92, 1.0, 0.85, -0.04, 1.1],
  [0.93, 1.1, 0.9, 1.05, 0.86, 0.07, 0.86],
  [0.0, 2.15, 3.1, 0.6, 1.0, 0.02, 1.0], // pelvis slab bridging the legs
  [0.05, 2.75, 1.55, 1.2, 0.95, -0.03, 0.88], // torso
  [0.0, 3.95, 5.2, 0.7, 0.95, 0.015, 1.12], // the arms
  [0.0, 4.65, 1.25, 0.6, 0.85, 0.05, 0.9], // shoulders
  [0.02, 5.25, 0.95, 0.75, 0.8, -0.08, 1.04], // head
];

function construct(ctx) {
  const b = new Builder();
  let g = 0;
  // ctx.heightAt takes model-frame coordinates (the landmark system applies the yaw)
  for (const [x, z] of [[-3.4, -2.4], [3.4, -2.4], [3.4, 2.4], [-3.4, 2.4], [0, 0]]) g = Math.min(g, ctx.heightAt(x, z));
  // low granite pad the figure stands on, ragged outline
  const pad = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 2.9 + 0.5 * Math.sin(i * 2.3 + 1.1);
    pad.push([Math.cos(a) * r * 1.2, Math.sin(a) * r * 0.85]);
  }
  b.prism(pad.map(([x, z]) => [x * 1.25, z * 1.3]), g - 0.6, 0.14, shade(GRASS_ROCK, 0.85), { taper: 0.95 });
  b.prism(pad, 0.1, 0.32, GRASS_ROCK, { taper: 0.9 });
  for (const [x, z, r] of [[-2.9, 1.6, 0.7], [2.6, 1.9, 0.6], [3.2, -0.9, 0.5], [-3.1, -1.2, 0.55]]) {
    b.icosphere(x, 0.05, z, r, 1, shade(GRANITE_DARK, 0.9 + 0.1 * Math.sin(x * 3)), {});
  }
  for (const [x, y, w, h, d, turn, k] of STONES) {
    b.box(x, 0.32 + y, 0, w, h, d, shade(GRANITE, k), { taper: [0.93, 0.95], rotY: turn });
  }
  b.bakeAO({ ground: 0.32, height: 2.5, base: 0.72 });
  // two ground lights in front of it
  for (const sx of [-1.4, 1.4]) b.light(sx, 0.45, -2.6, SPOT, 1.4);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx);
}

export function signature(ctx) {
  return String(Math.round(ctx.heightAt(0, 0) * 10));
}

export const colliders = boxCollider(0, 0, 4.0, 1.6, -0.5, 3);
export const beacon = { x: 0, y: 10, z: 0 };
