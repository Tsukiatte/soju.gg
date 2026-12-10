// Tiny DOM helpers shared by the UI framework, the HUD and every screen.
//   h(tag, props, ...children)   props: class, text, data:{}, on:{}, style, any attribute
//   svg(tag, attrs, ...children) same for SVG elements
//   clear(el)  fmtMoney(n)  fmtTime(seconds)  fmtInt(n)  clamp(v, a, b)

const SVG_NS = 'http://www.w3.org/2000/svg';

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'data') {
        for (const d in v) if (v[d] != null && v[d] !== false) el.dataset[d] = v[d] === true ? '' : v[d];
      } else if (k === 'on') {
        for (const ev in v) el.addEventListener(ev, v[ev]);
      } else if (k === 'style') {
        if (typeof v === 'string') el.style.cssText = v;
        else Object.assign(el.style, v);
      } else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
  append(el, kids);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const INT_FMT = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 });
export const fmtInt = (n) => INT_FMT.format(Math.round(n || 0));
export const fmtMoney = (n) => (n < 0 ? '-$' : '$') + INT_FMT.format(Math.abs(Math.round(n || 0)));

/** 83.456 -> "1:23.45" (race clock). */
export function fmtTime(s) {
  if (!(s >= 0)) return '-:--.--';
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  const whole = Math.floor(r);
  const cs = Math.floor((r - whole) * 100);
  return m + ':' + (whole < 10 ? '0' : '') + whole + '.' + (cs < 10 ? '0' : '') + cs;
}
