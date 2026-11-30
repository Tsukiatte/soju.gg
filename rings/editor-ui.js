/* Ring studio: editor chrome only. Panel tabs, collapsible groups, panel splitters, the help dialog,
   tooltips and the filled part of range sliders. It never reads or changes the project, the timeline
   or the engine (that is app.js). */
(() => {
  'use strict';

  const UI_KEY = 'rings.ui.v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } };
  const ui = load();
  const store = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* private window */ } };
  const typing = (el) => !!el && (el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) ||
    (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test(el.type)));

  /* ------------------------------------------------------------ left panel tabs */
  const tabs = Array.from(document.querySelectorAll('.rail-tab'));
  function selectTab(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      const pane = document.getElementById(t.dataset.pane);
      if (pane) pane.hidden = !on;
    });
    if (focus) tab.focus();
    ui.tab = tab.dataset.pane; store();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
      else if (e.key === 'Home') { e.preventDefault(); selectTab(tabs[0], true); }
      else if (e.key === 'End') { e.preventDefault(); selectTab(tabs[tabs.length - 1], true); }
    });
  });
  const saved = tabs.find((t) => t.dataset.pane === ui.tab);
  if (saved) selectTab(saved);

  /* ------------------------------------------------------------ collapsible groups remember their state */
  ui.groups = ui.groups || {};
  document.querySelectorAll('details.group[data-group]').forEach((d) => {
    const k = d.dataset.group;
    if (k in ui.groups) d.open = !!ui.groups[k];
    d.addEventListener('toggle', () => { ui.groups[k] = d.open; store(); });
  });

  /* ------------------------------------------------------------ splitters between the panels */
  const work = document.getElementById('work');
  const LIM = { left: [260, 460], right: [290, 460] };
  const MIN_CENTER = 300;
  const cssPx = (name) => parseFloat(getComputedStyle(work).getPropertyValue(name)) || 0;
  function setWidth(side, px, save) {
    const other = side === 'left' ? cssPx('--rw') : cssPx('--lw');
    const room = work.clientWidth - other - 16 - MIN_CENTER;
    const w = Math.round(Math.max(LIM[side][0], Math.min(LIM[side][1], room, px)));
    work.style.setProperty(side === 'left' ? '--lw' : '--rw', w + 'px');
    const sp = document.querySelector('.splitter[data-side="' + side + '"]');
    if (sp) { sp.setAttribute('aria-valuenow', String(w)); sp.setAttribute('aria-valuemin', String(LIM[side][0])); sp.setAttribute('aria-valuemax', String(LIM[side][1])); }
    if (save) { ui[side] = w; store(); }
  }
  function resetWidth(side) {
    work.style.removeProperty(side === 'left' ? '--lw' : '--rw');
    delete ui[side]; store();
  }
  document.querySelectorAll('.splitter').forEach((sp) => {
    const side = sp.dataset.side;
    const panel = side === 'left' ? document.getElementById('panelLeft') : document.getElementById('inspector');
    sp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      sp.classList.add('drag');
      document.documentElement.classList.add('resizing');
      const move = (ev) => {
        const r = panel.getBoundingClientRect();
        setWidth(side, side === 'left' ? ev.clientX - r.left - 4 : r.right - ev.clientX - 4, false);
      };
      const up = () => {
        sp.classList.remove('drag');
        document.documentElement.classList.remove('resizing');
        sp.removeEventListener('pointermove', move);
        sp.removeEventListener('pointerup', up);
        sp.removeEventListener('pointercancel', up);
        setWidth(side, panel.getBoundingClientRect().width, true);
      };
      sp.addEventListener('pointermove', move);
      sp.addEventListener('pointerup', up);
      sp.addEventListener('pointercancel', up);
    });
    sp.addEventListener('dblclick', () => resetWidth(side));
    sp.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const w = panel.getBoundingClientRect().width;
      setWidth(side, w + (side === 'left' ? d : -d), true);
    });
  });
  if (ui.left) setWidth('left', ui.left, false);
  if (ui.right) setWidth('right', ui.right, false);
  window.addEventListener('resize', () => {           // keep the viewer column usable when the window shrinks
    if (ui.left) setWidth('left', ui.left, false);
    if (ui.right) setWidth('right', ui.right, false);
  });

  /* ------------------------------------------------------------ the whole-song strip can fold away on short screens */
  const card = document.getElementById('cardTime'), overBtn = document.getElementById('uiOverview');
  function showOver(on, save) {
    if (!card || !overBtn) return;
    card.classList.toggle('no-over', !on);
    overBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (save) { ui.over = on; store(); }
    window.dispatchEvent(new Event('resize'));          // app.js re-lays out and redraws the timeline on resize
  }
  if (overBtn) overBtn.addEventListener('click', () => showOver(card.classList.contains('no-over'), true));
  const phone = () => window.matchMedia('(max-width: 760px)').matches;
  showOver(typeof ui.over === 'boolean' ? ui.over : (phone() || window.innerHeight >= 820), false);

  /* ------------------------------------------------------------ help dialog */
  const modal = document.getElementById('helpModal');
  const openHelp = () => { hideTip(); if (modal && !modal.open) modal.showModal(); };
  const helpBtn = document.getElementById('btnHelp');
  if (helpBtn) helpBtn.addEventListener('click', openHelp);
  if (modal) {
    modal.addEventListener('click', (e) => {                 // a click on the dim backdrop closes it
      if (e.target === modal) {
        const r = modal.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
      }
      if (e.target.closest('[data-close]')) modal.close();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === '?' && !typing(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); openHelp(); }
  });

  /* ------------------------------------------------------------ tooltips for [data-tip] */
  const tip = document.getElementById('uiTip');
  let tipFor = null, tipTimer = 0;
  function showTip(el) {
    if (!tip || !el.isConnected) return;
    const text = el.dataset.tip, kbd = el.dataset.kbd;
    tip.textContent = text;
    if (kbd) kbd.split(' ').forEach((k) => { const b = document.createElement('kbd'); b.textContent = k; tip.appendChild(b); });
    tip.hidden = false;
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight, m = 8;
    let x = r.left + r.width / 2 - tw / 2, y = r.bottom + m;
    if (y + th > window.innerHeight - 4) y = r.top - th - m;
    x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
    tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(Math.max(4, y)) + 'px)';
  }
  function hideTip() { clearTimeout(tipTimer); tipFor = null; if (tip) tip.hidden = true; }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || document.documentElement.classList.contains('resizing')) return;
    const el = e.target.closest('[data-tip]');
    if (el === tipFor) return;
    hideTip();
    if (!el) return;
    tipFor = el;
    tipTimer = setTimeout(() => showTip(el), 450);
  });
  document.addEventListener('pointerdown', hideTip, true);
  document.addEventListener('scroll', hideTip, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el && el.matches(':focus-visible, :has(:focus-visible)')) { hideTip(); tipFor = el; showTip(el); }
  });
  document.addEventListener('focusout', hideTip);

  /* ------------------------------------------------------------ keep "4.7 s", "84 rings" together when app.js writes the inspector lines */
  const NB = ' ';
  const glue = (t) => t.replace(/(\d)\s+(s|ms|beats?|rings?|sections?|bars?|BPM|°)(?![\w])/g, '$1' + NB + '$2').replace(/\s+·\s+/g, NB + '· ');
  ['secTitle', 'outReel'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    let busy = false;
    const fix = () => {
      if (busy) return;
      const t = el.textContent, g = glue(t);
      if (g === t) return;
      busy = true; el.textContent = g; busy = false;
    };
    new MutationObserver(fix).observe(el, { childList: true, characterData: true, subtree: true });
    fix();
  });

  /* ------------------------------------------------------------ range sliders: the filled part up to the thumb */
  const fill = (el) => {
    const lo = +el.min || 0, hi = el.max === '' ? 100 : +el.max, v = +el.value;
    el.style.setProperty('--p', (hi > lo ? (v - lo) / (hi - lo) * 100 : 0).toFixed(2) + '%');
  };
  const isRange = (el) => el instanceof HTMLInputElement && el.type === 'range';
  document.addEventListener('input', (e) => { if (isRange(e.target)) fill(e.target); }, true);
  // app.js sets slider values from the project in code, which fires no event: follow those too
  try {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      configurable: true, enumerable: desc.enumerable, get: desc.get,
      set(v) { desc.set.call(this, v); if (this.type === 'range') fill(this); },
    });
  } catch (e) { /* the fill then only follows the pointer */ }
  document.querySelectorAll('input[type="range"]').forEach(fill);
})();
