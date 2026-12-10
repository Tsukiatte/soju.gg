// Audio system ('audio'): WebAudio graph, manifest-driven sample bank, one-shots, loops,
// positional playback relative to game.camera, voice limiting, and the mapping from game
// events (ARCHITECTURE 6.2) to cues. Engine/tyres live in engineSound.js, music and radio in
// radio.js, the ambient bed in ambient.js.
//
// Public surface (game.systems.audio), details in docs/contracts/audio.md:
//   play(id, {volume, pitch, pan, x, y, z, bus, delay, refDist, maxDist}) -> {stop(fade?)}
//   loop(id, {volume, pitch, bus, dest, x, y, z, refDist, maxDist})
//                                   -> {setVolume(v), setPitch(p), setPosition(x,y,z), stop(fade?)}
//   playAny([ids], opts)   has(id)   find(fn) -> entries   loadGroup(name) -> Promise
//   duck(depth, hold, release)   unlock()   level(bus) -> RMS 0..1   stats()
//   radio {stations, index, next(), prev(), off(), set(i)}      music {play(id), stop()}
//   ctx, buses {master, world, music, sfx, engine, ui, ambient}
//
// Nothing is synthesised here: every sound is a file listed in assets/audio/manifest.json
// (ARCHITECTURE 8). An id that is not in the manifest, or a file that is missing or does not
// decode, is logged once and the cue is skipped; nothing in this module throws into the game.
import { clamp } from '../core/geo.js';
import { createEngineSound } from './engineSound.js';
import { createRadio } from './radio.js';
import { createAmbient } from './ambient.js';

const TAG = '[audio]';
const ASSET_BASE = new URL('../../assets/audio/', import.meta.url);

const MAX_VOICES = 24; // simultaneous one-shots
const MAX_PER_ID = 4; // simultaneous instances of the same cue
const MIN_RETRIGGER_S = 0.04; // the same cue cannot restart faster than this
const LATE_PLAY_S = 0.25; // a cue requested while its file loads still plays if ready this soon
const LOAD_CONCURRENCY = 3;
const REF_DIST = 10; // m, full volume inside this radius
const MAX_DIST = 320; // m, culled beyond
const PAN_WIDTH = 0.85;
const PARAM_TC = 0.035; // s, smoothing of loop gain / pitch changes
const FADE_TC = 0.06; // s, bus fades (pause, tab hidden)
const AMBIENT_TRIM = 0.8; // ambient bus follows sfxVolume at this ratio
// music bus trim under the musicVolume setting. Measured in the running game (docs/status/audio-pass2.md): with the
// tracks at -14 LUFS the radio sat 1-4 dB over the engine at 50 km/h; 0.7 (-3 dB) leaves the engine on par or above
// and one-shots 10-14 dB over both
const MUSIC_TRIM = 0.7;
// engine bus trim over the engineVolume setting (+1.6 dB): keeps the engine level with the radio while driving
const ENGINE_TRIM = 1.2;
const GROUP_ORDER = ['ui', 'drive', 'race', 'ambient']; // lazy loading order (engine sets load on demand)
const DRIVE_MODES = new Set(['roam', 'race', 'garage', 'photo']);

// near-miss stinger pitch climbs a pentatonic scale with the combo count
const COMBO_STEPS = [0, 2, 4, 7, 9, 12];
const PASS_TRACK_M = 30; // dynamic objects are tracked inside this range
const PASS_TRIGGER_M = 9; // closest approach must be nearer than this
const PASS_MIN_REL = 8; // m/s relative speed for a pass-by whoosh
const PASS_COOLDOWN_S = 1.5;
const CRASH_COOLDOWN_S = 0.09;
const CRASH_SCRAPE_DV = 1.2; // m/s: contacts softer than this only feed the scrape loop
const CRASH_MEDIUM_DV = 4;
const CRASH_HEAVY_DV = 10;

const TOAST_CUE = { info: 'ui_notify', good: 'ui_good', bad: 'ui_error', money: 'ui_cash' };
const HORN_BY_CLASS = {
  compact: 'horn_compact', hatch: 'horn_compact', kart: 'horn_compact',
  truck: 'horn_truck', van: 'horn_truck', bus: 'horn_truck',
};
const ITEM_USE_CUES = [
  [/double_double|triple_shot|express|boost|nitro|turbo|rocket/i, ['boost']],
  [/umbrella|shield|bubble|guard/i, ['shield_up']],
  [/puddle|oil|slick|spill/i, ['oil_drop']],
  [/storm|thunder|lightning/i, ['thunder', 'horn_blast']],
  [/horn|shock|blast|wave/i, ['horn_blast']],
  [/gull|bird/i, ['gull', 'item_launch']],
  [/cone|missile|puck|ball|disc|bolt|shot|projectile/i, ['item_launch']],
];
const ROULETTE_MAX_S = 6; // longest item roulette the ticker follows

const NULL_HANDLE = Object.freeze({ stop() {} });
const NULL_LOOP = Object.freeze({ setVolume() {}, setPitch() {}, setPosition() {}, stop() {}, live: false });

class Loop {
  constructor(sys, entry, o) {
    this.sys = sys;
    this.entry = entry;
    this.volume = o.volume ?? 1;
    this.pitch = o.pitch ?? 1;
    this.bus = o.bus || 'sfx';
    this.dest = o.dest || null;
    this.positional = o.x !== undefined;
    this.x = o.x ?? 0;
    this.y = o.y ?? 0;
    this.z = o.z ?? 0;
    this.refDist = o.refDist ?? REF_DIST;
    this.maxDist = o.maxDist ?? MAX_DIST;
    this.src = null;
    this.gain = null;
    this.pan = null;
    this.live = true;
    this.killAt = 0;
    this._g = 0;
    this._p = 1;
    this._pan = 0;
  }
  setVolume(v) {
    this.volume = v;
  }
  setPitch(p) {
    this.pitch = p;
  }
  setPosition(x, y, z) {
    this.positional = true;
    this.x = x;
    this.y = y;
    this.z = z;
  }
  stop(fade = 0.1) {
    if (!this.live) return;
    this.live = false;
    this.sys._killLoop(this, fade);
  }
}

class AudioSystem {
  constructor(game) {
    this.game = game;
    this.ctx = null;
    this.buses = {};
    this.entries = new Map(); // id -> entry
    this.variants = new Map(); // base id -> [entry] for ids ending in _<n>
    this.groups = new Map(); // group -> [entry]
    this.manifestLoaded = false;
    this._voices = [];
    this._loops = [];
    this._q = [];
    this._active = 0;
    this._warned = new Set();
    this._failed = 0;
    this._ready = 0;
    this._offs = [];
    this._listener = { x: 0, y: 0, z: 0, rx: 1, ry: 0, rz: 0, vx: 0, vz: 0, has: false };
    this._sp = { gain: 1, pan: 0 };
    this._pass = new WeakMap();
    this._passScan = 0;
    this._meters = {};
    this._meterBuf = null;
    this._lastCrash = -1;
    this._lastToast = -1;
    this._lastStinger = -1;
    this._lapCueAt = -1;
    this._cpAt = -1;
    this._cpVoice = NULL_HANDLE;
    this._rouletteT = 0;
    this._rouletteLen = 1;
    this._rouletteNext = 0;
    this._lastCash = -1;
    this._mult = 1;
    this._racePos = 0;
    this._hornLoop = null;
    this._wrongWayT = 0;
    this._wrongWay = false;
    this._hidden = false;
    this._gesture = () => this.unlock();

    this.engine = createEngineSound(game, this);
    this.ambient = createAmbient(game, this);
    const radio = createRadio(game, this);
    this._radio = radio;
    this.radio = radio.radio;
    this.music = radio.music;
  }

  // ------------------------------------------------------------------ lifecycle

  async init() {
    const game = this.game;
    await this._loadManifest();
    this._bindEvents();
    this.loadGroup('ui');

    for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, this._gesture, true);
    this._onVisibility = () => this._setHidden(document.hidden);
    document.addEventListener('visibilitychange', this._onVisibility);

    // Automated browsers and pages that already had a gesture may start right away; a normal
    // page load waits for the first click / key so the browser does not log an autoplay warning.
    const p = game.params;
    if (navigator.webdriver || navigator.userActivation?.hasBeenActive || p?.get('audio') === '1') this.unlock();
    if (game.initialized) this._loadForMode();
  }

  dispose() {
    for (const off of this._offs) off();
    this._offs.length = 0;
    for (const type of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(type, this._gesture, true);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.engine.dispose();
    this.ambient.dispose();
    this._radio.dispose();
    for (const l of this._loops) l.src?.stop();
    this._loops.length = 0;
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
  }

  /** Create / resume the AudioContext. Called from the first user gesture; safe to call again. */
  unlock() {
    if (!this.ctx) this._createContext();
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this._hidden) ctx.resume().catch(() => {});
    if (ctx.state === 'running') {
      for (const type of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(type, this._gesture, true);
    }
  }

  _createContext() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      this._warnOnce('noctx', `${TAG} WebAudio is not available; the game stays silent`);
      return;
    }
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (err) {
      this._warnOnce('noctx', `${TAG} could not create an AudioContext: ${err && err.message}`);
      return;
    }
    this.ctx = ctx;
    const g = () => ctx.createGain();
    const b = (this.buses = {
      master: g(), world: g(), music: g(), sfx: g(), engine: g(), ui: g(), ambient: g(), musicDuck: g(), out: g(),
    });
    const lim = (this.limiter = ctx.createDynamicsCompressor());
    lim.threshold.value = -8;
    lim.knee.value = 8;
    lim.ratio.value = 14;
    lim.attack.value = 0.002;
    lim.release.value = 0.12;
    // gameplay buses go through `world`, which is silenced while the game is paused;
    // ui and music stay audible in menus.
    b.sfx.connect(b.world);
    b.engine.connect(b.world);
    b.ambient.connect(b.world);
    b.world.connect(b.master);
    b.ui.connect(b.master);
    b.musicDuck.connect(b.music);
    b.music.connect(b.master);
    b.master.connect(lim);
    lim.connect(b.out);
    b.out.connect(ctx.destination);
    this._applyVolumes(true);
    b.world.gain.value = this.game.paused ? 0 : 1;
    b.out.gain.value = document.hidden ? 0 : 1;
    this._hidden = document.hidden;
    ctx.onstatechange = () => {
      if (ctx.state === 'running') this.unlock();
    };
    for (const e of this.entries.values()) if (e.raw) this._decode(e);
    this._radio.onContext(ctx);
  }

  _setHidden(hidden) {
    this._hidden = hidden;
    const ctx = this.ctx;
    this._radio.setHidden(hidden);
    if (!ctx) return;
    const t = ctx.currentTime;
    this.buses.out.gain.cancelScheduledValues(t);
    this.buses.out.gain.setTargetAtTime(hidden ? 0 : 1, t, FADE_TC);
    clearTimeout(this._suspendTimer);
    if (hidden) {
      this._suspendTimer = setTimeout(() => {
        if (this._hidden && ctx.state === 'running') ctx.suspend().catch(() => {});
      }, 400);
    } else if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  _applyVolumes(immediate = false) {
    const b = this.buses;
    if (!this.ctx) return;
    const s = this.game.settings;
    const v = (k) => {
      const x = clamp(Number(s.get(k)) || 0, 0, 1);
      return x * x; // perceptual slider curve
    };
    const t = this.ctx.currentTime;
    const set = (node, val) => {
      if (immediate) node.gain.value = val;
      else node.gain.setTargetAtTime(val, t, FADE_TC);
    };
    const sfx = v('sfxVolume');
    set(b.master, v('masterVolume'));
    set(b.music, v('musicVolume') * MUSIC_TRIM);
    set(b.sfx, sfx);
    set(b.ui, sfx);
    set(b.ambient, sfx * AMBIENT_TRIM);
    set(b.engine, v('engineVolume') * ENGINE_TRIM);
  }

  // ------------------------------------------------------------------ manifest + loading

  async _loadManifest() {
    let url = new URL('manifest.json', ASSET_BASE);
    const alt = this.game.params?.get('audioManifest'); // dev/test: same-origin alternative manifest
    if (alt) {
      try {
        const u = new URL(alt, document.baseURI);
        if (u.origin === location.origin) url = u;
      } catch {
        /* ignore a malformed parameter */
      }
    }
    let list = null;
    try {
      const res = await fetch(url.href);
      if (res.ok) list = await res.json();
    } catch {
      list = null;
    }
    if (list && !Array.isArray(list)) list = list.entries;
    if (!Array.isArray(list)) {
      console.warn(`${TAG} no manifest at ${url.pathname}; the game stays silent`);
      list = [];
    }
    for (const m of list) this._addEntry(m, url);
    this.manifestLoaded = true;
    if (this.entries.size === 0) {
      console.warn(`${TAG} manifest has no entries: audio assets are not installed (see docs/status/audio.md)`);
    }
    this._radio.onManifest();
  }

  _addEntry(m, baseUrl) {
    if (!m || typeof m.id !== 'string' || typeof m.file !== 'string') return null;
    const kind = m.kind === 'loop' || m.kind === 'music' ? m.kind : 'sfx';
    const e = {
      ...m,
      kind,
      volume: typeof m.volume === 'number' ? m.volume : 1,
      group: m.group || (kind === 'music' ? 'music' : 'drive'),
      url: new URL(m.file, baseUrl).href,
      state: 'idle', // idle | loading | ready | failed
      buffer: null,
      raw: null,
      promise: null,
      lastStart: -1,
      active: 0,
      lastVariant: -1,
    };
    this.entries.set(e.id, e);
    const vm = /^(.+)_(\d+)$/.exec(e.id);
    if (vm && kind === 'sfx') {
      let a = this.variants.get(vm[1]);
      if (!a) this.variants.set(vm[1], (a = []));
      a.push(e);
    }
    let grp = this.groups.get(e.group);
    if (!grp) this.groups.set(e.group, (grp = []));
    grp.push(e);
    return e;
  }

  /**
   * Register an already decoded AudioBuffer under a manifest-style entry (tests, tools).
   * `meta` = {id, kind, loop, volume, group, ...}.
   */
  registerBuffer(meta, buffer) {
    const e = this._addEntry({ file: meta.id, ...meta }, ASSET_BASE);
    if (!e) return null;
    e.buffer = buffer;
    e.state = 'ready';
    this._ready++;
    return e;
  }

  has(id) {
    return this.entries.has(id) || this.variants.has(id);
  }

  /** Entries matching a predicate, e.g. find(e => e.engine === 'v8'). */
  find(fn) {
    const out = [];
    for (const e of this.entries.values()) if (fn(e)) out.push(e);
    return out;
  }

  loadGroup(name) {
    const list = this.groups.get(name);
    if (!list) return Promise.resolve();
    return Promise.all(list.map((e) => this._load(e)));
  }

  _loadForMode() {
    const mode = this.game.mode;
    if (DRIVE_MODES.has(mode)) {
      this.loadGroup('drive');
      this.loadGroup('ambient');
    }
    if (mode === 'race') this.loadGroup('race');
  }

  _load(e) {
    if (e.promise) return e.promise;
    if (e.kind === 'music' || e.state === 'ready') return (e.promise = Promise.resolve(e));
    e.state = 'loading';
    e.promise = new Promise((resolve) => {
      this._q.push({ e, resolve });
      this._pump();
    });
    return e.promise;
  }

  _pump() {
    while (this._active < LOAD_CONCURRENCY && this._q.length) {
      const { e, resolve } = this._q.shift();
      this._active++;
      this._fetch(e).then(() => {
        this._active--;
        resolve(e);
        this._pump();
      });
    }
  }

  async _fetch(e) {
    try {
      const res = await fetch(e.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      e.raw = await res.arrayBuffer();
      await this._decode(e);
    } catch (err) {
      this._fail(e, err);
    }
  }

  async _decode(e) {
    if (!this.ctx || !e.raw) return; // decoded by _createContext once a context exists
    const raw = e.raw;
    e.raw = null;
    try {
      e.buffer = await this.ctx.decodeAudioData(raw);
      e.state = 'ready';
      this._ready++;
    } catch (err) {
      this._fail(e, err);
    }
  }

  _fail(e, err) {
    e.state = 'failed';
    e.raw = null;
    this._failed++;
    this._warnOnce('f:' + e.id, `${TAG} missing or undecodable "${e.id}" (${e.file}): ${(err && err.message) || err}`);
  }

  _warnOnce(key, msg) {
    if (this._warned.has(key)) return;
    this._warned.add(key);
    console.warn(msg);
  }

  /** Manifest entry for an id; an id without a direct entry picks one of its numbered variants. */
  _resolve(id) {
    const e = this.entries.get(id);
    if (e) return e;
    const vs = this.variants.get(id);
    if (vs) {
      let i = (Math.random() * vs.length) | 0;
      const holder = vs[0];
      if (vs.length > 1 && i === holder.lastVariant) i = (i + 1) % vs.length;
      holder.lastVariant = i;
      return vs[i];
    }
    // one summary line when nothing is installed at all, otherwise one line per unknown id
    if (this.manifestLoaded && this.entries.size > 0) this._warnOnce('u:' + id, `${TAG} unknown cue "${id}" (not in manifest)`);
    return null;
  }

  // ------------------------------------------------------------------ one-shots

  play(id, opts) {
    const e = this._resolve(id);
    if (!e) return NULL_HANDLE;
    if (e.kind === 'music') {
      this.music.play(e.id);
      return NULL_HANDLE;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') {
      if (e.state === 'idle') this._load(e);
      return NULL_HANDLE;
    }
    if (e.state === 'ready') return this._start(e, opts) || NULL_HANDLE;
    if (e.state === 'failed') return NULL_HANDLE;
    const t0 = ctx.currentTime;
    this._load(e).then(() => {
      if (e.state === 'ready' && this.ctx && this.ctx.currentTime - t0 < LATE_PLAY_S) this._start(e, opts);
    });
    return NULL_HANDLE;
  }

  /** Play the first id of the list that exists in the manifest. */
  playAny(ids, opts) {
    for (let i = 0; i < ids.length; i++) if (this.has(ids[i])) return this.play(ids[i], opts);
    if (ids.length) this._resolve(ids[0]); // logs the unknown id once
    return NULL_HANDLE;
  }

  _start(e, o) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - e.lastStart < MIN_RETRIGGER_S) return null;
    let vol = e.volume * (o?.volume ?? 1);
    let pan = o?.pan ?? 0;
    if (o && o.x !== undefined) {
      const sp = this._spatial(o.x, o.y, o.z, o.refDist ?? REF_DIST, o.maxDist ?? MAX_DIST);
      vol *= sp.gain;
      pan = sp.pan;
    }
    if (!(vol > 0.0005)) return null;
    const busName = o?.bus || (e.group === 'ui' ? 'ui' : e.group === 'ambient' ? 'ambient' : 'sfx');
    const dest = this.buses[busName] || this.buses.sfx;
    const v = this._allocVoice(e, busName === 'ui');
    if (!v) return null;

    const src = ctx.createBufferSource();
    src.buffer = e.buffer;
    src.playbackRate.value = clamp(o?.pitch ?? 1, 0.25, 4);
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(vol, now);
    v.pan.pan.setValueAtTime(clamp(pan, -1, 1), now);
    if (v.dest !== dest) {
      if (v.dest) v.pan.disconnect();
      v.pan.connect(dest);
      v.dest = dest;
    }
    src.connect(v.gain);
    src.onended = v.onEnded;
    src.start(now + (o?.delay ?? 0));
    v.src = src;
    v.entry = e;
    v.t0 = now;
    v.ui = busName === 'ui';
    v.busy = true;
    const gen = ++v.gen;
    e.active++;
    e.lastStart = now;
    return { stop: (fade) => this._stopVoice(v, gen, fade) };
  }

  _allocVoice(e, isUi) {
    const vs = this._voices;
    if (e.active >= MAX_PER_ID) {
      let oldest = null;
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        if (v.busy && v.entry === e && (!oldest || v.t0 < oldest.t0)) oldest = v;
      }
      if (oldest) this._freeVoice(oldest, true);
    }
    for (let i = 0; i < vs.length; i++) if (!vs[i].busy) return vs[i];
    if (vs.length < MAX_VOICES) {
      const ctx = this.ctx;
      const v = { gain: ctx.createGain(), pan: ctx.createStereoPanner(), dest: null, src: null, entry: null, t0: 0, gen: 0, busy: false, ui: false, onEnded: null };
      v.gain.connect(v.pan);
      v.onEnded = (ev) => {
        if (ev.target === v.src) this._freeVoice(v, false);
      };
      vs.push(v);
      return v;
    }
    // steal the oldest voice; gameplay cues never steal UI cues
    let steal = null;
    for (let i = 0; i < vs.length; i++) {
      const v = vs[i];
      if (v.ui && !isUi) continue;
      if (!steal || v.t0 < steal.t0) steal = v;
    }
    if (!steal) return null;
    this._freeVoice(steal, true);
    return steal;
  }

  _freeVoice(v, stopNow) {
    if (!v.busy) return;
    const src = v.src;
    v.busy = false;
    v.src = null;
    if (v.entry) v.entry.active = Math.max(0, v.entry.active - 1);
    v.entry = null;
    if (src) {
      src.onended = null;
      if (stopNow) {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
      }
      src.disconnect();
    }
  }

  _stopVoice(v, gen, fade = 0.05) {
    if (!v.busy || v.gen !== gen || !this.ctx) return;
    const now = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0, now, Math.max(0.005, fade / 3));
    try {
      v.src.stop(now + fade + 0.02);
    } catch {
      /* not started */
    }
  }

  // ------------------------------------------------------------------ loops

  loop(id, opts) {
    const e = this.entries.get(id);
    if (!e) {
      this._resolve(id); // logs once
      return NULL_LOOP;
    }
    if (e.kind === 'music') return NULL_LOOP;
    const l = new Loop(this, e, opts || {});
    this._loops.push(l);
    if (e.state === 'idle') this._load(e);
    return l;
  }

  _realise(l) {
    const e = l.entry;
    if (e.state !== 'ready') {
      if (e.state === 'failed') l.live = false;
      return;
    }
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = e.buffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    let tail = gain;
    if (l.positional) {
      l.pan = ctx.createStereoPanner();
      gain.connect(l.pan);
      tail = l.pan;
    }
    tail.connect(l.dest || this.buses[l.bus] || this.buses.sfx);
    src.start(0, Math.random() * e.buffer.duration); // random phase: layered loops never line up
    l.src = src;
    l.gain = gain;
    l._tail = tail;
    l._g = 0;
    l._p = 1;
  }

  _killLoop(l, fade) {
    const ctx = this.ctx;
    if (!ctx || !l.src) {
      l.killAt = 0;
      return;
    }
    const now = ctx.currentTime;
    l.gain.gain.cancelScheduledValues(now);
    l.gain.gain.setTargetAtTime(0, now, Math.max(0.005, fade / 3));
    l.killAt = now + fade + 0.05;
    try {
      l.src.stop(l.killAt);
    } catch {
      /* already stopped */
    }
  }

  _updateLoops(now) {
    const loops = this._loops;
    for (let i = loops.length - 1; i >= 0; i--) {
      const l = loops[i];
      if (!l.live) {
        if (now >= l.killAt) {
          if (l.src) {
            l.gain.disconnect();
            if (l.pan) l.pan.disconnect();
          }
          loops.splice(i, 1);
        }
        continue;
      }
      if (!l.src) {
        this._realise(l);
        if (!l.src) continue;
      }
      let g = l.volume * l.entry.volume;
      if (l.positional) {
        const sp = this._spatial(l.x, l.y, l.z, l.refDist, l.maxDist);
        g *= sp.gain;
        if (Math.abs(sp.pan - l._pan) > 0.01) {
          l._pan = sp.pan;
          l.pan.pan.setTargetAtTime(sp.pan, now, PARAM_TC);
        }
      }
      if (g < 0) g = 0;
      if (Math.abs(g - l._g) > 0.002 || (g === 0 && l._g !== 0)) {
        l._g = g;
        l.gain.gain.setTargetAtTime(g, now, PARAM_TC);
      }
      const p = clamp(l.pitch, 0.2, 4);
      if (Math.abs(p - l._p) > 0.002) {
        l._p = p;
        l.src.playbackRate.setTargetAtTime(p, now, PARAM_TC);
      }
    }
  }

  // ------------------------------------------------------------------ spatial

  _updateListener(dt) {
    const cam = this.game.camera;
    const L = this._listener;
    if (!cam) return;
    const p = cam.position;
    const q = cam.quaternion;
    if (L.has && dt > 0) {
      const k = Math.min(1, dt * 8);
      L.vx += ((p.x - L.x) / dt - L.vx) * k;
      L.vz += ((p.z - L.z) / dt - L.vz) * k;
    }
    L.x = p.x;
    L.y = p.y;
    L.z = p.z;
    // camera right vector = quaternion applied to +X
    L.rx = 1 - 2 * (q.y * q.y + q.z * q.z);
    L.ry = 2 * (q.x * q.y + q.w * q.z);
    L.rz = 2 * (q.x * q.z - q.w * q.y);
    L.has = true;
  }

  /** Distance attenuation + stereo pan of a world position relative to the camera. */
  _spatial(x, y, z, refDist, maxDist) {
    const L = this._listener;
    const out = this._sp;
    const dx = x - L.x;
    const dy = (y ?? L.y) - L.y;
    const dz = z - L.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= maxDist) {
      out.gain = 0;
      out.pan = 0;
      return out;
    }
    out.gain = d <= refDist ? 1 : refDist / d;
    // fade the last 20 % of the range to zero so culling never clicks
    const edge = (maxDist - d) / (maxDist * 0.2);
    if (edge < 1) out.gain *= edge;
    out.pan = d > 0.5 ? clamp(((dx * L.rx + dy * L.ry + dz * L.rz) / d) * PAN_WIDTH, -1, 1) : 0;
    return out;
  }

  // ------------------------------------------------------------------ music duck, meters

  /** Dip the music under a stinger: depth = remaining gain (0..1), hold and release in seconds. */
  duck(depth = 0.35, hold = 1.2, release = 0.8) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const g = this.buses.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(depth, t, 0.03);
    g.setTargetAtTime(1, t + hold, release / 3);
  }

  /** RMS level (0..1) of a bus over the last ~40 ms. For debug overlays and automated tests. */
  level(bus = 'master') {
    const ctx = this.ctx;
    const node = this.buses[bus];
    if (!ctx || !node) return 0;
    let an = this._meters[bus];
    if (!an) {
      an = this._meters[bus] = ctx.createAnalyser();
      an.fftSize = 2048;
      node.connect(an);
      this._meterBuf = this._meterBuf || new Float32Array(2048);
    }
    const buf = this._meterBuf;
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  // ------------------------------------------------------------------ frame

  update(dt) {
    const ctx = this.ctx;
    this._radio.update(dt); // handles radio keys even before the context exists
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this._updateListener(dt);
    this.engine.update(dt);
    this.ambient.update(dt);
    this._passBy();
    if (this._rouletteT > 0 && !this.game.paused) this._tickRoulette(dt);
    if (this._wrongWay) {
      this._wrongWayT -= dt;
      if (this._wrongWayT <= 0) {
        this._wrongWayT = 1.1;
        this.play('race_wrong_way');
      }
    }
    this._updateLoops(now);
  }

  /** Whoosh when traffic, racers or remote players pass close by at speed. */
  _passBy() {
    const game = this.game;
    const dyn = game.world?.dynamic;
    if (!dyn || dyn.length === 0 || !this.has('whoosh')) return;
    const L = this._listener;
    const pv = game.player?.vehicle;
    const mode = game.mode;
    const usePlayer = pv && pv.pos && (mode === 'roam' || mode === 'race');
    const px = usePlayer ? pv.pos.x : L.x;
    const pz = usePlayer ? pv.pos.z : L.z;
    const lvx = usePlayer && pv.vel ? pv.vel.x : L.vx;
    const lvz = usePlayer && pv.vel ? pv.vel.z : L.vz;
    const now = game.time.now;
    for (let a = 0; a < dyn.length; a++) {
      const arr = dyn[a];
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        const p = it && it.pos;
        if (!p || it === pv) continue;
        const dx = p.x - px;
        const dz = p.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 > PASS_TRACK_M * PASS_TRACK_M) continue;
        let st = this._pass.get(it);
        if (!st) this._pass.set(it, (st = { closing: 0, last: -10, seen: -10 }));
        let vx;
        let vz;
        if (it.vel) {
          vx = it.vel.x;
          vz = it.vel.z;
        } else {
          const sp = it.speed || 0;
          vx = Math.sin(it.yaw || 0) * sp;
          vz = -Math.cos(it.yaw || 0) * sp;
        }
        const rvx = vx - lvx;
        const rvz = vz - lvz;
        const d = Math.sqrt(d2) || 0.001;
        const closing = -(dx * rvx + dz * rvz) / d; // > 0 while approaching
        const fresh = now - st.seen < 0.25; // tracked last frame too
        if (fresh && st.closing > 0 && closing <= 0 && d < PASS_TRIGGER_M && now - st.last > PASS_COOLDOWN_S) {
          const rel = Math.sqrt(rvx * rvx + rvz * rvz);
          if (rel > PASS_MIN_REL) {
            st.last = now;
            this.play('whoosh', {
              x: p.x, y: p.y, z: p.z, refDist: 7,
              pitch: clamp(0.75 + rel / 45, 0.75, 1.6),
              volume: clamp(rel / 30, 0.35, 1) * (1 - 0.5 * (d / PASS_TRIGGER_M)),
            });
          }
        }
        st.closing = closing;
        st.seen = now;
      }
    }
  }

  // ------------------------------------------------------------------ events -> cues

  _bindEvents() {
    const ev = this.game.events;
    const on = (name, fn) => this._offs.push(ev.on(name, fn));

    on('settingsChanged', (p) => {
      if (p && typeof p.key === 'string' && p.key.endsWith('Volume')) this._applyVolumes();
    });
    on('paused', (p) => {
      const ctx = this.ctx;
      if (!ctx) return;
      const t = ctx.currentTime;
      this.buses.world.gain.cancelScheduledValues(t);
      this.buses.world.gain.setTargetAtTime(p && p.paused ? 0 : 1, t, FADE_TC);
    });
    on('booted', () => this._loadForMode());
    on('modeChanged', () => this._loadForMode());

    // --- UI
    on('uiSound', (p) => {
      const id = p && p.id;
      if (!id) return;
      this.play(this.entries.has(id) || this.variants.has(id) ? id : 'ui_' + id, { bus: 'ui', volume: p.volume, pitch: p.pitch });
    });
    on('toast', (p) => {
      if (!p || p.silent) return;
      const now = this.game.time.now;
      if (now - this._lastToast < 0.3 || now - this._lastStinger < 0.4) return; // an event cue already covers it
      this._lastToast = now;
      this.playAny([TOAST_CUE[p.kind] || 'ui_notify', 'ui_notify'], { bus: 'ui', volume: 0.8 });
    });
    on('photoTaken', () => this.play('ui_shutter', { bus: 'ui' }));

    // --- profile / score
    on('moneyChanged', (p) => {
      const now = this.game.time.now;
      if (!p || !(p.delta > 0) || now - this._lastCash < 0.2) return;
      this._lastCash = now;
      this._lastToast = now;
      this.play('ui_cash', { bus: 'ui', volume: clamp(0.6 + p.delta / 5000, 0.6, 1) });
    });
    on('carPurchased', () => this._stinger('ui_buy', { bus: 'ui' }, 0.6, 0.6));
    on('discovery', () => this._stinger('jingle_discovery', { bus: 'ui' }, 0.3, 1.6));
    on('nearMiss', (p) => {
      const combo = Math.max(1, (p && p.combo) | 0);
      const step = COMBO_STEPS[Math.min(combo - 1, COMBO_STEPS.length - 1)];
      const side = p && (p.side === 'left' || p.side < 0 ? -0.5 : p.side === 'right' || p.side > 0 ? 0.5 : 0);
      this.play('nearmiss', { pitch: Math.pow(2, step / 12), pan: side || 0, volume: 0.9 });
    });
    on('scoreChanged', (p) => {
      const m = (p && p.multiplier) || 1;
      // the score system raises the multiplier in small fractions: only whole steps get the cue
      if (Math.floor(m + 1e-6) > Math.floor(this._mult + 1e-6)) this.play('combo_up', { pitch: clamp(1 + (m - 2) * 0.08, 1, 1.5) });
      this._mult = m;
    });
    on('comboEnded', (p) => {
      this._mult = 1;
      if (!p) return;
      if (p.reason === 'crash') this.play('combo_lost');
      else if (p.banked > 0) this._stinger('combo_bank', null, 0.7, 0.5);
    });

    // --- vehicle
    on('collision', (p) => this._onCollision(p));
    on('horn', (p) => this._onHorn(p && p.on));
    on('respawn', () => this.playAny(['respawn', 'teleport']));
    on('teleport', () => this.playAny(['teleport', 'respawn']));
    // --- world (traffic, remote players, sky): positional one-shots
    on('trafficHorn', (p) => {
      if (!p || p.x === undefined) return;
      // kind 'cutoff' | 'blocked' (src/traffic/driver.js); horn_blip_1..n are short honks of different cars
      this.play('horn_blip', { x: p.x, y: p.y, z: p.z, refDist: 12, maxDist: 220, volume: p.kind === 'cutoff' ? 0.85 : 0.7 });
    });
    on('trafficCrash', (p) => {
      if (!p || p.x === undefined || p.by === 'player') return; // the player's own hits come as 'collision'
      this.playAny(['crash_medium', 'crash_light'], { x: p.x, y: p.y, z: p.z, refDist: 14, maxDist: 260, volume: 0.8, pitch: 0.94 + Math.random() * 0.12 });
    });
    const netHorn = (p) => {
      if (!p || p.x === undefined || p.on === false) return;
      this.play('horn_blip', { x: p.x, y: p.y, z: p.z, refDist: 12, maxDist: 220, volume: 0.8 });
    };
    on('netHorn', netHorn);
    on('netEmote', (p) => p && p.kind === 'horn' && netHorn(p));
    on('lightning', () => this.play('thunder', { bus: 'ambient', volume: 0.9, delay: 0.4 + Math.random() * 1.6 }));
    on('boost', (p) => {
      const kind = p && p.kind;
      const level = (p && p.level) || 1;
      if (kind === 'pad') this.playAny(['boost_pad', 'boost']);
      else if (kind === 'nitro') this.playAny(['nitro', 'boost']);
      else this.play('boost', { pitch: kind === 'drift' ? 0.9 + 0.1 * level : 1, volume: kind === 'start' ? 1 : 0.7 + 0.1 * level });
    });
    on('drift', (p) => {
      if (p && p.state === 'level' && p.level >= 1) this.playAny(['drift_spark_' + Math.min(3, p.level | 0), 'drift_spark_1']);
    });

    // --- race
    on('raceState', (p) => {
      const s = p && p.state;
      if (s && s !== 'idle') this.loadGroup('race');
      if (s === 'idle' || s === 'finished') this._setWrongWay(false);
      if (s !== 'racing') this._rouletteT = 0;
      if (s === 'intro' || s === 'idle') this._racePos = 0;
    });
    on('raceCountdown', (p) => {
      if (!p) return;
      if (p.n > 0) this.play('race_beep_low', { bus: 'ui' });
      else {
        this.play('race_beep_high', { bus: 'ui' });
        if (this.has('voice_go')) this.play('voice_go', { bus: 'ui', delay: 0.05 });
      }
    });
    on('raceLap', (p) => {
      // lap = number of the lap now starting (1-based); see docs/contracts/audio.md
      if (!p || p.lap > p.laps) return; // crossing the line at the finish is covered by raceFinish
      this._lapCueAt = this.game.time.now;
      if (p.final || (p.laps > 1 && p.lap === p.laps)) this._stinger('race_final_lap', { bus: 'ui' }, 0.4, 2.1, 'race_lap'); // brass call, 2.25 s
      else this.play('race_lap', { bus: 'ui' });
    });
    on('racePosition', (p) => {
      if (!p || !p.pos) return;
      const prev = this._racePos;
      this._racePos = p.pos;
      const rs = this.game.systems.race?.state;
      if (!prev || prev === p.pos || (rs && rs !== 'racing')) return;
      this.play(p.pos < prev ? 'race_pos_up' : 'race_pos_down', { bus: 'ui', volume: 0.8 });
    });
    on('raceCheckpoint', () => {
      const now = this.game.time.now;
      if (now - this._lapCueAt < 0.2) return; // race-core emits a checkpoint with every lap: the lap cue wins
      this._cpAt = now;
      this._cpVoice = this.play('race_checkpoint', { bus: 'ui', volume: 0.7 });
    });
    on('raceFinish', (p) => {
      if (this.game.time.now - this._cpAt < 0.3) this._cpVoice.stop(0.03); // the finish line is a checkpoint too
      this._rouletteT = 0;
      const podium = p && p.pos >= 1 && p.pos <= 3;
      this._stinger(podium ? 'race_finish_win' : 'race_finish', { bus: 'ui' }, 0.2, 4.0, 'race_finish'); // brass fanfares, 4-4.2 s
      if (podium) this.play('crowd_cheer', { volume: 0.8, delay: 0.3 });
    });
    const wrongWay = (p) => this._setWrongWay(!!(p && (p.on ?? p.wrongWay ?? true)));
    on('raceWrongWay', wrongWay);
    on('wrongWay', wrongWay);
    on('itemBox', () => this.play('item_box'));
    on('itemRoulette', (p) => {
      if (!this._mine(p)) return; // every racer rolls; only the player's roulette is heard
      if (p && p.seconds > 0) {
        // one event for the whole roll: tick until it ends (or until itemGot)
        this._rouletteT = this._rouletteLen = Math.min(p.seconds, ROULETTE_MAX_S);
        this._rouletteNext = 0;
      } else this.play('item_roulette', { bus: 'ui', volume: 0.7 });
    });
    on('itemGot', (p) => {
      if (!this._mine(p)) return;
      this._rouletteT = 0;
      if (!(p && p.again)) this.playAny(['item_get', 'item_box'], { bus: 'ui' }); // again: charges left after a use
    });
    on('itemUsed', (p) => {
      if (!p) return;
      let cues = null;
      for (const [re, ids] of ITEM_USE_CUES) {
        if (re.test(String(p.item))) {
          cues = ids;
          break;
        }
      }
      cues = cues ? [...cues, 'item_use'] : ['item_use'];
      const pos = this._mine(p) ? null : this._racerPos(p.by);
      if (this._mine(p)) this.playAny(cues, { bus: 'sfx' });
      else if (pos) this.playAny(cues, { bus: 'sfx', x: pos.x, y: pos.y, z: pos.z, refDist: 12, maxDist: 150, volume: 0.8 });
      else this.playAny(cues, { bus: 'sfx', volume: 0.4 });
    });
    on('itemHit', (p) => {
      if (!p) return;
      const onMe = this._isPlayer(p.victim); // no victim named: the event is about the player
      if (p.blocked) {
        if (onMe) this.playAny(['shield_down', 'ui_back']);
        return;
      }
      if (onMe) {
        this._stinger('hit_spin', null, 0.5, 0.8);
        if (/oil|slick|puddle/i.test(String(p.item))) this.play('oil_skid', { delay: 0.05 });
        return;
      }
      if (p.by !== undefined && p.by !== null && this._isPlayer(p.by)) this.playAny(['item_hit_other', 'race_pos_up'], { bus: 'ui', volume: 0.7 });
      const pos = this._racerPos(p.victim);
      if (pos) this.play('hit_spin', { x: pos.x, y: pos.y, z: pos.z, refDist: 12, maxDist: 150, volume: 0.7 });
    });
    // optional events of race-items: the flag (or the victim) says whether the player is concerned
    const aboutMe = (p) => !!p && (typeof p.isPlayer === 'boolean' ? p.isPlayer : this._isPlayer(p.victim));
    on('itemBlocked', (p) => {
      if (aboutMe(p)) this.playAny(['shield_down', 'ui_back']);
    });
    on('itemWarning', (p) => {
      if (aboutMe(p)) this.playAny(['item_warning', 'ui_error'], { bus: 'ui', volume: 0.8 });
    });
    on('itemDodged', (p) => {
      if (aboutMe(p)) this.playAny(['item_dodge', 'nearmiss'], { pitch: 1.5 });
    });
    on('racerBoost', (p) => {
      const pos = p && p.vehicle && p.vehicle.pos;
      if (pos) this.play('boost', { x: pos.x, y: pos.y, z: pos.z, refDist: 10, maxDist: 90, volume: 0.6 });
    });
    on('shield', (p) => this.play(p && p.on === false ? 'shield_down' : 'shield_up'));

    // --- multiplayer
    on('netPlayerJoined', () => this.playAny(['net_join', 'ui_notify'], { bus: 'ui' }));
    on('netPlayerLeft', () => this.playAny(['net_leave', 'ui_back'], { bus: 'ui', volume: 0.7 }));
    on('netChat', () => this.playAny(['net_chat', 'ui_tick'], { bus: 'ui', volume: 0.7 }));
    on('netState', (p) => {
      if (!p || p.state === this._netState) return;
      const prev = this._netState;
      this._netState = p.state;
      if (p.state === 'online') this.playAny(['net_join', 'ui_open'], { bus: 'ui' });
      else if (p.state === 'error') this.play('ui_error', { bus: 'ui' });
      else if (p.state === 'offline' && prev === 'online') this.playAny(['net_leave', 'ui_close'], { bus: 'ui' });
    });
  }

  /** True when a race payload's `by` / `victim` refers to the local player (or is unspecified). */
  _isPlayer(who) {
    if (who === undefined || who === null) return true;
    if (who === 'player' || who === true) return true;
    if (typeof who === 'object') return !!who.isPlayer;
    const net = this.game.systems.net;
    const racers = this.game.systems.race?.racers;
    if (racers) for (let i = 0; i < racers.length; i++) if (racers[i].isPlayer) return racers[i].id === who || racers[i].name === who;
    return net ? net.id === who : false;
  }

  /** True when an item payload was caused by the local player (`isPlayer` flag, else `by`). */
  _mine(p) {
    if (!p) return true;
    return typeof p.isPlayer === 'boolean' ? p.isPlayer : this._isPlayer(p.by);
  }

  /** World position of a racer given the racer object or its id; null when unknown. */
  _racerPos(who) {
    if (who === undefined || who === null) return null;
    let r = who;
    if (typeof who !== 'object') {
      r = null;
      const racers = this.game.systems.race?.racers;
      if (racers) for (let i = 0; i < racers.length; i++) if (racers[i].id === who) r = racers[i];
    }
    const pos = r && r.vehicle && r.vehicle.pos; // (racer.pos is the race position, a number)
    return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
  }

  /** Item roulette: ticks that slow down and fall in pitch towards the reveal. */
  _tickRoulette(dt) {
    this._rouletteT -= dt;
    this._rouletteNext -= dt;
    if (this._rouletteNext > 0 || this._rouletteT <= 0) return;
    const k = 1 - this._rouletteT / this._rouletteLen; // 0 -> 1 over the roll
    this._rouletteNext = 0.07 + 0.11 * k * k;
    this.play('item_roulette', { bus: 'ui', volume: 0.6, pitch: 1.15 - 0.25 * k });
  }

  /** A cue that briefly ducks the music; `fallback` is used when the id is not installed. */
  _stinger(id, opts, depth, hold, fallback) {
    this._lastStinger = this.game.time.now;
    if (this.has(id)) {
      this.play(id, opts);
      this.duck(depth, hold);
    } else if (fallback) this.play(fallback, opts);
    else this._resolve(id);
  }

  _setWrongWay(on) {
    if (on === this._wrongWay) return;
    this._wrongWay = on;
    this._wrongWayT = 0;
  }

  _onHorn(on) {
    if (this._hornLoop) {
      this._hornLoop.stop(0.06);
      this._hornLoop = null;
    }
    if (!on) return;
    const cls = this.game.player?.vehicle?.spec?.class;
    const id = HORN_BY_CLASS[cls] || 'horn_sedan';
    const pick = this.entries.has(id) ? id : this.entries.has('horn_sedan') ? 'horn_sedan' : id;
    this._hornLoop = this.loop(pick, { bus: 'sfx', volume: 1 });
  }

  _onCollision(p) {
    if (!p) return;
    const mass = this.game.player?.vehicle?.spec?.mass || 1400;
    const dv = p.speed !== undefined ? Math.abs(p.speed) : Math.abs(p.impulse || 0) / mass; // m/s
    if (p.other !== 'prop') this.engine.scrape(Math.max(dv, Math.abs(this.game.player?.vehicle?.speed || 0)));
    if (dv < CRASH_SCRAPE_DV) return;
    const now = this.game.time.now;
    if (now - this._lastCrash < CRASH_COOLDOWN_S) return;
    this._lastCrash = now;
    const pos = p.x !== undefined ? { x: p.x, y: p.y, z: p.z, refDist: 14 } : {};
    let id;
    if (dv >= CRASH_HEAVY_DV) {
      id = 'crash_heavy';
      pos.volume = 1;
    } else if (dv >= CRASH_MEDIUM_DV) {
      id = 'crash_medium';
      pos.volume = 0.7 + (0.3 * (dv - CRASH_MEDIUM_DV)) / (CRASH_HEAVY_DV - CRASH_MEDIUM_DV);
    } else {
      id = 'crash_light';
      pos.volume = clamp(0.35 + dv / 8, 0.35, 0.85);
    }
    pos.pitch = 0.94 + Math.random() * 0.12;
    this.playAny([id, 'crash_medium', 'crash_light'], pos);
    const car = p.other === 'traffic' || p.other === 'player' || p.other === 'racer';
    if (dv >= CRASH_HEAVY_DV || (car && dv >= CRASH_MEDIUM_DV + 2)) {
      this.play('glass', { x: pos.x, y: pos.y, z: pos.z, refDist: 14, volume: 0.6, delay: 0.03 });
    }
  }

  stats() {
    let voices = 0;
    for (let i = 0; i < this._voices.length; i++) if (this._voices[i].busy) voices++;
    return {
      state: this.ctx ? this.ctx.state : 'locked',
      entries: this.entries.size,
      ready: this._ready,
      failed: this._failed,
      voices,
      loops: this._loops.length,
      engine: this.engine.character,
      music: this._radio.nowPlaying(),
      station: this.radio.index,
    };
  }
}

export function create(game) {
  return new AudioSystem(game);
}
