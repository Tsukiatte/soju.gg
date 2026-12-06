// All sound is synthesized at runtime with the Web Audio API. Nothing is sampled from any game or product.
// UI cues follow the usual guidance for interface sound: under ~150 ms, sine/triangle bodies, fast attack,
// no low end, one shared key (D major pentatonic) so every cue belongs to the same family.
let ctx = null, master, sfxBus, uiBus, musicBus, engBus, noiseBuf, eng = null, music = null;
const vol = { master: 0.8, sfx: 0.9, ui: 0.7, music: 0.45 };
const PENTA = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880, 987.77, 1174.66, 1318.5, 1480, 1760];
const now = () => ctx.currentTime;

export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.18;
  master = ctx.createGain(); master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); uiBus = ctx.createGain(); musicBus = ctx.createGain(); engBus = ctx.createGain();
  for (const b of [sfxBus, uiBus, musicBus, engBus]) b.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVol(); return true;
}
function applyVol() { if (!ctx) return; master.gain.value = vol.master; sfxBus.gain.value = vol.sfx; uiBus.gain.value = vol.ui; musicBus.gain.value = vol.music * 0.5; engBus.gain.value = vol.sfx * 0.55; }
export function setVolume(v) { Object.assign(vol, v); applyVol(); }
export const ready = () => !!ctx && ctx.state === 'running';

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
let lastHover = 0;
export function ui(name, arg) { if (!ready() || !UI[name]) return; if (name === 'hover') { if (performance.now() - lastHover < 45) return; lastHover = performance.now(); } UI[name](arg); }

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
export function sfx(name, arg, gain = 1) { if (!ready() || !SFX[name] || gain < 0.3) return; SFX[name](arg); } // gain: distance falloff, quiet ones are simply skipped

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
export function horn(id, gain = 1) { if (!ready() || gain < 0.3) return; (HORN[id] || HORN.o_beep)(); }

// ---------- continuous engine / drift / wind ----------
export function engineStart() {
  if (!ready() || eng) return;
  const mk = (type) => { const o = ctx.createOscillator(); o.type = type; o.start(); return o; };
  const o1 = mk('sawtooth'), o2 = mk('square'), lp = ctx.createBiquadFilter(), g = ctx.createGain(), g2 = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.value = 500; g.gain.value = 0; g2.gain.value = 0.45; o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(engBus);
  const loop = (type, f, q) => { const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), gg = ctx.createGain(); s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; gg.gain.value = 0; s.connect(fl); fl.connect(gg); gg.connect(engBus); s.start(); return { s, fl, g: gg }; };
  eng = { o1, o2, lp, g, drift: loop('bandpass', 2600, 5), wind: loop('bandpass', 700, 0.6), boost: loop('lowpass', 1500, 1) };
}
export function engineUpdate(speed01, throttle, drift, boost, lvl = 0) {
  if (!eng) return; const t = now(), k = 0.06;
  const f = 52 + speed01 * 118 + (boost ? 26 : 0) + (drift ? 8 : 0);
  eng.o1.frequency.setTargetAtTime(f, t, k); eng.o2.frequency.setTargetAtTime(f * 0.5 * 1.006, t, k);
  eng.lp.frequency.setTargetAtTime(380 + speed01 * 1500 + throttle * 500, t, k);
  eng.g.gain.setTargetAtTime(0.11 + throttle * 0.1 + speed01 * 0.05, t, k);
  eng.drift.g.gain.setTargetAtTime(drift ? 0.075 + lvl * 0.02 : 0, t, 0.04); eng.drift.fl.frequency.setTargetAtTime(2300 + lvl * 500 + speed01 * 600, t, 0.05);
  eng.wind.g.gain.setTargetAtTime(speed01 * speed01 * 0.11, t, 0.1); eng.wind.fl.frequency.setTargetAtTime(500 + speed01 * 900, t, 0.1);
  eng.boost.g.gain.setTargetAtTime(boost ? 0.16 : 0, t, 0.08);
}
export function engineStop() { if (!eng) return; const e = eng; eng = null; e.g.gain.setTargetAtTime(0, now(), 0.08); for (const l of [e.drift, e.wind, e.boost]) l.g.gain.setTargetAtTime(0, now(), 0.05); setTimeout(() => { try { e.o1.stop(); e.o2.stop(); e.drift.s.stop(); e.wind.s.stop(); e.boost.s.stop(); } catch { /* already stopped */ } }, 500); }

// ---------- tiny generative backing track (original; D pentatonic, different pattern per mode) ----------
const PATTERNS = {
  menu: { bpm: 96, bass: [0, null, null, 0, null, null, 3, null, 1, null, null, 1, null, null, 4, null], lead: [5, null, 7, null, 8, null, null, 7, 5, null, 4, null, 7, null, null, null], drums: false },
  race: { bpm: 148, bass: [0, 0, null, 0, 0, null, 0, null, 3, 3, null, 3, 1, 1, null, 1], lead: [8, null, 7, 8, null, 10, null, 8, 7, null, 5, 7, null, 8, null, 5], drums: true },
  final: { bpm: 172, bass: [0, 0, 0, null, 0, 0, null, 0, 3, 3, 3, null, 4, 4, null, 4], lead: [10, null, 8, 10, null, 12, null, 10, 8, null, 7, 8, null, 10, null, 12], drums: true },
};
export function musicPlay(name) {
  if (!ready()) return; if (music && music.name === name) return; musicStop();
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
export function musicStop() { if (music) { clearInterval(music.timer); music = null; } }
