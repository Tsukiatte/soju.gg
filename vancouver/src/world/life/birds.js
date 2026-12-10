// Birds of the ambient-life system: several hundred birds in ONE instanced draw call, animated entirely in
// the vertex shader as a pure function of the life clock (so every player sees the same flocks).
//   * gull colonies wheeling over beaches, piers and ferry terminals (wobbly orbits, flap / glide cycles)
//   * the dusk crow commute streaming east across the city towards the Still Creek roost
//   * a V of geese crossing downtown now and then
// Each flock has a centre (uniform, relative to the life anchor) and a mode: orbit or stream.
//
// Public surface: createBirds(game) -> { meshes, update(t, ax, az), stats, dispose() }
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';
import { llToXZ } from '../../core/geo.js';
import { hash1, smooth, TAU } from './common.js';
import { GULL_SITES, CROW_STREAM, GEESE_LINE } from './waypoints.js';

const MAX_FLOCKS = 16;
const GULLS_PER_SITE = 20;
const CROWS = 230;
const GEESE = 15;
const FLOCK_RANGE = 3200; // m: gull colonies further than this from the camera are collapsed
const CROW_WINDOW = 1800; // m: length of the stretch of the crow stream that is populated around the camera
const GEESE_SPEED = 17;
const GEESE_GAP = 2600; // m of empty sky between passes of the V (it wraps along line length + gap)

const VERT = /* glsl */ `
#define NFLOCK ${MAX_FLOCKS}
${GLSL.uniforms}
uniform vec4 uFlockA[NFLOCK];   // xyz centre / stream origin relative to the mesh, w = visibility 0..1
uniform vec4 uFlockB[NFLOCK];   // xy = stream direction (x, z), z = wrap length, w = mode (0 orbit, 1 stream)
uniform vec4 uFlockC[NFLOCK];   // rgb tint, w = stream phase offset (m)
uniform float uLifeT;
attribute float aWing;          // 0 body .. 1 wing tip
attribute vec3 aTint;           // per-vertex shade (dark wing tips)
attribute vec4 iA;              // flock, radius | lateral offset, height, phase | along offset
attribute vec4 iB;              // speed (m/s), wingspan (m), flap rate (rad/s), seed
varying vec3 vCol;
varying vec3 vWorldPos;
vec3 orbit(float a, float R, float h, float seed) {
  float rr = R * (1.0 + 0.38 * sin(a * 2.0 + seed * 6.283) + 0.2 * sin(a * 0.37 + seed * 40.0));
  return vec3(cos(a) * rr, h + 5.0 * sin(a * 1.3 + seed * 17.0) + 2.5 * sin(a * 3.1 + seed * 5.0), sin(a) * rr);
}
void main() {
  int fi = int(iA.x + 0.5);
  vec4 FA = uFlockA[fi];
  vec4 FB = uFlockB[fi];
  vec4 FC = uFlockC[fi];
  float t = uLifeT;
  float seed = iB.w;
  vec3 c;
  vec2 fwd;
  float bank = 0.0;
  if (FB.w < 0.5) {
    float w = iB.x / iA.y * (seed > 0.5 ? 1.0 : -1.0);
    float a = iA.w + t * w;
    c = orbit(a, iA.y, iA.z, seed);
    vec3 c2 = orbit(a + 0.03 * sign(w), iA.y, iA.z, seed);
    fwd = normalize(c2.xz - c.xz + vec2(1e-5, 0.0));
    bank = 0.45 * sign(w);
  } else {
    float s = mod(t * iB.x + iA.w - FC.w, FB.z);
    vec2 d = FB.xy;
    vec2 perp = vec2(-d.y, d.x);
    float lat = iA.y + 5.0 * sin(t * 0.31 + seed * 30.0) * step(0.03, seed);   // geese hold their V
    c = vec3(d.x * s + perp.x * lat, iA.z + 2.5 * sin(t * 0.5 + seed * 50.0), d.y * s + perp.y * lat);
    fwd = d;
    FA.w *= smoothstep(0.0, 140.0, s) * (1.0 - smoothstep(FB.z - 140.0, FB.z, s));   // no popping at the wrap
  }
  // flap / glide: gulls glide a lot, crows and geese row steadily (flap rate sign selects the style)
  float rate = abs(iB.z);
  float env = iB.z > 0.0 ? smoothstep(-0.3, 0.5, sin(t * 0.55 + seed * 20.0)) : 1.0;
  float flap = sin(t * rate + seed * 100.0) * env;
  vec3 lp = position;
  lp.y += aWing * (0.36 * flap + 0.07 + 0.05 * aWing);
  lp.x *= 1.0 - 0.16 * aWing * abs(flap);
  float cb = cos(bank), sb = sin(bank);
  lp = vec3(lp.x * cb + lp.y * sb, -lp.x * sb + lp.y * cb, lp.z);
  lp *= iB.y * FA.w;
  vec2 right = vec2(-fwd.y, fwd.x);
  vec3 pw = FA.xyz + c + vec3(right.x * lp.x - fwd.x * lp.z, lp.y, right.y * lp.x - fwd.y * lp.z);
  vWorldPos = (modelMatrix * vec4(pw, 1.0)).xyz;
  vCol = FC.rgb * aTint * (uSkyAmbient * 1.1 + uSunColor * 0.55);
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(pw, 1.0));
}`;

const FRAG = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vCol;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vCol, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const _ll = { x: 0, z: 0 };

/** One bird, wingspan 1 (x = -0.5..0.5), flying towards -Z. */
function birdGeometry() {
  // body diamond + two-segment wings
  const P = [
    [0, 0, -0.2], [0.05, 0, 0], [0, 0, 0.22], [-0.05, 0, 0], // body
    [0.05, 0, -0.07], [0.27, 0, -0.1], [0.27, 0, 0.05], [0.05, 0, 0.08], // right inner wing
    [0.5, 0, 0.02], // right tip
    [-0.05, 0, -0.07], [-0.27, 0, -0.1], [-0.27, 0, 0.05], [-0.05, 0, 0.08], // left inner
    [-0.5, 0, 0.02],
  ];
  const wing = [0, 0, 0, 0, 0, 0.5, 0.5, 0, 1, 0, 0.5, 0.5, 0, 1];
  const tint = [0.85, 0.9, 0.8, 0.9, 1, 1, 0.95, 1, 0.25, 1, 1, 0.95, 1, 0.25];
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 5, 8, 6, 9, 11, 10, 9, 12, 11, 10, 11, 13];
  const pos = new Float32Array(P.length * 3);
  const tin = new Float32Array(P.length * 3);
  P.forEach((p, i) => {
    pos.set(p, i * 3);
    tin.set([tint[i], tint[i], tint[i]], i * 3);
  });
  return { pos, wing: new Float32Array(wing), tin, idx: new Uint16Array(idx) };
}

export function createBirds(game) {
  const flocks = []; // { x, y, z, mode, dirX, dirZ, wrap, tint[3], range, kind, vis }
  const iA = [];
  const iB = [];
  GULL_SITES.forEach((s, fi) => {
    llToXZ(s[1], s[0], _ll);
    flocks.push({ kind: 'gull', x: _ll.x, y: 0, z: _ll.z, mode: 0, dirX: 1, dirZ: 0, wrap: 1, tint: [1.0, 1.0, 1.0], vis: 0 });
    for (let i = 0; i < GULLS_PER_SITE; i++) {
      const h = fi * 97 + i;
      iA.push(fi, s[2] * (0.45 + hash1(h) * 0.9), s[3] * (0.5 + hash1(h + 1000) * 1.0), hash1(h + 2000) * TAU);
      iB.push(7.5 + hash1(h + 3000) * 4, 1.2 + hash1(h + 4000) * 0.25, 6.5 + hash1(h + 5000) * 2, hash1(h + 6000));
    }
  });
  // crows: one stream flock whose populated window follows the camera along the commute line
  const crowIndex = flocks.length;
  {
    llToXZ(CROW_STREAM.from[1], CROW_STREAM.from[0], _ll);
    const x0 = _ll.x, z0 = _ll.z;
    llToXZ(CROW_STREAM.to[1], CROW_STREAM.to[0], _ll);
    const len = Math.hypot(_ll.x - x0, _ll.z - z0);
    flocks.push({
      kind: 'crow', x: x0, y: 0, z: z0, mode: 1, dirX: (_ll.x - x0) / len, dirZ: (_ll.z - z0) / len, wrap: CROW_WINDOW,
      lineLen: len, tint: [0.035, 0.035, 0.045], vis: 0, x0, z0,
    });
    for (let i = 0; i < CROWS; i++) {
      const lateral = (hash1(i + 9000) - 0.5) * (hash1(i + 9100) < 0.75 ? 120 : 420);
      iA.push(crowIndex, lateral, CROW_STREAM.height * (0.45 + hash1(i + 9200) * 0.75), hash1(i + 9300) * CROW_WINDOW);
      iB.push(11 + hash1(i + 9400) * 2.5, 1.25 + hash1(i + 9500) * 0.25, -(9 + hash1(i + 9600) * 2), hash1(i + 9700));
    }
  }
  const geeseIndex = flocks.length;
  {
    llToXZ(GEESE_LINE.from[1], GEESE_LINE.from[0], _ll);
    const x0 = _ll.x, z0 = _ll.z;
    llToXZ(GEESE_LINE.to[1], GEESE_LINE.to[0], _ll);
    const len = Math.hypot(_ll.x - x0, _ll.z - z0);
    flocks.push({
      kind: 'goose', x: x0, y: 0, z: z0, mode: 1, dirX: (_ll.x - x0) / len, dirZ: (_ll.z - z0) / len, wrap: len + GEESE_GAP,
      tint: [0.3, 0.25, 0.2], vis: 1,
    });
    for (let i = 0; i < GEESE; i++) {
      const k = Math.ceil(i / 2);
      const side = i % 2 ? 1 : -1;
      iA.push(geeseIndex, side * k * 2.6, GEESE_LINE.height + (hash1(i + 400) - 0.5), -k * 3.4);
      iB.push(GEESE_SPEED, 1.6, -(5.2 + hash1(i + 500) * 0.3), hash1(i + 600) * 0.02);
    }
  }
  const count = iA.length / 4;

  const b = birdGeometry();
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
  geo.setAttribute('aWing', new THREE.BufferAttribute(b.wing, 1));
  geo.setAttribute('aTint', new THREE.BufferAttribute(b.tin, 3));
  geo.setIndex(new THREE.BufferAttribute(b.idx, 1));
  geo.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(iA), 4));
  geo.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(iB), 4));
  geo.instanceCount = count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

  const FA = new Float32Array(MAX_FLOCKS * 4);
  const FB = new Float32Array(MAX_FLOCKS * 4);
  const FC = new Float32Array(MAX_FLOCKS * 4);
  const uniforms = {
    ...sharedUniforms,
    uFlockA: { value: FA },
    uFlockB: { value: FB },
    uFlockC: { value: FC },
    uLifeT: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'life-birds';
  const stats = { birds: count, flocksVisible: 0, triangles: (b.idx.length / 3) * count };
  const forceCrows = game.params.get('crows') === '1';

  return {
    meshes: [mesh],
    stats,
    update(t, ax, az) {
      const cam = game.camera.position;
      const sky = game.systems.sky;
      uniforms.uLifeT.value = t % 4096;
      // dusk factor for the crow commute: evening twilight only
      let dusk = forceCrows ? 1 : 0;
      if (!forceCrows && sky && typeof sky.night === 'number') {
        const evening = typeof sky.time !== 'number' || sky.time > 12;
        dusk = evening ? smooth(0.03, 0.18, sky.night) * (1 - smooth(0.78, 0.95, sky.night)) : 0;
      }
      const day = 1 - smooth(0.7, 0.95, sharedUniforms.uNight.value); // gulls and geese roost at night
      let vis = 0;
      for (let i = 0; i < flocks.length; i++) {
        const f = flocks[i];
        const o = i * 4;
        let x = f.x, z = f.z, v, phase = 0;
        if (f.kind === 'gull') {
          const d = Math.hypot(f.x - cam.x, f.z - cam.z);
          v = (1 - smooth(FLOCK_RANGE - 500, FLOCK_RANGE, d)) * day;
        } else if (f.kind === 'crow') {
          // populated window centred on the camera's projection onto the commute line
          let s0 = (cam.x - f.x0) * f.dirX + (cam.z - f.z0) * f.dirZ - CROW_WINDOW / 2;
          s0 = Math.max(-CROW_WINDOW * 0.5, Math.min(f.lineLen - CROW_WINDOW * 0.5, s0));
          x = f.x0 + f.dirX * s0;
          z = f.z0 + f.dirZ * s0;
          phase = ((s0 % CROW_WINDOW) + CROW_WINDOW) % CROW_WINDOW;
          v = dusk;
        } else {
          v = day;
        }
        f.vis = v;
        if (v > 0.01) vis++;
        FA[o] = x - ax;
        FA[o + 1] = f.y;
        FA[o + 2] = z - az;
        FA[o + 3] = v;
        FB[o] = f.dirX;
        FB[o + 1] = f.dirZ;
        FB[o + 2] = f.wrap;
        FB[o + 3] = f.mode;
        FC[o] = f.tint[0];
        FC[o + 1] = f.tint[1];
        FC[o + 2] = f.tint[2];
        FC[o + 3] = phase;
      }
      stats.flocksVisible = vis;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
