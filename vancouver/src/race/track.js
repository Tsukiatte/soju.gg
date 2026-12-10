// Race-track dressing (contract C.3, details in docs/contracts/race-track.md).
// Turns the public roads of the active route into a closed street circuit: closures across every
// side-street mouth, tyre walls / barriers + chevron boards at corners, fences with sponsor
// banners, start gantry with countdown lights, grid paint, checkpoint arches and pylons, crowd.
//
// Plug-in of game.systems.race:  export create(game, race) -> plugin
//   plugin.onState(state, prev)   'intro' builds for race.route, 'idle' removes everything
//   plugin.update(dt)             builds a chunk per frame near the camera, culls, animates state
//   plugin.walls                  [{x1,z1,x2,z2,y0,y1,h,kind,side,chunk}] every barrier line (for the AI)
//   plugin.queryObstacles(...)    collider provider (registered in game.world.colliderProviders while set up)
//   plugin.build(route) / clear() manual control for tools and tests
//   plugin.ready                  true once the layout exists and every chunk in range is meshed
//   plugin.stats()                { chunks, built, visible, tris, drawCalls, pieces, walls }
//   plugin.layout                 the trackLayout result (pieces, checkpoints, start ...)
//
// Rendering: one merged mesh per ~250 m of track (built lazily when the camera comes within
// BUILD_DIST and the roads under it are loaded, so heights come from the real road surface),
// at most MAX_VISIBLE of them drawn, + one additive glow mesh + one decal mesh. One material
// each, all lit / fogged through shaderlib uniforms. Lamp, start-light, checkpoint and crowd
// state is driven by uniforms only: nothing is rebuilt during a race.
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';
import { layoutTrack, buildPath, footprints, T, DEF, CHUNK_LEN } from './trackLayout.js';
import { buildKit, paintAtlas, ATLAS_SIZE, AUX, RECT } from './trackModels.js';

const WARM_FRAMES = 4; // frames after boot in which one hidden triangle per track material is drawn (shader warm-up)
const BUILD_DIST = 520; // m from the camera / player: chunks closer than this get meshed
const CULL_DIST = 760; // m: chunk meshes further away are hidden
const MAX_VISIBLE = 9; // chunk meshes drawn at once (+ glow + decals <= 12 draw calls)
const READY_TIMEOUT = 2.5; // s a chunk waits for the buildings around it (they only veto decoration)
const ROADS_TIMEOUT = 15; // s a chunk waits for road data before it is built on terrain heights
const ROAD_OVER_TERRAIN = 0.25; // ribbons sit this far above the burned terrain (ARCHITECTURE 2.4)
const PAINT_LIFT = 0.02; // decals above the asphalt (plus polygonOffset)
const WALL_CELL = 32;
const GREEN_SECONDS = 4;

// pieces that stay vertical on slopes (everything else is aligned to the road surface)
const UPRIGHT = new Set([T.CHEVRON, T.ARROW, T.FENCE, T.BUNTING, T.FLAG, T.DIST, T.GANTRY, T.HUT, T.STAND, T.CROWD, T.TOWER, T.ARCH, T.PYLON, T.BANNER]);

// set pieces a car must not drive through: boxed with colliders when their chunk is meshed
const SOLID_SET = new Set([T.GANTRY, T.ARCH, T.PYLON, T.HUT, T.STAND, T.TOWER, T.TRUCK]);

// ------------------------------------------------------------------------------- materials

function makeAtlasTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  paintAtlas(canvas.getContext('2d'));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

const STATE_GLSL = /* glsl */ `
uniform vec3 uState;   // x = red start lamps lit (0..3), y = green on, z = crowd cheer 0..1
uniform vec2 uCp;      // x = id + 1 of the next checkpoint (0 = no race running)
// emissive strength of a lamp vertex. code/phase/cp come from aAux.
float trackLamp(float code, float phase, float cp) {
  if (code < 2.5) return 0.0;
  if (code < 3.5) return uNight;                                                        // night lamp
  if (code < 4.5) return step(0.5, fract(uTime * 1.3 + phase)) * mix(0.6, 1.0, uNight); // blinker
  if (code < 5.5) return step(phase * 255.0 + 0.5, uState.x);                           // start red
  if (code < 6.5) return uState.y;                                                      // start green
  if (code < 7.5) {                                                                     // checkpoint
    if (uCp.x < 0.5) return 0.3 + 0.3 * uNight;
    if (abs(cp - uCp.x) < 0.5) return 0.8 + 0.2 * sin(uTime * 7.0);
    bool passed = uCp.x < 1.5 || cp < uCp.x;
    return passed ? 0.0 : 0.25 + 0.3 * uNight;
  }
  return uNight * 0.55;                                                                  // reflector
}`;

function makeTrackMaterial(atlas, state) {
  return new THREE.ShaderMaterial({
    name: 'track',
    uniforms: { ...sharedUniforms, uMap: { value: atlas }, uState: state.uState, uCp: state.uCp },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${STATE_GLSL}
attribute vec4 color;   // sRGB rgb + glow amount
attribute vec4 aAux;    // code, phase, checkpoint + 1, amount (bytes)
varying vec3 vLight;
varying vec3 vCol;
varying vec2 vUv;
varying vec3 vWorldPos;
varying float vEm;
void main() {
  vec3 p = position;
  float code = aAux.x;
  float phase = aAux.y / 255.0;
  float amt = aAux.w / 255.0;
  if (code > 0.5 && code < 1.5) {            // crowd: two-frame bob, livelier when cheering
    float f = step(0.5, fract(uTime * mix(1.7, 4.2, uState.z) + phase * 7.0));
    p.y += f * amt * mix(0.07, 0.24, uState.z);
  } else if (code > 1.5 && code < 2.5) {     // cloth sways along its normal
    p += normal * (sin(uTime * 4.6 + phase * 6.2832 + (position.x + position.z) * 1.3) * amt * 0.55);
  }
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  if (dot(n, cameraPosition - wp.xyz) < 0.0) n = -n;   // thin cards are lit from both sides
  vLight = vsLight(n);
  float em = trackLamp(code, phase, aAux.z);
  bool stateLamp = code > 4.5 && code < 7.5;
  vEm = color.a * em * 1.6;
  vCol = pow(color.rgb, vec3(2.2)) * (stateLamp ? mix(0.16, 1.0, clamp(em, 0.0, 1.0)) : 1.0);
  vUv = uv;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(p, 1.0));
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uMap;
varying vec3 vLight;
varying vec3 vCol;
varying vec2 vUv;
varying vec3 vWorldPos;
varying float vEm;
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a < 0.5) discard;
  vec3 base = tex.rgb * vCol;
  vec3 c = base * (vLight * mix(1.0, 0.86, uWet) + vEm);
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

function makeGlowMaterial(state) {
  return new THREE.ShaderMaterial({
    name: 'trackGlow',
    uniforms: { ...sharedUniforms, uState: state.uState, uCp: state.uCp },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${STATE_GLSL}
attribute vec4 color;    // sRGB rgb, a unused
attribute vec4 aAux;     // code, phase, checkpoint + 1, kind (0 halo, 1 light column)
attribute vec4 aCorner;  // corner x, y (-1..1), half width, height (columns) / half size (halos)
varying vec2 vCorner;
varying vec3 vCol;
varying float vKind;
varying vec3 vWorldPos;
void main() {
  float code = aAux.x;
  float em = trackLamp(code, aAux.y / 255.0, aAux.z);
  vKind = aAux.w;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  if (vKind < 0.5) {
    em *= (code > 4.5 && code < 6.5) ? 1.0 : mix(0.35, 1.0, uNight);   // halos are subtle by day
    mv.xy += aCorner.xy * aCorner.z;
    mv.z += 0.25;                                                       // in front of its lamp
  } else {
    // soft light column of the NEXT checkpoint only; collapses to nothing otherwise
    em = (uCp.x > 0.5 && abs(aAux.z - uCp.x) < 0.5) ? mix(0.13, 0.4, uNight) * (1.0 + 0.2 * sin(uTime * 3.0)) : 0.0;
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    mv.xyz += vec3(aCorner.x * aCorner.z, 0.0, 0.0) + up * ((aCorner.y * 0.5 + 0.5) * aCorner.w);
  }
  if (em <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vCorner = aCorner.xy;
  vCol = pow(color.rgb, vec3(2.2)) * em;
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec2 vCorner;
varying vec3 vCol;
varying float vKind;
varying vec3 vWorldPos;
void main() {
  float a;
  if (vKind < 0.5) { float r = length(vCorner); a = pow(max(0.0, 1.0 - r), 2.2); }
  else { a = pow(max(0.0, 1.0 - abs(vCorner.x)), 2.2) * pow(max(0.0, 0.5 - vCorner.y * 0.5), 2.0); }
  float fogF = vsFogFactor(vWorldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  gl_FragColor = vec4(vCol * a * (1.0 - fogF), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

function makeDecalMaterial(atlas) {
  // road paint: lit like the world, pulled towards the camera so it never fights the asphalt
  return new THREE.ShaderMaterial({
    name: 'trackDecal',
    uniforms: { ...sharedUniforms, uMap: { value: atlas } },
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec4 color;
varying vec3 vLight; varying vec4 vCol; varying vec2 vUv; varying vec3 vWorldPos;
void main() {
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vLight = vsLight(normalize(mat3(modelMatrix) * normal));
  vCol = vec4(pow(color.rgb, vec3(2.2)), color.a);
  vUv = uv;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uMap;
varying vec3 vLight; varying vec4 vCol; varying vec2 vUv; varying vec3 vWorldPos;
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a < 0.5) discard;
  vec3 c = tex.rgb * vCol.rgb * vLight * mix(1.0, 0.8, uWet);
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

// --------------------------------------------------------------------------- mesh assembly

/** Growable buffer of camera-facing glow quads (lamp halos, checkpoint light columns). */
class GlowBuffer {
  constructor(material, origin) {
    this.material = material;
    this.origin = origin;
    this.cap = 0;
    this.count = 0; // quads
    this.mesh = null;
    this._alloc(256);
  }
  _alloc(cap) {
    const old = this;
    const pos = new Float32Array(cap * 12), col = new Uint8Array(cap * 16), aux = new Uint8Array(cap * 16), cor = new Float32Array(cap * 16);
    const idx = new Uint32Array(cap * 6);
    if (old.pos) { pos.set(old.pos); col.set(old.col); aux.set(old.aux); cor.set(old.cor); }
    for (let q = 0; q < cap; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    this.pos = pos; this.col = col; this.aux = aux; this.cor = cor; this.cap = cap;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('aAux', new THREE.BufferAttribute(aux, 4, false));
    g.setAttribute('aCorner', new THREE.BufferAttribute(cor, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, this.count * 6);
    if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.geometry = g; } else {
      this.mesh = new THREE.Mesh(g, this.material);
      this.mesh.position.copy(this.origin);
      this.mesh.matrixAutoUpdate = false;
      this.mesh.updateMatrix();
      this.mesh.frustumCulled = false; // quads are expanded in the vertex shader; the whole route is one small draw
      this.mesh.renderOrder = 6;
      this.mesh.name = 'trackGlow';
    }
  }
  /** kind 0: halo (size = diameter). kind 1: column (size = half width, sizeY = height). */
  add(x, y, z, size, sizeY, kind, r, g, b, code, phase, cp) {
    if (this.count >= this.cap) this._alloc(this.cap * 2);
    const q = this.count++;
    const o = this.origin;
    for (let k = 0; k < 4; k++) {
      const v = q * 4 + k;
      this.pos[v * 3] = x - o.x; this.pos[v * 3 + 1] = y - o.y; this.pos[v * 3 + 2] = z - o.z;
      this.col[v * 4] = r; this.col[v * 4 + 1] = g; this.col[v * 4 + 2] = b; this.col[v * 4 + 3] = 255;
      this.aux[v * 4] = code; this.aux[v * 4 + 1] = phase; this.aux[v * 4 + 2] = cp; this.aux[v * 4 + 3] = kind;
      this.cor[v * 4] = k === 0 || k === 3 ? -1 : 1; this.cor[v * 4 + 1] = k < 2 ? -1 : 1;
      this.cor[v * 4 + 2] = kind ? size : size * 0.5; this.cor[v * 4 + 3] = sizeY;
    }
  }
  flush() {
    const g = this.mesh.geometry;
    for (const k of ['position', 'color', 'aAux', 'aCorner']) g.attributes[k].needsUpdate = true;
    g.setDrawRange(0, this.count * 6);
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

const _b = { x: [0, 0, 0], y: [0, 0, 0], z: [0, 0, 0] };
/** Orthonormal basis of a piece: yaw about the up axis, optionally tilted onto the ground gradient. */
function pieceBasis(yaw, gx, gz, upright, b) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  if (upright || (gx === 0 && gz === 0)) {
    b.x[0] = c; b.x[1] = 0; b.x[2] = s; b.y[0] = 0; b.y[1] = 1; b.y[2] = 0; b.z[0] = -s; b.z[1] = 0; b.z[2] = c;
    return b;
  }
  let nx = -gx, ny = 1, nz = -gz;
  const nl = Math.hypot(nx, ny, nz);
  nx /= nl; ny /= nl; nz /= nl;
  const d = c * nx + s * nz;
  let xx = c - nx * d, xy = -ny * d, xz = s - nz * d;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  b.x[0] = xx; b.x[1] = xy; b.x[2] = xz; b.y[0] = nx; b.y[1] = ny; b.y[2] = nz;
  b.z[0] = xy * nz - xz * ny; b.z[1] = xz * nx - xx * nz; b.z[2] = xx * ny - xy * nx;
  return b;
}

// ------------------------------------------------------------------------------- the plug-in

export function create(game, race) {
  const world = game.world;
  const state = { uState: { value: new THREE.Vector3(0, 0, 0) }, uCp: { value: new THREE.Vector2(0, 0) } };
  const kit = buildKit();
  const group = new THREE.Group();
  group.name = 'raceTrack';
  group.matrixAutoUpdate = false;

  let atlas = null, matTrack = null, matGlow = null, matDecal = null;
  let worker = null, workerFailed = false, reqId = 0;
  let route = null, layout = null, path = null, pathY = null;
  let chunkState = []; // per chunk: { mesh, built, inRangeFor, tris }
  let glow = null, decalMesh = null, decalsBuilt = false;
  let wallGrid = null, registered = false;
  let altUsed = {};
  let greenTimer = 0, confetti = null, cullTimer = 0, visible = 0, trisBuilt = 0, warmed = false;
  let maxBuildMs = 0, layoutMs = 0; // measured: slowest chunk build, layout turnaround
  const cannons = [];
  const _g = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  const _g2 = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null };
  const _A = {}, _obs = [], _fp = [{}, {}], _s = {};

  const plugin = {
    name: 'track',
    walls: [],
    layout: null,
    ready: false,
    group,
    onState, update, dispose, queryObstacles, build, clear, stats,
  };

  /**
   * Shader warm-up. The first race start used to cost two frames of 105-115 ms (integration-1): the three track
   * programs were compiled and the atlas uploaded when the first chunk came into view. One degenerate triangle
   * per material is drawn for a few frames right after boot instead, behind the title screen. (All three are
   * ShaderMaterials: their programs do not depend on the geometry.)
   */
  function warmShaders() {
    if (warmed) return;
    warmed = true;
    try {
      ensureMaterials();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      const meshes = [matTrack, matGlow, matDecal].map((m) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        game.scene.add(mesh);
        return mesh;
      });
      let frames = WARM_FRAMES;
      const tick = () => {
        if (--frames > 0) return requestAnimationFrame(tick);
        for (const m of meshes) game.scene.remove(m);
        g.dispose();
      };
      requestAnimationFrame(tick);
    } catch (err) {
      console.warn('[track] shader warm-up skipped', err);
    }
  }
  game.events?.on?.('booted', warmShaders);

  function ensureMaterials() {
    if (atlas) return;
    atlas = makeAtlasTexture();
    matTrack = makeTrackMaterial(atlas, state);
    matGlow = makeGlowMaterial(state);
    matDecal = makeDecalMaterial(atlas);
    // the UI's condensed face makes nicer banners than the fallback: repaint once it is available
    const face = 'italic 800 20px "Barlow Condensed"';
    if (document.fonts && document.fonts.load && !document.fonts.check(face)) {
      document.fonts.load(face).then((list) => {
        if (!atlas || !list || !list.length) return;
        paintAtlas(atlas.image.getContext('2d'));
        atlas.needsUpdate = true;
      }).catch(() => {});
    }
  }

  // ------------------------------------------------------------------ road surface heights
  /** Road-surface height at a path point; yHint = height of a neighbouring point (or NaN). */
  function surfaceY(x, z, yHint) {
    world.ground(x, z, 1e6, _g); // highest surface here (the deck when the route is on a bridge)
    let y = _g.y + (_g.edge || !world.roads ? 0 : ROAD_OVER_TERRAIN), onRoad = !!_g.edge;
    if (Number.isFinite(yHint) && Math.abs(y - yHint) > 1.5) {
      world.ground(x, z, yHint + 0.6, _g2); // the surface reachable from where we were (under a viaduct ...)
      const y2 = _g2.y + (_g2.edge || !world.roads ? 0 : ROAD_OVER_TERRAIN);
      if (Math.abs(y2 - yHint) < Math.abs(y - yHint)) { y = y2; onRoad = !!_g2.edge; }
    }
    _s.onRoad = onRoad;
    return y;
  }
  function resolvePathY(i0, i1) {
    const n = path.n;
    const wrap = (i) => (path.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
    // seed the hint from an already resolved neighbour, the race's own sampler or the player
    let hint = NaN;
    for (let k = 1; k <= 40 && !Number.isFinite(hint); k++) {
      const a = pathY[wrap(i0 - k)], b = pathY[wrap(i1 + k)];
      hint = Number.isFinite(a) ? a : b;
    }
    if (!Number.isFinite(hint)) {
      // the car standing on the road nearby is the best witness of which level the route is on
      const f = game.focus, j = wrap(i0);
      if (f && Number.isFinite(f.y) && Math.hypot(f.x - path.px[j], f.z - path.pz[j]) < 90 && f.y !== 0) hint = f.y;
    }
    if (!Number.isFinite(hint)) {
      // race-core fills its elevation profile as the world streams in (0 = not filled yet)
      try { const o = race && race.sample && race.sample(path.cum[Math.min(wrap(i0), path.m)], {}); if (o && Number.isFinite(o.y) && o.y !== 0) hint = o.y; } catch (e) { /* stand-in race objects */ }
    }
    for (let i = i0; i <= i1; i++) {
      const j = wrap(i);
      if (Number.isFinite(pathY[j])) { hint = pathY[j]; continue; }
      hint = pathY[j] = surfaceY(path.px[j], path.pz[j], hint);
    }
    // light smoothing of sampling noise (0.05 m quantisation) without touching real grade changes
    for (let i = i0 + 1; i < i1; i++) {
      const j = wrap(i), a = pathY[wrap(i - 1)], b = pathY[wrap(i + 1)];
      if (Math.abs(pathY[j] - (a + b) * 0.5) < 0.12) pathY[j] = pathY[j] * 0.5 + (a + b) * 0.25;
    }
  }
  /** Height + grade of the road profile at station s (needs resolvePathY around it). */
  function profile(s, out) {
    path.at(s, _A);
    const n = path.n, k = _A.k, j = (k + 1) % n;
    const sl = path.cum[k + 1] - path.cum[k] || 1;
    const f = (_A.s - path.cum[k]) / sl;
    const ya = pathY[k], yb = pathY[j];
    const a = Number.isFinite(ya) ? ya : yb, b = Number.isFinite(yb) ? yb : ya;
    out.y = a + (b - a) * f;
    const p0 = path.closed ? (k - 1 + n) % n : Math.max(0, k - 1), p1 = path.closed ? (j + 1) % n : Math.min(n - 1, j + 1);
    const y0 = Number.isFinite(pathY[p0]) ? pathY[p0] : a, y1 = Number.isFinite(pathY[p1]) ? pathY[p1] : b;
    const g = (y1 - y0) / (3 * sl);
    out.gx = g * _A.tx; out.gz = g * _A.tz;
    return out;
  }

  // ----------------------------------------------------------------------------- colliders
  function gridInsert(w) {
    const c0x = Math.floor(Math.min(w.x1, w.x2) / WALL_CELL), c1x = Math.floor(Math.max(w.x1, w.x2) / WALL_CELL);
    const c0z = Math.floor(Math.min(w.z1, w.z2) / WALL_CELL), c1z = Math.floor(Math.max(w.z1, w.z2) / WALL_CELL);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const k = cx * 73856093 + cz * 19349663;
      let a = wallGrid.get(k);
      if (!a) wallGrid.set(k, (a = []));
      a.push(w);
    }
  }
  function buildWallGrid() {
    wallGrid = new Map();
    const walls = plugin.walls;
    for (let i = 0; i < walls.length; i++) gridInsert(walls[i]);
  }
  /** Solid set pieces (gantry / arch legs, pylons, hut, stands, tower, trucks) get a box of walls once placed. */
  function addSetWalls(p, ci) {
    const nb = footprints(p, _fp);
    const h = DEF[p.t].h;
    for (let k = 0; k < nb; k++) {
      const b = _fp[k];
      const ax = b.ux * b.hx, az = b.uz * b.hx, bx = -b.uz * b.hz, bz = b.ux * b.hz;
      const cs = [b.x - ax - bx, b.z - az - bz, b.x + ax - bx, b.z + az - bz, b.x + ax + bx, b.z + az + bz, b.x - ax + bx, b.z - az + bz];
      for (let e = 0; e < 4; e++) {
        const f = ((e + 1) % 4) * 2;
        const w = { x1: cs[e * 2], z1: cs[e * 2 + 1], x2: cs[f], z2: cs[f + 1], y0: p.y - 0.6, y1: p.y + h, h, kind: 'set', side: p.lat >= 0 ? 1 : -1, chunk: ci };
        plugin.walls.push(w);
        gridInsert(w);
      }
    }
  }
  let qid = 0;
  /** Collider provider (world.js): appends wall segments touching the box, reusing out[] objects. */
  function queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) {
    if (!wallGrid) return count;
    const c0x = Math.floor(minX / WALL_CELL), c1x = Math.floor(maxX / WALL_CELL);
    const c0z = Math.floor(minZ / WALL_CELL), c1z = Math.floor(maxZ / WALL_CELL);
    if ((c1x - c0x + 1) * (c1z - c0z + 1) > 400) return count; // absurd query box
    const id = ++qid;
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const a = wallGrid.get(cx * 73856093 + cz * 19349663);
      if (!a) continue;
      for (let i = 0; i < a.length; i++) {
        const w = a[i];
        if (w._q === id) continue;
        w._q = id;
        if ((w.x1 < minX && w.x2 < minX) || (w.x1 > maxX && w.x2 > maxX) || (w.z1 < minZ && w.z2 < minZ) || (w.z1 > maxZ && w.z2 > maxZ)) continue;
        let s = out[count];
        if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
        s.x1 = w.x1; s.z1 = w.z1; s.x2 = w.x2; s.z2 = w.z2; s.y0 = w.y0; s.y1 = w.y1;
        count++;
      }
    }
    return count;
  }
  function setRegistered(on) {
    const list = world.colliderProviders;
    if (!list) return;
    const i = list.indexOf(plugin);
    if (on && i < 0) list.push(plugin);
    if (!on && i >= 0) list.splice(i, 1);
    registered = on;
  }

  /** True when a footprint box crosses a building / landmark wall (never our own barriers). */
  function blocked(b) {
    const r = Math.hypot(b.hx, b.hz) + 0.3;
    let n = 0;
    const bl = world.buildings;
    if (bl && bl.queryObstacles) n = bl.queryObstacles(b.x - r, b.z - r, b.x + r, b.z + r, _obs, n);
    const ps = world.colliderProviders || [];
    for (let i = 0; i < ps.length; i++) if (ps[i] !== plugin) n = ps[i].queryObstacles(b.x - r, b.z - r, b.x + r, b.z + r, _obs, n);
    const hx = b.hx + 0.25, hz = b.hz + 0.25;
    for (let i = 0; i < n; i++) {
      const w = _obs[i];
      // segment in the box frame, then a slab clip
      const ax = (w.x1 - b.x) * b.ux + (w.z1 - b.z) * b.uz, az = -(w.x1 - b.x) * b.uz + (w.z1 - b.z) * b.ux;
      const bx = (w.x2 - b.x) * b.ux + (w.z2 - b.z) * b.uz, bz = -(w.x2 - b.x) * b.uz + (w.z2 - b.z) * b.ux;
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dz = bz - az;
      let hit = true;
      for (const [p, q] of [[-dx, ax + hx], [dx, hx - ax], [-dz, az + hz], [dz, hz - az]]) {
        if (Math.abs(p) < 1e-9) { if (q < 0) { hit = false; break; } continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) { hit = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { hit = false; break; } if (t < t1) t1 = t; }
      }
      if (hit) return true;
    }
    return false;
  }
  const needsBlockTest = (p) => p.far || DEF[p.t].prio >= 2 || DEF[p.t].blockTest || p.prio >= 2 || p.t === T.CHEVRON || p.t === T.ARROW || p.t === T.DIST;

  // -------------------------------------------------------------------------- chunk meshes
  function chunkReady(c, st, dt) {
    st.wait += dt;
    const r = Math.min(300, c.r);
    const roads = world.roads, bld = world.buildings;
    // heights need the road data; building walls only decide which decoration is dropped
    if (roads && roads.readyAround && !roads.readyAround(c.cx, c.cz, r)) return st.wait > ROADS_TIMEOUT;
    if (bld && bld.readyAround && !bld.readyAround(c.cx, c.cz, r)) return st.wait > READY_TIMEOUT;
    return true;
  }

  function buildChunk(ci) {
    const c = layout.chunks[ci], st = chunkState[ci];
    const i0 = Math.floor(c.s0 / (path.total / path.m)) - 14, i1 = Math.ceil(c.s1 / (path.total / path.m)) + 14;
    resolvePathY(i0, i1);
    profile((c.s0 + c.s1) * 0.5, _s);
    const oy = _s.y;

    // 1. decide which pieces survive (buildings in the way, alternatives) and where they sit
    const list = [];
    let nv = 0, ni = 0;
    for (const p of c.pieces) {
      if (p.alt && (altUsed[p.alt] || 0) >= (layout.altKeep[p.alt] || 1)) continue;
      if (needsBlockTest(p)) {
        const nb = footprints(p, _fp);
        let bad = false;
        for (let k = 0; k < nb && !bad; k++) bad = blocked(_fp[k]);
        if (bad) continue;
      }
      if (p.alt) altUsed[p.alt] = (altUsed[p.alt] || 0) + 1;
      profile(p.s, _s);
      let y = _s.y, gx = _s.gx, gz = _s.gz;
      if (p.far) {
        // off to the side (closed street, sidewalk, verge): take the real ground when it differs
        world.ground(p.x, p.z, y + 1.5, _g);
        if (Math.abs(_g.y - y) < 3 && (_g.y > y + 0.05 || _g.y < y - 0.6 || _g.edge)) {
          y = _g.y;
          if (_g.ny > 0.5) { gx = -_g.nx / _g.ny; gz = -_g.nz / _g.ny; }
        }
      }
      p.y = y; p.gx = gx; p.gz = gz;
      p.drawn = 1; // meshed (tools/test_race2.mjs measures hold points against drawn pieces)
      if (SOLID_SET.has(p.t)) addSetWalls(p, ci);
      const tpl = kit.get(p.t, p.v, p.w, p.cx || 0);
      list.push(p, tpl);
      nv += tpl.verts; ni += tpl.idx.length;
    }

    // 2. merge
    const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), col = new Uint8Array(nv * 4), uv = new Float32Array(nv * 2), aux = new Uint8Array(nv * 4);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0, minY = Infinity, maxY = -Infinity, r2 = 0;
    for (let q = 0; q < list.length; q += 2) {
      const p = list[q], t = list[q + 1];
      const b = pieceBasis(p.yaw, p.gx, p.gz, UPRIGHT.has(p.t), _b);
      const ox = p.x - c.cx, oyy = p.y - oy, oz = p.z - c.cz;
      const cp = p.cp != null ? p.cp + 1 : 0;
      const tp = t.pos, tn = t.nrm;
      for (let k = 0; k < t.verts; k++) {
        const x = tp[k * 3], y = tp[k * 3 + 1], z = tp[k * 3 + 2];
        const wx = ox + b.x[0] * x + b.y[0] * y + b.z[0] * z;
        const wy = oyy + b.x[1] * x + b.y[1] * y + b.z[1] * z;
        const wz = oz + b.x[2] * x + b.y[2] * y + b.z[2] * z;
        const o = (vo + k) * 3;
        pos[o] = wx; pos[o + 1] = wy; pos[o + 2] = wz;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
        const d2 = wx * wx + wz * wz;
        if (d2 > r2) r2 = d2;
        const nx = tn[k * 3], ny = tn[k * 3 + 1], nz = tn[k * 3 + 2];
        const o4 = (vo + k) * 4;
        nrm[o4] = Math.round((b.x[0] * nx + b.y[0] * ny + b.z[0] * nz) * 127);
        nrm[o4 + 1] = Math.round((b.x[1] * nx + b.y[1] * ny + b.z[1] * nz) * 127);
        nrm[o4 + 2] = Math.round((b.x[2] * nx + b.y[2] * ny + b.z[2] * nz) * 127);
        aux[o4] = t.aux[k * 4]; aux[o4 + 1] = t.aux[k * 4 + 1]; aux[o4 + 2] = cp; aux[o4 + 3] = t.aux[k * 4 + 3];
      }
      col.set(t.col, vo * 4);
      uv.set(t.uv, vo * 2);
      const ti = t.idx;
      for (let k = 0; k < ti.length; k++) idx[io + k] = ti[k] + vo;
      // lamp halos
      for (const gl of t.glows) {
        glow.add(p.x + b.x[0] * gl.x + b.y[0] * gl.y + b.z[0] * gl.z, p.y + b.x[1] * gl.x + b.y[1] * gl.y + b.z[1] * gl.z,
          p.z + b.x[2] * gl.x + b.y[2] * gl.y + b.z[2] * gl.z, gl.size, 0, 0, gl.r, gl.g, gl.b, gl.code, gl.phase, cp);
      }
      if (p.t === T.CANNON) cannons.push({ x: p.x, y: p.y + 0.9, z: p.z, fx: Math.sin(p.yaw), fz: -Math.cos(p.yaw) });
      vo += t.verts; io += ti.length;
    }
    // light columns of the checkpoints in this chunk
    for (const cp of layout.checkpoints) {
      if (cp.k === 0 || cp.s < c.s0 || cp.s >= c.s1) continue;
      profile(cp.s, _s);
      cp.y = _s.y;
      glow.add(cp.x, _s.y + 0.2, cp.z, Math.min(cp.hw * 0.6, 5), 12, 1, 255, 200, 70, AUX.CP_LAMP, 0, cp.k + 1);
    }
    glow.flush();

    if (nv) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('aAux', new THREE.BufferAttribute(aux, 4, false));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const cyy = (minY + maxY) * 0.5;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, cyy, 0), Math.sqrt(r2 + (maxY - cyy) * (maxY - cyy)) + 1.5);
      const mesh = new THREE.Mesh(g, matTrack);
      mesh.name = 'trackChunk' + ci;
      mesh.position.set(c.cx, oy, c.cz);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
      mesh.visible = false;
      group.add(mesh);
      st.mesh = mesh;
      st.tris = ni / 3;
      trisBuilt += st.tris;
    }
    // 3. colliders of this chunk now know their real heights
    for (const w of plugin.walls) {
      if (w.chunk !== ci || w.kind === 'set') continue;
      path.project(w.x1, w.z1, _A); profile(_A.s, _s); const ya = _s.y;
      path.project(w.x2, w.z2, _A); profile(_A.s, _s); const yb = _s.y;
      w.y0 = Math.min(ya, yb) - 0.6; w.y1 = Math.max(ya, yb) + w.h;
    }
    st.built = true;
    st.cy = oy;
    if (!decalsBuilt && layout.start.s >= c.s0 && layout.start.s < c.s1) buildDecals();
  }

  /** Checkered strip + grid boxes, tessellated onto the road profile. */
  function buildDecals() {
    decalsBuilt = true;
    const P = [], N = [], Cc = [], U = [], I = [];
    const st = layout.start;
    const iS = Math.round(st.s / (path.total / path.m));
    resolvePathY(iS - 30, iS + 8); // the grid reaches ~50 m back from the line
    profile(st.s, _s);
    const ox = st.x, oy = _s.y, oz = st.z;
    const hTmp = {};
    const heightAt = (x, z) => { path.project(x, z, _A); profile(_A.s, hTmp); return hTmp.y + PAINT_LIFT; };
    // quad in the local frame of (cx, cz, yaw): corners (lx, lz) with -z = forward
    const quad = (cx, cz, yaw, x0, z0, x1, z1, rect, col) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const base = P.length / 3;
      const cs = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]; // bottom-left .. top-left seen from above, forward = up
      const uvs = [[rect[0], rect[3]], [rect[2], rect[3]], [rect[2], rect[1]], [rect[0], rect[1]]];
      for (let k = 0; k < 4; k++) {
        const wx = cx + cs[k][0] * c - cs[k][1] * s, wz = cz + cs[k][0] * s + cs[k][1] * c;
        P.push(wx - ox, heightAt(wx, wz) - oy, wz - oz);
        N.push(0, 127, 0, 0);
        Cc.push(col[0], col[1], col[2], 255);
        U.push(uvs[k][0], uvs[k][1]);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const white = [236, 236, 228];
    for (const d of layout.decals) {
      if (d.kind === 'checker') {
        // 0.5 m checks: the tile holds 4 x 4 of them = 2 m
        for (let x = -d.hx; x < d.hx - 1e-6; x += 2) {
          const x1 = Math.min(d.hx, x + 2), f = (x1 - x) / 2;
          const r = RECT.checker, rr = [r[0], r[1], r[0] + (r[2] - r[0]) * f, r[3]];
          quad(d.x, d.z, d.yaw, x, -d.hz, x1, d.hz, rr, [255, 255, 255]);
        }
      } else if (d.kind === 'grid') {
        const w = 0.14;
        quad(d.x, d.z, d.yaw, -d.hx, -d.hz, d.hx, -d.hz + w, RECT.white, white); // front line
        quad(d.x, d.z, d.yaw, -d.hx, -d.hz + w, -d.hx + w, -d.hz + 2.4, RECT.white, white);
        quad(d.x, d.z, d.yaw, d.hx - w, -d.hz + w, d.hx, -d.hz + 2.4, RECT.white, white);
        const dg = RECT.digits, n = Math.max(1, Math.min(8, d.n)) - 1, du = (dg[2] - dg[0]) / 8;
        quad(d.x, d.z, d.yaw, -0.45, -d.hz + 0.6, 0.45, -d.hz + 2.0, [dg[0] + du * n + du * 0.06, dg[1], dg[0] + du * (n + 1) - du * 0.06, dg[3]], white);
      }
    }
    if (!I.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N), 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(Cc), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(U), 2));
    g.setIndex(I);
    g.computeBoundingSphere();
    decalMesh = new THREE.Mesh(g, matDecal);
    decalMesh.name = 'trackDecals';
    decalMesh.position.set(ox, oy, oz);
    decalMesh.matrixAutoUpdate = false;
    decalMesh.updateMatrix();
    decalMesh.updateMatrixWorld(true);
    decalMesh.renderOrder = 1;
    group.add(decalMesh);
  }

  // --------------------------------------------------------------------------- life cycle
  function clear() {
    reqId++; // drops any layout still in flight
    setRegistered(false);
    for (const st of chunkState) if (st.mesh) { st.mesh.removeFromParent(); st.mesh.geometry.dispose(); }
    chunkState = [];
    if (glow) { glow.dispose(); glow = null; }
    if (decalMesh) { decalMesh.removeFromParent(); decalMesh.geometry.dispose(); decalMesh = null; }
    decalsBuilt = false;
    group.removeFromParent();
    kit.clear();
    route = null; layout = null; path = null; pathY = null; wallGrid = null;
    plugin.walls = []; plugin.layout = null; plugin.ready = false;
    cannons.length = 0; altUsed = {}; trisBuilt = 0; visible = 0; confetti = null; maxBuildMs = 0; layoutMs = 0;
    resetRaceState();
  }
  function resetRaceState() {
    state.uState.value.set(0, 0, 0);
    state.uCp.value.set(0, 0);
    greenTimer = 0;
    confetti = null;
  }

  function adoptLayout(L, forRoute) {
    layout = L;
    path = buildPath(forRoute);
    pathY = new Float32Array(path.n).fill(NaN);
    layout.path = path;
    plugin.layout = layout;
    plugin.walls = layout.walls;
    for (const w of plugin.walls) { w.y0 = -1e5; w.y1 = 1e5; } // any height until the chunk is resolved
    buildWallGrid();
    setRegistered(true);
    chunkState = layout.chunks.map(() => ({ mesh: null, built: false, wait: 0, tris: 0 }));
    let ox = 0, oz = 0;
    for (const c of layout.chunks) { ox += c.cx; oz += c.cz; }
    ox /= layout.chunks.length; oz /= layout.chunks.length;
    glow = new GlowBuffer(matGlow, new THREE.Vector3(ox, world.heightAt ? world.heightAt(layout.start.x, layout.start.z) : 0, oz));
    group.add(glow.mesh);
    if (!group.parent) game.scene.add(group);
    group.updateMatrixWorld(true);
  }

  /** Start building the dressing for a route (C.1 object). Returns a promise for the layout. */
  function build(r, opts = {}) {
    clear();
    if (!r || !r.path || r.path.length < 8) { console.warn('[track] no usable route'); return Promise.resolve(null); }
    ensureMaterials();
    route = r;
    const id = ++reqId;
    const lopts = { chunkLen: CHUNK_LEN, seed: opts.seed };
    const t0 = performance.now();
    const finish = (L) => { if (id !== reqId || !L) return null; adoptLayout(L, r); layoutMs = performance.now() - t0; return L; };
    if (opts.sync || workerFailed || typeof Worker === 'undefined') return Promise.resolve(finish(layoutTrack(r, lopts)));
    return new Promise((resolve) => {
      try {
        if (!worker) worker = new Worker(new URL('./trackWorker.js', import.meta.url), { type: 'module' });
        const done = (L) => { worker.removeEventListener('message', onMsg); worker.removeEventListener('error', onErr); resolve(finish(L)); };
        const onMsg = (e) => {
          if (e.data.id !== id) return;
          if (e.data.error) { console.error('[track] layout failed in the worker:', e.data.error); done(id === reqId ? layoutTrack(r, lopts) : null); } else done(e.data.layout);
        };
        const onErr = (e) => {
          console.warn('[track] layout worker unavailable, laying out on the main thread', e && e.message);
          workerFailed = true;
          done(id === reqId ? layoutTrack(r, lopts) : null);
        };
        worker.addEventListener('message', onMsg);
        worker.addEventListener('error', onErr);
        // only the fields the layout reads: keeps the structured clone small
        worker.postMessage({ id, opts: lopts, route: {
          id: r.id, type: r.type, path: r.path, halfWidth: r.halfWidth, start: r.start, grid: r.grid,
          checkpoints: r.checkpoints, openings: r.openings, corners: r.corners,
        } });
      } catch (err) {
        workerFailed = true;
        resolve(finish(layoutTrack(r, lopts)));
      }
    });
  }

  function onState(s, prev) {
    try {
      if (s === 'intro') {
        const r = race && race.route;
        if (r && r === route && layout) resetRaceState(); // restart on the same route: keep everything
        else if (r) build(r);
      } else if (s === 'countdown') {
        resetRaceState();
        state.uCp.value.x = nextCheckpointId(0);
      } else if (s === 'racing') {
        if (state.uState.value.y < 0.5) { state.uState.value.set(0, 1, 0); greenTimer = GREEN_SECONDS; }
        if (!state.uCp.value.x) state.uCp.value.x = nextCheckpointId(0);
      } else if (s === 'finished') {
        celebrate();
      } else if (s === 'idle') {
        clear();
      }
    } catch (err) {
      console.error('[track] onState failed', err);
    }
  }
  /** id + 1 of the first marked checkpoint after index k (0 when the route has none). */
  function nextCheckpointId(k) {
    const cps = layout && layout.checkpoints;
    if (!cps || cps.length < 2) return 0;
    return ((k + 1) % cps.length) + 1;
  }
  function celebrate() {
    state.uState.value.z = 1;
    state.uCp.value.x = 0;
    confetti = { t: 0, n: 0 };
  }

  const onCountdown = (e) => {
    const n = e && e.n;
    if (n > 0) { state.uState.value.x = Math.min(3, n); state.uState.value.y = 0; } else { state.uState.value.x = 0; state.uState.value.y = 1; greenTimer = GREEN_SECONDS; }
  };
  const onCheckpoint = (e) => { if (e && Number.isFinite(e.i)) state.uCp.value.x = nextCheckpointId(e.i); };
  const onLap = () => { state.uCp.value.x = nextCheckpointId(0); };
  const onFinish = () => celebrate();
  game.events.on('raceCountdown', onCountdown);
  game.events.on('raceCheckpoint', onCheckpoint);
  game.events.on('raceLap', onLap);
  game.events.on('raceFinish', onFinish);

  const _cam = new THREE.Vector3();
  const order = [];
  const INTRO_BUILD_BUDGET_MS = 28; // per frame, during the intro only
  let introBuilt = 0;
  function update(dt) {
    if (!layout) return;
    // start lights go dark a few seconds after GO
    if (greenTimer > 0) { greenTimer -= dt; if (greenTimer <= 0) state.uState.value.y = 0; }
    // confetti bursts from the cannons at the finish (fx contract B)
    if (confetti) {
      confetti.t += dt;
      const fx = game.systems.fx;
      while (confetti.n < 5 && confetti.t > confetti.n * 0.45) {
        if (fx && fx.emit) for (const c of cannons) fx.emit('confetti', c.x, c.y, c.z, { count: 26, vx: c.fx * 3, vy: 10, vz: c.fz * 3, spread: 3.5, life: 2.6 });
        confetti.n++;
      }
      if (confetti.n >= 5) confetti = null;
    }

    // which chunks matter: near the camera or near the player (the camera may be on an intro fly-by)
    _cam.copy(game.camera.position);
    const f = game.focus || _cam;
    const chunks = layout.chunks;
    let pending = -1, pendD = Infinity, unbuiltInRange = 0;
    order.length = 0;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i], st = chunkState[i];
      const dc = Math.hypot(c.cx - _cam.x, c.cz - _cam.z) - c.r;
      const d = Math.min(dc, Math.hypot(c.cx - f.x, c.cz - f.z) - c.r);
      if (!st.built) {
        if (d < BUILD_DIST) {
          unbuiltInRange++;
          if (chunkReady(c, st, dt) && d < pendD) { pendD = d; pending = i; }
        }
      } else if (st.mesh) {
        st.d = dc;
        if (dc < CULL_DIST) order.push(i); else st.mesh.visible = false;
      }
    }
    if (pending >= 0) {
      const t0 = performance.now();
      try { buildChunk(pending); } catch (err) { chunkState[pending].built = true; console.error('[track] chunk build failed', err); }
      maxBuildMs = Math.max(maxBuildMs, performance.now() - t0);
      unbuiltInRange--;
    }
    // race-pass2: the intro fly-by hides long frames, so everything in range is meshed (with its colliders)
    // before the lights come on; race.js holds the countdown until plugin.ready
    if (race && race.state === 'intro') {
      const tEnd = performance.now() + INTRO_BUILD_BUDGET_MS;
      while (unbuiltInRange > 0 && performance.now() < tEnd) {
        let next = -1, nd = Infinity;
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i], st = chunkState[i];
          if (st.built) continue;
          const d = Math.min(Math.hypot(c.cx - _cam.x, c.cz - _cam.z), Math.hypot(c.cx - f.x, c.cz - f.z)) - c.r;
          if (d < BUILD_DIST && d < nd && chunkReady(c, st, 0)) { nd = d; next = i; }
        }
        if (next < 0) break;
        try { buildChunk(next); } catch (err) { chunkState[next].built = true; console.error('[track] chunk build failed', err); }
        introBuilt++;
        unbuiltInRange--;
      }
    }
    plugin.ready = unbuiltInRange <= 0;
    cullTimer -= dt;
    if (cullTimer <= 0 || pending >= 0) {
      cullTimer = 0.2;
      order.sort((a, b) => chunkState[a].d - chunkState[b].d);
      visible = 0;
      for (let k = 0; k < order.length; k++) {
        const vis = k < MAX_VISIBLE;
        chunkState[order[k]].mesh.visible = vis;
        if (vis) visible++;
      }
    }
  }

  function stats() {
    let built = 0;
    for (const st of chunkState) if (st.built) built++;
    return {
      route: route ? route.id : null, chunks: chunkState.length, built, visible, tris: trisBuilt,
      drawCalls: visible + (glow ? 1 : 0) + (decalMesh ? 1 : 0), pieces: layout ? layout.pieces.length : 0,
      walls: plugin.walls.length, registered, ready: plugin.ready, introBuilt,
      layoutMs: Math.round(layoutMs), maxBuildMs: Math.round(maxBuildMs * 10) / 10,
    };
  }

  function dispose() {
    clear();
    game.events.off('raceCountdown', onCountdown);
    game.events.off('raceCheckpoint', onCheckpoint);
    game.events.off('raceLap', onLap);
    game.events.off('raceFinish', onFinish);
    if (worker) { worker.terminate(); worker = null; }
    if (atlas) { atlas.dispose(); matTrack.dispose(); matGlow.dispose(); matDecal.dispose(); atlas = null; }
  }

  return plugin;
}
