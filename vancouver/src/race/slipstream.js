// Slipstream: sitting in the wake of another racer (within ~12 m behind, roughly in line and
// heading the same way) for 1.5 s builds a draft that fires a boost. Pure module (no three, no DOM).
//
// Public surface:
//   SLIP                                           tuning constants
//   wakeStrength(follower, leader) -> 0..1          geometry test; both are { x, z, yaw, speed, halfLen? }
//   createSlipstream(hooks) -> manager
//       m.update(dt, cars)       cars: [{ key, x, z, yaw, speed, halfLen, local, eligible }]
//                                 local = simulate the charge for this car (not a remote player)
//       m.chargeOf(key) -> 0..1   m.leaderOf(key) -> key | null   m.clear()
//       hooks: { onCharge(key, charge, strength, leaderKey), onBoost(key, seconds, accel, leaderKey) }
//
// Yaw convention: compass radians, forward = (sin yaw, -cos yaw) in (x, z).

export const SLIP = {
  MAX_GAP: 12, // m between the leader's rear bumper and the follower's nose
  MIN_ALONG: 2.0, // m centre to centre: closer than this is side by side, not a wake
  HALF_WIDTH: 1.3, // m half width of the wake at the leader's bumper
  WIDEN: 0.08, // m of extra half width per metre behind
  MAX_HEADING: 0.6, // rad heading difference
  MIN_SPEED: 15, // m/s for both cars (54 km/h)
  CHARGE_TIME: 1.5, // s in a full-strength wake to fill the draft
  DECAY: 1.6, // charge lost per second outside a wake
  BOOST_SECONDS: 1.4,
  BOOST_ACCEL: 4,
  REARM: 0.25, // charge kept after a boost (staying in the wake refills sooner)
  DEFAULT_HALF_LEN: 2.25,
};

/** How strongly `f` sits in the wake of `l` (0 = not at all, 1 = right behind, close). */
export function wakeStrength(f, l) {
  const S = SLIP;
  if (!(Math.abs(f.speed) >= S.MIN_SPEED) || !(Math.abs(l.speed) >= S.MIN_SPEED)) return 0;
  let dyaw = Math.abs(f.yaw - l.yaw) % (2 * Math.PI);
  if (dyaw > Math.PI) dyaw = 2 * Math.PI - dyaw;
  if (dyaw > S.MAX_HEADING) return 0;
  const fx = Math.sin(l.yaw);
  const fz = -Math.cos(l.yaw);
  const dx = f.x - l.x;
  const dz = f.z - l.z;
  const along = -(dx * fx + dz * fz); // metres behind the leader's centre
  if (along < S.MIN_ALONG) return 0;
  const gap = along - (l.halfLen ?? S.DEFAULT_HALF_LEN) - (f.halfLen ?? S.DEFAULT_HALF_LEN);
  if (gap > S.MAX_GAP) return 0;
  const lat = Math.abs(dx * -fz + dz * fx); // metres sideways (right = (cos yaw, sin yaw) = (-fz, fx))
  const half = S.HALF_WIDTH + S.WIDEN * along;
  if (lat > half) return 0;
  const centre = 1 - 0.5 * (lat / half); // 1 on the axis, 0.5 at the edge of the wake
  const near = 1 - 0.4 * Math.max(0, gap) / S.MAX_GAP; // 1 on the bumper, 0.6 at the far end
  return centre * near;
}

export function createSlipstream(hooks = {}) {
  const charge = new Map();
  const leader = new Map();
  return {
    chargeOf: (key) => charge.get(key) || 0,
    leaderOf: (key) => leader.get(key) ?? null,
    clear() {
      charge.clear();
      leader.clear();
    },
    update(dt, cars) {
      if (!(dt > 0)) return;
      for (let i = 0; i < cars.length; i++) {
        const f = cars[i];
        if (!f.local) continue;
        let best = 0;
        let bestKey = null;
        if (f.eligible !== false) {
          for (let j = 0; j < cars.length; j++) {
            if (j === i || cars[j].eligible === false) continue;
            const s = wakeStrength(f, cars[j]);
            if (s > best) {
              best = s;
              bestKey = cars[j].key;
            }
          }
        }
        let c = charge.get(f.key) || 0;
        if (best > 0) c += (best * dt) / SLIP.CHARGE_TIME;
        else c = Math.max(0, c - SLIP.DECAY * dt);
        if (c >= 1) {
          c = SLIP.REARM;
          hooks.onBoost?.(f.key, SLIP.BOOST_SECONDS, SLIP.BOOST_ACCEL, bestKey);
        }
        charge.set(f.key, c);
        leader.set(f.key, bestKey);
        hooks.onCharge?.(f.key, c, best, bestKey);
      }
    },
  };
}
