// Credits: data sources, software, fonts and the audio credits of assets/audio/manifest.json.
import { h } from '../widgets/dom.js';
import { screenFrame } from '../widgets/layout.js';
import { fetchJSONOptional } from '../../core/loader.js';

const SCROLL_STEP = 0.35; // of the visible height per key press
const SECTIONS = [
  ['RAINCITY', [
    ['Greater Vancouver Driving Sim', 'An original game. The whole map is generated from open data.'],
  ]],
  ['Map data', [
    ['OpenStreetMap', '© OpenStreetMap contributors. Open Database License (ODbL) 1.0. openstreetmap.org/copyright'],
    ['Overture Maps Foundation', 'Buildings, land use, land cover and water. overturemaps.org'],
  ]],
  ['Elevation', [
    ['High Resolution Digital Elevation Model (HRDEM)', 'Natural Resources Canada. Contains information licensed under the Open Government Licence - Canada.'],
    ['Terrain Tiles', 'Mapzen terrain tiles hosted on AWS Open Data, built from public elevation sources.'],
  ]],
  ['Software', [
    ['three.js', '© three.js authors. MIT License.'],
    ['earcut', '© Mapbox. ISC License.'],
  ]],
  ['Fonts', [
    ['Barlow Condensed, Barlow Semi Condensed', '© 2017 The Barlow Project Authors. SIL Open Font License 1.1.'],
    ['Orbitron', '© 2018 The Orbitron Project Authors. SIL Open Font License 1.1.'],
  ]],
];
const DISCLAIMER = 'Street, landmark and car model names are used for identification only. '
  + 'This game is not affiliated with or endorsed by any manufacturer, agency or municipality.';

export default function creditsScreen(game) {
  let scroll = null;
  let audioBox = null;
  let audioLoaded = false;

  const section = (title, rows) => h('section', { class: 'credits-section' }, h('h2', { text: title }),
    rows.map(([name, text]) => h('div', { class: 'credits-row' }, h('b', { text: name }), h('span', { text }))));

  async function loadAudio() {
    const audio = game.systems.audio;
    if (audioLoaded || !audio) return; // no audio system: no manifest to credit (and no request for a missing file)
    audioLoaded = true;
    let list = audio.entries instanceof Map ? [...audio.entries.values()] : null;
    if (!list || !list.length) {
      const m = await fetchJSONOptional('./assets/audio/manifest.json', null);
      list = Array.isArray(m) ? m : (m && (m.entries || m.sounds || m.files)) || [];
    }
    const seen = new Map();
    for (const e of list) {
      if (!e || !(e.author || e.source)) continue;
      const key = (e.author || '') + '|' + (e.licence || e.license || '');
      const row = seen.get(key) || { author: e.author || 'Unknown author', licence: e.licence || e.license || '', n: 0, source: e.source || '' };
      row.n++;
      seen.set(key, row);
    }
    if (!seen.size) return;
    audioBox.replaceChildren(section('Audio', [...seen.values()].map((r) => [
      r.author, `${r.n} ${r.n === 1 ? 'recording' : 'recordings'}. ${r.licence}${r.source && seen.size < 12 ? '. ' + r.source : ''}`])));
  }

  return {
    hidesHud: true,
    dim: true,
    create(root) {
      const frame = screenFrame({ title: 'Credits', prompts: [{ key: 'move', label: 'Scroll' }, { key: 'back', label: 'Back' }] });
      audioBox = h('div');
      scroll = h('div', { class: 'credits-scroll ui-scroll' },
        SECTIONS.map(([t, rows]) => section(t, rows)), audioBox, h('p', { class: 'credits-note', text: DISCLAIMER }));
      frame.body.appendChild(scroll);
      root.classList.add('scr-credits');
      root.appendChild(frame.el);
    },
    onShow() {
      scroll.scrollTop = 0;
      loadAudio();
    },
    onMove(dir) {
      if (dir === 'up' || dir === 'down') scroll.scrollTop += (dir === 'down' ? 1 : -1) * scroll.clientHeight * SCROLL_STEP;
    },
  };
}
