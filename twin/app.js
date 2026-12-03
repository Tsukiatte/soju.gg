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
    const first = !state.me.profile;
    await api('/api/me/profile', { method: 'PUT', body: formData(e.target) });
    state.me = await api('/api/me');
    paintHead();
    play('saved');
    toast('Saved.');
    if (first && !state.me.card && $('#cardForm').elements.age.value === '') $('#cardForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    else if (first) showTab('twin', { silent: true });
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

// ───────── guided setup: one question at a time ─────────
const SIGNS = [['Capricorn', 1, 19], ['Aquarius', 2, 18], ['Pisces', 3, 20], ['Aries', 4, 19], ['Taurus', 5, 20], ['Gemini', 6, 20], ['Cancer', 7, 22], ['Leo', 8, 22], ['Virgo', 9, 22], ['Libra', 10, 22], ['Scorpio', 11, 21], ['Sagittarius', 12, 21], ['Capricorn', 12, 31]];
function fromBirthday(v) {
  const [y, m, d] = String(v).split('-').map(Number);
  if (!y || !m || !d) return null;
  const t = new Date();
  let age = t.getFullYear() - y;
  if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) age--;
  return { age, zodiac: SIGNS.find(([, mm, dd]) => m < mm || (m === mm && d <= dd))[0] };
}
const hourBucket = (h) => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night');
function guessListen(hoursUtc) {
  if (!hoursUtc) return '';
  const shift = Math.round(-new Date().getTimezoneOffset() / 60);
  const tally = {};
  hoursUtc.forEach((n, h) => { const b = hourBucket((h + shift + 24) % 24); tally[b] = (tally[b] || 0) + n; });
  return Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0];
}
function guessPlace() {
  let city = '';
  try { city = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' '); } catch { /* no guess */ }
  if (/^(UTC|GMT|Etc)/i.test(city)) city = '';
  return { city, country: ((navigator.language || '').split('-')[1] || '').toUpperCase().slice(0, 2) };
}

const WZ_STEPS = [
  { title: 'When is your birthday?', hint: 'Gives us your age and star sign. The date is not saved.',
    body: (d) => `<input id="wzInput" type="date" max="${new Date().toISOString().slice(0, 10)}" value="${esc(d.birthday || '')}">`,
    read: (d, v) => { const b = fromBirthday(v); if (!b || b.age < 0 || b.age > 110) return 'Pick your birthday.'; Object.assign(d, { birthday: v }, b); } },
  { title: 'Where do you live?', hint: 'City only.',
    body: (d) => `<input id="wzInput" maxlength="80" autocomplete="address-level2" placeholder="City" value="${esc(d.city || '')}">`,
    read: (d, v) => { if (!v) return 'Type your city.'; d.city = v; } },
  { title: 'What year did you join Spotify?', hint: 'A guess is fine. You can fix it later.',
    body: (d) => `<div class="wz-grid years">${Array.from({ length: new Date().getFullYear() - 2007 }, (_, i) => new Date().getFullYear() - i).map((y) => `<button type="button" class="pick ${d.joinedYear === y ? 'on' : ''}" data-pick="joinedYear" data-value="${y}">${y}</button>`).join('')}</div>`,
    read: (d) => { if (!d.joinedYear) return 'Pick a year.'; } },
  { title: 'When do you mostly listen?', hint: (d) => (d.listenGuessed ? 'Picked from your recent plays. Change it if it looks wrong.' : ''),
    body: (d) => `<div class="wz-grid">${state.config.listenTimes.map((t) => `<button type="button" class="pick big ${d.listenTime === t ? 'on' : ''}" data-pick="listenTime" data-value="${t}">${cap(t)}</button>`).join('')}</div>`,
    read: (d) => { if (!d.listenTime) return 'Pick one.'; } },
  { title: 'Got an Audio Twin card?', hint: 'It is the Audio Twin slide in your Wrapped.',
    body: (d) => `<div class="wz-grid">
        ${state.config.scan ? `<button type="button" class="pick big ${d.cardMode === 'scan' ? 'on' : ''}" data-wzscan>Upload a screenshot</button>` : ''}
        <button type="button" class="pick big ${d.cardMode === 'type' ? 'on' : ''}" data-pick="cardMode" data-value="type">Type it in</button>
        <button type="button" class="pick big ${d.cardMode === 'skip' ? 'on' : ''}" data-pick="cardMode" data-value="skip">No twin this year</button>
      </div><p id="wzNote" class="fine">${esc(d.cardNote || '')}</p>`,
    read: (d) => { if (!d.cardMode) return 'Pick one.'; } },
  { title: 'Want an email when your twin shows up?', hint: 'Optional. Only used for twin and message alerts.',
    body: (d) => `<input id="wzInput" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com" value="${esc(d.email || '')}">`,
    read: (d, v) => { if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'That email does not look right.'; d.email = v; } },
];

function startWizard() {
  const me = state.me, sug = me.suggest?.profile || {}, place = guessPlace();
  const listen = guessListen(me.hoursUtc);
  state.wz = { i: 0, d: {
    city: sug.city || place.city, country: sug.country || place.country,
    joinedYear: sug.joinedYear || null, listenTime: listen || sug.listenTime || '', listenGuessed: !!listen,
    email: me.email || '', cardMode: '',
  } };
  $('#app').classList.add('setup');
  $('#wizard').hidden = false;
  renderWizard();
}
function renderWizard() {
  const { i, d } = state.wz, step = WZ_STEPS[i], last = i === WZ_STEPS.length - 1;
  const hint = typeof step.hint === 'function' ? step.hint(d) : step.hint;
  $('#wizard').innerHTML = `<div class="wz-card pop">
    <div class="wz-dots" aria-hidden="true">${WZ_STEPS.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>
    <p class="kicker">Step ${i + 1} of ${WZ_STEPS.length}</p>
    <h2>${step.title}</h2>
    <p class="fine wz-hint">${esc(hint)}</p>
    <div class="wz-body">${step.body(d)}</div>
    <div class="cta-row">
      ${i ? '<button id="wzBack" class="btn ghost" type="button">Back</button>' : ''}
      <button id="wzNext" class="btn primary" type="button">${last ? 'Finish' : 'Next'}</button>
    </div>
  </div>`;
  $('#wzInput')?.focus();
}
async function wizardNext() {
  const { i, d } = state.wz;
  const err = WZ_STEPS[i].read(d, ($('#wzInput')?.value || '').trim());
  if (err) return toast(err, true);
  if (i < WZ_STEPS.length - 1) { state.wz.i++; play('tab'); return renderWizard(); }
  await api('/api/me/profile', { method: 'PUT', body: { name: state.me.name, age: d.age, city: d.city, country: d.country, zodiac: d.zodiac, listenTime: d.listenTime, joinedYear: d.joinedYear } });
  if (d.email !== (state.me.email || '')) await api('/api/me/email', { method: 'PUT', body: { email: d.email } });
  let cardSaved = false;
  if (d.cardMode === 'scan') {
    try { await api('/api/me/twin-card', { method: 'PUT', body: formData($('#cardForm')) }); cardSaved = true; } catch { /* some details missing: finish them by hand */ }
  }
  state.me = await api('/api/me');
  state.wz = null;
  $('#wizard').hidden = true;
  $('#app').classList.remove('setup');
  paintHead();
  fillForm($('#profileForm'), { name: state.me.name, ...state.me.profile });
  fillForm($('#emailForm'), { email: state.me.email });
  play('saved');
  if (d.cardMode !== 'skip' && !cardSaved) {
    await showTab('details', { silent: true });
    $('#cardForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return toast('Last bit: add your twin card.');
  }
  showTab(d.cardMode === 'skip' ? 'taste' : 'twin', { silent: true });
}
async function saveEmail(e) {
  e.preventDefault();
  try {
    await api('/api/me/email', { method: 'PUT', body: formData(e.target) });
    state.me.email = formData(e.target).email;
    play('saved'); toast(state.me.email ? 'Email saved.' : 'Email removed.');
  } catch (err) { toast(err.message, true); }
}

// Shrinks the screenshot in the browser, sends it to be read, and fills the form for the person to check.
async function scanCard(file) {
  const note = state.wz ? $('#wzNote') : $('#scanNote');
  const say = (t) => { if (state.wz) { state.wz.d.cardNote = t; } const el = state.wz ? $('#wzNote') : note; if (el) el.textContent = t; };
  try {
    if (!file) return;
    say('Reading…');
    const bmp = await createImageBitmap(file);
    if (bmp.height / bmp.width < 1.3 || bmp.height / bmp.width > 2.6) throw new Error('Use a full phone screenshot of the card.');
    const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    const { card } = await api('/api/twin-card/scan', { method: 'POST', body: { image, mediaType: 'image/jpeg' } });
    const found = Object.fromEntries(Object.entries(card).filter(([, v]) => v !== null && v !== ''));
    fillForm($('#cardForm'), found);
    const missing = Object.keys(card).length - Object.keys(found).length;
    if (state.wz) { state.wz.d.cardMode = 'scan'; state.wz.d.cardNote = missing ? `Got ${Object.keys(found).length} of 6 details. You can add the rest after.` : `Got it: ${[found.age, found.city, found.zodiac].filter(Boolean).join(', ')}.`; renderWizard(); }
    else say(missing ? `Filled ${Object.keys(found).length} of 6. Add the rest, then save.` : 'Filled. Check it, then save.');
    play('saved');
  } catch (err) {
    say('');
    toast(err.message || 'Could not read that image.', true);
  } finally { $('#scanFile').value = ''; }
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
  const { spotify, demo } = state.config;
  $('#loginBtn').href = API + '/auth/login';
  $('#demoBtn').hidden = !demo;
  $('#loginBtn').classList.toggle('disabled', !spotify);
  if (!spotify) $('#loginBtn').setAttribute('aria-disabled', 'true');
  const err = new URLSearchParams(location.search).get('error');
  const messages = {
    spotify_denied: 'Spotify sign-in was cancelled.', bad_state: 'That sign-in link expired. Try again.',
    spotify_failed: 'Spotify did not let us in. If this app is still in development mode, your account has to be on its allowlist.',
    spotify_not_configured: 'Spotify sign-in is not set up on this server yet.',
  };
  $('#landingNote').textContent = state.offline ? 'Server unreachable. Try again soon.' : messages[err] || (spotify ? 'Free.' : 'Spotify sign-in is not set up yet.');
  if (err) history.replaceState(null, '', './');
  heroRings($('#heroFx'));
}

async function showApp() {
  $('#landing').hidden = true;
  $('#app').hidden = false;
  $('#navUser').hidden = false;
  paintHead();
  const me = state.me;
  fillForm($('#profileForm'), { name: me.name, ...(me.profile || me.suggest?.profile || {}) });
  fillForm($('#cardForm'), me.card || me.suggest?.card);
  $('#scanRow').hidden = !state.config.scan;
  connectSocket();
  fillForm($('#emailForm'), { email: me.email });
  if (!me.profile) return startWizard();
  await showTab('twin', { silent: true });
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
    if (t.id === 'scanBtn' || t.hasAttribute('data-wzscan')) return $('#scanFile').click();
    if (t.id === 'wzNext') return await wizardNext();
    if (t.id === 'wzBack') { state.wz.i--; play('tab'); return renderWizard(); }
    if (t.dataset.pick && state.wz) {
      const v = t.dataset.value;
      state.wz.d[t.dataset.pick] = t.dataset.pick === 'joinedYear' ? Number(v) : v;
      if (t.dataset.pick === 'listenTime') state.wz.d.listenGuessed = false;
      play('tap'); renderWizard();
      if (t.dataset.pick !== 'cardMode') return await wizardNext();
      return;
    }
    if (t.id === 'shareBtn') { await navigator.clipboard.writeText(new URL('./', location.href).href); play('saved'); return toast('Invite link copied.'); }
    if (t.id === 'loginBtn' && t.classList.contains('disabled')) { e.preventDefault(); return toast('Spotify sign-in is not set up yet. Try the demo.', true); }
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
    if (t.id === 'scanFile') return scanCard(t.files[0]);
    if (t.id === 'radiusSel') { $('#panel-local').dataset.radius = t.value; play('tap'); return renderLocal(); }
    if (t.matches('[data-sfx-toggle]')) play(t.checked ? 'toggleOn' : 'toggleOff');
  } catch (err) { toast(err.message, true); }
});

$('#profileForm').addEventListener('submit', saveProfile);
$('#cardForm').addEventListener('submit', saveCard);
$('#emailForm').addEventListener('submit', saveEmail);
$('#chatForm').addEventListener('submit', sendMsg);
$('#scrim').addEventListener('click', closeChat);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeChat();
  if (e.key === 'Enter' && state.wz && e.target.id === 'wzInput') wizardNext().catch((err) => toast(err.message, true));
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
