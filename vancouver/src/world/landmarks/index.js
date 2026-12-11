// Landmark system ('landmarks'): hand-modelled landmarks, their colliders, and the discovery game.
//
// * loads data/landmarks.json (pipeline/landmarks.py) and the model modules listed in registry.js
// * instantiates models in range (landmark.viewRange x drawDistance; a cheap `lod.far` version
//   beyond lod.distance), ground-snapped to game.world.heightAt, at most one build per frame
// * builds the models that are not in range yet ahead of time, nearest first, one per idle callback, while
//   the game is not being played (menus, garage, map, pause, screen fades): see "idle prebuild" below
// * exposes their colliders through game.world.colliderProviders (queryObstacles)
// * discovery: first time the player is within landmark.discoverRadius -> profile.discover(id),
//   profile.addMoney(reward) and event 'discovery' {landmarkId, name, count, total, reward, blurb, city, category}
// * a small spinning beacon marks nearby undiscovered landmarks
// Landmarks without a model module get no geometry (the generic buildings remain) but are discoverable.
// Exception: a landmark with "replace": true has had its generic building removed by the buildings
// pipeline; until its hand model exists the system extrudes the removed footprint (landmark.standIn,
// written by pipeline/landmarks.py) so the city never has a hole there.
//
// Public surface (game.systems.landmarks):
//   list : Landmark[] (data/landmarks.json entries)      get(id) -> Landmark | undefined
//   total, discoveredCount, isDiscovered(id), hasModel(id)
//   nearest(x, z, maxDist?) -> {landmark, dist} | null     rebuild(id?)  (dev: rebuild loaded models)
//   stats()
// Shared with tools/landmark_viewer.js: makeContext(), buildModel(), resolveYaw(), worldColliders().
import * as THREE from 'three';
import { dataUrl, fetchJSONOptional } from '../../core/loader.js';
import { LC } from '../../core/config.js';
import * as kit from './kit.js';
import { MODELS } from './registry.js';

const EVAL_INTERVAL = 0.25; // s between range / discovery evaluations
const RECHECK_INTERVAL = 2.0; // s between ground-height / data-signature re-checks of loaded models
const UNLOAD_HYSTERESIS = 1.12; // unload at viewRange x this
const LOD_HYSTERESIS = 1.1; // near -> far at lod.distance x this
const DEFAULT_LOD_DISTANCE = 1500; // m, when a module has lod.far but no lod.distance
const BEACON_RANGE = 1400; // m: undiscovered landmarks closer than this get a beacon
const MAX_BEACONS = 4;
const BEACON_COLOR = 0xffc400;
const SMALL_LANDMARK = 30; // m: footprint and height below this -> beacon floats above the model
const REWARD = { 1: 2500, 2: 1200, 3: 500 };
const DISCOVER_MODES = new Set(['roam', 'race']);
const STAND_IN = true; // extrude landmark.standIn for replaced buildings that have no model yet
// A model build is one synchronous call of 30-90 ms: built models are kept (hidden) when they go out of range,
// and the ones around the spawn point are built behind the loading screen instead of during the first drive.
const PREWARM_RADIUS = 9000; // m around the spawn point
const PREWARM_BUDGET_MS = 1800; // total main-thread time spent on that at boot
const IDLE_RADIUS = 40000; // m from the focus: models closer than this are prebuilt in idle time
const IDLE_TIMEOUT_MS = 1500; // an idle callback is forced after this long without an idle period
const IDLE_FADE = 0.6; // screen fade above which a hitch cannot be seen
const STAND_IN_WALL = 0xb9b5ab;
const STAND_IN_ROOF = 0x8d8e8b;

/** Plain massing for a replaced building without a hand model: same contract as a model module. */
export function standInModule(lm) {
  const parts = (lm.standIn || []).filter((p) => p && p.poly && p.poly.length >= 3 && p.h > 0);
  if (!parts.length) return null;
  const baseH = parts[0].h;
  return {
    id: lm.id,
    standIn: true,
    build() {
      const b = new kit.Builder();
      parts.forEach((p, i) => {
        const y0 = i === 0 ? -4 : Math.min(baseH, p.h) - 0.5; // taller parts start in the base roof
        b.prism(p.poly, y0, p.h, STAND_IN_WALL, { top: STAND_IN_ROOF });
        const w0 = i === 0 ? 1.2 : baseH + 1.2;
        const w1 = p.h - 1.2;
        if (w1 - w0 > 3) {
          b.windowRing(p.poly, w0, w1, STAND_IN_WALL, {
            style: 'punched', bay: 3.6, rows: Math.max(1, Math.round((w1 - w0) / 3.8)), lit: 0.3, minLen: 7, seed: i * 31,
          });
        }
      });
      b.bakeAO({ height: 8 });
      return b.toObject(lm.id + ':standin');
    },
    colliders: kit.polyCollider(parts[0].poly, -4, baseH),
  };
}

/** Compass bearing the framework rotates the model by: module.yaw = 'data' | radians | undefined (none). */
export function resolveYaw(mod, lm) {
  if (!mod) return 0;
  if (mod.yaw === 'data') return lm.yaw || 0;
  return typeof mod.yaw === 'number' ? mod.yaw : 0;
}

/** Build context handed to model modules (see docs/contracts/landmarks.md). */
export function makeContext(lm, game, opts = {}) {
  const world = game?.world ?? null;
  const rot = opts.rot ?? 0;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const groundY = opts.groundY ?? 0;
  const toWorld = (lx, lz) => [lm.x + lx * c - lz * s, lm.z + lx * s + lz * c];
  return {
    kit,
    Builder: kit.Builder,
    landmark: lm,
    game: game ?? null,
    world,
    roads: world?.roads ?? null,
    groundY,
    far: !!opts.far,
    /** terrain height relative to the model origin at local (x, z) */
    heightAt(lx, lz) {
      if (!world) return 0;
      const w = toWorld(lx, lz);
      return world.heightAt(w[0], w[1]) - groundY;
    },
    toWorld,
    toLocal(wx, wz) {
      const dx = wx - lm.x;
      const dz = wz - lm.z;
      return [dx * c + dz * s, -dx * s + dz * c];
    },
    /** local [x, z] of a named part of the landmark (landmark.parts) or null */
    part(name) {
      const p = (lm.parts || []).find((q) => q.name === name);
      if (!p) return null;
      const dx = p.x - lm.x;
      const dz = p.z - lm.z;
      return [dx * c + dz * s, -dx * s + dz * c];
    },
  };
}

/** Run a module's build (or lod.far) and return a static Object3D, or null. */
export function buildModel(mod, ctx, far = false) {
  const fn = far ? mod.lod && mod.lod.far : mod.build;
  if (!fn) return null;
  let obj = fn.call(far ? mod.lod : mod, ctx);
  if (!obj) return null;
  if (obj instanceof kit.Builder) obj = obj.toObject(ctx.landmark.id);
  const extra = typeof mod.lights === 'function' ? mod.lights(ctx) : mod.lights;
  if (!far && extra && extra.length) {
    const pts = kit.makeSprites(extra);
    if (pts) obj.add(pts);
  }
  obj.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return obj;
}

/** Module colliders (local wall segments) -> world-space segments {x1,z1,x2,z2,y0,y1}. */
export function worldColliders(mod, ctx) {
  const list = typeof mod.colliders === 'function' ? mod.colliders(ctx) : mod.colliders;
  if (!list || !list.length) return [];
  return list.map((sg) => {
    const a = ctx.toWorld(sg.x1, sg.z1);
    const b = ctx.toWorld(sg.x2, sg.z2);
    return { x1: a[0], z1: a[1], x2: b[0], z2: b[1], y0: sg.y0 + ctx.groundY, y1: sg.y1 + ctx.groundY };
  });
}

function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose(); // materials are shared singletons of the kit
  });
}

function makeBeacon() {
  const b = new kit.Builder();
  b.ao = false;
  const em = kit.shade(BEACON_COLOR, 0.7);
  b.cylinder(0, 0, 0, 0.75, 0, 1.15, BEACON_COLOR, { n: 4, smooth: false, emissive: em });
  b.save().rotateX(Math.PI);
  b.cylinder(0, 0, 0, 0.75, 0, 1.15, kit.shade(BEACON_COLOR, 0.8), { n: 4, smooth: false, emissive: em });
  b.restore();
  b.light(0, 0, 0, kit.shade(BEACON_COLOR, 0.45), 5.5, { kind: 'always' });
  const g = b.toObject('landmarkBeacon');
  g.visible = false;
  return g; // the group itself is animated (matrixAutoUpdate stays true on the group)
}

export function create(game) {
  const world = game.world;
  /** @type {Array<object>} */
  let recs = [];
  const byId = new Map();
  const localDiscovered = new Set();
  const beacons = [];
  const offs = [];
  let tEval = 1e9;
  let tRecheck = 0;
  let building = false;
  let clock = 0;

  const profile = () => game.profile ?? game.systems.profile ?? null;
  // the profile (save game) is the source of truth when there is one; otherwise an in-memory set
  const isDiscovered = (id) => {
    const p = profile();
    return p?.discovered?.has ? p.discovered.has(id) : localDiscovered.has(id);
  };
  const discoveredCount = () => {
    let n = 0;
    for (const r of recs) if (isDiscovered(r.lm.id)) n++;
    return n;
  };

  function groundAt(lm) {
    let y = world.heightAt(lm.x, lm.z);
    // the sea bed is carved below the water plane: things over water stand on sea level
    if (y < 0 && world.landclassAt(lm.x, lm.z) === LC.SEA) y = 0;
    return Number.isFinite(y) ? y : 0;
  }

  function loadModule(rec) {
    if (rec.mod !== undefined) return;
    const loader = MODELS[rec.lm.id];
    const standIn = () => (STAND_IN && rec.lm.replace ? standInModule(rec.lm) : null);
    if (!loader) {
      rec.mod = standIn();
      return;
    }
    rec.mod = false; // loading
    rec.loading = loader()
      .then((m) => {
        rec.mod = m.default ?? m;
        if (!rec.mod.build) throw new Error('module has no build()');
      })
      .catch((err) => {
        rec.mod = standIn();
        console.error(`[landmarks] model "${rec.lm.id}" failed to load`, err);
      });
  }

  function context(rec, far) {
    return makeContext(rec.lm, game, { rot: rec.rot, groundY: rec.groundY, far });
  }

  function ensureHolder(rec) {
    if (rec.holder) return;
    rec.groundY = groundAt(rec.lm);
    rec.rot = resolveYaw(rec.mod, rec.lm);
    const h = new THREE.Group();
    h.name = 'landmark:' + rec.lm.id;
    h.position.set(rec.lm.x, rec.groundY, rec.lm.z);
    h.rotation.y = -rec.rot;
    h.matrixAutoUpdate = false;
    h.updateMatrix();
    game.scene.add(h);
    rec.holder = h;
    const ctx = context(rec, false);
    try {
      rec.colliders = worldColliders(rec.mod, ctx);
    } catch (err) {
      rec.colliders = [];
      console.error(`[landmarks] colliders of "${rec.lm.id}" failed`, err);
    }
    const bb = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    for (const sg of rec.colliders) {
      bb.minX = Math.min(bb.minX, sg.x1, sg.x2);
      bb.maxX = Math.max(bb.maxX, sg.x1, sg.x2);
      bb.minZ = Math.min(bb.minZ, sg.z1, sg.z2);
      bb.maxZ = Math.max(bb.maxZ, sg.z1, sg.z2);
    }
    rec.bounds = bb;
    rec.sig = rec.mod.signature ? safeSignature(rec, ctx) : '';
  }

  function safeSignature(rec, ctx) {
    try {
      return String(rec.mod.signature(ctx));
    } catch {
      return '';
    }
  }

  function buildLevel(rec, far) {
    ensureHolder(rec);
    const key = far ? 'far' : 'near';
    let obj = null;
    try {
      obj = buildModel(rec.mod, context(rec, far), far);
    } catch (err) {
      console.error(`[landmarks] build of "${rec.lm.id}" (${key}) failed`, err);
    }
    rec[key] = obj || false; // false = tried and failed: do not retry every frame
    if (obj) {
      obj.visible = false;
      rec.holder.add(obj);
      rec.holder.updateMatrixWorld(true);
      rec.tris[key] = obj.userData.triangles || 0;
    }
  }

  /** Out of range: hide the model but keep it, so coming back costs nothing. */
  function park(rec) {
    if (!rec.holder || rec.parked) return;
    rec.parked = true;
    rec.holder.visible = false;
    rec.level = null;
  }

  /** Back in range: show the kept model, unless the ground or the road data under it changed meanwhile. */
  function unpark(rec) {
    rec.parked = false;
    const stale = Math.abs(groundAt(rec.lm) - rec.groundY) > 0.05 ||
      (rec.mod.signature && safeSignature(rec, context(rec, false)) !== rec.sig);
    if (stale) unload(rec);
    else rec.holder.visible = true;
  }

  function unload(rec) {
    if (!rec.holder) return;
    game.scene.remove(rec.holder);
    disposeObject(rec.holder);
    rec.holder = null;
    rec.parked = false;
    rec.near = rec.far = null;
    rec.colliders = [];
    rec.level = null;
    rec.tris = { near: 0, far: 0 };
  }

  function wantedLevel(rec, d, dd) {
    if (!rec.mod) return null;
    const range = rec.lm.viewRange * dd * (rec.holder && !rec.parked ? UNLOAD_HYSTERESIS : 1);
    if (d > range) return null;
    const lod = rec.mod.lod;
    if (!lod || !lod.far) return 'near';
    const ld = lod.distance ?? DEFAULT_LOD_DISTANCE;
    return d > ld * (rec.level === 'near' ? LOD_HYSTERESIS : 1) ? 'far' : 'near';
  }

  function evaluate() {
    const fx = game.focus.x;
    const fz = game.focus.z;
    const dd = game.settings?.get?.('drawDistance') ?? 1;
    let next = null;
    let nextD = Infinity;
    for (const rec of recs) {
      const d = Math.hypot(fx - rec.lm.x, fz - rec.lm.z);
      rec.dist = d;
      rec.found = isDiscovered(rec.lm.id); // follows a save game that loads late, or a profile reset
      if (rec.mod === undefined && d < rec.lm.viewRange * dd * 1.2) loadModule(rec);
      const want = wantedLevel(rec, d, dd);
      if (!want) {
        if (rec.holder) park(rec);
        continue;
      }
      if (rec.parked) unpark(rec);
      if (rec[want] == null) {
        // not built yet: queue the closest one; keep showing the other level meanwhile
        if (d < nextD) {
          nextD = d;
          next = [rec, want === 'far'];
        }
      }
      const shown = rec[want] ? want : rec.near ? 'near' : rec.far ? 'far' : null;
      if (rec.near) rec.near.visible = shown === 'near';
      if (rec.far) rec.far.visible = shown === 'far';
      rec.level = shown;
    }
    pending = next;
    checkDiscovery();
    assignBeacons();
  }
  let pending = null;

  function checkDiscovery() {
    if (!DISCOVER_MODES.has(game.mode)) return;
    const p = game.player?.vehicle?.pos ?? game.focus;
    for (const rec of recs) {
      if (rec.found) continue;
      if (Math.hypot(p.x - rec.lm.x, p.z - rec.lm.z) > rec.lm.discoverRadius) continue;
      discover(rec);
    }
  }

  function discover(rec) {
    const lm = rec.lm;
    const prof = profile();
    let fresh;
    if (prof?.discover) fresh = prof.discover(lm.id) !== false;
    else {
      fresh = !localDiscovered.has(lm.id);
      localDiscovered.add(lm.id);
    }
    rec.found = true;
    if (!fresh) return;
    const reward = lm.reward ?? REWARD[lm.priority] ?? 500;
    prof?.addMoney?.(reward, 'discovery');
    game.events.emit('discovery', {
      landmarkId: lm.id, name: lm.name, count: discoveredCount(), total: recs.length, reward,
      blurb: lm.blurb, city: lm.city, category: lm.category,
    });
  }

  // ---- beacons -------------------------------------------------------------------------------
  const _ground = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  function beaconSpot(rec) {
    const lm = rec.lm;
    const g = rec.holder ? rec.groundY : groundAt(lm);
    const bm = rec.mod && rec.mod.beacon;
    if (bm) {
      const w = makeContext(lm, game, { rot: resolveYaw(rec.mod, lm) }).toWorld(bm.x || 0, bm.z || 0);
      return { x: w[0], y: g + (bm.y ?? lm.heightM + 4), z: w[1], final: true };
    }
    const small = Math.max(...(lm.footprint || [10])) <= SMALL_LANDMARK && lm.heightM <= SMALL_LANDMARK;
    if (lm.category === 'bridge') {
      const top = world.ground(lm.x, lm.z, 1e4, _ground).y; // highest surface = the deck when roads are loaded
      return { x: lm.x, y: Math.max(top, g) + 9, z: lm.z, final: !!world.roads };
    }
    if (!small) {
      const hit = world.nearestRoad(lm.x, lm.z, lm.discoverRadius * 1.2);
      if (hit) return { x: hit.x, y: hit.y + 3.2, z: hit.z, final: true };
    }
    return { x: lm.x, y: g + (lm.heightM || 4) + 3.5, z: lm.z, final: small };
  }

  function assignBeacons() {
    const near = [];
    for (const rec of recs) if (!rec.found && rec.dist < BEACON_RANGE) near.push(rec);
    near.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < MAX_BEACONS; i++) {
      const rec = near[i];
      if (rec && !beacons[i]) {
        beacons[i] = makeBeacon();
        game.scene.add(beacons[i]);
      }
      const b = beacons[i];
      if (!b) continue;
      if (!rec) {
        b.visible = false;
        b.userData.rec = null;
        continue;
      }
      if (b.userData.rec !== rec || !b.userData.spot.final) {
        b.userData.rec = rec;
        b.userData.spot = beaconSpot(rec);
      }
      b.visible = true;
    }
  }

  function animateBeacons(dt) {
    clock += dt;
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      if (!b || !b.visible) continue;
      const s = b.userData.spot;
      b.position.set(s.x, s.y + Math.sin(clock * 2.2 + i) * 0.35, s.z);
      b.rotation.y = clock * 1.9 + i;
    }
  }

  // ---- collider provider -----------------------------------------------------------------------
  const provider = {
    queryObstacles(minX, minZ, maxX, maxZ, out, count) {
      for (let i = 0; i < recs.length; i++) {
        const rec = recs[i];
        const cs = rec.colliders;
        if (!cs.length) continue;
        const b = rec.bounds;
        if (b.minX > maxX || b.maxX < minX || b.minZ > maxZ || b.maxZ < minZ) continue;
        for (let k = 0; k < cs.length; k++) {
          const sg = cs[k];
          if ((sg.x1 < minX && sg.x2 < minX) || (sg.x1 > maxX && sg.x2 > maxX)) continue;
          if ((sg.z1 < minZ && sg.z2 < minZ) || (sg.z1 > maxZ && sg.z2 > maxZ)) continue;
          // copy into the caller's scratch slot: the other providers reuse and overwrite those objects, so
          // handing out our own segment would let the next query scribble over a landmark's wall
          let s = out[count];
          if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
          s.x1 = sg.x1; s.z1 = sg.z1; s.x2 = sg.x2; s.z2 = sg.z2; s.y0 = sg.y0; s.y1 = sg.y1;
          count++;
        }
      }
      return count;
    },
  };

  function recheck() {
    for (const rec of recs) {
      if (!rec.holder || rec.parked) continue;
      const g = groundAt(rec.lm);
      let stale = Math.abs(g - rec.groundY) > 0.05;
      if (!stale && rec.mod.signature) stale = safeSignature(rec, context(rec, false)) !== rec.sig;
      if (stale) unload(rec); // rebuilt by the next evaluation with fresh ground / road data
    }
  }

  /** Build the models around the spawn point now (loading screen), nearest first, within a time budget. */
  async function prewarm() {
    const sp = game.spawn || game.focus;
    const near = [];
    for (const rec of recs) {
      rec.dist = Math.hypot(sp.x - rec.lm.x, sp.z - rec.lm.z);
      if (rec.dist < PREWARM_RADIUS) near.push(rec);
    }
    near.sort((a, b) => a.dist - b.dist);
    const t0 = performance.now();
    let spent = 0;
    let built = 0;
    for (const rec of near) {
      if (spent > PREWARM_BUDGET_MS || performance.now() - t0 > PREWARM_BUDGET_MS * 3) break;
      loadModule(rec);
      if (rec.loading) await rec.loading;
      if (!rec.mod) continue;
      const t1 = performance.now();
      buildLevel(rec, false);
      if (rec.mod.lod && rec.mod.lod.far) buildLevel(rec, true);
      park(rec); // the first evaluation shows what is in range
      spent += performance.now() - t1;
      built++;
      await new Promise((resolve) => setTimeout(resolve, 0)); // let the loading bar repaint
    }
    prewarmStats = { built, ms: Math.round(spent) };
  }
  let prewarmStats = null;

  // ---- idle prebuild ---------------------------------------------------------------------------
  // A model outside the prewarm radius used to be built in the frame it first came into range: one frame of
  // 30-150 ms in the middle of a drive. Models are now built ahead of time and parked, nearest first, one per
  // idle callback, and only while the game is not being played: a build blocks the main thread for its 30-150 ms,
  // which shows as a stutter of the traffic even when the player's car stands still (measured: a 172 ms frame
  // when the car pulled away while a build was running). A model whose shape follows data that is
  // not loaded yet at that distance (module.signature: the road-fitted bridges) may be thrown away again by
  // unpark() when it comes into range and is then built on demand, as before: wasted idle time, nothing worse.
  let idleHandle = 0;
  let idleBuilt = 0;
  const ric = globalThis.requestIdleCallback
    ? (fn) => globalThis.requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS })
    : (fn) => setTimeout(fn, 250);
  const cancelRic = globalThis.cancelIdleCallback ? (h) => globalThis.cancelIdleCallback(h) : (h) => clearTimeout(h);

  function idleAllowed() {
    if (game.paused || !DISCOVER_MODES.has(game.mode)) return true; // pause, menus, garage, map
    return (game.pipeline?.post?.uFade?.value ?? 0) > IDLE_FADE; // faded out: teleport, loading
  }

  function idleStep() {
    idleHandle = 0;
    if (!recs.length) return;
    idleHandle = ric(idleStep);
    if (building || pending || !idleAllowed()) return;
    let best = null;
    let loading = 0;
    for (const rec of recs) {
      if (rec.holder || rec.mod === null || rec.idleDone || !(rec.dist < IDLE_RADIUS)) continue;
      if (rec.mod === false) {
        loading++; // module on its way
        continue;
      }
      if (!best || rec.dist < best.dist) best = rec;
    }
    if (!best) return;
    if (best.mod === undefined) {
      if (loading < 2) loadModule(best); // fetches the module; it is built in a later idle slot
      return;
    }
    best.idleDone = true; // one attempt per model: a failed build is not retried here
    building = true;
    try {
      buildLevel(best, false);
      if (best.mod.lod && best.mod.lod.far) buildLevel(best, true);
      park(best);
      idleBuilt++;
    } finally {
      building = false;
    }
  }

  const sys = {
    name: 'landmarks',
    get list() {
      return recs.map((r) => r.lm);
    },
    get total() {
      return recs.length;
    },
    get discoveredCount() {
      return discoveredCount();
    },
    get(id) {
      return byId.get(id)?.lm;
    },
    isDiscovered,
    hasModel: (id) => !!MODELS[id],
    nearest(x, z, maxDist = Infinity) {
      let best = null;
      let bd = maxDist;
      for (const rec of recs) {
        const d = Math.hypot(x - rec.lm.x, z - rec.lm.z);
        if (d < bd) {
          bd = d;
          best = rec.lm;
        }
      }
      return best ? { landmark: best, dist: bd } : null;
    },
    /** Dev helper: throw away loaded models so they are rebuilt (after editing a module, new data...). */
    rebuild(id) {
      for (const rec of recs) if (!id || rec.lm.id === id) unload(rec);
      tEval = 1e9;
    },

    async init() {
      const data = await fetchJSONOptional(dataUrl('landmarks.json'), null);
      if (!Array.isArray(data)) {
        console.warn('[landmarks] data/landmarks.json missing: no landmarks');
        return;
      }
      recs = data
        .filter((lm) => lm && lm.id && Number.isFinite(lm.x) && Number.isFinite(lm.z))
        .map((lm) => ({
          lm, mod: undefined, holder: null, near: null, far: null, level: null, colliders: [], bounds: null,
          groundY: 0, rot: 0, sig: '', dist: Infinity, found: false, tris: { near: 0, far: 0 },
        }));
      for (const rec of recs) {
        byId.set(rec.lm.id, rec);
        rec.found = isDiscovered(rec.lm.id);
      }
      world.colliderProviders.push(provider);
      offs.push(game.events.on('teleport', () => (tEval = 1e9)));
      await prewarm();
      idleHandle = ric(idleStep);
    },

    update(dt) {
      if (!recs.length) return;
      const cam = game.camera;
      const h = game.pipeline?.height ?? 540;
      kit.spriteUniforms.uPixelScale.value = h / (2 * Math.tan((cam.fov * Math.PI) / 360));
      tEval += dt;
      if (tEval >= EVAL_INTERVAL) {
        tEval = 0;
        evaluate();
      }
      if (pending && !building) {
        // one synchronous model build per frame at most
        const [rec, far] = pending;
        pending = null;
        if (rec.mod && rec[far ? 'far' : 'near'] == null) {
          building = true;
          try {
            buildLevel(rec, far);
          } finally {
            building = false;
          }
          tEval = 1e9; // show it (and queue the next) on the next frame
        }
      }
      tRecheck += dt;
      if (tRecheck >= RECHECK_INTERVAL) {
        tRecheck = 0;
        recheck();
      }
      animateBeacons(dt);
    },

    stats() {
      let loaded = 0;
      let standIns = 0;
      let near = 0;
      let far = 0;
      let tris = 0;
      let colliders = 0;
      for (const rec of recs) {
        if (!rec.holder || rec.parked) continue;
        loaded++;
        if (rec.mod && rec.mod.standIn) standIns++;
        if (rec.level === 'near') near++;
        else if (rec.level === 'far') far++;
        tris += rec.level ? rec.tris[rec.level] : 0;
        colliders += rec.colliders.length;
      }
      return {
        total: recs.length, models: Object.keys(MODELS).length, discovered: discoveredCount(),
        loaded, standIns, near, far, triangles: tris, colliders, beacons: beacons.filter((b) => b && b.visible).length,
        prewarm: prewarmStats, idleBuilt,
      };
    },

    dispose() {
      if (idleHandle) cancelRic(idleHandle);
      idleHandle = 0;
      for (const rec of recs) unload(rec);
      for (const b of beacons) {
        if (!b) continue;
        game.scene.remove(b);
        disposeObject(b);
      }
      beacons.length = 0;
      const i = world.colliderProviders.indexOf(provider);
      if (i >= 0) world.colliderProviders.splice(i, 1);
      for (const off of offs) off();
      offs.length = 0;
      recs = [];
      byId.clear();
    },
  };
  return sys;
}
