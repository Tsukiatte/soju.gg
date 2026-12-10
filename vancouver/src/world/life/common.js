// Shared helpers for the ambient-life subsystems: hashing, easing, and Path (a densified polyline in
// world metres built from lat/lon waypoints, sampled by arc length without allocating).
//
// Public surface: TAU, hash1, hash2i, smooth, clamp01, shuttle(), Path.
import { llToXZ } from '../../core/geo.js';

export const TAU = Math.PI * 2;

/** integer -> [0, 1), deterministic */
export function hash1(n) {
  let h = Math.imul(n | 0, 374761393) + 1013904223;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** two integers -> [0, 1) */
export function hash2i(a, b) {
  return hash1(Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663));
}
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export function smooth(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

const _ll = { x: 0, z: 0 };

/**
 * Polyline path in world metres. `pts` = [[lat, lon, alt?], ...].
 * opts: closed (loop), step (Catmull-Rom resample spacing in metres; 0 = keep the raw polyline).
 */
export class Path {
  constructor(pts, opts = {}) {
    const closed = !!opts.closed;
    const cx = [];
    const cy = [];
    const cz = [];
    for (const p of pts) {
      llToXZ(p[1], p[0], _ll);
      cx.push(_ll.x);
      cz.push(_ll.z);
      cy.push(p[2] || 0);
    }
    this._build(cx, cy, cz, closed, opts.step || 0);
  }

  /** Build from world-space arrays (used for derived paths such as offset loops). */
  static fromXZ(xs, zs, opts = {}) {
    const p = Object.create(Path.prototype);
    p._build(xs.slice(), xs.map(() => 0), zs.slice(), !!opts.closed, opts.step || 0);
    return p;
  }

  _build(cx, cy, cz, closed, step) {
    const n = cx.length;
    const X = [];
    const Y = [];
    const Z = [];
    const at = (a, i) => (closed ? a[((i % n) + n) % n] : a[i < 0 ? 0 : i >= n ? n - 1 : i]);
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const x1 = at(cx, i), z1 = at(cz, i), x2 = at(cx, i + 1), z2 = at(cz, i + 1);
      const len = Math.hypot(x2 - x1, z2 - z1);
      const k = step > 0 ? Math.max(1, Math.ceil(len / step)) : 1;
      for (let j = 0; j < k; j++) {
        const t = j / k;
        if (step > 0) {
          const t2 = t * t, t3 = t2 * t;
          const cr = (a) => {
            const p0 = at(a, i - 1), p1 = at(a, i), p2 = at(a, i + 1), p3 = at(a, i + 2);
            return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
          };
          X.push(cr(cx));
          Y.push(cr(cy));
          Z.push(cr(cz));
        } else {
          X.push(x1 + (x2 - x1) * t);
          Y.push(at(cy, i) + (at(cy, i + 1) - at(cy, i)) * t);
          Z.push(z1 + (z2 - z1) * t);
        }
      }
    }
    if (closed) {
      X.push(X[0]);
      Y.push(Y[0]);
      Z.push(Z[0]);
    } else {
      X.push(cx[n - 1]);
      Y.push(cy[n - 1]);
      Z.push(cz[n - 1]);
    }
    const m = X.length;
    this.x = new Float64Array(X);
    this.y = new Float32Array(Y);
    this.z = new Float64Array(Z);
    this.cum = new Float64Array(m);
    for (let i = 1; i < m; i++) this.cum[i] = this.cum[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
    this.length = this.cum[m - 1];
    this.closed = closed;
    this.count = m;
  }

  /** Position at arc length s (wrapped when closed, clamped otherwise). Writes out.x / out.y / out.z. */
  posAt(s, out) {
    const L = this.length;
    if (this.closed) {
      s %= L;
      if (s < 0) s += L;
    } else if (s <= 0) {
      out.x = this.x[0];
      out.y = this.y[0];
      out.z = this.z[0];
      return out;
    } else if (s >= L) {
      const e = this.count - 1;
      out.x = this.x[e];
      out.y = this.y[e];
      out.z = this.z[e];
      return out;
    }
    let lo = 0;
    let hi = this.count - 1;
    const cum = this.cum;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const d = cum[hi] - cum[lo];
    const f = d > 1e-9 ? (s - cum[lo]) / d : 0;
    out.x = this.x[lo] + (this.x[hi] - this.x[lo]) * f;
    out.y = this.y[lo] + (this.y[hi] - this.y[lo]) * f;
    out.z = this.z[lo] + (this.z[hi] - this.z[lo]) * f;
    return out;
  }

  /** Position + compass yaw of travel (towards increasing s), yaw smoothed over +-h metres. */
  sample(s, out, h = 8) {
    this.posAt(s - h, _a);
    this.posAt(s + h, _b);
    this.posAt(s, out);
    const dx = _b.x - _a.x;
    const dz = _b.z - _a.z;
    if (dx * dx + dz * dz > 1e-6) out.yaw = Math.atan2(dx, -dz);
    else if (out.yaw === undefined) out.yaw = 0;
    return out;
  }
}
const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };

/**
 * There-and-back shuttle with trapezoidal speed profile and dwell at both ends. Pure function of time.
 * Writes out.s (arc length), out.v (signed speed, + = towards the far end), out.dock (0 moving, 1 at A, 2 at B),
 * out.dwell (0..1 progress through the current dwell).
 */
export function shuttle(t, length, speed, accel, dwellA, dwellB, out) {
  const ta = speed / accel;
  const da = (speed * speed) / (2 * accel);
  let T;
  let vmax = speed;
  let tAcc = ta;
  if (2 * da >= length) {
    // never reaches cruise speed
    tAcc = Math.sqrt(length / accel);
    vmax = accel * tAcc;
    T = 2 * tAcc;
  } else {
    T = (length - 2 * da) / speed + 2 * ta;
  }
  const period = 2 * T + dwellA + dwellB;
  let u = t % period;
  if (u < 0) u += period;
  let tau;
  let dir;
  if (u < T) {
    tau = u;
    dir = 1;
  } else if (u < T + dwellB) {
    out.s = length;
    out.v = 0;
    out.dock = 2;
    out.dwell = (u - T) / dwellB;
    return out;
  } else if (u < 2 * T + dwellB) {
    tau = u - T - dwellB;
    dir = -1;
  } else {
    out.s = 0;
    out.v = 0;
    out.dock = 1;
    out.dwell = (u - 2 * T - dwellB) / dwellA;
    return out;
  }
  let s;
  let v;
  if (tau < tAcc) {
    s = 0.5 * accel * tau * tau;
    v = accel * tau;
  } else if (tau > T - tAcc) {
    const r = T - tau;
    s = length - 0.5 * accel * r * r;
    v = accel * r;
  } else {
    s = 0.5 * accel * tAcc * tAcc + vmax * (tau - tAcc);
    v = vmax;
  }
  out.s = dir > 0 ? s : length - s;
  out.v = v * dir;
  out.dock = 0;
  out.dwell = 0;
  return out;
}
