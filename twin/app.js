import { loadSounds, play, soundOn, setSound } from './sfx.js';
import { heroRings, confetti, revealOnScroll, countUp } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Where the server lives. Empty in config.js means: same place as this page.
const API = (window.TWIN_API || new URL('.', location.href).href).replace(/\/$/, '');

const state = { config: null, me: null, tab: 'twin', chat: null, unread: new Set(), celebrated: false, ws: null };

async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(API + path, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: r.status });
  return data;
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 3200);
  if (bad) play('error');
}

// ───────── shared bits ─────────
function avatar(u) {
  return u.avatar
    ? `<div class="avatar"><img src="${esc(u.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>`
    : `<div class="avatar hue${(u.name.codePointAt(0) || 0) % 4}">${esc([...u.name][0] || '?').toUpperCase()}</div>`;
}
const pct = (score) => Math.round(score * 100);
const chips = (list, cls = '') => list.map((x) => `<span class="chip ${cls}">${esc(x)}</span>`).join('');

function matchCard(m, kind) {
  const meta = [m.where, m.country, m.isDemo ? 'demo profile' : ''].filter(Boolean).join(' · ');
  const shared = m.sharedArtists.length
    ? `<p class="fine">You both play</p><div class="chips">${chips(m.sharedArtists.map((a) => a.name))}</div>`
    : `<p class="fine">Shared genres</p><div class="chips">${chips(m.sharedGenres)}</div>`;
  return `<article class="match pop">
    ${avatar(m)}
    <div class="grow"><h3>${esc(m.name)}</h3><p class="fine">${esc(meta)}</p>${shared}</div>
    <div class="score"><span class="n" data-count="${pct(m.score)}">0</span><span class="u">% match</span></div>
    <button class="btn primary small" type="button" data-chat="${esc(m.id)}" data-kind="${kind}">Say hi</button>
  </article>`;
}

function mount(panel, html) {
  panel.innerHTML = html;
  $$('.pop', panel).forEach((el, i) => el.style.setProperty('--i', i));
  $$('[data-count]', panel).forEach((el) => countUp(el, Number(el.dataset.count)));
}
const empty = (title, body, extra = '') => `<div class="empty pop"><h2>${title}</h2><p class="lede">${body}</p>${extra}</div>`;

// ───────── panels ─────────
async function renderTwin() {
  const panel = $('#panel-twin');
  const { hasCard, matches } = await api('/api/matches/twin');
  if (!hasCard) {
    return mount(panel, empty('Add your Audio Twin card', 'Copy it from your Wrapped.', '<button class="btn primary" type="button" data-goto="details">Add twin card</button>'));
  }
  if (!matches.length) {
    return mount(panel, empty('No twin here yet', 'They will show up here when they join.', '<button class="btn primary" type="button" id="shareBtn">Copy invite link</button> <button class="btn ghost" type="button" data-goto="taste">See taste matches</button>'));
  }
  const [top, ...rest] = matches;
  const verdict = top.mutual
    ? 'Mutual match.'
    : `Likely twin. ${top.hits} of 5 details fit.`;
  mount(panel, `
    <div class="twin-reveal ${top.mutual ? 'mutual' : ''}">
      <div class="twin-art pop"><div class="orb a">${avatar({ name: state.me.name, avatar: state.me.avatar })}</div><div class="orb b">${avatar(top)}</div></div>
      <div class="pop">
        <p class="kicker">${top.mutual ? 'Twin found' : 'Possible twin'}</p>
        <h2>${esc(top.name)}<small>${esc([top.city, top.country].filter(Boolean).join(', '))}</small></h2>
        <p class="lede">${esc(verdict)}</p>
        <div class="chips">${chips(top.sharedArtists.map((a) => a.name))}${chips(top.sharedGenres, 'alt')}</div>
        <div class="cta-row">
          <button class="btn primary" type="button" data-chat="${esc(top.id)}" data-kind="twin">Open chat</button>
          <div class="score inline"><span class="n" data-count="${pct(top.score)}">0</span><span class="u">% taste overlap</span></div>
        </div>
      </div>
    </div>
    ${rest.length ? `<h3 class="sub">Others who fit your card</h3><div class="list">${rest.map((m) => matchCard(m, 'twin')).join('')}</div>` : ''}`);
  if (!state.celebrated) {
    state.celebrated = true;
    play(top.mutual ? 'twinMutual' : 'twinLikely');
    if (top.mutual) confetti($('#confetti'));
  }
}

async function renderTaste() {
  const { matches } = await api('/api/matches/taste');
  mount($('#panel-taste'), matches.length
    ? `<p class="lede panel-intro">People who listen like you.</p><div class="list">${matches.map((m) => matchCard(m, 'taste')).join('')}</div>`
    : empty('Nobody close enough yet', 'Matches appear as people join.', '<button class="btn primary" type="button" id="shareBtn">Copy invite link</button>'));
}

async function renderLocal() {
  const panel = $('#panel-local');
  const radius = panel.dataset.radius || '25';
  const { optedIn, matches } = await api('/api/matches/local?radius=' + radius);
  const controls = `<div class="card local-bar pop">
      <label class="switch"><input id="localToggle" type="checkbox" ${optedIn ? 'checked' : ''}><span></span> Show me to people nearby</label>
      ${optedIn ? `<button id="geoBtn" class="btn ghost small" type="button">${state.me.hasLocation ? 'Update my location' : 'Use my location'}</button>
      <label class="inline">Within <select id="radiusSel">${[10, 25, 50, 100].map((r) => `<option ${String(r) === radius ? 'selected' : ''}>${r}</option>`).join('')}</select> km</label>` : ''}
      <p class="fine">Others only see a rough distance.</p>
    </div>`;
  const body = !optedIn ? ''
    : matches.length ? `<div class="list">${matches.map((m) => matchCard(m, 'local')).join('')}</div>`
    : empty('Quiet around here', 'Try a wider radius.', '<button class="btn primary" type="button" id="shareBtn">Copy invite link</button>');
  mount(panel, controls + body);
}

async function renderChats() {
  const { conversations } = await api('/api/conversations');
  mount($('#panel-chats'), conversations.length
    ? `<div class="list">${conversations.map((c) => `
        <button class="match convo pop ${state.unread.has(c.id) ? 'unread' : ''}" type="button" data-open="${esc(c.id)}" data-name="${esc(c.with.name)}" data-uid="${esc(c.with.id)}" data-kind="${esc(c.kind)}" data-avatar="${esc(c.with.avatar || '')}">
          ${avatar(c.with)}
          <div class="grow"><h3>${esc(c.with.name)} <span class="chip alt">${esc(c.kind)}</span></h3>
          <p class="fine">${c.last ? esc((c.last.body.length > 80 ? c.last.body.slice(0, 80) + '…' : c.last.body)) : 'No messages yet. Say hi.'}</p></div>
        </button>`).join('')}</div>`
    : empty('No chats yet', 'Say hi to a match.', '<button class="btn primary" type="button" data-goto="taste">Find people</button>'));
}

const renderers = { twin: renderTwin, taste: renderTaste, local: renderLocal, chats: renderChats, details: async () => {} };

async function showTab(tab, { silent = false } = {}) {
  if (!state.me.profile && tab !== 'details') { tab = 'details'; toast('Fill in your details first.'); }
  state.tab = tab;
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== 'panel-' + tab; });
  if (!silent) play('tab');
  if ($('#app').getBoundingClientRect().top < 0) scrollTo({ top: 0 });
  try { await renderers[tab](); } catch (e) { toast(e.message, true); }
}

// ───────── forms ─────────
function fillSelects() {
  for (const sel of $$('select[name=zodiac]')) sel.innerHTML = '<option value="">Choose</option>' + state.config.zodiac.map((z) => `<option>${z}</option>`).join('');
  for (const sel of $$('select[name=listenTime]')) sel.innerHTML = '<option value="">Choose</option>' + state.config.listenTimes.map((t) => `<option value="${t}">${cap(t)}</option>`).join('');
}
function fillForm(form, data) {
  if (!data) return;
  for (const [k, v] of Object.entries(data)) {
    const el = form.elements[k];
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
  }
}
const formData = (form) => {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
  return o;
};

async function saveProfile(e) {
  e.preventDefault();
  try {
    await api('/api/me/profile', { method: 'PUT', body: formData(e.target) });
    state.me = await api('/api/me');
    paintHead();
    play('saved');
    toast('Saved.');
  } catch (err) { toast(err.message, true); }
}
async function saveCard(e) {
  e.preventDefault();
  try {
    await api('/api/me/twin-card', { method: 'PUT', body: formData(e.target) });
    state.me = await api('/api/me');
    state.celebrated = false;
    play('saved');
    if (state.me.profile) showTab('twin', { silent: true }); else toast('Twin card saved. Now fill in the part about you.');
  } catch (err) { toast(err.message, true); }
}

// ───────── guided setup: one question at a time, account made at the end ─────────
const SIGNS = [['Capricorn', 1, 19], ['Aquarius', 2, 18], ['Pisces', 3, 20], ['Aries', 4, 19], ['Taurus', 5, 20], ['Gemini', 6, 20], ['Cancer', 7, 22], ['Leo', 8, 22], ['Virgo', 9, 22], ['Libra', 10, 22], ['Scorpio', 11, 21], ['Sagittarius', 12, 21], ['Capricorn', 12, 31]];
function fromBirthday(v) {
  const [y, m, d] = String(v).split('-').map(Number);
  if (!y || !m || !d) return null;
  const t = new Date();
  let age = t.getFullYear() - y;
  if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) age--;
  return { age, zodiac: SIGNS.find(([, mm, dd]) => m < mm || (m === mm && d <= dd))[0] };
}
function guessPlace() {
  let city = '';
  try { city = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '); } catch { /* no guess */ }
  if (/^(UTC|GMT|Etc)/i.test(city)) city = '';
  return { city, country: ((navigator.language || '').split('-')[1] || '').toUpperCase().slice(0, 2) };
}
const YEARS = Array.from({ length: new Date().getFullYear() - 2007 }, (_, i) => new Date().getFullYear() - i);
const picks = (key, options, value, cls = '') => `<div class="wz-grid ${cls}">${options.map(([v, label]) => `<button type="button" class="pick ${cls === 'years' ? '' : 'big'} ${String(value) === String(v) ? 'on' : ''}" data-pick="${key}" data-value="${esc(v)}">${esc(label)}</button>`).join('')}</div>`;
const field = (attrs, value) => `<input id="wzInput" ${attrs} value="${esc(value ?? '')}">`;

// A drawing of what the Audio Twin card tells you, with the detail being asked for lit up.
const CARD_ROWS = [['age', 'Age'], ['city', 'City'], ['zodiac', 'Star sign'], ['listenTime', 'Listens'], ['joinedYear', 'Joined Spotify'], ['song', 'A song of theirs']];
function cardArt(c, hot) {
  return `<figure class="card-art" aria-hidden="true">
    <figcaption>Your Audio Twin</figcaption>
    ${CARD_ROWS.map(([k, label]) => `<div class="${k === hot ? 'hot' : ''}"><span>${label}</span><b>${c[k] ? esc(k === 'listenTime' ? cap(c[k]) : c[k]) : k === hot ? 'this one' : '···'}</b></div>`).join('')}
    <small>A sketch, not the real slide. Yours shows these six things.</small>
  </figure>`;
}
const withArt = (c, hot, inner) => `<div class="wz-split">${cardArt(c, hot)}<div>${inner}</div></div>`;

function wizardSteps(d) {
  const signs = state.config.zodiac.map((z) => [z, z]);
  const times = state.config.listenTimes.map((t) => [t, cap(t)]);
  const years = YEARS.map((y) => [y, y]);
  const steps = [
    { title: 'Pick a name', hint: 'You log in with it, and people see it.',
      body: () => field('maxlength="24" autocomplete="username" placeholder="Name"', d.name),
      read: async (v) => { const r = await api('/api/name-available?name=' + encodeURIComponent(v)); if (!r.ok) return r.error; d.name = v; } },
    { title: 'When is your birthday?', hint: 'Gives us your age and star sign. The date is not saved.',
      body: () => field(`type="date" max="${new Date().toISOString().slice(0, 10)}"`, d.birthday),
      read: (v) => { const b = fromBirthday(v); if (!b || b.age < 0 || b.age > 110) return 'Pick your birthday.'; Object.assign(d, { birthday: v }, b); } },
    { title: 'Where do you live?', hint: 'City only.',
      body: () => field('maxlength="80" autocomplete="address-level2" placeholder="City"', d.city),
      read: (v) => { if (!v) return 'Type your city.'; d.city = v; } },
    { title: 'What year did you join Spotify?', hint: 'Your twin’s card shows this, so try to get it right. Tip: search your email for your oldest Spotify message.',
      body: () => picks('joinedYear', years, d.joinedYear, 'years'), read: () => { if (!d.joinedYear) return 'Pick a year.'; } },
    { title: 'When do you mostly listen?', hint: '',
      body: () => picks('listenTime', times, d.listenTime), read: () => { if (!d.listenTime) return 'Pick one.'; } },
    { title: 'Your top artists', hint: 'From the Top Artists slide in your Wrapped. Start typing and pick from the list.',
      body: () => `<div class="wz-stack">${[0, 1, 2, 3, 4].map((n) => `<input ${n ? '' : 'id="wzInput"'} data-artist="${n}" data-suggest="artist" autocomplete="off" maxlength="60" placeholder="Artist ${n + 1}" value="${esc(d.artists[n] || '')}">`).join('')}</div>`,
      read: () => { d.artists = $$('[data-artist]').map((el) => el.value.trim()); if (!d.artists.some(Boolean)) return 'Add at least one artist.'; } },
    { title: 'Got an Audio Twin?', hint: '',
      body: () => `<ol class="how"><li>Open Spotify on your phone.</li><li>Open your 2026 Wrapped.</li><li>Swipe to the slide called <b>Audio Twin</b>.</li><li>Screenshot it, so you can copy from it next.</li></ol>${picks('hasCard', [['yes', 'I have it'], ['no', 'No twin this year']], d.hasCard)}`,
      read: () => { if (!d.hasCard) return 'Pick one.'; } },
  ];
  if (d.hasCard === 'yes') {
    const c = d.card;
    steps.push(
      { title: 'How old is your twin?', hint: 'The age on the card.',
        body: () => withArt(c, 'age', field('type="number" min="18" max="110" inputmode="numeric" placeholder="Age"', c.age)),
        read: (v) => { const n = Number(v); if (!(n >= 18 && n <= 110)) return 'Type the age on the card.'; c.age = n; } },
      { title: 'Which city are they in?', hint: 'City only, as the card spells it.',
        body: () => withArt(c, 'city', field('maxlength="80" placeholder="City"', c.city)),
        read: (v) => { if (!v) return 'Type the city on the card.'; c.city = v; } },
      { title: 'Their star sign?', hint: '',
        body: () => withArt(c, 'zodiac', picks('card.zodiac', signs, c.zodiac, 'signs')), read: () => { if (!c.zodiac) return 'Pick one.'; } },
      { title: 'When do they listen?', hint: 'Pick the closest to what the card says.',
        body: () => withArt(c, 'listenTime', picks('card.listenTime', times, c.listenTime)), read: () => { if (!c.listenTime) return 'Pick one.'; } },
      { title: 'What year did they join?', hint: '',
        body: () => withArt(c, 'joinedYear', picks('card.joinedYear', years, c.joinedYear, 'years')), read: () => { if (!c.joinedYear) return 'Pick a year.'; } },
      { title: 'The song on the card?', hint: 'Start typing and pick from the list. Skip it if you are not sure.',
        body: () => withArt(c, 'song', field('maxlength="120" placeholder="Song title" data-suggest="track" autocomplete="off"', c.song)), read: (v) => { c.song = v; } },
    );
  }
  steps.push(
    { title: 'Email you when your twin shows up?', hint: 'Optional.',
      body: () => field('type="email" maxlength="254" autocomplete="email" placeholder="you@example.com"', d.email),
      read: (v) => { if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'That email does not look right.'; d.email = v; } },
    { title: 'Last one: set a password', hint: 'At least 8 characters. You need it to log back in.',
      body: () => field('type="password" maxlength="200" autocomplete="new-password" placeholder="Password"', ''),
      read: (v, raw) => { if (raw.length < 8) return 'Use at least 8 characters.'; d.password = raw; } },
  );
  return steps;
}

function startWizard() {
  const place = guessPlace();
  state.wz = { i: 0, d: { name: '', city: '', country: place.country, joinedYear: null, listenTime: '', artists: [], hasCard: '', card: {}, email: '' } };
  $('#landing').hidden = true;
  $('#app').hidden = false;
  $('#app').classList.add('setup');
  $('#wizard').hidden = false;
  scrollTo({ top: 0 });
  renderWizard();
}
function renderWizard() {
  const { i, d } = state.wz, steps = wizardSteps(d), step = steps[i], last = i === steps.length - 1;
  $('#wizard').innerHTML = `<div class="wz-card pop">
    <div class="wz-dots" aria-hidden="true">${steps.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>
    <p class="kicker">Step ${i + 1} of ${steps.length}</p>
    <h2>${step.title}</h2>
    <p class="fine wz-hint">${esc(step.hint)}</p>
    <div class="wz-body">${step.body()}</div>
    <div class="cta-row">
      <button id="wzBack" class="btn ghost" type="button">${i ? 'Back' : 'Cancel'}</button>
      <button id="wzNext" class="btn primary" type="button">${last ? 'Finish' : 'Next'}</button>
    </div>
  </div>`;
  $('#wzInput')?.focus();
}
let wizardBusy = false;
async function wizardNext() {
  if (wizardBusy) return;
  wizardBusy = true;
  try {
    const { i, d } = state.wz, steps = wizardSteps(d), raw = $('#wzInput')?.value || '';
    const err = await steps[i].read(raw.trim(), raw);
    if (err) return toast(err, true);
    if (i < wizardSteps(d).length - 1) { state.wz.i++; play('tab'); return renderWizard(); }
    await api('/api/signup', { method: 'POST', body: {
      name: d.name, password: d.password, email: d.email, artists: d.artists.filter(Boolean),
      profile: { age: d.age, city: d.city, country: d.country, zodiac: d.zodiac, listenTime: d.listenTime, joinedYear: d.joinedYear },
      card: d.hasCard === 'yes' ? d.card : null,
    } });
    state.wz = null;
    state.me = await api('/api/me');
    $('#wizard').hidden = true;
    $('#app').classList.remove('setup');
    play('saved');
    await showApp(d.hasCard === 'yes' ? 'twin' : 'taste');
  } catch (err) { toast(err.message, true); } finally { wizardBusy = false; }
}
function wizardBack() {
  play('tab');
  if (state.wz.i > 0) { state.wz.i--; return renderWizard(); }
  state.wz = null;
  $('#wizard').hidden = true;
  $('#app').classList.remove('setup');
  showLanding();
}
function wizardPick(key, value) {
  const d = state.wz.d, target = key.startsWith('card.') ? d.card : d, k = key.replace('card.', '');
  target[k] = k === 'joinedYear' ? Number(value) : value;
  play('tap');
  renderWizard();
  return wizardNext();
}
async function saveEmail(e) {
  e.preventDefault();
  try {
    await api('/api/me/email', { method: 'PUT', body: formData(e.target) });
    state.me.email = formData(e.target).email;
    play('saved'); toast(state.me.email ? 'Email saved.' : 'Email removed.');
  } catch (err) { toast(err.message, true); }
}
async function saveArtists(e) {
  e.preventDefault();
  try {
    await api('/api/me/artists', { method: 'PUT', body: { artists: Object.values(formData(e.target)).filter(Boolean) } });
    state.me = await api('/api/me');
    fillForm(e.target, Object.fromEntries([0, 1, 2, 3, 4].map((n) => ['a' + n, state.me.topArtists[n]?.name || ''])));
    paintHead(); play('saved'); toast('Artists saved.');
  } catch (err) { toast(err.message, true); }
}
async function logIn(e) {
  e.preventDefault();
  try {
    await api('/api/login', { method: 'POST', body: formData(e.target) });
    state.me = await api('/api/me');
    e.target.reset();
    play('saved');
    await showApp();
  } catch (err) { toast(err.message, true); }
}

// ───────── name suggestions: artists and songs get the catalogue's spelling ─────────
const sg = { box: null, input: null, items: [], active: -1, timer: 0, seq: 0 };
function closeSuggest() { if (sg.box) sg.box.hidden = true; sg.items = []; sg.active = -1; }
function paintSuggest() {
  if (!sg.box) { sg.box = Object.assign(document.createElement('div'), { className: 'suggest' }); sg.box.setAttribute('role', 'listbox'); document.body.append(sg.box); }
  const r = sg.input.getBoundingClientRect();
  Object.assign(sg.box.style, { top: r.bottom + scrollY + 4 + 'px', left: r.left + scrollX + 'px', width: r.width + 'px' });
  sg.box.innerHTML = sg.items.map((it, n) => `<button type="button" role="option" class="${n === sg.active ? 'on' : ''}" data-sg="${n}"><b>${esc(it.name)}</b>${it.artist ? `<span>${esc(it.artist)}</span>` : ''}</button>`).join('');
  sg.box.hidden = false;
}
function pickSuggest(n) {
  const it = sg.items[n], input = sg.input;
  if (!it || !input) return;
  input.value = it.name;
  sg.seq++;
  closeSuggest();
  play('tap');
  input.focus();
}
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!t.dataset?.suggest) return;
  clearTimeout(sg.timer);
  const text = t.value.trim(), seq = ++sg.seq;
  if (text.length < 2) return closeSuggest();
  sg.timer = setTimeout(async () => {
    try {
      const { items } = await api(`/api/suggest?type=${t.dataset.suggest}&q=${encodeURIComponent(text)}`);
      if (seq !== sg.seq || document.activeElement !== t) return;
      sg.input = t; sg.items = items; sg.active = -1;
      if (items.length) paintSuggest(); else closeSuggest();
    } catch { closeSuggest(); }
  }, 180);
});
document.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-sg]'); if (b) { e.preventDefault(); pickSuggest(Number(b.dataset.sg)); } });
document.addEventListener('focusout', (e) => { if (e.target.dataset?.suggest) setTimeout(() => { if (document.activeElement !== sg.input) closeSuggest(); }, 150); });
// Returns true when the key was used by the suggestion list.
function suggestKey(e) {
  if (!sg.items.length || e.target !== sg.input) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    sg.active = (sg.active + (e.key === 'ArrowDown' ? 1 : -1) + sg.items.length + (sg.active < 0 && e.key === 'ArrowUp' ? 1 : 0)) % sg.items.length;
    paintSuggest(); e.preventDefault(); return true;
  }
  if (e.key === 'Enter' && sg.active >= 0) { pickSuggest(sg.active); e.preventDefault(); return true; }
  if (e.key === 'Escape') { closeSuggest(); return true; }
  if (e.key === 'Enter') closeSuggest();
  return false;
}

// ───────── chat ─────────
function bubble(m) {
  const d = document.createElement('div');
  d.className = 'bubble ' + (m.mine ? 'mine' : 'theirs');
  d.textContent = m.body;
  d.title = new Date(m.at).toLocaleString();
  return d;
}
function appendMsg(m) {
  const log = $('#chatLog');
  if (log.querySelector(`[data-id="${m.id}"]`)) return;
  const b = bubble(m);
  b.dataset.id = m.id;
  log.append(b);
  log.scrollTop = log.scrollHeight;
}
function setBadge() {
  const b = $('#chatBadge');
  b.hidden = state.unread.size === 0;
  b.textContent = state.unread.size;
}
async function openChat(conv) {
  state.chat = conv;
  state.unread.delete(conv.id);
  setBadge();
  $('#chatName').textContent = conv.with.name;
  $('#chatKind').textContent = conv.kind === 'twin' ? 'Audio Twin' : conv.kind === 'local' ? 'Nearby' : 'Taste match';
  $('#chatAvatar').outerHTML = avatar(conv.with).replace('class="avatar', 'id="chatAvatar" class="avatar');
  $('#chatLog').innerHTML = '';
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#scrim').hidden = false;
  play('chatOpen');
  try {
    const { messages } = await api(`/api/conversations/${conv.id}/messages`);
    if (!messages.length) $('#chatLog').innerHTML = '<p class="fine center">You matched on music. Start there.</p>';
    messages.forEach(appendMsg);
  } catch (e) { toast(e.message, true); }
  $('#chatInput').focus();
}
function closeChat() {
  if (!state.chat) return;
  state.chat = null;
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#scrim').hidden = true;
  play('chatClose');
  if (state.tab === 'chats') renderChats();
}
async function sendMsg(e) {
  e.preventDefault();
  const input = $('#chatInput');
  const body = input.value.trim();
  if (!body || !state.chat) return;
  input.value = '';
  try {
    const { message } = await api(`/api/conversations/${state.chat.id}/messages`, { method: 'POST', body: { body } });
    $('#chatLog .center')?.remove();
    appendMsg(message);
    play('sent');
  } catch (err) { input.value = body; toast(err.message, true); }
}
function connectSocket() {
  const ws = new WebSocket(API.replace(/^http/, 'ws') + '/ws');
  state.ws = ws;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type !== 'message') return;
    if (state.chat?.id === m.convId) {
      $('#chatLog .center')?.remove();
      appendMsg(m);
      if (!m.mine) play('received');
    } else if (!m.mine) {
      state.unread.add(m.convId);
      setBadge();
      play('received');
      if (state.tab === 'chats') renderChats();
    }
  };
  ws.onclose = () => { if (state.me) setTimeout(connectSocket, 3000); };
}

// ───────── page ─────────
function paintHead() {
  const me = state.me;
  $('#hello').textContent = `Hey, ${me.name}.`;
  $('#navName').textContent = me.name;
  $('#tasteChips').innerHTML = chips(me.topArtists.slice(0, 5).map((a) => a.name)) + chips(me.topGenres.slice(0, 3), 'alt');
}

const ICONS = {
  discord: '<path d="M7 7.5c3.200-1.300 6.800-1.300 10 0 1.500 2.400 2.300 5 2.500 8-1.400 1.100-2.800 1.800-4.300 2.200l-.9-1.600M7 7.500c-1.500 2.400-2.300 5-2.500 8 1.400 1.100 2.800 1.800 4.300 2.200l.9-1.600m-1.200-.5c2.300 1 4.700 1 7 0"/><circle cx="9.500" cy="12.500" r="1.100" fill="currentColor"/><circle cx="14.500" cy="12.500" r="1.100" fill="currentColor"/>',
  instagram: '<rect x="4.500" y="4.500" width="15" height="15" rx="4.500"/><circle cx="12" cy="12" r="3.500"/><circle cx="16.400" cy="7.600" r=".9" fill="currentColor"/>',
  tiktok: '<path d="M13 4.500v10a3.200 3.200 0 1 1-3.200-3.200M13 4.500c.4 2.300 2 3.900 4.500 4.200"/>',
  x: '<path d="M5.500 5.500l13 13M18.500 5.500l-13 13"/>',
};
function paintSocial() {
  const s = state.config.social;
  const links = [['discord', 'Updates on Discord', s.discord], ['instagram', 'Instagram', s.instagram], ['tiktok', 'TikTok', s.tiktok], ['x', 'X', s.x]]
    .filter(([, , url]) => /^https:\/\//.test(url));
  $('#socialLinks').hidden = links.length === 0;
  $('#socialLinks').innerHTML = (links.length ? '<span class="fine">Updates</span>' : '') + links.map(([id, label, url]) =>
    `<a class="social" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-sfx="tap" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg></a>`).join('');
}

function showLanding() {
  $('#landing').hidden = false;
  $('#app').hidden = true;
  $('#navUser').hidden = true;
  $('#demoBtn').hidden = !state.config.demo;
  $('#landingNote').textContent = state.offline ? 'Server unreachable. Try again soon.' : 'Free. No Spotify login needed.';
  heroRings($('#heroFx'));
}

async function showApp(tab = 'twin') {
  $('#landing').hidden = true;
  $('#app').hidden = false;
  $('#navUser').hidden = false;
  paintHead();
  const me = state.me;
  fillForm($('#profileForm'), me.profile);
  fillForm($('#cardForm'), me.card);
  fillForm($('#emailForm'), { email: me.email });
  fillForm($('#artistsForm'), Object.fromEntries(me.topArtists.slice(0, 5).map((x, n) => ['a' + n, x.name])));
  if (!state.ws || state.ws.readyState > 1) connectSocket();
  scrollTo({ top: 0 });
  await showTab(tab, { silent: true });
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.sfx) play(t.dataset.sfx);
  try {
    if (t.matches('.tabs [role=tab]')) return showTab(t.dataset.tab);
    if (t.dataset.goto) return showTab(t.dataset.goto);
    if (t.dataset.chat) {
      play('primary');
      return openChat(await api('/api/conversations', { method: 'POST', body: { userId: t.dataset.chat, kind: t.dataset.kind } }));
    }
    if (t.dataset.open) return openChat({ id: t.dataset.open, kind: t.dataset.kind, with: { id: t.dataset.uid, name: t.dataset.name, avatar: t.dataset.avatar || null } });
    if (t.id === 'startBtn') return startWizard();
    if (t.id === 'showLoginBtn') { const f = $('#loginForm'); f.hidden = !f.hidden; f.classList.add('in'); return f.hidden || f.elements.name.focus(); }
    if (t.id === 'wzNext') return await wizardNext();
    if (t.id === 'wzBack') return wizardBack();
    if (t.dataset.pick && state.wz) return await wizardPick(t.dataset.pick, t.dataset.value);
    if (t.id === 'shareBtn') { await navigator.clipboard.writeText(new URL('./', location.href).href); play('saved'); return toast('Invite link copied.'); }
    if (t.id === 'demoBtn') { await api('/api/demo/login', { method: 'POST' }); state.me = await api('/api/me'); return showApp(); }
    if (t.id === 'logoutBtn') { play('tap'); await api('/api/logout', { method: 'POST' }); return location.assign('./'); }
    if (t.id === 'closeChat') return closeChat();
    if (t.id === 'geoBtn') {
      if (!navigator.geolocation) return toast('This browser cannot share location.', true);
      return navigator.geolocation.getCurrentPosition(async (pos) => {
        await api('/api/me/location', { method: 'PUT', body: { optIn: true, lat: pos.coords.latitude, lng: pos.coords.longitude } });
        state.me.hasLocation = true; play('saved'); toast('Location saved, rounded to about 1 km.'); renderLocal();
      }, () => toast('Location was not shared. We will match on your city instead.'), { maximumAge: 6e5, timeout: 10000 });
    }
    if (t.id === 'blockBtn' || t.id === 'reportBtn') {
      const who = state.chat.with;
      const report = t.id === 'reportBtn';
      const reason = report ? prompt(`What is wrong with this chat with ${who.name}? Reporting also blocks them.`) : null;
      if (report ? reason === null : !confirm(`Block ${who.name}? You will not see each other again.`)) return;
      await api(report ? '/api/report' : '/api/block', { method: 'POST', body: { userId: who.id, reason } });
      play('removed'); closeChat(); toast(report ? 'Reported and blocked.' : 'Blocked.'); return showTab(state.tab, { silent: true });
    }
    if (t.id === 'deleteBtn') {
      if (!confirm('Delete your account, your details and all your chats? This cannot be undone.')) return;
      await api('/api/me', { method: 'DELETE' }); play('removed'); return location.assign('./');
    }
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.id === 'localToggle') {
      play(t.checked ? 'toggleOn' : 'toggleOff');
      await api('/api/me/location', { method: 'PUT', body: { optIn: t.checked } });
      state.me.localOptIn = t.checked; if (!t.checked) state.me.hasLocation = false;
      return renderLocal();
    }
    if (t.id === 'radiusSel') { $('#panel-local').dataset.radius = t.value; play('tap'); return renderLocal(); }
    if (t.matches('[data-sfx-toggle]')) play(t.checked ? 'toggleOn' : 'toggleOff');
  } catch (err) { toast(err.message, true); }
});

$('#profileForm').addEventListener('submit', saveProfile);
$('#cardForm').addEventListener('submit', saveCard);
$('#emailForm').addEventListener('submit', saveEmail);
$('#artistsForm').addEventListener('submit', saveArtists);
$('#loginForm').addEventListener('submit', logIn);
$('#chatForm').addEventListener('submit', sendMsg);
$('#scrim').addEventListener('click', closeChat);
addEventListener('keydown', (e) => {
  if (suggestKey(e)) return;
  if (e.key === 'Escape') closeChat();
  if (e.key === 'Enter' && state.wz && e.target.closest('#wizard') && e.target.tagName === 'INPUT') wizardNext();
});

const soundBtn = $('#soundBtn');
const paintSound = () => { soundBtn.setAttribute('aria-pressed', String(soundOn())); soundBtn.classList.toggle('off', !soundOn()); };
soundBtn.addEventListener('click', () => { setSound(!soundOn()); paintSound(); play('toggleOn'); });

(async function boot() {
  paintSound();
  loadSounds();
  try { state.config = await api('/api/config'); }
  catch { state.offline = true; state.config = { spotify: false, demo: false, zodiac: [], listenTimes: [], social: {} }; }
  fillSelects();
  paintSocial();
  try { state.me = await api('/api/me'); } catch { state.me = null; }
  if (state.me) await showApp(); else showLanding();
  revealOnScroll();
})();
