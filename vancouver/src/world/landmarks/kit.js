// Landmark modelling toolkit: low-poly, PS2-style models as ONE merged, vertex-coloured,
// vertex-lit mesh (+ at most one sprite batch for lamps / steam). See docs/contracts/landmarks.md.
//
// Public surface
//   new Builder()                      accumulates flat-shaded triangles; canvas-like transform stack
//     transform   save() restore() translate(x,y,z) rotateX/Y/Z(rad) yaw(compassRad) scale(s)
//     low level   tri(a,b,c,color,o) quad(a,b,c,d,color,o) addGeometry(threeGeometry,color,o)
//     solids      box prism extrudeXY cylinder tube beam lathe dome icosphere gable hip archWall stairs
//     structures  truss cable hangers railing mast strip windowWall windowRing
//     sprites     light(x,y,z,color,size,o)  puff(x,y,z,color,size,o)      (night lamps, blinkers, steam)
//     finishing   bakeAO(o)  build() -> BufferGeometry  toObject() -> THREE.Group  triangles
//   rgb(c) shade(c,k) mixColor(a,b,t)  colour helpers (linear [r,g,b]); every `color` argument accepts
//                                      0xRRGGBB (sRGB), THREE.Color or a linear [r,g,b] array
//   landmarkMaterial() spriteMaterial() spriteUniforms   shared materials (one program for all landmarks)
//   makeSprites(list) merge(geometries)
//   boxCollider polyCollider circleCollider       wall segments {x1,z1,x2,z2,y0,y1} in local metres
//   cablePoints polylineAt bridgeDeck             placing things along cables / road decks
//
// Conventions: metres, y up, +x east, +z south (north is -z). Angles in radians. All faces are
// single sided; the kit orients every face it generates outwards. Never leave two differently
// coloured faces coplanar: offset details by >= 0.05 m (windowWall does this for you).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLSL, sharedUniforms } from '../../render/shaderlib.js';

const WARM_WINDOW = 0xffd08a; // default colour of lit windows at night
const WIN_STYLE = { punched: 1, ribbon: 2, curtain: 3 };
const SPRITE_KIND = { night: 0, always: 1, puff: 2, blink: 3 };
const BRIDGE_FLAG = 1 << 1; // road edge flag "bridge" (ARCHITECTURE 2.4)

// ---------------------------------------------------------------------------------------------
// colours
// ---------------------------------------------------------------------------------------------
const _col = new THREE.Color();
const _hexCache = new Map();
/** Any colour spec -> linear [r,g,b]. */
export function rgb(c) {
  if (Array.isArray(c)) return c;
  if (c && c.isColor) return [c.r, c.g, c.b];
  let v = _hexCache.get(c);
  if (!v) {
    _col.set(c);
    v = [_col.r, _col.g, _col.b];
    _hexCache.set(c, v);
  }
  return v;
}
export function shade(c, k) {
  const v = rgb(c);
  return [v[0] * k, v[1] * k, v[2] * k];
}
export function mixColor(a, b, t) {
  const p = rgb(a);
  const q = rgb(b);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
}

// ---------------------------------------------------------------------------------------------
// shared materials
// ---------------------------------------------------------------------------------------------
let _material = null;
/**
 * The one material of every landmark mesh: vertex colour x vertex lighting (sun + hemisphere),
 * per-vertex emissive that glows with uNight, procedural window grids (attribute `tex`), shared fog.
 */
export function landmarkMaterial() {
  if (_material) return _material;
  _material = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uGlow: { value: 1.5 } },
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec3 color;
attribute vec3 emissive;
attribute vec4 tex;            // xy = window-grid coordinate, z = style (0 none), w = lit fraction
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec3 vCol;
varying vec3 vEmi;
varying vec4 vTex;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;
  vLight = vsLight(normalize(mat3(modelMatrix) * normal));
  vCol = color;
  vEmi = emissive;
  vTex = tex;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform float uGlow;
varying vec3 vLight;
varying vec3 vWorldPos;
varying vec3 vCol;
varying vec3 vEmi;
varying vec4 vTex;
float lmHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 base = vCol;
  vec3 emi = vEmi;
  if (vTex.z > 0.5) {
    // procedural window grid: one integer cell = one bay. Analytically filtered so it never shimmers.
    vec2 g = vTex.xy;
    vec2 cell = floor(g);
    vec2 f = g - cell;
    vec2 m = vTex.z < 1.5 ? vec2(0.24, 0.22) : (vTex.z < 2.5 ? vec2(0.0, 0.3) : vec2(0.07, 0.1));
    vec2 fw = max(fwidth(g), vec2(1e-4));
    vec2 lo = smoothstep(m - fw, m + fw, f);
    vec2 hi = 1.0 - smoothstep(1.0 - m - fw, 1.0 - m + fw, f);
    float wx = m.x > 0.001 ? lo.x * hi.x : 1.0;
    float win = wx * lo.y * hi.y;
    float far = clamp(max(fw.x, fw.y) * 2.0 - 0.6, 0.0, 1.0);
    win = mix(win, (1.0 - 2.0 * m.x) * (1.0 - 2.0 * m.y), far);
    float lit = mix(step(1.0 - vTex.w, lmHash(cell)), vTex.w, far);
    vec3 glass = mix(vec3(0.035, 0.06, 0.085), uSkyHorizon, 0.32);
    base = mix(base, glass, win);
    emi = vEmi * win * lit;
  }
  vec3 c = base * vLight + emi * (uNight * uGlow);
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`,
  });
  _material.name = 'landmark';
  return _material;
}

/** uPixelScale = internal render height / (2 tan(fov/2)); the landmark system updates it every frame. */
export const spriteUniforms = { uPixelScale: { value: 600 } };
let _spriteMaterial = null;
/** Round glow sprites (additive: night lamps, always-on lamps, blinkers) and soft steam puffs. */
export function spriteMaterial() {
  if (_spriteMaterial) return _spriteMaterial;
  _spriteMaterial = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, ...spriteUniforms },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform float uPixelScale;
attribute vec3 color;
attribute vec4 params;         // x = size (m), y = kind, z = phase 0..1, w = period (s)
varying vec4 vCol;             // rgb = premultiplied colour, a = coverage (0 = purely additive)
void main() {
  vec3 p = position;
  float size = params.x;
  float kind = params.y;
  float t = params.w > 0.0 ? fract(uTime / params.w + params.z) : 0.0;
  float gain = 1.0;
  float alpha = 0.0;
  if (kind > 1.5 && kind < 2.5) {            // steam puff: rises, spreads, fades
    p.y += t * size * 3.2;
    p.x += sin(t * 5.0 + params.z * 40.0) * size * 0.35 * t;
    size *= 0.55 + 1.5 * t;
    alpha = sin(3.14159 * sqrt(t)) * 0.72;
    gain = alpha * (0.45 + 0.55 * (1.0 - uNight));
  } else if (kind > 2.5) {                   // blinker (night only)
    gain = step(0.5, t) * uNight;
  } else if (kind < 0.5) {                   // night lamp
    gain = uNight;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = size * uPixelScale / max(-mv.z, 0.1);
  gl_PointSize = clamp(px, 1.6, 128.0);
  gain *= clamp(px / 1.6, 0.35, 1.0);        // far lamps stay visible as dim dots
  vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
  float fogF = vsFogFactor(wp, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  gain *= 1.0 - fogF;
  vCol = vec4(color * gain, alpha * (1.0 - fogF));
}`,
    fragmentShader: /* glsl */ `
varying vec4 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = clamp(1.0 - length(d) * 2.0, 0.0, 1.0);
  a *= a;
  gl_FragColor = vec4(vCol.rgb * a, vCol.a * a);
  #include <colorspace_fragment>
}`,
  });
  _spriteMaterial.name = 'landmarkSprites';
  return _spriteMaterial;
}

/**
 * Sprite batch (one draw call). list: [{x,y,z, color, size (m), kind:'night'|'always'|'puff'|'blink',
 * phase 0..1, period s}]. Returns THREE.Points or null when the list is empty.
 */
export function makeSprites(list) {
  if (!list || !list.length) return null;
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const par = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const s = list[i];
    const c = rgb(s.color ?? 0xffffff);
    pos.set([s.x, s.y, s.z], i * 3);
    col.set(c, i * 3);
    const kind = typeof s.kind === 'string' ? SPRITE_KIND[s.kind] ?? 0 : s.kind ?? 0;
    par.set([s.size ?? 1, kind, s.phase ?? 0, s.period ?? (kind >= 2 ? 2.5 : 0)], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('params', new THREE.BufferAttribute(par, 4));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 12; // puffs rise, sprites have size
  const pts = new THREE.Points(geo, spriteMaterial());
  pts.name = 'sprites';
  pts.matrixAutoUpdate = false;
  pts.renderOrder = 5;
  return pts;
}

/** mergeGeometries wrapper for people who build with raw three geometries (same attribute sets!). */
export function merge(geometries) {
  return mergeGeometries(geometries, false);
}

// ---------------------------------------------------------------------------------------------
// small maths helpers
// ---------------------------------------------------------------------------------------------
const _m = new THREE.Matrix4();
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Two unit vectors perpendicular to the unit axis `a` (u roughly horizontal when possible). */
function frame(a, upHint = [0, 1, 0]) {
  let u = cross(a, upHint);
  if (Math.hypot(u[0], u[1], u[2]) < 1e-4) u = cross(a, [1, 0, 0]);
  u = norm(u);
  return [u, norm(cross(u, a))];
}
function signedAreaXZ(poly) {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

/** Points of a cable hanging between p0 and p1 with `sag` metres at mid-span (parabola), n segments. */
export function cablePoints(p0, p1, sag, n = 16) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = lerp3(p0, p1, t);
    p[1] -= 4 * sag * t * (1 - t);
    out.push(p);
  }
  return out;
}

/** Point + direction at arclength s along a polyline [[x,y,z],...] (clamped). */
export function polylineAt(pts, s) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (s <= acc + l || i === pts.length - 2) {
      const t = l > 0 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      const p = lerp3(a, b, t);
      const hl = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      return { x: p[0], y: p[1], z: p[2], tx: (b[0] - a[0]) / hl, tz: (b[2] - a[2]) / hl };
    }
    acc += l;
  }
  return { x: pts[0][0], y: pts[0][1], z: pts[0][2], tx: 1, tz: 0 };
}

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------
const _A = [0, 0, 0];
const _B = [0, 0, 0];
const _C = [0, 0, 0];
const ZERO3 = [0, 0, 0];
const ZERO4 = [0, 0, 0, 0];

export class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.e = [];
    this.t = [];
    this.aoFlag = [];
    this.sprites = [];
    this.m = new THREE.Matrix4();
    this._stack = [];
    /** set false around geometry that must keep its exact colour in bakeAO() (signs, lamps) */
    this.ao = true;
  }

  get triangles() {
    return this.p.length / 9;
  }

  // ---- transform stack ---------------------------------------------------------------------
  save() {
    this._stack.push(this.m.clone());
    return this;
  }
  restore() {
    const m = this._stack.pop();
    if (m) this.m.copy(m);
    return this;
  }
  translate(x, y, z) {
    this.m.multiply(_m.makeTranslation(x, y, z));
    return this;
  }
  rotateX(a) {
    this.m.multiply(_m.makeRotationX(a));
    return this;
  }
  rotateY(a) {
    this.m.multiply(_m.makeRotationY(a));
    return this;
  }
  rotateZ(a) {
    this.m.multiply(_m.makeRotationZ(a));
    return this;
  }
  /** Rotate so that local -Z points along compass bearing `yaw` (and +X to its right). */
  yaw(yaw) {
    return this.rotateY(-yaw);
  }
  scale(s) {
    this.m.multiply(_m.makeScale(s, s, s));
    return this;
  }
  _pt(v, out) {
    const e = this.m.elements;
    const x = v[0];
    const y = v[1];
    const z = v[2];
    out[0] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    return out;
  }
  _dir(v) {
    const e = this.m.elements;
    return norm([
      e[0] * v[0] + e[4] * v[1] + e[8] * v[2],
      e[1] * v[0] + e[5] * v[1] + e[9] * v[2],
      e[2] * v[0] + e[6] * v[1] + e[10] * v[2],
    ]);
  }

  // ---- low level ---------------------------------------------------------------------------
  /**
   * One triangle (counter-clockwise seen from outside, or pass o.out = [x,y,z] pointing outwards and
   * the winding is fixed for you). o: { out, normals:[na,nb,nc] (smooth), colors:[ca,cb,cc],
   * emissive, shade (colour multiplier), double (also emit the back face), uv:[[u,v] x3], win }.
   */
  tri(a, b, c, color, o) {
    const A = this._pt(a, _A);
    let B = this._pt(b, _B);
    let C = this._pt(c, _C);
    let nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
    let ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
    let nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) return this; // degenerate
    nx /= len;
    ny /= len;
    nz /= len;
    let flip = false;
    if (o && o.out) {
      const d = this._dir(o.out);
      flip = nx * d[0] + ny * d[1] + nz * d[2] < 0;
    }
    let ca = color;
    let cb = color;
    let cc = color;
    if (o && o.colors) [ca, cb, cc] = o.colors;
    let na = null;
    let nb = null;
    let nc = null;
    if (o && o.normals) {
      na = this._dir(o.normals[0]);
      nb = this._dir(o.normals[1]);
      nc = this._dir(o.normals[2]);
    }
    let ta = ZERO4;
    let tb = ZERO4;
    let tc = ZERO4;
    if (o && o.uv) {
      const w = o.win || {};
      const st = typeof w.style === 'string' ? WIN_STYLE[w.style] ?? 1 : w.style ?? 1;
      const lit = w.lit ?? 0.35;
      ta = [o.uv[0][0], o.uv[0][1], st, lit];
      tb = [o.uv[1][0], o.uv[1][1], st, lit];
      tc = [o.uv[2][0], o.uv[2][1], st, lit];
    }
    if (flip) {
      [B, C] = [C, B];
      [cb, cc] = [cc, cb];
      [nb, nc] = [nc, nb];
      [tb, tc] = [tc, tb];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const k = o && o.shade != null ? o.shade : 1;
    const em = o && o.emissive != null ? rgb(o.emissive) : ZERO3;
    const fn = [nx, ny, nz];
    this._v(A, na || fn, ca, k, em, ta);
    this._v(B, nb || fn, cb, k, em, tb);
    this._v(C, nc || fn, cc, k, em, tc);
    if (o && o.double) {
      const bn = [-nx, -ny, -nz];
      this._v(A, bn, ca, k, em, ta);
      this._v(C, bn, cc, k, em, tc);
      this._v(B, bn, cb, k, em, tb);
    }
    return this;
  }
  _v(P, N, color, k, em, tx) {
    const c = rgb(color);
    this.p.push(P[0], P[1], P[2]);
    this.n.push(N[0], N[1], N[2]);
    this.c.push(c[0] * k, c[1] * k, c[2] * k);
    this.e.push(em[0], em[1], em[2]);
    this.t.push(tx[0], tx[1], tx[2], tx[3]);
    this.aoFlag.push(this.ao ? 1 : 0);
  }
  /** Quad a,b,c,d (counter-clockwise from outside or with o.out). o as tri(); normals/colors/uv take 4 entries. */
  quad(a, b, c, d, color, o) {
    if (o && (o.normals || o.colors || o.uv)) {
      const pick = (arr, i, j, k) => (arr ? [arr[i], arr[j], arr[k]] : undefined);
      this.tri(a, b, c, color, { ...o, normals: pick(o.normals, 0, 1, 2), colors: pick(o.colors, 0, 1, 2), uv: pick(o.uv, 0, 1, 2) });
      this.tri(a, c, d, color, { ...o, normals: pick(o.normals, 0, 2, 3), colors: pick(o.colors, 0, 2, 3), uv: pick(o.uv, 0, 2, 3) });
      return this;
    }
    this.tri(a, b, c, color, o);
    this.tri(a, c, d, color, o);
    return this;
  }
  /** Add any THREE.BufferGeometry (current transform applied). o: { smooth (keep its normals), emissive, shade }. */
  addGeometry(geo, color, o = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const v = (j) => [pos.getX(j), pos.getY(j), pos.getZ(j)];
      const nn = (j) => [nrm.getX(j), nrm.getY(j), nrm.getZ(j)];
      const oo = { emissive: o.emissive, shade: o.shade };
      if (o.smooth && nrm) oo.normals = [nn(i), nn(i + 1), nn(i + 2)];
      this.tri(v(i), v(i + 1), v(i + 2), color, oo);
    }
    return this;
  }

  // ---- solids ------------------------------------------------------------------------------
  /**
   * Box centred on (x, z), standing on y. w along x, h up, d along z.
   * o: { top: colour | false, bottom: true | colour, taper: k | [kx, kz] (top size factor),
   *      rotY, emissive, shade }
   */
  box(x, y, z, w, h, d, color, o = {}) {
    if (o.rotY) {
      this.save().translate(x, 0, z).rotateY(o.rotY);
      this.box(0, y, 0, w, h, d, color, { ...o, rotY: 0 });
      return this.restore();
    }
    const tp = o.taper == null ? [1, 1] : Array.isArray(o.taper) ? o.taper : [o.taper, o.taper];
    const hw = w / 2;
    const hd = d / 2;
    const tw = hw * tp[0];
    const td = hd * tp[1];
    const y1 = y + h;
    const b0 = [x - hw, y, z - hd];
    const b1 = [x + hw, y, z - hd];
    const b2 = [x + hw, y, z + hd];
    const b3 = [x - hw, y, z + hd];
    const t0 = [x - tw, y1, z - td];
    const t1 = [x + tw, y1, z - td];
    const t2 = [x + tw, y1, z + td];
    const t3 = [x - tw, y1, z + td];
    const f = (out) => ({ out, emissive: o.emissive, shade: o.shade });
    this.quad(b3, b2, t2, t3, color, f([0, 0, 1]));
    this.quad(b1, b0, t0, t1, color, f([0, 0, -1]));
    this.quad(b2, b1, t1, t2, color, f([1, 0, 0]));
    this.quad(b0, b3, t3, t0, color, f([-1, 0, 0]));
    if (o.top !== false) this.quad(t3, t2, t1, t0, o.top ?? color, f([0, 1, 0]));
    if (o.bottom) this.quad(b0, b1, b2, b3, o.bottom === true ? color : o.bottom, f([0, -1, 0]));
    return this;
  }

  /**
   * Extrude a footprint polygon [[x,z],...] (any winding, concave ok) from y0 to y1.
   * o: { taper: k (top scaled about the centroid), topPoly (explicit top ring, same vertex count),
   *      top: colour | false, bottom: true | colour, holes: [poly,...], emissive, shade }
   * Reference-sheet footprints (work/landmark_ref/<id>.json "polygon") can be pasted in directly.
   */
  prism(poly, y0, y1, color, o = {}) {
    const n = poly.length;
    if (n < 3) return this;
    let cx = 0;
    let cz = 0;
    for (const p of poly) {
      cx += p[0] / n;
      cz += p[1] / n;
    }
    const k = o.taper ?? 1;
    const top = o.topPoly || poly.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]);
    const f = (out) => ({ out, emissive: o.emissive, shade: o.shade });
    const walls = (ring, ringTop, sign) => {
      const m = ring.length;
      for (let i = 0; i < m; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % m];
        const at = ringTop[i];
        const bt = ringTop[(i + 1) % m];
        const out = [(b[1] - a[1]) * sign, 0, -(b[0] - a[0]) * sign];
        this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [bt[0], y1, bt[1]], [at[0], y1, at[1]], color, f(out));
      }
    };
    walls(poly, top, Math.sign(signedAreaXZ(poly)) || 1);
    const holes = o.holes || [];
    for (const h of holes) walls(h, h, -(Math.sign(signedAreaXZ(h)) || 1));
    if (o.top !== false || o.bottom) {
      const v2 = (r) => r.map((p) => new THREE.Vector2(p[0], p[1]));
      const cap = (ring, y, colour, out) => {
        const all = ring.concat(...holes);
        const tris = THREE.ShapeUtils.triangulateShape(v2(ring), holes.map(v2));
        for (const t of tris) {
          const a = all[t[0]];
          const b = all[t[1]];
          const c = all[t[2]];
          this.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], colour, f(out));
        }
      };
      if (o.top !== false) cap(top, y1, o.top ?? color, [0, 1, 0]);
      if (o.bottom) cap(poly, y0, o.bottom === true ? color : o.bottom, [0, -1, 0]);
    }
    return this;
  }

  /** Extrude a polygon drawn in the vertical x/y plane [[x,y],...] from z0 to z1 (facades, arches, gables). */
  extrudeXY(poly, z0, z1, color, o = {}) {
    this.save().rotateX(-Math.PI / 2);
    this.prism(poly, -z1, -z0, color, { ...o, bottom: o.caps === false ? false : true, top: o.caps === false ? false : o.top });
    return this.restore();
  }

  /**
   * Vertical cylinder / cone / frustum standing on y. r0 bottom radius, r1 top radius (0 = cone).
   * o: { n = 8, smooth = true, top: colour | false, bottom, phase (rad), emissive, shade }
   */
  cylinder(x, y, z, r0, r1, h, color, o = {}) {
    const n = o.n ?? 8;
    const ph = o.phase ?? 0;
    const slope = (r0 - r1) / (h || 1);
    const ring = (r, yy) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = ph + (i / n) * Math.PI * 2;
        out.push([x + Math.cos(a) * r, yy, z + Math.sin(a) * r]);
      }
      return out;
    };
    const nrm = (i) => {
      const a = ph + (i / n) * Math.PI * 2;
      return [Math.cos(a), slope, Math.sin(a)];
    };
    const b = ring(r0, y);
    const t = ring(r1, y + h);
    const smooth = o.smooth !== false;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const am = ph + ((i + 0.5) / n) * Math.PI * 2;
      const oo = { out: [Math.cos(am), slope, Math.sin(am)], emissive: o.emissive, shade: o.shade };
      if (smooth) oo.normals = [nrm(i), nrm(j), nrm(j), nrm(i)];
      this.quad(b[i], b[j], t[j], t[i], color, oo);
    }
    const f = (out) => ({ out, emissive: o.emissive, shade: o.shade });
    if (r1 > 0 && o.top !== false) for (let i = 1; i < n - 1; i++) this.tri(t[0], t[i], t[i + 1], o.top ?? color, f([0, 1, 0]));
    if (o.bottom && r0 > 0) for (let i = 1; i < n - 1; i++) this.tri(b[0], b[i], b[i + 1], o.bottom === true ? color : o.bottom, f([0, -1, 0]));
    return this;
  }

  /** Round member between two points (pipes, cables, stays). o: { n = 4 sides, r1 (end radius), caps, emissive, shade } */
  tube(p0, p1, r, color, o = {}) {
    const n = o.n ?? 4;
    const axis = norm(sub(p1, p0));
    const [u, v] = frame(axis);
    const r1 = o.r1 ?? r;
    const ringAt = (p, rr) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        out.push(add(p, add(mul(u, Math.cos(a) * rr), mul(v, Math.sin(a) * rr))));
      }
      return out;
    };
    const a = ringAt(p0, r);
    const b = ringAt(p1, r1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const am = ((i + 0.5) / n) * Math.PI * 2;
      const out = add(mul(u, Math.cos(am)), mul(v, Math.sin(am)));
      this.quad(a[i], a[j], b[j], b[i], color, { out, emissive: o.emissive, shade: o.shade });
    }
    if (o.caps) {
      for (let i = 1; i < n - 1; i++) {
        this.tri(a[0], a[i], a[i + 1], color, { out: mul(axis, -1), emissive: o.emissive });
        this.tri(b[0], b[i], b[i + 1], color, { out: axis, emissive: o.emissive });
      }
    }
    return this;
  }

  /** Rectangular member (w wide, h deep) between two points: truss chords, braces, lintels. o: { up, caps, emissive, shade } */
  beam(p0, p1, w, h, color, o = {}) {
    const axis = norm(sub(p1, p0));
    const [s, up] = frame(axis, o.up || [0, 1, 0]);
    const corner = (p, a, b) => add(p, add(mul(s, (a * w) / 2), mul(up, (b * h) / 2)));
    const A = [corner(p0, -1, -1), corner(p0, 1, -1), corner(p0, 1, 1), corner(p0, -1, 1)];
    const B = [corner(p1, -1, -1), corner(p1, 1, -1), corner(p1, 1, 1), corner(p1, -1, 1)];
    const outs = [mul(up, -1), s, up, mul(s, -1)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(A[i], A[j], B[j], B[i], color, { out: outs[i], emissive: o.emissive, shade: o.shade });
    }
    if (o.caps) {
      this.quad(A[0], A[1], A[2], A[3], color, { out: mul(axis, -1), emissive: o.emissive, shade: o.shade });
      this.quad(B[0], B[1], B[2], B[3], color, { out: axis, emissive: o.emissive, shade: o.shade });
    }
    return this;
  }

  /**
   * Surface of revolution about the vertical axis through (x, z). profile: [[radius, height],...]
   * bottom to top (heights relative to y).
   * o: { n = 12, smooth = true (round the circumference; bands stay crisp), colors: [one per band],
   *      arc: [a0, a1], emissive, shade }
   */
  lathe(profile, x, y, z, color, o = {}) {
    const n = o.n ?? 12;
    const a0 = o.arc ? o.arc[0] : 0;
    const a1 = o.arc ? o.arc[1] : Math.PI * 2;
    const smooth = o.smooth !== false;
    for (let k = 0; k < profile.length - 1; k++) {
      const [ra, ya] = profile[k];
      const [rb, yb] = profile[k + 1];
      const band = o.colors ? o.colors[Math.min(k, o.colors.length - 1)] : color;
      const sl = norm([yb - ya, ra - rb, 0]); // (radial, vertical) components of the band normal
      for (let i = 0; i < n; i++) {
        const t0 = a0 + ((a1 - a0) * i) / n;
        const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
        const tm = (t0 + t1) / 2;
        const P = (r, yy, t) => [x + Math.cos(t) * r, y + yy, z + Math.sin(t) * r];
        const N = (t) => [Math.cos(t) * sl[0], sl[1], Math.sin(t) * sl[0]];
        const oo = { out: N(tm), emissive: o.emissive, shade: o.shade };
        if (smooth) oo.normals = [N(t0), N(t1), N(t1), N(t0)];
        this.quad(P(ra, ya, t0), P(ra, ya, t1), P(rb, yb, t1), P(rb, yb, t0), band, oo);
      }
    }
    return this;
  }

  /** Dome (half ellipsoid) of radius r and height h standing on y. o: { n = 12, rings = 4, ... lathe options } */
  dome(x, y, z, r, h, color, o = {}) {
    const rings = o.rings ?? 4;
    const prof = [];
    for (let k = 0; k <= rings; k++) {
      const a = (k / rings) * Math.PI * 0.5;
      prof.push([Math.cos(a) * r, Math.sin(a) * h]);
    }
    prof[rings][0] = 0;
    return this.lathe(prof, x, y, z, color, o);
  }

  /**
   * Geodesic sphere (class-I icosahedron, 20*freq^2 flat triangles) centred on (x, y, z).
   * color: colour or fn(normal [x,y,z], faceIndex) -> colour. o: { minY (drop faces whose centre is
   * below centre + minY), emissive: colour | fn(normal, faceIndex), shade }.
   * Returns the unique vertex positions that were kept (for lights at the nodes).
   */
  icosphere(x, y, z, r, freq, color, o = {}) {
    const s5 = 1 / Math.sqrt(5);
    const V = [[0, 1, 0]];
    for (let i = 0; i < 5; i++) V.push([2 * s5 * Math.cos((i * 2 * Math.PI) / 5), s5, 2 * s5 * Math.sin((i * 2 * Math.PI) / 5)]);
    for (let i = 0; i < 5; i++) V.push([2 * s5 * Math.cos(((i + 0.5) * 2 * Math.PI) / 5), -s5, 2 * s5 * Math.sin(((i + 0.5) * 2 * Math.PI) / 5)]);
    V.push([0, -1, 0]);
    const F = [];
    for (let i = 0; i < 5; i++) {
      const a = 1 + i;
      const b = 1 + ((i + 1) % 5);
      const c = 6 + i;
      const d = 6 + ((i + 1) % 5);
      F.push([0, b, a], [a, b, c], [b, d, c], [11, c, d]);
    }
    const minY = o.minY ?? -Infinity;
    const kept = new Map();
    let fi = 0;
    const centre = [x, y, z];
    for (const [ia, ib, ic] of F) {
      const A = V[ia];
      const B = V[ib];
      const C = V[ic];
      const P = (i, j) => norm([
        A[0] + ((B[0] - A[0]) * i + (C[0] - A[0]) * j) / freq,
        A[1] + ((B[1] - A[1]) * i + (C[1] - A[1]) * j) / freq,
        A[2] + ((B[2] - A[2]) * i + (C[2] - A[2]) * j) / freq,
      ]);
      const emit = (p, q, s) => {
        const cn = norm([p[0] + q[0] + s[0], p[1] + q[1] + s[1], p[2] + q[2] + s[2]]);
        const idx = fi++;
        if (cn[1] * r < minY) return;
        const col = typeof color === 'function' ? color(cn, idx) : color;
        const em = typeof o.emissive === 'function' ? o.emissive(cn, idx) : o.emissive;
        const w = (u) => add(centre, mul(u, r));
        this.tri(w(p), w(q), w(s), col, { out: cn, emissive: em, shade: o.shade });
        for (const u of [p, q, s]) {
          const key = Math.round(u[0] * 500) + ',' + Math.round(u[1] * 500) + ',' + Math.round(u[2] * 500);
          if (!kept.has(key)) kept.set(key, w(u));
        }
      };
      for (let i = 0; i < freq; i++) {
        for (let j = 0; j < freq - i; j++) {
          emit(P(i, j), P(i + 1, j), P(i, j + 1));
          if (i + j < freq - 1) emit(P(i + 1, j), P(i + 1, j + 1), P(i, j + 1));
        }
      }
    }
    return [...kept.values()];
  }

  /**
   * Gable roof over a w (x) by d (z) rectangle standing on y, ridge h above it.
   * o: { axis: 'x' (ridge along x, default) | 'z', overhang = 0, end: colour of the gable triangles }
   */
  gable(x, y, z, w, h, d, color, o = {}) {
    if (o.axis === 'z') {
      this.save().translate(x, 0, z).rotateY(Math.PI / 2);
      this.gable(0, y, 0, d, h, w, color, { ...o, axis: 'x' });
      return this.restore();
    }
    const ov = o.overhang ?? 0;
    const hw = w / 2 + ov;
    const hd = d / 2 + ov;
    const yb = y - (ov * h) / (d / 2 || 1); // eaves drop with the overhang
    const b0 = [x - hw, yb, z - hd];
    const b1 = [x + hw, yb, z - hd];
    const b2 = [x + hw, yb, z + hd];
    const b3 = [x - hw, yb, z + hd];
    const r0 = [x - hw, y + h, z];
    const r1 = [x + hw, y + h, z];
    this.quad(b3, b2, r1, r0, color, { out: [0, 1, 1] });
    this.quad(b1, b0, r0, r1, color, { out: [0, 1, -1] });
    const end = o.end ?? color;
    this.tri(b2, b1, r1, end, { out: [1, 0, 0] });
    this.tri(b0, b3, r0, end, { out: [-1, 0, 0] });
    if (ov > 0) this.quad(b0, b1, b2, b3, shade(color, 0.6), { out: [0, -1, 0] });
    return this;
  }

  /** Hip roof (pyramid when o.ridge = 0). o: { ridge: ridge length (default max(0, w - d)), axis: 'x' | 'z' } */
  hip(x, y, z, w, h, d, color, o = {}) {
    if (o.axis === 'z') {
      this.save().translate(x, 0, z).rotateY(Math.PI / 2);
      this.hip(0, y, 0, d, h, w, color, { ...o, axis: 'x' });
      return this.restore();
    }
    const rl = (o.ridge ?? Math.max(0, w - d)) / 2;
    const hw = w / 2;
    const hd = d / 2;
    const b0 = [x - hw, y, z - hd];
    const b1 = [x + hw, y, z - hd];
    const b2 = [x + hw, y, z + hd];
    const b3 = [x - hw, y, z + hd];
    const r0 = [x - rl, y + h, z];
    const r1 = [x + rl, y + h, z];
    this.quad(b3, b2, r1, r0, color, { out: [0, 1, 1] });
    this.quad(b1, b0, r0, r1, color, { out: [0, 1, -1] });
    this.tri(b2, b1, r1, color, { out: [1, 1, 0] });
    this.tri(b0, b3, r0, color, { out: [-1, 1, 0] });
    return this;
  }

  /**
   * Wall with round-headed openings (arcades, portals, bridges): w wide along x, h tall, t thick,
   * centred on (x, z), standing on y. o: { count = 1, openW, openH (height of the straight jambs),
   * n = 6 (arc segments), rotY, emissive, shade }
   */
  archWall(x, y, z, w, h, t, color, o = {}) {
    const count = o.count ?? 1;
    const ow = o.openW ?? (w / count) * 0.6;
    const oh = o.openH ?? h * 0.45;
    const n = o.n ?? 6;
    const poly = [[-w / 2, 0]];
    for (let k = 0; k < count; k++) {
      const cx = -w / 2 + ((k + 0.5) * w) / count;
      poly.push([cx - ow / 2, 0], [cx - ow / 2, oh]);
      for (let i = 1; i < n; i++) {
        const a = Math.PI - (i / n) * Math.PI;
        poly.push([cx + (Math.cos(a) * ow) / 2, oh + (Math.sin(a) * ow) / 2]);
      }
      poly.push([cx + ow / 2, oh], [cx + ow / 2, 0]);
    }
    poly.push([w / 2, 0], [w / 2, h], [-w / 2, h]);
    this.save().translate(x, y, z);
    if (o.rotY) this.rotateY(o.rotY);
    this.extrudeXY(poly, -t / 2, t / 2, color, { emissive: o.emissive, shade: o.shade });
    return this.restore();
  }

  /** Flight of steps w wide rising h over a run of d towards -z (north). o: { rotY } */
  stairs(x, y, z, w, h, d, steps, color, o = {}) {
    this.save().translate(x, y, z);
    if (o.rotY) this.rotateY(o.rotY);
    const run = d / steps;
    const rise = h / steps;
    for (let i = 0; i < steps; i++) {
      const zc = d / 2 - (i + 0.5) * run;
      const y0 = i * rise;
      const hw = w / 2;
      // tread + riser only (sides as one strip per step): no hidden faces
      this.quad([-hw, y0 + rise, zc + run / 2], [hw, y0 + rise, zc + run / 2], [hw, y0 + rise, zc - run / 2], [-hw, y0 + rise, zc - run / 2], color, { out: [0, 1, 0] });
      this.quad([-hw, y0, zc + run / 2], [hw, y0, zc + run / 2], [hw, y0 + rise, zc + run / 2], [-hw, y0 + rise, zc + run / 2], shade(color, 0.82), { out: [0, 0, 1] });
      for (const sx of [-1, 1]) {
        this.quad([sx * hw, 0, zc + run / 2], [sx * hw, 0, zc - run / 2], [sx * hw, y0 + rise, zc - run / 2], [sx * hw, y0 + rise, zc + run / 2], shade(color, 0.9), { out: [sx, 0, 0] });
      }
    }
    this.quad([-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, h, -d / 2], [-w / 2, h, -d / 2], shade(color, 0.8), { out: [0, 0, -1] });
    return this.restore();
  }

  // ---- structures --------------------------------------------------------------------------
  /**
   * Planar truss between p0 and p1 (bottom chord); the top chord is `height` away along o.up.
   * o: { type: 'warren' | 'pratt' | 'x', chord = 0.4 (member size), web = 0.25, up = [0,1,0],
   *      verticals (warren: add posts), ends = true (end posts) }
   */
  truss(p0, p1, height, panels, color, o = {}) {
    const up = norm(o.up || [0, 1, 0]);
    const cw = o.chord ?? 0.4;
    const ww = o.web ?? 0.25;
    const type = o.type || 'warren';
    const side = norm(cross(sub(p1, p0), up)); // normal of the truss plane: member "up" so faces stay flush
    const B = (i) => lerp3(p0, p1, i / panels);
    const T = (i) => add(B(i), mul(up, height));
    const oo = { up: side };
    this.beam(B(0), B(panels), cw, cw, color, oo);
    this.beam(T(0), T(panels), cw, cw, color, oo);
    for (let i = 0; i <= panels; i++) {
      const post = type !== 'warren' || o.verticals || ((i === 0 || i === panels) && o.ends !== false);
      if (post) this.beam(B(i), T(i), ww, ww, color, oo);
    }
    for (let i = 0; i < panels; i++) {
      if (type === 'x') {
        this.beam(B(i), T(i + 1), ww, ww, color, oo);
        this.beam(T(i), B(i + 1), ww, ww, color, oo);
      } else if (type === 'pratt') {
        if (i < panels / 2) this.beam(T(i), B(i + 1), ww, ww, color, oo);
        else this.beam(B(i), T(i + 1), ww, ww, color, oo);
      } else if (i % 2 === 0) this.beam(B(i), T(i + 1), ww, ww, color, oo);
      else this.beam(T(i), B(i + 1), ww, ww, color, oo);
    }
    return this;
  }

  /**
   * Cable hanging between two points with `sag` at mid-span. Returns its points (use with hangers()
   * or light()). o: { r = 0.2, n = 16 segments, sides = 3, emissive, shade }
   */
  cable(p0, p1, sag, color, o = {}) {
    const pts = cablePoints(p0, p1, sag, o.n ?? 16);
    for (let i = 0; i < pts.length - 1; i++) {
      this.tube(pts[i], pts[i + 1], o.r ?? 0.2, color, { n: o.sides ?? 3, emissive: o.emissive, shade: o.shade });
    }
    return pts;
  }

  /**
   * Vertical hangers from each point down (or up) to yEnd: number or fn(x, z) -> y.
   * o: { r = 0.08, sides = 3, skipEnds = 1, minLength = 0.5 }
   */
  hangers(points, yEnd, color, o = {}) {
    const skip = o.skipEnds ?? 1;
    for (let i = skip; i < points.length - skip; i++) {
      const p = points[i];
      const y = typeof yEnd === 'function' ? yEnd(p[0], p[2]) : yEnd;
      if (Math.abs(p[1] - y) < (o.minLength ?? 0.5)) continue;
      this.tube([p[0], y, p[2]], p, o.r ?? 0.08, color, { n: o.sides ?? 3 });
    }
    return this;
  }

  /** Post-and-rail railing along a polyline [[x,y,z],...]. o: { post = 2.5 (spacing), rails = 2, size = 0.07 } */
  railing(pts, h, color, o = {}) {
    const size = o.size ?? 0.07;
    const rails = o.rails ?? 2;
    const spacing = o.post ?? 2.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let r = 0; r < rails; r++) {
        const yy = h * (1 - r / rails);
        this.beam([a[0], a[1] + yy, a[2]], [b[0], b[1] + yy, b[2]], size, size, color);
      }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const count = Math.max(1, Math.round(len / spacing));
      for (let k = 0; k <= count; k++) {
        if (k === count && i < pts.length - 2) continue; // shared with the next span
        const p = lerp3(a, b, k / count);
        this.box(p[0], p[1], p[2], size * 1.4, h, size * 1.4, color, { top: false });
      }
    }
    return this;
  }

  /**
   * Pole / mast standing on y with optional guy stays.
   * o: { r1 (top radius), n = 5, stays = 0, stayDist (ground radius, default 0.4 h), stayHeight (default 0.9 h),
   *      stayColor, stayR = 0.03 }
   */
  mast(x, y, z, h, r, color, o = {}) {
    this.cylinder(x, y, z, r, o.r1 ?? r * 0.6, h, color, { n: o.n ?? 5 });
    const stays = o.stays ?? 0;
    for (let i = 0; i < stays; i++) {
      const a = (i / stays) * Math.PI * 2 + (o.phase ?? 0);
      const dist = o.stayDist ?? h * 0.4;
      this.tube([x + Math.cos(a) * dist, y, z + Math.sin(a) * dist], [x, y + (o.stayHeight ?? h * 0.9), z], o.stayR ?? 0.03, o.stayColor ?? color, { n: 3 });
    }
    return this;
  }

  /**
   * Window grid on a vertical wall, drawn by the shader: 2 triangles for any number of windows.
   * a, b: [x, z] wall ends as seen from outside (a on the LEFT, b on the right). The panel sits
   * o.offset (default 0.06 m) in front of the wall, so put it on top of a box/prism face.
   * color = frame / wall colour between the panes.
   * o: { cols, rows, style: 'punched' | 'ribbon' | 'curtain', lit = 0.35 (fraction lit at night),
   *      night: colour of lit panes, offset, seed }
   */
  windowWall(a, b, y0, y1, color, o = {}) {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const off = o.offset ?? 0.06;
    const cols = o.cols ?? Math.max(1, Math.round(len / 3));
    const rows = o.rows ?? Math.max(1, Math.round((y1 - y0) / 3.3));
    const s = (o.seed ?? 0) * 17;
    const A = [a[0] + nx * off, y0, a[1] + nz * off];
    const B = [b[0] + nx * off, y0, b[1] + nz * off];
    const C = [b[0] + nx * off, y1, b[1] + nz * off];
    const D = [a[0] + nx * off, y1, a[1] + nz * off];
    return this.quad(A, B, C, D, color, {
      out: [nx, 0, nz],
      uv: [[s, 0], [s + cols, 0], [s + cols, rows], [s, rows]],
      win: { style: o.style ?? 'punched', lit: o.lit ?? 0.35 },
      emissive: o.night ?? WARM_WINDOW,
      shade: o.shade,
    });
  }

  /**
   * windowWall on every wall of a footprint polygon [[x,z],...] (any winding).
   * o: windowWall options + { bay = 3.2 (m per window column), minLen = 3 (skip shorter walls), rows }
   */
  windowRing(poly, y0, y1, color, o = {}) {
    const ccw = signedAreaXZ(poly) < 0; // counter-clockwise seen from above
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % n];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < (o.minLen ?? 3)) continue;
      const cols = Math.max(1, Math.round(len / (o.bay ?? 3.2)));
      this.windowWall(ccw ? p : q, ccw ? q : p, y0, y1, color, { ...o, cols, seed: (o.seed ?? 0) + i });
    }
    return this;
  }

  /**
   * Slab / girder / parapet that follows a polyline [[x,y,z],...]: cross-section is the rectangle
   * t0..t1 (metres to the RIGHT of the direction of travel; negative = left) by y0..y1 (relative to
   * each point's y). Mitred joints. o: { faces = 'tblr' (top, bottom, left, right), caps, emissive, shade }
   * Use it for bridge sidewalks, edge girders, kerbs, walls along a road.
   */
  strip(pts, t0, t1, y0, y1, color, o = {}) {
    const n = pts.length;
    if (n < 2) return this;
    const faces = o.faces ?? 'tblr';
    const right = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const c = pts[Math.min(n - 1, i + 1)];
      const dx = c[0] - a[0];
      const dz = c[2] - a[2];
      const l = Math.hypot(dx, dz) || 1;
      right.push([-dz / l, dx / l]);
    }
    const P = (i, t, y) => [pts[i][0] + right[i][0] * t, pts[i][1] + y, pts[i][2] + right[i][1] * t];
    const f = (out) => ({ out, emissive: o.emissive, shade: o.shade });
    for (let i = 0; i < n - 1; i++) {
      const j = i + 1;
      const r = [right[i][0], 0, right[i][1]];
      if (faces.includes('t')) this.quad(P(i, t0, y1), P(i, t1, y1), P(j, t1, y1), P(j, t0, y1), o.top ?? color, f([0, 1, 0]));
      if (faces.includes('b')) this.quad(P(i, t0, y0), P(i, t1, y0), P(j, t1, y0), P(j, t0, y0), color, f([0, -1, 0]));
      if (faces.includes('l')) this.quad(P(i, t0, y0), P(i, t0, y1), P(j, t0, y1), P(j, t0, y0), color, f(mul(r, -1)));
      if (faces.includes('r')) this.quad(P(i, t1, y0), P(i, t1, y1), P(j, t1, y1), P(j, t1, y0), color, f(r));
    }
    if (o.caps) {
      const d0 = norm(sub(pts[0], pts[1]));
      const d1 = norm(sub(pts[n - 1], pts[n - 2]));
      this.quad(P(0, t0, y0), P(0, t1, y0), P(0, t1, y1), P(0, t0, y1), color, f(d0));
      this.quad(P(n - 1, t0, y0), P(n - 1, t1, y0), P(n - 1, t1, y1), P(n - 1, t0, y1), color, f(d1));
    }
    return this;
  }

  // ---- sprites -----------------------------------------------------------------------------
  /**
   * Glow sprite (additive). o: { kind: 'night' (default, on when dark) | 'always' | 'blink', period, phase }.
   * size is the diameter of the halo in metres (2-4 x the lamp it belongs to).
   */
  light(x, y, z, color, size = 1.5, o = {}) {
    const p = this._pt([x, y, z], [0, 0, 0]);
    this.sprites.push({ x: p[0], y: p[1], z: p[2], color, size, kind: o.kind ?? 'night', phase: o.phase ?? 0, period: o.period ?? (o.kind === 'blink' ? 1.6 : 0) });
    return this;
  }
  /** Looping steam / smoke puff rising from a point. o: { period = 2.5 s, phase } */
  puff(x, y, z, color = 0xffffff, size = 1, o = {}) {
    const p = this._pt([x, y, z], [0, 0, 0]);
    this.sprites.push({ x: p[0], y: p[1], z: p[2], color, size, kind: 'puff', phase: o.phase ?? 0, period: o.period ?? 2.5 });
    return this;
  }

  // ---- finishing ---------------------------------------------------------------------------
  /**
   * Bake ambient occlusion into the vertex colours: walls darken towards the ground, undersides
   * are darker. o: { ground = 0 (y of the ground), height = 6 (m over which walls recover),
   * base = 0.62 (wall brightness at the ground), under = 0.7 (downward faces) }
   * Call once after all geometry is added (geometry added with builder.ao = false is skipped).
   */
  bakeAO(o = {}) {
    const g = o.ground ?? 0;
    const hgt = o.height ?? 6;
    const base = o.base ?? 0.62;
    const under = o.under ?? 0.7;
    const { p, n, c, aoFlag } = this;
    for (let i = 0, v = 0; i < p.length; i += 3, v++) {
      if (!aoFlag[v]) continue;
      const ny = n[i + 1];
      let k = 1;
      if (ny < -0.3) k *= under;
      if (ny < 0.7) {
        const t = Math.min(1, Math.max(0, (p[i + 1] - g) / hgt));
        k *= base + (1 - base) * t * (2 - t);
      }
      c[i] *= k;
      c[i + 1] *= k;
      c[i + 2] *= k;
    }
    return this;
  }

  /** Merged BufferGeometry (non-indexed; attributes position, normal, color, emissive, tex). */
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    geo.setAttribute('emissive', new THREE.BufferAttribute(new Float32Array(this.e), 3));
    geo.setAttribute('tex', new THREE.BufferAttribute(new Float32Array(this.t), 4));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }

  /**
   * Finished model: a Group with one Mesh ("body") and, if light()/puff() were used, one Points
   * batch ("sprites"). Static (matrixAutoUpdate = false): the landmark system places the group.
   */
  toObject(name = 'landmark') {
    const group = new THREE.Group();
    group.name = name;
    if (this.p.length) {
      const mesh = new THREE.Mesh(this.build(), landmarkMaterial());
      mesh.name = 'body';
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    const pts = makeSprites(this.sprites);
    if (pts) group.add(pts);
    group.userData.triangles = this.triangles;
    group.userData.sprites = this.sprites.length;
    return group;
  }
}

// ---------------------------------------------------------------------------------------------
// colliders (wall segments in local metres; the landmark system moves them into the world)
// ---------------------------------------------------------------------------------------------
/** Four walls of a box centred on (cx, cz). rotY like Builder.box. */
export function boxCollider(cx, cz, w, d, y0, y1, rotY = 0) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const P = (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
  const ring = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)];
  return polyCollider(ring, y0, y1);
}
/** Walls along a closed polygon [[x,z],...]. */
export function polyCollider(poly, y0, y1) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    out.push({ x1: a[0], z1: a[1], x2: b[0], z2: b[1], y0, y1 });
  }
  return out;
}
/** n-sided approximation of a round obstacle. */
export function circleCollider(cx, cz, r, y0, y1, n = 8) {
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return polyCollider(ring, y0, y1);
}

// ---------------------------------------------------------------------------------------------
// bridges: the deck drawn by the roads system, as a local polyline
// ---------------------------------------------------------------------------------------------
const DECK_BIN = 8; // metres between deck stations

/**
 * Centreline of a bridge deck in the model's local frame (whatever `yaw` the module exports; with
 * `export const yaw = 'data'` the axis is local -Z, so a station s sits at z = -s and x is the
 * sideways offset of the real deck from the straight axis).
 * Reads the loaded road edges flagged `bridge` (game.world.roads.edges, ARCHITECTURE 3.3) that lie in
 * a corridor along the landmark axis (landmark.yaw through its origin) and, when o.names is given,
 * whose name contains one of them. Falls back to a straight deck from the landmark data.
 * o: { names: ['lions gate'], length (default landmark.footprint[0]), corridor = 45 (m each side),
 *      fallbackY: fn(s) -> local deck height at station s (s = metres along the axis from the origin),
 *      fallbackWidth = 12 }
 * Returns { source: 'roads' | 'fallback', coverage 0..1, width (carriageway, m), pts: [[x,y,z],...]
 *   local (ordered along +axis), s: [...stations], at(s) -> {x,y,z,tx,tz}, yAt(s) }.
 */
export function bridgeDeck(ctx, o = {}) {
  const lm = ctx.landmark;
  const L = o.length ?? lm.footprint?.[0] ?? 500;
  const ax = Math.sin(lm.yaw);
  const az = -Math.cos(lm.yaw);
  const corridor = o.corridor ?? 45;
  const names = (o.names || []).map((s) => s.toLowerCase());
  const nb = Math.ceil(L / DECK_BIN) + 1;
  const sumT = new Float64Array(nb);
  const sumY = new Float64Array(nb);
  const cnt = new Uint32Array(nb);
  let width = 0;
  const edges = ctx.roads && ctx.roads.edges;
  if (edges && edges.size) {
    for (const e of edges.values()) {
      if (!(e.flags & BRIDGE_FLAG) || !e.pts) continue;
      const nm = (e.name || '').toLowerCase();
      if (names.length && nm && !names.some((s) => nm.includes(s))) continue;
      const p = e.pts;
      let used = false;
      for (let i = 0; i + 5 < p.length; i += 3) {
        const seg = Math.hypot(p[i + 3] - p[i], p[i + 5] - p[i + 2]);
        const steps = Math.max(1, Math.ceil(seg / (DECK_BIN / 2)));
        for (let k = 0; k <= steps; k++) {
          const f = k / steps;
          const dx = p[i] + (p[i + 3] - p[i]) * f - lm.x;
          const dz = p[i + 2] + (p[i + 5] - p[i + 2]) * f - lm.z;
          const s = dx * ax + dz * az;
          const t = -dx * az + dz * ax;
          if (Math.abs(s) > L / 2 || Math.abs(t) > corridor) continue;
          const b = Math.round((s + L / 2) / DECK_BIN);
          sumT[b] += t;
          sumY[b] += p[i + 1] + (p[i + 4] - p[i + 1]) * f;
          cnt[b]++;
          used = true;
        }
      }
      if (used) width = Math.max(width, e.width || 0);
    }
  }
  let filled = 0;
  for (let b = 0; b < nb; b++) if (cnt[b]) filled++;
  const coverage = filled / nb;
  const pts = [];
  const st = [];
  let source = 'fallback';
  if (coverage > 0.6) {
    source = 'roads';
    for (let b = 0; b < nb; b++) {
      if (!cnt[b]) continue;
      const s = b * DECK_BIN - L / 2;
      const t = sumT[b] / cnt[b];
      st.push(s);
      const l = ctx.toLocal(lm.x + ax * s - az * t, lm.z + az * s + ax * t);
      pts.push([l[0], sumY[b] / cnt[b] - ctx.groundY, l[1]]);
    }
  } else {
    const fy = o.fallbackY || (() => 0);
    for (let b = 0; b < nb; b++) {
      const s = b * DECK_BIN - L / 2;
      st.push(s);
      const l = ctx.toLocal(lm.x + ax * s, lm.z + az * s);
      pts.push([l[0], fy(s), l[1]]);
    }
    width = o.fallbackWidth ?? 12;
  }
  const at = (s) => {
    let i = 0;
    while (i < st.length - 2 && st[i + 1] < s) i++;
    const f = Math.min(1, Math.max(0, (s - st[i]) / (st[i + 1] - st[i] || 1)));
    const p = lerp3(pts[i], pts[i + 1], f);
    const hl = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]) || 1;
    return { x: p[0], y: p[1], z: p[2], tx: (pts[i + 1][0] - pts[i][0]) / hl, tz: (pts[i + 1][2] - pts[i][2]) / hl };
  };
  const o0 = ctx.toLocal(lm.x, lm.z);
  const o1 = ctx.toLocal(lm.x + ax, lm.z + az);
  return { source, coverage, width: width || (o.fallbackWidth ?? 12), pts, s: st, at, yAt: (s) => at(s).y, length: L, axis: [o1[0] - o0[0], o1[1] - o0[1]] };
}
