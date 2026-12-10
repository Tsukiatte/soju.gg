// Low-poly street-furniture model builders. Pure ES module (typed arrays in/out, no three, no DOM):
// used by the props system (src/world/props.js), tools/prop_viewer, tools/test_props.mjs and the exporter.
//
// Public surface:
//   ATLAS, atlasUV(name)        pixel rectangles of the 256 px prop atlas (drawn by src/world/textures/props.js)
//   TILE_IDS                    ids of the tiling atlas cells (chain link, planks, hedge, lattice)
//   FX                          per-vertex effect kinds understood by the prop shader
//   PropWriter                  fixed-capacity vertex/index writer with a yaw + translation transform
//   MODELS[name](w, o)          every model builder: writes one prop at the writer's current transform
//   lampOffset(o)               -> [forward, height] of a street light's lamp head (for glows / light pools)
//   CAR_STYLES                  parked-car body styles (dimensions in metres)
//
// Local frame of every model: origin on the ground, +Y up, forward = -Z, right = +X (same as vehicles).
// "Forward" is the side a sign/lamp faces or the direction a street-light arm reaches.
// Vertex layout: position f32x3 (relative to the writer origin), aNrm i8x4 (normal xyz, w = baked shade),
// aCol u8x4 (sRGB colour, a = 255 selects the text atlas), uv f32x2, aFx u8x4 (kind, p0, p1, p2).

export const ATLAS_SIZE = 256;
/** name -> [x, y, w, h] in pixels (y down). */
export const ATLAS = Object.freeze({
  white: [0, 0, 16, 16],
  lamp: [16, 0, 16, 16],
  walk: [32, 0, 32, 32],
  hand: [64, 0, 32, 32],
  allway: [96, 0, 64, 24],
  oneway: [160, 0, 96, 32],
  stop: [0, 32, 64, 64],
  speed50: [64, 32, 48, 64],
  speed30: [112, 32, 48, 64],
  speed60: [160, 32, 48, 64],
  speed70: [208, 32, 48, 64],
  curve: [0, 96, 64, 64],
  bus: [64, 96, 48, 64],
  speed40: [112, 96, 48, 64],
  speed80: [160, 96, 48, 64],
  speed90: [208, 96, 48, 64],
  ad0: [0, 160, 128, 64],
  ad1: [128, 160, 128, 64],
  chain: [0, 224, 32, 32],
  plank: [32, 224, 32, 32],
  hedge: [64, 224, 32, 32],
  lattice: [96, 224, 32, 32],
  news: [128, 224, 32, 32],
  ad2: [160, 224, 96, 32],
});
export const TILE_IDS = Object.freeze({ chain: 0, plank: 1, hedge: 2, lattice: 3 });
const INSET = 0.75; // px kept clear at rect borders (mip bleed)
export function atlasUV(name) {
  const r = ATLAS[name];
  return [(r[0] + INSET) / ATLAS_SIZE, (r[1] + INSET) / ATLAS_SIZE, (r[0] + r[2] - INSET) / ATLAS_SIZE, (r[1] + r[3] - INSET) / ATLAS_SIZE];
}
const WHITE_U = 8 / ATLAS_SIZE, WHITE_V = 8 / ATLAS_SIZE;

export const FX = Object.freeze({
  NONE: 0, // sun + ambient
  NIGHT: 1, // + emissive at night (p0 = strength * 64)
  SIGNAL: 2, // traffic-signal lamp: p0 = offset seconds, p1 = group, p2 = lamp (0 R, 1 Y, 2 G, 3 walk, 4 hand, 5 far dot)
  SIGN: 3, // retro-reflective sign face (stays readable at night)
  BRIGHT: 4, // unlit, full bright
  TILE: 5, // tiling atlas cell: p0 = TILE_IDS, uv in tile units
  LINE: 6, // camera-facing thick line (normal = line direction, uv = side, half width in metres)
  BLINK: 7, // blinking beacon (aircraft warning light)
});

// Palette (sRGB hex). Vancouver: dark green downtown poles, galvanised steel elsewhere, yellow signal heads.
export const COL = Object.freeze({
  galv: 0x8e969b, poleGreen: 0x27352e, poleBlack: 0x1d2022, steel: 0x6f777c, concrete: 0xb5b0a4, concreteDark: 0x8c887e,
  wood: 0x5e4a36, woodDark: 0x48382a, signal: 0xd9a514, black: 0x141618, lensOff: 0x2a2f33,
  sodium: 0xffb75e, led: 0xdfeaff, signBack: 0x7d858a, signWhite: 0xf2f2ee, bladeGreen: 0x0c6b3c, bladeBlue: 0x1450a8,
  guideGreen: 0x0a5c36, red: 0xc1271d, hydrant: 0xc92a1f, mailRed: 0xb8221b, glass: 0x9fc0c8, glassDark: 0x1b262e,
  rubber: 0x101112, binGreen: 0x24352b, planter: 0xa9a59a, shrub: 0x2f6b34, hedge: 0x2c5e2e, fence: 0x9a7f5d,
  craneYellow: 0xe0a818, craneRed: 0xb3261c, counter: 0x8a8a86, cone: 0xf06a1a, transformer: 0x77807f, wire: 0x17191b,
  bench: 0x6b4a2f, skin: 0xd9a986, shirt: 0x2d5fa8, pants: 0x2a2d36,
});

// ------------------------------------------------------------------------------------------- writer
export class PropWriter {
  /** vCap/iCap = fixed capacity (one batch slot). Writes beyond it set `overflow` and are dropped. */
  constructor(vCap = 1024, iCap = 2048) {
    this.vCap = vCap;
    this.iCap = iCap;
    this.pos = new Float32Array(vCap * 3);
    this.nrm = new Int8Array(vCap * 4);
    this.col = new Uint8Array(vCap * 4);
    this.uv = new Float32Array(vCap * 2);
    this.fx = new Uint8Array(vCap * 4);
    this.idx = new Uint16Array(iCap);
    this.ox = 0;
    this.oz = 0;
    this.oy = 0;
    this._tx = 0; this._ty = 0; this._tz = 0; this._c = 1; this._s = 0;
    this._r = 255; this._g = 255; this._b = 255; this._layer = 0;
    this._shade = 127;
    this._ao = true;
    this._tilt = 0;
    this._f0 = 0; this._f1 = 0; this._f2 = 0; this._f3 = 0;
    this.reset();
  }
  reset() {
    this.nv = 0;
    this.ni = 0;
    this.overflow = false;
    this.min = [Infinity, Infinity, Infinity];
    this.max = [-Infinity, -Infinity, -Infinity];
  }
  /** Output origin: positions are stored relative to (ox, oy, oz). */
  origin(ox, oy, oz) {
    this.ox = ox; this.oy = oy; this.oz = oz;
    return this;
  }
  /** Transform of the prop written next: world position + compass yaw (rad). */
  place(x, y, z, yaw = 0) {
    this._tx = x; this._ty = y; this._tz = z;
    this._c = Math.cos(yaw); this._s = Math.sin(yaw);
    this.fxKind(0);
    this._layer = 0;
    this._shade = 127;
    this._ao = true;
    this._tilt = 0;
    return this;
  }
  /** Shear the prop along its forward axis: k = metres of rise per metre forward (cars parked on a hill). */
  tilt(k) {
    this._tilt = k;
    return this;
  }
  color(hex) {
    this._r = (hex >> 16) & 255; this._g = (hex >> 8) & 255; this._b = hex & 255;
    return this;
  }
  shade(v) {
    this._shade = v < 0 ? 0 : v > 127 ? 127 : v | 0;
    return this;
  }
  fxKind(kind, p0 = 0, p1 = 0, p2 = 0) {
    this._f0 = kind; this._f1 = p0; this._f2 = p1; this._f3 = p2;
    return this;
  }
  mark() {
    return { nv: this.nv, ni: this.ni };
  }
  rollback(m) {
    this.nv = m.nv;
    this.ni = m.ni;
    this.overflow = false;
  }
  /** Copy of the written data (and reset). */
  flush() {
    const nv = this.nv, ni = this.ni;
    const out = {
      nv, ni,
      pos: this.pos.slice(0, nv * 3), nrm: this.nrm.slice(0, nv * 4), col: this.col.slice(0, nv * 4),
      uv: this.uv.slice(0, nv * 2), fx: this.fx.slice(0, nv * 4), idx: this.idx.slice(0, ni),
      min: nv ? this.min.slice() : [0, 0, 0], max: nv ? this.max.slice() : [0, 0, 0],
    };
    this.reset();
    return out;
  }

  /** Vertex in prop-local coordinates. */
  v(lx, ly, lz, nx, ny, nz, u = WHITE_U, v = WHITE_V) {
    if (this.nv >= this.vCap) {
      this.overflow = true;
      return 0;
    }
    const i = this.nv++;
    const c = this._c, s = this._s;
    const x = this._tx + lx * c - lz * s - this.ox;
    const y = this._ty + ly - lz * this._tilt - this.oy;
    const z = this._tz + lx * s + lz * c - this.oz;
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    const mn = this.min, mx = this.max;
    if (x < mn[0]) mn[0] = x;
    if (y < mn[1]) mn[1] = y;
    if (z < mn[2]) mn[2] = z;
    if (x > mx[0]) mx[0] = x;
    if (y > mx[1]) mx[1] = y;
    if (z > mx[2]) mx[2] = z;
    this.nrm[i4] = Math.round((nx * c - nz * s) * 127);
    this.nrm[i4 + 1] = Math.round(ny * 127);
    this.nrm[i4 + 2] = Math.round((nx * s + nz * c) * 127);
    this.nrm[i4 + 3] = this._ao && ly < 0.3 ? (this._shade * 0.68) | 0 : this._shade; // darker where props meet the ground
    this.col[i4] = this._r; this.col[i4 + 1] = this._g; this.col[i4 + 2] = this._b; this.col[i4 + 3] = this._layer;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    this.fx[i4] = this._f0; this.fx[i4 + 1] = this._f1; this.fx[i4 + 2] = this._f2; this.fx[i4 + 3] = this._f3;
    return i;
  }
  _push(a, b, c) {
    if (this.ni + 3 > this.iCap) {
      this.overflow = true;
      return;
    }
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
  /** Triangle wound to face along the stored normal of vertex a. */
  tri(a, b, c) {
    if (this.overflow) return;
    const p = this.pos, n = this.nrm;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const d = (uy * vz - uz * vy) * n[a * 4] + (uz * vx - ux * vz) * n[a * 4 + 1] + (ux * vy - uy * vx) * n[a * 4 + 2];
    if (d >= 0) this._push(a, b, c);
    else this._push(a, c, b);
  }
  quad(a, b, c, d) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  // --------------------------------------------------------------------------------- primitives
  /** Flat quad from four local points (perimeter order) with one normal. uvr = [u0,v0,u1,v1] mapped a,b,c,d = TL,TR,BR,BL. */
  face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uvr = null) {
    let nx = (by - ay) * (dz - az) - (bz - az) * (dy - ay);
    let ny = (bz - az) * (dx - ax) - (bx - ax) * (dz - az);
    let nz = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    let i0;
    if (uvr) {
      i0 = this.v(ax, ay, az, nx, ny, nz, uvr[0], uvr[1]);
      this.v(bx, by, bz, nx, ny, nz, uvr[2], uvr[1]);
      this.v(cx, cy, cz, nx, ny, nz, uvr[2], uvr[3]);
      this.v(dx, dy, dz, nx, ny, nz, uvr[0], uvr[3]);
    } else {
      i0 = this.v(ax, ay, az, nx, ny, nz);
      this.v(bx, by, bz, nx, ny, nz);
      this.v(cx, cy, cz, nx, ny, nz);
      this.v(dx, dy, dz, nx, ny, nz);
    }
    if (this.overflow) return;
    this._push(i0, i0 + 1, i0 + 2);
    this._push(i0, i0 + 2, i0 + 3);
  }
  /** Axis-aligned box. skip: bit0 bottom, bit1 top, bit2 -x, bit3 +x, bit4 -z, bit5 +z. */
  box(x0, y0, z0, x1, y1, z1, skip = 1) {
    if (!(skip & 2)) this.face(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0);
    if (!(skip & 1)) this.face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    if (!(skip & 4)) this.face(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1);
    if (!(skip & 8)) this.face(x1, y1, z1, x1, y0, z1, x1, y0, z0, x1, y1, z0);
    if (!(skip & 16)) this.face(x1, y1, z0, x1, y0, z0, x0, y0, z0, x0, y1, z0);
    if (!(skip & 32)) this.face(x0, y1, z1, x0, y0, z1, x1, y0, z1, x1, y1, z1);
  }
  /** Box whose top rectangle differs from the bottom one (cabins, tapered housings). Sides + top. */
  taper(x0, z0, x1, z1, y0, X0, Z0, X1, Z1, y1, top = true) {
    if (top) this.face(X0, y1, Z0, X0, y1, Z1, X1, y1, Z1, X1, y1, Z0);
    this.face(X0, y1, Z0, x0, y0, z0, x0, y0, z1, X0, y1, Z1);
    this.face(X1, y1, Z1, x1, y0, z1, x1, y0, z0, X1, y1, Z0);
    this.face(X1, y1, Z0, x1, y0, z0, x0, y0, z0, X0, y1, Z0);
    this.face(X0, y1, Z1, x0, y0, z1, x1, y0, z1, X1, y1, Z1);
  }
  /** Vertical tapered n-gon column around (cx, cz). cap = add a top face. */
  prism(cx, cz, y0, y1, r0, r1, sides = 6, cap = false) {
    const step = (Math.PI * 2) / sides;
    for (let k = 0; k < sides; k++) {
      const a0 = k * step, a1 = a0 + step;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      this.face(cx + c1 * r1, y1, cz + s1 * r1, cx + c1 * r0, y0, cz + s1 * r0, cx + c0 * r0, y0, cz + s0 * r0, cx + c0 * r1, y1, cz + s0 * r1);
    }
    if (cap) {
      const c = this.v(cx, y1, cz, 0, 1, 0);
      for (let k = 0; k <= sides; k++) this.v(cx + Math.cos(k * step) * r1, y1, cz + Math.sin(k * step) * r1, 0, 1, 0);
      for (let k = 0; k < sides; k++) this.tri(c, c + 1 + k, c + 2 + k);
    }
  }
  /** Square tube between two local points (4 side faces, no caps). hw/hh = half width / half height. */
  beam(ax, ay, az, bx, by, bz, hw, hh = hw) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    // side = d x up (or x axis for vertical beams), up2 = side x d
    let sx = dz, sy = 0, sz = -dx;
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-3) { sx = 1; sz = 0; sl = 1; }
    sx /= sl; sz /= sl;
    const ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx;
    const o = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [p, q] = o[k], [r, t] = o[(k + 1) % 4];
      const x0 = sx * hw * p + ux * hh * q, y0 = sy * hw * p + uy * hh * q, z0 = sz * hw * p + uz * hh * q;
      const x1 = sx * hw * r + ux * hh * t, y1 = sy * hw * r + uy * hh * t, z1 = sz * hw * r + uz * hh * t;
      this.face(ax + x0, ay + y0, az + z0, bx + x0, by + y0, bz + z0, bx + x1, by + y1, bz + z1, ax + x1, ay + y1, az + z1);
    }
  }
  /**
   * Vertical plate centred at (cx, cy, cz) facing the local direction `ang` (0 = forward/-Z, PI/2 = +X).
   * Front gets the uv rect (or plain colour), the back `backHex` (null = no back face).
   */
  plate(cx, cy, cz, w, h, ang = 0, uvr = null, backHex = COL.signBack) {
    const nx = Math.sin(ang), nz = -Math.cos(ang);
    const rx = nz, rz = -nx; // viewer's right when looking at the front
    const hw = w / 2, hh = h / 2;
    const ax = cx - rx * hw, az = cz - rz * hw, bx = cx + rx * hw, bz = cz + rz * hw;
    const i0 = uvr ? this.v(ax, cy + hh, az, nx, 0, nz, uvr[0], uvr[1]) : this.v(ax, cy + hh, az, nx, 0, nz);
    if (uvr) {
      this.v(bx, cy + hh, bz, nx, 0, nz, uvr[2], uvr[1]);
      this.v(bx, cy - hh, bz, nx, 0, nz, uvr[2], uvr[3]);
      this.v(ax, cy - hh, az, nx, 0, nz, uvr[0], uvr[3]);
    } else {
      this.v(bx, cy + hh, bz, nx, 0, nz);
      this.v(bx, cy - hh, bz, nx, 0, nz);
      this.v(ax, cy - hh, az, nx, 0, nz);
    }
    this.quad(i0, i0 + 1, i0 + 2, i0 + 3);
    if (backHex !== null) {
      const r = this._r, g = this._g, b = this._b, f0 = this._f0, f1 = this._f1, f2 = this._f2, f3 = this._f3, ly = this._layer;
      this.color(backHex).fxKind(0);
      this._layer = 0;
      const e = 0.012;
      const j = this.v(ax - nx * e, cy + hh, az - nz * e, -nx, 0, -nz);
      this.v(bx - nx * e, cy + hh, bz - nz * e, -nx, 0, -nz);
      this.v(bx - nx * e, cy - hh, bz - nz * e, -nx, 0, -nz);
      this.v(ax - nx * e, cy - hh, az - nz * e, -nx, 0, -nz);
      this.quad(j, j + 1, j + 2, j + 3);
      this._r = r; this._g = g; this._b = b;
      this.fxKind(f0, f1, f2, f3);
      this._layer = ly;
    }
  }
  /** Regular n-gon plate (stop sign) facing `ang`, uv taken from the rect by position. */
  ngon(cx, cy, cz, radius, sides, ang, uvr, backHex = COL.signBack) {
    const nx = Math.sin(ang), nz = -Math.cos(ang);
    const rx = nz, rz = -nx;
    const um = (uvr[0] + uvr[2]) / 2, vm = (uvr[1] + uvr[3]) / 2, ud = (uvr[2] - uvr[0]) / 2, vd = (uvr[3] - uvr[1]) / 2;
    const c = this.v(cx, cy, cz, nx, 0, nz, um, vm);
    const off = Math.PI / sides;
    for (let k = 0; k <= sides; k++) {
      const a = off + (k / sides) * Math.PI * 2;
      const px = Math.cos(a), py = Math.sin(a);
      this.v(cx + rx * px * radius, cy + py * radius, cz + rz * px * radius, nx, 0, nz, um + px * ud, vm - py * vd);
    }
    for (let k = 0; k < sides; k++) this.tri(c, c + 1 + k, c + 2 + k);
    if (backHex !== null) {
      const r = this._r, g = this._g, b = this._b, f0 = this._f0;
      this.color(backHex).fxKind(0);
      const e = 0.012;
      const j = this.v(cx - nx * e, cy, cz - nz * e, -nx, 0, -nz);
      for (let k = 0; k <= sides; k++) {
        const a = off + (k / sides) * Math.PI * 2;
        this.v(cx + rx * Math.cos(a) * radius - nx * e, cy + Math.sin(a) * radius, cz + rz * Math.cos(a) * radius - nz * e, -nx, 0, -nz);
      }
      for (let k = 0; k < sides; k++) this.tri(j, j + 1 + k, j + 2 + k);
      this._r = r; this._g = g; this._b = b;
      this.fxKind(f0);
    }
  }
  /**
   * Camera-facing thick line between two local points (2 triangles). hw = half width in metres.
   * thin = 1: a hair line (wire) that the shader dithers away with distance instead of keeping it at its
   * minimum pixel width (five 1.2 px wires side by side read as a heavy black bar from far away).
   */
  line(ax, ay, az, bx, by, bz, hw, thin = 0) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    const f0 = this._f0, f1 = this._f1, f2 = this._f2, f3 = this._f3, ao = this._ao;
    this.fxKind(FX.LINE, thin);
    this._ao = false;
    const i0 = this.v(ax, ay, az, dx, dy, dz, -1, hw);
    this.v(ax, ay, az, dx, dy, dz, 1, hw);
    this.v(bx, by, bz, dx, dy, dz, 1, hw);
    this.v(bx, by, bz, dx, dy, dz, -1, hw);
    if (!this.overflow) {
      // the shader expands along cross(direction, view): this order is the front-facing one
      this._push(i0, i0 + 2, i0 + 1);
      this._push(i0, i0 + 3, i0 + 2);
    }
    this.fxKind(f0, f1, f2, f3);
    this._ao = ao;
  }
  /** Rectangle in tile-texture space (FX.TILE): vertical wall from (ax, az) to (bx, bz), y0..y1, both sides. */
  tileWall(ax, az, bx, bz, y0, y1, tileId, tileSize = 1) {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    const u1 = len / tileSize, v1 = (y1 - y0) / tileSize;
    this.fxKind(FX.TILE, tileId);
    for (const s of [1, -1]) {
      const i0 = this.v(ax, y1, az, nx * s, 0, nz * s, 0, 0);
      this.v(bx, y1, bz, nx * s, 0, nz * s, u1, 0);
      this.v(bx, y0, bz, nx * s, 0, nz * s, u1, v1);
      this.v(ax, y0, az, nx * s, 0, nz * s, 0, v1);
      this.quad(i0, i0 + 1, i0 + 2, i0 + 3);
    }
    this.fxKind(0);
  }
}

// ------------------------------------------------------------------------------------- street lights
/** Lamp head position of a street light: [metres forward of the pole, height above its base]. */
export function lampOffset(o) {
  const h = o.h ?? 9.2, arm = o.arm ?? 2.4;
  if (o.style === 3) return [0, h + 0.1];
  return [arm + 0.3, h + 0.38];
}

function lightArm(w, h, arm, dir, poleHex, lampHex) {
  // two-segment arm rising from the pole top towards -Z * dir, cobra head at its end
  const z1 = -dir * arm * 0.45, z2 = -dir * arm;
  w.color(poleHex).shade(118);
  w.beam(0, h - 0.35, 0, 0, h + 0.3, z1, 0.045);
  w.beam(0, h + 0.3, z1, 0, h + 0.42, z2, 0.045);
  const za = z2 + dir * 0.08, zb = z2 - dir * 0.68;
  w.shade(124);
  w.box(-0.17, h + 0.34, Math.min(za, zb), 0.17, h + 0.5, Math.max(za, zb), 1);
  // lens underneath (emissive at night)
  w.color(lampHex).fxKind(FX.NIGHT, 160);
  const l0 = z2 - dir * 0.08, l1 = z2 - dir * 0.6;
  w.face(-0.13, h + 0.335, Math.min(l0, l1), 0.13, h + 0.335, Math.min(l0, l1), 0.13, h + 0.335, Math.max(l0, l1), -0.13, h + 0.335, Math.max(l0, l1));
  w.fxKind(0);
}

/**
 * o = { h (pole height), arm (reach), style: 0 cobra, 1 davit (highway), 2 double arm, 3 post-top lantern,
 *       pole (hex), lamp (hex), base (0|1: flange box) }
 */
function streetLight(w, o) {
  const h = o.h ?? 9.2, arm = o.arm ?? 2.4, pole = o.pole ?? COL.galv, lamp = o.lamp ?? COL.sodium;
  w.color(pole).shade(112);
  if (o.base !== 0) w.box(-0.17, 0, -0.17, 0.17, 0.3, 0.17, 1);
  if (o.style === 3) {
    w.prism(0, 0, 0.3, h - 0.25, 0.075, 0.06, 5);
    w.color(COL.poleBlack).box(-0.2, h - 0.25, -0.2, 0.2, h - 0.17, 0.2, 0);
    w.color(lamp).fxKind(FX.NIGHT, 150);
    w.taper(-0.17, -0.17, 0.17, 0.17, h - 0.17, -0.22, -0.22, 0.22, 0.22, h + 0.3, false);
    w.fxKind(0).color(COL.poleBlack);
    w.taper(-0.26, -0.26, 0.26, 0.26, h + 0.3, -0.04, -0.04, 0.04, 0.04, h + 0.52, true);
    return;
  }
  w.prism(0, 0, 0.3, h, o.style === 1 ? 0.13 : 0.11, 0.065, 6);
  lightArm(w, h, arm, 1, pole, lamp);
  if (o.style === 2) lightArm(w, h, arm, -1, pole, lamp);
}

/** Cheap far version: three camera-facing lines. */
function streetLightFar(w, o) {
  const h = o.h ?? 9.2, arm = o.arm ?? 2.4;
  w.color(o.pole ?? COL.galv).shade(96);
  if (o.style === 3) {
    w.line(0, 0, 0, 0, h + 0.4, 0, 0.08);
    return;
  }
  w.line(0, 0, 0, 0, h, 0, 0.09);
  w.line(0, h - 0.2, 0, 0, h + 0.42, -arm - 0.6, 0.07);
  if (o.style === 2) w.line(0, h - 0.2, 0, 0, h + 0.42, arm + 0.6, 0.07);
}

// ----------------------------------------------------------------------------------------- signals
const HEAD_W = 0.36, HEAD_H = 1.08, HEAD_D = 0.24, LAMP_R = 0.125;
const LAMP_HEX = [0xff2a1e, 0xffb516, 0x20e070];

/** 3-lamp vertical head centred at (x, yc, z), lamps facing forward (-Z). */
function signalHead(w, x, yc, z, off, group, backplate) {
  w.fxKind(0).shade(120);
  if (backplate) {
    w.color(COL.black);
    w.plate(x, yc, z + HEAD_D * 0.3, HEAD_W + 0.28, HEAD_H + 0.28, 0, null, COL.signal);
  }
  w.color(COL.signal);
  w.box(x - HEAD_W / 2, yc - HEAD_H / 2, z - HEAD_D / 2, x + HEAD_W / 2, yc + HEAD_H / 2, z + HEAD_D / 2, 0);
  // black face so the lamps read clearly against the yellow housing
  w.color(COL.black).plate(x, yc, z - HEAD_D / 2 - 0.006, HEAD_W - 0.05, HEAD_H - 0.05, 0, null, null);
  const uvr = atlasUV('lamp');
  for (let k = 0; k < 3; k++) {
    const ly = yc + (1 - k) * 0.34;
    w.color(LAMP_HEX[k]).fxKind(FX.SIGNAL, off, group, k);
    w.plate(x, ly, z - HEAD_D / 2 - 0.015, LAMP_R * 2.1, LAMP_R * 2.1, 0, uvr, null);
  }
  w.fxKind(0);
}

/** Pedestrian head (walk / hand) centred at (x, yc, z) facing local angle ang; grp = vehicle group it runs with. */
function pedHead(w, x, yc, z, ang, off, grp) {
  const nx = Math.sin(ang), nz = -Math.cos(ang);
  w.color(COL.black).fxKind(0).shade(118);
  w.box(x - 0.16, yc - 0.27, z - 0.16, x + 0.16, yc + 0.27, z + 0.16, 0);
  w.color(0xff6a1a).fxKind(FX.SIGNAL, off, grp, 4);
  w.plate(x + nx * 0.17, yc + 0.125, z + nz * 0.17, 0.23, 0.23, ang, atlasUV('hand'), null);
  w.color(0xf4f6ff).fxKind(FX.SIGNAL, off, grp, 3);
  w.plate(x + nx * 0.17, yc - 0.125, z + nz * 0.17, 0.23, 0.23, ang, atlasUV('walk'), null);
  w.fxKind(0);
}

/**
 * Mast-arm signal. Stands at the far right corner of an approach; lamps face forward (-Z) towards the
 * arriving traffic. The model faces the driver, so the driver's left is the model's +X: the arm reaches +X.
 * o = { arm (m), heads (1..3 on the arm), off (signal offset s), group (0|1), pole (hex), text (uv rect|null),
 *       blade (hex), ped (bool) }
 */
function signalMast(w, o) {
  const arm = o.arm ?? 6, heads = o.heads ?? 2, off = o.off ?? 0, group = o.group ?? 0, pole = o.pole ?? COL.galv;
  const armY = 6.25;
  w.color(pole).shade(112);
  w.box(-0.24, 0, -0.24, 0.24, 0.35, 0.24, 1);
  w.prism(0, 0, 0.35, 6.75, 0.15, 0.1, 6, true);
  w.shade(120);
  w.beam(0, armY - 0.1, 0, arm, armY + 0.22, 0, 0.07, 0.085);
  w.beam(0, 5.2, 0, arm * 0.35, armY + 0.02, 0, 0.035); // brace
  for (let k = 0; k < heads; k++) {
    const x = heads === 1 ? arm - 0.5 : arm - 0.5 - (k * (arm - 2.6)) / Math.max(1, heads - 1);
    signalHead(w, x, 6.05, -0.2, off, group, true);
  }
  // post-mounted head for the near lane + pedestrians
  signalHead(w, 0.46, 3.45, -0.05, off, group, false);
  if (o.ped !== false) {
    pedHead(w, -0.34, 2.7, -0.05, 0, off, group); // facing along our road: runs with our group
    pedHead(w, 0.02, 2.7, 0.36, Math.PI / 2, off, group ^ 1); // facing across our road: runs with the cross group
  }
  if (o.text) {
    // overhead street-name blade on the arm (cross street)
    w.color(o.blade ?? COL.bladeBlue).fxKind(FX.SIGN);
    w._layer = 255;
    w.plate(arm * 0.3 + 0.4, armY + 0.55, -0.1, 2.2, 0.42, 0, o.text, COL.signBack);
    w._layer = 0;
    w.fxKind(0);
  }
}

function signalMastFar(w, o) {
  const arm = o.arm ?? 6, heads = o.heads ?? 2;
  w.color(o.pole ?? COL.galv).shade(96);
  w.line(0, 0, 0, 0, 6.75, 0, 0.12);
  w.line(0, 6.2, 0, arm, 6.45, 0, 0.08);
  // one live dot per head
  w.fxKind(FX.SIGNAL, o.off ?? 0, o.group ?? 0, 5);
  w.color(0xffffff);
  for (let k = 0; k < heads; k++) {
    const x = heads === 1 ? arm - 0.5 : arm - 0.5 - (k * (arm - 2.6)) / Math.max(1, heads - 1);
    w.plate(x, 6.05, -0.35, 0.5, 0.9, 0, atlasUV('lamp'), null);
  }
  w.fxKind(0);
}

// ------------------------------------------------------------------------------------------- signs
function post(w, h, hex = COL.galv) {
  w.color(hex).shade(110);
  w.box(-0.032, 0, -0.032, 0.032, h, 0.032, 1);
}

/** Two street-name blades on top of a post at height y: own street along the road, cross street across it. */
function blades(w, y, o) {
  const hex = o.blade ?? COL.bladeGreen;
  w.fxKind(FX.SIGN);
  if (o.text) {
    // own street name: readable when travelling along the cross street => plate faces +-X
    for (const a of [Math.PI / 2, -Math.PI / 2]) {
      w.color(hex);
      w._layer = 255;
      w.plate(Math.sin(a) * 0.02, y, 0, 0.95, 0.21, a, o.text, null);
    }
  }
  if (o.text2) {
    for (const a of [0, Math.PI]) {
      w.color(hex);
      w._layer = 255;
      w.plate(0, y + 0.24, -Math.cos(a) * 0.02, 0.95, 0.21, a, o.text2, null);
    }
  }
  w._layer = 0;
  w.fxKind(0);
}

/** o = { allway (bool), text, text2 (uv rects for blades on top), blade (hex) } */
function stopSign(w, o) {
  const blade = o.text || o.text2;
  post(w, blade ? 3.15 : 2.55);
  w.color(0xffffff).fxKind(FX.SIGN).shade(127);
  w._ao = false;
  w.ngon(0, 2.1, -0.045, 0.39, 8, 0, atlasUV('stop'));
  if (o.allway) w.plate(0, 1.58, -0.045, 0.46, 0.17, 0, atlasUV('allway'));
  if (blade) blades(w, 2.78, o);
  w.fxKind(0);
}

function bladePost(w, o) {
  post(w, 3.2, o.pole ?? COL.galv);
  w._ao = false;
  blades(w, 2.85, o);
}

/** o = { kmh } */
function speedSign(w, o) {
  post(w, 2.75);
  const name = 'speed' + (o.kmh ?? 50);
  w.color(0xffffff).fxKind(FX.SIGN);
  w._ao = false;
  w.plate(0, 2.3, -0.045, 0.6, 0.8, 0, atlasUV(ATLAS[name] ? name : 'speed50'));
  w.fxKind(0);
}

/** One-way arrow facing the side street. o = { left (bool): arrow points to the viewer's left } */
function oneWaySign(w, o) {
  post(w, 2.75);
  const r = atlasUV('oneway');
  const uvr = o.left ? [r[2], r[1], r[0], r[3]] : r;
  w.color(0xffffff).fxKind(FX.SIGN);
  w._ao = false;
  w.plate(0, 2.4, -0.045, 0.9, 0.3, 0, uvr);
  w.fxKind(0);
}

/** Yellow diamond curve warning. o = { left (bool) } */
function curveSign(w, o) {
  post(w, 2.7);
  const r = atlasUV('curve');
  const uvr = o.left ? [r[2], r[1], r[0], r[3]] : r;
  w.color(0xffffff).fxKind(FX.SIGN);
  w._ao = false;
  // the atlas cell already contains the diamond on a transparent background
  w.plate(0, 2.2, -0.045, 0.95, 0.95, 0, uvr);
  w.fxKind(0);
}

/**
 * Overhead guide sign: two posts either side of the carriageway and a green panel.
 * o = { span (m between posts), text, text2 (uv rects) }  origin = right post, sign faces forward (-Z),
 * the far post stands at +X = span  (the model faces the driver: driver's left is +X).
 */
function guideSign(w, o) {
  const span = o.span ?? 12;
  w.color(COL.galv).shade(112);
  for (const x of [0, span]) {
    w.box(x - 0.3, 0, -0.3, x + 0.3, 0.5, 0.3, 1);
    w.prism(x, 0, 0.5, 7.9, 0.17, 0.14, 6, true);
  }
  w.shade(120);
  w.beam(0, 7.55, 0, span, 7.55, 0, 0.09);
  w.beam(0, 6.2, 0, span, 6.2, 0, 0.09);
  const n = Math.max(2, Math.round(span / 3));
  for (let k = 0; k < n; k++) {
    const x0 = (span * k) / n, x1 = (span * (k + 1)) / n;
    w.line(x0, k & 1 ? 7.55 : 6.2, 0, x1, k & 1 ? 6.2 : 7.55, 0, 0.035);
  }
  const pw = Math.min(span - 1.2, 6.4), ph = 2.5, cx = span / 2, cy = 6.9;
  w.color(0xe8ece8).shade(127).fxKind(FX.SIGN);
  w._ao = false;
  w.plate(cx, cy, -0.16, pw, ph, 0, null, COL.signBack);
  w.color(COL.guideGreen);
  w.plate(cx, cy, -0.175, pw - 0.16, ph - 0.16, 0, null, null);
  w._layer = 255;
  if (o.text) w.plate(cx, cy + 0.5, -0.19, pw - 0.7, 0.8, 0, o.text, null);
  if (o.text2) w.plate(cx, cy - 0.55, -0.19, pw - 1.3, 0.62, 0, o.text2, null);
  w._layer = 0;
  w.fxKind(0);
}

/** Bus stop: sign pole and (o.shelter) a glass shelter behind it. Faces the road (forward = towards the kerb). */
function busStop(w, o) {
  post(w, 2.9, COL.galv);
  w.color(0xffffff).fxKind(FX.SIGN);
  w._ao = false;
  w.plate(0, 2.55, -0.29, 0.5, 0.66, Math.PI / 2, atlasUV('bus'), null);
  w.plate(0, 2.55, -0.29, 0.5, 0.66, -Math.PI / 2, atlasUV('bus'), null);
  w.fxKind(0);
  if (!o.shelter) return;
  w._ao = true;
  // shelter: 3.6 m long (along X), 1.4 m deep, open towards the road (-Z); stands 1.0 m behind the pole
  const x0 = 1.2, x1 = 4.8, z0 = 0.2, z1 = 1.6;
  w.color(COL.poleBlack).shade(116);
  for (const x of [x0, x1]) for (const z of [z0 + 0.05, z1]) w.box(x - 0.05, 0, z - 0.05, x + 0.05, 2.4, z + 0.05, 1);
  w.color(0x30383c).shade(124);
  w.box(x0 - 0.2, 2.4, z0 - 0.25, x1 + 0.2, 2.52, z1 + 0.15, 0);
  w.color(COL.glass).shade(112);
  w.plate((x0 + x1) / 2, 1.3, z1, x1 - x0 - 0.1, 1.9, 0, null, COL.glass);
  // illuminated ad panel closing one end
  w.color(0xffffff).fxKind(FX.NIGHT, 70);
  w.plate(x1, 1.25, (z0 + z1) / 2, z1 - z0 - 0.15, 1.75, Math.PI / 2, atlasUV(o.ad ? 'ad1' : 'ad0'), null);
  w.plate(x1, 1.25, (z0 + z1) / 2, z1 - z0 - 0.15, 1.75, -Math.PI / 2, atlasUV(o.ad ? 'ad0' : 'ad1'), null);
  w.fxKind(0).color(COL.bench).shade(110);
  w.box(x0 + 0.5, 0.42, z1 - 0.5, x1 - 0.6, 0.48, z1 - 0.12, 0);
}

// --------------------------------------------------------------------------------------- utilities
/** Wooden utility pole. o = { h, transformer (bool), lamp (0 | +1 | -1: lamp arm towards +-X), arms (1|2) }. Cross-arms run along local X. */
function utilityPole(w, o) {
  const h = o.h ?? 11;
  w.color(COL.wood).shade(108);
  w.prism(0, 0, 0, h, 0.17, 0.11, 5, true);
  w.color(COL.woodDark).shade(118);
  w.box(-1.25, h - 0.75, -0.06, 1.25, h - 0.63, 0.06, 0);
  if ((o.arms ?? 2) > 1) w.box(-0.9, h - 1.75, -0.06, 0.9, h - 1.63, 0.06, 0);
  w.color(0x9aa3a6);
  for (const x of [-1.15, -0.4, 0.4, 1.15]) w.box(x - 0.04, h - 0.63, -0.04, x + 0.04, h - 0.48, 0.04, 1);
  if (o.transformer) {
    w.color(COL.transformer).shade(116);
    w.prism(0.42, 0, h - 3.2, h - 2.2, 0.27, 0.27, 6, true);
    w.color(COL.woodDark).box(0, h - 2.75, -0.04, 0.42, h - 2.65, 0.04, 0);
  }
  if (o.lamp) {
    w.color(COL.galv).shade(118);
    const ls = o.lamp;
    w.beam(0, h - 2.6, 0, ls * 1.9, h - 2.2, 0, 0.04);
    w.box(Math.min(ls * 1.85, ls * 2.5), h - 2.3, -0.15, Math.max(ls * 1.85, ls * 2.5), h - 2.16, 0.15, 1);
    w.color(COL.sodium).fxKind(FX.NIGHT, 160);
    w.face(Math.min(ls * 1.95, ls * 2.45), h - 2.305, -0.11, Math.max(ls * 1.95, ls * 2.45), h - 2.305, -0.11, Math.max(ls * 1.95, ls * 2.45), h - 2.305, 0.11, Math.min(ls * 1.95, ls * 2.45), h - 2.305, 0.11);
    w.fxKind(0);
  }
}

/**
 * Sagging wires from this pole to the next one. o = { dx, dy, dz (vector to the next pole top, in the
 * model frame of THIS pole: place() the writer with yaw 0 and pass world deltas), h, sag }.
 */
function wireSpan(w, o) {
  const h = o.h ?? 11, sag = o.sag ?? 0.9;
  const ux = o.ax ?? 1, uz = o.az ?? 0; // unit cross-arm direction (world, both poles assumed parallel)
  w.color(COL.wire).shade(90);
  w._ao = false;
  const runs = [[-1.15, h - 0.5, 0.022, 1], [1.15, h - 0.5, 0.022, 1], [0.4, h - 0.5, 0.022, 0.9], [-0.85, h - 1.6, 0.045, 1.25], [0.0, h - 3.6, 0.06, 1.5]];
  for (const [lat, y, hw, sg] of runs) {
    let px = ux * lat, py = y, pz = uz * lat;
    for (let k = 1; k <= 3; k++) {
      const t = k / 3;
      const x = ux * lat + o.dx * t, z = uz * lat + o.dz * t;
      const yy = y + o.dy * t - sag * sg * 4 * t * (1 - t);
      w.line(px, py, pz, x, yy, z, hw, 1);
      px = x; py = yy; pz = z;
    }
  }
}

// ----------------------------------------------------------------------------------- small furniture
function hydrant(w) {
  w.color(COL.hydrant).shade(120);
  w.prism(0, 0, 0, 0.08, 0.17, 0.17, 6);
  w.prism(0, 0, 0.08, 0.52, 0.115, 0.115, 6);
  w.prism(0, 0, 0.52, 0.68, 0.135, 0.06, 6, true);
  w.box(-0.03, 0.68, -0.03, 0.03, 0.75, 0.03, 1);
  w.color(0xd8d8d2);
  w.box(-0.2, 0.36, -0.05, 0.2, 0.47, 0.05, 1); // side nozzles
  w.box(-0.06, 0.33, -0.2, 0.06, 0.45, -0.1, 1);
}
function mailbox(w) {
  w.color(0x2a2c2e).shade(110);
  for (const x of [-0.2, 0.2]) for (const z of [-0.18, 0.18]) w.box(x - 0.025, 0, z - 0.025, x + 0.025, 0.3, z + 0.025, 1);
  w.color(COL.mailRed).shade(122);
  w.box(-0.28, 0.3, -0.25, 0.28, 1.05, 0.25, 0);
  w.taper(-0.28, -0.25, 0.28, 0.25, 1.05, -0.28, -0.1, 0.28, 0.1, 1.28, true);
  w.color(0xf4f4f0).plate(0, 0.72, -0.255, 0.36, 0.14, 0, null, null);
  w.color(0x1a1c1e).plate(0, 1.0, -0.256, 0.4, 0.05, 0, null, null);
}
/** o = { hex } */
function newsBox(w, o) {
  w.color(0x25282a).shade(108);
  w.box(-0.06, 0, -0.06, 0.06, 0.45, 0.06, 1);
  w.color(o.hex ?? 0x1c5fb0).shade(122);
  w.box(-0.24, 0.45, -0.2, 0.24, 1.2, 0.2, 0);
  w.color(0xffffff).plate(0, 0.9, -0.205, 0.4, 0.4, 0, atlasUV('news'), null);
}
function bench(w) {
  w.color(0x25282a).shade(110);
  for (const x of [-0.7, 0.7]) {
    w.box(x - 0.03, 0, -0.22, x + 0.03, 0.44, 0.22, 1);
    w.box(x - 0.03, 0.44, 0.16, x + 0.03, 0.88, 0.22, 1);
  }
  w.color(COL.bench).shade(124);
  w.box(-0.85, 0.42, -0.24, 0.85, 0.48, 0.2, 0);
  w.box(-0.85, 0.56, 0.15, 0.85, 0.9, 0.2, 0);
}
function bin(w) {
  w.color(COL.binGreen).shade(118);
  w.taper(-0.26, -0.26, 0.26, 0.26, 0, -0.3, -0.3, 0.3, 0.3, 0.92, false);
  w.color(0x161a18);
  w.taper(-0.32, -0.32, 0.32, 0.32, 0.92, -0.2, -0.2, 0.2, 0.2, 1.08, true);
}
function bikeRack(w) {
  w.color(0x3a4044).shade(116);
  for (const x of [-0.8, 0, 0.8]) {
    w.box(x - 0.025, 0, -0.38, x + 0.025, 0.85, -0.33, 1);
    w.box(x - 0.025, 0, 0.33, x + 0.025, 0.85, 0.38, 1);
    w.box(x - 0.025, 0.8, -0.38, x + 0.025, 0.85, 0.38, 0);
  }
}
/** o = { tree (bool) } */
function planter(w, o) {
  w.color(COL.planter).shade(118);
  w.taper(-0.55, -0.55, 0.55, 0.55, 0, -0.65, -0.65, 0.65, 0.65, 0.6, false);
  w.color(0x3a2f25).face(-0.6, 0.55, -0.6, -0.6, 0.55, 0.6, 0.6, 0.55, 0.6, 0.6, 0.55, -0.6);
  w.color(COL.shrub).shade(110);
  w._ao = false;
  w.taper(-0.5, -0.5, 0.5, 0.5, 0.55, -0.62, -0.62, 0.62, 0.62, 0.95, false);
  w.shade(127).taper(-0.62, -0.62, 0.62, 0.62, 0.95, -0.2, -0.2, 0.2, 0.2, o && o.tree ? 1.7 : 1.3, true);
}
function bollard(w) {
  w.color(0x2a2d30).shade(116);
  w.prism(0, 0, 0, 0.82, 0.09, 0.08, 5, true);
  w.color(0xe8e6da).prism(0, 0, 0.6, 0.7, 0.092, 0.09, 5);
}
function cone(w) {
  w.color(0x1a1a1a).shade(110).box(-0.19, 0, -0.19, 0.19, 0.04, 0.19, 1);
  w.color(COL.cone).shade(124);
  w.prism(0, 0, 0.04, 0.72, 0.14, 0.03, 5, true);
  w.color(0xf4f4f0).prism(0, 0, 0.36, 0.5, 0.093, 0.068, 5);
}
/** Concrete (jersey) barrier, o.len metres long along local X. */
function barrier(w, o) {
  const l = (o.len ?? 3) / 2;
  w.color(COL.concrete).shade(116);
  w.taper(-l, -0.3, l, 0.3, 0, -l, -0.16, l, 0.16, 0.25, false);
  w.taper(-l, -0.16, l, 0.16, 0.25, -l, -0.09, l, 0.09, 0.82, true);
}
/** Chain-link fence along local X, o.len metres, 1.8 m high. */
function chainFence(w, o) {
  const l = (o.len ?? 12) / 2;
  w.color(0x8b9296).shade(112);
  const n = Math.max(1, Math.round((l * 2) / 3));
  for (let k = 0; k <= n; k++) {
    const x = -l + (2 * l * k) / n;
    w.box(x - 0.03, 0, -0.03, x + 0.03, 1.85, 0.03, 1);
  }
  w.line(-l, 1.82, 0, l, 1.82, 0, 0.025);
  w.color(0xc4cace).shade(127);
  w._ao = false;
  w.tileWall(-l, 0, l, 0, 0.03, 1.8, TILE_IDS.chain, 0.9);
}
/** Residential lot edge along local X: o.kind 0 plank fence, 1 hedge. o.len metres. */
function lotEdge(w, o) {
  const l = (o.len ?? 10) / 2;
  if (o.kind === 1) {
    w.color(0xffffff).shade(118);
    w.fxKind(FX.TILE, TILE_IDS.hedge);
    const h = o.h ?? 1.5, d = 0.45, u = (l * 2) / 1.4;
    // sides + top with the hedge texture in tile units
    const quadT = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, vv) => {
      const m = w.mark();
      w.face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, [0, 0, u, vv]);
      return m;
    };
    quadT(-l, h, -d, l, h, -d, l, 0, -d, -l, 0, -d, h / 1.4);
    quadT(l, h, d, -l, h, d, -l, 0, d, l, 0, d, h / 1.4);
    quadT(-l, h, d, l, h, d, l, h, -d, -l, h, -d, 0.6);
    quadT(-l, h, d, -l, h, -d, -l, 0, -d, -l, 0, d, h / 1.4);
    quadT(l, h, -d, l, h, d, l, 0, d, l, 0, -d, h / 1.4);
    w.fxKind(0);
    return;
  }
  w.color(COL.fence).shade(120);
  w.tileWall(-l, 0, l, 0, 0.05, o.h ?? 1.5, TILE_IDS.plank, 1.5);
  w.color(COL.woodDark).shade(108);
  const n = Math.max(1, Math.round((l * 2) / 2.4));
  for (let k = 0; k <= n; k++) {
    const x = -l + (2 * l * k) / n;
    w.box(x - 0.05, 0, -0.05, x + 0.05, (o.h ?? 1.5) + 0.08, 0.05, 1);
  }
}
/** Billboard on two legs, panel faces forward. o = { ad (0..2), w, h } */
function billboard(w, o) {
  const bw = o.w ?? 7.2, bh = o.h ?? 3.6, y0 = 5.2;
  w.color(COL.steel).shade(110);
  for (const x of [-bw * 0.3, bw * 0.3]) w.prism(x, 0.25, 0, y0 + bh, 0.16, 0.13, 5);
  w.shade(118).box(-bw / 2, y0 - 0.25, -0.35, bw / 2, y0 - 0.15, 0.05, 0);
  w.color(0x30363a).box(-bw / 2 - 0.08, y0 - 0.08, -0.02, bw / 2 + 0.08, y0 + bh + 0.08, 0.16, 0);
  w.color(0xffffff).fxKind(FX.NIGHT, 60);
  w._ao = false;
  w.plate(0, y0 + bh / 2, -0.03, bw, bh, 0, atlasUV(['ad0', 'ad1', 'ad2'][o.ad ?? 0] ?? 'ad0'), null);
  w.fxKind(0);
}

/** Tower crane. o = { h (hook height of the jib, m), jib (m), yaw handled by place() } */
function crane(w, o) {
  const h = o.h ?? 70, jib = o.jib ?? 45, cj = 14;
  w.color(COL.concreteDark).shade(110).box(-2.4, 0, -2.4, 2.4, 0.8, 2.4, 1);
  // lattice mast (alpha-tested tile) + corner chords as lines
  w.color(COL.craneYellow).shade(120);
  w._ao = false;
  const m = 0.95;
  w.tileWall(-m, -m, m, -m, 0.8, h, TILE_IDS.lattice, 1.9);
  w.tileWall(-m, m, m, m, 0.8, h, TILE_IDS.lattice, 1.9);
  w.tileWall(-m, -m, -m, m, 0.8, h, TILE_IDS.lattice, 1.9);
  w.tileWall(m, -m, m, m, 0.8, h, TILE_IDS.lattice, 1.9);
  // slewing unit + cab
  w.color(COL.craneYellow).shade(118).box(-1.3, h, -1.3, 1.3, h + 1.2, 1.3, 0);
  w.color(0xe9ecee).box(1.3, h - 0.9, -2.2, 2.6, h + 1.0, -0.4, 0);
  w.color(COL.glassDark).plate(1.95, h + 0.2, -2.21, 1.1, 0.9, 0, null, null);
  // jib (forward, -Z) and counter-jib (+Z)
  w.color(COL.craneYellow).shade(124);
  w.tileWall(0, -1.5, 0, -jib, h + 1.2, h + 2.5, TILE_IDS.lattice, 1.3);
  w.line(0, h + 1.2, -1.3, 0, h + 1.2, -jib, 0.12);
  w.line(0, h + 2.5, -1.3, 0, h + 2.5, -jib, 0.1);
  w.box(-0.7, h + 1.0, 1.3, 0.7, h + 1.5, cj, 0);
  w.color(COL.counter).shade(112).box(-0.9, h - 0.6, cj - 4, 0.9, h + 1.0, cj - 0.6, 0);
  // apex (cat head) + pendant lines
  w.color(COL.craneYellow);
  w.tileWall(0, -1.0, 0, 1.0, h + 1.2, h + 9.5, TILE_IDS.lattice, 1.3);
  w.line(0, h + 9.5, 0, 0, h + 2.5, -jib * 0.62, 0.05);
  w.line(0, h + 9.5, 0, 0, h + 2.5, -jib * 0.97, 0.05);
  w.line(0, h + 9.5, 0, 0, h + 1.5, cj - 1, 0.05);
  // hook line
  w.color(COL.black).line(0, h + 1.2, -jib * 0.7, 0, h - 22, -jib * 0.7, 0.04);
  w.box(-0.25, h - 23, -jib * 0.7 - 0.25, 0.25, h - 22, -jib * 0.7 + 0.25, 0);
  // aircraft warning beacons
  w.color(0xff2a1e).fxKind(FX.BLINK);
  w.box(-0.22, h + 9.5, -0.22, 0.22, h + 9.95, 0.22, 0);
  w.box(-0.2, h + 2.5, -jib - 0.2, 0.2, h + 2.9, -jib + 0.2, 0);
  w.fxKind(0);
}

// ------------------------------------------------------------------------------------- parked cars
/** Body styles: len, width, belt (belt line y), roof (y), cabin front/rear base + top (fractions of len from the nose). */
export const CAR_STYLES = Object.freeze([
  { name: 'sedan', len: 4.6, w: 1.8, belt: 0.92, roof: 1.42, cf: 0.3, cr: 0.86, tf: 0.42, tr: 0.74 },
  { name: 'hatch', len: 4.1, w: 1.76, belt: 0.92, roof: 1.46, cf: 0.3, cr: 0.98, tf: 0.42, tr: 0.9 },
  { name: 'suv', len: 4.7, w: 1.9, belt: 1.05, roof: 1.72, cf: 0.27, cr: 0.99, tf: 0.37, tr: 0.94 },
  { name: 'pickup', len: 5.5, w: 1.98, belt: 1.08, roof: 1.82, cf: 0.25, cr: 0.6, tf: 0.33, tr: 0.57 },
  { name: 'van', len: 5.1, w: 1.96, belt: 1.1, roof: 2.02, cf: 0.14, cr: 0.995, tf: 0.24, tr: 0.97 },
  { name: 'coupe', len: 4.4, w: 1.82, belt: 0.86, roof: 1.3, cf: 0.34, cr: 0.84, tf: 0.47, tr: 0.7 },
]);
export const CAR_COLORS = Object.freeze([
  0xe9eaec, 0xdadcdf, 0x1b1d20, 0x2a2d31, 0x8d9297, 0x6c7176, 0xb9bcc0, 0x7c1d1d, 0xa82220, 0x1f3f7a, 0x2a5b9c,
  0x24452f, 0x6b5a45, 0xc8b68e, 0x3a3f58, 0xd6d0c4, 0x9a3b1a, 0x4a6b7a,
]);

/** o = { style (index), hex }. Forward = -Z, origin on the ground under the centre. ~54 triangles. */
function parkedCar(w, o) {
  const s = CAR_STYLES[o.style ?? 0] ?? CAR_STYLES[0];
  const hl = s.len / 2, hw = s.w / 2, sill = 0.27;
  const zf = -hl, zr = hl;
  // dark underbody + wheels
  w.color(COL.rubber).shade(70);
  w._ao = false;
  w.box(-hw + 0.1, 0.06, zf + 0.25, hw - 0.1, sill, zr - 0.25, 1 | 2);
  const wr = 0.33;
  for (const z of [zf + s.len * 0.19, zr - s.len * 0.18]) {
    for (const sx of [-1, 1]) {
      const x = sx * (hw + 0.012);
      const c = w.v(x, wr, z, sx, 0, 0);
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        w.v(x, wr + Math.sin(a) * wr, z + Math.cos(a) * wr, sx, 0, 0);
      }
      for (let k = 0; k < 6; k++) w.tri(c, c + 1 + k, c + 2 + k);
    }
  }
  // body
  w.color(o.hex ?? 0x8d9297).shade(124);
  const nose = s.name === 'van' ? 0.02 : 0.07;
  w.taper(-hw, zf, hw, zr, sill, -hw + 0.03, zf + nose, hw - 0.03, zr - 0.04, s.belt, true);
  // greenhouse (glass sides, body-colour roof)
  const c0 = zf + s.len * s.cf, c1 = zf + s.len * s.cr, t0 = zf + s.len * s.tf, t1 = zf + s.len * s.tr;
  w.color(COL.glassDark).shade(127);
  w.taper(-hw + 0.06, c0, hw - 0.06, c1, s.belt, -hw + 0.2, t0, hw - 0.2, t1, s.roof, false);
  w.color(o.hex ?? 0x8d9297).shade(127);
  w.face(-hw + 0.2, s.roof, t0, -hw + 0.2, s.roof, t1, hw - 0.2, s.roof, t1, hw - 0.2, s.roof, t0);
  if (s.name === 'pickup') {
    // bed walls: darker inner floor
    w.color(0x1c1e20).shade(100);
    w.face(-hw + 0.12, s.belt + 0.005, c1 + 0.1, -hw + 0.12, s.belt + 0.005, zr - 0.12, hw - 0.12, s.belt + 0.005, zr - 0.12, hw - 0.12, s.belt + 0.005, c1 + 0.1);
  }
  // lights
  const ly = sill + (s.belt - sill) * 0.62;
  w.color(0xf3f0e2).shade(127);
  for (const sx of [-1, 1]) w.plate(sx * (hw - 0.32), ly, zf + nose * 0.45 - 0.012, 0.36, 0.14, 0, null, null);
  w.color(0xb01818);
  for (const sx of [-1, 1]) w.plate(sx * (hw - 0.3), ly + 0.03, zr - 0.02 + 0.012, 0.34, 0.14, Math.PI, null, null);
}

/** Far version: two boxes, 20 triangles. */
function parkedCarFar(w, o) {
  const s = CAR_STYLES[o.style ?? 0] ?? CAR_STYLES[0];
  const hl = s.len / 2, hw = s.w / 2;
  w._ao = false;
  w.color(o.hex ?? 0x8d9297).shade(118);
  w.box(-hw, 0.2, -hl, hw, s.belt, hl, 1);
  w.color(COL.glassDark).shade(127);
  const c0 = -hl + s.len * (s.cf + s.tf) / 2, c1 = -hl + s.len * (s.cr + s.tr) / 2;
  w.taper(-hw + 0.08, c0, hw - 0.08, c1, s.belt, -hw + 0.2, c0 + 0.1, hw - 0.2, c1 - 0.1, s.roof, false);
  w.color(o.hex ?? 0x8d9297);
  w.face(-hw + 0.2, s.roof, c0 + 0.1, -hw + 0.2, s.roof, c1 - 0.1, hw - 0.2, s.roof, c1 - 0.1, hw - 0.2, s.roof, c0 + 0.1);
}

// ------------------------------------------------------------------------- viewer-only scale helpers
/** 1.75 m standing figure (scale reference in tools/prop_viewer). */
function figure(w) {
  w.color(COL.pants).shade(118);
  w.box(-0.17, 0, -0.1, -0.02, 0.86, 0.1, 1);
  w.box(0.02, 0, -0.1, 0.17, 0.86, 0.1, 1);
  w.color(COL.shirt).box(-0.22, 0.86, -0.12, 0.22, 1.46, 0.12, 0);
  w.box(-0.31, 0.9, -0.07, -0.22, 1.44, 0.07, 0);
  w.box(0.22, 0.9, -0.07, 0.31, 1.44, 0.07, 0);
  w.color(COL.skin).box(-0.1, 1.5, -0.11, 0.1, 1.75, 0.11, 0);
}
/** 4.5 x 1.8 x 1.45 m car-sized box. */
function carBox(w) {
  w.color(0x5d6b7a).shade(120).box(-0.9, 0.2, -2.25, 0.9, 1.45, 2.25, 0);
}

export const MODELS = Object.freeze({
  streetLight, streetLightFar, signalMast, signalMastFar, stopSign, bladePost, speedSign, oneWaySign, curveSign,
  guideSign, busStop, utilityPole, wireSpan, hydrant, mailbox, newsBox, bench, bin, bikeRack, planter, bollard,
  cone, barrier, chainFence, lotEdge, billboard, crane, parkedCar, parkedCarFar, figure, carBox,
});
