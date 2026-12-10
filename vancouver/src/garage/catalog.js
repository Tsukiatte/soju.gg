// Garage catalogue logic: everything about the car list that needs no three.js and no DOM, so the
// screen, the quick-spawn strip and tools/test_garage.mjs (Node) share one implementation.
//
// Public surface:
//   colours    toInt(hex) toCss(hex) sameColor(a, b) likeSample(hex, sample) hsvToInt(h, s, v) intToHsv(int)
//              defaultColor(spec) colorName(spec, hex)
//   roster     groupOf(spec) -> {id, label, order}    groupCars(list) -> [{id, label, cars}]
//              SORTS, sortCars(list, sortId, ctx)     FILTER_BASE, filtersFor(list), filterCars(list, filterId, ctx)
//              powerHp(spec) powerToWeight(spec)
//   stats      STAT_KEYS, statBars(spec) -> {speed, accel, handling, braking} each 0..1
//              specLines(spec, units) -> [{label, value}]    describe(spec) -> tagline text
//   economy    purchaseState(spec, profile, freeSpawn) -> {owned, usable, affordable, shortBy, badge, canBuy, canSelect}
//              buy(spec, profile) -> {ok, reason}             EARN_HINTS
//   misc       pushRecent(list, id, max) -> list    carriedSpeed(speed, spec) -> m/s kept on a quick swap
//              fmtMoney(n)
//
// ctx = { owned: Set<carId>, money: number, freeSpawn: boolean } (all optional).

export const RECENT_MAX = 5;
const KW_TO_HP = 1.34102;
const KMH = 3.6;
/** A quick swap never hands the new car more than this share of its own top speed. */
const CARRY_TOP_SHARE = 0.85;

// ---- colours ------------------------------------------------------------------------------------
/** '#1b2a4e' | '1B2A4E' | 0x1b2a4e -> integer 0xRRGGBB (NaN-safe: falls back to mid grey). */
export function toInt(hex) {
  if (typeof hex === 'number' && Number.isFinite(hex)) return hex & 0xffffff;
  if (typeof hex === 'string') {
    let s = hex.trim().replace(/^#|^0x/i, '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    const n = parseInt(s, 16);
    if (s.length === 6 && Number.isFinite(n)) return n;
  }
  return 0x808080;
}
export const toCss = (hex) => '#' + toInt(hex).toString(16).padStart(6, '0');
export const sameColor = (a, b) => a != null && b != null && toInt(a) === toInt(b);
/** Return `hex` in the representation (number or '#rrggbb' string) that `sample` uses. */
export const likeSample = (hex, sample) => (typeof sample === 'number' ? toInt(hex) : toCss(hex));

/** h 0..1, s 0..1, v 0..1 -> integer colour (sRGB). */
export function hsvToInt(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
}
export function intToHsv(int) {
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return { h, s: max > 0 ? d / max : 0, v: max };
}

export function defaultColor(spec) {
  const c = spec && Array.isArray(spec.colors) && spec.colors[0];
  return c ? c.hex : 0xc8ccd0;
}
/** Factory name of a colour of this car, or null for a custom mix. */
export function colorName(spec, hex) {
  const list = (spec && spec.colors) || [];
  for (const c of list) if (sameColor(c.hex, hex)) return c.name || null;
  return null;
}

// ---- groups (class / tier) ------------------------------------------------------------------------
const GROUPS = [
  { id: 'economy', label: 'Economy', match: ['economy', 'compact', 'hatch', 'sedan', 'van', 'bus', 'kei'] },
  { id: 'sportcompact', label: 'Sport Compact', match: ['sport compact', 'sportcompact', 'hot hatch', 'tuner'] },
  { id: 'sports', label: 'Sports', match: ['sports', 'coupe', 'roadster'] },
  { id: 'muscle', label: 'Muscle', match: ['muscle'] },
  { id: 'luxury', label: 'Luxury', match: ['luxury', 'executive', 'wagon'] },
  { id: 'truck', label: 'Truck & SUV', match: ['truck/suv', 'truck', 'suv', 'pickup', 'offroad'] },
  { id: 'super', label: 'Supercar', match: ['super', 'supercar'] },
  { id: 'hyper', label: 'Hypercar', match: ['hyper', 'hypercar'] },
  { id: 'special', label: 'Special', match: ['kart', 'special'] },
];
const GROUP_BY_KEY = new Map();
GROUPS.forEach((g, i) => {
  g.order = i;
  for (const m of g.match) GROUP_BY_KEY.set(m, g);
});

/** Shop group of a car: its `tier` when the roster has one, otherwise derived from `class`. */
export function groupOf(spec) {
  const keys = [spec && spec.tier, spec && spec.class];
  for (const k of keys) {
    if (typeof k !== 'string') continue;
    const g = GROUP_BY_KEY.get(k.toLowerCase());
    if (g) return g;
  }
  const raw = String((spec && (spec.tier || spec.class)) || 'other');
  return { id: raw.toLowerCase(), label: raw.charAt(0).toUpperCase() + raw.slice(1), order: GROUPS.length };
}

/** Split a (sorted) list into groups in showroom order; cars keep their relative order. */
export function groupCars(list) {
  const map = new Map();
  for (const spec of list) {
    const g = groupOf(spec);
    let e = map.get(g.id);
    if (!e) map.set(g.id, (e = { id: g.id, label: g.label, order: g.order, cars: [] }));
    e.cars.push(spec);
  }
  return [...map.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

// ---- numbers --------------------------------------------------------------------------------------
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const powerHp = (spec) => Math.round(num(spec?.engine?.powerKw) * KW_TO_HP) || num(spec?.powerHp);
/** hp per tonne. */
export const powerToWeight = (spec) => (num(spec?.mass) > 0 ? powerHp(spec) / (spec.mass / 1000) : 0);
const price = (spec) => num(spec?.price, Infinity);

// ---- sorting / filtering -----------------------------------------------------------------------------
export const SORTS = [
  { id: 'class', label: 'Class' },
  { id: 'priceAsc', label: 'Price: low to high' },
  { id: 'priceDesc', label: 'Price: high to low' },
  { id: 'power', label: 'Power' },
  { id: 'owned', label: 'Owned first' },
];
const byPrice = (a, b) => price(a) - price(b) || String(a.name).localeCompare(String(b.name));

/** Returns a new sorted array. Unknown sort ids behave like 'priceAsc'. */
export function sortCars(list, sortId = 'class', ctx = {}) {
  const out = list.slice();
  const owned = ctx.owned || new Set();
  switch (sortId) {
    case 'class':
      return out.sort((a, b) => groupOf(a).order - groupOf(b).order || byPrice(a, b));
    case 'priceDesc':
      return out.sort((a, b) => byPrice(b, a));
    case 'power':
      return out.sort((a, b) => powerHp(b) - powerHp(a) || byPrice(a, b));
    case 'owned':
      return out.sort((a, b) => (owned.has(b.id) ? 1 : 0) - (owned.has(a.id) ? 1 : 0) || byPrice(a, b));
    default:
      return out.sort(byPrice);
  }
}

export const FILTER_BASE = [
  { id: 'all', label: 'All' },
  { id: 'owned', label: 'Owned' },
  { id: 'affordable', label: 'Can afford' },
];
/** Filter tabs for a roster: the fixed ones plus one per group that actually has cars. */
export function filtersFor(list) {
  return FILTER_BASE.concat(groupCars(list).map((g) => ({ id: 'group:' + g.id, label: g.label })));
}
export function filterCars(list, filterId = 'all', ctx = {}) {
  const owned = ctx.owned || new Set();
  if (filterId === 'owned') return list.filter((s) => owned.has(s.id));
  if (filterId === 'affordable') return list.filter((s) => owned.has(s.id) || price(s) <= num(ctx.money));
  if (typeof filterId === 'string' && filterId.startsWith('group:')) {
    const id = filterId.slice(6);
    return list.filter((s) => groupOf(s).id === id);
  }
  return list.slice();
}

// ---- stat bars ----------------------------------------------------------------------------------------
export const STAT_KEYS = [
  { key: 'speed', label: 'Top Speed' },
  { key: 'accel', label: 'Acceleration' },
  { key: 'handling', label: 'Handling' },
  { key: 'braking', label: 'Braking' },
];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
// ranges of the real roster (kei truck ... hypercar) for cars that ship without UI stats
const TOP_KMH = [110, 420];
const ZERO_100 = [2.4, 16];
const GRIP = [0.75, 1.35];

/** Bar lengths 0..1. Uses spec.stats (0..10) when present, otherwise derives them from the real figures. */
export function statBars(spec) {
  const s = (spec && spec.stats) || {};
  const out = {};
  const derived = {
    speed: (num(spec?.topSpeedKmh, 160) - TOP_KMH[0]) / (TOP_KMH[1] - TOP_KMH[0]),
    // acceleration feels linear in 1/t: 2.4 s -> 1, 16 s -> 0
    accel: (1 / num(spec?.zeroTo100, 9) - 1 / ZERO_100[1]) / (1 / ZERO_100[0] - 1 / ZERO_100[1]),
    handling: (num(spec?.tire?.grip, 1) - GRIP[0]) / (GRIP[1] - GRIP[0]) - Math.max(0, num(spec?.mass, 1400) - 1400) / 4000,
    braking: (num(spec?.tire?.grip, 1) - GRIP[0]) / (GRIP[1] - GRIP[0]) - Math.max(0, num(spec?.mass, 1400) - 1200) / 5000,
  };
  for (const { key } of STAT_KEYS) {
    const v = s[key];
    out[key] = clamp01(typeof v === 'number' && Number.isFinite(v) ? v / 10 : 0.08 + 0.92 * clamp01(derived[key]));
  }
  return out;
}

const DRIVE = { FWD: 'Front-wheel drive', RWD: 'Rear-wheel drive', AWD: 'All-wheel drive' };
const LAYOUT = {
  i3: 'Inline-3', i4: 'Inline-4', i5: 'Inline-5', i6: 'Inline-6', v6: 'V6', v8: 'V8', v10: 'V10', v12: 'V12', w16: 'W16',
  flat4: 'Flat-4', flat6: 'Flat-6', rotary: 'Rotary', ev: 'Electric', diesel: 'Diesel',
};
const INT = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 });
export const fmtMoney = (n) => (n < 0 ? '-$' : '$') + INT.format(Math.abs(Math.round(num(n))));

/** Real-world spec sheet rows. units: 'kmh' | 'mph'. */
export function specLines(spec, units = 'kmh') {
  const e = (spec && spec.engine) || {};
  const hp = powerHp(spec);
  const lines = [];
  if (hp) lines.push({ label: 'Power', value: `${INT.format(hp)} hp` + (e.powerKw ? ` / ${INT.format(e.powerKw)} kW` : '') });
  if (num(e.torqueNm)) lines.push({ label: 'Torque', value: `${INT.format(e.torqueNm)} Nm` });
  if (num(spec?.mass)) lines.push({ label: 'Weight', value: `${INT.format(spec.mass)} kg` });
  if (spec?.drivetrain) lines.push({ label: 'Drive', value: DRIVE[spec.drivetrain] || String(spec.drivetrain) });
  if (e.layout) lines.push({ label: 'Engine', value: (LAYOUT[e.layout] || String(e.layout).toUpperCase()) + (e.turbo ? ' turbo' : '') });
  if (num(spec?.zeroTo100)) lines.push({ label: '0-100 km/h', value: `${spec.zeroTo100.toFixed(1)} s` });
  if (num(spec?.topSpeedKmh)) {
    lines.push({
      label: 'Top speed',
      value: units === 'mph' ? `${Math.round(spec.topSpeedKmh / 1.609344)} mph` : `${Math.round(spec.topSpeedKmh)} km/h`,
    });
  }
  return lines;
}

const DESCRIBE_MAX = 170;

/** Short pitch: the roster's own text when it has one (or the first sentence of its design notes), otherwise built from the figures. */
export function describe(spec) {
  const own = spec && (spec.tagline || spec.description || spec.blurb || spec.summary);
  if (typeof own === 'string' && own.trim()) return own.trim();
  if (spec && typeof spec.notes === 'string' && spec.notes.trim()) {
    const first = spec.notes.trim().split(/(?<=[.!?])\s+/)[0];
    if (first.length >= 20) return first.length > DESCRIBE_MAX ? first.slice(0, DESCRIBE_MAX - 3).replace(/[\s,;:(-]+\S*$/, '') + '...' : first;
  }
  const hp = powerHp(spec);
  const pw = powerToWeight(spec);
  const drive = spec?.drivetrain ? spec.drivetrain + ' ' : '';
  const mood = pw > 330 ? 'Brutally fast.' : pw > 240 ? 'Seriously quick.' : pw > 160 ? 'Eager and light on its feet.' : 'Honest daily transport.';
  return `${drive}${groupOf(spec).label.toLowerCase()} with ${hp || '?'} hp${spec?.mass ? ' and ' + INT.format(spec.mass) + ' kg' : ''}. ${mood}`;
}

// ---- economy -----------------------------------------------------------------------------------------
export const EARN_HINTS = [
  'Near misses in traffic pay cash when you bank the combo.', // one line: the row is cut with an ellipsis
  'Win Grand Prix races for the big prize money.',
  'Discover landmarks around Greater Vancouver for a finder’s fee.',
];

/** What the shop may offer for a car. freeSpawn = every car can be driven without owning it. */
export function purchaseState(spec, profile, freeSpawn = true) {
  const owned = !!(profile && profile.owned && profile.owned.has(spec.id));
  const cost = Math.max(0, Math.round(num(spec && spec.price)));
  const money = num(profile && profile.money);
  const affordable = money >= cost;
  return {
    owned,
    price: cost,
    usable: owned || !!freeSpawn,
    affordable,
    shortBy: owned ? 0 : Math.max(0, cost - money),
    badge: owned ? 'owned' : freeSpawn ? 'free' : 'locked',
    canBuy: !owned && affordable,
    canSelect: owned || !!freeSpawn,
  };
}

/** Buy through the profile (profile.buyCar spends the money and emits the events). */
export function buy(spec, profile) {
  if (!spec || !profile) return { ok: false, reason: 'unavailable' };
  if (profile.owned.has(spec.id)) return { ok: false, reason: 'owned' };
  if (num(profile.money) < num(spec.price)) return { ok: false, reason: 'funds' };
  return profile.buyCar(spec.id) ? { ok: true, reason: '' } : { ok: false, reason: 'refused' };
}

// ---- misc ---------------------------------------------------------------------------------------------
/** Most-recently-used list (newest first, unique, capped). Returns the same array. */
export function pushRecent(list, id, max = RECENT_MAX) {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  list.unshift(id);
  if (list.length > max) list.length = max;
  return list;
}

/** Signed speed (m/s) a freshly swapped-in car keeps: all of it, up to a share of its own top speed. */
export function carriedSpeed(speed, spec) {
  const cap = (num(spec && spec.topSpeedKmh, 180) / KMH) * CARRY_TOP_SHARE;
  const s = num(speed);
  return Math.sign(s) * Math.min(Math.abs(s), s < 0 ? Math.min(cap, 15) : cap);
}
