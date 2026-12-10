// SkyTrain: elevated guideways, generic stations and running trains (system 'transit').
//
// Data: data/rail.bin (docs/contracts/transit.md), loaded once (~55 kB). Everything is built on
// the main thread in small time slices by the pure builders in ./mesh/railMesh.js:
//   * ONE merged guideway mesh around game.focus: full detail (parapets, rails, T piers, stations)
//     within NEAR_R, a cheap box-girder form out to FAR_R; rebuilt when the focus moved REBUILD_DIST.
//   * ONE small textured mesh with the name boards of the nearest stations (canvas atlas).
//   * ONE InstancedMesh with every visible train car (dither-faded at tunnel portals / range).
// Trains follow a deterministic timetable computed from the shared clock
// (game.systems.net?.time?.() ?? game.time.now, the same convention as src/world/signals.js), so
// every player in a room sees the same trains. Budget: 3 draw calls, <= ~60k triangles.
//
// Public surface (game.systems.transit)
//   rail                      decoded data ({lines, stations, paths}) or null when rail.bin is missing
//   trains()                  -> [{line, path, dir, x, y, z, s, speed}] of the currently active trains
//   stationsNear(x, z, r)     -> stations within r metres
//   queryObstacles(...)       collider provider (piers of the full-detail guideway), registered in
//                             game.world.colliderProviders
//   stats()                   counters for window.__stats.loaded.transit
import * as THREE from 'three';
import { fetchBin, dataUrl } from '../core/loader.js';
import { sharedUniforms, GLSL, worldMaterial } from '../render/shaderlib.js';
import {
  decodeRail, MeshBuilder, buildGuideway, buildStation, buildCar, pathRight,
  KIND_GRADE, KIND_ELEVATED, KIND_UNDERGROUND, PF_SHARED,
} from './mesh/railMesh.js';

// ---- tunables -----------------------------------------------------------------------------
const NEAR_R = 1000; // m: full-detail guideway and stations
const FAR_R = 3000; // m: cheap guideway form
const RAIL_R = 500; // m: running rails are drawn this close
const REBUILD_DIST = 220; // m the focus may move before the merged mesh is rebuilt
const CHUNK = 32; // path points per build chunk (~320 m)
const BUILD_MS = 1.5; // main-thread budget per frame while rebuilding
const MAX_VERTS = 150000; // guideway vertex capacity (4 per quad)
const TRAIN_R = 2600; // m: trains are instanced inside this range
const TRAIN_FADE = 300; // m: dither fade band at the edge of TRAIN_R
const MAX_CARS = 64;
const BASE_CAR_LEN = 17; // m, length of the car mesh; other lengths scale it
const CAR_GAP = 0.7; // m between cars
const BOGIE = 0.34; // bogie centres at +- this fraction of the car length
const ACCEL = 1.0; // m/s^2
const DECEL = 1.0;
const LAT_ACC = 1.2; // m/s^2 comfort limit in curves
const MIN_CURVE_V = 7; // m/s
const DWELL = 15; // s at every station
const LAYOVER = 25; // s at the far terminus before the return trip leaves
const MIN_TURNBACK_GAP = 90; // s a single-track terminus must be clear before the next arrival
const PHASE_STEP = 5; // s resolution of the timetable phase search
const TABLE_DS = 5; // m timetable resolution
const PORTAL_HIDE = 12; // m from a tunnel portal where a train is fully hidden
const PORTAL_FADE = 45; // m over which it fades in
const SIGN_ROWS = 8;
const SIGN_W = 256;
const SIGN_ROW_H = 32;
const MIN_ELEVATED_CLEARANCE = 2.6; // deck stays this far above the client terrain

export function create(game) {
  let rail = null;
  let chunks = [];
  let services = [];
  let terrainMode = false;
  let guideMesh = null;
  let signMesh = null;
  let trainMesh = null;
  let signCanvas = null;
  let signTex = null;
  let job = null;
  let dirty = true;
  let dirtyAt = 0;
  let roadsOk = true;
  const built = { x: Infinity, z: Infinity };
  const builder = new MeshBuilder(MAX_VERTS);
  const signBuilder = new MeshBuilder(SIGN_ROWS * 8, true);
  let piers = []; // x, z, fx, fz, half, y0, y1 per pier of the current mesh
  let piersNext = [];
  const active = []; // pooled train records for trains()
  let activeCount = 0;
  const st = { trains: 0, cars: 0, guidewayTris: 0, signTris: 0, carTris: 0, rebuilds: 0, lastBuildMs: 0, piers: 0 };
  const _road = {};
  const _a = { x: 0, y: 0, z: 0, half: 0, vis: 0 };
  const _b = { x: 0, y: 0, z: 0, half: 0, vis: 0 };
  const _m = new Float32Array(16);

  const heightAt = (x, z) => game.world.heightAt(x, z);
  const clock = () => {
    const t = game.systems.net?.time?.();
    return typeof t === 'number' && isFinite(t) ? t : game.time.now;
  };

  // ---- per-path derived data ----------------------------------------------------------------
  function prepare() {
    for (const p of rail.paths) {
      p.yr = new Float32Array(p.n);
      p.rx = new Float32Array(p.n);
      p.rz = new Float32Array(p.n);
      p.vis = new Float32Array(p.n);
      const r = [0, 0];
      for (let i = 0; i < p.n; i++) {
        pathRight(p, i, r);
        p.rx[i] = r[0];
        p.rz[i] = r[1];
      }
      // distance along the path to the nearest underground point -> visibility 0..1
      const d = p.vis;
      let run = 1e9;
      for (let i = 0; i < p.n; i++) {
        run = (p.flags[i] & 3) === KIND_UNDERGROUND ? 0 : run + (i ? p.cum[i] - p.cum[i - 1] : 0);
        d[i] = run;
      }
      run = 1e9;
      for (let i = p.n - 1; i >= 0; i--) {
        run = (p.flags[i] & 3) === KIND_UNDERGROUND ? 0 : run + (i < p.n - 1 ? p.cum[i + 1] - p.cum[i] : 0);
        d[i] = Math.min(1, Math.max(0, (Math.min(d[i], run) - PORTAL_HIDE) / PORTAL_FADE));
      }
      for (const s of p.stops) {
        const stn = rail.stations[s.station];
        if (stn && stn.path == null) {
          stn.path = p;
          stn.pointIndex = s.index;
          let hs = 0;
          const zone = Math.ceil(stn.platform / 20) + 1;
          for (let i = Math.max(0, s.index - zone); i <= Math.min(p.n - 1, s.index + zone); i++) hs = Math.max(hs, Math.abs(p.half[i]));
          stn.halfSep = hs;
        }
      }
    }
    chunks = [];
    for (const p of rail.paths) {
      for (let i0 = 0; i0 < p.n - 1; i0 += CHUNK) {
        const i1 = Math.min(i0 + CHUNK, p.n - 1);
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        let visible = false;
        for (let i = i0; i <= i1; i++) {
          minX = Math.min(minX, p.x[i]); maxX = Math.max(maxX, p.x[i]);
          minZ = Math.min(minZ, p.z[i]); maxZ = Math.max(maxZ, p.z[i]);
          if ((p.flags[i] & 3) !== KIND_UNDERGROUND && !(p.flags[i] & PF_SHARED)) visible = true;
        }
        if (visible) {
          chunks.push({ path: p, i0, i1, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, r: Math.hypot(maxX - minX, maxZ - minZ) / 2 });
        }
      }
    }
  }

  /** Render heights: absolute elevations fitted to the client terrain (or height above flat ground). */
  function computeHeights() {
    const terrain = game.world.terrain;
    terrainMode = !!terrain && terrain.ready !== false;
    for (const p of rail.paths) {
      const yr = p.yr;
      for (let i = 0; i < p.n; i++) {
        const k = p.flags[i] & 3;
        if (!terrainMode) {
          const hag = p.y[i] - p.g[i];
          yr[i] = k === KIND_ELEVATED ? Math.max(hag, 3) : k === KIND_GRADE ? Math.max(hag, 0.4) : hag;
        } else if (k === KIND_UNDERGROUND) {
          yr[i] = p.y[i];
        } else {
          const t = heightAt(p.x[i], p.z[i]);
          yr[i] = Math.max(p.y[i], t + (k === KIND_ELEVATED ? MIN_ELEVATED_CLEARANCE : 0.4));
        }
      }
      // the clamps above can leave kinks: two light smoothing passes
      for (let pass = 0; pass < 2; pass++) {
        let prev = yr[0];
        for (let i = 1; i < p.n - 1; i++) {
          const cur = yr[i];
          yr[i] = (prev + 2 * cur + yr[i + 1]) / 4;
          prev = cur;
        }
      }
    }
  }

  // ---- timetable ------------------------------------------------------------------------------
  function speedLimits(p, vmax) {
    const lim = new Float32Array(p.n).fill(vmax);
    for (let i = 2; i < p.n - 2; i++) {
      const h1 = Math.atan2(p.x[i] - p.x[i - 2], p.z[i] - p.z[i - 2]);
      const h2 = Math.atan2(p.x[i + 2] - p.x[i], p.z[i + 2] - p.z[i]);
      let d = h2 - h1;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      const k = Math.abs(d) / Math.max(1, (p.cum[i + 2] - p.cum[i - 2]) / 2);
      if (k > 1e-5) lim[i] = Math.min(vmax, Math.max(MIN_CURVE_V, Math.sqrt(LAT_ACC / k)));
    }
    return lim;
  }

  function pointIndexAt(p, s) {
    let lo = 0;
    let hi = p.n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Time/distance table of one direction between the first and last stop. */
  function buildTable(p, lim, reverse) {
    const stopS = p.stops.map((s) => p.cum[s.index]).sort((a, b) => a - b);
    const s0 = stopS[0];
    const s1 = stopS[stopS.length - 1];
    const n = Math.max(2, Math.ceil((s1 - s0) / TABLE_DS) + 1);
    const ds = (s1 - s0) / (n - 1);
    const v = new Float32Array(n);
    const isStop = new Uint8Array(n);
    for (let i = 0; i < n; i++) v[i] = lim[pointIndexAt(p, reverse ? s1 - i * ds : s0 + i * ds)];
    for (const s of stopS) isStop[Math.round((reverse ? s1 - s : s - s0) / ds)] = 1;
    for (let i = 0; i < n; i++) if (isStop[i]) v[i] = 0;
    for (let i = 0; i < n - 1; i++) v[i + 1] = Math.min(v[i + 1], Math.sqrt(v[i] * v[i] + 2 * ACCEL * ds));
    for (let i = n - 1; i > 0; i--) v[i - 1] = Math.min(v[i - 1], Math.sqrt(v[i] * v[i] + 2 * DECEL * ds));
    const tDep = new Float64Array(n);
    tDep[0] = DWELL;
    for (let i = 0; i < n - 1; i++) tDep[i + 1] = tDep[i] + (2 * ds) / (v[i] + v[i + 1]) + (isStop[i + 1] ? DWELL : 0);
    return { n, ds, s0, s1, reverse, v, tDep, total: tDep[n - 1] };
  }

  /** Path arclength (and speed in _tblSpeed) of a train `tau` seconds after it appeared at its origin. */
  let _tblSpeed = 0;
  function tableAt(tb, tau) {
    const { n, ds, v, tDep } = tb;
    let rel;
    _tblSpeed = 0;
    if (tau <= tDep[0]) rel = 0;
    else if (tau >= tDep[n - 1]) rel = (n - 1) * ds;
    else {
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (tDep[mid] <= tau) lo = mid;
        else hi = mid;
      }
      const u = tau - tDep[lo];
      const dtc = (2 * ds) / (v[lo] + v[lo + 1]);
      if (u >= dtc) rel = (lo + 1) * ds;
      else {
        const acc = (v[lo + 1] - v[lo]) / dtc;
        rel = lo * ds + v[lo] * u + 0.5 * acc * u * u;
        _tblSpeed = v[lo] + acc * u;
      }
    }
    return tb.reverse ? tb.s1 - rel : tb.s0 + rel;
  }

  /** Seconds after its departure at which a train of table `tb` passes path arclength s. */
  function tableTime(tb, s) {
    const rel = Math.min(Math.max(tb.reverse ? tb.s1 - s : s - tb.s0, 0), (tb.n - 1) * tb.ds);
    return tb.tDep[Math.round(rel / tb.ds)];
  }

  function nearestPoint(p, x, z) {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < p.n; i++) {
      const d = (p.x[i] - x) * (p.x[i] - x) + (p.z[i] - z) * (p.z[i] - z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return { index: best, dist: Math.sqrt(bd) };
  }

  /**
   * Where a service runs on a guideway owned by an earlier one (trunks, the Lougheed section), its
   * trains must not coincide with the owner's. Returns constraints {dir, off, pass}: our train of
   * direction `dir` passes the shared entry `off` seconds after leaving; the other service's train
   * on the same track passes it at absolute phase `pass` (mod headway).
   */
  function sharedConstraints(p, fwd, back, headway) {
    const cons = [];
    let i = 0;
    while (i < p.n) {
      if (!(p.flags[i] & PF_SHARED)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < p.n && p.flags[j + 1] & PF_SHARED) j++;
      if (j - i >= 5) {
        const mid = (i + j) >> 1;
        for (const other of services) {
          if (other.headway !== headway || nearestPoint(other.path, p.x[mid], p.z[mid]).dist > 4) continue;
          const a = nearestPoint(other.path, p.x[i], p.z[i]).index;
          const b = nearestPoint(other.path, p.x[j], p.z[j]).index;
          const same = b > a; // both paths run the shared part in the same point order
          const oc = other.path.cum;
          // our forward train enters at i, our return train at j
          cons.push({ dir: 1, off: tableTime(fwd, p.cum[i]), pass: (same ? other.phaseF + tableTime(other.fwd, oc[a]) : other.phaseB + tableTime(other.back, oc[a])) });
          cons.push({ dir: -1, off: tableTime(back, p.cum[j]), pass: (same ? other.phaseB + tableTime(other.back, oc[b]) : other.phaseF + tableTime(other.fwd, oc[b])) });
          break;
        }
      }
      i = j + 1;
    }
    return cons;
  }

  function buildServices() {
    services = [];
    for (const p of rail.paths) {
      if (p.kind !== 0 || p.stops.length < 2) continue;
      const line = rail.lines[p.line] || rail.lines[0];
      const lim = speedLimits(p, line.vmax);
      const fwd = buildTable(p, lim, false);
      const back = buildTable(p, lim, true);
      const headway = line.headway;
      // Phases: the return trip leaves the far terminus `layover` seconds after the outbound train
      // arrived (a clean turn-back, also on the single-track ends of the Canada Line). Both phases
      // are searched so that trains keep the largest possible distance from the trains of the
      // services they share track with.
      const cons = sharedConstraints(p, fwd, back, headway);
      let best = { score: -1, phaseF: (services.length * 41) % headway, phaseB: 0 };
      best.phaseB = best.phaseF + fwd.total + LAYOVER;
      if (cons.length) {
        for (let pf = 0; pf < headway; pf += PHASE_STEP) {
          for (let lay = LAYOVER; lay <= headway - MIN_TURNBACK_GAP; lay += PHASE_STEP) {
            const pb = pf + fwd.total + lay;
            let score = Infinity;
            for (const c of cons) {
              let d = ((c.dir > 0 ? pf : pb) + c.off - c.pass) % headway;
              if (d < 0) d += headway;
              score = Math.min(score, d, headway - d);
            }
            if (score > best.score + 1e-6) best = { score, phaseF: pf, phaseB: pb };
          }
        }
      }
      services.push({ path: p, line, headway, fwd, back, phaseF: best.phaseF, phaseB: best.phaseB, separation: cons.length ? Math.round(best.score) : null });
    }
  }

  // ---- path sampling --------------------------------------------------------------------------
  /** Point on the track of travel direction `side` (+1 forward track, -1 opposite track) at arclength s. */
  function sample(p, s, side, out) {
    if (s < 0) s = 0;
    else if (s > p.length) s = p.length;
    const i = pointIndexAt(p, s);
    const seg = p.cum[i + 1] - p.cum[i];
    const t = seg > 0 ? (s - p.cum[i]) / seg : 0;
    const h = (p.half[i] + (p.half[i + 1] - p.half[i]) * t) * side;
    let rx = p.rx[i] + (p.rx[i + 1] - p.rx[i]) * t;
    let rz = p.rz[i] + (p.rz[i + 1] - p.rz[i]) * t;
    const l = Math.hypot(rx, rz) || 1;
    rx /= l;
    rz /= l;
    out.x = p.x[i] + (p.x[i + 1] - p.x[i]) * t + rx * h;
    out.z = p.z[i] + (p.z[i + 1] - p.z[i]) * t + rz * h;
    out.y = p.yr[i] + (p.yr[i + 1] - p.yr[i]) * t;
    out.vis = p.vis[i] + (p.vis[i + 1] - p.vis[i]) * t;
    return out;
  }

  // ---- merged guideway mesh ---------------------------------------------------------------------
  function pierOk(x, z, ground) {
    const roads = game.world.roads;
    if (!roadsOk || !roads || !roads.surfaceAt) return true;
    try {
      // a pier in the middle of a carriageway would be an unfair wall: leave that span open
      return !(roads.surfaceAt(x, z, ground + 1.2, _road) && Math.abs(_road.y - ground) < 2.5);
    } catch (err) {
      roadsOk = false;
      console.warn('[transit] roads.surfaceAt failed; piers are no longer kept off roads', err);
      return true;
    }
  }

  function* buildJob(cx, cz) {
    const ox = Math.round(cx / 256) * 256;
    const oz = Math.round(cz / 256) * 256;
    builder.reset(ox, 0, oz);
    signBuilder.reset(ox, 0, oz);
    piersNext = [];
    for (const ch of chunks) {
      const d = Math.hypot(ch.cx - cx, ch.cz - cz) - ch.r;
      if (d > FAR_R) continue;
      const near = d < NEAR_R;
      buildGuideway(builder, ch.path, ch.i0, ch.i1, {
        y: ch.path.yr, heightAt, far: !near, rails: d < RAIL_R, lim: ch.path.line !== 2,
        pierOk: near ? pierOk : null, piers: near ? piersNext : null,
      });
      yield;
    }
    const names = [];
    const near = [];
    for (const s of rail.stations) {
      if (s.kind === KIND_UNDERGROUND || !s.path) continue;
      const d = Math.hypot(s.x - cx, s.z - cz);
      if (d < FAR_R) near.push([d, s]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, s] of near) {
      const full = d < NEAR_R;
      let signRow = -1;
      if (full && names.length < SIGN_ROWS) {
        signRow = names.length;
        names.push(s.name);
      }
      buildStation(builder, signBuilder, s, s.path, { y: s.path.yr, heightAt, far: !full, halfSep: s.halfSep, signRow, signRows: SIGN_ROWS, groundOk: pierOk });
      yield;
    }
    return { cx, cz, ox, oz, names };
  }

  function setGeometry(mesh, data, withUv, cx, cz) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3, true));
    if (withUv) geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    else geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3, true));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx - data.origin[0], 0, cz - data.origin[2]), FAR_R + 800);
    mesh.geometry.dispose();
    mesh.geometry = geo;
    mesh.position.set(data.origin[0], 0, data.origin[2]);
    mesh.updateMatrix();
    mesh.visible = data.triangles > 0;
  }

  function drawSigns(names) {
    const g = signCanvas.getContext('2d');
    g.fillStyle = '#0c4da2';
    g.fillRect(0, 0, SIGN_W, SIGN_ROWS * SIGN_ROW_H);
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    for (let r = 0; r < names.length; r++) {
      const y = r * SIGN_ROW_H;
      g.fillStyle = '#0c4da2';
      g.fillRect(0, y, SIGN_W, SIGN_ROW_H);
      g.fillStyle = '#f7c600';
      g.fillRect(0, y + SIGN_ROW_H - 4, SIGN_W, 3);
      g.fillStyle = '#ffffff';
      let px = 23;
      const text = names[r].toUpperCase();
      do {
        g.font = `600 ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
        px--;
      } while (g.measureText(text).width > SIGN_W - 14 && px > 9);
      g.fillText(text, SIGN_W / 2, y + SIGN_ROW_H / 2 - 2);
    }
    signTex.needsUpdate = true;
  }

  function commit(res) {
    const data = builder.finish();
    if (builder.overflow) console.warn('[transit] guideway vertex budget exceeded; some geometry was dropped');
    setGeometry(guideMesh, data, false, res.cx, res.cz);
    const signs = signBuilder.finish();
    setGeometry(signMesh, signs, true, res.cx, res.cz);
    drawSigns(res.names);
    piers = piersNext;
    built.x = res.cx;
    built.z = res.cz;
    st.guidewayTris = data.triangles;
    st.signTris = signs.triangles;
    st.piers = piers.length / 7;
    st.rebuilds++;
  }

  function pumpBuild(budgetMs) {
    const f = game.focus;
    const now = performance.now();
    if (!job) {
      const moved = Math.hypot(f.x - built.x, f.z - built.z) > REBUILD_DIST;
      if (!moved && !(dirty && now >= dirtyAt)) return;
      dirty = false;
      job = buildJob(f.x, f.z);
      job.started = now;
    }
    for (;;) {
      const r = job.next();
      if (r.done) {
        st.lastBuildMs = Math.round(performance.now() - job.started);
        job = null;
        commit(r.value);
        return;
      }
      if (performance.now() - now > budgetMs) return;
    }
  }

  // ---- trains -----------------------------------------------------------------------------------
  function trainMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: { ...sharedUniforms },
      vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec4 aColor;   // linear rgb, a = part class (0 body, 1/3 window, 2/3 front lamps, 1 rear lamps)
attribute vec4 aState;   // x fade 0..1 | y front end: 1 headlights, -1 tail lights, 0 off | z rear end likewise
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vGlow;
varying vec3 vWorldPos;
varying float vFade;
void main() {
  vec4 lp = instanceMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * normal));
  vWorldPos = (modelMatrix * lp).xyz;
  vLight = vsLight(n);
  float part = aColor.a * 3.0;
  vCol = aColor.rgb;
  vGlow = vec3(0.0);
  if (part > 0.5 && part < 1.5) {
    vCol = mix(aColor.rgb, uSkyHorizon * 0.3, 0.45);                 // tinted glass picks up the sky
    vGlow = vec3(1.0, 0.8, 0.5) * (0.7 * uNight);                    // interior light at night
  } else if (part > 1.5) {
    float e = part < 2.5 ? aState.y : aState.z;
    float on = step(0.5, abs(e));
    vec3 lamp = e > 0.0 ? vec3(1.0, 0.96, 0.82) : vec3(1.0, 0.05, 0.03);
    vCol = mix(aColor.rgb, vec3(0.0), on);
    vGlow = lamp * on * (0.85 + 0.6 * uNight);
  }
  vFade = aState.x;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`,
      fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vGlow;
varying vec3 vWorldPos;
varying float vFade;
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
void main() {
  // ordered-dither fade (tunnel portals, terminals, draw distance): no blending, no sorting
  float th = bayer2(0.5 * gl_FragCoord.xy) * 0.25 + bayer2(gl_FragCoord.xy);
  if (vFade < 0.995 && vFade <= th) discard;
  vec3 c = vCol * vLight + vGlow;
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
    });
  }

  function makeTrainMesh() {
    const car = buildCar(BASE_CAR_LEN);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(car.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(car.normals, 3, true));
    geo.setAttribute('aColor', new THREE.BufferAttribute(car.colors, 4, true));
    geo.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(MAX_CARS * 4), 4));
    geo.setIndex(new THREE.BufferAttribute(car.indices, 1));
    const mesh = new THREE.InstancedMesh(geo, trainMaterial(), MAX_CARS);
    mesh.count = 0;
    mesh.frustumCulled = false; // instances move every frame; there are few of them
    mesh.matrixAutoUpdate = false;
    mesh.name = 'transit-trains';
    st.carTris = car.triangles;
    return mesh;
  }

  /** Writes one car (centre at arclength sc of path p, travelling dirSign) into instance slot n. */
  function placeCar(n, p, sc, dirSign, len, fade, frontState, rearState) {
    const bog = len * BOGIE;
    sample(p, sc + dirSign * bog, dirSign, _a); // leading bogie
    sample(p, sc - dirSign * bog, dirSign, _b); // trailing bogie
    const vis = Math.min(_a.vis, _b.vis) * fade;
    if (vis <= 0.02) return false;
    let fx = _a.x - _b.x, fy = _a.y - _b.y, fz = _a.z - _b.z;
    const l = Math.hypot(fx, fy, fz) || 1;
    fx /= l; fy /= l; fz /= l;
    const h = Math.hypot(fx, fz) || 1;
    const rx = -fz / h, rz = fx / h; // right (horizontal)
    // up = (-F) x R
    const ux = -fy * rz, uy = fx * rz - fz * rx, uz = fy * rx;
    const kz = len / BASE_CAR_LEN;
    const o = trainMesh.position;
    const m = _m;
    m[0] = rx; m[1] = 0; m[2] = rz; m[3] = 0;
    m[4] = ux; m[5] = uy; m[6] = uz; m[7] = 0;
    m[8] = -fx * kz; m[9] = -fy * kz; m[10] = -fz * kz; m[11] = 0;
    m[12] = (_a.x + _b.x) / 2 - o.x; m[13] = (_a.y + _b.y) / 2 - o.y; m[14] = (_a.z + _b.z) / 2 - o.z; m[15] = 1;
    trainMesh.instanceMatrix.array.set(m, n * 16);
    const sa = trainMesh.geometry.attributes.aState.array;
    sa[n * 4] = vis;
    sa[n * 4 + 1] = frontState;
    sa[n * 4 + 2] = rearState;
    sa[n * 4 + 3] = 0;
    return true;
  }

  function updateTrains() {
    const T = clock();
    const f = game.focus;
    let n = 0;
    let trains = 0;
    activeCount = 0;
    trainMesh.position.set(Math.round(f.x / 256) * 256, 0, Math.round(f.z / 256) * 256);
    trainMesh.updateMatrix();
    for (let si = 0; si < services.length; si++) {
      const sv = services[si];
      const p = sv.path;
      const cars = sv.line.cars;
      const len = sv.line.carLength;
      const pitch = len + CAR_GAP;
      for (let dir = 1; dir >= -1; dir -= 2) {
        const tb = dir > 0 ? sv.fwd : sv.back;
        const phase = dir > 0 ? sv.phaseF : sv.phaseB;
        const kMax = Math.floor((T - phase) / sv.headway);
        const kMin = Math.ceil((T - phase - tb.total) / sv.headway);
        for (let k = kMin; k <= kMax; k++) {
          const tau = T - phase - k * sv.headway;
          const s = tableAt(tb, tau);
          const speed = _tblSpeed;
          sample(p, s, dir, _a);
          let rec = active[activeCount];
          if (!rec) rec = active[activeCount] = { line: 0, path: 0, dir: 0, x: 0, y: 0, z: 0, s: 0, speed: 0, visible: false };
          activeCount++;
          rec.line = p.line; rec.path = p.index; rec.dir = dir; rec.x = _a.x; rec.y = _a.y; rec.z = _a.z; rec.s = s; rec.speed = speed;
          rec.visible = false;
          const d = Math.hypot(_a.x - f.x, _a.z - f.z);
          if (d > TRAIN_R || n + cars > MAX_CARS) continue;
          // fade in at the origin platform / out at the destination, and at the edge of the range
          const fade = Math.min(1, tau / 2, (tb.total - tau) / 2, (TRAIN_R - d) / TRAIN_FADE);
          if (fade <= 0) continue;
          let any = false;
          for (let c = 0; c < cars; c++) {
            const sc = s + dir * ((cars - 1) / 2 - c) * pitch;
            if (placeCar(n, p, sc, dir, len, fade, c === 0 ? 1 : 0, c === cars - 1 ? -1 : 0)) {
              n++;
              any = true;
            }
          }
          if (any) {
            trains++;
            rec.visible = true;
          }
        }
      }
    }
    trainMesh.count = n;
    trainMesh.instanceMatrix.needsUpdate = true;
    trainMesh.geometry.attributes.aState.needsUpdate = true;
    st.trains = trains;
    st.cars = n;
  }

  // ---- colliders ----------------------------------------------------------------------------------
  function queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) {
    const P = piers;
    for (let o = 0; o < P.length; o += 7) {
      const x = P[o], z = P[o + 1];
      if (x < minX - 1.5 || x > maxX + 1.5 || z < minZ - 1.5 || z > maxZ + 1.5) continue;
      const fx = P[o + 2] * P[o + 4], fz = P[o + 3] * P[o + 4];
      const rx = -fz, rz = fx;
      // corners: -f-r, +f-r, +f+r, -f+r
      const cx0 = x - fx - rx, cz0 = z - fz - rz, cx1 = x + fx - rx, cz1 = z + fz - rz;
      const cx2 = x + fx + rx, cz2 = z + fz + rz, cx3 = x - fx + rx, cz3 = z - fz + rz;
      for (let e = 0; e < 4; e++) {
        let s = out[count];
        if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
        s.x1 = e === 0 ? cx0 : e === 1 ? cx1 : e === 2 ? cx2 : cx3;
        s.z1 = e === 0 ? cz0 : e === 1 ? cz1 : e === 2 ? cz2 : cz3;
        s.x2 = e === 0 ? cx1 : e === 1 ? cx2 : e === 2 ? cx3 : cx0;
        s.z2 = e === 0 ? cz1 : e === 1 ? cz2 : e === 2 ? cz3 : cz0;
        s.y0 = P[o + 5];
        s.y1 = P[o + 6];
        count++;
      }
    }
    return count;
  }

  const onBlockLoaded = (e) => {
    // roads arriving near the mesh centre: rebuild (debounced) so piers move off the carriageways
    if (e && e.layer === 'roads' && rail) {
      dirty = true;
      dirtyAt = performance.now() + 1500;
    }
  };

  const sys = {
    rail: null,
    queryObstacles,

    async init() {
      let buf;
      try {
        buf = await fetchBin(dataUrl('rail.bin'));
        rail = decodeRail(buf);
      } catch (err) {
        console.info('[transit] no rail data (data/rail.bin): system idle.', err && err.message);
        rail = null;
        return;
      }
      sys.rail = rail;
      prepare();
      computeHeights();
      buildServices();

      const guideMat = worldMaterial({ vertexColors: true });
      guideMesh = new THREE.Mesh(new THREE.BufferGeometry(), guideMat);
      guideMesh.name = 'transit-guideway';
      signCanvas = document.createElement('canvas');
      signCanvas.width = SIGN_W;
      signCanvas.height = SIGN_ROWS * SIGN_ROW_H;
      signTex = new THREE.CanvasTexture(signCanvas);
      signTex.colorSpace = THREE.SRGBColorSpace;
      signTex.anisotropy = 4;
      signMesh = new THREE.Mesh(new THREE.BufferGeometry(), worldMaterial({ map: signTex, emissive: 0x06224a }));
      signMesh.name = 'transit-signs';
      for (const m of [guideMesh, signMesh]) {
        m.matrixAutoUpdate = false;
        m.visible = false;
        game.scene.add(m);
      }
      trainMesh = makeTrainMesh();
      game.scene.add(trainMesh);

      pumpBuild(Infinity); // first build in one go so the first frame already shows the guideway
      updateTrains();
      game.world.colliderProviders.push(sys);
      game.events.on('blockLoaded', onBlockLoaded);
      // the bundled condensed face may still be loading: redraw the boards once it is there
      document.fonts?.load?.('600 22px "Barlow Condensed"').then(() => { dirty = true; }).catch(() => {});
      console.info(`[transit] ${rail.paths.length} paths, ${rail.stations.length} stations, ${services.length} services; ` +
        `terrain ${terrainMode ? 'fitted' : 'absent (flat mode)'}; shared-track separations (s): ` +
        services.map((v) => (v.separation == null ? '-' : v.separation)).join(' '));
    },

    update() {
      if (!rail) return;
      const terrain = game.world.terrain;
      if (!terrainMode && terrain && terrain.ready !== false && !job) {
        computeHeights(); // terrain arrived after us: refit and rebuild
        dirty = true;
        dirtyAt = 0;
      }
      pumpBuild(BUILD_MS);
      updateTrains();
    },

    /** Active trains (pooled records: copy what you keep). */
    trains() {
      return active.slice(0, activeCount);
    },

    stationsNear(x, z, r) {
      return rail ? rail.stations.filter((s) => Math.hypot(s.x - x, s.z - z) <= r) : [];
    },

    stats() {
      return {
        ready: !!rail, terrain: terrainMode, trains: st.trains, cars: st.cars, active: activeCount,
        tris: st.guidewayTris + st.signTris + st.cars * st.carTris, guidewayTris: st.guidewayTris,
        piers: st.piers, rebuilds: st.rebuilds, lastBuildMs: st.lastBuildMs, building: !!job,
        separations: services.map((v) => v.separation),
      };
    },

    dispose() {
      game.events.off?.('blockLoaded', onBlockLoaded);
      const i = game.world.colliderProviders.indexOf(sys);
      if (i >= 0) game.world.colliderProviders.splice(i, 1);
      for (const m of [guideMesh, signMesh, trainMesh]) {
        if (!m) continue;
        game.scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
      if (signTex) signTex.dispose();
      rail = null;
      sys.rail = null;
    },
  };
  return sys;
}
