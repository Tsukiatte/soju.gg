// Pedestrians of the ambient-life system: up to 60 PS2-style low-poly people in ONE instanced draw call,
// walking the sidewalk strips of the loaded road graph around the player.
//
// A pedestrian is a pure function of (road edge id, side, index, life clock): it paces up and down its
// strip (kerb to kerb of one block face), waits at the corners facing the street, and never leaves the
// sidewalk (strip centre = carriageway half-width + 1 m, +0.15 m high; see docs/ARCHITECTURE.md 2.4).
// Scenery only: no collision. When a moving car comes close they shuffle back towards the building line.
// Umbrellas come out when game.systems.sky.weather === 'rain'. Nothing is drawn until roads are loaded.
//
// Public surface: createPedestrians(game) -> { meshes, update(t, ax, az, dt), stats, dispose() }
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';
import { buildModel, PERSON } from '../mesh/lifeModels.js';
import { hash1, hash2i, smooth, TAU } from './common.js';

const MAX_PEDS = 60;
const RANGE = 125; // m: pedestrians exist within this distance of the focus (scaled in over the last 25 m)
const RESCAN_S = 1.0; // s between candidate rebuilds
const RESCAN_MOVE = 30; // m of focus travel that forces a rebuild
const DENSITY = 1 / 26; // people per metre of sidewalk in a dense urban block (day)
const MAX_PER_SIDE = 5;
const SIDEWALK_OFFSET = 1.0; // strip centre beyond the kerb
const SIDEWALK_HEIGHT = 0.15;
const STRIDE = 1.45; // m per walk cycle
const DWELL = 0.22; // fraction of a strip traverse spent waiting at each corner
const FLAG_TUNNEL = 1 << 2;
const FLAG_SW_L = 1 << 11;
const FLAG_SW_R = 1 << 12;
const MAX_CARS = 16;
const POOL = 320;

// densities per land class (docs/ARCHITECTURE.md 2.1)
const LC_FACTOR = [0.1, 0, 0, 1.0, 0.3, 0.4, 0.08, 0.05, 0.3, 0.05, 0.05, 0.35, 0.4, 0.05, 0.1, 0.08];

const lin = (hex) => {
  const f = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [f(((hex >> 16) & 255) / 255), f(((hex >> 8) & 255) / 255), f((hex & 255) / 255)];
};
const SHIRTS = [0xb8322a, 0x2a5a9a, 0x2f7a4a, 0xd8b030, 0xe8e6de, 0x23262c, 0x7a4a8a, 0xd0703a, 0x3a8a9a, 0x8a8f94, 0xc04a6a, 0x4a5a2a].map(lin);
const PANTS = [0x23304a, 0x1b1d22, 0x4a4438, 0x6a6e74, 0x2a3a5a, 0x5a4030].map(lin);
const SKINS = [0xe8b896, 0xc98e66, 0x9a6a48, 0xf0c8a8, 0x6a4630].map(lin);
const HAIRS = [0x1a1512, 0x3a2a1c, 0x6a4a2a, 0xb89a5a, 0x8a8a8a, 0x231a16].map(lin);

const VERT = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute float aPart;      // colour slot + 8 * limb
attribute vec4 iPos;        // xyz relative to the mesh, w = yaw
attribute vec4 iAnim;       // walk phase (rad), swing amplitude, umbrella 0/1, scale
attribute vec3 iShirt;
attribute vec3 iPants;
attribute vec3 iSkin;
attribute vec3 iHair;
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vWorldPos;
void main() {
  float limb = floor(aPart / 8.0 + 0.01);
  float slot = aPart - limb * 8.0;
  vec3 p = position;
  vec3 n = normal;
  float sw = sin(iAnim.x) * iAnim.y;
  if (limb > 0.5) {
    float ang = limb < 1.5 ? sw : limb < 2.5 ? -sw : limb < 3.5 ? -sw * 0.8 : sw * 0.8;
    float pivot = limb < 2.5 ? ${PERSON.HIP_Y.toFixed(3)} : ${PERSON.SHOULDER_Y.toFixed(3)};
    float c = cos(ang), s = sin(ang);
    float y = p.y - pivot;
    p = vec3(p.x, pivot + y * c - p.z * s, y * s + p.z * c);
    n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
  }
  p.y += abs(cos(iAnim.x)) * 0.035 * iAnim.y;
  if (slot > 4.5 && iAnim.z < 0.5) p = vec3(0.0, 1.2, 0.0);     // umbrella folded away
  p *= iAnim.w;
  float cy = cos(iPos.w), sy = sin(iPos.w);
  vec3 pw = vec3(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy) + iPos.xyz;
  vec3 nw = vec3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);
  vec3 umb = mix(vec3(0.03, 0.03, 0.04), iShirt, step(0.55, fract(iHair.r * 91.7 + iSkin.g * 53.3)));
  vCol = slot < 0.5 ? iSkin : slot < 1.5 ? iHair : slot < 2.5 ? iShirt : slot < 3.5 ? iPants : slot < 4.5 ? vec3(0.03, 0.03, 0.035) : umb;
  vLight = vsLight(normalize(nw));
  vWorldPos = (modelMatrix * vec4(pw, 1.0)).xyz;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(pw, 1.0));
}`;

const FRAG = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vCol;
varying vec3 vLight;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vCol * vLight, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const _s = { x: 0, y: 0, z: 0, yaw: 0 };

export function createPedestrians(game) {
  const model = buildModel('person', 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(model.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(model.normal, 3, true));
  geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(model.part), 1));
  geo.setIndex(new THREE.BufferAttribute(model.index, 1));
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const iAnim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const iShirt = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 3), 3);
  const iPants = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 3), 3);
  const iSkin = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 3), 3);
  const iHair = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PEDS * 3), 3);
  geo.setAttribute('iPos', iPos);
  geo.setAttribute('iAnim', iAnim);
  geo.setAttribute('iShirt', iShirt);
  geo.setAttribute('iPants', iPants);
  geo.setAttribute('iSkin', iSkin);
  geo.setAttribute('iHair', iHair);
  geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const material = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms }, vertexShader: VERT, fragmentShader: FRAG });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'life-pedestrians';
  mesh.visible = false;

  // candidate pool (pre-allocated): one entry per potential pedestrian near the focus
  const pool = [];
  for (let i = 0; i < POOL; i++) pool.push({ edge: null, side: 1, sA: 0, usable: 0, speed: 1.3, phase: 0, lane: 0, seed: 0, d2: 0 });
  let poolN = 0;
  let active = 0;
  let scanTimer = 0;
  let scanX = 1e9;
  let scanZ = 1e9;
  let umbrellas = false;
  const carX = new Float64Array(MAX_CARS);
  const carZ = new Float64Array(MAX_CARS);
  let cars = 0;
  const stats = { peds: 0, candidates: 0, triangles: 0 };
  const byDist = (a, b) => a.d2 - b.d2;

  function todFactor() {
    const sky = game.systems.sky;
    let f = 1;
    if (sky && typeof sky.time === 'number') {
      const h = sky.time;
      f = h < 5 ? 0.12 : h < 7.5 ? 0.12 + 0.88 * smooth(5, 7.5, h) : h < 21 ? 1 : 1 - 0.7 * smooth(21, 24, h);
    }
    if (sky && sky.weather === 'rain') f *= 0.65;
    return f;
  }

  function rescan() {
    const roads = game.world.roads;
    poolN = 0;
    if (!roads || !roads.edges || typeof roads.sample !== 'function') return;
    const fx = game.focus.x, fz = game.focus.z;
    const tod = todFactor();
    const world = game.world;
    for (const e of roads.edges.values()) {
      if (!(e.flags & (FLAG_SW_L | FLAG_SW_R)) || e.flags & FLAG_TUNNEL) continue;
      if (e.cls < 1 || e.cls > 6 || !e.pts || e.len < 8) continue;
      const mi = ((e.pts.length / 3) >> 1) * 3;
      const mx = e.pts[mi], mz = e.pts[mi + 2];
      const reach = RANGE + e.len * 0.5 + 6;
      const ddx = mx - fx, ddz = mz - fz;
      if (ddx * ddx + ddz * ddz > reach * reach) continue;
      const lcf = LC_FACTOR[world.landclassAt(mx, mz)] ?? 0.1;
      for (let side = -1; side <= 1; side += 2) {
        const left = side < 0;
        if (!(e.flags & (left ? FLAG_SW_L : FLAG_SW_R))) continue;
        const sA = (left ? e.swAL : e.swAR) ?? e.trimA ?? 0;
        const sB = (left ? e.swBL : e.swBR) ?? e.trimB ?? 0;
        const a = sA + 1.2;
        const usable = e.len - sB - 1.2 - a;
        if (usable < 5) continue;
        const key = (e.id | 0) * 2 + (left ? 0 : 1);
        const n = Math.min(MAX_PER_SIDE, Math.floor(usable * DENSITY * lcf * tod + hash1(key)));
        for (let j = 0; j < n && poolN < POOL; j++) {
          const p = pool[poolN++];
          const seed = hash2i(key, j + 1);
          p.edge = e;
          p.side = side;
          p.sA = a;
          p.usable = usable;
          p.speed = 1.05 + hash1((seed * 65536) | 0) * 0.55;
          p.phase = seed * 2 * (1 + DWELL);
          p.lane = (hash1((seed * 1048576) | 0) - 0.5) * 1.0;
          p.seed = seed;
          p.d2 = ddx * ddx + ddz * ddz;
        }
      }
    }
    // nearest block faces first; the instance buffer holds the first MAX_PEDS
    if (poolN > MAX_PEDS) {
      for (let i = poolN; i < POOL; i++) pool[i].d2 = Infinity;
      pool.sort(byDist);
    }
    active = Math.min(MAX_PEDS, poolN);
    for (let i = 0; i < active; i++) {
      const s = pool[i].seed;
      const c1 = SHIRTS[Math.floor(hash1((s * 4096) | 0) * SHIRTS.length)];
      const c2 = PANTS[Math.floor(hash1((s * 8192) | 0) * PANTS.length)];
      const c3 = SKINS[Math.floor(hash1((s * 16384) | 0) * SKINS.length)];
      const c4 = HAIRS[Math.floor(hash1((s * 32768) | 0) * HAIRS.length)];
      iShirt.array.set(c1, i * 3);
      iPants.array.set(c2, i * 3);
      iSkin.array.set(c3, i * 3);
      iHair.array.set(c4, i * 3);
    }
    iShirt.needsUpdate = iPants.needsUpdate = iSkin.needsUpdate = iHair.needsUpdate = true;
    stats.candidates = poolN;
  }

  // moving cars near the focus (the player's car and everything registered in world.dynamic)
  function consider(o) {
    if (!o || !o.pos || cars >= MAX_CARS) return;
    const sp = typeof o.speed === 'number' ? Math.abs(o.speed) : 3;
    if (sp < 1.5) return;
    const dx = o.pos.x - game.focus.x, dz = o.pos.z - game.focus.z;
    if (dx * dx + dz * dz > (RANGE + 20) * (RANGE + 20)) return;
    carX[cars] = o.pos.x;
    carZ[cars] = o.pos.z;
    cars++;
  }
  function gatherCars() {
    cars = 0;
    consider(game.player && game.player.vehicle);
    const dyn = game.world.dynamic;
    if (!dyn) return;
    for (let a = 0; a < dyn.length; a++) {
      const arr = dyn[a];
      if (!arr || typeof arr.length !== 'number') continue;
      for (let i = 0; i < arr.length && cars < MAX_CARS; i++) consider(arr[i]);
    }
  }

  return {
    meshes: [mesh],
    stats,
    update(t, ax, az, dt) {
      const roads = game.world.roads;
      scanTimer -= dt;
      const fx = game.focus.x, fz = game.focus.z;
      if (scanTimer <= 0 || Math.abs(fx - scanX) + Math.abs(fz - scanZ) > RESCAN_MOVE) {
        scanTimer = RESCAN_S;
        scanX = fx;
        scanZ = fz;
        umbrellas = game.systems.sky?.weather === 'rain';
        rescan();
      }
      if (!roads || active === 0) {
        mesh.visible = false;
        geo.instanceCount = 0;
        stats.peds = 0;
        stats.triangles = 0;
        return;
      }
      gatherCars();
      const P = iPos.array;
      const A = iAnim.array;
      const C = 2 + 2 * DWELL;
      let shown = 0;
      for (let i = 0; i < active; i++) {
        const p = pool[i];
        const e = p.edge;
        // pace up and down the strip with a wait at each corner
        let c = ((t * p.speed) / p.usable + p.phase) % C;
        if (c < 0) c += C;
        let f, dir = 1, wait = 0;
        if (c < 1) f = c;
        else if (c < 1 + DWELL) { f = 1; wait = 1; }
        else if (c < 2 + DWELL) { f = 2 + DWELL - c; dir = -1; }
        else { f = 0; wait = 1; dir = -1; }
        const along = f * p.usable;
        roads.sample(e, p.sA + along, _s);
        const rx = Math.cos(_s.yaw), rz = Math.sin(_s.yaw);
        let off = e.width * 0.5 + SIDEWALK_OFFSET + p.lane * 0.55;
        let px = _s.x + rx * off * p.side;
        let pz = _s.z + rz * off * p.side;
        // step back from passing cars
        let near = 1e9;
        for (let k = 0; k < cars; k++) {
          const d = Math.abs(carX[k] - px) + Math.abs(carZ[k] - pz);
          if (d < near) near = d;
        }
        if (near < 11) {
          const back = 0.55 * smooth(11, 5, near);
          off = Math.min(off + back, e.width * 0.5 + SIDEWALK_OFFSET + 0.85);
          px = _s.x + rx * off * p.side;
          pz = _s.z + rz * off * p.side;
        }
        const dx = px - fx, dz = pz - fz;
        const d = Math.hypot(dx, dz);
        const scale = (1 - smooth(RANGE - 25, RANGE, d)) * (0.94 + p.seed * 0.12);
        // walking heading, or facing the street while waiting at the corner
        const ease = Math.min(smooth(0, 1.2, along), smooth(0, 1.2, p.usable - along));
        let yaw = dir > 0 ? _s.yaw : _s.yaw + Math.PI;
        if (wait) yaw = _s.yaw - p.side * Math.PI * 0.5 + (p.seed - 0.5) * 0.9;
        const o = i * 4;
        P[o] = px - ax;
        P[o + 1] = _s.y + SIDEWALK_HEIGHT;
        P[o + 2] = pz - az;
        P[o + 3] = yaw;
        A[o] = ((p.sA + along) / STRIDE) * TAU * dir + p.seed * 40;
        A[o + 1] = wait ? 0 : 0.6 * ease;
        A[o + 2] = umbrellas && (p.seed * 7) % 1 < 0.75 ? 1 : 0;
        A[o + 3] = scale; // 0 collapses the figure (out of range)
        if (scale > 0.01) shown++;
      }
      geo.instanceCount = active;
      mesh.visible = shown > 0;
      iPos.needsUpdate = true;
      iAnim.needsUpdate = true;
      stats.peds = shown;
      stats.triangles = active * model.triangles;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
