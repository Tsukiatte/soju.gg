// Tyre model: combined-slip brush/bristle tyre with relaxation, plus the surface table.
//
// Each wheel carries two bristle deflections (ux along the wheel heading, uy sideways, metres).
// They follow the relaxation-length equations
//     dux/dt = (omega*R - vx) - |vx|/sigmaX * ux        (kappa' = ux / sigmaX)
//     duy/dt = -vy            - |vx|/sigmaY * uy        (tan alpha' = uy / sigmaY)
// which turn into plain springs at standstill (the car holds on a slope, no creep, no jitter)
// and into the usual slip ratio / slip angle at speed. The normalised slips are combined
// (rho = |(kappa'/kappaPeak, tan alpha'/tanAlphaPeak)|) and pushed through one curve that
// peaks at rho = 1 and falls to `slide` when the tyre is sliding, so drive/brake forces and
// cornering forces share one friction ellipse.
//
// The wheel spin is integrated implicitly against the longitudinal bristle (secant stiffness)
// so it is unconditionally stable at 120 Hz for any wheel inertia / gear, and the brake is a
// real friction torque that can hold the wheel at exactly zero.
//
// Public surface: SURFACES, SURFACE_ID, TIRE_SIM, TIRE_ARCADE, slipCurve(), stepTire().
// No imports: usable from Node tests and workers.

/** Surface ids = SURFACE in src/core/config.js (world.ground().surface). */
export const SURFACE_ID = Object.freeze({
  ASPHALT: 0, GRASS: 1, DIRT: 2, SAND: 3, WATER: 4, SNOW: 5, CONCRETE: 6, FOREST: 7, ROCK: 8,
});

/**
 * Per-surface tuning. grip multiplies the tyre friction, roll is the rolling-resistance
 * coefficient (fraction of the wheel load), drag is a viscous drag in 1/s applied to the
 * share of the car carried by wheels on that surface (soft ground / water ploughing).
 */
export const SURFACES = [
  { name: 'asphalt', grip: 1.0, roll: 0.012, drag: 0.0, rough: 0.0 },
  { name: 'grass', grip: 0.62, roll: 0.055, drag: 0.1, rough: 0.012 },
  { name: 'dirt', grip: 0.7, roll: 0.04, drag: 0.05, rough: 0.01 },
  { name: 'sand', grip: 0.55, roll: 0.12, drag: 0.3, rough: 0.008 },
  { name: 'water', grip: 0.4, roll: 0.15, drag: 1.8, rough: 0.0 },
  { name: 'snow', grip: 0.38, roll: 0.05, drag: 0.12, rough: 0.004 },
  { name: 'concrete', grip: 0.97, roll: 0.013, drag: 0.0, rough: 0.0 },
  { name: 'forest', grip: 0.58, roll: 0.08, drag: 0.22, rough: 0.02 },
  { name: 'rock', grip: 0.75, roll: 0.03, drag: 0.02, rough: 0.015 },
];

const SLOPE0 = 1.5; // initial slope of slipCurve (force/peak per unit rho)
const G = 9.81;

/** 'sim' handling: sharp-ish peak, noticeable loss of grip when sliding. */
export const TIRE_SIM = Object.freeze({
  kappaPeak: 0.11, // slip ratio at peak longitudinal force
  tanAlphaPeak: 0.132, // tan(7.5 deg): slip angle at peak cornering force
  sigmaX: 0.3, // longitudinal relaxation length (m)
  sigmaY: 0.5, // lateral relaxation length (m)
  slide: 0.84, // sliding friction / peak friction
  fall: 0.5, // how fast the curve drops past the peak (1/rho)
  rhoCap: 8, // bristles cannot wind up beyond this normalised slip
  dampSpeed: 4, // low-speed bristle damping fades out at this ground speed (m/s)
  dampX: 26, // longitudinal bristle damping per kg of wheel load (1/s)
  dampY: 18, // lateral bristle damping per kg of wheel load (1/s)
});

/** 'arcade' handling (Grand Prix): wider peak, almost no grip loss while sliding. */
export const TIRE_ARCADE = Object.freeze({
  ...TIRE_SIM,
  tanAlphaPeak: 0.158, // tan(9 deg)
  slide: 0.95,
  fall: 0.35,
});

/** Normalised force (0..1) for normalised combined slip rho; peak 1 at rho = 1. */
export function slipCurve(rho, slide, fall) {
  if (rho <= 1) return rho * (SLOPE0 - 0.5 * rho * rho);
  return slide + (1 - slide) * Math.exp(-(rho - 1) * fall);
}

/**
 * Advance one wheel by h seconds.
 * Reads  w.load (N), w.vx / w.vy (contact-patch ground speed along / across the wheel, m/s),
 *        w.muX / w.muY (peak friction incl. surface + load sensitivity), w.driveT / w.brakeT (Nm,
 *        brakeT >= 0 is a friction torque), w.inertia (kg m^2), w.omega, w.ux, w.uy, w.rho.
 * Writes w.omega, w.ux, w.uy, w.rho, w.rhoX, w.rhoY, w.fx, w.fy (N, along / across the wheel).
 */
export function stepTire(w, h, R, P) {
  const N = w.load;
  const hI = h / w.inertia;
  if (!(N > 0)) {
    // airborne: only the drive and brake torques act; bristles relax
    let om = w.omega + hI * w.driveT;
    const db = hI * w.brakeT;
    om = Math.abs(om) <= db ? 0 : om - Math.sign(om) * db;
    w.omega = om;
    w.ux *= 0.7;
    w.uy *= 0.7;
    w.fx = 0;
    w.fy = 0;
    w.rho = 0;
    w.rhoX = 0;
    w.rhoY = 0;
    return;
  }
  const vx = w.vx;
  const vy = w.vy;
  const avx = Math.abs(vx);
  const fmaxX = w.muX * N;
  const fmaxY = w.muY * N;
  const sx = P.sigmaX * P.kappaPeak; // deflection at the peak (m)
  const sy = P.sigmaY * P.tanAlphaPeak;

  // secant stiffness of the longitudinal bristle at the previous slip state
  const rp = w.rho;
  const sec = rp > 1e-3 ? slipCurve(rp, P.slide, P.fall) / rp : SLOPE0;
  const kx = (fmaxX * sec) / sx;

  // low-speed damping so the car does not ring on its bristles when stopped
  const fade = avx < P.dampSpeed ? 1 - avx / P.dampSpeed : 0;
  const massEq = N / G;
  const cx = fade * P.dampX * massEq;
  const cy = fade * P.dampY * massEq;

  // longitudinal bristle + wheel spin, implicit in omega
  const dx = Math.exp((-avx * h) / P.sigmaX);
  const hex = avx > 1e-3 ? ((1 - dx) * P.sigmaX) / avx : h;
  const A = dx * w.ux - hex * vx; // new deflection without the wheel-speed term
  const keff = kx * hex + cx;
  const f0 = kx * A - cx * vx;
  const denom = 1 + hI * R * R * keff;
  const free = (w.omega + hI * (w.driveT - R * f0)) / denom;
  let om = free;
  const tb = w.brakeT;
  if (tb > 0) {
    const s = w.omega > 0 ? 1 : w.omega < 0 ? -1 : free > 0 ? 1 : free < 0 ? -1 : 0;
    if (s === 0) om = 0;
    else {
      om = (w.omega + hI * (w.driveT - s * tb - R * f0)) / denom;
      if (om * s <= 0) om = 0; // the brake stopped the wheel inside this step: it is held
    }
  }
  let ux = A + hex * R * om;

  // lateral bristle
  const dy = Math.exp((-avx * h) / P.sigmaY);
  const hey = avx > 1e-3 ? ((1 - dy) * P.sigmaY) / avx : h;
  let uy = dy * w.uy - hey * vy;

  // combined slip
  let rx = ux / sx;
  let ry = uy / sy;
  let rho = Math.sqrt(rx * rx + ry * ry);
  if (rho > P.rhoCap) {
    const k = P.rhoCap / rho;
    ux *= k;
    uy *= k;
    rx *= k;
    ry *= k;
    rho = P.rhoCap;
  }
  let fx = 0;
  let fy = 0;
  if (rho > 1e-9) {
    const g = slipCurve(rho, P.slide, P.fall) / rho;
    fx = fmaxX * g * rx;
    fy = fmaxY * g * ry;
  }
  fx += cx * (om * R - vx);
  fy -= cy * vy;
  const e = Math.sqrt((fx * fx) / (fmaxX * fmaxX) + (fy * fy) / (fmaxY * fmaxY));
  if (e > 1) {
    fx /= e;
    fy /= e;
  }
  w.omega = om;
  w.ux = ux;
  w.uy = uy;
  w.rho = rho;
  w.rhoX = rx;
  w.rhoY = ry;
  w.fx = fx;
  w.fy = fy;
}
