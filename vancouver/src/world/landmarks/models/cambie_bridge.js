// Cambie Bridge (1985): six-lane prestressed-concrete box-girder bridge over the east end of False
// Creek. Thin config over _girder_bridge.js: smooth light-grey box girder under the real road deck,
// deepened (haunched) over the two river piers of the navigation span, slender twin-column piers,
// lamp standards along both edges, channel lights. The deck itself is the roads system's.
//
// Road data: the bridge edges are named "Cambie Street Bridge" (7.5 m and 10.75 m); the north end
// curves away to the Nelson / Smithe ramps, so only edges within 20 deg of the fitted axis are used
// (deckModel) and the sampled length stops short of the ramps. Main span: the middle of the longest
// run over water (False Creek); span length is an estimate from photos (no drawings at hand).
import { girderBridge } from './_girder_bridge.js';

export const id = 'cambie_bridge';
export const yaw = 'data';

const G = girderBridge({
  name: id,
  names: ['cambie street bridge'],
  length: 820,
  corridor: 70,
  fallback: { width: 21.5, gap: 0, y: () => 14 },
  fallbackCenter: 0,
  span: 110,
  girder: { type: 'box', depth: 2.6, haunch: 2.6, haunchLen: 50, color: 0xc3c0b8, soffit: 0xa9a69f },
  pier: { style: 'twin', color: 0xbdb9b0, cap: 0x9d9a93, thick: 2.6 },
  lamps: { every: 40, h: 10.5, color: 0x8a9096, light: [1.0, 0.86, 0.62] },
  lodDistance: 1200,
});

export const build = G.build;
export const lod = G.lod;
export const signature = G.signature;
export const colliders = G.colliders;
export const beacon = { x: 0, y: 26, z: 0 };
