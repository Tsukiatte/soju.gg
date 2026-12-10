// Stand-in race for developing and testing the race items WITHOUT src/race/race.js and
// src/vehicle/vehicle.js (agent race-items; dev/test only, nothing in the game imports this).
//
//   makeLoopRoute(cx, cz, opts) -> route      a rounded-rectangle circuit in the C.1 route format
//   createStandInRace(game, opts) -> race     object with the C.2 fields (routes, state, route, laps, time,
//       racers, sample, project, hit, start, abort, plugins) driven by simple kinematic box cars;
//       race.step(dt) advances it. Pure logic: also used headless by tools/test_items.mjs.
//   startSandbox(game, opts) -> Promise<sandbox>   browser only: box-car meshes, chase camera, loads
//       ./items.js as the plug-in and registers the system 'itemsSandbox'.
//
// Browser use (no race.js needed):
//   node tools/shot.mjs --path "index.html?only=sky,terrain&lat=49.2755&lon=-123.1227" --out shots/x.png \
//        --eval "import('./src/race/itemsSandbox.js').then(m => m.startSandbox(window.__game, {racers: 6}))"
// opts: { racers = 6, laps = 3, autodrive = true, seed = 1, cx, cz, a = 220, b = 120, radius = 26, halfWidth = 7,
//         useRealPlayer = true (drive game.player.vehicle as the player's racer when the vehicle system exists) }

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Kinematic stand-in car numbers (roughly a 'sport' class arcade car)
export const KCAR = {
  TOP: 36, // m/s
  ACCEL: 5.5,
  BRAKE: 11,
  LAT_G: 13, // m/s^2 available in corners
  BOOST_TOP: 1.3, // top speed multiplier while a boost runs
  DRIFT_CORNER: 0.97, // corner speed factor while drifting (the drift line is a touch slower)
  SPIN_DECEL: 16,
  SPIN_MIN: 5,
  SLOW_FACTOR: 0.72,
  BUMP_FACTOR: 0.6,
};

/** Rounded-rectangle circuit, clockwise seen from above, start line in the middle of the north side. */
export function makeLoopRoute(cx, cz, opts = {}) {
  const a = opts.a ?? 220;
  const b = opts.b ?? 120;
  const R = opts.radius ?? 26;
  const hw = opts.halfWidth ?? 7;
  const dense = [];
  const line = (x0, z0, x1, z1) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0)));
    for (let i = 0; i < n; i++) dense.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  };
  const arc = (ox, oz, a0) => {
    // quarter turn to the right; a0 = compass angle of the radius vector at the start
    const n = Math.max(4, Math.round((Math.PI / 2) * R));
    for (let i = 0; i < n; i++) {
      const t = a0 + ((Math.PI / 2) * i) / n;
      dense.push([ox + Math.sin(t) * R, oz - Math.cos(t) * R]);
    }
  };
  line(cx, cz - b / 2 - R, cx + a / 2, cz - b / 2 - R);
  arc(cx + a / 2, cz - b / 2, 0);
  line(cx + a / 2 + R, cz - b / 2, cx + a / 2 + R, cz + b / 2);
  arc(cx + a / 2, cz + b / 2, Math.PI / 2);
  line(cx + a / 2, cz + b / 2 + R, cx - a / 2, cz + b / 2 + R);
  arc(cx - a / 2, cz + b / 2, Math.PI);
  line(cx - a / 2 - R, cz + b / 2, cx - a / 2 - R, cz - b / 2);
  arc(cx - a / 2, cz - b / 2, Math.PI * 1.5);
  line(cx - a / 2, cz - b / 2 - R, cx, cz - b / 2 - R);
  // resample every 4 m
  let total = 0;
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const p = dense[i % dense.length];
    const q = dense[i - 1];
    total += Math.hypot(p[0] - q[0], p[1] - q[1]);
    cum.push(total);
  }
  const n = Math.round(total / 4);
  const path = [];
  const halfWidth = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (i * total) / n;
    while (cum[k + 1] < s) k++;
    const f = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
    const p = dense[k];
    const q = dense[(k + 1) % dense.length];
    path.push(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f);
    halfWidth.push(hw);
  }
  const at = (m) => Math.round((m / total) * n) % n;
  const corner = (m, i) => ({ i: at(m), dir: 1, angle: 90, radius: R, n: i });
  const q = (Math.PI / 2) * R;
  return {
    id: 'sandbox_loop', name: 'Items Sandbox Loop', city: 'Vancouver', type: 'circuit', laps: opts.laps ?? 3,
    difficulty: 1, description: 'Stand-in circuit for item tests', lengthM: total, landmarks: [],
    path, halfWidth,
    start: { x: cx, z: cz - b / 2 - R, yaw: Math.PI / 2 },
    grid: Array.from({ length: 8 }, (_, i) => ({
      x: cx - 8 - i * 5, z: cz - b / 2 - R + (i % 2 ? 2.4 : -2.4), yaw: Math.PI / 2,
    })),
    checkpoints: [0, at(total * 0.25), at(total * 0.5), at(total * 0.75)],
    openings: [],
    corners: [corner(a / 2 + q / 2, 0), corner(a / 2 + q * 1.5 + b, 1), corner(a * 1.5 + q * 2.5 + b, 2), corner(a * 1.5 + q * 3.5 + b * 2, 3)],
    itemRows: opts.itemRows ?? [at(60), at(a / 2 + q + b * 0.5), at(a / 2 + q * 2 + b + a * 0.5), at(a * 1.5 + q * 3 + b * 1.5)],
    boostPads: opts.boostPads ?? [{ i: at(a / 2 + q * 2 + b + 30), lateral: -2.5 }, { i: at(a * 1.5 + q * 4 + b * 2 + 20), lateral: 2 }],
    bounds: { minX: cx - a / 2 - R - hw, minZ: cz - b / 2 - R - hw, maxX: cx + a / 2 + R + hw, maxZ: cz + b / 2 + R + hw },
  };
}

class KVehicle {
  constructor() {
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.speed = 0;
    this.half = { x: 0.92, y: 0.7, z: 2.2 };
    this.spec = { mass: 1250, dims: { wheelbase: 2.6, trackR: 1.56 } };
    this.drifting = false;
    this.driftAngle = 0;
    this.onGround = true;
    this.handling = 'arcade';
    this.boostT = 0;
    this.boostA = 0;
    this.boostCount = 0;
  }
  boost(accel, seconds) {
    this.boostA = Math.max(this.boostT > 0 ? this.boostA : 0, accel);
    this.boostT = Math.max(this.boostT, seconds);
    this.boostCount++;
  }
  setHandling(h) {
    this.handling = h;
  }
}

/**
 * Stand-in for game.systems.race. opts: { route, racers (count), paces [..], laps, seed, withPlayer,
 * drift (AI drift in corners, default true), dodge (AI hazard avoidance skill 0..1, default 0.5) }
 */
export function createStandInRace(game, opts = {}) {
  const route = opts.route || makeLoopRoute(0, 0, opts);
  const rand = mulberry((opts.seed ?? 1) * 2654435761);
  const path = route.path;
  const N = path.length >> 1;
  const cum = new Float32Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const j = i % N;
    cum[i] = cum[i - 1] + Math.hypot(path[2 * j] - path[2 * i - 2], path[2 * j + 1] - path[2 * i - 1]);
  }
  const LEN = cum[N];
  // corner speed limit per path point from the local radius
  const vLimit = new Float32Array(N);
  const curv = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 2 + N) % N;
    const b = (i + 2) % N;
    const y0 = Math.atan2(path[2 * i] - path[2 * a], -(path[2 * i + 1] - path[2 * a + 1]));
    const y1 = Math.atan2(path[2 * b] - path[2 * i], -(path[2 * b + 1] - path[2 * i + 1]));
    const d = wrapAngle(y1 - y0);
    curv[i] = d / 8; // rad per metre, signed (+ = right)
    const radius = Math.abs(d) < 1e-4 ? 1e6 : 8 / Math.abs(d);
    vLimit[i] = Math.min(KCAR.TOP * 1.5, Math.sqrt(KCAR.LAT_G * radius));
  }
  const idxAt = (s) => {
    s = ((s % LEN) + LEN) % LEN;
    let i = Math.min(N - 1, Math.floor((s / LEN) * N));
    while (i > 0 && cum[i] > s) i--;
    while (i < N - 1 && cum[i + 1] <= s) i++;
    return i;
  };
  const heightAt = (x, z) => game.world?.heightAt?.(x, z) ?? 0;

  const race = {
    isStandIn: true,
    routes: [route],
    cups: [],
    state: 'idle',
    route: null,
    laps: opts.laps ?? route.laps ?? 3,
    time: -3,
    speedClass: 'sport',
    racers: [],
    vehicles: [],
    plugins: {},
    length: LEN,
    hitLog: [],
    sample(s, out) {
      const i = idxAt(s);
      const j = (i + 1) % N;
      const sw = ((s % LEN) + LEN) % LEN;
      const f = clamp((sw - cum[i]) / (cum[i + 1] - cum[i] || 1), 0, 1);
      out.x = path[2 * i] + (path[2 * j] - path[2 * i]) * f;
      out.z = path[2 * i + 1] + (path[2 * j + 1] - path[2 * i + 1]) * f;
      out.yaw = Math.atan2(path[2 * j] - path[2 * i], -(path[2 * j + 1] - path[2 * i + 1]));
      out.halfWidth = route.halfWidth[i];
      out.y = heightAt(out.x, out.z);
      return out;
    },
    project(x, z, sHint = 0) {
      const i0 = idxAt(sHint);
      let best = Infinity;
      let bi = i0;
      for (let k = -14; k <= 14; k++) {
        const i = (i0 + k + N) % N;
        const d = (path[2 * i] - x) ** 2 + (path[2 * i + 1] - z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      const j = (bi + 1) % N;
      const tx = path[2 * j] - path[2 * bi];
      const tz = path[2 * j + 1] - path[2 * bi + 1];
      const tl = Math.hypot(tx, tz) || 1;
      const dx = x - path[2 * bi];
      const dz = z - path[2 * bi + 1];
      const along = (dx * tx + dz * tz) / tl;
      const lateral = (dx * -tz + dz * tx) / tl; // right of travel is (-tz, tx)/tl
      const lapBase = Math.floor(sHint / LEN) * LEN;
      let s = lapBase + cum[bi] + along;
      if (s - sHint > LEN / 2) s -= LEN;
      else if (sHint - s > LEN / 2) s += LEN;
      return { s, lateral, dist: Math.abs(lateral) };
    },
    /** Stand-in for race-core's hit: spin / slow / bump on the kinematic cars; honours racer.shield. */
    hit(racer, h) {
      if (racer.shield) {
        racer.shield = false;
        return;
      }
      const k = racer.k;
      if (h.kind === 'spin') {
        racer.spinUntil = race.time + h.seconds;
        if (k) k.spinDir = rand() < 0.5 ? -1 : 1;
      } else if (h.kind === 'slow') {
        if (k) k.slowUntil = race.time + h.seconds;
      } else if (h.kind === 'bump') {
        if (k) k.bump = true;
        else if (racer.vehicle.vel) {
          racer.vehicle.vel.x *= KCAR.BUMP_FACTOR;
          racer.vehicle.vel.z *= KCAR.BUMP_FACTOR;
        }
      }
      race.hitLog.push({ t: race.time, racer: racer.id, kind: h.kind, seconds: h.seconds, item: h.item });
      game.events?.emit?.('itemHit', { item: h.item, by: h.by, victim: racer, kind: h.kind, seconds: h.seconds });
    },
    autopilot(racer, on) {
      if (racer.k) racer.k.autopilot = on;
    },
    start(routeId, o = {}) {
      race.route = route;
      race.laps = o.laps ?? race.laps;
      race.time = o.countdown === false ? 0 : -3;
      race.racers.length = 0;
      race.vehicles.length = 0;
      race.hitLog.length = 0;
      const count = o.aiCount != null ? o.aiCount + (opts.withPlayer ? 1 : 0) : opts.racers ?? 6;
      const paces = opts.paces || [];
      const order = Array.from({ length: count }, (_, i) => i);
      if (opts.shuffleGrid) {
        for (let i = count - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      for (let i = 0; i < count; i++) {
        const slot = order[i];
        const isPlayer = !!opts.withPlayer && i === 0;
        const v = (isPlayer && opts.playerVehicle) || new KVehicle();
        const racer = {
          id: isPlayer ? 'player' : 'ai' + i, name: isPlayer ? 'You' : NAMES[i % NAMES.length],
          isPlayer, isAI: !isPlayer || !!opts.autodrive, isRemote: false, vehicle: v, car: null,
          lap: 0, s: -6 - slot * 5.5, pos: slot + 1, finished: false, time: 0, item: null, shield: false, spinUntil: -1,
          pace: paces[i] ?? 1 - i * 0.015,
        };
        // kinematic driver state (absent when a real Vehicle drives this racer)
        racer.k = v instanceof KVehicle
          ? {
            lat: slot % 2 ? 2.4 : -2.4, laneTarget: (rand() - 0.5) * 6, laneT: 2 + rand() * 4, latVel: 0,
            slowUntil: -1, bump: false, spinDir: 1, spinYaw: 0, autopilot: false, driftOn: false, driftSign: 1,
            velYaw: 0, drifts: opts.drift !== false && rand() < 0.5 + 0.5 * (racer.pace - 0.88) / 0.12,
            dodge: opts.dodge ?? 0.5, dodgeRoll: rand(),
          }
          : null;
        race.racers.push(racer);
        if (!isPlayer) race.vehicles.push(v);
        place(racer);
      }
      setState(o.countdown === false ? 'racing' : 'countdown');
    },
    abort() {
      setState('idle');
      race.route = null;
      race.racers.length = 0;
      race.vehicles.length = 0;
    },
    step,
  };

  const _o = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 7 };
  function place(r) {
    const v = r.vehicle;
    const k = r.k;
    race.sample(r.s, _o);
    if (!k) return;
    v.pos.x = _o.x + Math.cos(_o.yaw) * k.lat;
    v.pos.z = _o.z + Math.sin(_o.yaw) * k.lat;
    v.pos.y = heightAt(v.pos.x, v.pos.z);
    const drift = v.drifting ? v.driftAngle : 0;
    v.yaw = _o.yaw + drift + k.spinYaw;
    v.vel.x = Math.sin(_o.yaw) * v.speed;
    v.vel.z = -Math.cos(_o.yaw) * v.speed;
  }
  function setState(s) {
    const prev = race.state;
    if (prev === s) return;
    race.state = s;
    for (const p of Object.values(race.plugins)) p?.onState?.(s, prev);
    game.events?.emit?.('raceState', { state: s, routeId: route.id });
  }

  /** Speed the car may carry at s so that it can still brake for what comes within `look` metres. */
  function targetSpeed(s, pace, cornerK) {
    let best = Infinity;
    for (let d = 0; d <= 90; d += 6) {
      const lim = vLimit[idxAt(s + d)] * cornerK * (0.9 + 0.1 * pace);
      const v = Math.sqrt(lim * lim + 2 * KCAR.BRAKE * d);
      if (v < best) best = v;
    }
    return best;
  }

  function stepKinematic(r, dt, input) {
    const v = r.vehicle;
    const k = r.k;
    const i = idxAt(r.s);
    const c = curv[i];
    const inCorner = Math.abs(c) > 1 / 70;
    // velocity changed from outside since the last step (foghorn shove, rain drag): take it over
    const ry = _oYaw(r.s);
    const fwx = Math.sin(ry);
    const fwz = -Math.cos(ry);
    const extLong = v.vel.x * fwx + v.vel.z * fwz;
    const extLat = v.vel.x * -fwz + v.vel.z * fwx;
    if (Math.abs(extLat) > 0.05) k.latVel += extLat;
    if (Math.abs(extLong - v.speed) > 0.05) v.speed = Math.max(0, extLong);
    // AI drift: commits to a drift through corners it has decided to drift
    if (!input) {
      if (inCorner && k.drifts && v.speed > 10 && !k.driftOn && race.time >= r.spinUntil) {
        k.driftOn = true;
        k.driftSign = Math.sign(c);
      } else if (!inCorner && k.driftOn) k.driftOn = false;
      v.drifting = k.driftOn && race.time >= r.spinUntil;
      const want = v.drifting ? 0.46 * k.driftSign : 0;
      v.driftAngle += (want - v.driftAngle) * Math.min(1, dt * 7);
    }
    const top = KCAR.TOP * r.pace * (race.time < k.slowUntil ? KCAR.SLOW_FACTOR : 1);
    let target = Math.min(top, targetSpeed(r.s, r.pace, v.drifting ? KCAR.DRIFT_CORNER : 1));
    let accel = KCAR.ACCEL * (0.85 + 0.15 * r.pace);
    if (v.boostT > 0) {
      v.boostT -= dt;
      target = Math.min(top * KCAR.BOOST_TOP, target * 1.12 + 2);
      accel += v.boostA;
    }
    if (input) {
      // sandbox player: throttle / brake scale the target, steering moves the car sideways,
      // handbrake + steering holds a drift
      target *= clamp(input.throttle, 0, 1);
      if (input.brake > 0.1) target = 0;
      v.drifting = (input.handbrake || 0) > 0.5 && Math.abs(input.steer) > 0.2 && v.speed > 9;
      v.driftAngle += ((v.drifting ? 0.5 * Math.sign(input.steer) : 0) - v.driftAngle) * Math.min(1, dt * 7);
    }
    if (k.bump) {
      v.speed *= KCAR.BUMP_FACTOR;
      k.bump = false;
    }
    if (race.time < r.spinUntil) {
      v.speed = Math.max(KCAR.SPIN_MIN, v.speed - KCAR.SPIN_DECEL * dt);
      k.spinYaw += k.spinDir * dt * 9;
    } else {
      k.spinYaw = 0;
      if (v.speed < target) v.speed = Math.min(target, v.speed + accel * dt);
      else v.speed = Math.max(target, v.speed - KCAR.BRAKE * dt);
    }
    // sideways: lane keeping + hazard dodging (+ the decaying shove picked up above)
    const hw = route.halfWidth[i] - 1.4;
    if (input) k.laneTarget = clamp(k.laneTarget + input.steer * 7 * dt, -hw, hw);
    else if (!k.autopilot) {
      k.laneT -= dt;
      if (k.laneT <= 0) {
        k.laneT = 3 + rand() * 5;
        k.laneTarget = (rand() - 0.5) * 2 * (hw - 0.6);
        k.dodgeRoll = rand();
      }
      const hz = opts.hazards?.();
      if (hz && k.dodgeRoll < k.dodge) {
        for (const e of hz) {
          if (e.type !== 'puddle' && e.type !== 'cone') continue;
          const p = race.project(e.x, e.z, r.s);
          const ahead = p.s - r.s;
          const width = (e.r ?? 0.5) + 1.5;
          if (ahead > 2 && ahead < 30 && Math.abs(p.lateral - k.lat) < width) {
            k.laneTarget = clamp(p.lateral + (k.lat >= p.lateral ? width + 0.4 : -width - 0.4), -hw, hw);
          }
        }
      }
    } else k.laneTarget = 0;
    k.lat += (k.laneTarget - k.lat) * Math.min(1, dt * 1.4) + k.latVel * dt;
    k.latVel *= Math.max(0, 1 - 3 * dt);
    k.lat = clamp(k.lat, -hw, hw);
    r.s += v.speed * dt;
  }
  const _y = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 7 };
  function _oYaw(s) {
    return race.sample(s, _y).yaw;
  }

  function step(dt, playerInput) {
    if (race.state === 'idle') return;
    race.time += dt;
    if (race.state === 'countdown') {
      if (race.time >= 0) setState('racing');
      else return;
    }
    const total = LEN * race.laps;
    for (const r of race.racers) {
      if (r.k) {
        if (r.finished) {
          r.vehicle.speed = Math.max(0, r.vehicle.speed - 6 * dt);
          r.s += r.vehicle.speed * dt;
        } else stepKinematic(r, dt, r.isPlayer && !opts.autodrive ? playerInput : null);
        place(r);
      } else {
        // a real Vehicle drives this racer: only track its progress along the route
        const p = race.project(r.vehicle.pos.x, r.vehicle.pos.z, r.s);
        if (p.s > r.s) r.s = p.s;
      }
      r.lap = Math.floor(Math.max(0, r.s) / LEN);
      if (!r.finished && r.s >= total) {
        r.finished = true;
        r.time = race.time;
        r.finishOrder = race.racers.filter((q) => q.finished).length;
      }
    }
    const sorted = race.racers.slice().sort((a, b) => (a.finished && b.finished ? a.time - b.time : a.finished ? -1 : b.finished ? 1 : b.s - a.s));
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].pos !== i + 1) {
        sorted[i].pos = i + 1;
        race.positionChanges = (race.positionChanges || 0) + 1;
      }
    }
    if (race.state === 'racing' && race.racers.every((r) => r.finished)) setState('finished');
  }

  return race;
}

const NAMES = ['Kits Kai', 'Gastown Gus', 'Robson Rae', 'Granville Gia', 'Burrard Bo', 'Denman Di', 'Main St Max', 'Fraser Flo'];
const COLORS = [0xffc400, 0xe8443a, 0x2f7bff, 0x38c172, 0xff7a1a, 0xb05cff, 0x20c6c6, 0xf2f2f2];

/** Browser sandbox: stand-in race + box cars + chase camera + the real items plug-in. */
export async function startSandbox(game, opts = {}) {
  const THREE = await import('three');
  const { create } = await import('./items.js');
  const realVehicle = opts.useRealPlayer !== false ? game.player?.vehicle : null;
  const cx = opts.cx ?? game.spawn?.x ?? 0;
  const cz = opts.cz ?? (game.spawn?.z ?? 0) + (opts.b ?? 120) / 2 + (opts.radius ?? 26);
  const route = makeLoopRoute(cx, cz, opts);
  let plugin = null;
  const race = createStandInRace(game, {
    racers: 6, withPlayer: true, autodrive: opts.autodrive !== false && !realVehicle, ...opts, route,
    playerVehicle: realVehicle || undefined, hazards: () => plugin?.state.ents,
  });
  plugin = create(game, race);
  race.plugins.items = plugin;

  // box cars
  const group = new THREE.Group();
  group.name = 'itemsSandbox';
  game.scene.add(group);
  const bodyGeo = new THREE.BoxGeometry(1.8, 0.7, 4.3);
  bodyGeo.translate(0, 0.65, 0);
  const cabGeo = new THREE.BoxGeometry(1.5, 0.55, 2.0);
  cabGeo.translate(0, 1.25, 0.25);
  const meshes = new Map();
  function meshFor(r) {
    let m = meshes.get(r);
    if (m || !r.k) return m;
    m = new THREE.Group();
    const col = COLORS[race.racers.indexOf(r) % COLORS.length];
    m.add(new THREE.Mesh(bodyGeo, new THREE.MeshLambertMaterial({ color: col })));
    m.add(new THREE.Mesh(cabGeo, new THREE.MeshLambertMaterial({ color: 0x1a2230 })));
    group.add(m);
    meshes.set(r, m);
    return m;
  }
  if (!game.scene.children.some((c) => c.isLight)) {
    group.add(new THREE.HemisphereLight(0xcfe0ff, 0x4a4a40, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.position.set(0.4, 1, 0.3);
    group.add(sun);
  }
  // a flat asphalt ribbon so the stand-in loop reads as a track when no road system is loaded
  if (opts.ribbon !== false && !game.world?.roads) {
    const n = route.path.length >> 1;
    const pos = new Float32Array((n + 1) * 6);
    const idx = [];
    const o = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 7 };
    for (let i = 0; i <= n; i++) {
      race.sample((i % n) * (race.length / n), o);
      for (let s = -1; s <= 1; s += 2) {
        const x = o.x + Math.cos(o.yaw) * o.halfWidth * s;
        const z = o.z + Math.sin(o.yaw) * o.halfWidth * s;
        const k = (i * 2 + (s < 0 ? 0 : 1)) * 3;
        pos[k] = x - cx;
        pos[k + 1] = (game.world?.heightAt?.(x, z) ?? 0) + 0.03;
        pos[k + 2] = z - cz;
      }
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const ribbon = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x2b2f36, side: THREE.DoubleSide }));
    ribbon.position.set(cx, 0, cz);
    group.add(ribbon);
  }

  const cam = { yaw: Math.PI / 2, mode: opts.cam ?? 'chase', back: opts.camBack ?? 9, up: opts.camUp ?? 3.6, target: null };
  const sys = {
    name: 'itemsSandbox',
    race,
    plugin,
    cam,
    update(dt) {
      const sdt = game.time?.simDt ?? dt;
      if (sdt > 0) {
        const inp = game.input;
        race.step(sdt, inp ? {
          steer: inp.value('steer'), throttle: inp.value('throttle') || (opts.coast ? 1 : 0), brake: inp.value('brake'),
          handbrake: inp.value('handbrake'),
        } : null);
      }
      plugin.update(dt);
      for (const r of race.racers) {
        const m = meshFor(r);
        if (!m) continue;
        const v = r.vehicle;
        m.position.set(v.pos.x, v.pos.y, v.pos.z);
        m.rotation.y = -v.yaw;
      }
    },
    lateUpdate(dt) {
      if (cam.mode === 'none' || (game.systems.cameras && !opts.forceCam)) return;
      const r = cam.target || race.racers.find((q) => q.isPlayer) || race.racers[0];
      if (!r) return;
      const v = r.vehicle;
      const base = race.sample(r.s, { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 7 }).yaw;
      cam.yaw += wrapAngle(base + (cam.yawOffset ?? 0) - cam.yaw) * Math.min(1, dt * 5);
      const c = game.camera;
      c.position.set(v.pos.x - Math.sin(cam.yaw) * cam.back, v.pos.y + cam.up, v.pos.z + Math.cos(cam.yaw) * cam.back);
      c.lookAt(v.pos.x + Math.sin(cam.yaw) * 4, v.pos.y + 1.1, v.pos.z - Math.cos(cam.yaw) * 4);
      game.focus?.set(v.pos.x, v.pos.y, v.pos.z);
    },
    dispose() {
      plugin.dispose();
      game.scene.remove(group);
    },
  };
  game.flycam?.setActive?.(false);
  game.register('itemsSandbox', sys);
  race.start(route.id, { countdown: opts.countdown ?? false });
  window.__itemsSandbox = sys;
  return sys;
}
