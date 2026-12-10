// Grand Prix race mode core (system 'race'; contracts: docs/contracts/shared-wave2.md C.1/C.2,
// ARCHITECTURE 6.1-6.3, details in docs/contracts/race.md).
//
// Public surface:
//   race.routes race.cups race.state race.route race.geom race.laps race.time race.speedClass
//   race.racers race.vehicles race.playerRacer race.wrongWay race.cup race.stats race.plugins
//   race.start(routeId, {laps, speedClass, aiCount, cup, timeTrial, skipIntro, goAt, remote})
//   race.startCup(cupId, opts)  race.nextCupRace()  race.abort()  race.restart()  race.skipIntro()
//   race.sample(s, out)  race.project(x, z, sHint, out)  race.hit(racer, {kind, seconds, by})
//   race.rescue(racer, reason)  race.autopilot(racer, on)  race.results  race.bestTime(routeId)
//   race.inCorridor(x, z, margin)  race.corridorActive     the closed track: props / traffic / pedestrians keep out
//   race.difficulty ('easy' | 'normal' | 'hard')           AI pace (classes.js DIFFICULTY)
// Events: raceState, raceCountdown, raceLap, racePosition, raceCheckpoint, raceFinish (6.2) plus
//   raceWrongWay {on}, raceRescue {id, isPlayer, reason}, raceIntro {route, skip}, raceStartBoost {level}.
//
// States: idle -> intro -> countdown -> racing -> finished -> idle.
import * as THREE from 'three';
import { RouteGeom, Progress, rankRacers, prepareRoute, EV_LAP, EV_CHECKPOINT, EV_FINISH, wrapAngle, formatTime, CUP_POINTS } from './routes.js';
import { SPEED_CLASSES, DIFFICULTY, raceSpec } from './classes.js';
import { RaceAI, pickOpponents, KinematicCar } from './ai.js';
import { Ghost } from './ghost.js';
import { fetchJSONOptional, dataUrl } from '../core/loader.js';
import { blockIndex, blockKey, rng } from '../core/geo.js';

// ---- tunables ---------------------------------------------------------------------------------
const INTRO_SECONDS = 7.5;
const INTRO_MIN_SECONDS = 1.2; // world streaming grace before the countdown may start
const FOREIGN_DEPTH = 1.5; // m inside the kerb line from which a world collider counts as standing on the track
const FOREIGN_ALONG = 0.8; // |cos| between a collider and the road direction above which it runs along the road
const SPAN_CENTRE = 1.0; // m: a collider across the road that comes this close to the route's centre line spans the road
const WALL_SCAN_STEP = 10; // m of route between two collider queries of the world-wall sweep
const WALL_SCAN_PER_FRAME = 8; // queries per frame
const WALL_SCAN_BEHIND = 120; // m behind the player's car ...
const WALL_SCAN_AHEAD = 620; // ... to this far ahead of it is swept (about what is streamed in)
const WALL_Y_BELOW = 0.3; // a collider must reach this far above the road surface ...
const WALL_Y_ABOVE = 1.6; // ... and start below this height above it to matter to a car on the route
const SHORT_RACE_M = 2600; // races shorter than this (under a minute in the sport class) ...
const SHORT_HIT_SCALE = 0.6; // ... shorten every item hit to this share: one hit must not decide a 40 s sprint
// A spin is whole turns that end on the road direction (see _applySpin, yaw rate limited to 14 rad/s): under about
// 0.9 s one turn cannot be finished and the car came out of the "spin" sideways at full speed (seen 06:59 on
// georgia_street_dash: three cars took 4 s each to recover, spread 36.8 %). So a spin is never shortened below
// this; in short races it costs less speed instead.
const SPIN_MIN_SECONDS = 0.95;
const SHORT_SPIN_KEEP = 0.75; // share of its speed a car keeps through a spin-out in a short race (SPIN_KEEP otherwise)
const KERB_PROBE_STEP = 0.5; // m between two road-surface probes outwards from the route's centre line
const KERB_CLEAR = 0.35; // m a car's side keeps from the real kerb where the corridor is wider than the carriageway
const KERB_HALF_LEN = 5.5; // m: each probed kerb point stands for this much kerb either way along the route
const KERB_Y_TOL = 1.0; // m a surface may differ from the route's height and still be the same carriageway
const GHOST_AFTER_SPIN = 0.8; // s a car stays ghosted to other cars after a spin-out ended
const GHOST_AFTER_RESCUE = 2.0; // s after being put back on the track
const GHOST_CLEAR_DIST = 5.2; // m to the nearest car before a ghosted car turns solid again
const GHOST_BLINK_HZ = 9;
const ZONE_GHOST_HOLD = 0.6; // s an AI car stays ghosted after leaving a hairpin zone (then turns solid once clear)
// The corridor is closed everywhere (see _holdInCorridor): the fence line of the dressing is at halfWidth + 0.8 m
// (trackLayout.js: wallOff of the fence runs), half a car is 0.95 m.
const HOLD_EDGE = -0.05; // m beyond halfWidth where the centre of a car is held
const HOLD_MAX = 4; // m: a car already further out than this is left to the rescue logic (no big jumps)
const HOLD_OTHER_STRETCH = -1.0; // m (margin): deeper than this inside another stretch of the corridor = not held
const HOLD_LOG_MAX = 300; // hold start points kept in stats.holdAt (tools/test_race2.mjs measures them against the barriers)
const HOLD_END_FREE = 6; // m at both ends of an open route where nothing is held (run-out after the line)
const SPIN_RATE = 7.5; // rad/s of a spin-out
const SPIN_KEEP = 0.5; // share of its speed a car keeps through a spin-out
const SPIN_SLIDE_MIN = 6; // m/s: slower cars spin on the spot
const SLOW_SHARE = 0.55; // 'slow' hits hold a car to this share of the class top speed
const SLOW_DECEL = 14; // m/s^2 at which a 'slow' hit takes the speed off
const INTRO_WORLD_TIMEOUT = 14;
const INTRO_TRACK_TIMEOUT = 20; // s the countdown waits for the track dressing (barriers + their colliders) at most (a busy CPU delayed it 6 s past 9 s once)
const PROP_SCAN_INTERVAL = 0.5; // s between looks for foreign objects standing in the corridor
const PROP_SCAN_RADIUS = 420; // m around the streaming focus
const SPLITS_KEY = 'vansim.raceSplits.v1'; // localStorage: best checkpoint splits per route / lap count / class
const INTRO_FLY_DIST = 520; // m of route the intro camera travels back towards the grid
const COUNTDOWN_LEAD = 0.9; // s between the end of the intro and "3"
const START_PERFECT = [-0.55, -0.02]; // throttle first pressed in this window (s before GO): big boost
const START_GOOD = [-1.15, -0.55]; // small boost
const START_BOG = -1.6; // held since before this: wheelspin, bog down
const BOG_SECONDS = 0.85;
const START_BOOSTS = [null, [4.5, 0.8], [7.5, 1.3]]; // [accel m/s^2, seconds] per level
const START_TEXT = ['WHEELSPIN!', '', 'GOOD START!', 'ROCKET START!']; // by level + 1 (-1 bog, 0 none, 1 good, 2 perfect)
const FINISH_SLOWMO = 0.3;
const FINISH_SLOWMO_SECONDS = 2.4; // real seconds
const RESCUE_OFF_TRACK = 25; // m beyond the corridor edge
const RESCUE_OFF_TIME = 0.8;
const RESCUE_OUTSIDE = 1.5; // m beyond the corridor edge (= behind the barriers) ...
const RESCUE_OUTSIDE_TIME = 3; // ... for this long is out of bounds too
const RESCUE_STUCK_TIME = 4;
const RESCUE_WATER_TIME = 0.9;
const RESCUE_FREEZE = 0.7; // s the car is held after a rescue
const WRONG_WAY_TIME = 1.4;
const WRONG_WAY_COS = -0.25;
const TRAFFIC_RADIUS = 420;
const MARKER_RANGE = 700; // m: start markers are drawn within this distance
const MARKER_RADIUS = 6;
const MARKER_STOP_TIME = 0.9;
const Y_REFRESH_PER_FRAME = 60; // route vertices re-seated on streamed road surface per frame
const POS_FACTOR = [1, 0.62, 0.42, 0.28, 0.18, 0.12, 0.08, 0.05];
const CUP_BONUS = [6000, 3000, 1500];

export { SPEED_CLASSES, DIFFICULTY, raceSpec };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const _g = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, x: 0, z: 0 };
const _s = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 4, k: 0, i: 0 };
const _s2 = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 4, k: 0, i: 0 };
const _pr = { s: 0, lateral: 0, dist: 0, i: 0 };
const _v = new THREE.Vector3();
const _props = [];
const _walls = [];
const _rs = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, sidewalk: false };
/** Identity of a static collider segment (the world reuses the objects in its out[] array). */
const wallKey = (w) => (Math.round(w.x1 * 16) * 73856093) ^ (Math.round(w.z1 * 16) * 19349663) ^ (Math.round(w.x2 * 16) * 83492791) ^ (Math.round(w.z2 * 16) * 15485863);

export function create(game) {
  return new RaceSystem(game);
}

class RaceSystem {
  constructor(game) {
    this.game = game;
    this.routes = [];
    this.cups = [];
    this.state = 'idle';
    this.route = null;
    this.geom = null;
    this.laps = 0;
    this.time = 0;
    this.speedClass = 'sport';
    this.difficulty = 'normal';
    this.racers = [];
    this.vehicles = []; // AI cars as dynamic obstacles
    this.playerRacer = null;
    this.wrongWay = false;
    this.cup = null;
    this.results = null;
    this.plugins = {};
    this.stats = { rescues: 0, aiRescues: 0, aiCollisions: 0, playerCollisions: 0, minFps: 999, lapTimes: [] };
    this.opts = null;
    this.timeTrial = false;
    this._geoms = new Map();
    this._mods = {}; // lazily imported neighbours: Vehicle, buildCar, CARS, getCar, vehicleParams, Drivetrain
    this._playerDyn = []; // the player's vehicle as an obstacle for AI cars while a race runs
    this._rank = [];
    this._introT = 0;
    this._stateT = 0;
    this._markers = null;
    this._overlay = null;
    this._standIn = null;
    this._autoPlayer = false;
    this._trafficT = 0;
    this._yCursor = 0;
    this.ai = new RaceAI(game, this);
    this.ghost = new Ghost(game, this);
  }

  // ------------------------------------------------------------------------------------ boot
  async init(game) {
    const data = await fetchJSONOptional(dataUrl(game.params.get('routesData') || 'routes.json'), null);
    if (data && Array.isArray(data.routes)) {
      this.routes = data.routes;
      this.cups = data.cups || [];
    } else console.warn('[race] data/routes.json missing: no race routes');
    const roadIndex = await fetchJSONOptional(dataUrl((game.params.get('roadsData') || 'roads') + '/index.json'), null);
    const blocks = roadIndex && Array.isArray(roadIndex.blocks) ? new Set(roadIndex.blocks) : null;
    for (const r of this.routes) {
      // a route is drivable only where road data was built (dev builds cover downtown only)
      const p = r.path;
      let ok = true;
      if (blocks) {
        for (let i = 0; i < p.length; i += 80) {
          if (!blocks.has(blockKey(blockIndex(p[i]), blockIndex(p[i + 1])))) {
            ok = false;
            break;
          }
        }
      }
      r.available = ok;
      prepareRoute(r); // sprints: finish line with a run-out before the end of the road
    }
    game.world.dynamic.push(this.vehicles, this._playerDyn);

    const imp = async (key, path, pick) => {
      try {
        const m = await import(new URL(path, import.meta.url).href);
        this._mods[key] = pick ? pick(m) : m;
      } catch (err) {
        console.warn(`[race] ${path} unavailable (${err && err.message}); using a stand-in`);
      }
    };
    await Promise.all([
      imp('Vehicle', '../vehicle/vehicle.js', (m) => m.Vehicle),
      imp('factory', '../vehicle/carFactory.js'),
      imp('cars', '../vehicle/cars/index.js'),
      imp('drivetrain', '../vehicle/drivetrain.js'),
    ]);
    for (const [key, file] of [['track', './track.js'], ['items', './items.js'], ['net', './raceNet.js']]) {
      try {
        const m = await import(new URL(file, import.meta.url).href);
        this.plugins[key] = m.create(game, this) || undefined;
      } catch (err) {
        const missing = /Failed to fetch|Cannot find module|404|error loading dynamically imported/i.test(String(err && err.message));
        if (!missing) console.error(`[race] plug-in ${file} failed`, err);
      }
    }

    game.events.on('booted', () => this._onBooted());
    game.events.on('modeChanged', ({ mode }) => {
      if (mode !== 'race' && this.state !== 'idle' && !this._switching) this.abort();
    });
    game.events.on('collision', (p) => {
      if (this.state === 'racing' && p && (p.other === 'racer' || p.other === 'player')) this.stats.playerCollisions++;
    });
  }

  async _onBooted() {
    const ui = this.game.systems.ui;
    if (ui?.registerScreen) {
      for (const file of ['../ui/screens/raceSelect.js', '../ui/screens/raceResults.js']) {
        try {
          const m = await import(new URL(file, import.meta.url).href);
          m.register(ui, this.game);
        } catch (err) {
          console.error(`[race] screen ${file} failed to load`, err);
        }
      }
    }
    this._buildMarkers();
    const p = this.game.params;
    if (p.has('race')) {
      const start = () => this.start(p.get('race'), {
        laps: p.has('laps') ? Number(p.get('laps')) : undefined,
        aiCount: p.has('ai') ? Number(p.get('ai')) : undefined,
        speedClass: p.get('class') || undefined,
        timeTrial: p.get('tt') === '1',
        skipIntro: p.get('intro') === '0',
      });
      // let the player system settle on its spawn first
      setTimeout(start, 50);
    }
  }

  // ------------------------------------------------------------------------------ small helpers
  _emit(name, payload) {
    this.game.events.emit(name, payload);
  }
  _geom(route) {
    let g = this._geoms.get(route.id);
    if (!g) this._geoms.set(route.id, (g = new RouteGeom(route)));
    return g;
  }
  routeById(id) {
    return this.routes.find((r) => r.id === id) || null;
  }
  bestTime(routeId) {
    return this.game.systems.profile?.raceBest?.[routeId] ?? this.game.profile?.raceBest?.[routeId] ?? null;
  }
  get _player() {
    return this.game.player || this.game.systems.player || null;
  }
  _pv() {
    return this._player?.vehicle || this._standIn?.vehicle || null;
  }
  /** Drivable surface height at (x, z) near yRef (terrain when roads are not streamed in yet). */
  _groundY(x, z, yRef) {
    const w = this.game.world;
    const ref = Number.isFinite(yRef) ? yRef : w.heightAt(x, z) + 2;
    return w.ground(x, z, ref, _g).y;
  }
  _setState(state) {
    const prev = this.state;
    this.state = state;
    this._stateT = 0;
    this._emit('raceState', { state, routeId: this.route ? this.route.id : null });
    for (const k in this.plugins) {
      try {
        this.plugins[k]?.onState?.(state, prev);
      } catch (err) {
        console.error(`[race] plug-in ${k}.onState threw`, err);
      }
    }
  }
  /**
   * Who drives the player's car: 'player' | 'frozen' | 'ai' (= the race's route follower).
   * The player system's own 'ai' mode is a road-following autodriver that writes the vehicle input
   * every step, so while the route follower drives, the instance's setInput is locked and the
   * follower writes through vehicle._raceSetInput (see docs/contracts/race.md).
   */
  _setPlayerControl(mode) {
    const pl = this._player;
    this._control = mode;
    const v = this._pv();
    if (v) {
      if (mode === 'ai' && !this._standIn && !this._lockedV) {
        v._raceSetInput = Object.getPrototypeOf(v).setInput;
        v.setInput = () => {};
        this._lockedV = v;
      } else if (mode !== 'ai' && this._lockedV) {
        delete this._lockedV.setInput;
        delete this._lockedV._raceSetInput;
        this._lockedV = null;
      }
    }
    if (pl?.setControl && !this._standIn) pl.setControl(mode);
    else if (v) v.frozen = mode === 'frozen';
  }

  /** A race is loading or running: the corridor of race.route is closed to everything else. */
  get corridorActive() {
    return this.state !== 'idle' && !!this.geom;
  }
  /**
   * True while a race is loading / running and (x, z) lies on the closed track: within halfWidth + margin
   * metres of the route's path (kerb to kerb at margin 0). Props, traffic and pedestrians keep out.
   */
  inCorridor(x, z, margin = 0) {
    return this.state !== 'idle' && !!this.geom && this.geom.inCorridor(x, z, margin);
  }

  sample(s, out = {}) {
    if (!this.geom) return out;
    return this.geom.sample(s, out);
  }
  project(x, z, sHint = null, out = {}) {
    if (!this.geom) {
      out.s = 0;
      out.lateral = 0;
      out.dist = Infinity;
      return out;
    }
    return this.geom.project(x, z, sHint, out);
  }

  // ------------------------------------------------------------------------------------ start
  start(routeId, opts = {}) {
    const route = this.routeById(routeId);
    if (!route) {
      console.warn(`[race] unknown route "${routeId}"`);
      this.game.systems.ui?.toast?.('Unknown race route', { kind: 'bad' });
      return false;
    }
    if (this.state !== 'idle') this._teardown();
    const game = this.game;
    this.route = route;
    this.geom = this._geom(route);
    this.timeTrial = !!opts.timeTrial;
    this.laps = route.type === 'circuit' ? clamp(Math.round(opts.laps || route.laps || 2), 1, 9) : 1;
    this.speedClass = SPEED_CLASSES[opts.speedClass] ? opts.speedClass : this.speedClass || 'sport';
    const wantDiff = opts.difficulty || game.params.get('difficulty') || game.settings?.get?.('raceDifficulty');
    this.difficulty = DIFFICULTY[wantDiff] ? wantDiff : 'normal';
    const remote = opts.remote || [];
    let aiCount = this.timeTrial ? 0 : clamp(Math.round(opts.aiCount ?? 7), 0, 7);
    aiCount = Math.min(aiCount, 7 - remote.length);
    this.opts = { ...opts, laps: this.laps, speedClass: this.speedClass, difficulty: this.difficulty, aiCount };
    this.cup = opts.cup ?? (opts._keepCup ? this.cup : null);
    this.time = -(3 + COUNTDOWN_LEAD);
    this.wrongWay = false;
    this.results = null;
    this._yCursor = 0;
    for (let i = 0; i < this.geom.m; i++) {
      if (!this.geom.yKnown[i]) this.geom.y[i] = game.world.heightAt(this.geom.x[i], this.geom.z[i]);
    }
    this.stats = { rescues: 0, aiRescues: 0, aiCollisions: 0, playerCollisions: 0, minFps: 999, lapTimes: [], startBoost: 0 };
    this._throttleSince = null;
    this._bogT = 0;
    this._wrongT = 0;
    this._offT = 0;
    this._stuckT = 0;
    this._finishT = 0;
    this._autoPlayer = game.params.get('autodrive') === '1';
    this._goAt = opts.goAt ?? null;
    this._seed = (opts.seed ?? Math.floor(Math.random() * 1e9)) >>> 0;

    this._switching = true;
    game.setMode('race', { routeId });
    this._switching = false;
    game.systems.traffic?.clear?.();
    this._suppressTraffic(true);

    // ---- grid: AI in front, remote players next, the local player last (best overtaking fun)
    const rand = rng(this._seed);
    const pl = this._player;
    this._ensureStandIn();
    const pv = this._pv();
    const cars = this._mods.cars;
    const playerSpec = pv?.spec || cars?.getCar?.(pl?.carId) || null;
    // a cup is one field of drivers over all its races (points are kept per name); the grid of every later
    // race is the standings order, the player always starts from the back
    let line;
    const cupNow = this.cup;
    if (cupNow && cupNow.lineup && cupNow.lineup.length === aiCount) {
      const pts = cupNow.points || {};
      line = cupNow.lineup.slice().sort((a, b) => (pts[b.name] || 0) - (pts[a.name] || 0));
    } else {
      line = pickOpponents(aiCount, playerSpec, cars?.CARS, rand);
      if (cupNow) cupNow.lineup = line;
    }
    this.racers.length = 0;
    this.vehicles.length = 0;
    this.ai.prepare(this.geom, pv?.half?.x ?? 0.95);
    this._aiWalls = null;
    this._wallSeen = new Set();
    this._wallCursor = -WALL_SCAN_BEHIND;
    this._wallBatch = [];
    this._kerbDone = new Uint8Array(Math.ceil(this.geom.length / WALL_SCAN_STEP) + 2);
    this.stats.worldWalls = 0;
    this.stats.kerbs = 0;
    this.stats.holds = 0;
    this.stats.zoneGhosts = 0;
    this.stats.holdAt = []; // where a hold started: { id, s, x, z } (the first HOLD_LOG_MAX)
    this._propSeen = new WeakSet();
    this._propT = 0;
    this._blocks = 0;
    this._closeTrackToWorld(true);
    this._splits = this._loadSplits();
    this._lapSplits = [];
    let slot = 0;
    for (const o of line) this._addAI(o, slot++, rand);
    for (const r of remote) {
      this.racers.push(this._racer({ id: r.id, name: r.name || 'Player', isRemote: true, vehicle: r.vehicle || null, slot: r.slot ?? slot++ }));
    }
    const me = this._racer({ id: 'player', name: game.systems.profile?.name || game.profile?.name || 'You', isPlayer: true, vehicle: pv, car: pl?.car || this._standIn?.car || null, slot: opts.slot ?? slot });
    this.racers.push(me);
    this.playerRacer = me;
    this._placePlayer();
    if (pv) {
      this._retunePlayer(pv);
      if (this._standIn) {
        pv.setHandling?.('arcade');
        pv.autoDriftBoost = !this.plugins.items;
      }
      this._playerDyn.length = 0;
      if (!this._playerRegistered(pv)) this._playerDyn.push(pv);
      this.ai.attach(me, { vMax: pv.p?.vmax, isPlayer: true });
    }
    this._setPlayerControl('frozen');
    this._gridSeated = false;

    this._introT = 0;
    this._introSkip = !!opts.skipIntro;
    this._showOverlay();
    this._setState('intro');
    this._emit('raceIntro', { route: route.id, skip: this._introSkip });
    this._emit('racePosition', { pos: me.slot + 1, of: this.racers.length });
    this.ghost.onRaceStart(route, this.timeTrial);
    return true;
  }

  startCup(cupId, opts = {}) {
    const cup = this.cups.find((c) => c.id === cupId);
    if (!cup) return false;
    const routes = cup.routes.filter((id) => this.routeById(id)?.available !== false && this.routeById(id));
    if (!routes.length) return false;
    const state = { id: cup.id, name: cup.name, routes, index: 0, points: {}, opts: { ...opts }, done: false };
    return this.start(routes[0], { ...opts, cup: state });
  }
  nextCupRace() {
    const c = this.cup;
    if (!c || c.index + 1 >= c.routes.length) return false;
    c.index++;
    return this.start(c.routes[c.index], { ...c.opts, cup: c });
  }
  restart() {
    if (!this.route) return false;
    return this.start(this.route.id, { ...this.opts, skipIntro: true, cup: this.cup, seed: this._seed });
  }
  abort() {
    if (this.state === 'idle') return;
    this._teardown();
    if (this.game.mode === 'race') this.game.setMode('roam');
  }
  skipIntro() {
    if (this.state === 'intro') this._introSkip = true;
  }

  _racer(o) {
    return {
      id: o.id, name: o.name, isPlayer: !!o.isPlayer, isAI: !!o.isAI, isRemote: !!o.isRemote,
      vehicle: o.vehicle || null, car: o.car || null, slot: o.slot, lap: 1, s: 0, u: 0, pos: o.slot + 1,
      finished: false, time: 0, item: null, shield: false, spinUntil: -1e9, bestLap: Infinity,
      prog: o.isRemote ? null : new Progress(this.geom, this.laps), carName: o.carName || '', frozenUntil: -1e9,
    };
  }

  _addAI(o, slot, rand) {
    const game = this.game;
    const Vehicle = this._mods.Vehicle;
    const spec = raceSpec(o.spec, this.speedClass);
    let vehicle;
    try {
      vehicle = Vehicle ? new Vehicle(spec, game.world, { kind: 'racer' }) : new KinematicCar(spec, game.world, THREE);
    } catch (err) {
      console.error('[race] Vehicle construction failed, using the kinematic stand-in', err);
      vehicle = new KinematicCar(spec, game.world, THREE);
    }
    vehicle.setHandling?.('arcade');
    vehicle.steerAssist = 1;
    if (!this.plugins.items) vehicle.autoDriftBoost = true;
    vehicle.kind = 'racer';
    vehicle.frozen = true;
    const car = this._buildCar(o.spec, o.color);
    game.scene.add(car.root);
    const racer = this._racer({ id: 'ai' + slot, name: o.name, isAI: true, vehicle, car, slot, carName: o.spec?.name || '' });
    this.racers.push(racer);
    this.vehicles.push(vehicle);
    this._place(racer, slot);
    this.ai.attach(racer, { slot, vMax: vehicle.p?.vmax });
    return racer;
  }

  _buildCar(spec, color) {
    const f = this._mods.factory;
    if (f?.buildCar && spec?.body) {
      try {
        return f.buildCar(spec, color, { lod: 0 });
      } catch (err) {
        console.error('[race] buildCar failed, using a box car', err);
      }
    }
    // stand-in: a box car (switches to the real factory as soon as carFactory.js loads)
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 4.3), new THREE.MeshLambertMaterial({ color }));
    body.position.y = 0.75;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 2.0), new THREE.MeshLambertMaterial({ color: 0x1a2230 }));
    cab.position.set(0, 1.45, 0.2);
    root.add(body, cab);
    return { root, wheels: null, body, dispose: () => { body.geometry.dispose(); body.material.dispose(); cab.geometry.dispose(); cab.material.dispose(); } };
  }

  /** Without a player system (isolation tests) the race drives its own car with game.input. */
  _ensureStandIn() {
    if (this._player?.vehicle || this._standIn) return;
    const Vehicle = this._mods.Vehicle;
    const spec = this._mods.cars?.CARS?.[Math.floor((this._mods.cars.CARS.length || 1) / 2)] || null;
    let vehicle;
    try {
      vehicle = Vehicle && spec ? new Vehicle(spec, this.game.world, { kind: 'player' }) : new KinematicCar(spec, this.game.world, THREE);
    } catch {
      vehicle = new KinematicCar(spec, this.game.world, THREE);
    }
    const car = this._buildCar(spec, 0xffc400);
    this.game.scene.add(car.root);
    this._standIn = { vehicle, car };
    console.info('[race] no player system: driving a stand-in car');
  }
  _playerRegistered(v) {
    const lists = this.game.world.dynamic;
    for (const l of lists) if (l !== this._playerDyn && l && l.includes && l.includes(v)) return true;
    return false;
  }

  /** Speed class: retune the player's car like the AI cars (restored when the race ends). */
  _retunePlayer(v) {
    const dt = this._mods.drivetrain;
    if (!dt?.vehicleParams || !dt?.Drivetrain || !v.spec || !v.p || !v.drive) return;
    try {
      const p = dt.vehicleParams(raceSpec(v.spec, this.speedClass));
      this._stock = { v, p: v.p, drive: v.drive };
      v.p = p;
      v.drive = new dt.Drivetrain(p);
    } catch (err) {
      console.warn('[race] speed-class retune unavailable', err);
      this._restorePlayer();
    }
  }
  _restorePlayer() {
    const st = this._stock;
    if (st) {
      st.v.p = st.p;
      st.v.drive = st.drive;
      st.v.drive.reset?.();
    }
    this._stock = null;
  }

  _slotPose(slot, out) {
    const g = this.route.grid[Math.min(slot, this.route.grid.length - 1)];
    out.x = g.x;
    out.z = g.z;
    out.yaw = g.yaw;
    return out;
  }
  _place(racer, slot) {
    const p = this._slotPose(slot, _s);
    const v = racer.vehicle;
    if (!v) return;
    const st = this.route.start;
    const y = this._groundY(p.x, p.z, this._startY(st.x, st.z) + 1.5);
    v.teleport(p.x, y + 0.02, p.z, p.yaw);
    racer.prog?.reset(p.x, p.z, false, 0);
    racer.u = racer.prog ? racer.prog.u : 0;
    const d = this.ai.drivers.get(racer);
    if (d) d.s = racer.prog.s;
  }
  _placePlayer() {
    const me = this.playerRacer;
    const p = this._slotPose(me.slot, _s);
    const pl = this._player;
    if (pl?.teleport && !this._standIn) {
      pl.teleport(p.x, p.z, p.yaw); // streams the world there; the exact slot pose follows in _seatGrid()
    } else {
      this._place(me, me.slot);
      this.game.focus.set(p.x, this.game.world.heightAt(p.x, p.z), p.z);
    }
    me.prog.reset(p.x, p.z, false, 0);
    me.u = me.prog.u;
  }
  /** Once the world around the grid has streamed in, seat every car on the real road surface. */
  _seatGrid() {
    for (const r of this.racers) {
      if (r.isRemote || !r.vehicle) continue;
      this._place(r, r.slot); // the player system snaps to a lane centre: put the car on its exact slot
    }
    this._gridSeated = true;
  }

  // ---------------------------------------------------------------------------------- teardown
  /**
   * A world collider that lies ACROSS the road and reaches the route's centre line closes the road: nothing can
   * drive round it. (One known case: the Law Courts / Robson Square bridge over Smithe Street, whose footprint
   * is extruded from the ground, burrard_granville_bridges s 5510-5530; see docs/status/race-pass3.md REQUESTS.)
   * Walls that run along the road or only reach in from one side are real obstacles and are NOT matched: the
   * AI is told about those (_feedWorldWalls) and cars collide with them.
   */
  _spansRoad(w, pr, sm) {
    const g = this.geom;
    const dx = w.x2 - w.x1, dz = w.z2 - w.z1;
    const len = Math.hypot(dx, dz);
    if (len < 2 * SPAN_CENTRE) return false;
    const steps = Math.min(64, Math.max(2, Math.ceil(len / 2)));
    let neg = false, pos = false, across = false, level = false;
    for (let k = 0; k <= steps; k++) {
      const x = w.x1 + (dx * k) / steps, z = w.z1 + (dz * k) / steps;
      if (!g.inCorridor(x, z, -FOREIGN_DEPTH)) continue;
      g.project(x, z, null, pr);
      g.sample(pr.s, sm);
      if (Math.abs(dx * Math.sin(sm.yaw) - dz * Math.cos(sm.yaw)) / len >= FOREIGN_ALONG) continue; // runs along the road here
      across = true;
      if (pr.lateral <= SPAN_CENTRE) neg = true;
      if (pr.lateral >= -SPAN_CENTRE) pos = true;
      // on the route's own level (a wall under a bridge deck, or a properly raised skybridge, is none of ours)
      if (!g.yKnown[sm.i] || w.y1 === undefined || (w.y1 > g.y[sm.i] + WALL_Y_BELOW && w.y0 < g.y[sm.i] + WALL_Y_ABOVE)) level = true;
    }
    return across && neg && pos && level;
  }

  /**
   * While a race is loaded, colliders that span the road (_spansRoad) are not handed to vehicles: the world
   * object gets an own 'obstacles' that filters the result of the original method; the idle state removes it
   * again. `race.stats.ghosted` counts them, `race.stats.ghostedAt` lists the first few (route s, length) so a
   * test can tell which objects the cars drove through. On a clean world both stay empty.
   */
  _closeTrackToWorld(on) {
    const world = this.game.world;
    if (on) {
      this.stats.ghosted = 0;
      this.stats.ghostedAt = [];
    }
    if (!on) {
      if (this._worldObstacles) {
        delete world.obstacles;
        this._worldObstacles = null;
      }
      return;
    }
    if (this._worldObstacles || !world || typeof world.obstacles !== 'function') return;
    const orig = world.obstacles;
    const memo = new Map();
    const self = this;
    const pr = { s: 0, lateral: 0, dist: 0, i: 0 }; // own scratch: this runs inside vehicle steps
    const sm = { x: 0, y: 0, z: 0, yaw: 0, halfWidth: 4, k: 0, i: 0 };
    this._worldObstacles = orig;
    this._wallMemo = memo;
    world.obstacles = function (minX, minZ, maxX, maxZ, out) {
      const n = orig.call(this, minX, minZ, maxX, maxZ, out) | 0;
      const g = self.geom;
      if (!g || self.state === 'idle') return n;
      let m = 0;
      for (let i = 0; i < n; i++) {
        const w = out[i];
        const key = wallKey(w);
        let drop = memo.get(key);
        if (drop === undefined) {
          drop = self._spansRoad(w, pr, sm);
          if (memo.size > 50000) memo.clear();
          memo.set(key, drop);
          if (drop) {
            self.stats.ghosted = (self.stats.ghosted || 0) + 1;
            if (self.stats.ghostedAt.length < 12) self.stats.ghostedAt.push({ s: Math.round(pr.s), len: Math.round(Math.hypot(w.x2 - w.x1, w.z2 - w.z1)) });
          }
        }
        if (drop) continue;
        if (m !== i) {
          out[i] = out[m];
          out[m] = w;
        }
        m++;
      }
      return m;
    };
  }

  /**
   * The racing line has to know the world's own walls inside the corridor: the route's half width is a number
   * per vertex, the world is not that tidy (a bridge deck narrower than the corridor, a median, a building
   * corner, street trees and poles on a pavement the corridor includes). A sweep along the route around the
   * player's car asks the world for its colliders a few queries per frame; each new segment that stands on the
   * route's level and inside the kerb line goes to ai.addWalls (once). Track barriers are part of the answer
   * too; they stand on the kerb line and change nothing.
   */
  _feedWorldWalls() {
    const g = this.geom;
    const world = this.game.world;
    const query = this._worldObstacles || world.obstacles;
    if (!g || typeof query !== 'function') return;
    const me = this.playerRacer;
    const sMe = me?.prog ? me.prog.s : 0;
    const batch = this._wallBatch;
    for (let q = 0; q < WALL_SCAN_PER_FRAME; q++) {
      let s = sMe + this._wallCursor;
      this._wallCursor += WALL_SCAN_STEP;
      if (this._wallCursor > WALL_SCAN_AHEAD) {
        this._wallCursor = -WALL_SCAN_BEHIND;
        if (batch.length) {
          this.stats.worldWalls += this.ai.addWalls(batch);
          batch.length = 0;
        }
      }
      if (g.closed) s = g.wrap(s);
      else if (s < 0 || s > g.length) continue;
      g.sample(s, _s2);
      if (!g.yKnown[_s2.i]) continue; // the road here is not streamed in yet: colliders are not either
      const roadY = g.y[_s2.i];
      const slot = Math.round(s / WALL_SCAN_STEP);
      if (!this._kerbDone[slot] && this._probeKerbs(_s2, roadY, batch)) this._kerbDone[slot] = 1;
      const r = _s2.halfWidth + 1;
      const n = query.call(world, _s2.x - r, _s2.z - r, _s2.x + r, _s2.z + r, _walls) | 0;
      for (let i = 0; i < n; i++) {
        const w = _walls[i];
        const key = wallKey(w);
        if (this._wallSeen.has(key)) continue;
        this._wallSeen.add(key);
        if (w.y1 !== undefined && (w.y1 < roadY + WALL_Y_BELOW || w.y0 > roadY + WALL_Y_ABOVE)) continue; // another level
        if (this._wallMemo && this._wallMemo.get(key) === true) continue; // spans the road: cars are let through
        const dx = w.x2 - w.x1, dz = w.z2 - w.z1;
        const steps = Math.min(40, Math.max(2, Math.ceil(Math.hypot(dx, dz) / 3)));
        let inside = false;
        for (let k = 0; k <= steps && !inside; k++) inside = g.inCorridor(w.x1 + (dx * k) / steps, w.z1 + (dz * k) / steps, 0.3);
        if (!inside || this._spansRoad(w, _pr, _s)) continue;
        batch.push({ x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2 });
      }
    }
  }

  /**
   * Where does the carriageway really end? The corridor's half width comes from the route data and can be wider
   * than the road the path runs on (a path along one side of a wide street, a pavement or a bridge walkway
   * inside the corridor). Probes the road surface outwards from the path at one route position; a kerb found
   * inside the corridor becomes a short wall line along the route for the AI (KERB_CLEAR instead of the wall
   * margin: it is a kerb, not a wall). Returns false while the road is not streamed in.
   */
  _probeKerbs(sm, roadY, batch) {
    const roads = this.game.world.roads;
    if (!roads?.surfaceAt) return true; // no road system: nothing to learn
    const yRef = roadY + 0.3;
    if (!roads.surfaceAt(sm.x, sm.z, yRef, _rs) || _rs.sidewalk) return false;
    const rx = Math.cos(sm.yaw), rz = Math.sin(sm.yaw); // right of the route
    const fx = Math.sin(sm.yaw), fz = -Math.cos(sm.yaw);
    for (let side = -1; side <= 1; side += 2) {
      let kerb = -1;
      for (let d = KERB_PROBE_STEP; d <= sm.halfWidth - 0.4; d += KERB_PROBE_STEP) {
        const x = sm.x + rx * d * side, z = sm.z + rz * d * side;
        if (roads.surfaceAt(x, z, yRef, _rs) && !_rs.sidewalk && Math.abs(_rs.y - roadY) < KERB_Y_TOL) continue;
        kerb = d - KERB_PROBE_STEP * 0.5;
        break;
      }
      if (kerb < 0) continue;
      const x = sm.x + rx * kerb * side, z = sm.z + rz * kerb * side;
      batch.push({ x1: x - fx * KERB_HALF_LEN, z1: z - fz * KERB_HALF_LEN, x2: x + fx * KERB_HALF_LEN, z2: z + fz * KERB_HALF_LEN, clear: KERB_CLEAR });
      this.stats.kerbs = (this.stats.kerbs || 0) + 1;
    }
    return true;
  }

  /**
   * Ghosting, the kart-racer rule: a car that is spinning (item hit) or has just been put back on the track
   * does not collide with other cars until it is under control again and clear of them, so one hit on a narrow
   * road cannot turn into a pile-up. Walls stay solid. AI cars blink while ghosted.
   */
  _updateGhosts() {
    const t = this.time;
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      const v = r.vehicle;
      if (!v || r.isRemote) continue;
      const spinning = r.spinUntil > t && r.spinKind !== 'slow';
      if (spinning) r.ghostUntil = Math.max(r.ghostUntil ?? -1e9, r.spinUntil + GHOST_AFTER_SPIN);
      // AI cars in a hairpin zone (routeZones.js) drive through each other, without blinking
      const zone = r.isAI && !r.finished && this.ai.ghostZone?.(r);
      if (zone) r.ghostUntil = Math.max(r.ghostUntil ?? -1e9, t + ZONE_GHOST_HOLD);
      r._zoneGhost = !!zone || (r._zoneGhost && (r.ghostUntil ?? -1e9) > t);
      let want = (r.ghostUntil ?? -1e9) > t;
      if (!want && r.ghost) {
        // turn solid only when no car overlaps (two boxes inside each other would be thrown apart)
        for (let k = 0; k < this.racers.length && !want; k++) {
          const o = this.racers[k];
          if (o === r || !o.vehicle?.pos) continue;
          const dx = o.vehicle.pos.x - v.pos.x, dz = o.vehicle.pos.z - v.pos.z;
          if (dx * dx + dz * dz < GHOST_CLEAR_DIST * GHOST_CLEAR_DIST) want = true;
        }
      }
      if (want !== !!r.ghost) this._setGhost(r, want);
      if (r.ghost && r.isAI && r.car?.root) r.car.root.visible = r._zoneGhost || Math.floor(t * GHOST_BLINK_HZ * 2) % 2 === 0;
    }
  }

  /** A car stuck inside a route zone (ai.js) drives through the other cars for `sec` seconds. */
  ghostFor(racer, sec) {
    if (!racer || racer.isRemote) return;
    racer.ghostUntil = Math.max(racer.ghostUntil ?? -1e9, this.time + sec);
    this.stats.zoneGhosts = (this.stats.zoneGhosts || 0) + 1;
  }

  _setGhost(r, on) {
    const v = r.vehicle;
    r.ghost = on;
    if ('collidesDynamic' in v) v.collidesDynamic = !on;
    const list = r.isAI ? this.vehicles : r.isPlayer ? this._playerDyn : null;
    if (list) {
      const i = list.indexOf(v);
      if (on && i >= 0) {
        list.splice(i, 1);
        r._ghostListed = true;
      } else if (!on && i < 0 && r._ghostListed) {
        list.push(v);
        r._ghostListed = false;
      }
    }
    if (!on && r.isAI && r.car?.root) r.car.root.visible = true;
  }

  _teardown() {
    const game = this.game;
    const prev = this.state;
    this._closeTrackToWorld(false);
    for (const r of this.racers) if (r.ghost && r.vehicle) this._setGhost(r, false); // the player's car collides again
    game.time.scale = 1;
    this.ghost.onRaceEnd();
    for (const r of this.racers) {
      if (!r.isAI) continue;
      if (r.car) {
        game.scene.remove(r.car.root);
        r.car.dispose?.();
      }
    }
    this.vehicles.length = 0;
    this._playerDyn.length = 0;
    this.racers.length = 0;
    this.ai.clear();
    this._restorePlayer();
    this._setPlayerControl('player'); // handling goes back to the player's setting on 'raceState' idle
    if (this._standIn) this._standIn.vehicle.frozen = true;
    this._hideOverlay();
    this._setIntroCam(false);
    if (this.wrongWay) this._emit('raceWrongWay', { on: false });
    this.wrongWay = false;
    this.playerRacer = null;
    this.state = 'idle';
    this._emit('raceState', { state: 'idle', routeId: this.route ? this.route.id : null });
    for (const k in this.plugins) {
      try {
        this.plugins[k]?.onState?.('idle', prev);
      } catch (err) {
        console.error(`[race] plug-in ${k}.onState threw`, err);
      }
    }
    if (this._standIn && !this.game.params.has('race')) {
      game.scene.remove(this._standIn.car.root);
      this._standIn.car.dispose?.();
      this._standIn = null;
    }
  }

  // ------------------------------------------------------------------------------- simulation
  fixedUpdate(h) {
    const st = this.state;
    if (st === 'idle') return;
    const racing = st === 'racing' || st === 'finished';
    if (racing) this._updateGhosts();
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      const v = r.vehicle;
      if (!v || r.isRemote) continue;
      const hitNow = racing && r.spinUntil > this.time; // race.time is negative during the countdown
      const spinning = hitNow && r.spinKind !== 'slow'; // 'slow' (storm, horn) costs speed, not control
      if (hitNow) this._applySpin(r, v, h);
      if (r.isAI) {
        if (racing && !spinning) this.ai.control(r, h, r.finished ? 'stop' : 'race');
        else if (spinning) v.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: 0 });
        v.step(h);
      } else if (r.isPlayer) {
        const auto = racing && (this._autoPlayer || r.autopilot || r.finished) && !spinning;
        if (auto) this.ai.control(r, h, r.finished ? 'stop' : 'race');
        if (this._standIn) {
          if (!auto) {
            const inp = this.game.input;
            v.setInput({ throttle: inp.value('throttle'), brake: inp.value('brake'), steer: inp.value('steer'), handbrake: inp.value('handbrake'), nitro: inp.held('nitro') });
          }
          v.step(h);
        }
        if (this._bogT > 0 && racing) {
          // start bog-down: the engine chokes for a moment
          this._bogT -= h;
          v.vel.multiplyScalar(Math.max(0, 1 - 6 * h));
        }
      }
    }
    for (const k in this.plugins) this.plugins[k]?.fixedUpdate?.(h);
  }

  /**
   * The corridor is closed. The dressing fences only parts of the kerb line (runs of fence panels with 24-54 m
   * between them away from the start line), and where no building or kerb stands behind such a gap (most of
   * the routes outside downtown) a car that was shoved by an item or had spun slid out of the corridor at speed
   * and had to be rescued (seen 06:41 on richmond_oval_no3_road at s 1115, 12 m outside, and on
   * burnaby_mountain_climb at s 703, 13 m outside; on burrard_granville_bridges at s 860). The fence line is
   * therefore held for every local racer everywhere: the part of the car's position that is beyond it is taken
   * back and so is its speed across the line; the speed along it stays, the car slides on as along a wall.
   * Called once per frame with last frame's projection (a car gets a few centimetres out at most).
   * Since race-pass4 the dressing closes the whole kerb line with visible barriers (trackLayout.js T.RAIL), so
   * the hold acts where the player sees a barrier. Not held: a car standing inside the corridor of another
   * stretch of the route (a loop that crosses its own junction: no barrier can stand there, it is track).
   */
  _holdInCorridor(r, v) {
    const g = this.geom;
    const p = r.prog;
    if (!g || !p || !v.vel) return;
    if (!g.closed && (p.s < HOLD_END_FREE || p.s > g.raceLength - HOLD_END_FREE)) return;
    g.sample(p.s, _s2);
    const dx = v.pos.x - _s2.x;
    const dz = v.pos.z - _s2.z;
    const d = Math.hypot(dx, dz);
    const over = d - (_s2.halfWidth + HOLD_EDGE);
    if (over <= 0 || over > HOLD_MAX || d < 1e-3) return;
    if (g.inCorridor(v.pos.x, v.pos.z, HOLD_OTHER_STRETCH)) return;
    const ox = dx / d;
    const oz = dz / d;
    v.pos.x -= ox * over;
    v.pos.z -= oz * over;
    if (v.com) {
      v.com.x -= ox * over;
      v.com.z -= oz * over;
    }
    const out = v.vel.x * ox + v.vel.z * oz;
    if (out > 0) {
      v.vel.x -= ox * out;
      v.vel.z -= oz * out;
    }
    if (this.time - (r.heldT ?? -9) > 1) {
      this.stats.holds = (this.stats.holds | 0) + 1;
      const log = this.stats.holdAt || (this.stats.holdAt = []);
      if (log.length < HOLD_LOG_MAX) log.push({ id: r.id, s: Math.round(p.s), x: +v.pos.x.toFixed(1), z: +v.pos.z.toFixed(1), side: Math.sign(dx * Math.cos(_s2.yaw) + dz * Math.sin(_s2.yaw)) || 1 });
    }
    r.heldT = this.time;
  }

  _applySpin(r, v, h) {
    const kind = r.spinKind || 'spin';
    if (kind === 'spin') {
      // Whole turns that end pointing down the road, fast at first; the car slides on along the track and
      // keeps SPIN_KEEP of its speed: a hit costs a second or two, never a three-point turn.
      const T = r.spinSeconds || 1.2;
      const u = clamp((this.time - (r.spinT0 ?? this.time)) / T, 0, 1);
      if (r.prog && this.geom) this.geom.sample(r.prog.s, _s2);
      if (r.spinTotal != null && r.prog && this.geom) {
        // the heading follows "road direction minus what is left of the spin", so it ends on the road direction
        const left = r.spinTotal * (1 - u) * (1 - u);
        const err = wrapAngle(_s2.yaw - left - v.yaw);
        v.angVel.y = -clamp((r.spinTotal * 2 * (1 - u)) / T + 9 * err, -14, 14); // compass yaw rate = -angVel.y
      } else v.angVel.y = (r.spinDir || 1) * SPIN_RATE;
      const cur = Math.hypot(v.vel.x, v.vel.z);
      if (r.spinSpeed0 > SPIN_SLIDE_MIN && r.prog && this.geom) {
        const want = r.spinSpeed0 * (1 - (1 - (r.spinKeep ?? SPIN_KEEP)) * u);
        const sp = cur < want - 4 ? cur : want; // far below the plan: it hit something, leave that alone
        v.vel.x = Math.sin(_s2.yaw) * sp;
        v.vel.z = -Math.cos(_s2.yaw) * sp;
      } else {
        v.vel.x *= 1 - 1.6 * h;
        v.vel.z *= 1 - 1.6 * h;
      }
    } else if (kind === 'slow') {
      // held to a share of the class pace while it lasts
      // (at SLOW_DECEL, so the car behind has time to react)
      const cap = (SPEED_CLASSES[this.speedClass].topKmh / 3.6) * SLOW_SHARE;
      const sp = Math.hypot(v.vel.x, v.vel.z);
      if (sp > cap) {
        const f = Math.max(cap, sp - SLOW_DECEL * h) / sp;
        v.vel.x *= f;
        v.vel.z *= f;
      }
    }
  }

  /** Items call this. Honours racer.shield. Returns true when the hit landed. */
  hit(racer, { kind = 'spin', seconds = 1.2, by = null, item = null } = {}) {
    if (!racer || racer.finished || this.state !== 'racing') return false;
    if (racer.shield) {
      racer.shield = false;
      this._emit('itemHit', { item: item || kind, kind, by: by?.id ?? by, victim: racer.id, blocked: true });
      return false;
    }
    const short = !!this.geom && this.geom.raceLength * this.laps < SHORT_RACE_M;
    if (short) seconds *= SHORT_HIT_SCALE;
    if (kind === 'spin') seconds = Math.max(seconds, SPIN_MIN_SECONDS);
    racer.spinKeep = short ? SHORT_SPIN_KEEP : SPIN_KEEP;
    racer.spinUntil = this.time + seconds;
    racer.spinKind = kind;
    racer.spinDir = Math.random() < 0.5 ? -1 : 1;
    const v = racer.vehicle;
    racer.spinT0 = this.time;
    racer.spinSeconds = seconds;
    racer.spinTotal = null;
    if (v && kind === 'spin' && !racer.isRemote) {
      const turns = Math.max(1, Math.round((SPIN_RATE * seconds) / (2 * Math.PI)));
      let yawRoad = v.yaw;
      if (racer.prog && this.geom) yawRoad = this.geom.sample(racer.prog.s, _s2).yaw;
      racer.spinTotal = racer.spinDir * 2 * Math.PI * turns + wrapAngle(yawRoad - v.yaw);
      racer.spinSpeed0 = Math.hypot(v.vel.x, v.vel.z);
    }
    if (v && kind === 'bump' && !racer.isRemote) {
      v.vel.y += 4.5;
      v.vel.x *= 0.7;
      v.vel.z *= 0.7;
    }
    this._emit('itemHit', { item: item || kind, kind, by: by?.id ?? by, victim: racer.id, seconds });
    return true;
  }

  /** Hand the steering of a racer to the route follower (the "express" item, ?autodrive=1). */
  autopilot(racer, on) {
    if (!racer) return;
    racer.autopilot = !!on;
    if (racer.isPlayer && (this.state === 'racing')) this._setPlayerControl(on || this._autoPlayer ? 'ai' : 'player');
  }

  /** Fade, then put the racer back on the route facing forward. */
  rescue(racer, reason = 'manual') {
    const v = racer?.vehicle;
    if (!v || racer.isRemote || !this.geom || racer.finished) return;
    const g = this.geom;
    const prog = racer.prog;
    // last good spot: where the car left the corridor, never beyond its best progress
    let s = prog.s;
    if (racer.lastGoodU != null) s = g.wrap(Math.min(racer.lastGoodU, prog.best));
    // rescued again within 15 s: the spot itself is the problem, drop the car a little further on
    racer.rescueStreak = this.time - (racer.rescueAt ?? -99) < 15 ? (racer.rescueStreak || 1) + 1 : 1;
    racer.rescueAt = this.time;
    s += 12 * (racer.rescueStreak - 1);
    if (!g.closed) s = clamp(s, 0, g.length - 8);
    else s = g.wrap(s);
    g.sample(s, _s2);
    const lat = clamp(racer.isPlayer ? 0 : (racer.slot % 2 ? 1 : -1) * Math.max(0, Math.min(1.5, _s2.halfWidth - 2.4)), -3, 3);
    const x = _s2.x + Math.cos(_s2.yaw) * lat;
    const z = _s2.z + Math.sin(_s2.yaw) * lat;
    const yHint = g.yKnown[_s2.i] ? g.y[_s2.i] + 1.5 : this.game.world.heightAt(x, z) + 3;
    const y = this._groundY(x, z, yHint);
    v.teleport(x, y + 0.05, z, _s2.yaw); // directly: player.teleport() would snap to the nearest lane
    if (racer.isPlayer) this.game.focus.set(x, y, z);
    prog.reset(x, z, true, s);
    racer.u = prog.u;
    racer.frozenUntil = this.time + RESCUE_FREEZE;
    racer.spinUntil = -1e9;
    racer.ghostUntil = this.time + GHOST_AFTER_RESCUE; // it may have been put down on top of another car
    const d = this.ai.drivers.get(racer);
    if (d) {
      d.s = prog.s;
      d.stuckT = 0;
      d.off = 0;
    }
    if (racer.isPlayer) {
      this.stats.rescues++;
      this._offT = 0;
      this._outT = 0;
      this._stuckT = 0;
      this.game.systems.fx?.flash?.(0x000000, 1, 0.45);
      this._emit('respawn', {});
    } else this.stats.aiRescues++;
    this._emit('raceRescue', { id: racer.id, isPlayer: racer.isPlayer, reason });
  }

  // ------------------------------------------------------------------------------------ frame
  update(dt) {
    this._updateMarkers(dt);
    this.plugins.net?.idleTick?.(dt); // multiplayer ready check runs while idle
    const st = this.state;
    if (st === 'idle') return;
    const game = this.game;
    const sim = game.time.simDt ?? dt;
    this._stateT += dt;
    const fps = window.__stats?.fps;
    if (st === 'racing' && fps > 0 && this.time > 3) this.stats.minFps = Math.min(this.stats.minFps, fps);

    this._refreshElevation();
    this._feedAI(dt);
    this._feedWorldWalls();
    if (st === 'intro') this._updateIntro(dt);
    else if (st === 'countdown') this._updateCountdown(sim);
    else if (st === 'racing') this._updateRacing(sim);
    else if (st === 'finished') this._updateFinished(dt, sim);

    // AI meshes follow their vehicles
    const alpha = game.time.alpha ?? 1;
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      if (r.isAI && r.vehicle && r.car) {
        r.vehicle.syncMesh(r.car, alpha);
        const hits = r.vehicle.hits;
        if (hits && hits.length) {
          // one collision = a contact after at least half a second without one
          if (st === 'racing' && this.time - (r.hitT ?? -9) > 0.5) this.stats.aiCollisions++;
          r.hitT = this.time;
          hits.length = 0;
        }
        if (r.vehicle.events) r.vehicle.events.length = 0;
        r.car.setLights?.({ head: (game.systems.sky?.night ?? 0) > 0.4, brake: r.vehicle.brake > 0.2 });
      }
    }
    if (this._standIn) {
      this._standIn.vehicle.syncMesh(this._standIn.car, alpha);
      game.focus.copy(this._standIn.vehicle.pos);
      game.focusVel.copy(this._standIn.vehicle.vel);
    }
    this._trafficT -= dt;
    if (this._trafficT <= 0) this._suppressTraffic(false);
    this.ghost.update(dt);
    for (const k in this.plugins) {
      const p = this.plugins[k];
      if (p?.update) {
        try {
          p.update(dt);
        } catch (err) {
          if (!p._errLogged) console.error(`[race] plug-in ${k}.update threw`, err);
          p._errLogged = true;
        }
      }
    }
  }

  lateUpdate(dt) {
    if (this.state === 'idle') return;
    const cams = this.game.systems.cameras;
    if (this.state === 'intro' && !cams?.setOverride) this._introCamera(this.game.camera, dt);
    else if (!cams && this._pv()) this._chaseCamera(this.game.camera, dt);
  }

  /**
   * What the racing line has to know about the world: the barrier lines of the track dressing (once, when
   * the layout arrives) and foreign objects standing in the corridor (parked cars of the props system, as
   * their blocks stream in). The line is re-relaxed around each; see ai.js.
   */
  _feedAI(dt) {
    const walls = this.plugins.track?.walls;
    if (walls && walls.length && walls !== this._aiWalls) {
      this._aiWalls = walls;
      this.ai.setWalls(walls);
    }
    this._propT -= dt;
    if (this._propT > 0) return;
    this._propT = PROP_SCAN_INTERVAL;
    const props = this.game.systems.props;
    if (!props?.propsNear) return;
    try {
      const f = this.game.focus;
      const list = props.propsNear(f.x, f.z, PROP_SCAN_RADIUS, _props);
      let added = 0;
      for (let i = 0; i < list.length && added < 12; i++) {
        const pr = list[i];
        if (!pr || this._propSeen.has(pr)) continue;
        this._propSeen.add(pr);
        const c = pr.c;
        if (!c || Math.max(c[0], c[1]) < 0.5) continue; // poles and posts stand on the pavement
        if (this.ai.addBlock(pr.x, pr.z, pr.yaw || 0, Math.min(c[0], c[1]), Math.max(c[0], c[1]))) {
          added++;
          this._blocks++;
        }
      }
    } catch (err) {
      if (!this._propErr) console.warn('[race] props.propsNear unusable', err);
      this._propErr = true;
    }
  }

  _loadSplits() {
    try {
      const all = JSON.parse(localStorage.getItem(SPLITS_KEY) || '{}');
      return all[this._splitKey()] || null;
    } catch {
      return null;
    }
  }
  _splitKey() {
    return `${this.route.id}|${this.laps}|${this.speedClass}`;
  }
  _saveSplits(list) {
    try {
      const all = JSON.parse(localStorage.getItem(SPLITS_KEY) || '{}');
      all[this._splitKey()] = list;
      localStorage.setItem(SPLITS_KEY, JSON.stringify(all));
    } catch { /* storage unavailable: splits stay in memory */ }
    this._splits = list;
  }

  _suppressTraffic(first) {
    this._trafficT = 2;
    const t = this.game.systems.traffic;
    if (!t?.suppress || !this.route) return;
    if (first) {
      const b = this.route.bounds;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      t.suppress(cx, cz, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 150, 3600);
    }
    for (const r of this.racers) if (r.vehicle && !r.isRemote) t.suppress(r.vehicle.pos.x, r.vehicle.pos.z, TRAFFIC_RADIUS, 6);
  }

  /** Road surface height at the start line: the road at grade when there is one, else the top surface (bridge deck). */
  _startY(x, z) {
    const w = this.game.world;
    w.ground(x, z, w.heightAt(x, z) + 3, _g);
    if (_g.edge) return _g.y;
    return w.ground(x, z, 1e5, _g).y;
  }

  /**
   * Seat a few route vertices per frame on the streamed road surface. Heights are chained from the
   * start line along the route (each vertex looks for the surface next to its predecessor's), so
   * bridges, viaducts and underpasses resolve to the deck the route really uses.
   */
  _refreshElevation() {
    const g = this.geom;
    const w = this.game.world;
    if (!g) return;
    const fx = this.game.focus.x;
    const fz = this.game.focus.z;
    for (let n = 0; n < Y_REFRESH_PER_FRAME; n++) {
      const i = this._yCursor;
      this._yCursor = (i + 1) % g.m;
      const x = g.x[i];
      const z = g.z[i];
      const near = Math.abs(x - fx) < 900 && Math.abs(z - fz) < 900;
      if (!near) continue; // nothing is streamed in out there
      if (i === 0 || (g.closed && i === g.m - 1)) {
        g.y[i] = this._startY(x, z);
        g.yKnown[i] = _g.edge ? 1 : 0;
        continue;
      }
      let ref = NaN;
      if (g.yKnown[i]) ref = g.y[i] + 1.0;
      else {
        for (let b = 1; b <= 10 && i - b >= 0; b++) {
          if (g.yKnown[i - b]) {
            ref = g.y[i - b] + 1.0 + 0.5 * b;
            break;
          }
        }
      }
      if (!Number.isFinite(ref)) {
        g.y[i] = w.heightAt(x, z); // not reached by the chain yet: terrain as a stand-in
        continue;
      }
      w.ground(x, z, ref, _g);
      if (_g.edge) {
        g.y[i] = _g.y;
        g.yKnown[i] = 1;
      } else if (!g.yKnown[i]) g.y[i] = _g.y;
    }
  }

  // ------------------------------------------------------------------------------------ intro
  _updateIntro(dt) {
    const game = this.game;
    this._introT += dt;
    const inp = game.input;
    if (this._introT > 0.5 && (inp.pressed('uiAccept') || inp.pressed('handbrake') || inp.pressed('throttle') || inp.pressed('interact'))) this._introSkip = true;
    const st = this.route.start;
    const plReady = this._standIn || this._player?.ready !== false;
    const worldReady = (game.world.readyAround(st.x, st.z, 220) && plReady) || this._introT > INTRO_WORLD_TIMEOUT;
    // barriers, their colliders and the dressing around the grid are built before the lights come on
    const track = this.plugins.track;
    const trackReady = !track || track.ready !== false || this._introT > INTRO_TRACK_TIMEOUT + (worldReady ? 0 : INTRO_WORLD_TIMEOUT);
    const ready = worldReady && trackReady;
    if (worldReady && !this._gridSeated && this._introT > 0.35) this._seatGrid();
    this._setIntroCam(true);
    this._tickOverlay();
    const done = this._introSkip ? this._introT > INTRO_MIN_SECONDS : this._introT > INTRO_SECONDS;
    if (done && ready) {
      if (!this._gridSeated) this._seatGrid();
      this._setIntroCam(false);
      this._hideOverlay();
      this.time = -(3 + COUNTDOWN_LEAD);
      this._count = 4;
      this._setState('countdown');
    }
  }

  _setIntroCam(on) {
    const cams = this.game.systems.cameras;
    if (!cams?.setOverride) return;
    if (on && !this._camOverride) {
      this._camOverride = (camera, dt) => this._introCamera(camera, dt);
      cams.setOverride(this._camOverride);
    } else if (!on && this._camOverride) {
      cams.setOverride(null);
      this._camOverride = null;
    }
  }

  /** Fly back along the first stretch of the route towards the grid, ending low in front of the cars. */
  _introCamera(camera) {
    const g = this.geom;
    const t = clamp(this._introT / INTRO_SECONDS, 0, 1);
    const e = t * t * (3 - 2 * t);
    const dist = Math.min(INTRO_FLY_DIST, g.length * 0.3);
    const s = dist * (1 - e) + 14;
    g.sample(s, _s);
    const side = Math.sin(t * Math.PI) * Math.max(0, Math.min(7, _s.halfWidth - 1.5)); // stay above the carriageway
    const height = 5.5 + 38 * (1 - e) * (1 - e);
    const x = _s.x + Math.cos(_s.yaw) * side;
    const z = _s.z + Math.sin(_s.yaw) * side;
    const groundHere = Math.max(this._groundY(x, z, 1e6), this.game.world.heightAt(x, z));
    camera.position.set(x, groundHere + height, z);
    // look back down the route at the grid
    g.sample(Math.max(s - 60 - 80 * (1 - e), -20), _s2);
    const st = this.route.start;
    const lx = t > 0.75 ? st.x - Math.sin(st.yaw) * 12 : _s2.x;
    const lz = t > 0.75 ? st.z + Math.cos(st.yaw) * 12 : _s2.z;
    const ly = this._groundY(lx, lz, 1e6) + 1.2;
    _v.set(lx, ly, lz);
    camera.lookAt(_v);
  }

  _chaseCamera(camera, dt) {
    const v = this._pv();
    const fx = Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    const k = 1 - Math.exp(-6 * dt);
    _v.set(v.pos.x - fx * 7.5, v.pos.y + 3.0, v.pos.z - fz * 7.5);
    camera.position.lerp(_v, k);
    _v.set(v.pos.x + fx * 6, v.pos.y + 1.0, v.pos.z + fz * 6);
    camera.lookAt(_v);
  }

  _showOverlay() {
    if (this.game.params.get('ui') === '0') return;
    this._hideOverlay();
    const r = this.route;
    const el = document.createElement('div');
    el.className = 'race-intro';
    const U = (n) => `calc(var(--u, 1px) * ${n})`;
    el.style.cssText = `position:fixed;left:0;top:17%;z-index:30;pointer-events:none;color:#fff;font-style:italic;` +
      `font-family:var(--f-display, "Barlow Condensed", "Arial Narrow", Impact, sans-serif);`;
    const names = (r.landmarkStops || []).map((s) => s.name.replace(/\s*\(.*\)$/, ''));
    const lapText = r.type === 'circuit' ? `${this.laps} LAP${this.laps > 1 ? 'S' : ''}` : 'SPRINT';
    const cupText = this.cup ? `${this.cup.name.toUpperCase()}  \u00b7  RACE ${this.cup.index + 1} OF ${this.cup.routes.length}` : this.timeTrial ? 'TIME TRIAL' : 'GRAND PRIX';
    el.innerHTML =
      `<div style="background:linear-gradient(90deg,#0b1020 0%,rgba(11,16,32,.93) 68%,rgba(11,16,32,0) 100%);` +
      `padding:${U(14)} ${U(150)} ${U(16)} ${U(64)};border-left:${U(10)} solid #ffc400;transform:skewX(-8deg);transform-origin:top left;min-width:48vw">` +
      `<div style="transform:skewX(8deg)">` +
      `<div class="ri-kicker" style="font-weight:700;font-size:${U(20)};letter-spacing:.18em;color:#ffc400"></div>` +
      `<div class="ri-name" style="font-weight:900;font-size:${U(62)};line-height:1.04;text-transform:uppercase;text-shadow:${U(3)} ${U(3)} 0 #000"></div>` +
      `<div class="ri-meta" style="font-weight:600;font-size:${U(21)};letter-spacing:.08em;opacity:.92;margin-top:${U(2)}"></div>` +
      `<div class="ri-lm" style="font-weight:700;font-size:${U(28)};color:#ffc400;min-height:${U(36)};margin-top:${U(8)};text-shadow:${U(2)} ${U(2)} 0 #000"></div>` +
      `<div class="ri-skip" style="font-style:normal;font-weight:600;font-size:${U(13)};letter-spacing:.16em;opacity:.7;margin-top:${U(4)}">PRESS THROTTLE OR ENTER TO SKIP</div>` +
      `</div></div>`;
    el.querySelector('.ri-kicker').textContent = cupText;
    el.querySelector('.ri-name').textContent = r.name;
    el.querySelector('.ri-meta').textContent = `${r.city.toUpperCase()}  \u00b7  ${(r.lengthM / 1000).toFixed(1)} KM  \u00b7  ${lapText}  \u00b7  ${SPEED_CLASSES[this.speedClass].label.toUpperCase()} CLASS`;
    (document.getElementById('ui') || document.body).appendChild(el);
    this._overlay = { el, names, lm: el.querySelector('.ri-lm') };
  }
  _tickOverlay() {
    const o = this._overlay;
    if (!o) return;
    const n = o.names.length;
    if (!n) return;
    const per = Math.max(0.9, (INTRO_SECONDS - 1) / n);
    const i = Math.min(n - 1, Math.floor(Math.max(0, this._introT - 0.6) / per));
    const text = 'PAST  ' + o.names[i].toUpperCase();
    if (o.lm.textContent !== text) o.lm.textContent = text;
  }
  _hideOverlay() {
    if (this._overlay) this._overlay.el.remove();
    this._overlay = null;
  }

  // -------------------------------------------------------------------------------- countdown
  _updateCountdown(sim) {
    const game = this.game;
    const net = game.systems.net;
    if (this._goAt != null && net?.time) this.time = net.time() - this._goAt;
    else this.time += sim;
    const n = Math.ceil(-this.time);
    if (n !== this._count && n <= 3 && n >= 1) {
      this._count = n;
      this._emit('raceCountdown', { n });
    }
    // start boost: remember when the throttle went down (and stayed down)
    const thr = game.input.value('throttle') > 0.5;
    if (thr && this._throttleSince == null) this._throttleSince = this.time;
    else if (!thr) this._throttleSince = null;

    if (this.time >= 0) {
      this._count = 0;
      for (const r of this.racers) {
        if (!r.vehicle || r.isRemote) continue;
        r.vehicle.angVel?.set(0, 0, 0);
        if (r.isAI) r.vehicle.frozen = false;
      }
      this._setPlayerControl(this._autoPlayer ? 'ai' : 'player');
      let level = 0;
      const t0 = this._throttleSince;
      if (t0 != null && !this._autoPlayer) {
        if (t0 >= START_PERFECT[0] && t0 <= START_PERFECT[1]) level = 2;
        else if (t0 >= START_GOOD[0] && t0 < START_GOOD[1]) level = 1;
        else if (t0 < START_BOG) level = -1;
      }
      const pv = this._pv();
      if (level > 0 && pv?.boost) {
        pv.boost(START_BOOSTS[level][0], START_BOOSTS[level][1]);
        this._emit('boost', { kind: 'start', level, duration: START_BOOSTS[level][1] });
      } else if (level < 0) this._bogT = BOG_SECONDS;
      this.stats.startBoost = level;
      // the HUD shows `text` in the countdown slot right under GO! (src/ui/hud.js showStartWord)
      this._emit('raceStartBoost', { level, text: START_TEXT[level + 1] });
      // a few AI drivers nail the start too
      for (const r of this.racers) {
        if (r.isAI && r.vehicle?.boost && Math.random() < 0.3 * (this.ai.drivers.get(r)?.pace ?? 0.9)) r.vehicle.boost(4.5, 0.8);
        if (r.prog) r.prog.lapStart = 0;
      }
      this._emit('raceCountdown', { n: 0 });
      this._setState('racing');
    }
  }

  // ---------------------------------------------------------------------------------- racing
  _updateRacing(sim) {
    const game = this.game;
    this.time += sim;
    const g = this.geom;
    const me = this.playerRacer;
    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      const v = r.vehicle;
      if (r.isRemote || !v || !r.prog) continue;
      if (r.frozenUntil > this.time) {
        v.vel.set(0, v.vel.y, 0);
        v.angVel?.set(0, 0, 0);
      }
      if (!r.finished) this._holdInCorridor(r, v);
      const ev = r.prog.update(v.pos.x, v.pos.z, this.time);
      r.u = r.prog.u;
      r.s = Math.max(0, r.prog.best);
      r.lap = Math.min(this.laps, r.prog.lap + 1);
      if (r.prog.off <= 3) r.lastGoodU = r.prog.u;
      if (ev & EV_CHECKPOINT && !(ev & EV_LAP) && r.isPlayer) this._checkpoint(r.prog.nextCp - 1, this.time);
      if (ev & EV_LAP) {
        const lt = r.prog.lapTimes[r.prog.lapTimes.length - 1];
        r.bestLap = r.prog.bestLap;
        if (r.isPlayer) {
          this.stats.lapTimes.push(lt);
          this.ghost.onLap(lt);
          if (!(ev & EV_FINISH)) this._emit('raceLap', { lap: r.prog.lap + 1, laps: this.laps, lapTime: lt, best: r.prog.bestLap });
          this._checkpoint(0, this.time);
          if (r.prog.lap + 1 === this.laps && !(ev & EV_FINISH)) this._emit('raceFinalLap', { lap: this.laps, laps: this.laps });
        }
      }
      if (ev & EV_FINISH) {
        r.finished = true;
        r.time = r.prog.finishTime;
        if (r.isPlayer) this._onPlayerFinish();
      }
      // vehicles that broke (NaN state), fell into the water or left the corridor for good
      if (r.isAI && !r.finished && (v.broken || v.waterTime > RESCUE_WATER_TIME || r.prog.off > RESCUE_OFF_TRACK)) this.rescue(r, 'off');
    }
    rankRacers(this.racers, this._rank);
    if (me && me.pos !== this._lastPos) {
      this._lastPos = me.pos;
      this._emit('racePosition', { pos: me.pos, of: this.racers.length });
    }
    if (me && !me.finished && this.state === 'racing') this._watchPlayer(me, sim);
  }

  /**
   * The player passed checkpoint i (0 = the start / finish line). `split` is the race time there, `delta` the
   * difference to the same point of the player's best run on this route (negative = ahead, null = no reference).
   */
  _checkpoint(i, t) {
    const g = this.geom;
    const me = this.playerRacer;
    const n = g.checkpointS.length;
    const seq = this._lapSplits.length; // running index over the whole race
    this._lapSplits.push(t);
    const ref = this._splits && this._splits[seq];
    const delta = ref > 0 ? t - ref : null;
    this._emit('raceCheckpoint', { i, of: n, split: me?.prog ? me.prog.lastSplit : t, time: t, delta, lap: me?.prog ? me.prog.lap + (i === 0 ? 0 : 1) : 1 });
  }

  _watchPlayer(me, sim) {
    const v = me.vehicle;
    if (!v) return;
    const g = this.geom;
    const inp = this.game.input;
    // wrong way: facing against the route while moving
    g.sample(me.prog.s, _s);
    const facing = Math.cos(wrapAngle(v.yaw - _s.yaw));
    const wrong = facing < WRONG_WAY_COS && v.speed > 3;
    this._wrongT = wrong ? this._wrongT + sim : Math.max(0, this._wrongT - sim * 2);
    const ww = this._wrongT > WRONG_WAY_TIME;
    if (ww !== this.wrongWay) {
      this.wrongWay = ww;
      this._emit('raceWrongWay', { on: ww });
    }
    // rescue conditions
    this._offT = me.prog.off > RESCUE_OFF_TRACK ? this._offT + sim : 0;
    this._outT = me.prog.off > RESCUE_OUTSIDE ? (this._outT || 0) + sim : 0;
    const wantsToMove = inp.value('throttle') > 0.4 || inp.value('brake') > 0.4 || this._autoPlayer;
    const stuck = Math.abs(v.speed) < 1.5 && wantsToMove && this.time > 2 && me.frozenUntil < this.time;
    this._stuckT = stuck || (v.upsideTime ?? 0) > 1.5 ? this._stuckT + sim : 0;
    const water = (v.waterTime ?? 0) > RESCUE_WATER_TIME;
    if (this._offT > RESCUE_OFF_TIME || this._outT > RESCUE_OUTSIDE_TIME) this.rescue(me, 'off');
    else if (water) this.rescue(me, 'water');
    else if (this._stuckT > RESCUE_STUCK_TIME || v.broken) this.rescue(me, 'stuck');
    else if (inp.pressed('reset') && !this._player?.respawnHandlesRace) this.rescue(me, 'manual');
  }

  _onPlayerFinish() {
    const game = this.game;
    game.time.scale = FINISH_SLOWMO;
    this._finishT = 0;
    if (this.wrongWay) this._emit('raceWrongWay', { on: false });
    this.wrongWay = false;
    this._setPlayerControl('ai'); // the route follower brings the car to a stop
    this._setState('finished');
  }

  _updateFinished(dt, sim) {
    this._finishT += dt;
    if (this.game.time.scale < 1 && this._finishT > FINISH_SLOWMO_SECONDS) this.game.time.scale = 1;
    // the rest of the field keeps racing while the results are up
    this.time += sim;
    for (const r of this.racers) {
      if (r.isRemote || !r.vehicle || !r.prog || r.finished) continue;
      this._holdInCorridor(r, r.vehicle);
      const ev = r.prog.update(r.vehicle.pos.x, r.vehicle.pos.z, this.time);
      r.u = r.prog.u;
      if (ev & EV_FINISH) {
        r.finished = true;
        r.time = r.prog.finishTime;
      }
    }
    if (!this.results && this._finishT > FINISH_SLOWMO_SECONDS) this._publishResults();
  }

  _publishResults() {
    const me = this.playerRacer;
    const g = this.geom;
    const total = g.raceLength * this.laps;
    // racers still on track get an estimated time from their pace so far
    const list = this.racers.map((r) => {
      let time = r.time;
      let estimated = false;
      if (!r.finished) {
        const done = clamp((r.isRemote ? r.u : r.prog?.best) ?? 0, 1, total);
        time = Math.max(me.time + 0.05, this.time * (total / done));
        estimated = true;
      }
      return { id: r.id, name: r.name, time, isPlayer: r.isPlayer, isAI: r.isAI, isRemote: r.isRemote, bestLap: Number.isFinite(r.bestLap) ? r.bestLap : null, car: r.carName, estimated, finished: r.finished };
    });
    list.sort((a, b) => (a.finished !== b.finished ? (a.finished ? -1 : 1) : a.time - b.time));
    list.forEach((r, i) => (r.pos = i + 1));
    const mine = list.find((r) => r.isPlayer);
    const pos = mine.pos;
    const route = this.route;
    const profile = this.game.systems.profile || this.game.profile;
    const prevBest = profile?.raceBest?.[route.id] || null;
    const newBest = !prevBest || !(prevBest.time > 0) || me.time < prevBest.time;
    let reward;
    if (this.timeTrial) reward = 400 + (newBest ? 1200 : 0);
    else reward = Math.round(((1200 + (route.lengthM / 1000) * this.laps * 260) * (0.8 + 0.1 * route.difficulty) * POS_FACTOR[Math.min(pos, 8) - 1] * (0.4 + 0.6 * Math.min(1, (list.length - 1) / 7))) / 10) * 10;
    if (profile) {
      try {
        profile.addMoney?.(reward, 'race');
        profile.raceBest = profile.raceBest || {};
        if (newBest || pos < (prevBest?.pos ?? 99)) {
          profile.raceBest[route.id] = { time: newBest ? me.time : prevBest.time, pos: Math.min(pos, prevBest?.pos ?? 99) };
        }
        if (pos === 1 && !this.timeTrial && list.length > 1) profile.addStat?.('racesWon', 1);
        profile.save?.();
      } catch (err) {
        console.error('[race] profile update failed', err);
      }
    }
    let cup = null;
    if (this.cup) {
      const c = this.cup;
      // points per race, totals summed from them: a retried race replaces its own round, never counts twice
      const round = {};
      list.forEach((r) => {
        r.points = CUP_POINTS[r.pos - 1] ?? 0;
        round[r.name] = r.points;
      });
      c.rounds = c.rounds || [];
      c.rounds[c.index] = round;
      c.points = {};
      for (const rd of c.rounds) if (rd) for (const name in rd) c.points[name] = (c.points[name] || 0) + rd[name];
      const standings = Object.entries(c.points).map(([name, points]) => ({ name, points, isPlayer: name === me.name })).sort((a, b) => b.points - a.points);
      standings.forEach((s, i) => (s.pos = i + 1));
      c.standings = standings;
      c.done = c.index + 1 >= c.routes.length;
      let bonus = 0;
      if (c.done) {
        const p = standings.find((s) => s.isPlayer)?.pos ?? 9;
        bonus = CUP_BONUS[p - 1] ?? 0;
        if (bonus && profile?.addMoney && !c.bonusPaid) profile.addMoney(bonus, 'cup');
        c.bonusPaid = true;
      }
      cup = { id: c.id, name: c.name, index: c.index, count: c.routes.length, done: c.done, standings, bonus };
    }
    if (newBest && this._lapSplits.length) this._saveSplits(this._lapSplits.slice());
    this.ghost.onFinish(me.time, newBest);
    this.results = {
      routeId: route.id, routeName: route.name, pos, of: list.length, time: me.time, bestLap: Number.isFinite(me.bestLap) ? me.bestLap : null,
      lapTimes: me.prog.lapTimes.slice(), results: list, reward, newBest, prevBest: prevBest?.time ?? null, timeTrial: this.timeTrial, cup,
      laps: this.laps, speedClass: this.speedClass, stats: { ...this.stats }, net: !!this.opts.net,
    };
    this._emit('raceFinish', { pos, time: me.time, results: list.map((r) => ({ name: r.name, time: r.time, pos: r.pos, isPlayer: r.isPlayer })), reward });
    const ui = this.game.systems.ui;
    if (ui?.has?.('raceResults') ?? ui?.open) ui.open('raceResults', this.results);
    else console.info(`[race] finished P${pos}/${list.length} in ${formatTime(me.time)} (reward $${reward})`);
  }

  // ------------------------------------------------------------------- free-roam start markers
  _buildMarkers() {
    if (this._markers || !this.routes.length) return;
    const group = new THREE.Group();
    group.name = 'raceMarkers';
    const ringGeo = new THREE.RingGeometry(MARKER_RADIUS - 0.9, MARKER_RADIUS, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(MARKER_RADIUS - 0.45, MARKER_RADIUS - 0.45, 7, 28, 1, true);
    beamGeo.translate(0, 3.5, 0);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const items = [];
    for (const r of this.routes) {
      if (r.available === false) continue;
      const root = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, ringMat);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      ring.position.y = 0.12;
      const label = makeLabel(r.name);
      label.position.y = 9;
      root.add(ring, beam, label);
      root.position.set(r.start.x, 0, r.start.z);
      root.visible = false;
      group.add(root);
      items.push({ route: r, root, ring, beam, label, seated: false, stopT: 0, hinted: false });
    }
    this.game.scene.add(group);
    this._markers = { group, items, t: 0, cooldown: 0, geos: [ringGeo, beamGeo], mats: [ringMat, beamMat] };
  }

  _updateMarkers(dt) {
    const m = this._markers;
    if (!m) return;
    const game = this.game;
    const show = this.state === 'idle' && game.mode === 'roam';
    m.group.visible = show;
    if (!show) return;
    m.t += dt;
    m.cooldown -= dt;
    const fx = game.focus.x;
    const fz = game.focus.z;
    const v = this._pv();
    const pulse = 1 + 0.06 * Math.sin(m.t * 4);
    for (const it of m.items) {
      const dx = it.root.position.x - fx;
      const dz = it.root.position.z - fz;
      const d = Math.hypot(dx, dz);
      it.root.visible = d < MARKER_RANGE;
      if (!it.root.visible) {
        it.seated = false;
        continue;
      }
      if (!it.seated || (d < 80 && m.t - (it.seatT || 0) > 1)) {
        it.root.position.y = this._groundY(it.root.position.x, it.root.position.z, game.world.heightAt(it.root.position.x, it.root.position.z) + 3);
        it.seated = true;
        it.seatT = m.t;
      }
      it.ring.scale.setScalar(pulse);
      it.label.quaternion.copy(game.camera.quaternion);
      const s = clamp(d / 40, 1, 6);
      it.label.scale.set(12 * s, 3 * s, 1);
      it.label.position.y = 7 + 2.5 * s;
      if (!v || d > 60) {
        it.hinted = false;
        it.stopT = 0;
        continue;
      }
      const inside = Math.hypot(it.root.position.x - v.pos.x, it.root.position.z - v.pos.z) < MARKER_RADIUS;
      if (inside && !it.hinted) {
        it.hinted = true;
        game.systems.ui?.toast?.(`${it.route.name}: stop here or press Q to race`, { kind: 'info', ms: 3500 });
      }
      if (!inside) {
        it.stopT = 0;
        if (d > 25) it.hinted = false;
        continue;
      }
      it.stopT = Math.abs(v.speed) < 1.2 ? it.stopT + dt : 0;
      if (m.cooldown <= 0 && (game.input.pressed('interact') || it.stopT > MARKER_STOP_TIME)) {
        m.cooldown = 6;
        it.stopT = 0;
        this.offer(it.route.id);
      }
    }
  }

  /** Offer a route to the player (race select screen when the UI exists, else start right away). */
  offer(routeId) {
    const ui = this.game.systems.ui;
    if (ui?.has?.('raceSelect')) ui.open('raceSelect', { routeId });
    else this.start(routeId, {});
  }

  dispose() {
    if (this.state !== 'idle') this._teardown();
    const m = this._markers;
    if (m) {
      this.game.scene.remove(m.group);
      m.geos.forEach((g) => g.dispose());
      m.mats.forEach((x) => x.dispose());
      for (const it of m.items) {
        it.label.material.map.dispose();
        it.label.material.dispose();
        it.label.geometry.dispose();
      }
    }
    for (const k in this.plugins) this.plugins[k]?.dispose?.();
  }
}

/** Billboard with the route name (canvas texture, PS2-style italic caps on a navy plate). */
function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#0b1020';
  x.beginPath();
  x.moveTo(26, 14);
  x.lineTo(506, 14);
  x.lineTo(486, 114);
  x.lineTo(6, 114);
  x.closePath();
  x.fill();
  x.fillStyle = '#ffc400';
  x.fillRect(6, 104, 480, 10);
  x.font = 'italic 800 30px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  x.fillText('GRAND PRIX', 40, 46);
  x.fillStyle = '#ffffff';
  let size = 46;
  do {
    x.font = `italic 800 ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    size -= 2;
  } while (x.measureText(text.toUpperCase()).width > 440 && size > 18);
  x.fillText(text.toUpperCase(), 40, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  mesh.renderOrder = 5;
  return mesh;
}
