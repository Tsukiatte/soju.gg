// Pure triangle-soup builder for the procedural car meshes (no three.js, no DOM: runs in the
// page, in Node and in workers; reused by tools/export).
//
// Public surface:
//   rgb(hex) -> [r,g,b] linear        mat(hex, {p,r,l,m,g,cr}) -> material descriptor
//   class MeshBuilder
//     tri / quad / triOut / quadOut / fan / hexa / box / cyl     primitives (degenerate tris are dropped)
//     mirrorX(fromTri, matMap?)       duplicate everything since fromTri mirrored in x
//     raycast(origin, dir)            nearest hit on the "solid" shell (triangles before solidEnd)
//     decal(view, pts, m, opts)       polygon drawn in a view plane, projected onto the shell, lifted
//     decalGrid(view, rect, nu, nv, m, opts)
//     inset(pts, margins, lift, m)    planar polygon shrunk per edge and lifted (glass panes)
//     finish(creaseDeg, shade?) -> { position, normal, color, params, uv, index, triangles, min, max }
//
// Material descriptor: c linear rgb, p paint slot (0 fixed colour, 1 body paint, 2 second paint),
// r reflectivity 0..1, l lamp channel (0 none, 1 head, 2 brake/tail, 3 reverse, 4 indicator L,
// 5 indicator R), m matte 0..1, g smoothing group (faces of different groups never share normals),
// cr optional crease angle override in degrees.

const WELD = 2000; // position welding grid for normals / indexing: 0.5 mm
const MIN_NORMAL_SQ = 1e-12; // |cross|^2 below this = degenerate triangle (area < 0.5 mm^2)

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function rgb(hex) {
  return [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)];
}
export function mat(hex, o = {}) {
  return { c: rgb(hex), p: o.p ?? 0, r: o.r ?? 0.06, l: o.l ?? 0, m: o.m ?? 0.7, g: o.g ?? 0, cr: o.cr };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const VIEWS = {
  // view -> ray direction and mapping of the 2D decal coordinates (a, b) to a ray origin
  front: { d: [0, 0, 1], o: (a, b) => [a, b, -300] }, // (x, y) seen from the front
  rear: { d: [0, 0, -1], o: (a, b) => [a, b, 300] }, // (x, y) seen from behind
  right: { d: [-1, 0, 0], o: (a, b) => [300, b, a] }, // (z, y) seen from the right side
  top: { d: [0, -1, 0], o: (a, b) => [a, 300, b] }, // (x, z) seen from above
};

export class MeshBuilder {
  constructor() {
    this.P = []; // 9 floats per triangle
    this.U = []; // 6 floats per triangle
    this.T = []; // material per triangle
    this.solidEnd = 0; // triangles [0, solidEnd) form the shell used by raycast/decal
  }

  get triCount() {
    return this.T.length;
  }

  tri(a, b, c, m, ua, ub, uc) {
    const n = cross(sub(b, a), sub(c, a));
    if (!(dot(n, n) >= MIN_NORMAL_SQ)) return false;
    this.P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    if (ua) this.U.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    else this.U.push(0, 0, 0, 0, 0, 0);
    this.T.push(m);
    return true;
  }

  /** Quad a,b,c,d counter-clockwise seen from outside; split along the shorter diagonal. */
  quad(a, b, c, d, m, ua, ub, uc, ud) {
    const ac = sub(c, a);
    const bd = sub(d, b);
    if (dot(ac, ac) <= dot(bd, bd)) {
      this.tri(a, b, c, m, ua, ub, uc);
      this.tri(a, c, d, m, ua, uc, ud);
    } else {
      this.tri(a, b, d, m, ua, ub, ud);
      this.tri(b, c, d, m, ub, uc, ud);
    }
  }

  /** Triangle oriented so that its normal points away from the reference point. */
  triOut(a, b, c, m, ref) {
    const n = cross(sub(b, a), sub(c, a));
    const ctr = [(a[0] + b[0] + c[0]) / 3 - ref[0], (a[1] + b[1] + c[1]) / 3 - ref[1], (a[2] + b[2] + c[2]) / 3 - ref[2]];
    if (dot(n, ctr) >= 0) this.tri(a, b, c, m);
    else this.tri(a, c, b, m);
  }

  quadOut(a, b, c, d, m, ref) {
    const n = cross(sub(c, a), sub(d, b)); // Newell-like normal of the quad
    const ctr = [(a[0] + b[0] + c[0] + d[0]) / 4 - ref[0], (a[1] + b[1] + c[1] + d[1]) / 4 - ref[1], (a[2] + b[2] + c[2] + d[2]) / 4 - ref[2]];
    if (dot(n, ctr) >= 0) this.quad(a, b, c, d, m);
    else this.quad(a, d, c, b, m);
  }

  /** Convex polygon as a fan around its centroid, facing away from ref. */
  fan(pts, m, ref) {
    const c = [0, 0, 0];
    for (const p of pts) {
      c[0] += p[0] / pts.length;
      c[1] += p[1] / pts.length;
      c[2] += p[2] / pts.length;
    }
    for (let i = 0; i < pts.length; i++) this.triOut(c, pts[i], pts[(i + 1) % pts.length], m, ref);
  }

  /** Hexahedron from 8 corners: c[0..3] one loop, c[4..7] the matching loop at the other end. */
  hexa(c, m, skip = '') {
    const ref = [0, 0, 0];
    for (const p of c) {
      ref[0] += p[0] / 8;
      ref[1] += p[1] / 8;
      ref[2] += p[2] / 8;
    }
    const F = { a: [0, 1, 2, 3], b: [4, 5, 6, 7], s0: [0, 1, 5, 4], s1: [1, 2, 6, 5], s2: [2, 3, 7, 6], s3: [3, 0, 4, 7] };
    const skipped = skip ? skip.split(',') : [];
    for (const k of Object.keys(F)) {
      if (skipped.includes(k)) continue;
      const f = F[k];
      this.quadOut(c[f[0]], c[f[1]], c[f[2]], c[f[3]], m, ref);
    }
  }

  /** Axis-aligned box. opts.topIn shrinks the top face in x, opts.topShift moves the top along z. */
  box(x0, x1, y0, y1, z0, z1, m, o = {}) {
    const ti = o.topIn || 0;
    const ts = o.topShift || 0;
    const tz = o.topInZ || 0;
    this.hexa(
      [
        [x0, y0, z0], [x1, y0, z0], [x1 - ti, y1, z0 + ts + tz], [x0 + ti, y1, z0 + ts + tz],
        [x0, y0, z1], [x1, y0, z1], [x1 - ti, y1, z1 + ts - tz], [x0 + ti, y1, z1 + ts - tz],
      ],
      m,
      o.skip,
    );
  }

  /** Cylinder from centre c along +axis ('x' | 'y' | 'z') for len. capA/capB: material or null. */
  cyl(c, axis, r, len, n, m, capA = m, capB = m, r2 = r) {
    const ring = (off, rad) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const u = Math.cos(a) * rad;
        const v = Math.sin(a) * rad;
        if (axis === 'x') out.push([c[0] + off, c[1] + u, c[2] + v]);
        else if (axis === 'y') out.push([c[0] + u, c[1] + off, c[2] + v]);
        else out.push([c[0] + u, c[1] + v, c[2] + off]);
      }
      return out;
    };
    const A = ring(0, r);
    const B = ring(len, r2);
    const mid = axis === 'x' ? [c[0] + len / 2, c[1], c[2]] : axis === 'y' ? [c[0], c[1] + len / 2, c[2]] : [c[0], c[1], c[2] + len / 2];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quadOut(A[i], A[j], B[j], B[i], m, mid);
    }
    if (capA) this.fan(A, capA, mid);
    if (capB) this.fan(B, capB, mid);
  }

  /** Mirror all triangles added since `from` across x = 0. matMap(m) may swap materials (L/R lamps). */
  mirrorX(from = 0, matMap = null) {
    const n = this.T.length;
    const P = this.P;
    const U = this.U;
    for (let t = from; t < n; t++) {
      const i = t * 9;
      const j = t * 6;
      const m = matMap ? matMap(this.T[t]) : this.T[t];
      P.push(-P[i], P[i + 1], P[i + 2], -P[i + 6], P[i + 7], P[i + 8], -P[i + 3], P[i + 4], P[i + 5]);
      U.push(U[j], U[j + 1], U[j + 4], U[j + 5], U[j + 2], U[j + 3]);
      this.T.push(m);
    }
  }

  /** Nearest intersection of a ray with the solid shell. Returns { t, n } or null. */
  raycast(o, d, end = this.solidEnd) {
    const P = this.P;
    let best = Infinity;
    let bn = null;
    for (let t = 0; t < end; t++) {
      const i = t * 9;
      const e1x = P[i + 3] - P[i], e1y = P[i + 4] - P[i + 1], e1z = P[i + 5] - P[i + 2];
      const e2x = P[i + 6] - P[i], e2y = P[i + 7] - P[i + 1], e2z = P[i + 8] - P[i + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const tx = o[0] - P[i], ty = o[1] - P[i + 1], tz = o[2] - P[i + 2];
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (tt > 1e-6 && tt < best) {
        best = tt;
        bn = norm([e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x]);
      }
    }
    return bn ? { t: best, n: bn } : null;
  }

  /** Project a 2D point of a view onto the shell and lift it towards the viewer. Returns {p, depth} or null. */
  project(view, a, b, lift) {
    const V = VIEWS[view];
    const o = V.o(a, b);
    const hit = this.raycast(o, V.d);
    if (!hit) return null;
    const facing = Math.max(0.18, Math.abs(dot(hit.n, V.d)));
    const t = hit.t - lift / facing;
    return { p: [o[0] + V.d[0] * t, o[1] + V.d[1] * t, o[2] + V.d[2] * t], depth: hit.t };
  }

  /**
   * Convex polygon given in view coordinates, wrapped onto the shell. Corners that miss the body
   * (or land far behind the polygon centre, e.g. on the windscreen) are pulled towards the centre.
   * Returns the 3D centre of the decal or null when it could not be placed.
   */
  decal(view, pts, m, o = {}) {
    const lift = o.lift ?? 0.012;
    const maxDepth = o.maxDepth ?? 0.45;
    let ca = 0;
    let cb = 0;
    for (const p of pts) {
      ca += p[0] / pts.length;
      cb += p[1] / pts.length;
    }
    const centre = this.project(view, ca, cb, lift);
    if (!centre) return null;
    const out = [];
    for (const p of pts) {
      let hit = null;
      for (const k of [0, 0.12, 0.25, 0.4, 0.6]) {
        const h = this.project(view, p[0] + (ca - p[0]) * k, p[1] + (cb - p[1]) * k, lift);
        if (h && Math.abs(h.depth - centre.depth) <= maxDepth) {
          hit = h;
          break;
        }
      }
      if (!hit) return null;
      out.push(hit.p);
    }
    const V = VIEWS[view];
    const ref = [centre.p[0] + V.d[0] * 50, centre.p[1] + V.d[1] * 50, centre.p[2] + V.d[2] * 50];
    if (out.length === 3) this.triOut(out[0], out[1], out[2], m, ref);
    else if (out.length === 4 && !o.fan) this.quadOut(out[0], out[1], out[2], out[3], m, ref);
    else for (let i = 0; i < out.length; i++) this.triOut(centre.p, out[i], out[(i + 1) % out.length], m, ref);
    return centre.p;
  }

  /** Rectangle [a0, b0, a1, b1] in view coordinates as an nu x nv grid of decal cells (follows curvature). */
  decalGrid(view, r, nu, nv, m, o = {}) {
    let centre = null;
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a0 = r[0] + ((r[2] - r[0]) * i) / nu;
        const a1 = r[0] + ((r[2] - r[0]) * (i + 1)) / nu;
        const b0 = r[1] + ((r[3] - r[1]) * j) / nv;
        const b1 = r[1] + ((r[3] - r[1]) * (j + 1)) / nv;
        const c = this.decal(view, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], m, o);
        if (c && (!centre || (i === (nu >> 1) && j === (nv >> 1)))) centre = c;
      }
    }
    return centre;
  }

  /**
   * Planar polygon (3D points, counter-clockwise seen from outside) shrunk by margins[i] on the
   * edge pts[i] -> pts[i+1], lifted by `lift` along its normal. Zero-length edges are dropped.
   * Returns false when the inset polygon collapses.
   */
  inset(pts, margins, lift, m) {
    const P = [];
    const Mg = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const e = sub(b, a);
      if (dot(e, e) < 1e-8) continue; // collapsed edge: skip the vertex, keep the next edge's margin
      P.push(a);
      Mg.push(margins[i]);
    }
    const n = P.length;
    if (n < 3) return false;
    let nrm = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const a = P[i];
      const b = P[(i + 1) % n];
      nrm[0] += (a[1] - b[1]) * (a[2] + b[2]);
      nrm[1] += (a[2] - b[2]) * (a[0] + b[0]);
      nrm[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    if (dot(nrm, nrm) < 1e-10) return false;
    nrm = norm(nrm);
    const u = norm(sub(P[1], P[0]));
    const v = cross(nrm, u);
    const Q = P.map((p) => {
      const d = sub(p, P[0]);
      return [dot(d, u), dot(d, v)];
    });
    const lines = [];
    for (let i = 0; i < n; i++) {
      const a = Q[i];
      const b = Q[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / l;
      const dy = (b[1] - a[1]) / l;
      lines.push({ x: a[0] - dy * Mg[i], y: a[1] + dx * Mg[i], dx, dy });
    }
    const R = [];
    for (let i = 0; i < n; i++) {
      const l0 = lines[(i + n - 1) % n];
      const l1 = lines[i];
      const den = l0.dx * l1.dy - l0.dy * l1.dx;
      if (Math.abs(den) < 1e-6) R.push([l1.x, l1.y]);
      else {
        const t = ((l1.x - l0.x) * l1.dy - (l1.y - l0.y) * l1.dx) / den;
        R.push([l0.x + l0.dx * t, l0.y + l0.dy * t]);
      }
    }
    let area = 0;
    for (let i = 0; i < n; i++) {
      const a = R[i];
      const b = R[(i + 1) % n];
      area += a[0] * b[1] - a[1] * b[0];
      // an edge that flipped direction means the margins ate the polygon
      if ((b[0] - a[0]) * lines[i].dx + (b[1] - a[1]) * lines[i].dy < 1e-4) return false;
    }
    if (area < 2e-3) return false;
    const W = R.map((q) => [
      P[0][0] + u[0] * q[0] + v[0] * q[1] + nrm[0] * lift,
      P[0][1] + u[1] * q[0] + v[1] * q[1] + nrm[1] * lift,
      P[0][2] + u[2] * q[0] + v[2] * q[1] + nrm[2] * lift,
    ]);
    if (n === 3) this.tri(W[0], W[1], W[2], m);
    else if (n === 4) this.quad(W[0], W[1], W[2], W[3], m);
    else for (let i = 1; i < n - 1; i++) this.tri(W[0], W[i], W[i + 1], m);
    return true;
  }

  /** Crease-angle vertex normals + indexed typed arrays. */
  finish(creaseDeg = 40, shade = null) {
    const P = this.P;
    const nT = this.T.length;
    const fn = new Float32Array(nT * 3);
    const ang = new Float32Array(nT * 3);
    const byPos = new Map();
    const keyOf = (i) => Math.round(P[i] * WELD) + ',' + Math.round(P[i + 1] * WELD) + ',' + Math.round(P[i + 2] * WELD);
    const keys = new Array(nT * 3);
    for (let t = 0; t < nT; t++) {
      const i = t * 9;
      const a = [P[i], P[i + 1], P[i + 2]];
      const b = [P[i + 3], P[i + 4], P[i + 5]];
      const c = [P[i + 6], P[i + 7], P[i + 8]];
      const n = norm(cross(sub(b, a), sub(c, a)));
      fn.set(n, t * 3);
      const e = [norm(sub(b, a)), norm(sub(c, b)), norm(sub(a, c))];
      ang[t * 3] = Math.acos(Math.max(-1, Math.min(1, -dot(e[0], e[2]))));
      ang[t * 3 + 1] = Math.acos(Math.max(-1, Math.min(1, -dot(e[1], e[0]))));
      ang[t * 3 + 2] = Math.acos(Math.max(-1, Math.min(1, -dot(e[2], e[1]))));
      for (let k = 0; k < 3; k++) {
        const key = keyOf(i + k * 3);
        keys[t * 3 + k] = key;
        let list = byPos.get(key);
        if (!list) byPos.set(key, (list = []));
        list.push(t * 3 + k);
      }
    }
    const matIds = new Map();
    const vmap = new Map();
    const pos = [];
    const nor = [];
    const col = [];
    const par = [];
    const uv = [];
    const index = [];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < nT; t++) {
      const m = this.T[t];
      const cosC = Math.cos(((m.cr ?? creaseDeg) * Math.PI) / 180);
      let mid = matIds.get(m);
      if (mid === undefined) matIds.set(m, (mid = matIds.size));
      for (let k = 0; k < 3; k++) {
        const list = byPos.get(keys[t * 3 + k]);
        let nx = 0, ny = 0, nz = 0;
        for (const cidx of list) {
          const t2 = (cidx / 3) | 0;
          if (this.T[t2].g !== m.g) continue;
          const d = fn[t * 3] * fn[t2 * 3] + fn[t * 3 + 1] * fn[t2 * 3 + 1] + fn[t * 3 + 2] * fn[t2 * 3 + 2];
          if (t2 !== t && d < cosC) continue;
          const w = ang[cidx];
          nx += fn[t2 * 3] * w;
          ny += fn[t2 * 3 + 1] * w;
          nz += fn[t2 * 3 + 2] * w;
        }
        let l = Math.hypot(nx, ny, nz);
        if (l < 1e-6) {
          nx = fn[t * 3];
          ny = fn[t * 3 + 1];
          nz = fn[t * 3 + 2];
          l = 1;
        }
        nx /= l;
        ny /= l;
        nz /= l;
        const i = t * 9 + k * 3;
        const j = t * 6 + k * 2;
        const vkey = keys[t * 3 + k] + '|' + Math.round(nx * 100) + ',' + Math.round(ny * 100) + ',' + Math.round(nz * 100) + '|' + mid + '|' + Math.round(this.U[j] * 2048) + ',' + Math.round(this.U[j + 1] * 2048);
        let vi = vmap.get(vkey);
        if (vi === undefined) {
          vi = pos.length / 3;
          vmap.set(vkey, vi);
          pos.push(P[i], P[i + 1], P[i + 2]);
          nor.push(nx, ny, nz);
          const sh = shade ? shade(P[i], P[i + 1], P[i + 2], m) : 1;
          col.push(m.c[0] * sh, m.c[1] * sh, m.c[2] * sh);
          par.push(m.p, m.r, m.l, m.m);
          uv.push(this.U[j], this.U[j + 1]);
          for (let a = 0; a < 3; a++) {
            if (P[i + a] < min[a]) min[a] = P[i + a];
            if (P[i + a] > max[a]) max[a] = P[i + a];
          }
        }
        index.push(vi);
      }
    }
    const nV = pos.length / 3;
    return {
      position: new Float32Array(pos),
      normal: new Float32Array(nor),
      color: new Float32Array(col),
      params: new Float32Array(par),
      uv: new Float32Array(uv),
      index: nV > 65535 ? new Uint32Array(index) : new Uint16Array(index),
      triangles: nT,
      vertices: nV,
      min,
      max,
    };
  }
}
