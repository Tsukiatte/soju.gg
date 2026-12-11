// GPS navigation: destination -> route on the road graph -> guidance.
//
// System 'gps' (game.systems.gps, also game.gps):
//   gps.setDestination(x, z, {name}?)     gps.clear()
//   gps.active, gps.destination {x,z,name}, gps.version (bumps when the route changes)
//   gps.route { pts: Float32Array [x,z,...], cum: Float32Array, length, straight }   player -> destination
//   gps.progress (m along the route), gps.distance (m remaining), gps.eta (s), gps.nextTurn {dist, side}|null
// Event: 'gpsChanged' {active, x, z, name, length, straight}.
//
// Routes come from src/world/nav.js (loadNav() -> NavGraph.route, ARCHITECTURE 2.6); gps adds the
// geometry of the loaded road blocks between the route nodes. If that module cannot be imported the
// built-in NavLite below reads data/nav.bin itself (same A* on travel time). Without nav.bin the
// route is a straight dashed line, and it upgrades by itself as soon as routing works.
// In the world: a light pillar on the destination and chevrons floating over the next turns
// (stock MeshBasicMaterial with the shared fog). On screen: a small distance / ETA read-out
// that sits on top of the minimap.
import * as THREE from 'three';
import { ensureMapUi, oncePerFrame } from './places.js';
import { dirToYaw, wrapAngle, llToXZ } from '../core/geo.js';
import { fetchBin, dataUrl } from '../core/loader.js';

const ARRIVE_DIST = 30; // m to the destination that counts as "arrived"
const OFF_ROUTE_DIST = 75; // m away from the route line ...
const OFF_ROUTE_TIME = 2.0; // ... for this long triggers a new route
const REROUTE_MIN_INTERVAL = 3.0; // s between automatic re-routes
const NAV_RETRY_S = 25; // how often to look again for a missing routing module
const UPGRADE_RETRY_S = 6; // straight-line routes retry real routing this often ...
const UPGRADE_RETRY_MAX_S = 60; // ... backing off to this while the router keeps failing
const TRACK_HZ = 10; // route projection rate
const TURN_ANGLE = 0.56; // rad: heading change that counts as a turn (~32 deg)
const TURN_PROBE = 18; // m before/after a vertex used to measure the heading change
const TURN_MIN_GAP = 28; // m between two turn markers
const TURN_LOOKAHEAD = 900; // m ahead of the player that get chevrons
const MAX_CHEVRONS = 3;
const CHEVRON_HEIGHT = 6.2; // m above the road surface
const PILLAR_HEIGHT = 460;
const PILLAR_RADIUS = 3.4;
const CRUISE_SPEED = 13.5; // m/s assumed for the ETA (city driving incl. stops)
const READOUT_GAP = 0.07; // read-out position beside the minimap, in minimap widths ...
const READOUT_DROP = 0.04; // ... and heights below its top edge
const COLOR = 0x35d0ff; // route / waypoint colour shared with the minimap and the map screen
export const GPS_COLOR = '#35d0ff';

const CSS = `
.gps-readout{--g:var(--u,1px);position:fixed;left:24px;bottom:24px;z-index:6;pointer-events:none;display:none;
  font:italic 700 calc(var(--g)*15)/1 "Barlow Condensed","Oswald","Arial Narrow",Impact,sans-serif;
  letter-spacing:.04em;text-transform:uppercase;color:#fff;transform:skewX(-8deg);transform-origin:0 0;
  background:linear-gradient(180deg,rgba(18,32,64,.94),rgba(8,14,32,.94));border-left:calc(var(--g)*4) solid ${GPS_COLOR};
  padding:calc(var(--g)*6) calc(var(--g)*12) calc(var(--g)*6) calc(var(--g)*9);box-shadow:calc(var(--g)*3) calc(var(--g)*3) 0 rgba(0,0,0,.45);
  white-space:nowrap;max-width:calc(var(--g)*300)}
.gps-readout.on{display:block}
.gps-readout b{display:block;font-size:calc(var(--g)*12);color:${GPS_COLOR};overflow:hidden;text-overflow:ellipsis;margin-bottom:calc(var(--g)*3)}
.gps-readout i{font-style:normal;color:var(--accent,#ffc400);margin-left:calc(var(--g)*8)}
.gps-readout u{text-decoration:none;display:block;font-size:calc(var(--g)*12);margin-top:calc(var(--g)*3);color:#cfe3ff}
`;

const P = (x, z) => Object.assign([x, z], { x, z }); // works for nav APIs taking {x,z} or [x,z]

function fmtDist(m, units) {
  if (units === 'mph') {
    const mi = m / 1609.344;
    return mi < 0.19 ? Math.round((m * 3.28084) / 50) * 50 + ' ft' : mi.toFixed(mi < 10 ? 1 : 0) + ' mi';
  }
  return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(m < 9950 ? 1 : 0) + ' km';
}
function fmtTime(s) {
  const min = Math.max(1, Math.round(s / 60));
  return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0');
}
export { fmtDist, fmtTime };

// ---------------------------------------------------------------- built-in router
// Fallback for src/world/nav.js, used only when that module cannot be imported. Same file
// (data/nav.bin, ARCHITECTURE 2.6), same interface: route(), nearestNode(), nodeXZ().
const NAV_MAGIC = 0x56414e56; // 'VNAV', little endian
const NAV_HEADER_BYTES = 24;
const NAV_NODE_BYTES = 12; // i32 x, i32 z (1/8 m), i16 y, u16 flags
const NAV_EDGE_BYTES = 26; // u32 a, u32 b, u16 len (0.5 m), u8 cls, u8 kmh, u8 lanesF, u8 lanesB, u16 flags, u16 name, u32 id, u8 bx, u8 bz, u16 -
const NAV_ONEWAY = 1; // road flag bit 0: traffic runs A -> B only
const NAV_DEFAULT_KMH = 50;
const NAV_CELL = 256; // m: bucket size of the nearest-node grid
const NAV_SEARCH_RINGS = 16; // nearest node is searched up to this many buckets away (~4 km)
const START_EDGE_SNAP = 14; // m: the car counts as on a one-way edge within this of its centre line (and inside its width)
const PARTNER_SNAP = 45; // m: the opposing carriageway of a divided road is looked for this far from the goal
const LANE_DETOUR = 500; // m: extra length (over 1.5 x the straight line) at which finishing beside the goal is tried
const START_EDGE_TRIES = 5; // roads lying over / beside each other at the car: this many of the nearest are compared
const START_EDGE_DY = 3.5; // m: an edge this far above or below the car is another level (overpass, street over a tunnel)
const ALT_FIRST_VISITS = 6000; // graph nodes: finishing beside the goal is only tried when the first search was this cheap (~2 ms)
const ALT_MAX_VISITS = 9000; // ... and each of those searches gives up after this many nodes (~3 ms)
const NAV_END_SNAP = 60; // m: route ends are cut where the start / goal projects onto the first / last edge
const NAV_GEOM_TOL = 40; // m: loaded edge geometry must start this close to its node to be trusted

function heapPush(keys, vals, key, val) {
  let i = keys.length;
  keys.push(key);
  vals.push(val);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (keys[p] <= key) break;
    keys[i] = keys[p];
    vals[i] = vals[p];
    i = p;
  }
  keys[i] = key;
  vals[i] = val;
}
function heapPop(keys, vals) {
  const top = vals[0];
  const key = keys.pop();
  const val = vals.pop();
  const n = keys.length;
  if (n) {
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      keys[i] = keys[c];
      vals[i] = vals[c];
      i = c;
    }
    keys[i] = key;
    vals[i] = val;
  }
  return top;
}

/** Closest point of the polyline points [i0..i1] (flat [x,z,...]) to (px,pz): {seg, x, z, d}. */
function closestOnPolyline(pts, i0, i1, px, pz) {
  const best = { seg: i0, x: pts[2 * i0], z: pts[2 * i0 + 1], d: Infinity };
  for (let i = i0; i < i1; i++) {
    const ax = pts[2 * i];
    const az = pts[2 * i + 1];
    const dx = pts[2 * i + 2] - ax;
    const dz = pts[2 * i + 3] - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(ax + dx * t - px, az + dz * t - pz);
    if (d < best.d) {
      best.seg = i;
      best.x = ax + dx * t;
      best.z = az + dz * t;
      best.d = d;
    }
  }
  return best;
}

/**
 * Polyline [x,z,...] of a node path. Every edge whose road block is loaded right now contributes
 * its real geometry (world.roads.edges, Edge.pts = [x,y,z,...] from A to B), the others a chord;
 * the two ends are cut where the start / goal project onto the first / last edge.
 * edgeId(i): block-file id of the edge nodes[i] -> nodes[i+1]; forward(i): travelled from A to B.
 */
function pathPolyline(loaded, nodes, nx, nz, edgeId, forward, fx, fz, tx, tz) {
  const pts = [nx[nodes[0]], nz[nodes[0]]];
  let firstEnd = 0; // index of the last point of the first edge
  let lastStart = 0; // index of the first point of the last edge
  for (let i = 0; i + 1 < nodes.length; i++) {
    const u = nodes[i];
    const v = nodes[i + 1];
    lastStart = pts.length / 2 - 1;
    const p = loaded?.get?.(edgeId(i))?.pts;
    const n = p ? Math.floor(p.length / 3) : 0;
    const fwd = forward(i);
    const h = fwd ? 0 : n - 1; // point at node u
    const t = fwd ? n - 1 : 0; // point at node v
    if (n >= 2 && Math.hypot(p[3 * h] - nx[u], p[3 * h + 2] - nz[u]) < NAV_GEOM_TOL &&
      Math.hypot(p[3 * t] - nx[v], p[3 * t + 2] - nz[v]) < NAV_GEOM_TOL) {
      for (let j = 1; j < n - 1; j++) {
        const q = fwd ? j : n - 1 - j;
        pts.push(p[3 * q], p[3 * q + 2]);
      }
    }
    pts.push(nx[v], nz[v]);
    if (i === 0) firstEnd = pts.length / 2 - 1;
  }
  if (nodes.length < 2) return pts;
  let out = pts;
  const tail = closestOnPolyline(pts, lastStart, pts.length / 2 - 1, tx, tz);
  if (tail.d < NAV_END_SNAP) out = [...pts.slice(0, 2 * tail.seg + 2), tail.x, tail.z];
  const head = closestOnPolyline(out, 0, Math.min(firstEnd, out.length / 2 - 1), fx, fz);
  if (head.d < NAV_END_SNAP) out = [head.x, head.z, ...out.slice(2 * head.seg + 2)];
  return out;
}

class NavLite {
  static async load(game) {
    return new NavLite(await fetchBin(dataUrl('nav.bin')), game);
  }

  constructor(buf, game) {
    const dv = new DataView(buf);
    if (buf.byteLength < NAV_HEADER_BYTES || dv.getUint32(0, true) !== NAV_MAGIC) throw new Error('nav.bin: not a VNAV file');
    const n = dv.getUint32(8, true);
    const m = dv.getUint32(12, true);
    let o = NAV_HEADER_BYTES + dv.getUint32(20, true);
    if (o + n * NAV_NODE_BYTES + m * NAV_EDGE_BYTES > buf.byteLength) throw new Error('nav.bin: truncated');
    this.game = game;
    this.builtin = true;
    this.nodeCount = n;
    this.edgeCount = m;
    const x = (this.x = new Float32Array(n));
    const z = (this.z = new Float32Array(n));
    for (let i = 0; i < n; i++, o += NAV_NODE_BYTES) {
      x[i] = dv.getInt32(o, true) / 8;
      z[i] = dv.getInt32(o + 4, true) / 8;
    }
    const a = (this.a = new Uint32Array(m));
    const b = (this.b = new Uint32Array(m));
    const len = (this.len = new Float32Array(m));
    const cost = (this.cost = new Float32Array(m)); // seconds at the speed limit
    const id = (this.id = new Uint32Array(m)); // edge id of the road block files
    const oneway = new Uint8Array(m);
    const start = (this.start = new Uint32Array(n + 1)); // CSR: arcs leaving node i are start[i]..start[i+1]
    let vmax = NAV_DEFAULT_KMH;
    // union-find over the undirected graph, to keep start and goal on the main network
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (i) => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (let e = 0; e < m; e++, o += NAV_EDGE_BYTES) {
      const na = dv.getUint32(o, true);
      const nb = dv.getUint32(o + 4, true);
      // bit 0 of the record's reserved field = closed to routing (counterflow crossovers, see src/world/nav.js)
      if (na >= n || nb >= n || na === nb || (NAV_EDGE_BYTES >= 26 && dv.getUint16(o + 24, true) & 1)) {
        a[e] = b[e] = 0; // unusable record: never entered into the arc lists
        cost[e] = -1;
        continue;
      }
      a[e] = na;
      b[e] = nb;
      len[e] = dv.getUint16(o + 8, true) * 0.5;
      const kmh = dv.getUint8(o + 11) || NAV_DEFAULT_KMH;
      if (kmh > vmax) vmax = kmh;
      cost[e] = len[e] / (kmh / 3.6);
      oneway[e] = dv.getUint16(o + 14, true) & NAV_ONEWAY;
      id[e] = dv.getUint32(o + 18, true);
      start[na + 1]++;
      if (!oneway[e]) start[nb + 1]++;
      parent[find(na)] = find(nb);
    }
    this.vmax = vmax / 3.6;
    for (let i = 0; i < n; i++) start[i + 1] += start[i];
    const arcs = start[n];
    const arcTo = (this.arcTo = new Uint32Array(arcs));
    const arcEdge = (this.arcEdge = new Uint32Array(arcs));
    const fill = start.slice(0, n);
    for (let e = 0; e < m; e++) {
      if (cost[e] < 0) continue;
      let k = fill[a[e]]++;
      arcTo[k] = b[e];
      arcEdge[k] = e;
      if (!oneway[e]) {
        k = fill[b[e]]++;
        arcTo[k] = a[e];
        arcEdge[k] = e;
      }
    }
    // biggest connected component = the main network
    const size = new Uint32Array(n);
    let main = 0;
    for (let i = 0; i < n; i++) if (++size[find(i)] > size[main]) main = find(i);
    this.cells = new Map(); // bucket key -> node indices of the main network
    for (let i = 0; i < n; i++) {
      if (find(i) !== main) continue;
      const key = this._cell(x[i], z[i]);
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    }
    this._g = new Float32Array(n);
    this._via = new Int32Array(n);
    this._closed = new Uint8Array(n);
  }

  _cell(x, z) {
    return Math.floor(x / NAV_CELL) * 4096 + Math.floor(z / NAV_CELL);
  }

  /** Index of the nearest node of the main road network, or -1. */
  nearestNode(px, pz) {
    const cx = Math.floor(px / NAV_CELL);
    const cz = Math.floor(pz / NAV_CELL);
    let best = -1;
    let bd = Infinity;
    for (let r = 0; r <= NAV_SEARCH_RINGS; r++) {
      if (best >= 0 && bd <= (r - 1) * NAV_CELL) break; // nothing closer can be further out
      for (let ix = cx - r; ix <= cx + r; ix++) {
        for (let iz = cz - r; iz <= cz + r; iz++) {
          if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) !== r) continue; // ring only
          const list = this.cells.get(ix * 4096 + iz);
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const d = Math.hypot(this.x[list[k]] - px, this.z[list[k]] - pz);
            if (d < bd) {
              bd = d;
              best = list[k];
            }
          }
        }
      }
    }
    return best;
  }

  nodeXZ(i) {
    return { x: this.x[i], z: this.z[i] };
  }

  /** Fastest route between two world points: {nodes, length, time, points:[x,z,...]} or null. */
  route(from, to) {
    const fx = from.x ?? from[0];
    const fz = from.z ?? from[1];
    const tx = to.x ?? to[0];
    const tz = to.z ?? to[1];
    const s = this.nearestNode(fx, fz);
    const t = this.nearestNode(tx, tz);
    if (s < 0 || t < 0) return null;
    const { x, z, start, arcTo, arcEdge, cost, a, b } = this;
    const g = this._g.fill(Infinity);
    const via = this._via.fill(-1);
    const closed = this._closed.fill(0);
    const keys = [];
    const vals = [];
    const inv = 1 / this.vmax;
    g[s] = 0;
    heapPush(keys, vals, 0, s);
    while (keys.length) {
      const u = heapPop(keys, vals);
      if (closed[u]) continue;
      closed[u] = 1;
      if (u === t) break;
      for (let k = start[u]; k < start[u + 1]; k++) {
        const v = arcTo[k];
        if (closed[v]) continue;
        const ng = g[u] + cost[arcEdge[k]];
        if (ng < g[v]) {
          g[v] = ng;
          via[v] = k;
          heapPush(keys, vals, ng + Math.hypot(x[v] - x[t], z[v] - z[t]) * inv, v);
        }
      }
    }
    if (!closed[t]) return null;
    const arcs = [];
    for (let v = t; v !== s; ) {
      const k = via[v];
      arcs.push(k);
      const e = arcEdge[k];
      v = a[e] === v ? b[e] : a[e];
    }
    arcs.reverse();

    const nodes = [s];
    const path = []; // edge index per step
    let length = 0;
    for (let i = 0; i < arcs.length; i++) {
      path.push(arcEdge[arcs[i]]);
      nodes.push(arcTo[arcs[i]]);
      length += this.len[arcEdge[arcs[i]]];
    }
    const out = pathPolyline(this.game.world?.roads?.edges, nodes, x, z,
      (i) => this.id[path[i]], (i) => a[path[i]] === nodes[i], fx, fz, tx, tz);
    return { nodes, length, time: g[t], points: out };
  }
}

class Gps {
  constructor(game) {
    this.game = game;
    this.name = 'gps';
    this.destination = null;
    this.route = null;
    this.version = 0;
    this.progress = 0;
    this.distance = 0;
    this.eta = 0;
    this.nextTurn = null;
    this.nav = null;
    this._turns = [];
    this._seg = 0;
    this._offDist = 0;
    this._offTime = 0;
    this._sinceRoute = 0;
    this._navTimer = 0;
    this._retryS = UPGRADE_RETRY_S;
    this._trackTimer = 0;
    this._uiTimer = 0;
    this._shownTurns = '';
    this._initPromise = null;
    this._warned = false;
    this._t = 0;
  }

  get active() {
    return !!this.destination;
  }

  init() {
    if (!this._initPromise) this._initPromise = this._init();
    return this._initPromise;
  }

  async _init() {
    const game = this.game;
    game.gps = this;
    ensureMapUi(game);
    this._buildMeshes();
    this._buildReadout();
    this._offTeleport = game.events.on('teleport', () => {
      if (this.destination) this._reroute(); // new start point
    });
    await this._findNav();
    // deep link: ?dest=lat,lon sets a waypoint on start
    const dest = game.params.get('dest');
    if (dest) {
      const [lat, lon] = dest.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const o = llToXZ(lon, lat);
        this.setDestination(o.x, o.z, { name: 'Waypoint' });
      }
    }
  }

  // ---------------------------------------------------------------- routing
  async _findNav() {
    const g = this.game;
    const direct = g.world?.nav ?? g.systems.nav ?? g.world?.roads?.nav ?? g.nav;
    if (direct && typeof direct.route === 'function') {
      this.nav = direct;
      return;
    }
    try {
      const mod = await import(new URL('../world/nav.js', import.meta.url).href);
      let nav = null;
      if (typeof mod.loadNav === 'function') nav = await mod.loadNav(); // -> NavGraph (ARCHITECTURE 2.6)
      if (!nav || typeof nav.route !== 'function') nav = mod.nav ?? mod.default ?? null;
      if (nav && typeof nav.route === 'function') this.nav = nav;
    } catch {
      /* no routing module (yet): the built-in router below takes over */
    }
    if (this.nav) return;
    try {
      this.nav = await NavLite.load(g);
    } catch {
      /* data/nav.bin not there yet either: straight lines for now */
    }
  }

  _pos() {
    return this.game.player?.vehicle?.pos ?? this.game.focus;
  }

  /**
   * On a one-way road the graph node nearest to a point is often one of the other carriageway or of a side
   * road, and a route from or to there has a long loop in it. So a route end that lies on a one-way edge
   * uses that edge: it starts at the edge's far end and finishes over the edge from its near end.
   * Returns a route that includes those edges, or null (neither end on a loaded one-way edge).
   */
  _routeFromLane(nav, gr, from, to) {
    const roads = this.game.world?.roads;
    if (nav.builtin || !roads?.nearest || !gr.edgeId || !gr.edgeA || !gr.edgeB || !gr.nodeX || !gr.nodeZ) return null;
    if (!this._roadToNav) {
      const m = (this._roadToNav = new Map());
      for (let i = 0; i < gr.edgeId.length; i++) if (!(gr.edgeClosed && gr.edgeClosed[i])) m.set(gr.edgeId[i], i);
    }
    const map = this._roadToNav;
    // The car's own road is not always the nearest centre line: a ramp under an overpass, a tunnel under a street and
    // a slip road beside a motorway all lie within reach. Of the roads whose ribbon the car stands in, at its own
    // height, the one it sits deepest in wins; a one-way pointing against the car's heading only when nothing else.
    const veh = this.game.player?.vehicle;
    const own = veh && from === veh.pos && Number.isFinite(veh.pos.y) ? veh : null;
    const onLane = (q, car) => {
      let hit = null;
      if (car) {
        const seen = [];
        let bestScore = Infinity;
        for (let i = 0; i < START_EDGE_TRIES; i++) {
          const h = roads.nearest(q.x, q.z, START_EDGE_SNAP, (e) => map.has(e.id) && !seen.includes(e.id));
          if (!h) break;
          seen.push(h.edge.id);
          const half = h.edge.width * 0.5;
          if (h.dist > half + 2 || Math.abs(h.y - car.pos.y) > START_EDGE_DY) continue;
          let score = h.dist / Math.max(half, 1);
          if (h.edge.flags & 1 && Number.isFinite(car.yaw) && Math.cos(h.yaw - car.yaw) < 0) score += 2;
          if (score < bestScore) {
            bestScore = score;
            hit = h;
          }
        }
      } else hit = roads.nearest(q.x, q.z, START_EDGE_SNAP, (e) => map.has(e.id));
      if (!hit || !(hit.edge.flags & 1) || hit.dist > hit.edge.width * 0.5 + 2) return null;
      const k = map.get(hit.edge.id);
      const a = gr.edgeA[k], b = gr.edgeB[k];
      const p = hit.edge.pts, n = Math.floor(p.length / 3);
      if (n < 2 || Math.hypot(p[0] - gr.nodeX[a], p[2] - gr.nodeZ[a]) > NAV_GEOM_TOL ||
        Math.hypot(p[3 * n - 3] - gr.nodeX[b], p[3 * n - 1] - gr.nodeZ[b]) > NAV_GEOM_TOL) return null;
      return { k, a, b, t: hit.t, yaw: hit.yaw };
    };
    const s = onLane(from, own), d = onLane(to, null);
    if (!s && !d) return null;
    if (s && d && s.k === d.k && d.t >= s.t) {
      return { nodes: [s.a, s.b], edges: [s.k], points: [gr.nodeX[s.a], gr.nodeZ[s.a], gr.nodeX[s.b], gr.nodeZ[s.b]] };
    }
    const build = (dd, opts) => {
      const r = nav.route(s ? s.b : P(from.x, from.z), dd ? dd.a : P(to.x, to.z), opts);
      if (!r || r.then || !r.nodes || !r.edges || !r.points || r.edges.length !== r.nodes.length - 1) return null;
      const nodes = [...r.nodes], edges = [...r.edges];
      if (s) {
        nodes.unshift(s.a);
        edges.unshift(s.k);
      }
      if (dd) {
        nodes.push(dd.b);
        edges.push(dd.k);
      }
      return { ...r, nodes, edges };
    };
    let best = build(d);
    // a goal dropped on one carriageway of a divided road is as good as reached on the other one: when the
    // exact carriageway costs a long way round, finish beside the goal instead
    // (two more searches in the frame of the re-route: only after a cheap first one, and each of them bounded)
    const crow = Math.hypot(to.x - from.x, to.z - from.z);
    const cheap = !(gr.lastVisited > ALT_FIRST_VISITS);
    const alt1 = { maxVisited: ALT_MAX_VISITS };
    if (d && cheap && (!best || best.length > 1.5 * crow + LANE_DETOUR)) {
      const ux = Math.sin(d.yaw), uz = -Math.cos(d.yaw);
      const other = roads.nearest(to.x, to.z, PARTNER_SNAP, (e) => {
        if (!(e.flags & 1) || !map.has(e.id) || map.get(e.id) === d.k) return false;
        const q = e.pts, m = Math.floor(q.length / 3);
        const ex = q[3 * m - 3] - q[0], ez = q[3 * m - 1] - q[2];
        return ex * ux + ez * uz < -0.7 * Math.hypot(ex, ez);
      });
      if (other) {
        const k = map.get(other.edge.id);
        const alt = build({ k, a: gr.edgeA[k], b: gr.edgeB[k] }, alt1);
        if (alt && (!best || alt.length < best.length)) best = alt;
      }
      const plain = build(null, alt1);
      if (plain && (!best || plain.length + LANE_DETOUR < best.length)) best = plain;
    } else if (d && !best) best = build(null, alt1); // the goal's carriageway cannot be reached: its nearest node, if that is near
    return best;
  }

  /** Ask the router; returns a flat [x,z,...] array or null. */
  _navPoints(from, to) {
    const nav = this.nav;
    if (!nav) return null;
    try {
      const gr = nav.graph ?? nav;
      const r = this._routeFromLane(nav, gr, from, to) || nav.route(P(from.x, from.z), P(to.x, to.z));
      let pts = r && !r.then ? r.points : null;
      if (!pts || pts.length < 2) return null;
      // src/world/nav.js answers with node positions only: put the loaded road geometry in between
      const { nodes, edges } = r;
      if (!nav.builtin && nodes && edges && edges.length === nodes.length - 1 && gr.edgeId && gr.edgeA && gr.nodeX && gr.nodeZ) {
        return pathPolyline(this.game.world?.roads?.edges, nodes, gr.nodeX, gr.nodeZ,
          (i) => gr.edgeId[edges[i]], (i) => gr.edgeA[edges[i]] === nodes[i], from.x, from.z, to.x, to.z);
      }
      if (Array.isArray(pts[0]) || ArrayBuffer.isView(pts[0])) pts = pts.flatMap((p) => [p[0], p[p.length - 1]]);
      return pts.length >= 4 ? pts : null;
    } catch (err) {
      if (!this._warned) console.warn('[gps] nav.route failed, using a straight line', err);
      this._warned = true;
      return null;
    }
  }

  _reroute() {
    const d = this.destination;
    if (!d) return;
    const from = this._pos();
    const nav = this._navPoints(from, d);
    const flat = [from.x, from.z];
    if (nav) for (let i = 0; i < nav.length; i += 2) flat.push(nav[i], nav[i + 1]);
    flat.push(d.x, d.z);
    // drop repeated points
    const pts = [];
    for (let i = 0; i < flat.length; i += 2) {
      const n = pts.length;
      if (n && Math.hypot(flat[i] - pts[n - 2], flat[i + 1] - pts[n - 1]) < 0.5) continue;
      pts.push(flat[i], flat[i + 1]);
    }
    if (pts.length < 4) pts.push(d.x, d.z + 0.6);
    const n = pts.length / 2;
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    this.route = { pts: new Float32Array(pts), cum, length: cum[n - 1], straight: !nav };
    this._seg = 0;
    this._offTime = 0;
    this._sinceRoute = 0;
    // a router that is there but finds no way is asked again less and less often
    this._retryS = nav || !this.nav ? UPGRADE_RETRY_S : Math.min(UPGRADE_RETRY_MAX_S, this._retryS * 2);
    this._turns = nav ? this._findTurns(this.route) : [];
    this._shownTurns = '';
    this._track(true);
    this.version++;
    this.game.events.emit('gpsChanged', { active: true, x: d.x, z: d.z, name: d.name, length: this.route.length, straight: !nav });
  }

  setDestination(x, z, opts = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.destination = { x, z, name: opts.name || 'Waypoint' };
    this._retryS = UPGRADE_RETRY_S;
    this._reroute();
    const y = this.game.world.heightAt(x, z);
    this.pillar.position.set(x, Math.max(y, 0), z);
    this.pillar.updateMatrix();
    this.ring.position.set(x, Math.max(y, 0) + 0.6, z);
  }

  clear() {
    if (!this.destination) return;
    this.destination = null;
    this.route = null;
    this.nextTurn = null;
    this._turns = [];
    this.version++;
    this.game.events.emit('gpsChanged', { active: false });
  }

  _pointAt(route, s, out) {
    const { pts, cum } = route;
    const n = cum.length;
    s = Math.max(0, Math.min(route.length, s));
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const l = cum[i] - cum[i - 1];
    const t = l > 0 ? (s - cum[i - 1]) / l : 0;
    out.x = pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * t;
    out.z = pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * t;
    return out;
  }

  /** Vertices where the route changes heading sharply: [{s, x, z, yawOut, side}] */
  _findTurns(route) {
    const { pts, cum } = route;
    const n = cum.length;
    const a = { x: 0, z: 0 };
    const b = { x: 0, z: 0 };
    const turns = [];
    for (let i = 1; i < n - 1; i++) {
      const s = cum[i];
      if (s < 12 || route.length - s < 12) continue;
      const x = pts[2 * i];
      const z = pts[2 * i + 1];
      this._pointAt(route, s - TURN_PROBE, a);
      this._pointAt(route, s + TURN_PROBE, b);
      const yawIn = dirToYaw(x - a.x, z - a.z);
      const yawOut = dirToYaw(b.x - x, b.z - z);
      const turn = wrapAngle(yawOut - yawIn);
      if (Math.abs(turn) < TURN_ANGLE) continue;
      const t = { s, x, z, yawOut, turn, side: turn > 0 ? 'right' : 'left' };
      const last = turns[turns.length - 1];
      if (last && s - last.s < TURN_MIN_GAP) {
        if (Math.abs(turn) > Math.abs(last.turn)) turns[turns.length - 1] = t;
      } else turns.push(t);
    }
    return turns;
  }

  /** Project the player onto the route (window search around the last segment). */
  _track(full) {
    const r = this.route;
    if (!r) return;
    const p = this._pos();
    const { pts, cum } = r;
    const last = cum.length - 2;
    const i0 = full ? 0 : Math.max(0, this._seg - 4);
    const i1 = full ? last : Math.min(last, this._seg + 80);
    let best = Infinity;
    let bi = this._seg;
    let bt = 0;
    for (let i = i0; i <= i1; i++) {
      const ax = pts[2 * i];
      const az = pts[2 * i + 1];
      const dx = pts[2 * i + 2] - ax;
      const dz = pts[2 * i + 3] - az;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((p.x - ax) * dx + (p.z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - p.x;
      const ez = az + dz * t - p.z;
      const d = ex * ex + ez * ez;
      if (d < best) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    this._seg = bi;
    this._offDist = Math.sqrt(best);
    this.progress = cum[bi] + (cum[bi + 1] - cum[bi]) * bt;
    this.distance = Math.max(0, r.length - this.progress);
    const v = Math.abs(this.game.player?.vehicle?.speed ?? 0);
    this.eta = this.distance / Math.max(CRUISE_SPEED, v * 0.85);
    this.nextTurn = null;
    for (let i = 0; i < this._turns.length; i++) {
      const t = this._turns[i];
      if (t.s > this.progress + 4) {
        this.nextTurn = { dist: t.s - this.progress, side: t.side };
        break;
      }
    }
  }

  // ---------------------------------------------------------------- visuals
  _buildMeshes() {
    const group = new THREE.Group();
    group.name = 'gps';
    group.visible = false;
    const col = new THREE.Color(COLOR);

    // light pillar: open cylinder, vertex alpha fading upwards
    const cyl = new THREE.CylinderGeometry(PILLAR_RADIUS * 0.55, PILLAR_RADIUS, PILLAR_HEIGHT, 10, 3, true);
    cyl.translate(0, PILLAR_HEIGHT / 2, 0);
    const pos = cyl.attributes.position;
    const rgba = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const k = 1 - pos.getY(i) / PILLAR_HEIGHT;
      rgba.set([col.r, col.g, col.b, 0.08 + 0.62 * k * k], i * 4);
    }
    cyl.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    this.pillarMat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
    });
    this.pillar = new THREE.Mesh(cyl, this.pillarMat);
    this.pillar.matrixAutoUpdate = false;
    this.pillar.renderOrder = 20;
    group.add(this.pillar);

    // pulsing ground ring
    const ringGeo = new THREE.RingGeometry(5.5, 7.5, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: COLOR, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: true,
    });
    this.ring = new THREE.Mesh(ringGeo, this.ringMat);
    this.ring.renderOrder = 20;
    group.add(this.ring);

    // double chevron ">>" in the local XY plane, pointing +X
    const one = [-1.0, 1.4, 0.1, 1.4, 1.3, 0, 0.1, -1.4, -1.0, -1.4, 0.2, 0];
    const tri = [0, 1, 5, 1, 2, 5, 5, 2, 3, 5, 3, 4];
    const verts = [];
    for (const off of [-0.85, 0.85]) {
      for (const i of tri) verts.push((one[i * 2] + off) * 1.25, one[i * 2 + 1] * 1.25, 0);
    }
    const chevGeo = new THREE.BufferGeometry();
    chevGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    chevGeo.computeBoundingSphere();
    this.chevMat = new THREE.MeshBasicMaterial({ color: 0xffc400, side: THREE.DoubleSide, fog: true });
    this.chevrons = [];
    for (let i = 0; i < MAX_CHEVRONS; i++) {
      const m = new THREE.Mesh(chevGeo, this.chevMat);
      m.visible = false;
      m.userData.baseY = 0;
      group.add(m);
      this.chevrons.push(m);
    }
    this.group = group;
    this.game.scene.add(group);
  }

  _buildReadout() {
    if (!document.getElementById('gps-style')) {
      const st = document.createElement('style');
      st.id = 'gps-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'gps-readout';
    el.innerHTML = '<b></b><span></span><i></i><u></u>';
    (document.getElementById('ui') || document.body).appendChild(el);
    this.readout = el;
    this._rName = el.children[0];
    this._rDist = el.children[1];
    this._rEta = el.children[2];
    this._rTurn = el.children[3];
  }

  _placeChevrons() {
    const ahead = [];
    for (let i = 0; i < this._turns.length && ahead.length < MAX_CHEVRONS; i++) {
      const t = this._turns[i];
      if (t.s > this.progress + 6 && t.s < this.progress + TURN_LOOKAHEAD) ahead.push(t);
    }
    const key = ahead.map((t) => t.s | 0).join(',');
    if (key === this._shownTurns) return;
    this._shownTurns = key;
    const world = this.game.world;
    for (let i = 0; i < MAX_CHEVRONS; i++) {
      const m = this.chevrons[i];
      const t = ahead[i];
      m.visible = !!t;
      if (!t) continue;
      const road = world.nearestRoad(t.x, t.z, 25);
      const y = road ? road.y : world.heightAt(t.x, t.z);
      m.userData.baseY = y + CHEVRON_HEIGHT;
      m.position.set(t.x, m.userData.baseY, t.z);
      m.rotation.y = -(t.yawOut - Math.PI / 2); // local +X along the exit direction
    }
  }

  _updateReadout() {
    const el = this.readout;
    const g = this.game;
    const show = this.active && g.params.get('ui') !== '0' && (g.mode === 'roam' || g.mode === 'race') &&
      !g.systems.ui?.current && g.settings.get('showMinimap') !== false;
    el.classList.toggle('on', !!show);
    if (!show) return;
    const units = g.settings.get('units');
    this._rName.textContent = this.destination.name;
    this._rDist.textContent = fmtDist(this.distance, units);
    this._rEta.textContent = fmtTime(this.eta);
    const nt = this.nextTurn;
    this._rTurn.textContent = nt ? `${nt.side} in ${fmtDist(nt.dist, units)}` : '';
    // sit beside the minimap wherever the HUD put it (the street name lives above the minimap)
    const mm = document.querySelector('.mm-wrap');
    const r = mm && mm.offsetParent !== null ? mm.getBoundingClientRect() : null;
    if (r && r.width > 0) {
      el.style.left = Math.round(r.right + r.width * READOUT_GAP) + 'px';
      el.style.top = Math.round(r.top + r.height * READOUT_DROP) + 'px';
      el.style.bottom = 'auto';
    } else {
      el.style.left = '24px';
      el.style.top = 'auto';
      el.style.bottom = '24px';
    }
  }

  update(dt) {
    if (!oncePerFrame(this, this.game)) return;
    const g = this.game;
    this._t += dt;
    if (!this.nav) {
      this._navTimer += dt;
      if (this._navTimer > NAV_RETRY_S) {
        this._navTimer = 0;
        this._findNav();
      }
    }
    this._uiTimer += dt;
    const visible = this.active && g.mode !== 'menu' && g.mode !== 'garage';
    this.group.visible = visible;
    if (!this.active) {
      if (this._uiTimer > 0.5) {
        this._uiTimer = 0;
        this._updateReadout();
      }
      return;
    }

    this._trackTimer += dt;
    this._sinceRoute += dt;
    if (this._trackTimer >= 1 / TRACK_HZ) {
      const step = this._trackTimer;
      this._trackTimer = 0;
      this._track(this._offDist > 200);
      const d = this.destination;
      const p = this._pos();
      if (Math.hypot(p.x - d.x, p.z - d.z) < ARRIVE_DIST && !g.paused) {
        g.events.emit('toast', { text: `Arrived: ${d.name}`, kind: 'good', ms: 3500 });
        g.events.emit('uiSound', { id: 'select' });
        this.clear();
        this._updateReadout();
        return;
      }
      // strayed from the line, or still on a straight line while routing has become available
      this._offTime = this._offDist > OFF_ROUTE_DIST ? this._offTime + step : 0;
      const stray = !this.route.straight && this._offTime > OFF_ROUTE_TIME && this._sinceRoute > REROUTE_MIN_INTERVAL;
      const upgrade = this.route.straight && this.nav && this._sinceRoute > this._retryS;
      if (stray || upgrade) this._reroute();
      this._placeChevrons();
    }
    if (this._uiTimer > 0.25) {
      this._uiTimer = 0;
      this._updateReadout();
    }

    // animation: pulse the ring and the pillar, bob the chevrons
    const t = this._t;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    this.ring.scale.setScalar(1 + 0.35 * pulse);
    this.ringMat.opacity = 0.85 - 0.5 * pulse;
    this.pillarMat.opacity = 0.8 + 0.2 * Math.sin(t * 2.1);
    for (let i = 0; i < this.chevrons.length; i++) {
      const m = this.chevrons[i];
      if (m.visible) m.position.y = m.userData.baseY + 0.35 * Math.sin(t * 4 + i);
    }
  }

  stats() {
    return {
      active: this.active, routed: !!this.route && !this.route.straight,
      nav: this.nav ? (this.nav.builtin ? 'builtin' : 'nav.js') : false, dist: Math.round(this.distance),
    };
  }

  dispose() {
    this._offTeleport?.();
    this.readout?.remove();
    if (this.group) {
      this.game.scene.remove(this.group);
      this.pillar.geometry.dispose();
      this.ring.geometry.dispose();
      this.chevrons[0].geometry.dispose();
      this.pillarMat.dispose();
      this.ringMat.dispose();
      this.chevMat.dispose();
    }
  }
}

const instances = new WeakMap();
export function create(game) {
  let g = instances.get(game);
  if (!g) {
    g = new Gps(game);
    instances.set(game, g);
  }
  return g;
}
