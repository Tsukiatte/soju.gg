// Aircraft of the ambient-life system, all in one SlotBatch draw call:
//   * airliners using YVR's south runway 08R/26L in westerly flow: arrivals fly a 3 degree glideslope over
//     Richmond onto 26L (gear down, landing lights, strobes), flare, roll out and taxi clear; departures taxi
//     on, line up, roll, rotate and climb out over the Strait of Georgia with the gear retracting;
//   * float planes shuttling between the Coal Harbour docks and the take-off reach off Brockton Point,
//     departing north-west over the Lions Gate Bridge and landing the other way.
// Movements are slots on a fixed timetable (pure functions of the life clock + a hash of the slot number):
// one airliner movement every ~96 s, one float plane movement every ~150 s.
//
// Public surface: createAircraft(game, lights) -> { meshes, update(t, ax, az), stats, dispose(),
//                 airlinerState(k, t, out), floatState(j, t, out) }
import { sharedUniforms } from '../../render/shaderlib.js';
import { llToXZ, DEG } from '../../core/geo.js';
import { buildModel, LIGHT, AIRLINER_BELLY_Y, FLOATPLANE_HUB_Y } from '../mesh/lifeModels.js';
import { SlotBatch } from './batch.js';
import { Path, hash1, smooth, TAU } from './common.js';
import * as WP from './waypoints.js';

// --- airliner timetable / kinematics ---------------------------------------------------------------
const AIR_PERIOD = 96; // s between runway movements (alternating arrival / departure)
const AIR_JITTER = 28; // s, +- half of this
const AIR_SLOTS = 6;
const GLIDE = Math.tan(3 * DEG);
const V_APP = 68; // m/s approach and touchdown speed
const FLARE = 260; // m before touchdown where the flare starts
const APPROACH_DIST = 15000; // m: arrivals appear this far out
const U_TOUCHDOWN = 430; // m from the east pavement end
const DECEL = 2.1;
const V_TAXI = 12;
const EXIT_R = 110; // m radius of the runway turn-off
const EXIT_STRAIGHT = 240;
const U_LINEUP = 90;
const LINEUP_R = 80;
const LINEUP_TAXI = 320; // m of taxi-in before lining up
const V_LINEUP = 9;
const HOLD = 10; // s lined up before the roll
const TO_ACCEL = 2.3;
const V_ROTATE = 78;
const V_CLIMB_RATE = 13;
const DEPART_DIST = 17500; // m after the line-up point where departures vanish
const SIZE = [1, 1, 1.18, 1, 1.55, 1];

// --- float plane timetable / kinematics ---------------------------------------------------------------
const FP_PERIOD = 150;
const FP_JITTER = 50;
const FP_SLOTS = 6;
const FP_TAXI = 8;
const FP_ACCEL = 1.5;
const FP_LIFTOFF = 34;
const FP_CLIMB = 4.3;
const FP_CEILING = 420;
const FP_APP = 36;
const FP_GLIDE = Math.tan(4.2 * DEG);
const FP_FLARE = 140;
const FP_TD_AFTER_RUN = 520; // touchdown this far (m) up the path from the run start
const FP_DECEL = 1.6;
const FP_DOCK_HOLD = 22;

const _ll = { x: 0, z: 0 };
const _p = { x: 0, y: 0, z: 0, yaw: 0 };
const _p2 = { x: 0, y: 0, z: 0, yaw: 0 };
const _p3 = { x: 0, y: 0, z: 0, yaw: 0 };
const _st = { active: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, param: 0, ground: false, landing: 0, strobe: false };

function wrapPi(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function createAircraft(game, lights) {
  const world = game.world;
  // runway frame: origin = east pavement end (26L threshold side), d = landing / take-off direction (west)
  llToXZ(WP.RUNWAY_SOUTH.east[1], WP.RUNWAY_SOUTH.east[0], _ll);
  const ex = _ll.x, ez = _ll.z;
  llToXZ(WP.RUNWAY_SOUTH.west[1], WP.RUNWAY_SOUTH.west[0], _ll);
  const rl = Math.hypot(_ll.x - ex, _ll.z - ez);
  const dx = (_ll.x - ex) / rl, dz = (_ll.z - ez) / rl;
  const rx = -dz, rz = dx; // right of the direction of travel (north side: terminal)
  const H = Math.atan2(dx, -dz);
  const tDec = (V_APP - V_TAXI) / DECEL;
  const dDec = V_APP * tDec - 0.5 * DECEL * tDec * tDec;
  const exitArc = (EXIT_R * Math.PI) / 3;
  const lineArc = (LINEUP_R * Math.PI) / 2;
  const tRot = V_ROTATE / TO_ACCEL;
  const dRot = 0.5 * TO_ACCEL * tRot * tRot;

  const fpPath = new Path(WP.FLOATPLANE_PATH, { step: 30 });
  // arc length of the run start (control point FLOATPLANE_RUN_START)
  llToXZ(WP.FLOATPLANE_PATH[WP.FLOATPLANE_RUN_START][1], WP.FLOATPLANE_PATH[WP.FLOATPLANE_RUN_START][0], _ll);
  let sRun = 0;
  {
    let best = Infinity;
    for (let i = 0; i < fpPath.count; i++) {
      const d = Math.hypot(fpPath.x[i] - _ll.x, fpPath.z[i] - _ll.z);
      if (d < best) {
        best = d;
        sRun = fpPath.cum[i];
      }
    }
  }
  const fpLen = fpPath.length;
  const fpTLo = (FP_LIFTOFF - FP_TAXI) / FP_ACCEL;
  const fpDLo = FP_TAXI * fpTLo + 0.5 * FP_ACCEL * fpTLo * fpTLo;
  const fpSTd = sRun + FP_TD_AFTER_RUN;
  const fpTDec = (FP_APP - FP_TAXI) / FP_DECEL;
  const fpDDec = FP_APP * fpTDec - 0.5 * FP_DECEL * fpTDec * fpTDec;

  const models = [];
  for (let i = 0; i < AIR_SLOTS; i++) models.push(buildModel('airliner', i));
  for (let i = 0; i < FP_SLOTS; i++) models.push(buildModel('floatplane', i));
  const dock = WP.FLOATPLANE_DOCK.map((d, i) => {
    models.push(buildModel('floatplane', i + 2));
    llToXZ(d[1], d[0], _ll);
    return { x: _ll.x, z: _ll.z, yaw: d[2] * DEG, slot: models.length - 1 };
  });
  const batch = new SlotBatch(models, { gearY: AIRLINER_BELLY_Y, hubY: FLOATPLANE_HUB_Y });
  const stats = { airliners: 0, floatplanes: 0, triangles: batch.triangles };

  const airTime = (k) => k * AIR_PERIOD + (hash1(k * 17 + 5) - 0.5) * AIR_JITTER;
  const fpTime = (j) => j * FP_PERIOD + (hash1(j * 29 + 11) - 0.5) * FP_JITTER;

  function runwayPoint(u, v, out) {
    out.x = ex + dx * u + rx * v;
    out.z = ez + dz * u + rz * v;
  }

  /** State of runway movement k (even = arrival on 26L, odd = departure) at life time t. */
  function airlinerState(k, t, out) {
    const tau = t - airTime(k);
    const size = SIZE[((k % AIR_SLOTS) + AIR_SLOTS) % AIR_SLOTS];
    let u = 0, v = 0, h = 0, yaw = H, pitch = 0, gear = 1, scale = 1, landing = 0;
    out.active = false;
    if (((k % 2) + 2) % 2 === 0) {
      // ---- arrival ----
      if (tau < 0) {
        const dist = -tau * V_APP;
        if (dist > APPROACH_DIST) return out;
        u = U_TOUCHDOWN - dist;
        h = dist > FLARE ? GLIDE * (dist - FLARE / 2) : (GLIDE * dist * dist) / (2 * FLARE);
        pitch = (2.5 + 3.5 * smooth(FLARE * 1.6, 0, dist)) * DEG;
        scale = smooth(APPROACH_DIST, APPROACH_DIST - 400, dist);
        landing = 1;
      } else {
        const run = tau < tDec ? V_APP * tau - 0.5 * DECEL * tau * tau : dDec + V_TAXI * (tau - tDec);
        const q = run - (dDec + 100);
        pitch = 6 * DEG * (1 - smooth(0, 3.5, tau));
        landing = tau < 20 ? 1 : 0;
        if (q <= 0) {
          u = U_TOUCHDOWN + run;
        } else {
          const qEnd = exitArc + EXIT_STRAIGHT;
          if (q > qEnd) return out;
          const th = Math.min(q, exitArc) / EXIT_R;
          const rest = Math.max(0, q - exitArc);
          u = U_TOUCHDOWN + dDec + 100 + EXIT_R * Math.sin(th) + rest * Math.cos(th);
          v = EXIT_R * (1 - Math.cos(th)) + rest * Math.sin(th);
          yaw = H + th;
          scale = 1 - smooth(qEnd - 25, qEnd, q);
        }
      }
    } else {
      // ---- departure ----
      if (tau < -HOLD) {
        const q = V_LINEUP * (-HOLD - tau);
        if (q > LINEUP_TAXI) return out;
        const th = Math.min(q, lineArc) / LINEUP_R;
        u = U_LINEUP - LINEUP_R * Math.sin(th);
        v = LINEUP_R * (1 - Math.cos(th)) + Math.max(0, q - lineArc);
        yaw = H - th;
        scale = smooth(LINEUP_TAXI, LINEUP_TAXI - 25, q);
      } else if (tau < 0) {
        u = U_LINEUP;
        landing = 1;
      } else if (tau < tRot) {
        u = U_LINEUP + 0.5 * TO_ACCEL * tau * tau;
        landing = 1;
      } else {
        const t2 = tau - tRot;
        const ta = Math.min(t2, 44);
        u = U_LINEUP + dRot + V_ROTATE * t2 + 0.25 * ta * ta + (t2 > 44 ? 22 * (t2 - 44) : 0);
        if (u > U_LINEUP + DEPART_DIST) return out;
        h = V_CLIMB_RATE * (t2 - 2 * (1 - Math.exp(-t2 / 2)));
        gear = 1 - smooth(3, 9, t2);
        landing = t2 < 70 ? 1 : 0;
        scale = 1 - smooth(DEPART_DIST - 1500, DEPART_DIST, u - U_LINEUP);
      }
      if (tau >= 0) pitch = (13 * smooth(tRot - 3, tRot + 2.5, tau) - 3.5 * smooth(tRot + 20, tRot + 60, tau)) * DEG;
    }
    runwayPoint(u, v, out);
    const ground = h <= 0.001;
    // wheels follow the terrain on the runway; in the air the reference eases over to the touchdown-zone
    // height so there is no step at rotation or in the flare
    const local = world.heightAt(out.x, out.z);
    const gy = ground ? local : local + (refY - local) * smooth(12, 60, h);
    out.y = Math.max(gy, 0) + 0.06 + h;
    out.yaw = yaw;
    out.pitch = pitch;
    out.roll = 0;
    out.scale = scale * size;
    out.param = gear;
    out.ground = ground;
    out.landing = landing;
    out.strobe = true;
    out.active = scale > 0.001;
    return out;
  }
  let refY = 0;

  /** State of float plane movement j (even = departure, odd = arrival). */
  function floatState(j, t, out) {
    const tau = t - fpTime(j);
    const dep = ((j % 2) + 2) % 2 === 0;
    let s = 0, h = 0, v = 0, pitch = 0, scale = 1, landing = 0, moving = true;
    out.active = false;
    if (dep) {
      const tTaxi = sRun / FP_TAXI;
      if (tau < -tTaxi - FP_DOCK_HOLD) return out;
      if (tau < -tTaxi) {
        s = 0;
        scale = smooth(-tTaxi - FP_DOCK_HOLD, -tTaxi - FP_DOCK_HOLD + 3, tau);
        moving = tau > -tTaxi - 8;
      } else if (tau < 0) {
        s = sRun + FP_TAXI * tau;
        v = FP_TAXI;
      } else if (tau < fpTLo) {
        s = sRun + FP_TAXI * tau + 0.5 * FP_ACCEL * tau * tau;
        v = FP_TAXI + FP_ACCEL * tau;
        pitch = 4.5 * DEG * smooth(1, 6, tau);
      } else {
        const t2 = tau - fpTLo;
        const ta = Math.min(t2, 20);
        s = sRun + fpDLo + FP_LIFTOFF * t2 + 0.175 * ta * ta + (t2 > 20 ? 7 * (t2 - 20) : 0);
        if (s > fpLen - 60) return out;
        v = FP_LIFTOFF + 0.35 * ta;
        const raw = FP_CLIMB * (t2 - 1.5 * (1 - Math.exp(-t2 / 1.5)));
        h = FP_CEILING * (1 - Math.exp(-raw / FP_CEILING));
        pitch = (4.5 + 3 * smooth(0, 3, t2) - 4.5 * smooth(60, 110, t2)) * DEG;
        scale = 1 - smooth(fpLen - 700, fpLen - 60, s);
        landing = 1;
      }
    } else if (tau < 0) {
      const dist = FP_APP * -tau;
      s = fpSTd + dist;
      if (s > fpLen - 60) return out;
      v = FP_APP;
      const raw = dist > FP_FLARE ? FP_GLIDE * (dist - FP_FLARE / 2) : (FP_GLIDE * dist * dist) / (2 * FP_FLARE);
      h = FP_CEILING * (1 - Math.exp(-raw / FP_CEILING));
      pitch = (0.5 + 4.5 * smooth(FP_FLARE * 1.5, 0, dist)) * DEG;
      scale = 1 - smooth(fpLen - 700, fpLen - 60, s);
      landing = 1;
    } else {
      const run = tau < fpTDec ? FP_APP * tau - 0.5 * FP_DECEL * tau * tau : fpDDec + FP_TAXI * (tau - fpTDec);
      s = fpSTd - run;
      v = tau < fpTDec ? FP_APP - FP_DECEL * tau : FP_TAXI;
      pitch = 5 * DEG * (1 - smooth(0, 4, tau));
      if (s <= 0) {
        const over = -s / FP_TAXI; // seconds spent at the dock
        if (over > FP_DOCK_HOLD) return out;
        s = 0;
        v = 0;
        moving = over < 6;
        scale = 1 - smooth(FP_DOCK_HOLD - 3, FP_DOCK_HOLD, over);
      }
    }
    fpPath.sample(s, _p, 20);
    let yaw = _p.yaw;
    // bank into turns while airborne
    let roll = 0;
    if (h > 3) {
      // curvature over a 180 m baseline, so the bank eases in and out of the turns
      fpPath.sample(Math.min(fpLen, s + 90), _p2, 20);
      fpPath.sample(Math.max(0, s - 90), _p3, 20);
      const curv = wrapPi(_p2.yaw - _p3.yaw) / 180;
      roll = Math.max(-0.5, Math.min(0.5, Math.atan((v * v * curv) / 9.81)));
    }
    if (!dep) {
      yaw += Math.PI;
      roll = -roll;
    }
    const off = 16 + 54 * smooth(0, 60, h);
    out.x = _p.x + Math.cos(yaw) * off;
    out.z = _p.z + Math.sin(yaw) * off;
    out.y = h + (h < 0.5 ? 0.05 * Math.sin(t * 1.3 + j) : 0);
    out.yaw = yaw;
    out.pitch = pitch;
    out.roll = roll;
    out.scale = scale;
    out.param = moving ? (t * 31) % TAU : 0.6;
    out.ground = h < 0.5;
    out.landing = landing;
    out.strobe = moving;
    out.active = scale > 0.001;
    return out;
  }

  function addLights(model, st, t, phase) {
    const L = model.lights;
    const cam = game.camera.position;
    const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
    const sp = Math.sin(st.pitch);
    // how squarely the aircraft points at the camera (landing lights are directional)
    const tx = cam.x - st.x, ty = cam.y - st.y, tz = cam.z - st.z;
    const tl = Math.hypot(tx, ty, tz) || 1;
    const facing = Math.max(0, (sy * tx - cy * tz) / tl);
    const beam = 0.12 + 2.2 * Math.pow(facing, 6);
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      const kind = l[3];
      let gain = 1;
      if (kind === LIGHT.LANDING) {
        if (!st.landing) continue;
        gain = beam;
      } else if ((kind === LIGHT.STROBE || kind === LIGHT.BEACON) && !st.strobe) continue;
      const lx = l[0] * st.scale, ly = l[1] * st.scale, lz = l[2] * st.scale;
      lights.add(st.x + lx * cy - lz * sy, st.y + ly - lz * sp, st.z + lx * sy + lz * cy, kind, l[4] * st.scale, phase + (kind === LIGHT.STROBE ? 0 : i * 0.37), gain);
    }
  }

  return {
    meshes: [batch.mesh],
    stats,
    airlinerState,
    floatState,
    /** next runway movements for debugging / tests: [{k, kind, inSeconds}] */
    schedule(t, n = 4) {
      const out = [];
      const k0 = Math.floor(t / AIR_PERIOD);
      for (let k = k0; out.length < n; k++) {
        if (airTime(k) > t) out.push({ k, kind: k % 2 === 0 ? 'arrival' : 'departure', inSeconds: Math.round(airTime(k) - t) });
      }
      return out;
    },
    update(t, ax, az) {
      runwayPoint(U_TOUCHDOWN, 0, _p);
      refY = world.heightAt(_p.x, _p.z);
      const cam = game.camera.position;
      const night = sharedUniforms.uNight.value;
      for (let i = 0; i < AIR_SLOTS + FP_SLOTS; i++) batch.hide(i);
      let na = 0;
      const k0 = Math.floor(t / AIR_PERIOD);
      for (let k = k0 - 3; k <= k0 + 3; k++) {
        airlinerState(k, t, _st);
        if (!_st.active) continue;
        const slot = ((k % AIR_SLOTS) + AIR_SLOTS) % AIR_SLOTS;
        batch.set(slot, _st.x - ax, _st.y, _st.z - az, _st.yaw, _st.pitch, _st.roll, _st.scale, _st.param);
        na++;
        if (lights.inRange(_st.x, _st.z)) addLights(models[slot], _st, t, slot * 0.23);
      }
      let nf = 0;
      const j0 = Math.floor(t / FP_PERIOD);
      for (let j = j0 - 5; j <= j0 + 5; j++) {
        floatState(j, t, _st);
        if (!_st.active) continue;
        const slot = AIR_SLOTS + (((j % FP_SLOTS) + FP_SLOTS) % FP_SLOTS);
        batch.set(slot, _st.x - ax, _st.y, _st.z - az, _st.yaw, _st.pitch, _st.roll, _st.scale, _st.param);
        nf++;
        const ddx = _st.x - cam.x, ddz = _st.z - cam.z;
        if (ddx * ddx + ddz * ddz < 9000 * 9000 && (night > 0.02 || _st.landing)) addLights(models[slot], _st, t, slot * 0.23);
      }
      for (let i = 0; i < dock.length; i++) {
        const d = dock[i];
        batch.set(d.slot, d.x - ax, 0.04 * Math.sin(t * 1.1 + i * 2), d.z - az, d.yaw + 0.03 * Math.sin(t / 9 + i), 0, 0.02 * Math.sin(t * 0.9 + i), 1, 0.6);
      }
      stats.airliners = na;
      stats.floatplanes = nf;
    },
    dispose() {
      batch.dispose();
    },
  };
}
