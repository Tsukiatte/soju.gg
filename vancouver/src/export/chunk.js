// Mesh splitting for engines with per-mesh limits (triangle budget, vertex budget, maximum size).
// Pure ES module (browser + Node). Primitive = see scene.js.
//
// Public surface:
//   splitPrimitive(prim, { maxTriangles, maxVertices, maxExtent, grid }) -> Primitive[]
//       1. optional spatial pre-split on a `grid` metre lattice in x/z (triangle centroid decides the cell,
//          so chunks line up between layers), 2. recursive bisection across the longest axis until every
//          part has <= maxTriangles triangles, <= maxVertices vertices and no bounding-box side longer
//          than maxExtent. Vertices are re-indexed per part; attributes are copied unchanged.
//   extractTriangles(prim, triIds, count?) -> Primitive       compact copy of the listed triangles
//   centerPrimitive(prim, mode = 'bbox' | 'base') -> { prim, center: [x,y,z], bounds }
//       moves the vertices so the origin is the bounding-box centre ('bbox', what Roblox uses as the
//       MeshPart position) or the centre of the bottom face ('base'). `bounds` is the new local box.
//   mergePrimitives(prims) -> Primitive                       concatenation (first primitive's material)
//   indexOf(prim) -> Uint32Array                              the triangle list (generated when absent)
import { emptyBounds, growBounds, primitiveBounds, boundsCenter } from './scene.js';

export function indexOf(prim) {
  if (prim.index) return prim.index;
  const n = Math.floor(prim.position.length / 9) * 3;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  return idx;
}

export function extractTriangles(prim, triIds, count = triIds.length) {
  const src = indexOf(prim);
  const nv = prim.position.length / 3;
  const remap = new Int32Array(nv).fill(-1);
  const index = new Uint32Array(count * 3);
  const order = [];
  for (let t = 0; t < count; t++) {
    const s = triIds[t] * 3;
    for (let k = 0; k < 3; k++) {
      const v = src[s + k];
      let r = remap[v];
      if (r < 0) {
        r = remap[v] = order.length;
        order.push(v);
      }
      index[t * 3 + k] = r;
    }
  }
  const n = order.length;
  const take = (arr, comps) => {
    if (!arr) return undefined;
    const out = new arr.constructor(n * comps);
    for (let i = 0; i < n; i++) {
      const s = order[i] * comps;
      for (let c = 0; c < comps; c++) out[i * comps + c] = arr[s + c];
    }
    return out;
  };
  return { ...prim, position: take(prim.position, 3), normal: take(prim.normal, 3), uv: take(prim.uv, 2), color: take(prim.color, 4), index };
}

export function splitPrimitive(prim, opts = {}) {
  const maxT = opts.maxTriangles || Infinity;
  const maxV = opts.maxVertices || Infinity;
  const maxE = opts.maxExtent || Infinity;
  const grid = opts.grid || 0;
  const src = indexOf(prim);
  const pos = prim.position;
  const nt = Math.floor(src.length / 3);
  if (nt === 0) return [];
  const nv = pos.length / 3;
  // centroids
  const cx = new Float32Array(nt), cy = new Float32Array(nt), cz = new Float32Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = src[t * 3] * 3, b = src[t * 3 + 1] * 3, c = src[t * 3 + 2] * 3;
    cx[t] = (pos[a] + pos[b] + pos[c]) / 3;
    cy[t] = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3;
    cz[t] = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
  }
  const ids = new Uint32Array(nt);
  for (let t = 0; t < nt; t++) ids[t] = t;
  const stamp = new Int32Array(nv).fill(-1);
  let stampId = 0;
  const out = [];

  const measure = (lo, hi) => {
    // vertex count + true bounding box of the triangles ids[lo..hi)
    stampId++;
    let verts = 0;
    const b = emptyBounds();
    for (let i = lo; i < hi; i++) {
      const s = ids[i] * 3;
      for (let k = 0; k < 3; k++) {
        const v = src[s + k];
        if (stamp[v] !== stampId) {
          stamp[v] = stampId;
          verts++;
          growBounds(b, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
        }
      }
    }
    return { verts, b };
  };

  const recurse = (lo, hi, depth) => {
    const count = hi - lo;
    if (count <= 0) return;
    const { verts, b } = measure(lo, hi);
    const ex = b.max[0] - b.min[0], ey = b.max[1] - b.min[1], ez = b.max[2] - b.min[2];
    const tooBig = Math.max(ex, ey, ez) > maxE;
    if ((count <= maxT && verts <= maxV && !tooBig) || count === 1 || depth > 48) {
      out.push(extractTriangles(prim, ids.subarray(lo, hi)));
      return;
    }
    // split across the longest axis at the middle of the centroid range (falls back to a count split)
    const axis = ex >= ey && ex >= ez ? cx : ez >= ey ? cz : cy;
    let mn = Infinity, mx = -Infinity;
    for (let i = lo; i < hi; i++) {
      const v = axis[ids[i]];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const mid = (mn + mx) / 2;
    let i = lo, j = hi - 1;
    while (i <= j) {
      if (axis[ids[i]] < mid) i++;
      else {
        const t = ids[i];
        ids[i] = ids[j];
        ids[j] = t;
        j--;
      }
    }
    if (i === lo || i === hi) i = lo + (count >> 1); // all centroids on one side: split by count
    recurse(lo, i, depth + 1);
    recurse(i, hi, depth + 1);
  };

  if (grid > 0) {
    const cells = new Map();
    for (let t = 0; t < nt; t++) {
      const key = Math.floor(cx[t] / grid) + ':' + Math.floor(cz[t] / grid);
      const l = cells.get(key);
      if (l) l.push(t);
      else cells.set(key, [t]);
    }
    let o = 0;
    const ranges = [];
    for (const key of [...cells.keys()].sort()) {
      const l = cells.get(key);
      ids.set(l, o);
      ranges.push([o, o + l.length]);
      o += l.length;
    }
    for (const [lo, hi] of ranges) recurse(lo, hi, 0);
  } else recurse(0, nt, 0);
  return out;
}

export function centerPrimitive(prim, mode = 'bbox') {
  const b = primitiveBounds(prim);
  const c = boundsCenter(b);
  if (mode === 'base') c[1] = b.min[1];
  const position = new Float32Array(prim.position.length);
  for (let i = 0; i < position.length; i += 3) {
    position[i] = prim.position[i] - c[0];
    position[i + 1] = prim.position[i + 1] - c[1];
    position[i + 2] = prim.position[i + 2] - c[2];
  }
  const bounds = { min: [b.min[0] - c[0], b.min[1] - c[1], b.min[2] - c[2]], max: [b.max[0] - c[0], b.max[1] - c[1], b.max[2] - c[2]] };
  return { prim: { ...prim, position }, center: c, bounds };
}

export function mergePrimitives(prims) {
  prims = prims.filter((p) => p && p.position.length);
  if (prims.length === 0) return null;
  if (prims.length === 1) return prims[0];
  let nv = 0, ni = 0;
  for (const p of prims) {
    nv += p.position.length / 3;
    ni += indexOf(p).length;
  }
  const has = (k) => prims.every((p) => p[k]);
  const position = new Float32Array(nv * 3);
  const normal = has('normal') ? new Float32Array(nv * 3) : undefined;
  const uv = has('uv') ? new Float32Array(nv * 2) : undefined;
  const color = prims.some((p) => p.color) ? new Uint8Array(nv * 4).fill(255) : undefined;
  const index = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const p of prims) {
    const n = p.position.length / 3;
    position.set(p.position, vo * 3);
    if (normal) normal.set(p.normal, vo * 3);
    if (uv) uv.set(p.uv, vo * 2);
    if (color && p.color) color.set(p.color, vo * 4);
    const idx = indexOf(p);
    for (let i = 0; i < idx.length; i++) index[io + i] = idx[i] + vo;
    vo += n;
    io += idx.length;
  }
  return { ...prims[0], position, normal, uv, color, index };
}
