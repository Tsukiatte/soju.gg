// Nat Bailey Stadium (1951), beside Queen Elizabeth Park: the covered grandstand that wraps behind
// home plate along the north and east sides of the field, flat roof on steel posts, dark green
// seats, the infield diamond, the outfield fence, a centre-field scoreboard and six light towers.
// About 1,150 triangles, far LOD about 410 (grandstand only).
//
// World axes (+x east, +z south), measured from work/landmark_ref/nat_bailey_stadium.{png,json}:
// the grandstand footprint (Overture, LiDAR p90 11.8 m) curves from (-78, -22) east along z = -40..-55
// and turns south down x = +38..40 to z = 0; the field lies inside the curve to the south-west.
// The landmark is `replace: false`, so the generic extrusion of that footprint still stands: the
// stand's concourse block encloses it (0.4 m outside, roof above its 11.8 m top) and the seating
// rake is built in front of it, facing the diamond.
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'nat_bailey_stadium';

const CONCRETE = 0xd6d0c2;
const SEAT = 0x2f5a3c;
const SEAT_RISER = 0x8d8a80;
const ROOF = 0x7d8388;
const FASCIA = 0x2c4a36;
const STEEL = 0x34473c;
const FENCE = 0x24452f;
const DIRT = 0xa8794e;
const GRASS = 0x4f8a3c;
const CHALK = 0xf0efe8;
const BOARD = 0x1d2a22;
const LAMP = [1.0, 0.97, 0.88];

const FOOT = -3;
/** inner (field-side) edge of the grandstand footprint, west end to south end; +t = towards the field */
const EDGE = [[-78.4, -22.1], [-31.5, -37.1], [-22, -40.2], [-4.8, -45.9], [17.8, -54.4], [24, -54.5], [29, -53],
  [33, -49.5], [36, -43.3], [38.3, -19.9], [40.1, -0.5]];
const BACK = -27.4; // t of the back wall (covers the whole footprint)
const TIERS = 7;
const TREAD = 2.0;
const RISE = 1.35;
const RAKE_FRONT = TIERS * TREAD; // t of the front row
const BLOCK_TOP = 12.4; // above the generic block's 11.8 m
const ROOF_Y = 14.2;
const ROOF_FRONT = RAKE_FRONT - 2;

const HOME = [20, -35];
const LINE_3B = [-0.98, 0.199]; // foul lines (unit), 90 deg apart, bisecting the curve of the stand
const LINE_1B = [0.199, 0.98];
const CF = [-0.552, 0.834];
const BASE = 27.43;
const FENCE_PULL = 5;

const pts3 = (y) => EDGE.map(([x, z]) => [x, y, z]);
const H = (u, s) => [HOME[0] + u[0] * s, HOME[1] + u[1] * s];

/** offset polyline: the edge moved t metres to the right of travel (same rule as Builder.strip) */
function offset(t) {
  return EDGE.map((p, i) => {
    const a = EDGE[Math.max(0, i - 1)];
    const c = EDGE[Math.min(EDGE.length - 1, i + 1)];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [p[0] - (dz / l) * t, p[1] + (dx / l) * t];
  });
}

function fenceArc(n) {
  const a0 = Math.atan2(LINE_3B[1], LINE_3B[0]);
  let a1 = Math.atan2(LINE_1B[1], LINE_1B[0]);
  if (a1 > a0) a1 -= Math.PI * 2;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const mid = Math.sin((i / n) * Math.PI);
    // 335 ft down the lines, 395 ft to centre field; the left-field corner is pulled in 5 m so the fence stands
    // off the road that runs past the third-base pole (>= 4.8 m from its centreline)
    const r = 102 + 18 * mid - FENCE_PULL * Math.max(0, 1 - i / n / 0.3);
    out.push([HOME[0] + Math.cos(a) * r, HOME[1] + Math.sin(a) * r]);
  }
  return out;
}

function grandstand(b, detailed) {
  const P = pts3(0);
  // concourse block that encloses the generic building, press-box glazing towards the field
  b.strip(P, BACK - 0.4, 0.4, FOOT, BLOCK_TOP, CONCRETE, { faces: 'tlr', caps: true, top: ROOF });
  // seating rake in front of it (the top tier starts at the block's face: no overlapping end caps)
  for (let k = 0; k < TIERS; k++) {
    const t1 = RAKE_FRONT - k * TREAD;
    b.strip(P, Math.max(0.4, t1 - TREAD - 0.3), t1, FOOT, 1.0 + (k + 1) * RISE, SEAT_RISER, { faces: detailed ? 'tr' : 't', caps: detailed, top: SEAT });
  }
  // roof on posts, with a deep green fascia
  b.strip(P, BACK - 0.8, ROOF_FRONT, ROOF_Y, ROOF_Y + 0.5, shade(ROOF, 1.1), { faces: 'tb', top: ROOF });
  b.strip(P, ROOF_FRONT - 0.3, ROOF_FRONT, ROOF_Y - 0.9, ROOF_Y + 0.7, FASCIA, { faces: 'tblr', caps: true });
  b.strip(P, BACK - 1.0, BACK - 0.7, ROOF_Y - 0.9, ROOF_Y + 0.7, FASCIA, { faces: 'tblr', caps: true });
  if (!detailed) return;
  const front = offset(ROOF_FRONT - 1.2);
  const back = offset(BACK - 0.4);
  front.forEach((p, i) => {
    if (i === 0 || i === front.length - 1 || i % 2 === 1) b.box(p[0], 0, p[1], 0.45, ROOF_Y - 0.9, 0.45, STEEL, { top: false });
  });
  // press box / concourse windows on the field face above the top row, punched windows at the back
  const fr = offset(0.46);
  for (let i = 0; i < fr.length - 1; i++) {
    b.windowWall(fr[i], fr[i + 1], 1.0 + TIERS * RISE + 0.4, BLOCK_TOP - 0.5, CONCRETE, { style: 'ribbon', rows: 1, lit: 0.8, seed: i });
    const bk = offset(BACK - 0.46);
    b.windowWall(bk[i + 1], bk[i], 1.2, 4.2, CONCRETE, { style: 'punched', rows: 1, lit: 0.5, seed: 20 + i });
  }
  // lamps under the roof edge
  for (let i = 1; i < front.length - 1; i++) b.light(front[i][0], ROOF_Y - 1.3, front[i][1], LAMP, 2.6);
  return back;
}

function diamond(b, y) {
  const home = HOME;
  const fwd = CF;
  // dirt fan: from home plate, 90 degrees, radius 29 m (infield skin)
  const fan = [home];
  for (let i = 0; i <= 10; i++) {
    const a = Math.atan2(LINE_3B[1], LINE_3B[0]) - (i / 10) * (Math.PI / 2);
    fan.push([home[0] + Math.cos(a) * 29, home[1] + Math.sin(a) * 29]);
  }
  b.prism(fan, y - 0.3, y + 0.08, DIRT);
  // infield grass: the base square shrunk about its centre
  const second = [home[0] + (LINE_3B[0] + LINE_1B[0]) * BASE, home[1] + (LINE_3B[1] + LINE_1B[1]) * BASE];
  const corners = [home, H(LINE_1B, BASE), second, H(LINE_3B, BASE)];
  const cx = (home[0] + second[0]) / 2;
  const cz = (home[1] + second[1]) / 2;
  b.prism(corners.map(([x, z]) => [cx + (x - cx) * 0.78, cz + (z - cz) * 0.78]), y - 0.3, y + 0.14, GRASS);
  // pitcher's mound, home plate circle, bases
  const mound = [home[0] + fwd[0] * 18.4, home[1] + fwd[1] * 18.4];
  b.cylinder(mound[0], y + 0.14, mound[1], 2.7, 1.2, 0.3, DIRT, { n: 10 });
  b.cylinder(home[0], y - 0.3, home[1], 4.0, 4.0, 0.45, DIRT, { n: 12 }); // same top, its rim runs down into the fan
  for (const p of corners) {
    b.box(p[0], y + 0.15, p[1], 0.45, 0.1, 0.45, CHALK);
  }
  // foul lines to the poles
  for (const u of [LINE_3B, LINE_1B]) {
    const e = H(u, u === LINE_3B ? 101 - FENCE_PULL : 101);
    b.strip([[home[0], y, home[1]], [e[0], y, e[1]]], -0.06, 0.06, 0.16, 0.2, CHALK, { faces: 't' });
  }
}

/** outfield light towers: fraction of the 90 deg arc from the third-base line, 128 m from home plate; the left-field
 * one stands at 112 m, between the fence and the road that runs behind it */
const TOWER_F = [0.12, 0.38, 0.62, 0.88];
function towerPos(f) {
  const a = Math.atan2(LINE_3B[1], LINE_3B[0]) - f * (Math.PI / 2);
  const r = f < 0.2 ? 112 : 128;
  return [HOME[0] + Math.cos(a) * r, HOME[1] + Math.sin(a) * r];
}

/** compass bearing from (x, z) to home plate: with b.yaw() the local -Z face looks at the diamond */
const toHome = (x, z) => Math.atan2(HOME[0] - x, -(HOME[1] - z));

function lightTower(b, x, z, h) {
  b.cylinder(x, FOOT, z, 0.55, 0.35, h - FOOT, STEEL, { n: 6 });
  b.save().translate(x, h, z).yaw(toHome(x, z));
  b.box(0, 0, 0, 7, 3.2, 0.6, STEEL);
  for (let i = 0; i < 4; i++) b.light(-2.6 + i * 1.75, 1.6, -0.5, LAMP, 4.5);
  b.restore();
}

export function build(ctx) {
  const b = new Builder();
  grandstand(b, true);
  const y = ctx.heightAt(HOME[0] + CF[0] * 15, HOME[1] + CF[1] * 15);
  // outfield fence (dark green padding) and the yellow foul poles
  const arc = fenceArc(18).map(([x, z]) => [x, ctx.heightAt(x, z), z]);
  b.strip(arc, -0.25, 0.25, -0.6, 3.0, FENCE, { faces: 'tlr', caps: true });
  for (const p of [arc[0], arc[arc.length - 1]]) b.cylinder(p[0], p[1], p[2], 0.2, 0.15, 16, 0xe5c83a, { n: 4 });
  // centre-field scoreboard facing home plate
  const sb = H(CF, 132);
  b.save().translate(sb[0], ctx.heightAt(sb[0], sb[1]), sb[1]).yaw(toHome(sb[0], sb[1]));
  b.box(-6, FOOT, 0, 0.5, 9 - FOOT, 0.5, STEEL);
  b.box(6, FOOT, 0, 0.5, 9 - FOOT, 0.5, STEEL);
  b.box(0, 3.5, 0, 16, 7, 1.0, BOARD);
  b.box(0, 10.5, 0, 16.4, 0.6, 1.2, FENCE);
  b.windowWall([7.4, -0.56], [-7.4, -0.56], 4.0, 9.8, BOARD, { style: 'punched', cols: 12, rows: 4, lit: 0.9, night: [1.0, 0.85, 0.4] });
  b.restore();
  // light towers: two behind the stand, four around the outfield
  const back = offset(BACK - 6);
  lightTower(b, back[2][0], back[2][1], 30);
  lightTower(b, back[8][0], back[8][1], 30);
  for (const f of TOWER_F) {
    const p = towerPos(f);
    lightTower(b, p[0], p[1], 28);
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.72 });
  b.ao = false;
  diamond(b, y);
  return b.toObject(id);
}

export const lod = {
  distance: 900,
  far(ctx) {
    const b = new Builder();
    grandstand(b, false);
    // outfield fence and the light towers' lamps, so the park still reads (and glows) from afar
    const arc = fenceArc(9).map(([x, z]) => [x, ctx.heightAt(x, z), z]);
    b.strip(arc, -0.3, 0.3, -0.6, 3.0, FENCE, { faces: 'tlr' });
    for (const f of TOWER_F) {
      const p = towerPos(f);
      b.box(p[0], FOOT, p[1], 0.8, 29.6 - FOOT, 0.8, STEEL, { top: false });
      b.light(p[0], 29.6, p[1], LAMP, 9);
    }
    b.bakeAO({ ground: 0, height: 6, base: 0.72 });
    return b.toObject(id + ':far');
  },
};

export function colliders(ctx) {
  const back = offset(BACK - 0.4);
  const front = offset(RAKE_FRONT);
  const out = polyCollider([...back, ...front.reverse()], FOOT, BLOCK_TOP);
  const arc = fenceArc(18);
  for (let i = 0; i < arc.length - 1; i++) {
    out.push({ x1: arc[i][0], z1: arc[i][1], x2: arc[i + 1][0], z2: arc[i + 1][1], y0: ctx.heightAt(arc[i][0], arc[i][1]) - 0.6, y1: ctx.heightAt(arc[i][0], arc[i][1]) + 3 });
  }
  return out;
}
export const beacon = { x: 30, y: 26, z: -40 };
