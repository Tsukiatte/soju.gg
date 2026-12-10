// Pause menu (Esc / Start while driving). Pauses the simulation; quick controls for the radio, the
// time of day and the weather talk to game.systems.audio / game.systems.sky when they exist.
import { h } from '../widgets/dom.js';
import { menuItem, selectRow, sliderRow } from '../widgets/controls.js';
import { promptBar } from '../widgets/layout.js';

const WEATHER = [
  { value: 'clear', label: 'Clear' }, { value: 'overcast', label: 'Overcast' },
  { value: 'rain', label: 'Rain' }, { value: 'fog', label: 'Fog' },
];
const RADIO_OFF = -1;

export function clockText(hours) {
  const t = ((hours % 24) + 24) % 24;
  const hh = Math.floor(t);
  const mm = Math.floor((t - hh) * 60);
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

export default function pauseScreen(game, ui) {
  const rows = [];
  let raceItems = [];
  let roamItems = [];
  let timeRow = null;
  let room = null;
  const sky = () => game.systems.sky;
  const radio = () => game.systems.audio && game.systems.audio.radio;

  function radioOptions() {
    const r = radio();
    if (!r || !r.stations || !r.stations.length) return [];
    return [{ value: RADIO_OFF, label: 'Off' }, ...r.stations.map((s, i) => ({ value: i, label: (s && s.name) || 'Station ' + (i + 1) }))];
  }
  function setRadio(i) {
    const r = radio();
    if (!r) return;
    if (i === RADIO_OFF) r.off?.();
    else if (r.set) r.set(i);
    else for (let n = 0; n < r.stations.length && r.index !== i; n++) r.next();
  }
  async function quit() {
    if (!(await ui.confirm('Return to the main menu? Your progress is saved.', { title: 'Quit to main menu', yes: 'Quit', no: 'Stay' }))) return;
    if (game.mode === 'race') game.systems.race?.abort?.();
    ui.closeAll();
    game.setMode('menu');
  }

  return {
    pausesGame: true,
    rememberFocus: false, // always opens on Resume, so Esc then Enter is a safe reflex
    hidesHud: true,
    create(root) {
      root.classList.add('scr-pause');
      const add = (el) => (rows.push(el), el);
      const restart = menuItem({ label: 'Restart Race', hint: 'Back to the starting grid.',
        onSelect: () => { ui.closeAll(); game.systems.race?.restart?.(); } });
      const abandon = menuItem({ label: 'Quit Race', hint: 'Leave the race and return to free roam.',
        onSelect: () => { ui.closeAll(); game.systems.race?.abort?.(); if (game.mode === 'race') game.setMode('roam'); } });
      raceItems = [restart, abandon];
      // not offered in the middle of a race
      const map = menuItem({ label: 'Map', hint: 'Greater Vancouver at a glance. Pick a spot to teleport there.', onSelect: () => ui.open('map') });
      const garage = menuItem({ label: 'Garage', hint: 'Swap, buy or repaint your car.', onSelect: () => ui.open('garage') });
      const exportItem = menuItem({ label: 'Export Assets', hint: 'Save the world around you as meshes and textures for other engines.',
        onSelect: () => ui.open('export') });
      roamItems = [map, garage, exportItem];
      room = h('div', { class: 'pause-room' });
      const list = h('div', { class: 'ui-menu ui-menu-compact' },
        add(menuItem({ label: 'Resume', hint: 'Back to the road.', onSelect: () => ui.close('pause') })),
        restart, abandon,
        map, garage,
        add(menuItem({ label: 'Multiplayer', hint: 'Open a room, join one with a code or browse public rooms.', onSelect: () => ui.open('lobby') })),
        add(selectRow({ label: 'Radio', hint: 'Left / right changes the station.', options: radioOptions,
          get: () => { const r = radio(); return r && r.index >= 0 ? r.index : RADIO_OFF; }, set: setRadio })),
        (timeRow = add(sliderRow({ label: 'Time', hint: 'Left / right moves the clock.', min: 0, max: 23.5, step: 0.5, format: clockText,
          get: () => { const s = sky(); return s ? Math.round((s.time % 24) * 2) / 2 : 12; }, set: (v) => sky()?.setTime?.(v) }))),
        add(selectRow({ label: 'Weather', hint: 'Rain makes the roads slick.', options: WEATHER,
          get: () => (sky() && sky().weather) || game.settings.get('weather'), set: (v) => game.settings.set('weather', v) })),
        add(menuItem({ label: 'Photo Mode', hint: 'Free camera, filters and a clean frame.', onSelect: () => ui.replace('photo') })),
        add(menuItem({ label: 'Options', hint: 'Graphics, audio, controls and game settings.', onSelect: () => ui.open('options') })),
        exportItem,
        add(menuItem({ label: 'Quit to Main Menu', hint: 'Leave the session. Progress is saved automatically.', onSelect: quit })));
      root.append(
        h('div', { class: 'pause-panel' },
          h('div', { class: 'pause-head' }, h('h1', { class: 'ui-title', text: 'Paused' }), room),
          list),
        h('div', { class: 'ui-footer' }, h('div', { class: 'ui-hintline', data: { hintline: true } }),
          promptBar([{ key: 'move', label: 'Select' }, { key: 'adjust', label: 'Change' }, { key: 'accept', label: 'OK' }, { key: 'start', label: 'Resume' }])));
    },
    onShow() {
      const racing = game.mode === 'race';
      for (const el of raceItems) el.style.display = racing ? '' : 'none';
      for (const el of roamItems) el.style.display = racing ? 'none' : '';
      for (const r of rows) r.refresh?.();
      const s = sky();
      timeRow.classList.toggle('is-disabled', !s || !s.setTime);
      const net = game.systems.net;
      const code = net && net.state === 'online' && net.room && (net.room.code || net.room);
      room.textContent = code ? 'Room ' + code : 'Single player';
    },
  };
}
