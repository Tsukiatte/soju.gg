// System 'activities' (owner: activities): things to do in free roam between races.
//   * Speed traps: photo-radar posts on fast roads; crossing one flashes, pays $10 per km/h, keeps a local best.
//   * Courier jobs: glowing rings at job points; Q (input action 'interact') offers a timed delivery with a
//     fragile-cargo meter (see ./courier.js).
//   * Umbrellas: 60 spinning red-and-white umbrella tokens; small reward each, bonus per municipality set.
//   * City tours: three guided drives along landmarks with the GPS line and blurbs (see ./tour.js).
// Data: data/activities.json (pipeline/activities.py). Heights are read from the world at run time.
// Nothing fires outside mode 'roam', while paused, while a race is set up, or while the car is frozen.
// Persistence: numeric entries in profile.stats (the only open bucket profile.js persists), prefixed 'act.'.
// Multiplayer: everything is local to each player.
//
// Public surface (game.systems.activities):
//   activities.data                      {traps, jobs, umbrellas, cities} once loaded
//   activities.trapBest(id) -> km/h      activities.umbrellaCount() -> n     activities.hasUmbrella(id)
//   activities.courier                   the courier controller (job, start(fromJob), cancel(), ...)
//   activities.tour                      the city-tour controller (active, start(tour), stop(), ...)
//   activities.mapLayers() -> [{id, label, color, items:[{x, z, name, done?}]}]   for map / minimap owners
//   activities.nearby(x, z, radius) -> [{type, x, z, name}]   (minimap: umbrellas within 300 m etc.)
//   activities.allowed() -> bool         true when activities may run right now
//   activities.stats()                   counts, live objects, draw calls (also window.__stats.loaded.activities)
// Events emitted: 'activity' {type: 'speedTrap', id, kmh, stars, reward, best, newBest}
//                            {type: 'umbrella', id, count, total, reward, city, cityCount, cityTotal, setBonus}
//                            {type: 'courier', state: 'start'|'success'|'fail'|'cancel', ...} (courier.js)
//                            {type: 'tour', state: 'start'|'stop'|'finish', id, ...} (tour.js)
import * as THREE from 'three';
import { dataUrl, fetchJSONOptional } from '../core/loader.js';
import { worldMaterial } from '../render/shaderlib.js';
import { radarPostGeometry, umbrellaGeometry, glowDiscGeometry, ringBandGeometry } from './models.js';
import { createCards } from './cards.js';
import { createCourier } from './courier.js';
import { createTour } from './tour.js';

const LIVE_RADIUS = 600; // m: objects closer than this to the focus are placed and drawn
const LIVE_CHECK_S = 0.5; // s between live-set refreshes
const ANCHOR_MOVE = 1500; // m: re-anchor the instanced meshes when the focus moved this far
const MAX_LIVE = 32; // instances per mesh
const TRAP_MIN_KMH = 60; // slower passes do not trigger the camera
const TRAP_PAY_PER_KMH = 10;
const TRAP_COOLDOWN_S = 12;
const TRAP_SIDE_GAP = 1.6; // m outside the kerb (same as pipeline/activities.py)
const TRAP_LATERAL = 6; // m beyond the road half width that still counts as passing the trap
const TRAP_DIVIDED_EXTRA = 16; // m more on one-way carriageways (the other carriageway of a divided road)
const MAX_STEP = 25; // m: larger jumps between frames are teleports, never trap crossings
const UMB_RADIUS = 6.5; // m pick-up radius (horizontal): reachable from the kerb lane even past parked cars
const UMB_HEIGHT = 2.5; // m canopy above the ground
const UMB_SCALE = 1.6;
const UMB_REWARD = 250;
const UMB_SET_REWARD = 5000;
const UMB_SPIN = 1.6; // rad/s
const RING_RADIUS = 7; // m courier ring
const KEY_PREFIX = 'act.';
const PAD_INTERACT = 11; // R3: read directly until src/core/input.js maps a pad button to 'interact'
const POST_HALF = 0.35; // m: half size of the post footing (solid for cars)

export function create(game) {
  const tmpGround = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e3 = new THREE.Euler();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();

  const sys = {
    data: null,
    root: new THREE.Group(),
    cards: null,
    courier: null,
    tour: null,
    interact: false, // interact pressed this frame (Q / pad R3), shared by courier and tour
    keyText: 'Q',
    _padPrev: false,
    _prompt: null,
    _promptKey: '',
    live: { traps: [], umbrellas: [], rings: [] },
    _liveT: 0,
    _anchor: new THREE.Vector3(),
    _anchored: false,
    _prev: new THREE.Vector3(),
    _hasPrev: false,
    _cool: new Map(), // trap id -> sim time when it can fire again
    _meshes: {},
    _counts: { trapsFired: 0, umbrellasTaken: 0 },

    async init() {
      const data = await fetchJSONOptional(dataUrl('activities.json'), null);
      if (!data || !Array.isArray(data.traps)) {
        console.warn('[activities] data/activities.json missing: activities disabled');
        return;
      }
      for (const t of data.traps) t.kind = 'trap';
      data.umbrellas.forEach((u, i) => {
        u.kind = 'umbrella';
        u.index = i;
      });
      data.cityTotals = {};
      for (const u of data.umbrellas) data.cityTotals[u.city] = (data.cityTotals[u.city] || 0) + 1;
      sys.data = data;
      buildMeshes();
      game.scene.add(sys.root);
      sys.cards = createCards(game);
      sys.courier = createCourier(game, sys);
      sys.tour = createTour(game, sys);
      game.world.colliderProviders?.push(sys.collider);
      game.events.on('teleport', () => {
        sys._hasPrev = false;
        sys._liveT = 0;
      });
      game.events.on('respawn', () => {
        sys._hasPrev = false;
      });
    },

    /** Collider provider (world.colliderProviders): the concrete footing of every live radar post. */
    collider: {
      queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) {
        if (!sys.root.visible) return count;
        const L = sys.live.traps;
        for (let i = 0; i < L.length; i++) {
          const t = L[i];
          const x0 = t.px - POST_HALF, x1 = t.px + POST_HALF, z0 = t.pz - POST_HALF, z1 = t.pz + POST_HALF;
          if (x1 < minX || x0 > maxX || z1 < minZ || z0 > maxZ) continue;
          count = wall(out, count, x0, z0, x1, z0, t.py);
          count = wall(out, count, x1, z0, x1, z1, t.py);
          count = wall(out, count, x1, z1, x0, z1, t.py);
          count = wall(out, count, x0, z1, x0, z0, t.py);
        }
        return count;
      },
    },

    allowed() {
      if (game.mode !== 'roam' || game.paused) return false;
      const rs = game.systems.race?.state;
      if (rs && rs !== 'idle') return false;
      const p = game.player;
      if (!p || !p.vehicle) return false;
      if (p.ready === false || p.control === 'frozen' || p.vehicle.frozen) return false;
      return true;
    },

    update(dt) {
      if (!sys.data) return;
      const f = game.focus;
      sys._liveT -= dt;
      if (sys._liveT <= 0) {
        sys._liveT = LIVE_CHECK_S;
        refreshLive(f.x, f.z);
      }
      const on = game.mode === 'roam' || game.mode === 'photo';
      sys.root.visible = on && !(game.systems.race?.state && game.systems.race.state !== 'idle');
      drawDynamic();

      const v = game.player?.vehicle;
      const ok = sys.allowed();
      if (v && ok) {
        const p = v.pos;
        if (sys._hasPrev) {
          const step = Math.hypot(p.x - sys._prev.x, p.z - sys._prev.z);
          if (step < MAX_STEP) {
            checkTraps(sys._prev, p, Math.abs(v.speed) * 3.6);
            checkUmbrellas(p);
          }
        }
        sys._prev.copy(p);
        sys._hasPrev = true;
      } else {
        sys._hasPrev = false;
      }
      const input = game.input;
      const padNow = !!input.pad?.buttons?.[PAD_INTERACT]?.pressed && !input.blocked;
      sys.interact = input.pressed('interact') || (padNow && !sys._padPrev);
      sys._padPrev = padNow;
      sys.keyText = input.usingPad ? 'R3' : 'Q';
      sys._prompt = null;
      sys.courier.update(dt, ok);
      sys.tour.update(dt, ok);
      sys.cards.prompt(sys._prompt, sys._promptKey);
    },

    /** Courier / tour ask for the interact prompt this frame (last caller wins). */
    setPrompt(text, keyText) {
      sys._prompt = text;
      sys._promptKey = keyText;
    },

    trapBest(id) {
      return game.profile?.stats?.[KEY_PREFIX + 'trap.' + id] || 0;
    },
    hasUmbrella(id) {
      const u = sys.data?.umbrellas.find((x) => x.id === id);
      return !!u && umbBit(u.index);
    },
    umbrellaCount() {
      if (!sys.data) return 0;
      let n = 0;
      for (const u of sys.data.umbrellas) if (umbBit(u.index)) n++;
      return n;
    },
    mapLayers() {
      const d = sys.data;
      if (!d) return [];
      return [
        { id: 'speedTraps', label: 'Speed traps', color: '#ffc400', items: d.traps.map((t) => ({ x: t.x, z: t.z, name: t.name, best: sys.trapBest(t.id) })) },
        { id: 'courier', label: 'Courier jobs', color: '#38d4ff', items: d.jobs.map((j) => ({ x: j.x, z: j.z, name: j.name })) },
        { id: 'tours', label: 'City tours', color: '#3fbf4f', items: (d.tours || []).map((t) => ({ x: t.x, z: t.z, name: t.name })) },
        { id: 'umbrellas', label: 'Umbrellas', color: '#e8403a', nearOnly: 300,
          items: d.umbrellas.map((u) => ({ x: u.x, z: u.z, name: u.name, done: umbBit(u.index) })) },
      ];
    },
    nearby(x, z, radius = 300) {
      const out = [];
      if (!sys.data) return out;
      const r2 = radius * radius;
      const add = (type, o, extra) => {
        const dx = o.x - x, dz = o.z - z;
        if (dx * dx + dz * dz <= r2) out.push({ type, x: o.x, z: o.z, name: o.name, ...extra });
      };
      for (const t of sys.data.traps) add('speedTrap', t);
      for (const j of sys.data.jobs) add('courier', j);
      for (const u of sys.data.umbrellas) if (!umbBit(u.index)) add('umbrella', u);
      return out;
    },
    stats() {
      const L = sys.live;
      return {
        loaded: !!sys.data,
        traps: sys.data?.traps.length ?? 0,
        jobs: sys.data?.jobs.length ?? 0,
        umbrellas: sys.data ? `${sys.umbrellaCount()}/${sys.data.umbrellas.length}` : '0/0',
        live: { traps: L.traps.length, umbrellas: L.umbrellas.length, rings: L.rings.length },
        drawCalls: Object.values(sys._meshes).filter((m) => m.count > 0 && m.visible).length,
        job: sys.courier?.job ? sys.courier.job.to.name : null,
        tour: sys.tour?.active ? sys.tour.active.tour.id + ':' + sys.tour.active.i : null,
        ...sys._counts,
      };
    },
    dispose() {
      const ps = game.world.colliderProviders;
      if (ps && ps.indexOf(sys.collider) >= 0) ps.splice(ps.indexOf(sys.collider), 1);
      game.scene.remove(sys.root);
      for (const m of Object.values(sys._meshes)) {
        m.geometry.dispose();
        m.material.dispose();
      }
      sys.cards?.dispose();
      sys.courier?.dispose();
      sys.tour?.dispose();
    },
  };

  function wall(out, n, x1, z1, x2, z2, y) {
    let s = out[n];
    if (!s) s = out[n] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
    s.x1 = x1; s.z1 = z1; s.x2 = x2; s.z2 = z2; s.y0 = y - 1; s.y1 = y + 5.6;
    return n + 1;
  }

  // ------------------------------------------------------------------ persistence (profile.stats)
  function stat(k) {
    return game.profile?.stats?.[KEY_PREFIX + k] || 0;
  }
  function setStat(k, v) {
    const p = game.profile;
    if (!p) return;
    p.stats[KEY_PREFIX + k] = v;
    p.addStat(KEY_PREFIX + k, 0); // marks the profile dirty (debounced save)
  }
  function umbBit(i) {
    const word = stat('umb' + Math.floor(i / 30));
    return ((word >>> (i % 30)) & 1) === 1;
  }
  function setUmbBit(i) {
    const k = 'umb' + Math.floor(i / 30);
    setStat(k, (stat(k) | (1 << (i % 30))) >>> 0);
  }
  sys._stat = stat;
  sys._setStat = setStat;

  // ------------------------------------------------------------------ meshes
  function buildMeshes() {
    const mk = (name, geo, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_LIVE);
      m.name = 'activities-' + name;
      m.count = 0;
      m.frustumCulled = false; // few instances near the camera; bounding sphere would need per-frame updates
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      sys.root.add(m);
      sys._meshes[name] = m;
      return m;
    };
    mk('posts', radarPostGeometry(), worldMaterial({ vertexColors: true }));
    mk('umbrellas', umbrellaGeometry(), worldMaterial({ vertexColors: true, emissive: 0x4a1a14 })); // faint self-glow at night
    const glowMat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      color: 0xff5a48, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    mk('glow', glowDiscGeometry(), glowMat);
    const ringMat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      side: THREE.DoubleSide,
    });
    const rings = mk('rings', ringBandGeometry(), ringMat);
    rings.setColorAt(0, new THREE.Color(1, 1, 1)); // allocates instanceColor
  }

  // ------------------------------------------------------------------ live set + placement
  function roadY(x, z) {
    const r = game.world.roads?.nearest?.(x, z, 40);
    return r ? r.y : null;
  }
  function groundNear(x, z, refY) {
    const g = game.world.ground(x, z, refY + 1.0, tmpGround).y;
    return g < refY - 1.5 ? refY : g; // off a bridge deck edge: stay at deck level
  }
  /** Place an object at run time (heights come from the world). false while its road block is not loaded. */
  function place(o) {
    if (o.kind === 'trap') {
      const ry = roadY(o.x, o.z);
      if (ry == null) return false;
      const w = o.width * 0.5 + TRAP_SIDE_GAP;
      o.px = o.x + Math.cos(o.yaw) * w * o.side;
      o.pz = o.z + Math.sin(o.yaw) * w * o.side;
      o.py = o.bridge ? ry - 0.15 : groundNear(o.px, o.pz, ry);
      return true;
    }
    if (o.kind === 'umbrella') {
      const ry = roadY(o.roadX, o.roadZ);
      if (ry == null) return false;
      let gy = -Infinity;
      for (let i = 0; i < 5; i++) {
        const a = (i / 4) * Math.PI * 2;
        const r = i === 4 ? 0 : 2.4;
        gy = Math.max(gy, groundNear(o.x + Math.sin(a) * r, o.z + Math.cos(a) * r, ry));
      }
      o.py = gy;
      return true;
    }
    if (o.kind === 'ring') {
      const ry = roadY(o.x, o.z);
      if (ry == null) return false;
      o.py = ry - 0.3;
      return true;
    }
    return false;
  }

  function refreshLive(fx, fz) {
    const d = sys.data;
    const R2 = LIVE_RADIUS * LIVE_RADIUS;
    if (!sys._anchored || Math.hypot(fx - sys._anchor.x, fz - sys._anchor.z) > ANCHOR_MOVE) {
      sys._anchor.set(Math.round(fx / 256) * 256, 0, Math.round(fz / 256) * 256);
      sys._anchored = true;
      for (const m of Object.values(sys._meshes)) {
        m.position.copy(sys._anchor);
        m.updateMatrix();
      }
    }
    const pick = (list, out, filter) => {
      out.length = 0;
      for (const o of list) {
        if (filter && !filter(o)) continue;
        const dx = o.x - fx, dz = o.z - fz;
        if (dx * dx + dz * dz > R2) {
          o.placed = false;
          continue;
        }
        if (!o.placed) o.placed = place(o);
        if (o.placed && out.length < MAX_LIVE) out.push(o);
      }
    };
    pick(d.traps, sys.live.traps);
    pick(d.umbrellas, sys.live.umbrellas, (u) => !umbBit(u.index));
    pick(sys.courier.ringTargets().concat(sys.tour.ringTargets()), sys.live.rings);

    const posts = sys._meshes.posts;
    posts.count = sys.live.traps.length;
    sys.live.traps.forEach((t, i) => {
      e3.set(0, -t.yaw, 0);
      q.setFromEuler(e3);
      m4.compose(v3.set(t.px - sys._anchor.x, t.py, t.pz - sys._anchor.z), q, s3.set(1, 1, 1));
      posts.setMatrixAt(i, m4);
    });
    posts.instanceMatrix.needsUpdate = true;
  }

  function drawDynamic() {
    const t = game.time.now;
    const A = sys._anchor;
    const um = sys._meshes.umbrellas, gl = sys._meshes.glow, rg = sys._meshes.rings;
    const U = sys.live.umbrellas;
    um.count = gl.count = U.length;
    for (let i = 0; i < U.length; i++) {
      const u = U[i];
      const bob = Math.sin(t * 2 + u.index) * 0.18;
      e3.set(0.22, t * UMB_SPIN + u.index, 0, 'YXZ');
      q.setFromEuler(e3);
      m4.compose(v3.set(u.x - A.x, u.py + UMB_HEIGHT + bob, u.z - A.z), q, s3.setScalar(UMB_SCALE));
      um.setMatrixAt(i, m4);
      const pulse = 3.2 + Math.sin(t * 3 + u.index) * 0.35;
      m4.makeScale(pulse, 1, pulse).setPosition(u.x - A.x, u.py + 0.12, u.z - A.z);
      gl.setMatrixAt(i, m4);
    }
    um.instanceMatrix.needsUpdate = true;
    gl.instanceMatrix.needsUpdate = true;

    const Rg = sys.live.rings;
    rg.count = Rg.length;
    for (let i = 0; i < Rg.length; i++) {
      const r = Rg[i];
      const k = 1 + Math.sin(t * 2.4 + i) * 0.03;
      const h = r.dest ? 3.2 : 2.2;
      m4.makeScale(RING_RADIUS * k, h, RING_RADIUS * k).setPosition(r.x - A.x, r.py, r.z - A.z);
      rg.setMatrixAt(i, m4);
      rg.setColorAt(i, r.color);
    }
    rg.instanceMatrix.needsUpdate = true;
    if (rg.instanceColor) rg.instanceColor.needsUpdate = true;
  }
  sys._refreshRings = () => {
    sys._liveT = 0;
  };

  // ------------------------------------------------------------------ speed traps
  function checkTraps(a, b, kmh) {
    const L = sys.live.traps;
    const now = game.time.sim;
    for (let i = 0; i < L.length; i++) {
      const t = L[i];
      const fx = Math.sin(t.yaw), fz = -Math.cos(t.yaw);
      const da = (a.x - t.x) * fx + (a.z - t.z) * fz;
      const db = (b.x - t.x) * fx + (b.z - t.z) * fz;
      if ((da < 0) === (db < 0)) continue;
      const k = da / (da - db);
      const cx = a.x + (b.x - a.x) * k, cz = a.z + (b.z - a.z) * k;
      const lat = (cx - t.x) * Math.cos(t.yaw) + (cz - t.z) * Math.sin(t.yaw);
      const reach = t.width * 0.5 + TRAP_LATERAL;
      // one-way: the post side is the kerb; the other carriageway of a divided road lies on the other side
      const okLat = t.oneway ? lat * t.side < reach && lat * t.side > -(reach + TRAP_DIVIDED_EXTRA) : Math.abs(lat) < reach;
      if (!okLat) continue;
      if ((sys._cool.get(t.id) || 0) > now) continue;
      sys._cool.set(t.id, now + TRAP_COOLDOWN_S);
      if (kmh < TRAP_MIN_KMH) continue;
      fireTrap(t, kmh);
    }
  }

  function fireTrap(t, kmhRaw) {
    const kmh = Math.round(kmhRaw);
    const prevBest = sys.trapBest(t.id);
    const newBest = kmh > prevBest;
    if (newBest) setStat('trap.' + t.id, kmh);
    const stars = t.stars.filter((s) => kmh >= s).length;
    const reward = kmh * TRAP_PAY_PER_KMH;
    game.profile?.addMoney(reward, 'speedTrap');
    sys._counts.trapsFired++;
    const fx = game.systems.fx;
    if (fx?.flash) fx.flash(0xffffff, 0.55, 0.32);
    else flashFallback();
    if (fx?.emit && t.px != null) fx.emit('glow', t.px, t.py + 5.5, t.pz, { size: 6, life: 0.25, color: 0xffffff });
    game.systems.audio?.playAny?.(['ui_shutter', 'ui_tick'], { bus: 'ui' });
    sys.cards.show({
      kind: 'trap', kicker: 'SPEED TRAP', big: String(kmh), unit: 'KM/H', sub: t.name,
      stars: [stars, 3], money: reward,
      note: newBest ? (prevBest ? 'NEW BEST' : 'FIRST RUN') : 'BEST ' + prevBest, best: newBest,
    });
    game.events.emit('activity', { type: 'speedTrap', id: t.id, kmh, stars, reward, best: Math.max(kmh, prevBest), newBest });
  }

  function flashFallback() {
    const p = game.pipeline;
    if (!p?.fadeTo || game.paused) return;
    Promise.resolve(p.fadeTo(0.55, 0.04, 0xffffff)).then(() => p.fadeTo(0, 0.3, 0xffffff)).catch(() => {});
  }

  // ------------------------------------------------------------------ umbrellas
  function checkUmbrellas(p) {
    const U = sys.live.umbrellas;
    for (let i = U.length - 1; i >= 0; i--) {
      const u = U[i];
      const dx = p.x - u.x, dz = p.z - u.z;
      if (dx * dx + dz * dz > UMB_RADIUS * UMB_RADIUS) continue;
      if (Math.abs(p.y - (u.py + 0.5)) > 4) continue;
      U.splice(i, 1);
      takeUmbrella(u);
    }
  }

  function takeUmbrella(u) {
    setUmbBit(u.index);
    const d = sys.data;
    const count = sys.umbrellaCount();
    const cityTotal = d.cityTotals[u.city] || 0;
    let cityCount = 0;
    for (const o of d.umbrellas) if (o.city === u.city && umbBit(o.index)) cityCount++;
    let reward = UMB_REWARD;
    let setBonus = 0;
    const ci = d.cities.indexOf(u.city);
    if (cityCount === cityTotal && ci >= 0 && !((stat('umbSets') >>> ci) & 1)) {
      setStat('umbSets', (stat('umbSets') | (1 << ci)) >>> 0);
      setBonus = UMB_SET_REWARD;
    }
    reward += setBonus;
    game.profile?.addMoney(reward, 'umbrella');
    sys._counts.umbrellasTaken++;
    game.systems.fx?.emit?.('confetti', u.x, u.py + UMB_HEIGHT, u.z, { count: 26, spread: 4, vy: 4 });
    game.systems.audio?.playAny?.(['item_get', 'ui_good', 'ui_notify'], { bus: 'ui' });
    sys.cards.show(setBonus
      ? { kind: 'good', kicker: 'SET COMPLETE', big: u.city.toUpperCase(), sub: `All ${cityTotal} umbrellas in ${u.city}`, money: reward, note: `${count} / ${d.umbrellas.length}` }
      : { kind: 'umbrella', kicker: 'UMBRELLA', big: `${count} / ${d.umbrellas.length}`, sub: u.name, money: reward, note: `${u.city} ${cityCount}/${cityTotal}` },
    setBonus ? 5200 : 3400);
    game.events.emit('activity', { type: 'umbrella', id: u.id, count, total: d.umbrellas.length, reward, city: u.city, cityCount, cityTotal, setBonus });
  }

  return sys;
}
