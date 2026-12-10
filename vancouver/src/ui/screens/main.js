// Main menu. SINGLE PLAYER: Free Roam, Grand Prix. MULTIPLAYER: Open a Room, Join a Room (the lobby screen of
// the net system, opened on the matching view). Then Garage, Options, Credits.
// The world keeps running behind it; choosing Free Roam hands the car to the player.
import { h, fmtInt, fmtMoney } from '../widgets/dom.js';
import { menuItem, sectionLabel } from '../widgets/controls.js';
import { logo, promptBar } from '../widgets/layout.js';

const HINT_OPEN = 'Host a room and invite friends with a room code or a link. Up to 8 drivers.';
const HINT_JOIN = 'Join a friend with a room code, or browse the public rooms that are open right now.';
const HINT_ROOM = 'You are in a room: players, chat, invite link, leave.';

export default function mainScreen(game, ui) {
  const card = h('div', { class: 'main-card' });
  const mpLabel = sectionLabel('Multiplayer');
  let offNet = null;
  let inRoom = false;
  let openItem = null;
  let joinItem = null;

  function stat(label, value) {
    return h('div', { class: 'main-stat' }, h('span', { text: label }), h('b', { text: value }));
  }
  function refreshCard() {
    const p = game.profile;
    card.replaceChildren();
    if (!p) return;
    card.append(
      h('div', { class: 'main-card-name' }, h('span', { text: 'DRIVER' }), h('b', { text: p.name })),
      stat('Cash', fmtMoney(p.money)), stat('Cars owned', String(p.owned.size)),
      stat('Postcards', String(p.discovered.size)), stat('Distance', fmtInt(p.stats.distanceKm || 0) + ' km'));
  }
  /** While the player is in a room the two multiplayer entries become one: "Your Room". */
  function refreshOnline(state) {
    const net = game.systems.net;
    const st = state || (net && { state: net.state, room: net.room });
    const code = st && st.room && (typeof st.room === 'object' ? st.room.code : st.room);
    inRoom = !!st && st.state === 'online';
    mpLabel.textContent = inRoom ? 'Multiplayer · online in room ' + (code || '') : 'Multiplayer';
    mpLabel.classList.toggle('is-online', inRoom);
    if (!openItem) return;
    openItem.setLabel(inRoom ? 'Your Room' : 'Open a Room');
    openItem.dataset.hint = inRoom ? HINT_ROOM : HINT_OPEN;
    joinItem.style.display = inRoom ? 'none' : '';
    if (state && ui.current === 'main') ui.refocus(); // event path only: the focused entry may just have been hidden
  }
  // The lobby shows the room itself while online, whatever view is asked for.
  const lobby = (view) => ui.open('lobby', inRoom ? undefined : { view });

  return {
    hidesHud: true,
    dim: false,
    create(root) {
      root.classList.add('scr-main');
      const roam = menuItem({ big: true, label: 'Free Roam', hint: 'Drive anywhere in Greater Vancouver on your own: chase near misses, collect postcards.',
        onSelect: () => { ui.closeAll(); game.setMode('roam'); } });
      roam.dataset.navDefault = '';
      openItem = menuItem({ big: true, label: 'Open a Room', hint: HINT_OPEN, onSelect: () => lobby('open') });
      joinItem = menuItem({ big: true, label: 'Join a Room', hint: HINT_JOIN, onSelect: () => lobby('home') });
      const items = [
        sectionLabel('Single player'),
        roam,
        menuItem({ big: true, label: 'Grand Prix', hint: 'Kart-style races against computer rivals past the landmarks of the Lower Mainland.',
          onSelect: () => ui.open('raceSelect') }),
        mpLabel,
        openItem,
        joinItem,
        sectionLabel('Garage and setup'),
        menuItem({ big: true, label: 'Garage', hint: 'Choose, buy and paint your car.', onSelect: () => ui.open('garage') }),
        menuItem({ big: true, label: 'Change plate', hint: 'Your plate is your name in multiplayer and on your car.',
          onSelect: () => ui.replace('register', { next: 'main' }) }),
        menuItem({ big: true, label: 'Options', hint: 'Graphics, audio, controls and game settings.', onSelect: () => ui.open('options') }),
        menuItem({ big: true, label: 'Credits', hint: 'Map data, software, fonts and audio credits.', onSelect: () => ui.open('credits') }),
      ];
      root.append(
        h('div', { class: 'main-shade' }),
        h('div', { class: 'main-col' }, logo('small'), h('div', { class: 'ui-menu' }, items)),
        card,
        h('div', { class: 'ui-footer' }, h('div', { class: 'ui-hintline', data: { hintline: true } }),
          promptBar([{ key: 'move', label: 'Select' }, { key: 'accept', label: 'OK' }, { key: 'back', label: 'Title' }])));
    },
    onShow() {
      if (game.mode !== 'menu') game.setMode('menu');
      refreshCard();
      refreshOnline();
      if (!offNet) offNet = game.events.on('netState', refreshOnline);
    },
    onHide() {
      if (offNet) offNet();
      offNet = null;
    },
    onBack() {
      ui.sound('back');
      ui.replace('title');
      return true;
    },
  };
}
