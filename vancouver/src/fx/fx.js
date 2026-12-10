// System 'fx' (docs/contracts/shared-wave2.md B, details in docs/contracts/fx.md):
// the particles and marks that make driving feel physical and arcade events feel juicy.
//
// What it draws (<= 4 draw calls, all hidden while idle):
//   particles (lit + emissive pools, src/fx/particles.js), skid marks (src/fx/skidmarks.js),
//   speed lines (src/fx/screen.js). Flashes go through the final blit, no draw call.
//
// What it listens to by itself:
//   wheels of game.player.vehicle, race.racers[].vehicle and net.players cars  -> tyre smoke, dust,
//       clods, wet spray, water splashes, snow powder, skid marks, landing dust, drift sparks,
//       exhaust backfire, boost flames
//   events collision, drift, boost, racerBoost, nearMiss, raceFinish, itemHit, respawn, teleport
//   sky / world around the camera -> rain splashes, drifting leaves / cherry petals, street steam at night
//
// Public API (stable): emit, trail, skid, flash, shockwave, speedLines  (+ extras: pulse, clear, ambient)
import * as THREE from 'three';
import { sharedUniforms } from '../render/shaderlib.js';
import { SURFACE, LC } from '../core/config.js';
import { createAtlasTexture } from './textures.js';
import { Particles, KINDS, MODE_FLAT } from './particles.js';
import { SkidMarks } from './skidmarks.js';
import { ScreenFx } from './screen.js';

// ------------------------------------------------------------------------------------- tuning
const T = {
  cullDist: 260, // vehicles further than this from the camera get no wheel effects (m)
  // tyre smoke (hard surfaces)
  smokeSlip: 0.16, // wheel.slip above which smoke starts
  smokeRate: 46, // puffs per second per wheel at full slip (player)
  smokeRateOther: 22, // same for AI / remote cars
  // dust (soft surfaces)
  dustSpeedRate: 15, // per second per rear wheel at dustSpeed m/s without any slip
  dustSpeed: 26,
  dustSlipRate: 34,
  clodRate: 9,
  // wet roads
  wetMin: 0.3, // sharedUniforms.uWet above which wheels throw spray
  sprayRate: 30,
  spraySpeed: 9, // m/s where spray starts
  // water
  splashRate: 40,
  // skid marks
  skidSlip: 0.1,
  skidAlpha: 0.82,
  trackAlpha: 0.34, // tyre tracks on grass / dirt
  softTrackDist: 120, // soft-ground tracks only this close to the camera (terrain LOD further out)
  // landing
  landAir: 0.28, // s airborne before a landing counts
  // exhaust
  backfireRpm: 0.62, // share of the redline
  backfireCool: [0.35, 0.8],
  boostFlameRate: 70,
  // drift sparks
  driftSparkRate: 54, // per second per rear wheel
  driftColors: [0xfff2c0, 0xffd23a, 0xff7a1a, 0xff2d2d], // level 0 (charging) .. 3, contract C.4
  // collisions
  hitMinGap: 0.07, // s between two spark bursts
  hitFullSpeed: 16, // closing speed (m/s) for the biggest burst
  // race finish
  partySeconds: 3.2, // confetti keeps falling in front of the car this long
  partyRate: [46, 95], // pieces per second: finished / won
  partyLead: 0.85, // s of travel ahead of the car where it falls
  // speed lines
  lineKmh: [130, 240], // free-roam speed range mapped to 0 .. lineRoamMax
  lineRoamMax: 0.34,
  lineBoost: 0.85,
  // wind streaks: world-space streak particles rushing past the camera (setting 'speedFx')
  windKmh: [90, 200], // none below, full rate above
  windRate: 34, // per second at full speed
  windBoost: 40, // extra per second while boosting
  windAhead: [14, 30], // m in front of the camera where they appear
  windRing: [2.2, 7], // m off the view axis (the car sits inside the ring)
  // ambient
  ambientMaxAlt: 45, // no ambient effects when the camera is higher than this above the ground (m)
  rainRate: 150, // ripples per second around the camera in full rain
  rainRadius: 26,
  leafRate: { forest: 2.6, park: 1.6, residential: 0.8 }, // per second
  petalChance: 0.3, // share of 256 m cells with cherry trees in bloom
  steamNight: 0.4, // uNight above which street steam shows
  steamCell: 72, // one candidate vent per cell (m)
  steamChance: 0.34,
  steamRate: 6.5,
};

const SOFT = 1;
const HARD = 0;
const WATER = 2;
const SNOW = 3;
// surface id (config.SURFACE) -> class
const SURFACE_CLASS = new Uint8Array(16);
SURFACE_CLASS[SURFACE.GRASS] = SOFT;
SURFACE_CLASS[SURFACE.DIRT] = SOFT;
SURFACE_CLASS[SURFACE.SAND] = SOFT;
SURFACE_CLASS[SURFACE.FOREST] = SOFT;
SURFACE_CLASS[SURFACE.WATER] = WATER;
SURFACE_CLASS[SURFACE.SNOW] = SNOW;
// dust colour per soft surface
const DUST_COLOR = [];
DUST_COLOR[SURFACE.GRASS] = 0x8f8a5e;
DUST_COLOR[SURFACE.DIRT] = 0xa58a66;
DUST_COLOR[SURFACE.SAND] = 0xcdb98a;
DUST_COLOR[SURFACE.FOREST] = 0x7a6a4c;
const CLOD_COLOR = [];
CLOD_COLOR[SURFACE.GRASS] = 0x4b5a2a;
CLOD_COLOR[SURFACE.DIRT] = 0x5b4630;
CLOD_COLOR[SURFACE.SAND] = 0xb8a070;
CLOD_COLOR[SURFACE.FOREST] = 0x44382a;

const SPORTY = { sports: 1, muscle: 1, super: 1, coupe: 1, kart: 1 };
const PETALS = [0xffc9dc, 0xffe3ec, 0xffb3cf];
const NO_OPTS = Object.freeze({});
const WARM_FRAMES = 3; // frames after boot in which the fx meshes are drawn empty (shader warm-up)

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth01 = (t) => {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
function cellHash(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2147483629)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Per-vehicle bookkeeping (allocated once per car, never per frame). */
class Rig {
  constructor(id) {
    this.skidKeys = [0, 1, 2, 3].map((i) => `fx${id}:${i}`);
    this.skidOn = [false, false, false, false];
    this.acc = new Float32Array(12); // emission accumulators: 0-3 smoke/dust, 4-7 secondary, 8-9 exhaust, 10-11 sparks
    this.seen = 0;
    this.air = 0;
    this.vyAir = 0;
    this.wasGround = true;
    this.prevThrottle = 0;
    this.backfireCool = 0;
    this.driftLevel = 0;
    this.boostColor = 0x8fd0ff;
    this.prevYaw = 0;
    this.hasYaw = false;
  }
}

/** Handle returned by fx.trail(): a continuous emitter the caller moves. */
class Trail {
  constructor(fx) {
    this.fx = fx;
    this.o = {};
    this.active = false;
  }
  start(kind, opts) {
    const o = this.o;
    for (const k in o) delete o[k];
    Object.assign(o, opts);
    this.kind = kind;
    this.rate = (opts && opts.rate) || 30;
    this.inherit = opts && opts.inherit !== undefined ? opts.inherit : 1;
    this.bvx = o.vx || 0;
    this.bvy = o.vy || 0;
    this.bvz = o.vz || 0;
    this.acc = 0;
    this.has = false;
    this.t = 0;
    this.active = true;
    return this;
  }
  /** Move the emitter; spawns `rate` particles per second along the path since the last call. */
  at(x, y, z, vx = 0, vy = 0, vz = 0) {
    if (!this.active) return;
    const fx = this.fx;
    const now = fx.particles ? fx.particles.time : 0;
    const dt = this.has ? Math.min(0.1, now - this.t) : 0;
    this.acc += this.rate * dt;
    const n = this.acc | 0;
    if (n > 0) {
      this.acc -= n;
      const o = this.o;
      o.vx = this.bvx + vx * this.inherit;
      o.vy = this.bvy + vy * this.inherit;
      o.vz = this.bvz + vz * this.inherit;
      o.count = 1;
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n; // spread along the segment travelled since the last call
        fx.emit(this.kind, this.x + (x - this.x) * k, this.y + (y - this.y) * k, this.z + (z - this.z) * k, o);
      }
    }
    this.x = x;
    this.y = y;
    this.z = z;
    this.t = now;
    this.has = true;
  }
  stop() {
    if (!this.active) return;
    this.active = false;
    this.fx._trailPool.push(this);
  }
}

class Fx {
  constructor(game) {
    this.game = game;
    this.name = 'fx';
    this.particles = null;
    this.skidMarks = null;
    this.screen = null;
    this.atlas = null;
    /** switches for the ambient emitters (the viewer and photo tools flip these) */
    this.ambient = { rain: true, leaves: true, steam: true };
    this.enabled = true;

    this._rigs = new Map();
    this._rigId = 0;
    this._trailPool = [];
    this._offs = [];
    this._g = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
    this._o = {}; // scratch opts for internal emits (fields are reset by _opts())
    this._lineReq = 0;
    this._lineUntil = 0;
    this._boostUntil = 0;
    this._boostLevel = 0;
    this._hitAt = -1;
    this._shimmer = 0; // frames until a respawn shimmer is spawned at the player
    this._party = 0; // s of confetti shower left
    this._warmFrames = WARM_FRAMES; // frames left in which the (empty) fx meshes are drawn to compile their shaders
    this._partyRate = 0;
    this._partyAcc = 0;
    this._rain = 0;
    this._rainAcc = 0;
    this._leafAcc = 0;
    this._ventX = new Float32Array(9);
    this._ventY = new Float32Array(9);
    this._ventZ = new Float32Array(9);
    this._ventOn = new Uint8Array(9);
    this._ventAcc = new Float32Array(9);
    this._ventCell = [NaN, NaN];
    this._ventScan = 9;
    this._seed = 0x1234567;
    this._statObj = { live: 0, spawned: 0, skidQuads: 0, draws: 0 };
    this._forEachNet = (p) => this._sampleRemote(p);
  }

  // ------------------------------------------------------------------------------ lifecycle
  init(game) {
    this.atlas = createAtlasTexture(THREE);
    this.particles = new Particles(this.atlas);
    this.skidMarks = new SkidMarks();
    this.screen = new ScreenFx(game);
    game.scene.add(this.skidMarks.mesh, this.particles.meshes[0], this.particles.meshes[1], this.screen.mesh);

    const on = (name, fn) => this._offs.push(game.events.on(name, fn));
    on('collision', (e) => this._onCollision(e || NO_OPTS));
    on('drift', (e) => this._onDrift(e || NO_OPTS));
    on('boost', (e) => this._onBoost(e || NO_OPTS));
    on('racerBoost', (e) => {
      // AI racers: only the flame colour (their flames come from vehicle.boosting)
      if (e && e.vehicle && e.duration > 0) this._rig(e.vehicle).boostColor = this._boostColor(e.kind, e.level | 0);
    });
    on('nearMiss', (e) => this._onNearMiss(e || NO_OPTS));
    on('raceFinish', (e) => this._onRaceFinish(e || NO_OPTS));
    on('itemHit', (e) => this._onItemHit(e || NO_OPTS));
    on('respawn', () => (this._shimmer = 2));
    on('teleport', () => (this._shimmer = 3));
  }

  dispose() {
    for (const off of this._offs) off();
    this._offs.length = 0;
    this.particles?.dispose();
    this.skidMarks?.dispose();
    this.screen?.dispose();
    this.atlas?.dispose();
    this.particles = this.skidMarks = this.screen = null;
  }

  stats() {
    const s = this._statObj;
    if (!this.particles) return s;
    s.live = this.particles.live();
    s.spawned = this.particles.spawned;
    s.skidQuads = this.skidMarks.used;
    s.draws = (this.particles.meshes[0].visible ? 1 : 0) + (this.particles.meshes[1].visible ? 1 : 0) +
      (this.skidMarks.mesh.visible ? 1 : 0) + (this.screen.mesh.visible ? 1 : 0);
    return s;
  }

  // ------------------------------------------------------------------------------ public API
  /**
   * Spawn particles. kind: 'smoke' | 'dust' | 'spark' | 'splash' | 'flame' | 'confetti' | 'star' | 'debris' |
   * 'ring' | 'leaf' | 'steam' | 'glow' (+ 'clod', 'mist', 'snow', 'glint', 'streak', 'ripple').
   * opts: { count, vx, vy, vz, spread, size, life, color, gravity, ... } see docs/contracts/fx.md.
   */
  emit(kind, x, y, z, opts) {
    const P = this.particles;
    if (!P || !this.enabled) return;
    const K = KINDS[kind];
    if (!K) {
      if (!this._warned) console.warn(`[fx] unknown particle kind "${kind}"`);
      this._warned = true;
      return;
    }
    let floor = opts ? opts.floor : undefined;
    if (floor === undefined && (K.drag === 0 || K.mode === MODE_FLAT || kind === 'confetti' || kind === 'leaf')) {
      // things that bounce, rest or lie on the ground need to know where it is
      const g = this._ground(x, z, y);
      floor = g.y;
      if (K.mode === MODE_FLAT && (!opts || opts.ny === undefined)) {
        const o = this._copyOpts(opts);
        o.nx = g.nx;
        o.ny = g.ny;
        o.nz = g.nz;
        P.emit(K, x, Math.max(y, g.y + 0.06), z, o, floor);
        return;
      }
    }
    P.emit(K, x, y, z, opts, floor);
  }

  /** Continuous emitter you move yourself: const t = fx.trail('smoke', {rate: 40}); t.at(x, y, z, vx, vy, vz); t.stop(). */
  trail(kind, opts) {
    const t = this._trailPool.pop() || new Trail(this);
    return t.start(kind, opts || NO_OPTS);
  }

  /** Append to the skid-mark strip `key` (one per wheel). (x, y, z) on the ground; alpha 0 breaks the strip. */
  skid(key, x, y, z, width = 0.22, alpha = 0.7) {
    if (this.skidMarks && this.enabled) this.skidMarks.add(key, x, y, z, width, alpha, 0);
  }

  /** Full-screen flash (colour 0xRRGGBB) that fades out in `seconds`. */
  flash(color = 0xffffff, strength = 0.4, seconds = 0.25) {
    if (this.screen && this.enabled) this.screen.flash(color, strength, seconds);
  }

  /** Expanding ring on the ground, `radius` metres after `seconds`. */
  shockwave(x, y, z, radius = 4, color = 0xffffff, seconds = 0.45) {
    if (!this.particles || !this.enabled) return;
    const g = this._ground(x, z, y);
    const o = this._opts();
    o.size = radius * 2;
    o.life = seconds;
    o.color = color;
    o.nx = g.nx;
    o.ny = g.ny;
    o.nz = g.nz;
    this.particles.emit(KINDS.ring, x, Math.max(y, g.y) + 0.07, z, o, g.y);
  }

  /**
   * Camera-attached streaks. Call every frame while you want them (the request expires after
   * `hold` seconds); fx adds its own for boosts and very high speed.
   */
  speedLines(strength = 1, hold = 0.3) {
    this._lineReq = clamp(strength, 0, 1);
    this._lineUntil = this.game.time.now + hold;
  }

  /** Quick burst of streaks on one side of the screen (side < 0 left, > 0 right, 0 both). */
  pulse(side = 0, strength = 0.6) {
    this.screen?.pulse(side, strength);
  }

  /** Remove every particle and skid mark at once (race restart, garage, long teleport). */
  clear() {
    this.particles?.clear();
    this.skidMarks?.clear();
    this._party = 0;
    this._shimmer = 0;
  }

  // ------------------------------------------------------------------------------ helpers
  _rnd() {
    let s = this._seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this._seed = s;
    return (s >>> 0) / 4294967296;
  }

  /** Scratch opts object with every field cleared. */
  _opts() {
    const o = this._o;
    o.count = 1;
    o.vx = o.vy = o.vz = 0;
    o.spread = o.up = o.size = o.life = o.color = o.colorEnd = o.alpha = o.gravity = o.drag = o.grow = o.stretch = undefined;
    o.radius = o.delay = 0;
    o.nx = o.ny = o.nz = undefined;
    return o;
  }

  _copyOpts(src) {
    const o = this._opts();
    if (src) for (const k in src) o[k] = src[k];
    return o;
  }

  /** Drivable ground under (x, z) near height y (roads and bridge decks included). */
  _ground(x, z, y) {
    const g = this._g;
    const w = this.game.world;
    if (w && w.ground) w.ground(x, z, y + 0.6, g);
    else {
      g.y = 0;
      g.nx = 0;
      g.ny = 1;
      g.nz = 0;
      g.surface = 0;
    }
    return g;
  }

  _rig(obj) {
    let r = this._rigs.get(obj);
    if (!r) {
      r = new Rig(++this._rigId);
      this._rigs.set(obj, r);
    }
    r.seen = this.game.time.now;
    return r;
  }

  // ------------------------------------------------------------------------------ frame
  update(dt) {
    const P = this.particles;
    if (!P || !this.enabled) return;
    const game = this.game;
    const sdt = game.time.simDt === undefined ? dt : game.time.simDt;
    this._camX = game.camera.position.x;
    this._camY = game.camera.position.y;
    this._camZ = game.camera.position.z;
    if (sdt > 0) {
      const pv = game.player && game.player.vehicle;
      if (pv) this._sampleVehicle(pv, true, sdt);
      const racers = game.systems.race && game.systems.race.racers;
      if (racers) {
        for (let i = 0; i < racers.length; i++) {
          const v = racers[i] && racers[i].vehicle;
          if (v && v !== pv) this._sampleVehicle(v, false, sdt);
        }
      }
      const net = game.systems.net;
      if (net && net.players && net.players.forEach) {
        this._sdt = sdt;
        net.players.forEach(this._forEachNet);
      }
      if (this._shimmer > 0 && --this._shimmer === 0) this._spawnShimmer();
      if (this._party > 0) this._partyTick(sdt);
      this._ambient(sdt);
    }
    this._autoSpeedLines(dt);
    if ((game.time.frame & 255) === 0) this._pruneRigs();
  }

  lateUpdate(dt) {
    const P = this.particles;
    if (!P) return;
    const game = this.game;
    const sdt = game.time.simDt === undefined ? dt : game.time.simDt;
    const before = P.time;
    P.update(sdt, game.camera);
    if (P.time < before) this.skidMarks.shiftTime(before + sdt - P.time); // particle clock was rebased
    this.skidMarks.update(P.time, game.camera);
    this.screen.update(dt, game.time.now);
    if (this._warmFrames > 0) {
      // The meshes are hidden until something is emitted, so their programs would compile in the frame of the
      // first tyre smoke / skid mark / speed line (a 90 ms frame in the first seconds of driving). Drawing
      // them empty for a few frames behind the loading screen moves that cost to boot.
      this._warmFrames--;
      this.skidMarks.mesh.visible = P.meshes[0].visible = P.meshes[1].visible = this.screen.mesh.visible = true;
    }
  }

  _pruneRigs() {
    const now = this.game.time.now;
    for (const [obj, rig] of this._rigs) if (now - rig.seen > 10) this._rigs.delete(obj);
  }

  // ------------------------------------------------------------------------------ vehicles
  /** Wheel effects for a Vehicle (src/vehicle/vehicle.js). */
  _sampleVehicle(v, isPlayer, dt) {
    const pos = v.pos;
    if (!pos || v.frozen) return;
    const dxc = pos.x - this._camX;
    const dzc = pos.z - this._camZ;
    const d2 = dxc * dxc + dzc * dzc;
    if (d2 > T.cullDist * T.cullDist) return;
    const wheels = v.wheels;
    if (!wheels || wheels.length < 4 || !wheels[0].pos) {
      this._sampleKinematic(v, v, dt);
      return;
    }
    const rig = this._rig(v);
    const P = this.particles;
    const vel = v.vel;
    const speed = Math.abs(v.speed || 0);
    // body axes from the quaternion (forward = -Z, right = +X)
    const q = v.quat;
    const fwx = -2 * (q.x * q.z + q.w * q.y);
    const fwy = -2 * (q.y * q.z - q.w * q.x);
    const fwz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const rtx = 1 - 2 * (q.y * q.y + q.z * q.z);
    const rty = 2 * (q.x * q.y + q.w * q.z);
    const rtz = 2 * (q.x * q.z - q.w * q.y);
    const spec = v.spec || NO_OPTS;
    const tire = spec.tire || NO_OPTS;
    const tireW = tire.width || 0.22;
    const tireR = tire.radius || 0.32;
    const wet = sharedUniforms.uWet.value;
    const near = d2 < T.softTrackDist * T.softTrackDist;
    const smokeRate = isPlayer ? T.smokeRate : T.smokeRateOther;
    const o = this._opts();

    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const rear = i >= 2;
      const wp = w.pos;
      let skidAlpha = 0;
      let tint = 0;
      if (w.contact) {
        const slip = w.slip || 0;
        const cls = SURFACE_CLASS[w.surface | 0];
        // how fast the tyre surface moves over the ground along the car (burnout: backwards)
        const spin = w.omega !== undefined ? clamp(w.omega * tireR - (w.vx || 0), -8, 8) : 0;
        o.vx = vel.x * 0.22 - fwx * spin * 0.3;
        o.vy = 0;
        o.vz = vel.z * 0.22 - fwz * spin * 0.3;
        o.color = undefined;
        o.count = 1;
        if (cls === HARD) {
          if (slip > T.smokeSlip) {
            const k = (slip - T.smokeSlip) / (1 - T.smokeSlip);
            rig.acc[i] += smokeRate * (0.25 + 0.75 * k) * dt;
            const n = rig.acc[i] | 0;
            if (n > 0) {
              rig.acc[i] -= n;
              o.count = n;
              o.alpha = 0.3 + 0.28 * k;
              P.emit(KINDS.smoke, wp.x, wp.y + 0.12, wp.z, o, wp.y);
              o.alpha = undefined;
            }
          }
          if (slip > T.skidSlip) skidAlpha = clamp((slip - T.skidSlip) / 0.45, 0, 1) * T.skidAlpha;
          if (wet > T.wetMin && speed > T.spraySpeed) {
            // rooster tail of spray on wet asphalt
            const k = (wet - T.wetMin) / (1 - T.wetMin) * clamp((speed - T.spraySpeed) / 25, 0, 1);
            rig.acc[4 + i] += T.sprayRate * k * (rear ? 1 : 0.4) * dt;
            const n = rig.acc[4 + i] | 0;
            if (n > 0) {
              rig.acc[4 + i] -= n;
              o.count = n;
              o.vx = vel.x * 0.42;
              o.vz = vel.z * 0.42;
              o.up = 1.2 + speed * 0.05;
              P.emit(KINDS.mist, wp.x, wp.y + 0.15, wp.z, o, wp.y);
              o.up = undefined;
            }
          }
        } else if (cls === SOFT) {
          const rate = (rear ? T.dustSpeedRate * clamp(speed / T.dustSpeed, 0, 1) : 0) + T.dustSlipRate * slip;
          rig.acc[i] += (isPlayer ? rate : rate * 0.5) * dt;
          let n = rig.acc[i] | 0;
          if (n > 0) {
            rig.acc[i] -= n;
            o.count = n;
            o.color = DUST_COLOR[w.surface] || 0xa58a66;
            o.alpha = w.surface === SURFACE.GRASS ? 0.26 : 0.42;
            P.emit(KINDS.dust, wp.x, wp.y + 0.12, wp.z, o, wp.y);
            o.alpha = undefined;
          }
          if (slip > 0.2 || (rear && speed > 14)) {
            rig.acc[4 + i] += T.clodRate * (0.3 + slip) * dt;
            n = rig.acc[4 + i] | 0;
            if (n > 0) {
              rig.acc[4 + i] -= n;
              o.count = n;
              o.color = CLOD_COLOR[w.surface] || 0x5b4630;
              o.vx = vel.x * 0.3 - fwx * (2 + spin * 0.4);
              o.vz = vel.z * 0.3 - fwz * (2 + spin * 0.4);
              P.emit(KINDS.clod, wp.x, wp.y + 0.1, wp.z, o, wp.y);
            }
          }
          if (near && speed > 1.5) {
            skidAlpha = T.trackAlpha * clamp(0.45 + slip, 0, 1);
            tint = 1;
          }
        } else if (cls === SNOW) {
          rig.acc[i] += (T.dustSpeedRate * clamp(speed / 18, 0, 1) + T.dustSlipRate * slip) * dt;
          const n = rig.acc[i] | 0;
          if (n > 0) {
            rig.acc[i] -= n;
            o.count = n;
            P.emit(KINDS.snow, wp.x, wp.y + 0.12, wp.z, o, wp.y);
          }
        } else if (cls === WATER && speed > 1.5) {
          // sheets thrown sideways and up, plus fine spray
          const k = clamp(speed / 16, 0.15, 1);
          rig.acc[i] += T.splashRate * k * dt;
          const n = rig.acc[i] | 0;
          if (n > 0) {
            rig.acc[i] -= n;
            const side = (i & 1 ? 1 : -1) * (1.5 + 3 * k);
            o.count = n;
            o.vx = vel.x * 0.35 + rtx * side;
            o.vz = vel.z * 0.35 + rtz * side;
            o.up = 2 + 3.5 * k;
            o.size = 0.35 + 0.4 * k;
            P.emit(KINDS.splash, wp.x, wp.y + 0.1, wp.z, o, wp.y);
            o.size = undefined;
            o.vx = vel.x * 0.3;
            o.vz = vel.z * 0.3;
            o.up = 1.5 + 2 * k;
            P.emit(KINDS.mist, wp.x, wp.y + 0.2, wp.z, o, wp.y);
            o.up = undefined;
          }
        }
      }
      // skid strip (alpha 0 = break, sent once)
      if (skidAlpha > 0.01) {
        this.skidMarks.add(rig.skidKeys[i], wp.x, wp.y, wp.z, tireW * 0.95, skidAlpha, tint);
        rig.skidOn[i] = true;
      } else if (rig.skidOn[i]) {
        this.skidMarks.add(rig.skidKeys[i], 0, 0, 0, 0, 0, 0);
        rig.skidOn[i] = false;
      }
    }

    // landing dust
    if (v.onGround) {
      if (!rig.wasGround && rig.air > T.landAir) this._landing(v, rig, isPlayer);
      rig.air = 0;
    } else {
      rig.air += dt;
      rig.vyAir = vel.y;
    }
    rig.wasGround = !!v.onGround;

    // drift sparks at the rear wheels, level-up pop
    const level = v.driftLevel | 0;
    if (v.drifting && v.onGround) {
      if (level > rig.driftLevel) this._driftPop(v, level);
      if (level >= 1) {
        const color = T.driftColors[Math.min(level, 3)];
        for (let i = 2; i < 4; i++) {
          const w = wheels[i];
          if (!w.contact) continue;
          rig.acc[8 + i] += T.driftSparkRate * (isPlayer ? 1 : 0.5) * dt;
          const n = rig.acc[8 + i] | 0;
          if (n <= 0) continue;
          rig.acc[8 + i] -= n;
          const o2 = this._opts();
          const side = i & 1 ? 1 : -1;
          o2.count = n;
          o2.vx = vel.x * 0.55 - fwx * 2.2 + rtx * side * 1.6;
          o2.vy = 0.6;
          o2.vz = vel.z * 0.55 - fwz * 2.2 + rtz * side * 1.6;
          o2.spread = 2.2;
          o2.up = 2.4;
          o2.color = color;
          o2.colorEnd = color;
          o2.life = 0.42;
          o2.size = level >= 3 ? 0.12 : 0.095;
          P.emit(KINDS.spark, w.pos.x, w.pos.y + 0.06, w.pos.z, o2, w.pos.y);
        }
      }
    }
    rig.driftLevel = v.drifting ? level : 0;

    this._exhaust(v, rig, isPlayer, dt, fwx, fwy, fwz, rtx, rty, rtz);
  }

  _landing(v, rig, isPlayer) {
    const P = this.particles;
    const k = clamp(Math.abs(rig.vyAir) / 7, 0.25, 1);
    const o = this._opts();
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const wp = w.pos;
      const cls = SURFACE_CLASS[w.surface | 0];
      o.count = 2 + ((4 * k) | 0);
      o.vx = v.vel.x * 0.25;
      o.vz = v.vel.z * 0.25;
      o.spread = 1.2 + 1.6 * k;
      o.up = 0.6;
      o.alpha = 0.34;
      o.color = cls === SOFT ? DUST_COLOR[w.surface] || 0xa58a66 : cls === HARD ? 0xb9b4aa : undefined;
      const kind = cls === WATER ? KINDS.splash : cls === SNOW ? KINDS.snow : KINDS.dust;
      if (cls === WATER) o.alpha = undefined;
      P.emit(kind, wp.x, wp.y + 0.15, wp.z, o, wp.y);
    }
    if (isPlayer) this.game.systems.cameras?.shake?.(0.12 + 0.3 * k);
  }

  _driftPop(v, level) {
    const P = this.particles;
    const color = T.driftColors[Math.min(level, 3)];
    for (let i = 2; i < 4; i++) {
      const wp = v.wheels[i].pos;
      const o = this._opts();
      o.count = 10 + level * 4;
      o.vx = v.vel.x * 0.5;
      o.vz = v.vel.z * 0.5;
      o.spread = 3.6;
      o.up = 3;
      o.color = color;
      o.colorEnd = color;
      P.emit(KINDS.spark, wp.x, wp.y + 0.1, wp.z, o, wp.y);
      const o2 = this._opts();
      o2.color = color;
      o2.size = 1.1 + 0.3 * level;
      o2.vx = v.vel.x;
      o2.vz = v.vel.z;
      P.emit(KINDS.glow, wp.x, wp.y + 0.25, wp.z, o2);
    }
  }

  /** Backfire pops on lift-off and continuous flames while boosting. */
  _exhaust(v, rig, isPlayer, dt, fwx, fwy, fwz, rtx, rty, rtz) {
    const P = this.particles;
    const spec = v.spec || NO_OPTS;
    const dims = spec.dims || NO_OPTS;
    const eng = spec.engine || NO_OPTS;
    const half = v.half || NO_OPTS;
    const back = (half.z || (dims.length || 4.4) / 2) - 0.02;
    const side = Math.min(0.5, (half.x || 0.9) * 0.52);
    const ey = Math.max(0.24, (dims.clearance || 0.15) + 0.12);
    const pos = v.pos;
    // up = back x right (forward = -Z, right = +X)
    const upx = fwz * rty - fwy * rtz;
    const upy = fwx * rtz - fwz * rtx;
    const upz = fwy * rtx - fwx * rty;
    const throttle = v.throttle || 0;
    const boosting = !!v.boosting;
    let pop = false;
    rig.backfireCool -= dt;
    if (!boosting && isPlayer && rig.backfireCool <= 0 && rig.prevThrottle > 0.6 && throttle < 0.15 && eng.layout !== 'ev' &&
        (SPORTY[spec.class] || eng.turbo || (eng.powerKw || 0) > 190) && (v.rpm || 0) > T.backfireRpm * (eng.redline || 6500)) {
      pop = true;
      rig.backfireCool = T.backfireCool[0] + (T.backfireCool[1] - T.backfireCool[0]) * this._rnd();
    }
    rig.prevThrottle += (throttle - rig.prevThrottle) * Math.min(1, dt * 12);
    if (!pop && !boosting) return;
    for (let e = 0; e < 2; e++) {
      const s = e === 0 ? -side : side;
      const ex = pos.x - fwx * back + rtx * s + upx * ey;
      const eyw = pos.y - fwy * back + rty * s + upy * ey;
      const ez = pos.z - fwz * back + rtz * s + upz * ey;
      const o = this._opts();
      if (boosting) {
        rig.acc[8 + e] += T.boostFlameRate * (isPlayer ? 1 : 0.5) * dt;
        const n = rig.acc[8 + e] | 0;
        if (n <= 0) continue;
        rig.acc[8 + e] -= n;
        o.count = n;
        o.vx = v.vel.x - fwx * 7;
        o.vy = v.vel.y - fwy * 7;
        o.vz = v.vel.z - fwz * 7;
        o.spread = 0.5;
        o.color = rig.boostColor;
        o.colorEnd = 0x2c5cff;
        o.size = 0.42;
        o.life = 0.16;
        P.emit(KINDS.flame, ex, eyw, ez, o);
      } else {
        o.count = 5;
        o.vx = v.vel.x - fwx * 5;
        o.vy = v.vel.y;
        o.vz = v.vel.z - fwz * 5;
        o.spread = 0.7;
        o.delay = 0.09;
        o.size = 0.46;
        o.life = 0.17;
        P.emit(KINDS.flame, ex, eyw, ez, o);
        const o2 = this._opts();
        o2.vx = v.vel.x;
        o2.vz = v.vel.z;
        o2.size = 1.25;
        o2.color = 0xffa040;
        P.emit(KINDS.glow, ex, eyw, ez, o2);
        const o3 = this._opts();
        o3.count = 3;
        o3.vx = v.vel.x - fwx * 4;
        o3.vz = v.vel.z - fwz * 4;
        o3.spread = 1.6;
        o3.up = 0.6;
        P.emit(KINDS.spark, ex, eyw, ez, o3, pos.y);
      }
    }
  }

  /** Remote player (net.players value): {pos, quat, vel, vehicle?}. */
  _sampleRemote(p) {
    if (!p) return;
    const v = p.vehicle || p.car?.vehicle;
    if (v && v.wheels && v.wheels[0] && v.wheels[0].pos && v.wheels[0].contact !== undefined && v.contacts !== undefined && !v.kinematic) {
      this._sampleVehicle(v, false, this._sdt);
    } else if (p.pos && p.vel) this._sampleKinematic(p, p, this._sdt);
  }

  /**
   * Cars without wheel data (remote players, scripted cars): smoke and skid marks at the rear
   * axle from the angle between heading and velocity, and from the yaw rate.
   */
  _sampleKinematic(key, c, dt) {
    const pos = c.pos;
    const vel = c.vel;
    if (!pos || !vel) return;
    const dxc = pos.x - this._camX;
    const dzc = pos.z - this._camZ;
    if (dxc * dxc + dzc * dzc > T.cullDist * T.cullDist) return;
    const rig = this._rig(key);
    let fwx;
    let fwz;
    const q = c.quat;
    if (q) {
      fwx = -2 * (q.x * q.z + q.w * q.y);
      fwz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    } else {
      const yaw = c.yaw || 0;
      fwx = Math.sin(yaw);
      fwz = -Math.cos(yaw);
    }
    const fl = Math.hypot(fwx, fwz) || 1;
    fwx /= fl;
    fwz /= fl;
    const speed = Math.hypot(vel.x, vel.z);
    const yaw = Math.atan2(fwx, -fwz);
    let yawRate = 0;
    if (rig.hasYaw && dt > 0) {
      let d = yaw - rig.prevYaw;
      if (d > Math.PI) d -= 2 * Math.PI;
      else if (d < -Math.PI) d += 2 * Math.PI;
      yawRate = d / dt;
    }
    rig.prevYaw = yaw;
    rig.hasYaw = true;
    let slide = 0;
    if (speed > 7) {
      const lat = Math.abs(vel.x * -fwz + vel.z * fwx) / speed; // |sin| of the body slip angle
      slide = Math.max(smooth01((lat - 0.16) / 0.3), smooth01((Math.abs(yawRate) * speed - 9) / 8) * 0.6);
    }
    const g = slide > 0.02 ? this._ground(pos.x, pos.z, pos.y) : null;
    const hard = g ? SURFACE_CLASS[g.surface | 0] === HARD : false;
    const half = c.half || NO_OPTS;
    const back = (half.z || 2.2) * 0.6;
    const side = (half.x || 0.9) * 0.82;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -side : side;
      const wx = pos.x - fwx * back - fwz * s;
      const wz = pos.z - fwz * back + fwx * s;
      if (slide > 0.02 && g) {
        rig.acc[i] += T.smokeRateOther * slide * dt;
        const n = rig.acc[i] | 0;
        if (n > 0) {
          rig.acc[i] -= n;
          const o = this._opts();
          o.count = n;
          o.vx = vel.x * 0.22;
          o.vz = vel.z * 0.22;
          if (!hard) o.color = DUST_COLOR[g.surface] || 0xa58a66;
          this.particles.emit(hard ? KINDS.smoke : KINDS.dust, wx, g.y + 0.12, wz, o, g.y);
        }
        if (hard) {
          this.skidMarks.add(rig.skidKeys[i], wx, g.y, wz, 0.21, slide * T.skidAlpha, 0);
          rig.skidOn[i] = true;
          continue;
        }
      }
      if (rig.skidOn[i]) {
        this.skidMarks.add(rig.skidKeys[i], 0, 0, 0, 0, 0, 0);
        rig.skidOn[i] = false;
      }
    }
  }

  // ------------------------------------------------------------------------------ events
  _playerVehicle() {
    return this.game.player && this.game.player.vehicle;
  }

  _onCollision(e) {
    const P = this.particles;
    if (!P || !this.enabled || e.x === undefined) return;
    const now = P.time;
    if (now - this._hitAt < T.hitMinGap && now >= this._hitAt) return;
    this._hitAt = now;
    const v = this._playerVehicle();
    const speed = e.speed !== undefined ? Math.abs(e.speed) : Math.abs(e.impulse || 0) / ((v && v.mass) || 1400);
    if (speed < 0.6) return;
    const k = clamp(speed / T.hitFullSpeed, 0, 1);
    const vx = v ? v.vel.x * 0.45 : 0;
    const vz = v ? v.vel.z * 0.45 : 0;
    const g = this._ground(e.x, e.z, e.y);
    const floor = g.y;
    const y = Math.max(e.y, floor + 0.25);
    const o = this._opts();
    if (e.other !== 'prop') {
      o.count = 5 + ((34 * k) | 0);
      o.vx = vx;
      o.vz = vz;
      o.spread = 2.5 + 4.5 * k;
      o.up = 1.5 + 2.5 * k;
      o.radius = 0.35;
      P.emit(KINDS.spark, e.x, y, e.z, o, floor);
      const o2 = this._opts();
      o2.size = 1.2 + 1.6 * k;
      P.emit(KINDS.glow, e.x, y, e.z, o2);
    }
    if (k > 0.22) {
      const o3 = this._opts();
      o3.count = 2 + ((7 * k) | 0);
      o3.vx = vx;
      o3.vz = vz;
      o3.spread = 2 + 3 * k;
      o3.radius = 0.3;
      if (e.other === 'prop') o3.color = 0x8a7a5c;
      P.emit(KINDS.debris, e.x, y, e.z, o3, floor);
    }
    if (k > 0.5 && e.other !== 'prop' && e.other !== 'barrier') {
      // glass sparkle on heavy hits
      const o4 = this._opts();
      o4.count = 6 + ((10 * k) | 0);
      o4.vx = vx;
      o4.vz = vz;
      o4.radius = 0.5;
      P.emit(KINDS.glint, e.x, y + 0.3, e.z, o4, floor);
    }
    if (e.other === 'prop' || k > 0.6) {
      const o5 = this._opts();
      o5.count = e.other === 'prop' ? 7 : 4;
      o5.vx = vx * 0.5;
      o5.vz = vz * 0.5;
      o5.spread = 1.6;
      o5.color = e.other === 'prop' ? 0xa89a80 : 0x9a9a98;
      o5.alpha = 0.36;
      P.emit(KINDS.dust, e.x, y, e.z, o5, floor);
    }
    // (camera shake for impacts is done by the player system, which knows the hit first)
    if (k > 0.7) this.flash(0xffffff, 0.12 * k, 0.16);
  }

  _onDrift(e) {
    // Vehicles expose driftLevel and are polled; the event only matters for cars that do not.
    const v = this._playerVehicle();
    if (!v || v.driftLevel !== undefined) return;
    if (e.state === 'level' && v.wheels && v.wheels[2] && v.wheels[2].pos) this._driftPop(v, e.level | 0);
  }

  _onBoost(e) {
    if (!(e.duration > 0)) return;
    const v = this._playerVehicle();
    const P = this.particles;
    const level = e.level | 0;
    this._boostUntil = this.game.time.now + e.duration;
    this._boostLevel = e.kind === 'drift' ? clamp(level / 3, 0.4, 1) : e.kind === 'nitro' ? 0.8 : e.kind === 'draft' ? 0.55 : 1;
    if (!v || !P || !this.enabled) return;
    const rig = this._rig(v);
    rig.boostColor = this._boostColor(e.kind, level);
    if (e.kind === 'draft') {
      // slipstream: a tug, not a kick (speed lines and the exhaust flames are enough)
      this.screen.pulse(0, 0.35);
      return;
    }
    // burst behind the car
    const fwx = v.fwdX !== undefined ? v.fwdX : Math.sin(v.yaw || 0);
    const fwz = v.fwdZ !== undefined ? v.fwdZ : -Math.cos(v.yaw || 0);
    const back = (v.half && v.half.z) || 2.2;
    const x = v.pos.x - fwx * back;
    const z = v.pos.z - fwz * back;
    const y = v.pos.y + 0.35;
    const o = this._opts();
    o.count = 14;
    o.vx = v.vel.x - fwx * 4;
    o.vz = v.vel.z - fwz * 4;
    o.spread = 2.2;
    o.color = rig.boostColor;
    o.size = 0.55;
    o.life = 0.24;
    P.emit(KINDS.flame, x, y, z, o);
    const o2 = this._opts();
    o2.size = 2.6;
    o2.color = rig.boostColor;
    o2.vx = v.vel.x;
    o2.vz = v.vel.z;
    P.emit(KINDS.glow, x, y, z, o2);
    this.shockwave(x, v.pos.y, z, 2.6, rig.boostColor, 0.32);
    this.screen.pulse(0, 0.5);
    this.game.systems.cameras?.shake?.(0.1 + 0.05 * level);
  }

  _boostColor(kind, level) {
    return kind === 'drift' ? T.driftColors[clamp(level, 1, 3)] : kind === 'pad' ? 0x7dffb0 : kind === 'start' ? 0xffe38a : 0x8fd0ff;
  }

  _onNearMiss(e) {
    const P = this.particles;
    if (!P || !this.enabled) return;
    let side = e.side;
    if (typeof side === 'string') side = side === 'left' ? -1 : side === 'right' ? 1 : 0;
    side = side > 0 ? 1 : side < 0 ? -1 : 0;
    const combo = Math.min(5, e.combo | 0);
    this.screen.pulse(side, 0.85 + 0.06 * combo);
    this.flash(0xffffff, 0.05 + 0.012 * combo, 0.13);
    const v = this._playerVehicle();
    if (e.x === undefined || !v) return;
    // streaks hanging in the gap between the two cars, rushing backwards past the camera
    const o = this._opts();
    o.count = 8 + combo;
    o.vx = -v.vel.x * 0.35;
    o.vz = -v.vel.z * 0.35;
    o.spread = 1.2;
    o.radius = 0.7;
    const mx = (e.x + v.pos.x) * 0.5;
    const mz = (e.z + v.pos.z) * 0.5;
    P.emit(KINDS.streak, mx, (e.y === undefined ? v.pos.y : e.y) + 0.9, mz, o);
  }

  _onRaceFinish(e) {
    const P = this.particles;
    const v = this._playerVehicle();
    if (!P || !this.enabled) return;
    const cam = this.game.camera.position;
    const x = v ? v.pos.x : cam.x;
    const y = v ? v.pos.y : cam.y - 2;
    const z = v ? v.pos.z : cam.z;
    const vx = v ? v.vel.x * 0.8 : 0;
    const vz = v ? v.vel.z * 0.8 : 0;
    const win = e.pos === 1 || e.pos === undefined;
    const floor = this._ground(x, z, y).y;
    // pop around the car ...
    const o = this._opts();
    o.count = win ? 90 : 50;
    o.vx = vx;
    o.vz = vz;
    o.spread = 5.5;
    o.up = 6;
    o.radius = 2.5;
    P.emit(KINDS.confetti, x, y + 1.6, z, o, floor);
    const o2 = this._opts();
    o2.count = win ? 30 : 14;
    o2.vx = vx;
    o2.vz = vz;
    o2.radius = 2.2;
    o2.delay = 0.5;
    o2.spread = 6;
    P.emit(KINDS.star, x, y + 1.5, z, o2);
    // ... then a shower the car keeps driving into (the finish line is long gone at racing speed)
    this._party = T.partySeconds;
    this._partyRate = T.partyRate[win ? 1 : 0];
    this.flash(0xffffff, win ? 0.42 : 0.25, 0.45);
  }

  _partyTick(dt) {
    this._party -= dt;
    const P = this.particles;
    const v = this._playerVehicle();
    const cam = this.game.camera.position;
    const lead = v ? T.partyLead : 0;
    const x = (v ? v.pos.x + v.vel.x * lead : cam.x);
    const z = (v ? v.pos.z + v.vel.z * lead : cam.z);
    const y = v ? v.pos.y : cam.y - 2;
    this._partyAcc += this._partyRate * dt * clamp(this._party / 0.8, 0, 1);
    const n = this._partyAcc | 0;
    if (n <= 0) return;
    this._partyAcc -= n;
    const o = this._opts();
    o.count = n;
    o.radius = 5;
    o.spread = 1.6;
    o.up = 0.5;
    P.emit(KINDS.confetti, x, y + 3.4, z, o, this._ground(x, z, y).y);
  }

  _onItemHit(e) {
    const P = this.particles;
    if (!P || !this.enabled) return;
    const pv = this._playerVehicle();
    // the victim may be a racer object, a vehicle, or an id
    let t = e.victim;
    if (t && typeof t !== 'object') {
      const racers = this.game.systems.race && this.game.systems.race.racers;
      let found = null;
      if (racers) for (let i = 0; i < racers.length; i++) if (racers[i] && (racers[i].id === t || racers[i].name === t)) found = racers[i];
      t = found;
    }
    const tv = t ? t.vehicle || t : null;
    const pos = tv && tv.pos ? tv.pos : e.x !== undefined ? e : pv ? pv.pos : null;
    if (!pos) return;
    if (e.blocked) {
      // a shield ate it: cool twinkle, no pain
      const ob = this._opts();
      ob.count = 10;
      ob.radius = 0.9;
      ob.color = 0xbfe9ff;
      P.emit(KINDS.glint, pos.x, pos.y + 0.9, pos.z, ob, pos.y);
      this.shockwave(pos.x, pos.y, pos.z, 2.6, 0x8fd0ff, 0.35);
      return;
    }
    const o = this._opts();
    o.count = 9;
    o.spread = 2.4;
    o.radius = 0.8;
    P.emit(KINDS.smoke, pos.x, pos.y + 0.7, pos.z, o, pos.y);
    const o2 = this._opts();
    o2.count = 10;
    o2.radius = 0.6;
    P.emit(KINDS.star, pos.x, pos.y + 1.1, pos.z, o2);
    this.shockwave(pos.x, pos.y, pos.z, 3.2, 0xffe27a, 0.4);
    if (pv && (tv === pv || (t && t.isPlayer))) {
      this.flash(0xff5038, 0.2, 0.3);
      this.game.systems.cameras?.shake?.(0.5);
    }
  }

  _spawnShimmer() {
    const v = this._playerVehicle();
    const P = this.particles;
    if (!v || !P) return;
    const p = v.pos;
    const o = this._opts();
    o.count = 22;
    o.radius = 1.7;
    o.spread = 0.5;
    o.up = 1.6;
    o.gravity = -2.2;
    o.drag = 1.4;
    o.life = 0.75;
    o.delay = 0.25;
    o.color = 0xbfe9ff;
    P.emit(KINDS.glint, p.x, p.y + 0.6, p.z, o);
    this.shockwave(p.x, p.y, p.z, 3.4, 0x9fdcff, 0.5);
  }

  // ------------------------------------------------------------------------------ screen
  _autoSpeedLines(dt) {
    const game = this.game;
    const v = this._playerVehicle();
    let s = game.time.now < this._lineUntil ? this._lineReq : 0;
    const driving = v && !v.frozen && game.mode !== 'photo' && game.mode !== 'garage' && game.mode !== 'menu' && !(game.flycam && game.flycam.active);
    const sfx = game.settings.get('speedFx');
    if (driving && sfx !== 'off') {
      const kmh = Math.abs(v.speed || 0) * 3.6;
      s = Math.max(s, smooth01((kmh - T.lineKmh[0]) / (T.lineKmh[1] - T.lineKmh[0])) * T.lineRoamMax);
      const boosting = v.boosting || game.time.now < this._boostUntil;
      if (boosting) s = Math.max(s, T.lineBoost * (this._boostLevel || 0.8) * smooth01(kmh / 60));
      if (!game.paused && v.speed > 0) this._windStreaks(v, kmh, boosting, dt);
    }
    this.screen.setSpeedLines(game.paused ? 0 : s);
  }

  /** Thin streaks hanging in the air ahead, off the view axis, that the camera rushes through. */
  _windStreaks(v, kmh, boosting, dt) {
    const k = smooth01((kmh - T.windKmh[0]) / (T.windKmh[1] - T.windKmh[0]));
    if (k <= 0 && !boosting) return;
    this._windAcc = (this._windAcc || 0) + (T.windRate * k + (boosting ? T.windBoost * smooth01(kmh / 80) : 0)) * dt;
    let n = Math.min(6, this._windAcc | 0);
    if (n <= 0) return;
    this._windAcc -= this._windAcc | 0;
    const e = this.game.camera.matrixWorld.elements;
    const rx = e[0], ry = e[1], rz = e[2];
    const ux = e[4], uy = e[5], uz = e[6];
    const fx = -e[8], fy = -e[9], fz = -e[10];
    const vel = v.vel;
    const sp = Math.hypot(vel.x, vel.y, vel.z) || 1;
    while (n-- > 0) {
      const a = this._rnd() * 6.2832;
      const r = T.windRing[0] + (T.windRing[1] - T.windRing[0]) * this._rnd();
      const d = T.windAhead[0] + (T.windAhead[1] - T.windAhead[0]) * this._rnd();
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r * 0.6; // flatter ring: more at the sides than above / below
      const ol = Math.hypot(ca, sa) || 1;
      const ox = (rx * ca + ux * sa) / ol, oy = (ry * ca + uy * sa) / ol, oz = (rz * ca + uz * sa) / ol;
      const x = this._camX + fx * d + rx * ca + ux * sa;
      let y = this._camY + fy * d + ry * ca + uy * sa;
      const z = this._camZ + fz * d + rz * ca + uz * sa;
      const gy = this._ground(x, z, y).y;
      if (y < gy + 0.25) y = gy + 0.25 + this._rnd() * 0.4; // near-road streaks skim the tarmac
      const o = this._opts();
      // drift back a little and outwards from the view axis: the particle shader stretches along the
      // view-plane velocity, so the outward part makes every streak point away from the vanishing point
      o.vx = -vel.x * 0.15 + ox * 5;
      o.vy = -vel.y * 0.15 + oy * 5;
      o.vz = -vel.z * 0.15 + oz * 5;
      o.spread = 0;
      o.size = 0.035 + 0.025 * this._rnd();
      o.life = 0.3 + 0.15 * this._rnd();
      o.alpha = 0.22 + 0.25 * (boosting ? 1 : k);
      o.stretch = 1.6 / Math.hypot(sp * 0.15, 5); // about 1.6 m long at any speed
      o.color = boosting ? 0xd8f0ff : 0xf2f6fa;
      this.particles.emit(KINDS.streak, x, y, z, o);
    }
  }

  // ------------------------------------------------------------------------------ ambient
  _ambient(dt) {
    const game = this.game;
    const world = game.world;
    const cx = this._camX;
    const cz = this._camZ;
    const groundY = world ? world.heightAt(cx, cz) : 0;
    if (this._camY - groundY > T.ambientMaxAlt || game.mode === 'garage') return;
    const P = this.particles;
    const sky = game.systems.sky;

    // rain: ripples and tiny crowns on the ground around the camera
    const raining = this.ambient.rain && sky && sky.weather === 'rain' ? 1 : 0;
    this._rain += (raining - this._rain) * Math.min(1, dt * 0.5);
    if (this._rain > 0.03) {
      this._rainAcc += T.rainRate * this._rain * dt;
      let n = Math.min(12, this._rainAcc | 0);
      this._rainAcc -= this._rainAcc | 0;
      const cam = game.camera;
      // bias the disc towards where the camera looks
      const e = cam.matrixWorld.elements;
      const fx = -e[8];
      const fz = -e[10];
      while (n-- > 0) {
        const a = this._rnd() * 6.2832;
        const r = T.rainRadius * Math.sqrt(this._rnd());
        const x = cx + fx * T.rainRadius * 0.55 + Math.cos(a) * r;
        const z = cz + fz * T.rainRadius * 0.55 + Math.sin(a) * r;
        const g = this._ground(x, z, this._camY);
        if (g.y > this._camY + 1) continue;
        const o = this._opts();
        o.nx = g.nx;
        o.ny = g.ny;
        o.nz = g.nz;
        P.emit(KINDS.ripple, x, g.y + 0.05, z, o, g.y);
        if (n & 1) {
          const o2 = this._opts();
          o2.size = 0.14;
          o2.spread = 0.5;
          o2.up = 1.3;
          o2.life = 0.28;
          P.emit(KINDS.splash, x, g.y + 0.05, z, o2, g.y);
        }
      }
    }

    // leaves / cherry petals drifting through tree-lined areas
    if (this.ambient.leaves && world) {
      const lc = world.landclassAt(cx, cz);
      let rate = lc === LC.FOREST ? T.leafRate.forest : lc === LC.GRASS || lc === LC.PITCH || lc === LC.SHRUB ? T.leafRate.park : lc === LC.RESIDENTIAL ? T.leafRate.residential : 0;
      if (rate > 0 && this._rain < 0.5) {
        const petals = lc !== LC.FOREST && cellHash(Math.floor(cx / 256), Math.floor(cz / 256), 17) < T.petalChance;
        if (petals) rate *= 2.4;
        this._leafAcc += rate * dt;
        if (this._leafAcc >= 1) {
          this._leafAcc -= 1;
          const e = game.camera.matrixWorld.elements;
          const x = cx - e[8] * 12 + (this._rnd() * 2 - 1) * 14;
          const z = cz - e[10] * 12 + (this._rnd() * 2 - 1) * 14;
          const gy = world.heightAt(x, z);
          const o = this._opts();
          o.vx = P.wind.x * 0.6;
          o.vz = P.wind.z * 0.6;
          if (petals) {
            o.color = PETALS[(this._rnd() * PETALS.length) | 0];
            o.size = 0.15;
          }
          P.emit(KINDS.leaf, x, Math.max(gy, groundY) + 3 + this._rnd() * 4, z, o, gy);
        }
      }
    }

    // street steam downtown at night: a few manholes / vents near the camera
    const night = sharedUniforms.uNight.value;
    if (this.ambient.steam && night > T.steamNight && world) {
      const C = T.steamCell;
      const icx = Math.floor(cx / C);
      const icz = Math.floor(cz / C);
      if (icx !== this._ventCell[0] || icz !== this._ventCell[1]) {
        this._ventCell[0] = icx;
        this._ventCell[1] = icz;
        this._ventScan = 0;
      }
      if (this._ventScan < 9) {
        // one cell per frame: no hitch when the camera crosses a cell border
        const i = this._ventScan++;
        const ix = icx + (i % 3) - 1;
        const iz = icz + ((i / 3) | 0) - 1;
        this._ventOn[i] = 0;
        if (cellHash(ix, iz, 5) < T.steamChance) {
          const x = (ix + 0.2 + 0.6 * cellHash(ix, iz, 6)) * C;
          const z = (iz + 0.2 + 0.6 * cellHash(ix, iz, 7)) * C;
          const lc = world.landclassAt(x, z);
          if (lc === LC.URBAN || lc === LC.INDUSTRIAL) {
            const r = world.nearestRoad ? world.nearestRoad(x, z, 28) : null;
            if (r) {
              this._ventX[i] = r.x;
              this._ventY[i] = r.y;
              this._ventZ[i] = r.z;
              this._ventOn[i] = 1;
            }
          }
        }
      }
      const k = smooth01((night - T.steamNight) / 0.3);
      for (let i = 0; i < 9; i++) {
        if (!this._ventOn[i]) continue;
        this._ventAcc[i] += T.steamRate * k * dt;
        if (this._ventAcc[i] < 1) continue;
        this._ventAcc[i] -= 1;
        P.emit(KINDS.steam, this._ventX[i], this._ventY[i] + 0.15, this._ventZ[i], null, this._ventY[i]);
      }
    }
  }
}

export function create(game) {
  return new Fx(game);
}
