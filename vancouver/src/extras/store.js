// Persistence for the extras system (postcards album, achievements, career counters).
//
// The profile (src/core/profile.js) only persists its own fields and numeric stats, so extras keeps
// two small keys of its own and wipes them when the profile is reset (moneyChanged reason 'reset'):
//   'vansim.extras.v1'    {v, ach: {id: unlockMs}, found: {landmarkId: discoveredMs}, c: {counter: n}, munis: [name]}
//   'vansim.postcards.v1' {landmarkId: 'data:image/jpeg;base64,...'}   thumbnails, bounded (see MAX_*)
//
//   const store = createStore(game)
//   store.data                       the parsed state above (mutate, then store.touch())
//   store.thumb(id) / store.setThumb(id, dataUrl) -> bool
//   store.touch()  store.flush()  store.reset()  store.onReset(fn)
const KEY = 'vansim.extras.v1';
const THUMB_KEY = 'vansim.postcards.v1';
const SAVE_DELAY_S = 1.2;
const MAX_THUMB_CHARS = 40000; // ~30 KB of JPEG per postcard
const MAX_THUMB_TOTAL = 2200000; // ~1.6 MB for the whole album (70 cards average well under this)

function read(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn('[extras] could not save', key, err && err.name);
    return false;
  }
}

const finiteMap = (o) => {
  const out = {};
  if (o && typeof o === 'object') for (const k of Object.keys(o)) if (Number.isFinite(o[k])) out[k] = o[k];
  return out;
};

function clean(s) {
  s = s || {};
  return {
    v: 1,
    ach: finiteMap(s.ach),
    found: finiteMap(s.found),
    c: finiteMap(s.c),
    munis: Array.isArray(s.munis) ? s.munis.filter((m) => typeof m === 'string' && m.length < 64).slice(0, 64) : [],
  };
}

export function createStore(game) {
  let data = clean(read(KEY));
  let thumbs = read(THUMB_KEY) || {};
  for (const k of Object.keys(thumbs)) if (typeof thumbs[k] !== 'string' || !thumbs[k].startsWith('data:image/')) delete thumbs[k];
  let dirty = 0;
  const resetFns = [];

  const store = {
    get data() {
      return data;
    },
    thumb: (id) => thumbs[id] || null,
    thumbCount: () => Object.keys(thumbs).length,
    setThumb(id, url) {
      if (typeof url !== 'string' || url.length > MAX_THUMB_CHARS) return false;
      let total = url.length;
      for (const k in thumbs) if (k !== id) total += thumbs[k].length;
      if (total > MAX_THUMB_TOTAL) return false;
      thumbs[id] = url;
      if (!write(THUMB_KEY, thumbs)) {
        delete thumbs[id];
        return false;
      }
      return true;
    },
    touch() {
      if (dirty <= 0) dirty = SAVE_DELAY_S;
    },
    flush() {
      dirty = 0;
      write(KEY, data);
    },
    reset() {
      data = clean(null);
      thumbs = {};
      write(KEY, data);
      try {
        localStorage.removeItem(THUMB_KEY);
      } catch {
        /* storage unavailable */
      }
      for (const fn of resetFns) fn();
    },
    onReset(fn) {
      resetFns.push(fn);
    },
    update(dt) {
      if (dirty > 0 && (dirty -= dt) <= 0) store.flush();
    },
  };
  game.events.on('moneyChanged', (p) => {
    if (p && p.reason === 'reset') store.reset();
  });
  const flush = () => dirty > 0 && store.flush();
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
  store.dispose = () => {
    flush();
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', flush);
  };
  return store;
}
