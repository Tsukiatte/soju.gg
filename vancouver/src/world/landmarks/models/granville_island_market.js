// Granville Island Public Market: the cluster of old industrial sheds at the north-west tip of
// Granville Island, under the Granville Bridge. Corrugated-metal walls in cream, teal, ochre and
// rust, grey gable roofs with a glazed clerestory on the main hall, big sliding doors, striped
// awnings on the waterfront side, a covered walkway along Johnston Street and the little
// mini-ferry dock with its rainbow boat. About 1,100 triangles, far LOD about 130.
//
// Frame: `yaw = 'data'` (bearing 50 deg = the sheds' long axis): local -Z runs north-east along
// the halls, +X points south-east (away from the water). Blocks are the Overture footprints from
// work/landmark_ref/granville_island_market.json rotated into this frame and squared off.
//
// The landmark is `replace: false`, so the generic extruded buildings are still drawn here. Every
// shed is therefore 0.4 m wider than its footprint and its eaves sit above the footprint's LiDAR
// p90 (the height the generic building uses): the generic box stays hidden inside.
import { Builder, polyCollider, boxCollider, shade } from '../kit.js';

export const id = 'granville_island_market';
export const yaw = 'data';

const CREAM = 0xe4dcc6;
const TEAL = 0x4f8a84;
const OCHRE = 0xcf9f45;
const RUST = 0x9c4434;
const RED = 0xb3342b;
const ROOF = 0x868c90;
const ROOF_DARK = 0x6c7175;
const ROOF_RED = 0x94503f;
const ROOF_BLUE = 0x6f7b84;
const SKY = 0x9cc0cc;
const PLINTH = 0x5b5852;
const DOOR = 0x3e4246;
const GLASS = 0x8fb3c0;
const AWN_A = 0xc8392e;
const AWN_B = 0xf1ece0;
const AWN_C = 0x2f7f5e;
const DOCK = 0x7d6d5a;
const FERRY_HULL = 0xf2f2ee;
const FERRY_STRIPES = [0xd83a2e, 0xf0a22c, 0xf2d23a, 0x3f9f4f, 0x2f6fc0, 0x7d4fa8];
const LAMP = [1.0, 0.82, 0.55];

const FOOT = -4.5; // walls run this far below the origin: the site falls ~4 m to the water
const OUT = 0.4; // sheds stand this far outside the generic footprint

/**
 * Sheds as rectangles in the rotated frame [x0, x1, z0, z1] (footprint bounds), eave height,
 * roof rise, ridge axis, wall colour, trim colour. Eaves = footprint LiDAR p90 + 0.5 m.
 */
const SHEDS = [
  { name: 'main', r: [-35.3, -9.1, -15.2, 28.9], eave: 9.0, rise: 3.4, axis: 'z', wall: CREAM, trim: RED, clere: true, sky: true },
  { name: 'mainNE', r: [-35.0, -8.7, -35.6, -15.2], eave: 9.0, rise: 3.2, axis: 'z', wall: CREAM, trim: RED },
  { name: 'mainTip', r: [-27.8, -17.7, -51.1, -35.6], eave: 9.0, rise: 1.8, axis: 'z', wall: CREAM, trim: RED },
  // mainSide's west edge sits 0.2 m inside the main hall (hidden there), so its wall is not in the
  // plane of the west shed's wall (both at -9.1 - OUT before)
  { name: 'mainSide', r: [-8.9, -5.8, -15.2, -2.3], eave: 9.0, rise: 0, axis: 'z', wall: CREAM, trim: RED },
  { name: 'west', r: [-9.1, 14.4, -7.3, 29.0], eave: 8.0, rise: 3.0, axis: 'z', wall: TEAL, trim: AWN_B, roof: ROOF_BLUE, sky: true },
  { name: 'north', r: [10.8, 47.8, -22.3, -7.1], eave: 7.0, rise: 2.6, axis: 'x', wall: OCHRE, trim: RED, roof: ROOF_RED },
  { name: 'eastA', r: [14.4, 34.2, -7.1, 29.1], eave: 8.8, rise: 2.8, axis: 'z', wall: RUST, trim: AWN_B, roof: ROOF_DARK, sky: true },
  { name: 'eastB', r: [34.2, 54.3, -7.1, 29.1], eave: 8.8, rise: 2.8, axis: 'z', wall: RUST, trim: AWN_B, roof: ROOF_DARK, sky: true },
];
/** covered walkway / stall row along Johnston Street (generic block 4.7 m high) */
const WALK = [-16.7, 44.1, 28.9, 31.2];
const WALK_TOP = 5.2;
const CANOPY_OUT = 1.7; // canopy overhang past the stall row's front (was 3.2: it reached over Johnston Street)
/** mini-ferry dock (named part `aquabus_dock`, rotated into this frame) */
const DOCK_AT = [62.0, -62.7];

/** mean terrain height under a block (0 in the viewer), so shopfronts and doors meet the pavement */
function groundUnder(ctx, r) {
  let sum = 0;
  for (const [x, z] of [[r[0], r[2]], [r[1], r[2]], [r[1], r[3]], [r[0], r[3]], [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2]]) sum += ctx.heightAt(x, z);
  return Math.max(-3.5, Math.min(1.5, sum / 5));
}

const rect = (r, o = 0) => [[r[0] - o, r[2] - o], [r[1] + o, r[2] - o], [r[1] + o, r[3] + o], [r[0] - o, r[3] + o]];

/**
 * Builder.windowRing on a rect(), minus what is inside a neighbouring shed (or, for low glazing, inside
 * the stall row) or within 10 cm of a neighbour's wall plane running across it. A wall wholly hidden is
 * dropped; with `clip` the hidden parts of a partly hidden wall are cut away too (used for the high strip
 * windows only: the low shopfronts keep whole walls, their hidden ends stay inside the neighbour).
 * Walls with nothing hidden get exactly the panels windowRing gives them.
 */
function shedWindows(b, s, y0, y1, color, o, clip) {
  const poly = rect(s.r, OUT + 0.08);
  const hiders = SHEDS.filter((q) => q !== s).map((q) => rect(q.r, OUT));
  if (y1 <= WALK_TOP - 0.4) hiders.push(rect(WALK, 0.4));
  for (let i = 0; i < 4; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % 4];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 3)) continue;
    const alongX = Math.abs(q[1] - p[1]) < 1e-6;
    const w = alongX ? p[1] : p[0]; // the wall's fixed coordinate
    const u0 = alongX ? p[0] : p[1];
    const u1 = alongX ? q[0] : q[1];
    // hidden spans of the wall in t (0 at p, 1 at q)
    const cut = [];
    for (const h of hiders) {
      const [lo, hi] = alongX ? [h[0][1], h[2][1]] : [h[0][0], h[2][0]];
      if (!(w > lo - 0.1 && w < hi + 0.1)) continue; // also panels a few cm behind or before its face
      const [a, c] = alongX ? [h[0][0], h[2][0]] : [h[0][1], h[2][1]];
      const ta = (a - u0) / (u1 - u0);
      const tc = (c - u0) / (u1 - u0);
      cut.push([Math.max(0, Math.min(ta, tc)), Math.min(1, Math.max(ta, tc))]);
    }
    cut.sort((m, n) => m[0] - n[0]);
    const pieces = [];
    let t = 0;
    for (const [a, c] of cut) {
      if (a > t) pieces.push([t, a]);
      t = Math.max(t, c);
    }
    if (t < 1) pieces.push([t, 1]);
    if (!pieces.length) continue;
    if (!clip || (pieces.length === 1 && pieces[0][0] === 0 && pieces[0][1] === 1)) {
      b.windowWall(q, p, y0, y1, color, { ...o, cols: Math.max(1, Math.round(len / (o.bay ?? 3.2))), seed: (o.seed ?? 0) + i });
      continue;
    }
    const at = (k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    for (const [ta, tb] of pieces) {
      const plen = len * (tb - ta);
      if (plen < 1.5) continue;
      const cols = Math.max(1, Math.round(plen / (o.bay ?? 3.2)));
      b.windowWall(at(tb), at(ta), y0, y1, color, { ...o, cols, seed: (o.seed ?? 0) + i });
    }
  }
}

function shed(b, s, detailed, ctx) {
  const [x0, x1, z0, z1] = s.r;
  const g = ctx ? groundUnder(ctx, s.r) : 0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0 + 2 * OUT;
  const d = z1 - z0 + 2 * OUT;
  // corrugated walls (top hidden under the roof), a dark concrete plinth and a trim band under the eaves
  b.box(cx, FOOT, cz, w, s.eave - FOOT, d, s.wall, { top: s.rise > 0 ? false : ROOF });
  if (detailed) {
    b.box(cx, FOOT, cz, w + 0.16, 0.9 - FOOT, d + 0.16, PLINTH, { top: shade(PLINTH, 1.2) });
    b.box(cx, s.eave - 0.7, cz, w + 0.14, 0.7, d + 0.14, s.trim, { top: false, bottom: true });
  }
  if (s.rise > 0) b.gable(cx, s.eave, cz, w, s.rise, d, s.roof ?? ROOF, { axis: s.axis, overhang: detailed ? 0.7 : 0, end: s.wall });
  if (!detailed) return;
  // skylight bands on both roof slopes (ridge along z), lifted 8 cm off the roof plane
  if (s.sky && s.axis === 'z') {
    const hw = w / 2;
    const yAt = (u) => s.eave + s.rise * (1 - u) + 0.08;
    for (const sg of [-1, 1]) {
      const ua = 0.3;
      const ub = 0.5;
      const xa = cx + sg * ua * hw;
      const xb = cx + sg * ub * hw;
      for (let zz = z0 + 3; zz < z1 - 4; zz += 8) {
        const zb = Math.min(zz + 6, z1 - 3);
        b.quad([xa, yAt(ua), zz], [xb, yAt(ub), zz], [xb, yAt(ub), zb], [xa, yAt(ua), zb], SKY, { out: [sg * s.rise / hw, 1, 0], emissive: [0.45, 0.4, 0.3] });
      }
    }
  }

  // shopfront glazing low on every wall, warm at night
  shedWindows(b, s, g + 1.2, g + 3.6, shade(s.trim, 0.8), { style: 'curtain', bay: 3.4, rows: 1, lit: 0.85, minLen: 6, seed: s.eave * 7 });
  // high strip windows under the eaves
  shedWindows(b, s, s.eave - 2.6, s.eave - 1.2, s.wall, { style: 'ribbon', bay: 4, rows: 1, lit: 0.5, minLen: 8, seed: 3 + s.eave }, true);

  // big sliding doors on the gable ends (red frame, dark leaf)
  const ends = s.axis === 'z' ? [[cx, z0 - OUT, -1], [cx, z1 + OUT, 1]] : [[x0 - OUT, cz, -1], [x1 + OUT, cz, 1]];
  for (const [ex, ez, sg] of ends) {
    const span = s.axis === 'z' ? w : d;
    if (span < 12) continue;
    const gy = Math.min(g, ctx.heightAt(ex, ez));
    const dw = Math.min(7, span * 0.3);
    if (s.axis === 'z') {
      b.box(ex, gy - 0.3, ez + sg * 0.1, dw + 0.8, 5.6 + g - gy, 0.3, s.trim);
      b.box(ex, gy, ez + sg * 0.22, dw, 4.9 + g - gy, 0.18, DOOR, { emissive: [0.5, 0.36, 0.18] }); // 6 cm proud of the frame
    } else {
      b.box(ex + sg * 0.1, gy - 0.3, ez, 0.3, 5.6 + g - gy, dw + 0.8, s.trim);
      b.box(ex + sg * 0.22, gy, ez, 0.18, 4.9 + g - gy, dw, DOOR, { emissive: [0.5, 0.36, 0.18] }); // 6 cm proud of the frame
    }
  }

  // clerestory monitor along the ridge of the main hall
  if (s.clere) {
    const mz0 = z0 + 4;
    const mz1 = z1 - 4;
    const mw = 6;
    const y = s.eave + s.rise - 1.0;
    b.box(cx, y, (mz0 + mz1) / 2, mw, 2.2, mz1 - mz0, CREAM, { top: false });
    b.windowWall([cx - mw / 2, mz0], [cx - mw / 2, mz1], y + 0.4, y + 1.9, CREAM, { style: 'ribbon', cols: 12, rows: 1, lit: 0.9 });
    b.windowWall([cx + mw / 2, mz1], [cx + mw / 2, mz0], y + 0.4, y + 1.9, CREAM, { style: 'ribbon', cols: 12, rows: 1, lit: 0.9 });
    b.gable(cx, y + 2.2, (mz0 + mz1) / 2, mw, 1.1, mz1 - mz0, ROOF_DARK, { axis: 'z', overhang: 0.5, end: CREAM });
  }
}

/** striped canvas awnings along a wall at x = xw facing -X, from z0 to z1 */
function awnings(b, xw, z0, z1) {
  const seg = 2.4;
  const n = Math.floor((z1 - z0) / seg);
  const y = 3.9;
  const depth = 2.2;
  const drop = 0.9;
  for (let i = 0; i < n; i++) {
    const za = z0 + i * seg;
    const zb = za + seg;
    const c = i % 2 ? AWN_B : i % 4 === 0 ? AWN_A : AWN_C;
    b.quad([xw, y, za], [xw, y, zb], [xw - depth, y - drop, zb], [xw - depth, y - drop, za], c, { out: [-0.4, 1, 0], double: true });
    b.quad([xw - depth, y - drop, za], [xw - depth, y - drop, zb], [xw - depth, y - drop - 0.35, zb], [xw - depth, y - drop - 0.35, za], shade(c, 0.85), { out: [-1, 0, 0] });
  }
  for (let z = z0 + seg * 2; z < z1 - 1; z += seg * 4) b.light(xw - 1.6, y - 1.2, z, LAMP, 2.2);
}

function walkway(b, detailed) {
  const [x0, x1, z0, z1] = WALK;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // stall row (hides the generic block) with an overhanging canopy towards the street (+Z). Johnston
  // Street's kerb runs at local z ~33.6 here: the canopy stops at z1 + CANOPY_OUT (0.7 m short of it) and
  // its posts stand on the stall-row apron, not in the lane.
  b.box(cx, FOOT, cz, x1 - x0 + 0.8, WALK_TOP - 0.4 - FOOT, z1 - z0 + 0.8, CREAM, { top: false });
  const cBack = z0 - 0.4;
  const cFront = z1 + CANOPY_OUT;
  b.box(cx, WALK_TOP - 0.4, (cBack + cFront) / 2, x1 - x0 + 1.2, 0.4, cFront - cBack, RED, { bottom: shade(RED, 0.6), top: ROOF });
  if (!detailed) return;
  b.windowWall([x0 - 0.4, z1 + 0.4], [x1 + 0.4, z1 + 0.4], 0.6, 3.4, shade(RED, 0.8), { style: 'curtain', cols: 18, rows: 1, lit: 0.85 });
  for (let x = x0 + 2; x < x1; x += 7.5) {
    b.box(x, 0, cFront - 0.3, 0.22, WALK_TOP - 0.4, 0.22, RED, { top: false });
    b.light(x, WALK_TOP - 0.8, cFront - 0.8, LAMP, 2.0);
  }
}

function ferryDock(b, ctx) {
  const sea = -ctx.groundY + 0.35; // dock deck floats just above the water plane
  const [dx, dz] = DOCK_AT;
  b.save().translate(dx, 0, dz);
  // gangway from the shore and a floating deck
  b.box(-7, sea, 0, 10, 0.45, 2.2, DOCK, { bottom: true });
  b.box(1.5, sea - 0.3, 0, 7, 0.75, 4.2, DOCK, { bottom: true });
  for (const sz of [-1, 1]) b.box(-1.5, sea - 3, sz * 2.4, 0.4, 5.2, 0.4, PLINTH);
  b.light(4.5, sea + 2.2, 1.9, LAMP, 2.2);
  b.box(4.5, sea + 0.45, 1.9, 0.12, 1.8, 0.12, DOOR, { top: false });
  // the little rainbow mini-ferry alongside
  const fy = -ctx.groundY + 0.05;
  b.save().translate(1.5, fy, -4.6);
  b.box(0, 0, 0, 7.2, 1.0, 2.7, FERRY_HULL, { taper: [0.88, 0.92], bottom: true });
  FERRY_STRIPES.forEach((c, i) => b.box(-2.6 + i * 1.04, 0.55, 0, 1.0, 0.32, 2.62, c, { top: false }));
  b.box(-0.6, 1.0, 0, 4.4, 1.25, 2.2, GLASS, { top: false, emissive: [0.4, 0.33, 0.2] });
  b.box(-0.6, 2.25, 0, 4.9, 0.18, 2.5, FERRY_HULL, { bottom: true });
  b.restore();
  b.restore();
}

export function build(ctx) {
  const b = new Builder();
  for (const s of SHEDS) shed(b, s, true, ctx);
  walkway(b, true);
  // the waterfront (north-west, -X) face of the main hall: awnings, plus lamps on the roof edge
  awnings(b, -35.3 - OUT - 0.08, -30, 26);
  // plain red sign board high on the waterfront wall (no lettering), lit at night
  const xs = -35.3 - OUT;
  b.box(xs - 0.2, 5.2, 4, 0.3, 2.0, 16, RED, { emissive: [0.5, 0.08, 0.05] });
  b.box(xs - 0.38, 5.6, 4, 0.08, 1.2, 14.4, AWN_B, { emissive: [0.9, 0.85, 0.7] });
  for (const s of SHEDS) {
    if (s.rise <= 0) continue;
    const [x0, x1, z0, z1] = s.r;
    if (s.axis === 'z') for (const z of [z0 - OUT - 0.4, z1 + OUT + 0.4]) b.light((x0 + x1) / 2, s.eave + s.rise - 1.2, z, LAMP, 2.6);
  }
  b.bakeAO({ ground: 0, height: 5, base: 0.7 });
  b.ao = false;
  ferryDock(b, ctx);
  return b.toObject(id);
}

export const lod = {
  distance: 800,
  far() {
    const b = new Builder();
    for (const s of SHEDS) shed(b, s, false);
    walkway(b, false);
    b.bakeAO({ ground: 0, height: 5, base: 0.7 });
    return b.toObject(id + ':far');
  },
};

export const colliders = [
  ...SHEDS.flatMap((s) => polyCollider(rect(s.r, OUT), FOOT, s.eave)),
  ...boxCollider((WALK[0] + WALK[1]) / 2, (WALK[2] + WALK[3]) / 2, WALK[1] - WALK[0] + 0.8, WALK[3] - WALK[2] + 0.8, FOOT, WALK_TOP),
];

export const beacon = { x: -22, y: 18, z: -5 };
