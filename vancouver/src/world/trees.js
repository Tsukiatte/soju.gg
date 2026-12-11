// System 'trees' (game.world.trees): street trees, park trees, cherry blossoms and forests.
// Data: data/trees/{bx}_{bz}.bin ('VTRE', docs/ARCHITECTURE.md 2.7) + the terrain system's canopy raster.
// Details and tuning notes: docs/contracts/trees.md.
//
// Three ranges around game.focus (all distances x the drawDistance setting):
//   near  (< LOD.NEAR)   real low-poly trees: one InstancedMesh per model (8), vertex lit, vertex-colour AO,
//                        wind sway in the vertex shader, blob shadow decals under street, cherry and roadside trees
//   mid   (< LOD.MID)    one merged mesh per 512 m tile of two crossed alpha-tested cards per tree. The card
//                        atlas is rasterised from the near models (src/world/textures/trees.js). Trees are
//                        stored in cull order, so a tile's draw range is its distance LOD
//   far                  nothing (terrain canopy hull + basemap)
// Near meshes and cards swap with complementary ordered dither, so nothing pops.
// Forest cells of the canopy raster that hold no stored tree are filled procedurally (deterministic),
// which closes the forest between the pipeline's road-side fringe and the terrain's distant hull.
//
// Public surface (game.world.trees === game.systems.trees):
//   stats() -> { blocks, tiles, pending, near, nearTris, cards, cardTris, cardTiles, colliders, season, ... }
//   season, setSeason('spring' | 'summer' | 'autumn' | 'winter')      (setting 'season', URL ?season=)
//   queryObstacles(minX, minZ, maxX, maxZ, out, count) -> count       trunk colliders (registered in
//                                                                     game.world.colliderProviders)
//   tiles (Map), kit (models, materials, atlas)                       for tools / debugging
// Also exported: createTreeKit(), SEASONS, SEASON_NAMES (used by tools/tree_viewer).
// URL: ?treesData=<folder under data/> (default "trees"; "trees_test" = tools/make_test_trees.mjs fixture).
import * as THREE from 'three';
import { HALF, TILE, BLOCK } from '../core/config.js';
import { fetchBin, fetchJSONOptional, netQueue, dataUrl } from '../core/loader.js';
import { distToBoxXZ } from '../core/geo.js';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';
import { decodeTrees } from './formats/trees.js';
import {
  MODELS, LOD, CARD, buildTreeModels, assembleTile, buildCardBatch, cardsWithin, trunkHalf,
} from './mesh/treeMesh.js';
import { makeTreeAtlas, ATLAS, FOLIAGE_WRAP } from './textures/trees.js';

// --- streaming -----------------------------------------------------------------------------------
const SCAN_INTERVAL = 0.25; // s between streaming scans
const TILE_KEEP = 220; // m beyond the mid range before a built tile is disposed (hysteresis)
const BLOCK_KEEP = 700; // m beyond the mid range before block data is dropped
const BUILD_BUDGET_MS = 2.0; // tile assembly per frame
const BUILD_BUDGET_BOOST_MS = 7; // ... right after start / teleport
const BOOST_SECONDS = 2.5;
// --- near range ----------------------------------------------------------------------------------
const NEAR_MARGIN = 24; // m of instances kept beyond the fade end so rebuilds are invisible
const NEAR_REBUILD_DIST = 10; // m the focus moves between instance-list rebuilds
const NEAR_TRI_BUDGET = 105000; // the near radius shrinks when the meshes would exceed this
const NEAR_BIN = 8; // m, histogram bin of the budget search
const RANGE_UPDATE_DIST = 14; // m the focus moves between card draw-range updates
const CAPACITY = [2800, 2000, 900, 900, 900, 300, 1400, 300]; // instances per model
const SINK = 0.25; // m the trunk base is pushed into the ground (slopes)
// --- colliders and blob shadows ------------------------------------------------------------------
const COLLIDE_RANGE = 120; // m around the focus
const ROAD_COLLIDE_DIST = 15; // m from a road edge: only these trunks are solid
const SHADOW_RANGE = 150;
const SHADOW_SCALE = 1.2; // blob radius / crown radius
const MAX_COLLIDERS = 384;
const MAX_SHADOWS = 768;
const SHADOW_MAX_R = 4.8; // m, blob radius under the largest crowns
const ROAD_RETRY = 0.6; // s before re-checking roads that were not loaded yet
const SHRUB_MODEL = 6;

export const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'];
// per model (treeMesh.MODELS order): two foliage colours a tree's seed blends between (sRGB hex)
export const SEASONS = {
  spring: {
    a: [0x2c6238, 0x356b3a, 0x4f9038, 0x5c983f, 0x5c9f40, 0xf0a3c2, 0x4b8038, 0x62a044],
    b: [0x3d7a3c, 0x528238, 0x72ad46, 0x80b24e, 0x82ba50, 0xfacde0, 0x709c46, 0x80b050],
    bare: [0, 0, 0, 0, 0, 0, 0, 0], snow: 0,
  },
  summer: {
    a: [0x23522e, 0x2b5932, 0x33702e, 0x397433, 0x3a7a32, 0x3d7a35, 0x35672e, 0x427d36],
    b: [0x2f6634, 0x3f6c33, 0x4c8637, 0x52893b, 0x58943e, 0x5a9040, 0x507e38, 0x5c923f],
    bare: [0, 0, 0, 0, 0, 0, 0, 0], snow: 0,
  },
  autumn: {
    a: [0x24502d, 0x2f5630, 0xe0a81e, 0xe4bc2c, 0xe6b622, 0xc8502a, 0x808032, 0xe8c832],
    b: [0x2e6233, 0x466a32, 0xc24a1c, 0xb07228, 0xcf4420, 0x8c2c22, 0xa8622c, 0xd8a428],
    bare: [0, 0, 0, 0, 0, 0, 0, 0], snow: 0,
  },
  winter: {
    a: [0x234c31, 0x2a5033, 0x6a5e50, 0x6e6254, 0x6c6052, 0x705a54, 0x4e5a3c, 0x72665a],
    b: [0x2c5a36, 0x385c35, 0x80725e, 0x847662, 0x82745f, 0x866c62, 0x666040, 0x887a68],
    bare: [0, 0, 0.56, 0.58, 0.56, 0.6, 0.22, 0.62], snow: 1,
  },
};
const BARK = 0x4a3b2e;
export const NIGHT_FOLIAGE = 'vec3(0.46, 0.52, 0.74)'; // GLSL: light multiplier on foliage at full night
const HULL_TINT = 0x2b5c36; // terrain forest colour (44, 88, 52) under its hull shading
const SNOW_LINE = 700; // m: conifers above are dusted in winter

// ---------------------------------------------------------------------------------------------
// shaders

const TREE_COMMON = /* glsl */ `
uniform vec3 uTreeFocus;   // world position of the streaming focus (xz used)
uniform vec4 uTreeRange;   // x, y = near fade start / end (m), z = drawDistance, w = wind strength
uniform vec4 uLod;         // x, y = forest thinning start / end (m), z = share kept at the end, w = far fade band (m)
uniform vec2 uSnow;        // x = amount, y = snow line (m)
uniform vec3 uBark;
uniform vec3 uHullTint;  // colour of the terrain's distant forest
uniform vec3 uTintA[8];
uniform vec3 uTintB[8];
uniform float uBare[8];
vec3 treeLight(vec3 n, float foliage) {
  float nl = dot(n, uSunDir);
  float lam = max(nl, 0.0);
  float sun = mix(lam, nl * 0.5 + 0.5, ${FOLIAGE_WRAP.toFixed(3)} * foliage);
  vec3 l = uSunColor * sun + mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
  // night grade: wrap-lit foliage kept its day green beside the dark blue road; pull it down and cool it
  // (the terrain's distant forest hull applies the same factor, see terrain.js)
  return l * mix(vec3(1.0), ${NIGHT_FOLIAGE}, uNight);
}
vec2 treeSway(vec3 base, float seed, float height) {   // metres at the tree top
  float ph = seed * 6.2832 + base.x * 0.031 + base.z * 0.047;
  float gust = sin(uTime * 1.1 + ph) + 0.45 * sin(uTime * 2.3 + ph * 1.7);
  return vec2(0.8, 0.6) * (gust * uTreeRange.w * (0.006 + 0.005 * fract(seed * 7.31)) * height);
}
vec3 treeTint(int mi, float seed) {
  return mix(uTintA[mi], uTintB[mi], seed) * (0.84 + 0.3 * fract(seed * 13.37 + 0.31));
}
`;

const DITHER = /* glsl */ `
float treeDither(vec2 p) {
  const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  ivec2 i = ivec2(mod(p, 4.0));
  return (m[i.x + i.y * 4] + 0.5) / 16.0;
}
`;

const SNOW_RGB = 'vec3(0.78, 0.83, 0.9)';

const MESH_VERTEX = /* glsl */ `
${GLSL.uniforms}
${TREE_COMMON}
attribute vec4 aCol;    // rgb = baked ambient occlusion, a = foliage (1) / bark (0)
attribute vec4 aSeed;   // per instance: x = seed
uniform float uModel;
varying vec3 vColor;
varying vec3 vWorldPos;
varying vec3 vObj;
varying vec2 vFx;       // x = opacity of the near mesh (dither), y = winter thinning
void main() {
  int mi = int(uModel + 0.5);
  #ifdef USE_INSTANCING
    mat4 inst = instanceMatrix;
  #else
    mat4 inst = mat4(1.0);
  #endif
  mat3 im = mat3(inst);
  vec3 sc = vec3(length(im[0]), length(im[1]), length(im[2]));
  vec3 worldBase = (modelMatrix * vec4(inst[3].xyz, 1.0)).xyz;
  vec3 lp = (inst * vec4(position, 1.0)).xyz;
  lp.xz += treeSway(worldBase, aSeed.x, sc.y) * (position.y * position.y);
  float fl = aCol.a * uTreeRange.w * 0.028 * sc.x;
  float ph = aSeed.x * 40.0 + position.y * 9.0;
  lp.x += sin(uTime * 3.1 + ph + position.x * 7.0) * fl;
  lp.z += cos(uTime * 2.6 + ph + position.z * 8.0) * fl;
  vec3 n = normalize(im * (normal / (sc * sc)));
  vWorldPos = (modelMatrix * vec4(lp, 1.0)).xyz;
  vec3 alb = mix(uBark, treeTint(mi, aSeed.x), aCol.a) * aCol.rgb;
  float snow = uSnow.x * aCol.a * smoothstep(uSnow.y - 90.0, uSnow.y + 90.0, vWorldPos.y) * smoothstep(0.0, 0.6, n.y);
  alb = mix(alb, ${SNOW_RGB}, snow * 0.85);
  alb *= 1.0 - 0.24 * uWet;
  vColor = alb * treeLight(n, aCol.a);
  float d = distance(worldBase.xz, uTreeFocus.xz);
  vFx = vec2(1.0 - smoothstep(uTreeRange.x, uTreeRange.y, d), uBare[mi] * aCol.a);
  vObj = position * sc;   // metres
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(lp, 1.0));
}`;

const MESH_FRAGMENT = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
${DITHER}
varying vec3 vColor;
varying vec3 vWorldPos;
varying vec3 vObj;
varying vec2 vFx;
void main() {
  if (vFx.x <= treeDither(gl_FragCoord.xy)) discard;
  if (vFx.y > 0.0) {   // bare crown: keep a criss-cross of thin slabs, which reads as branches
    float a = abs(fract(dot(vObj, vec3(0.93, 0.31, 0.47))) - 0.5);
    float b = abs(fract(dot(vObj, vec3(-0.41, 0.52, 0.88))) - 0.5);
    if (min(a, b) > (1.0 - vFx.y) * 0.3) discard;
  }
  gl_FragColor = vec4(vsApplyFog(vColor, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const CARD_VERTEX = /* glsl */ `
${GLSL.uniforms}
${TREE_COMMON}
attribute vec4 aTree;    // height (0.25 m), half width (0.1 m), model, seed
attribute vec4 aTree2;   // cull distance (${LOD.CULL_UNIT} m), forest flag
attribute vec4 aCorner;  // lateral x, lateral z, u, v
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec4 vFx;        // x = near mesh opacity, y = far opacity, z = snow, w = winter thinning
void main() {
  vec3 worldBase = (modelMatrix * vec4(position, 1.0)).xyz;
  float d = distance(worldBase.xz, uTreeFocus.xz);
  float dd = uTreeRange.z;
  float cull = aTree2.x * ${LOD.CULL_UNIT.toFixed(1)} * dd;
  float meshFade = 1.0 - smoothstep(uTreeRange.x, uTreeRange.y, d);
  float farFade = 1.0 - smoothstep(cull - uLod.w, cull, d);
  if (meshFade > 0.999 || farFade < 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // outside the clip volume: the tree is a mesh here, or gone
    return;
  }
  float h = aTree.x * 0.25;
  float keep = clamp(1.0 - (d / dd - uLod.x) / (uLod.y - uLod.x) * (1.0 - uLod.z), uLod.z, 1.0);
  float grow = mix(1.0, min(inversesqrt(keep), ${LOD.GROW_MAX.toFixed(2)}), aTree2.y);
  float w = aTree.y * 0.1 * ${CARD.HALF_W.toFixed(3)} * grow;
  int mi = int(aTree.z + 0.5);
  float seed = aTree.w / 255.0;
  vec3 lp = position + vec3(aCorner.x * w, aCorner.w * h * ${CARD.HEIGHT.toFixed(3)}, aCorner.y * w);
  lp.xz += treeSway(worldBase, seed, h) * aCorner.w;
  vWorldPos = (modelMatrix * vec4(lp, 1.0)).xyz;
  vec2 pad = vec2(${(ATLAS.PAD / ATLAS.CELL_W).toFixed(5)}, ${(ATLAS.PAD / ATLAS.CELL_H).toFixed(5)});
  vec2 cuv = pad + vec2(aCorner.z, aCorner.w) * (1.0 - 2.0 * pad);
  float col = mod(aTree.z, ${CARD.COLS}.0);
  float row = floor(aTree.z / ${CARD.COLS}.0 + 0.01);
  vUv = vec2((col + cuv.x) / ${CARD.COLS}.0, (row + cuv.y) / ${CARD.ROWS}.0);
  vec3 tc = cameraPosition - worldBase;
  tc.y = 0.0;
  vec3 n = normalize(normalize(tc + vec3(0.001, 0.0, 0.0)) * 0.6 + vec3(0.0, 0.8, 0.0));
  vLight = treeLight(n, 1.0);
  vTint = mix(treeTint(mi, seed), uHullTint, aTree2.y * 0.85 * smoothstep(450.0, 1350.0, d / dd));
  float snow = uSnow.x * smoothstep(uSnow.y - 90.0, uSnow.y + 90.0, worldBase.y + h * 0.6);
  vFx = vec4(meshFade, farFade, snow, uBare[mi]);
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(lp, 1.0));
}`;

const CARD_FRAGMENT = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
${DITHER}
uniform sampler2D uAtlas;
uniform vec3 uBark;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec4 vFx;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  if (t.a < 0.5) discard;
  float th = treeDither(gl_FragCoord.xy);
  if (vFx.x > th || vFx.y <= th) discard;
  if (vFx.w > 0.0 && t.g > 0.5 && t.b < vFx.w) discard;
  vec3 alb = mix(uBark, vTint, t.g) * (t.r * 2.0);
  alb = mix(alb, ${SNOW_RGB}, vFx.z * t.b * t.g * 0.85 * (1.0 - step(0.001, vFx.w)));
  alb *= 1.0 - 0.24 * uWet;
  gl_FragColor = vec4(vsApplyFog(alb * vLight, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const SHADOW_VERTEX = /* glsl */ `
${GLSL.uniforms}
${GLSL.decal}
uniform vec3 uTreeFocus;
uniform vec4 uTreeRange;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec3 worldBase = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float d = distance(worldBase.xz, uTreeFocus.xz) / uTreeRange.z;
  vAlpha = (1.0 - smoothstep(${(SHADOW_RANGE * 0.72).toFixed(1)}, ${SHADOW_RANGE.toFixed(1)}, d)) * (1.0 - 0.8 * uNight) * (1.0 - 0.35 * uWet);
  vUv = uv;
  gl_Position = projectionMatrix * vsDecalLift(modelViewMatrix * (instanceMatrix * vec4(position, 1.0)), 0.05);
}`;

const SHADOW_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
void main() {
  // blending happens in linear light (sRGB target): 0.8 at the centre is about half as bright on screen
  float a = (1.0 - smoothstep(0.1, 1.0, length(vUv * 2.0 - 1.0))) * 0.8 * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.015, 0.03, 0.025, a);
}`;

// ---------------------------------------------------------------------------------------------
// kit: models, atlas, materials (shared by the game system and tools/tree_viewer)

/**
 * -> { models, atlas, texture, uniforms, geometries[8], meshMaterials[8], cardMaterial, shadowMaterial,
 *      shadowGeometry, setSeason(name), season, dispose() }
 */
export function createTreeKit() {
  const models = buildTreeModels();
  const atlas = makeTreeAtlas();
  const texture = new THREE.DataTexture(atlas.data, atlas.width, atlas.height, THREE.RGBAFormat);
  texture.mipmaps = atlas.mipmaps.map((m) => ({ data: m.data, width: m.width, height: m.height }));
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.NoColorSpace; // data channels, not colour
  texture.needsUpdate = true;

  const tintA = MODELS.map(() => new THREE.Color());
  const tintB = MODELS.map(() => new THREE.Color());
  const uniforms = {
    ...sharedUniforms,
    uTreeFocus: { value: new THREE.Vector3() },
    uTreeRange: { value: new THREE.Vector4(LOD.NEAR - LOD.NEAR_FADE, LOD.NEAR, 1, 1) },
    uLod: { value: new THREE.Vector4(LOD.D0, LOD.D1, LOD.KMIN, LOD.MID_FADE) },
    uSnow: { value: new THREE.Vector2(0, SNOW_LINE) },
    uBark: { value: new THREE.Color(BARK) },
    uHullTint: { value: new THREE.Color(HULL_TINT) },
    uTintA: { value: tintA },
    uTintB: { value: tintB },
    uBare: { value: MODELS.map(() => 0) },
    uAtlas: { value: texture },
  };

  const geometries = models.map((m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(m.color, 4, true));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.6);
    return g;
  });
  const meshMaterials = models.map(
    (m) => new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uModel: { value: m.id } },
      vertexShader: MESH_VERTEX,
      fragmentShader: MESH_FRAGMENT,
    }),
  );
  const cardMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: CARD_VERTEX,
    fragmentShader: CARD_FRAGMENT,
    side: THREE.DoubleSide,
  });
  const shadowMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SHADOW_VERTEX,
    fragmentShader: SHADOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const shadowGeometry = new THREE.BufferGeometry();
  shadowGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
  shadowGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
  shadowGeometry.setIndex([0, 1, 2, 0, 2, 3]);

  const kit = {
    models, atlas, texture, uniforms, geometries, meshMaterials, cardMaterial, shadowMaterial, shadowGeometry,
    season: 'spring',
    setSeason(name) {
      const s = SEASONS[name] || SEASONS.spring;
      kit.season = SEASONS[name] ? name : 'spring';
      for (let i = 0; i < MODELS.length; i++) {
        tintA[i].setHex(s.a[i]);
        tintB[i].setHex(s.b[i]);
        uniforms.uBare.value[i] = s.bare[i];
      }
      uniforms.uSnow.value.x = s.snow;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of meshMaterials) m.dispose();
      cardMaterial.dispose();
      shadowMaterial.dispose();
      shadowGeometry.dispose();
      texture.dispose();
    },
  };
  kit.setSeason('spring');
  return kit;
}

// ---------------------------------------------------------------------------------------------
// system

const ST_NEW = 0; // waiting for its block
const ST_QUEUED = 1; // ready to assemble
const ST_READY = 2;
// road cache bits per tree
const RD_SURFACE = 3; // 0 unknown, 1 off road, 2 sidewalk, 3 carriageway (tree is skipped)
const RD_NEAREST = 4; // nearest-road test done
const RD_SOLID = 8; // within ROAD_COLLIDE_DIST of a road edge

export function create(game) {
  const dataDir = (game.params.get('treesData') || 'trees').replace(/[^\w-]/g, '');
  const index = { loaded: false, blocks: new Set() };
  const blocks = new Map(); // "bx_bz" -> { key, bx, bz, state, data, used }
  const tiles = new Map(); // tz * 128 + tx -> tile
  const tileList = []; // same tiles, for allocation-free iteration
  const queue = []; // tiles in ST_QUEUED
  let kit = null;
  let group = null; // near meshes + shadows, positioned at a snapped origin near the focus
  const near = []; // per model: { mesh, matrix (Float32Array), seed (Uint8Array), count }
  let shadows = null;
  const col = {
    n: 0, x: new Float32Array(MAX_COLLIDERS), z: new Float32Array(MAX_COLLIDERS), half: new Float32Array(MAX_COLLIDERS),
    y0: new Float32Array(MAX_COLLIDERS), y1: new Float32Array(MAX_COLLIDERS),
  };
  const hist = new Float32Array(96);
  const _surf = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
  const _near = { edge: null, t: 0, x: 0, y: 0, z: 0, yaw: 0, dist: 0 };

  let dd = 1;
  let scanTimer = 0;
  let scanId = 0;
  let boost = BOOST_SECONDS;
  let nearDirty = true;
  let nearRetry = 0;
  let rangesDirty = true;
  let nearX = Infinity, nearZ = Infinity; // focus at the last instance rebuild
  let rangeX = Infinity, rangeZ = Infinity; // focus at the last draw-range update
  let nearEnd = LOD.NEAR; // effective near radius (shrinks under the triangle budget)
  let roadEpoch = 1;
  let disposed = false;
  const st = {
    blocks: 0, tiles: 0, pending: 0, near: 0, nearTris: 0, cards: 0, cardTris: 0, cardTiles: 0, shadows: 0,
    colliders: 0, dataTrees: 0, infill: 0, skippedWater: 0, skippedRoad: 0, overflow: 0, nearRadius: LOD.NEAR,
    season: 'spring', buildMs: 0,
  };

  const heightAt = (x, z) => game.world.heightAt(x, z);
  const drawDistance = () => Math.min(1.5, Math.max(0.5, Number(game.settings?.get('drawDistance')) || 1));

  // --- blocks ------------------------------------------------------------------------------------
  function requestBlock(bx, bz) {
    const key = bx + '_' + bz;
    const blk = { key, bx, bz, state: 'loading', data: null };
    blocks.set(key, blk);
    const cx = -HALF + bx * BLOCK + BLOCK / 2, cz = -HALF + bz * BLOCK + BLOCK / 2;
    netQueue
      .add(
        () => fetchBin(dataUrl(`${dataDir}/${key}.bin`)),
        () => Math.hypot(game.focus.x - cx, game.focus.z - cz),
        () => !disposed && blocks.get(key) === blk,
      )
      .then((buf) => {
        if (disposed || blocks.get(key) !== blk) return;
        blk.data = decodeTrees(buf);
        blk.state = 'ready';
        st.blocks++;
        game.events.emit('blockLoaded', { layer: 'trees', key });
      })
      .catch((err) => {
        if (err && err.cancelled) return;
        blk.state = 'failed';
        console.warn(`[trees] block ${key} failed: ${err && err.message}`);
      });
    return blk;
  }

  // --- tiles -------------------------------------------------------------------------------------
  function disposeTile(tile) {
    if (tile.mesh) {
      game.scene.remove(tile.mesh);
      tile.mesh.geometry.dispose();
      tile.mesh = null;
    }
    tiles.delete(tile.key);
    const i = tileList.indexOf(tile);
    if (i >= 0) tileList.splice(i, 1);
    const q = queue.indexOf(tile);
    if (q >= 0) queue.splice(q, 1);
    tile.state = -1;
    nearDirty = true;
  }

  function scan() {
    const fx = game.focus.x, fz = game.focus.z;
    const R = LOD.MID * dd + 16;
    const id = ++scanId;
    const tx0 = Math.max(0, Math.floor((fx - R + HALF) / TILE)), tx1 = Math.min(127, Math.floor((fx + R + HALF) / TILE));
    const tz0 = Math.max(0, Math.floor((fz - R + HALF) / TILE)), tz1 = Math.min(127, Math.floor((fz + R + HALF) / TILE));
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const x0 = -HALF + tx * TILE, z0 = -HALF + tz * TILE;
        if (distToBoxXZ(fx, fz, x0, z0, x0 + TILE, z0 + TILE) > R) continue;
        const key = tz * 128 + tx;
        let tile = tiles.get(key);
        if (!tile) {
          tile = { key, tx, tz, x0, z0, state: ST_NEW, t: null, mesh: null, road: null, sy: null, roadEpoch: 0, seen: 0 };
          tiles.set(key, tile);
          tileList.push(tile);
        }
        tile.seen = id;
        if (tile.state === ST_NEW) {
          const bkey = (tx >> 2) + '_' + (tz >> 2);
          let ok = true;
          if (index.blocks.has(bkey)) {
            const blk = blocks.get(bkey) || requestBlock(tx >> 2, tz >> 2);
            ok = blk.state !== 'loading';
          }
          if (ok) {
            tile.state = ST_QUEUED;
            queue.push(tile);
          }
        }
      }
    }
    for (let i = tileList.length - 1; i >= 0; i--) {
      const tile = tileList[i];
      if (tile.seen === id) continue;
      if (distToBoxXZ(fx, fz, tile.x0, tile.z0, tile.x0 + TILE, tile.z0 + TILE) > R + TILE_KEEP) disposeTile(tile);
    }
    for (const blk of blocks.values()) {
      const bx0 = -HALF + blk.bx * BLOCK, bz0 = -HALF + blk.bz * BLOCK;
      if (distToBoxXZ(fx, fz, bx0, bz0, bx0 + BLOCK, bz0 + BLOCK) > R + BLOCK_KEEP) {
        blocks.delete(blk.key);
        if (blk.state === 'ready') {
          st.blocks--;
          game.events.emit('blockUnloaded', { layer: 'trees', key: blk.key });
        }
      }
    }
    st.tiles = tileList.length;
    st.pending = queue.length;
  }

  function buildTile(tile) {
    const terrain = game.world.terrain;
    const blk = blocks.get((tile.tx >> 2) + '_' + (tile.tz >> 2));
    const data = blk && blk.state === 'ready' ? blk.data : null;
    const lt = (tile.tz & 3) * 4 + (tile.tx & 3);
    const t = assembleTile({
      tx: tile.tx, tz: tile.tz, originX: tile.x0, originZ: tile.z0,
      data, start: data ? data.tileStart[lt] : 0, end: data ? data.tileStart[lt + 1] : 0,
      dataOffsetX: -(tile.tx & 3) * TILE, dataOffsetZ: -(tile.tz & 3) * TILE,
      canopy: terrain?.canopy ?? null, landclass: terrain?.landclass ?? null, heightAt,
    });
    tile.t = t;
    tile.state = ST_READY;
    tile.road = null;
    tile.sy = null;
    st.dataTrees += t.dataCount;
    st.infill += t.infillCount;
    st.skippedWater += t.skippedWater;
    if (t.cardCount > 0) {
      const b = buildCardBatch(t, SINK);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
      g.setAttribute('aTree', new THREE.BufferAttribute(b.tree, 4, false));
      g.setAttribute('aTree2', new THREE.BufferAttribute(b.tree2, 4, false));
      g.setAttribute('aCorner', new THREE.BufferAttribute(b.corner, 4, true));
      g.setIndex(new THREE.BufferAttribute(b.index, 1));
      const hy = (b.maxY - b.minY) / 2;
      g.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(TILE / 2, b.minY + hy, TILE / 2),
        Math.hypot(TILE * 0.7072, hy) + 32,
      );
      g.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(g, kit.cardMaterial);
      mesh.position.set(tile.x0, 0, tile.z0);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.visible = false;
      mesh.name = `trees:${tile.tx}_${tile.tz}`;
      game.scene.add(mesh);
      tile.mesh = mesh;
    }
    rangesDirty = true;
    const fx = game.focus.x, fz = game.focus.z;
    if (distToBoxXZ(fx, fz, tile.x0, tile.z0, tile.x0 + TILE, tile.z0 + TILE) < LOD.NEAR * dd + NEAR_MARGIN) nearDirty = true;
  }

  function pumpBuilds() {
    if (!queue.length) return;
    const terrain = game.world.terrain;
    if (terrain && terrain.ready === false) return;
    const budget = boost > 0 ? BUILD_BUDGET_BOOST_MS : BUILD_BUDGET_MS;
    const t0 = performance.now();
    const fx = game.focus.x, fz = game.focus.z;
    do {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < queue.length; i++) {
        const q = queue[i];
        const d = distToBoxXZ(fx, fz, q.x0, q.z0, q.x0 + TILE, q.z0 + TILE);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const tile = queue[best];
      queue[best] = queue[queue.length - 1];
      queue.pop();
      try {
        buildTile(tile);
      } catch (err) {
        tile.state = ST_READY;
        tile.t = null;
        console.error(`[trees] tile ${tile.tx}_${tile.tz} failed`, err);
      }
    } while (queue.length && performance.now() - t0 < budget);
    st.buildMs = Math.round((performance.now() - t0) * 100) / 100;
    st.pending = queue.length;
  }

  // --- mid range: card draw ranges ---------------------------------------------------------------
  function updateRanges() {
    const fx = game.focus.x, fz = game.focus.z;
    rangeX = fx;
    rangeZ = fz;
    rangesDirty = false;
    let cards = 0, shown = 0;
    for (let i = 0; i < tileList.length; i++) {
      const tile = tileList[i];
      if (!tile.mesh) continue;
      const dmin = Math.max(0, distToBoxXZ(fx, fz, tile.x0, tile.z0, tile.x0 + TILE, tile.z0 + TILE) - RANGE_UPDATE_DIST);
      const n = Math.min(cardsWithin(tile.t, dmin / dd), tile.mesh.geometry.index.count / 12);
      tile.mesh.geometry.setDrawRange(0, n * 12);
      tile.mesh.visible = n > 0;
      if (n > 0) {
        cards += n;
        shown++;
      }
    }
    st.cards = cards;
    st.cardTris = cards * 4;
    st.cardTiles = shown;
  }

  // --- near range: instances, shadows, colliders -------------------------------------------------
  function classify(tile, i, wx, wz, y, wantNearest) {
    const roads = game.world.roads;
    let s = tile.road[i];
    if (!(s & RD_SURFACE)) {
      s |= 1;
      tile.sy[i] = y + 0.05;
      if (roads.surfaceAt(wx, wz, y + 0.6, _surf) && _surf.y > y - 2.5) {
        s = (s & ~RD_SURFACE) | (_surf.sidewalk ? 2 : 3);
        tile.sy[i] = Math.max(tile.sy[i], _surf.y + 0.03);
      }
      // a tree rooted inside a closed road tube (its ground is below the tube roof) would poke through the wall
      const tubes = roads.tubes;
      if ((s & RD_SURFACE) !== 3 && tubes && tubes.length) {
        const r = tile.t.r[i];
        for (let k = 0; k < tubes.length; k++) {
          const t = tubes[k];
          const ux = wx - t.ax, uz = wz - t.az;
          const along = ux * t.dx + uz * t.dz;
          if (along < -r || along > t.len + r) continue;
          if (Math.abs(ux * t.dz - uz * t.dx) < t.hw + r && y < t.yTop) {
            s = (s & ~RD_SURFACE) | 3;
            break;
          }
        }
      }
    }
    if (wantNearest && !(s & RD_NEAREST)) {
      s |= RD_NEAREST;
      const hit = roads.nearest(wx, wz, 30, null, _near);
      if (hit) {
        const edgeDist = hit.dist - hit.edge.width * 0.5;
        if (edgeDist <= ROAD_COLLIDE_DIST && Math.abs(hit.y - y) < 3) s |= RD_SOLID;
        // a blob that reaches the kerb floats at sidewalk level, or the road would swallow it
        if (edgeDist <= tile.t.r[i] * SHADOW_SCALE + 2.2 && Math.abs(hit.y - y) < 1.5) tile.sy[i] = Math.max(tile.sy[i], hit.y + 0.18);
      }
    }
    tile.road[i] = s;
    return s;
  }

  function rebuildNear() {
    const fx = game.focus.x, fz = game.focus.z;
    nearX = fx;
    nearZ = fz;
    nearDirty = false;
    const nominal = LOD.NEAR * dd;
    const listR = nominal + NEAR_MARGIN;
    const listR2 = listR * listR;
    const roads = game.world.roads;
    const roadsOk = !!(roads && roads.surfaceAt && roads.nearest && (!roads.readyAround || roads.readyAround(fx, fz, listR)));
    if (roads && !roadsOk) nearRetry = ROAD_RETRY;
    // tubes are grouped a frame after their road block arrives: classify again when the set changes
    const tubeSig = roads && roads.tubes ? roads.tubes.length : 0;
    if (tubeSig !== lastTubeSig) {
      lastTubeSig = tubeSig;
      roadEpoch++;
    }
    const tris = kit.models;

    // pass 1: triangles per distance bin -> effective radius under the budget
    hist.fill(0);
    for (let k = 0; k < tileList.length; k++) {
      const tile = tileList[k];
      const t = tile.t;
      if (tile.state !== ST_READY || !t || !t.count) continue;
      if (distToBoxXZ(fx, fz, tile.x0, tile.z0, tile.x0 + TILE, tile.z0 + TILE) > listR) continue;
      const ox = tile.x0 - fx, oz = tile.z0 - fz;
      for (let i = 0; i < t.count; i++) {
        const dx = t.x[i] + ox, dz = t.z[i] + oz;
        const d2 = dx * dx + dz * dz;
        if (d2 > listR2) continue;
        hist[(Math.sqrt(d2) / NEAR_BIN) | 0] += tris[t.model[i]].triangles;
      }
    }
    let radius = listR;
    let acc = 0;
    for (let b = 0; b * NEAR_BIN < listR; b++) {
      acc += hist[b];
      if (acc > NEAR_TRI_BUDGET) {
        radius = Math.max(60, b * NEAR_BIN);
        break;
      }
    }
    nearEnd = Math.min(nominal, radius - Math.min(NEAR_MARGIN, radius * 0.1));
    const fillR2 = Math.min(listR, radius) ** 2;

    // pass 2: fill the instance buffers
    const gx = Math.round(fx / 256) * 256, gz = Math.round(fz / 256) * 256;
    group.position.set(gx, 0, gz);
    group.updateMatrix();
    for (let m = 0; m < near.length; m++) near[m].count = 0;
    let nShadow = 0;
    col.n = 0;
    let skipped = 0, overflow = 0, total = 0, totalTris = 0;
    const shadowR2 = (SHADOW_RANGE * dd) ** 2;
    const collideR2 = COLLIDE_RANGE * COLLIDE_RANGE;
    const classifyR2 = Math.max(shadowR2, collideR2);
    const sm = shadows.instanceMatrix.array;
    for (let k = 0; k < tileList.length; k++) {
      const tile = tileList[k];
      const t = tile.t;
      if (tile.state !== ST_READY || !t || !t.count) continue;
      if (distToBoxXZ(fx, fz, tile.x0, tile.z0, tile.x0 + TILE, tile.z0 + TILE) > listR) continue;
      if (roadsOk) {
        if (!tile.road) {
          tile.road = new Uint8Array(t.count);
          tile.sy = new Float32Array(t.count);
          tile.roadEpoch = roadEpoch;
        } else if (tile.roadEpoch !== roadEpoch) {
          tile.road.fill(0);
          tile.roadEpoch = roadEpoch;
        }
      }
      const ox = tile.x0 - fx, oz = tile.z0 - fz;
      const lx = tile.x0 - gx, lz = tile.z0 - gz;
      for (let i = 0; i < t.count; i++) {
        const dx = t.x[i] + ox, dz = t.z[i] + oz;
        const d2 = dx * dx + dz * dz;
        if (d2 > fillR2) continue;
        const mi = t.model[i];
        const y = t.y[i];
        const street = mi === 4 || mi === 5;
        let rs = 0;
        if (roadsOk) {
          rs = classify(tile, i, tile.x0 + t.x[i], tile.z0 + t.z[i], y, d2 < classifyR2 && mi !== SHRUB_MODEL);
          if ((rs & RD_SURFACE) === 3) {
            skipped++;
            continue;
          }
        }
        const N = near[mi];
        if (N.count >= N.cap) {
          overflow++;
          continue;
        }
        const r = t.r[i], h = t.h[i];
        const a = (t.seed[i] / 256) * 6.2832 + i;
        const c = Math.cos(a) * r, s = Math.sin(a) * r;
        const o = N.count * 16;
        const M = N.matrix;
        M[o] = c; M[o + 1] = 0; M[o + 2] = -s; M[o + 3] = 0;
        M[o + 4] = 0; M[o + 5] = h; M[o + 6] = 0; M[o + 7] = 0;
        M[o + 8] = s; M[o + 9] = 0; M[o + 10] = c; M[o + 11] = 0;
        M[o + 12] = t.x[i] + lx; M[o + 13] = y - SINK; M[o + 14] = t.z[i] + lz; M[o + 15] = 1;
        N.seed[N.count * 4] = t.seed[i];
        N.count++;
        total++;
        totalTris += tris[mi].triangles;
        // blob shadows: street and cherry trees, and every other tree that stands beside a road
        if (d2 < shadowR2 && nShadow < MAX_SHADOWS && (street || rs & RD_SOLID || (rs & RD_SURFACE) === 2)) {
          const q = nShadow * 16;
          const rr = Math.min(r * SHADOW_SCALE, SHADOW_MAX_R);
          sm[q] = rr; sm[q + 1] = 0; sm[q + 2] = 0; sm[q + 3] = 0;
          sm[q + 4] = 0; sm[q + 5] = 1; sm[q + 6] = 0; sm[q + 7] = 0;
          sm[q + 8] = 0; sm[q + 9] = 0; sm[q + 10] = rr; sm[q + 11] = 0;
          sm[q + 12] = t.x[i] + lx; sm[q + 13] = roadsOk ? tile.sy[i] : y + 0.05; sm[q + 14] = t.z[i] + lz; sm[q + 15] = 1;
          nShadow++;
        }
        // trunk colliders: trees beside a road (without road data: street and cherry trees)
        if (d2 < collideR2 && mi !== SHRUB_MODEL && col.n < MAX_COLLIDERS && (roadsOk ? rs & RD_SOLID || (rs & RD_SURFACE) === 2 : street)) {
          const n = col.n++;
          col.x[n] = tile.x0 + t.x[i];
          col.z[n] = tile.z0 + t.z[i];
          col.half[n] = trunkHalf(h, r);
          col.y0[n] = y - 0.5;
          col.y1[n] = y + Math.min(4, h * 0.45);
        }
      }
    }
    for (let m = 0; m < near.length; m++) {
      const N = near[m];
      N.mesh.count = N.count;
      N.mesh.visible = N.count > 0;
      if (N.count) {
        const im = N.mesh.instanceMatrix;
        im.clearUpdateRanges();
        im.addUpdateRange(0, N.count * 16);
        im.needsUpdate = true;
        const sa = N.seedAttr;
        sa.clearUpdateRanges();
        sa.addUpdateRange(0, N.count * 4);
        sa.needsUpdate = true;
      }
    }
    shadows.count = nShadow;
    shadows.visible = nShadow > 0;
    if (nShadow) {
      shadows.instanceMatrix.clearUpdateRanges();
      shadows.instanceMatrix.addUpdateRange(0, nShadow * 16);
      shadows.instanceMatrix.needsUpdate = true;
    }
    st.near = total;
    st.nearTris = totalTris;
    st.shadows = nShadow;
    st.colliders = col.n;
    st.skippedRoad = skipped;
    st.overflow = overflow;
    st.nearRadius = Math.round(nearEnd);
  }

  function pushSeg(out, n, x1, z1, x2, z2, y0, y1) {
    let s = out[n];
    if (!s) s = out[n] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
    s.x1 = x1; s.z1 = z1; s.x2 = x2; s.z2 = z2; s.y0 = y0; s.y1 = y1;
    return n + 1;
  }
  function queryObstacles(minX, minZ, maxX, maxZ, out, count = 0) {
    for (let i = 0; i < col.n; i++) {
      const x = col.x[i], z = col.z[i], h = col.half[i];
      if (x + h < minX || x - h > maxX || z + h < minZ || z - h > maxZ) continue;
      const y0 = col.y0[i], y1 = col.y1[i];
      count = pushSeg(out, count, x - h, z - h, x + h, z - h, y0, y1);
      count = pushSeg(out, count, x + h, z - h, x + h, z + h, y0, y1);
      count = pushSeg(out, count, x + h, z + h, x - h, z + h, y0, y1);
      count = pushSeg(out, count, x - h, z + h, x - h, z - h, y0, y1);
    }
    return count;
  }

  // --- events ------------------------------------------------------------------------------------
  const onTeleport = () => {
    boost = BOOST_SECONDS;
    scanTimer = 0;
  };
  const onSetting = ({ key, value }) => {
    if (key === 'season') sys.setSeason(value);
    else if (key === 'drawDistance') {
      nearDirty = true;
      rangesDirty = true;
      scanTimer = 0;
    }
  };
  let lastTubeSig = 0;
  const onBlock = ({ layer }) => {
    if (layer !== 'roads') return;
    roadEpoch++;
    nearRetry = ROAD_RETRY;
  };

  const sys = {
    name: 'trees',
    tiles,
    get kit() {
      return kit;
    },
    get season() {
      return kit ? kit.season : 'spring';
    },
    setSeason(name) {
      if (!kit) return;
      kit.setSeason(name);
      st.season = kit.season;
    },
    queryObstacles,

    async init() {
      game.world.trees = sys;
      const saved = game.settings?.define?.('season', 'spring');
      const season = game.params.get('season') || saved || 'spring';
      kit = createTreeKit();
      sys.setSeason(season);

      group = new THREE.Group();
      group.name = 'trees:near';
      group.matrixAutoUpdate = false;
      for (const m of kit.models) {
        const cap = CAPACITY[m.id];
        const mesh = new THREE.InstancedMesh(kit.geometries[m.id], kit.meshMaterials[m.id], cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const seed = new Uint8Array(cap * 4);
        const seedAttr = new THREE.InstancedBufferAttribute(seed, 4, true);
        seedAttr.setUsage(THREE.DynamicDrawUsage);
        kit.geometries[m.id].setAttribute('aSeed', seedAttr);
        mesh.count = 0;
        mesh.visible = false;
        mesh.frustumCulled = false; // the instances surround the focus
        mesh.matrixAutoUpdate = false;
        mesh.name = 'trees:' + m.name;
        group.add(mesh);
        near.push({ mesh, matrix: mesh.instanceMatrix.array, seed, seedAttr, count: 0, cap });
      }
      shadows = new THREE.InstancedMesh(kit.shadowGeometry, kit.shadowMaterial, MAX_SHADOWS);
      shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      shadows.count = 0;
      shadows.visible = false;
      shadows.frustumCulled = false;
      shadows.matrixAutoUpdate = false;
      shadows.renderOrder = 2;
      shadows.name = 'trees:shadows';
      group.add(shadows);
      game.scene.add(group);

      game.world.colliderProviders.push(sys);
      game.events.on('teleport', onTeleport);
      game.events.on('settingsChanged', onSetting);
      game.events.on('blockLoaded', onBlock);
      game.events.on('blockUnloaded', onBlock);

      const idx = await fetchJSONOptional(dataUrl(`${dataDir}/index.json`), null);
      if (idx && Array.isArray(idx.blocks)) {
        for (const key of idx.blocks) index.blocks.add(key);
        index.loaded = true;
      } else {
        console.warn(`[trees] data/${dataDir}/index.json missing: only procedural forest infill is drawn`);
      }
      dd = drawDistance();
      scan();
    },

    update(dt) {
      if (!kit || disposed) return;
      const nd = drawDistance();
      if (nd !== dd) {
        dd = nd;
        nearDirty = true;
        rangesDirty = true;
        scanTimer = 0;
      }
      if (boost > 0) boost -= dt;
      scanTimer -= dt;
      if (scanTimer <= 0) {
        scanTimer = SCAN_INTERVAL;
        scan();
      }
      pumpBuilds();

      const fx = game.focus.x, fz = game.focus.z;
      if (nearRetry > 0) {
        nearRetry -= dt;
        if (nearRetry <= 0) nearDirty = true;
      }
      const mdx = fx - nearX, mdz = fz - nearZ;
      if (nearDirty || mdx * mdx + mdz * mdz > NEAR_REBUILD_DIST * NEAR_REBUILD_DIST) rebuildNear();
      const rdx = fx - rangeX, rdz = fz - rangeZ;
      if (rangesDirty || rdx * rdx + rdz * rdz > RANGE_UPDATE_DIST * RANGE_UPDATE_DIST) updateRanges();

      const u = kit.uniforms;
      u.uTreeFocus.value.set(fx, game.focus.y, fz);
      u.uTreeRange.value.set(nearEnd - LOD.NEAR_FADE * Math.min(1, nearEnd / LOD.NEAR), nearEnd, dd, 1 + 0.9 * sharedUniforms.uWet.value);
      if (!game.systems.sky) sharedUniforms.uTime.value = game.time.sim; // nobody else animates it
    },

    stats() {
      return st;
    },

    dispose() {
      disposed = true;
      game.events.off?.('teleport', onTeleport);
      game.events.off?.('settingsChanged', onSetting);
      game.events.off?.('blockLoaded', onBlock);
      game.events.off?.('blockUnloaded', onBlock);
      const ps = game.world.colliderProviders;
      const pi = ps.indexOf(sys);
      if (pi >= 0) ps.splice(pi, 1);
      for (let i = tileList.length - 1; i >= 0; i--) disposeTile(tileList[i]);
      blocks.clear();
      if (group) {
        game.scene.remove(group);
        for (const N of near) N.mesh.dispose();
        shadows.dispose();
      }
      if (kit) kit.dispose();
      if (game.world.trees === sys) game.world.trees = null;
    },
  };
  return sys;
}
