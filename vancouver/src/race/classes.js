// Speed classes and AI difficulty levels of the race mode. Pure ES module (no three, no DOM):
// shared by race.js, ai.js, the UI screens and the Node simulation (tools/sim_race.mjs).
//
//   SPEED_CLASSES[id] = {label, topKmh, zeroTo100, skill}
//   DIFFICULTY[id]    = {label, grip, brake, rubber, mistakes}     id: 'easy' | 'normal' | 'hard'
//   raceSpec(spec, speedClass) -> CarSpec tuned to the class pace (better cars keep a small edge)

export const SPEED_CLASSES = {
  street: { label: 'Street', topKmh: 150, zeroTo100: 7.4, skill: 0.86 },
  sport: { label: 'Sport', topKmh: 195, zeroTo100: 5.6, skill: 0.93 },
  unlimited: { label: 'Unlimited', topKmh: 250, zeroTo100: 4.2, skill: 1.0 },
};

// grip / brake: share of the car's measured cornering / braking limit the AI plans with.
// rubber: strength of the catch-up band (share of target speed). spread: pace lost per grid slot.
export const DIFFICULTY = {
  easy: { label: 'Easy', grip: 0.72, brake: 0.64, top: 0.93, rubber: 0.1, spread: 0.012 },
  normal: { label: 'Normal', grip: 0.85, brake: 0.75, top: 0.975, rubber: 0.07, spread: 0.009 },
  hard: { label: 'Hard', grip: 0.95, brake: 0.85, top: 1.0, rubber: 0.04, spread: 0.006 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Race-tuned copy of a car spec: every car lands near the class pace, better cars keep a small edge. */
export function raceSpec(spec, speedClass) {
  const c = SPEED_CLASSES[speedClass] || SPEED_CLASSES.sport;
  if (!spec) return { id: 'racer', name: 'Racer', topSpeedKmh: c.topKmh, zeroTo100: c.zeroTo100 };
  const relTop = clamp(((spec.topSpeedKmh ?? 200) - 160) / 170, 0, 1);
  const relAcc = clamp((9 - (spec.zeroTo100 ?? 7)) / 6, 0, 1);
  return { ...spec, topSpeedKmh: c.topKmh * (0.96 + 0.08 * relTop), zeroTo100: c.zeroTo100 * (1.07 - 0.14 * relAcc) };
}
