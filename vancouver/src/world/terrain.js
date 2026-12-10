// System 'terrain' (game.world.terrain): height / land-class queries for physics and the terrain renderer.
//
// Queries (allocation free, clamped to the world, valid as soon as `ready` is true):
//   heightAt(x, z) -> metres      triangles of the finest mesh (cell split north-west -> south-east)
//   normalAt(x, z, out) -> out    writes out.x/y/z (face normal of that triangle)
//   landclassAt(x, z) -> int      table in docs/ARCHITECTURE.md 2.1
//   ready, heights (Uint16Array 4097^2), landclass (Uint8Array 4096^2), canopy (Uint8Array | null)
//
// Rendering: a quadtree of 32 x 32-cell chunks (level 0 = whole world, level 7 = 512 m leaf on the
// native 16 m grid). A node is refined when the focus is within FINE_RADIUS (roads are fitted to the
// finest level), when its basemap texels would get too big on screen, or when the height error of its
// parent's coarser mesh would be visible (mountains). A node draws only the quadrants that are not
// taken over by a finer child (16 shared index buffers), skirts hide every crack, children are used
// only once their mesh exists, and fully submerged nodes are skipped when the water system is present.
// Chunk meshes take ~0.2 ms each and are built on the main thread inside a per-frame time budget.
//
// Texturing: basemap pyramid tiles (data/map) as albedo through an LRU cache; a chunk shows the best
// loaded ancestor tile until its own is ready and falls back to per-vertex land-class colours where
// no tile exists. Tiling greyscale detail textures (per-vertex land-class weights) sharpen the ground
// near the camera. Lakes use the water look, the shoreline gets a wet band and foam. Beyond ~1.5 km
// the vertex shader raises forests by their canopy height (canopy.bin) so they have volume far away.
//
// Debug: ?terrainData=<relative dir>/ loads height.bin etc. from another folder (tools/make_test_terrain.mjs).
import * as THREE from 'three';
import { HALF, WORLD, HCELL, HN, HEIGHT_SCALE, HEIGHT_OFFSET, LC } from '../core/config.js';
import { fetchBin, fetchJSONOptional, fetchImageBitmap, dataUrl, netQueue } from '../core/loader.js';
import { decodeHeightsAsync } from '../core/heightcodec.js';
import { sharedUniforms, tubeCutUniforms, GLSL } from '../render/shaderlib.js';
import {
  MAX_LEVEL, CANOPY_MAX_M, buildIndexVariants, buildTerrainChunk, pyramidSteps, synthLandclass,
} from './mesh/terrainMesh.js';
import { makeDetailTextures } from './textures/ground.js';
import { WATER_GLSL, getRippleTexture } from './water.js';

const HS = HN + 1;
const INV_CELL = 1 / HCELL;

// --- data patches ------------------------------------------------------------------------------
// Slivers of land the 16 m grid cannot show. The land component around the world point [x, z] becomes sea (its
// cells LC.SEA, their height samples down to the sea bed next to them) unless it has more than maxCells cells:
// then the data has changed and the entry must be looked at again. The right fix is in the terrain data.
//   Tsawwassen ferry terminal breakwater: 24 ROCK cells, one cell wide and 0.4 m above the sea, in a diagonal
//   line of 290 m: the mesh can only draw that as a stair-stepped slab lying in the sea south-west of the berths.
const SEA_SLIVERS = [[-18650, 23000, 60]];
const SLIVER_BED_MAX = -0.3; // m: the sea bed around a sliver must be at least this deep
const NEIGHBOUR_DI = [1, -1, 0, 0];
const NEIGHBOUR_DJ = [0, 0, 1, -1];

// --- level of detail ---------------------------------------------------------------------------
const FINE_RADIUS = 1700; // m: everything this close to the focus is drawn at the finest level
const TEX_K = 1.25; // refine a node closer than TEX_K * its size (keeps basemap texels small on screen)
const ERR_TAU = 0.005; // refine when (height error of the coarser mesh) / distance exceeds this ...
const ERR_K = 2.8; // ... but only within ERR_K * node size
const HYSTERESIS = 1.12; // a refined node stays refined a little longer
const ALTITUDE_FREE = 120; // m above ground before camera altitude starts to count as distance
const SUBMERGED_Y = -1.5; // nodes entirely below this are hidden by the sea
const HULL_START = 1500; // m: distance at which the forest canopy hull starts to rise ...
const HULL_FULL = 3000; // ... and reaches the full canopy height
const BUILD_BUDGET_MS = 2.5; // chunk meshing per frame
const BUILD_BUDGET_BOOST_MS = 7; // ... right after start / teleport
const KEEP_CHUNKS = 260; // built chunks kept before unused ones are disposed
const KEEP_SECONDS = 6;
// --- basemap textures --------------------------------------------------------------------------
const TEX_CAP = 64; // basemap tiles in GPU memory
const TEX_PINNED_LEVEL = 1; // tiles of levels <= this are never evicted (always something to show)
const UPLOADS_PER_FRAME = 1;
const ANISOTROPY = 4;

const ST_NONE = 0;
const ST_QUEUED = 1;
const ST_READY = 2;

const yieldTask = () => new Promise((r) => setTimeout(r, 0));
const byDist = (a, b) => a.dist - b.dist;

const VERTEX_SHADER = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec4 aColor;
attribute vec4 aW0;
attribute vec4 aW1;
attribute vec4 aMisc;
uniform vec4 uUv;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vCol;
varying vec4 vW0;
varying vec4 vW1;
varying vec3 vMisc;
void main() {
  vec4 lp = vec4(position, 1.0);
  vec3 wp = (modelMatrix * lp).xyz;          // fog / effects only (float32 is fine there)
  // forest hull: canopy height fades in with distance; near forests are drawn tree by tree by other systems
  float hull = aMisc.z * ${(CANOPY_MAX_M).toFixed(2)} * smoothstep(${HULL_START.toFixed(1)}, ${HULL_FULL.toFixed(1)}, distance(wp, cameraPosition));
  lp.y += hull;
  wp.y += hull;
  vWorldPos = wp;
  vLight = vsLight(normalize(normal));       // normals are world space (chunks are only translated)
  vUv = position.xz * uUv.xy + uUv.zw;
  vLocal = position.xz;                      // chunk origins are multiples of 512 m: tiling stays seamless
  vCol = vec4(pow(aColor.rgb, vec3(2.2)), aColor.a);
  vW0 = aW0;
  vW1 = aW1;
  vMisc = vec3(aMisc.xy, min(hull * 0.04, 1.0));
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;

const FRAGMENT_SHADER = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
${WATER_GLSL}
uniform sampler2D uMap;
uniform sampler2D uDetA;
uniform sampler2D uDetB;
uniform float uUseMap;
uniform vec4 uTubeCut;
uniform vec2 uTubeCutW;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vCol;
varying vec4 vW0;
varying vec4 vW1;
varying vec3 vMisc;
void main() {
  // camera inside a closed road tube: no ground inside it (see tubeCutUniforms in render/shaderlib.js)
  if (uTubeCutW.x > 0.0 && vWorldPos.y < uTubeCutW.y) {
    vec2 td = uTubeCut.zw - uTubeCut.xy;
    float tl = max(length(td), 1.0);
    vec2 tr = vWorldPos.xz - uTubeCut.xy;
    float ta = dot(tr, td) / tl;
    if (ta > 0.0 && ta < tl && abs(tr.x * td.y - tr.y * td.x) / tl < uTubeCutW.x) discard;
  }
  // albedo: basemap tile, or land-class colour where there is none / where alpine rock and snow take over
  vec3 base = mix(vCol.rgb, texture2D(uMap, vUv).rgb, uUseMap * (1.0 - vCol.a));
  // distant forest canopy hull (with the night grade of the tree shaders: trees.js NIGHT_FOLIAGE)
  base = mix(base, base * vec3(0.6, 0.76, 0.62) * mix(vec3(1.0), vec3(0.46, 0.52, 0.74), uNight), vMisc.z);
  // North Shore / mountain slopes: the basemap reads as pale sage there; deepen it towards dark conifer green
  // with altitude (basemap texels only, not the alpine rock / snow land-class colour; bright texels spared)
  float conifer = smoothstep(90.0, 450.0, vWorldPos.y) * (1.0 - vCol.a) * (1.0 - smoothstep(0.45, 0.7, dot(base, vec3(0.333))));
  base = mix(base, base * vec3(0.56, 0.74, 0.6), conifer);
  // tiling detail (4 m and 32 m), greyscale around 0.5, weighted per land class
  float dist = length(vWorldPos - cameraPosition);
  float fNear = 1.0 - smoothstep(30.0, 110.0, dist);
  float fFar = 1.0 - smoothstep(140.0, 330.0, dist);
  float pad = (1.0 - dot(vW0 + vW1, vec4(1.0))) * 0.5;
  vec2 uvN = vLocal * 0.25;
  vec2 uvF = vLocal * 0.03125;
  float dN = dot(vW0, texture2D(uDetA, uvN)) + dot(vW1, texture2D(uDetB, uvN)) + pad;
  // (concrete is left out of the 32 m layer: its slab joints read as a giant grid at that scale)
  float dF = dot(vW0, texture2D(uDetA, uvF)) + dot(vW1.xyw, texture2D(uDetB, uvF).xyw) + vW1.z * 0.5 + pad;
  base *= mix(1.0, dN * 2.0, fNear) * mix(1.0, dF * 2.0, fFar * 0.6);
  // macro variation on grass, forest and rock (meadow tone, forest clumps, crags) out to a few km;
  // patterned classes (farm rows, sand ripples, slabs) are left out: they would read as giant stripes
  vec2 uvM = vLocal * 0.00390625;
  float dM = dot(vW0.xy, texture2D(uDetA, uvM).xy) + vW1.x * texture2D(uDetB, uvM).x + (1.0 - vW0.x - vW0.y - vW1.x) * 0.5;
  base *= mix(1.0, dM * 2.0, 0.55 * smoothstep(150.0, 500.0, dist) * (1.0 - smoothstep(4000.0, 9000.0, dist)));
  base *= 1.0 - 0.32 * uWet;
  // shoreline: wet band within ~0.4 m of sea level, animated foam at the waterline
  float h = vWorldPos.y;
  float nearSea = min(vMisc.y * 2.5, 1.0);
  float shore = nearSea * (1.0 - smoothstep(0.3, 1.1, abs(h - 0.2)));
  base = mix(base, base * vec3(0.5, 0.52, 0.56), shore);
  vec3 c = base * vLight;
  float swash = 0.3 + 0.1 * sin(uTime * 0.9 + (vLocal.x + vLocal.y) * 0.05);
  // The band is never narrower than ~1.3 pixels (it gets dimmer instead), and the foam patches only
  // modulate it up close: a far shore is a soft continuous line, not a dashed outline.
  float band = max(swash, fwidth(h) * 1.3);
  float foam = nearSea * (1.0 - smoothstep(0.03, band, abs(h - 0.04))) * min(1.0, 1.5 * swash / band);
  float patchy = smoothstep(0.3, 0.62, texture2D(uRipple, vLocal * 0.125 + uTime * vec2(0.02, 0.013)).r);
  foam *= mix(0.45 + 0.55 * patchy, 0.72, smoothstep(40.0, 160.0, dist));
  c = mix(c, vec3(0.9, 0.93, 0.95) * (vLight * 0.8 + 0.1), foam * (0.3 + 0.55 * vW0.w));   // strongest on sand
  // lakes: same animated look as the sea
  c = mix(c, vsWater(vLocal, vWorldPos, 0.7), smoothstep(0.45, 0.55, vMisc.x));
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

function dataTexture(bytes, size) {
  const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

class TerrainSystem {
  constructor(game) {
    this.game = game;
    this.name = 'terrain';
    this.ready = false;
    this.heights = null;
    this.landclass = null;
    this.canopy = null;
    this.levels = null; // LOD pyramid: levels[L] = { n, min, max, E }

    this._src = null;
    this._nodes = []; // per level: Array(n*n) of node records (created on demand)
    this._built = []; // nodes with a mesh
    this._queue = []; // nodes waiting for a mesh
    this._shown = []; // nodes drawn after the last selection
    this._shownNext = [];
    this._stamp = 0;
    this._dirty = true;
    this._boostFrames = 0;
    this._lastX = Infinity;
    this._lastZ = Infinity;
    this._lastAlt = 0;
    this._alt = 0;
    this._hasWater = false;
    this._frame = 0;
    this._group = null;
    this._indexAttrs = null;
    this._common = null;
    this._detail = null;

    // basemap
    this._mapIndex = null;
    this._mapMaxLevel = 0;
    this._tileExists = []; // per level Uint8Array(n*n)
    this._tiles = new Map(); // key -> { key, L, x, y, state, tex, bitmap, last, pinned }
    this._tileCount = 0;
    this._uploads = [];

    this._stats = { ready: false, chunks: 0, visible: 0, triangles: 0, textures: 0, pending: 0 };
    this._onTeleport = () => {
      this._boostFrames = 40;
      this._dirty = true;
    };
  }

  // ------------------------------------------------------------------------------------------
  // queries

  heightAt(x, z) {
    const H = this.heights;
    if (!H) return 0;
    let fx = (x + HALF) * INV_CELL;
    let fz = (z + HALF) * INV_CELL;
    if (!(fx > 0)) fx = 0;
    else if (fx > HN) fx = HN;
    if (!(fz > 0)) fz = 0;
    else if (fz > HN) fz = HN;
    let i = fx | 0;
    let j = fz | 0;
    if (i >= HN) i = HN - 1;
    if (j >= HN) j = HN - 1;
    fx -= i;
    fz -= j;
    const k = j * HS + i;
    const h00 = H[k];
    const h11 = H[k + HS + 1];
    let h;
    if (fx >= fz) {
      const h10 = H[k + 1];
      h = h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    } else {
      const h01 = H[k + HS];
      h = h00 + (h01 - h00) * fz + (h11 - h01) * fx;
    }
    return h * HEIGHT_SCALE + HEIGHT_OFFSET;
  }

  normalAt(x, z, out) {
    const H = this.heights;
    if (!H) {
      out.x = 0;
      out.y = 1;
      out.z = 0;
      return out;
    }
    let fx = (x + HALF) * INV_CELL;
    let fz = (z + HALF) * INV_CELL;
    if (!(fx > 0)) fx = 0;
    else if (fx > HN) fx = HN;
    if (!(fz > 0)) fz = 0;
    else if (fz > HN) fz = HN;
    let i = fx | 0;
    let j = fz | 0;
    if (i >= HN) i = HN - 1;
    if (j >= HN) j = HN - 1;
    const k = j * HS + i;
    const h00 = H[k];
    const h11 = H[k + HS + 1];
    let sx;
    let sz;
    if (fx - i >= fz - j) {
      const h10 = H[k + 1];
      sx = h10 - h00;
      sz = h11 - h10;
    } else {
      const h01 = H[k + HS];
      sx = h11 - h01;
      sz = h01 - h00;
    }
    const s = HEIGHT_SCALE * INV_CELL;
    sx *= s;
    sz *= s;
    const inv = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
    out.x = -sx * inv;
    out.y = inv;
    out.z = -sz * inv;
    return out;
  }

  landclassAt(x, z) {
    const lc = this.landclass;
    if (!lc) return 5;
    let i = ((x + HALF) * INV_CELL) | 0;
    let j = ((z + HALF) * INV_CELL) | 0;
    if (!(i > 0)) i = 0;
    else if (i >= HN) i = HN - 1;
    if (!(j > 0)) j = 0;
    else if (j >= HN) j = HN - 1;
    return lc[j * HN + i];
  }

  // ------------------------------------------------------------------------------------------
  // loading

  /** Applies SEA_SLIVERS to the height and land class grids (before anything is built from them). */
  _sinkSlivers() {
    const H = this.heights, lc = this.landclass;
    for (const [x, z, maxCells] of SEA_SLIVERS) {
      const i0 = Math.floor((x + HALF) * INV_CELL), j0 = Math.floor((z + HALF) * INV_CELL);
      if (!(i0 >= 0 && j0 >= 0 && i0 < HN && j0 < HN) || lc[j0 * HN + i0] === LC.SEA) continue;
      const cells = [j0 * HN + i0];
      const seen = new Set(cells);
      let bed = 65535; // lowest height sample of the sea cells around the component
      for (let n = 0; n < cells.length && cells.length <= maxCells; n++) {
        const i = cells[n] % HN, j = (cells[n] - i) / HN;
        for (let d = 0; d < 4; d++) {
          const a = i + NEIGHBOUR_DI[d], b = j + NEIGHBOUR_DJ[d];
          if (a < 0 || b < 0 || a >= HN || b >= HN) continue;
          const k = b * HN + a;
          if (lc[k] === LC.SEA) {
            const s = b * HS + a;
            bed = Math.min(bed, H[s], H[s + 1], H[s + HS], H[s + HS + 1]);
          } else if (!seen.has(k)) {
            seen.add(k);
            cells.push(k);
          }
        }
      }
      if (cells.length > maxCells || !(bed * HEIGHT_SCALE + HEIGHT_OFFSET < SLIVER_BED_MAX)) continue;
      for (const k of cells) {
        const i = k % HN, s = ((k - i) / HN) * HS + i;
        lc[k] = LC.SEA;
        H[s] = H[s + 1] = H[s + HS] = H[s + HS + 1] = bed;
      }
    }
  }

  async init(game) {
    game.world.terrain = this;
    const dir = game.params.get('terrainData');
    const url = (name) => (dir ? dir + name : dataUrl('terrain/' + name));
    const optionalBin = (name) => fetchBin(url(name)).catch(() => null);

    game.events.emit('loadProgress', { label: 'Loading terrain…', frac: 0.1 });
    const [hBuf, lcBuf, canopyBuf, mapIndex] = await Promise.all([
      fetchBin(url('height.bin')).catch((err) => {
        console.error('[terrain] height.bin unavailable, the world stays flat:', err.message);
        return null;
      }),
      optionalBin('landclass.bin'),
      optionalBin('canopy.bin'),
      // a ?terrainData= fixture has no matching basemap: it is coloured from its land classes
      dir ? null : fetchJSONOptional(dataUrl('map/index.json')),
    ]);
    if (!hBuf || hBuf.byteLength < HS * HS * 2) {
      if (hBuf) console.error(`[terrain] height.bin has ${hBuf.byteLength} bytes, expected ${HS * HS * 2}`);
      return;
    }
    try {
      // raw or 'VHG2' byte-plane layout (meta.json heightFormat 2), decoded in slices between tasks
      this.heights = await decodeHeightsAsync(hBuf, HS, yieldTask);
    } catch (err) {
      console.error('[terrain] height.bin could not be decoded, the world stays flat:', err.message);
      return;
    }
    if (lcBuf && lcBuf.byteLength >= HN * HN) {
      this.landclass = new Uint8Array(lcBuf, 0, HN * HN);
    } else {
      console.warn('[terrain] landclass.bin missing: deriving rough land classes from heights');
      this.landclass = new Uint8Array(HN * HN);
      for (let row = 0; row < HN; row += 256) {
        synthLandclass(this.heights, this.landclass, row, row + 256);
        await yieldTask();
      }
    }
    if (canopyBuf && canopyBuf.byteLength >= HN * HN) this.canopy = new Uint8Array(canopyBuf, 0, HN * HN);
    this._sinkSlivers();
    this.ready = true; // physics can query from here on

    // LOD pyramid (min / max / error per node), spread over several tasks
    game.events.emit('loadProgress', { label: 'Shaping terrain…', frac: 0.5 });
    const it = pyramidSteps(this.heights);
    let step = it.next();
    let t0 = performance.now();
    while (!step.done) {
      if (performance.now() - t0 > 12) {
        await yieldTask();
        t0 = performance.now();
      }
      step = it.next();
    }
    this.levels = step.value;

    this._src = { heights: this.heights, landclass: this.landclass, canopy: this.canopy };
    this._setupMap(mapIndex);
    this._setupRender();
    game.events.on('teleport', this._onTeleport);

    // first chunks: the four level-1 nodes right away (the world is never empty), then refine
    for (let q = 0; q < 4; q++) this._build(this._node(1, q & 1, q >> 1));
    this._boostFrames = 40;
    const tEnd = performance.now() + 1500;
    for (;;) {
      this._select();
      this._buildQueued(10);
      if (!this._queue.length && !this._dirty) break;
      if (performance.now() > tEnd) break;
      await yieldTask();
    }
    // have at least the whole-world basemap tile before the first frame is judged
    const root = this._tiles.get(0);
    if (root && root.promise) await Promise.race([root.promise, new Promise((r) => setTimeout(r, 2500))]);
    this._processUploads(4);
    this._select();
  }

  _setupMap(index) {
    if (!index || !index.tiles) {
      if (!this.game.params.get('terrainData')) console.warn('[terrain] data/map/index.json missing: ground coloured from land classes');
      return;
    }
    this._mapIndex = index;
    this._mapMaxLevel = Math.min(index.maxLevel ?? 6, MAX_LEVEL - 1);
    for (let L = 0; L <= this._mapMaxLevel; L++) {
      const n = 1 << L;
      const bits = new Uint8Array(n * n);
      const list = index.tiles[L] || index.tiles[String(L)] || [];
      for (let i = 0; i < list.length; i++) {
        const p = list[i].split('_');
        const x = p[0] | 0;
        const y = p[1] | 0;
        if (x >= 0 && y >= 0 && x < n && y < n) bits[y * n + x] = 1;
      }
      this._tileExists.push(bits);
    }
    // coarse tiles are tiny and make sure there is always an ancestor to show
    for (let L = 0; L <= Math.min(TEX_PINNED_LEVEL, this._mapMaxLevel); L++) {
      const n = 1 << L;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (this._tileExists[L][y * n + x]) this._requestTile(L, x, y, L);
    }
  }

  _setupRender() {
    const game = this.game;
    this._group = new THREE.Group();
    this._group.name = 'terrain';
    this._group.matrixAutoUpdate = false;
    game.scene.add(this._group);
    this._indexAttrs = buildIndexVariants().map((a) => new THREE.BufferAttribute(a, 1));
    const det = makeDetailTextures(128);
    this._detail = [dataTexture(det.a, det.size), dataTexture(det.b, det.size)];
    this._common = {
      ...sharedUniforms,
      ...tubeCutUniforms,
      uDetA: { value: this._detail[0] },
      uDetB: { value: this._detail[1] },
      uRipple: { value: getRippleTexture() },
    };
    for (let L = 0; L <= MAX_LEVEL; L++) this._nodes.push(new Array((1 << L) * (1 << L)));
  }

  // ------------------------------------------------------------------------------------------
  // quadtree

  _node(level, ix, iz) {
    const n = 1 << level;
    const list = this._nodes[level];
    let node = list[iz * n + ix];
    if (!node) {
      const size = WORLD / n;
      node = {
        level, ix, iz, size,
        x0: -HALF + ix * size,
        z0: -HALF + iz * size,
        index: iz * n + ix,
        state: ST_NONE,
        refined: false,
        mesh: null,
        material: null,
        mask: 0,
        drawn: -1,
        touch: 0,
        touchTime: 0,
        shown: 0,
        dist: 0,
        tile: null,
      };
      list[iz * n + ix] = node;
    }
    return node;
  }

  /** Effective distance from the focus to a node's footprint (camera altitude counts above ALTITUDE_FREE). */
  _dist(x0, z0, size) {
    const f = this.game.focus;
    const dx = f.x < x0 ? x0 - f.x : f.x > x0 + size ? f.x - x0 - size : 0;
    const dz = f.z < z0 ? z0 - f.z : f.z > z0 + size ? f.z - z0 - size : 0;
    return Math.sqrt(dx * dx + dz * dz + this._alt * this._alt);
  }

  /** Should node (level, ix, iz) be drawn by itself / its children rather than by its parent? */
  _want(level, ix, iz) {
    if (level <= 1) return true;
    const n = 1 << level;
    const t = iz * n + ix;
    const P = this.levels[level];
    if (this._hasWater && P.max[t] < SUBMERGED_Y) return false;
    const size = WORLD / n;
    const node = this._nodes[level][t];
    const hyst = node && node.refined ? HYSTERESIS : 1;
    const d = this._dist(-HALF + ix * size, -HALF + iz * size, size);
    if (d < FINE_RADIUS * hyst) return true;
    const dd = this._dd;
    if (d < TEX_K * size * dd * hyst) return true;
    return d < ERR_K * size * dd * hyst && P.E[t] * dd * hyst > ERR_TAU * d;
  }

  /** Queue wanted descendants of a node whose own mesh is not ready yet, so they build in one go. */
  _prefetch(node) {
    if (node.state === ST_NONE) this._enqueue(node);
    node.touch = this._stamp;
    node.touchTime = this._now;
    if (node.level >= MAX_LEVEL) return;
    for (let q = 0; q < 4; q++) {
      const cx = node.ix * 2 + (q & 1);
      const cz = node.iz * 2 + (q >> 1);
      if (this._want(node.level + 1, cx, cz)) this._prefetch(this._node(node.level + 1, cx, cz));
    }
  }

  _visit(node) {
    node.touch = this._stamp;
    node.touchTime = this._now;
    node.dist = this._dist(node.x0, node.z0, node.size);
    let mask = 15;
    if (node.level < MAX_LEVEL) {
      mask = 0;
      const cl = node.level + 1;
      const cn = 1 << cl;
      const cmax = this.levels[cl].max;
      for (let q = 0; q < 4; q++) {
        const cx = node.ix * 2 + (q & 1);
        const cz = node.iz * 2 + (q >> 1);
        if (this._want(cl, cx, cz)) {
          const child = this._node(cl, cx, cz);
          child.refined = true;
          if (child.state === ST_READY) {
            this._visit(child);
            continue;
          }
          this._prefetch(child);
        } else {
          const child = this._nodes[cl][cz * cn + cx];
          if (child) child.refined = false;
        }
        if (!(this._hasWater && cmax[cz * cn + cx] < SUBMERGED_Y)) mask |= 1 << q;
      }
    }
    node.mask = mask;
    if (mask) {
      node.shown = this._stamp;
      this._shownNext.push(node);
    }
  }

  _select() {
    const game = this.game;
    const f = game.focus;
    this._stamp++;
    this._now = game.time.now;
    this._dirty = false;
    this._dd = Math.min(1.5, Math.max(0.5, Number(game.settings?.get('drawDistance')) || 1));
    this._hasWater = !!game.systems.water;
    this._alt = Math.max(0, f.y - this.heightAt(f.x, f.z) - ALTITUDE_FREE);
    this._lastX = f.x;
    this._lastZ = f.z;
    this._lastAlt = this._alt;

    const next = this._shownNext;
    next.length = 0;
    for (let q = 0; q < 4; q++) {
      const root = this._nodes[1][q];
      if (root && root.state === ST_READY) this._visit(root);
    }
    // hide what is no longer drawn, then apply masks + textures
    const prev = this._shown;
    for (let i = 0; i < prev.length; i++) {
      const node = prev[i];
      if (node.shown !== this._stamp) {
        node.mask = 0;
        this._apply(node);
      }
    }
    // nearest first: when the texture cache is full the far chunks are the ones that keep an ancestor tile
    next.sort(byDist);
    let tris = 0;
    for (let i = 0; i < next.length; i++) {
      const node = next[i];
      this._apply(node);
      this._assignTexture(node);
      tris += this._indexAttrs[node.mask].count / 3;
    }
    this._shown = next;
    this._shownNext = prev;
    const s = this._stats;
    s.ready = this.ready;
    s.chunks = this._built.length;
    s.visible = next.length;
    s.triangles = tris;
    s.textures = this._tileCount;
    s.pending = this._queue.length;
  }

  _apply(node) {
    if (!node.mesh || node.drawn === node.mask) return;
    node.drawn = node.mask;
    node.mesh.visible = node.mask !== 0;
    if (node.mask) node.mesh.geometry.setIndex(this._indexAttrs[node.mask]);
  }

  // ------------------------------------------------------------------------------------------
  // chunk meshes

  _enqueue(node) {
    node.state = ST_QUEUED;
    this._queue.push(node);
  }

  _buildQueued(budgetMs) {
    const q = this._queue;
    if (!q.length) return;
    const t0 = performance.now();
    do {
      // coarse levels first (a child is only usable once its parent exists), then nearest
      let best = -1;
      let bestScore = Infinity;
      for (let i = 0; i < q.length; i++) {
        const node = q[i];
        const score = node.level * 1e7 + this._dist(node.x0, node.z0, node.size);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      const node = q[best];
      q[best] = q[q.length - 1];
      q.pop();
      if (node.touch < this._stamp - 1) {
        node.state = ST_NONE; // no longer wanted
        continue;
      }
      this._build(node);
    } while (q.length && performance.now() - t0 < budgetMs);
  }

  _build(node) {
    const d = buildTerrainChunk(this._src, node.level, node.ix, node.iz);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3, true));
    geo.setAttribute('aColor', new THREE.BufferAttribute(d.color, 4, true));
    geo.setAttribute('aW0', new THREE.BufferAttribute(d.w0, 4, true));
    geo.setAttribute('aW1', new THREE.BufferAttribute(d.w1, 4, true));
    geo.setAttribute('aMisc', new THREE.BufferAttribute(d.misc, 4, true));
    geo.setIndex(this._indexAttrs[15]);
    const half = node.size / 2;
    const top = d.maxY + (this.canopy ? CANOPY_MAX_M : 0); // room for the forest hull
    const cy = (d.minY + top) / 2;
    const hy = (top - d.minY) / 2;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(half, cy, half), Math.sqrt(2 * half * half + hy * hy));
    geo.boundingBox = new THREE.Box3(
      new THREE.Vector3(0, d.minY - d.skirt, 0),
      new THREE.Vector3(node.size, top, node.size),
    );
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this._common,
        uMap: { value: null },
        uUv: { value: new THREE.Vector4(1 / node.size, 1 / node.size, 0, 0) },
        uUseMap: { value: 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.position.set(node.x0, 0, node.z0);
    mesh.updateMatrix();
    mesh.visible = false;
    this._group.add(mesh);
    node.mesh = mesh;
    node.material = material;
    node.state = ST_READY;
    node.drawn = -1;
    node.mask = 0;
    node.tile = null;
    node.touch = this._stamp;
    node.touchTime = this.game.time.now;
    this._built.push(node);
    this._dirty = true;
    this.game.events.emit('blockLoaded', { layer: 'terrain', key: `${node.level}/${node.ix}_${node.iz}` });
  }

  _disposeNode(node, all = false) {
    const mesh = node.mesh;
    this._group.remove(mesh);
    if (!all) mesh.geometry.setIndex(null); // the index buffers are shared: keep them alive while streaming
    mesh.geometry.dispose();
    node.material.dispose();
    node.mesh = null;
    node.material = null;
    node.state = ST_NONE;
    node.refined = false;
    node.mask = 0;
    node.tile = null;
    this.game.events.emit('blockUnloaded', { layer: 'terrain', key: `${node.level}/${node.ix}_${node.iz}` });
  }

  _evictChunks() {
    const built = this._built;
    if (built.length <= KEEP_CHUNKS) return;
    const now = this.game.time.now;
    let w = 0;
    for (let i = 0; i < built.length; i++) {
      const node = built[i];
      if (node.level > 1 && node.touch !== this._stamp && now - node.touchTime > KEEP_SECONDS) this._disposeNode(node);
      else built[w++] = node;
    }
    built.length = w;
  }

  // ------------------------------------------------------------------------------------------
  // basemap tiles

  _tileKey(L, x, y) {
    return (L << 16) | (y << 8) | x;
  }

  _requestTile(L, x, y, priority) {
    const key = this._tileKey(L, x, y);
    const tile = {
      key, L, x, y, state: ST_QUEUED, tex: null, bitmap: null, promise: null,
      last: this._stamp, dist: typeof priority === 'number' ? priority : 0, pinned: L <= TEX_PINNED_LEVEL,
    };
    this._tiles.set(key, tile);
    this._tileCount++;
    tile.promise = netQueue
      .add(
        () => fetchImageBitmap(dataUrl(`map/${L}/${x}_${y}.webp`)),
        () => tile.dist,
        () => tile.pinned || tile.last >= this._stamp - 2,
      )
      .then((bitmap) => {
        tile.bitmap = bitmap;
        this._uploads.push(tile);
      })
      .catch((err) => {
        if (err && err.cancelled) {
          this._tiles.delete(key); // may be requested again later
          this._tileCount--;
        } else {
          tile.state = ST_NONE; // failed: remember, do not retry, ancestors keep showing
          console.warn(`[terrain] basemap tile ${L}/${x}_${y} failed: ${err && err.message}`);
        }
      });
    return tile;
  }

  _processUploads(max) {
    const up = this._uploads;
    for (let n = 0; n < max && up.length; n++) {
      const tile = up.shift();
      const tex = new THREE.Texture(tile.bitmap);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = ANISOTROPY;
      tex.flipY = false; // image row 0 = north edge = v 0
      tex.needsUpdate = true;
      this.game.renderer.initTexture(tex);
      tile.bitmap.close?.();
      tile.bitmap = null;
      tile.tex = tex;
      tile.state = ST_READY;
      this._dirty = true;
    }
  }

  /** True when one more tile may be requested; drops the stalest (then farthest) unused tile if the cache is full. */
  _makeRoom() {
    if (this._tileCount < TEX_CAP) return true;
    let victim = null;
    for (const tile of this._tiles.values()) {
      if (tile.pinned || tile.state !== ST_READY || tile.last === this._stamp) continue;
      if (!victim || tile.last < victim.last || (tile.last === victim.last && tile.dist > victim.dist)) victim = tile;
    }
    if (!victim) return false;
    victim.tex.dispose();
    this._tiles.delete(victim.key);
    this._tileCount--;
    return true;
  }

  /**
   * Point the node's material at the best loaded basemap tile and request the ideal one.
   * Ideal = the finest existing tile at the pyramid level that suits the node's distance (never finer
   * than the node itself); until it is loaded the nearest loaded ancestor is shown.
   */
  _assignTexture(node) {
    const mat = node.material;
    if (!mat) return;
    let found = null;
    if (this._mapIndex) {
      const d = node.dist > 1 ? node.dist : 1;
      let L = Math.min(node.level, this._mapMaxLevel, Math.floor(Math.log2((TEX_K * this._dd * WORLD) / d)));
      if (d < FINE_RADIUS) L = Math.min(node.level, this._mapMaxLevel);
      if (L < 0) L = 0;
      let x = node.ix >> (node.level - L);
      let y = node.iz >> (node.level - L);
      let requested = false;
      for (; L >= 0; L--, x >>= 1, y >>= 1) {
        if (!this._tileExists[L][(y << L) + x]) continue;
        let tile = this._tiles.get(this._tileKey(L, x, y));
        if (!tile && !requested && this._makeRoom()) tile = this._requestTile(L, x, y, d);
        requested = true; // only the finest existing tile is fetched; ancestors are shown if already loaded
        if (tile) {
          if (tile.last !== this._stamp || d < tile.dist) tile.dist = d;
          tile.last = this._stamp;
          if (tile.state === ST_READY) {
            found = tile;
            break;
          }
        }
      }
    }
    if (found === node.tile && (found || mat.uniforms.uUseMap.value === 0)) return;
    node.tile = found;
    const u = mat.uniforms;
    if (!found) {
      u.uMap.value = null;
      u.uUseMap.value = 0;
      return;
    }
    const ts = WORLD / (1 << found.L);
    u.uMap.value = found.tex;
    u.uUseMap.value = 1;
    u.uUv.value.set(1 / ts, 1 / ts, (node.x0 - (-HALF + found.x * ts)) / ts, (node.z0 - (-HALF + found.y * ts)) / ts);
  }

  // ------------------------------------------------------------------------------------------
  // per frame

  update() {
    if (!this._group) return;
    this._frame++;
    const f = this.game.focus;
    const alt = Math.max(0, f.y - this.heightAt(f.x, f.z) - ALTITUDE_FREE);
    const moved = Math.abs(f.x - this._lastX) + Math.abs(f.z - this._lastZ) > 12 || Math.abs(alt - this._lastAlt) > 25;
    if (this._uploads.length) this._processUploads(UPLOADS_PER_FRAME);
    if (moved || this._dirty || this._frame % 30 === 0) this._select();
    if (this._queue.length) {
      this._buildQueued(this._boostFrames > 0 ? BUILD_BUDGET_BOOST_MS : BUILD_BUDGET_MS);
    }
    if (this._boostFrames > 0) this._boostFrames--;
    if (this._frame % 20 === 7) this._evictChunks();
  }

  stats() {
    return this._stats;
  }

  dispose() {
    if (!this._group) return;
    this.game.events.off?.('teleport', this._onTeleport);
    for (const node of this._built) this._disposeNode(node, true); // also frees the shared index buffers
    this._built.length = 0;
    this._queue.length = 0;
    this._shown.length = 0;
    for (const tile of this._tiles.values()) tile.tex?.dispose();
    this._tiles.clear();
    this._tileCount = 0;
    for (const t of this._detail) t.dispose();
    this.game.scene.remove(this._group);
    this._group = null;
    if (this.game.world.terrain === this) this.game.world.terrain = null;
  }
}

export function create(game) {
  return new TerrainSystem(game);
}
