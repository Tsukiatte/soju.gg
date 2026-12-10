// Credits: renders the project's CREDITS.md (data sources and licences, software, fonts) and one row per
// file of assets/audio/manifest.json (title or id, author, licence, source). Scrolls with the arrow keys /
// d-pad / left stick (onMove), PageUp / PageDown and the mouse wheel. Falls back to a built-in summary when
// CREDITS.md cannot be fetched (e.g. a host that does not serve .md files).
import { h } from '../widgets/dom.js';
import { screenFrame } from '../widgets/layout.js';
import { fetchJSONOptional } from '../../core/loader.js';

const SCROLL_STEP = 0.35; // of the visible height per key press
const PAGE_STEP = 0.9; // PageUp / PageDown
const CREDITS_URL = './CREDITS.md';
const MANIFEST_URL = './assets/audio/manifest.json';
const KIND_TITLES = { music: 'Music', loop: 'Ambience and engine loops', sfx: 'Sound effects' };
const FALLBACK_MD = `# RAINCITY — credits and data sources

## Map data
* **Roads, places, rail, land use** — © OpenStreetMap contributors, Open Database License (ODbL) 1.0.
* **Building footprints and heights** — Overture Maps Foundation (ODbL).
* **Terrain** — Natural Resources Canada HRDEM, Open Government Licence – Canada; Mapzen / AWS Terrain Tiles.

## Software
* **three.js** — MIT licence. **Trystero** — MIT licence. **earcut** — ISC licence.

## Fonts
* **Barlow Condensed**, **Barlow Semi Condensed**, **Orbitron** — SIL Open Font License 1.1.`;
const DISCLAIMER = 'Street, landmark and car model names are used for identification only. '
  + 'This game is not affiliated with or endorsed by any manufacturer, agency or municipality.';

// inline markdown: **bold**, [text](url) -> text, `code` -> text
function inline(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] != null) out.push(h('b', { text: m[1] }));
    else if (m[2] != null) out.push(m[2]);
    else out.push(m[4]);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Minimal markdown (#, ##, * bullets with indented continuation lines, paragraphs) -> section elements. */
function renderMarkdown(md) {
  const sections = [];
  let sec = null;
  let block = null; // { kind: 'li' | 'p', text }
  const flush = () => {
    if (!block || !sec) return (block = null);
    const cls = block.kind === 'li' ? 'credits-li' : 'credits-p';
    sec.appendChild(h('p', { class: cls }, inline(block.text.trim())));
    block = null;
  };
  const open = (title, top) => {
    flush();
    sec = h('section', { class: 'credits-section' + (top ? ' credits-top' : '') }, h('h2', { text: title }));
    sections.push(sec);
  };
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    if (/^#{1,6}\s/.test(line)) {
      open(line.replace(/^#+\s*/, ''), /^#\s/.test(line));
    } else if (!line.trim()) {
      flush();
    } else if (/^\s*[*-]\s/.test(line)) {
      flush();
      if (!sec) open('Credits');
      block = { kind: 'li', text: line.replace(/^\s*[*-]\s+/, '') };
    } else {
      if (!sec) open('Credits');
      if (block) block.text += ' ' + line.trim();
      else block = { kind: 'p', text: line.trim() };
    }
  }
  flush();
  return sections;
}

function sourceText(src) {
  if (!src) return '';
  try {
    const u = new URL(src);
    return u.hostname.replace(/^www\./, '') + decodeURIComponent(u.pathname).replace(/\/$/, '').slice(0, 60);
  } catch {
    return String(src).slice(0, 70);
  }
}

function audioSections(list) {
  const groups = new Map();
  for (const e of list) {
    if (!e || !(e.author || e.source)) continue;
    const kind = KIND_TITLES[e.kind] ? e.kind : 'sfx';
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(e);
  }
  const out = [];
  for (const kind of Object.keys(KIND_TITLES)) {
    const rows = groups.get(kind);
    if (!rows || !rows.length) continue;
    rows.sort((a, b) => String(a.title || a.id).localeCompare(String(b.title || b.id)));
    out.push(h('section', { class: 'credits-section credits-audio' },
      h('h2', { text: `${KIND_TITLES[kind]} (${rows.length})` }),
      rows.map((e) => h('div', { class: 'credits-file' },
        h('b', { text: e.title ? `${e.title}${e.artist ? ' — ' + e.artist : ''}` : String(e.id || e.file).replace(/_/g, ' ') }),
        h('span', { text: [e.author, e.licence || e.license].filter(Boolean).join(' · ') }),
        e.source ? h('i', { text: sourceText(e.source) }) : null))));
  }
  return out;
}

export default function creditsScreen(game) {
  let scroll = null;
  let docBox = null;
  let audioBox = null;
  let docLoaded = false;
  let audioLoaded = false;

  async function loadDoc() {
    if (docLoaded) return;
    docLoaded = true;
    let md = null;
    try {
      const res = await fetch(CREDITS_URL);
      const type = res.headers.get('content-type') || '';
      if (res.ok && !/html/i.test(type)) md = await res.text();
    } catch {
      md = null;
    }
    docBox.replaceChildren(...renderMarkdown(md && md.includes('##') ? md : FALLBACK_MD));
  }

  async function loadAudio() {
    if (audioLoaded) return;
    audioLoaded = true;
    const audio = game.systems.audio;
    let list = audio && audio.entries instanceof Map ? [...audio.entries.values()] : null;
    if (!list || !list.length || !list.some((e) => e && e.author)) {
      const m = await fetchJSONOptional(MANIFEST_URL, null);
      list = Array.isArray(m) ? m : (m && (m.entries || m.sounds || m.files)) || [];
    }
    const secs = audioSections(list);
    if (secs.length) audioBox.replaceChildren(...secs);
  }

  const scrollBy = (frac) => {
    if (scroll) scroll.scrollTop += frac * scroll.clientHeight;
  };
  const onKey = (e) => {
    if (e.code === 'PageDown') scrollBy(PAGE_STEP);
    else if (e.code === 'PageUp') scrollBy(-PAGE_STEP);
    else if (e.code === 'Home' && scroll) scroll.scrollTop = 0;
    else if (e.code === 'End' && scroll) scroll.scrollTop = scroll.scrollHeight;
    else return;
    e.preventDefault();
  };

  return {
    hidesHud: true,
    dim: true,
    create(root) {
      const frame = screenFrame({ title: 'Credits', prompts: [{ key: 'move', label: 'Scroll' }, { key: 'back', label: 'Back' }] });
      docBox = h('div', { class: 'credits-doc' });
      audioBox = h('div', { class: 'credits-audiobox' });
      scroll = h('div', { class: 'credits-scroll ui-scroll', tabindex: '-1' },
        docBox, audioBox, h('p', { class: 'credits-note', text: DISCLAIMER }));
      frame.body.appendChild(scroll);
      root.classList.add('scr-credits');
      root.appendChild(frame.el);
    },
    onShow() {
      scroll.scrollTop = 0;
      window.addEventListener('keydown', onKey);
      loadDoc();
      loadAudio();
    },
    onHide() {
      window.removeEventListener('keydown', onKey);
    },
    onMove(dir) {
      if (dir === 'up' || dir === 'down') scrollBy((dir === 'down' ? 1 : -1) * SCROLL_STEP);
    },
  };
}
