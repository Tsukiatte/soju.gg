// Pure model builders of the poi system (no three, no DOM: runs in Node for tools/poi_models_test.mjs).
//
// Prop frame (same as pipeline/poi.py): origin on the ground, +Y up, yaw about +Y as three.js does it:
//   local +Z -> world ( sin yaw, cos yaw)   the face normal of signs and boards
//   local +X -> world ( cos yaw, -sin yaw)  "outward", away from the road for everything placed at a kerb
// Three vertex streams (one draw call each):
//   solid  position, normal, colour (sRGB 0..1)                  posts, plinths, frames
//   sign   position, normal, uv, sel = (atlas 0 static / 1 names, back plate 0/1, night glow)   textured faces
//   pad    position, colour, lift (m, depth bias of GLSL.decal)  flat ground pads and their paint
// NO coplanar faces: every textured face stands FACE_PROUD (0.065 m) off the body behind it, back plates face
// the other way, ground pads go through the decal lift.
export const T = Object.freeze({
  SCHOOL_BOARD: 0, FLAG: 1, RACK: 2, ZONE: 3, XWALK: 4, HSIGN: 5, BOARD: 6, PARK: 7, PYLON: 8, CITY: 9,
  GOAL: 10, BACKSTOP: 11, HOOPS: 12, PLAYSET: 13,
});
export const TYPE_NAMES = ['schoolBoard', 'flagpole', 'bikeRack', 'schoolZone', 'crosswalk', 'hospitalH', 'nameBoard',
  'parkSign', 'pylon', 'citySign', 'goal', 'backstop', 'hoops', 'playset'];
export const FACE_PROUD = 0.065;
export const PAD_LIFT = 0.08, PAINT_LIFT = 0.15, PAD_UP = 0.05;

// name-slot styles of the text atlas (src/world/poi/atlas.js draws them)
export const STYLE = Object.freeze({ SCHOOL_BLUE: 0, SCHOOL_GREEN: 1, COLLEGE: 2, HOSPITAL: 3, LIBRARY: 4, COMMUNITY: 5,
  TOWNHALL: 6, REC: 7, PARK: 8, PYLON: 9, CITY: 10, CITY_THE: 11 });
// body colour behind the text face, per style (sRGB)
const STYLE_BODY = [
  [0.07, 0.16, 0.34], [0.07, 0.26, 0.16], [0.33, 0.09, 0.13], [0.05, 0.27, 0.58], [0.06, 0.27, 0.31], [0.11, 0.3, 0.18],
  [0.13, 0.15, 0.19], [0.4, 0.16, 0.08], [0.27, 0.17, 0.09], [0.9, 0.9, 0.88], [0.05, 0.33, 0.19], [0.05, 0.33, 0.19],
];

// static atlas cells (1024 x 512 canvas, 256 px cells; v = 1 at the top of the canvas)
const cell = (cx, cy, x0 = 0, y0 = 0, x1 = 1, y1 = 1) => [(cx + x0) / 4, 1 - (cy + y1) / 2, (cx + x1) / 4, 1 - (cy + y0) / 2];
export const UV = Object.freeze({
  PENTAGON: cell(0, 0), TAB_SPEED: cell(1, 0, 0, 0, 1, 0.5), TAB_TIME: cell(1, 0, 0, 0.5, 1, 1), DIAMOND: cell(2, 0),
  HOSPITAL: cell(3, 0),
  TENANT: [0, 1, 2, 3].map((i) => cell(0, 1, 0, i / 4, 1, (i + 1) / 4)),
  NONE: [0.985, 0.01, 0.99, 0.02], // transparent corner: the face is discarded (board without a text slot)
});

const C = {
  concrete: [0.7, 0.69, 0.66], brick: [0.5, 0.27, 0.21], cap: [0.8, 0.79, 0.75], steel: [0.56, 0.58, 0.6],
  galv: [0.62, 0.64, 0.65], dark: [0.17, 0.18, 0.2], timber: [0.36, 0.24, 0.14], timberDark: [0.25, 0.16, 0.09],
  white: [0.93, 0.93, 0.91], red: [0.78, 0.1, 0.1], asphalt: [0.2, 0.2, 0.22], paint: [0.9, 0.9, 0.86],
  orange: [0.92, 0.38, 0.06], yellow: [0.95, 0.74, 0.1], blue: [0.1, 0.33, 0.7], chip: [0.5, 0.38, 0.24],
  black: [0.08, 0.08, 0.09], pylon: [0.15, 0.16, 0.19], accent: [0.72, 0.12, 0.14], net: [0.82, 0.83, 0.84],
};

/** Collider boxes per type in the model frame: [cx, cz, halfX, halfZ, height]. */
export function collidersOf(t, a, b) {
  switch (t) {
    case T.SCHOOL_BOARD: return [[0, 0, 2.28, 0.35, 2.8]];
    case T.FLAG: return [[0, 0, 0.2, 0.2, 8]];
    case T.RACK: return [[0, 0, 0.42, 1.25, 0.9]];
    case T.ZONE: case T.XWALK: case T.HSIGN: return [[0, 0, 0.09, 0.09, 3.2]];
    case T.BOARD: return [[0, 0, 1.66, 0.14, 2.3]];
    case T.PARK: return [[0, 0, 1.78, 0.16, 2.1]];
    case T.PYLON: return [[0, 0, 1.65, 0.4, 7.2]];
    case T.CITY: return [[-2.0, 0, 0.13, 0.13, 3.3], [2.0, 0, 0.13, 0.13, 3.3]];
    case T.GOAL: { const w = (a || 73) / 20; return [[-w, 0, 0.1, 0.1, 2.44], [w, 0, 0.1, 0.1, 2.44]]; }
    case T.BACKSTOP: return [[0, -4, 3.05, 0.1, 4]];
    case T.HOOPS: { const l = (a || 260) / 20 - 0.6; return [[-l, 0, 0.12, 0.12, 3.2], [l, 0, 0.12, 0.12, 3.2]]; }
    case T.PLAYSET: return [[-1.5, 0, 0.85, 0.85, 3], [4.7, 0, 1.75, 0.2, 2.4]];
    default: return [];
  }
}

/** Sample points (model frame x, z) that must be clear of roads, sidewalks, water and walls. */
export function footprintOf(t, a, b) {
  switch (t) {
    case T.SCHOOL_BOARD: return [[0, 0], [-2.3, 0], [2.3, 0], [-1.15, 0], [1.15, 0]];
    case T.RACK: return [[0, 0], [0, -1.2], [0, 1.2]];
    case T.BOARD: return [[0, 0], [-1.68, 0], [1.68, 0]];
    case T.PARK: return [[0, 0], [-1.8, 0], [1.8, 0]];
    case T.PYLON: return [[0, 0], [-1.65, 0], [1.65, 0]];
    case T.CITY: return [[0, 0], [-2.75, 0], [2.75, 0], [-1.4, 0], [1.4, 0]];
    case T.GOAL: { const w = (a || 73) / 20; return [[-w, 0], [w, 0], [0, 0], [-w, -1.6], [w, -1.6]]; }
    case T.BACKSTOP: return [[0, -4], [-3, -4], [3, -4], [-5.8, -1.2], [5.8, -1.2], [0, 0]];
    case T.HOOPS: {
      const l = (a || 260) / 20, w = (b || 150) / 20;
      return [[0, 0], [-l, -w], [l, -w], [l, w], [-l, w], [-l, 0], [l, 0], [0, -w], [0, w]];
    }
    case T.PLAYSET: return [[-1.5, 0], [1.9, 0], [3.2, 0], [6.3, 0], [-2.4, -1.2], [-2.4, 1.2], [4.7, 1.3], [4.7, -1.3], [6.8, 2.2], [6.8, -2.2], [-3, 2.2], [-3, -2.2]];
    default: return [[0, 0]];
  }
}

/** Half extent used for the ground-slope fit (m along local x and z); 0 = stands level. */
export function slopeSpanOf(t, a) {
  switch (t) {
    case T.GOAL: return [(a || 73) / 20, 1];
    case T.BACKSTOP: return [5, 3];
    case T.HOOPS: return [(a || 260) / 20, 0];
    case T.PLAYSET: return [4, 1.5];
    default: return [0, 0];
  }
}

export class PoiWriter {
  constructor() {
    this.sp = []; this.sn = []; this.sc = []; this.si = [];
    this.gp = []; this.gn = []; this.gu = []; this.gs = []; this.gi = [];
    this.pp = []; this.pc = []; this.pl = []; this.pi = [];
    this.names = []; // { v: first vertex of the quad in the sign stream, text, style }
    this._x = 0; this._y = 0; this._z = 0; this._c = 1; this._s = 0; this._gx = 0; this._gz = 0;
  }

  /** Base point (cell-local metres), yaw, ground slope (dy per metre of local x / z). */
  frame(x, y, z, yaw, gx = 0, gz = 0) {
    this._x = x; this._y = y; this._z = z; this._c = Math.cos(yaw); this._s = Math.sin(yaw); this._gx = gx; this._gz = gz;
  }

  _pos(arr, lx, ly, lz) {
    arr.push(this._x + lx * this._c + lz * this._s, this._y + ly + lx * this._gx + lz * this._gz, this._z - lx * this._s + lz * this._c);
  }

  _nrm(arr, nx, ny, nz) {
    arr.push(nx * this._c + nz * this._s, ny, -nx * this._s + nz * this._c);
  }

  /** Quad a, b, c, d (counter-clockwise seen from the side the normal points to) in the solid stream. */
  _face(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, col) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = dx - ax, vy = dy - ay, vz = dz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const v0 = this.sp.length / 3;
    this._pos(this.sp, ax, ay, az); this._pos(this.sp, bx, by, bz); this._pos(this.sp, cx, cy, cz); this._pos(this.sp, dx, dy, dz);
    for (let i = 0; i < 4; i++) { this._nrm(this.sn, nx, ny, nz); this.sc.push(col[0], col[1], col[2]); }
    this.si.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  }

  /** Axis-aligned box (model frame): centre, size. bottom = false leaves the underside out (buried boxes). */
  box(cx, cy, cz, sx, sy, sz, col, bottom = false) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this._face(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, col); // +Z
    this._face(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, col); // -Z
    this._face(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, col); // +X
    this._face(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, col); // -X
    this._face(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, col); // +Y
    if (bottom) this._face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, col);
  }

  /** Box of cross-section w (level) x h between two points: rails, stays, the slide chute. */
  beam(x1, y1, z1, x2, y2, z2, w, h, col) {
    let dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    const L = Math.hypot(dx, dy, dz) || 1;
    dx /= L; dy /= L; dz /= L;
    // level side axis s = up x d (x axis for a vertical beam), u = d x s
    let sx = dz, sy = 0, sz = -dx;
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-4) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
    const ux = dy * sz - dz * sy, uy = dz * sx - dx * sz, uz = dx * sy - dy * sx;
    const hw = w / 2, hh = h / 2;
    const c = (px, py, pz, a, b) => [px + sx * a * hw + ux * b * hh, py + sy * a * hw + uy * b * hh, pz + sz * a * hw + uz * b * hh];
    const A = [c(x1, y1, z1, -1, -1), c(x1, y1, z1, 1, -1), c(x1, y1, z1, 1, 1), c(x1, y1, z1, -1, 1)];
    const B = [c(x2, y2, z2, -1, -1), c(x2, y2, z2, 1, -1), c(x2, y2, z2, 1, 1), c(x2, y2, z2, -1, 1)];
    const f = (p, q, r, s) => this._face(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2], s[0], s[1], s[2], col);
    for (let i = 0; i < 4; i++) { const j = (i + 1) & 3; f(A[i], A[j], B[j], B[i]); }
    f(A[3], A[2], A[1], A[0]);
    f(B[0], B[1], B[2], B[3]);
  }

  /** Textured face in the plane z = cz, facing dir (+1 = +Z). uv = [u0, v0, u1, v1]. */
  face(cx, cy, cz, w, h, dir, uv, sel = 0, back = 0, glow = 0.34) {
    const v0 = this.gp.length / 3;
    const xl = cx - (w / 2) * dir, xr = cx + (w / 2) * dir; // xl = the viewer's left
    this._pos(this.gp, xl, cy - h / 2, cz); this._pos(this.gp, xr, cy - h / 2, cz);
    this._pos(this.gp, xr, cy + h / 2, cz); this._pos(this.gp, xl, cy + h / 2, cz);
    for (let i = 0; i < 4; i++) { this._nrm(this.gn, 0, 0, dir); this.gs.push(sel, back, glow); }
    this.gu.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.gi.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    return v0;
  }

  /** Name face: uv 0..1 inside its (later assigned) atlas slot. */
  nameFace(cx, cy, cz, w, h, dir, text, style, glow) {
    const v = this.face(cx, cy, cz, w, h, dir, [0, 0, 1, 1], 1, 0, glow);
    this.names.push({ v, text, style });
  }

  /** Sign plate on a post: front face and a grey back plate (the same cut-out), 6 cm apart. */
  plate(cy, w, h, uv, glow = 0.34) {
    this.face(0, cy, 0.105, w, h, 1, uv, 0, 0, glow);
    this.face(0, cy, 0.045, w, h, -1, [uv[2], uv[1], uv[0], uv[3]], 0, 1, 0);
  }

  /** Flat ground quad grid in the pad stream; hAt(lx, lz) -> height above the frame's base y. */
  pad(x0, z0, x1, z1, col, lift, hAt, step = 4) {
    const nx = Math.max(1, Math.ceil((x1 - x0) / step)), nz = Math.max(1, Math.ceil((z1 - z0) / step));
    const v0 = this.pp.length / 3;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const lx = x0 + ((x1 - x0) * i) / nx, lz = z0 + ((z1 - z0) * j) / nz;
        this.pp.push(this._x + lx * this._c + lz * this._s, this._y + hAt(lx, lz) + PAD_UP, this._z - lx * this._s + lz * this._c);
        this.pc.push(col[0], col[1], col[2]);
        this.pl.push(lift);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = v0 + j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
        this.pi.push(a, d, c, a, c, b); // up-facing (x right, z towards the viewer)
      }
    }
  }
}

function signPost(w, h = 3.0) {
  w.box(0, (h - 0.5) / 2, 0, 0.07, h + 0.5, 0.07, C.galv);
}

/**
 * Append one prop to the writer (its frame is already set).
 * p = { t, a, b, text, style }, hAt(lx, lz) = ground height relative to the base point (pads only).
 */
export function buildProp(w, p, hAt) {
  const a = p.a | 0, b = p.b | 0;
  switch (p.t) {
    case T.SCHOOL_BOARD: {
      const body = STYLE_BODY[p.style] || STYLE_BODY[0];
      w.box(0, 0, 0, 4.56, 1.0, 0.7, C.concrete); // plinth, half buried
      for (const sx of [-1, 1]) {
        w.box(sx * 2.0, 1.6, 0, 0.46, 2.2, 0.58, C.brick);
        w.box(sx * 2.0, 2.75, 0, 0.58, 0.1, 0.7, C.cap, true);
      }
      w.box(0, 1.56, 0, 3.54, 1.26, 0.18, body, true);
      for (const d of [1, -1]) w.nameFace(0, 1.56, d * (0.09 + FACE_PROUD), 3.42, 1.14, d, p.text, p.style, 0.6);
      break;
    }
    case T.FLAG: {
      w.box(0, 0, 0, 0.42, 0.5, 0.42, C.concrete);
      w.box(0, 4.0, 0, 0.09, 8.0, 0.09, C.steel);
      w.box(0, 8.06, 0, 0.14, 0.12, 0.14, C.yellow, true);
      // plain red / white / red bands, flying away from the road (broadside to the drivers)
      w.box(0.3, 7.4, 0, 0.42, 0.9, 0.03, C.red, true);
      w.box(0.84, 7.4, 0, 0.66, 0.9, 0.03, C.white, true);
      w.box(1.38, 7.4, 0, 0.42, 0.9, 0.03, C.red, true);
      break;
    }
    case T.RACK: {
      for (const z of [-0.9, 0, 0.9]) {
        w.box(-0.32, 0.25, z, 0.05, 1.2, 0.05, C.steel);
        w.box(0.32, 0.25, z, 0.05, 1.2, 0.05, C.steel);
        w.box(0, 0.875, z, 0.69, 0.05, 0.05, C.steel, true);
      }
      break;
    }
    case T.ZONE:
      signPost(w, 3.3);
      w.plate(2.82, 0.92, 0.92, UV.PENTAGON);
      w.plate(2.12, 0.72, 0.36, UV.TAB_SPEED);
      w.plate(1.73, 0.72, 0.36, UV.TAB_TIME);
      break;
    case T.XWALK:
      signPost(w, 3.2);
      w.plate(2.65, 1.04, 1.04, UV.DIAMOND);
      break;
    case T.HSIGN:
      signPost(w, 3.1);
      w.plate(2.7, 0.76, 0.76, UV.HOSPITAL);
      break;
    case T.BOARD: {
      const body = STYLE_BODY[p.style] || STYLE_BODY[6];
      for (const sx of [-1, 1]) w.box(sx * 1.58, 0.95, 0, 0.14, 2.9, 0.14, C.dark);
      w.box(0, 1.7, 0, 3.02, 1.06, 0.1, body, true);
      for (const d of [1, -1]) w.nameFace(0, 1.7, d * (0.05 + FACE_PROUD), 2.94, 0.98, d, p.text, p.style, 0.55);
      break;
    }
    case T.PARK: {
      for (const sx of [-1, 1]) w.box(sx * 1.64, 0.8, 0, 0.26, 2.6, 0.26, C.timber);
      w.box(0, 1.3, 0, 3.02, 1.06, 0.14, C.timberDark, true);
      w.box(0, 1.98, 0, 3.7, 0.09, 0.38, C.timber, true); // little roof plank
      for (const d of [1, -1]) w.nameFace(0, 1.3, d * (0.07 + FACE_PROUD), 2.94, 0.98, d, p.text, STYLE.PARK, 0.32);
      break;
    }
    case T.PYLON: {
      w.box(0, 0, 0, 3.3, 1.0, 0.8, C.concrete);
      w.box(0, 3.75, 0, 3.0, 6.5, 0.5, C.pylon);
      w.box(0, 7.1, 0, 3.2, 0.2, 0.62, C.accent, true);
      for (const d of [1, -1]) {
        w.nameFace(0, 6.3, d * (0.25 + FACE_PROUD), 2.85, 0.95, d, p.text, STYLE.PYLON, 0.75);
        for (let i = 0; i < 4; i++) w.face(0, 5.3 - i * 0.74, d * (0.25 + FACE_PROUD), 2.6, 0.65, d, UV.TENANT[i], 0, 0, 0.7);
      }
      break;
    }
    case T.CITY: {
      for (const sx of [-1, 1]) w.box(sx * 2.0, 1.4, 0, 0.18, 3.8, 0.18, C.galv);
      w.box(0, 2.7, 0.135, 5.5, 1.9, 0.06, STYLE_BODY[STYLE.CITY], true);
      w.nameFace(0, 2.7, 0.165 + FACE_PROUD, 5.4, 1.8, 1, p.text, a ? STYLE.CITY_THE : STYLE.CITY, 0.4);
      break;
    }
    case T.GOAL: {
      const hw = (a || 73) / 20, h = 2.44, t = 0.11;
      for (const sx of [-1, 1]) {
        w.box(sx * hw, (h + t / 2 - 0.5) / 2, 0, t, h + t / 2 + 0.5, t, C.white);
        w.beam(sx * hw, h, 0, sx * hw, 0.05, -1.6, 0.045, 0.06, C.net); // stay (narrower than the ground bar: no shared side plane)
        w.beam(sx * hw, 0.05, 0, sx * hw, 0.05, -1.6, 0.06, 0.06, C.net); // ground bar
      }
      w.box(0, h, 0, hw * 2 - t, t, t, C.white, true);
      w.beam(-hw + 0.03, 0.05, -1.6, hw - 0.03, 0.05, -1.6, 0.06, 0.06, C.net); // between the side bars: no shared top face
      break;
    }
    case T.BACKSTOP: {
      // cage behind home plate: a 6 m centre panel and two wings at 45 degrees, 4 m high
      const panels = [[-3, -4, 3, -4], [-3, -4, -5.8, -1.2], [3, -4, 5.8, -1.2]];
      for (let k = 0; k < panels.length; k++) {
        const [x1, z1, x2, z2] = panels[k];
        // wing rails start just clear of the centre panel's rails (inside the corner post)
        const L = Math.hypot(x2 - x1, z2 - z1), cut = k ? 0.045 / L : 0;
        const xs = x1 + (x2 - x1) * cut, zs = z1 + (z2 - z1) * cut;
        for (const y of [0.15, 1.4, 2.7, 3.95]) w.beam(xs, y, zs, x2, y, z2, 0.06, 0.06, C.galv);
        const n = 4;
        for (let i = 1; i < n; i++) {
          const x = x1 + ((x2 - x1) * i) / n, z = z1 + ((z2 - z1) * i) / n;
          w.box(x, 2.0, z, 0.035, 3.9, 0.035, C.net, true);
        }
      }
      for (const [x, z] of [[-3, -4], [3, -4], [-5.8, -1.2], [5.8, -1.2]]) w.box(x, 1.75, z, 0.1, 4.5, 0.1, C.steel);
      break;
    }
    case T.HOOPS: {
      const hl = (a || 260) / 20, hw = (b || 150) / 20;
      w.pad(-hl, -hw, hl, hw, C.asphalt, PAD_LIFT, hAt);
      const ln = 0.1;
      w.pad(-hl, -hw, hl, -hw + ln, C.paint, PAINT_LIFT, hAt);
      w.pad(-hl, hw - ln, hl, hw, C.paint, PAINT_LIFT, hAt);
      w.pad(-hl, -hw + ln, -hl + ln, hw - ln, C.paint, PAINT_LIFT, hAt);
      w.pad(hl - ln, -hw + ln, hl, hw - ln, C.paint, PAINT_LIFT, hAt);
      w.pad(-ln / 2, -hw + ln, ln / 2, hw - ln, C.paint, PAINT_LIFT, hAt);
      for (const sx of [-1, 1]) {
        const x = sx * (hl - 0.6), xb = sx * (hl - 1.5);
        w.box(x, 1.35, 0, 0.14, 3.7, 0.14, C.steel);
        w.beam(x, 3.1, 0, xb + sx * 0.05, 3.1, 0, 0.1, 0.1, C.steel);
        w.box(xb, 3.25, 0, 0.05, 1.05, 1.8, C.white, true);
        // rim: an orange square frame in front of the board
        const r0 = xb - sx * 0.08, r1 = xb - sx * 0.53;
        w.beam(r0, 3.05, -0.23, r1, 3.05, -0.23, 0.035, 0.035, C.orange);
        w.beam(r0, 3.05, 0.23, r1, 3.05, 0.23, 0.035, 0.035, C.orange);
        w.beam(r1, 3.05, -0.25, r1, 3.05, 0.25, 0.035, 0.035, C.orange);
      }
      break;
    }
    case T.PLAYSET: {
      w.pad(-3.2, -2.4, 7.0, 2.4, C.chip, PAD_LIFT, hAt);
      // tower with a roof and a slide
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.box(-1.5 + sx * 0.7, 1.3, sz * 0.7, 0.1, 3.6, 0.1, C.blue);
      w.box(-1.5, 1.5, 0, 1.46, 0.1, 1.46, C.timber, true); // inside the legs' outer faces
      w.box(-1.5, 3.12, 0, 1.8, 0.12, 1.8, C.red, true);
      w.beam(-0.75, 1.52, 0, 1.9, 0.18, 0, 0.6, 0.07, C.yellow);
      w.beam(-2.25, 1.5, 0.0, -2.9, 0.05, 0.0, 0.5, 0.06, C.steel); // ladder ramp
      // swing set
      w.beam(3.1, 2.4, 0, 6.3, 2.4, 0, 0.1, 0.1, C.blue);
      for (const x of [3.1, 6.3]) for (const sz of [-1, 1]) w.beam(x, 2.4, sz * 0.07, x, -0.3, sz * 1.15, 0.09, 0.09, C.blue);
      for (const x of [4.0, 5.4]) {
        w.box(x - 0.2, 1.47, 0, 0.025, 1.8, 0.025, C.galv, true);
        w.box(x + 0.2, 1.47, 0, 0.025, 1.8, 0.025, C.galv, true);
        w.box(x, 0.55, 0, 0.46, 0.04, 0.18, C.black, true);
      }
      break;
    }
    default:
      break;
  }
}
