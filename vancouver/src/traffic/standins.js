// Stand-ins for systems the traffic code depends on. Pure ES module (no three, no DOM): used by
// tools/test_traffic.mjs in Node and by traffic.js in the browser when the real system is missing
// (or when forced with ?trafficRoads=synthetic / ?trafficCars=box).
//
//   makeRoadGraph(rawEdges)           -> object implementing the roads API of ARCHITECTURE 3.3
//   makeTestNetwork(cx, cz, y)        -> RawEdge[]: two-way 6-lane loop + signalised 4-way junction +
//                                        stop-controlled T junctions (the network of the Node tests)
//   STANDIN_TRAFFIC                   -> CarSpec-like traffic roster (dimensions from raw/research/cars.md)

const FLAG_ONEWAY = 1;
const FLAG_JA = 1 << 7;
const FLAG_JB = 1 << 8;
const FLAG_SIGA = 1 << 13;
const FLAG_SIGB = 1 << 14;
const EXTRA_STOP_A = 1 << 5;
const EXTRA_STOP_B = 1 << 6;

/** Minimal road system over a fixed edge list (no streaming, brute-force nearest). */
export function makeRoadGraph(rawEdges) {
  const edges = new Map();
  const byNode = new Map();
  for (const r of rawEdges) {
    const n = r.pts.length / 3;
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      cum[i] = cum[i - 1] + Math.hypot(r.pts[i * 3] - r.pts[i * 3 - 3], r.pts[i * 3 + 2] - r.pts[i * 3 - 1]);
    }
    const e = {
      ...r, pts: r.pts instanceof Float32Array ? r.pts : new Float32Array(r.pts), cum, len: cum[n - 1],
      speed: (r.speedKmh ?? 50) / 3.6, block: 'standin',
    };
    edges.set(e.id, e);
    for (const nd of e.a === e.b ? [e.a] : [e.a, e.b]) {
      if (!byNode.has(nd)) byNode.set(nd, []);
      byNode.get(nd).push(e);
    }
  }
  const NONE = [];
  const roads = {
    edges,
    edgesAt: (nodeId) => byNode.get(nodeId) ?? NONE,
    sample(edge, s, out) {
      const { pts, cum } = edge;
      const n = cum.length;
      if (s <= 0) s = 0;
      else if (s > edge.len) s = edge.len;
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (cum[m] <= s) lo = m;
        else hi = m;
      }
      const seg = cum[hi] - cum[lo];
      const t = seg > 1e-6 ? (s - cum[lo]) / seg : 0;
      const a = lo * 3;
      const b = hi * 3;
      out.x = pts[a] + (pts[b] - pts[a]) * t;
      out.y = pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t;
      out.z = pts[a + 2] + (pts[b + 2] - pts[a + 2]) * t;
      out.yaw = Math.atan2(pts[b] - pts[a], -(pts[b + 2] - pts[a + 2]));
      return out;
    },
    laneOffset(edge, dirSign, laneIndex) {
      const total = edge.lanesF + edge.lanesB;
      const laneW = edge.width / Math.max(1, total);
      const before = dirSign > 0 ? edge.lanesB : edge.lanesF; // lanes of the other direction lie to the left
      return -edge.width / 2 + (before + laneIndex + 0.5) * laneW;
    },
    nearest(x, z, maxDist = 300, filter = null) {
      let best = null;
      let bestD = maxDist;
      for (const e of edges.values()) {
        if (filter && !filter(e)) continue;
        const p = e.pts;
        for (let i = 0; i + 5 < p.length; i += 3) {
          const dx = p[i + 3] - p[i];
          const dz = p[i + 5] - p[i + 2];
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - p[i]) * dx + (z - p[i + 2]) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(x - p[i] - dx * t, z - p[i + 2] - dz * t);
          if (d < bestD) {
            bestD = d;
            best = {
              edge: e, t: e.cum[i / 3] + Math.sqrt(l2) * t, x: p[i] + dx * t, y: p[i + 1] + (p[i + 4] - p[i + 1]) * t,
              z: p[i + 2] + dz * t, yaw: Math.atan2(dx, -dz), dist: d,
            };
          }
        }
      }
      return best;
    },
    surfaceAt: () => false,
    readyAround: () => true,
  };
  return roads;
}

/**
 * Test network centred on (cx, cz) at height y:
 *  * "Ring Hwy": two-way loop, 3 lanes each way, 80 km/h, 640 x 340 m with rounded corners
 *  * "Main St": north-south arterial, 2 lanes each way, 60 km/h, from the loop's north side to its south side
 *  * "Cross Ave": east-west street, 1 lane each way, 50 km/h, from the west side to the east side
 *  * signalised 4-way junction of Main St and Cross Ave in the centre
 *  * T junctions with the loop: signals where Main St joins, stop signs where Cross Ave joins
 */
export function makeTestNetwork(cx = 0, cz = 0, y = 0) {
  const edges = [];
  const nodeIds = new Map();
  const node = (x, z) => {
    const k = Math.round(x * 8) + ',' + Math.round(z * 8);
    if (!nodeIds.has(k)) nodeIds.set(k, 100 + nodeIds.size);
    return nodeIds.get(k);
  };
  let nextId = 5000;
  /** Polyline [[x,z],...] -> one edge per piece between consecutive `breaks` (indices). */
  const road = (path, o) => {
    const pts = new Float32Array(path.length * 3);
    for (let i = 0; i < path.length; i++) {
      pts[i * 3] = cx + path[i][0];
      pts[i * 3 + 1] = y;
      pts[i * 3 + 2] = cz + path[i][1];
    }
    const e = {
      id: nextId++, a: node(path[0][0], path[0][1]), b: node(path[path.length - 1][0], path[path.length - 1][1]),
      cls: 5, lanesF: 1, lanesB: 1, speedKmh: 50, flags: 0, width: 8, layer: 0, trimA: 0, trimB: 0,
      style: 0, extra: 0, name: '', ...o, pts,
    };
    edges.push(e);
    return e;
  };

  // --- loop: rounded rectangle, clockwise seen from above (east along the north side)
  const HW = 320;
  const HH = 170;
  const R = 110;
  const loop = [];
  const arc = (ox, oz, a0) => {
    for (let k = 0; k <= 14; k++) {
      const a = a0 + (k / 14) * (Math.PI / 2);
      loop.push([ox + R * Math.sin(a), oz - R * Math.cos(a)]);
    }
  };
  // north side west->east, then corners NE, SE, SW, NW; junction points are forced as vertices
  loop.push([-HW + R, -HH], [0, -HH], [HW - R, -HH]);
  arc(HW - R, -HH + R, 0);
  loop.push([HW, 0], [HW, HH - R]);
  arc(HW - R, HH - R, Math.PI / 2);
  loop.push([0, HH], [-HW + R, HH]);
  arc(-HW + R, HH - R, Math.PI);
  loop.push([-HW, 0], [-HW, -HH + R]);
  arc(-HW + R, -HH + R, Math.PI * 1.5);
  // remove consecutive duplicates
  const ring = loop.filter((p, i) => i === 0 || Math.hypot(p[0] - loop[i - 1][0], p[1] - loop[i - 1][1]) > 0.01);
  const lastP = ring[ring.length - 1];
  if (Math.hypot(lastP[0] - ring[0][0], lastP[1] - ring[0][1]) < 0.01) ring.pop(); // closed below
  const isJunction = (p) => (Math.abs(p[0]) < 0.01 && Math.abs(Math.abs(p[1]) - HH) < 0.01) ||
    (Math.abs(p[1]) < 0.01 && Math.abs(Math.abs(p[0]) - HW) < 0.01);
  const HWY = { cls: 1, lanesF: 3, lanesB: 3, width: 21, speedKmh: 80, name: 'Ring Hwy' };
  // split at junction points and every ~180 m
  let piece = [ring[0]];
  let acc = 0;
  const flush = (closing) => {
    if (piece.length < 2) return;
    const first = piece[0];
    const last = piece[piece.length - 1];
    let flags = 0;
    let trimA = 0;
    let trimB = 0;
    const isMain = (p) => Math.abs(p[0]) < 0.01;
    if (isJunction(first)) { flags |= FLAG_JA | (isMain(first) ? FLAG_SIGA : 0); trimA = 9; }
    if (isJunction(last)) { flags |= FLAG_JB | (isMain(last) ? FLAG_SIGB : 0); trimB = 9; }
    road(piece, { ...HWY, flags, trimA, trimB });
    piece = closing ? [] : [last];
    acc = 0;
  };
  for (let i = 1; i <= ring.length; i++) {
    const p = ring[i % ring.length];
    const q = piece[piece.length - 1];
    acc += Math.hypot(p[0] - q[0], p[1] - q[1]);
    piece.push(p);
    if (i === ring.length) flush(true);
    else if (isJunction(p) || acc > 180) flush(false);
  }

  // --- arterials through the centre
  const MAIN = { cls: 2, lanesF: 2, lanesB: 2, width: 14, speedKmh: 60, name: 'Main St' };
  const CROSS = { cls: 4, lanesF: 1, lanesB: 1, width: 9, speedKmh: 50, name: 'Cross Ave' };
  const T = 11.5; // trim where an arterial meets the 21 m loop
  road([[0, -HH], [0, -85], [0, 0]], { ...MAIN, flags: FLAG_JA | FLAG_JB | FLAG_SIGA | FLAG_SIGB, trimA: T, trimB: 6 });
  road([[0, 0], [0, 85], [0, HH]], { ...MAIN, flags: FLAG_JA | FLAG_JB | FLAG_SIGA | FLAG_SIGB, trimA: 6, trimB: T });
  road([[-HW, 0], [-160, 0], [0, 0]], { ...CROSS, flags: FLAG_JA | FLAG_JB | FLAG_SIGB, trimA: T, trimB: 8.5, extra: EXTRA_STOP_A });
  road([[0, 0], [160, 0], [HW, 0]], { ...CROSS, flags: FLAG_JA | FLAG_JB | FLAG_SIGA, trimA: 8.5, trimB: T, extra: EXTRA_STOP_B });
  return edges;
}

export const TEST_NETWORK_FLAGS = { FLAG_ONEWAY, FLAG_SIGA, FLAG_SIGB };

const PALETTE = [
  { name: 'White', hex: '#f2f2f0' }, { name: 'Black', hex: '#15161a' }, { name: 'Silver', hex: '#b8bbbe' },
  { name: 'Grey', hex: '#6b6f73' }, { name: 'Blue', hex: '#1f3f7a' }, { name: 'Red', hex: '#a31621' },
  { name: 'Slate', hex: '#3e4a57' }, { name: 'Sand', hex: '#b9ac8f' }, { name: 'Green', hex: '#27523d' },
];
const WORK = [{ name: 'White', hex: '#f2f2f0' }, { name: 'White', hex: '#e9e9e4' }, { name: 'Yellow', hex: '#e0b020' }, { name: 'Blue', hex: '#274a8a' }];
const spec = (id, name, cls, l, w, h, wb, mass, top, weight, appears, colors = PALETTE) => ({
  id, name, class: cls, mass, topSpeedKmh: top, spawnWeight: weight, appears, colors,
  dims: { length: l, width: w, height: h, wheelbase: wb, trackF: w - 0.25, trackR: w - 0.25, clearance: 0.16 },
  tire: { radius: cls === 'bus' || cls === 'truck' ? 0.5 : 0.34, width: 0.22 },
});

/** Traffic roster used until src/vehicle/cars/index.js exports TRAFFIC (same ids as the research data). */
export const STANDIN_TRAFFIC = [
  spec('compact-sedan', 'Compact sedan', 'sedan', 4.65, 1.8, 1.43, 2.72, 1350, 190, 16, 'all'),
  spec('midsize-sedan', 'Mid-size sedan', 'sedan', 4.9, 1.85, 1.45, 2.83, 1560, 210, 10, 'all'),
  spec('compact-suv', 'Compact SUV', 'suv', 4.6, 1.86, 1.69, 2.69, 1620, 190, 22, 'all'),
  spec('ev-crossover', 'Electric crossover', 'suv', 4.75, 1.92, 1.63, 2.89, 1980, 217, 10, 'all'),
  spec('fullsize-suv', 'Full-size SUV', 'suv', 5.35, 2.06, 1.93, 3.07, 2550, 180, 5, 'all'),
  spec('minivan', 'Minivan', 'van', 5.18, 2.0, 1.74, 3.06, 2050, 185, 6, 'all'),
  spec('pickup-truck', 'Pickup truck', 'truck', 5.89, 2.03, 1.96, 3.68, 2250, 175, 12, 'all', WORK.concat(PALETTE.slice(1, 6))),
  spec('delivery-van', 'Delivery van', 'van', 5.93, 2.02, 2.73, 3.67, 2600, 150, 5, 'city', WORK),
  spec('box-truck', 'Box truck', 'truck', 6.76, 2.44, 3.35, 3.81, 4300, 120, 3, 'all', WORK),
  spec('semi-truck', 'Semi truck', 'truck', 16.5, 2.59, 4.1, 5.84, 15000, 105, 3, 'highway', WORK),
  spec('city-bus', 'City bus', 'bus', 12.5, 2.59, 3.3, 7.21, 12700, 100, 4, 'city', [{ name: 'Transit', hex: '#e8eaee' }, { name: 'Transit Blue', hex: '#2a5ea8' }]),
  spec('taxi-prius', 'Taxi', 'hatch', 4.58, 1.76, 1.47, 2.7, 1400, 180, 4, 'city', [{ name: 'Taxi Yellow', hex: '#e8b90f' }, { name: 'Taxi White', hex: '#eeeeea' }]),
];
