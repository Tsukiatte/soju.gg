// Title screen (game.mode 'menu'): logo over the attract fly-by. Any key, click or button continues
// to the main menu; that first gesture also unlocks audio.
import { h } from '../widgets/dom.js';
import { logo } from '../widgets/layout.js';
import { isRegistered } from './register.js';

export const VERSION = '0.1.0';
const ATTRIBUTION = 'Map data © OpenStreetMap contributors · Overture Maps Foundation · Natural Resources Canada';

export default function titleScreen(game, ui) {
  function start() {
    game.systems.audio?.unlock?.();
    ui.sound('select');
    if (isRegistered(game)) ui.replace('main');
    else ui.replace('register', { next: 'main' });
    return true;
  }
  const greet = h('div', { class: 'title-greet' });
  return {
    onShow() {
      const n = game.settings?.get?.('playerName') || game.profile?.name || '';
      greet.textContent = isRegistered(game) && n ? 'Welcome back, ' + n : '';
    },
    closable: false,
    hidesHud: true,
    dim: false,
    create(root) {
      root.classList.add('scr-title');
      root.append(
        h('div', { class: 'title-band title-band-top' }),
        h('div', { class: 'title-band title-band-bottom' }),
        h('div', { class: 'title-logo' }, logo('big')),
        greet,
        h('div', { class: 'title-press' },
          h('span', { class: 'ui-glyph-kb', text: 'Press Enter' }), h('span', { class: 'ui-glyph-pad', text: 'Press Start' })),
        h('div', { class: 'title-attrib', text: ATTRIBUTION }),
        h('div', { class: 'title-version', text: 'Version ' + VERSION }));
      root.addEventListener('click', start);
    },
    onAccept: start,
    onKey: start,
    onMove: start,
    onPad: start,
    onBack: start,
  };
}
