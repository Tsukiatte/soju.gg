// Vehicle sound model for the player's car: layered engine loops (pitch-shifted and
// cross-faded over rpm), on/off-load timbre, rev limiter, gear shifts, turbo whine and
// blow-off, over-run pops, plus tyres (skid, gravel, grass), road hum, wet hiss, wind,
// scrape, kerb thumps and landings. Driven every frame from game.player.vehicle
// (ARCHITECTURE 3.4 / 6.3). Everything is optional-chained: no vehicle, no loops, no problem.
//
// Public surface: createEngineSound(game, audio) -> { update(dt), scrape(speed), dispose(), character }
//
// Engine loops are manifest entries {kind:'loop', group:'engine', engine:<character>, rpm:<rpm the
// recording was made at>, load?:'on'|'off'}. Characters: i4, turbo4, six, v8, exotic, ev, diesel.
import { clamp, damp, lerp, smoothstep } from '../core/geo.js';
import { SURFACE } from '../core/config.js';

// Road hum and wind at full speed. Measured on Highway 99 at 164 km/h (tools/audio/mix_hwy99.mjs): with 0.55 / 0.85
// the sfx bus (wind + hum + traffic) sat 2 dB over the engine; these keep the engine on top at speed.
const HUM_MAX = 0.45;
const WIND_MAX = 0.6;

const ACTIVE_MODES = new Set(['roam', 'race']);
const RATE_MIN = 0.45; // playback-rate limits of one engine layer
const RATE_MAX = 2.4;
const RPM_SMOOTH = 22; // 1/s
const LIMITER_HZ = 11; // rev-limiter stutter
const LIMITER_CUT = 0.3;
const SHIFT_DIP = 0.45; // engine gain during a gear change
const SHIFT_DIP_S = 0.09;
const FILTER_OPEN_HZ = 16000;
const BOV_MIN_BOOST = 0.5;
const KERB_MIN_JUMP = 0.035; // suspension compression jump (per frame) that counts as a kerb hit
const KERB_NOISE_FACTOR = 6;
const AIR_MIN_S = 0.22; // shortest flight that ends in a landing thud

// which engine set to use when the preferred one is not installed
const FALLBACK = {
  i4: ['i4', 'turbo4', 'six', 'v8'],
  turbo4: ['turbo4', 'i4', 'exotic', 'six'],
  six: ['six', 'exotic', 'turbo4', 'i4'],
  v8: ['v8', 'six', 'diesel', 'i4'],
  exotic: ['exotic', 'six', 'turbo4', 'i4'],
  ev: ['ev'],
  diesel: ['diesel', 'v8', 'i4'],
};
// pops: over-run crackle amount, shift: gear-change cue level, limiter: audible rev limiter
const TRAITS = {
  i4: { pops: 0, shift: 0.5, limiter: true },
  turbo4: { pops: 0.6, shift: 0.7, limiter: true },
  six: { pops: 0.35, shift: 0.6, limiter: true },
  v8: { pops: 0.8, shift: 0.8, limiter: true },
  exotic: { pops: 1, shift: 0.9, limiter: true },
  ev: { pops: 0, shift: 0, limiter: false },
  diesel: { pops: 0, shift: 0.6, limiter: false },
};

export function characterFor(spec) {
  const en = (spec && spec.engine) || {};
  switch (en.layout) {
    case 'ev': return 'ev';
    case 'diesel': return 'diesel';
    case 'v8': return 'v8';
    case 'flat6': case 'v10': case 'v12': return 'exotic';
    case 'i6': case 'v6': return 'six';
    case 'flat4': case 'rotary': return 'turbo4';
    default: return en.turbo ? 'turbo4' : 'i4';
  }
}

export function createEngineSound(game, audio) {
  const st = {
    veh: null, spec: null, wanted: null, character: null, traits: TRAITS.i4,
    on: [], off: [], // layer stacks: {loop, rpm, w}
    filter: null, dip: null, ctx: null, fc: FILTER_OPEN_HZ, dipG: 1,
    rpm: 800, load: 0, boost: 0, fade: 0,
    gear: undefined, prevThr: 0, shiftT: 0, lastBov: -1,
    popsLeft: 0, popT: 0,
    air: 0, vy: 0, comp: [0, 0, 0, 0], compNoise: 0.01, lastKerb: -1, quietT: 0.6,
    scrapeT: 0, scrapeSpeed: 0,
    surf: null, turbo: null,
  };
  const offs = [
    game.events.on('teleport', () => (st.quietT = 0.6)),
    game.events.on('respawn', () => (st.quietT = 0.6)),
  ];
  let warnedMissing = false;

  function ensureNodes(ctx) {
    if (st.ctx === ctx) return;
    st.ctx = ctx;
    st.filter = ctx.createBiquadFilter();
    st.filter.type = 'lowpass';
    st.filter.Q.value = 0.5;
    st.filter.frequency.value = FILTER_OPEN_HZ;
    st.dip = ctx.createGain();
    st.filter.connect(st.dip);
    st.dip.connect(audio.buses.engine);
  }

  function stopLayers() {
    for (const l of st.on) l.loop.stop(0.2);
    for (const l of st.off) l.loop.stop(0.2);
    st.on.length = 0;
    st.off.length = 0;
    if (st.turbo) st.turbo.stop(0.2);
    st.turbo = null;
  }

  function rebuild(veh) {
    stopLayers();
    st.character = null;
    st.gear = undefined;
    st.popsLeft = 0;
    st.boost = 0;
    if (!veh) return;
    const want = (st.wanted = characterFor(veh.spec));
    st.traits = TRAITS[want] || TRAITS.i4;
    let entries = null;
    for (const c of FALLBACK[want] || [want]) {
      const found = audio.find((e) => e.kind === 'loop' && e.engine === c && e.rpm > 0);
      if (found.length) {
        entries = found;
        st.character = c;
        break;
      }
    }
    if (!entries) {
      if (!warnedMissing && audio.entries.size > 0) {
        warnedMissing = true;
        console.warn(`[audio] no engine loops installed for "${want}" (or its fallbacks); engine is silent`);
      }
      return;
    }
    entries.sort((a, b) => a.rpm - b.rpm);
    for (const e of entries) {
      const layer = { loop: audio.loop(e.id, { dest: st.filter, volume: 0 }), rpm: e.rpm, w: 0 };
      (e.load === 'off' ? st.off : st.on).push(layer);
    }
    if (veh.spec?.engine?.turbo && audio.has('turbo_whine')) st.turbo = audio.loop('turbo_whine', { bus: 'engine', volume: 0 });
  }

  /** Equal-power cross-fade weights of a stack (sorted by rpm) for the given rpm. */
  function weigh(stack, rpm) {
    const n = stack.length;
    if (n === 0) return;
    for (let i = 0; i < n; i++) stack[i].w = 0;
    if (n === 1 || rpm <= stack[0].rpm) {
      stack[0].w = 1;
      return;
    }
    if (rpm >= stack[n - 1].rpm) {
      stack[n - 1].w = 1;
      return;
    }
    for (let i = 0; i < n - 1; i++) {
      const a = stack[i];
      const b = stack[i + 1];
      if (rpm <= b.rpm) {
        const t = Math.log(rpm / a.rpm) / Math.log(b.rpm / a.rpm);
        a.w = Math.cos((t * Math.PI) / 2);
        b.w = Math.sin((t * Math.PI) / 2);
        return;
      }
    }
  }

  function ensureSurfaceLoops() {
    if (st.surf) return;
    const mk = (id) => audio.loop(id, { bus: 'sfx', volume: 0 });
    st.surf = {
      skid: mk('skid'), gravel: mk('roll_gravel'), grass: mk('roll_grass'), hum: mk('road_hum'),
      wind: mk('wind'), wet: mk('wet_hiss'), scrape: mk('scrape'),
    };
  }

  function blowOff(now) {
    st.lastBov = now;
    audio.play('turbo_bov', { volume: 0.5 + 0.5 * st.boost, pitch: 0.95 + Math.random() * 0.1 });
  }

  function update(dt) {
    const ctx = audio.ctx;
    if (!ctx || !audio.manifestLoaded) return;
    ensureNodes(ctx);
    const veh = game.player?.vehicle || null;
    if (veh !== st.veh || (veh && veh.spec !== st.spec)) {
      st.veh = veh;
      st.spec = veh ? veh.spec : null;
      rebuild(veh);
      st.quietT = 0.6;
    }
    const active = !!veh && ACTIVE_MODES.has(game.mode);
    st.fade += ((active ? 1 : 0) - st.fade) * damp(6, dt);
    if (st.fade < 0.002 && !active) st.fade = 0;
    if (!veh) {
      silenceSurface();
      return;
    }
    ensureSurfaceLoops();
    const now = game.time.now;
    const t = ctx.currentTime;
    const traits = st.traits;
    const en = (st.spec && st.spec.engine) || {};
    const idle = en.idle || 850;
    const redline = en.redline || 6500;
    const speed = Math.abs(veh.speed || 0);

    // ---- engine state
    let rpm = veh.rpm;
    if (!(rpm > 0)) rpm = idle + (redline - idle) * clamp(speed / ((st.spec?.topSpeedKmh || 180) / 3.6), 0, 1);
    st.rpm += (rpm - st.rpm) * damp(RPM_SMOOTH, dt);
    const frac = clamp((st.rpm - idle) / Math.max(1, redline - idle), 0, 1);
    const thr = clamp(veh.throttle ?? game.input?.value('throttle') ?? 0, 0, 1);
    st.load += (thr - st.load) * damp(thr > st.load ? 16 : 9, dt);

    // gear changes
    const gear = veh.gear;
    if (gear !== st.gear) {
      const prev = st.gear;
      st.gear = gear;
      if (typeof prev === 'number' && typeof gear === 'number' && prev > 0 && gear > 0 && traits.shift > 0 && st.fade > 0.5) {
        const up = gear > prev;
        audio.play('gear_shift', { volume: traits.shift * (up ? 0.6 : 0.45), pitch: up ? 1 : 0.92 });
        st.shiftT = up ? SHIFT_DIP_S : SHIFT_DIP_S * 0.5;
        if (up && en.turbo && st.boost > BOV_MIN_BOOST && now - st.lastBov > 0.5) blowOff(now);
      }
    }

    // turbo
    const boostTarget = en.turbo ? thr * smoothstep(0.25, 0.65, frac) : 0;
    const lifted = st.prevThr > 0.6 && thr < 0.25;
    if (lifted && en.turbo && st.boost > BOV_MIN_BOOST && now - st.lastBov > 0.5 && st.fade > 0.5) blowOff(now);
    st.boost += (boostTarget - st.boost) * damp(boostTarget > st.boost ? 3.5 : 9, dt);
    if (st.turbo) {
      st.turbo.setVolume(st.boost * 0.4 * st.fade);
      st.turbo.setPitch(0.6 + 0.9 * st.boost);
    }

    // over-run pops
    if (lifted && traits.pops > 0 && frac > 0.5 && st.fade > 0.5) {
      st.popsLeft = 1 + ((Math.random() * 3 * traits.pops) | 0);
      st.popT = 0.08 + Math.random() * 0.1;
    }
    if (st.popsLeft > 0) {
      if (thr > 0.3 || frac < 0.25) st.popsLeft = 0;
      else if ((st.popT -= dt) <= 0) {
        st.popsLeft--;
        st.popT = 0.06 + Math.random() * 0.22;
        audio.play('exhaust_pop', { volume: (0.4 + 0.6 * frac) * traits.pops, pitch: 0.9 + Math.random() * 0.25 });
      }
    }
    st.prevThr = thr;

    // ---- engine layers
    weigh(st.on, st.rpm);
    weigh(st.off, st.rpm);
    const hasOff = st.off.length > 0;
    const overall = st.fade * (0.8 + 0.2 * frac);
    const onGain = hasOff ? Math.sqrt(st.load) : 0.45 + 0.55 * Math.pow(st.load, 0.8);
    const offGain = Math.sqrt(1 - st.load);
    for (let i = 0; i < st.on.length; i++) {
      const l = st.on[i];
      l.loop.setVolume(l.w * onGain * overall);
      l.loop.setPitch(clamp(st.rpm / l.rpm, RATE_MIN, RATE_MAX));
    }
    for (let i = 0; i < st.off.length; i++) {
      const l = st.off[i];
      l.loop.setVolume(l.w * offGain * overall);
      l.loop.setPitch(clamp(st.rpm / l.rpm, RATE_MIN, RATE_MAX));
    }

    // shift dip + rev limiter act on the whole engine stack
    if (st.shiftT > 0) st.shiftT -= dt;
    const limiting = traits.limiter && thr > 0.7 && st.rpm >= redline - 60;
    let dipG = st.shiftT > 0 ? SHIFT_DIP : 1;
    if (limiting && ((now * LIMITER_HZ * 2) | 0) % 2 === 0) dipG *= LIMITER_CUT;
    if (dipG !== st.dipG) {
      st.dipG = dipG;
      st.dip.gain.setTargetAtTime(dipG, t, 0.012);
    }
    // closed throttle sounds duller unless real off-load recordings are installed
    const fc = hasOff || st.character === 'ev' ? FILTER_OPEN_HZ : lerp(1100 + 2900 * frac, FILTER_OPEN_HZ, Math.pow(st.load, 0.6));
    if (Math.abs(fc - st.fc) > 40) {
      st.fc = fc;
      st.filter.frequency.setTargetAtTime(fc, t, 0.04);
    }

    // ---- tyres, road, wind
    const s = st.surf;
    const onGround = veh.onGround !== false;
    const surface = veh.surface ?? SURFACE.ASPHALT;
    const hard = surface === SURFACE.ASPHALT || surface === SURFACE.CONCRETE;
    const loose = surface === SURFACE.DIRT || surface === SURFACE.ROCK;
    const soft = surface === SURFACE.GRASS || surface === SURFACE.SAND || surface === SURFACE.SNOW || surface === SURFACE.FOREST;
    const slip = clamp(veh.slip || 0, 0, 1);
    const g = st.fade * (onGround ? 1 : 0);
    const sky = game.systems.sky;
    const wet = sky ? (sky.weather === 'rain' ? 1 : clamp(sky.wet || 0, 0, 1)) : 0;
    const moving = Math.max(smoothstep(1.5, 9, speed), thr * slip > 0.6 ? 0.7 : 0); // burnouts squeal at standstill
    s.skid.setVolume(hard ? g * smoothstep(0.3, 0.95, slip) * moving * (1 - 0.5 * wet) : 0);
    s.skid.setPitch(0.85 + 0.25 * clamp(speed / 40, 0, 1) + 0.1 * slip);
    s.gravel.setVolume(loose ? g * smoothstep(0.5, 14, speed) * (0.65 + 0.35 * slip) : 0);
    s.gravel.setPitch(0.8 + speed / 70);
    s.grass.setVolume(soft ? g * smoothstep(0.5, 14, speed) * (0.65 + 0.35 * slip) : 0);
    s.grass.setPitch(0.8 + speed / 70);
    s.hum.setVolume(hard ? g * smoothstep(4, 40, speed) * HUM_MAX : 0);
    s.hum.setPitch(0.7 + speed / 75);
    s.wet.setVolume(hard ? g * wet * smoothstep(3, 28, speed) * 0.6 : 0);
    s.wet.setPitch(0.85 + speed / 90);
    const w = speed / 52;
    s.wind.setVolume(st.fade * clamp(w * w, 0, 1) * WIND_MAX);
    s.wind.setPitch(0.8 + speed / 130);
    if (st.scrapeT > 0) st.scrapeT -= dt;
    s.scrape.setVolume(st.scrapeT > 0 ? st.fade * clamp(st.scrapeSpeed / 14, 0.25, 1) : 0);
    s.scrape.setPitch(0.85 + speed / 60);

    // ---- landings and kerbs
    if (st.quietT > 0) st.quietT -= dt;
    if (!onGround) {
      st.air += dt;
      st.vy = veh.vel ? veh.vel.y : 0;
    } else {
      if (st.air > AIR_MIN_S && st.quietT <= 0 && st.fade > 0.5) {
        audio.playAny(['land_thud', 'kerb_thump'], { volume: clamp(0.35 + Math.max(st.air * 0.5, -st.vy / 9), 0.35, 1) });
        st.lastKerb = now;
      }
      st.air = 0;
    }
    const ws = veh.wheels;
    if (ws && ws.length) {
      let jump = 0;
      for (let i = 0; i < ws.length && i < 4; i++) {
        const c = ws[i] && ws[i].compression;
        if (typeof c !== 'number') continue;
        const d = c - st.comp[i];
        st.comp[i] = c;
        if (d > jump) jump = d;
      }
      if (jump > Math.max(KERB_MIN_JUMP, st.compNoise * KERB_NOISE_FACTOR) && onGround && speed > 2.5 &&
          st.quietT <= 0 && st.fade > 0.5 && now - st.lastKerb > 0.22) {
        st.lastKerb = now;
        audio.play('kerb_thump', { volume: clamp(0.3 + jump * 2, 0.3, 1), pitch: 0.92 + Math.random() * 0.16 });
      }
      st.compNoise += (jump - st.compNoise) * 0.05;
    }
  }

  function silenceSurface() {
    const s = st.surf;
    if (!s) return;
    for (const k in s) s[k].setVolume(0);
  }

  return {
    update,
    /** Sustain the metal scrape loop for a moment (called on every low-energy wall contact). */
    scrape(speed) {
      st.scrapeT = 0.22;
      st.scrapeSpeed = speed;
    },
    get character() {
      return st.character;
    },
    /** Debug/test view of the model state. */
    get state() {
      return st;
    },
    dispose() {
      for (const off of offs) off();
      stopLayers();
      if (st.surf) for (const k in st.surf) st.surf[k].stop(0.05);
      st.surf = null;
    },
  };
}
