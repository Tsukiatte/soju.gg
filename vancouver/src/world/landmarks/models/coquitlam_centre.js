// Coquitlam Centre (Barnet Highway / Pinetree Way / Johnson Street, between Coquitlam Central and Lincoln
// stations): the large two-level enclosed mall of the Tri-Cities. World axes (no yaw), origin = world (5212, -7751).
//
// Outline: the LiDAR generic building major:18_12:0:76 (h 13.4 m, 72,800 m2), 138 vertices in local metres,
// cut by tools/htp_mlc_poly.mjs into the main mall (simplified to 1.8 m), the north anchor (z < -128.5, on
// Atlantic Avenue) and the south-east anchor (x > 100, towards Pinetree Way and Lincoln); the far LOD uses one
// outline simplified to 6 m. The site steps down ~4.5 m from the Atlantic side to the Barnet side (the lower
// level opens to the south): roofs stand h over the highest ground along each block, so the south walls are
// two storeys tall and carry an upper window band.
// The ring road (data: service roads 6 m wide, 7-12 m off the walls) stays clear: canopies by it reach 3 m out.
// Signs (plain block letters, no logos): COQUITLAM CENTRE on the glazed main entrance on the Pinetree side
// (east), on the round south entrance, on the south-east anchor's Pinetree face and on a pylon by Barnet Highway
// (both faces, along the road); FOOD COURT over the west entrance (Johnson side); MARKET on the north anchor
// (Atlantic Avenue); DEPARTMENT STORE on the south-east anchor; blue P signs at the lots.
// From memory / unsure: colours, which end holds which kind of store, the skylight runs; no tenant names.
import { makeMall } from './_mlc_mall.js';

export const id = 'coquitlam_centre';

const MAIN = [[-146.3, 102.9], [-142.5, 107], [-131.2, 107], [-129, 109.3], [-122.9, 103.6], [-117.7, 103.4], [-111.7, 109.3], [-109.3, 107.1], [-89.4, 107.3],
  [-76.9, 119.6], [-65, 108.1], [-65.1, 102.6], [-46.7, 102.4], [-46.9, 120.3], [-50.5, 120.4], [-50.3, 134.8], [-53.1, 137.4], [-52.8, 152.6],
  [-50.1, 155.2], [-50.1, 162.3], [-53.1, 165.4], [-51.5, 190.3], [-23.6, 190.4], [-14.8, 197.3], [-1.2, 200.1], [19.4, 195.4], [19.2, 190.4],
  [44.1, 191.8], [47.2, 188.8], [47.2, 165.3], [44.5, 162.7], [44.5, 155], [47.4, 153.3], [47.1, 139.8], [44.5, 128.8], [49.5, 128.8],
  [49.5, 119], [56.4, 112.2], [59.6, 115.4], [70.5, 114.9], [62.1, 106.4], [64.5, 104], [75.5, 104], [79.8, 108.4], [82.1, 106.1],
  [100, 106.1], [100, 7.3], [98.4, 1.8], [89.8, 1.8], [82.9, -5.2], [83.4, -19.3], [80.4, -19.3], [80.1, -38.1], [83.1, -38.8],
  [83.1, -57.4], [80.4, -58.4], [82.8, -60.6], [82.8, -92.9], [78.4, -93], [80.4, -100.1], [69.1, -103.7], [68.1, -100.4], [29.8, -109.6],
  [29.7, -127.9], [52.4, -128.5], [-82.7, -128.5], [-79.7, -127.6], [-79.6, -122.6], [-90.1, -122.6], [-88.4, -55.5], [-99.1, -55.4], [-99.2, -42.1],
  [-88.4, -36.4], [-88.2, -22.6], [-99.1, -22.5], [-99.6, 11.7], [-104.4, 9.3], [-106.8, 11.8], [-119.4, 11.8], [-121.7, 9.5], [-123.8, 11.8],
  [-146.3, 11.6], [-146.2, 55.8], [-148.7, 58.2], [-148.9, 66.9], [-148.7, 75.2], [-146.2, 77.5]];
const NORTH = [[52.4, -128.5], [52.4, -201.8], [43.1, -201.8], [41.9, -216.4], [-61, -214.2], [-61, -143.5], [-52, -143.5], [-52, -132.5],
  [-61, -132.5], [-61, -128.5]];
// the small block west of the loading road (the road runs south from Atlantic Avenue at x = -66.3 and ends at
// (-57.6, -137.8) inside the generic outline: both blocks keep 5 m off its centreline, a pocket round its end)
const NW = [[-71.4, -165.4], [-82.9, -165.4], [-82.8, -156.1], [-84.9, -156.1], [-82.7, -128.5], [-71.4, -128.5]];
const SE = [[100, 106.1], [174.4, 105.9], [176.6, 107.9], [179.8, 104.6], [178.2, 67.2], [180.9, 60.6], [172.1, 52], [172.1, 33.6], [174.8, 26.3],
  [116.1, 23.4], [100, 7.3]];
const FAR = [[-146.3, 102.9], [-89.4, 107.3], [-76.9, 119.6], [-65.1, 102.6], [-46.7, 102.4], [-51.5, 190.3], [-4.1, 200.1], [47.2, 188.8], [44.5, 128.8],
  [56.4, 112.2], [70.5, 114.9], [64.5, 104], [179.8, 104.6], [174.8, 26.3], [116.1, 23.4], [89.8, 1.8], [80.4, -19.3], [80.4, -100.1],
  [29.8, -109.6], [29.7, -127.9], [52.4, -127.9], [52.4, -201.8], [43.1, -201.8], [41.9, -216.4], [-70.4, -214], [-70.3, -165.4], [-82.9, -165.4],
  [-79.6, -122.6], [-90.1, -122.6], [-88.4, -55.5], [-99.1, -55.4], [-88.2, -22.6], [-99.1, -22.5], [-99.6, 11.7], [-146.3, 11.6]];

const W = {
  east: [[82.8, -60.6], [82.8, -92.9]], // main entrance, faces Pinetree Way over the ring road and lots
  south: [[-1.2, 200.1], [19.4, 195.4]], // round south entrance (lower level)
  west: [[-90.1, -122.6], [-88.4, -55.5]], // faces Johnson Street over the lots
  northA: [[41.9, -216.4], [-61, -214.2]], // north anchor on Atlantic Avenue
  seEast: [[179.8, 104.6], [178.2, 67.2]], // south-east anchor, faces Pinetree Way
  seSouth: [[100, 106.1], [174.4, 105.9]], // south-east anchor, faces Barnet Highway
  nne: [[68.1, -100.4], [29.8, -109.6]], // faces north-east (Baldwin Street)
  lotW: [[-146.3, 11.6], [-146.2, 55.8]],
  lotN: [[-61, -214.2], [-61, -143.5]],
};

const WALL = 0xe0d9ca;
const FASCIA = 0x8a2f2f; // deep red-brown fascia band
const ROOF = 0x80847f;
const spec = {
  id,
  lodDistance: 750,
  colors: { band: 0x6e2626 },
  blocks: [
    { poly: MAIN, h: 10.5, wall: WALL, fascia: FASCIA, roof: ROOF, glaze: true, upper: { style: 'ribbon', color: 0xcfc6b4 } },
    { poly: NORTH, h: 12.5, wall: 0xd2cab8, fascia: FASCIA, roof: ROOF, glaze: false },
    { poly: NW, h: 8, wall: 0xd2cab8, fascia: FASCIA, roof: ROOF, glaze: false },
    { poly: SE, h: 12, wall: 0xd2cab8, fascia: FASCIA, roof: ROOF, glaze: false },
  ],
  farBlocks: [{ poly: FAR, h: 10.5, wall: WALL, fascia: FASCIA, roof: ROOF }],
  entrances: [
    { a: W.east[0], c: W.east[1], w: 22, vw: 12, out: 3, text: 'COQUITLAM CENTRE', bandH: 1.6, cap: 0.95, atrium: 9.2 },
    { a: W.south[0], c: W.south[1], w: 15, vw: 9, out: 3, text: 'COQUITLAM CENTRE', bandH: 1.4, cap: 0.8, atrium: 8.5 },
    { a: W.west[0], c: W.west[1], w: 16, vw: 9, out: 3.6, along: 6, text: 'FOOD COURT', bandH: 1.5, cap: 0.95 },
    { a: W.northA[0], c: W.northA[1], w: 16, vw: 9, out: 3, along: 30 },
  ],
  names: [
    { a: W.seEast[0], c: W.seEast[1], text: 'COQUITLAM CENTRE', height: 1.8, minY: 6 },
    { a: W.seSouth[0], c: W.seSouth[1], text: 'DEPARTMENT STORE', height: 2.0, minY: 5.5 },
    { a: W.northA[0], c: W.northA[1], text: 'MARKET', height: 2.6, minY: 6, along: -25 },
    { a: W.nne[0], c: W.nne[1], text: 'COQUITLAM CENTRE', height: 1.6, minY: 5.4 },
  ],
  pSigns: [
    { a: W.lotW[0], c: W.lotW[1], along: 0 },
    { a: W.lotN[0], c: W.lotN[1], along: 0 },
  ],
  // pylon on the north side of Barnet Highway (westbound centreline ~15 m south) east of the main south driveway,
  // between two street trees, faces along the highway (bearing 109 / 289). Review: the first spot by Pinetree Way
  // stood under the Millennium Line guideway, its blade cutting through the deck.
  pylons: [{ x: -17.5, z: 307.7, h: 16, w: 6.2, faces: [109, 289], text: 'COQUITLAM\nCENTRE', cap: 1.0 }],
  skylights: [[-5, -115, -5, -22], [-5, 22, -5, 95], [-135, 60, -22, 60], [16, -40, 74, -40]],
  plant: [[-40, -90, 12, 8], [40, -80, 10, 10], [-60, -20, 9, 9], [40, 10, 12, 8], [-110, 40, 10, 8], [-30, 130, 9, 9], [10, 170, 8, 8],
    [60, 70, 10, 8], [-10, -180, 14, 10], [140, 70, 12, 10], [-60, 80, 9, 7]],
  trees: [[-95.5, -112], [-95.5, -66], [-158, 30], [-158, 70]],
  beacon: { x: 0, y: 32, z: 0 },
};

const M = makeMall(spec);
export const build = M.build;
export const lod = M.lod;
export const signature = M.signature;
export const colliders = M.colliders;
export const beacon = M.beacon;
