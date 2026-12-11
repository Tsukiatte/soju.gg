// Car materials, built on the shared lighting / fog chunks of src/render/shaderlib.js.
// Everything is lit per vertex (PS2 style): sun + hemisphere ambient, the fake sky-gradient
// reflection (GLSL.env mirrored about the view vector, weighted by a fresnel-ish term) and a
// sun highlight are all evaluated in the vertex shader.
//
// Public surface:
//   FINISHES, finishFromName(name) -> 'solid' | 'metallic' | 'pearl' | 'matte'
//   makeBodyMaterial()             body + glass + lamps of one car (also works with InstancedMesh)
//   applyPaint(material, hex, finish, hex2?)
//   makeTrafficMaterial()          the same shader for InstancedMesh + per-instance colour (LOD1)
//   makeWheelMaterial(style, rimHex)   textured wheel (cached per style + colour)
//   rimTexture(style)              cached THREE.DataTexture of the procedural rim face
//   makeShadowMaterial()           soft blob shadow decal (GLSL.decal depth bias, no depth write)
//   makeGlowMaterial(lampsUniform) additive lamp sprites + headlight beams
//
// Geometry attributes expected by the body material: position, normal, color (linear rgb),
// aParams (x paint slot 0|1|2, y reflectivity, z lamp channel 0..5, w matte).
// Lamp channels (uniform float uLamps[6]): 1 head, 2 brake/tail, 3 reverse, 4 indicator L, 5 indicator R.
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';
import { rimTexturePixels } from './cars/_wheel.js';

/** x env strength, y fresnel strength, z sun highlight strength, w highlight exponent, flop, tint mix */
export const FINISHES = {
  solid: { env: 0.1, fresnel: 0.6, spec: 0.85, power: 70, flop: 0.0, tint: 0.0 },
  metallic: { env: 0.13, fresnel: 0.5, spec: 0.95, power: 22, flop: 0.35, tint: 0.45 },
  pearl: { env: 0.12, fresnel: 0.55, spec: 0.9, power: 16, flop: 0.25, tint: 0.75 },
  matte: { env: 0.015, fresnel: 0.08, spec: 0.22, power: 5, flop: 0.0, tint: 0.3 },
};

export function finishFromName(name = '') {
  if (/magno|matte|stealth|frozen|satin/i.test(name)) return 'matte';
  if (/pearl|tricoat|tintcoat|quadcoat|multi-coat|crystal|mica/i.test(name)) return 'pearl';
  if (/metallic|silver|grey|gray|silica|gun|titan|tungsten|quicksilver/i.test(name)) return 'metallic';
  return 'solid';
}

const LAMP_GLSL = /* glsl */ `
vec3 carLampColor(int ch) {
  return ch == 1 ? vec3(1.0, 0.94, 0.8) : ch == 2 ? vec3(1.0, 0.06, 0.03) : ch == 3 ? vec3(0.95) : vec3(1.0, 0.48, 0.04);
}
float carLampLevel(int ch, float base) {
  return ch >= 4 ? base * step(0.5, fract(uTime * 1.5)) : base;
}
`;

const BODY_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.env}
${LAMP_GLSL}
attribute vec3 color;
attribute vec4 aParams;
uniform vec3 uPaint;
uniform vec3 uPaint2;
uniform vec4 uFinish;
uniform vec2 uFinish2;
uniform float uLamps[6];
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  #ifdef USE_INSTANCING
    vec4 lp = instanceMatrix * vec4(position, 1.0);
    vec3 ln = mat3(instanceMatrix) * normal;
  #else
    vec4 lp = vec4(position, 1.0);
    vec3 ln = normal;
  #endif
  vec4 wp = modelMatrix * lp;
  vWorldPos = wp.xyz;
  vec3 N = normalize(mat3(modelMatrix) * ln);
  vec3 V = normalize(cameraPosition - wp.xyz);
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  float isPaint = step(0.5, aParams.x);
  vec3 paint = aParams.x > 1.5 ? uPaint2 : uPaint;
  #ifdef USE_INSTANCING_COLOR
    if (aParams.x < 1.5) paint = instanceColor;
  #endif
  vec3 albedo = mix(color, paint * color, isPaint);
  albedo *= 1.0 + isPaint * uFinish2.x * (ndv - 0.65);
  float envK = mix(aParams.y * 0.12, uFinish.x, isPaint);
  float freK = mix(aParams.y * 0.8, uFinish.y, isPaint);
  float specK = mix((1.0 - aParams.w) * 0.6 * step(0.01, aParams.y), uFinish.z, isPaint);
  float specP = mix(48.0, uFinish.w, isPaint);
  vec3 tint = mix(vec3(1.0), mix(vec3(1.0), paint + 0.25, uFinish2.y), isPaint);
  float sun = pow(max(dot(R, uSunDir), 0.0), specP) * specK;
  // a little top light so that horizontal and vertical panels separate even on white paint
  vec3 c = albedo * vsLight(N) * (0.66 + 0.1 * N.y) + vsEnv(R) * (envK + freK * fres) + uSunColor * tint * sun;
  int ch = int(aParams.z + 0.5);
  if (ch > 0) {
    float on = uLamps[ch];
    #ifdef USE_INSTANCING
      on = max(on, ch == 1 ? uNight : ch == 2 ? uNight * 0.35 : 0.0);
    #endif
    c += carLampColor(ch) * carLampLevel(ch, on) * 1.25;
  }
  vColor = c;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;

const BODY_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vColor, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

/** Body material of one car. Each car gets its own instance (own paint + lamp uniforms). */
export function makeBodyMaterial() {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...sharedUniforms,
      uPaint: { value: new THREE.Color(0xb0121b) },
      uPaint2: { value: new THREE.Color(0x0c0d0f) },
      uFinish: { value: new THREE.Vector4(0.1, 0.6, 0.85, 70) },
      uFinish2: { value: new THREE.Vector2(0, 0) },
      uLamps: { value: [0, 0, 0, 0, 0, 0] },
    },
    vertexShader: BODY_VS,
    fragmentShader: BODY_FS,
  });
  m.name = 'carBody';
  return m;
}

export function applyPaint(material, hex, finish = 'solid', hex2 = null) {
  const f = FINISHES[finish] || FINISHES.solid;
  const u = material.uniforms;
  u.uPaint.value.set(hex);
  if (hex2 != null) u.uPaint2.value.set(hex2);
  u.uFinish.value.set(f.env, f.fresnel, f.spec, f.power);
  u.uFinish2.value.set(f.flop, f.tint);
}

/**
 * Material for traffic drawn through THREE.InstancedMesh with the LOD1 geometry: paint vertices
 * take instanceColor (mesh.setColorAt), head / tail lamps follow uNight automatically.
 */
export function makeTrafficMaterial() {
  const m = makeBodyMaterial();
  m.name = 'carTraffic';
  applyPaint(m, 0xffffff, 'solid', 0xe9ebee);
  return m;
}

const rimTextures = new Map();
export function rimTexture(style) {
  let t = rimTextures.get(style);
  if (!t) {
    const size = 128;
    t = new THREE.DataTexture(rimTexturePixels(style, size), size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    rimTextures.set(style, t);
  }
  return t;
}

const wheelMaterials = new Map();
/** Textured wheel material; shared by every wheel with the same rim style and colour. */
export function makeWheelMaterial(style = 'five', rimHex = 0xb8bcc2) {
  const key = style + '|' + rimHex;
  let m = wheelMaterials.get(key);
  if (m) return m;
  m = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uMap: { value: rimTexture(style) }, uRim: { value: new THREE.Color(rimHex) } },
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.env}
varying vec3 vLight;
varying vec3 vEnv;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vec3 N = normalize(mat3(modelMatrix) * normal);
  vec3 V = normalize(cameraPosition - wp.xyz);
  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vLight = vsLight(N);
  vEnv = vsEnv(R) * (0.12 + 0.5 * fres) + uSunColor * pow(max(dot(R, uSunDir), 0.0), 20.0) * 0.5;
  vUv = uv;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uMap;
uniform vec3 uRim;
varying vec3 vLight;
varying vec3 vEnv;
varying vec3 vWorldPos;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  vec3 c = mix(t.rgb, t.rgb * uRim, t.a) * vLight + vEnv * t.a;
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
  });
  m.name = 'carWheel';
  wheelMaterials.set(key, m);
  return m;
}

/** Soft blob shadow: unit quad in XZ with uv 0..1, drawn as a decal just above the ground. */
export function makeShadowMaterial() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uOpacity: { value: 0.7 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
${GLSL.decal}
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * vsDecalLift(modelViewMatrix * vec4(position, 1.0), 0.05);
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vec2 q = abs(vUv * 2.0 - 1.0);
  float d = pow(pow(q.x, 4.0) + pow(q.y, 4.0), 0.25);
  float a = (1.0 - smoothstep(0.6, 1.0, d)) * uOpacity;
  a *= 1.0 - vsFogFactor(vWorldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`,
  });
  m.name = 'carShadow';
  return m;
}

/**
 * Additive lamp glow sprites and headlight beam quads. Attributes: position (sprite centre, or
 * the real vertex for beams), aCorner (-1..1 quad corner / beam uv), aInfo (x sprite size in m,
 * y lamp channel, z kind: 0 sprite, 1 ground beam). lampsUniform is the body material's uLamps.
 */
export function makeGlowMaterial(lampsUniform) {
  const m = new THREE.ShaderMaterial({
    // uBeam: body space -> the ground plane under the car, still in body space (identity until the car is
    // given its ground with car.setGround): the beams lie on the road, not in the plane of a pitching body
    uniforms: { ...sharedUniforms, uLamps: lampsUniform, uBeam: { value: new THREE.Matrix4() } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.decal}
${LAMP_GLSL}
attribute vec2 aCorner;
attribute vec3 aInfo;
uniform float uLamps[6];
uniform mat4 uBeam;
varying vec2 vC;
varying vec3 vTint;
varying float vKind;
void main() {
  int ch = int(aInfo.y + 0.5);
  vTint = carLampColor(ch) * carLampLevel(ch, uLamps[ch]);
  vC = aCorner;
  vKind = aInfo.z;
  vec4 mv;
  if (aInfo.z < 0.5) {
    mv = modelViewMatrix * vec4(position, 1.0);
    mv.xy += aCorner * aInfo.x;
    mv.z += 0.3; // towards the camera so the body does not clip the sprite
  } else {
    // ground beam: a 16 m flat quad cannot follow the road, so its depth test is the road's plane plus a
    // tolerance that grows along the beam (crests, dips, the start of a ramp); see GLSL.decal
    mv = vsDecalLift(modelViewMatrix * (uBeam * vec4(position, 1.0)), 0.14 + 0.36 * aCorner.y);
  }
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
varying vec2 vC;
varying vec3 vTint;
varying float vKind;
void main() {
  float a;
  if (vKind < 0.5) {
    float r = length(vC);
    a = pow(max(0.0, 1.0 - r), 2.2) * (0.3 + 0.7 * uNight);
  } else {
    a = smoothstep(1.0, 0.15, abs(vC.x)) * smoothstep(0.0, 0.1, vC.y) * pow(1.0 - vC.y, 1.3) * 0.5 * uNight;
  }
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`,
  });
  m.name = 'carGlow';
  return m;
}
