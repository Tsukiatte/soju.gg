// UI sounds. Plays real audio files listed in /sounds/sounds.json, nothing is synthesised.
const KEY = 'twinsignal:sound';
const MASTER = 0.8;
const pool = {};
let map = {};
let on = (() => {
  const saved = localStorage.getItem(KEY);
  if (saved !== null) return saved === '1';
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
})();

export async function loadSounds() {
  try {
    map = await (await fetch('sounds/sounds.json')).json();
    for (const [id, s] of Object.entries(map)) {
      if (!s?.file) continue;
      const a = new Audio('sounds/' + s.file);
      a.preload = 'auto';
      pool[id] = a;
    }
  } catch { /* the app works silently without sounds */ }
}

export function play(id) {
  if (!on || !pool[id]) return;
  const node = pool[id].cloneNode(true);
  node.volume = Math.min(1, (map[id].volume ?? 0.4) * MASTER);
  node.play().catch(() => {}); // blocked until the first click: fine
}

export const soundOn = () => on;
export function setSound(v) {
  on = v;
  localStorage.setItem(KEY, v ? '1' : '0');
}
