// Race item definitions: the item set, every tuning number, the position-weighted roulette table
// and the HUD icons. Pure module (no three, no DOM): used by src/race/items.js in the browser and by
// tools/test_items.mjs in Node.
//
// Public surface:
//   ITEMS, ITEM_IDS            item catalogue { id, name, blurb, charges, aim, color }
//   T                          tuning constants (seconds, metres, m/s^2) for items, boxes and pads
//   WEIGHT_RANKS, WEIGHTS      roulette anchors: weight of each item at 5 normalised ranks
//   effectiveRank(pos, of, gapToLeader) -> 0..1      0 = leader, 1 = last (shrunk when the pack is tight)
//   itemWeights(rank, ctx) -> { id: weight }         ctx: { stormLocked, of }
//   rollItem(pos, of, rand, ctx) -> id               rand: () => [0,1)
//   itemIcon(id) -> data URL (SVG, 64x64 viewBox)    for <img src>, CSS background or canvas drawImage
//   itemInfo(id) -> { item, name, icon, color }      the payload fragment used in itemGot / itemUsed
//
// The set is original to this game (Vancouver flavour): coffee, gulls, rain, cones, foghorns, the SkyTrain.

export const ITEMS = Object.freeze({
  double_double: {
    id: 'double_double', name: 'Double Double', charges: 1, aim: 'self', color: '#c8743a',
    blurb: 'One strong boost.',
  },
  triple_shot: {
    id: 'triple_shot', name: 'Triple Shot', charges: 3, aim: 'self', color: '#e0a060',
    blurb: 'A tray of three coffees: three boosts.',
  },
  seagull: {
    id: 'seagull', name: 'Seagull', charges: 1, aim: 'ahead', color: '#e8eef5',
    blurb: 'Flies up the route and dive-bombs the racer ahead. Boost as it dives to dodge it.',
  },
  puddle: {
    id: 'puddle', name: 'Puddle', charges: 1, aim: 'behind', color: '#3aa0e8',
    blurb: 'Dropped behind you: whoever hits it aquaplanes.',
  },
  traffic_cone: {
    id: 'traffic_cone', name: 'Traffic Cone', charges: 1, aim: 'both', color: '#ff6a13',
    blurb: 'Lobbed ahead, or dropped behind while holding look-back / brake.',
  },
  umbrella: {
    id: 'umbrella', name: 'Umbrella', charges: 1, aim: 'self', color: '#ffc400',
    blurb: 'Shield: absorbs one hit within 8 seconds.',
  },
  foghorn: {
    id: 'foghorn', name: 'Foghorn', charges: 1, aim: 'area', color: '#ff5a4a',
    blurb: 'Shockwave that shoves and slows everyone within 18 m and scares gulls away.',
  },
  storm_cloud: {
    id: 'storm_cloud', name: 'Storm Cloud', charges: 1, aim: 'allAhead', color: '#7d8aa0',
    blurb: 'Rains on every racer ahead of you for 4 seconds.',
  },
  express: {
    id: 'express', name: 'Express', charges: 1, aim: 'self', color: '#2f7bff',
    blurb: 'Five seconds of auto-steered, invulnerable top speed.',
  },
});

export const ITEM_IDS = Object.freeze(Object.keys(ITEMS));

/** Every tuning number of the item system in one place. */
export const T = {
  // boxes
  BOX_PICK_RADIUS: 2.3, // m, car centre to box centre (xz)
  BOX_RESPAWN: 4.0, // s
  BOX_POP: 0.35, // s respawn pop animation
  BOX_SPACING: 2.5, // m between boxes of a row
  BOX_EDGE_MARGIN: 1.5, // m kept free at each kerb
  BOX_HOVER: 0.95, // m, crate centre above the road
  ROULETTE: 1.2, // s
  // pads
  PAD_LENGTH: 6.0,
  PAD_WIDTH: 3.6,
  PAD_BOOST_SECONDS: 1.5,
  PAD_BOOST_ACCEL: 5,
  PAD_COOLDOWN: 1.0,
  // boosts (accel is what vehicle.boost(accel, seconds) receives)
  COFFEE_SECONDS: 2.2,
  COFFEE_ACCEL: 6.5,
  TRIPLE_SECONDS: 1.8,
  TRIPLE_ACCEL: 5,
  // seagull
  GULL_MIN_SPEED: 44, // m/s along the route
  GULL_CLOSING: 16, // m/s faster than its target at least
  GULL_HEIGHT: 6.5, // m cruise height above the road
  GULL_DIVE_RANGE: 16, // m behind the target at which it starts the dive
  GULL_DIVE_TIME: 0.6, // s
  GULL_DODGE_WINDOW: 0.4, // s before impact in which a running boost makes it miss
  GULL_SPIN: 1.2, // s
  GULL_LIFE: 9, // s without reaching anyone
  GULL_WARN_RANGE: 70, // m: victim gets the 'itemWarning' event
  // puddle
  PUDDLE_RADIUS: 2.3,
  PUDDLE_DROP: 5.0, // m behind the car centre
  PUDDLE_SPIN: 1.0,
  PUDDLE_LIFE: 40,
  PUDDLE_HITS: 2, // dries up after this many victims
  PUDDLE_ARM: 0.15, // s before it is live (and the dropper is immune for OWNER_IMMUNE)
  // cone
  CONE_BUMP: 0.5, // s of 'bump'
  CONE_LOB_SPEED: 21, // m/s forward relative to the car
  CONE_LOB_UP: 7.5, // m/s
  CONE_GRAVITY: 20,
  CONE_DROP: 4.5, // m behind the car centre
  CONE_LIFE: 60,
  CONE_RADIUS: 0.45,
  CONE_DEFAULT_FORWARD: true, // plain press lobs it ahead; look-back / brake held drops it behind
  MAX_HAZARDS: 14,
  OWNER_IMMUNE: 2.5, // s the dropper cannot trigger an own hazard
  // umbrella
  UMBRELLA_SECONDS: 8,
  // foghorn
  FOGHORN_RADIUS: 18,
  FOGHORN_SLOW: 0.9,
  FOGHORN_SHOVE: 5.5, // m/s at the centre, falls to half at the rim
  FOGHORN_RING_TIME: 0.55,
  // storm cloud
  STORM_SECONDS: 4,
  STORM_COOLDOWN: 28, // s before another one can be rolled
  // express
  EXPRESS_SECONDS: 5,
  EXPRESS_ACCEL: 7,
  EXPRESS_KNOCK: 0.6, // s 'bump' for racers it rams
  // hit rules
  INVULN_AFTER: 2.0, // s of invulnerability after the effect of a hit ends
  MIN_HIT_GAP: 3.0, // s: two hits on one racer are never closer than this
  CONTROL_LOSS_MAX: 1.5, // s: longest 'spin' any item may cause
  BLOCK_GRACE: 1.0, // s of invulnerability after a shield absorbed something
  // AI
  AI_REACT_MIN: 0.45,
  AI_REACT_MAX: 1.3,
  AI_THINK: 0.2, // s between evaluations
};

// Roulette table. Columns = normalised rank 0 (leader), 0.25, 0.5, 0.75, 1 (last). Leaders get
// defensive items, the back of the pack gets catch-up items.
export const WEIGHT_RANKS = [0, 0.25, 0.5, 0.75, 1];
export const WEIGHTS = Object.freeze({
  double_double: [10, 22, 26, 22, 14],
  triple_shot: [0, 3, 10, 18, 22],
  seagull: [0, 12, 18, 16, 10],
  puddle: [30, 18, 8, 3, 0],
  traffic_cone: [28, 20, 12, 5, 2],
  umbrella: [26, 15, 9, 5, 2],
  foghorn: [6, 10, 12, 10, 6],
  storm_cloud: [0, 0, 2, 8, 13],
  express: [0, 0, 0, 5, 15],
});
const TIGHT_PACK_GAP = 120; // m to the leader below which catch-up items fade out

/** 0 = leader … 1 = last. A racer close to the leader is treated as nearer the front (less catch-up). */
export function effectiveRank(pos, of, gapToLeader = Infinity) {
  if (!(of > 1)) return 0.5;
  const r = Math.min(1, Math.max(0, (pos - 1) / (of - 1)));
  const g = Math.min(1, Math.max(0, gapToLeader / TIGHT_PACK_GAP));
  return r * (0.5 + 0.5 * g);
}

/** Weights of every item at a normalised rank. ctx.stormLocked removes the storm cloud. */
export function itemWeights(rank, ctx = {}) {
  const r = Math.min(1, Math.max(0, rank));
  let k = 0;
  while (k < WEIGHT_RANKS.length - 2 && r > WEIGHT_RANKS[k + 1]) k++;
  const f = (r - WEIGHT_RANKS[k]) / (WEIGHT_RANKS[k + 1] - WEIGHT_RANKS[k]);
  const out = {};
  for (const id of ITEM_IDS) {
    const w = WEIGHTS[id];
    out[id] = w[k] + (w[k + 1] - w[k]) * f;
  }
  if (ctx.stormLocked) out.storm_cloud = 0;
  if (ctx.of != null && ctx.of < 2) {
    // alone on the track: nothing that needs an opponent
    out.seagull = out.puddle = out.traffic_cone = out.foghorn = out.storm_cloud = out.umbrella = 0;
  }
  return out;
}

/** Roll the roulette for a racer in position `pos` of `of`. */
export function rollItem(pos, of, rand = Math.random, ctx = {}) {
  const w = itemWeights(effectiveRank(pos, of, ctx.gapToLeader), { ...ctx, of });
  let total = 0;
  for (const id of ITEM_IDS) total += w[id];
  if (!(total > 0)) return 'double_double';
  let x = rand() * total;
  for (const id of ITEM_IDS) {
    x -= w[id];
    if (x < 0) return id;
  }
  return 'double_double';
}

// ---------------------------------------------------------------------------------------- icons
const INK = '#0b1020';
const cup = (x, y, s) =>
  `<g transform="translate(${x} ${y}) scale(${s})">` +
  `<path d="M-13 -14h26l-4 34h-18z" fill="#f6f1e7" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
  `<path d="M-11.6 -3h23.2l-1.5 13h-20.2z" fill="#b4532a"/>` +
  `<path d="M-4 0l4 5l4-5l-2.6 0.4l-1.4-2.6l-1.4 2.6z" fill="#ffd9a0"/>` +
  `<rect x="-16" y="-21" width="32" height="8" rx="3" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
  `</g>`;

const ICON_BODY = {
  double_double:
    `<path d="M26 12q4-4 0-9M36 12q4-4 0-9" stroke="#ffffff" stroke-width="3" fill="none" stroke-linecap="round"/>` +
    cup(32, 39, 1.05),
  triple_shot:
    `<path d="M4 50h56l-4 9H8z" fill="#8a5a36" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    cup(14, 35, 0.62) + cup(50, 35, 0.62) + cup(32, 31, 0.74),
  seagull:
    `<path d="M24 40L6 12l18 6l18 16z" fill="#c9d3dc" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M6 12l9 3l-3 7z" fill="${INK}"/>` +
    `<path d="M20 41L7 46l12 3z" fill="#ffffff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<ellipse cx="33" cy="42" rx="15" ry="8.5" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
    `<circle cx="47" cy="34" r="7.5" fill="#ffffff" stroke="${INK}" stroke-width="3"/>` +
    `<path d="M53 31l10 4.5l-10 3z" fill="#ffc400" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<circle cx="48.5" cy="32.5" r="1.8" fill="${INK}"/>` +
    `<path d="M28 50v6M36 50v6" stroke="#ff9a3a" stroke-width="3" stroke-linecap="round"/>`,
  puddle:
    `<path d="M32 4q9 12 9 18a9 9 0 0 1-18 0q0-6 9-18z" fill="#7fd0ff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<ellipse cx="32" cy="47" rx="28" ry="12" fill="#2f8fe0" stroke="${INK}" stroke-width="3"/>` +
    `<ellipse cx="32" cy="47" rx="16" ry="6" fill="none" stroke="#9fdcff" stroke-width="2.5"/>` +
    `<ellipse cx="21" cy="42" rx="7" ry="2" fill="#e6f6ff"/>`,
  traffic_cone:
    `<rect x="8" y="50" width="48" height="9" rx="2.5" fill="#e2520c" stroke="${INK}" stroke-width="3"/>` +
    `<path d="M27 6h10l10 44H17z" fill="#ff6a13" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M24.4 20h15.2l2.4 10H22z" fill="#ffffff"/><path d="M20.2 38h23.6l1.6 7H18.6z" fill="#ffffff"/>`,
  umbrella:
    `<path d="M32 34v17a5.5 5.5 0 0 0 11 0" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M32 34v17a5.5 5.5 0 0 0 11 0" fill="none" stroke="#c9d3dc" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M4 35a28 26 0 0 1 56 0q-7-7-14 0q-7-7-14 0q-7-7-14 0q-7-7-14 0z" fill="#ffc400" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M18 35q2-18 14-26q-1 14 0 26q-7-7-14 0z" fill="#1c64d8"/>` +
    `<path d="M46 35q7-7 14 0a28 26 0 0 0-28-26q12 8 14 26z" fill="#1c64d8"/>` +
    `<path d="M4 35a28 26 0 0 1 56 0q-7-7-14 0q-7-7-14 0q-7-7-14 0q-7-7-14 0z" fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M32 9V4" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`,
  foghorn:
    `<path d="M6 26h14l22-14v40L20 38H6z" fill="#ff5a4a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M6 26h8v12H6z" fill="#ffc400" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M14 38l3 14h8l-3-14" fill="#c9d3dc" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M48 22q6 10 0 20M54 15q10 17 0 34" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>`,
  storm_cloud:
    `<path d="M16 38a10 10 0 0 1 1-20a14 14 0 0 1 27-3a11.5 11.5 0 0 1 4 23z" fill="#5d6a80" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M19 31a6 6 0 0 1 2-10a10 10 0 0 1 17-3" fill="none" stroke="#8b98ad" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M35 33L24 48h8l-4 14l16-19h-8l5-10z" fill="#ffd23a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M14 45l-3 8M50 44l-3 8" stroke="#7fd0ff" stroke-width="3.5" stroke-linecap="round"/>`,
  express:
    `<path d="M3 20h14M1 32h10M3 44h14" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>` +
    `<path d="M16 16h20q26 2 26 20q0 10-14 10H16z" fill="#f4f7fb" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<path d="M16 34h45.6q-1 12-13.6 12H16z" fill="#2f7bff"/>` +
    `<path d="M38 21q14 2 18 10H38z" fill="${INK}"/>` +
    `<rect x="20" y="21" width="13" height="10" rx="2" fill="#16305e"/>` +
    `<path d="M16 16h20q26 2 26 20q0 10-14 10H16z" fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
    `<circle cx="26" cy="50" r="5" fill="${INK}"/><circle cx="46" cy="50" r="5" fill="${INK}"/>` +
    `<path d="M50 39h8" stroke="#ffc400" stroke-width="3.5" stroke-linecap="round"/>`,
};

const iconCache = new Map();
/** SVG source of an icon (64x64 viewBox, transparent background). */
export function itemIconSvg(id) {
  const body = ICON_BODY[id] ?? ICON_BODY.double_double;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${body}</svg>`;
}
/** Icon as a data URL, cached. */
export function itemIcon(id) {
  let u = iconCache.get(id);
  if (!u) {
    u = 'data:image/svg+xml;utf8,' + encodeURIComponent(itemIconSvg(id));
    iconCache.set(id, u);
  }
  return u;
}
/** Payload fragment for itemGot / itemUsed / itemHit: { item, name, icon, color }. */
export function itemInfo(id) {
  const d = ITEMS[id];
  return { item: id, name: d ? d.name : id, icon: itemIcon(id), color: d ? d.color : '#ffffff' };
}
