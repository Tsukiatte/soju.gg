// Port Mann Bridge (2012): Highway 1 over the Fraser, 470 m main span, twin 5-lane decks 65 m wide
// overall, two slender concrete pylons standing in the median between the decks, 288 white stays
// in two inclined planes from each pylon head out to the outer deck edges (the "X" both pylons
// leave in the LiDAR). Built by the shared cable-stayed builder (_cable_stayed.js) on the real
// deck from the road data. About 2,000 triangles, far ~500.
//
// Reference: work/landmark_ref/port_mann_bridge.{png,json}: pylon tops read off the sheet at
// (5, 50) and (120, 500) local metres (LiDAR spot 157 m above ground on the first one); deck 42 m.
// The data bearing (155 deg) is ~10 deg off the real deck (~166 deg): the builder fits its own axis.
import { cableStayed, stationsFromWorld } from './_cable_stayed.js';

export const id = 'port_mann_bridge';
export const yaw = 'data';

const PYLONS = [[5, 50], [120, 500]]; // world offsets (m east, m south) of the pylons, from the sheet
const DECK_Y = 42.4; // deck height above the river on the stayed spans (road data)

const bridge = cableStayed({
  name: id,
  names: ['port mann'],
  length: 1500,
  corridor: 50,
  fallback: { width: 50, gap: 5, y: (s) => DECK_Y - Math.max(0, Math.abs(s - 275) - 420) * 0.04 },
  pylon: 'mono',
  planes: 'edges',
  towers: (ctx, D) => stationsFromWorld(ctx, D, PYLONS),
  top: 160,
  legW: 4.4,
  legD: 8,
  fan: [{ back: 186, fwd: 226 }, { back: 226, fwd: 186 }],
  stays: 14,
  zone: 52,
  firstStay: 14,
  colors: {
    pylon: 0xd6d4cf, pylonDark: 0xbcbab4, capColor: 0xc4c2bc, stay: 0xf2f3f4, girder: 0xa3a29d,
    girderTop: 0xb0afaa, pier: 0x95938e, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  piers: [-300, -220, 740],
  lodDistance: 1500,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 62, z: 0 };
