// Traffic rendering: one InstancedMesh per vehicle type, one instanced blob-shadow decal batch and
// one additive lamp-glow billboard batch. <= types + 2 draw calls, nothing is allocated per frame.
//
//   const r = new TrafficRenderer(game, specs, buildLod1Geometry | null)
//   r.update(cars, focus, time)     cars: TrafficSim.vehicles (uses pos, yaw, pitch, half, type, color,
//                                   braking, indL, indR, hazard, flash)
//   r.setSpecs(specs, buildLod1Geometry | null)     rebuild the batches (stand-in -> real models)
//   r.drawCalls, r.triangles, r.dispose()
//
// Bodies use the geometry of carFactory.buildCarLod1Geometry(spec) (attributes position, normal,
// color, aParams: x paint slot, y reflectivity, z lamp channel, w matte) when it is available and a
// locally built box car with the same attributes otherwise. Lamps are driven per instance by the
// attribute aLamp = (head, tail/brake, indicator L, indicator R).
// All batches sit at a local origin near the camera; instance matrices are relative to it.
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';

const CAPACITY = 112; // instances per type (= TrafficSim pool size)
const GLOW_CAPACITY = CAPACITY * 8;
const ORIGIN_GRID = 256;
const GLOW_RANGE2 = 520 * 520;
const SHADOW_RANGE2 = 420 * 420;
const SHADOW_LIFT = 0.035;
const BLINK_HZ = 1.5;
const CAR_DRAW = 0.84; // drawn size x life size; keep equal to carFactory CAR_DRAW_SCALE and the hull in driver.js

const BODY_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.env}
attribute vec3 color;
attribute vec4 aParams;
attribute vec4 aLamp;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 lp = instanceMatrix * vec4(position, 1.0);
  vec3 N = normalize(mat3(instanceMatrix) * normal);
  vec4 wp = modelMatrix * lp;
  vWorldPos = wp.xyz;
  vec3 V = normalize(cameraPosition - wp.xyz);
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  float isPaint = step(0.5, aParams.x);
  vec3 paint = vec3(0.82, 0.83, 0.85);
  #ifdef USE_INSTANCING_COLOR
    if (aParams.x < 1.5) paint = instanceColor;
  #endif
  vec3 albedo = mix(color, paint * color, isPaint);
  float envK = mix(aParams.y * 0.12, 0.12, isPaint);
  float freK = mix(aParams.y * 0.8, 0.5, isPaint);
  float specK = mix((1.0 - aParams.w) * 0.6 * step(0.01, aParams.y), 0.9, isPaint);
  float specP = mix(48.0, 34.0, isPaint);
  float sun = pow(max(dot(R, uSunDir), 0.0), specP) * specK;
  vec3 c = albedo * vsLight(N) * 0.8 + vsEnv(R) * (envK + freK * fres) + uSunColor * sun;
  int ch = int(aParams.z + 0.5);
  if (ch > 0) {
    float on = ch == 1 ? aLamp.x : ch == 2 ? aLamp.y : ch == 4 ? aLamp.z : ch == 5 ? aLamp.w : 0.0;
    vec3 lc = ch == 1 ? vec3(1.0, 0.94, 0.8) : ch == 2 ? vec3(1.0, 0.06, 0.03) : ch == 3 ? vec3(0.95) : vec3(1.0, 0.48, 0.04);
    c += lc * on * 1.25;
  }
  vColor = c;
  gl_Position = projectionMatrix * (viewMatrix * wp);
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

const SHADOW_VS = /* glsl */ `
varying vec2 vUv;
varying float vFade;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * (instanceMatrix * vec4(position, 1.0));
  vFade = 1.0 - smoothstep(260.0, 420.0, distance(wp.xyz, cameraPosition));
  gl_Position = projectionMatrix * (viewMatrix * wp);
}`;

const SHADOW_FS = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
varying float vFade;
void main() {
  vec2 d = abs(vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.5, 1.0, d.x)) * (1.0 - smoothstep(0.62, 1.0, d.y));
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * uOpacity * vFade);
}`;

const GLOW_VS = /* glsl */ `
attribute vec4 aP; // xyz relative to the batch origin, w size (m)
attribute vec4 aC; // rgb, a = 1 when the lamp only shines along aD
attribute vec2 aD; // facing direction (x, z)
varying vec2 vC;
varying vec3 vTint;
void main() {
  vec4 wp = modelMatrix * vec4(aP.xyz, 1.0);
  vec3 toCam = cameraPosition - wp.xyz;
  float dist = length(toCam);
  float facing = dot(toCam.xz / max(length(toCam.xz), 0.001), aD);
  float vis = mix(1.0, smoothstep(-0.05, 0.45, facing), aC.a);
  float size = aP.w * (1.0 + dist * 0.011);
  vTint = aC.rgb * vis * (1.0 - smoothstep(380.0, 520.0, dist));
  vC = position.xy * 2.0;
  vec4 mv = viewMatrix * wp;
  mv.xy += position.xy * size;
  mv.z += 0.4;
  gl_Position = projectionMatrix * mv;
}`;

const GLOW_FS = /* glsl */ `
varying vec2 vC;
varying vec3 vTint;
void main() {
  float a = max(0.0, 1.0 - length(vC));
  a = a * a * (0.55 + 1.7 * a * a);
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`;

// ---------------------------------------------------------------- stand-in geometry

/** Box car with the vertex attributes of the car factory's LOD1 meshes. */
export function buildBoxCarGeometry(spec) {
  const d = spec.dims || {};
  const L = d.length || 4.6;
  const W = d.width || 1.8;
  const H = d.height || 1.5;
  const cls = spec.class || 'sedan';
  const pos = [];
  const nor = [];
  const col = [];
  const par = [];
  const idx = [];
  const FACES = [
    [1, 0, 0, 0, 1, 0, 0, 0, 1], [-1, 0, 0, 0, 1, 0, 0, 0, -1], [0, 1, 0, 0, 0, 1, 1, 0, 0],
    [0, -1, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 1, 0, 0, 0, 1, 0], [0, 0, -1, 0, 1, 0, 1, 0, 0],
  ];
  const box = (cx, cy, cz, sx, sy, sz, rgb, p) => {
    const h = [sx / 2, sy / 2, sz / 2];
    for (const f of FACES) {
      const n = [f[0], f[1], f[2]];
      const u = [f[3], f[4], f[5]];
      const v = [f[6], f[7], f[8]];
      const b = pos.length / 3;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [a, c] of corners) {
        const x = n[0] * h[0] + u[0] * a * h[0] + v[0] * c * h[0];
        const y = n[1] * h[1] + u[1] * a * h[1] + v[1] * c * h[1];
        const z = n[2] * h[2] + u[2] * a * h[2] + v[2] * c * h[2];
        pos.push(cx + x, cy + y, cz + z);
        nor.push(n[0], n[1], n[2]);
        col.push(rgb[0], rgb[1], rgb[2]);
        par.push(p[0], p[1], p[2], p[3]);
      }
      // winding: (u x v) must point along n
      const cxn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const same = cxn[0] * n[0] + cxn[1] * n[1] + cxn[2] * n[2] > 0;
      if (same) idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  };
  const PAINT = [1, 0.5, 0, 0];
  const GLASS = [0, 0.9, 0, 0];
  const DARK = [0, 0.05, 0, 1];
  const WHITE = [1, 1, 1];
  const clear = d.clearance || 0.18;
  const tall = cls === 'van' || cls === 'bus' || cls === 'truck';
  const belt = tall ? H * 0.42 : H * 0.56;
  box(0, (clear + belt) / 2, 0, W, belt - clear, L, WHITE, PAINT);
  if (cls === 'truck' && L > 6.2) {
    box(0, (belt + H * 0.72) / 2, -L / 2 + 1.0, W * 0.92, H * 0.72 - belt, 1.9, [0.08, 0.1, 0.12], GLASS);
    box(0, (belt + H) / 2, 1.05, W, H - belt, L - 2.3, [0.86, 0.86, 0.84], [0, 0.1, 0, 1]);
  } else if (tall) {
    box(0, (belt + H) / 2, 0.1, W * 0.96, H - belt, L * 0.92, WHITE, PAINT);
    box(0, belt + (H - belt) * 0.45, 0.05, W * 0.975, (H - belt) * 0.42, L * 0.86, [0.07, 0.09, 0.11], GLASS);
  } else {
    box(0, (belt + H) / 2, L * 0.04, W * 0.84, H - belt, L * 0.52, [0.08, 0.1, 0.12], GLASS);
    box(0, H - 0.03, L * 0.04, W * 0.8, 0.06, L * 0.4, WHITE, PAINT);
  }
  const wr = Math.min(0.36, belt * 0.55);
  const wb = d.wheelbase || L * 0.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (W / 2 - 0.1), wr, sz * wb / 2, 0.24, wr * 2, wr * 2, [0.03, 0.03, 0.035], DARK);
  const head = [];
  const tail = [];
  const ly = Math.max(clear + 0.25, belt * 0.8);
  for (const sx of [-1, 1]) {
    const lx = sx * W * 0.33;
    box(lx, ly, -L / 2 - 0.005, W * 0.2, 0.14, 0.03, [0.75, 0.75, 0.72], [0, 0.6, 1, 0]);
    box(lx, ly, L / 2 + 0.005, W * 0.2, 0.14, 0.03, [0.35, 0.03, 0.03], [0, 0.4, 2, 0]);
    const ch = sx < 0 ? 4 : 5;
    box(sx * W * 0.46, ly, -L / 2 - 0.005, W * 0.07, 0.12, 0.03, [0.6, 0.3, 0.05], [0, 0.4, ch, 0]);
    box(sx * W * 0.46, ly, L / 2 + 0.005, W * 0.07, 0.12, 0.03, [0.6, 0.3, 0.05], [0, 0.4, ch, 0]);
    head.push([lx, ly, -L / 2]);
    tail.push([lx, ly, L / 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aParams', new THREE.Float32BufferAttribute(par, 4));
  g.setIndex(idx);
  g.userData.lamps = { head, tail };
  g.userData.triangles = idx.length / 3;
  g.userData.standin = true;
  return g;
}

// ---------------------------------------------------------------- renderer

export class TrafficRenderer {
  constructor(game, specs, buildLod1 = null) {
    this.game = game;
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    game.scene.add(this.group);
    this.types = [];
    this.drawCalls = 0;
    this.triangles = 0;
    this.usingFactory = false;
    this._ox = 0;
    this._oz = 0;

    this.bodyMaterial = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms }, vertexShader: BODY_VS, fragmentShader: BODY_FS });
    this.bodyMaterial.name = 'trafficBody';

    // blob shadows
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0.5 } },
      vertexShader: SHADOW_VS,
      fragmentShader: SHADOW_FS,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.shadowMaterial.name = 'trafficShadow';
    this.shadows = new THREE.InstancedMesh(quad, this.shadowMaterial, CAPACITY);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 2;
    this.shadows.count = 0;
    this.shadows.name = 'trafficShadows';
    this.group.add(this.shadows);

    // lamp glow billboards
    const gq = new THREE.PlaneGeometry(1, 1);
    const gg = new THREE.InstancedBufferGeometry();
    gg.setIndex(gq.index);
    gg.setAttribute('position', gq.getAttribute('position'));
    this._gP = new Float32Array(GLOW_CAPACITY * 4);
    this._gC = new Float32Array(GLOW_CAPACITY * 4);
    this._gD = new Float32Array(GLOW_CAPACITY * 2);
    this._aP = new THREE.InstancedBufferAttribute(this._gP, 4).setUsage(THREE.DynamicDrawUsage);
    this._aC = new THREE.InstancedBufferAttribute(this._gC, 4).setUsage(THREE.DynamicDrawUsage);
    this._aD = new THREE.InstancedBufferAttribute(this._gD, 2).setUsage(THREE.DynamicDrawUsage);
    gg.setAttribute('aP', this._aP);
    gg.setAttribute('aC', this._aC);
    gg.setAttribute('aD', this._aD);
    gg.instanceCount = 0;
    this.glowMaterial = new THREE.ShaderMaterial({
      vertexShader: GLOW_VS,
      fragmentShader: GLOW_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.glowMaterial.name = 'trafficGlow';
    this.glow = new THREE.Mesh(gg, this.glowMaterial);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 6;
    this.glow.name = 'trafficGlow';
    this.glow.visible = false;
    this.group.add(this.glow);
    this._glowN = 0;

    this.setSpecs(specs, buildLod1);
  }

  /** (Re)build one batch per spec. buildLod1(spec) -> BufferGeometry of the car factory, or null. */
  setSpecs(specs, buildLod1 = null) {
    for (const t of this.types) {
      this.group.remove(t.mesh);
      t.mesh.dispose();
      t.geometry.dispose(); // our wrapper; shared attributes stay alive in the source geometry
      if (t.source.userData.standin) t.source.dispose();
    }
    this.types.length = 0;
    this.usingFactory = false;
    const tmp = new THREE.Color();
    for (let k = 0; k < specs.length; k++) {
      const spec = specs[k];
      let src = null;
      if (buildLod1) {
        try {
          src = buildLod1(spec);
          if (!src?.getAttribute('aParams') || !src.getAttribute('color')) src = null;
        } catch (err) {
          console.warn('[traffic] LOD1 geometry failed for', spec.id, err);
          src = null;
        }
      }
      if (src) this.usingFactory = true;
      else src = buildBoxCarGeometry(spec);
      // own geometry object sharing the vertex buffers, plus the per-instance lamp attribute
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', 'aParams']) g.setAttribute(name, src.getAttribute(name));
      g.setIndex(src.index);
      const lamp = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aLamp', lamp);
      if (!src.boundingBox) src.computeBoundingBox();
      const bb = src.boundingBox;
      const mesh = new THREE.InstancedMesh(g, this.bodyMaterial, CAPACITY);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, tmp.set(0xffffff));
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.name = 'traffic:' + (spec.id || k);
      this.group.add(mesh);
      const list = spec.colors?.length ? spec.colors : [{ hex: '#c8ccd0' }];
      const colors = new Float32Array(list.length * 3);
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        tmp.set(typeof c === 'object' ? c.hex ?? c.color ?? '#c8ccd0' : c);
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }
      const lamps = src.userData.lamps || { head: [], tail: [] };
      const zc = (bb.min.z + bb.max.z) / 2; // the sim's position is the centre of the footprint
      const flat = (arr) => {
        const out = new Float32Array(4 * 3);
        for (let i = 0; i < 2; i++) {
          const p = arr[i] || arr[0] || [i ? 0.6 : -0.6, 0.7, 0];
          out[i * 3] = p[0];
          out[i * 3 + 1] = p[1];
          out[i * 3 + 2] = p[2] - zc;
        }
        return out;
      };
      this.types.push({
        spec, mesh, geometry: g, source: src, lamp, lampArr: lamp.array, colors, nColors: list.length, zc, count: 0,
        tris: src.userData.triangles ?? (src.index ? src.index.count / 3 : 0), head: flat(lamps.head || []), tail: flat(lamps.tail || []),
      });
    }
  }

  _sprite(x, y, z, size, r, g, b, directional, dx, dz) {
    const n = this._glowN;
    if (n >= GLOW_CAPACITY) return;
    const p = this._gP;
    const c = this._gC;
    const d = this._gD;
    p[n * 4] = x;
    p[n * 4 + 1] = y;
    p[n * 4 + 2] = z;
    p[n * 4 + 3] = size;
    c[n * 4] = r;
    c[n * 4 + 1] = g;
    c[n * 4 + 2] = b;
    c[n * 4 + 3] = directional;
    d[n * 2] = dx;
    d[n * 2 + 1] = dz;
    this._glowN = n + 1;
  }

  update(cars, focus, time) {
    const types = this.types;
    const nt = types.length;
    if (nt === 0) return;
    const night = sharedUniforms.uNight.value;
    const lampsOn = night > 0.3;
    const blink = (time * BLINK_HZ) % 1 < 0.5;
    const ox = Math.round(focus.x / ORIGIN_GRID) * ORIGIN_GRID;
    const oz = Math.round(focus.z / ORIGIN_GRID) * ORIGIN_GRID;
    if (ox !== this._ox || oz !== this._oz || !this._placed) {
      this._placed = true;
      this._ox = ox;
      this._oz = oz;
      this.group.position.set(ox, 0, oz);
      this.group.updateMatrixWorld(true);
    }
    for (let k = 0; k < nt; k++) types[k].count = 0;
    this._glowN = 0;
    const sm = this.shadows.instanceMatrix.array;
    let ns = 0;
    const cam = this.game.camera.position;

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const t = types[c.type < nt ? c.type : 0];
      const n = t.count;
      if (n >= CAPACITY) continue;
      t.count = n + 1;
      const sy = Math.sin(c.yaw);
      const cy = Math.cos(c.yaw);
      const sp = Math.sin(c.pitch || 0);
      const cp = Math.cos(c.pitch || 0);
      // model axes in the world: X right, Y up, Z backwards (model forward is -Z)
      const zx = -sy * cp, zy = -sp, zz = cy * cp;
      const yx = -sy * sp, yz = cy * sp;
      // drawn at CAR_DRAW (same as the player's car, carFactory CAR_DRAW_SCALE)
      const zcS = t.zc * CAR_DRAW;
      const px = c.pos.x - ox - zx * zcS;
      const py = c.pos.y - zy * zcS;
      const pz = c.pos.z - oz - zz * zcS;
      const m = t.mesh.instanceMatrix.array;
      let o = n * 16;
      m[o] = cy * CAR_DRAW; m[o + 1] = 0; m[o + 2] = sy * CAR_DRAW; m[o + 3] = 0;
      m[o + 4] = yx * CAR_DRAW; m[o + 5] = cp * CAR_DRAW; m[o + 6] = yz * CAR_DRAW; m[o + 7] = 0;
      m[o + 8] = zx * CAR_DRAW; m[o + 9] = zy * CAR_DRAW; m[o + 10] = zz * CAR_DRAW; m[o + 11] = 0;
      m[o + 12] = px; m[o + 13] = py; m[o + 14] = pz; m[o + 15] = 1;
      const ci = (c.color % t.nColors) * 3;
      const col = t.mesh.instanceColor.array;
      col[n * 3] = t.colors[ci];
      col[n * 3 + 1] = t.colors[ci + 1];
      col[n * 3 + 2] = t.colors[ci + 2];
      const flash = c.flash > 0;
      const left = (c.indL || c.hazard) && blink;
      const right = (c.indR || c.hazard) && blink;
      const la = t.lampArr;
      la[n * 4] = flash ? 1.4 : lampsOn ? night : 0;
      la[n * 4 + 1] = c.braking ? 1 : lampsOn ? 0.3 * night : 0;
      la[n * 4 + 2] = left ? 1 : 0;
      la[n * 4 + 3] = right ? 1 : 0;

      const dx = c.pos.x - cam.x;
      const dz = c.pos.z - cam.z;
      const d2 = dx * dx + dz * dz;
      // shadow decal
      if (d2 < SHADOW_RANGE2 && ns < CAPACITY) {
        const w = c.half.x * 2 + 0.5;
        const l = c.half.z * 2 + 0.6;
        o = ns * 16;
        sm[o] = cy * w; sm[o + 1] = 0; sm[o + 2] = sy * w; sm[o + 3] = 0;
        sm[o + 4] = yx; sm[o + 5] = cp; sm[o + 6] = yz; sm[o + 7] = 0;
        sm[o + 8] = zx * l; sm[o + 9] = zy * l; sm[o + 10] = zz * l; sm[o + 11] = 0;
        sm[o + 12] = c.pos.x - ox + yx * SHADOW_LIFT; sm[o + 13] = c.pos.y + cp * SHADOW_LIFT; sm[o + 14] = c.pos.z - oz + yz * SHADOW_LIFT; sm[o + 15] = 1;
        ns++;
      }
      // lamp glow
      if (d2 < GLOW_RANGE2 && (lampsOn || c.braking || left || right || flash)) {
        const h = t.head;
        const tl = t.tail;
        for (let s = 0; s < 2; s++) {
          const hx = h[s * 3] * CAR_DRAW, hy = h[s * 3 + 1] * CAR_DRAW, hz = h[s * 3 + 2] * CAR_DRAW;
          const tx = tl[s * 3] * CAR_DRAW, ty = tl[s * 3 + 1] * CAR_DRAW, tz = tl[s * 3 + 2] * CAR_DRAW;
          const hwx = px + cy * hx + yx * hy + zx * (hz + zcS - 0.05);
          const hwy = py + cp * hy + zy * (hz + zcS);
          const hwz = pz + sy * hx + yz * hy + zz * (hz + zcS - 0.05);
          const twx = px + cy * tx + yx * ty + zx * (tz + zcS + 0.05);
          const twy = py + cp * ty + zy * (tz + zcS);
          const twz = pz + sy * tx + yz * ty + zz * (tz + zcS + 0.05);
          if (lampsOn || flash) {
            const k = flash ? 1.5 : night;
            this._sprite(hwx, hwy, hwz, flash ? 0.62 : 0.46, 1.0 * k, 0.93 * k, 0.78 * k, 1, sy, -cy);
          }
          if (lampsOn || c.braking) {
            const k = c.braking ? (lampsOn ? 1.25 : 0.7) : 0.5 * night;
            this._sprite(twx, twy, twz, c.braking ? 0.34 : 0.26, k, 0.05 * k, 0.03 * k, 1, -sy, cy);
          }
          const isLeft = hx < 0;
          if (isLeft ? left : right) {
            const k = lampsOn ? 1.0 : 0.75;
            const sx = isLeft ? -0.12 : 0.12;
            this._sprite(hwx + cy * sx, hwy, hwz + sy * sx, 0.2, k, 0.5 * k, 0.05 * k, 0, 0, 0);
            this._sprite(twx + cy * sx, twy, twz + sy * sx, 0.2, k, 0.5 * k, 0.05 * k, 0, 0, 0);
          }
        }
      }
    }

    let calls = 0;
    let tris = 0;
    for (let k = 0; k < nt; k++) {
      const t = types[k];
      const mesh = t.mesh;
      mesh.count = t.count;
      mesh.visible = t.count > 0;
      if (t.count > 0) {
        calls++;
        tris += t.tris * t.count;
        const im = mesh.instanceMatrix;
        im.clearUpdateRanges();
        im.addUpdateRange(0, t.count * 16);
        im.needsUpdate = true;
        const ic = mesh.instanceColor;
        ic.clearUpdateRanges();
        ic.addUpdateRange(0, t.count * 3);
        ic.needsUpdate = true;
        t.lamp.clearUpdateRanges();
        t.lamp.addUpdateRange(0, t.count * 4);
        t.lamp.needsUpdate = true;
      }
    }
    this.shadows.count = ns;
    this.shadows.visible = ns > 0;
    if (ns > 0) {
      const im = this.shadows.instanceMatrix;
      im.clearUpdateRanges();
      im.addUpdateRange(0, ns * 16);
      im.needsUpdate = true;
      this.shadowMaterial.uniforms.uOpacity.value = 0.5 * (1 - 0.55 * night);
      calls++;
      tris += ns * 2;
    }
    const ng = this._glowN;
    this.glow.geometry.instanceCount = ng;
    this.glow.visible = ng > 0;
    if (ng > 0) {
      this._aP.clearUpdateRanges();
      this._aP.addUpdateRange(0, ng * 4);
      this._aP.needsUpdate = true;
      this._aC.clearUpdateRanges();
      this._aC.addUpdateRange(0, ng * 4);
      this._aC.needsUpdate = true;
      this._aD.clearUpdateRanges();
      this._aD.addUpdateRange(0, ng * 2);
      this._aD.needsUpdate = true;
      calls++;
      tris += ng * 2;
    }
    this.drawCalls = calls;
    this.triangles = tris;
  }

  dispose() {
    for (const t of this.types) {
      this.group.remove(t.mesh);
      t.mesh.dispose();
      t.geometry.dispose();
      if (t.source.userData.standin) t.source.dispose();
    }
    this.types.length = 0;
    this.shadows.geometry.dispose();
    this.shadows.dispose();
    this.glow.geometry.dispose();
    this.bodyMaterial.dispose();
    this.shadowMaterial.dispose();
    this.glowMaterial.dispose();
    this.game.scene.remove(this.group);
  }
}
