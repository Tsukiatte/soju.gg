// Golden Ears Bridge (2009): Highway between Pitt Meadows / Maple Ridge and Langley, a 968 m
// continuous cable-stayed girder with four pylons (3 x 242 m spans + 2 x 121 m side spans). Each
// pylon is a pair of free-standing concrete columns, one either side of the deck, with no cross
// beam above the road; fans of stays in two planes run to the deck edges; gold crowns on every
// column (the real ones carry golden eagle sculptures: plain gold finials here, no artwork).
// Built by the shared cable-stayed builder (_cable_stayed.js) on the real deck from the road data.
//
// Reference: work/landmark_ref/golden_ears_bridge.{png,json}: the column pairs show as white dots
// at about (-62, -315), (-20, -75), (23, 162), (67, 400) local metres (LiDAR spot 57 m on one);
// deck ~41 m above the river. The data bearing (3 deg) is ~13 deg off the real deck (~350 deg):
// the builder fits its own axis to the roads.
import { cableStayed, stationsFromWorld } from './_cable_stayed.js';

export const id = 'golden_ears_bridge';
export const yaw = 'data';

const PYLONS = [[-62, -315], [-20, -75], [23, 162], [67, 400]]; // world offsets (m east, m south)
const DECK_Y = 40.5; // deck height above the river (road data)
const REACH = 108; // outermost stay from its pylon (half of a 242 m span, less the closure)

const bridge = cableStayed({
  name: id,
  names: ['golden ears'],
  length: 1080,
  corridor: 45,
  fallback: { width: 24, gap: 0, y: (s) => DECK_Y - Math.max(0, Math.abs(s - 40) - 440) * 0.04 },
  pylon: 'twin',
  towers: (ctx, D) => stationsFromWorld(ctx, D, PYLONS),
  top: 80,
  legW: 2.8,
  legD: 4.2,
  fan: [{ back: REACH, fwd: REACH }, { back: REACH, fwd: REACH }, { back: REACH, fwd: REACH }, { back: REACH, fwd: REACH }],
  stays: 7,
  zone: 22,
  firstStay: 12,
  colors: {
    pylon: 0xc9c6bf, pylonDark: 0xb1aea7, capColor: 0xc9a23a, stay: 0xeeeff0, girder: 0x8f969c,
    girderTop: 0xa3a9ae, pier: 0x8e8c86, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  lodDistance: 1300,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 58, z: 0 };
