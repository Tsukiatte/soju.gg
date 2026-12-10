// Skid marks: ribbon strips laid on the ground, one strip per wheel, in ONE draw call.
//
// A ring buffer of QUADS quads. Every strip (keyed by the caller, e.g. "player:2") owns a "head"
// quad whose front edge follows the wheel; when the head is SEGMENT metres long it is frozen and a
// new head starts from the same edge, so a strip is a gap-free ribbon with shared edges. Marks sit
// LIFT metres above the height they are given and use a polygon-offset decal material (depth test
// on, depth write off), so they never z-fight the road or its paint. They fade with age in the
// vertex shader (no CPU work after a quad is frozen) and the oldest quads are recycled.
//
// Vertex positions are relative to an anchor (mesh.position) that follows the camera in big steps.
//
// Public surface:
//   class SkidMarks()
//     .mesh
//     .add(key, x, y, z, width, alpha, tint = 0)   append to strip `key`; alpha <= 0 ends the strip
//                                                  tint 0 = rubber black, 1 = dirt/grass track brown
//     .update(time, camera)                        once per frame: uploads changed quads
//     .clear()   .stats() -> { quads, strips }   .dispose()
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../render/shaderlib.js';

const QUADS = 2000;
const SEGMENT = 0.55; // length at which the head quad is frozen (m)
const MIN_STEP = 0.06; // wheel must move this far before the head is updated (m)
const MAX_GAP = 3.0; // a jump further than this starts a new strip (teleports) (m)
const LIFT = 0.03; // metres above the given ground height
const LIFE = 28; // seconds until a mark is gone
const FADE = 9; // it fades over the last FADE seconds
const ANCHOR_STEP = 1024;
const VSTRIDE = 7; // x y z | across (-1..1) | alpha | birth time | tint
const QSTRIDE = VSTRIDE * 4;
const MAX_STRIPS = 96;

const VERT = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.fog}
uniform float uSkidTime;
attribute vec4 aSkid;      // across, alpha, birth, tint
varying vec4 vData;        // across, alpha, fog, tint
varying vec3 vLight;
void main() {
  // Culling is by AGE only, and the four vertices of a quad always carry the same birth time, so
  // a quad leaves the screen as a whole (never cull single vertices: the triangle would stretch
  // across the screen). Zero-alpha ends are handled by the fragment discard.
  float age = uSkidTime - aSkid.z;
  if (age >= ${LIFE.toFixed(1)}) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float fade = 1.0 - smoothstep(${(LIFE - FADE).toFixed(1)}, ${LIFE.toFixed(1)}, age);
  float a = aSkid.y * fade;
  vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vLight = vsLight(vec3(0.0, 1.0, 0.0));
  vData = vec4(aSkid.x, a, vsFogFactor(worldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z), aSkid.w);
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`;

const FRAG = /* glsl */ `
uniform vec3 uFogColor;
varying vec4 vData;
varying vec3 vLight;
void main() {
  float edge = 1.0 - smoothstep(0.55, 1.0, abs(vData.x));      // soft sides
  // two faint tread grooves so wide marks do not read as flat black tape
  float tread = 0.86 + 0.14 * smoothstep(0.1, 0.3, abs(abs(vData.x) - 0.42));
  float a = vData.y * edge * tread;
  if (a < 0.004) discard;
  vec3 rubber = vec3(0.012, 0.012, 0.014);
  vec3 dirt = vec3(0.115, 0.082, 0.05);
  vec3 c = mix(rubber, dirt, vData.w) * vLight;
  gl_FragColor = vec4(mix(c, uFogColor, vData.z), a * (1.0 - vData.z));
  #include <colorspace_fragment>
}`;

export class SkidMarks {
  constructor() {
    this.data = new Float32Array(QUADS * QSTRIDE);
    const index = new Uint16Array(QUADS * 6);
    for (let q = 0; q < QUADS; q++) {
      const v = q * 4;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], q * 6);
      // constant per-vertex "across" coordinate: left -1, right +1
      for (let c = 0; c < 4; c++) this.data[q * QSTRIDE + c * VSTRIDE + 3] = c & 1 ? 1 : -1;
    }
    const geo = new THREE.BufferGeometry();
    const buf = new THREE.InterleavedBuffer(this.data, VSTRIDE);
    buf.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    geo.setAttribute('aSkid', new THREE.InterleavedBufferAttribute(buf, 4, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    geo.setDrawRange(0, 0);
    this.buffer = buf;
    this.geometry = geo;
    this.uniforms = { ...sharedUniforms, uSkidTime: { value: 0 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'fx-skidmarks';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 20; // first of the transparent pass: under glass, particles, rain
    this.mesh.visible = false;

    this.anchorX = 0;
    this.anchorZ = 0;
    this.time = 0;
    this.cursor = 0; // next quad to allocate
    this.used = 0; // high-water mark
    this.lastWrite = -1e9; // time of the newest quad (mesh hides when all marks expired)
    this._dirtyMin = QUADS;
    this._dirtyMax = -1;
    this._range = { start: 0, count: 0 };
    /** strips by key; a strip object is reused for the lifetime of its key */
    this.strips = new Map();
    this._pruneAt = 0;
  }

  _strip(key) {
    let s = this.strips.get(key);
    if (!s) {
      if (this.strips.size >= MAX_STRIPS) this._prune(true);
      s = { active: false, has: false, quad: -1, px: 0, py: 0, pz: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, alpha: 0, sx: 0, sz: 0, seen: 0 };
      this.strips.set(key, s);
    }
    return s;
  }

  /** Drop strips nobody has touched for a while (keys of cars that left). */
  _prune(force) {
    for (const [key, s] of this.strips) {
      if (this.time - s.seen > 20 || (force && !s.active)) this.strips.delete(key);
    }
  }

  _alloc() {
    const q = this.cursor;
    this.cursor = q + 1 === QUADS ? 0 : q + 1;
    if (this.used < QUADS) this.used++;
    // a strip whose head gets recycled (it lapped the whole ring) simply loses it
    return q;
  }

  _touch(q) {
    if (q < this._dirtyMin) this._dirtyMin = q;
    if (q > this._dirtyMax) this._dirtyMax = q;
  }

  /**
   * Append a point to strip `key`. (x, y, z) = wheel contact point on the ground in world metres,
   * width in metres, alpha 0..1 (<= 0 ends the strip: jumps, no slip).
   */
  add(key, x, y, z, width, alpha, tint = 0) {
    const s = this._strip(key);
    s.seen = this.time;
    if (!(alpha > 0.01)) {
      s.active = false;
      s.has = false;
      return;
    }
    const lx = x - this.anchorX;
    const lz = z - this.anchorZ;
    const ly = y + LIFT;
    if (!s.has) {
      // first contact: remember the point, the ribbon starts once we know a direction
      s.has = true;
      s.active = false;
      s.px = lx;
      s.py = ly;
      s.pz = lz;
      s.alpha = alpha;
      return;
    }
    const dx = lx - s.px;
    const dz = lz - s.pz;
    const dist = Math.hypot(dx, dz);
    if (dist > MAX_GAP) {
      s.active = false;
      s.px = lx;
      s.py = ly;
      s.pz = lz;
      s.alpha = alpha;
      return;
    }
    if (dist < MIN_STEP) return;
    // cross-section perpendicular to the direction of travel
    const hw = (width * 0.5) / dist;
    const ox = -dz * hw;
    const oz = dx * hw;
    const d = this.data;
    if (!s.active) {
      // back edge at the remembered start point, faded in from zero so strips have soft ends
      s.active = true;
      s.quad = this._alloc();
      s.lx = s.px - ox;
      s.ly = s.py;
      s.lz = s.pz - oz;
      s.rx = s.px + ox;
      s.ry = s.py;
      s.rz = s.pz + oz;
      s.sx = s.px;
      s.sz = s.pz;
      s.alpha = 0;
      this._writeBack(s, tint);
    }
    // head quad: front edge at the wheel; all four vertices share the time of the last update
    const o = s.quad * QSTRIDE;
    d[o + 5] = this.time;
    d[o + VSTRIDE + 5] = this.time;
    d[o + 2 * VSTRIDE] = lx - ox;
    d[o + 2 * VSTRIDE + 1] = ly;
    d[o + 2 * VSTRIDE + 2] = lz - oz;
    d[o + 2 * VSTRIDE + 4] = alpha;
    d[o + 2 * VSTRIDE + 5] = this.time;
    d[o + 2 * VSTRIDE + 6] = tint;
    d[o + 3 * VSTRIDE] = lx + ox;
    d[o + 3 * VSTRIDE + 1] = ly;
    d[o + 3 * VSTRIDE + 2] = lz + oz;
    d[o + 3 * VSTRIDE + 4] = alpha;
    d[o + 3 * VSTRIDE + 5] = this.time;
    d[o + 3 * VSTRIDE + 6] = tint;
    this._touch(s.quad);
    this.lastWrite = this.time;

    if (Math.hypot(lx - s.sx, lz - s.sz) >= SEGMENT) {
      // freeze the head; the next quad starts on its front edge
      s.lx = lx - ox;
      s.ly = ly;
      s.lz = lz - oz;
      s.rx = lx + ox;
      s.ry = ly;
      s.rz = lz + oz;
      s.sx = lx;
      s.sz = lz;
      s.alpha = alpha;
      s.quad = this._alloc();
      this._writeBack(s, tint);
      // until it grows, the new head is a zero-area quad on that edge
      const n = s.quad * QSTRIDE;
      for (let c = 2; c < 4; c++) {
        const src = n + (c - 2) * VSTRIDE;
        const dst = n + c * VSTRIDE;
        d[dst] = d[src];
        d[dst + 1] = d[src + 1];
        d[dst + 2] = d[src + 2];
        d[dst + 4] = alpha;
        d[dst + 5] = this.time;
        d[dst + 6] = tint;
      }
      this._touch(s.quad);
    }
    s.px = lx;
    s.py = ly;
    s.pz = lz;
  }

  /** Write the back edge (vertices 0, 1) of the strip's head quad from its stored edge. */
  _writeBack(s, tint) {
    const d = this.data;
    const o = s.quad * QSTRIDE;
    d[o] = s.lx;
    d[o + 1] = s.ly;
    d[o + 2] = s.lz;
    d[o + 4] = s.alpha;
    d[o + 5] = this.time;
    d[o + 6] = tint;
    d[o + VSTRIDE] = s.rx;
    d[o + VSTRIDE + 1] = s.ry;
    d[o + VSTRIDE + 2] = s.rz;
    d[o + VSTRIDE + 4] = s.alpha;
    d[o + VSTRIDE + 5] = this.time;
    d[o + VSTRIDE + 6] = tint;
    this._touch(s.quad);
  }

  /** Once per frame: advance the clock, keep the anchor near the camera, upload changed quads. */
  update(time, camera) {
    this.time = time;
    this.uniforms.uSkidTime.value = time;
    if (camera) {
      const dx = camera.position.x - this.anchorX;
      const dz = camera.position.z - this.anchorZ;
      if (dx * dx + dz * dz > ANCHOR_STEP * ANCHOR_STEP) this._setAnchor(Math.round(camera.position.x / 256) * 256, Math.round(camera.position.z / 256) * 256);
    }
    this.mesh.visible = this.used > 0 && time - this.lastWrite < LIFE;
    if (this._dirtyMax >= 0) {
      const ranges = this.buffer.updateRanges;
      if (ranges.length > 0) {
        ranges.length = 0; // previous partial upload never ran (mesh was hidden): send everything
      } else {
        this._range.start = this._dirtyMin * QSTRIDE;
        this._range.count = (this._dirtyMax - this._dirtyMin + 1) * QSTRIDE;
        ranges.push(this._range);
      }
      this.buffer.needsUpdate = true;
      this.geometry.setDrawRange(0, this.used * 6);
      this._dirtyMin = QUADS;
      this._dirtyMax = -1;
    }
    if (time > this._pruneAt) {
      this._pruneAt = time + 10;
      this._prune(false);
    }
  }

  /** Clock rebase from the owner (keeps Float32 times small): shift every stored time. */
  shiftTime(by) {
    const d = this.data;
    for (let i = 5; i < d.length; i += VSTRIDE) d[i] -= by;
    this.lastWrite -= by;
    this._pruneAt -= by;
    for (const s of this.strips.values()) s.seen -= by;
    this._dirtyMin = 0;
    this._dirtyMax = QUADS - 1;
  }

  _setAnchor(ax, az) {
    const dx = ax - this.anchorX;
    const dz = az - this.anchorZ;
    this.anchorX = ax;
    this.anchorZ = az;
    const d = this.data;
    for (let i = 0; i < d.length; i += VSTRIDE) {
      d[i] -= dx;
      d[i + 2] -= dz;
    }
    for (const s of this.strips.values()) {
      s.px -= dx;
      s.pz -= dz;
      s.lx -= dx;
      s.lz -= dz;
      s.rx -= dx;
      s.rz -= dz;
      s.sx -= dx;
      s.sz -= dz;
    }
    this._dirtyMin = 0;
    this._dirtyMax = QUADS - 1;
    this.mesh.position.set(ax, 0, az);
    this.mesh.updateMatrix();
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  clear() {
    const d = this.data;
    for (let i = 4; i < d.length; i += VSTRIDE) {
      d[i] = 0;
      d[i + 1] = -1e6; // born long ago: culled
    }
    for (const s of this.strips.values()) {
      s.active = false;
      s.has = false;
    }
    this._dirtyMin = 0;
    this._dirtyMax = QUADS - 1;
  }

  stats() {
    return { quads: this.used, strips: this.strips.size };
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
