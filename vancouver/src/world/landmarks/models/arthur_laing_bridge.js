// Arthur Laing Bridge (1975): four-lane steel box-girder bridge from Granville St / SW Marine Dr over
// the North Arm of the Fraser to Sea Island (YVR). Thin config over _girder_bridge.js: light-grey
// steel box girder under the real road deck, haunched over the two river piers of the main span,
// concrete hammerhead piers there, lamp standards along both edges, channel lights. The deck is
// the roads system's.
//
// Road data: in OSM the carriageways are named "Grant McConachie Way" (7.75 m, flagged bridge); the
// deck runs at about 17 m over the river and curves west at the Sea Island end, where deckModel
// drops segments more than 20 deg off the fitted axis. Main span: the middle of the longest run over
// water; the span length is an estimate (no drawings at hand).
import { girderBridge } from './_girder_bridge.js';

export const id = 'arthur_laing_bridge';
export const yaw = 'data';

const G = girderBridge({
  name: id,
  names: ['grant mcconachie'],
  length: 900,
  corridor: 45,
  fallback: { width: 15.5, gap: 0, y: (s) => 17 - Math.max(0, Math.abs(s) - 250) * 0.025 },
  fallbackCenter: 0,
  span: 140,
  girder: { type: 'box', depth: 2.6, haunch: 3.0, haunchLen: 60, color: 0xc4c7c8, soffit: 0xa3a6a8 },
  pier: { style: 'hammer', color: 0xb0ada5, cap: 0x9d9a93, thick: 3.0 },
  lamps: { every: 44, h: 10, color: 0x7b8287, light: [1.0, 0.8, 0.5] },
  lodDistance: 1300,
  rampCheck: true, // no girders over ramps that merge beside the slab or streets under the bridge ends
});

export const build = G.build;
export const lod = G.lod;
export const signature = G.signature;
export const colliders = G.colliders;
export const beacon = { x: 0, y: 30, z: 0 };
