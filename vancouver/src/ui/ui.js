// UI system ('ui'): screen stack, focus navigation (keyboard / gamepad / mouse), modals, toasts,
// the HUD host and the loading-screen hand-over. Everything is DOM/CSS over the canvas.
// Public API (ARCHITECTURE 6.3, details in docs/contracts/ui.md):
//
//   ui.registerScreen(name, {create(root, game, ui), onShow(params, info)?, onHide()?, update(dt)?,
//                            onBack()?, onTab(dir)?, onKey(code)?, onMove(dir)?, onPad(button)?,
//                            pausesGame?, hidesHud?, blocksInput? (default true), dim?, closable?, hotkey?})
//   ui.open(name, params) -> bool   ui.close(name?) -> bool   ui.replace(name, params)   ui.closeAll()
//   ui.current -> name | null       ui.isOpen(name)           ui.has(name)
//   ui.toast(text, {kind:'info'|'good'|'bad'|'money', ms})
//   ui.confirm(text, {title, yes, no, defaultYes}) -> Promise<bool>
//   ui.prompt(text, def, {title, maxLength}) -> Promise<string|null>
//   ui.sound(id)   ui.setFocus(el)   ui.refocus()   ui.scale   ui.usingPad   ui.hud   ui.root
//   ui.addMenuEntry(screen, {label, hint, onSelect, before?: [labels], big?})   extension point for other systems
//                  (inserted into the screen's .ui-menu on show, before the first matching label; one per label)
//
// Focus model: elements with [data-nav] inside the top screen (or the modal) are focusable; the focused
// one carries .is-focus. Enter/A fires 'click' on it, Left/Right fire a cancelable 'ui-adjust' event,
// otherwise the arrows move spatially. Events emitted: 'uiSound' {id}, 'uiScreen' {current, prev}.
import { h } from './widgets/dom.js';
import { menuItem } from './widgets/controls.js';
import { hideLoading, loadingVisible } from './widgets/loading.js';
import { KEY_BINDINGS } from '../core/input.js';
import { createHud } from './hud.js';
import { registerScreens } from './screens/index.js';

const DESIGN_H = 720;
const DESIGN_MIN_W = 960; // 4:3 at the design height; narrower windows scale by width
const CLOSE_MS = 100;
const TOGGLE_GUARD_MS = 120; // a screen cannot be closed/reopened faster than this (double-bound hotkeys)
const TOAST_MS = 2800;
const TOAST_MAX = 4;
const LOADING_GRACE_S = 8; // longest wait for the world around the spawn after 'booted'
const PAD_REPEAT_FIRST_S = 0.36;
const PAD_REPEAT_NEXT_S = 0.11;
const STICK_THRESHOLD = 0.6;
const CROSS_AXIS_WEIGHT = 3; // spatial navigation: sideways distance counts this much more

const SCREEN_LABELS = {
  garage: 'The garage', map: 'The map', lobby: 'Multiplayer', raceSelect: 'Grand Prix', raceResults: 'Race results',
  photo: 'Photo mode', export: 'Asset export', postcards: 'Postcards',
};
// input action (src/core/input.js) -> screen it toggles while driving
const HOTKEYS = [['pause', 'pause'], ['map', 'map'], ['garage', 'garage'], ['photo', 'photo'], ['help', 'help']];
const P_UP = 1, P_DOWN = 2, P_LEFT = 4, P_RIGHT = 8, P_A = 16, P_B = 32, P_LB = 64, P_RB = 128, P_START = 256, P_X = 512, P_Y = 1024;
const P_DIRS = P_UP | P_DOWN | P_LEFT | P_RIGHT;

const isTyping = (t) => !!t && !!t.tagName && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
const hasCode = (action, code) => !!KEY_BINDINGS[action] && KEY_BINDINGS[action].includes(code);

export function create(game) {
  const { events, input } = game;
  const root = document.getElementById('ui') || document.body.appendChild(h('div', { id: 'ui' }));
  const enabled = game.params.get('ui') !== '0';
  const fastBoot = game.params.get('menu') === '0' || game.params.has('only') || !!navigator.webdriver;

  const layerHud = h('div', { class: 'ui-layer ui-layer-hud' });
  const dim = h('div', { class: 'ui-dim' });
  const layerScreens = h('div', { class: 'ui-layer ui-layer-screens' });
  const layerModal = h('div', { class: 'ui-layer ui-layer-modal' });
  const layerToast = h('div', { class: 'ui-toasts' });

  const defs = new Map(); // name -> {name, def, el, created, lastFocus, openedAt, closedAt}
  const stack = []; // [{entry, params, focus}]
  const offs = [];
  let modal = null; // {el, resolve, cancelValue, prevFocus}
  let focusEl = null;
  let hud = null;
  let booted = false;
  let bootT = 0;
  let loadingPending = true;
  let synthetic = false;
  let mouseX = -1;
  let mouseY = -1;
  let padPrev = 0;
  let padHeld = 0;
  let padT = 0;

  const top = () => stack[stack.length - 1] || null;
  const current = () => (stack.length ? stack[stack.length - 1].entry.name : null);
  const scopeEl = () => (modal ? modal.el : top() ? top().entry.el : null);
  const scopeBlocks = () => !!modal || (!!top() && top().entry.def.blocksInput !== false);
  const sound = (id) => events.emit('uiSound', { id });
  const usable = (el) => !!el && el.isConnected && !el.classList.contains('is-disabled') && el.getClientRects().length > 0;

  function callDef(method, a, b) {
    const t = top();
    const fn = t && t.entry.def[method];
    if (!fn) return undefined;
    try {
      return fn.call(t.entry.def, a, b);
    } catch (err) {
      console.error(`[ui] screen "${t.entry.name}" ${method}() threw`, err);
      return undefined;
    }
  }
  function safe(entry, method, a, b) {
    const fn = entry.def[method];
    if (!fn) return;
    try {
      fn.call(entry.def, a, b);
    } catch (err) {
      console.error(`[ui] screen "${entry.name}" ${method}() threw`, err);
    }
  }

  // ---- focus ---------------------------------------------------------------------------------
  function navList(scope) {
    const out = [];
    const all = scope.querySelectorAll('[data-nav]');
    for (let i = 0; i < all.length; i++) if (usable(all[i])) out.push(all[i]);
    return out;
  }
  function defaultFocus(scope, remembered) {
    if (!scope) return null;
    if (usable(remembered) && scope.contains(remembered)) return remembered;
    const pref = scope.querySelector('[data-nav][data-nav-default]');
    if (usable(pref)) return pref;
    return navList(scope)[0] || null;
  }
  function ensureVisible(el) {
    const sc = el.closest('.ui-scroll');
    if (!sc) return;
    const r = el.getBoundingClientRect();
    const c = sc.getBoundingClientRect();
    if (r.top < c.top) sc.scrollTop -= c.top - r.top + 6;
    else if (r.bottom > c.bottom) sc.scrollTop += r.bottom - c.bottom + 6;
  }
  function setFocus(el, silent) {
    if (el === focusEl) return;
    if (focusEl) focusEl.classList.remove('is-focus');
    focusEl = el || null;
    if (focusEl) {
      focusEl.classList.add('is-focus');
      ensureVisible(focusEl);
      if (!silent) sound('move');
    }
    const scope = scopeEl();
    const line = scope && scope.querySelector('[data-hintline]');
    if (line) line.textContent = (focusEl && focusEl.dataset.hint) || '';
  }
  function refocus() {
    const scope = scopeEl();
    if (!scope) return setFocus(null, true);
    if (!usable(focusEl) || !scope.contains(focusEl)) setFocus(defaultFocus(scope, null), true);
  }

  /** Best focus target from `from` in a direction; wraps around vertically. */
  function spatial(list, from, dir) {
    const f = from.getBoundingClientRect();
    const vertical = dir === 'up' || dir === 'down';
    const sign = dir === 'down' || dir === 'right' ? 1 : -1;
    const fc = vertical ? (f.top + f.bottom) / 2 : (f.left + f.right) / 2;
    let best = null;
    let bestScore = Infinity;
    let wrap = null;
    let wrapScore = Infinity;
    for (const el of list) {
      if (el === from) continue;
      const r = el.getBoundingClientRect();
      const c = vertical ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2;
      const gap = vertical
        ? Math.max(0, r.left - f.right, f.left - r.right)
        : Math.max(0, r.top - f.bottom, f.top - r.bottom);
      const along = (c - fc) * sign;
      if (along > 1) {
        const score = along + gap * CROSS_AXIS_WEIGHT;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      } else if (vertical && along < -1) {
        const score = along + gap * CROSS_AXIS_WEIGHT; // farthest element on the other side, same column first
        if (score < wrapScore) {
          wrapScore = score;
          wrap = el;
        }
      }
    }
    return best || (vertical && wrap && wrap !== from ? wrap : null);
  }

  function move(dir) {
    const scope = scopeEl();
    if (!scope) return;
    if (focusEl && (dir === 'left' || dir === 'right')) {
      const ev = new CustomEvent('ui-adjust', { cancelable: true, detail: { dir: dir === 'left' ? -1 : 1 } });
      if (!focusEl.dispatchEvent(ev)) {
        if (!ev.detail.silent) sound('tick');
        return;
      }
    }
    const list = navList(scope);
    if (!list.length) {
      callDef('onMove', dir);
      return;
    }
    if (!focusEl || !list.includes(focusEl)) {
      setFocus(defaultFocus(scope, null));
      return;
    }
    const next = spatial(list, focusEl, dir);
    if (next) setFocus(next);
  }

  function activate() {
    if (!usable(focusEl)) {
      if (callDef('onAccept') === undefined && focusEl) sound('error');
      return;
    }
    if (focusEl.dataset.sound !== 'none') sound(focusEl.dataset.sound || 'select');
    synthetic = true;
    try {
      focusEl.click();
    } finally {
      synthetic = false;
    }
  }

  function back() {
    if (modal) {
      sound('back');
      closeModal(modal.cancelValue);
      return;
    }
    const t = top();
    if (!t) return;
    if (callDef('onBack') === true) return;
    if (t.entry.def.closable === false) return;
    sound('back');
    close(undefined, true);
  }

  function cycleTab(dir, fallbackMove) {
    const t = top();
    if (modal || !t) return;
    if (t.entry.def.onTab) {
      callDef('onTab', dir);
      sound('move');
      refocus();
    } else if (fallbackMove) move(dir > 0 ? 'down' : 'up');
  }

  // ---- screens -------------------------------------------------------------------------------
  function registerScreen(name, def) {
    if (!name || !def || typeof def.create !== 'function') {
      console.error(`[ui] registerScreen("${name}"): a definition with create(root, game, ui) is required`);
      return false;
    }
    const old = defs.get(name);
    if (old) {
      console.warn(`[ui] screen "${name}" registered twice; the new definition replaces the old one`);
      const i = stack.findIndex((s) => s.entry === old);
      if (i >= 0) close(name, true);
      if (old.el) old.el.remove();
    }
    defs.set(name, { name, def, el: null, created: false, lastFocus: null, openedAt: -1e9, closedAt: -1e9 });
    return true;
  }

  function ensureCreated(entry) {
    if (entry.created) return true;
    const el = h('div', { class: 'ui-screen', data: { screen: entry.name } });
    try {
      const r = entry.def.create(el, game, api);
      if (r && typeof r.catch === 'function') r.catch((err) => console.error(`[ui] screen "${entry.name}" create() rejected`, err));
    } catch (err) {
      console.error(`[ui] screen "${entry.name}" create() threw`, err);
      return false;
    }
    if (entry.def.blocksInput === false) el.classList.add('is-passive');
    entry.el = el;
    entry.created = true;
    layerScreens.appendChild(el);
    return true;
  }

  function reveal(item, resumed) {
    const { entry } = item;
    const el = entry.el;
    el.classList.remove('is-closing', 'anim-in');
    el.classList.add('is-open');
    void el.offsetWidth;
    el.classList.add('anim-in');
    safe(entry, 'onShow', item.params, { resumed });
    applyMenuEntries(entry);
    // back from a sub-screen: the entry that led there. Fresh open: the last focus, unless the screen opts out
    const remembered = resumed ? item.focus : entry.def.rememberFocus === false ? null : entry.lastFocus;
    setFocus(defaultFocus(el, remembered), true);
  }
  // ---- menu extension point: other systems add entries to a screen's .ui-menu (main, pause, ...)
  // ui.addMenuEntry(screen, {label, hint, onSelect, before: ['Options', ...], big?}); idempotent per label.
  const menuExt = new Map(); // screen name -> [{label, hint, onSelect, before, big, el}]
  function addMenuEntry(screen, entry) {
    if (!entry || !entry.label || typeof entry.onSelect !== 'function') return false;
    const list = menuExt.get(screen) || [];
    if (list.some((e) => e.label === entry.label)) return false;
    list.push({ ...entry, el: null });
    menuExt.set(screen, list);
    const e = defs.get(screen);
    if (e && e.created) applyMenuEntries(e);
    return true;
  }
  function applyMenuEntries(entry) {
    const list = menuExt.get(entry.name);
    const menu = list && entry.el && entry.el.querySelector('.ui-menu');
    if (!menu) return;
    const items = [...menu.querySelectorAll('.ui-item-label')].map((l) => [l.textContent.trim().toLowerCase(), l.closest('.ui-item')]);
    const byLabel = (t) => items.find(([text]) => text === String(t).toLowerCase())?.[1];
    for (const x of list) {
      if (x.el || byLabel(x.label)) continue; // inserted already, or the screen lists it itself
      x.el = menuItem({ label: x.label, hint: x.hint || '', big: x.big ?? !!menu.querySelector('.ui-item-big'), onSelect: x.onSelect });
      x.el.classList.add('ui-item-ext');
      menu.insertBefore(x.el, (x.before || []).map(byLabel).find(Boolean) || null);
    }
  }

  function cover(item) {
    item.focus = focusEl;
    setFocus(null, true);
    item.entry.el.classList.remove('is-open', 'anim-in');
    safe(item.entry, 'onHide');
  }
  function conceal(item) {
    const { entry } = item;
    entry.lastFocus = focusEl;
    entry.closedAt = performance.now();
    setFocus(null, true);
    safe(entry, 'onHide');
    const el = entry.el;
    el.classList.remove('anim-in');
    el.classList.add('is-closing');
    setTimeout(() => {
      el.classList.remove('is-closing');
      if (!top() || top().entry !== entry) el.classList.remove('is-open');
    }, CLOSE_MS);
  }

  /** Recompute everything that depends on the stack: input block, pause, HUD, dim layer. */
  function sync(prev) {
    let blocks = !!modal;
    let pauses = false;
    let hides = false;
    for (const s of stack) {
      const d = s.entry.def;
      if (d.blocksInput !== false) blocks = true;
      if (d.pausesGame) pauses = true;
      if (d.hidesHud) hides = true;
    }
    if (blocks) input.block('ui');
    else input.unblock('ui');
    game.setPaused(pauses, 'ui');
    if (hud) hud.setHidden('screen', hides);
    const t = top();
    dim.classList.toggle('is-on', !!t && (t.entry.def.dim ?? !!t.entry.def.pausesGame));
    root.classList.toggle('ui-has-screen', stack.length > 0);
    const cur = current();
    if (prev !== undefined && cur !== prev) events.emit('uiScreen', { current: cur, prev });
  }

  function open(name, params) {
    if (!enabled) return false;
    const entry = defs.get(name);
    if (!entry) {
      toast(`${SCREEN_LABELS[name] || name} is not available yet`, { kind: 'info' });
      sound('error');
      return false;
    }
    // the street-marker hint must not sit on top of the Race Select buttons
    if (name === 'raceSelect') for (const t of [...layerToast.children]) dropToast(t);
    const t = top();
    if (t && t.entry === entry) {
      if (params !== undefined) {
        t.params = params;
        safe(entry, 'onShow', params, { resumed: false });
      }
      return true;
    }
    const now = performance.now();
    if (now - entry.closedAt < TOGGLE_GUARD_MS) return false;
    if (!ensureCreated(entry)) {
      toast(`${SCREEN_LABELS[name] || name} could not be opened`, { kind: 'bad' });
      return false;
    }
    const prev = current();
    const dup = stack.findIndex((s) => s.entry === entry);
    if (dup >= 0) stack.splice(dup, 1);
    if (t) cover(t);
    const item = { entry, params, focus: null };
    stack.push(item);
    entry.openedAt = now;
    reveal(item, false);
    sound('open');
    sync(prev);
    return true;
  }

  function close(name, force) {
    if (!stack.length) return false;
    let idx = stack.length - 1;
    if (name) {
      idx = stack.findIndex((s) => s.entry.name === name);
      if (idx < 0) return false;
    }
    const item = stack[idx];
    if (!force && performance.now() - item.entry.openedAt < TOGGLE_GUARD_MS) return false;
    const prev = current();
    const wasTop = idx === stack.length - 1;
    stack.splice(idx, 1);
    if (wasTop) {
      conceal(item);
      if (top()) reveal(top(), true);
      if (!force) sound('close');
    }
    sync(prev);
    return true;
  }

  function closeAll() {
    if (!stack.length) return;
    const prev = current();
    conceal(stack.pop());
    stack.length = 0;
    sync(prev);
  }

  function replace(name, params) {
    if (!defs.has(name)) return open(name, params);
    const prev = current();
    if (stack.length) conceal(stack.pop());
    const ok = open(name, params);
    if (!ok) sync(prev);
    return ok;
  }

  // ---- modals and toasts -----------------------------------------------------------------------
  function openModal(box, resolve, cancelValue, focus) {
    if (modal) closeModal(modal.cancelValue);
    const el = h('div', { class: 'ui-modal anim-in' }, box);
    modal = { el, resolve, cancelValue, prevFocus: focusEl };
    layerModal.appendChild(el);
    setFocus(focus || defaultFocus(el, null), true);
    sound('open');
    sync();
  }
  function closeModal(value) {
    const m = modal;
    if (!m) return;
    modal = null;
    m.el.remove();
    setFocus(null, true);
    const scope = scopeEl();
    setFocus(defaultFocus(scope, m.prevFocus), true);
    sync();
    m.resolve(value);
  }
  function confirm(text, opts = {}) {
    if (!enabled) return Promise.resolve(false);
    return new Promise((resolve) => {
      const no = menuItem({ label: opts.no || 'No', onSelect: () => closeModal(false) });
      const yes = menuItem({ label: opts.yes || 'Yes', onSelect: () => closeModal(true) });
      const box = h('div', { class: 'ui-modal-box' },
        h('div', { class: 'ui-modal-title', text: opts.title || 'Are you sure?' }),
        h('div', { class: 'ui-modal-text', text }),
        h('div', { class: 'ui-modal-actions' }, no, yes));
      openModal(box, resolve, false, opts.defaultYes ? yes : no);
    });
  }
  function prompt(text, def = '', opts = {}) {
    if (!enabled) return Promise.resolve(null);
    return new Promise((resolve) => {
      const field = h('input', {
        class: 'ui-input', type: 'text', maxlength: opts.maxLength || 24, spellcheck: 'false', autocomplete: 'off',
      });
      field.value = def == null ? '' : String(def);
      field.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault();
          sound('select');
          closeModal(field.value);
        } else if (e.code === 'Escape') {
          e.preventDefault();
          sound('back');
          closeModal(null);
        }
      });
      const cancel = menuItem({ label: 'Cancel', onSelect: () => closeModal(null) });
      const ok = menuItem({ label: opts.ok || 'OK', onSelect: () => closeModal(field.value) });
      const box = h('div', { class: 'ui-modal-box' },
        h('div', { class: 'ui-modal-title', text: opts.title || 'Enter text' }),
        h('div', { class: 'ui-modal-text', text }),
        field,
        h('div', { class: 'ui-modal-actions' }, cancel, ok));
      openModal(box, resolve, null, ok);
      field.focus();
      field.select();
    });
  }

  function toast(text, opts = {}) {
    if (!enabled || text == null || text === '') return;
    const kind = ['info', 'good', 'bad', 'money'].includes(opts.kind) ? opts.kind : 'info';
    const ms = opts.ms > 0 ? opts.ms : TOAST_MS;
    // the same message while it is still on screen: keep the one toast and restart its timer
    for (const old of layerToast.children) {
      if (old._text === String(text) && !old.classList.contains('is-out')) {
        clearTimeout(old._timer);
        old._timer = setTimeout(() => dropToast(old), ms);
        return;
      }
    }
    const el = h('div', { class: 'ui-toast ui-toast-' + kind }, h('i'), h('span', { text: String(text) }));
    el._text = String(text);
    layerToast.appendChild(el);
    while (layerToast.children.length > TOAST_MAX) layerToast.firstChild.remove();
    el._timer = setTimeout(() => dropToast(el), ms);
  }

  function dropToast(el) {
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 180);
  }

  // ---- input -----------------------------------------------------------------------------------
  function setPad(on) {
    if (api.usingPad === on) return;
    api.usingPad = on;
    root.classList.toggle('ui-pad', on);
  }

  function scopeKey(code, repeat, shift) {
    if (!scopeBlocks()) {
      // passive screen: gameplay keys stay with the game, only "back" and the screen's own keys are ours
      if (repeat) return false;
      if (code === 'Escape') {
        back();
        return true;
      }
      return callDef('onKey', code) === true || closeByHotkey(code);
    }
    switch (code) {
      case 'ArrowUp': case 'KeyW': move('up'); return true;
      case 'ArrowDown': case 'KeyS': move('down'); return true;
      case 'ArrowLeft': case 'KeyA': move('left'); return true;
      case 'ArrowRight': case 'KeyD': move('right'); return true;
      case 'Enter': case 'NumpadEnter': case 'Space': if (!repeat) activate(); return true;
      case 'Escape': case 'Backspace': if (!repeat) back(); return true;
      case 'Tab': if (!repeat) cycleTab(shift ? -1 : 1, true); return true;
      case 'KeyQ': case 'PageUp': if (!repeat) cycleTab(-1, false); return true;
      case 'KeyE': case 'PageDown': if (!repeat) cycleTab(1, false); return true;
      default:
    }
    if (repeat) return false;
    return callDef('onKey', code) === true || closeByHotkey(code);
  }
  /** The key that opens a screen also closes it (M on the map, G in the garage...). */
  function closeByHotkey(code) {
    const t = top();
    if (modal || !t) return false;
    const action = t.entry.def.hotkey || (HOTKEYS.find((k) => k[1] === t.entry.name) || [])[0];
    if (!action || action === 'pause' || !hasCode(action, code)) return false;
    back();
    return true;
  }

  function globalKey(code) {
    if (hasCode('toggleHud', code)) {
      if (hud) hud.toggleUser();
      return true;
    }
    const mode = game.mode;
    if (mode === 'menu') {
      open(defs.has('title') ? 'title' : 'main');
      return true;
    }
    if (mode !== 'roam' && mode !== 'race') {
      // garage / photo mode with no screen left open: Esc always leads back to the road
      if (code !== 'Escape') return false;
      game.setMode('roam');
      return true;
    }
    for (const [action, screen] of HOTKEYS) {
      if (hasCode(action, code)) {
        open(screen);
        return true;
      }
    }
    return false;
  }

  function onKeyDown(e) {
    if (!enabled || loadingVisible()) return;
    setPad(false);
    if (e.ctrlKey || e.altKey || e.metaKey || isTyping(e.target)) return;
    if (scopeEl()) {
      if (scopeKey(e.code, e.repeat, e.shiftKey)) e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if ((hud && hud.onKey(e.code)) || globalKey(e.code)) e.preventDefault();
  }

  function navTarget(e) {
    const scope = scopeEl();
    const el = e.target && e.target.closest ? e.target.closest('[data-nav]') : null;
    return el && scope && scope.contains(el) && usable(el) ? el : null;
  }
  function onMouseMove(e) {
    if (e.clientX === mouseX && e.clientY === mouseY) return; // layout moved under a resting pointer
    mouseX = e.clientX;
    mouseY = e.clientY;
    setPad(false);
    const el = navTarget(e);
    if (el) setFocus(el);
  }
  function onClick(e) {
    if (synthetic) return;
    const el = navTarget(e);
    if (!el) return;
    setFocus(el, true);
    if (el.dataset.sound !== 'none') sound(el.dataset.sound || 'select');
  }

  function padBits(p, withStick) {
    const b = p.buttons;
    const on = (i) => (b[i] && (b[i].pressed || b[i].value > 0.5) ? 1 : 0);
    let bits = 0;
    if (on(12)) bits |= P_UP;
    if (on(13)) bits |= P_DOWN;
    if (on(14)) bits |= P_LEFT;
    if (on(15)) bits |= P_RIGHT;
    if (on(0)) bits |= P_A;
    if (on(1)) bits |= P_B;
    if (on(2)) bits |= P_X;
    if (on(3)) bits |= P_Y;
    if (on(4)) bits |= P_LB;
    if (on(5)) bits |= P_RB;
    if (on(9)) bits |= P_START;
    if (withStick && p.axes.length > 1) {
      if (p.axes[1] < -STICK_THRESHOLD) bits |= P_UP;
      if (p.axes[1] > STICK_THRESHOLD) bits |= P_DOWN;
      if (p.axes[0] < -STICK_THRESHOLD) bits |= P_LEFT;
      if (p.axes[0] > STICK_THRESHOLD) bits |= P_RIGHT;
    }
    return bits;
  }

  function pollPad(dt) {
    const p = input.pad;
    const scoped = !!scopeEl();
    const bits = p ? padBits(p, scoped) : 0;
    let fire = bits & ~padPrev;
    padPrev = bits;
    const dirs = bits & P_DIRS;
    if (dirs && dirs === padHeld) {
      padT -= dt;
      if (padT <= 0) {
        padT = PAD_REPEAT_NEXT_S;
        fire |= dirs;
      }
    } else {
      padHeld = dirs;
      padT = PAD_REPEAT_FIRST_S;
    }
    if (!fire || loadingVisible()) return;
    setPad(true);
    if (!scoped) {
      const mode = game.mode;
      if (mode === 'menu') open(defs.has('title') ? 'title' : 'main');
      else if (mode === 'roam' || mode === 'race') {
        if (fire & P_START) open('pause');
        else if (fire & P_UP) open('map');
        else if (fire & P_DOWN) open('garage');
      }
      return;
    }
    if (!scopeBlocks()) {
      if (fire & P_B) back();
      return;
    }
    if (fire & P_UP) move('up');
    else if (fire & P_DOWN) move('down');
    else if (fire & P_LEFT) move('left');
    else if (fire & P_RIGHT) move('right');
    if (fire & P_A) activate();
    else if (fire & P_B) back();
    else if (fire & P_LB) cycleTab(-1, false);
    else if (fire & P_RB) cycleTab(1, false);
    else if (fire & P_START) {
      if (current() === 'pause') back();
      else callDef('onPad', 'start');
    } else if (fire & P_X) callDef('onPad', 'x');
    else if (fire & P_Y) callDef('onPad', 'y');
  }

  function onResize() {
    api.scale = Math.min(window.innerHeight / DESIGN_H, window.innerWidth / DESIGN_MIN_W);
    root.style.setProperty('--u', api.scale.toFixed(4) + 'px');
  }

  function onMode({ mode, prev }) {
    root.dataset.mode = mode;
    if (hud) hud.setMode(mode);
    if (mode === 'menu') {
      if (current() !== 'main' && current() !== 'title') {
        closeAll();
        open('main');
      }
    } else if (mode === 'roam' || mode === 'race') {
      close('title', true); // the menu screens only exist in menu mode
      close('main', true);
    }
  }

  // ---- system ----------------------------------------------------------------------------------
  const api = {
    root,
    scale: 1,
    usingPad: false,
    hud: null,
    registerScreen,
    addMenuEntry,
    open,
    close: (name) => close(name, false),
    replace,
    closeAll,
    isOpen: (name) => stack.some((s) => s.entry.name === name),
    has: (name) => defs.has(name),
    toast,
    confirm,
    prompt,
    sound,
    setFocus: (el) => setFocus(el, true),
    refocus,

    async init() {
      root.classList.add('ui-root');
      root.dataset.mode = game.mode;
      if (!enabled) {
        root.style.display = 'none';
        hideLoading({ fade: false });
        return;
      }
      root.append(layerHud, dim, layerScreens, layerModal, layerToast);
      onResize();
      hud = api.hud = createHud(game, api, layerHud);
      hud.setMode(game.mode);
      await registerScreens(api, game);

      window.addEventListener('keydown', onKeyDown);
      root.addEventListener('mousemove', onMouseMove);
      root.addEventListener('click', onClick, true);
      window.addEventListener('resize', onResize);
      offs.push(
        events.on('modeChanged', onMode),
        events.on('toast', (p) => p && toast(p.text, p)),
        events.on('booted', () => (booted = true)),
      );
      if (game.mode === 'menu') open(defs.has('title') ? 'title' : 'main');
      sync();
    },

    update(dt) {
      if (!enabled) return;
      if (loadingPending && booted) {
        bootT += dt;
        if (fastBoot || window.__worldReady || bootT > LOADING_GRACE_S) {
          loadingPending = false;
          hideLoading({ fade: !fastBoot });
        }
      }
      pollPad(dt);
      const t = top();
      if (t && t.entry.def.update) safe(t.entry, 'update', dt);
      if (hud) hud.update(dt);
    },

    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('mousemove', onMouseMove);
      root.removeEventListener('click', onClick, true);
      window.removeEventListener('resize', onResize);
      for (const off of offs) off();
      if (hud) hud.dispose();
      input.unblock('ui');
      game.setPaused(false, 'ui');
      root.replaceChildren();
    },

    stats() {
      return { screen: current(), stack: stack.length, screens: defs.size, hud: hud ? hud.visible : false };
    },
  };
  Object.defineProperty(api, 'current', { enumerable: true, get: current });
  return api;
}
