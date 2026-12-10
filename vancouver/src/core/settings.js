// Persisted user settings with change notifications.
const KEY = 'vansim.settings.v1';

export const DEFAULTS = {
  quality: 'ps2hd', // 'ps2' | 'ps2hd' | 'native'
  renderHeight: 0, // internal render height in pixels (ps2 = 480, ps2hd = 720, native = window)
  dither: true,
  drawDistance: 1.0, // 0.5 .. 1.5 multiplier on streaming radii
  trafficDensity: 0.5, // 0 .. 1 (legacy; trafficLevel drives the traffic)
  trafficLevel: 'swimmable', // 'light' | 'realistic' | 'heavy' | 'swimmable'
  tod: 'day', // 'day' | 'sunset' | 'night' | 'overcast' | 'cycle'
  masterVolume: 0.8,
  // Former bus trims of src/audio/audio.js folded into the defaults (sliders are squared into bus gain):
  // engine 0.88^2 = 0.8^2 x 1.2 (+1.6 dB, docs/status/audio-pass2.md). Music back at 0.5: measured on Highway 99
  // (tools/audio/mix_hwy99.mjs) the 0.7 trim left the radio 7-8 dB under the engine above 100 km/h.
  musicVolume: 0.5,
  sfxVolume: 0.9,
  cameraMode: 'chase',
  units: 'kmh',
  steerAssist: 0.6, // 0 .. 1 stability/countersteer help
  autoGearbox: true,
  showMinimap: true,
  fov: 62,
  showFps: false,
  motionBlur: true, // subtle speed trails (frame feedback)
  speedFx: 'full', // 'full' | 'reduced' | 'off': speed FOV, camera shake, radial blur, wind streaks
  engineVolume: 0.88,
  freeSpawn: true, // every car can be spawned without buying it
  timeProgress: false, // time of day advances on its own
  weather: 'clear', // 'clear' | 'overcast' | 'rain' | 'fog'
  playerName: '',
  plateRegistered: false, // true once the driver picked a plate name (src/ui/screens/register.js)
  radioStation: 0,
  audioMix: 2, // version of the volume defaults; older saves are migrated once (see MIX_MIGRATE)
};

// Saves written before audioMix 2 hold an engine slider meant for the old x1.2 bus trim (squared into gain,
// hence the square root). Music had a x0.7 trim that is dropped on purpose (see musicVolume).
const MIX_MIGRATE = { engineVolume: Math.sqrt(1.2) };

export class Settings {
  constructor(events) {
    this.events = events;
    this.values = { ...DEFAULTS };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      for (const k of Object.keys(DEFAULTS)) {
        if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) this.values[k] = saved[k];
      }
      if (saved.audioMix !== DEFAULTS.audioMix) {
        for (const k in MIX_MIGRATE) {
          if (typeof saved[k] === 'number') this.values[k] = Math.min(1, Math.max(0, saved[k] * MIX_MIGRATE[k]));
        }
        this.values.audioMix = DEFAULTS.audioMix;
      }
    } catch {
      /* ignore corrupt storage */
    }
  }
  get(key) {
    return this.values[key];
  }
  /**
   * Declare an extra setting owned by a system (call in its create()/init()). Keeps a saved
   * value of the right type if there is one. Returns the current value.
   */
  define(key, defaultValue) {
    if (!(key in DEFAULTS)) DEFAULTS[key] = defaultValue;
    if (!(key in this.values)) {
      this.values[key] = defaultValue;
      try {
        const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
        if (key in saved && typeof saved[key] === typeof defaultValue) this.values[key] = saved[key];
      } catch {
        /* ignore */
      }
    }
    return this.values[key];
  }
  /** Set a value. persist=false for URL overrides that should not stick. */
  set(key, value, persist = true) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    if (persist) this.save();
    this.events?.emit('settingsChanged', { key, value });
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* storage may be unavailable */
    }
  }
  reset() {
    for (const k of Object.keys(DEFAULTS)) this.set(k, DEFAULTS[k], false);
    this.save();
  }
}

/** Generic small JSON save slots (progress, best times, last position...). */
export const storage = {
  get(name, fallback = null) {
    try {
      const v = localStorage.getItem('vansim.' + name);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem('vansim.' + name, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
};
