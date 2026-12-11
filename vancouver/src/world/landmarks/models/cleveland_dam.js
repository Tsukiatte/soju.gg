// Cleveland Dam (1954): a 91 m concrete gravity dam holding back Capilano Lake. A straight grey crest
// about 195 m long with a walkway between parapets and lamp standards, a smooth concrete downstream
// face dropping into the Capilano canyon, and the drum-gate spillway whose white water sheet pours
// down the face.
//
// Frame: `yaw = 'data'` (bearing 111 deg): local -z runs along the crest towards the east abutment,
// +x points downstream (bearing 201). s = station along the crest (z = -s), t = metres downstream
// (x = t). The game's height grid has a flat crest platform (local y = 0, about 30 m wide) and the
// canyon below it; the face is a plane of slope FACE_K placed per column so that it never dips under
// the terrain (it starts at the crest and runs down until it meets the canyon floor). Nothing is
// drawn on the walkway itself (the roads system may draw the Baden-Powell Trail there).
import { Builder, boxCollider } from '../kit.js';

export const id = 'cleveland_dam';
export const yaw = 'data';

const CONCRETE = 0xb4b1a8;
const CONCRETE_DARK = 0x8c897f;
const FACE = 0xa7a49b;
const WATER = 0xe8f0f2;
const RAIL = 0x5b6064;
const LAMP = [1.0, 0.88, 0.62];

const HALF = 97.5; // half the crest length
const COLS = 18;
const T_MIN = 10; // downstream edge of the crest walkway
const T_MAX = 95;
const T_STEP = 5;
const FACE_K = 1.35; // m of drop per m downstream (about 0.75 H : 1 V)
const UP_T = -9.5; // upstream parapet / face
const SPILL_HALF = 17;
const T0_MAX = 22; // the face never starts more than this far downstream of the walkway edge
// The Baden-Powell Trail (6 m, in the road network) runs along the crest and leaves it over the downstream
// parapet at the east end: the parapet stops at s = PARA_E (trail kerb + 0.65 m there).
const PARA_E = 90;
// The East Service Road (6 m) starts at the toe of the face near the east abutment: local [s, t, WORLD y]
// of its first metres. Face panels within its corridor (kerb + 0.5 m) and less than 5 m above it are left
// out, so the road comes out of an opening in the face instead of running through the concrete.
const SERVICE = [[65.4, 36.5, 136.85], [70.1, 45.6, 135.3], [74.6, 49.8, 134.45], [76.6, 50.7, 134.15], [97.6, 60.9, 130.7]];
const SERVICE_CLEAR = 3.0 + 0.5;

/** does the face panel between stations sa..sc, t..t1 with corner heights ys come down over the service road */
function overService(ctx, sa, sc, t, t1, ys) {
  if (!ctx.world) return false;
  const yLo = Math.min(...ys);
  for (let i = 0; i <= 6; i++) {
    for (let j = 0; j <= 4; j++) {
      const ps = sa + ((sc - sa) * i) / 6;
      const pt = t + ((t1 - t) * j) / 4;
      for (let k = 0; k < SERVICE.length - 1; k++) {
        const [as, at, ay] = SERVICE[k];
        const [bs, bt, by] = SERVICE[k + 1];
        const ds = bs - as;
        const dt = bt - at;
        const u = Math.max(0, Math.min(1, ((ps - as) * ds + (pt - at) * dt) / (ds * ds + dt * dt)));
        const d = Math.hypot(ps - as - u * ds, pt - at - u * dt);
        if (d < SERVICE_CLEAR && yLo < ay + u * (by - ay) - ctx.groundY + 5) return true;
      }
    }
  }
  return false;
}

/** terrain relative to the origin; the viewer gets a stand-in canyon */
function ground(ctx, s, t) {
  if (ctx.world) return ctx.heightAt(t, -s);
  if (t < 20) return 0;
  const k = Math.max(0, 1 - Math.pow(Math.abs(s) / 85, 2));
  return -Math.min(86, (t - 20) * 2.0) * k;
}

function layout(ctx) {
  const cols = [];
  let deepest = 0;
  let deepY = Infinity;
  for (let i = 0; i <= COLS; i++) {
    const s = -HALF + (2 * HALF * i) / COLS;
    // the face plane y = -FACE_K (t - t0) must stay above the terrain everywhere downstream
    // (only where the ground falls away below the crest: on the abutments the hillside takes over)
    let t0 = T_MIN + 1;
    let face = false;
    for (let t = T_MIN; t <= T_MAX; t += T_STEP) {
      const g = ground(ctx, s, t);
      if (g > -1) continue;
      face = true;
      t0 = Math.max(t0, t + (g + 0.6) / FACE_K);
    }
    t0 = Math.min(t0, T_MIN + T0_MAX);
    const gl = ground(ctx, s, 55);
    if (gl < deepY) {
      deepY = gl;
      deepest = s;
    }
    cols.push({ s, t0, face });
  }
  // smooth the face top line (no saw teeth between neighbouring columns)
  const t0s = cols.map((c, i) => (c.face ? Math.max(c.t0, cols[Math.max(0, i - 1)].t0, cols[Math.min(COLS, i + 1)].t0) : c.t0));
  cols.forEach((c, i) => (c.t0 = t0s[i]));
  const spill = Math.max(-HALF + SPILL_HALF + 8, Math.min(HALF - SPILL_HALF - 8, deepest));
  return { cols, spill };
}

function construct(ctx, far) {
  const b = new Builder();
  const L = layout(ctx);
  const { cols } = L;
  b.ao = false;

  // downstream face: one row of quads per T_STEP between neighbouring columns, down to the canyon
  // floor (rows that are entirely under the terrain are skipped)
  const faceY = (c, t) => -FACE_K * (t - c.t0);
  const step = far ? 2 : 1;
  for (let i = 0; i < cols.length - step; i += step) {
    const a = cols[i];
    const c = cols[i + step];
    if (!a.face && !c.face) continue;
    const tTop = Math.min(a.t0, c.t0);
    for (let t = tTop; t < T_MAX + 25; t += far ? T_STEP * 2 : T_STEP) {
      const t1 = t + (far ? T_STEP * 2 : T_STEP);
      const ya0 = Math.min(0, faceY(a, t));
      const yc0 = Math.min(0, faceY(c, t));
      const ya1 = faceY(a, t1);
      const yc1 = faceY(c, t1);
      const buried = ya1 < ground(ctx, a.s, t1) - 3 && yc1 < ground(ctx, c.s, t1) - 3 && ya0 < ground(ctx, a.s, t) && yc0 < ground(ctx, c.s, t);
      if (buried) break;
      if (overService(ctx, a.s, c.s, t, t1, [ya0, yc0, ya1, yc1])) continue;
      const shadeK = 0.9 + 0.1 * Math.sin(i * 1.7); // faint pour-joint banding
      b.quad([t, ya0, -a.s], [t, yc0, -c.s], [t1, yc1, -c.s], [t1, ya1, -a.s], FACE, { out: [1, 0.6, 0], shade: shadeK });
    }
  }
  // crest slab between the walkway edge and the face top, and the upstream wall standing in the lake
  const crestPts = cols.map((c) => [0, 0, -c.s]);
  for (let i = 0; i < cols.length - 1; i++) {
    const a = cols[i];
    const c = cols[i + 1];
    const ta = a.t0 + 0.5;
    const tc = c.t0 + 0.5;
    const tw = c.s > PARA_E ? 11.2 : T_MIN; // past the parapet end the trail's kerb runs out to t 10.6
    b.quad([tw, 0.12, -a.s], [tw, 0.12, -c.s], [tc, 0.12, -c.s], [ta, 0.12, -a.s], CONCRETE, { out: [0, 1, 0] });
    // the slab's front edge: down into the platform, or just under the face line where the face starts here
    const ya = a.face ? -FACE_K * 0.5 - 0.1 : -2.5;
    const yc = c.face ? -FACE_K * 0.5 - 0.1 : -2.5;
    b.quad([ta, 0.12, -a.s], [tc, 0.12, -c.s], [tc, yc, -c.s], [ta, ya, -a.s], CONCRETE_DARK, { out: [1, 0, 0] });
  }
  if (!far) {
    // towards the east abutment the terrain under the crest walkway falls away: a solid concrete wall under
    // the downstream parapet down to 0.5 m below the ground, and end walls that close the dam body
    const low = (sv, t0, t1) => Math.min(ground(ctx, sv, t0), ground(ctx, sv, t1));
    // stations: the columns plus the parapet end, so the wall top steps down to the trail level exactly where
    // the parapet stops (a column span reaching past PARA_E would leave the last parapet piece hanging over a slot)
    const ws = cols.map((c) => c.s);
    if (!ws.includes(PARA_E)) ws.push(PARA_E);
    ws.sort((p, q) => p - q);
    for (let i = 0; i < ws.length - 1; i++) {
      const as = ws[i];
      const cs = ws[i + 1];
      const ga = low(as, T_MIN - 0.5, T_MIN) - 0.5;
      const gc = low(cs, T_MIN - 0.5, T_MIN) - 0.5;
      if (Math.min(ga, gc) > -0.8) continue;
      const ba = Math.min(ga, -0.5);
      const bc = Math.min(gc, -0.5);
      const top = cs > PARA_E ? -0.35 : 0; // no parapet on it there: stays under the trail
      b.quad([T_MIN - 0.5, top, -cs], [T_MIN - 0.5, top, -as], [T_MIN - 0.5, Math.min(ba, top), -as], [T_MIN - 0.5, Math.min(bc, top), -cs], CONCRETE, { out: [-1, 0, 0] });
      b.quad([T_MIN, top, -as], [T_MIN, top, -cs], [T_MIN, Math.min(bc, top), -cs], [T_MIN, Math.min(ba, top), -as], CONCRETE, { out: [1, 0, 0] });
      // the 0.35 m step face where the wall top drops under the trail
      // past the parapet nothing stands on the wall: close its top
      if (top < 0) b.quad([T_MIN - 0.5, top, -as], [T_MIN - 0.5, top, -cs], [T_MIN, top, -cs], [T_MIN, top, -as], CONCRETE, { out: [0, 1, 0] });
      if (as === PARA_E) b.quad([T_MIN - 0.5, -0.35, -as], [T_MIN, -0.35, -as], [T_MIN, 0, -as], [T_MIN - 0.5, 0, -as], CONCRETE, { out: [0, 0, -1] });
    }
    for (const [col, dir] of [[cols[0], 1], [cols[cols.length - 1], -1]]) {
      if (!col.face) continue;
      const z = -col.s;
      // first piece under the parapet (top 0: the parapet's end cap stands on it), then under the slab
      for (let t = T_MIN - 0.5; t < T_MAX + 25; t = t < T_MIN ? T_MIN : t + 2.5) {
        const first = t < T_MIN;
        const t1 = first ? T_MIN : t + 2.5;
        // east end (dir -1): the trail crosses the crest end there, keep the piece 0.35 m under the walkway
        const top0 = first ? (dir < 0 ? -0.35 : 0) : Math.min(0.12, faceY(col, t));
        const top1 = first ? (dir < 0 ? -0.35 : 0) : Math.min(0.12, faceY(col, t1));
        const bot0 = Math.min(top0, ground(ctx, col.s, t) - 0.5);
        const bot1 = Math.min(top1, ground(ctx, col.s, t1) - 0.5);
        if (top0 - bot0 < 0.05 && top1 - bot1 < 0.05) {
          if (t > col.t0) break;
          continue;
        }
        b.quad([t, top0, z], [t1, top1, z], [t1, bot1, z], [t, bot0, z], FACE, { out: [0, 0, dir] });
      }
    }
  }
  b.strip(crestPts, UP_T - 1.2, UP_T, -9, 1.15, CONCRETE_DARK, { top: CONCRETE, caps: true });
  // downstream parapet with lamp standards (ends at PARA_E, where the trail leaves the crest)
  const paraPts = [...cols.filter((c) => c.s < PARA_E).map((c) => [0, 0, -c.s]), [0, 0, -PARA_E]];
  b.strip(paraPts, T_MIN - 0.5, T_MIN, 0.0, 1.15, CONCRETE, { caps: true, faces: 'tlr' });
  const lamps = far ? 4 : 9;
  for (let k = 0; k < lamps; k++) {
    const s = -HALF + 8 + ((2 * HALF - 16) * k) / (lamps - 1);
    for (const t of [UP_T - 0.6, T_MIN - 0.25]) {
      if (!far) {
        b.cylinder(t, 1.1, -s, 0.12, 0.09, 4.6, RAIL, { n: 5 });
        b.box(t, 5.6, -s, 0.45, 0.4, 0.45, 0xf2ead6, { emissive: [0.9, 0.8, 0.55] });
      }
      b.light(t, 5.8, -s, LAMP, far ? 5 : 2.6);
    }
  }

  // drum-gate spillway: piers and a service bridge over the gates, white water down the face
  const sp = L.spill;
  const piers = 4;
  const tTop = cols.reduce((m, c) => (Math.abs(c.s - sp) < SPILL_HALF + 6 ? Math.max(m, c.t0) : m), 0);
  for (let k = 0; k < piers; k++) {
    const s = sp - SPILL_HALF + (2 * SPILL_HALF * k) / (piers - 1);
    b.box(T_MIN + 2, -3, -s, 9, 8.5, 1.8, CONCRETE, { taper: [0.8, 1] });
  }
  b.box(T_MIN + 2, 4.0, -sp, 3.2, 0.7, 2 * SPILL_HALF + 2, CONCRETE_DARK, { bottom: true });
  if (!far) b.railing([[T_MIN + 0.5, 4.7, -sp + SPILL_HALF + 1], [T_MIN + 0.5, 4.7, -sp - SPILL_HALF - 1]], 1.05, RAIL, { post: 3 });
  // water: a glossy sheet over the gates and down the face, 0.25 m proud of the concrete
  const wcols = [];
  for (let k = 0; k <= 6; k++) wcols.push(sp - SPILL_HALF + 1 + ((2 * SPILL_HALF - 2) * k) / 6);
  const t0 = Math.max(T_MIN + 1, tTop);
  for (let k = 0; k < wcols.length - 1; k++) {
    const sa = wcols[k];
    const sb = wcols[k + 1];
    let prev = null;
    for (let t = T_MIN + 0.3; t < T_MAX + 25; t += T_STEP) {
      const y = t <= t0 ? 0.3 : -FACE_K * (t - t0) + 0.25;
      if (prev) {
        const below = y < Math.min(ground(ctx, sa, t), ground(ctx, sb, t)) - 2;
        b.quad([prev[0], prev[1], -sa], [prev[0], prev[1], -sb], [t, y, -sb], [t, y, -sa], WATER, { out: [1, 1, 0], emissive: [0.16, 0.18, 0.2], shade: 0.94 + 0.06 * (k % 2) });
        if (below) break;
      }
      prev = [t, y];
    }
  }
  if (!far) {
    // spray at the foot of the fall
    const tFoot = t0 + 70 / FACE_K;
    for (let k = 0; k < 3; k++) b.puff(tFoot, ground(ctx, sp, tFoot) + 4, -sp + (k - 1) * 9, 0xf4f8fa, 9, { period: 3.2, phase: k / 3 });
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, true),
};

/** the face is fitted to the terrain height grid */
export function signature(ctx) {
  return ctx.world ? String(Math.round(ground(ctx, 0, 50))) : 'viewer';
}

/** the two parapets along the crest walkway */
export const colliders = [
  ...boxCollider(T_MIN - 0.25, -(PARA_E - HALF) / 2, 0.5, PARA_E + HALF, -1, 1.15),
  ...boxCollider(UP_T - 0.6, 0, 1.2, 2 * HALF, -1, 1.15),
];

export const beacon = { x: 0, y: 16, z: 0 };
