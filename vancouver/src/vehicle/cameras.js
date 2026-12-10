// System 'cameras': drives game.camera from the player's car (docs/ARCHITECTURE.md 6.3).
//
//   cameras.mode            'chase' | 'far' | 'hood' | 'bumper' | 'cinematic'
//   cameras.setMode(m)      cameras.next()  (C cycles chase -> far -> hood -> bumper)
//   cameras.shake(amount 0..1)                      impacts, explosions, landings
//   cameras.setOverride(fn(camera, dt) | null)      menus, garage, photo mode take the camera over
//
// The chase camera is a spring arm: its yaw follows a blend of the car's heading and its direction of
// travel through a critically damped spring and leads into corners with the yaw rate; the arm tilts with
// the road, gets longer and wider (FOV) with speed, turns round after a moment of reversing, cuts to the
// rear view while B is held, is shortened by walls and lifted over terrain. Everything reads the
// interpolated pose of the car model (player.update runs first), so it is smooth at any frame rate.
// The cinematic orbit comes on by itself in 'menu' mode and after the player has been idle for a while.
// Does nothing while the fly camera is active or when there is no player.
import * as THREE from 'three';
import { SURFACES } from './tire.js';

const MODES = ['chase', 'far', 'hood', 'bumper', 'cinematic'];
const CYCLE = ['chase', 'far', 'hood', 'bumper'];

// ---- chase arm (metres; the car's length / height are added where noted)
const CHASE = { dist: 3.7, distLen: 0.52, height: 0.95, lookH: 0.8, far: 0 };
const FAR = { dist: 7.2, distLen: 0.6, height: 2.3, lookH: 0.8, far: 1 };
const DIST_SPEED = -0.6; // arm length change at full speed effect (closer: the wider FOV shrinks the car)
const HEIGHT_SPEED = -0.28; // m the camera sinks towards the road at full speed effect
const DIST_BOOST = 0.9; // extra arm length while boosting
const DIST_ACCEL = 0.06; // m of arm per m/s^2 of acceleration (the car pulls away / comes back)
const DIST_ACCEL_MAX = 0.7;
// ---- speed effects (setting 'speedFx': full | reduced | off)
const SFX_SPEED = [60 / 3.6, 200 / 3.6]; // m/s: none below, full above (smoothstep between)
const FOV_SFX = 18; // degrees added at full speed effect (62 -> 80)
const FOV_PUNCH = 5; // degrees of the short kick when a boost starts
const PUNCH_DECAY = 3.2; // 1/s
const SFX_SHAKE = 0.045; // fine shake amount at full speed effect (+ more while boosting)
const BLUR_MAX = 0.8; // post.uSpeedBlur at full speed effect, + BLUR_BOOST while boosting
const BLUR_BOOST = 0.3;
const VIG_MAX = 0.3;
const CHROMA_BOOST = 0.7;
const BOOST_EASE = 0.25; // s smoothing of the boost state for the post effects
const SPEED_FULL = 75; // m/s at which the speed effects are at their maximum
const YAW_TIME = [0.24, 0.13]; // s spring time of the arm yaw at rest .. at full speed
const PITCH_TIME = 0.32;
const DIST_TIME = 0.4;
const HEIGHT_TIME = 0.09; // s smoothing of the car's height (suspension bounce, kerbs)
const HEIGHT_SLACK = 0.45; // m the smoothed height may be away from the real one
const VEL_BLEND = 0.5; // share of the body slip angle the arm follows (shows the car sideways in a drift)
const LEAD_GAIN = 0.26; // s: arm yaw lead per rad/s of yaw rate (looks into the corner)
const LEAD_MAX = 0.3; // rad
const LOOK_AHEAD = [3.2, 0.035]; // m + s x speed in front of the car the camera aims at
const PITCH_MAX = 0.42; // rad of road slope the arm follows
const REVERSE_FLIP = 0.75; // s of reversing before the camera turns round
const REVERSE_BACK = 0.3; // s of driving forwards before it turns back
const FOV_BOOST = 7; // degrees added while boosting
const FOV_TIME = 0.45;
const FOV_ONBOARD = 9; // hood / bumper cameras are this much wider
const FOV_CINEMATIC = 40;
// ---- collision of the arm
const GROUND_CLEAR = 0.65; // m the camera stays above the ground
const WALL_MARGIN = 0.45; // m the camera stays in front of a wall
const MIN_ARM = 0.28; // shortest arm as a share of its length
const ARM_OUT_TIME = 0.5; // s to grow back after an obstruction
// ---- shake
const SHAKE_DECAY = 4.2; // 1/s
const SHAKE_POS = 0.22; // m at amount 1
const SHAKE_ROT = 0.028; // rad at amount 1
const ROUGH_SHAKE = 0.55; // amount per unit of surface roughness at 20 m/s
// ---- on-board cameras
const ONBOARD_TIME = 0.045; // s smoothing of the body attitude
// ---- cinematic orbit
const ORBIT_RATE = 0.16; // rad/s
const ORBIT_RADIUS = [5.4, 1.55]; // m + x car length
const ORBIT_HEIGHT = [0.9, 2.6];
const IDLE_SECONDS = 22; // s without input at standstill before the orbit starts
const SNAP_JUMP = 25; // m the car may move in one frame before the camera cuts instead of following

const SFX_FULL = { fov: 1, shake: 1, blur: 1, name: 'full' };
const SFX_REDUCED = { fov: 0.5, shake: 0, blur: 0, name: 'reduced' };
const SFX_OFF = { fov: 0, shake: 0, blur: 0, name: 'off' };

const TAU = Math.PI * 2;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

/** Critically damped spring towards a moving target (Game Programming Gems 4, "smooth damp"). */
class Damp {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  snap(x) {
    this.x = x;
    this.v = 0;
  }
  to(target, time, dt) {
    if (!(dt > 0)) return this.x;
    const omega = 2 / Math.max(time, 1e-3);
    const k = omega * dt;
    const exp = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const change = this.x - target;
    const temp = (this.v + omega * change) * dt;
    this.v = (this.v - omega * temp) * exp;
    this.x = target + (change + temp) * exp;
    return this.x;
  }
  angleTo(target, time, dt) {
    return this.to(this.x + wrap(target - this.x), time, dt);
  }
}

export function create(game) {
  const settings = game.settings;
  const input = game.input;
  const camera = game.camera;
  const world = game.world;

  const armYaw = new Damp();
  const armPitch = new Damp();
  const armDist = new Damp(7);
  const armLimit = new Damp(1);
  const carY = new Damp();
  const fov = new Damp(settings.get('fov') || 62);
  const accel = new Damp();
  const lift = new Damp();
  const onboardQuat = new THREE.Quaternion();

  const _f = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _gnd = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  const segs = [];
  const offs = [];

  let override = null;
  let snap = true;
  let shakeAmt = 0;
  let reverseT = 0;
  let forwardT = 0;
  let flipped = false;
  let idleT = 0;
  let autoOrbit = false;
  let orbit = Math.PI * 0.75;
  let lastSpeed = 0;
  let lastMode = '';
  let haveLast = false;
  let fovPunch = 0;
  const boostS = new Damp();
  const lastPos = new THREE.Vector3();
  const _vp = new THREE.Vector3();
  const st = { mode: 'chase', active: '', fov: 0, arm: 0, shake: 0, speedFx: 'full', blur: 0 };

  /** Speed-effect level of the 'speedFx' setting: fov share, shake on, blur on. */
  function sfxLevel() {
    const m = settings.get('speedFx');
    if (m === 'off') return SFX_OFF;
    if (m === 'reduced') return SFX_REDUCED;
    return SFX_FULL;
  }

  function clearPost(post) {
    if (!post) return;
    if (post.uTrail) post.uTrail.value = 0;
    if (post.uSpeedBlur) post.uSpeedBlur.value = 0;
    if (post.uSpeedVig) post.uSpeedVig.value = 0;
    if (post.uChroma) post.uChroma.value = 0;
  }

  /** Largest share (MIN_ARM..1) of the way from a to b that no wall blocks. */
  function wallLimit(ax, ay, az, bx, by, bz) {
    if (!world.obstacles) return 1;
    const n = world.obstacles(Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1, segs);
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (!n || len < 1e-3) return 1;
    let best = 1;
    for (let i = 0; i < n; i++) {
      const s = segs[i];
      const ex = s.x2 - s.x1, ez = s.z2 - s.z1;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((s.x1 - ax) * ez - (s.z1 - az) * ex) / den;
      const u = ((s.x1 - ax) * dz - (s.z1 - az) * dx) / den;
      if (u < 0 || u > 1 || t <= 0) continue;
      const tm = t - WALL_MARGIN / len; // stay in front of the wall
      if (tm >= best) continue;
      const y = ay + (by - ay) * clamp(t, 0, 1);
      if (y < (s.y0 ?? -1e9) - 0.3 || y > (s.y1 ?? 1e9) + 0.3) continue;
      best = tm;
    }
    return clamp(best, MIN_ARM, 1);
  }

  /** Keeps `pos` above the ground and the line of sight from the car (ax..) clear of a crest. */
  function groundLift(pos, ax, ay, az) {
    let up = 0;
    const g = world.ground(pos.x, pos.z, pos.y + 1.5, _gnd).y;
    if (pos.y < g + GROUND_CLEAR) up = g + GROUND_CLEAR - pos.y;
    const mx = (ax + pos.x) / 2, mz = (az + pos.z) / 2;
    const my = (ay + pos.y) / 2;
    const gm = world.ground(mx, mz, my + 1.5, _gnd).y;
    if (my + up * 0.5 < gm + 0.3) up = Math.max(up, (gm + 0.3 - my) * 2);
    return up;
  }

  function applyShake(amount, t) {
    if (amount <= 1e-4) return;
    const a = Math.min(amount, 1.5);
    const n1 = Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.9 + 1.7) * 0.4;
    const n2 = Math.sin(t * 53.1 + 0.6) * 0.6 + Math.sin(t * 29.3 + 4.1) * 0.4;
    const n3 = Math.sin(t * 44.7 + 2.9) * 0.6 + Math.sin(t * 71.9 + 0.3) * 0.4;
    camera.translateX(n1 * SHAKE_POS * a);
    camera.translateY(n2 * SHAKE_POS * a);
    camera.rotateZ(n3 * SHAKE_ROT * a);
    camera.rotateX(n2 * SHAKE_ROT * 0.6 * a);
  }

  const cameras = {
    name: 'cameras',
    mode: MODES.includes(settings.get('cameraMode')) ? settings.get('cameraMode') : 'chase',
    modes: MODES,

    init() {
      const cut = () => {
        snap = true;
      };
      offs.push(game.events.on('teleport', cut));
      offs.push(game.events.on('respawn', cut));
      offs.push(game.events.on('carChanged', cut));
      offs.push(game.events.on('modeChanged', cut));
      // short FOV kick when the player's boost starts (a slipstream only tugs)
      offs.push(game.events.on('boost', (e) => {
        if (!e || !(e.duration > 0)) return;
        fovPunch = Math.max(fovPunch, e.kind === 'draft' ? FOV_PUNCH * 0.4 : FOV_PUNCH);
      }));
      // the options screen writes the setting; setMode ignores the echo of its own settings.set
      offs.push(game.events.on('settingsChanged', ({ key, value }) => {
        if (key === 'cameraMode') this.setMode(value);
      }));
      const m = game.params.get('camera');
      if (m && MODES.includes(m)) this.mode = m;
    },

    setMode(m) {
      if (!MODES.includes(m) || m === this.mode) return;
      this.mode = m;
      autoOrbit = false;
      idleT = 0;
      if (CYCLE.includes(m)) settings.set('cameraMode', m);
    },

    /** Next driving camera (the 'camera' action, C). */
    next() {
      const i = CYCLE.indexOf(this.mode);
      this.setMode(CYCLE[(i + 1) % CYCLE.length]);
      return this.mode;
    },

    /** Kick the camera: 0..1, larger values add up to a limit. */
    shake(amount = 0.5) {
      shakeAmt = Math.min(1.5, Math.max(shakeAmt, amount) + amount * 0.25);
    },

    /** fn(camera, dt) positions the camera itself every frame until setOverride(null). */
    setOverride(fn) {
      override = typeof fn === 'function' ? fn : null;
      snap = true;
    },
    get override() {
      return override;
    },

    update(dt) {
      const player = game.player;
      if (!player?.vehicle || game.systems.flycam?.active) return;
      if (input.pressed('camera') && (game.mode === 'roam' || game.mode === 'race') && !override) {
        this.next();
        game.events.emit('toast', { text: 'Camera: ' + this.mode, kind: 'info' });
      }
      // idle orbit
      const v = player.vehicle;
      const inp = v.input || {}; // the driver's inputs (v.brake also holds the automatic hold brake)
      const busy = Math.abs(v.speed) > 0.4 || inp.throttle > 0.05 || inp.brake > 0.05 || Math.abs(inp.steer || 0) > 0.05 || input.held('lookBack');
      if (busy || game.mode !== 'roam' || game.paused) {
        idleT = 0;
        if (autoOrbit) {
          autoOrbit = false;
          snap = true;
        }
      } else {
        idleT += dt;
        if (idleT > IDLE_SECONDS && !autoOrbit) {
          autoOrbit = true;
          snap = true;
        }
      }
    },

    lateUpdate(dt) {
      const player = game.player;
      const post = game.pipeline?.post;
      if (game.systems.flycam?.active) {
        clearPost(post);
        return;
      }
      if (override) {
        clearPost(post);
        override(camera, dt);
        return;
      }
      const v = player?.vehicle;
      const car = player?.car;
      if (!v || !car) {
        clearPost(post);
        return;
      }

      const root = car.root;
      const P = root.position;
      const dims = v.spec?.dims || {};
      const carLen = dims.length || 4.4;
      const carH = dims.height || 1.45;
      const now = game.time.now;

      // car jumped (teleport without an event, rewind release ...) -> cut
      if (haveLast && lastPos.distanceToSquared(P) > SNAP_JUMP * SNAP_JUMP) snap = true;
      lastPos.copy(P);
      haveLast = true;

      const active = game.mode === 'menu' || autoOrbit ? 'cinematic' : this.mode;
      if (active !== lastMode) {
        if (!(lastMode === 'chase' && active === 'far') && !(lastMode === 'far' && active === 'chase')) snap = true;
        lastMode = active;
      }

      _f.set(0, 0, -1).applyQuaternion(root.quaternion);
      const heading = Math.atan2(_f.x, -_f.z);
      const slope = Math.asin(clamp(_f.y, -1, 1));
      const sp = Math.hypot(v.vel.x, v.vel.z);
      const fwdSpeed = v.speed;
      const speedK = clamp(sp / SPEED_FULL, 0, 1);
      const baseFov = Number(settings.get('fov')) || 62;
      const lookBack = input.held('lookBack') && (game.mode === 'roam' || game.mode === 'race');
      // speed effects: 0 below 60 km/h, 1 from 200 km/h, eased
      const lvl = sfxLevel();
      const sk = clamp((sp - SFX_SPEED[0]) / (SFX_SPEED[1] - SFX_SPEED[0]), 0, 1);
      const sfx = fwdSpeed > 0 ? sk * sk * (3 - 2 * sk) : 0; // blur, shake: late and soft
      const sfxView = fwdSpeed > 0 ? sk * (2 - sk) : 0; // FOV, arm, vignette: felt early (half at ~105 km/h)
      boostS.to(v.boosting ? 1 : 0, BOOST_EASE, dt);
      const boostK = clamp(boostS.x, 0, 1) * clamp(sp / 15, 0, 1);
      fovPunch *= Math.exp(-PUNCH_DECAY * dt);
      if (fovPunch < 0.05) fovPunch = 0;
      const fovSpeed = lvl.fov * (FOV_SFX * sfxView +(v.boosting ? FOV_BOOST : 0) + fovPunch);

      // longitudinal acceleration, smoothed (arm length reacts to it)
      if (dt > 0) accel.to(clamp((fwdSpeed - lastSpeed) / dt, -14, 14), 0.25, dt);
      lastSpeed = fwdSpeed;

      // reversing: turn round after a moment, back when driving forwards again
      if (fwdSpeed < -1.5) {
        reverseT += dt;
        forwardT = 0;
        if (reverseT > REVERSE_FLIP) flipped = true;
      } else {
        reverseT = 0;
        if (fwdSpeed > 1) {
          forwardT += dt;
          if (forwardT > REVERSE_BACK) flipped = false;
        } else forwardT = 0;
      }

      let fovTarget = baseFov;
      // impacts / landings / boost kicks always (halved without speed shake); speed and road buzz only on 'full'
      let shake = shakeAmt * shakeAmt * (lvl.shake ? 1 : 0.5);
      const rough = SURFACES[v.surface]?.rough || 0;
      if (v.onGround && lvl.shake) {
        shake += SFX_SHAKE * (sfx + 0.6 * boostK);
        shake += ROUGH_SHAKE * rough * clamp(sp / 20, 0, 1.5);
      }

      if (active === 'chase' || active === 'far') {
        const cfg = active === 'far' ? FAR : CHASE;
        // where the arm should point
        let yawT = heading;
        const beta = v.driftAngle || 0;
        if (fwdSpeed > 3) {
          yawT += beta * VEL_BLEND * clamp((fwdSpeed - 3) / 8, 0, 1);
          const lead = clamp(v.yawRate * LEAD_GAIN, -LEAD_MAX, LEAD_MAX) * clamp(fwdSpeed / 12, 0, 1);
          yawT += lead * (1 - clamp(Math.abs(beta) / 0.3, 0, 1));
        }
        if (flipped) yawT += Math.PI;
        const distT = cfg.dist + cfg.distLen * carLen + DIST_SPEED * lvl.fov * sfxView +(v.boosting ? DIST_BOOST : 0) + clamp(accel.x * DIST_ACCEL, -DIST_ACCEL_MAX, DIST_ACCEL_MAX);
        if (snap) {
          armYaw.snap(yawT);
          armPitch.snap(v.onGround ? clamp(slope, -PITCH_MAX, PITCH_MAX) : 0);
          armDist.snap(distT);
          armLimit.snap(1);
          carY.snap(P.y);
          lift.snap(0);
        } else {
          armYaw.angleTo(yawT, lerp(YAW_TIME[0], YAW_TIME[1], speedK), dt);
          if (v.onGround) armPitch.to(clamp(slope, -PITCH_MAX, PITCH_MAX), PITCH_TIME, dt);
          armDist.to(distT, DIST_TIME, dt);
          carY.to(P.y, HEIGHT_TIME, dt);
          carY.x = clamp(carY.x, P.y - HEIGHT_SLACK, P.y + HEIGHT_SLACK);
        }
        const yaw = lookBack ? heading + (flipped ? 0 : Math.PI) : armYaw.x;
        const pitch = armPitch.x * Math.cos(yaw - heading);
        const cp = Math.cos(pitch);
        const dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
        const baseY = carY.x;
        const camH = carH + cfg.height + HEIGHT_SPEED * lvl.fov * sfxView;
        const ahead = LOOK_AHEAD[0] + LOOK_AHEAD[1] * sp;
        // arm from a pivot above the car to the camera, shortened by walls
        const px = P.x, py = baseY + carH * 0.85, pz = P.z;
        _c.set(P.x - dx * armDist.x, baseY + camH - dy * armDist.x, P.z - dz * armDist.x);
        const lim = wallLimit(px, py, pz, _c.x, _c.y, _c.z);
        if (lim < armLimit.x || snap) armLimit.snap(lim);
        else armLimit.to(lim, ARM_OUT_TIME, dt);
        if (armLimit.x < 0.999) _c.set(px + (_c.x - px) * armLimit.x, py + (_c.y - py) * armLimit.x, pz + (_c.z - pz) * armLimit.x);
        // terrain: up at once, down smoothly
        const up = groundLift(_c, px, py, pz);
        if (up > lift.x || snap) lift.snap(up);
        else lift.to(up, 0.4, dt);
        _c.y += lift.x;
        camera.position.copy(_c);
        _t.set(P.x + dx * ahead, baseY + carH * cfg.lookH + dy * ahead + lift.x * 0.35, P.z + dz * ahead);
        camera.up.set(0, 1, 0);
        camera.lookAt(_t);
        fovTarget = baseFov + fovSpeed;
        st.arm = armDist.x * armLimit.x;
      } else if (active === 'hood' || active === 'bumper') {
        const back = lookBack ? 1 : 0;
        const clearance = dims.clearance || 0.14;
        if (active === 'hood') _p.set(0, Math.max(carH * 0.8, clearance + 0.85), back ? carLen * 0.52 : -carLen * 0.22);
        else _p.set(0, clearance + 0.4, back ? carLen * 0.5 + 0.12 : -(carLen * 0.5 + 0.12));
        _q.copy(root.quaternion);
        if (back) _q.multiply(_qBack);
        if (snap || !(dt > 0)) onboardQuat.copy(_q);
        else onboardQuat.slerp(_q, 1 - Math.exp(-dt / ONBOARD_TIME));
        camera.position.copy(_p.applyQuaternion(root.quaternion).add(P));
        camera.quaternion.copy(onboardQuat);
        fovTarget = baseFov + FOV_ONBOARD + fovSpeed * 0.7;
        shake *= 1.4; // the body shakes with the car
        st.arm = 0;
      } else {
        // cinematic orbit round the car
        orbit += dt * ORBIT_RATE;
        const r = (ORBIT_RADIUS[0] + ORBIT_RADIUS[1] * carLen) * (1 + 0.12 * Math.sin(now * 0.11));
        const h = lerp(ORBIT_HEIGHT[0], ORBIT_HEIGHT[1], 0.5 + 0.5 * Math.sin(now * 0.07 + 1));
        const px = P.x, py = P.y + carH * 0.6, pz = P.z;
        _c.set(P.x + Math.sin(orbit) * r, P.y + h, P.z - Math.cos(orbit) * r);
        const lim = wallLimit(px, py, pz, _c.x, _c.y, _c.z);
        if (lim < armLimit.x || snap) armLimit.snap(lim);
        else armLimit.to(lim, ARM_OUT_TIME * 2, dt);
        if (armLimit.x < 0.999) _c.set(px + (_c.x - px) * armLimit.x, py + (_c.y - py) * armLimit.x, pz + (_c.z - pz) * armLimit.x);
        _c.y += groundLift(_c, px, py, pz);
        camera.position.copy(_c);
        _t.set(px, py, pz);
        camera.up.set(0, 1, 0);
        camera.lookAt(_t);
        fovTarget = FOV_CINEMATIC;
        shake = shakeAmt * shakeAmt;
        st.arm = r * armLimit.x;
      }

      if (snap) fov.snap(fovTarget);
      else fov.to(fovTarget, FOV_TIME, dt);
      if (Math.abs(camera.fov - fov.x) > 0.01) {
        camera.fov = fov.x;
        camera.updateProjectionMatrix();
      }
      applyShake(shake, now);
      shakeAmt *= Math.exp(-SHAKE_DECAY * dt);
      if (shakeAmt < 0.005) shakeAmt = 0;

      // speed trails of the post pass
      if (post?.uTrail) {
        const trail = active === 'cinematic' ? 0 : clamp((sp - 42) / 48, 0, 1);
        post.uTrail.value = Math.max(trail * trail, v.boosting && active !== 'cinematic' ? 0.75 : 0);
      }
      // speed blur / vignette / fringe of the final blit, centred on the vanishing point of travel
      if (post?.uSpeedBlur) {
        const on = active === 'cinematic' || game.paused ? 0 : 1;
        const blur = on * lvl.blur * clamp(BLUR_MAX * Math.pow(sfx, 1.5) + BLUR_BOOST * boostK * sfx, 0, 1);
        post.uSpeedBlur.value = blur;
        post.uSpeedVig.value = on * lvl.fov * VIG_MAX * clamp(sfx * 0.6 + sfxView * 0.4 + 0.4 * boostK, 0, 1);
        post.uChroma.value = on * lvl.blur * CHROMA_BOOST * boostK * clamp(sp / 30, 0, 1);
        const c = post.uSpeedCenter.value;
        if (sp > 2) {
          _vp.set(camera.position.x + v.vel.x * 40, camera.position.y + v.vel.y * 40, camera.position.z + v.vel.z * 40);
          camera.updateMatrixWorld();
          _vp.project(camera);
          const ok = Number.isFinite(_vp.x) && Math.abs(_vp.z) < 1;
          const tx = ok ? clamp(0.5 + _vp.x * 0.5, 0.3, 0.7) : 0.5;
          const ty = ok ? clamp(0.5 + _vp.y * 0.5, 0.3, 0.7) : 0.5;
          const k = snap ? 1 : 1 - Math.exp(-dt / 0.12);
          c.set(c.x + (tx - c.x) * k, c.y + (ty - c.y) * k);
        }
        st.blur = Math.round(blur * 100) / 100;
      }
      snap = false;
      st.mode = this.mode;
      st.active = active;
      st.fov = Math.round(fov.x * 10) / 10;
      st.shake = Math.round(shake * 100) / 100;
      st.speedFx = lvl.name;
    },

    stats() {
      return st;
    },

    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      override = null;
      clearPost(game.pipeline?.post);
    },
  };

  const _qBack = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  return cameras;
}
