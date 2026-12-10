// Menu controls. Every control is a focusable element (data-nav) understood by the UI framework:
//   Enter / A / click      -> 'click' event on the element
//   Left / Right / d-pad   -> cancelable 'ui-adjust' CustomEvent {detail:{dir:-1|1}} (preventDefault = handled)
//   data-hint              -> help line of the screen while the element has focus
// Rows expose el.refresh() to re-read their value (called by screens in onShow).
//
//   menuItem({label, value?, hint?, onSelect, disabled?, big?})
//   toggleRow({label, hint?, get, set})
//   selectRow({label, hint?, options:[{value,label}] | () => [...], get, set})
//   sliderRow({label, hint?, min, max, step, get, set, format?})
//   actionRow({label, hint?, value: () => string, onSelect})
//   infoRow(label, valueNodeOrText)           not focusable
//   sectionLabel(text)
import { h, clamp } from './dom.js';

const SLIDER_SEGMENTS = 20;

export function menuItem({ label, value, hint, onSelect, disabled, big, id }) {
  const el = h('div', { class: 'ui-item' + (big ? ' ui-item-big' : ''), data: { nav: true, hint, id } },
    h('span', { class: 'ui-item-label', text: label }),
    value != null && h('span', { class: 'ui-item-value', text: value }));
  if (disabled) el.classList.add('is-disabled');
  el.setLabel = (t) => (el.firstChild.textContent = t);
  if (onSelect) {
    el.addEventListener('click', () => {
      if (!el.classList.contains('is-disabled')) onSelect(el);
    });
  }
  return el;
}

function row(cls, label, hint, ctl) {
  return h('div', { class: 'ui-row ' + cls, data: { nav: true, hint } },
    h('span', { class: 'ui-row-label', text: label }), h('span', { class: 'ui-row-ctl' }, ctl));
}
const arrow = (dir) => h('i', { class: 'ui-arrow ui-arrow-' + dir });

export function toggleRow({ label, hint, get, set }) {
  const el = row('ui-row-toggle', label, hint, [
    h('span', { class: 'ui-tog ui-tog-off', text: 'OFF' }), h('span', { class: 'ui-tog ui-tog-on', text: 'ON' }),
  ]);
  el.refresh = () => el.classList.toggle('is-on', !!get());
  const put = (v) => {
    if (!!get() !== v) set(v);
    el.refresh();
  };
  el.addEventListener('click', () => put(!get()));
  el.addEventListener('ui-adjust', (e) => {
    e.preventDefault();
    put(e.detail.dir > 0);
  });
  el.refresh();
  return el;
}

export function selectRow({ label, hint, options, get, set }) {
  const text = h('span', { class: 'ui-sel-text' });
  const left = arrow('left');
  const right = arrow('right');
  const el = row('ui-row-select', label, hint, [left, text, right]);
  const opts = () => (typeof options === 'function' ? options() : options) || [];
  const index = () => {
    const list = opts();
    const v = get();
    for (let i = 0; i < list.length; i++) if (list[i].value === v) return i;
    return -1;
  };
  el.refresh = () => {
    const list = opts();
    const i = index();
    text.textContent = i >= 0 ? list[i].label : list.length ? String(get() ?? '—') : '—';
    el.classList.toggle('is-disabled', list.length === 0);
  };
  const step = (dir) => {
    const list = opts();
    if (!list.length) return;
    const i = index();
    const n = i < 0 ? 0 : (i + dir + list.length) % list.length;
    set(list[n].value);
    el.refresh();
  };
  el.addEventListener('click', (e) => step(e.target === left ? -1 : 1));
  el.addEventListener('ui-adjust', (e) => {
    e.preventDefault();
    step(e.detail.dir);
  });
  el.refresh();
  return el;
}

export function sliderRow({ label, hint, min, max, step, get, set, format }) {
  const segs = [];
  for (let i = 0; i < SLIDER_SEGMENTS; i++) segs.push(h('i'));
  const bar = h('span', { class: 'ui-slider' }, segs);
  const text = h('span', { class: 'ui-slider-val' });
  const el = row('ui-row-slider', label, hint, [bar, text]);
  const fmt = format || ((v) => Math.round(v * 100) + '%');
  const snap = (v) => clamp(Math.round((v - min) / step) * step + min, min, max);
  el.refresh = () => {
    const v = clamp(Number(get()) || 0, min, max);
    const lit = Math.round(((v - min) / (max - min)) * SLIDER_SEGMENTS);
    for (let i = 0; i < SLIDER_SEGMENTS; i++) segs[i].className = i < lit ? 'on' : '';
    text.textContent = fmt(v);
  };
  const put = (v) => {
    v = Number(snap(v).toFixed(4));
    if (v !== get()) set(v);
    el.refresh();
  };
  const fromPointer = (e) => {
    const r = bar.getBoundingClientRect();
    put(min + clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * (max - min));
  };
  bar.addEventListener('pointerdown', (e) => {
    bar.setPointerCapture(e.pointerId);
    fromPointer(e);
  });
  bar.addEventListener('pointermove', (e) => {
    if (bar.hasPointerCapture(e.pointerId)) fromPointer(e);
  });
  el.addEventListener('ui-adjust', (e) => {
    e.preventDefault();
    put((Number(get()) || 0) + e.detail.dir * step);
  });
  el.dataset.sound = 'none'; // Enter does nothing on a slider
  el.refresh();
  return el;
}

export function actionRow({ label, hint, value, onSelect }) {
  const text = h('span', { class: 'ui-sel-text' });
  const el = row('ui-row-action', label, hint, [text, arrow('right')]);
  el.refresh = () => (text.textContent = value ? value() : '');
  el.addEventListener('click', () => onSelect(el));
  el.refresh();
  return el;
}

export function infoRow(label, value) {
  return h('div', { class: 'ui-row ui-row-info' },
    h('span', { class: 'ui-row-label', text: label }), h('span', { class: 'ui-row-ctl' }, value));
}

export const sectionLabel = (text) => h('div', { class: 'ui-section', text });
