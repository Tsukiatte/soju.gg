// Simon Fraser University, east entrance sign: the same board-formed concrete wall as the west sign
// (sfu_sign_west.js signWall), at the junction of University Drive East and Tower Road, where traffic
// coming round the mountain from Burnaby Mountain Parkway turns into the campus. Stands on the lawn in
// the north corner of the junction, turned to face the junction and the traffic arriving from the
// south-west.
import { Builder, boxCollider } from '../kit.js';
import { signWall } from './sfu_sign_west.js';

export const id = 'sfu_sign_east';

const DEG = Math.PI / 180;
const FACING = 200;
const LEN = 14;
const H = 2.8; // 2.0 was hidden behind the verge of University Drive East from the lanes (driver eye, 45-70 m)
const OPTS = { cx: 0, cz: 0, facing: FACING, len: LEN, h: H, text: 'SIMON FRASER UNIVERSITY', cap: 0.68 };

function construct(ctx, far) {
  const b = new Builder();
  signWall(b, ctx, OPTS, far);
  b.bakeAO({ ground: 0, height: 3, base: 0.75 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const c = Math.cos(FACING * DEG);
  const s = Math.sin(FACING * DEG);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 8; i++) {
    const x = -LEN / 2 + (LEN * i) / 8;
    const g = ctx.heightAt(x * c, x * s);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return boxCollider(0, 0, LEN + 0.2, 0.9, lo - 1, hi + H, -FACING * DEG);
}

export const beacon = { x: 0, y: 6, z: 0 };
