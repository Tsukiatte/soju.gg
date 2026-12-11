// CN Second Narrows Rail Bridge (1969), just east of the Ironworkers Memorial Bridge: single-track
// railway with a 152 m vertical-lift span over the main channel next to the Vancouver (south) shore,
// hung between two steel lift towers, then through-truss spans north to the North Shore and a short
// girder approach to the south shore. Drawn with the lift span down (a train crossing).
//
// Placement from the generic building data: the two lift towers are LiDAR footprints (12 x 14 m,
// 30 m high) at world (-11254.0, -9495.5) and (-11258.1, -9342.9): 152.7 m apart = the lift span,
// bearing 1.5 deg. The model origin is the mid-point, local -z = north (yaw). Those two generic boxes
// stay in the building data (no pipeline run here): each tower is drawn as a clad steel body 15.6 x
// 16.4 m that encloses its box, with the X-bracing proud of the cladding.
// Shores come from the terrain along the axis (ctx.heightAt), so piers stand only in the water.
// Freight rail is not drawn by any other system: the model draws its own deck and track.
// About 3,000 triangles near, ~500 far.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'second_narrows_rail_bridge';
export const yaw = (1.54 * Math.PI) / 180;

const TOWER_S = 76.35; // m from the origin to each tower centre (half the tower spacing)
const TOWER_HW = 7.8; // tower half width (lateral); the generic box once here is cleared via data "clear"
const TOWER_HD = 8.2; // tower half depth (along the axis)
const TOWER_TOP = 66; // m above the water, machinery house on top
const RAIL_Y = 11; // top of the deck (rail level) above the water
const TRUSS_HW = 5.2; // half distance between the two truss planes
const LIFT_H = 22; // lift span truss depth
const APPROACH_H = 14; // north through-truss depth
const APPROACH_SPAN = 82; // target length of the north truss spans
const SOUTH_SPAN = 36; // target length of the south girder spans
const N_SHORE_FALLBACK = 320; // station of the north shore without terrain
const S_SHORE_FALLBACK = -150;
const LAND_RUN = 26; // deck continues this far onto land at each end

const STEEL = 0x7f878d;
const STEEL_DARK = 0x646b70;
const TOWER = 0x8b9297;
const HOUSE = 0x9aa0a3;
const CONCRETE = 0x9e9a91;
const BALLAST = 0x4d4842;
const RAIL = 0x5e5850;
const RED = [1.0, 0.18, 0.12];
const GREEN = [0.2, 1.0, 0.35];

/** first station from `from` towards `dir` where the ground is above the water (shoreline) */
function shore(ctx, from, dir, limit, fallback) {
  if (!ctx || !ctx.world) return fallback;
  for (let s = from; Math.abs(s) <= limit; s += dir * 4) {
    if (ctx.heightAt(0, -s) > 1.5) return s;
  }
  return fallback;
}

function layout(ctx) {
  const north = shore(ctx, TOWER_S + TOWER_HD + 20, 1, 520, N_SHORE_FALLBACK);
  const south = shore(ctx, -(TOWER_S + TOWER_HD + 10), -1, 360, S_SHORE_FALLBACK);
  const nRun = north - (TOWER_S + TOWER_HD);
  const nSpans = Math.max(1, Math.round(nRun / APPROACH_SPAN));
  const sRun = -(TOWER_S + TOWER_HD) - south;
  const sSpans = Math.max(1, Math.round(sRun / SOUTH_SPAN));
  return { north, south, nSpans, sSpans };
}

// s (north, m) and t (east, m) -> local [x, y, z]
const P = (s, t, y) => [t, y, -s];

function pier(b, s, w, far) {
  b.box(0, -4, -s, w, RAIL_Y - 2.2 + 4, 4.2, CONCRETE, { taper: [1, 0.92] });
  if (far) b.box(0, RAIL_Y - 2.2, -s, w, 0.58, 4.2, CONCRETE);
  else b.box(0, RAIL_Y - 2.12, -s, w + 0.8, 0.5, 4.8, shade(CONCRETE, 0.9)); // bearing cap up to the floor
}

function deck(b, s0, s1, far) {
  const len = s1 - s0;
  const mid = (s0 + s1) / 2;
  b.box(0, RAIL_Y - 1.6, -mid, TRUSS_HW * 2 + 0.6, 1.2, len, STEEL_DARK); // floor system
  b.box(0, RAIL_Y - 0.4, -mid, 3.6, 0.4, len, BALLAST); // ballast bed
  if (!far) {
    for (const t of [-0.72, 0.72]) b.box(t, RAIL_Y, -mid, 0.16, 0.18, len, RAIL);
  }
}

function throughTruss(b, s0, s1, h, panels, far) {
  for (const t of [-TRUSS_HW, TRUSS_HW]) {
    b.truss(P(s0, t, RAIL_Y - 1.0), P(s1, t, RAIL_Y - 1.0), h, far ? Math.max(2, panels >> 1) : panels, STEEL, {
      type: 'warren', verticals: !far, chord: far ? 1.1 : 0.9, web: far ? 0.7 : 0.5,
    });
  }
  if (far) return;
  // top lateral struts and portal at each end
  const yT = RAIL_Y - 1.0 + h;
  for (let i = 0; i <= panels; i++) {
    const s = s0 + ((s1 - s0) * i) / panels;
    b.beam(P(s, -TRUSS_HW, yT), P(s, TRUSS_HW, yT), 0.4, 0.45, STEEL_DARK); // 5 cm inside the 0.5 m posts
  }
  // portal strut 0.6 deep: its faces stand 5 cm proud of the 0.5 m end posts (no shared plane)
  for (const s of [s0, s1]) b.beam(P(s, -TRUSS_HW, yT - 2.2), P(s, TRUSS_HW, yT - 2.2), 0.6, 1.4, STEEL_DARK);
}

function tower(b, sc, far) {
  // concrete pier the tower stands on
  b.box(0, -4, -sc, TOWER_HW * 2 + 2.4, RAIL_Y - 2 + 4, TOWER_HD * 2 + 2.4, CONCRETE);
  // open steel lattice (the generic LiDAR boxes that sat inside are removed by the landmark's "clear"
  // regions in data/landmarks.json): four corner legs, X-braced faces, the track runs through a portal
  const y0 = RAIL_Y - 2;
  const hb = TOWER_TOP - 7 - y0;
  for (const tx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(tx * (TOWER_HW + 0.2), y0, -sc + sz * (TOWER_HD + 0.2), 1.4, hb + 0.6, 1.4, STEEL_DARK);
    }
  }
  // the deck continues through the tower between the legs
  deck(b, sc - TOWER_HD, sc + TOWER_HD, far);
  // X bracing on all four faces, 4 panels high (2 far); the bottom panel of the two faces the track
  // crosses is left open (portal) with a heavy portal strut on top
  const n = far ? 2 : 4;
  const ph = hb / n;
  const bw = far ? 0.8 : 0.55;
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * ph + 0.4;
    const yb = y0 + (i + 1) * ph - 0.4;
    for (const sz of [-1, 1]) {
      const z = -sc + sz * (TOWER_HD + 0.35);
      if (i > 0 || far) {
        const yA = i === 0 ? RAIL_Y + 8 : ya; // far: braces start above the train envelope
        b.beam([-TOWER_HW, yA, z], [TOWER_HW, yb, z], bw, 0.35, STEEL_DARK, { up: [0, 0, 1] });
        b.beam([TOWER_HW, yA, z], [-TOWER_HW, yb, z], bw, 0.35, STEEL_DARK, { up: [0, 0, 1] });
      }
      b.box(0, i === 0 && !far ? RAIL_Y + 8 : yb + 0.1, z, TOWER_HW * 2, i === 0 && !far ? 1.2 : 0.6, 0.5, STEEL_DARK);
    }
    for (const tx of [-1, 1]) {
      const x = tx * (TOWER_HW + 0.35);
      b.beam([x, ya, -sc - TOWER_HD], [x, yb, -sc + TOWER_HD], bw, 0.35, STEEL_DARK, { up: [1, 0, 0] });
      b.beam([x, ya, -sc + TOWER_HD], [x, yb, -sc - TOWER_HD], bw, 0.35, STEEL_DARK, { up: [1, 0, 0] });
      if (!far) b.box(x, yb + 0.1, -sc, 0.5, 0.6, TOWER_HD * 2, STEEL_DARK);
    }
  }
  // machinery house with a low gable on top
  // house ends 5 cm proud of the top bracing struts' outer faces (TOWER_HD + 0.6)
  b.box(0, TOWER_TOP - 7, -sc, TOWER_HW * 2 + 2.2, 5.2, TOWER_HD * 2 + 1.3, HOUSE);
  b.gable(0, TOWER_TOP - 1.8, -sc, TOWER_HW * 2 + 2.6, 1.8, TOWER_HD * 2 + 1.6, shade(HOUSE, 0.8));
  if (!far) {
    // aircraft warning light on each house
    b.light(0, TOWER_TOP + 0.4, -sc, RED, 2.2);
  }
}

function construct(ctx, far) {
  const L = layout(ctx);
  const b = new Builder();
  const tN = TOWER_S;
  const tS = -TOWER_S;
  // towers
  tower(b, tN, far);
  tower(b, tS, far);
  // lift span between the tower faces, a little short of them
  const l0 = tS + TOWER_HD + 0.6;
  const l1 = tN - TOWER_HD - 0.6;
  deck(b, l0, l1, far);
  throughTruss(b, l0, l1, LIFT_H, 12, far);
  if (!far) {
    // lifting ropes from the sheaves down to the span ends
    for (const [sEnd, sTow] of [[l0, tS], [l1, tN]]) {
      for (const t of [-TRUSS_HW, TRUSS_HW]) {
        const yTop = RAIL_Y - 1 + LIFT_H;
        b.beam(P(sEnd, t, yTop), P(sTow + Math.sign(sEnd - sTow) * (TOWER_HD + 0.3), t, TOWER_TOP - 7), 0.25, 0.25, STEEL_DARK);
      }
    }
    // channel lights under the span centre
    b.light(0, RAIL_Y - 2.4, 0, GREEN, 2.4);
  }
  // north: through trusses on piers to the North Shore
  const n0 = tN + TOWER_HD;
  const nLen = (L.north - n0) / L.nSpans;
  for (let i = 0; i < L.nSpans; i++) {
    const a = n0 + i * nLen + (i ? 0.4 : 0.6);
    const c = n0 + (i + 1) * nLen - 0.4;
    deck(b, a, c, far);
    throughTruss(b, a, c, APPROACH_H, 8, far);
    if (i < L.nSpans - 1) pier(b, n0 + (i + 1) * nLen, TRUSS_HW * 2 + 2.4, far);
  }
  pier(b, L.north, TRUSS_HW * 2 + 2.4, far); // north abutment
  deck(b, L.north, L.north + LAND_RUN, far);
  // south: deck girders on piers to the Vancouver shore
  const s0 = tS - TOWER_HD;
  const sLen = (s0 - L.south) / L.sSpans;
  for (let i = 0; i < L.sSpans; i++) {
    const a = s0 - i * sLen - (i ? 0.2 : 0.6);
    const c = s0 - (i + 1) * sLen + 0.2;
    deck(b, c, a, far);
    // plate girders, tops 10 cm up inside the floor box (clear of the pier caps' tops at RAIL_Y - 1.62),
    // ends 5 cm short of the floor box ends
    for (const t of [-2.2, 2.2]) b.box(t, RAIL_Y - 4.4, -(a + c) / 2, 1.0, 2.9, a - c - 0.1, STEEL);
    if (!far) for (const t of [-TRUSS_HW, TRUSS_HW]) b.railing([P(c, t * 0.82, RAIL_Y - 1), P(a, t * 0.82, RAIL_Y - 1)], 1.1, STEEL_DARK);
    if (i < L.sSpans - 1) pier(b, s0 - (i + 1) * sLen, 8, far);
  }
  pier(b, L.south, 8, far);
  deck(b, L.south - LAND_RUN, L.south, far);
  if (!far) b.bakeAO({ ground: 0, height: 14, base: 0.8 });
  return b.toObject(id + (far ? ':far' : ''));
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1400, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const L = layout(ctx);
  return `${L.north}|${L.south}`;
}

export function colliders(ctx) {
  const L = layout(ctx);
  const out = [];
  for (const sc of [TOWER_S, -TOWER_S]) out.push(...boxCollider(0, -sc, TOWER_HW * 2 + 2.4, TOWER_HD * 2 + 2.4, -4, TOWER_TOP));
  const n0 = TOWER_S + TOWER_HD;
  const nLen = (L.north - n0) / L.nSpans;
  for (let i = 1; i <= L.nSpans; i++) out.push(...boxCollider(0, -(n0 + i * nLen), TRUSS_HW * 2 + 2.4, 4.2, -4, RAIL_Y));
  const s0 = -TOWER_S - TOWER_HD;
  const sLen = (s0 - L.south) / L.sSpans;
  for (let i = 1; i <= L.sSpans; i++) out.push(...boxCollider(0, -(s0 - i * sLen), 8, 4.2, -4, RAIL_Y));
  return out;
}

export const beacon = { x: 0, y: TOWER_TOP + 8, z: 0 };
