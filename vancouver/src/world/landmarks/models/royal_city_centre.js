// Royal City Centre (New Westminster, Sixth Street at Sixth Avenue): the enclosed two-level mall on the block of
// Sixth Street, Sixth Avenue, Eighth Street and Princess Street, with its rooftop parking and the residential tower
// rising from the podium's Princess Street side and the taller one on the Sixth Street corner. World axes (no yaw), origin = world (-3823, -285).
//
// Outlines: LiDAR generic tower:towers:66:21 (the podium, h 18.5, 51 vertices simplified to 2 m by
// tools/htp_mlc_poly.mjs; OSM names it "Royal City Centre", shop=mall) and :66:23 (the tower on the podium,
// h 54.3, its north-west face on the podium's Princess Street wall: drawn here 0.6 m inside that wall and cleared
// from the generic layer, so no two faces share a plane); :66:22 (h 70.5, the corner tower) the same way. The
// podium's Princess Street wall is pulled 4 m in off the lane (#62859) that runs along it. Urban site: the walls stand 7-16 m from the street
// centrelines, so the entrance canopies project 2 m and the pylon stands on the corner plaza at Sixth Street /
// Sixth Avenue.
// Signs (plain block letters, no logos): ROYAL CITY CENTRE over the Sixth Avenue and Sixth Street entrances, on
// the middle of the Sixth Avenue wall and on the corner pylon; MARKET on the Princess Street wall; a blue P for the roof parking.
// From memory / unsure: colours, entrance positions, the tower's window pattern; no tenant names.
import { makeMall, groundSpan } from './_mlc_mall.js';

export const id = 'royal_city_centre';

const MAIN = [[116.3, -82], [106.2, -95.1], [108.9, -97.2], [90.8, -119.9], [-3.2, -45.1], [-1.2, -42.6], [-20.6, -26.3], [-68, 12.6],
  [-71.4, 8.5], [-124.6, 52.3], [-101.7, 80], [-128.4, 102.9], [-123, 109.2], [-120, 106.5], [-104.2, 114.2], [-90.8, 110.7],
  [-88.4, 113.6], [-80.3, 106.9], [-75.9, 112.6], [-33.1, 77.1], [-35.1, 74.8], [-7.1, 52.1], [-5.2, 54], [45.4, 8.8],
  [56.7, -0.4], [58.6, 1.4], [109.8, -40.7], [106.8, -44.2], [113.8, -50.1], [110.6, -53.9], [118.9, -67.4]];
const TOWERS = [
  { poly: [[-20.6, -26.3], [-47.2, -4.7], [-33.9, 11.6], [-7.3, -10]], h: 36, rows: 11 }, // :66:23
  { poly: [[91.8, -118.7], [67.1, -99.1], [84.2, -77.7], [108.9, -97.2]], h: 52, rows: 16 }, // :66:22 (Sixth St corner)
];

const W = {
  sixthAve: [[58.6, 1.4], [109.8, -40.7]],
  sixthSt: [[108.9, -97.2], [90.8, -119.9]],
  aveWall: [[-5.2, 54], [45.4, 8.8]],
  princess: [[-71.4, 8.5], [-124.6, 52.3]],
  princessE: [[90.8, -119.9], [-3.2, -45.1]],
};

const WALL = 0xcfc6b8;
const FASCIA = 0x7a3b33; // brick-red fascia
const ROOF = 0x6f7375;
const PH = 13; // podium roof over the highest ground along it

function inset(poly, d) {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  return poly.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz) || 1;
    return [x - ((x - cx) / l) * d, z - ((z - cz) / l) * d];
  });
}

/** the residential tower on the podium, roof parking parapet lights */
function tower(b, ctx, far, C) {
  let hi = -1e9;
  for (let i = 0; i < MAIN.length; i++) hi = Math.max(hi, groundSpan(ctx, MAIN[i], MAIN[(i + 1) % MAIN.length])[1]);
  const y0 = hi + PH - 0.5; // starts inside the podium roof slab
  for (const [k, tw] of TOWERS.entries()) {
    const y1 = hi + PH + tw.h;
    const T = inset(tw.poly, 0.85); // 0.85 m inside the podium walls the LiDAR outline shares
    b.prism(T, y0, y1, 0xd9d4ca, { top: 0x8b8f91 });
    b.prism(inset(tw.poly, 1.5), y1, y1 + 2.4, 0x9a9590, { top: 0x7d8183 }); // mechanical penthouse
    if (far) continue;
    for (let i = 0; i < T.length; i++) {
      const a = T[i];
      const c = T[(i + 1) % T.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      b.windowWall(a, c, y0 + 1.6, y1 - 1.2, 0x5f7a8c, { style: 'punched', cols: Math.max(2, Math.round(len / 3.2)), rows: tw.rows, lit: 0.4, seed: k * 31 + i * 7 + 3 });
    }
  }
  if (far) return;
  for (const [x, z] of [[20, -60], [60, -60], [80, -90], [-60, 50], [-90, 80], [0, 20]]) {
    b.cylinder(x, hi + PH, z, 0.12, 0.1, 5, 0x5b6166, { n: 4, top: false });
    b.light(x, hi + PH + 5, z, C.glow, 4);
  }
}

const spec = {
  id,
  lodDistance: 700,
  colors: { band: 0x5a2a25 },
  blocks: [{ poly: MAIN, h: PH, wall: WALL, fascia: FASCIA, roof: ROOF, glaze: true, upper: { style: 'ribbon', color: 0xc4baa9 } }],
  entrances: [
    { a: W.sixthAve[0], c: W.sixthAve[1], w: 16, vw: 9, out: 1.2, along: 14, text: 'ROYAL CITY CENTRE', bandH: 1.4, cap: 0.8, atrium: 5 },
    { a: W.sixthSt[0], c: W.sixthSt[1], w: 14, vw: 8, out: 1.2, text: 'ROYAL CITY CENTRE', bandH: 1.3, cap: 0.7 },
  ],
  names: [
    { a: W.aveWall[0], c: W.aveWall[1], text: 'ROYAL CITY CENTRE', height: 1.8, minY: 6 },
    { a: W.princess[0], c: W.princess[1], text: 'MARKET', height: 2.2, minY: 5 },
  ],
  pSigns: [{ a: W.princessE[0], c: W.princessE[1], along: 30 }],
  pylons: [{ x: 124.5, z: -76, h: 9, w: 4.2, faces: [80, 260], text: 'ROYAL CITY\nCENTRE', cap: 0.7 }],
  skylights: [[-90, 70, 70, -60]],
  plant: [[40, -40, 10, 8], [-70, 60, 9, 8], [70, -80, 8, 8]],
  trees: [],
  extra: tower,
  beacon: { x: 0, y: 55, z: 0 },
};

const M = makeMall(spec);
export const build = M.build;
export const lod = M.lod;
export const signature = M.signature;
export const colliders = M.colliders;
export const beacon = M.beacon;
