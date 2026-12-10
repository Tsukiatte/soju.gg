// Quick spawn: a small non-pausing strip at the bottom of the screen to jump into another usable car
// without visiting the garage. Opened by the garage system: hold the 'garage' key for 0.4 s while
// driving, d-pad down while driving, or R3 at any time in free roam.
//
//   left / right   browse (recently driven cars first, then the rest by price)
//   up / down      colour (the car's factory colours)
//   Enter          spawn; Esc or G closes. While G is still held from opening, releasing it spawns the
//                  highlighted car if the selection was changed (hold - browse - release).
//   gamepad        right stick left / right browse, up / down colour, R3 spawn, B close. Nothing is
//                  blocked: the car keeps driving (the strip only uses controls that do not steer).
// While the strip is open its keys are taken in the capture phase, so the arrows browse instead of
// steering (WASD still drive; an arrow that was already held keeps steering until it is released).
// The swap itself is garage.spawn(): same place, same heading, a sensible share of the speed, fx burst.
//
//   const quick = createQuickSpawn(game, garage)
//   quick.mount(layerEl)  quick.open({held, pad}) -> bool  quick.close()  quick.isOpen
//   quick.update(dt)  quick.dispose()
import { h, clear } from '../ui/widgets/dom.js';
import { sortCars, toCss, sameColor, purchaseState, defaultColor } from './catalog.js';

const VISIBLE = 5; // cards shown (odd: the middle one is the selection)
const IDLE_CLOSE_SECONDS = 7;
const MAX_DOTS = 10;
const PAD = { r3: 11, b: 1 };
const STICK = { on: 0.6, off: 0.35, first: 0.38, next: 0.17 }; // right-stick flick thresholds and repeat times
const CLOSE_CODES = ['KeyG', 'Tab', 'Escape'];

const isTyping = (t) => !!t && !!t.tagName && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export function createQuickSpawn(game, garage) {
  const { events } = game;
  let el = null;
  let cardsEl = null;
  let countEl = null;
  let open = false;
  let held = false; // the key that opened the strip is still down
  let list = []; // CarSpec[]
  let index = 0;
  let startKey = '';
  let idle = 0;
  let token = 0;
  let padPrev = 0;
  const stick = { x: 0, y: 0, tx: 0, ty: 0 };
  const fresh = new Set(); // keys pressed while the strip is open (older held keys stay with the game)
  const colorIdx = new Map(); // carId -> index into spec.colors

  const sound = (id) => events.emit('uiSound', { id });
  const spec = () => list[index];
  const colorsOf = (s) => (Array.isArray(s.colors) && s.colors.length ? s.colors : [{ name: 'Standard', hex: defaultColor(s) }]);
  const colorOf = (s) => {
    const cs = colorsOf(s);
    return cs[Math.min(colorIdx.get(s.id) ?? 0, cs.length - 1)].hex;
  };
  const selectionKey = () => (spec() ? spec().id + '|' + toCss(colorOf(spec())) : '');

  function buildList() {
    const prof = garage.profile();
    const usable = garage.cars.filter((s) => purchaseState(s, prof, garage.freeSpawn()).canSelect);
    const byId = new Map(usable.map((s) => [s.id, s]));
    const out = [];
    for (const id of garage.recent) if (byId.has(id) && !out.includes(byId.get(id))) out.push(byId.get(id));
    for (const s of sortCars(usable, 'priceAsc')) if (!out.includes(s)) out.push(s);
    return out;
  }

  function render() {
    if (!el) return;
    clear(cardsEl);
    const n = list.length;
    const half = (VISIBLE - 1) / 2;
    const my = ++token;
    const cur = garage.currentCar().carId;
    for (let k = -half; k <= half; k++) {
      if (n < VISIBLE && (index + k < 0 || index + k >= n)) {
        cardsEl.appendChild(h('div', { class: 'gar-q-card is-empty' }));
        continue;
      }
      const s = list[(((index + k) % n) + n) % n];
      const color = colorOf(s);
      const img = h('img', { class: 'gar-q-img', alt: '', draggable: 'false' });
      const cached = garage.thumbnailNow(s.id, color);
      if (cached) img.src = cached;
      else {
        img.style.visibility = 'hidden';
        garage.thumbnail(s.id, color).then((url) => {
          if (url && my === token && img.isConnected) {
            img.src = url;
            img.style.visibility = '';
          }
        });
      }
      const cs = colorsOf(s);
      const dots = h('div', { class: 'gar-q-dots' }, cs.slice(0, MAX_DOTS).map((c) => h('i', {
        class: sameColor(c.hex, color) ? 'is-on' : '', style: { background: toCss(c.hex) },
      })));
      const card = h('div', { class: 'gar-q-card' + (k === 0 ? ' is-sel' : '') + (Math.abs(k) === half ? ' is-far' : '') },
        img,
        h('div', { class: 'gar-q-name', text: s.name }),
        dots,
        cur === s.id && h('div', { class: 'gar-q-tag', text: 'Current' }));
      const step = k;
      card.addEventListener('click', () => (step === 0 ? accept() : move(step)));
      cardsEl.appendChild(card);
    }
    countEl.textContent = `${index + 1} / ${n}`;
  }

  function move(d) {
    if (!list.length) return;
    index = (((index + d) % list.length) + list.length) % list.length;
    idle = 0;
    sound('move');
    render();
  }
  function cycleColor(d) {
    const s = spec();
    if (!s) return;
    const n = colorsOf(s).length;
    colorIdx.set(s.id, ((((colorIdx.get(s.id) ?? 0) + d) % n) + n) % n);
    idle = 0;
    sound('tick');
    render();
  }
  function accept() {
    const s = spec();
    if (!s) return;
    const color = colorOf(s);
    api.close();
    if (garage.spawn(s.id, color, { keepSpeed: true, effect: true })) {
      sound('select');
      events.emit('toast', { text: s.name, kind: 'good', ms: 1400 });
    }
  }
  function cancel() {
    sound('back');
    api.close();
  }

  /** Capture-phase keydown while the strip is open. */
  function onKeyDown(e) {
    if (!open || e.ctrlKey || e.altKey || e.metaKey || isTyping(e.target)) return;
    if (!e.repeat) fresh.add(e.code);
    else if (!fresh.has(e.code)) {
      // held since before the strip opened: the opening key is swallowed, anything else is the game's
      if (CLOSE_CODES.includes(e.code)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    let used = true;
    switch (e.code) {
      case 'ArrowLeft': move(-1); break;
      case 'ArrowRight': move(1); break;
      case 'ArrowUp': if (!e.repeat) cycleColor(-1); break;
      case 'ArrowDown': if (!e.repeat) cycleColor(1); break;
      case 'Enter': case 'NumpadEnter': if (!e.repeat) accept(); break;
      case 'Escape': case 'KeyG': case 'Tab': if (!e.repeat) cancel(); break;
      default: used = false;
    }
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  const onKeyUp = (e) => fresh.delete(e.code);

  function padBits(p) {
    const on = (i) => (p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.5) ? 1 : 0);
    return on(PAD.r3) | (on(PAD.b) << 1);
  }
  /** Flick with auto-repeat on one stick axis: returns -1 | 0 | 1 when a step fires. */
  function flick(axis, v, dt) {
    const t = axis === 'x' ? 'tx' : 'ty';
    const dir = v > STICK.on ? 1 : v < -STICK.on ? -1 : Math.abs(v) < STICK.off ? 0 : stick[axis];
    if (dir !== stick[axis]) {
      stick[axis] = dir;
      stick[t] = STICK.first;
      return dir;
    }
    if (!dir) return 0;
    stick[t] -= dt;
    if (stick[t] > 0) return 0;
    stick[t] = STICK.next;
    return dir;
  }

  const api = {
    get isOpen() {
      return open;
    },

    mount(layer) {
      cardsEl = h('div', { class: 'gar-q-cards' });
      countEl = h('span', { class: 'gar-q-count' });
      const key = (t) => h('kbd', { class: 'ui-key', text: t });
      const arrows = (...dirs) => dirs.map((d) => h('kbd', { class: 'ui-key ui-key-arrow' }, h('i', { class: 'ui-arrow ui-arrow-' + d })));
      const padKey = (t) => h('kbd', { class: 'ui-key ui-key-pad', text: t });
      const hint = (kb, pad, label) => h('span', { class: 'gar-q-hint' },
        h('span', { class: 'ui-glyph-kb' }, kb), h('span', { class: 'ui-glyph-pad' }, pad), h('b', { text: label }));
      el = h('div', { class: 'gar-quick' },
        h('div', { class: 'gar-q-head' }, h('span', { class: 'gar-q-title', text: 'Quick Spawn' }), countEl),
        cardsEl,
        h('div', { class: 'gar-q-hints' },
          hint(arrows('left', 'right'), padKey('RS'), 'Car'),
          hint(arrows('up', 'down'), [padKey('RS'), h('i', { class: 'ui-arrow ui-arrow-up' })], 'Colour'),
          hint(key('ENTER'), padKey('R3'), 'Spawn'),
          hint(key('G'), padKey('B'), 'Close')));
      el.style.display = 'none';
      layer.appendChild(el);
    },

    open(opts = {}) {
      if (open || !el) return false;
      if (game.mode !== 'roam') return false;
      list = buildList();
      if (!list.length) return false;
      const cur = garage.currentCar();
      index = Math.max(0, list.findIndex((s) => s.id === cur.carId));
      const s = spec();
      if (s && s.id === cur.carId) {
        const ci = colorsOf(s).findIndex((c) => sameColor(c.hex, cur.color));
        if (ci >= 0) colorIdx.set(s.id, ci);
      }
      open = true;
      held = !!opts.held;
      idle = 0;
      startKey = selectionKey();
      fresh.clear();
      const p = game.input && game.input.pad;
      padPrev = p ? padBits(p) : 3;
      stick.x = stick.y = 0;
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('keyup', onKeyUp, true);
      el.style.display = '';
      el.classList.add('is-open');
      sound('open');
      render();
      return true;
    },

    close() {
      if (!open) return;
      open = false;
      held = false;
      token++;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      el.classList.remove('is-open');
      el.style.display = 'none';
    },

    update(dt) {
      if (!open) return;
      idle += dt;
      if (held) {
        if (!game.input.held('garage')) {
          // released the key that opened the strip: spawn if something else was picked
          held = false;
          if (selectionKey() !== startKey) {
            accept();
            return;
          }
          idle = 0;
        }
      } else if (idle > IDLE_CLOSE_SECONDS) {
        api.close();
        return;
      }
      const p = game.input && game.input.pad;
      if (!p) return;
      const bits = padBits(p);
      const fire = bits & ~padPrev;
      padPrev = bits;
      if (fire & 1) {
        accept();
        return;
      }
      if (fire & 2) {
        cancel();
        return;
      }
      const dx = flick('x', p.axes.length > 2 ? p.axes[2] : 0, dt);
      const dy = flick('y', p.axes.length > 3 ? p.axes[3] : 0, dt);
      if (dx) move(dx);
      else if (dy) cycleColor(dy);
    },

    dispose() {
      api.close();
      el?.remove();
      el = null;
    },
  };

  return api;
}
