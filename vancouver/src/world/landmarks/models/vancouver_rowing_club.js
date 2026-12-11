// Vancouver Rowing Club clubhouse (1911), 450 Stanley Park Drive: the long two-storey Tudor-revival
// boathouse at the Stanley Park end of Coal Harbour, east of the causeway, standing on piles at the
// water's edge with its verandas facing south across the harbour. White walls with dark half-timbering on
// the upper storey, boat-bay doors on the ground floor, a steep dark main gable roof with a big cross
// gable over the projecting centre bay (water side) and two smaller cross gables on the park side, a
// brick chimney, two-level verandas, a pier and gangway down to a float with moored rowing shells, a
// coach launch and a small yacht.
// Placement: the generic building it replaces (major:6_11:0:28, 32 x 20 m, 14.1 m) is the only building
// on this shore; it sits on a terrain pad at the water's edge (terrain 6.5 m at its north wall, 2 m at its
// south wall, sea from about 20 m south of it). Heights are in WORLD metres (floor 5.4 m, ridge 17.8 m,
// floats on the sea at 0.25-0.75 m) and converted with ctx.groundY.
// Frame: world axes, no yaw export. The building is drawn in its own frame (u along the shore to the
// east, v towards the water) turned 0.105 rad with the transform stack, so +u = (0.995, -0.105) and
// +v = (0.105, 0.995) in world x / z. About 1,900 triangles near, ~90 far.
import { Builder, polyCollider } from '../kit.js';

export const id = 'vancouver_rowing_club';

const A = 0.105; // building frame rotation (rotateY)
const WHITE = 0xece8dd;
const TIMBER = 0x3a2a1f;
const ROOF = 0x3d3936;
const DOOR = 0x4b3425;
const DECK = 0x7f6b55;
const DECK_UNDER = 0x5c4d3e;
const PILE = 0x4a3e34;
const PLINTH = 0x5e5145;
const BRICK = 0x7b4a3b;
const FLOAT = 0x8e8577;
const SHELL = 0xf1efe7;
const SHELL_YELLOW = 0xe3c24a;
const HULL = 0xf3f3ef;
const HULL_DARK = 0x2f4c6b;
const WARM = [1.0, 0.8, 0.5];
const DOOR_GLOW = [0.5, 0.36, 0.2];

// building frame (metres)
const U0 = -14.5;
const U1 = 15.5;
const V0 = -9.0; // park-side wall
const V1 = 4.6; // water-side wall behind the verandas
const VER = 8.8; // veranda edge
const BAY = [-4, 5]; // projecting centre bay (u), out to VER
// world heights
const FLOOR = 5.4;
const MID = 9.4;
const EAVE = 12.8;
const RIDGE_H = 5.0; // ridge at 17.8
const PILE_FOOT = -0.8;
const WATER = 0;
const FLOAT_Y = [0.25, 0.75];

const toLocal = (u, v) => [u * Math.cos(A) + v * Math.sin(A), -u * Math.sin(A) + v * Math.cos(A)];
const FOOTPRINT = [[U0 - 0.3, V0 - 0.2], [U1 + 0.3, V0 - 0.2], [U1 + 0.3, VER], [U0 - 0.3, VER]].map(([u, v]) => toLocal(u, v));

/** lowest terrain under the building (relative to the origin), minus a footing */
function footY(ctx) {
  let m = 0;
  for (const p of FOOTPRINT) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 0.5;
}

/** boat hull: a pointed lens / bow-and-transom outline along u, from y0 to y1 */
function hull(b, u0, u1, v, w, y0, y1, color, transom) {
  const L = u1 - u0;
  const hw = w / 2;
  const pts = transom
    ? [[u0, v - hw * 0.8], [u0 + L * 0.7, v - hw], [u1, v], [u0 + L * 0.7, v + hw], [u0, v + hw * 0.8]]
    : [[u0, v], [u0 + L * 0.25, v - hw], [u0 + L * 0.75, v - hw], [u1, v], [u0 + L * 0.75, v + hw], [u0 + L * 0.25, v + hw]];
  b.prism(pts, y0, y1, color);
}

/** dark timber member on a wall: vertical post / horizontal rail (boxes straddle the wall plane) */
const post = (b, u, v, y0, y1, alongU) => b.box(u, y0, v, alongU ? 0.22 : 0.2, y1 - y0, alongU ? 0.2 : 0.22, TIMBER, { top: false });
// rails are 0.16 deep, posts 0.2: no shared face planes where they cross
const rail = (b, ua, ub, v, y) => b.box((ua + ub) / 2, y - 0.11, v, ub - ua, 0.22, 0.16, TIMBER);
const railV = (b, u, va, vb, y) => b.box(u, y - 0.11, (va + vb) / 2, 0.16, 0.22, vb - va, TIMBER);

function construct(ctx, detailed) {
  const b = new Builder();
  const g = ctx.groundY || 0;
  const Y = (w) => w - g;
  const foot = Math.min(footY(ctx), Y(FLOOR) - 1);
  b.save().rotateY(A);

  const uc = (U0 + U1) / 2;
  const roofZ = (V0 + VER) / 2;
  const roofD = VER - V0;

  if (!detailed) {
    b.box(uc, Y(FLOOR), (V0 + V1) / 2, U1 - U0, EAVE - FLOOR, V1 - V0, WHITE, { top: false });
    b.box((BAY[0] + BAY[1]) / 2, Y(FLOOR), (V1 + VER) / 2, BAY[1] - BAY[0], EAVE - FLOOR, VER - V1, WHITE, { top: false });
    b.box(uc, Y(FLOOR - 0.45), roofZ, U1 - U0 + 0.6, 0.45, roofD, DECK, { bottom: DECK_UNDER });
    b.gable(uc, Y(EAVE), roofZ, U1 - U0, RIDGE_H, roofD, ROOF, { overhang: 0.5, end: WHITE });
    b.gable((BAY[0] + BAY[1]) / 2, Y(EAVE), 4.6, BAY[1] - BAY[0], RIDGE_H - 0.2, 8.6, ROOF, { axis: 'z', end: WHITE });
    b.box(1, Y(FLOAT_Y[0]), 30, 42, FLOAT_Y[1] - FLOAT_Y[0], 3, FLOAT);
    b.restore();
    return b.toObject(id + ':far');
  }

  // ---- substructure: piles, plinth on the park side, floor deck -------------------------------
  for (const v of [8.4, 4.4, 0.4]) {
    for (let k = 0; k < 8; k++) {
      const u = U0 + 0.3 + k * ((U1 - U0 - 0.6) / 7);
      b.cylinder(u, Y(PILE_FOOT), v, 0.24, 0.24, FLOOR - 0.45 - PILE_FOOT, PILE, { n: 4, top: false });
    }
  }
  // plinth under the park-side half, following the ground: each piece runs from 1.2 m under the terrain up
  // to the deck; pieces the rising park ground would bury completely (north-west corner) are left out
  const hAt = (u, v) => ctx.heightAt(...toLocal(u, v));
  const pTop = Y(FLOOR - 0.45);
  const PL = [[U0, -9.2], [U1, -9.2], [U1, -2.0], [U0, -2.0]];
  for (let i = 0; i < 4; i++) {
    const a = PL[i];
    const c = PL[(i + 1) % 4];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 6));
    const out = [(c[1] - a[1]) / len, 0, -(c[0] - a[0]) / len];
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
      const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
      const yp = Math.max(foot, hAt(p[0], p[1]) - 1.2);
      const yq = Math.max(foot, hAt(q[0], q[1]) - 1.2);
      if (Math.max(yp, yq) > pTop - 0.3) continue;
      b.quad([p[0], yp, p[1]], [q[0], yq, q[1]], [q[0], pTop, q[1]], [p[0], pTop, p[1]], PLINTH, { out });
    }
  }
  b.box(uc, Y(FLOOR - 0.45), (V0 - 0.2 + VER) / 2, U1 - U0 + 0.6, 0.45, VER - V0 + 0.2, DECK, { bottom: DECK_UNDER });

  // ---- walls (one white box for both storeys, the centre bay forward of it) ------------------
  b.box(uc, Y(FLOOR), (V0 + V1) / 2, U1 - U0, EAVE - FLOOR, V1 - V0, WHITE, { top: false });
  b.box((BAY[0] + BAY[1]) / 2, Y(FLOOR), (V1 + VER) / 2 - 0.1, BAY[1] - BAY[0], EAVE - FLOOR, VER - V1 - 0.2, WHITE, { top: false });
  const VB = VER - 0.2; // bay front

  // windows: upper storey all round, ground floor on the park side and the ends
  const up0 = Y(MID + 0.8);
  const up1 = Y(EAVE - 0.7);
  const gr0 = Y(FLOOR + 1.0);
  const gr1 = Y(MID - 0.9);
  const ww = (a, c, y0, y1, cols, style, seed) => b.windowWall(a, c, y0, y1, WHITE, { cols, rows: 1, style, lit: 0.5, seed });
  ww([U0, V1], [BAY[0], V1], up0, up1, 4, 'punched', 1);
  ww([BAY[1], V1], [U1, V1], up0, up1, 4, 'punched', 2);
  ww([BAY[0], VB], [BAY[1], VB], up0, up1, 3, 'punched', 3);
  ww([BAY[0], VB], [BAY[1], VB], gr0 - 0.6, gr1, 2, 'punched', 4); // club-room doors on the bay
  ww([U1, V0], [U0, V0], up0, up1, 8, 'punched', 5);
  // park-side ground floor: one window bay per piece, sills 0.4 m above the highest ground in front of it
  for (let k = 0; k < 7; k++) {
    const ua = U1 - ((U1 - U0) * k) / 7;
    const ub = U1 - ((U1 - U0) * (k + 1)) / 7;
    let hg = -Infinity;
    for (let j = 0; j <= 4; j++) hg = Math.max(hg, hAt(ua + ((ub - ua) * j) / 4, V0 - 0.4));
    const y0 = Math.max(gr0, hg + 0.4);
    if (gr1 - y0 > 1.0) ww([ua, V0], [ub, V0], y0, gr1, 1, 'punched', 6 + k);
  }
  ww([U1, V1], [U1, V0], up0, up1, 4, 'punched', 7);
  ww([U0, V0], [U0, V1], up0, up1, 4, 'punched', 8);
  // boat-bay doors on the water side of the ground floor
  for (const u of [-12, -7.2, 8.2, 12.8]) b.box(u, Y(FLOOR), V1 + 0.04, 3.4, 3.2, 0.14, DOOR, { emissive: DOOR_GLOW });

  // ---- half-timbering on the upper storey ------------------------------------------------------
  const yb = Y(MID - 0.15);
  const yt = Y(EAVE);
  // jetty rail at the upper floor, sill rail and wall plate on every face
  for (const y of [Y(MID), Y(MID + 0.8), Y(EAVE - 0.3)]) {
    rail(b, U0 - 0.1, BAY[0], V1 + 0.08, y);
    rail(b, BAY[1], U1 + 0.1, V1 + 0.08, y);
    rail(b, BAY[0] - 0.1, BAY[1] + 0.1, VB + 0.08, y);
    rail(b, U0 - 0.1, U1 + 0.1, V0 - 0.08, y);
    railV(b, U1 + 0.08, V0 + 0.05, V1 - 0.05, y);
    railV(b, U0 - 0.08, V0 + 0.05, V1 - 0.05, y);
  }
  for (let k = 0; k <= 12; k++) {
    const u = U0 + k * 2.5;
    post(b, u, V0 - 0.08, yb, yt, true);
    if (u <= BAY[0] || u >= BAY[1]) post(b, u, V1 + 0.08, yb, yt, true);
  }
  for (const u of [BAY[0], BAY[0] + 3, BAY[1] - 3, BAY[1]]) post(b, u, VB + 0.08, yb, yt, true);
  for (const v of [V0, V0 + 3.4, V0 + 6.8, V0 + 10.2, V1]) {
    post(b, U0 - 0.08, v, yb, yt, false);
    post(b, U1 + 0.08, v, yb, yt, false);
  }
  // curved braces (straight here) in the end walls and beside the bay
  for (const s of [-1, 1]) {
    const u = s < 0 ? U0 - 0.1 : U1 + 0.1;
    b.beam([u, Y(MID + 0.8), V0 + 0.3], [u, Y(EAVE - 0.3), V0 + 3.2], 0.2, 0.18, TIMBER, { up: [1, 0, 0] });
    b.beam([u, Y(MID + 0.8), V1 - 0.3], [u, Y(EAVE - 0.3), V1 - 3.2], 0.2, 0.18, TIMBER, { up: [1, 0, 0] });
  }
  for (const [ua, ub] of [[BAY[0], BAY[0] + 2.6], [BAY[1], BAY[1] - 2.6]]) {
    b.beam([ua, Y(MID + 0.8), VB + 0.1], [ub, Y(EAVE - 0.3), VB + 0.1], 0.2, 0.18, TIMBER, { up: [0, 0, 1] });
  }

  // ---- roofs ---------------------------------------------------------------------------------------
  b.ao = false;
  b.gable(uc, Y(EAVE), roofZ, U1 - U0, RIDGE_H, roofD, ROOF, { overhang: 0.5, end: WHITE });
  const bayU = (BAY[0] + BAY[1]) / 2;
  // cross gables: ridges just under the main roof where they meet it, so their back ends stay hidden
  b.gable(bayU, Y(EAVE), 4.6, BAY[1] - BAY[0] + 0.6, RIDGE_H - 0.2, 8.6, ROOF, { axis: 'z', end: WHITE }); // v 0.3 -> 8.9
  for (const u of [-8.5, 9.5]) b.gable(u, Y(EAVE), -5.6, 6, 4.0, 8.0, ROOF, { axis: 'z', end: WHITE }); // park side, v -9.6 -> -1.6
  b.ao = true;
  // gable-end timbers: king post and collar on the five gable ends
  const ridgeY = Y(EAVE + RIDGE_H);
  for (const s of [-1, 1]) {
    const u = uc + s * (U1 - U0 + 1.0) / 2 + s * 0.08;
    post(b, u, roofZ, yt, ridgeY - 0.6, false);
    railV(b, u, roofZ - 4.4, roofZ + 4.4, Y(EAVE + 2.4));
  }
  post(b, bayU, 8.98, yt, ridgeY - 0.8, true);
  rail(b, bayU - 2.4, bayU + 2.4, 8.98, Y(EAVE + 2.3));
  for (const u of [-8.5, 9.5]) post(b, u, -9.68, yt, Y(EAVE + 3.4), true);
  // brick chimney through the park-side slope
  b.box(-11, Y(EAVE + 2), -3.2, 1.3, RIDGE_H, 1.3, BRICK);

  // ---- verandas: posts, upper balcony, balustrades ----------------------------------------------
  const spans = [[U0, BAY[0]], [BAY[1], U1]];
  for (const [ua, ub] of spans) {
    const um = (ua + ub) / 2;
    // balcony deck: back edge 0.1 m inside the wall (clear of the timber rails' back faces), front edge 5 cm
    // behind the veranda posts' front faces
    b.box(um, Y(MID - 0.25), (V1 - 0.1 + VER - 0.05) / 2, ub - ua, 0.25, VER - V1 + 0.05, DECK, { bottom: DECK_UNDER });
    // balustrades end inside the last veranda post before the centre bay (they would run into its corner post)
    const ba = ua === BAY[1] ? ua + 0.2 : ua;
    const bb = ub === BAY[0] ? ub - 0.2 : ub;
    b.box((ba + bb) / 2, Y(FLOOR), VER - 0.15, bb - ba, 0.95, 0.12, WHITE);
    b.box((ba + bb) / 2, Y(MID), VER - 0.15, bb - ba, 1.0, 0.12, WHITE);
    for (const u of [ua + 0.25, um, ub - 0.25]) b.box(u, Y(FLOOR), VER - 0.15, 0.3, EAVE - FLOOR - 0.35, 0.3, TIMBER, { top: false });
  }

  // ---- pier, gangway and float -------------------------------------------------------------------
  const PU = 10; // pier centre (u)
  const P1 = 20; // pier end (v)
  const F0 = 28.5; // float north edge (v)
  b.box(PU, Y(FLOOR - 0.35), (VER + P1) / 2, 3, 0.35, P1 - VER, DECK, { bottom: DECK_UNDER });
  for (const s of [-1, 1]) {
    b.box(PU + s * 1.45, Y(FLOOR), (VER + P1) / 2 + 0.2, 0.1, 1.0, P1 - VER - 0.4, WHITE);
    for (const v of [12.5, 16.5, P1 - 0.4]) b.cylinder(PU + s * 1.2, Y(PILE_FOOT), v, 0.22, 0.22, FLOOR - 0.35 - PILE_FOOT, PILE, { n: 4, top: false });
  }
  b.beam([PU, Y(FLOOR - 0.15), P1], [PU, Y(FLOAT_Y[1] + 0.05), F0 + 0.4], 1.4, 0.15, DECK, { caps: true });
  for (const s of [-1, 1]) b.beam([PU + s * 0.68, Y(FLOOR + 0.9), P1], [PU + s * 0.68, Y(FLOAT_Y[1] + 1.0), F0 + 0.4], 0.08, 0.08, WHITE);
  b.box(1, Y(FLOAT_Y[0]), F0 + 1.5, 42, FLOAT_Y[1] - FLOAT_Y[0], 3, FLOAT);
  for (const u of [14, 20]) b.box(u, Y(FLOAT_Y[0]), 35.75, 1.6, FLOAT_Y[1] - FLOAT_Y[0], 8.5, FLOAT);
  for (const u of [-19.5, 21.5]) b.cylinder(u, Y(PILE_FOOT), F0 - 0.4, 0.3, 0.3, 4.2 - PILE_FOOT, PILE, { n: 5 });

  // ---- boats ------------------------------------------------------------------------------------------
  hull(b, -19, -2, 32.3, 0.6, Y(WATER - 0.1), Y(WATER + 0.3), SHELL, false); // an eight
  hull(b, 0, 12, 32.3, 0.55, Y(WATER - 0.1), Y(WATER + 0.3), SHELL_YELLOW, false); // a four
  b.save().translate(16.7, 0, 0).rotateY(Math.PI / 2);
  hull(b, -38.5, -32.5, 0, 2.2, Y(WATER - 0.2), Y(WATER + 0.7), HULL, true); // coach launch, bow towards the float
  b.box(-34.5, Y(WATER + 0.7), 0, 1.2, 1.0, 1.4, HULL_DARK);
  b.restore();
  b.save().translate(22.6, 0, 0).rotateY(Math.PI / 2);
  hull(b, -40.2, -32, 0, 2.6, Y(WATER - 0.3), Y(WATER + 0.9), HULL, true); // small yacht
  b.box(-35.5, Y(WATER + 0.9), 0, 3.2, 0.9, 1.8, HULL, { top: HULL_DARK });
  b.restore();
  b.cylinder(22.6, Y(WATER + 0.9), 36.5, 0.07, 0.05, 9.5, HULL, { n: 4 });
  b.beam([22.6, Y(WATER + 2.0), 36.5], [22.6, Y(WATER + 2.0), 39.6], 0.1, 0.1, HULL);

  b.bakeAO({ ground: Y(FLOOR), height: 5, base: 0.78 });

  // ---- night ----------------------------------------------------------------------------------------
  b.ao = false;
  for (const [ua, ub] of spans) for (const u of [ua + 1.5, ub - 1.5]) b.light(u, Y(MID - 0.6), VER - 0.6, WARM, 1.6);
  b.light(bayU, Y(FLOOR + 2.8), VB + 0.5, WARM, 2.4);
  b.light(PU, Y(FLOOR + 1.4), P1, WARM, 1.6);
  for (const u of [-19.5, 21.5]) b.light(u, Y(4.5), F0 - 0.4, [0.3, 1.0, 0.4], 1.4);
  b.restore();
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (heights are world heights) */
export function signature(ctx) {
  return String(Math.round((ctx.groundY || 0) * 10)) + ':' + Math.round(footY(ctx));
}

export function colliders(ctx) {
  return polyCollider(FOOTPRINT, footY(ctx), (ctx.groundY ? FLOOR - ctx.groundY : FLOOR) + 4);
}

export const beacon = { x: 0, y: 20, z: 0 };
