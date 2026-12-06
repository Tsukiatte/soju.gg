// Player profile: level, ranked rating, season pass, missions, wallet, locker, local leaderboards.
// Everything lives in localStorage. Online, the game server is the authority for rating and Rank Shields
// (it sends them back as a 'profile' message); XP, Sprockets and the locker stay on this device.
import { ITEMS, BY_ID, RARITY, DEFAULT_EQUIP, priceOf } from './cosmetics.js?v=cc8a4bfca5';

const KEY = 'ubcKart.v1';
const DAY = 86400000, SEASON_EPOCH = Date.UTC(2026, 11, 1), SEASON_LEN = 60 * DAY;
const SEASON_NAMES = ['First Rain', 'Cherry Season', 'Long Daylight', 'Leaf Fall', 'Snow Day', 'Fog Line'];

// ---------- ranks: 7 tiers x 3 divisions + an open top tier ----------
export const TIERS = [
  { name: 'Moss', color: '#7fa66a' }, { name: 'Driftwood', color: '#b08d6a' }, { name: 'Cedar', color: '#c8643c' },
  { name: 'Heron', color: '#6f9fc4' }, { name: 'Orca', color: '#5b6ee0' }, { name: 'Summit', color: '#b678ff' },
  { name: 'Aurora', color: '#35e0b0' }, { name: 'Stormcrown', color: '#ffcf4a' },
];
export function rankOf(rr) {
  const idx = Math.min(21, Math.floor(Math.max(0, rr) / 100)), tier = Math.min(7, Math.floor(idx / 3)), top = tier === 7;
  return { idx, tier, div: top ? 0 : (idx % 3) + 1, name: TIERS[tier].name + (top ? '' : ' ' + ['I', 'II', 'III'][idx % 3]), color: TIERS[tier].color, into: top ? Math.round(rr - 2100) : Math.round(rr - idx * 100), top };
}
export const START_RR = 300; // everyone starts at Driftwood I: no placement races
export const SHIELD_PRICE = 600, SHIELD_CAP = 3, SHIELD_WEEKLY = 3; // Rank Shields: owned cap and purchases per week
export const rankBadge = (rr, size = 44) => {
  const placed = true, r = rankOf(rr), c = r.color, pips = r.top ? 0 : r.div, s = size;
  // original badge: a road-sign shield with a chevron per division; top tier gets a crown of rays
  return `<svg class="badge" width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true">${r.top && placed ? Array.from({ length: 8 }, (_, i) => `<rect x="23" y="0" width="2" height="8" rx="1" fill="${c}" transform="rotate(${i * 45 - 157.5 + 180} 24 24)" opacity="${i > 0 && i < 7 ? 1 : 0}"/>`).join('') : ''}<path d="M24 5 L40 11 V25 C40 34 33 40 24 44 C15 40 8 34 8 25 V11 Z" fill="${c}" stroke="#0e1116" stroke-opacity=".35" stroke-width="1.5"/><path d="M24 9 L36.5 13.6 V25 C36.5 31.6 31.5 36.4 24 39.8 Z" fill="#fff" opacity=".16"/>${placed ? (r.top ? '<path d="M15 28 L17 17 L21.5 23 L24 15 L26.5 23 L31 17 L33 28 Z" fill="#fff" opacity=".95"/>' : Array.from({ length: pips }, (_, i) => `<path d="M16 ${30 - i * 6.5} L24 ${24 - i * 6.5} L32 ${30 - i * 6.5}" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/>`).join('')) : '<text x="24" y="31" text-anchor="middle" font-size="20" font-weight="800" fill="#fff">?</text>'}</svg>`;
};

// ---------- season pass ----------
export const PASS_XP = 900;
const c = (n) => ({ t: 'coins', n }), it = (id) => ({ t: 'item', id }), cache = (n = 1) => ({ t: 'cache', n }), title = (s) => ({ t: 'title', s });
export const PASS = [c(150), cache(), it('o_slide'), c(200), it('k_rain'), title('Mall Rat'), c(250), it('t_pixel'), cache(), c(300),
  title('Rain Dancer'), it('h_duck'), c(300), cache(), c(350), title('Late Braker'), cache(), it('o_choir'), c(400), cache(2),
  c(400), it('t_spark'), title('Apex Hunter'), cache(), c(500), it('h_cloud'), cache(2), c(600), title('Stormchaser'), it('k_storm')];
const LEVEL_ITEMS = { 3: 'h_leaf', 8: 'k_dean' };
export const levelNeed = (lvl) => Math.min(3200, 800 + 120 * (lvl - 1));
export function describeReward(r) { return r.t === 'coins' ? `${r.n} Sprockets` : r.t === 'cache' ? (r.n > 1 ? `${r.n} Caches` : 'Cache') : r.t === 'title' ? `Title: ${r.s}` : BY_ID[r.id].name; }

// ---------- missions ----------
const DAILY = [
  ['races', 3, 'Finish 3 races', 350, 120], ['podium', 1, 'Finish on the podium', 300, 100], ['driftBoosts', 15, 'Fire 15 drift boosts', 350, 110],
  ['itemsUsed', 8, 'Use 8 items', 300, 100], ['hits', 3, 'Land 3 hits on rivals', 350, 120], ['km', 8, 'Drive 8 km', 300, 100],
  ['startBoost', 2, 'Nail 2 launch boosts', 300, 110], ['laps', 6, 'Complete 6 laps', 300, 100], ['boxes', 10, 'Crack 10 item crates', 300, 100],
  ['win', 1, 'Win a race', 450, 160], ['slip', 3, 'Get 3 slipstream boosts', 300, 110], ['horn', 5, 'Honk 5 times. Politely.', 200, 80],
];
const WEEKLY = [
  ['races', 15, 'Finish 15 races', 1500, 450], ['win', 5, 'Win 5 races', 1800, 550], ['km', 60, 'Drive 60 km', 1500, 450],
  ['driftBoosts', 120, 'Fire 120 drift boosts', 1500, 450], ['hits', 25, 'Land 25 hits', 1600, 500], ['ultra', 20, 'Charge 20 purple drift boosts', 1700, 520],
  ['ranked', 8, 'Finish 8 ranked races', 1600, 500], ['pads', 30, 'Hit 30 boost pads', 1400, 420],
];
const rnd = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = (pool, n, seed) => { const R = rnd(seed), a = pool.map((_, i) => i); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const dayKey = (d = Date.now()) => Math.floor((d - new Date().getTimezoneOffset() * 60000) / DAY);
const weekKey = (d = Date.now()) => Math.floor((dayKey(d) + 3) / 7);
export const seasonInfo = (d = Date.now()) => { const i = Math.max(0, Math.floor((d - SEASON_EPOCH) / SEASON_LEN)); return { i, name: SEASON_NAMES[i % SEASON_NAMES.length], daysLeft: Math.ceil((SEASON_EPOCH + (i + 1) * SEASON_LEN - d) / DAY) }; };

export const BOT_NAMES = ['Maple', 'Juniper', 'Gus', 'Tofino', 'Biscuit', 'Nootka', 'Sprocket', 'Kelp', 'Otter', 'Fernie', 'Clutch', 'Moxie', 'Pogo', 'Chinook', 'Salal', 'Wren', 'Pemby', 'Dash'];

const fresh = () => ({
  id: (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()), name: 'Racer' + Math.floor(100 + Math.random() * 900),
  xp: 0, level: 1, coins: 400, caches: 1, rr: START_RR, prot: 0, streak: 0, peak: START_RR, shields: 0, shieldWeekLeft: SHIELD_WEEKLY, v: 2,
  season: seasonInfo().i, passXp: 0, passClaimed: [], titles: ['Frosh'], title: 'Frosh',
  owned: ITEMS.filter((i) => i.src === 'start').map((i) => i.id), equip: { ...DEFAULT_EQUIP },
  stats: { races: 0, win: 0, podium: 0, km: 0 }, bestLap: {}, laps: {}, firstWinDay: 0,
  missions: { day: 0, week: 0, daily: [], weekly: [] }, shopSeen: 0,
  settings: { master: 0.8, sfx: 0.9, ui: 0.7, music: 0.45, quality: 'auto', traffic: 'normal', autoGas: null, shake: true },
});

export let P = fresh();
export function load() {
  try { const raw = JSON.parse(localStorage.getItem(KEY) || 'null'); if (raw && raw.id) { const f = fresh(); migrate(raw); P = { ...f, ...raw, equip: { ...f.equip, ...raw.equip }, settings: { ...f.settings, ...raw.settings }, stats: { ...f.stats, ...raw.stats }, missions: { ...f.missions, ...raw.missions } }; } } catch { /* corrupt save: start over */ }
  for (const k of Object.keys(P.equip)) if (!P.owned.includes(P.equip[k])) P.equip[k] = DEFAULT_EQUIP[k];
  rollover(); save(); return P;
}
export function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch { /* storage full or blocked */ } }
// v1 saves had five placement races and a demotion-protection counter called "shield".
function migrate(raw) {
  if (raw.v >= 2) return; const pl = Array.isArray(raw.placements) ? raw.placements : [];
  if (pl.length < 5) raw.rr = pl.length ? Math.round(100 + 900 * pl.reduce((a, b) => a + b, 0) / pl.length) : START_RR;
  raw.prot = raw.shield || 0; raw.peak = Math.max(raw.peak || 0, raw.rr); delete raw.placements; delete raw.shield; raw.v = 2;
}

function rollover() {
  const s = seasonInfo().i;
  if (P.season !== s) { P.season = s; P.passXp = 0; P.passClaimed = []; P.rr = Math.round(P.rr * 0.7); }
  const d = dayKey(), w = weekKey();
  if (P.missions.day !== d) { P.missions.day = d; P.missions.daily = pick(DAILY, 3, d * 7919).map((i) => ({ i, p: 0, done: false })); }
  if (P.missions.week !== w) { P.missions.week = w; P.missions.weekly = pick(WEEKLY, 3, w * 104729).map((i) => ({ i, p: 0, done: false })); }
}
export function missionList() {
  rollover();
  const map = (pool, kind) => (m, k) => { const [stat, goal, text, xp, coins] = pool[m.i]; return { kind, k, stat, goal, text, xp, coins, p: Math.min(goal, m.p), done: m.done, ready: m.p >= goal && !m.done }; };
  return { daily: P.missions.daily.map(map(DAILY, 'daily')), weekly: P.missions.weekly.map(map(WEEKLY, 'weekly')), dailyReset: (dayKey() + 1) * DAY + new Date().getTimezoneOffset() * 60000 - Date.now() };
}
export function addStats(delta) {
  rollover(); const newly = [];
  for (const [k, v] of Object.entries(delta)) P.stats[k] = (P.stats[k] || 0) + v;
  for (const [list, pool] of [[P.missions.daily, DAILY], [P.missions.weekly, WEEKLY]]) for (const m of list) { const [stat, goal, text] = pool[m.i]; if (delta[stat] && m.p < goal) { m.p = Math.min(goal, m.p + delta[stat]); if (m.p >= goal) newly.push(text); } }
  save(); return newly;
}
export function claimMission(kind, k) {
  const m = P.missions[kind][k], pool = kind === 'daily' ? DAILY : WEEKLY; if (!m || m.done || m.p < pool[m.i][1]) return null;
  m.done = true; P.coins += pool[m.i][4]; const lv = addXp(pool[m.i][3]); save(); return { xp: pool[m.i][3], coins: pool[m.i][4], ...lv };
}

// ---------- xp / level / pass ----------
export function addXp(n) {
  const out = { levelUps: [], passUps: 0 }; P.xp += n; P.passXp += n;
  while (P.xp >= levelNeed(P.level)) { P.xp -= levelNeed(P.level); P.level++; const rw = [{ t: 'coins', n: 100 + (P.level % 5 === 0 ? 200 : 0) }]; if (P.level % 5 === 0) rw.push({ t: 'cache', n: 1 }); if (LEVEL_ITEMS[P.level]) rw.push({ t: 'item', id: LEVEL_ITEMS[P.level] }); rw.forEach(grant); out.levelUps.push({ level: P.level, rewards: rw }); }
  return out;
}
export const passTier = () => Math.min(PASS.length, Math.floor(P.passXp / PASS_XP));
export function grant(r) { if (r.t === 'coins') P.coins += r.n; else if (r.t === 'cache') P.caches += r.n; else if (r.t === 'title') { if (!P.titles.includes(r.s)) P.titles.push(r.s); } else if (r.t === 'item' && !P.owned.includes(r.id)) P.owned.push(r.id); }
export function claimPass(i) { if (i >= passTier() || P.passClaimed.includes(i)) return null; P.passClaimed.push(i); grant(PASS[i]); save(); return PASS[i]; }

// ---------- shop / caches ----------
export function featured() { const pool = ITEMS.filter((i) => i.src === 'shop'); return pick(pool, 4, dayKey() * 31337).map((i) => ({ item: pool[i], price: Math.round(priceOf(pool[i]) * 0.75 / 10) * 10 })); }
export const CACHE_PRICE = 450;
export function buy(id, price) { const item = BY_ID[id]; if (!item || P.owned.includes(id) || P.coins < price) return false; P.coins -= price; P.owned.push(id); save(); return true; }
export function buyCache() { if (P.coins < CACHE_PRICE) return false; P.coins -= CACHE_PRICE; P.caches++; save(); return true; }
export function openCache() {
  if (P.caches < 1) return null; P.caches--;
  const pool = ITEMS.filter((i) => i.src === 'shop' && !P.owned.includes(i.id));
  if (!pool.length) { P.coins += 400; save(); return { coins: 400 }; }
  let total = 0; for (const i of pool) total += RARITY[i.rarity].weight; let r = Math.random() * total, got = pool[0];
  for (const i of pool) { r -= RARITY[i.rarity].weight; if (r <= 0) { got = i; break; } }
  P.owned.push(got.id); save(); return { item: got };
}
// Rank Shields are bought through the server (see main.js); these only mirror what it says.
export function shieldBought(shields, weekLeft) { P.coins -= SHIELD_PRICE; P.shields = shields; P.shieldWeekLeft = weekLeft; save(); }
export function syncRank(m) { if (m.rr != null) { P.rr = m.rr; P.peak = Math.max(P.peak, m.rr); } if (m.shields != null) P.shields = m.shields; if (m.weekLeft != null) P.shieldWeekLeft = m.weekLeft; save(); }
export function equip(id) { const item = BY_ID[id]; if (!item || !P.owned.includes(id)) return false; P.equip[item.slot] = id; save(); return true; }

// ---------- leaderboards (local mirror) ----------
export function recordLap(track, name, ms, me = false) {
  const list = P.laps[track] || (P.laps[track] = []); const old = list.find((e) => e.name === name);
  if (old) { if (ms >= old.ms) return false; old.ms = ms; } else list.push({ name, ms, me });
  list.sort((a, b) => a.ms - b.ms); list.length = Math.min(list.length, 20); return true;
}

// ---------- race result -> rewards ----------
// r: { mode:'ranked'|'practice'|'trial', track, place, n, finished, bestLap, fastest, stats:{...}, online,
//      rated: the server's verdict {before, after, delta, shielded, protected} or null, shielded: a Rank Shield was spent }
// Ranked only exists online. If the server's verdict never arrived (connection lost) the same formula runs here
// so the results screen has something to show; the server's number replaces it on the next connect.
export function rateDelta(rr, place, n, streak) {
  const p = n > 1 ? (place - 1) / (n - 1) : 0; let d = Math.round(30 - 56 * p) + (place === 1 ? Math.min(6, (streak - 1) * 2) : 0);
  if (d < 0 && rankOf(rr).tier < 2) d = Math.round(d / 2); return d;
}
export function applyRace(r) {
  rollover();
  const out = { xp: [], coins: 0, rr: null, rankUp: 0, levelUps: [], newBest: false, missions: [], passBefore: P.passXp, xpBefore: P.xp, levelBefore: P.level };
  const add = (label, n) => { if (n > 0) out.xp.push({ label, n: Math.round(n) }); };
  const s = r.stats || {};
  if (r.mode === 'trial') { add('Time trial', 180); }
  else {
    add(r.finished ? 'Race finished' : 'Took part', r.finished ? 320 : 120);
    add(`Placed ${ordinal(r.place)}`, (r.n - r.place) * 45);
    if (r.place === 1) add('Victory', 150);
    add('Drift boosts', Math.min(120, (s.driftBoosts || 0) * 5)); add('Hits landed', Math.min(120, (s.hits || 0) * 20));
    if (r.fastest) add('Fastest lap', 80);
    if (r.place === 1 && P.firstWinDay !== dayKey()) { P.firstWinDay = dayKey(); add('First win of the day', 400); }
    if (r.online) add('Online match', 100);
  }
  if (r.bestLap && (!P.bestLap[r.track] || r.bestLap < P.bestLap[r.track])) { out.prevBest = P.bestLap[r.track] || null; P.bestLap[r.track] = r.bestLap; out.newBest = true; add('Personal best lap', 120); }
  out.xpTotal = out.xp.reduce((a, b) => a + b.n, 0);
  out.coins = r.mode === 'trial' ? 25 + (out.newBest ? 40 : 0) : 45 + (r.n - r.place) * 14 + (r.place === 1 ? 45 : 0) + (r.online ? 20 : 0);
  P.coins += out.coins;
  // rank
  if (r.mode === 'ranked') {
    const before = P.rr;
    if (r.rated) { P.rr = r.rated.after; out.rr = { before: r.rated.before, after: r.rated.after, delta: r.rated.delta }; out.shieldUsed = !!r.rated.shielded; out.protected = !!r.rated.protected; }
    else if (r.shielded) { out.rr = { before, after: before, delta: 0 }; out.shieldUsed = true; }
    else {
      P.streak = r.place === 1 ? P.streak + 1 : 0;
      let after = Math.max(0, before + rateDelta(before, r.place, r.n, P.streak)); const floor = rankOf(before).idx * 100;
      if (after < floor && P.prot > 0) { after = floor; P.prot--; out.protected = true; }
      P.rr = after; out.rr = { before, after, delta: after - before }; out.local = true; if (rankOf(after).idx > rankOf(before).idx) P.prot = 2;
    }
    out.rankUp = Math.sign(rankOf(out.rr.after).idx - rankOf(out.rr.before).idx);
    P.peak = Math.max(P.peak, P.rr);
  }
  const lv = addXp(out.xpTotal); out.levelUps = lv.levelUps;
  const delta = { ...s }; if (r.mode !== 'trial') { delta.races = 1; if (r.place === 1) delta.win = 1; if (r.place <= 3) delta.podium = 1; if (r.mode === 'ranked') delta.ranked = 1; }
  out.missions = addStats(delta);
  save(); return out;
}
export const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
export const fmtTime = (ms) => { if (ms == null || !isFinite(ms)) return '--:--.---'; const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000; return `${m}:${s.toFixed(3).padStart(6, '0')}`; };
