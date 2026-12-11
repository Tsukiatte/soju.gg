// Visuals of the race items: procedural low-poly models (flat shaded, vertex coloured, no textures)
// and the instanced view that draws the state kept by ./items.js. Everything is an InstancedMesh:
// item boxes + boost pads cost 4 draw calls in total, every active item kind one more while it is
// in use. Lighting and fog come from src/render/shaderlib.js (vertex lighting, shared height fog).
//
// Public surface:
//   createItemView(game, S) -> { sync(dt), burst(kind, x, y, z, opts), stats(), dispose(), group }
//       S is the state object of items.js (boxes, pads, ents, now, version). sync() is immediate
//       mode: it rewrites the instance buffers of whatever changed this frame.
//   MODELS: { crate, shadow, padDecal, padArch, gull, cone, cup, umbrella, cloud, rain, puddle,
//             ring, bolt, express, spark }  builders returning { position, normal, color, aFx, tris }
//       typed arrays (pure: usable from Node / the export tools). color is RGBA linear, aFx = (glow, flex, wave).
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';
import { T } from './itemDefs.js';

const TAU = Math.PI * 2;
const srgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// ----------------------------------------------------------------------------- geometry builder
class Geo {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.f = [];
  }
  /** Flat-shaded triangle. col = [r,g,b] or [r,g,b,a] (or one per corner), fx = [glow, flex, wave] (or one per corner). */
  tri(a, b, c, col, fx = FX0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const k = Array.isArray(col[0]) ? col[i] : col;
      const e = Array.isArray(fx[0]) ? fx[i] : fx;
      this.p.push(pts[i][0], pts[i][1], pts[i][2]);
      this.n.push(nx, ny, nz);
      this.c.push(k[0], k[1], k[2], k[3] ?? 1);
      this.f.push(e[0] || 0, e[1] || 0, e[2] || 0);
    }
    return this;
  }
  quad(a, b, c, d, col, fx = FX0) {
    const many = Array.isArray(col[0]);
    const manyF = Array.isArray(fx[0]);
    this.tri(a, b, c, many ? [col[0], col[1], col[2]] : col, manyF ? [fx[0], fx[1], fx[2]] : fx);
    this.tri(a, c, d, many ? [col[0], col[2], col[3]] : col, manyF ? [fx[0], fx[2], fx[3]] : fx);
    return this;
  }
  box(cx, cy, cz, sx, sy, sz, col, fx = FX0, colTop = col) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, fx);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, fx);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, fx);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, fx);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], colTop, fx);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, fx);
    return this;
  }
  /** Surface of revolution around Y. profile: [[radius, y], ...] bottom to top; colAt(ring, side) -> colour. */
  lathe(profile, sides, colAt, o = {}) {
    const ox = o.x || 0, oy = o.y || 0, oz = o.z || 0;
    const fx = o.fx || FX0;
    const ph = o.phase || 0;
    const pt = (r, y, k) => [ox + Math.cos((k / sides) * TAU + ph) * r, oy + y, oz + Math.sin((k / sides) * TAU + ph) * r];
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i];
      const [r1, y1] = profile[i + 1];
      for (let k = 0; k < sides; k++) {
        const col = colAt(i, k);
        const a = pt(r0, y0, k), b = pt(r0, y0, k + 1), c = pt(r1, y1, k + 1), d = pt(r1, y1, k);
        // (a, d, c, b) faces away from the axis
        if (r0 < 1e-5) this.tri(a, d, c, col, fx);
        else if (r1 < 1e-5) this.tri(a, d, b, col, fx);
        else this.quad(a, d, c, b, col, fx);
        if (o.double) {
          if (r0 < 1e-5) this.tri(a, c, d, col, fx);
          else if (r1 < 1e-5) this.tri(a, b, d, col, fx);
          else this.quad(a, b, c, d, col, fx);
        }
      }
    }
    return this;
  }
  /** Flat fan in the plane given by origin o and axes u, v (2D outline points), around a 2D centre. */
  fan(outline, centre, o, u, v, col, fx = FX0, colCentre = col) {
    const P = (q) => [o[0] + u[0] * q[0] + v[0] * q[1], o[1] + u[1] * q[0] + v[1] * q[1], o[2] + u[2] * q[0] + v[2] * q[1]];
    const c = P(centre);
    for (let i = 0; i < outline.length; i++) {
      this.tri(c, P(outline[i]), P(outline[(i + 1) % outline.length]), [colCentre, col, col], fx);
    }
    return this;
  }
  get tris() {
    return this.p.length / 9;
  }
  arrays() {
    return {
      position: new Float32Array(this.p), normal: new Float32Array(this.n), color: new Float32Array(this.c),
      aFx: new Float32Array(this.f), tris: this.tris,
    };
  }
}
const FX0 = [0, 0, 0];
const GLOW = [1, 0, 0];

// The emblem on every item crate: a stylised maple leaf (right half, mirrored), unit size.
const LEAF_HALF = [
  [0.035, -0.5], [0.035, -0.28], [0.26, -0.33], [0.21, -0.2], [0.47, -0.03], [0.36, 0.03],
  [0.44, 0.2], [0.25, 0.16], [0.13, 0.13], [0.19, 0.34], [0.1, 0.3], [0, 0.5],
];
const LEAF = LEAF_HALF.concat(LEAF_HALF.slice(0, -1).reverse().map(([x, y]) => [-x, y]));

// ------------------------------------------------------------------------------------- models
function crate() {
  const g = new Geo();
  const H = 0.58; // half size
  const B = 0.1; // frame width
  const frame = srgb(0xffc400);
  const panel = srgb(0x0e6f86);
  const panelTop = srgb(0x1b93ab);
  const leaf = srgb(0xfff4c2);
  // each face: frame ring + recessed panel (+ leaf on the four sides and the top)
  const faces = [
    { o: [0, 0, H], u: [1, 0, 0], v: [0, 1, 0], leaf: true },
    { o: [0, 0, -H], u: [-1, 0, 0], v: [0, 1, 0], leaf: true },
    { o: [H, 0, 0], u: [0, 0, -1], v: [0, 1, 0], leaf: true },
    { o: [-H, 0, 0], u: [0, 0, 1], v: [0, 1, 0], leaf: true },
    { o: [0, H, 0], u: [1, 0, 0], v: [0, 0, -1], leaf: true, top: true },
    { o: [0, -H, 0], u: [1, 0, 0], v: [0, 0, 1], leaf: false },
  ];
  for (const f of faces) {
    const n = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2], f.u[0] * f.v[1] - f.u[1] * f.v[0]];
    const P = (a, b, d = 0) => [f.o[0] + f.u[0] * a + f.v[0] * b + n[0] * d, f.o[1] + f.u[1] * a + f.v[1] * b + n[1] * d, f.o[2] + f.u[2] * a + f.v[2] * b + n[2] * d];
    const I = H - B;
    const outer = [[-H, -H], [H, -H], [H, H], [-H, H]];
    const inner = [[-I, -I], [I, -I], [I, I], [-I, I]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      g.quad(P(...outer[i]), P(...outer[j]), P(...inner[j], -0.03), P(...inner[i], -0.03), frame, [0.55, 0, 0]);
    }
    g.quad(P(-I, -I, -0.03), P(I, -I, -0.03), P(I, I, -0.03), P(-I, I, -0.03), f.top ? panelTop : panel, [0.18, 0, 0]);
    if (f.leaf) g.fan(LEAF.map(([x, y]) => [x * 0.78, y * 0.78]), [0, -0.04], P(0, 0, 0.012), f.u, f.v, leaf, GLOW);
  }
  return g;
}

function disc(radius, sides, centre, rim, y = 0) {
  const g = new Geo();
  const out = [];
  for (let k = 0; k < sides; k++) out.push([Math.cos((k / sides) * TAU) * radius, -Math.sin((k / sides) * TAU) * radius]);
  g.fan(out, [0, 0], [0, y, 0], [1, 0, 0], [0, 0, 1], rim, FX0, centre);
  return g;
}
const shadow = () => disc(1, 12, [0, 0, 0, 0.5], [0, 0, 0, 0]);

function padDecal() {
  const g = new Geo();
  const w = T.PAD_WIDTH / 2;
  const l = T.PAD_LENGTH / 2;
  const base = [...srgb(0x0b1020), 0.86];
  const edge = [...srgb(0xffc400), 1];
  const flat = (x0, z0, x1, z1, col, y, fx) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col, fx);
  flat(-w, -l, w, l, base, 0);
  flat(-w, -l, -w + 0.16, l, edge, 0.004, [0, 0, 0]);
  flat(w - 0.16, -l, w, l, edge, 0.004, [0, 0, 0]);
  // four chevrons pointing forward (-Z); the wave coordinate makes them light up in sequence
  const cw = w - 0.5;
  for (let i = 0; i < 4; i++) {
    const z = l - 1.15 - i * 1.25;
    const col = [...srgb(i % 2 ? 0x8ff6ff : 0x37e3f5), 1];
    const fx = [0, 0, i * 1.5 + 1];
    const y = 0.008;
    g.quad([-cw, y, z + 0.55], [-cw, y, z + 1.05], [0, y, z + 0.05], [0, y, z - 0.45], col, fx);
    g.quad([cw, y, z + 1.05], [cw, y, z + 0.55], [0, y, z - 0.45], [0, y, z + 0.05], col, fx);
  }
  return g;
}

function padArch() {
  const g = new Geo();
  const rx = T.PAD_WIDTH / 2 + 0.35;
  const ry = 2.5;
  const n = 14;
  const hot = [...srgb(0x7ff3ff), 0.75];
  const cold = [...srgb(0x2f9bff), 0];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    const p = (a, z) => [Math.cos(a) * rx, Math.sin(a) * ry, z];
    // a band that fades towards the direction of travel, and a thin bright rim
    g.quad(p(a0, 0.1), p(a1, 0.1), p(a1, -2.2), p(a0, -2.2), [hot, hot, cold, cold], [[0, 0, 0], [0, 0, 0], [0, 0, 3], [0, 0, 3]]);
    g.quad(p(a0, 0.28), p(a1, 0.28), p(a1, 0.1), p(a0, 0.1), [...srgb(0xffffff), 0.9]);
  }
  return g;
}

function gull() {
  const g = new Geo();
  const white = srgb(0xf4f6f8);
  const grey = srgb(0xaab6c4);
  const dark = srgb(0x2a3038);
  const beak = srgb(0xffb400);
  // body: a spindle along Z (nose at -Z)
  const rings = [[-0.62, 0.0, 0.0, 0.03], [-0.42, 0.13, 0.12, 0.05], [-0.05, 0.2, 0.17, 0], [0.4, 0.12, 0.1, 0.02], [0.72, 0.0, 0.0, 0.06]];
  const sides = 6;
  const rp = (r, k) => [Math.cos((k / sides) * TAU) * r[1], r[3] + Math.sin((k / sides) * TAU) * r[2], r[0]];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const a = rp(rings[i], k), b = rp(rings[i], k + 1), c = rp(rings[i + 1], k + 1), d = rp(rings[i + 1], k);
      const col = i === 0 ? white : k >= 0 && k < 3 ? (i === 3 ? grey : white) : white;
      if (rings[i][1] < 1e-5) g.tri(a, c, d, col);
      else if (rings[i + 1][1] < 1e-5) g.tri(a, b, d, col);
      else g.quad(a, b, c, d, col);
    }
  }
  // beak + tail
  g.tri([0, 0.05, -0.6], [0.05, 0.0, -0.6], [0, 0.0, -0.86], beak, GLOW);
  g.tri([0, 0.05, -0.6], [0, 0.0, -0.86], [-0.05, 0.0, -0.6], beak, GLOW);
  g.tri([-0.2, 0.05, 0.62], [0.2, 0.05, 0.62], [0, 0.05, 1.0], grey);
  g.tri([0.2, 0.05, 0.62], [-0.2, 0.05, 0.62], [0, 0.05, 1.0], grey);
  // wings: two panels per side, flex weight grows towards the tip (flapped in the vertex shader)
  for (const s of [-1, 1]) {
    const root0 = [0.12 * s, 0.1, -0.28], root1 = [0.12 * s, 0.1, 0.22];
    const mid0 = [0.78 * s, 0.14, -0.34], mid1 = [0.78 * s, 0.14, 0.14];
    const tip0 = [1.45 * s, 0.1, -0.12], tip1 = [1.3 * s, 0.1, 0.16];
    const f0 = [0, 0, 0], f1 = [0, 0.5, 0], f2 = [0, 1, 0];
    const top = (a, b, c, d, col, fa, fb, fc, fd) => (s > 0 ? g.quad(a, b, c, d, col, [fa, fb, fc, fd]) : g.quad(a, d, c, b, col, [fa, fd, fc, fb]));
    top(root0, root1, mid1, mid0, grey, f0, f0, f1, f1);
    top(mid0, mid1, tip1, tip0, [grey, grey, dark, dark], f1, f1, f2, f2);
    // undersides
    top(root1, root0, mid0, mid1, white, f0, f0, f1, f1);
    top(mid1, mid0, tip0, tip1, [white, white, dark, dark], f1, f1, f2, f2);
  }
  return g;
}

function cone() {
  const g = new Geo();
  const orange = srgb(0xff6a13);
  const white = srgb(0xf7f7f2);
  const base = srgb(0xd9520a);
  g.box(0, 0.035, 0, 0.62, 0.07, 0.62, base);
  const prof = [[0.24, 0.07], [0.19, 0.3], [0.155, 0.46], [0.125, 0.58], [0.1, 0.7], [0.055, 0.9], [0, 0.93]];
  const bands = [orange, white, orange, white, orange, orange];
  g.lathe(prof, 8, (i) => bands[i]);
  return g;
}

function cup() {
  const g = new Geo();
  const paper = srgb(0xf4efe4);
  const sleeve = srgb(0xa8502a);
  const lid = srgb(0xffffff);
  g.lathe([[0, 0], [0.105, 0], [0.12, 0.1], [0.14, 0.25], [0.15, 0.34], [0.165, 0.345], [0.165, 0.39], [0.12, 0.42], [0, 0.42]], 8,
    (i) => (i === 2 ? sleeve : i >= 4 ? lid : paper), { y: -0.2 });
  return g;
}

function umbrella() {
  const g = new Geo();
  const a = srgb(0xffc400);
  const b = srgb(0x1c64d8);
  const metal = srgb(0xc9d3dc);
  const prof = [[1.18, 0.0], [0.98, 0.3], [0.58, 0.52], [0, 0.64]];
  g.lathe(prof, 8, (i, k) => (k % 2 ? a : b), { double: true });
  // scalloped rim hint: small darker triangles hanging from every second panel edge are left out on purpose (silhouette stays clean)
  g.lathe([[0.03, -1.0], [0.03, 0.7], [0, 0.78]], 4, () => metal);
  g.lathe([[0, -1.12], [0.07, -1.08], [0.07, -0.96], [0, -0.92]], 4, () => srgb(0x2a3038));
  return g;
}

function blob(g, x, y, z, r, top, bottom, squash = 0.75) {
  const prof = [[0, -r * squash * 0.8], [r * 0.82, -r * squash * 0.42], [r, r * squash * 0.1], [r * 0.62, r * squash * 0.72], [0, r * squash]];
  g.lathe(prof, 6, (i) => (i >= 2 ? top : bottom), { x, y, z, phase: x * 1.7 + z });
}
function cloud() {
  const g = new Geo();
  const top = srgb(0x7d8aa3);
  const bottom = srgb(0x3d465a);
  blob(g, 0, 0, 0, 1.15, top, bottom);
  blob(g, -1.05, -0.1, 0.15, 0.85, top, bottom);
  blob(g, 1.0, -0.05, -0.1, 0.9, top, bottom);
  blob(g, 0.35, 0.1, 0.75, 0.75, top, bottom);
  blob(g, -0.4, 0.05, -0.7, 0.8, top, bottom);
  return g;
}
function rain() {
  const g = new Geo();
  const col = [...srgb(0xa9dcff), 0.75];
  const clear = [...srgb(0xa9dcff), 0];
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 22; i++) {
    const x = (r() - 0.5) * 3.2, z = (r() - 0.5) * 2.2, y = -0.5 - r() * 2.3, h = 0.45 + r() * 0.3, w = 0.03;
    const fx = [0, 0, r() * 12];
    const a = Math.floor(r() * 2) ? [1, 0] : [0, 1];
    g.quad([x - w * a[0], y - h, z - w * a[1] + 0.1], [x + w * a[0], y - h, z + w * a[1] + 0.1], [x + w * a[0], y, z + w * a[1]], [x - w * a[0], y, z - w * a[1]],
      [col, col, clear, clear], fx);
  }
  return g;
}

function puddle() {
  const g = new Geo();
  const deep = [...srgb(0x1f5f96), 0.78];
  const rim = [...srgb(0x2f8fd0), 0.0];
  const hi = [...srgb(0xbfe8ff), 0.42];
  const hi0 = [...srgb(0xbfe8ff), 0.0];
  const out = [];
  const wob = [1, 0.86, 0.97, 1.08, 0.9, 1.02, 0.84, 0.98, 1.1, 0.92, 1.0, 0.88, 1.05, 0.93];
  for (let k = 0; k < wob.length; k++) out.push([Math.cos((k / wob.length) * TAU) * wob[k], -Math.sin((k / wob.length) * TAU) * wob[k]]);
  // solid core + soft rim
  const core = out.map(([x, z]) => [x * 0.78, z * 0.78]);
  g.fan(core, [0, 0], [0, 0, 0], [1, 0, 0], [0, 0, 1], deep, [0, 0, 2], deep);
  for (let k = 0; k < out.length; k++) {
    const j = (k + 1) % out.length;
    g.quad([core[k][0], 0, core[k][1]], [out[k][0], 0, out[k][1]], [out[j][0], 0, out[j][1]], [core[j][0], 0, core[j][1]], [deep, rim, rim, deep]);
  }
  // sky glint
  const gl = [];
  for (let k = 0; k < 8; k++) gl.push([-0.22 + Math.cos((k / 8) * TAU) * 0.42, -0.12 - Math.sin((k / 8) * TAU) * 0.2]);
  g.fan(gl, [-0.22, -0.12], [0, 0.006, 0], [1, 0, 0], [0, 0, 1], hi0, [0, 0, 5], hi);
  return g;
}

function ring() {
  const g = new Geo();
  const n = 32;
  const hot = [...srgb(0xfff0b0), 0.95];
  const mid = [...srgb(0xffc45a), 0.5];
  const clear = [...srgb(0xffc45a), 0];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * TAU, a1 = ((k + 1) / n) * TAU;
    const p = (a, r, y) => [Math.cos(a) * r, y, -Math.sin(a) * r];
    g.quad(p(a0, 0.72, 0), p(a0, 1, 0), p(a1, 1, 0), p(a1, 0.72, 0), [clear, hot, hot, clear]);
    // a low wall of light on the front
    g.quad(p(a0, 1, 0), p(a0, 1, 0.09), p(a1, 1, 0.09), p(a1, 1, 0), [mid, clear, clear, mid]);
  }
  return g;
}

function bolt() {
  const g = new Geo();
  const col = [...srgb(0xfff6c0), 1];
  const pts = [[0, 4.3], [0.38, 3.4], [-0.12, 3.25], [0.3, 2.2], [-0.25, 2.05], [0.12, 0.9], [-0.1, 0.8], [0, 0.1]];
  const w = 0.11;
  for (const [ux, uz] of [[1, 0], [0, 1]]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [o0, y0] = pts[i], [o1, y1] = pts[i + 1];
      const a = [o0 * ux - w * ux, y0, o0 * uz - w * uz], b = [o0 * ux + w * ux, y0, o0 * uz + w * uz];
      const c = [o1 * ux + w * ux, y1, o1 * uz + w * uz], d = [o1 * ux - w * ux, y1, o1 * uz - w * uz];
      g.quad(a, b, c, d, col);
    }
  }
  return g;
}

function express() {
  const g = new Geo();
  const nose = [...srgb(0xbfe1ff), 0.7];
  const mid = [...srgb(0x2f7bff), 0.42];
  const clear = [...srgb(0x2f7bff), 0];
  const sides = 8;
  const rings = [[-3.6, 0.02, nose, 0], [-2.2, 0.95, mid, 2], [0.5, 1.3, mid, 5], [4.5, 1.45, clear, 9]];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const p = (r, kk) => [Math.cos((kk / sides) * TAU) * r[1], 0.75 + Math.sin((kk / sides) * TAU) * r[1] * 0.72, r[0]];
      const a = p(rings[i], k), b = p(rings[i], k + 1), c = p(rings[i + 1], k + 1), d = p(rings[i + 1], k);
      const c0 = rings[i][2], c1 = rings[i + 1][2];
      const f0 = [0, 0, rings[i][3]], f1 = [0, 0, rings[i + 1][3]];
      g.quad(a, b, c, d, [c0, c0, c1, c1], [f0, f0, f1, f1]);
    }
  }
  return g;
}

function spark() {
  const g = new Geo();
  const c = [1, 1, 1, 1];
  const e = [1, 1, 1, 0];
  g.quad([-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0], [e, e, e, e]);
  g.tri([-0.5, 0, 0], [0, -0.5, 0], [0, 0.5, 0], [e, e, e]);
  g.tri([0, -0.5, 0], [0.5, 0, 0], [0, 0.5, 0], [e, e, e]);
  // bright core
  g.quad([-0.2, 0, 0.001], [0, -0.2, 0.001], [0.2, 0, 0.001], [0, 0.2, 0.001], [c, c, c, c]);
  return g;
}

export const MODELS = {
  crate: () => crate().arrays(), shadow: () => shadow().arrays(), padDecal: () => padDecal().arrays(),
  padArch: () => padArch().arrays(), gull: () => gull().arrays(), cone: () => cone().arrays(), cup: () => cup().arrays(),
  umbrella: () => umbrella().arrays(), cloud: () => cloud().arrays(), rain: () => rain().arrays(),
  puddle: () => puddle().arrays(), ring: () => ring().arrays(), bolt: () => bolt().arrays(),
  express: () => express().arrays(), spark: () => spark().arrays(),
};

// ---------------------------------------------------------------------------------- materials
const LIT_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec4 color;
attribute vec3 aFx;      // glow, flex, wave
attribute vec4 iParam;   // phase 0..1, spin (rad/s), bob (m), flap amplitude (m)
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec3 p = position;
  p.y += aFx.y * sin(uTime * 17.0 + iParam.x * 6.2832) * iParam.w;
  float a = uTime * iParam.y;
  float ca = cos(a), sa = sin(a);
  vec3 q = vec3(p.x * ca + p.z * sa, p.y, -p.x * sa + p.z * ca);
  vec3 nn = vec3(normal.x * ca + normal.z * sa, normal.y, -normal.x * sa + normal.z * ca);
  q.y += sin(uTime * 2.4 + iParam.x * 6.2832) * iParam.z;
  vec4 lp = instanceMatrix * vec4(q, 1.0);
  vec3 wn = normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * nn));
  vColor = color.rgb * mix(vsLight(wn), vec3(1.3), aFx.x);
  vWorldPos = (modelMatrix * lp).xyz;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;
const LIT_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vColor, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;
const FX_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.decal}
attribute vec4 color;
attribute vec3 aFx;      // glow (unused), flex (unused), wave coordinate
attribute vec4 iTint;    // rgb multiplier, alpha multiplier
uniform vec2 uWave;      // amplitude, speed
varying vec4 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 lp = instanceMatrix * vec4(position, 1.0);
  float pulse = 1.0 + uWave.x * sin(uTime * uWave.y - aFx.z);
  vColor = vec4(color.rgb * iTint.rgb * pulse, color.a * iTint.a);
  vWorldPos = (modelMatrix * lp).xyz;
  vec4 mv = modelViewMatrix * lp;
  #ifdef FX_DECAL
    mv = vsDecalLift(mv, 0.03);   // flat on the road: depth bias as a world-space lift (shaderlib GLSL.decal)
  #endif
  gl_Position = projectionMatrix * mv;
}`;
const FX_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec4 vColor;
varying vec3 vWorldPos;
void main() {
  float f = vsFogFactor(vWorldPos, cameraPosition, uFogParams.x, uFogParams.y, uFogParams.z);
  #ifdef FX_ADDITIVE
    gl_FragColor = vec4(vColor.rgb * (1.0 - f), vColor.a);
  #else
    gl_FragColor = vec4(mix(vColor.rgb, uFogColor, f), vColor.a);
  #endif
  #include <colorspace_fragment>
}`;

function litMaterial(o = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms }, vertexShader: LIT_VS, fragmentShader: LIT_FS, side: o.side ?? THREE.FrontSide,
  });
}
function fxMaterial(o = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uWave: { value: new THREE.Vector2(o.waveAmp ?? 0, o.waveSpeed ?? 8) } },
    defines: { ...(o.additive ? { FX_ADDITIVE: 1 } : {}), ...(o.decal ? { FX_DECAL: 1 } : {}) },
    vertexShader: FX_VS, fragmentShader: FX_FS, transparent: true, depthWrite: false,
    side: o.side ?? THREE.DoubleSide, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  return m;
}

// --------------------------------------------------------------------------------------- view
const PARTICLE_CAP = 192;
const PARTICLE_DEFAULTS = {
  spark: { size: 0.16, life: 0.35, gravity: 9, color: 0xffd23a },
  star: { size: 0.3, life: 0.5, gravity: 2, color: 0xffffff },
  glow: { size: 1.5, life: 0.25, gravity: 0, color: 0xfff1b0 },
  flame: { size: 0.5, life: 0.22, gravity: -2, color: 0xffa040 },
  splash: { size: 0.3, life: 0.5, gravity: 9, color: 0x9fdcff },
  leaf: { size: 0.24, life: 0.8, gravity: 3, color: 0xffffff },
  steam: { size: 0.6, life: 0.7, gravity: -1.5, color: 0xdddddd },
  dust: { size: 0.5, life: 0.5, gravity: -0.5, color: 0x9a8f80 },
  debris: { size: 0.18, life: 0.6, gravity: 9, color: 0xff6a13 },
  confetti: { size: 0.2, life: 0.9, gravity: 4, color: 0xffc400 },
};

export function createItemView(game, S) {
  const group = new THREE.Group();
  group.name = 'raceItems';
  group.matrixAutoUpdate = false;
  game.scene.add(group);
  const origin = new THREE.Vector3();
  const layers = {};
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _c = new THREE.Color();
  let seenVersion = -1;
  let triCount = 0;

  function geometryOf(arr) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(arr.normal, 3));
    g.setAttribute('color', new THREE.BufferAttribute(arr.color, 4));
    g.setAttribute('aFx', new THREE.BufferAttribute(arr.aFx, 3));
    return g;
  }
  /** One InstancedMesh per model. kind 'lit' carries iParam, kind 'fx' carries iTint. */
  function layer(name, model, material, cap, order = 0) {
    const arr = MODELS[model]();
    const geo = geometryOf(arr);
    const extra = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    extra.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(material.userData.fx ? 'iTint' : 'iParam', extra);
    const mesh = new THREE.InstancedMesh(geo, material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = order;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = 'raceItems.' + name;
    group.add(mesh);
    const L = { name, mesh, extra, cap, n: 0, tris: arr.tris, material };
    layers[name] = L;
    return L;
  }
  const lit = litMaterial();
  const mk = (o) => {
    const m = fxMaterial(o);
    m.userData.fx = true;
    return m;
  };
  const matDecal = mk({ decal: true, waveAmp: 0.0 });
  const matPad = mk({ decal: true, waveAmp: 0.55, waveSpeed: 9 });
  const matArch = mk({ additive: true, waveAmp: 0.35, waveSpeed: 9 });
  const matGlow = mk({ additive: true });
  const matAura = mk({ additive: true, waveAmp: 0.5, waveSpeed: 22 });
  const matRain = mk({ waveAmp: 0.9, waveSpeed: 26 });
  const matPuddle = mk({ decal: true, waveAmp: 0.12, waveSpeed: 3 });

  layer('shadow', 'shadow', matDecal, 160, 1);
  layer('puddle', 'puddle', matPuddle, 16, 2);
  layer('ring', 'ring', matGlow, 6, 5);
  layer('gull', 'gull', lit, 8);
  layer('cone', 'cone', lit, 16);
  layer('cup', 'cup', lit, 8);
  layer('umbrella', 'umbrella', lit, 8);
  layer('cloud', 'cloud', lit, 8);
  layer('rain', 'rain', matRain, 8, 4);
  layer('bolt', 'bolt', matGlow, 8, 6);
  layer('express', 'express', matAura, 8, 6);
  layer('spark', 'spark', matGlow, PARTICLE_CAP, 7);
  let crateL = null;
  let padL = null;
  let archL = null;

  function begin(L) {
    L.n = 0;
  }
  /** Append an instance. e = (a, b, c, d) goes to iParam / iTint. */
  function put(L, x, y, z, yaw, sx, sy, sz, a, b, c, d, pitch = 0, roll = 0) {
    if (L.n >= L.cap) return;
    _e.set(pitch, -yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x - origin.x, y, z - origin.z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    _m.toArray(L.mesh.instanceMatrix.array, L.n * 16);
    const o = L.n * 4;
    const ex = L.extra.array;
    ex[o] = a;
    ex[o + 1] = b;
    ex[o + 2] = c;
    ex[o + 3] = d;
    L.n++;
  }
  function end(L) {
    L.mesh.count = L.n;
    L.mesh.visible = L.n > 0;
    if (L.n > 0 || L.dirty) {
      L.mesh.instanceMatrix.needsUpdate = true;
      L.extra.needsUpdate = true;
    }
    L.dirty = L.n > 0;
  }

  function rebuildStatic() {
    seenVersion = S.version;
    for (const L of [crateL, padL, archL]) {
      if (!L) continue;
      group.remove(L.mesh);
      L.mesh.geometry.dispose();
      delete layers[L.name];
    }
    crateL = padL = archL = null;
    if (S.boxes.length) {
      origin.set(S.boxes[0].x, 0, S.boxes[0].z);
      crateL = layer('crate', 'crate', lit, S.boxes.length);
    } else if (S.pads.length) origin.set(S.pads[0].x, 0, S.pads[0].z);
    else if (game.focus) origin.set(game.focus.x, 0, game.focus.z);
    group.position.copy(origin);
    group.updateMatrix();
    if (S.pads.length) {
      padL = layer('padDecal', 'padDecal', matPad, S.pads.length, 2);
      archL = layer('padArch', 'padArch', matArch, S.pads.length, 5);
      begin(padL);
      begin(archL);
      for (const p of S.pads) {
        put(padL, p.x, p.y + 0.035, p.z, p.yaw, 1, 1, 1, 1, 1, 1, 1, p.pitch);
        put(archL, p.x, p.y + 0.02, p.z, p.yaw, 1, 1, 1, 1, 1, 1, 1, p.pitch);
      }
      end(padL);
      end(archL);
    }
  }

  // fallback particles, only used while game.systems.fx is absent
  const parts = [];
  function burst(kind, x, y, z, o = {}) {
    const d = PARTICLE_DEFAULTS[kind] || PARTICLE_DEFAULTS.spark;
    const count = Math.min(o.count ?? 1, 24);
    const spread = o.spread ?? 1;
    for (let i = 0; i < count; i++) {
      if (parts.length >= PARTICLE_CAP) parts.shift();
      parts.push({
        x, y, z,
        vx: (o.vx || 0) + (Math.random() - 0.5) * spread, vy: (o.vy || 0) + Math.random() * spread * 0.6, vz: (o.vz || 0) + (Math.random() - 0.5) * spread,
        size: o.size ?? d.size, life: (o.life ?? d.life) * (0.7 + Math.random() * 0.6), age: 0, color: o.color ?? d.color, gravity: o.gravity ?? d.gravity,
      });
    }
  }

  function sync(dt) {
    if (seenVersion !== S.version) rebuildStatic();
    const now = S.now;

    // item boxes: spin + bob happen in the vertex shader, only pop / vanish touches the buffers
    const sh = layers.shadow;
    begin(sh);
    if (crateL) {
      begin(crateL);
      for (let i = 0; i < S.boxes.length; i++) {
        const b = S.boxes[i];
        let k = 0;
        if (b.alive) {
          const t = (now - b.bornAt) / T.BOX_POP;
          k = t >= 1 ? 1 : 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2); // ease-out-back
        }
        put(crateL, b.x, b.y + T.BOX_HOVER, b.z, b.yaw + 0.6, k, k, k, b.phase, 1.7, 0.1, 0);
        if (k > 0.05) put(sh, b.x, b.y + 0.05, b.z, 0, 0.8 * k, 1, 0.8 * k, 1, 1, 1, 0.8);
      }
      crateL.mesh.count = crateL.n;
      crateL.mesh.visible = crateL.n > 0;
      crateL.mesh.instanceMatrix.needsUpdate = true;
      crateL.extra.needsUpdate = true;
    }

    for (const name of ['puddle', 'ring', 'gull', 'cone', 'cup', 'umbrella', 'cloud', 'rain', 'bolt', 'express']) begin(layers[name]);
    for (let i = 0; i < S.ents.length; i++) {
      const e = S.ents[i];
      switch (e.type) {
        case 'gull': {
          const dive = e.state === 'dive' ? -0.55 : e.state === 'leave' ? 0.45 : 0;
          put(layers.gull, e.x, e.y, e.z, e.yaw, 1.35, 1.35, 1.35, (i * 0.37) % 1, 0, 0, e.state === 'dive' ? 0.12 : 0.42, dive, -(e.bank || 0));
          const gy = e.gy ?? e.y - T.GULL_HEIGHT;
          put(sh, e.x, gy + 0.05, e.z, 0, 0.9, 1, 0.9, 1, 1, 1, 0.5);
          break;
        }
        case 'puddle': {
          const fade = Math.min(1, (e.dieAt - now) / 0.8, e.age / 0.25);
          put(layers.puddle, e.x, e.y + 0.045, e.z, e.yaw, e.r * 1.15, 1, e.r * 1.15, 1, 1, 1, Math.max(0, fade));
          break;
        }
        case 'cone': {
          const s = 1.45;
          put(layers.cone, e.x, e.y, e.z, e.yaw + (e.rot || 0), s, s, s, 0, 0, 0, 0, e.state === 'rest' ? 0 : (e.rot || 0) * 0.8, e.tilt || 0);
          if (e.state === 'rest') put(sh, e.x, e.y + 0.05, e.z, 0, 0.75, 1, 0.75, 1, 1, 1, 0.75);
          break;
        }
        case 'cup':
          put(layers.cup, e.x, e.y, e.z, e.yaw, 1.7, 1.7, 1.7, 0, 0, 0, 0, e.rot, e.rot * 0.7);
          break;
        case 'umbrella': {
          const k = e.open;
          put(layers.umbrella, e.x, e.y + 2.75, e.z, 0, 1.5 * k, 0.5 + 0.7 * k, 1.5 * k, 0, 1.4, 0, 0);
          break;
        }
        case 'cloud': {
          const k = e.k;
          put(layers.cloud, e.x, e.y + 4.3, e.z, e.yaw, 1.25 * k, 1.1 * k, 1.25 * k, (i * 0.3) % 1, 0, 0.12, 0);
          put(layers.rain, e.x, e.y + 4.3, e.z, e.yaw, 1.2, 1.15, 1.2, 1, 1, 1, k);
          break;
        }
        case 'ring': {
          const t = Math.min(1, e.age / e.life);
          const r = e.radius * (1 - Math.pow(1 - t, 2.2));
          put(layers.ring, e.x, e.y, e.z, 0, r, 1 + 9 * (1 - t), r, 1, 1, 1, 1 - t * t);
          break;
        }
        case 'bolt': {
          const t = e.age / e.life;
          put(layers.bolt, e.x, e.y, e.z, e.yaw, 1, 1, 1, 1, 1, 1, t < 0.35 || (t > 0.5 && t < 0.8) ? 1 : 0.15);
          break;
        }
        case 'express':
          put(layers.express, e.x, e.y, e.z, e.yaw, 1, 1, 1, 1, 1, 1, e.k);
          break;
        default:
      }
    }
    for (const name of ['shadow', 'puddle', 'ring', 'gull', 'cone', 'cup', 'umbrella', 'cloud', 'rain', 'bolt', 'express']) end(layers[name]);

    // fallback particles (camera-facing quads)
    const sp = layers.spark;
    begin(sp);
    if (parts.length) {
      const cq = game.camera.quaternion;
      let w = 0;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.age += dt;
        if (p.age >= p.life) continue;
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        parts[w++] = p;
        if (sp.n >= sp.cap) continue;
        const k = 1 - p.age / p.life;
        _p.set(p.x - origin.x, p.y, p.z - origin.z);
        _s.setScalar(p.size * (0.6 + 0.4 * k));
        _m.compose(_p, cq, _s);
        _m.toArray(sp.mesh.instanceMatrix.array, sp.n * 16);
        _c.setHex(p.color);
        const o = sp.n * 4;
        sp.extra.array[o] = _c.r * 1.6;
        sp.extra.array[o + 1] = _c.g * 1.6;
        sp.extra.array[o + 2] = _c.b * 1.6;
        sp.extra.array[o + 3] = k;
        sp.n++;
      }
      parts.length = w;
    }
    end(sp);

    triCount = 0;
    for (const k in layers) triCount += layers[k].tris * layers[k].mesh.count;
  }

  return {
    group,
    layers,
    sync,
    burst,
    stats() {
      let draws = 0;
      for (const k in layers) if (layers[k].mesh.visible) draws++;
      return { drawCalls: draws, triangles: triCount, boxes: crateL ? crateL.n : 0, pads: padL ? padL.n : 0 };
    },
    dispose() {
      game.scene.remove(group);
      for (const k in layers) layers[k].mesh.geometry.dispose();
      for (const m of [lit, matDecal, matPad, matArch, matGlow, matAura, matRain, matPuddle]) m.dispose();
    },
  };
}
