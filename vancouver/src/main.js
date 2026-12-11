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
  ['parkedLots', './world/parkedCars.js'], // parked cars in parking lots (service-road aisles)
  ['landmarks', './world/landmarks/index.js'],
  ['life', './world/life.js'], // ships, planes, birds, pedestrians, night lights
  ['transit', './world/transit.js'], // SkyTrain guideways, stations and trains
  ['poi', './world/poi.js'], // school / hospital / park / mall name signs, school zones, city-limit boards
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
  transit: 'SkyTrain', poi: 'place signs', player: 'your car', traffic: 'traffic', score: 'scoring', race: 'races', fx: 'effects',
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

/** Full-screen message for problems the game cannot recover from by itself (no WebGL2, lost GPU context). */
function showFatal(title, text, withReload) {
  let el = document.getElementById('fatal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:14px;padding:24px;background:#070c1cf2;color:#fff;text-align:center;' +
      'font:500 17px/1.45 system-ui,sans-serif';
    document.body.appendChild(el);
  }
  el.replaceChildren();
  const h = document.createElement('div');
  h.style.cssText = 'font:800 30px/1.1 system-ui,sans-serif;letter-spacing:.04em;color:#ffc83a;text-transform:uppercase';
  h.textContent = title;
  const p = document.createElement('div');
  p.style.maxWidth = '620px';
  p.textContent = text;
  el.append(h, p);
  if (withReload) {
    const b = document.createElement('button');
    b.textContent = 'Reload';
    b.style.cssText = 'margin-top:6px;padding:10px 28px;border:0;background:#ffc83a;color:#111;font:800 17px system-ui,sans-serif;cursor:pointer';
    b.addEventListener('click', () => location.reload());
    el.append(b);
  }
  el.style.display = 'flex';
  return el;
}

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

async function boot() {
  const canvas = document.getElementById('game');
  if (!hasWebGL2()) {
    if (loadingEl) loadingEl.style.display = 'none';
    showFatal('Graphics not supported',
      'Vancouver Sim needs WebGL 2, which this browser or graphics driver does not provide. Try an up-to-date ' +
      'Chrome, Edge or Firefox, and check that hardware acceleration is switched on in the browser settings.', false);
    console.error('[boot] WebGL2 is not available');
    return;
  }
  // GPU reset / driver crash: tell the player instead of freezing on the last frame. Many world meshes free their
  // CPU-side arrays after upload, so a restored context cannot be refilled in place: save and reload instead.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.warn('[boot] WebGL context lost');
    const g = window.__game;
    try {
      g?.stop?.();
      g?.systems?.profile?.save?.();
      g?.settings?.save?.();
    } catch (err) {
      console.warn('[boot] save before reload failed', err);
    }
    showFatal('Graphics reset', 'The graphics driver was reset. The game reloads by itself as soon as it comes ' +
      'back (your progress is saved); if nothing happens in a few seconds, press Reload.', true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    console.warn('[boot] WebGL context restored: reloading');
    location.reload();
  });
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
  showFatal('Could not start', 'Something went wrong while starting the game (' + ((err && err.message) || 'unknown error') +
    '). Reloading usually fixes it.', true);
});
