// Swimmable traffic invariant (pure, no imports).
//
// A carriageway = the lanes going one way on one road edge, lanes 0..n-1, cars given as
// { lane, d (m along the edge, centre), half: { z: half length } }.
//
// Invariant, with L = car length (m) and dv = player speed minus traffic speed (m/s, >= 0):
//   n = 1 : every bumper-to-bumper headway >= G1 = 2 * L + 8 + 1.0 * dv
//           (room to tuck in behind a car and pass it).
//   n >= 2: no "wall": there is no window [s, s + G] (G = L + 6 + 0.6 * dv) in which every
//           lane has a car body inside it. So at every station along the road at least one
//           lane is clear for G metres, and because windows slide continuously, the clear lane
//           of one stretch overlaps the clear lane of the next by at least G - STAGGER where
//           STAGGER = L (two adjacent openings are never offset by more than one car length
//           without a common clear stretch), i.e. a path from one opening to the next exists.
//           Two cars pacing side by side on a two-lane road is a wall and is rejected.
// Cost: O(k log k) for k cars on the carriageway (sort + sweep), k is small (< 40).

export const SWIM_BASE_GAP = 6; // m beyond one car length for the multi-lane window
export const SWIM_DV_GAIN = 0.6; // s: window grows with the speed difference
export const SWIM_HEADWAY_BASE = 8; // m beyond two car lengths for one-lane roads
export const SWIM_HEADWAY_DV_GAIN = 1.0; // s

export function swimGap(lanes, carLen, dv) {
  const v = Math.max(0, dv || 0);
  return lanes <= 1
    ? 2 * carLen + SWIM_HEADWAY_BASE + SWIM_HEADWAY_DV_GAIN * v
    : carLen + SWIM_BASE_GAP + SWIM_DV_GAIN * v;
}

/** Number of violations of the invariant on one carriageway (0 = swimmable). */
export function swimViolations(cars, lanes, carLen = 4.6, dv = 0) {
  if (!(lanes > 0) || cars.length === 0) return 0;
  const G = swimGap(lanes, carLen, dv);
  const iv = [];
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    const h = c.half?.z ?? carLen / 2;
    iv.push({ lane: Math.max(0, Math.min(lanes - 1, c.lane | 0)), a: c.d - h, b: c.d + h });
  }
  iv.sort((p, q) => p.a - q.a);
  let bad = 0;
  if (lanes <= 1) {
    for (let i = 1; i < iv.length; i++) if (iv[i].a - iv[i - 1].b < G) bad++;
    return bad;
  }
  // window [s, s + G] touches a body [a, b] iff a <= s + G and b >= s. Walls can only start
  // at a body's rear end, so testing s = each b - G .. checking windows ending at each a suffices:
  // test the window [a_i - G, a_i] ... use windows starting at every body front edge minus G.
  const seen = new Array(lanes);
  for (let i = 0; i < iv.length; i++) {
    const s = iv[i].a - G; // window [s, s+G] ending at this car's rear: worst case placements
    for (const t of [s, iv[i].a, iv[i].b - G, iv[i].b]) {
      seen.fill(false);
      let k = 0;
      for (let j = 0; j < iv.length; j++) {
        const o = iv[j];
        if (o.a <= t + G && o.b >= t && !seen[o.lane]) { seen[o.lane] = true; k++; }
      }
      if (k >= lanes) { bad++; break; }
    }
  }
  return bad;
}

// ---- squeeze room (all levels): lateral clearance between two cars alongside in neighbouring lanes.
// Widest player car: 1.933 m real (src/garage/standins.js) x 0.84 draw scale = 1.62 m, rounded up to 1.65 m.
// Corridor between the two traffic bodies = player width + 0.5 m on each side.
export const SQUEEZE_PLAYER_W = 1.65;
export const SQUEEZE_MARGIN = 0.5;
export const SQUEEZE_GAP = SQUEEZE_PLAYER_W + 2 * SQUEEZE_MARGIN; // 2.65 m body to body
export const SQUEEZE_EDGE = 0.1; // a nudged car keeps its body this far inside its own lane

/** Desired-speed factor per traffic level (applied to the road's cruise speed). Big road = 2+ lanes one way. */
export function levelSpeedFactor(level, bigRoad) {
  if (level === 'swimmable') return bigRoad ? 0.68 : 0.85;
  if (level === 'heavy') return bigRoad ? 0.78 : 0.9;
  return 1;
}

/** Cheap seeded hash 0..1 of (edge id, block index): the same stretch gets the same pattern both ways. */
export function swimHash(id, k) {
  let h = 2166136261 ^ (k * 374761393);
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Swimmable pattern of the 120 m block of an edge containing distance d (measured from the A end). */
export const SWIM_BLOCK = 120;
export function swimPattern(id, dA) {
  const k = Math.floor(dA / SWIM_BLOCK);
  const r = swimHash(id, k);
  return { k, kind: r < 0.3 ? 'zigzag' : r < 0.55 ? 'platoon' : r < 0.8 ? 'convoy' : 'lone', r };
}

/** True when adding `cand` keeps the carriageway swimmable. */
export function swimAllows(cars, cand, lanes, carLen = 4.6, dv = 0) {
  return swimViolations(cars.concat([cand]), lanes, carLen, dv) === 0;
}
