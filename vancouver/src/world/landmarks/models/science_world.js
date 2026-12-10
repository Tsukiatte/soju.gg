// Science World (Expo 86): mirror-silver geodesic sphere on a white ring building at the east end
// of False Creek. Building exemplar ("replace": true; about 1,200 triangles, far LOD about 350).
//
// Everything is measured from work/landmark_ref/science_world.{png,json} (local metres, +x east,
// +z south, origin = landmark point): the footprint polygons are the Overture building parts,
// simplified to ~1 m; roof levels are the LiDAR medians (ring 11 m, east wing 13.5 m); the sphere
// is the 40 m circle of the "dome" part, top 47 m above ground => radius 20, centre 27 m up.
import { Builder, polyCollider, shade, mixColor } from '../kit.js';

export const id = 'science_world';
// no `yaw` export: the polygons are already in world orientation (unrotated local frame)

const WHITE = 0xe6e9ec;
const BLUE = 0x2b5fb4;
const ROOF = 0x9aa0a6;
const FRAME = 0xc8ced4;
const SILVER_SKY = 0xdde8f2;
const SILVER_HORIZON = 0xaab6c2;
const SILVER_GROUND = 0x6c757d;
const NODE_LIGHT = [0.95, 0.97, 1.0];

const FOOT = -4.5; // walls run down to here: the west side stands over the False Creek shore
const RING_ROOF = 11;
const WING_ROOF = 13.5;
const FASCIA = 1.3; // blue band under each roof edge
const DOME = { x: -19.6, z: 6.7, r: 20, cy: 27, collarR: 15.4, collarTop: 15.2 };

// ring building under the sphere (Overture part, tag 10 m / LiDAR 11-14 m)
const RING = [[15, -41.2], [8.9, -44.9], [-1, -28.4], [4.7, -24.1], [2, -19.8], [-8.7, -26.7], [-19.4, -28.3], [-30.8, -26.8],
  [-30.2, -24], [-36.6, -22], [-47.7, -10.6], [-50.9, -2.4], [-50.6, 15.7], [-47, 24.4], [-36.6, 35.5], [-35.9, 34.1],
  [-28.7, 37], [-29.3, 39.6], [-19.7, 41], [-8.5, 39.1], [1.2, 33.6], [7.9, 27.3], [12.3, 18.4], [17.2, 20], [16, 23.3],
  [35, 32.2], [37.9, 25], [21.9, 19.8], [23.1, 16.5], [18.3, 15.1], [19.8, 6.1], [17.7, -6.8], [14.7, -13.3], [5.7, -23.7],
  [8.9, -27.4], [6.2, -29.5]];
// east wing (Overture part, 14 m)
const WING = [[45.2, 27.7], [48.5, 5.8], [47.1, -5.1], [45, -4.6], [43, -13.9], [44.8, -15], [41.2, -24.3], [28.8, -41.6],
  [30, -43], [21.3, -50.7], [6.2, -29.5], [8.9, -27.4], [5.7, -23.7], [14.7, -13.3], [17.7, -6.8], [19.8, 6.1], [18.3, 15.1],
  [23.1, 16.5], [21.9, 19.8]];
// whole building outline (Overture building) for the collider
const OUTLINE = [[-8.7, -26.7], [-19.4, -28.3], [-30.8, -26.8], [-36.6, -22], [-47.7, -10.6], [-50.9, -2.4], [-50.6, 15.7],
  [-42.5, 30.4], [-36.6, 35.5], [-28.7, 37], [-19.7, 41], [-8.5, 39.1], [1.2, 33.6], [7.9, 27.3], [12.3, 18.4], [16, 23.3],
  [35, 32.2], [37.9, 25], [45.2, 27.7], [48.1, 16.4], [47.1, -5.1], [43, -13.9], [41.2, -24.3], [28.8, -41.6], [21.3, -50.7],
  [15, -41.2], [8.9, -44.9], [-1, -28.4]];

const hash = (i) => {
  const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};

/** Mirror panels: each facet "reflects" sky or ground depending on its tilt, with panel-to-panel variation. */
function panelColor(n, i) {
  const up = n[1];
  const c = up >= 0 ? mixColor(SILVER_HORIZON, SILVER_SKY, Math.min(1, up * 1.4)) : mixColor(SILVER_HORIZON, SILVER_GROUND, Math.min(1, -up * 2.2));
  return shade(c, 0.84 + 0.3 * hash(i));
}

function base(b, detailed) {
  for (const [poly, roof] of [[RING, RING_ROOF], [WING, WING_ROOF]]) {
    b.prism(poly, FOOT, roof - FASCIA, WHITE, { top: false });
    b.prism(poly, roof - FASCIA, roof, BLUE, { top: ROOF });
    if (detailed) {
      // ground-floor glazing and a clerestory ribbon (shader windows: 2 triangles per wall)
      b.windowRing(poly, 0.4, 4.6, FRAME, { style: 'curtain', bay: 2.6, rows: 1, lit: 0.7, minLen: 5 });
      b.windowRing(poly, 6.2, 8.4, WHITE, { style: 'ribbon', bay: 3, rows: 1, lit: 0.45, minLen: 5, seed: 40 });
    }
  }
}

export function build() {
  const b = new Builder();
  base(b, true);

  // white collar the sphere sits in, with a blue rim
  const d = DOME;
  b.cylinder(d.x, RING_ROOF, d.z, d.collarR + 1.2, d.collarR, d.collarTop - RING_ROOF - 0.6, WHITE, { n: 20, top: false });
  b.cylinder(d.x, d.collarTop - 0.6, d.z, d.collarR + 0.25, d.collarR + 0.25, 0.6, BLUE, { n: 20, top: ROOF });

  // roof plant on the wing so the big flat roof is not empty
  b.box(31, WING_ROOF, -14, 9, 2.2, 6, 0xb4b9be, { rotY: 0.6 });
  b.box(36, WING_ROOF, 8, 6, 1.6, 10, 0xaab0b6, { rotY: 0.1 });

  b.bakeAO({ ground: 0, height: 9, base: 0.74 });

  // geodesic sphere: 20 * 5^2 = 500 mirror facets (the real one has 766), cut where it meets the collar
  b.ao = false;
  const nodes = b.icosphere(d.x, d.cy, d.z, d.r, 5, panelColor, { minY: d.collarTop - d.cy + 0.5 });
  // 391 lights sit on the real sphere's nodes: one sprite per node, a starfield at night
  for (const p of nodes) {
    const k = 1.012;
    b.light(d.x + (p[0] - d.x) * k, d.cy + (p[1] - d.cy) * k, d.z + (p[2] - d.z) * k, NODE_LIGHT, 1.5);
  }
  return b.toObject(id);
}

export const lod = {
  distance: 900,
  far() {
    const b = new Builder();
    base(b, false);
    const d = DOME;
    b.cylinder(d.x, RING_ROOF, d.z, d.collarR + 1.2, d.collarR, d.collarTop - RING_ROOF, WHITE, { n: 10, top: false });
    b.bakeAO({ ground: 0, height: 9, base: 0.74 });
    b.ao = false;
    const nodes = b.icosphere(d.x, d.cy, d.z, d.r, 3, panelColor, { minY: d.collarTop - d.cy + 0.5 });
    for (let i = 0; i < nodes.length; i += 2) b.light(nodes[i][0], nodes[i][1], nodes[i][2], NODE_LIGHT, 2.4);
    return b.toObject(id + ':far');
  },
};

export const colliders = polyCollider(OUTLINE, FOOT, WING_ROOF);
/** discovery beacon: over the waterfront plaza on the west side rather than inside the sphere */
export const beacon = { x: -19.6, y: 52, z: 6.7 };
