// Boot sequence. Systems are loaded with dynamic imports so that a missing or broken
// module never prevents the rest of the game from starting (it is logged instead).
//
// Each system module exports `create(game)` returning the system object
// ({ init?, fixedUpdate?, update?, lateUpdate?, dispose?, stats? }).
// URL: ?only=a,b  load just these systems   ?skip=a,b  leave these out.
import { Game } from './core/game.js';

// Order = init order = update order.
const SYSTEMS = [
  ['profile', './core/profile.js'], // save data: money, owned cars, stats, discoveries
  ['sky', './render/sky.js'], // sky dome, sun, time of day, weather, fog
  ['terrain', './world/terrain.js'],
  ['water', './world/water.js'],
  ['roads', './world/roads.js'],
  ['buildings', './world/buildings.js'],
  ['trees', './world/trees.js'],
  ['props', './world/props.js'], // street lights, signals, signs, parked cars
  ['landmarks', './world/landmarks/index.js'],
  ['life', './world/life.js'], // ships, planes, birds, pedestrians, night lights
  ['transit', './world/transit.js'], // SkyTrain guideways, stations and trains
  ['player', './vehicle/player.js'],
  ['traffic', './traffic/traffic.js'],
  ['score', './traffic/score.js'], // near-miss / cut-up scoring
  ['race', './race/race.js'],
  ['fx', './fx/fx.js'], // particles: tyre smoke, sparks, skid marks, boost flames, confetti
  ['net', './net/net.js'], // multiplayer rooms (idle in single player)
  ['cameras', './vehicle/cameras.js'],
  ['audio', './audio/audio.js'],
  ['ui', './ui/ui.js'],
  ['garage', './garage/garage.js'], // showroom, car shop, quick spawn (registers UI screens)
  ['extras', './extras/extras.js'], // photo mode, postcards and stats, achievements
  ['activities', './activities/activities.js'], // speed traps, courier jobs, city tour
  ['flycam', './core/flycam.js'],
];

const LABELS = { profile: 'save data', sky: 'sky', terrain: 'terrain', water: 'water', roads: 'roads',
  buildings: 'buildings', trees: 'trees', props: 'street furniture', landmarks: 'landmarks', life: 'city life',
  transit: 'SkyTrain', player: 'your car', traffic: 'traffic', score: 'scoring', race: 'races', fx: 'effects',
  net: 'multiplayer', cameras: 'cameras', audio: 'audio', ui: 'menus', garage: 'garage', extras: 'postcards',
  activities: 'activities', flycam: 'camera' };

const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const loadingBar = document.getElementById('loading-bar');
// The loading widget (src/ui/widgets/loading.js) blends this phase fraction with the downloaded bytes
// and keeps the bar moving; without it the bar shows the phase fraction directly.
let phaseFrac = 0;
function progress(label, frac) {
  if (frac != null) phaseFrac = Math.max(phaseFrac, frac); // systems report labels; only boot moves the phase
  if (window.__loadingProgress) return window.__loadingProgress(label, phaseFrac);
  if (loadingText) loadingText.textContent = label;
  if (loadingBar) loadingBar.style.width = Math.round(phaseFrac * 100) + '%';
}

async function boot() {
  const canvas = document.getElementById('game');
  const game = new Game(canvas);
  game.events.on('loadProgress', ({ label }) => progress(label, null));

  const only = game.params.get('only')?.split(',').filter(Boolean);
  const skip = new Set(game.params.get('skip')?.split(',').filter(Boolean) ?? []);
  const list = SYSTEMS.filter(([name]) => (only ? only.includes(name) : !skip.has(name)));

  game.start(); // render loop runs during loading (systems only tick once initialized)

  for (let i = 0; i < list.length; i++) {
    const [name, path] = list[i];
    progress(`Loading ${LABELS[name] || name}…`, i / list.length);
    let mod;
    try {
      mod = await import(new URL(path, import.meta.url).href);
    } catch (err) {
      console.warn(`[boot] system "${name}" unavailable: ${err && err.message}`);
      continue;
    }
    try {
      const sys = mod.create(game);
      game.register(name, sys);
      if (sys.init) await sys.init(game);
    } catch (err) {
      console.error(`[boot] system "${name}" failed to initialise`, err);
    }
  }

  game.initialized = true;
  progress('Streaming the city…', 1);
  game.events.emit('booted');
  if (loadingEl && !game.systems.ui) loadingEl.style.display = 'none';
}

boot().catch((err) => {
  console.error('[boot] fatal', err);
  if (loadingText) loadingText.textContent = 'Failed to start: ' + (err && err.message);
});
