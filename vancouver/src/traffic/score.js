// Cut-up scoring (system 'score', ARCHITECTURE 6.2): near misses, CUT and THREAD bonuses, a speed
// trickle and a combo chain that is banked as money when its 5 s timer runs out.
// Contract: docs/contracts/traffic.md. The first half of this file is pure (no three.js, no DOM)
// and is unit-tested in Node by tools/test_traffic.mjs.
//
// Frames: yaw = compass bearing, forward = (sin yaw, -cos yaw), right = (cos yaw, sin yaw).

// ---------------------------------------------------------------- tuning (SI units unless noted)
export const NEAR_GAP = 1.4; // m of free space between the two bodies that still counts (a pass in the next lane, leaning towards it)
export const MIN_SPEED = 60 / 3.6; // own speed needed
export const MIN_REL = 15 / 3.6; // closing speed along the own heading
export const MIN_CAR_SPEED = 1.5; // "moving traffic": queues at red lights do not pay
export const COMBO_WINDOW = 5; // s to the next scoring event
export const MULT_STEP = 0.2; // multiplier gained per chain link
export const MULT_MAX = 8;
export const BASE_POINTS = 100;
export const MONEY_PER_POINT = 0.08; // $ per banked point (see the economy note in the contract)
export const CRASH_KEEP = 0.25; // part of the chain that survives a collision
export const CRASH_VEHICLE_SPEED = 1.5; // m/s closing speed: touching another car above this ends the chain
export const CRASH_WALL_SPEED = 7; // m/s closing speed into a wall / barrier / prop (about 25 km/h head-on)
export const TRICKLE_SPEED = 150 / 3.6;
const TRICKLE_BASE = 12; // points per second at the threshold ...
const TRICKLE_PER_MS = 2.4; // ... plus this per m/s above it
const CUT_WINDOW = 1.6; // s after passing a car in which moving in front of it is a CUT
const CUT_POINTS = 150;
const THREAD_WINDOW = 0.7; // s between near misses on opposite sides
const THREAD_FACTOR = 2;
const SLOW_SPEED = 30 / 3.6;
const SLOW_TIME = 1.2;
const SCAN_RADIUS = 45;
const MILESTONES = [5, 10, 20, 30, 50, 75, 100];


/**
 * Is `car` right beside `player` closely enough to be a near miss at this instant?
 * Both: {pos:{x,z}, yaw, speed, half:{x,z}, vel?:{x,z}}. Returns {gap m, side +1 right | -1 left,
 * oncoming, relSpeed m/s, speed m/s, lon, lat} (written into `out` when given) or null.
 */
export function evaluatePass(player, car, out = null) {
  const speed = Math.abs(player.speed);
  if (!(speed > MIN_SPEED)) return null;
  const sy = Math.sin(player.yaw);
  const cy = Math.cos(player.yaw);
  const dx = car.pos.x - player.pos.x;
  const dz = car.pos.z - player.pos.z;
  const lon = dx * sy - dz * cy;
  const lat = dx * cy + dz * sy;
  const dyaw = car.yaw - player.yaw;
  const c = Math.abs(Math.cos(dyaw));
  const s = Math.abs(Math.sin(dyaw));
  const extLat = c * car.half.x + s * car.half.z;
  const extLon = c * car.half.z + s * car.half.x;
  if (Math.abs(lon) > player.half.z + extLon) return null; // not alongside
  const gap = Math.abs(lat) - player.half.x - extLat;
  if (!(gap >= 0 && gap < NEAR_GAP)) return null;
  let carLon;
  if (car.vel) carLon = car.vel.x * sy - car.vel.z * cy;
  else carLon = (car.speed || 0) * Math.cos(dyaw);
  const carSpeed = car.vel ? Math.hypot(car.vel.x, car.vel.z) : Math.abs(car.speed || 0);
  if (carSpeed < MIN_CAR_SPEED) return null;
  const rel = speed - carLon;
  if (!(rel > MIN_REL)) return null;
  if (!out) out = { gap: 0, side: 1, oncoming: false, relSpeed: 0, speed: 0, lon: 0, lat: 0 };
  out.gap = gap;
  out.side = lat >= 0 ? 1 : -1;
  out.oncoming = carLon < -MIN_CAR_SPEED && Math.cos(dyaw) < -0.5;
  out.relSpeed = rel;
  out.speed = speed;
  out.lon = lon;
  out.lat = lat;
  return out;
}

/** Points of one near miss before the combo multiplier. */
export function pointsFor(r) {
  if (!r) return 0;
  const closeness = 1 + 2 * (1 - Math.min(1, Math.max(0, r.gap / NEAR_GAP))); // 1 .. 3
  const speedF = Math.min(3, Math.max(0.6, (r.speed * 3.6) / 100));
  const relF = Math.min(3, 1 + (r.relSpeed * 3.6) / 100);
  const p = BASE_POINTS * closeness * speedF * relF * (r.oncoming ? 2 : 1);
  return Math.round(p / 5) * 5;
}

export function multiplierFor(combo) {
  return combo <= 1 ? 1 : Math.min(MULT_MAX, 1 + MULT_STEP * (combo - 1));
}

/**
 * Does this `collision` event end the chain? Any real contact with another vehicle does; walls, barriers
 * and props only when the closing speed along the contact normal is that of a real impact (a scrape along a
 * wall or a kerb touch has a small normal speed even at 200 km/h).
 */
export function isCrash(p) {
  if (!p) return false;
  const v = Number(p.speed) || 0;
  const other = p.other;
  if (other === 'traffic' || other === 'player' || other === 'racer') return v > CRASH_VEHICLE_SPEED;
  return v > CRASH_WALL_SPEED;
}

/** Name shown for a near miss of that gap (the HUD has its own fallback by distance). */
export function labelFor(r) {
  if (r.oncoming) return r.gap < 0.45 ? 'HEAD-ON SHAVE' : 'ONCOMING';
  return r.gap < 0.3 ? 'PAINT SWAP' : r.gap < 0.7 ? 'CLOSE CALL' : 'NEAR MISS';
}

// ---------------------------------------------------------------- the system
export function create(game) {
  return new Score(game);
}

class Score {
  constructor(game) {
    this.game = game;
    this.score = 0; // points of the running chain (multiplier applied)
    this.combo = 0; // scoring events in the chain
    this.multiplier = 1;
    this.timer = 0; // s left to keep the chain alive
    this.best = 0; // best banked chain of this session (points)
    this.total = 0; // points banked this session
    this.comboTimeout = COMBO_WINDOW;
    this.enabled = true;
    this._slowT = 0;
    this._emitT = 0;
    this._dirty = false;
    this._blockT = 0; // no awards right after a collision
    this._lastSide = 0;
    this._lastSideT = -99;
    this._milestone = 0;
    this._cutCar = null; // car just passed (candidate for a CUT)
    this._cutT = 0;
    this._cutSide = 0;
    this._clock = 0;
    this._nearMisses = 0;
    this._r = { gap: 0, side: 1, oncoming: false, relSpeed: 0, speed: 0, lon: 0, lat: 0 };
    this._payload = { dist: 0, relSpeed: 0, points: 0, combo: 0, side: 0, x: 0, y: 0, z: 0, label: '', oncoming: false, multiplier: 1 };
    this._changed = { score: 0, combo: 0, multiplier: 1, best: 0, timer: 0, window: COMBO_WINDOW };
    this._ended = { score: 0, banked: 0, reason: 'timeout', points: 0, combo: 0 };
    this._off = [];
  }

  /** 0..1 of the combo window left (polled by the HUD). */
  get comboFrac() {
    return this.timer > 0 ? Math.min(1, this.timer / COMBO_WINDOW) : 0;
  }

  init(game) {
    const ev = game.events;
    const on = (name, fn) => {
      const off = ev.on(name, fn);
      this._off.push(typeof off === 'function' ? off : () => ev.off?.(name, fn));
    };
    on('collision', (p) => this._onCollision(p));
    on('teleport', () => this._forget());
    on('modeChanged', () => {
      this._forget();
      if (this.score > 0 || this.combo > 0) this._end('timeout');
    });
    this.best = game.profile?.stats?.bestCutUp || 0;
  }

  dispose() {
    for (const off of this._off) off();
    this._off.length = 0;
  }

  stats() {
    return { score: Math.round(this.score), combo: this.combo, multiplier: this.multiplier, best: this.best, nearMisses: this._nearMisses, total: this.total };
  }

  _forget() {
    const list = this.game.systems.traffic?.vehicles;
    if (list) for (let i = 0; i < list.length; i++) list[i].nmPrev = NaN;
    this._cutCar = null;
    this._lastSideT = -99;
  }

  update() {
    const game = this.game;
    let dt = game.time.simDt;
    if (!this.enabled || game.mode !== 'roam' || !(dt > 0)) return;
    const v = game.player?.vehicle;
    if (!v || !v.pos || !v.half) return;
    if (dt > 0.1) dt = 0.1;
    this._clock += dt;
    if (this._blockT > 0) this._blockT -= dt;
    const speed = Math.abs(v.speed || 0);

    this._scan(v, speed);

    // speed trickle
    if (speed > TRICKLE_SPEED) {
      this.score += (TRICKLE_BASE + (speed - TRICKLE_SPEED) * TRICKLE_PER_MS) * this.multiplier * dt;
      if (this.combo === 0) this.timer = COMBO_WINDOW; // a pure speed run lasts as long as the speed does
      this._dirty = true;
    }

    // chain upkeep
    if (this.score > 0 || this.combo > 0) {
      this.timer -= dt;
      if (speed < SLOW_SPEED) this._slowT += dt;
      else this._slowT = 0;
      if (this._slowT > SLOW_TIME) this._end('slow');
      else if (this.timer <= 0) this._end('timeout');
    }
    this._emitT -= dt;
    if (this._dirty && this._emitT <= 0) this._emitChanged();
  }

  _scan(v, speed) {
    const list = this.game.systems.traffic?.vehicles;
    if (!list) return;
    const sy = Math.sin(v.yaw);
    const cy = Math.cos(v.yaw);
    const px = v.pos.x;
    const pz = v.pos.z;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const dx = c.pos.x - px;
      const dz = c.pos.z - pz;
      if (dx > SCAN_RADIUS || dx < -SCAN_RADIUS || dz > SCAN_RADIUS || dz < -SCAN_RADIUS || Math.abs(c.pos.y - v.pos.y) > 4) {
        c.nmPrev = NaN;
        continue;
      }
      const lon = dx * sy - dz * cy;
      const prev = c.nmPrev;
      c.nmPrev = lon;
      // the centre of the car went from ahead of me to behind me: I passed it
      if (prev > 0 && lon <= 0 && c.state !== 'crashed' && this._blockT <= 0 && speed > MIN_SPEED) {
        const r = evaluatePass(v, c, this._r);
        if (r) this._nearMiss(v, c, r);
        else if (Math.abs(dx * cy + dz * sy) < 6 && !(Math.cos(c.yaw - v.yaw) < 0)) {
          // passed it with more room: still a candidate for a CUT
          this._cutCar = c;
          this._cutT = this._clock;
          this._cutSide = dx * cy + dz * sy >= 0 ? 1 : -1;
        }
      }
    }
    // CUT: shortly after passing a car, sit right in front of it
    const cc = this._cutCar;
    if (cc) {
      if (this._clock - this._cutT > CUT_WINDOW || !cc.active || cc.state === 'crashed') this._cutCar = null;
      else {
        const dx = cc.pos.x - px;
        const dz = cc.pos.z - pz;
        const lon = dx * sy - dz * cy;
        const lat = dx * cy + dz * sy;
        const bumper = -lon - v.half.z - cc.half.z;
        if (bumper > 0.3 && bumper < 14 && Math.abs(lat) < 0.5 * (v.half.x + cc.half.x) && speed > MIN_SPEED && speed > (cc.speed || 0) + 2) {
          this._cutCar = null;
          const pts = Math.round((CUT_POINTS * Math.min(3, (speed * 3.6) / 100) * (1 + Math.max(0, 1 - bumper / 14))) / 5) * 5;
          this._award(pts, 'CUT', bumper, speed - (cc.speed || 0), -this._cutSide, false, v);
        }
      }
    }
  }

  _nearMiss(v, c, r) {
    let pts = pointsFor(r);
    let label = labelFor(r);
    // THREAD: a car on each side within a moment
    if (this._lastSide === -r.side && this._clock - this._lastSideT < THREAD_WINDOW) {
      pts *= THREAD_FACTOR;
      label = 'THREAD';
      this._lastSideT = -99;
    } else {
      this._lastSide = r.side;
      this._lastSideT = this._clock;
    }
    if (!r.oncoming) {
      this._cutCar = c;
      this._cutT = this._clock;
      this._cutSide = r.side;
    }
    this._nearMisses++;
    this.game.profile?.addStat?.('nearMisses', 1);
    this._award(pts, label, r.gap, r.relSpeed, r.side, r.oncoming, v);
  }

  _award(basePoints, label, dist, relSpeed, side, oncoming, v) {
    this.combo++;
    this.multiplier = multiplierFor(this.combo);
    const pts = Math.round(basePoints * this.multiplier);
    this.score += pts;
    this.timer = COMBO_WINDOW;
    this._slowT = 0;
    const p = this._payload;
    p.dist = dist;
    p.relSpeed = relSpeed;
    p.points = pts;
    p.combo = this.combo;
    p.side = side;
    p.x = v.pos.x;
    p.y = v.pos.y;
    p.z = v.pos.z;
    p.label = label;
    p.oncoming = oncoming;
    p.multiplier = this.multiplier;
    const ev = this.game.events;
    ev.emit('nearMiss', p);
    this._emitChanged();
    for (let i = MILESTONES.length - 1; i >= 0; i--) {
      const m = MILESTONES[i];
      if (this.combo >= m) {
        if (this._milestone < m) {
          this._milestone = m;
          ev.emit('toast', { text: m >= 30 ? `${m} CAR CHAIN!  x${this.multiplier.toFixed(1)}` : `${m} chain  x${this.multiplier.toFixed(1)}`, kind: m >= 20 ? 'good' : 'info', ms: m >= 30 ? 3200 : 1800 });
        }
        break;
      }
    }
  }

  _emitChanged() {
    this._dirty = false;
    this._emitT = 0.2;
    const p = this._changed;
    p.score = Math.round(this.score);
    p.combo = this.combo;
    p.multiplier = Math.round(this.multiplier * 10) / 10;
    p.best = this.best;
    p.timer = this.timer;
    this.game.events.emit('scoreChanged', p);
  }

  _onCollision(p) {
    if (this.game.mode !== 'roam' || !isCrash(p)) return; // wall / kerb / prop scrapes keep the chain
    this._blockT = 0.5;
    this._cutCar = null;
    if (this.score > 0 || this.combo > 0) this._end('crash');
  }

  _end(reason) {
    const points = Math.round(this.score);
    const kept = reason === 'crash' ? Math.round(points * CRASH_KEEP) : points;
    const banked = Math.round(kept * MONEY_PER_POINT);
    const profile = this.game.profile;
    const combo = this.combo;
    if (banked > 0) profile?.addMoney?.(banked, 'cutup');
    if (combo > 0) profile?.maxStat?.('bestCombo', combo);
    if (reason !== 'crash' && points > this.best) {
      this.best = points;
      profile?.maxStat?.('bestCutUp', points);
    }
    this.total += kept;
    this.score = 0;
    this.combo = 0;
    this.multiplier = 1;
    this.timer = 0;
    this._slowT = 0;
    this._milestone = 0;
    this._lastSideT = -99;
    const e = this._ended;
    e.score = points;
    e.banked = banked;
    e.reason = reason;
    e.points = kept;
    e.combo = combo;
    if (points > 0 || combo > 0) this.game.events.emit('comboEnded', e);
    this._emitChanged();
  }
}
