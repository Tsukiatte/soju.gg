// Lougheed Town Centre / "The City of Lougheed" (Burnaby, North Road / Austin Road): the enclosed single-level
// mall beside Lougheed Town Centre SkyTrain station. World axes (no yaw), origin = world (-1894, -4580).
//
// Outline: the LiDAR generic building major:15_13:0:117 (h 12.3 m over the ground, 39,350 m2) pasted in local
// metres (tools/lm_footprints.mjs). The ground rises ~7 m from the west lots to the east side, so the roof
// stands 9.5 m over the highest ground along the outline (about 12 m over the mean, as LiDAR says).
// The station (world -1957, -4276) lies south-west across Austin Road; the covered walkway from it runs north
// along the west face of the south wing into the entrance court on the west side (the generic walkway box
// minor:15_13:11:0 is replaced by a low glazed walkway canopy here). The new residential towers of the
// City of Lougheed and the other towers around stay generic buildings.
// The truck road into the loading dock (data: "Truck Loading Zone", x = -53, ends at z = 43.4) runs into a
// 12 m wide pocket in the west wing, and the service road that ended in the north-west wall at z = -99.5
// into a cut corner (the generic outline covered both).
// Wall ends: tools/htp_mla_walls.mjs with work/htp_mlc_lt_poly.json (each wall's nearest road in front).
// Signs (plain block letters, no logos): LOUGHEED over the station-court entrance, the south entrance and the
// north entrance; LOUGHEED TOWN CENTRE along the south face and on the Austin Road pylon (both faces);
// FOOD COURT over the east entrance on Grand Promenade; MARKET on the west wing; blue P signs at the lots.
// From memory / unsure: the colours (cream panels, dark fascia), the exact entrance positions apart from the
// station court, the skylight runs; no tenant names are used.
import { makeMall } from './_mlc_mall.js';

export const id = 'lougheed_town_centre';

const MALL = [[-51.6, 81.7], [-50.9, 146.4], [46.6, 145.4], [46.1, 81.8], [54.6, 81.7], [59.5, 80.8], [58.9, 62.3],
  [61.6, -42.9], [60.6, -142.5], [-16.2, -141.8], [-16.1, -132.4], [-76.7, -131.8], [-76.55, -105], [-70.5, -105],
  [-70.5, -93.35], [-66.9, -93.4], [-66.2, -32.7], [-45, -32.9], [-44.4, 25.8], [-47, 25.8], [-47, 49], [-59, 49], [-59, 20.05], [-64, 20.1], [-64.2, -0.6], [-109.4, -0.1],
  [-108.8, 64.9], [-61.5, 64.9], [-45, 64.3], [-44.9, 81.6]];

// east wing on the rising ground towards North Road (about 3 m higher than the west lots): its own roof
const EAST = [[58.9, 62.3], [76.6, 44.1], [99.4, 42.9], [98.7, -43.2], [61.6, -42.9]];

const W = {
  court: [[-45, 64.3], [-44.9, 81.6]], // station court, faces west
  south: [[-50.9, 146.4], [46.6, 145.4]], // faces Austin Road
  east: [[99.4, 42.9], [98.7, -43.2]], // faces Grand Promenade
  north: [[60.6, -142.5], [-16.2, -141.8]], // faces Cameron Street over the lots
  north2: [[-16.1, -132.4], [-76.7, -131.8]],
  west: [[-109.4, -0.1], [-108.8, 64.9]], // west wing over the lots
  lotW: [[-76.7, -131.8], [-76.55, -105]],
  lotE: [[61.6, -42.9], [60.6, -142.5]],
};

const spec = {
  id,
  lodDistance: 700,
  blocks: [
    { poly: MALL, h: 9.5, wall: 0xd8d0bf, fascia: 0x3d4650, roof: 0x7b7f82, glaze: true, upper: { style: 'ribbon', color: 0xc2b9a6 } },
    { poly: EAST, h: 8.2, wall: 0xcfc6b3, fascia: 0x3d4650, roof: 0x7b7f82, glaze: true },
  ],
  entrances: [
    { a: W.court[0], c: W.court[1], w: 14, vw: 8, out: 3.6, text: 'LOUGHEED', bandH: 1.5, cap: 0.95, atrium: 7.6 },
    { a: W.south[0], c: W.south[1], w: 20, vw: 10, out: 4, along: 26, text: 'LOUGHEED', bandH: 1.6, cap: 1.0, atrium: 7.6 },
    { a: W.east[0], c: W.east[1], w: 18, vw: 9, out: 3.6, along: -10, text: 'FOOD COURT', bandH: 1.5, cap: 0.9 },
    { a: W.north[0], c: W.north[1], w: 16, vw: 8, out: 3.6, along: 18, text: 'LOUGHEED', bandH: 1.5, cap: 0.9 },
  ],
  names: [
    { a: W.south[0], c: W.south[1], text: 'LOUGHEED TOWN CENTRE', height: 1.7, along: -20, minY: 5.4 },
    { a: W.west[0], c: W.west[1], text: 'MARKET', height: 2.2, minY: 4.8 },
    { a: W.north2[0], c: W.north2[1], text: 'PHARMACY', height: 1.9, minY: 4.8 },
  ],
  pSigns: [
    { a: W.lotW[0], c: W.lotW[1], along: 0 },
    { a: W.lotE[0], c: W.lotE[1], along: -20 },
  ],
  // pylon on the north side of Austin Road (centreline ~15 m south), its faces along the road; 13 m east of the
  // street-tree row (review: at (-10, 222) the tree crowns hid the LOUGHEED line) and 1 m taller
  pylons: [{ x: 3, z: 223, h: 14, w: 5.6, faces: [252, 72], text: 'LOUGHEED', cap: 1.0, sub: 'TOWN CENTRE', subCap: 0.55 }],
  walkways: [{ pts: [[-55.8, 148], [-55.8, 84]], w: 4, clear: 3.6 }],
  skylights: [[8, -125, 8, -18], [8, 18, 8, 128], [-98, 32, -16, 32], [28, 22, 86, 10]],
  plant: [[-30, -100, 10, 7], [30, -110, 12, 8], [35, -60, 9, 9], [-25, -50, 8, 8], [-80, 40, 10, 8], [70, 0, 10, 10], [-20, 110, 12, 8], [30, 100, 9, 9], [-5, 60, 8, 6]],
  trees: [[-40, 154], [-20, 154], [0, 154], [60, 154], [106, 30], [106, 0], [106, -30], [-116, 10], [-116, 50]],
  beacon: { x: 0, y: 30, z: 0 },
};

const M = makeMall(spec);
export const build = M.build;
export const lod = M.lod;
export const signature = M.signature;
export const colliders = M.colliders;
export const beacon = M.beacon;
