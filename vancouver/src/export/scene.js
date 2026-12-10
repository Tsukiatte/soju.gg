// The exporter's in-memory scene model + small helpers shared by glb.js, obj.js, chunk.js and
// convert.js. Pure ES module (no three, no DOM).
//
// Scene model (plain objects, coordinates in metres, Y up, right-handed like glTF and the game):
//   Scene     = { name, nodes: Node[] }                                   root nodes
//   Node      = { name, translation?: [x,y,z], rotation?: [x,y,z,w], scale?: [x,y,z],
//                 primitives?: Primitive[], children?: Node[], extras?: object }
//   Primitive = { position: Float32Array(3n), normal?: Float32Array(3n), uv?: Float32Array(2n),
//                 color?: Uint8Array(4n)   LINEAR rgb multiplier + alpha, 255 = 1.0,
//                 index?: Uint32Array | Uint16Array (triangle list; absent = every 3 vertices),
//                 material?: Material }
//   Material  = { name, color?: [r,g,b,a] linear, texture?: Texture, metallic?: 0..1, roughness?: 0..1,
//                 emissive?: [r,g,b], doubleSided?: bool, alphaMode?: 'OPAQUE'|'MASK'|'BLEND', alphaCutoff? }
//   Texture   = { name, width, height, rgba: Uint8Array (sRGB, row 0 = TOP), png?: Uint8Array (cache),
//                 repeat?: bool (default true), nearest?: bool, uri?: string (set when written as a file) }
//   UV convention = glTF: (0,0) is the TOP-left of the image, v grows downwards.
//
// Public surface:
//   triangleCount(prim), primitiveBounds(prim) -> { min:[3], max:[3] }
//   mat4Compose(t, r, s), mat4Multiply(a, b), mat4Identity(), transformPoint(m, x, y, z, out)
//   nodeMatrix(node)                         local TRS matrix (column-major Float64Array(16))
//   walkScene(scene, fn(node, worldMatrix, depth))
//   sceneStats(scene) -> { triangles, vertices, primitives, nodes, bounds: { min, max } }  (world space)
//   flattenScene(scene) -> [{ name, prim (world-space copy), material }]
//   linearToSrgb(v), srgbToLinear(v)         0..1 floats
//   emptyBounds(), growBounds(b, x, y, z), mergeBounds(a, b), boundsCenter(b), boundsSize(b)

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export const emptyBounds = () => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
export function growBounds(b, x, y, z) {
  if (x < b.min[0]) b.min[0] = x;
  if (y < b.min[1]) b.min[1] = y;
  if (z < b.min[2]) b.min[2] = z;
  if (x > b.max[0]) b.max[0] = x;
  if (y > b.max[1]) b.max[1] = y;
  if (z > b.max[2]) b.max[2] = z;
  return b;
}
export function mergeBounds(a, b) {
  growBounds(a, b.min[0], b.min[1], b.min[2]);
  growBounds(a, b.max[0], b.max[1], b.max[2]);
  return a;
}
export const boundsCenter = (b) => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
export const boundsSize = (b) => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
export const boundsValid = (b) => b.min[0] <= b.max[0];

export function triangleCount(prim) {
  return Math.floor((prim.index ? prim.index.length : prim.position.length / 3) / 3);
}

export function primitiveBounds(prim) {
  const b = emptyBounds();
  const p = prim.position;
  for (let i = 0; i < p.length; i += 3) growBounds(b, p[i], p[i + 1], p[i + 2]);
  return b;
}

export function mat4Identity() {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

/** Column-major TRS matrix (same layout as glTF `matrix`). */
export function mat4Compose(t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = r;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const m = new Float64Array(16);
  m[0] = (1 - (yy + zz)) * s[0];
  m[1] = (xy + wz) * s[0];
  m[2] = (xz - wy) * s[0];
  m[4] = (xy - wz) * s[1];
  m[5] = (1 - (xx + zz)) * s[1];
  m[6] = (yz + wx) * s[1];
  m[8] = (xz + wy) * s[2];
  m[9] = (yz - wx) * s[2];
  m[10] = (1 - (xx + yy)) * s[2];
  m[12] = t[0];
  m[13] = t[1];
  m[14] = t[2];
  m[15] = 1;
  return m;
}

export function mat4Multiply(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export function transformPoint(m, x, y, z, out) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}

export const nodeMatrix = (node) => (node.matrix ? Float64Array.from(node.matrix) : mat4Compose(node.translation, node.rotation, node.scale));

export function walkScene(scene, fn) {
  const visit = (node, parent, depth) => {
    const world = mat4Multiply(parent, nodeMatrix(node));
    fn(node, world, depth);
    for (const c of node.children || []) visit(c, world, depth + 1);
  };
  const id = mat4Identity();
  for (const n of scene.nodes) visit(n, id, 0);
}

export function sceneStats(scene) {
  const bounds = emptyBounds();
  const tmp = [0, 0, 0];
  let triangles = 0, vertices = 0, primitives = 0, nodes = 0;
  walkScene(scene, (node, m) => {
    nodes++;
    for (const prim of node.primitives || []) {
      primitives++;
      triangles += triangleCount(prim);
      vertices += prim.position.length / 3;
      const b = primitiveBounds(prim);
      if (!boundsValid(b)) continue;
      for (let k = 0; k < 8; k++) {
        transformPoint(m, k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2], tmp);
        growBounds(bounds, tmp[0], tmp[1], tmp[2]);
      }
    }
  });
  return { triangles, vertices, primitives, nodes, bounds };
}

/** Every primitive with its node transform applied (positions and normals), as a flat list. */
export function flattenScene(scene) {
  const out = [];
  const tmp = [0, 0, 0];
  walkScene(scene, (node, m) => {
    (node.primitives || []).forEach((prim, k) => {
      const n = prim.position.length / 3;
      const position = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        transformPoint(m, prim.position[i * 3], prim.position[i * 3 + 1], prim.position[i * 3 + 2], tmp);
        position[i * 3] = tmp[0];
        position[i * 3 + 1] = tmp[1];
        position[i * 3 + 2] = tmp[2];
      }
      let normal;
      if (prim.normal) {
        normal = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const x = prim.normal[i * 3], y = prim.normal[i * 3 + 1], z = prim.normal[i * 3 + 2];
          // rotation + uniform scale only: the upper 3x3 is good enough for exported normals
          const nx = m[0] * x + m[4] * y + m[8] * z, ny = m[1] * x + m[5] * y + m[9] * z, nz = m[2] * x + m[6] * y + m[10] * z;
          const l = Math.hypot(nx, ny, nz) || 1;
          normal[i * 3] = nx / l;
          normal[i * 3 + 1] = ny / l;
          normal[i * 3 + 2] = nz / l;
        }
      }
      const name = (node.primitives.length > 1 ? `${node.name || 'node'}_${k}` : node.name) || 'mesh';
      out.push({ name, prim: { ...prim, position, normal }, material: prim.material || null });
    });
  });
  return out;
}
