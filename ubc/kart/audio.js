// Sound comes from the recorded samples in kart/sfx/ (manifest.json lists them: engine, tyre and ambience loops, race and
// UI one-shots, horns, later music). Every sound also has a synthesized version below, used while a sample is still
// loading or when its file is missing, so the game is never silent. Nothing is sampled from any game or product.
// UI cues follow the usual guidance for interface sound: under ~150 ms, sine/triangle bodies, fast attack,
// no low end, one shared key (D major pentatonic) so every cue belongs to the same family.
let ctx = null, master, sfxBus, uiBus, musicBus, engBus, ambBus, duckG, noiseBuf, eng = null, music = null;
const vol = { master: 0.8, sfx: 0.9, ui: 0.7, music: 0.45 };
const PENTA = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.5, 1480, 1760];
const now = () => ctx.currentTime;

export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -7; comp.knee.value = 6; comp.ratio.value = 10; comp.attack.value = 0.003; comp.release.value = 0.15; // a light limiter on the whole mix
  master = ctx.createGain(); master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); uiBus = ctx.createGain(); musicBus = ctx.createGain(); engBus = ctx.createGain(); ambBus = ctx.createGain(); duckG = ctx.createGain();
  for (const b of [sfxBus, uiBus, engBus, ambBus, duckG]) b.connect(master); musicBus.connect(duckG); // music goes through duckG so big moments can push it down
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVol(); loadManifest(true); return true;
}
function applyVol() { if (!ctx) return; master.gain.value = vol.master; sfxBus.gain.value = vol.sfx; uiBus.gain.value = vol.ui; musicBus.gain.value = vol.music * 0.5; engBus.gain.value = vol.sfx * 0.55; ambBus.gain.value = vol.sfx * 0.6; }
export function setVolume(v) { Object.assign(vol, v); applyVol(); }
export const ready = () => !!ctx && ctx.state === 'running';

// ---------- samples ----------
const SFX_URL = new URL('./sfx/', import.meta.url), clamp01 = (v) => Math.max(0, Math.min(1, v)), HP = Math.PI / 2;
let manifest = null, manifestBad = false, manifestAt = -1e9; const bufs = new Map(), loopBufs = new Map(), lastVar = new Map();
const IMPACT = new Set(['hit', 'bump', 'kart', 'block', 'bounce', 'splash']); // these also vary +-1.5 dB
// The mix. Each take is measured when it is decoded (level of the part that is played, peak, where the sound really starts)
// and brought to the level its key asks for here, in dBFS RMS before the bus fader. So a re-recorded take lands at the same
// loudness without touching this table. Defaults: race sounds -20, UI -22, horns -19.
const LVL = {
  hit: -17, kart: -17, bump: -19, block: -21, bounce: -20, splash: -16, storm: -15, boost: -18.5, pad: -18, mini: -23, charge: -23, hop: -25,
  count: -19, go: -18, lap: -18, final: -17, finish: -15, best: -17, lose: -19, confetti: -20, posUp: -21, posDown: -21, wrong: -20, warn: -19,
  box: -20, roul: -26, got: -19, throw: -20, drop: -23, shield: -19, lock: -20, horn2: -18, whoa: -20.5, slip: -24, carhorn: -20, stall: -18, eng_start: -23, eng_rev: -20,
  o_slide: -23.5, o_duck: -21, o_choir: -20,
  ui_hover: -33, ui_tick: -23, ui_slider: -29, ui_click: -19, ui_tab: -23, ui_back: -24, ui_open: -24, ui_close: -24, ui_queue: -23, ui_equip: -22, ui_confirm: -22, ui_error: -22,
  ui_coin: -18, ui_claim: -21, ui_purchase: -21, ui_mission: -20, ui_levelup: -19, ui_rankup: -19, ui_rankdown: -20, ui_landmark: -21, ui_match: -19, ui_reveal: -20,
};
const lvlOf = (k) => LVL[k] ?? (k.startsWith('ui_') ? -22 : k.startsWith('o_') ? -19 : -20);
// Which part of a take is played: [where to start, longest it may run (s), fade-out (s)]. 'on' starts where the sound first
// rises out of the lead-in; 'hot' starts at the attack of its loudest moment (impacts recorded with a wind-up or as a run of knocks).
const CUT = {
  hit: ['hot', 1.5, 0.6], bump: ['hot', 0.4, 0.18], kart: ['hot', 0.55, 0.22], splash: ['hot', 1.7, 0.7], hop: ['on', 0.32, 0.16], slip: ['on', 1.6, 0.5], storm: ['on', 3, 0.8],
  stall: ['on', 2.2, 0.6], eng_start: ['on', 2.4, 0.8], eng_rev: ['on', 1.6, 0.5], horn2: ['on', 1.6, 0.4], carhorn: ['on', 1, 0.25], lock: ['on', 1, 0.2], wrong: ['on', 0.8, 0.15], block: ['on', 1, 0.4],
  o_ferry: ['on', 1.9, 0.5], o_tune: ['on', 1.2, 0.12], o_air: ['on', 1.3, 0.25], o_choir: ['on', 1.6, 0.4], o_slide: ['on', 2.45, 0.1],
};
const CUT_DEF = ['on', 3.2, 0.4];
function measure(b, key) {
  const [mode, max, fade] = CUT[key] || CUT_DEF, d = b.getChannelData(0), sr = b.sampleRate, F = Math.floor(sr * 0.01), n = Math.floor(d.length / F), fr = new Float32Array(n); let mx = 0;
  for (let i = 0; i < n; i++) { let a = 0; for (let j = i * F, e = j + F; j < e; j++) a += d[j] * d[j]; fr[i] = a / F; if (fr[i] > mx) mx = fr[i]; }
  if (!n || mx <= 0) return { off: 0, max: b.duration, fade, rms: 0.1, peak: 1 };
  let i0 = 0;
  if (mode === 'hot') { let im = 0, best = 0; for (let i = 0; i < n; i++) { let a = 0; for (let j = i; j < Math.min(n, i + 5); j++) a += fr[j]; if (a > best) { best = a; im = i; } } i0 = im; while (i0 > 0 && i0 > im - 20 && fr[i0 - 1] > mx * 0.06) i0--; }
  else while (i0 < n - 1 && fr[i0] < mx * 0.01) i0++;
  const off = Math.max(0, i0 * 0.01 - 0.012), end = Math.min(n, Math.ceil((off + max) / 0.01)); let a = 0, c = 0, pk = 0;
  for (let i = Math.floor(off / 0.01); i < end; i++) if (fr[i] >= mx * 0.01) { a += fr[i]; c++; }
  for (let j = Math.floor(off * sr), e = Math.min(d.length, Math.floor((off + max) * sr)); j < e; j++) { const v = Math.abs(d[j]); if (v > pk) pk = v; }
  return { off, max: Math.min(max, b.duration - off), cut: off + max < b.duration - 0.03, fade, rms: Math.sqrt(a / Math.max(1, c)) || 0.1, peak: pk || 1 };
}
const lastAt = new Map();
const DUCK = { finish: 3, final: 2, storm: 2.5, lose: 2.5 }; // seconds the music is held down under these
const pri = (k) => k === 'music_menu' ? 0.5 : k.startsWith('music_') ? 5 : k.startsWith('ui_') ? 0 : k.startsWith('eng_') || k.startsWith('tyre_') || k === 'wind' ? 1 : k.startsWith('amb_') ? 3 : k.startsWith('o_') ? 4 : 2;
// the manifest is re-read now and then: files may be added while the game is open
function loadManifest(force) {
  if (!ctx) return; const t = performance.now(); if (!force && t - manifestAt < 30000) return; manifestAt = t;
  fetch(new URL('manifest.json', SFX_URL), { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((m) => { if (m && typeof m === 'object') { manifest = m; manifestBad = false; preload(); } else manifestBad = true; musicRetry(); }).catch(() => { manifestBad = true; musicRetry(); /* no samples: synth only */ });
}
function fetchBuf(file) {
  let e = bufs.get(file); if (e) return e.p; e = { buf: null, bad: false, at: performance.now() }; bufs.set(file, e);
  e.p = fetch(new URL(file, SFX_URL)).then((r) => { if (!r.ok) throw new Error(file); return r.arrayBuffer(); }).then((ab) => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej))).then((b) => { e.buf = b; return b; }).catch(() => { e.bad = true; return null; });
  return e.p;
}
// everything is fetched in the background, UI and engine first, the music last, four at a time, so the race set is in before the countdown ends
function preload() { if (!manifest) return; const files = Object.keys(manifest).filter((k) => !LOW_MEM || !k.startsWith('music_') || k === 'music_menu').sort((a, b) => pri(a) - pri(b)).flatMap((k) => manifest[k].files || []).filter((x) => !bufs.has(x)); let i = 0; const next = () => { if (i < files.length) fetchBuf(files[i++]).then(next); }; for (let c = 0; c < 4; c++) next(); }
// decoded variants of a key, or null if none is ready yet (asking starts the download; a failed file is retried after 30 s)
function variants(key) { const m = manifest && manifest[key]; if (!m || !m.files) return null; const out = []; for (const x of m.files) { const e = bufs.get(x); if (!e) fetchBuf(x); else if (e.buf) out.push(e.buf); else if (e.bad && performance.now() - e.at > 30000) bufs.delete(x); } return out.length ? out : null; }
export const hasSample = (key) => !!variants(key);
export const debug = () => ({ ctx, master, engBus, sfxBus, uiBus, ambBus, musicBus, duckG, eng, music }); // for tests in the console (window.__kart.A.debug())
export function sampleStatus() { const keys = manifest ? Object.keys(manifest) : []; return { manifest: !!manifest, keys: keys.length, ready: keys.filter((k) => (manifest[k].files || []).some((x) => bufs.get(x)?.buf)).length, failed: [...bufs].filter(([, e]) => e.bad).map(([x]) => x) }; }
// a seamless loop from a decoded file: the mp3 padding is trimmed off both ends and the tail is cross-faded into the head
function loopBuf(key) {
  let l = loopBufs.get(key); if (l) return l; const v = variants(key); if (!v) return null; const src = v[0], sr = src.sampleRate, a = Math.floor(sr * 0.06), n = src.length - a - Math.floor(sr * 0.08), X = Math.min(Math.floor(sr * 0.35), n >> 2), len = n - X; if (len < sr * 0.5) return null;
  l = ctx.createBuffer(src.numberOfChannels, len, sr);
  for (let c = 0; c < src.numberOfChannels; c++) { const d = src.getChannelData(c), o = l.getChannelData(c); for (let i = 0; i < len; i++) o[i] = d[a + i]; for (let i = 0; i < X; i++) { const u = i / X; o[i] = d[a + i] * Math.sin(u * HP) + d[a + len + i] * Math.cos(u * HP); } }
  loopBufs.set(key, l); return l;
}
function mkLoop(key, bus) { const b = loopBuf(key); if (!b) return null; const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.loop = true; g.gain.value = 0; src.connect(g); g.connect(bus); src.start(0, Math.random() * b.duration); return { s: src, g, key }; }
const endLoop = (l, tc = 0.08) => { if (!l) return; l.g.gain.setTargetAtTime(0, now(), tc); setTimeout(() => { try { l.s.stop(); } catch { /* already stopped */ } }, tc * 6000 + 100); };
// one-shot: a random variant (never the one just played), +-5 % pitch, impacts +-1.5 dB. Returns false if no sample is ready.
function play(key, { bus = sfxBus, gain = 1, rate = 1, t = 0 } = {}) {
  const v = variants(key); if (!v) return false; let i = Math.random() * v.length | 0; if (v.length > 1 && i === lastVar.get(key)) i = (i + 1 + (Math.random() * (v.length - 1) | 0)) % v.length; lastVar.set(key, i);
  const pn = performance.now(); if (pn - (lastAt.get(key) || 0) < 45) return true; lastAt.set(key, pn); // the same sound twice in one frame is one sound
  const b = v[i], m = b.m || (b.m = measure(b, key)), r = rate * (0.95 + Math.random() * 0.1), t0 = now() + t;
  const G = gain * Math.min(4, 1 / m.peak, Math.pow(10, lvlOf(key) / 20) / m.rms) * (IMPACT.has(key) ? Math.pow(10, (Math.random() * 3 - 1.5) / 20) : 1);
  const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.playbackRate.value = r; g.gain.value = G; src.connect(g); g.connect(bus); src.start(t0, m.off);
  if (m.cut) { const len = m.max / r; g.gain.setValueAtTime(G, t0 + len - m.fade / r); g.gain.linearRampToValueAtTime(0, t0 + len); src.stop(t0 + len + 0.02); }
  return true;
}
// music drops about 4.5 dB under the big moments and comes back over roughly 0.6 s
function duck(hold = 2) { if (!duckG) return; const t = now(); duckG.gain.cancelScheduledValues(t); duckG.gain.setTargetAtTime(0.6, t, 0.04); duckG.gain.setTargetAtTime(1, t + hold, 0.2); }

// ---------- building blocks ----------
function tone({ f = 440, f2, type = 'sine', t = 0, dur = 0.1, v = 0.2, a = 0.004, bus = sfxBus, curve = 'exp', detune = 0, lp }) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t0 = now() + t;
  o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur); o.detune.value = detune;
  g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + a);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); else { g.gain.setValueAtTime(v, t0 + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t0 + dur); }
  let out = g; if (lp) { const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; g.connect(fl); out = fl; }
  o.connect(g); out.connect(bus); o.start(t0); o.stop(t0 + dur + 0.03);
}
function noise({ t = 0, dur = 0.1, v = 0.2, type = 'bandpass', f = 2000, f2, q = 1, a = 0.003, bus = sfxBus }) {
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(), t0 = now() + t;
  s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t0); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl); fl.connect(g); g.connect(bus); s.start(t0, Math.random()); s.stop(t0 + dur + 0.03);
}
// soft mallet-ish note: sine body + quiet octave partial
const pluck = (f, t = 0, v = 0.16, dur = 0.16, bus = uiBus) => { tone({ f, t, dur, v, bus, type: 'sine' }); tone({ f: f * 2.01, t, dur: dur * 0.5, v: v * 0.28, bus, type: 'triangle' }); };
const bell = (f, t = 0, v = 0.14, dur = 0.5, bus = sfxBus) => { tone({ f, t, dur, v, bus }); tone({ f: f * 2.76, t, dur: dur * 0.6, v: v * 0.35, bus }); tone({ f: f * 5.4, t, dur: dur * 0.25, v: v * 0.15, bus }); };
const seq = (notes, step, fn) => notes.forEach((n, i) => n != null && fn(PENTA[n], i * step, i));

// ---------- UI ----------
const UI = {
  hover: () => { tone({ f: 2100, f2: 2500, dur: 0.028, v: 0.035, bus: uiBus, type: 'sine' }); },
  click: () => { tone({ f: 720, f2: 520, dur: 0.055, v: 0.16, bus: uiBus, type: 'triangle' }); noise({ dur: 0.012, v: 0.06, f: 4200, q: 0.8, bus: uiBus }); },
  tab: () => { tone({ f: 540, f2: 600, dur: 0.05, v: 0.13, bus: uiBus, type: 'triangle' }); tone({ f: 1620, dur: 0.03, v: 0.03, bus: uiBus }); },
  confirm: () => { pluck(PENTA[5], 0, 0.15, 0.13); pluck(PENTA[8], 0.07, 0.17, 0.2); },
  back: () => { pluck(PENTA[5], 0, 0.12, 0.1); pluck(PENTA[2], 0.06, 0.12, 0.16); },
  toggleOn: () => { tone({ f: 520, f2: 880, dur: 0.07, v: 0.14, bus: uiBus, type: 'sine' }); },
  toggleOff: () => { tone({ f: 760, f2: 440, dur: 0.07, v: 0.13, bus: uiBus, type: 'sine' }); },
  slider: () => { tone({ f: 900, dur: 0.02, v: 0.05, bus: uiBus, type: 'triangle' }); },
  error: () => { tone({ f: 196, dur: 0.09, v: 0.16, bus: uiBus, type: 'triangle' }); tone({ f: 185, t: 0.1, dur: 0.13, v: 0.16, bus: uiBus, type: 'triangle' }); },
  open: () => { noise({ dur: 0.16, v: 0.05, f: 900, f2: 3800, q: 0.7, bus: uiBus }); pluck(PENTA[4], 0.02, 0.1, 0.14); },
  close: () => { noise({ dur: 0.13, v: 0.045, f: 3200, f2: 800, q: 0.7, bus: uiBus }); },
  equip: () => { noise({ dur: 0.02, v: 0.09, f: 3000, bus: uiBus }); pluck(PENTA[4], 0.02, 0.15, 0.1); pluck(PENTA[7], 0.08, 0.15, 0.18); },
  purchase: () => { seq([5, 7, 8, 10], 0.055, (f, t) => pluck(f, t, 0.15, 0.2)); bell(PENTA[12], 0.24, 0.07, 0.6, uiBus); noise({ t: 0.22, dur: 0.3, v: 0.03, type: 'highpass', f: 6000, bus: uiBus }); },
  coin: () => { tone({ f: 1318, dur: 0.05, v: 0.1, bus: uiBus, type: 'square', lp: 4000 }); tone({ f: 1760, t: 0.05, dur: 0.16, v: 0.1, bus: uiBus, type: 'square', lp: 4000 }); },
  tick: (i = 0) => { tone({ f: 700 + Math.min(i, 30) * 28, dur: 0.03, v: 0.07, bus: uiBus, type: 'triangle' }); },
  claim: () => { seq([4, 7, 9], 0.06, (f, t) => pluck(f, t, 0.15, 0.2)); },
  mission: () => { bell(PENTA[7], 0, 0.11, 0.5, uiBus); bell(PENTA[9], 0.12, 0.11, 0.7, uiBus); },
  levelup: () => { seq([3, 5, 7, 8, 10, 12], 0.07, (f, t) => pluck(f, t, 0.16, 0.26)); bell(PENTA[12], 0.45, 0.1, 1.0, uiBus); },
  rankup: () => { seq([3, 5, 8, null, 5, 8, 10], 0.09, (f, t) => { tone({ f, t, dur: 0.22, v: 0.11, bus: uiBus, type: 'sawtooth', lp: 2600 }); tone({ f: f * 1.5, t, dur: 0.22, v: 0.06, bus: uiBus, type: 'triangle' }); }); bell(PENTA[10], 0.62, 0.13, 1.4, uiBus); noise({ t: 0.6, dur: 0.9, v: 0.035, type: 'highpass', f: 7000, bus: uiBus }); },
  rankdown: () => { seq([7, 5, 3, 1], 0.11, (f, t) => tone({ f: f * 0.5, t, dur: 0.24, v: 0.13, bus: uiBus, type: 'triangle' })); },
  landmark: () => { bell(PENTA[6], 0, 0.06, 0.5, uiBus); bell(PENTA[9], 0.09, 0.05, 0.7, uiBus); }, // soft two-note "sightseeing" chime
  queue: () => { pluck(PENTA[3], 0, 0.1, 0.25); pluck(PENTA[5], 0.25, 0.1, 0.25); },
  match: () => { seq([5, 8, 10, 12], 0.08, (f, t) => bell(f, t, 0.1, 0.5, uiBus)); },
  reveal: (tier = 0) => { // 0 common .. 3 legendary: longer riser and fuller chord for rarer drops
    const d = 0.35 + tier * 0.18; noise({ dur: d, v: 0.05 + tier * 0.015, f: 500, f2: 5000 + tier * 1500, q: 1.2, a: d * 0.8, bus: uiBus });
    tone({ f: 220, f2: 880 + tier * 220, dur: d, v: 0.07, a: d * 0.8, bus: uiBus, type: 'sawtooth', lp: 1800 });
    const chord = [[5, 8], [5, 8, 10], [5, 8, 10, 12], [3, 5, 8, 10, 12, 13]][tier];
    chord.forEach((n, i) => bell(PENTA[n], d + i * 0.035, 0.1, 0.7 + tier * 0.35, uiBus));
    if (tier >= 2) noise({ t: d, dur: 0.8 + tier * 0.3, v: 0.04, type: 'highpass', f: 6500, bus: uiBus });
    if (tier === 3) tone({ f: 73.4, t: d, dur: 0.9, v: 0.2, bus: uiBus, type: 'sine' });
  },
};
let lastHover = 0, lastSlide = 0;
export function ui(name, arg) {
  if (!ready()) return; loadManifest(); const t = performance.now();
  if (name === 'hover') { if (t - lastHover < 45) return; lastHover = t; } else if (name === 'slider') { if (t - lastSlide < 70) return; lastSlide = t; }
  const key = name === 'toggleOn' ? 'ui_click' : name === 'toggleOff' ? 'ui_tab' : 'ui_' + name;
  if (name === 'rankup' || name === 'levelup') duck(2.2); ambRetry();
  if (play(key, { bus: uiBus, rate: name === 'toggleOn' ? 1.12 : name === 'toggleOff' ? 0.9 : 1 })) return;
  if (UI[name]) UI[name](arg);
}

// ---------- race ----------
const SFX = {
  count: () => { tone({ f: 440, dur: 0.16, v: 0.22, type: 'square', lp: 1800, curve: 'lin' }); },
  go: () => { tone({ f: 880, dur: 0.5, v: 0.24, type: 'square', lp: 2600, curve: 'lin' }); tone({ f: 1320, dur: 0.5, v: 0.1, type: 'triangle' }); noise({ dur: 0.4, v: 0.08, type: 'highpass', f: 5000 }); },
  boost: (p = 1) => { noise({ dur: 0.5 * p + 0.2, v: 0.2, f: 600, f2: 4200, q: 0.8 }); tone({ f: 160, f2: 620, dur: 0.35, v: 0.14, type: 'sawtooth', lp: 2200 }); tone({ f: 880, f2: 1760, dur: 0.18, v: 0.05 }); },
  mini: (lvl = 1) => { noise({ dur: 0.25 + lvl * 0.08, v: 0.15, f: 900, f2: 5200, q: 0.9 }); tone({ f: 300 + lvl * 90, f2: 900 + lvl * 260, dur: 0.22, v: 0.12, type: 'sawtooth', lp: 3000 }); },
  charge: (lvl = 1) => { tone({ f: [0, 880, 1174, 1568][lvl], dur: 0.09, v: 0.11, type: 'square', lp: 5000 }); tone({ f: [0, 1760, 2349, 3136][lvl], t: 0.03, dur: 0.07, v: 0.05 }); },
  hop: () => { tone({ f: 260, f2: 520, dur: 0.07, v: 0.1, type: 'triangle' }); },
  pad: () => { SFX.boost(1.2); seq([5, 8, 10], 0.04, (f, t) => tone({ f: f * 2, t, dur: 0.07, v: 0.06, type: 'square', lp: 6000 })); },
  box: () => { noise({ dur: 0.12, v: 0.16, type: 'highpass', f: 3500 }); seq([5, 7, 9, 12], 0.035, (f, t) => tone({ f: f * 2, t, dur: 0.08, v: 0.07, type: 'triangle' })); },
  roul: (i = 0) => { tone({ f: PENTA[(Math.abs(i) * 3) % 10 + 2] * 2, dur: 0.045, v: 0.07, type: 'square', lp: 5000 }); },
  got: () => { bell(PENTA[8] * 2, 0, 0.1, 0.35); bell(PENTA[12], 0.07, 0.12, 0.5); },
  throw: () => { tone({ f: 900, f2: 180, dur: 0.16, v: 0.16, type: 'triangle' }); noise({ dur: 0.1, v: 0.1, f: 1800, f2: 600 }); },
  drop: () => { tone({ f: 420, f2: 120, dur: 0.14, v: 0.16 }); noise({ t: 0.1, dur: 0.05, v: 0.08, f: 500 }); },
  bounce: () => { tone({ f: 520, f2: 260, dur: 0.06, v: 0.1, type: 'triangle' }); },
  shield: () => { seq([3, 5, 8, 10], 0.04, (f, t) => tone({ f: f * 2, t, dur: 0.2, v: 0.06 })); noise({ dur: 0.35, v: 0.05, type: 'highpass', f: 5000, a: 0.2 }); },
  block: () => { bell(1320, 0, 0.14, 0.3); noise({ dur: 0.08, v: 0.14, f: 2600 }); },
  storm: () => { noise({ dur: 0.08, v: 0.4, type: 'highpass', f: 1500 }); noise({ t: 0.05, dur: 1.6, v: 0.3, type: 'lowpass', f: 900, f2: 90 }); tone({ f: 1400, f2: 60, dur: 0.5, v: 0.2, type: 'sawtooth', lp: 3000 }); },
  horn2: () => { tone({ f: 98, dur: 0.7, v: 0.26, type: 'sawtooth', lp: 500, curve: 'lin', a: 0.05 }); tone({ f: 147, dur: 0.7, v: 0.16, type: 'sawtooth', lp: 600, curve: 'lin', a: 0.05 }); noise({ dur: 0.5, v: 0.12, f: 400, f2: 2400, q: 0.6 }); },
  lock: () => { tone({ f: 1480, dur: 0.05, v: 0.1, type: 'square', lp: 4000 }); tone({ f: 1480, t: 0.09, dur: 0.05, v: 0.1, type: 'square', lp: 4000 }); },
  warn: () => { tone({ f: 988, dur: 0.07, v: 0.12, type: 'square', lp: 3000 }); },
  hit: () => { noise({ dur: 0.25, v: 0.32, type: 'lowpass', f: 2600, f2: 200 }); tone({ f: 620, f2: 90, dur: 0.5, v: 0.2, type: 'sawtooth', lp: 1600 }); for (let i = 0; i < 4; i++) tone({ f: 900 - i * 150, f2: 500 - i * 80, t: 0.12 + i * 0.1, dur: 0.09, v: 0.08, type: 'triangle' }); },
  bump: (p = 1) => { tone({ f: 110, f2: 55, dur: 0.11, v: 0.24 * p }); noise({ dur: 0.05, v: 0.14 * p, type: 'lowpass', f: 900 }); },
  kart: () => { tone({ f: 190, f2: 120, dur: 0.08, v: 0.18, type: 'triangle' }); noise({ dur: 0.04, v: 0.1, f: 1500 }); },
  splash: () => { noise({ dur: 0.35, v: 0.2, type: 'bandpass', f: 2600, f2: 700, q: 0.8 }); noise({ dur: 0.5, v: 0.07, type: 'highpass', f: 5000, t: 0.05 }); },
  carhorn: () => { for (const f of [392, 494]) tone({ f, dur: 0.32, v: 0.11, type: 'square', lp: 1900 }); }, // a short two-note car horn
  whoa: () => { tone({ f: 520, f2: 760, dur: 0.12, v: 0.1, type: 'triangle' }); tone({ f: 760, f2: 430, t: 0.12, dur: 0.2, v: 0.1, type: 'triangle' }); }, // startled voice-like yelp
  slip: () => { noise({ dur: 0.5, v: 0.08, f: 1200, f2: 3600, q: 2, a: 0.3 }); },
  lap: () => { bell(PENTA[8], 0, 0.14, 0.4); bell(PENTA[10], 0.1, 0.16, 0.6); },
  final: () => { seq([8, 8, 10, 8, 10, 12], 0.075, (f, t) => tone({ f, t, dur: 0.1, v: 0.16, type: 'square', lp: 3600, curve: 'lin' })); },
  best: () => { seq([8, 10, 12, 13], 0.05, (f, t) => bell(f, t, 0.1, 0.4)); },
  finish: () => { seq([3, 5, 8, 10, null, 8, 10, 12], 0.11, (f, t) => { tone({ f, t, dur: 0.3, v: 0.13, type: 'sawtooth', lp: 3000 }); tone({ f: f / 2, t, dur: 0.3, v: 0.1, type: 'triangle' }); }); bell(PENTA[12], 0.9, 0.16, 1.6); noise({ t: 0.85, dur: 1.2, v: 0.05, type: 'highpass', f: 6500 }); },
  lose: () => { seq([5, 4, 2, 0], 0.16, (f, t) => tone({ f, t, dur: 0.3, v: 0.13, type: 'triangle' })); },
  posUp: () => { tone({ f: 660, f2: 990, dur: 0.09, v: 0.1, type: 'triangle' }); },
  posDown: () => { tone({ f: 520, f2: 330, dur: 0.11, v: 0.09, type: 'triangle' }); },
  wrong: () => { tone({ f: 233, dur: 0.18, v: 0.16, type: 'square', lp: 900, curve: 'lin' }); },
  confetti: () => { for (let i = 0; i < 5; i++) noise({ t: i * 0.04, dur: 0.06, v: 0.12, f: 2500 + i * 600, q: 3 }); },
  stall: () => { tone({ f: 200, f2: 60, dur: 0.5, v: 0.2, type: 'sawtooth', lp: 900 }); noise({ dur: 0.4, v: 0.12, f: 600, f2: 200 }); },
};
// gain: distance falloff (0-1). arg: impact strength for bump / kart / hit, level for charge / mini, tick for the item roulette.
export function sfx(name, arg, gain = 1) {
  if (!ready() || gain < 0.12) return; loadManifest(); let str = 1, rate = 1;
  if (name === 'bump' || name === 'kart' || name === 'hit') str = 0.5 + 0.5 * clamp01(typeof arg === 'number' && arg > 0 ? arg : 0.7); else if (name === 'charge' || name === 'mini') rate = 1 + 0.09 * ((arg || 1) - 1); else if (name === 'roul') rate = 0.94 + ((arg || 0) % 4) * 0.04;
  if (DUCK[name]) duck(DUCK[name]);
  if (play(name, { gain: Math.min(1, gain) * str, rate })) return;
  if (SFX[name] && gain >= 0.3) SFX[name](arg); // synth fallback: quiet ones are simply skipped
}

// ---------- horns ----------
const HORN = {
  o_beep: () => { tone({ f: 440, dur: 0.22, v: 0.2, type: 'square', lp: 1600, curve: 'lin' }); tone({ f: 554, dur: 0.22, v: 0.14, type: 'square', lp: 1600, curve: 'lin' }); },
  o_bell: () => { bell(2100, 0, 0.16, 0.5); bell(2100, 0.14, 0.14, 0.6); },
  o_duck: () => { for (const t of [0, 0.16]) { tone({ f: 700, f2: 380, t, dur: 0.12, v: 0.2, type: 'sawtooth', lp: 2200 }); tone({ f: 1400, f2: 800, t, dur: 0.1, v: 0.07, type: 'square', lp: 3000 }); } },
  o_air: () => { for (const f of [311, 392, 466]) tone({ f, dur: 0.55, v: 0.14, type: 'sawtooth', lp: 2400, curve: 'lin', a: 0.02 }); },
  o_ferry: () => SFX.horn2(),
  o_laser: () => { for (const t of [0, 0.12]) tone({ f: 2400, f2: 300, t, dur: 0.11, v: 0.16, type: 'sawtooth', lp: 5000 }); },
  o_tune: () => seq([5, 7, 8, 10, 8, 12], 0.1, (f, t) => { tone({ f, t, dur: 0.12, v: 0.15, type: 'square', lp: 2800, curve: 'lin' }); }),
  o_slide: () => { tone({ f: 500, f2: 1700, dur: 0.3, v: 0.18 }); tone({ f: 1700, f2: 500, t: 0.3, dur: 0.3, v: 0.18 }); },
  o_choir: () => { for (const [i, f] of [293.66, 369.99, 440, 587.33].entries()) { tone({ f, dur: 0.9, v: 0.09, type: 'sawtooth', lp: 1100, curve: 'lin', a: 0.12, detune: i * 4 - 6 }); tone({ f: f * 1.005, dur: 0.9, v: 0.06, type: 'triangle', curve: 'lin', a: 0.12 }); } },
};
export function horn(id, gain = 1) { if (!ready() || gain < 0.12) return; if (play(id, { gain: Math.min(1, gain) })) return; if (gain >= 0.3) (HORN[id] || HORN.o_beep)(); }

// ---------- continuous engine / drift / wind ----------
// The player's engine is four recorded loops (idle, low, mid, high) running together and cross-faded by RPM, each
// pitched within its band so the note climbs smoothly; an off-throttle loop takes over when the pedal is lifted at speed.
// Tyre roll, skid, grass, gravel and wind are loops too. Each layer starts as soon as its sample is ready; until then
// (or if the file is missing) the synthesized engine, skid and wind below stand in.
const BANDS = ['eng_idle', 'eng_low', 'eng_mid', 'eng_high'];
// Firing frequency (Hz) of each engine recording, measured from the files. A manifest entry may carry its own "hz" and wins.
// With these known, every band is pitched to one shared target note, so the pitch is continuous through each cross-fade
// even though the recordings are not evenly spaced. Without them each band just sweeps 0.85-1.25 over its span.
const ENG_HZ = { eng_idle: 52.5, eng_low: 48, eng_mid: 50, eng_high: 100.5, eng_off: 55.5 };
const hzOf = (key) => (manifest && manifest[key] && manifest[key].hz) || ENG_HZ[key] || 0;
export function engineStart() {
  if (!ready() || eng) return; loadManifest();
  const mk = (type) => { const o = ctx.createOscillator(); o.type = type; o.start(); return o; };
  const o1 = mk('sawtooth'), o2 = mk('square'), lp = ctx.createBiquadFilter(), g = ctx.createGain(), g2 = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.value = 500; g.gain.value = 0; g2.gain.value = 0.45; o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(engBus);
  const loop = (type, f, q) => { const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), gg = ctx.createGain(); s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; gg.gain.value = 0; s.connect(fl); fl.connect(gg); gg.connect(engBus); s.start(); return { s, fl, g: gg }; };
  eng = { o1, o2, lp, g, drift: loop('bandpass', 2600, 5), wind: loop('bandpass', 700, 0.6), boost: loop('lowpass', 1500, 1), L: {}, rpm: 0.1, off: 0, others: [] };
  play('eng_start', { bus: sfxBus }); if (LOW_MEM) variants('music_race'); // start fetching the race track during the countdown
}
const layer = (key, bus = engBus) => eng.L[key] || (eng.L[key] = mkLoop(key, bus));
// x (optional): { off: 0-1 how deep in the off-course slowdown, soft: 1 grass / 0 paving, slip: 0-1 sideways slide, line: metres to the start line }
export function engineUpdate(speed01, throttle, drift, boost, lvl = 0, x = null) {
  if (!eng) return; const t = now(), k = 0.06, sp = Math.min(1.25, Math.max(0, speed01)), sp1 = Math.min(1, sp), gas = throttle ? 1 : 0;
  // RPM: follows speed, with a small rise through each of four "gears", a lift on throttle and on boost
  const gp = Math.min(3.999, sp1 * 4), saw = gp - Math.floor(gp);
  const rpmT = clamp01(0.08 + 0.74 * sp1 + 0.09 * (saw - 0.5) * Math.min(1, sp * 3) + (gas ? 0.07 : -0.03) + (boost ? 0.06 : 0) + Math.max(0, sp - 1) * 0.3);
  eng.rpm += (rpmT - eng.rpm) * 0.14;
  const offT = gas ? 0 : clamp01((sp - 0.15) * 4); eng.off += (offT - eng.off) * 0.1;
  const bands = BANDS.map((b) => layer(b));
  if (bands.every(Boolean)) {
    const pos = eng.rpm * 3, i = Math.min(2, Math.floor(pos)), u = pos - i, offL = layer('eng_off'), onG = offL ? Math.cos(eng.off * HP) : 1 - 0.35 * eng.off, G = (0.5 + 0.24 * gas + 0.1 * sp1) * (boost ? 1.15 : 1), lift = boost ? 1.04 : 1;
    const h0 = hzOf(BANDS[0]), h3 = hzOf(BANDS[3]), note = h0 && h3 > h0 * 1.3 ? h0 * 0.94 * Math.pow(h3 * 1.14 / (h0 * 0.94), eng.rpm) : 0; // the target note, idle to redline
    const rateOf = (key, j) => { const hz = hzOf(key); return (note && hz ? Math.max(0.7, Math.min(2, note / hz)) : 0.85 + 0.4 * clamp01((pos - (j - 1)) / 2)) * lift; };
    bands.forEach((l, j) => { const a = j === i ? Math.cos(u * HP) : j === i + 1 ? Math.sin(u * HP) : 0; l.g.gain.setTargetAtTime(a * G * onG, t, 0.035); l.s.playbackRate.setTargetAtTime(rateOf(BANDS[j], j), t, 0.05); }); // equal-power pair
    if (offL) { offL.g.gain.setTargetAtTime(Math.sin(eng.off * HP) * (0.42 + 0.2 * sp1), t, 0.05); offL.s.playbackRate.setTargetAtTime(note && hzOf('eng_off') ? Math.max(0.7, Math.min(2, note / hzOf('eng_off'))) : 0.85 + 0.4 * eng.rpm, t, 0.06); }
    eng.g.gain.setTargetAtTime(0, t, 0.05);
  } else {
    const f = 52 + speed01 * 118 + (boost ? 26 : 0) + (drift ? 8 : 0);
    eng.o1.frequency.setTargetAtTime(f, t, k); eng.o2.frequency.setTargetAtTime(f * 0.5 * 1.006, t, k);
    eng.lp.frequency.setTargetAtTime(380 + speed01 * 1500 + throttle * 500, t, k);
    eng.g.gain.setTargetAtTime(0.11 + throttle * 0.1 + speed01 * 0.05, t, k);
  }
  // tyres and wind
  const off = x ? clamp01(x.off || 0) : 0, soft = x ? clamp01(x.soft ?? 1) : 1, slip = x ? clamp01(x.slip || 0) : 0, move = Math.min(1, sp * 2.5);
  const roll = layer('tyre_roll'); if (roll) { roll.g.gain.setTargetAtTime(sp1 * 0.34 * (1 - 0.7 * off), t, 0.08); roll.s.playbackRate.setTargetAtTime(0.7 + 0.6 * sp1, t, 0.08); }
  const skidAmt = drift ? 0.38 + lvl * 0.07 : slip * 0.4, skid = layer('tyre_skid');
  if (skid) { skid.g.gain.setTargetAtTime(skidAmt * (1 - off * soft), t, 0.05); skid.s.playbackRate.setTargetAtTime(0.9 + 0.2 * sp1 + lvl * 0.04, t, 0.08); eng.drift.g.gain.setTargetAtTime(0, t, 0.04); }
  else { eng.drift.g.gain.setTargetAtTime(drift ? 0.075 + lvl * 0.02 : 0, t, 0.04); eng.drift.fl.frequency.setTargetAtTime(2300 + lvl * 500 + speed01 * 600, t, 0.05); }
  const grass = layer('tyre_grass'); if (grass) { grass.g.gain.setTargetAtTime(off * soft * 0.6 * move, t, 0.07); grass.s.playbackRate.setTargetAtTime(0.8 + 0.4 * sp1, t, 0.1); }
  const gravel = layer('tyre_gravel'); if (gravel) { gravel.g.gain.setTargetAtTime(off * (1 - soft) * 0.5 * move, t, 0.07); gravel.s.playbackRate.setTargetAtTime(0.8 + 0.4 * sp1, t, 0.1); }
  const wind = layer('wind');
  if (wind) { wind.g.gain.setTargetAtTime(sp * sp * 0.42, t, 0.1); wind.s.playbackRate.setTargetAtTime(0.85 + 0.3 * sp1, t, 0.15); eng.wind.g.gain.setTargetAtTime(0, t, 0.1); }
  else { eng.wind.g.gain.setTargetAtTime(speed01 * speed01 * 0.11, t, 0.1); eng.wind.fl.frequency.setTargetAtTime(500 + speed01 * 900, t, 0.1); }
  eng.boost.g.gain.setTargetAtTime(boost ? 0.13 : 0, t, 0.08);
  ambRetry();
  // the crowd is heard near the start/finish line
  if (x && x.line != null) ambSet('amb_crowd', clamp01(1 - x.line / 110) * 0.8);
}
// Other karts: up to four of the nearest, one mono loop each through a panner (distance rolloff), well under the player's own engine.
// karts: objects with x, z, v; cam: the three.js camera (listener).
const MAXV = 4;
export function engineOthers(karts, me, cam, vmax = 35) {
  if (!eng || !cam) return; const b = loopBuf('eng_mid') || loopBuf('eng_low'); if (!b) return; const t = now(), L = ctx.listener, e = cam.matrixWorld.elements, cp = cam.position;
  if (L.positionX) { L.positionX.value = cp.x; L.positionY.value = cp.y; L.positionZ.value = cp.z; L.forwardX.value = -e[8]; L.forwardY.value = -e[9]; L.forwardZ.value = -e[10]; L.upX.value = e[4]; L.upY.value = e[5]; L.upZ.value = e[6]; } else { L.setPosition(cp.x, cp.y, cp.z); L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
  const near = []; for (const q of karts) { if (q === me) continue; const d = (q.x - cp.x) ** 2 + (q.z - cp.z) ** 2; if (d < 4900) near.push([d, q]); } near.sort((a, c) => a[0] - c[0]); near.length = Math.min(near.length, MAXV); const want = new Set(near.map((n) => n[1]));
  for (const v of eng.others) if (v.k && !want.has(v.k)) { v.k = null; v.g.gain.setTargetAtTime(0, t, 0.1); }
  for (const [, q] of near) {
    let v = eng.others.find((o) => o.k === q);
    if (!v) { v = eng.others.find((o) => !o.k); if (!v && eng.others.length < MAXV) { const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createPanner(); src.buffer = b; src.loop = true; p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 5; p.rolloffFactor = 1.6; p.maxDistance = 90; g.gain.value = 0; src.connect(g); g.connect(p); p.connect(engBus); src.start(0, Math.random() * b.duration); v = { s: src, g, p, k: null }; eng.others.push(v); } if (!v) continue; v.k = q; }
    const sp = clamp01(Math.abs(q.v) / vmax); if (v.p.positionX) { v.p.positionX.setTargetAtTime(q.x, t, 0.03); v.p.positionY.value = cp.y - 2.5; v.p.positionZ.setTargetAtTime(q.z, t, 0.03); } else v.p.setPosition(q.x, cp.y - 2.5, q.z);
    v.g.gain.setTargetAtTime(0.3 + 0.25 * sp, t, 0.1); v.s.playbackRate.setTargetAtTime(0.75 + 0.55 * sp, t, 0.08);
  }
}
export function engineStop() {
  if (!eng) return; const e = eng; eng = null; e.g.gain.setTargetAtTime(0, now(), 0.08); for (const l of [e.drift, e.wind, e.boost]) l.g.gain.setTargetAtTime(0, now(), 0.05);
  for (const l of Object.values(e.L)) endLoop(l); for (const v of e.others) endLoop(v, 0.08); ambSet('amb_crowd', 0);
  setTimeout(() => { try { e.o1.stop(); e.o2.stop(); e.drift.s.stop(); e.wind.s.stop(); e.boost.s.stop(); } catch { /* already stopped */ } }, 500);
}

// ---------- ambience: quiet campus air in the menus and under a race, a crowd by the start line ----------
const amb = {}, ambWant = {};
let ambAt = 0;
function ambRetry() { const t = performance.now(); if (t - ambAt < 1000 || !ready()) return; ambAt = t; if (musicWant && !music && !musicWait) musicRetry(); for (const key in ambWant) if (ambWant[key] > 0.01 && !amb[key]) ambSet(key, ambWant[key]); } // a loop whose file arrived after it was first asked for
function ambSet(key, v) { ambWant[key] = v; if (!ready()) return; let l = amb[key]; if (!l) { if (v <= 0.01) return; l = amb[key] = mkLoop(key, ambBus); if (!l) { delete amb[key]; return; } } l.g.gain.setTargetAtTime(v, now(), 0.4); }

// ---------- tiny generative backing track (original; D pentatonic, different pattern per mode) ----------
const PATTERNS = {
  menu: { bpm: 96, bass: [0, null, null, 0, null, null, 3, null, 1, null, null, 1, null, null, 4, null], lead: [5, null, 7, null, 8, null, null, 7, 5, null, 4, null, 7, null, null, null], drums: false },
  race: { bpm: 148, bass: [0, 0, null, 0, 0, null, 0, null, 3, 3, null, 3, 1, 1, null, 1], lead: [8, null, 7, 8, null, 10, null, 8, 7, null, 5, 7, null, 8, null, 5], drums: true },
  final: { bpm: 172, bass: [0, 0, 0, null, 0, 0, null, 0, 3, 3, 3, null, 4, 4, null, 4], lead: [10, null, 8, 10, null, 12, null, 10, 8, null, 7, 8, null, 10, null, 12], drums: true },
};
// Recorded music: music_<name>, looped by starting the next pass a few seconds before the end and cross-fading (equal power),
// because the tracks do not loop cleanly on their own (the menu track fades out at its end). Changing track is a cross-fade
// of about a second; race -> final starts on the next bar of the race track. The generative pattern below plays only if
// the file cannot be loaded. While a track is still downloading there is no music rather than the wrong music.
const MUSIC = { menu: { x: 4 }, race: { x: 1.5, bpm: 148 }, final: { x: 1.5, bpm: 172 } }, MUSIC_GAIN = 1.4, SWITCH = 1;
const CURVE_UP = Float32Array.from({ length: 33 }, (_, i) => Math.sin(i / 32 * HP)), CURVE_DOWN = Float32Array.from({ length: 33 }, (_, i) => Math.cos(i / 32 * HP));
let musicWant = null, musicWait = null;
// Phones and small-memory devices keep only the music they need decoded (a minute of stereo is about 20 MB): the menu track in
// the menus, race + final in a race. The other tracks are dropped and fetched again (from the browser cache) when wanted.
const LOW_MEM = (() => { try { return matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) <= 4; } catch { return false; } })();
function musicKeep(names) { if (!LOW_MEM || !manifest) return; for (const k in manifest) if (k.startsWith('music_') && !names.includes(k.slice(6))) for (const x of manifest[k].files || []) { const e = bufs.get(x); if (e && (e.buf || e.bad)) bufs.delete(x); } }
// one pass of a track: fade-in, loop fade-out and the "kill" fade each have their own gain so their automation never overlaps
function musicInst(buf, when, fadeIn, x) {
  const src = ctx.createBufferSource(), gIn = ctx.createGain(), gOut = ctx.createGain(), gKill = ctx.createGain(), dur = buf.duration; src.buffer = buf; gKill.gain.value = MUSIC_GAIN;
  src.connect(gIn); gIn.connect(gOut); gOut.connect(gKill); gKill.connect(musicBus);
  if (fadeIn > 0) { gIn.gain.setValueAtTime(0, 0); gIn.gain.setValueCurveAtTime(CURVE_UP, when, fadeIn); }
  gOut.gain.setValueCurveAtTime(CURVE_DOWN, when + dur - x, x); src.start(when); src.stop(when + dur + 0.05);
  return { src, gKill, t0: when, next: when + dur - x, dead: false };
}
function musicKill(m, at, dur) {
  if (!m) return; if (!m.sample) { clearInterval(m.timer); return; } clearInterval(m.timer);
  for (const i of m.insts) { if (i.dead) continue; i.dead = true; try { i.gKill.gain.setValueCurveAtTime(CURVE_DOWN.map((v) => v * MUSIC_GAIN), Math.max(at, now()), dur); i.src.stop(Math.max(at, now()) + dur + 0.05); } catch { try { i.src.stop(); } catch { /* not started */ } } }
}
function musicRetry() { if (musicWant && ready() && (!music || !music.sample || music.name !== musicWant)) { const n = musicWant; musicWait = null; musicPlay(n); } }
export function musicPlay(name) {
  ambSet('amb_campus', name === 'menu' ? 0.55 : 0.28); musicWant = name; if (!ready()) return; loadManifest();
  const key = 'music_' + name, mv = variants(key), cfg = MUSIC[name] || { x: 1.5 };
  if (music && music.name === name && (music.sample || !mv)) return;
  if (mv) {
    let at = now() + 0.05; const old = music;
    if (old && old.sample && old.bpm && old.name !== name) { const bar = 240 / old.bpm, cur = old.insts[old.insts.length - 1]; at = cur.t0 + Math.ceil((at - cur.t0) / bar) * bar; } // wait for the bar line
    musicKill(old, at, SWITCH);
    const buf = mv[0], x = Math.min(cfg.x, buf.duration / 4), m = { name, sample: true, bpm: cfg.bpm, insts: [musicInst(buf, at, old ? SWITCH : 0.4, x)] }; m.src = m.insts[0].src; music = m; musicWait = null;
    if (LOW_MEM) setTimeout(() => { if (music !== m) return; if (name === 'menu') musicKeep(['menu']); else { musicKeep(['race', 'final']); if (name === 'race') variants('music_final'); } }, 2500);
    m.timer = setInterval(() => { // schedule the next pass a second or so before it is due
      if (music !== m) { clearInterval(m.timer); return; } const cur = m.insts[m.insts.length - 1];
      if (now() > cur.next - 1.5) { m.insts.push(musicInst(buf, Math.max(cur.next, now() + 0.02), x, x)); if (m.insts.length > 3) m.insts.shift(); }
    }, 250);
    return;
  }
  const file = manifest && manifest[key] && manifest[key].files && manifest[key].files[0], e = file && bufs.get(file);
  if (manifest ? (file && !(e && e.bad)) : !manifestBad) { // still on its way: silence until it lands, then start it
    musicKill(music, now(), 0.4); music = null;
    if (file && musicWait !== name) { musicWait = name; fetchBuf(file).then(() => { if (musicWait === name) { musicWait = null; if (musicWant === name) musicPlay(name); } }); }
    return;
  }
  musicKill(music, now(), 0.4); music = null;
  const P = PATTERNS[name]; if (!P) return;
  const m = { name, step: 0, next: now() + 0.08, bar: 0 }; music = m;
  m.timer = setInterval(() => {
    if (music !== m) return; const sp = 60 / P.bpm / 4;
    while (m.next < now() + 0.15) {
      const i = m.step % 16, t = m.next - now(), shift = [0, 0, 1, 0][m.bar % 4]; // every third bar lifts a step
      const b = P.bass[i]; if (b != null) tone({ f: PENTA[b + shift] / 4, t, dur: sp * 1.8, v: 0.2, type: 'triangle', bus: musicBus });
      const l = P.lead[i]; if (l != null && (m.bar % 8 < 6 || i % 4 === 0)) tone({ f: PENTA[Math.min(13, l + shift)], t, dur: sp * 1.5, v: 0.07, type: 'square', lp: 2400, bus: musicBus });
      if (P.drums) { if (i % 4 === 0) tone({ f: 140, f2: 45, t, dur: 0.12, v: 0.3, bus: musicBus }); if (i % 8 === 4) noise({ t, dur: 0.09, v: 0.12, f: 1800, q: 0.7, bus: musicBus }); if (i % 2 === 1) noise({ t, dur: 0.025, v: 0.04, type: 'highpass', f: 7000, bus: musicBus }); }
      m.step++; if (m.step % 16 === 0) m.bar++; m.next += sp;
    }
  }, 40);
}
export function musicStop() { musicWant = null; musicWait = null; if (music) { musicKill(music, now(), 0.35); music = null; } }
