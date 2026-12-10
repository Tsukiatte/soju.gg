// SkyBridge (1990): the SkyTrain Expo Line over the Fraser between New Westminster and Surrey,
// cable-stayed, 340 m main span, two 123 m concrete H-pylons, stays in two planes to the edges
// of the guideway deck. Built by the shared cable-stayed builder (_cable_stayed.js).
//
// The guideway deck itself is drawn by the transit system (src/world/transit.js), not the roads,
// so this model never draws a deck (`ownDeck: false`) and takes the deck height from the LiDAR:
// work/landmark_ref/skybridge.json along-section: pylon peaks at stations -166 and +177 (85 /
// 87 m above ground in 4 m cells), deck 50 m at mid-span, ~47 m at the pylons, 41 m at +/-300.
// About 1,300 triangles, far ~350.
import { cableStayed } from './_cable_stayed.js';

export const id = 'skybridge';
export const yaw = 'data';

const TOWERS = [-166, 177]; // stations of the pylons along the data bearing (110 deg), from LiDAR

const bridge = cableStayed({
  name: id,
  names: [], // not a road: always the straight deck from the data + LiDAR heights
  length: 640,
  corridor: 20,
  fallback: { width: 9, gap: 0, y: (s) => 50 - Math.min(s * s, 90000) * 1e-4 - Math.max(0, Math.abs(s) - 300) * 0.12 },
  pylon: 'H',
  towers: TOWERS,
  top: 123,
  legW: 3.2,
  legD: 5,
  lean: 2.5,
  fan: [{ back: 128, fwd: 160 }, { back: 160, fwd: 128 }],
  stays: 9,
  zone: 34,
  firstStay: 14,
  colors: {
    pylon: 0xc2beb5, pylonDark: 0xaaa69d, capColor: 0xaeaaa2, stay: 0xe9ebec, girder: 0x9a9993,
    girderTop: 0xaaa9a3, pier: 0x8e8c86, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  lamps: false,
  ownDeck: false,
  lodDistance: 1300,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 66, z: 0 };
