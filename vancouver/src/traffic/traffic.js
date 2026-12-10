// Road traffic (system 'traffic', ARCHITECTURE 3.5). Contract: docs/contracts/traffic.md.
//
//   traffic.vehicles            TrafficCar[] (also registered in game.world.dynamic)
//   traffic.setDensity(0..1 | null)   traffic.clear()   traffic.suppress(x, z, radius, seconds)
//   traffic.serialize() -> ArrayBuffer   traffic.applyRemote(buffer, ownerId)
//   traffic.setAuthority(fn(x, z) -> bool | null)
//   events: 'trafficHorn' {x, y, z, id, kind}, 'trafficCrash' {x, y, z, id, by}
//
// The simulation itself is in driver.js (pure), population in spawn.js (pure), drawing in render.js.
// This file wires them to the game: roads, car specs, camera, settings, events, networking hooks.
import * as THREE from 'three';
import { TrafficSim } from './driver.js';
import { Spawner } from './spawn.js';
import { TrafficRenderer } from './render.js';
import { makeRoadGraph, makeTestNetwork, STANDIN_TRAFFIC } from './standins.js';
import { signalClock } from '../world/signals.js';
import { sharedUniforms } from '../render/shaderlib.js';

const MAX_SUBSTEP = 1 / 30;
const OCC_MIN = 60; // m: no occlusion test for closer points (the spawner never goes that close)
const OCC_SIDE = 3; // m: side sight lines to the car's flanks
const OCC_TOP = 1.6; // m above the road point: roof height of a car
const OCC_STEP = 48; // m of sight line per collision-grid query
const OCC_MAX_SEGS = 400; // walls looked at per query at most
const OCC_MARGIN = 1; // m: the sight line must pass at least this far below the wall top
const FOREIGN_RANGE2 = 320 * 320;
const FOREIGN_MAX = 24;
/** Spawner density (0..1, 0.5 = the cars-per-lane-km table in spawn.js) for each traffic level. */
export const TRAFFIC_LEVEL_DENSITY = { light: 0.2, realistic: 0.5, heavy: 0.85, swimmable: 0.4 };
export const TRAFFIC_LEVELS = ['light', 'realistic', 'heavy', 'swimmable'];
const NIGHT_THINNING = 0.45; // share of the traffic that stays home at night
const WARM_TIME = 1.5; // s after boot / teleport in which cars may appear in view
const REMOTE_TIMEOUT = 1.5; // s without an update before a remote ghost is dropped
const SERIAL_VERSION = 1;
const SERIAL_HEADER = 12;
const SERIAL_RECORD = 16;
const SERIAL_RANGE2 = 450 * 450;
const SERIAL_MAX = 96;
const TAU = Math.PI * 2;
const RACE_MARGIN = 25; // m beyond the race corridor edge kept free of traffic
const NET_TYPE = 'traffic'; // net.send message type of the snapshots
const NET_HZ = 4; // snapshots per second (ghosts are dead-reckoned in between)
const DEDUPE_DIST = 4; // m: a local car this close to another peer's ghost is the same car twice
const NET_MAX_B64 = 4 * Math.ceil((SERIAL_HEADER + SERIAL_RECORD * 255) / 3) + 4;

export function create(game) {
  return new Traffic(game);
}

class Traffic {
  constructor(game) {
    this.game = game;
    this.enabled = game.params?.get('traffic') !== '0';
    this.sim = new TrafficSim({
      roads: makeRoadGraph([]),
      vec3: () => new THREE.Vector3(),
      clock: () => signalClock(game),
      world: game.world,
      seed: 0x7a11c,
    });
    /** Active cars: {pos, yaw, pitch, vel, speed, half, mass, kind:'traffic', spec, state, edge, onHit, ...} */
    this.vehicles = this.sim.vehicles;
    this.specs = STANDIN_TRAFFIC;
    this.spawner = new Spawner(this.sim, this.specs);
    this.renderer = null;
    this.roads = null;
    this.synthetic = false;
    this._density = null; // override of the setting
    this._authority = null;
    this._warmT = WARM_TIME;
    this._frustum = new THREE.Frustum();
    this._occOut = []; // wall segments reused by _occluded()
    this._pm = new THREE.Matrix4();
    this._racing = false;
    this._netOff = null; // unsubscribe of the net handler while in a room
    this._netAuth = null; // "closest player" rule while in a room
    this._netT = 0;
    this.netSent = 0;
    // swimmable controller: a car breaking the guarantee is removed only where the player cannot see it
    this.sim.isVisible = (x, y, z, r) => this._visible(x, y, z, r) && !(this._occluded && this._occluded(x, y, z));
    this._ctx = {
      x: 0, z: 0, vx: 0, vz: 0, density: 0.5, warm: true,
      visible: (x, y, z, r) => this._visible(x, y, z, r),
      occluded: (x, y, z) => this._occluded(x, y, z),
      authority: (x, z) => (this._authority ? !!this._authority(x, z) : true) && (!this._netAuth || this._netAuth(x, z)) && !this._inRace(x, z),
    };
    this._horn = { x: 0, y: 0, z: 0, id: 0, kind: 'blocked' };
    this._crash = { x: 0, y: 0, z: 0, id: 0, by: 'other' };
    this._buf = new ArrayBuffer(SERIAL_HEADER + SERIAL_RECORD * SERIAL_MAX);
    this._view = new DataView(this._buf);
    this._off = [];
    this._ms = 0;
    this._msSum = 0;
    this._msN = 0;
    this._msAvg = 0;
    this._msMax = 0;
    this._msPeak = 0;
    this._stats = {};
    this.sim.onHorn = (car, kind) => {
      const p = this._horn;
      p.x = car.pos.x;
      p.y = car.pos.y + 1;
      p.z = car.pos.z;
      p.id = car.id;
      p.kind = kind;
      game.events.emit('trafficHorn', p);
    };
    this.sim.onCrash = (car, by) => {
      const p = this._crash;
      p.x = car.pos.x;
      p.y = car.pos.y + 0.8;
      p.z = car.pos.z;
      p.id = car.id;
      p.by = by && by === game.player?.vehicle ? 'player' : by?.kind || 'other';
      game.events.emit('trafficCrash', p);
    };
  }

  async init(game) {
    const params = game.params;
    // ---- road graph: the real one, or the stand-in loop for work without road data
    const real = game.world?.roads ?? game.systems.roads ?? null;
    const wantSynthetic = params?.get('trafficRoads') === 'synthetic';
    if (real && typeof real.sample === 'function' && real.edges && !wantSynthetic) this.roads = real;
    else {
      const f = game.focus;
      const y = game.world?.heightAt ? game.world.heightAt(f.x, f.z) : f.y;
      this.roads = makeRoadGraph(makeTestNetwork(f.x, f.z, y));
      this.synthetic = true;
    }
    this.sim.setRoads(this.roads);

    // ---- car specs and models: the real roster when it exists, box cars until then
    let buildLod1 = null;
    try {
      const m = await import('../vehicle/cars/index.js');
      if (Array.isArray(m.TRAFFIC) && m.TRAFFIC.length && m.TRAFFIC[0].dims) this.specs = m.TRAFFIC;
    } catch {
      /* stand-in specs */
    }
    if (params?.get('trafficModels') !== 'box') {
      try {
        const f = await import('../vehicle/carFactory.js');
        if (typeof f.buildCarLod1Geometry === 'function') buildLod1 = f.buildCarLod1Geometry;
      } catch {
        /* box cars */
      }
    }
    this.spawner.setSpecs(this.specs);
    if (game.scene) this.renderer = new TrafficRenderer(game, this.specs, buildLod1);

    if (game.world?.dynamic && !game.world.dynamic.includes(this.vehicles)) game.world.dynamic.push(this.vehicles);

    const q = params?.get('traffic');
    if (q != null && q !== '' && Number.isFinite(Number(q))) this._density = Math.max(0, Math.min(1, Number(q)));
    else if (q != null && TRAFFIC_LEVEL_DENSITY[q] != null) this._level = q;

    const ev = game.events;
    const on = (name, fn) => this._off.push(ev.on(name, fn));
    on('blockLoaded', (p) => {
      if (!p || p.layer === 'roads' || p.layer == null) this.sim.invalidate();
    });
    on('blockUnloaded', (p) => {
      if (!p || p.layer === 'roads' || p.layer == null) this.sim.invalidate();
    });
    on('teleport', () => {
      this._warmT = WARM_TIME;
      this.spawner.scanT = 1e9;
    });
    // races: no traffic in the race corridor while a race runs (race.js suppresses the route area at the
    // start and around its racers); when the race is over, lift the long zones so free roam fills again
    on('raceState', (p) => {
      const racing = !!p && p.state !== 'idle';
      if (racing && !this._racing) this._removeInCorridor();
      if (!racing && this._racing) this.spawner.release(30);
      this._racing = racing;
    });
    on('netState', (p) => this._netState(p));
  }

  // ------------------------------------------------------------------ multiplayer (generic net.send / net.on)
  // In a room every peer simulates the traffic for the part of the world it is the closest player to
  // (ties: the lower peer id), sends a snapshot of its cars NET_HZ times per second as base64 of the
  // `serialize()` buffer, and shows the others' cars as ghosts through `applyRemote`. Near-miss scoring stays
  // local (score.js scans ghosts like local cars). Offline nothing of this runs.

  _netState(p) {
    const net = this.game.systems.net;
    const online = !!p && p.state === 'online' && !!net && typeof net.on === 'function';
    if (online && !this._netOff) {
      this._netOff = net.on(NET_TYPE, (data, from) => this._onNet(data, from));
      this._netAuth = (x, z) => this._closestPeer(x, z);
    } else if (!online && this._netOff) {
      try {
        this._netOff();
      } catch {
        /* net already gone */
      }
      this._netOff = null;
      this._netAuth = null;
    }
  }

  /** True when this peer is the player closest to (x, z) (ties: lower id). */
  _closestPeer(x, z) {
    const net = this.game.systems.net;
    const f = this.game.focus;
    const mine = (f.x - x) * (f.x - x) + (f.z - z) * (f.z - z);
    if (!net?.players) return true;
    for (const p of net.players.values()) {
      if (!p?.pos || !p.visible) continue;
      const d = (p.pos.x - x) * (p.pos.x - x) + (p.pos.z - z) * (p.pos.z - z);
      if (d < mine || (d === mine && String(p.id) < String(net.id))) return false;
    }
    return true;
  }

  _onNet(data, from) {
    if (!data || typeof data.b !== 'string' || data.b.length > NET_MAX_B64 || from == null) return;
    try {
      const bin = atob(data.b);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      this.applyRemote(u8.buffer, String(from));
    } catch (err) {
      console.warn('[traffic] bad snapshot from ' + from + ': ' + err.message);
    }
  }

  _netSend(dt) {
    if (!this._netOff) return;
    this._netT += dt;
    if (this._netT < 1 / NET_HZ) return;
    this._netT = 0;
    this._dedupe();
    const buf = new Uint8Array(this.serialize());
    if (buf[1] === 0) return;
    let s = '';
    for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
    this.game.systems.net.send(NET_TYPE, { b: btoa(s) }, { reliable: true });
    this.netSent++;
  }

  /**
   * A local car that another peer now owns (it is closer) and that overlaps one of that peer's ghosts is the
   * same car twice (both peers spawned there before they met): drop the local copy, the ghost stays.
   */
  _dedupe() {
    const cars = this.vehicles;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.remote || c.state !== 'drive' || this._closestPeer(c.pos.x, c.pos.z)) continue;
      for (let k = 0; k < cars.length; k++) {
        const g = cars[k];
        if (!g.remote) continue;
        const dx = g.pos.x - c.pos.x, dz = g.pos.z - c.pos.z;
        if (dx * dx + dz * dz < DEDUPE_DIST * DEDUPE_DIST) {
          this.sim.remove(c);
          break;
        }
      }
    }
  }

  /** Corridor query of the race system when it offers one: race.inCorridor(x, z, margin) -> bool. */
  _inRace(x, z) {
    if (!this._racing) return false;
    const race = this.game.systems.race;
    return typeof race?.inCorridor === 'function' ? !!race.inCorridor(x, z, RACE_MARGIN) : false;
  }

  _removeInCorridor() {
    const race = this.game.systems.race;
    if (typeof race?.inCorridor !== 'function') return;
    const cars = this.vehicles;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (!c.remote && race.inCorridor(c.pos.x, c.pos.z, RACE_MARGIN)) this.sim.remove(c);
    }
  }

  // ------------------------------------------------------------------ public API

  /** Session override of the `trafficDensity` setting (0..1); null follows the setting again. */
  setDensity(v) {
    this._density = v == null ? null : Math.max(0, Math.min(1, Number(v) || 0));
  }

  /** Traffic level ('light' | 'realistic' | 'heavy' | 'swimmable'): URL ?traffic=<level> wins, else the setting. */
  get level() {
    const l = this._level ?? this.game.settings?.get?.('trafficLevel');
    return TRAFFIC_LEVEL_DENSITY[l] != null ? l : 'swimmable';
  }

  get density() {
    const base = this._density ?? TRAFFIC_LEVEL_DENSITY[this.level];
    return Math.max(0, Math.min(1, base * (1 - NIGHT_THINNING * sharedUniforms.uNight.value)));
  }

  /** Remove every car at once (race start, teleport to a cutscene ...). They come back out of sight. */
  clear() {
    this.sim.clear();
  }

  /** Keep the disc free of traffic for `seconds` (cars inside are removed now, none spawn there). */
  suppress(x, z, radius, seconds) {
    this.spawner.suppress(x, z, radius, seconds);
  }

  /** Which part of the world this peer simulates: fn(x, z) -> bool. null = everything. */
  setAuthority(fn) {
    this._authority = typeof fn === 'function' ? fn : null;
  }

  /**
   * Snapshot of the locally simulated cars near the focus (see the contract for the layout):
   * header u8 version, u8 count, u16 0, f32 originX, f32 originZ; then 16 bytes per car.
   */
  serialize() {
    const v = this._view;
    const f = this.game.focus;
    const ox = Math.round(f.x);
    const oz = Math.round(f.z);
    const cars = this.vehicles;
    let n = 0;
    for (let i = 0; i < cars.length && n < SERIAL_MAX; i++) {
      const c = cars[i];
      if (c.remote || c.state === 'remote') continue;
      const dx = c.pos.x - ox;
      const dz = c.pos.z - oz;
      if (dx * dx + dz * dz > SERIAL_RANGE2) continue;
      const o = SERIAL_HEADER + n * SERIAL_RECORD;
      let yaw = c.yaw % TAU;
      if (yaw < 0) yaw += TAU;
      v.setUint16(o, c.id, true);
      v.setUint8(o + 2, c.type);
      v.setUint8(o + 3, c.color);
      v.setInt16(o + 4, Math.round(dx * 32), true);
      v.setInt16(o + 6, Math.round(dz * 32), true);
      v.setInt16(o + 8, Math.max(-32768, Math.min(32767, Math.round(c.pos.y * 16))), true);
      v.setUint16(o + 10, Math.round((yaw / TAU) * 65535), true);
      v.setUint8(o + 12, Math.max(0, Math.min(255, Math.round(Math.abs(c.speed) * 4))));
      v.setUint8(o + 13, (c.braking ? 1 : 0) | (c.indL ? 2 : 0) | (c.indR ? 4 : 0) | (c.hazard ? 8 : 0) | (c.state === 'crashed' ? 16 : 0) | (c.flash > 0 ? 32 : 0));
      v.setUint8(o + 14, c.lane & 255);
      v.setUint8(o + 15, 0);
      n++;
    }
    v.setUint8(0, SERIAL_VERSION);
    v.setUint8(1, n);
    v.setUint16(2, 0, true);
    v.setFloat32(4, ox, true);
    v.setFloat32(8, oz, true);
    return this._buf.slice(0, SERIAL_HEADER + n * SERIAL_RECORD);
  }

  /** Show / update the cars another peer simulates. Ghosts vanish 1.5 s after their last update. */
  applyRemote(buffer, ownerId) {
    if (!buffer || ownerId == null) return 0;
    const v = buffer instanceof DataView ? buffer : new DataView(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
    if (v.byteLength < SERIAL_HEADER || v.getUint8(0) !== SERIAL_VERSION) return 0;
    const n = Math.min(v.getUint8(1), Math.floor((v.byteLength - SERIAL_HEADER) / SERIAL_RECORD));
    const ox = v.getFloat32(4, true);
    const oz = v.getFloat32(8, true);
    const cars = this.vehicles;
    const sim = this.sim;
    for (let k = 0; k < n; k++) {
      const o = SERIAL_HEADER + k * SERIAL_RECORD;
      const id = v.getUint16(o, true);
      let c = null;
      for (let i = 0; i < cars.length; i++) {
        if (cars[i].owner === ownerId && cars[i].id === id) {
          c = cars[i];
          break;
        }
      }
      if (c && !c.remote) continue; // I wrecked that one: it is mine now
      const x = ox + v.getInt16(o + 4, true) / 32;
      const z = oz + v.getInt16(o + 6, true) / 32;
      const y = v.getInt16(o + 8, true) / 16;
      const yaw = (v.getUint16(o + 10, true) / 65535) * TAU;
      const speed = v.getUint8(o + 12) / 4;
      const flags = v.getUint8(o + 13);
      if (!c) {
        const type = Math.min(v.getUint8(o + 2), this.specs.length - 1);
        c = sim.add({ spec: this.specs[type], type, color: v.getUint8(o + 3) });
        if (!c) break;
        c.id = id;
        c.state = 'remote';
        c.remote = true;
        c.owner = ownerId;
        c.pos.set(x, y, z);
        c.yaw = yaw;
        c.pitch = 0;
      }
      c.rx = x;
      c.ry = y;
      c.rz = z;
      c.ryaw = yaw;
      c.rT = 0;
      c.speed = speed;
      c.lane = v.getUint8(o + 14);
      c.braking = (flags & 1) !== 0;
      c.indL = (flags & 2) !== 0;
      c.indR = (flags & 4) !== 0;
      c.hazard = (flags & 8) !== 0;
      c.flash = flags & 32 ? 0.2 : 0;
      c.vel.set(Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
    }
    return n;
  }

  // ------------------------------------------------------------------ frame

  /**
   * True when buildings hide a car at (x, y, z) from the camera: the sight lines to its centre and to
   * points OCC_SIDE m to each side all cross a building wall below its top (2D wall segments of the
   * buildings collision grid, about 380 m around the focus). Used by the spawner only.
   */
  _occluded(x, y, z) {
    const b = this.game.world.buildings;
    const cam = this.game.camera;
    if (!b || !b.queryObstacles || !cam) return false;
    const ox = cam.position.x, oy = cam.position.y, oz = cam.position.z;
    const dx = x - ox, dz = z - oz;
    const len = Math.hypot(dx, dz);
    if (len < OCC_MIN) return false;
    const sx = (-dz / len) * OCC_SIDE, sz = (dx / len) * OCC_SIDE;
    for (let k = -1; k <= 1; k++) {
      if (!this._rayBlocked(ox, oy, oz, x + sx * k, y + OCC_TOP, z + sz * k, b)) return false;
    }
    return true;
  }

  _rayBlocked(ox, oy, oz, tx, ty, tz, b) {
    const dx = tx - ox, dz = tz - oz;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / OCC_STEP));
    const out = this._occOut;
    for (let s = 0; s < steps; s++) {
      const ax = ox + (dx * s) / steps, az = oz + (dz * s) / steps;
      const bx = ox + (dx * (s + 1)) / steps, bz = oz + (dz * (s + 1)) / steps;
      const n = Math.min(OCC_MAX_SEGS, b.queryObstacles(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), out, 0));
      for (let i = 0; i < n; i++) {
        const w = out[i];
        const ex = w.x2 - w.x1, ez = w.z2 - w.z1;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const t = ((w.x1 - ox) * ez - (w.z1 - oz) * ex) / den; // along the sight line
        const u = ((w.x1 - ox) * dz - (w.z1 - oz) * dx) / den; // along the wall
        if (t <= 0 || t >= 1 || u < 0 || u > 1) continue;
        const yAt = oy + (ty - oy) * t;
        if (yAt > w.y0 - 0.5 && yAt < w.y1 - OCC_MARGIN) return true;
      }
    }
    return false;
  }

  _visible(x, y, z, r) {
    const pl = this._frustum.planes;
    for (let k = 0; k < 4; k++) {
      const p = pl[k];
      if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) return false;
    }
    return true;
  }

  _ghosts(dt) {
    const cars = this.vehicles;
    const k = Math.min(1, dt * 8);
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.state !== 'remote') continue;
      c.rT += dt;
      if (c.rT > REMOTE_TIMEOUT) {
        this.sim.remove(c);
        continue;
      }
      c.rx += c.vel.x * dt;
      c.rz += c.vel.z * dt;
      c.pos.x += c.vel.x * dt + (c.rx - c.pos.x - c.vel.x * dt) * k;
      c.pos.z += c.vel.z * dt + (c.rz - c.pos.z - c.vel.z * dt) * k;
      c.pos.y += (c.ry - c.pos.y) * k;
      let d = (c.ryaw - c.yaw) % TAU;
      if (d > Math.PI) d -= TAU;
      else if (d < -Math.PI) d += TAU;
      c.yaw += d * k;
    }
  }

  update() {
    const game = this.game;
    const dt = game.time.simDt;
    if (!(dt > 0) || !this.roads) return;
    const t0 = performance.now();
    const sim = this.sim;
    const focus = game.focus;

    // other moving things the drivers must see: the player, racers, remote players
    const foreign = sim.foreign;
    foreign.length = 0;
    const pv = game.player?.vehicle;
    if (pv && pv.pos && pv.half) foreign.push(pv);
    const lists = game.world?.dynamic;
    if (lists) {
      for (let a = 0; a < lists.length && foreign.length < FOREIGN_MAX; a++) {
        const list = lists[a];
        if (!list || list === this.vehicles) continue;
        for (let i = 0; i < list.length && foreign.length < FOREIGN_MAX; i++) {
          const o = list[i];
          if (!o || o === pv || !o.pos || !o.half) continue;
          const dx = o.pos.x - focus.x;
          const dz = o.pos.z - focus.z;
          if (dx * dx + dz * dz < FOREIGN_RANGE2) foreign.push(o);
        }
      }
    }

    // population
    const cam = game.camera;
    if (cam) {
      this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this._frustum.setFromProjectionMatrix(this._pm);
    }
    const ctx = this._ctx;
    ctx.x = focus.x;
    ctx.z = focus.z;
    ctx.level = this.level;
    ctx.vx = game.focusVel ? game.focusVel.x : 0;
    ctx.vz = game.focusVel ? game.focusVel.z : 0;
    ctx.density = this.enabled ? this.density : 0;
    ctx.warm = this._warmT > 0;
    this.spawner.update(dt, ctx);
    if (this._warmT > 0 && this.spawner.n > 0) this._warmT -= dt;

    // simulation
    sim.level = ctx.level;
    sim.focusX = focus.x;
    sim.focusZ = focus.z;
    sim.focusV = Math.hypot(ctx.vx, ctx.vz);
    let rem = dt;
    while (rem > 1e-5) {
      const h = rem > MAX_SUBSTEP ? MAX_SUBSTEP : rem;
      sim.step(h);
      rem -= h;
    }
    this._ghosts(dt);
    this._netSend(dt);

    if (this.renderer) this.renderer.update(this.vehicles, focus, game.time.sim);

    const ms = performance.now() - t0;
    this._ms += (ms - this._ms) * 0.05;
    this._msSum += ms;
    if (ms > this._msPeak) this._msPeak = ms;
    if (++this._msN >= 120) {
      this._msAvg = this._msSum / this._msN;
      this._msMax = this._msPeak;
      this._msSum = 0;
      this._msN = 0;
      this._msPeak = 0;
    }
  }

  stats() {
    const s = this._stats;
    const cars = this.vehicles;
    let remote = 0;
    let moving = 0;
    for (let i = 0; i < cars.length; i++) {
      if (cars[i].remote) remote++;
      if (cars[i].speed > 1) moving++;
    }
    s.cars = cars.length;
    s.remote = remote;
    s.moving = moving;
    s.crashed = this.sim.crashedCount;
    s.target = this.spawner.target;
    s.laneKm = Math.round(this.spawner.laneKm * 10) / 10;
    s.density = Math.round(this.density * 100) / 100;
    s.level = this.level;
    const dg = this.sim.diag;
    if (dg) {
      s.squeezeMin = Number.isFinite(dg.squeezeMin) ? Math.round(dg.squeezeMin * 100) / 100 : null;
      s.swimViol = dg.swimViol;
      s.swimMeasured = dg.swimMeasured || 0;
      s.swimHolds = dg.holds;
      s.lcVeto = dg.lcVeto;
      s.swimViolOther = dg.swimViolOther || 0; // outside the covered area (junction approaches, turns, dodges)
      s.squeezeMinOther = Number.isFinite(dg.squeezeMinOther) ? Math.round(dg.squeezeMinOther * 100) / 100 : null;
      s.swimCulls = dg.swimCulls || 0;
      s.swimLate = dg.swimLate || 0;
      s.slow = dg.slow || 0; // crawling-car samples (< 40 % of desired speed, > 80 m from edge ends)
      s.slowLog = dg.slowLog || [];
      s.violLog = dg.violLog || [];
    }
    s.ms = Math.round(this._ms * 1000) / 1000;
    s.msAvg = Math.round((this._msAvg || this._ms) * 1000) / 1000;
    s.msMax = Math.round(this._msMax * 1000) / 1000;
    s.drawCalls = this.renderer ? this.renderer.drawCalls : 0;
    s.triangles = this.renderer ? this.renderer.triangles : 0;
    s.models = this.renderer?.usingFactory ? 'factory' : 'box';
    s.roads = this.synthetic ? 'synthetic' : 'real';
    return s;
  }

  dispose() {
    for (const off of this._off) off();
    this._off.length = 0;
    this._netState(null);
    this.sim.clear();
    const lists = this.game.world?.dynamic;
    if (lists) {
      const i = lists.indexOf(this.vehicles);
      if (i >= 0) lists.splice(i, 1);
    }
    if (this.renderer) this.renderer.dispose();
    this.renderer = null;
  }
}
