// Procedural low-poly models for the ambient-life system: ships, boats, aircraft, people.
// Pure ES module (no DOM, no three): usable from the page, workers and the Node exporter.
//
// Every builder returns a Model:
//   { position: Float32Array(3n), normal: Int8Array(3n) (normalised), color: Uint8Array(4n) (LINEAR rgb,
//     a = emissive "lit at night" amount), part: Uint8Array(n) (animation part code, see PART),
//     index: Uint16Array, triangles, lights: [[x, y, z, kind, sizeMetres], ...], length, beam }
// Local frame (docs/ARCHITECTURE.md 1): forward = -Z, right = +X, up = +Y.
// Ships: waterline at y = 0. Aircraft: wheels / float bottoms at y = 0. People: feet at y = 0.
//
// Public surface: MODELS (name -> builder(variant)), buildModel(name, variant), PART, LIGHT.

export const PART = Object.freeze({ BODY: 0, GEAR: 1, PROP: 2 });
/** light kinds understood by src/world/life/lights.js */
export const LIGHT = Object.freeze({ WHITE: 0, WARM: 1, RED: 2, GREEN: 3, BEACON: 4, STROBE: 5, LANDING: 6 });
/** person part code = colour slot + 8 * limb */
export const PERSON = Object.freeze({
  SKIN: 0, HAIR: 1, SHIRT: 2, PANTS: 3, SHOES: 4, UMBRELLA: 5,
  LIMB_NONE: 0, LEG_L: 1, LEG_R: 2, ARM_L: 3, ARM_R: 4,
  HIP_Y: 0.92, SHOULDER_Y: 1.42,
});

const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const colCache = new Map();
function lin(hex) {
  let c = colCache.get(hex);
  if (!c) {
    c = [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
    colCache.set(hex, c);
  }
  return c;
}

/** Deterministic PRNG for model variation. */
function prng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class MeshBuilder {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.pt = [];
    this.i = [];
    this.part = 0;
    this.lights = [];
  }
  _v(q, nx, ny, nz, col, emis) {
    const k = this.p.length / 3;
    this.p.push(q[0], q[1], q[2]);
    this.n.push(nx, ny, nz);
    this.c.push(col[0], col[1], col[2], emis);
    this.pt.push(this.part);
    return k;
  }
  /** Flat quad a,b,c,d (any winding); it is flipped so its normal agrees with `out` when given. */
  quad(a, b, c, d, hex, out = null, emis = 0) {
    let ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    let vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-12) {
      ux = c[0] - a[0]; uy = c[1] - a[1]; uz = c[2] - a[2];
      vx = d[0] - a[0]; vy = d[1] - a[1]; vz = d[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) {
      const t = b; b = d; d = t;
      nx = -nx; ny = -ny; nz = -nz;
    }
    const col = lin(hex);
    const i0 = this._v(a, nx, ny, nz, col, emis);
    this._v(b, nx, ny, nz, col, emis);
    this._v(c, nx, ny, nz, col, emis);
    this._v(d, nx, ny, nz, col, emis);
    this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  /** Quad visible from both sides (sails, propeller blades). */
  quad2(a, b, c, d, hex, emis = 0) {
    this.quad(a, b, c, d, hex, null, emis);
    this.quad(d, c, b, a, hex, null, emis);
  }
  tri(a, b, c, hex, out = null, emis = 0) {
    this.quad(a, b, c, c, hex, out, emis); // degenerate quad: second triangle has zero area
    this.i.length -= 3;
  }
  tri2(a, b, c, hex) {
    this.tri(a, b, c, hex);
    this.tri(c, b, a, hex);
  }
  /** Box with independently sized top rectangle (o.t = [x0, z0, x1, z1]); o.top / o.bottom / o.emis / o.sides. */
  box(x0, y0, z0, x1, y1, z1, hex, o = {}) {
    const t = o.t || [x0, z0, x1, z1];
    const B0 = [x0, y0, z0], B1 = [x1, y0, z0], B2 = [x1, y0, z1], B3 = [x0, y0, z1];
    const T0 = [t[0], y1, t[1]], T1 = [t[2], y1, t[1]], T2 = [t[2], y1, t[3]], T3 = [t[0], y1, t[3]];
    const e = o.emis || 0;
    const sh = o.sides ?? hex;
    this.quad(B1, B0, T0, T1, sh, [0, 0, -1], e);
    this.quad(B3, B2, T2, T3, sh, [0, 0, 1], e);
    this.quad(B2, B1, T1, T2, sh, [1, 0, 0], e);
    this.quad(B0, B3, T3, T0, sh, [-1, 0, 0], e);
    if (o.top !== false) this.quad(T0, T3, T2, T1, typeof o.top === 'number' ? o.top : hex, [0, 1, 0], e);
    if (o.bottom) this.quad(B0, B1, B2, B3, hex, [0, -1, 0], e);
  }
  /** Square-section beam between two points (masts, struts, jibs). */
  beam(p0, p1, th, hex, emis = 0) {
    const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    d[0] /= l; d[1] /= l; d[2] /= l;
    const h = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const r = th / 2;
    const corner = (p, su, sv) => [p[0] + (u[0] * su + v[0] * sv) * r, p[1] + (u[1] * su + v[1] * sv) * r, p[2] + (u[2] * su + v[2] * sv) * r];
    const S = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) {
      const a = S[k], b = S[(k + 1) % 4];
      const out = [u[0] * (a[0] + b[0]) + v[0] * (a[1] + b[1]), u[1] * (a[0] + b[0]) + v[1] * (a[1] + b[1]), u[2] * (a[0] + b[0]) + v[2] * (a[1] + b[1])];
      this.quad(corner(p0, a[0], a[1]), corner(p0, b[0], b[1]), corner(p1, b[0], b[1]), corner(p1, a[0], a[1]), hex, out, emis);
    }
  }
  /**
   * Tube along Z through elliptical stations [{z, y, rx, ry, x?}], `sides` facets with a flat facet on each
   * side / top / bottom. Smooth radial normals, per-facet colours: color(k, j) -> hex for segment k,
   * facet j (0 = +X side, then counter-clockwise seen from the front: 2 = top, 4 = -X, 6 = bottom for 8 sides).
   */
  tube(st, sides, color, o = {}) {
    const P = (s, j) => {
      const a = ((j - 0.5) / sides) * Math.PI * 2;
      return [(s.x || 0) + Math.cos(a) * s.rx, s.y + Math.sin(a) * s.ry, s.z];
    };
    const N = (s, j) => {
      const a = ((j - 0.5) / sides) * Math.PI * 2;
      const nx = Math.cos(a) / Math.max(s.rx, 1e-3), ny = Math.sin(a) / Math.max(s.ry, 1e-3);
      const l = Math.hypot(nx, ny) || 1;
      return [nx / l, ny / l, 0];
    };
    const e = o.emis || 0;
    for (let k = 0; k < st.length - 1; k++) {
      const s0 = st[k], s1 = st[k + 1];
      for (let j = 0; j < sides; j++) {
        const col = lin(typeof color === 'function' ? color(k, j) : color);
        const n0 = N(s0, j), n1 = N(s0, j + 1), n2 = N(s1, j + 1), n3 = N(s1, j);
        const i0 = this._v(P(s0, j), n0[0], n0[1], n0[2], col, e);
        this._v(P(s0, j + 1), n1[0], n1[1], n1[2], col, e);
        this._v(P(s1, j + 1), n2[0], n2[1], n2[2], col, e);
        this._v(P(s1, j), n3[0], n3[1], n3[2], col, e);
        this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      }
    }
    const cap = (s, hex, dir) => {
      const c = [s.x || 0, s.y, s.z];
      for (let j = 0; j < sides; j++) this.tri(c, P(s, j), P(s, j + 1), hex, [0, 0, dir]);
    };
    if (o.capStart != null) cap(st[0], o.capStart, -1);
    if (o.capEnd != null) cap(st[st.length - 1], o.capEnd, 1);
  }
  /**
   * Wing-like slab: planform P = [rootLE, rootTE, tipTE, tipLE] (points), thickness [root, tip] along `up`.
   */
  slab(P, th, up, hex, o = {}) {
    const off = (q, t, s) => [q[0] + up[0] * t * s, q[1] + up[1] * t * s, q[2] + up[2] * t * s];
    const T = [off(P[0], th[0], 0.5), off(P[1], th[0], 0.5), off(P[2], th[1], 0.5), off(P[3], th[1], 0.5)];
    const B = [off(P[0], th[0], -0.5), off(P[1], th[0], -0.5), off(P[2], th[1], -0.5), off(P[3], th[1], -0.5)];
    const neg = [-up[0], -up[1], -up[2]];
    this.quad(T[0], T[1], T[2], T[3], o.top ?? hex, up);
    this.quad(B[0], B[1], B[2], B[3], o.bottom ?? hex, neg);
    const span = [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]];
    this.quad(T[0], T[3], B[3], B[0], hex, [0, 0, -1]); // leading edge
    this.quad(T[1], T[2], B[2], B[1], hex, [0, 0, 1]); // trailing edge
    this.quad(T[3], T[2], B[2], B[3], hex, span); // tip
    if (o.rootCap) this.quad(T[0], T[1], B[1], B[0], hex, [-span[0], -span[1], -span[2]]);
  }
  /**
   * Ship hull: stations bow (-Z) -> stern (+Z): {z, w (deck half-beam), wl (waterline half-beam, default w),
   * deck (y)}. Sides in two bands (boot topping below `boot`, hull colour above), deck on top, transom at the stern.
   */
  hull(st, o) {
    const x0 = o.x || 0;
    const yb = o.bottom ?? -1.5;
    const side = (s, sgn) => {
      const wl = s.wl ?? s.w;
      const f = (o.boot - yb) / (s.deck - yb);
      return [
        [x0 + sgn * wl * 0.96, yb, s.z],
        [x0 + sgn * (wl + (s.w - wl) * f), o.boot, s.z],
        [x0 + sgn * s.w, s.deck, s.z],
      ];
    };
    for (let k = 0; k < st.length - 1; k++) {
      const a = st[k], b = st[k + 1];
      for (const sgn of [1, -1]) {
        const A = side(a, sgn), B = side(b, sgn);
        if (Math.abs(b.z - a.z) > 1e-6) {
          const out = [sgn, 0, 0];
          this.quad(A[0], B[0], B[1], A[1], o.bootColor, out);
          this.quad(A[1], B[1], B[2], A[2], o.color, out);
          if (o.stripe) {
            // thin contrasting sheer stripe just under the deck edge
            const up = (q, d) => [q[0] + sgn * 0.08, q[1] - d, q[2]];
            this.quad(up(A[2], o.stripe[1]), up(B[2], o.stripe[1]), up(B[2], o.stripe[1] + o.stripe[2]), up(A[2], o.stripe[1] + o.stripe[2]), o.stripe[0], out);
          }
        }
      }
      const dl = [x0 - a.w, a.deck, a.z], dr = [x0 + a.w, a.deck, a.z];
      const el = [x0 - b.w, b.deck, b.z], er = [x0 + b.w, b.deck, b.z];
      const stepOut = Math.abs(b.z - a.z) > 1e-6 ? [0, 1, 0] : [0, 0, a.deck > b.deck ? 1 : -1];
      if (Math.abs(b.z - a.z) > 1e-6 || Math.abs(a.deck - b.deck) > 1e-6) {
        this.quad(dl, el, er, dr, Math.abs(b.z - a.z) > 1e-6 ? o.deckColor : o.color, stepOut);
      }
    }
    const s = st[st.length - 1];
    const L = side(s, -1), R = side(s, 1);
    this.quad(L[0], R[0], R[1], L[1], o.bootColor, [0, 0, 1]);
    this.quad(L[1], R[1], R[2], L[2], o.color, [0, 0, 1]);
    const f = st[0];
    if (f.w > 0.8) {
      const Lf = side(f, -1), Rf = side(f, 1);
      this.quad(Lf[0], Rf[0], Rf[1], Lf[1], o.bootColor, [0, 0, -1]);
      this.quad(Lf[1], Rf[1], Rf[2], Lf[2], o.color, [0, 0, -1]);
    }
  }
  light(x, y, z, kind, size = 1.2) {
    this.lights.push([x, y, z, kind, size]);
  }
  finish(meta = {}) {
    const n = this.p.length / 3;
    const position = new Float32Array(this.p);
    const normal = new Int8Array(n * 3);
    for (let k = 0; k < n * 3; k++) normal[k] = Math.round(Math.max(-1, Math.min(1, this.n[k])) * 127);
    const color = new Uint8Array(n * 4);
    for (let k = 0; k < n * 4; k++) color[k] = Math.round(Math.max(0, Math.min(1, this.c[k])) * 255);
    return {
      position,
      normal,
      color,
      part: new Uint8Array(this.pt),
      index: new Uint16Array(this.i),
      triangles: this.i.length / 3,
      lights: this.lights,
      ...meta,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// palette (sRGB hex)
const C = {
  white: 0xe9e7df, offWhite: 0xd6d4cc, glass: 0x1b2a38, glassLit: 0x2a3a48, black: 0x191b1f,
  boot: 0x8e2a1e, rust: 0x7c3a2c, deckGreen: 0x3d5a4a, deckGrey: 0x70757a, deckRed: 0x7a3e30,
  hatch: 0x9aa0a4, steel: 0x5c636b, mast: 0xcfcab8, crane: 0xd9c47a, orange: 0xe0641c,
  wood: 0x8a6a48, logA: 0x6b4a2e, logB: 0x7d5a38, logC: 0x5a3d26, sand: 0xc8b58a, chips: 0xb08450,
  funnelBlack: 0x202226, sail: 0xf1efe6, navy: 0x1f3a5c, tire: 0x16171a,
};
const HULLS = [0x1a1c20, 0x1f3a5c, 0x7a2e22, 0x1f4a3a, 0x4f565e, 0x23262c, 0x8a3a1c, 0x16324a];
const FUNNELS = [0x1d4f8a, 0xb02a22, 0xd8b030, 0x1f6a4a, 0xe8e6de, 0x202226];
const CONTAINERS = [0x8c2f24, 0x1f4f7a, 0x2a6a4a, 0xb8b4a8, 0xc8732a, 0x7a1f2a, 0x2b2f38, 0x3f7fa0, 0xc0a040];

/** window band on a wall: emissive dark-glass strip slightly proud of the surface */
function windowsX(b, x, sgn, z0, z1, y0, y1, emis = 0.55) {
  const xx = x + sgn * 0.12;
  b.quad([xx, y0, z0], [xx, y0, z1], [xx, y1, z1], [xx, y1, z0], C.glass, [sgn, 0, 0], emis);
}
function windowsZ(b, z, sgn, x0, x1, y0, y1, emis = 0.55) {
  const zz = z + sgn * 0.12;
  b.quad([x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz], C.glass, [0, 0, sgn], emis);
}

/** Aft accommodation block shared by the cargo ships. */
function cargoHouse(b, z0, z1, halfW, deck, levels, funnelHex) {
  const top = deck + levels * 3;
  b.box(-halfW, deck, z0, halfW, top, z1, C.white);
  for (let l = 0; l < levels; l++) {
    const y = deck + l * 3 + 1.3;
    windowsZ(b, z0, -1, -halfW + 1.5, halfW - 1.5, y, y + 0.9, 0.5);
    windowsX(b, halfW, 1, z0 + 1.5, z1 - 1.5, y, y + 0.9, 0.35);
    windowsX(b, -halfW, -1, z0 + 1.5, z1 - 1.5, y, y + 0.9, 0.35);
  }
  // navigation bridge with wings
  b.box(-halfW - 3, top, z0, halfW + 3, top + 3, z0 + 9, C.white);
  windowsZ(b, z0, -1, -halfW - 2.5, halfW + 2.5, top + 1.1, top + 2.3, 0.25);
  b.beam([0, top + 3, z0 + 4], [0, top + 11, z0 + 4], 0.7, C.mast);
  b.box(-2.2, top + 8.2, z0 + 3.6, 2.2, top + 8.7, z0 + 4.4, C.mast);
  // funnel behind the house
  b.box(-3.4, deck, z1 + 0.5, 3.4, top + 5, z1 + 8, funnelHex, { t: [-3, z1 + 1.5, 3, z1 + 8] });
  b.box(-3.05, top + 5, z1 + 1.5, 3.05, top + 6.2, z1 + 8, C.funnelBlack, { t: [-2.8, z1 + 1.8, 2.8, z1 + 7.8] });
  b.light(0, top + 11.3, z0 + 4, LIGHT.WHITE, 1.6);
  b.light(halfW + 3, top + 3.6, z0 + 2, LIGHT.WARM, 2.6);
  b.light(-halfW - 3, top + 3.6, z0 + 2, LIGHT.WARM, 2.6);
}

/** Bulk carrier, ~225 m. variant: hull colour / funnel / geared (deck cranes) or gearless. */
function bulkCarrier(variant = 0) {
  const b = new MeshBuilder();
  const r = prng(variant + 11);
  const hull = HULLS[variant % HULLS.length];
  const deckCol = [C.deckRed, C.deckGreen, C.deckGrey][variant % 3];
  const geared = variant % 3 !== 1;
  const D = 12.5, F = 15.5; // main deck / forecastle (riding high, in ballast)
  b.hull(
    [
      { z: -112.5, w: 1.0, wl: 0.3, deck: F },
      { z: -103, w: 9, wl: 5, deck: F },
      { z: -88, w: 16, wl: 14.5, deck: F },
      { z: -88, w: 16, wl: 14.5, deck: D },
      { z: 96, w: 16, deck: D },
      { z: 106, w: 15, wl: 13, deck: D },
      { z: 112.5, w: 11.5, wl: 8, deck: D },
    ],
    { boot: 4.2, color: hull, bootColor: C.boot, deckColor: deckCol }
  );
  // hatch covers
  const hatchCol = variant % 2 ? C.hatch : 0x86694a;
  for (let k = 0; k < 7; k++) {
    const zc = -74 + k * 20.5;
    b.box(-10.5, D, zc - 8, 10.5, D + 1.9, zc + 8, hatchCol, { t: [-10, zc - 7.6, 10, zc + 7.6] });
  }
  if (geared) {
    for (let k = 0; k < 4; k++) {
      const zc = -63.75 + k * 41 - (k === 3 ? 0 : 0);
      b.box(-1.7, D, zc - 1.7, 1.7, D + 15, zc + 1.7, C.crane, { t: [-1.3, zc - 1.3, 1.3, zc + 1.3] });
      b.box(-2.4, D + 15, zc - 2.6, 2.4, D + 18.5, zc + 2.6, C.crane);
      const dir = k % 2 ? 1 : -1;
      b.beam([0, D + 17.5, zc + dir * 2.4], [0, D + 20.5 + r() * 4, zc + dir * 24], 1.3, C.crane);
    }
  } else {
    b.beam([0, D, -30], [0, D + 13, -30], 0.9, C.mast);
    b.beam([0, D, 20], [0, D + 13, 20], 0.9, C.mast);
  }
  // forecastle mast + windlass
  b.beam([0, F, -100], [0, F + 12, -100], 0.8, C.mast);
  b.box(-4, F, -98, 4, F + 1.6, -93, C.steel);
  cargoHouse(b, 80, 97, 13, D, 5, FUNNELS[(variant * 5 + 2) % FUNNELS.length]);
  // free-fall lifeboat on the stern
  b.box(-1.8, D + 1, 105.5, 1.8, D + 4.2, 112, C.orange, { t: [-1.5, 106, 1.5, 111.5] });
  b.light(0, F + 12.4, -100, LIGHT.WHITE, 1.6); // forward anchor light
  b.light(0, D + 6, 111, LIGHT.WHITE, 1.3); // stern anchor light
  for (let k = 0; k < 3; k++) b.light(k % 2 ? 9 : -9, D + (geared ? 19 : 12), -52 + k * 46, LIGHT.WARM, 3.2); // deck floods
  return b.finish({ length: 225, beam: 32 });
}

/** Container ship, ~250 m, deck stacked with coloured boxes. */
function containerShip(variant = 0) {
  const b = new MeshBuilder();
  const r = prng(variant + 71);
  const hull = [0x1f3a5c, 0x1f4a3a, 0x23262c, 0x5a2a24][variant % 4];
  const D = 11;
  b.hull(
    [
      { z: -125, w: 0.8, wl: 0.3, deck: 15 },
      { z: -113, w: 8, wl: 4, deck: 14.5 },
      { z: -96, w: 15.5, wl: 13, deck: 14 },
      { z: -96, w: 15.5, wl: 13, deck: D },
      { z: 108, w: 16, deck: D },
      { z: 118, w: 15, wl: 12, deck: D },
      { z: 125, w: 12, wl: 8, deck: D },
    ],
    { boot: 3.6, color: hull, bootColor: C.boot, deckColor: C.deckGrey }
  );
  const bay = (zc) => {
    for (let c = 0; c < 3; c++) {
      const tiers = 2 + Math.floor(r() * 4.2);
      const x0 = -15 + c * 10 + 0.15, x1 = x0 + 9.7;
      const col = CONTAINERS[Math.floor(r() * CONTAINERS.length)];
      const col2 = CONTAINERS[Math.floor(r() * CONTAINERS.length)];
      const h = tiers * 2.6;
      const split = Math.max(1, Math.floor(tiers / 2)) * 2.6;
      b.box(x0, D + 0.6, zc - 6, x1, D + 0.6 + split, zc + 6, col, { top: false });
      b.box(x0, D + 0.6 + split, zc - 6, x1, D + 0.6 + h, zc + 6, col2);
    }
  };
  for (let k = 0; k < 11; k++) bay(-88 + k * 13.1);
  for (let k = 0; k < 2; k++) bay(88 + k * 13.1);
  // house 3/4 aft, tall and narrow
  const z0 = 60, z1 = 72, top = D + 27;
  b.box(-14, D, z0, 14, top, z1, C.white);
  for (let l = 0; l < 8; l++) windowsZ(b, z0, -1, -12.5, 12.5, D + l * 3 + 4.2, D + l * 3 + 5.1, 0.45);
  for (let l = 0; l < 8; l += 2) {
    windowsX(b, 14, 1, z0 + 1.5, z1 - 1.5, D + l * 3 + 4.2, D + l * 3 + 5.1, 0.35);
    windowsX(b, -14, -1, z0 + 1.5, z1 - 1.5, D + l * 3 + 4.2, D + l * 3 + 5.1, 0.35);
  }
  b.box(-17, top, z0, 17, top + 3, z0 + 8, C.white);
  windowsZ(b, z0, -1, -16.5, 16.5, top + 1.1, top + 2.3, 0.25);
  b.beam([0, top + 3, z0 + 4], [0, top + 10, z0 + 4], 0.7, C.mast);
  b.box(-3.2, D, 74, 3.2, top + 2, 81, FUNNELS[(variant * 3 + 1) % FUNNELS.length], { t: [-2.8, 74.8, 2.8, 81] });
  b.beam([0, 15, -118], [0, 26, -118], 0.8, C.mast);
  b.light(0, 26.4, -118, LIGHT.WHITE, 1.6);
  b.light(0, top + 10.3, z0 + 4, LIGHT.WHITE, 1.6);
  b.light(0, D + 5, 124, LIGHT.WHITE, 1.3);
  b.light(17, top + 3.5, z0 + 2, LIGHT.WARM, 3);
  b.light(-17, top + 3.5, z0 + 2, LIGHT.WARM, 3);
  b.light(0, D + 18, -40, LIGHT.WARM, 3);
  return b.finish({ length: 250, beam: 32 });
}

/** Cruise ship, ~290 m: white, stacked balcony decks, raked funnel, row of orange lifeboats. */
function cruiseShip(variant = 0) {
  const b = new MeshBuilder();
  const accent = [0x1d4f8a, 0x0f2f55, 0xb02a22][variant % 3];
  const H = 11; // hull top (promenade deck)
  b.hull(
    [
      { z: -145, w: 0.6, wl: 0.2, deck: 14 },
      { z: -128, w: 8.5, wl: 4.5, deck: 13 },
      { z: -104, w: 15.5, wl: 12.5, deck: 12 },
      { z: -84, w: 17, wl: 16, deck: H },
      { z: 128, w: 17, deck: H },
      { z: 145, w: 14.5, wl: 11, deck: H },
    ],
    { boot: 1.6, color: C.white, bootColor: accent, deckColor: 0xb9a586, stripe: [accent, 1.2, 0.7] }
  );
  // hull portholes
  for (const sgn of [1, -1]) {
    windowsX(b, sgn * 17, sgn, -80, 124, 5.2, 6.0, 0.5);
    windowsX(b, sgn * 17, sgn, -80, 124, 7.8, 8.6, 0.5);
  }
  // superstructure: decks step in towards the top and terrace down aft
  const decks = 9;
  const top = H + decks * 3;
  b.box(-16.5, H, -92, 16.5, top, 122, C.white, { t: [-15.8, -84, 15.8, 110] });
  for (let l = 0; l < decks; l++) {
    const y = H + l * 3 + 1.1;
    const inset = (l / decks) * 0.7;
    for (const sgn of [1, -1]) windowsX(b, sgn * (16.5 - inset), sgn, -88 + l * 0.9, 119 - l * 1.3, y, y + 1.5, 0.7);
  }
  // forward: bridge with wings, observation lounge glass
  b.box(-19, H + 15, -93.5, 19, H + 18, -86, C.white);
  windowsZ(b, -93.5, -1, -18.5, 18.5, H + 16, H + 17.4, 0.25);
  windowsZ(b, -91.8, -1, -14, 14, H + 20, H + 25.5, 0.5);
  // aft terraces
  windowsZ(b, 121.6, 1, -14, 14, H + 2, H + 25, 0.6);
  b.box(-15, H, 122, 15, H + 6, 138, C.white, { top: 0xb9a586 });
  b.box(-14, H + 6, 122, 14, H + 12, 131, C.white, { top: 0xb9a586 });
  // top deck: pool deck windscreens, funnel, radar mast, domes
  b.box(-13, top, -78, 13, top + 3.2, -30, C.white, { t: [-12, -74, 12, -32] });
  windowsX(b, 12.9, 1, -74, -33, top + 0.9, top + 2.4, 0.6);
  windowsX(b, -12.9, -1, -74, -33, top + 0.9, top + 2.4, 0.6);
  b.box(-12, top, -24, 12, top + 0.9, 30, 0x4fa3c7); // pool
  b.box(-6.5, top, 44, 6.5, top + 13, 70, accent, { t: [-4.5, 52, 4.5, 72] }); // raked funnel
  b.box(-4.6, top + 13, 52, 4.6, top + 14.2, 72, C.funnelBlack, { t: [-4.2, 53, 4.2, 71.5] });
  b.box(-7, top + 5, 50, 7, top + 6.2, 68, C.white, { t: [-7, 55, 7, 70] }); // funnel fin
  b.beam([0, top + 3.2, -56], [0, top + 13, -56], 1.0, C.white);
  b.box(-3.5, top + 9.5, -56.6, 3.5, top + 10.2, -55.4, C.white);
  b.box(-2.2, top + 3.2, -66, 2.2, top + 6.4, -61.6, 0xdfe6ea, { t: [-1.2, -65, 1.2, -62.6] }); // radome
  b.box(-10, top, 80, 10, top + 2.8, 104, C.white);
  // lifeboats along the promenade
  for (const sgn of [1, -1]) {
    for (let k = 0; k < 7; k++) {
      const z = -52 + k * 24;
      const x0 = sgn * 17.2, x1 = sgn * 20.4;
      b.box(Math.min(x0, x1), H + 3.4, z - 5, Math.max(x0, x1), H + 6.2, z + 5, C.orange, { t: [Math.min(x0, x1) + 0.4, z - 4.4, Math.max(x0, x1) - 0.4, z + 4.4], top: C.white, bottom: true });
    }
  }
  b.light(0, top + 13.4, -56, LIGHT.WHITE, 1.8);
  for (let k = 0; k < 8; k++) {
    const z = -80 + k * 27;
    b.light(k % 2 ? 16.9 : -16.9, top + 1.2, z, LIGHT.WARM, 3.6);
  }
  b.light(0, top + 15, 62, LIGHT.WARM, 4.5);
  b.light(0, 15, -143, LIGHT.WHITE, 1.4);
  b.light(0, H + 13, 139, LIGHT.WHITE, 1.4);
  return b.finish({ length: 290, beam: 34 });
}

/** SeaBus-style double-ended passenger catamaran, ~34 m. Symmetric fore/aft. */
function seabus() {
  const b = new MeshBuilder();
  for (const x of [-4.4, 4.4]) {
    b.hull(
      [
        { z: -17, w: 0.4, deck: 1.9 },
        { z: -13, w: 1.9, deck: 1.8 },
        { z: 13, w: 1.9, deck: 1.8 },
        { z: 17, w: 0.4, deck: 1.8 + 0.1 },
      ],
      { x, boot: 0.5, bottom: -0.8, color: 0x1f3a5c, bootColor: 0x152a44, deckColor: C.deckGrey }
    );
  }
  b.box(-6.2, 1.5, -15.5, 6.2, 2.4, 15.5, 0x1f4f9a); // bridging deck + blue sheer band
  b.box(-6.2, 2.4, -15.5, 6.2, 5.4, 15.5, C.white, { t: [-5.7, -13, 5.7, 13], top: 0xcfd3d6 });
  for (const sgn of [1, -1]) {
    // window band along the cabin, sloped ends
    const x = sgn * 6.1;
    b.quad([x + sgn * 0.1, 3.2, -12.6], [x + sgn * 0.1, 3.2, 12.6], [x - sgn * 0.16, 4.7, 12.2], [x - sgn * 0.16, 4.7, -12.2], C.glass, [sgn, 0, 0], 0.75);
    b.quad([sgn * 6.25, 2.45, -15.4], [sgn * 6.25, 2.45, 15.4], [sgn * 6.25, 2.85, 15.4], [sgn * 6.25, 2.85, -15.4], 0xf0c020, [sgn, 0, 0]);
  }
  for (const sgn of [1, -1]) {
    // wheelhouse at each end
    const z0 = sgn * 12.4, z1 = sgn * 8.2;
    b.box(-2.4, 5.4, Math.min(z0, z1), 2.4, 7.3, Math.max(z0, z1), C.white, { t: [-2.0, Math.min(z0, z1) + 0.5, 2.0, Math.max(z0, z1) - 0.5] });
    windowsZ(b, sgn * 12.15, sgn, -1.9, 1.9, 6.0, 6.9, 0.3);
    windowsX(b, 2.2, 1, Math.min(z0, z1) + 0.7, Math.max(z0, z1) - 0.7, 6.0, 6.9, 0.3);
    windowsX(b, -2.2, -1, Math.min(z0, z1) + 0.7, Math.max(z0, z1) - 0.7, 6.0, 6.9, 0.3);
    b.light(0, 3.9, sgn * 15.8, LIGHT.WARM, 1.6);
  }
  b.beam([0, 5.4, 0], [0, 9.6, 0], 0.3, C.mast);
  b.light(0, 9.8, 0, LIGHT.WHITE, 1.2);
  b.light(-6.2, 5.6, 0, LIGHT.RED, 0.9);
  b.light(6.2, 5.6, 0, LIGHT.GREEN, 0.9);
  return b.finish({ length: 34, beam: 12.6 });
}

/** Large double-ended car ferry, ~160 m, white with a blue band. Symmetric fore/aft. */
function ferry(variant = 0) {
  const b = new MeshBuilder();
  const blue = variant % 2 ? 0x1d4f8a : 0x17406e;
  const D = 8.5;
  b.hull(
    [
      { z: -80, w: 5, wl: 2, deck: D },
      { z: -68, w: 11.5, wl: 8, deck: D },
      { z: -50, w: 14, wl: 13, deck: D },
      { z: 50, w: 14, wl: 13, deck: D },
      { z: 68, w: 11.5, wl: 8, deck: D },
      { z: 80, w: 5, wl: 2, deck: D },
    ],
    { boot: 1.5, color: C.white, bootColor: blue, deckColor: C.deckGrey, stripe: [blue, 1.4, 1.6] }
  );
  // car deck openings at both ends
  for (const sgn of [1, -1]) {
    windowsX(b, sgn * 14, sgn, -46, 46, 4.2, 5.2, 0.4);
    b.quad([-4.2, 3.2, sgn * 79.6], [4.2, 3.2, sgn * 79.6], [4.2, D - 0.6, sgn * 79.6], [-4.2, D - 0.6, sgn * 79.6], C.black, [0, 0, sgn]);
  }
  // passenger decks
  b.box(-13.6, D, -62, 13.6, D + 7.5, 62, C.white, { t: [-13.2, -58, 13.2, 58] });
  for (const sgn of [1, -1]) {
    windowsX(b, sgn * 13.6, sgn, -57, 57, D + 1.4, D + 2.9, 0.75);
    windowsX(b, sgn * 13.45, sgn, -56, 56, D + 4.6, D + 6.1, 0.75);
    windowsZ(b, sgn * 62, sgn, -11.5, 11.5, D + 1.4, D + 2.9, 0.6);
    windowsZ(b, sgn * 60.2, sgn, -11.5, 11.5, D + 4.6, D + 6.1, 0.6);
  }
  const T = D + 7.5;
  b.box(-11, T, -46, 11, T + 3, 46, C.white, { top: 0x9aa6ad });
  for (const sgn of [1, -1]) {
    windowsX(b, sgn * 11, sgn, -44, 44, T + 1.0, T + 2.2, 0.6);
    const z0 = sgn * 52, z1 = sgn * 43;
    b.box(-9.5, T, Math.min(z0, z1), 9.5, T + 6.4, Math.max(z0, z1), C.white, { t: [-9, Math.min(z0, z1) + 0.8, 9, Math.max(z0, z1) - 0.4] });
    windowsZ(b, sgn * 51.6, sgn, -8.8, 8.8, T + 4.2, T + 5.6, 0.3);
    b.beam([0, T + 6.4, sgn * 47], [0, T + 13, sgn * 47], 0.6, C.white);
    b.light(0, T + 13.3, sgn * 47, LIGHT.WHITE, 1.6);
    b.light(sgn * 13.8, T + 1, -30, LIGHT.WARM, 3);
    b.light(sgn * 13.8, T + 1, 30, LIGHT.WARM, 3);
    // twin funnels amidships
    b.box(sgn * 7.5 - 2.2, T + 3, -7, sgn * 7.5 + 2.2, T + 11.5, 7, blue, { t: [sgn * 7.5 - 1.8, -5, sgn * 7.5 + 1.8, 6] });
    b.box(sgn * 7.5 - 1.85, T + 11.5, -5, sgn * 7.5 + 1.85, T + 12.4, 6, C.funnelBlack);
    for (let k = 0; k < 3; k++) {
      const z = -30 + k * 30 + 15;
      const x0 = sgn > 0 ? 11.2 : -13.4;
      b.box(x0, T + 0.4, z - 4, x0 + 2.2, T + 2.4, z + 4, C.orange, { top: C.white });
    }
  }
  b.light(-14, D + 8, 0, LIGHT.RED, 1.1);
  b.light(14, D + 8, 0, LIGHT.GREEN, 1.1);
  return b.finish({ length: 160, beam: 28 });
}

/** Harbour / river tug, ~26 m. */
function tug(variant = 0) {
  const b = new MeshBuilder();
  const hull = [0x1a1c20, 0x123a2c, 0x5a1f1a, 0x1f2f4a][variant % 4];
  const fun = [0xb02a22, 0xd8b030, 0x1d4f8a, 0xe8e6de][variant % 4];
  b.hull(
    [
      { z: -13, w: 0.5, wl: 0.2, deck: 4.2 },
      { z: -9.5, w: 3.4, wl: 2.2, deck: 3.6 },
      { z: -4, w: 4.5, wl: 4.1, deck: 2.6 },
      { z: 9, w: 4.5, wl: 4.2, deck: 1.9 },
      { z: 13, w: 3.6, wl: 3.0, deck: 2.0 },
    ],
    { boot: 0.7, bottom: -1, color: hull, bootColor: C.boot, deckColor: C.deckGreen, stripe: [0xd8d6cc, 0.05, 0.22] }
  );
  b.box(-3.0, 2.5, -8, 3.0, 5.2, 1.5, C.white);
  windowsX(b, 3.0, 1, -7, 0.8, 3.7, 4.5, 0.6);
  windowsX(b, -3.0, -1, -7, 0.8, 3.7, 4.5, 0.6);
  b.box(-2.3, 5.2, -7.4, 2.3, 7.5, -2.6, C.white, { t: [-2.0, -6.8, 2.0, -3.0] });
  windowsZ(b, -7.25, -1, -1.9, 1.9, 6.0, 7.0, 0.35);
  windowsX(b, 2.2, 1, -6.8, -3.2, 6.0, 7.0, 0.35);
  windowsX(b, -2.2, -1, -6.8, -3.2, 6.0, 7.0, 0.35);
  b.box(-1.0, 5.2, -1.6, 1.0, 8.4, 0.8, fun, { t: [-0.85, -1.3, 0.85, 0.8] });
  b.box(-0.87, 8.4, -1.3, 0.87, 8.9, 0.8, C.funnelBlack);
  b.beam([0, 7.5, -4.6], [0, 11.5, -4.6], 0.25, C.mast);
  b.box(-1.5, 2.0, 3.5, 1.5, 3.4, 6.0, C.steel); // towing winch
  b.box(-4.2, 1.9, 12.2, 4.2, 2.5, 13, C.tire); // stern fender
  b.light(0, 11.7, -4.6, LIGHT.WHITE, 1.1);
  b.light(0, 10.6, -4.6, LIGHT.WHITE, 1.0);
  b.light(-3.1, 5.6, -5, LIGHT.RED, 0.8);
  b.light(3.1, 5.6, -5, LIGHT.GREEN, 0.8);
  b.light(0, 5.6, 1.6, LIGHT.WARM, 1.8);
  return b.finish({ length: 26, beam: 9 });
}

/** Gravel / wood-chip barge, ~76 m. */
function barge(variant = 0) {
  const b = new MeshBuilder();
  const pile = [C.sand, C.chips, 0x8f8f8a, 0xb89a62][variant % 4];
  b.hull(
    [
      { z: -38, w: 10, wl: 10, deck: 3.4 },
      { z: -34, w: 10.5, deck: 3.2 },
      { z: 34, w: 10.5, deck: 3.2 },
      { z: 38, w: 10, wl: 10, deck: 3.4 },
    ],
    { boot: 0.9, bottom: -0.8, color: 0x2a2624, bootColor: 0x5a2a20, deckColor: 0x4a4440 }
  );
  b.box(-9.6, 3.2, -33, 9.6, 5.4, 33, 0x5a4a3c, { top: false }); // bin walls
  for (let k = 0; k < 3; k++) {
    const zc = -22 + k * 22;
    b.box(-9.2, 5.0, zc - 11, 9.2, 9.5 + (k % 2) * 1.6, zc + 11, pile, { t: [-2.5, zc - 3, 2.5, zc + 3] });
  }
  b.beam([0, 3.4, 37], [0, 7, 37], 0.2, C.mast);
  b.light(0, 7.2, 37, LIGHT.WHITE, 1.0);
  b.light(0, 5.2, -37.5, LIGHT.WHITE, 0.9);
  return b.finish({ length: 76, beam: 21 });
}

/** Log boom: a flat raft of floating logs, ~110 x 22 m. */
function logBoom(variant = 0) {
  const b = new MeshBuilder();
  const r = prng(variant + 5);
  const cols = [C.logA, C.logB, C.logC, 0x74523a];
  for (let k = 0; k < 4; k++) {
    // sections of bundled logs, each a row of long strips
    const z0 = -55 + k * 27.5 + 0.8, z1 = z0 + 26;
    for (let s = 0; s < 5; s++) {
      const x0 = -11 + s * 4.4 + 0.15, x1 = x0 + 4.1;
      const h = 0.35 + r() * 0.3;
      b.box(x0, -0.2, z0 + r() * 1.5, x1, h, z1 - r() * 1.5, cols[Math.floor(r() * 4)], { t: [x0 + 0.5, z0 + 1.6, x1 - 0.5, z1 - 1.6] });
    }
  }
  b.light(0, 1.4, 55, LIGHT.WHITE, 0.9);
  return b.finish({ length: 110, beam: 22 });
}

/** Sailboat ~10.5 m. variant bit0..1 hull colour, variant >= 4: moored (sails furled). */
function sailboat(variant = 0) {
  const b = new MeshBuilder();
  const hull = [C.white, 0x1f3a5c, C.white, 0x7a1f2a][variant % 4];
  const sails = variant < 4;
  b.hull(
    [
      { z: -5.4, w: 0.12, wl: 0.05, deck: 1.25 },
      { z: -3.2, w: 1.15, wl: 0.8, deck: 1.1 },
      { z: 0.5, w: 1.65, wl: 1.45, deck: 1.0 },
      { z: 5.0, w: 1.25, wl: 1.0, deck: 1.05 },
    ],
    { boot: 0.22, bottom: -0.5, color: hull, bootColor: variant % 2 ? C.boot : 0x1f3a5c, deckColor: 0xd9d2bc }
  );
  b.box(-0.85, 1.0, -2.6, 0.85, 1.55, 1.2, C.white, { t: [-0.7, -2.2, 0.7, 1.2] });
  windowsX(b, 0.8, 1, -2.0, 0.8, 1.15, 1.4, 0.4);
  windowsX(b, -0.8, -1, -2.0, 0.8, 1.15, 1.4, 0.4);
  b.beam([0, 1.0, -1.2], [0, 14.6, -1.2], 0.16, 0xc9cdd0);
  b.beam([0, 2.3, -1.2], [0.25, 2.3, 3.6], 0.14, 0xc9cdd0);
  if (sails) {
    const sc = [C.sail, C.sail, 0xe6e0c8, 0xf1efe6][variant % 4];
    b.tri2([0, 14.3, -1.1], [0, 2.5, -1.1], [0.55, 2.5, 3.5], sc);
    b.tri2([0, 12.6, -1.25], [0, 1.5, -5.2], [0.5, 1.7, -0.9], variant % 4 === 3 ? 0xd04a2a : sc);
  } else {
    b.box(-0.16, 2.35, -1.0, 0.36, 2.75, 3.5, 0x2a5a9a); // furled main under its cover
  }
  b.light(0, 14.8, -1.2, LIGHT.WHITE, 0.6);
  return b.finish({ length: 10.5, beam: 3.3 });
}

/** Tiny tubby passenger ferry (False Creek), ~7.5 m. */
function miniFerry(variant = 0) {
  const b = new MeshBuilder();
  const hull = [0x2a6cc0, 0x2f9a5a, 0xd04a2a, 0xe0b020][variant % 4];
  b.hull(
    [
      { z: -3.9, w: 0.5, wl: 0.3, deck: 1.15 },
      { z: -2.4, w: 1.45, wl: 1.2, deck: 1.0 },
      { z: 2.6, w: 1.5, wl: 1.3, deck: 0.95 },
      { z: 3.8, w: 1.1, wl: 0.9, deck: 1.0 },
    ],
    { boot: 0.2, bottom: -0.4, color: hull, bootColor: 0x1b2230, deckColor: 0xcfc8b4, stripe: [C.white, 0.05, 0.14] }
  );
  b.box(-1.35, 1.0, -2.4, 1.35, 2.75, 2.9, C.white, { t: [-1.2, -1.9, 1.2, 2.7], top: hull });
  windowsX(b, 1.3, 1, -1.9, 2.5, 1.55, 2.4, 0.7);
  windowsX(b, -1.3, -1, -1.9, 2.5, 1.55, 2.4, 0.7);
  windowsZ(b, -2.2, -1, -1.0, 1.0, 1.6, 2.4, 0.5);
  b.light(0, 3.0, 0, LIGHT.WHITE, 0.6);
  return b.finish({ length: 7.7, beam: 3 });
}

// ---------------------------------------------------------------------------------------------
// aircraft

const LIVERIES = [
  { tail: 0x1d4f8a, cheat: 0x1d4f8a, belly: 0xc9ced3, engine: 0xe9e7df },
  { tail: 0xb02a22, cheat: 0xb02a22, belly: 0xd0d0cc, engine: 0xb02a22 },
  { tail: 0x1f7a6a, cheat: 0x1f7a6a, belly: 0x3a4652, engine: 0xe9e7df },
  { tail: 0xe0a020, cheat: 0x2b2f38, belly: 0xc9ced3, engine: 0x2b2f38 },
  { tail: 0x4a2a7a, cheat: 0x4a2a7a, belly: 0xd0d0cc, engine: 0xe9e7df },
  { tail: 0x1b2a38, cheat: 0x2f9ad0, belly: 0x1b2a38, engine: 0xe9e7df },
];
/** fuselage belly height of the airliner above the ground with the gear down (gear retracts to here) */
export const AIRLINER_BELLY_Y = 1.75;

/** Twin-engine narrow-body airliner, 37.6 m long, 34 m span, generic livery. Gear vertices are PART.GEAR. */
function airliner(variant = 0) {
  const b = new MeshBuilder();
  const L = LIVERIES[variant % LIVERIES.length];
  const cy = 3.7, R = 1.98;
  const st = [
    { z: -18.8, y: cy - 0.45, rx: 0.22, ry: 0.22 },
    { z: -17.5, y: cy - 0.28, rx: 1.12, ry: 1.1 },
    { z: -15.4, y: cy - 0.08, rx: 1.76, ry: 1.78 },
    { z: -12.6, y: cy, rx: R, ry: R },
    { z: 6.0, y: cy, rx: R, ry: R },
    { z: 13.0, y: cy + 0.5, rx: 1.4, ry: 1.45 },
    { z: 18.6, y: cy + 1.15, rx: 0.38, ry: 0.5 },
  ];
  b.tube(
    st,
    8,
    (k, j) => {
      if (k === 1 && j >= 1 && j <= 3) return C.glass; // cockpit glazing
      if (j >= 5) return L.belly;
      return C.white;
    },
    { capStart: C.white, capEnd: C.white }
  );
  for (const sgn of [1, -1]) {
    const x = sgn * (R * Math.cos(Math.PI / 8) + 0.03);
    b.quad([x, cy + 0.18, -12.4], [x, cy + 0.18, 5.8], [x, cy + 0.55, 5.8], [x, cy + 0.55, -12.4], C.glass, [sgn, 0, 0], 0.6); // windows
    b.quad([x, cy - 0.5, -12.4], [x, cy - 0.5, 5.8], [x, cy - 0.2, 5.8], [x, cy - 0.2, -12.4], L.cheat, [sgn, 0, 0]); // cheat line
    // wing
    const P = [[sgn * 1.7, 2.55, -4.6], [sgn * 1.7, 2.55, 2.6], [sgn * 17, 3.95, 4.4], [sgn * 17, 3.95, 2.5]];
    b.slab(P, [0.95, 0.24], [0, 1, 0], 0xd3d6d8, { bottom: 0xb9bdc0 });
    b.quad2([sgn * 17, 3.95, 2.6], [sgn * 17, 3.95, 4.4], [sgn * 17.25, 5.9, 4.7], [sgn * 17.2, 5.9, 3.8], L.tail); // winglet
    // engine + pylon
    const ex = sgn * 5.8;
    b.tube(
      [
        { x: ex, z: -6.6, y: 1.95, rx: 0.98, ry: 0.98 },
        { x: ex, z: -5.2, y: 1.95, rx: 1.12, ry: 1.12 },
        { x: ex, z: -3.0, y: 1.98, rx: 0.8, ry: 0.8 },
      ],
      8,
      L.engine,
      { capStart: 0x24282e, capEnd: 0x3a3e44 }
    );
    b.box(ex - 0.18, 2.6, -5.6, ex + 0.18, 3.0, -2.6, 0xd3d6d8, { top: false });
    // horizontal stabiliser
    b.slab([[sgn * 0.7, cy + 0.95, 13.4], [sgn * 0.7, cy + 0.95, 17.2], [sgn * 6.3, cy + 1.45, 18.2], [sgn * 6.3, cy + 1.45, 16.5]], [0.3, 0.12], [0, 1, 0], 0xd3d6d8);
    b.light(sgn * 17, 4.0, 3.4, sgn > 0 ? LIGHT.GREEN : LIGHT.RED, 1.1);
    b.light(sgn * 17, 4.1, 4.2, LIGHT.STROBE, 2.4);
    b.light(sgn * 2.6, 2.3, -4.2, LIGHT.LANDING, 5.5);
  }
  // fin
  b.slab([[0, cy + 1.2, 11.2], [0, cy + 1.2, 17.6], [0, 11.9, 18.9], [0, 11.9, 16.6]], [0.36, 0.16], [1, 0, 0], L.tail);
  // landing gear (collapses into the belly when retracted)
  b.part = PART.GEAR;
  const leg = (x, z, w) => {
    b.beam([x, AIRLINER_BELLY_Y + 0.6, z], [x, 0.5, z], 0.22, 0x9aa0a6);
    b.box(x - w, 0, z - 0.55, x + w, 1.1, z + 0.55, C.tire, { bottom: true });
  };
  leg(3.8, 1.2, 0.55);
  leg(-3.8, 1.2, 0.55);
  leg(0, -13.6, 0.32);
  b.part = PART.BODY;
  b.light(0, cy + R + 0.3, -2, LIGHT.BEACON, 1.6);
  b.light(0, cy - R - 0.2, 0, LIGHT.BEACON, 1.6);
  b.light(0, AIRLINER_BELLY_Y + 0.9, -13.8, LIGHT.LANDING, 4);
  return b.finish({ length: 37.6, beam: 34 });
}

/** propeller hub height of the float plane (the vertex shader spins PART.PROP around the Z axis here) */
export const FLOATPLANE_HUB_Y = 2.78;

/** Single-engine float plane (Otter class), 12.8 m long, 17.7 m span. Floats sit in the water at y = 0. */
function floatplane(variant = 0) {
  const b = new MeshBuilder();
  const stripe = [0xe0b020, 0x1d4f8a, 0xb02a22, 0x1f7a6a][variant % 4];
  const hub = FLOATPLANE_HUB_Y;
  b.tube(
    [
      { z: -6.0, y: hub, rx: 0.62, ry: 0.66 },
      { z: -4.7, y: hub + 0.04, rx: 0.82, ry: 0.86 },
      { z: -3.6, y: hub + 0.14, rx: 0.82, ry: 0.98 },
      { z: -1.4, y: hub + 0.2, rx: 0.82, ry: 1.02 },
      { z: 1.6, y: hub + 0.2, rx: 0.76, ry: 0.96 },
      { z: 6.6, y: hub + 0.5, rx: 0.16, ry: 0.3 },
    ],
    8,
    (k, j) => {
      if (k === 0) return stripe; // cowling
      if (k === 2 && j >= 1 && j <= 3) return C.glass; // windscreen
      if (j >= 5) return stripe; // belly
      return C.white;
    },
    { capStart: 0x24282e, capEnd: C.white }
  );
  for (const sgn of [1, -1]) {
    const x = sgn * (0.8 * Math.cos(Math.PI / 8) + 0.03);
    b.quad([x, hub + 0.3, -1.2], [x, hub + 0.3, 1.5], [x, hub + 0.7, 1.5], [x, hub + 0.7, -1.2], C.glass, [sgn, 0, 0], 0.5);
    // float
    const fx = sgn * 1.6;
    b.tube(
      [
        { x: fx, z: -4.6, y: 0.62, rx: 0.1, ry: 0.1 },
        { x: fx, z: -3.2, y: 0.3, rx: 0.42, ry: 0.42 },
        { x: fx, z: 1.2, y: 0.25, rx: 0.44, ry: 0.46 },
        { x: fx, z: 4.0, y: 0.5, rx: 0.14, ry: 0.16 },
      ],
      6,
      (k, j) => (j >= 3 ? 0x8a9198 : 0xd3d6d8),
      { capEnd: 0xd3d6d8 }
    );
    b.beam([fx, 0.66, -2.2], [sgn * 0.7, hub - 0.6, -2.6], 0.12, 0xb8bcc0);
    b.beam([fx, 0.66, 0.8], [sgn * 0.7, hub - 0.6, 0.6], 0.12, 0xb8bcc0);
    b.beam([sgn * 0.75, hub - 0.5, -1.6], [sgn * 4.2, hub + 1.12, -1.9], 0.12, 0xb8bcc0); // wing strut
    // tailplane
    b.slab([[sgn * 0.15, hub + 0.55, 5.1], [sgn * 0.15, hub + 0.55, 6.5], [sgn * 2.7, hub + 0.6, 6.5], [sgn * 2.7, hub + 0.6, 5.6]], [0.12, 0.08], [0, 1, 0], C.white);
    b.light(sgn * 8.85, hub + 1.25, -1.9, sgn > 0 ? LIGHT.GREEN : LIGHT.RED, 0.7);
  }
  b.beam([-1.6, 0.6, -2.2], [1.6, 0.6, -2.2], 0.1, 0xb8bcc0);
  b.beam([-1.6, 0.6, 0.8], [1.6, 0.6, 0.8], 0.1, 0xb8bcc0);
  // high wing in one piece
  b.slab([[-8.85, hub + 1.25, -2.9], [-8.85, hub + 1.25, -0.9], [8.85, hub + 1.25, -0.9], [8.85, hub + 1.25, -2.9]], [0.28, 0.28], [0, 1, 0], C.white, { bottom: 0xcfd3d6, rootCap: true });
  for (const sgn of [1, -1]) b.box(Math.min(sgn * 8.85, sgn * 7.2), hub + 1.4, -2.9, Math.max(sgn * 8.85, sgn * 7.2), hub + 1.43, -0.9, stripe, { sides: stripe });
  // fin
  b.slab([[0, hub + 0.6, 4.4], [0, hub + 0.6, 6.6], [0, hub + 2.5, 6.8], [0, hub + 2.5, 5.7]], [0.12, 0.08], [1, 0, 0], stripe);
  // propeller (spins in the vertex shader)
  b.part = PART.PROP;
  b.quad2([-0.1, hub - 1.25, -6.12], [0.1, hub - 1.25, -6.12], [0.1, hub + 1.25, -6.12], [-0.1, hub + 1.25, -6.12], 0x2a2c30);
  b.quad2([-1.25, hub - 0.1, -6.14], [1.25, hub - 0.1, -6.14], [1.25, hub + 0.1, -6.14], [-1.25, hub + 0.1, -6.14], 0x2a2c30);
  b.part = PART.BODY;
  b.light(0, hub + 2.6, 6.2, LIGHT.BEACON, 0.9);
  b.light(0, hub - 0.2, -6.0, LIGHT.LANDING, 2.4);
  return b.finish({ length: 12.8, beam: 17.7 });
}

// ---------------------------------------------------------------------------------------------
// people

/**
 * PS2-style pedestrian, 1.75 m. Vertex colours are white: the instanced material tints by colour slot.
 * part = colour slot + 8 * limb (see PERSON). Limbs rotate about the hip / shoulder in the vertex shader.
 */
function person() {
  const b = new MeshBuilder();
  const W = 0xffffff;
  const P = PERSON;
  const set = (slot, limb) => (b.part = slot + 8 * limb);
  for (const sgn of [-1, 1]) {
    const limb = sgn < 0 ? P.LEG_L : P.LEG_R;
    const x = sgn * 0.1;
    set(P.PANTS, limb);
    b.box(x - 0.085, 0.1, -0.09, x + 0.085, P.HIP_Y, 0.09, W, { top: false });
    set(P.SHOES, limb);
    b.box(x - 0.09, 0, -0.19, x + 0.09, 0.11, 0.1, W, { bottom: true });
    const armLimb = sgn < 0 ? P.ARM_L : P.ARM_R;
    const ax = sgn * 0.265;
    set(P.SHIRT, armLimb);
    b.box(ax - 0.055, 0.98, -0.06, ax + 0.055, P.SHOULDER_Y + 0.03, 0.06, W);
    set(P.SKIN, armLimb);
    b.box(ax - 0.05, 0.82, -0.055, ax + 0.05, 0.98, 0.055, W, { top: false, bottom: true });
  }
  set(P.PANTS, 0);
  b.box(-0.19, 0.84, -0.11, 0.19, 1.0, 0.11, W, { bottom: true });
  set(P.SHIRT, 0);
  b.box(-0.19, 1.0, -0.115, 0.19, 1.47, 0.115, W, { t: [-0.215, -0.12, 0.215, 0.12] });
  set(P.SKIN, 0);
  b.box(-0.045, 1.47, -0.045, 0.045, 1.53, 0.045, W, { top: false });
  b.box(-0.095, 1.52, -0.105, 0.095, 1.74, 0.1, W, { t: [-0.085, -0.095, 0.085, 0.09], bottom: true });
  set(P.HAIR, 0);
  b.box(-0.102, 1.66, -0.075, 0.102, 1.775, 0.112, W, { t: [-0.09, -0.07, 0.09, 0.1] });
  // umbrella (collapsed by the shader unless it rains)
  set(P.UMBRELLA, 0);
  b.beam([0.22, 1.0, -0.12], [0.22, 2.12, -0.12], 0.03, W);
  const cx = 0.22, cz = -0.12;
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2;
    const p0 = [cx + Math.cos(a0) * 0.62, 1.98, cz + Math.sin(a0) * 0.62];
    const p1 = [cx + Math.cos(a1) * 0.62, 1.98, cz + Math.sin(a1) * 0.62];
    b.tri2([cx, 2.2, cz], p0, p1, W);
  }
  return b.finish({ length: 0.4, beam: 0.6 });
}

export const MODELS = Object.freeze({
  bulkCarrier, containerShip, cruiseShip, seabus, ferry, tug, barge, logBoom, sailboat, miniFerry,
  airliner, floatplane, person,
});

/** Build a model by name. `variant` is a small integer selecting colours / fittings. */
export function buildModel(name, variant = 0) {
  const fn = MODELS[name];
  if (!fn) throw new Error(`lifeModels: unknown model "${name}"`);
  return fn(variant);
}
