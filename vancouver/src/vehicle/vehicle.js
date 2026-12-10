// class Vehicle: rigid-body car physics (120 Hz), free of player-specific code so that the
// player, AI racers and (kinematic) remote cars all use it.
//
// Model: one rigid body, four ray-cast wheels with spring / damper / anti-roll bar sampling
// world.ground(), a combined-slip bristle tyre (tire.js), engine + automatic gearbox
// (drivetrain.js), brakes with bias + ABS-style force cap, handbrake on the rear axle, aero
// drag / downforce, speed-sensitive steering with countersteer and yaw-stability assists,
// nitro / boost, and box collisions against walls and moving boxes (collide.js).
//
// Public surface (docs/ARCHITECTURE.md 3.4 + 6.3, extras in docs/contracts/vehicle.md):
//   new Vehicle(spec, world, {kind})
//   pos quat vel angVel (world; pos = model origin: ground point under the wheelbase centre)
//   yaw speed rpm gear onGround slip surface half mass throttle brake steer steerAngle steerLock
//   wheels[4] {contact, slip, slipAngle, slipRatio, surface, compression, pos, omega, load}
//   driftAngle drifting driftLevel driftCharge nitro boosting frozen handling
//   setInput({throttle, brake, steer, handbrake, nitro})  step(h)  teleport(x, y, z, yaw)
//   applyImpulse(impulse, point)  onHit(impulse, point, by)  syncMesh(car, alpha)
//   setHandling('sim'|'arcade')  boost(accel, seconds)  shiftUp()  shiftDown()
//   getState(out) / setState(s)   hits[] / events[] (drained by the owner)
import * as THREE from 'three';
import { vehicleParams, Drivetrain } from './drivetrain.js';
import { SURFACES, SURFACE_ID, TIRE_SIM, TIRE_ARCADE, stepTire } from './tire.js';
import { collideWalls, collideDynamic } from './collide.js';

// ---- tuning constants (documented in docs/contracts/vehicle.md) ------------------------------
const G = 9.81;
const RHO_AIR = 1.2;
const DEG = Math.PI / 180;

// suspension
const BUMP_STOP_K = 5; // bump-stop stiffness / spring stiffness
const HARD_STOP = 0.07; // m past the bump stop where the body is stopped positionally
const MAX_LOAD_FACTOR = 4.5; // wheel load cap / static wheel load (kerbs and landings cannot explode)
const GROUND_RISE_BASE = 2.5; // m/s: a step in the ground (kerb) is fed to the wheel no faster than this ...
const GROUND_RISE_SLOPE = 0.6; // ... plus this much per m/s of travel (tyre enveloping)
const LAT_LIFT = 0.35; // cornering forces act this fraction of the CoG height above the ground (roll centre)
const LONG_LIFT = 0.15; // same for drive / brake forces (anti-dive / anti-squat)

// steering
const STEER_ALPHA_GAIN = 1.25; // at full lock the front tyres run at this x their peak slip angle (steady cornering)
const STEER_REAR_SLIP = 0.85; // rear slip angle / peak assumed at the limit when sizing the lock
const STEER_KIN_GAIN = 1.1; // margin on the kinematic angle (wheelbase / corner radius) at the grip limit
const STEER_IN = [4.6, 2.2]; // steering rate towards the input at low / high speed (full locks per second)
const STEER_OUT = [7.5, 5.0]; // rate back towards the centre
const STEER_SPEED = [8, 55]; // m/s: low / high speed for the two rates above
const CASTER_BASE = 0.2; // share of the front-axle slip direction the wheels follow by themselves ...
const CASTER_ASSIST = 0.6; // ... plus this x steerAssist (countersteer help)
const CASTER_DEADBAND = 0.02; // rad of front slip ignored by the above: on a cambered road the car holds its heading
const ESC_GAIN = 14; // 1/s yaw-rate correction (x steerAssist) on rotation beyond the reference
const ESC_LAG = 0.16; // s: the yaw-rate reference follows the steering with this time constant
const ESC_BAND = [0.03, 0.08]; // tolerated excess yaw rate: rad/s + share of the reference
const ESC_HOLD = 0.12; // share of the band left when the steering is centred (heading hold)
const ESC_MAX = 0.4; // torque limit as a share of (weight x wheelbase / 2)
const ESC_HIT_PAUSE = 0.8; // s without stability assist after a hard collision (crashes may spin the car)
const GRIP_BIAS = [0.97, 1.06]; // front / rear cornering grip: a little built-in understeer keeps the tail in line
const ARB_SPLIT = [1.3, 0.6]; // front / rear anti-roll bar relative to arbRatio (front-biased roll stiffness = understeer)
const DRIFT_INTENT_TIME = 2.0; // s the stability assist stays off after a handbrake flick

// brakes / traction
const BRAKE_OVER = 1.3; // brake torque capacity / torque at the grip limit
const ABS_USE = 0.97; // share of the peak friction the ABS lets the foot brake use
const ABS_MIN_SPEED = 1.5; // m/s
const HANDBRAKE_OVER = 1.6; // handbrake torque / rear static grip torque (locks the wheels)
const TC_RHO = [1.25, 2.6]; // traction control fades the throttle between these normalised wheel slips
const TC_RHO_DRIFT = [3.0, 7.0]; // same while the driver is drifting on purpose
const AUTO_HOLD_BRAKE = 0.35; // brake applied when stopped without input (no rolling away on slopes)
const LSD_LOAD_BIAS = 0.8; // 0 = open diff (equal torque), 1 = torque split exactly by wheel load
const LSD_VISC = 60; // Nm per rad/s of left/right wheel speed difference
const LSD_LOCK = 0.35; // limit of the above as a share of the axle torque (+ preload)
const LSD_PRELOAD = 60; // Nm
const REVERSE_MAX = 14; // m/s
const REVERSE_DELAY = 0.18; // s of brake at standstill before reverse engages

// boost
const NITRO_ACCEL = 4.2; // m/s^2
const NITRO_SECONDS = 4.0; // full tank
const NITRO_RECHARGE = 22; // s to refill
const BOOST_SPEED_BONUS = 1.12; // top-speed limiter is raised by this while boosting

// arcade handling
const ARC_GRIP = 1.35; // grip multiplier
const ARC_STEER_IN = [5.0, 1.5]; // arcade steering rates (keyboard friendly: quick when slow, calm when fast)
const ARC_STEER_OUT = [8.0, 4.5];
const ARC_ESC_MAX = 0.75; // stronger yaw-stability torque limit in arcade (steerAssist treated as 1)
const ARC_HIT_PAUSE = 0.25; // s without stability assist after a hit in arcade (no pinball spins)
const ARC_TC_RHO = [1.0, 1.8]; // tighter traction control: no power spin-outs
const ARC_OFFROAD_GRIP = 0.85; // minimum surface grip factor in arcade (grass / dirt still drivable)
const ARC_ROLL_SCALE = 0.35; // share of the surface rolling drag kept in arcade
const ARC_DRIFT_REAR = 0.8; // rear cornering grip while drifting
const ARC_DRIFT_ANGLE = [0.24, 0.17]; // rad: drift angle held with neutral steering, +/- this with full steering in / out
const ARC_DRIFT_KB = 9; // 1/s^2 yaw acceleration per rad of drift-angle error
const ARC_DRIFT_KR = 3; // 1/s yaw-rate tracking of the cornering path
const ARC_DRIFT_PUSH = 3.0; // m/s^2 forward push (x throttle) that makes up for the tyre scrub while drifting
const ARC_DRIFT_MIN_SPEED = 11; // m/s to start a drift, ends below 0.65 x this
const ARC_DRIFT_STEER = 0.25; // steering input needed to start
const ARC_DRIFT_LEVELS = [0.8, 1.7, 2.8]; // s of charge for level 1 / 2 / 3
const ARC_BOOSTS = [[0, 0], [5, 0.7], [6.5, 1.1], [8, 1.6]]; // default [accel, seconds] per level (autoDriftBoost)

// misc
const MAX_SPEED = 135; // m/s hard clamp
const MAX_ANG = 7; // rad/s hard clamp
const SUBSTEP_DIST = 0.45; // m of travel per collision sub-step
const BODY_K = 420; // body-corner contact stiffness (1/s^2, x mass)
const BODY_C = 14; // body-corner contact damping (1/s, x mass)
const BODY_MU = 0.55;
const AIR_RIGHT = [3.5, 1.6]; // airborne self-righting stiffness (1/s^2) and damping (1/s)
const SIDE_RIGHT = 9; // self-righting when lying on the side / roof
const WATER_DEPTH = 0.9; // m below a water surface the origin has to be to count as submerged

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _back = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _gnd = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
const _Y = new THREE.Vector3(0, 1, 0);

let nextId = 1;

function makeWheel(i, p) {
  const front = i < 2;
  const left = (i & 1) === 0;
  const zc = p.L * (0.5 - p.frontWeight); // CoG z in the model frame (front axle at -L/2)
  const staticLoad = (p.mass * G * (front ? p.frontWeight : 1 - p.frontWeight)) / 2;
  const hz = front ? p.susHzF : p.susHzR;
  const k = (staticLoad / G) * (2 * Math.PI * hz) ** 2;
  const xStatic = staticLoad / k;
  const cCrit = 2 * Math.sqrt((k * staticLoad) / G);
  return {
    index: i,
    front,
    left,
    // geometry relative to the CoG, body axes (x right, y up, z back)
    lx: ((front ? p.trackF : p.trackR) / 2) * (left ? -1 : 1),
    ly: p.R - p.cgH + p.susBump, // hub height at full bump
    lz: (front ? -p.L / 2 : p.L / 2) - zc,
    k,
    cBump: p.susDampBump * cCrit,
    cReb: p.susDampRebound * cCrit,
    restLen: p.susBump,
    maxLen: p.susBump + xStatic + 0.015,
    freeLen: p.susBump + xStatic,
    staticLoad,
    // state
    len: p.susBump,
    contact: false,
    compression: 0, // m, 0 at rest, + compressed, - drooping
    gy: 0, // rate-limited ground height under the wheel
    gyValid: false,
    nx: 0,
    ny: 1,
    nz: 0,
    surface: 0,
    load: staticLoad,
    spring: 0,
    omega: 0,
    angle: 0,
    ux: 0,
    uy: 0,
    rho: 0,
    rhoX: 0,
    rhoY: 0,
    fx: 0,
    fy: 0,
    vx: 0,
    vy: 0,
    muX: 1,
    muY: 1,
    driveT: 0,
    brakeT: 0,
    inertia: p.wheelInertia,
    steer: 0,
    slip: 0, // 0..1 how hard the tyre is sliding (for skid sound / smoke)
    slipAngle: 0, // rad
    slipRatio: 0,
    pos: new THREE.Vector3(), // contact point (world)
  };
}

export class Vehicle {
  /**
   * @param spec CarSpec (ARCHITECTURE 6.4)
   * @param world object with ground(x, z, yRef, out), obstacles(minX, minZ, maxX, maxZ, out) and dynamic[]
   * @param opts {kind: how others see this car in collision events ('racer' | 'player' | 'traffic')}
   */
  constructor(spec, world, opts = {}) {
    this.id = nextId++;
    this.isVehicle = true;
    this.spec = spec;
    this.world = world;
    this.kind = opts.kind || 'racer';
    const p = (this.p = vehicleParams(spec));
    this.mass = p.mass;
    // collision hull in plan matches the drawn car, which is 0.84 x life size (carFactory CAR_DRAW_SCALE)
    this.half = { x: (p.width / 2) * 0.84, y: p.height / 2, z: (p.length / 2) * 0.84 };
    this.comLocal = new THREE.Vector3(0, p.cgH, p.L * (0.5 - p.frontWeight));

    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3();
    this.com = new THREE.Vector3(0, p.cgH, 0);
    this.prevPos = new THREE.Vector3();
    this.prevQuat = new THREE.Quaternion();
    this.fwdX = 0;
    this.fwdZ = -1;

    this.yaw = 0;
    this.speed = 0;
    this.gear = 1;
    this.rpm = p.engine.idle;
    this.onGround = false;
    this.contacts = 0;
    this.slip = 0;
    this.surface = 0;
    this.throttle = 0; // pedal positions actually applied (after gearbox logic / assists)
    this.brake = 0;
    this.steer = 0; // smoothed steering -1..1
    this.steerAngle = 0; // rad at the front wheels (right +)
    this.steerLock = p.maxSteer; // current speed-sensitive lock (rad)
    this.yawRate = 0; // rad/s, right +
    this.driftAngle = 0; // body slip angle (rad): + when the car slides to its right
    this.drifting = false;
    this.driftLevel = 0;
    this.driftCharge = 0;
    this.nitro = 1; // tank 0..1
    this.boosting = false;
    this.frozen = false;
    this.broken = false; // set when the state went non-finite (owner should respawn)
    this.waterTime = 0; // s spent submerged
    this.upsideTime = 0; // s spent on the side / roof
    this.airTime = 0;

    this.handling = 'sim';
    this.tire = TIRE_SIM;
    this.autoGearbox = true;
    this.steerAssist = 0.6;
    this.autoDriftBoost = false; // arcade: boost by itself when a charged drift ends
    this.collidesStatic = true;
    this.collidesDynamic = true;

    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: false };
    this.drive = new Drivetrain(p);
    this.wheels = [0, 1, 2, 3].map((i) => makeWheel(i, p));
    this.hits = []; // {kind, impulse, speed, x, y, z, other}
    this.events = []; // {type:'drift'|'boost'|'shift', ...}

    this._revT = 0;
    this._stopBrake = false;
    this._driftIntent = 0;
    this._arcDrift = 0; // -1 / +1 while an arcade drift is active
    this._arcAir = 0;
    this._boostT = 0;
    this._boostA = 0;
    this._nitroOn = false;
    this._tc = 1;
    this._yawRef = 0;
    this._escOff = 0;
    this._lastGear = 1;
    this._hitCount = 0;
    this.teleport(0, 0, 0, 0);
  }

  setInput(i) {
    const s = this.input;
    if (i.throttle !== undefined) s.throttle = clamp(+i.throttle || 0, 0, 1);
    if (i.brake !== undefined) s.brake = clamp(+i.brake || 0, 0, 1);
    if (i.steer !== undefined) s.steer = clamp(+i.steer || 0, -1, 1);
    if (i.handbrake !== undefined) s.handbrake = clamp(+i.handbrake || 0, 0, 1);
    if (i.nitro !== undefined) s.nitro = !!i.nitro;
  }

  setHandling(mode) {
    this.handling = mode === 'arcade' ? 'arcade' : 'sim';
    this.tire = this.handling === 'arcade' ? TIRE_ARCADE : TIRE_SIM;
    if (this.handling !== 'arcade') this._endArcadeDrift();
  }

  /** Extra forward acceleration (m/s^2) for a while; also lifts the top-speed limiter. */
  boost(accel, seconds) {
    this._boostA = Math.max(accel, this._boostT > 0 ? this._boostA : 0);
    this._boostT = Math.max(seconds, this._boostT);
  }

  shiftUp() {
    return this.drive.shiftUp(this.speed);
  }
  shiftDown() {
    return this.drive.shiftDown(this.speed);
  }

  /** Put the car at rest with its origin at (x, y, z) facing yaw. Zeroes velocities. */
  teleport(x, y, z, yaw = 0) {
    this.quat.setFromAxisAngle(_Y, -yaw);
    this.pos.set(x, y, z);
    this._comFromPos();
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.yaw = yaw;
    this.fwdX = Math.sin(yaw);
    this.fwdZ = -Math.cos(yaw);
    this.speed = 0;
    this.steer = 0;
    this.steerAngle = 0;
    this.drive.reset();
    this.gear = 1;
    this.rpm = this.drive.rpm;
    for (const w of this.wheels) {
      w.len = w.restLen;
      w.omega = 0;
      w.ux = 0;
      w.uy = 0;
      w.rho = 0;
      w.rhoX = 0;
      w.rhoY = 0;
      w.gyValid = false;
      w.contact = false;
      w.compression = 0;
      w.slip = 0;
    }
    this.broken = false;
    this.waterTime = 0;
    this.upsideTime = 0;
    this.airTime = 0;
    this._driftIntent = 0;
    this._endArcadeDrift();
    this._boostT = 0;
    this.hits.length = 0;
  }

  /** Kinematic placement for remote / scripted cars (keeps velocities you pass). */
  setPose(pos, quat, vel) {
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.pos.copy(pos);
    this.quat.copy(quat);
    if (vel) this.vel.copy(vel);
    this._comFromPos();
    this._derive();
  }

  _comFromPos() {
    this.com.copy(this.comLocal).applyQuaternion(this.quat).add(this.pos);
  }
  _posFromCom() {
    this.pos.copy(this.comLocal).applyQuaternion(this.quat).negate().add(this.com);
  }

  applyImpulse(impulse, point) {
    const p = this.p;
    this.vel.addScaledVector(impulse, 1 / p.mass);
    if (point) {
      _v.subVectors(point, this.com).cross(impulse);
      this._addAngular(_v.x, _v.y, _v.z, 1);
    }
  }
  /** world.dynamic contract: someone hit us. */
  onHit(impulse, point) {
    if (!this.frozen) this.applyImpulse(impulse, point);
  }

  // torque impulse (world) -> angular velocity, diagonal inertia in body axes
  _addAngular(tx, ty, tz, h) {
    const p = this.p;
    _right.set(1, 0, 0).applyQuaternion(this.quat);
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _back.set(0, 0, 1).applyQuaternion(this.quat);
    const a = ((tx * _right.x + ty * _right.y + tz * _right.z) / p.Ipitch) * h;
    const b = ((tx * _up.x + ty * _up.y + tz * _up.z) / p.Iyaw) * h;
    const c = ((tx * _back.x + ty * _back.y + tz * _back.z) / p.Iroll) * h;
    this.angVel.x += _right.x * a + _up.x * b + _back.x * c;
    this.angVel.y += _right.y * a + _up.y * b + _back.y * c;
    this.angVel.z += _right.z * a + _up.z * b + _back.z * c;
  }

  _recordHit(kind, impulse, speed, x, y, z, other = null) {
    if (this.hits.length < 8) this.hits.push({ kind, impulse, speed, x, y, z, other });
    this._hitCount++;
    if (impulse > this.p.mass * 2.5) this._escOff = this.handling === 'arcade' ? ARC_HIT_PAUSE : ESC_HIT_PAUSE;
  }

  _endArcadeDrift() {
    if (this._arcDrift !== 0) {
      const level = this.driftLevel;
      this.events.push({ type: 'drift', state: 'end', level });
      if (this.autoDriftBoost && level > 0) {
        this.boost(ARC_BOOSTS[level][0], ARC_BOOSTS[level][1]);
        this.events.push({ type: 'boost', kind: 'drift', level, duration: ARC_BOOSTS[level][1] });
      }
    }
    this._arcDrift = 0;
    this.driftLevel = 0;
    this.driftCharge = 0;
  }

  /** Advance the simulation by h seconds (call at 120 Hz). */
  step(h) {
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    if (this.frozen) return;
    const p = this.p;
    const T = this.tire;
    const arcade = this.handling === 'arcade';
    const inp = this.input;
    const vel = this.vel;
    const ang = this.angVel;
    const com = this.com;
    const wheels = this.wheels;

    // body axes (world)
    _right.set(1, 0, 0).applyQuaternion(this.quat);
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _back.set(0, 0, 1).applyQuaternion(this.quat);
    const rx = _right.x, ry = _right.y, rz = _right.z;
    const ux = _up.x, uy = _up.y, uz = _up.z;
    const fx = -_back.x, fy = -_back.y, fz = -_back.z;

    const vF = vel.x * fx + vel.y * fy + vel.z * fz;
    const vR = vel.x * rx + vel.y * ry + vel.z * rz;
    const speedAbs = Math.abs(vF);
    const yawRate = -(ang.x * ux + ang.y * uy + ang.z * uz);
    const grounded = this.contacts >= 2;
    const gripScale = arcade ? ARC_GRIP : 1;

    // ---------------------------------------------------------------- pedals, gearbox logic
    let thr = inp.throttle;
    let brk = inp.brake;
    const drive = this.drive;
    drive.auto = this.autoGearbox;
    if (this.autoGearbox) {
      // a brake press that stopped the car does not also select reverse: release and press again
      if (brk < 0.1) this._stopBrake = false;
      else if (vF > 1.5) this._stopBrake = true;
      if (drive.gear > 0) {
        if (vF < 0.8 && brk > 0.1 && thr < 0.1 && !this._stopBrake) {
          this._revT += h;
          if (this._revT > REVERSE_DELAY) drive._shiftTo(-1);
        } else this._revT = 0;
      } else if (vF > -0.8 && thr > 0.1 && brk < 0.1) {
        drive._shiftTo(1);
        this._revT = 0;
      } else {
        const t = thr;
        thr = brk;
        brk = t;
      }
    }
    const reversing = drive.gear < 0;

    // nitro / boost
    const wantNitro = inp.nitro && thr > 0.1 && !reversing && this.nitro > 0.01;
    if (wantNitro) this.nitro = Math.max(0, this.nitro - h / NITRO_SECONDS);
    else if (!inp.nitro) this.nitro = Math.min(1, this.nitro + h / NITRO_RECHARGE);
    if (wantNitro !== this._nitroOn) {
      this._nitroOn = wantNitro;
      this.events.push({ type: 'boost', kind: 'nitro', level: wantNitro ? 1 : 0, duration: wantNitro ? this.nitro * NITRO_SECONDS : 0 });
    }
    let boostAcc = wantNitro ? NITRO_ACCEL : 0;
    if (this._boostT > 0) {
      this._boostT -= h;
      boostAcc += this._boostA;
    }
    this.boosting = boostAcc > 0;
    if (this._arcDrift !== 0) boostAcc += ARC_DRIFT_PUSH * inp.throttle;

    // speed limiter
    const vLimit = reversing ? REVERSE_MAX : p.vmax * (this.boosting ? BOOST_SPEED_BONUS : 1);
    thr *= clamp((vLimit * 1.012 - speedAbs) / (vLimit * 0.024), 0, 1);
    if (boostAcc > 0) boostAcc *= clamp((vLimit * 1.03 - speedAbs) / (vLimit * 0.03), 0, 1);

    // body slip angle, drift bookkeeping
    const beta = speedAbs > 3 ? Math.atan2(vR, speedAbs) : 0;
    this.driftAngle = beta;
    this.yawRate = yawRate;
    const hb = inp.handbrake;
    if (this._driftIntent > 0) this._driftIntent -= h;
    if (hb > 0.5 && speedAbs > 8) this._driftIntent = DRIFT_INTENT_TIME;
    else if (Math.abs(beta) > 10 * DEG && thr > 0.3 && this._driftIntent < 0.6 && this._driftIntent > 0) this._driftIntent = 0.6;
    let driftIntent = this._driftIntent > 0;

    // arcade drift state machine
    let hbBrake = hb;
    if (arcade) {
      if (this._arcDrift === 0) {
        if (hb > 0.5 && Math.abs(inp.steer) > ARC_DRIFT_STEER && vF > ARC_DRIFT_MIN_SPEED && grounded) {
          this._arcDrift = inp.steer > 0 ? 1 : -1;
          this._arcAir = 0;
          this.driftCharge = 0;
          this.driftLevel = 0;
          this.events.push({ type: 'drift', state: 'start', level: 0 });
        }
      } else {
        this._arcAir = grounded ? 0 : this._arcAir + h;
        if (hb < 0.5 || vF < ARC_DRIFT_MIN_SPEED * 0.65 || this._arcAir > 0.6) this._endArcadeDrift();
        else {
          this.driftCharge += h * (0.55 + 0.45 * clamp(Math.abs(beta) / 0.35, 0, 1));
          let lvl = 0;
          while (lvl < 3 && this.driftCharge >= ARC_DRIFT_LEVELS[lvl]) lvl++;
          if (lvl !== this.driftLevel) {
            this.driftLevel = lvl;
            this.events.push({ type: 'drift', state: 'level', level: lvl });
          }
        }
      }
      if (this._arcDrift !== 0) {
        hbBrake = 0; // the drift button does not lock the wheels while drifting
        driftIntent = true;
      }
    }
    this.drifting = arcade ? this._arcDrift !== 0 : Math.abs(beta) > 10 * DEG && speedAbs > 8 && grounded;

    // traction control: fade the throttle with the worst driven-wheel spin of the last step
    let spinMax = 0;
    let spinSum = 0;
    let spinN = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      if (w.contact && w.driveT * (reversing ? -1 : 1) > 0) {
        // combined slip: a tyre already cornering at its limit has little left for traction
        const sx = reversing ? -w.rhoX : w.rhoX;
        const s = sx > 0.15 ? Math.hypot(sx, 0.8 * w.rhoY) : 0;
        if (s > spinMax) spinMax = s;
        spinSum += s;
        spinN++;
      }
    }
    const spin = spinN ? 0.6 * (spinSum / spinN) + 0.4 * spinMax : 0; // one unloaded wheel alone does not cut the power
    const tcR = arcade ? (this._arcDrift !== 0 ? TC_RHO : ARC_TC_RHO) : driftIntent ? TC_RHO_DRIFT : TC_RHO;
    const tcTarget = 1 - smooth(tcR[0], tcR[1], spin);
    this._tc += (tcTarget - this._tc) * Math.min(1, h * (tcTarget < this._tc ? 40 : 12));
    thr *= this._tc;

    // auto hold: stopped, no pedals
    if (thr < 0.02 && brk < 0.02 && speedAbs < 0.6 && grounded) brk = AUTO_HOLD_BRAKE;
    this.throttle = thr;
    this.brake = brk;

    // ---------------------------------------------------------------- steering
    let downforce = 0.5 * RHO_AIR * p.clA * vF * vF;
    const aLat = p.muY * gripScale * G * (1 + downforce / (p.mass * G));
    const alphaP = Math.atan(T.tanAlphaPeak);
    // The wheels also follow part (caster) of the front axle's direction of travel, so the driver's lock is
    // sized to put the front tyres just past their peak at the grip limit, at any speed.
    const caster = arcade ? 0.8 : CASTER_BASE + CASTER_ASSIST * this.steerAssist;
    const lock = Math.min(
      p.maxSteer,
      alphaP * (STEER_ALPHA_GAIN - STEER_REAR_SLIP * (1 - caster)) + ((1 - caster) * STEER_KIN_GAIN * p.L * aLat) / Math.max(vF * vF, 1),
    );
    this.steerLock = lock;
    const sf = smooth(STEER_SPEED[0], STEER_SPEED[1], speedAbs);
    // arcade drift: neutral steering keeps turning into the drift, steering in / out tightens / widens it
    const sTarget = this._arcDrift !== 0 ? this._arcDrift * (0.55 + 0.45 * inp.steer * this._arcDrift) : inp.steer;
    const away = Math.abs(sTarget) > Math.abs(this.steer) && sTarget * this.steer >= 0;
    // keyboard-friendly rates for the human driver only (the race AI plans with the standard rates)
    const kbSteer = arcade && this._arcDrift === 0 && this.kind === 'player';
    const sIn = kbSteer ? ARC_STEER_IN : STEER_IN;
    const sOut = kbSteer ? ARC_STEER_OUT : STEER_OUT;
    const sRate = (away ? lerp(sIn[0], sIn[1], sf) : lerp(sOut[0], sOut[1], sf)) * h;
    this.steer += clamp(sTarget - this.steer, -sRate, sRate);
    let delta = this.steer * lock;
    let tauYaw = 0; // extra yaw torque from the assists (right +)
    if (vF > 2 && grounded) {
      const fade = clamp((vF - 2) / 6, 0, 1);
      // front axle velocity direction relative to the heading
      const wf = wheels[0];
      const vyFront = vR - yawRate * wf.lz; // lz < 0 at the front: yawing right moves the nose right
      const slipF = clamp(Math.atan2(vyFront, vF), -0.5, 0.5);
      const betaF = slipF - clamp(slipF, -CASTER_DEADBAND, CASTER_DEADBAND);
      delta += fade * caster * betaF;
      // yaw-stability assist (ESC-like): pull the yaw rate back towards what the steering asks for
      const rMax = aLat / Math.max(vF, 4);
      const rDes = this.steer * Math.min((vF * Math.tan(lock)) / p.L, rMax);
      if (this._arcDrift !== 0) {
        // hold a drift angle chosen with the steering (in = more angle, out = less) while cornering at the limit
        const dir = this._arcDrift;
        const want = ARC_DRIFT_ANGLE[0] + ARC_DRIFT_ANGLE[1] * inp.steer * dir;
        tauYaw += p.Iyaw * (dir * ARC_DRIFT_KB * (want + beta * dir) + ARC_DRIFT_KR * (dir * 0.85 * rMax - yawRate));
      } else if (!driftIntent && (arcade || this.steerAssist > 0) && vF > 6 && this._escOff <= 0) {
        const assist = arcade ? 1 : this.steerAssist;
        // rotation between zero and the (lagged) reference is free; anything beyond is damped out
        const ref = this._yawRef;
        // with the steering centred the band closes: the car holds its heading on camber and under torque steer
        const band = ESC_BAND[0] * clamp(Math.abs(this.steer) * 8, ESC_HOLD, 1) + ESC_BAND[1] * Math.abs(ref);
        const over = yawRate - clamp(yawRate, Math.min(0, ref) - band, Math.max(0, ref) + band);
        const lim = (arcade ? ARC_ESC_MAX : ESC_MAX) * p.mass * G * p.L * 0.5;
        tauYaw -= clamp(assist * ESC_GAIN * p.Iyaw * over, -lim, lim) * clamp((vF - 6) / 8, 0, 1);
      }
      this._yawRef += (rDes - this._yawRef) * Math.min(1, h / ESC_LAG);
    } else this._yawRef = 0;
    if (this._escOff > 0) this._escOff -= h;
    delta = clamp(delta, -p.maxSteer, p.maxSteer);
    this.steerAngle = delta;
    const cd = Math.cos(delta);
    const sd = Math.sin(delta);

    // ---------------------------------------------------------------- drivetrain
    let drvOmega = 0;
    if (p.drive === 'FWD') drvOmega = 0.5 * (wheels[0].omega + wheels[1].omega);
    else if (p.drive === 'RWD') drvOmega = 0.5 * (wheels[2].omega + wheels[3].omega);
    else drvOmega = 0.25 * (wheels[0].omega + wheels[1].omega + wheels[2].omega + wheels[3].omega);
    drive.update(h, thr, vF, drvOmega, brk);
    let frontShare = p.drive === 'FWD' ? 1 : p.drive === 'RWD' ? 0 : p.awdFront;
    if (p.drive === 'AWD') {
      const lf = wheels[0].load + wheels[1].load;
      const lr = wheels[2].load + wheels[3].load;
      if (lf + lr > 1) frontShare = lerp(p.awdFront, lf / (lf + lr), 0.75); // active centre diff follows the load
    }
    const tq = drive.wheelTorque;
    const brakeCap = p.mass * G * p.muX * p.R * BRAKE_OVER;
    const bias = clamp(p.frontWeight + (0.9 * p.muX * p.cgH) / p.L, 0.5, 0.82);
    const hbTorque = hbBrake * HANDBRAKE_OVER * p.muX * p.R * ((p.mass * G * (1 - p.frontWeight)) / 2);
    for (let a = 0; a < 2; a++) {
      const wl = wheels[a * 2];
      const wr = wheels[a * 2 + 1];
      const share = a === 0 ? frontShare : 1 - frontShare;
      let tl = (tq * share) / 2;
      let tr = tl;
      if (share > 0) {
        // limited-slip approximation: torque follows the wheel loads, plus a viscous coupling
        const ll = wl.load + wr.load;
        if (ll > 1) {
          const bias = (LSD_LOAD_BIAS * (wl.load - wr.load)) / ll;
          tl *= 1 + bias;
          tr *= 1 - bias;
        }
        const lim = LSD_PRELOAD + LSD_LOCK * Math.abs(tl);
        const c = clamp(LSD_VISC * (wl.omega - wr.omega), -lim, lim);
        tl -= c;
        tr += c;
      }
      wl.driveT = tl;
      wr.driveT = tr;
      wl.inertia = wr.inertia = p.wheelInertia + (drive.inertia * share) / 2;
      const foot = (brk * brakeCap * (a === 0 ? bias : 1 - bias)) / 2;
      wl.brakeT = foot;
      wr.brakeT = foot;
    }

    // ---------------------------------------------------------------- wheels: ground + suspension
    let Fx = 0, Fy = -p.mass * G, Fz = 0;
    let Tx = 0, Ty = 0, Tz = 0;
    let contacts = 0;
    let surfDrag = 0;
    let waterWheels = 0;
    const world = this.world;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      // top mount (hub at full bump), world
      const ax = com.x + rx * w.lx + ux * w.ly + _back.x * w.lz;
      const ay = com.y + ry * w.lx + uy * w.ly + _back.y * w.lz;
      const az = com.z + rz * w.lx + uz * w.ly + _back.z * w.lz;
      const reach = w.len + p.R;
      const sxw = ax - ux * reach;
      const szw = az - uz * reach;
      world.ground(sxw, szw, ay - uy * w.len, _gnd);
      let gy = _gnd.y;
      if (!(gy === gy)) gy = -1e4;
      if (w.gyValid && gy > w.gy) {
        const rise = (GROUND_RISE_BASE + GROUND_RISE_SLOPE * Math.hypot(vel.x, vel.z)) * h;
        if (gy - w.gy > rise) gy = w.gy + rise;
      }
      w.gy = gy;
      w.gyValid = true;
      w.nx = _gnd.nx;
      w.ny = _gnd.ny;
      w.nz = _gnd.nz;
      w.surface = _gnd.surface | 0;
      const dn = ux * w.nx + uy * w.ny + uz * w.nz;
      let len = w.maxLen;
      w.contact = false;
      if (dn > 0.2) {
        const dist = ((ax - sxw) * w.nx + (ay - gy) * w.ny + (az - szw) * w.nz) / dn;
        len = dist - p.R;
        if (len < w.maxLen) w.contact = true;
        else len = w.maxLen;
      }
      if (w.contact) {
        contacts++;
        // spring (free length = freeLen) + bump stop
        let f = w.k * Math.max(0, w.freeLen - len);
        if (len < 0) f += w.k * BUMP_STOP_K * -len;
        // damper on the body velocity along the ground normal at the mount
        const px = ax - com.x, py = ay - com.y, pz = az - com.z;
        const vn =
          (vel.x + ang.y * pz - ang.z * py) * w.nx +
          (vel.y + ang.z * px - ang.x * pz) * w.ny +
          (vel.z + ang.x * py - ang.y * px) * w.nz;
        f -= (vn < 0 ? w.cBump : w.cReb) * clamp(vn, -5, 5);
        w.spring = f;
        // hard stop: the body may not go deeper than the bump stop + HARD_STOP
        if (len < -HARD_STOP) {
          const lift = (-HARD_STOP - len) * dn;
          com.x += w.nx * lift;
          com.y += w.ny * lift;
          com.z += w.nz * lift;
          if (vn < 0) {
            // remove (half of) the approach velocity at this corner, inelastic; the other corners do the rest
            vel.x -= w.nx * vn * 0.5;
            vel.y -= w.ny * vn * 0.5;
            vel.z -= w.nz * vn * 0.5;
          }
          len = -HARD_STOP;
        }
      } else w.spring = 0;
      w.len = len;
      w.compression = w.restLen - Math.max(len, 0);
    }
    // anti-roll bars + final loads
    for (let a = 0; a < 2; a++) {
      const wl = wheels[a * 2];
      const wr = wheels[a * 2 + 1];
      const arb = wl.contact || wr.contact ? p.arbRatio * ARB_SPLIT[a] * wl.k * (wr.len - wl.len) : 0; // + when the left is more compressed
      wl.load = wl.contact ? clamp(wl.spring + arb, 0, wl.staticLoad * MAX_LOAD_FACTOR) : 0;
      wr.load = wr.contact ? clamp(wr.spring - arb, 0, wr.staticLoad * MAX_LOAD_FACTOR) : 0;
    }

    // ---------------------------------------------------------------- wheels: tyres
    let maxSlip = 0;
    const latLift = p.cgH * LAT_LIFT;
    const longLift = p.cgH * LONG_LIFT;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const surf = SURFACES[w.surface] || SURFACES[0];
      // wheel heading (steered) projected on the ground plane
      let hx = fx, hy = fy, hz = fz;
      if (w.front) {
        hx = fx * cd + rx * sd;
        hy = fy * cd + ry * sd;
        hz = fz * cd + rz * sd;
      }
      w.steer = w.front ? delta : 0;
      if (w.contact) {
        const hn = hx * w.nx + hy * w.ny + hz * w.nz;
        hx -= w.nx * hn;
        hy -= w.ny * hn;
        hz -= w.nz * hn;
        const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        hx /= hl;
        hy /= hl;
        hz /= hl;
        // lateral axis = heading x normal (points right)
        const lx = hy * w.nz - hz * w.ny;
        const ly = hz * w.nx - hx * w.nz;
        const lz = hx * w.ny - hy * w.nx;
        // contact point relative to the CoG
        const reach = w.len + p.R;
        const cx = rx * w.lx + ux * (w.ly - reach) + _back.x * w.lz;
        const cy = ry * w.lx + uy * (w.ly - reach) + _back.y * w.lz;
        const cz = rz * w.lx + uz * (w.ly - reach) + _back.z * w.lz;
        w.pos.set(com.x + cx, com.y + cy, com.z + cz);
        const vcx = vel.x + ang.y * cz - ang.z * cy;
        const vcy = vel.y + ang.z * cx - ang.x * cz;
        const vcz = vel.z + ang.x * cy - ang.y * cx;
        w.vx = vcx * hx + vcy * hy + vcz * hz;
        w.vy = vcx * lx + vcy * ly + vcz * lz;

        const ls = clamp(1 - p.loadSens * (w.load / w.staticLoad - 1), 0.75, 1.1);
        const mu = (arcade ? Math.max(surf.grip, ARC_OFFROAD_GRIP) : surf.grip) * ls * gripScale;
        w.muY = p.muY * mu * GRIP_BIAS[w.front ? 0 : 1] * (this._arcDrift !== 0 && !w.front ? ARC_DRIFT_REAR : 1);
        w.muX = p.muX * mu * (w.driveT * (reversing ? -1 : 1) > 0 ? p.launchGrip : 1);
        // ABS: the foot brake may not ask for more than the tyre can give; handbrake + rolling drag on top
        let bt = w.brakeT;
        if (speedAbs > ABS_MIN_SPEED) {
          const latUse = Math.min(1, w.rhoY * w.rhoY);
          bt = Math.min(bt, w.muX * w.load * p.R * ABS_USE * Math.sqrt(1 - 0.75 * latUse));
        }
        if (!w.front) bt += hbTorque;
        w.brakeT = bt + w.load * surf.roll * (arcade ? ARC_ROLL_SCALE : 1) * p.R;
        stepTire(w, h, p.R, T);

        // forces on the body: normal load at the contact, tyre forces a little above it
        const nF = w.load;
        let f1x = w.nx * nF, f1y = w.ny * nF, f1z = w.nz * nF;
        Fx += f1x; Fy += f1y; Fz += f1z;
        Tx += cy * f1z - cz * f1y; Ty += cz * f1x - cx * f1z; Tz += cx * f1y - cy * f1x;
        f1x = hx * w.fx; f1y = hy * w.fx; f1z = hz * w.fx;
        let qx = cx + ux * longLift, qy = cy + uy * longLift, qz = cz + uz * longLift;
        Fx += f1x; Fy += f1y; Fz += f1z;
        Tx += qy * f1z - qz * f1y; Ty += qz * f1x - qx * f1z; Tz += qx * f1y - qy * f1x;
        f1x = lx * w.fy; f1y = ly * w.fy; f1z = lz * w.fy;
        qx = cx + ux * latLift; qy = cy + uy * latLift; qz = cz + uz * latLift;
        Fx += f1x; Fy += f1y; Fz += f1z;
        Tx += qy * f1z - qz * f1y; Ty += qz * f1x - qx * f1z; Tz += qx * f1y - qy * f1x;

        surfDrag += surf.drag;
        if (w.surface === SURFACE_ID.WATER) waterWheels++;
        const slipSpeed = Math.hypot(w.omega * p.R - w.vx, w.vy);
        w.slip = clamp((w.rho - 0.9) / 2.1, 0, 1) * clamp(slipSpeed / 3, 0, 1);
        w.slipRatio = w.ux / T.sigmaX;
        w.slipAngle = Math.atan2(-w.uy, T.sigmaY);
        if (w.slip > maxSlip) maxSlip = w.slip;
      } else {
        w.load = 0;
        w.vx = 0;
        w.vy = 0;
        if (!w.front) w.brakeT += hbTorque;
        stepTire(w, h, p.R, T);
        w.slip = 0;
        w.slipRatio = 0;
        w.slipAngle = 0;
      }
      w.angle += w.omega * h;
      if (w.angle > 1e4 || w.angle < -1e4) w.angle %= Math.PI * 2;
    }
    this.contacts = contacts;
    this.onGround = contacts >= 2;
    this.slip = maxSlip;
    for (let i = 0; i < 4; i++) {
      if (wheels[i].contact) {
        this.surface = wheels[i].surface;
        break;
      }
    }
    this.airTime = contacts ? 0 : this.airTime + h;

    // ---------------------------------------------------------------- body forces
    const sp = vel.length();
    const dragK = 0.5 * RHO_AIR * p.cdA * sp + (p.mass * surfDrag) / 4;
    Fx -= vel.x * dragK;
    Fy -= vel.y * dragK * 0.3;
    Fz -= vel.z * dragK;
    if (contacts === 0) downforce *= 0.3;
    Fx -= ux * downforce;
    Fy -= uy * downforce;
    Fz -= uz * downforce;
    if (boostAcc > 0) {
      const b = p.mass * boostAcc * (contacts ? 1 : 0.4);
      Fx += fx * b;
      Fy += fy * b;
      Fz += fz * b;
    }
    // assists act through the tyres: only with wheels on the ground
    if (contacts >= 2) {
      Tx -= ux * tauYaw;
      Ty -= uy * tauYaw;
      Tz -= uz * tauYaw;
    }
    // self-righting: in the air (land on the wheels) and when lying on the side / roof
    const tilted = uy < 0.55;
    if (contacts === 0 || tilted) {
      const kR = tilted && sp < 6 ? SIDE_RIGHT : AIR_RIGHT[0];
      // axis that rotates body-up towards world-up = up x Y
      const axx = -uz, axz = ux; // (uy*0 - uz*1, uz*0 - ux*0, ux*1 - uy*0)
      const I = (p.Ipitch + p.Iroll) * 0.5;
      Tx += I * (kR * axx - AIR_RIGHT[1] * ang.x);
      Tz += I * (kR * axz - AIR_RIGHT[1] * ang.z);
      if (contacts === 0) Ty -= p.Iyaw * 0.6 * ang.y;
    }
    this.upsideTime = uy < 0.3 ? this.upsideTime + h : 0;
    this._bodyContacts();
    Fx += this._bfx; Fy += this._bfy; Fz += this._bfz;
    Tx += this._btx; Ty += this._bty; Tz += this._btz;

    // water
    if (waterWheels >= 3) this.waterTime += h;
    else if (contacts === 0 && this.pos.y < -WATER_DEPTH && world.ground(this.pos.x, this.pos.z, this.pos.y, _gnd).surface === SURFACE_ID.WATER) {
      this.waterTime += h;
    } else this.waterTime = 0;

    // ---------------------------------------------------------------- integrate
    const im = h / p.mass;
    vel.x += Fx * im;
    vel.y += Fy * im;
    vel.z += Fz * im;
    {
      const a = ((Tx * rx + Ty * ry + Tz * rz) / p.Ipitch) * h;
      const b = ((Tx * ux + Ty * uy + Tz * uz) / p.Iyaw) * h;
      const c = ((Tx * _back.x + Ty * _back.y + Tz * _back.z) / p.Iroll) * h;
      ang.x += rx * a + ux * b + _back.x * c;
      ang.y += ry * a + uy * b + _back.y * c;
      ang.z += rz * a + uz * b + _back.z * c;
    }
    const sp2 = vel.length();
    if (sp2 > MAX_SPEED) vel.multiplyScalar(MAX_SPEED / sp2);
    const an = ang.length();
    if (an > MAX_ANG) ang.multiplyScalar(MAX_ANG / an);

    // position in sub-steps so that walls are never skipped
    const fl = Math.hypot(fx, fz) || 1;
    this.fwdX = fx / fl;
    this.fwdZ = fz / fl;
    this._hitCount = 0;
    const nSub = clamp(Math.ceil((sp2 * h) / SUBSTEP_DIST), 1, 6);
    const hs = h / nSub;
    this._posFromCom();
    for (let s = 0; s < nSub; s++) {
      const px = this.pos.x;
      const pz = this.pos.z;
      const dx = vel.x * hs, dy = vel.y * hs, dz = vel.z * hs;
      com.x += dx; com.y += dy; com.z += dz;
      this.pos.x += dx; this.pos.y += dy; this.pos.z += dz;
      if (this.collidesStatic && world.obstacles) collideWalls(this, world, px, pz);
    }
    if (this.collidesDynamic) collideDynamic(this, world);
    if (this._hitCount > 0 && this._arcDrift !== 0 && this.hits.length && this.hits[this.hits.length - 1].speed > 6) this._endArcadeDrift();

    // orientation
    _q.set(ang.x * h * 0.5, ang.y * h * 0.5, ang.z * h * 0.5, 0).multiply(this.quat);
    this.quat.x += _q.x;
    this.quat.y += _q.y;
    this.quat.z += _q.z;
    this.quat.w += _q.w;
    this.quat.normalize();
    this._posFromCom();

    if (!Number.isFinite(com.x + com.y + com.z + vel.x + vel.y + vel.z + ang.x + ang.y + ang.z + this.quat.w)) {
      // never let a bad number escape: restore the last good pose and flag it
      this.pos.copy(this.prevPos);
      this.quat.copy(this.prevQuat);
      if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.quat.w)) {
        this.pos.set(0, 0, 0);
        this.quat.identity();
      }
      this.vel.set(0, 0, 0);
      this.angVel.set(0, 0, 0);
      this._comFromPos();
      for (const w of wheels) {
        w.omega = 0;
        w.ux = 0;
        w.uy = 0;
        w.rho = 0;
      }
      this.broken = true;
    }
    this._derive();
    if (this.gear !== this._lastGear) {
      this.events.push({ type: 'shift', from: this._lastGear, to: this.gear });
      this._lastGear = this.gear;
    }
    if (this.events.length > 32) this.events.splice(0, this.events.length - 32);
  }

  _derive() {
    _v.set(0, 0, -1).applyQuaternion(this.quat);
    this.yaw = Math.atan2(_v.x, -_v.z);
    this.speed = this.vel.dot(_v);
    this.gear = this.drive.gear;
    this.rpm = this.drive.rpm;
  }

  // Penalty contacts for the eight corners of the body box (roll-overs, belly on crests, landings on the nose).
  _bodyContacts() {
    this._bfx = this._bfy = this._bfz = this._btx = this._bty = this._btz = 0;
    if (this.contacts === 4 && _up.y >= 0.8) return;
    const p = this.p;
    const com = this.com;
    const vel = this.vel;
    const ang = this.angVel;
    const hx = this.half.x;
    const hz = this.half.z;
    const kN = p.mass * BODY_K * 0.25;
    const cN = p.mass * BODY_C * 0.25;
    for (let i = 0; i < 8; i++) {
      const lx = i & 1 ? hx : -hx;
      const ly = (i & 4 ? p.height : p.clearance) - this.comLocal.y;
      const lz = (i & 2 ? hz : -hz) - this.comLocal.z;
      const cx = _right.x * lx + _up.x * ly + _back.x * lz;
      const cy = _right.y * lx + _up.y * ly + _back.y * lz;
      const cz = _right.z * lx + _up.z * ly + _back.z * lz;
      const wy = com.y + cy;
      this.world.ground(com.x + cx, com.z + cz, wy + 0.5, _gnd);
      const depth = _gnd.y - wy;
      if (!(depth > 0)) continue;
      const nx = _gnd.nx, ny = _gnd.ny, nz = _gnd.nz;
      const vcx = vel.x + ang.y * cz - ang.z * cy;
      const vcy = vel.y + ang.z * cx - ang.x * cz;
      const vcz = vel.z + ang.x * cy - ang.y * cx;
      const vn = vcx * nx + vcy * ny + vcz * nz;
      let fn = kN * Math.min(depth, 0.5) - cN * vn;
      if (fn <= 0) continue;
      fn = Math.min(fn, p.mass * 40);
      // friction against the sliding direction, regularised near zero speed
      const tx = vcx - nx * vn, ty = vcy - ny * vn, tz = vcz - nz * vn;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const ff = tl > 1e-4 ? (-BODY_MU * fn * Math.min(1, tl / 0.6)) / tl : 0;
      const f1x = nx * fn + tx * ff, f1y = ny * fn + ty * ff, f1z = nz * fn + tz * ff;
      this._bfx += f1x; this._bfy += f1y; this._bfz += f1z;
      this._btx += cy * f1z - cz * f1y; this._bty += cz * f1x - cx * f1z; this._btz += cx * f1y - cy * f1x;
      if (depth > 0.6) com.y += (depth - 0.6) * 0.5; // deep inside the ground (streaming pop-in): float back up
    }
  }

  /** Snapshot for rewind / networking. */
  getState(out = {}) {
    out.com = (out.com || new THREE.Vector3()).copy(this.com);
    out.quat = (out.quat || new THREE.Quaternion()).copy(this.quat);
    out.vel = (out.vel || new THREE.Vector3()).copy(this.vel);
    out.angVel = (out.angVel || new THREE.Vector3()).copy(this.angVel);
    out.gear = this.drive.gear;
    out.steer = this.steer;
    out.nitro = this.nitro;
    return out;
  }
  setState(s) {
    this.com.copy(s.com);
    this.quat.copy(s.quat);
    this.vel.copy(s.vel);
    this.angVel.copy(s.angVel);
    this._posFromCom();
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.drive.gear = s.gear || 1;
    this.drive.shiftT = 0;
    this.steer = s.steer || 0;
    if (s.nitro !== undefined) this.nitro = s.nitro;
    const p = this.p;
    _v.set(0, 0, -1).applyQuaternion(this.quat);
    const vF = this.vel.dot(_v);
    for (const w of this.wheels) {
      w.omega = vF / p.R;
      w.ux = 0;
      w.uy = 0;
      w.rho = 0;
      w.gyValid = false;
    }
    this._endArcadeDrift();
    this.broken = false;
    this._derive();
  }

  /**
   * Interpolated pose -> car.root (+ wheel pivots [FL, FR, RL, RR] when present).
   * Wheel pivots get position.y (suspension travel), rotation.y (steer) and rotation.x (spin).
   */
  syncMesh(car, alpha = 1) {
    if (!car || !car.root) return;
    const root = car.root;
    root.position.lerpVectors(this.prevPos, this.pos, alpha);
    root.quaternion.slerpQuaternions(this.prevQuat, this.quat, alpha);
    const ws = car.wheels;
    if (!ws) return;
    const back = (1 - alpha) * (1 / 120);
    for (let i = 0; i < 4 && i < ws.length; i++) {
      const piv = ws[i];
      if (!piv) continue;
      const w = this.wheels[i];
      const ud = piv.userData;
      if (ud.restY === undefined) {
        ud.restY = piv.position.y;
        ud.flip = Math.abs(piv.rotation.y) > 1.5 ? Math.PI : 0; // factories that mirror a wheel by turning it round
        piv.rotation.order = 'YXZ';
      }
      piv.position.y = ud.restY + clamp(w.compression, -0.2, 0.25);
      piv.rotation.y = ud.flip - w.steer;
      piv.rotation.x = (ud.flip ? 1 : -1) * (w.angle - w.omega * back);
    }
  }
}

Vehicle.prototype._bfx = 0;
Vehicle.prototype._bfy = 0;
Vehicle.prototype._bfz = 0;
Vehicle.prototype._btx = 0;
Vehicle.prototype._bty = 0;
Vehicle.prototype._btz = 0;

export { SURFACES, SURFACE_ID };
