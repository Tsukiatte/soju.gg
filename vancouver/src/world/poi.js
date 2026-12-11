// System 'poi': the signs and small furniture that make ordinary busy places read as what they are.
//   schools      name board on a masonry plinth, flagpole, bike racks, BC school-zone signs on the road in both
//                directions, crosswalk signs, goals / backstops / hoops / play sets on the grounds
//   hospitals    name board + blue H signs on the approach          parks   timber name sign at the main road
//   libraries, community and recreation centres, city halls: post-mounted name boards
//   small malls  pylon sign with the name and generic panels        cities  WELCOME TO boards at the limits
// Data: data/poi.json, written by pipeline/poi.py from the OSM extract (finished placements: type, x, z, yaw,
// text). Contract: docs/contracts/poi.md.
//
//   create(game) -> { init, update, dispose, stats, queryObstacles, placed, impl }
//
// Streaming: the data is bucketed in 512 m cells. A prop is validated once, when it comes within R_VALID of
// game.focus and the roads and buildings around the focus are loaded (house colliders only exist within
// ~550 m of the focus), time-sliced at 2 ms per frame: it is tested against the live road surface (carriageway
// AND sidewalk), water, building walls / footprints and the other collider providers; props at a kerb are
// pushed outwards (their local +X) and slid along the road until they stand free, everything else is dropped.
// Cells further than R_DROP forget their props. Rendering: everything placed is merged into THREE meshes
// (solid / textured faces / ground pads) = 3 draw calls, whatever the number of places.
// Text: src/world/poi/atlas.js (27 name slots, nearest boards first, at most NAMES_PER_FRAME drawn per frame).
// Colliders: world.colliderProviders entry, four wall segments per box, copied into the caller's scratch slots.
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';
import { LC } from '../core/config.js';
import { fetchJSONOptional, dataUrl } from '../core/loader.js';
import { T, TYPE_NAMES, STYLE, UV, PoiWriter, buildProp, collidersOf, footprintOf, slopeSpanOf } from './poi/models.js';
import { drawStatic, drawName, slotUV, SLOTS, NAMES_SIZE } from './poi/atlas.js';

const HALF = 32768;
const CELL = 512;
// The building system keeps wall colliders only in a 768 m grid around the focus (at least +-304 m): props are
// validated inside that square, and the inside test never looks further than it reaches.
const R_VALID = 260; // props this close to the focus are validated and shown ...
const R_READY = 320; // ... once roads and buildings are loaded this far around the focus
const GRID_SAFE = 300; // |dx|, |dz| from the focus within which every building wall is known
const R_DROP = 640; // cells whose box is further than this forget their props
const NAME_R = 250; // boards this close get a text slot
const NAMES_PER_FRAME = 1;
const ORIGIN_GRID = 256;
const STEP_MS = 2; // validation budget per frame
const SETTLE_SCANS = 3; // validation starts after the data around the focus was ready for this many scans (0.4 s each)
const NUDGE = 0.6, NUDGE_MAX = 10; // kerb props: outward steps
const SLIDES = [0, 5, -5, 10, -10]; // ... and slides along the road
const SLIDES_BOARD = [0, 5, -5, 10, -10, 16, -16, 24, -24]; // name boards try harder: a place without its name reads as nothing
const WALL_MARGIN = 0.35;
const BOX_ROAD_MARGIN = 0.15; // m a solid box keeps off every road surface and sidewalk
const LM_MARGIN = 18; // m around a landmark's footprint box (as pipeline/poi.py)
const TRUNK_CLEAR = 0.55; // m between a tree trunk and anything of a prop
const WAIT_MS = 12000; // longest wait for the trees and street props around a prop
const OK = 0, ROAD = 1, WATER = 2, BUILDING = 3, COLLIDER = 4;
const REASON = ['ok', 'road', 'water', 'building', 'collider'];
const BOARD_STYLE = [STYLE.HOSPITAL, STYLE.LIBRARY, STYLE.COMMUNITY, STYLE.TOWNHALL, STYLE.REC];

const SOLID_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec3 color;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;
  vColor = color * color * vsLight(normalize(normal));   // cheap sRGB -> linear, vertex lit
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;
const SOLID_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vColor, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;
const SIGN_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec3 aSel;   // atlas (0 static, 1 names), back plate, night glow
varying vec2 vUv;
varying vec2 vSel;
varying vec3 vLight;
varying vec3 vWorldPos;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;
  vUv = uv;
  vSel = aSel.xy;
  vLight = vsLight(normalize(normal)) + vec3(aSel.z * uNight);   // boards and sign faces are softly lit at night
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;
const SIGN_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uStatic;
uniform sampler2D uNames;
varying vec2 vUv;
varying vec2 vSel;
varying vec3 vLight;
varying vec3 vWorldPos;
void main() {
  vec4 t = mix(texture2D(uStatic, vUv), texture2D(uNames, vUv), step(0.5, vSel.x));
  if (t.a < 0.5) discard;
  vec3 c = mix(t.rgb, vec3(0.2, 0.21, 0.22), step(0.5, vSel.y)) * vLight;
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;
const PAD_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.decal}
attribute vec3 color;
attribute float aLift;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;
  vColor = color * color * vsLight(vec3(0.0, 1.0, 0.0));
  gl_Position = projectionMatrix * vsDecalLift(modelViewMatrix * lp, aLift);
}`;

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Segment against the box |u| <= hx, |v| <= hz of a frame at (cx, cz) whose u axis is (ux, uz). */
function segHitsBox(ax, az, bx, bz, cx, cz, ux, uz, hx, hz) {
  const vx = -uz, vz = ux;
  const au = (ax - cx) * ux + (az - cz) * uz, av = (ax - cx) * vx + (az - cz) * vz;
  const du = (bx - cx) * ux + (bz - cz) * uz - au, dv = (bx - cx) * vx + (bz - cz) * vz - av;
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? -du : i === 1 ? du : i === 2 ? -dv : dv;
    const q = i === 0 ? au + hx : i === 1 ? hx - au : i === 2 ? av + hz : hz - av;
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

class Poi {
  constructor(game) {
    this.game = game;
    this.cells = new Map(); // key -> cell (only cells that hold data)
    this.loaded = false;
    this.group = new THREE.Group();
    this.group.name = 'poi';
    game.scene.add(this.group);
    this.meshes = [];
    this.slotOf = new Map(); // style|text -> slot
    this.slotKey = new Array(SLOTS).fill(null);
    this.counts = { places: 0, props: 0 };
    this.placedByType = new Array(TYPE_NAMES.length).fill(0);
    this.skipped = { road: 0, water: 0, building: 0, collider: 0, ground: 0, landmark: 0 };
    this._lmZones = null; // keep-off zones of the hand-made landmarks (built on first use)
    this.nudged = 0;
    this.skippedTypes = {};
    this.st = { cells: 0, built: 0, props: 0, triangles: 0, drawCalls: 0, uploads: 0, names: 0, rebuilds: 0, lastRebuildMs: 0, maxRebuildMs: 0, maxStepMs: 0, maxNameMs: 0, buildMs: 0 };
    this.active = new Set(); // cells that hold validated props
    this._nameQueue = [];
    this._settle = 0;
    this._waitSince = 0; // when the wait for trees / street props began (see _neighboursReady)
    this._flushNames = true;
    this._drew = false;
    this._job = null;
    this._dirty = false;
    this._timer = 1;
    this._lastX = Infinity; this._lastZ = Infinity;
    this._segB = []; this._segC = []; this._segN = []; this._nbn = 0; this._hasA = false; this._ax = 0; this._az = 0;
    this._roadFilter = (e) => !(e.flags & 6); // not on a bridge, not in a tunnel
    this._near = []; // street props around the prop being placed (props.propsNear)
    this._trees = []; // x, z, crown radius of the trees around it
    this._crown = true; // false = second pass: only trunks block a board (a sign in a wood still gets a place)
    this._surf = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
    this.provider = { queryObstacles: (a, b, c, d, out, n) => this.queryObstacles(a, b, c, d, out, n) };
  }

  async init() {
    const game = this.game;
    const doc = await fetchJSONOptional(dataUrl('poi.json'), null);
    if (!doc || !Array.isArray(doc.props)) { console.warn('[poi] data/poi.json missing: no place signs'); return; }
    this.doc = doc;
    const names = doc.names || [];
    for (const p of doc.props) {
      const t = p[0], x = p[1], z = p[2], text = p[4] >= 0 ? names[p[4]] : '', a = p[5] | 0, b = p[6] | 0;
      let style = 0;
      if (t === T.SCHOOL_BOARD) style = a === 1 ? STYLE.COLLEGE : (hashStr(text) & 1 ? STYLE.SCHOOL_GREEN : STYLE.SCHOOL_BLUE);
      else if (t === T.BOARD) style = BOARD_STYLE[a] ?? STYLE.TOWNHALL;
      const cx = Math.floor((x + HALF) / CELL), cz = Math.floor((z + HALF) / CELL);
      const key = cx + '_' + cz;
      let cell = this.cells.get(key);
      if (!cell) {
        cell = { key, cx, cz, ox: -HALF + cx * CELL, oz: -HALF + cz * CELL, recs: [], w: null, cols: [], placed: [], left: 0 };
        this.cells.set(key, cell);
      }
      cell.recs.push({ t, x, z, yaw: (p[3] * Math.PI) / 180, text, a, b, style, done: false });
      cell.left++;
    }
    this.counts.places = (doc.pois || []).length;
    this.counts.props = doc.props.length;
    this.st.cells = this.cells.size;

    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    this.staticCanvas = mk(4, 4);
    drawStatic(this.staticCanvas);
    this.namesCanvas = mk(NAMES_SIZE, NAMES_SIZE);
    this.namesCtx = this.namesCanvas.getContext('2d');
    this.namesCtx.fillStyle = '#20242c';
    this.namesCtx.fillRect(0, 0, NAMES_SIZE, NAMES_SIZE);
    drawName(this.namesCtx, 0, 'WARM UP THE FONT', 0); // first text draw resolves the font: do it while loading
    const tex = (canvas) => {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, game.renderer?.capabilities?.getMaxAnisotropy?.() || 4);
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      return t;
    };
    this.staticTex = tex(this.staticCanvas);
    this.namesTex = tex(this.namesCanvas);

    this.solidMat = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms }, vertexShader: SOLID_VS, fragmentShader: SOLID_FS });
    this.solidMat.name = 'poiSolid';
    this.signMat = new THREE.ShaderMaterial({
      uniforms: { ...sharedUniforms, uStatic: { value: this.staticTex }, uNames: { value: this.namesTex } },
      vertexShader: SIGN_VS, fragmentShader: SIGN_FS,
    });
    this.signMat.name = 'poiSign';
    this.padMat = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms }, vertexShader: PAD_VS, fragmentShader: SOLID_FS, side: THREE.DoubleSide });
    this.padMat.name = 'poiPad';
    for (const [name, mat] of [['poi-solid', this.solidMat], ['poi-signs', this.signMat], ['poi-pads', this.padMat]]) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      m.name = name;
      m.frustumCulled = false;
      m.visible = false;
      m.matrixAutoUpdate = true;
      this.group.add(m);
      this.meshes.push(m);
    }
    if (game.world && game.world.colliderProviders) game.world.colliderProviders.push(this.provider);
    this._offTeleport = game.events?.on?.('teleport', () => { this._timer = 1; this._flushNames = true; });
    this.loaded = true;
  }

  _dd() {
    let dd = this.game.settings?.get?.('drawDistance');
    if (!(dd > 0)) dd = 1;
    return Math.min(1.4, Math.max(0.6, dd));
  }

  update(dt) {
    if (!this.loaded) return;
    const f = this.game.focus;
    if (!f) return;
    this._timer += dt > 0 && dt < 1 ? dt : 0;
    if (this._job) this._step();
    if (this._timer >= 0.4) {
      this._timer = 0;
      this._scan(f.x, f.z);
    }
    const moved = Math.hypot(f.x - this._lastX, f.z - this._lastZ);
    if (this._dirty || moved > 40) this._rebuild(f.x, f.z);
    if (this._nameQueue.length) this._drawNames();
  }

  _boxDist(c, x, z) {
    const dx = Math.max(c.ox - x, 0, x - c.ox - CELL), dz = Math.max(c.oz - z, 0, z - c.oz - CELL);
    return Math.hypot(dx, dz);
  }

  _scan(x, z) {
    const world = this.game.world, dd = this._dd();
    const rv = Math.min(R_VALID, R_VALID * dd), rd = R_DROP * dd;
    for (const c of this.active) {
      if (this._boxDist(c, x, z) <= rd) continue;
      this.active.delete(c);
      if (c.placed.length) this._dirty = true;
      c.w = null; c.cols = []; c.placed = [];
      c.left = c.recs.length;
      for (const r of c.recs) r.done = false;
    }
    if (this._job) return;
    const terrainOk = !world.terrain || world.terrain.ready !== false;
    const roads = world.roads, bld = world.buildings;
    const rr = Math.min(R_READY, rv + 40);
    const ok = terrainOk && roads && roads.surfaceAt && (!roads.readyAround || roads.readyAround(x, z, rr)) &&
      (!bld || !bld.readyAround || bld.readyAround(x, z, rr));
    this._settle = ok ? this._settle + 1 : 0;
    if (this._settle < SETTLE_SCANS) return;
    const list = [];
    const c0x = Math.floor((x - rv + HALF) / CELL), c1x = Math.floor((x + rv + HALF) / CELL);
    const c0z = Math.floor((z - rv + HALF) / CELL), c1z = Math.floor((z + rv + HALF) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const c = this.cells.get(cx + '_' + cz);
        if (!c || !c.left) continue;
        for (const r of c.recs) {
          if (r.done) continue;
          const d = Math.hypot(r.x - x, r.z - z);
          if (d <= rv) list.push({ c, r, d });
        }
      }
    }
    if (!list.length) return;
    list.sort((a, b) => a.d - b.d);
    this._job = { list, i: 0 };
  }

  /** Continue validating the props of the running job for STEP_MS. */
  _step() {
    const job = this._job, list = job.list;
    const t0 = performance.now();
    while (job.i < list.length) {
      const { c, r } = list[job.i++];
      if (r.done) continue;
      if (!c.w) { c.w = new PoiWriter(); this.active.add(c); }
      const n0 = c.placed.length;
      if (!this._placeOne(c, r)) continue; // too near the edge of the known walls: looked at again on a later scan
      r.done = true;
      c.left--;
      if (c.placed.length > n0) this._dirty = true;
      if (performance.now() - t0 > STEP_MS) break;
    }
    const ms = performance.now() - t0;
    this.st.buildMs += ms;
    if (ms > this.st.maxStepMs) this.st.maxStepMs = ms;
    if (job.i >= list.length) this._job = null;
  }

  /** One candidate position: OK or the first reason it fails. Fills this._py with the ground height. */
  _test(x, z, c, s, fp, boxes, extra, nb, nc, nn, nt, front) {
    const world = this.game.world, roads = world.roads, surf = this._surf;
    let yMin = Infinity, y0 = 0;
    const n = fp.length + (front ? 1 : 0);
    for (let i = 0; i < n; i++) {
      // the extra point of kerb props lies 0.45 m nearer the road than the footprint
      const lx = i < fp.length ? fp[i][0] : extra, lz = i < fp.length ? fp[i][1] : 0;
      const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
      const y = world.heightAt(wx, wz);
      if (!Number.isFinite(y)) return WATER;
      if (i === 0) y0 = y;
      if (y < yMin) yMin = y;
      const lc = world.landclassAt(wx, wz);
      if (lc === LC.SEA || lc === LC.FRESH || lc === LC.VOID) return WATER;
      if (roads.surfaceAt(wx, wz, y + 2.0, surf) && surf.y > y - 3) return ROAD;
    }
    this._py = yMin;
    this._py0 = y0;
    // the corners of every solid box too (grown by BOX_ROAD_MARGIN): a board slid to a street corner must not
    // overhang the cross street's sidewalk with its end
    for (let k = 0; k < boxes.length; k++) {
      const b = boxes[k];
      if (b[4] < 0.5) continue; // ground pads: their outline is in the footprint already
      for (let q = 0; q < 4; q++) {
        const lx = b[0] + (q & 1 ? 1 : -1) * (b[2] + BOX_ROAD_MARGIN), lz = b[1] + (q & 2 ? 1 : -1) * (b[3] + BOX_ROAD_MARGIN);
        const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
        const y = world.heightAt(wx, wz);
        if (Number.isFinite(y) && roads.surfaceAt(wx, wz, y + 2.0, surf) && surf.y > y - 3) return ROAD;
      }
    }
    const ux = c, uz = -s; // local +X in the world
    const segB = this._segB, segC = this._segC, near = this._near;
    for (let k = 0; k < boxes.length; k++) {
      const b = boxes[k];
      const bx = x + b[0] * c + b[1] * s, bz = z - b[0] * s + b[1] * c;
      const segN = this._segN, nbn = this._nbn;
      for (let i = 0; i < nbn; i++) {
        const g = segN[i];
        if (segHitsBox(g.x1, g.z1, g.x2, g.z2, bx, bz, ux, uz, b[2] + WALL_MARGIN, b[3] + WALL_MARGIN)) return BUILDING;
      }
      for (let i = 0; i < nc; i++) {
        const g = segC[i];
        if (g.y1 < yMin + 0.2 || g.y0 > yMin + b[4]) continue;
        if (segHitsBox(g.x1, g.z1, g.x2, g.z2, bx, bz, ux, uz, b[2] + 0.25, b[3] + 0.25)) return COLLIDER;
      }
      for (let i = 0; i < nn; i++) {
        const p = near[i];
        const du = (p.x - bx) * ux + (p.z - bz) * uz, dv = (p.x - bx) * -uz + (p.z - bz) * ux;
        if (Math.abs(du) < b[2] + 0.7 && Math.abs(dv) < b[3] + 0.7) return COLLIDER;
      }
      // trees (trunk and most of the crown): a board inside a crown cannot be read
      const tr = this._trees;
      for (let i = 0; i < nt; i += 3) {
        const clr = this._crown ? Math.min(2.5, 0.7 * tr[i + 2]) + 0.3 : TRUNK_CLEAR;
        const du = (tr[i] - bx) * ux + (tr[i + 1] - bz) * uz, dv = (tr[i] - bx) * -uz + (tr[i + 1] - bz) * ux;
        if (Math.abs(du) < b[2] + clr && Math.abs(dv) < b[3] + clr) return COLLIDER;
      }
    }
    // no trunk on the ground the prop covers (the court of the hoops, the bark of a play set): the rectangle
    // around the footprint points, in the prop's frame
    if (nt > 0 && fp.length > 1) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < fp.length; i++) {
        if (fp[i][0] < x0) x0 = fp[i][0];
        if (fp[i][0] > x1) x1 = fp[i][0];
        if (fp[i][1] < z0) z0 = fp[i][1];
        if (fp[i][1] > z1) z1 = fp[i][1];
      }
      const tr = this._trees;
      for (let i = 0; i < nt; i += 3) {
        const dx = tr[i] - x, dz = tr[i + 1] - z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (lx > x0 - TRUNK_CLEAR && lx < x1 + TRUNK_CLEAR && lz > z0 - TRUNK_CLEAR && lz < z1 + TRUNK_CLEAR) return COLLIDER;
      }
    }
    // inside a footprint: walls crossed on the way to a point on a road (never inside a building). An odd
    // number = inside, or a wall stands between the road and the prop. Exact as long as both ends lie in the
    // building system's collider grid, which _placeOne guarantees.
    if (this._hasA && nb > 0) {
      const ax = this._ax, az = this._az;
      for (let i = 0; i < fp.length && i < 3; i++) {
        const wx = x + fp[i][0] * c + fp[i][1] * s, wz = z - fp[i][0] * s + fp[i][1] * c;
        const ex = ax - wx, ez = az - wz;
        let cross = 0;
        for (let q = 0; q < nb; q++) {
          const g = segB[q];
          const d1 = ex * (g.z1 - wz) - ez * (g.x1 - wx), d2 = ex * (g.z2 - wz) - ez * (g.x2 - wx);
          if ((d1 > 0) === (d2 > 0)) continue;
          const fx = g.x2 - g.x1, fz = g.z2 - g.z1;
          const d3 = fx * (wz - g.z1) - fz * (wx - g.x1), d4 = fx * (az - g.z1) - fz * (ax - g.x1);
          if ((d3 > 0) !== (d4 > 0)) cross++;
        }
        if (cross & 1) return BUILDING;
      }
    }
    return OK;
  }

  /**
   * Hand-made landmarks keep their grounds to themselves. pipeline/poi.py already leaves them out, but
   * data/landmarks.json can be newer than data/poi.json: the same zones are tested again here (footprint box
   * + LM_MARGIN in both orientations, `clear` regions + 10 m, parts + 25 m), so a new landmark never gets a
   * stray board on its plaza.
   */
  _onLandmark(x, z) {
    if (!this._lmZones) {
      const lms = this.game.systems && this.game.systems.landmarks;
      const list = lms && lms.list;
      if (!list || !list.length) return false; // no landmark system (or not loaded yet): nothing to keep off
      const zones = [];
      for (const lm of list) {
        const fp = lm.footprint;
        if (Array.isArray(fp) && fp.length >= 2 && Number.isFinite(lm.x) && Number.isFinite(lm.z)) {
          const hw = fp[0] / 2 + LM_MARGIN, hd = fp[1] / 2 + LM_MARGIN;
          if (lm.hasYaw) zones.push({ k: 0, x: lm.x, z: lm.z, c: Math.cos(lm.yaw || 0), s: Math.sin(lm.yaw || 0), hw, hd, both: Math.max(fp[0], fp[1]) < 400 });
          else zones.push({ k: 1, x: lm.x, z: lm.z, r: Math.min(Math.hypot(hw, hd), 320) });
        }
        for (const ring of lm.clear || []) {
          if (ring.length === 3 && !Array.isArray(ring[0])) zones.push({ k: 1, x: ring[0], z: ring[1], r: ring[2] + 10 });
          else if (ring.length >= 3) zones.push({ k: 2, ring });
        }
        for (const part of lm.parts || []) if (Number.isFinite(part.x) && Number.isFinite(part.z)) zones.push({ k: 1, x: part.x, z: part.z, r: 25 });
      }
      this._lmZones = zones;
    }
    for (const q of this._lmZones) {
      if (q.k === 1) { if ((x - q.x) ** 2 + (z - q.z) ** 2 < q.r * q.r) return true; continue; }
      if (q.k === 0) {
        // compass yaw: local width -> (cos, sin), local depth -> (sin, -cos)
        const dx = x - q.x, dz = z - q.z, u = dx * q.c + dz * q.s, v = dx * q.s - dz * q.c;
        if (Math.abs(u) < q.hw && Math.abs(v) < q.hd) return true;
        if (q.both && Math.abs(v) < q.hw && Math.abs(u) < q.hd) return true;
        continue;
      }
      // polygon + 10 m: inside, or within 10 m of an edge
      const R = q.ring;
      let inside = false;
      for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
        const ax = R[i][0], az = R[i][1], bx = R[j][0], bz = R[j][1];
        if ((az > z) !== (bz > z) && x < ax + ((bx - ax) * (z - az)) / (bz - az)) inside = !inside;
        const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        if ((ax + ex * t - x) ** 2 + (az + ez * t - z) ** 2 < 100) return true;
      }
      if (inside) return true;
    }
    return false;
  }

  _placeOne(cell, r) {
    const world = this.game.world;
    if (this._onLandmark(r.x, r.z)) { this.skipped.landmark++; return true; }
    const t = r.t, c = Math.cos(r.yaw), s = Math.sin(r.yaw);
    const fp = footprintOf(t, r.a, r.b);
    let boxes = collidersOf(t, r.a, r.b);
    if (t === T.HOOPS) boxes = boxes.concat([[0, 0, (r.a || 260) / 20, (r.b || 150) / 20, 0.3]]);
    else if (t === T.PLAYSET) boxes = boxes.concat([[1.9, 0, 5.1, 2.4, 0.3]]);
    else if (t === T.CITY) boxes = boxes.concat([[0, 0, 2.75, 0.2, 3.7]]);
    const front = t <= T.CITY;
    let reach = 0, minLx = 0;
    for (const p of fp) { reach = Math.max(reach, Math.hypot(p[0], p[1])); if (p[0] < minLx) minLx = p[0]; }
    const R = reach + (front ? NUDGE * NUDGE_MAX + 25 : 2);
    // a point on a road near the prop: the far end of the inside test
    const f = this.game.focus;
    const nr = world.roads.nearest(r.x, r.z, front ? 80 : 260, this._roadFilter);
    this._hasA = false;
    if (nr) {
      if (Math.abs(nr.x - f.x) > GRID_SAFE || Math.abs(nr.z - f.z) > GRID_SAFE) return false; // not yet: come closer
      this._hasA = true; this._ax = nr.x; this._az = nr.z;
    }
    if (Math.abs(r.x - f.x) > GRID_SAFE - R || Math.abs(r.z - f.z) > GRID_SAFE - R) return false;
    if (!this._neighboursReady(r.x, r.z)) return false; // trees / street furniture still loading here: next scan
    // walls and solid things around every candidate position (and on the way to the road point), fetched once
    const bld = world.buildings;
    let nb = 0, nc = 0, nn = 0;
    if (bld && bld.queryObstacles) {
      const x0 = this._hasA ? Math.min(r.x - R, this._ax - 1) : r.x - R, x1 = this._hasA ? Math.max(r.x + R, this._ax + 1) : r.x + R;
      const z0 = this._hasA ? Math.min(r.z - R, this._az - 1) : r.z - R, z1 = this._hasA ? Math.max(r.z + R, this._az + 1) : r.z + R;
      try { nb = bld.queryObstacles(x0, z0, x1, z1, this._segB, 0); } catch { nb = 0; }
    }
    // the walls near enough to touch a box of any candidate position
    let nbn = 0;
    const Rn = R + 4;
    for (let i = 0; i < nb; i++) {
      const g = this._segB[i];
      if ((g.x1 < r.x - Rn && g.x2 < r.x - Rn) || (g.x1 > r.x + Rn && g.x2 > r.x + Rn) || (g.z1 < r.z - Rn && g.z2 < r.z - Rn) || (g.z1 > r.z + Rn && g.z2 > r.z + Rn)) continue;
      this._segN[nbn++] = g;
    }
    this._nbn = nbn;
    const provs = world.colliderProviders;
    if (provs) {
      for (let q = 0; q < provs.length; q++) {
        // own boxes included: a prop that was pushed or slid must not land in another poi prop
        try { nc = provs[q].queryObstacles(r.x - R, r.z - R, r.x + R, r.z + R, this._segC, nc); } catch { /* skip a failing provider */ }
      }
    }
    const props = this.game.systems && this.game.systems.props;
    if (props && props.propsNear) {
      try {
        const list = props.propsNear(r.x, r.z, R + 1, this._near);
        nn = 0;
        for (let i = 0; i < list.length; i++) if (list[i].t !== 25 && list[i].t !== 10) this._near[nn++] = list[i]; // not cars, not wires
      } catch { nn = 0; }
    }
    // tree positions from the trees system's tile table (documented for tools; skipped when it is not there)
    let nt = 0;
    const trees = world.trees, tr = this._trees;
    if (trees && trees.tiles && typeof trees.tiles.values === 'function') {
      try {
        for (const tile of trees.tiles.values()) {
          const tt = tile.t;
          if (!tt || !tt.count || !tt.x || !tt.z) continue;
          if (r.x + R < tile.x0 || r.x - R > tile.x0 + 512 || r.z + R < tile.z0 || r.z - R > tile.z0 + 512) continue;
          for (let i = 0; i < tt.count && nt < 3000; i++) {
            const tx = tile.x0 + tt.x[i], tz = tile.z0 + tt.z[i];
            if (Math.abs(tx - r.x) > R || Math.abs(tz - r.z) > R) continue;
            tr[nt++] = tx; tr[nt++] = tz; tr[nt++] = tt.r ? tt.r[i] : 2;
          }
        }
      } catch { nt = 0; }
    }
    let res = OK, first = OK, px = r.x, pz = r.z, moved = 0;
    this._crown = true;
    const board = t === T.SCHOOL_BOARD || t === T.BOARD || t === T.PARK || t === T.PYLON;
    const slides = board ? SLIDES_BOARD : front ? SLIDES : [0];
    const kMax = front ? NUDGE_MAX : 0;
    let found = false;
    // kerb props: pass 0 keeps clear of tree crowns too, pass 1 (when nothing was free) only of the trunks, so a
    // sign on a tree-lined street still gets a place. Ground gear (goals, courts, play sets) only minds trunks.
    for (let pass = front ? 0 : 1; pass < 2 && !found; pass++) {
      this._crown = pass === 0;
      for (let si = 0; si < slides.length && !found; si++) {
        for (let k = 0; k <= kMax; k++) {
          const out = k * NUDGE, sl = slides[si];
          px = r.x + out * c + sl * s;
          pz = r.z - out * s + sl * c;
          res = this._test(px, pz, c, s, fp, boxes, minLx - 0.45, nb, nc, nn, nt, front);
          if (si === 0 && k === 0 && (pass === 0 || !front)) first = res;
          if (res === OK) { found = true; moved = Math.hypot(out, sl); break; }
        }
      }
    }
    if (!found) {
      this.skipped[REASON[first] || 'road']++;
      const k = (REASON[first] || 'road') + ':' + TYPE_NAMES[t];
      this.skippedTypes[k] = (this.skippedTypes[k] || 0) + 1;
      return true;
    }
    if (moved > 0) this.nudged++;
    // ground: level props stand on the lowest footprint point; long ground props follow the slope
    let y = this._py, gx = 0, gz = 0;
    const span = slopeSpanOf(t, r.a);
    const H = (lx, lz) => world.heightAt(px + lx * c + lz * s, pz - lx * s + lz * c);
    if (span[0] > 0) {
      const hx0 = H(-span[0], 0), hx1 = H(span[0], 0);
      gx = (hx1 - hx0) / (2 * span[0]);
      y = (hx0 + hx1) / 2;
      if (span[1] > 0) { const hz0 = H(0, -span[1]), hz1 = H(0, span[1]); gz = (hz1 - hz0) / (2 * span[1]); y = (hx0 + hx1 + hz0 + hz1) / 4; }
      if (Math.abs(gx) > 0.25 || Math.abs(gz) > 0.25) { this.skipped.ground++; return true; } // steeper than 1 : 4
    } else if (this._py0 - y > 1.2) { this.skipped.ground++; return true; }
    const w = cell.w;
    w.frame(px - cell.ox, y, pz - cell.oz, r.yaw, gx, gz);
    const n0 = w.names.length;
    buildProp(w, r, (lx, lz) => H(lx, lz) - y);
    for (let i = n0; i < w.names.length; i++) { w.names[i].x = px; w.names[i].z = pz; }
    const cb = collidersOf(t, r.a, r.b);
    for (const b of cb) {
      cell.cols.push(px + b[0] * c + b[1] * s, pz - b[0] * s + b[1] * c, c, -s, b[2], b[3], y - 0.5, y + b[4]);
    }
    cell.placed.push({ t, x: px, y, z: pz, yaw: r.yaw, a: r.a, b: r.b, text: r.text, moved });
    this.placedByType[t]++;
    return true;
  }

  /**
   * Trees (their 512 m tile) and street props (their road block) around (x, z) are placed: both are tested
   * against. Waits at most WAIT_MS for them, so a missing tile can never hold the signs back for good.
   */
  _neighboursReady(x, z) {
    const world = this.game.world;
    let ok = true;
    const trees = world.trees;
    if (trees && trees.tiles && typeof trees.tiles.get === 'function') {
      const tile = trees.tiles.get(Math.floor((z + HALF) / CELL) * 128 + Math.floor((x + HALF) / CELL));
      if (!tile || tile.state !== 2) ok = false; // 2 = assembled
    }
    const sys = this.game.systems && this.game.systems.props && this.game.systems.props.system;
    if (sys && sys._pendingBlocks && sys._pendingBlocks.length) ok = false;
    const now = performance.now();
    if (ok) { this._waitSince = 0; return true; }
    if (!this._waitSince) this._waitSince = now;
    return now - this._waitSince > WAIT_MS;
  }

  /** Give the nearest boards a text slot; new names are queued for drawing (this._nameQueue). */
  _assignNames(x, z, built) {
    const cand = [];
    const seen = new Set();
    for (const c of built) {
      for (const n of c.w.names) {
        const d = Math.hypot(n.x - x, n.z - z);
        if (d > NAME_R) continue;
        cand.push({ key: n.style + '|' + n.text, d, n });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    const want = [];
    for (const q of cand) {
      if (seen.has(q.key)) continue;
      if (want.length >= SLOTS) break;
      seen.add(q.key);
      want.push(q);
    }
    for (let i = 0; i < SLOTS; i++) {
      const k = this.slotKey[i];
      if (k && !seen.has(k)) { this.slotOf.delete(k); this.slotKey[i] = null; }
    }
    let free = 0;
    for (const q of want) {
      if (this.slotOf.has(q.key)) continue;
      while (free < SLOTS && this.slotKey[free]) free++;
      if (free >= SLOTS) break;
      this.slotKey[free] = q.key;
      this.slotOf.set(q.key, free);
      this._nameQueue.push({ slot: free, key: q.key, text: q.n.text, style: q.n.style });
    }
    this.st.names = this.slotOf.size;
  }

  /** Draw queued name faces (a few per frame; all at once after a teleport) and upload when the queue is empty. */
  _drawNames() {
    const q = this._nameQueue;
    const t0 = performance.now();
    let n = this._flushNames ? q.length : NAMES_PER_FRAME;
    while (n-- > 0 && q.length) {
      const it = q.shift();
      if (this.slotKey[it.slot] !== it.key) continue; // the slot was given away again
      drawName(this.namesCtx, it.slot, it.text, it.style);
      this._drew = true;
    }
    if (!q.length) {
      this._flushNames = false;
      if (this._drew) { this.namesTex.needsUpdate = true; this.st.uploads++; this._drew = false; }
    }
    const ms = performance.now() - t0;
    if (ms > this.st.maxNameMs) this.st.maxNameMs = ms;
  }

  _rebuild(x, z) {
    const t0 = performance.now();
    this._dirty = false;
    this._lastX = x; this._lastZ = z;
    const built = [];
    let ns = 0, nsi = 0, ng = 0, ngi = 0, np = 0, npi = 0, props = 0;
    for (const c of this.active) {
      if (!c.w || !c.placed.length) continue;
      built.push(c);
      const b = c.w;
      ns += b.sp.length / 3; nsi += b.si.length; ng += b.gp.length / 3; ngi += b.gi.length; np += b.pp.length / 3; npi += b.pi.length;
      props += c.placed.length;
    }
    this._assignNames(x, z, built);
    const ox = Math.round(x / ORIGIN_GRID) * ORIGIN_GRID, oz = Math.round(z / ORIGIN_GRID) * ORIGIN_GRID;
    this.group.position.set(ox, 0, oz);
    this.group.updateMatrixWorld(true);
    const sp = new Float32Array(ns * 3), sn = new Float32Array(ns * 3), sc = new Float32Array(ns * 3), si = new Uint32Array(nsi);
    const gp = new Float32Array(ng * 3), gn = new Float32Array(ng * 3), gu = new Float32Array(ng * 2), gs = new Float32Array(ng * 3), gi = new Uint32Array(ngi);
    const pp = new Float32Array(np * 3), pc = new Float32Array(np * 3), pl = new Float32Array(np), pi = new Uint32Array(npi);
    let vs = 0, is = 0, vg = 0, ig = 0, vp = 0, ip = 0;
    const copyPos = (dst, src, at, dx, dz) => {
      for (let i = 0, o = at * 3; i < src.length; i += 3, o += 3) { dst[o] = src[i] + dx; dst[o + 1] = src[i + 1]; dst[o + 2] = src[i + 2] + dz; }
    };
    for (const c of built) {
      const b = c.w, dx = c.ox - ox, dz = c.oz - oz;
      copyPos(sp, b.sp, vs, dx, dz); sn.set(b.sn, vs * 3); sc.set(b.sc, vs * 3);
      for (let i = 0; i < b.si.length; i++) si[is + i] = b.si[i] + vs;
      copyPos(gp, b.gp, vg, dx, dz); gn.set(b.gn, vg * 3); gu.set(b.gu, vg * 2); gs.set(b.gs, vg * 3);
      for (let i = 0; i < b.gi.length; i++) gi[ig + i] = b.gi[i] + vg;
      for (const n of b.names) {
        const slot = this.slotOf.get(n.style + '|' + n.text);
        const v = vg + n.v;
        if (slot === undefined) {
          // no text slot: the face is discarded (transparent corner of the static atlas), the body shows
          for (let k = 0; k < 4; k++) { gu[(v + k) * 2] = UV.NONE[0]; gu[(v + k) * 2 + 1] = UV.NONE[1]; gs[(v + k) * 3] = 0; }
        } else {
          const r = slotUV(slot);
          gu[v * 2] = r[0]; gu[v * 2 + 1] = r[1]; gu[v * 2 + 2] = r[2]; gu[v * 2 + 3] = r[1];
          gu[v * 2 + 4] = r[2]; gu[v * 2 + 5] = r[3]; gu[v * 2 + 6] = r[0]; gu[v * 2 + 7] = r[3];
        }
      }
      copyPos(pp, b.pp, vp, dx, dz); pc.set(b.pc, vp * 3); pl.set(b.pl, vp);
      for (let i = 0; i < b.pi.length; i++) pi[ip + i] = b.pi[i] + vp;
      vs += b.sp.length / 3; is += b.si.length; vg += b.gp.length / 3; ig += b.gi.length; vp += b.pp.length / 3; ip += b.pi.length;
    }
    const set = (mesh, attrs, index) => {
      mesh.geometry.dispose();
      const g = new THREE.BufferGeometry();
      for (const [name, arr, size] of attrs) g.setAttribute(name, new THREE.BufferAttribute(arr, size));
      g.setIndex(new THREE.BufferAttribute(index, 1));
      mesh.geometry = g;
      mesh.visible = index.length > 0;
    };
    set(this.meshes[0], [['position', sp, 3], ['normal', sn, 3], ['color', sc, 3]], si);
    set(this.meshes[1], [['position', gp, 3], ['normal', gn, 3], ['uv', gu, 2], ['aSel', gs, 3]], gi);
    set(this.meshes[2], [['position', pp, 3], ['color', pc, 3], ['aLift', pl, 1]], pi);
    this.st.built = built.length;
    this.st.props = props;
    this.st.triangles = (nsi + ngi + npi) / 3;
    this.st.drawCalls = (nsi > 0) + (ngi > 0) + (npi > 0);
    this.st.rebuilds++;
    this.st.lastRebuildMs = performance.now() - t0;
    if (this.st.lastRebuildMs > this.st.maxRebuildMs) this.st.maxRebuildMs = this.st.lastRebuildMs;
  }

  /** world.colliderProviders contract: append wall segments {x1,z1,x2,z2,y0,y1}; the fields are COPIED into out[]. */
  queryObstacles(minX, minZ, maxX, maxZ, out, count) {
    if (!this.loaded) return count;
    const M = 8; // boxes reach at most this far over a cell border
    const c0x = Math.floor((minX - M + HALF) / CELL), c1x = Math.floor((maxX + M + HALF) / CELL);
    const c0z = Math.floor((minZ - M + HALF) / CELL), c1z = Math.floor((maxZ + M + HALF) / CELL);
    if (c1x - c0x > 8 || c1z - c0z > 8) return count;
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const cell = this.cells.get(cx + '_' + cz);
        if (!cell || !cell.cols.length) continue;
        const a = cell.cols;
        for (let o = 0; o < a.length; o += 8) {
          const x = a[o], z = a[o + 1], hx = a[o + 4], hz = a[o + 5], r = hx + hz;
          if (x + r < minX || x - r > maxX || z + r < minZ || z - r > maxZ) continue;
          const ux = a[o + 2], uz = a[o + 3];
          const lx = ux * hx, lz = uz * hx, wx = -uz * hz, wz = ux * hz;
          for (let k = 0; k < 4; k++) {
            const j = (k + 1) & 3;
            const sa = k === 1 || k === 2 ? 1 : -1, ta = k >= 2 ? 1 : -1, sb = j === 1 || j === 2 ? 1 : -1, tb = j >= 2 ? 1 : -1;
            let s = out[count];
            if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
            s.x1 = x + lx * sa + wx * ta; s.z1 = z + lz * sa + wz * ta;
            s.x2 = x + lx * sb + wx * tb; s.z2 = z + lz * sb + wz * tb;
            s.y0 = a[o + 6]; s.y1 = a[o + 7];
            count++;
          }
        }
      }
    }
    return count;
  }

  /** Every prop standing in the built cells (new array of the internal records: read only). */
  placed() {
    const list = [];
    for (const c of this.active) for (const p of c.placed) list.push(p);
    return list;
  }

  stats() {
    const byType = {};
    for (let i = 0; i < TYPE_NAMES.length; i++) if (this.placedByType[i]) byType[TYPE_NAMES[i]] = this.placedByType[i];
    return { loaded: this.loaded, places: this.counts.places, dataProps: this.counts.props, ...this.st, pending: !!this._job || this._nameQueue.length > 0,
      nudged: this.nudged, skipped: { ...this.skipped }, skippedTypes: { ...this.skippedTypes }, placedEver: byType };
  }

  dispose() {
    const ps = this.game.world && this.game.world.colliderProviders;
    if (ps) { const i = ps.indexOf(this.provider); if (i >= 0) ps.splice(i, 1); }
    if (this._offTeleport) this._offTeleport();
    for (const m of this.meshes) { m.geometry.dispose(); this.group.remove(m); }
    for (const m of [this.solidMat, this.signMat, this.padMat]) if (m) m.dispose();
    if (this.staticTex) this.staticTex.dispose();
    if (this.namesTex) this.namesTex.dispose();
    this.game.scene.remove(this.group);
    this.loaded = false;
  }
}

export function create(game) {
  const sys = new Poi(game);
  return {
    init: () => sys.init(),
    update: (dt) => sys.update(dt),
    dispose: () => sys.dispose(),
    stats: () => sys.stats(),
    queryObstacles: (a, b, c, d, out, n) => sys.queryObstacles(a, b, c, d, out, n),
    placed: () => sys.placed(),
    impl: sys,
  };
}
