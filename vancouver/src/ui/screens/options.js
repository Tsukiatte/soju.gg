// Options: Graphics / Audio / Controls / Game. Every control writes straight to game.settings (which
// persists and emits 'settingsChanged'); the owning systems react on their own.
import { h } from '../widgets/dom.js';
import { toggleRow, selectRow, sliderRow, actionRow, menuItem, infoRow, sectionLabel } from '../widgets/controls.js';
import { screenFrame, tabBar } from '../widgets/layout.js';
import { keyLabel, padLabel, ACTION_LABELS, HIDDEN_ACTIONS, PAD_FALLBACK, PAD_ANALOG } from '../widgets/keys.js';
import * as inputModule from '../../core/input.js';

const pct = (v) => Math.round(v * 100) + '%';

export default function optionsScreen(game, ui) {
  const s = game.settings;
  const bind = (key) => ({ get: () => s.get(key), set: (v) => s.set(key, v) });
  let tabs = null;

  function graphics(c) {
    c.append(
      selectRow({ label: 'Quality', hint: 'Internal resolution. PS2 is the authentic 448 lines, Native is the sharpest and the heaviest.',
        options: [{ value: 'ps2', label: 'PS2  448 lines' }, { value: 'ps2hd', label: 'PS2 HD' }, { value: 'native', label: 'Native' }], ...bind('quality') }),
      toggleRow({ label: 'Dither', hint: 'Ordered dithering of the final image, like a console of the era.', ...bind('dither') }),
      // 'antialias' is declared by src/render/pipeline.js (default on); an undefined value reads as on.
      toggleRow({ label: 'Anti-aliasing', hint: 'Smooths jagged edges (4x MSAA). Turn off on slow machines.',
        get: () => s.get('antialias') !== false, set: (v) => s.set('antialias', !!v) }),
      sliderRow({ label: 'Draw Distance', hint: 'How far buildings, roads and trees are drawn. Lower it on slow machines.',
        min: 0.5, max: 1.5, step: 0.1, format: pct, ...bind('drawDistance') }),
      toggleRow({ label: 'Motion Blur', hint: 'Subtle speed trails at high speed.', ...bind('motionBlur') }),
      sliderRow({ label: 'Field of View', hint: 'Wider feels faster, narrower shows more detail ahead.',
        min: 50, max: 90, step: 1, format: (v) => Math.round(v) + '°', ...bind('fov') }),
      toggleRow({ label: 'Minimap', hint: 'Show the minimap while driving.', ...bind('showMinimap') }),
      toggleRow({ label: 'FPS Counter', hint: 'Frame rate, frame time, draw calls and triangles.', ...bind('showFps') }));
  }
  function audio(c) {
    const vol = (label, key, hint) => sliderRow({ label, hint, min: 0, max: 1, step: 0.05, format: pct, ...bind(key) });
    c.append(
      vol('Master Volume', 'masterVolume', 'Overall loudness.'),
      vol('Music', 'musicVolume', 'Radio stations and menu music.'),
      vol('Effects', 'sfxVolume', 'Tyres, crashes, traffic, the city.'),
      vol('Engine', 'engineVolume', 'Your own engine and exhaust.'));
  }
  function controls(c) {
    const padMap = inputModule.PAD_BINDINGS || PAD_FALLBACK;
    const head = h('div', { class: 'ui-binding ui-binding-head' },
      h('span', { text: 'Action' }), h('span', { text: 'Keyboard' }), h('span', { text: 'Gamepad' }));
    const list = h('div', { class: 'ui-bindings ui-scroll' });
    for (const action of Object.keys(inputModule.KEY_BINDINGS)) {
      if (HIDDEN_ACTIONS.has(action)) continue;
      const keys = inputModule.KEY_BINDINGS[action].map((k) => h('kbd', { class: 'ui-key', text: keyLabel(k) }));
      const pads = [];
      if (PAD_ANALOG[action]) pads.push(h('kbd', { class: 'ui-key ui-key-pad', text: PAD_ANALOG[action] }));
      for (const b of padMap[action] || []) pads.push(h('kbd', { class: 'ui-key ui-key-pad', text: padLabel(b) }));
      list.appendChild(h('div', { class: 'ui-binding', data: { nav: true, sound: 'none', hint: 'Bindings are fixed in this version.' } },
        h('span', { text: ACTION_LABELS[action] || action }), h('span', null, keys), h('span', null, pads)));
    }
    c.append(
      selectRow({ label: 'Handling', hint: 'Free roam only. Simulation has weight and grip limits, Arcade drifts and forgives. Races are always Arcade.',
        options: [{ value: 'sim', label: 'Simulation' }, { value: 'arcade', label: 'Arcade' }], ...bind('handling') }),
      sliderRow({ label: 'Steering Assist', hint: 'Stability and counter-steer help. 0% is raw, 100% is forgiving.',
        min: 0, max: 1, step: 0.1, format: pct, ...bind('steerAssist') }),
      toggleRow({ label: 'Automatic Gearbox', hint: 'Off: shift yourself with X (up) and Z (down).', ...bind('autoGearbox') }),
      toggleRow({ label: 'Automatic Headlights', hint: 'Lights come on by themselves at dusk. Off: use the headlight key.', ...bind('autoHeadlights') }),
      selectRow({ label: 'Camera', hint: 'Driving view. C cycles through the views while driving.',
        options: [{ value: 'chase', label: 'Chase' }, { value: 'far', label: 'Far Chase' }, { value: 'hood', label: 'Hood' }, { value: 'bumper', label: 'Bumper' }],
        ...bind('cameraMode') }),
      selectRow({ label: 'Speed Effects', hint: 'Wider view, camera shake, edge blur and wind streaks at speed. Reduced lowers shake and blur.',
        options: [{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }, { value: 'off', label: 'Off' }], ...bind('speedFx') }),
      selectRow({ label: 'Speed Units', hint: 'Speedometer units.', options: [{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }], ...bind('units') }),
      sectionLabel('Key bindings'), head, list);
  }
  function gameTab(c) {
    const profile = game.profile;
    c.append(
      selectRow({ label: 'Traffic', hint: 'Light: empty roads. Realistic: everyday Vancouver. Heavy: busy, slow, near gridlock. Swimmable: slow highway flow with gaps to weave through. K cycles while driving.',
        options: [{ value: 'light', label: 'Light' }, { value: 'realistic', label: 'Realistic' }, { value: 'heavy', label: 'Heavy' }, { value: 'swimmable', label: 'Swimmable' }],
        ...bind('trafficLevel') }),
      toggleRow({ label: 'Free Spawn', hint: 'On: every car can be driven without buying it. Off: earn them.', ...bind('freeSpawn') }),
      toggleRow({ label: 'Time Progression', hint: 'Let the clock run: a full day takes a while.', ...bind('timeProgress') }),
      selectRow({ label: 'Season', hint: 'Spring blossom, summer green, autumn colour or bare winter trees.', ...bind('season'), options: [
        { value: 'spring', label: 'Spring' }, { value: 'summer', label: 'Summer' }, { value: 'autumn', label: 'Autumn' }, { value: 'winter', label: 'Winter' }] }),
      selectRow({ label: 'Weather', hint: 'Applies immediately.', ...bind('weather'), options: [
        { value: 'clear', label: 'Clear' }, { value: 'overcast', label: 'Overcast' }, { value: 'rain', label: 'Rain' }, { value: 'fog', label: 'Fog' }] }),
      actionRow({ label: 'Player Name', hint: 'Shown to other drivers in multiplayer rooms.',
        value: () => (profile ? profile.name : s.get('playerName')) || '—',
        onSelect: async (el) => {
          const v = await ui.prompt('The name other drivers see.', profile ? profile.name : s.get('playerName'), { title: 'Player name', maxLength: 16 });
          if (v == null || !v.trim()) return;
          if (profile) profile.name = v;
          else s.set('playerName', v.trim().slice(0, 16));
          el.refresh();
        } }),
      menuItem({ label: 'Reset Save Data', hint: 'Erase money, cars, postcards and records. Settings are kept.',
        onSelect: async () => {
          if (!profile) return ui.toast('No save data on this device', { kind: 'info' });
          if (!(await ui.confirm('Erase all progress: money, owned cars, postcards, records?', { title: 'Reset save data', yes: 'Erase', no: 'Keep' }))) return;
          profile.reset();
          ui.toast('Save data erased', { kind: 'good' });
        } }));
  }

  return {
    hidesHud: true,
    dim: true,
    create(root) {
      const frame = screenFrame({ title: 'Options', prompts: [
        { key: 'tab', label: 'Tab' }, { key: 'move', label: 'Select' }, { key: 'adjust', label: 'Change' }, { key: 'back', label: 'Back' }] });
      tabs = tabBar([
        { id: 'graphics', label: 'Graphics', build: graphics }, { id: 'audio', label: 'Audio', build: audio },
        { id: 'controls', label: 'Controls', build: controls }, { id: 'game', label: 'Game', build: gameTab },
      ], () => ui.refocus());
      frame.body.append(tabs.el, tabs.body);
      root.classList.add('scr-options');
      root.appendChild(frame.el);
      tabs.select('graphics');
    },
    onShow(params) {
      tabs.select((params && params.tab) || tabs.current || 'graphics');
    },
    onTab(dir) {
      tabs.cycle(dir);
    },
  };
}
