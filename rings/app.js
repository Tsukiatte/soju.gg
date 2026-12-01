/* Ring studio: set a song's beat grid, choose when the rings break, and watch the real engine play it.
   Everything runs in this browser. The song file is decoded locally and never uploaded. */
(() => {
  'use strict';

  const VER = window.RINGS_VER || 'dev';
  const DEG = Math.PI / 180, TAU = Math.PI * 2;
  const FPS = 60, SR = 22050, HOP = 128, FR = SR / HOP, NFFT = 512;
  const TAIL = 2.4;                       // seconds the reel runs on after the count reaches 0
  const QUIET = ['#B9A7FF', '#8FB4FF', '#C9A0FF', '#F0A6D8', '#FFB8A8', '#F0A6D8', '#C9A0FF'];
  const LOUD = ['#FF3DBB', '#B455FF', '#6A6CFF', '#35C8FF', '#5A8CFF', '#9A5CFF'];
  const STORE = 'rings.project.v1';

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const QC = QUIET.map(hex), LC = LOUD.map(hex);
  const fmt = (t) => { const d = Math.round(Math.max(0, t) * 10) / 10, m = Math.floor(d / 60); return m + ':' + (d - m * 60).toFixed(1).padStart(4, '0'); };

  /* ------------------------------------------------------------------ project state */
  const S = {
    id: 'ep002', title: '', artist: '',
    song: null,                 // { name, duration } of the file this project was made with
    bpm: 128, anchor: 0,        // anchor: the time in the song of one bar line
    start: 0, length: 60,       // the part of the song the reel uses
    sections: [],               // { b: start beat counted from the reel start, n: beats, rate: rings per frame }
    zones: [],                  // flash zones: { b, n, every: 'bass'|0|0.5|1|2|4, strength }
    feel: { gap: 6.4, spin: 26, div: 2, seed: 1, sync: 'grid', flash: 1, flashLatch: 'bass_level', flashStrength: 1, flashDelay: 0 },
    loop: true,                 // after the count reaches 0 the reel runs back into its start
    saved: null,                // { energy, strength } per beat from the file, used while no audio is loaded
  };
  let A = null;                 // the decoded song and its analysis
  let R = null;                 // the engine's result for the current project
  let sel = -1;                 // selected section
  let selZone = -1;             // selected flash zone
  let zoom = 1;
  let engineReady = false, simBusy = false, simQueued = false, simTimer = 0, simError = '';

  const T = () => 60 / S.bpm;
  /* Ring flashes in the preview, as the render's flash_envelope: every N beats from the bar line (0.5 = twice a beat,
     0 = off), or "bass" (the render follows the song's bass; the preview shows it as a flash on every beat). */
  /* Flashes: a spec is {latch, every, strength, offset}. latch 'grid' flashes every `every` beats (0 = off),
     'bass_level' follows the low end, anything else flashes on that instrument's detected events (S.events).
     Same rules as the render (engine/render.py flash_curve / flash_track). */
  const LATCH_NAMES = { grid: 'the beat', bass_level: 'the bass level', kick: 'the kick', snare: 'the snare', hat: 'the hi-hats', drums: 'every drum hit', bass: 'the bass notes', vocals: 'the vocals', other: 'the melody' };
  const globalSpec = () => ({ latch: S.feel.flashLatch || 'bass_level', every: S.feel.flash === 'bass' || S.feel.flash == null ? 1 : S.feel.flash, strength: S.feel.flashStrength == null ? 1 : S.feel.flashStrength, offset: 0 });
  function flashSetting(tSec) {                            // the spec at this time of the reel: a zone's, else the reel's
    const beat = tSec / T();
    for (const z of S.zones) if (beat >= z.b && beat < z.b + z.n) return { latch: z.latch || 'grid', every: z.every, strength: z.strength, offset: z.offset || 0 };
    return globalSpec();
  }
  function eventPulse(list, tSec) {                         // decay after the last event at or before tSec
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][0] <= tSec) lo = mid + 1; else hi = mid; }
    if (!lo) return 0;
    const e = list[lo - 1];
    return Math.exp(-(tSec - e[0]) / 0.12) * (0.5 + 0.5 * Math.min(1, e[1] == null ? 1 : e[1]));
  }
  function flashFrame(f, bar0) {                            // one frame's flash in the preview
    const t0 = f / FPS - (S.feel.flashDelay || 0) / 1000;
    if (t0 < 0) return 0;
    const sp = flashSetting(t0), t = t0 - sp.offset / 1000;
    if (t < 0) return 0;
    let v;
    if (sp.latch === 'grid') v = sp.every ? flashAt(t / T(), bar0, sp.every) : 0;
    else if (sp.latch === 'bass_level') v = flashAt(t / T(), bar0, 'bass');
    else v = eventPulse(reelEvents(sp.latch), t);
    return v * sp.strength;
  }
  let evCache = null, evKey = '';
  function reelEvents(kind) {                               // an instrument's events, relative to the reel's start
    const key = kind + '|' + S.start + '|' + (A && A.events ? 'A' : 'S');
    if (evKey !== key) {
      const all = allEventsAbs()[kind] || [];
      evCache = all.map((e) => [e[0] - S.start, e[1]]).filter((e) => e[0] >= -0.5);
      evKey = key;
    }
    return evCache;
  }
  function allEventsAbs() {                                 // song-time events per instrument: detected here, saved, or from the drum hits
    const ev = (A && A.events) || (S.saved && S.saved.events_abs) || {};
    const out = Object.assign({}, ev);
    const dr = drumsAbs();
    if (!out.kick) out.kick = dr.filter((h) => h[2] === 0).map((h) => [h[0], h[1]]);
    if (!out.snare) out.snare = dr.filter((h) => h[2] === 1).map((h) => [h[0], h[1]]);
    if (!out.hat) out.hat = dr.filter((h) => h[2] === 2).map((h) => [h[0], h[1]]);
    if (!out.drums) out.drums = dr.map((h) => [h[0], h[1]]);
    return out;
  }
  function flashAt(beat, bar0, every) {                   // a beat-grid flash: every N beats from the bar line ('bass' = each beat, softer)
    const ev = every;
    if (ev === 0) return 0;
    const step = ev === 'bass' ? 1 : ev, b0 = (4 - bar0) % 4;
    const k = Math.floor((beat - b0) / step), since = beat - (b0 + k * step);
    if (beat < b0 && step >= 1) return 0;
    const onBar = (((Math.round(b0 + k * step) - b0) % 4) + 4) % 4 === 0 && Math.abs((b0 + k * step) % 1) < 1e-6;
    return Math.exp(-since * T() / 0.12) * (onBar ? 1 : (ev === 'bass' ? 0.6 : 0.7));
  }
  const nBeats = () => Math.max(8, Math.floor(S.length / T() + 1e-6));
  const startIdx = () => Math.round((S.start - S.anchor) / T());
  const barOf = (i) => (((startIdx() + i) % 4) + 4) % 4;
  const finishBeat = () => (S.sections.length ? S.sections[S.sections.length - 1].b + S.sections[S.sections.length - 1].n : 0);
  // A looping reel must end on the bar position it starts on, so its tail is 6 to 9 beats: a short hold, then 5 beats of return.
  // Hold (owner 2026-11-30): whole bars added after the last smash, so the song plays on at full level before it fades
  // (loop: before the return and the loop fade; fade-out ending: before the fade). Whole bars keep the loop on its bar.
  const HOLD_MAX = 16;
  const holdBars = () => clamp(Math.round(S.feel.endHold || 0), 0, HOLD_MAX);
  const loopTail = () => { const fb = finishBeat(); let n = 6; while ((fb + n) % 4) n++; return n + 4 * holdBars(); };
  const tailSeconds = () => (S.loop ? loopTail() * T() : TAIL + 4 * holdBars() * T());
  const reelLength = () => (S.sections.length ? finishBeat() * T() + tailSeconds() : 0);
  const sstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const ringsIn = (s) => Math.round(s.rate * 60 * T() * s.n);

  function snapStart() {
    const t = T();
    let st = S.anchor + Math.round((S.start - S.anchor) / t) * t;
    while (st < -1e-6) st += t;
    S.start = Math.max(0, st);
  }

  /* ------------------------------------------------------------------ the engine (Pyodide worker) */
  const worker = new Worker('worker.js?v=' + VER);
  let msgId = 0;
  const waiting = new Map();
  worker.onmessage = (e) => {
    const w = waiting.get(e.data.id);
    if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.ok) w.res(e.data); else w.rej(new Error(e.data.error));
  };
  worker.onerror = () => setChip('error', 'Engine failed to load');
  const call = (cmd, extra) => new Promise((res, rej) => {
    const id = ++msgId;
    waiting.set(id, { res, rej });
    worker.postMessage(Object.assign({ id, cmd, ver: VER }, extra || {}));
  });

  function setChip(state, text) { const c = $('engineChip'); c.dataset.state = state; c.textContent = text; }

  /* Drum hits in song time: from the decoded song, or saved with the project. */
  const drumsAbs = () => (A && A.drums) || (S.saved && S.saved.drums_abs) || [];
  function drumsInReel(n) {                                 // relative to the reel's start, inside the reel
    const t0 = S.start, t1 = S.start + n * T();
    return drumsAbs().filter((h) => h[0] >= t0 - 0.05 && h[0] <= t1).map((h) => [+(h[0] - t0).toFixed(4), h[1], h[2]]);
  }

  function songDict() {
    const t = T(), n = nBeats() + 24;
    const e = beatEnergy(n);
    const beats = [], bar = [];
    for (let i = 0; i < n; i++) { beats.push(+(i * t).toFixed(5)); bar.push(barOf(i)); }
    const evAll = allEventsAbs(), t0 = S.start, t1 = S.start + n * t, events = {};
    for (const k of Object.keys(evAll)) events[k] = evAll[k].filter((h) => h[0] >= t0 - 0.05 && h[0] <= t1).map((h) => [+(h[0] - t0).toFixed(4), +(+h[1]).toFixed(3)]);
    return { bpm: +S.bpm.toFixed(3), beats, bar, energy: e.energy, strength: e.strength, drums: drumsInReel(n), events,
      source: (S.song ? S.song.name : 'no song') + ', from ' + S.start.toFixed(2) + ' s (ring studio)' };
  }

  function beatEnergy(n) {
    const t = T(), energy = new Array(n), strength = new Array(n);
    if (A) {
      const db = new Array(n);
      let smax = 1e-9;
      for (let i = 0; i < n; i++) {
        const a = Math.round((S.start + i * t) * FR), b = Math.max(a + 1, Math.round((S.start + (i + 1) * t) * FR));
        const a2 = clamp(a, 0, A.frames), b2 = clamp(b, 0, A.frames);
        const ms = b2 > a2 ? (A.cum[b2] - A.cum[a2]) / ((b2 - a2) * HOP) : 0;
        db[i] = 10 * Math.log10(ms + 1e-9);
        strength[i] = A.flux[clamp(a, 0, A.frames - 1)] || 0;
        smax = Math.max(smax, strength[i]);
      }
      const inWin = db.slice(0, nBeats()).sort((x, y) => x - y);
      const lo = inWin[Math.floor(inWin.length * 0.05)], hi = inWin[Math.floor(inWin.length * 0.95)];
      for (let i = 0; i < n; i++) {
        energy[i] = +clamp((db[i] - lo) / Math.max(1e-6, hi - lo), 0, 1).toFixed(3);
        strength[i] = +(strength[i] / smax).toFixed(3);
      }
    } else {
      for (let i = 0; i < n; i++) {
        energy[i] = S.saved && S.saved.energy[i] != null ? S.saved.energy[i] : 0.6;
        strength[i] = S.saved && S.saved.strength[i] != null ? S.saved.strength[i] : [1, 0.5, 0.7, 0.5][barOf(i)];
      }
    }
    return { energy, strength };
  }

  const cleanOpts = (o) => { const out = {}; for (const k in (o || {})) if (o[k] != null) out[k] = o[k]; return out; };
  function engineParams(withPlan) {
    const half = S.feel.gap / 2 * DEG;
    const p = { seed: S.feel.seed, h_first: half, core: half, bounce_div: S.feel.div, w: S.feel.spin * DEG, sync: S.feel.sync };
    if (withPlan) { p.plan = S.sections.map((s) => [s.b, s.n, s.rate]); p.sections = S.sections.map((s) => cleanOpts(s.o)); }
    else p.finish = S.length - TAIL - 0.1;
    return p;
  }

  function requestSim(delay) {
    clearTimeout(simTimer);
    if (S.sections.length) $('stale').hidden = !engineReady;
    simTimer = setTimeout(runSim, delay == null ? 450 : delay);
    save();
    renderChecks();
    recordHistory();
  }

  async function runSim() {
    if (!engineReady) return;
    if (simBusy) { simQueued = true; return; }
    if (!S.sections.length) { R = null; $('stale').hidden = true; drawAll(); return; }
    simBusy = true;
    setChip('busy', 'Calculating');
    const song = songDict();
    const snap = { T: T(), i0: (4 - barOf(0)) % 4, energy: song.energy, bar0: barOf(0), w: S.feel.spin * DEG, flashStrength: S.feel.flashStrength == null ? 1 : S.feel.flashStrength,
      loop: S.loop ? { hold: loopTail() - 5, beats: loopTail() } : null, tail: tailSeconds() };
    try {
      const res = await call('run', { song: JSON.stringify(song), params: JSON.stringify(engineParams(true)) });
      R = prepare(res.result, snap);
      simError = '';
    } catch (err) {
      simError = err.message || String(err);
    }
    simBusy = false;
    setChip('ready', 'Engine ready');
    if (simQueued) { simQueued = false; runSim(); return; }
    $('stale').hidden = true;
    drawAll();
    renderChecks();
  }

  /* The engine's arrays, plus the things the picture needs frame by frame (same rules as engine/render.py). */
  function prepare(res, snap) {
    const r = Object.assign({}, res, res.info, snap);
    const n = r.frames, dt = 1 / FPS;
    r.N = res.info.N;
    // camera: a damped spring towards a point half-way to the ball, with a nudge on a knock-back
    const camx = new Float32Array(n), camy = new Float32Array(n);
    const kickAt = new Map();
    for (let i = 0; i < r.impacts.length; i += 4) if (r.impacts[i + 3] === 1) kickAt.set(r.impacts[i] | 0, [r.impacts[i + 1], r.impacts[i + 2]]);
    let px = 0, py = 0, vx = 0, vy = 0, nx = 0, ny = 0, left = 0;
    const om = 2.5, fin = r.finish_f == null ? n : r.finish_f;
    for (let i = 0; i < n; i++) {
      const tx = i > fin ? 0 : 0.5 * r.x[i], ty = i > fin ? 0 : 0.5 * r.y[i];
      if (kickAt.has(i)) { const h = kickAt.get(i), d = Math.hypot(h[0], h[1]) + 1e-9; nx = -h[0] / d * 18; ny = -h[1] / d * 18; left = 6; }
      vx += (om * om * (tx - px) - 2 * om * vx) * dt; vy += (om * om * (ty - py) - 2 * om * vy) * dt;
      if (left > 0) { vx += nx; vy += ny; left--; }
      px += vx * dt; py += vy * dt;
      camx[i] = px; camy[i] = py;
    }
    r.camx = camx; r.camy = camy;
    // colours: the centre's colour changes on every bar and travels outward
    const finS = r.finish_f == null ? null : r.finish_f / FPS;
    r.total = finS == null ? n : Math.round((finS + (r.loop ? r.loop.beats * r.T : (r.tail || TAIL))) * FPS);
    r.f_rw = r.loop && finS != null ? Math.round((finS + r.loop.hold * r.T) * FPS) : Infinity;
    r.duration = r.total / FPS;
    r.pre = r.loop && finS != null ? preroll(r.shot) : null;
    r.preTicks = [];
    if (r.pre) {                                             // the ball's wall bounces on its way back to the opening shot
      const tIn = r.f_rw / FPS + 0.22 * (r.duration - r.f_rw / FPS);
      for (let tb = r.pre.tau0; r.duration + tb > tIn; tb -= r.pre.leg) if (tb < -0.02) r.preTicks.unshift(r.duration + tb);
    }
    const m = Math.max(n, r.total) + 8, t = r.T, col = new Uint8Array(m * 3), kick = new Float32Array(m), loud = new Float32Array(m);
    for (let f = 0; f < m; f++) loud[f] = r.energy[clamp(Math.floor(f / FPS / t), 0, r.energy.length - 1)];
    const sm = new Float32Array(m);
    let acc = 0;
    for (let f = 0; f < m + 20; f++) {
      if (f < m) acc += loud[f];
      if (f - 41 >= 0) acc -= loud[f - 41];
      const c = f - 20;
      if (c >= 0 && c < m) sm[c] = acc / Math.min(41, Math.min(f + 1, m) - Math.max(0, f - 40));
    }
    for (let f = 0; f < m; f++) {
      const tt = f / FPS, beat = tt / t;
      const nb = beat < r.i0 ? 0 : Math.floor((beat - r.i0) / 4) + 1;
      const since = nb ? tt - (r.i0 + 4 * (nb - 1)) * t : tt;
      const x = Math.min(1, since / (2 * t));
      const pos = Math.max(0, nb - 2) + (nb > 1 ? x * x * (3 - 2 * x) : 0);
      const a = Math.floor(pos), fr = pos - a;
      const wl = clamp((sm[f] - 0.55) / 0.25, 0, 1);
      for (let c = 0; c < 3; c++) {
        const q = QC[a % QC.length][c] * (1 - fr) + QC[(a + 1) % QC.length][c] * fr;
        const l = LC[a % LC.length][c] * (1 - fr) + LC[(a + 1) % LC.length][c] * fr;
        col[f * 3 + c] = q * (1 - wl) + l * wl;
      }
      const bi = Math.floor(beat);
      kick[f] = flashFrame(f, r.bar0);
    }
    r.col = col; r.kick = kick;
    r.partCount = r.parts.length / 8;
    return r;
  }

  /* Where the ball is in the seconds before the reel starts over (same rule as engine/render.py): mirror bounces
     round the disc that end exactly on the opening shot. */
  function preroll(shot) {
    const P0 = [shot[0], shot[1]], Q0 = [shot[2], shot[3]], pos0 = [shot[4], shot[5]], v0 = shot[6], v = shot[7];
    const rw = Math.hypot(P0[0], P0[1]), a0 = Math.atan2(P0[1], P0[0]);
    const step = (((Math.atan2(Q0[1], Q0[0]) - a0 + Math.PI) % TAU) + TAU) % TAU - Math.PI;
    const L = Math.hypot(Q0[0] - P0[0], Q0[1] - P0[1]), dir = [(Q0[0] - P0[0]) / L, (Q0[1] - P0[1]) / L];
    const tau0 = -Math.hypot(pos0[0] - P0[0], pos0[1] - P0[1]) / v0, leg = L / v;
    const wall = (m) => [rw * Math.cos(a0 + m * step), rw * Math.sin(a0 + m * step)];
    return { tau0, leg, at(tau) {
      if (tau >= tau0) return [pos0[0] + dir[0] * v0 * tau, pos0[1] + dir[1] * v0 * tau];
      const b = (tau0 - tau) / leg, j = Math.floor(b), fr = b - j, A_ = wall(-j), B_ = wall(-j - 1);
      return [A_[0] * (1 - fr) + B_[0] * fr, A_[1] * (1 - fr) + B_[1] * fr];
    } };
  }

  /* ------------------------------------------------------------------ the preview picture */
  const view = $('view'), vc = view.getContext('2d');

  function drawView(t) {
    vc.setTransform(1, 0, 0, 1, 0, 0);
    vc.globalAlpha = 1;
    vc.fillStyle = '#06050b';
    vc.fillRect(0, 0, view.width, view.height);
    vc.setTransform(view.width / 1080, 0, 0, view.width / 1080, 0, 0);
    if (!R) { drawIdle(); return; }
    const fa = Math.max(0, Math.floor(t * FPS)), f = clamp(fa, 0, R.frames - 1);
    const g = R.geom, N = R.N;
    let k = R.k[f] | 0, phi = R.phi[f], left = N - k, camK = 1, ur = 0, back = 0;
    const rw = !!R.loop && fa >= R.f_rw;
    if (rw) {                                                // the loop: the rings come back and run into frame 0
      ur = clamp((fa - R.f_rw) / (R.total - R.f_rw), 0, 1); back = sstep(ur / 0.6);
      k = 0; left = Math.round(N * sstep(ur / 0.92)); camK = 1 - sstep(ur);
      phi = R.phi[0] + R.w * (fa - R.total) / FPS - 1.25 * TAU * Math.pow(1 - ur, 3);
    }
    const cx = g.cx - R.camx[f] * camK, cy = g.cy - R.camy[f] * camK;
    const done = R.finish_f != null && f >= R.finish_f;
    // rings
    const nvis = Math.min(N - k, Math.ceil((1300 - g.R0) / g.pitch));
    vc.lineWidth = 3.1;
    const front = rw ? g.R0 + 1500 * (1 - Math.pow(1 - Math.min(1, ur / 0.72), 3)) : Infinity;
    for (let m = 0; m < nvis; m++) {
      const j = k + m, out = m * g.pitch;
      if (g.R0 + out > front) break;
      if (rw) {                                              // they grow back white-hot behind a front and cool to the opening colour
        const wm = 0.8 * (1 - back), bri = 0.62 + 0.25 * (1 - back);
        vc.globalAlpha = clamp((front - g.R0 - out) / 46, 0, 1);
        vc.strokeStyle = 'rgb(' + ((R.col[0] * bri * (1 - wm) + 255 * wm) | 0) + ',' + ((R.col[1] * bri * (1 - wm) + 255 * wm) | 0) + ',' + ((R.col[2] * bri * (1 - wm) + 255 * wm) | 0) + ')';
      } else {
      const fc = Math.max(0, f - Math.round(out * FPS / 520)), fp = Math.max(0, f - Math.round(out * FPS / 1500));
      const bri = 0.5 + 0.5 * R.kick[fp];
      vc.strokeStyle = 'rgb(' + (R.col[fc * 3] * bri | 0) + ',' + (R.col[fc * 3 + 1] * bri | 0) + ',' + (R.col[fc * 3 + 2] * bri | 0) + ')';
      }
      const c0 = phi + R.centre[j];
      vc.beginPath();
      vc.arc(cx, cy, g.R0 + out, c0 + R.hR[j], c0 - R.hL[j] + TAU);
      vc.stroke();
    }
    vc.globalAlpha = 1;
    // the disc, and the glow of its edge while rings break
    vc.fillStyle = '#0a0813';
    vc.beginPath(); vc.arc(cx, cy, g.R0 - 4, 0, TAU); vc.fill();
    const glow = rw ? 0 : R.glow[f];
    if (glow > 0.02 && !done) {
      vc.save();
      vc.shadowColor = 'rgba(255,255,255,' + glow + ')'; vc.shadowBlur = 34;
      vc.strokeStyle = 'rgba(255,255,255,' + (0.9 * glow) + ')'; vc.lineWidth = 7;
      vc.beginPath(); vc.arc(cx, cy, g.R0 - 2, 0, TAU); vc.stroke();
      vc.restore();
    }
    if (done) {                                              // the ending: a wave of light, then an eclipse
      const te = (fa - R.finish_f) / FPS;
      vc.save();
      vc.globalAlpha = rw ? 1 - sstep(ur / 0.5) : 1;          // the ending fades as the rings come back
      vc.strokeStyle = 'rgba(255,255,255,' + clamp(1 - te / 1.1, 0, 1) + ')'; vc.lineWidth = 26;
      vc.beginPath(); vc.arc(cx, cy, g.R0 + te * 1500, 0, TAU); vc.stroke();
      vc.shadowColor = 'rgba(200,170,255,.9)'; vc.shadowBlur = 50;
      vc.strokeStyle = 'rgba(235,225,255,.85)'; vc.lineWidth = 9;
      vc.beginPath(); vc.arc(cx, cy, g.R0 - 2, 0, TAU); vc.stroke();
      vc.restore();
    }
    // sparks
    const P = R.parts;
    let hi = R.partCount, lo = 0;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (P[mid * 8] <= fa) lo = mid + 1; else hi = mid; }
    for (let i = lo - 1; i >= 0; i--) {
      const o = i * 8, age = fa - P[o];
      if (age > 170) break;
      const life = P[o + 5];
      if (age >= life) continue;
      const a = age / FPS, u = age / life;
      const x = cx + P[o + 1] + P[o + 3] * a * (1 - 0.35 * u), y = cy + P[o + 2] + P[o + 4] * a * (1 - 0.35 * u);
      vc.globalAlpha = clamp(P[o + 6] * (1 - u) * (1 - u), 0, 1);
      vc.fillStyle = P[o + 7] === 2 ? '#ffc870' : '#ffffff';
      vc.fillRect(x - 2, y - 2, P[o + 7] === 1 ? 5 : 4, P[o + 7] === 1 ? 5 : 4);
    }
    vc.globalAlpha = 1;
    // impacts
    for (let i = R.impacts.length - 4; i >= 0; i -= 4) {
      const age = fa - R.impacts[i];
      if (age < 0) continue;
      if (age > 16) break;
      const kind = R.impacts[i + 3];
      if (kind === 1 || kind === 2) {
        vc.strokeStyle = 'rgba(255,255,255,' + (1 - age / 16) * (kind === 1 ? 0.9 : 0.6) + ')';
        vc.lineWidth = kind === 1 ? 6 : 3;
        vc.beginPath(); vc.arc(cx + R.impacts[i + 1], cy + R.impacts[i + 2], 10 + age * (kind === 1 ? 9 : 5), 0, TAU); vc.stroke();
      }
    }
    // the count
    vc.fillStyle = '#fff';
    vc.font = '800 124px Montserrat, system-ui, sans-serif';
    vc.textAlign = 'center'; vc.textBaseline = 'middle';
    vc.fillText(String(left), cx, cy + 6);
    // the ball, with a short trail
    const hue = (((120 + 120 * (fa / FPS - 1)) % 360) + 360) % 360;   // as in the render: round the colour wheel every 3 s
    vc.globalAlpha = rw ? sstep(ur / 0.22) : 1;
    for (let b = 5; b >= 0; b--) {
      let bx, by;
      if (rw) { const q = R.pre.at((fa + 1 - R.total - b) / FPS); bx = cx + q[0]; by = cy + q[1]; }
      else { const ff = Math.max(0, f - b); bx = cx + R.x[ff]; by = cy + R.y[ff]; }
      if (b) {
        vc.fillStyle = 'hsla(' + hue + ',90%,65%,' + (0.16 - b * 0.025) + ')';
        vc.beginPath(); vc.arc(bx, by, g.ball_r * (1.5 - b * 0.12), 0, TAU); vc.fill();
      } else {
        const gr = vc.createRadialGradient(bx, by, 0, bx, by, 46);
        gr.addColorStop(0, 'hsla(' + hue + ',95%,70%,.95)'); gr.addColorStop(0.3, 'hsla(' + hue + ',95%,60%,.38)'); gr.addColorStop(1, 'hsla(' + hue + ',95%,60%,0)');
        vc.fillStyle = gr; vc.beginPath(); vc.arc(bx, by, 46, 0, TAU); vc.fill();
        vc.fillStyle = '#fff'; vc.beginPath(); vc.arc(bx, by, g.ball_r, 0, TAU); vc.fill();
      }
    }
    vc.globalAlpha = 1;
    if (R.finish_f != null && !R.loop) {                     // fade out over the last 0.6 s
      const te = t - (R.duration - 0.6);
      if (te > 0) { vc.fillStyle = 'rgba(6,5,11,' + clamp(te / 0.6, 0, 1) + ')'; vc.fillRect(0, 0, 1080, 1920); }
    }
  }

  function drawIdle() {
    vc.lineWidth = 3;
    for (let m = 0; m < 170; m++) {
      const c = QC[Math.floor(m / 24) % QC.length];
      vc.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',.42)';
      vc.beginPath(); vc.arc(540, 992, 276 + m * 6, 0, TAU); vc.stroke();
    }
    vc.fillStyle = '#0a0813'; vc.beginPath(); vc.arc(540, 992, 272, 0, TAU); vc.fill();
    if (!$('veil').hidden) return;                           // the veil already says what is happening
    vc.fillStyle = 'rgba(255,255,255,.75)';
    vc.font = '700 40px Montserrat, system-ui, sans-serif'; vc.textAlign = 'center'; vc.textBaseline = 'middle';
    const lines = simError ? ['The engine could not', 'play this plan'] : S.sections.length ? ['Calculating', 'the preview'] : ['Add a section in the', 'smashes lane'];
    vc.fillText(lines[0], 540, 968); vc.fillText(lines[1], 540, 1022);
  }

  /* ------------------------------------------------------------------ playback */
  let actx = null, songGain = null, nextPre = 0, cycleNodes = [], nextNodes = null;
  let playing = false, playT = 0, ctxT0 = 0, wallT0 = 0, sched = 0;
  let nextBeat = 0, nextHit = 0, nextEsc = 0, nextCatch = 0;

  function ctx() {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      songGain = actx.createGain(); songGain.connect(actx.destination);
    }
    return actx;
  }
  const endT = () => (R ? R.duration : Math.max(reelLength(), Math.min(S.length, 20)));
  const now = () => (playing ? playT + (actx ? actx.currentTime - ctxT0 : (performance.now() - wallT0) / 1000) : playT);

  /* The loop transition, in seconds x relative to the loop point (the reset; x < 0 is the end of the reel, x > 0 the
     start of the next pass). Two layers of the song, each with its own fade:
       ending: the song as it carries on past the reel's end (song time S.start + D + x). It fades out over `out` s and is
               silent from x = -outEnd. outEnd < 0 lets it ring on past the loop point, over the start of the next pass.
       start:  the song from the reel's start point (song time S.start + x). It fades in from silence over `fin` s from
               x = -early. early > 0 starts it before the loop point (the song's own lead-in; before the song begins
               that is silence); early < 0 starts it after the loop point.
     Both may sit anywhere and overlap by any amount. Same as engine/bed.py. */
  const FADE_DEF = { loopOut: 600, loopOutEnd: 300, loopIn: 1500, loopEarly: 300 };
  const FADE_MIN = { loopOut: 0, loopOutEnd: -15000, loopIn: 0, loopEarly: -15000 };
  const FADE_MAX = { loopOut: 15000, loopOutEnd: 15000, loopIn: 15000, loopEarly: 15000 };
  const fadeMs = (k) => (S.feel[k] == null ? FADE_DEF[k] : S.feel[k]);
  const halfReel = () => (R ? R.duration / 2 : 1e9);
  function fadeSpec() {
    const h = halfReel(), lim = (v) => clamp(v, -h, h);
    const out = fadeMs('loopOut') / 1000, outEnd = lim(fadeMs('loopOutEnd') / 1000), fin = fadeMs('loopIn') / 1000;
    const early = lim(fadeMs('loopEarly') / 1000);
    const ending = (x) => (x >= -outEnd ? 0 : out > 0.01 && x > -outEnd - out ? ((-outEnd - x) / out) ** 2 : 1);
    const start = (x) => (x < -early ? 0 : fin > 0.01 ? Math.min(1, (x + early) / fin) ** 2 : 1);
    return { out, outEnd, fin, early, ending, start };
  }
  function loopFade() {
    if (!(R && R.loop && R.finish_f != null)) return null;
    const f = fadeSpec(), D = R.duration;
    // main = the reel's own song (song time S.start + t): it is the start layer near t = 0 and the ending layer near t = D
    const main = (t) => Math.min(f.start(t), f.ending(t - D));
    const lead = (t) => f.start(t - D);           // the start layer before the loop point (song time S.start + t - D)
    const tail = (t) => f.ending(t);              // the ending layer after the loop point (song time S.start + D + t)
    return { D, f, main, lead, tail };
  }

  /* The muffle (a DJ low-pass on the song): muffled to `muffleHz` while the ball is inside, sweeping open over `muffleRise`
     ms up to each escape (u^3, so it slams open on the escape), open while rings shatter, closing over `muffleFall` ms
     ((1-u)^2) after the ball is knocked back in, open after the count reaches 0. Same as engine/bed.py muffle_open(). */
  const MUFFLE_DEF = { muffle: true, muffleHz: 600, muffleRise: 350, muffleFall: 400 };
  const MUFFLE_OPEN_HZ = 20000;
  const mfv = (k) => (S.feel[k] == null ? MUFFLE_DEF[k] : S.feel[k]);
  function muffleRuns() {
    if (!R) return [];
    const cat = R.catch_frames.slice(), fin = R.finish_f != null ? R.finish_f / FPS : R.duration;
    const runs = R.escape_frames.map((e, i) => [e / FPS, i < cat.length ? Math.min(fin, cat[i] / FPS) : fin]);
    if (R.finish_f != null) runs.push([fin, 1e9]);
    return runs;
  }
  function muffleOpen(runs) {
    const rise = Math.max(0, mfv('muffleRise') / 1000), fall = Math.max(0, mfv('muffleFall') / 1000);
    return (t) => {
      let o = 0;
      for (const [a, b] of runs) {
        if (t >= a && t <= b) return 1;
        if (t < a && rise > 1e-3 && t > a - rise) o = Math.max(o, ((t - (a - rise)) / rise) ** 3);
        if (t > b && fall > 1e-3 && t < b + fall) o = Math.max(o, (1 - (t - b) / fall) ** 2);
      }
      return o;
    };
  }
  const hzToSlider = (hz) => Math.round(1000 * Math.log(clamp(hz, 80, 12000) / 80) / Math.log(12000 / 80));   // log scale, 80 Hz..12 kHz
  const sliderToHz = (v) => Math.round(80 * (12000 / 80) ** (v / 1000) / 10) * 10;
  const muffleHzAt = (o) => { const c = clamp(mfv('muffleHz'), 80, 12000); return c * (MUFFLE_OPEN_HZ / c) ** o; };

  /* The loop transition drawn around the loop point: the song's real waveform scaled by each fade, the two gain curves,
     and four dots to drag (fade-out start/end, fade-in start/end). */
  let fadeDrag = null, fadePeaks = null;
  function fadeView() {
    if (fadeDrag) return fadeDrag.view;
    const xs = fadeHandles(fadeSpec()).map((h) => h.x);
    return { a: Math.min(-1, ...xs) * 1.25 - 0.5, b: Math.max(1, ...xs) * 1.25 + 0.5 };
  }
  function drawFade() {
    const cv = $('fadeViz');
    if (!cv || !cv.offsetWidth) return;
    const dpr = window.devicePixelRatio || 1, W = cv.offsetWidth, H = cv.offsetHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), col = (n) => css.getPropertyValue(n).trim();
    const f = fadeSpec(), v = fadeView(), top = 18, bot = H - 20, mid = (top + bot) / 2;
    const X = (x) => ((x - v.a) / (v.b - v.a)) * W, Y = (gn) => bot - gn * (bot - top), Xi = (px) => v.a + (px / W) * (v.b - v.a);
    // seconds grid
    g.font = '10px ' + col('--mono'); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const pxPerS = W / (v.b - v.a), step = [0.5, 1, 2, 5, 10].find((k) => k * pxPerS >= 44) || 10;
    for (let s0 = Math.ceil(v.a / step) * step; s0 <= v.b; s0 += step) {
      g.fillStyle = col('--line'); g.fillRect(Math.round(X(s0)), top, 1, bot - top);
      g.fillStyle = col('--faint'); g.fillText(Math.abs(s0) < 1e-6 ? '0' : (s0 > 0 ? '+' : '') + +s0.toFixed(1) + ' s', X(s0), H - 6);
    }
    // overlap band (both audible at once)
    const ovA = -f.early, ovB = -f.outEnd;
    if (ovB > ovA + 0.01) { g.fillStyle = 'rgba(140, 92, 255, .16)'; g.fillRect(X(ovA), top, X(ovB) - X(ovA), bot - top); g.fillStyle = col('--violet'); g.textAlign = 'center'; g.fillText('overlap', (X(ovA) + X(ovB)) / 2, top - 6); }
    // the song's waveform, scaled by the fades (peaks of the real audio around the loop point)
    if (A && A.buffer) {
      const key = [S.start, v.a, v.b, W, R ? R.duration : 0, A.buffer.length].join('|');
      if (!fadePeaks || fadePeaks.key !== key) {
        const d = A.buffer.getChannelData(0), sr = A.buffer.sampleRate, D = R ? R.duration : 0;
        const pk = (t0, t1) => { let m = 0; const i0 = Math.max(0, Math.floor(t0 * sr)), i1 = Math.min(d.length, Math.ceil(t1 * sr)); for (let i = i0; i < i1; i += 4) { const q = Math.abs(d[i]); if (q > m) m = q; } return m; };
        const end = [], st = [];
        for (let px = 0; px < W; px++) {
          const x0 = Xi(px), x1 = Xi(px + 1);
          end.push(D ? pk(S.start + D + x0, S.start + D + x1) : 0);                       // the song as it carries on past the reel's end
          st.push(pk(S.start + x0, S.start + x1));                                       // the song from the reel's start point
        }
        fadePeaks = { key, end, st };
      }
      const wave = (arr, gain, color) => {
        g.fillStyle = color; g.beginPath();
        for (let px = 0; px < W; px++) { const a = arr[px] * gain(Xi(px + 0.5)) * (bot - top) * 0.48; g.rect(px, mid - a, 1, Math.max(0.5, 2 * a)); }
        g.fill();
      };
      g.globalAlpha = 0.28;
      wave(fadePeaks.end, (x) => f.ending(x), col('--pink'));
      wave(fadePeaks.st, (x) => f.start(x), col('--cyan'));
      g.globalAlpha = 1;
    }
    // the loop point
    g.fillStyle = col('--ink'); g.fillRect(Math.round(X(0)) - 1, top - 4, 2, bot - top + 4);
    g.textAlign = 'right'; g.fillStyle = col('--muted'); g.fillText('loop point', X(0) - 5, top + 8);
    // gain curves
    const curve = (fn, x0, x1, color) => {
      g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
      for (let i = 0; i <= 120; i++) { const x = x0 + (x1 - x0) * i / 120, px = X(x), py = Y(fn(x)); if (i) g.lineTo(px, py); else g.moveTo(px, py); }
      g.stroke();
    };
    curve(f.ending, v.a, v.b, col('--pink'));
    curve(f.start, v.a, v.b, col('--cyan'));
    // the playhead, when it is near the loop point
    if (R && R.loop && playing) {
      const t = now(), D = R.duration, x = t > D / 2 ? t - D : t;
      if (x >= v.a && x <= v.b) { g.fillStyle = col('--amber'); g.fillRect(Math.round(X(x)), top, 2, bot - top); }
    }
    // the handles
    for (const h of fadeHandles(f)) {
      g.beginPath(); g.arc(X(h.x), Y(h.y), h === (fadeDrag && fadeDrag.h) || fadeDrag?.hover === h.id ? 7 : 5.5, 0, Math.PI * 2);
      g.fillStyle = col('--bg'); g.fill(); g.lineWidth = 2; g.strokeStyle = h.c === 'out' ? col('--pink') : col('--cyan'); g.stroke();
    }
    if (!R || !R.loop) { g.fillStyle = 'rgba(5, 8, 18, .55)'; g.fillRect(0, 0, W, H); }
  }
  function fadeHandles(f) {
    return [
      { id: 0, c: 'out', x: -f.outEnd - f.out, y: 1, tip: 'fade-out starts' },
      { id: 1, c: 'out', x: -f.outEnd, y: 0, tip: 'fade-out ends' },
      { id: 2, c: 'in', x: -f.early, y: 0, tip: 'fade-in starts' },
      { id: 3, c: 'in', x: f.fin - f.early, y: 1, tip: 'fade-in ends' },
    ];
  }
  (() => {
    const cv = $('fadeViz');
    if (!cv) return;
    const pos = (e) => { const r = cv.getBoundingClientRect(), v = fadeView(); return { px: e.clientX - r.left, py: e.clientY - r.top, x: v.a + ((e.clientX - r.left) / r.width) * (v.b - v.a), W: r.width, H: r.height, v }; };
    const hit = (p) => {
      const f = fadeSpec(), top = 18, bot = p.H - 20;
      let best = null, bd = 14;
      const hs = fadeHandles(f).map((h) => Object.assign(h, { d: Math.hypot(((h.x - p.v.a) / (p.v.b - p.v.a)) * p.W - p.px, bot - h.y * (bot - top) - p.py) }));
      for (const h of hs) if (h.d < bd) { bd = h.d; best = h; }
      // the fade-out's end and the fade-in's start often sit on the same spot: the first move decides (left = fade-in start, right = fade-out end)
      if (best && (best.id === 1 || best.id === 2) && Math.abs(hs[1].x - hs[2].x) < 0.06) best = Object.assign({}, best, { pair: [hs[1], hs[2]] });
      return best;
    };
    const q = (sec, k) => Math.round(clamp(sec * 1000, FADE_MIN[k], FADE_MAX[k]) / 50) * 50;
    const apply = (p) => {
      const x = p.x, F = S.feel, f0 = fadeDrag.f0;
      if (fadeDrag.h.pair) {
        if (Math.abs(p.px - fadeDrag.px0) < 3) return;
        fadeDrag.h = p.px < fadeDrag.px0 ? fadeDrag.h.pair[1] : fadeDrag.h.pair[0];
      }
      if (fadeDrag.h.id === 0) F.loopOut = q(-x - fadeMs('loopOutEnd') / 1000, 'loopOut');
      if (fadeDrag.h.id === 1) { F.loopOutEnd = q(-x, 'loopOutEnd'); F.loopOut = q(-f0.outStart - F.loopOutEnd / 1000, 'loopOut'); }
      if (fadeDrag.h.id === 2) { F.loopEarly = q(-x, 'loopEarly'); F.loopIn = q(f0.inEnd + F.loopEarly / 1000, 'loopIn'); }
      if (fadeDrag.h.id === 3) F.loopIn = q(x + fadeSpec().early, 'loopIn');
      syncInputs();
    };
    const EDGE = 16;
    const grow = () => {                          // a dot held at an edge: widen the view on that side and move the dot with it
      if (!fadeDrag || !fadeDrag.last) return;
      const v = fadeDrag.view, span = v.b - v.a, px = fadeDrag.last.clientX - cv.getBoundingClientRect().left, W = cv.getBoundingClientRect().width;
      if (px < EDGE && v.a > -32) v.a -= span * 0.05;
      else if (px > W - EDGE && v.b < 32) v.b += span * 0.05;
      else return;
      apply(pos(fadeDrag.last));
    };
    cv.addEventListener('pointerdown', (e) => {
      const p = pos(e), h = hit(p);
      if (!h) return;
      const f = fadeSpec();
      fadeDrag = { h, px0: p.px, view: Object.assign({}, p.v), f0: { outStart: -f.outEnd - f.out, inEnd: f.fin - f.early }, last: null, timer: setInterval(grow, 40) };
      cv.setPointerCapture(e.pointerId); e.preventDefault(); drawFade();
    });
    cv.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (!fadeDrag) { const h = hit(p); cv.style.cursor = h ? 'ew-resize' : 'default'; cv.title = h ? h.tip : ''; return; }
      fadeDrag.last = { clientX: e.clientX, clientY: e.clientY };
      apply(p);
    });
    const up = () => { if (!fadeDrag) return; clearInterval(fadeDrag.timer); fadeDrag = null; save(); recordHistory(); syncInputs(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  })();

  /* One pass through the reel's sound from reel time fromT, starting at audio-clock time `when`. Returns the sources,
     so a pass can be stopped, or the next pass queued to start the instant this one ends (no gap). */
  function startCycle(fromT, when) {
    const c = actx, nodes = [];
    if (!A) return nodes;
    const lf = loopFade();
    const curve = (param, fn, a, b) => {         // fn sampled 200 times a second from reel time a to b
      const n = Math.max(2, Math.ceil((b - a) * 200) + 1), arr = new Float32Array(n);
      for (let i = 0; i < n; i++) arr[i] = fn(a + (b - a) * i / (n - 1));
      param.setValueAtTime(arr[0], when + (a - fromT));
      param.setValueCurveAtTime(arr, when + (a - fromT) + 0.0005, Math.max(0.01, b - a));
    };
    const Dr = R ? R.duration : endT();
    const mOpen = R && mfv('muffle') ? muffleOpen(muffleRuns()) : null;
    const lowpass = (dst, openAt, t0, t1) => {    // a filter in front of dst whose cutoff follows the muffle from reel time t0 to t1
      if (!mOpen || t1 - t0 < 0.01) return dst;
      const bq = c.createBiquadFilter(); bq.type = 'lowpass'; bq.Q.value = 3; bq.connect(dst);
      curve(bq.frequency, (t) => muffleHzAt(openAt(t)), t0, t1);
      return bq;
    };
    const gMain = c.createGain(); gMain.connect(songGain);
    const s1 = c.createBufferSource(); s1.buffer = A.buffer; s1.connect(lowpass(gMain, mOpen, fromT, Dr));
    const off = S.start + fromT;
    if (off < A.buffer.duration) { s1.start(when, Math.max(0, off)); nodes.push(s1); }
    if (!lf) return nodes;
    if (fromT < lf.D) curve(gMain.gain, lf.main, fromT, lf.D);
    const layer = (fn, t0, t1, songAt, openAt) => {   // one more copy of the song from reel time t0 to t1, song time songAt(t)
      const from = Math.max(fromT, t0);
      if (from >= t1 - 0.01) return;
      const gg = c.createGain(); gg.connect(songGain);
      curve(gg.gain, fn, from, t1);
      const sx = c.createBufferSource(); sx.buffer = A.buffer; sx.connect(openAt ? lowpass(gg, openAt, from, t1) : gg);
      const so = songAt(from);                   // before the song begins (or after it ends) there is nothing: silence
      if (so >= A.buffer.duration) return;
      sx.start(when + (from - fromT) + Math.max(0, -so), Math.max(0, so)); sx.stop(when + (t1 - fromT) + 0.005);
      nodes.push(sx);
    };
    // the lead is the next pass's start, so it is muffled as the reel's start is; the tail (after the count reached 0) is open
    if (lf.f.early > 0.01) layer(lf.lead, lf.D - lf.f.early, lf.D, (t) => S.start + t - lf.D, mOpen ? (t) => mOpen(t - lf.D) : null);
    if (lf.f.outEnd < -0.01) layer(lf.tail, 0, Math.min(lf.D, -lf.f.outEnd), (t) => S.start + lf.D + t);
    return nodes;
  }
  function stopNodes(list, at) { for (const n of list || []) { try { n.stop(at); } catch (e) { /* not started */ } } }

  function play() {
    if (playing) return;
    const c = ctx();
    if (c.state === 'suspended') c.resume();
    if (playT >= endT() - 0.05) playT = 0;
    ctxT0 = c.currentTime + 0.06; wallT0 = performance.now() + 60;
    if (A) {
      const vol = $('togSong').checked ? 0.9 : 0;
      songGain.gain.cancelScheduledValues(0);
      songGain.gain.setValueAtTime(vol, ctxT0);
    }
    cycleNodes = startCycle(playT, ctxT0);
    nextNodes = null;
    const t = T();
    nextBeat = Math.ceil(playT / t - 1e-6);
    nextHit = 0; nextEsc = 0; nextCatch = 0; nextPre = 0;
    if (R) {
      while (nextPre < R.preTicks.length && R.preTicks[nextPre] < playT) nextPre++;
      while (nextHit < R.bounce_t.length && R.bounce_t[nextHit] < playT) nextHit++;
      while (nextEsc < R.escape_frames.length && R.escape_frames[nextEsc] / FPS < playT) nextEsc++;
      while (nextCatch < R.catch_frames.length && R.catch_frames[nextCatch] / FPS < playT) nextCatch++;
    }
    playing = true;
    sched = setInterval(schedule, 25);
    schedule();
    $('playIcon').setAttribute('d', 'M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z');
  }

  function pause() {
    if (!playing) return;
    playT = clamp(now(), 0, endT());
    playing = false;
    clearInterval(sched);
    stopNodes(cycleNodes); stopNodes(nextNodes);
    cycleNodes = []; nextNodes = null;
    $('playIcon').setAttribute('d', 'M7 4.5v15l13-7.5z');
  }

  window.ringsDebug = { songOut: () => songGain, ctx: () => actx, play: () => play(), pause: () => pause(), seek: (t) => seek(t), now: () => now(), end: () => endT(), runs: () => muffleRuns() };   // for testing

  function seek(t) {
    const was = playing;
    if (was) pause();
    playT = clamp(t, 0, endT());
    if (was) play();
  }

  function blip(at, freq, dur, vol, type) {
    const c = actx, o = c.createOscillator(), g = c.createGain();
    o.type = type === 'thump' ? 'sine' : (type || 'sine'); o.frequency.setValueAtTime(freq, at);
    if (type === 'thump') o.frequency.exponentialRampToValueAtTime(freq * 0.4, at + dur);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + dur + 0.02);
  }

  function schedule() {
    if (!playing) return;
    const c = actx, horizon = now() + 0.14, when = (t) => ctxT0 + (t - playT);
    const t = T();
    while (nextBeat * t < horizon) {
      if ($('togClick').checked && nextBeat * t >= playT - 0.001) blip(when(nextBeat * t), barOf(nextBeat) === 0 ? 1760 : 1100, 0.045, barOf(nextBeat) === 0 ? 0.35 : 0.22, 'square');
      nextBeat++;
    }
    if (R) {
      const fx = $('togFx').checked;
      while (nextHit < R.bounce_t.length && R.bounce_t[nextHit] < horizon) { if (fx) blip(when(R.bounce_t[nextHit]), 2300, 0.03, 0.12, 'triangle'); nextHit++; }
      while (nextPre < R.preTicks.length && R.preTicks[nextPre] < horizon) { if (fx) blip(when(R.preTicks[nextPre]), 2300, 0.03, 0.12, 'triangle'); nextPre++; }
      while (nextEsc < R.escape_frames.length && R.escape_frames[nextEsc] / FPS < horizon) { if (fx) blip(when(R.escape_frames[nextEsc] / FPS), 660, 0.16, 0.3, 'sine'); nextEsc++; }
      while (nextCatch < R.catch_frames.length && R.catch_frames[nextCatch] / FPS < horizon) { if (fx) blip(when(R.catch_frames[nextCatch] / FPS), 150, 0.2, 0.5, 'thump'); nextCatch++; }
    }
    const ctxEnd = ctxT0 + (endT() - playT), again = $('togLoopPlay').checked;   // loop playback, as Instagram plays a reel
    if (again && !nextNodes && ctxEnd - c.currentTime < 0.35) {     // queue the next pass to start the instant this one ends
      nextNodes = startCycle(0, ctxEnd);
      stopNodes(cycleNodes, ctxEnd);
    }
    if (c.currentTime >= ctxEnd) {
      if (again) {
        cycleNodes = nextNodes || startCycle(0, c.currentTime + 0.02); nextNodes = null;
        playT = 0; ctxT0 = ctxEnd; wallT0 = performance.now();
        nextBeat = 0; nextHit = 0; nextEsc = 0; nextCatch = 0; nextPre = 0;
      } else { pause(); playT = endT(); }
    }
  }

  /* ------------------------------------------------------------------ the song: decoding and beat detection */
  /* The song, kept in this browser (IndexedDB) so it comes back after a reload and always goes in the render pack. */
  const songStore = {
    open() { return new Promise((res, rej) => { const r = indexedDB.open('rings', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
    async put(file) {
      try { const db = await this.open(); db.transaction('songs', 'readwrite').objectStore('songs').put({ name: file.name, type: file.type, blob: file }, 'current'); } catch (e) { /* storage blocked: the song just isn't remembered */ }
    },
    async get() {
      try { const db = await this.open(); return await new Promise((res) => { const q = db.transaction('songs').objectStore('songs').get('current'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; }
    },
  };
  let pendingPack = false;

  async function loadSong(file, opts) {
    opts = opts || {};
    showVeil('Reading the song');
    try {
      const data = await file.arrayBuffer();
      const buffer = await ctx().decodeAudioData(data);
      const off = new OfflineAudioContext(1, Math.ceil(buffer.duration * SR), SR);
      const s = off.createBufferSource(); s.buffer = buffer; s.connect(off.destination); s.start();
      const mono = (await off.startRendering()).getChannelData(0);
      showVeil('Finding the beat');
      const an = await analyse(mono);
      showVeil('Finding the drums');
      if (self.RingEvents) {
        try { an.events = await self.RingEvents.detect(mono, SR, (fr) => showVeil('Finding the instruments ' + Math.round(fr * 100) + '%')); } catch (e) { an.events = null; }
      }
      try { an.drums = await self.RingDrums.detect(mono, SR, (fr) => showVeil('Finding the drums ' + Math.round(fr * 100) + '%')); }
      catch (e) { an.drums = []; toast('Drum detection failed; beat-grid sync still works.'); }
      an.buffer = buffer; an.name = file.name; an.duration = buffer.duration; an.file = file;
      const same = S.song && (S.song.name === file.name || Math.abs(S.song.duration - buffer.duration) < 0.3);
      pause();
      A = an;
      if (!same) {
        const d = detect(an);
        S.bpm = d.bpm; S.anchor = d.anchor; S.sections = []; S.saved = null; sel = -1;
        S.start = d.anchor + Math.ceil(Math.max(0, 9 * 60 / d.bpm - d.anchor) / (4 * 60 / d.bpm)) * (4 * 60 / d.bpm);   // first bar line 9+ beats in
        S.title = ''; S.artist = ''; playT = 0;
        if (S.id === 'ep001') S.id = 'ep002';
        const base = file.name.replace(/\.[a-z0-9]+$/i, '');
        const parts = base.split(/\s+[-–]\s+/);
        if (parts.length >= 2) { S.artist = parts[0]; S.title = parts.slice(1).join(' - '); } else S.title = base;
        snapStart();
        R = null;
      }
      S.song = { name: file.name, duration: +buffer.duration.toFixed(2) };
      setTimeout(resetHistory, 50);
      S.length = Math.min(S.length, Math.max(20, buffer.duration - S.start));
      syncInputs();
      hideVeil();
      if (!same) { toast('Tempo found: ' + S.bpm.toFixed(2) + ' BPM. Turn on Click and play to check it.'); await autoFill(); }
      else if (!opts.quiet) { toast('Song loaded. The saved beat grid was kept.'); requestSim(0); }
      else requestSim(0);
      layoutTL(); drawAll();
      songStore.put(file);                                     // kept in this browser, so the render pack always has it
      if (pendingPack) { pendingPack = false; downloadPack(); }
    } catch (err) {
      hideVeil();
      toast('That file could not be read as audio.');
    }
  }

  /* Loudness and "something new just started" (spectral flux), one value every 128 samples at 22,050 Hz. */
  async function analyse(y) {
    const frames = Math.max(1, Math.floor((y.length - NFFT) / HOP));
    const peaks = new Float32Array(frames), flux = new Float32Array(frames), low = new Float32Array(frames);
    const cum = new Float64Array(frames + 1);
    const win = new Float32Array(NFFT), cos = new Float32Array(NFFT / 2), sin = new Float32Array(NFFT / 2);
    for (let i = 0; i < NFFT; i++) win[i] = 0.5 - 0.5 * Math.cos(TAU * i / NFFT);
    for (let i = 0; i < NFFT / 2; i++) { cos[i] = Math.cos(TAU * i / NFFT); sin[i] = -Math.sin(TAU * i / NFFT); }
    const rev = new Uint16Array(NFFT);
    for (let i = 0, bits = Math.log2(NFFT); i < NFFT; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    const re = new Float32Array(NFFT), im = new Float32Array(NFFT);
    const half = NFFT / 2, prev = new Float32Array(half), lowBins = Math.max(2, Math.round(160 / (SR / NFFT)));
    for (let f = 0; f < frames; f++) {
      const o = f * HOP;
      let pk = 0, e2 = 0;
      for (let i = 0; i < HOP; i++) { const v = y[o + i]; e2 += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
      peaks[f] = pk; cum[f + 1] = cum[f] + e2;
      for (let i = 0; i < NFFT; i++) { re[rev[i]] = y[o + i] * win[i]; im[rev[i]] = 0; }
      for (let size = 2; size <= NFFT; size <<= 1) {
        const h = size >> 1, step = NFFT / size;
        for (let s = 0; s < NFFT; s += size) {
          for (let j = 0; j < h; j++) {
            const wr = cos[j * step], wi = sin[j * step], a = s + j, b = a + h;
            const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
      }
      let fl = 0, lw = 0;
      for (let i = 1; i < half; i++) {
        const mag = Math.log1p(20 * Math.sqrt(re[i] * re[i] + im[i] * im[i]));
        const d = mag - prev[i];
        if (d > 0) { fl += d; if (i <= lowBins) lw += d; }
        prev[i] = mag;
      }
      flux[f] = fl; low[f] = lw;
      if (f % 4000 === 3999) await new Promise((r) => setTimeout(r));
    }
    return { frames, peaks, flux, low, cum };
  }

  const PHASE_CAL = 0.022;      // seconds added to the detected beat: the analysis window sees a hit about 17 ms early (measured on a click track)
  /* Tempo and beat phase with a comb: the evenly spaced grid that collects the most flux. Then the bar line. */
  function detect(an) {
    const env = an.flux, n = an.frames;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += env[i];
    mean /= n;
    const at = (t) => { const x = t * FR, i = Math.floor(x); return i < 0 || i + 1 >= n ? 0 : env[i] + (env[i + 1] - env[i]) * (x - i); };
    const dur = n / FR;
    // a first guess from the autocorrelation, with a mild preference for 90-150 BPM
    let best = -1, bpm0 = 120;
    const lim = Math.min(n, Math.floor(120 * FR));
    for (let bpm = 70; bpm <= 185; bpm += 0.5) {
      let acc = 0;
      for (const mult of [1, 2, 4]) {
        const lag = Math.round(60 / bpm * FR * mult);
        let s = 0;
        for (let i = 0; i + lag < lim; i += 2) s += (env[i] - mean) * (env[i + lag] - mean);
        acc += s / mult;
      }
      const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 122) / 0.6, 2));
      if (acc * w > best) { best = acc * w; bpm0 = bpm; }
    }
    // from here on the low end counts double: the kick drum is the beat, a loud off-beat hi-hat is not
    let ml = 0;
    for (let i = 0; i < n; i++) ml += an.low[i];
    ml = ml / n + 1e-9;
    const kenv = new Float32Array(n);
    for (let i = 0; i < n; i++) kenv[i] = env[i] / (mean + 1e-9) + 2 * an.low[i] / ml;
    const atk = (t) => { const x = t * FR, i = Math.floor(x); return i < 0 || i + 1 >= n ? 0 : kenv[i] + (kenv[i + 1] - kenv[i]) * (x - i); };
    const comb = (bpm, phases) => {
      const t = 60 / bpm;
      let bv = -1, bp = 0;
      for (let p = 0; p < phases; p++) {
        const ph = p / phases * t;
        let v = 0, c = 0;
        for (let x = ph; x < dur; x += t) { v += atk(x); c++; }
        v /= Math.max(1, c);
        if (v > bv) { bv = v; bp = ph; }
      }
      return [bv, bp];
    };
    let top = [-1, 0, bpm0];
    for (let b = bpm0 - 1.5; b <= bpm0 + 1.5; b += 0.02) { const r = comb(b, 40); if (r[0] > top[0]) top = [r[0], r[1], b]; }
    const mid = top[2];
    for (let b = mid - 0.03; b <= mid + 0.0301; b += 0.002) { const r = comb(b, 96); if (r[0] > top[0]) top = [r[0], r[1], b]; }
    let bpm = top[2];
    if (Math.abs(bpm - Math.round(bpm)) < 0.03) bpm = Math.round(bpm);      // songs made to a click sit on whole numbers
    const t = 60 / bpm;
    let ph = comb(bpm, 96)[1], pv = -1, pb = ph;
    for (let d = -0.012; d <= 0.012; d += 0.001) {
      let v = 0;
      for (let x = ((ph + d) % t + t) % t; x < dur; x += t) v += atk(x);
      if (v > pv) { pv = v; pb = ((ph + d) % t + t) % t; }
    }
    ph = (pb + PHASE_CAL) % t;
    // the bar line: the beat position that collects the biggest loudness steps, else the heaviest low end
    const nb = Math.floor((dur - ph) / t) - 1;
    const db = new Float32Array(Math.max(0, nb)), lo = new Float32Array(Math.max(0, nb));
    for (let i = 0; i < nb; i++) {
      const a = clamp(Math.round((ph + i * t) * FR), 0, n), b = clamp(Math.round((ph + (i + 1) * t) * FR), 0, n);
      db[i] = 10 * Math.log10((an.cum[b] - an.cum[a]) / Math.max(1, (b - a) * HOP) + 1e-9);
      let m = 0;
      for (let j = Math.max(0, a - 1); j < Math.min(n, a + 3); j++) m = Math.max(m, an.low[j]);
      lo[i] = m;
    }
    const step = [0, 0, 0, 0], kick = [0, 0, 0, 0];
    const J = new Float32Array(Math.max(0, nb));               // how much louder the next bar is than the last one
    for (let i = 4; i + 4 <= nb; i++) J[i] = Math.abs((db[i] + db[i + 1] + db[i + 2] + db[i + 3]) / 4 - (db[i - 4] + db[i - 3] + db[i - 2] + db[i - 1]) / 4);
    const tops = [];
    for (let i = 6; i + 6 <= nb; i++) if (J[i] >= J[i - 1] && J[i] > J[i + 1] && J[i] >= J[i - 2] && J[i] > J[i + 2]) tops.push(i);
    tops.sort((x, y) => J[y] - J[x]);
    for (const i of tops.slice(0, 12)) step[i % 4] += J[i];    // the sharpest changes vote for where the bar starts
    for (let i = 0; i < nb; i++) kick[i % 4] += lo[i] / Math.max(1, nb / 4);
    const order = [0, 1, 2, 3].sort((x, y) => step[y] - step[x]);
    const phase = step[order[0]] > 0 ? order[0] : [0, 1, 2, 3].sort((x, y) => kick[y] - kick[x])[0];
    return { bpm: +bpm.toFixed(3), anchor: ph + phase * t };
  }

  /* ------------------------------------------------------------------ the timeline */
  const tl = $('tl'), tc = tl.getContext('2d'), over = $('over'), oc = over.getContext('2d');
  const PAD = 14, RULER = 26, WAVE_Y = 26, WAVE_H = 78, LANE_Y = 112, LANE_H = 60, FL_Y = 180, FL_H = 38, SIM_Y = 222, SIM_H = 40, TL_H = 262;
  let ppb = 8, tlW = 800, dpr = 1;

  function layoutTL() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const box = $('tlScroll').clientWidth || 800;
    if (!layoutTL.once) { layoutTL.once = true; if (box < 620) { zoom = 3; $('inZoom').value = 3; } }   // a phone starts zoomed in
    const fit = (box - 2 * PAD) / nBeats();
    ppb = Math.min(fit * zoom, (14000 / dpr - 2 * PAD) / nBeats());
    tlW = Math.max(box, Math.round(nBeats() * ppb + 2 * PAD));
    tl.style.width = tlW + 'px';
    tl.width = Math.round(tlW * dpr); tl.height = Math.round(TL_H * dpr);
    $('tlInner').style.width = tlW + 'px';
    const ow = over.clientWidth || box;
    over.width = Math.round(ow * dpr); over.height = Math.round(64 * dpr);
    const vw = Math.round(Math.min(1080, (view.clientWidth || 270) * dpr));
    if (view.width !== vw) { view.width = vw; view.height = Math.round(vw * 16 / 9); }
  }
  const xOfBeat = (b) => PAD + b * ppb;
  const beatAtX = (x) => (x - PAD) / ppb;

  function drawTL() {
    const c = tc, t = T(), nb = nBeats();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, tlW, TL_H);
    // lanes
    c.fillStyle = 'rgba(255,255,255,.025)'; c.fillRect(0, LANE_Y, tlW, LANE_H);
    c.fillStyle = 'rgba(255,181,71,.035)'; c.fillRect(0, FL_Y, tlW, FL_H);
    c.fillStyle = 'rgba(255,255,255,.015)'; c.fillRect(0, SIM_Y, tlW, SIM_H);
    // waveform (or the saved loudness when there is no audio), coloured by how loud the beat is
    const e = beatEnergy(nb + 1).energy;
    const mid = WAVE_Y + WAVE_H / 2;
    if (A) {
      for (let x = PAD; x < xOfBeat(nb); x++) {
        const t0 = S.start + beatAtX(x) * t, t1 = S.start + beatAtX(x + 1) * t;
        const a = clamp(Math.floor(t0 * FR), 0, A.frames - 1), b = clamp(Math.ceil(t1 * FR), a + 1, A.frames);
        let pk = 0;
        for (let i = a; i < b; i++) if (A.peaks[i] > pk) pk = A.peaks[i];
        const en = e[clamp(Math.floor(beatAtX(x)), 0, nb)];
        c.fillStyle = 'hsla(' + (262 - 70 * en) + ',90%,' + (62 + 10 * en) + '%,' + (0.5 + 0.45 * en) + ')';
        const h = Math.max(1, pk * WAVE_H * 0.96);
        c.fillRect(x, mid - h / 2, 1, h);
      }
    } else {
      for (let i = 0; i < nb; i++) {
        const h = Math.max(2, e[i] * WAVE_H * 0.8);
        c.fillStyle = 'hsla(' + (262 - 70 * e[i]) + ',80%,66%,.35)';
        c.fillRect(xOfBeat(i) + 1, mid - h / 2, Math.max(1, ppb - 2), h);
      }
      const msg = S.song ? 'Drop "' + S.song.name + '" in the Song tab to see and hear the song. These bars are its saved loudness.' : 'No song yet. Drop one in the Song tab.';
      c.font = '600 12px system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
      const sx = $('tlScroll').scrollLeft + PAD + 2, mw = c.measureText(msg).width;
      c.fillStyle = 'rgba(7,6,13,.82)'; roundRect(c, sx, WAVE_Y + 8, mw + 20, 24, 8); c.fill();
      c.fillStyle = 'rgba(255,255,255,.8)'; c.fillText(msg, sx + 10, WAVE_Y + 20);
    }
    // drum hits: short ticks under the waveform, kick orange, snare yellow, hat cyan
    const DR = ['#ff7a59', '#ffd166', '#9ef0ff'];
    for (const h of drumsInReel(nb)) {
      const x = xOfBeat(h[0] / t);
      c.globalAlpha = 0.35 + 0.65 * h[1];
      c.fillStyle = DR[h[2]] || DR[0];
      c.fillRect(Math.round(x), WAVE_Y + WAVE_H - 4 - 7 * h[2] - 6, 1.5, 6);
    }
    c.globalAlpha = 1;
    // beats and bars
    let barNo = 0;
    c.font = '600 10.5px ui-monospace, Consolas, monospace'; c.textBaseline = 'top';
    for (let i = 0; i <= nb; i++) {
      const x = Math.round(xOfBeat(i)) + 0.5, isBar = barOf(i) === 0;
      if (isBar) {
        barNo++;
        c.strokeStyle = 'rgba(255,255,255,.34)'; c.beginPath(); c.moveTo(x, 14); c.lineTo(x, TL_H); c.stroke();
        if (ppb * 4 > 26 || barNo % 2 === 1) { c.fillStyle = 'rgba(255,255,255,.62)'; c.textAlign = 'left'; c.fillText(String(barNo), x + 3, 13); }
      } else if (ppb >= 5) {
        c.strokeStyle = 'rgba(255,255,255,.1)'; c.beginPath(); c.moveTo(x, RULER); c.lineTo(x, TL_H); c.stroke();
      }
    }
    // seconds
    c.fillStyle = 'rgba(163,159,189,.9)'; c.textAlign = 'center';
    const every = ppb / t > 60 ? 1 : ppb / t > 22 ? 2 : 5;
    for (let s = every; s <= nb * t; s += every) c.fillText(s + 's', xOfBeat(s / t), 1);
    // lane labels
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = '700 9.5px ui-monospace, Consolas, monospace';
    c.fillStyle = 'rgba(255,255,255,.34)';
    const lx = $('tlScroll').scrollLeft + 4;                 // lane names stay in view when zoomed, on a backing
    for (const [txt, yy] of [['SMASHES', LANE_Y + 7], ['FLASHES', FL_Y + 7], ['PREVIEW', SIM_Y + 7]]) {
      c.font = '700 10px ui-monospace, Consolas, monospace';
      const tw = c.measureText(txt).width + 10;
      c.fillStyle = 'rgba(7,6,13,.85)'; roundRect(c, lx, yy - 7, tw, 14, 4); c.fill();
      c.fillStyle = 'rgba(255,255,255,.62)'; c.fillText(txt, lx + 5, yy);
    }
    // sections
    const last = S.sections.length - 1;
    S.sections.forEach((s, i) => {
      const x0 = xOfBeat(s.b), w = s.n * ppb, y = LANE_Y + 12, h = LANE_H - 18;
      const gr = c.createLinearGradient(x0, y, x0 + w, y + h);
      if (i === last) { gr.addColorStop(0, '#ff3dbb'); gr.addColorStop(1, '#9a5cff'); } else { gr.addColorStop(0, '#b9a7ff'); gr.addColorStop(1, '#35c8ff'); }
      c.globalAlpha = s.rate === 1 ? 0.72 : 1;
      c.fillStyle = gr; roundRect(c, x0 + 0.5, y, Math.max(3, w - 1), h, 7); c.fill();
      c.globalAlpha = 1;
      if (i === sel) { c.strokeStyle = '#fff'; c.lineWidth = 2; roundRect(c, x0 + 0.5, y, Math.max(3, w - 1), h, 7); c.stroke(); c.lineWidth = 1; }
      if (w > 24) {
        c.fillStyle = '#0b0816'; c.font = '800 11px Montserrat, system-ui, sans-serif'; c.textAlign = 'center';
        const fl = '';
        const label = [(i === last ? 'final ' : '') + s.rate + '×  ' + s.n + ' beats' + fl, s.rate + '×  ' + s.n + fl, s.rate + '×' + fl, s.rate + '×'].find((txt) => c.measureText(txt).width < w - 10);
        if (label) c.fillText(label, x0 + w / 2, y + h / 2 + 1);
      }
    });
    // flash zones
    S.zones.forEach((z, i) => {
      const x0 = xOfBeat(z.b), w = z.n * ppb, y = FL_Y + 11, h = FL_H - 15;
      c.fillStyle = z.every === 0 ? 'rgba(255,255,255,.16)' : 'rgba(255,181,71,' + (0.35 + 0.3 * Math.min(1, z.strength)) + ')';
      roundRect(c, x0 + 0.5, y, Math.max(3, w - 1), h, 6); c.fill();
      if (i === selZone) { c.strokeStyle = '#fff'; c.lineWidth = 2; roundRect(c, x0 + 0.5, y, Math.max(3, w - 1), h, 6); c.stroke(); c.lineWidth = 1; }
      c.fillStyle = '#1a1206'; c.font = '700 10.5px ui-monospace, Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const label = [zoneLabel(z) + ' ' + z.strength.toFixed(1) + '×', zoneLabel(z)].find((txt) => c.measureText(txt).width < w - 8);
      if (label) c.fillText(label, x0 + w / 2, y + h / 2 + 1);
    });
    // what the preview did: when the ball was really out, every wall bounce, and the end of the reel
    if (R) {
      c.fillStyle = 'rgba(88,227,162,.7)';
      let on = -1;
      for (let f = 0; f <= R.frames; f++) {
        const o = f < R.frames && R.out[f] > 0.5;
        if (o && on < 0) on = f;
        if (!o && on >= 0) { c.fillRect(xOfBeat(on / FPS / t), SIM_Y + 14, Math.max(1, (f - on) / FPS / t * ppb), 10); on = -1; }
      }
      c.fillStyle = '#ffc15a';
      for (let i = 0; i < R.bounce_t.length; i++) c.fillRect(Math.round(xOfBeat(R.bounce_t[i] / t)), SIM_Y + 26, 1.5, 11);
      if (R.finish_f != null) {
        const xe = xOfBeat(R.duration / t);
        if (R.loop) {                                          // the loop back to the start
          const x0 = xOfBeat(R.finish_f / FPS / t);
          c.save(); c.beginPath(); c.rect(x0, LANE_Y + 12, xe - x0, LANE_H - 18); c.clip();
          c.strokeStyle = 'rgba(255,255,255,.4)';
          for (let xx = x0 - LANE_H; xx < xe; xx += 6) { c.beginPath(); c.moveTo(xx, LANE_Y + LANE_H); c.lineTo(xx + LANE_H, LANE_Y); c.stroke(); }
          c.restore();
          c.strokeStyle = 'rgba(255,255,255,.45)'; roundRect(c, x0 + 0.5, LANE_Y + 12, Math.max(3, xe - x0 - 1), LANE_H - 18, 7); c.stroke();
        }
        c.strokeStyle = 'rgba(255,255,255,.7)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(xe, RULER); c.lineTo(xe, TL_H); c.stroke(); c.setLineDash([]);
        c.fillStyle = 'rgba(255,255,255,.75)'; c.textAlign = 'right'; c.font = '600 10.5px ui-monospace, Consolas, monospace';
        c.fillText('reel ends ' + R.duration.toFixed(1) + ' s', xe - 5, SIM_Y + 7);
      }
    }
    drawOver();
    placeHead();
  }

  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  function drawOver() {
    const c = oc, w = over.width / dpr, h = 64;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const total = A ? A.duration : (S.song ? S.song.duration : S.start + S.length);
    if (A) {
      const per = A.frames / w;
      c.fillStyle = 'rgba(185,167,255,.55)';
      for (let x = 0; x < w; x++) {
        let pk = 0;
        for (let i = Math.floor(x * per), z = Math.min(A.frames, Math.floor((x + 1) * per) + 1); i < z; i += 3) if (A.peaks[i] > pk) pk = A.peaks[i];
        const hh = Math.max(1, pk * (h - 10));
        c.fillRect(x, h / 2 - hh / 2, 1, hh);
      }
    } else {
      c.fillStyle = 'rgba(255,255,255,.4)'; c.font = '600 12px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const msg = 'The whole song appears here once you drop it in the Song tab', mw = c.measureText(msg).width + 20;
      c.fillStyle = 'rgba(7,6,13,.9)'; roundRect(c, w / 2 - mw / 2, h / 2 - 11, mw, 22, 6); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillText(msg, w / 2, h / 2);
    }
    const x0 = S.start / total * w, x1 = Math.min(w, (S.start + nBeats() * T()) / total * w);
    c.fillStyle = 'rgba(7,6,13,.62)'; c.fillRect(0, 0, x0, h); c.fillRect(x1, 0, w - x1, h);
    c.strokeStyle = '#fff'; c.lineWidth = 2; roundRect(c, x0 + 1, 1, Math.max(4, x1 - x0 - 2), h - 2, 6); c.stroke(); c.lineWidth = 1;
    c.fillStyle = '#fff'; roundRect(c, x1 - 5, h / 2 - 12, 8, 24, 3); c.fill();       // the grip: drag to change the reel's length
    c.fillStyle = 'rgba(7,6,13,.8)'; c.fillRect(x1 - 3, h / 2 - 6, 1, 12); c.fillRect(x1, h / 2 - 6, 1, 12);
    c.fillStyle = '#fff'; c.font = '700 10.5px ui-monospace, Consolas, monospace'; c.textAlign = 'left'; c.textBaseline = 'top';
    c.fillText('reel: ' + fmt(S.start) + ' to ' + fmt(S.start + (reelLength() || nBeats() * T())), Math.min(x0 + 6, w - 150), 5);
  }

  function placeHead() { $('playhead').style.transform = 'translateX(' + xOfBeat(now() / T()) + 'px)'; }

  /* pointer work on the timeline */
  let drag = null;
  const local = (ev, el) => { const r = el.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  function hitSection(x) {
    for (let i = 0; i < S.sections.length; i++) {
      const s = S.sections[i], x0 = xOfBeat(s.b), x1 = xOfBeat(s.b + s.n);
      if (x >= x0 - 3 && x <= x1 + 3) {
        const grip = Math.min(8, (x1 - x0) / 3);
        return { i, part: x < x0 + grip ? 'l' : x > x1 - grip ? 'r' : 'm' };
      }
    }
    return null;
  }
  const GAPB = 2;                                           // beats the ball needs inside between two sections, to line up on the beat
  const bounds = (i) => ({                                   // the free beats around section i
    lo: i > 0 ? S.sections[i - 1].b + S.sections[i - 1].n + GAPB : GAPB,
    hi: i < S.sections.length - 1 ? S.sections[i + 1].b - GAPB : nBeats(),
  });

  tl.addEventListener('pointerdown', (ev) => {
    const p = local(ev, tl);
    tl.setPointerCapture(ev.pointerId);
    if (p.y >= FL_Y && p.y <= FL_Y + FL_H) { zoneDown(p); return; }
    if (p.y < LANE_Y || p.y > LANE_Y + LANE_H) {
      drag = { kind: 'seek' };
      seek(clamp(beatAtX(p.x), 0, nBeats()) * T());
      return;
    }
    const hit = hitSection(p.x);
    selZone = -1;
    if (hit) {
      sel = hit.i;
      const s = S.sections[hit.i];
      drag = { kind: hit.part, i: hit.i, b0: s.b, n0: s.n, grab: beatAtX(p.x), moved: false };
    } else {
      const b = clamp(snapF(beatAtX(p.x), true), 0, nBeats() - 1);
      let lo = GAPB, hi = nBeats();
      S.sections.forEach((s) => { if (s.b + s.n <= b) lo = Math.max(lo, s.b + s.n + GAPB); if (s.b > b) hi = Math.min(hi, s.b - GAPB); });
      if (b < lo || b >= hi) {                               // too close to a neighbour: just deselect
        sel = -1; drag = { kind: 'none' }; updateSel(); drawTL();
        toast('Leave at least ' + GAPB + ' beats between sections, so the ball can line up on the beat');
        return;
      }
      const inLoud = beatEnergy(nBeats()).energy[b] >= 0.75;
      S.sections.push({ b, n: 1, rate: inLoud ? 2 : 1, o: {}, fresh: true });
      S.sections.sort((x, y) => x.b - y.b);
      sel = S.sections.findIndex((s) => s.fresh);
      delete S.sections[sel].fresh;
      drag = { kind: 'new', i: sel, origin: b, lo, hi, x0: p.x, moved: false };
    }
    updateSel(); drawTL();
  });

  tl.addEventListener('pointermove', (ev) => {
    const p = local(ev, tl);
    if (!drag) {
      const inLane = p.y >= LANE_Y && p.y <= LANE_Y + LANE_H, inFl = p.y >= FL_Y && p.y <= FL_Y + FL_H;
      const hit = inLane ? hitSection(p.x) : inFl ? hitZone(p.x) : null;
      tl.style.cursor = hit ? (hit.part === 'm' ? 'grab' : 'ew-resize') : (inLane || inFl) ? 'crosshair' : 'pointer';
      return;
    }
    if (drag.kind === 'seek') { seek(clamp(beatAtX(p.x), 0, nBeats()) * T()); return; }
    if (drag.kind === 'none') return;
    if (drag.zone) { zoneMove(p); return; }
    const s = S.sections[drag.i], bx = beatAtX(p.x);
    if (drag.kind === 'new') {
      if (Math.abs(p.x - drag.x0) > 4) drag.moved = true;
      const b = clamp(snapF(bx), drag.lo, drag.hi);
      if (b > drag.origin) { s.b = drag.origin; s.n = b - drag.origin; } else { s.b = Math.min(b, drag.origin); s.n = Math.max(1, drag.origin + 1 - s.b); }
    } else {
      const df = bx - drag.grab, lim = bounds(drag.i);
      if (Math.round(df) !== 0) drag.moved = true;
      if (drag.kind === 'm') s.b = clamp(snapF(drag.b0 + df), lim.lo, lim.hi - s.n);
      if (drag.kind === 'l') { const nbv = clamp(snapF(drag.b0 + df), lim.lo, drag.b0 + drag.n0 - 1); s.n = drag.b0 + drag.n0 - nbv; s.b = nbv; }
      if (drag.kind === 'r') s.n = clamp(snapF(drag.b0 + drag.n0 + df) - s.b, 1, lim.hi - s.b);
    }
    updateSel(); drawTL();
  });

  /* ---- flash zones: drawn in the FLASHES lane, beats like the sections, never overlapping */
  const EVERY_NAMES = { '0.5': '½ beat', '1': 'every beat', '2': '2 beats', '4': 'bar', '0': 'off' };
  const zoneLabel = (z) => ((z.latch || 'grid') === 'grid' ? EVERY_NAMES[String(z.every)] || String(z.every) : ({ bass_level: 'bass level', kick: 'kick', snare: 'snare', hat: 'hats', drums: 'drums', bass: 'bass notes', vocals: 'vocals', other: 'melody' })[z.latch]) + (z.offset ? ' ' + (z.offset > 0 ? '+' : '') + z.offset + 'ms' : '');
  function hitZone(x) {
    for (let i = 0; i < S.zones.length; i++) {
      const z = S.zones[i], x0 = xOfBeat(z.b), x1 = xOfBeat(z.b + z.n);
      if (x >= x0 - 3 && x <= x1 + 3) { const grip = Math.min(8, (x1 - x0) / 3); return { i, part: x < x0 + grip ? 'l' : x > x1 - grip ? 'r' : 'm' }; }
    }
    return null;
  }
  const zoneBounds = (i) => ({ lo: i > 0 ? S.zones[i - 1].b + S.zones[i - 1].n : 0, hi: i < S.zones.length - 1 ? S.zones[i + 1].b : nBeats() });
  function zoneDown(p) {
    const hit = hitZone(p.x);
    sel = -1;
    if (hit) {
      selZone = hit.i;
      const z = S.zones[hit.i];
      drag = { zone: true, kind: hit.part, i: hit.i, b0: z.b, n0: z.n, grab: beatAtX(p.x), moved: false };
    } else {
      const b = clamp(snapF(beatAtX(p.x), true), 0, nBeats() - 1);
      if (S.zones.some((z) => b >= z.b && b < z.b + z.n)) { drag = { kind: 'none' }; return; }
      const g = globalSpec();
      S.zones.push({ b, n: 1, latch: g.latch === 'bass_level' ? 'kick' : g.latch, every: g.every || 1, strength: g.strength, offset: 0, fresh: true });
      S.zones.sort((x, y) => x.b - y.b);
      selZone = S.zones.findIndex((z) => z.fresh); delete S.zones[selZone].fresh;
      const lim = zoneBounds(selZone);
      drag = { zone: true, kind: 'new', i: selZone, origin: b, lo: lim.lo, hi: lim.hi, x0: p.x, moved: false };
    }
    updateSel(); drawTL();
  }
  function zoneMove(p) {
    const z = S.zones[drag.i], bx = beatAtX(p.x);
    if (drag.kind === 'new') {
      if (Math.abs(p.x - drag.x0) > 4) drag.moved = true;
      const b = clamp(snapF(bx), drag.lo, drag.hi);
      if (b > drag.origin) { z.b = drag.origin; z.n = b - drag.origin; } else { z.b = Math.max(drag.lo, Math.min(b, drag.origin)); z.n = Math.max(1, drag.origin + 1 - z.b); }
    } else {
      const df = bx - drag.grab, lim = zoneBounds(drag.i);
      if (Math.round(df) !== 0) drag.moved = true;
      if (drag.kind === 'm') z.b = clamp(snapF(drag.b0 + df), lim.lo, lim.hi - z.n);
      if (drag.kind === 'l') { const nb = clamp(snapF(drag.b0 + df), lim.lo, drag.b0 + drag.n0 - 1); z.n = drag.b0 + drag.n0 - nb; z.b = nb; }
      if (drag.kind === 'r') z.n = clamp(snapF(drag.b0 + drag.n0 + df) - z.b, 1, lim.hi - z.b);
    }
    updateSel(); drawTL(); reflash();
  }

  function snapF(f, floor) {                                // a beat from a fractional beat; near a bar line (Snap on), onto it
    const r = floor ? Math.floor(f) : Math.round(f);
    if (!$('togSnap').checked) return r;
    const bar = Math.round(f) + [0, 1, 2, 3].map((d) => d).find((d) => barOf(Math.round(f) + d) === 0);
    const near = [bar - 4, bar].reduce((a, x) => (Math.abs(x - f) < Math.abs(a - f) ? x : a));
    return Math.abs(near - f) < 0.45 ? near : r;
  }
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'none') return;
    if (d.zone) {                                            // a flash zone: a plain click in the lane makes none
      if (d.kind === 'new' && !d.moved) { S.zones.splice(d.i, 1); selZone = -1; }
      updateSel(); drawTL(); reflash(); save(); recordHistory();
      return;
    }
    if (d.kind === 'new' && !d.moved) {                      // a plain click in the lane: no 1-beat section, just deselect
      S.sections.splice(d.i, 1); sel = -1; updateSel(); drawTL();
      return;
    }
    if (d.kind !== 'seek' && d.moved) requestSim();
    updateSel(); drawTL();
  };
  tl.addEventListener('pointerup', endDrag);
  tl.addEventListener('pointercancel', endDrag);

  /* the whole-song strip: drag the window */
  let odrag = null;
  const overTime = (ev) => { const p = local(ev, over), total = A ? A.duration : (S.song ? S.song.duration : S.start + S.length); return p.x / over.clientWidth * total; };
  function moveWindow(t, fine) {
    const tt = T(), unit = fine ? tt : 4 * tt, total = A ? A.duration : 1e9;
    let st = S.anchor + Math.round((t - S.anchor) / unit) * unit;
    while (st < 0) st += unit;
    while (st + 20 > total && st - unit >= 0) st -= unit;
    S.start = st;
    S.length = clamp(S.length, LEN_MIN, Math.max(LEN_MIN, total - st));     // no upper cap: up to the end of the song
  }
  /* the window's right edge: drag it to make the reel longer or shorter. The smash sections stretch with it (same layout,
     scaled), so the reel's end follows the edge. Snaps to whole beats; from LEN_MIN s up to the end of the song. */
  const LEN_MIN = 10, EDGE_PX = 9;
  const winEndX = () => (S.start + nBeats() * T()) / (A ? A.duration : (S.song ? S.song.duration : S.start + S.length)) * over.clientWidth;
  const nearEnd = (ev) => Math.abs(local(ev, over).x - winEndX()) <= EDGE_PX;
  function resizeWindow(t) {
    const total = A ? A.duration : 1e9, tt = T();
    const len = clamp(Math.round((t - S.start) / tt) * tt, LEN_MIN, Math.max(LEN_MIN, total - S.start));
    S.length = len;
    const z = odrag.z, nb = nBeats();
    if (!z.secs.length) return;
    // the first smash stays where it is (the opening matters most); everything after it stretches so the last section's
    // end lands where the new length (minus the ending) puts it
    const b0 = z.secs[0].b, k = Math.max(0.05, (nb - z.tailBeats - b0) / Math.max(1, z.end0 - b0));
    const out = [];
    for (const s of z.secs) {
      const lo = out.length ? out[out.length - 1].b + out[out.length - 1].n + GAPB : GAPB;
      const b = Math.max(lo, b0 + Math.round((s.b - b0) * k)), n = Math.max(1, Math.round(s.n * k));
      if (b + n > nb) { if (b + 1 <= nb) out.push(Object.assign({}, s, { b, n: nb - b })); break; }
      out.push(Object.assign({}, s, { b, n }));
    }
    S.sections = out;
  }
  over.addEventListener('pointerdown', (ev) => {
    over.setPointerCapture(ev.pointerId);
    if (nearEnd(ev)) {                                       // resize from the right edge
      const secs = S.sections.map((s) => Object.assign({}, s)), end0 = secs.length ? secs[secs.length - 1].b + secs[secs.length - 1].n : 0;
      odrag = { resize: true, z: { secs, end0, tailBeats: Math.max(0, nBeats() - end0) } };
      over.style.cursor = 'ew-resize';
      return;
    }
    const t = overTime(ev), inside = t >= S.start && t <= S.start + nBeats() * T();
    odrag = { off: inside ? t - S.start : nBeats() * T() / 2 };
    if (!inside) moveWindow(t - odrag.off, ev.altKey);
    over.style.cursor = 'grabbing';
    layoutTL(); drawTL();
  });
  over.addEventListener('pointermove', (ev) => {
    if (!odrag) { over.style.cursor = nearEnd(ev) ? 'ew-resize' : 'grab'; over.title = nearEnd(ev) ? 'Drag to make the reel longer or shorter' : ''; return; }
    if (odrag.resize) resizeWindow(overTime(ev)); else moveWindow(overTime(ev) - odrag.off, ev.altKey);
    layoutTL(); drawTL();
  });
  const endOver = () => {
    if (!odrag) return;
    const was = odrag.resize;
    odrag = null; over.style.cursor = 'grab'; pause(); playT = Math.min(playT, endT());
    if (was) { if (sel >= S.sections.length) sel = -1; updateSel(); syncInputs(); save(); recordHistory(); }
    requestSim();
  };
  over.addEventListener('pointerup', endOver);
  over.addEventListener('pointercancel', endOver);

  /* ------------------------------------------------------------------ panels */
  /* ------------------------------------------------------------------ the inspector: one section's settings */
  // Engine defaults (engine/sim.py Params), as full opening widths in degrees. A section only stores what it changes.
  const SEC_KEYS = ['gap', 'slot', 'slot_grow', 'fan', 'max', 'rough', 'jitter', 'lean', 'twist', 'jump'];
  const secDefault = (key, i) => ({
    gap: S.feel.gap, slot: 18, slot_grow: 0.12, fan: 0.44, max: i === S.sections.length - 1 ? 208 : 68,
    rough: 1, jitter: 4, lean: 0, twist: 0, jump: null,
  })[key];
  const secVal = (i, key) => { const o = (S.sections[i] && S.sections[i].o) || {}; return o[key] != null ? o[key] : secDefault(key, i); };
  const PRESETS = {
    needle: { gap: 5.6, slot: 40, slot_grow: 0, fan: 0.16, max: 26, rough: 0.3, jitter: 1, lean: 0, twist: 0 },
    tight: { gap: 6.4, slot: 24, slot_grow: 0.06, fan: 0.3, max: 44, rough: 0.6, jitter: 3, lean: 0, twist: 0 },
    default: {},
    wide: { gap: 16, slot: 6, slot_grow: 0.3, fan: 1.0, max: 140, rough: 1.2, jitter: 6, lean: 0, twist: 0 },
    chaos: { gap: 8, slot: 10, slot_grow: 0.2, fan: 0.8, max: 120, rough: 3, jitter: 18, lean: 0.5, twist: 0 },
    spiral: { gap: 7, slot: 10, slot_grow: 0.1, fan: 0.35, max: 60, rough: 0.6, jitter: 2, lean: 0, twist: 1.6 },
  };
  const TWIST_MAX = 2.0, GAP_MIN = 5.4;
  const twistGap = (tw) => 2 * (Math.min(TWIST_MAX, Math.abs(tw)) * 2.3 + 0.9);   // engine/sim.py twist_core, as a full width
  const effGap = (i) => { const g = Math.max(GAP_MIN, secVal(i, 'gap')), tw = secVal(i, 'twist'); return tw ? Math.max(g, twistGap(tw)) : g; };
  const SLIDERS = [
    ['secGap', 'gap', (v, i) => v.toFixed(1) + '°' + (effGap(i) > Math.max(GAP_MIN, v) + 0.05 ? ' → ' + effGap(i).toFixed(1) + '° with the twist' : '')],
    ['secSlot', 'slot', (v) => Math.round(v) + ' rings'],
    ['secSlotGrow', 'slot_grow', (v) => v.toFixed(2) + '° / ring'],
    ['secFan', 'fan', (v) => v.toFixed(2) + '° / ring'],
    ['secMax', 'max', (v) => Math.round(v) + '°'],
    ['secRough', 'rough', (v) => v.toFixed(2) + '×'],
    ['secJitter', 'jitter', (v) => v.toFixed(1) + '°'],
    ['secLean', 'lean', (v) => (v === 0 ? 'centred' : (v < 0 ? 'left ' : 'right ') + Math.abs(v).toFixed(2))],
    ['secTwist', 'twist', (v) => (v === 0 ? 'none' : (v > 0 ? '+' : '') + v.toFixed(2) + '° / ring')],
  ];
  const secColour = (i) => (i === S.sections.length - 1 ? '#ff3dbb' : '#b9a7ff');

  function updateSel() {
    const s = S.sections[sel], z = S.zones[selZone];
    $('inspEmpty').hidden = !!(s || z);
    $('inspSection').hidden = !s;
    $('inspZone').hidden = !z;
    if (z) {
      const t = T();
      $('zoneTitle').textContent = 'Flash zone · ' + (z.b * t).toFixed(1) + ' s → ' + ((z.b + z.n) * t).toFixed(1) + ' s · ' + z.n + ' beat' + (z.n > 1 ? 's' : '');
      const zl = z.latch || 'grid';
      document.querySelectorAll('#segZoneLatch .btn').forEach((b) => b.classList.toggle('on', b.dataset.latch === zl));
      $('outZoneLatch').textContent = LATCH_NAMES[zl] + (zl !== 'grid' && zl !== 'bass_level' && !(reelEvents(zl) || []).length ? ' (none found yet: drop the song)' : '');
      $('zoneEveryRow').hidden = zl !== 'grid';
      document.querySelectorAll('#segZoneFlash .btn').forEach((b) => b.classList.toggle('on', b.dataset.every === String(z.every)));
      $('outZoneFlash').textContent = EVERY_NAMES[String(z.every)] || '';
      if (document.activeElement !== $('zoneOffset')) $('zoneOffset').value = z.offset || 0;
      $('outZoneOffset').textContent = z.offset ? (z.offset > 0 ? '+' : '') + z.offset + ' ms' : 'none';
      if (document.activeElement !== $('zoneStrength')) $('zoneStrength').value = z.strength;
      $('outZoneStrength').textContent = z.strength.toFixed(2) + '×';
    }
    if (!s) return;
    const t = T(), last = sel === S.sections.length - 1;
    $('secTitle').textContent = (last ? 'Final run' : 'Section ' + (sel + 1)) + ' · ' + (s.b * t).toFixed(1) + ' s → ' + ((s.b + s.n) * t).toFixed(1) + ' s · ' +
      s.n + ' beat' + (s.n > 1 ? 's' : '') + ' · ' + ringsIn(s) + ' rings';
    $('secSwatch').style.background = secColour(sel);
    document.querySelectorAll('#segRate .btn').forEach((b) => b.classList.toggle('on', +b.dataset.rate === s.rate));
    if (document.activeElement !== $('inSecStart')) $('inSecStart').value = s.b;
    if (document.activeElement !== $('inSecLen')) $('inSecLen').value = s.n;
    for (const [id, key, fmtV] of SLIDERS) {
      const v = secVal(sel, key);
      if (document.activeElement !== $(id)) $(id).value = v;
      $('out' + id.slice(0, 1).toUpperCase() + id.slice(1)).textContent = fmtV(+v, sel);
    }
    const jump = secVal(sel, 'jump'), fixed = jump != null;
    document.querySelectorAll('#segJump .btn').forEach((b) => b.classList.toggle('on', (b.dataset.jump === 'fixed') === fixed));
    $('secJump').disabled = !fixed || sel === 0;
    if (fixed && document.activeElement !== $('secJump')) $('secJump').value = jump;
    let jt = fixed ? (jump > 0 ? '+' : '') + Math.round(jump) + '°' : 'random';
    if (fixed && sel > 0) {                                  // the engine keeps a fixed turn far enough that a ring blocks the ball
      const need = (Math.max(GAP_MIN, effGap(sel - 1)) + effGap(sel)) / 2 + 3.6;
      if (Math.abs(((jump + 540) % 360) - 180) < need) jt += ' → ' + (jump < 0 ? '−' : '') + need.toFixed(0) + '° (closest that still blocks the ball)';
    }
    if (sel === 0) jt = 'first section: placed at random';
    $('outSecJump').textContent = jt;
    const o = s.o || {}, keys = Object.keys(o).filter((k) => o[k] != null);
    const match = Object.keys(PRESETS).find((name) => {
      const pr = PRESETS[name], pk = Object.keys(pr);
      return name === 'default' ? !keys.filter((k) => k !== 'jump').length : pk.every((k) => o[k] === pr[k]) && keys.filter((k) => k !== 'jump').every((k) => k in pr);
    });
    document.querySelectorAll('#secPresets [data-preset]').forEach((b) => b.classList.toggle('on', b.dataset.preset === match));
    drawShape();
  }

  /* A diagram of the section's opening: ring number upward, angle across. Rings are drawn as lines, the gap as the
     dark wedge, with the same widths, lean and twist the engine uses; the edges get an illustrative roughness. */
  function drawShape() {
    const cv = $('secShape'), s = S.sections[sel];
    if (!s || !cv.clientWidth) return;
    const dprS = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dprS)) { cv.width = Math.round(w * dprS); cv.height = Math.round(h * dprS); }
    const c = cv.getContext('2d');
    c.setTransform(dprS, 0, 0, dprS, 0, 0);
    c.clearRect(0, 0, w, h);
    const n = Math.min(ringsIn(s), 150), last = sel === S.sections.length - 1;
    const gap = effGap(sel) / 2, slot = secVal(sel, 'slot'), sg = secVal(sel, 'slot_grow') / 2, fan = secVal(sel, 'fan') / 2;
    const cap = Math.max(gap, secVal(sel, 'max') / 2), rough = secVal(sel, 'rough'), jit = secVal(sel, 'jitter'), lean = secVal(sel, 'lean'), tw = secVal(sel, 'twist');
    const span = Math.min(180, Math.max(40, cap * 1.25 + Math.abs(tw) * n * 0.5 + 8));   // degrees shown either side
    const xOf = (deg) => w / 2 + deg / span * (w / 2 - 6);
    const rows = Math.min(n, 60), pitchY = (h - 22) / rows;
    let seed = 7 + sel * 13;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let block = 0, blockLeft = 0, blockOff = 0;
    for (let r = 0; r < rows; r++) {
      const m = Math.round(r * n / rows);
      const half = Math.min(cap, gap + sg * Math.min(m, slot) + fan * Math.max(0, m - slot));
      if (blockLeft <= 0) { blockLeft = 55 + rnd() * 45; blockOff = block++ ? (rnd() * 2 - 1) * jit : 0; }
      blockLeft -= n / rows;
      const fanPart = Math.max(0, half - gap);
      let hl = gap + fanPart * (1 - lean), hr = gap + fanPart * (1 + lean);
      const k = Math.min(1, half / 13);
      hl += Math.max(-hl + gap, (rnd() * 2 - 1) * 2.2 * rough * k); hr += Math.max(-hr + gap, (rnd() * 2 - 1) * 2.2 * rough * k);
      const centre = blockOff + tw * m;
      const y = h - 12 - r * pitchY;
      c.strokeStyle = r === 0 ? 'rgba(255,255,255,.95)' : 'rgba(185,167,255,' + (0.85 - 0.45 * r / rows) + ')';
      c.lineWidth = Math.max(1, Math.min(2.2, pitchY * 0.55));
      c.beginPath();
      const a0 = xOf(centre - hl), a1 = xOf(centre + hr);
      c.moveTo(2, y); c.lineTo(Math.max(2, a0), y);
      c.moveTo(Math.min(w - 2, a1), y); c.lineTo(w - 2, y);
      c.stroke();
    }
    // the ball, to scale, at the first ring: does it fit?
    const ballDeg = 18 / 267 * 180 / Math.PI;
    c.fillStyle = '#fff';
    c.shadowColor = 'rgba(53,200,255,.9)'; c.shadowBlur = 8;
    c.beginPath(); c.arc(xOf(0), h - 5, Math.max(2.5, (xOf(ballDeg / 2) - xOf(0))), 0, Math.PI * 2); c.fill();
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,.55)'; c.font = '600 10px ui-monospace, Consolas, monospace'; c.textAlign = 'left'; c.textBaseline = 'top';
    c.fillText(n + ' rings' + (n < ringsIn(s) ? ' (first ' + n + ')' : ''), 6, 4);
    c.textAlign = 'right'; c.fillText('±' + Math.round(span) + '°', w - 6, 4);
    if (last) { c.textAlign = 'left'; c.fillStyle = 'rgba(255,61,187,.8)'; c.fillText('final run', 6, 16); }
  }

  /* ------------------------------------------------------------------ undo / redo */
  const past = [], future = [];
  let lastSnap = null, histTimer = 0, restoring = false;
  const snapNow = () => JSON.stringify(projectState());
  function recordHistory() {                                  // debounced: one step per pause in editing
    if (restoring) return;
    clearTimeout(histTimer);
    histTimer = setTimeout(() => {
      const cur = snapNow();
      if (lastSnap === null) { lastSnap = cur; updateUndo(); return; }
      if (cur === lastSnap) return;
      past.push(lastSnap); if (past.length > 200) past.shift();
      future.length = 0; lastSnap = cur; updateUndo();
    }, 350);
  }
  function restore(snap) {
    const p = JSON.parse(snap);
    restoring = true;
    Object.assign(S, { id: p.id, title: p.title, artist: p.artist, bpm: p.bpm, anchor: p.anchor, start: p.start, length: p.length,
      sections: p.sections.map((s) => ({ b: s.b, n: s.n, rate: s.rate, o: Object.assign({}, s.o || {}) })), zones: (p.zones || []).map((z) => Object.assign({}, z)), feel: Object.assign({}, p.feel), loop: p.loop });
    if (selZone >= S.zones.length) selZone = -1;
    if (sel >= S.sections.length) sel = S.sections.length - 1;
    syncInputs(); layoutTL(); drawAll(); requestSim(0);
    lastSnap = snap; restoring = false; updateUndo();
  }
  function undo() { clearTimeout(histTimer); const cur = snapNow(); if (cur !== lastSnap && lastSnap) { past.push(lastSnap); lastSnap = cur; } if (!past.length) return; future.push(snapNow()); restore(past.pop()); toast('Undone'); }
  function redo() { if (!future.length) return; past.push(snapNow()); restore(future.pop()); toast('Redone'); }
  function resetHistory() { past.length = 0; future.length = 0; clearTimeout(histTimer); lastSnap = null; recordHistory(); updateUndo(); }
  function updateUndo() { $('btnUndo').disabled = !past.length; $('btnRedo').disabled = !future.length; }


  function renderChecks() {
    const out = [], t = T(), sec = S.sections;
    const add = (level, html) => out.push('<li class="' + level + '"><i></i><span>' + html + '</span></li>');
    if (!sec.length) add('warn', 'No sections yet. Drag in the <b>smashes</b> lane, or press <b>Auto-fill</b>.');
    else {
      const first = sec[0].b * t;
      add(first >= 1.8 && first <= 3 ? 'ok' : 'warn', 'First smash at <b>' + first.toFixed(1) + ' s</b>' + (first >= 1.8 && first <= 3 ? '' : '. The account we studied has it at about 2.2 s; later than 3 s risks people swiping away.'));
      let tight = 0, wait = sec[0].b;
      for (let i = 1; i < sec.length; i++) { const gap = sec[i].b - (sec[i - 1].b + sec[i - 1].n); if (gap < 2) tight++; wait = Math.max(wait, gap); }
      if (sec[0].b < 2) tight++;
      add(tight ? 'bad' : 'ok', tight ? '<b>' + tight + ' gap' + (tight > 1 ? 's are' : ' is') + ' under 2 beats.</b> The ball needs 2 beats inside to line up the next escape on the beat.' : 'Every gap between sections is 2 beats or more');
      add(wait * t <= 3.2 ? 'ok' : 'warn', 'Longest wait with the ball inside: <b>' + (wait * t).toFixed(1) + ' s</b>' + (wait * t <= 3.2 ? '' : '. Long waits felt empty in the Clarity reel.'));
      const fin = sec[sec.length - 1], finS = fin.n * t;
      add(finS >= 3 ? 'ok' : 'warn', 'Final run: <b>' + finS.toFixed(1) + ' s</b>' + (finS >= 3 ? '' : ' (3 s or more reads better)'));
      const fresh = R && !simBusy && $('stale').hidden;
      const len = reelLength(), rings = fresh ? R.N : sec.reduce((a, s, i) => a + ringsIn(s) + (i < sec.length - 1 ? 11 : 0), 0);
      add(len >= 45 && len <= 63 ? 'ok' : 'warn', 'Reel length: <b>' + len.toFixed(1) + ' s</b>, counting down from ' + (fresh ? '' : 'about ') + '<b>' + rings.toLocaleString('en-US') + '</b> rings' + (len >= 45 && len <= 63 ? '' : '. Allowed; just for reference, the reels we studied ran 58–64 s. Drag the white grip on the song strip to change the length.'));
      if (A && S.start + len > A.duration) add('bad', 'The reel runs past the end of the song');
      if (S.loop) {
        const lead = loopTail() * t;
        add(S.start >= lead ? 'ok' : 'warn', S.start >= lead ? 'Loops: after 0 the rings come back over <b>' + loopTail() + ' beats</b> and the song runs back into the reel\'s start'
          : 'Loops, but the song has nothing to run back in from: the reel starts less than ' + lead.toFixed(1) + ' s into the song, so the ending only fades it. Start the reel a bar or two later.');
      }
    }
    if (simError) add('bad', 'The preview could not be calculated for this plan. Try moving or shortening the last sections, or Shuffle. <small>(' + simError.replace(/[<>&]/g, '').slice(0, 120) + ')</small>');
    else if (R && sec.length) {
      const late = R.escape_ms.filter((m) => m > 35).length;
      const okEsc = R.escapes === sec.length && !late && !R.off_plan;
      add(okEsc ? 'ok' : 'bad', okEsc ? 'Preview: all <b>' + R.escapes + '</b> smashes start on the beat (worst ' + Math.max.apply(null, R.escape_ms).toFixed(0) + ' ms)'
        : 'Preview: <b>' + R.escapes + ' of ' + sec.length + '</b> smashes happened, ' + (late + R.off_plan) + ' off the beat. Give the ball more beats inside before the late ones, or press Shuffle.');
      if (R.overlaps) add('bad', 'The ball crossed a ring in ' + R.overlaps + ' frames. Press Shuffle or widen the gap.');
      if (R.finish_f == null) add('bad', 'The count never reaches 0. The last section may be blocked; press Shuffle.');
      const og = R.bounces_off_grid_ms;
      if (S.feel.sync === 'drums') {
        if (!drumsAbs().length) add('warn', 'Bouncing on the drums, but no drum hits are known yet. Drop the song in the Song tab.');
        else if (R.bounces_on_drums) add('ok', '<b>' + R.bounces_on_drums.replace(' of ', '</b> of <b>') + '</b> wall bounces land on a drum hit. The ones before each escape that miss are kept on the beat grid so the escape stays on its beat.');
      } else if (og) add(og[2] ? 'warn' : 'ok', og[2] ? og[2] + ' wall bounces are off the beat grid' : 'All <b>' + R.bounces + '</b> wall bounces land on the beat grid');
    } else if (sec.length) add('wait', engineReady ? 'Preview is updating' : 'The engine is still loading (about 10 MB, once)');
    $('checks').innerHTML = out.join('');
    const len = reelLength();
    $('outReel').textContent = sec.length ? len.toFixed(1) + ' s · ' + sec.length + ' sections · ' + (R ? R.N.toLocaleString('en-US') + ' rings' : 'calculating') : 'no sections yet';
    $('clockEnd').textContent = '/ ' + fmt(endT());
  }

  function syncInputs() {
    $('inTitle').value = S.title; $('inArtist').value = S.artist; $('inId').value = S.id;
    $('inBpm').value = +S.bpm.toFixed(3);
    $('inGap').value = S.feel.gap; $('inSpin').value = S.feel.spin;
    const balls = (S.feel.gap * DEG * 276 / 18).toFixed(1);
    $('outGap').textContent = S.feel.gap.toFixed(1) + '° · ' + balls + ' ball widths';
    $('outSpin').textContent = S.feel.spin + '° a second';
    $('outSeed').textContent = '#' + S.feel.seed;
    const e = T() / S.feel.div, speed = clamp(1800 * e, 340, 508) / e;
    const bestDiv = [1, 2, 4].sort((a, b) => Math.abs(Math.log(clamp(1800 * T() / a, 340, 508) / (T() / a) / 1800)) - Math.abs(Math.log(clamp(1800 * T() / b, 340, 508) / (T() / b) / 1800)))[0];
    document.querySelectorAll('#segDiv .btn').forEach((b) => b.classList.toggle('on', +b.dataset.div === S.feel.div));
    document.querySelectorAll('#segLoop .btn').forEach((b) => b.classList.toggle('on', (b.dataset.loop === '1') === S.loop));
    document.querySelectorAll('#segSync .btn').forEach((b) => b.classList.toggle('on', b.dataset.sync === S.feel.sync));
    document.querySelectorAll('#segFlashLatch .btn').forEach((b) => b.classList.toggle('on', b.dataset.latch === (S.feel.flashLatch || 'bass_level')));
    $('flashEveryRow').hidden = (S.feel.flashLatch || 'bass_level') !== 'grid';
    document.querySelectorAll('#segFlash .btn').forEach((b) => b.classList.toggle('on', b.dataset.every === String(S.feel.flash)));
    if (document.activeElement !== $('inFlash')) $('inFlash').value = S.feel.flashStrength == null ? 1 : S.feel.flashStrength;
    $('outFlash').textContent = (S.feel.flashStrength == null ? 1 : S.feel.flashStrength).toFixed(2) + '×';
    if (document.activeElement !== $('inFlashDelay')) $('inFlashDelay').value = S.feel.flashDelay || 0;
    const secs = (v) => (v / 1000).toFixed(2) + ' s';
    const lo = fadeMs('loopOut'), loe = fadeMs('loopOutEnd'), li = fadeMs('loopIn'), le = fadeMs('loopEarly');
    for (const [id, v] of [['LoopOut', lo], ['LoopOutEnd', loe], ['LoopIn', li], ['LoopEarly', le]]) if (document.activeElement !== $('in' + id)) $('in' + id).value = v;
    $('outLoopOut').textContent = lo === 0 ? 'cut' : secs(lo);
    const side = (v) => (v === 0 ? 'at the loop point' : secs(Math.abs(v)) + (v > 0 ? ' before the loop point' : ' after the loop point'));
    $('outLoopOutEnd').textContent = side(loe);
    $('outLoopIn').textContent = li === 0 ? 'none (full at once)' : secs(li);
    $('outLoopEarly').textContent = side(le) + (le / 1000 > S.start + 0.01 ? ' (silent until the song starts)' : '');
    requestAnimationFrame(drawFade);
    $('loopFadeRow').hidden = !S.loop;
    document.querySelectorAll('#segMuffle .btn').forEach((b) => b.classList.toggle('on', (b.dataset.muffle === '1') === !!mfv('muffle')));
    $('muffleRow').hidden = !mfv('muffle');
    if (document.activeElement !== $('inMuffleHz')) $('inMuffleHz').value = hzToSlider(mfv('muffleHz'));
    if (document.activeElement !== $('inMuffleRise')) $('inMuffleRise').value = mfv('muffleRise');
    if (document.activeElement !== $('inMuffleFall')) $('inMuffleFall').value = mfv('muffleFall');
    const mhz = Math.round(mfv('muffleHz'));
    $('outMuffleHz').textContent = mhz.toLocaleString('en-US') + ' Hz' + (mhz <= 300 ? ' (very muffled)' : mhz <= 900 ? ' (next room)' : mhz <= 3000 ? ' (dull)' : ' (slight)');
    $('outMuffleRise').textContent = mfv('muffleRise') === 0 ? 'instant, on the escape' : secs(mfv('muffleRise')) + ' before the escape';
    $('outMuffleFall').textContent = mfv('muffleFall') === 0 ? 'instant' : secs(mfv('muffleFall'));
    if (document.activeElement !== $('inEndHold')) $('inEndHold').value = holdBars();
    { const hb = holdBars(), tl = Math.max(0, tailSeconds() - (S.loop ? (fadeMs('loopOutEnd') + fadeMs('loopOut')) / 1000 : 0.6));
      $('outEndHold').textContent = (hb === 0 ? 'none' : '+' + hb + (hb === 1 ? ' bar' : ' bars')) + ': fade starts ' + tl.toFixed(1) + ' s after the last smash'; }
    $('outFlashDelay').textContent = (S.feel.flashDelay || 0) === 0 ? 'none' : ((S.feel.flashDelay > 0 ? '+' : '') + S.feel.flashDelay + ' ms' + (S.feel.flashDelay > 0 ? ' (later)' : ' (earlier)'));
    const pxs = (v) => Math.round(v / 10) * 10;
    $('feelNote').innerHTML = (S.feel.sync === 'drums' ? 'Bouncing on the drums: each wall bounce lands on a drum hit when one is in reach, otherwise on the grid below. ' : '') + 'The ball meets the wall <b>' + S.feel.div + '</b> time' + (S.feel.div > 1 ? 's' : '') + ' a beat, so it flies at about <b>' + pxs(speed).toLocaleString('en-US') + ' px/s</b>' + (Math.abs(speed - 1800) < 150 ? ', about the speed of the reels we studied.' : ' (the reels we studied: about 1,800).') + (bestDiv !== S.feel.div ? ' At this tempo <b>' + bestDiv + ' a beat</b> is closest to that.' : '');
    const d = $('drop');
    d.classList.toggle('has', !!A); d.classList.toggle('want', !A && !!S.song);
    $('dropText').innerHTML = A ? '<b>' + esc(A.name) + '</b>' : S.song ? '<b>Drop "' + esc(S.song.name) + '"</b> to see and hear it' : '<b>Drop a song here</b> or click to choose one';
    $('dropSub').textContent = A ? fmt(A.duration) + ' long · drop another song to start over' : 'It stays on this computer. Nothing is uploaded.';
    $('cmd').textContent = 'python import_studio.py path\\to\\' + S.id + '.json path\\to\\' + (S.song ? S.song.name : 'song.mp3');
    updateSel();
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  function drawAll() { drawTL(); drawView(now()); renderChecks(); }

  async function autoFill() {
    if (!engineReady) { toast('The engine is still loading. Auto-fill will run when it is ready.'); pendingAuto = true; return; }
    try {
      const res = await call('auto', { song: JSON.stringify(songDict()), params: JSON.stringify(engineParams(false)) });
      S.sections = res.plan.map((r) => ({ b: r[0], n: r[1], rate: r[2] }));
      sel = -1;
      requestSim(0); drawAll(); updateSel();
    } catch (err) { toast('Auto-fill failed: ' + err.message); }
  }
  let pendingAuto = false;

  /* ------------------------------------------------------------------ saving, opening, exporting */
  function projectState() {
    return { v: 1, id: S.id, title: S.title, artist: S.artist, song: S.song, bpm: S.bpm, anchor: S.anchor, start: S.start,
      length: S.length, sections: S.sections.map((s) => ({ b: s.b, n: s.n, rate: s.rate, o: cleanOpts(s.o) })), zones: S.zones.map((z) => ({ b: z.b, n: z.n, latch: z.latch, every: z.every, strength: z.strength, offset: z.offset || 0 })), feel: S.feel, loop: S.loop };
  }
  function save() {
    let saved = S.saved;
    if (A) { const e = beatEnergy(nBeats() + 24); saved = { energy: e.energy, strength: e.strength, drums_abs: A.drums || [], events_abs: A.events || null }; }   // so a reload without the song keeps its loudness and drums
    const el = $('saveState');
    try {
      localStorage.setItem(STORE, JSON.stringify(Object.assign(projectState(), { saved })));
      el.className = 'save-state'; el.textContent = 'Saved'; el.title = 'Saved in this browser at ' + new Date().toLocaleTimeString() + '. Download render pack to keep a copy or move it to another computer.';
    } catch (e) {
      el.className = 'save-state is-error'; el.textContent = 'Not saved'; el.title = 'This browser is not letting the page save (private window or storage full). Download render pack to keep your work.';
    }
  }
  function applyProject(p, grid) {
    Object.assign(S, { id: p.id || 'ep002', title: p.title || '', artist: p.artist || '', song: p.song || null, bpm: +p.bpm || 128,
      anchor: +p.anchor || 0, start: +p.start || 0, length: +p.length || 60,
      sections: (p.sections || []).map((s) => ({ b: s.b | 0, n: Math.max(1, s.n | 0), rate: clamp(s.rate | 0, 1, 3), o: cleanOpts(s.o) })).sort((a, b) => a.b - b.b),
      feel: Object.assign({ gap: 6.4, spin: 26, div: 2, seed: 1, sync: 'grid', flash: 'bass', flashStrength: 1, flashDelay: 0 }, p.feel || {}), loop: p.loop !== false });
    if (S.feel.div === 1) S.feel.div = 2;
    if (!S.feel.flashLatch) { S.feel.flashLatch = S.feel.flash === 'bass' || S.feel.flash == null ? 'bass_level' : 'grid'; if (S.feel.flash === 'bass' || S.feel.flash == null) S.feel.flash = 1; }
    S.zones = (p.zones || []).map((z) => ({ b: z.b | 0, n: Math.max(1, z.n | 0), latch: z.latch || (z.every === 'bass' ? 'bass_level' : 'grid'), every: z.every === 'bass' ? 1 : z.every, strength: z.strength == null ? 1 : +z.strength, offset: +z.offset || 0 })).sort((a, b) => a.b - b.b);
    S.sections.forEach((s, i) => {                             // earlier per-section flashes become zones
      const o = s.o || {};
      if (o.flash_every == null && o.flash_strength == null) return;
      const end = i + 1 < S.sections.length ? S.sections[i + 1].b : nBeats();
      if (!S.zones.some((z) => z.b < end && s.b < z.b + z.n)) S.zones.push({ b: s.b, n: Math.max(1, end - s.b), every: o.flash_every != null ? o.flash_every : (S.feel.flash == null ? 'bass' : S.feel.flash), strength: o.flash_strength != null ? o.flash_strength : (S.feel.flashStrength == null ? 1 : S.feel.flashStrength) });
      delete o.flash_every; delete o.flash_strength;
    });
    S.zones.sort((a, b) => a.b - b.b);
    selZone = -1;
    S.saved = grid ? { energy: grid.energy, strength: grid.strength, drums_abs: grid.drums_abs || (grid.drums || []).map((h) => [h[0] + (+p.start || 0), h[1], h[2]]) } : (p.saved || null);
    if (A && !(S.song && (S.song.name === A.name || Math.abs(S.song.duration - A.duration) < 0.3))) A = null;
    sel = -1; R = null; pause(); playT = 0;
    syncInputs(); layoutTL(); drawAll(); requestSim(0);
    if (typeof resetHistory === 'function' && lastSnap !== undefined) setTimeout(resetHistory, 50);
  }

  function episodeFile() {
    const song = songDict(), nRings = R ? R.N : S.sections.reduce((a, s, i) => a + ringsIn(s) + (i < S.sections.length - 1 ? 11 : 0), 0);
    const half = S.feel.gap / 2 * DEG;
    const tags = ['#satisfying', '#ballsimulation', '#oddlysatisfying'];
    const tag = (s) => '#' + s.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (S.artist && tag(S.artist).length > 1) tags.push(tag(S.artist));
    if (S.title && tag(S.title).length > 1) tags.push(tag(S.title.replace(/\(.*?\)/g, '')));
    return {
      id: S.id, title: S.title || S.id,
      sim: { seed: S.feel.seed, plan: S.sections.map((s) => [s.b, s.n, s.rate]), sections: S.sections.map((s) => cleanOpts(s.o)), h_first: half, core: half, bounce_div: S.feel.div, w: S.feel.spin * DEG, sync: S.feel.sync },
      music: { pick: { artist: S.artist, title: S.title }, file: 'music/' + S.id + '/' + (S.song ? S.song.name : 'song.mp3'), start: +S.start.toFixed(4),
        duration: +Math.max(S.length, reelLength() + 0.5).toFixed(2), bpm: +S.bpm.toFixed(3), baked: true, backups: [],
        status: 'Timed by hand in the ring studio (soju.gg/rings). Baked into the video: a commercial song without our own licence may be muted by Instagram.',
        grid: Object.assign(song, { drums_abs: drumsAbs() }) },
      caption: 'One ball. ' + nRings.toLocaleString('en-US') + ' rings. 🌙\n\n' + (S.title || S.artist ? '🎵 ' + [S.artist, S.title].filter(Boolean).join(' – ') + '\n\n' : '') + 'Which song should the ball escape to next?\n\n' + tags.slice(0, 5).join(' '),
      look: Object.assign({ follow: 0.5, cam_speed: 2.5, muffle: { on: !!mfv('muffle'), cutoff_hz: mfv('muffleHz'), rise_ms: mfv('muffleRise'), fall_ms: mfv('muffleFall') }, flash: { every: S.feel.flash === 'bass' || S.feel.flash == null ? 1 : S.feel.flash, strength: S.feel.flashStrength == null ? 1 : S.feel.flashStrength, delay_ms: S.feel.flashDelay || 0,
        latch: S.feel.flashLatch || 'bass_level',
        zones: S.zones.map((z) => ({ start: +(z.b * T()).toFixed(4), end: +((z.b + z.n) * T()).toFixed(4), latch: z.latch || 'grid', every: z.every === 'bass' ? null : z.every, strength: z.strength, offset_ms: z.offset || 0 })) } }, S.loop ? { loop: { hold: loopTail() - 5, beats: loopTail(), fade_out_ms: fadeMs('loopOut'), fade_out_end_ms: fadeMs('loopOutEnd'), fade_in_ms: fadeMs('loopIn'), fade_in_early_ms: fadeMs('loopEarly'), hold_bars: holdBars() } } : { tail_s: +tailSeconds().toFixed(4), hold_bars: holdBars() }),
      studio: projectState(),
    };
  }

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ------------------------------------------------------------------ small things */
  let toastTimer = 0;
  function toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4200); }
  function showVeil(text) { $('veilText').textContent = text; $('veil').hidden = false; }
  function hideVeil() { $('veil').hidden = true; }

  function setBpm(v) {
    if (!(+v > 0)) { $('inBpm').value = +S.bpm.toFixed(3); return; }
    v = clamp(+v, 40, 240);
    const j = startIdx(), ratio = v / S.bpm;                 // sections stay at the same times in the song
    S.bpm = v; S.anchor = S.start - Math.round(j * ratio) * T();
    const nb = nBeats(), kept = [];
    for (const s of S.sections) {
      const b = Math.round(s.b * ratio), n = Math.max(1, Math.round(s.n * ratio));
      const lo = kept.length ? kept[kept.length - 1].b + kept[kept.length - 1].n + GAPB : GAPB;
      if (b >= lo && b + n <= nb) kept.push(Object.assign({}, s, { b, n }));
    }
    if (kept.length < S.sections.length) toast((S.sections.length - kept.length) + ' section' + (S.sections.length - kept.length > 1 ? 's' : '') + ' no longer fit and were removed');
    S.sections = kept;
    if (sel >= S.sections.length) sel = -1;
    syncInputs(); layoutTL(); drawAll(); requestSim();
    if (playing) { pause(); play(); }
  }

  /* ------------------------------------------------------------------ wiring */
  $('btnPlay').onclick = () => (playing ? pause() : play());
  $('togSong').onchange = () => { if (songGain) songGain.gain.value = $('togSong').checked ? 0.9 : 0; };
  $('fileSong').onchange = (e) => { if (e.target.files[0]) loadSong(e.target.files[0]); e.target.value = ''; };
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((n) => document.addEventListener(n, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((n) => document.addEventListener(n, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  document.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f) return;
    if (/\.json$/i.test(f.name)) openProject(f); else loadSong(f);
  });
  $('inTitle').oninput = (e) => { S.title = e.target.value; save(); };
  $('inArtist').oninput = (e) => { S.artist = e.target.value; save(); };
  $('inId').addEventListener('change', (e) => { e.target.value = S.id; });
  $('inId').oninput = (e) => { S.id = e.target.value.replace(/[^A-Za-z0-9_-]/g, '') || 'ep002'; save(); $('cmd').textContent = 'python import_studio.py path\\to\\' + S.id + '.json path\\to\\' + (S.song ? S.song.name : 'song.mp3'); };
  $('inBpm').onchange = (e) => setBpm(e.target.value);
  $('btnHalf').onclick = () => setBpm(S.bpm / 2);
  $('btnDouble').onclick = () => setBpm(S.bpm * 2);
  let taps = [];
  $('btnTap').onclick = () => {
    const t = performance.now();
    if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
    taps.push(t);
    if (taps.length >= 4) { const use = taps.slice(-9); setBpm(+(60000 / ((use[use.length - 1] - use[0]) / (use.length - 1))).toFixed(1)); toast('Tempo set to ' + S.bpm.toFixed(1) + ' BPM from ' + use.length + ' taps'); }
    else toast('Keep tapping on the beat (' + (4 - taps.length) + ' more)');
  };
  document.querySelectorAll('[data-nudge]').forEach((b) => (b.onclick = () => {
    const d = +b.dataset.nudge / 1000;
    S.anchor += d; S.start = Math.max(0, S.start + d);
    drawAll(); requestSim(900);
    if (playing) { pause(); play(); }
  }));
  const shiftBar = (d) => { S.anchor += d * T(); drawAll(); requestSim(); };
  $('btnBarPrev').onclick = () => shiftBar(-1);
  $('btnBarNext').onclick = () => shiftBar(1);
  $('btnBarHere').onclick = () => { S.anchor = S.start + Math.round(now() / T()) * T(); drawAll(); requestSim(); toast('Bar 1 now starts on the beat at the playhead.'); };
  $('btnDetect').onclick = async () => {
    if (!A) { toast('Drop a song first.'); return; }
    const d = detect(A);
    S.bpm = d.bpm; S.anchor = d.anchor; snapStart();
    syncInputs(); layoutTL(); drawAll(); requestSim();
    toast('Tempo found: ' + S.bpm.toFixed(2) + ' BPM');
  };
  $('inGap').oninput = (e) => { S.feel.gap = +e.target.value; syncInputs(); requestSim(700); };
  $('inSpin').oninput = (e) => { S.feel.spin = +e.target.value; syncInputs(); requestSim(700); };
  document.querySelectorAll('#segDiv .btn').forEach((b) => (b.onclick = () => { S.feel.div = +b.dataset.div; syncInputs(); requestSim(0); }));
  function keepNonShape(o) { const k = {}; for (const key of ['jump', 'flash_every', 'flash_strength']) if (o && o[key] != null) k[key] = o[key]; return k; }
  function reflash() {                                     // the preview's flashes follow the new setting at once
    if (!R) return;
    R.flashStrength = S.feel.flashStrength == null ? 1 : S.feel.flashStrength;
    for (let f = 0; f < R.kick.length; f++) R.kick[f] = flashFrame(f, R.bar0);
  }
  document.querySelectorAll('#segFlash .btn').forEach((b) => (b.onclick = () => { S.feel.flash = +b.dataset.every; S.feel.flashLatch = 'grid'; syncInputs(); reflash(); save(); recordHistory(); }));
  document.querySelectorAll('#segFlashLatch .btn').forEach((b) => (b.onclick = () => { S.feel.flashLatch = b.dataset.latch; if (S.feel.flashLatch === 'grid' && !S.feel.flash) S.feel.flash = 1; syncInputs(); reflash(); save(); recordHistory(); }));
  for (const id of ['LoopOut', 'LoopOutEnd', 'LoopIn', 'LoopEarly']) $('in' + id).addEventListener('input', (e) => { S.feel['loop' + id.slice(4)] = +e.target.value; syncInputs(); save(); recordHistory(); });
  $('inFlashDelay').addEventListener('input', (e) => { S.feel.flashDelay = +e.target.value; syncInputs(); reflash(); save(); recordHistory(); });
  document.querySelectorAll('#segZoneLatch .btn').forEach((b) => (b.onclick = () => {
    const z = S.zones[selZone]; if (!z) return;
    z.latch = b.dataset.latch; if (z.latch === 'grid' && !z.every) z.every = 1;
    updateSel(); drawTL(); reflash(); save(); recordHistory();
  }));
  $('zoneOffset').addEventListener('input', (e) => { const z = S.zones[selZone]; if (!z) return; z.offset = +e.target.value; updateSel(); drawTL(); reflash(); save(); recordHistory(); });
  document.querySelectorAll('#segZoneFlash .btn').forEach((b) => (b.onclick = () => {
    const z = S.zones[selZone]; if (!z) return;
    z.latch = 'grid'; z.every = +b.dataset.every;
    updateSel(); drawTL(); reflash(); save(); recordHistory();
  }));
  $('zoneStrength').addEventListener('input', (e) => { const z = S.zones[selZone]; if (!z) return; z.strength = +e.target.value; updateSel(); drawTL(); reflash(); save(); recordHistory(); });
  const deleteZone = () => { if (!S.zones[selZone]) return; S.zones.splice(selZone, 1); selZone = -1; updateSel(); drawTL(); reflash(); save(); recordHistory(); };
  $('btnZoneDelete').onclick = deleteZone;
  $('inFlash').addEventListener('input', (e) => { S.feel.flashStrength = +e.target.value; syncInputs(); reflash(); save(); recordHistory(); });
  window.addEventListener('beforeunload', () => save());          // the last edit is never lost
  document.querySelectorAll('#segSync .btn').forEach((b) => (b.onclick = () => { S.feel.sync = b.dataset.sync; syncInputs(); drawTL(); requestSim(0); }));
  const muffleChanged = () => { syncInputs(); save(); recordHistory(); if (playing) seek(now()); };     // re-start the sound with the new filter
  document.querySelectorAll('#segMuffle .btn').forEach((b) => (b.onclick = () => { S.feel.muffle = b.dataset.muffle === '1'; muffleChanged(); }));
  $('inMuffleHz').addEventListener('input', (e) => { S.feel.muffleHz = sliderToHz(+e.target.value); syncInputs(); });
  $('inMuffleRise').addEventListener('input', (e) => { S.feel.muffleRise = +e.target.value; syncInputs(); });
  $('inMuffleFall').addEventListener('input', (e) => { S.feel.muffleFall = +e.target.value; syncInputs(); });
  for (const id of ['inMuffleHz', 'inMuffleRise', 'inMuffleFall']) $(id).addEventListener('change', muffleChanged);
  document.querySelectorAll('#segLoop .btn').forEach((b) => (b.onclick = () => { S.loop = b.dataset.loop === '1'; syncInputs(); requestSim(0); }));
  $('inEndHold').addEventListener('input', (e) => { S.feel.endHold = +e.target.value; syncInputs(); });
  $('inEndHold').addEventListener('change', () => {          // the window on the song strip grows to cover the longer reel
    const total = A ? A.duration : 1e9;
    S.length = Math.max(S.length, Math.min(Math.ceil(reelLength() / T()) * T(), Math.max(LEN_MIN, total - S.start)));
    syncInputs(); drawTL(); requestSim(0);
  });
  $('btnShuffle').onclick = () => { S.feel.seed = S.feel.seed % 999 + 1; syncInputs(); requestSim(0); };
  document.querySelectorAll('#segRate .btn').forEach((b) => (b.onclick = () => { if (S.sections[sel]) { S.sections[sel].rate = +b.dataset.rate; updateSel(); drawTL(); requestSim(); } }));
  const deleteSel = () => { if (S.sections[sel]) { S.sections.splice(sel, 1); sel = -1; updateSel(); drawTL(); requestSim(); } };
  $('btnDelete').onclick = deleteSel;
  $('btnAuto').onclick = autoFill;
  $('btnClear').onclick = () => { S.sections = []; sel = -1; R = null; updateSel(); drawAll(); requestSim(0); };
  $('inZoom').oninput = (e) => {
    const sc = $('tlScroll'), centre = (sc.scrollLeft + sc.clientWidth / 2 - PAD) / ppb;
    zoom = +e.target.value; layoutTL(); drawTL();
    sc.scrollLeft = centre * ppb + PAD - sc.clientWidth / 2;
  };
  /* ------------------------------------------------------------------ the render pack: one zip, double-click to render */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  /* A plain (stored) zip. Unix permissions are set on the Mac/Linux launchers so they open with a double-click. */
  function makeZip(entries) {
    const enc = new TextEncoder(), parts = [], central = [];
    const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.path), data = e.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, e.exec ? 0x0314 : 0x0014, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint32(38, e.exec ? ((0o100755 << 16) >>> 0) : 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cSize = central.reduce((a, x) => a + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }
  async function downloadPack() {
    if (!S.sections.length) { toast('Add at least one section first.'); return; }
    if (!(A && A.file)) {                                     // the pack must have the song: ask for it, then carry on
      pendingPack = true;
      toast('Pick the song' + (S.song ? ' (' + S.song.name + ')' : '') + ' to put in the pack');
      $('fileSong').click();
      return;
    }
    const withSong = true;
    const btn = $('btnPack'); btn.disabled = true;
    try {
      $('packNote').textContent = 'Putting the pack together…';
      const man = await (await fetch('kit/manifest.json?v=' + VER)).json();
      const root = 'ringfall-' + S.id + '/', entries = [];
      for (const f of man.files) {
        const r = await fetch('kit/' + f.path.split('/').map(encodeURIComponent).join('/') + '?v=' + VER);
        if (!r.ok) throw new Error('missing ' + f.path);
        entries.push({ path: root + f.path, data: new Uint8Array(await r.arrayBuffer()), exec: !!f.exec });
      }
      const ep = episodeFile(), want = S.song ? S.song.name : 'your song (mp3 or wav)';
      const songName = (withSong ? A.file.name : want).replace(/[\/:*?"<>|]/g, '_');
      ep.music.file = songName;
      entries.push({ path: root + S.id + '.json', data: new TextEncoder().encode(JSON.stringify(ep, null, 1)) });
      if (withSong) entries.push({ path: root + songName, data: new Uint8Array(await A.file.arrayBuffer()) });
      else entries.push({ path: root + 'PUT THE SONG HERE.txt', data: new TextEncoder().encode(
        'Put the song in this folder before you double-click Render reel: ' + want + '.' + String.fromCharCode(13, 10) +
        'It must be the same recording the reel was timed to in the ring studio.' + String.fromCharCode(13, 10)) });
      const zip = makeZip(entries);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(zip); a.download = 'ringfall-' + S.id + '.zip';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('packNote').textContent = 'Saved ringfall-' + S.id + '.zip (' + (zip.size / 1e6).toFixed(1) + ' MB). Unzip it and double-click Render reel.' +
        (withSong ? '' : ' The song was not loaded here, so add it to that folder first.');
      toast(withSong ? 'Render pack saved: unzip it and double-click Render reel' : 'Render pack saved. Add the song to its folder before rendering.');
    } catch (err) {
      $('packNote').textContent = 'The pack could not be made: ' + (err.message || err);
    }
    btn.disabled = false;
  }
  $('btnPack').onclick = downloadPack;

  $('btnExport').onclick = downloadPack;
  $('btnJson').onclick = () => {
    if (!S.sections.length) { toast('Add at least one section first.'); return; }
    download(S.id + '.json', JSON.stringify(episodeFile(), null, 1));
    toast('Saved ' + S.id + '.json. It is also your project file.');
  };
  $('btnOpen').onclick = () => $('fileProject').click();
  $('fileProject').onchange = (e) => { if (e.target.files[0]) openProject(e.target.files[0]); e.target.value = ''; };
  async function openProject(file) {
    try {
      const d = JSON.parse(await file.text());
      if (!d.studio) throw new Error('no studio data');
      applyProject(d.studio, d.music && d.music.grid);
      toast('Opened ' + file.name + (A ? '' : '. Drop its song to hear it.'));
    } catch (err) { toast('That is not a ring studio episode file.'); }
  }
  $('btnCopy').onclick = () => { navigator.clipboard.writeText($('cmd').textContent).then(() => toast('Command copied.'), () => toast('Select the command and copy it by hand.')); };


  /* ------------------------------------------------------------------ inspector wiring */
  const setOpt = (key, v) => { const s = S.sections[sel]; if (!s) return; s.o = Object.assign({}, s.o || {}); s.o[key] = v; updateSel(); drawTL(); requestSim(600); };
  for (const [id, key] of SLIDERS) $(id).addEventListener('input', (e) => setOpt(key, +e.target.value));
  document.querySelectorAll('#segJump .btn').forEach((b) => (b.onclick = () => {
    if (!S.sections[sel]) return;
    if (b.dataset.jump === 'random') setOpt('jump', null); else if (secVal(sel, 'jump') == null) { $('secJump').value = 90; setOpt('jump', 90); }
  }));
  $('secJump').addEventListener('input', (e) => setOpt('jump', +e.target.value));
  document.querySelectorAll('#secPresets [data-preset]').forEach((b) => (b.onclick = () => {
    const s = S.sections[sel]; if (!s) return;
    const keep = keepNonShape(s.o);
    s.o = Object.assign(keep, PRESETS[b.dataset.preset]);
    updateSel(); drawTL(); requestSim(0);
    toast(b.textContent.trim() + ' applied to this section');
  }));
  $('btnSecReset').onclick = () => { const s = S.sections[sel]; if (!s) return; s.o = keepNonShape(s.o); updateSel(); drawTL(); requestSim(0); toast('Section reset to the defaults'); };
  $('btnSecApplyAll').onclick = () => {
    const s = S.sections[sel]; if (!s) return;
    const shape = cleanOpts(s.o); delete shape.jump; delete shape.flash_every; delete shape.flash_strength;
    S.sections.forEach((x, i) => { if (i !== sel) x.o = Object.assign(keepNonShape(x.o), shape); });
    updateSel(); drawTL(); requestSim(0); toast('Shape applied to all ' + S.sections.length + ' sections');
  };
  $('btnSecDup').onclick = () => {
    const s = S.sections[sel]; if (!s) return;
    const nb = S.sections[sel + 1] ? S.sections[sel + 1].b - GAPB : nBeats();
    const start = s.b + s.n + GAPB;
    if (start + s.n > nb) { toast('No room for a copy right after this section (sections need ' + GAPB + ' beats between them)'); return; }
    S.sections.splice(sel + 1, 0, { b: start, n: s.n, rate: s.rate, o: Object.assign({}, s.o || {}) });
    sel += 1; updateSel(); drawTL(); requestSim(0);
  };
  $('btnSecSplit').onclick = () => {
    const s = S.sections[sel]; if (!s) return;
    const at = Math.round(now() / T());
    if (at - s.b < 1 || s.b + s.n - at < 3) { toast('Put the playhead inside the section, at least 1 beat from its start and 3 from its end'); return; }
    const second = { b: at + 2, n: s.b + s.n - at - 2, rate: s.rate, o: Object.assign({}, s.o || {}) };
    s.n = at - s.b;
    S.sections.splice(sel + 1, 0, second);
    updateSel(); drawTL(); requestSim(0); toast('Split, with the 2 beats the ball needs between them');
  };
  $('inSecStart').addEventListener('change', (e) => { const s = S.sections[sel]; if (!s) return; const lim = bounds(sel); s.b = clamp(Math.round(+e.target.value || 0), lim.lo, lim.hi - s.n); e.target.value = s.b; updateSel(); drawTL(); requestSim(); });
  $('inSecLen').addEventListener('change', (e) => { const s = S.sections[sel]; if (!s) return; const lim = bounds(sel); s.n = clamp(Math.round(+e.target.value || 1), 1, lim.hi - s.b); e.target.value = s.n; updateSel(); drawTL(); requestSim(); });
  $('btnUndo').onclick = undo;
  $('btnRedo').onclick = redo;
  $('btnToStart').onclick = () => seek(0);
  const jumpTo = (d) => {
    if (!S.sections.length) return;
    let i;
    if (sel >= 0) i = clamp(sel + d, 0, S.sections.length - 1);
    else {
      const b = now() / T();
      i = d > 0 ? S.sections.findIndex((s) => s.b > b + 1.01) : -1;
      if (d < 0) for (let j = S.sections.length - 1; j >= 0; j--) if (S.sections[j].b < b - 0.25) { i = j; break; }
      if (i < 0) i = d > 0 ? 0 : S.sections.length - 1;
    }
    sel = i; selZone = -1; seek(Math.max(0, (S.sections[i].b - 1) * T())); updateSel(); drawTL();
  };
  $('btnPrevSection').onclick = () => jumpTo(-1);
  $('btnNextSection').onclick = () => jumpTo(1);
  $('btnZoomFit').onclick = () => { zoom = 1; $('inZoom').value = 1; $('inZoom').dispatchEvent(new Event('input')); };

  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    const onControl = e.target.closest && e.target.closest('input, button, select, textarea, summary, a, label, [role="tab"], [role="button"], [role="slider"], [contenteditable]');
    if (onControl && !(e.ctrlKey || e.metaKey) && e.key !== 'Escape') return;    // Space, arrows, Home and Delete belong to the focused control
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if (e.key === 'Home') { e.preventDefault(); seek(0); return; }
    if (e.key === 'Escape' && (sel >= 0 || selZone >= 0) && !document.querySelector('dialog[open]')) { sel = -1; selZone = -1; updateSel(); drawTL(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.zones[selZone]) { e.preventDefault(); deleteZone(); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && S.zones[selZone]) {
      e.preventDefault();
      const z = S.zones[selZone], d = e.key === 'ArrowLeft' ? -1 : 1, lim = zoneBounds(selZone);
      if (e.shiftKey) z.n = clamp(z.n + d, 1, lim.hi - z.b); else z.b = clamp(z.b + d, lim.lo, lim.hi - z.n);
      updateSel(); drawTL(); reflash(); save(); recordHistory(); return;
    }
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sections[sel]) { e.preventDefault(); deleteSel(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && S.sections[sel]) {
      e.preventDefault();
      const s = S.sections[sel], d = e.key === 'ArrowLeft' ? -1 : 1, lim = bounds(sel);
      if (e.shiftKey) s.n = clamp(s.n + d, 1, lim.hi - s.b); else s.b = clamp(s.b + d, lim.lo, lim.hi - s.n);
      updateSel(); drawTL(); requestSim();
    }
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { layoutTL(); drawTL(); drawShape(); drawFade(); }, 120); });

  function tick() {
    const t = now();
    if (playing || tick.last !== t || tick.r !== R) { drawView(t); if (S.loop) drawFade(); tick.last = t; tick.r = R; placeHead(); $('clockNow').textContent = fmt(t); }
    if (playing) {
      const sc = $('tlScroll'), x = xOfBeat(t / T());
      if (x > sc.scrollLeft + sc.clientWidth - 40 || x < sc.scrollLeft) sc.scrollLeft = x - 60;
    }
    requestAnimationFrame(tick);
  }

  (() => {
    const d = $('drop');
    d.tabIndex = 0; d.setAttribute('role', 'button'); d.setAttribute('aria-label', 'Choose a song file');
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileSong').click(); } });
    const one = document.querySelector('#segDiv [data-div="1"]');     // 1 a beat is too slow for the planner (measured: misses escapes)
    if (one) one.remove();
  })();

  /* ------------------------------------------------------------------ start */
  async function start() {
    let loaded = false;
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        applyProject(JSON.parse(raw)); loaded = true;
        if (!drumsAbs().length && S.song) {                  // saved before drum sync existed: the example song's drums are built in
          const d = await (await fetch('presets/clarity.json?v=' + VER)).json();
          if (d.studio.song && d.studio.song.name === S.song.name) {
            S.saved = Object.assign({}, S.saved || {}, { drums_abs: d.music.grid.drums_abs });
            save(); drawAll();
          }
        }
      }
    } catch (e) { /* nothing saved */ }
    if (!loaded) {
      try {
        const d = await (await fetch('presets/clarity.json?v=' + VER)).json();
        applyProject(d.studio, d.music.grid);
      } catch (e) { syncInputs(); layoutTL(); drawAll(); }
    }
    $('togLoopPlay').checked = S.loop;
    lastSnap = snapNow(); updateUndo();
    if (S.song && !A) {                                       // the song from last time, if this browser kept it
      const kept = await songStore.get();
      if (kept && kept.name === S.song.name) loadSong(new File([kept.blob], kept.name, { type: kept.type }), { quiet: true });
    }
    requestAnimationFrame(tick);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawAll);
    try {
      await call('boot');
      engineReady = true;
      setChip('ready', 'Engine ready');
      hideVeil();
      if (pendingAuto) { pendingAuto = false; await autoFill(); } else runSim();
    } catch (err) {
      setChip('error', 'Engine failed to load');
      showVeil('The engine could not load. Check the connection and reload the page.');
      $('veil').querySelector('.spin').hidden = true;
    }
  }
  start();
})();
