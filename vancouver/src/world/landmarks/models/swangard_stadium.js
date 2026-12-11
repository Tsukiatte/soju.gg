// Swangard Stadium, Central Park (Burnaby): a 5,000-seat football and athletics ground. Covered main
// grandstand on the west side, open bleachers on the east, a red eight-lane track round a grass pitch,
// four floodlight masts and a scoreboard. About 1,300 triangles, far LOD about 300.
//
// Measured from work/landmark_ref/swangard_stadium.{png,json}: the grandstand is the Overture
// building at sheet (-52.6, 4.0), 24.7 x 97 m, LiDAR 12-13.4 m, its long axis at bearing 174 deg
// (the data yaw); the east bleachers sit inside the service loop at sheet x 76..101. The stadium
// frame used below is centred between them (sheet (19.3, -3.6)), -z towards bearing 174 deg (south),
// +x towards 264 deg (west). Track: 84.4 m straights, 36.5 m inner radius, 8 lanes of 1.22 m.
import { Builder, polyCollider } from '../kit.js';

export const id = 'swangard_stadium';

const RED = 0xa6493a;
const GRASS = 0x4f8a3c;
const GRASS_DARK = 0x447a33;
const LINE = 0xeeeeea;
const CONCRETE = 0xb3afa5;
const SEATS = 0x3f5f80;
const ROOF = 0xe6e9e8;
const FASCIA = 0x2f5c8a;
const STEEL = 0x8c9196;
const BOARD = 0x1d2226;
const FLOOD = [1.0, 0.97, 0.88];
const BOARD_GLOW = [0.5, 0.75, 1.0];

const BEARING = (174 * Math.PI) / 180;
const O = [19.3, -3.6]; // stadium centre in sheet coordinates
const RIGHT = [Math.sin(BEARING + Math.PI / 2), -Math.cos(BEARING + Math.PI / 2)];
const FWD = [Math.sin(BEARING), -Math.cos(BEARING)];
const STRAIGHT = 84.4;
const R_IN = 36.5;
const R_OUT = R_IN + 8 * 1.22;
// stand building = generic footprint x 59.8..84.8, z +-48.5 grown 0.5 m; seats in front of it
const STAND = { x0: 59.3, x1: 85.3, half: 49, blockTop: 15, seat0: 50, front: 0.9, back: 6.5, roofFrontX: 48.5, roofFront: 16.4 };
const BLEACH = { x0: -61, x1: -73, half: 40, top: 5.5 };
// the north-east mast stands 4 m further south than the others: the end of the service road is beside it
const MASTS = [[64, 56], [-64, 52], [64, -56], [-64, -56]];
const MAST_H = 32;

/** stadium frame (x right of bearing 174, z against it) -> sheet coordinates */
const W = (x, z) => [O[0] + RIGHT[0] * x - FWD[0] * z, O[1] + RIGHT[1] * x - FWD[1] * z];

function oval(r, n) {
  const pts = [];
  for (const end of [1, -1]) {
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      pts.push([end * r * Math.cos(a), end * (STRAIGHT / 2 + r * Math.sin(a))]);
    }
  }
  return pts;
}

/** ground under the stadium relative to the origin: [lowest anywhere, highest under the track] */
function ground(ctx) {
  let lo = 0;
  let hi = 0;
  for (let x = -80; x <= 85; x += 20) {
    for (let z = -100; z <= 90; z += 20) {
      const [sx, sz] = W(x, z);
      const h = ctx.heightAt(sx, sz);
      lo = Math.min(lo, h);
      if (Math.abs(x) <= R_OUT && Math.abs(z) <= STRAIGHT / 2 + R_OUT) hi = Math.max(hi, h);
    }
  }
  return [lo, hi];
}

function construct(ctx, far) {
  const b = new Builder();
  const [lo, hi] = ground(ctx);
  const foot = lo - 1;
  const top = hi + 0.15; // the field is a level plinth just above the highest ground point
  b.save().translate(O[0], 0, O[1]).yaw(BEARING);

  // track and pitch (the pitch sits 4 cm proud of the track: no shared faces)
  const n = far ? 6 : 10;
  b.prism(oval(R_OUT, n), foot, top, RED, { top: RED, holes: [oval(R_IN, n)] });
  b.prism(oval(R_IN, n), foot, top + 0.04, GRASS, {});
  if (!far) {
    // mown stripes and the pitch lines
    for (let i = -4; i < 5; i += 2) b.box(0, top + 0.04, i * 10.5 + 5.25, 64, 0.05, 10.5, GRASS_DARK, { shade: 1 });
    const L = (x, z, w, d) => b.box(x, top + 0.04, z, w, 0.09, d, LINE);
    L(0, -52.5, 68, 0.15); L(0, 52.5, 68, 0.15); L(0, 0, 68, 0.15); L(-34, 0, 0.15, 105); L(34, 0, 0.15, 105);
    // lane edges
    for (const r of [R_IN + 0.05, R_OUT - 0.05]) {
      const ring = oval(r, n);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const c = ring[(i + 1) % ring.length];
        b.beam([a[0], top + 0.04, a[1]], [c[0], top + 0.04, c[1]], 0.12, 0.08, LINE);
      }
    }
  }

  // main grandstand: the stand building (grown 0.5 m round the generic building still drawn on this
  // footprint, replace: false, whose walls stop 14 m up), a raked seating terrace in front of it facing
  // the pitch, and a cantilevered roof over the seats
  const s = STAND;
  b.box((s.x0 + s.x1) / 2, foot, 0, s.x1 - s.x0, s.blockTop - foot, 2 * s.half, CONCRETE, { top: ROOF });
  if (!far) {
    for (const [p0, p1] of [[[s.x1, s.half], [s.x1, -s.half]], [[s.x1, -s.half], [s.x0, -s.half]], [[s.x0, s.half], [s.x1, s.half]]]) {
      b.windowWall(p0, p1, 1, s.blockTop - 2, CONCRETE, { style: 'ribbon', rows: 3, lit: 0.45 });
    }
  }
  b.extrudeXY([[s.seat0, foot], [s.seat0, top + s.front], [s.x0 + 0.3, top + s.back], [s.x0 + 0.3, foot]], -s.half + 1, s.half - 1, CONCRETE);
  if (!far) {
    const rows = 8;
    for (let i = 0; i < rows; i++) {
      const x = s.seat0 + ((s.x0 - s.seat0) * (i + 0.5)) / rows;
      const y = top + s.front + ((s.back - s.front) * (i + 0.5)) / rows;
      b.box(x, y - 0.25, 0, 0.9, 0.55, 2 * s.half - 4, SEATS);
    }
  }
  b.extrudeXY([[s.roofFrontX, s.roofFront], [s.x1 + 0.6, s.blockTop], [s.x1 + 0.6, s.blockTop + 0.7], [s.roofFrontX, s.roofFront + 0.6]], -s.half - 0.6, s.half + 0.6, ROOF);
  b.box(s.roofFrontX - 0.2, s.roofFront - 0.6, 0, 0.5, 1.5, 2 * s.half + 1.2, FASCIA);
  if (!far) for (let i = 0; i < 5; i++) b.light(s.roofFrontX + 1.5, s.roofFront - 0.8, -s.half + 8 + ((2 * s.half - 16) * i) / 4, FLOOD, 3);

  // east bleachers: open steel-and-concrete terrace
  const e = BLEACH;
  b.extrudeXY([[e.x0 + 0.5, foot], [e.x0 + 0.5, top + 0.8], [e.x1, top + e.top], [e.x1 - 1.5, top + e.top], [e.x1 - 1.5, foot]], -e.half, e.half, CONCRETE);
  if (!far) {
    for (let i = 0; i < 6; i++) {
      const x = e.x0 + ((e.x1 - e.x0) * (i + 0.5)) / 6;
      b.box(x, top + 0.8 + ((e.top - 0.8) * (i + 0.5)) / 6 - 0.2, 0, 0.9, 0.5, 2 * e.half - 3, SEATS);
    }
  }

  // floodlight masts with lamp banks facing the pitch
  for (const [x, z] of MASTS) {
    b.cylinder(x, foot, z, 0.7, 0.4, MAST_H - foot + top, STEEL, { n: 6 });
    b.save().translate(x, top + MAST_H, z).rotateY(Math.atan2(x, z));
    b.box(0, 0, 0, 6, 3.2, 0.8, STEEL, { emissive: far ? undefined : FLOOD });
    b.restore();
    for (const k of [-1, 0, 1]) {
      const r = Math.hypot(x, z);
      const ux = -z / r;
      const uz = x / r;
      b.light(x + ux * k * 2 - (x / r) * 1, top + MAST_H + 1.6, z + uz * k * 2 - (z / r) * 1, FLOOD, far ? 14 : 7);
    }
  }

  // scoreboard behind the south end
  if (!far) {
    for (const sx of [-1, 1]) b.box(sx * 5, foot, -97, 0.6, top + 7 - foot, 0.6, STEEL);
    b.box(0, top + 6, -97, 13, 5.5, 0.8, BOARD, { emissive: BOARD_GLOW });
  }
  b.restore();
  b.bakeAO({ ground: top, height: 6, base: 0.75 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const [lo, hi] = ground(ctx);
  return Math.round(lo * 4) + ':' + Math.round(hi * 4);
}

const rect = (x0, x1, z0, z1) => [W(x0, z0), W(x1, z0), W(x1, z1), W(x0, z1)];

export function colliders(ctx) {
  const [lo, hi] = ground(ctx);
  const out = [...polyCollider(rect(STAND.seat0, STAND.x1, -STAND.half, STAND.half), lo - 1, STAND.blockTop)];
  out.push(...polyCollider(rect(BLEACH.x1 - 1.5, BLEACH.x0 + 0.5, -BLEACH.half, BLEACH.half), lo - 1, hi + 5));
  for (const [x, z] of MASTS) out.push(...polyCollider(rect(x - 0.7, x + 0.7, z - 0.7, z + 0.7), lo - 1, hi + 30));
  return out;
}

export const beacon = { x: O[0], y: 24, z: O[1] };
