// Simon Fraser University, Terry Fox Field: the stadium field west of the campus core (the turf, the lines
// and the running track are in the basemap). Model: the covered grandstand on the north side (replaces its
// generic LiDAR box major 14_12:0:13, 4.6 m: stepped concrete seating, a shed roof on steel posts, the name
// on the roof fascia facing the field) and single-post goalposts behind both end lines.
// Frame: b.yaw(13.3 deg) like the rest of the campus: local +x along the field (bearing 103.3), -z towards the
// grandstand. Origin = centre of the OSM football pitch (way 32520804, 110 x 48.8 m). Grandstand corners from
// the OSM grandstand outline (way 980707209). Seat rows, roof heights and the goalposts are standard sizes,
// not measured.
import { Builder, boxCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'sfu_terry_fox_field';

const DEG = Math.PI / 180;
const AXIS = 13.3;
const CONCRETE = 0xb0aca3;
const SEAT = 0x9b2230; // red seats
const TREAD = 0xa4a097;
const SEAT_2 = 0x8a1e2b;
const STEEL = 0x6c7276;
const ROOF = 0xc9cbc8;
const ROOF_UNDER = 0xaeb0ad;
const FASCIA = 0x7d1a24;
const WHITE = 0xf2f2ee;
const GOAL = 0xe8d33a; // goalposts
const LAMP = [1.0, 0.92, 0.78];

const GS = { x0: -19.2, x1: 22.3, zf: -49.9, zb: -66.6 }; // grandstand: front (field side) and back lines
const ROWS = 10;
const ROW_D = 1.35;
const FRONT_H = 0.9; // first row tread over the ground at the front
const ROW_H = 0.38;
const ROOF_BACK = 7.4;
const ROOF_FRONT = 6.4;
const GOAL_X = 55.4; // end lines at +-54.85 m; posts stand 0.55 m behind them

function M(x, z) {
  const c = Math.cos(AXIS * DEG);
  const s = Math.sin(AXIS * DEG);
  return [x * c - z * s, x * s + z * c];
}

function groundMin(ctx, pts) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, z] of pts) {
    const [wx, wz] = M(x, z);
    const g = ctx.heightAt(wx, wz);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return [lo, hi];
}

function grandstand(b, ctx, far) {
  const { x0, x1, zf, zb } = GS;
  const pts = [];
  for (let k = 0; k <= 6; k++) for (const z of [zf, (zf + zb) / 2, zb]) pts.push([x0 + ((x1 - x0) * k) / 6, z]);
  const [lo] = groundMin(ctx, pts);
  // seating level reference: the highest ground along the front (field side) line; the east end of the stand
  // is cut into the rising slope there, so the hillside covers the lower back corner
  const front = [];
  for (let k = 0; k <= 8; k++) front.push([x0 + ((x1 - x0) * k) / 8, zf]);
  const base = groundMin(ctx, front)[1];
  const foot = lo - 1;
  const len = x1 - x0;
  const xc = (x0 + x1) / 2;
  const depthSeats = ROWS * ROW_D;
  const yTopRow = base + FRONT_H + (ROWS - 1) * ROW_H;
  if (far) {
    b.box(xc, foot, (zf + zb) / 2, len, yTopRow + 0.4 - foot, zf - zb, CONCRETE, { top: SEAT });
    b.box(xc, base + ROOF_FRONT, (zf + zb) / 2, len + 1, 0.5, zf - zb + 1.2, ROOF);
    return;
  }
  // seating: one block per row, each 5 cm into the row behind it, alternate rows 0.12 m shorter (no shared planes)
  for (let r = 0; r < ROWS; r++) {
    const za = zf - r * ROW_D + (r > 0 ? 0.05 : 0);
    const zbk = zf - (r + 1) * ROW_D;
    const y = base + FRONT_H + r * ROW_H;
    const w = len - (r % 2 ? 0.12 : 0);
    b.box(xc, foot, (za + zbk) / 2, w, y - foot, za - zbk, CONCRETE, { top: TREAD, bottom: true }); // closed underneath (seat rows sit on a solid block)
    // a row of seats: 0.45 m block standing 5 cm into the tread, 0.2 m back from its edge
    b.box(xc, y - 0.05, za - 0.2 - 0.25, len - 0.8, 0.5, 0.5, r % 2 ? SEAT : SEAT_2);
  }
  // end screens: solid concrete walls closing both ends of the seating, faces clear of the row ends
  for (const ex of [x0 + 0.05, x1 - 0.05]) {
    const zA = zf + 0.25;
    const zB = zf - depthSeats - 0.2;
    b.box(ex, foot, (zA + zB) / 2, 0.4, base + ROOF_FRONT - 0.1 - foot, zA - zB, CONCRETE);
  }
  // back wall behind the top row up to the roof
  const zw = zf - depthSeats - 0.25; // overlaps the top row by 0.25 m
  b.box(xc, foot, zw, len + 0.4, base + ROOF_BACK + 0.05 - foot, 0.6, CONCRETE, { top: false });
  // shed roof: back on the wall, front on slender steel posts
  const zr0 = zw - 0.6;
  const zr1 = zf + 1.2;
  const yb = base + ROOF_BACK;
  const yf = base + ROOF_FRONT;
  const t = 0.35;
  const hl = len / 2 + 0.8;
  b.quad([xc - hl, yb + t, zr0], [xc + hl, yb + t, zr0], [xc + hl, yf + t, zr1], [xc - hl, yf + t, zr1], ROOF, { out: [0, 1, 0.1] });
  b.quad([xc - hl, yb, zr0], [xc + hl, yb, zr0], [xc + hl, yf, zr1], [xc - hl, yf, zr1], ROOF_UNDER, { out: [0, -1, -0.1] });
  // fascia along the front edge (the name on it) and the back / side edges
  // (a box 5 cm proud of the roof edge, 5 cm over the roof top there: no shared planes)
  b.box(xc, yf - 0.9, zr1 - 0.1, 2 * hl + 0.1, 0.9 + t + 0.05, 0.3, FASCIA, { bottom: true });
  b.quad([xc - hl, yb, zr0], [xc + hl, yb, zr0], [xc + hl, yb + t, zr0], [xc - hl, yb + t, zr0], ROOF, { out: [0, 0, -1] });
  for (const sx of [-1, 1]) {
    b.quad([xc + sx * hl, yb, zr0], [xc + sx * hl, yf, zr1], [xc + sx * hl, yf + t, zr1], [xc + sx * hl, yb + t, zr0], ROOF, { out: [sx, 0, 0] });
  }
  // front posts in front of the first row
  for (let k = 0; k <= 4; k++) {
    const x = x0 + 1.5 + ((len - 3) * k) / 4;
    b.box(x, foot, zf + 0.1, 0.28, yf + 0.1 - foot, 0.28, STEEL, { top: false }); // 4 cm into the first row
  }
  // the name on the fascia, lit at night
  b.ao = false;
  addText(b, 'TERRY FOX FIELD', { x: xc, y: yf - 0.35, z: zr1 + 0.05, facing: 180, height: 0.55, color: WHITE, glow: [0.8, 0.8, 0.75], maxWidth: len - 4 });
  b.ao = true;
  // floodlight glow under the roof
  for (let k = 0; k < 4; k++) b.light(x0 + 5 + ((len - 10) * k) / 3, yf - 0.6, zf - 0.5, LAMP, 3);
}


/** single-post ("slingshot") goalpost behind the end line at local x = gx, facing the field */
function goalpost(b, ctx, gx) {
  const sx = Math.sign(gx);
  const [wx, wz] = M(gx + sx * 1.8, 0);
  const g = ctx.heightAt(wx, wz);
  const px = gx + sx * 1.8; // base post 1.8 m behind the crossbar line
  b.cylinder(px, g - 0.5, 0, 0.2, 0.18, 3.55, GOAL, { n: 6 });
  b.beam([px, g + 3.0, 0], [gx, g + 3.05, 0], 0.22, 0.22, GOAL); // gooseneck
  b.beam([gx, g + 3.05, -2.92], [gx, g + 3.05, 2.92], 0.16, 0.18, GOAL); // crossbar 5.64 m between the uprights
  for (const z of [-2.82, 2.82]) b.cylinder(gx, g + 2.98, z, 0.07, 0.06, 9.2, GOAL, { n: 5 });
  // padding on the base post
  b.cylinder(px, g - 0.1, 0, 0.32, 0.32, 2.0, SEAT_2, { n: 6 });
}

function construct(ctx, far) {
  const b = new Builder();
  b.save().yaw(AXIS * DEG);
  grandstand(b, ctx, far);
  if (!far) for (const gx of [-GOAL_X, GOAL_X]) goalpost(b, ctx, gx);
  b.restore();
  b.bakeAO({ ground: 0, height: 5, base: 0.72 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 600, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const { x0, x1, zf, zb } = GS;
  const [cx, cz] = M((x0 + x1) / 2, (zf + zb) / 2);
  const g = ctx.heightAt(cx, cz);
  const out = [...boxCollider(cx, cz, x1 - x0, zf - zb, g - 1, g + 4, -AXIS * DEG)];
  for (const gx of [-GOAL_X, GOAL_X]) {
    const [x, z] = M(gx + Math.sign(gx) * 1.8, 0);
    const gp = ctx.heightAt(x, z);
    out.push(...boxCollider(x, z, 0.7, 0.7, gp - 1, gp + 2, -AXIS * DEG));
  }
  return out;
}

export const beacon = { x: 0, y: 12, z: -20 };
