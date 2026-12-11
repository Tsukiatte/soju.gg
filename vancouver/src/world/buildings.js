// Buildings: streaming, rendering and collision of the VBLD data (ARCHITECTURE 2.3, 3.2, 3.6, 5).
// Details and tuning notes: docs/contracts/buildings.md.
//
// Three disjoint visibility classes, no LOD swapping:
//   minor  (houses, garages)    one mesh per 512 m tile     within MINOR_RANGE * drawDistance
//   major  (everything < 35 m)  one mesh per 2048 m block   within MAJOR_RANGE * drawDistance
//   towers (>= 35 m)            one mesh per 4x4 blocks     always loaded
// Minor and major meshes dither out over the last stretch of their range (RANGE_FADE variants of the
// material, horizontal distance from the camera), so whole tiles / blocks never pop at the range edge.
// Files come through loader.netQueue, are decoded + meshed in 2 module workers
// (workers/buildingWorker.js -> mesh/buildingMesh.js), base elevations are sampled from
// game.world.heightAt in small time slices, GPU uploads are bounded per frame, and groups are
// disposed with hysteresis. One ShaderMaterial + one DataArrayTexture (textures/facades.js).
//
// Public surface (system 'buildings', also game.world.buildings):
//   queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) -> count
//       appends wall segments {x1,z1,x2,z2,y0,y1} (world metres) near game.focus, reusing out[] objects
//   readyAround(x, z, r) -> boolean      every group touching the circle is meshed (r capped to ~350 m)
//   stats() -> { minor, major, towers, tris, buildings, pending, colliders }
//   groups (Map), material, texture      for debugging / tools
// URL: ?bldData=<folder>  reads data/<folder>/ instead of data/bld/ (fixtures: tools/make_test_buildings.mjs)
import * as THREE from 'three';
import { fetchBin, fetchJSONOptional, netQueue, dataUrl } from '../core/loader.js';
import { HALF, TILE, BLOCK } from '../core/config.js';
import { distToBoxXZ } from '../core/geo.js';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';
import { readDirectory } from './formats/buildings.js';
import { generateAtlas, TEX_SIZE } from './textures/facades.js';
import { generateTiles } from './textures/facadeMaterials.js';

const MINOR = 0;
const MAJOR = 1;
const TOWER = 2;
const MINOR_RANGE = 550; // m, times the drawDistance setting
const MAJOR_RANGE = 4500;
const MINOR_FADE_START = 150; // m inside the minor range where houses start to dither out ...
const MINOR_FADE_END = 40; // ... and are gone: whole 512 m tiles never pop in or out at the range edge
const MAJOR_FADE_START = 800; // the same for the 2048 m blocks of larger buildings at the edge of their range
const MAJOR_FADE_END = 120;
const MINOR_KEEP = 170; // extra metres before a loaded tile is disposed (hysteresis)
const MAJOR_KEEP = 700;
const TOWER_GROUP = 4; // tower sections are merged per 4x4 blocks (8192 m)
const WORKER_COUNT = 2;
const JOBS_PER_WORKER = 2;
const UPLOADS_PER_FRAME = 2; // while catching up (boot, teleport) ...
const UPLOAD_BACKLOG = 6; // ... i.e. with more than this many meshes waiting; otherwise one mesh per frame
const UPLOAD_BYTES_PER_FRAME = 2.5 * 1024 * 1024;
const BASE_BUDGET_MS = 1.2; // main-thread time per frame spent sampling base elevations
const SCAN_INTERVAL = 0.2; // s between streaming scans
const MIN_BASE = 0.5; // buildings over carved sea stand just above the water plane
const GRID_CELL = 32; // collision grid: GRID_N^2 cells around the focus
const GRID_N = 24;
const GRID_REBUILD_DIST = 48;
const READY_MAX = 350;
const ANISOTROPY = 4;
const SETTLED = { ready: true, empty: true, failed: true };
// SkyTrain stations are modelled by the transit system; the map data also has their halls and platform roofs
// as building footprints, which would be extruded through the station model (transit request).
const STATION_PAD = 12; // m: a footprint that contains an above-ground station point, or comes this close, is left out ...
const STATION_MAX_H = 22; // m: ... unless it is taller than a station hall (towers over a station stay)

const VERTEX = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.env}
attribute vec4 aNrm;    // xyz normal, w baked ambient occlusion
attribute vec4 aColor;  // rgb tint (0.5 = neutral), a fraction of windows lit at night
attribute vec4 aStyle;  // upper layer, ground-floor layer, seed, ground-floor height * 32 (0 = roof)
attribute vec4 aGlass;  // material mode (VBLD v2): rgb glazing colour (sRGB), a = 1; all 0 = legacy tint
varying vec4 vGlassTint; // rgb glazing colour (linear), a = material mode
varying vec3 vLight;
varying vec3 vEnv;
varying vec3 vTint;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec4 vStyle;
varying vec2 vGlass;    // x fresnel weight of the sky reflection, y lit fraction
void main() {
  vec4 lp = vec4(position, 1.0);
  vec4 wp = modelMatrix * lp;
  vWorldPos = wp.xyz;
  vec3 n = normalize(aNrm.xyz);
  vLight = vsLight(n) * aNrm.w;
  vec3 toFrag = normalize(wp.xyz - cameraPosition);
  vEnv = vsEnv(reflect(toFrag, n));
  float graze = 1.0 - abs(dot(toFrag, n));
  vGlass = vec2(0.42 + 0.3 * graze * graze, aColor.a);
  if (aGlass.a > 0.5) {               // material mode: aColor is the wall colour itself
    vTint = pow(aColor.rgb, vec3(2.2));
    vGlassTint = vec4(pow(aGlass.rgb, vec3(2.2)), 1.0);
  } else {
    vTint = aColor.rgb * (255.0 / 128.0);
    vGlassTint = vec4(0.0);
  }
  vStyle = vec4(aStyle.xyz, aStyle.w / 32.0);
  vUv = uv;
  // Depth rank per building: overlapping footprints (a podium and its tower, duplicated outlines) put two walls
  // in one plane, and at night each shows its own lit windows, so the fight is a flickering patch of light. Every
  // building slides along the view ray (same pixel, see GLSL.decal) by its own share of 0.03 % of the distance,
  // at most 2 cm (so it never crosses a detail that is honestly 5 cm in front of a wall): one of the two walls
  // now always wins, by far more than the depth buffer resolves.
  vec4 mv = modelViewMatrix * lp;
  mv.xyz *= 1.0 - fract(aStyle.z * 1.0613) * min(3.0e-4, 0.02 / max(length(mv.xyz), 1.0));
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2DArray uTex;
#ifdef RANGE_FADE
uniform vec2 uRangeFade;   // horizontal distance from the camera where this class starts / finishes dithering out
#endif
varying vec4 vGlassTint;
varying vec3 vLight;
varying vec3 vEnv;
varying vec3 vTint;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec4 vStyle;
varying vec2 vGlass;
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  #ifdef RANGE_FADE
    float fadeIn = 1.0 - smoothstep(uRangeFade.x, uRangeFade.y, distance(vWorldPos.xz, cameraPosition.xz));
    if (fadeIn < fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25))) + 0.125) discard;   // 2x2 ordered dither
  #endif
  float G = vStyle.w;                 // ground-floor height in floors; 0 on roofs
  float v = vUv.y;
  vec2 uv = vec2(vUv.x, v - G);
  vec2 gx = dFdx(vUv);
  vec2 gy = dFdy(vUv);
  float layer = vStyle.x;
  float ground = 0.0;
  if (G > 0.0 && v < G) {             // ground floor (and the wall skirt below it: clamped to the plinth rows)
    layer = vStyle.y;
    uv.y = clamp(v / G, 0.03, 0.985);
    gx.y /= G;
    gy.y /= G;
    ground = 1.0;
  }
  vec4 t = textureGrad(uTex, vec3(uv, floor(layer + 0.5)), gx, gy);
  float glass = t.a;
  vec2 cell = floor(vec2(vUv.x, v)) + vStyle.z * vec2(3.0, 7.0);
  float h1 = hash21(cell);
  float h2 = hash21(cell + 57.3);
  vec3 albedo;
  vec3 sky = vEnv;
  if (vGlassTint.a > 0.5) {
    // material mode (textures/facadeMaterials.js): tiles are painted on a key grey. Below the key the
    // wall colour is shaded, above it it runs to white, so trim and mortar stay light on dark walls.
    const float K = 0.445;            // linear value of TINT_BASE (178)
    vec3 k = t.rgb / K;
    vec3 wallC = mix(vTint * min(k, vec3(1.0)), vec3(1.0), clamp((t.rgb - K) / (1.0 - K), 0.0, 1.0));
    albedo = mix(wallC, vGlassTint.rgb * k, glass);
    float gm = max(max(vGlassTint.r, vGlassTint.g), max(vGlassTint.b, 0.02));
    sky *= mix(vec3(1.0), vGlassTint.rgb / gm, 0.8) * clamp(gm * 3.0 + 0.25, 0.3, 1.1); // tinted glazing
  } else {
    albedo = t.rgb * mix(vTint, mix(vec3(1.0), vTint, 0.6), glass);
  }
  // Per-window hashes alias into sparkle once a window is smaller than a pixel (distant towers, worst at
  // night): "far" blends every hashed quantity into its mean between 0.4 and 1.1 windows per pixel. Lit
  // windows first hand over to blocks of 4 x 4 windows (a skyline of lit storeys, not a flat glow) and
  // those fade into the mean ("far2") when a block is smaller than a pixel.
  float perPx = max(length(dFdx(vUv)), length(dFdy(vUv)));
  float far = smoothstep(0.4, 1.1, perPx);
  float far2 = smoothstep(1.7, 4.4, perPx);
  albedo *= mix(1.0, mix(0.84 + 0.3 * h2, 0.99, far), glass);     // blinds: every pane a little different
  vec3 c = albedo * vLight;
  c = mix(c, c * 0.42 + sky * 0.64, glass * vGlass.x);            // cheap sky reflection on glass
  // night: a hash of (floor, bay, seed) lights a believable share of the windows, warm or cool
  float floorMood = mix(hash21(vec2(cell.y, vStyle.z)), 0.5, far);
  float share = vGlass.y * mix(0.5, 1.5, floorMood) + ground * step(0.004, vGlass.y) * 0.3;
  float hBlock = hash21(floor(vec2(vUv.x, v) * 0.25) + vStyle.z * vec2(5.0, 11.0));
  float onFar = min(share * mix(0.25 + 1.5 * hBlock, 1.0, far2), 1.0);   // mean over blocks = share
  float on = mix(step(h1, share), onFar, far) * glass * step(0.0, v);
  vec3 lamp = mix(vec3(1.0, 0.78, 0.46), vec3(0.72, 0.86, 1.0), step(0.8, h2));
  lamp = mix(lamp, vec3(1.0, 0.92, 0.74), step(0.55, h2) * step(h2, 0.8)) * (0.45 + 0.55 * fract(h2 * 7.31));
  lamp = mix(lamp, vec3(0.684, 0.602, 0.463), far);               // mean lamp colour x mean brightness
  c += on * lamp * uNight;
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const blockCentre = (b) => -HALF + b * BLOCK + BLOCK / 2;
/**
 * Landmark "clear" regions (data/landmarks.json, optional per entry): `clear: [ [[x,z],[x,z],...] polygon |
 * [x, z, r] circle, ... ]` in world metres. Generic buildings whose outer-ring centroid lies inside are dropped by
 * the worker at decode (docs/contracts/landmarks.md). Returns the worker message regions (bbox + flat poly).
 */
function clearRegions(list) {
  const out = [];
  for (const lm of Array.isArray(list) ? list : []) {
    if (!lm || !Array.isArray(lm.clear)) continue;
    for (const c of lm.clear) {
      if (!Array.isArray(c)) continue;
      if (c.length === 3 && c.every((v) => typeof v === 'number' && Number.isFinite(v)) && c[2] > 0) {
        out.push({ minX: c[0] - c[2], minZ: c[1] - c[2], maxX: c[0] + c[2], maxZ: c[1] + c[2], poly: null, cx: c[0], cz: c[1], r: c[2] });
        continue;
      }
      const poly = [];
      for (const v of c) if (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) poly.push(v[0], v[1]);
      if (poly.length < 6) {
        console.warn(`[buildings] landmark ${lm.id}: bad clear region ignored`);
        continue;
      }
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < poly.length; i += 2) {
        minX = Math.min(minX, poly[i]); maxX = Math.max(maxX, poly[i]);
        minZ = Math.min(minZ, poly[i + 1]); maxZ = Math.max(maxZ, poly[i + 1]);
      }
      out.push({ minX, minZ, maxX, maxZ, poly, cx: 0, cz: 0, r: 0 });
    }
  }
  return out;
}

function freeArray() {
  this.array = null; // BufferAttribute.onUpload: drop the CPU copy once it is on the GPU
}

export function create(game) {
  const groups = new Map(); // key -> group
  const minorFiles = new Map(); // "bx_bz" -> { promise, bx, bz }
  const jobs = new Map(); // job id -> { g, wk }
  const queued = []; // groups waiting for a worker
  const baseQueue = []; // footprints waiting for base elevations
  const uploadQueue = []; // meshes waiting for their GPU upload slot
  const fresh = []; // meshes drawn once unculled so their upload happens in a budgeted frame
  const workers = [];
  const index = { minor: new Set(), major: new Set(), loaded: false, towers: 'none' };
  const grid = {
    x0: 0, z0: 0, cx: Infinity, cz: Infinity, count: 0, dirty: false, qid: 0,
    segs: new Float32Array(6 * 2048),
    start: new Int32Array(GRID_N * GRID_N + 1),
    cursor: new Int32Array(GRID_N * GRID_N),
    items: new Int32Array(4096),
    stamp: new Uint32Array(2048),
  };
  let baseUrl = '';
  let material = null;
  let minorMaterial = null; // same shader + RANGE_FADE: houses dither in at the edge of their range
  let majorMaterial = null; // the same for the blocks of larger buildings (towers use the plain material)
  let texture = null;
  let nextJobId = 1;
  let scanTimer = 0;
  let disposed = false;
  let lastScanX = Infinity;
  let lastScanZ = Infinity;

  // ------------------------------------------------------------------------------------------
  // groups

  function makeGroup(key, cls, minX, minZ, size) {
    const g = {
      key, cls, state: 'fetch', dead: false,
      minX, minZ, maxX: minX + size, maxZ: minZ + size,
      originX: minX + size / 2, originZ: minZ + size / 2,
      mesh: null, segs: null, segBox: null, tris: 0, buildings: 0, job: null,
    };
    groups.set(key, g);
    return g;
  }

  function fail(g, err) {
    if (g.dead) return;
    g.state = 'failed';
    console.error(`[buildings] ${g.key} failed:`, err && err.message ? err.message : err);
  }

  function enqueue(g, sections, transfer) {
    if (g.dead) return;
    if (!sections.length) {
      g.state = 'empty';
      return;
    }
    g.job = { sections, transfer };
    g.state = 'queued';
    queued.push(g);
    pump();
  }

  const focusDist = (g) => distToBoxXZ(game.focus.x, game.focus.z, g.minX, g.minZ, g.maxX, g.maxZ);

  function pump() {
    while (queued.length) {
      let wk = null;
      for (const w of workers) if (w.load < JOBS_PER_WORKER && (!wk || w.load < wk.load)) wk = w;
      if (!wk) return;
      let bi = 0;
      let bd = Infinity;
      for (let i = 0; i < queued.length; i++) {
        const d = queued[i].dead ? -1 : focusDist(queued[i]);
        if (d < bd) { bd = d; bi = i; }
      }
      const g = queued.splice(bi, 1)[0];
      if (g.dead) continue;
      const id = nextJobId++;
      jobs.set(id, { g, wk });
      wk.load++;
      g.state = 'work';
      wk.w.postMessage({ type: 'decode', id, cls: g.cls, originX: g.originX, originZ: g.originZ, sections: g.job.sections }, g.job.transfer);
      g.job = null;
    }
  }

  function onWorkerMessage(wk, m) {
    const job = jobs.get(m.id);
    if (!job) return;
    const g = job.g;
    if (m.type === 'footprints') {
      if (g.dead) {
        wk.w.postMessage({ type: 'cancel', id: m.id });
        jobs.delete(m.id);
        wk.load--;
        pump();
        return;
      }
      baseQueue.push({ id: m.id, wk, g, xz: m.xz, counts: m.counts, bases: new Float32Array(m.counts.length), i: 0, o: 0 });
      return;
    }
    jobs.delete(m.id);
    wk.load--;
    if (m.type === 'error') fail(g, m.message);
    else if (!g.dead) {
      g.state = 'upload';
      uploadQueue.push({ g, d: m });
    }
    pump();
  }

  /** Lowest terrain height under each footprint, a bounded slice per frame. */
  function processBases() {
    if (!baseQueue.length) return;
    const t0 = performance.now();
    const world = game.world;
    while (baseQueue.length) {
      const q = baseQueue[0];
      if (q.g.dead) { // unloaded while waiting: tell the worker to forget the job
        baseQueue.shift();
        q.wk.w.postMessage({ type: 'cancel', id: q.id });
        jobs.delete(q.id);
        q.wk.load--;
        pump();
        continue;
      }
      const { xz, counts, bases } = q;
      while (q.i < counts.length) {
        let lo = Infinity;
        for (let k = counts[q.i]; k > 0; k--, q.o += 2) {
          const h = world.heightAt(xz[q.o], xz[q.o + 1]);
          if (h < lo) lo = h;
        }
        bases[q.i++] = lo === Infinity ? 0 : Math.max(lo, MIN_BASE);
        if ((q.i & 31) === 0 && performance.now() - t0 > BASE_BUDGET_MS) return;
      }
      baseQueue.shift();
      q.wk.w.postMessage({ type: 'mesh', id: q.id, bases }, [bases.buffer]);
    }
  }

  function attach(g, d) {
    g.tris = d.triangles;
    g.buildings = d.buildings;
    if (d.failed) console.warn(`[buildings] ${g.key}: ${d.failed} building(s) could not be meshed`);
    if (d.segs.length) {
      g.segs = d.segs;
      g.segBox = d.segBox;
      markGridDirty(g);
    }
    if (!d.vertexCount) {
      g.state = 'empty';
      return 0;
    }
    const geo = new THREE.BufferGeometry();
    const index = d.vertexCount < 65536 ? new Uint16Array(d.index) : d.index;
    const attrs = [
      ['position', new THREE.BufferAttribute(d.position, 3)],
      ['uv', new THREE.BufferAttribute(d.uv, 2)],
      ['aNrm', new THREE.BufferAttribute(d.nrm, 4, true)],
      ['aColor', new THREE.BufferAttribute(d.color, 4, true)],
      ['aStyle', new THREE.BufferAttribute(d.style, 4, false)],
      // always present: an unbound attribute reads (0, 0, 0, 1), which would switch material mode on
      ['aGlass', new THREE.BufferAttribute(d.glass || new Uint8Array(d.vertexCount * 4), 4, true)],
    ];
    let bytes = index.byteLength;
    for (const [name, a] of attrs) {
      bytes += a.array.byteLength;
      a.onUpload(freeArray);
      geo.setAttribute(name, a);
    }
    const ia = new THREE.BufferAttribute(index, 1);
    ia.onUpload(freeArray);
    geo.setIndex(ia);
    const mn = d.bounds.min;
    const mx = d.bounds.max;
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(mn[0], mn[1], mn[2]), new THREE.Vector3(mx[0], mx[1], mx[2]));
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2),
      Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2,
    );
    const mesh = new THREE.Mesh(geo, g.cls === MINOR ? minorMaterial : g.cls === MAJOR ? majorMaterial : material);
    mesh.name = 'bld ' + g.key;
    mesh.position.set(g.originX, 0, g.originZ);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    mesh.frustumCulled = false; // drawn once regardless of the view so the upload lands in this frame's budget
    fresh.push(mesh);
    game.scene.add(mesh);
    g.mesh = mesh;
    g.state = 'ready';
    game.events.emit('blockLoaded', { layer: 'buildings', key: g.key });
    return bytes;
  }

  function processUploads() {
    for (let i = 0; i < fresh.length; i++) fresh[i].frustumCulled = true;
    fresh.length = 0;
    let bytes = 0;
    let n = 0;
    // one mesh per frame while driving: attach + upload of two major blocks in one frame was a 20-30 ms frame
    const max = uploadQueue.length > UPLOAD_BACKLOG ? UPLOADS_PER_FRAME : 1;
    while (uploadQueue.length && n < max && bytes < UPLOAD_BYTES_PER_FRAME) {
      const { g, d } = uploadQueue.shift();
      if (g.dead) continue;
      bytes += attach(g, d);
      n++;
    }
  }

  function unload(g) {
    g.dead = true;
    groups.delete(g.key);
    if (g.mesh) {
      game.scene.remove(g.mesh);
      g.mesh.geometry.dispose();
      g.mesh = null;
      game.events.emit('blockUnloaded', { layer: 'buildings', key: g.key });
    }
    if (g.segs) markGridDirty(g);
    g.segs = null;
    g.job = null;
  }

  // ------------------------------------------------------------------------------------------
  // streaming

  function queueFetch(url, g) {
    return netQueue.add(() => fetchBin(url), () => focusDist(g), () => !g.dead && !disposed);
  }

  function minorFile(bx, bz, g) {
    const key = bx + '_' + bz;
    let f = minorFiles.get(key);
    if (!f) {
      f = { bx, bz, promise: null };
      f.promise = queueFetch(`${baseUrl}minor/${key}.bin`, g).then(
        (buf) => ({ buf, dir: readDirectory(buf) }),
        (err) => {
          minorFiles.delete(key); // cancelled or failed: a later tile may retry
          throw err;
        },
      );
      minorFiles.set(key, f);
    }
    return f.promise;
  }

  function wantMinor(tx, tz) {
    const key = `m:${tx}_${tz}`;
    if (groups.has(key)) return;
    const g = makeGroup(key, MINOR, -HALF + tx * TILE, -HALF + tz * TILE, TILE);
    minorFile(tx >> 2, tz >> 2, g).then(
      ({ buf, dir }) => {
        const sections = [];
        const transfer = [];
        for (const s of dir.sections) {
          if (s.tileX !== (tx & 3) || s.tileZ !== (tz & 3) || !s.count) continue;
          const part = buf.slice(s.offset, s.offset + s.byteLength);
          sections.push({ buf: part, offset: 0, count: s.count, cx: blockCentre(s.bx), cz: blockCentre(s.bz), version: dir.version });
          transfer.push(part);
        }
        enqueue(g, sections, transfer);
      },
      (err) => {
        if (!err || !err.cancelled) fail(g, err);
      },
    );
  }

  function wantMajor(bx, bz) {
    const key = `M:${bx}_${bz}`;
    if (groups.has(key)) return;
    const g = makeGroup(key, MAJOR, -HALF + bx * BLOCK, -HALF + bz * BLOCK, BLOCK);
    queueFetch(`${baseUrl}major/${bx}_${bz}.bin`, g).then(
      (buf) => {
        const dir = readDirectory(buf);
        const sections = dir.sections.filter((s) => s.count)
          .map((s) => ({ buf, offset: s.offset, count: s.count, cx: blockCentre(s.bx), cz: blockCentre(s.bz), version: dir.version }));
        enqueue(g, sections, [buf]);
      },
      (err) => {
        if (!err || !err.cancelled) fail(g, err);
      },
    );
  }

  async function loadTowers() {
    index.towers = 'loading';
    try {
      const buf = await netQueue.add(() => fetchBin(baseUrl + 'towers.bin'), -1);
      if (disposed) return;
      const bySuper = new Map();
      const span = TOWER_GROUP * BLOCK;
      const dir = readDirectory(buf);
      for (const s of dir.sections) {
        if (!s.count) continue;
        const sx = Math.floor(s.bx / TOWER_GROUP);
        const sz = Math.floor(s.bz / TOWER_GROUP);
        const key = `T:${sx}_${sz}`;
        let e = bySuper.get(key);
        if (!e) bySuper.set(key, (e = { g: makeGroup(key, TOWER, -HALF + sx * span, -HALF + sz * span, span), sections: [], transfer: [] }));
        const part = buf.slice(s.offset, s.offset + s.byteLength);
        e.sections.push({ buf: part, offset: 0, count: s.count, cx: blockCentre(s.bx), cz: blockCentre(s.bz), version: dir.version });
        e.transfer.push(part);
      }
      for (const e of bySuper.values()) enqueue(e.g, e.sections, e.transfer);
      index.towers = 'loaded';
    } catch (err) {
      index.towers = 'failed';
      console.warn('[buildings] towers.bin unavailable:', err && err.message);
    }
  }

  const drawDistance = () => {
    const v = Number(game.settings?.get('drawDistance'));
    return v > 0 ? Math.min(1.5, Math.max(0.5, v)) : 1;
  };

  function scan() {
    if (!index.loaded) return;
    const fx = game.focus.x;
    const fz = game.focus.z;
    lastScanX = fx;
    lastScanZ = fz;
    const dd = drawDistance();
    const rMinor = MINOR_RANGE * dd;
    const rMajor = MAJOR_RANGE * dd;
    minorMaterial?.uniforms.uRangeFade.value.set(rMinor - MINOR_FADE_START, rMinor - MINOR_FADE_END);
    majorMaterial?.uniforms.uRangeFade.value.set(rMajor - MAJOR_FADE_START, rMajor - MAJOR_FADE_END);
    if (index.minor.size) {
      const tx0 = Math.floor((fx - rMinor + HALF) / TILE);
      const tx1 = Math.floor((fx + rMinor + HALF) / TILE);
      const tz0 = Math.floor((fz - rMinor + HALF) / TILE);
      const tz1 = Math.floor((fz + rMinor + HALF) / TILE);
      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (!index.minor.has((tx >> 2) + '_' + (tz >> 2))) continue;
          const x = -HALF + tx * TILE;
          const z = -HALF + tz * TILE;
          if (distToBoxXZ(fx, fz, x, z, x + TILE, z + TILE) <= rMinor) wantMinor(tx, tz);
        }
      }
    }
    if (index.major.size) {
      const bx0 = Math.floor((fx - rMajor + HALF) / BLOCK);
      const bx1 = Math.floor((fx + rMajor + HALF) / BLOCK);
      const bz0 = Math.floor((fz - rMajor + HALF) / BLOCK);
      const bz1 = Math.floor((fz + rMajor + HALF) / BLOCK);
      for (let bz = bz0; bz <= bz1; bz++) {
        for (let bx = bx0; bx <= bx1; bx++) {
          if (!index.major.has(bx + '_' + bz)) continue;
          const x = -HALF + bx * BLOCK;
          const z = -HALF + bz * BLOCK;
          if (distToBoxXZ(fx, fz, x, z, x + BLOCK, z + BLOCK) <= rMajor) wantMajor(bx, bz);
        }
      }
    }
    for (const g of groups.values()) {
      if (g.cls === TOWER) continue;
      const range = g.cls === MINOR ? rMinor : rMajor;
      const d = focusDist(g);
      if (d > range + (g.cls === MINOR ? MINOR_KEEP : MAJOR_KEEP)) {
        unload(g); // deleting the current entry during Map iteration is safe
        continue;
      }
      // a kept (hysteresis) mesh outside its range is dithered away completely by RANGE_FADE: skip the draw
      if (g.mesh) g.mesh.visible = d <= range;
    }
    for (const [key, f] of minorFiles) {
      const x = -HALF + f.bx * BLOCK;
      const z = -HALF + f.bz * BLOCK;
      if (distToBoxXZ(fx, fz, x, z, x + BLOCK, z + BLOCK) > rMinor + MINOR_KEEP + TILE) minorFiles.delete(key);
    }
  }

  // ------------------------------------------------------------------------------------------
  // collision grid

  function markGridDirty(g) {
    const b = g.segBox;
    const size = GRID_N * GRID_CELL;
    if (!b || !(b[0] > grid.x0 + size || b[2] < grid.x0 || b[1] > grid.z0 + size || b[3] < grid.z0)) grid.dirty = true;
  }

  function cellRange(a, b, origin) {
    // packs lo | hi << 8 of the clamped cell span covering [min(a,b), max(a,b)]
    let lo = Math.floor(((a < b ? a : b) - origin) / GRID_CELL);
    let hi = Math.floor(((a < b ? b : a) - origin) / GRID_CELL);
    if (lo < 0) lo = 0;
    if (hi > GRID_N - 1) hi = GRID_N - 1;
    return lo | (hi << 8);
  }

  function rebuildGrid(fx, fz) {
    const size = GRID_N * GRID_CELL;
    const x0 = Math.floor((fx - size / 2) / GRID_CELL) * GRID_CELL;
    const z0 = Math.floor((fz - size / 2) / GRID_CELL) * GRID_CELL;
    const x1 = x0 + size;
    const z1 = z0 + size;
    grid.x0 = x0;
    grid.z0 = z0;
    grid.cx = fx;
    grid.cz = fz;
    grid.dirty = false;
    const start = grid.start;
    start.fill(0);
    let count = 0;
    let out = grid.segs;
    for (const g of groups.values()) {
      const s = g.segs;
      const b = g.segBox;
      if (!s || b[0] > x1 || b[2] < x0 || b[1] > z1 || b[3] < z0) continue;
      for (let i = 0; i < s.length; i += 6) {
        const ax = s[i], az = s[i + 1], bx = s[i + 2], bz = s[i + 3];
        if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (az < z0 && bz < z0) || (az > z1 && bz > z1)) continue;
        if (count * 6 + 6 > out.length) {
          const n = new Float32Array(out.length * 2);
          n.set(out);
          out = grid.segs = n;
        }
        const o = count * 6;
        out[o] = ax; out[o + 1] = az; out[o + 2] = bx; out[o + 3] = bz; out[o + 4] = s[i + 4]; out[o + 5] = s[i + 5];
        const rx = cellRange(ax, bx, x0), rz = cellRange(az, bz, z0);
        for (let cz = rz & 255; cz <= rz >> 8; cz++) for (let cx = rx & 255; cx <= rx >> 8; cx++) start[cz * GRID_N + cx + 1]++;
        count++;
      }
    }
    const cells = GRID_N * GRID_N;
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    if (start[cells] > grid.items.length) grid.items = new Int32Array(start[cells] * 2);
    if (count > grid.stamp.length) grid.stamp = new Uint32Array(count * 2);
    const cursor = grid.cursor;
    cursor.set(start.subarray(0, cells));
    const items = grid.items;
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      const rx = cellRange(out[o], out[o + 2], x0), rz = cellRange(out[o + 1], out[o + 3], z0);
      for (let cz = rz & 255; cz <= rz >> 8; cz++) for (let cx = rx & 255; cx <= rx >> 8; cx++) items[cursor[cz * GRID_N + cx]++] = i;
    }
    grid.count = count;
  }

  function queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) {
    if (!grid.count) return count;
    let cx0 = Math.floor((minX - grid.x0) / GRID_CELL);
    let cx1 = Math.floor((maxX - grid.x0) / GRID_CELL);
    let cz0 = Math.floor((minZ - grid.z0) / GRID_CELL);
    let cz1 = Math.floor((maxZ - grid.z0) / GRID_CELL);
    if (cx1 < 0 || cz1 < 0 || cx0 >= GRID_N || cz0 >= GRID_N) return count;
    if (cx0 < 0) cx0 = 0;
    if (cz0 < 0) cz0 = 0;
    if (cx1 >= GRID_N) cx1 = GRID_N - 1;
    if (cz1 >= GRID_N) cz1 = GRID_N - 1;
    if (grid.qid >= 0xfffffff0) {
      grid.stamp.fill(0);
      grid.qid = 0;
    }
    const qid = ++grid.qid;
    const { start, items, stamp, segs } = grid;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cz * GRID_N + cx;
        for (let k = start[c], e = start[c + 1]; k < e; k++) {
          const i = items[k];
          if (stamp[i] === qid) continue;
          stamp[i] = qid;
          const o = i * 6;
          const ax = segs[o], az = segs[o + 1], bx = segs[o + 2], bz = segs[o + 3];
          if ((ax < minX && bx < minX) || (ax > maxX && bx > maxX) || (az < minZ && bz < minZ) || (az > maxZ && bz > maxZ)) continue;
          let s = out[count];
          if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
          s.x1 = ax; s.z1 = az; s.x2 = bx; s.z2 = bz; s.y0 = segs[o + 4]; s.y1 = segs[o + 5];
          count++;
        }
      }
    }
    return count;
  }

  function readyAround(x, z, r = 200) {
    if (!index.loaded) return true; // no building data at all: nothing to wait for
    r = Math.min(r, READY_MAX, MINOR_RANGE * drawDistance() - 24);
    if (index.towers === 'loading') return false;
    for (let tz = Math.floor((z - r + HALF) / TILE); tz <= Math.floor((z + r + HALF) / TILE); tz++) {
      for (let tx = Math.floor((x - r + HALF) / TILE); tx <= Math.floor((x + r + HALF) / TILE); tx++) {
        if (!index.minor.has((tx >> 2) + '_' + (tz >> 2))) continue;
        const g = groups.get(`m:${tx}_${tz}`);
        if (!g || !SETTLED[g.state]) return false;
      }
    }
    for (let bz = Math.floor((z - r + HALF) / BLOCK); bz <= Math.floor((z + r + HALF) / BLOCK); bz++) {
      for (let bx = Math.floor((x - r + HALF) / BLOCK); bx <= Math.floor((x + r + HALF) / BLOCK); bx++) {
        if (!index.major.has(bx + '_' + bz)) continue;
        const g = groups.get(`M:${bx}_${bz}`);
        if (!g || !SETTLED[g.state]) return false;
      }
    }
    for (const g of groups.values()) {
      if (g.cls === TOWER && !SETTLED[g.state] && distToBoxXZ(x, z, g.minX, g.minZ, g.maxX, g.maxZ) <= r) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------------------------------
  // system

  const sys = {
    name: 'buildings',
    groups,
    get material() {
      return material;
    },
    get texture() {
      return texture;
    },
    queryObstacles,
    readyAround,

    async init() {
      game.world.buildings = sys;
      const folder = (game.params.get('bldData') || 'bld').replace(/[^\w-]/g, '');
      baseUrl = dataUrl(folder + '/');
      const idx = await fetchJSONOptional(baseUrl + 'index.json', null);
      if (!idx) {
        console.info(`[buildings] no data yet (data/${folder}/index.json missing): system idle`);
        return;
      }
      for (const k of idx.minor ?? []) index.minor.add(k);
      for (const k of idx.major ?? []) index.major.add(k);

      // VBLD v2 palettes (docs/contracts/bld-materials.md); index.json names the file when the data has them
      const materialTable = idx.materials ? await fetchJSONOptional(baseUrl + String(idx.materials).replace(/[^\w.-]/g, ''), null) : null;

      // atlas: the legacy layers, then the material tiles (mesh/buildingMesh.js MATERIAL_LAYER_BASE)
      const legacy = generateAtlas(TEX_SIZE);
      const tiles = generateTiles(TEX_SIZE);
      const atlas = { data: new Uint8Array(legacy.data.length + tiles.data.length), size: TEX_SIZE, layers: legacy.layers + tiles.layers };
      atlas.data.set(legacy.data, 0);
      atlas.data.set(tiles.data, legacy.data.length);
      texture = new THREE.DataArrayTexture(atlas.data, atlas.size, atlas.size, atlas.layers);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = Math.min(ANISOTROPY, game.renderer.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
      material = new THREE.ShaderMaterial({
        name: 'buildings',
        uniforms: { ...sharedUniforms, uTex: { value: texture } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      });
      const fadeMaterial = (name, range, start, end) => new THREE.ShaderMaterial({
        name,
        defines: { RANGE_FADE: 1 },
        uniforms: { ...sharedUniforms, uTex: material.uniforms.uTex, uRangeFade: { value: new THREE.Vector2(range - start, range - end) } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      });
      minorMaterial = fadeMaterial('buildings-minor', MINOR_RANGE, MINOR_FADE_START, MINOR_FADE_END);
      majorMaterial = fadeMaterial('buildings-major', MAJOR_RANGE, MAJOR_FADE_START, MAJOR_FADE_END);

      // above-ground SkyTrain stations (only when the transit system will draw them)
      const only = game.params.get('only');
      const transitOn = only ? only.split(',').includes('transit') : !(game.params.get('skip') || '').split(',').includes('transit');
      const railInfo = transitOn ? await fetchJSONOptional(dataUrl('rail.json'), null) : null;
      const stationXZ = [];
      for (const s of (railInfo && railInfo.stations) || []) {
        if (s && s.kind !== 'underground' && Number.isFinite(s.x) && Number.isFinite(s.z)) stationXZ.push(s.x, s.z);
      }

      // landmark clear regions: generic buildings under hand-made landmarks that the pipeline did not remove
      // (?lmClear=0 turns them off, for before / after comparisons)
      const clears = game.params.get('lmClear') === '0' ? [] : clearRegions(await fetchJSONOptional(dataUrl('landmarks.json'), null));

      for (let i = 0; i < WORKER_COUNT; i++) {
        const wk = { w: new Worker(new URL('./workers/buildingWorker.js', import.meta.url), { type: 'module' }), load: 0 };
        wk.w.onmessage = (e) => onWorkerMessage(wk, e.data);
        wk.w.onerror = (e) => console.error('[buildings] worker error:', e.message || e);
        if (materialTable) wk.w.postMessage({ type: 'materials', table: materialTable });
        if (stationXZ.length) wk.w.postMessage({ type: 'stations', xz: stationXZ, pad: STATION_PAD, maxHeight: STATION_MAX_H });
        if (clears.length) wk.w.postMessage({ type: 'clear', regions: clears });
        workers.push(wk);
      }
      index.loaded = true;
      if (idx.counts?.towers !== 0) loadTowers();
      scan();
    },

    update(dt) {
      if (!index.loaded) return;
      const fx = game.focus.x;
      const fz = game.focus.z;
      scanTimer += dt;
      if (scanTimer >= SCAN_INTERVAL || Math.abs(fx - lastScanX) + Math.abs(fz - lastScanZ) > 96) {
        scanTimer = 0;
        scan();
      }
      processBases();
      processUploads();
      if (grid.dirty || Math.abs(fx - grid.cx) > GRID_REBUILD_DIST || Math.abs(fz - grid.cz) > GRID_REBUILD_DIST) rebuildGrid(fx, fz);
    },

    stats() {
      const s = { minor: 0, major: 0, towers: 0, tris: 0, buildings: 0, pending: 0, colliders: grid.count };
      for (const g of groups.values()) {
        if (!SETTLED[g.state]) s.pending++;
        if (g.state !== 'ready') continue;
        if (g.cls === MINOR) s.minor++;
        else if (g.cls === MAJOR) s.major++;
        else s.towers++;
        s.tris += g.tris;
        s.buildings += g.buildings;
      }
      if (index.towers === 'loading') s.pending++;
      return s;
    },

    dispose() {
      disposed = true;
      for (const g of [...groups.values()]) unload(g);
      for (const wk of workers) wk.w.terminate();
      workers.length = 0;
      queued.length = baseQueue.length = uploadQueue.length = fresh.length = 0;
      jobs.clear();
      minorFiles.clear();
      material?.dispose();
      minorMaterial?.dispose();
      majorMaterial?.dispose();
      texture?.dispose();
      if (game.world.buildings === sys) game.world.buildings = null;
    },
  };
  return sys;
}
