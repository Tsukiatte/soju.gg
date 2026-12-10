// Music: tracks streamed through HTMLAudioElement -> MediaElementSource -> music bus.
// Decides what plays from the game mode: the menu theme in 'menu', race music while racing,
// otherwise the in-car radio (stations with shuffled playlists, next / prev / off, a static
// burst on station change, persisted in the `radioStation` setting; -1 = off).
//
// createRadio(game, audio) -> { radio, music, update(dt), onManifest(), onContext(ctx),
//                               setHidden(hidden), nowPlaying(), dispose() }
//   radio: { stations:[{id,name,genre,tracks}], index, next(), prev(), off(), set(i), current }
//   music: { play(id), stop(), current }      // play(id) overrides the automatic choice until stop()
//
// Music manifest entries: {kind:'music', station:'menu'|'race'|<station id>, title, artist, ...}.
// Events emitted: radioChanged {index, station}, musicChanged {id, title, artist, station},
// and a silent toast naming the station.

const XFADE_S = 0.6;
const STATIC_LEAD_S = 0.2; // the static burst leads the new station by this much
const RESULTS_MUSIC_DELAY_S = 6; // silence under the finish fanfare before the results music
const TUNE_IN_TAIL_S = 30; // a tuned-in track never starts closer than this to its end
const DRIVING_MODES = new Set(['roam', 'race']);
// the wanted track list must stay the same this long before a deck starts fetching it: a menu -> roam -> race
// hop or a fast run through the stations no longer starts (and then aborts) half-loaded mp3 requests
const SETTLE_S = 0.35;

const STATION_ORDER = ['drive', 'rock', 'lofi', 'funk'];
const STATION_META = {
  drive: { name: 'Seawall FM', genre: 'Electronic' },
  rock: { name: 'North Shore Rock', genre: 'Rock' },
  lofi: { name: 'Raincity Lo-Fi', genre: 'Lo-fi beats' },
  funk: { name: 'Gastown Groove', genre: 'Funk & jazz' },
};

export function createRadio(game, audio) {
  const lists = new Map(); // key -> { key, tracks, order, pos, last }
  const stations = [];
  const decks = []; // two cross-fading players: { el, gain, track, key, tuneIn, gen }
  const warned = new Set();
  let ctx = null;
  let cur = -1; // active deck
  let wantKey; // undefined forces a re-sync
  let playingKey = null;
  let override = null;
  let raceState = 'idle';
  let finishedAt = 0;
  let hidden = false;
  let failStreak = 0;
  let pendingBurst = false;
  let settleKey; // last desiredKey() seen and when it first appeared (performance.now() seconds)
  let settleAt = 0;

  const stationKey = () => (radio.index >= 0 && stations[radio.index] ? 'st:' + stations[radio.index].id : null);

  const radio = {
    stations,
    index: -1,
    next() {
      step(1);
    },
    prev() {
      step(-1);
    },
    off() {
      radio.set(-1);
    },
    /** Select a station by index (-1 = off). */
    set(i, opts) {
      const n = stations.length;
      i = Math.max(-1, Math.min(n - 1, Math.round(Number(i))));
      if (Number.isNaN(i)) i = -1;
      if (i === radio.index) return;
      radio.index = i;
      game.settings.set('radioStation', i);
      const st = stations[i] || null;
      game.events.emit('radioChanged', { index: i, station: st ? { id: st.id, name: st.name, genre: st.genre } : null });
      if (opts && opts.silent) return;
      pendingBurst = true;
      audio.play('radio_static', { bus: 'music', volume: 0.8 });
      game.events.emit('toast', { text: st ? `Radio: ${st.name} (${st.genre})` : 'Radio off', kind: 'info', ms: 1800, silent: true });
    },
    get current() {
      const d = decks[cur];
      const st = stations[radio.index] || null;
      return { station: st, track: d && d.track && playingKey ? { id: d.track.id, title: d.track.title, artist: d.track.artist } : null };
    },
  };

  const music = {
    /** Play one music entry on repeat, overriding menu/race/radio selection until stop(). */
    play(id) {
      const e = audio.entries.get(id);
      if (!e || e.kind !== 'music') {
        if (audio.entries.size > 0 && !warned.has(id)) {
          warned.add(id);
          console.warn(`[audio] unknown music track "${id}"`);
        }
        return;
      }
      override = id;
    },
    stop() {
      override = null;
    },
    get current() {
      const d = decks[cur];
      return d && d.track && playingKey ? d.track.id : null;
    },
  };

  function step(dir) {
    const n = stations.length;
    if (n === 0) return;
    // cycle: off (-1), 0 .. n-1
    let i = radio.index + dir;
    if (i > n - 1) i = -1;
    else if (i < -1) i = n - 1;
    radio.set(i);
  }

  function onManifest() {
    lists.clear();
    stations.length = 0;
    const byStation = new Map();
    for (const e of audio.entries.values()) {
      if (e.kind !== 'music') continue;
      const s = e.station || 'drive';
      if (!byStation.has(s)) byStation.set(s, []);
      byStation.get(s).push(e);
    }
    for (const [s, tracks] of byStation) {
      const key = s === 'menu' || s === 'race' ? s : 'st:' + s;
      lists.set(key, makeList(key, tracks));
      if (key !== s) {
        const meta = STATION_META[s] || { name: s.charAt(0).toUpperCase() + s.slice(1), genre: 'Music' };
        stations.push({ id: s, name: tracks[0].stationName || meta.name, genre: meta.genre, tracks });
      }
    }
    const rank = (id) => {
      const i = STATION_ORDER.indexOf(id);
      return i < 0 ? STATION_ORDER.length : i;
    };
    stations.sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : 1));
    const saved = Number(game.settings.get('radioStation'));
    radio.index = stations.length ? Math.max(-1, Math.min(stations.length - 1, Number.isFinite(saved) ? Math.round(saved) : 0)) : -1;
    wantKey = undefined;
  }

  function makeList(key, tracks) {
    return { key, tracks, order: [], pos: 0, last: -1 };
  }

  function getList(key) {
    let l = lists.get(key);
    if (!l && key.startsWith('id:')) {
      const e = audio.entries.get(key.slice(3));
      if (e) lists.set(key, (l = makeList(key, [e])));
    }
    return l || null;
  }

  function nextIndex(list) {
    const n = list.tracks.length;
    for (let tries = 0; tries < n * 2; tries++) {
      if (list.pos >= list.order.length) {
        const o = list.order;
        o.length = 0;
        for (let i = 0; i < n; i++) o.push(i);
        for (let i = n - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          const tmp = o[i];
          o[i] = o[j];
          o[j] = tmp;
        }
        if (n > 1 && o[0] === list.last) {
          o[0] = o[1];
          o[1] = list.last;
        }
        list.pos = 0;
      }
      const i = list.order[list.pos++];
      if (!list.tracks[i].failed) {
        list.last = i;
        return i;
      }
    }
    return -1;
  }

  function onContext(c) {
    ctx = c;
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = 'auto';
      const d = { el, gain: ctx.createGain(), track: null, key: null, tuneIn: false, gen: 0 };
      d.gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(d.gain);
      d.gain.connect(audio.buses.musicDuck);
      el.addEventListener('ended', () => {
        if (d === decks[cur] && d.key === playingKey) advance();
      });
      el.addEventListener('playing', () => {
        failStreak = 0;
      });
      el.addEventListener('loadedmetadata', () => {
        if (d.tuneIn && Number.isFinite(el.duration) && el.duration > TUNE_IN_TAIL_S * 1.5) {
          el.currentTime = Math.random() * (el.duration - TUNE_IN_TAIL_S);
        }
        d.tuneIn = false;
      });
      el.addEventListener('error', () => {
        const tr = d.track;
        if (!tr || !el.getAttribute('src')) return;
        tr.failed = true;
        if (!warned.has(tr.id)) {
          warned.add(tr.id);
          console.warn(`[audio] missing or unplayable music "${tr.id}" (${tr.file})`);
        }
        failStreak++;
        const list = getList(d.key);
        if (d === decks[cur] && d.key === playingKey && list && failStreak <= list.tracks.length) advance();
      });
      decks.push(d);
    }
    wantKey = undefined;
  }

  function fadeOut(d) {
    const t = ctx.currentTime;
    const gen = ++d.gen;
    d.gain.gain.cancelScheduledValues(t);
    d.gain.gain.setTargetAtTime(0, t, XFADE_S / 3);
    setTimeout(() => {
      if (d.gen === gen) d.el.pause();
    }, XFADE_S * 1000 + 150);
  }

  function startTrack(list, i, tuneIn, lead) {
    if (i < 0) return;
    const track = list.tracks[i];
    cur = (cur + 1) % 2;
    const d = decks[cur];
    d.gen++;
    d.track = track;
    d.key = list.key;
    d.tuneIn = tuneIn;
    d.el.loop = list.tracks.length === 1;
    d.el.src = track.url;
    const t = ctx.currentTime;
    d.gain.gain.cancelScheduledValues(t);
    d.gain.gain.setValueAtTime(0, t);
    d.gain.gain.setTargetAtTime(track.volume, t + lead, XFADE_S / 3);
    if (!hidden) d.el.play().catch(() => {});
    game.events.emit('musicChanged', { id: track.id, title: track.title, artist: track.artist, station: list.key });
  }

  function advance() {
    const list = getList(playingKey);
    if (list) startTrack(list, nextIndex(list), false, 0);
  }

  function switchTo(key) {
    if (cur >= 0 && decks[cur].track) fadeOut(decks[cur]);
    playingKey = key;
    const burst = pendingBurst;
    pendingBurst = false;
    if (!key) return;
    const list = getList(key);
    if (!list || list.tracks.length === 0) return;
    // a radio station is "already on air": join it somewhere in the middle of a track
    startTrack(list, nextIndex(list), key.startsWith('st:'), burst ? STATIC_LEAD_S : 0);
  }

  function desiredKey() {
    if (override) return 'id:' + override;
    const mode = game.mode;
    if (mode === 'menu') return lists.has('menu') ? 'menu' : null;
    if (mode === 'race') {
      const rs = game.systems.race?.state ?? raceState;
      if (rs === 'racing') return lists.has('race') ? 'race' : stationKey();
      if (rs === 'finished') return game.time.now - finishedAt > RESULTS_MUSIC_DELAY_S && lists.has('menu') ? 'menu' : null;
      if (rs === 'intro' || rs === 'countdown') return null; // keep the countdown beeps clear
    }
    return stationKey();
  }

  const offs = [
    game.events.on('raceState', (p) => {
      if (!p) return;
      if (p.state === 'finished' && raceState !== 'finished') finishedAt = game.time.now;
      raceState = p.state;
    }),
    game.events.on('settingsChanged', (p) => {
      if (p && p.key === 'radioStation' && p.value !== radio.index) radio.set(p.value, { silent: true });
    }),
  ];

  return {
    radio,
    music,
    onManifest,
    onContext,
    update() {
      const input = game.input;
      if (input && DRIVING_MODES.has(game.mode)) {
        if (input.pressed('radioNext')) radio.next();
        if (input.pressed('radioPrev')) radio.prev();
      }
      if (!ctx || ctx.state !== 'running') return;
      const key = desiredKey();
      const now = performance.now() / 1000;
      if (key !== settleKey) {
        settleKey = key;
        settleAt = now;
      }
      // switching to silence is immediate; starting a list waits until the choice has settled
      if (key !== wantKey) {
        if (key === null || now - settleAt >= SETTLE_S) {
          wantKey = key;
          switchTo(key);
        } else if (playingKey) {
          // fade the old music out right away while the new choice settles (keep the station-change burst)
          const burst = pendingBurst;
          switchTo(null);
          pendingBurst = burst;
        }
      }
    },
    setHidden(h) {
      hidden = h;
      const d = decks[cur];
      if (!d || !d.track || !playingKey) return;
      if (h) d.el.pause();
      else d.el.play().catch(() => {});
    },
    nowPlaying() {
      return music.current;
    },
    dispose() {
      for (const off of offs) off();
      for (const d of decks) {
        d.el.pause();
        d.el.removeAttribute('src');
      }
    },
  };
}
