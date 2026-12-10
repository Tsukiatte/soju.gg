// Loading screen controller for the static #loading markup of index.html.
// Loaded before src/main.js so the tips rotate while the game modules download. main.js reports the
// boot phase through window.__loadingProgress(label, frac); src/core/loader.js counts the bytes of
// every *.bin download in globalThis.__loadBytes. The bar shows BYTE_SHARE of downloaded bytes plus
// the rest of the boot phase, never moves back, and creeps on while the city streams in after boot so
// it never sits still. The UI system calls hideLoading().
//   hideLoading({fade})   stop the tips and remove the overlay (fade = animate out)
//   loadingVisible()

const TIP_INTERVAL_MS = 4200;
const FADE_MS = 420;
const BAR_TICK_MS = 100;
const EXPECTED_BOOT_BYTES = 16e6; // *.bin bytes of a cold boot at the default spawn (16.1 MB measured 06:33)
const BYTE_SHARE = 0.7; // of the bar driven by bytes; the rest follows the boot phase
const CREEP_RATE = 0.06; // per second: the last stretch after boot approaches 99 %
const TIPS = [
  'Weave close past traffic without touching it to build a cut-up combo. Crash and the combo is gone.',
  'The Lions Gate Bridge has three lanes and no room for mistakes. Stay off the handbrake up there.',
  'Open the map and pick any spot in Greater Vancouver to teleport there instantly.',
  'The Sea-to-Sky starts where Highway 1 ends at Horseshoe Bay. Follow the coast north.',
  'Granville, Burrard and Cambie all bridge False Creek. Each one gives a different skyline.',
  'Stuck or upside down? Press R to reset the car, or Backspace to rewind a few seconds.',
  'Tap the handbrake to kick the tail out, then hold the slide: long drifts charge a boost.',
  'Highway 99 dives under the Fraser through the George Massey Tunnel on the way to the border.',
  'Find landmarks to collect postcards. Every new one pays out.',
  'Press C to cycle cameras. The hood camera makes 100 km/h feel like 200.',
  'Rain makes the asphalt slick. Brake earlier and be gentle with the throttle.',
  'Stanley Park Drive loops the whole seawall side of the park: a perfect warm-up lap.',
  'Create a room in Multiplayer and share the code: up to eight drivers per room.',
  'Burnaby Mountain climbs 370 metres to SFU. The way down is the fun part.',
  'Every car in the garage can be taken for a spin for free. Owning one is another matter.',
];

const root = document.getElementById('loading');
const tipEl = document.getElementById('loading-tip');
const barEl = document.getElementById('loading-bar');
const textEl = document.getElementById('loading-text');
let label = 'Starting…';
let phase = 0;
let shown = 0;
let barTimer = 0;
let lastTick = 0;

const mb = (b) => (b / 1e6).toFixed(1);

function renderBar() {
  const now = performance.now();
  const dt = lastTick ? Math.min(0.5, (now - lastTick) / 1000) : 0;
  lastTick = now;
  const lb = globalThis.__loadBytes;
  const total = lb ? Math.max(lb.total, EXPECTED_BOOT_BYTES) : 0;
  const byteFrac = lb && total ? Math.min(1, lb.done / total) : phase;
  let target = BYTE_SHARE * byteFrac + (1 - BYTE_SHARE) * phase;
  if (phase >= 1) target = Math.max(target, shown + (0.99 - shown) * CREEP_RATE * dt * 10); // streaming after boot
  shown = Math.min(0.99, Math.max(shown, target));
  if (barEl) barEl.style.width = (shown * 100).toFixed(1) + '%';
  if (textEl) textEl.textContent = lb && lb.done > 0 ? `${label} ${mb(lb.done)} MB` : label;
}

window.__loadingProgress = (l, frac) => {
  label = l || label;
  phase = Math.max(phase, frac || 0);
  renderBar();
};
let timer = 0;
let index = Math.floor(Math.random() * TIPS.length);
let hidden = false;

function showTip() {
  if (!tipEl) return;
  tipEl.classList.remove('is-in');
  void tipEl.offsetWidth;
  tipEl.textContent = TIPS[index % TIPS.length];
  tipEl.classList.add('is-in');
  index++;
}

function stop() {
  clearInterval(timer);
  clearInterval(barTimer);
  timer = 0;
  barTimer = 0;
  if (globalThis.__loadBytes) globalThis.__loadBytes.tracking = false;
}

export function loadingVisible() {
  return !!root && !hidden && root.style.display !== 'none';
}

export function hideLoading({ fade = true } = {}) {
  if (!root || hidden) return;
  hidden = true;
  stop();
  if (!fade) {
    root.style.display = 'none';
    return;
  }
  root.classList.add('is-hiding');
  setTimeout(() => (root.style.display = 'none'), FADE_MS);
}

if (root) {
  if (new URLSearchParams(location.search).get('ui') === '0') hideLoading({ fade: false });
  else {
    showTip();
    barTimer = setInterval(renderBar, BAR_TICK_MS);
    timer = setInterval(() => {
      if (root.style.display === 'none') stop(); // main.js hides it itself when there is no UI system
      else showTip();
    }, TIP_INTERVAL_MS);
  }
}
