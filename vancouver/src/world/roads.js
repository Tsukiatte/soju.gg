// Road system ('roads', game.world.roads): streams road blocks, draws them, and answers the
// physics / traffic queries of docs/ARCHITECTURE.md 3.3.  Details in docs/contracts/roads.md.
//
// Public surface (all queries are allocation free unless noted):
//   roads.edges : Map<id, Edge>              currently loaded edges
//   roads.edgesAt(nodeId) -> Edge[]          incident loaded edges (shared array, do not mutate)
//   roads.sample(edge, s, out?) -> out       {x, y, z, yaw} at arclength s from A
//   roads.laneOffset(edge, dirSign, lane)    metres right of the centreline in the travel direction
//   roads.surfaceAt(x, z, yRef, out) -> bool out = {y, nx, ny, nz, surface, edge, t, lateral, sidewalk}
//   roads.nearest(x, z, maxDist, filter?, out?) -> {edge, t, x, y, z, yaw, dist} | null
//   roads.readyAround(x, z, r) -> bool       physics data of every road block touching the box is in
//   roads.stats() -> {blocks, ready, edges, chunks, full, triangles (in range), pending, bridges,
//                    drawCalls, drawnTriangles (submitted by the renderer last frame)}
//   roads.available / roads.material
// Events: blockLoaded / blockUnloaded {layer: 'roads', key}.
// URL: ?roadsData=<folder under data/> (default "roads"; "roads_test" = synthetic fixture).
//
// Streaming: block files (2048 m) within ~2.5 km x drawDistance of game.focus are fetched through
// loader.netQueue, decoded + meshed in a worker into 1024 m chunks, uploaded under a per-frame byte
// budget and unloaded with hysteresis. Three levels of detail share one index buffer per chunk and
// are switched with setDrawRange by the distance from game.focus to the chunk box (x drawDistance):
// < 220 m everything, < 800 m everything but skirts and sidewalk back faces, < 2500 m simplified
// asphalt ribbons and bridge structure only. bridges.bin is always loaded; its chunks are drawn
// within 8 km x drawDistance.
import * as THREE from 'three';
import { BLOCK, HALF, SURFACE } from '../core/config.js';
import { dataUrl, fetchBin, fetchJSONOptional, netQueue } from '../core/loader.js';
import { distToBoxXZ } from '../core/geo.js';
import { createRoadDecoder, FLAG } from './formats/roads.js';
import { createRoadMaterial } from './roadMaterial.js';

const CHUNK = 1024; // render chunk size inside a block (m)
const GLOBAL_CHUNK = 4096; // chunk size of bridges.bin meshes
const R_FULL = 800; // chunks closer than this (to their box) get full detail (x drawDistance); see contract
const R_LITE = 2500; // asphalt-only radius (x drawDistance); also the block load radius
const R_NEAR = 220; // chunks this close also draw skirts and sidewalk back faces (x drawDistance)
const HYST_FULL = 120;
const HYST_NEAR = 60;
// bridges.bin stays loaded for the whole region, but its chunks (4096 m cells, 51 of them in the
// full region) are only drawn within this distance (x drawDistance): enough for every bridge that can
// be made out from the ground, and it keeps the draw calls bounded.
const R_GLOBAL = 8000;
const HYST_GLOBAL = 500;
const HYST_LOAD = 400;
const PAINT_FAR = 650; // paint is fully faded at this distance (x drawDistance)
const UPLOAD_BYTES_PER_FRAME = 1.2e6;
const DECODE_EDGES_PER_FRAME = 500;
const STREAM_INTERVAL = 0.2; // s between streaming decisions
const INIT_WAIT_MS = 8000; // max time init() waits for the spawn area
const SW_WIDTH = 2.0;
const SW_HEIGHT = 0.15;
const SURFACE_OF = [SURFACE.ASPHALT, SURFACE.CONCRETE, SURFACE.DIRT, SURFACE.CONCRETE];
const EMPTY = Object.freeze([]);

export function create(game) {
  const sys = new RoadSystem(game);
  game.world.roads = sys;
  return sys;
}

class RoadSystem {
  constructor(game) {
    this.game = game;
    this.name = 'roads';
    this.edges = new Map();
    this.available = false; // true once an index with blocks was found
    this.material = null;
    this._nodes = new Map(); // nodeId -> Edge[]
    this._blocks = new Map(); // key -> block record
    this._active = []; // blocks whose physics data is ready
    this._index = null; // Set of block keys, null until loaded
    this._folder = game.params.get('roadsData') || 'roads';
    this._decodeQ = [];
    this._uploadQ = [];
    this._globalMeshes = [];
    this._jobs = new Map();
    this._jobId = 0;
    this._worker = null;
    this._timer = 0;
    this._tmp = [];
    this._stats = {
      blocks: 0, ready: 0, edges: 0, chunks: 0, full: 0, triangles: 0, pending: 0, bridges: 0,
      drawCalls: 0, drawnTriangles: 0,
    };
    // what the renderer really submitted in the last frame (after frustum culling, all passes)
    this._dc = 0;
    this._dt = 0;
    this._count = (renderer, scene, camera, geometry) => {
      this._dc++;
      this._dt += geometry.drawRange.count / 3;
    };
    this.group = new THREE.Group();
    this.group.name = 'roads';
    this.group.matrixAutoUpdate = false;
  }

  // ------------------------------------------------------------------------------------ lifecycle
  async init() {
    const game = this.game;
    const index = await fetchJSONOptional(dataUrl(this._folder + '/index.json'));
    if (!index || !Array.isArray(index.blocks)) {
      console.warn(`[roads] no data/${this._folder}/index.json - running without roads`);
      this._index = new Set();
      return;
    }
    if (index.version !== 2) console.warn('[roads] index version ' + index.version + ', expected 2');
    this._index = new Set(index.blocks);
    this.available = this._index.size > 0;
    this.material = createRoadMaterial();
    game.scene.add(this.group);
    this._worker = new Worker(new URL('./workers/roadWorker.js', import.meta.url), { type: 'module' });
    this._worker.onmessage = (ev) => {
      const job = this._jobs.get(ev.data.id);
      if (!job) return;
      this._jobs.delete(ev.data.id);
      if (ev.data.ok) job.resolve(ev.data);
      else job.reject(new Error(ev.data.error));
    };
    this._worker.onerror = (ev) => console.error('[roads] worker error', ev.message || ev);
    this._onTeleport = () => (this._timer = 0);
    game.events.on('teleport', this._onTeleport);

    // far-visible bridges first (the worker remembers their piers so blocks do not repeat them)
    try {
      const buf = await fetchBin(dataUrl(this._folder + '/bridges.bin'));
      const res = await this._job(buf);
      for (const c of res.chunks) this._globalMeshes.push(this._makeMesh(c, GLOBAL_CHUNK));
      this._stats.bridges = res.edgeCount;
    } catch (err) {
      console.warn('[roads] bridges.bin not loaded: ' + (err && err.message));
    }

    // bring in the spawn area before the game starts (bounded wait, generous budgets)
    const sx = game.spawn ? game.spawn.x : game.focus.x;
    const sz = game.spawn ? game.spawn.z : game.focus.z;
    const t0 = performance.now();
    game.events.emit('loadProgress', { label: 'Paving roads…', frac: 0.3 });
    while (performance.now() - t0 < INIT_WAIT_MS) {
      this._stream();
      this._pump(1e9, 1e9);
      if (this.readyAround(sx, sz, 300) && this._uploadQ.length === 0) break;
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  update(dt) {
    if (!this.available) return;
    this._stats.drawCalls = this._dc;
    this._stats.drawnTriangles = this._dt;
    this._dc = 0;
    this._dt = 0;
    this._timer -= dt;
    if (this._timer <= 0) {
      this._timer = STREAM_INTERVAL;
      this._stream();
    }
    if (this._decodeQ.length || this._uploadQ.length) this._pump(DECODE_EDGES_PER_FRAME, UPLOAD_BYTES_PER_FRAME);
  }

  dispose() {
    if (this._worker) this._worker.terminate();
    this._worker = null;
    if (this._onTeleport) this.game.events.off('teleport', this._onTeleport);
    for (const blk of [...this._blocks.values()]) this._unload(blk, false);
    for (const m of this._globalMeshes) m.mesh.geometry.dispose();
    this._globalMeshes.length = 0;
    this.game.scene.remove(this.group);
    if (this.material) {
      this.material.uniforms.uRoadTex.value.dispose();
      this.material.dispose();
    }
    if (this.game.world.roads === this) this.game.world.roads = null;
  }

  stats() {
    const s = this._stats;
    s.blocks = this._blocks.size;
    s.ready = this._active.length;
    s.edges = this.edges.size;
    s.pending = this._decodeQ.length + this._uploadQ.length + this._jobs.size;
    return s;
  }

  // ------------------------------------------------------------------------------------ streaming
  _job(buf) {
    return new Promise((resolve, reject) => {
      const id = ++this._jobId;
      this._jobs.set(id, { resolve, reject });
      this._worker.postMessage({ id, buf }, [buf]);
    });
  }

  _stream() {
    const game = this.game;
    const dd = game.settings.get('drawDistance') || 1;
    const fx = game.focus.x, fz = game.focus.z;
    const rLoad = R_LITE * dd + 100;
    this.material.uniforms.uPaintFar.value = PAINT_FAR * dd;

    const bx0 = Math.floor((fx - rLoad + HALF) / BLOCK), bx1 = Math.floor((fx + rLoad + HALF) / BLOCK);
    const bz0 = Math.floor((fz - rLoad + HALF) / BLOCK), bz1 = Math.floor((fz + rLoad + HALF) / BLOCK);
    for (let bz = bz0; bz <= bz1; bz++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = bx + '_' + bz;
        if (this._blocks.has(key) || !this._index.has(key)) continue;
        const minX = -HALF + bx * BLOCK, minZ = -HALF + bz * BLOCK;
        if (distToBoxXZ(fx, fz, minX, minZ, minX + BLOCK, minZ + BLOCK) <= rLoad) this._load(key, bx, bz);
      }
    }
    let chunks = 0, full = 0, tris = 0;
    for (const blk of this._blocks.values()) {
      const d = distToBoxXZ(fx, fz, blk.minX, blk.minZ, blk.minX + BLOCK, blk.minZ + BLOCK);
      if (d > rLoad + HYST_LOAD) {
        this._unload(blk, true);
        continue;
      }
      const ms = blk.meshes;
      for (let i = 0; i < ms.length; i++) {
        const m = ms[i];
        const dc = distToBoxXZ(fx, fz, m.minX, m.minZ, m.minX + CHUNK, m.minZ + CHUNK);
        const wantFull = dc < R_FULL * dd + (m.full ? HYST_FULL : 0);
        const wantNear = wantFull && dc < R_NEAR * dd + (m.near ? HYST_NEAR : 0);
        if (wantFull !== m.full || wantNear !== m.near) {
          m.full = wantFull;
          m.near = wantNear;
          if (wantFull) m.mesh.geometry.setDrawRange(m.fullStart, (wantNear ? m.indexCount : m.nearStart) - m.fullStart);
          else m.mesh.geometry.setDrawRange(0, m.liteCount);
        }
        const vis = dc < R_LITE * dd + (m.mesh.visible ? HYST_FULL : 0) && (wantFull || m.liteCount > 0);
        if (vis !== m.mesh.visible) m.mesh.visible = vis;
        if (vis) {
          chunks++;
          if (wantFull) full++;
          tris += (wantFull ? (wantNear ? m.indexCount : m.nearStart) - m.fullStart : m.liteCount) / 3;
        }
      }
    }
    for (const m of this._globalMeshes) {
      const dg = distToBoxXZ(fx, fz, m.minX, m.minZ, m.minX + GLOBAL_CHUNK, m.minZ + GLOBAL_CHUNK);
      const vis = dg < R_GLOBAL * dd + (m.mesh.visible ? HYST_GLOBAL : 0);
      if (vis !== m.mesh.visible) m.mesh.visible = vis;
      if (vis) {
        chunks++;
        tris += (m.indexCount - m.fullStart) / 3;
      }
    }
    this._stats.chunks = chunks;
    this._stats.full = full;
    this._stats.triangles = tris;
  }

  _load(key, bx, bz) {
    const blk = {
      key, bx, bz, minX: -HALF + bx * BLOCK, minZ: -HALF + bz * BLOCK,
      state: 'fetch', grid: null, edgeList: [], decoder: null, pending: [], meshes: [],
      physicsReady: false, announced: false,
    };
    this._blocks.set(key, blk);
    const focus = this.game.focus;
    const prio = () => distToBoxXZ(focus.x, focus.z, blk.minX, blk.minZ, blk.minX + BLOCK, blk.minZ + BLOCK);
    netQueue
      .add(() => fetchBin(dataUrl(`${this._folder}/${key}.bin`)), prio, () => blk.state !== 'dead')
      .then((buf) => {
        if (blk.state === 'dead') return null;
        blk.state = 'mesh';
        return this._job(buf);
      })
      .then((res) => {
        if (!res || blk.state === 'dead') return;
        blk.grid = res.grid;
        blk.decoder = createRoadDecoder(res.buf);
        blk.pending = res.chunks;
        blk.state = 'decode';
        this._decodeQ.push(blk);
        if (blk.pending.length) this._uploadQ.push(blk);
      })
      .catch((err) => {
        if (err && err.cancelled) return;
        console.error(`[roads] block ${key} failed:`, err);
        if (blk.state === 'dead') return;
        blk.state = 'failed'; // counts as loaded-but-empty so readyAround() cannot hang
        blk.physicsReady = true;
      });
  }

  _unload(blk, announce) {
    const wasReady = blk.physicsReady && blk.state === 'ready';
    blk.state = 'dead';
    this._blocks.delete(blk.key);
    let i = this._active.indexOf(blk);
    if (i >= 0) this._active.splice(i, 1);
    i = this._decodeQ.indexOf(blk);
    if (i >= 0) this._decodeQ.splice(i, 1);
    i = this._uploadQ.indexOf(blk);
    if (i >= 0) this._uploadQ.splice(i, 1);
    for (const e of blk.edgeList) {
      if (this.edges.get(e.id) === e) this.edges.delete(e.id);
      this._dropNode(e.a, e);
      this._dropNode(e.b, e);
    }
    blk.edgeList.length = 0;
    for (const m of blk.meshes) {
      this.group.remove(m.mesh);
      m.mesh.geometry.dispose();
    }
    blk.meshes.length = 0;
    blk.pending.length = 0;
    blk.grid = null;
    blk.decoder = null;
    if (announce && wasReady) this.game.events.emit('blockUnloaded', { layer: 'roads', key: blk.key });
  }

  /** Spread main-thread work over frames: edge objects (decode) and GPU uploads (meshes). */
  _pump(edgeBudget, byteBudget) {
    while (this._decodeQ.length && edgeBudget > 0) {
      const blk = this._decodeQ[0];
      const tmp = this._tmp;
      tmp.length = 0;
      edgeBudget -= blk.decoder.next(edgeBudget, tmp);
      for (let i = 0; i < tmp.length; i++) this._addEdge(blk, tmp[i]);
      if (blk.decoder.done) {
        this._decodeQ.shift();
        blk.decoder = null;
        blk.physicsReady = true;
        blk.state = 'ready';
        this._active.push(blk);
        this._announce(blk);
      } else break;
    }
    while (this._uploadQ.length && byteBudget > 0) {
      const blk = this._uploadQ[0];
      const c = blk.pending.shift();
      if (c) {
        byteBudget -= c.vertexCount * 36 + c.index.byteLength;
        blk.meshes.push(this._makeMesh(c, CHUNK));
        this._timer = 0; // pick the right LOD for the new chunk on the next update
      }
      if (!blk.pending.length) {
        this._uploadQ.shift();
        this._announce(blk);
      }
    }
  }

  _announce(blk) {
    if (blk.announced || !blk.physicsReady || blk.pending.length) return;
    blk.announced = true;
    this.game.events.emit('blockLoaded', { layer: 'roads', key: blk.key });
  }

  _makeMesh(c, cell) {
    const g = new THREE.BufferGeometry();
    const attr = (name, array, size, norm) => {
      const a = new THREE.BufferAttribute(array, size, norm);
      a.onUpload(releaseArray);
      g.setAttribute(name, a);
    };
    attr('position', c.position, 3, false);
    attr('aUS', c.us, 3, false);
    attr('aEdgeA', c.edgeA, 4, false);
    attr('aEdgeB', c.edgeB, 4, false);
    attr('aNormal', c.normal, 4, true);
    const idx = new THREE.BufferAttribute(c.index, 1);
    idx.onUpload(releaseArray);
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(c.center[0], c.center[1], c.center[2]), c.radius);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(c.min[0], c.min[1], c.min[2]), new THREE.Vector3(c.max[0], c.max[1], c.max[2]));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = 'roads:' + c.key;
    mesh.position.set(c.ox, 0, c.oz);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.matrixWorldNeedsUpdate = true;
    mesh.onBeforeRender = this._count;
    g.setDrawRange(c.fullStart, c.indexCount - c.fullStart);
    this.group.add(mesh);
    return {
      mesh, key: c.key, minX: c.ox - cell / 2, minZ: c.oz - cell / 2,
      liteCount: c.liteCount, fullStart: c.fullStart, nearStart: c.nearStart, indexCount: c.indexCount,
      full: true, near: true,
    };
  }

  _addEdge(blk, r) {
    const pts = r.pts;
    const n = pts.length / 3;
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      cum[i] = cum[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 2] - pts[i * 3 - 1]);
    }
    const e = {
      id: r.id, a: r.a, b: r.b, pts, cum, len: cum[n - 1], n,
      cls: r.cls, flags: r.flags, lanesF: r.lanesF, lanesB: r.lanesB,
      speed: r.speedKmh / 3.6, speedKmh: r.speedKmh, width: r.width, layer: r.layer,
      trimA: r.trimA, trimB: r.trimB, swAL: r.swAL, swAR: r.swAR, swBL: r.swBL, swBR: r.swBR,
      style: r.style, extra: r.extra, surface: r.extra & 3, oneway: (r.flags & FLAG.ONEWAY) !== 0,
      name: r.name, block: blk.key,
    };
    blk.edgeList.push(e);
    this.edges.set(e.id, e);
    this._addNode(e.a, e);
    this._addNode(e.b, e);
  }
  _addNode(id, e) {
    const l = this._nodes.get(id);
    if (l) l.push(e);
    else this._nodes.set(id, [e]);
  }
  _dropNode(id, e) {
    const l = this._nodes.get(id);
    if (!l) return;
    const i = l.indexOf(e);
    if (i >= 0) l.splice(i, 1);
    if (!l.length) this._nodes.delete(id);
  }

  // -------------------------------------------------------------------------------------- queries
  edgesAt(nodeId) {
    return this._nodes.get(nodeId) || EMPTY;
  }

  /** Point at arclength s from A (clamped) and the yaw of the A->B direction there. */
  sample(edge, s, out = { x: 0, y: 0, z: 0, yaw: 0 }) {
    const cum = edge.cum, p = edge.pts;
    let i = 0;
    if (s >= edge.len) {
      i = edge.n - 2;
      s = edge.len;
    } else if (s > 0) {
      let lo = 0, hi = edge.n - 2;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid - 1;
      }
      i = lo;
    } else s = 0;
    const l = cum[i + 1] - cum[i];
    const t = l > 1e-6 ? (s - cum[i]) / l : 0;
    const i3 = i * 3;
    const dx = p[i3 + 3] - p[i3], dz = p[i3 + 5] - p[i3 + 2];
    out.x = p[i3] + dx * t;
    out.y = p[i3 + 1] + (p[i3 + 4] - p[i3 + 1]) * t;
    out.z = p[i3 + 2] + dz * t;
    out.yaw = Math.atan2(dx, -dz);
    return out;
  }

  /**
   * Lateral offset (metres to the right of the centreline, seen in the travel direction) of the
   * centre of lane `laneIndex` (0 = next to the centre line / median). dirSign +1 = A->B, -1 = B->A.
   */
  laneOffset(edge, dirSign, laneIndex) {
    const lanes = Math.max(1, edge.lanesF + edge.lanesB);
    const lw = edge.width / lanes;
    const c = (lw * (edge.lanesB - edge.lanesF)) / 2; // centre line, metres right of the ribbon centre (A->B)
    return dirSign >= 0 ? c + (laneIndex + 0.5) * lw : (laneIndex + 0.5) * lw - c;
  }

  readyAround(x, z, r = 200) {
    if (!this._index) return false;
    if (!this._index.size) return true;
    const bx0 = Math.floor((x - r + HALF) / BLOCK), bx1 = Math.floor((x + r + HALF) / BLOCK);
    const bz0 = Math.floor((z - r + HALF) / BLOCK), bz1 = Math.floor((z + r + HALF) / BLOCK);
    for (let bz = bz0; bz <= bz1; bz++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = bx + '_' + bz;
        if (!this._index.has(key)) continue;
        const blk = this._blocks.get(key);
        if (!blk || !blk.physicsReady) return false;
      }
    }
    return true;
  }

  /**
   * Road surface under (x, z): the highest drawn surface (ribbon, cap, sidewalk, bridge deck) with
   * y <= yRef + 1.2. Fills out and returns true, or returns false when no road is there.
   */
  surfaceAt(x, z, yRef, out) {
    const act = this._active;
    const yMax = yRef + 1.2;
    let bestY = -Infinity, bestRatio = Infinity, bE = null, bT = 0, bLat = 0, bSide = false, bG = 0, bFx = 0, bFz = 1;
    for (let bi = 0; bi < act.length; bi++) {
      const g = act[bi].grid;
      if (!g) continue;
      const cx = Math.floor((x - g.x0) / g.cell), cz = Math.floor((z - g.z0) / g.cell);
      if (cx < 0 || cz < 0 || cx >= g.nx || cz >= g.nz) continue;
      const list = act[bi].edgeList, items = g.items, segEdge = g.segEdge, segPt = g.segPt;
      const ci = cz * g.nx + cx;
      for (let k = g.cellStart[ci], ke = g.cellStart[ci + 1]; k < ke; k++) {
        const sg = items[k];
        const e = list[segEdge[sg]];
        const i = segPt[sg];
        const p = e.pts, i3 = i * 3;
        const l = e.cum[i + 1] - e.cum[i];
        if (l < 1e-4) continue;
        const ax = p[i3], az = p[i3 + 2];
        const fx = (p[i3 + 3] - ax) / l, fz = (p[i3 + 5] - az) / l;
        const px = x - ax, pz = z - az;
        const along = px * fx + pz * fz;
        const lat = pz * fx - px * fz; // metres right of the centreline (right = (-fz, fx))
        const hw = e.width * 0.5;
        const g1 = (p[i3 + 4] - p[i3 + 1]) / l;
        let y, side = false, ratio;
        if (along >= 0 && along <= l) {
          const al = lat < 0 ? -lat : lat;
          if (al <= hw) {
            y = p[i3 + 1] + g1 * along;
            ratio = al / hw;
          } else if (al <= hw + SW_WIDTH && sidewalkAt(e, lat, e.cum[i] + along)) {
            y = p[i3 + 1] + g1 * along + SW_HEIGHT;
            side = true;
            ratio = 2;
          } else continue;
        } else {
          // beyond a segment end: round cap (edge ends continue the slope) or the outside of a bend
          const before = along < 0;
          const qx = before ? px : px - fx * l, qz = before ? pz : pz - fz * l;
          const d2 = qx * qx + qz * qz;
          const isEnd = before ? i === 0 : i === e.n - 2;
          if (d2 > (hw + SW_WIDTH) * (hw + SW_WIDTH)) continue;
          if (!isEnd) {
            // interior vertex: only the wedge on the outside of the bend counts here; everywhere
            // else the neighbouring segment of this edge owns the point (and knows its real height)
            const j3 = before ? i3 - 3 : i3 + 3;
            const dot = qx * (p[j3 + 3] - p[j3]) + qz * (p[j3 + 5] - p[j3 + 2]);
            if (before ? dot <= 0 : dot >= 0) continue;
          }
          if (d2 <= hw * hw) {
            y = isEnd ? p[i3 + 1] + g1 * along : before ? p[i3 + 1] : p[i3 + 4];
            ratio = 1 + (before ? -along : along - l) / hw;
          } else if (!isEnd && sidewalkAt(e, lat, before ? e.cum[i] : e.cum[i + 1])) {
            y = (before ? p[i3 + 1] : p[i3 + 4]) + SW_HEIGHT;
            side = true;
            ratio = 3;
          } else continue;
        }
        if (y > yMax) continue;
        if (y > bestY + 0.01 || (y > bestY - 0.01 && ratio < bestRatio)) {
          bestY = y;
          bestRatio = ratio;
          bE = e;
          bT = e.cum[i] + (along < 0 ? 0 : along > l ? l : along);
          bLat = lat;
          bSide = side;
          bG = g1;
          bFx = fx;
          bFz = fz;
        }
      }
    }
    if (!bE) return false;
    const il = 1 / Math.sqrt(1 + bG * bG);
    out.y = bestY;
    out.nx = -bG * bFx * il;
    out.ny = il;
    out.nz = -bG * bFz * il;
    out.surface = bSide ? SURFACE.CONCRETE : SURFACE_OF[bE.surface];
    out.edge = bE;
    out.t = bT;
    out.lateral = bLat;
    out.sidewalk = bSide;
    return true;
  }

  /**
   * Closest point on a loaded centreline within maxDist (2D distance). filter(edge) -> boolean.
   * Pass `out` to avoid the allocation of the result object.
   */
  nearest(x, z, maxDist = 300, filter = null, out = null) {
    const act = this._active;
    let best = maxDist * maxDist, bE = null, bS = 0, bX = 0, bY = 0, bZ = 0, bDx = 0, bDz = -1;
    for (let bi = 0; bi < act.length; bi++) {
      const g = act[bi].grid;
      if (!g || !g.nx) continue;
      const r = Math.sqrt(best);
      const c0 = Math.max(0, Math.floor((x - r - g.x0) / g.cell)), c1 = Math.min(g.nx - 1, Math.floor((x + r - g.x0) / g.cell));
      const r0 = Math.max(0, Math.floor((z - r - g.z0) / g.cell)), r1 = Math.min(g.nz - 1, Math.floor((z + r - g.z0) / g.cell));
      if (c0 > c1 || r0 > r1) continue;
      const list = act[bi].edgeList, items = g.items, segEdge = g.segEdge, segPt = g.segPt;
      for (let cz = r0; cz <= r1; cz++) {
        for (let cx = c0; cx <= c1; cx++) {
          const ci = cz * g.nx + cx;
          for (let k = g.cellStart[ci], ke = g.cellStart[ci + 1]; k < ke; k++) {
            const sg = items[k];
            const e = list[segEdge[sg]];
            const i = segPt[sg];
            const p = e.pts, i3 = i * 3;
            const ax = p[i3], az = p[i3 + 2];
            const dx = p[i3 + 3] - ax, dz = p[i3 + 5] - az;
            const l2 = dx * dx + dz * dz;
            let t = l2 > 1e-8 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = ax + dx * t - x, ez = az + dz * t - z;
            const d2 = ex * ex + ez * ez;
            if (d2 >= best) continue;
            if (filter && !filter(e)) continue;
            best = d2;
            bE = e;
            bS = e.cum[i] + (e.cum[i + 1] - e.cum[i]) * t;
            bX = ax + dx * t;
            bY = p[i3 + 1] + (p[i3 + 4] - p[i3 + 1]) * t;
            bZ = az + dz * t;
            bDx = dx;
            bDz = dz;
          }
        }
      }
    }
    if (!bE) return null;
    const o = out || {};
    o.edge = bE;
    o.t = bS;
    o.x = bX;
    o.y = bY;
    o.z = bZ;
    o.yaw = Math.atan2(bDx, -bDz);
    o.dist = Math.sqrt(best);
    return o;
  }
}

/** Is there a sidewalk strip on the side of `lat` (>0 right) at arclength s of edge e? */
function sidewalkAt(e, lat, s) {
  if (lat > 0) return (e.flags & FLAG.SIDEWALK_R) !== 0 && (isDeck(e) || (s >= e.swAR && s <= e.len - e.swBR));
  return (e.flags & FLAG.SIDEWALK_L) !== 0 && (isDeck(e) || (s >= e.swAL && s <= e.len - e.swBL));
}
const isDeck = (e) => (e.flags & (FLAG.BRIDGE | FLAG.OVER_WATER)) !== 0;

function releaseArray() {
  this.array = null; // the GPU copy is all we need for static chunks
}
