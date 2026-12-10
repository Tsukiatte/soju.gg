// Night lights of the ambient-life system: ONE additive point-sprite mesh for every small light that is
// not a street lamp or a window - ship deck / anchor / navigation lights, aircraft landing lights, strobes
// and beacons, ski-run floodlights on the North Shore, red aircraft-warning beacons on towers and bridges,
// harbour buoys and lighthouses. Brightness follows sharedUniforms.uNight (some kinds also show by day).
//
// Public surface (used by life.js and the other life modules):
//   createLights(game) -> {
//     mesh, begin(anchorX, anchorZ, t), add(x, y, z, kind, size, phase, gain), end(), count, refreshStatic(), dispose() }
//   KIND: LIGHT.* from lifeModels.js plus SKI / TOWER / BUOY_R / BUOY_G / HOUSE
// add() takes WORLD coordinates and is allocation-free; static lights are replayed every frame.
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';
import { llToXZ } from '../../core/geo.js';
import { LIGHT } from '../mesh/lifeModels.js';
import { SKI_RUNS, BEACONS, NAV_LIGHTS } from './waypoints.js';
import { hash1 } from './common.js';

export const KIND = Object.freeze({ ...LIGHT, SKI: 7, TOWER: 8, BUOY_R: 9, BUOY_G: 10, HOUSE: 11 });

const MAX_LIGHTS = 1024;
/** Lights further than this from the camera are skipped (except the far-visible static kinds). */
const DYNAMIC_RANGE = 26000;

// per kind: r, g, b, dayVisibility, minPixels, blinkPeriod (0 = steady), duty, fogResist
const TABLE = [];
TABLE[KIND.WHITE] = [1.0, 0.96, 0.86, 0.0, 1.7, 0, 1, 0.3];
TABLE[KIND.WARM] = [1.0, 0.72, 0.36, 0.0, 1.9, 0, 1, 0.3];
TABLE[KIND.RED] = [1.0, 0.1, 0.06, 0.0, 1.5, 0, 1, 0.2];
TABLE[KIND.GREEN] = [0.1, 1.0, 0.35, 0.0, 1.5, 0, 1, 0.2];
TABLE[KIND.BEACON] = [1.0, 0.12, 0.08, 0.6, 1.8, 1.1, 0.22, 0.4];
TABLE[KIND.STROBE] = [1.0, 1.0, 1.0, 0.9, 2.0, 1.3, 0.08, 0.5];
TABLE[KIND.LANDING] = [1.0, 0.97, 0.9, 1.0, 2.2, 0, 1, 0.6];
TABLE[KIND.SKI] = [1.0, 0.93, 0.78, 0.0, 1.8, 0, 1, 0.72];
TABLE[KIND.TOWER] = [1.0, 0.08, 0.05, 0.12, 1.9, 2.6, 0.5, 0.5];
TABLE[KIND.BUOY_R] = [1.0, 0.1, 0.06, 0.0, 1.6, 4.0, 0.14, 0.3];
TABLE[KIND.BUOY_G] = [0.1, 1.0, 0.35, 0.0, 1.6, 4.0, 0.14, 0.3];
TABLE[KIND.HOUSE] = [1.0, 0.98, 0.9, 0.0, 2.2, 5.0, 0.1, 0.6];

const VERT = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform float uLifeT;
uniform float uPxScale;
attribute vec4 aCol;    // rgb, day visibility
attribute vec4 aFx;     // size (m), min pixels, blink period (s), phase 0..1
attribute vec2 aMisc;   // duty 0..1, fog resistance 0..1
varying vec3 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(length(mv.xyz), 1.0);
  float px = aFx.x * uPxScale / dist;
  float size = max(px, aFx.y);
  float k = sqrt(clamp(px / aFx.y, 0.0, 1.0));              // sub-pixel lights dim instead of vanishing
  float on = 1.0;
  if (aFx.z > 0.0) {
    float ph = fract(uLifeT / aFx.z + aFx.w);
    float e = min(0.12, aMisc.x * 0.5);
    on = smoothstep(0.0, e, ph) * (1.0 - smoothstep(aMisc.x, aMisc.x + e, ph));
  } else {
    on = 0.9 + 0.1 * sin(uLifeT * 2.3 + aFx.w * 40.0);      // steady lamps shimmer a little
  }
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  float f = vsFogFactor(wp, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  float vis = 1.0 - f * (1.0 - aMisc.y);
  float night = mix(aCol.a, 1.0, uNight);
  vCol = aCol.rgb * (on * vis * night * mix(0.45, 1.0, k));
  gl_PointSize = min(size, 48.0) * step(0.004, on * night);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  float core = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vCol * (core * core * 1.6 + core * 0.35), 1.0);
  #include <colorspace_fragment>
}`;

const _ll = { x: 0, z: 0 };

export function createLights(game) {
  const pos = new Float32Array(MAX_LIGHTS * 3);
  const col = new Float32Array(MAX_LIGHTS * 4);
  const fx = new Float32Array(MAX_LIGHTS * 4);
  const misc = new Float32Array(MAX_LIGHTS * 2);
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aCol = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
  const aFx = new THREE.BufferAttribute(fx, 4).setUsage(THREE.DynamicDrawUsage);
  const aMisc = new THREE.BufferAttribute(misc, 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos);
  geo.setAttribute('aCol', aCol);
  geo.setAttribute('aFx', aFx);
  geo.setAttribute('aMisc', aMisc);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const uniforms = { ...sharedUniforms, uLifeT: { value: 0 }, uPxScale: { value: 500 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Points(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 20;
  mesh.name = 'life-lights';

  // static lights in world space: x, y, z, kind, size, phase
  let statics = new Float64Array(0);
  let staticCount = 0;
  let n = 0;
  let ax = 0;
  let az = 0;
  let camX = 0;
  let camZ = 0;

  function buildStatic() {
    const out = [];
    const world = game.world;
    const hasTerrain = !!world.terrain;
    const put = (x, y, z, kind, size, phase) => out.push(x, y, z, kind, size, phase);
    // ski runs: a string of floodlights down each run, lodge lights at the top
    SKI_RUNS.forEach((r, ri) => {
      llToXZ(r[1], r[0], _ll);
      const x0 = _ll.x, z0 = _ll.z;
      const yaw = (r[2] * Math.PI) / 180;
      const fx0 = Math.sin(yaw), fz0 = -Math.cos(yaw);
      const count = Math.round(r[3] / 46);
      for (let i = 0; i <= count; i++) {
        const d = (i / count) * r[3];
        const wig = Math.sin(d * 0.006 + ri * 1.7) * 38;
        const side = i % 2 ? 16 : -16;
        const x = x0 + fx0 * d + -fz0 * (wig + side);
        const z = z0 + fz0 * d + fx0 * (wig + side);
        const y = hasTerrain ? world.heightAt(x, z) + 11 : r[4] - d * 0.33;
        put(x, y, z, KIND.SKI, 7.5, hash1(ri * 131 + i));
      }
      for (let i = 0; i < 4; i++) {
        const x = x0 - fx0 * 40 + (i - 1.5) * 18, z = z0 - fz0 * 40 + (i % 2) * 14;
        put(x, (hasTerrain ? world.heightAt(x, z) : r[4]) + 8, z, KIND.WARM, 6, hash1(ri * 17 + i));
      }
    });
    BEACONS.forEach((b, i) => {
      llToXZ(b[1], b[0], _ll);
      const g = Math.max(0, world.heightAt(_ll.x, _ll.z));
      put(_ll.x, g + b[2] + 2, _ll.z, KIND.TOWER, 5, hash1(i * 7 + 3));
    });
    NAV_LIGHTS.forEach((b, i) => {
      llToXZ(b[1], b[0], _ll);
      const kind = b[3] === 'w' ? KIND.HOUSE : b[3] === 'r' ? KIND.BUOY_R : KIND.BUOY_G;
      const g = b[3] === 'w' ? Math.max(0, world.heightAt(_ll.x, _ll.z)) : 0;
      put(_ll.x, g + b[2], _ll.z, kind, b[3] === 'w' ? 4.5 : 1.6, hash1(i * 13 + 5));
    });
    statics = new Float64Array(out);
    staticCount = out.length / 6;
  }

  function add(x, y, z, kind, size, phase = 0, gain = 1) {
    if (n >= MAX_LIGHTS) return;
    const t = TABLE[kind];
    const o3 = n * 3;
    const o4 = n * 4;
    pos[o3] = x - ax;
    pos[o3 + 1] = y;
    pos[o3 + 2] = z - az;
    col[o4] = t[0] * gain;
    col[o4 + 1] = t[1] * gain;
    col[o4 + 2] = t[2] * gain;
    col[o4 + 3] = t[3];
    fx[o4] = size;
    fx[o4 + 1] = t[4];
    fx[o4 + 2] = t[5];
    fx[o4 + 3] = phase;
    misc[n * 2] = t[6];
    misc[n * 2 + 1] = t[7];
    n++;
  }

  return {
    mesh,
    KIND,
    get count() {
      return n;
    },
    refreshStatic: buildStatic,
    /** true when a dynamic light at (x, z) is worth adding this frame */
    inRange(x, z) {
      const dx = x - camX, dz = z - camZ;
      return dx * dx + dz * dz < DYNAMIC_RANGE * DYNAMIC_RANGE;
    },
    begin(anchorX, anchorZ, t) {
      ax = anchorX;
      az = anchorZ;
      camX = game.camera.position.x;
      camZ = game.camera.position.z;
      n = 0;
      uniforms.uLifeT.value = t % 4096;
      const h = game.pipeline?.height || 600;
      uniforms.uPxScale.value = h / (2 * Math.tan((game.camera.fov * Math.PI) / 360));
      // static lights only matter when it is getting dark (tower beacons keep a faint day blink)
      const dark = sharedUniforms.uNight.value > 0.02;
      for (let i = 0; i < staticCount; i++) {
        const o = i * 6;
        const kind = statics[o + 3];
        if (!dark && kind !== KIND.TOWER) continue;
        add(statics[o], statics[o + 1], statics[o + 2], kind, statics[o + 4], statics[o + 5], 1);
      }
    },
    add,
    end() {
      geo.setDrawRange(0, n);
      aPos.needsUpdate = true;
      aCol.needsUpdate = true;
      aFx.needsUpdate = true;
      aMisc.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
