// System 'props': street lights, traffic signals, signs, street furniture and parked cars along the
// loaded road network. Contract: docs/contracts/props.md.
//
//   create(game) -> { init, update, dispose, stats, queryObstacles, propsNear }
//
// How it works
// * Placement (src/world/props/placement.js, pure) runs per 2048 m road block when the roads system
//   announces it (events blockLoaded / blockUnloaded {layer: 'roads'}), time-sliced over frames. The
//   resulting props are bucketed into 128 m cells.
// * Geometry is built lazily per cell and level of detail around game.focus and lives in fixed-size slots
//   of two THREE.BatchedMesh pools (2 draw calls for every static prop):
//     near  (< 350 m)  poles, signals, signs, shelters, wires, fences ...   | exclusive with `far`
//     close (< 180 m)  parked cars + small furniture                         | exclusive with `mid`
//     mid   (180-350)  parked cars as 20-triangle boxes
//     far   (350-900)  street lights and signal masts as camera-facing lines + live lamp dots
//     sky   (always)   tower cranes
//   (distances x drawDistance setting, with hysteresis).
// * One decal mesh (1 draw call): blob shadows under parked cars, and at night light pools on the road
//   and lamp glow sprites.
// * Signal lamps are animated in the vertex shader from the shared signal clock (contract A): no rebuilds.
// * Colliders: world.colliderProviders entry. Small props are knocked over by the player's car at speed.
import * as THREE from 'three';
import { sharedUniforms } from '../render/shaderlib.js';
import { MODELS, PropWriter, CAR_STYLES } from './mesh/propMesh.js';
import { placeProps, carriagewayTester, SignalRegistry, T, BAND, MODEL_OF, FAR_MODEL_OF } from './props/placement.js';
import { SignIndex, roadProbe } from './props/signPlacement.js';
import { SIGN_MODELS } from './props/signModels.js';
import { createPropMaterial, createDecalMaterial } from './props/material.js';
import { drawPropAtlas, TextAtlas, SignAtlas } from './textures/props.js';
import { FallingProps } from './props/knock.js';
import { CYCLE, signalOffset, approachGroup, signalClock } from './signals.js';

const CELL = 128;
const R_NEAR = 350, R_CLOSE = 180, R_FAR = 900;
const NEAR_V = 1024, NEAR_I = 2048, FAR_V = 256, FAR_I = 512;
const MAX_NEAR_SLOTS = 448, MAX_FAR_SLOTS = 448;
const K_NEAR = 0, K_CLOSE = 1, K_MID = 2, K_FAR = 3, K_SKY = 4;
const MAX_QUADS = 6000;
const POOL_LIFT = 0.06; // m: lamp light pools above the carriageway (the depth bias is in the decal shader)
const BUILD_BUDGET_MS = 2.5;
const SCAN_INTERVAL = 0.2;
const KNOCK_SPEED = 5; // m/s: above this small props are knocked over instead of acting as walls
const REANCHOR = 4096;
const RACE_MARGIN = 0.4; // m beyond the kerb line of the active race route that is cleared of props (race contract)
const ALL_MODELS = { ...MODELS, ...SIGN_MODELS };
const SIGNS_URL = 'data/signs.json';
const SIGN_UPLOAD_INTERVAL = 0.4; // s between uploads of the sign atlas (a 2048 x 1024 canvas)
const MASS = { [T.HWSIGN]: 40, [T.LIGHT]: 170, [T.STOP]: 22, [T.BLADE]: 20, [T.SPEED]: 20, [T.ONEWAY]: 20, [T.CURVE]: 20, [T.BUS]: 25, [T.HYDRANT]: 70, [T.MAILBOX]: 45, [T.NEWS]: 30, [T.BIN]: 25, [T.CONE]: 3 };

/** Fixed-slot pool on top of THREE.BatchedMesh: every slot is one reserved geometry range + one instance. */
class SlotBatch {
  constructor(material, vCap, iCap, maxSlots, origin) {
    this.origin = origin;
    this.vCap = vCap;
    this.iCap = iCap;
    this.max = maxSlots;
    this.material = material;
    this.mesh = null;
    this.free = [];
    this.gid = [];
    this.iid = [];
    this.tris = [];
    this.vis = [];
    this.count = 0;
    this.inUse = 0;
    this.visTris = 0;
    this._m = new THREE.Matrix4();
  }
  _geometry(c) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3));
    g.setAttribute('aNrm', new THREE.BufferAttribute(c.nrm, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(c.col, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2));
    g.setAttribute('aFx', new THREE.BufferAttribute(c.fx, 4, true));
    g.setIndex(new THREE.BufferAttribute(c.idx, 1));
    const pad = 0.6; // camera-facing lines are widened in the shader
    g.boundingBox = new THREE.Box3(new THREE.Vector3(c.min[0] - pad, c.min[1] - pad, c.min[2] - pad), new THREE.Vector3(c.max[0] + pad, c.max[1] + pad, c.max[2] + pad));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }
  _ensure(scene) {
    if (this.mesh) return;
    const m = new THREE.BatchedMesh(this.max, this.max * this.vCap, this.max * this.iCap, this.material);
    m.sortObjects = false;
    m.frustumCulled = false; // culling is per slot
    m.perObjectFrustumCulled = true;
    m.matrixAutoUpdate = false;
    m.position.copy(this.origin);
    m.updateMatrix();
    this.mesh = m;
    scene.add(m);
  }
  /** Returns a slot id or -1 when the pool is full. */
  alloc(scene, chunk, tx, ty, tz) {
    this._ensure(scene);
    const g = this._geometry(chunk);
    let s = this.free.pop();
    if (s === undefined) {
      if (this.count >= this.max) return -1;
      s = this.count++;
      this.gid[s] = this.mesh.addGeometry(g, this.vCap, this.iCap);
      this.iid[s] = this.mesh.addInstance(this.gid[s]);
    } else {
      this.mesh.setGeometryAt(this.gid[s], g);
    }
    this.mesh.setMatrixAt(this.iid[s], this._m.makeTranslation(tx, ty, tz));
    this.mesh.setVisibleAt(this.iid[s], false);
    this.vis[s] = false;
    this.tris[s] = chunk.ni / 3;
    this.inUse++;
    return s;
  }
  update(s, chunk) {
    this.mesh.setGeometryAt(this.gid[s], this._geometry(chunk));
  }
  move(s, tx, ty, tz) {
    this.mesh.setMatrixAt(this.iid[s], this._m.makeTranslation(tx, ty, tz));
  }
  setVisible(s, v) {
    if (this.vis[s] === v) return;
    this.vis[s] = v;
    this.visTris += v ? this.tris[s] : -this.tris[s];
    this.mesh.setVisibleAt(this.iid[s], v);
  }
  release(s) {
    this.setVisible(s, false);
    this.free.push(s);
    this.inUse--;
  }
  dispose(scene) {
    if (!this.mesh) return;
    scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }
}

class PropSystem {
  constructor(game) {
    this.game = game;
    this.blocks = new Map(); // key -> { key, cells: Map, pending, props }
    this.signals = new SignalRegistry(); // one mast per approach across slices and blocks
    this.signIndex = null; // SignIndex of data/signs.json (null: not loaded / switched off with ?hwsigns=0)
    this.signOwner = new Map(); // sign record id -> block key that placed it (one prop per record)
    this._signT = 0;
    this.cellIndex = new Map(); // cell key -> cell[] (cells of different blocks can share a key)
    this._pendingBlocks = [];
    this._jobs = [];
    this._scanT = 0;
    this._scanX = 1e9;
    this._scanZ = 1e9;
    this._decalsDirty = false;
    this._raceEpoch = 0; // 0 = no race; otherwise the id of the race whose corridor is being kept clear
    this._raceSeq = 0;
    this._segs = [];
    this._fast = false;
    this._v3a = new THREE.Vector3();
    this._v3b = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this._hasOrigin = false;
    this.counts = { props: 0, cells: 0, knocked: 0, slotFail: 0, decalQuads: 0, placeMs: 0, dropped: 0 };
    this.wNear = new PropWriter(NEAR_V, NEAR_I);
    this.wFar = new PropWriter(FAR_V, FAR_I);
    this.provider = { queryObstacles: (a, b, c, d, out, n) => this.queryObstacles(a, b, c, d, out, n) };
  }

  async init() {
    const game = this.game;
    const atlas = new THREE.CanvasTexture(drawPropAtlas());
    atlas.flipY = false;
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.generateMipmaps = true;
    atlas.minFilter = THREE.LinearMipmapLinearFilter;
    atlas.magFilter = THREE.LinearFilter;
    atlas.anisotropy = 4;
    this.atlasTex = atlas;
    this.text = new TextAtlas(256, 512);
    const tt = new THREE.CanvasTexture(this.text.canvas);
    tt.flipY = false;
    tt.generateMipmaps = true;
    tt.minFilter = THREE.LinearMipmapLinearFilter;
    tt.magFilter = THREE.LinearFilter;
    tt.anisotropy = 4;
    this.textTex = tt;
    this.signs = new SignAtlas();
    const st = new THREE.CanvasTexture(this.signs.canvas);
    st.flipY = false;
    st.colorSpace = THREE.SRGBColorSpace;
    st.generateMipmaps = true;
    st.minFilter = THREE.LinearMipmapLinearFilter;
    st.magFilter = THREE.LinearFilter;
    st.anisotropy = 8;
    this.signTex = st;
    this.material = createPropMaterial(atlas, tt, st);
    this.decalMaterial = createDecalMaterial();
    this.near = new SlotBatch(this.material, NEAR_V, NEAR_I, MAX_NEAR_SLOTS, this.origin);
    this.far = new SlotBatch(this.material, FAR_V, FAR_I, MAX_FAR_SLOTS, this.origin);
    this.falling = new FallingProps(game.scene, this.material, game);

    // decal mesh (dynamic quads)
    const g = new THREE.BufferGeometry();
    this._dPos = new Float32Array(MAX_QUADS * 12);
    this._dExt = new Float32Array(MAX_QUADS * 16);
    this._dCol = new Uint8Array(MAX_QUADS * 16);
    const idx = new Uint16Array(MAX_QUADS * 6);
    for (let q = 0; q < MAX_QUADS; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    const dyn = (a) => {
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    g.setAttribute('position', dyn(new THREE.BufferAttribute(this._dPos, 3)));
    g.setAttribute('aExt', dyn(new THREE.BufferAttribute(this._dExt, 4)));
    g.setAttribute('aCol', dyn(new THREE.BufferAttribute(this._dCol, 4, true)));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.decals = new THREE.Mesh(g, this.decalMaterial);
    this.decals.name = 'propDecals';
    this.decals.frustumCulled = false;
    this.decals.matrixAutoUpdate = false;
    this.decals.renderOrder = 3;
    this.decals.visible = false;
    game.scene.add(this.decals);

    game.world.colliderProviders.push(this.provider);
    this._offs = [
      game.events.on('blockLoaded', (e) => e && e.layer === 'roads' && this._queueBlock(e.key)),
      game.events.on('blockUnloaded', (e) => e && e.layer === 'roads' && this._unloadBlock(e.key)),
      game.events.on('teleport', () => {
        this._scanT = 0;
        this._scanX = 1e9;
      }),
      // parked cars and loose props leave the corridor of the active race and come back afterwards (see _applyRace)
      game.events.on('raceState', (e) => {
        if (!e) return;
        if (e.state === 'idle') this._raceEpoch = 0;
        else if (e.state === 'intro' || !this._raceEpoch) this._raceEpoch = ++this._raceSeq;
        this._scanT = 0;
      }),
    ];
    // highway sign records (exit numbers, destinations, route markers ...). Blocks placed before the file is in
    // are placed again; a missing file leaves the generic guide signs of placement.js.
    let wanted = true;
    try {
      wanted = new URLSearchParams(globalThis.location ? globalThis.location.search : '').get('hwsigns') !== '0';
    } catch { /* no location: Node */ }
    if (wanted && typeof fetch === 'function') {
      try {
        const res = await fetch(SIGNS_URL);
        if (res.ok) {
          const doc = await res.json();
          if (doc && Array.isArray(doc.signs)) this.signIndex = new SignIndex(doc.signs);
          for (const k of [...this.blocks.keys()]) this._queueBlock(k); // blocks announced while the file loaded
        }
      } catch (err) {
        console.warn('props: no highway sign data', err && err.message);
      }
    }
    // blocks that were announced before this system existed
    const roads = game.world.roads;
    if (roads && roads.edges) {
      const keys = new Set();
      for (const e of roads.edges.values()) if (e.block !== undefined) keys.add(e.block);
      for (const k of keys) this._queueBlock(k);
    }
  }

  // ------------------------------------------------------------------------------------ block loading
  _queueBlock(key) {
    if (this.blocks.has(key)) this._unloadBlock(key);
    const blk = { key, cells: new Map(), pending: null, props: 0 };
    this.blocks.set(key, blk);
    this._pendingBlocks.push(blk);
  }

  _startBlock(blk) {
    const game = this.game, world = game.world, roads = world.roads;
    const edges = [];
    if (roads && roads.edges) for (const e of roads.edges.values()) if (e.block === blk.key) edges.push(e);
    edges.sort((a, b) => a.id - b.id);
    const terrain = world.terrain;
    blk.pending = {
      edges, i: 0,
      night: sharedUniforms.uNight.value > 0.5,
      env: {
        heightAt: terrain ? (x, z) => world.heightAt(x, z) : null,
        landclassAt: (x, z) => world.landclassAt(x, z),
        edgesAt: (id) => (roads.edgesAt ? roads.edgesAt(id) : null),
        carriageway: carriagewayTester(edges),
        signs: this.signIndex,
        probe: this.signIndex ? roadProbe(edges) : null,
        signTaken: (id, testOnly) => {
          if (this.signOwner.has(id)) return true;
          if (!testOnly) this.signOwner.set(id, blk.key);
          return false;
        },
        signalOffset,
        approachGroup: (node, edge) => approachGroup(roads, node, edge),
      },
    };
  }

  /** Place a slice of the block's edges. Returns true when the block is finished. */
  _stepBlock(blk, deadline) {
    const p = blk.pending;
    const n = p.edges.length;
    while (p.i < n) {
      const slice = p.edges.slice(p.i, Math.min(n, p.i + 24));
      p.i += slice.length;
      const props = placeProps(slice, p.env);
      for (let k = 0; k < props.length; k++) this._addProp(blk, props[k], p.night);
      if (performance.now() > deadline) break;
    }
    if (p.i < n) return false;
    blk.pending = null;
    this._scanT = 0;
    this._scanX = 1e9;
    return true;
  }

  _addProp(blk, pr, night) {
    if (pr.nightOut && night) return;
    if (pr.t === T.SIGNAL && !this.signals.accept(pr, blk.key)) return;
    const cx = Math.floor(pr.x / CELL), cz = Math.floor(pr.z / CELL);
    const key = cx * 65536 + cz;
    let cell = blk.cells.get(key);
    if (!cell) {
      cell = {
        key, block: blk, ox: cx * CELL, oz: cz * CELL, props: [], lights: [], cars: [], solid: [],
        kinds: [null, null, null, null, null], want: [false, false, false, false, false],
        nearOn: false, closeOn: false, farIn: false, hasSky: false, checked: false, d: 1e9,
      };
      blk.cells.set(key, cell);
      let l = this.cellIndex.get(key);
      if (!l) this.cellIndex.set(key, (l = []));
      l.push(cell);
      this.counts.cells++;
    }
    cell.props.push(pr);
    cell.raceEpoch = -1; // a block is placed over several frames: props that arrive after the cell was tested need the corridor test too
    if (pr.light) cell.lights.push(pr);
    if (pr.t === T.CAR) cell.cars.push(pr);
    if (pr.c) cell.solid.push(pr);
    if (pr.band === BAND.SKY) cell.hasSky = true;
    blk.props++;
    this.counts.props++;
  }

  _unloadBlock(key) {
    const blk = this.blocks.get(key);
    if (!blk) return;
    this.blocks.delete(key);
    this.signals.remove(key);
    for (const [id, owner] of this.signOwner) if (owner === key) this.signOwner.delete(id);
    const i = this._pendingBlocks.indexOf(blk);
    if (i >= 0) this._pendingBlocks.splice(i, 1);
    for (const cell of blk.cells.values()) {
      for (let k = 0; k < 5; k++) if (cell.kinds[k]) this._freeKind(cell, k);
      const l = this.cellIndex.get(cell.key);
      if (l) {
        const j = l.indexOf(cell);
        if (j >= 0) l.splice(j, 1);
        if (!l.length) this.cellIndex.delete(cell.key);
      }
      cell.dead = true;
      this.counts.cells--;
    }
    this.counts.props -= blk.props;
    this._decalsDirty = true;
  }

  /**
   * Data-driven signs are placed with the edges of their own block only; a post that turns out to stand on a
   * carriageway or sidewalk of a neighbouring block is dropped here, once per cell, when its meshes are first
   * built (every road block around is loaded by then).
   */
  _checkRoads(cell) {
    cell.roadChecked = true;
    const roads = this.game.world.roads;
    if (!roads || typeof roads.surfaceAt !== 'function') return;
    const out = this._surf || (this._surf = {});
    for (const pr of cell.props) {
      if (pr.sid === undefined || pr.skip) continue;
      const cs = Math.cos(pr.yaw), sn = Math.sin(pr.yaw);
      for (const c of [pr.c, pr.c2]) {
        if (!c) continue;
        const x = pr.x + c[3] * cs - c[4] * sn, z = pr.z + c[3] * sn + c[4] * cs;
        if (roads.surfaceAt(x, z, pr.ry + 1, out) && out.y > pr.ry - 2.5) {
          pr.skip = true;
          this.counts.dropped++;
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------------------------------- cell geometry
  _buildKind(cell, k) {
    if (k === K_NEAR && !cell.roadChecked) this._checkRoads(cell);
    const far = k === K_FAR;
    const batch = far ? this.far : this.near;
    const w = far ? this.wFar : this.wNear;
    w.reset();
    w.origin(cell.ox, 0, cell.oz);
    const st = { chunks: [], ranges: [], slots: [], texts: [], faces: [], visible: false, tris: 0 };
    const props = cell.props;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (pr.dead || pr.skip) continue;
      let model;
      if (k === K_NEAR) {
        if (pr.band !== BAND.NEAR) continue;
        model = MODEL_OF[pr.t];
      } else if (k === K_CLOSE) {
        if (pr.band !== BAND.CLOSE) continue;
        model = MODEL_OF[pr.t];
      } else if (k === K_MID) {
        if (pr.t !== T.CAR) continue;
        model = FAR_MODEL_OF[T.CAR];
      } else if (k === K_FAR) {
        if (pr.t !== T.LIGHT && pr.t !== T.SIGNAL) continue;
        model = FAR_MODEL_OF[pr.t];
      } else {
        if (pr.band !== BAND.SKY) continue;
        model = MODEL_OF[pr.t];
      }
      let o = pr.o;
      if (k === K_NEAR && (pr.text || pr.text2)) {
        o = { ...o, text: null, text2: null };
        if (pr.text) {
          o.text = this.text.acquire(pr.text);
          if (o.text) st.texts.push(pr.text);
        }
        if (pr.text2) {
          o.text2 = this.text.acquire(pr.text2);
          if (o.text2) st.texts.push(pr.text2);
        }
      }
      if (k === K_NEAR && pr.face) {
        // data-driven sign: its whole face comes from the sign atlas (blank panel when the atlas is full)
        const uv = this.signs.acquire(pr.face);
        if (uv) st.faces.push(pr.face);
        if (pr.t === T.HWGUIDE) {
          o = { ...o, p: { ...o.p, face: uv } };
          if (pr.face2) {
            const uv2 = this.signs.acquire(pr.face2);
            if (uv2) st.faces.push(pr.face2);
            o.p2 = { ...o.p2, face: uv2 };
          }
        } else o = { ...o, face: uv };
        pr.oBuilt = o;
      }
      const fn = ALL_MODELS[model];
      let m = w.mark();
      w.place(pr.x, pr.y, pr.z, pr.yaw);
      if (pr.tilt) w.tilt(pr.tilt);
      fn(w, o);
      if (w.overflow) {
        w.rollback(m);
        if (w.nv > 0) st.chunks.push(w.flush());
        m = w.mark();
        w.place(pr.x, pr.y, pr.z, pr.yaw);
        if (pr.tilt) w.tilt(pr.tilt);
        fn(w, o);
        if (w.overflow) {
          w.rollback(m); // larger than a whole slot: cannot be drawn
          continue;
        }
      }
      st.ranges.push(pr, st.chunks.length, m.nv, w.nv);
    }
    if (w.nv > 0) st.chunks.push(w.flush());
    else w.reset();
    const o = this.origin;
    for (let c = 0; c < st.chunks.length; c++) {
      const slot = batch.alloc(this.game.scene, st.chunks[c], cell.ox - o.x, 0, cell.oz - o.z);
      if (slot < 0) this.counts.slotFail++;
      st.slots.push(slot);
      st.tris += st.chunks[c].ni / 3;
    }
    if (this.text.dirty) {
      this.text.dirty = false;
      this.textTex.needsUpdate = true;
    }
    if (this.signs.dirty && this._signT <= 0) this._uploadSigns();
    cell.kinds[k] = st;
  }

  _uploadSigns() {
    this.signs.dirty = false;
    this.signTex.needsUpdate = true;
    this._signT = SIGN_UPLOAD_INTERVAL;
  }

  _freeKind(cell, k) {
    const st = cell.kinds[k];
    if (!st) return;
    const batch = k === K_FAR ? this.far : this.near;
    for (const s of st.slots) if (s >= 0) batch.release(s);
    for (const name of st.texts) this.text.release(name);
    for (const spec of st.faces) this.signs.release(spec);
    if (st.visible) this._decalsDirty = true;
    cell.kinds[k] = null;
  }

  _setKindVisible(cell, k, v) {
    const st = cell.kinds[k];
    if (!st || st.visible === v) return;
    st.visible = v;
    const batch = k === K_FAR ? this.far : this.near;
    for (const s of st.slots) if (s >= 0) batch.setVisible(s, v);
    this._decalsDirty = true;
  }

  _applyVisibility(cell) {
    const kd = cell.kinds, w = cell.want;
    this._setKindVisible(cell, K_NEAR, w[K_NEAR]);
    this._setKindVisible(cell, K_FAR, w[K_FAR] || (w[K_NEAR] && !kd[K_NEAR]));
    this._setKindVisible(cell, K_CLOSE, w[K_CLOSE]);
    this._setKindVisible(cell, K_MID, w[K_MID] || (w[K_CLOSE] && !kd[K_CLOSE]));
    this._setKindVisible(cell, K_SKY, true);
  }

  /** Drop props that stand in or against a building (once per cell, when the buildings around it are in). */
  _checkBuildings(cell) {
    const bld = this.game.world.buildings;
    const segs = this._segs;
    const n = bld.queryObstacles(cell.ox - 14, cell.oz - 14, cell.ox + CELL + 14, cell.oz + CELL + 14, segs, 0);
    if (!n) return false;
    let changed = false;
    const props = cell.props;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if ((pr.skip && !pr.raceSkip) || pr.t === T.CAR || pr.t === T.WIRE || pr.t === T.UPOLE) continue;
      const r = pr.needsFree ?? 0.3;
      const r2 = r * r;
      const hasK = pr.kx !== undefined;
      for (let j = 0; j < n; j++) {
        const s = segs[j];
        const dx = s.x2 - s.x1, dz = s.z2 - s.z1;
        const l2 = dx * dx + dz * dz;
        let t = l2 > 0 ? ((pr.x - s.x1) * dx + (pr.z - s.z1) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = s.x1 + dx * t - pr.x, ez = s.z1 + dz * t - pr.z;
        let hit = ex * ex + ez * ez < r2;
        if (!hit && hasK) {
          // wall between the kerb and the prop => the prop is inside / behind a building
          const ax = pr.kx, az = pr.kz, bx = pr.x - ax, bz = pr.z - az;
          const den = bx * dz - bz * dx;
          if (Math.abs(den) > 1e-9) {
            const u = ((s.x1 - ax) * dz - (s.z1 - az) * dx) / den;
            const v = ((s.x1 - ax) * bz - (s.z1 - az) * bx) / den;
            hit = u > 0 && u < 1 && v > 0 && v < 1;
          }
        }
        if (hit) {
          pr.skip = true;
          pr.raceSkip = false; // gone for good, not only for the race
          changed = true;
          this.counts.dropped++;
          break;
        }
      }
    }
    return changed;
  }

  /**
   * Race corridor: while a race is loading or running, every prop standing on its track (parked cars above all)
   * is taken out of the meshes, colliders, propsNear and the knock test through the `skip` flag; `raceSkip`
   * remembers which ones to bring back. Runs from the scan whenever the cell's `raceEpoch` differs from the
   * system's: once per race, and again after props were added to the cell (_addProp resets the mark, because a
   * block is placed over several frames). Returns true when a prop changed state.
   */
  _applyRace(cell) {
    const race = this.game.systems.race;
    const on = this._raceEpoch !== 0 && !!race && typeof race.inCorridor === 'function';
    const props = cell.props;
    let changed = false;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (pr.dead || (pr.skip && !pr.raceSkip)) continue; // gone for good (building check): not the race's business
      const out = on && pr.t !== T.WIRE && pr.band !== BAND.SKY && race.inCorridor(pr.x, pr.z, RACE_MARGIN);
      if (out === !!pr.raceSkip) continue;
      pr.raceSkip = out;
      pr.skip = out;
      changed = true;
    }
    return changed;
  }

  /** Bring a cell's props in line with the current race corridor (scan, and lazily from the collider / propsNear queries). */
  _syncRace(cell) {
    cell.raceEpoch = this._raceEpoch;
    if (!this._applyRace(cell)) return;
    for (let k = 0; k < 5; k++) this._freeKind(cell, k);
    this._decalsDirty = true;
    this._scanT = 0; // rebuild the cell's meshes on the next frame
  }

  // -------------------------------------------------------------------------------------------- scan
  _scan() {
    const game = this.game;
    const f = game.focus;
    let dd = game.settings?.get?.('drawDistance');
    if (!(dd > 0)) dd = 1;
    dd = Math.min(2, Math.max(0.4, dd));
    const jobs = this._jobs;
    jobs.length = 0;
    const bld = game.world.buildings;
    const canCheck = !!(bld && bld.queryObstacles);
    for (const blk of this.blocks.values()) {
      for (const cell of blk.cells.values()) {
        const dx = Math.max(cell.ox - f.x, 0, f.x - cell.ox - CELL);
        const dz = Math.max(cell.oz - f.z, 0, f.z - cell.oz - CELL);
        const d = Math.hypot(dx, dz) / dd;
        cell.d = d;
        if (d > R_FAR + 200 && !cell.hasSky && !cell.farIn) continue;
        if (canCheck && !cell.checked && d < R_NEAR + 80 && (!bld.readyAround || bld.readyAround(cell.ox + CELL / 2, cell.oz + CELL / 2, CELL))) {
          cell.checked = true;
          if (this._checkBuildings(cell)) for (let k = 0; k < 5; k++) this._freeKind(cell, k);
        }
        if ((cell.raceEpoch | 0) !== this._raceEpoch) this._syncRace(cell);
        const nearOn = d < (cell.nearOn ? R_NEAR + 12 : R_NEAR - 8);
        const closeOn = d < (cell.closeOn ? R_CLOSE + 10 : R_CLOSE - 6);
        const farIn = d < (cell.farIn ? R_FAR + 25 : R_FAR);
        cell.nearOn = nearOn;
        cell.closeOn = closeOn;
        cell.farIn = farIn;
        const w = cell.want, kd = cell.kinds;
        w[K_NEAR] = nearOn;
        w[K_CLOSE] = closeOn;
        w[K_MID] = nearOn && !closeOn;
        w[K_FAR] = farIn && !nearOn;
        w[K_SKY] = cell.hasSky;
        // build what is (about to be) needed, free what is far out of range
        const needNear = d < R_NEAR + 50, needClose = d < R_CLOSE + 40, needFar = d < R_FAR + 60;
        if (needNear && !kd[K_NEAR]) jobs.push(cell, K_NEAR);
        if (needClose && !kd[K_CLOSE] && cell.props.length) jobs.push(cell, K_CLOSE);
        if (needNear && !kd[K_MID] && cell.cars.length) jobs.push(cell, K_MID);
        if (needFar && !kd[K_FAR] && (d > R_NEAR - 120 || !kd[K_NEAR])) jobs.push(cell, K_FAR);
        if (cell.hasSky && !kd[K_SKY]) jobs.push(cell, K_SKY);
        if (kd[K_NEAR] && d > R_NEAR + 140) this._freeKind(cell, K_NEAR);
        if (kd[K_CLOSE] && d > R_CLOSE + 130) this._freeKind(cell, K_CLOSE);
        if (kd[K_MID] && d > R_NEAR + 140) this._freeKind(cell, K_MID);
        if (kd[K_FAR] && d > R_FAR + 180) this._freeKind(cell, K_FAR);
        this._applyVisibility(cell);
      }
    }
    // nearest first
    if (jobs.length > 2) {
      const order = [];
      for (let i = 0; i < jobs.length; i += 2) order.push(i);
      order.sort((a, b) => jobs[a].d - jobs[b].d || jobs[a + 1] - jobs[b + 1]);
      const sorted = [];
      for (const i of order) sorted.push(jobs[i], jobs[i + 1]);
      this._jobs = sorted;
    }
    this._jobI = 0;
  }

  _reanchor(f) {
    this.origin.set(Math.round(f.x / 1024) * 1024, 0, Math.round(f.z / 1024) * 1024);
    this._hasOrigin = true;
    const o = this.origin;
    for (const b of [this.near, this.far]) {
      if (!b.mesh) continue;
      b.mesh.position.copy(o);
      b.mesh.updateMatrix();
      b.mesh.matrixWorldNeedsUpdate = true;
    }
    for (const blk of this.blocks.values()) {
      for (const cell of blk.cells.values()) {
        for (let k = 0; k < 5; k++) {
          const st = cell.kinds[k];
          if (!st) continue;
          const batch = k === K_FAR ? this.far : this.near;
          for (const s of st.slots) if (s >= 0) batch.move(s, cell.ox - o.x, 0, cell.oz - o.z);
        }
      }
    }
    this.decals.position.copy(o);
    this.decals.updateMatrix();
    this.decals.matrixWorldNeedsUpdate = true;
    this._decalsDirty = true;
  }

  // ------------------------------------------------------------------------------------------ decals
  _rebuildDecals() {
    const P = this._dPos, E = this._dExt, C = this._dCol;
    const ox = this.origin.x, oz = this.origin.z;
    let q = 0;
    // flat quad on the ground: u0..u1 along (ax, az) with heights y0..y1, v0..v1 across (units of hl / hw)
    const ground = (kind, cx, cz, ax, az, hl, hw, u0, u1, y0, y1, v0, v1, r, g, b, a) => {
      if (q >= MAX_QUADS) return;
      const px = -az, pz = ax;
      let i = q * 12, j = q * 16;
      for (let c = 0; c < 4; c++) {
        const far = !(c === 0 || c === 3);
        const u = far ? u1 : u0, v = c < 2 ? v0 : v1;
        P[i++] = cx + ax * hl * u + px * hw * v - ox;
        P[i++] = far ? y1 : y0;
        P[i++] = cz + az * hl * u + pz * hw * v - oz;
        E[j] = u; E[j + 1] = v; E[j + 2] = 0; E[j + 3] = kind;
        C[j] = r; C[j + 1] = g; C[j + 2] = b; C[j + 3] = a;
        j += 4;
      }
      q++;
    };
    const sprite = (cx, cy, cz, size, r, g, b) => {
      if (q >= MAX_QUADS) return;
      let i = q * 12, j = q * 16;
      for (let c = 0; c < 4; c++) {
        P[i++] = cx - ox; P[i++] = cy; P[i++] = cz - oz;
        E[j] = c === 0 || c === 3 ? -1 : 1; E[j + 1] = c < 2 ? -1 : 1; E[j + 2] = size; E[j + 3] = 2;
        C[j] = r; C[j + 1] = g; C[j + 2] = b; C[j + 3] = 255;
        j += 4;
      }
      q++;
    };
    for (const blk of this.blocks.values()) {
      for (const cell of blk.cells.values()) {
        const kd = cell.kinds;
        const nearVis = !!(kd[K_NEAR] && kd[K_NEAR].visible);
        if (nearVis || (kd[K_FAR] && kd[K_FAR].visible)) {
          const ls = cell.lights;
          for (let i = 0; i < ls.length; i++) {
            const pr = ls[i];
            if (pr.dead || pr.skip) continue;
            const l = pr.light, hex = l.hex;
            const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
            sprite(l.x, l.y - 0.06, l.z, 0.62, r, g, b);
            if (nearVis && l.v1 > l.v0) {
              // two halves that follow the road profile, cut at the kerb lines (placement.js fitPool)
              const ym = l.py + POOL_LIFT;
              ground(1, l.px, l.pz, l.ax, l.az, l.hl, l.hw, -1, 0, l.ya + POOL_LIFT, ym, l.v0, l.v1, r, g, b, 0);
              ground(1, l.px, l.pz, l.ax, l.az, l.hl, l.hw, 0, 1, ym, l.yb + POOL_LIFT, l.v0, l.v1, r, g, b, 0);
            }
          }
        }
        if ((kd[K_CLOSE] && kd[K_CLOSE].visible) || (kd[K_MID] && kd[K_MID].visible)) {
          const cs = cell.cars;
          for (let i = 0; i < cs.length; i++) {
            const pr = cs[i];
            if (pr.dead || pr.skip) continue;
            const s = CAR_STYLES[pr.o.style] || CAR_STYLES[0];
            const shl = s.len / 2 + 0.28, sy = pr.y + 0.035, sdy = (pr.tilt || 0) * shl;
            ground(0, pr.x, pr.z, Math.sin(pr.yaw), -Math.cos(pr.yaw), shl, s.w / 2 + 0.22, -1, 1, sy - sdy, sy + sdy, -1, 1, 0, 0, 0, 150);
          }
        }
      }
    }
    const g = this.decals.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aExt.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
    for (const n of ['position', 'aExt', 'aCol']) {
      const a = g.attributes[n];
      a.clearUpdateRanges();
      a.addUpdateRange(0, q * 4 * a.itemSize);
    }
    g.setDrawRange(0, q * 6);
    this.decals.visible = q > 0;
    this.counts.decalQuads = q;
  }

  // ---------------------------------------------------------------------------------------- colliders
  /** world.colliderProviders contract: append wall segments {x1,z1,x2,z2,y0,y1}, reuse out[] objects. */
  queryObstacles(minX, minZ, maxX, maxZ, out, count) {
    const pad = 6;
    const cx0 = Math.floor((minX - pad) / CELL), cx1 = Math.floor((maxX + pad) / CELL);
    const cz0 = Math.floor((minZ - pad) / CELL), cz1 = Math.floor((maxZ + pad) / CELL);
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > 64) return count; // absurd query: not ours to answer
    const fast = this._fast;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cellIndex.get(cx * 65536 + cz);
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          if ((list[li].raceEpoch | 0) !== this._raceEpoch) this._syncRace(list[li]); // cells beyond the scan range
          const solid = list[li].solid;
          for (let i = 0; i < solid.length; i++) {
            const pr = solid[i];
            if (pr.dead || pr.skip || (pr.knock && fast)) continue;
            count = this._emitBox(pr, pr.c, minX, minZ, maxX, maxZ, out, count);
            if (pr.c2) count = this._emitBox(pr, pr.c2, minX, minZ, maxX, maxZ, out, count);
          }
        }
      }
    }
    return count;
  }

  _emitBox(pr, c, minX, minZ, maxX, maxZ, out, count) {
    const cs = Math.cos(pr.yaw), sn = Math.sin(pr.yaw);
    const cx = pr.x + c[3] * cs - c[4] * sn, cz = pr.z + c[3] * sn + c[4] * cs;
    const r = Math.abs(c[0]) + Math.abs(c[1]);
    if (cx + r < minX || cx - r > maxX || cz + r < minZ || cz - r > maxZ) return count;
    const ux = cs * c[0], uz = sn * c[0]; // half extent along model X
    const vx = -sn * c[1], vz = cs * c[1]; // half extent along model Z
    const y0 = pr.y, y1 = pr.y + c[2];
    const xs = [cx - ux - vx, cx + ux - vx, cx + ux + vx, cx - ux + vx];
    const zs = [cz - uz - vz, cz + uz - vz, cz + uz + vz, cz - uz + vz];
    for (let k = 0; k < 4; k++) {
      let s = out[count];
      if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
      const k2 = (k + 1) & 3;
      s.x1 = xs[k]; s.z1 = zs[k]; s.x2 = xs[k2]; s.z2 = zs[k2]; s.y0 = y0; s.y1 = y1;
      count++;
    }
    return count;
  }

  /** Props within `r` metres of (x, z): for other systems (pedestrians at bus stops, AI avoiding parked cars). */
  propsNear(x, z, r, out = []) {
    out.length = 0;
    const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL);
    const cz0 = Math.floor((z - r) / CELL), cz1 = Math.floor((z + r) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cellIndex.get(cx * 65536 + cz);
        if (!list) continue;
        for (const cell of list) {
          if ((cell.raceEpoch | 0) !== this._raceEpoch) this._syncRace(cell);
          for (const pr of cell.props) {
            if (pr.dead || pr.skip) continue;
            const dx = pr.x - x, dz = pr.z - z;
            if (dx * dx + dz * dz <= r * r) out.push(pr);
          }
        }
      }
    }
    return out;
  }

  // --------------------------------------------------------------------------------------- knock-down
  _knockTest() {
    const v = this.game.player && this.game.player.vehicle;
    if (!v || !v.pos || !v.vel || !v.half) {
      this._fast = false;
      return;
    }
    const sp = Math.hypot(v.vel.x, v.vel.z);
    this._fast = sp > KNOCK_SPEED;
    if (!this._fast) return;
    const yaw = v.yaw || 0;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
    const hx = v.half.x + 0.05, hz = v.half.z + 0.05;
    const R = hz + 1.5;
    const px = v.pos.x, pz = v.pos.z, py = v.pos.y;
    const cx0 = Math.floor((px - R) / CELL), cx1 = Math.floor((px + R) / CELL);
    const cz0 = Math.floor((pz - R) / CELL), cz1 = Math.floor((pz + R) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cellIndex.get(cx * 65536 + cz);
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const cell = list[li], solid = cell.solid;
          for (let i = 0; i < solid.length; i++) {
            const pr = solid[i];
            if (!pr.knock || pr.dead || pr.skip) continue;
            const dx = pr.x - px, dz = pr.z - pz;
            if (dx > R || dx < -R || dz > R || dz < -R) continue;
            const r = Math.max(pr.c[0], pr.c[1]);
            if (Math.abs(dx * rx + dz * rz) > hx + r || Math.abs(dx * fx + dz * fz) > hz + r) continue;
            if (py + 2.2 < pr.y || py - 1.5 > pr.y + pr.c[2]) continue;
            this._knock(pr, cell, v, sp);
          }
        }
      }
    }
  }

  _knock(pr, cell, v, sp) {
    pr.dead = true;
    this.counts.knocked++;
    // take it out of its batches: collapse its vertices so its triangles vanish
    for (let k = 0; k < 5; k++) {
      const st = cell.kinds[k];
      if (!st) continue;
      const rg = st.ranges;
      for (let i = 0; i < rg.length; i += 4) {
        if (rg[i] !== pr) continue;
        const ci = rg[i + 1], ch = st.chunks[ci], p = ch.pos;
        const v0 = rg[i + 2], v1 = rg[i + 3];
        for (let j = v0 + 1; j < v1; j++) {
          p[j * 3] = p[v0 * 3];
          p[j * 3 + 1] = p[v0 * 3 + 1];
          p[j * 3 + 2] = p[v0 * 3 + 2];
        }
        if (st.slots[ci] >= 0) (k === K_FAR ? this.far : this.near).update(st.slots[ci], ch);
        break;
      }
    }
    this._decalsDirty = true;
    const dx = v.vel.x / sp, dz = v.vel.z / sp;
    const tall = pr.c[2] > 1.6;
    this.falling.spawn(pr, MODEL_OF[pr.t], pr.oBuilt || pr.o, dx, dz, sp, tall, pr.t === T.HYDRANT);
    const game = this.game;
    const fxs = game.systems.fx;
    if (fxs && fxs.emit) {
      fxs.emit('spark', pr.x, pr.y + 0.5, pr.z, { count: tall ? 14 : 6, vx: dx * sp * 0.35, vy: 2.5, vz: dz * sp * 0.35, spread: 3 });
      fxs.emit('dust', pr.x, pr.y + 0.2, pr.z, { count: 5, vx: dx * 2, vy: 1, vz: dz * 2, spread: 1.5, size: 0.8 });
      if (pr.t === T.BIN || pr.t === T.NEWS) fxs.emit('debris', pr.x, pr.y + 0.6, pr.z, { count: 8, vx: dx * sp * 0.4, vy: 3, vz: dz * sp * 0.4, spread: 3 });
    }
    const mass = MASS[pr.t] || 25;
    const impulse = Math.min(mass * sp * 0.9, (v.mass || 1400) * 3);
    if (v.applyImpulse) v.applyImpulse(this._v3a.set(-dx * impulse, 0, -dz * impulse), this._v3b.set(pr.x, v.pos.y, pr.z));
    game.events.emit('collision', { impulse, speed: sp, other: 'prop', x: pr.x, y: pr.y + 0.5, z: pr.z });
  }

  // ------------------------------------------------------------------------------------------- frame
  update(dt) {
    const game = this.game;
    const f = game.focus;
    const u = this.material.uniforms;
    const clock = signalClock(game);
    u.uSigClock.value = ((clock % CYCLE) + CYCLE) % CYCLE;
    const cam = game.camera;
    const h = (game.pipeline && game.pipeline.height) || 720;
    const pa = (2 * Math.tan(((cam && cam.fov ? cam.fov : 60) * Math.PI) / 360)) / Math.max(120, h);
    u.uPixelAngle.value = pa;
    this.decalMaterial.uniforms.uPixelAngle.value = pa;

    if (!this._hasOrigin || Math.abs(f.x - this.origin.x) > REANCHOR || Math.abs(f.z - this.origin.z) > REANCHOR) this._reanchor(f);

    const t0 = performance.now();
    const deadline = t0 + BUILD_BUDGET_MS;
    // 1. placement of freshly loaded blocks
    const terrain = game.world.terrain;
    const terrainReady = !terrain || terrain.ready !== false;
    while (terrainReady && this._pendingBlocks.length && performance.now() < deadline) {
      const blk = this._pendingBlocks[0];
      if (!blk.pending) this._startBlock(blk);
      if (this._stepBlock(blk, deadline)) this._pendingBlocks.shift();
    }
    // 2. level-of-detail scan
    this._scanT -= dt;
    if (this._scanT <= 0 || Math.abs(f.x - this._scanX) > 6 || Math.abs(f.z - this._scanZ) > 6) {
      this._scanT = SCAN_INTERVAL;
      this._scanX = f.x;
      this._scanZ = f.z;
      this._scan();
    }
    // 3. geometry jobs
    const jobs = this._jobs;
    while (this._jobI < jobs.length && performance.now() < deadline) {
      const cell = jobs[this._jobI], k = jobs[this._jobI + 1];
      this._jobI += 2;
      if (cell.dead || cell.kinds[k]) continue;
      this._buildKind(cell, k);
      this._applyVisibility(cell);
    }
    this.counts.placeMs = performance.now() - t0;
    if (this._signT > 0) this._signT -= dt;
    else if (this.signs.dirty) this._uploadSigns();
    // 4. knock-down + falling copies
    this._knockTest();
    this.falling.update(dt);
    if (this._decalsDirty) {
      this._decalsDirty = false;
      this._rebuildDecals();
    }
  }

  stats() {
    const c = this.counts;
    return {
      blocks: this.blocks.size, pendingBlocks: this._pendingBlocks.length, cells: c.cells, props: c.props,
      nearSlots: this.near ? this.near.inUse : 0, farSlots: this.far ? this.far.inUse : 0,
      triangles: (this.near ? this.near.visTris : 0) + (this.far ? this.far.visTris : 0) + c.decalQuads * 2,
      decalQuads: c.decalQuads, jobs: Math.max(0, (this._jobs.length - (this._jobI || 0)) / 2),
      knocked: c.knocked, falling: this.falling ? this.falling.count : 0, droppedByBuildings: c.dropped,
      slotFail: c.slotFail, textFull: this.text ? this.text.full : 0, ms: +c.placeMs.toFixed(2),
      signRecords: this.signIndex ? this.signIndex.count : 0, signsPlaced: this.signOwner.size, signFull: this.signs ? this.signs.full : 0,
    };
  }

  dispose() {
    const game = this.game;
    for (const off of this._offs || []) off();
    const ps = game.world.colliderProviders;
    const i = ps.indexOf(this.provider);
    if (i >= 0) ps.splice(i, 1);
    for (const key of [...this.blocks.keys()]) this._unloadBlock(key);
    this.falling?.dispose();
    this.near?.dispose(game.scene);
    this.far?.dispose(game.scene);
    if (this.decals) {
      game.scene.remove(this.decals);
      this.decals.geometry.dispose();
    }
    this.material?.dispose();
    this.decalMaterial?.dispose();
    this.atlasTex?.dispose();
    this.textTex?.dispose();
    this.signTex?.dispose();
  }
}

export function create(game) {
  const sys = new PropSystem(game);
  return {
    init: () => sys.init(),
    update: (dt) => sys.update(dt),
    dispose: () => sys.dispose(),
    stats: () => sys.stats(),
    queryObstacles: (a, b, c, d, out, n) => sys.queryObstacles(a, b, c, d, out, n),
    propsNear: (x, z, r, out) => sys.propsNear(x, z, r, out),
    get system() {
      return sys;
    },
  };
}
