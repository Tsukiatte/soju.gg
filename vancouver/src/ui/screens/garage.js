// UI screen 'garage': the car shop in front of the 3D showroom (src/garage/showroom.js).
// Registered by the garage system (src/garage/garage.js), which also owns every rule and action;
// this file is layout, focus handling and presentation only.
//
// Layout: car list (left, grouped / sorted / filtered), the turntable in the middle (drag = spin,
// wheel = zoom), the car sheet on the right (name, price, stat bars with a ghost of the current car,
// real specs, paint, actions). Two focus zones: the LIST (up / down picks a car, left / right spins it,
// accept moves on) and the SHEET (paint + SELECT / BUY / TEST DRIVE, back returns to the list).
// Keys: Q / E filter, X sort, T test drive. Gamepad: LB / RB, X, Y. Mouse: everything is clickable.
import { h, clear, fmtMoney } from '../widgets/dom.js';
import { promptBar } from '../widgets/layout.js';
import {
  SORTS, sortCars, filtersFor, filterCars, groupCars, groupOf, statBars, STAT_KEYS, specLines, describe, purchaseState,
  defaultColor, colorName, toCss, toInt, sameColor, hsvToInt, intToHsv, likeSample, EARN_HINTS,
} from '../../garage/catalog.js';
import { storage } from '../../core/settings.js';
import { MOD_OPTIONS, getMods, setMods as saveMods } from '../../garage/mods.js';

// Mods are free in this pass (paint is free too). Mods are saved per car and not synced over the network.
const MOD_ROWS = [['wing', 'Wing'], ['skirts', 'Skirts'], ['lip', 'Front'], ['scoop', 'Scoop'], ['glow', 'Glow']];
const modLabel = (v) => (v === 'none' ? 'Stock' : v === 'gt' ? 'GT' : v[0].toUpperCase() + v.slice(1));

const FINISHES = [['solid', 'Gloss'], ['metallic', 'Metallic'], ['pearl', 'Pearl'], ['matte', 'Matte']];
const MONEY_ANIM_SECONDS = 0.9;
const HUE_STEP = 1 / 36;
const SV_STEP = 0.05;
const STAT_SEGMENTS = 20;
const PAD_SPIN = { left: 14, right: 15 };

export default function garageScreen(game, ui, garage) {
  const { events, settings } = game;
  let root = null;
  const els = {};
  let zone = 'list';
  const view = storage.get('garage.view', null) || { sort: 'class', filter: 'all' };
  let filters = [];
  let shown = []; // CarSpec[] currently listed, in display order
  let items = new Map(); // carId -> list element
  let selId = null; // car on the turntable
  const paint = new Map(); // carId -> {hex, finish, custom, hsv}
  let lastInput = 'keys';
  let lastFocus = null;
  let moneyShown = 0;
  let moneyFrom = 0;
  let moneyTo = 0;
  let moneyT = 1;
  let opened = false;
  let drag = null;
  let frameKey = '';
  const keys = new Set();
  const offs = [];
  const detailNav = [];

  const profile = () => garage.profile();
  const ctx = () => ({ owned: profile()?.owned || new Set(), money: profile()?.money || 0, freeSpawn: garage.freeSpawn() });
  const state = (spec) => purchaseState(spec, profile(), garage.freeSpawn());
  const sel = () => garage.getCar(selId);

  function paintOf(spec) {
    let p = paint.get(spec.id);
    if (!p) {
      const hex = garage.colorFor(spec.id) ?? defaultColor(spec);
      const custom = !colorName(spec, hex);
      p = { hex, finish: custom ? garage.finishFor(spec.id, hex) || 'solid' : null, custom, hsv: null };
      paint.set(spec.id, p);
    }
    return p;
  }

  // ---- focus zones -------------------------------------------------------------------------------------
  const setNav = (el, on) => {
    if (on) el.dataset.nav = '';
    else delete el.dataset.nav;
  };
  function setZone(z, focusEl) {
    zone = z;
    root.dataset.zone = z;
    for (const el of items.values()) setNav(el, z === 'list');
    for (const el of detailNav) setNav(el, z === 'detail' && !el.classList.contains('is-hidden'));
    if (focusEl) ui.setFocus(focusEl);
    else ui.refocus();
  }
  function primaryAction() {
    const s = sel();
    if (!s) return els.select;
    const st = state(s);
    return st.canSelect ? els.select : st.canBuy ? els.buy : els.test;
  }

  // ---- list -----------------------------------------------------------------------------------------------
  function buildList(keepId) {
    const all = garage.cars;
    filters = filtersFor(all);
    if (!filters.some((f) => f.id === view.filter)) view.filter = 'all';
    if (!SORTS.some((s) => s.id === view.sort)) view.sort = 'class';
    const c = ctx();
    let list = sortCars(filterCars(all, view.filter, c), view.sort, c);
    const emptyFilter = list.length === 0;
    if (emptyFilter) list = sortCars(all, view.sort, c);
    shown = [];
    items = new Map();
    clear(els.list);
    const cur = garage.currentCar().carId;
    const groups = view.sort === 'class' ? groupCars(list) : [{ id: 'all', label: '', cars: list }];
    for (const g of groups) {
      if (g.label) els.list.appendChild(h('div', { class: 'gar-group' }, h('span', { text: g.label }), h('i')));
      for (const spec of g.cars) {
        const st = state(spec);
        const img = h('img', { class: 'gar-car-img', alt: '', draggable: 'false' });
        const cached = garage.thumbnailNow(spec.id);
        if (cached) img.src = cached;
        else {
          img.style.visibility = 'hidden';
          garage.thumbnail(spec.id).then((url) => {
            if (!url) return;
            img.src = url;
            img.style.visibility = '';
          });
        }
        const el = h('div', {
          class: 'gar-car' + (st.owned ? ' is-owned' : '') + (st.usable ? '' : ' is-locked') + (spec.id === cur ? ' is-current' : ''),
          data: { id: spec.id, hint: 'Left / right spins the car. Accept for paint and options.' },
        },
        h('div', { class: 'gar-car-thumb' }, img, spec.id === cur && h('span', { class: 'gar-car-tag', text: 'In use' })),
        h('div', { class: 'gar-car-text' },
          h('div', { class: 'gar-car-sub' },
            h('span', { class: 'gar-car-make', text: spec.make || '' }),
            h('span', { class: 'gar-car-price', text: st.owned ? 'Owned' : fmtMoney(spec.price) })),
          h('div', { class: 'gar-car-name', text: spec.make && spec.model ? spec.model : spec.name })));
        el.addEventListener('click', () => onCarClick(spec, el));
        els.list.appendChild(el);
        items.set(spec.id, el);
        shown.push(spec);
      }
    }
    els.filterText.textContent = filters.find((f) => f.id === view.filter).label;
    els.filterNote.textContent = emptyFilter ? 'Nothing here yet: showing every car' : `${shown.length} car${shown.length === 1 ? '' : 's'}`;
    els.sortText.textContent = SORTS.find((s) => s.id === view.sort).label;
    storage.set('garage.view', view);
    const id = keepId && items.has(keepId) ? keepId : shown[0] && shown[0].id;
    markSelected(id);
    return id;
  }

  function markSelected(id) {
    for (const [cid, el] of items) el.classList.toggle('is-sel', cid === id);
  }

  function onCarClick(spec, el) {
    if (lastInput === 'mouse') {
      if (zone !== 'list') setZone('list', el);
      if (selId !== spec.id) showCar(spec, 0);
    } else if (zone === 'list') {
      if (selId !== spec.id) showCar(spec, 0);
      setZone('detail', primaryAction());
    }
  }

  // ---- car sheet --------------------------------------------------------------------------------------------
  function showCar(spec, dir, instant) {
    const from = shown.findIndex((s) => s.id === selId);
    const to = shown.findIndex((s) => s.id === spec.id);
    selId = spec.id;
    markSelected(spec.id);
    const p = paintOf(spec);
    garage.showroom.show(spec, p.hex, { dir: dir || (to >= from ? 1 : -1), instant, finish: p.custom ? p.finish : null });
    renderSheet(spec);
  }

  function renderSheet(spec) {
    const st = state(spec);
    const cur = garage.getCar(garage.session?.origin?.carId);
    els.kicker.textContent = `${spec.year || ''} ${groupOf(spec).label}`.trim();
    els.name.textContent = spec.name;
    els.name.classList.toggle('is-long', spec.name.length > 24);
    els.price.textContent = fmtMoney(spec.price);
    els.desc.textContent = describe(spec);
    els.badge.className = 'gar-badge is-' + st.badge;
    els.badge.textContent = st.badge === 'owned' ? 'Owned' : st.badge === 'free' ? 'Free spawn' : 'Locked';

    // stat bars with the current car as a ghost
    const bars = statBars(spec);
    const ghost = cur && cur.id !== spec.id ? statBars(cur) : null;
    for (const { key } of STAT_KEYS) {
      const row = els.stats[key];
      const lit = Math.round(bars[key] * STAT_SEGMENTS);
      const gl = ghost ? Math.round(ghost[key] * STAT_SEGMENTS) : -1;
      row.segs.forEach((s, i) => {
        s.className = i < lit ? (ghost && i >= gl ? 'on up' : 'on') : ghost && i < gl ? 'down' : '';
      });
      row.ghost.style.display = ghost ? '' : 'none';
      if (ghost) row.ghost.style.left = (gl / STAT_SEGMENTS) * 100 + '%';
      const d = ghost ? Math.round((bars[key] - ghost[key]) * 100) / 10 : 0;
      row.delta.textContent = !ghost || d === 0 ? '' : (d > 0 ? '+' : '') + d.toFixed(1);
      row.delta.className = 'gar-stat-delta' + (d > 0 ? ' is-up' : d < 0 ? ' is-down' : '');
      row.value.textContent = (bars[key] * 10).toFixed(1);
    }
    els.ghostNote.textContent = ghost ? `vs ${cur.name}` : cur ? 'Your current car' : '';

    clear(els.specs);
    for (const line of specLines(spec, settings.get('units'))) {
      els.specs.appendChild(h('div', { class: 'gar-spec' }, h('span', { text: line.label }), h('b', { text: line.value })));
    }
    renderPaint(spec);
    renderMods(spec);
    renderActions(spec);
  }

  function renderPaint(spec) {
    const p = paintOf(spec);
    for (const el of els.swatchEls || []) {
      const i = detailNav.indexOf(el);
      if (i >= 0) detailNav.splice(i, 1);
    }
    clear(els.swatches);
    els.swatchEls = [];
    const add = (el, color) => {
      els.swatchEls.push(el);
      detailNav.push(el);
      setNav(el, zone === 'detail');
      els.swatches.appendChild(el);
      // left / right walks along the row (wrapping) and paints the car as it goes
      el.addEventListener('ui-adjust', (e) => {
        e.preventDefault();
        const row = els.swatchEls;
        const next = row[(row.indexOf(el) + e.detail.dir + row.length) % row.length];
        ui.setFocus(next);
        if (next.gar_color) pickColor(spec, { hex: next.gar_color, finish: null, custom: false });
      });
      el.gar_color = color || null;
    };
    for (const c of spec.colors || []) {
      const el = h('div', {
        class: 'gar-swatch' + (!p.custom && sameColor(c.hex, p.hex) ? ' is-on' : ''), title: c.name,
        data: { hint: c.name, sound: 'tick' }, style: '--c:' + toCss(c.hex),
      }, h('i'));
      el.addEventListener('click', () => pickColor(spec, { hex: c.hex, finish: null, custom: false }));
      add(el, c.hex);
    }
    const custom = h('div', {
      class: 'gar-swatch gar-swatch-custom' + (p.custom ? ' is-on' : ''),
      data: { hint: 'Custom paint: mix hue, saturation and brightness, pick a finish.', sound: 'tick' }, style: '--c:' + toCss(p.hex),
    }, h('i'));
    custom.addEventListener('click', () => {
      const cur = paintOf(spec);
      if (!cur.custom) pickColor(spec, { hex: cur.hex, finish: 'metallic', custom: true });
      if (zone !== 'detail') setZone('detail', els.custom.rows[0]);
      else ui.setFocus(els.custom.rows[0]);
    });
    add(custom);
    els.customSwatch = custom;
    syncPaint(spec);
  }

  function renderMods(spec) {
    const m = getMods(spec.id);
    for (const r of els.modRows) r.text.textContent = modLabel(m[r.key] || 'none');
  }
  function stepMod(key, dir) {
    const spec = sel();
    if (!spec) return;
    const opts = MOD_OPTIONS[key];
    const m = { ...getMods(spec.id) };
    const i = Math.max(0, opts.indexOf(m[key] || 'none'));
    m[key] = opts[(i + dir + opts.length) % opts.length];
    if (m[key] === 'none') delete m[key];
    saveMods(spec.id, m);
    garage.showroom.setMods?.(m);
    renderMods(spec);
    // the player's car follows when this is the car being driven
    const pl = game.systems?.player;
    if (pl?.car?.setMods && pl.spec?.id === spec.id) pl.car.setMods(m);
  }

  /** Paint label, custom panel and slider positions from the paint state. */
  function syncPaint(spec) {
    const p = paintOf(spec);
    els.paintName.textContent = p.custom ? 'Custom ' + toCss(p.hex).toUpperCase() : colorName(spec, p.hex) || 'Factory colour';
    els.custom.el.classList.toggle('is-open', p.custom);
    root.classList.toggle('gar-custom-open', p.custom);
    for (const r of els.custom.rows) {
      r.classList.toggle('is-hidden', !p.custom);
      setNav(r, zone === 'detail' && p.custom);
    }
    // the custom paint panel and the mods share the space: mods hide while mixing paint
    for (const { row } of els.modRows || []) {
      row.classList.toggle('is-hidden', p.custom);
      setNav(row, zone === 'detail' && !p.custom);
    }
    if (!p.custom) return;
    const hsv = p.hsv || (p.hsv = intToHsv(toInt(p.hex)));
    els.custom.knobs[0].style.left = hsv.h * 100 + '%';
    els.custom.knobs[1].style.left = hsv.s * 100 + '%';
    els.custom.knobs[2].style.left = hsv.v * 100 + '%';
    els.custom.tracks[1].style.background = `linear-gradient(90deg, ${toCss(hsvToInt(hsv.h, 0, hsv.v))}, ${toCss(hsvToInt(hsv.h, 1, hsv.v))})`;
    els.custom.tracks[2].style.background = `linear-gradient(90deg, #000, ${toCss(hsvToInt(hsv.h, hsv.s, 1))})`;
    const supports = garage.showroom.supportsFinish;
    els.custom.finishText.textContent = supports ? (FINISHES.find((f) => f[0] === p.finish) || FINISHES[0])[1] : 'Gloss only';
    els.custom.finishRow.classList.toggle('is-off', !supports);
    els.customSwatch.style.setProperty('--c', toCss(p.hex));
  }

  function pickColor(spec, next) {
    const p = paintOf(spec);
    p.hex = likeSample(next.hex, defaultColor(spec));
    p.finish = next.custom ? next.finish || 'solid' : null;
    p.custom = next.custom;
    p.hsv = null;
    for (const el of els.swatchEls) el.classList.remove('is-on');
    if (p.custom) els.customSwatch.classList.add('is-on');
    else {
      const i = (spec.colors || []).findIndex((c) => sameColor(c.hex, p.hex));
      if (i >= 0) els.swatchEls[i].classList.add('is-on');
    }
    applyPaint(spec);
    syncPaint(spec);
  }
  function applyPaint(spec) {
    const p = paintOf(spec);
    garage.showroom.setColor(p.hex, p.custom ? p.finish : null);
  }
  function adjustCustom(i, dir, abs) {
    const spec = sel();
    if (!spec) return;
    const p = paintOf(spec);
    if (!p.custom) return;
    const hsv = p.hsv || (p.hsv = intToHsv(toInt(p.hex)));
    if (i === 3) {
      if (!garage.showroom.supportsFinish) return;
      const k = FINISHES.findIndex((f) => f[0] === p.finish);
      p.finish = FINISHES[(Math.max(0, k) + dir + FINISHES.length) % FINISHES.length][0];
    } else if (i === 0) hsv.h = abs != null ? Math.min(0.9999, Math.max(0, abs)) : (hsv.h + dir * HUE_STEP + 1) % 1;
    else {
      const k = i === 1 ? 's' : 'v';
      hsv[k] = Math.min(1, Math.max(0, abs != null ? abs : hsv[k] + dir * SV_STEP));
    }
    p.hex = likeSample(hsvToInt(hsv.h, hsv.s, hsv.v), defaultColor(spec));
    applyPaint(spec);
    syncPaint(spec);
  }

  function renderActions(spec) {
    const st = state(spec);
    const viewOnly = !!garage.session?.viewOnly;
    const same = garage.session?.origin?.carId === spec.id;
    els.select.classList.toggle('is-off', !st.canSelect || viewOnly);
    els.selectLabel.textContent = viewOnly ? 'Race in progress' : !st.canSelect ? 'Locked' : same ? 'Drive' : st.owned ? 'Select' : 'Spawn free';
    els.select.dataset.hint = viewOnly ? 'Finish the race before changing cars.'
      : st.canSelect ? 'Leave the garage in this car, right where you parked.' : 'Buy this car to drive it (free spawn is switched off in the options).';
    els.buy.classList.toggle('is-off', !st.canBuy);
    els.buyLabel.textContent = st.owned ? 'Owned' : st.canBuy ? 'Buy' : 'Need ' + fmtMoney(st.shortBy) + ' more';
    els.buyPrice.textContent = st.owned || !st.canBuy ? '' : fmtMoney(spec.price);
    els.buy.dataset.hint = st.owned ? 'Already in your garage.' : st.canBuy ? `Add it to your garage for ${fmtMoney(spec.price)}.` : EARN_HINTS[0];
    els.test.classList.toggle('is-off', viewOnly);
    // out of reach: how to earn. The full list when the car is locked, one line while free spawn is on
    const needCash = !st.owned && !st.affordable;
    els.earn.classList.toggle('is-on', needCash);
    els.earn.classList.toggle('is-compact', needCash && st.usable);
    root.classList.toggle('gar-need-cash', needCash && !st.usable);
    const pick = garage.cars.indexOf(spec) % EARN_HINTS.length;
    [...els.earn.querySelectorAll('span')].forEach((e, i) => e.classList.toggle('is-pick', i === pick));
  }

  /** Ownership, money or a setting changed: update badges, prices and buttons without rebuilding the list. */
  function refreshState() {
    for (const spec of shown) {
      const el = items.get(spec.id);
      const st = state(spec);
      el.classList.toggle('is-owned', st.owned);
      el.classList.toggle('is-locked', !st.usable);
      el.querySelector('.gar-car-price').textContent = st.owned ? 'Owned' : fmtMoney(spec.price);
    }
    const s = sel();
    if (!s) return;
    const st = state(s);
    els.badge.className = 'gar-badge is-' + st.badge;
    els.badge.textContent = st.badge === 'owned' ? 'Owned' : st.badge === 'free' ? 'Free spawn' : 'Locked';
    renderActions(s);
  }

  // ---- actions ------------------------------------------------------------------------------------------------
  const off = (el) => el.classList.contains('is-off');
  function doSelect() {
    const spec = sel();
    if (!spec || off(els.select)) return ui.sound('error');
    const p = paintOf(spec);
    return garage.select(spec.id, p.hex, p.custom ? p.finish : undefined);
  }
  async function doBuy() {
    const spec = sel();
    if (!spec || off(els.buy)) return ui.sound('error');
    const res = await garage.buy(spec.id);
    if (!opened || !res.ok) return undefined;
    refreshState();
    els.badge.classList.remove('gar-stamp');
    void els.badge.offsetWidth;
    els.badge.classList.add('gar-stamp');
    if (zone === 'detail') ui.setFocus(els.select);
    return undefined;
  }
  function doTest() {
    const spec = sel();
    if (!spec || off(els.test)) return ui.sound('error');
    const p = paintOf(spec);
    return garage.testDrive(spec.id, p.hex, p.custom ? p.finish : undefined);
  }
  function detailClick(fn) {
    return (e) => {
      if (zone !== 'detail') setZone('detail', e.currentTarget);
      fn();
    };
  }

  function cycleFilter(dir) {
    const i = filters.findIndex((f) => f.id === view.filter);
    view.filter = filters[(i + dir + filters.length) % filters.length].id;
    relist();
  }
  function cycleSort() {
    const i = SORTS.findIndex((s) => s.id === view.sort);
    view.sort = SORTS[(i + 1) % SORTS.length].id;
    ui.sound('move');
    relist();
  }
  function relist() {
    const id = buildList(selId);
    setZone('list', items.get(id));
    scrollTo(id);
    const spec = garage.getCar(id);
    if (spec && id !== selId) showCar(spec, 1);
  }
  function scrollTo(id) {
    const item = items.get(id);
    if (item) els.list.scrollTop = Math.max(0, item.offsetTop - els.list.clientHeight / 2 + item.offsetHeight / 2);
  }

  // ---- money ------------------------------------------------------------------------------------------------
  function setMoney(v, animate) {
    moneyTo = v;
    if (animate && v !== moneyShown) {
      moneyFrom = moneyShown;
      moneyT = 0;
      els.wallet.classList.remove('is-spend', 'is-gain');
      void els.wallet.offsetWidth;
      els.wallet.classList.add(v < moneyFrom ? 'is-spend' : 'is-gain');
      els.walletDelta.textContent = (v < moneyFrom ? '-' : '+') + fmtMoney(Math.abs(v - moneyFrom));
    } else {
      moneyShown = v;
      moneyT = 1;
      els.walletAmount.textContent = fmtMoney(v);
    }
  }

  /** Tell the stage which part of the screen the panels leave free. */
  function frameStage() {
    const w = root.clientWidth;
    const key = w + 'x' + root.clientHeight;
    if (key === frameKey || !w) return;
    frameKey = key;
    const a = els.list.getBoundingClientRect();
    const b = els.sheet.getBoundingClientRect();
    if (b.left > a.right) garage.showroom.frame((a.right + b.left) / 2 / w, (b.left - a.right) / w);
  }

  // ---- DOM ----------------------------------------------------------------------------------------------------
  function statRow(label) {
    const segs = [];
    for (let i = 0; i < STAT_SEGMENTS; i++) segs.push(h('i'));
    const ghost = h('em', { class: 'gar-stat-ghost' });
    const delta = h('span', { class: 'gar-stat-delta' });
    const value = h('span', { class: 'gar-stat-value' });
    const el = h('div', { class: 'gar-stat' }, h('span', { class: 'gar-stat-label', text: label }),
      h('span', { class: 'gar-stat-bar' }, segs, ghost), value, delta);
    return { el, segs, ghost, delta, value };
  }
  function sliderRow(i, label, hint) {
    const knob = h('b');
    const track = h('span', { class: 'gar-track gar-track-' + i }, knob);
    const row = h('div', { class: 'gar-crow is-hidden', data: { hint, sound: 'none' } }, h('span', { class: 'gar-crow-label', text: label }), track);
    row.addEventListener('ui-adjust', (e) => {
      e.preventDefault();
      adjustCustom(i, e.detail.dir);
    });
    const fromPointer = (e) => {
      const r = track.getBoundingClientRect();
      adjustCustom(i, 0, Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))));
    };
    track.addEventListener('pointerdown', (e) => {
      track.setPointerCapture(e.pointerId);
      if (zone !== 'detail') setZone('detail', row);
      fromPointer(e);
    });
    track.addEventListener('pointermove', (e) => {
      if (track.hasPointerCapture(e.pointerId)) fromPointer(e);
    });
    return { row, knob, track };
  }

  function build(el) {
    root = el;
    // In the car list, left / right only spin the car on the turntable. Without this the menu's own
    // left / right focus move also ran and walked the list upwards. (Capture phase: the event does not bubble.)
    root.addEventListener('ui-adjust', (e) => {
      if (zone !== 'list') return;
      e.detail.silent = true;
      e.preventDefault();
    }, true);
    root.classList.add('scr-garage');
    els.filterText = h('span', { class: 'gar-filter-text' });
    els.filterNote = h('span', { class: 'gar-filter-note' });
    els.sortText = h('span', { class: 'gar-sort-text' });
    els.walletAmount = h('span', { class: 'gar-wallet-amount' });
    els.walletDelta = h('span', { class: 'gar-wallet-delta' });
    els.wallet = h('div', { class: 'gar-wallet' }, h('span', { class: 'gar-wallet-label', text: 'Cash' }), els.walletAmount, els.walletDelta);
    const key = (t) => h('kbd', { class: 'ui-key', text: t });
    const padKey = (t) => h('kbd', { class: 'ui-key ui-key-pad', text: t });
    const both = (kb, pad) => [h('span', { class: 'ui-glyph-kb' }, kb), h('span', { class: 'ui-glyph-pad' }, pad)];
    const prev = h('span', { class: 'gar-filter-btn' }, both(key('Q'), padKey('LB')));
    const next = h('span', { class: 'gar-filter-btn' }, both(key('E'), padKey('RB')));
    prev.addEventListener('click', () => cycleFilter(-1));
    next.addEventListener('click', () => cycleFilter(1));
    const sort = h('div', { class: 'gar-sort' }, both(key('X'), h('kbd', { class: 'ui-padbtn ui-padbtn-x', text: 'X' })),
      h('span', { class: 'gar-sort-label', text: 'Sort' }), els.sortText);
    sort.addEventListener('click', cycleSort);
    const top = h('div', { class: 'gar-top' },
      h('div', { class: 'gar-title' }, h('div', { class: 'ui-kicker', text: 'Raincity Motors' }), h('h1', { class: 'ui-title', text: 'Garage' })),
      els.wallet);
    const bar = h('div', { class: 'gar-bar' },
      h('div', { class: 'gar-filter' }, prev, h('div', { class: 'gar-filter-mid' }, els.filterText, els.filterNote), next),
      sort);

    els.list = h('div', { class: 'gar-list ui-scroll' });
    const left = h('div', { class: 'gar-left' }, bar, els.list);
    els.stage = h('div', { class: 'gar-stage' });

    els.badge = h('div', { class: 'gar-badge' });
    els.kicker = h('div', { class: 'gar-kicker' });
    els.name = h('h2', { class: 'gar-name' });
    els.price = h('div', { class: 'gar-price' });
    els.desc = h('p', { class: 'gar-desc' });
    els.stats = {};
    const statsEl = h('div', { class: 'gar-stats' });
    for (const s of STAT_KEYS) {
      els.stats[s.key] = statRow(s.label);
      statsEl.appendChild(els.stats[s.key].el);
    }
    els.ghostNote = h('div', { class: 'gar-ghost-note' });
    els.specs = h('div', { class: 'gar-specs' });
    els.paintName = h('span', { class: 'gar-paint-name' });
    els.swatches = h('div', { class: 'gar-swatches' });
    const rows = [
      sliderRow(0, 'Hue', 'Left / right changes the hue.'),
      sliderRow(1, 'Sat', 'Left / right changes the saturation.'),
      sliderRow(2, 'Val', 'Left / right changes the brightness.'),
    ];
    const finishText = h('span', { class: 'gar-finish-text' });
    const finishRow = h('div', { class: 'gar-crow gar-crow-finish is-hidden', data: { hint: 'Paint finish: gloss, metallic, pearl or matte.', sound: 'tick' } },
      h('span', { class: 'gar-crow-label', text: 'Finish' }), h('i', { class: 'ui-arrow ui-arrow-left' }), finishText, h('i', { class: 'ui-arrow ui-arrow-right' }));
    finishRow.addEventListener('ui-adjust', (e) => {
      e.preventDefault();
      adjustCustom(3, e.detail.dir);
    });
    finishRow.addEventListener('click', () => {
      if (zone !== 'detail') setZone('detail', finishRow);
      adjustCustom(3, 1);
    });
    els.custom = {
      el: h('div', { class: 'gar-custom' }, rows.map((r) => r.row), finishRow),
      rows: [...rows.map((r) => r.row), finishRow], knobs: rows.map((r) => r.knob), tracks: rows.map((r) => r.track), finishText, finishRow,
    };
    detailNav.push(...els.custom.rows);

    // Mods: one row per part, left / right (or click) steps through the options with a live preview.
    els.modRows = MOD_ROWS.map(([key, label]) => {
      const text = h('span', { class: 'gar-finish-text' });
      const row = h('div', { class: 'gar-crow gar-crow-mod', data: { hint: `${label}: left / right to change. Free, saved for this car.`, sound: 'tick' } },
        h('span', { class: 'gar-crow-label', text: label }), h('i', { class: 'ui-arrow ui-arrow-left' }), text, h('i', { class: 'ui-arrow ui-arrow-right' }));
      row.addEventListener('ui-adjust', (e) => {
        e.preventDefault();
        stepMod(key, e.detail.dir);
      });
      row.addEventListener('click', () => {
        if (zone !== 'detail') setZone('detail', row);
        stepMod(key, 1);
      });
      return { key, row, text };
    });
    els.mods = h('div', { class: 'gar-mods' }, els.modRows.map((r) => r.row));
    detailNav.push(...els.modRows.map((r) => r.row));

    els.selectLabel = h('span', { class: 'gar-act-label' });
    els.select = h('div', { class: 'gar-act gar-act-main', data: { navDefault: true } }, els.selectLabel);
    els.buyLabel = h('span', { class: 'gar-act-label' });
    els.buyPrice = h('span', { class: 'gar-act-price' });
    els.buy = h('div', { class: 'gar-act gar-act-buy', data: { sound: 'none' } }, els.buyLabel, els.buyPrice);
    els.test = h('div', { class: 'gar-act gar-act-test', data: { hint: 'Take it out for 60 seconds from where you are parked, then come back here.' } },
      h('span', { class: 'gar-act-label', text: 'Test drive' }), h('span', { class: 'gar-act-price', text: '60 s' }));
    els.select.addEventListener('click', detailClick(doSelect));
    els.buy.addEventListener('click', detailClick(doBuy));
    els.test.addEventListener('click', detailClick(doTest));
    detailNav.push(els.select, els.buy, els.test);
    els.earn = h('div', { class: 'gar-earn' }, h('b', { text: 'How to earn' }), EARN_HINTS.map((t) => h('span', { text: t })));

    els.sheet = h('div', { class: 'gar-sheet' },
      h('div', { class: 'gar-head' }, h('div', { class: 'gar-head-row' }, els.kicker, els.badge), els.name, els.price),
      els.desc,
      h('div', { class: 'gar-block' }, h('div', { class: 'gar-block-head' }, h('span', { text: 'Performance' }), els.ghostNote), statsEl),
      h('div', { class: 'gar-block gar-block-specs' }, els.specs),
      h('div', { class: 'gar-block gar-block-paint' },
        h('div', { class: 'gar-block-head' }, h('span', { text: 'Paint' }), els.paintName), els.swatches, els.custom.el),
      h('div', { class: 'gar-block gar-block-mods' }, h('div', { class: 'gar-block-head' }, h('span', { text: 'Mods' })), els.mods),
      h('div', { class: 'gar-actions' }, els.select, h('div', { class: 'gar-act-row' }, els.buy, els.test)),
      els.earn);

    const footer = h('div', { class: 'ui-footer gar-footer' },
      h('div', { class: 'ui-hintline', data: { hintline: true } }),
      h('div', { class: 'gar-prompts gar-prompts-list' }, promptBar([
        { key: 'move', label: 'Car' }, { key: 'adjust', label: 'Spin' }, { key: 'accept', label: 'Options' }, { key: 't', pad: 'Y', label: 'Test drive' }, { key: 'back', label: 'Exit' }])),
      h('div', { class: 'gar-prompts gar-prompts-detail' }, promptBar([
        { key: 'move', label: 'Choose' }, { key: 'adjust', label: 'Change' }, { key: 'accept', label: 'OK' }, { key: 'back', label: 'Car list' }])));

    root.append(els.stage, top, left, els.sheet, footer);

    // turntable: drag to spin, wheel to zoom
    els.stage.addEventListener('pointerdown', (e) => {
      els.stage.setPointerCapture(e.pointerId);
      drag = { x: e.clientX };
      els.stage.classList.add('is-drag');
    });
    els.stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      garage.showroom.drag(e.clientX - drag.x);
      drag.x = e.clientX;
    });
    const endDrag = () => {
      drag = null;
      els.stage.classList.remove('is-drag');
    };
    els.stage.addEventListener('pointerup', endDrag);
    els.stage.addEventListener('pointercancel', endDrag);
    els.stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      garage.showroom.zoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    root.addEventListener('mousemove', () => (lastInput = 'mouse'));
    root.addEventListener('pointerdown', () => (lastInput = 'mouse'), true);
  }

  const onKeyDown = (e) => {
    lastInput = 'keys';
    keys.add(e.code);
  };
  // The test drive starts when its key / button is RELEASED: leaving the screen while T (time of day in
  // the game) or Y (camera) is still down would trigger that action on the road.
  let testArmed = null; // 'key' | 'pad'
  const onKeyUp = (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyT' && testArmed === 'key') {
      testArmed = null;
      doTest();
    }
  };
  const onBlur = () => keys.clear();

  function attach() {
    opened = true;
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    offs.push(
      events.on('moneyChanged', ({ money }) => {
        setMoney(money, true);
        refreshState();
      }),
      events.on('carPurchased', refreshState),
      events.on('settingsChanged', ({ key }) => {
        if (key === 'freeSpawn' || key === 'units') refreshState();
      }),
    );
  }
  function detach() {
    opened = false;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    for (const o of offs.splice(0)) o();
    keys.clear();
    drag = null;
    testArmed = null;
  }

  return {
    pausesGame: true,
    hidesHud: true,
    dim: false,
    hotkey: 'garage',

    create(el) {
      build(el);
    },

    onShow(params, info) {
      if (opened) detach(); // shown again with new params while already open
      if (!garage.beginSession(params || {})) {
        // opened by the garage key at a moment the showroom is not available (driving): the garage
        // system turns the press into quick spawn or a hint, and the screen steps back out unseen
        root.style.display = 'none';
        ui.closeAll();
        queueMicrotask(() => {
          if (!opened && ui.current === 'garage') ui.closeAll();
        });
        return;
      }
      root.style.display = '';
      attach();
      paint.clear();
      setMoney(profile()?.money || 0, false);
      const want = (params && garage.getCar(params.carId) && params.carId) || (info && info.resumed && selId) || garage.showroom.current?.spec.id || garage.currentCar().carId;
      if (params && params.color != null && garage.getCar(params.carId)) {
        const spec = garage.getCar(params.carId);
        const custom = !colorName(spec, params.color);
        paint.set(spec.id, { hex: params.color, finish: custom ? garage.finishFor(spec.id, params.color) || 'solid' : null, custom, hsv: null });
      }
      selId = null;
      zone = 'list';
      lastFocus = null;
      frameKey = '';
      const id = buildList(want);
      const spec = garage.getCar(id);
      if (spec) showCar(spec, 1, true);
      setZone('list', items.get(id));
      requestAnimationFrame(() => {
        if (!opened) return;
        frameStage();
        scrollTo(id);
        setZone('list', items.get(id));
      });
    },

    onHide() {
      if (!opened) return; // a refused opening never started a session
      detach();
      garage.endSession();
    },

    onBack() {
      if (zone === 'detail') {
        ui.sound('back');
        setZone('list', items.get(selId));
        return true;
      }
      return undefined;
    },

    onTab(dir) {
      cycleFilter(dir);
    },

    onKey(code) {
      if (code === 'KeyX') {
        cycleSort();
        return true;
      }
      if (code === 'KeyT') {
        testArmed = 'key';
        return true;
      }
      return false;
    },
    onPad(button) {
      if (button === 'x') cycleSort();
      else if (button === 'y') testArmed = 'pad';
    },

    update(dt) {
      if (!opened) return;
      if (testArmed === 'pad') {
        const pad = game.input.pad;
        if (!(pad && pad.buttons[3] && pad.buttons[3].pressed)) {
          testArmed = null;
          doTest();
          if (!opened) return;
        }
      }
      frameStage();
      // keyboard / pad focus on a list entry puts that car on the turntable
      const f = root.querySelector('.gar-car.is-focus');
      if (f !== lastFocus) {
        lastFocus = f;
        if (f && (lastInput !== 'mouse' || ui.usingPad) && f.dataset.id !== selId) {
          const spec = garage.getCar(f.dataset.id);
          if (spec) showCar(spec, 0);
        }
      }
      if (zone === 'list') {
        const pad = game.input.pad;
        const on = (i) => !!(pad && pad.buttons[i] && pad.buttons[i].pressed);
        const stick = pad && pad.axes.length > 2 ? pad.axes[2] : 0;
        const dir = (keys.has('ArrowRight') || keys.has('KeyD') || on(PAD_SPIN.right) || stick > 0.5 ? 1 : 0)
          - (keys.has('ArrowLeft') || keys.has('KeyA') || on(PAD_SPIN.left) || stick < -0.5 ? 1 : 0);
        if (dir) garage.showroom.spin(dir);
      }
      if (moneyT < 1) {
        moneyT = Math.min(1, moneyT + dt / MONEY_ANIM_SECONDS);
        const k = 1 - (1 - moneyT) * (1 - moneyT);
        moneyShown = moneyT >= 1 ? moneyTo : moneyFrom + (moneyTo - moneyFrom) * k;
        els.walletAmount.textContent = fmtMoney(moneyShown);
      }
    },
  };
}
