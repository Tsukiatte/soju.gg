// SlotBatch: many different rigid low-poly models in ONE draw call.
//
// Every model copy owns a "slot"; all copies are merged into one geometry whose vertices carry their slot
// index. The vertex shader looks the slot's transform up in two uniform arrays, so moving 60 ships costs
// 60 x 8 floats per frame and a single draw call. Positions are relative to the batch mesh (the life
// system re-anchors that mesh near the camera, keeping float32 maths precise anywhere in the world).
//
// Public surface:
//   new SlotBatch(models, { gearY, hubY })   models: Model[] from src/world/mesh/lifeModels.js (one per slot)
//   batch.mesh                               THREE.Mesh (add to the anchored life root)
//   batch.set(slot, x, y, z, yaw, pitch, roll, scale, param)   position relative to the anchor
//   batch.hide(slot)        batch.triangles      batch.dispose()
// `param`: landing-gear extension 0..1 for PART.GEAR vertices, propeller angle (rad) for PART.PROP vertices.
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';

export const MAX_SLOTS = 64;

const VERT = /* glsl */ `
#define NSLOT ${MAX_SLOTS}
${GLSL.uniforms}
${GLSL.light}
uniform vec4 uSlotA[NSLOT];   // xyz = position relative to the mesh, w = yaw (compass, rad)
uniform vec4 uSlotB[NSLOT];   // x = pitch (nose up), y = roll (right side down), z = scale, w = part parameter
uniform float uGearY;
uniform float uHubY;
attribute vec4 aColor;        // linear rgb, a = emissive amount
attribute vec2 aSlot;         // slot index, part code
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec3 vCol;
varying float vEmis;
varying vec3 vLocal;
vec3 rotLocal(vec3 v, vec4 A, vec4 B) {
  float cr = cos(B.y), sr = sin(B.y);
  v = vec3(v.x * cr + v.y * sr, -v.x * sr + v.y * cr, v.z);
  float cp = cos(B.x), sp = sin(B.x);
  v = vec3(v.x, v.y * cp - v.z * sp, v.y * sp + v.z * cp);
  float cy = cos(A.w), sy = sin(A.w);
  return vec3(v.x * cy - v.z * sy, v.y, v.x * sy + v.z * cy);
}
void main() {
  int si = int(aSlot.x + 0.5);
  vec4 A = uSlotA[si];
  vec4 B = uSlotB[si];
  vec3 p = position;
  if (aSlot.y > 0.5 && aSlot.y < 1.5) {
    p.y = mix(uGearY, p.y, clamp(B.w, 0.0, 1.0));           // landing gear folds into the belly
  } else if (aSlot.y > 1.5 && aSlot.y < 2.5) {
    float c = cos(B.w), s = sin(B.w);                        // propeller spins about the Z axis
    vec2 q = vec2(p.x, p.y - uHubY);
    p.x = q.x * c - q.y * s;
    p.y = uHubY + q.x * s + q.y * c;
  }
  vLocal = position;
  vec3 pw = rotLocal(p * B.z, A, B) + A.xyz;
  vec3 n = rotLocal(normal, A, B);
  vWorldPos = (modelMatrix * vec4(pw, 1.0)).xyz;
  vLight = vsLight(normalize(n));
  vCol = aColor.rgb;
  vEmis = aColor.a;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(pw, 1.0));
}`;

const FRAG = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform vec3 uLamp;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec3 vCol;
varying float vEmis;
varying vec3 vLocal;
void main() {
  vec3 c = vCol * vLight;
  if (vEmis > 0.01 && uNight > 0.01) {
    // window strips light up as rows of individual warm windows, some dark
    float u = (vLocal.x + vLocal.z) * 0.42;
    float cell = floor(u) + floor(vLocal.y * 0.6) * 17.0;
    float lit = step(1.0 - vEmis - 0.15, fract(sin(cell * 12.9898) * 43758.5453));
    float gap = step(0.22, fract(u));
    c += uLamp * (lit * gap * uNight * 1.25);
  }
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

export class SlotBatch {
  constructor(models, opts = {}) {
    if (models.length > MAX_SLOTS) throw new Error(`SlotBatch: ${models.length} slots > ${MAX_SLOTS}`);
    let nv = 0;
    let ni = 0;
    for (const m of models) {
      nv += m.position.length / 3;
      ni += m.index.length;
    }
    const pos = new Float32Array(nv * 3);
    const nrm = new Int8Array(nv * 3);
    const col = new Uint8Array(nv * 4);
    const slot = new Uint8Array(nv * 2);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0;
    let io = 0;
    for (let s = 0; s < models.length; s++) {
      const m = models[s];
      const k = m.position.length / 3;
      pos.set(m.position, vo * 3);
      nrm.set(m.normal, vo * 3);
      col.set(m.color, vo * 4);
      for (let i = 0; i < k; i++) {
        slot[(vo + i) * 2] = s;
        slot[(vo + i) * 2 + 1] = m.part[i];
      }
      for (let i = 0; i < m.index.length; i++) idx[io + i] = m.index[i] + vo;
      vo += k;
      io += m.index.length;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 4, true));
    geo.setAttribute('aSlot', new THREE.BufferAttribute(slot, 2, false));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

    this.count = models.length;
    this.triangles = ni / 3;
    this.A = new Float32Array(MAX_SLOTS * 4);
    this.B = new Float32Array(MAX_SLOTS * 4);
    for (let s = 0; s < MAX_SLOTS; s++) this.hide(s);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...sharedUniforms,
        uSlotA: { value: this.A },
        uSlotB: { value: this.B },
        uGearY: { value: opts.gearY ?? 0 },
        uHubY: { value: opts.hubY ?? 0 },
        uLamp: { value: new THREE.Color(1.0, 0.74, 0.36) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; // slots are spread over the whole region
    this.mesh.matrixAutoUpdate = false;
    this.mesh.name = 'life-batch';
  }

  set(slot, x, y, z, yaw, pitch, roll, scale, param) {
    const o = slot * 4;
    const A = this.A;
    const B = this.B;
    A[o] = x;
    A[o + 1] = y;
    A[o + 2] = z;
    A[o + 3] = yaw;
    B[o] = pitch;
    B[o + 1] = roll;
    B[o + 2] = scale;
    B[o + 3] = param;
  }

  hide(slot) {
    const o = slot * 4;
    this.A[o] = 0;
    this.A[o + 1] = -500;
    this.A[o + 2] = 0;
    this.A[o + 3] = 0;
    this.B[o] = 0;
    this.B[o + 1] = 0;
    this.B[o + 2] = 0;
    this.B[o + 3] = 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
