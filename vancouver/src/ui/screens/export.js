// Screen 'export' (pause menu > Export Assets): explains the asset export and opens the in-browser
// exporter (export.html) in a new tab, centred on the player's current position.
// Registered through the EXTERNAL list of ./index.js (default export = screen factory).
// The export itself lives in src/export/ and export.html; guide: EXPORT.md.
import { h } from '../widgets/dom.js';
import { selectRow, menuItem, infoRow, sectionLabel } from '../widgets/controls.js';
import { screenFrame } from '../widgets/layout.js';
import { xToLon, zToLat } from '../../core/geo.js';

const PRESETS = [
  { value: 'generic', label: 'Blender / Unity / Godot' },
  { value: 'roblox', label: 'Roblox Studio' },
];
const RADII = [250, 400, 500, 800, 1200, 2000].map((r) => ({ value: r, label: `${r} m (${(r * 2 / 1000).toFixed(1)} km wide)` }));
const ROBLOX_PRACTICAL_RADIUS = 800;

export function exporterUrl(pos, preset, radius) {
  const q = new URLSearchParams({ x: pos.x.toFixed(1), z: pos.z.toFixed(1), r: String(radius), preset });
  return new URL('../../../export.html?' + q.toString(), import.meta.url).href;
}

export default function exportScreen(game, ui) {
  let preset = 'generic';
  let radius = 500;
  let where = null;
  let note = null;
  const rows = [];

  const position = () => {
    const p = game.player?.vehicle?.pos || game.focus || { x: 0, z: 0 };
    return { x: p.x || 0, z: p.z || 0 };
  };
  function refresh() {
    const p = position();
    where.textContent = `${zToLat(p.z).toFixed(5)}, ${xToLon(p.x).toFixed(5)}`;
    note.textContent = preset === 'roblox'
      ? (radius > ROBLOX_PRACTICAL_RADIUS
        ? 'Roblox: every mesh is an asset upload. Regions up to about 1.6 km wide are practical for one place.'
        : 'Roblox: meshes are split under the triangle limit, scaled to studs, with a script that places them.')
      : 'GLB or OBJ in metres, Y up. Buildings, roads, terrain maps, trees, props and data, plus a manifest.';
    for (const r of rows) r.refresh?.();
  }
  function open() {
    const url = exporterUrl(position(), preset, radius);
    const tab = window.open(url, '_blank'); // same-origin page of this site; null only when pop-ups are blocked
    if (tab) tab.opener = null;
    else ui.toast?.('The browser blocked the new tab. Allow pop-ups or open export.html by hand.', { kind: 'bad' });
  }

  return {
    pausesGame: true,
    hidesHud: true,
    create(root) {
      root.classList.add('scr-export');
      const frame = screenFrame({ title: 'Export Assets', kicker: 'Take the map into other engines' });
      where = h('span');
      note = h('p', { class: 'ui-hintline', style: 'margin-top: calc(var(--u) * 10); max-width: calc(var(--u) * 760)' });
      const add = (el) => (rows.push(el), el);
      frame.body.append(
        h('div', { class: 'ui-menu ui-menu-compact' },
          sectionLabel('Region around your car'),
          infoRow('Centre (lat, lon)', where),
          add(selectRow({ label: 'Size', hint: 'How far around your car the export reaches.', options: RADII,
            get: () => radius, set: (v) => { radius = v; refresh(); } })),
          add(selectRow({ label: 'Target', hint: 'Roblox Studio gets studs, mesh limits and a placement script.', options: PRESETS,
            get: () => preset, set: (v) => { preset = v; refresh(); } })),
          menuItem({ label: 'Open the Exporter', big: true, hint: 'Opens export.html in a new tab. Pick layers there and save a ZIP. Nothing is uploaded.', onSelect: open }),
          sectionLabel('Also there'),
          infoRow('Model packs', h('span', { text: 'Cars, landmarks and the race-track kit as GLB' })),
          infoRow('Command line', h('span', { text: 'node tools/export/export.mjs (see EXPORT.md)' }))),
        note);
      root.append(frame.el);
    },
    onShow() {
      refresh();
    },
  };
}
