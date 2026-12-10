// First-run coach: one short hint at a time in the HUD's top-centre column (over the sky, never over the
// car). Lessons: drive, handbrake drift, nitro, map, garage, photo, radio, time of day, help. A lesson ends
// when the player does it (or after LESSON_S), then the next one follows after GAP_S of free driving.
// Progress is stored (storage 'ui.coach'), so a returning player continues where they stopped; F1 / the
// help screen lists everything anyway.
//   createCoach(game, ui) -> { el, start(), stop(), update(dt), pause() }   used by src/ui/hud.js
import { h } from './widgets/dom.js';
import { keyLabel, padLabel } from './widgets/keys.js';
import { KEY_BINDINGS, PAD_BINDINGS } from '../core/input.js';
import { storage } from '../core/settings.js';

const STORE_KEY = 'ui.coach';
const LESSON_S = 9; // longest a hint stays up
const DONE_HOLD_S = 1.1; // the "done" tick stays this long
const GAP_S = 7; // free driving between two hints
const FIRST_DELAY_S = 1.5;
const DRIVE_MPS = 8; // ~30 km/h counts as "driving"

const key = (action, i = 0) => keyLabel((KEY_BINDINGS[action] || ['?'])[i] || (KEY_BINDINGS[action] || ['?'])[0]);
const pad = (action) => ((PAD_BINDINGS && PAD_BINDINGS[action]) || []).map(padLabel)[0] || '';

// [id, keys(usingPad) -> string[], text, done(game, input, seen) -> bool]
const LESSONS = [
  ['drive', (p) => (p ? ['RT', 'LT', 'L-STICK'] : [key('throttle'), key('brake'), 'A / D']), 'Drive, brake and steer',
    (g) => Math.abs(g.player?.vehicle?.speed || 0) > DRIVE_MPS],
  ['drift', (p) => [p ? pad('handbrake') : key('handbrake')], 'Tap in a corner to drift. Long slides charge a boost',
    (g, i) => !!g.player?.vehicle?.drifting || i.pressed('handbrake')],
  ['nitro', (p) => [p ? pad('nitro') : key('nitro')], 'Hold for nitro',
    (g, i) => i.held('nitro')],
  ['map', (p) => [p ? 'D-UP' : key('map')], 'Map: set a GPS route or teleport anywhere', (g, i, seen) => seen.has('map')],
  ['garage', (p) => [p ? pad('garage') : key('garage')], 'Garage: swap, buy and paint cars', (g, i, seen) => seen.has('garage')],
  ['photo', (p) => [p ? 'START' : key('photo')], 'Photo mode: free camera and filters', (g, i, seen) => seen.has('photo')],
  ['radio', (p) => (p ? [pad('radioPrev'), pad('radioNext')] : [key('radioPrev'), key('radioNext')]), 'Change the radio station',
    (g, i) => i.pressed('radioNext') || i.pressed('radioPrev')],
  ['time', (p) => [p ? 'START' : key('timeOfDay')], 'Cycle the time of day', (g, i) => i.pressed('timeOfDay')],
  ['help', (p) => [p ? 'START' : 'F1'], 'All controls and tips', (g, i, seen) => seen.has('help')],
];
const PAD_TEXT = { photo: 'Pause menu > Photo Mode', time: 'Pause menu > Time', help: 'Pause menu > Controls & Help' };

export function createCoach(game, ui) {
  const keysEl = h('span', { class: 'hud-coach-keys' });
  const textEl = h('span', { class: 'hud-coach-text' });
  const el = h('div', { class: 'hud-coach' }, h('b', { class: 'hud-coach-tag', text: 'TIP' }), keysEl, textEl);
  const seen = new Set();
  let index = Math.max(0, Math.min(LESSONS.length, Number(storage.get(STORE_KEY)) || 0));
  let active = false;
  let showing = false;
  let t = -FIRST_DELAY_S; // < 0: waiting before the next hint
  let doneT = -1;
  let usingPad = null;

  const off = game.events.on('uiScreen', ({ current }) => current && seen.add(current));

  function render() {
    const [id, keysFor, text] = LESSONS[index];
    usingPad = !!(ui && ui.usingPad);
    keysEl.replaceChildren(...keysFor(usingPad).filter(Boolean).map((k) => h('kbd', { class: 'ui-key', text: k })));
    textEl.textContent = usingPad && PAD_TEXT[id] ? `${text} (${PAD_TEXT[id]})` : text;
  }
  function show() {
    render();
    el.classList.remove('is-done', 'is-out');
    el.classList.add('is-show');
    showing = true;
    doneT = -1;
    t = 0;
  }
  function hide() {
    el.classList.add('is-out');
    showing = false;
    t = -GAP_S;
  }
  function advance() {
    index++;
    storage.set(STORE_KEY, index);
    seen.clear(); // screens opened from here on count for the next lessons
  }

  return {
    el,
    get done() {
      return index >= LESSONS.length;
    },
    start() {
      active = index < LESSONS.length;
    },
    stop() {
      active = false;
      if (showing) hide();
      el.classList.remove('is-show', 'is-out', 'is-done');
    },
    /** Something else needs the space (discovery card): drop the current hint, it comes back later. */
    pause() {
      if (showing) hide();
    },
    update(dt) {
      if (!active || index >= LESSONS.length) return;
      t += dt;
      if (!showing) {
        if (t < 0) return;
        // already done while the HUD was away (garage, photo mode and the map hide it): skip this tip
        if (LESSONS[index][3](game, game.input, seen)) advance();
        else show();
        return;
      }
      if (ui && ui.usingPad !== usingPad) render();
      if (doneT >= 0) {
        doneT += dt;
        if (doneT > DONE_HOLD_S) {
          advance();
          hide();
        }
        return;
      }
      if (LESSONS[index][3](game, game.input, seen)) {
        el.classList.add('is-done');
        doneT = 0;
      } else if (t > LESSON_S) {
        advance(); // shown long enough: the help screen has it for later
        hide();
      }
    },
    dispose() {
      off();
    },
  };
}
