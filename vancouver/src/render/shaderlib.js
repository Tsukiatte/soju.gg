// Shared lighting + fog for every material in the game.
//
// * Custom ShaderMaterials (terrain, buildings, roads, trees, water...) include GLSL.* chunks
//   and spread `sharedUniforms` into their uniforms (same object references => one update
//   per frame by the sky system changes every material).
// * Built-in three materials (MeshLambertMaterial, MeshBasicMaterial with fog:true) get the
//   SAME fog through patched ShaderChunks (installFogChunks), driven by scene.fog:
//     scene.fog = new THREE.Fog(color, density, heightFalloff)   // near/far are reinterpreted!
//   and are lit by the DirectionalLight + HemisphereLight that the sky system keeps in sync
//   with sharedUniforms.
//
// Fog model: exponential distance fog whose density decays with altitude, so the city hazes
// out with distance while the North Shore mountains stay readable above the haze.
import * as THREE from 'three';

export const sharedUniforms = {
  uSunDir: { value: new THREE.Vector3(0.35, 0.78, 0.5).normalize() }, // towards the sun, world space
  uSunColor: { value: new THREE.Color(1.0, 0.95, 0.86) },
  uSkyAmbient: { value: new THREE.Color(0.5, 0.58, 0.7) }, // light from above
  uGroundAmbient: { value: new THREE.Color(0.3, 0.29, 0.27) }, // bounce from below
  uFogColor: { value: new THREE.Color(0.72, 0.8, 0.9) },
  // x = density at sea level (1/m), y = height falloff (1/m), z = max opacity, w = unused
  uFogParams: { value: new THREE.Vector4(0.00012, 0.0011, 0.96, 0) },
  uTime: { value: 0 }, // seconds
  uNight: { value: 0 }, // 0 = day, 1 = full night (lit windows / lamps)
  uWet: { value: 0 }, // 0 = dry, 1 = rain-soaked
  // sky colours for cheap fake reflections on car paint / glass towers / water (set by the sky system)
  uSkyTop: { value: new THREE.Color(0.25, 0.45, 0.8) },
  uSkyHorizon: { value: new THREE.Color(0.72, 0.8, 0.9) },
  uGroundColor: { value: new THREE.Color(0.25, 0.26, 0.25) },
};

/**
 * Ground cut for closed road tubes (George Massey Tunnel): the terrain is not burned down to tunnel roads, so
 * near the portals the ground stands above the carriageway inside the tube. While the camera is in a tube (or on
 * its approach) roads.js describes it here and the terrain shader discards its fragments inside that box; from
 * outside nothing is cut, the ground simply covers the hidden tube.
 *   uTubeCut   xz of the two portals            uTubeCutW  x = half width (0 = no cut), y = world y of the roof
 */
export const tubeCutUniforms = {
  uTubeCut: { value: new THREE.Vector4(0, 0, 0, 0) },
  uTubeCutW: { value: new THREE.Vector2(0, 0) },
};

const FOG_FN = /* glsl */ `
float vsFogFactor(vec3 worldPos, vec3 camPos, float density, float falloff, float maxOpacity) {
  vec3 v = worldPos - camPos;
  float d = length(v);
  float t = falloff * v.y;
  float k = abs(t) > 1e-4 ? (1.0 - exp(-t)) / t : 1.0;
  float integ = density * exp(-falloff * max(camPos.y, 0.0)) * d * k;
  return clamp(1.0 - exp(-integ), 0.0, 1.0) * maxOpacity;
}
`;

export const GLSL = {
  /** uniform declarations for everything in sharedUniforms */
  uniforms: /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uFogColor;
uniform vec4 uFogParams;
uniform float uTime;
uniform float uNight;
uniform float uWet;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundColor;
`,
  /** vec3 vsLight(vec3 worldNormal): PS2-style vertex lighting (sun lambert + hemisphere ambient) */
  light: /* glsl */ `
vec3 vsLight(vec3 n) {
  float nl = max(dot(n, uSunDir), 0.0);
  float hemi = n.y * 0.5 + 0.5;
  return uSunColor * nl + mix(uGroundAmbient, uSkyAmbient, hemi);
}
`,
  /**
   * vec4 vsDecalLift(vec4 viewPos, float lift): the depth bias of every flat decal and light pool (blob shadows,
   * lamp pools, headlight beams, road paint, skid marks, wakes). gl_Position = projectionMatrix * vsDecalLift(mv, L).
   *
   * The vertex slides towards the eye along its own view ray, so it lands on the SAME pixel, by the fraction that
   * equals raising it `lift` metres (plus 3 mm per metre of distance) straight up: ground that stands less than
   * that above the decal's plane can no longer bury it, and anything taller (kerbs, cars, walls) still hides it.
   * The bias is a length in the world, not a depth-buffer quantity: it behaves the same with the reversed float
   * depth buffer and the fallback one, at every resolution, from the chase camera and from straight above (where
   * glPolygonOffset's slope term is 0 and its "units" are a few float ulps, i.e. nothing). Seen from below the
   * plane (under a bridge deck) there is no bias at all, so nothing shines through a deck. Do NOT combine it with
   * material.polygonOffset.
   */
  decal: /* glsl */ `
vec4 vsDecalLift(vec4 mv, float lift) {
  float h = -dot(viewMatrix[1].xyz, mv.xyz);          // eye height above the vertex (world up in view space)
  float f = h > 0.02 ? min((lift + 0.003 * length(mv.xyz)) / h, 0.3) : 0.0;
  return vec4(mv.xyz * (1.0 - f), mv.w);
}
`,
  /** vec3 vsEnv(vec3 dir): fake environment colour for a world-space direction (sky gradient / ground) */
  env: /* glsl */ `
vec3 vsEnv(vec3 d) {
  float up = clamp(d.y, -1.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyTop, pow(max(up, 0.0), 0.55));
  return mix(sky, uGroundColor, smoothstep(0.0, -0.25, up));
}
`,
  /** vec3 vsApplyFog(vec3 color, vec3 worldPos): call last in the fragment shader (uses cameraPosition) */
  fog:
    FOG_FN +
    /* glsl */ `
vec3 vsApplyFog(vec3 color, vec3 worldPos) {
  float f = vsFogFactor(worldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  return mix(color, uFogColor, f);
}
`,
};

let installed = false;
/** Patch three's built-in fog chunks so stock materials use the same fog. Call once, before any render. */
export function installFogChunks() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogWorldPos;
#endif
`;
  C.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogWorldPos = cameraPosition + transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif
`;
  C.fog_pars_fragment =
    /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogWorldPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;   // reinterpreted: density at sea level
    uniform float fogFar;    // reinterpreted: height falloff
  #endif
` +
    FOG_FN +
    /* glsl */ `
#endif
`;
  C.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float vsFogF = vsFogFactor(vFogWorldPos, cameraPosition, fogDensity, 0.0011, 0.96);
  #else
    float vsFogF = vsFogFactor(vFogWorldPos, cameraPosition, fogNear, fogFar, 0.96);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, vsFogF);
#endif
`;
}

/** Create the scene.fog object that mirrors sharedUniforms (sky system keeps it updated). */
export function makeSceneFog() {
  const p = sharedUniforms.uFogParams.value;
  return new THREE.Fog(sharedUniforms.uFogColor.value.getHex(), p.x, p.y);
}
/** Copy sharedUniforms fog values into scene.fog (call after changing them). */
export function syncSceneFog(scene) {
  if (!scene.fog) scene.fog = makeSceneFog();
  const p = sharedUniforms.uFogParams.value;
  scene.fog.color.copy(sharedUniforms.uFogColor.value);
  scene.fog.near = p.x;
  scene.fog.far = p.y;
}

/**
 * Convenience material for static world geometry with vertex lighting + shared fog.
 * Geometry attributes: position, normal, optional color (vec3), optional uv.
 * opts: { map, color (multiplier), vertexColors, alphaTest, side, emissive (THREE.Color added * uNight), transparent, opacity }
 */
export function worldMaterial(opts = {}) {
  const defines = {};
  if (opts.map) defines.USE_MAP_VS = 1;
  if (opts.vertexColors) defines.USE_VCOLOR = 1;
  if (opts.alphaTest) defines.ALPHA_TEST_VS = 1;
  const uniforms = {
    ...sharedUniforms,
    uMap: { value: opts.map || null },
    uColor: { value: new THREE.Color(opts.color ?? 0xffffff) },
    uEmissive: { value: new THREE.Color(opts.emissive ?? 0x000000) },
    uAlphaTest: { value: opts.alphaTest ?? 0 },
    uOpacity: { value: opts.opacity ?? 1 },
  };
  return new THREE.ShaderMaterial({
    defines,
    uniforms,
    side: opts.side ?? THREE.FrontSide,
    transparent: !!opts.transparent,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
#ifdef USE_VCOLOR
attribute vec3 color;
#endif
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  // NOTE: clip position goes through modelViewMatrix (three builds it on the CPU in float64);
  // never use viewMatrix * modelMatrix * position for gl_Position at 30 km world coordinates.
  #ifdef USE_INSTANCING
    vec4 lp = instanceMatrix * vec4(position, 1.0);
    vec3 ln = mat3(instanceMatrix) * normal;
  #else
    vec4 lp = vec4(position, 1.0);
    vec3 ln = normal;
  #endif
  vWorldPos = (modelMatrix * lp).xyz;          // only for fog / effects (precision is irrelevant there)
  vec3 n = normalize(mat3(modelMatrix) * ln);
  vLight = vsLight(n);
  vUv = uv;
  #ifdef USE_VCOLOR
    vCol = color;
  #else
    vCol = vec3(1.0);
  #endif
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uMap;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uAlphaTest;
uniform float uOpacity;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vec4 base = vec4(uColor * vCol, uOpacity);
  #ifdef USE_MAP_VS
    base *= texture2D(uMap, vUv);
  #endif
  #ifdef ALPHA_TEST_VS
    if (base.a < uAlphaTest) discard;
  #endif
  vec3 c = base.rgb * vLight + uEmissive * uNight;
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), base.a);
  #include <colorspace_fragment>
}`,
  });
}

/**
 * The same depth bias for a built-in three material (MeshBasicMaterial, ...): patches the vertex shader after
 * <project_vertex>. Use instead of material.polygonOffset on flat ground decals. Returns the material.
 */
export function applyDecalLift(material, lift = 0.04) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${GLSL.decal}\nvoid main() {`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n  mvPosition = vsDecalLift(mvPosition, ${lift.toFixed(4)});\n  gl_Position = projectionMatrix * mvPosition;`);
  };
  material.customProgramCacheKey = () => 'decalLift' + lift.toFixed(4);
  material.polygonOffset = false;
  return material;
}
