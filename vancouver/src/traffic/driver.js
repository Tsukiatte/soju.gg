// Traffic simulation core: kinematic cars on lane centre lines of the road graph.
// Pure ES module (no three, no DOM) so tools/test_traffic.mjs can run it in Node.
//
//   new TrafficSim({ roads, vec3, clock, world?, seed? })
//     roads   road graph API of ARCHITECTURE 3.3 (edges, edgesAt, sample, laneOffset)
//     vec3    () => {x,y,z} factory (THREE.Vector3 in the browser) for car.pos / car.vel
//     clock   () => seconds, the shared signal clock (signalClock(game))
//     world   optional { obstacles(minX,minZ,maxX,maxZ,out)->n, ground(x,z,yRef,out) } for crashed cars
//   sim.vehicles            active cars (this array is traffic.vehicles and sits in world.dynamic)
//   sim.foreign             host-filled list of other dynamic items (player, racers, remote players)
//   sim.add(opts) -> car|null    sim.remove(car)    sim.clear()    sim.step(dt)
//   sim.hit(car, impulse, point, by)     collision entry point (car.onHit calls it)
//   sim.invalidate()        forget cached junction topology (call when road blocks load/unload)
//   sim.onHorn(car, kind)   sim.onCrash(car, by)     optional callbacks
//   obbOverlap(a, b)        2D box overlap of two cars (tests, pile-ups)
//
// Model: Intelligent Driver Model for car following, MOBIL-style lane changes, smooth cubic turns
// through junction zones (the edge trim distances), signals per contract A, stop / yield gap
// acceptance and a per-quadrant junction occupancy so crossing streams never share a junction.
// Other dynamic objects and crashed cars are projected onto the lanes and followed like leaders.
import { signalState, nodeAxisHeading, edgeHeadingFromNode, CYCLE, GREEN } from '../world/signals.js';
import { swimViolations, levelSpeedFactor, SQUEEZE_GAP, SQUEEZE_EDGE } from './swim.js';

const SQUEEZE_ALONG = 3; // m: cars count as "alongside" while their bodies overlap lengthwise plus this
const SQUEEZE_NEAR2 = 260 * 260; // squeeze yield / swimmable hold only matter this close to the player
const SWIM_NEAR2 = 450 * 450; // swimmable hold: the player closes at ~20 m/s, walls must be gone before he arrives
const SWIM_LOOK = 1.5; // s: swimmable hold looks this far ahead at the relative motion
const SWIM_PRED = 3; // s: controller predicts walls / squeeze pairs this far ahead at the current speeds
const SWIM_MARGIN = 4; // m added to the wall window for the prediction
const SWIM_CAP_DV = 2.5; // m/s: a yielding car runs this much slower than the car it yields to
const SWIM_CAP_TICKS = 30; // ticks a yield lasts after the last time it was needed
const SWIM_DESIGN_V = 40; // m/s: player speed the controller plans for (at least)
const SWIM_GAIN = 6; // m/s: what the player can gain in SWIM_PRED s at highway speed (planned for on top of focusV)
const SWIM_FLOOR = 0.42; // yields and holds never go below this fraction of the car's desired speed
const SWIM_JOIN = 80; // m: cars this close to the end of the edge before count on the next edge (opening across a join)
export const SWIM_JUNCTION = 40; // m: the guarantee covers carriageway more than this far from both edge ends
const DIAG_NEAR2 = 150 * 150; // diagnostics radius around the player

const PI = Math.PI;
const TAU = PI * 2;
const HALF_PI = PI / 2;

const F_ONEWAY = 1;
const F_ROUNDABOUT = 1 << 4;
const F_NOTRAFFIC = 1 << 6;
const F_DEADEND_A = 1 << 9;
const F_DEADEND_B = 1 << 10;
const F_SIGNAL_A = 1 << 13;
const F_SIGNAL_B = 1 << 14;
const SHARED_GREEN_MIN = 6; // s per cycle: the least common green for which a car waits for the light behind a short link too
const X_STOP_A = 1 << 5;
const X_STOP_B = 1 << 6;

export const MAX_CARS = 112; // pool size: local cars + remote ghosts
const B_MAX = 8.5; // emergency braking (m/s^2)
const A_LAT_CURVE = 3.2; // lateral acceleration accepted on bends inside an edge
const A_LAT_TURN = 2.4; // ... and on junction turns
const MARGIN = 0.25; // lateral clearance that still counts as "in my way" (m)
const LOOKAHEAD = 170; // leader search distance (m)
const STOP_GAP = 0.6; // front bumper to stop line (m)
const GAP_ACCEPT_S = 4.5; // seconds of oncoming / cross traffic a waiting car yields to
const LANE_CHANGE_TIME = 0.8; // smoothing time of the lateral move (a lane change takes ~2.5 s)
const LOCK_TIMEOUT = 25; // seconds after which a junction occupancy is considered stale
const MAX_OBSTACLES = 30;
const OBSTACLE_RANGE2 = 200 * 200;
const CTL_NONE = 0;
const CTL_SIGNAL = 1;
const CTL_STOP = 2;
const CTL_YIELD = 3;
const CTL_PRIORITY = 4;
/** Route preference per road class (0 motorway .. 8 link). */
const ROUTE_W = [3, 3, 2.6, 2, 1.2, 0.35, 0.03, 1.6, 1];

const MOTORWAY_CRUISE = 95 / 3.6; // motorways: drivers cruise at least this fast (x their speed factor 0.9..1.32)

/** Speed a driver with speed factor 1 aims for on this edge (m/s): the limit, raised on motorways. */
export function cruiseSpeed(e) {
  const v = e.speed || 13.9;
  return e.cls === 0 && v < MOTORWAY_CRUISE ? MOTORWAY_CRUISE : v;
}

const wrap = (a) => {
  a = (a + PI) % TAU;
  if (a < 0) a += TAU;
  return a - PI;
};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// module scratch (the simulation never allocates per frame)
const S = { x: 0, y: 0, z: 0, yaw: 0 };
const G = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
const W = new Float64Array(16); // route weights
const WT = new Float64Array(16); // turn angle of each candidate (rad, + = right)
const WS = new Int8Array(16); // lane shift of each candidate at a fork (next lane = lane - shift)
const WO = new Uint8Array(16); // 1: that fork branch is out of reach from the car's lane
const FORK_LC = 70; // m of road a driver needs per lane change before a fork
let bestGap = 0;
let bestV = 0;
let bestCar = null;
let bestObs = null;
let lcFrontGap = 0;
let lcFrontV = 0;

/** Separating-axis test of two cars' footprints (pos, yaw, half.x/z), with an optional shrink. */
export function obbOverlap(a, b, shrink = 0) {
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const ahx = a.half.x - shrink, ahz = a.half.z - shrink, bhx = b.half.x - shrink, bhz = b.half.z - shrink;
  const r = ahz + bhz + ahx + bhx;
  if (dx * dx + dz * dz > r * r) return false;
  const afx = Math.sin(a.yaw), afz = -Math.cos(a.yaw), arx = -afz, arz = afx;
  const bfx = Math.sin(b.yaw), bfz = -Math.cos(b.yaw), brx = -bfz, brz = bfx;
  const cff = Math.abs(afx * bfx + afz * bfz), cfr = Math.abs(afx * brx + afz * brz);
  const crf = Math.abs(arx * bfx + arz * bfz), crr = Math.abs(arx * brx + arz * brz);
  if (Math.abs(dx * afx + dz * afz) > ahz + bhz * cff + bhx * cfr) return false;
  if (Math.abs(dx * arx + dz * arz) > ahx + bhz * crf + bhx * crr) return false;
  if (Math.abs(dx * bfx + dz * bfz) > bhz + ahz * cff + ahx * crf) return false;
  if (Math.abs(dx * brx + dz * brz) > bhx + ahz * cfr + ahx * crr) return false;
  return true;
}

function makeCar(slot, vec3, sim) {
  const c = {
    // ---- public shape (ARCHITECTURE 3.5 + world.dynamic item)
    pos: vec3(), vel: vec3(), yaw: 0, pitch: 0, speed: 0, half: { x: 0.9, y: 0.75, z: 2.3 }, mass: 1400,
    kind: 'traffic', spec: null, state: 'drive', edge: null, onHit: null,
    // ---- identity / look
    slot, id: 0, type: 0, color: 0, active: false,
    braking: false, indL: false, indR: false, hazard: false, flash: 0,
    // ---- position on the graph (primary frame = current edge, secondary = edge being left in a turn)
    info: null, di: 0, dir: 1, d: 0, lane: 0, lat: 0, latV: 0, latT: 0, hdg: 0,
    info2: null, di2: 0, dSec: 0, dSec0: 0, latSec: 0,
    // ---- plan for the end of the current edge
    nEdge: null, nInfo: null, nDir: 1, nLat: 0, r1: 0, r2: 0, stopD: 0, turn: 0, turnSide: 0, turnV: 99, nV: 99,
    needMin: 0, needMax: 0, nShift: 0, fork: false, node: null, quad: 0, ctl: 0, stopDone: false, stopT: 0, waitT: 0, replanned: false, waiting: false,
    // ---- turn in progress
    inTurn: false, u: 0, tLen: 1, tR1: 0, tR2: 0, tV: 99, tSide: 0, tNode: null, tQuad: 0, tLeft: false, xNode: null,
    bz: new Float64Array(8), ty0: 0, ty1: 0,
    // ---- driver
    v0f: 1, vMax: 60, T: 1.2, aMax: 1.8, bComf: 2.4, s0: 2.2, keepRight: 0.2, heavy: false, aggr: 0.3,
    // ---- dynamics / timers
    acc: 0, accFree: 0, accLead: 0, far: false, skip: 0,
    lcT: 0, lcCool: 0, latHold: 0, nudge: 0, swimHold: 0, swimCap: 0, swimCapT: 0, sqSides: 0, blockT: 0, blocked: false, hornT: 0, endT: 0, stuckT: 0, age: 0,
    dodge: false, dodgeEnd: 0, dodgeEdge: null,
    // ---- crashed rigid body
    w: 0, crashT: 0, rest: false,
    // ---- remote ghost (cars simulated by another peer)
    remote: false, owner: null, rT: 0, rx: 0, ry: 0, rz: 0, ryaw: 0,
    // ---- scratch owned by score.js
    nmPrev: NaN, nmSeen: 0,
  };
  c.onHit = (impulse, point, by) => sim.hit(c, impulse, point, by);
  return c;
}

function makeInfo(edge) {
  const p = edge.pts;
  const n = p.length / 3;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], z = p[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  // curve speed: heading change within a 24 m window around every vertex -> radius -> speed
  let vCurve = 99;
  const cum = edge.cum;
  for (let i = 1; i < n - 1; i++) {
    let turn = 0;
    for (let j = 1; j < n - 1; j++) {
      if (Math.abs(cum[j] - cum[i]) > 12) continue;
      const a0 = Math.atan2(p[j * 3] - p[j * 3 - 3], -(p[j * 3 + 2] - p[j * 3 - 1]));
      const a1 = Math.atan2(p[j * 3 + 3] - p[j * 3], -(p[j * 3 + 5] - p[j * 3 + 2]));
      turn += wrap(a1 - a0);
    }
    turn = Math.abs(turn);
    if (turn > 0.04) vCurve = Math.min(vCurve, Math.sqrt((A_LAT_CURVE * 24) / turn));
  }
  const pad = edge.width / 2 + 4;
  return {
    edge, lists: [[], []], obs: [], obsTick: -1, obsMask: 0,
    vCurve: Math.max(vCurve, 4),
    minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad,
    hdgA: Math.atan2(p[3] - p[0], -(p[5] - p[2])), // A->B heading at A
    hdgB: Math.atan2(p[n * 3 - 3] - p[n * 3 - 6], -(p[n * 3 - 1] - p[n * 3 - 4])), // A->B heading at B
  };
}

/** Lane on the planned next edge (lanes2 lanes) for a car that leaves its edge in `lane`. */
function nextLane(c, lane, lanes2) {
  if (c.turnSide > 0) return lanes2 - 1;
  if (c.turnSide < 0) return 0;
  const l = lane - c.nShift;
  return l < 0 ? 0 : l > lanes2 - 1 ? lanes2 - 1 : l;
}

function removeFrom(list, c) {
  const i = list.indexOf(c);
  if (i < 0) return;
  list[i] = list[list.length - 1];
  list.pop();
}

export class TrafficSim {
  constructor({ roads, vec3, clock, world = null, seed = 12345 }) {
    this.roads = roads;
    this.clock = clock;
    this.world = world;
    this.rand = mulberry32(seed);
    this.pool = [];
    for (let i = 0; i < MAX_CARS; i++) this.pool.push(makeCar(i, vec3, this));
    this.vehicles = [];
    this.foreign = [];
    // set by traffic.js every frame: traffic level and the player (focus) position / speed
    this.level = 'realistic';
    this.focusX = 0;
    this.focusZ = 0;
    this.focusV = 0;
    // diagnostics near the player (reset with resetDiag): smallest lateral body gap between cars
    // alongside in neighbouring lanes, swimmable rule violations seen, checks done
    this.diag = { squeezeMin: Infinity, swimViol: 0, swimChecks: 0, holds: 0, lcVeto: 0, yields: 0 };
    this.infos = new WeakMap();
    this.nodes = new Map();
    this.epoch = 1;
    this.time = 0;
    this.tick = 0;
    this.nextId = 1;
    this.onHorn = null;
    this.onCrash = null;
    this.crashedCount = 0;
    this._obsPool = [];
    this._obsUsed = 0;
    this._obsInfos = [];
    this._obsItems = [];
    this._walls = [];
    this._hornGlobal = 0;
  }

  setRoads(roads) {
    this.clear();
    this.roads = roads;
    this.infos = new WeakMap();
    this.nodes.clear();
  }

  invalidate() {
    this.epoch++;
    if (this.nodes.size > 6000) {
      for (const [id, n] of this.nodes) if (n.cnt[0] + n.cnt[1] + n.cnt[2] + n.cnt[3] === 0) this.nodes.delete(id);
    }
  }

  getInfo(edge) {
    let i = this.infos.get(edge);
    if (!i) {
      i = makeInfo(edge);
      this.infos.set(edge, i);
    }
    return i;
  }

  /** Cached junction topology + occupancy counters. */
  getNode(id) {
    let n = this.nodes.get(id);
    if (!n) {
      n = { id, epoch: 0, t: -1e9, n: 0, edges: [], out: [], hdg: [], axis: 0, hasRing: false, minCls: 9,
        cnt: new Int16Array(4), left: new Int16Array(4), lockT: 0, inside: [] };
      this.nodes.set(id, n);
    }
    if (n.epoch !== this.epoch || this.time - n.t > 6) {
      const list = this.roads.edgesAt(id) || [];
      n.epoch = this.epoch;
      n.t = this.time;
      n.n = list.length;
      n.edges.length = n.out.length = n.hdg.length = list.length;
      n.hasRing = false;
      n.minCls = 9;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        n.edges[i] = e;
        n.out[i] = e.a === id ? 1 : -1;
        n.hdg[i] = edgeHeadingFromNode(e, id);
        if (e.flags & F_ROUNDABOUT) n.hasRing = true;
        if (e.cls < n.minCls) n.minCls = e.cls;
      }
      n.axis = nodeAxisHeading(list, id);
    }
    if (this.time - n.lockT > LOCK_TIMEOUT) n.cnt.fill(0), n.left.fill(0);
    return n;
  }

  // ------------------------------------------------------------------ population

  /**
   * Put a car on the road. opts: { spec, type, color, edge, dir, lane, d, speed, v0f, T, aMax, bComf,
   * keepRight, aggr, heavy }. Returns the car or null when the pool is full.
   */
  add(o) {
    let c = null;
    for (let i = 0; i < this.pool.length; i++) {
      if (!this.pool[i].active) {
        c = this.pool[i];
        break;
      }
    }
    if (!c) return null;
    const dm = o.spec.dims;
    c.spec = o.spec;
    c.type = o.type | 0;
    c.color = o.color | 0;
    // traffic is drawn at 0.84 x life size (render.js CAR_DRAW); the hull in plan follows
    c.half.x = (dm.width / 2) * 0.84;
    c.half.y = dm.height / 2;
    c.half.z = (dm.length / 2) * 0.84;
    c.mass = o.spec.mass || 1500;
    c.id = this.nextId++ & 0xffff;
    c.active = true;
    c.state = 'drive';
    c.remote = false;
    c.owner = null;
    c.v0f = o.v0f ?? 1;
    c.vMax = (o.spec.topSpeedKmh || 180) / 3.6;
    c.T = o.T ?? 1.2;
    c.aMax = o.aMax ?? 1.8;
    c.bComf = o.bComf ?? 2.4;
    c.s0 = 2.2;
    c.keepRight = o.keepRight ?? 0.2;
    c.aggr = o.aggr ?? 0.3;
    c.heavy = !!o.heavy;
    c.braking = c.indL = c.indR = c.hazard = false;
    c.flash = 0;
    c.acc = c.accFree = c.accLead = 0;
    c.far = false;
    c.skip = 0;
    c.lcT = this.rand();
    c.nudge = 0;
    c.swimHold = 0;
    c.swimCap = 0;
    c.swimCapT = 0;
    c.lcCool = 1 + this.rand() * 3;
    c.latHold = c.blockT = c.hornT = c.endT = c.stuckT = c.age = 0;
    c.blocked = c.dodge = c.inTurn = false;
    c.info2 = c.tNode = c.xNode = null;
    c.w = c.crashT = 0;
    c.rest = false;
    c.nmPrev = NaN;
    c.pitch = 0;
    this.vehicles.push(c);
    if (o.edge) this._place(c, o.edge, o.dir, o.lane, o.d, o.speed ?? 0);
    return c;
  }

  _place(c, edge, dir, lane, d, speed) {
    const info = this.getInfo(edge);
    c.edge = edge;
    c.info = info;
    c.dir = dir;
    c.di = dir > 0 ? 0 : 1;
    c.d = d;
    c.lane = lane;
    c.lat = c.latT = this.roads.laneOffset(edge, dir, lane);
    c.latV = 0;
    c.speed = speed;
    info.lists[c.di].push(c);
    this.roads.sample(edge, dir > 0 ? d : edge.len - d, S);
    c.hdg = dir > 0 ? S.yaw : wrap(S.yaw + PI);
    c.pos.y = S.y;
    this._plan(c, false);
    this._pose(c, 0);
  }

  remove(c) {
    if (!c.active) return;
    this._leaveGraph(c);
    if (c.state === 'crashed') this.crashedCount--;
    c.active = false;
    c.state = 'drive';
    c.edge = null;
    removeFrom(this.vehicles, c);
  }

  clear() {
    for (let i = this.vehicles.length - 1; i >= 0; i--) this.remove(this.vehicles[i]);
    this.crashedCount = 0;
  }

  _leaveGraph(c) {
    if (c.info) removeFrom(c.info.lists[c.di], c);
    if (c.info2) removeFrom(c.info2.lists[c.di2], c);
    c.info = c.info2 = c.nInfo = null;
    c.nEdge = null;
    if (c.tNode) {
      const n = c.tNode;
      if (n.cnt[c.tQuad] > 0) n.cnt[c.tQuad]--;
      if (c.tLeft && n.left[c.tQuad] > 0) n.left[c.tQuad]--;
      c.tNode = null;
    }
    if (c.xNode) {
      removeFrom(c.xNode.inside, c);
      c.xNode = null;
    }
    c.inTurn = false;
  }

  // ------------------------------------------------------------------ routing

  /** Choose the continuation at the end of the current edge and cache everything the approach needs. */
  _plan(c, straightOnly) {
    if (c.half.z > 8) straightOnly = true; // articulated trucks are one rigid box here: they do not turn at junctions
    const e = c.edge;
    const dir = c.dir;
    const roads = this.roads;
    const node = this.getNode(dir > 0 ? e.b : e.a);
    const hIn = dir > 0 ? c.info.hdgB : wrap(c.info.hdgA + PI);
    const lanes = dir > 0 ? e.lanesF : e.lanesB;
    const remaining = e.len - c.d;
    c.node = node;
    c.quad = Math.round(wrap(hIn - node.axis) / HALF_PI) & 3;
    c.stopDone = false;
    c.stopT = 0;
    c.waitT = 0;
    c.replanned = straightOnly;
    c.waiting = false;

    const sig = e.flags & (dir > 0 ? F_SIGNAL_B : F_SIGNAL_A);
    const stop = (e.extra | 0) & (dir > 0 ? X_STOP_B : X_STOP_A);
    if (sig) c.ctl = CTL_SIGNAL;
    else if (stop) c.ctl = CTL_STOP;
    else if (node.n >= 3) {
      if (node.hasRing && !(e.flags & F_ROUNDABOUT)) c.ctl = CTL_YIELD;
      else if (c.quad & 1 && e.cls > node.minCls) c.ctl = CTL_YIELD;
      else c.ctl = CTL_PRIORITY;
    } else c.ctl = CTL_NONE;

    let total = 0;
    const count = Math.min(node.n, W.length);
    for (let j = 0; j < count; j++) {
      W[j] = 0;
      const e2 = node.edges[j];
      if (e2 === e) continue;
      const f = e2.flags;
      const d2 = node.out[j];
      if (f & F_NOTRAFFIC || (d2 < 0 && f & F_ONEWAY)) continue;
      if (!((d2 > 0 ? e2.lanesF : e2.lanesB) > 0)) continue;
      const turn = wrap(node.hdg[j] - hIn);
      const at = Math.abs(turn);
      if (at > 2.5) continue; // never double back through the other carriageway
      if (straightOnly && at > 0.9) continue;
      let w = at < 0.35 ? 6 : at < 0.9 ? 2.5 : turn > 0 ? 1.5 : 1.0;
      if (e2.name && e2.name === e.name) w *= 2;
      w *= ROUTE_W[e2.cls] ?? 0.3;
      if (e2.cls === e.cls) w *= 1.5;
      if (f & (d2 > 0 ? F_DEADEND_B : F_DEADEND_A)) w *= 0.03;
      if (c.heavy && e2.cls >= 5) w *= 0.1;
      if (at >= 0.9 && lanes > 1 && c.lane !== (turn > 0 ? lanes - 1 : 0) && remaining < 90) w *= 0.02;
      W[j] = w;
      WT[j] = turn;
      WS[j] = 0;
    }
    // A fork: two or more continuations that are not turns (motorway splits into mainline + ramp). The lanes of
    // the approach belong to the branches by side: the leftmost branch takes the left lanes, the rightmost one the
    // right lanes (lane index shifted by lanes - its own lanes). Before, every branch took the left lanes, so a car
    // in a right lane heading for the mainline of a 4 -> 2 + ramp split had to cross two lanes on the last metres
    // and stopped dead in its lane when it could not ("my lane ends"). A driver also prefers the branch its lane
    // leads to when there is no room left to change.
    let fork = 0;
    for (let j = 0; j < count; j++) if (W[j] > 0 && Math.abs(WT[j]) < 0.9) fork++;
    fork = fork >= 2 && lanes > 1 ? 1 : 0;
    if (fork) {
      let fits = false; // some branch takes the lane the car is in
      for (let j = 0; j < count; j++) {
        if (!(W[j] > 0) || Math.abs(WT[j]) >= 0.9) continue;
        const e2 = node.edges[j];
        const l2 = node.out[j] > 0 ? e2.lanesF : e2.lanesB;
        let toLeft = 0, toRight = 0; // sibling branches on either side of this one
        for (let k = 0; k < count; k++) {
          if (k === j || !(W[k] > 0) || Math.abs(WT[k]) >= 0.9) continue;
          if (WT[k] < WT[j]) toLeft++;
          else toRight++;
        }
        const sh = toLeft === 0 ? 0 : toRight === 0 ? lanes - l2 : (lanes - l2) >> 1;
        WS[j] = sh;
        const lo = Math.max(0, sh), hi = Math.min(lanes, sh + l2) - 1;
        const off = c.lane < lo ? lo - c.lane : c.lane > hi ? c.lane - hi : 0;
        WO[j] = off > 0 && remaining < off * FORK_LC ? 1 : 0;
        if (off === 0) fits = true;
      }
      // out of reach: unlikely at first, and never once the car is at the fork in a lane that leads somewhere else
      for (let j = 0; j < count; j++) if (W[j] > 0 && Math.abs(WT[j]) < 0.9 && WO[j]) W[j] *= straightOnly && fits ? 0 : 0.02;
    }
    for (let j = 0; j < count; j++) total += W[j];
    if (!(total > 0)) {
      if (straightOnly) return; // keep the existing plan
      c.nEdge = null;
      c.nInfo = null;
      c.r1 = c.r2 = 0;
      c.stopD = e.len;
      c.turn = c.turnSide = 0;
      c.turnV = c.nV = 99;
      c.needMin = 0;
      c.needMax = lanes - 1;
      c.nShift = 0;
      c.fork = false;
      return;
    }
    let pick = this.rand() * total;
    let j = 0;
    for (; j < count - 1; j++) {
      pick -= W[j];
      if (pick < 0) break;
    }
    while (W[j] === 0 && j > 0) j--;
    const e2 = node.edges[j];
    const dir2 = node.out[j];
    const lanes2 = dir2 > 0 ? e2.lanesF : e2.lanesB;
    const turn = wrap(node.hdg[j] - hIn);
    const at = Math.abs(turn);
    c.nEdge = e2;
    c.nInfo = this.getInfo(e2);
    c.nDir = dir2;
    c.turn = turn;
    c.turnSide = at < 0.9 ? 0 : turn > 0 ? 1 : -1;
    c.nShift = c.turnSide === 0 ? WS[j] : 0;
    c.fork = fork === 1 && c.turnSide === 0;
    c.r1 = Math.min((dir > 0 ? e.trimB : e.trimA) || 0, e.len * 0.45);
    c.r2 = Math.min((dir2 > 0 ? e2.trimA : e2.trimB) || 0, e2.len * 0.45);
    c.stopD = e.len - c.r1;
    if (c.turnSide > 0) c.needMin = c.needMax = lanes - 1;
    else if (c.turnSide < 0) c.needMin = c.needMax = 0;
    else {
      c.needMin = Math.max(0, c.nShift);
      c.needMax = Math.min(lanes, c.nShift + lanes2) - 1;
    }
    c.nLat = roads.laneOffset(e2, dir2, nextLane(c, c.lane, lanes2));
    if (at > 0.12) {
      const chord = Math.max(c.r1 + c.r2, 7);
      c.turnV = clamp(Math.sqrt((A_LAT_TURN * chord * 0.5) / Math.sin(Math.min(at, PI * 0.9) / 2)), 2.5, 40);
      if (c.heavy) c.turnV *= 0.8;
    } else c.turnV = 99;
    c.nV = Math.min(cruiseSpeed(e2) * c.v0f, c.nInfo.vCurve);
  }

  // ------------------------------------------------------------------ perception

  /** Nearest thing ahead of coordinate `base` on a directed edge within the lateral band [lo, hi]. */
  _scan(c, inf, di, base, lo, hi) {
    const list = inf.lists[di];
    const hz = c.half.z;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === c) continue;
      let od, olo, ohi;
      if (o.info === inf && o.di === di) {
        od = o.d;
        olo = (o.lat < o.latT ? o.lat : o.latT) - o.half.x;
        ohi = (o.lat > o.latT ? o.lat : o.latT) + o.half.x;
      } else {
        od = o.dSec;
        olo = o.latSec - o.half.x;
        ohi = o.latSec + o.half.x;
      }
      if (od < base || (od === base && o.slot < c.slot)) continue;
      if (olo > hi || ohi < lo) continue;
      const gap = od - base - o.half.z - hz;
      if (gap < bestGap) {
        bestGap = gap;
        bestV = o.speed;
        bestCar = o;
        bestObs = null;
      }
    }
    if (inf.obsTick === this.tick) {
      const obs = inf.obs;
      const len = inf.edge.len;
      for (let i = 0; i < obs.length; i++) {
        const ob = obs[i];
        const od = di === 0 ? ob.s : len - ob.s;
        if (od < base) continue;
        const ol = di === 0 ? ob.lat : -ob.lat;
        if (ol - ob.hw > hi || ol + ob.hw < lo) continue;
        const gap = od - base - ob.hl - hz;
        if (gap < bestGap) {
          bestGap = gap;
          bestV = di === 0 ? ob.v : -ob.v;
          if (bestV < -4) bestV = -4;
          bestCar = null;
          bestObs = ob;
        }
      }
    }
  }

  /** Project every foreign object and crashed car onto the edges of the cars near it. */
  _projectObstacles() {
    const infos = this._obsInfos;
    for (let i = 0; i < infos.length; i++) infos[i].obs.length = 0;
    infos.length = 0;
    this._obsUsed = 0;
    const items = this._obsItems;
    items.length = 0;
    const cars = this.vehicles;
    for (let i = 0; i < this.foreign.length && items.length < MAX_OBSTACLES; i++) items.push(this.foreign[i]);
    for (let i = 0; i < cars.length && items.length < MAX_OBSTACLES; i++) if (cars[i].state !== 'drive') items.push(cars[i]);
    for (let k = 0; k < items.length; k++) {
      const ob = items[k];
      const ox = ob.pos.x, oz = ob.pos.z;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (c.state !== 'drive') continue;
        const dx = c.pos.x - ox, dz = c.pos.z - oz;
        if (dx * dx + dz * dz > OBSTACLE_RANGE2) continue;
        this._projectOn(c.info, k, ob);
        if (c.nInfo) this._projectOn(c.nInfo, k, ob);
      }
    }
  }

  _projectOn(inf, k, ob) {
    if (inf.obsTick !== this.tick) {
      inf.obsTick = this.tick;
      inf.obsMask = 0;
    }
    const bit = 1 << k;
    if (inf.obsMask & bit) return;
    inf.obsMask |= bit;
    const x = ob.pos.x, z = ob.pos.z;
    if (x < inf.minX || x > inf.maxX || z < inf.minZ || z > inf.maxZ) return;
    const e = inf.edge;
    const p = e.pts, cum = e.cum;
    const n = cum.length;
    let bd = 1e9, bs = 0, bl = 0, bfx = 0, bfz = 1;
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3;
      const sx = p[a + 3] - p[a], sz = p[a + 5] - p[a + 2];
      const sl = cum[i + 1] - cum[i];
      if (sl < 1e-4) continue;
      const fx = sx / sl, fz = sz / sl;
      let t = (x - p[a]) * fx + (z - p[a + 2]) * fz;
      // allow a little overshoot at the very ends only (junction interiors belong to both edges)
      if (t < 0) t = i === 0 && t > -3 ? t : 0;
      else if (t > sl) t = i === n - 2 && t < sl + 3 ? t : sl;
      const px = p[a] + fx * t, pz = p[a + 2] + fz * t;
      const d = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d < bd) {
        bd = d;
        bs = cum[i] + t;
        bl = -fz * (x - p[a]) + fx * (z - p[a + 2]);
        bfx = fx;
        bfz = fz;
      }
    }
    const hx = ob.half ? ob.half.x : 0.9, hz = ob.half ? ob.half.z : 2.2;
    const lim = e.width / 2 + hz + 1;
    if (bd > lim * lim) return;
    let yaw = ob.yaw;
    if (yaw === undefined) yaw = Math.atan2(ob.vel ? ob.vel.x : 0, ob.vel ? -ob.vel.z : -1);
    const cf = Math.abs(Math.sin(yaw) * bfx - Math.cos(yaw) * bfz); // |cos| of the angle between obstacle and road
    const sf = Math.sqrt(Math.max(0, 1 - cf * cf));
    let r = this._obsPool[this._obsUsed];
    if (!r) r = this._obsPool[this._obsUsed] = { s: 0, lat: 0, v: 0, hl: 0, hw: 0, item: null };
    this._obsUsed++;
    r.s = bs;
    r.lat = bl;
    r.v = ob.vel ? ob.vel.x * bfx + ob.vel.z * bfz : 0;
    r.hl = cf * hz + sf * hx;
    r.hw = sf * hz + cf * hx;
    r.item = ob;
    if (inf.obs.length === 0) this._obsInfos.push(inf);
    inf.obs.push(r);
  }

  // ------------------------------------------------------------------ junction rules

  _canEnter(c, dist) {
    const node = c.node;
    const q = c.quad;
    const v = c.speed;
    // "able": the car can still stop before the line without emergency braking (or is crawling)
    const able = v < 2.5 || (c.waiting && v < 6) || (dist > 0 && (v * v) / (2 * Math.max(dist, 0.3)) < 4.5);
    if (c.ctl === CTL_SIGNAL) {
      const s = signalState(node.id, q & 1, this.clock());
      if (s === 0 && able) return false;
      if (s === 1 && (v < 2.5 || (dist > 0 && (v * v) / (2 * Math.max(dist, 0.3)) < 3.2))) return false;
    } else if (c.ctl === CTL_STOP && !c.stopDone) return false;
    if (!able) return true;
    const opp = (q + 2) & 3;
    if (node.cnt[(q + 1) & 3] + node.cnt[(q + 3) & 3] > 0) return false; // crossing stream inside
    if (c.turnSide < 0) {
      if (node.cnt[opp] - node.left[opp] > 0) return false; // oncoming car inside
    } else if (node.left[opp] > 0) return false; // an opposing left-turner is crossing my path
    if ((c.ctl === CTL_STOP || c.ctl === CTL_YIELD || c.turnSide < 0) && this._conflictApproaching(c)) return false;
    if (this._exitBlocked(c)) return false;
    return true;
  }

  /** Stop / yield / left-turn gap acceptance: is a car with right of way about to arrive? */
  _conflictApproaching(c) {
    const node = c.node;
    const q = c.quad;
    const yielding = c.ctl === CTL_STOP || c.ctl === CTL_YIELD;
    const gapT = Math.max(2.4, GAP_ACCEPT_S - c.waitT * 0.15); // waiting drivers accept tighter gaps
    for (let j = 0; j < node.n; j++) {
      const e2 = node.edges[j];
      if (e2 === c.edge) continue;
      const dIn = -node.out[j];
      if (dIn < 0 && e2.flags & F_ONEWAY) continue;
      const rel = ((Math.round(wrap(node.hdg[j] + PI - node.axis) / HALF_PI) & 3) - q) & 3;
      // rel 1: stream from my left, 3: from my right, 2: oncoming, 0: my own side (merge partner).
      // A right turn only meets the kerb lane of the stream from the left; a left turn crosses that
      // stream and joins the median lane of the stream from the right.
      let conflict;
      let onlyLane = -1;
      if (node.hasRing) conflict = yielding && (e2.flags & F_ROUNDABOUT) !== 0;
      else if (rel === 2) conflict = c.turnSide < 0;
      else if (rel === 0 || !yielding) conflict = false;
      else if (rel === 1) {
        conflict = true;
        if (c.turnSide > 0) onlyLane = (dIn > 0 ? e2.lanesF : e2.lanesB) - 1;
      } else {
        conflict = c.turnSide <= 0;
        if (c.turnSide < 0) onlyLane = 0;
      }
      if (!conflict) continue;
      const inf = this.infos.get(e2);
      if (!inf) continue;
      const di = dIn > 0 ? 0 : 1;
      const list = inf.lists[di];
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o.info !== inf || o.di !== di || o.inTurn || o.speed < 1.5) continue;
        if (onlyLane >= 0 && o.lane !== onlyLane && Math.abs(o.lat - o.latT) < 0.3) continue;
        if (e2.len - o.d - o.half.z < o.speed * Math.max(gapT, o.speed / 8.5) + 6) return true;
      }
      if (inf.obsTick === this.tick) {
        for (let i = 0; i < inf.obs.length; i++) {
          const ob = inf.obs[i];
          const ov = di === 0 ? ob.v : -ob.v;
          if (ov < 2) continue;
          const od = di === 0 ? ob.s : e2.len - ob.s;
          if (e2.len - od < ov * gapT + 8) return true;
        }
      }
    }
    return false;
  }

  /** No room behind the junction (never block the box), or the short link behind it ends at a red light. */
  _exitBlocked(c) {
    const inf = c.nInfo;
    const e2 = c.nEdge;
    const di = c.nDir > 0 ? 0 : 1;
    const need = c.r2 + c.half.z * 2 + 3;
    const list = inf.lists[di];
    const hw = c.half.x + MARGIN;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.info !== inf || o.di !== di || o.speed > 2) continue;
      if (o.lat - o.half.x > c.nLat + hw || o.lat + o.half.x < c.nLat - hw) continue;
      if (o.d - o.half.z < need) return true;
    }
    if (e2.len < need + 6) {
      const farSig = e2.flags & (c.nDir > 0 ? F_SIGNAL_B : F_SIGNAL_A);
      if (farSig) {
        const far = this.getNode(c.nDir > 0 ? e2.b : e2.a);
        const h = c.nDir > 0 ? inf.hdgB : wrap(inf.hdgA + PI);
        const g = Math.round(wrap(h - far.axis) / HALF_PI) & 1;
        // The lights have fixed offsets per node. Where this light and the far one are never (or hardly ever) green
        // together, waiting for both would hold the queue here for good: then the far light does not count.
        if (signalState(far.id, g, this.clock()) !== GREEN &&
          (c.ctl !== CTL_SIGNAL || this._sharedGreen(c.node.id, c.quad & 1, far.id, g) >= SHARED_GREEN_MIN)) return true;
      }
    }
    return false;
  }

  /** Seconds per signal cycle in which group g1 at node n1 and group g2 at node n2 are both green (cached). */
  _sharedGreen(n1, g1, n2, g2) {
    const cache = this._sharedGreenCache || (this._sharedGreenCache = new Map());
    const k1 = n1 * 2 + g1, k2 = n2 * 2 + g2;
    let m = cache.get(k1);
    if (!m) cache.set(k1, (m = new Map()));
    let s = m.get(k2);
    if (s === undefined) {
      s = 0;
      for (let t = 0; t < CYCLE; t += 0.5) if (signalState(n1, g1, t) === GREEN && signalState(n2, g2, t) === GREEN) s += 0.5;
      m.set(k2, s);
    }
    return s;
  }

  // ------------------------------------------------------------------ lane changes

  /** Is the lateral band around latL free enough to move into? Leaves the new front gap in lcFrontGap/V. */
  _lcSafe(c, latL) {
    const inf = c.info;
    const di = c.di;
    const hw = c.half.x + MARGIN;
    const lo = latL - hw, hi = latL + hw;
    const base = c.d;
    const hz = c.half.z;
    let fG = 1e9, fV = 0, rG = 1e9, rV = 0, rObs = false;
    const list = inf.lists[di];
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === c) continue;
      let od, olo, ohi;
      if (o.info === inf && o.di === di) {
        od = o.d;
        olo = (o.lat < o.latT ? o.lat : o.latT) - o.half.x;
        ohi = (o.lat > o.latT ? o.lat : o.latT) + o.half.x;
      } else {
        od = o.dSec;
        olo = o.latSec - o.half.x;
        ohi = o.latSec + o.half.x;
      }
      if (olo > hi || ohi < lo) continue;
      if (od >= base) {
        const g = od - base - o.half.z - hz;
        if (g < fG) fG = g, fV = o.speed;
      } else {
        const g = base - od - o.half.z - hz;
        if (g < rG) rG = g, rV = o.speed, rObs = false;
      }
    }
    if (inf.obsTick === this.tick) {
      const len = inf.edge.len;
      for (let i = 0; i < inf.obs.length; i++) {
        const ob = inf.obs[i];
        const ol = di === 0 ? ob.lat : -ob.lat;
        if (ol - ob.hw > hi || ol + ob.hw < lo) continue;
        const od = di === 0 ? ob.s : len - ob.s;
        const ov = di === 0 ? ob.v : -ob.v;
        if (od >= base) {
          const g = od - base - ob.hl - hz;
          if (g < fG) fG = g, fV = ov;
        } else {
          const g = base - od - ob.hl - hz;
          if (g < rG) rG = g, rV = ov, rObs = true;
        }
      }
    }
    // the lane continues on the next edge: look there too when the edge end is near
    const rem = inf.edge.len - base;
    if (c.nInfo && fG > rem && rem < 70) {
      const save = bestGap, sv = bestV, sc = bestCar, so = bestObs;
      bestGap = 1e9;
      const off = latL - c.latT; // same lateral shift on the next edge
      this._scan(c, c.nInfo, c.nDir > 0 ? 0 : 1, -rem, c.nLat + off - hw, c.nLat + off + hw);
      if (bestGap < fG) fG = bestGap, fV = bestV;
      bestGap = save, bestV = sv, bestCar = sc, bestObs = so;
    }
    const v = c.speed;
    if (fG < Math.max(2.5, v * 0.35)) return false;
    if (fV < v && fG < (v - fV) * 2 + 3) return false;
    if (rG < Math.max(3, rV * 0.4)) return false;
    if (rV > v && rG < (rV - v) * (rObs ? 3.2 : 2.2) + 4) return false;
    lcFrontGap = fG;
    lcFrontV = fV;
    return true;
  }

  _laneLogic(c, dt) {
    c.lcCool -= dt;
    c.lcT -= dt;
    if (c.lcT > 0 || c.inTurn) return;
    c.lcT = 0.45 + this.rand() * 0.4;
    const e = c.edge;
    const lanes = c.dir > 0 ? e.lanesF : e.lanesB;
    if (lanes < 2 || c.dodge) return;
    const must = c.lane < c.needMin || c.lane > c.needMax;
    if (Math.abs(c.lat - c.latT - c.nudge) > 0.3 || c.d < 8) return;
    if (!must && c.lcCool > 0 && !c.blocked) return;
    const distStop = (c.nEdge ? c.stopD : e.len) - c.d;
    if (!must && distStop < 35) return; // settle before the junction
    if (!must && !c.blocked && c.speed < 2) return; // no lane hopping in queues
    const v = c.speed;
    let bestL = -1;
    let bestLat = 0;
    let bestInc = c.blocked ? 0.05 : 0.3;
    for (let dl = -1; dl <= 1; dl += 2) {
      const L = c.lane + dl;
      if (L < 0 || L >= lanes) continue;
      const latL = this.roads.laneOffset(e, c.dir, L);
      if (!this._lcSafe(c, latL)) continue;
      let aNew = c.accFree;
      if (lcFrontGap < LOOKAHEAD) aNew += this._interaction(c, v, lcFrontGap, lcFrontV);
      let inc = aNew - c.accLead + (dl > 0 ? c.keepRight : -c.keepRight * 0.6);
      if (must) {
        const toward = c.lane < c.needMin ? dl > 0 : dl < 0;
        inc += toward ? 0.8 + 3 * clamp(1 - distStop / 160, 0, 1) : -6;
      } else if (L < c.needMin || L > c.needMax) inc -= distStop < 200 ? 6 : 0.5;
      if (inc > bestInc) {
        bestInc = inc;
        bestL = L;
        bestLat = latL;
      }
    }
    if (bestL < 0) return;
    if (this.level === 'swimmable' && (!must || distStop > SWIM_JUNCTION * 2)) {
      // a lane change that would close the last opening of this carriageway does not start
      const fx = c.pos.x - this.focusX, fz = c.pos.z - this.focusZ;
      if (fx * fx + fz * fz < SWIM_NEAR2) {
        const old = c.lane;
        c.lane = bestL;
        const lst = c.info.lists[c.di];
        // same margin as the controller (_swimControl): its dv (+3 m/s) plus SWIM_MARGIN metres of window
        const dv = Math.max(this._swimDv(lst), this._swimDvC || 0) + SWIM_MARGIN / 0.6;
        const after = swimViolations(lst, lanes, 4.6, dv);
        c.lane = old;
        let bad = after > 0;
        // squeeze: nobody alongside (or about to be) anywhere on the lateral path to the new lane
        const laneW = e.width / Math.max(1, e.lanesF + e.lanesB);
        const lo = Math.min(c.lat, bestLat), hi = Math.max(c.lat, bestLat);
        for (let i = 0; !bad && i < lst.length; i++) {
          const o = lst[i];
          if (o === c || o.inTurn) continue;
          const reach = c.half.z + o.half.z + SQUEEZE_ALONG + 3 + Math.abs(o.speed - c.speed) * SWIM_PRED;
          if (Math.abs(o.d - c.d) > reach) continue;
          if (Math.abs(o.lat - c.lat) < laneW * 0.5 && Math.abs(o.latT - c.lat) < laneW * 0.5) continue; // my lane now
          const ol = Math.min(o.lat, o.latT), oh = Math.max(o.lat, o.latT);
          const sep = ol > hi ? ol - hi : lo > oh ? lo - oh : 0;
          if (sep - c.half.x - o.half.x < SQUEEZE_GAP + 0.1) bad = true;
        }
        if (bad) {
          this.diag.lcVeto++;
          return;
        }
      }
    }
    c.lane = bestL;
    c.latT = bestLat;
    if (c.nEdge && c.turnSide === 0) {
      const l2 = c.nDir > 0 ? c.nEdge.lanesF : c.nEdge.lanesB;
      c.nLat = this.roads.laneOffset(c.nEdge, c.nDir, nextLane(c, bestL, l2));
    }
    c.latHold = 0.5; // indicate first, then move
    c.lcCool = 3.5 + this.rand() * 4;
  }

  /**
   * Acceleration that brings the car to speed vt after x metres: nothing while the needed
   * deceleration is small, then exactly the needed one (so the stop ends on the mark).
   */
  _brakeTo(c, v, vt, x) {
    if (v <= vt) return 99;
    if (x < 0.25) return vt === 0 ? -v * 6 : (vt - v) * 3;
    const need = (v * v - vt * vt) / (2 * x);
    const on = 0.35 * c.bComf;
    if (need <= on) return 99;
    return -need * Math.min(1, (need - on) / on) * 1.03;
  }

  /**
   * Geometric safety net inside junctions: brake for cars of the same junction that are in the way.
   * Cars that entered earlier have priority (no circular waiting); a car that is already inside only
   * yields to later ones when they sit right in front of it.
   */
  _junctionGuard(c, node, v) {
    const list = node.inside;
    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    let mine = -1;
    for (let i = 0; i < list.length; i++) if (list[i] === c) mine = i;
    let acc = 99;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === c || !o.inTurn) continue;
      const dx = o.pos.x - c.pos.x, dz = o.pos.z - c.pos.z;
      const f = dx * sy - dz * cy;
      if (f <= 0) continue;
      const l = dx * cy + dz * sy;
      const dyaw = o.yaw - c.yaw;
      const co = Math.abs(Math.cos(dyaw)), si = Math.abs(Math.sin(dyaw));
      const gap = f - c.half.z - (co * o.half.z + si * o.half.x);
      const band = c.half.x + co * o.half.x + si * o.half.z;
      const later = mine >= 0 && i > mine;
      if (later) {
        if (gap > 4 || Math.abs(l) > band - 0.2) continue;
      } else if (gap > 10 + v * 1.5 || Math.abs(l) > band + 0.5) continue;
      const vo = Math.max(0, o.vel.x * sy - o.vel.z * cy);
      const a = gap < 0.5 ? -B_MAX : c.accFree + this._interaction(c, v, gap, vo);
      if (a < acc) acc = a;
    }
    return acc;
  }

  /**
   * Squeeze room: two cars alongside in neighbouring lanes leave SQUEEZE_GAP (player width + 0.5 m each side)
   * between their bodies. Each car of such a pair moves away from the other inside its own lane (c.nudge, up to
   * its whole lane spare, so it also works when the other car cannot move); when even both lane spares cannot
   * make the gap (bus / truck, or a car boxed in on both sides) the rear car of the pair drops back near the player.
   */
  _squeeze(c, v, near) {
    const e = c.edge;
    const lanes = c.dir > 0 ? e.lanesF : e.lanesB;
    let push = 0;
    let sides = 0;
    let acc = 99;
    if (lanes >= 2 && !c.dodge) {
      const laneW = e.width / Math.max(1, e.lanesF + e.lanesB);
      const room = Math.max(0, laneW / 2 - c.half.x - SQUEEZE_EDGE);
      const list = c.info.lists[c.di];
      let pL = 0, pR = 0;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o === c || o.inTurn || o.dodge) continue;
        // start moving apart early enough (the lateral move needs ~2 s) when one is closing on the other
        if (Math.abs(o.d - c.d) > c.half.z + o.half.z + SQUEEZE_ALONG + Math.abs(o.speed - c.speed) * 2) continue;
        const dl = c.latT - o.latT;
        const ad = Math.abs(dl);
        if (ad < laneW * 0.5 || ad > laneW * 1.5) continue; // same lane (car following) or not a neighbour
        const gap0 = ad - c.half.x - o.half.x;
        const need = SQUEEZE_GAP - gap0;
        if (need <= 0) continue;
        if (dl > 0) pR = Math.max(pR, Math.min(room, need));
        else pL = Math.max(pL, Math.min(room, need));
        const oRoom = Math.max(0, laneW / 2 - o.half.x - SQUEEZE_EDGE);
        const boxed = (o.nudge === 0 && o.sqSides === 2);
        const short = gap0 + room + (boxed ? 0 : oRoom) < SQUEEZE_GAP || Math.abs(c.lat - o.lat) - c.half.x - o.half.x < SQUEEZE_GAP;
        if (near && short && (c.d < o.d || (c.d === o.d && c.slot < o.slot))) {
          // cannot be made wide enough: the rear one falls back behind the other's bumper
          const a = (Math.max(0, o.speed - 2) - v) * 1.2;
          if (a < acc) acc = Math.max(-3, a);
          this.diag.yields++;
        }
      }
      sides = (pL > 0 ? 1 : 0) + (pR > 0 ? 1 : 0);
      push = sides === 2 ? 0 : pR - pL; // boxed in on both sides: stay centred, the neighbours move
    }
    c.nudge = push;
    c.sqSides = sides;
    return acc;
  }

  /** Speed difference used by the swimmable rule: player speed minus the mean speed on this carriageway. */
  _swimDv(list) {
    let s = 0;
    for (let i = 0; i < list.length; i++) s += list[i].speed;
    return Math.max(0, this.focusV - (list.length ? s / list.length : 0));
  }

  /**
   * Swimmable hold: when this car's relative motion over the next SWIM_LOOK seconds (catching up, or dropping
   * back) would create a wall that is not there now, it keeps the carriageway's mean pace instead. Returns the
   * speed to hold (> 0) or 0.
   */
  _swimHold(c, v) {
    const e = c.edge;
    const lanes = c.dir > 0 ? e.lanesF : e.lanesB;
    const list = c.info.lists[c.di];
    if (list.length < 2) return 0;
    let s = 0;
    for (let i = 0; i < list.length; i++) s += list[i].speed;
    const mean = s / list.length;
    const dv = Math.max(0, this.focusV - mean) + 3; // 3 m/s margin over the measured rule
    this.diag.swimChecks++;
    if (lanes <= 1) {
      // one lane: keep the swimmable headway to the car in front
      let lead = null;
      for (let i = 0; i < list.length; i++) if (list[i].d > c.d && (lead === null || list[i].d < lead.d)) lead = list[i];
      if (lead !== null && lead.d - lead.half.z - c.d - c.half.z < 2 * 4.6 + 8 + dv + 4) {
        this.diag.holds++;
        // relative to the lead only (never to its own speed: re-evaluated every 2 ticks, that ratchets to a standstill)
        return Math.max(0.5, SWIM_FLOOR * (c.vWant || 0), lead.speed - 1.5);
      }
      return 0;
    }
    const d0 = c.d;
    c.d = d0 + Math.max(0, v - mean) * SWIM_LOOK + 2; // a little ahead of where it is: act before the wall forms
    const later = swimViolations(list, lanes, 4.6, dv);
    if (later === 0) {
      c.d = d0;
      return 0;
    }
    c.d = -1e6; // without this car
    const without = swimViolations(list, lanes, 4.6, dv);
    c.d = d0;
    if (without >= later) return 0; // not this car's doing
    // this car closes the opening: the rear one of the wall drops back (the front one carries on)
    const G = lanes <= 1 ? 2 * 4.6 + 8 + dv : 4.6 + 6 + 0.6 * dv;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o !== c && o.d > d0 && o.d - d0 < G + c.half.z + o.half.z) {
        this.diag.holds++;
        return Math.max(1, SWIM_FLOOR * (c.vWant || 0), Math.min(mean, o.speed) - 2.5); // not min(v, ..): no self ratchet
      }
    }
    return 0;
  }

  /** Diagnostics near the player: smallest squeeze gap and swimmable violations (call on a cadence). */
  measure() {
    const D = this.diag;
    const cars = this.vehicles;
    const seen = this._diagSeen || (this._diagSeen = new Set());
    seen.clear();
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.state !== 'drive' || c.inTurn || c.remote || !c.info) continue;
      const fx = c.pos.x - this.focusX, fz = c.pos.z - this.focusZ;
      if (fx * fx + fz * fz > DIAG_NEAR2) continue;
      const list = c.info.lists[c.di];
      const e = c.edge;
      const lanes = c.dir > 0 ? e.lanesF : e.lanesB;
      const laneW = e.width / Math.max(1, e.lanesF + e.lanesB);
      const cov = this._swimCovered(c);
      // crawling cars away from junctions (< 40 % of their desired speed, > 80 m from both edge ends)
      if (c.vWant > 0 && c.speed < 0.4 * c.vWant && c.d > 80 && e.len - c.d > 80) {
        D.slow = (D.slow || 0) + 1;
        if ((D.slowLog || (D.slowLog = [])).length < 8) D.slowLog.push({ edge: e.id, d: Math.round(c.d), len: Math.round(e.len),
          lane: c.lane, v: +c.speed.toFixed(1), want: +c.vWant.toFixed(1), capT: c.swimCapT, cap: +c.swimCap.toFixed(1),
          hold: +c.swimHold.toFixed(1), waiting: !!c.waiting, blocked: !!c.blocked, stuck: +c.stuckT.toFixed(1),
          end: +c.endT.toFixed(1), age: +c.age.toFixed(1), crashed: this.crashedCount });
      }
      for (let j = 0; j < list.length; j++) {
        const o = list[j];
        if (o === c || o.inTurn) continue;
        if (Math.abs(o.d - c.d) > c.half.z + o.half.z) continue; // bodies overlap lengthwise
        const ad = Math.abs(c.lat - o.lat);
        if (ad < laneW * 0.5) continue;
        const g = ad - c.half.x - o.half.x;
        if (cov && this._swimCovered(o)) {
          if (g < D.squeezeMin) D.squeezeMin = g;
        } else if (g < (D.squeezeMinOther ?? Infinity)) D.squeezeMinOther = g;
      }
      if (this.level === 'swimmable' && !seen.has(list)) {
        seen.add(list);
        // covered part (stretches > SWIM_JUNCTION from both edge ends, cars not turning / dodging) and the rest
        const cv = this._diagCov || (this._diagCov = []);
        cv.length = 0;
        for (let j = 0; j < list.length; j++) if (this._swimCovered(list[j])) cv.push(list[j]);
        // dv of the guarantee: player speed minus the mean speed of traffic within 250 m (set by _swimControl)
        const dvG = this._swimDvC != null ? Math.max(0, this._swimDvC - 3) : this._swimDv(list);
        if (cv.length && swimViolations(cv, lanes, 4.6, dvG) > 0) {
          D.swimViol++;
          if ((D.violLog || (D.violLog = [])).length < 6) D.violLog.push({ edge: e.id, len: Math.round(e.len), lanes,
            pv: +this.focusV.toFixed(1), dv: +dvG.toFixed(1), t: +this.time.toFixed(1),
            cars: cv.map((o) => `L${o.lane} d${o.d.toFixed(0)} v${o.speed.toFixed(0)} a${o.age.toFixed(0)} cap${o.swimCapT > 0 ? o.swimCap.toFixed(0) : '-'}`).join(' | ') });
        }
        else if (swimViolations(list, lanes, 4.6, this._swimDv(list)) > 0) D.swimViolOther = (D.swimViolOther || 0) + 1;
        D.swimMeasured = (D.swimMeasured || 0) + 1;
      }
    }
  }

  /** IDM interaction term for following something at `gap` moving at vLead. */
  _interaction(c, v, gap, vLead) {
    if (gap < 0.05) return -B_MAX * 2;
    let ss = c.s0 + v * c.T + (v * (v - vLead)) / (2 * Math.sqrt(c.aMax * c.bComf));
    if (ss < c.s0) ss = c.s0;
    const r = ss / gap;
    return -c.aMax * r * r;
  }

  // ------------------------------------------------------------------ driving

  _drive(c, dt) {
    let e = c.edge;
    const info = c.info;
    const v = c.speed;
    c.age += dt;
    if (c.hornT > 0) c.hornT -= dt;
    if (c.flash > 0) c.flash -= dt;

    // ---- free-road acceleration
    const lf = levelSpeedFactor(this.level, (c.dir > 0 ? e.lanesF : e.lanesB) >= 2);
    let v0 = Math.min(cruiseSpeed(e) * c.v0f * lf, info.vCurve * (c.heavy ? 0.85 : 1), c.vMax);
    if (c.inTurn && c.tV < v0) v0 = c.tV;
    if (v0 < 2) v0 = 2;
    c.vWant = v0; // desired speed (diagnostics, swimmable brake floor)
    let acc = v < v0 ? c.aMax * (1 - (v / v0) ** 4) : -c.bComf * Math.min(1.5, (v / v0 - 1) * 3);
    c.accFree = acc;

    // ---- leader (cars, crashed cars, foreign objects) on this edge and the next one
    bestGap = LOOKAHEAD;
    bestCar = bestObs = null;
    const hw = c.half.x + MARGIN;
    const lo = (c.lat < c.latT ? c.lat : c.latT) - hw;
    const hi = (c.lat > c.latT ? c.lat : c.latT) + hw;
    this._scan(c, info, c.di, c.d, lo, hi);
    const rem = e.len - c.d;
    if (c.nInfo && rem < bestGap) this._scan(c, c.nInfo, c.nDir > 0 ? 0 : 1, -rem, c.nLat - hw, c.nLat + hw);
    // early in a turn the cars that left the old edge just before me are still in my way
    if (c.info2) this._scan(c, c.info2, c.di2, c.dSec, c.latSec - hw, c.latSec + hw);
    const s0 = c.s0;
    if (c.blocked) c.s0 = 0.8; // creep up while pulling out around an obstacle
    if (bestGap < LOOKAHEAD) acc += this._interaction(c, v, bestGap, bestV);
    c.s0 = s0;
    c.accLead = acc;

    // blocked by something that is not ordinary traffic -> pull out / honk
    const stuck = v < 1 && bestGap < 9 && (bestObs !== null || (bestCar !== null && bestCar.blocked));
    c.blockT = stuck ? c.blockT + dt : 0;
    c.blocked = c.blockT > 1.8;
    if (bestObs !== null && bestObs.item.kind !== 'traffic' && c.hornT <= 0 && this.time > this._hornGlobal) {
      const cutOff = acc < -4.5 && bestGap < 5 + v * 0.6;
      if ((cutOff || c.blockT > 3) && this.rand() < c.aggr * (cutOff ? 1 : 0.02)) {
        c.hornT = 6 + this.rand() * 6;
        c.flash = 0.7;
        this._hornGlobal = this.time + 1.2;
        if (this.onHorn) this.onHorn(c, cutOff ? 'cutoff' : 'blocked');
      } else if (cutOff) c.hornT = 1.5;
    }
    if (c.blocked && !c.dodge && bestObs !== null) this._tryDodge(c, bestObs);

    // ---- inside a junction: never drive into a car that is crossing it, whatever the rules said
    const xn = c.inTurn ? c.xNode : c.nEdge !== null && c.node !== null && c.stopD - c.d - c.half.z < 8 ? c.node : null;
    if (xn !== null && xn.inside.length > 0) {
      const a = this._junctionGuard(c, xn, v);
      if (a < acc) acc = a;
    }

    // ---- what waits at the end of the edge
    let enter = true;
    if (!c.inTurn) {
      const front = c.d + c.half.z;
      if (!c.nEdge) {
        const x = e.len - front - 1;
        const a = this._brakeTo(c, v, 0, x);
        if (a < acc) acc = a;
        if (v < 0.5) c.endT += dt;
      } else {
        const zone = c.r1 + c.r2 > 1.5;
        const distLine = (zone ? c.stopD : e.len) - front;
        const lanes = c.dir > 0 ? e.lanesF : e.lanesB;
        if ((c.turnSide !== 0 || c.fork) && !c.replanned && lanes > 1 && distLine < (c.fork ? Math.max(28, v * 2.5) : 28) && (c.lane < c.needMin || c.lane > c.needMax)) {
          this._plan(c, true); // not in the turning lane: go straight instead (at a fork: take the branch of my lane)
        }
        if ((c.lane > c.needMax || c.lane < c.needMin) && c.turnSide === 0) enter = false; // my lane ends: merge first
        else if (c.ctl !== CTL_NONE && distLine < Math.max(45, v * 5)) {
          if (c.ctl === CTL_STOP && !c.stopDone && distLine < 3.5 && v < 0.3) {
            c.stopT += dt;
            if (c.stopT > 0.7) c.stopDone = true;
          }
          enter = this._canEnter(c, distLine);
        }
        c.waiting = !enter;
        if (!enter && v < 0.5) c.waitT += dt;
        if (!enter) {
          const a = this._brakeTo(c, v, 0, distLine - STOP_GAP);
          if (a < acc) acc = a;
        } else {
          const vt = c.turnV < c.nV ? c.turnV : c.nV;
          if (vt < v0) {
            const a = this._brakeTo(c, v, vt, distLine);
            if (a < acc) acc = a;
          }
        }
      }
    }

    // ---- squeeze room + swimmable hold (near the player only)
    if (!c.inTurn) {
      const fx = c.pos.x - this.focusX, fz = c.pos.z - this.focusZ;
      const near = fx * fx + fz * fz < SQUEEZE_NEAR2;
      let a = this._squeeze(c, v, near);
      if (a < acc) acc = a;
      const swimNear = this.level === 'swimmable' && fx * fx + fz * fz < SWIM_NEAR2;
      if (swimNear && ((this.tick + c.slot) & 1) === 0) c.swimHold = this._swimHold(c, v);
      if (c.swimHold > 0 && swimNear) {
        a = (c.swimHold - v) * 1.5; // keep the pace of the carriageway: do not close the opening
        if (a < acc) acc = a;
      }
      if (c.swimCapT > 0 && v > c.swimCap) {
        a = Math.max(-6, (c.swimCap - v) * 2); // controller yield (_swimControl)
        if (a < acc) acc = a;
      }
    }

    // ---- integrate
    acc = clamp(acc, -B_MAX, c.aMax);
    let nv = v + acc * dt;
    if (nv < 0) nv = 0;
    const dist = (v + nv) * 0.5 * dt;
    c.acc = acc;
    c.speed = nv;
    c.braking = acc < -0.8 || (nv < 0.4 && (c.waiting || bestGap < 8));

    if (c.inTurn) {
      c.u += dist / c.tLen;
      if (c.info2 && c.u > 0.62) {
        removeFrom(c.info2.lists[c.di2], c);
        c.info2 = null;
      }
      if (c.u >= 1) {
        c.d = c.tR2 + (c.u - 1) * c.tLen;
        this._endTurn(c);
      } else {
        const span = c.tR1 + c.tR2;
        c.d = -c.tR1 + c.u * span;
        c.dSec = c.dSec0 + c.u * span;
      }
    } else {
      c.d += dist;
      if (c.nEdge) {
        if (c.r1 + c.r2 > 1.5) {
          if (c.d >= c.stopD - c.half.z - 1.5 && (enter || c.d + c.half.z > c.stopD + 0.6)) this._beginTurn(c);
        } else if (c.d >= e.len && (enter || c.d > e.len + 0.6)) this._handover(c);
      } else if (c.d > e.len - c.half.z - 0.5) {
        c.d = e.len - c.half.z - 0.5;
        c.speed = 0;
      }
    }

    // ---- lateral
    e = c.edge;
    if (!c.inTurn) {
      if (c.dodge && (c.d > c.dodgeEnd || c.edge !== c.dodgeEdge)) {
        c.dodge = false;
        c.latT = this.roads.laneOffset(e, c.dir, c.lane);
      }
      this._laneLogic(c, dt);
      const goal = c.latT + (c.dodge ? 0 : c.nudge);
      if (c.latHold > 0) c.latHold -= dt;
      else if (c.lat !== goal) {
        const dl = dt * clamp(c.speed / 5, c.blocked || c.dodge ? 0.35 : 0, 1);
        if (dl > 0) {
          const om = 2 / LANE_CHANGE_TIME;
          const x = om * dl;
          const ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
          const change = c.lat - goal;
          const temp = (c.latV + om * change) * dl;
          c.latV = (c.latV - om * temp) * ex;
          c.lat = goal + (change + temp) * ex;
          if (Math.abs(c.lat - goal) < 0.01 && Math.abs(c.latV) < 0.02) {
            c.lat = goal;
            c.latV = 0;
          }
        }
      }
    }

    // ---- indicators
    let side = 0;
    if (c.inTurn) side = c.tSide;
    else if (c.turnSide !== 0 && c.nEdge && c.stopD - c.d < 70) side = c.turnSide;
    else if (Math.abs(c.lat - c.latT - c.nudge) > 0.25 && Math.abs(c.lat - c.latT) > 0.25) side = c.latT > c.lat ? 1 : -1;
    c.indL = side < 0;
    c.indR = side > 0;

    this._pose(c, dt);
  }

  /** Pass a stationary obstacle inside the carriageway (or over the centre line when it is clear). */
  _tryDodge(c, ob) {
    const e = c.edge;
    const sign = c.di === 0 ? 1 : -1;
    const ol = ob.lat * sign;
    if (Math.abs(ob.v) > 1) return;
    const pad = c.half.x + 0.6;
    const edgeLim = e.width / 2 - c.half.x - 0.15;
    const right = ol + ob.hw + pad;
    const left = ol - ob.hw - pad;
    let target = NaN;
    if (right <= edgeLim && (Math.abs(right - c.lat) <= Math.abs(left - c.lat) || left < -edgeLim)) target = right;
    else if (left >= -edgeLim) target = left;
    if (!(target === target)) return;
    // crossing into the opposing half: only when nothing is coming
    const opp = c.info.lists[1 - c.di];
    const lanesOpp = c.dir > 0 ? e.lanesB : e.lanesF;
    if (lanesOpp > 0 && target - c.half.x < this.roads.laneOffset(e, c.dir, 0) - e.width / (2 * (e.lanesF + e.lanesB))) {
      for (let i = 0; i < opp.length; i++) {
        const o = opp[i];
        const mine = e.len - o.d;
        if (mine > c.d - 6 && mine - c.d < 60 + o.speed * 5) return;
      }
    }
    if (!this._lcSafe(c, target)) return;
    c.dodge = true;
    c.dodgeEdge = e;
    c.dodgeEnd = (c.di === 0 ? ob.s : e.len - ob.s) + ob.hl + c.half.z + 3;
    c.latT = target;
    c.latHold = 0.4;
  }

  _beginTurn(c) {
    const e1 = c.edge, e2 = c.nEdge, dir2 = c.nDir, inf2 = c.nInfo;
    if (c.xNode) removeFrom(c.xNode.inside, c);
    c.xNode = c.node;
    if (c.xNode) c.xNode.inside.push(c);
    const roads = this.roads;
    const lanes2 = dir2 > 0 ? e2.lanesF : e2.lanesB;
    const nl = nextLane(c, c.lane, lanes2);
    const lat2 = roads.laneOffset(e2, dir2, nl);
    roads.sample(e2, dir2 > 0 ? c.r2 : e2.len - c.r2, S);
    const h3 = dir2 > 0 ? S.yaw : S.yaw + PI;
    const x0 = c.pos.x, z0 = c.pos.z, h0 = c.hdg;
    const x3 = S.x + Math.cos(h3) * lat2, z3 = S.z + Math.sin(h3) * lat2;
    let k = Math.hypot(x3 - x0, z3 - z0) * 0.38;
    if (Math.abs(c.turn) > 2.3 && k < 5) k = 5;
    const b = c.bz;
    b[0] = x0, b[1] = z0;
    b[2] = x0 + Math.sin(h0) * k, b[3] = z0 - Math.cos(h0) * k;
    b[4] = x3 - Math.sin(h3) * k, b[5] = z3 + Math.cos(h3) * k;
    b[6] = x3, b[7] = z3;
    let L = 0, px = x0, pz = z0;
    for (let i = 1; i <= 8; i++) {
      const u = i / 8, m = 1 - u;
      const x = m * m * m * b[0] + 3 * m * m * u * b[2] + 3 * m * u * u * b[4] + u * u * u * b[6];
      const z = m * m * m * b[1] + 3 * m * m * u * b[3] + 3 * m * u * u * b[5] + u * u * u * b[7];
      L += Math.hypot(x - px, z - pz);
      px = x, pz = z;
    }
    c.tLen = Math.max(L, 0.5);
    c.tR1 = e1.len - c.d;
    c.tR2 = c.r2;
    c.ty0 = c.pos.y;
    c.ty1 = S.y;
    c.tV = c.turnV;
    c.tSide = c.turnSide;
    // the edge being left becomes the secondary frame so followers still see the tail
    c.info2 = c.info;
    c.di2 = c.di;
    c.dSec0 = c.dSec = c.d;
    c.latSec = c.lat;
    // occupancy: right turns only merge into the kerb lane (ordered through the exit edge's list),
    // everything else crosses other streams and holds its quadrant of the junction
    c.tQuad = c.quad;
    c.tLeft = c.turnSide < 0;
    if ((c.turnSide > 0 && c.half.z <= 4) || c.ctl === CTL_NONE) c.tNode = null;
    else {
      const node = c.node;
      c.tNode = node;
      node.cnt[c.quad]++;
      if (c.tLeft) node.left[c.quad]++;
      node.lockT = this.time;
    }
    c.edge = e2;
    c.info = inf2;
    c.dir = dir2;
    c.di = dir2 > 0 ? 0 : 1;
    inf2.lists[c.di].push(c);
    c.lane = nl;
    c.lat = c.latT = lat2;
    c.latV = 0;
    c.dodge = false;
    c.inTurn = true;
    c.u = 0;
    c.d = -c.tR1;
    this._plan(c, false);
  }

  _endTurn(c) {
    c.inTurn = false;
    if (c.xNode) {
      removeFrom(c.xNode.inside, c);
      c.xNode = null;
    }
    if (c.info2) {
      removeFrom(c.info2.lists[c.di2], c);
      c.info2 = null;
    }
    const n = c.tNode;
    if (n) {
      if (n.cnt[c.tQuad] > 0) n.cnt[c.tQuad]--;
      if (c.tLeft && n.left[c.tQuad] > 0) n.left[c.tQuad]--;
      c.tNode = null;
    }
  }

  /** Node without a junction zone (split node, lane change of the road itself): carry on seamlessly. */
  _handover(c) {
    const e2 = c.nEdge, dir2 = c.nDir;
    const over = c.d - c.edge.len;
    const lanes2 = dir2 > 0 ? e2.lanesF : e2.lanesB;
    removeFrom(c.info.lists[c.di], c);
    c.edge = e2;
    c.info = c.nInfo;
    c.dir = dir2;
    c.di = dir2 > 0 ? 0 : 1;
    c.info.lists[c.di].push(c);
    c.d = over;
    c.lane = nextLane(c, c.lane, lanes2);
    c.latT = this.roads.laneOffset(e2, dir2, c.lane);
    c.dodge = false;
    this._plan(c, false);
  }

  _pose(c, dt) {
    let x, y, z, h, k;
    const v = c.speed;
    if (c.inTurn) {
      const u = c.u, m = 1 - u, b = c.bz;
      x = m * m * m * b[0] + 3 * m * m * u * b[2] + 3 * m * u * u * b[4] + u * u * u * b[6];
      z = m * m * m * b[1] + 3 * m * m * u * b[3] + 3 * m * u * u * b[5] + u * u * u * b[7];
      const dx = 3 * m * m * (b[2] - b[0]) + 6 * m * u * (b[4] - b[2]) + 3 * u * u * (b[6] - b[4]);
      const dz = 3 * m * m * (b[3] - b[1]) + 6 * m * u * (b[5] - b[3]) + 3 * u * u * (b[7] - b[5]);
      h = Math.atan2(dx, -dz);
      y = c.ty0 + (c.ty1 - c.ty0) * u;
      k = 1 - Math.exp(-(v * dt + 0.03) / 1.2);
      c.hdg += wrap(h - c.hdg) * k;
      c.yaw = c.hdg;
    } else {
      const e = c.edge;
      const hl = c.half.z;
      if (hl > 4) {
        // long vehicles (buses, semis): heading of the chord between two points under the body, so the
        // box does not swing across the neighbouring lanes at polyline kinks
        const a = hl * 0.8;
        let d0 = c.d - a, d1 = c.d + a;
        if (d0 < 0) d0 = 0;
        if (d1 > e.len) d1 = e.len;
        this.roads.sample(e, c.dir > 0 ? d0 : e.len - d0, S);
        const ax = S.x, az = S.z;
        this.roads.sample(e, c.dir > 0 ? d1 : e.len - d1, S);
        const bx = S.x - ax, bz = S.z - az;
        this.roads.sample(e, c.dir > 0 ? c.d : e.len - c.d, S);
        h = bx * bx + bz * bz > 1 ? Math.atan2(bx, -bz) : c.dir > 0 ? S.yaw : S.yaw + PI;
      } else {
        this.roads.sample(e, c.dir > 0 ? c.d : e.len - c.d, S);
        h = c.dir > 0 ? S.yaw : S.yaw + PI;
      }
      // low-pass the heading over ~2.5 m of travel: polyline kinks become smooth steering
      k = dt > 0 ? 1 - Math.exp(-(v * dt + 0.01) / 2.0) : 1;
      c.hdg += wrap(h - c.hdg) * k;
      x = S.x + Math.cos(c.hdg) * c.lat;
      z = S.z + Math.sin(c.hdg) * c.lat;
      y = S.y;
      // body yaw of the lateral move (long vehicles barely turn: their ends would sweep the next lane)
      c.yaw = c.hdg + Math.atan2(c.latV * clamp(v / 5, 0.3, 1), v > 4 ? v : 4) * (hl > 2.6 ? 2.6 / hl : 1);
    }
    const p = c.pos;
    if (dt > 0) {
      const moved = v * dt;
      if (moved > 0.02) c.pitch += (Math.atan2(y - p.y, moved) - c.pitch) * Math.min(1, dt * 8);
    }
    p.x = x;
    p.y = y;
    p.z = z;
    c.vel.x = Math.sin(c.yaw) * v;
    c.vel.y = 0;
    c.vel.z = -Math.cos(c.yaw) * v;
  }

  // ------------------------------------------------------------------ crashes

  /** Collision entry point: impulse in N*s (world), point of contact, the object that hit us. */
  hit(c, impulse, point, by) {
    if (!c.active) return;
    const first = c.state !== 'crashed';
    if (first) {
      this._leaveGraph(c);
      c.state = 'crashed';
      c.hazard = true;
      c.indL = c.indR = false;
      c.braking = true;
      c.crashT = 0;
      c.w = 0;
      c.remote = false;
      this.crashedCount++;
    }
    c.rest = false;
    let ix = impulse ? impulse.x || 0 : 0;
    let iz = impulse ? impulse.z || 0 : 0;
    let dvx = ix / c.mass, dvz = iz / c.mass;
    const dv = Math.hypot(dvx, dvz);
    if (dv > 40) dvx *= 40 / dv, dvz *= 40 / dv;
    else if (dv < 0.8 && by && by.vel) {
      // impulse missing or tiny: borrow a share of the relative velocity so the hit still reads
      dvx = (by.vel.x - c.vel.x) * 0.35;
      dvz = (by.vel.z - c.vel.z) * 0.35;
      ix = dvx * c.mass;
      iz = dvz * c.mass;
    }
    c.vel.x += dvx;
    c.vel.z += dvz;
    const rx = (point ? point.x : c.pos.x) - c.pos.x;
    const rz = (point ? point.z : c.pos.z) - c.pos.z;
    const inertia = (c.mass * (c.half.x * c.half.x + c.half.z * c.half.z) * 4) / 12;
    c.w = clamp(c.w + (rx * iz - rz * ix) / inertia, -6, 6);
    if (first && this.onCrash) this.onCrash(c, by);
  }

  _crashed(c, dt) {
    c.crashT += dt;
    if (c.rest) return;
    const p = c.pos, vel = c.vel;
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    let vf = vel.x * fx + vel.z * fz; // along the body (locked wheels)
    let vr = -vel.x * fz + vel.z * fx; // sideways slide
    const df = 5.5 * dt, dr = 8.5 * dt;
    vf = Math.abs(vf) <= df ? 0 : vf - Math.sign(vf) * df;
    vr = Math.abs(vr) <= dr ? 0 : vr - Math.sign(vr) * dr;
    vel.x = fx * vf - fz * vr;
    vel.z = fz * vf + fx * vr;
    const dw = (2.2 + Math.abs(c.w) * 1.2) * dt;
    c.w = Math.abs(c.w) <= dw ? 0 : c.w - Math.sign(c.w) * dw;
    p.x += vel.x * dt;
    p.z += vel.z * dt;
    c.yaw = wrap(c.yaw + c.w * dt);
    c.hdg = c.yaw;
    const sp = Math.hypot(vel.x, vel.z);
    c.speed = vf;
    c.pitch *= Math.max(0, 1 - dt * 4);
    const world = this.world;
    if (world) {
      if (sp > 0.3 && world.obstacles) this._walls.length = 0, this._bounce(c, world);
      if (world.ground) p.y = world.ground(p.x, p.z, p.y + 1, G).y;
    }
    if (sp < 0.12 && Math.abs(c.w) < 0.05) {
      vel.x = vel.z = 0;
      c.w = 0;
      c.speed = 0;
      c.rest = true;
    }
  }

  /** Two circles (front / rear) against the static wall segments around the car. */
  _bounce(c, world) {
    const p = c.pos, vel = c.vel;
    const r = c.half.x + 0.1;
    const reach = c.half.z + r;
    const walls = this._walls;
    const n = world.obstacles(p.x - reach, p.z - reach, p.x + reach, p.z + reach, walls);
    if (!(n > 0)) return;
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    const off = Math.max(0, c.half.z - c.half.x);
    for (let side = -1; side <= 1; side += 2) {
      const cx = p.x + fx * off * side, cz = p.z + fz * off * side;
      for (let i = 0; i < n; i++) {
        const s = walls[i];
        if (s.y1 !== undefined && (s.y1 < p.y + 0.2 || s.y0 > p.y + c.half.y * 2)) continue;
        const sx = s.x2 - s.x1, sz = s.z2 - s.z1;
        const l2 = sx * sx + sz * sz;
        let t = l2 > 0 ? ((cx - s.x1) * sx + (cz - s.z1) * sz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        let nx = cx - (s.x1 + sx * t), nz = cz - (s.z1 + sz * t);
        const d = Math.hypot(nx, nz);
        if (d >= r || d < 1e-5) continue;
        nx /= d;
        nz /= d;
        p.x += nx * (r - d);
        p.z += nz * (r - d);
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          vel.x -= nx * vn * 1.3; // restitution 0.3
          vel.z -= nz * vn * 1.3;
          vel.x *= 0.9;
          vel.z *= 0.9;
          c.w += clamp(((cx - p.x) * nz - (cz - p.z) * nx) * -vn * 0.12, -2, 2);
        }
      }
    }
  }

  /** A sliding wreck (or a car that could not stop for one) takes the cars it touches with it. */
  _pileUps() {
    const cars = this.vehicles;
    for (let i = 0; i < cars.length; i++) {
      const m = cars[i];
      if (m.state !== 'crashed') continue;
      for (let j = 0; j < cars.length; j++) {
        const o = cars[j];
        if (o === m || o.state === 'remote' || (o.state === 'crashed' && (j < i || (o.rest && m.rest)))) continue;
        const rvx = m.vel.x - o.vel.x, rvz = m.vel.z - o.vel.z;
        const rel = Math.hypot(rvx, rvz);
        if (rel < 2.5 || !obbOverlap(m, o)) continue;
        // perfectly plastic exchange along the line of centres
        let nx = o.pos.x - m.pos.x, nz = o.pos.z - m.pos.z;
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl;
        nz /= nl;
        const closing = rvx * nx + rvz * nz;
        if (closing <= 0) continue;
        const j0 = (closing * 1.2 * m.mass * o.mass) / (m.mass + o.mass);
        IMP.x = nx * j0;
        IMP.z = nz * j0;
        PT.x = (m.pos.x + o.pos.x) / 2;
        PT.z = (m.pos.z + o.pos.z) / 2;
        this.hit(o, IMP, PT, m);
        IMP.x = -IMP.x;
        IMP.z = -IMP.z;
        this.hit(m, IMP, PT, o);
      }
    }
  }

  // ------------------------------------------------------------------ frame

  /** Advance the simulation. Cars flagged `far` are updated every other step with twice the dt. */
  step(dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    this.tick++;
    this._projectObstacles();
    const cars = this.vehicles;
    const odd = this.tick & 1;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.state === 'drive') {
        if (c.far) {
          c.skip += dt;
          if ((c.slot & 1) !== odd) continue;
          this._drive(c, c.skip);
          c.skip = 0;
        } else {
          this._drive(c, c.skip > 0 ? dt + c.skip : dt);
          c.skip = 0;
        }
      } else if (c.state === 'crashed') this._crashed(c, dt);
    }
    if (this.crashedCount > 0) this._pileUps();
    if (this.level === 'swimmable') this._swimControl();
    if ((this.tick & 7) === 0) this.measure();
  }

  /**
   * Swimmable controller, every tick, on every carriageway with a car within SWIM_NEAR of the player, covered
   * stretches only (see _swimCovered). Two invariants (swim.js): no wall (every lane occupied inside a window G),
   * and no pair alongside in neighbouring lanes closer than SQUEEZE_GAP body to body.
   *  1. predicted breach (positions SWIM_PRED s ahead at the current speeds, G with a margin): the yielding car is
   *     the rearmost member of the wall / pair (tie: higher lane index); it gets a speed cap below the slowest other
   *     member for SWIM_CAP_T s, so the gap opens at >= SWIM_CAP_DV m/s. Deterministic: exactly one car yields.
   *  2. actual breach now (real G): the rearmost member is removed when the player cannot see it (isVisible hook);
   *     otherwise it brakes hard (counted in diag.swimLate).
   */
  _swimControl() {
    const D = this.diag;
    const cars = this.vehicles;
    const lists = this._swimLists || (this._swimLists = []);
    lists.length = 0;
    const seen = this._swimSeen || (this._swimSeen = new Set());
    seen.clear();
    let vs = 0, vn = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.swimCapT > 0) c.swimCapT--;
      if (c.state !== 'drive' || c.inTurn || c.remote || !c.info) continue;
      const fx = c.pos.x - this.focusX, fz = c.pos.z - this.focusZ;
      const r2 = fx * fx + fz * fz;
      if (r2 > SWIM_NEAR2) continue;
      if (r2 < 250 * 250) { vs += c.speed; vn++; }
      const list = c.info.lists[c.di];
      if (!seen.has(list)) { seen.add(list); lists.push(list); }
    }
    // upstream cars: the last SWIM_JOIN m of the edge before, mapped onto the next edge at d - len (< 0), so a
    // wall forming across a join (handover, arrivals) is seen and an opening carries across the join
    const up = this._swimUp || (this._swimUp = new Map());
    for (const arr of up.values()) arr.length = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.state !== 'drive' || c.inTurn || c.remote || !c.info || !c.nInfo || !c.nEdge || c.nInfo === c.info) continue;
      const rem = c.edge.len - c.d;
      if (rem > SWIM_JOIN || rem < -1) continue;
      const fx = c.pos.x - this.focusX, fz = c.pos.z - this.focusZ;
      if (fx * fx + fz * fz > SWIM_NEAR2) continue;
      const lst = c.nInfo.lists[c.nDir > 0 ? 0 : 1];
      let arr = up.get(lst);
      if (!arr) up.set(lst, (arr = []));
      arr.push(c);
      if (!seen.has(lst)) { seen.add(lst); lists.push(lst); }
    }
    const mean = vn ? vs / vn : 0;
    this._swimDvC = Math.max(0, this.focusV - mean) + 3; // the guarantee's dv (+3) used by measure()
    // the controller plans for the player's speed plus what he gains in SWIM_PRED s, and SWIM_DESIGN_V at least:
    // accelerating must not turn legal spacing into walls instantly
    const dv = Math.max(0, Math.max(this.focusV + SWIM_GAIN, SWIM_DESIGN_V) - mean) + 3;
    for (let k = 0; k < lists.length; k++) this._swimList(lists[k], up.get(lists[k]), dv, D);
  }

  /** True when this car is on the part of the carriageway the swimmable guarantee covers. */
  _swimCovered(c) {
    if (c.inTurn || c.dodge || c.state !== 'drive') return false;
    return c.d > SWIM_JUNCTION && c.edge.len - c.d > SWIM_JUNCTION;
  }

  _swimList(list, upCars, dv, D) {
    const nUp = upCars ? upCars.length : 0;
    if (list.length + nUp < 2) return;
    let e = null, dir = 1;
    for (let i = 0; i < list.length && !e; i++) if (list[i].edge && !list[i].inTurn) { e = list[i].edge; dir = list[i].dir; }
    if (!e && nUp) { e = upCars[0].nEdge; dir = upCars[0].nDir; }
    if (!e) return;
    const lanes = dir > 0 ? e.lanesF : e.lanesB;
    if (!(lanes > 0)) return;
    const laneW = e.width / Math.max(1, e.lanesF + e.lanesB);
    // proxies: every car driving on this carriageway (entry / exit stretches included, turning / dodging cars not)
    // plus the upstream cars; only covered ones are ever braked hard in sight (_swimLate)
    const W = this._swimW || (this._swimW = []);
    const pool = this._swimPool || (this._swimPool = []);
    W.length = 0;
    let n = 0;
    const add = (c, d, lane, isUp) => {
      let p = pool[n];
      if (!p) pool[n] = p = { c: null, d: 0, speed: 0, half: null, lane: 0, lat: 0, latT: 0, up: false, cov: false };
      n++;
      p.c = c; p.d = d; p.speed = c.speed; p.half = c.half; p.lane = Math.min(lanes - 1, Math.max(0, lane));
      p.lat = c.lat; p.latT = c.latT; p.up = isUp; p.cov = !isUp && this._swimCovered(c);
      W.push(p);
    };
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.edge !== e || c.inTurn || c.dodge || c.state !== 'drive') continue;
      add(c, c.d, c.lane, false);
    }
    for (let i = 0; i < nUp; i++) {
      const c = upCars[i];
      if (!c.active || !c.edge || c.state !== 'drive' || c.inTurn) continue; // culled / turned earlier this tick
      const ts = c.turnSide;
      add(c, c.d - c.edge.len, ts > 0 ? lanes - 1 : ts < 0 ? 0 : c.lane, true);
    }
    if (W.length < 2) return;
    W.sort((a, b) => a.d - b.d);
    const Gp = (lanes <= 1 ? 2 * 4.6 + 8 + dv : 4.6 + 6 + 0.6 * dv) + SWIM_MARGIN;
    const dvR = Math.max(0, (this._swimDvC || 3) - 3); // the real dv: breaches "now" are judged with it
    const Gn = lanes <= 1 ? 2 * 4.6 + 8 + dvR : 4.6 + 6 + 0.6 * dvR;
    // ---- 1. predicted (and current, with margin) walls / short headways
    for (let pass = 0; pass < 2; pass++) {
      const T = pass === 0 ? 0 : SWIM_PRED;
      if (lanes <= 1) {
        for (let i = 1; i < W.length; i++) {
          const r = W[i - 1], f = W[i];
          const gp = f.d + f.speed * T - f.half.z - (r.d + r.speed * T + r.half.z);
          if (gp < Gp) this._swimYield(r.c, f.speed, D);
          if (pass === 0 && f.d - f.half.z - r.d - r.half.z < Gn) this._swimLate(r.c, D, r.cov);
        }
        continue;
      }
      for (let i = 0; i < W.length; i++) {
        // window starting at this car's rear end at the predicted positions
        const a = W[i].d + W[i].speed * T - W[i].half.z;
        let mask = 0, rear = null, vOther = Infinity;
        for (let j = 0; j < W.length; j++) {
          const o = W[j];
          const oa = o.d + o.speed * T - o.half.z, ob = oa + 2 * o.half.z;
          if (oa <= a + Gp && ob >= a) {
            mask |= 1 << Math.min(lanes - 1, o.lane);
            if (rear === null || o.d < rear.d || (o.d === rear.d && o.lane > rear.lane)) rear = o;
          }
        }
        if (mask !== (1 << lanes) - 1 || rear === null) continue;
        for (let j = 0; j < W.length; j++) {
          const o = W[j];
          const oa = o.d + o.speed * T - o.half.z;
          if (o !== rear && oa <= a + Gp && oa + 2 * o.half.z >= a && o.speed < vOther) vOther = o.speed;
        }
        this._swimYield(rear.c, vOther, D);
      }
    }
    // actual wall now at the real G
    if (lanes >= 2) {
      for (let i = 0; i < W.length; i++) {
        const a = W[i].d - W[i].half.z - 1;
        let mask = 0, rear = null;
        for (let j = 0; j < W.length; j++) {
          const o = W[j];
          if (o.d - o.half.z <= a + Gn + 1 && o.d + o.half.z >= a) {
            mask |= 1 << Math.min(lanes - 1, o.lane);
            if (rear === null || o.d < rear.d || (o.d === rear.d && o.lane > rear.lane)) rear = o;
          }
        }
        if (mask === (1 << lanes) - 1 && rear !== null) { this._swimLate(rear.c, D, rear.cov); break; }
      }
      // ---- 2. squeeze pairs in neighbouring lanes
      for (let i = 0; i < W.length; i++) {
        const c = W[i];
        for (let j = i + 1; j < W.length; j++) {
          const o = W[j]; // o.d >= c.d: c is the rear one
          const along = o.d - o.half.z - (c.d + c.half.z);
          const closing = Math.max(0, c.speed - o.speed);
          if (along > SQUEEZE_ALONG + closing * SWIM_PRED + 2) break;
          if (c.up || o.up) continue; // lateral offsets of two edges are not comparable
          const adT = Math.abs(c.latT - o.latT);
          const ad = Math.abs(c.lat - o.lat);
          if (adT < laneW * 0.5 && ad < laneW * 0.5) continue;
          if (adT > laneW * 1.5 && ad > laneW * 1.5) continue;
          const roomC = Math.max(0, laneW / 2 - c.half.x - SQUEEZE_EDGE);
          const roomO = Math.max(0, laneW / 2 - o.half.x - SQUEEZE_EDGE);
          const best = adT - c.half.x - o.half.x + roomC + roomO;
          const now = ad - c.half.x - o.half.x;
          const rear = c.d < o.d || (c.d === o.d && c.lane > o.lane) ? c : o;
          const front = rear === c ? o : c;
          if (best < SQUEEZE_GAP + 0.1 || now < SQUEEZE_GAP + 0.05) this._swimYield(rear.c, front.speed, D);
          if (along < 0 && ad >= laneW * 0.5 && now < SQUEEZE_GAP) this._swimLate(rear.c, D, rear.cov);
        }
      }
    }
  }

  _swimYield(c, vFront, D) {
    // relative to the car it yields to only (never to its own speed: that would ratchet down to a standstill)
    // a new yield starts below the slower of the two; a running one only follows the front car's speed
    // floor: a yield never takes a car below SWIM_FLOOR x its desired speed (chains of yields across joins otherwise
    // crawl to a standstill on an open highway); a wall it cannot open that way is left to _swimLate
    const cap = Math.max(SWIM_FLOOR * (c.vWant || 0), (c.swimCapT > 0 ? vFront : Math.min(vFront, c.speed)) - SWIM_CAP_DV);
    if (!(c.swimCapT > 0) || cap < c.swimCap) {
      c.swimCap = cap;
      D.holds++;
    }
    c.swimCapT = SWIM_CAP_TICKS;
  }

  /** Breach already there: remove the rear car out of the player's sight, else brake it hard. */
  _swimLate(c, D, cov = true) {
    if (!c.active) return;
    const vis = this.isVisible ? this.isVisible(c.pos.x, c.pos.y + 1, c.pos.z, 5) : true;
    if (!vis) {
      D.swimCulls = (D.swimCulls || 0) + 1;
      this.remove(c);
      return;
    }
    if (!cov) D.swimLateEntry = (D.swimLateEntry || 0) + 1; // entry / exit stretch or upstream edge: braked the same way
    D.swimLate = (D.swimLate || 0) + 1;
    // in sight: brake firmly once per SWIM_CAP_TICKS, never below SWIM_FLOOR x its desired speed (repeated, speed - 5
    // ratchets a car to a standstill on an open highway)
    if (!(c.swimCapT > 0) || c.swimCapT < SWIM_CAP_TICKS / 2) {
      c.swimCap = Math.max(SWIM_FLOOR * (c.vWant || 0), c.speed - 2 * SWIM_CAP_DV);
      c.swimCapT = SWIM_CAP_TICKS;
    }
  }
}

const IMP = { x: 0, y: 0, z: 0 };
const PT = { x: 0, y: 0, z: 0 };
