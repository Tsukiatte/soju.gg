// Converters from the game's own mesh representations to the exporter's scene model (scene.js).
// Pure ES module: no three import (three objects are read by duck typing), no DOM except the
// optional canvas read-back of image textures in object3DToScene (browser only).
//
// Public surface:
//   buildingGroupToPrimitives(group, facadeMaterials) -> Primitive[]      one per facade layer used
//       group = buildGroup() output of src/world/mesh/buildingMesh.js. The game's fragment shader
//       switches texture layer at the ground-floor line; here wall triangles are CUT at v = 0 (ground
//       line) and v = G (top of the ground floor) so every exported triangle has one plain tiling texture.
//       Vertex colour = tint x baked ambient occlusion (linear).
//   facadeTextures(generateLayer, layerNames, { size = 64, upscale = 1 }) -> Texture[]   (sky reflection
//       baked into the glass so curtain walls do not export as black panes; rows flipped to top-first)
//   facadeMaterialsFor(textures) -> Material[]
//   layersToAtlas(textures, { columns, padding = 0 }) -> { texture, rects: [{ name, x, y, w, h, u0, v0, u1, v1 }] }
//   roadChunkToPrimitives(chunk, materials) -> { asphalt?, sidewalk?, structure? }   (vertex colours)
//   ROAD_COLORS                                 linear colours of the road shader (asphalt, paint, ...)
//   railMeshToPrimitive(meshBuilderOutput, material) -> Primitive          (positions stay origin-relative)
//   lifeModelToPrimitive(model, material) -> Primitive
//   typedMeshToPrimitive({ position, normal?, uv?, color?, index? }, material, opts) -> Primitive
//       generic adapter: int8 normals are normalised, colours accepted as RGB/RGBA bytes (opts.colorSize,
//       opts.srgbColors converts sRGB bytes to linear)
//   await object3DToScene(root, { name, includeHidden = false, readImage }) -> Scene
//       three.js Object3D tree -> scene (hierarchy, names, TRS, geometry groups, instanced meshes,
//       Lambert/Phong/Standard/Basic materials, ShaderMaterials via their colour / texture uniforms,
//       DataTextures and canvas / image textures).
import { srgbToLinear, linearToSrgb } from './scene.js';
import { extractTriangles } from './chunk.js';

// ------------------------------------------------------------------------------------ small utils
const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

class PrimBuilder {
  constructor(material) {
    this.material = material;
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.n = 0;
  }
  vertex(x, y, z, nx, ny, nz, u, v, r, g, b, a) {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(r, g, b, a);
    return this.n++;
  }
  finish() {
    return {
      position: new Float32Array(this.pos), normal: new Float32Array(this.nrm), uv: new Float32Array(this.uv),
      color: new Uint8Array(this.col), index: new Uint32Array(this.idx), material: this.material,
    };
  }
}

// -------------------------------------------------------------------------------------- buildings
const SKY_LINEAR = [0.46, 0.63, 0.8]; // what the game's glass reflects on a clear day
const GLASS_REFLECT = 0.55;

export function facadeTextures(generateLayer, layerNames, opts = {}) {
  const size = opts.size || 64;
  const up = Math.max(1, Math.round(opts.upscale || 1));
  const out = [];
  for (let l = 0; l < layerNames.length; l++) {
    const src = generateLayer(l, size); // sRGB RGBA, row 0 = bottom, alpha = glass mask
    const W = size * up;
    const rgba = new Uint8Array(W * W * 4);
    for (let y = 0; y < size; y++) {
      const sy = size - 1 - y; // flip: PNG row 0 = top of the facade
      for (let x = 0; x < size; x++) {
        const s = (sy * size + x) * 4;
        const glass = (src[s + 3] / 255) * GLASS_REFLECT;
        const px = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
          const lin = srgbToLinear(src[s + c] / 255);
          px[c] = clampByte(linearToSrgb(lin + (lin * 0.42 + SKY_LINEAR[c] * 0.64 - lin) * glass) * 255);
        }
        for (let dy = 0; dy < up; dy++) {
          for (let dx = 0; dx < up; dx++) {
            const d = ((y * up + dy) * W + x * up + dx) * 4;
            rgba[d] = px[0];
            rgba[d + 1] = px[1];
            rgba[d + 2] = px[2];
            rgba[d + 3] = 255;
          }
        }
      }
    }
    out.push({ name: 'facade_' + layerNames[l].toLowerCase(), width: W, height: W, rgba, repeat: true, nearest: false, layer: l });
  }
  return out;
}

export function facadeMaterialsFor(textures) {
  return textures.map((t) => ({ name: 'Facade_' + t.name.replace(/^facade_/, ''), color: [1, 1, 1, 1], texture: t, roughness: 0.85, metallic: 0 }));
}

/** Pack same-sized textures into one grid atlas (for engines that want a single image). */
export function layersToAtlas(textures, opts = {}) {
  const n = textures.length;
  const pad = opts.padding || 0;
  const cols = opts.columns || Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const cw = textures[0].width + pad * 2, chh = textures[0].height + pad * 2;
  const W = cols * cw, H = rows * chh;
  const rgba = new Uint8Array(W * H * 4);
  const rects = [];
  textures.forEach((t, i) => {
    const ox = (i % cols) * cw, oy = Math.floor(i / cols) * chh;
    for (let y = -pad; y < t.height + pad; y++) {
      const sy = ((y % t.height) + t.height) % t.height; // padding repeats the tile (bleed-safe for tiling textures)
      for (let x = -pad; x < t.width + pad; x++) {
        const sx = ((x % t.width) + t.width) % t.width;
        const s = (sy * t.width + sx) * 4, d = ((oy + pad + y) * W + ox + pad + x) * 4;
        rgba[d] = t.rgba[s];
        rgba[d + 1] = t.rgba[s + 1];
        rgba[d + 2] = t.rgba[s + 2];
        rgba[d + 3] = t.rgba[s + 3];
      }
    }
    rects.push({ name: t.name, x: ox + pad, y: oy + pad, w: t.width, h: t.height, u0: (ox + pad) / W, v0: (oy + pad) / H, u1: (ox + pad + t.width) / W, v1: (oy + pad + t.height) / H });
  });
  return { texture: { name: opts.name || 'atlas', width: W, height: H, rgba, repeat: false }, rects };
}

const BAND_SKIRT = 0, BAND_GROUND = 1, BAND_UPPER = 2, BAND_PLAIN = 3;

export function buildingGroupToPrimitives(group, facadeMaterials) {
  const { position: P, uv: UV, nrm: N, color: C, style: S, index: I } = group;
  const builders = new Map(); // layer -> PrimBuilder
  const remap = new Map(); // layer * 4 + band -> Map(srcVertex -> new index)
  const builderOf = (layer) => {
    let b = builders.get(layer);
    if (!b) builders.set(layer, (b = new PrimBuilder(facadeMaterials[layer] || facadeMaterials[0])));
    return b;
  };
  const bandUV = (band, u, v, G) => {
    // game UV (v up, 0 = bottom row of the layer) -> glTF UV (v down, 0 = top row of the PNG)
    if (band === BAND_UPPER) return [u, 1 - (v - G)];
    if (band === BAND_GROUND) return [u, 1 - Math.min(0.985, Math.max(0.03, v / G))];
    if (band === BAND_SKIRT) return [u, 1 - 0.03];
    return [u, 1 - v];
  };
  const srcVertex = (i) => {
    const ao = N[i * 4 + 3] / 127;
    return [
      P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 4], N[i * 4 + 1], N[i * 4 + 2], UV[i * 2], UV[i * 2 + 1],
      (C[i * 4] / 128) * ao, (C[i * 4 + 1] / 128) * ao, (C[i * 4 + 2] / 128) * ao,
    ];
  };
  const emit = (b, band, G, vtx) => {
    const [u, v] = bandUV(band, vtx[6], vtx[7], G);
    return b.vertex(vtx[0], vtx[1], vtx[2], vtx[3], vtx[4], vtx[5], u, v, clampByte(vtx[8] * 255), clampByte(vtx[9] * 255), clampByte(vtx[10] * 255), 255);
  };
  const shared = (b, layer, band, G, i) => {
    const key = layer * 4 + band;
    let m = remap.get(key);
    if (!m) remap.set(key, (m = new Map()));
    let r = m.get(i);
    if (r === undefined) m.set(i, (r = emit(b, band, G, srcVertex(i))));
    return r;
  };
  const lerpV = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);
  /** Split a convex polygon (array of vertices) at v = c: returns [below, above]. */
  const cut = (poly, c) => {
    const below = [], above = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length];
      const da = a[7] - c, db = b[7] - c;
      if (da <= 0) below.push(a);
      if (da >= 0) above.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const m = lerpV(a, b, da / (da - db));
        m[7] = c;
        below.push(m);
        above.push(m);
      }
    }
    return [below, above];
  };
  const fan = (b, band, G, poly) => {
    if (poly.length < 3) return;
    const ids = poly.map((v) => emit(b, band, G, v));
    for (let k = 1; k + 1 < ids.length; k++) b.idx.push(ids[0], ids[k], ids[k + 1]);
  };

  for (let t = 0; t + 2 < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const upper = S[a * 4], ground = S[a * 4 + 1];
    const G = S[a * 4 + 3] / 32;
    if (G <= 0) {
      const bd = builderOf(upper);
      bd.idx.push(shared(bd, upper, BAND_PLAIN, 0, a), shared(bd, upper, BAND_PLAIN, 0, b), shared(bd, upper, BAND_PLAIN, 0, c));
      continue;
    }
    const va = UV[a * 2 + 1], vb = UV[b * 2 + 1], vc = UV[c * 2 + 1];
    const lo = Math.min(va, vb, vc), hi = Math.max(va, vb, vc);
    const EPS = 1e-4;
    if (lo >= G - EPS) {
      const bd = builderOf(upper);
      bd.idx.push(shared(bd, upper, BAND_UPPER, G, a), shared(bd, upper, BAND_UPPER, G, b), shared(bd, upper, BAND_UPPER, G, c));
    } else if (lo >= -EPS && hi <= G + EPS) {
      const bd = builderOf(ground);
      bd.idx.push(shared(bd, ground, BAND_GROUND, G, a), shared(bd, ground, BAND_GROUND, G, b), shared(bd, ground, BAND_GROUND, G, c));
    } else if (hi <= EPS) {
      const bd = builderOf(ground);
      bd.idx.push(shared(bd, ground, BAND_SKIRT, G, a), shared(bd, ground, BAND_SKIRT, G, b), shared(bd, ground, BAND_SKIRT, G, c));
    } else {
      const tri = [srcVertex(a), srcVertex(b), srcVertex(c)];
      const [skirt, rest] = cut(tri, 0);
      const [mid, top] = cut(rest, G);
      fan(builderOf(ground), BAND_SKIRT, G, skirt);
      fan(builderOf(ground), BAND_GROUND, G, mid);
      fan(builderOf(upper), BAND_UPPER, G, top);
    }
  }
  const out = [];
  for (const [layer, b] of [...builders].sort((x, y) => x[0] - y[0])) {
    if (!b.idx.length) continue;
    const prim = b.finish();
    prim.layer = layer;
    out.push(prim);
  }
  return out;
}

// ------------------------------------------------------------------------------------------ roads
// linear colours of src/world/roadMaterial.js
export const ROAD_COLORS = Object.freeze({
  asphalt: [0.066, 0.068, 0.074], concreteRoad: [0.3, 0.295, 0.28], gravel: [0.235, 0.2, 0.155], pavers: [0.3, 0.235, 0.2],
  sidewalk: [0.36, 0.355, 0.34], shoulder: [0.17, 0.155, 0.125], structure: [0.37, 0.365, 0.35], steel: [0.1, 0.23, 0.19],
  white: [0.8, 0.8, 0.78], yellow: [0.86, 0.55, 0.035],
});
const ROAD_KIND = { ROAD: 0, CAP: 1, SIDEWALK: 2, KERB: 3, SHOULDER: 4, CONCRETE: 5, STEEL: 6 };
const SURFACE_COLORS = [ROAD_COLORS.asphalt, ROAD_COLORS.concreteRoad, ROAD_COLORS.gravel, ROAD_COLORS.pavers];

/** Road chunk (buildRoadMeshes) -> up to three primitives, full-detail index range only. */
export function roadChunkToPrimitives(chunk, materials) {
  const n = chunk.vertexCount;
  const normal = new Float32Array(n * 3);
  const color = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const nx = chunk.normal[i * 4], ny = chunk.normal[i * 4 + 1], nz = chunk.normal[i * 4 + 2];
    const l = Math.hypot(nx, ny, nz) || 1;
    normal[i * 3] = nx / l;
    normal[i * 3 + 1] = ny / l;
    normal[i * 3 + 2] = nz / l;
    const kind = chunk.edgeA[i * 4 + 3];
    const shade = chunk.normal[i * 4 + 3] / 127;
    let c;
    if (kind <= ROAD_KIND.CAP) c = SURFACE_COLORS[chunk.edgeB[i * 4 + 3] & 3];
    else if (kind === ROAD_KIND.SIDEWALK) c = ROAD_COLORS.sidewalk;
    else if (kind === ROAD_KIND.KERB) c = ROAD_COLORS.sidewalk.map((v) => v * 0.9);
    else if (kind === ROAD_KIND.SHOULDER) c = ROAD_COLORS.shoulder;
    else if (kind === ROAD_KIND.CONCRETE) c = ROAD_COLORS.structure;
    else c = ROAD_COLORS.steel;
    color[i * 4] = clampByte(c[0] * shade * 255);
    color[i * 4 + 1] = clampByte(c[1] * shade * 255);
    color[i * 4 + 2] = clampByte(c[2] * shade * 255);
    color[i * 4 + 3] = 255;
  }
  const base = { position: chunk.position, normal, color, index: chunk.index };
  const lists = { asphalt: [], sidewalk: [], structure: [] };
  for (let t = chunk.fullStart / 3; t < chunk.indexCount / 3; t++) {
    const kind = chunk.edgeA[chunk.index[t * 3] * 4 + 3];
    if (kind <= ROAD_KIND.CAP || kind === ROAD_KIND.SHOULDER) lists.asphalt.push(t);
    else if (kind === ROAD_KIND.SIDEWALK || kind === ROAD_KIND.KERB) lists.sidewalk.push(t);
    else lists.structure.push(t);
  }
  const out = {};
  for (const k of Object.keys(lists)) {
    if (!lists[k].length) continue;
    out[k] = extractTriangles({ ...base, material: materials[k] }, lists[k]);
  }
  return out;
}

// --------------------------------------------------------------------------- generic typed meshes
export function typedMeshToPrimitive(mesh, material, opts = {}) {
  const position = mesh.position || mesh.positions;
  const n = position.length / 3;
  const srcN = mesh.normal || mesh.normals;
  const srcC = mesh.color || mesh.colors;
  let normal;
  if (srcN) {
    const stride = opts.normalSize || Math.round(srcN.length / n);
    normal = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = srcN[i * stride], y = srcN[i * stride + 1], z = srcN[i * stride + 2];
      const l = Math.hypot(x, y, z) || 1;
      normal[i * 3] = x / l;
      normal[i * 3 + 1] = y / l;
      normal[i * 3 + 2] = z / l;
    }
  }
  let color;
  if (srcC) {
    const stride = opts.colorSize || Math.round(srcC.length / n);
    const isFloat = srcC instanceof Float32Array;
    color = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        let v = isFloat ? srcC[i * stride + c] : srcC[i * stride + c] / 255;
        if (opts.srgbColors) v = srgbToLinear(v);
        color[i * 4 + c] = clampByte(v * 255);
      }
      color[i * 4 + 3] = 255;
    }
  }
  const srcI = mesh.index || mesh.indices;
  const srcUV = mesh.uv || mesh.uvs;
  return {
    position: position instanceof Float32Array ? position : Float32Array.from(position),
    normal, color,
    uv: srcUV ? Float32Array.from(srcUV) : undefined,
    index: srcI ? (srcI instanceof Uint32Array ? srcI : Uint32Array.from(srcI)) : undefined,
    material,
  };
}

export const railMeshToPrimitive = (mesh, material) => typedMeshToPrimitive(mesh, material, { colorSize: 3, normalSize: 3 });
export const lifeModelToPrimitive = (model, material) => typedMeshToPrimitive(model, material, { colorSize: 4, normalSize: 3 });

// ------------------------------------------------------------------------------ three.js Object3D
const COLOR_UNIFORMS = ['uColor', 'color', 'diffuse', 'uDiffuse', 'uTint', 'uBaseColor', 'uPaint', 'uPaintColor', 'uBodyColor', 'uAlbedo'];
const TEXTURE_UNIFORMS = ['map', 'uMap', 'uTex', 'tDiffuse', 'uTexture', 'uDiffuseMap', 'uAtlas', 'uAlbedoMap'];
const THREE_REPEAT = 1000, THREE_MIRROR = 1002, THREE_NEAREST = 1003, THREE_DOUBLE = 2;

function readAttribute(attr, comps) {
  const n = attr.count;
  const size = attr.itemSize;
  const out = new Float32Array(n * comps);
  const fast = !attr.isInterleavedBufferAttribute && !attr.normalized && attr.array;
  const get = [attr.getX, attr.getY, attr.getZ, attr.getW];
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < comps; c++) out[i * comps + c] = c < size ? (fast ? attr.array[i * size + c] : get[c].call(attr, i)) : c === 3 ? 1 : 0;
  }
  return out;
}

/** Default image reader: typed-array images directly, canvas / image / bitmap through a 2D canvas. */
function defaultReadImage(image) {
  if (!image) return null;
  if (image.data && image.width && image.height) {
    const px = image.width * image.height;
    const comps = Math.round(image.data.length / px);
    if (comps < 1 || comps > 4) return null;
    const rgba = new Uint8Array(px * 4);
    const scale = image.data instanceof Float32Array ? 255 : 1;
    for (let i = 0; i < px; i++) {
      const s = i * comps;
      const r = image.data[s] * scale;
      rgba[i * 4] = clampByte(r);
      rgba[i * 4 + 1] = clampByte(comps >= 3 ? image.data[s + 1] * scale : r);
      rgba[i * 4 + 2] = clampByte(comps >= 3 ? image.data[s + 2] * scale : r);
      rgba[i * 4 + 3] = comps === 4 ? clampByte(image.data[s + 3] * scale) : comps === 2 ? clampByte(image.data[s + 1] * scale) : 255;
    }
    return { width: image.width, height: image.height, rgba };
  }
  const w = image.naturalWidth || image.videoWidth || image.width, h = image.naturalHeight || image.videoHeight || image.height;
  if (!w || !h) return null;
  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(w, h);
  else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
  } else return null; // Node: canvas-backed textures need the browser path
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  return { width: w, height: h, rgba: new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer) };
}

export async function object3DToScene(root, opts = {}) {
  const readImage = opts.readImage || defaultReadImage;
  const textures = new Map();
  const materials = new Map();
  const warnings = [];
  root.updateMatrixWorld?.(true);

  const convertTexture = (tex) => {
    if (!tex || !tex.isTexture) return null;
    if (textures.has(tex)) return textures.get(tex);
    let out = null;
    try {
      const img = readImage(tex.image);
      if (img) {
        let rgba = img.rgba;
        if (tex.flipY) {
          // three flips image rows at upload when flipY is set; glTF has row 0 at v = 0, so flip here instead
          const stride = img.width * 4;
          const f = new Uint8Array(rgba.length);
          for (let y = 0; y < img.height; y++) f.set(rgba.subarray(y * stride, (y + 1) * stride), (img.height - 1 - y) * stride);
          rgba = f;
        }
        out = {
          name: (tex.name || 'texture_' + (textures.size + 1)).replace(/[^\w.-]+/g, '_'),
          width: img.width, height: img.height, rgba,
          repeat: tex.wrapS === THREE_REPEAT || tex.wrapS === THREE_MIRROR || tex.wrapT === THREE_REPEAT || tex.wrapT === THREE_MIRROR,
          nearest: tex.magFilter === THREE_NEAREST,
          transform: tex.repeat && tex.offset && (tex.repeat.x !== 1 || tex.repeat.y !== 1 || tex.offset.x !== 0 || tex.offset.y !== 0)
            ? { rx: tex.repeat.x, ry: tex.repeat.y, ox: tex.offset.x, oy: tex.offset.y } : null,
        };
      } else warnings.push(`texture "${tex.name || tex.uuid}" has no readable image`);
    } catch (err) {
      warnings.push(`texture "${tex.name || tex.uuid}": ${err.message}`);
    }
    textures.set(tex, out);
    return out;
  };

  const colorOf = (v) => {
    if (!v) return null;
    if (v.isColor) return [v.r, v.g, v.b];
    if (v.isVector3 || v.isVector4) return [v.x, v.y, v.z];
    if (Array.isArray(v) && v.length >= 3) return v.slice(0, 3);
    return null;
  };
  const convertMaterial = (m) => {
    if (!m) return null;
    if (materials.has(m)) return materials.get(m);
    let rgb = colorOf(m.color);
    let tex = m.map;
    if (m.isShaderMaterial || m.isRawShaderMaterial) {
      const u = m.uniforms || {};
      for (const k of COLOR_UNIFORMS) if (!rgb && u[k]) rgb = colorOf(u[k].value);
      for (const k of TEXTURE_UNIFORMS) if (!tex && u[k]?.value?.isTexture && !u[k].value.isDataArrayTexture && !u[k].value.isCubeTexture) tex = u[k].value;
    }
    rgb = rgb || [1, 1, 1];
    const opacity = m.opacity ?? 1;
    const out = {
      name: m.name || m.type || 'material',
      color: [rgb[0], rgb[1], rgb[2], m.transparent ? opacity : 1],
      texture: convertTexture(tex),
      metallic: typeof m.metalness === 'number' ? m.metalness : 0,
      roughness: typeof m.roughness === 'number' ? m.roughness : m.isMeshBasicMaterial ? 1 : 0.8,
      doubleSided: m.side === THREE_DOUBLE,
      vertexColors: !!m.vertexColors,
      shader: !!(m.isShaderMaterial || m.isRawShaderMaterial),
    };
    const em = colorOf(m.emissive);
    if (em) out.emissive = em.map((v) => v * (m.emissiveIntensity ?? 1));
    if (m.alphaTest > 0) {
      out.alphaMode = 'MASK';
      out.alphaCutoff = m.alphaTest;
    } else if (m.transparent) out.alphaMode = 'BLEND';
    materials.set(m, out);
    return out;
  };

  const geometryPrimitives = (obj) => {
    const g = obj.geometry;
    const pa = g?.attributes?.position;
    if (!pa || pa.count < 3) return [];
    const position = readAttribute(pa, 3);
    const normal = g.attributes.normal ? readAttribute(g.attributes.normal, 3) : undefined;
    let uv = g.attributes.uv ? readAttribute(g.attributes.uv, 2) : undefined;
    const ca = g.attributes.color;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let color;
    if (ca && mats.some((m) => m?.vertexColors || m?.isShaderMaterial)) {
      const f = readAttribute(ca, 4);
      color = new Uint8Array(pa.count * 4);
      for (let i = 0; i < f.length; i++) color[i] = clampByte(f[i] * 255);
    }
    const index = g.index ? Uint32Array.from(g.index.array) : (() => {
      const a = new Uint32Array(pa.count - (pa.count % 3));
      for (let i = 0; i < a.length; i++) a[i] = i;
      return a;
    })();
    const base = { position, normal, uv, color, index };
    const groups = g.groups?.length && Array.isArray(obj.material) ? g.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
    const out = [];
    for (const grp of groups) {
      const material = convertMaterial(mats[grp.materialIndex] || mats[0]);
      const start = Math.max(0, grp.start), end = Math.min(index.length, grp.start + grp.count);
      if (end - start < 3) continue;
      let prim;
      if (groups.length === 1) prim = { ...base, material };
      else {
        const tris = [];
        for (let t = Math.floor(start / 3); t < Math.floor(end / 3); t++) tris.push(t);
        prim = extractTriangles({ ...base, material }, tris);
      }
      const tf = material?.texture?.transform;
      if (tf && prim.uv) {
        const u2 = new Float32Array(prim.uv.length);
        for (let i = 0; i < u2.length; i += 2) {
          u2[i] = prim.uv[i] * tf.rx + tf.ox;
          u2[i + 1] = prim.uv[i + 1] * tf.ry + tf.oy;
        }
        prim.uv = u2;
      }
      if (material && !material.vertexColors && !material.shader) delete prim.color;
      out.push(prim);
    }
    return out;
  };

  const trs = (obj) => {
    let p = obj.position, q = obj.quaternion, s = obj.scale;
    if (obj.matrixAutoUpdate === false && obj.matrix?.decompose) {
      p = obj.position.clone();
      q = obj.quaternion.clone();
      s = obj.scale.clone();
      obj.matrix.decompose(p, q, s);
    }
    return { translation: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w], scale: [s.x, s.y, s.z] };
  };

  const used = new Map();
  const uniqueName = (base) => {
    const k = used.get(base) || 0;
    used.set(base, k + 1);
    return k ? `${base}_${k + 1}` : base;
  };
  const visit = (obj) => {
    if (!opts.includeHidden && obj.visible === false) return null;
    const node = { name: uniqueName(obj.name || obj.type || 'node'), ...trs(obj), children: [] };
    if (obj.userData && Object.keys(obj.userData).length) {
      try {
        node.extras = JSON.parse(JSON.stringify(obj.userData));
      } catch { /* non-serialisable userData is dropped */ }
    }
    if (obj.isMesh && !obj.isSkinnedMesh) {
      const prims = geometryPrimitives(obj);
      if (obj.isInstancedMesh && obj.instanceMatrix) {
        const m = obj.instanceMatrix.array;
        for (let i = 0; i < obj.count; i++) {
          node.children.push({ name: `${node.name}_i${i}`, matrix: Array.from(m.subarray(i * 16, i * 16 + 16)), primitives: prims });
        }
      } else if (prims.length) node.primitives = prims;
    }
    for (const c of obj.children || []) {
      const cn = visit(c);
      if (cn) node.children.push(cn);
    }
    if (!node.primitives && !node.children.length) return null; // lights, sprites, empty helpers
    if (!node.children.length) delete node.children;
    return node;
  };
  const rootNode = visit(root);
  return { name: opts.name || root.name || 'model', nodes: rootNode ? [rootNode] : [], warnings };
}
