// Alex Fraser Bridge (1986): cable-stayed, 465 m main span, two 154 m concrete H-pylons, stays in
// two planes fanning to the deck edges, Highway 91 over the Fraser at Annacis Island.
// Built by the shared cable-stayed builder (_cable_stayed.js) on the real deck from the road data
// (two one-way carriageways, 3 + 4 lanes, 57 m above the river). About 1,500 triangles, far ~400.
//
// Reference: work/landmark_ref/alex_fraser_bridge.{png,json}: towers 233 m either side of the
// landmark point (parts north_tower / south_tower), deck LiDAR 57-60 m, pylon 154 m (research).
import { cableStayed } from './_cable_stayed.js';

export const id = 'alex_fraser_bridge';
export const yaw = 'data';

const TOWER_S = 233; // m from mid-span to each pylon (465 m main span)
const DECK_Y = 57; // deck height above the river at mid-span (road data / LiDAR)

/** pylon stations: the named parts projected on the fitted deck axis */
function towers(ctx, D) {
  const o = D.P(0, 0, 0);
  const st = (name, fb) => {
    const p = ctx.part(name);
    if (!p) return fb;
    return (p[0] - o[0]) * D.fwd[0] + (p[1] - o[2]) * D.fwd[1];
  };
  return [st('north_tower', -TOWER_S), st('south_tower', TOWER_S)].sort((a, b) => a - b);
}

const bridge = cableStayed({
  name: id,
  names: ['alex fraser'],
  length: 1100,
  corridor: 45,
  fallback: { width: 28, gap: 0, y: (s) => DECK_Y - Math.max(0, Math.abs(s) - 300) * 0.045 },
  pylon: 'H',
  towers,
  top: 154,
  legW: 4.2,
  legD: 6.5,
  lean: 4,
  fan: [{ back: 222, fwd: 222 }, { back: 222, fwd: 222 }],
  stays: 12,
  zone: 44,
  firstStay: 16,
  colors: {
    pylon: 0xbdb9b0, pylonDark: 0xa6a299, capColor: 0xaaa69e, stay: 0xe9ebec, girder: 0x96958f,
    girderTop: 0xa9a8a2, pier: 0x8e8c86, lamp: 0x6b7075, asphalt: 0x3d3f43,
  },
  piers: [-420, -340, 340, 420],
  lodDistance: 1500,
});

export const build = bridge.build;
export const lod = bridge.lod;
export const signature = bridge.signature;
export const colliders = bridge.colliders;
export const beacon = { x: 0, y: 75, z: 0 };
