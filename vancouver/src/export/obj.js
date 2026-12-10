// Wavefront OBJ + MTL writer and a small reader for round-trip tests.
// Pure ES module (browser + Node). Scene model: see scene.js.
//
// Public surface:
//   writeOBJ(scene, { mtlFile = 'model.mtl', textureUri = (tex) => tex.name + '.png', decimals = 4,
//                     vertexColors = true }) -> { obj: string, mtl: string, textures: Texture[] }
//       The node hierarchy is flattened (transforms applied); every primitive becomes one `o` object.
//       UVs are flipped to OBJ's bottom-left origin. Vertex colours use the widely supported
//       "v x y z r g b" extension with sRGB values 0..1 (Blender, MeshLab, Godot read it).
//   parseOBJ(text) -> { vertices, uvs, normals, triangles, bounds, objects: [{ name, material, triangles, bounds }],
//                       hasVertexColors, mtllib }
import { flattenScene, emptyBounds, growBounds, linearToSrgb } from './scene.js';
import { indexOf } from './chunk.js';

export function writeOBJ(scene, opts = {}) {
  const mtlFile = opts.mtlFile || 'model.mtl';
  const textureUri = opts.textureUri || ((t) => `${t.name}.png`);
  const k = Math.pow(10, opts.decimals ?? 4);
  const r = (v) => Math.round(v * k) / k;
  const withColors = opts.vertexColors !== false;
  const flat = flattenScene(scene);
  const out = [`# vancouver-sim exporter 1.0\n# units: metres, +Y up, +X east, -Z north\nmtllib ${mtlFile}\n`];
  const materials = new Map();
  const usedNames = new Set();
  const matName = (m) => {
    if (!m) return null;
    if (!materials.has(m)) {
      let base = String(m.name || 'material').replace(/\s+/g, '_');
      let name = base;
      for (let i = 2; usedNames.has(name); i++) name = `${base}_${i}`;
      usedNames.add(name);
      materials.set(m, name);
    }
    return materials.get(m);
  };
  const srgbLut = new Float32Array(256);
  for (let i = 0; i < 256; i++) srgbLut[i] = Math.round(linearToSrgb(i / 255) * 1000) / 1000;
  let vBase = 1, vtBase = 1, vnBase = 1;
  for (const { name, prim, material } of flat) {
    const n = prim.position.length / 3;
    const lines = [`o ${String(name).replace(/\s+/g, '_')}\n`];
    const p = prim.position;
    const c = withColors ? prim.color : null;
    for (let i = 0; i < n; i++) {
      let l = `v ${r(p[i * 3])} ${r(p[i * 3 + 1])} ${r(p[i * 3 + 2])}`;
      if (c) l += ` ${srgbLut[c[i * 4]]} ${srgbLut[c[i * 4 + 1]]} ${srgbLut[c[i * 4 + 2]]}`;
      lines.push(l + '\n');
    }
    if (prim.uv) for (let i = 0; i < n; i++) lines.push(`vt ${r(prim.uv[i * 2])} ${r(1 - prim.uv[i * 2 + 1])}\n`);
    if (prim.normal) for (let i = 0; i < n; i++) lines.push(`vn ${r(prim.normal[i * 3])} ${r(prim.normal[i * 3 + 1])} ${r(prim.normal[i * 3 + 2])}\n`);
    const mn = matName(material);
    if (mn) lines.push(`usemtl ${mn}\n`);
    const idx = indexOf(prim);
    const hasT = !!prim.uv, hasN = !!prim.normal;
    const ref = (i) => {
      const v = vBase + i;
      if (hasT && hasN) return `${v}/${vtBase + i}/${vnBase + i}`;
      if (hasT) return `${v}/${vtBase + i}`;
      if (hasN) return `${v}//${vnBase + i}`;
      return String(v);
    };
    for (let i = 0; i + 2 < idx.length; i += 3) lines.push(`f ${ref(idx[i])} ${ref(idx[i + 1])} ${ref(idx[i + 2])}\n`);
    out.push(lines.join(''));
    vBase += n;
    if (hasT) vtBase += n;
    if (hasN) vnBase += n;
  }
  const mtl = ['# vancouver-sim exporter 1.0\n'];
  const textures = [];
  for (const [m, name] of materials) {
    const col = m.color || [1, 1, 1, 1];
    const s = (v) => Math.round(linearToSrgb(Math.max(0, Math.min(1, v))) * 1000) / 1000;
    mtl.push(`newmtl ${name}\nKd ${s(col[0])} ${s(col[1])} ${s(col[2])}\nKa 0 0 0\nKs 0 0 0\nNs 10\nd ${col[3] ?? 1}\nillum 1\n`);
    if (m.emissive && (m.emissive[0] || m.emissive[1] || m.emissive[2])) mtl.push(`Ke ${s(m.emissive[0])} ${s(m.emissive[1])} ${s(m.emissive[2])}\n`);
    if (m.texture) {
      mtl.push(`map_Kd ${m.texture.uri || textureUri(m.texture)}\n`);
      if (!textures.includes(m.texture)) textures.push(m.texture);
    }
    mtl.push('\n');
  }
  return { obj: out.join(''), mtl: mtl.join(''), textures };
}

export function parseOBJ(text) {
  const bounds = emptyBounds();
  const objects = [];
  let cur = null;
  let vertices = 0, uvs = 0, normals = 0, triangles = 0, hasVertexColors = false, mtllib = null;
  const pos = [];
  const open = (name) => {
    cur = { name, material: null, triangles: 0, bounds: emptyBounds() };
    objects.push(cur);
  };
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line || line[0] === '#') continue;
    const sp = line.indexOf(' ');
    const key = sp < 0 ? line : line.slice(0, sp);
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    if (key === 'v') {
      const f = rest.split(/\s+/).map(Number);
      if (f.length < 3 || f.some((v) => !Number.isFinite(v))) throw new Error('obj: bad vertex line: ' + line);
      if (f.length >= 6) hasVertexColors = true;
      pos.push(f[0], f[1], f[2]);
      growBounds(bounds, f[0], f[1], f[2]);
      vertices++;
    } else if (key === 'vt') uvs++;
    else if (key === 'vn') normals++;
    else if (key === 'o' || key === 'g') open(rest);
    else if (key === 'usemtl') {
      if (!cur) open('default');
      cur.material = rest;
    } else if (key === 'mtllib') mtllib = rest;
    else if (key === 'f') {
      if (!cur) open('default');
      const refs = rest.split(/\s+/);
      if (refs.length < 3) throw new Error('obj: face with fewer than 3 vertices');
      for (const ref of refs) {
        const parts = ref.split('/');
        const vi = parseInt(parts[0], 10);
        if (!(vi >= 1 && vi <= vertices)) throw new Error('obj: face references missing vertex ' + ref);
        if (parts[1] && !(parseInt(parts[1], 10) <= uvs)) throw new Error('obj: face references missing vt ' + ref);
        if (parts[2] && !(parseInt(parts[2], 10) <= normals)) throw new Error('obj: face references missing vn ' + ref);
        growBounds(cur.bounds, pos[(vi - 1) * 3], pos[(vi - 1) * 3 + 1], pos[(vi - 1) * 3 + 2]);
      }
      cur.triangles += refs.length - 2;
      triangles += refs.length - 2;
    }
  }
  return { vertices, uvs, normals, triangles, bounds, objects, hasVertexColors, mtllib };
}
