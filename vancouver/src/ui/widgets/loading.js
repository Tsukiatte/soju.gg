// Loading screen controller for the static #loading markup of index.html.
// Loaded before src/main.js so the tips rotate while the game modules download. main.js drives the
// bar and the label (it writes #loading-bar / #loading-text); the UI system calls hideLoading().
//   hideLoading({fade})   stop the tips and remove the overlay (fade = animate out)
//   loadingVisible()

const TIP_INTERVAL_MS = 4200;
const FADE_MS = 420;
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
  timer = 0;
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
    timer = setInterval(() => {
      if (root.style.display === 'none') stop(); // main.js hides it itself when there is no UI system
      else showTip();
    }, TIP_INTERVAL_MS);
  }
}
