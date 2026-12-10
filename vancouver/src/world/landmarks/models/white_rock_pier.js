// White Rock Pier (1914, 470 m, the longest pier in Canada) and the white rock itself.
// A timber deck on paired pilings running due south from the promenade into Semiahmoo Bay, post
// railings, lamp standards, a wider landing at the head; on the beach to the east the 486-tonne
// granite boulder, painted white. Area landmark, `replace: false` (about 2,600 triangles, far ~400).
//
// Positions are the named parts of the landmark (work/landmark_ref/white_rock_pier.png):
// pier_foot (local 0.6, -231.9), pier_head (-0.5, 231.7), white_rock_boulder (234.1, -115.7).
// The origin is over the water, so y = 0 is sea level; the deck rides 4.6 m above it and never
// drops below the beach at the foot (ctx.heightAt).
import { Builder, circleCollider } from '../kit.js';

export const id = 'white_rock_pier';

const DECK = 0x9a8466;
const DECK_EDGE = 0x6e5c46;
const PILE = 0x4b3d30;
const RAIL = 0xe6e2d8;
const LAMP_POST = 0x2f3a36;
const ROCK = 0xf1efe8;
const LAMP = [1.0, 0.86, 0.6];

const FOOT = [0.6, -231.9];
const HEAD = [-0.5, 231.7];
const ROCK_AT = [234.1, -115.7];
const DECK_Y = 4.6; // above sea level
const DECK_W = 5.8;
const PILE_STEP = 9;
const LAMP_STEP = 27;
const SEA_BED = -6;

function partOr(ctx, name, fb) {
  const p = ctx && ctx.part ? ctx.part(name) : null;
  return p || fb;
}

function layout(ctx) {
  const foot = partOr(ctx, 'pier_foot', FOOT);
  const head = partOr(ctx, 'pier_head', HEAD);
  const rock = partOr(ctx, 'white_rock_boulder', ROCK_AT);
  const h = (x, z) => (ctx && ctx.heightAt ? ctx.heightAt(x, z) : 0);
  const len = Math.hypot(head[0] - foot[0], head[1] - foot[1]);
  const at = (s) => {
    const t = s / len;
    const x = foot[0] + (head[0] - foot[0]) * t;
    const z = foot[1] + (head[1] - foot[1]) * t;
    return [x, Math.max(DECK_Y, h(x, z) + 0.9), z];
  };
  return { foot, head, rock, len, at, h };
}

function construct(ctx, far) {
  const L = layout(ctx);
  const b = new Builder();
  b.ao = false; // deck and piles stand in water: no ground-based AO
  // deck as a slab following the stations (rises onto the beach at the foot if needed)
  const pts = [];
  const step = far ? 46 : 18;
  for (let s = 0; s <= L.len + 0.01; s += step) pts.push(L.at(Math.min(s, L.len)));
  if (pts[pts.length - 1][2] < L.head[1] - 0.5) pts.push(L.at(L.len));
  b.strip(pts, -DECK_W / 2, DECK_W / 2, -0.55, 0, DECK_EDGE, { top: DECK, caps: true });
  // landing at the head
  const end = L.at(L.len);
  b.box(end[0], end[1] - 0.55, end[2] + 6, 16, 0.55, 12, DECK_EDGE, { top: DECK, bottom: true });

  // pilings in pairs, cross beams
  const pstep = far ? PILE_STEP * 3 : PILE_STEP;
  for (let s = 4; s < L.len; s += pstep) {
    const p = L.at(s);
    const ground = Math.max(SEA_BED, L.h(p[0], p[2]) - 1.5);
    if (p[1] - ground < 1.2) continue;
    for (const side of [-1, 1]) b.cylinder(p[0] + side * (DECK_W / 2 - 0.4), ground, p[2], 0.24, 0.24, p[1] - 0.5 - ground, PILE, { n: far ? 3 : 4, top: false });
    if (!far) b.box(p[0], p[1] - 1.35, p[2], DECK_W, 0.5, 0.4, PILE);
  }
  for (const [dx, dz] of [[-7, 1], [7, 1], [-7, 11], [7, 11]]) {
    const ground = Math.max(SEA_BED, L.h(end[0] + dx, end[2] + dz) - 1.5);
    b.cylinder(end[0] + dx, ground, end[2] + dz, 0.3, 0.3, end[1] - 0.5 - ground, PILE, { n: 4, top: false });
  }

  if (!far) {
    // railings: a top rail on each side and posts every 6 m; lamp standards in between
    for (const side of [-1, 1]) {
      const off = side * (DECK_W / 2 - 0.12);
      const rail = pts.map((p) => [p[0] + off, p[1] + 1.05, p[2]]);
      for (let i = 0; i < rail.length - 1; i++) b.beam(rail[i], rail[i + 1], 0.12, 0.12, RAIL);
      for (let s = 0; s <= L.len; s += 6) {
        const p = L.at(s);
        b.box(p[0] + off, p[1], p[2], 0.12, 1.05, 0.12, RAIL, { top: false });
      }
    }
    for (let s = LAMP_STEP / 2; s < L.len; s += LAMP_STEP) {
      const p = L.at(s);
      for (const side of [-1, 1]) {
        if ((Math.round(s / LAMP_STEP) + (side > 0 ? 1 : 0)) % 2) continue; // staggered, one side at a time
        const x = p[0] + side * (DECK_W / 2 - 0.25);
        b.cylinder(x, p[1], p[2], 0.09, 0.07, 3.6, LAMP_POST, { n: 4, top: false });
        b.box(x, p[1] + 3.6, p[2], 0.42, 0.5, 0.42, LAMP_POST, { emissive: LAMP, taper: 0.7 });
        b.light(x, p[1] + 3.75, p[2], LAMP, 2.6);
      }
    }
  } else {
    for (let s = 20; s < L.len; s += 60) {
      const p = L.at(s);
      b.light(p[0], p[1] + 3.7, p[2], LAMP, 5);
    }
  }
  b.light(end[0], end[1] + 3, end[2] + 11, [1, 0.3, 0.2], far ? 6 : 3, { kind: 'blink', period: 3 });

  // the white rock, half buried in the beach
  b.ao = true;
  const g = L.h(L.rock[0], L.rock[1]);
  b.save().translate(L.rock[0], g + 1.2, L.rock[1]).rotateY(0.6);
  b.icosphere(0, 0, 0, 3.6, far ? 1 : 2, (n, i) => (i % 5 === 0 ? 0xe4e1d8 : ROCK), { minY: -1.6 });
  b.restore();
  b.bakeAO({ ground: g, height: 4, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, true),
};

export function colliders(ctx) {
  const L = layout(ctx);
  const g = L.h(L.rock[0], L.rock[1]);
  return circleCollider(L.rock[0], L.rock[1], 3.4, g - 1, g + 4.5, 8);
}

/** discovery marker over the middle of the pier */
export const beacon = { x: 0, y: 16, z: 0 };
