// System 'life': ambient life - everything that moves besides road traffic and trains, so the city never
// looks frozen: ships and boats, aircraft, birds, pedestrians and the small night lights.
//
// Design (details in docs/contracts/life.md):
//   * Everything is a pure function of a seed and the LIFE CLOCK, so players in a room see the same SeaBus,
//     ferries and planes: clock = game.systems.net.time() while online, otherwise a local clock that
//     follows game.time.sim (stops when paused). ?lifet=<seconds> pins the local start for tests,
//     ?lifespeed=<n> scales it.
//   * Six draw calls in total: hulls, wakes, aircraft, birds, pedestrians, lights. All meshes hang off one
//     root that is re-anchored near the camera, and all positions are written relative to it (float32-safe).
//   * No per-frame allocations. Works without terrain / roads / sky (flat sea level, no pedestrians, day).
//
// Public surface: create(game) -> { init, update, dispose, stats,
//     time() -> life clock (s), setTime(s), timeScale, wind() -> compass rad the wind blows from,
//     ships, aircraft, birds, pedestrians, lights  (sub-modules, see src/world/life/*.js) }
import * as THREE from 'three';
import { createLights } from './life/lights.js';
import { createShips, windFrom } from './life/ships.js';
import { createAircraft } from './life/aircraft.js';
import { createBirds } from './life/birds.js';
import { createPedestrians } from './life/pedestrians.js';

const ANCHOR_GRID = 1024; // m: the life root snaps to this grid around the camera

export function create(game) {
  const root = new THREE.Group();
  root.name = 'life';
  const parts = {}; // name -> sub-module (missing if it failed to build)
  const errs = {};
  let base = 0; // local clock value at boot
  let offset = 0; // setTime() adjustment
  let terrainSeen = false;
  let verifyTimer = 2;
  const stats = { clock: 0, online: false, drawCalls: 0, triangles: 0, lights: 0 };
  // per-frame arguments for the pre-bound step functions below (no closures are created per frame)
  let fT = 0;
  let fAx = 0;
  let fAz = 0;
  let fDt = 0;
  const stepMoving = (s) => s.update(fT, fAx, fAz);
  const stepPeds = (s) => s.update(fT, fAx, fAz, fDt);
  const verifyShips = (s) => s.verify(game.world);

  function build(name, fn) {
    try {
      const p = fn();
      parts[name] = p;
      for (const m of p.meshes || (p.mesh ? [p.mesh] : [])) root.add(m);
    } catch (err) {
      console.error(`[life] ${name} failed to build`, err);
    }
  }
  function run(name, fn) {
    if (!parts[name]) return;
    try {
      fn(parts[name]);
    } catch (err) {
      errs[name] = (errs[name] || 0) + 1;
      if (errs[name] <= 3) console.error(`[life] ${name} update threw (${errs[name]})`, err);
    }
  }

  const sys = {
    name: 'life',
    timeScale: 1,
    stats,
    get root() {
      return root;
    },
    /** Life clock in seconds: shared room time when online, otherwise local. */
    time() {
      const net = game.systems.net;
      if (net && net.state === 'online' && typeof net.time === 'function') {
        const t = net.time();
        if (Number.isFinite(t)) {
          stats.online = true;
          return (t > 1e11 ? t / 1000 : t) + offset;
        }
      }
      stats.online = false;
      return base + offset + game.time.sim * sys.timeScale;
    },
    setTime(s) {
      offset += s - sys.time();
    },
    wind() {
      return windFrom(sys.time());
    },

    init() {
      const p = game.params;
      // Local clock start: ?lifet= for reproducible tests, else the wall clock so every session differs.
      base = p.has('lifet') ? Number(p.get('lifet')) || 0 : (Date.now() / 1000) % 86400;
      if (p.has('lifespeed')) sys.timeScale = Number(p.get('lifespeed')) || 1;
      build('lights', () => createLights(game));
      if (!parts.lights) parts.lights = { add() {}, begin() {}, end() {}, inRange: () => false, refreshStatic() {}, count: 0, meshes: [] };
      build('ships', () => createShips(game, parts.lights));
      build('aircraft', () => createAircraft(game, parts.lights));
      build('birds', () => createBirds(game));
      build('pedestrians', () => createPedestrians(game));
      parts.lights.refreshStatic();
      Object.assign(sys, parts);
      game.scene.add(root);
      sys.update(0);
    },

    update(dt) {
      const t = sys.time();
      const cam = game.camera.position;
      const ax = Math.round(cam.x / ANCHOR_GRID) * ANCHOR_GRID;
      const az = Math.round(cam.z / ANCHOR_GRID) * ANCHOR_GRID;
      if (root.position.x !== ax || root.position.z !== az) root.position.set(ax, 0, az);

      // terrain arrives asynchronously: re-seat the static lights and check the waypoint tables once
      if (!terrainSeen) {
        verifyTimer -= dt;
        const terr = game.world.terrain;
        if (terr && terr.ready !== false && verifyTimer <= 0) {
          terrainSeen = true;
          parts.lights.refreshStatic();
          run('ships', verifyShips);
        }
      }

      fT = t;
      fAx = ax;
      fAz = az;
      fDt = dt;
      parts.lights.begin(ax, az, t);
      run('ships', stepMoving);
      run('aircraft', stepMoving);
      run('birds', stepMoving);
      run('pedestrians', stepPeds);
      parts.lights.end();

      stats.clock = Math.round(t * 10) / 10;
      stats.lights = parts.lights.count;
      let calls = 0;
      for (let i = 0; i < root.children.length; i++) if (root.children[i].visible) calls++;
      stats.drawCalls = calls;
      stats.triangles =
        (parts.ships?.stats.triangles || 0) + (parts.aircraft?.stats.triangles || 0) + (parts.birds?.stats.triangles || 0) + (parts.pedestrians?.stats.triangles || 0);
      stats.ships = parts.ships?.stats;
      stats.air = parts.aircraft?.stats;
      stats.birds = parts.birds?.stats;
      stats.peds = parts.pedestrians?.stats;
    },

    dispose() {
      game.scene.remove(root);
      for (const k of Object.keys(parts)) parts[k].dispose?.();
    },
  };
  return sys;
}
