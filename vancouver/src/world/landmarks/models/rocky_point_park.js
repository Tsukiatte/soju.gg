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

// The game's road network carries the east loop and the outer end of the pier as a 6 m service road
// (OSM, unnamed, world y 3.0 on the loop falling to 0.65 at its dead end). That carriageway IS the pier
// deck there: the model lines it with timber side decks, railings (colliders) and lamps outside the
// carriageway (kerb + 0.5 m) and lays the end platform beyond the road's end at its level. ROAD is that
// centreline (local x, z, WORLD y); the separate main pier stays clear of it and is level with it.
const DECK_ABOVE_SEA = 3.2; // world y of the main pier deck = the road's level on the loop
const MAIN = [[-48, -79], [-58, -90], [-68, -100], [-77, -109], [-79, -120], [-79, -132], [-80, -144], [-81, -155], [-81, -168], [-83, -182]];
const ROAD = [[-38.6, -90.5, 3.05], [-35.2, -95.8, 3], [-33, -100.6, 3], [-32.2, -105.3, 3], [-32.8, -111, 3], [-34.3, -115.5, 3.05],
  [-36.6, -117.9, 3.05], [-44.5, -124.6, 3.08], [-52.3, -131.3, 3.1], [-60.2, -138, 3.15], [-68.1, -144.6, 3.2], [-76, -151.4, 3.15],
  [-78.5, -154.3, 3.09], [-80.1, -157.7, 2.95], [-81, -161.5, 2.8], [-81.5, -167.6, 2.35], [-82, -172.5, 1.85], [-83.2, -182.4, 0.65]];
const ROAD_HW = 3.0; // half the carriageway
const SIDE = [ROAD_HW + 0.1, ROAD_HW + 1.7]; // timber side decks, metres off the road centreline
const MAIN_CLEAR = ROAD_HW + 0.5 + 4.5 / 2 + 0.5; // main pier centreline to road centreline
const MAIN_W = 4.5;
const END = { w: 16, d: 10 };

function deckY(ctx) {
  return -ctx.groundY + DECK_ABOVE_SEA;
}

// the same road on the shore, where it passes the root of the main pier (clearance only)
const ROAD_SHORE = [[-67.8, -52.8], [-59.2, -63.8], [-38.6, -90.5]];

function roadDist(x, z) {
  let m = Infinity;
  for (const line of [ROAD_SHORE, ROAD]) for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return m;
}

/** split a polyline into runs over low ground (and clear of the road), resampled every ~6 m */
function runs(ctx, line, y, clear = 0) {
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
    if (clear && roadDist(p[0], p[1]) < clear) {
      // too close to the road pier: end the run here, without this point
      if (cur.length >= 2) out.push(cur);
      cur = [];
    } else if (ctx.heightAt(p[0], p[1]) < y - 0.4) cur.push(p);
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
  for (const run of runs(ctx, line, y, MAIN_CLEAR)) {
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

/** the road pier resampled every ~6 m, local y; runs where the ground under it is low */
function roadRuns(ctx, step = 6) {
  const pts = [];
  for (let i = 0; i < ROAD.length - 1; i++) {
    const [ax, az, ay] = ROAD[i];
    const [bx, bz, by] = ROAD[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n - ctx.groundY, az + ((bz - az) * k) / n]);
  }
  const [lx, lz, ly] = ROAD[ROAD.length - 1];
  pts.push([lx, ly - ctx.groundY, lz]);
  const out = [];
  let cur = [];
  for (const p of pts) {
    if (ctx.heightAt(p[0], p[2]) < p[1] - 0.4) cur.push(p);
    else {
      if (cur.length) cur.push(p);
      if (cur.length >= 2) out.push(cur);
      cur = [p];
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

const side = (run, i) => {
  const a = run[Math.max(0, i - 1)];
  const c = run[Math.min(run.length - 1, i + 1)];
  const l = Math.hypot(c[0] - a[0], c[2] - a[2]) || 1;
  return [-(c[2] - a[2]) / l, (c[0] - a[0]) / l];
};

/** timber side decks, piles, railings and lamps along the road pier (nothing on the carriageway) */
function roadPier(b, ctx, far) {
  if (far) {
    // one slab under the whole width, 0.32 m under the road surface (hidden by the carriageway)
    for (const run of roadRuns(ctx, 14)) b.strip(run, -SIDE[1], SIDE[1], -0.6, -0.32, DECK, { faces: 'tlr' });
    return;
  }
  for (const run of roadRuns(ctx)) {
    for (const s of [-1, 1]) {
      const t0 = s < 0 ? -SIDE[1] : SIDE[0];
      const t1 = s < 0 ? -SIDE[0] : SIDE[1];
      b.strip(run, t0, t1, -0.35, -0.04, DECK, { faces: s < 0 ? 'tbl' : 'tbr' }); // top 4 cm under the road surface
      const rail = run.map((p, i) => {
        const r = side(run, i);
        return [p[0] + r[0] * s * (SIDE[1] - 0.1), p[1] - 0.04, p[2] + r[1] * s * (SIDE[1] - 0.1)];
      });
      b.railing(rail, 1.1, RAIL, { post: 4, size: 0.08 });
      for (let i = 0; i < run.length; i++) {
        const [x, yy, z] = run[i];
        const r = side(run, i);
        const px = x + r[0] * s * (SIDE[0] + SIDE[1]) / 2;
        const pz = z + r[1] * s * (SIDE[0] + SIDE[1]) / 2;
        const g = ctx.heightAt(px, pz);
        if (i % 2 === 0 && g < yy - 0.8) b.box(px, g - 1.5, pz, 0.35, yy - 0.35 - (g - 1.5), 0.35, PILE, { top: false });
        if (i % 4 === 2 && s > 0 === (i % 8 === 2)) {
          const lx = x + r[0] * s * (SIDE[1] - 0.4);
          const lz = z + r[1] * s * (SIDE[1] - 0.4);
          b.cylinder(lx, yy - 0.04, lz, 0.11, 0.09, 4.0, RAIL, { n: 5 });
          b.box(lx, yy + 3.96, lz, 0.45, 0.45, 0.45, 0xfff1d0, { emissive: LAMP });
          b.light(lx, yy + 4.2, lz, LAMP, 3.5);
        }
      }
    }
  }
}

/** viewing platform beyond the road's dead end, square to its last leg, top 4 cm under the road end */
function endFrame(ctx) {
  const [ax, az] = ROAD[ROAD.length - 2];
  const [ex, ez, ey] = ROAD[ROAD.length - 1];
  const l = Math.hypot(ex - ax, ez - az);
  const dx = (ex - ax) / l;
  const dz = (ez - az) / l;
  return { x: ex + dx * 0.3, z: ez + dz * 0.3, y: ey - ctx.groundY - 0.04, yaw: Math.atan2(dx, -dz) }; // kit yaw: local -z -> (sin yaw, -cos yaw)
}

function construct(ctx, far) {
  const b = new Builder();
  b.ao = false;
  const y = deckY(ctx);
  walk(b, ctx, MAIN, MAIN_W, y, far);
  roadPier(b, ctx, far);
  // viewing platform at the end of the pier (local -z = out to sea)
  const E = endFrame(ctx);
  const ey = E.y;
  b.save().translate(E.x, 0, E.z).yaw(E.yaw);
  b.box(0, ey - 0.35, -END.d / 2, END.w, 0.35, END.d, DECK);
  if (!far) {
    for (const [px, pz] of [[-END.w / 2 + 0.5, -0.5], [END.w / 2 - 0.5, -0.5], [-END.w / 2 + 0.5, -END.d + 0.5], [END.w / 2 - 0.5, -END.d + 0.5], [0, -END.d + 0.5]]) {
      b.box(px, ey - 7, pz, 0.4, 6.65, 0.4, PILE, { top: false });
    }
    b.railing([[-END.w / 2 + 0.1, ey, 0], [-END.w / 2 + 0.1, ey, -END.d + 0.1], [END.w / 2 - 0.1, ey, -END.d + 0.1], [END.w / 2 - 0.1, ey, 0]], 1.1, RAIL, { post: 3, size: 0.08 });
    for (const sx of [-1, 1]) b.box(sx * 3, ey, -END.d + 1.4, 2.2, 0.5, 0.6, DECK); // benches
  }
  b.restore();
  b.light(E.x, ey + 3, E.z, LAMP, far ? 6 : 4);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  const lo = (x, z, y) => (ctx.heightAt(x, z) < y - 0.4 ? 1 : 0);
  return MAIN.map(([x, z]) => lo(x, z, deckY(ctx))).join('') + ROAD.map(([x, z, y]) => lo(x, z, y - ctx.groundY)).join('') + ':' + Math.round(ctx.groundY * 4);
}

/** railings as low walls: both sides of the main pier, the outer sides of the road pier, the end platform */
export function colliders(ctx) {
  const y = deckY(ctx);
  const out = [];
  const along = (run, off, y0) => {
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i];
      const c = run[i + 1];
      const ra = side(run, i);
      const rc = side(run, i + 1);
      const ya = y0 ?? a[1];
      out.push({ x1: a[0] + ra[0] * off, z1: a[2] + ra[1] * off, x2: c[0] + rc[0] * off, z2: c[2] + rc[1] * off, y0: ya - 0.35, y1: ya + 1.1 });
    }
  };
  for (const run of runs(ctx, MAIN, y, MAIN_CLEAR)) {
    const r3 = run.map(([x, z]) => [x, y, z]);
    for (const s of [-1, 1]) along(r3, s * (MAIN_W / 2), y);
  }
  for (const run of roadRuns(ctx)) for (const s of [-1, 1]) along(run, s * SIDE[1]);
  const E = endFrame(ctx);
  const c = Math.cos(E.yaw);
  const sn = Math.sin(E.yaw);
  const P = (lx, lz) => [E.x + lx * c - lz * sn, E.z + lx * sn + lz * c]; // = Builder.yaw(E.yaw)
  const ring = [P(-END.w / 2, 0), P(-END.w / 2, -END.d), P(END.w / 2, -END.d), P(END.w / 2, 0)];
  for (let i = 0; i < 3; i++) out.push({ x1: ring[i][0], z1: ring[i][1], x2: ring[i + 1][0], z2: ring[i + 1][1], y0: E.y - 0.35, y1: E.y + 1.1 });
  return out;
}

export const beacon = { x: -84, y: 14, z: -190 };
