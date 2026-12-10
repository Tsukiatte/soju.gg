// System 'extras': discovery postcards + album, photo mode, achievements + career screen.
// Registered in src/main.js after 'ui' and 'garage'; every part degrades when a neighbour is missing
// (no ui: nothing is shown, achievements still count; no landmarks: empty album).
//
//   game.systems.extras.postcards   see postcards.js (screen 'postcards')
//   game.systems.extras.photo       see photo.js     (screen 'photo', opened by the UI's P key)
//   game.systems.extras.achievements see achievements.js (screen 'career')
//   game.systems.extras.store       persistence (store.js)
// Menu entries: the UI has no extension point for the pause / main menus yet, so extras adds its
// items ("Postcards", "Career") to those screens' menus when they open (skipped if the UI already
// lists an item with the same label). See docs/contracts/extras.md.
import { menuItem } from '../ui/widgets/controls.js';
import { createStore } from './store.js';
import { createPostcards } from './postcards.js';
import { createPhoto } from './photo.js';
import { createAchievements } from './achievements.js';
import { loadCss, createLayer } from './common.js';

const ENTRY = ['Postcards & Career', 'Your postcard album, stats and achievements.', 'postcards'];
const ENTRIES = { pause: ['Photo Mode', 'Options'], main: ['Options'] }; // screen -> insert before the first of these

export function create(game) {
  const offs = [];
  const sys = {
    store: null,
    postcards: null,
    photo: null,
    achievements: null,
    layer: null,

    async init() {
      sys.store = createStore(game);
      const ui = game.systems.ui;
      if (ui && ui.root) loadCss();
      sys.layer = createLayer(game);
      sys.postcards = createPostcards(game, sys.store, sys.layer);
      sys.achievements = createAchievements(game, sys.store, sys.layer);
      sys.photo = createPhoto(game);
      if (ui?.registerScreen) {
        ui.registerScreen('postcards', sys.postcards.screen);
        ui.registerScreen('career', sys.achievements.screen);
        ui.registerScreen('photo', sys.photo.screen);
        if (ui.addMenuEntry) {
          const [label, hint, target] = ENTRY;
          for (const screen in ENTRIES) ui.addMenuEntry(screen, { label, hint, before: ENTRIES[screen], onSelect: () => ui.open(target) });
        } else offs.push(game.events.on('uiScreen', ({ current }) => addMenuEntries(current))); // older ui without the extension point
        offs.push(game.events.on('uiScreen', ({ current }) => sys.layer.classList.toggle('is-under-screen', !!current)));
      }
      offs.push(game.events.on('booted', () => sys.achievements.check()));
    },

    update(dt) {
      sys.store?.update(dt);
      sys.achievements?.update(dt);
    },

    dispose() {
      for (const off of offs) off();
      sys.photo?.dispose();
      sys.postcards?.dispose();
      sys.store?.dispose();
      sys.layer?.remove();
    },

    stats() {
      const s = sys.store?.data;
      return s ? { achievements: Object.keys(s.ach).length, postcardDates: Object.keys(s.found).length,
        thumbs: sys.store.thumbCount(), municipalities: s.munis.length, photo: sys.photo?.state().active } : {};
    },
  };

  function addMenuEntries(screen) {
    const before = ENTRIES[screen];
    const ui = game.systems.ui;
    if (!before || !ui) return;
    const root = ui.root.querySelector(`[data-screen="${screen}"]`);
    const menu = root && root.querySelector('.ui-menu');
    if (!menu || menu.dataset.extras) return;
    menu.dataset.extras = '1';
    const labels = [...menu.querySelectorAll('.ui-item-label')].map((l) => [l.textContent.trim().toLowerCase(), l.closest('.ui-item')]);
    const byLabel = (t) => labels.find(([text]) => text === t.toLowerCase())?.[1];
    if (byLabel(ENTRY[0]) || byLabel('Postcards')) return; // the UI lists it already
    const [label, hint, target] = ENTRY;
    const el = menuItem({ label, hint, big: !!menu.querySelector('.ui-item-big'), onSelect: () => ui.open(target) });
    el.classList.add('ex-menu-item');
    menu.insertBefore(el, before.map(byLabel).find(Boolean) || null);
  }

  return sys;
}
