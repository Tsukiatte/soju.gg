// Low-poly geometry for the free-roam activities (owner: activities). Pure builders, three only.
//
//   radarPostGeometry()   photo-radar post: pole 0..5.6 m, yellow camera housing facing +Z (lens), flash unit.
//                         Origin at the foot; the pole continues 3 m below 0 so it never floats on slopes.
//   umbrellaGeometry()    red-and-white 8-panel umbrella, canopy radius 1.2 m, origin at the canopy centre line.
//   glowDiscGeometry()    soft additive ground glow (radius 1), vertex colour fades to black at the rim.
//   ringBandGeometry()    vertical glowing band (radius 1, height 1): job markers, scaled per instance.
// All use flat normals + vertex colours (baked AO: darker towards the bottom) for worldMaterial / MeshBasicMaterial.
import * as THREE from 'three';

class Mesher {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.col = [];
  }
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const pts = [a, b, c];
    for (let i = 0; i < 3; i++) {
      const p = pts[i];
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(nx, ny, nz);
      const k = Array.isArray(col[0]) ? col[i] : col; // one colour, or one per corner
      this.col.push(k[0], k[1], k[2]);
    }
  }
  quad(a, b, c, d, col) {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  /** Axis-aligned box from (x0,y0,z0) to (x1,y1,z1); bottom faces darkened (`ao` = 0..1 darkening). */
  box(x0, y0, z0, x1, y1, z1, hex, ao = 0.25) {
    const c = rgb(hex);
    const lo = c.map((v) => v * (1 - ao));
    const P = (x, y, z) => [x, y, z];
    const side = (a, b, cc, d) => {
      // a, b bottom corners; cc, d top corners: vertical gradient = baked ambient occlusion
      this.tri(a, b, cc, [lo, lo, c]);
      this.tri(a, cc, d, [lo, c, c]);
    };
    side(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)); // +Z
    side(P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)); // -Z
    side(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)); // +X
    side(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)); // -X
    this.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), c); // top
    this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), lo); // bottom
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function rgb(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

const POLE = 0x8d949c;
const HOUSING = 0xf2b70f;
const HOUSING_DARK = 0x2a2f38;
const LENS = 0x10151f;
const FLASH = 0xe9eef5;
const STRIPE_RED = 0xd8332a;

export function radarPostGeometry() {
  const m = new Mesher();
  const r = 0.11;
  m.box(-r, -3, -r, r, 4.6, r, POLE, 0.45); // pole (3 m buried)
  m.box(-0.35, -0.05, -0.35, 0.35, 0.35, 0.35, 0x9aa0a6, 0.4); // concrete footing
  m.box(-r - 0.01, 1.2, -r - 0.01, r + 0.01, 1.55, r + 0.01, STRIPE_RED, 0.1); // reflective bands
  m.box(-r - 0.01, 1.9, -r - 0.01, r + 0.01, 2.25, r + 0.01, STRIPE_RED, 0.1);
  m.box(-0.34, 4.45, -0.5, 0.34, 5.25, 0.5, HOUSING, 0.3); // camera housing (lens on +Z)
  m.box(-0.38, 5.25, -0.56, 0.38, 5.33, 0.6, HOUSING_DARK, 0.1); // sun hood
  m.box(-0.2, 4.66, 0.5, 0.2, 5.04, 0.56, LENS, 0); // lens window
  m.box(-0.3, 5.33, -0.2, 0.3, 5.62, 0.25, FLASH, 0.2); // flash unit on top
  m.box(-0.22, 5.38, 0.25, 0.22, 5.56, 0.29, 0xfff6c8, 0); // flash window
  return m.geometry();
}

export function umbrellaGeometry() {
  const m = new Mesher();
  const N = 8, R = 1.2, H = 0.55, RIM = 0.16;
  const red = rgb(0xd92a2a), white = rgb(0xf4f1ea);
  const redLo = red.map((v) => v * 0.7), whiteLo = white.map((v) => v * 0.72);
  const top = [0, H, 0];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const p0 = [Math.sin(a0) * R, 0, Math.cos(a0) * R];
    const p1 = [Math.sin(a1) * R, 0, Math.cos(a1) * R];
    const q0 = [p0[0] * 0.92, -RIM, p0[2] * 0.92];
    const q1 = [p1[0] * 0.92, -RIM, p1[2] * 0.92];
    const c = i % 2 ? white : red, lo = i % 2 ? whiteLo : redLo;
    m.tri(top, p0, p1, c); // outer panel
    m.tri(top, p1, p0, lo); // inside (seen from below)
    m.quad(p0, q0, q1, p1, c); // scalloped drop edge
    m.quad(p0, p1, q1, q0, lo);
  }
  m.box(-0.035, -1.15, -0.035, 0.035, H + 0.18, 0.035, 0x3b3f47, 0.2); // shaft + tip
  m.box(-0.06, -1.3, -0.06, 0.06, -1.15, 0.24, 0x6b3a1f, 0.2); // J handle
  m.box(-0.06, -1.3, 0.18, 0.06, -1.05, 0.3, 0x6b3a1f, 0.2);
  return m.geometry();
}

export function glowDiscGeometry(seg = 20) {
  const pos = [0, 0, 0], col = [1, 1, 1], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pos.push(Math.sin(a), 0, Math.cos(a));
    col.push(0, 0, 0);
    if (i > 0) idx.push(0, i, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function ringBandGeometry(seg = 28) {
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const x = Math.sin(a), z = Math.cos(a);
    pos.push(x, 0, z, x, 0.25, z, x, 1, z);
    col.push(1, 1, 1, 0.75, 0.75, 0.75, 0, 0, 0);
    if (i < seg) {
      const b = i * 3, n = b + 3;
      idx.push(b, n, b + 1, n, n + 1, b + 1, b + 1, n + 1, b + 2, n + 1, n + 2, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
