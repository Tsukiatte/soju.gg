// Player profile / save data (system 'profile', also game.profile). ARCHITECTURE 6.3.
//
//   profile.name, profile.money, profile.owned (Set carId), profile.currentCar, profile.currentColor
//   profile.stats {distanceKm, topSpeedKmh, bestCombo, nearMisses, crashes, racesWon, playTimeS}
//   profile.discovered (Set landmarkId), profile.raceBest {routeId: {time, pos}}
//   profile.addMoney(n, reason)  profile.spend(n, reason)->bool  profile.buyCar(id)->bool
//   profile.canUse(id)->bool  profile.addStat(k, d)  profile.maxStat(k, v)
//   profile.discover(id)->bool  profile.save()  profile.reset()
//
// Persisted in localStorage 'vansim.profile.v1' (debounced). Emits 'moneyChanged' and 'carPurchased'.
// The profile itself tracks playTimeS, distanceKm and topSpeedKmh from the player vehicle; every other
// stat is reported by its owner through addStat / maxStat.

const KEY = 'vansim.profile.v1';
const START_MONEY = 25000;
const SAVE_DEBOUNCE_S = 1.5; // after a discrete change (money, purchase, discovery)
const SAVE_INTERVAL_S = 20; // while only the continuous stats (time, distance) change
const MAX_NAME = 16;
const MAX_PLAUSIBLE_KMH = 600;
const STAT_KEYS = ['distanceKm', 'topSpeedKmh', 'bestCombo', 'nearMisses', 'crashes', 'racesWon', 'playTimeS'];

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strList = (v) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string' && s.length < 64) : []);

export function cleanName(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

function readStorage() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null; // corrupt or unavailable storage: start fresh
  }
}

export function create(game) {
  const { events, settings } = game;
  settings.define('freeSpawn', true);
  settings.define('playerName', '');

  let name = '';
  let cars = null; // src/vehicle/cars/index.js once it could be imported
  let hardDirty = 0; // seconds until a debounced save, 0 = none pending
  let softTimer = 0;
  let softDirty = false;

  const profile = {
    money: START_MONEY,
    owned: new Set(),
    currentCar: null,
    currentColor: null,
    stats: {},
    discovered: new Set(),
    raceBest: {},

    addMoney(n, reason = '') {
      n = Math.round(num(n));
      if (!n) return;
      const before = profile.money;
      profile.money = Math.max(0, before + n);
      events.emit('moneyChanged', { money: profile.money, delta: profile.money - before, reason });
      touch();
    },
    spend(n, reason = '') {
      n = Math.round(num(n));
      if (n < 0 || n > profile.money) return false;
      if (n > 0) {
        profile.money -= n;
        events.emit('moneyChanged', { money: profile.money, delta: -n, reason });
        touch();
      }
      return true;
    },
    /** Buy a car at its list price. true when it is owned afterwards. */
    buyCar(id) {
      if (profile.owned.has(id)) return true;
      const spec = cars?.getCar?.(id) ?? cars?.CARS?.find((c) => c.id === id);
      if (!spec) {
        console.warn(`[profile] buyCar: unknown car "${id}"`);
        return false;
      }
      if (!profile.spend(num(spec.price), 'car')) return false;
      profile.owned.add(id);
      events.emit('carPurchased', { carId: id });
      profile.save();
      return true;
    },
    canUse(id) {
      return profile.owned.has(id) || !!settings.get('freeSpawn');
    },
    addStat(k, d = 1) {
      profile.stats[k] = num(profile.stats[k]) + num(d);
      touch();
    },
    maxStat(k, v) {
      if (num(v) > num(profile.stats[k])) {
        profile.stats[k] = v;
        touch();
      }
    },
    /** Mark a landmark as discovered. true when it was new. */
    discover(id) {
      if (profile.discovered.has(id)) return false;
      profile.discovered.add(id);
      touch();
      return true;
    },
    save() {
      hardDirty = 0;
      softDirty = false;
      softTimer = 0;
      try {
        localStorage.setItem(KEY, JSON.stringify({
          v: 1,
          name,
          money: profile.money,
          owned: [...profile.owned],
          currentCar: profile.currentCar,
          currentColor: profile.currentColor,
          stats: profile.stats,
          discovered: [...profile.discovered],
          raceBest: profile.raceBest,
        }));
      } catch {
        /* storage full or unavailable: keep playing with the in-memory profile */
      }
    },
    /** Wipe the save (options > Game > Reset save). */
    reset() {
      const delta = START_MONEY - profile.money;
      load(null);
      grantStarter();
      profile.save();
      events.emit('moneyChanged', { money: profile.money, delta, reason: 'reset' });
    },

    async init() {
      load(readStorage());
      try {
        cars = await import('../vehicle/cars/index.js');
      } catch {
        cars = null; // roster not available (yet): the starter car is granted on a later boot
      }
      grantStarter();
      events.on('carChanged', onCarChanged);
      events.on('settingsChanged', onSetting);
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', flush);
    },
    update(dt) {
      if (!game.paused && (game.mode === 'roam' || game.mode === 'race')) {
        const st = profile.stats;
        st.playTimeS += dt;
        const v = game.player && game.player.vehicle;
        if (v) {
          const kmh = Math.abs(v.speed) * 3.6;
          if (kmh < MAX_PLAUSIBLE_KMH) {
            st.distanceKm += (kmh * dt) / 3600;
            if (kmh > st.topSpeedKmh) st.topSpeedKmh = kmh;
          }
        }
        softDirty = true;
      }
      if (hardDirty > 0) {
        hardDirty -= dt;
        if (hardDirty <= 0) profile.save();
      } else if (softDirty) {
        softTimer += dt;
        if (softTimer >= SAVE_INTERVAL_S) profile.save();
      }
    },
    dispose() {
      flush();
      events.off('carChanged', onCarChanged);
      events.off('settingsChanged', onSetting);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    },
  };
  // `name` is the display name; kept in sync with the 'playerName' setting (options, multiplayer).
  Object.defineProperty(profile, 'name', {
    enumerable: true,
    get: () => name,
    set(v) {
      const n = cleanName(v);
      if (!n || n === name) return;
      name = n;
      if (settings.get('playerName') !== n) settings.set('playerName', n);
      touch();
    },
  });

  function touch() {
    if (hardDirty <= 0) hardDirty = SAVE_DEBOUNCE_S;
  }
  function flush() {
    if (hardDirty > 0 || softDirty) profile.save();
  }

  /** Fill the profile from a parsed save, tolerating missing or mistyped fields. */
  function load(s) {
    s = s || {};
    profile.money = Math.max(0, Math.round(num(s.money, START_MONEY)));
    profile.owned = new Set(strList(s.owned));
    profile.currentCar = typeof s.currentCar === 'string' ? s.currentCar : null;
    profile.currentColor = typeof s.currentColor === 'string' || typeof s.currentColor === 'number' ? s.currentColor : null;
    profile.discovered = new Set(strList(s.discovered));
    const st = {};
    for (const k of STAT_KEYS) st[k] = Math.max(0, num(s.stats && s.stats[k]));
    if (s.stats && typeof s.stats === 'object') {
      for (const k of Object.keys(s.stats)) if (!(k in st) && Number.isFinite(s.stats[k])) st[k] = s.stats[k];
    }
    profile.stats = st;
    const rb = {};
    if (s.raceBest && typeof s.raceBest === 'object') {
      for (const id of Object.keys(s.raceBest)) {
        const r = s.raceBest[id];
        if (r && Number.isFinite(r.time)) rb[id] = { time: r.time, pos: num(r.pos, 0) };
      }
    }
    profile.raceBest = rb;
    name = cleanName(settings.get('playerName')) || cleanName(s.name) || 'Driver ' + (100 + Math.floor(Math.random() * 900));
    if (settings.get('playerName') !== name) settings.set('playerName', name);
  }

  /** New profiles own a starter car (Civic if available, else the cheapest of the roster) and sit in it. */
  function grantStarter() {
    const list = cars?.CARS;
    if (!Array.isArray(list) || list.length === 0) return;
    if (profile.owned.size === 0) {
      let cheapest = list[0];
      for (const c of list) if (num(c.price, Infinity) < num(cheapest.price, Infinity)) cheapest = c;
      // Starter car: a Civic when the roster has one (a friendlier first drive than the kei truck), else the cheapest.
      const civics = list.filter((c) => /civic/i.test(c.id));
      if (civics.length) cheapest = civics.reduce((a, b) => (num(b.price, Infinity) < num(a.price, Infinity) ? b : a));
      profile.owned.add(cheapest.id);
      if (!profile.currentCar) {
        profile.currentCar = cheapest.id;
        profile.currentColor = cheapest.colors?.[0]?.hex ?? null;
      }
      touch();
    }
  }

  function onCarChanged(p) {
    if (!p || typeof p.carId !== 'string') return;
    if (profile.currentCar === p.carId && profile.currentColor === p.color) return;
    profile.currentCar = p.carId;
    if (p.color != null) profile.currentColor = p.color;
    touch();
  }
  function onSetting(p) {
    if (p && p.key === 'playerName') profile.name = p.value;
  }

  for (const k of STAT_KEYS) profile.stats[k] = 0;
  game.profile = profile;
  return profile;
}
