// Oak Street Bridge (1957): four-lane steel plate-girder bridge (Hwy 99) from Marpole over the North
// Arm of the Fraser to Richmond. Thin config over _girder_bridge.js: four green steel plate girders
// under the real road deck, deepened over the two river piers of the main span, concrete
// hammerhead piers there, lamp standards along both edges, channel lights. The deck is the roads
// system's.
//
// Road data: the bridge edges are named "Oak Street Bridge" (8.5 m each way, slabs touching, no
// median gap); the deck runs flat at about 28 m over the river. Main span: the middle of the
// longest run over water; the span length is an estimate (no drawings at hand).
import { girderBridge } from './_girder_bridge.js';

export const id = 'oak_street_bridge';
export const yaw = 'data';

const G = girderBridge({
  name: id,
  names: ['oak street bridge'],
  length: 1000,
  corridor: 40,
  fallback: { width: 17, gap: 0, y: (s) => 28 - Math.max(0, Math.abs(s) - 300) * 0.02 },
  fallbackCenter: 0,
  span: 100,
  girder: { type: 'plate', count: 4, depth: 2.4, haunch: 2.2, haunchLen: 45, color: 0x56735a, soffit: 0x435a47 },
  pier: { style: 'hammer', color: 0xaaa69d, cap: 0x9a968e, thick: 3.0 },
  lamps: { every: 42, h: 10, color: 0x6d757a, light: [1.0, 0.8, 0.5] },
  lodDistance: 1300,
  rampCheck: true, // no girders over ramps that merge beside the slab or streets under the bridge ends
});

export const build = G.build;
export const lod = G.lod;
export const signature = G.signature;
export const colliders = G.colliders;
export const beacon = { x: 0, y: 40, z: 0 };
