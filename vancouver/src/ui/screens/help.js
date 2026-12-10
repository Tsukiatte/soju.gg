// Help: the full keyboard and gamepad map (from src/core/input.js) grouped by use, plus short "how to
// play" notes. Opened with F1 while driving (hotkey 'help'), from the pause menu and from the main menu
// ("Controls & Help", added through ui.addMenuEntry). Scrolls with up / down; Esc / B / F1 closes it.
import { h } from '../widgets/dom.js';
import { screenFrame } from '../widgets/layout.js';
import { keyLabel, padLabel, ACTION_LABELS, PAD_ANALOG } from '../widgets/keys.js';
import { KEY_BINDINGS, PAD_BINDINGS } from '../../core/input.js';

const SCROLL_STEP = 0.3;
const GROUPS = [
  ['Driving', ['throttle', 'brake', 'steerLeft', 'steerRight', 'handbrake', 'nitro', 'gearbox', 'shiftUp', 'shiftDown', 'horn', 'lights']],
  ['Camera and car', ['camera', 'lookBack', 'freeCam', 'reset', 'rewind', 'trafficLevel']],
  ['Racing and activities', ['useItem', 'interact']],
  ['World and menus', ['map', 'garage', 'photo', 'timeOfDay', 'radioPrev', 'radioNext', 'chat', 'help', 'toggleHud', 'pause']],
];
const EXTRA_LABELS = { interact: 'Interact (courier jobs, tours)', help: 'Controls and help' };
const PAD_EXTRA = { photo: 'Pause > Photo Mode', timeOfDay: 'Pause > Time', help: 'Pause > Help', chat: '' };
const TIPS = [
  ['Near misses', 'Pass traffic close without touching it to start a combo. Keep weaving to raise the multiplier; a crash ends the chain, time banks it as cash.'],
  ['Drift and boost', 'Tap the handbrake as you turn in, then hold the slide with the throttle. Long drifts charge a boost.'],
  ['Nitro', 'The nitro bar refills while you drive. Hold the nitro button on a straight, not in a corner.'],
  ['Map and GPS', 'The map shows the whole region. Pick a place to set a GPS route or teleport there. Activities show as coloured dots; click a legend row to hide a layer.'],
  ['Postcards', 'Drive past landmarks to collect postcards. Each new one pays out; the album is under Postcards & Career.'],
  ['Activities', 'Speed traps flash on the big roads, couriers wait at the yellow rings and umbrellas hide all over town. Press the interact button at a ring.'],
  ['Grand Prix', 'Kart-style races past the landmarks: item boxes, boost pads, three laps. Use items with the item button.'],
  ['Multiplayer', 'Open a room and share the invite link, or join with a code. Up to eight drivers, with chat and live traffic.'],
];

function keysFor(action) {
  return (KEY_BINDINGS[action] || []).map((k) => h('kbd', { class: 'ui-key', text: keyLabel(k) }));
}
function padsFor(action) {
  const out = [];
  if (PAD_ANALOG[action]) out.push(h('kbd', { class: 'ui-key ui-key-pad', text: PAD_ANALOG[action] }));
  for (const b of (PAD_BINDINGS && PAD_BINDINGS[action]) || []) out.push(h('kbd', { class: 'ui-key ui-key-pad', text: padLabel(b) }));
  if (!out.length && PAD_EXTRA[action]) out.push(h('em', { class: 'help-padnote', text: PAD_EXTRA[action] }));
  return out;
}

export default function helpScreen(game, ui) {
  let keysBox = null;
  let tipsBox = null;
  return {
    hidesHud: true,
    dim: true,
    pausesGame: true,
    hotkey: 'help',
    create(root) {
      const frame = screenFrame({ title: 'Controls & Help', prompts: [{ key: 'move', label: 'Scroll' }, { key: 'back', label: 'Back' }] });
      const rows = [h('div', { class: 'help-row is-head' }, h('span', { text: 'Action' }), h('span', { text: 'Keyboard' }), h('span', { text: 'Gamepad' }))];
      for (const [title, actions] of GROUPS) {
        rows.push(h('div', { class: 'help-group', text: title }));
        for (const a of actions) {
          if (!KEY_BINDINGS[a]) continue;
          rows.push(h('div', { class: 'help-row' }, h('span', { text: EXTRA_LABELS[a] || ACTION_LABELS[a] || a }),
            h('span', null, keysFor(a)), h('span', null, padsFor(a))));
        }
      }
      keysBox = h('div', { class: 'help-keys ui-scroll', tabindex: '-1' }, rows);
      const tips = (tipsBox = h('div', { class: 'help-tips ui-scroll' }, h('div', { class: 'help-group', text: 'How to play' }),
        TIPS.map(([t, s]) => h('div', { class: 'help-tip' }, h('b', { text: t }), h('span', { text: s })))));
      frame.body.appendChild(h('div', { class: 'help-body' }, keysBox, tips));
      root.classList.add('scr-help');
      root.appendChild(frame.el);
    },
    onShow() {
      if (keysBox) keysBox.scrollTop = 0;
      if (tipsBox) tipsBox.scrollTop = 0;
    },
    onMove(dir) {
      if (dir !== 'up' && dir !== 'down') return;
      for (const box of [keysBox, tipsBox]) if (box) box.scrollTop += (dir === 'down' ? 1 : -1) * box.clientHeight * SCROLL_STEP;
    },
  };
}

/** Called by src/ui/screens/index.js: registers the screen and its menu entries. */
export function register(ui, game) {
  ui.registerScreen('help', helpScreen(game, ui));
  const entry = { label: 'Controls & Help', hint: 'Every key and gamepad button, and how to play.', onSelect: () => ui.open('help') };
  if (ui.addMenuEntry) {
    ui.addMenuEntry('pause', { ...entry, before: ['Options'] });
    ui.addMenuEntry('main', { ...entry, before: ['Credits'] });
  }
}
