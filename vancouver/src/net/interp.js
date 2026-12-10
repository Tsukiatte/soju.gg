// Snapshot interpolation for remote cars. Pure maths, no three, no allocations per frame.
//
//   const buf = new SnapshotBuffer();
//   buf.push(state, recvMs)                 // state from protocol.unpackState, recvMs = performance.now()
//   const mode = buf.sample(nowMs, out)     // out = makePose(); returns MODE.*
//
// Remote clocks are never trusted or synchronised: each buffer maps the sender's timestamps onto the
// local clock with the smallest "receive time - send time" seen recently (= the fastest network path),
// so jitter delays individual packets but not the timeline. The car is then rendered `delayMs` in the
// past (two snapshots at 15 Hz are 67 ms apart, so 120 ms survives one lost packet):
//   * between two snapshots  -> cubic Hermite on position (uses both velocities), slerp on rotation
//   * past the newest one    -> short extrapolation on the last velocity, capped at maxExtrapolateMs
//   * nothing for staleMs    -> MODE.STALE (caller hides the car)
// Smoother hides the small jumps that happen when extrapolation is corrected by a late packet: it
// keeps an error offset that decays exponentially instead of popping (zero lag in steady state).

export const MODE = Object.freeze({ NONE: 0, INTERP: 1, EXTRAP: 2, STALE: 3 });

const CAPACITY = 24; // 1.6 s at 15 Hz
const OFFSET_DRIFT_MS = 0.35; // how fast the clock mapping may creep up per packet (tracks clock drift)
const RESET_GAP_MS = 5000; // timestamp jumps larger than this restart the stream
const MAX_INTERP_GAP_MS = 600; // do not interpolate across longer gaps (snap to the newer snapshot)

export function makePose() {
  return {
    px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, steer: 0, flags: 0, car: 255, color: 0, mode: 0,
  };
}

function makeSnap() {
  const s = makePose();
  s.t = 0; // sender time, unwrapped, ms
  return s;
}

export class SnapshotBuffer {
  constructor(opts = {}) {
    this.delayMs = opts.delayMs ?? 120;
    this.maxExtrapolateMs = opts.maxExtrapolateMs ?? 250;
    this.staleMs = opts.staleMs ?? 4000;
    this.snapDistance = opts.snapDistance ?? 12;
    this._snaps = Array.from({ length: CAPACITY }, makeSnap);
    this._head = 0; // index of the newest snapshot
    this.count = 0;
    this._lastSeq = 0;
    this._lastT32 = 0;
    this._time = 0; // unwrapped sender time of the newest snapshot
    this._offset = 0; // local = sender + offset
    this.received = 0;
    this.dropped = 0; // duplicates / out of order
    this.lastRecvMs = 0;
  }

  reset() {
    this.count = 0;
  }

  /** Add a decoded state packet. Returns false when it was a duplicate or older than the newest. */
  push(s, recvMs) {
    if (this.count > 0) {
      const dSeq = ((s.seq - this._lastSeq) << 16) >> 16; // signed 16-bit difference
      const dT = (s.t - this._lastT32) | 0; // signed 32-bit difference
      if (dT < -RESET_GAP_MS || dT > RESET_GAP_MS || dSeq < -2000) {
        this.count = 0; // sender restarted or lied about time: start over
      } else if (dSeq <= 0 || dT <= 0) {
        this.dropped++;
        return false;
      } else {
        this._time += dT;
      }
    }
    if (this.count === 0) {
      this._time = 0;
      this._offset = recvMs;
    } else {
      const sample = recvMs - this._time;
      if (sample < this._offset) this._offset = sample;
      else this._offset += Math.min(sample - this._offset, OFFSET_DRIFT_MS);
    }
    this._lastSeq = s.seq;
    this._lastT32 = s.t;
    this._head = (this._head + 1) % CAPACITY;
    const d = this._snaps[this._head];
    d.t = this._time;
    d.px = s.px; d.py = s.py; d.pz = s.pz;
    d.qx = s.qx; d.qy = s.qy; d.qz = s.qz; d.qw = s.qw;
    d.vx = s.vx; d.vy = s.vy; d.vz = s.vz;
    d.wx = s.wx; d.wy = s.wy; d.wz = s.wz;
    d.steer = s.steer; d.flags = s.flags; d.car = s.car; d.color = s.color;
    if (this.count < CAPACITY) this.count++;
    this.received++;
    this.lastRecvMs = recvMs;
    return true;
  }

  /** Newest snapshot (or null). */
  latest() {
    return this.count ? this._snaps[this._head] : null;
  }

  /** Pose at local time nowMs - delayMs. Writes `out`, returns out.mode. */
  sample(nowMs, out) {
    if (this.count === 0) {
      out.mode = MODE.NONE;
      return out.mode;
    }
    const newest = this._snaps[this._head];
    const rt = nowMs - this.delayMs - this._offset; // render time on the sender's timeline
    if (rt >= newest.t) {
      const over = rt - newest.t;
      if (nowMs - this.lastRecvMs > this.staleMs) {
        copyPose(newest, out);
        out.mode = MODE.STALE;
        return out.mode;
      }
      extrapolate(newest, Math.min(over, this.maxExtrapolateMs) / 1000, out);
      out.mode = over < 1 ? MODE.INTERP : MODE.EXTRAP;
      return out.mode;
    }
    // find the pair (a older, b newer) around rt, walking back from the newest
    let b = newest;
    let a = null;
    for (let i = 1; i < this.count; i++) {
      const s = this._snaps[(this._head - i + CAPACITY) % CAPACITY];
      if (s.t <= rt) {
        a = s;
        break;
      }
      b = s;
    }
    if (!a) {
      copyPose(b, out); // rt is older than everything we have: show the oldest
      out.mode = MODE.INTERP;
      return out.mode;
    }
    const span = b.t - a.t;
    const dx = b.px - a.px;
    const dy = b.py - a.py;
    const dz = b.pz - a.pz;
    if (span > MAX_INTERP_GAP_MS || dx * dx + dy * dy + dz * dz > this.snapDistance * this.snapDistance) {
      copyPose(b, out); // teleport / long gap: no sliding across the map
      out.mode = MODE.INTERP;
      return out.mode;
    }
    const u = (rt - a.t) / span;
    const h = span / 1000;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = (u3 - 2 * u2 + u) * h;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = (u3 - u2) * h;
    out.px = h00 * a.px + h10 * a.vx + h01 * b.px + h11 * b.vx;
    out.py = h00 * a.py + h10 * a.vy + h01 * b.py + h11 * b.vy;
    out.pz = h00 * a.pz + h10 * a.vz + h01 * b.pz + h11 * b.vz;
    out.vx = a.vx + (b.vx - a.vx) * u;
    out.vy = a.vy + (b.vy - a.vy) * u;
    out.vz = a.vz + (b.vz - a.vz) * u;
    out.wx = a.wx + (b.wx - a.wx) * u;
    out.wy = a.wy + (b.wy - a.wy) * u;
    out.wz = a.wz + (b.wz - a.wz) * u;
    slerp(a, b, u, out);
    out.steer = a.steer + (b.steer - a.steer) * u;
    const near = u < 0.5 ? a : b;
    out.flags = near.flags;
    out.car = b.car;
    out.color = b.color;
    out.mode = MODE.INTERP;
    return out.mode;
  }
}

function copyPose(s, out) {
  out.px = s.px; out.py = s.py; out.pz = s.pz;
  out.qx = s.qx; out.qy = s.qy; out.qz = s.qz; out.qw = s.qw;
  out.vx = s.vx; out.vy = s.vy; out.vz = s.vz;
  out.wx = s.wx; out.wy = s.wy; out.wz = s.wz;
  out.steer = s.steer; out.flags = s.flags; out.car = s.car; out.color = s.color;
}

/** Coast for `sec` seconds on the snapshot's linear and angular velocity. */
function extrapolate(s, sec, out) {
  copyPose(s, out);
  if (sec <= 0) return;
  out.px += s.vx * sec;
  out.py += s.vy * sec;
  out.pz += s.vz * sec;
  // rotate by the world-space angular velocity: q' = dq * q, dq = (axis * sin(a/2), cos(a/2))
  const wl = Math.hypot(s.wx, s.wy, s.wz);
  const ang = wl * sec;
  if (ang > 1e-5) {
    const k = Math.sin(ang * 0.5) / wl;
    const ax = s.wx * k;
    const ay = s.wy * k;
    const az = s.wz * k;
    const aw = Math.cos(ang * 0.5);
    out.qx = aw * s.qx + ax * s.qw + ay * s.qz - az * s.qy;
    out.qy = aw * s.qy - ax * s.qz + ay * s.qw + az * s.qx;
    out.qz = aw * s.qz + ax * s.qy - ay * s.qx + az * s.qw;
    out.qw = aw * s.qw - ax * s.qx - ay * s.qy - az * s.qz;
  }
}

function slerp(a, b, u, out) {
  let bx = b.qx;
  let by = b.qy;
  let bz = b.qz;
  let bw = b.qw;
  let cos = a.qx * bx + a.qy * by + a.qz * bz + a.qw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let ka = 1 - u;
  let kb = u;
  if (cos < 0.9995) {
    const th = Math.acos(cos);
    const sin = Math.sin(th);
    ka = Math.sin((1 - u) * th) / sin;
    kb = Math.sin(u * th) / sin;
  }
  const x = a.qx * ka + bx * kb;
  const y = a.qy * ka + by * kb;
  const z = a.qz * ka + bz * kb;
  const w = a.qw * ka + bw * kb;
  const n = 1 / Math.hypot(x, y, z, w);
  out.qx = x * n; out.qy = y * n; out.qz = z * n; out.qw = w * n;
}

/**
 * Blends away discontinuities of a sampled pose. Call apply(pose, dt) every frame with the pose
 * from SnapshotBuffer.sample; pose.px/py/pz are replaced by the smoothed position.
 */
export class Smoother {
  constructor(opts = {}) {
    this.rate = opts.rate ?? 9; // 1/s: an error halves every ~77 ms
    this.snapDistance = opts.snapDistance ?? 12;
    this.jumpThreshold = opts.jumpThreshold ?? 0.06; // metres per frame that count as a discontinuity
    this._has = false;
    this._tx = 0; this._ty = 0; this._tz = 0; // last raw target
    this._vx = 0; this._vy = 0; this._vz = 0; // its velocity
    this.ex = 0; this.ey = 0; this.ez = 0; // error offset still being blended out
  }

  reset() {
    this._has = false;
    this.ex = this.ey = this.ez = 0;
  }

  apply(pose, dt) {
    if (this._has) {
      // where the previous target would be now if it had moved continuously
      const jx = this._tx + this._vx * dt - pose.px;
      const jy = this._ty + this._vy * dt - pose.py;
      const jz = this._tz + this._vz * dt - pose.pz;
      const j2 = jx * jx + jy * jy + jz * jz;
      if (j2 > this.snapDistance * this.snapDistance) {
        this.ex = this.ey = this.ez = 0; // teleport: show it immediately
      } else if (j2 > this.jumpThreshold * this.jumpThreshold) {
        this.ex += jx;
        this.ey += jy;
        this.ez += jz;
        const e2 = this.ex * this.ex + this.ey * this.ey + this.ez * this.ez;
        if (e2 > this.snapDistance * this.snapDistance) this.ex = this.ey = this.ez = 0;
      }
    }
    this._has = true;
    this._tx = pose.px; this._ty = pose.py; this._tz = pose.pz;
    this._vx = pose.vx; this._vy = pose.vy; this._vz = pose.vz;
    const k = Math.exp(-this.rate * dt);
    this.ex *= k; this.ey *= k; this.ez *= k;
    pose.px += this.ex;
    pose.py += this.ey;
    pose.pz += this.ez;
  }
}
