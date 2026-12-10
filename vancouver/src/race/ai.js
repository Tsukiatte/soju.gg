// Race AI: opponents that drive real Vehicle instances along the route.
//
//   const ai = new RaceAI(game, race)
//   ai.prepare(geom, carHalfWidth)         limits + racing line (lateral offsets inside the corridor) for the route
//   ai.setWalls(walls)                     barrier lines of the track dressing (race.plugins.track.walls): the line
//                                          keeps clear of every piece that reaches into the corridor
//   ai.addBlock(x, z, yaw, hx, hz)         a foreign object standing in the corridor (parked car): the line goes round it
//   ai.addWalls(segs)                      world collider segments inside the corridor (parapets, medians, building
//                                          corners, trees), fed by race.js as the world streams in
//   ai.attach(racer, {slot, isPlayer})     per-driver state + speed profile (also used for the player's
//                                          autopilot: ?autodrive=1, the "express" item)
//   ai.control(racer, h, mode)             120 Hz: sets racer.vehicle input (pure pursuit + speed profile)
//   ai.detach(racer)   ai.clear()
//   pickOpponents(n, playerSpec, cars, rand) -> [{name, spec, color}]
//   KinematicCar                           stand-in with the Vehicle interface when vehicle.js is unavailable
//
// Driving model
//   * Limits: per path vertex the room left / right of the path centre for a car centre: corridor edge minus
//     half a car and a margin, narrowed where barrier pieces or parked cars reach in, ramped so the line
//     never has to jump sideways.
//   * Racing line: multi-scale relaxation of the lateral offsets (each vertex is pulled onto the chord of its
//     neighbours 40 / 24 / 12 m away, clamped to the limits). Coarse spans open the corners up (wide entry,
//     apex at the inside limit, wide exit), fine spans remove the kinks of the 4 m polyline.
//   * Speed profile per driver from the line's curvature and the car's own grip: v = sqrt(aLat / k) with
//     aLat = share of (tyre friction x arcade grip x g), then a backward pass with the car's braking.
//   * Steering: pure pursuit of the line + a personal lateral offset (overtake, defend, hold the grid column).
//   * Traffic: a car ahead in my lane is passed on the side with room; without room the driver follows at the
//     other car's speed (no brake checks). Cars alongside are given room.
//   * Recovery: stuck -> short reverse towards the line; rescue by the race only as the last resort.
//   * Rubber band: target speed scaled by the gap to the local player within the difficulty's band, slowly.
//   * Route zones (routeZones.js): one-lane stretches are driven in single file, tight hairpins with a planned
//     speed cap; ai.ghostZone(racer) tells race.js which cars drive through each other there.
import { wrapAngle } from './routes.js';
import { DIFFICULTY } from './classes.js';
import { zonesFor, zoneAt } from './routeZones.js';

// ---- tunables ---------------------------------------------------------------------------------
const G = 9.81;
const ARCADE_GRIP = 1.1; // measured on the real Vehicle in arcade handling: steady cornering = 1.1 x muY x g, braking about the same
// steering / speed control values that the simulation sweeps (tools/sim_race.mjs --tune key=value)
export const TUNE = {
  lookMin: 6.5, // m
  lookGain: 0.24, // s: lookahead = lookMin + v * lookGain ...
  lookMax: 22, // ... capped (longer lookaheads cut bends: error ~ look^2 / 8R)
  xteGain: 0.7, // share of the cross-track error added to the aim point (pure pursuit alone settles wide in a corner) ...
  xteMax: 1.5, // ... of at most this many metres
  steerGain: 1.0, // steering input per (wanted lateral acceleration / the car's limit) at speed
  yawDamp: 0, // steering taken off per rad/s of yaw rate beyond what the line needs (damps weaving at speed)
  wideBrake: 0.45, // m outside the limits from which the driver eases off
};
const LINE_SPANS = [10, 6, 3]; // relaxation scales in vertices (4 m apart), coarse to fine
const LINE_ITERS = [70, 50, 40];
const LINE_LOCAL_ITERS = 24; // iterations per scale when only a window is re-relaxed (a new parked car)
const LINE_LOCAL_WINDOW = 40; // vertices each side of a change that are re-relaxed
const K_SPAN = 3; // curvature = heading change over +- this many vertices
const APEX_RADIUS_SHARE = 0.6; // inside limit at a kink of the path = this share of the path's radius there
const EDGE_MARGIN = 0.6; // m kept between the car's side and the corridor edge (barrier faces stand on the kerb line)
const WALL_CLEAR = 0.75; // m kept between the car's side and a barrier line inside the corridor
const BLOCK_CLEAR = 0.6; // m kept from a parked car
const LIM_SLOPE = 0.2; // the limits narrow ahead by at most this many metres per metre of track (slow corners) ...
const LIM_SLOPE_MIN = 0.055; // ... down to this on fast stretches: a funnel is entered at LIM_LATERAL_SPEED sideways
const LIM_LATERAL_SPEED = 3.2; // m/s
const LIM_SLOPE_OUT = 0.3; // widening behind a narrow spot
const SPEED_PREVIEW = 0.3; // s: the speed target is the lower of the profile here and this far ahead
const BRAKE_BAND = 1.6; // m/s above the target at which the brakes are fully on
const TURN_ROUND_ANGLE = 1.1; // rad between the car's nose and the aim point beyond which it turns on full lock at walking pace
const STEER_KIN_SPEED = 6; // m/s: below this the steering is purely kinematic, above twice this purely force based
const A_ACCEL = 7; // m/s^2 the profile assumes when speeding up out of corners (planning only)
const RUBBER_DIST = 220; // m gap to the player for the full rubber-band effect
const RUBBER_RATE = 0.04; // 1/s the band factor moves (never a visible jump in pace)
const AVOID_HORIZON = 2.2; // s of closing speed looked ahead for cars in my lane ...
const AVOID_MIN = 14; // ... at least this many metres
const AVOID_SIDE = 2.5; // m lateral distance (centre to centre) wanted when passing
const LANE_OVERLAP = 2.15; // m centre to centre below which two cars are in each other's way
const PASS_TIME = 1.2; // s of travel beyond the other car over which the road must stay wide enough to pass
const FOLLOW_GAP = 6; // m bumper-to-bumper-ish gap held when there is no room to pass
const DEFEND_BEHIND = 11; // m
const OPENING_DIST = 320; // m after the start line in which the field is still a pack: ...
const OPENING_GAP = 10; // ... a longer following gap (two cars side by side into the first corner is where races jammed)
const OPENING_STAGGER = 0.012; // ... and each grid row arrives at the first corner this share slower than the one ahead
const OFFSET_RATE = 3.2; // m/s the personal lateral offset can change at speed ...
const OFFSET_SLOPE = 0.14; // ... but never faster than this fraction of the forward speed
const LAUNCH_TIME = 1.6; // s after GO every driver holds its grid column ...
const LAUNCH_SPEED = 11; // ... or until it is this fast (m/s)
const SIDE_HOLD = 1.6; // s an overtaking side is kept once chosen
const FINISH_COAST = 15; // m/s right after the finish, fading to a stop over FINISH_TIME
const FINISH_TIME = 4.0; // s
const DRIFT_K = 1 / 38; // corners tighter than this radius ...
const DRIFT_MIN_ARC = 30; // ... that keep turning for at least this many metres are drifted
const DRIFT_MIN_SPEED = 15; // m/s
const DRIFT_MIN_ROOM = 2.4; // m of free lateral room needed either side of the line to slide
const STUCK_SPEED = 1.2; // m/s
const STUCK_TIME = 0.9; // s before reversing
const REVERSE_TIME = 1.1; // s
const RESCUE_TIME = 3.0; // s out of bounds before asking the race for a rescue
const STUCK_RESCUE_COUNT = 7; // back-and-forth moves of a turn between the barriers before the race puts the car back
const ZONE_GHOST_TIME = 2.0; // s a car stuck inside a route zone drives through the other cars
const REVERSE_BLOCKED_TIME = 0.7; // s in reverse without moving back = blocked behind // reversing this often without getting away asks for a rescue

export const DRIVER_NAMES = [
  'Rio Castellan', 'Juno Park', 'Dex Marlowe', 'Sable Okafor', 'Finn Arbutus', 'Nova Lindgren',
  'Tess Hawthorne', 'Kenji Vale', 'Maya Cedar', 'Cole Brandt', 'Iris Fontaine', 'Zane Whitlock',
  'Lena Kowalczyk', 'Omar Seaforth', 'Piper Nakamura', 'Gus Thunderbird',
];
const AI_COLORS = [0xd92b2b, 0x1f6fe0, 0xf2c417, 0x1fa85a, 0xf07a1a, 0x8a3fd1, 0xe9e9ee, 0x16b5b0, 0x2a2d36, 0xe0559a];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const _p = { s: 0, lateral: 0, dist: 0, i: 0 };
const _t = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 4, k: 0, i: 0 };

/** Opponent line-up: cars near the player's performance, distinct names, deterministic for a seed. */
export function pickOpponents(n, playerSpec, cars, rand = Math.random) {
  const score = (c) => (c?.stats ? c.stats.speed + c.stats.accel + c.stats.handling : 15);
  const base = score(playerSpec);
  const pool = (cars || []).filter((c) => c && c.class !== 'bus' && c.class !== 'van' && c.class !== 'truck')
    .map((c) => ({ c, d: Math.abs(score(c) - base) + rand() * 1.5 })).sort((a, b) => a.d - b.d).slice(0, Math.max(n + 3, 10));
  const names = DRIVER_NAMES.slice();
  const out = [];
  for (let i = 0; i < n; i++) {
    const pick = pool.length ? pool.splice(Math.floor(rand() * Math.min(pool.length, n + 2)), 1)[0].c : null;
    const name = names.splice(Math.floor(rand() * names.length), 1)[0];
    const spec = pick || playerSpec || null;
    const cols = spec?.colors;
    const color = cols && cols.length ? parseColor(cols[Math.floor(rand() * cols.length)].hex) : AI_COLORS[i % AI_COLORS.length];
    out.push({ name, spec, color });
  }
  return out;
}
function parseColor(hex) {
  if (typeof hex === 'number') return hex;
  const v = parseInt(String(hex).replace('#', ''), 16);
  return Number.isFinite(v) ? v : 0xcccccc;
}

export class RaceAI {
  constructor(game, race) {
    this.game = game;
    this.race = race;
    this.geom = null;
    this.line = null; // Float32Array lateral offset of the racing line per vertex
    this.lineK = null; // curvature of the racing line per vertex (signed, + = right)
    this.limL = null; // room to the left of the path centre per vertex (m, for a car centre; may be negative)
    this.limR = null; // room to the right
    this.drivers = new Map(); // racer -> state
    this.drift = true;
    this.rand = Math.random; // tests replace it with a seeded generator
    this.version = 0; // bumped whenever the line changes: drivers rebuild their speed profile
    this._walls = null;
    this._extra = []; // world collider segments inside the corridor (addWalls)
    this._blocks = [];
    this._half = 0.95;
  }

  /** Limits and racing line for a route. */
  prepare(geom, carHalfWidth = 0.95) {
    this.geom = geom;
    this._half = carHalfWidth;
    this.zones = zonesFor(geom.id);
    const m = geom.m;
    this.line = new Float32Array(m);
    this.lineK = new Float32Array(m);
    this.limL = new Float32Array(m);
    this.limR = new Float32Array(m);
    this._nx = new Float32Array(m);
    this._nz = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      this._nx[i] = Math.cos(geom.tan[i]);
      this._nz[i] = Math.sin(geom.tan[i]);
    }
    this._lineGeom = { m, closed: geom.closed, cum: geom.cum, k: this.lineK }; // shape speedProfile() needs
    this._walls = null;
    this._slopeIn = null;
    this._blocks.length = 0;
    this._extra.length = 0;
    this._rebuild();
    return this;
  }

  /** Barrier lines of the track dressing ([{x1, z1, x2, z2}]); pass null to forget them. */
  setWalls(walls) {
    if (!this.geom) return;
    this._walls = walls && walls.length ? walls : null;
    this._rebuild();
  }

  /**
   * A foreign object standing in the corridor (parked car, dropped prop): box centre, heading and half
   * extents. Returns true when it narrowed the track (the line is re-relaxed around it).
   */
  addBlock(x, z, yaw = 0, hx = 0.9, hz = 2.2) {
    const g = this.geom;
    if (!g || !g.inCorridor(x, z, -0.2)) return false;
    const b = { x, z, yaw, hx, hz };
    this._blocks.push(b);
    const lo = { i: Infinity };
    const hi = { i: -Infinity };
    if (!this._narrowBlock(b, lo, hi)) return false;
    this._rampLimits();
    const m = g.m;
    if (hi.i - lo.i > m / 2) this._relax(0, m - 1, LINE_LOCAL_ITERS); // the change straddles the start line
    else this._relax(lo.i - LINE_LOCAL_WINDOW, hi.i + LINE_LOCAL_WINDOW, LINE_LOCAL_ITERS);
    this._curvature();
    this.version++;
    return true;
  }

  /**
   * Wall-like collider segments of the world that stand inside the corridor (bridge parapets on a deck narrower
   * than the route, medians, building corners, street trees and poles: [{x1, z1, x2, z2}]). They arrive as the
   * world streams in, so the limits are narrowed and the line re-relaxed only around them. Returns the number
   * of segments that narrowed the track.
   */
  addWalls(segs) {
    const g = this.geom;
    if (!g || !segs || !segs.length) return 0;
    const lo = { i: Infinity };
    const hi = { i: -Infinity };
    let n = 0;
    for (const w of segs) {
      const keep = { x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2, clear: w.clear };
      this._extra.push(keep);
      if (this._narrowWall(keep, lo, hi)) n++;
    }
    if (!n) return 0;
    this._rampLimits();
    const m = g.m;
    if (hi.i - lo.i > m / 2) this._relax(0, m - 1, LINE_LOCAL_ITERS);
    else this._relax(lo.i - LINE_LOCAL_WINDOW, hi.i + LINE_LOCAL_WINDOW, LINE_LOCAL_ITERS);
    this._curvature();
    this.version++;
    return n;
  }

  _narrowWall(w, lo, hi) {
    const clear = this._half + (w.clear ?? WALL_CLEAR); // `clear`: own margin (a kerb needs less room than a wall)
    const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
    const n = Math.max(1, Math.ceil(len / 1.5));
    let any = false;
    for (let k = 0; k <= n; k++) any = this._narrow(w.x1 + ((w.x2 - w.x1) * k) / n, w.z1 + ((w.z2 - w.z1) * k) / n, clear, lo, hi) || any;
    return any;
  }

  _rebuild() {
    const g = this.geom;
    const m = g.m;
    for (let i = 0; i < m; i++) {
      this.limL[i] = this.limR[i] = g.hw[i] - this._half - EDGE_MARGIN;
      // inside of a sharp kink of the path (junction corners): an offset beyond the path's own radius folds
      // the line back on itself, so the apex stays within a share of that radius
      const a = g.k[i > 0 ? i - 1 : 0], b = g.k[i], c = g.k[i < m - 1 ? i + 1 : m - 1];
      const kMax = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
      if (kMax > 1e-3) {
        const inside = APEX_RADIUS_SHARE / kMax;
        if (a + b + c < 0) this.limL[i] = Math.min(this.limL[i], inside);
        else this.limR[i] = Math.min(this.limR[i], inside);
      }
    }
    // route zones with `latMax`: the line stays near the path centre (no wide entry onto the outer barrier)
    for (const z of this.zones || []) {
      if (!(z.latMax >= 0)) continue;
      for (let i = 0; i < m; i++) {
        if (g.cum[i] < z.s0 || g.cum[i] > z.s1) continue;
        if (this.limL[i] > z.latMax) this.limL[i] = z.latMax;
        if (this.limR[i] > z.latMax) this.limR[i] = z.latMax;
      }
    }
    if (this._walls) for (const w of this._walls) this._narrowWall(w, null, null);
    for (const w of this._extra) this._narrowWall(w, null, null);
    for (const b of this._blocks) this._narrowBlock(b, null, null);
    this._rampLimits();
    this.line.fill(0);
    for (let s = 0; s < LINE_SPANS.length; s++) this._relaxSpan(0, m - 1, LINE_SPANS[s], LINE_ITERS[s]);
    this._curvature();
    this.version++;
  }

  _narrowBlock(b, lo, hi) {
    const fx = Math.sin(b.yaw);
    const fz = -Math.cos(b.yaw);
    const clear = this._half + b.hx + BLOCK_CLEAR;
    let any = false;
    for (let k = -1; k <= 1; k++) any = this._narrow(b.x + fx * b.hz * k, b.z + fz * b.hz * k, clear, lo, hi) || any;
    return any;
  }

  /** An obstacle point: vertices next to it lose the room beyond it on that side. */
  _narrow(x, z, clear, lo, hi) {
    const g = this.geom;
    let any = false;
    g.forNear(x, z, g.hwMax + 6, (i) => {
      const ax = g.x[i], az = g.z[i];
      const ux = g.x[i + 1] - ax, uz = g.z[i + 1] - az;
      const l2 = ux * ux + uz * uz || 1;
      const t = ((x - ax) * ux + (z - az) * uz) / l2;
      if (t < -0.3 || t > 1.3) return;
      const len = Math.sqrt(l2);
      const lat = ((x - ax) * -uz + (z - az) * ux) / len;
      const hw = g.hw[i] + (g.hw[i + 1] - g.hw[i]) * clamp(t, 0, 1);
      if (Math.abs(lat) > hw + 0.4) return; // beyond the kerb: the base margin covers it
      const room = Math.abs(lat) - clear;
      const lim = lat >= 0 ? this.limR : this.limL;
      for (let j = i; j <= i + 1; j++) {
        if (room < lim[j]) {
          lim[j] = room;
          any = true;
          if (lo && j < lo.i) lo.i = j;
          if (hi && j > hi.i) hi.i = j;
        }
      }
    });
    return any;
  }

  /** Limits change gradually along the track, and left / right never cross. */
  _rampLimits() {
    const g = this.geom;
    const m = g.m;
    const passes = g.closed ? 2 : 1;
    // a narrowing ahead is approached at a lateral speed a car can manage: gentle where the road is fast
    if (!this._slopeIn || this._slopeIn.length !== m) {
      this._slopeIn = new Float32Array(m);
      const w = 8;
      for (let i = 0; i < m; i++) {
        let kMax = 1e-4;
        for (let j = -w; j <= w; j++) {
          const q = g.closed ? (((i + j) % g.segs) + g.segs) % g.segs : clamp(i + j, 1, m - 2);
          const ks = Math.abs(g.k[q] + g.k[q - 1 < 0 ? 0 : q - 1] + g.k[q + 1 > m - 1 ? m - 1 : q + 1]) / 3;
          if (ks > kMax) kMax = ks;
        }
        this._slopeIn[i] = clamp(LIM_LATERAL_SPEED / Math.min(55, Math.sqrt(10 / kMax)), LIM_SLOPE_MIN, LIM_SLOPE);
      }
    }
    for (const lim of [this.limL, this.limR]) {
      for (let pass = 0; pass < passes; pass++) {
        for (let i = 1; i < m; i++) {
          const d = (g.cum[i] - g.cum[i - 1]) * LIM_SLOPE_OUT;
          if (lim[i] > lim[i - 1] + d) lim[i] = lim[i - 1] + d;
        }
        if (g.closed) lim[0] = Math.min(lim[0], lim[m - 1]);
        for (let i = m - 2; i >= 0; i--) {
          const d = (g.cum[i + 1] - g.cum[i]) * this._slopeIn[i];
          if (lim[i] > lim[i + 1] + d) lim[i] = lim[i + 1] + d;
        }
        if (g.closed) lim[m - 1] = Math.min(lim[m - 1], lim[0]);
      }
    }
    for (let i = 0; i < m; i++) {
      if (-this.limL[i] > this.limR[i]) {
        // no room for a car: aim at the middle of what is left
        const mid = (this.limR[i] - this.limL[i]) * 0.5;
        this.limR[i] = mid;
        this.limL[i] = -mid;
      }
    }
  }

  _relax(i0, i1, iters) {
    for (let s = 0; s < LINE_SPANS.length; s++) this._relaxSpan(i0, i1, LINE_SPANS[s], iters);
  }

  /** Pull every vertex in [i0, i1] onto the chord of its neighbours `span` vertices away, inside the limits. */
  _relaxSpan(i0, i1, span, iters) {
    const g = this.geom;
    const m = g.m;
    const segs = g.segs;
    const off = this.line;
    const nx = this._nx, nz = this._nz;
    const closed = g.closed;
    const idx = (i) => (closed ? ((i % segs) + segs) % segs : i < 0 ? 0 : i > m - 1 ? m - 1 : i);
    for (let it = 0; it < iters; it++) {
      for (let q = i0; q <= i1; q++) {
        const i = idx(q);
        if (!closed && (q <= 0 || q >= m - 1)) continue;
        const a = idx(q - span);
        const b = idx(q + span);
        const mx = (g.x[a] + nx[a] * off[a] + g.x[b] + nx[b] * off[b]) * 0.5;
        const mz = (g.z[a] + nz[a] * off[a] + g.z[b] + nz[b] * off[b]) * 0.5;
        const t = clamp((mx - g.x[i]) * nx[i] + (mz - g.z[i]) * nz[i], -this.limL[i], this.limR[i]);
        off[i] += (t - off[i]) * 0.6;
      }
      if (closed) off[m - 1] = off[0];
    }
    for (let i = 0; i < m; i++) off[i] = clamp(off[i], -this.limL[i], this.limR[i]);
  }

  /** Curvature of the line (heading change over +-K_SPAN vertices). */
  _curvature() {
    const g = this.geom;
    const m = g.m;
    const segs = g.segs;
    const off = this.line;
    const k = this.lineK;
    const idx = (i) => (g.closed ? ((i % segs) + segs) % segs : clamp(i, 0, m - 1));
    const lx = (i) => g.x[i] + this._nx[i] * off[i];
    const lz = (i) => g.z[i] + this._nz[i] * off[i];
    for (let i = 0; i < m; i++) {
      const a = idx(i - K_SPAN);
      const b = idx(i + K_SPAN);
      if (a === i || b === i) {
        k[i] = 0;
        continue;
      }
      const y0 = Math.atan2(lx(i) - lx(a), -(lz(i) - lz(a)));
      const y1 = Math.atan2(lx(b) - lx(i), -(lz(b) - lz(i)));
      const ds = 0.5 * (Math.hypot(lx(i) - lx(a), lz(i) - lz(a)) + Math.hypot(lx(b) - lx(i), lz(b) - lz(i)));
      k[i] = wrapAngle(y1 - y0) / Math.max(ds, 0.5);
    }
  }

  /**
   * Driver state for a racer. opts: {slot (grid slot: pace falls gently towards the back), isPlayer (the
   * route follower for the player's own car: full pace, no rubber band), skill (overrides the pace 0.8..1.05)}.
   */
  attach(racer, { slot = 0, skill, vMax, isPlayer = false } = {}) {
    const v = racer.vehicle;
    const diff = DIFFICULTY[this.race.difficulty] || DIFFICULTY.normal;
    const jitter = isPlayer ? 0 : (this.rand() - 0.5) * 0.6;
    const pace = isPlayer ? 1 : clamp(skill ?? 1 - (slot + jitter) * diff.spread, 0.8, 1.05);
    const top = vMax ?? v?.p?.vmax ?? 50;
    const muY = v?.p?.muY ?? 1;
    const muX = v?.p?.muX ?? 1;
    const d = {
      pace,
      skill: pace,
      vMax: top,
      vPlan: top * (isPlayer ? 1 : diff.top) * (0.4 + 0.6 * pace),
      aMax: muY * ARCADE_GRIP * G, // the car's steady cornering limit (m/s^2)
      aLat: muY * ARCADE_GRIP * G * (isPlayer ? 0.84 : diff.grip) * pace * pace,
      aBrake: muX * ARCADE_GRIP * G * (isPlayer ? 0.76 : diff.brake) * pace,
      rubberMax: isPlayer ? 0 : diff.rubber,
      profile: null,
      version: -1,
      s: 0,
      off: 0,
      offTarget: 0,
      lineUse: isPlayer ? 1 : 0.9 + 0.1 * pace,
      hb: 0,
      stuckT: 0,
      reverseT: 0,
      revT: 0,
      stuckCount: 0,
      lostT: 0,
      react: isPlayer ? 0 : 0.05 + this.rand() * 0.2,
      thinkT: this.rand() * 0.05,
      rubber: 1,
      isPlayer,
      steer: 0,
      gridLat: null, // lateral position on the grid: held through the launch
      side: 0,
      sideT: 0,
      finT: 0,
      vCap: Infinity,
      crowded: 0, // s: another car is close (no drifting in traffic)
      opening: 1, // speed share while the field is still a pack (see OPENING_*)
      lat: 0,
      dist: 0,
    };
    if (v) this.geom.project(v.pos.x, v.pos.z, null, _p), (d.s = _p.s);
    this.drivers.set(racer, d);
    this._profile(d);
    return d;
  }
  detach(racer) {
    this.drivers.delete(racer);
  }

  /** True while the racer's driver is inside a hairpin zone (race.js: no car-to-car collisions there). */
  ghostZone(racer) {
    const d = this.drivers.get(racer);
    if (!d || !this.zones || !this.zones.length) return false;
    const z = zoneAt(this.zones, d.s);
    return !!z && z.kind === 'hairpin';
  }
  clear() {
    this.drivers.clear();
  }

  /**
   * Target speed per vertex for one driver: v = sqrt(aLat / k) from the peak curvature around the vertex,
   * then a backward pass with the grip that cornering leaves for braking (friction circle) and a forward
   * pass with a plausible acceleration.
   */
  _profile(d) {
    const g = this.geom;
    const m = g.m;
    const k = this.lineK;
    const v = d.profile && d.profile.length === m ? d.profile : (d.profile = new Float32Array(m));
    const kk = this._kk && this._kk.length === m ? this._kk : (this._kk = new Float32Array(m));
    const last = m - 1;
    for (let i = 0; i < m; i++) {
      const a = Math.abs(k[i]);
      const b = Math.abs(k[i > 0 ? i - 1 : g.closed ? last - 1 : 0]);
      const c = Math.abs(k[i < last ? i + 1 : g.closed ? 1 : last]);
      kk[i] = Math.max(a, b, c, 1e-4);
      v[i] = Math.min(d.vPlan, Math.sqrt(d.aLat / kk[i]));
    }
    for (const z of this.zones || []) {
      if (!(z.vMax > 0)) continue;
      for (let i = 0; i < m; i++) if (g.cum[i] >= z.s0 && g.cum[i] <= z.s1 && v[i] > z.vMax) v[i] = z.vMax;
    }
    const passes = g.closed ? 2 : 1;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = m - 2; i >= 0; i--) {
        const ds = g.cum[i + 1] - g.cum[i];
        const use = Math.min(1, (v[i + 1] * v[i + 1] * kk[i + 1]) / d.aLat);
        const aB = d.aBrake * Math.sqrt(Math.max(0.12, 1 - use * use));
        const lim = Math.sqrt(v[i + 1] * v[i + 1] + 2 * aB * ds);
        if (v[i] > lim) v[i] = lim;
      }
      if (g.closed) v[last] = Math.min(v[last], v[0]);
      for (let i = 1; i < m; i++) {
        const ds = g.cum[i] - g.cum[i - 1];
        const lim = Math.sqrt(v[i - 1] * v[i - 1] + 2 * A_ACCEL * ds);
        if (v[i] > lim) v[i] = lim;
      }
      if (g.closed) v[0] = Math.min(v[0], v[last]);
    }
    d.version = this.version;
  }

  /** Lateral offset of the racing line at arclength s. */
  lineAt(s) {
    const g = this.geom;
    const w = g.wrap(s);
    const i = g.index(w);
    const len = g.cum[i + 1] - g.cum[i];
    const t = len > 1e-6 ? (w - g.cum[i]) / len : 0;
    return this.line[i] + (this.line[i + 1] - this.line[i]) * t;
  }

  /** Slow thinking (20 Hz): rubber band, the personal offset for overtaking / defending, following. */
  _think(racer, d) {
    const race = this.race;
    const g = this.geom;
    const v = racer.vehicle;
    // rubber band against the (local) player: eases in, never jumps
    const pl = race.playerRacer;
    let want = 1;
    if (pl && pl !== racer && d.rubberMax > 0 && !pl.finished) {
      const gap = (pl.u ?? 0) - (racer.u ?? 0); // > 0: the player is ahead of me
      want = 1 + clamp(gap / RUBBER_DIST, -1, 1) * d.rubberMax;
    }
    d.rubber += clamp(want - d.rubber, -RUBBER_RATE * 0.05, RUBBER_RATE * 0.05);

    const i = g.index(g.wrap(d.s));
    const limL = this.limL[i];
    const limR = this.limR[i];
    // off the line everybody holds its own column; passing starts once the field is moving
    const launch = d.gridLat != null && race.time < LAUNCH_TIME && Math.abs(v.speed) < LAUNCH_SPEED;
    const lineHere = clamp(this.lineAt(d.s) * d.lineUse, -limL, limR);
    let target = launch ? d.gridLat : lineHere; // absolute lateral position wanted
    let vCap = Infinity;
    let nearest = Infinity;
    const myLat = d.lat;
    const sp = v.speed;
    const list = race.racers;
    const opening = !d.isPlayer && (racer.u ?? 0) < OPENING_DIST; // the pack before it has strung out
    let followGap = opening ? Math.min(OPENING_GAP, FOLLOW_GAP + Math.abs(v.speed) * 0.2) : FOLLOW_GAP; // grows with speed: the launch stays tight
    // one-lane zone (or about to enter it): queue in order, no overtaking
    const zSingle = zoneAt(this.zones, d.s, 1);
    const single = zSingle && zSingle.kind === 'single' ? zSingle : null;
    const inSingle = !!single && d.s >= single.s0;
    if (single) followGap = Math.max(followGap, single.gap || FOLLOW_GAP);
    if (single) d.sideT = 0;
    if (d.sideT > 0) d.sideT -= 0.05;
    if (d.crowded > 0) d.crowded -= 0.05;
    for (let n = 0; n < list.length; n++) {
      const o = list[n];
      if (o === racer || !o.vehicle || !o.vehicle.pos || o.ghost) continue; // a ghosted (spinning) car is driven through
      const ov = o.vehicle;
      const dx = ov.pos.x - v.pos.x;
      const dz = ov.pos.z - v.pos.z;
      if (dx * dx + dz * dz > 70 * 70) continue;
      g.project(ov.pos.x, ov.pos.z, d.s, _p, 20, 80);
      if (_p.dist > g.hw[_p.i] + 6) continue; // on another stretch of the route
      const ds = g.delta(d.s, _p.s);
      const olat = _p.lateral;
      const os = ov.speed || 0;
      const closing = sp - os;
      const gapLat = myLat - olat;
      const horizon = Math.max(AVOID_MIN, closing * AVOID_HORIZON + 8);
      if (ds > 1 && ds < 14) d.crowded = 0.4;
      if (ds > 1 && ds < horizon && closing > -1.5) {
        if ((inSingle || Math.abs(gapLat) < LANE_OVERLAP) && ds < followGap + 2 + Math.max(0, closing) * 0.9) {
          // in my lane and close: never run into its tail (in a one-lane zone every car ahead is in my lane)
          vCap = Math.min(vCap, Math.max(2, os + (ds - followGap) * 0.8));
        }
        if (single || launch || ds >= nearest || Math.abs(gapLat) > AVOID_SIDE + 0.6) continue;
        nearest = ds;
        // pass the nearest car ahead on the side with room (and stick to that side for a while)
        let side = Math.abs(gapLat) > 0.5 ? Math.sign(gapLat) : lineHere >= olat ? 1 : -1;
        if (d.sideT > 0 && d.side) side = d.side;
        // room is judged where the pass happens: beside the other car and a little beyond it
        let roomR = limR;
        let roomL = limL;
        const reach = ds + 16 + Math.max(0, sp) * PASS_TIME;
        for (let a = 0; a <= reach; a += 8) {
          const j = g.index(g.wrap(d.s + a));
          if (this.limR[j] < roomR) roomR = this.limR[j];
          if (this.limL[j] < roomL) roomL = this.limL[j];
        }
        const fits = (sd) => (sd > 0 ? olat + AVOID_SIDE <= roomR + 0.2 : olat - AVOID_SIDE >= -roomL - 0.2);
        if (!fits(side)) side = -side;
        if (fits(side)) {
          target = olat + side * AVOID_SIDE;
          if (d.side !== side || d.sideT <= 0) d.sideT = SIDE_HOLD;
          d.side = side;
        } else {
          // no room on either side: follow at its speed until the road opens up
          vCap = Math.min(vCap, Math.max(2, os + (ds - followGap) * 0.6));
        }
      } else if (Math.abs(ds) <= 5.5 && Math.abs(gapLat) < AVOID_SIDE) {
        // alongside: give it room instead of turning in
        const away = gapLat >= 0 ? 1 : -1;
        const t2 = olat + away * AVOID_SIDE;
        if (away > 0 ? t2 > target : t2 < target) target = t2;
        d.crowded = 0.4;
        // squeezed against the edge with the other car's nose ahead: back out of it
        if (ds > 0.5 && Math.abs(gapLat) < LANE_OVERLAP && (away > 0 ? t2 > limR : t2 < -limL)) vCap = Math.min(vCap, Math.max(3, os - 1.5));
        // two abreast at a one-lane entry: the car whose nose is behind lets the other one in
        else if (single && ds > 0.2) vCap = Math.min(vCap, Math.max(2, os - 2.5));
      } else if (!launch && nearest === Infinity && ds < -2 && ds > -DEFEND_BEHIND && closing < -1.5 && d.pace > 0.96 && !d.isPlayer) {
        // defend: drift towards the attacker's side of the road, gently
        target = lineHere + clamp(olat - lineHere, -1.4, 1.4) * 0.6;
      }
    }
    d.offTarget = clamp(target, -limL, limR) - lineHere;
    d.vCap = vCap;
    d.opening = opening ? 1 - OPENING_STAGGER * Math.min(7, racer.slot | 0) : 1;
  }

  /** 120 Hz control. `mode`: 'race' (default) | 'stop' (after the finish: coast to a halt). */
  control(racer, h, mode = 'race') {
    const d = this.drivers.get(racer);
    const v = racer.vehicle;
    const g = this.geom;
    if (!d || !v || !g) return;
    if (d.version !== this.version) this._profile(d);
    g.project(v.pos.x, v.pos.z, d.s, _p, 25, 70);
    d.s = _p.s;
    d.lat = _p.lateral;
    d.dist = _p.dist;
    const speed = v.speed;
    const sp = Math.abs(speed);
    const half = v.half?.x ?? 0.95;

    d.thinkT -= h;
    if (d.thinkT <= 0) {
      d.thinkT = 0.05;
      if (d.gridLat == null) d.gridLat = d.lat; // first step after GO: start from the grid column, straight ahead
      this._think(racer, d);
      if (d.first == null) {
        d.first = 1;
        d.off = d.offTarget;
      }
    }
    const rate = clamp(sp * OFFSET_SLOPE, 0.35, OFFSET_RATE) * h;
    d.off += clamp(d.offTarget - d.off, -rate, rate);

    // --- steering: pure pursuit of the (offset) racing line -------------------------------------
    const look = clamp(TUNE.lookMin + sp * TUNE.lookGain, TUNE.lookMin, TUNE.lookMax);
    const sLook = d.s + look;
    g.sample(sLook, _t);
    const iL = Math.min(_t.i + 1, g.m - 1);
    // cross-track error now, fed forward into the aim point (pure pursuit alone settles wide of the line in a corner)
    const iH = Math.min(_p.i, g.m - 1);
    const wantHere = clamp(this.lineAt(d.s) * d.lineUse + d.off, -this.limL[iH], this.limR[iH]);
    const xte = clamp(wantHere - d.lat, -TUNE.xteMax, TUNE.xteMax);
    const lat = clamp(this.lineAt(sLook) * d.lineUse + d.off + xte * TUNE.xteGain, -this.limL[iL], this.limR[iL]);
    let tx = _t.x + Math.cos(_t.yaw) * lat;
    let tz = _t.z + Math.sin(_t.yaw) * lat;
    if (!g.closed && sLook > g.length) {
      // past the end of a sprint: keep going straight along the last heading
      const over = sLook - g.length;
      tx += Math.sin(_t.yaw) * over;
      tz -= Math.cos(_t.yaw) * over;
    }
    const fx = Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const dx = tx - v.pos.x;
    const dz = tz - v.pos.z;
    const fwd = dx * fx + dz * fz;
    const right = dx * -fz + dz * fx; // right vector = (cos yaw, sin yaw) = (-fz, fx)
    const ld = Math.hypot(dx, dz) || 1;
    const alpha = Math.atan2(right, fwd);
    const wb = v.p?.L ?? v.spec?.dims?.wheelbase ?? 2.6;
    const delta = Math.atan2(2 * wb * Math.sin(alpha), ld);
    // Low speed: the kinematic wheel angle over the lock. At speed the Vehicle's steering input is a slip-angle
    // (= cornering force) command, full lock = the grip limit at any speed, so the input is the lateral
    // acceleration the pursuit arc needs over the car's limit.
    const steerKin = delta / Math.max(0.08, v.steerLock ?? 0.5);
    const aCmd = (sp * sp * 2 * Math.sin(alpha)) / ld;
    const steerDyn = (aCmd / d.aMax) * TUNE.steerGain;
    const blend = clamp((sp - STEER_KIN_SPEED) / STEER_KIN_SPEED, 0, 1);
    let steer = steerKin + (steerDyn - steerKin) * blend;
    if (TUNE.yawDamp > 0 && sp > 8) steer -= TUNE.yawDamp * ((v.yawRate ?? 0) - sp * this.lineK[iH]);
    steer = clamp(steer, -1, 1);
    const turnedRound = Math.abs(alpha) > TURN_ROUND_ANGLE; // spun: the aim point is beside or behind the car
    if (turnedRound) steer = alpha > 0 ? 1 : -1;

    // --- speed ----------------------------------------------------------------------------------
    const sw = g.wrap(d.s);
    const i0 = g.index(sw);
    const i1 = g.index(g.wrap(d.s + sp * SPEED_PREVIEW + 2));
    let vT = Math.min(d.profile[i0], d.profile[i1]);
    // the band slows a leader everywhere, but only speeds a chaser up where the car is not grip limited
    if (d.rubber < 1) vT *= d.rubber;
    else vT *= 1 + (d.rubber - 1) * clamp((vT / d.vPlan - 0.55) / 0.3, 0, 1);
    if (d.opening < 1 && sp > LAUNCH_SPEED) vT *= d.opening; // rows arrive at the first corner one after the other
    if (d.vCap < vT) vT = d.vCap;
    if (mode === 'stop') {
      // after the finish: roll out, then stop
      d.finT += h;
      vT = Math.min(vT, Math.max(0, FINISH_COAST * (1 - d.finT / FINISH_TIME)));
    }
    // pointing the wrong way: slow down until back in control
    const headErr = Math.abs(wrapAngle(_t.yaw - v.yaw));
    if (headErr > 0.9) vT = Math.min(vT, 9);
    if (turnedRound) vT = Math.min(vT, 5);
    // running wide: ease off before the barrier instead of leaning on it
    const hwHere = g.hw[iH];
    const room = Math.min(this.limR[iH] - d.lat, d.lat + this.limL[iH]); // m left inside the limits (negative: outside)
    if (room < -TUNE.wideBrake) vT = Math.min(vT, Math.max(9, sp * 0.94 - 0.4));
    let throttle = 0;
    let brake = 0;
    const err = vT - speed;
    if (err > 0) throttle = clamp(0.3 + err / 2.5, 0, 1);
    else if (err < -0.4) brake = clamp(-err / BRAKE_BAND, 0.12, 1);
    if (mode === 'stop' && sp < 1) brake = 1;

    // --- drift through long tight corners with room to slide --------------------------------------
    let handbrake = 0;
    if (this.drift && mode === 'race' && !d.isPlayer && d.vCap === Infinity && !(d.crowded > 0)) {
      const kHere = this.lineK[i0];
      const kAhead = this.lineK[g.index(g.wrap(d.s + DRIFT_MIN_ARC))];
      const kNear = this.lineK[g.index(g.wrap(d.s + 8))];
      if (d.hb !== 0) {
        // hold while the corner lasts
        if (Math.abs(kNear) > DRIFT_K * 0.5 && Math.sign(kNear) === d.hb && sp > DRIFT_MIN_SPEED * 0.7 && room > -0.2) handbrake = 1;
        else d.hb = 0;
      } else if (sp > DRIFT_MIN_SPEED && room > DRIFT_MIN_ROOM && Math.abs(kNear) > DRIFT_K && Math.abs(kAhead) > DRIFT_K * 0.8 &&
        Math.sign(kNear) === Math.sign(kAhead) && Math.abs(kHere) > DRIFT_K * 0.5 && Math.abs(steer) > 0.3 &&
        Math.sign(steer) === Math.sign(kNear) && d.pace > 0.95) {
        d.hb = Math.sign(kNear);
        handbrake = 1;
      }
      if (handbrake) brake = 0;
    } else d.hb = 0;

    // --- stuck recovery --------------------------------------------------------------------------
    if (mode === 'race' && (this.race.state === 'racing' || this.race.state === 'finished') && this.race.time > d.react + 1.5) {
      if (d.reverseT > 0) {
        d.reverseT -= h;
        d.revT += h;
        throttle = 0;
        brake = 1; // the automatic gearbox selects reverse when braking at standstill
        steer = -steer;
        handbrake = 0;
        // something stands behind too: stop pushing against it and turn a little further forwards
        if (d.revT > REVERSE_BLOCKED_TIME && speed > -0.5) d.reverseT = 0;
        if (d.reverseT <= 0) d.stuckT = -0.6; // grace to get going again
      } else if (sp < STUCK_SPEED && (vT > 3 || throttle > 0.3)) {
        d.stuckT += h;
        if (d.stuckT > STUCK_TIME) {
          d.reverseT = REVERSE_TIME * (1 + 0.35 * Math.min(3, d.stuckCount)); // every further try backs out further
          d.revT = 0;
          d.stuckT = 0;
          d.stuckCount++;
          // inside a route zone a car locked into another one drives through it for a moment instead of a rescue
          if (d.stuckCount >= 2 && zoneAt(this.zones, d.s)) this.race.ghostFor?.(racer, ZONE_GHOST_TIME);
        }
      } else if (sp > 5) {
        d.stuckT = 0;
        d.stuckCount = 0;
      }
      d.lostT = d.dist > hwHere + 1.5 ? d.lostT + h : 0; // behind the barriers: out of bounds
      if (d.stuckCount >= STUCK_RESCUE_COUNT || d.lostT > RESCUE_TIME) {
        d.stuckCount = 0;
        d.lostT = 0;
        d.reverseT = 0;
        this.race.rescue?.(racer, 'stuck');
      }
    }

    // reaction time at the start
    if (this.race.time < d.react && mode === 'race') {
      throttle = 0;
      brake = 1;
    }
    d.steer += clamp(steer - d.steer, -9 * h, 9 * h);
    // the player's car is input-locked while the route follower drives it (race.js _setPlayerControl)
    (v._raceSetInput || v.setInput).call(v, { throttle, brake, steer: d.steer, handbrake, nitro: false });
  }
}

/**
 * Minimal kinematic car with the Vehicle interface (pos quat vel yaw speed half setInput step
 * teleport syncMesh setHandling boost). Only used when src/vehicle/vehicle.js cannot be loaded.
 */
export class KinematicCar {
  constructor(spec, world, THREE) {
    this.spec = spec || {};
    this.world = world;
    this.isVehicle = false;
    this.pos = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.angVel = new THREE.Vector3();
    this._axis = new THREE.Vector3(0, 1, 0);
    this.yaw = 0;
    this.speed = 0;
    this.half = { x: 0.9, y: 0.7, z: 2.2 };
    this.mass = 1300;
    this.steerLock = 0.5;
    this.p = { vmax: (this.spec.topSpeedKmh ?? 200) / 3.6, L: 2.6 };
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.onGround = true;
    this.drifting = false;
    this.driftAngle = 0;
    this.frozen = false;
    this.hits = [];
    this.events = [];
    this.wheels = [];
    this._boostT = 0;
    this._boostA = 0;
    this._g = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  }
  setInput(i) {
    Object.assign(this.input, i);
  }
  setHandling() {}
  boost(a, t) {
    this._boostA = a;
    this._boostT = t;
  }
  teleport(x, y, z, yaw = 0) {
    this.pos.set(x, y, z);
    this.prevPos.copy(this.pos);
    this.yaw = yaw;
    this.speed = 0;
    this.vel.set(0, 0, 0);
    this.quat.setFromAxisAngle(this._axis, -yaw);
  }
  step(h) {
    this.prevPos.copy(this.pos);
    if (this.frozen) return;
    const i = this.input;
    let acc = i.throttle * 6 * Math.max(0, 1 - this.speed / this.p.vmax) - i.brake * 10 - 0.02 * this.speed;
    if (this._boostT > 0) {
      this._boostT -= h;
      acc += this._boostA;
    }
    this.speed = Math.max(i.brake > 0.5 && i.throttle < 0.1 ? -6 : 0, this.speed + acc * h);
    const maxYawRate = Math.min(1.6, 11 / Math.max(Math.abs(this.speed), 4));
    this.yaw = wrapAngle(this.yaw + i.steer * maxYawRate * h * Math.sign(this.speed || 1));
    const fx = Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    this.vel.set(fx * this.speed, 0, fz * this.speed);
    this.pos.x += this.vel.x * h;
    this.pos.z += this.vel.z * h;
    this.world?.ground?.(this.pos.x, this.pos.z, this.pos.y + 1, this._g);
    this.pos.y = this.world?.ground ? this._g.y : 0;
    this.quat.setFromAxisAngle(this._axis, -this.yaw);
  }
  syncMesh(car, alpha = 1) {
    if (!car?.root) return;
    car.root.position.lerpVectors(this.prevPos, this.pos, alpha);
    car.root.quaternion.copy(this.quat);
  }
}
