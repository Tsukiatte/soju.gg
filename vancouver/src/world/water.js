// System 'water': the sea. One opaque plane at y = 0 that follows the camera out to the far plane.
// PS2-style look: two scrolling tiling wave textures, sky tint (uSkyTop / uSkyHorizon), a sun glitter
// streak, turquoise shallows and dark deep water from a low-resolution "distance from shore" map that
// is built once from the terrain data. No blending, no sorting: the terrain under sea-level water is
// carved to about -4 m by the pipeline, so the shoreline is a clean depth intersection.
//
// Public surface:
//   create(game) -> system { init, update, dispose, stats }
//   WATER_GLSL            fragment chunk `vec3 vsWater(vec2 wxz, vec3 worldPos, float depth01)`; needs
//                         GLSL.uniforms and a `uRipple` sampler (getRippleTexture()). Used by the terrain
//                         shader for lakes so fresh water matches the sea.
//   getRippleTexture()    shared THREE.DataTexture (RGBA, repeat, mipmapped)
import * as THREE from 'three';
import { HALF, WORLD, HN, HEIGHT_SCALE, HEIGHT_OFFSET, LC } from '../core/config.js';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';
import { makeRippleTexture } from './textures/ground.js';

const SNAP = 256; // plane origin snaps to this (multiple of both wave tile sizes => no texture swimming)
const DEPTH_N = 1024; // shore-distance map resolution (64 m texels)
const DEPTH_BLUR_RADIUS = 3; // texels per box pass
const DEPTH_BLUR_PASSES = 3;
const SEA_HEIGHT_FALLBACK = 0.3; // without land classes: below this height (m) counts as sea
// plane vertices along each axis (m from the camera): dense near, reaching past the 90 km far plane
const RINGS = [-95000, -40000, -15000, -5000, -1500, -400, 0, 400, 1500, 5000, 15000, 40000, 95000];

let rippleTex = null;
export function getRippleTexture() {
  if (!rippleTex) {
    const r = makeRippleTexture(64);
    rippleTex = new THREE.DataTexture(r.data, r.size, r.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    rippleTex.wrapS = rippleTex.wrapT = THREE.RepeatWrapping;
    rippleTex.magFilter = THREE.LinearFilter;
    rippleTex.minFilter = THREE.LinearMipmapLinearFilter;
    rippleTex.generateMipmaps = true;
    rippleTex.needsUpdate = true;
  }
  return rippleTex;
}

export const WATER_GLSL = /* glsl */ `
uniform sampler2D uRipple;
// wxz: horizontal metres relative to an origin that is a multiple of 256 m (float precision);
// depth01: 0 = shallows, 1 = deep water.
vec3 vsWater(vec2 wxz, vec3 wp, float depth01) {
  vec3 toCam = cameraPosition - wp;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-3);
  // two scrolling tiled wave layers: 16 m ripples and an 81 m swell turned 18 degrees so they never line up
  // (the swell also bends the ripple lookup a little, which breaks up long straight wave lines)
  vec4 rb = texture2D(uRipple, vec2(3.0 * wxz.x + wxz.y, 3.0 * wxz.y - wxz.x) * 0.00390625 + uTime * vec2(-0.011, 0.019));
  vec4 ra = texture2D(uRipple, wxz * 0.0625 + (rb.yz - 0.5) * 0.45 + uTime * vec2(0.031, 0.017));
  // A tiled wave layer reads as a regular lattice (moire) when many of its periods fit across the screen:
  // water seen from a bridge deck, a bluff or a mountain road. mpp = metres per pixel ACROSS the view (the
  // better resolved footprint axis; along the view mip-mapping already flattens the tiles, which is the
  // streaky look low over the water and stays as it was). Each layer fades out before its period drops
  // under ~40 pixels and hands over to the next larger one: 16 m ripples -> 81 m swell -> ~420 m wind
  // patches (looked up in WORLD metres: wxz restarts every 256 / 512 m, which only suits the two small
  // tiles) -> plain water.
  float mpp = min(length(dFdx(wp.xz)), length(dFdy(wp.xz)));
  float big = smoothstep(0.8, 2.0, mpp);
  float fineA = 1.0 - smoothstep(0.16, 0.4, mpp);
  float calm = fineA / (1.0 + dist * 0.004);   // ripples also flatten with distance
  float calmB = (1.0 - big) / (1.0 + dist * 0.0012);
  float calmC = big * (1.0 - smoothstep(4.0, 10.0, mpp));
  vec4 rc = texture2D(uRipple, vec2(0.83 * wp.x - 0.56 * wp.z, 0.56 * wp.x + 0.83 * wp.z) * 0.0024 + uTime * vec2(0.0021, -0.0013));
  vec2 slope = (ra.xy - 0.5) * (0.5 * calm) + (rb.zw - 0.5) * (0.16 * calmB) + (rc.xy - 0.5) * (0.05 * calmC);
  vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
  float fres = pow(1.0 - max(dot(V, n), 0.0), 4.0);
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.55));
  vec3 lit = uSkyAmbient * 0.9 + uSunColor * (0.2 + 0.5 * max(uSunDir.y, 0.0));
  // Burrard Inlet / English Bay: grey-blue to deep teal (was a tropical turquoise in the shallows)
  vec3 body = mix(vec3(0.045, 0.2, 0.22), vec3(0.012, 0.06, 0.1), depth01) * lit;
  body *= 1.0 + (ra.z - 0.5) * 0.5 * calm + (rb.x - 0.5) * 0.3 * calmB + (rc.z - 0.5) * 0.22 * calmC;
  vec3 col = mix(body, sky, 0.16 + 0.74 * fres);
  // sun glitter: a sparkling streak on the water under the sun
  vec2 vh = normalize(-toCam.xz + vec2(1e-4));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-4));
  float streak = pow(max(dot(vh, sh), 0.0), 40.0) * smoothstep(0.0, 0.12, uSunDir.y) * (1.0 - uNight);
  // the glitter follows the same hand-over, so the sun path is a soft streak (not a dot lattice) far out
  float sparkle = smoothstep(0.5, 0.66, 0.55 + 0.55 * ((ra.w - 0.5) * fineA + (rb.y - 0.5) * (1.0 - big)) + 0.3 * (rc.w - 0.5) * calmC);
  float low = 1.0 - V.y;
  col += uSunColor * streak * (0.08 + 1.5 * sparkle) * low * low;
  return col;
}
`;

const yieldTask = () => new Promise((r) => setTimeout(r, 0));

/** Box blur (running sum) of an N x N float field along x then y, in place via tmp. Edges clamp. */
function boxBlur(a, tmp, n, radius) {
  const w = radius * 2 + 1;
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? a : tmp;
    const dst = pass === 0 ? tmp : a;
    const step = pass === 0 ? 1 : n;
    const line = pass === 0 ? n : 1;
    for (let l = 0; l < n; l++) {
      const base = l * line;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[base + Math.min(n - 1, Math.max(0, k)) * step];
      for (let i = 0; i < n; i++) {
        dst[base + i * step] = sum / w;
        const add = Math.min(n - 1, i + radius + 1);
        const sub = Math.max(0, i - radius);
        sum += src[base + add * step] - src[base + sub * step];
      }
    }
  }
}

/** 0 on land ... 1 in open water, blurred so it ramps over a few hundred metres from the shore. */
async function buildDepthMap(terrain) {
  const n = DEPTH_N;
  const per = HN / n; // cells per texel side
  const f = new Float32Array(n * n);
  const lc = terrain.landclass;
  const hts = terrain.heights;
  const seaRaw = (SEA_HEIGHT_FALLBACK - HEIGHT_OFFSET) / HEIGHT_SCALE;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let sea = 0;
      for (let cj = 0; cj < per; cj++) {
        const j = y * per + cj;
        for (let ci = 0; ci < per; ci++) {
          const i = x * per + ci;
          if (lc ? lc[j * HN + i] === LC.SEA : hts[j * (HN + 1) + i] < seaRaw) sea++;
        }
      }
      f[y * n + x] = sea / (per * per);
    }
    if ((y & 127) === 127) await yieldTask();
  }
  const tmp = new Float32Array(n * n);
  for (let p = 0; p < DEPTH_BLUR_PASSES; p++) {
    boxBlur(f, tmp, n, DEPTH_BLUR_RADIUS);
    await yieldTask();
  }
  const out = new Uint8Array(n * n);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(f[i] * 255);
  return out;
}

export function create(game) {
  let mesh = null;
  let depthTex = null;
  let material = null;

  return {
    name: 'water',
    async init() {
      const terrain = game.world.terrain;
      let depth;
      if (terrain && terrain.ready && terrain.heights) {
        depth = await buildDepthMap(terrain);
      } else {
        depth = new Uint8Array(DEPTH_N * DEPTH_N).fill(255); // no terrain: open sea everywhere
      }
      depthTex = new THREE.DataTexture(depth, DEPTH_N, DEPTH_N, THREE.RedFormat, THREE.UnsignedByteType);
      depthTex.magFilter = THREE.LinearFilter;
      depthTex.minFilter = THREE.LinearFilter;
      depthTex.generateMipmaps = false;
      depthTex.needsUpdate = true;

      const n = RINGS.length;
      const pos = new Float32Array(n * n * 3);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          pos[(j * n + i) * 3] = RINGS[i];
          pos[(j * n + i) * 3 + 2] = RINGS[j];
        }
      }
      const idx = [];
      for (let j = 0; j < n - 1; j++) {
        for (let i = 0; i < n - 1; i++) {
          const a = j * n + i;
          idx.push(a, a + n, a + n + 1, a, a + n + 1, a + 1);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 140000);

      material = new THREE.ShaderMaterial({
        uniforms: {
          ...sharedUniforms,
          uRipple: { value: getRippleTexture() },
          uDepth: { value: depthTex },
        },
        vertexShader: /* glsl */ `
varying vec3 vWorldPos;
varying vec2 vLocal;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;
  vLocal = position.xz;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`,
        fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
${WATER_GLSL}
uniform sampler2D uDepth;
varying vec3 vWorldPos;
varying vec2 vLocal;
void main() {
  vec2 uv = (vWorldPos.xz + ${HALF.toFixed(1)}) / ${WORLD.toFixed(1)};
  float d = texture2D(uDepth, clamp(uv, 0.0, 1.0)).r;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) d = 1.0;
  vec3 c = vsWater(vLocal, vWorldPos, smoothstep(0.5, 0.97, d));
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
      });
      mesh = new THREE.Mesh(geo, material);
      mesh.name = 'water';
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      game.scene.add(mesh);
    },

    update() {
      if (!mesh) return;
      if (!game.systems.sky) sharedUniforms.uTime.value = game.time.now; // normally advanced by the sky system
      const c = game.camera.position;
      const x = Math.round(c.x / SNAP) * SNAP;
      const z = Math.round(c.z / SNAP) * SNAP;
      if (x !== mesh.position.x || z !== mesh.position.z) {
        mesh.position.set(x, 0, z);
        mesh.updateMatrix();
      }
    },

    dispose() {
      if (!mesh) return;
      game.scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
      depthTex.dispose();
      mesh = null;
    },

    stats() {
      return { triangles: mesh ? (RINGS.length - 1) * (RINGS.length - 1) * 2 : 0 };
    },
  };
}
