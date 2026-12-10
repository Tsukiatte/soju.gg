// Drift boost: a drift held at an angle charges through three levels (sparks yellow -> orange ->
// red); letting the drift go pays out a boost of 0.6 / 1.0 / 1.45 s (DRIFT.BOOST_SECONDS). Hitting a wall or spinning
// loses the charge. Pure module (no three, no DOM).
//
// Public surface:
//   DRIFT                                tuning constants (angles in rad, seconds, m/s, m/s^2)
//   createDriftState() -> state          { active, charge, level, grace, payout, time }
//   stepDrift(state, input, dt) -> null | 'start' | 'level' | 'end' | 'lost'
//       input: { drifting, driftAngle, speed, onGround, lost, locked }   (lost = wall hit / spin this step;
//       locked = the vehicle runs its own drift state machine, so 'drifting' alone decides)
//       'end' sets state.payout to the level released (0 = let go before level 1, no boost)
//   driftLevelFor(charge) -> 0..3        driftProgress(state) -> 0..1 towards the next level
//   vehicleCharge(charge) -> seconds     the same charge on the scale of Vehicle.driftCharge
//   createDriftBoost(hooks) -> manager   multi-vehicle manager, see below
//
// Manager (used by src/race/items.js for the player, every AI racer and, with the setting
// 'arcadeDrift', the player in free roam):
//   m.track(key, vehicle, info)          info: { isPlayer, racer }      m.untrack(key)   m.clear()
//   m.markLost(key)                      wall hit / item hit: drop the charge at the next update
//   m.update(dt, enabledFn?)             enabledFn(entry) -> bool (default: always)
//   m.stateOf(key) -> state | undefined
//   hooks: { onDrift(entry, state:'start'|'level'|'end', level, lost), onBoost(entry, level, seconds, accel),
//            sparks(entry, level, dt) }  all optional
//
// Real Vehicles (src/vehicle/vehicle.js) in 'arcade' handling have their own handbrake drift with a
// slower charge. For those the manager treats vehicle.drifting as the truth (entry.synced = true) and
// writes its own charge back into vehicle.driftCharge every update, so vehicle.driftLevel (which the
// fx system polls for the spark colour) always shows the level this module will pay out.

export const DRIFT = {
  MIN_ANGLE: 0.12, // rad (7 deg): body slip that counts as a drift
  REF_ANGLE: 0.4, // rad (23 deg): charging at full rate from here on
  SPIN_ANGLE: 1.3, // rad (75 deg): beyond this the car has spun, charge lost
  MIN_SPEED: 9, // m/s
  RATE_MIN: 0.65, // charge per second at MIN_ANGLE
  RATE_MAX: 1.3, // charge per second at REF_ANGLE and above
  LEVEL_AT: [0.5, 1.15, 1.9], // charge needed for level 1 / 2 / 3
  BOOST_SECONDS: [0, 0.6, 1.0, 1.45],
  // m/s^2 handed to vehicle.boost(accel, seconds). Tuned with tools/sim_drift.mjs (real Vehicle, sport class,
  // 90 degree corner, drift + boost against the grip line): level 3 gains 0.79 s on a 30 m radius and 0.34 s
  // on a 40 m radius, level 2 0.63 s on 22 m. (Before: 2.0 s at 5.5 m/s^2 for level 3 = 1.03 / 0.64 s.)
  BOOST_ACCEL: [0, 4.5, 4.8, 5.2],
  GRACE: 0.18, // s the drift may drop out (bump, steering flick) before it counts as released
  WALL_SPEED_DROP: 7, // m/s lost within one update = hit something (used for AI cars)
  COLORS: [0xffffff, 0xffd23a, 0xff7a1a, 0xff2d2d], // spark colour per level (contract C.4)
  VEHICLE_LEVEL_AT: [0.8, 1.7, 2.8], // s: ARC_DRIFT_LEVELS of src/vehicle/vehicle.js (see vehicleCharge)
};

export function createDriftState() {
  return { active: false, charge: 0, level: 0, grace: 0, payout: 0, time: 0 };
}

export function driftLevelFor(charge) {
  const L = DRIFT.LEVEL_AT;
  return charge >= L[2] ? 3 : charge >= L[1] ? 2 : charge >= L[0] ? 1 : 0;
}

/** This module's charge expressed on the Vehicle's own driftCharge scale (same level boundaries). */
export function vehicleCharge(charge) {
  const A = DRIFT.LEVEL_AT;
  const B = DRIFT.VEHICLE_LEVEL_AT;
  let a0 = 0;
  let b0 = 0;
  for (let i = 0; i < 3; i++) {
    if (charge < A[i]) return b0 + ((charge - a0) / (A[i] - a0)) * (B[i] - b0);
    a0 = A[i];
    b0 = B[i];
  }
  return b0 + (charge - a0);
}

/** 0..1 progress from the current level to the next one (1 at level 3). */
export function driftProgress(st) {
  const L = DRIFT.LEVEL_AT;
  if (st.level >= 3) return 1;
  const lo = st.level === 0 ? 0 : L[st.level - 1];
  return Math.min(1, Math.max(0, (st.charge - lo) / (L[st.level] - lo)));
}

function reset(st) {
  st.active = false;
  st.charge = 0;
  st.level = 0;
  st.grace = 0;
  st.time = 0;
}

/** Advance one drift state machine. Returns at most one event per call. */
export function stepDrift(st, inp, dt) {
  const D = DRIFT;
  const ang = Math.abs(inp.driftAngle || 0);
  const speed = Math.abs(inp.speed || 0);
  const spun = ang >= D.SPIN_ANGLE;
  if (inp.lost || (st.active && spun)) {
    if (!st.active) return null;
    reset(st);
    st.payout = 0;
    return 'lost';
  }
  const locked = !!inp.locked;
  const qualifies = !!inp.drifting && !spun && (locked || (ang >= D.MIN_ANGLE && speed >= D.MIN_SPEED && inp.onGround !== false));
  if (!st.active) {
    if (!qualifies) return null;
    reset(st);
    st.active = true;
    st.payout = 0;
    return 'start';
  }
  st.time += dt;
  if (qualifies) {
    st.grace = 0;
    const f = Math.min(1, Math.max(0, (ang - D.MIN_ANGLE) / (D.REF_ANGLE - D.MIN_ANGLE)));
    st.charge += (D.RATE_MIN + (D.RATE_MAX - D.RATE_MIN) * f) * dt;
    const lvl = driftLevelFor(st.charge);
    if (lvl > st.level) {
      st.level = lvl;
      return 'level';
    }
    return null;
  }
  st.grace += dt;
  if (!locked && st.grace < D.GRACE && speed >= D.MIN_SPEED * 0.6) return null;
  const level = st.level;
  reset(st);
  st.payout = level;
  return 'end';
}

/** Multi-vehicle manager: reads vehicle.drifting / driftAngle / speed, calls vehicle.boost on release. */
export function createDriftBoost(hooks = {}) {
  const entries = new Map();
  const _inp = { drifting: false, driftAngle: 0, speed: 0, onGround: true, lost: false, locked: false };

  function track(key, vehicle, info = {}) {
    let e = entries.get(key);
    if (e && e.vehicle === vehicle) {
      e.isPlayer = !!info.isPlayer;
      e.racer = info.racer || null;
      return e;
    }
    e = {
      key, vehicle, isPlayer: !!info.isPlayer, racer: info.racer || null,
      state: createDriftState(), lost: false, lastSpeed: Math.abs(vehicle.speed || 0), synced: false,
    };
    entries.set(key, e);
    return e;
  }

  function end(e, lost) {
    if (e.state.active) {
      e.state.active = false;
      e.state.charge = 0;
      e.state.level = 0;
      hooks.onDrift?.(e, 'end', 0, lost);
    }
  }

  return {
    entries,
    track,
    untrack(key) {
      const e = entries.get(key);
      if (e) end(e, true);
      entries.delete(key);
    },
    clear() {
      for (const e of entries.values()) end(e, true);
      entries.clear();
    },
    markLost(key) {
      const e = entries.get(key);
      if (e) e.lost = true;
    },
    stateOf(key) {
      return entries.get(key)?.state;
    },
    update(dt, enabledFn) {
      if (!(dt > 0)) return;
      for (const e of entries.values()) {
        const v = e.vehicle;
        const speed = Math.abs(v.speed || 0);
        if (enabledFn && !enabledFn(e)) {
          end(e, true);
          e.lastSpeed = speed;
          e.lost = false;
          continue;
        }
        // an AI car has no collision event: a sudden loss of speed means it hit something
        const crashed = e.state.active && e.lastSpeed - speed > DRIFT.WALL_SPEED_DROP;
        e.lastSpeed = speed;
        const own = v.handling === 'arcade' && typeof v.driftCharge === 'number';
        e.synced = own;
        _inp.drifting = v.drifting;
        _inp.driftAngle = v.driftAngle;
        _inp.speed = speed;
        _inp.onGround = v.onGround;
        _inp.lost = e.lost || crashed;
        _inp.locked = own;
        const ev = stepDrift(e.state, _inp, dt);
        e.lost = false;
        if (own && (e.state.active || ev === 'lost')) v.driftCharge = vehicleCharge(e.state.charge);
        if (ev === 'start') hooks.onDrift?.(e, 'start', 0, false);
        else if (ev === 'level') hooks.onDrift?.(e, 'level', e.state.level, false);
        else if (ev === 'lost') hooks.onDrift?.(e, 'end', 0, true);
        else if (ev === 'end') {
          const level = e.state.payout;
          if (level > 0) {
            const seconds = DRIFT.BOOST_SECONDS[level];
            const accel = DRIFT.BOOST_ACCEL[level];
            v.boost?.(accel, seconds);
            hooks.onBoost?.(e, level, seconds, accel);
          }
          hooks.onDrift?.(e, 'end', level, false);
        }
        if (e.state.active && hooks.sparks) hooks.sparks(e, e.state.level, dt);
      }
    },
  };
}
