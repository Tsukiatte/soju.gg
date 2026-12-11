// Museum of Anthropology at UBC (Arthur Erickson, 1976) on the Point Grey cliffs: long, low grey
// concrete galleries; the Great Hall at the north end built of massive concrete post-and-beam
// portal frames that step up towards the sea, glazed between the frames with a 15 m glass wall
// facing north; lower portal frames over the entrance ramp; outside on the lawn a group of
// totem poles (plain carved-cedar poles with a few painted bands) and two Haida houses.
// About 1,350 triangles, far LOD about 250.
//
// Frame: `yaw = 'data'` (bearing 22 deg = the building's long axis): local -Z points NNE towards the
// sea, +X ESE. FOOTPRINT is the Overture outline from work/landmark_ref/museum_of_anthropology.json
// rotated into this frame (`replace: true`: the generic building is gone, this covers it all).
// Gallery roof 5.2 m (LiDAR p50 4.9, tag 5.1); Great Hall 15 m (research; LiDAR sees through glass).
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'museum_of_anthropology';
export const yaw = 'data';

const CONCRETE = 0xb9b6ad;
const CONCRETE_DARK = 0x9c998f;
const GLASS = 0x5d7a80;
const GLASS_GLOW = [0.55, 0.45, 0.3];
const ROOF = 0x8f8d86;
const CEDAR = 0x6e4a30;
const CEDAR_DARK = 0x4a3020;
const PAINT = [0x1c1c1e, 0xa8302a, 0x2f7a78];
const LAMP = [1.0, 0.88, 0.65];

const FOOT = -4;
const ROOF_Y = 5.2;
const FOOTPRINT = [[-36, 60.8], [-36.1, 63.4], [-16.5, 63.5], [-16.5, 67.3], [12.1, 67.4], [12.3, 40.2], [21.6, 40.4], [21.7, 14],
  [45.5, 14], [45.9, -74.8], [25.4, -74.9], [25.3, -63.4], [4.3, -63.5], [4.2, -46.5], [-17.8, -46.4], [-17.8, -30], [-22, -30.1],
  [-21.9, -38.7], [-33.3, -38.7], [-33.5, -22.3], [-40.5, -22.3], [-40.7, 15.1], [-43.3, 15.1], [-43.3, 18.9], [-46.3, 18.9],
  [-46.3, 22.9], [-49.7, 22.9], [-49.9, 26.6], [-52.7, 26.6], [-52.9, 45.6], [-49.9, 45.6], [-49.9, 49], [-46.7, 48.9],
  [-46.8, 52.4], [-42.9, 52.5], [-42.9, 56.6], [-39.6, 56.6], [-39.5, 60.7]];
/** Great Hall: x span, frames from the south (low) to the north glass wall (high) */
const HALL = { x0: 25.4, x1: 45.9, z0: -30, z1: -74.8, frames: 7, h0: 7, h1: 15 };
/** portal frames over the entrance ramp (lower, same rhythm) */
const RAMP = { x0: 4.3, x1: 21.6, z0: 12, z1: -44, frames: 6, h0: 6.4, h1: 8.6 };
/** totem poles on the lawn between the Great Hall and the Haida houses (the pond is on the basemap).
 *  Cecil Green Park Road ends on this lawn (carriageway about x -12..+4 from z -50 north): every pole
 *  stands 2 m or more off its sidewalk (the first one stood in the lane at (-4, -60) before). */
const POLES = [[-14, -87, 11], [-11, -66, 9], [-18, -59, 12.5], [-25, -66, 8.5], [-9, -76, 10], [-20, -78, 9.5]];
const HOUSES = [[-38, -84, 0.25], [-50, -64, 0.5]];

function frames(b, F, detailed) {
  const n = F.frames;
  const w = F.x1 - F.x0;
  let prevH = null;
  let prevZ = null;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const z = F.z0 + (F.z1 - F.z0) * t;
    const h = F.h0 + (F.h1 - F.h0) * t;
    // glazed bay between this frame and the previous one: its roof steps up with the frames
    if (prevZ != null) {
      const zc = (z + prevZ) / 2;
      const d = Math.abs(z - prevZ);
      b.box((F.x0 + F.x1) / 2, ROOF_Y - 0.3, zc, w - 1.6, prevH - 0.4 - ROOF_Y + 0.3, d, GLASS, { emissive: GLASS_GLOW, top: shade(GLASS, 1.15) });
    }
    // posts and the deep beam, with the beam ends projecting past the posts
    for (const x of [F.x0 + 0.7, F.x1 - 0.7]) b.box(x, FOOT, z, 1.3, h - FOOT, 1.3, CONCRETE, { top: false });
    b.box((F.x0 + F.x1) / 2, h, z, w + 6, 1.7, 1.3, CONCRETE, { bottom: CONCRETE_DARK });
    if (detailed && prevZ != null) {
      // longitudinal edge beams linking the frames
      for (const x of [F.x0 + 0.7, F.x1 - 0.7]) b.beam([x, prevH + 0.6, prevZ], [x, h + 0.6, z], 0.9, 0.9, CONCRETE_DARK);
    }
    prevH = h;
    prevZ = z;
  }
  return { zEnd: prevZ, hEnd: prevH };
}

/** lowest / highest terrain (relative to the origin) along a-b, sampled about every metre */
function groundAlong(ctx, a, b) {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= n; i++) {
    const h = ctx.heightAt(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return { lo, hi };
}

function massing(b, ctx, detailed) {
  // the walls reach 0.5 m below the lowest ground along the footprint (the site falls towards the cliff)
  let foot = FOOT;
  for (let i = 0; i < FOOTPRINT.length; i++) foot = Math.min(foot, groundAlong(ctx, FOOTPRINT[i], FOOTPRINT[(i + 1) % FOOTPRINT.length]).lo - 0.5);
  b.prism(FOOTPRINT, foot, ROOF_Y, CONCRETE, { top: ROOF });
  if (!detailed) return;
  // a deep fascia band all round and ground-floor glazing between concrete piers: per wall, the glazing
  // starts 0.3 m above the highest ground along it (lower where the lawn falls away, shorter where it rises)
  const ccw = FOOTPRINT.reduce((a, p, i) => { const q = FOOTPRINT[(i + 1) % FOOTPRINT.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0;
  FOOTPRINT.forEach((p, i) => {
    const q = FOOTPRINT[(i + 1) % FOOTPRINT.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 9) return;
    const y0 = groundAlong(ctx, p, q).hi + 0.3;
    const y1 = Math.min(ROOF_Y - 0.6, Math.max(3.4, y0 + 1.5));
    if (y1 - y0 < 1.2) return;
    const rows = Math.max(1, Math.round((y1 - y0) / 2.8));
    const cols = Math.max(1, Math.round(len / 5));
    b.windowWall(ccw ? p : q, ccw ? q : p, y0, y1, CONCRETE, { style: 'curtain', cols, rows, lit: 0.5, seed: i });
  });
}

export function build(ctx) {
  const b = new Builder();
  massing(b, ctx, true);
  const hall = frames(b, HALL, true);
  frames(b, RAMP, true);
  // the north glass wall of the Great Hall
  const zg = hall.zEnd - 0.75;
  b.windowWall([HALL.x1 - 1.4, zg], [HALL.x0 + 1.4, zg], 0.2, hall.hEnd - 0.2, GLASS, { style: 'curtain', cols: 7, rows: 4, lit: 0.95 });
  b.box((HALL.x0 + HALL.x1) / 2, FOOT, zg + 0.1, HALL.x1 - HALL.x0 - 2.6, hall.hEnd - FOOT - 0.2, 0.2, GLASS, { emissive: GLASS_GLOW });
  b.bakeAO({ ground: 0, height: 5, base: 0.72 });

  b.ao = false;
  // totem poles: carved cedar with a few painted bands and a wider top figure
  POLES.forEach(([x, z, h], i) => {
    const g = ctx.heightAt(x, z);
    b.cylinder(x, g - 0.5, z, 0.55, 0.42, h + 0.5, CEDAR, { n: 6 });
    for (let k = 0; k < 3; k++) {
      const y = g + h * (0.25 + 0.25 * k);
      b.cylinder(x, y, z, 0.6, 0.6, 0.9, PAINT[(i + k) % 3], { n: 6 });
    }
    b.box(x, g + h - 0.2, z, 2.2, 0.5, 0.6, CEDAR_DARK); // outstretched wings / top figure
    b.light(x, g + 0.6, z - 1.2, LAMP, 1.8);
  });
  // two Haida plank houses on the lawn
  for (const [x, z, a] of HOUSES) {
    const g = ctx.heightAt(x, z);
    // walls reach 0.5 m below the lowest corner on the slope
    let base = -1.5;
    for (const [cx, cz] of [[-5.5, -6.5], [5.5, -6.5], [5.5, 6.5], [-5.5, 6.5], [0, -6.5], [0, 6.5], [-5.5, 0], [5.5, 0]]) {
      base = Math.min(base, ctx.heightAt(x + cx * Math.cos(a) + cz * Math.sin(a), z - cx * Math.sin(a) + cz * Math.cos(a)) - g - 0.5);
    }
    b.save().translate(x, g, z).rotateY(a);
    b.box(0, base, 0, 11, 3.7 - base, 13, CEDAR, { top: false });
    b.gable(0, 3.7, 0, 11.6, 1.6, 13.6, CEDAR_DARK, { axis: 'z', overhang: 0.3, end: CEDAR });
    b.cylinder(0, -0.5, -6.9, 0.45, 0.4, 9.5, CEDAR, { n: 6 }); // frontal pole
    b.box(0, 0, -6.55, 1.4, 2.2, 0.15, CEDAR_DARK); // doorway
    b.restore();
  }
  // gallery lamps along the entrance side
  for (let z = 30; z > -40; z -= 18) b.light(47.2, 4.2, z, LAMP, 2.4);
  return b.toObject(id);
}

export const lod = {
  distance: 800,
  far(ctx) {
    const b = new Builder();
    massing(b, ctx, false);
    frames(b, { ...HALL, frames: 4 }, false);
    b.bakeAO({ ground: 0, height: 5, base: 0.72 });
    return b.toObject(id + ':far');
  },
};

export const colliders = [...polyCollider(FOOTPRINT, FOOT, ROOF_Y)];
export const beacon = { x: 35, y: 24, z: -50 };
