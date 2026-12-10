// Pooled GPU particle system: instanced camera-facing quads animated entirely in the vertex shader.
//
// The CPU writes an instance ONCE, when a particle is spawned (position, velocity, spawn time,
// life, size, colours, atlas frame, motion parameters); everything after that - motion with drag
// and gravity, one ground bounce, growth, rotation, colour and alpha over life, fog - is closed-form
// maths on the GPU. Two pools = two draw calls:
//   pool 0 "lit"       smoke, dust, debris, water, leaves, confetti   (lit by sun/ambient, fogged)
//   pool 1 "emissive"  sparks, flames, glows, stars, rings            (unlit, per-particle additive amount)
// Both use premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA), depth test on, depth write off.
// Slots are a ring buffer: when a pool is full the oldest particle is overwritten. Only the slots
// written since the last frame are uploaded (bufferSubData ranges). No allocations after init.
//
// Positions are stored relative to an anchor (mesh.position) that follows the camera in big steps,
// so Float32 instance data stays millimetre-accurate anywhere in the 65 km world.
//
// Public surface:
//   KINDS                                   preset table (tune looks here)
//   class Particles(atlasTexture)
//     .meshes [lit, emissive]               add both to the scene
//     .time                                 particle clock (seconds); advance with update(dt)
//     .update(dt, camera)                   advance clock, re-anchor, upload new particles
//     .emit(kind, x, y, z, opts, floorY)    spawn `opts.count` particles of a preset (see KINDS / docs/contracts/fx.md)
//     .wind                                 THREE.Vector3 drift (m/s) for wind-affected kinds
//     .live()                               number of particles currently alive (scans; call rarely)
//     .capacity                             total slots
//     .clear()                              kill everything that is alive
//     .dispose()
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';
import { ATLAS_GRID, ATLAS_SIZE, FRAME } from './textures.js';

const STRIDE = 28; // floats per instance
const CAPACITY = [3600, 2400]; // lit, emissive  (total 6000)
const ANCHOR_STEP = 1024; // re-anchor when the camera is further than this from the anchor (m)
const TIME_WRAP = 1800; // particle clock is rebased this often (s) to keep Float32 time precise
const NO_FLOOR = -1e5;

// motion / orientation modes (aMisc.w)
const MODE_BILLBOARD = 0; // faces the camera, spins
const MODE_STRETCH = 1; // faces the camera, long axis follows the velocity
const MODE_FLAT = 2; // lies on the ground (normal = velocity slot), does not move
const MODE_TUMBLE = 3; // billboard that flips like paper

const G = 9.81;

/**
 * Preset table. Units: metres, seconds, m/s. Ranges are [min, max].
 *   pool      0 lit / 1 emissive
 *   frames    atlas frames picked at random
 *   size      start diameter; grow = end size / start size
 *   colors    sRGB hex list picked at random; fade = end colour as a multiplier of the start colour,
 *             or colorEnd = explicit end colour
 *   alpha     start opacity;  additive 0 = normal blend .. 1 = pure additive (emissive pool only)
 *   gravity   m/s^2 downwards (negative = buoyant);  drag 1/s (0 = ballistic with one bounce)
 *   bounce    restitution of the single ground bounce (ballistic kinds)
 *   lift      keeps the sprite centre this fraction of its size above the floor (drag kinds)
 *   spread    default random velocity (m/s), up = default extra upward speed
 *   wind      how much the global wind and sway move it
 */
export const KINDS = {
  smoke: {
    pool: 0, frames: [FRAME.PUFF_A, FRAME.PUFF_B, FRAME.PUFF_C], size: [0.55, 0.85], grow: 3.4, life: [0.9, 1.5],
    colors: [0xe4e4e2, 0xd2d2d0], fade: 0.85, alpha: 0.5, gravity: -1.1, drag: 1.7, mode: MODE_BILLBOARD,
    rotVel: 0.9, lift: 0.32, fadeIn: 0.07, fadeOut: 0.22, spread: 0.6, up: 0.5, wind: 1,
  },
  dust: {
    pool: 0, frames: [FRAME.PUFF_A, FRAME.PUFF_B, FRAME.PUFF_C], size: [0.5, 0.9], grow: 3.0, life: [0.8, 1.4],
    colors: [0xa89270, 0x97825f, 0xb39b78], fade: 0.9, alpha: 0.56, gravity: -0.35, drag: 2.1, mode: MODE_BILLBOARD,
    rotVel: 0.8, lift: 0.3, fadeIn: 0.06, fadeOut: 0.2, spread: 0.8, up: 0.5, wind: 1,
  },
  steam: {
    pool: 0, frames: [FRAME.PUFF_B, FRAME.PUFF_C, FRAME.MIST], size: [0.5, 0.8], grow: 4.2, life: [2.4, 3.8],
    colors: [0xf4f6f8], fade: 1, alpha: 0.3, gravity: -1.9, drag: 1.3, mode: MODE_BILLBOARD,
    rotVel: 0.5, lift: 0.2, fadeIn: 0.12, fadeOut: 0.3, spread: 0.3, up: 0.9, wind: 1.6,
  },
  mist: {
    pool: 0, frames: [FRAME.MIST, FRAME.PUFF_C], size: [0.45, 0.8], grow: 2.8, life: [0.45, 0.8],
    colors: [0xdfe8ee], fade: 1, alpha: 0.3, gravity: 0.6, drag: 2.4, mode: MODE_BILLBOARD,
    rotVel: 0.6, lift: 0.25, fadeIn: 0.1, fadeOut: 0.3, spread: 0.7, up: 0.8, wind: 0.6,
  },
  snow: {
    pool: 0, frames: [FRAME.MIST, FRAME.PUFF_A], size: [0.5, 0.9], grow: 2.6, life: [0.7, 1.2],
    colors: [0xf6f9ff, 0xe8f0fa], fade: 1, alpha: 0.6, gravity: 1.2, drag: 2.2, mode: MODE_BILLBOARD,
    rotVel: 0.7, lift: 0.28, fadeIn: 0.05, fadeOut: 0.3, spread: 1.0, up: 1.0, wind: 0.8,
  },
  splash: {
    pool: 0, frames: [FRAME.DROP], size: [0.3, 0.55], grow: 1.6, life: [0.5, 0.85],
    colors: [0xe6f1f7, 0xcfe2ee], fade: 1, alpha: 0.7, gravity: G, drag: 0, mode: MODE_STRETCH, stretch: 0.03,
    bounce: 0, fadeIn: 0.02, fadeOut: 0.55, spread: 2.2, up: 3.2, wind: 0,
  },
  debris: {
    pool: 0, frames: [FRAME.CHIP], size: [0.1, 0.2], grow: 1, life: [1.0, 1.7],
    colors: [0x3a3d42, 0x6a6e74, 0x24262a], fade: 1, alpha: 1, gravity: G * 1.2, drag: 0, mode: MODE_BILLBOARD,
    rotVel: 14, bounce: 0.38, fadeIn: 0, fadeOut: 0.8, spread: 3.5, up: 3.0, wind: 0,
  },
  clod: {
    pool: 0, frames: [FRAME.CLOD, FRAME.CHIP], size: [0.14, 0.3], grow: 1, life: [0.7, 1.2],
    colors: [0x5b4630, 0x4a3b28, 0x6b5a3c], fade: 1, alpha: 1, gravity: G * 1.1, drag: 0, mode: MODE_BILLBOARD,
    rotVel: 9, bounce: 0.2, fadeIn: 0, fadeOut: 0.75, spread: 2.0, up: 2.6, wind: 0,
  },
  confetti: {
    pool: 0, frames: [FRAME.CONFETTI], size: [0.13, 0.2], grow: 1, life: [2.8, 4.2],
    colors: [0xffc400, 0xff3d5a, 0x2fb7ff, 0x53e06b, 0xffffff, 0xb26bff], fade: 1, alpha: 1, gravity: 4.2, drag: 2.4,
    mode: MODE_TUMBLE, rotVel: 5, lift: 0.3, fadeIn: 0, fadeOut: 0.85, spread: 3.5, up: 4.5, wind: 1.2,
  },
  leaf: {
    pool: 0, frames: [FRAME.LEAF], size: [0.18, 0.28], grow: 1, life: [5.0, 8.0],
    colors: [0x7da03a, 0xc9a531, 0xd0782a, 0x93b04a], fade: 1, alpha: 1, gravity: 1.5, drag: 1.5,
    mode: MODE_TUMBLE, rotVel: 2.5, lift: 0.3, fadeIn: 0.04, fadeOut: 0.85, spread: 0.5, up: 0, wind: 2.2,
  },
  spark: {
    pool: 1, frames: [FRAME.SPARK], size: [0.06, 0.1], grow: 0.6, life: [0.35, 0.8],
    colors: [0xffd27a, 0xffe6a8], colorEnd: 0xff5a14, alpha: 1, additive: 1, gravity: G * 1.15, drag: 0,
    mode: MODE_STRETCH, stretch: 0.032, bounce: 0.42, fadeIn: 0, fadeOut: 0.6, spread: 4.5, up: 2.2, wind: 0,
  },
  flame: {
    pool: 1, frames: [FRAME.FLAME_A, FRAME.FLAME_B], size: [0.28, 0.42], grow: 0.45, life: [0.1, 0.2],
    colors: [0xffc45a], colorEnd: 0xff4a10, alpha: 0.95, additive: 0.85, gravity: -3, drag: 3.5,
    mode: MODE_STRETCH, stretch: 0.03, lift: 0, fadeIn: 0.05, fadeOut: 0.35, spread: 0.4, up: 0, wind: 0,
  },
  star: {
    pool: 1, frames: [FRAME.STAR], size: [0.4, 0.6], grow: 0.35, life: [0.55, 0.95],
    colors: [0xffd83a, 0xffe97a, 0xffffff], colorEnd: 0xffa000, alpha: 1, additive: 0.25, gravity: 5, drag: 2.2,
    mode: MODE_BILLBOARD, rotVel: 4, lift: 0, fadeIn: 0.03, fadeOut: 0.7, spread: 4.5, up: 3.5, wind: 0,
  },
  glint: {
    pool: 1, frames: [FRAME.GLINT], size: [0.22, 0.4], grow: 0.3, life: [0.3, 0.7],
    colors: [0xffffff, 0xd8f0ff], colorEnd: 0x9fd0ff, alpha: 1, additive: 1, gravity: G * 0.9, drag: 0,
    mode: MODE_BILLBOARD, rotVel: 3, bounce: 0.3, fadeIn: 0, fadeOut: 0.4, spread: 3.2, up: 2.4, wind: 0,
  },
  ring: {
    pool: 1, frames: [FRAME.RING], size: [0.4, 0.4], grow: 9, life: [0.45, 0.45],
    colors: [0xffffff], fade: 1, alpha: 0.9, additive: 0.8, gravity: 0, drag: 0, mode: MODE_FLAT,
    rotVel: 0, fadeIn: 0.02, fadeOut: 0.35, spread: 0, up: 0, wind: 0,
  },
  ripple: {
    pool: 0, frames: [FRAME.RING], size: [0.12, 0.18], grow: 3.0, life: [0.26, 0.4],
    colors: [0xe8f0f6], fade: 1, alpha: 0.4, gravity: 0, drag: 0, mode: MODE_FLAT,
    rotVel: 0, fadeIn: 0.05, fadeOut: 0.3, spread: 0, up: 0, wind: 0,
  },
  glow: {
    pool: 1, frames: [FRAME.GLOW], size: [1.4, 1.8], grow: 1.5, life: [0.22, 0.3],
    colors: [0xffe2a0], fade: 1, alpha: 0.8, additive: 1, gravity: 0, drag: 4, mode: MODE_BILLBOARD,
    rotVel: 0, lift: 0, fadeIn: 0.05, fadeOut: 0.2, spread: 0, up: 0, wind: 0,
  },
  streak: {
    pool: 1, frames: [FRAME.SPARK], size: [0.07, 0.11], grow: 1, life: [0.22, 0.4],
    colors: [0xffffff, 0xdff2ff], fade: 1, alpha: 0.75, additive: 1, gravity: 0, drag: 0.4,
    mode: MODE_STRETCH, stretch: 0.09, lift: 0, fadeIn: 0.1, fadeOut: 0.4, spread: 0.6, up: 0, wind: 0,
  },
};

// sRGB byte -> linear float
const SRGB = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

// xorshift32: fast, allocation free, good enough for sparks
let _seed = 0x9e3779b9;
function rnd() {
  _seed ^= _seed << 13;
  _seed ^= _seed >>> 17;
  _seed ^= _seed << 5;
  return (_seed >>> 0) / 4294967296;
}
const rsym = () => rnd() * 2 - 1;

const VERT = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform float uFxTime;
uniform vec3 uWind;
uniform float uLit;
attribute vec4 aPosT;     // xyz spawn position (x,z relative to the mesh), w spawn time
attribute vec4 aVelL;     // xyz velocity (flat mode: surface normal), w life
attribute vec4 aSizeRot;  // start size, end size, rotation, spin (stretch mode: seconds of streak)
attribute vec4 aCol0;     // start colour (linear), alpha
attribute vec4 aCol1;     // end colour (linear), additive amount
attribute vec4 aMisc;     // atlas frame, gravity, drag, mode
attribute vec4 aMisc2;    // floor y, bounce | lift, packed fades, wind
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vParams;     // alpha, additive, fog
varying float vHot;

void main() {
  float age = uFxTime - aPosT.w;
  float life = aVelL.w;
  if (age < 0.0 || age >= life) {           // unborn or dead: outside the clip volume
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float t = age / life;
  float mode = aMisc.w;
  float g = aMisc.y;
  float k = aMisc.z;
  float fl = aMisc2.x;
  vec3 p = aPosT.xyz;
  vec3 vel = aVelL.xyz;
  float inv = 1.0 - t;
  float size = mix(aSizeRot.x, aSizeRot.y, 1.0 - inv * inv);
  bool flat_ = mode > 1.5 && mode < 2.5;
  float pull = 0.0;

  if (flat_) {
    // static decal-like quad
  } else if (k > 0.0) {
    // linear drag: closed form with terminal velocity g / k
    float ek = exp(-k * age);
    float e = (1.0 - ek) / k;
    p += vel * e;
    p.y -= g * (age - e) / k;
    vel *= ek;
    vel.y -= g / k * (1.0 - ek);
    float w = aMisc2.w;
    float ease = min(age * 2.0, 1.0);
    p.xz += uWind.xz * (w * age) + (w * 0.16 * ease) * vec2(sin(age * 1.9 + aPosT.w * 5.0), cos(age * 1.4 + aPosT.w * 3.0));
    p.y = max(p.y, fl + size * aMisc2.y);
    pull = size * aMisc2.y * 1.7;
  } else {
    // ballistic with a single damped bounce on the floor, then rest
    float h = max(p.y - fl, 0.0);
    float tHit = g > 0.0 ? (vel.y + sqrt(vel.y * vel.y + 2.0 * g * h)) / g : 1.0e9;
    if (age < tHit) {
      p += vel * age;
      p.y -= 0.5 * g * age * age;
      vel.y -= g * age;
    } else {
      vec3 ph = p + vel * tHit;
      vec3 v2 = vec3(vel.x * 0.55, (g * tHit - vel.y) * aMisc2.y, vel.z * 0.55);
      float tAir = 2.0 * v2.y / g;
      float t2 = min(age - tHit, tAir);
      p = vec3(ph.x, fl, ph.z) + v2 * t2;
      p.y -= 0.5 * g * t2 * t2;
      vel = (age - tHit) < tAir ? vec3(v2.x, v2.y - g * t2, v2.z) : vec3(0.0);
    }
    p.y = max(p.y, fl + size * 0.3);
  }

  vec2 c = position.xy;                       // quad corner, -0.5 .. 0.5
  vec4 mv;
  if (flat_) {
    vec3 n = normalize(aVelL.xyz);
    vec3 tx = normalize(cross(vec3(0.0, 0.0, 1.0), n) + vec3(1.0e-4, 0.0, 0.0));
    vec3 tz = cross(n, tx);
    float cs = cos(aSizeRot.z), sn = sin(aSizeRot.z);
    vec2 cc = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * size;
    mv = modelViewMatrix * vec4(p + tx * cc.x + tz * cc.y, 1.0);
  } else {
    mv = modelViewMatrix * vec4(p, 1.0);
    if (pull > 0.0) {
      // No depth texture, so no soft particles: instead puffs are slid towards the eye along the
      // view ray by about half their size (same place on screen, same apparent size). They then
      // wrap the car and the ground they come from instead of being sliced by them.
      float dist = length(mv.xyz);
      float kp = 1.0 - min(pull, dist * 0.45) / max(dist, 1.0e-3);
      mv.xyz *= kp;
      size *= kp;
    }
    if (mode > 0.5 && mode < 1.5) {
      vec3 vv = mat3(modelViewMatrix) * vel;
      vec2 d = dot(vv.xy, vv.xy) > 1.0e-6 ? normalize(vv.xy) : vec2(0.0, 1.0);
      float len = size + length(vel) * aSizeRot.w;
      mv.xy += d * (c.y * len) + vec2(d.y, -d.x) * (c.x * size);
    } else {
      float rot = aSizeRot.z + aSizeRot.w * age;
      vec2 cc = c;
      if (mode > 2.5) cc.x *= cos(age * 8.0 + aPosT.w * 13.0);
      float cs = cos(rot), sn = sin(rot);
      mv.xy += vec2(cc.x * cs - cc.y * sn, cc.x * sn + cc.y * cs) * size;
    }
  }
  gl_Position = projectionMatrix * mv;

  float frame = aMisc.x;
  vec2 cell = vec2(mod(frame, ${ATLAS_GRID}.0), floor(frame / ${ATLAS_GRID}.0));
  vec2 inset = clamp(c + 0.5, ${(0.75 / (ATLAS_SIZE / ATLAS_GRID)).toFixed(5)}, ${(1 - 0.75 / (ATLAS_SIZE / ATLAS_GRID)).toFixed(5)});
  vUv = (cell + inset) / ${ATLAS_GRID}.0;

  float fadeIn = floor(aMisc2.z) / 200.0;
  float fadeOut = fract(aMisc2.z) / 0.99;
  float alpha = aCol0.a * (1.0 - smoothstep(fadeOut, 1.0, t));
  if (fadeIn > 0.0) alpha *= smoothstep(0.0, fadeIn, t);
  alpha *= smoothstep(0.35, 1.3, -mv.z);       // never slap a big sprite onto the lens

  vec3 light = uSkyAmbient * 0.85 + uGroundAmbient * 0.25 + uSunColor * 0.45;
  vColor = mix(aCol0.rgb, aCol1.rgb, t) * mix(vec3(1.0), light, uLit);
  vHot = mix(1.0, dot(light, vec3(0.3333)), uLit);
  vec3 worldPos = (modelMatrix * vec4(p, 1.0)).xyz;
  vParams = vec3(alpha, aCol1.a, vsFogFactor(worldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z));
}`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vParams;
varying float vHot;
void main() {
  vec4 tx = texture2D(uAtlas, vUv);
  float a = tx.a * vParams.x;
  if (a < 0.004) discard;
  vec3 c = vColor * tx.r + vec3(tx.g * vHot);
  c = mix(c, uFogColor * (1.0 - vParams.y), vParams.z);
  gl_FragColor = vec4(c * a, a * (1.0 - vParams.y));   // premultiplied; additive particles leave alpha at 0
  #include <colorspace_fragment>
}`;

class Pool {
  constructor(capacity, lit, atlas, shared) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    this.expire = new Float32Array(capacity); // particle clock time at which each slot dies
    this.cursor = 0; // next slot to write
    this.flushed = 0; // slots before this are on the GPU
    this.pending = 0; // slots written since the last upload
    this.maxExpire = -1;
    this.used = 0; // high-water mark of written slots
    this._r1 = { start: 0, count: 0 };
    this._r2 = { start: 0, count: 0 };

    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]), 3));
    quad.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1));
    const buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    const names = ['aPosT', 'aVelL', 'aSizeRot', 'aCol0', 'aCol1', 'aMisc', 'aMisc2'];
    for (let i = 0; i < names.length; i++) quad.setAttribute(names[i], new THREE.InterleavedBufferAttribute(buf, 4, i * 4));
    quad.instanceCount = 0;
    quad.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.buffer = buf;
    this.geometry = quad;

    this.material = new THREE.ShaderMaterial({
      uniforms: { ...sharedUniforms, ...shared, uAtlas: { value: atlas }, uLit: { value: lit ? 1 : 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(quad, this.material);
    this.mesh.name = lit ? 'fx-particles-lit' : 'fx-particles-emissive';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = lit ? 940 : 950; // after the opaque world, water and rain
    this.mesh.visible = false;
  }

  /** Upload the slots written since the last call (ring ranges; whole buffer when it lapped). */
  flush(time) {
    this.mesh.visible = time < this.maxExpire;
    if (this.pending === 0) return;
    const ranges = this.buffer.updateRanges;
    if (ranges.length > 0 || this.pending >= this.capacity) {
      ranges.length = 0; // an earlier partial upload never happened, or we lapped: send everything
    } else if (this.flushed < this.cursor) {
      this._r1.start = this.flushed * STRIDE;
      this._r1.count = (this.cursor - this.flushed) * STRIDE;
      ranges.push(this._r1);
    } else {
      this._r1.start = this.flushed * STRIDE;
      this._r1.count = (this.capacity - this.flushed) * STRIDE;
      ranges.push(this._r1);
      if (this.cursor > 0) {
        this._r2.start = 0;
        this._r2.count = this.cursor * STRIDE;
        ranges.push(this._r2);
      }
    }
    this.buffer.needsUpdate = true;
    this.geometry.instanceCount = this.used;
    this.flushed = this.cursor;
    this.pending = 0;
  }

  /** Mark everything for upload (after rewriting positions or times in place). */
  dirtyAll() {
    this.pending = this.capacity;
  }
}

export class Particles {
  constructor(atlas) {
    this.time = 0;
    this.wind = new THREE.Vector3(0.6, 0, 0.25);
    this._shared = { uFxTime: { value: 0 }, uWind: { value: this.wind } };
    this.pools = [new Pool(CAPACITY[0], true, atlas, this._shared), new Pool(CAPACITY[1], false, atlas, this._shared)];
    this.meshes = [this.pools[0].mesh, this.pools[1].mesh];
    this.capacity = CAPACITY[0] + CAPACITY[1];
    this.anchorX = 0;
    this.anchorZ = 0;
    this.spawned = 0; // lifetime counter (debug)
    // linear colours per preset, resolved once
    this._lin = new Map();
    for (const name in KINDS) {
      const k = KINDS[name];
      const lin = new Float32Array(k.colors.length * 3);
      for (let i = 0; i < k.colors.length; i++) hexToLinear(k.colors[i], lin, i * 3);
      const end = k.colorEnd != null ? hexToLinear(k.colorEnd, new Float32Array(3), 0) : null;
      this._lin.set(k, { lin, end });
    }
  }

  /** Advance the particle clock, keep the anchor near the camera, upload new instances. */
  update(dt, camera) {
    this.time += dt;
    if (this.time > TIME_WRAP) this._shiftTime(TIME_WRAP);
    this._shared.uFxTime.value = this.time;
    if (camera) {
      const dx = camera.position.x - this.anchorX;
      const dz = camera.position.z - this.anchorZ;
      if (dx * dx + dz * dz > ANCHOR_STEP * ANCHOR_STEP) this._setAnchor(Math.round(camera.position.x / 256) * 256, Math.round(camera.position.z / 256) * 256);
    }
    this.pools[0].flush(this.time);
    this.pools[1].flush(this.time);
  }

  _setAnchor(ax, az) {
    const dx = ax - this.anchorX;
    const dz = az - this.anchorZ;
    this.anchorX = ax;
    this.anchorZ = az;
    for (let p = 0; p < 2; p++) {
      const pool = this.pools[p];
      const d = pool.data;
      for (let i = 0, n = pool.capacity * STRIDE; i < n; i += STRIDE) {
        d[i] -= dx;
        d[i + 2] -= dz;
      }
      pool.dirtyAll();
      pool.mesh.position.set(ax, 0, az);
      pool.mesh.updateMatrix();
      pool.mesh.matrixWorldNeedsUpdate = true;
    }
  }

  _shiftTime(by) {
    this.time -= by;
    for (let p = 0; p < 2; p++) {
      const pool = this.pools[p];
      const d = pool.data;
      for (let i = 0, s = 3; i < pool.capacity; i++, s += STRIDE) {
        d[s] -= by;
        pool.expire[i] -= by;
      }
      pool.maxExpire -= by;
      pool.dirtyAll();
    }
  }

  /**
   * Spawn particles of a preset around (x, y, z) in world metres.
   * opts (all optional): count, vx, vy, vz (base velocity), spread (random m/s), up (extra upward m/s),
   *   size (m), life (s), color (0xRRGGBB), colorEnd, alpha, gravity, drag, grow, stretch,
   *   radius (random spawn offset, m), delay (max random start delay, s), nx, ny, nz (flat kinds: surface normal).
   * floorY: ground height used for bounces / resting (pass NaN or undefined for "none").
   */
  emit(kind, x, y, z, opts, floorY) {
    const K = typeof kind === 'string' ? KINDS[kind] : kind;
    if (!K) return;
    const o = opts || EMPTY;
    const pool = this.pools[K.pool];
    const d = pool.data;
    const lin = this._lin.get(K);
    const count = o.count === undefined ? 1 : o.count | 0;
    const spread = o.spread === undefined ? K.spread : o.spread;
    const up = o.up === undefined ? K.up : o.up;
    const bvx = o.vx || 0;
    const bvy = o.vy || 0;
    const bvz = o.vz || 0;
    const radius = o.radius || 0;
    const delay = o.delay || 0;
    const gravity = o.gravity === undefined ? K.gravity : o.gravity;
    const drag = o.drag === undefined ? K.drag : o.drag;
    const grow = o.grow === undefined ? K.grow : o.grow;
    const alpha = o.alpha === undefined ? K.alpha : o.alpha;
    const stretch = o.stretch === undefined ? K.stretch || 0 : o.stretch;
    const floor = floorY === undefined || floorY !== floorY ? NO_FLOOR : floorY;
    const hasColor = o.color !== undefined;
    if (hasColor) hexToLinear(o.color, _c0, 0);
    const hasEnd = o.colorEnd !== undefined;
    if (hasEnd) hexToLinear(o.colorEnd, _c1, 0);
    const fades = Math.floor((K.fadeIn || 0) * 200) + Math.min(0.999, K.fadeOut === undefined ? 0.5 : K.fadeOut) * 0.99;
    const ax = this.anchorX;
    const az = this.anchorZ;
    const now = this.time;
    const flat = K.mode === MODE_FLAT;

    for (let n = 0; n < count; n++) {
      const slot = pool.cursor;
      const i = slot * STRIDE;
      pool.cursor = slot + 1 === pool.capacity ? 0 : slot + 1;
      if (pool.used < pool.capacity) pool.used++;
      pool.pending++;

      const life = o.life === undefined ? K.life[0] + (K.life[1] - K.life[0]) * rnd() : o.life * (0.85 + 0.3 * rnd());
      const size = o.size === undefined ? K.size[0] + (K.size[1] - K.size[0]) * rnd() : o.size * (0.85 + 0.3 * rnd());
      const start = now + delay * rnd();

      d[i] = x - ax + radius * rsym();
      d[i + 1] = y + (radius ? radius * 0.5 * rsym() : 0);
      d[i + 2] = z - az + radius * rsym();
      d[i + 3] = start;
      if (flat) {
        d[i + 4] = o.nx || 0;
        d[i + 5] = o.ny === undefined ? 1 : o.ny;
        d[i + 6] = o.nz || 0;
      } else {
        // random direction inside the unit ball (rejection free: cube corners are fine for sparks)
        d[i + 4] = bvx + spread * rsym();
        d[i + 5] = bvy + up * (0.5 + 0.5 * rnd()) + spread * 0.6 * rsym();
        d[i + 6] = bvz + spread * rsym();
      }
      d[i + 7] = life;
      // flat rings: an explicit size is the FINAL diameter
      const size0 = flat && o.size !== undefined ? size / grow : size;
      d[i + 8] = size0;
      d[i + 9] = size0 * grow;
      d[i + 10] = K.mode === MODE_STRETCH ? 0 : rnd() * 6.283;
      d[i + 11] = K.mode === MODE_STRETCH ? stretch : (K.rotVel || 0) * rsym();
      if (hasColor) {
        d[i + 12] = _c0[0];
        d[i + 13] = _c0[1];
        d[i + 14] = _c0[2];
      } else {
        const ci = ((rnd() * (lin.lin.length / 3)) | 0) * 3;
        d[i + 12] = lin.lin[ci];
        d[i + 13] = lin.lin[ci + 1];
        d[i + 14] = lin.lin[ci + 2];
      }
      d[i + 15] = alpha;
      if (hasEnd) {
        d[i + 16] = _c1[0];
        d[i + 17] = _c1[1];
        d[i + 18] = _c1[2];
      } else if (lin.end && !hasColor) {
        d[i + 16] = lin.end[0];
        d[i + 17] = lin.end[1];
        d[i + 18] = lin.end[2];
      } else {
        const f = K.fade === undefined ? (lin.end ? 0.45 : 1) : K.fade;
        d[i + 16] = d[i + 12] * f;
        d[i + 17] = d[i + 13] * f;
        d[i + 18] = d[i + 14] * f;
      }
      d[i + 19] = K.additive || 0;
      d[i + 20] = K.frames[(rnd() * K.frames.length) | 0];
      d[i + 21] = gravity;
      d[i + 22] = drag;
      d[i + 23] = K.mode;
      d[i + 24] = floor;
      d[i + 25] = drag > 0 ? K.lift || 0 : K.bounce || 0;
      d[i + 26] = fades;
      d[i + 27] = K.wind || 0;

      const exp = start + life;
      pool.expire[slot] = exp;
      if (exp > pool.maxExpire) pool.maxExpire = exp;
    }
    this.spawned += count;
  }

  /** Particles alive right now (linear scan of both pools: for stats, not for every frame). */
  live() {
    let n = 0;
    for (let p = 0; p < 2; p++) {
      const pool = this.pools[p];
      const e = pool.expire;
      const d = pool.data;
      for (let i = 0; i < pool.used; i++) if (e[i] > this.time && d[i * STRIDE + 3] <= this.time) n++;
    }
    return n;
  }

  /** Kill every live particle at once (race restart, teleport far away, viewer scenario change). */
  clear() {
    for (const pool of this.pools) {
      const d = pool.data;
      for (let i = 0; i < pool.used; i++) d[i * STRIDE + 7] = 0; // life 0 = dead
      pool.expire.fill(-1);
      pool.maxExpire = -1;
      pool.dirtyAll();
    }
  }

  dispose() {
    for (const pool of this.pools) {
      pool.mesh.removeFromParent();
      pool.geometry.dispose();
      pool.material.dispose();
    }
  }
}

const EMPTY = Object.freeze({});
const _c0 = new Float32Array(3);
const _c1 = new Float32Array(3);
function hexToLinear(hex, out, o) {
  out[o] = SRGB[(hex >> 16) & 255];
  out[o + 1] = SRGB[(hex >> 8) & 255];
  out[o + 2] = SRGB[hex & 255];
  return out;
}

export { MODE_BILLBOARD, MODE_STRETCH, MODE_FLAT, MODE_TUMBLE, NO_FLOOR };
