// Rocky Point Park, Port Moody: the timber pier that runs out over the mudflats at the head of Burrard
// Inlet, with its loop walk, plank deck on piles, railings, lamp standards and the viewing platform
// at the end. Only the built things; the park lawns, the boathouse and the Brewers Row buildings are
// generic. About 1,500 triangles, far LOD about 100.
//
// Routed on the OSM pier footways in work/landmark_ref/rocky_point_park.json (local metres, +x east,
// +z south): the main pier from the shore at (-48, -79) out to the end at (-83, -182), and the east
// loop (-37, -93) .. (-69, -146) that rejoins it. The deck stands at a fixed level above sea level;
// a stretch is only built where the ground under it is below the deck (so it dies into the shore).
import { Builder } from '../kit.js';

export const id = 'rocky_point_park';

const DECK = 0x8e7556;
const PILE = 0x4e4032;
const RAIL = 0x5a5f5c;
const LAMP = [1.0, 0.9, 0.7];

const DECK_ABOVE_SEA = 4.2;
const MAIN = [[-48, -79], [-58, -90], [-68, -100], [-77, -109], [-79, -120], [-79, -132], [-80, -144], [-81, -155], [-81, -168], [-83, -182]];
const LOOP = [[-37, -93], [-32, -103], [-32, -108], [-35, -117], [-46, -127], [-58, -137], [-69, -146], [-81, -155]];
const MAIN_W = 4.5;
const LOOP_W = 3.2;
const END = { x: -83, z: -182, w: 16, d: 10 };

function deckY(ctx) {
  return -ctx.groundY + DECK_ABOVE_SEA;
}

/** split a polyline into runs over low ground, resampled every ~6 m */
function runs(ctx, line, y) {
  const pts = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 6));
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  pts.push(line[line.length - 1]);
  const out = [];
  let cur = [];
  for (const p of pts) {
    if (ctx.heightAt(p[0], p[1]) < y - 0.4) cur.push(p);
    else {
      if (cur.length) cur.push(p);
      if (cur.length >= 2) out.push(cur);
      cur = [p];
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

function walk(b, ctx, line, w, y, far) {
  for (const run of runs(ctx, line, y)) {
    const p3 = run.map(([x, z]) => [x, y, z]);
    b.strip(p3, -w / 2, w / 2, -0.35, 0, DECK, { caps: true });
    if (far) continue;
    for (let i = 0; i < run.length; i++) {
      const [x, z] = run[i];
      const g = ctx.heightAt(x, z);
      if (g > y - 0.8) continue;
      const a = run[Math.max(0, i - 1)];
      const c = run[Math.min(run.length - 1, i + 1)];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      for (const s of [-1, 1]) {
        const px = x + (-dz / l) * s * (w / 2 - 0.3);
        const pz = z + (dx / l) * s * (w / 2 - 0.3);
        b.box(px, g - 1.5, pz, 0.35, y - 0.35 - (g - 1.5), 0.35, PILE, { top: false });
      }
    }
    for (const s of [-1, 1]) {
      const rail = p3.map(([x, yy, z], i) => {
        const a = run[Math.max(0, i - 1)];
        const c = run[Math.min(run.length - 1, i + 1)];
        const dx = c[0] - a[0];
        const dz = c[1] - a[1];
        const l = Math.hypot(dx, dz) || 1;
        return [x + (-dz / l) * s * (w / 2 - 0.1), yy, z + (dx / l) * s * (w / 2 - 0.1)];
      });
      b.railing(rail, 1.1, RAIL, { post: 3, size: 0.08 });
    }
    for (let i = 2; i < run.length; i += 4) {
      const [x, z] = run[i];
      b.cylinder(x, y, z, 0.11, 0.09, 4.0, RAIL, { n: 5 });
      b.box(x, y + 4.0, z, 0.45, 0.45, 0.45, 0xfff1d0, { emissive: LAMP });
      b.light(x, y + 4.25, z, LAMP, 3.5);
    }
  }
}

function construct(ctx, far) {
  const b = new Builder();
  b.ao = false;
  const y = deckY(ctx);
  walk(b, ctx, MAIN, MAIN_W, y, far);
  walk(b, ctx, LOOP, LOOP_W, y, far);
  // viewing platform at the end of the pier, square to the last leg
  const yaw = Math.atan2(END.x - (-81), -(END.z - (-168)));
  b.save().translate(END.x, 0, END.z).yaw(yaw);
  b.box(0, y - 0.35, -END.d / 2 + 1, END.w, 0.35, END.d, DECK);
  if (!far) {
    for (const [px, pz] of [[-END.w / 2 + 0.5, 0.5], [END.w / 2 - 0.5, 0.5], [-END.w / 2 + 0.5, -END.d + 1.5], [END.w / 2 - 0.5, -END.d + 1.5], [0, -END.d + 1.5]]) {
      b.box(px, y - 7, pz, 0.4, 6.65, 0.4, PILE, { top: false });
    }
    b.railing([[-END.w / 2 + 0.1, y, -1], [-END.w / 2 + 0.1, y, -END.d + 1.1], [END.w / 2 - 0.1, y, -END.d + 1.1], [END.w / 2 - 0.1, y, -1]], 1.1, RAIL, { post: 3, size: 0.08 });
    for (const sx of [-1, 1]) b.box(sx * 3, y, -END.d + 2.4, 2.2, 0.5, 0.6, DECK); // benches
  }
  b.restore();
  b.light(END.x, y + 3, END.z, LAMP, far ? 6 : 4);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return [...MAIN, ...LOOP].map(([x, z]) => (ctx.heightAt(x, z) < deckY(ctx) - 0.4 ? 1 : 0)).join('') + ':' + Math.round(ctx.groundY * 4);
}

/** railings as low walls along the main pier (deck level to rail top) */
export function colliders(ctx) {
  const y = deckY(ctx);
  const out = [];
  for (const run of runs(ctx, MAIN, y)) {
    for (const s of [-1, 1]) {
      for (let i = 0; i < run.length - 1; i++) {
        const [ax, az] = run[i];
        const [bx, bz] = run[i + 1];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const nx = (-(bz - az) / l) * s * (MAIN_W / 2);
        const nz = ((bx - ax) / l) * s * (MAIN_W / 2);
        out.push({ x1: ax + nx, z1: az + nz, x2: bx + nx, z2: bz + nz, y0: y - 0.35, y1: y + 1.1 });
      }
    }
  }
  return out;
}

export const beacon = { x: END.x, y: 14, z: END.z };
