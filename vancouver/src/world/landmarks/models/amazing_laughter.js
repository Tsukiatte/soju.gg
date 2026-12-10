// A-maze-ing Laughter (Yue Minjun, 2009), Morton Park at Denman and Davie, across Beach Avenue from
// English Bay Beach: fourteen 3 m bronze figures of the same bald man, eyes shut, mouth wide open in
// a laugh, each in his own pose (arms up, hands on knees, bent back, clutching his belly).
//
// Placement from the road data: Morton Park is the small triangle between Denman Street, Morton
// Avenue and Beach Avenue (corners at world (-19771, -8627), (-19843, -8700), (-19845, -8555)); the
// model sits at its centroid. Local -z faces the bay (west); the figures stand in a loose staggered
// grid on a low paved pad, about 18 x 14 m. About 2,600 triangles near (14 figures), ~400 far.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'amazing_laughter';
export const yaw = (270 * Math.PI) / 180;

const BRONZE = 0xa86f55; // pink-copper patina
const BRONZE_DARK = 0x7f4f3d;
const TEETH = 0xece6da;
const MOUTH = 0x3b1f1a;
const PAVING = 0xa9a49a;

// [x, z, turn (rad), pose 0..3] for the 14 figures
const FIGS = [
  [-6.6, -4.6, 0.1, 0], [-2.2, -5.2, -0.15, 1], [2.2, -4.7, 0.2, 2], [6.6, -5.1, -0.05, 3],
  [-4.8, 0.4, 0.25, 2], // (moved 2 m off the park tree at about (-4.4, -2.2)) [0.0, -1.0, -0.2, 0], [4.4, -1.5, 0.12, 1], [8.4, -1.2, -0.3, 3],
  [-6.8, 2.0, -0.1, 3], [-2.2, 2.2, 0.18, 1], [2.3, 1.9, -0.25, 0], [6.5, 2.3, 0.05, 2],
  [-4.0, 5.4, 0.3, 0], [0.6, 5.6, -0.1, 3],
];

/** one figure, local origin at its feet, facing -z */
function figure(b, pose, far) {
  if (far) {
    b.box(0, 0, 0, 0.9, 2.1, 0.5, BRONZE);
    b.box(0, 2.1, 0, 0.75, 0.85, 0.7, BRONZE);
    return;
  }
  const lean = pose === 3 ? -0.35 : pose === 1 ? 0.25 : 0; // 3 = bent back laughing, 1 = bent forward
  // legs
  for (const sx of [-1, 1]) b.box(sx * 0.24, 0, 0, 0.34, 1.25, 0.4, BRONZE_DARK, { taper: [1, 0.9] });
  // torso (lean: hips stay, shoulders move)
  const hip = [0, 1.2, 0];
  const sh = [0, 2.2, lean * 1.0];
  b.beam(hip, sh, 0.95, 0.55, BRONZE);
  // arms by pose
  const shoulder = (sx) => [sx * 0.55, 2.1, lean * 0.9];
  for (const sx of [-1, 1]) {
    let hand;
    if (pose === 0) hand = [sx * 0.95, 2.9, lean - 0.1]; // arms raised
    else if (pose === 1) hand = [sx * 0.35, 1.05, -0.35]; // hands on knees
    else if (pose === 2) hand = [sx * 0.3, 1.55, -0.32]; // clutching the belly
    else hand = [sx * 0.75, 1.5, 0.25]; // arms hanging back
    b.beam(shoulder(sx), hand, 0.26, 0.26, BRONZE);
  }
  // head: big, bald, tipped back
  const hx = 0;
  const hy = 2.25;
  const hz = lean * 1.1 + (pose === 3 ? 0.1 : 0);
  b.box(hx, hy, hz, 0.78, 0.82, 0.74, BRONZE, { taper: [1.0, 0.86] });
  // laughing mouth on the face (-z side), a fraction proud of it
  b.box(hx, hy + 0.12, hz - 0.385, 0.5, 0.26, 0.04, MOUTH);
  b.box(hx, hy + 0.3, hz - 0.42, 0.46, 0.09, 0.04, TEETH);
  b.box(hx, hy + 0.13, hz - 0.42, 0.42, 0.07, 0.04, TEETH);
}

function construct(ctx, far) {
  const b = new Builder();
  let g = 0;
  for (const [x, z] of FIGS) g = Math.min(g, ctx.heightAt(x, z));
  // low paved pad following the ground (sunk where the park slopes)
  b.box(0.8, g - 0.5, 0.2, 19.5, 0.62 - g, 14.5, PAVING, { taper: [1, 1] });
  for (const [x, z, turn, pose] of FIGS) {
    b.save().translate(x, 0.12, z).rotateY(turn);
    figure(b, pose, far);
    b.restore();
  }
  if (!far) b.bakeAO({ ground: 0.12, height: 2.4, base: 0.75 });
  return b.toObject(id + (far ? ':far' : ''));
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 350, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  let g = 0;
  for (const [x, z] of FIGS) g = Math.min(g, ctx.heightAt(x, z));
  return String(Math.round(g * 10));
}

export const colliders = FIGS.flatMap(([x, z]) => boxCollider(x, z, 1.0, 0.8, -0.5, 3.2));
export const beacon = { x: 0, y: 8, z: 0 };
