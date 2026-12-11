// Playland Wooden Roller Coaster (1958), PNE grounds, Hastings Park: a white timber lattice about
// 160 m long north-south with a 23 m lift hill, carrying a single closed circuit of humps, a red
// station shed at the south end and a three-car red train. About 3,500 triangles, far LOD about 770.
//
// The circuit follows the LiDAR ridges on work/landmark_ref/playland_coaster.png (world axes,
// +x east, +z south): east run x = +25 from z +79 to -64 (lift crest ~ z +5), the hook at the north
// end (z -75), the west hump x = -15 (z -13 .. +25) and the return to the station near (5, 55).
// LiDAR sees the open lattice only to 15 m; the lift crest uses the research height (23 m).
// Track heights are above the local terrain at each control point, so the structure follows the
// site and its bents always reach the ground.
import { Builder, boxCollider } from '../kit.js';

export const id = 'playland_coaster';

const TIMBER = 0xe9e5da;
const TIMBER_SHADE = 0xcfc9bb;
const TRACK = 0x6a5a48;
const STATION = 0xd9d2c0;
const STATION_ROOF = 0xa8443a;
const CAR = 0xc8302a;
const CAR_TRIM = 0xf2efe6;
const BULB = [1.0, 0.9, 0.62];

const HALF = 0.9; // half width of the track bed
const BENT_STEP = 4; // m between timber bents
const LEDGER_STEP = 5; // m between horizontal ledgers
const SAMPLE = 4; // m between track samples

/** control points [x, z, height of the track above the terrain] in running order (closed loop) */
const PATH = [
  [-2, 62, 2.2], [14, 62, 2.2], [24, 71, 3], [25, 58, 7], [25, 32, 15.5], [25, 10, 22.5], [25, -2, 16],
  [25, -16, 3], [25, -32, 12], [24, -52, 14.5], [19, -68, 11.5], [7, -77, 10.5], [-6, -75, 10], [-14, -64, 8.5],
  [-15, -48, 3.5], [-15, -34, 2.5], [-15, -17, 11], [-15, -4, 13], [-15, 11, 9.5], [-15, 25, 7.5], [-12, 41, 4], [-7, 55, 2.6],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return p1.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}

/** closed centreline [[x, y, z], ...] sampled every ~SAMPLE metres, y in the model frame */
function centreline(ctx) {
  const ctl = PATH.map(([x, z, h]) => [x, ctx.heightAt(x, z) + h, z]);
  const n = ctl.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctl[(i - 1 + n) % n];
    const p1 = ctl[i];
    const p2 = ctl[(i + 1) % n];
    const p3 = ctl[(i + 2) % n];
    const len = Math.hypot(p2[0] - p1[0], p2[2] - p1[2]);
    const steps = Math.max(2, Math.round(len / SAMPLE));
    for (let s = 0; s < steps; s++) pts.push(catmull(p0, p1, p2, p3, s / steps));
  }
  pts.push(pts[0]);
  return pts;
}

/** cumulative horizontal distance along the samples */
function stations(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
  return d;
}

function frameAt(pts, i) {
  const a = pts[Math.max(0, i - 1)];
  const c = pts[Math.min(pts.length - 1, i + 1)];
  const dx = c[0] - a[0];
  const dz = c[2] - a[2];
  const l = Math.hypot(dx, dz) || 1;
  return { tx: dx / l, tz: dz / l, rx: -dz / l, rz: dx / l };
}

function lattice(b, ctx, pts, far) {
  const dist = stations(pts);
  const step = far ? BENT_STEP * 3 : BENT_STEP;
  const bents = [];
  let next = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    if (dist[i] < next) continue;
    next = dist[i] + step;
    const p = pts[i];
    const f = frameAt(pts, i);
    const g = ctx.heightAt(p[0], p[2]);
    const h = p[1] - 0.35 - g;
    if (h < 1.2) {
      bents.push(null);
      continue;
    }
    const spread = HALF + 0.1 + h * 0.1;
    const side = (sg, y, off) => [p[0] + f.rx * sg * off, y, p[2] + f.rz * sg * off];
    const bent = { top: [], base: [] };
    for (const sg of [-1, 1]) {
      // each leg runs 0.6 m into the ground at its own foot (the site falls across the east run)
      const gl = ctx.heightAt(p[0] + f.rx * sg * spread, p[2] + f.rz * sg * spread);
      const top = side(sg, p[1] - 0.35, HALF + 0.1);
      const base = side(sg, Math.min(g, gl) - 0.6, spread);
      b.tube(base, top, far ? 0.3 : 0.2, TIMBER, { n: 3 });
      bent.top.push(top);
      bent.base.push(base);
    }
    if (!far) {
      for (let y = g + 1.5; y < p[1] - 1.2; y += LEDGER_STEP) {
        const k = (y - g) / h;
        const off = spread + (HALF + 0.1 - spread) * k;
        b.tube(side(-1, y, off), side(1, y, off), 0.13, TIMBER_SHADE, { n: 3 });
      }
    }
    bents.push(bent);
  }
  // X bracing in the side planes between neighbouring bents
  if (!far) {
    for (let i = 0; i + 1 < bents.length; i++) {
      const A = bents[i];
      const B = bents[i + 1];
      if (!A || !B) continue;
      for (const s of [0, 1]) {
        if ((i + s) % 2) b.tube(A.base[s], B.top[s], 0.12, TIMBER_SHADE, { n: 3 });
        else b.tube(A.top[s], B.base[s], 0.12, TIMBER_SHADE, { n: 3 });
        // longitudinal runner at half height
        const mid = (P) => [(P.top[s][0] + P.base[s][0]) / 2, (P.top[s][1] + P.base[s][1]) / 2, (P.top[s][2] + P.base[s][2]) / 2];
        b.tube(mid(A), mid(B), 0.11, TIMBER, { n: 3 });
      }
    }
  }
}

function track(b, pts, far) {
  // white side boards with the dark running surface on top
  b.strip(pts, -HALF, HALF, far ? -0.6 : -0.75, 0, TIMBER, { top: TRACK, faces: far ? 'tlr' : 'tblr' });
}

function station(b, ctx) {
  const g = ctx.heightAt(6, 58);
  const y = g + 2.2;
  b.box(6, g - 1, 58, 22, y - g + 1 - 0.4, 6, STATION, { top: false }); // platform under the train
  b.box(6, y + 3.4, 62, 24, 0.35, 12, STATION_ROOF, { bottom: true, top: false });
  b.gable(6, y + 3.75, 62, 24, 1.6, 12, STATION_ROOF, { end: STATION });
  for (const x of [-5, 6, 17]) for (const z of [57, 67]) b.box(x, g, z, 0.35, y + 3.4 - g, 0.35, STATION);
  b.box(6, y - 0.4, 55.4, 22, 3.8, 0.4, STATION); // back wall of the loading platform
  b.windowWall([17, 55.2], [-5, 55.2], y + 0.6, y + 2.6, STATION, { style: 'punched', cols: 7, rows: 1, lit: 0.8 });
  b.light(0, y + 3.1, 62, BULB, 2.4);
  b.light(12, y + 3.1, 62, BULB, 2.4);
}

function train(b, pts) {
  // three cars parked in the station at the start of the circuit
  for (let c = 0; c < 3; c++) {
    const i = 1 + c;
    const p = pts[i];
    const f = frameAt(pts, i);
    const yaw = Math.atan2(f.tx, -f.tz);
    b.save().translate(p[0], p[1] + 0.2, p[2]).yaw(yaw);
    b.box(0, 0, 0, 1.6, 0.75, 2.6, CAR, { bottom: true });
    b.box(0, 0.75, -1.05, 1.62, 0.35, 0.3, CAR_TRIM);
    b.box(0, 0.75, 0.2, 1.5, 0.12, 0.6, 0x2b2b2e);
    b.restore();
  }
}

export function build(ctx) {
  const b = new Builder();
  const pts = centreline(ctx);
  lattice(b, ctx, pts, false);
  track(b, pts, false);
  station(b, ctx);
  b.bakeAO({ ground: ctx.heightAt(0, 0), height: 8, base: 0.75 });
  b.ao = false;
  train(b, pts);
  // a string of bulbs along the track
  const dist = stations(pts);
  let next = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    if (dist[i] < next) continue;
    next = dist[i] + 12;
    const f = frameAt(pts, i);
    b.light(pts[i][0] + f.rx * (HALF + 0.3), pts[i][1] + 0.5, pts[i][2] + f.rz * (HALF + 0.3), BULB, 1.8);
  }
  return b.toObject(id);
}

export const lod = {
  distance: 900,
  far(ctx) {
    const b = new Builder();
    const pts = centreline(ctx);
    lattice(b, ctx, pts, true);
    track(b, pts, true);
    return b.toObject(id + ':far');
  },
};

/** solid runs of the lattice and the station (cars cannot drive through the timber) */
export const colliders = [
  ...boxCollider(25, 2, 7, 150, -1, 20),
  ...boxCollider(-15, -18, 7, 90, -1, 12),
  ...boxCollider(5, -74, 30, 10, -1, 12),
  ...boxCollider(6, 60, 26, 14, -1, 6),
];
export const beacon = { x: 25, y: 34, z: 10 };
