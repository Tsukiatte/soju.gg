// Weather: the per-weather look table and the rain streak particles.
// Used by src/render/sky.js (the 'sky' system owns the state; nothing here touches shared uniforms).
//
// Public surface:
//   WEATHER                 look parameters per weather name (tune here)
//   WEATHER_NAMES           ['clear', 'overcast', 'rain', 'fog']
//   makeWeatherState(name)  mutable copy used for smooth blending
//   blendWeather(state, target, k)   state += (target - state) * k for every field
//   createRain()            -> { mesh, update(dt, camera, amount, renderHeight, color), dispose() }
//                              one draw call, camera-relative, drawn only while amount > 0
import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------
// LOOK CONSTANTS
// ---------------------------------------------------------------------------------------------
// cover / cirrus : cloud cover of the cumulus / high layer (0 = none, 1 = closed deck)
// grey           : 0..1 how far sky + fog colours move from the clear palette to flat grey
// dark           : brightness of that grey (1 = bright overcast, 0.6 = heavy rain cloud)
// fogMul         : multiplier on the clear-weather fog density (see FOG_DENSITY in sky.js)
// falloff        : fog height falloff 1/m (small = fog reaches high, large = low ground fog)
// sun / amb      : multipliers on direct light and on hemisphere ambient
// rain           : 0..1 rain particle density (also drives wetness)
// flare          : lens-flare multiplier
// wind           : cloud scroll speed multiplier
export const WEATHER = {
  clear: { cover: 0.4, cirrus: 0.46, grey: 0.0, dark: 1.0, fogMul: 1.0, falloff: 0.0011, sun: 1.0, amb: 1.0, rain: 0, flare: 1, wind: 1 },
  overcast: { cover: 1.08, cirrus: 1.0, grey: 0.86, dark: 0.8, fogMul: 2.1, falloff: 0.0008, sun: 0.3, amb: 1.1, rain: 0, flare: 0, wind: 1.4 },
  rain: { cover: 1.2, cirrus: 1.0, grey: 1.0, dark: 0.56, fogMul: 3.6, falloff: 0.0006, sun: 0.14, amb: 0.92, rain: 1, flare: 0, wind: 2.2 },
  fog: { cover: 0.75, cirrus: 0.6, grey: 0.92, dark: 0.95, fogMul: 15, falloff: 0.003, sun: 0.4, amb: 1.05, rain: 0, flare: 0.15, wind: 0.5 },
};
export const WEATHER_NAMES = Object.keys(WEATHER);
const FIELDS = Object.keys(WEATHER.clear);

// Rain streaks. Two populations share one draw call: a dense near box and a 3x larger far box.
const RAIN = {
  count: 2200, // quads
  box: [22, 16, 22], // near wrap volume around the camera (m)
  farScale: 3, // far box = box * farScale (must stay 3: see the wrap period below)
  fall: [1.6, -12.5, 0.9], // rain velocity m/s (x east, y up, z south): slight wind from the west
  exposure: 0.05, // streak length = relative speed * exposure (s)
  maxLen: 2.2, // m
  camFollow: 0.7, // share of the camera velocity that tilts the streaks (1 = physically exact)
  width: 0.011, // m (never thinner than ~0.75 px on screen; alpha is reduced instead)
  alpha: 0.42,
};

export function makeWeatherState(name) {
  return { ...(WEATHER[name] ?? WEATHER.clear) };
}
export function blendWeather(state, target, k) {
  for (let i = 0; i < FIELDS.length; i++) {
    const f = FIELDS[i];
    state[f] += (target[f] - state[f]) * k;
  }
}

export function createRain() {
  const n = RAIN.count;
  const pos = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const idx = new Uint16Array(n * 6);
  let s = 0x2545f491;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < n; i++) {
    const x = rnd();
    const y = rnd();
    const z = rnd();
    for (let c = 0; c < 4; c++) {
      pos.set([x, y, z], i * 12 + c * 3); // 'position' = particle seed in the unit cube
      uv[i * 8 + c * 2] = c & 1 ? 1 : -1; // side
      uv[i * 8 + c * 2 + 1] = c & 2 ? 1 : 0; // 0 = head, 1 = tail
    }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

  const uniforms = {
    uBox: { value: new THREE.Vector3(...RAIN.box) },
    uOffset: { value: new THREE.Vector3() }, // accumulated fall displacement, wrapped
    uFall: { value: new THREE.Vector3(...RAIN.fall) },
    uCamVel: { value: new THREE.Vector3() },
    uAmount: { value: 0 },
    uExposure: { value: RAIN.exposure },
    uMaxLen: { value: RAIN.maxLen },
    uCamFollow: { value: RAIN.camFollow },
    uWidth: { value: RAIN.width },
    uPixel: { value: 0.002 }, // world size of one internal pixel at 1 m distance
    uAlpha: { value: RAIN.alpha },
    uColor: { value: new THREE.Color(0.8, 0.85, 0.9) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
uniform vec3 uBox, uOffset, uFall, uCamVel;
uniform float uAmount, uExposure, uMaxLen, uWidth, uPixel, uAlpha, uCamFollow;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec3 seed = position;
  float pick = fract(seed.x * 91.7 + seed.y * 47.3);
  float far = step(0.7, fract(seed.y * 31.7 + seed.x * 3.1));
  float sp = 1.0 + 0.25 * floor(fract(seed.z * 17.3 + seed.y * 5.9) * 3.0);   // 1, 1.25 or 1.5
  vec3 box = uBox * mix(1.0, 3.0, far);
  vec3 p = seed * box + uOffset * sp;
  p = mod(p - cameraPosition + 0.5 * box, box) - 0.5 * box;      // camera-relative, wrapped
  vec3 axis = (uFall * sp - uCamVel * uCamFollow) * uExposure * mix(1.0, 1.5, far);
  float len = length(axis);
  axis *= min(1.0, uMaxLen * mix(1.0, 1.8, far) / max(len, 1e-4));
  vec3 c = p - axis * uv.y;
  float dist = length(c);
  vec3 side = normalize(cross(axis, c) + vec3(1e-5, 0.0, 0.0));
  float w0 = uWidth * mix(1.0, 2.2, far);
  float w = max(w0, dist * uPixel * 0.75);                         // never sub-pixel: fade instead
  c += side * (uv.x * w);
  float fade = smoothstep(1.5, 4.0, dist)
             * (1.0 - smoothstep(0.36, 0.5, length(p.xz) / box.x))
             * (1.0 - smoothstep(0.36, 0.5, abs(p.y) / box.y));
  vAlpha = uAlpha * fade * sqrt(w0 / w) * mix(1.0, 0.6, far) * step(pick, uAmount);
  vUv = uv;
  gl_Position = vAlpha > 0.001 ? projectionMatrix * vec4(mat3(viewMatrix) * c, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float a = vAlpha * (1.0 - vUv.x * vUv.x) * smoothstep(1.0, 0.45, vUv.y) * smoothstep(0.0, 0.06, vUv.y);
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'rain';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 900; // after the opaque world and water
  mesh.visible = false;

  const prevCam = new THREE.Vector3();
  let havePrev = false;
  // The scroll offset is multiplied per particle by 1 / 1.25 / 1.5 and wrapped by box or 3*box,
  // so it may itself wrap every 12 box lengths without any particle jumping.
  const period = RAIN.box.map((b) => b * 4 * RAIN.farScale);

  return {
    mesh,
    /** amount 0..1; color = THREE.Color (linear) for the streaks. */
    update(dt, camera, amount, renderHeight, color) {
      mesh.visible = amount > 0.004;
      if (!mesh.visible) {
        havePrev = false;
        return;
      }
      const o = uniforms.uOffset.value;
      o.x = (o.x + RAIN.fall[0] * dt) % period[0];
      o.y = (o.y + RAIN.fall[1] * dt) % period[1];
      o.z = (o.z + RAIN.fall[2] * dt) % period[2];
      const v = uniforms.uCamVel.value;
      const cp = camera.position;
      if (havePrev && dt > 1e-4) {
        // smoothed camera velocity (teleports are rejected by the speed clamp)
        const k = Math.min(1, dt * 8);
        const vx = (cp.x - prevCam.x) / dt;
        const vy = (cp.y - prevCam.y) / dt;
        const vz = (cp.z - prevCam.z) / dt;
        if (vx * vx + vy * vy + vz * vz < 150 * 150) {
          v.x += (vx - v.x) * k;
          v.y += (vy - v.y) * k;
          v.z += (vz - v.z) * k;
        }
      }
      prevCam.copy(cp);
      havePrev = true;
      uniforms.uAmount.value = amount;
      uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(renderHeight, 1);
      uniforms.uColor.value.copy(color);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
