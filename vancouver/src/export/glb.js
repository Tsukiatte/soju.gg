// glTF 2.0 binary (.glb) writer + a minimal reader for round-trip tests.
// Pure ES module (browser + Node). Scene model: see scene.js.
//
// Public surface:
//   await writeGLB(scene, { embedTextures = true, textureUri = (tex) => 'textures/' + tex.name + '.png',
//                           generator, extras }) -> Uint8Array
//       Positions, normals (re-normalised), UVs: float32. Vertex colours: normalised uint8 RGBA (linear).
//       Indices: uint16 when the primitive has < 65536 vertices, else uint32. Node hierarchy, names and
//       `extras` are kept. Materials are metallic-roughness with an sRGB base-colour PNG.
//       With embedTextures = false images are referenced by URI (write the PNGs yourself:
//       collectTextures(scene) lists them).
//   collectTextures(scene) -> Texture[]            unique textures in first-use order
//   await texturePNG(tex) -> Uint8Array            encoded PNG (cached on the texture object)
//   readGLB(bytes) -> { json, bin }                parses the container, checks lengths
//   summarizeGLB(bytes) -> { triangles, vertices, bounds, meshes: [{ node, name, triangles, vertices, bounds }],
//                            materials, textures, images, nodes }   world-space numbers through node transforms
import { encodePNG } from './png.js';
import { emptyBounds, growBounds, mergeBounds, boundsValid, mat4Compose, mat4Multiply, mat4Identity, transformPoint } from './scene.js';

const GENERATOR = 'vancouver-sim exporter 1.0';
const FLOAT = 5126, UBYTE = 5121, USHORT = 5123, UINT = 5125;
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const NEAREST = 9728, LINEAR = 9729, LINEAR_MIPMAP_LINEAR = 9987, REPEAT = 10497, CLAMP = 33071;

export async function texturePNG(tex) {
  if (!tex.png) tex.png = await encodePNG({ width: tex.width, height: tex.height, data: tex.rgba, channels: 4, depth: 8 });
  return tex.png;
}

export function collectTextures(scene) {
  const seen = new Set();
  const visit = (node) => {
    for (const p of node.primitives || []) if (p.material?.texture) seen.add(p.material.texture);
    for (const c of node.children || []) visit(c);
  };
  for (const n of scene.nodes) visit(n);
  return [...seen];
}

export async function writeGLB(scene, opts = {}) {
  const embed = opts.embedTextures !== false;
  const textureUri = opts.textureUri || ((t) => `textures/${t.name}.png`);
  const json = {
    asset: { version: '2.0', generator: opts.generator || GENERATOR },
    scene: 0,
    scenes: [{ name: scene.name || 'scene', nodes: [] }],
    nodes: [], meshes: [], materials: [], textures: [], images: [], samplers: [], accessors: [], bufferViews: [],
  };
  if (opts.extras) json.asset.extras = opts.extras;
  const parts = [];
  let length = 0;
  const addView = (typed, target) => {
    const pad = (4 - (length % 4)) % 4;
    if (pad) {
      parts.push(new Uint8Array(pad));
      length += pad;
    }
    const view = { buffer: 0, byteOffset: length, byteLength: typed.byteLength };
    if (target) view.target = target;
    parts.push(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength));
    length += typed.byteLength;
    json.bufferViews.push(view);
    return json.bufferViews.length - 1;
  };
  const addAccessor = (acc) => json.accessors.push(acc) - 1;

  const samplerIndex = new Map();
  const textureIndex = new Map();
  const materialIndex = new Map();
  const meshIndex = new Map(); // node.primitives array -> glTF mesh (instanced nodes share the array)
  const addTexture = async (tex) => {
    if (textureIndex.has(tex)) return textureIndex.get(tex);
    const image = { name: tex.name };
    if (embed) {
      image.bufferView = addView(await texturePNG(tex));
      image.mimeType = 'image/png';
    } else image.uri = tex.uri || textureUri(tex);
    json.images.push(image);
    const sk = (tex.repeat === false ? 'c' : 'r') + (tex.nearest ? 'n' : 'l');
    if (!samplerIndex.has(sk)) {
      const wrap = tex.repeat === false ? CLAMP : REPEAT;
      json.samplers.push({ magFilter: tex.nearest ? NEAREST : LINEAR, minFilter: LINEAR_MIPMAP_LINEAR, wrapS: wrap, wrapT: wrap });
      samplerIndex.set(sk, json.samplers.length - 1);
    }
    json.textures.push({ name: tex.name, sampler: samplerIndex.get(sk), source: json.images.length - 1 });
    textureIndex.set(tex, json.textures.length - 1);
    return json.textures.length - 1;
  };
  const addMaterial = async (mat) => {
    if (materialIndex.has(mat)) return materialIndex.get(mat);
    const pbr = { metallicFactor: mat.metallic ?? 0, roughnessFactor: mat.roughness ?? 1 };
    if (mat.color) pbr.baseColorFactor = [0, 1, 2, 3].map((k) => clamp01(mat.color[k] ?? 1));
    if (mat.texture) pbr.baseColorTexture = { index: await addTexture(mat.texture) };
    const out = { name: mat.name || 'material', pbrMetallicRoughness: pbr };
    if (mat.emissive && (mat.emissive[0] || mat.emissive[1] || mat.emissive[2])) out.emissiveFactor = mat.emissive.slice(0, 3).map(clamp01);
    if (mat.doubleSided) out.doubleSided = true;
    if (mat.alphaMode && mat.alphaMode !== 'OPAQUE') {
      out.alphaMode = mat.alphaMode;
      if (mat.alphaMode === 'MASK') out.alphaCutoff = mat.alphaCutoff ?? 0.5;
    }
    json.materials.push(out);
    materialIndex.set(mat, json.materials.length - 1);
    return json.materials.length - 1;
  };

  const addPrimitive = async (prim) => {
    const n = Math.floor(prim.position.length / 3);
    const pos = new Float32Array(n * 3);
    const b = emptyBounds();
    for (let i = 0; i < n * 3; i += 3) {
      const x = fin(prim.position[i]), y = fin(prim.position[i + 1]), z = fin(prim.position[i + 2]);
      pos[i] = x;
      pos[i + 1] = y;
      pos[i + 2] = z;
      growBounds(b, x, y, z);
    }
    // float32 min/max must bound the stored float32 values exactly
    const attributes = {
      POSITION: addAccessor({ bufferView: addView(pos, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3', min: b.min.map(Math.fround), max: b.max.map(Math.fround) }),
    };
    if (prim.normal && prim.normal.length >= n * 3) {
      const nr = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i += 3) {
        const x = fin(prim.normal[i]), y = fin(prim.normal[i + 1]), z = fin(prim.normal[i + 2]);
        const l = Math.hypot(x, y, z);
        if (l > 1e-6) {
          nr[i] = x / l;
          nr[i + 1] = y / l;
          nr[i + 2] = z / l;
        } else nr[i + 1] = 1;
      }
      attributes.NORMAL = addAccessor({ bufferView: addView(nr, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3' });
    }
    if (prim.uv && prim.uv.length >= n * 2) {
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n * 2; i++) uv[i] = fin(prim.uv[i]);
      attributes.TEXCOORD_0 = addAccessor({ bufferView: addView(uv, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC2' });
    }
    if (prim.color && prim.color.length >= n * 4) {
      const col = prim.color instanceof Uint8Array ? prim.color.subarray(0, n * 4) : Uint8Array.from(prim.color.subarray(0, n * 4));
      attributes.COLOR_0 = addAccessor({ bufferView: addView(col, ARRAY_BUFFER), componentType: UBYTE, normalized: true, count: n, type: 'VEC4' });
    }
    const out = { attributes, mode: 4 };
    if (prim.index) {
      const count = prim.index.length - (prim.index.length % 3);
      const small = n <= 65535;
      const idx = small ? Uint16Array.from(prim.index.subarray(0, count)) : prim.index instanceof Uint32Array ? prim.index.subarray(0, count) : Uint32Array.from(prim.index.subarray(0, count));
      out.indices = addAccessor({ bufferView: addView(idx, ELEMENT_ARRAY_BUFFER), componentType: small ? USHORT : UINT, count, type: 'SCALAR' });
    }
    if (prim.material) out.material = await addMaterial(prim.material);
    return out;
  };

  const addNode = async (node) => {
    const out = {};
    if (node.name) out.name = String(node.name);
    const self = json.nodes.push(out) - 1;
    if (node.matrix) out.matrix = Array.from(node.matrix, fin);
    else {
      if (node.translation && node.translation.some((v) => v !== 0)) out.translation = node.translation.map(fin);
      if (node.rotation && !(node.rotation[0] === 0 && node.rotation[1] === 0 && node.rotation[2] === 0)) out.rotation = normQuat(node.rotation);
      if (node.scale && node.scale.some((v) => v !== 1)) out.scale = node.scale.map(fin);
    }
    if (node.extras) out.extras = node.extras;
    if (node.primitives && meshIndex.has(node.primitives)) out.mesh = meshIndex.get(node.primitives); // instances share one mesh
    else {
      const prims = (node.primitives || []).filter((p) => p.position.length >= 9 && (!p.index || p.index.length >= 3));
      if (prims.length) {
        const mesh = { name: String(node.meshName || node.name || 'mesh'), primitives: [] };
        for (const p of prims) mesh.primitives.push(await addPrimitive(p));
        out.mesh = json.meshes.push(mesh) - 1;
        meshIndex.set(node.primitives, out.mesh);
      }
    }
    if (node.children?.length) {
      out.children = [];
      for (const c of node.children) out.children.push(await addNode(c));
    }
    return self;
  };
  for (const n of scene.nodes) json.scenes[0].nodes.push(await addNode(n));

  for (const k of ['nodes', 'meshes', 'materials', 'textures', 'images', 'samplers', 'accessors', 'bufferViews']) if (!json[k].length) delete json[k];
  if (!json.scenes[0].nodes.length) delete json.scenes[0].nodes;
  const binPad = (4 - (length % 4)) % 4;
  const binLength = length + binPad;
  if (length) json.buffers = [{ byteLength: binLength }];

  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const total = 12 + 8 + jsonBytes.length + jsonPad + (length ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length + jsonPad, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonBytes.length + jsonPad);
  if (length) {
    let o = 20 + jsonBytes.length + jsonPad;
    dv.setUint32(o, binLength, true);
    dv.setUint32(o + 4, 0x004e4942, true);
    o += 8;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
  }
  return out;
}

const fin = (v) => (Number.isFinite(v) ? v : 0);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : fin(v));
function normQuat(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

// ------------------------------------------------------------------------------------------ reader

export function readGLB(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('glb: bad magic');
  if (dv.getUint32(4, true) !== 2) throw new Error('glb: unsupported version');
  if (dv.getUint32(8, true) !== bytes.length) throw new Error('glb: length field does not match the file size');
  let o = 12;
  let json = null, bin = null;
  while (o + 8 <= bytes.length) {
    const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
    if (len % 4) throw new Error('glb: chunk length not a multiple of 4');
    const body = bytes.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    o += 8 + len;
  }
  if (!json) throw new Error('glb: no JSON chunk');
  return { json, bin };
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAY_OF = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** Typed-array copy of an accessor (non-sparse, tightly packed or strided). */
export function readAccessor(glb, index) {
  const acc = glb.json.accessors[index];
  const view = glb.json.bufferViews[acc.bufferView];
  const comps = COMPONENTS[acc.type];
  const Arr = ARRAY_OF[acc.componentType];
  const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = view.byteStride || comps * Arr.BYTES_PER_ELEMENT;
  const out = new Arr(acc.count * comps);
  const dv = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[acc.componentType];
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < comps; c++) out[i * comps + c] = dv[get](start + i * stride + c * Arr.BYTES_PER_ELEMENT, true);
  }
  return out;
}

export function summarizeGLB(bytes) {
  const glb = readGLB(bytes);
  const { json } = glb;
  const bounds = emptyBounds();
  const meshes = [];
  let triangles = 0, vertices = 0;
  const tmp = [0, 0, 0];
  const visit = (ni, parent) => {
    const node = json.nodes[ni];
    const local = node.matrix ? Float64Array.from(node.matrix) : mat4Compose(node.translation, node.rotation, node.scale);
    const world = mat4Multiply(parent, local);
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh];
      const mb = emptyBounds();
      let mt = 0, mv = 0;
      for (const prim of mesh.primitives) {
        const pos = readAccessor(glb, prim.attributes.POSITION);
        mv += pos.length / 3;
        mt += Math.floor((prim.indices !== undefined ? json.accessors[prim.indices].count : pos.length / 3) / 3);
        if (prim.indices !== undefined) {
          const idx = readAccessor(glb, prim.indices);
          for (let i = 0; i < idx.length; i++) if (idx[i] >= pos.length / 3) throw new Error(`glb: index out of range in mesh ${mesh.name}`);
        }
        for (let i = 0; i < pos.length; i += 3) {
          transformPoint(world, pos[i], pos[i + 1], pos[i + 2], tmp);
          growBounds(mb, tmp[0], tmp[1], tmp[2]);
        }
      }
      meshes.push({ node: node.name || '', name: mesh.name || '', triangles: mt, vertices: mv, bounds: mb, primitives: mesh.primitives.length });
      triangles += mt;
      vertices += mv;
      if (boundsValid(mb)) mergeBounds(bounds, mb);
    }
    for (const c of node.children || []) visit(c, world);
  };
  for (const r of json.scenes?.[json.scene ?? 0]?.nodes || []) visit(r, mat4Identity());
  return {
    triangles, vertices, bounds, meshes,
    nodes: json.nodes?.length || 0,
    materials: (json.materials || []).map((m) => m.name),
    textures: json.textures?.length || 0,
    images: (json.images || []).map((i) => i.name || i.uri || ''),
  };
}
