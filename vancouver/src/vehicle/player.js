// System 'player' (also game.player): owns the local player's Vehicle and its car model.
//
//   player.vehicle, player.car, player.carId, player.color, player.spec, player.control, player.ready
//   player.setCar(carId, colorHex)     player.teleport(x, z, yaw)     player.respawn()
//   player.resetToRoad()               player.rewind(seconds = 3)     player.setControl('player'|'frozen'|'ai')
//   player.setHeadlights(true|false|null = automatic at night)
//
// Responsibilities: build the car (carFactory + cars roster, with local fallbacks), spawn on the nearest
// road and keep the car frozen until the world around it is loaded, feed input into the vehicle, reset
// (R), rewind (hold Backspace), headlights (L / automatic at night), horn, respawn when the car is under
// the terrain / in the water / on its roof / broken, a simple road-following driver for ?autodrive=1 and
// setControl('ai'), game.focus / focusVel, profile stats, and the 'collision', 'respawn', 'horn',
// 'carChanged', 'boost' (nitro) events. Never registers anything in world.dynamic.
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { getMods as getSavedMods } from '../garage/mods.js';
import { specFromResearch } from './drivetrain.js';

const DEFAULT_CAR = 'vw-golf-gti-mk8';
const READY_RADIUS = 160; // m of world that must be loaded around the car before physics runs
const READY_TIMEOUT = 25; // s after which we stop waiting (the under-terrain check still protects us)
const ROAD_SNAP = 400; // m search radius when snapping a spawn / reset to a road
const LEVEL_SNAP = 30; // m: a reset first looks this far for a road on the car's own level ...
const LEVEL_DY = 2; // ... i.e. within this height of the car (tunnel, underpass, lower deck: not the road above)
const LEVEL_TRIES = 5; // roads over / beside each other at the car: this many of the nearest are looked at
const REWIND_SECONDS = 8;
const REWIND_HZ = 30;
const WATER_RESPAWN = 2; // s submerged
const DRY_TOAST_GAP = 10; // s: at most one "Back on dry land" toast per this many seconds
const ROOF_RESPAWN = 3; // s on the roof / side
const UNDER_TERRAIN = 3; // m below the ground = fell through
const COLLISION_MIN_SPEED = 1.0; // m/s closing speed for a 'collision' event
const COLLISION_GAP = 0.12; // s between collision events
const NIGHT_LIGHTS = 0.4; // sky.night above which headlights switch on by themselves
const AI_LOOK = [7, 0.55]; // look-ahead distance: m + s x speed
const AI_LAT_ACC = 3.2; // m/s^2 the autodriver accepts in corners
// streaming guard: the car is held (velocity kept) while the road data under / just ahead of it is missing
const HOLD_CHECK_STEPS = 12; // fixed steps between checks (10 Hz)
const HOLD_LOOKAHEAD = 0.5; // s of travel looked ahead
const HOLD_RADIUS = 30; // m around that point that must have road physics
const HOLD_MAX = 20; // s after which the guard gives up (logged) so a dead connection cannot park the car forever
const TAU = Math.PI * 2;

const BUILTIN_SPEC = {
  id: 'box-hatch', name: 'Test Hatch', class: 'hatch', price: 0, colors: [{ name: 'Red', hex: '#c8202a' }],
  dims: { length: 4.29, width: 1.79, height: 1.46, wheelbase: 2.63, trackF: 1.54, trackR: 1.51, clearance: 0.14 },
  mass: 1430, drivetrain: 'FWD', engine: { layout: 'i4', powerKw: 180, torqueNm: 370, idle: 800, redline: 6800, turbo: true },
  gears: [3.4, 2.75, 1.77, 0.93, 0.71, 0.76, 0.64], finalDrive: 4.2, topSpeedKmh: 250, zeroTo100: 6.3,
  tire: { radius: 0.32, width: 0.225, grip: 0.95 }, body: {},
};

const wrap = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const _gnd = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
const _near = {};
const _samp = { x: 0, y: 0, z: 0, yaw: 0 };

/** Stand-in car model used only when carFactory.js is missing. Same contract as buildCar(). */
function buildBoxCar(spec, colorHex) {
  const d = spec.dims;
  const r = spec.tire?.radius ?? 0.32;
  const root = new THREE.Group();
  const body = new THREE.Object3D();
  root.add(body);
  const paint = new THREE.MeshLambertMaterial({ color: new THREE.Color(colorHex ?? '#c8202a') });
  const dark = new THREE.MeshLambertMaterial({ color: 0x15181c });
  const lower = new THREE.Mesh(new THREE.BoxGeometry(d.width, d.height * 0.42, d.length), paint);
  lower.position.y = d.clearance + d.height * 0.21;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.84, d.height * 0.36, d.length * 0.46), dark);
  cabin.position.set(0, d.clearance + d.height * 0.6, d.length * 0.05);
  body.add(lower, cabin);
  const wg = new THREE.CylinderGeometry(r, r, spec.tire?.width ?? 0.22, 12);
  wg.rotateZ(Math.PI / 2);
  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const piv = new THREE.Object3D();
    piv.rotation.order = 'YXZ';
    piv.position.set(((i < 2 ? d.trackF : d.trackR) / 2) * (i & 1 ? 1 : -1), r, (i < 2 ? -1 : 1) * (d.wheelbase / 2));
    piv.add(new THREE.Mesh(wg, dark));
    root.add(piv);
    wheels.push(piv);
  }
  return {
    root, body, wheels, spec,
    setLights() {},
    setColor(hex) { paint.color.set(hex); },
    setGround() {},
    dispose() {
      root.removeFromParent();
      lower.geometry.dispose();
      cabin.geometry.dispose();
      wg.dispose();
      paint.dispose();
      dark.dispose();
    },
  };
}

/** Arclength of the point of edge.pts nearest to (x, z). */
function projectOnEdge(edge, x, z) {
  const p = edge.pts;
  const n = p.length / 3;
  let best = Infinity;
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const ax = p[i * 3], az = p[i * 3 + 2];
    const dx = p[i * 3 + 3] - ax, dz = p[i * 3 + 5] - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-8 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
    const ex = ax + dx * t - x, ez = az + dz * t - z;
    const d2 = ex * ex + ez * ez;
    if (d2 < best) {
      best = d2;
      s = edge.cum[i] + (edge.cum[i + 1] - edge.cum[i]) * t;
    }
  }
  return s;
}

/** Road-following driver: pure pursuit on the road graph, speed from the limit and the curve ahead. */
class AutoDriver {
  constructor(game) {
    this.game = game;
    this.edge = null;
    this.dir = 1;
    this.next = null; // {edge, dir} chosen for after the current edge
    this.stuck = 0;
    this.seed = 12345;
    this.speedFactor = 1;
    this.out = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: false };
  }
  rand() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  reset() {
    this.edge = null;
    this.next = null;
    this.stuck = 0;
  }
  _pickNext(edge, dir) {
    const roads = this.game.world.roads;
    const node = dir > 0 ? edge.b : edge.a;
    const list = roads.edgesAt ? roads.edgesAt(node) : [];
    roads.sample(edge, dir > 0 ? edge.len : 0, _samp);
    const yawIn = _samp.yaw + (dir > 0 ? 0 : Math.PI);
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e === edge || (e.flags & 64)) continue; // noTraffic
      const d = e.a === node ? 1 : -1;
      if (d < 0 && (e.flags & 1)) continue; // one-way against us
      roads.sample(e, d > 0 ? 0 : e.len, _samp);
      const turn = Math.abs(wrap(_samp.yaw + (d > 0 ? 0 : Math.PI) - yawIn));
      const score = turn + this.rand() * 0.5 + (e.cls > 5 ? 0.6 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { edge: e, dir: d };
      }
    }
    if (!best && !(edge.flags & 1)) best = { edge, dir: -dir }; // dead end: turn round
    return best;
  }
  /** Point `ahead` metres along the route from arclength s. Writes _samp (x, y, z, yaw of travel). */
  _ahead(s, ahead) {
    const roads = this.game.world.roads;
    let edge = this.edge;
    let dir = this.dir;
    let left = dir > 0 ? edge.len - s : s;
    if (ahead > left) {
      if (!this.next || this.next.from !== edge) {
        this.next = this._pickNext(edge, dir);
        if (this.next) this.next.from = edge;
      }
      if (this.next) {
        ahead -= left;
        edge = this.next.edge;
        dir = this.next.dir;
        s = dir > 0 ? 0 : edge.len;
        left = edge.len;
      }
    }
    const at = clamp(s + dir * Math.min(ahead, left), 0, edge.len);
    roads.sample(edge, at, _samp);
    if (dir < 0) _samp.yaw += Math.PI;
    const lane = dir > 0 ? edge.lanesF - 1 : edge.lanesB - 1;
    const off = roads.laneOffset ? roads.laneOffset(edge, dir, Math.max(0, lane)) : edge.width * 0.25;
    _samp.x += Math.cos(_samp.yaw) * off;
    _samp.z += Math.sin(_samp.yaw) * off;
    return _samp;
  }
  update(v, dt) {
    const o = this.out;
    const roads = this.game.world.roads;
    const speed = Math.abs(v.speed);
    o.handbrake = 0;
    o.nitro = false;
    if (!roads || !roads.nearest) {
      // no road network loaded: wander in a wide weave so the car still moves for tests
      o.steer = 0.25 * Math.sin(this.game.time.sim * 0.35);
      o.throttle = speed < 20 ? 0.6 : 0;
      o.brake = 0;
      return o;
    }
    if (!this.edge || !roads.edges?.has(this.edge.id)) {
      const n = roads.nearest(v.pos.x, v.pos.z, 80, (e) => !(e.flags & 64), _near);
      if (!n) {
        o.throttle = 0;
        o.brake = 0.5;
        o.steer = 0;
        return o;
      }
      this.edge = n.edge;
      this.dir = Math.abs(wrap(n.yaw - v.yaw)) < Math.PI / 2 || (n.edge.flags & 1) ? 1 : -1;
      this.next = null;
    }
    let s = projectOnEdge(this.edge, v.pos.x, v.pos.z);
    const left = this.dir > 0 ? this.edge.len - s : s;
    if (left < 2.5) {
      const nx = this.next && this.next.from === this.edge ? this.next : this._pickNext(this.edge, this.dir);
      if (nx) {
        this.edge = nx.edge;
        this.dir = nx.dir;
        this.next = null;
        s = projectOnEdge(this.edge, v.pos.x, v.pos.z);
      }
    }
    // steering: aim at a point ahead on our lane
    const look = AI_LOOK[0] + AI_LOOK[1] * speed;
    const t = this._ahead(s, look);
    const err = wrap(Math.atan2(t.x - v.pos.x, -(t.z - v.pos.z)) - v.yaw);
    o.steer = clamp((1.6 * err) / Math.max(v.steerLock, 0.05), -1, 1);
    // speed: limit of the road, reduced for the bend between here and a point further ahead
    const yawNear = t.yaw;
    const far = this._ahead(s, look + 18 + speed * 1.2);
    const bend = Math.abs(wrap(far.yaw - yawNear)) + Math.abs(err) * 0.7;
    const radius = (18 + speed * 1.2) / Math.max(bend, 0.02);
    let target = Math.min((this.edge.speed || 13.9) * this.speedFactor, Math.sqrt(AI_LAT_ACC * radius));
    target = Math.max(target, 4);
    const dv = target - speed;
    o.throttle = clamp(dv * 0.35, 0, 0.85);
    o.brake = dv < -1.5 ? clamp(-dv * 0.18, 0, 1) : 0;
    if (v.speed < -0.5) {
      o.throttle = 0.6; // rolling backwards: drive off
      o.brake = 0;
    }
    this.stuck = speed < 0.6 ? this.stuck + dt : 0;
    return o;
  }
}

export function create(game) {
  const settings = game.settings;
  settings.define('autoHeadlights', true);
  settings.define('handling', 'arcade'); // 'sim' | 'arcade' in free roam (races set their own)
  // One-time move to the friendlier arcade handling for saves made while 'sim' was the default;
  // a player can still pick Simulation in Options afterwards (the flag keeps it from being reset).
  if (settings.define('handlingMigrated', 0) < 1) {
    settings.set('handling', 'arcade');
    settings.set('handlingMigrated', 1);
  }
  const params = game.params;
  const input = game.input;
  const events = game.events;

  let roster = null;
  let factory = null;
  let lightsOverride = null; // null = automatic
  let hornOn = false;
  let waitTime = 0;
  let pendingPlace = null; // {x, z, yaw} to (re)apply once the world is loaded there
  let lastCollision = -1;
  let distAcc = 0;
  let statTimer = 0;
  let safeTimer = 0;
  let lastDryToast = -1e9; // game.time.now of the last "Back on dry land" toast
  const lastSafe = { x: game.spawn.x, z: game.spawn.z, yaw: game.spawn.yaw, valid: false };
  const ai = new AutoDriver(game);
  const offs = [];
  let holdTick = 0;
  let holdTime = 0;

  // rewind ring buffer
  const ring = [];
  const ringSize = REWIND_SECONDS * REWIND_HZ;
  let ringHead = 0; // next write index
  let ringCount = 0;
  let ringTimer = 0;
  let rewindCursor = 0; // fractional number of samples behind the newest while rewinding

  const player = {
    name: 'player',
    vehicle: null,
    car: null,
    carId: null,
    color: null,
    spec: null,
    control: params.get('autodrive') === '1' ? 'ai' : 'player',
    ready: false,
    rewinding: false,
    headlights: false,
    streamHold: false, // true while the streaming guard holds the car for road data
    ai,

    async init() {
      roster = await import('./cars/index.js').catch((e) => {
        console.warn('[player] cars/index.js unavailable (' + e.message + '), using research data');
        return null;
      });
      if (!roster) {
        let list = [BUILTIN_SPEC];
        try {
          const res = await fetch('./raw/research/cars.json');
          if (res.ok) list = (await res.json()).cars.map(specFromResearch);
        } catch {
          /* keep the built-in car */
        }
        roster = { CARS: list, getCar: (id) => list.find((c) => c.id === id) };
      }
      factory = await import('./carFactory.js').catch((e) => {
        console.warn('[player] carFactory.js unavailable (' + e.message + '), using a box car');
        return null;
      });

      const profile = game.systems.profile;
      const wantId = params.get('car') || profile?.currentCar || DEFAULT_CAR;
      const wantColor = params.get('color') ? '#' + params.get('color').replace('#', '') : profile?.currentColor || null;
      this.setCar(wantId, wantColor);
      this._place(game.spawn.x, game.spawn.z, game.spawn.yaw);

      offs.push(events.on('teleport', ({ x, z, yaw }) => this._place(x, z, yaw ?? 0)));
      offs.push(events.on('modeChanged', () => this._applyFreeze()));
      offs.push(events.on('settingsChanged', ({ key }) => {
        if (key === 'steerAssist' || key === 'autoGearbox' || key === 'handling') this._applySettings();
      }));
      offs.push(events.on('raceState', ({ state }) => {
        // Grand Prix uses the arcade handling; free roam goes back to the player's setting
        if (!this.vehicle) return;
        const racing = state === 'intro' || state === 'countdown' || state === 'racing';
        this.vehicle.setHandling(racing ? 'arcade' : settings.get('handling'));
      }));
    },

    _applySettings() {
      const v = this.vehicle;
      if (!v) return;
      v.steerAssist = clamp(Number(settings.get('steerAssist')) || 0, 0, 1);
      v.autoGearbox = settings.get('autoGearbox') !== false;
      const racing = game.mode === 'race';
      v.setHandling(params.get('handling') || (racing ? 'arcade' : settings.get('handling')));
      // v.autoDriftBoost stays as it is: race.js / the items plug-in switch it off while they pay out drift boosts
    },

    _applyFreeze() {
      if (!this.vehicle) return;
      // parked behind the menu, unless the road-following driver has the car (attract mode)
      this.vehicle.frozen = !this.ready || this.control === 'frozen' || (game.mode === 'menu' && this.control !== 'ai');
    },

    /** Swap the car model + physics (keeps the place and heading). */
    setCar(carId, colorHex) {
      const spec = roster?.getCar(carId) || roster?.getCar(DEFAULT_CAR) || roster?.CARS?.[0] || BUILTIN_SPEC;
      const color = colorHex || spec.colors?.[0]?.hex || '#c8202a';
      const old = this.vehicle;
      if (this.car) this.car.dispose();
      let car = null;
      if (factory?.buildCar) {
        try {
          car = factory.buildCar(spec, color, { lod: 0 });
        } catch (err) {
          console.error('[player] buildCar failed, using a box car', err);
        }
      }
      if (!car) car = buildBoxCar(spec, color);
      try {
        if (car.setMods) car.setMods(getSavedMods(spec.id));
        if (car.setPlate) {
          car.setPlate(game.settings?.get?.('playerName') || game.profile?.name || '');
          if (!this._plateHook && game.events?.on) {
            this._plateHook = () => this.car?.setPlate?.(game.settings?.get?.('playerName') || game.profile?.name || '');
            game.events.on('settingsChanged', this._plateHook);
          }
        }
      } catch (err) {
        console.error('[player] mods/plate failed', err);
      }
      game.scene.add(car.root);
      const v = new Vehicle(spec, game.world, { kind: 'player' });
      if (old) v.teleport(old.pos.x, old.pos.y + 0.05, old.pos.z, old.yaw);
      this.vehicle = v;
      this.car = car;
      this.spec = spec;
      this.carId = spec.id;
      this.color = color;
      ringCount = 0;
      this._applySettings();
      this._applyFreeze();
      v.syncMesh(car, 1);
      events.emit('carChanged', { carId: spec.id, color });
      return spec;
    },

    /**
     * Road position near (x, z): {x, y, z, yaw} on the right-hand lane, heading closest to yaw. With yCar (the
     * height the car is at: reset) a road on that level wins over a nearer centre line above or below it.
     */
    _snap(x, z, yaw, yCar) {
      const world = game.world;
      let y = 0;
      let n = null;
      if (Number.isFinite(yCar) && world.nearestRoad) {
        const seen = [];
        for (let i = 0; i < LEVEL_TRIES && !n; i++) {
          const h = world.nearestRoad(x, z, LEVEL_SNAP, (e) => !seen.includes(e.id));
          if (!h) break;
          if (Math.abs(h.y - yCar) <= LEVEL_DY) n = h;
          else seen.push(h.edge.id);
        }
      }
      if (!n && world.nearestRoad) n = world.nearestRoad(x, z, ROAD_SNAP, (e) => !(e.flags & 4) || (e.flags & 32768) !== 0); // closed river tubes are fine to reset into
      if (n) {
        const e = n.edge;
        let dir = 1;
        let ry = n.yaw;
        if (!(e.flags & 1) && Math.abs(wrap(yaw - ry)) > Math.PI / 2) {
          dir = -1;
          ry += Math.PI;
        }
        const lane = Math.max(0, (dir > 0 ? e.lanesF : e.lanesB) - 1);
        const off = world.roads?.laneOffset ? world.roads.laneOffset(e, dir, lane) : 0;
        x = n.x + Math.cos(ry) * off;
        z = n.z + Math.sin(ry) * off;
        yaw = wrap(ry);
        y = n.y;
      } else y = world.heightAt(x, z);
      y = world.ground(x, z, y + 0.5, _gnd).y;
      return { x, y, z, yaw };
    },

    _place(x, z, yaw) {
      const v = this.vehicle;
      if (!v) return;
      const p = this._snap(x, z, yaw);
      v.teleport(p.x, p.y + 0.03, p.z, p.yaw);
      ai.reset();
      ringCount = 0;
      this.rewinding = false;
      this.ready = false;
      waitTime = 0;
      pendingPlace = { x, z, yaw };
      lastSafe.x = p.x;
      lastSafe.z = p.z;
      lastSafe.yaw = p.yaw;
      this._applyFreeze();
      game.focus.copy(v.pos);
      game.focusVel.set(0, 0, 0);
    },

    /** Same as game.teleport(): moves the car (snapped to the nearest road) and waits for the world. */
    teleport(x, z, yaw = 0) {
      game.teleport(x, z, yaw);
    },

    /** Back onto the nearest road at the current place, facing along it. */
    resetToRoad() {
      const v = this.vehicle;
      if (!v) return;
      const p = this._snap(v.pos.x, v.pos.z, v.yaw, v.pos.y);
      v.teleport(p.x, p.y + 0.03, p.z, p.yaw);
      ai.reset();
      ringCount = 0;
      events.emit('respawn', {});
    },

    /** Back to the last place the car was driving normally (after falling in the water / through the world). */
    respawn() {
      const v = this.vehicle;
      if (!v) return;
      const p = this._snap(lastSafe.x, lastSafe.z, lastSafe.yaw);
      v.teleport(p.x, p.y + 0.03, p.z, p.yaw);
      ai.reset();
      ringCount = 0;
      events.emit('respawn', {});
    },

    /** Jump back in time by `seconds` (as far as the 8 s buffer goes). Holding Backspace rewinds continuously. */
    rewind(seconds = 3) {
      const n = Math.min(ringCount - 1, Math.round(seconds * REWIND_HZ));
      if (n <= 0 || !this.vehicle) return false;
      ringCount -= n;
      ringHead = (ringHead - n + ringSize * 4) % ringSize;
      this.vehicle.setState(ring[(ringHead - 1 + ringSize) % ringSize]);
      return true;
    },

    setControl(mode) {
      this.control = mode === 'ai' || mode === 'frozen' ? mode : 'player';
      if (this.vehicle) this.vehicle.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: false });
      ai.reset();
      this._applyFreeze();
    },

    setHeadlights(on) {
      lightsOverride = on;
    },

    fixedUpdate(h) {
      const v = this.vehicle;
      if (!v || !this.ready || this.rewinding) return;
      // Streaming guard. `ready` only covers the spawn / teleport spot; fast driving, a teleport sweep or a boot
      // under load can still reach ground whose road block has not arrived, and stepping there would run the car
      // on the bare terrain under the road (wrong surface, a step when the block lands, a fall under a deck).
      if (++holdTick >= HOLD_CHECK_STEPS) {
        holdTick = 0;
        const roads = game.world.roads;
        const ok = !roads || !roads.readyAround ||
          roads.readyAround(v.pos.x + v.vel.x * HOLD_LOOKAHEAD, v.pos.z + v.vel.z * HOLD_LOOKAHEAD, HOLD_RADIUS);
        if (ok) {
          this.streamHold = false;
          holdTime = 0;
        } else if (holdTime < HOLD_MAX) {
          this.streamHold = true;
          holdTime += HOLD_CHECK_STEPS * h;
          if (holdTime >= HOLD_MAX) console.warn('[player] road data still missing after ' + HOLD_MAX + ' s, driving on');
        } else this.streamHold = false;
      }
      if (this.streamHold) {
        const was = v.frozen;
        v.frozen = true; // step() then only refreshes the interpolation pose: no motion, no jitter, speed kept
        v.step(h);
        v.frozen = was;
        return;
      }
      if (this.control === 'ai' && !v.frozen) v.setInput(ai.update(v, h));
      v.step(h);
      ringTimer += h;
      if (ringTimer >= 1 / REWIND_HZ && !v.frozen) {
        ringTimer = 0;
        ring[ringHead] = v.getState(ring[ringHead]);
        ringHead = (ringHead + 1) % ringSize;
        if (ringCount < ringSize) ringCount++;
      }
    },

    update(dt) {
      const v = this.vehicle;
      if (!v) return;
      const world = game.world;

      // ---- wait for the world, then put the car down properly
      if (!this.ready) {
        waitTime += dt;
        if (world.readyAround(v.pos.x, v.pos.z, READY_RADIUS) || waitTime > READY_TIMEOUT) {
          if (waitTime > READY_TIMEOUT) console.warn('[player] world not ready after ' + READY_TIMEOUT + ' s, starting anyway');
          const pp = pendingPlace || { x: v.pos.x, z: v.pos.z, yaw: v.yaw };
          const p = this._snap(pp.x, pp.z, pp.yaw);
          v.teleport(p.x, p.y + 0.03, p.z, p.yaw);
          pendingPlace = null;
          this.ready = true;
          lastSafe.x = p.x;
          lastSafe.z = p.z;
          lastSafe.yaw = p.yaw;
          lastSafe.valid = true;
          this._applyFreeze();
        } else {
          // follow the terrain as it streams in so the camera has something sensible to look at
          const y = world.ground(v.pos.x, v.pos.z, 1e4, _gnd).y;
          if (Math.abs(y - v.pos.y) > 0.5) v.teleport(v.pos.x, y + 0.03, v.pos.z, v.yaw);
        }
      }

      // ---- input
      const driving = this.control === 'player' && this.ready && (game.mode === 'roam' || game.mode === 'race') && !game.paused;
      if (this.control === 'player') {
        if (driving) {
          v.setInput({
            throttle: input.value('throttle'),
            brake: input.value('brake'),
            steer: input.value('steer'),
            handbrake: input.value('handbrake'),
            nitro: input.held('nitro'),
          });
          if (input.pressed('reset')) this.resetToRoad();
          if (!v.autoGearbox) {
            if (input.pressed('shiftUp')) v.shiftUp();
            if (input.pressed('shiftDown')) v.shiftDown();
          }
          if (input.pressed('lights')) lightsOverride = !this.headlights;
        } else v.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: game.mode === 'menu' ? 0 : 1, nitro: false });
      }
      const horn = driving && input.held('horn');
      if (horn !== hornOn) {
        hornOn = horn;
        events.emit('horn', { on: horn });
      }

      // ---- rewind (hold): walk back through the buffer in real time, resume from there on release
      const wantRewind = driving && input.held('rewind') && ringCount > 1 && game.mode !== 'race';
      if (wantRewind) {
        if (!this.rewinding) {
          this.rewinding = true;
          rewindCursor = 0;
        }
        rewindCursor = Math.min(ringCount - 1, rewindCursor + dt * REWIND_HZ);
        const i0 = Math.floor(rewindCursor);
        const sA = ring[(ringHead - 1 - i0 + ringSize * 2) % ringSize];
        const sB = ring[(ringHead - 1 - Math.min(i0 + 1, ringCount - 1) + ringSize * 2) % ringSize];
        const f = rewindCursor - i0;
        v.com.lerpVectors(sA.com, sB.com, f);
        v.quat.slerpQuaternions(sA.quat, sB.quat, f);
        v.vel.copy(sA.vel);
        v.angVel.copy(sA.angVel);
        v._posFromCom();
        v.prevPos.copy(v.pos);
        v.prevQuat.copy(v.quat);
        v._derive();
      } else if (this.rewinding) {
        this.rewinding = false;
        const n = Math.floor(rewindCursor);
        ringCount = Math.max(1, ringCount - n);
        ringHead = (ringHead - n + ringSize * 4) % ringSize;
        v.setState(ring[(ringHead - 1 + ringSize) % ringSize]);
      }

      // ---- safety nets
      if (this.ready && !v.frozen && !this.rewinding) {
        const gy = world.ground(v.pos.x, v.pos.z, v.pos.y + 2, _gnd).y;
        if (v.broken || v.pos.y < gy - UNDER_TERRAIN || v.waterTime > WATER_RESPAWN) {
          // one toast per splash: a respawn that lands in water again within DRY_TOAST_GAP stays quiet
          if (v.waterTime > WATER_RESPAWN && game.time.now - lastDryToast > DRY_TOAST_GAP) {
            lastDryToast = game.time.now;
            events.emit('toast', { text: 'Back on dry land', kind: 'info' });
          }
          this.respawn();
        } else if (v.upsideTime > ROOF_RESPAWN || (this.control === 'ai' && ai.stuck > 5)) {
          this.resetToRoad();
        } else {
          safeTimer += dt;
          if (safeTimer > 1 && v.contacts === 4 && v.waterTime === 0 && _gnd.edge) {
            safeTimer = 0;
            lastSafe.x = v.pos.x;
            lastSafe.z = v.pos.z;
            lastSafe.yaw = v.yaw;
            lastSafe.valid = true;
          }
        }
      }

      // ---- model, lights, shadow
      const car = this.car;
      v.syncMesh(car, this.rewinding || game.paused ? 1 : game.time.alpha);
      const night = game.systems.sky?.night ?? 0;
      this.headlights = lightsOverride ?? (settings.get('autoHeadlights') !== false && night > NIGHT_LIGHTS);
      car.setLights?.({ head: this.headlights ? 1 : 0, brake: v.brake > 0.05 && v.gear > 0 && Math.abs(v.speed) > 0.3 ? 1 : 0, reverse: v.gear < 0 ? 1 : 0 });
      if (car.setGround) {
        const w = v.wheels;
        car.setGround((w[0].gy + w[1].gy + w[2].gy + w[3].gy) / 4, w[0].nx, w[0].ny, w[0].nz);
      }

      // ---- streaming focus
      game.focus.copy(car.root.position);
      game.focusVel.copy(v.vel);

      // ---- events from the physics
      const now = game.time.now;
      for (let i = 0; i < v.hits.length; i++) {
        const hgt = v.hits[i];
        if (hgt.speed < COLLISION_MIN_SPEED || now - lastCollision < COLLISION_GAP) continue;
        lastCollision = now;
        events.emit('collision', { impulse: hgt.impulse, speed: hgt.speed, other: hgt.kind, x: hgt.x, y: hgt.y, z: hgt.z });
        game.systems.cameras?.shake?.(clamp(hgt.speed / 22, 0.08, 1));
        input.rumble?.(clamp(hgt.speed / 15, 0.2, 1), 0.5, 160);
      }
      v.hits.length = 0;
      for (let i = 0; i < v.events.length; i++) {
        const e = v.events[i];
        if (e.type === 'boost' && e.kind === 'nitro') {
          if (e.level) events.emit('boost', { kind: 'nitro', level: 1, duration: e.duration });
        } else if ((e.type === 'drift' || e.type === 'boost') && v.autoDriftBoost) {
          // without the race items plug-in the player system reports arcade drifts itself
          if (e.type === 'drift') events.emit('drift', { state: e.state, level: e.level });
          else events.emit('boost', { kind: e.kind, level: e.level, duration: e.duration });
        }
      }
      v.events.length = 0;

      // ---- profile stats
      if (this.ready && !v.frozen) {
        distAcc += Math.abs(v.speed) * dt;
        statTimer += dt;
        if (statTimer > 1) {
          statTimer = 0;
          const profile = game.systems.profile || game.profile;
          if (profile?.addStat && this.control === 'player') {
            profile.addStat('distanceKm', distAcc / 1000);
            profile.maxStat?.('topSpeedKmh', Math.abs(v.speed) * 3.6);
          }
          distAcc = 0;
        }
      }
    },

    stats() {
      const v = this.vehicle;
      if (!v) return { ready: false };
      return {
        car: this.carId,
        ready: this.ready,
        control: this.control,
        kmh: Math.round(v.speed * 3.6),
        gear: v.gear,
        rpm: Math.round(v.rpm),
        onGround: v.onGround,
        surface: v.surface,
        drifting: v.drifting,
        handling: v.handling,
      };
    },

    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      if (this.car) this.car.dispose();
      this.car = null;
      if (game.player === this) game.player = null;
    },
  };

  game.player = player;
  return player;
}
