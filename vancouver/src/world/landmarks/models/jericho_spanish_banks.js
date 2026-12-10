// Jericho Beach / Spanish Banks: the chain of wide sandy beaches along NW Marine Drive. Area
// landmark: the built things that make it recognisable, placed on the real beach band: rows of
// driftwood logs laid parallel to the water, white moderne concession stands with teal trim,
// lifeguard towers, a timber beach sign and path lamps. No terrain is touched. About 2,400 triangles.
//
// World axes (+x east, +z south). The beach runs along bearing 115 deg (research orientation); the
// landmark point itself lies on the tidal flats ~150 m offshore (DTM -2.0 m on the reference sheet),
// so everything is placed by scanning the terrain across the shore: for each station along the
// axis the first dry ground (> 0.9 m above the sea) marks the high-water line and the logs go just
// inland of it. Without terrain (viewer) the band falls back to a straight line 120 m inland.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'jericho_spanish_banks';

const AX = [Math.sin((115 * Math.PI) / 180), -Math.cos((115 * Math.PI) / 180)]; // along the beach (ESE)
const IN = [-AX[1], AX[0]]; // inland (SSW), right of the axis
const HALF_LEN = 470;
const STEP = 19; // m between log groups
const DRY = 0.9; // m above the sea: start of dry sand
const MAX_BEACH = 5.5; // m above the sea: above this it is park or road, no logs
const FALLBACK_T = 120;
const LOG = 0x9b8a74;
const LOG_DARK = 0x7a6a56;
const STAND = 0xf1efe8;
const TRIM = 0x2f8a8c;
const TIMBER = 0x7b5a3a;
const SIGN = 0x2f5a3c;
const POST = 0x4a4f52;
const LAMP = [1.0, 0.88, 0.62];

const hash = (i) => {
  const v = Math.sin(i * 47.13 + 1.7) * 43758.5453;
  return v - Math.floor(v);
};
const P = (s, t) => [AX[0] * s + IN[0] * t, AX[1] * s + IN[1] * t];

/** high-water line: for each station s the offset t (inland) of the first dry ground, or null */
function shoreline(ctx) {
  const hasWorld = !!ctx.world;
  const elev = (x, z) => ctx.groundY + ctx.heightAt(x, z);
  const out = [];
  for (let s = -HALF_LEN; s <= HALF_LEN; s += STEP) {
    if (!hasWorld) {
      out.push({ s, t: FALLBACK_T, y: 0 });
      continue;
    }
    let found = null;
    for (let t = -120; t <= 320; t += 5) {
      const [x, z] = P(s, t);
      if (elev(x, z) > DRY) {
        found = t;
        break;
      }
    }
    out.push(found == null ? null : { s, t: found, y: 0 });
  }
  return out;
}

/** a spot `d` metres inland of the high-water line at station index i, if it is still beach */
function beachSpot(ctx, line, i, d) {
  const e = line[i];
  if (!e) return null;
  const [x, z] = P(e.s, e.t + d);
  const y = ctx.heightAt(x, z);
  if (ctx.world && ctx.groundY + y > MAX_BEACH) return null;
  return { x, z, y };
}

function layout(ctx) {
  const line = shoreline(ctx);
  const n = line.length;
  const pick = (f, d) => {
    // nearest station to fraction f of the beach that has a usable spot
    for (let k = 0; k < n; k++) {
      for (const sg of [1, -1]) {
        const i = Math.round(f * (n - 1)) + sg * k;
        if (i < 0 || i >= n) continue;
        const p = beachSpot(ctx, line, i, d);
        if (p) return p;
      }
    }
    return null;
  };
  return {
    line,
    stands: [pick(0.35, 34), pick(0.72, 34)].filter(Boolean),
    towers: [pick(0.45, 14), pick(0.6, 14), pick(0.85, 14)].filter(Boolean),
    sign: pick(0.5, 40),
  };
}

/** compass bearing that makes local -Z face the sea (bearing 25 deg) and +X run along the beach */
const yawAlong = Math.atan2(AX[0], -AX[1]) - Math.PI / 2;

function concession(b, p) {
  b.save().translate(p.x, p.y, p.z).yaw(yawAlong);
  b.box(0, -1, 0, 9, 4.2, 5, STAND, { top: false });
  b.box(0, 3.2, 0, 10.4, 0.35, 6.6, TRIM, { bottom: shade(STAND, 0.8), top: STAND });
  b.box(-4.1, 3.55, 0, 1.6, 0.9, 1.6, STAND); // stepped moderne corner tower
  b.windowWall([3.6, -2.56], [-3.6, -2.56], 0.9, 2.4, TRIM, { style: 'ribbon', cols: 4, rows: 1, lit: 0.9 });
  b.light(0, 2.9, -3.0, LAMP, 2.6);
  b.restore();
}

function tower(b, p) {
  b.save().translate(p.x, p.y, p.z).yaw(yawAlong);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([sx * 0.9, -0.3, sz * 0.9], [sx * 0.6, 2.4, sz * 0.6], 0.12, 0.12, STAND);
  b.box(0, 2.4, 0, 1.6, 0.15, 1.6, STAND);
  b.box(0, 2.55, 0, 1.2, 1.1, 1.2, 0xd8402e, { top: false });
  b.box(0, 3.65, 0, 1.8, 0.1, 1.8, STAND, { bottom: true });
  b.restore();
}

function sign(b, p) {
  b.save().translate(p.x, p.y, p.z).yaw(yawAlong);
  for (const sx of [-1.6, 1.6]) b.box(sx, -0.5, 0, 0.3, 2.9, 0.3, TIMBER);
  b.box(0, 1.1, 0, 3.8, 1.1, 0.18, SIGN, { bottom: true });
  b.box(0, 2.2, 0, 4.2, 0.18, 0.5, TIMBER, { bottom: true });
  b.restore();
}

export function build(ctx) {
  const b = new Builder();
  const L = layout(ctx);
  // driftwood: one to three logs per station in two loose rows parallel to the water
  L.line.forEach((e, i) => {
    if (!e) return;
    for (let r = 0; r < 3; r++) {
      if (hash(i * 3 + r) < 0.25) continue;
      const p = beachSpot(ctx, L.line, i, 7 + r * 4.5 + hash(i + r * 7) * 2);
      if (!p) continue;
      const len = 6 + hash(i * 5 + r) * 4;
      const a = (hash(i * 11 + r) - 0.5) * 0.25;
      const dx = Math.cos(a) * AX[0] - Math.sin(a) * AX[1];
      const dz = Math.sin(a) * AX[0] + Math.cos(a) * AX[1];
      const rad = 0.28 + hash(i + r) * 0.12;
      b.tube([p.x - (dx * len) / 2, p.y + rad * 0.7, p.z - (dz * len) / 2], [p.x + (dx * len) / 2, p.y + rad * 0.7, p.z + (dz * len) / 2], rad, (i + r) % 3 ? LOG : LOG_DARK, { n: 5, caps: true, r1: rad * 0.85 });
    }
  });
  for (const p of L.stands) concession(b, p);
  for (const p of L.towers) tower(b, p);
  if (L.sign) sign(b, L.sign);
  // path lamps along the back of the beach
  L.line.forEach((e, i) => {
    if (i % 4 !== 2) return;
    const p = beachSpot(ctx, L.line, i, 46);
    if (!p) return;
    b.cylinder(p.x, p.y - 0.3, p.z, 0.09, 0.07, 4.3, POST, { n: 4 });
    b.light(p.x, p.y + 4.2, p.z, LAMP, 2.4);
  });
  b.bakeAO({ ground: 0, height: 2, base: 0.8 });
  return b.toObject(id);
}

/** rebuilt when the terrain under the beach arrives (the layout scans it) */
export function signature(ctx) {
  if (!ctx.world) return 'viewer';
  let sig = '';
  for (const s of [-400, -150, 0, 150, 400]) {
    const [x, z] = P(s, 60);
    sig += Math.round(ctx.groundY + ctx.heightAt(x, z)) + ',';
  }
  return sig;
}

export function colliders(ctx) {
  const L = layout(ctx);
  const rot = -yawAlong;
  const out = [];
  for (const p of L.stands) out.push(...boxCollider(p.x, p.z, 9, 5, p.y - 1, p.y + 3.2, rot));
  for (const p of L.towers) out.push(...boxCollider(p.x, p.z, 1.9, 1.9, p.y - 0.3, p.y + 2.4, rot));
  return out;
}

export const beacon = { x: 30, y: 14, z: 140 };
