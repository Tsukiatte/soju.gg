// Grouse Mountain peak (1,128 m): the Peak Chalet, the Skyride peak station, the floodlit ski run
// down the face ("The Cut", seen from all over the city at night) and, 1.1 km further up on the
// summit, the Eye of the Wind: a 65 m white wind turbine with a glass viewing pod on the nacelle.
//
// Frame: world axes (no `yaw` export). Footprints from work/landmark_ref/grouse_mountain_top.json
// (no LiDAR up here: heights from the research notes and photos). The generic Overture buildings
// are not replaced, so every wall here stands about 0.6 m outside the generic walls it encloses
// (never coplanar). The ropes of grouse_skyride_base end inside the peak station's open bay.
// Distant parts are seated with ctx.heightAt (0 in the viewer).
import { Builder, polyCollider, boxCollider, circleCollider, shade } from '../kit.js';

export const id = 'grouse_mountain_top';

const TIMBER = 0x6a4a31;
const TIMBER_DARK = 0x4b3424;
const STONE = 0x8a8680;
const ROOF_GREEN = 0x3f6b4c;
const GLASS = 0x2e4652;
const CONCRETE = 0xa5a29a;
const WHITE = 0xeef0f0;
const POD_GLASS = 0x5f8ea6;
const LAMP_POLE = 0x56595c;
const WARM = [1.0, 0.82, 0.55];
const FLOOD = [1.0, 0.96, 0.86];
const BEACON_RED = [1.0, 0.14, 0.08];

// Peak Chalet: Overture outline simplified and grown about 4 % so it encloses the generic building
const CHALET_RAW = [[-13.8, -28.2], [3.5, -25.5], [7.5, -21.5], [11, -20], [16, -18], [23, -8.5], [27, -4], [34.2, 8.5],
  [21.8, 19], [11.6, 26], [7.8, 20.5], [-0.3, 37], [-5.5, 34], [-11.8, 21.6], [-17.6, 13], [-25.6, 4.9], [-28, 4.5],
  [-30.3, -18.3], [-26.6, -20]];
const CHALET = grow(CHALET_RAW, 1.04);
const WALL_TOP = 8.5;
const EAVE = 9.2;
const RIDGE = 17;

// Skyride peak station (Overture tag 10 m), aligned with the ropes (bearing ~56 deg, arriving from the SW)
const STATION = { x: -6.8, z: -47.2, bearing: 0.9775, s0: -12, s1: 18, w: 22, h: 13 };
// The Eye of the Wind (part eye_of_the_wind) and the floodlit run below the chalet
const EYE = { x: 679.8, z: -914.7, hub: 65, blade: 37 };
const CUT = { from: [-20, 70], bearing: (205 * Math.PI) / 180, length: 620, lamps: 11 };

function grow(poly, k) {
  let cx = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p[0] / poly.length;
    cz += p[1] / poly.length;
  }
  return poly.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
}

/** highest terrain (relative to the model origin) along the segment a-b, sampled about every metre */
function hiAlong(ctx, a, b, map = (x, z) => [x, z]) {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
  let hi = -Infinity;
  for (let i = 0; i <= n; i++) {
    const [x, z] = map(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
    hi = Math.max(hi, ctx.heightAt(x, z));
  }
  return hi;
}

/** windowRing that follows the slope: each wall's glazing starts 0.3 m above the highest ground along it
 *  (rows shrink with the band; walls with less than minH of glazing left above the ground get none) */
function ringOnSlope(b, ctx, poly, y0, y1, color, o) {
  const ccw = signedArea(poly) < 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < o.minLen) continue;
    const lo = Math.max(y0, hiAlong(ctx, p, q) + 0.3);
    if (y1 - lo < o.minH) continue;
    const rows = Math.max(1, Math.round((o.rows * (y1 - lo)) / (y1 - y0)));
    const cols = Math.max(1, Math.round(len / o.bay));
    b.windowWall(ccw ? p : q, ccw ? q : p, lo, y1, color, { style: o.style, lit: o.lit, rows, cols, seed: (o.seed ?? 0) + i });
  }
}

function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function chalet(b, ctx, far) {
  let foot = -4;
  for (const [x, z] of CHALET) foot = Math.min(foot, ctx.heightAt(x, z) - 1.5);
  b.prism(CHALET, foot, 1.2, STONE, { top: false }); // stone plinth, down to the lowest corner of the slope
  // the downhill side exposes a lower floor: a ribbon of windows (buried by the slope uphill)
  if (!far && foot < -3) ringOnSlope(b, ctx, CHALET, -3.6, 0.4, STONE, { style: 'ribbon', bay: 3, rows: 1, lit: 0.6, minLen: 6, minH: 1.2, seed: 9 });
  b.prism(CHALET, 1.2, WALL_TOP, TIMBER, { top: false });
  // overhanging eaves band, then the steep green roof (hip, tapered towards the middle)
  b.prism(grow(CHALET, 1.06), WALL_TOP, EAVE, TIMBER_DARK, { bottom: true, top: false });
  b.prism(grow(CHALET, 1.06), EAVE, RIDGE, ROOF_GREEN, { taper: 0.32 });
  if (far) return;
  ringOnSlope(b, ctx, CHALET, 2.0, 7.4, TIMBER_DARK, { style: 'curtain', bay: 2.4, rows: 2, lit: 0.75, minLen: 6, minH: 1.5 });
  // big glass gable towards the city (south-west face) and two dormers
  b.save().translate(-12, 0, 18).rotateY(-0.78); // +z = south-west, out of the wall
  b.box(0, WALL_TOP - 0.5, 1.5, 14, 0.6, 5, TIMBER_DARK);
  b.translate(0, WALL_TOP, 0);
  b.extrudeXY([[-7, -0.2], [7, -0.2], [0, 6.5]], -1.5, 4.0, ROOF_GREEN, { caps: false }); // underside hidden in the beam
  b.extrudeXY([[-6.2, 0.1], [6.2, 0.1], [0, 5.7]], 3.9, 4.1, GLASS, { emissive: [0.55, 0.42, 0.25] });
  b.restore();
  for (const [x, z] of [[14, 2], [-20, -8]]) b.gable(x, EAVE + 1.4, z, 5, 3.2, 6, ROOF_GREEN, { axis: 'z', end: TIMBER_DARK });
  // chimney stacks of field stone
  b.box(-4, 10, -6, 2.2, RIDGE - 10 + 2.5, 2.2, STONE);
  b.box(12, 10, 8, 1.8, RIDGE - 10 + 0.8, 1.8, STONE);
  // covered walkway north to the Skyride station
  b.save().translate(6.8, 0, -31).rotateY(-0.18);
  b.box(0, -1, 0, 4.4, 4.8, 13, TIMBER);
  b.gable(0, 3.8, 0, 5.0, 1.6, 13.4, ROOF_GREEN, { axis: 'z', end: TIMBER_DARK });
  b.restore();
  for (const [x, z] of [[-22, 6], [-6, 30], [20, 16], [28, 2]]) b.light(x, Math.max(3.2, ctx.heightAt(x, z) + 1.4), z, WARM, 2.6);
}

function station(b, ctx, far) {
  const S = STATION;
  // seated on the terrain at the peak-station point: grouse_skyride_base ends its ropes 9 m above it
  const gy = ctx.heightAt(S.x, S.z);
  let foot = -4;
  for (const [dx, dz] of [[-15, -15], [15, -15], [15, 15], [-15, 15]]) foot = Math.min(foot, ctx.heightAt(S.x + dx, S.z + dz) - gy - 1.5);
  b.save().translate(S.x, gy, S.z).rotateY(-S.bearing);
  // local frame: -z = up the line (NE), station s along it sits at z = -s. The ropes arrive from the
  // SW (+z), so the open bay is on the downhill face s = S.s0.
  const len = S.s1 - S.s0;
  const zc = -(S.s0 + S.s1) / 2;
  b.box(0, foot, zc, S.w, S.h - foot, len, CONCRETE, { top: false });
  b.gable(0, S.h, zc, S.w + 0.8, 3.2, len + 0.8, ROOF_GREEN, { axis: 'z', end: CONCRETE });
  // the dark bay the cabins drive into, with a heavy portal beam
  const zf = -S.s0 + 0.08;
  b.box(0, 4.0, zf, S.w - 3.0, S.h - 5.5, 0.12, 0x1d1f22, { top: false, emissive: [0.22, 0.15, 0.08] });
  b.box(0, S.h - 1.6, zf + 0.07, S.w + 0.4, 1.6, 0.7, shade(CONCRETE, 0.8));
  if (!far) {
    // side glazing starts 0.3 m above the highest ground along each side (station frame -> model frame)
    const cs = Math.cos(-S.bearing);
    const sn = Math.sin(-S.bearing);
    const toModel = (x, z) => [S.x + x * cs + z * sn, S.z - x * sn + z * cs];
    const y1 = S.h - 2.2;
    for (const [a, c] of [[[S.w / 2, zc + len / 2 - 2], [S.w / 2, zc - len / 2 + 2]], [[-S.w / 2, zc - len / 2 + 2], [-S.w / 2, zc + len / 2 - 2]]]) {
      const y0 = Math.max(2.5, hiAlong(ctx, a, c, toModel) - gy + 0.3);
      if (y1 - y0 >= 1.5) b.windowWall(a, c, y0, y1, CONCRETE, { style: 'ribbon', cols: 6, rows: y1 - y0 > 5 ? 2 : 1, lit: 0.5 });
    }
    b.light(0, S.h - 2.5, zf + 1.2, WARM, 4);
  }
  b.restore();
}

/** floodlight poles marching down the run below the chalet */
function theCut(b, ctx, far) {
  const c = CUT;
  const dx = Math.sin(c.bearing);
  const dz = -Math.cos(c.bearing);
  for (let i = 0; i < c.lamps; i++) {
    const s = (c.length * i) / (c.lamps - 1);
    for (const side of [-1, 1]) {
      const x = c.from[0] + dx * s - dz * side * 22;
      const z = c.from[1] + dz * s + dx * side * 22;
      const g = ctx.heightAt(x, z);
      if (!far) {
        b.cylinder(x, g - 1, z, 0.22, 0.14, 15, LAMP_POLE, { n: 4 });
        b.box(x, g + 14, z, 1.6, 0.5, 0.5, LAMP_POLE, { rotY: c.bearing });
      }
      b.light(x, g + 14.6, z, FLOOD, far ? 16 : 7);
    }
  }
}

function eye(b, ctx, far) {
  const e = EYE;
  const g = ctx.heightAt(e.x, e.z);
  b.save().translate(e.x, g, e.z);
  b.cylinder(0, -2, 0, 7, 7, 2.6, CONCRETE, { n: 10 }); // foundation pad
  b.cylinder(0, 0, 0, 2.4, 1.3, e.hub - 2.4, WHITE, { n: far ? 6 : 10 });
  // nacelle with the glass viewing pod, facing the prevailing wind from the south-west
  b.rotateY(-(225 * Math.PI) / 180);
  b.box(0, e.hub - 2.6, 1.5, 3.6, 3.8, 11, WHITE, { bottom: true });
  b.box(0, e.hub - 2.4, 6.2, 3.9, 2.4, 3.4, POD_GLASS, { emissive: [0.5, 0.45, 0.35] });
  b.restore();
  // hub (nose cone pointing into the wind) and three blades, static: the turbine at rest.
  // After rotateX the local y axis runs back along the nacelle and the x/z plane is the rotor disc.
  b.save().translate(e.x, g + e.hub, e.z).rotateY(-(225 * Math.PI) / 180).translate(0, 0, -4.4).rotateX(Math.PI / 2);
  b.cylinder(0, -2.4, 0, 0.3, 1.7, 2.6, WHITE, { n: 8, top: false });
  for (let k = 0; k < 3; k++) {
    b.save().rotateY((k * 2 * Math.PI) / 3 + 0.35);
    b.prism([[1.2, -0.3], [e.blade * 0.25, -1.5], [e.blade, -0.3], [e.blade, 0.2], [1.2, 0.8]], -1.4, -0.95, WHITE, { bottom: true });
    b.restore();
  }
  b.restore();
  b.light(e.x, g + e.hub + 3.5, e.z, BEACON_RED, far ? 14 : 6, { kind: 'blink', period: 2.0 });
}

function construct(ctx, far) {
  const b = new Builder();
  chalet(b, ctx, far);
  station(b, ctx, far);
  b.bakeAO({ ground: 0, height: 6, base: 0.7 });
  b.ao = false;
  eye(b, ctx, far);
  theCut(b, ctx, far);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 800,
  far: (ctx) => construct(ctx, true),
};

/** the summit turbine and the run lights are seated on the terrain, which may arrive later */
export function signature(ctx) {
  return ctx.world ? String(Math.round(ctx.heightAt(EYE.x, EYE.z))) : 'viewer';
}

export function colliders(ctx) {
  const S = STATION;
  const c = Math.cos(S.bearing);
  const s = Math.sin(S.bearing);
  const mid = (S.s0 + S.s1) / 2;
  const out = polyCollider(CHALET, -4, WALL_TOP);
  const gs = ctx.heightAt(S.x, S.z);
  out.push(...boxCollider(S.x + s * mid, S.z - c * mid, S.w, S.s1 - S.s0, gs - 4, gs + S.h, -S.bearing));
  const g = ctx.heightAt(EYE.x, EYE.z);
  out.push(...circleCollider(EYE.x, EYE.z, 2.4, g - 2, g + 20));
  return out;
}

export const beacon = { x: 0, y: 26, z: 0 };
