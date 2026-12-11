// Whole-region routing graph (data/nav.bin, docs/ARCHITECTURE.md 2.6): lazy loader + A* router.
// No three, no DOM: `NavGraph` also runs in Node (tools/nav_test.mjs) and in workers.
//
// Public surface:
//   loadNav(url?) -> Promise<NavGraph>      fetches + parses once (shared promise); fills `nav`
//   nav                                     singleton facade: nav.ready, nav.graph, nav.load(),
//                                           nav.route(from, to, opts), nav.nearestNode(x, z, maxDist),
//                                           nav.nodeXZ(i, out), nav.adj   (null / -1 until loaded)
//   class NavGraph(arrayBuffer)
//     nodeCount, edgeCount, names[]
//     nodeX/nodeZ/nodeY Float32Array, nodeFlags Uint16Array (bit0 signal, 1 stop, 2 junction, 3 dead end)
//     edgeA/edgeB Uint32Array (node indices), edgeLen Float32Array (m), edgeCls/edgeSpeed/edgeLanesF/
//     edgeLanesB Uint8Array, edgeFlags/edgeName Uint16Array, edgeId Uint32Array, edgeBx/edgeBz Uint8Array
//     edgeClosed Uint8Array: 1 = closed to routing (bit 0 of the record's reserved field; the median
//         crossovers of the George Massey Tunnel counterflow system, set by tools/hw99_patch.mjs and
//         pipeline/roads_write.py). Such an edge is never part of a route and does not connect components.
//     adj = { start: Uint32Array(n+1), node: Uint32Array, edge: Uint32Array, cost: Float32Array (s) }
//         CSR of DIRECTED arcs (the B->A arc of a oneway edge is absent; arcs of a closed edge cost Infinity)
//     nearestNode(x, z, maxDist = Infinity, mainOnly = true) -> node index | -1
//     nodeXZ(i, out = {}) -> {x, z, y}
//     route(from, to, opts) -> { nodes: [idx], edges: [edgeIdx], length (m), time (s), points: [x, z, ...] } | null
//         from / to: {x, z}, [x, z] or a node index. A* on travel time, honours oneway.
//         opts.maxVisited (default: all), opts.avoidNoTraffic (default true: such roads cost 4x),
//         opts.exact (force the optimal route), opts.weight (>1: faster, route at most weight x optimal;
//         default graph.defaultWeight = 1 below 60k nodes, 1.6 above)
import { dataUrl, fetchBin } from '../core/loader.js';

const NAV_MAGIC = 0x56414e56; // 'VNAV'
const F_ONEWAY = 1, F_NO_TRAFFIC = 64;
const R_CLOSED = 1; // reserved field of the edge record (26-byte records only)
const NODE_SIGNAL = 1, NODE_STOP = 2;
const SIGNAL_COST = 5; // s added when arriving at a signalised node
const STOP_COST = 3;
const NO_TRAFFIC_FACTOR = 4;
const GRID = 128; // m, nearest-node hash cell
const NODE_BYTES = 12;
// The field list of ARCHITECTURE 2.6 (u32 a, u32 b, u16 length, u8 cls, u8 speed, u8 lanesF, u8 lanesB,
// u16 flags, u16 nameIdx, u32 id, u8 bx, u8 bz, u16 reserved) adds up to 26 bytes; its "= 24 bytes" is a
// miscount and pipeline/roads_write.py writes 26. The record size is taken from the file length when
// that is unambiguous, so a 24-byte writer would be read correctly too.
const EDGE_BYTES = 26;

export class NavGraph {
  constructor(buf) {
    const dv = new DataView(buf);
    if (dv.byteLength < 24 || dv.getUint32(0, true) !== NAV_MAGIC) throw new Error('nav: bad magic');
    const version = dv.getUint16(4, true);
    if (version !== 1) throw new Error('nav: unsupported version ' + version);
    const n = dv.getUint32(8, true), m = dv.getUint32(12, true);
    const nameCount = dv.getUint32(16, true), namesBytes = dv.getUint32(20, true);
    this.nodeCount = n;
    this.edgeCount = m;
    const u8 = new Uint8Array(buf);
    const td = new TextDecoder();
    this.names = new Array(nameCount);
    let o = 24;
    for (let i = 0; i < nameCount; i++) {
      const l = u8[o++];
      this.names[i] = l ? td.decode(u8.subarray(o, o + l)) : '';
      o += l;
    }
    o = 24 + namesBytes;
    const rest = dv.byteLength - o - n * NODE_BYTES;
    const stride = m > 0 && rest === m * 24 ? 24 : EDGE_BYTES;
    if (rest < m * stride) throw new Error('nav: truncated file');

    const nx = (this.nodeX = new Float32Array(n));
    const nz = (this.nodeZ = new Float32Array(n));
    const ny = (this.nodeY = new Float32Array(n));
    const nf = (this.nodeFlags = new Uint16Array(n));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++, o += NODE_BYTES) {
      const x = dv.getInt32(o, true) * 0.125, z = dv.getInt32(o + 4, true) * 0.125;
      nx[i] = x;
      nz[i] = z;
      ny[i] = dv.getInt16(o + 8, true) * 0.05;
      nf[i] = dv.getUint16(o + 10, true);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const ea = (this.edgeA = new Uint32Array(m)), eb = (this.edgeB = new Uint32Array(m));
    const el = (this.edgeLen = new Float32Array(m));
    this.edgeCls = new Uint8Array(m);
    const es = (this.edgeSpeed = new Uint8Array(m));
    this.edgeLanesF = new Uint8Array(m);
    this.edgeLanesB = new Uint8Array(m);
    const ef = (this.edgeFlags = new Uint16Array(m));
    this.edgeName = new Uint16Array(m);
    this.edgeId = new Uint32Array(m);
    this.edgeBx = new Uint8Array(m);
    this.edgeBz = new Uint8Array(m);
    const closed = (this.edgeClosed = new Uint8Array(m));
    let vmax = 1;
    const deg = new Uint32Array(n + 1);
    for (let i = 0; i < m; i++, o += stride) {
      const a = (ea[i] = dv.getUint32(o, true)), b = (eb[i] = dv.getUint32(o + 4, true));
      el[i] = dv.getUint16(o + 8, true) * 0.5;
      this.edgeCls[i] = u8[o + 10];
      es[i] = u8[o + 11] || 30;
      this.edgeLanesF[i] = u8[o + 12];
      this.edgeLanesB[i] = u8[o + 13];
      ef[i] = dv.getUint16(o + 14, true);
      this.edgeName[i] = dv.getUint16(o + 16, true);
      this.edgeId[i] = dv.getUint32(o + 18, true);
      this.edgeBx[i] = u8[o + 22];
      this.edgeBz[i] = u8[o + 23];
      if (stride >= 26 && dv.getUint16(o + 24, true) & R_CLOSED) closed[i] = 1;
      if (a >= n || b >= n) throw new Error('nav: edge refers to a missing node');
      if (es[i] > vmax) vmax = es[i];
      deg[a]++;
      if (!(ef[i] & F_ONEWAY)) deg[b]++;
    }
    this.maxSpeed = vmax / 3.6; // m/s, makes the A* heuristic admissible

    // CSR adjacency of directed arcs
    const start = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
    const arcs = start[n];
    const an = new Uint32Array(arcs), ae = new Uint32Array(arcs), ac = new Float32Array(arcs);
    const cur = start.slice(0, n);
    const arc = (from, to, e) => {
      const k = cur[from]++;
      an[k] = to;
      ae[k] = e;
      let c = el[e] / (es[e] / 3.6);
      if (nf[to] & NODE_SIGNAL) c += SIGNAL_COST;
      else if (nf[to] & NODE_STOP) c += STOP_COST;
      ac[k] = closed[e] ? Infinity : c; // kept in the CSR (arc count = 2 x edges - oneway), never taken
    };
    for (let i = 0; i < m; i++) {
      arc(ea[i], eb[i], i);
      if (!(ef[i] & F_ONEWAY)) arc(eb[i], ea[i], i);
    }
    this.adj = { start, node: an, edge: ae, cost: ac };

    // weakly connected components (so snapping can avoid isolated fragments). Closed edges connect nothing:
    // a node that hangs on closed edges only is its own fragment and is never snapped to.
    const comp = (this.component = new Int32Array(n).fill(-1));
    const und = new Uint32Array(n + 1);
    for (let i = 0; i < m; i++) {
      if (closed[i]) continue;
      und[ea[i] + 1]++;
      und[eb[i] + 1]++;
    }
    for (let i = 0; i < n; i++) und[i + 1] += und[i];
    const un = new Uint32Array(m * 2);
    const uc = und.slice(0, n);
    for (let i = 0; i < m; i++) {
      if (closed[i]) continue;
      un[uc[ea[i]]++] = eb[i];
      un[uc[eb[i]]++] = ea[i];
    }
    const stack = new Uint32Array(n);
    let best = -1, bestSize = 0, comps = 0;
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      let sp = 0, size = 0;
      stack[sp++] = s;
      comp[s] = comps;
      while (sp) {
        const v = stack[--sp];
        size++;
        for (let k = und[v]; k < und[v + 1]; k++) {
          const w = un[k];
          if (comp[w] < 0) {
            comp[w] = comps;
            stack[sp++] = w;
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = comps;
      }
      comps++;
    }
    this.mainComponent = best;
    this.componentCount = comps;

    // node hash grid
    this._gx0 = n ? Math.floor(x0 / GRID) * GRID : 0;
    this._gz0 = n ? Math.floor(z0 / GRID) * GRID : 0;
    this._gnx = n ? Math.floor((x1 - this._gx0) / GRID) + 1 : 1;
    this._gnz = n ? Math.floor((z1 - this._gz0) / GRID) + 1 : 1;
    const cs = new Uint32Array(this._gnx * this._gnz + 1);
    const cellOf = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const c = Math.floor((nz[i] - this._gz0) / GRID) * this._gnx + Math.floor((nx[i] - this._gx0) / GRID);
      cellOf[i] = c;
      cs[c + 1]++;
    }
    for (let i = 0; i < cs.length - 1; i++) cs[i + 1] += cs[i];
    const items = new Uint32Array(n);
    const cc = cs.slice(0, cs.length - 1);
    for (let i = 0; i < n; i++) items[cc[cellOf[i]]++] = i;
    this._cellStart = cs;
    this._cellItems = items;

    // A* scratch (reused by every query: no per-query allocation)
    this._g = new Float32Array(n);
    this._prev = new Int32Array(n);
    this._prevEdge = new Int32Array(n);
    this._seen = new Uint32Array(n);
    this._closed = new Uint32Array(n);
    this._gen = 0;
    this._heapNode = new Int32Array(4096);
    this._heapKey = new Float32Array(4096);
    this.lastVisited = 0;
    // Exact search on small graphs; on region-sized ones a mildly weighted heuristic keeps
    // cross-region queries well under 100 ms (see route()). Override per call with opts.exact / opts.weight.
    this.defaultWeight = n > 60000 ? 1.6 : 1;
  }

  nodeXZ(i, out = {}) {
    out.x = this.nodeX[i];
    out.z = this.nodeZ[i];
    out.y = this.nodeY[i];
    return out;
  }

  /** Nearest node (optionally only of the main connected component). Returns -1 when none within maxDist. */
  nearestNode(x, z, maxDist = Infinity, mainOnly = true) {
    const nx = this.nodeX, nz = this.nodeZ, comp = this.component, main = this.mainComponent;
    const gnx = this._gnx, gnz = this._gnz, cs = this._cellStart, items = this._cellItems;
    const cx = Math.floor((x - this._gx0) / GRID), cz = Math.floor((z - this._gz0) / GRID);
    let best = -1, bd = maxDist * maxDist;
    const maxRing = Math.max(gnx, gnz) + Math.max(0, -cx, -cz, cx - gnx, cz - gnz) + 1;
    for (let r = 0; r <= maxRing; r++) {
      // every cell of ring r is at least (r - 1) * GRID away
      if (best >= 0 && (r - 1) * GRID > Math.sqrt(bd)) break;
      if (r > 1 && (r - 1) * GRID > maxDist) break;
      const zA = cz - r, zB = cz + r, xA = cx - r, xB = cx + r;
      for (let iz = zA; iz <= zB; iz++) {
        if (iz < 0 || iz >= gnz) continue;
        const edgeRow = iz === zA || iz === zB;
        for (let ix = xA; ix <= xB; ix += edgeRow ? 1 : Math.max(1, xB - xA)) {
          if (ix < 0 || ix >= gnx) continue;
          const c = iz * gnx + ix;
          for (let k = cs[c]; k < cs[c + 1]; k++) {
            const i = items[k];
            if (mainOnly && comp[i] !== main) continue;
            const dx = nx[i] - x, dz = nz[i] - z;
            const d = dx * dx + dz * dz;
            if (d < bd) {
              bd = d;
              best = i;
            }
          }
        }
      }
    }
    return best;
  }

  _resolve(p) {
    if (typeof p === 'number') return p >= 0 && p < this.nodeCount ? p : -1;
    if (Array.isArray(p)) return this.nearestNode(p[0], p[1]);
    return p ? this.nearestNode(p.x, p.z) : -1;
  }

  /** A* on travel time. Returns null when either end cannot be snapped or no path exists. */
  route(from, to, opts = {}) {
    const s = this._resolve(from), t = this._resolve(to);
    if (s < 0 || t < 0) return null;
    const { start, node: an, edge: ae, cost: ac } = this.adj;
    const nx = this.nodeX, nz = this.nodeZ, ef = this.edgeFlags;
    const g = this._g, prev = this._prev, prevEdge = this._prevEdge, seen = this._seen, closed = this._closed;
    const gen = ++this._gen;
    const tx = nx[t], tz = nz[t];
    // f = g + weight * straightLine / maxSpeed. weight 1 is exact A*; larger values search far fewer
    // nodes and return a route at most `weight` times slower than the optimum (in practice ~1 %).
    const inv = (opts.weight > 1 ? opts.weight : opts.exact ? 1 : this.defaultWeight) / this.maxSpeed;
    const penal = opts.avoidNoTraffic === false ? 1 : NO_TRAFFIC_FACTOR;
    const maxVisited = opts.maxVisited || Infinity;
    // binary min-heap on (key, node) in two typed arrays, lazy deletion; everything inline (hot loop)
    let hn = this._heapNode, hk = this._heapKey, hs = 1;
    g[s] = 0;
    prev[s] = -1;
    prevEdge[s] = -1;
    seen[s] = gen;
    hn[0] = s;
    hk[0] = 0;
    let visited = 0, found = false;
    while (hs > 0) {
      const v = hn[0];
      hs--;
      if (hs > 0) {
        const ln = hn[hs], lk = hk[hs];
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= hs) break;
          if (c + 1 < hs && hk[c + 1] < hk[c]) c++;
          if (hk[c] >= lk) break;
          hn[i] = hn[c];
          hk[i] = hk[c];
          i = c;
        }
        hn[i] = ln;
        hk[i] = lk;
      }
      if (closed[v] === gen) continue;
      closed[v] = gen;
      if (v === t) {
        found = true;
        break;
      }
      if (++visited > maxVisited) break;
      const gv = g[v];
      for (let k = start[v], ke = start[v + 1]; k < ke; k++) {
        const w = an[k];
        if (closed[w] === gen) continue;
        const e = ae[k];
        const c = gv + (ef[e] & F_NO_TRAFFIC ? ac[k] * penal : ac[k]);
        if (c === Infinity) continue; // closed edge
        if (seen[w] === gen && c >= g[w]) continue;
        seen[w] = gen;
        g[w] = c;
        prev[w] = v;
        prevEdge[w] = e;
        const hx = nx[w] - tx, hz = nz[w] - tz;
        const key = c + Math.sqrt(hx * hx + hz * hz) * inv;
        if (hs === hn.length) {
          const a = new Int32Array(hs * 2), b = new Float32Array(hs * 2);
          a.set(hn);
          b.set(hk);
          hn = a;
          hk = b;
        }
        let i = hs++;
        while (i > 0) {
          const pi = (i - 1) >> 1;
          if (hk[pi] <= key) break;
          hn[i] = hn[pi];
          hk[i] = hk[pi];
          i = pi;
        }
        hn[i] = w;
        hk[i] = key;
      }
    }
    this._heapNode = hn;
    this._heapKey = hk;
    this.lastVisited = visited;
    if (!found) return null;
    const nodes = [], edges = [];
    let length = 0;
    for (let v = t; v >= 0; v = prev[v]) {
      nodes.push(v);
      if (prevEdge[v] >= 0) {
        edges.push(prevEdge[v]);
        length += this.edgeLen[prevEdge[v]];
      }
    }
    nodes.reverse();
    edges.reverse();
    const points = new Array(nodes.length * 2);
    for (let i = 0; i < nodes.length; i++) {
      points[i * 2] = nx[nodes[i]];
      points[i * 2 + 1] = nz[nodes[i]];
    }
    return { nodes, edges, length, time: g[t], points };
  }
}

let navPromise = null;

/** Facade used by game code; everything is inert until loadNav() resolved. */
export const nav = {
  ready: false,
  graph: null,
  load: (url) => loadNav(url),
  route(from, to, opts) {
    return this.graph ? this.graph.route(from, to, opts) : null;
  },
  nearestNode(x, z, maxDist, mainOnly) {
    return this.graph ? this.graph.nearestNode(x, z, maxDist, mainOnly) : -1;
  },
  nodeXZ(i, out) {
    return this.graph ? this.graph.nodeXZ(i, out) : null;
  },
  get adj() {
    return this.graph ? this.graph.adj : null;
  },
};

/** Fetch + parse data/nav.bin once. Rejects (and may be retried) when the file is missing. */
export function loadNav(url = dataUrl('nav.bin')) {
  if (!navPromise) {
    navPromise = fetchBin(url)
      .then((buf) => {
        nav.graph = new NavGraph(buf);
        nav.ready = true;
        return nav.graph;
      })
      .catch((err) => {
        navPromise = null;
        throw err;
      });
  }
  return navPromise;
}
