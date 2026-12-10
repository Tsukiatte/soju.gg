// Traffic population: decides where cars appear and disappear around the player.
// Pure ES module (no three, no DOM); driven by traffic.js in the browser and by the Node tests.
//
//   new Spawner(sim, specs)
//   spawner.update(dt, ctx)       ctx = { x, z, vx, vz, density 0..1, warm, visible(x,y,z,r), authority(x,z) }
//   spawner.suppress(x, z, radius, seconds)      no traffic inside the disc for a while (removes cars there)
//   spawner.setSpecs(specs)       spawner.target / spawner.laneKm (diagnostics)
//
// Cars live inside a disc around a point slightly ahead of the player (so traffic is denser in the
// direction of travel). They are created only where the player cannot see it happen: outside the
// camera frustum, or further away than VIEW_SPAWN where a car is a couple of pixels. `ctx.warm`
// (just after boot / teleport / clear) lifts the visibility rule so the street is not empty.

import { cruiseSpeed } from './driver.js';
import { swimAllows, swimPattern, SWIM_BLOCK, levelSpeedFactor } from './swim.js';

const F_ONEWAY = 1;
const F_NOTRAFFIC = 1 << 6;

export const MAX_LOCAL = 70; // locally simulated cars
const RING = 600; // radius of the populated disc (m) ...
const RING_MIN = 420; // ... which shrinks to this in dense street grids so the cars stay around the player
const DESPAWN = 700;
const LOOK_AHEAD_S = 4; // the disc centre leads the player by this many seconds ...
const LOOK_AHEAD_MAX = 300; // ... but at most this far (m): at motorway speed the cars that matter are 400-900 m ahead
const NEAR_SPAWN = 110; // never spawn closer than this, even out of sight
const VIEW_SPAWN = 400; // closest spawn distance inside the view frustum
const FAR_UPDATE = 200; // beyond this distance cars are simulated at half rate
const SCAN_PERIOD = 1.5; // seconds between rebuilds of the candidate edge list
const SCAN_MOVE = 120; // ... or after the centre moved this far (m)
const CRASH_LINGER = 20; // seconds a wreck stays before it may be removed out of sight
const CRASH_MAX = 120; // ... and when it is removed regardless
const STUCK_LIMIT = 50; // seconds without moving before a hidden car is recycled
/** Cars per lane-kilometre at the default density setting (0.5), by road class 0..8. */
const PER_LANE_KM = [8, 8, 7.5, 5.5, 3, 0.8, 0, 3.5, 2.5];
const CORRIDOR_BOOST = 5; // spawn weight of roads along the player's line of travel
const CORRIDOR_HALF = 70; // m either side of that line
const CORRIDOR_BACK = 160; // m behind the player that still count
// At speed the cars that matter are the ones ahead that the player catches up with: the corridor gets more
// weight, nothing spawns behind, and cars left far behind are recycled (out of view) to feed the road ahead.
const FAST = 12; // m/s (43 km/h): above this the rules below apply
const FAST_CORRIDOR_BOOST = 12;
const FAST_NO_SPAWN_BEHIND = 40; // m behind the player (along the travel direction)
const FAST_KEEP_BEHIND = 220; // m behind the player beyond which cars are recycled when out of view
const CRASH_GONE_DIST = 120; // a wreck past CRASH_MAX is removed in view only beyond this distance

const S = { x: 0, y: 0, z: 0, yaw: 0 };
const CLASS_WEIGHT = { sedan: 14, compact: 12, hatch: 10, suv: 16, van: 6, truck: 6, bus: 4, coupe: 3, sports: 1, muscle: 1 };

function gauss(rand) {
  return (rand() + rand() + rand() + rand() - 2) * 0.87; // ~N(0, 0.5)
}

export class Spawner {
  constructor(sim, specs) {
    this.sim = sim;
    this.cand = [];
    this.cum = new Float64Array(1024);
    this.n = 0;
    this.total = 0;
    this.laneKm = 0;
    this.want = 0;
    this.wantFull = 0;
    this.ring = RING;
    this.target = 0;
    this.scanT = 1e9;
    this.scanX = 1e9;
    this.scanZ = 1e9;
    this.zones = [];
    for (let i = 0; i < 8; i++) this.zones.push({ x: 0, z: 0, r2: 0, until: -1 });
    this.trimT = 0;
    this.setSpecs(specs);
  }

  setSpecs(specs) {
    this.specs = specs;
    this.meta = specs.map((s) => {
      const len = s.dims?.length ?? 4.5;
      const cls = s.class ?? 'sedan';
      const heavy = cls === 'truck' ? len > 6.2 : cls === 'bus' || (s.mass ?? 0) > 3500;
      let appears = s.appears;
      if (!appears) appears = len > 14 ? 'highway' : cls === 'bus' || /taxi|delivery/.test(s.id ?? '') ? 'city' : 'all';
      return { weight: s.spawnWeight ?? CLASS_WEIGHT[cls] ?? 5, heavy, appears, long: len > 9, colors: Math.max(1, s.colors?.length ?? 1), city2x: cls === 'bus' || /taxi/.test(s.id ?? '') };
    });
  }

  suppress(x, z, radius, seconds) {
    const now = this.sim.time;
    let slot = this.zones[0];
    for (const zn of this.zones) {
      if (zn.until < now) {
        slot = zn;
        break;
      }
      if (zn.until < slot.until) slot = zn;
    }
    slot.x = x;
    slot.z = z;
    slot.r2 = radius * radius;
    slot.until = now + seconds;
    const cars = this.sim.vehicles;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.state !== 'drive') continue;
      const dx = c.pos.x - x, dz = c.pos.z - z;
      if (dx * dx + dz * dz < slot.r2) this.sim.remove(c);
    }
  }

  /** End every suppression zone that still had more than `minLeft` seconds to run (race over). */
  release(minLeft = 0) {
    const now = this.sim.time;
    for (const zn of this.zones) if (zn.until - now > minLeft) zn.until = -1;
  }

  _suppressed(x, z) {
    const now = this.sim.time;
    for (let i = 0; i < this.zones.length; i++) {
      const zn = this.zones[i];
      if (zn.until < now) continue;
      const dx = x - zn.x, dz = z - zn.z;
      if (dx * dx + dz * dz < zn.r2) return true;
    }
    return false;
  }

  /** Rebuild the list of edges inside the disc with their spawn weights (one pass over the loaded edges). */
  _scan(cx, cz, ctx) {
    const edges = this.sim.roads?.edges;
    const sp = ctx ? Math.hypot(ctx.vx, ctx.vz) : 0;
    const ux = sp > 4 ? ctx.vx / sp : 0, uz = sp > 4 ? ctx.vz / sp : 0;
    let n = 0;
    let total = 0;
    let laneKm = 0;
    let want = 0;
    let wantFull = 0;
    const ring2 = (this.ring + 80) * (this.ring + 80);
    if (edges) {
      const r2 = (RING + 80) * (RING + 80);
      for (const e of edges.values()) {
        if (e.flags & F_NOTRAFFIC) continue;
        const k = PER_LANE_KM[e.cls] || 0;
        if (k === 0) continue;
        const p = e.pts;
        const m = ((p.length / 3) >> 1) * 3;
        const dx = p[m] - cx, dz = p[m + 2] - cz;
        if (dx * dx + dz * dz > r2) continue;
        const lanes = e.lanesF + (e.flags & F_ONEWAY ? 0 : e.lanesB);
        if (!(lanes > 0) || !(e.len > 12)) continue;
        const lk = (lanes * e.len) / 1000;
        wantFull += k * lk;
        if (dx * dx + dz * dz > ring2) continue;
        if (n >= this.cum.length) {
          const g = new Float64Array(this.cum.length * 2);
          g.set(this.cum);
          this.cum = g;
        }
        let boost = 1;
        if (sp > 4) {
          const px = p[m] - ctx.x, pz = p[m + 2] - ctx.z;
          const along = px * ux + pz * uz;
          if (along > -CORRIDOR_BACK && Math.abs(px * uz - pz * ux) < CORRIDOR_HALF) boost = sp > FAST ? FAST_CORRIDOR_BOOST : CORRIDOR_BOOST;
        }
        total += k * lk * boost;
        this.cand[n] = e;
        this.cum[n] = total;
        laneKm += lk;
        want += k * lk;
        n++;
      }
    }
    this.cand.length = n;
    this.n = n;
    this.total = total;
    this.laneKm = laneKm;
    this.want = want;
    this.wantFull = wantFull;
    this.scanX = cx;
    this.scanZ = cz;
    this.scanT = 0;
  }

  _pickType(cls) {
    const meta = this.meta;
    const rand = this.sim.rand;
    let total = 0;
    for (let i = 0; i < meta.length; i++) total += this._typeWeight(meta[i], cls);
    if (!(total > 0)) return 0;
    let r = rand() * total;
    for (let i = 0; i < meta.length; i++) {
      r -= this._typeWeight(meta[i], cls);
      if (r < 0) return i;
    }
    return 0;
  }

  _typeWeight(m, cls) {
    const highway = cls <= 1 || cls === 7;
    if (m.appears === 'highway' && !highway) return 0;
    if (m.appears === 'city' && cls <= 0) return 0;
    if (cls >= 5 && m.heavy) return m.long ? 0 : m.weight * 0.2;
    if (m.long && cls >= 4) return 0;
    return m.city2x && cls >= 2 && cls <= 4 ? m.weight * 2 : m.weight;
  }

  _trySpawn(ctx, cx, cz) {
    const sim = this.sim;
    const roads = sim.roads;
    const rand = sim.rand;
    // weighted edge
    const r = rand() * this.total;
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] < r) lo = m + 1;
      else hi = m;
    }
    const e = this.cand[lo];
    if (!e || roads.edges.get(e.id) !== e) return false;
    let dir = 1;
    if (!(e.flags & F_ONEWAY) && e.lanesB > 0 && rand() * (e.lanesF + e.lanesB) >= e.lanesF) dir = -1;
    const lanes = dir > 0 ? e.lanesF : e.lanesB;
    if (!(lanes > 0)) return false;
    const tStart = (dir > 0 ? e.trimA : e.trimB) || 0;
    const tEnd = (dir > 0 ? e.trimB : e.trimA) || 0;
    const d0 = Math.min(tStart + 6, e.len * 0.4);
    const d1 = Math.max(e.len - tEnd - 14, e.len * 0.6);
    const d = d0 + rand() * (d1 - d0);
    roads.sample(e, dir > 0 ? d : e.len - d, S);
    const x = S.x, y = S.y, z = S.z;
    let dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz > this.ring * this.ring) return false;
    dx = x - ctx.x;
    dz = z - ctx.z;
    const dist2 = dx * dx + dz * dz;
    if (ctx.warm) {
      if (dist2 < 60 * 60) return false;
    } else {
      if (dist2 < NEAR_SPAWN * NEAR_SPAWN) return false;
      // in view and closer than VIEW_SPAWN: only behind buildings (ctx.occluded, see traffic.js)
      if (dist2 < VIEW_SPAWN * VIEW_SPAWN && ctx.visible(x, y + 1, z, 4) && !(ctx.occluded && ctx.occluded(x, y, z))) return false;
    }
    const sp = Math.hypot(ctx.vx, ctx.vz);
    if (sp > FAST && (dx * ctx.vx + dz * ctx.vz) / sp < -FAST_NO_SPAWN_BEHIND) return false;
    if (!ctx.authority(x, z) || this._suppressed(x, z)) return false;
    const foreign = sim.foreign;
    for (let i = 0; i < foreign.length; i++) {
      const fx = foreign[i].pos.x - x, fz = foreign[i].pos.z - z;
      if (fx * fx + fz * fz < 70 * 70) return false; // never near the player, a racer or a remote player
    }

    const type = this._pickType(e.cls);
    const spec = this.specs[type];
    const meta = this.meta[type];
    const heavy = meta.heavy;
    let lane;
    if (heavy) lane = lanes >= 3 && rand() < 0.2 ? lanes - 2 : lanes - 1;
    else lane = Math.min(lanes - 1, Math.floor(Math.sqrt(rand()) * lanes)); // slightly more cars on the right
    const lat = roads.laneOffset(e, dir, lane);
    const info = sim.getInfo(e);
    const v0f = heavy ? 0.86 + rand() * 0.12 : Math.min(1.32, Math.max(0.9, 1.07 + gauss(rand) * 0.2));
    let v = Math.min(cruiseSpeed(e) * v0f * levelSpeedFactor(ctx.level, lanes >= 2), info.vCurve, (spec.topSpeedKmh || 180) / 3.6);
    if (e.len - d < 90 && e.flags & ((1 << 13) | (1 << 14) | (1 << 7) | (1 << 8))) v *= Math.max(0.35, (e.len - d) / 90);
    // room on the lane (cars here) and in space (cars on crossing edges)
    const half = (spec.dims?.length ?? 4.6) / 2;
    const list = info.lists[dir > 0 ? 0 : 1];
    const laneSpawn = lane;
    const room = 10 + half + v * 1.3;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (Math.abs(o.lat - lat) < 2.4 && Math.abs(o.d - d) < room + o.half.z) return false;
    }
    // swimmable: never close the last opening on this carriageway (see swim.js for the invariant), with the real
    // closing speed of the player (at least 8 m/s), and a seeded pattern per 120 m block (same both ways)
    let v0f2 = v0f;
    if (ctx.level === 'swimmable') {
      const pv = Math.hypot(ctx.vx, ctx.vz);
      if (!swimAllows(list, { lane, d, half: { z: half } }, lanes, half * 2, Math.max(8, pv - v * 0.8) + 4)) return false;
      const dA = dir > 0 ? d : e.len - d;
      const pat = swimPattern(e.id, dA);
      const off = dA - pat.k * SWIM_BLOCK; // 0..120 inside the block
      if (pat.kind === 'zigzag' && lanes >= 2) {
        // one car every 30 m, alternating lanes: a slalom
        const slot = Math.floor(off / 30);
        lane = (slot + pat.k) % 2 === 0 ? 0 : lanes - 1;
        if (heavy) return false;
      } else if (pat.kind === 'platoon') {
        if (off > 55) return false; // a group in the first 55 m, a clear run of 65 m after it
      } else if (pat.kind === 'convoy' && lanes >= 2) {
        // slow convoy in the right lane, the other lanes faster
        if (lane === lanes - 1) v0f2 = 0.75;
        else v0f2 = Math.max(v0f, 1.05);
      } else if (pat.kind === 'lone') {
        for (let i = 0; i < list.length; i++) if (Math.floor((dir > 0 ? list[i].d : e.len - list[i].d) / SWIM_BLOCK) === pat.k) return false;
      }
      // wide vehicles never get a neighbour alongside (and never arrive next to one)
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if ((heavy || o.heavy) && o.lane !== lane && Math.abs(o.d - d) < half + o.half.z + 25) return false;
      }
      if (lane !== laneSpawn) {
        const lat2 = roads.laneOffset(e, dir, lane);
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          if (Math.abs(o.lat - lat2) < 2.4 && Math.abs(o.d - d) < room + o.half.z) return false;
        }
        if (!swimAllows(list, { lane, d, half: { z: half } }, lanes, half * 2, Math.max(8, pv - v * 0.8) + 4)) return false;
      }
    }
    const cars = sim.vehicles;
    const near = (half + 9) * (half + 9);
    for (let i = 0; i < cars.length; i++) {
      const ox = cars[i].pos.x - x, oz = cars[i].pos.z - z;
      if (ox * ox + oz * oz < near) return false;
    }
    const c = sim.add({
      spec, type, color: Math.floor(rand() * meta.colors), edge: e, dir, lane, d, speed: v, heavy, v0f: v0f2,
      T: heavy ? 1.6 + rand() * 0.6 : 0.9 + rand() * 0.8,
      aMax: heavy ? 0.7 + rand() * 0.4 : 1.4 + rand() * 1.0,
      bComf: 2.0 + rand() * 0.8,
      keepRight: heavy ? 0.9 : 0.05 + rand() * 0.3,
      aggr: rand() * rand() * 1.6,
    });
    if (!c) return false;
    if (!c.nEdge && e.len - d < 120) {
      sim.remove(c); // would run out of road straight away
      return false;
    }
    return true;
  }

  update(dt, ctx) {
    const sim = this.sim;
    const lead = Math.hypot(ctx.vx, ctx.vz) * LOOK_AHEAD_S;
    const k = lead > LOOK_AHEAD_MAX ? LOOK_AHEAD_MAX / lead : 1;
    const cx = ctx.x + ctx.vx * LOOK_AHEAD_S * k;
    const cz = ctx.z + ctx.vz * LOOK_AHEAD_S * k;

    this.scanT += dt;
    const mx = cx - this.scanX, mz = cz - this.scanZ;
    if (this.scanT > SCAN_PERIOD || mx * mx + mz * mz > SCAN_MOVE * SCAN_MOVE) this._scan(cx, cz, ctx);

    const dens = Math.max(0, Math.min(1, ctx.density));
    const cap = MAX_LOCAL * Math.min(1, 0.45 + dens * 1.1) * (dens > 0 ? 1 : 0);
    this.target = Math.round(Math.min(this.want * dens * 2, cap));
    // dense grid: more road than cars -> pull the population in around the player
    const full = this.wantFull * dens * 2;
    this.ring = full > cap && cap > 0 ? Math.max(RING_MIN, Math.min(RING, RING * Math.sqrt(cap / full))) : RING;

    // ---- upkeep: flags, despawn
    const cars = sim.vehicles;
    const roads = sim.roads;
    let local = 0;
    // another peer's cars in my disc count towards my population (multiplayer: no double density)
    let ghosts = 0;
    let present = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.remote) present++;
      else if ((c.pos.x - cx) * (c.pos.x - cx) + (c.pos.z - cz) * (c.pos.z - cz) < this.ring * this.ring) ghosts++;
    }
    present += ghosts;
    this.trimT -= dt;
    const sp = Math.hypot(ctx.vx, ctx.vz);
    const ux = sp > FAST ? ctx.vx / sp : 0, uz = sp > FAST ? ctx.vz / sp : 0;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.remote) continue;
      const px = c.pos.x, pz = c.pos.z;
      const dx = px - ctx.x, dz = pz - ctx.z;
      const dist2 = dx * dx + dz * dz;
      c.far = dist2 > FAR_UPDATE * FAR_UPDATE;
      c.stuckT = c.speed < 0.3 && !(c.waiting && c.ctl === 1) ? c.stuckT + dt : 0;
      const ox = px - cx, oz = pz - cz;
      const oc2 = ox * ox + oz * oz;
      const edge = this.ring + 100;
      let kill = oc2 > DESPAWN * DESPAWN || (oc2 > edge * edge && (dist2 > VIEW_SPAWN * VIEW_SPAWN || !ctx.visible(px, c.pos.y + 1, pz, 5)));
      if (!kill && sp > FAST && dx * ux + dz * uz < -FAST_KEEP_BEHIND && !ctx.visible(px, c.pos.y + 1, pz, 5)) kill = true;
      if (!kill) {
        const crashed = c.state === 'crashed';
        const expiring = crashed ? c.crashT > CRASH_LINGER : c.endT > 2 || c.stuckT > STUCK_LIMIT || !ctx.authority(px, pz) ||
          ((sim.tick + c.slot) & 63) === 0 && c.edge && roads.edges.get(c.edge.id) !== c.edge;
        if (expiring) {
          kill = dist2 > VIEW_SPAWN * VIEW_SPAWN || !ctx.visible(px, c.pos.y + 1, pz, 5) ||
            (crashed ? c.crashT > CRASH_MAX && dist2 > CRASH_GONE_DIST * CRASH_GONE_DIST : c.endT > 30 || c.stuckT > STUCK_LIMIT * 3);
        } else if (!crashed && this.trimT <= 0 && present > this.target + 6 && dist2 > 150 * 150 &&
          (dist2 > VIEW_SPAWN * VIEW_SPAWN || !ctx.visible(px, c.pos.y + 1, pz, 5))) {
          kill = true; // density was lowered: thin out where nobody is looking
          this.trimT = 0.2;
          present--;
        }
      }
      if (kill) sim.remove(c);
      else local++;
    }

    // ---- spawn
    const want = this.target - ghosts;
    if (this.n === 0 || local >= want) return;
    let attempts = ctx.warm ? 40 : 5;
    let made = ctx.warm ? 14 : 2;
    while (attempts-- > 0 && made > 0 && local < want) {
      if (this._trySpawn(ctx, cx, cz)) {
        made--;
        local++;
      }
    }
  }
}
