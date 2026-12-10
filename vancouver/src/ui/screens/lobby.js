// Multiplayer lobby screen ('lobby'): OPEN A ROOM · JOIN BY CODE · BROWSE ROOMS, and inside a room the
// player list with pings, chat, the invite link, LEAVE and START DRIVING. Owner: net agent.
//
//   install(game, net)          called by src/net/net.js after boot:
//       ui system present  -> ui.registerScreen('lobby', ...)   (open it with ui.open('lobby'))
//       no ui system       -> self-mounted overlay: key N toggles it, ?lobby=1 opens it at boot
//   net.openLobby() / net.closeLobby() work in both cases.
//
// Built from the shared menu widgets (src/ui/widgets) so it looks like every other screen; the few
// lobby-specific bits (text fields, room code, player list, chat) are styled by the scoped rules
// injected below. Everything a peer sent is rendered with textContent only, never as HTML.
import { h, clear } from '../widgets/dom.js';
import { menuItem, toggleRow, selectRow, sectionLabel } from '../widgets/controls.js';
import { screenFrame } from '../widgets/layout.js';

const CHAT_LINES_MAX = 60;
const NAME_MAX = 16;
const ROOM_NAME_MAX = 24;
const CHAT_MAX = 120;
const STANDALONE_KEY = 'KeyN';

const CSS = `
.netlobby { display: flex; flex-direction: column; gap: 10px; width: min(760px, 92vw);
  font-family: "Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif; color: #e9eefb; }
.netlobby-status { min-height: 1.5em; padding: 7px 14px; border-left: 5px solid var(--accent, #ffc400);
  background: linear-gradient(90deg, rgba(11, 16, 32, 0.92), rgba(11, 16, 32, 0.55)); font-style: italic;
  font-weight: 600; letter-spacing: 0.02em; }
.netlobby-status.is-error { border-left-color: #ff4a3d; color: #ffd6d0; }
.netlobby-status.is-good { border-left-color: #3ddc84; }
.netlobby-status.is-busy::after { content: ''; display: inline-block; width: 1.2em; text-align: left;
  animation: netlobby-dots 1s steps(4, end) infinite; }
@keyframes netlobby-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
.netlobby-field { display: flex; align-items: center; gap: 14px; padding: 2px 0; }
.netlobby-field > span { min-width: 9.5em; text-transform: uppercase; font-style: italic; font-weight: 700;
  letter-spacing: 0.05em; color: #9fb0d6; }
.netlobby-input { flex: 1; min-width: 0; box-sizing: border-box; padding: 8px 12px; font: inherit; font-size: 1.15em;
  font-weight: 700; letter-spacing: 0.04em; color: #fff; background: #0b1020; border: 2px solid #2c3b6b;
  border-radius: 0; outline: none; transition: border-color 0.1s; }
.netlobby .netlobby-input { margin: 0; width: auto; }
.netlobby-input:focus { border-color: var(--accent, #ffc400); }
.netlobby-input::placeholder { color: #55628a; }
.netlobby-code-input { text-transform: uppercase; letter-spacing: 0.18em; }
.netlobby-note { font-size: 0.86em; color: #8b98bb; line-height: 1.3; }
.netlobby-banner { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 18px; padding: 6px 14px 8px;
  background: linear-gradient(100deg, rgba(255, 196, 0, 0.16), rgba(11, 16, 32, 0.75) 55%); border-left: 5px solid var(--accent, #ffc400); }
.netlobby-code { font-size: 2.7em; line-height: 1; font-weight: 800; font-style: italic; letter-spacing: 0.1em;
  color: var(--accent, #ffc400); text-shadow: 2px 2px 0 #000; user-select: all; }
.netlobby-roomname { font-size: 1.35em; font-weight: 700; font-style: italic; text-transform: uppercase; }
.netlobby-meta { color: #9fb0d6; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
.netlobby-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); gap: 14px; }
.netlobby-list { display: flex; flex-direction: column; gap: 4px; max-height: 30vh; overflow-y: auto; }
.netlobby-player { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: rgba(22, 31, 62, 0.85);
  border-left: 4px solid #2c3b6b; font-weight: 700; font-size: 1.1em; }
.netlobby-player.is-self { border-left-color: var(--accent, #ffc400); }
.netlobby-player .netlobby-pname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.netlobby-swatch { width: 12px; height: 12px; transform: skewX(-12deg); border: 1px solid rgba(255, 255, 255, 0.5); flex: none; }
.netlobby-tag { padding: 0 6px; font-size: 0.72em; font-weight: 800; font-style: italic; letter-spacing: 0.06em;
  color: #0b1020; background: var(--accent, #ffc400); }
.netlobby-tag.is-you { background: #dfe7fb; }
.netlobby-ping { min-width: 4.2em; text-align: right; font-variant-numeric: tabular-nums; color: #9fb0d6; font-size: 0.9em; }
.netlobby-chat { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.netlobby-log { height: 22vh; min-height: 96px; overflow-y: auto; padding: 8px 10px; background: rgba(8, 12, 26, 0.85);
  border: 2px solid #1c2748; display: flex; flex-direction: column; gap: 2px; font-size: 1.02em; overflow-wrap: anywhere; }
.netlobby-log .is-system { color: #8b98bb; font-style: italic; }
.netlobby-log b { color: var(--accent, #ffc400); font-weight: 700; margin-right: 6px; }
.netlobby-rooms { display: flex; flex-direction: column; gap: 4px; max-height: 40vh; overflow-y: auto; }
.netlobby-empty { padding: 18px 12px; text-align: center; color: #8b98bb; font-style: italic; background: rgba(8, 12, 26, 0.6); }
.netlobby-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.netlobby-actions > * { flex: 1 1 180px; }
.netlobby-standalone { position: fixed; inset: 0; z-index: 40; display: none; align-items: center; justify-content: center;
  pointer-events: auto; background: rgba(5, 8, 18, 0.78); font-size: 18px; }
.netlobby-standalone.is-open { display: flex; }
.netlobby-standalone [data-nav] { cursor: pointer; padding: 8px 14px; margin: 2px 0; background: #16204a; color: #fff;
  font-weight: 700; font-style: italic; text-transform: uppercase; transform: skewX(-8deg); outline: none; }
.netlobby-standalone [data-nav]:hover, .netlobby-standalone [data-nav]:focus { background: #ffc400; color: #0b1020; }
.netlobby-standalone .ui-title { margin: 0 0 8px; font: italic 800 2em "Barlow Condensed", "Arial Narrow", Arial, sans-serif;
  color: #ffc400; text-transform: uppercase; }
`;

function injectCss() {
  if (document.getElementById('netlobby-style')) return;
  document.head.appendChild(h('style', { id: 'netlobby-style', text: CSS }));
}

const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);

/** Screen definition for ui.registerScreen. `host` = { close(), closeAll(), refocus() } abstracts the ui system. */
export function createLobbyScreen(game, net, host) {
  const ev = game.events;
  const chat = []; // {name, text, system}
  let view = 'home';
  let frame = null;
  let body = null;
  let statusEl = null;
  let visible = false;
  let offs = [];
  // live sub-elements of the current view
  let playersEl = null;
  let logEl = null;
  let roomsEl = null;
  let bannerEl = null;
  const draft = { roomName: '', isPublic: true, max: 8, code: '' };

  // chat history is kept while the screen is closed (the HUD shows new lines while driving)
  ev.on('netChat', (m) => pushChat({ name: m.name, text: m.text }));
  ev.on('netPlayerJoined', (p) => pushChat({ system: true, text: `${p.name} joined the room` }));
  ev.on('netPlayerLeft', (p) => pushChat({ system: true, text: `${p.name} left the room` }));
  ev.on('netState', (s) => {
    if (s.state === 'offline') chat.length = 0;
  });

  function pushChat(line) {
    chat.push(line);
    if (chat.length > CHAT_LINES_MAX) chat.shift();
    if (logEl) appendChat(line, true);
  }
  function appendChat(line, scroll) {
    const row = line.system
      ? h('div', { class: 'is-system', text: line.text })
      : h('div', null, h('b', { text: line.name }), h('span', { text: line.text }));
    logEl.appendChild(row);
    while (logEl.childElementCount > CHAT_LINES_MAX) logEl.firstChild.remove();
    if (scroll) logEl.scrollTop = logEl.scrollHeight;
  }

  // ---- shared pieces -----------------------------------------------------------------------------
  function field(label, input) {
    return h('label', { class: 'netlobby-field' }, h('span', { text: label }), input);
  }
  function textInput({ value, max, placeholder, cls, onEnter, onInput }) {
    const el = h('input', {
      class: 'ui-input netlobby-input' + (cls ? ' ' + cls : ''), type: 'text', maxlength: max, spellcheck: 'false',
      autocomplete: 'off', placeholder,
    });
    el.value = value || '';
    el.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing must never reach the game or the menu navigation
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        onEnter?.(el.value);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        el.blur();
      }
    });
    if (onInput) el.addEventListener('input', () => onInput(el.value));
    return el;
  }
  const go = (v) => {
    if (view === 'browse' && v !== 'browse') net.browse(false);
    view = v;
    render();
  };
  const report = (p) => p.catch(() => {}); // the error is shown through netState

  function refreshStatus() {
    if (!statusEl) return;
    const s = net.state;
    let text = net.status;
    if (!text) {
      text = s === 'offline'
        ? 'Not connected. Single player never opens a network connection.'
        : s === 'connecting' ? 'Connecting' : '';
    }
    statusEl.textContent = text;
    statusEl.className = 'netlobby-status' + (s === 'error' ? ' is-error' : s === 'connecting' ? ' is-busy' : s === 'online' ? ' is-good' : '');
  }

  // ---- views -------------------------------------------------------------------------------------
  function viewHome() {
    net.markNameAsked?.(); // the name field below is the question
    const name = textInput({
      value: net.storedName(), max: NAME_MAX, placeholder: 'Your name',
      onInput: (v) => v.trim() && net.setName(v),
    });
    return [
      field('Driver name', name),
      menuItem({ label: 'Open a room', big: true, hint: 'Host a room and invite friends with a code or a link', onSelect: () => go('open') }),
      menuItem({ label: 'Join by code', big: true, hint: 'Enter a room code such as VAN-7K3Q', onSelect: () => go('join') }),
      menuItem({ label: 'Browse rooms', big: true, hint: 'See the public rooms that are open right now', onSelect: () => go('browse') }),
      menuItem({ label: 'Back', hint: 'Return to single player', onSelect: () => host.close() }),
      h('div', { class: 'netlobby-note', text:
        'Rooms are peer to peer (up to 8 players): there is no game server, so players in your room can see your IP address. ' +
        'Nothing is sent until you open, join or browse rooms.' }),
    ];
  }

  function viewOpen() {
    const submit = () => report(net.createRoom({ name: draft.roomName, isPublic: draft.isPublic, maxPlayers: draft.max }));
    const nameInput = textInput({
      value: draft.roomName, max: ROOM_NAME_MAX, placeholder: 'Optional: your name is used otherwise', onEnter: submit, onInput: (v) => (draft.roomName = v),
    });
    return [
      sectionLabel('Open a room'),
      field('Room name', nameInput),
      toggleRow({
        label: 'Public', hint: 'Public rooms appear in BROWSE ROOMS. Private rooms need the code or the invite link.',
        get: () => draft.isPublic, set: (v) => (draft.isPublic = v),
      }),
      selectRow({
        label: 'Max players', hint: 'How many drivers may be in the room',
        options: [2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) })), get: () => draft.max, set: (v) => (draft.max = v),
      }),
      menuItem({ label: 'Open room', big: true, hint: 'Create the room and get its code', onSelect: submit }),
      menuItem({ label: 'Back', onSelect: () => go('home') }),
    ];
  }

  function viewJoin() {
    const submit = () => report(net.joinRoom(draft.code));
    const codeInput = textInput({
      value: draft.code, max: 200, placeholder: 'VAN-XXXX', cls: 'netlobby-code-input', onEnter: submit, onInput: (v) => (draft.code = v),
    });
    setTimeout(() => visible && view === 'join' && codeInput.focus(), 60);
    return [
      sectionLabel('Join by code'),
      field('Room code', codeInput),
      h('div', { class: 'netlobby-note', text: 'Type the code your friend gave you, or paste the whole invite link.' }),
      menuItem({ label: 'Join', big: true, hint: 'Connect to the room', onSelect: submit }),
      menuItem({ label: 'Back', onSelect: () => go('home') }),
    ];
  }

  function viewBrowse() {
    roomsEl = h('div', { class: 'netlobby-rooms' });
    net.browse(true);
    fillRooms();
    return [
      sectionLabel('Public rooms'),
      roomsEl,
      menuItem({ label: 'Back', onSelect: () => go('home') }),
    ];
  }
  function fillRooms() {
    if (!roomsEl) return;
    clear(roomsEl);
    const rooms = net.rooms || [];
    if (!rooms.length) {
      roomsEl.appendChild(h('div', { class: 'netlobby-empty', text: 'Looking for public rooms… none found yet. Open one and others will see it here.' }));
    }
    for (const r of rooms) {
      const full = r.players >= r.max;
      roomsEl.appendChild(menuItem({
        label: r.name,
        value: `${r.code} · ${r.players}/${r.max} · ${r.mode === 'race' ? 'RACE' : 'FREE ROAM'}`,
        hint: full ? 'This room is full' : `Join ${r.name}`,
        disabled: full,
        onSelect: () => report(net.joinRoom(r.code)),
      }));
    }
    host.refocus();
  }

  function viewConnecting() {
    return [
      sectionLabel('Connecting'),
      h('div', { class: 'netlobby-note', text: 'Finding the other players through public relays, then connecting directly. This usually takes a few seconds.' }),
      menuItem({ label: 'Cancel', onSelect: () => net.leave() }),
    ];
  }

  function viewRoom() {
    bannerEl = h('div', { class: 'netlobby-banner' });
    playersEl = h('div', { class: 'netlobby-list' });
    logEl = h('div', { class: 'netlobby-log' });
    for (const line of chat) appendChat(line, false);
    const send = (v, el) => {
      if (net.sendChat(v)) el.value = '';
    };
    const chatInput = textInput({ max: CHAT_MAX, placeholder: 'Say something… (Enter to send)', onEnter: (v) => send(v, chatInput) });
    const copy = menuItem({
      label: 'Copy invite link', hint: 'Anyone who opens the link joins this room', onSelect: () => {
        const link = net.inviteLink();
        const done = (ok) => {
          copy.setLabel(ok ? 'Link copied' : link);
          setTimeout(() => copy.isConnected && copy.setLabel('Copy invite link'), ok ? 1600 : 8000);
        };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => done(true), () => done(false));
        else done(false);
      },
    });
    fillBanner();
    fillPlayers();
    setTimeout(() => (logEl.scrollTop = logEl.scrollHeight), 0);
    return [
      bannerEl,
      h('div', { class: 'netlobby-cols' },
        h('div', null, sectionLabel('Drivers'), playersEl),
        h('div', { class: 'netlobby-chat' }, sectionLabel('Chat'), logEl, chatInput)),
      h('div', { class: 'netlobby-actions' },
        menuItem({ label: 'Start driving', hint: 'Close the menus and drive together', onSelect: startDriving }),
        copy,
        menuItem({ label: 'Leave room', hint: 'Disconnect and return to single player', onSelect: () => net.leave() })),
    ];
  }
  function fillBanner() {
    const r = net.room;
    if (!bannerEl || !r) return;
    clear(bannerEl);
    bannerEl.append(
      h('span', { class: 'netlobby-code', text: r.code }),
      h('span', { class: 'netlobby-roomname', text: r.name }),
      h('span', { class: 'netlobby-meta', text: `${r.isPublic ? 'Public' : 'Private'} · ${net.players.size + 1}/${r.max} drivers${net.isHost ? ' · you are the host' : ''}` }));
  }
  function fillPlayers() {
    if (!playersEl) return;
    clear(playersEl);
    for (const p of net.playerList()) {
      playersEl.appendChild(h('div', { class: 'netlobby-player' + (p.self ? ' is-self' : '') },
        h('i', { class: 'netlobby-swatch', style: { background: hex(p.color) } }),
        h('span', { class: 'netlobby-pname', text: p.name }),
        p.host && h('span', { class: 'netlobby-tag', text: 'HOST' }),
        p.self && h('span', { class: 'netlobby-tag is-you', text: 'YOU' }),
        h('span', { class: 'netlobby-ping', text: p.self ? '' : p.ping ? `${p.ping} ms` : '… ms' })));
    }
    fillBanner();
  }

  /** Close every menu (the lobby may sit on top of the main or pause menu) and drive. */
  function startDriving() {
    host.closeAll();
    if (game.mode === 'menu') game.setMode('roam');
  }

  function render() {
    if (!body) return;
    playersEl = logEl = roomsEl = bannerEl = null;
    const s = net.state;
    let v = view;
    if (s === 'online') v = 'room';
    else if (s === 'connecting') v = 'connecting';
    else if (v === 'room' || v === 'connecting') v = view = 'home';
    const kids = v === 'room' ? viewRoom() : v === 'connecting' ? viewConnecting() : v === 'open' ? viewOpen()
      : v === 'join' ? viewJoin() : v === 'browse' ? viewBrowse() : viewHome();
    clear(body);
    statusEl = h('div', { class: 'netlobby-status' });
    body.appendChild(h('div', { class: 'netlobby' }, kids, statusEl));
    frame.setTitle(v === 'room' ? 'Multiplayer room' : 'Multiplayer');
    refreshStatus();
    host.refocus();
  }

  let lastState = '';
  function onState() {
    const s = net.state;
    if (s !== lastState) {
      lastState = s;
      render(); // the view depends on the connection state
    } else {
      refreshStatus();
      fillBanner();
    }
  }

  return {
    pausesGame: false,
    hidesHud: true,
    blocksInput: true,
    dim: true,
    create(root) {
      injectCss();
      frame = screenFrame({ title: 'Multiplayer', kicker: 'Online' });
      body = frame.body;
      root.appendChild(frame.el);
    },
    onShow(params) {
      visible = true;
      for (const off of offs) off(); // the ui calls onShow again when an open screen gets new params
      lastState = net.state;
      if (params?.view) view = params.view;
      else if (net.state !== 'online') view = 'home';
      offs = [
        ev.on('netState', onState),
        ev.on('netPlayers', fillPlayers),
        ev.on('netRooms', fillRooms),
      ];
      render();
    },
    onHide() {
      visible = false;
      for (const off of offs) off();
      offs = [];
      if (view === 'browse') net.browse(false);
      playersEl = logEl = roomsEl = bannerEl = statusEl = null;
    },
    /** Back leaves a sub-view first; from the home view (or inside a room) it closes the screen. */
    onBack() {
      if (net.state === 'online' || net.state === 'connecting' || view === 'home') return false;
      go('home');
      return true;
    },
  };
}

/** Register the lobby with the ui system, or mount it as a self-contained overlay when there is none. */
export function install(game, net) {
  const ui = game.systems.ui;
  if (ui && typeof ui.registerScreen === 'function') {
    const def = createLobbyScreen(game, net, {
      close: () => ui.close('lobby'),
      closeAll: () => (typeof ui.closeAll === 'function' ? ui.closeAll() : ui.close('lobby')),
      refocus: () => ui.refocus?.(),
    });
    ui.registerScreen('lobby', def);
    net.openLobby = (params) => ui.open('lobby', params);
    net.closeLobby = () => ui.close('lobby');
    return;
  }

  // ---- no ui system (isolated test runs): minimal overlay of our own ------------------------------
  injectCss();
  const mount = document.getElementById('ui') || document.body;
  const root = h('div', { class: 'ui-screen netlobby-standalone', data: { screen: 'lobby' } });
  let open = false;
  const hostApi = {
    close: () => show(false),
    closeAll: () => show(false),
    refocus: () => {
      for (const el of root.querySelectorAll('[data-nav]')) el.tabIndex = 0;
    },
  };
  const def = createLobbyScreen(game, net, hostApi);
  def.create(root, game, null);
  mount.appendChild(root);
  function show(on, params) {
    if (on === open) return;
    open = on;
    root.classList.toggle('is-open', on);
    if (on) {
      game.input.block('lobby');
      def.onShow(params);
    } else {
      game.input.unblock('lobby');
      def.onHide();
    }
  }
  root.addEventListener('keydown', (e) => {
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && e.target?.matches?.('[data-nav]')) e.target.click();
  });
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.code === STANDALONE_KEY && !e.repeat) show(!open);
    else if (e.code === 'Escape' && open && def.onBack() !== true) show(false);
  });
  net.openLobby = (params) => show(true, params);
  net.closeLobby = () => show(false);
  if (game.params.get('lobby') === '1') show(true);
}
