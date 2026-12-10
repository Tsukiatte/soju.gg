// Route maths for the race mode. Pure ES module (no three, no DOM): used by race.js, ai.js,
// ghost.js, the UI screens and tools/test_race.mjs (Node).
//
//   new RouteGeom(route)            route = one entry of data/routes.json (contract C.1)
//     .n .closed .length .x[] .z[] .y[] .hw[] .cum[] .tan[] (vertex heading) .k[] (signed curvature, + = right)
//     .sample(s, out) -> out {x, y, z, yaw, halfWidth}        s wraps on circuits, clamps on sprints
//     .project(x, z, sHint, out, back?, fwd?) -> out {s, lateral, dist}   windowed (global when sHint is null)
//     .wrap(s)   .delta(sFrom, sTo)   .index(s)
//     .forNear(x, z, r, fn(segIndex))   .inCorridor(x, z, margin) -> bool   (segment hash; any stretch of the route)
//   new Progress(geom, laps)        lap / checkpoint bookkeeping for one racer
//     .reset(x, z)  .update(x, z, time) -> bit mask of EV_* events   .u .best .lap .finished ...
//   prepareRoute(route)             sprints: finish line moved back from the end of the path (run-out)
//   rankRacers(list)                1-based positions from {finished, time, u}
//   speedProfile(geom, opts)        target speed per vertex from curvature (used by the AI)
//
// Yaw convention: compass radians, 0 = -Z (north), + towards +X (east) — same as src/core/geo.js.

const TAU = Math.PI * 2;
const OPEN_EXTEND = 90; // m a sprint's first / last segment is extended for projections
const OFF_HOLD = 10; // m beyond the corridor edge from which forward progress stops counting
export const EV_LAP = 1;
export const EV_CHECKPOINT = 2;
export const EV_FINISH = 4;
const RUNOUT_M = 150; // sprints: the finish line stands this far before the end of the path (room to brake)
const RUNOUT_MIN_GAP = 60; // m kept between the finish line and the checkpoint before it

/**
 * Sprints end at a closed road mouth: move the finish line (= last checkpoint) RUNOUT_M back from the end
 * of the path so nobody crosses it flat out into a barrier. Idempotent; mutates route.checkpoints.
 */
export function prepareRoute(route) {
  if (!route || route.type === 'circuit' || route._runout || !Array.isArray(route.checkpoints)) return route;
  const n = route.path.length >> 1;
  const cps = route.checkpoints;
  const want = n - 1 - Math.round(RUNOUT_M / 4);
  while (cps.length > 2 && cps[cps.length - 2] > want - RUNOUT_MIN_GAP / 4) cps.splice(cps.length - 2, 1);
  if (cps.length >= 2 && want > cps[cps.length - 2] + 4) cps[cps.length - 1] = want;
  route._runout = true;
  return route;
}
const GRID = 32; // m: cell of the segment hash
const cellKey = (x, z) => Math.floor(x / GRID) * 65536 + Math.floor(z / GRID);

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;

export class RouteGeom {
  constructor(route) {
    this.route = route;
    this.id = route.id;
    this.closed = route.type === 'circuit';
    const p = route.path;
    const n = (this.n = p.length >> 1);
    const m = this.closed ? n + 1 : n; // vertices incl. the repeated first one on circuits
    this.m = m;
    this.segs = m - 1;
    this.x = new Float32Array(m);
    this.z = new Float32Array(m);
    this.y = new Float32Array(m); // road elevation; filled in by race.js as the world streams in
    this.yKnown = new Uint8Array(m);
    this.hw = new Float32Array(m);
    this.cum = new Float32Array(m);
    this.tan = new Float32Array(m);
    this.k = new Float32Array(m);
    const hw = route.halfWidth || [];
    for (let i = 0; i < m; i++) {
      const j = i % n;
      this.x[i] = p[2 * j];
      this.z[i] = p[2 * j + 1];
      this.hw[i] = hw[j] ?? 4;
    }
    for (let i = 1; i < m; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    this.length = this.cum[m - 1];
    const segYaw = new Float32Array(this.segs);
    for (let i = 0; i < this.segs; i++) segYaw[i] = Math.atan2(this.x[i + 1] - this.x[i], -(this.z[i + 1] - this.z[i]));
    for (let i = 0; i < m; i++) {
      let a;
      let b;
      if (this.closed) {
        a = segYaw[(i - 1 + this.segs) % this.segs];
        b = segYaw[i % this.segs];
      } else {
        a = segYaw[Math.max(0, i - 1)];
        b = segYaw[Math.min(this.segs - 1, i)];
      }
      const d = wrapAngle(b - a);
      this.tan[i] = a + d * 0.5;
      this.k[i] = d / Math.max(this.length / this.segs, 1e-3); // vertices are evenly spaced (4 m)
    }
    // a sprint's last checkpoint is its finish line: keep it just inside the route's end
    const cpMax = this.closed ? Infinity : this.length - 1;
    this.checkpointS = (route.checkpoints || [0]).map((i) => Math.min(this.cum[Math.min(i, m - 1)], cpMax));
    // metres from the start line to the finish line (sprints: the last checkpoint, see prepareRoute)
    this.raceLength = this.closed ? this.length : Math.min(this.length - 0.75, this.checkpointS[this.checkpointS.length - 1] ?? this.length);
    // spatial hash of the segments (by midpoint) for forNear() / inCorridor()
    this.hwMax = 0;
    this._cells = new Map();
    for (let i = 0; i < this.segs; i++) {
      if (this.hw[i] > this.hwMax) this.hwMax = this.hw[i];
      const k = cellKey((this.x[i] + this.x[i + 1]) * 0.5, (this.z[i] + this.z[i + 1]) * 0.5);
      const l = this._cells.get(k);
      if (l) l.push(i);
      else this._cells.set(k, [i]);
    }
  }

  /** Calls fn(segmentIndex) for every segment whose midpoint lies within about `r` metres of (x, z). */
  forNear(x, z, r, fn) {
    const c0x = Math.floor((x - r) / GRID), c1x = Math.floor((x + r) / GRID);
    const c0z = Math.floor((z - r) / GRID), c1z = Math.floor((z + r) / GRID);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const l = this._cells.get(cx * 65536 + cz);
        if (l) for (let j = 0; j < l.length; j++) fn(l[j]);
      }
    }
  }

  /**
   * True when (x, z) lies within halfWidth + margin of any stretch of the route (the corridor, kerb
   * to kerb; margin > 0 adds the pavement, < 0 shrinks it). Cheap: a few segments from the hash.
   */
  inCorridor(x, z, margin = 0) {
    const r = this.hwMax + Math.max(0, margin) + 4;
    const c0x = Math.floor((x - r) / GRID), c1x = Math.floor((x + r) / GRID);
    const c0z = Math.floor((z - r) / GRID), c1z = Math.floor((z + r) / GRID);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const l = this._cells.get(cx * 65536 + cz);
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const i = l[j];
          const ax = this.x[i], az = this.z[i];
          const ux = this.x[i + 1] - ax, uz = this.z[i + 1] - az;
          const l2 = ux * ux + uz * uz;
          let t = l2 > 1e-9 ? ((x - ax) * ux + (z - az) * uz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - ax - ux * t, dz = z - az - uz * t;
          const lim = this.hw[i] + (this.hw[i + 1] - this.hw[i]) * t + margin;
          if (lim > 0 && dx * dx + dz * dz <= lim * lim) return true;
        }
      }
    }
    return false;
  }

  /** Arclength normalised to the route: wraps on circuits, clamps on sprints. */
  wrap(s) {
    const L = this.length;
    if (this.closed) {
      s %= L;
      return s < 0 ? s + L : s;
    }
    return s < 0 ? 0 : s > L ? L : s;
  }

  /** Signed shortest distance along the route from sFrom to sTo. */
  delta(sFrom, sTo) {
    let d = sTo - sFrom;
    if (this.closed) {
      const L = this.length;
      d = ((d % L) + L) % L;
      if (d > L / 2) d -= L;
    }
    return d;
  }

  /** Segment index containing arclength s (already wrapped). */
  index(s) {
    const cum = this.cum;
    let i = Math.floor((s / this.length) * this.segs);
    if (i < 0) i = 0;
    else if (i > this.segs - 1) i = this.segs - 1;
    while (i > 0 && cum[i] > s) i--;
    while (i < this.segs - 1 && cum[i + 1] <= s) i++;
    return i;
  }

  sample(s, out = {}) {
    s = this.wrap(s);
    const i = this.index(s);
    const len = this.cum[i + 1] - this.cum[i];
    const t = len > 1e-6 ? (s - this.cum[i]) / len : 0;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    out.yaw = lerpAngle(this.tan[i], this.tan[i + 1], t);
    out.halfWidth = this.hw[i] + (this.hw[i + 1] - this.hw[i]) * t;
    out.k = this.k[i] + (this.k[i + 1] - this.k[i]) * t;
    out.i = i;
    return out;
  }

  /**
   * Nearest point of the route to (x, z). With a hint only segments from `back` metres behind to
   * `fwd` metres ahead of sHint are searched (cheap and immune to shortcuts across the infield);
   * without one the whole route is searched. lateral > 0 = right of the path.
   */
  project(x, z, sHint = null, out = {}, back = 30, fwd = 60) {
    let i0 = 0;
    let count = this.segs;
    if (sHint != null && Number.isFinite(sHint)) {
      const s0 = this.closed ? this.wrap(sHint - back) : Math.max(0, sHint - back);
      i0 = this.index(s0);
      const span = back + fwd;
      count = Math.min(this.segs, Math.ceil(span / (this.length / this.segs)) + 2);
    }
    let best = Infinity;
    let bi = 0;
    let bt = 0;
    for (let c = 0; c < count; c++) {
      let i = i0 + c;
      if (i >= this.segs) {
        if (!this.closed) break;
        i -= this.segs;
      }
      const ax = this.x[i];
      const az = this.z[i];
      const ux = this.x[i + 1] - ax;
      const uz = this.z[i + 1] - az;
      const l2 = ux * ux + uz * uz;
      let t = l2 > 1e-9 ? ((x - ax) * ux + (z - az) * uz) / l2 : 0;
      // sprints: the first / last segment is extended (grid behind the line, run-out after the finish)
      const lo = !this.closed && i === 0 ? -OPEN_EXTEND / Math.sqrt(l2 || 1) : 0;
      const hi = !this.closed && i === this.segs - 1 ? 1 + OPEN_EXTEND / Math.sqrt(l2 || 1) : 1;
      t = t < lo ? lo : t > hi ? hi : t;
      const dx = x - ax - ux * t;
      const dz = z - az - uz * t;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bi = i;
        bt = t;
      }
    }
    const ux = this.x[bi + 1] - this.x[bi];
    const uz = this.z[bi + 1] - this.z[bi];
    const len = Math.hypot(ux, uz) || 1;
    const px = this.x[bi] + ux * bt;
    const pz = this.z[bi] + uz * bt;
    out.s = this.cum[bi] + len * bt;
    // right-hand normal of the travel direction (ux, uz) is (-uz, ux)
    out.lateral = ((x - px) * -uz + (z - pz) * ux) / len;
    out.dist = Math.sqrt(best);
    out.i = bi;
    return out;
  }
}

/**
 * Progress of one racer along a route. `u` is the unwrapped arclength position (negative on the
 * grid, laps * length at the finish); it follows the car continuously through a windowed
 * projection, so driving backwards lowers it and cutting across the infield does not advance it.
 * `best` is its monotonic maximum ("metres raced"): laps and checkpoints are derived from `best`,
 * so crossing the line backwards and forwards again never counts twice.
 */
export class Progress {
  constructor(geom, laps) {
    this.geom = geom;
    this.laps = geom.closed ? Math.max(1, laps | 0) : 1;
    this.total = geom.raceLength * this.laps;
    this._p = { s: 0, lateral: 0, dist: 0, i: 0 };
    this.reset(geom.x[0], geom.z[0]);
  }

  /**
   * Place on the route (grid slot or rescue point) without counting progress. `sHint` (arclength
   * near the place) keeps the projection on the right stretch where the route passes itself.
   */
  reset(x, z, keepProgress = false, sHint = null) {
    const g = this.geom;
    if (sHint != null) g.project(x, z, sHint, this._p, 70, 70);
    else g.project(x, z, null, this._p);
    let s = this._p.s;
    if (keepProgress) {
      // stay on the current lap: choose the unwrapped value nearest to the old one
      let u = s;
      if (g.closed) {
        u = Math.floor(this.u / g.length) * g.length + s;
        if (u - this.u > g.length / 2) u -= g.length;
        else if (this.u - u > g.length / 2) u += g.length;
      }
      this.u = u;
    } else {
      if (g.closed && s > g.length / 2) s -= g.length; // grid slots sit just behind the line
      this.u = s;
      this.best = Math.min(s, 0);
      this.lap = 0; // completed laps
      this.nextCp = 1; // next checkpoint index within the lap (0 = start line)
      this.cpCount = 0; // checkpoints passed in total
      this.finished = false;
      this.finishTime = 0;
      this.lapStart = 0;
      this.lapTimes = [];
      this.bestLap = Infinity;
      this.lastSplit = 0;
      this.backwards = 0; // metres currently behind `best`
    }
    this.s = g.wrap(this.u);
    this.lateral = this._p.lateral;
    this.dist = this._p.dist;
    this.off = this._p.dist - g.hw[this._p.i];
    return this;
  }

  /** Follow the car. Returns a mask of EV_LAP | EV_CHECKPOINT | EV_FINISH that happened. */
  update(x, z, time) {
    const g = this.geom;
    const p = g.project(x, z, this.s, this._p);
    let ev = 0;
    let d = g.closed ? g.delta(this.s, p.s) : p.s - this.u;
    this.lateral = p.lateral;
    this.dist = p.dist;
    this.off = p.dist - g.hw[p.i]; // metres beyond the corridor edge (negative inside)
    // far outside the corridor nothing counts forwards: a shortcut across the infield is not progress
    // (the race rescues such a racer back to where it left the route)
    if (this.off > OFF_HOLD && d > 0) d = 0;
    this.u += d;
    this.s = g.wrap(this.u);
    if (this.u > this.best) this.best = this.u;
    this.backwards = this.best - this.u;
    if (this.finished) return 0;

    const L = g.length;
    const cps = g.checkpointS;
    // checkpoints of the current lap, in order
    while (this.nextCp < cps.length && this.best >= this.lap * L + cps[this.nextCp]) {
      this.nextCp++;
      this.cpCount++;
      this.lastSplit = time - this.lapStart;
      ev |= EV_CHECKPOINT;
    }
    const lapEnd = g.closed ? (this.lap + 1) * L : g.raceLength;
    if (this.best >= lapEnd && this.nextCp >= cps.length) {
      const lt = time - this.lapStart;
      this.lapTimes.push(lt);
      if (lt < this.bestLap) this.bestLap = lt;
      this.lapStart = time;
      this.lap++;
      this.nextCp = 1;
      this.cpCount++;
      ev |= EV_LAP;
      if (this.lap >= this.laps) {
        this.finished = true;
        this.finishTime = time;
        ev |= EV_FINISH;
      }
    }
    return ev;
  }
}

/** 1-based positions: finishers by time, then everyone else by distance raced. Mutates `pos`. */
export function rankRacers(list, scratch = []) {
  scratch.length = 0;
  for (let i = 0; i < list.length; i++) scratch.push(list[i]);
  scratch.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return a.time - b.time;
    return (b.u ?? b.s) - (a.u ?? a.s);
  });
  for (let i = 0; i < scratch.length; i++) scratch[i].pos = i + 1;
  return scratch;
}

/**
 * Target speed (m/s) per vertex: v = sqrt(aLat / |k|) capped at vMax, then a backward pass so the
 * car can brake in time (aBrake) and a forward pass limited by aAccel.
 */
export function speedProfile(geom, { vMax = 60, aLat = 11, aBrake = 9, aAccel = 6, out = null } = {}) {
  const m = geom.m;
  const v = out && out.length === m ? out : new Float32Array(m);
  const k = geom.k;
  for (let i = 0; i < m; i++) {
    // curvature smoothed over neighbours so a single kinked vertex does not stop the car
    const a = Math.abs(k[i]);
    const b = Math.abs(k[Math.max(0, i - 1)]);
    const c = Math.abs(k[Math.min(m - 1, i + 1)]);
    const kk = Math.max(a * 0.5 + (b + c) * 0.25, 1e-4);
    v[i] = Math.min(vMax, Math.sqrt(aLat / kk));
  }
  const passes = geom.closed ? 2 : 1;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = m - 2; i >= 0; i--) {
      const ds = geom.cum[i + 1] - geom.cum[i];
      const lim = Math.sqrt(v[i + 1] * v[i + 1] + 2 * aBrake * ds);
      if (v[i] > lim) v[i] = lim;
    }
    if (geom.closed) v[m - 1] = Math.min(v[m - 1], v[0]);
    for (let i = 1; i < m; i++) {
      const ds = geom.cum[i] - geom.cum[i - 1];
      const lim = Math.sqrt(v[i - 1] * v[i - 1] + 2 * aAccel * ds);
      if (v[i] > lim) v[i] = lim;
    }
    if (geom.closed) v[0] = Math.min(v[0], v[m - 1]);
  }
  return v;
}

/** "1:23.45" */
export function formatTime(t) {
  if (!(t >= 0) || !Number.isFinite(t)) return '-:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

export const CUP_POINTS = [15, 12, 10, 8, 6, 4, 2, 1];
