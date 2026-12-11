// Materials of the props system.
//   createPropMaterial(atlasTexture, textTexture, signTexture) -> ShaderMaterial for the vertex layout of propMesh.js
//       (works for THREE.BatchedMesh and plain meshes). Per-frame uniforms: uSigClock (signal clock modulo
//       the cycle, seconds), uPixelAngle (radians per rendered pixel).
//   createDecalMaterial() -> premultiplied-alpha decal material: blob shadows (darken), light pools and lamp
//       glows (additive, scaled by uNight). Attributes: position, aExt (corner x, corner y, size, kind), aCol.
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';
import { ATLAS, ATLAS_SIZE } from '../mesh/propMesh.js';

const tileRect = (name) => new THREE.Vector4(ATLAS[name][0] / ATLAS_SIZE, ATLAS[name][1] / ATLAS_SIZE, ATLAS[name][2] / ATLAS_SIZE, ATLAS[name][3] / ATLAS_SIZE);

export function createPropMaterial(atlas, text, sign = null) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...sharedUniforms,
      uAtlas: { value: atlas },
      uText: { value: text },
      uSign: { value: sign || atlas },
      uSigClock: { value: 0 },
      uPixelAngle: { value: 0.0015 },
      uTiles: { value: [tileRect('chain'), tileRect('plank'), tileRect('hedge'), tileRect('lattice')] },
    },
    vertexShader: /* glsl */ `
#include <batching_pars_vertex>
${GLSL.uniforms}
${GLSL.light}
attribute vec4 aNrm;   // normal xyz, w = baked shade
attribute vec4 aCol;   // sRGB colour, a = 1 -> text atlas
attribute vec4 aFx;    // kind, p0, p1, p2 (bytes / 255)
uniform float uSigClock;
uniform float uPixelAngle;
varying vec3 vBase;
varying vec3 vLight;
varying vec2 vUv;
varying vec2 vSel;     // x: 1 = text atlas, 2 = sign atlas, 3 = sign atlas outline only; y: tile id + 1 (0 = plain atlas uv)
varying vec3 vWorldPos;
varying float vFade;   // 1 = solid; below 1 the fragment is dithered away (hair lines far from the camera)
void main() {
  vFade = 1.0;
  mat4 bm = mat4(1.0);
  #ifdef USE_BATCHING
    bm = getBatchingMatrix(getIndirectIndex(gl_DrawID));
  #endif
  float kind = floor(aFx.x * 255.0 + 0.5);
  vec3 p = floor(aFx.yzw * 255.0 + 0.5);
  vec4 lp = bm * vec4(position, 1.0);
  vec4 mv = modelViewMatrix * lp;           // CPU float64 model-view: no jitter far from the origin
  vec3 ln = mat3(bm) * aNrm.xyz;
  vec3 n = normalize(mat3(modelMatrix) * ln);
  vec3 base = aCol.rgb * aCol.rgb;          // cheap sRGB -> linear
  float shade = aNrm.w;
  vec3 light = vsLight(n) * shade;
  vUv = uv;
  // aCol.a: 255 text atlas, 128 sign atlas (whole face), 64 sign atlas alpha as an outline, 0 prop atlas
  vSel = vec2(aCol.a > 0.75 ? 1.0 : (aCol.a > 0.375 ? 2.0 : (aCol.a > 0.125 ? 3.0 : 0.0)), 0.0);
  if (kind == 1.0) {
    light += vec3(uNight * p.x / 64.0);
  } else if (kind == 2.0) {
    // live signal state from contract A: local = (clock + offset) mod 50; group 0 green 0-21, yellow 21-24;
    // group 1 the same shifted by 25 s
    float local = mod(uSigClock + p.x, 50.0);
    float t0 = p.y > 0.5 ? 25.0 : 0.0;
    float st = (local >= t0 && local < t0 + 21.0) ? 2.0 : ((local >= t0 + 21.0 && local < t0 + 24.0) ? 1.0 : 0.0);
    float on = 0.0;
    if (p.z < 2.5) on = abs(st - p.z) < 0.5 ? 1.0 : 0.0;
    else if (p.z < 3.5) on = (st > 1.5 && local < t0 + 14.0) ? 1.0 : 0.0;                    // walk
    else if (p.z < 4.5) {                                                                   // hand
      bool walk = st > 1.5 && local < t0 + 14.0;
      bool clearance = st > 1.5 && !walk;
      on = walk ? 0.0 : (clearance ? step(0.5, fract(uSigClock)) : 1.0);
    } else {                                                                                // far dot
      base = st > 1.5 ? vec3(0.05, 1.0, 0.42) : (st > 0.5 ? vec3(1.0, 0.62, 0.05) : vec3(1.0, 0.06, 0.03));
      on = 1.0;
    }
    if (on > 0.5) {
      base = mix(base, vec3(1.0), 0.16);
      light = vec3(2.1 + 0.5 * uNight);
    } else {
      light *= 0.13;
    }
  } else if (kind == 3.0) {
    light += vec3(0.34 * uNight);
  } else if (kind == 4.0) {
    light = vec3(1.0);
  } else if (kind == 5.0) {
    vSel.y = p.x + 1.0;
  } else if (kind == 6.0) {
    // camera-facing line: at least ~1.2 px wide so far poles and wires do not shimmer
    vec3 dv = mat3(modelViewMatrix) * ln;
    vec3 side = cross(dv, mv.xyz);
    float sl = length(side);
    side = sl > 1e-5 ? side / sl : vec3(1.0, 0.0, 0.0);
    float minHw = 0.6 * length(mv.xyz) * uPixelAngle;
    float hw = max(uv.y, minHw);
    mv.xyz += side * (uv.x * hw);
    // wires (p.x = 1): once the real wire is under a third of the drawn width it thins out to nothing
    // (thin wires are gone by ~130 m, the thickest by ~350 m = the end of the near prop band: no pop there)
    if (p.x > 0.5) vFade = smoothstep(0.12, 0.36, uv.y / max(minHw, 1e-5));
    light = vsLight(vec3(0.0, 1.0, 0.0)) * shade * 0.75;
    vUv = vec2(${(8 / ATLAS_SIZE).toFixed(5)});
  } else if (kind == 7.0) {
    light += vec3(step(0.55, fract(uTime * 0.6)) * (1.0 + 2.5 * uNight));
  }
  vBase = base;
  vLight = light;
  vWorldPos = (modelMatrix * lp).xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uAtlas;
uniform sampler2D uText;
uniform sampler2D uSign;
uniform vec4 uTiles[4];
varying vec3 vBase;
varying vec3 vLight;
varying vec2 vUv;
varying vec2 vSel;
varying vec3 vWorldPos;
varying float vFade;
void main() {
  // 2x2 ordered dither (thresholds 1/8 .. 7/8): the same stipple language as the final PS2 quantise pass
  if (vFade < fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25))) + 0.125) discard;
  vec4 tx;
  if (vSel.y > 0.5) {
    vec4 r = uTiles[int(vSel.y - 0.5)];
    vec2 px = vec2(${(1 / ATLAS_SIZE).toFixed(6)});
    vec2 uvT = r.xy + px + fract(vUv) * (r.zw - 2.0 * px);
    tx = textureGrad(uAtlas, uvT, dFdx(vUv) * r.zw, dFdy(vUv) * r.zw);
  } else {
    tx = texture2D(uAtlas, vUv);
  }
  float ink = texture2D(uText, vUv).a;
  vec4 sg = texture2D(uSign, vUv, -0.6); // sharper lettering at a distance (the faces carry mip levels)
  vec3 c;
  if (vSel.x > 1.5) {
    if (sg.a < 0.5) discard;
    c = (vSel.x > 2.5 ? vBase : sg.rgb * vBase) * vLight;
  } else if (vSel.x > 0.5) {
    c = mix(vBase, vec3(0.94), ink) * vLight;
  } else {
    if (tx.a < 0.5) discard;
    c = tx.rgb * vBase * vLight;
  }
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

export function createDecalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uPixelAngle: { value: 0.0015 } },
    transparent: true,
    side: THREE.DoubleSide, // ground quads are wound either way
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.decal}
attribute vec4 aExt;   // corner x, corner y (-1..1), sprite radius (m), kind: 0 shadow, 1 light pool, 2 glow sprite
attribute vec4 aCol;
uniform float uPixelAngle;
varying vec2 vC;
varying vec4 vCol;
varying float vKind;
varying vec3 vWorldPos;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vKind = aExt.w;
  vC = aExt.xy;
  vCol = aCol;
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  if (aExt.w > 1.5) {
    float d = length(mv.xyz);
    float s = max(aExt.z, 2.4 * d * uPixelAngle);
    mv.xyz *= max(0.0, 1.0 - 0.7 / max(d, 0.71));   // towards the camera: in front of its own lamp housing
    mv.xy += aExt.xy * s;
  } else {
    mv = vsDecalLift(mv, 0.04);   // ground quads: depth bias as a world-space lift (shaderlib GLSL.decal)
  }
  gl_Position = projectionMatrix * mv;
  if (aExt.w > 0.5 && uNight < 0.03) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // lights are off by day
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec2 vC;
varying vec4 vCol;
varying float vKind;
varying vec3 vWorldPos;
void main() {
  vec4 o;
  float r2 = dot(vC, vC);
  if (vKind < 0.5) {
    vec2 a = abs(vC);
    float e = (1.0 - smoothstep(0.45, 1.0, a.x)) * (1.0 - smoothstep(0.45, 1.0, a.y));
    o = vec4(0.0, 0.0, 0.0, vCol.a * e);
  } else if (vKind < 1.5) {
    float f = max(1.0 - r2, 0.0);
    o = vec4(vCol.rgb * vCol.rgb * (f * f * 0.34 * uNight), 0.0);
  } else {
    float f = max(1.0 - r2, 0.0);
    float core = smoothstep(0.86, 1.0, f);
    o = vec4((vCol.rgb * vCol.rgb * (f * f * f * 0.55) + vec3(core)) * uNight, 0.0);
  }
  o *= 1.0 - vsFogFactor(vWorldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  gl_FragColor = o;
  #include <colorspace_fragment>
}`,
  });
}
