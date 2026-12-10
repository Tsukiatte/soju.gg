// Persisted user settings with change notifications.
const KEY = 'vansim.settings.v1';

export const DEFAULTS = {
  quality: 'ps2hd', // 'ps2' | 'ps2hd' | 'native'
  renderHeight: 0, // internal render height in pixels (ps2 = 480, ps2hd = 720, native = window)
  dither: true,
  drawDistance: 1.0, // 0.5 .. 1.5 multiplier on streaming radii
  trafficDensity: 0.5, // 0 .. 1
  tod: 'day', // 'day' | 'sunset' | 'night' | 'overcast' | 'cycle'
  masterVolume: 0.8,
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
  engineVolume: 0.8,
  freeSpawn: true, // every car can be spawned without buying it
  timeProgress: false, // time of day advances on its own
  weather: 'clear', // 'clear' | 'overcast' | 'rain' | 'fog'
  playerName: '',
  radioStation: 0,
};

export class Settings {
  constructor(events) {
    this.events = events;
    this.values = { ...DEFAULTS };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      for (const k of Object.keys(DEFAULTS)) {
        if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) this.values[k] = saved[k];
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
