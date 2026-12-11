// Road mesh builder + physics grid builder. Pure ES module (typed arrays in/out, no three, no DOM):
// used by src/world/workers/roadWorker.js, by Node tools (tools/road_stats.mjs, the exporter) and tests.
//
// Semantics follow docs/ARCHITECTURE.md 2.4 exactly: every edge is a full ribbon from node to node,
// level across its width, plus a round cap of radius width/2 at each end; junctions are formed by
// coplanar overlap of ribbons (paint and sidewalks stay outside the trims).  Two refinements keep the
// result free of z-fighting (see docs/contracts/roads.md):
//   * caps are 2 cm lower than the ribbon and continue its end slope, so a cap never fights with the
//     painted ribbon of the next edge at a degree-2 node;
//   * where both edges of a degree-2 node are in the same file with equal width, the two ribbon ends
//     are mitred on the bisector instead (no overlap wedge, no cap).
//
// Public surface:
//   KIND                               per-vertex surface kinds understood by the road shader
//   buildRoadMeshes(data, opts)   ->   { chunks: [Chunk], triangles, liteTriangles, vertices }
//        data = decodeRoads() result; opts = { cellSize, skipGlobal, skipPierKeys:Set, pierKeysOut:Set }
//        Chunk = { key, ox, oz, position, us, edgeA, edgeB, normal, index, liteCount, fullStart,
//                  nearStart, indexCount, vertexCount, min:[x,y,z], max:[x,y,z], center:[x,y,z], radius }  (local to ox/oz)
//   buildRoadGrid(edges, cell)    ->   { x0, z0, nx, nz, cell, cellStart, items, segEdge, segPt, segCount }
//   pierKey(x, z)                      dedupe key for pier records (block files vs bridges.bin)
//   tubeLimits(e, tubes, outL, outR, extL?, extR?)   clear half widths of tube edge e per point, and how far its
//        structure reaches on each side (twin tubes share one solid divider that ends on the line between them)
//   X_TUBE, TUBE_STUB, TUBE_TOP        closed tubes (tunnel + over-water edges), shared with roads.js and the shader:
//        every vertex of a tube edge carries X_TUBE in its extra bits; the road shader draws the part of a tube
//        further than TUBE_STUB m from its portals only while the camera is in the tube or on its approach
//        (from outside the water shows instead of a slab on the river), and lights the inside with lamps.
//
// Vertex layout (one shared layout for asphalt, paint, sidewalks, bridge structure):
//   position  f32 x3   metres, local to the chunk origin (ox, 0, oz)
//   us        f32 x3   ROAD: u = metres right of the centreline (looking A->B), s = arclength from A, len
//                      SIDEWALK: u = metres from the kerb, s = metres from the strip start, strip length
//                      others: u, s = face coordinates in metres (u across / along, s = height above base);
//                      the third component names the inside faces of a tube: 1 wall, 2 ceiling, 3 shelf (else 0)
//   edgeA     u8  x4   lanesF, lanesB, style bits, KIND
//   edgeB     u8  x4   trimA, trimB, width (all 0.25 m units), extra bits (surface in bits 0-1)
//   normal    i8  x4   xyz normalised (x127), w = baked shade 0..127 (ambient occlusion / gradients)
//   index = [simplified ribbons][bridge structure, piers][exact ribbons, caps, sidewalks, kerbs]
//           [shoulder skirts, cap skirt rings, sidewalk back faces]
//          far ("lite") version draws [0, liteCount), the full version [fullStart, nearStart) and the
//          near version [fullStart, indexCount).

// BULKHEAD = the wall that closes a tube stub towards the river; drawn only while the tube middle is hidden
export const KIND = Object.freeze({ ROAD: 0, CAP: 1, SIDEWALK: 2, KERB: 3, SHOULDER: 4, CONCRETE: 5, STEEL: 6, BULKHEAD: 7 });
export const X_TUBE = 128; // extra-bits flag (aEdgeB.w): this vertex belongs to a closed tube
export const TUBE_STUB = 30; // m of tube behind each portal that is always drawn

const HALF = 32768;
const F_BRIDGE = 2, F_TUNNEL = 4, F_GLOBAL = 32, F_JA = 128, F_JB = 256, F_DA = 512, F_DB = 1024;
const F_SWL = 2048, F_SWR = 4096, F_WATER = 32768;

const CAP_DROP = 0.02; // caps sit this far below the ribbon (never coplanar with painted asphalt)
const CAP_OVERLAP = 0.26; // rad: the cap fan reaches a little under its own ribbon end
const SW_WIDTH = 2.0;
const SW_HEIGHT = 0.15;
// The terrain is a 16 m grid burned to the roads: where the ground falls away the ribbon edge stands up to
// ~2 m above it (verify_terrain: gap p99 2.07 m). Sidewalk backs and shoulder banks reach that far down.
const SW_BACK_DROP = 2.0; // back face of a sidewalk reaches this far below the road surface
const SKIRT_W = 1.2; // shoulder bank: this far out ...
const SKIRT_DROP = 2.0; // ... and this far down
// Median side of a divided carriageway (style bit dividedLeft): the partner carriageway is a few metres away and
// both are burned into the terrain, so the ground between them is never far below. A short, shallow bank there
// lets the ground show in the median; the deep bank lined narrow medians with a grey V-shaped ditch.
// Where the partner carriageway is found alongside, emitMedian fills the strip instead (no skirt there).
const MEDIAN_SKIRT_W = 0.6;
const MEDIAN_SKIRT_DROP = 0.4;
const S_DIVIDED_LEFT = 128; // style bit
// Median fill between the two carriageways of a divided road (emitMedian): a raised island whose two kerbs stand
// on the two inner ribbon edges, its top following each edge's height (no trench, no step between the halves).
const MED_MIN = 0.3; // inner edges closer than this: nothing to fill
const MED_MAX = 14; // ... further apart than this: not a median, the sides keep their skirts
const MED_NARROW = 3; // narrower medians are concrete, wider ones verge-coloured
const MED_KERB = 0.15; // kerb height above the ribbon edge
const MED_KERB_DROP = 0.1; // kerb face reaches this far below the ribbon edge
const MED_STEP = 4; // m between pairing samples along the edge
const MED_TAPER = 6; // m over which the island narrows to a nose where the pairing starts / stops
const MED_JUNCTION = 0.5;
const MED_END = 0.5; // m a partner carriageway may end short of a sample and still pair with it
const MED_END_PORTAL = 3.0; // ... at a tunnel mouth (the two tubes end a little apart): the island runs up to the divider
const MED_PAVE_DROP = 0.04; // at-grade median paving sits this far below the ribbon edges // m kept clear beyond an edge's junction trim (crosswalk, turning traffic)
const MED_COS = -0.9; // partner segment must run against our direction at least this much (cos)
const DECK_THICK = 1.0; // slab + girder depth of the big bridges in bridges.bin
// Decks that meet (ramp merges / diverges, carriageways drawn too close): the structure of one deck is not drawn
// where it would stand on the carriageway of another deck at the same level (see deckGaps / emitDeckClipped).
const DECK_SAME_LEVEL = 1.0; // m: decks further apart than this in height do not clip each other
const DECK_GAP_STEP = 2.0; // m between the samples along a deck side
const DECK_GAP_MIN_FREE = 1.5; // m: shorter stretches of barrier between two gaps are dropped
const DECK_GAP_MIN = 0.5; // m: shorter gaps are ignored
const DECK_END_INSET = 0.5; // m: the first / last half metre of another deck does not count (chain joints)
const GORE_DROP = 0.08; // the concrete that closes a gap sits this far below the carriageways (under ribbons that give way)
const RIBBON_DROP = 0.02; // the narrower of two overlapping deck ribbons is drawn this much lower (never coplanar)
// Ribbons that lie on one another OUTSIDE the junction trims (trims clamped on short edges, junction clusters, shallow
// forks, carriageways drawn too close, non-mitred joints): painted asphalt against other asphalt in one plane. One of
// the two gives way (ribbonYields): it is drawn YIELD_GAP under the other and, where its whole middle is covered,
// without paint. Caps go under every ribbon that is not their own (capFloor). Sidewalks leave out the stretches
// that stand on another carriageway (sidewalkGaps).
// YIELD_GAP / YIELD_MAX were 2.5 cm / 10 cm in the first version. The physics surface does not follow the drop, so
// every exposed lowered ribbon is that far under the wheels, and beside a ribbon that keeps its height it shows a
// dark lip (5 - 10 cm: visible from the chase camera; shots/rpv_*). 1.6 cm per level is clear of the 1.5 cm the
// mesh detector calls coplanar and under the 2 cm caps always had; four levels as before (docs/status/road-paint-zfight.md, Verification).
const YIELD_GAP = 0.016; // m between a ribbon and the ribbon that gives way to it
const YIELD_BAND = 0.02; // ribbons closer than this in height are "in one plane"
const YIELD_STACK = 0.08; // a ribbon this far under another one still counts once that one has given way itself
const YIELD_OVER = 0.05; // a yielding ribbon that is up to this far ABOVE the other one along a contact still goes under it
const YIELD_MAX = 0.064; // m: no ribbon is drawn lower than this (four levels; deeper stacks in junction clusters share the last one)
const YIELD_MIN_LEN = 0.05; // m: shorter contacts along the yielding ribbon are ignored
const YIELD_PLAIN_LEN = 0.3; // m of covered centre line from which a stretch loses its paint
const YIELD_JOINT_PAD = 0.5; // m: a segment of the other ribbon also counts this far beyond an interior joint
const YIELD_GRID = 32; // m, cell of the segment grid used for these queries
const CAP_PAD = 1.0; // m: a cap vertex this close to a foreign ribbon goes under that ribbon's plane
const CAP_UNDER = 0.03; // m a cap (and median paving) keeps under a foreign ribbon
const CAP_SEAM = 0.02; // m more for the cap of an end whose neighbours are in another file (their slope is not known here)
const CAP_LEVEL = 0.6; // m: ribbons further below the cap than this are another level (underpass), not followed
const SW_CLIP_LEVEL = 0.03; // m: a sidewalk is left out where another carriageway lies within this of the sidewalk top
const SW_CLIP_MIN = 0.4; // m: shorter gaps in a sidewalk are ignored ...
const SW_CLIP_MIN_FREE = 1.0; // ... and shorter pieces of sidewalk between two gaps are dropped
// A shoulder bank is left out where the ground just outside the ribbon edge is another edge's carriageway on the same
// level (skirtGaps). One of the two ribbons gives way there (YIELD_GAP .. YIELD_MAX), and the bank of the one that
// stays up stood over the lowered asphalt as a dark serrated lip along the junction mouth.
const SKIRT_CLIP_LEVEL = 0.12; // m: the other carriageway counts when its data height is within this of the ribbon edge
const SKIRT_CLIP_OFF = 0.05; // m outside the ribbon edge: where the other carriageway is looked for
const DECK_THICK_LOCAL = 2.0; // block-file decks (overpasses, raised ground roads): girder down to the burned terrain
const BARRIER_H = 1.05;
const BARRIER_W = 0.3;
const SHELF_W = 0.25; // gutter strip between carriageway edge and barrier when there is no sidewalk
const ABUT_DEPTH = 10; // abutment wall height below the deck
const TUBE_H = 5.2; // clear height of the closed tube
const TUBE_ROOF = 0.4; // roof slab over the clear height
const TUBE_BOTTOM = 4.0; // outer walls reach this far below the road (the tube stands in the water, never above it)
const BULKHEAD_INSET = 2.0; // the bulkhead stands this far inside the always-drawn stub
export const TUBE_TOP = TUBE_H + TUBE_ROOF; // roof top above the road
const FACE_WALL = 1, FACE_CEILING = 2, FACE_SHELF = 3; // us.z of the inside faces of a tube
const TUBE_PARTNER_MIN = 1.0; // a partner tube runs at least this far to the side ...
const TUBE_TWIN_GAP = 3.0; // ... and at most this far beyond touching (clear box to clear box): one divider between them
const TUBE_PARTNER_REACH = 6.0; // ... and is still used this far beyond the end of one of its segments
// Data defects the mesher leaves out. Since hiddenEdges() they are also left out of the physics grid, and the road
// system does not register them (roads.edges, nearest, surfaceAt, parked-lot cars, respawn): an edge that is not
// drawn does not exist. Key = road block 'bx_bz', value = edge ids. Delete an entry once the roads data is fixed.
//   8_20 / 90809: unnamed service road (class 6) that crosses OVER the George Massey Tunnel 22 m inside the
//                 north portal, 1.8 m above the tube road: its ribbon and gravel skirt hung inside the tube
//                 (docs/status/world-fix.md REQUESTS 3a).
const DROP_EDGES = new Map([['8_20', new Set([90809])]]);
// The same defect, found by geometry instead of by id (hangsInTube): a ground road of the block that crosses the
// plan of a closed tube at a height between the tube's road and its roof. The dyke tracks over both ends of the
// George Massey Tunnel do (8_20 / 90809 at the north end, 8_20 / 78760 107 m inside the south portal, 0.8 m over
// the tube road (2.5 m before tools/hw99_patch.mjs lifted the floor): a grey slab right across both tubes). Such an
// edge is left out like DROP_EDGES (whole edge: the tube walls are solid, so the track cannot be driven across).
const HANG_MIN = 0.3; // m above the tube road from which a crossing ribbon counts as hanging in the tube
const HANG_STEP = 3; // m between the samples along a candidate edge

/** True when ground edge e crosses the inside of one of the tube edges `tubes` (see above). */
function hangsInTube(e, tubes) {
  if (e.flags & (F_TUNNEL | F_BRIDGE)) return false;
  const p = e.pts, n = p.length / 3;
  for (const t of tubes) {
    const q = t.pts, m = q.length / 3, reach = t.width / 2 + SHELF_W + e.width / 2;
    for (let i = 0; i < n - 1; i++) {
      const l = Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
      const nk = Math.max(1, Math.ceil(l / HANG_STEP));
      for (let k = 0; k <= nk; k++) {
        const u = k / nk;
        const x = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * u, y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * u;
        const z = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * u;
        for (let j = 0; j < m - 1; j++) {
          const ax = q[j * 3], az = q[j * 3 + 2], bx = q[j * 3 + 3] - ax, bz = q[j * 3 + 5] - az;
          const l2 = bx * bx + bz * bz;
          if (l2 < 1e-6) continue;
          const tt = ((x - ax) * bx + (z - az) * bz) / l2;
          if (tt < 0 || tt > 1) continue;
          if (Math.hypot(ax + bx * tt - x, az + bz * tt - z) > reach) continue;
          const ty = q[j * 3 + 1] + (q[j * 3 + 4] - q[j * 3 + 1]) * tt;
          if (y > ty + HANG_MIN && y < ty + TUBE_TOP) return true;
        }
      }
    }
  }
  return false;
}

/**
 * The edges of a decoded block file that are left out of the game (DROP_EDGES, hangsInTube): Uint8Array over
 * data.edges, 1 = left out, or null when there are none. One answer for the mesher, the physics grid
 * (buildRoadGrid's `skip`) and roads.js (which does not register such an edge), so what is drawn and what the
 * road queries answer cannot drift apart.
 */
export function hiddenEdges(data) {
  if (data.global) return null;
  const drop = DROP_EDGES.get(data.bx + '_' + data.bz);
  const tubesIn = data.edges.filter((e) => (e.flags & F_WATER) !== 0 && (e.flags & F_TUNNEL) !== 0);
  if (!drop && !tubesIn.length) return null;
  let mask = null;
  for (let i = 0; i < data.edges.length; i++) {
    const e = data.edges[i];
    if ((drop && drop.has(e.id)) || (tubesIn.length && hangsInTube(e, tubesIn))) (mask ??= new Uint8Array(data.edges.length))[i] = 1;
  }
  return mask;
}
const MITRE_MIN_COS = 0.5; // do not mitre joins sharper than 60 degrees
const MITRE_MAX_SCALE = 2.5;
const KERB_INSET = 0.08; // the kerb face stands this far inside the ribbon edge (lets strips be simplified)
const SW_TOL = 0.07; // simplification tolerance of sidewalk strips (m, lateral and vertical)
const LITE_TOL = 0.4; // plan tolerance of the far ribbons (m)
const LITE_TOL_Y = 0.15; // their vertical tolerance (the terrain is cut to the road, keep this small)
const LITE = 0, MID = 1, DETAIL = 2, NEAR = 3; // index lists

export const pierKey = (x, z) => Math.round(x * 2) + ':' + Math.round(z * 2);

/**
 * Clear half widths of a closed tube at every point of the tube edge e: metres from the centreline to the inner
 * wall face on the left (outL) and right (outR). Normally width / 2 + the gutter shelf, with a wall BARRIER_W thick
 * outside it. Where the other carriageway of a twin tunnel runs alongside (centre lines up to two clear widths +
 * TUBE_TWIN_GAP apart) the two tubes share ONE solid divider: each tube's structure on that side reaches exactly to
 * the line midway between the two centre lines (extL / extR, optional outputs: metres from the centreline to the
 * outer limit of the structure), so the divider has no gap, no double wall and no outer faces. Should the data put
 * the centre lines closer than two clear widths, the wall face itself goes on that mid line (a thin sheet).
 * tubes = every tube edge of the file ({pts, width}). Used by the mesher and by roads.js (wall colliders).
 * Returns a bit mask: 1 = the left side is shared with a partner tube somewhere along e, 2 = the right side.
 */
export function tubeLimits(e, tubes, outL, outR, extL, extR) {
  const p = e.pts, n = p.length / 3;
  const full = e.width / 2 + SHELF_W;
  let shared = 0;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], z = p[i * 3 + 2];
    const i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1;
    let dx = p[i1 * 3] - p[i0 * 3], dz = p[i1 * 3 + 2] - p[i0 * 3 + 2];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    let pl = Infinity, pr = Infinity; // lateral distance to the nearest partner centre line on each side
    for (const o of tubes) {
      if (o === e) continue;
      const q = o.pts, m = q.length / 3;
      const reach = full + o.width / 2 + SHELF_W + TUBE_TWIN_GAP;
      for (let k = 0; k < m - 1; k++) {
        const ax = q[k * 3], az = q[k * 3 + 2];
        const bx = q[k * 3 + 3] - ax, bz = q[k * 3 + 5] - az;
        const bl = Math.hypot(bx, bz);
        if (bl < 1e-3) continue;
        const along = ((x - ax) * bx + (z - az) * bz) / bl; // metres along the partner segment
        if (along < -TUBE_PARTNER_REACH || along > bl + TUBE_PARTNER_REACH) continue;
        const t = Math.max(0, Math.min(1, along / bl));
        const ex = ax + bx * t - x, ez = az + bz * t - z;
        const d = Math.hypot(ex, ez);
        const side = ex * -dz + ez * dx; // metres to the right of our direction
        const lat = Math.abs(side);
        if (lat < TUBE_PARTNER_MIN || lat > reach || lat < 0.7 * d) continue;
        if (side > 0) pr = Math.min(pr, lat);
        else pl = Math.min(pl, lat);
      }
    }
    outL[i] = Math.min(full, pl / 2);
    outR[i] = Math.min(full, pr / 2);
    if (extL) extL[i] = pl < Infinity ? Math.max(pl / 2, outL[i]) : full + BARRIER_W;
    if (extR) extR[i] = pr < Infinity ? Math.max(pr / 2, outR[i]) : full + BARRIER_W;
    if (pl < Infinity) shared |= 1;
    if (pr < Infinity) shared |= 2;
  }
  return shared;
}

// ------------------------------------------------------------------------------------------ builder
class ChunkBuilder {
  constructor(key, ox, oz) {
    this.key = key;
    this.ox = ox;
    this.oz = oz;
    this.n = 0;
    this.cap = 2048;
    this.pos = new Float32Array(this.cap * 3);
    this.us = new Float32Array(this.cap * 3);
    this.ea = new Uint8Array(this.cap * 4);
    this.eb = new Uint8Array(this.cap * 4);
    this.nrm = new Int8Array(this.cap * 4);
    this.lists = [new Uint32Array(1024), new Uint32Array(1024), new Uint32Array(8192), new Uint32Array(4096)];
    this.counts = [0, 0, 0, 0];
    // per-edge constants written into every vertex
    this.e0 = 0; this.e1 = 0; this.e2 = 0; this.b0 = 0; this.b1 = 0; this.b2 = 0; this.b3 = 0;
  }
  setEdge(e) {
    this.e0 = e.lanesF;
    this.e1 = e.lanesB;
    this.e2 = e.style;
    this.b0 = Math.round(e.trimA * 4);
    this.b1 = Math.round(e.trimB * 4);
    this.b2 = Math.round(e.width * 4);
    this.b3 = e.extra;
  }
  _grow() {
    const cap = this.cap * 2;
    const g = (old, Type, k) => {
      const a = new Type(cap * k);
      a.set(old);
      return a;
    };
    this.pos = g(this.pos, Float32Array, 3);
    this.us = g(this.us, Float32Array, 3);
    this.ea = g(this.ea, Uint8Array, 4);
    this.eb = g(this.eb, Uint8Array, 4);
    this.nrm = g(this.nrm, Int8Array, 4);
    this.cap = cap;
  }
  /** Add a vertex (x, z in world metres). Returns its index. */
  v(x, y, z, nx, ny, nz, u, s, len, kind, shade) {
    if (this.n === this.cap) this._grow();
    const i = this.n++;
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x - this.ox;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z - this.oz;
    this.us[i3] = u;
    this.us[i3 + 1] = s;
    this.us[i3 + 2] = len;
    this.ea[i4] = this.e0;
    this.ea[i4 + 1] = this.e1;
    this.ea[i4 + 2] = this.e2;
    this.ea[i4 + 3] = kind;
    this.eb[i4] = this.b0;
    this.eb[i4 + 1] = this.b1;
    this.eb[i4 + 2] = this.b2;
    this.eb[i4 + 3] = this.b3;
    this.nrm[i4] = Math.round(nx * 127);
    this.nrm[i4 + 1] = Math.round(ny * 127);
    this.nrm[i4 + 2] = Math.round(nz * 127);
    this.nrm[i4 + 3] = shade;
    return i;
  }
  _push(list, a, b, c) {
    let arr = this.lists[list];
    let n = this.counts[list];
    if (n + 3 > arr.length) {
      const g = new Uint32Array(arr.length * 2);
      g.set(arr);
      arr = this.lists[list] = g;
    }
    arr[n] = a;
    arr[n + 1] = b;
    arr[n + 2] = c;
    this.counts[list] = n + 3;
  }
  /** Triangle wound so that its geometric normal agrees with the stored normal of vertex a. */
  tri(list, a, b, c) {
    const p = this.pos, n = this.nrm;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const d = (uy * vz - uz * vy) * n[a * 4] + (uz * vx - ux * vz) * n[a * 4 + 1] + (ux * vy - uy * vx) * n[a * 4 + 2];
    if (d >= 0) this._push(list, a, b, c);
    else this._push(list, a, c, b);
  }
  /** Quad a-b-c-d (perimeter order), both triangles facing along the stored normal of a. */
  quad(list, a, b, c, d) {
    this.tri(list, a, b, c);
    this.tri(list, a, c, d);
  }
  finish() {
    const n = this.n;
    const [nl, nm, nd, nn] = this.counts;
    const total = nl + nm + nd + nn;
    const index = n < 65536 ? new Uint16Array(total) : new Uint32Array(total);
    index.set(this.lists[LITE].subarray(0, nl), 0);
    index.set(this.lists[MID].subarray(0, nm), nl);
    index.set(this.lists[DETAIL].subarray(0, nd), nl + nm);
    index.set(this.lists[NEAR].subarray(0, nn), nl + nm + nd);
    const pos = this.pos.slice(0, n * 3);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n * 3; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    if (n === 0) x0 = y0 = z0 = x1 = y1 = z1 = 0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    return {
      key: this.key, ox: this.ox, oz: this.oz,
      position: pos,
      us: this.us.slice(0, n * 3),
      edgeA: this.ea.slice(0, n * 4),
      edgeB: this.eb.slice(0, n * 4),
      normal: this.nrm.slice(0, n * 4),
      index,
      liteCount: nl + nm,
      fullStart: nl,
      nearStart: nl + nm + nd,
      indexCount: total,
      vertexCount: n,
      min: [x0, y0, z0], max: [x1, y1, z1], center: [cx, cy, cz],
      radius: Math.hypot(x1 - cx, y1 - cy, z1 - cz),
    };
  }
}

// ------------------------------------------------------------------------------- per-edge scratch
let SC = 0;
let fx, fz, gr, rx, rz, cum; // segment dir, segment grade, point mitre-right (scaled), cumulative length
let CC = 0;
let cX, cY, cZ, cRx, cRz, cS; // cut sub-polyline
function ensure(n) {
  if (n <= SC) return;
  SC = Math.max(n, SC * 2, 64);
  fx = new Float64Array(SC); fz = new Float64Array(SC); gr = new Float64Array(SC);
  rx = new Float64Array(SC); rz = new Float64Array(SC); cum = new Float64Array(SC);
  CC = SC + 4;
  cX = new Float64Array(CC); cY = new Float64Array(CC); cZ = new Float64Array(CC);
  cRx = new Float64Array(CC); cRz = new Float64Array(CC); cS = new Float64Array(CC);
}

/** Fill the per-edge scratch arrays. joinA/joinB = {x, z} unit direction of the neighbour through the node, or null. */
function prepare(e, joinA, joinB) {
  const p = e.pts;
  const n = p.length / 3;
  ensure(n + 2);
  cum[0] = 0;
  for (let i = 0; i < n - 1; i++) {
    const dx = p[i * 3 + 3] - p[i * 3], dz = p[i * 3 + 5] - p[i * 3 + 2];
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) {
      fx[i] = i > 0 ? fx[i - 1] : 1;
      fz[i] = i > 0 ? fz[i - 1] : 0;
      gr[i] = 0;
    } else {
      fx[i] = dx / l;
      fz[i] = dz / l;
      gr[i] = (p[i * 3 + 4] - p[i * 3 + 1]) / l;
    }
    cum[i + 1] = cum[i] + l;
  }
  for (let i = 0; i < n; i++) {
    let ax, az, bx, bz;
    if (i > 0) { ax = fx[i - 1]; az = fz[i - 1]; } else if (joinA) { ax = joinA.x; az = joinA.z; } else { ax = fx[0]; az = fz[0]; }
    if (i < n - 1) { bx = fx[i]; bz = fz[i]; } else if (joinB) { bx = joinB.x; bz = joinB.z; } else { bx = fx[n - 2]; bz = fz[n - 2]; }
    let mx = -az - bz, mz = ax + bx;
    const ml = Math.hypot(mx, mz);
    let scale = 1;
    if (ml < 1e-3) { mx = -bz; mz = bx; } else {
      mx /= ml; mz /= ml;
      scale = Math.min(MITRE_MAX_SCALE, 1 / Math.max(0.2, mx * -bz + mz * bx));
    }
    rx[i] = mx * scale;
    rz[i] = mz * scale;
  }
  return n;
}

/** Extract the sub-polyline between arclengths s0 and s1 into the cut arrays. Returns the point count. */
function cutRange(e, n, s0, s1) {
  const p = e.pts;
  let m = 0;
  const put = (i, s) => {
    const l = cum[i + 1] - cum[i];
    const t = l > 1e-6 ? (s - cum[i]) / l : 0;
    cX[m] = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t;
    cY[m] = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
    cZ[m] = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t;
    cRx[m] = -fz[i]; cRz[m] = fx[i]; cS[m] = s;
    m++;
  };
  const node = (i) => {
    cX[m] = p[i * 3]; cY[m] = p[i * 3 + 1]; cZ[m] = p[i * 3 + 2];
    cRx[m] = rx[i]; cRz[m] = rz[i]; cS[m] = cum[i];
    m++;
  };
  for (let i = 0; i < n - 1; i++) {
    if (cum[i + 1] <= s0 + 1e-4) continue;
    if (cum[i] >= s1 - 1e-4) break;
    if (m === 0) {
      if (s0 > cum[i] + 1e-4) put(i, s0);
      else node(i);
    }
    if (cum[i + 1] < s1 - 1e-4) node(i + 1);
    else {
      if (s1 < cum[i + 1] - 1e-4) put(i, s1);
      else node(i + 1);
      break;
    }
  }
  return m;
}

const shadeOf = (v) => Math.max(0, Math.min(127, Math.round(v * 127)));

// --------------------------------------------------------------------------------------- pieces
function emitRibbon(ck, e, n, hw, limL, limR, drop, plain) {
  const p = e.pts;
  const L = cum[n - 1];
  let pl = -1, pr = -1;
  for (let i = 0; i < n; i++) {
    const hl = limL ? Math.min(hw, limL[i]) : hw, hr = limR ? Math.min(hw, limR[i]) : hw; // tube: up to the wall
    const g = i < n - 1 ? (i > 0 ? (gr[i] + gr[i - 1]) / 2 : gr[0]) : gr[n - 2];
    const d = i < n - 1 ? i : n - 2;
    const il = 1 / Math.hypot(g, 1);
    const nx = -g * fx[d] * il, nz = -g * fz[d] * il;
    const x = p[i * 3], y = p[i * 3 + 1] - (drop ? drop[i] : 0), z = p[i * 3 + 2];
    const l = ck.v(x - rx[i] * hl, y, z - rz[i] * hl, nx, il, nz, -hl, cum[i], L, KIND.ROAD, 127);
    const r = ck.v(x + rx[i] * hr, y, z + rz[i] * hr, nx, il, nz, hr, cum[i], L, KIND.ROAD, 127);
    if (i > 0 && !(plain && plain[i - 1])) ck.quad(DETAIL, pl, pr, r, l);
    pl = l;
    pr = r;
  }
  const base = pl - (n - 1) * 2;
  // stretches that lie under another ribbon (ribbonYields): the same places as plain asphalt, from their own vertices
  let pv = null;
  if (plain) {
    const b3 = ck.b3;
    ck.b3 = b3 & ~3;
    for (let i = 0; i < n - 1; i++) {
      if (!plain[i]) continue;
      if (!pv) pv = new Int32Array(n).fill(-1);
      for (let k = i; k <= i + 1; k++) {
        if (pv[k] >= 0) continue;
        pv[k] = plainCopy(ck, base + k * 2);
        plainCopy(ck, base + k * 2 + 1);
      }
      ck.quad(DETAIL, pv[i], pv[i] + 1, pv[i + 1] + 1, pv[i + 1]);
    }
    ck.b3 = b3;
  }
  // far version: the same vertices, skipping points that are (nearly) on the chord
  let k0 = 0;
  while (k0 < n - 1) {
    let j = k0 + 1;
    const pk = pv ? plain[k0] : 0;
    while (j < n - 1 && (!pv || plain[j] === pk) && chordOk(p, k0, j + 1, LITE_TOL, LITE_TOL_Y)) j++;
    if (pk) ck.quad(LITE, pv[k0], pv[k0] + 1, pv[j] + 1, pv[j]);
    else ck.quad(LITE, base + k0 * 2, base + k0 * 2 + 1, base + j * 2 + 1, base + j * 2);
    k0 = j;
  }
}

/** Copy of vertex v of the chunk as plain asphalt (KIND.CAP; the caller clears the surface bits). Returns its index. */
function plainCopy(ck, v) {
  const p = ck.pos, u = ck.us, m = ck.nrm;
  return ck.v(p[v * 3] + ck.ox, p[v * 3 + 1], p[v * 3 + 2] + ck.oz, m[v * 4] / 127, m[v * 4 + 1] / 127, m[v * 4 + 2] / 127,
    u[v * 3], u[v * 3 + 1], u[v * 3 + 2], KIND.CAP, m[v * 4 + 3]);
}

/** Does ribbon e give way to ribbon f where they lie in one plane? The narrower one does, then the higher id. */
function ribbonYieldsTo(e, f) {
  return e.width < f.width - 1e-3 || (Math.abs(e.width - f.width) <= 1e-3 && e.id > f.id);
}

/** Cumulative plan length per point of a polyline [x, y, z, ...]. */
function cumLen(p) {
  const n = p.length / 3, c = new Float32Array(n);
  for (let i = 1; i < n; i++) c[i] = c[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 2] - p[i * 3 - 1]);
  return c;
}

/**
 * Where does the line "segment i of e, moved off metres to its right" run inside the strip of segment j of f (half
 * width hf, padA / padB m beyond its two ends)? Fills CLIP_T with the parameter range [t0, t1] along the segment of e
 * (within tMin .. tMax) and returns true, or returns false. (ax, az) -> (ax + ex, az + ez) is the segment of e, (ux, uz) its unit direction;
 * (px, pz) the start of the segment of f, (dx, dz) its unit direction, lf its length.
 */
const CLIP_T = [0, 0];
function stripRange(ax, az, ex, ez, ux, uz, off, px, pz, dx, dz, lf, hf, padA, padB, tMin, tMax) {
  const sx = ax - uz * off - px, sz = az + ux * off - pz;
  const a0 = sx * dx + sz * dz, a1 = ex * dx + ez * dz; // metres along f at t = 0, and per unit of t
  const l0 = sz * dx - sx * dz, l1 = ez * dx - ex * dz; // metres right of f
  let t0 = tMin, t1 = tMax;
  // lo <= v0 + v1 * t <= hi
  for (let c = 0; c < 2; c++) {
    const v0 = c ? l0 : a0, v1 = c ? l1 : a1, lo = c ? -hf : -padA, hi = c ? hf : lf + padB;
    if (Math.abs(v1) < 1e-9) {
      if (v0 < lo || v0 > hi) return false;
      continue;
    }
    const ta = (lo - v0) / v1, tb = (hi - v0) / v1;
    if (ta < tb) { if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; } else { if (tb > t0) t0 = tb; if (ta < t1) t1 = ta; }
    if (t1 <= t0) return false;
  }
  CLIP_T[0] = t0;
  CLIP_T[1] = t1;
  return true;
}

/**
 * Ribbons that lie on one another in one plane where at least one of them is painted (outside its junction trims).
 * Per edge of `edges` that gives way somewhere (ribbonYieldsTo): { drop: Float32Array(n) = metres each point is
 * drawn lower (so that the ribbon is YIELD_GAP under the other one where they touch), plain: Uint8Array(n - 1) =
 * 1 for the segments whose centre line is covered (drawn without paint) }, else undefined. grid = buildRoadGrid of
 * the same edges; skip(e) = edges that are not looked at (tubes; not drawn here). Exact per segment pair: the five
 * lines "left edge, quarter, centre, quarter, right edge" of the yielding segment are clipped against the strip of
 * the other segment, heights are compared at both ends of each piece.
 */
function ribbonYields(edges, grid, skip, notDrawn) {
  const out = new Array(edges.length);
  if (!grid.segCount) return out;
  const { x0, z0, nx, nz, cell, cellStart, items, segEdge, segPt } = grid;
  const stamp = new Uint32Array(grid.segCount);
  const cums = new Array(edges.length);
  const rec = []; // contacts of segment i of e with segment j of f: [ei, i, fi, j, dMin, dMax, centre covered]
  const pairs = new Map();
  let token = 0;
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    if (skip(e) || notDrawn(e)) continue;
    const p = e.pts, n = p.length / 3;
    if (n < 2) continue;
    const he = e.width / 2;
    let ce = null;
    for (let i = 0; i < n - 1; i++) {
      const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2];
      const ex = p[i * 3 + 3] - ax, ey = p[i * 3 + 4] - ay, ez = p[i * 3 + 5] - az;
      const le = Math.hypot(ex, ez);
      if (le < 1e-3) continue;
      const ux = ex / le, uz = ez / le;
      // the quad of a segment reaches a little beyond its two points at a mitred interior joint
      const tMin = i > 0 ? -YIELD_JOINT_PAD / le : 0, tMax = i < n - 2 ? 1 + YIELD_JOINT_PAD / le : 1;
      const bx0 = Math.min(ax, ax + ex) - he, bx1 = Math.max(ax, ax + ex) + he;
      const bz0 = Math.min(az, az + ez) - he, bz1 = Math.max(az, az + ez) + he;
      const c0 = Math.max(0, Math.floor((bx0 - x0) / cell)), c1 = Math.min(nx - 1, Math.floor((bx1 - x0) / cell));
      const r0 = Math.max(0, Math.floor((bz0 - z0) / cell)), r1 = Math.min(nz - 1, Math.floor((bz1 - z0) / cell));
      token++;
      let pe = -1; // is this segment of e painted? (-1 = not worked out yet)
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          for (let k = cellStart[r * nx + c], ke = cellStart[r * nx + c + 1]; k < ke; k++) {
            const sg = items[k];
            if (stamp[sg] === token) continue;
            stamp[sg] = token;
            const fi = segEdge[sg];
            if (fi === ei) continue;
            const f = edges[fi];
            const j = segPt[sg], q = f.pts, j3 = j * 3;
            const px = q[j3], pz = q[j3 + 2], fx0 = q[j3 + 3] - px, fz0 = q[j3 + 5] - pz;
            const hf = f.width / 2;
            if (bx0 > Math.max(px, px + fx0) + hf || bx1 < Math.min(px, px + fx0) - hf) continue;
            if (bz0 > Math.max(pz, pz + fz0) + hf || bz1 < Math.min(pz, pz + fz0) - hf) continue;
            if (skip(f)) continue;
            const lf = Math.hypot(fx0, fz0);
            if (lf < 1e-3) continue;
            // one of the two must show something of its own here (paint, wear, surface variant: outside its trims)
            if (pe < 0) {
              ce = ce || cums[ei] || (cums[ei] = cumLen(p));
              pe = ce[i + 1] > e.trimA + 0.01 && ce[i] < ce[n - 1] - e.trimB - 0.01 ? 1 : 0;
            }
            const m = q.length / 3;
            if (!pe) {
              const cf = cums[fi] || (cums[fi] = cumLen(q));
              if (!(cf[j + 1] > f.trimA + 0.01 && cf[j] < cf[m - 1] - f.trimB - 0.01)) continue;
            }
            const dx = fx0 / lf, dz = fz0 / lf;
            const py = q[j3 + 1], fy0 = q[j3 + 4] - py;
            const padA = j > 0 ? YIELD_JOINT_PAD : 0, padB = j < m - 2 ? YIELD_JOINT_PAD : 0;
            // heights where they touch, seen from both sides (the same samples whichever of the two is `e`):
            // d = e above f, dMin .. dMax its range over the contact.
            let covered = false, dMin = Infinity, dMax = -Infinity;
            for (let o = -2; o <= 2; o++) {
              const off = o * 0.5 * Math.max(0.05, he - 0.05);
              if (!stripRange(ax, az, ex, ez, ux, uz, off, px, pz, dx, dz, lf, hf, padA, padB, tMin, tMax)) continue;
              const t0 = CLIP_T[0], t1 = CLIP_T[1];
              if ((t1 - t0) * le < YIELD_MIN_LEN) continue;
              const sx = ax - uz * off - px, sz = az + ux * off - pz;
              let hit = false;
              for (let w = 0; w < 2; w++) {
                const t = w ? t1 : t0;
                const al = Math.max(0, Math.min(lf, (sx + ex * t) * dx + (sz + ez * t) * dz));
                const d = ay + ey * Math.max(0, Math.min(1, t)) - (py + (fy0 * al) / lf);
                if (d < dMin) dMin = d;
                if (d > dMax) dMax = d;
                if (d > -YIELD_BAND - YIELD_STACK && d < YIELD_BAND) hit = true;
              }
              if (hit && o === 0 && (t1 - t0) * le > YIELD_PLAIN_LEN) covered = true;
            }
            const fMin = j > 0 ? -YIELD_JOINT_PAD / lf : 0, fMax = j < m - 2 ? 1 + YIELD_JOINT_PAD / lf : 1;
            const ePadA = i > 0 ? YIELD_JOINT_PAD : 0, ePadB = i < n - 2 ? YIELD_JOINT_PAD : 0;
            for (let o = -2; o <= 2; o++) {
              const off = o * 0.5 * Math.max(0.05, hf - 0.05);
              if (!stripRange(px, pz, fx0, fz0, dx, dz, off, ax, az, ux, uz, le, he, ePadA, ePadB, fMin, fMax)) continue;
              const t0 = CLIP_T[0], t1 = CLIP_T[1];
              if ((t1 - t0) * lf < YIELD_MIN_LEN) continue;
              const sx = px - dz * off - ax, sz = pz + dx * off - az;
              for (let w = 0; w < 2; w++) {
                const t = w ? t1 : t0;
                const al = Math.max(0, Math.min(le, (sx + fx0 * t) * ux + (sz + fz0 * t) * uz));
                const d = ay + (ey * al) / le - (py + fy0 * Math.max(0, Math.min(1, t)));
                if (d < dMin) dMin = d;
                if (d > dMax) dMax = d;
              }
            }
            // in one plane somewhere, or e so little under f that it would be once f has given way itself
            if (!(dMin < YIELD_BAND && dMax > -YIELD_BAND - YIELD_STACK)) continue;
            rec.push(ei, i, fi, j, dMin, dMax, covered ? 1 : 0);
            // range of d over every contact of the two edges, kept as "lower index above higher index"
            const key = ei < fi ? ei * edges.length + fi : fi * edges.length + ei;
            const pr = pairs.get(key);
            const a = ei < fi ? dMin : -dMax, b = ei < fi ? dMax : -dMin;
            if (!pr) pairs.set(key, [a, b]);
            else { if (a < pr[0]) pr[0] = a; if (b > pr[1]) pr[1] = b; }
          }
        }
      }
    }
  }
  // e goes YIELD_GAP under f where they are in one plane; f may have given way to a third ribbon itself, so the
  // drops are worked out to a fixed point (stacks: 1 x, 2 x, ... YIELD_GAP in junction clusters of short edges)
  // Who gives way, once per pair of edges (the same along their whole contact): a file's own edges under the
  // far-visible ones (bridges.bin cannot see them); else the one that dips under the other where they part in
  // height; else (one plane throughout, or the heights cross) the narrower one, then the higher id.
  for (let r = 0; r < rec.length; r += 7) {
    const ei = rec[r], fi = rec[r + 2], e = edges[ei], f = edges[fi];
    const pr = pairs.get(ei < fi ? ei * edges.length + fi : fi * edges.length + ei);
    const lo = ei < fi ? pr[0] : -pr[1], hi = ei < fi ? pr[1] : -pr[0];
    const ge = e.flags & F_GLOBAL, gf = f.flags & F_GLOBAL;
    const under = lo < -YIELD_BAND && hi <= YIELD_BAND, over = hi > YIELD_BAND && lo >= -YIELD_BAND;
    if (!(ge !== gf ? !ge : under ? true : over ? false : ribbonYieldsTo(e, f))) rec[r] = -1;
  }
  for (let round = 0; round < 8; round++) {
    let changed = false;
    for (let r = 0; r < rec.length; r += 7) {
      const ei = rec[r], i = rec[r + 1], j = rec[r + 3];
      if (ei < 0) continue;
      const yf = out[rec[r + 2]];
      const dF = yf ? Math.max(yf.drop[j], yf.drop[j + 1]) : 0;
      // (drops only grow: e stays under f when f gives way to a third ribbon later)
      if (rec[r + 5] + dF <= -YIELD_BAND) continue;
      // under f along the whole contact, also where e starts a little above it (up to YIELD_OVER)
      const need = Math.min(YIELD_MAX, Math.min(rec[r + 5], YIELD_OVER) + dF + YIELD_GAP);
      const yl = out[ei] || (out[ei] = { drop: new Float32Array(edges[ei].pts.length / 3), plain: new Uint8Array(edges[ei].pts.length / 3 - 1) });
      if (yl.drop[i] < need - 1e-4) { yl.drop[i] = need; changed = true; }
      if (yl.drop[i + 1] < need - 1e-4) { yl.drop[i + 1] = need; changed = true; }
      if (rec[r + 6]) yl.plain[i] = 1;
    }
    if (!changed) break;
  }
  return out;
}

/**
 * Height for a cap vertex of edge `self` at (x, z) whose own plane puts it at y: never above CAP_UNDER under any
 * foreign ribbon that covers the place (or passes within CAP_PAD of it) at this level, so a cap is never coplanar
 * with the painted ribbon of another edge, whatever the two slopes. Uses the state CAPQ set by buildRoadMeshes.
 */
const CAPQ = { edges: null, grid: null, yields: null, skip: null };
/** Metres the ribbon of the edge that is being emitted is drawn lower at station s (its per-point drops YD). */
let YD = null;
function yieldAt(s) {
  if (!YD) return 0;
  const n = YD.length;
  let i = 0;
  while (i < n - 2 && cum[i + 1] < s) i++;
  const l = cum[i + 1] - cum[i];
  const t = l > 1e-6 ? Math.max(0, Math.min(1, (s - cum[i]) / l)) : 0;
  return YD[i] + (YD[i + 1] - YD[i]) * t;
}
function capFloor(x, z, y, self) {
  const g = CAPQ.grid;
  if (!g || !g.segCount) return y;
  const cx = Math.floor((x - g.x0) / g.cell), cz = Math.floor((z - g.z0) / g.cell);
  if (cx < 0 || cz < 0 || cx >= g.nx || cz >= g.nz) return y;
  const edges = CAPQ.edges, ci = cz * g.nx + cx, y0 = y;
  for (let k = g.cellStart[ci], ke = g.cellStart[ci + 1]; k < ke; k++) {
    const sg = g.items[k], fi = g.segEdge[sg], f = edges[fi];
    if (f === self) continue;
    const j = g.segPt[sg], q = f.pts, j3 = j * 3;
    const ax = q[j3], az = q[j3 + 2], dx = q[j3 + 3] - ax, dz = q[j3 + 5] - az;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) continue;
    const al = ((x - ax) * dx + (z - az) * dz) / l;
    if (al < -CAP_PAD || al > l + CAP_PAD) continue;
    const lat = ((z - az) * dx - (x - ax) * dz) / l;
    const hf = f.width / 2 + CAP_PAD;
    if (lat > hf || lat < -hf || CAPQ.skip(f)) continue;
    const s = q[j3 + 1] + ((q[j3 + 4] - q[j3 + 1]) * Math.max(0, Math.min(l, al))) / l;
    if (s < y0 - CAP_LEVEL) continue;
    const yl = CAPQ.yields[fi];
    const t = s - CAP_UNDER - (yl ? Math.max(yl.drop[j], yl.drop[j + 1]) : 0);
    if (t < y) y = t;
  }
  return y;
}

/** True when every point strictly between i0 and i1 lies within tol (plan) / tolY of the chord i0-i1. */
function chordOk(p, i0, i1, tol, tolY) {
  const ax = p[i0 * 3], ay = p[i0 * 3 + 1], az = p[i0 * 3 + 2];
  const dx = p[i1 * 3] - ax, dy = p[i1 * 3 + 1] - ay, dz = p[i1 * 3 + 2] - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return true;
  for (let i = i0 + 1; i < i1; i++) {
    const px = p[i * 3] - ax, pz = p[i * 3 + 2] - az;
    const t = (px * dx + pz * dz) / l2;
    const ex = px - dx * t, ez = pz - dz * t;
    if (ex * ex + ez * ez > tol * tol) return false;
    if (Math.abs(p[i * 3 + 1] - ay - dy * t) > tolY) return false;
  }
  return true;
}

/** Round cap beyond an edge end (end 0 = A, 1 = B), 2 cm low, continuing the end slope. */
function emitCap(ck, e, n, hw, end, withSkirt, segs, lower) {
  const p = e.pts;
  const i = end ? n - 1 : 0;
  const d = end ? n - 2 : 0;
  const sg = end ? 1 : -1; // outward direction = sg * segment direction
  const ox = fx[d] * sg, oz = fz[d] * sg;
  const slope = gr[d] * sg; // rise per metre going outward
  const qx = -oz, qz = ox; // right of the outward direction
  const x = p[i * 3], y = p[i * 3 + 1] - CAP_DROP - (lower || 0), z = p[i * 3 + 2];
  const il = 1 / Math.hypot(slope, 1);
  const nx = -slope * ox * il, nz = -slope * oz * il;
  const c = ck.v(x, lower === undefined ? y : capFloor(x, z, y, e), z, nx, il, nz, 0, 0, 0, KIND.CAP, 127);
  const a0 = -Math.PI / 2 - CAP_OVERLAP, a1 = Math.PI / 2 + CAP_OVERLAP;
  let prev = -1, prevS = -1;
  for (let k = 0; k <= segs; k++) {
    const a = a0 + ((a1 - a0) * k) / segs;
    const ca = Math.cos(a), sa = Math.sin(a);
    const dx = ox * ca + qx * sa, dz = oz * ca + qz * sa;
    const yy = lower === undefined ? y + slope * hw * ca : capFloor(x + dx * hw, z + dz * hw, y + slope * hw * ca, e);
    const v = ck.v(x + dx * hw, yy, z + dz * hw, nx, il, nz, 0, 0, 0, KIND.CAP, 127);
    if (k > 0) ck.tri(DETAIL, c, prev, v);
    prev = v;
    if (withSkirt) {
      const t = ck.v(x + dx * hw, yy, z + dz * hw, dx * 0.55, 0.83, dz * 0.55, 0, 0, 0, KIND.SHOULDER, 127);
      const b = ck.v(x + dx * (hw + SKIRT_W), yy - SKIRT_DROP, z + dz * (hw + SKIRT_W), dx * 0.55, 0.83, dz * 0.55, 1, 0, 0, KIND.SHOULDER, 100);
      if (k > 0) ck.quad(NEAR, prevS, prevS + 1, b, t);
      prevS = t;
    }
  }
}

/** Shoulder skirt along [s0, s1] on one side (sgn = +1 right, -1 left). */
function emitSkirt(ck, e, n, hw, sgn, s0, s1) {
  const median = sgn < 0 && (e.style & S_DIVIDED_LEFT) !== 0;
  const out = median ? MEDIAN_SKIRT_W : SKIRT_W, drop = median ? MEDIAN_SKIRT_DROP : SKIRT_DROP;
  const m = cutRange(e, n, s0, s1);
  let pt = -1;
  for (let k = 0; k < m; k++) {
    const ux = cRx[k] * sgn, uz = cRz[k] * sgn;
    const ul = Math.hypot(ux, uz) || 1;
    const nx = (ux / ul) * 0.55, nz = (uz / ul) * 0.55;
    const t = ck.v(cX[k] + ux * hw, cY[k] - yieldAt(cS[k]), cZ[k] + uz * hw, nx, 0.83, nz, 0, cS[k], 0, KIND.SHOULDER, 127);
    ck.v(cX[k] + ux * (hw + out), cY[k] - drop, cZ[k] + uz * (hw + out), nx, 0.83, nz, 1, cS[k], 0, KIND.SHOULDER, 100);
    if (k > 0) ck.quad(NEAR, pt, pt + 1, t + 1, t);
    pt = t;
  }
}

/**
 * Median island on the left (median) side of the divided carriageway e, against its partner carriageways `cands`
 * (same road, running the other way; each {e, x0, z0, x1, z1} with a plan bounding box). Sampled every MED_STEP m
 * so the pairing can start and stop along the edge. Of each pair the eastbound side draws the island, kerb to
 * kerb, so a pair is never filled twice; the other one only leaves out its skirt there. Both sides must be in this
 * block's edge list (a pair split across block files keeps its narrow skirts). The island tapers
 * to a nose where the pairing starts / stops and at square (junction, dead) ends: tapA / tapB.
 * Returns the [s0, s1, ...] ranges along e where the median skirt is not needed.
 */
function emitMedian(ck, e, n, hw, cands, tapA, tapB, portalA, portalB) {
  const p = e.pts, L = cum[n - 1];
  // the ribbon runs on to the junction centre: the island stops where the junction box starts (trim + a margin)
  const sLo = e.flags & F_JA ? e.trimA + MED_JUNCTION : 0, sHi = e.flags & F_JB ? L - e.trimB - MED_JUNCTION : L;
  const S = []; // samples: [s, px, py, pz, lx, lz, qx, qy, qz, g, own, node]
  for (let i = 0; i < n - 1; i++) {
    const l = cum[i + 1] - cum[i];
    const nk = Math.max(1, Math.ceil(l / MED_STEP));
    const last = i === n - 2;
    const ax = p[i * 3] - rx[i] * hw, az = p[i * 3 + 2] - rz[i] * hw, ay = p[i * 3 + 1];
    const bx = p[i * 3 + 3] - rx[i + 1] * hw, bz = p[i * 3 + 5] - rz[i + 1] * hw, by = p[i * 3 + 4];
    const lx = fz[i], lz = -fx[i];
    // the carriageway heading east draws the island (its partner heads west): one owner at every spot, the same
    // one along a whole road, so consecutive islands never overlap where the two sides split into edges differently
    const own = fx[i] > 0 || (fx[i] === 0 && fz[i] > 0) ? 1 : 0;
    for (let k = 0; k <= (last ? nk : nk - 1); k++) {
      const t = k / nk;
      const px = ax + (bx - ax) * t, py = ay + (by - ay) * t, pz = az + (bz - az) * t;
      const sk = cum[i] + l * t;
      const atPortal = (portalA && sk < MED_STEP) || (portalB && sk > L - MED_STEP);
      const endTol = atPortal ? MED_END_PORTAL : MED_END;
      let best = null, bo = null;
      for (const c of cands) {
        const o = c.e, ow = o.width / 2, R = MED_MAX + ow + 1;
        if (px < c.x0 - R || px > c.x1 + R || pz < c.z0 - R || pz > c.z1 + R) continue;
        const q = o.pts, m = q.length / 3;
        for (let j = 0; j < m - 1; j++) {
          const qax = q[j * 3], qaz = q[j * 3 + 2];
          let dx = q[j * 3 + 3] - qax, dz = q[j * 3 + 5] - qaz;
          const dl = Math.hypot(dx, dz);
          if (dl < 1e-3) continue;
          dx /= dl;
          dz /= dl;
          if (dx * fx[i] + dz * fz[i] > MED_COS) continue;
          const a = (px - qax) * dx + (pz - qaz) * dz;
          if (a < -endTol || a > dl + endTol) continue;
          const tt = Math.max(0, Math.min(1, a / dl));
          const qx = qax + dx * dl * tt + dz * ow, qz = qaz + dz * dl * tt - dx * ow; // partner's left (inner) edge
          const g = (qx - px) * lx + (qz - pz) * lz;
          if (g < MED_MIN || g > MED_MAX || (best && g >= best[9])) continue;
          if (Math.abs((qx - px) * fx[i] + (qz - pz) * fz[i]) > (atPortal ? MED_END_PORTAL : 1) + 0.3 * g) continue;
          const qy = q[j * 3 + 1] + (q[j * 3 + 4] - q[j * 3 + 1]) * tt;
          if (Math.abs(qy - py) > Math.max(1, 0.3 * g)) continue;
          best = [0, 0, 0, 0, 0, 0, qx, qy, qz, g, fx[i] - dx > 0 || (fx[i] === dx && fz[i] - dz > 0) ? 1 : 0, 0];
          bo = o;
        }
      }
      if (best && ribbonAlong((px + best[6]) / 2, (pz + best[8]) / 2, (py + best[7]) / 2, e, bo, fx[i], fz[i])) best = null;
      if (!best) { S.push(null); continue; }
      best[0] = cum[i] + l * t; best[1] = px; best[2] = py; best[3] = pz; best[4] = lx; best[5] = lz; best[11] = k === 0 ? 1 : 0;
      S.push(best);
    }
  }
  const free = [];
  let i = 0;
  while (i < S.length) {
    if (!S[i]) { i++; continue; }
    let j = i;
    while (j + 1 < S.length && S[j + 1] && S[j + 1][10] === S[i][10]) j++;
    // the raised island keeps out of the junction boxes [sLo, sHi]; the rest of the run is paved at grade
    let i2 = i, j2 = j;
    while (i2 <= j && S[i2][0] < sLo) i2++;
    while (j2 >= i && S[j2][0] > sHi) j2--;
    if (S[j][0] - S[i][0] >= 2 * MED_STEP) {
      free.push(S[i][0], S[j][0]);
      if (S[i][10]) {
        if (j2 > i2 && S[j2][0] - S[i2][0] >= 2 * MED_STEP) {
          const tA = S[i2][0] > 0.5 || tapA, tB = S[j2][0] < L - 0.5 || tapB;
          emitIsland(ck, S, i2, j2, tA, tB);
          if (tA) {
            let k = i2;
            while (k < j2 && S[k][0] < S[i2][0] + MED_TAPER) k++;
            emitPave(ck, S, i, k);
          }
          if (tB) {
            let k = j2;
            while (k > i2 && S[k][0] > S[j2][0] - MED_TAPER) k--;
            emitPave(ck, S, k, j);
          }
        } else emitPave(ck, S, i, j);
      }
    }
    i = j + 1;
  }
  return free;
}

/** Island over the samples S[i..j] (see emitMedian), tapered at the run ends tA / tB. */
function emitIsland(ck, S, i, j, tA, tB) {
  let gs = 0;
  for (let k = i; k <= j; k++) gs += S[k][9];
  const narrow = gs / (j - i + 1) < MED_NARROW;
  const kind = narrow ? KIND.KERB : KIND.SHOULDER;
  const sA = S[i][0], sB = S[j][0];
  let prev = -1, gPrev = -1;
  for (let k = i; k <= j; k++) {
    const m = S[k];
    const s = m[0];
    let w = 1;
    if (tA) w = Math.min(w, (s - sA) / MED_TAPER);
    if (tB) w = Math.min(w, (sB - s) / MED_TAPER);
    w = Math.max(0, w);
    // straight stretches: skip samples that add nothing (kept: nodes, run ends, taper, a change in width)
    if (k !== i && k !== j && w >= 1 && !m[11] && Math.abs(m[9] - gPrev) < 0.25) {
      const nx = S[k + 1];
      if (nx && nx[11] === 0 && Math.abs(nx[9] - gPrev) < 0.25) continue;
    }
    gPrev = m[9];
    const px = m[1], py = m[2], pz = m[3], lx = m[4], lz = m[5];
    const qx = px + (m[6] - px) * w, qy = py + (m[7] - py) * w, qz = pz + (m[8] - pz) * w;
    const g = m[9] * w;
    // 0 top near side, 1 top far side, 2/3 near kerb top/bottom, 4/5 far kerb top/bottom
    const v = ck.v(px, py + MED_KERB, pz, 0, 1, 0, 1, s, 0, kind, 122);
    ck.v(qx, qy + MED_KERB, qz, 0, 1, 0, 1 + g, s, 0, kind, 122);
    ck.v(px, py + MED_KERB, pz, -lx, 0, -lz, 0, MED_KERB, 0, KIND.KERB, 112);
    ck.v(px, py - MED_KERB_DROP, pz, -lx, 0, -lz, 0, 0, 0, KIND.KERB, 88);
    ck.v(qx, qy + MED_KERB, qz, lx, 0, lz, 0, MED_KERB, 0, KIND.KERB, 112);
    ck.v(qx, qy - MED_KERB_DROP, qz, lx, 0, lz, 0, 0, 0, KIND.KERB, 88);
    if (prev >= 0) {
      ck.quad(DETAIL, prev, prev + 1, v + 1, v);
      ck.quad(NEAR, prev + 2, prev + 3, v + 3, v + 2); // kerb faces: near version only, like the skirts
      ck.quad(NEAR, prev + 4, prev + 5, v + 5, v + 4);
    }
    prev = v;
  }
}

/**
 * Median paved at grade over the samples S[k0..k1]: beside a tapered nose and inside junction mouths, so no
 * ground shows there. 4 cm low: under the ribbons and under the junction caps (CAP_DROP), never coplanar.
 */
function emitPave(ck, S, k0, k1) {
  if (k1 <= k0) return;
  let pv = -1;
  for (let k = k0; k <= k1; k++) {
    const m = S[k];
    const a = ck.v(m[1], capFloor(m[1], m[3], m[2] - MED_PAVE_DROP, null), m[3], 0, 1, 0, 0, m[0], 0, KIND.SHOULDER, 118);
    ck.v(m[6], capFloor(m[6], m[8], m[7] - MED_PAVE_DROP, null), m[8], 0, 1, 0, 0, m[0], 0, KIND.SHOULDER, 118);
    if (pv >= 0) ck.quad(DETAIL, pv, pv + 1, a + 1, a);
    pv = a;
  }
}

/** Is (x, z) at about height y on the ribbon of an edge other than a and b that runs along the direction (ux, uz)? */
function ribbonAlong(x, z, y, a, b, ux, uz) {
  const g = CAPQ.grid;
  if (!g || !g.segCount) return false;
  const cx = Math.floor((x - g.x0) / g.cell), cz = Math.floor((z - g.z0) / g.cell);
  if (cx < 0 || cz < 0 || cx >= g.nx || cz >= g.nz) return false;
  const edges = CAPQ.edges, ci = cz * g.nx + cx;
  for (let k = g.cellStart[ci], ke = g.cellStart[ci + 1]; k < ke; k++) {
    const sg = g.items[k], f = edges[g.segEdge[sg]];
    if (f === a || f === b) continue;
    const j3 = g.segPt[sg] * 3, q = f.pts;
    const ax = q[j3], az = q[j3 + 2], dx = q[j3 + 3] - ax, dz = q[j3 + 5] - az;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) continue;
    const al = ((x - ax) * dx + (z - az) * dz) / l;
    if (al < 0 || al > l) continue;
    const lat = ((z - az) * dx - (x - ax) * dz) / l, hf = f.width / 2;
    if (lat > hf || lat < -hf || Math.abs((dx * ux + dz * uz) / l) < 0.7 || CAPQ.skip(f)) continue;
    if (Math.abs(q[j3 + 1] + ((q[j3 + 4] - q[j3 + 1]) * al) / l - y) < 1.0) return true;
  }
  return false;
}

/**
 * Stretches [g0, g1, ...] of [s0, s1] along the prepared ground edge e where its sidewalk on side sgn would lie in
 * the plane of another edge's carriageway (that road is a kerb height above this one there): asphalt against
 * concrete in one plane. The sidewalk is left out there; the carriageway is the surface (the physics agree to 3 cm).
 */
function sidewalkGaps(e, n, hw, sgn, s0, s1) {
  const g = CAPQ.grid, out = [];
  if (!g || !g.segCount) return out;
  const edges = CAPQ.edges, p = e.pts;
  for (let i = 0; i < n - 1; i++) {
    if (cum[i + 1] <= s0 || cum[i] >= s1) continue;
    const le = cum[i + 1] - cum[i];
    if (le < 1e-3) continue;
    const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2];
    const ex = p[i * 3 + 3] - ax, ey = p[i * 3 + 4] - ay, ez = p[i * 3 + 5] - az;
    const r = hw + SW_WIDTH;
    const c0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - r - g.x0) / g.cell)), c1 = Math.min(g.nx - 1, Math.floor((Math.max(ax, ax + ex) + r - g.x0) / g.cell));
    const r0 = Math.max(0, Math.floor((Math.min(az, az + ez) - r - g.z0) / g.cell)), r1 = Math.min(g.nz - 1, Math.floor((Math.max(az, az + ez) + r - g.z0) / g.cell));
    for (let rr = r0; rr <= r1; rr++) {
      for (let c = c0; c <= c1; c++) {
        for (let k = g.cellStart[rr * g.nx + c], ke = g.cellStart[rr * g.nx + c + 1]; k < ke; k++) {
          const sg = g.items[k], f = edges[g.segEdge[sg]];
          if (f === e) continue;
          const j3 = g.segPt[sg] * 3, q = f.pts;
          const px = q[j3], pz = q[j3 + 2], fx0 = q[j3 + 3] - px, fz0 = q[j3 + 5] - pz;
          const lf = Math.hypot(fx0, fz0);
          if (lf < 1e-3) continue;
          const py = q[j3 + 1], gf = (q[j3 + 4] - py) / lf, dx = fx0 / lf, dz = fz0 / lf;
          // quick height test at the nearer end before the clipping
          if (Math.min(py, q[j3 + 4]) > Math.max(ay, ay + ey) + SW_HEIGHT + SW_CLIP_LEVEL || Math.max(py, q[j3 + 4]) < Math.min(ay, ay + ey) + SW_HEIGHT - SW_CLIP_LEVEL) continue;
          for (let o = 0; o < 3; o++) {
            const off = sgn * (hw + 0.15 + o * 0.85);
            if (!stripRange(ax, az, ex, ez, fx[i], fz[i], off, px, pz, dx, dz, lf, f.width / 2, 0, 0, 0, 1)) continue;
            const t0 = CLIP_T[0], t1 = CLIP_T[1];
            const sx = ax - fz[i] * off - px, sz = az + fx[i] * off - pz;
            let hit = false;
            for (let w = 0; w < 2 && !hit; w++) {
              const t = w ? t1 : t0;
              const al = Math.max(0, Math.min(lf, (sx + ex * t) * dx + (sz + ez * t) * dz));
              hit = Math.abs(py + gf * al - (ay + ey * t + SW_HEIGHT)) < SW_CLIP_LEVEL;
            }
            if (hit && !CAPQ.skip(f)) out.push(cum[i] + t0 * le, cum[i] + t1 * le);
          }
        }
      }
    }
  }
  if (!out.length) return out;
  // sort, merge, clamp to [s0, s1]; drop short gaps, then short pieces of sidewalk between gaps
  const iv = [];
  for (let k = 0; k < out.length; k += 2) iv.push([Math.max(s0, out[k]), Math.min(s1, out[k + 1])]);
  iv.sort((a, b) => a[0] - b[0]);
  out.length = 0;
  for (const [a, b] of iv) {
    if (b <= a) continue;
    if (out.length && a - out[out.length - 1] < SW_CLIP_MIN_FREE) { if (b > out[out.length - 1]) out[out.length - 1] = b; } else out.push(a, b);
  }
  let w = 0;
  for (let k = 0; k < out.length; k += 2) if (out[k + 1] - out[k] >= SW_CLIP_MIN) { out[w++] = out[k]; out[w++] = out[k + 1]; }
  out.length = w;
  if (out.length && out[0] - s0 < SW_CLIP_MIN_FREE) out[0] = s0;
  if (out.length && s1 - out[out.length - 1] < SW_CLIP_MIN_FREE) out[out.length - 1] = s1;
  return out;
}

/**
 * Stretches [g0, g1, ...] of [s0, s1] along the prepared ground edge e where the ground just outside its edge on side
 * sgn is the carriageway of another drawn edge at the same level: no shoulder bank is needed there (see
 * SKIRT_CLIP_LEVEL). Same clipping as sidewalkGaps; both ends of a piece must be on the level.
 */
function skirtGaps(e, n, hw, sgn, s0, s1) {
  const g = CAPQ.grid, out = [];
  if (!g || !g.segCount) return out;
  const edges = CAPQ.edges, p = e.pts;
  const off = sgn * (hw + SKIRT_CLIP_OFF);
  for (let i = 0; i < n - 1; i++) {
    if (cum[i + 1] <= s0 || cum[i] >= s1) continue;
    const le = cum[i + 1] - cum[i];
    if (le < 1e-3) continue;
    const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2];
    const ex = p[i * 3 + 3] - ax, ey = p[i * 3 + 4] - ay, ez = p[i * 3 + 5] - az;
    const r = hw + SKIRT_CLIP_OFF;
    const c0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - r - g.x0) / g.cell)), c1 = Math.min(g.nx - 1, Math.floor((Math.max(ax, ax + ex) + r - g.x0) / g.cell));
    const r0 = Math.max(0, Math.floor((Math.min(az, az + ez) - r - g.z0) / g.cell)), r1 = Math.min(g.nz - 1, Math.floor((Math.max(az, az + ez) + r - g.z0) / g.cell));
    for (let rr = r0; rr <= r1; rr++) {
      for (let c = c0; c <= c1; c++) {
        for (let k = g.cellStart[rr * g.nx + c], ke = g.cellStart[rr * g.nx + c + 1]; k < ke; k++) {
          const sg = g.items[k], f = edges[g.segEdge[sg]];
          if (f === e) continue;
          const j3 = g.segPt[sg] * 3, q = f.pts;
          const px = q[j3], pz = q[j3 + 2], fx0 = q[j3 + 3] - px, fz0 = q[j3 + 5] - pz;
          const lf = Math.hypot(fx0, fz0);
          if (lf < 1e-3) continue;
          const py = q[j3 + 1], gf = (q[j3 + 4] - py) / lf, dx = fx0 / lf, dz = fz0 / lf;
          if (Math.min(py, q[j3 + 4]) > Math.max(ay, ay + ey) + SKIRT_CLIP_LEVEL || Math.max(py, q[j3 + 4]) < Math.min(ay, ay + ey) - SKIRT_CLIP_LEVEL) continue;
          if (!stripRange(ax, az, ex, ez, fx[i], fz[i], off, px, pz, dx, dz, lf, f.width / 2, 0, 0, 0, 1)) continue;
          const t0 = CLIP_T[0], t1 = CLIP_T[1];
          const sx = ax - fz[i] * off - px, sz = az + fx[i] * off - pz;
          let hit = true;
          for (let w = 0; w < 2 && hit; w++) {
            const t = w ? t1 : t0;
            const al = Math.max(0, Math.min(lf, (sx + ex * t) * dx + (sz + ez * t) * dz));
            hit = Math.abs(py + gf * al - (ay + ey * t)) < SKIRT_CLIP_LEVEL;
          }
          if (hit && !CAPQ.skip(f)) out.push(cum[i] + t0 * le, cum[i] + t1 * le);
        }
      }
    }
  }
  if (!out.length) return out;
  // sort, merge, clamp to [s0, s1]; drop short gaps, then short pieces of bank between gaps
  const iv = [];
  for (let k = 0; k < out.length; k += 2) iv.push([Math.max(s0, out[k]), Math.min(s1, out[k + 1])]);
  iv.sort((a, b) => a[0] - b[0]);
  out.length = 0;
  for (const [a, b] of iv) {
    if (b <= a) continue;
    if (out.length && a - out[out.length - 1] < SW_CLIP_MIN_FREE) { if (b > out[out.length - 1]) out[out.length - 1] = b; } else out.push(a, b);
  }
  let w = 0;
  for (let k = 0; k < out.length; k += 2) if (out[k + 1] - out[k] >= SW_CLIP_MIN) { out[w++] = out[k]; out[w++] = out[k + 1]; }
  out.length = w;
  return out;
}

/** emitSkirt along [s0, s1] without the stretches of skirtGaps. */
function emitSkirtFree(ck, e, n, hw, sgn, s0, s1) {
  const gp = skirtGaps(e, n, hw, sgn, s0, s1);
  let s = s0;
  for (let k = 0; k <= gp.length; k += 2) {
    const sEnd = k < gp.length ? gp[k] : s1;
    if (sEnd - s > 0.05) emitSkirt(ck, e, n, hw, sgn, s, sEnd);
    if (k < gp.length) s = gp[k + 1];
  }
}

/** Drop cut points that lie within tol of the chord between their kept neighbours (in place). */
function simplifyCut(m, tol) {
  let w = 1, k0 = 0;
  while (k0 < m - 1) {
    let j = k0 + 1;
    for (; j < m - 1; j++) {
      // can we skip point j, i.e. is every point in (k0, j] within tol of the chord k0 -> j+1 ?
      const dx = cX[j + 1] - cX[k0], dy = cY[j + 1] - cY[k0], dz = cZ[j + 1] - cZ[k0];
      const l2 = dx * dx + dz * dz;
      let ok = l2 > 1e-8;
      for (let i = k0 + 1; ok && i <= j; i++) {
        const px = cX[i] - cX[k0], pz = cZ[i] - cZ[k0];
        const t = (px * dx + pz * dz) / l2;
        const ex = px - dx * t, ez = pz - dz * t;
        if (ex * ex + ez * ez > tol * tol || Math.abs(cY[i] - cY[k0] - dy * t) > tol) ok = false;
      }
      if (!ok) break;
    }
    cX[w] = cX[j]; cY[w] = cY[j]; cZ[w] = cZ[j]; cRx[w] = cRx[j]; cRz[w] = cRz[j]; cS[w] = cS[j];
    w++;
    k0 = j;
  }
  return w;
}

/**
 * Raised sidewalk strip along [s0, s1] on one side: top (+0.15), kerb face, optional back face and
 * end faces. `inner` is the lateral offset of the kerb line. Top quads go to the detail range unless
 * `lite` (bridges keep their walkway in the far version).
 */
function emitSidewalk(ck, e, n, inner, sgn, s0, s1, withBack, lite) {
  let m = cutRange(e, n, s0, s1);
  if (m < 2) return;
  m = simplifyCut(m, SW_TOL);
  const len = s1 - s0;
  const detail = lite ? MID : DETAIL;
  let prev = -1;
  for (let k = 0; k < m; k++) {
    const ux = cRx[k] * sgn, uz = cRz[k] * sgn;
    const ul = Math.hypot(ux, uz) || 1;
    const hx = ux / ul, hz = uz / ul;
    const xi = cX[k] + ux * (inner - KERB_INSET), zi = cZ[k] + uz * (inner - KERB_INSET);
    const xo = cX[k] + ux * (inner + SW_WIDTH), zo = cZ[k] + uz * (inner + SW_WIDTH);
    const y = cY[k], yt = y + SW_HEIGHT, s = cS[k] - s0;
    const v0 = ck.v(xi, yt, zi, 0, 1, 0, 0, s, len, KIND.SIDEWALK, 127); // top inner
    ck.v(xo, yt, zo, 0, 1, 0, SW_WIDTH, s, len, KIND.SIDEWALK, 127); // top outer
    ck.v(xi, yt, zi, -hx, 0, -hz, 0, SW_HEIGHT, 0, KIND.KERB, 127); // kerb top
    ck.v(xi, y - 0.1, zi, -hx, 0, -hz, 0, 0, 0, KIND.KERB, 96); // kerb bottom
    if (withBack) {
      ck.v(xo, yt, zo, hx, 0, hz, 0, SW_HEIGHT, 0, KIND.KERB, 110);
      ck.v(xo, y - SW_BACK_DROP, zo, hx, 0, hz, 0, 0, 0, KIND.KERB, 70);
    }
    if (k > 0) {
      ck.quad(detail, prev, prev + 1, v0 + 1, v0);
      ck.quad(detail, prev + 2, prev + 3, v0 + 3, v0 + 2);
      if (withBack) ck.quad(NEAR, prev + 4, prev + 5, v0 + 5, v0 + 4);
    }
    if (k === 0 || k === m - 1) {
      // end face, normal along the strip pointing away from it
      const dir = k === 0 ? -1 : 1;
      const tx = hz * sgn * dir, tz = -hx * sgn * dir; // forward (A->B) * dir
      const a = ck.v(xi, yt, zi, tx, 0, tz, 0, SW_HEIGHT, 0, KIND.KERB, 120);
      ck.v(xo, yt, zo, tx, 0, tz, SW_WIDTH, SW_HEIGHT, 0, KIND.KERB, 120);
      ck.v(xo, y - 0.1, zo, tx, 0, tz, SW_WIDTH, 0, 0, KIND.KERB, 90);
      ck.v(xi, y - 0.1, zi, tx, 0, tz, 0, 0, 0, KIND.KERB, 90);
      ck.quad(detail, a, a + 1, a + 2, a + 3);
    }
    prev = v0;
  }
}

/**
 * Bridge deck structure along the whole edge: gutter shelf or walkway, barriers, fascia, underside.
 * tube = closed box (walls + roof) for the over-water tunnel; limL / limR = its clear half widths per point and
 * extL / extR = the outer limit of its structure (tubeLimits); sharedMask bit 1 / 2 = the left / right side is the
 * divider shared with the partner tube: it gets the inner face only and roof and floor reach to its mid line.
 * capA / capB close the open ends of the tube structure at a portal (wall sections, roof slab).
 * Returns the slab half widths [left, right] (at the first point for a tube).
 */
function emitDeck(ck, e, n, hw, tube, deepFascia, limL, limR, extL, extR, sharedMask, capA, capB) {
  const p = e.pts;
  const swL = !tube && (e.flags & F_SWL) !== 0, swR = !tube && (e.flags & F_SWR) !== 0;
  const L = cum[n - 1];
  if (swL) emitSidewalk(ck, e, n, hw, -1, 0, L, false, true);
  if (swR) emitSidewalk(ck, e, n, hw, 1, 0, L, false, true);
  const oL = hw + (swL ? SW_WIDTH : SHELF_W), oR = hw + (swR ? SW_WIDTH : SHELF_W);
  const twin = tube && limL;
  const sharedL = twin && (sharedMask & 1) !== 0, sharedR = twin && (sharedMask & 2) !== 0;
  // a wall standing inside the carriageway edge (centre lines closer than the data should have them): no shelf
  let tightL = false, tightR = false;
  if (twin) {
    for (let i = 0; i < n; i++) {
      if (limL[i] < hw + 1e-3) tightL = true;
      if (limR[i] < hw + 1e-3) tightR = true;
    }
  }
  // inner wall offset and outer slab extent of a side at point i
  const inner = (side, i) => (twin ? (side ? limR[i] : limL[i]) : side ? oR : oL);
  const outer = (side, i) => (twin ? (side ? extR[i] : extL[i]) : inner(side, i) + BARRIER_W);
  const wallH = tube ? TUBE_H : BARRIER_H;
  const bottom = tube ? TUBE_BOTTOM : deepFascia ? 3.0 : e.flags & F_GLOBAL ? DECK_THICK : DECK_THICK_LOCAL;
  const prev = [-1, -1];
  let prevU = -1, prevRoof = -1;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const s = cum[i];
    for (let side = 0; side < 2; side++) {
      const sgn = side ? 1 : -1;
      const o = inner(side, i), oo = outer(side, i);
      const shared = side ? sharedR : sharedL;
      const tight = side ? tightR : tightL;
      const sw = side ? swR : swL;
      const ux = rx[i] * sgn, uz = rz[i] * sgn;
      const ul = Math.hypot(ux, uz) || 1;
      const hx = ux / ul, hz = uz / ul;
      const base = y + (sw ? SW_HEIGHT : 0);
      const top = y + wallH + (tube ? TUBE_ROOF : 0);
      const xi = x + ux * o, zi = z + uz * o;
      const xo = x + ux * oo, zo = z + uz * oo;
      const he = Math.min(hw, o);
      const xe = x + ux * he, ze = z + uz * he;
      // 0,1 shelf (carriageway edge -> barrier foot)   2,3 inner face   4,5 barrier top   6,7 outer face / fascia
      const v0 = ck.v(xe, y, ze, 0, 1, 0, 0, s, tube ? FACE_SHELF : 0, KIND.CONCRETE, 105);
      ck.v(xi, y, zi, 0, 1, 0, SHELF_W, s, tube ? FACE_SHELF : 0, KIND.CONCRETE, 96);
      ck.v(xi, base, zi, -hx, 0, -hz, s, 0, tube ? FACE_WALL : 0, KIND.CONCRETE, tube ? 100 : 92);
      ck.v(xi, y + wallH, zi, -hx, 0, -hz, s, wallH, tube ? FACE_WALL : 0, KIND.CONCRETE, tube ? 112 : 122);
      ck.v(xi, top, zi, 0, 1, 0, s, 0, 0, KIND.CONCRETE, 127);
      ck.v(xo, top, zo, 0, 1, 0, s, BARRIER_W, 0, KIND.CONCRETE, 127);
      ck.v(xo, top, zo, hx, 0, hz, s, top - y + bottom, 0, KIND.CONCRETE, 122);
      ck.v(xo, y - bottom, zo, hx, 0, hz, s, 0, 0, KIND.CONCRETE, 84);
      const q = prev[side];
      if (q >= 0) {
        if (!sw && !tight) ck.quad(MID, q, q + 1, v0 + 1, v0);
        ck.quad(MID, q + 2, q + 3, v0 + 3, v0 + 2);
        if (!tube) ck.quad(MID, q + 4, q + 5, v0 + 5, v0 + 4);
        if (!shared) ck.quad(MID, q + 6, q + 7, v0 + 7, v0 + 6);
      }
      prev[side] = v0;
    }
    // underside (left outer -> right outer), facing down
    const eL = outer(0, i), eR = outer(1, i), iL = inner(0, i), iR = inner(1, i);
    const lx = x - rx[i] * eL, lz = z - rz[i] * eL;
    const rx2 = x + rx[i] * eR, rz2 = z + rz[i] * eR;
    const u = ck.v(lx, y - bottom, lz, 0, -1, 0, -oL, s, 0, KIND.CONCRETE, 52);
    ck.v(rx2, y - bottom, rz2, 0, -1, 0, oR, s, 0, KIND.CONCRETE, 52);
    if (prevU >= 0) ck.quad(MID, prevU, prevU + 1, u + 1, u);
    prevU = u;
    if (tube) {
      // roof: inside ceiling (facing down) and outside top (facing up)
      const il = x - rx[i] * iL, ilz = z - rz[i] * iL, ir = x + rx[i] * iR, irz = z + rz[i] * iR;
      const r0 = ck.v(il, y + wallH, ilz, 0, -1, 0, -iL, s, FACE_CEILING, KIND.CONCRETE, 96);
      ck.v(ir, y + wallH, irz, 0, -1, 0, iR, s, FACE_CEILING, KIND.CONCRETE, 96);
      ck.v(lx, y + wallH + TUBE_ROOF, lz, 0, 1, 0, -eL, s, 0, KIND.CONCRETE, 120);
      ck.v(rx2, y + wallH + TUBE_ROOF, rz2, 0, 1, 0, eR, s, 0, KIND.CONCRETE, 120);
      if (prevRoof >= 0) {
        ck.quad(MID, prevRoof, prevRoof + 1, r0 + 1, r0);
        ck.quad(MID, prevRoof + 2, prevRoof + 3, r0 + 3, r0 + 2);
      }
      prevRoof = r0;
    }
  }
  if (tube) {
    // portal ends: the cut faces of both walls (inner face -> outer limit, floor slab to roof top) and of the roof
    // slab between them, facing out of the tube. Two-sided (wound both ways) so the winding of `side` cannot hide one.
    for (let end = 0; end < 2; end++) {
      if (!(end ? capB : capA)) continue;
      const i = end ? n - 1 : 0, d = end ? n - 2 : 0;
      const sg = end ? 1 : -1;
      const nx = fx[d] * sg, nz = fz[d] * sg;
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const y0 = y - bottom, y1 = y + wallH, y2 = y + wallH + TUBE_ROOF;
      const face = (a0, a1, ya, yb, shade) => {
        // a0 / a1: signed metres right of the centreline
        const v = ck.v(x + rx[i] * a0, yb, z + rz[i] * a0, nx, 0, nz, a0, yb - ya, 0, KIND.CONCRETE, shade);
        ck.v(x + rx[i] * a1, yb, z + rz[i] * a1, nx, 0, nz, a1, yb - ya, 0, KIND.CONCRETE, shade);
        ck.v(x + rx[i] * a1, ya, z + rz[i] * a1, nx, 0, nz, a1, 0, 0, KIND.CONCRETE, shade - 14);
        ck.v(x + rx[i] * a0, ya, z + rz[i] * a0, nx, 0, nz, a0, 0, 0, KIND.CONCRETE, shade - 14);
        ck.quad(MID, v, v + 1, v + 2, v + 3);
        ck.quad(MID, v + 3, v + 2, v + 1, v);
      };
      face(-outer(0, i), -inner(0, i), y0, y2, 110);
      face(inner(1, i), outer(1, i), y0, y2, 110);
      face(-inner(0, i), inner(1, i), y1, y2, 104);
    }
  }
  return [outer(0, 0), outer(1, 0)];
}

/** Is (x, z) on the carriageway of deck edge f (pad m beyond its edge counts too), at about height y? */
function onCarriageway(f, x, y, z, pad) {
  const q = f.pts, m = q.length / 3, hw = f.width / 2 + pad;
  if (hw <= 0) return false;
  for (let j = 0; j < m - 1; j++) {
    const ax = q[j * 3], az = q[j * 3 + 2], dx = q[j * 3 + 3] - ax, dz = q[j * 3 + 5] - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const l = Math.sqrt(l2);
    const al = ((x - ax) * dx + (z - az) * dz) / l;
    if (al < (j === 0 ? DECK_END_INSET : 0) || al > l - (j === m - 2 ? DECK_END_INSET : 0)) continue;
    const lat = ((z - az) * dx - (x - ax) * dz) / l;
    if (lat > hw || lat < -hw) continue;
    const fy = q[j * 3 + 1] + ((q[j * 3 + 4] - q[j * 3 + 1]) * al) / l;
    if (Math.abs(fy - y) < DECK_SAME_LEVEL) return true;
  }
  return false;
}

const dkP = { x: 0, y: 0, z: 0, rx: 0, rz: 0 };
/** Centreline point and unit right vector of the prepared edge e at arclength s (uses the scratch arrays). */
function deckPoint(e, n, s) {
  const p = e.pts;
  let i = 0;
  while (i < n - 2 && cum[i + 1] < s) i++;
  const l = cum[i + 1] - cum[i];
  const t = l > 1e-6 ? Math.max(0, Math.min(1, (s - cum[i]) / l)) : 0;
  dkP.x = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t;
  dkP.y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
  dkP.z = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t;
  dkP.rx = -fz[i];
  dkP.rz = fx[i];
  return dkP;
}

/** Does edge e give way to deck f where their structures collide? (the narrower one, then the higher id) */
const deckYields = (e, f) => e.width < f.width - 1e-3 || (Math.abs(e.width - f.width) <= 1e-3 && e.id > f.id);

/**
 * Ranges [s0, s1, ...] along the prepared deck edge e where something of its side (sgn) must not be drawn because
 * the lateral offsets `offs` (m from the centreline) stand on the carriageway of one of the decks `nb`.
 * yieldPad > 0: e also gives way where it reaches the side strip (yieldPad m) of a deck it yields to.
 */
function deckGaps(e, n, sgn, offs, nb, yieldPad) {
  const L = cum[n - 1];
  const hit = (s) => {
    const c = deckPoint(e, n, s);
    const cx = c.x, cy = c.y, cz = c.z, ux = c.rx * sgn, uz = c.rz * sgn;
    for (let k = 0; k < nb.length; k++) {
      const f = nb[k];
      const pad = yieldPad > 0 && deckYields(e, f) ? yieldPad : 0;
      for (let o = 0; o < offs.length; o++) if (onCarriageway(f, cx + ux * offs[o], cy, cz + uz * offs[o], o === offs.length - 1 ? pad : 0)) return true;
    }
    return false;
  };
  const edge = (a, b, ha) => { // bisect the change between a (state ha) and b
    for (let it = 0; it < 6; it++) {
      const m = (a + b) / 2;
      if (hit(m) === ha) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  const out = [];
  const steps = Math.max(1, Math.ceil(L / DECK_GAP_STEP));
  let ps = 0, ph = hit(0), open = ph ? 0 : -1;
  for (let k = 1; k <= steps; k++) {
    const s = (L * k) / steps, h = hit(s);
    if (h !== ph) {
      const c = edge(ps, s, ph);
      if (h) open = c;
      else { out.push(open, c); open = -1; }
    }
    ps = s; ph = h;
  }
  if (open >= 0) out.push(open, L);
  // drop short gaps, then short free stretches between gaps
  let w = 0;
  for (let k = 0; k < out.length; k += 2) if (out[k + 1] - out[k] >= DECK_GAP_MIN) { out[w++] = out[k]; out[w++] = out[k + 1]; }
  out.length = w;
  for (let k = 2; k < out.length; ) {
    if (out[k] - out[k - 1] < DECK_GAP_MIN_FREE) out.splice(k - 1, 2);
    else k += 2;
  }
  if (out.length && out[0] < DECK_GAP_MIN_FREE) out[0] = 0;
  if (out.length && L - out[out.length - 1] < DECK_GAP_MIN_FREE) out[out.length - 1] = L;
  return out;
}

/**
 * Per point of the prepared deck edge e: 1 where its ribbon must be drawn RIBBON_DROP lower because it lies on the
 * carriageway of a deck it yields to (anywhere along the two segments at that point), or null when it never does.
 */
function ribbonDrop(e, n, hw, nb) {
  const dom = nb.filter((f) => deckYields(e, f));
  if (!dom.length) return null;
  const L = cum[n - 1], steps = Math.max(1, Math.ceil(L / DECK_GAP_STEP));
  let any = false;
  const drop = new Uint8Array(n);
  for (let k = 0; k <= steps; k++) {
    const s = (L * k) / steps, c = deckPoint(e, n, s);
    const cx = c.x, cy = c.y, cz = c.z, ux = c.rx, uz = c.rz;
    let h = false;
    for (let j = 0; j < dom.length && !h; j++) {
      h = onCarriageway(dom[j], cx - ux * (hw - 0.05), cy, cz - uz * (hw - 0.05), 0) || onCarriageway(dom[j], cx, cy, cz, 0) ||
        onCarriageway(dom[j], cx + ux * (hw - 0.05), cy, cz + uz * (hw - 0.05), 0);
    }
    if (!h) continue;
    any = true;
    for (let i = 0; i < n; i++) if (s >= (i > 0 ? cum[i - 1] : 0) - 1e-6 && s <= (i < n - 1 ? cum[i + 1] : L) + 1e-6) drop[i] = 1;
  }
  return any ? drop : null;
}

/** Calls fn(s0, s1) for every stretch of [0, L] that is not in the gap list. */
function forFree(gaps, L, fn) {
  let s = 0;
  for (let k = 0; k <= gaps.length; k += 2) {
    const e = k < gaps.length ? gaps[k] : L;
    if (e - s > 1e-3) fn(s, e);
    if (k < gaps.length) s = gaps[k + 1];
  }
}

/** One side of a deck along [s0, s1]: gutter shelf (no walkway), barrier (inner face, top, outer face / fascia). */
function emitDeckWall(ck, e, n, hw, sgn, o, sw, bottom, s0, s1, faceA, faceB) {
  const m = cutRange(e, n, s0, s1);
  if (m < 2) return;
  const oo = o + BARRIER_W;
  let q = -1;
  for (let k = 0; k < m; k++) {
    const ux = cRx[k] * sgn, uz = cRz[k] * sgn;
    const ul = Math.hypot(ux, uz) || 1;
    const hx = ux / ul, hz = uz / ul;
    const x = cX[k], y = cY[k], z = cZ[k], s = cS[k];
    const top = y + BARRIER_H;
    const xi = x + ux * o, zi = z + uz * o, xo = x + ux * oo, zo = z + uz * oo;
    const v0 = ck.v(x + ux * hw, y, z + uz * hw, 0, 1, 0, 0, s, 0, KIND.CONCRETE, 105);
    ck.v(xi, y, zi, 0, 1, 0, SHELF_W, s, 0, KIND.CONCRETE, 96);
    ck.v(xi, y, zi, -hx, 0, -hz, s, 0, 0, KIND.CONCRETE, 92);
    ck.v(xi, top, zi, -hx, 0, -hz, s, BARRIER_H, 0, KIND.CONCRETE, 122);
    ck.v(xi, top, zi, 0, 1, 0, s, 0, 0, KIND.CONCRETE, 127);
    ck.v(xo, top, zo, 0, 1, 0, s, BARRIER_W, 0, KIND.CONCRETE, 127);
    ck.v(xo, top, zo, hx, 0, hz, s, BARRIER_H + bottom, 0, KIND.CONCRETE, 122);
    ck.v(xo, y - bottom, zo, hx, 0, hz, s, 0, 0, KIND.CONCRETE, 84);
    if (q >= 0) {
      if (!sw) ck.quad(MID, q, q + 1, v0 + 1, v0);
      ck.quad(MID, q + 2, q + 3, v0 + 3, v0 + 2);
      ck.quad(MID, q + 4, q + 5, v0 + 5, v0 + 4);
      ck.quad(MID, q + 6, q + 7, v0 + 7, v0 + 6);
    }
    q = v0;
    if ((k === 0 && faceA) || (k === m - 1 && faceB)) {
      // cut end of the barrier: close its section (deck surface to barrier top), facing away from the run
      const dir = k === 0 ? -1 : 1;
      const tx = hz * sgn * dir, tz = -hx * sgn * dir;
      const a = ck.v(xi, top, zi, tx, 0, tz, 0, BARRIER_H, 0, KIND.CONCRETE, 116);
      ck.v(xo, top, zo, tx, 0, tz, BARRIER_W, BARRIER_H, 0, KIND.CONCRETE, 116);
      ck.v(xo, y - bottom, zo, tx, 0, tz, BARRIER_W, -bottom, 0, KIND.CONCRETE, 90);
      ck.v(xi, y - bottom, zi, tx, 0, tz, 0, -bottom, 0, KIND.CONCRETE, 90);
      ck.quad(MID, a, a + 1, a + 2, a + 3);
    }
  }
}

/** Lowest carriageway surface of the decks nb at (x, z) near height y, or y when none of them is there. */
function deckFloor(nb, x, y, z) {
  let best = y;
  for (let k = 0; k < nb.length; k++) {
    const q = nb[k].pts, m = q.length / 3, hw = nb[k].width / 2;
    for (let j = 0; j < m - 1; j++) {
      const ax = q[j * 3], az = q[j * 3 + 2], dx = q[j * 3 + 3] - ax, dz = q[j * 3 + 5] - az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const l = Math.sqrt(l2);
      const al = ((x - ax) * dx + (z - az) * dz) / l;
      if (al < 0 || al > l) continue;
      const lat = ((z - az) * dx - (x - ax) * dz) / l;
      if (lat > hw || lat < -hw) continue;
      const fy = q[j * 3 + 1] + ((q[j * 3 + 4] - q[j * 3 + 1]) * al) / l;
      if (Math.abs(fy - y) < DECK_SAME_LEVEL && fy < best) best = fy;
    }
  }
  return best;
}

/**
 * Concrete strip that closes the deck top beside the carriageway where barrier / walkway are left out. Its outer
 * edge goes down to the carriageway it runs onto (decks that overlap at slightly different heights), so it is
 * always under that carriageway and never coplanar with it.
 */
function emitDeckGore(ck, e, n, hw, sgn, outer, s0, s1, nb) {
  const m = cutRange(e, n, s0, s1);
  let q = -1;
  for (let k = 0; k < m; k++) {
    const ux = cRx[k] * sgn, uz = cRz[k] * sgn;
    const xo = cX[k] + ux * outer, zo = cZ[k] + uz * outer;
    const xm = cX[k] + ux * (hw + 0.1), zm = cZ[k] + uz * (hw + 0.1);
    const yi = Math.min(cY[k], deckFloor(nb, xm, cY[k], zm)) - GORE_DROP;
    const yo = Math.min(cY[k], deckFloor(nb, xo, cY[k], zo)) - GORE_DROP;
    const v0 = ck.v(cX[k] + ux * (hw - 0.05), Math.min(cY[k] - GORE_DROP, yi), cZ[k] + uz * (hw - 0.05), 0, 1, 0, 0, cS[k], 0, KIND.CONCRETE, 100);
    ck.v(xo, Math.min(yi, yo), zo, 0, 1, 0, outer - hw, cS[k], 0, KIND.CONCRETE, 100);
    if (q >= 0) ck.quad(MID, q, q + 1, v0 + 1, v0);
    q = v0;
  }
}

/**
 * Deck structure of an edge that has other decks beside it (ramp merge / diverge): like emitDeck without a tube,
 * but each side is drawn only where it does not stand on another deck's carriageway. gaps = [wallL, wallR, walkL, walkR]
 * (range lists from deckGaps), nb = the decks beside it. Returns the slab half widths [left, right].
 */
function emitDeckClipped(ck, e, n, hw, deepFascia, gaps, nb) {
  const p = e.pts, L = cum[n - 1];
  const bottom = deepFascia ? 3.0 : e.flags & F_GLOBAL ? DECK_THICK : DECK_THICK_LOCAL;
  const half = [0, 0];
  for (let side = 0; side < 2; side++) {
    const sgn = side ? 1 : -1;
    const sw = (e.flags & (side ? F_SWR : F_SWL)) !== 0;
    const o = hw + (sw ? SW_WIDTH : SHELF_W);
    half[side] = o + BARRIER_W;
    const wall = gaps[side], walk = gaps[2 + side];
    forFree(wall, L, (s0, s1) => emitDeckWall(ck, e, n, hw, sgn, o, sw, bottom, s0, s1, s0 > 1e-3, s1 < L - 1e-3));
    for (let k = 0; k < wall.length; k += 2) emitDeckGore(ck, e, n, hw, sgn, o + BARRIER_W, wall[k], wall[k + 1], nb);
    if (sw) {
      forFree(walk, L, (s0, s1) => emitSidewalk(ck, e, n, hw, sgn, s0, s1, false, true));
      for (let k = 0; k < walk.length; k += 2) emitDeckGore(ck, e, n, hw, sgn, o + BARRIER_W, walk[k], walk[k + 1], nb);
    }
  }
  // underside (left outer -> right outer), facing down
  let prevU = -1;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const u = ck.v(x - rx[i] * half[0], y - bottom, z - rz[i] * half[0], 0, -1, 0, -half[0], cum[i], 0, KIND.CONCRETE, 52);
    ck.v(x + rx[i] * half[1], y - bottom, z + rz[i] * half[1], 0, -1, 0, half[1], cum[i], 0, KIND.CONCRETE, 52);
    if (prevU >= 0) ck.quad(MID, prevU, prevU + 1, u + 1, u);
    prevU = u;
  }
  return half;
}

/**
 * Wall across the whole tube section at arclength s, facing dir (+1 towards B, -1 towards A): it closes the
 * always-drawn stub behind a portal towards the hidden middle of the tube (KIND.BULKHEAD, see the header).
 */
function emitBulkhead(ck, e, n, s, dir, extL, extR) {
  const p = e.pts;
  let i = 0;
  while (i < n - 2 && cum[i + 1] < s) i++;
  const l = cum[i + 1] - cum[i];
  const t = l > 1e-6 ? Math.max(0, Math.min(1, (s - cum[i]) / l)) : 0;
  // the whole section: out to the outer wall face, or to the mid line of a divider shared with the partner tube
  const ext = (lim) => lim[i] + (lim[i + 1] - lim[i]) * t;
  const wl = ext(extL), wr = ext(extR);
  const x = p[i * 3] + (p[i * 3 + 3] - p[i * 3]) * t;
  const y = p[i * 3 + 1] + (p[i * 3 + 4] - p[i * 3 + 1]) * t;
  const z = p[i * 3 + 2] + (p[i * 3 + 5] - p[i * 3 + 2]) * t;
  const qx = -fz[i], qz = fx[i];
  const nx = fx[i] * dir, nz = fz[i] * dir;
  const y0 = y - TUBE_BOTTOM, y1 = y + TUBE_TOP;
  const a = ck.v(x - qx * wl, y1, z - qz * wl, nx, 0, nz, -wl, y1 - y0, 0, KIND.BULKHEAD, 112);
  ck.v(x + qx * wr, y1, z + qz * wr, nx, 0, nz, wr, y1 - y0, 0, KIND.BULKHEAD, 112);
  ck.v(x + qx * wr, y0, z + qz * wr, nx, 0, nz, wr, 0, 0, KIND.BULKHEAD, 78);
  ck.v(x - qx * wl, y0, z - qz * wl, nx, 0, nz, -wl, 0, 0, KIND.BULKHEAD, 78);
  ck.quad(MID, a, a + 1, a + 2, a + 3);
}

/** Abutment wall across the slab at an edge end, two-sided, from just under the surface downwards. */
function emitAbutment(ck, e, n, end, wl, wr) {
  const p = e.pts;
  const i = end ? n - 1 : 0, d = end ? n - 2 : 0;
  const x = p[i * 3], y = p[i * 3 + 1] - 0.03, z = p[i * 3 + 2];
  const qx = -fz[d], qz = fx[d];
  for (let face = 0; face < 2; face++) {
    const s = face ? 1 : -1;
    const a = ck.v(x - qx * wl, y, z - qz * wl, fx[d] * s, 0, fz[d] * s, -wl, ABUT_DEPTH, 0, KIND.CONCRETE, 96);
    ck.v(x + qx * wr, y, z + qz * wr, fx[d] * s, 0, fz[d] * s, wr, ABUT_DEPTH, 0, KIND.CONCRETE, 96);
    ck.v(x + qx * wr, y - ABUT_DEPTH, z + qz * wr, fx[d] * s, 0, fz[d] * s, wr, 0, 0, KIND.CONCRETE, 60);
    ck.v(x - qx * wl, y - ABUT_DEPTH, z - qz * wl, fx[d] * s, 0, fz[d] * s, -wl, 0, 0, KIND.CONCRETE, 60);
    ck.quad(MID, a, a + 1, a + 2, a + 3);
  }
}

/** Vertical prism with a convex footprint ring [[x,z],...]; top face included when capTop. */
function emitPrism(ck, ring, y0, y1, capTop, kind, shadeTop, shadeBottom) {
  const m = ring.length;
  for (let k = 0; k < m; k++) {
    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % m];
    const dx = bx - ax, dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    let nx = dz / l, nz = -dx / l;
    // outward = away from the ring centre
    let cx = 0, cz = 0;
    for (const q of ring) { cx += q[0]; cz += q[1]; }
    cx /= m; cz /= m;
    if ((ax - cx) * nx + (az - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const a = ck.v(ax, y0, az, nx, 0, nz, 0, 0, 0, kind, shadeBottom);
    ck.v(bx, y0, bz, nx, 0, nz, l, 0, 0, kind, shadeBottom);
    ck.v(bx, y1, bz, nx, 0, nz, l, y1 - y0, 0, kind, shadeTop);
    ck.v(ax, y1, az, nx, 0, nz, 0, y1 - y0, 0, kind, shadeTop);
    ck.quad(MID, a, a + 1, a + 2, a + 3);
  }
  if (capTop) {
    const c = ck.v(ring[0][0], y1, ring[0][1], 0, 1, 0, 0, 0, 0, kind, 127);
    for (let k = 1; k < m; k++) ck.v(ring[k][0], y1, ring[k][1], 0, 1, 0, 0, 0, 0, kind, 127);
    for (let k = 1; k < m - 1; k++) ck.tri(MID, c, c + k, c + k + 1);
  }
}

function boxRing(x, z, ax, az, halfA, halfB) {
  // rectangle centred on (x, z): half extent halfA along (ax, az) and halfB across it
  const bx = -az, bz = ax;
  return [
    [x - ax * halfA - bx * halfB, z - az * halfA - bz * halfB],
    [x + ax * halfA - bx * halfB, z + az * halfA - bz * halfB],
    [x + ax * halfA + bx * halfB, z + az * halfA + bz * halfB],
    [x - ax * halfA + bx * halfB, z - az * halfA + bz * halfB],
  ];
}

/**
 * Pier kinds (as written by pipeline/road_elev.py): 0 single round column under a narrow deck
 * (width = diameter), 1 wall pier and 2 multi-column bent under wide decks (width = extent across
 * the deck). yTop is the underside of the deck, yaw the deck heading at the pier.
 */
function emitPier(ck, p) {
  const fxp = Math.sin(p.yaw), fzp = -Math.cos(p.yaw); // heading
  const qx = -fzp, qz = fxp; // across the deck
  const w = Math.max(0.6, p.width);
  if (p.yTop - p.yBottom < 0.3) return;
  const capH = Math.min(1.2, (p.yTop - p.yBottom) * 0.4);
  if (p.kind === 1) {
    emitPrism(ck, boxRing(p.x, p.z, qx, qz, w / 2, 0.6), p.yBottom, p.yTop - capH, false, KIND.CONCRETE, 84, 104);
    emitPrism(ck, boxRing(p.x, p.z, qx, qz, w / 2 + 0.7, 0.9), p.yTop - capH, p.yTop, false, KIND.CONCRETE, 70, 92);
  } else if (p.kind === 2) {
    const cols = w > 14 ? 3 : 2;
    const col = 0.75;
    for (let k = 0; k < cols; k++) {
      const off = (k / (cols - 1) - 0.5) * (w - 2.2);
      emitPrism(ck, boxRing(p.x + qx * off, p.z + qz * off, qx, qz, col, col), p.yBottom, p.yTop - capH, false, KIND.CONCRETE, 84, 104);
    }
    emitPrism(ck, boxRing(p.x, p.z, qx, qz, w / 2, 0.95), p.yTop - capH, p.yTop, false, KIND.CONCRETE, 70, 92);
  } else {
    const ring = [];
    const r = w / 2;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ring.push([p.x + Math.cos(a) * r, p.z + Math.sin(a) * r]);
    }
    emitPrism(ck, ring, p.yBottom, p.yTop - capH, false, KIND.CONCRETE, 84, 104);
    emitPrism(ck, boxRing(p.x, p.z, qx, qz, r + 1.8, r + 0.15), p.yTop - capH, p.yTop, false, KIND.CONCRETE, 70, 92);
  }
}

// ------------------------------------------------------------------------------------- main entry
/**
 * Build render chunks for one decoded road file.
 * opts.cellSize      chunk grid (default 1024 m for block files, 4096 m for bridges.bin)
 * opts.skipGlobal    skip edges flagged renderGlobal (default true for block files)
 * opts.skipPierKeys  Set of pierKey() to leave out (piers already drawn from bridges.bin)
 * opts.pierKeysOut   Set that receives the pierKey() of every pier meshed here
 * opts.hidden        result of hiddenEdges(data) when the caller already has it (default: computed here)
 */
export function buildRoadMeshes(data, opts = {}) {
  const cell = opts.cellSize ?? (data.global ? 4096 : 1024);
  const skipGlobal = opts.skipGlobal ?? !data.global;
  // dropped edges are removed before the node map is built, so their neighbours get ordinary caps
  const hidden = opts.hidden !== undefined ? opts.hidden : hiddenEdges(data);
  const edges = hidden ? data.edges.filter((e, i) => !hidden[i]) : data.edges;
  const chunks = new Map();
  // block files: keep every edge inside the block's own chunk cells (bounded draw calls per block)
  const per = data.global ? 0 : Math.max(1, Math.round(2048 / cell));
  const chunkAt = (x, z) => {
    let cx = Math.floor((x + HALF) / cell), cz = Math.floor((z + HALF) / cell);
    if (per) {
      cx = Math.max(data.bx * per, Math.min(data.bx * per + per - 1, cx));
      cz = Math.max(data.bz * per, Math.min(data.bz * per + per - 1, cz));
    }
    const key = cx + '_' + cz;
    let c = chunks.get(key);
    if (!c) {
      c = new ChunkBuilder(key, -HALF + cx * cell + cell / 2, -HALF + cz * cell + cell / 2);
      chunks.set(key, c);
    }
    return c;
  };

  // node -> edge ends present in this file
  const ends = new Map();
  const addEnd = (node, ei, end) => {
    const l = ends.get(node);
    if (l) l.push(ei, end);
    else ends.set(node, [ei, end]);
  };
  for (let i = 0; i < edges.length; i++) {
    addEnd(edges[i].a, i, 0);
    addEnd(edges[i].b, i, 1);
  }
  const join = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  /**
   * Direction of the single neighbour through the node at `end` of edge ei (pointing along the travel
   * direction A->B of edge ei), or null when the end must be cut square + capped.
   */
  const mitreDir = (ei, end, out) => {
    const e = edges[ei];
    if (e.flags & (end ? F_JB | F_DB : F_JA | F_DA)) return null;
    const l = ends.get(end ? e.b : e.a);
    if (!l || l.length !== 4) return null;
    const k = l[0] === ei && l[1] === end ? 2 : 0;
    const o = edges[l[k]], oend = l[k + 1];
    if (o === e) return null;
    if (o.flags & (oend ? F_JB | F_DB : F_JA | F_DA)) return null;
    if (Math.abs(o.width - e.width) > 0.26) return null;
    if ((o.flags & F_GLOBAL) !== (e.flags & F_GLOBAL)) return null;
    const q = o.pts, m = q.length / 3;
    // neighbour direction away from the node
    let dx, dz;
    if (oend === 0) { dx = q[3] - q[0]; dz = q[5] - q[2]; } else { dx = q[m * 3 - 6] - q[m * 3 - 3]; dz = q[m * 3 - 4] - q[m * 3 - 1]; }
    const dl = Math.hypot(dx, dz);
    if (dl < 1e-4) return null;
    dx /= dl; dz /= dl;
    // our own direction away from the node
    const p = e.pts, n = p.length / 3;
    let sx, sz;
    if (end === 0) { sx = p[3] - p[0]; sz = p[5] - p[2]; } else { sx = p[n * 3 - 6] - p[n * 3 - 3]; sz = p[n * 3 - 4] - p[n * 3 - 1]; }
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-4) return null;
    if ((-dx * sx - dz * sz) / sl < MITRE_MIN_COS) return null;
    // expressed along our A->B direction: at A the neighbour arrives (reverse of its "away"), at B it leaves
    if (end === 0) { out.x = -dx; out.z = -dz; } else { out.x = dx; out.z = dz; }
    return out;
  };
  const hasOtherBridge = (ei, end) => {
    const e = edges[ei];
    const l = ends.get(end ? e.b : e.a);
    let others = 0, bridges = 0;
    for (let k = 0; k < l.length; k += 2) {
      if (l[k] === ei && l[k + 1] === end) continue;
      others++;
      if (edges[l[k]].flags & (F_BRIDGE | F_WATER)) bridges++;
    }
    return { others, bridges };
  };
  const isTube = (e) => (e.flags & F_WATER) !== 0 && (e.flags & F_TUNNEL) !== 0;
  const tubeEdges = edges.filter(isTube);
  let tubeL = new Float64Array(64), tubeR = new Float64Array(64), tubeXL = new Float64Array(64), tubeXR = new Float64Array(64);
  let tubeShared = 0;
  /** True when no other tube edge continues through the node at `end` of edge ei: that end is a portal. */
  const isPortal = (ei, end) => {
    const e = edges[ei];
    const l = ends.get(end ? e.b : e.a);
    for (let k = 0; k < l.length; k += 2) {
      if (l[k] === ei && l[k + 1] === end) continue;
      if (isTube(edges[l[k]])) return false;
    }
    return true;
  };

  /** True when a tube edge starts at the node at `end` of the (ground) edge ei: that end is a tunnel mouth. */
  const meetsTube = (ei, end) => {
    const e = edges[ei];
    const l = ends.get(end ? e.b : e.a);
    for (let k = 0; k < l.length; k += 2) if (l[k] !== ei && isTube(edges[l[k]])) return true;
    return false;
  };

  // Open decks (bridges, causeways) with their plan boxes: the decks that can stand in each other's way
  const deckBoxes = [];
  for (const e of edges) {
    if (!(e.flags & (F_BRIDGE | F_WATER)) || isTube(e) || e.pts.length < 6) continue;
    const q = e.pts, r = e.width / 2 + SW_WIDTH + BARRIER_W;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < q.length; i += 3) {
      if (q[i] < x0) x0 = q[i];
      if (q[i] > x1) x1 = q[i];
      if (q[i + 2] < z0) z0 = q[i + 2];
      if (q[i + 2] > z1) z1 = q[i + 2];
    }
    deckBoxes.push({ e, x0: x0 - r, z0: z0 - r, x1: x1 + r, z1: z1 + r });
  }
  const deckNear = [];
  /** Other open decks whose plan box touches the box of deck edge e (shared array). */
  const decksBeside = (e) => {
    deckNear.length = 0;
    let me = null;
    for (const b of deckBoxes) if (b.e === e) { me = b; break; }
    if (!me) return deckNear;
    for (const b of deckBoxes) if (b.e !== e && b.x0 <= me.x1 && b.x1 >= me.x0 && b.z0 <= me.z1 && b.z1 >= me.z0) deckNear.push(b.e);
    return deckNear;
  };

  // Ribbons lying on one another outside the trims: who gives way and where (ribbonYields); caps go under all
  const notDrawn = (e) => skipGlobal && (e.flags & F_GLOBAL) !== 0;
  const segGrid = buildRoadGrid(edges, YIELD_GRID);
  const yields = ribbonYields(edges, segGrid, isTube, notDrawn);
  for (let ei = 0, ne = edges.length; ei < ne; ei++) {
    const yl = yields[ei];
    if (!yl) continue;
    const e = edges[ei], np = e.pts.length / 3;
    for (let end = 0; end < 2; end++) {
      const d = yl.drop[end ? np - 1 : 0];
      if (!(d > 0) || !mitreDir(ei, end, join[0])) continue;
      // mitred joint: the neighbour starts at the same height (it gets there over its first segment)
      const l = ends.get(end ? e.b : e.a);
      const k = l[0] === ei && l[1] === end ? 2 : 0;
      const g = edges[l[k]], ng = g.pts.length / 3;
      const yg = yields[l[k]] || (yields[l[k]] = { drop: new Float32Array(ng), plain: new Uint8Array(ng - 1) });
      const gi = l[k + 1] ? ng - 1 : 0;
      if (yg.drop[gi] < d) yg.drop[gi] = d;
    }
  }
  CAPQ.edges = edges; CAPQ.grid = segGrid; CAPQ.yields = yields; CAPQ.skip = isTube;
  /** True when another edge with a different surface variant ends at the node at `end` of edge ei. */
  const surfMixed = (ei, end) => {
    const e = edges[ei];
    const l = ends.get(end ? e.b : e.a);
    for (let k = 0; k < l.length; k += 2) if (((edges[l[k]].extra ^ e.extra) & 3) !== 0) return true;
    return false;
  };

  // Median candidates: one-way / divided ground carriageways, grouped by road (name, or class when unnamed)
  const medKey = (e) => {
    if (e.flags & (F_BRIDGE | F_WATER) || e.pts.length < 6) return null;
    if (!(e.style & S_DIVIDED_LEFT) && e.lanesB !== 0) return null;
    return e.name ? 'n' + e.name : 'c' + e.cls;
  };
  const medGroups = new Map();
  for (const e of edges) {
    if (skipGlobal && e.flags & F_GLOBAL) continue;
    const key = medKey(e);
    if (key === null) continue;
    const q = e.pts;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < q.length; i += 3) {
      if (q[i] < x0) x0 = q[i];
      if (q[i] > x1) x1 = q[i];
      if (q[i + 2] < z0) z0 = q[i + 2];
      if (q[i + 2] > z1) z1 = q[i + 2];
    }
    const c = { e, x0, z0, x1, z1 };
    const g = medGroups.get(key);
    if (g) g.push(c);
    else medGroups.set(key, [c]);
  }
  const medCands = [];
  const endDrop = [0, 0]; // metres the ribbon ends of the current edge are drawn lower

  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    if (skipGlobal && e.flags & F_GLOBAL) continue;
    const p = e.pts;
    const np = p.length / 3;
    if (np < 2) continue;
    const mi = np >> 1;
    const ck = np === 2 ? chunkAt((p[0] + p[3]) / 2, (p[2] + p[5]) / 2) : chunkAt(p[mi * 3], p[mi * 3 + 2]);
    ck.setEdge(e);
    const jA = mitreDir(ei, 0, join[0]);
    const jB = mitreDir(ei, 1, join[1]);
    const n = prepare(e, jA, jB);
    const hw = e.width / 2;
    const L = cum[n - 1];
    const tube = isTube(e);
    const xb = tube ? e.extra | X_TUBE : e.extra; // extra bits written into this edge's vertices
    ck.b3 = xb;
    const causeway = (e.flags & F_WATER) !== 0 && !tube;
    const deck = (e.flags & F_BRIDGE) !== 0 || tube || causeway;
    const yl = tube ? undefined : yields[ei];
    endDrop[0] = endDrop[1] = 0;
    YD = yl ? yl.drop : null;

    if (tube) {
      if (n > tubeL.length) {
        tubeL = new Float64Array(n * 2); tubeR = new Float64Array(n * 2);
        tubeXL = new Float64Array(n * 2); tubeXR = new Float64Array(n * 2);
      }
      tubeShared = tubeLimits(e, tubeEdges, tubeL, tubeR, tubeXL, tubeXR);
      emitRibbon(ck, e, n, hw, tubeL, tubeR);
    } else {
      const beside = deck && deckBoxes.length > 1 ? decksBeside(e) : null;
      const dk = beside && beside.length ? ribbonDrop(e, n, hw, beside) : null;
      let drop = yl ? yl.drop : null;
      if (dk) {
        if (!drop) drop = new Float32Array(n);
        for (let i = 0; i < n; i++) if (dk[i] && drop[i] < RIBBON_DROP) drop[i] = RIBBON_DROP;
      }
      if (drop) endDrop[0] = drop[0], endDrop[1] = drop[n - 1];
      emitRibbon(ck, e, n, hw, null, null, drop, yl ? yl.plain : null);
    }
    // caps are plain asphalt at junctions; elsewhere they continue the edge's surface variant
    // The skirt ring around a cap is only worth its triangles where the rim is exposed: dead ends
    // and roads without any sidewalk. Caps inside junctions are mostly covered, so they are coarser.
    const anySw = (e.flags & (F_SWL | F_SWR)) !== 0;
    for (let end = 0; end < 2; end++) {
      if (end ? jB : jA) continue;
      const junction = (e.flags & (end ? F_JB : F_JA)) !== 0;
      const dead = (e.flags & (end ? F_DB : F_DA)) !== 0;
      ck.b3 = junction || surfMixed(ei, end) ? xb & ~3 : xb;
      emitCap(ck, e, n, hw, end, !deck && (dead || !anySw), junction ? (hw > 5.5 ? 6 : 5) : hw > 5.5 ? 8 : 6,
        tube ? undefined : endDrop[end] + (!dead && ends.get(end ? e.b : e.a).length === 2 ? CAP_SEAM : 0));
    }
    ck.b3 = xb;

    if (deck) {
      let gaps = null, beside = null;
      if (!tube && deckBoxes.length > 1) {
        beside = decksBeside(e);
        if (beside.length) {
          const g = [null, null, null, null];
          let any = false;
          for (let side = 0; side < 2; side++) {
            const sw = (e.flags & (side ? F_SWR : F_SWL)) !== 0;
            const o = hw + (sw ? SW_WIDTH : SHELF_W);
            g[side] = deckGaps(e, n, side ? 1 : -1, [o, o + BARRIER_W / 2, o + BARRIER_W], beside, SHELF_W + BARRIER_W);
            g[2 + side] = sw ? deckGaps(e, n, side ? 1 : -1, [hw + 0.1, hw + SW_WIDTH / 2, hw + SW_WIDTH - 0.1], beside, 0) : [];
            if (g[side].length || g[2 + side].length) any = true;
          }
          if (any) gaps = g;
        }
      }
      const [wl, wr] = tube
        ? emitDeck(ck, e, n, hw, true, false, tubeL, tubeR, tubeXL, tubeXR, tubeShared, isPortal(ei, 0), isPortal(ei, 1))
        : gaps
          ? emitDeckClipped(ck, e, n, hw, causeway, gaps, beside)
          : emitDeck(ck, e, n, hw, false, causeway, null, null, null, null, 0, false, false);
      if (tube) {
        const sIn = TUBE_STUB - BULKHEAD_INSET;
        if (L > sIn && isPortal(ei, 0)) emitBulkhead(ck, e, n, sIn, 1, tubeXL, tubeXR);
        if (L > sIn && isPortal(ei, 1)) emitBulkhead(ck, e, n, L - sIn, -1, tubeXL, tubeXR);
      } else {
        for (let end = 0; end < 2; end++) {
          const { others, bridges } = hasOtherBridge(ei, end);
          const isEnd = bridges === 0 && (others > 0 || data.global || (e.flags & (end ? F_DB : F_DA)) !== 0);
          if (isEnd) emitAbutment(ck, e, n, end, wl, wr);
        }
      }
    } else {
      for (let side = 0; side < 2; side++) {
        const sgn = side ? 1 : -1;
        if (e.flags & (side ? F_SWR : F_SWL)) {
          const s0 = Math.min(side ? e.swAR : e.swAL, L);
          const s1 = Math.max(L - (side ? e.swBR : e.swBL), 0);
          // the gaps [0, s0] and [s1, L] are junction corners: the neighbouring ribbons and
          // sidewalks cover them, so no skirt is spent there
          if (s1 - s0 > 0.5) {
            const gp = sidewalkGaps(e, n, hw, sgn, s0, s1);
            let s = s0;
            for (let k = 0; k <= gp.length; k += 2) {
              const sEnd = k < gp.length ? gp[k] : s1;
              if (sEnd - s > 0.5) emitSidewalk(ck, e, n, hw, sgn, s, sEnd, true, false);
              if (k < gp.length) s = gp[k + 1];
            }
          }
        } else if (sgn < 0 && medGroups.has(medKey(e))) {
          // median side: island against the partner carriageway where there is one, the skirt elsewhere
          medCands.length = 0;
          const q = e.pts, R = MED_MAX + hw + 12;
          let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
          for (let i = 0; i < q.length; i += 3) {
            if (q[i] < x0) x0 = q[i];
            if (q[i] > x1) x1 = q[i];
            if (q[i + 2] < z0) z0 = q[i + 2];
            if (q[i + 2] > z1) z1 = q[i + 2];
          }
          for (const c of medGroups.get(medKey(e))) {
            if (c.e === e || c.x0 > x1 + R || c.x1 < x0 - R || c.z0 > z1 + R || c.z1 < z0 - R) continue;
            medCands.push(c);
          }
          const free = medCands.length
            ? emitMedian(ck, e, n, hw, medCands, (e.flags & (F_JA | F_DA)) !== 0, (e.flags & (F_JB | F_DB)) !== 0, meetsTube(ei, 0), meetsTube(ei, 1))
            : [];
          let s = 0;
          for (let k = 0; k <= free.length; k += 2) {
            const sEnd = k < free.length ? free[k] : L;
            if (sEnd - s > 0.5) emitSkirtFree(ck, e, n, hw, sgn, s, sEnd);
            if (k < free.length) s = free[k + 1];
          }
        } else emitSkirtFree(ck, e, n, hw, sgn, 0, L);
      }
    }
  }

  CAPQ.edges = CAPQ.grid = CAPQ.yields = null;
  YD = null;
  const skip = opts.skipPierKeys;
  for (const pr of data.piers) {
    const k = pierKey(pr.x, pr.z);
    if (pr.global || (skip && skip.has(k))) continue;
    if (opts.pierKeysOut) opts.pierKeysOut.add(k);
    const ck = chunkAt(pr.x, pr.z);
    ck.e0 = ck.e1 = ck.e2 = ck.b0 = ck.b1 = ck.b2 = ck.b3 = 0;
    emitPier(ck, pr);
  }

  const out = [];
  let triangles = 0, liteTriangles = 0, nearTriangles = 0, vertices = 0;
  for (const c of chunks.values()) {
    if (c.n === 0) continue;
    const f = c.finish();
    out.push(f);
    triangles += (f.nearStart - f.fullStart) / 3;
    nearTriangles += (f.indexCount - f.fullStart) / 3;
    liteTriangles += f.liteCount / 3;
    vertices += f.vertexCount;
  }
  return { chunks: out, triangles, liteTriangles, nearTriangles, vertices };
}

// ------------------------------------------------------------------------------------ physics grid
/**
 * Uniform grid (CSR) over all centreline segments of the given edges, for surfaceAt()/nearest().
 * A segment is listed in every cell it can influence (half width + sidewalk + cap reach).
 * segEdge[k] = index into `edges`, segPt[k] = index of the segment's first point.
 * skip (optional, see hiddenEdges): Uint8Array over `edges`; the segments of an edge with skip[i] = 1 are listed
 * in no cell, so surfaceAt() and nearest() never meet it (the indices of the other edges do not change).
 */
export function buildRoadGrid(edges, cell = 32, skip = null) {
  let segCount = 0;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const e of edges) {
    const p = e.pts, n = p.length / 3;
    segCount += n - 1;
    const reach = e.width / 2 + SW_WIDTH + 0.5;
    for (let i = 0; i < n; i++) {
      const x = p[i * 3], z = p[i * 3 + 2];
      if (x - reach < x0) x0 = x - reach;
      if (x + reach > x1) x1 = x + reach;
      if (z - reach < z0) z0 = z - reach;
      if (z + reach > z1) z1 = z + reach;
    }
  }
  if (segCount === 0) {
    return { x0: 0, z0: 0, nx: 0, nz: 0, cell, cellStart: new Uint32Array(1), items: new Uint32Array(0),
      segEdge: new Uint32Array(0), segPt: new Uint16Array(0), segCount: 0 };
  }
  x0 = Math.floor(x0 / cell) * cell;
  z0 = Math.floor(z0 / cell) * cell;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell));
  const nz = Math.max(1, Math.ceil((z1 - z0) / cell));
  const segEdge = new Uint32Array(segCount);
  const segPt = new Uint16Array(segCount);
  const counts = new Uint32Array(nx * nz + 1);
  const slack = cell * 0.7072;
  let items = null;
  // two passes: count, then fill
  for (let pass = 0; pass < 2; pass++) {
    let k = 0;
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      const p = e.pts, n = p.length / 3;
      const reach = e.width / 2 + SW_WIDTH + 0.5;
      const out = skip !== null && skip[ei] === 1;
      for (let i = 0; i < n - 1; i++, k++) {
        const ax = p[i * 3], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
        if (pass === 0) {
          segEdge[k] = ei;
          segPt[k] = i;
        }
        if (out) continue;
        const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / cell));
        const c1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + reach - x0) / cell));
        const r0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / cell));
        const r1 = Math.min(nz - 1, Math.floor((Math.max(az, bz) + reach - z0) / cell));
        const dx = bx - ax, dz = bz - az;
        const l2 = dx * dx + dz * dz;
        const lim = (reach + slack) * (reach + slack);
        for (let r = r0; r <= r1; r++) {
          const pz = z0 + (r + 0.5) * cell;
          for (let c = c0; c <= c1; c++) {
            const px = x0 + (c + 0.5) * cell;
            let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = ax + dx * t - px, ez = az + dz * t - pz;
            if (ex * ex + ez * ez > lim) continue;
            if (pass === 0) counts[r * nx + c + 1]++;
            else items[counts[r * nx + c]++] = k;
          }
        }
      }
    }
    if (pass === 0) {
      for (let i = 0; i < nx * nz; i++) counts[i + 1] += counts[i];
      items = new Uint32Array(counts[nx * nz]); // counts[i] is now the write cursor of cell i
    }
  }
  // after the fill pass counts[i] = end of cell i = start of cell i+1; rebuild starts
  const cellStart = new Uint32Array(nx * nz + 1);
  for (let i = 0; i < nx * nz; i++) cellStart[i + 1] = counts[i];
  return { x0, z0, nx, nz, cell, cellStart, items, segEdge, segPt, segCount };
}
