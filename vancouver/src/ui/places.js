// Place data for the map UI (data/places.json, written by pipeline/places.py) plus the helper
// that brings up the map-UI systems (gps, minimap, map screen) when nobody else loaded them.
//
// Public surface:
//   getPlaces(game) -> Places           shared per game (also game.places)
//   places.load() -> Promise<Places>    idempotent
//   places.list                         every entry {id,name,kind,lat,lon,x,z,yaw,city,rank,sub?,cat?,pop?,mx,mz}
//   places.byId : Map                   places.cities / districts / spots (kind place + landmark)
//   places.groups                       [{city, entries:[spot,...]}] destination list, biggest city first
//   places.areaAt(x, z) -> {name, kind, city} | null     nearest district, else nearest city
//   places.nearestSpot(x, z, maxDist) -> entry | null    nearest marker (uses the marker position mx,mz)
//   places.search(text, limit) -> entry[]
//   ensureMapUi(game)                   start sibling systems that are not registered (after boot)
//   readPose(game, out)                 player (or free camera) position / heading / speed
//   oncePerFrame(sys, game)             guard for systems that two owners might tick
import { dataUrl, fetchJSONOptional } from '../core/loader.js';

const DISTRICT_RADIUS = 2600; // a district label names the area this far around it
const CITY_ORDER = ['Vancouver', 'UBC', 'North Vancouver', 'West Vancouver', 'Burnaby', 'New Westminster', 'Richmond',
  'Delta', 'Surrey', 'White Rock', 'Langley', 'Coquitlam', 'Port Moody', 'Port Coquitlam', 'Anmore', 'Belcarra',
  'Pitt Meadows', 'Maple Ridge'];
const SIBLINGS = [['gps', './gps.js'], ['minimap', './minimap.js'], ['map', './screens/map.js']];

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, '');

class Places {
  constructor() {
    this.list = [];
    this.byId = new Map();
    this.cities = [];
    this.districts = [];
    this.spots = [];
    this.groups = [];
    this.loaded = false;
    this._loading = null;
  }

  load() {
    if (!this._loading) this._loading = this._load();
    return this._loading;
  }

  async _load() {
    const data = await fetchJSONOptional(dataUrl('places.json'), []);
    if (!Array.isArray(data) || !data.length) console.warn('[places] data/places.json missing or empty: no labels / destinations');
    const groups = new Map();
    for (const p of Array.isArray(data) ? data : []) {
      if (!p || typeof p.x !== 'number' || typeof p.z !== 'number' || !p.name) continue;
      p.mx ??= p.x; // marker / label position (the feature itself); x,z is the road point
      p.mz ??= p.z;
      p.rank ??= 4;
      p._n = norm(p.name + ' ' + (p.sub || '') + ' ' + (p.city || ''));
      this.list.push(p);
      this.byId.set(p.id, p);
      if (p.kind === 'city') this.cities.push(p);
      else if (p.kind === 'district') this.districts.push(p);
      else {
        this.spots.push(p);
        const c = p.city || 'Elsewhere';
        if (!groups.has(c)) groups.set(c, []);
        groups.get(c).push(p);
      }
    }
    const order = (c) => {
      const i = CITY_ORDER.indexOf(c);
      return i < 0 ? CITY_ORDER.length : i;
    };
    this.groups = [...groups.entries()]
      .map(([city, entries]) => ({ city, entries: entries.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)) }))
      .sort((a, b) => order(a.city) - order(b.city) || a.city.localeCompare(b.city));
    this.loaded = true;
    return this;
  }

  /** Name of the area around a world position: nearest district label, else nearest city. */
  areaAt(x, z) {
    let best = null;
    let bd = DISTRICT_RADIUS * DISTRICT_RADIUS;
    for (let i = 0; i < this.districts.length; i++) {
      const p = this.districts[i];
      const d = (p.mx - x) * (p.mx - x) + (p.mz - z) * (p.mz - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) {
      bd = Infinity;
      for (let i = 0; i < this.cities.length; i++) {
        const p = this.cities[i];
        if (p.rank > 2) continue; // hamlets do not name their surroundings
        const d = (p.mx - x) * (p.mx - x) + (p.mz - z) * (p.mz - z);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    }
    return best ? { name: best.name, kind: best.kind, city: best.city || best.name } : null;
  }

  nearestSpot(x, z, maxDist, list = this.spots) {
    let best = null;
    let bd = maxDist * maxDist;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const d = (p.mx - x) * (p.mx - x) + (p.mz - z) * (p.mz - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Destinations first, then cities, then districts; one entry per distinct name+city. */
  search(text, limit = 40) {
    const q = norm(text).trim();
    if (!q) return [];
    const words = q.split(/\s+/);
    const hits = [];
    const seen = new Set();
    for (const list of [this.spots, this.cities, this.districts]) {
      for (const p of list) {
        if (!words.every((w) => p._n.includes(w))) continue;
        const key = norm(p.name) + '|' + (p.city || '');
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push(p);
      }
    }
    const starts = (p) => (norm(p.name).startsWith(q) ? 0 : 1);
    hits.sort((a, b) => starts(a) - starts(b));
    return hits.slice(0, limit);
  }
}

const instances = new WeakMap();
export function getPlaces(game) {
  let p = instances.get(game);
  if (!p) {
    p = new Places();
    instances.set(game, p);
    game.places = p;
  }
  return p;
}

/**
 * The map UI is three systems (gps, minimap, map). Whoever is loaded first calls this from
 * init(): once boot has finished, the ones nobody registered are imported, registered and
 * initialised here, so the whole map UI works whichever of its modules a loader names.
 */
export function ensureMapUi(game) {
  if (game._mapUiEnsured) return;
  game._mapUiEnsured = true;
  const run = async () => {
    for (const [name, path] of SIBLINGS) {
      if (game.systems[name]) continue;
      try {
        const mod = await import(new URL(path, import.meta.url).href);
        if (game.systems[name]) continue;
        const sys = mod.create(game);
        game.register(name, sys);
        await sys.init?.(game);
      } catch (err) {
        console.error(`[mapui] could not start "${name}"`, err);
      }
    }
  };
  if (game.initialized) run();
  else game.events.once('booted', run);
}

/**
 * Where "you" are on the map: the player car, or the free camera when there is no car / the fly
 * camera is active. out = {x, z, yaw (compass rad), speed (m/s)}.
 */
export function readPose(game, out) {
  const v = game.player?.vehicle;
  if (v && v.pos && !game.flycam?.active) {
    out.x = v.pos.x;
    out.z = v.pos.z;
    out.yaw = v.yaw ?? 0;
    out.speed = Math.abs(v.speed ?? 0);
  } else {
    out.x = game.focus.x;
    out.z = game.focus.z;
    out.yaw = -game.camera.rotation.y;
    out.speed = Math.hypot(game.focusVel.x, game.focusVel.z);
  }
  return out;
}

/** True once per frame per system: guards against a system being ticked by two owners. */
export function oncePerFrame(sys, game) {
  if (sys._frame === game.time.frame) return false;
  sys._frame = game.time.frame;
  return true;
}
