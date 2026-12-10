// Race items plug-in (contract C.4 of docs/contracts/shared-wave2.md, details in
// docs/contracts/race-items.md). Loaded by src/race/race.js: `create(game, race)`.
//
// Owns: item boxes and boost pads (placed from route.itemRows / route.boostPads), the roulette,
// every item's behaviour for the player, AI racers and remote racers, AI item decisions, the hit
// rules (shield, invulnerability), slipstream and the drift boost (also in free roam with the
// setting 'arcadeDrift'). This file is logic only and never imports three: the visuals live in
// ./itemModels.js, which is attached asynchronously when a scene exists, so the whole plug-in
// also runs headless in Node (tools/test_items.mjs).
//
// Plug-in object: { update(dt), onState(state, prev), dispose(), use(racer, mode), give(racer, id),
//   canUse(racer), hit(racer, spec), serialise(event), apply(msg, fromId), stateOf(racer), state, T }
// Events emitted: itemRoulette, itemGot, itemUsed, itemBlocked, itemDodged, itemWarning,
//   itemHit (only when race.hit is missing or the victim is remote), boost, drift.
import { ITEMS, T, rollItem, itemInfo } from './itemDefs.js';
import { DRIFT, createDriftBoost } from './driftBoost.js';
import { SLIP, createSlipstream } from './slipstream.js';

const TAU = Math.PI * 2;
const NET_TYPE = 'raceItem';
const SNAP_INTERVAL = 0.5; // s between passes that re-seat boxes / pads on freshly streamed road surface
const SNAP_RADIUS = 420; // m around the streaming focus
const AUTO_ROW_EVERY = 560; // m, used when a route carries no itemRows
const AUTO_PAD_EVERY = 900;
const SPARK_INTERVAL = 1 / 40; // s between drift spark emissions per car
const FLAME_INTERVAL = 1 / 30;
const PLAYER_KEY = ':roam'; // drift-manager key of the player's car in free roam (never a racer id)
const WALL_HIT_SPEED = 3.5; // m/s closing speed of a 'collision' event that costs the drift charge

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

export function create(game, race) {
  const events = game.events;
  const seedParam = Number(game.params?.get?.('seed'));
  const rand = mulberry(Number.isFinite(seedParam) && seedParam ? seedParam * 7919 + 17 : (Date.now() & 0xffffff) + 1);

  game.settings?.define?.('arcadeDrift', false);

  /** Everything the view needs to draw. Arrays are mutated in place. */
  const S = {
    now: 0,
    route: null,
    boxes: [], // { idx, row, x, y, z, yaw, alive, respawnAt, bornAt, snapped }
    pads: [], // { x, y, z, yaw, pitch, width, length, snapped, s }
    ents: [], // active item entities, see spawn()
    version: 0, // bumped when boxes / pads are created, moved or removed
    rs: new Map(), // racer -> per-racer item state
    stormLockUntil: 0,
    eid: 0,
    hits: 0, // counters for tests / telemetry
    blocks: 0,
    dodges: 0,
    uses: 0,
    maxControlLoss: 0,
    minHitGap: Infinity,
  };
  let view = null;
  let viewLoading = false;
  let disposed = false;
  let lastFrame = -1;
  let snapTimer = 0;
  let aiTimer = 0;
  let speedLinesOn = false;
  const offs = [];
  const cars = []; // slipstream scratch list
  const carPool = [];
  const _g = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  const _smp = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 6 };
  const _smp2 = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 6 };

  // ------------------------------------------------------------------------------ small helpers
  const emit = (name, payload) => events?.emit?.(name, payload);
  const fxSys = () => game.systems?.fx;
  function fx(kind, x, y, z, opts) {
    const f = fxSys();
    if (f?.emit) f.emit(kind, x, y, z, opts);
    else view?.burst?.(kind, x, y, z, opts);
  }
  const racers = () => race.racers || [];
  function racerById(id) {
    const list = racers();
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function newRacerState() {
    return {
      rolling: 0, charges: 0, gotAt: 0, invulnUntil: 0, lastHitAt: -1e9, shieldUntil: 0, expressUntil: 0,
      stormUntil: 0, boostUntil: 0, padUntil: 0, hazardFxAt: 0, sparkT: 0, flameT: 0, autopilot: false,
      ai: { readyAt: 0, useAt: 0, armed: false, mode: 'auto' },
    };
  }
  function rst(racer) {
    let s = S.rs.get(racer);
    if (!s) {
      s = newRacerState();
      S.rs.set(racer, s);
    }
    return s;
  }
  const isLocal = (r) => !r.isRemote;
  const alive = (r) => r && r.vehicle && !r.finished;
  const spinning = (r) => (r.spinUntil ?? -Infinity) > (race.time ?? 0);
  const halfOf = (v) => v.half || { x: 0.95, y: 0.7, z: 2.25 };

  /** Road surface height under (x, z); falls back to the hint (route y) while the road is not streamed in. */
  function groundY(x, z, yHint) {
    const w = game.world;
    if (!w?.ground) return yHint ?? w?.heightAt?.(x, z) ?? 0;
    const ref = yHint ?? w.heightAt?.(x, z) ?? 0;
    w.ground(x, z, ref + 0.8, _g);
    if (_g.edge || yHint == null) return _g.y;
    return Math.max(_g.y, yHint); // terrain is burned ~0.25 m below unloaded roads
  }
  function sample(s, out) {
    if (race.sample) return race.sample(s, out);
    return samplePath(s, out);
  }

  // ------------------------------------------------------------------------- route preparation
  let pathCum = null; // cumulative length per path index
  function preparePath(route) {
    const p = route.path;
    const n = p.length >> 1;
    pathCum = new Float32Array(n + 1);
    for (let i = 1; i < n; i++) pathCum[i] = pathCum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
    pathCum[n] = pathCum[n - 1] + (route.type === 'circuit' ? Math.hypot(p[0] - p[2 * n - 2], p[1] - p[2 * n - 1]) : 0);
  }
  function pathPoint(route, i, out) {
    const p = route.path;
    const n = p.length >> 1;
    const closed = route.type === 'circuit';
    i = closed ? ((i % n) + n) % n : clamp(i, 0, n - 1);
    const a = closed ? (i - 1 + n) % n : Math.max(0, i - 1);
    const b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    out.x = p[2 * i];
    out.z = p[2 * i + 1];
    out.yaw = Math.atan2(p[2 * b] - p[2 * a], -(p[2 * b + 1] - p[2 * a + 1]));
    out.halfWidth = route.halfWidth?.[i] ?? 6;
    out.s = pathCum[i];
    return out;
  }
  /** Fallback for race.sample when the race object has none (tests): linear walk over the path. */
  function samplePath(s, out) {
    const route = S.route;
    const p = route.path;
    const n = p.length >> 1;
    const total = pathCum[n] || pathCum[n - 1];
    if (route.type === 'circuit') s = ((s % total) + total) % total;
    else s = clamp(s, 0, total);
    let i = Math.min(n - 1, Math.floor((s / total) * n));
    while (i > 0 && pathCum[i] > s) i--;
    while (i < n - 1 && pathCum[i + 1] <= s) i++;
    const j = i + 1 < n ? i + 1 : route.type === 'circuit' ? 0 : i;
    const seg = (i + 1 <= n ? pathCum[i + 1] : pathCum[i]) - pathCum[i] || 1;
    const f = clamp((s - pathCum[i]) / seg, 0, 1);
    out.x = p[2 * i] + (p[2 * j] - p[2 * i]) * f;
    out.z = p[2 * i + 1] + (p[2 * j + 1] - p[2 * i + 1]) * f;
    out.yaw = i === j ? pathPoint(route, i, _smp2).yaw : Math.atan2(p[2 * j] - p[2 * i], -(p[2 * j + 1] - p[2 * i + 1]));
    out.halfWidth = route.halfWidth?.[i] ?? 6;
    out.y = game.world?.heightAt?.(out.x, out.z) ?? 0;
    return out;
  }
  function routeY(s, x, z) {
    if (!race.sample) return undefined;
    const y = race.sample(s, _smp2).y;
    return Number.isFinite(y) ? y : undefined;
  }

  function setup() {
    clearAll();
    const route = race.route;
    if (!route || !route.path || route.path.length < 8) return;
    S.route = route;
    preparePath(route);
    const n = route.path.length >> 1;
    const total = pathCum[n] || pathCum[n - 1];
    const pt = { x: 0, z: 0, yaw: 0, halfWidth: 6, s: 0 };

    let rows = route.itemRows;
    let pads = route.boostPads;
    if (route.noItems) rows = [];
    else if (!rows || !rows.length) {
      rows = [];
      for (let s = AUTO_ROW_EVERY * 0.5; s < total - 60; s += AUTO_ROW_EVERY) rows.push(indexAt(s));
    }
    if (!pads) {
      pads = [];
      for (let s = AUTO_PAD_EVERY * 0.35; s < total - 60; s += AUTO_PAD_EVERY) pads.push({ i: indexAt(s), lateral: 0 });
    }

    rows.forEach((idx, row) => {
      pathPoint(route, idx, pt);
      const usable = Math.max(0, pt.halfWidth - T.BOX_EDGE_MARGIN) * 2;
      const count = usable >= T.BOX_SPACING * 4 ? 5 : usable >= T.BOX_SPACING * 3 ? 4 : usable >= T.BOX_SPACING * 1.6 ? 3 : 2;
      const spacing = Math.min(T.BOX_SPACING, usable / Math.max(1, count - 1));
      const rx = Math.cos(pt.yaw);
      const rz = Math.sin(pt.yaw);
      for (let k = 0; k < count; k++) {
        const lat = (k - (count - 1) / 2) * spacing;
        const x = pt.x + rx * lat;
        const z = pt.z + rz * lat;
        S.boxes.push({
          idx: S.boxes.length, row, x, y: groundY(x, z, routeY(pt.s, x, z)), z, yaw: pt.yaw,
          alive: true, respawnAt: 0, bornAt: -10, snapped: false, phase: (row * 0.37 + k * 0.21) % 1,
        });
      }
    });
    for (const p of pads) {
      pathPoint(route, p.i, pt);
      const lat = clamp(p.lateral || 0, -(pt.halfWidth - T.PAD_WIDTH / 2 - 0.3), pt.halfWidth - T.PAD_WIDTH / 2 - 0.3);
      const x = pt.x + Math.cos(pt.yaw) * lat;
      const z = pt.z + Math.sin(pt.yaw) * lat;
      const pad = { x, y: 0, z, yaw: pt.yaw, pitch: 0, width: T.PAD_WIDTH, length: T.PAD_LENGTH, snapped: false, s: pt.s };
      seatPad(pad, routeY(pt.s, x, z));
      S.pads.push(pad);
    }
    S.version++;
    snapTimer = 0;
  }
  function indexAt(s) {
    const n = S.route.path.length >> 1;
    let i = 0;
    while (i < n - 1 && pathCum[i + 1] <= s) i++;
    return i;
  }
  /** Seat a pad on the surface: height at its centre and the pitch from the heights at both ends. */
  function seatPad(pad, yHint) {
    const fxx = Math.sin(pad.yaw);
    const fzz = -Math.cos(pad.yaw);
    const h = pad.length / 2;
    const yc = groundY(pad.x, pad.z, yHint);
    const onRoad = !!_g.edge;
    const yf = groundY(pad.x + fxx * h, pad.z + fzz * h, yc);
    const yb = groundY(pad.x - fxx * h, pad.z - fzz * h, yc);
    pad.y = Math.max(yc, (yf + yb) / 2);
    pad.pitch = Math.atan2(yf - yb, pad.length);
    return onRoad;
  }
  function snapPass() {
    const w = game.world;
    if (!w?.ground || !game.focus) return;
    const fx0 = game.focus.x;
    const fz0 = game.focus.z;
    let changed = false;
    for (const b of S.boxes) {
      if (b.snapped || Math.abs(b.x - fx0) > SNAP_RADIUS || Math.abs(b.z - fz0) > SNAP_RADIUS) continue;
      w.ground(b.x, b.z, b.y + 0.8, _g);
      if (_g.edge) {
        if (Math.abs(_g.y - b.y) > 0.01) changed = true;
        b.y = _g.y;
        b.snapped = true;
      }
    }
    for (const p of S.pads) {
      if (p.snapped || Math.abs(p.x - fx0) > SNAP_RADIUS || Math.abs(p.z - fz0) > SNAP_RADIUS) continue;
      const y0 = p.y;
      const pitch0 = p.pitch;
      if (seatPad(p, p.y)) {
        p.snapped = true;
        if (Math.abs(p.y - y0) > 0.01 || Math.abs(p.pitch - pitch0) > 0.002) changed = true;
      } else {
        p.y = y0;
        p.pitch = pitch0;
      }
    }
    if (changed) S.version++;
  }
  function clearAll() {
    for (const [racer, st] of S.rs) {
      if (st.autopilot) setAutopilot(racer, st, false);
      if (st.shieldUntil > 0) racer.shield = false;
    }
    S.route = null;
    S.boxes.length = 0;
    S.pads.length = 0;
    S.ents.length = 0;
    S.rs.clear();
    S.stormLockUntil = 0;
    S.version++;
    slip.clear();
    drift.clear();
    if (speedLinesOn) {
      fxSys()?.speedLines?.(0);
      speedLinesOn = false;
    }
  }

  // ---------------------------------------------------------------------------- drift + draft
  const drift = createDriftBoost({
    onDrift(e, state, level, lost) {
      if (e.isPlayer) emit('drift', { state, level, lost: !!lost, color: DRIFT.COLORS[level] });
      else emit('racerDrift', { state, level, lost: !!lost, racer: e.racer, vehicle: e.vehicle });
      if (state === 'level' && !fxDraws(e)) burstAtRear(e.vehicle, DRIFT.COLORS[level], 10 + level * 4, 5);
    },
    onBoost(e, level, seconds) {
      if (e.racer) noteBoost(e.racer, seconds);
      if (e.isPlayer) emit('boost', { kind: 'drift', level, duration: seconds });
      else emit('racerBoost', { kind: 'drift', level, duration: seconds, racer: e.racer, vehicle: e.vehicle });
      burstAtRear(e.vehicle, DRIFT.COLORS[level], 8 + level * 6, 7);
    },
    sparks(e, level, dt) {
      if (level > 0 && fxDraws(e)) return;
      e.sparkT = (e.sparkT || 0) - dt;
      if (e.sparkT > 0) return;
      e.sparkT = SPARK_INTERVAL;
      rearSparks(e.vehicle, level);
    },
  });
  /** The fx system draws drift sparks (level 1+) and level-up pops itself for vehicles exposing driftLevel. */
  const fxDraws = (e) => e.synced && !!fxSys()?.emit;
  const slip = createSlipstream({
    onBoost(key, seconds, accel) {
      const r = racerById(key);
      if (!r) return;
      r.vehicle.boost?.(accel, seconds);
      noteBoost(r, seconds);
      if (r.isPlayer) {
        emit('boost', { kind: 'draft', level: 1, duration: seconds });
        fxSys()?.speedLines?.(1);
      } else emit('racerBoost', { kind: 'draft', level: 1, duration: seconds, racer: r, vehicle: r.vehicle });
    },
    onCharge(key, charge, strength) {
      const r = racerById(key);
      if (!r || !r.isPlayer) return;
      const f = fxSys();
      if (!f?.speedLines) return;
      if (charge > 0.04 && strength > 0) {
        f.speedLines(0.15 + 0.5 * charge);
        speedLinesOn = true;
      } else if (speedLinesOn && rst(r).boostUntil < S.now) {
        f.speedLines(0);
        speedLinesOn = false;
      }
    },
  });

  function rearPoint(v, side, out) {
    const d = v.spec?.dims;
    const back = (d?.wheelbase ?? halfOf(v).z * 1.2) / 2;
    const half = (d?.trackR ?? halfOf(v).x * 1.7) / 2;
    const c = Math.cos(v.yaw);
    const s = Math.sin(v.yaw);
    out.x = v.pos.x - s * back + c * half * side;
    out.z = v.pos.z + c * back + s * half * side;
    out.y = v.pos.y + 0.12;
    return out;
  }
  const _rp = { x: 0, y: 0, z: 0 };
  function rearSparks(v, level) {
    const color = DRIFT.COLORS[level];
    const n = level === 0 ? 1 : level;
    const back = -Math.abs(v.speed || 0) * 0.15;
    const vx = Math.sin(v.yaw) * back;
    const vz = -Math.cos(v.yaw) * back;
    for (let side = -1; side <= 1; side += 2) {
      rearPoint(v, side, _rp);
      fx('spark', _rp.x, _rp.y, _rp.z, {
        count: n, vx, vy: 1.6 + level * 0.5, vz, spread: 1.6 + level * 0.5, size: 0.1 + level * 0.035,
        life: 0.22 + level * 0.06, color, gravity: 9,
      });
    }
  }
  function burstAtRear(v, color, count, spread) {
    for (let side = -1; side <= 1; side += 2) {
      rearPoint(v, side, _rp);
      fx('spark', _rp.x, _rp.y + 0.1, _rp.z, { count, vy: 3, spread, size: 0.2, life: 0.4, color, gravity: 9 });
    }
  }
  function noteBoost(racer, seconds) {
    const st = rst(racer);
    st.boostUntil = Math.max(st.boostUntil, S.now + seconds);
  }
  function boost(racer, accel, seconds, kind, level) {
    racer.vehicle.boost?.(accel, seconds);
    noteBoost(racer, seconds);
    if (racer.isPlayer) emit('boost', { kind, level, duration: seconds });
    else emit('racerBoost', { kind, level, duration: seconds, racer, vehicle: racer.vehicle });
  }

  function trackVehicles(racing) {
    const list = racers();
    if (race.state && race.state !== 'idle' && list.length) {
      if (drift.entries.has(PLAYER_KEY)) drift.untrack(PLAYER_KEY);
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (r.vehicle && isLocal(r)) own(drift.track(r.id, r.vehicle, { isPlayer: !!r.isPlayer, racer: r }));
      }
      for (const key of drift.entries.keys()) if (!racerById(key)) drift.untrack(key);
      return racing;
    }
    // Free roam: the player's car only, with the 'arcadeDrift' setting. A car that is in 'arcade'
    // handling anyway (the player's 'handling' setting) charges its own drift, and this plug-in is
    // the one that pays it out (vehicle.autoDriftBoost is off while the plug-in exists).
    for (const key of drift.entries.keys()) if (key !== PLAYER_KEY) drift.untrack(key);
    const v = game.player?.vehicle;
    const roam = game.mode == null || game.mode === 'roam';
    const on = !!v && roam && (!!game.settings?.get?.('arcadeDrift') || v.handling === 'arcade');
    if (on) own(drift.track(PLAYER_KEY, v, { isPlayer: true }));
    else if (drift.entries.has(PLAYER_KEY)) drift.untrack(PLAYER_KEY);
    return on;
  }
  /** docs/contracts/vehicle.md: while this plug-in pays the drift boost the Vehicle must not fire its own. */
  function own(entry) {
    if (entry.vehicle.autoDriftBoost) entry.vehicle.autoDriftBoost = false;
  }

  // ------------------------------------------------------------------------------- hit rules
  /**
   * The only way an item affects a racer. Returns 'hit' | 'blocked' | 'immune'.
   * spec: { kind:'spin'|'slow'|'bump', seconds, by (racer|null), item, style? }
   */
  function hit(racer, spec) {
    if (!alive(racer)) return 'immune';
    const st = rst(racer);
    const now = S.now;
    if (st.expressUntil > now || now < st.invulnUntil) return 'immune';
    if (racer.shield) {
      racer.shield = false;
      st.shieldUntil = 0;
      st.invulnUntil = now + T.BLOCK_GRACE;
      S.blocks++;
      const v = racer.vehicle;
      fx('star', v.pos.x, v.pos.y + 1.6, v.pos.z, { count: 14, spread: 6, size: 0.3, life: 0.5, color: 0xffc400 });
      emit('itemBlocked', { ...itemInfo(spec.item), by: spec.by || null, victim: racer, isPlayer: !!racer.isPlayer });
      return 'blocked';
    }
    const seconds = spec.kind === 'spin' ? Math.min(spec.seconds, T.CONTROL_LOSS_MAX) : spec.seconds;
    S.minHitGap = Math.min(S.minHitGap, now - st.lastHitAt);
    if (spec.kind === 'spin') S.maxControlLoss = Math.max(S.maxControlLoss, seconds);
    st.lastHitAt = now;
    st.invulnUntil = now + Math.max(T.MIN_HIT_GAP, Math.min(seconds, T.CONTROL_LOSS_MAX) + T.INVULN_AFTER);
    S.hits++;
    drift.markLost(racer.id);
    const payload = { kind: spec.kind, seconds, by: spec.by || null, item: spec.item, style: spec.style };
    if (race.hit) race.hit(racer, payload);
    else emit('itemHit', { ...itemInfo(spec.item), by: spec.by || null, victim: racer, kind: spec.kind, seconds });
    return 'hit';
  }

  // ---------------------------------------------------------------------------------- entities
  function spawn(e) {
    e.age = 0;
    e.dead = false;
    if (e.id == null) e.id = 'L' + ++S.eid;
    S.ents.push(e);
    return e;
  }
  function entById(id) {
    for (let i = 0; i < S.ents.length; i++) if (S.ents[i].id === id) return S.ents[i];
    return null;
  }
  function hazardCount() {
    let n = 0;
    for (const e of S.ents) if (e.type === 'puddle' || e.type === 'cone') n++;
    return n;
  }
  function trimHazards() {
    if (hazardCount() <= T.MAX_HAZARDS) return;
    for (const e of S.ents) {
      if (e.type === 'puddle' || (e.type === 'cone' && e.state === 'rest')) {
        e.dead = true;
        return;
      }
    }
  }
  function racerAhead(racer) {
    let best = null;
    let bestGap = Infinity;
    for (const r of racers()) {
      if (r === racer || !alive(r)) continue;
      const gap = r.s - racer.s;
      if (gap > 0 && gap < bestGap) {
        bestGap = gap;
        best = r;
      }
    }
    return best;
  }
  function racerBehind(racer) {
    let best = null;
    let bestGap = Infinity;
    for (const r of racers()) {
      if (r === racer || !alive(r)) continue;
      const gap = racer.s - r.s;
      if (gap > 0 && gap < bestGap) {
        bestGap = gap;
        best = r;
      }
    }
    return best;
  }
  function lateralOf(racer) {
    const v = racer.vehicle;
    const pr = race.project?.(v.pos.x, v.pos.z, racer.s);
    if (pr && Number.isFinite(pr.lateral)) return pr.lateral;
    sample(racer.s, _smp2);
    return (v.pos.x - _smp2.x) * Math.cos(_smp2.yaw) + (v.pos.z - _smp2.z) * Math.sin(_smp2.yaw);
  }

  /**
   * Run an item for `racer` (local use and remote replay share this).
   * o: { mode:'forward'|'behind'|'auto', eid, targetId, at:{x,y,z,yaw} } - filled in for the net message.
   */
  function activate(racer, id, o) {
    const v = racer.vehicle;
    const st = rst(racer);
    const now = S.now;
    const local = isLocal(racer);
    const at = o.at || (o.at = { x: v.pos.x, y: v.pos.y, z: v.pos.z, yaw: v.yaw });
    const fwx = Math.sin(at.yaw);
    const fwz = -Math.cos(at.yaw);
    if (o.eid == null) o.eid = racer.id + ':' + ++S.eid;
    S.uses++;
    switch (id) {
      case 'double_double':
      case 'triple_shot': {
        const triple = id === 'triple_shot';
        if (local) boost(racer, triple ? T.TRIPLE_ACCEL : T.COFFEE_ACCEL, triple ? T.TRIPLE_SECONDS : T.COFFEE_SECONDS, 'item', 2);
        else noteBoost(racer, triple ? T.TRIPLE_SECONDS : T.COFFEE_SECONDS);
        // the empty cup tumbles away behind the car
        spawn({
          type: 'cup', id: o.eid, x: at.x - fwx * 2, y: at.y + 1.3, z: at.z - fwz * 2, yaw: at.yaw,
          vx: (v.vel?.x ?? 0) * 0.55, vy: 5.5, vz: (v.vel?.z ?? 0) * 0.55, rot: 0, life: 1.3,
        });
        fx('steam', at.x - fwx * 2.2, at.y + 0.6, at.z - fwz * 2.2, { count: 8, spread: 2.5, size: 0.7, life: 0.7, color: 0xf2f2f2 });
        break;
      }
      case 'seagull': {
        const target = o.targetId !== undefined ? racerById(o.targetId) : racerAhead(racer);
        o.targetId = target ? target.id : null;
        spawn({
          type: 'gull', id: o.eid, owner: racer, target, state: 'fly', s: racer.s + 2, lat: lateralOf(racer),
          x: at.x, y: at.y + 1.8, z: at.z, yaw: at.yaw, t2: 0, warned: false, bank: 0,
        });
        fx('leaf', at.x, at.y + 2, at.z, { count: 5, spread: 3, size: 0.22, life: 0.7, color: 0xffffff });
        break;
      }
      case 'puddle': {
        const x = at.x - fwx * T.PUDDLE_DROP;
        const z = at.z - fwz * T.PUDDLE_DROP;
        const y = groundY(x, z, at.y);
        spawn({
          type: 'puddle', id: o.eid, owner: racer, x, y, z, yaw: at.yaw, r: T.PUDDLE_RADIUS, hits: 0,
          armAt: now + T.PUDDLE_ARM, ownerSafeUntil: now + T.OWNER_IMMUNE, dieAt: now + T.PUDDLE_LIFE,
        });
        fx('splash', x, y + 0.1, z, { count: 12, spread: 3.5, size: 0.3, life: 0.5, color: 0x9fdcff });
        trimHazards();
        break;
      }
      case 'traffic_cone': {
        let mode = o.mode;
        if (mode !== 'forward' && mode !== 'behind') mode = T.CONE_DEFAULT_FORWARD ? 'forward' : 'behind';
        o.mode = mode;
        if (mode === 'behind') {
          const x = at.x - fwx * T.CONE_DROP;
          const z = at.z - fwz * T.CONE_DROP;
          spawn({
            type: 'cone', id: o.eid, owner: racer, state: 'rest', x, y: groundY(x, z, at.y), z, yaw: at.yaw,
            vx: 0, vy: 0, vz: 0, rot: 0, tilt: 0, ownerSafeUntil: now + T.OWNER_IMMUNE, dieAt: now + T.CONE_LIFE,
          });
        } else {
          const sp = Math.abs(o.speed ?? v.speed ?? 0) + T.CONE_LOB_SPEED;
          o.speed = Math.abs(o.speed ?? v.speed ?? 0);
          spawn({
            type: 'cone', id: o.eid, owner: racer, state: 'fly', x: at.x + fwx * 2.4, y: at.y + 1.2, z: at.z + fwz * 2.4,
            yaw: at.yaw, vx: fwx * sp, vy: T.CONE_LOB_UP, vz: fwz * sp, rot: 0, tilt: 0,
            ownerSafeUntil: now + T.OWNER_IMMUNE + 1.5, dieAt: now + T.CONE_LIFE,
          });
        }
        trimHazards();
        break;
      }
      case 'umbrella': {
        racer.shield = true;
        st.shieldUntil = now + T.UMBRELLA_SECONDS;
        if (!S.ents.some((e) => e.type === 'umbrella' && e.racer === racer && !e.dead)) {
          spawn({ type: 'umbrella', id: o.eid, racer, x: at.x, y: at.y, z: at.z, yaw: at.yaw, open: 0 });
        }
        break;
      }
      case 'foghorn': {
        spawn({ type: 'ring', id: o.eid, x: at.x, y: at.y + 0.25, z: at.z, yaw: 0, radius: T.FOGHORN_RADIUS, life: T.FOGHORN_RING_TIME });
        fxSys()?.shockwave?.(at.x, at.y + 0.2, at.z, T.FOGHORN_RADIUS, 0xffe9a0, T.FOGHORN_RING_TIME);
        const R2 = T.FOGHORN_RADIUS * T.FOGHORN_RADIUS;
        for (const r of racers()) {
          if (r === racer || !alive(r) || !isLocal(r)) continue;
          const rv = r.vehicle;
          const dx = rv.pos.x - at.x;
          const dz = rv.pos.z - at.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > R2 || Math.abs(rv.pos.y - at.y) > 5) continue;
          const res = hit(r, { kind: 'slow', seconds: T.FOGHORN_SLOW, by: racer, item: 'foghorn' });
          if (res === 'hit' && rv.vel) {
            const d = Math.sqrt(d2) || 1;
            const push = T.FOGHORN_SHOVE * (1 - (0.5 * d) / T.FOGHORN_RADIUS);
            rv.vel.x += (dx / d) * push;
            rv.vel.z += (dz / d) * push;
          }
          sendHit('foghorn', r, racer, o.eid, res);
        }
        for (const e of S.ents) {
          const dx = e.x - at.x;
          const dz = e.z - at.z;
          if (dx * dx + dz * dz > R2 * 1.6) continue;
          if (e.type === 'gull' && e.state !== 'leave') {
            e.state = 'leave';
            e.t2 = 0;
            fx('leaf', e.x, e.y, e.z, { count: 8, spread: 4, size: 0.22, life: 0.8, color: 0xffffff });
          } else if (e.type === 'cone' && e.state === 'rest') knockCone(e, dx, dz, 9);
        }
        break;
      }
      case 'storm_cloud': {
        S.stormLockUntil = now + T.STORM_COOLDOWN;
        let involved = !!racer.isPlayer;
        for (const r of racers()) {
          if (r === racer || !alive(r) || !(r.s > racer.s)) continue;
          if (!isLocal(r)) continue; // the victim's own client decides and reports back
          const res = hit(r, { kind: 'slow', seconds: T.STORM_SECONDS, by: racer, item: 'storm_cloud' });
          if (res === 'hit') {
            stormOn(r);
            if (r.isPlayer) involved = true;
          }
          sendHit('storm_cloud', r, racer, o.eid, res);
        }
        if (involved) fxSys()?.flash?.(0xdfe8ff, 0.55, 0.18);
        break;
      }
      case 'express': {
        st.expressUntil = now + T.EXPRESS_SECONDS;
        if (local) {
          boost(racer, T.EXPRESS_ACCEL, T.EXPRESS_SECONDS, 'item', 3);
          setAutopilot(racer, st, true);
        } else noteBoost(racer, T.EXPRESS_SECONDS);
        spawn({ type: 'express', id: o.eid, racer, x: at.x, y: at.y, z: at.z, yaw: at.yaw, k: 0 });
        break;
      }
      default:
        console.warn('[items] unknown item', id);
    }
  }
  function stormOn(r) {
    const st = rst(r);
    st.stormUntil = S.now + T.STORM_SECONDS;
    const v = r.vehicle;
    if (!S.ents.some((e) => e.type === 'cloud' && e.racer === r && !e.dead)) {
      spawn({ type: 'cloud', racer: r, x: v.pos.x, y: v.pos.y, z: v.pos.z, yaw: v.yaw, k: 0 });
    }
    spawn({ type: 'bolt', x: v.pos.x, y: v.pos.y, z: v.pos.z, yaw: rand() * TAU, life: 0.22 });
    fx('spark', v.pos.x, v.pos.y + 0.6, v.pos.z, { count: 10, spread: 6, size: 0.22, life: 0.35, color: 0xfff2a0 });
  }
  /** Express: hand the steering to whoever can follow the route (race core, else the player's AI control). */
  function setAutopilot(racer, st, on) {
    if (st.autopilot === on) return;
    st.autopilot = on;
    if (race.autopilot) race.autopilot(racer, on);
    else if (racer.isPlayer && race.state && game.player?.setControl) game.player.setControl(on ? 'ai' : 'player');
  }
  function knockCone(e, dx, dz, speed) {
    const d = Math.hypot(dx, dz) || 1;
    e.state = 'knocked';
    e.vx = (dx / d) * speed + (rand() - 0.5) * 3;
    e.vz = (dz / d) * speed + (rand() - 0.5) * 3;
    e.vy = 5 + rand() * 2;
    e.t2 = 0;
  }

  function updateEnts(dt) {
    const now = S.now;
    const list = S.ents;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      e.age += dt;
      switch (e.type) {
        case 'gull':
          updateGull(e, dt);
          break;
        case 'puddle': {
          if (now >= e.dieAt) {
            e.dead = true;
            break;
          }
          if (now < e.armAt) break;
          const rr = (e.r + 0.7) * (e.r + 0.7);
          for (const r of racers()) {
            if (!alive(r) || !isLocal(r) || (r === e.owner && now < e.ownerSafeUntil)) continue;
            const v = r.vehicle;
            const dx = v.pos.x - e.x;
            const dz = v.pos.z - e.z;
            if (dx * dx + dz * dz > rr || Math.abs(v.pos.y - e.y) > 3) continue;
            const st = rst(r);
            if (now >= st.hazardFxAt) {
              st.hazardFxAt = now + 0.5;
              fx('splash', v.pos.x, e.y + 0.15, v.pos.z, { count: 14, spread: 5, vy: 3, size: 0.32, life: 0.55, color: 0x9fdcff });
            }
            const res = hit(r, { kind: 'spin', seconds: T.PUDDLE_SPIN, by: e.owner, item: 'puddle', style: 'slide' });
            if (res === 'immune') continue;
            e.hits++;
            if (e.hits >= T.PUDDLE_HITS) e.dieAt = Math.min(e.dieAt, now + 0.8);
            sendHit('puddle', r, e.owner, e.id, res);
          }
          break;
        }
        case 'cone':
          updateCone(e, dt);
          break;
        case 'cup':
          e.vy -= 14 * dt;
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          e.z += e.vz * dt;
          e.rot += dt * 11;
          if (e.age >= e.life) e.dead = true;
          break;
        case 'ring':
        case 'bolt':
          if (e.age >= e.life) e.dead = true;
          break;
        case 'umbrella': {
          const r = e.racer;
          const st = rst(r);
          const on = r.shield && st.shieldUntil > now && alive(r);
          if (!on && st.shieldUntil > 0) {
            // ran out, or race.hit consumed the shield on its own
            if (st.shieldUntil > now && !r.shield) {
              const v = r.vehicle;
              fx('star', v.pos.x, v.pos.y + 1.6, v.pos.z, { count: 10, spread: 5, size: 0.28, life: 0.45, color: 0xffc400 });
            }
            r.shield = false;
            st.shieldUntil = 0;
          }
          e.open += ((on ? 1 : 0) - e.open) * Math.min(1, dt * 12);
          if (!on && e.open < 0.04) e.dead = true;
          follow(e, r);
          break;
        }
        case 'cloud': {
          const r = e.racer;
          const on = rst(r).stormUntil > now && alive(r);
          e.k += ((on ? 1 : 0) - e.k) * Math.min(1, dt * 6);
          if (!on && e.k < 0.04) e.dead = true;
          follow(e, r);
          if (on && isLocal(r)) stormDrag(r, dt);
          break;
        }
        case 'express': {
          const r = e.racer;
          const st = rst(r);
          const on = st.expressUntil > now && alive(r);
          e.k += ((on ? 1 : 0) - e.k) * Math.min(1, dt * 8);
          follow(e, r);
          if (on) {
            if (isLocal(r)) expressRam(r);
            if (r.isPlayer) fxSys()?.speedLines?.(1);
          } else {
            if (st.autopilot) setAutopilot(r, st, false);
            if (e.k < 0.04) e.dead = true;
          }
          break;
        }
        default:
          e.dead = true;
      }
    }
    // compact
    let w = 0;
    for (let i = 0; i < list.length; i++) if (!list[i].dead) list[w++] = list[i];
    list.length = w;
  }
  function follow(e, r) {
    const v = r.vehicle;
    if (!v) return;
    e.x = v.pos.x;
    e.y = v.pos.y;
    e.z = v.pos.z;
    e.yaw = v.yaw;
  }
  /** Rain: the car cannot hold more than ~80 % of the pace it had (on top of race.hit's 'slow'). */
  function stormDrag(r, dt) {
    const v = r.vehicle;
    if (!v.vel) return;
    const st = rst(r);
    const sp = Math.hypot(v.vel.x, v.vel.z);
    if (st.stormCap == null || st.stormCapAt !== st.stormUntil) {
      st.stormCap = Math.max(16, sp * 0.8);
      st.stormCapAt = st.stormUntil;
    }
    if (sp > st.stormCap) {
      const k = Math.max(0, 1 - 1.6 * dt);
      v.vel.x *= k;
      v.vel.z *= k;
    }
  }
  /** Express rams racers it touches aside (a short 'bump'). */
  function expressRam(r) {
    const v = r.vehicle;
    for (const o of racers()) {
      if (o === r || !alive(o) || !isLocal(o)) continue;
      const ov = o.vehicle;
      const dx = ov.pos.x - v.pos.x;
      const dz = ov.pos.z - v.pos.z;
      if (dx * dx + dz * dz > 9 || Math.abs(ov.pos.y - v.pos.y) > 2.5) continue;
      if (hit(o, { kind: 'bump', seconds: T.EXPRESS_KNOCK, by: r, item: 'express' }) === 'hit' && ov.vel) {
        const side = dx * Math.cos(v.yaw) + dz * Math.sin(v.yaw) >= 0 ? 1 : -1;
        ov.vel.x += Math.cos(v.yaw) * side * 3.5;
        ov.vel.z += Math.sin(v.yaw) * side * 3.5;
      }
    }
  }
  function updateGull(e, dt) {
    const tg = e.target;
    e.t2 += dt;
    if (e.state === 'fly') {
      const tv = tg && alive(tg) ? tg.vehicle : null;
      if (e.age > T.GULL_LIFE || (tg && !tv)) {
        e.state = 'leave';
        e.t2 = 0;
        return;
      }
      const speed = Math.max(T.GULL_MIN_SPEED, (tv ? Math.abs(tv.speed || 0) : 0) + T.GULL_CLOSING);
      e.s += speed * dt;
      const tlat = tv ? lateralOf(tg) : 0;
      const dl = (tlat - e.lat) * Math.min(1, 2.2 * dt);
      e.lat += dl;
      e.bank = clamp(dl / Math.max(dt, 1e-3) / 6, -0.7, 0.7);
      sample(e.s, _smp);
      const rise = Math.min(T.GULL_HEIGHT, 1.8 + e.age * 9);
      e.x = _smp.x + Math.cos(_smp.yaw) * e.lat;
      e.z = _smp.z + Math.sin(_smp.yaw) * e.lat;
      e.gy = Number.isFinite(_smp.y) ? _smp.y : tv ? tv.pos.y : e.y - rise;
      e.y = e.gy + rise;
      e.yaw = _smp.yaw;
      if (!tv) return; // nobody ahead: it just flies up the road until GULL_LIFE
      const gap = tg.s - e.s;
      if (!e.warned && gap < T.GULL_WARN_RANGE) {
        e.warned = true;
        emit('itemWarning', {
          ...itemInfo('seagull'), by: e.owner, victim: tg, isPlayer: !!tg.isPlayer,
          seconds: Math.max(0, gap - T.GULL_DIVE_RANGE) / Math.max(1, speed - Math.abs(tv.speed || 0)) + T.GULL_DIVE_TIME,
        });
      }
      if (gap <= T.GULL_DIVE_RANGE) {
        e.state = 'dive';
        e.t2 = 0;
        e.x0 = e.x;
        e.y0 = e.y;
        e.z0 = e.z;
      }
    } else if (e.state === 'dive') {
      const tv = tg && tg.vehicle;
      if (!tv) {
        e.state = 'leave';
        e.t2 = 0;
        return;
      }
      const k = Math.min(1, e.t2 / T.GULL_DIVE_TIME);
      const kk = k * k;
      const px = e.x;
      const pz = e.z;
      e.x = e.x0 + (tv.pos.x - e.x0) * kk;
      e.z = e.z0 + (tv.pos.z - e.z0) * kk;
      e.y = e.y0 + (tv.pos.y + 1.3 - e.y0) * kk;
      e.gy = tv.pos.y;
      if (Math.abs(e.x - px) + Math.abs(e.z - pz) > 1e-4) e.yaw = Math.atan2(e.x - px, -(e.z - pz));
      e.bank = 0;
      if (k >= 1) resolveGull(e);
    } else {
      // leave: climb away and vanish
      e.y += (7 + e.t2 * 10) * dt;
      e.x += Math.sin(e.yaw + 0.5) * 26 * dt;
      e.z -= Math.cos(e.yaw + 0.5) * 26 * dt;
      e.bank = 0.5;
      if (e.t2 > 1.3) e.dead = true;
    }
  }
  function resolveGull(e) {
    const tg = e.target;
    e.state = 'leave';
    e.t2 = 0;
    if (!isLocal(tg)) return; // the victim's client reports the outcome
    const st = rst(tg);
    const v = tg.vehicle;
    let res;
    if (st.boostUntil > S.now && st.expressUntil <= S.now) {
      res = 'dodged';
      S.dodges++;
      fx('star', v.pos.x, v.pos.y + 1.5, v.pos.z, { count: 6, spread: 4, size: 0.25, life: 0.4, color: 0xffffff });
      emit('itemDodged', { ...itemInfo('seagull'), by: e.owner, victim: tg, isPlayer: !!tg.isPlayer });
    } else {
      res = hit(tg, { kind: 'spin', seconds: T.GULL_SPIN, by: e.owner, item: 'seagull' });
      if (res !== 'immune') {
        fx('leaf', v.pos.x, v.pos.y + 1.4, v.pos.z, { count: 16, spread: 6, vy: 3, size: 0.24, life: 0.9, color: 0xffffff, gravity: 3 });
      }
    }
    sendHit('seagull', tg, e.owner, e.id, res);
  }
  function updateCone(e, dt) {
    const now = S.now;
    if (now >= e.dieAt) {
      e.dead = true;
      return;
    }
    if (e.state === 'fly') {
      e.vy -= T.CONE_GRAVITY * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.z += e.vz * dt;
      e.rot += dt * 9;
      if (e.vy < 0) {
        const gy = groundY(e.x, e.z, e.y + 0.5);
        if (e.y <= gy) {
          e.y = gy;
          e.state = 'rest';
          e.rot = 0;
          e.vx = e.vy = e.vz = 0;
          fx('dust', e.x, e.y + 0.1, e.z, { count: 6, spread: 2.5, size: 0.5, life: 0.5 });
        }
      }
      return;
    }
    if (e.state === 'knocked') {
      e.t2 += dt;
      e.vy -= T.CONE_GRAVITY * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.z += e.vz * dt;
      e.rot += dt * 14;
      e.tilt += dt * 9;
      if (e.t2 > 1.4) e.dead = true;
      return;
    }
    for (const r of racers()) {
      if (!alive(r) || !isLocal(r) || (r === e.owner && now < e.ownerSafeUntil)) continue;
      const v = r.vehicle;
      const dx = e.x - v.pos.x;
      const dz = e.z - v.pos.z;
      if (dx * dx + dz * dz > 16 || Math.abs(v.pos.y - e.y) > 2.5) continue;
      const c = Math.cos(v.yaw);
      const s = Math.sin(v.yaw);
      const lx = dx * c + dz * s;
      const lz = dx * s - dz * c;
      const h = halfOf(v);
      if (Math.abs(lx) > h.x + T.CONE_RADIUS || Math.abs(lz) > h.z + T.CONE_RADIUS) continue;
      const res = hit(r, { kind: 'bump', seconds: T.CONE_BUMP, by: e.owner, item: 'traffic_cone' });
      knockCone(e, s * 2 + dx, -c * 2 + dz, Math.min(18, 5 + Math.abs(v.speed || 0) * 0.5));
      fx('debris', e.x, e.y + 0.4, e.z, { count: 6, spread: 5, size: 0.18, life: 0.6, color: 0xff6a13 });
      sendHit('traffic_cone', r, e.owner, e.id, res);
      return;
    }
  }

  // --------------------------------------------------------------------------- boxes and pads
  function startRoulette(racer) {
    const st = rst(racer);
    st.rolling = T.ROULETTE;
    emit('itemRoulette', { by: racer, racerId: racer.id, isPlayer: !!racer.isPlayer, seconds: T.ROULETTE });
  }
  function pick(box, racer, fromNet) {
    box.alive = false;
    box.respawnAt = S.now + T.BOX_RESPAWN;
    fx('star', box.x, box.y + T.BOX_HOVER, box.z, { count: 10, spread: 5, vy: 2, size: 0.3, life: 0.5, color: 0xffd23a });
    fx('glow', box.x, box.y + T.BOX_HOVER, box.z, { count: 1, size: 2.4, life: 0.25, color: 0xfff1b0 });
    if (fromNet || !racer) return;
    const st = rst(racer);
    if (!racer.item && st.rolling <= 0 && race.state === 'racing') startRoulette(racer);
    send({ k: 'b', n: box.idx, r: racer.id });
  }
  function updateBoxes() {
    const now = S.now;
    const R2 = T.BOX_PICK_RADIUS * T.BOX_PICK_RADIUS;
    const list = racers();
    for (let i = 0; i < S.boxes.length; i++) {
      const b = S.boxes[i];
      if (!b.alive) {
        if (now >= b.respawnAt) {
          b.alive = true;
          b.bornAt = now;
          fx('star', b.x, b.y + T.BOX_HOVER, b.z, { count: 6, spread: 3, size: 0.22, life: 0.35, color: 0xffffff });
        }
        continue;
      }
      for (let k = 0; k < list.length; k++) {
        const r = list[k];
        if (!alive(r) || !isLocal(r)) continue;
        const v = r.vehicle;
        const dx = v.pos.x - b.x;
        const dz = v.pos.z - b.z;
        if (dx * dx + dz * dz > R2 || Math.abs(v.pos.y - b.y) > 4) continue;
        pick(b, r, false);
        break;
      }
    }
  }
  function updatePads() {
    const now = S.now;
    const list = racers();
    for (let i = 0; i < S.pads.length; i++) {
      const p = S.pads[i];
      const c = Math.cos(p.yaw);
      const s = Math.sin(p.yaw);
      for (let k = 0; k < list.length; k++) {
        const r = list[k];
        if (!alive(r) || !isLocal(r)) continue;
        const v = r.vehicle;
        const dx = v.pos.x - p.x;
        const dz = v.pos.z - p.z;
        if (dx * dx + dz * dz > 64) continue;
        const lat = dx * c + dz * s;
        const along = dx * s - dz * c;
        if (Math.abs(lat) > p.width / 2 + 0.6 || Math.abs(along) > p.length / 2 + 1.2 || Math.abs(v.pos.y - p.y) > 3) continue;
        const st = rst(r);
        if (now < st.padUntil) continue;
        st.padUntil = now + T.PAD_COOLDOWN;
        boost(r, T.PAD_BOOST_ACCEL, T.PAD_BOOST_SECONDS, 'pad', 1);
        fx('spark', v.pos.x, p.y + 0.3, v.pos.z, { count: 12, spread: 5, vy: 2.5, size: 0.2, life: 0.4, color: 0x5ff2ff });
      }
    }
  }

  // ------------------------------------------------------------------------------ use / give
  function give(racer, id, count) {
    if (!ITEMS[id]) return false;
    const st = rst(racer);
    racer.item = id;
    st.rolling = 0;
    st.charges = count ?? ITEMS[id].charges;
    st.gotAt = S.now;
    st.ai.readyAt = S.now + T.AI_REACT_MIN + (T.AI_REACT_MAX - T.AI_REACT_MIN) * rand();
    st.ai.armed = false;
    emit('itemGot', { ...itemInfo(id), by: racer, racerId: racer.id, isPlayer: !!racer.isPlayer, count: st.charges });
    return true;
  }
  function roll(racer) {
    const list = racers();
    let lead = racer.s;
    for (const r of list) if (r.s > lead) lead = r.s;
    return rollItem(racer.pos || 1, list.length, rand, {
      gapToLeader: lead - racer.s,
      stormLocked: S.now < S.stormLockUntil,
    });
  }
  function canUse(racer) {
    if (!racer || !racer.item || !alive(racer) || race.state !== 'racing') return false;
    const st = rst(racer);
    return st.rolling <= 0 && !spinning(racer) && st.expressUntil <= S.now;
  }
  /** Use the held item. mode: 'forward' | 'behind' | 'auto' (only the traffic cone cares). */
  function use(racer, mode = 'auto') {
    if (!canUse(racer)) return false;
    const st = rst(racer);
    const id = racer.item;
    const o = { mode };
    activate(racer, id, o);
    st.charges--;
    if (st.charges <= 0) racer.item = null;
    emit('itemUsed', { ...itemInfo(id), by: racer, racerId: racer.id, isPlayer: !!racer.isPlayer, remaining: Math.max(0, st.charges) });
    if (st.charges > 0) {
      st.ai.readyAt = S.now + 0.8 + rand() * 1.5;
      emit('itemGot', { ...itemInfo(id), by: racer, racerId: racer.id, isPlayer: !!racer.isPlayer, count: st.charges, again: true });
    }
    send(serialise({ type: 'use', item: id, racer, o }));
    return true;
  }

  function updateRacers(dt) {
    const now = S.now;
    for (const r of racers()) {
      if (!r.vehicle) continue;
      const st = rst(r);
      if (st.rolling > 0 && isLocal(r)) {
        st.rolling -= dt;
        if (st.rolling <= 0) give(r, roll(r));
      }
      // exhaust flames: the fx system draws them itself for every racer whose vehicle exposes 'boosting'
      if (st.boostUntil > now && (!fxSys()?.emit || r.vehicle.boosting === undefined)) {
        st.flameT -= dt;
        if (st.flameT <= 0) {
          st.flameT = FLAME_INTERVAL;
          const v = r.vehicle;
          const back = halfOf(v).z + 0.2;
          fx('flame', v.pos.x - Math.sin(v.yaw) * back, v.pos.y + 0.45, v.pos.z + Math.cos(v.yaw) * back, {
            count: 1, vx: -Math.sin(v.yaw) * 3, vz: Math.cos(v.yaw) * 3, spread: 0.8, size: 0.55, life: 0.22, color: 0xffa040,
          });
        }
      }
    }
  }
  function playerInput() {
    const input = game.input;
    if (!input?.pressed?.('useItem')) return;
    for (const r of racers()) {
      if (!r.isPlayer) continue;
      const behind = input.held?.('lookBack') || (input.value?.('brake') ?? 0) > 0.5;
      use(r, T.CONE_DEFAULT_FORWARD ? (behind ? 'behind' : 'forward') : behind ? 'forward' : 'behind');
      return;
    }
  }

  // ------------------------------------------------------------------------------ AI decisions
  function isStraight(s, dist) {
    const y0 = sample(s + 4, _smp).yaw;
    const y1 = sample(s + dist * 0.5, _smp).yaw;
    const y2 = sample(s + dist, _smp).yaw;
    return Math.abs(wrapAngle(y1 - y0)) < 0.16 && Math.abs(wrapAngle(y2 - y0)) < 0.22;
  }
  function gullThreat(racer) {
    for (const e of S.ents) {
      if (e.type === 'gull' && e.target === racer && e.state !== 'leave') return Math.max(0, racer.s - e.s);
    }
    return Infinity;
  }
  /** Does this AI want to use its item right now? Returns a mode string or null. */
  function aiWants(r, st) {
    const now = S.now;
    const held = now - st.gotAt;
    const ahead = racerAhead(r);
    const behind = racerBehind(r);
    const gapA = ahead ? ahead.s - r.s : Infinity;
    const gapB = behind ? r.s - behind.s : Infinity;
    switch (r.item) {
      case 'double_double':
      case 'triple_shot':
        if (st.boostUntil > now) return null;
        return isStraight(r.s, 80) || held > 10 ? 'auto' : null;
      case 'seagull':
        return (gapA > 10 && gapA < 180) || held > 16 ? 'auto' : null;
      case 'puddle':
        return (gapB > 3 && gapB < 16) || (held > 12 && !isStraight(r.s, 40)) || held > 22 ? 'behind' : null;
      case 'traffic_cone':
        if (gapB > 3 && gapB < 14) return 'behind';
        if (gapA > 14 && gapA < 38 && isStraight(r.s, gapA + 10)) return 'forward';
        return held > 22 ? 'behind' : null;
      case 'umbrella':
        return gullThreat(r) < 60 || gapB < 10 || held > 9 ? 'auto' : null;
      case 'foghorn': {
        if (gullThreat(r) < 22) return 'auto';
        const v = r.vehicle;
        for (const o of racers()) {
          if (o === r || !alive(o)) continue;
          const dx = o.vehicle.pos.x - v.pos.x;
          const dz = o.vehicle.pos.z - v.pos.z;
          if (dx * dx + dz * dz < 13 * 13) return 'auto';
        }
        return held > 25 ? 'auto' : null;
      }
      case 'storm_cloud':
        return ahead ? 'auto' : held > 20 ? 'auto' : null;
      case 'express':
        return 'auto';
      default:
        return null;
    }
  }
  function aiThink() {
    const now = S.now;
    for (const r of racers()) {
      if (!r.isAI || !r.item || !isLocal(r) || !canUse(r)) continue;
      const st = rst(r);
      if (now < st.ai.readyAt) continue;
      const mode = aiWants(r, st);
      if (!mode) {
        st.ai.armed = false;
        continue;
      }
      if (!st.ai.armed) {
        // human-like hesitation between noticing the chance and pressing the button
        st.ai.armed = true;
        st.ai.useAt = now + 0.15 + rand() * 0.55;
        st.ai.mode = mode;
        continue;
      }
      if (now >= st.ai.useAt) {
        st.ai.armed = false;
        use(r, mode);
      }
    }
  }

  // -------------------------------------------------------------------------------------- net
  // Racer ids on the wire. Every client calls its own car 'player' and the others by their net id (raceNet.js),
  // so a message that said "player used the cone" was applied to the receiver's own car. On the wire the
  // sender's car carries the sender's net id; the receiver turns its own net id back into its own car.
  function wireId(id) {
    const net = game.systems?.net;
    const me = racers().find((r) => r.isPlayer);
    return me && id === me.id && net?.id != null && netOnline() ? net.id : id;
  }
  function localId(id, fromId) {
    const net = game.systems?.net;
    const me = racers().find((r) => r.isPlayer);
    if (me && net?.id != null && id === net.id) return me.id;
    if (me && id === me.id && fromId != null) return fromId; // a sender that did not translate its own id
    return id;
  }

  /** Turn a local item event into a small plain message (JSON-safe, < 100 bytes). */
  function serialise(evt) {
    if (evt.type === 'use') {
      const o = evt.o;
      const m = {
        k: 'u', i: evt.item, r: wireId(evt.racer.id), e: o.eid,
        x: Math.round(o.at.x * 100) / 100, y: Math.round(o.at.y * 100) / 100, z: Math.round(o.at.z * 100) / 100,
        w: Math.round(o.at.yaw * 1000) / 1000,
      };
      if (o.targetId !== undefined) m.t = wireId(o.targetId);
      if (evt.item === 'traffic_cone') {
        m.m = o.mode;
        m.v = Math.round((o.speed || 0) * 10) / 10;
      }
      return m;
    }
    if (evt.type === 'hit') return { k: 'h', i: evt.item, v: wireId(evt.victim.id), b: evt.by ? wireId(evt.by.id) : null, e: evt.eid ?? null, o: evt.outcome };
    if (evt.type === 'box') return { k: 'b', n: evt.box, r: wireId(evt.racer.id) };
    return null;
  }
  function netOnline() {
    const net = game.systems?.net;
    return !!net && (net.state === 'online' || net.state === undefined);
  }
  function send(msg) {
    if (!msg) return;
    const rn = race.plugins?.net;
    if (rn?.sendItem) rn.sendItem(msg);
    else if (netOnline()) game.systems.net.send?.(NET_TYPE, msg, { reliable: true });
  }
  function sendHit(item, victim, by, eid, outcome) {
    if (outcome === 'immune') return;
    send(serialise({ type: 'hit', item, victim, by, eid, outcome }));
  }
  /** Apply a message produced by serialise() on another client. */
  function apply(msg, fromId) {
    if (!msg || !S.route) return false;
    if (msg.k === 'b') {
      const box = S.boxes[msg.n];
      if (box && box.alive) pick(box, racerById(localId(msg.r, fromId)), true);
      return true;
    }
    if (msg.k === 'u') {
      const racer = racerById(localId(msg.r, fromId));
      if (!racer || !racer.vehicle || !ITEMS[msg.i]) return false;
      const o = { mode: msg.m, eid: msg.e, at: { x: msg.x, y: msg.y, z: msg.z, yaw: msg.w }, speed: msg.v };
      if ('t' in msg) o.targetId = localId(msg.t, fromId);
      activate(racer, msg.i, o);
      if (racer.item === msg.i) racer.item = null;
      emit('itemUsed', { ...itemInfo(msg.i), by: racer, racerId: racer.id, isPlayer: false, remote: true });
      return true;
    }
    if (msg.k === 'h') {
      const victim = racerById(localId(msg.v, fromId));
      const by = msg.b != null ? racerById(localId(msg.b, fromId)) : null;
      const e = msg.e != null ? entById(msg.e) : null;
      if (e) {
        if (e.type === 'gull') {
          e.state = 'leave';
          e.t2 = 0;
        } else if (e.type === 'puddle') {
          e.hits++;
          if (e.hits >= T.PUDDLE_HITS) e.dieAt = Math.min(e.dieAt, S.now + 0.8);
        } else if (e.type === 'cone' && victim?.vehicle) {
          knockCone(e, e.x - victim.vehicle.pos.x, e.z - victim.vehicle.pos.z, 9);
        }
      }
      if (!victim || !victim.vehicle) return true;
      const v = victim.vehicle;
      if (msg.o === 'blocked') {
        victim.shield = false;
        rst(victim).shieldUntil = 0;
        fx('star', v.pos.x, v.pos.y + 1.6, v.pos.z, { count: 14, spread: 6, size: 0.3, life: 0.5, color: 0xffc400 });
      } else if (msg.o === 'hit') {
        if (msg.i === 'storm_cloud') stormOn(victim);
        else if (msg.i === 'seagull') fx('leaf', v.pos.x, v.pos.y + 1.4, v.pos.z, { count: 16, spread: 6, vy: 3, size: 0.24, life: 0.9, color: 0xffffff, gravity: 3 });
        else if (msg.i === 'puddle') fx('splash', v.pos.x, v.pos.y + 0.2, v.pos.z, { count: 14, spread: 5, vy: 3, size: 0.32, life: 0.55, color: 0x9fdcff });
        emit('itemHit', { ...itemInfo(msg.i), by, victim, remote: true });
      }
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------------------- life cycle
  function attachView() {
    if (view || viewLoading || disposed || !game.scene || typeof document === 'undefined') return;
    viewLoading = true;
    import('./itemModels.js')
      .then((m) => {
        if (!disposed) view = m.createItemView(game, S);
      })
      .catch((err) => console.error('[items] visuals failed to load', err))
      .finally(() => (viewLoading = false));
  }
  function pollState() {
    const st = race.state;
    if (st && st !== 'idle') {
      if (race.route && race.route !== S.route) setup();
    } else if (S.route) clearAll();
  }

  function update(dtArg) {
    if (disposed) return;
    const frame = game.time?.frame;
    if (frame != null) {
      if (frame === lastFrame) return; // race.js and the fallback system may both tick us
      lastFrame = frame;
    }
    const dt = game.time?.simDt ?? dtArg ?? 0;
    attachView();
    pollState();
    if (dt > 0) {
      S.now += dt;
      const racing = race.state === 'racing';
      const driftOn = trackVehicles(racing);
      drift.update(dt, () => driftOn);
      if (S.route) {
        if (racing) {
          const list = racers();
          cars.length = 0;
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            const v = r.vehicle;
            if (!v) continue;
            const c = carPool[cars.length] || (carPool[cars.length] = { key: null, x: 0, z: 0, yaw: 0, speed: 0, halfLen: 2.25, local: true, eligible: true });
            c.key = r.id;
            c.x = v.pos.x;
            c.z = v.pos.z;
            c.yaw = v.yaw;
            c.speed = v.speed || 0;
            c.halfLen = halfOf(v).z;
            c.local = isLocal(r);
            c.eligible = !r.finished && !spinning(r);
            cars.push(c);
          }
          slip.update(dt, cars);
          updateBoxes();
          updatePads();
          updateRacers(dt);
          playerInput();
          aiTimer -= dt;
          if (aiTimer <= 0) {
            aiTimer = T.AI_THINK;
            aiThink();
          }
        } else {
          // boxes keep respawning during intro / countdown / finish so the row is always full
          for (const b of S.boxes) if (!b.alive && S.now >= b.respawnAt) (b.alive = true), (b.bornAt = S.now);
        }
        updateEnts(dt);
        snapTimer -= dt;
        if (snapTimer <= 0) {
          snapTimer = SNAP_INTERVAL;
          snapPass();
        }
      }
    }
    view?.sync(dt);
  }

  function onState(state) {
    if (state === 'idle') {
      if (S.route) clearAll();
    } else if (race.route && race.route !== S.route) setup();
    else if (state === 'intro' || state === 'countdown') {
      // restart on the same route: fresh boxes, no leftovers
      if (S.route) setup();
    }
  }

  offs.push(
    events?.on?.('collision', (p) => {
      if (!p) return;
      const hard = (p.speed ?? 0) > WALL_HIT_SPEED || (p.speed == null && (p.impulse ?? 0) > 4000);
      if (!hard) return;
      const pr = racers().find((r) => r.isPlayer);
      drift.markLost(pr && drift.entries.has(pr.id) ? pr.id : PLAYER_KEY);
    }),
  );
  const net = game.systems?.net;
  if (net?.on) net.on(NET_TYPE, (data, fromId) => apply(data, fromId));
  else {
    // net is created after race in the boot order: hook up once everything exists
    offs.push(events?.once?.('booted', () => game.systems?.net?.on?.(NET_TYPE, (data, fromId) => apply(data, fromId))));
  }

  const plugin = {
    name: 'items',
    state: S,
    T,
    update,
    onState,
    use,
    give,
    canUse,
    hit,
    serialise,
    apply,
    stateOf: rst,
    drift,
    slip,
    startRoulette,
    setup,
    get view() {
      return view;
    },
    stats() {
      return { boxes: S.boxes.length, pads: S.pads.length, ents: S.ents.length, hits: S.hits, uses: S.uses };
    },
    dispose() {
      disposed = true;
      for (const e of drift.entries.values()) if (e.vehicle.autoDriftBoost === false) e.vehicle.autoDriftBoost = true;
      clearAll();
      for (const off of offs) off?.();
      view?.dispose();
      view = null;
    },
  };

  // race.js may only tick plug-ins while a race runs: a tiny system keeps the free-roam drift boost
  // (setting 'arcadeDrift') and the visuals alive. update() ignores a second call in the same frame.
  if (game.register && game.systems && !game.systems.raceItems) {
    game.register('raceItems', { update: (dt) => update(dt), stats: () => plugin.stats() });
  }
  return plugin;
}

export { SLIP, DRIFT };
