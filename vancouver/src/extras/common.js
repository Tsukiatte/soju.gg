// Small helpers shared by the extras modules: landmark regions, short blurbs, dates, the overlay
// layer for cards and toasts, and the GPS / teleport shortcuts to a landmark.
import { h } from '../ui/widgets/dom.js';

/** Album / achievement regions, in display order. Every landmark city string maps to one. */
export const REGIONS = [
  { id: 'vancouver', name: 'Vancouver', match: /^(vancouver|ubc)/i },
  { id: 'northshore', name: 'North Shore', match: /^(north vancouver|west vancouver)/i },
  { id: 'burnaby', name: 'Burnaby & Tri-Cities', match: /^(burnaby|new westminster|coquitlam|port coquitlam|port moody)/i },
  { id: 'richmond', name: 'Richmond & Delta', match: /^(richmond|delta)/i },
  { id: 'south', name: 'Surrey & the Valley', match: /./ },
];

/** "Delta / New Westminster (Annacis Island)" -> "Delta" */
export function cityName(city) {
  return String(city || '').split('/')[0].replace(/\(.*?\)/g, '').trim() || 'Greater Vancouver';
}
export function regionOf(lm) {
  const c = cityName(lm && lm.city);
  return REGIONS.find((r) => r.match.test(c)) || REGIONS[REGIONS.length - 1];
}

/** First sentence of a landmark blurb, at most `max` characters. */
export function shortBlurb(text, max = 110) {
  const s = String(text || '').trim();
  const m = s.match(/^.+?[.!?](\s|$)/);
  let out = (m ? m[0] : s).trim();
  if (out.length > max) out = out.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return out;
}

const DATE_FMT = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
export const fmtDate = (ms) => (Number.isFinite(ms) && ms > 0 ? DATE_FMT.format(new Date(ms)) : '');

let cssLoaded = false;
export function loadCss() {
  if (cssLoaded) return;
  cssLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./extras.css', import.meta.url).href;
  document.head.appendChild(link);
}

/** Passive overlay layer (cards, unlock toasts) inside the UI root so it scales with --u. */
export function createLayer(game) {
  const parent = game.systems.ui?.root || document.body;
  const el = h('div', { class: 'ex-layer' });
  parent.appendChild(el);
  return el;
}

/** Teleport target of a landmark: its snapped place entry when there is one, else the landmark point. */
export function landmarkTarget(game, lm) {
  const p = game.places?.byId?.get?.(lm.id);
  if (p && Number.isFinite(p.x)) return { x: p.x, z: p.z, yaw: p.yaw || 0, name: lm.name };
  return { x: lm.x, z: lm.z, yaw: 0, name: lm.name };
}

export function setGps(game, lm) {
  const gps = game.gps || game.systems.gps;
  if (!gps?.setDestination) {
    game.systems.ui?.toast('GPS is not available', { kind: 'bad' });
    return false;
  }
  const t = landmarkTarget(game, lm);
  gps.setDestination(t.x, t.z, { name: lm.name });
  game.systems.ui?.toast('GPS set: ' + lm.name, { kind: 'good' });
  return true;
}

export async function teleportTo(game, lm) {
  const map = game.systems.map;
  const ui = game.systems.ui;
  const t = landmarkTarget(game, lm);
  ui?.closeAll();
  if (game.mode !== 'roam') game.setMode('roam');
  if (map?.teleportTo) return map.teleportTo(t);
  game.teleport(t.x, t.z, t.yaw);
  return true;
}

/** Q / E tab strip shared by the 'postcards' and 'career' screens (they replace each other). */
export const SECTION_TABS = [['postcards', 'Postcards'], ['career', 'Career']];
export function sectionTabs(game, current) {
  const kb = (t) => h('span', { class: 'ui-tabs-hint ui-glyph-kb' }, h('kbd', { class: 'ui-key', text: t }));
  const pad = (t) => h('span', { class: 'ui-tabs-hint ui-glyph-pad' }, h('kbd', { class: 'ui-key ui-key-pad', text: t }));
  return h('div', { class: 'ui-tabs ex-tabs' }, kb('Q'), pad('LB'),
    SECTION_TABS.map(([id, label]) => h('div', { class: 'ui-tab' + (id === current ? ' is-active' : ''), text: label,
      on: { click: () => id !== current && game.systems.ui?.replace(id) } })),
    kb('E'), pad('RB'));
}
export function switchSection(game, current, dir) {
  const i = SECTION_TABS.findIndex(([id]) => id === current);
  const next = SECTION_TABS[(i + dir + SECTION_TABS.length) % SECTION_TABS.length][0];
  if (next !== current) game.systems.ui?.replace(next);
}
