// Guildford Town Centre (Surrey, 152 Street / 104 Avenue): the big enclosed mall south of 104 Avenue, its north
// building across the avenue joined to it by the enclosed pedestrian bridge OVER 104 Avenue, and the two-level
// big-box store with rooftop parking on 150 Street. World axes (no yaw), origin = world (4841, 2240).
//
// Outlines: LiDAR generic buildings (tools/lm_footprints.mjs, group 1 of Overture): major:18_17:0:20 (the mall,
// 138 vertices simplified to 1.8 m by tools/htp_mlc_poly.mjs, h 13.5), :0:21 (north building, simplified 1.5 m),
// :0:22 (the bridge, h 13.5 with its underside at 5.5 m) and :0:28 (store with rooftop parking, h 6.8).
// The generic outlines ran to the kerb lines of 104 Avenue (two carriageways, 14.25 m, centrelines z = -174.3 and
// -186.4): the mall's neck stops at z = -164.5 and the north building at z = -196.2 (2.3 m past the 2 m
// sidewalk strip). The bridge spans z -197 .. -164 between them, 36 m wide, its underside 6.4 m over the highest
// ground under it, no collider (traffic passes under it).
// Signs (plain block letters, no logos): GUILDFORD in lit letters on both faces of the bridge (read by traffic on
// 104 Avenue), over the glass atrium entrance on the 104 Avenue side, the east entrance (152 Street) and the
// north building's entrance; GUILDFORD / TOWN CENTRE on the pylon at 152 Street / 104 Avenue (diagonal faces);
// FOOD COURT on the west entrance, MARKET on the store and on the mall's north-west wing, a blue P on the
// store's ramp side for the rooftop parking.
// From memory / unsure: colours, the bridge's exact width (LiDAR merges it with the entrance necks), which walls
// carry entrances apart from the bridge; no tenant names.
// Frame: every coordinate below is in the SITE frame (origin world (4841, 2240), the mall's centroid); the
// landmark point is world (4770, 2260) on the higher ground west of the centre (SHIFT moves site -> local), so
// that the bridge over the avenue (ground under it ~6 m below the landmark point) is part of the audited
// ground footprint (tools/dt_audit.mjs slices at local y -1 / 0.5 / 2).
import { makeMall, groundSpan } from './_mlc_mall.js';
import { addText } from '../lettering.js';

export const id = 'guildford_town_centre';

const MAIN = [[103.9, 116.3], [101.8, 110.1], [107.1, 107.4], [105.6, 104.4], [112, 98.8], [116.9, 88.8], [117.4, 42.6], [112.5, 42.6], [111, 6.4],
  [103.5, 6.1], [103.7, -1.5], [109.6, -1.3], [109.8, -23.6], [105.1, -23.7], [106.7, -34.6], [103.4, -34.6], [103.1, -73.4], [98.5, -73.7],
  [98.4, -94.9], [94.9, -95], [95.2, -120.8], [74, -120.7], [74.1, -125.8], [66, -125.8], [65.9, -120.6], [55.4, -120.7], [55.4, -124.4],
  [46.1, -124.4], [46.2, -120.7], [35.4, -120.8], [35.3, -125.8], [27.1, -125.7], [27, -120.8], [-3, -120.7], [-2.5, -127.6], [4.4, -127.7],
  [4.3, -164.5], [-40.6, -164.5], [-40.6, -118.6], [-38.5, -117.1], [-42.2, -117.2], [-42.2, -113.7], [-38.6, -113.6], [-42.2, -112.1], [-42.2, -88.4],
  [-44.1, -88.4], [-42.2, -73.6], [-55.2, -73.4], [-55.2, -68.9], [-128, -69], [-129.1, -47.7], [-134.1, -47.6], [-133.9, -30.8], [-143.3, -29.2],
  [-143, 5.3], [-127.7, 6.5], [-127.6, 24.2], [-103.2, 24.3], [-103.5, 98.4], [-100.4, 101.8], [-65.2, 102.4], [-66.6, 117.6], [-60.8, 123.6],
  [-51.4, 122.3], [-51.4, 124.5], [-35.9, 124.5], [-35.9, 122.3], [-30.6, 124.5], [-30.7, 122.1], [-23.9, 122.1], [-23.8, 124.5], [39.6, 124.7],
  [60.9, 122], [60.9, 117.2], [95.2, 118.6]];
const NORTH = [[4.2, -205.6], [-5, -205.6], [-4.9, -224.6], [56.9, -224.2], [57, -302.2], [-40.6, -302.2], [-40.6, -257.4], [-47.3, -257.6], [-47.1, -240.9],
  [-49.1, -240.9], [-49.2, -233.6], [-47.2, -233.5], [-47.2, -229.6], [-54.4, -229.6], [-54.1, -222.7], [-47.1, -222.6], [-50.4, -201.1], [-40.7, -203.1],
  [-40.7, -196.2], [4.3, -196.2]];
const STORE = [[-90.7, 122.5], [-189.8, 123.3], [-189.4, 266.9], [-90.1, 267.8]];
const SHIFT = [71, -20];
const sh = (q) => [q[0] + SHIFT[0], q[1] + SHIFT[1]];
const BR = { x0: -36 + SHIFT[0], x1: 0 + SHIFT[0], z0: -197 + SHIFT[1], z1: -164 + SHIFT[1], clear: 6.4, h: 6.6 };
const MAIN_FAR = [[103.9, 116.3], [116.9, 88.8], [117.4, 42.6], [103.5, 6.1], [109.8, -23.6], [95.2, -120.8], [-3, -120.7], [4.3, -164.5],
  [-40.6, -164.5], [-42.2, -73.6], [-128, -69], [-133.9, -30.8], [-143.3, -29.2], [-143, 5.3], [-127.7, 6.5], [-127.6, 24.2], [-103.2, 24.3],
  [-103.5, 98.4], [-65.2, 102.4], [-66.6, 117.6], [-51.4, 124.5]];
const NORTH_FAR = [[4.2, -205.6], [-5, -205.6], [-4.9, -224.6], [56.9, -224.2], [57, -302.2], [-40.6, -302.2], [-40.6, -257.4], [-47.3, -257.6],
  [-47.2, -229.6], [-54.4, -229.6], [-47.1, -222.6], [-50.4, -201.1], [-40.7, -203.1], [-40.7, -196.2], [4.3, -196.2]];

const W = {
  atrium: [[27, -120.8], [-3, -120.7]], // faces 104 Avenue
  east: [[103.4, -34.6], [103.1, -73.4]], // faces 152 Street
  south: [[-23.8, 124.5], [39.6, 124.7]],
  west: [[-103.2, 24.3], [-103.5, 98.4]],
  nw: [[-55.2, -68.9], [-128, -69]],
  north: [[-4.9, -224.6], [56.9, -224.2]], // north building, faces 104 Avenue
  northE: [[56.9, -224.2], [57, -302.2]],
  storeW: [[-189.8, 123.3], [-189.4, 266.9]], // faces 150 Street
  storeN: [[-90.7, 122.5], [-189.8, 123.3]],
};

const WALL = 0xdcd6c9;
const FASCIA = 0x2f5d6b; // teal-blue fascia
const ROOF = 0x7d8183;

function bridge(b, ctx, far, C) {
  let g = -1e9;
  for (let x = BR.x0; x <= BR.x1 + 0.01; x += 4) for (let z = BR.z0; z <= BR.z1 + 0.01; z += 3) g = Math.max(g, ctx.heightAt(x, z));
  const y0 = g + BR.clear;
  const y1 = y0 + BR.h;
  const cx = (BR.x0 + BR.x1) / 2;
  const cz = (BR.z0 + BR.z1) / 2;
  const w = BR.x1 - BR.x0;
  const d = BR.z1 - BR.z0;
  b.box(cx, y0, cz, w, 1.0, d, 0x8d9499, { bottom: C.under }); // deck slab
  b.box(cx, y0 + 1.0, cz, w, y1 - 0.9 - (y0 + 1.0), d, WALL);
  b.box(cx, y1 - 0.9, cz, w + 0.6, 0.9, d + 0.3, FASCIA, { top: ROOF });
  if (far) return;
  // glazed sides over the avenue, a lit name band on each
  b.windowWall([BR.x1, BR.z1], [BR.x1, BR.z0], y0 + 1.4, y1 - 2.7, C.glass, { style: 'curtain', cols: 12, rows: 1, lit: 0.85, night: C.glow });
  b.windowWall([BR.x0, BR.z0], [BR.x0, BR.z1], y0 + 1.4, y1 - 2.7, C.glass, { style: 'curtain', cols: 12, rows: 1, lit: 0.85, night: C.glow });
  for (const [x, s] of [[BR.x1, 1], [BR.x0, -1]]) {
    b.box(x + s * 0.1, y1 - 2.5, cz, 0.2, 1.5, d - 4, C.band);
    addText(b, 'GUILDFORD', { x: x + s * 0.2, y: y1 - 1.75, z: cz, facing: s > 0 ? 90 : 270, height: 1.05, maxWidth: d - 7, color: C.letter, glow: true });
  }
  for (let z = BR.z0 + 5; z < BR.z1; z += 8) b.light(cx, y0 - 0.4, z, C.glow, 4);
}

/** parapet round the store's rooftop parking deck */
function storeRoof(b, ctx, far, C) {
  if (far) return;
  // the same roof rule as the block (highest ground along its walls + h): the parapet starts at the roof line
  let hi = -1e9;
  const P = STORE.map(sh);
  for (let i = 0; i < P.length; i++) hi = Math.max(hi, groundSpan(ctx, P[i], P[(i + 1) % P.length])[1]);
  const r = hi + 6.8;
  const inner = [[-91.6, 123.5], [-188.8, 124.3], [-188.4, 265.9], [-91.1, 266.8]].map(sh);
  b.prism(P, r, r + 1.1, 0xc9c3b5, { holes: [inner], top: 0xd8d2c5 });
  for (const [x, z] of [[-110, 150], [-170, 150], [-110, 240], [-170, 240]].map(sh)) {
    b.cylinder(x, r, z, 0.12, 0.1, 5, 0x5b6166, { n: 4, top: false });
    b.light(x, r + 5, z, C.glow, 4);
  }
}

const spec = {
  id,
  lodDistance: 750,
  colors: { band: 0x234a56 },
  blocks: [
    { poly: MAIN, h: 9.5, wall: WALL, fascia: FASCIA, roof: ROOF, glaze: true, upper: { style: 'ribbon', color: 0xc6c0b2 } },
    { poly: NORTH, h: 12, wall: 0xd2ccbe, fascia: FASCIA, roof: ROOF, glaze: true },
    { poly: STORE, h: 6.8, wall: 0xcfc8b9, fascia: 0x6d7378, roof: 0x55595c, glaze: true },
  ],
  farBlocks: [
    { poly: MAIN_FAR, h: 9.5, wall: WALL, fascia: FASCIA, roof: ROOF },
    { poly: NORTH_FAR, h: 12, wall: 0xd2ccbe, fascia: FASCIA, roof: ROOF },
    { poly: STORE, h: 6.8, wall: 0xcfc8b9, fascia: 0x6d7378, roof: 0x55595c },
  ],
  shift: SHIFT,
  entrances: [
    { a: W.atrium[0], c: W.atrium[1], w: 22, vw: 12, out: 4, text: 'GUILDFORD', bandH: 1.6, cap: 1.05, atrium: 9 },
    { a: W.east[0], c: W.east[1], w: 18, vw: 10, out: 4, text: 'GUILDFORD', bandH: 1.5, cap: 0.95 },
    { a: W.south[0], c: W.south[1], w: 16, vw: 9, out: 3, text: 'GUILDFORD', bandH: 1.4, cap: 0.9 },
    { a: W.west[0], c: W.west[1], w: 16, vw: 9, out: 3.6, along: 10, text: 'FOOD COURT', bandH: 1.5, cap: 0.95 },
    { a: W.north[0], c: W.north[1], w: 16, vw: 9, out: 3.6, along: 10, text: 'GUILDFORD', bandH: 1.5, cap: 0.95 },
    { a: W.storeN[0], c: W.storeN[1], w: 14, vw: 8, out: 3, along: 20 },
  ],
  names: [
    { a: W.nw[0], c: W.nw[1], text: 'MARKET', height: 2.4, minY: 5.4 },
    { a: W.northE[0], c: W.northE[1], text: 'DEPARTMENT STORE', height: 1.9, minY: 6 },
    { a: W.storeW[0], c: W.storeW[1], text: 'MARKET', height: 2.0, minY: 2.8 },
  ],
  pSigns: [{ a: W.storeN[0], c: W.storeN[1], along: -25 }],
  // pylon on the corner of 152 Street (x = 188) and 104 Avenue (south carriageway z = -174.4), diagonal faces
  pylons: [{ x: 168, z: -155, h: 13, w: 6, faces: [45, 225], text: 'GUILDFORD', cap: 1.1, sub: 'TOWN CENTRE', subCap: 0.6 }],
  skylights: [[-120, -12, -22, -12], [22, -12, 95, -12], [0, -110, 0, -32], [0, 10, 0, 112]],
  plant: [[-60, -40, 12, 8], [50, -60, 10, 10], [-90, 50, 10, 8], [60, 60, 12, 8], [-30, 90, 9, 9], [20, -260, 12, 10], [-20, -280, 9, 8], [80, 20, 10, 8]],
  trees: [[150, -140], [160, -132], [-110, 40], [-110, 80]],
  extra(b, ctx, far, C) {
    bridge(b, ctx, far, C);
    storeRoof(b, ctx, far, C);
  },
  beacon: { x: 0, y: 30, z: 0 },
};

const M = makeMall(spec);
export const build = M.build;
export const lod = M.lod;
export const signature = M.signature;
export const colliders = M.colliders;
export const beacon = M.beacon;
