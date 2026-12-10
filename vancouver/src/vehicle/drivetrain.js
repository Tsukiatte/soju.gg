// Powertrain + physical parameters derived from a CarSpec (docs/ARCHITECTURE.md 6.4).
//
//   vehicleParams(spec)       CarSpec -> flat object of physical parameters (dimensions, mass split,
//                             suspension, grip, aero, gearing), self-calibrated so that the simulated
//                             0-100 km/h time and top speed land on spec.zeroTo100 / spec.topSpeedKmh.
//   buildEngine(engineSpec)   torque curve from peak power / peak torque / idle / redline.
//   class Drivetrain          clutch-less gearbox: automatic shifting (or shiftUp/shiftDown),
//                             launch "clutch", rev limiter, engine braking -> wheel torque.
//   specFromResearch(raw)     raw/research/cars.json record -> CarSpec (used until src/vehicle/cars lands,
//                             and by tools/test_vehicle.mjs).
// No three import: pure numbers.

const G = 9.81;
const RHO_AIR = 1.2;
const RPM2RAD = Math.PI / 30;
const RAD2RPM = 30 / Math.PI;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---- tuning constants -----------------------------------------------------------------------
const ROLLING_COEFF = 0.013; // used by the calibration (asphalt)
const LAUNCH_CAL = 0.95; // the 1-D calibration aims at this fraction of the real 0-100 time
const TOP_SPEED_MARGIN = 1.04; // drag is trimmed so the car could reach this multiple of its top speed
const MIN_SHIFT_GAP = 0.45; // s between automatic shifts
const EFF_RANGE = [0.5, 1.12]; // allowed drivetrain "efficiency" (absorbs torque-curve shape errors)
const MAX_LAUNCH_GRIP = 1.5; // extra longitudinal grip under power for cars that out-launch their tyres

// per-class defaults: suspension frequency (Hz), drag coefficient, downforce coefficient (x frontal
// area), gear-shift time (s), brake strength relative to the grip limit
const CLASS = {
  compact: { hz: 1.7, cd: 0.31, cl: 0.06, shift: 0.22 },
  hatch: { hz: 1.75, cd: 0.32, cl: 0.08, shift: 0.2 },
  sedan: { hz: 1.65, cd: 0.29, cl: 0.06, shift: 0.22 },
  coupe: { hz: 1.85, cd: 0.31, cl: 0.14, shift: 0.18 },
  sports: { hz: 2.05, cd: 0.33, cl: 0.38, shift: 0.13 },
  muscle: { hz: 1.8, cd: 0.36, cl: 0.16, shift: 0.18 },
  super: { hz: 2.3, cd: 0.34, cl: 0.85, shift: 0.09 },
  suv: { hz: 1.55, cd: 0.38, cl: 0.03, shift: 0.24 },
  truck: { hz: 1.5, cd: 0.44, cl: 0.0, shift: 0.26 },
  van: { hz: 1.5, cd: 0.4, cl: 0.0, shift: 0.28 },
  bus: { hz: 1.3, cd: 0.6, cl: 0.0, shift: 0.4 },
  kart: { hz: 2.6, cd: 0.7, cl: 0.1, shift: 0.1 },
};

/** Torque curve built from the headline figures. Returns {idle, redline, peakTorque, torque(rpm), friction(rpm), launchRpm, inertia}. */
export function buildEngine(e = {}) {
  const idle = e.idle ?? 800;
  const redline = Math.max(e.redline ?? 6500, idle + 1500);
  const power = (e.powerKw ?? 110) * 1000;
  const ev = e.layout === 'ev';
  let peak = e.torqueNm ?? power / (0.7 * redline * RPM2RAD);
  let torque;
  let launchRpm;
  if (ev) {
    const base = (power / peak) * RAD2RPM; // constant torque below, constant power above
    torque = (rpm) => (rpm <= base ? peak : (peak * base) / rpm) * (rpm > redline ? 0 : 1);
    launchRpm = idle;
  } else {
    const rpmP = redline * (e.turbo ? 0.86 : 0.92); // engine speed of peak power
    const tP = power / (rpmP * RPM2RAD);
    if (peak < tP * 1.02) peak = tP * 1.02;
    const knee = (rpmP * tP) / peak; // above this the curve follows constant power
    const rpmLow = clamp(knee * 0.55, idle + 600, e.turbo ? Math.min(redline * 0.4, 2800) : redline * 0.45);
    torque = (rpm) => {
      if (rpm < rpmLow) {
        const t = clamp((rpm - idle) / (rpmLow - idle), 0, 1);
        return peak * (0.72 + 0.28 * t * t * (3 - 2 * t));
      }
      if (rpm <= knee) return peak;
      if (rpm <= rpmP) return (peak * knee) / rpm;
      const o = (rpm - rpmP) / (redline - rpmP);
      return tP * (rpmP / rpm) * Math.max(0, 1 - 0.4 * o * o);
    };
    launchRpm = clamp(Math.max(rpmLow, 0.42 * redline), idle + 800, Math.max(knee, idle + 800));
  }
  return {
    idle,
    redline,
    ev,
    peakTorque: peak,
    powerW: power,
    torque,
    /** engine braking torque (Nm, positive number) with the throttle closed */
    friction: (rpm) => peak * (0.03 + 0.09 * (rpm / redline)),
    launchRpm,
    inertia: ev ? 0.06 : clamp(0.1 + power / 1.6e6, 0.12, 0.45), // rotor, or crank + flywheel (kg m^2)
  };
}

function shiftPoints(gears, eng) {
  const out = [];
  for (let i = 0; i < gears.length - 1; i++) {
    const drop = gears[i + 1] / gears[i];
    let at = eng.redline * 0.985;
    for (let rpm = eng.redline * 0.5; rpm < eng.redline * 0.985; rpm += 50) {
      if (eng.torque(rpm) * gears[i] <= eng.torque(rpm * drop) * gears[i + 1]) {
        at = rpm;
        break;
      }
    }
    out.push(at);
  }
  out.push(eng.redline * 0.985);
  return out;
}

/** 1-D launch simulation used for calibration: seconds to reach vTarget (m/s) from rest. */
function launchTime(p, eng, eff, launchGrip, vTarget) {
  const R = p.R;
  const dt = 0.01;
  const mRot = (4 * p.wheelInertia) / (R * R);
  const n = p.gears.length;
  let v = 0;
  let t = 0;
  let gear = 1;
  let shiftT = 0;
  let a = 0;
  while (v < vTarget && t < 80) {
    const ratio = p.gears[gear - 1] * p.final;
    const rpmW = (v / R) * ratio * RAD2RPM;
    let F = 0;
    let mEq = p.mass + mRot;
    if (shiftT > 0) shiftT -= dt;
    else {
      const rpm = Math.max(rpmW, eng.launchRpm);
      F = (eng.torque(Math.min(rpm, eng.redline)) * ratio * eff) / R;
      if (rpmW >= eng.launchRpm) mEq += (eng.inertia * ratio * ratio) / (R * R);
      if (gear < n && rpmW > p.shiftRpm[gear - 1]) {
        gear++;
        shiftT = p.shiftTime;
      }
    }
    const W = p.mass * G + 0.5 * RHO_AIR * p.clA * v * v;
    const transfer = (p.mass * Math.max(a, 0) * p.cgH) / p.L;
    let nd = W;
    if (p.drive === 'FWD') nd = W * p.frontWeight - transfer;
    else if (p.drive === 'RWD') nd = W * (1 - p.frontWeight) + transfer;
    const fMax = p.muX * launchGrip * nd * 0.96;
    if (F > fMax) {
      F = fMax;
      mEq = p.mass;
    }
    a = (F - 0.5 * RHO_AIR * p.cdA * v * v - p.mass * G * ROLLING_COEFF) / mEq;
    v += a * dt;
    t += dt;
  }
  return t;
}

/** Physical parameters for a CarSpec. Tolerates missing fields (sensible mid-size-car defaults). */
export function vehicleParams(spec = {}) {
  const d = spec.dims || {};
  const cls = CLASS[spec.class] ? spec.class : 'sedan';
  const c = CLASS[cls];
  const p = {};
  p.cls = cls;
  p.length = d.length ?? 4.5;
  p.width = d.width ?? 1.8;
  p.height = d.height ?? 1.45;
  p.L = d.wheelbase ?? p.length * 0.59;
  p.trackF = d.trackF ?? p.width * 0.86;
  p.trackR = d.trackR ?? p.trackF;
  p.clearance = d.clearance ?? 0.14;
  p.R = ((spec.tire?.radius ?? 0.33) + (spec.tireRear?.radius ?? spec.tire?.radius ?? 0.33)) / 2;
  p.tireWidth = spec.tire?.width ?? 0.215;
  p.mass = spec.mass ?? 1400;
  p.drive = spec.drivetrain === 'FWD' || spec.drivetrain === 'AWD' ? spec.drivetrain : 'RWD';
  p.frontWeight = clamp(spec.weightDistFront ?? spec.weightFront ?? (p.drive === 'FWD' ? 0.61 : p.drive === 'AWD' ? 0.56 : 0.52), 0.35, 0.68);
  p.cgH = clamp(0.25 * p.height + 0.17, 0.38, 0.8);
  p.awdFront = spec.awdFront ?? 0.4; // nominal torque share of the front axle (AWD)

  // inertia (box approximation, kg m^2): pitch about the right axis, yaw about up, roll about forward
  p.Ipitch = (p.mass / 12) * (p.length * p.length + p.height * p.height);
  p.Iyaw = (p.mass / 12) * (p.length * p.length + p.width * p.width) * 0.92;
  p.Iroll = (p.mass / 12) * (p.width * p.width + p.height * p.height) * 1.1;
  p.wheelInertia = clamp(12 * p.R * p.R * (1 + (p.tireWidth - 0.2) * 2), 0.8, 4.5);

  // suspension
  p.susHzF = c.hz;
  p.susHzR = c.hz * 1.08; // "flat ride": rear a little stiffer
  p.susDampBump = 0.5; // damping ratios
  p.susDampRebound = 0.78;
  p.susBump = clamp(0.085 + p.clearance * 0.4, 0.1, 0.24); // travel from rest to the bump stop (m)
  p.arbRatio = cls === 'truck' || cls === 'suv' ? 0.55 : 0.75; // anti-roll bar stiffness / spring stiffness

  // grip: real skid-pad / braking figures compressed into a fun, forgiving range
  const latG = spec.lateralG ?? spec.tire?.grip ?? 0.9;
  const brkG = spec.brakingG ?? latG * 1.08;
  p.muY = clamp(0.66 + 0.4 * latG, 0.93, 1.13);
  p.muX = clamp(0.6 + 0.45 * brkG, 0.94, 1.1);
  p.loadSens = 0.16; // friction lost per 100 % of extra wheel load

  // aero
  const area = 0.82 * p.width * p.height;
  p.cdA = (spec.aero?.cd ?? c.cd) * area;
  p.clA = (spec.aero?.cl ?? c.cl) * area;

  // gearing
  const e = spec.engine || {};
  p.gears = Array.isArray(spec.gears) && spec.gears.length ? spec.gears.slice() : [3.4, 2.0, 1.4, 1.03, 0.82, 0.66];
  p.final = spec.finalDrive ?? 3.9;
  p.reverse = p.gears[0] * 0.92;
  p.shiftTime = e.layout === 'ev' ? 0 : c.shift;
  p.vmax = (spec.topSpeedKmh ?? 200) / 3.6;
  p.maxSteer = (cls === 'truck' || cls === 'bus' ? 38 : 35) * (Math.PI / 180);

  const eng = buildEngine(e);
  p.engine = eng;
  p.shiftRpm = shiftPoints(p.gears, eng);

  // --- calibration 1: top gear must be able to reach the top speed below the redline
  const vT = p.vmax * TOP_SPEED_MARGIN;
  const top = p.gears[p.gears.length - 1];
  const vRed = ((eng.redline * 0.985 * RPM2RAD) / (top * p.final)) * p.R;
  if (vRed < vT) p.final *= vRed / vT;

  // --- calibration 2: drivetrain efficiency (and launch grip) from the 0-100 km/h time
  p.eff = 0.88;
  p.launchGrip = 1;
  const t100 = spec.zeroTo100;
  if (t100 > 0) {
    const want = t100 * LAUNCH_CAL;
    const v100 = 100 / 3.6;
    while (p.launchGrip < MAX_LAUNCH_GRIP && launchTime(p, eng, EFF_RANGE[1], p.launchGrip, v100) > want) p.launchGrip += 0.05;
    let lo = EFF_RANGE[0];
    let hi = EFF_RANGE[1];
    for (let i = 0; i < 16; i++) {
      const mid = 0.5 * (lo + hi);
      if (launchTime(p, eng, mid, p.launchGrip, v100) > want) lo = mid;
      else hi = mid;
    }
    p.eff = 0.5 * (lo + hi);
  }

  // --- calibration 3: trim drag so the car reaches its real top speed (a limiter holds it there)
  let fBest = 0;
  for (let g = 0; g < p.gears.length; g++) {
    const ratio = p.gears[g] * p.final;
    const rpm = (vT / p.R) * ratio * RAD2RPM;
    if (rpm > eng.redline) continue;
    fBest = Math.max(fBest, (eng.torque(rpm) * ratio * p.eff) / p.R);
  }
  const down = 0.5 * RHO_AIR * p.clA * vT * vT;
  const cdNeed = (fBest - (p.mass * G + down) * ROLLING_COEFF * 1.3) / (0.5 * RHO_AIR * vT * vT);
  if (cdNeed < p.cdA) p.cdA = Math.max(cdNeed * 0.97, p.cdA * 0.2);
  return p;
}

/**
 * Clutch-less gearbox + engine. gear: -1 reverse, 1..n forward.
 * update() returns nothing; read .wheelTorque (Nm at the driven wheels, signed: + drives forward),
 * .inertia (engine inertia reflected to the wheels, kg m^2), .rpm (smoothed, for HUD/audio).
 */
export class Drivetrain {
  constructor(p) {
    this.p = p;
    this.eng = p.engine;
    this.gear = 1;
    this.rpm = this.eng.idle;
    this.auto = true;
    this.shiftT = 0; // > 0 while a shift is in progress (no torque)
    this.sinceShift = 1;
    this.wheelTorque = 0;
    this.inertia = 0;
    this.limiter = false;
  }
  ratio(g = this.gear) {
    const p = this.p;
    return g > 0 ? p.gears[g - 1] * p.final : g < 0 ? -p.reverse * p.final : 0;
  }
  _shiftTo(g) {
    if (g === this.gear || g === 0 || g > this.p.gears.length || g < -1) return false;
    this.gear = g;
    this.shiftT = this.p.shiftTime;
    this.sinceShift = 0;
    return true;
  }
  /** Manual shifting; R is below 1st and only engages near standstill. */
  shiftUp(speed = 0) {
    if (this.gear === -1) return speed > -2 && this._shiftTo(1);
    return this._shiftTo(this.gear + 1);
  }
  shiftDown(speed = 0) {
    if (this.gear === 1) return speed < 2 && this._shiftTo(-1);
    if (this.gear < 1) return false;
    // refuse a downshift that would over-rev the engine
    const rpm = Math.abs((speed / this.p.R) * this.ratio(this.gear - 1)) * RAD2RPM;
    return rpm < this.eng.redline * 1.02 && this._shiftTo(this.gear - 1);
  }
  reset() {
    this.gear = 1;
    this.rpm = this.eng.idle;
    this.shiftT = 0;
    this.sinceShift = 1;
    this.wheelTorque = 0;
    this.inertia = 0;
  }
  /**
   * @param h step (s)  @param throttle 0..1  @param speed signed ground speed along the car (m/s)
   * @param wheelOmega mean spin of the driven wheels (rad/s)  @param braking brake pedal 0..1
   */
  update(h, throttle, speed, wheelOmega, braking) {
    const p = this.p;
    const eng = this.eng;
    const ratio = this.ratio();
    const wheelRpm = Math.abs(wheelOmega * ratio) * RAD2RPM;
    const groundRpm = Math.abs((speed / p.R) * ratio) * RAD2RPM;
    this.sinceShift += h;
    let target;
    if (this.shiftT > 0) {
      this.shiftT -= h;
      this.wheelTorque = 0;
      this.inertia = 0;
      this.limiter = false;
      target = Math.max(eng.idle, groundRpm);
    } else {
      const launch = eng.idle + throttle * (eng.launchRpm - eng.idle);
      const slipping = wheelRpm < launch; // "clutch" slipping: engine sits at the launch speed
      const rpmE = slipping ? launch : wheelRpm;
      let t = eng.torque(Math.min(rpmE, eng.redline)) * throttle;
      this.limiter = rpmE > eng.redline;
      if (this.limiter) t *= clamp(1 - (rpmE - eng.redline) / 150, 0, 1);
      if (!slipping) t -= eng.friction(rpmE) * (1 - throttle) * clamp((rpmE - eng.idle) / 600, 0, 1);
      this.wheelTorque = t * ratio * p.eff;
      this.inertia = slipping ? 0 : eng.inertia * ratio * ratio;
      target = Math.min(rpmE, eng.redline + 80);
    }
    this.rpm += (target - this.rpm) * Math.min(1, h * 16);

    if (this.auto && this.gear >= 1 && this.shiftT <= 0 && this.sinceShift > MIN_SHIFT_GAP) {
      const n = p.gears.length;
      const g = this.gear;
      if (g < n && groundRpm > p.shiftRpm[g - 1] * lerp(0.46, 1, Math.pow(throttle, 0.7))) {
        this._shiftTo(g + 1);
      } else if (g > 1) {
        const lower = (groundRpm * p.gears[g - 2]) / p.gears[g - 1];
        let down = p.shiftRpm[g - 2] * lerp(0.34, 0.8, throttle);
        if (braking > 0.2) down = Math.max(down, p.shiftRpm[g - 2] * 0.6);
        if (lower < down) this._shiftTo(g - 1);
      }
    }
  }
}

const CLASS_BY_BODY = { pickup: 'truck', sedan: 'sedan', hatchback: 'hatch', roadster: 'sports', coupe: 'coupe', suv: 'suv', supercar: 'super', wagon: 'sedan' };
const CLASS_BY_TIER = { sports: 'sports', muscle: 'muscle', supercar: 'super', hypercar: 'super' };

/** raw/research/cars.json record -> CarSpec (ARCHITECTURE 6.4) with the extra fields the physics likes. */
export function specFromResearch(r) {
  const d = r.dims || {};
  const type = String(r.engineType || '').toLowerCase();
  const ev = /electric|motor|\bev\b/.test(type) && !/turbo|na /.test(type);
  let cls = CLASS_BY_BODY[r.bodyStyle] || 'sedan';
  if (cls === 'coupe' || cls === 'sedan' || cls === 'hatch') cls = CLASS_BY_TIER[r.tier] || cls;
  return {
    id: r.id,
    name: r.name,
    make: r.make,
    model: r.model,
    year: r.year,
    class: cls,
    price: r.priceCAD,
    colors: r.colors || [{ name: 'Silver', hex: '#b9bcbf' }],
    dims: {
      length: (d.lengthMm ?? 4500) / 1000,
      width: (d.widthMm ?? 1800) / 1000,
      height: (d.heightMm ?? 1450) / 1000,
      wheelbase: (d.wheelbaseMm ?? 2650) / 1000,
      trackF: (d.trackFrontMm ?? 1550) / 1000,
      trackR: (d.trackRearMm ?? 1550) / 1000,
      clearance: (d.groundClearanceMm ?? 140) / 1000,
    },
    mass: r.massKg,
    drivetrain: r.drivetrain,
    engine: {
      layout: ev ? 'ev' : 'i4',
      powerKw: (r.powerHp ?? 150) * 0.7457,
      torqueNm: r.torqueNm,
      idle: ev ? 0 : r.idleRpm ?? 800,
      redline: r.redlineRpm ?? 6500,
      turbo: /turbo|supercharg/.test(type),
    },
    gears: r.gearRatios,
    finalDrive: r.finalDrive,
    topSpeedKmh: r.topSpeedKmh,
    zeroTo100: r.zeroTo100s,
    tire: {
      radius: (d.wheelDiameterMm ?? 650) / 2000,
      width: (d.tyreWidthMm ?? 215) / 1000,
      grip: r.lateralG ?? 0.9,
    },
    tireRear: { radius: (d.wheelDiameterRearMm ?? d.wheelDiameterMm ?? 650) / 2000, width: (d.tyreWidthRearMm ?? d.tyreWidthMm ?? 215) / 1000, grip: r.lateralG ?? 0.9 },
    weightDistFront: r.weightDistFront,
    lateralG: r.lateralG,
    brakingG: r.brakingG,
    body: {},
  };
}
