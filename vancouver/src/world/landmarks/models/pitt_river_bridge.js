// Pitt River Bridge (2009): Lougheed Highway (Hwy 7), seven lanes on twin decks, ~380 m of
// cable-stayed deck with a 190 m main span. The real bridge has three cable planes: slim low
// pylons at both deck edges and in the median at each of the two main piers. Built by the shared
// cable-stayed builder (_cable_stayed.js) on the real deck from the road data.
//
// Reference: work/landmark_ref/pitt_river_bridge.{png,json}: along-section peaks at stations -94
// and +96 (the pylons; 190 m apart = the main span), deck 16.7 m above the river, research height
// 60 m. The roads system draws the two decks with overlapping slabs (no median gap), so the median
// column/plane (`median: true`) only appears if a later road build leaves a gap; until then the
// model shows the two edge pylons of each pier.
import { cableStayed } from './_cable_stayed.js';

export const id = 'pitt_river_bridge';
export const yaw = 'data';

const TOWERS = [-94, 96]; // pylon stations along the data bearing (123 deg), from the LiDAR section
const DECK_Y = 16.7;

const bridge = cableStayed({
  name: id,
  names: ['pitt river'],
  length: 560,
  corridor: 40,
  fallback: { width: 30, gap: 0, y: (s) => DECK_Y - Math.max(0, Math.abs(s) - 130) * 0.05 },
  pylon: 'twin',
  median: true,
  towers: TOWERS,
  top: 55,
  legW: 2.4,
  legD: 3.6,
  fan: [{ back: 86, fwd: 84 }, { back: 84, fwd: 86 }],
  stays: 6,
  zone: 16,
  firstStay: 10,
  colors: {
    pylon: 0xcac7c0, pylonDark: 0xb2afa8, capColor: 0xb8b5ae, stay: 0xeeeff0, girder: 0x9c9b96,
    girderTop: 0xadaca7, pier: 0x8e8c86, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  lodDistance: 1100,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 34, z: 0 };
