// stal̕əw̓asəm (Riverview) Bridge (2026): the four-lane cable-stayed replacement of the Pattullo
// Bridge between New Westminster and Surrey. One tall two-legged concrete pylon (~167 m) near the
// New Westminster side, stays in two planes fanning both ways to the deck edges, paths on both
// sides. Built by the shared cable-stayed builder (_cable_stayed.js) on the real deck from the road
// data (two 2-lane carriageways, crest ~45 m above the river around stations -215..0).
//
// Reference: work/landmark_ref/riverview_bridge.{png,json}. The LiDAR predates the bridge (no
// pylon in it), so the pylon station is an estimate from the research notes ("near the New
// Westminster side") and the road crest: PYLON_S below. Treat as approximate.
import { cableStayed } from './_cable_stayed.js';

export const id = 'riverview_bridge';
export const yaw = 'data';

const PYLON_S = -250; // estimated pylon station along the deck (m, + towards Surrey)
const DECK_Y = 45; // crest of the deck above the river (road data)

const bridge = cableStayed({
  name: id,
  names: ['riverview'],
  length: 1000,
  corridor: 45,
  fallback: { width: 20, gap: 0, y: (s) => DECK_Y - Math.max(0, Math.abs(s + 100) - 150) * 0.045 },
  pylon: 'H',
  towers: [PYLON_S],
  top: 167,
  legW: 3.8,
  legD: 6,
  lean: 6,
  fan: [{ back: 150, fwd: 230 }],
  stays: 13,
  zone: 50,
  firstStay: 14,
  colors: {
    pylon: 0xcfccc5, pylonDark: 0xb6b3ac, capColor: 0xbdbab3, stay: 0xf0f1f2, girder: 0x9c9b96,
    girderTop: 0xadaca7, pier: 0x8e8c86, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  lodDistance: 1400,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 66, z: 0 };
