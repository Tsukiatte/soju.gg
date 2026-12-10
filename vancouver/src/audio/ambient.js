// Ambient bed: looping backgrounds cross-faded by what surrounds the camera (land class from
// game.world.landclassAt, height above ground, time of day and weather from game.systems.sky)
// plus occasional positional one-shots (gulls, crows, ship horn, float plane, train, jet).
// Everything plays on the 'ambient' bus.
//
// createAmbient(game, audio) -> { update(dt), dispose(), mix }     mix = current bed weights (debug)
//
// Loop ids: amb_city amb_forest amb_waves amb_wind amb_rain amb_night.
// One-shot ids (numbered variants allowed): gull crow ship_horn float_plane train_pass jet_distant.
import { clamp, damp, smoothstep } from '../core/geo.js';
import { LC } from '../core/config.js';

const SAMPLE_PERIOD_S = 0.5;
const RING_INNER_M = 90;
const RING_OUTER_M = 260;
const RING_POINTS = 6;
const BED_RATE = 0.8; // 1/s cross-fade speed of the beds
// beds sit under the car once it moves (measured 06:00: with a 6 dB duck the city bed was still ~3 dB over the
// engine at 49 km/h); at DUCK_FULL_MS and faster they are DUCK_DEPTH lower (0.6 = -8 dB), parked they are untouched
const DUCK_FROM_MS = 2;
const DUCK_FULL_MS = 20;
const DUCK_DEPTH = 0.6;
const SPOT_REF_DIST = 60; // spot sounds are "far away" sources: audible well beyond the default range
const SPOT_MAX_DIST = 900;

// per land class: [city, forest, water, open, alpine]
const CLASS_MIX = [];
CLASS_MIX[LC.VOID] = [0, 0, 0, 0, 0];
CLASS_MIX[LC.SEA] = [0, 0, 1, 0, 0];
CLASS_MIX[LC.FRESH] = [0, 0, 0.6, 0.2, 0];
CLASS_MIX[LC.URBAN] = [1, 0, 0, 0, 0];
CLASS_MIX[LC.RESIDENTIAL] = [0.45, 0.15, 0, 0.3, 0];
CLASS_MIX[LC.GRASS] = [0.1, 0.25, 0, 0.8, 0];
CLASS_MIX[LC.FOREST] = [0, 1, 0, 0, 0];
CLASS_MIX[LC.FARM] = [0, 0.15, 0, 1, 0];
CLASS_MIX[LC.SAND] = [0, 0, 0.7, 0.4, 0];
CLASS_MIX[LC.ROCK] = [0, 0, 0, 0.4, 1];
CLASS_MIX[LC.SNOW] = [0, 0, 0, 0.2, 1];
CLASS_MIX[LC.INDUSTRIAL] = [0.9, 0, 0, 0, 0];
CLASS_MIX[LC.PITCH] = [0.2, 0.1, 0, 0.7, 0];
CLASS_MIX[LC.WETLAND] = [0, 0.4, 0.3, 0.5, 0];
CLASS_MIX[LC.AIRPORT] = [0.5, 0, 0, 0.6, 0];
CLASS_MIX[LC.SHRUB] = [0, 0.5, 0, 0.6, 0];

// occasional one-shots: [min, max] seconds between tries, chance from the mix, distance range (m)
const SPOTS = [
  { id: 'gull', every: [7, 20], dist: [40, 180], chance: (m) => m.water * m.day },
  { id: 'crow', every: [14, 40], dist: [30, 140], chance: (m) => (m.open * 0.6 + m.forest * 0.5 + m.city * 0.2) * m.day },
  { id: 'ship_horn', every: [70, 200], dist: [300, 700], chance: (m) => m.water },
  { id: 'float_plane', every: [80, 220], dist: [250, 600], chance: (m) => m.water * m.day },
  { id: 'train_pass', every: [60, 150], dist: [120, 350], chance: (m) => m.city },
  { id: 'jet_distant', every: [90, 240], dist: [400, 800], chance: (m) => 0.3 + 0.7 * m.airport },
];

export function createAmbient(game, audio) {
  const mix = { city: 0, forest: 0, water: 0, open: 0, alpine: 0, airport: 0, day: 1, rain: 0, height: 0 };
  const beds = { city: null, forest: null, waves: null, wind: null, rain: null, night: null };
  const level = { city: 0, forest: 0, waves: 0, wind: 0, rain: 0, night: 0 };
  const target = { city: 0, forest: 0, waves: 0, wind: 0, rain: 0, night: 0 };
  let made = false;
  let sampleT = 0;
  const nextSpot = SPOTS.map((s) => s.every[0] * (0.5 + Math.random()));

  function makeBeds() {
    made = true;
    const mk = (id) => audio.loop(id, { bus: 'ambient', volume: 0 });
    beds.city = mk('amb_city');
    beds.forest = mk('amb_forest');
    beds.waves = mk('amb_waves');
    beds.wind = mk('amb_wind');
    beds.rain = mk('amb_rain');
    beds.night = mk('amb_night');
  }

  function sample() {
    const cam = game.camera;
    const world = game.world;
    if (!cam || !world) return;
    const cx = cam.position.x;
    const cz = cam.position.z;
    let city = 0;
    let forest = 0;
    let water = 0;
    let open = 0;
    let alpine = 0;
    let airport = 0;
    let wsum = 0;
    const add = (x, z, w) => {
      const lc = world.landclassAt(x, z);
      const m = CLASS_MIX[lc] || CLASS_MIX[0];
      city += m[0] * w;
      forest += m[1] * w;
      water += m[2] * w;
      open += m[3] * w;
      alpine += m[4] * w;
      if (lc === LC.AIRPORT) airport += w;
      wsum += w;
    };
    add(cx, cz, 3);
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2;
      const s = Math.sin(a);
      const c = Math.cos(a);
      add(cx + s * RING_INNER_M, cz + c * RING_INNER_M, 1.5);
      add(cx + s * RING_OUTER_M, cz + c * RING_OUTER_M, 1);
    }
    const sky = game.systems.sky;
    mix.city = city / wsum;
    mix.forest = forest / wsum;
    mix.water = water / wsum;
    mix.open = open / wsum;
    mix.alpine = alpine / wsum;
    mix.airport = airport / wsum;
    mix.day = 1 - clamp(sky?.night ?? 0, 0, 1);
    mix.rain = sky?.weather === 'rain' ? 1 : 0;
    mix.height = Math.max(0, cam.position.y - world.heightAt(cx, cz));

    // high above the ground the surface beds thin out and the wind takes over
    const ground = 1 / (1 + (mix.height / 160) * (mix.height / 160));
    const high = smoothstep(60, 450, mix.height);
    target.city = mix.city * ground * (0.55 + 0.45 * mix.day);
    target.forest = mix.forest * ground * mix.day * (1 - 0.6 * mix.rain);
    target.waves = mix.water * ground;
    target.wind = clamp(0.18 * mix.open + 0.8 * mix.alpine + 0.9 * high + 0.25 * mix.rain, 0, 1);
    target.rain = mix.rain;
    target.night = (1 - mix.day) * clamp(mix.forest + mix.open, 0, 1) * ground * (1 - mix.rain);
  }

  function spots(dt) {
    const cam = game.camera;
    for (let i = 0; i < SPOTS.length; i++) {
      if ((nextSpot[i] -= dt) > 0) continue;
      const s = SPOTS[i];
      nextSpot[i] = s.every[0] + Math.random() * (s.every[1] - s.every[0]);
      if (!audio.has(s.id) || Math.random() > s.chance(mix)) continue;
      const a = Math.random() * Math.PI * 2;
      const d = s.dist[0] + Math.random() * (s.dist[1] - s.dist[0]);
      audio.play(s.id, {
        bus: 'ambient',
        x: cam.position.x + Math.sin(a) * d,
        y: cam.position.y + 10 + Math.random() * 30,
        z: cam.position.z + Math.cos(a) * d,
        refDist: SPOT_REF_DIST, maxDist: SPOT_MAX_DIST,
        pitch: 0.94 + Math.random() * 0.12,
        volume: 0.6 + Math.random() * 0.4,
      });
    }
  }

  return {
    mix,
    update(dt) {
      if (!audio.manifestLoaded || !game.initialized) return;
      if (!made) makeBeds();
      if ((sampleT -= dt) <= 0) {
        sampleT = SAMPLE_PERIOD_S;
        sample();
      }
      const k = damp(BED_RATE, dt);
      const v = Math.abs(game.player?.vehicle?.speed || 0);
      const duck = 1 - DUCK_DEPTH * smoothstep(DUCK_FROM_MS, DUCK_FULL_MS, v);
      for (const key in beds) {
        level[key] += (target[key] - level[key]) * k;
        beds[key].setVolume(level[key] < 0.003 ? 0 : level[key] * duck);
      }
      if (game.camera) spots(dt);
    },
    dispose() {
      for (const key in beds) beds[key]?.stop(0.1);
    },
  };
}
