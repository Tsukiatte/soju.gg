// Westminster Quay, New Westminster: the two-storey River Market hall with its glass-gabled steel
// roof on the Fraser waterfront, the timber boardwalk esplanade with lamps and railing, and the
// 9.75 m "World's Tallest Tin Soldier" in red tunic and black busby. World axes (footprint pasted
// from the sheet), about 1,100 triangles, far LOD about 150.
//
// Measured from work/landmark_ref/new_westminster_quay.{png,json} (local metres, +x east, +z south):
// HALL = Overture "River Market" outline (tag 9.4 m, LiDAR p50 10.8 / p90 13 m) grown 0.55 m so the
// generic building still drawn there (replace: false, a 13 m box) stays inside; walls to 13.4 m, gable roof
// ridge 16.4 m over the main bar (stations s -44..50, offsets t -17..3 along bearing 72 deg).
// The boardwalk runs along the river side, the soldier stands off the east end of the hall.
import { Builder, polyCollider, boxCollider } from '../kit.js';

export const id = 'new_westminster_quay';

const WALL = 0xcfc9bb;
const STEEL = 0x2f5a4a;
const ROOF = 0x667b73;
const GLASS = 0x8fb3c0;
const TIMBER = 0x8b6c4c;
const RED = 0xb3231d;
const NAVY = 0x1f2840;
const BLACK = 0x1a1a1c;
const WHITE = 0xeeeeea;
const SKIN = 0xd9a77f;
const GOLD = 0xc9a23a;
const WARM = [1.0, 0.86, 0.62];
const LAMP = [1.0, 0.9, 0.7];

const BEARING = (72 * Math.PI) / 180;
const EAVES = 13.4; // the generic box drawn on this footprint is 13 m (LiDAR p90), so the walls must clear it
const RIDGE = 16.4;
const BAR = { s0: -44, s1: 50, t0: -17, t1: 3 };
const WALK = { s0: -75, s1: 85, t0: 38, t1: 46 };
const SOLDIER = { s: 64, t: 22 };

// north wall (39.0, -31.8)..(-45.9, -4.2) set 1.95 m back from the Overture line so it stands 6.5 m off the
// centreline of Quayside Drive (11.5 m carriageway) instead of 0.9 m inside its kerb
const HALL = [[-1.5, 36.1], [2.4, 27.9], [-0.3, 19.9], [16.3, 14.5], [15.3, 11.3], [33.1, 5.3], [31.3, -0.1], [48.5, -5.8], [53, -14.1],
  [47.8, -29.8], [39.0, -31.8], [-45.9, -4.2], [-50.5, 2.3], [-45.6, 17.2], [-37.3, 21.5], [-28.9, 18.7], [-23.1, 36.2], [-14.7, 39.7]];

const AX = [Math.sin(BEARING), -Math.cos(BEARING)];
const RT = [-AX[1], AX[0]];
/** station s along bearing 72 deg, offset t to its right -> sheet [x, z] */
const W = (s, t) => [AX[0] * s + RT[0] * t, AX[1] * s + RT[1] * t];

function footY(ctx) {
  let m = 0;
  for (const p of HALL) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}
/** boardwalk deck level: just above the highest ground along it (it is level, like the real one) */
function deckY(ctx) {
  let m = -Infinity;
  for (let s = WALK.s0; s <= WALK.s1; s += 10) {
    for (const t of [WALK.t0, WALK.t1]) {
      const [x, z] = W(s, t);
      m = Math.max(m, ctx.heightAt(x, z));
    }
  }
  return Math.max(m, -ctx.groundY) + 0.35;
}

function soldier(b, ctx) {
  const [x, z] = W(SOLDIER.s, SOLDIER.t);
  const g = ctx.heightAt(x, z);
  b.save().translate(x, g, z).yaw(BEARING + Math.PI / 2); // faces the river (south-south-east)
  b.box(0, -1, 0, 3.2, 1.6, 3.2, 0x8d8a83); // plinth
  const y0 = 0.6;
  for (const sx of [-1, 1]) {
    b.box(sx * 0.45, y0, 0, 0.7, 0.6, 0.9, BLACK); // boots
    b.box(sx * 0.45, y0 + 0.6, 0, 0.62, 3.0, 0.62, NAVY); // legs
  }
  b.box(0, y0 + 3.6, 0, 1.9, 2.6, 1.1, RED, { taper: [1.05, 1] }); // tunic
  b.box(0, y0 + 3.9, 0, 1.95, 0.3, 1.15, WHITE); // belt
  for (const sx of [-1, 1]) {
    b.box(sx * 1.2, y0 + 3.8, 0, 0.5, 2.4, 0.55, RED); // arms
    b.box(sx * 1.2, y0 + 3.5, 0, 0.42, 0.35, 0.45, WHITE); // gloves
    b.box(sx * 0.75, y0 + 6.1, 0, 0.55, 0.2, 0.8, GOLD); // epaulettes (top 0.1 m over the tunic and arm tops)
  }
  b.box(0, y0 + 6.2, 0, 0.5, 0.35, 0.5, SKIN); // neck
  b.box(0, y0 + 6.5, 0, 0.85, 0.85, 0.85, SKIN); // head
  b.cylinder(0, y0 + 7.15, 0, 0.62, 0.55, 2.0, BLACK, { n: 8 }); // busby
  b.tube([1.45, y0 + 3.4, -0.15], [1.45, y0 + 7.2, -0.15], 0.1, BLACK, { n: 4 }); // rifle
  b.restore();
  b.light(x, g + 0.4, z, LAMP, 4);
  return [x, z, g];
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  // the hall: walls, flat roof round the edges, steel band at the eaves
  b.prism(HALL, foot, EAVES - 0.8, WALL, { top: false });
  b.prism(HALL, EAVES - 0.8, EAVES, STEEL, { top: ROOF });
  if (!far) {
    b.windowRing(HALL, 0.4, 4.2, WALL, { style: 'curtain', bay: 3.5, rows: 1, lit: 0.8, minLen: 4 });
    b.windowRing(HALL, 5.4, EAVES - 1.8, WALL, { style: 'punched', bay: 3.5, rows: 2, lit: 0.55, minLen: 4, seed: 6 });
  }
  // glass-gabled steel roof over the main bar
  const sm = (BAR.s0 + BAR.s1) / 2;
  const tm = (BAR.t0 + BAR.t1) / 2;
  const len = BAR.s1 - BAR.s0;
  const wid = BAR.t1 - BAR.t0;
  b.save().yaw(BEARING);
  b.gable(tm, EAVES, -sm, wid, RIDGE - EAVES, len, ROOF, { axis: 'z', end: GLASS });
  // lit glass in the two gable ends (a hair outside the roof's own end triangles)
  for (const e of [-1, 1]) {
    const z = -sm + e * (len / 2 + 0.08);
    b.tri([tm - wid / 2 + 0.6, EAVES + 0.2, z], [tm + wid / 2 - 0.6, EAVES + 0.2, z], [tm, RIDGE - 0.4, z], GLASS, { out: [0, 0, e], emissive: WARM });
  }
  if (!far) {
    // ridge skylight and steel ribs over the roof
    b.box(tm, RIDGE - 0.6, -sm, 2.4, 1.0, len - 4, GLASS, { taper: [0.3, 1], emissive: WARM });
    for (let i = 0; i <= 8; i++) {
      const z = -BAR.s0 - (len * i) / 8;
      for (const e of [-1, 1]) b.beam([tm + e * (wid / 2 + 0.2), EAVES + 0.1, z], [tm, RIDGE + 0.15, z], 0.35, 0.35, STEEL);
    }
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 5, base: 0.72 });

  // boardwalk esplanade along the river with railing and lamp standards
  if (!far) {
    const y = deckY(ctx);
    const pts = [];
    for (let s = WALK.s0; s <= WALK.s1; s += 20) {
      const [x, z] = W(s, 0);
      pts.push([x, y, z]);
    }
    b.strip(pts, WALK.t0, WALK.t1, -0.3, 0, TIMBER, { caps: true });
    for (let s = WALK.s0; s <= WALK.s1; s += 16) {
      const [x, z] = W(s, WALK.t1 - 0.5);
      b.box(x, Math.min(y - 6, ctx.heightAt(x, z) - 1), z, 0.4, y - 0.3 - Math.min(y - 6, ctx.heightAt(x, z) - 1), 0.4, TIMBER, { top: false });
    }
    const rail = [];
    for (let s = WALK.s0; s <= WALK.s1; s += 20) {
      const [x, z] = W(s, WALK.t1 - 0.2);
      rail.push([x, y, z]);
    }
    b.railing(rail, 1.1, STEEL, { post: 3, size: 0.09 });
    for (let s = WALK.s0 + 8; s <= WALK.s1; s += 24) {
      const [x, z] = W(s, WALK.t0 + 0.6);
      b.cylinder(x, y, z, 0.12, 0.1, 4.2, STEEL, { n: 5 });
      b.box(x, y + 4.2, z, 0.5, 0.5, 0.5, GLASS, { emissive: LAMP });
      b.light(x, y + 4.45, z, LAMP, 3.5);
    }
    soldier(b, ctx);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return Math.round(footY(ctx)) + ':' + Math.round(deckY(ctx) * 4);
}

export function colliders(ctx) {
  const [x, z] = W(SOLDIER.s, SOLDIER.t);
  const g = ctx.heightAt(x, z);
  return [...polyCollider(HALL, footY(ctx), EAVES), ...boxCollider(x, z, 3.2, 3.2, g - 1, g + 2, -BEARING)];
}

export const beacon = { x: 0, y: 22, z: 0 };
