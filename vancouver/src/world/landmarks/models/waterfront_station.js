// Waterfront Station (1914, the former CPR terminal), 601 W Cordova St: the long neoclassical
// red-brick station with the row of white giant-order columns along Cordova. About 1,700 triangles
// near, ~400 far.
// Footprints are the two generic buildings it replaces (cleared via the data "clear" circles): the
// station (118 x 20..44 m, LiDAR 23 m) and the lower concourse block on the track side (15 m).
// Frame: yaw 0.785 rad (the downtown grid); local +z points south-west to W Cordova St (the main
// facade at z = 15.4..18.9), -z north-east to the tracks and the harbour, +x south-east to Seymour St.
// The site falls towards the tracks, so the roof is set from the street level on Cordova.
import { Builder, polyCollider } from '../kit.js';

export const id = 'waterfront_station';
export const yaw = 0.785;

const BRICK = 0x9c4c35;
const STONE = 0xdcd1b9;
const STONE_DARK = 0xbdb099;
const ROOF_C = 0x6e655c;
const ANNEX_C = 0xa99f90;
const DOOR = 0x3a3027;
const WARM = [1.0, 0.8, 0.5];
const DOOR_GLOW = [0.62, 0.46, 0.27];

// station outline (generic part, local metres): Cordova face along +z, slanted back towards the tracks
const STATION = [[31.5, 15.4], [56.1, 15.2], [56.3, -5.8], [45.3, -5.8], [40.5, -22.7], [37.3, -22], [36.3, -25.8],
  [2.6, -20.3], [-41.3, -10.5], [-61.9, -5.3], [-61.5, 15.4], [-36.6, 15], [-36.4, 18.9], [-24, 18.7], [-24, 17.5],
  [19.6, 17.5], [19.7, 18.5], [31.6, 18.5]];
// lower concourse block on the track side (generic part next to it)
const ANNEX = [[-42.3, -14.7], [-41.3, -10.5], [2.6, -20.3], [1.6, -24.7], [-0.8, -24.2], [-4.9, -41.5], [-15.1, -39],
  [-13.6, -33], [-16.1, -32.5], [-19.4, -34.7], [-21.4, -43.5], [-42.1, -39.1], [-40.4, -30.2], [-29.5, -32.5],
  [-19.2, -26.5], [-46, -20.5], [-44.6, -14.1]];
const ROOF_ABOVE_STREET = 21; // parapet height above Cordova
const ANNEX_H = 15.2;
const COLS = { x0: -21.2, x1: 16.8, n: 10, z: 18.45, r: 0.72 }; // giant order between the two pavilions
const BASE_H = 5.2; // stone ground storey
const PAVILIONS = [[-36.4, -24, 18.8], [19.7, 31.6, 18.5]]; // x ranges and front face z of the projecting pavilions

const minH = (ctx, poly) => poly.reduce((m, p) => Math.min(m, ctx.heightAt(p[0], p[1])), 0);
const street = (ctx) => Math.max(ctx.heightAt(-2, 20), ctx.heightAt(-40, 18), ctx.heightAt(40, 18));
const centroid = (poly) => poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);

function levels(ctx) {
  const st = street(ctx);
  const ac = centroid(ANNEX);
  return {
    foot: minH(ctx, STATION) - 3,
    street: st,
    roof: st + ROOF_ABOVE_STREET,
    annexFoot: minH(ctx, ANNEX) - 3,
    annexTop: Math.min(ctx.heightAt(ac[0], ac[1]) + ANNEX_H, st + ROOF_ABOVE_STREET - 3),
  };
}

/**
 * The annex walls on the track side stand on ground that falls well below its ribbon windows: where the
 * ground in front of a wall lies more than 3.4 m under them, ribbon rows continue down the same wall to
 * 0.6 m over that ground (one row per 3.75 m, the same pitch, in the plane of the windows above).
 */
function annexLowWindows(b, ctx, L) {
  const ccw = ANNEX.reduce((a, p, i) => { const q = ANNEX[(i + 1) % ANNEX.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) < 0;
  const n = ANNEX.length;
  const top = L.annexTop - 9;
  for (let i = 0; i < n; i++) {
    const p = ANNEX[i];
    const q = ANNEX[(i + 1) % n];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 8) continue;
    const a = ccw ? p : q;
    const c = ccw ? q : p;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    let g = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const u = k / 8;
      for (const d of [0.3, 1.5]) g = Math.max(g, ctx.heightAt(a[0] + (c[0] - a[0]) * u + nx * d, a[1] + (c[1] - a[1]) * u + nz * d));
    }
    const rows = Math.floor((top - (g + 0.6)) / 3.75);
    if (rows < 1) continue;
    b.windowWall(a, c, top - rows * 3.75, top, ANNEX_C, { style: 'ribbon', cols: Math.max(1, Math.round(len / 3.5)), rows, lit: 0.4, seed: 31 + i });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const L = levels(ctx);
  const s0 = L.street;

  // brick body, stone cornice band stacked on top (no shared faces), flat roof
  b.prism(STATION, L.foot, L.roof - 1.6, BRICK, { top: false });
  b.prism(STATION, L.roof - 1.6, L.roof, STONE, { top: ROOF_C });
  b.prism(ANNEX, L.annexFoot, L.annexTop, ANNEX_C, { top: ROOF_C });
  // projecting cornice along the Cordova face (its ends stand proud of the end walls)
  b.box(-2.9, L.roof - 2.6, 16.0, 119.6, 0.9, 1.6, STONE, { bottom: STONE_DARK });
  // stone ground storey on the Cordova face: one slab per facade step, 0.3 m proud of the brick
  for (const [x0, x1, z] of [[-61.8, -36.6, 15.4], [-36.6, -24, 18.9], [-24, 19.6, 17.5], [19.6, 31.6, 18.5], [31.6, 56.3, 15.4]]) {
    b.box((x0 + x1) / 2, L.foot, z + 0.15, x1 - x0 + 0.3, s0 - L.foot + BASE_H, 0.6, STONE_DARK, { top: STONE });
  }
  // pavilions: stone corner quoins full height and a raised parapet block
  for (const [x0, x1, zw] of PAVILIONS) {
    // quoins wrap the pavilion corners, 6 cm proud of the side walls
    for (const x of [x0 + 0.84, x1 - 0.84]) b.box(x, s0 + BASE_H, zw + 0.25, 1.8, L.roof - s0 - BASE_H - 1.6, 0.8, STONE, { top: false });
    b.box((x0 + x1) / 2, L.roof, 17.4, x1 - x0, 2.2, 3.4, STONE, { top: STONE_DARK });
  }

  // the colonnade: white columns on the stone base, capitals and an entablature
  const n = COLS.n;
  const yc0 = s0 + BASE_H;
  const yc1 = L.roof - 4.0;
  for (let i = 0; i < n; i++) {
    const x = COLS.x0 + ((COLS.x1 - COLS.x0) * i) / (n - 1);
    b.box(x, yc0, COLS.z, 2.0, 0.8, 2.0, STONE);
    b.cylinder(x, yc0 + 0.8, COLS.z, COLS.r, COLS.r * 0.88, yc1 - yc0 - 1.6, 0xf2eee4, { n: detailed ? 8 : 4 });
    b.box(x, yc1 - 0.8, COLS.z, 2.0, 0.8, 2.0, STONE);
  }
  b.box((COLS.x0 + COLS.x1) / 2, yc1, 18.4, COLS.x1 - COLS.x0 + 2.4, 1.8, 2.2, STONE, { bottom: STONE_DARK });

  if (detailed) {
    // punched windows on every face above the stone base (behind the columns too)
    b.windowRing(STATION, s0 + BASE_H + 0.6, L.roof - 3.0, BRICK, { style: 'punched', bay: 3.0, rows: 4, lit: 0.35, minLen: 9, seed: 7 });
    b.windowRing(ANNEX, L.annexTop - 9, L.annexTop - 1.5, ANNEX_C, { style: 'ribbon', bay: 3.5, rows: 2, lit: 0.4, minLen: 8, seed: 11 });
    annexLowWindows(b, ctx, L);
    // main doors at the centre of the colonnade, lit
    b.box(-2.2, s0 - 0.5, 18.15, 8, 4.6, 0.3, DOOR, { emissive: DOOR_GLOW });
    for (const [x0, x1, zw] of PAVILIONS) b.box((x0 + x1) / 2, s0 - 0.5, zw + 0.62, 3.6, 4.0, 0.3, DOOR, { emissive: DOOR_GLOW });
  }
  b.bakeAO({ ground: s0, height: 7, base: 0.78 });

  if (detailed) {
    for (let i = 0; i < n; i += 3) b.light(COLS.x0 + ((COLS.x1 - COLS.x0) * i) / (n - 1), s0 + 0.6, 20.6, WARM, 3.5);
    b.light(-2.2, s0 + 3, 20, WARM, 7);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

/** rebuilt when the terrain arrives (street level and footings follow it) */
export function signature(ctx) {
  const L = levels(ctx);
  return [L.foot, L.street, L.annexFoot, L.annexTop].map((v) => Math.round(v * 2)).join(',');
}

export function colliders(ctx) {
  const L = levels(ctx);
  return [...polyCollider(STATION, L.foot, L.street + BASE_H), ...polyCollider(ANNEX, L.annexFoot, L.annexTop)];
}

export const beacon = { x: -2.2, y: 32, z: 10 };
