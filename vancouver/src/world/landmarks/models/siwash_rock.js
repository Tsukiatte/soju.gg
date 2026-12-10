// Siwash Rock / Skaish (Stanley Park): a basalt sea stack standing just off the west seawall, a rough
// dark pillar slightly wider at the top, with one stubborn wind-bent Douglas fir on its summit.
// About 500 triangles, far LOD about 150.
//
// Measured from work/landmark_ref/siwash_rock.{png,json}: the stack stands at the origin in the
// intertidal zone (terrain 0.1 m), about 25 m north-west of the cliff foot and the seawall; LiDAR
// sees a 10-12 m blob through its 4 m cells, the research height is 15-18 m: the rock is drawn 16 m
// tall plus the tree. A natural object: the irregular outline is a fixed pseudo-random jitter (the same
// every build), stacked rings of 11 sides joined by `prism(..., { topPoly })`. Frame: world axes.
import { Builder, circleCollider, shade, mixColor } from '../kit.js';

export const id = 'siwash_rock';

const BASALT = 0x48433e;
const BASALT_LIGHT = 0x6a645b;
const BARNACLE = 0x6f6a60;
const WEED = 0x2b2a1f;
const MOSS = 0x56653a;
const FIR = 0x2c4a2e;
const FIR_DARK = 0x23392a;
const BARK = 0x4a3526;

const SIDES = 11;
/** rings bottom to top: [y, radius, centre shift x, centre shift z] (wider at the top, leaning a little) */
const RINGS = [
  [-4.0, 7.6, 0.0, 0.0],
  [-0.4, 7.0, 0.1, 0.1],
  [1.6, 6.1, 0.2, 0.0],
  [4.5, 5.3, 0.3, -0.2],
  [8.0, 5.0, 0.2, -0.3],
  [11.0, 5.4, 0.0, -0.4],
  [13.8, 5.9, -0.2, -0.3],
  [15.4, 5.6, -0.3, -0.2],
  [16.2, 4.2, -0.3, -0.2],
];

const hash = (i) => {
  const v = Math.sin(i * 91.17 + 7.3) * 43758.5453;
  return v - Math.floor(v);
};

function ring(k, sides) {
  const [, r, sx, sz] = RINGS[k];
  const out = [];
  for (let i = 0; i < sides; i++) {
    // per-column jitter keeps vertical ribs (columnar basalt), per-ring jitter roughens them
    const j = 0.78 + 0.34 * hash(i * 3 + sides) + 0.1 * (hash(i * 7 + k * 13) - 0.5);
    const a = (i / sides) * Math.PI * 2 + 0.2;
    out.push([sx + Math.cos(a) * r * j, sz + Math.sin(a) * r * j]);
  }
  return out;
}

function ringColor(k) {
  const y = RINGS[k][0];
  if (y < -1) return WEED;
  if (y < 1) return BARNACLE;
  return shade(mixColor(BASALT, BASALT_LIGHT, Math.min(1, y / 18)), 0.9 + 0.2 * hash(k * 5));
}

function fir(b, x, y, z, far) {
  // trunk leaning away from the prevailing south-westerly, crown in three tiers
  const lean = [0.9, 0, 0.7];
  const top = [x + lean[0] * 2.2, y + 6.2, z + lean[2] * 2.2];
  b.tube([x, y - 0.4, z], top, 0.22, BARK, { n: 4, r1: 0.1 });
  const tiers = far ? [[0.45, 2.2, 3.4]] : [[0.3, 1.9, 2.4], [0.55, 1.5, 2.0], [0.8, 1.0, 1.6]];
  for (const [f, r, h] of tiers) {
    const cx = x + (top[0] - x) * f;
    const cy = y + 6.2 * f - 0.8;
    const cz = z + (top[2] - z) * f;
    b.cylinder(cx, cy, cz, r, 0, h, f > 0.5 ? FIR : FIR_DARK, { n: far ? 5 : 6, smooth: false, bottom: true });
  }
}

function construct(ctx, far) {
  const b = new Builder();
  const sides = far ? 7 : SIDES;
  for (let k = 0; k < RINGS.length - 1; k++) {
    const last = k === RINGS.length - 2;
    b.prism(ring(k, sides), RINGS[k][0], RINGS[k + 1][0], ringColor(k), {
      topPoly: ring(k + 1, sides),
      top: last ? MOSS : false,
    });
  }
  if (!far) {
    // fallen blocks around the foot, half in the water
    for (let i = 0; i < 6; i++) {
      const a = i * 1.07 + 0.4;
      const r = 7.4 + 1.6 * hash(i + 40);
      b.icosphere(Math.cos(a) * r, -0.6, Math.sin(a) * r, 1.0 + 0.9 * hash(i + 50), 1, shade(BASALT, 0.85 + 0.3 * hash(i)), {});
    }
    // salal and shrubs on the summit
    for (const [x, z, s] of [[-2.2, 1.4, 1.2], [1.8, -2.4, 0.9], [-1.2, -2.8, 0.8]]) b.icosphere(x, 16.3, z, s, 1, MOSS, {});
  }
  const t = RINGS[RINGS.length - 1];
  fir(b, t[2] + 0.4, t[0], t[3] + 0.6, far);
  b.bakeAO({ ground: -0.5, height: 5, base: 0.7 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, true),
};

export const colliders = circleCollider(0, 0, 7.2, -4, 16, 8);
export const beacon = { x: 0, y: 30, z: 0 };
