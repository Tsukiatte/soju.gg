// Game: owns the renderer, scene, camera, clock and the ordered list of systems.
// See docs/ARCHITECTURE.md section 3.1.
import * as THREE from 'three';
import { Emitter } from './events.js';
import { Settings } from './settings.js';
import { Input } from './input.js';
import { World } from '../world/world.js';
import { RenderPipeline } from '../render/pipeline.js';
import { installFogChunks, syncSceneFog } from '../render/shaderlib.js';
import { FIXED_DT, DEFAULT_SPAWN } from './config.js';
import { llToXZ, DEG } from './geo.js';

const MAX_STEPS_PER_FRAME = 10;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.params = new URLSearchParams(location.search);
    this.events = new Emitter();
    this.settings = new Settings(this.events);
    this._applyUrlSettings();

    this.input = new Input(window);
    this.pipeline = new RenderPipeline(canvas, this.settings, this.events);
    this.renderer = this.pipeline.renderer;
    installFogChunks(); // stock three materials share the world fog (must run before any render)
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = true;
    syncSceneFog(this.scene);
    this.camera = new THREE.PerspectiveCamera(this.settings.get('fov'), 16 / 9, this.pipeline.recommendedNear, 90000);
    this.camera.rotation.order = 'YXZ';

    this.time = { now: 0, dt: 0, simDt: 0, frame: 0, fixedDt: FIXED_DT, alpha: 0, scale: 1, sim: 0 };
    this.focus = new THREE.Vector3();
    this.focusVel = new THREE.Vector3();
    this.world = new World(this);
    this.player = null;

    this.systems = {};
    this._order = [];
    this._errCount = new Map();
    this._pauseReasons = new Set();
    this._acc = 0;
    this._last = 0;
    this._running = false;
    this._fpsEma = 60;
    this._statTimer = 0;
    this._framesSinceInit = 0;
    this.initialized = false;

    this.spawn = this._computeSpawn();
    // Game mode: 'menu' (title / main menu, attract camera) | 'roam' | 'race' | 'garage' | 'photo'.
    // Tests and deep links skip the menu: ?menu=0 or any of lat/lon/x/z/race/only/autodrive/ui=0.
    const p0 = this.params;
    const skipMenu = p0.get('menu') === '0' || p0.get('ui') === '0' || this.spawn.fromUrl ||
      p0.has('race') || p0.has('only') || p0.has('autodrive') || p0.has('room');
    this.mode = skipMenu ? 'roam' : 'menu';
    this.focus.set(this.spawn.x, 0, this.spawn.z);
    this.camera.position.set(this.spawn.x, 150, this.spawn.z + 200);

    if (this.params.get('paused') === '1') this._pauseReasons.add('url');

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();

    this._frame = this._frame.bind(this);
    window.__game = this;
    window.__ready = false;
    window.__worldReady = false;
    window.__stats = {};
  }

  _applyUrlSettings() {
    const p = this.params;
    const s = this.settings;
    if (p.has('quality')) s.set('quality', p.get('quality'), false);
    if (p.has('tod')) s.set('tod', p.get('tod'), false);
    if (p.has('traffic')) {
      // ?traffic=0.4 sets the density; ?traffic=swimmable (a level name) is read by src/traffic/traffic.js
      const tq = p.get('traffic');
      if (tq !== '' && Number.isFinite(Number(tq))) s.set('trafficDensity', Math.max(0, Math.min(1, Number(tq))), false);
    }
    if (p.has('dd')) s.set('drawDistance', Number(p.get('dd')), false);
    if (p.has('fps')) s.set('showFps', p.get('fps') === '1', false);
  }

  _computeSpawn() {
    const p = this.params;
    let x;
    let z;
    let yaw = DEFAULT_SPAWN.yawDeg * DEG;
    if (p.has('x') && p.has('z')) {
      x = Number(p.get('x'));
      z = Number(p.get('z'));
    } else if (p.has('lat') && p.has('lon')) {
      const o = llToXZ(Number(p.get('lon')), Number(p.get('lat')));
      x = o.x;
      z = o.z;
    } else {
      const o = llToXZ(DEFAULT_SPAWN.lon, DEFAULT_SPAWN.lat);
      x = o.x;
      z = o.z;
    }
    if (p.has('yaw')) yaw = Number(p.get('yaw')) * DEG;
    return { x, z, yaw, fromUrl: p.has('x') || p.has('lat') };
  }

  /** Register a system; order of registration is the update order. */
  register(name, system) {
    if (this.systems[name]) console.warn(`[game] system "${name}" registered twice`);
    this.systems[name] = system;
    this._order.push([name, system]);
    return system;
  }

  get paused() {
    return this._pauseReasons.size > 0;
  }
  /** Pause/unpause with a reason so independent UIs do not fight. */
  setPaused(paused, reason = 'user') {
    const was = this.paused;
    if (paused) this._pauseReasons.add(reason);
    else this._pauseReasons.delete(reason);
    if (was !== this.paused) this.events.emit('paused', { paused: this.paused });
  }

  /** Switch game mode; systems react to 'modeChanged' {mode, prev, ...opts}. */
  setMode(mode, opts = {}) {
    const prev = this.mode;
    if (prev === mode && !opts.force) return;
    this.mode = mode;
    this.events.emit('modeChanged', { mode, prev, ...opts });
  }

  /** Move the player (or the free camera) somewhere. Player system listens to 'teleport'. */
  teleport(x, z, yaw = 0) {
    this.focus.set(x, this.world.heightAt(x, z), z);
    this.focusVel.set(0, 0, 0);
    this.events.emit('teleport', { x, z, yaw });
  }

  resize() {
    const w = Math.max(2, window.innerWidth);
    const h = Math.max(2, window.innerHeight);
    this.pipeline.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.events.emit('resize', { width: w, height: h });
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._last = performance.now();
    requestAnimationFrame(this._frame);
  }
  stop() {
    this._running = false;
  }

  _call(name, sys, method, arg) {
    const fn = sys[method];
    if (!fn) return;
    try {
      fn.call(sys, arg);
    } catch (err) {
      const key = name + '.' + method;
      const n = (this._errCount.get(key) || 0) + 1;
      this._errCount.set(key, n);
      if (n <= 3) console.error(`[game] ${key} threw (${n})`, err);
    }
  }

  _frame(tMs) {
    if (!this._running) return;
    requestAnimationFrame(this._frame);
    const t = this.time;
    let dt = (tMs - this._last) / 1000;
    this._last = tMs;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.1) dt = 0.1;
    t.dt = dt;
    t.now += dt;
    t.frame++;
    t.simDt = this.paused ? 0 : dt * t.scale;
    t.sim += t.simDt;

    this.input.update();
    const order = this._order;

    if (this.initialized) {
      // fixed-step simulation
      if (t.simDt > 0) {
        this._acc += t.simDt;
        let steps = 0;
        while (this._acc >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
          for (let i = 0; i < order.length; i++) this._call(order[i][0], order[i][1], 'fixedUpdate', FIXED_DT);
          this._acc -= FIXED_DT;
          steps++;
        }
        if (this._acc > FIXED_DT) this._acc = 0; // drop time we cannot simulate
        t.alpha = this._acc / FIXED_DT;
      }
      for (let i = 0; i < order.length; i++) this._call(order[i][0], order[i][1], 'update', dt);
      for (let i = 0; i < order.length; i++) this._call(order[i][0], order[i][1], 'lateUpdate', dt);
    }

    this.pipeline.render(this.scene, this.camera);

    // stats + readiness flags
    this._fpsEma += (1 / dt - this._fpsEma) * 0.05;
    this._statTimer += dt;
    if (this.initialized) {
      this._framesSinceInit++;
      if (this._framesSinceInit === 3) {
        window.__ready = true;
        this.events.emit('ready');
      }
    }
    if (this._statTimer >= 0.5) {
      this._statTimer = 0;
      const info = this.renderer.info;
      const v = this.player && this.player.vehicle;
      const s = window.__stats;
      s.fps = Math.round(this._fpsEma * 10) / 10;
      s.frameMs = Math.round((1000 / this._fpsEma) * 100) / 100;
      s.drawCalls = this.pipeline.info.drawCalls;
      s.triangles = this.pipeline.info.triangles;
      s.geometries = info.memory.geometries;
      s.textures = info.memory.textures;
      s.pos = [Math.round(this.focus.x * 10) / 10, Math.round(this.focus.y * 10) / 10, Math.round(this.focus.z * 10) / 10];
      s.speedKmh = v ? Math.round(Math.abs(v.speed) * 3.6) : 0;
      s.res = [this.pipeline.width, this.pipeline.height];
      s.loaded = {};
      for (let i = 0; i < order.length; i++) {
        const st = order[i][1].stats;
        if (st) s.loaded[order[i][0]] = typeof st === 'function' ? st.call(order[i][1]) : st;
      }
      if (this.initialized) {
        window.__worldReady = this.world.readyAround(this.focus.x, this.focus.z, 400);
      }
    }
  }
}
