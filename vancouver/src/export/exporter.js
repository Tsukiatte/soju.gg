// The export engine: one implementation for the Node CLI (tools/export/export.mjs) and the in-browser
// exporter (export.html). Pure ES module; all file access goes through `io`, all output through `sink`.
//
// Public surface:
//   await runExport({ io, sink, preset, region, layers, origin, format, options, onProgress, log }) -> manifest
//     io     { readBin(rel) -> ArrayBuffer | null   (gunzipped *.bin under data/)
//              readJSON(rel) -> object | null
//              decodeImage(rel) -> { width, height, rgba | data } | null      (basemap tiles)
//              prefetchImages?(rels)                                            optional batch warm-up
//              readText?(rel) -> string | null   (project-root relative; the Roblox placement script)
//              modelPack?(kind) -> [{ name, scene, meta }]                      'cars' | 'landmarks' (browser only) }
//     sink   { write(path, Uint8Array) -> void | Promise }
//     preset object from presets.js (getPreset)          region { minX, minZ, maxX, maxZ } world metres
//     layers array of layer ids (presets.LAYERS)         origin { x, y, z } world metres -> export (0, 0, 0)
//     format 'glb' | 'obj' (default preset.format)
//     options { metresPerPixel, colorMetresPerPixel, worldHeightmap, paintLift, terrainMeshStep, terrainTexturePx }
//   EXPORT_VERSION
//
// Output layout (see docs/contracts/export.md): manifest.json, meshes/*.glb, models/*.glb,
// textures/*.png, terrain/*, instances/*, data/*, roblox/* (roblox preset).
import { writeGLB, collectTextures, texturePNG } from './glb.js';
import { writeOBJ } from './obj.js';
import { encodePNG } from './png.js';
import { sceneStats, boundsCenter, boundsValid, flattenScene } from './scene.js';
import { regionInfo } from './region.js';
import { ROBLOX, LANDCLASS, LANDCLASS_TO_ROBLOX, robloxMaterialRGB } from './presets.js';
import { decodeHeights, sampleHeight, resampleHeights, quantizeHeights, cropRawHeights, renderBasemap, cropLandclass, landclassToRGB, terrainTilePrimitive } from './terrain.js';
import { LAYER_EXPORTERS, MeshCollector } from './layers.js';
import { buildRobloxKit } from './robloxKit.js';
import { HALF, HN, HCELL, TILE, HEIGHT_SCALE, HEIGHT_OFFSET } from '../core/config.js';

export const EXPORT_VERSION = 1;
const ROBLOX_TERRAIN_FLOOR_M = 8;
const r3 = (v) => Math.round(v * 1000) / 1000;
const utf8 = new TextEncoder();

/** Box-filter a texture down so neither side exceeds `max` pixels. */
function fitTexture(tex, max) {
  if (tex.width <= max && tex.height <= max) return tex;
  const f = Math.ceil(Math.max(tex.width, tex.height) / max);
  const W = Math.max(1, Math.floor(tex.width / f)), H = Math.max(1, Math.floor(tex.height / f));
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const acc = [0, 0, 0, 0];
      for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
        const s = ((y * f + dy) * tex.width + x * f + dx) * 4;
        for (let c = 0; c < 4; c++) acc[c] += tex.rgba[s + c];
      }
      for (let c = 0; c < 4; c++) rgba[(y * W + x) * 4 + c] = Math.round(acc[c] / (f * f));
    }
  }
  tex.width = W;
  tex.height = H;
  tex.rgba = rgba;
  tex.png = null;
  return tex;
}

export async function runExport(cfg) {
  const { io, sink, preset, region } = cfg;
  const layers = cfg.layers || [];
  const format = cfg.format || preset.format || 'glb';
  const origin = cfg.origin || { x: 0, y: 0, z: 0 };
  const options = cfg.options || {};
  const log = cfg.log || (() => {});
  const t0 = Date.now();
  const warnings = [];
  const s = preset.unitScale;
  const info = regionInfo(region);

  const manifest = {
    generator: 'vancouver-sim exporter', version: EXPORT_VERSION, created: new Date().toISOString(),
    preset: preset.name, format,
    units: preset.unitName, unitScale: s, metresPerUnit: 1 / s,
    axes: '+X east, +Y up, -Z north (right-handed, same as glTF and the game). Yaw = compass bearing, clockwise from north; rotate models by -yaw about +Y.',
    origin: { world: { x: origin.x, y: origin.y, z: origin.z }, note: 'export position = (game world position - origin.world) * unitScale' },
    region: {
      world: { minX: region.minX, minZ: region.minZ, maxX: region.maxX, maxZ: region.maxZ },
      export: { min: [r3((region.minX - origin.x) * s), r3((region.minZ - origin.z) * s)], max: [r3((region.maxX - origin.x) * s), r3((region.maxZ - origin.z) * s)], note: '[x, z] in export units' },
      widthM: info.widthM, heightM: info.heightM, areaKm2: r3(info.areaKm2), center: info.center, corners: info.corners,
    },
    limits: { triangleBudget: Number.isFinite(preset.triangleBudget) ? preset.triangleBudget : null, maxTriangles: Number.isFinite(preset.maxTriangles) ? preset.maxTriangles : null, maxVertices: preset.maxVertices, maxExtent: Number.isFinite(preset.maxExtentM) ? r3(preset.maxExtentM * s) : null, maxTextureSize: preset.maxTextureSize },
    layers: {}, terrain: null, water: null, instances: {}, files: [], meshes: [], totals: {}, warnings,
    attribution: 'Map data (c) OpenStreetMap contributors (ODbL), Overture Maps Foundation, Mapzen / AWS Terrain Tiles, NRCan HRDEM. Keep this notice with redistributed exports.',
  };

  const written = new Set();
  const ctx = {
    io, preset, region, origin, options, manifest, format,
    log,
    warn(msg) {
      warnings.push(msg);
      log('warning: ' + msg);
    },
    progress(label, frac) {
      cfg.onProgress?.(label, Math.max(0, Math.min(1, frac)));
    },
    toExport: (x, y, z) => [(x - origin.x) * s, (y - origin.y) * s, (z - origin.z) * s],
    heights: null, landclass: null, kit: { instances: {} },
    heightAt: () => 0, landclassAt: () => 0,
    async write(path, bytes, meta = {}) {
      if (typeof bytes === 'string') bytes = utf8.encode(bytes);
      await sink.write(path, bytes);
      const entry = { path, bytes: bytes.length, ...meta };
      manifest.files.push(entry);
      return entry;
    },
    async writeTexture(tex, meta = {}) {
      fitTexture(tex, preset.maxTextureSize);
      const path = `textures/${tex.name}.png`;
      if (written.has(path)) return path;
      written.add(path);
      await ctx.write(path, await texturePNG(tex), { type: 'texture', width: tex.width, height: tex.height, ...meta });
      return path;
    },
    async writeScene(base, scene, meta = {}) {
      const textures = collectTextures(scene);
      for (const t of textures) fitTexture(t, preset.maxTextureSize);
      const stats = sceneStats(scene);
      const entry = { layer: meta.layer, type: meta.type || 'mesh', triangles: stats.triangles, vertices: stats.vertices, nodes: stats.nodes };
      if (boundsValid(stats.bounds)) {
        entry.bounds = { min: stats.bounds.min.map(r3), max: stats.bounds.max.map(r3) };
        entry.position = boundsCenter(stats.bounds).map(r3);
      }
      const depth = base.split('/').length - 1;
      const up = '../'.repeat(depth);
      const uri = (t) => `${up}textures/${t.name}.png`;
      let path;
      if (format === 'obj') {
        const name = base.split('/').pop();
        const { obj, mtl } = writeOBJ(scene, { mtlFile: name + '.mtl', textureUri: uri });
        path = base + '.obj';
        await ctx.write(base + '.mtl', mtl, { layer: meta.layer, type: 'material-library' });
        for (const t of textures) await ctx.writeTexture(t, { layer: meta.layer });
        entry.note = 'OBJ has no node transforms: vertices are absolute export coordinates';
        Object.assign(entry, await ctx.write(path, obj, entry));
      } else {
        const embed = preset.embedTextures !== false;
        const bytes = await writeGLB(scene, { embedTextures: embed, textureUri: uri });
        if (!embed || preset.separateTextures) for (const t of textures) await ctx.writeTexture(t, { layer: meta.layer });
        path = base + '.glb';
        entry.texturesEmbedded = embed;
        Object.assign(entry, await ctx.write(path, bytes, entry));
      }
      if (meta.records) {
        for (const r of meta.records) {
          r.file = path;
          manifest.meshes.push(r);
        }
        manifest.files[manifest.files.length - 1].meshes = meta.records.map((r) => r.name);
      }
      if (meta.templates) manifest.files[manifest.files.length - 1].templates = meta.templates.map((t) => t.name);
      if (meta.extra) Object.assign(manifest.files[manifest.files.length - 1], meta.extra);
      return entry;
    },
  };

  // ---- shared inputs
  ctx.progress('loading terrain', 0);
  const hb = await io.readBin('terrain/height.bin');
  if (hb) {
    ctx.heights = decodeHeights(hb);
    ctx.heightAt = (x, z) => sampleHeight(ctx.heights, x, z);
  } else ctx.warn('data/terrain/height.bin not found: everything is placed at elevation 0');
  const lb = await io.readBin('terrain/landclass.bin');
  if (lb) {
    ctx.landclass = new Uint8Array(lb);
    ctx.landclassAt = (x, z) => {
      const i = Math.min(HN - 1, Math.max(0, Math.floor((x + HALF) / HCELL))), j = Math.min(HN - 1, Math.max(0, Math.floor((z + HALF) / HCELL)));
      return ctx.landclass[j * HN + i];
    };
  }

  // ---- layers, in a fixed order
  const order = ['terrain', 'terrainmesh', 'buildings', 'roads', 'rail', 'trees', 'props', 'water', 'landmarks', 'cars', 'data'];
  const run = { terrain: exportTerrain, terrainmesh: exportTerrainMesh, landmarks: (c) => exportModelPack(c, 'landmarks'), cars: (c) => exportModelPack(c, 'cars'), ...LAYER_EXPORTERS };
  const todo = order.filter((l) => layers.includes(l));
  for (const l of layers) if (!order.includes(l)) ctx.warn(`unknown layer "${l}" ignored`);
  for (let i = 0; i < todo.length; i++) {
    const layer = todo[i];
    const tl = Date.now();
    ctx.progress(layer, 0);
    cfg.onLayer?.(layer, i, todo.length);
    try {
      await run[layer](ctx);
    } catch (err) {
      ctx.warn(`layer ${layer} failed: ${err.stack || err.message}`);
    }
    manifest.layers[layer] = { ...(manifest.layers[layer] || {}), seconds: r3((Date.now() - tl) / 1000) };
    ctx.progress(layer, 1);
  }

  // ---- totals, Roblox kit, manifest
  manifest.totals = {
    meshes: manifest.meshes.length,
    triangles: manifest.files.reduce((n, f) => n + (f.type === 'mesh' ? f.triangles || 0 : 0), 0),
    modelTriangles: manifest.files.reduce((n, f) => n + (f.type === 'models' ? f.triangles || 0 : 0), 0),
    largestMeshTriangles: manifest.meshes.reduce((n, m) => Math.max(n, m.triangles), 0),
    largestMeshExtent: manifest.meshes.reduce((n, m) => Math.max(n, ...m.size), 0),
    instances: Object.values(manifest.instances).reduce((n, i) => n + i.count, 0),
    seconds: 0,
  };
  if (preset.name === 'roblox') {
    let luau = null;
    try {
      luau = (await io.readText?.('tools/export/roblox/place_assets.luau')) || null;
    } catch { /* kit is written without the script */ }
    if (!luau) ctx.warn('roblox: tools/export/roblox/place_assets.luau not found, VanSimKit.rbxmx has no PlaceAssets module');
    for (const f of buildRobloxKit(manifest, ctx.kit, luau)) await ctx.write(f.path, f.text, { layer: 'roblox', type: 'script' });
  }
  await ctx.write('README.txt', readmeText(manifest), { type: 'doc' });
  manifest.totals.seconds = r3((Date.now() - t0) / 1000);
  manifest.totals.files = manifest.files.length + 1;
  manifest.totals.bytes = manifest.files.reduce((n, f) => n + f.bytes, 0);
  await sink.write('manifest.json', utf8.encode(JSON.stringify(manifest, null, 1)));
  ctx.progress('done', 1);
  return manifest;
}

function readmeText(m) {
  const t = m.terrain?.roblox;
  const lines = [
    'Vancouver Sim asset export',
    '==========================',
    `preset: ${m.preset}   format: ${m.format}   units: ${m.units} (1 unit = ${r3(m.metresPerUnit)} m)`,
    `region: ${Math.round(m.region.widthM)} x ${Math.round(m.region.heightM)} m around lat ${m.region.center.lat}, lon ${m.region.center.lon}`,
    `axes:   ${m.axes}`,
    `totals: ${m.totals.meshes} meshes, ${m.totals.triangles} triangles, ${m.totals.instances} instances`,
    '',
    'manifest.json    every file and every mesh with its position, size and triangle count',
    'meshes/          world geometry in chunks; each mesh is centred on its own origin, the node translation',
    '                 (and manifest "position") puts it back in place',
    'models/          one model per tree / prop type (+ cars, landmarks when exported from the browser)',
    'instances/       where those models go: JSON and CSV (model, type, x, y, z, yawDeg, scale, scaleX/Y/Z)',
    'terrain/         16-bit heightmap PNG + JSON sidecar, colour map, land-class maps',
    'textures/        PNG textures (also embedded in the .glb files unless exported with --no-embed)',
    'data/            roads.geojson, places, landmarks, race routes, rail lines',
    '',
    'Full guide: EXPORT.md in the game folder (Blender / Unity / Godot / Roblox step by step).',
  ];
  if (m.preset === 'roblox' && t) {
    lines.push('', 'Roblox quick reference', '----------------------',
      `Terrain Editor > Import: heightmap ${t.heightmap}, colormap ${t.colormap}`,
      `  Position X, Y, Z = ${t.position.join(', ')}     Size X, Y, Z = ${t.size.join(', ')}   (studs)`,
      'File > Import 3D: meshes/*.glb with Scale Unit = Stud, Anchored on, Merge Meshes off,',
      '  "Insert Using Scene Position" on. Then drag roblox/VanSimKit.rbxmx into ServerStorage and run in the',
      '  command bar:  require(game.ServerStorage.VanSimKit.PlaceAssets).run()');
  }
  lines.push('', m.attribution, '');
  return lines.join('\n');
}

// ----------------------------------------------------------------------------------------- terrain
async function png(ctx, path, img, meta) {
  return ctx.write(path, await encodePNG(img), { layer: 'terrain', type: 'image', width: img.width, height: img.height, ...meta });
}

async function exportTerrain(ctx) {
  const { io, preset, region, origin, options } = ctx;
  if (!ctx.heights) return ctx.warn('terrain: no heightmap data, layer skipped');
  const s = preset.unitScale;
  const isRoblox = preset.name === 'roblox';
  let mpp = options.metresPerPixel || preset.terrain.metresPerPixel;
  const maxPx = preset.terrain.maxPixels;
  let W = Math.max(2, Math.ceil((region.maxX - region.minX) / mpp - 1e-9)), H = Math.max(2, Math.ceil((region.maxZ - region.minZ) / mpp - 1e-9));
  if (W > maxPx || H > maxPx) {
    const k = Math.max(W, H) / maxPx;
    ctx.warn(`terrain: ${W} x ${H} px exceeds the ${maxPx} px limit of the preset` + (isRoblox
      ? `; the heightmap is written at ${r3(mpp * k)} m per pixel instead and no longer matches 4 studs per pixel: scale the Size in the import dialog as given in terrain/heightmap.json, or export a smaller region`
      : `; resolution reduced to ${r3(mpp * k)} m per pixel`));
    mpp *= k;
    W = Math.max(2, Math.ceil((region.maxX - region.minX) / mpp - 1e-9));
    H = Math.max(2, Math.ceil((region.maxZ - region.minZ) / mpp - 1e-9));
  }
  // the image covers whole pixels, starting at the region's north-west corner
  const box = { minX: region.minX, minZ: region.minZ, maxX: region.minX + W * mpp, maxZ: region.minZ + H * mpp };
  ctx.progress('terrain', 0.05);
  const { metres, min, max } = resampleHeights(ctx.heights, box, W, H);
  // Roblox fills the terrain from the bottom of the box up to the height: keep some ground under the lowest point
  let lo = Math.floor(min) - (isRoblox ? ROBLOX_TERRAIN_FLOOR_M : 0), hi = Math.ceil(max + 1e-6);
  if (hi - lo < 4) hi = lo + 4;
  if (isRoblox) {
    // vertical size = whole voxels (4 studs), so the numbers typed into the import dialog are exact
    const voxel = ROBLOX.terrainVoxelStuds / s;
    hi = lo + Math.ceil((hi - lo) / voxel) * voxel;
  }
  const q16 = quantizeHeights(metres, lo, hi, 16);
  await png(ctx, 'terrain/heightmap.png', { width: W, height: H, data: q16, channels: 1, depth: 16 }, { kind: 'heightmap' });
  if (isRoblox) await png(ctx, 'terrain/heightmap_8bit.png', { width: W, height: H, data: quantizeHeights(metres, lo, hi, 8), channels: 1, depth: 8 }, { kind: 'heightmap-8bit' });
  ctx.progress('terrain', 0.25);

  // native samples, lossless
  const raw = cropRawHeights(ctx.heights, region);
  await png(ctx, 'terrain/heightmap_native_16m.png', { width: raw.width, height: raw.height, data: raw.data, channels: 1, depth: 16 }, { kind: 'heightmap-native' });
  if (options.worldHeightmap) {
    const n = HN + 1;
    await png(ctx, 'terrain/world_height_16m.png', { width: n, height: n, data: ctx.heights, channels: 1, depth: 16 }, { kind: 'heightmap-world' });
  }

  // land classes: ids (grey), preview colours, Roblox material key colours
  const ids = cropLandclass(ctx.landclass, box, W, H);
  let palette = null;
  try {
    palette = (await import(new URL('../world/textures/ground.js', import.meta.url).href)).LC_PALETTE;
  } catch { /* preview colours fall back to grey */ }
  await png(ctx, 'terrain/landclass.png', { width: W, height: H, data: ids, channels: 1, depth: 8 }, { kind: 'landclass-ids' });
  await png(ctx, 'terrain/landclass_colors.png', { width: W, height: H, data: landclassToRGB(ids, (c) => (palette ? [palette[c * 3], palette[c * 3 + 1], palette[c * 3 + 2]] : [c * 16, c * 16, c * 16])), channels: 3, depth: 8 }, { kind: 'landclass-preview' });
  await png(ctx, 'terrain/roblox_colormap.png', { width: W, height: H, data: landclassToRGB(ids, (c) => robloxMaterialRGB(LANDCLASS_TO_ROBLOX[c] || 'Ground')), channels: 3, depth: 8 }, { kind: 'roblox-material-colormap' });
  ctx.progress('terrain', 0.4);

  // colour map from the basemap pyramid
  let colour = null;
  const mapIndex = await io.readJSON('map/index.json');
  if (mapIndex) {
    let cmpp = options.colorMetresPerPixel || Math.min(mpp, 2);
    let CW = Math.round((box.maxX - box.minX) / cmpp), CH = Math.round((box.maxZ - box.minZ) / cmpp);
    const cmax = Math.max(maxPx, 4096);
    if (CW > cmax || CH > cmax) {
      const k = Math.max(CW, CH) / cmax;
      cmpp *= k;
      CW = Math.round((box.maxX - box.minX) / cmpp);
      CH = Math.round((box.maxZ - box.minZ) / cmpp);
    }
    try {
      const { rgb, level } = await renderBasemap(io, mapIndex, box, CW, CH, (f) => ctx.progress('terrain', 0.4 + 0.5 * f));
      await png(ctx, 'terrain/colormap.png', { width: CW, height: CH, data: rgb, channels: 3, depth: 8 }, { kind: 'colormap' });
      colour = { file: 'terrain/colormap.png', width: CW, height: CH, metresPerPixel: r3(cmpp), basemapLevel: level };
    } catch (err) {
      ctx.warn(`terrain: colour map failed (${err.message})`);
    }
  } else ctx.warn('terrain: data/map/index.json not found, no colour map');

  const corner = (x, z) => regionInfo({ minX: x, minZ: z, maxX: x, maxZ: z }).center;
  const side = {
    file: 'terrain/heightmap.png', width: W, height: H, bitDepth: 16, metresPerPixel: r3(mpp),
    minHeight: lo, maxHeight: r3(hi), dataMinHeight: r3(min), dataMaxHeight: r3(max),
    verticalScale: (hi - lo) / 65535,
    formula: 'height in metres = minHeight + pixel / 65535 * (maxHeight - minHeight); sea level = 0 m',
    layout: 'row 0 = north edge, column 0 = west edge; every pixel is the height at its centre (bilinear resample of the 16 m grid)',
    worldBounds: { minX: box.minX, minZ: box.minZ, maxX: box.maxX, maxZ: box.maxZ },
    exportBounds: { min: ctx.toExport(box.minX, lo, box.minZ).map(r3), max: ctx.toExport(box.maxX, hi, box.maxZ).map(r3), units: preset.unitName },
    latLonCorners: { nw: corner(box.minX, box.minZ), ne: corner(box.maxX, box.minZ), sw: corner(box.minX, box.maxZ), se: corner(box.maxX, box.maxZ) },
    native: { file: 'terrain/heightmap_native_16m.png', width: raw.width, height: raw.height, metresPerPixel: 16, formula: `height in metres = pixel * ${HEIGHT_SCALE} + (${HEIGHT_OFFSET})`, worldBounds: raw.bounds, layout: 'samples ON the 16 m grid lines (first / last column lie on the bounds)' },
    colormap: colour,
    landclass: { ids: 'terrain/landclass.png', preview: 'terrain/landclass_colors.png', classes: LANDCLASS.map((name, id) => ({ id, name, robloxMaterial: LANDCLASS_TO_ROBLOX[id] })) },
  };
  // numbers for the Roblox Terrain Editor > Import dialog (always written; they also document the box)
  const mps = ROBLOX.metresPerStud;
  const studs = isRoblox ? 1 / s : mps; // metres per stud used by this export
  side.roblox = {
    heightmap: 'terrain/heightmap.png', heightmap8bit: isRoblox ? 'terrain/heightmap_8bit.png' : null, colormap: 'terrain/roblox_colormap.png',
    studsPerPixel: r3(mpp / studs),
    position: [r3((box.minX + box.maxX) / 2 - origin.x) / studs, ((lo + hi) / 2 - origin.y) / studs, r3((box.minZ + box.maxZ) / 2 - origin.z) / studs].map(r3),
    size: [(box.maxX - box.minX) / studs, (hi - lo) / studs, (box.maxZ - box.minZ) / studs].map(r3),
    seaLevelY: r3((0 - origin.y) / studs),
    materials: Object.fromEntries(LANDCLASS.map((name, id) => [name, LANDCLASS_TO_ROBLOX[id]])),
    note: 'Type Position and Size into the Import tool of the Terrain Editor. Size X / Z = pixels x 4 studs. Black = bottom of the box, white = top.',
  };
  await ctx.write('terrain/heightmap.json', JSON.stringify(side, null, 1), { layer: 'terrain', type: 'data' });
  ctx.manifest.terrain = side;
  ctx.manifest.layers.terrain = { width: W, height: H, metresPerPixel: r3(mpp), minHeight: lo, maxHeight: r3(hi) };
  ctx.log(`terrain: ${W} x ${H} px at ${r3(mpp)} m/px, heights ${lo} .. ${r3(hi)} m` + (colour ? `, colour map ${colour.width} x ${colour.height}` : ''));
}

async function exportTerrainMesh(ctx) {
  const { io, region, preset, options } = ctx;
  if (!ctx.heights) return ctx.warn('terrainmesh: no heightmap data, layer skipped');
  const step = options.terrainMeshStep || preset.terrain.meshStepM || 16;
  const texPx = Math.min(preset.maxTextureSize, options.terrainTexturePx || 256);
  const mapIndex = await io.readJSON('map/index.json');
  const collector = new MeshCollector(ctx, 'terrainmesh', 'terrain');
  const tx0 = Math.floor((region.minX + HALF) / TILE), tx1 = Math.floor((region.maxX + HALF - 1e-6) / TILE);
  const tz0 = Math.floor((region.minZ + HALF) / TILE), tz1 = Math.floor((region.maxZ + HALF - 1e-6) / TILE);
  const total = (tx1 - tx0 + 1) * (tz1 - tz0 + 1);
  let done = 0;
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const { prim, box } = terrainTilePrimitive(ctx.heights, tx, tz, step);
      const material = { name: `Terrain_${tx}_${tz}`, color: [1, 1, 1, 1], roughness: 1 };
      if (mapIndex) {
        try {
          const { rgb } = await renderBasemap(io, mapIndex, box, texPx, texPx);
          const rgba = new Uint8Array(texPx * texPx * 4);
          for (let i = 0; i < texPx * texPx; i++) {
            rgba[i * 4] = rgb[i * 3];
            rgba[i * 4 + 1] = rgb[i * 3 + 1];
            rgba[i * 4 + 2] = rgb[i * 3 + 2];
            rgba[i * 4 + 3] = 255;
          }
          material.texture = { name: `terrain_${tx}_${tz}`, width: texPx, height: texPx, rgba, repeat: false };
        } catch (err) {
          ctx.warn(`terrainmesh: texture of tile ${tx}_${tz} failed (${err.message})`);
        }
      }
      prim.material = material;
      await collector.add(prim, { name: `terrain_${tx}_${tz}`, origin: [box.minX, 0, box.minZ], category: 'terrain', collision: ROBLOX.collisionFidelity.terrainmesh });
      ctx.progress('terrainmesh', ++done / total);
    }
  }
  await collector.flush();
  ctx.manifest.layers.terrainmesh = { tiles: total, stepM: step, texturePx: texPx, meshes: collector.meshes, triangles: collector.triangles, note: 'Whole 512 m tiles that touch the region (not clipped). Same triangulation as the game terrain.' };
  ctx.log(`terrainmesh: ${total} tiles -> ${collector.meshes} meshes, ${collector.triangles} triangles`);
}

// ------------------------------------------------------------------------------ cars / landmarks
/** Multiplies every length of a scene (vertices and node offsets) by s. */
function scaleScene(scene, s) {
  const seen = new Set();
  const visit = (n) => {
    if (n.translation) n.translation = n.translation.map((v) => v * s);
    if (n.matrix) {
      n.matrix = Float64Array.from(n.matrix);
      for (const k of [12, 13, 14]) n.matrix[k] *= s;
    }
    for (const prim of n.primitives || []) {
      if (seen.has(prim.position)) continue;
      seen.add(prim.position);
      for (let i = 0; i < prim.position.length; i++) prim.position[i] *= s;
    }
    (n.children || []).forEach(visit);
  };
  scene.nodes.forEach(visit);
}

/**
 * Model packs come from three.js builders and need a browser: io.modelPack(kind) supplies ready scenes
 * (metres, model frame). Cars are written as models/cars/<id>.glb with their node hierarchy; landmarks
 * inside the region are placed in the world and go through the same chunking as the other meshes.
 */
async function exportModelPack(ctx, kind) {
  if (!ctx.io.modelPack) return ctx.warn(`${kind}: three.js model builders need a browser; use export.html or run the CLI with --browser`);
  const list = await ctx.io.modelPack(kind, ctx);
  if (!list || !list.length) {
    ctx.manifest.layers[kind] = { models: 0 };
    return ctx.log(`${kind}: no models` + (kind === 'landmarks' ? ' with hand-built geometry in this region' : ''));
  }
  const s = ctx.preset.unitScale;
  let tris = 0;
  if (kind === 'landmarks') {
    const collector = new MeshCollector(ctx, 'landmarks');
    const placed = [];
    for (const m of list) {
      const yaw = m.meta?.yaw || 0, c = Math.cos(yaw), sn = Math.sin(yaw);
      const ground = Math.max(0, ctx.heightAt(m.meta.x, m.meta.z));
      for (const part of flattenScene(m.scene)) {
        const prim = part.prim, q = prim.position, nr = prim.normal;
        for (let i = 0; i < q.length; i += 3) {
          const x = q[i], z = q[i + 2];
          q[i] = x * c - z * sn;
          q[i + 2] = x * sn + z * c;
          if (nr) {
            const nx = nr[i], nz = nr[i + 2];
            nr[i] = nx * c - nz * sn;
            nr[i + 2] = nx * sn + nz * c;
          }
        }
        prim.material = part.material || prim.material;
        await collector.collect(`${m.name}|${prim.material?.name || ''}`, prim, { name: `lm_${m.name}`, origin: [m.meta.x, ground, m.meta.z], category: m.name }, 1e9);
      }
      placed.push({ ...m.meta, groundY: ground, local: ctx.toExport(m.meta.x, ground, m.meta.z).map(r3) });
    }
    await collector.flush();
    ctx.manifest.layers.landmarks = { models: list.length, meshes: collector.meshes, triangles: collector.triangles, placed };
    return ctx.log(`landmarks: ${list.length} models -> ${collector.meshes} meshes, ${collector.triangles} triangles`);
  }
  for (const m of list) {
    if (s !== 1) scaleScene(m.scene, s);
    const e = await ctx.writeScene(`models/${kind}/${m.name}`, m.scene, { layer: kind, type: 'models', extra: m.meta ? { model: m.meta } : null });
    tris += e.triangles;
  }
  ctx.manifest.layers[kind] = { models: list.length, triangles: tris };
  ctx.log(`${kind}: ${list.length} models, ${tris} triangles`);
}
