// Lynn Canyon Suspension Bridge (1912): a free, narrow, very wobbly 48 m footbridge over Lynn Creek
// in Lynn Canyon Park. Plank deck about 1.2 m wide, chain-link mesh sides up to the handrail cables,
// load cables under the deck edges, small timber portals and concrete cable anchors on both rims.
// Not drivable (a set-piece down the canyon). Same construction as capilano_suspension_bridge.js.
//
// Frame: `yaw = 'data'` (bearing 60 deg): local -z runs along the bridge towards the north-east rim,
// station s = metres from the origin (canyon centre), z = -s. The rims are read from the terrain
// (ctx.heightAt). The real deck is 50 m above the creek; the game's height grid has a wider, shallower
// V here (rims about 24 m above the origin), and the bridge hangs between the grid's rims.
import { Builder, boxCollider } from '../kit.js';

export const id = 'lynn_canyon_bridge';
export const yaw = 'data';

const PLANK = 0x7d5e43;
const CABLE = 0x3d4246;
const MESH = 0x6f7a74;
const TIMBER = 0x6b4a2f;
const TIMBER_DARK = 0x4a3221;
const ROOF = 0x4f4a42;
const CONCRETE = 0x9b988f;
const LIGHTS = [1.0, 0.85, 0.5];

const SPAN = 48;
const SAG = 2.2;
const RIM_FALLBACK = 24; // viewer: rims above the canyon-floor origin (from the in-game height grid)
const DECK_W = 1.2;
const RAIL_H = 1.35;
const SEGMENTS = 12;

function layout(ctx) {
  const s0 = -SPAN / 2;
  const s1 = SPAN / 2;
  const rim = (s) => (ctx.world ? ctx.heightAt(0, -s) : RIM_FALLBACK);
  const yA = rim(s0) + 0.6;
  const yB = rim(s1) + 0.6;
  const deckY = (s) => {
    const u = (s - s0) / SPAN;
    return yA + (yB - yA) * u - 4 * SAG * u * (1 - u);
  };
  const pts = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const s = s0 + (SPAN * i) / SEGMENTS;
    pts.push([0, deckY(s), -s]);
  }
  return { s0, s1, yA, yB, deckY, pts, rim };
}

function portal(b, ctx, s, dir, far) {
  // dir = -1 on the west rim, +1 on the east rim; the portal and its anchors stand back from the deck end
  const z = -s - dir * 3; // portal stands 3 m back from the deck end, on the rim
  const g = ctx.world ? ctx.heightAt(0, z) : RIM_FALLBACK;
  b.save().translate(0, g, z);
  for (const sx of [-1, 1]) b.box(sx * 1.6, -1.5, 0, 0.45, 5.5, 0.45, TIMBER); // tops 0.1 m inside the lintel
  b.box(0, 3.6, 0, 4.2, 0.5, 0.6, TIMBER_DARK);
  b.gable(0, 4.1, 0, 4.6, 1.3, 1.6, ROOF, { axis: 'x', end: TIMBER_DARK, overhang: 0.2 });
  // concrete anchor blocks the cables run into, behind the portal
  for (const sx of [-1, 1]) b.box(sx * 1.4, -2, -dir * 4.5, 1.8, 3.0, 3.0, CONCRETE);
  if (!far) b.light(0, 3.3, -dir * 0.4, LIGHTS, 2.4);
  b.restore();
  return g;
}

function construct(ctx, far) {
  const L = layout(ctx);
  const b = new Builder();
  b.ao = false;
  const { pts } = L;
  const hw = DECK_W / 2;
  // plank deck with a darker underside stringer, load cables under the edges
  b.strip(pts, -hw, hw, -0.18, 0, PLANK, { caps: true });
  if (!far) {
    b.strip(pts, -hw - 0.08, -hw + 0.06, -0.42, -0.18, TIMBER_DARK, { faces: 'blr' });
    b.strip(pts, hw - 0.06, hw + 0.08, -0.42, -0.18, TIMBER_DARK, { faces: 'blr' });
    // chain-link mesh sides (thin walls) between the deck and the handrail cables
    for (const sx of [-1, 1]) {
      const t = sx * (hw + 0.02);
      b.strip(pts, Math.min(t, t + sx * 0.06), Math.max(t, t + sx * 0.06), 0.05, RAIL_H - 0.12, MESH, { faces: 'lrt' });
    }
  }
  // handrail cables, load cables, hangers every second station, string lights
  for (const sx of [-1, 1]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      b.tube([a[0] + sx * (hw + 0.06), a[1] + RAIL_H, a[2]], [c[0] + sx * (hw + 0.06), c[1] + RAIL_H, c[2]], far ? 0.22 : 0.1, CABLE, { n: 3 });
      if (!far) b.tube([a[0] + sx * (hw - 0.1), a[1] - 0.5, a[2]], [c[0] + sx * (hw - 0.1), c[1] - 0.5, c[2]], 0.09, CABLE, { n: 3 });
      // hangers as square rods turned 45 deg: no face shares the mesh panels' planes
      if (!far && i % 2 === 0 && i > 0) b.tube([a[0] + sx * (hw + 0.06), a[1] - 0.5, a[2]], [a[0] + sx * (hw + 0.06), a[1] + RAIL_H, a[2]], 0.064, CABLE, { n: 4 });
      if (i % (far ? 4 : 2) === 1) b.light(a[0] + sx * (hw + 0.06), a[1] + RAIL_H + 0.15, a[2], LIGHTS, far ? 4 : 1.6);
    }
  }
  b.ao = true;
  portal(b, ctx, L.s0, -1, far);
  portal(b, ctx, L.s1, 1, far);
  b.bakeAO({ ground: L.rim(L.s1), height: 4, base: 0.75 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 450,
  far: (ctx) => construct(ctx, true),
};

/** the rims come from the terrain height grid */
export function signature(ctx) {
  if (!ctx.world) return 'viewer';
  return Math.round(ctx.heightAt(0, SPAN / 2)) + ',' + Math.round(ctx.heightAt(0, -SPAN / 2));
}

export function colliders(ctx) {
  const L = layout(ctx);
  const out = [];
  for (const [s, dir] of [[L.s0, -1], [L.s1, 1]]) {
    const z = -s - dir * 3;
    const g = ctx.heightAt(0, z);
    for (const sx of [-1, 1]) out.push(...boxCollider(sx * 1.4, z - dir * 4.5, 1.8, 3.0, g - 2, g + 1));
  }
  return out;
}

/** discovery marker over the middle of the deck (the origin is on the canyon floor) */
export const beacon = { x: 0, y: 32, z: 0 };
