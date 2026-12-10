// Knight Street Bridge (1974): four-lane concrete box-girder truck route from south Vancouver over
// the North Arm of the Fraser and Mitchell Island to Richmond. Thin config over _girder_bridge.js:
// plain grey box girder under the real road deck, deeply haunched over the tall rectangular wall
// piers of the river span, lamp standards along both edges, channel lights. The deck is the roads
// system's.
//
// Road data: the bridge edges are named "Knight Street" (8.5 m and 12.25 m, flagged bridge); the
// deck runs at about 21 m over the North Arm. Main span: the middle of the longest run over water;
// the span length is an estimate (no drawings at hand).
import { girderBridge } from './_girder_bridge.js';

export const id = 'knight_street_bridge';
export const yaw = 'data';

const G = girderBridge({
  name: id,
  names: ['knight street'],
  length: 1400,
  corridor: 50,
  fallback: { width: 17, gap: 0, y: (s) => 21 - Math.max(0, Math.abs(s) - 250) * 0.03 },
  fallbackCenter: 0,
  span: 125,
  girder: { type: 'box', depth: 2.8, haunch: 3.6, haunchLen: 55, color: 0xb2b0aa, soffit: 0x96948f },
  pier: { style: 'wall', color: 0xaeaba4, cap: 0x8f8d88, thick: 3.4 },
  lamps: { every: 45, h: 10.5, color: 0x7f868c, light: [1.0, 0.8, 0.5] },
  lodDistance: 1400,
});

export const build = G.build;
export const lod = G.lod;
export const signature = G.signature;
export const colliders = G.colliders;
export const beacon = { x: 0, y: 34, z: 0 };
