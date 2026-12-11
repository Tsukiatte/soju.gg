// Deep Cove: the little village on Indian Arm. The village itself (low shops on Gallant Ave, houses
// on the slopes) is generic buildings; this model adds the waterfront that makes the place: the public
// pier off Panorama Park with its lamp standards and T-shaped float, the kayak-rental docks with rows
// of bright kayaks, the marina floats with small white boats to the north-east, and a park shelter.
//
// Frame: world axes (no `yaw` export). Positions from work/landmark_ref/deep_cove.json: the cove
// water starts about x = 0 (local), the marina floats lie around (60..150, -110..-60), the kayak dock
// in front of the shore building at (-10, -25). The pier starts where the terrain drops under the
// water (found with ctx.heightAt along the pier line), so it always meets the real shore.
import { Builder, boxCollider } from '../kit.js';

export const id = 'deep_cove';

const DECK = 0x8b7055;
const PILE = 0x4d3f33;
const RAIL = 0xe8e4da;
const FLOAT = 0x9a9488;
const HULL = 0xf2f2ee;
const CABIN = 0xd8dcdc;
const WINDOW = 0x2c3b44;
const ROOF = 0x3f5c49;
const TIMBER = 0x6a4b33;
const KAYAKS = [0xd23a2a, 0xf0b62a, 0xe8752a, 0x2f8f5a, 0x2e6fbf, 0xd9d33a];
const WARM = [1.0, 0.84, 0.58];
const GREEN_NAV = [0.25, 1.0, 0.35];

const PIER = { z: 30, len: 62, w: 3.4, deck: 3.0 }; // deck height over the sea
const KAYAK_DOCK = { x: 8, z: -24 };
const MARINA = { x: 70, z: -112, fingers: 4, gap: 22, len: 52 };

const hash = (i) => {
  const v = Math.sin(i * 91.7 + 3.3) * 43758.5453;
  return v - Math.floor(v);
};

function shoreX(ctx, z) {
  if (!ctx.world) return 4;
  const sea = -ctx.groundY;
  for (let x = -40; x < 80; x += 2) if (ctx.heightAt(x, z) < sea + 0.8) return x;
  return 4;
}

function pier(b, ctx, far) {
  const sea = -ctx.groundY;
  const x0 = shoreX(ctx, PIER.z) - 10;
  const x1 = x0 + PIER.len;
  const y = sea + PIER.deck;
  const z = PIER.z;
  const hw = PIER.w / 2;
  // deck, piles every 6 m, railings, lamp standards, the T float at the end
  b.box((x0 + x1) / 2, y - 0.35, z, x1 - x0, 0.35, PIER.w, DECK, { bottom: true });
  for (let x = x0 + 3; x <= x1; x += far ? 12 : 6) {
    for (const sz of [-1, 1]) b.cylinder(x, sea - 3, z + sz * (hw - 0.2), 0.22, 0.22, y - sea + 2.7, PILE, { n: 5, top: false });
  }
  if (!far) {
    for (const sz of [-1, 1]) b.railing([[x0 + 6, y, z + sz * (hw - 0.1)], [x1, y, z + sz * (hw - 0.1)]], 1.05, RAIL, { post: 3, size: 0.09 });
    for (let x = x0 + 12; x <= x1; x += 16) {
      for (const sz of [-1, 1]) {
        b.cylinder(x, y, z + sz * (hw + 0.05), 0.08, 0.06, 3.6, PILE, { n: 5 });
        b.box(x, y + 3.6, z + sz * (hw + 0.05), 0.4, 0.45, 0.4, 0xf4ecd8, { emissive: [0.9, 0.8, 0.55] });
        b.light(x, y + 3.85, z + sz * (hw + 0.05), WARM, 2.2);
      }
    }
    // gangway down to the float
    b.beam([x1 - 1, y - 0.2, z], [x1 + 9, sea + 0.55, z], 1.4, 0.25, DECK);
  }
  b.box(x1 + 13, sea - 0.4, z, 8, 0.9, 22, FLOAT);
  b.light(x1 + 16.5, sea + 1.6, z - 10.5, GREEN_NAV, far ? 4 : 1.6, { kind: 'blink', period: 3 });
  return x1;
}

function kayakDock(b, ctx, far) {
  const sea = -ctx.groundY;
  const k = KAYAK_DOCK;
  const x = Math.max(k.x, shoreX(ctx, k.z) - 2);
  b.box(x + 12, sea - 0.4, k.z, 24, 0.85, 4, FLOAT);
  b.box(x + 22, sea - 0.4, k.z + 9, 4, 0.85, 14, FLOAT);
  if (far) return;
  // kayaks lined up on the float and rafted alongside
  for (let i = 0; i < 9; i++) {
    const c = KAYAKS[i % KAYAKS.length];
    const kx = x + 2.5 + i * 2.2;
    b.box(kx, sea + 0.45, k.z - 0.4, 0.62, 0.32, 4.6, c, { taper: [0.7, 0.6] });
  }
  for (let i = 0; i < 5; i++) {
    const c = KAYAKS[(i + 3) % KAYAKS.length];
    b.box(x + 25.2, sea - 0.1, k.z + 3.5 + i * 2.4, 4.8, 0.36, 0.62, c, { taper: [0.6, 0.7] });
  }
  // rental hut on the shore end
  const g = ctx.world ? ctx.heightAt(x - 4, k.z) : 0;
  // the shore falls away under the hut's water side: its walls reach 0.5 m below the lowest corner
  // (never deeper than 0.5 m under the sea surface)
  let foot = g - 1;
  if (ctx.world) for (const [dx, dz] of [[-3, -2.5], [3, -2.5], [3, 2.5], [-3, 2.5]]) foot = Math.min(foot, Math.max(sea - 0.5, ctx.heightAt(x - 4 + dx, k.z + dz) - 0.5));
  b.box(x - 4, foot, k.z, 6, g + 2.8 - foot, 5, TIMBER);
  b.gable(x - 4, g + 2.8, k.z, 6.6, 1.6, 5.6, ROOF, { axis: 'x', end: TIMBER });
  b.light(x - 0.8, g + 2.2, k.z, WARM, 2.4);
}

function boat(b, x, y, z, len, rot, seed, far) {
  b.save().translate(x, y, z).rotateY(rot);
  b.box(0, -0.5, 0, len * 0.34, 1.3, len, HULL, { taper: [0.8, 0.85] });
  b.box(0, 0.8, -len * 0.48, len * 0.2, 0.5, len * 0.08, HULL); // bow deck
  b.box(0, 0.8, len * 0.06, len * 0.24, 1.1, len * 0.4, CABIN);
  if (!far) {
    b.box(0, 1.2, -len * 0.14 - 0.03, len * 0.2, 0.45, 0.06, WINDOW);
    if (seed > 0.55) b.cylinder(0, 1.9, -len * 0.05, 0.06, 0.04, len * 0.9, RAIL, { n: 4 }); // sailboat mast
  }
  b.restore();
}

function marina(b, ctx, far) {
  const sea = -ctx.groundY;
  const m = MARINA;
  // main walkway float along the shore, fingers reaching east with boats moored on both sides
  b.box(m.x - 4, sea - 0.4, m.z + ((m.fingers - 1) * m.gap) / 2, 3, 0.8, (m.fingers - 1) * m.gap + 4, FLOAT);
  let n = 0;
  for (let f = 0; f < m.fingers; f++) {
    const z = m.z + f * m.gap;
    b.box(m.x + m.len / 2 - 4, sea - 0.4, z, m.len, 0.8, 2.2, FLOAT);
    const per = far ? 2 : 5;
    for (let i = 0; i < per; i++) {
      for (const side of [-1, 1]) {
        const s = hash(n++);
        if (s < 0.25) continue;
        const len = 7 + s * 5;
        boat(b, m.x + 4 + (i * (m.len - 8)) / per + 2, sea, z + side * (1.1 + len * 0.18 + 0.5), len, Math.PI / 2, s, far);
      }
    }
  }
}

function park(b, ctx) {
  // timber picnic shelter at the round spot in Panorama Park, and a flagpole with a lamp
  // 3.5 m east / 2 m south of the first placement: the roof overhung the end of the park lane at (-38.5, 18)
  const x = -31.5;
  const z = 25;
  const g0 = ctx.world ? ctx.heightAt(x, z) : 0;
  // on the sloping park the floor slab sits on the highest ground under the roof and runs down to
  // 0.5 m below the lowest (a low stone terrace on the downhill side), so the eaves clear the slope
  let g = g0;
  let lo = g0;
  if (ctx.world) {
    for (const [dx, dz] of [[-3.6, -3.6], [3.6, -3.6], [3.6, 3.6], [-3.6, 3.6], [0, -3.6], [3.6, 0], [0, 3.6], [-3.6, 0]]) {
      const h = ctx.heightAt(x + dx, z + dz);
      g = Math.max(g, h);
      lo = Math.min(lo, h);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(x + sx * 2.6, g + 0.1, z + sz * 2.6, 0.3, 2.7, 0.3, TIMBER);
  b.hip(x, g + 2.8, z, 7.2, 2.0, 7.2, ROOF, { ridge: 0 });
  const foot = Math.min(lo - 0.5, g - 1.42); // at least 0.5 m under the lowest ground, about 1.4 m under the highest
  b.box(x, foot, z, 5.6, g + 0.1 - foot, 5.6, 0xa29d92);
  b.cylinder(x + 10, g0 - 0.5, z + 8, 0.1, 0.07, 10.5, RAIL, { n: 5 });
  b.box(x + 10.9, g0 + 8.6, z + 8, 1.8, 0.9, 0.05, 0xd12b2b);
  b.light(x, g + 2.4, z, WARM, 3);
}

function construct(ctx, far) {
  const b = new Builder();
  b.ao = false;
  pier(b, ctx, far);
  kayakDock(b, ctx, far);
  marina(b, ctx, far);
  b.ao = true;
  if (!far) park(b, ctx);
  b.bakeAO({ ground: ctx.world ? -ctx.groundY : 0, height: 3, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, true),
};

/** the pier is fitted to the shoreline of the height grid */
export function signature(ctx) {
  return ctx.world ? String(shoreX(ctx, PIER.z)) : 'viewer';
}

export function colliders(ctx) {
  const x0 = shoreX(ctx, PIER.z) - 10;
  const sea = -ctx.groundY;
  // the pier as one solid block from the sea bed to its railings (boats and cars bump into it)
  return [
    ...boxCollider(x0 + PIER.len / 2 + 3, PIER.z, PIER.len - 6, PIER.w, sea - 3, sea + PIER.deck + 1.05),
  ];
}

export const beacon = { x: 20, y: 18, z: 30 };
