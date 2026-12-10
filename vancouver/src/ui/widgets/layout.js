// Screen chrome shared by every menu screen so they all look like one game.
//   screenFrame({title, kicker?, prompts?, wide?}) -> {el, body, header, footer, setTitle(t)}
//       header bar with the skewed title, a body area, the help line and the button prompts
//   promptBar([{key:'accept'|'back'|'move'|'adjust'|'tab'|'x'|'y', label}]) -> element
//       keyboard and gamepad glyphs are both rendered; #ui.ui-pad switches which one shows
//   tabBar([{id, label, build(container)}], onChange?) -> {el, body, select(id), cycle(dir), current}
//   logo(size) -> RAINCITY word mark ('big' | 'small')
import { h, clear } from './dom.js';

const arrows = (...dirs) => dirs.map((d) => h('kbd', { class: 'ui-key ui-key-arrow' }, h('i', { class: 'ui-arrow ui-arrow-' + d })));
const key = (t) => h('kbd', { class: 'ui-key', text: t });
const pad = (t) => h('kbd', { class: 'ui-padbtn ui-padbtn-' + t.toLowerCase(), text: t });
const padWide = (t) => h('kbd', { class: 'ui-key ui-key-pad', text: t });

const GLYPHS = {
  accept: () => [[key('ENTER')], [pad('A')]],
  back: () => [[key('ESC')], [pad('B')]],
  move: () => [arrows('up', 'down'), [padWide('D-PAD')]],
  adjust: () => [arrows('left', 'right'), [padWide('D-PAD')]],
  tab: () => [[key('Q'), key('E')], [padWide('LB'), padWide('RB')]],
  x: () => [[key('X')], [pad('X')]],
  y: () => [[key('Y')], [pad('Y')]],
  start: () => [[key('ESC')], [padWide('START')]],
};

export function promptBar(items) {
  const el = h('div', { class: 'ui-prompts' });
  for (const it of items) {
    const g = (GLYPHS[it.key] || (() => [[key(String(it.key).toUpperCase())], [padWide(String(it.pad || it.key).toUpperCase())]]))();
    el.appendChild(h('span', { class: 'ui-prompt' },
      h('span', { class: 'ui-glyph-kb' }, g[0]), h('span', { class: 'ui-glyph-pad' }, g[1]),
      h('span', { class: 'ui-prompt-label', text: it.label })));
  }
  return el;
}

export function logo(size = 'big') {
  return h('div', { class: 'rc-logo rc-logo-' + size },
    h('div', { class: 'rc-logo-word' }, h('span', { class: 'rc-rain', text: 'RAIN' }), h('span', { class: 'rc-city', text: 'CITY' })),
    h('div', { class: 'rc-logo-sub' }, h('span', { text: 'Greater Vancouver Driving Sim' })));
}

export function screenFrame({ title, kicker, prompts, wide }) {
  const titleEl = h('h1', { class: 'ui-title', text: title });
  const header = h('div', { class: 'ui-header' },
    h('div', { class: 'ui-header-text' }, kicker && h('div', { class: 'ui-kicker', text: kicker }), titleEl),
    h('div', { class: 'ui-header-stripes' }, h('i'), h('i'), h('i')));
  const body = h('div', { class: 'ui-body' });
  const footer = h('div', { class: 'ui-footer' },
    h('div', { class: 'ui-hintline', data: { hintline: true } }),
    promptBar(prompts || [{ key: 'move', label: 'Select' }, { key: 'accept', label: 'OK' }, { key: 'back', label: 'Back' }]));
  const el = h('div', { class: 'ui-frame' + (wide ? ' ui-frame-wide' : '') }, header, body, footer);
  return { el, body, header, footer, setTitle: (t) => (titleEl.textContent = t) };
}

export function tabBar(tabs, onChange) {
  const body = h('div', { class: 'ui-tabbody' });
  const btns = tabs.map((t) => h('div', { class: 'ui-tab', text: t.label, on: { click: () => api.select(t.id) } }));
  const el = h('div', { class: 'ui-tabs' },
    h('span', { class: 'ui-tabs-hint ui-glyph-kb' }, key('Q')), h('span', { class: 'ui-tabs-hint ui-glyph-pad' }, padWide('LB')),
    btns,
    h('span', { class: 'ui-tabs-hint ui-glyph-kb' }, key('E')), h('span', { class: 'ui-tabs-hint ui-glyph-pad' }, padWide('RB')));
  const api = {
    el,
    body,
    current: null,
    select(id) {
      const i = Math.max(0, tabs.findIndex((t) => t.id === id));
      api.current = tabs[i].id;
      btns.forEach((b, k) => b.classList.toggle('is-active', k === i));
      clear(body);
      body.classList.remove('ui-tab-in');
      void body.offsetWidth; // restart the slide-in animation
      body.classList.add('ui-tab-in');
      tabs[i].build(body);
      if (onChange) onChange(api.current);
    },
    cycle(dir) {
      const i = tabs.findIndex((t) => t.id === api.current);
      api.select(tabs[(i + dir + tabs.length) % tabs.length].id);
    },
  };
  return api;
}
