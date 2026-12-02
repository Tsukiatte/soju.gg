/* ANIMLE operator console.
   This file holds no backend data. It fetches data.enc.json (AES-256-GCM, PBKDF2-SHA256), derives the key in the
   browser from the passphrase, decrypts, and renders. Every string from the data goes through textContent only.
   ?plain=1 loads ../data.json instead (local testing) and skips the gate. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const PLAIN = new URLSearchParams(location.search).get('plain') === '1';
  const STORE_KEY = 'animle.console.key';
  const TABS = ['overview', 'schedule', 'prompts', 'data', 'health', 'ops'];
  const SEVERITY = { fail: 0, warn: 1, pass: 2 };
  const TIER_FALLBACK = [
    { id: 'common', name: 'COMMON', pts: 10, color: '#8d9bb5' },
    { id: 'trope', name: 'TROPE', pts: 15, color: '#ff9f43' },
    { id: 'uncommon', name: 'UNCOMMON', pts: 30, color: '#2de2e6' },
    { id: 'rare', name: 'RARE', pts: 60, color: '#9d7bff' },
    { id: 'super', name: 'SUPER RARE', pts: 85, color: '#ff4d94' },
    { id: 'ultra', name: 'ULTRA RARE', pts: 100, color: '#ffd166' },
  ];
  const BAND_COLORS = ['#8d9bb5', '#2de2e6', '#9d7bff', '#ff4d94', '#ffd166'];
  const DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  let D = null;           // decrypted data
  let TIERS = [];         // ordered tier list
  let TIER_BY = {};
  let PBY = new Map();    // prompt id -> prompt
  let TODAY = '';         // today's date, America/New_York
  const built = {};       // views already rendered
  const S = {             // view state
    schedMode: 'cal',
    pq: '', pkind: '', ppool: '', psrc: '', psize: '', pused: '',
    psort: { key: 'text', dir: 1 },
  };

  /* ================================================================ dom helpers */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
        else if (k === 'vars') for (const [p, val] of Object.entries(v)) e.style.setProperty(p, val);
        else if (k === 'data') Object.assign(e.dataset, v);
        else e.setAttribute(k, v === true ? '' : String(v));
      }
    }
    add(e, kids);
    return e;
  }
  function add(e, kids) {
    for (const k of kids) {
      if (k == null || k === false) continue;
      if (Array.isArray(k)) add(e, k);
      else if (k instanceof Node) e.appendChild(k);
      else e.appendChild(document.createTextNode(String(k)));
    }
  }
  const clear = (e) => { while (e.firstChild) e.removeChild(e.firstChild); return e; };
  const fmt = (n) => (n == null || Number.isNaN(Number(n)) ? '-' : Number(n).toLocaleString('en-US'));
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

  const dt = (iso) => new Date(iso + 'T12:00:00Z');
  const fmtDay = (iso) => dt(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fmtLong = (iso) => dt(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const dow = (iso) => dt(iso).getUTCDay();
  const shortMD = (iso) => iso.slice(5);
  function etDate() {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) { return D && D.game ? D.game.today : ''; }
  }
  function ago(iso) {
    const ms = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(ms)) return '';
    const m = Math.round(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const hr = Math.round(m / 60);
    if (hr < 48) return hr + ' h ago';
    return Math.round(hr / 24) + ' d ago';
  }

  /* ================================================================ small components */
  const kindLetter = (p) => (p && p.kind === 'role' ? 'R' : 'T');
  const kChip = (k, small) => h('span', { class: 'kc ' + k + (small ? ' sm' : ''), title: k === 'R' ? 'role prompt' : 'take prompt' }, k);
  const kWord = (k) => h('span', { class: 'kword ' + (k === 'role' ? 'role' : 'take') }, k === 'role' ? 'ROLE' : 'TAKE');
  const tierName = (id) => (TIER_BY[id] ? TIER_BY[id].name : String(id).toUpperCase());
  const tChip = (id, label) => h('span', { class: 'tchip', data: { t: id } }, label || tierName(id));
  const badge = (text, cls) => h('span', { class: 'badge ' + cls }, text);

  function ease(n, wide) {
    const v = Math.max(0, Math.min(100, Number(n) || 0));
    return h('span', { class: 'ease' + (wide ? ' wide' : ''), role: 'img', 'aria-label': 'Ease ' + v + ' out of 100', title: 'Ease ' + v + ' / 100' },
      h('span', { class: 'et' }, h('span', { class: 'ef', vars: { '--w': v + '%' } })), h('span', null, String(v)));
  }

  function tierBar(tiers, lg) {
    const total = TIERS.reduce((a, t) => a + (tiers[t.id] || 0), 0);
    const desc = TIERS.map((t) => t.name + ' ' + (tiers[t.id] || 0)).join(', ');
    const bar = h('span', { class: 'tbar' + (lg ? ' lg' : ''), role: 'img', 'aria-label': 'Tier distribution: ' + desc, title: desc });
    for (const t of TIERS) {
      const n = tiers[t.id] || 0;
      if (!n) continue;
      const s = h('span', { vars: { '--tc': 'var(--t-' + t.id + ')' } });
      s.style.flex = n + ' 0 0';
      s.style.background = 'var(--tc)';
      bar.appendChild(s);
    }
    if (!total) bar.appendChild(h('span'));
    return bar;
  }

  function panel(title, ac, ...kids) {
    return h('section', { class: 'panel', data: { ac: ac || 'pink' } }, h('h2', { class: 'ph' }, title), ...kids);
  }
  const stat = (label, value, sub, ac) => h('div', { class: 'stat', vars: { '--ac': ac || 'var(--pink)' } },
    h('div', { class: 'sl' }, label), h('div', { class: 'sv' }, value), sub ? h('div', { class: 'ss' }, sub) : null);

  function kv(rows) {
    const tb = h('tbody');
    for (const [k, v] of rows) tb.appendChild(h('tr', null, h('th', { scope: 'row' }, k), h('td', null, v)));
    return h('table', { class: 'tbl kv' }, tb);
  }

  function bars(list, color, valFmt) {
    const max = Math.max(1, ...list.map((x) => x[1]));
    const wrap = h('div', { class: 'bars' });
    for (const [label, val] of list) {
      wrap.appendChild(h('div', { class: 'brow' },
        h('span', { class: 'bl', title: String(label) }, String(label)),
        h('span', { class: 'bt' }, h('span', { class: 'bf', vars: { '--w': Math.max(1.5, (100 * val) / max) + '%', '--c': color } })),
        h('span', { class: 'bv' }, valFmt ? valFmt(val) : fmt(val))));
    }
    return wrap;
  }

  function select(label, opts, value, onchange) {
    const s = h('select', null, opts.map(([v, l]) => h('option', { value: v }, l)));
    s.value = value;
    s.addEventListener('change', () => onchange(s.value));
    return h('label', { class: 'fld' }, h('span', null, label), s);
  }

  function legacyCopy(text) {
    const ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', readonly: true });
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.left = '-999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  function copyBtn(getText, label) {
    const b = h('button', { type: 'button', class: 'btn sm', 'aria-live': 'polite' }, label || 'COPY');
    let t = 0;
    b.addEventListener('click', async () => {
      const text = getText();
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = legacyCopy(text); }
      b.textContent = ok ? 'COPIED' : 'COPY FAILED';
      clearTimeout(t);
      t = setTimeout(() => { b.textContent = label || 'COPY'; }, 1600);
    });
    return b;
  }

  /* ================================================================ crypto + gate */
  const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64e = (u) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  const subtle = () => { if (!window.crypto || !crypto.subtle) throw new Error('secure'); return crypto.subtle; };
  const store = {
    get() { try { return sessionStorage.getItem(STORE_KEY); } catch (e) { return null; } },
    set(v) { try { sessionStorage.setItem(STORE_KEY, v); } catch (e) { /* storage blocked: the gate shows again after a refresh */ } },
    del() { try { sessionStorage.removeItem(STORE_KEY); } catch (e) { /* nothing stored */ } },
  };
  class HttpError extends Error { constructor(status) { super('http ' + status); this.status = status; } }
  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new HttpError(r.status);
    return r.json();
  }
  async function loadEnvelope() {
    // next to the page (GitHub Pages: /animle/data.enc.json), else one level up (local dev layout)
    const dev = /\/dashboard\/web\/?(index\.html)?$/.test(location.pathname);
    for (const u of dev ? ['../data.enc.json', 'data.enc.json'] : ['data.enc.json', '../data.enc.json']) {
      try { return await getJSON(u); } catch (e) { if (!(e instanceof HttpError && e.status === 404)) throw e; }
    }
    throw new Error('missing');
  }
  function checkEnv(env) {
    if (!env || env.v !== 1 || env.kdf !== 'PBKDF2-SHA256' || !Number.isInteger(env.iter) || env.iter < 1000 || env.iter > 5e6
      || typeof env.salt !== 'string' || typeof env.iv !== 'string' || typeof env.ct !== 'string') throw new Error('bad envelope');
  }
  async function decryptWith(env, raw) {
    const k = await subtle().importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, k, b64d(env.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  async function deriveKey(env, pass) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64d(env.salt), iterations: env.iter }, base, 256));
  }

  let ENV = null;
  const setState = (s) => { document.body.dataset.state = s; };

  function gateError(msg) {
    const card = $('#gate-form');
    $('#gate-err').textContent = msg;
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
  }
  function showGate(msg) {
    setState('gate');
    $('#gate-err').textContent = msg || '';
    $('#gate-pass').value = '';
    $('#gate-pass').focus({ preventScroll: true });
  }

  $('#gate-eye').addEventListener('click', (e) => {
    const inp = $('#gate-pass');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-pressed', String(show));
    e.currentTarget.setAttribute('aria-label', show ? 'Hide passphrase' : 'Show passphrase');
    e.currentTarget.textContent = show ? 'HIDE' : 'SHOW';
    inp.focus();
  });

  $('#gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pass = $('#gate-pass').value.trim();
    const go = $('#gate-go');
    $('#gate-err').textContent = '';
    if (!pass) { gateError('Type the passphrase first.'); $('#gate-pass').focus(); return; }
    if (!ENV) {
      try { ENV = await loadEnvelope(); checkEnv(ENV); } catch (err) { ENV = null; gateError('The data file could not be loaded. Reload the page.'); return; }
    }
    go.disabled = true;
    go.textContent = 'OPENING...';
    try {
      const raw = await deriveKey(ENV, pass);
      let data;
      try { data = await decryptWith(ENV, raw); } catch (err) { go.disabled = false; go.textContent = 'UNLOCK'; gateError('That passphrase did not open the console.'); $('#gate-pass').select(); return; }
      store.set(b64e(raw));
      $('#gate-pass').value = '';
      go.disabled = false;
      go.textContent = 'UNLOCK';
      mount(data);
    } catch (err) {
      go.disabled = false;
      go.textContent = 'UNLOCK';
      gateError(/secure/.test(String(err && err.message)) ? 'Unlocking needs a secure (https) page.' : 'Something went wrong. Reload the page and try again.');
    }
  });

  function lock() {
    store.del();
    D = null;
    location.reload();
  }
  $('#lock-btn').addEventListener('click', lock);

  /* ================================================================ drawer */
  const dlg = $('#drawer');
  const drawer = {
    stack: [],
    open(build) { this.stack = [build]; this.render(); if (!dlg.open) dlg.showModal(); },
    push(build) { this.stack.push(build); this.render(); if (!dlg.open) dlg.showModal(); },
    replace(build) { this.stack[this.stack.length - 1] = build; this.render(); },
    back() { if (this.stack.length > 1) { this.stack.pop(); this.render(); } },
    close() { if (dlg.open) dlg.close(); },
    render() {
      const b = this.stack[this.stack.length - 1]();
      $('#drawer-kicker').textContent = b.kicker || '';
      $('#drawer-title').textContent = b.title || '';
      const body = clear($('#drawer-body'));
      add(body, [b.body]);
      body.scrollTop = 0;
      $('#drawer-back').hidden = this.stack.length < 2;
    },
  };
  $('#drawer-close').addEventListener('click', () => drawer.close());
  $('#drawer-back').addEventListener('click', () => { drawer.back(); $('#drawer-close').focus(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) drawer.close(); });
  dlg.addEventListener('close', () => { drawer.stack = []; clear($('#drawer-body')); });

  /* ================================================================ prompt + day drawers */
  const promptOf = (id) => PBY.get(id);
  const sampleBlock = (p) => {
    const rows = TIERS.filter((t) => (p.samples && p.samples[t.id] || []).length);
    if (!rows.length) return h('p', { class: 'note' }, 'No sample answers.');
    return h('div', { class: 'tsamp' }, rows.map((t) => h('div', { class: 'tr', data: { t: t.id } },
      tChip(t.id, t.name + ' ' + t.pts),
      h('div', { class: 'names' }, p.samples[t.id].map((n) => h('span', null, n))))));
  };
  const tierCounts = (p) => h('div', { class: 'tcounts' }, TIERS.map((t) => h('div', { data: { t: t.id } }, h('b', null, fmt(p.tiers[t.id] || 0)), t.name + ' ' + pct(p.tiers[t.id] || 0, p.size) + '%')));

  function promptDrawer(id) {
    return () => {
      const p = promptOf(id);
      if (!p) return { kicker: 'PROMPT', title: id, body: h('p', { class: 'note' }, 'This prompt is not in the data.') };
      const body = h('div');
      body.appendChild(h('section', null,
        h('div', { class: 'chips' }, kWord(p.kind), h('span', { class: 'pill pool-' + p.poolType }, p.poolType + ' pool'), h('span', { class: 'pill src-' + p.source }, p.source), h('span', { class: 'pill' }, fmt(p.size) + ' answers')),
        p.sub ? h('p', { class: 'note' }, p.sub) : null));
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Tier distribution'), tierBar(p.tiers, true), tierCounts(p)));
      const f = p.filter && Object.keys(p.filter).length ? Object.entries(p.filter).map(([k, v]) => h('span', { class: 'chip k' }, k + ' = ' + (typeof v === 'object' ? JSON.stringify(v) : v))) : [h('span', { class: 'chip' }, 'none (whole library)')];
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Filter'), h('div', { class: 'chips' }, f)));
      if (p.missing && p.missing.length) body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Unresolved names'), h('div', { class: 'chips' }, p.missing.map((m) => h('span', { class: 'chip warn' }, m)))));
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Trope list (' + (p.trope || []).length + ')'),
        (p.trope || []).length ? h('div', { class: 'chips' }, p.trope.map((m) => h('span', { class: 'chip trope' }, m))) : h('p', { class: 'note' }, 'None.')));
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Gem list (' + (p.gem || []).length + ')'),
        (p.gem || []).length ? h('div', { class: 'chips' }, p.gem.map((m) => h('span', { class: 'chip gem' }, m))) : h('p', { class: 'note' }, 'None.')));
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Scheduled (' + (p.usedOn || []).length + ')'),
        (p.usedOn || []).length ? h('div', { class: 'chips' }, p.usedOn.map((d) => h('button', { type: 'button', class: 'chip', on: { click: () => drawer.push(dayDrawer(d)) } }, DOWS[dow(d)] + ' ' + fmtDay(d)))) : h('p', { class: 'note' }, 'Not scheduled in this window (reserve).')));
      body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Sample answers per tier'), sampleBlock(p)));
      if (Array.isArray(p.answers)) body.appendChild(answerList(p));
      else body.appendChild(h('section', null, h('h3', { class: 'sub' }, 'Pool rule'), h('p', { class: 'note' }, D.game.poolRule || '')));
      return { kicker: 'PROMPT / ' + p.id, title: p.text, body };
    };
  }

  function answerList(p) {
    const sec = h('section');
    const on = new Set(TIERS.map((t) => t.id));
    let q = '';
    const list = h('ol', { class: 'ans', 'aria-label': 'Answers' });
    const countEl = h('span', { class: 'count' });
    const draw = () => {
      clear(list);
      let n = 0;
      p.answers.forEach(([name, tier, series], i) => {
        if (!on.has(tier)) return;
        if (q && !(name + ' ' + series).toLowerCase().includes(q)) return;
        n++;
        list.appendChild(h('li', null, h('span', { class: 'an' }, String(i + 1)), h('span', { class: 'dot', vars: { '--tc': 'var(--t-' + tier + ')' } }), h('span', null, name, h('span', { class: 'sr' }, ' (' + tierName(tier) + ')')), h('span', { class: 'as' }, series || '')));
      });
      countEl.textContent = n + ' of ' + p.answers.length;
      if (!n) list.appendChild(h('li', null, h('span'), h('span'), h('span', { class: 'mute' }, 'No answers match.'), h('span')));
    };
    const present = TIERS.filter((t) => p.answers.some((a) => a[1] === t.id));
    const chips = h('div', { class: 'chips' }, present.map((t) => {
      const b = h('button', { type: 'button', class: 'btn sm on', 'aria-pressed': 'true', title: 'Toggle ' + t.name }, t.name + ' ' + p.answers.filter((a) => a[1] === t.id).length);
      b.style.background = 'var(--t-' + t.id + ')'; b.style.color = '#000';
      b.addEventListener('click', () => {
        const now = !on.has(t.id);
        if (now) on.add(t.id); else on.delete(t.id);
        b.setAttribute('aria-pressed', String(now));
        b.style.opacity = now ? '1' : '.35';
        draw();
      });
      return b;
    }));
    const search = h('input', { type: 'search', placeholder: 'Filter answers', 'aria-label': 'Filter answers' });
    search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); draw(); });
    sec.appendChild(h('h3', { class: 'sub' }, 'Full answer list (' + p.answers.length + ', in pool order)'));
    sec.appendChild(h('div', { class: 'toolbar' }, h('label', { class: 'fld grow' }, h('span', null, 'Search'), search), countEl));
    sec.appendChild(chips);
    sec.appendChild(list);
    draw();
    return sec;
  }

  function dayDrawer(date) {
    return () => {
      const s = D.schedule.find((x) => x.date === date);
      if (!s) return { kicker: 'DAY', title: date, body: h('p', { class: 'note' }, 'No schedule for this date.') };
      const idx = D.schedule.indexOf(s);
      const body = h('div');
      const badges = [];
      if (s.date === TODAY) badges.push(badge('TODAY', 'today'));
      if (s.pinned) badges.push(badge('PINNED', 'pin'));
      if (s.themed) badges.push(badge('THEMED', 'themed'));
      body.appendChild(h('section', null,
        h('div', { class: 'chips' }, badges, h('span', { class: 'pill' }, 'Dive #' + s.dive), h('span', { class: 'pill' }, 'kinds ' + kindString(s)), ease(s.ease, false)),
        h('p', { class: 'note' }, fmtLong(s.date) + ' (resets at midnight Eastern)')));
      s.ids.forEach((id, i) => {
        const p = promptOf(id);
        const blk = h('div', { class: 'dayblock' });
        if (!p) { blk.appendChild(h('div', { class: 'dbh' }, h('span', { class: 'pi' }, String(i + 1)), h('span'), h('span', { class: 'dbt' }, id + ' (missing from prompts)'))); body.appendChild(blk); return; }
        blk.appendChild(h('div', { class: 'dbh' }, h('span', { class: 'pix mute' }, String(i + 1)), kChip(kindLetter(p)), h('span', { class: 'dbt' }, p.text)));
        if (p.sub) blk.appendChild(h('p', { class: 'dbs' }, p.sub));
        blk.appendChild(h('div', { class: 'dbm' }, h('span', { class: 'pill pool-' + p.poolType }, p.poolType), h('span', { class: 'pill' }, fmt(p.size) + ' answers'), h('span', { class: 'pill src-' + p.source }, p.source), h('span', { class: 'mono mute' }, p.id)));
        blk.appendChild(tierBar(p.tiers));
        blk.appendChild(h('h3', { class: 'sub' }, 'Sample answers'));
        blk.appendChild(sampleBlock(p));
        blk.appendChild(h('div', { class: 'dnav' }, h('button', { type: 'button', class: 'btn sm', on: { click: () => drawer.push(promptDrawer(id)) } }, 'OPEN PROMPT')));
        body.appendChild(blk);
      });
      const prev = D.schedule[idx - 1], next = D.schedule[idx + 1];
      body.appendChild(h('div', { class: 'dnav' },
        h('button', { type: 'button', class: 'btn sm', disabled: !prev, on: { click: () => prev && drawer.replace(dayDrawer(prev.date)) } }, '< PREV DAY'),
        h('button', { type: 'button', class: 'btn sm', disabled: !next, on: { click: () => next && drawer.replace(dayDrawer(next.date)) } }, 'NEXT DAY >')));
      return { kicker: 'DIVE #' + s.dive + ' / ' + DOWS[dow(s.date)], title: fmtDay(s.date) + ', ' + s.date.slice(0, 4), body };
    };
  }
  const kindString = (s) => s.ids.map((id) => (promptOf(id) ? kindLetter(promptOf(id)) : '?')).join('');

  /* ================================================================ shared day/prompt widgets */
  function promptRowBtn(p, i) {
    return h('button', { type: 'button', class: 'prow', on: { click: () => drawer.open(promptDrawer(p.id)) } },
      h('span', { class: 'pi' }, String(i + 1)), kChip(kindLetter(p)),
      h('span', { class: 'pt' }, p.text),
      h('span', { class: 'ps' }, h('span', { class: 'nowrap' }, fmt(p.size)), tierBar(p.tiers)),
      p.sub ? h('span', { class: 'psub' }, p.sub) : null);
  }
  function dayBadges(s) {
    const b = [];
    if (s.date === TODAY) b.push(badge('TODAY', 'today'));
    if (s.pinned) b.push(badge('PIN', 'pin'));
    if (s.themed) b.push(badge('THEME', 'themed'));
    return b;
  }

  /* ================================================================ OVERVIEW */
  function currentDay() {
    const sch = D.schedule;
    if (!sch.length) return { s: null, note: '' };
    const hit = sch.find((x) => x.date === TODAY);
    if (hit) return { s: hit, note: '' };
    if (TODAY < sch[0].date) return { s: sch[0], note: 'Schedule starts ' + fmtDay(sch[0].date) + ' (first day shown)' };
    return { s: sch[sch.length - 1], note: 'Schedule ended ' + fmtDay(sch[sch.length - 1].date) + ' (last day shown)' };
  }
  function viewOverview(el) {
    const c = D.counts, g = D.game, L = D.library;
    el.appendChild(h('div', { class: 'stats' },
      stat('Prompts', fmt(c.prompts), null, 'var(--pink)'),
      stat('Role / Take', fmt(c.role) + ' / ' + fmt(c.take), null, 'var(--cyan)'),
      stat('Authored / Generated', fmt(c.authored) + ' / ' + fmt(c.generated), null, 'var(--gold)'),
      stat('Pools', fmt(c.listPools) + ' / ' + fmt(c.animePools) + ' / ' + fmt(c.charPools), 'list / anime / chars', 'var(--violet)'),
      stat('Answers', fmt(c.answers), 'across all pools', 'var(--orange)'),
      stat('Scheduled days', fmt(c.scheduledDays), D.schedule.length ? D.schedule[0].date + ' to ' + D.schedule[D.schedule.length - 1].date : '', 'var(--pink)'),
      stat('Anime', fmt(L.anime.count), 'in the library', 'var(--cyan)'),
      stat('Characters', fmt(L.characters.count), 'in the library', 'var(--gold)')));

    const cd = currentDay();
    const todayPanel = panel(cd.s && cd.s.date === TODAY ? "Today's dive" : 'Dive', 'cyan');
    if (cd.s) {
      const s = cd.s;
      todayPanel.appendChild(h('div', { class: 'chips' },
        h('span', { class: 'pill' }, 'Dive #' + s.dive), h('span', { class: 'pill' }, DOWS[dow(s.date)] + ' ' + fmtDay(s.date)), dayBadges(s), ease(s.ease)));
      if (cd.note) todayPanel.appendChild(h('p', { class: 'note' }, cd.note));
      todayPanel.appendChild(h('div', { class: 'plist' }, s.ids.map((id, i) => promptOf(id) ? promptRowBtn(promptOf(id), i) : null)));
      todayPanel.lastChild.style.marginTop = '12px';
      todayPanel.appendChild(h('div', { class: 'dnav' }, h('button', { type: 'button', class: 'btn sm', on: { click: () => drawer.open(dayDrawer(s.date)) } }, 'DAY DETAIL')));
    } else todayPanel.appendChild(h('p', { class: 'note' }, 'No schedule data.'));

    const sch = D.schedule;
    const from = cd.s ? sch.indexOf(cd.s) + 1 : 0;
    const nextDays = sch.slice(from, from + 7);
    const nextPanel = panel('Next 7 days', 'violet');
    if (!nextDays.length) nextPanel.appendChild(h('p', { class: 'note' }, 'Nothing further scheduled.'));
    nextPanel.appendChild(h('div', { class: 'wk' }, nextDays.map((s) => h('button', { type: 'button', class: 'wrow', on: { click: () => drawer.open(dayDrawer(s.date)) } },
      h('span', { class: 'wd' }, h('b', null, fmtDay(s.date)), DOWS[dow(s.date)] + ' #' + s.dive),
      h('span', { class: 'wk-k' }, s.ids.map((id) => { const p = promptOf(id); return h('span', { title: p ? p.text : id }, kChip(p ? kindLetter(p) : '?', false)); })),
      h('span', { class: 'wbadges' }, dayBadges(s), ease(s.ease))))));
    nextPanel.appendChild(h('div', { class: 'dnav' }, h('button', { type: 'button', class: 'btn sm', on: { click: () => go('schedule') } }, 'FULL SCHEDULE')));
    el.appendChild(h('div', { class: 'grid g2' }, todayPanel, nextPanel));

    // tiers
    const sums = {};
    TIERS.forEach((t) => { sums[t.id] = 0; });
    D.prompts.forEach((p) => TIERS.forEach((t) => { sums[t.id] += p.tiers[t.id] || 0; }));
    const tot = TIERS.reduce((a, t) => a + sums[t.id], 0);
    const tb = h('tbody');
    TIERS.forEach((t) => tb.appendChild(h('tr', null,
      h('td', null, tChip(t.id)),
      h('td', { class: 'num pix' }, String(t.pts)),
      h('td', null, h('span', { class: 'swatch', vars: { '--tc': 'var(--t-' + t.id + ')' } }), h('span', { class: 'mono' }, t.color)),
      h('td', { class: 'num' }, fmt(sums[t.id])),
      h('td', { class: 'num' }, pct(sums[t.id], tot) + '%'))));
    const tierPanel = panel('Tiers', 'gold',
      h('div', { class: 'twrap', tabindex: '0', role: 'region', 'aria-label': 'Tier table' },
        h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, h('th', null, h('span', null, 'Tier')), h('th', { class: 'num' }, h('span', null, 'Points')), h('th', null, h('span', null, 'Colour')), h('th', { class: 'num' }, h('span', null, 'Answers')), h('th', { class: 'num' }, h('span', null, 'Share')))), tb)),
      h('h3', { class: 'sub' }, 'All pools combined'), tierBar(sums, true));

    // bands
    const bandsTotal = g.maxScore || 700;
    const bandBar = h('div', { class: 'band-bar', role: 'img', 'aria-label': 'Score bands across 0 to ' + bandsTotal });
    const bandList = h('div', { class: 'bands' });
    g.bands.forEach((b, i) => {
      const next = g.bands[i + 1] ? g.bands[i + 1].min : bandsTotal + 1;
      const span = Math.max(next - b.min, 1);
      const col = BAND_COLORS[i % BAND_COLORS.length];
      const seg = h('span', { title: b.name + ' ' + b.range, vars: { '--bc': col } });
      seg.style.flex = Math.min(span, 250) + ' 0 0';
      seg.style.background = col;
      bandBar.appendChild(seg);
      bandList.appendChild(h('div', { class: 'band', vars: { '--bc': col } }, h('span', { class: 'dot' }), h('span', { class: 'bn' }, b.name), h('span', { class: 'br' }, b.range), h('span', { class: 'bv' }, b.verdict)));
    });
    const bandPanel = panel('Score bands', 'pink', bandBar, bandList);

    // config
    const link = (u) => (safeUrl(u) ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u) : String(u || '-'));
    const cfgPanel = panel('Game config', 'orange', kv([
      ['Rounds per dive', fmt(g.rounds)], ['Answer time', g.answerSeconds + ' s'], ['Preview time', g.previewSeconds + ' s'], ['Max score', fmt(g.maxScore)],
      ['Daily reset', g.resetTz], ['Epoch (dive 1)', g.epoch], ['Live site', link(g.url)], ['Mirror', link(g.mirror)], ['Pool rule', g.poolRule]]));

    // checks
    const cs = checkCounts();
    const bad = D.checks.filter((x) => x.status !== 'pass').sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status]);
    const chkPanel = panel('Checks', 'cyan',
      h('div', { class: 'hcounts' }, h('span', { class: 'p' }, cs.pass + ' PASS'), h('span', { class: 'w' }, cs.warn + ' WARN'), h('span', { class: 'f' }, cs.fail + ' FAIL')),
      bad.length ? h('div', { class: 'checks' }, bad.map(checkRow)) : h('p', { class: 'note' }, 'Every check passes.'),
      h('div', { class: 'dnav' }, h('button', { type: 'button', class: 'btn sm', on: { click: () => go('health') } }, 'ALL CHECKS')));
    if (bad.length) chkPanel.children[2].style.marginTop = '12px';

    el.appendChild(h('div', { class: 'grid g2' }, tierPanel, bandPanel));
    el.appendChild(h('div', { class: 'grid g2' }, cfgPanel, chkPanel));
  }

  /* ================================================================ SCHEDULE */
  function viewSchedule(el) {
    const sch = D.schedule;
    const wrap = h('div', { class: 'sch', data: { mode: S.schedMode } });
    const seg = h('span', { class: 'seg segwrap', role: 'group', 'aria-label': 'Schedule layout' });
    const bCal = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': String(S.schedMode === 'cal') }, 'CALENDAR');
    const bList = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': String(S.schedMode === 'list') }, 'LIST');
    const setMode = (m) => { S.schedMode = m; wrap.dataset.mode = m; bCal.setAttribute('aria-pressed', String(m === 'cal')); bList.setAttribute('aria-pressed', String(m === 'list')); };
    bCal.addEventListener('click', () => setMode('cal'));
    bList.addEventListener('click', () => setMode('list'));
    seg.append(bCal, bList);
    const todayBtn = h('button', { type: 'button', class: 'btn sm', on: { click: () => {
      const vis = [...wrap.querySelectorAll('[data-today="1"]')].find((n) => n.offsetParent !== null);
      if (!vis) return;
      vis.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      const f = vis.matches('button') ? vis : vis.querySelector('button');
      if (f) f.focus({ preventScroll: true });
    } } }, 'JUMP TO TODAY');
    const head = panel('Schedule', 'violet',
      h('div', { class: 'toolbar' }, seg, todayBtn,
        h('div', { class: 'legend' }, h('span', null, kChip('R', true), 'role'), h('span', null, kChip('T', true), 'take'), h('span', null, badge('PIN', 'pin'), 'played, never changes'), h('span', null, badge('THEME', 'themed'), 'themed day'), h('span', null, h('span', { class: 'ease' }, h('span', { class: 'et' }, h('span', { class: 'ef', vars: { '--w': '70%' } }))), 'ease (bigger pools)'))),
      h('p', { class: 'note' }, sch.length + ' days. Click a day for the full prompts and sample answers.'));
    wrap.appendChild(head);

    const grid = h('div', { class: 'cal' });
    const hd = h('div', { class: 'calhead', 'aria-hidden': 'true' }, DOWS.map((d) => h('span', null, d)));
    if (sch.length) for (let i = 0; i < dow(sch[0].date); i++) grid.appendChild(h('div', { class: 'cell blank', 'aria-hidden': 'true' }));
    sch.forEach((s, i) => {
      const dnum = Number(s.date.slice(8));
      const lab = i === 0 || dnum === 1 ? fmtDay(s.date) : String(dnum);
      const ks = kindString(s);
      grid.appendChild(h('button', {
        type: 'button', class: 'cell', data: { today: s.date === TODAY ? '1' : '0', pinned: s.pinned ? '1' : '0' },
        'aria-label': 'Dive ' + s.dive + ', ' + DOWS[dow(s.date)] + ' ' + fmtDay(s.date) + ', prompts ' + ks.split('').join(' ') + (s.pinned ? ', pinned' : '') + (s.themed ? ', themed' : '') + (s.date === TODAY ? ', today' : '') + ', ease ' + s.ease,
        on: { click: () => drawer.open(dayDrawer(s.date)) },
      },
      h('span', { class: 'ct' }, h('span', { class: 'cd' }, lab), h('span', { class: 'cn' }, '#' + s.dive)),
      h('span', { class: 'cc' }, s.ids.map((id) => { const p = promptOf(id); return h('span', { class: 'kc sm ' + (p ? kindLetter(p) : 'T'), title: p ? p.text : id }, p ? kindLetter(p) : '?'); })),
      h('span', { class: 'cb' }, dayBadges(s)),
      ease(s.ease, true)));
    });

    const list = h('div', { class: 'list' }, sch.map((s) => h('article', { class: 'dcard', data: { today: s.date === TODAY ? '1' : '0' } },
      h('button', { type: 'button', class: 'dh', on: { click: () => drawer.open(dayDrawer(s.date)) }, 'aria-label': 'Open day ' + fmtDay(s.date) },
        h('span', { class: 'dd' }, DOWS[dow(s.date)] + ' ' + fmtDay(s.date), h('small', null, 'DIVE #' + s.dive)),
        h('span', { class: 'db' }, dayBadges(s)),
        h('span', { class: 'de' }, ease(s.ease, true))),
      h('ol', null, s.ids.map((id, i) => { const p = promptOf(id); return h('li', null, h('span', { class: 'i' }, String(i + 1)), kChip(p ? kindLetter(p) : '?'), h('span', null, p ? p.text : id)); })))));
    wrap.append(hd, grid, list);
    el.appendChild(wrap);
  }

  /* ================================================================ PROMPTS */
  const SIZE_BUCKETS = { small: [0, 20], mid: [20, 100], big: [100, 1000], huge: [1000, Infinity] };
  const rareShare = (p) => pct((p.tiers.super || 0) + (p.tiers.ultra || 0), p.size);
  const SORTS = {
    text: (a, b) => a.text.localeCompare(b.text),
    kind: (a, b) => a.kind.localeCompare(b.kind) || a.text.localeCompare(b.text),
    pool: (a, b) => a.poolType.localeCompare(b.poolType) || a.text.localeCompare(b.text),
    source: (a, b) => a.source.localeCompare(b.source) || a.text.localeCompare(b.text),
    size: (a, b) => a.size - b.size || a.text.localeCompare(b.text),
    rare: (a, b) => rareShare(a) - rareShare(b) || a.text.localeCompare(b.text),
    used: (a, b) => a.usedOn.length - b.usedOn.length || a.text.localeCompare(b.text),
  };
  function viewPrompts(el) {
    const tbody = h('tbody');
    const count = h('span', { class: 'count', role: 'status', 'aria-live': 'polite' });
    const heads = [
      ['text', 'Prompt', ''], ['kind', 'Kind', ''], ['pool', 'Pool', 'hide-sm'], ['source', 'Source', 'hide-sm'], ['size', 'Size', 'num'],
      ['rare', 'Tiers', ''], ['used', 'Used', 'num'], [null, 'Dates', 'hide-sm'],
    ];
    const ths = heads.map(([key, label, cls]) => {
      if (!key) return h('th', { class: cls, scope: 'col' }, h('span', null, label));
      const b = h('button', { type: 'button', title: key === 'rare' ? 'Sort by share of super and ultra rare answers' : 'Sort by ' + label.toLowerCase() }, label);
      b.addEventListener('click', () => {
        S.psort = S.psort.key === key ? { key, dir: -S.psort.dir } : { key, dir: key === 'text' || key === 'kind' || key === 'pool' || key === 'source' ? 1 : -1 };
        draw();
      });
      return h('th', { class: cls, scope: 'col', data: { key } }, b);
    });
    const draw = () => {
      ths.forEach((th) => { if (!th.dataset.key) return; if (th.dataset.key === S.psort.key) th.setAttribute('aria-sort', S.psort.dir > 0 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort'); });
      const q = S.pq.trim().toLowerCase();
      const rows = D.prompts.filter((p) => {
        if (S.pkind && p.kind !== S.pkind) return false;
        if (S.ppool && p.poolType !== S.ppool) return false;
        if (S.psrc && p.source !== S.psrc) return false;
        if (S.psize) { const [lo, hi] = SIZE_BUCKETS[S.psize]; if (p.size < lo || p.size >= hi) return false; }
        if (S.pused === 'yes' && !p.usedOn.length) return false;
        if (S.pused === 'no' && p.usedOn.length) return false;
        if (q && !(p.id + ' ' + p.text + ' ' + p.sub + ' ' + p.trope.join(' ') + ' ' + p.gem.join(' ')).toLowerCase().includes(q)) return false;
        return true;
      });
      const fn = SORTS[S.psort.key] || SORTS.text;
      rows.sort((a, b) => fn(a, b) * S.psort.dir);
      clear(tbody);
      rows.forEach((p) => {
        const dates = p.usedOn.slice(0, 3).map(shortMD).join(', ') + (p.usedOn.length > 3 ? ' +' + (p.usedOn.length - 3) : '');
        const tr = h('tr', { class: 'click' },
          h('td', null, h('button', { type: 'button', class: 'linklike' }, p.text), h('span', { class: 'cell-sub' }, p.id)),
          h('td', null, kWord(p.kind)),
          h('td', { class: 'hide-sm' }, h('span', { class: 'pill pool-' + p.poolType }, p.poolType)),
          h('td', { class: 'hide-sm' }, h('span', { class: 'pill src-' + p.source }, p.source)),
          h('td', { class: 'num' }, fmt(p.size)),
          h('td', null, tierBar(p.tiers)),
          h('td', { class: 'num' }, String(p.usedOn.length)),
          h('td', { class: 'hide-sm mono nowrap', title: p.usedOn.join(', ') }, dates || '-'));
        tr.addEventListener('click', () => drawer.open(promptDrawer(p.id)));
        tbody.appendChild(tr);
      });
      if (!rows.length) tbody.appendChild(h('tr', null, h('td', { colspan: '8' }, h('div', { class: 'empty' }, 'NO PROMPTS MATCH'))));
      count.textContent = rows.length + ' of ' + D.prompts.length + ' prompts';
    };
    const search = h('input', { type: 'search', placeholder: 'id, text, trope, gem', 'aria-label': 'Search prompts', value: S.pq });
    search.addEventListener('input', () => { S.pq = search.value; draw(); });
    const sel = (label, key, opts) => select(label, [['', 'All']].concat(opts), S[key], (v) => { S[key] = v; draw(); });
    const reset = h('button', { type: 'button', class: 'btn sm', on: { click: () => {
      Object.assign(S, { pq: '', pkind: '', ppool: '', psrc: '', psize: '', pused: '' });
      search.value = '';
      el.querySelectorAll('select').forEach((s) => { s.value = ''; });
      draw();
    } } }, 'RESET');
    el.appendChild(panel('Prompts', 'pink',
      h('div', { class: 'toolbar' },
        h('label', { class: 'fld grow' }, h('span', null, 'Search'), search),
        sel('Kind', 'pkind', [['role', 'Role'], ['take', 'Take']]),
        sel('Pool', 'ppool', [['list', 'List'], ['anime', 'Anime'], ['chars', 'Chars']]),
        sel('Source', 'psrc', [['authored', 'Authored'], ['generated', 'Generated']]),
        sel('Size', 'psize', [['small', 'Under 20'], ['mid', '20 to 99'], ['big', '100 to 999'], ['huge', '1000 and up']]),
        sel('Scheduled', 'pused', [['yes', 'In window'], ['no', 'Reserve']]),
        reset, count),
      h('div', { class: 'twrap', tabindex: '0', role: 'region', 'aria-label': 'Prompts table, scrollable' },
        h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ths)), tbody))));
    draw();
  }

  /* ================================================================ DATA */
  function viewData(el) {
    const L = D.library, A = L.anime, C = L.characters;
    el.appendChild(h('div', { class: 'stats' },
      stat('Anime', fmt(A.count), null, 'var(--cyan)'),
      stat('Characters', fmt(C.count), null, 'var(--gold)'),
      stat('Fetched', L.fetched || '-', null, 'var(--violet)'),
      stat('Generated', D.generatedAt ? new Date(D.generatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '-', D.generatedAt ? ago(D.generatedAt) : '', 'var(--pink)')));
    el.appendChild(h('div', { class: 'grid g3' },
      panel('Formats', 'cyan', bars(Object.entries(A.formats).sort((a, b) => b[1] - a[1]), 'var(--cyan)')),
      panel('Decades', 'violet', bars(Object.entries(A.decades).sort((a, b) => a[0].localeCompare(b[0])), 'var(--violet)')),
      panel('Source', 'orange', h('p', { class: 'note' }, L.source || ''), kv([['Fetched', L.fetched || '-'], ['Anime', fmt(A.count)], ['Characters', fmt(C.count)]]))));
    el.appendChild(h('div', { class: 'grid g2' },
      panel('Top genres', 'pink', bars(A.topGenres, 'var(--pink)')),
      panel('Top tags', 'gold', bars(A.topTags, 'var(--gold)'))));
    const maxU = Math.max(1, ...A.mostPopular.map((x) => x.users));
    const popRows = h('tbody', null, A.mostPopular.map((x, i) => h('tr', null, h('td', null, h('span', { class: 'rank' }, String(i + 1))), h('td', null, x.title), h('td', { class: 'num pix' }, String(x.year || '-')), h('td', { class: 'num' }, fmt(x.users)))));
    const deepRows = h('tbody', null, A.deepest.map((x) => h('tr', null, h('td', null, h('span', { class: 'rank' }, '#' + fmt(x.rank))), h('td', null, x.title), h('td', { class: 'num' }, fmt(x.users)))));
    const loved = h('tbody', null, C.mostLoved.map((x, i) => h('tr', null, h('td', null, h('span', { class: 'rank' }, String(i + 1))), h('td', null, x.name, h('span', { class: 'cell-sub' }, x.series)), h('td', { class: 'num' }, fmt(x.favourites)))));
    const tw = (cap, head, body) => h('div', { class: 'twrap', tabindex: '0', role: 'region', 'aria-label': cap }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, head.map(([l, c]) => h('th', { class: c || '', scope: 'col' }, h('span', null, l))))), body));
    el.appendChild(h('div', { class: 'grid g2' },
      panel('Most popular titles', 'cyan', tw('Most popular titles', [['#'], ['Title'], ['Year', 'num'], ['Users', 'num']], popRows), h('h3', { class: 'sub' }, 'Deepest cuts in the pool'), tw('Deepest titles', [['Rank'], ['Title'], ['Users', 'num']], deepRows)),
      panel('Most loved characters', 'gold', tw('Most loved characters', [['#'], ['Character'], ['Favourites', 'num']], loved))));
    void maxU;
  }

  /* ================================================================ HEALTH */
  function checkCounts() {
    const r = { pass: 0, warn: 0, fail: 0 };
    D.checks.forEach((c) => { r[c.status] = (r[c.status] || 0) + 1; });
    return r;
  }
  const overall = () => { const c = checkCounts(); return c.fail ? 'fail' : c.warn ? 'warn' : 'pass'; };
  const SYMBOL = { pass: '✓', warn: '!', fail: '✕' };
  function checkRow(c) {
    return h('div', { class: 'check', data: { status: c.status } },
      h('span', { class: 'sbadge', data: { status: c.status } }, c.status.toUpperCase()),
      h('div', null, h('div', { class: 'cn' }, c.name), h('div', { class: 'cdt' }, c.detail)));
  }
  function viewHealth(el) {
    const c = checkCounts(), o = overall();
    const title = { pass: 'All checks pass', warn: 'Passing with warnings', fail: 'Failing checks' }[o];
    const desc = { pass: 'Nothing needs attention.', warn: c.warn + ' warning' + (c.warn === 1 ? '' : 's') + ' to look at, nothing blocking.', fail: c.fail + ' failing check' + (c.fail === 1 ? '' : 's') + ' to fix before the next deploy.' }[o];
    el.appendChild(panel('Overall status', o === 'pass' ? 'cyan' : o === 'warn' ? 'gold' : 'pink',
      h('div', { class: 'hbig', data: { status: o } }, h('span', { class: 'hs', 'aria-hidden': 'true' }, SYMBOL[o]), h('div', { class: 'ht' }, title), h('div', { class: 'hd' }, desc)),
      h('div', { class: 'hcounts' }, h('span', { class: 'p' }, c.pass + ' PASS'), h('span', { class: 'w' }, c.warn + ' WARN'), h('span', { class: 'f' }, c.fail + ' FAIL'), h('span', { class: 'mute' }, D.generatedAt ? 'checked ' + ago(D.generatedAt) : ''))));
    el.lastChild.style.marginBottom = '18px';
    const sorted = D.checks.map((x, i) => [x, i]).sort((a, b) => SEVERITY[a[0].status] - SEVERITY[b[0].status] || a[1] - b[1]).map((x) => x[0]);
    el.appendChild(h('div', { class: 'checks' }, sorted.map(checkRow)));
  }

  /* ================================================================ OPS */
  function parseCmd(raw) {
    let cmd = raw, desc = '';
    const i = raw.indexOf(' (');
    if (i > 0) { cmd = raw.slice(0, i); desc = raw.slice(i + 2).replace(/\)/, ''); }
    cmd = cmd.replace(/,\s*then in (\S+?):\s*/g, '\ncd $1 && ').replace(/,\s*then\s+/g, '\n');
    return { cmd, desc };
  }
  function viewOps(el) {
    const I = D.infra;
    el.appendChild(h('div', { class: 'callout' }, I.note));
    el.appendChild(panel('Hosting', 'cyan', h('div', { class: 'cards' }, I.hosting.map((x) => h('div', { class: 'card' }, h('div', { class: 'cn' }, x.name), h('div', { class: 'cw' }, x.where))))));
    el.lastChild.style.marginBottom = '18px';
    const cmds = I.pipeline.map(([n, raw]) => ({ n, ...parseCmd(raw) }));
    const steps = h('div', { class: 'steps' }, cmds.map((c) => h('div', { class: 'step' },
      h('div', { class: 'sn' }, c.n),
      h('div', { class: 'cmd' }, h('pre', { tabindex: '0' }, c.cmd), copyBtn(() => c.cmd)),
      c.desc ? h('div', { class: 'sd' }, c.desc) : null)));
    el.appendChild(panel('Pipeline', 'violet',
      h('div', { class: 'toolbar' }, h('p', { class: 'note' }, 'Run from the project root, in order.'), copyBtn(() => cmds.map((c) => c.cmd).join('\n'), 'COPY ALL')), steps));
    el.lastChild.style.marginBottom = '18px';
    const rows = h('tbody', null, I.files.map(([f, d]) => h('tr', null, h('td', { class: 'mono' }, f), h('td', null, d))));
    const steps2 = I.addPrompt.split(/(?<=\.)\s+/).filter(Boolean);
    el.appendChild(h('div', { class: 'grid g2' },
      panel('File map', 'gold', h('div', { class: 'twrap', tabindex: '0', role: 'region', 'aria-label': 'File map' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, h('span', null, 'Path')), h('th', { scope: 'col' }, h('span', null, 'What it holds')))), rows))),
      panel('How to add a prompt', 'pink', h('ol', { class: 'howto' }, steps2.map((s) => h('li', null, s))))));
    el.appendChild(h('footer', { class: 'foot' }, 'DATA v' + D.v + (D.generatedAt ? ' / BUILT ' + new Date(D.generatedAt).toLocaleString() : '')));
  }

  /* ================================================================ tabs + mount */
  const VIEWS = { overview: viewOverview, schedule: viewSchedule, prompts: viewPrompts, data: viewData, health: viewHealth, ops: viewOps };
  function go(tab) { if (location.hash !== '#' + tab) location.hash = '#' + tab; else show(tab); }
  function show(tab, focus) {
    if (!TABS.includes(tab)) tab = 'overview';
    for (const t of TABS) {
      const b = $('#t-' + t), p = $('#p-' + t), on = t === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      p.hidden = !on;
    }
    if (D && !built[tab]) { built[tab] = true; VIEWS[tab]($('#p-' + tab)); }
    $('#t-' + tab).scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) $('#t-' + tab).focus();
  }
  const tabFromHash = () => (location.hash || '').replace(/^#/, '');
  window.addEventListener('hashchange', () => { if (D) show(tabFromHash()); });
  $('.tabs-in').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) go(b.dataset.tab); });
  $('.tabs-in').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(document.activeElement && document.activeElement.dataset.tab);
    if (i < 0) return;
    let n = null;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TABS.length - 1;
    if (n == null) return;
    e.preventDefault();
    go(TABS[n]);
    $('#t-' + TABS[n]).focus();
  });
  $('#health-chip').addEventListener('click', () => go('health'));

  function mount(data) {
    D = data;
    TIERS = (D.game && Array.isArray(D.game.tiers) && D.game.tiers.length ? D.game.tiers : TIER_FALLBACK).map((t) => ({ id: String(t.id), name: String(t.name), pts: t.pts, color: String(t.color) }));
    TIER_BY = Object.fromEntries(TIERS.map((t) => [t.id, t]));
    TIERS.forEach((t) => { if (/^#[0-9a-f]{3,8}$/i.test(t.color)) document.documentElement.style.setProperty('--t-' + t.id, t.color); });
    PBY = new Map(D.prompts.map((p) => [p.id, p]));
    TODAY = etDate();
    for (const k of Object.keys(built)) delete built[k];
    TABS.forEach((t) => clear($('#p-' + t)));
    const o = overall(), c = checkCounts();
    const chip = $('#health-chip');
    chip.dataset.status = o;
    chip.textContent = o === 'pass' ? 'HEALTH OK' : o === 'warn' ? c.warn + ' WARN' : c.fail + ' FAIL';
    chip.setAttribute('aria-label', 'Health: ' + chip.textContent + '. Open health tab');
    const tc = $('#health-count');
    tc.hidden = o === 'pass';
    tc.dataset.status = o;
    tc.textContent = String(c.fail + c.warn);
    $('#built').textContent = D.generatedAt ? 'BUILT ' + ago(D.generatedAt).toUpperCase() : '';
    $('#built').title = D.generatedAt ? new Date(D.generatedAt).toLocaleString() : '';
    $('#plain-flag').hidden = !PLAIN;
    $('#lock-btn').hidden = PLAIN;
    setState('app');
    show(tabFromHash());
  }

  /* ================================================================ boot */
  async function boot() {
    try {
      if (PLAIN) { mount(await getJSON('../data.json')); return; }
      ENV = await loadEnvelope();
      checkEnv(ENV);
    } catch (e) {
      setState('gate');
      $('#gate-err').textContent = PLAIN ? 'Could not load ../data.json.' : 'The data file could not be loaded. Reload the page.';
      return;
    }
    const saved = store.get();
    if (saved) {
      try { mount(await decryptWith(ENV, b64d(saved))); return; } catch (e) { store.del(); }
    }
    showGate('');
  }
  boot();
})();
