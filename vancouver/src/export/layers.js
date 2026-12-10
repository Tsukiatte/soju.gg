// World layers of the exporter: buildings, roads (+ paint strips), SkyTrain guideways, trees and props
// (instance tables + one model per type), water and the data files. Pure ES module (browser + Node):
// every game module is loaded with a dynamic import so a missing / broken neighbour only disables its
// own layer.
//
// Public surface:
//   MeshCollector            splits / centres / scales primitives and writes them as mesh files
//   LAYER_EXPORTERS          { buildings, roads, rail, trees, props, water, data }  each async (ctx) => void
//   loadRoadSet(ctx)         decoded + region-filtered road data shared by the roads / props / data layers
//
// ctx (built by exporter.js): { io, preset, region, origin, heights, heightAt(x, z), landclassAt(x, z),
//   log(msg), progress(label, frac), warn(msg), toExport(x, y, z) -> [x, y, z] export units,
//   writeScene(basePath, scene, meta) -> file entry, write(path, bytes | string, meta), manifest, options }
import { splitPrimitive, centerPrimitive, mergePrimitives, extractTriangles, indexOf } from './chunk.js';
import { triangleCount, primitiveBounds, boundsSize, boundsCenter, srgbToLinear } from './scene.js';
import { buildingGroupToPrimitives, facadeTextures, facadeMaterialsFor, layersToAtlas, roadChunkToPrimitives, railMeshToPrimitive } from './convert.js';
import { buildRoadPaint, PAINT_LIFT } from './roadPaint.js';
import { inRegion, blocksIn, boxTouches } from './region.js';
import { ROBLOX } from './presets.js';
import { HALF, BLOCK } from '../core/config.js';
import { xToLon, zToLat } from '../core/geo.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const r2 = (v) => Math.round(v * 100) / 100;
const blockCentre = (b) => -HALF + b * BLOCK + BLOCK / 2;
const pad = (n, w = 2) => String(n).padStart(w, '0');

async function load(ctx, rel) {
  try {
    return await import(new URL(rel, import.meta.url).href);
  } catch (err) {
    ctx.warn(`module ${rel} could not be loaded (${err.message.split('\n')[0]})`);
    return null;
  }
}

// --------------------------------------------------------------------------------------- collector
export class MeshCollector {
  constructor(ctx, layer, fileBase = layer) {
    this.ctx = ctx;
    this.layer = layer;
    this.fileBase = fileBase;
    this.pending = [];
    this.pendingBytes = 0;
    this.fileIndex = 0;
    this.names = new Map();
    this.meshes = 0;
    this.triangles = 0;
    this.buckets = new Map();
    this.bucketTriangles = 0;
  }
  /**
   * Gathers geometry per (key, cell of a region-aligned lattice) so that many small source meshes
   * (tiles, blocks, facade layers) become few large ones: one mesh per key and cell, cut again only by
   * the limits of the preset. Cells are equal and at most `cellM` metres wide. Call flush() at the end.
   * info as for add(); info.name gets the cell appended.
   */
  async collect(key, prim, info, cellM = this.ctx.preset.gridM) {
    if (!prim || triangleCount(prim) === 0) return;
    const { region, preset } = this.ctx;
    const w = region.maxX - region.minX, d = region.maxZ - region.minZ;
    const nx = Math.max(1, Math.ceil(w / cellM - 1e-9)), nz = Math.max(1, Math.ceil(d / cellM - 1e-9));
    const ox = info.origin[0] - region.minX, oy = info.origin[1], oz = info.origin[2] - region.minZ;
    const idx = indexOf(prim), pos = prim.position;
    const nt = idx.length / 3;
    const groups = new Map();
    for (let t = 0; t < nt; t++) {
      const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
      const x = (pos[a] + pos[b] + pos[c]) / 3 + ox, z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 + oz;
      const i = Math.min(nx - 1, Math.max(0, Math.floor((x / w) * nx))), j = Math.min(nz - 1, Math.max(0, Math.floor((z / d) * nz)));
      const cell = j * nx + i;
      const g = groups.get(cell);
      if (g) g.push(t);
      else groups.set(cell, [t]);
    }
    const cap = Number.isFinite(preset.triangleBudget) ? preset.triangleBudget : 120000;
    for (const [cell, tris] of groups) {
      const part = groups.size === 1 ? { ...prim, position: Float32Array.from(prim.position) } : extractTriangles(prim, Uint32Array.from(tris));
      const q = part.position;
      for (let i = 0; i < q.length; i += 3) {
        q[i] += ox;
        q[i + 1] += oy;
        q[i + 2] += oz;
      }
      const id = key + '|' + cellM + '|' + cell;
      let bucket = this.buckets.get(id);
      if (bucket && bucket.triangles + tris.length > cap) {
        await this.emit(id);
        bucket = null;
      }
      if (!bucket) {
        const label = nx * nz > 1 ? `_${String.fromCharCode(97 + ((cell % nx) % 26))}${Math.floor(cell / nx) + 1}` : '';
        this.buckets.set(id, (bucket = { prims: [], triangles: 0, info: { ...info, name: info.name + label, origin: [region.minX, 0, region.minZ] } }));
      }
      bucket.prims.push(part);
      bucket.triangles += tris.length;
      this.bucketTriangles += tris.length;
    }
    if (this.bucketTriangles > 3e6) await this.flushBuckets(); // bound memory on very large regions
  }
  async emit(id) {
    const bucket = this.buckets.get(id);
    if (!bucket) return;
    this.buckets.delete(id);
    this.bucketTriangles -= bucket.triangles;
    await this.add(mergePrimitives(bucket.prims), bucket.info);
  }
  async flushBuckets() {
    for (const id of [...this.buckets.keys()].sort()) await this.emit(id);
  }
  unique(base) {
    const k = (this.names.get(base) || 0) + 1;
    this.names.set(base, k);
    return `${base}_${pad(k, 3)}`;
  }
  /**
   * info: { name, origin: [x, y, z] world metres of the primitive's local origin, category,
   *         collision, doubleSided, split = true }
   */
  async add(prim, info) {
    if (!prim || triangleCount(prim) === 0) return;
    const { preset, origin } = this.ctx;
    const parts = info.split === false ? [prim] : splitPrimitive(prim, {
      maxTriangles: preset.triangleBudget, maxVertices: preset.maxVertices, maxExtent: preset.maxExtentM,
    });
    const s = preset.unitScale;
    for (const part of parts) {
      const c = centerPrimitive(part, preset.centerChunks ? preset.centerMode : 'bbox');
      const world = [info.origin[0] + c.center[0], info.origin[1] + c.center[1], info.origin[2] + c.center[2]];
      if (s !== 1) for (let i = 0; i < c.prim.position.length; i++) c.prim.position[i] *= s;
      const name = this.unique(info.name);
      const translation = [(world[0] - origin.x) * s, (world[1] - origin.y) * s, (world[2] - origin.z) * s];
      const tris = triangleCount(c.prim);
      const record = {
        name, layer: this.layer, category: info.category || this.layer,
        position: translation.map(r3),
        boundsMin: c.bounds.min.map((v) => r3(v * s)), boundsMax: c.bounds.max.map((v) => r3(v * s)),
        size: boundsSize(c.bounds).map((v) => r3(v * s)),
        world: world.map(r3),
        triangles: tris, vertices: c.prim.position.length / 3,
        material: prim.material?.name || null, texture: prim.material?.texture?.name || null,
        collision: info.collision || ROBLOX.collisionFidelity[this.layer] || 'Default',
      };
      if (info.doubleSided || prim.material?.doubleSided) record.doubleSided = true;
      this.pending.push({ node: { name, translation, primitives: [c.prim], extras: { layer: this.layer, category: record.category } }, record });
      this.pendingBytes += record.vertices * 36 + tris * 12;
      this.meshes++;
      this.triangles += tris;
      if (this.pending.length >= preset.maxMeshesPerFile || this.pendingBytes >= (preset.maxFileBytes || 40e6)) await this.writeFile();
    }
  }
  async flush() {
    await this.flushBuckets();
    await this.writeFile();
  }
  async writeFile() {
    if (!this.pending.length) return;
    const batch = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    const base = `meshes/${this.fileBase}_${pad(++this.fileIndex)}`;
    await this.ctx.writeScene(base, { name: this.fileBase, nodes: batch.map((b) => b.node) }, { layer: this.layer, records: batch.map((b) => b.record) });
  }
}

// --------------------------------------------------------------------------------------- buildings
async function exportBuildings(ctx) {
  const { io, region } = ctx;
  const idx = await io.readJSON('bld/index.json');
  if (!idx) return ctx.warn('buildings: data/bld/index.json not found, layer skipped');
  const fmt = await load(ctx, '../world/formats/buildings.js');
  const mesher = await load(ctx, '../world/mesh/buildingMesh.js');
  const facades = await load(ctx, '../world/textures/facades.js');
  if (!fmt || !mesher || !facades) return;
  const textures = facadeTextures(facades.generateLayer, facades.LAYER_NAMES, { size: facades.TEX_SIZE, upscale: ctx.preset.textureUpscale });
  const materials = facadeMaterialsFor(textures);
  const collector = new MeshCollector(ctx, 'buildings');
  const MARGIN = 96; // buildings overhang their tile / block
  const blocks = blocksIn({ minX: region.minX - MARGIN, minZ: region.minZ - MARGIN, maxX: region.maxX + MARGIN, maxZ: region.maxZ + MARGIN });
  const wanted = new Set(blocks.map((b) => b.key));
  let kept = 0, failed = 0;

  const section = async (buf, sec, cls) => {
    const cx = blockCentre(sec.bx), cz = blockCentre(sec.bz);
    if (sec.tileX !== 255) {
      const tMinX = cx - 1024 + sec.tileX * 512, tMinZ = cz - 1024 + sec.tileZ * 512;
      if (!boxTouches(region, tMinX - MARGIN, tMinZ - MARGIN, tMinX + 512 + MARGIN, tMinZ + 512 + MARGIN)) return;
    }
    const all = fmt.decodeSection(buf, sec.offset, sec.count, 0, 0);
    const recs = [];
    const bases = [];
    for (let i = 0; i < all.length; ) {
      // parts of one real building (same non-zero group id, consecutive) are kept or dropped together
      let j = i + 1;
      if (all[i].group) while (j < all.length && all[j].group === all[i].group) j++;
      const ring = all[i].rings[0];
      let sx = 0, sz = 0;
      for (let k = 0; k < ring.length; k += 2) {
        sx += ring[k];
        sz += ring[k + 1];
      }
      const n = ring.length / 2;
      if (n && inRegion(region, cx + sx / n, cz + sz / n)) {
        for (let k = i; k < j; k++) {
          const b = all[k];
          const rg = b.rings[0];
          let lo = Infinity;
          for (let q = 0; q < rg.length; q += 2) {
            const h = ctx.heightAt(cx + rg[q], cz + rg[q + 1]);
            if (h < lo) lo = h;
          }
          recs.push(b);
          bases.push(lo === Infinity ? 0 : Math.max(lo, 0.5)); // same rule as src/world/buildings.js (MIN_BASE)
        }
      }
      i = j;
    }
    if (!recs.length) return;
    const group = mesher.buildGroup(recs, bases, { cls, originX: cx, originZ: cz });
    kept += recs.length;
    failed += group.failed || 0;
    for (const prim of buildingGroupToPrimitives(group, materials)) {
      const lname = facades.LAYER_NAMES[prim.layer].toLowerCase();
      await collector.collect(lname, prim, { name: `bld_${lname}`, origin: [cx, 0, cz], category: lname });
    }
  };

  const files = [];
  for (const k of idx.minor || []) if (wanted.has(k)) files.push([`bld/minor/${k}.bin`, mesher.CLS.MINOR]);
  for (const k of idx.major || []) if (wanted.has(k)) files.push([`bld/major/${k}.bin`, mesher.CLS.MAJOR]);
  files.push(['bld/towers.bin', mesher.CLS.TOWER]);
  let done = 0;
  for (const [rel, cls] of files) {
    const buf = await io.readBin(rel);
    ctx.progress('buildings', ++done / files.length);
    if (!buf) continue;
    for (const sec of fmt.readDirectory(buf).sections) {
      if (!wanted.has(`${sec.bx}_${sec.bz}`)) continue;
      await section(buf, sec, cls);
    }
  }
  await collector.flush();
  // the same layers as one atlas image + rectangles, for engines / shaders that prefer a single texture
  const atlas = layersToAtlas(textures, { name: 'facade_atlas', padding: 0 });
  await ctx.writeTexture(atlas.texture, { layer: 'buildings', note: 'all facade layers in one image (the meshes use the separate tiling textures)' });
  await ctx.write('textures/facade_atlas.json', JSON.stringify({ image: 'facade_atlas.png', width: atlas.texture.width, height: atlas.texture.height, layers: atlas.rects }, null, 1), { layer: 'buildings', type: 'data' });
  ctx.manifest.layers.buildings = { buildings: kept, meshes: collector.meshes, triangles: collector.triangles, failed, facadeLayers: facades.LAYER_NAMES.length };
  ctx.log(`buildings: ${kept} records -> ${collector.meshes} meshes, ${collector.triangles} triangles` + (failed ? ` (${failed} failed to mesh)` : ''));
}

// ------------------------------------------------------------------------------------------- roads
function edgeTouches(region, e, margin = 0) {
  const p = e.pts;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] >= region.minX - margin && p[i] < region.maxX + margin && p[i + 2] >= region.minZ - margin && p[i + 2] < region.maxZ + margin) return true;
  }
  return false;
}

/** Decoded road files reduced to the region. Cached on ctx (used by roads, props and data). */
export async function loadRoadSet(ctx) {
  if (ctx._roadSet !== undefined) return ctx._roadSet;
  ctx._roadSet = null;
  const { io, region } = ctx;
  const idx = await io.readJSON('roads/index.json');
  const fmt = await load(ctx, '../world/formats/roads.js');
  if (!idx || !fmt) {
    ctx.warn('roads: data/roads/index.json not found, road layers skipped');
    return null;
  }
  const have = new Set(idx.blocks || []);
  const set = { blocks: [], bridges: null };
  const keep = (data) => ({ ...data, edges: data.edges.filter((e) => edgeTouches(region, e)), piers: data.piers.filter((p) => inRegion(region, p.x, p.z)) });
  const gb = await io.readBin('roads/bridges.bin');
  if (gb) set.bridges = keep(fmt.decodeRoads(gb));
  for (const b of blocksIn({ minX: region.minX - 300, minZ: region.minZ - 300, maxX: region.maxX + 300, maxZ: region.maxZ + 300 })) {
    if (!have.has(b.key)) continue;
    const buf = await io.readBin(`roads/${b.key}.bin`);
    if (!buf) continue;
    const data = keep(fmt.decodeRoads(buf));
    if (data.edges.length || data.piers.length) set.blocks.push({ ...b, data });
  }
  ctx._roadSet = set;
  return set;
}

async function exportRoads(ctx) {
  const set = await loadRoadSet(ctx);
  const mesher = await load(ctx, '../world/mesh/roadMesh.js');
  if (!set || !mesher) return;
  const materials = {
    asphalt: { name: 'Road_Asphalt', color: [1, 1, 1, 1], roughness: 0.9 },
    sidewalk: { name: 'Road_Sidewalk', color: [1, 1, 1, 1], roughness: 0.95 },
    structure: { name: 'Road_Structure', color: [1, 1, 1, 1], roughness: 0.9 },
    paint: { name: 'Road_Paint', color: [1, 1, 1, 1], roughness: 0.6 },
  };
  const collector = new MeshCollector(ctx, 'roads');
  const pierKeys = new Set();
  let edges = 0, paintTris = 0;
  const meshOne = async (data, o) => {
    const built = mesher.buildRoadMeshes(data, o);
    for (const chunk of built.chunks) {
      const prims = roadChunkToPrimitives(chunk, materials);
      for (const cat of Object.keys(prims)) {
        await collector.collect(cat, prims[cat], {
          name: `road_${cat}`, origin: [chunk.ox, 0, chunk.oz], category: cat,
          collision: cat === 'structure' ? 'Default' : ROBLOX.collisionFidelity.roads,
        }, ctx.preset.roadGridM || ctx.preset.gridM);
      }
    }
  };
  const paintOne = async (list, ox, oz) => {
    const paint = buildRoadPaint(list, { originX: ox, originZ: oz, lift: ctx.options.paintLift ?? PAINT_LIFT });
    if (!paint) return;
    paint.material = materials.paint;
    paintTris += triangleCount(paint);
    await collector.collect('paint', paint, { name: 'road_paint', origin: [ox, 0, oz], category: 'paint', collision: 'Box' });
  };
  if (set.bridges && (set.bridges.edges.length || set.bridges.piers.length)) {
    await meshOne(set.bridges, { pierKeysOut: pierKeys });
    edges += set.bridges.edges.length;
    const c = set.bridges.edges[0]?.pts;
    if (c) await paintOne(set.bridges.edges, Math.round(c[0] / 256) * 256, Math.round(c[2] / 256) * 256);
  }
  let done = 0;
  for (const b of set.blocks) {
    await meshOne(b.data, { skipPierKeys: pierKeys });
    const own = b.data.edges.filter((e) => !(e.flags & 32)); // renderGlobal edges are drawn from bridges.bin
    edges += own.length;
    await paintOne(own, blockCentre(b.bx), blockCentre(b.bz));
    ctx.progress('roads', ++done / set.blocks.length);
  }
  await collector.flush();
  ctx.manifest.layers.roads = {
    edges, meshes: collector.meshes, triangles: collector.triangles, paintTriangles: paintTris,
    paint: `lane markings are separate strip meshes (category "paint") ${ctx.options.paintLift ?? PAINT_LIFT} m above the asphalt`,
  };
  ctx.log(`roads: ${edges} edges -> ${collector.meshes} meshes, ${collector.triangles} triangles (${paintTris} of them paint)`);
}

// -------------------------------------------------------------------------------------------- rail
const MIN_ELEVATED_CLEARANCE = 5.5;

async function exportRail(ctx) {
  const { io, region } = ctx;
  const buf = await io.readBin('rail.bin');
  const rm = await load(ctx, '../world/mesh/railMesh.js');
  if (!buf || !rm) return buf ? null : ctx.warn('rail: data/rail.bin not found, layer skipped');
  const rail = rm.decodeRail(buf);
  const material = { name: 'SkyTrain_Guideway', color: [1, 1, 1, 1], roughness: 0.9 };
  const collector = new MeshCollector(ctx, 'rail');
  const cx = Math.round((region.minX + region.maxX) / 512) * 256, cz = Math.round((region.minZ + region.maxZ) / 512) * 256;
  let runs = 0, stations = 0;
  for (const p of rail.paths) {
    // render heights fitted to the terrain, as src/world/transit.js does
    const yr = new Float32Array(p.n);
    for (let i = 0; i < p.n; i++) {
      const k = p.flags[i] & 3;
      if (k === rm.KIND_UNDERGROUND) yr[i] = p.y[i];
      else yr[i] = Math.max(p.y[i], ctx.heightAt(p.x[i], p.z[i]) + (k === rm.KIND_ELEVATED ? MIN_ELEVATED_CLEARANCE : 0.4));
    }
    for (let pass = 0; pass < 2; pass++) {
      let prev = yr[0];
      for (let i = 1; i < p.n - 1; i++) {
        const cur = yr[i];
        yr[i] = (prev + 2 * cur + yr[i + 1]) / 4;
        prev = cur;
      }
    }
    p.yr = yr;
    const drawable = (i) => (p.flags[i] & 3) !== rm.KIND_UNDERGROUND && !(p.flags[i] & rm.PF_SHARED) && inRegion(region, p.x[i], p.z[i]);
    for (let i = 0; i < p.n; ) {
      if (!drawable(i)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < p.n && drawable(j + 1) && j - i < 60) j++;
      if (j > i) {
        const b = new rm.MeshBuilder(60000);
        b.reset(cx, 0, cz);
        rm.buildGuideway(b, p, i, j, { y: yr, heightAt: ctx.heightAt, far: false, rails: true, lim: p.line !== 2 });
        const prim = railMeshToPrimitive(b.finish(), material);
        await collector.collect('guideway', prim, { name: 'rail_guideway', origin: [cx, 0, cz], category: 'guideway' });
        runs++;
      }
      i = j + 1;
    }
    for (const s of p.stops) {
      const stn = rail.stations[s.station];
      if (stn && stn.path == null) {
        stn.path = p;
        stn.pointIndex = s.index;
        let hs = 0;
        const zone = Math.ceil(stn.platform / 20) + 1;
        for (let i = Math.max(0, s.index - zone); i <= Math.min(p.n - 1, s.index + zone); i++) hs = Math.max(hs, Math.abs(p.half[i]));
        stn.halfSep = hs;
      }
    }
  }
  for (const st of rail.stations) {
    if (!st.path || st.kind === rm.KIND_UNDERGROUND || !inRegion(region, st.x, st.z)) continue;
    try {
      const b = new rm.MeshBuilder(60000);
      b.reset(cx, 0, cz);
      rm.buildStation(b, null, st, st.path, { y: st.path.yr, heightAt: ctx.heightAt, far: false, halfSep: st.halfSep, signRow: -1, signRows: 1 });
      const prim = railMeshToPrimitive(b.finish(), material);
      await collector.add(prim, { name: `station_${st.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, origin: [cx, 0, cz], category: 'station' });
      stations++;
    } catch (err) {
      ctx.warn(`rail: station ${st.name} failed (${err.message})`);
    }
  }
  await collector.flush();
  ctx.manifest.layers.rail = { guidewayRuns: runs, stations, meshes: collector.meshes, triangles: collector.triangles };
  ctx.log(`rail: ${runs} guideway runs, ${stations} stations -> ${collector.meshes} meshes, ${collector.triangles} triangles`);
  ctx._rail = rail;
}

// ------------------------------------------------------------------------------ instances (shared)
const CSV_HEAD = 'model,type,x,y,z,yawDeg,scale,scaleX,scaleY,scaleZ';

/**
 * Writes instances/<layer>.json + .csv and models/<layer>.glb (one node per model, spaced along +X).
 * models: [{ name, prim (model space, metres, origin on the ground), doubleSided, type }]
 * instances: [{ m (model index), x, y, z (world metres), yaw (compass rad), sx, sy, sz }]
 */
async function writeInstanced(ctx, layer, models, instances, note) {
  const s = ctx.preset.unitScale;
  const nodes = [];
  const templates = [];
  let cursor = 0;
  for (const m of models) {
    const b = primitiveBounds(m.prim);
    const size = boundsSize(b), c = boundsCenter(b);
    const prim = { ...m.prim, position: Float32Array.from(m.prim.position, (v) => v * s) };
    // templates are laid out in a row next to the export origin so they do not overlap after an import
    nodes.push({ name: m.name, translation: [cursor * s, 0, 0], primitives: [prim], extras: { layer, template: true, type: m.type } });
    templates.push({
      name: m.name, type: m.type ?? null, triangles: triangleCount(prim),
      size: size.map((v) => r3(v * s)), // bounding box of the model as exported
      pivotToCenter: c.map((v) => r3(v * s)), // model origin (on the ground) -> bounding-box centre
      doubleSided: !!m.doubleSided,
      collision: ROBLOX.collisionFidelity[layer] || 'Box',
    });
    cursor += Math.max(2, size[0] + 2);
  }
  await ctx.writeScene(`models/${layer}`, { name: layer + '_models', nodes }, { layer, type: 'models', templates });
  const rows = [CSV_HEAD];
  const list = [];
  const kitItems = []; // compact rows for the Roblox placement script: [template (1-based), x, y, z, yawDeg, sx, sy, sz]
  for (const it of instances) {
    const p = ctx.toExport(it.x, it.y, it.z);
    const yawDeg = r2((it.yaw * 180) / Math.PI);
    const rec = [models[it.m].name, models[it.m].type ?? '', r2(p[0]), r2(p[1]), r2(p[2]), yawDeg, r3(it.sy ?? 1), r3(it.sx ?? 1), r3(it.sy ?? 1), r3(it.sz ?? 1)];
    rows.push(rec.join(','));
    list.push(rec);
    kitItems.push([it.m + 1, rec[2], rec[3], rec[4], yawDeg, rec[7], rec[8], rec[9]]);
  }
  const json = {
    layer, units: ctx.preset.unitName, note,
    columns: CSV_HEAD.split(','),
    yaw: 'compass degrees, clockwise from north (-Z); rotate the model by -yaw about +Y. Model forward = -Z, up = +Y, origin on the ground.',
    scale: 'multiply the model by (scaleX, scaleY, scaleZ); "scale" repeats scaleY for engines that only take a uniform factor',
    models: templates, count: list.length, instances: list,
  };
  await ctx.write(`instances/${layer}.json`, JSON.stringify(json), { layer, type: 'instances', count: list.length });
  await ctx.write(`instances/${layer}.csv`, rows.join('\n') + '\n', { layer, type: 'instances', count: list.length });
  ctx.kit.instances[layer] = { templates, items: kitItems };
  ctx.manifest.instances[layer] = { file: `instances/${layer}.json`, csv: `instances/${layer}.csv`, models: `models/${layer}.${ctx.format}`, count: list.length, templates };
  return templates;
}

// ------------------------------------------------------------------------------------------- trees
// summer foliage colours per tree model (src/world/trees.js SEASONS.summer, mean of the a / b tones)
const FOLIAGE = [0x295c31, 0x356233, 0x407b33, 0x467f37, 0x498738, 0x4c853b, 0x437333, 0x4f883b];
const BARK = 0x5e4a36;
const hexLin = (hex) => [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)];

async function exportTrees(ctx) {
  const { io, region } = ctx;
  const idx = await io.readJSON('trees/index.json');
  if (!idx) return ctx.warn('trees: data/trees/index.json not found, layer skipped');
  const fmt = await load(ctx, '../world/formats/trees.js');
  const tm = await load(ctx, '../world/mesh/treeMesh.js');
  if (!fmt || !tm) return;
  const material = { name: 'Tree', color: [1, 1, 1, 1], roughness: 1, doubleSided: true }; // as in the game (crown cards)
  const models = tm.buildTreeModels().map((m) => {
    const n = m.position.length / 3;
    const color = new Uint8Array(n * 4);
    const fol = hexLin(FOLIAGE[m.id] ?? FOLIAGE[2]), bark = hexLin(BARK);
    for (let i = 0; i < n; i++) {
      const base = m.color[i * 4 + 3] > 127 ? fol : bark;
      for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.round(Math.min(1, base[c] * (m.color[i * 4 + c] / 255) * 1.6) * 255);
      color[i * 4 + 3] = 255;
    }
    const name = 'tree_' + m.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return { name, type: fmt.TREE_TYPE_NAMES[m.type] || String(m.type), doubleSided: true, prim: { position: m.position, normal: m.normal, color, material } };
  });
  const have = new Set(idx.blocks || []);
  const instances = [];
  for (const b of blocksIn(region)) {
    if (!have.has(b.key)) continue;
    const buf = await io.readBin(`trees/${b.key}.bin`);
    if (!buf) continue;
    const t = fmt.decodeTrees(buf);
    const bx0 = -HALF + b.bx * BLOCK, bz0 = -HALF + b.bz * BLOCK;
    for (let i = 0; i < t.count; i++) {
      const x = bx0 + t.x[i], z = bz0 + t.z[i];
      if (!inRegion(region, x, z)) continue;
      const y = ctx.heightAt(x, z);
      if (y <= 0.15) continue; // stands in carved water (same rule as the game)
      instances.push({ m: tm.modelFor(t.type[i], t.seed[i]), x, y, z, yaw: (t.seed[i] / 256) * Math.PI * 2, sx: t.radius[i], sy: t.height[i], sz: t.radius[i] });
    }
  }
  await writeInstanced(ctx, 'trees', models, instances, 'Unit models: y 0..1 = ground..top, crown radius 1. Scale by (crownRadius, height, crownRadius) = (scaleX, scaleY, scaleZ) metres. Only individually stored trees (streets, parks, forest fringe); deep forest is not stored tree by tree.');
  ctx.manifest.layers.trees = { instances: instances.length, models: models.length };
  ctx.log(`trees: ${instances.length} instances of ${models.length} models`);
}

// ------------------------------------------------------------------------------------------- props
async function exportProps(ctx) {
  const set = await loadRoadSet(ctx);
  const place = await load(ctx, '../world/props/placement.js');
  const pm = await load(ctx, '../world/mesh/propMesh.js');
  if (!set || !place || !pm) return;
  const material = { name: 'Prop', color: [1, 1, 1, 1], roughness: 0.8, doubleSided: true }; // as in the game (quads are wound either way)
  const byNode = new Map();
  const allEdges = [];
  for (const b of set.blocks) for (const e of b.data.edges) allEdges.push(e);
  for (const e of allEdges) {
    for (const nd of [e.a, e.b]) {
      const l = byNode.get(nd);
      if (l) l.push(e);
      else byNode.set(nd, [e]);
    }
  }
  const env = { heightAt: ctx.heightAt, landclassAt: ctx.landclassAt, edgesAt: (id) => byNode.get(id) || [] };
  if (place.carriagewayTester) {
    try {
      env.carriageway = place.carriagewayTester(allEdges);
    } catch { /* optional helper */ }
  }
  const modelIndex = new Map();
  const models = [];
  const instances = [];
  const baked = new MeshCollector(ctx, 'props', 'props_baked');
  const writer = new pm.PropWriter(60000, 180000);
  const toPrim = (o) => {
    const n = o.nv;
    const normal = new Float32Array(n * 3);
    const color = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const nx = o.nrm[i * 4], ny = o.nrm[i * 4 + 1], nz = o.nrm[i * 4 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      normal[i * 3] = nx / l;
      normal[i * 3 + 1] = ny / l;
      normal[i * 3 + 2] = nz / l;
      const shade = o.nrm[i * 4 + 3] / 127;
      for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.round(Math.min(1, srgbToLinear(o.col[i * 4 + c] / 255) * shade) * 255);
      color[i * 4 + 3] = 255;
    }
    return { position: o.pos, normal, color, index: Uint32Array.from(o.idx), material };
  };
  let placed = 0, skipped = 0;
  for (const b of set.blocks) {
    let props;
    try {
      props = place.placeProps(b.data.edges, env);
    } catch (err) {
      ctx.warn(`props: placement failed for block ${b.key} (${err.message})`);
      continue;
    }
    const ox = blockCentre(b.bx), oz = blockCentre(b.bz);
    writer.reset();
    writer.origin(ox, 0, oz);
    for (const p of props) {
      if (!inRegion(ctx.region, p.x, p.z)) continue;
      const name = place.MODEL_OF[p.t];
      const fn = pm.MODELS[name];
      if (!fn || name === 'wireSpan') {
        skipped++;
        continue; // wires are camera-facing lines in the game shader, they have no exportable surface
      }
      if (!modelIndex.has(name)) {
        // one representative model per type, built at the origin with this instance's options
        const w = new pm.PropWriter(20000, 60000);
        w.origin(0, 0, 0);
        w.place(0, 0, 0, 0);
        try {
          fn(w, p.o || {});
          const o = w.flush();
          if (o.ni >= 3) {
            modelIndex.set(name, models.length);
            models.push({ name: 'prop_' + name, type: name, doubleSided: true, prim: toPrim(o) });
          } else modelIndex.set(name, -1);
        } catch (err) {
          modelIndex.set(name, -1);
          ctx.warn(`props: model ${name} failed (${err.message})`);
        }
      }
      const mi = modelIndex.get(name);
      if (mi < 0) {
        skipped++;
        continue;
      }
      instances.push({ m: mi, x: p.x, y: p.y, z: p.z, yaw: p.yaw || 0, sx: 1, sy: 1, sz: 1 });
      // exact baked copy (every instance with its own options: sign faces, car styles, fence lengths)
      const mark = writer.mark();
      writer.place(p.x, p.y, p.z, p.yaw || 0);
      try {
        fn(writer, p.o || {});
        if (writer.overflow) {
          writer.rollback(mark);
          const o = writer.flush();
          if (o.ni >= 3) await baked.collect('baked', toPrim(o), { name: 'props', origin: [ox, 0, oz], category: 'baked', collision: 'Default' });
          writer.origin(ox, 0, oz);
          writer.place(p.x, p.y, p.z, p.yaw || 0);
          fn(writer, p.o || {});
        }
      } catch {
        writer.rollback(mark);
      }
      placed++;
    }
    const o = writer.flush();
    if (o.ni >= 3) await baked.collect('baked', toPrim(o), { name: 'props', origin: [ox, 0, oz], category: 'baked', collision: 'Default' });
  }
  await baked.flush();
  if (models.length) {
    await writeInstanced(ctx, 'props', models, instances, 'One representative model per prop type (vertex colours, no atlas texture: sign faces are blank). meshes/props_baked_*.glb holds every prop baked in place with its real options. Use either the instance table or the baked meshes, not both.');
  }
  ctx.manifest.layers.props = { instances: placed, models: models.length, skipped, bakedMeshes: baked.meshes, bakedTriangles: baked.triangles };
  ctx.log(`props: ${placed} instances of ${models.length} models (+ ${baked.meshes} baked meshes, ${baked.triangles} triangles)`);
}

// ------------------------------------------------------------------------------------------- water
async function exportWater(ctx) {
  const { region, preset, origin } = ctx;
  const s = preset.unitScale;
  const w = (region.maxX - region.minX) * s, d = (region.maxZ - region.minZ) * s;
  // the plane is tiled so no piece exceeds the per-mesh size limit of the preset
  const maxSide = Number.isFinite(preset.maxExtentM) ? preset.maxExtentM * s : Infinity;
  const nx = Math.max(1, Math.ceil(w / maxSide)), nz = Math.max(1, Math.ceil(d / maxSide));
  const material = { name: 'Water', color: [0.05, 0.16, 0.22, 0.82], roughness: 0.08, metallic: 0, alphaMode: 'BLEND' };
  const nodes = [];
  const records = [];
  const y = (0 - origin.y) * s;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const tw = w / nx, td = d / nz;
      const hx = tw / 2, hz = td / 2;
      const prim = {
        position: new Float32Array([-hx, 0, -hz, -hx, 0, hz, hx, 0, hz, hx, 0, -hz]),
        normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
        uv: new Float32Array([0, 0, 0, td / s / 8, tw / s / 8, td / s / 8, tw / s / 8, 0]),
        index: new Uint32Array([0, 1, 2, 0, 2, 3]), material,
      };
      const px = (region.minX - origin.x) * s + tw * (i + 0.5), pz = (region.minZ - origin.z) * s + td * (j + 0.5);
      const name = `water_${pad(j * nx + i + 1, 3)}`;
      nodes.push({ name, translation: [px, y, pz], primitives: [prim], extras: { layer: 'water' } });
      records.push({ name, layer: 'water', category: 'water', position: [r3(px), r3(y), r3(pz)], size: [r3(tw), 0, r3(td)], boundsMin: [-r3(hx), 0, -r3(hz)], boundsMax: [r3(hx), 0, r3(hz)], world: [r3(px / s + origin.x), 0, r3(pz / s + origin.z)], triangles: 2, vertices: 4, material: 'Water', texture: null, collision: 'Box' });
    }
  }
  await ctx.writeScene('meshes/water', { name: 'water', nodes }, { layer: 'water', records });
  ctx.manifest.water = {
    seaLevel: r3((0 - origin.y) * s), units: preset.unitName,
    bounds: { min: ctx.toExport(region.minX, 0, region.minZ).map(r3), max: ctx.toExport(region.maxX, 0, region.maxZ).map(r3) },
    note: 'One global sea plane at sea level (game y = 0). Sea cells of the heightmap are carved to about -4 m so the plane shows through; lakes are flat terrain at their real level, painted in the colour map.',
  };
  ctx.manifest.layers.water = { meshes: nodes.length, triangles: nodes.length * 2 };
}

// -------------------------------------------------------------------------------------------- data
const ROAD_CLASS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'motorway_link', 'link'];
const SURFACES = ['asphalt', 'concrete', 'gravel', 'paving_stones'];

async function exportData(ctx) {
  const { io, region } = ctx;
  const ll = (x, z) => [+xToLon(x).toFixed(6), +zToLat(z).toFixed(6)];
  const counts = {};
  // ---- road network
  const set = await loadRoadSet(ctx);
  if (set) {
    const seen = new Set();
    const features = [];
    const add = (e) => {
      if (seen.has(e.id)) return;
      seen.add(e.id);
      const coords = [], local = [];
      for (let i = 0; i < e.pts.length; i += 3) {
        const [lon, lat] = ll(e.pts[i], e.pts[i + 2]);
        coords.push([lon, lat, r2(e.pts[i + 1])]);
        local.push(ctx.toExport(e.pts[i], e.pts[i + 1], e.pts[i + 2]).map(r2));
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {
          id: e.id, nodeA: e.a, nodeB: e.b, name: e.name || '', class: ROAD_CLASS[e.cls] || String(e.cls),
          lanesForward: e.lanesF, lanesBackward: e.lanesB, oneway: !!(e.flags & 1), speedKmh: e.speedKmh, widthM: e.width,
          bridge: !!(e.flags & 2), tunnel: !!(e.flags & 4), roundabout: !!(e.flags & 16), layer: e.layer,
          sidewalkLeft: !!(e.flags & 2048), sidewalkRight: !!(e.flags & 4096), signalA: !!(e.flags & 8192), signalB: !!(e.flags & 16384),
          surface: SURFACES[e.extra & 3], lit: !!(e.extra & 4), flags: e.flags, style: e.style,
          local, // [x, y, z] per point in export units (same frame as the meshes)
        },
      });
    };
    for (const b of set.blocks) b.data.edges.forEach(add);
    if (set.bridges) set.bridges.edges.forEach(add);
    counts.roads = features.length;
    await ctx.write('data/roads.geojson', JSON.stringify({
      type: 'FeatureCollection', name: 'vancouver-sim roads',
      description: 'Road centrelines A->B. geometry: [lon, lat, elevation m]. properties.local: [x, y, z] in the export frame (' + ctx.preset.unitName + '). Left / right are seen looking from A to B. Right-hand traffic.',
      features,
    }), { layer: 'data', type: 'data', count: features.length });
  }
  // ---- places / landmarks
  const point = (p) => ({ ...p, local: ctx.toExport(p.x, ctx.heightAt(p.x, p.z), p.z).map(r2) });
  const places = await io.readJSON('places.json');
  if (Array.isArray(places)) {
    const list = places.filter((p) => inRegion(region, p.x, p.z)).map(point);
    counts.places = list.length;
    await ctx.write('data/places.json', JSON.stringify(list, null, 1), { layer: 'data', type: 'data', count: list.length });
  }
  const landmarks = await io.readJSON('landmarks.json');
  if (Array.isArray(landmarks)) {
    const list = landmarks.filter((p) => inRegion(region, p.x, p.z)).map(point);
    counts.landmarks = list.length;
    ctx._landmarks = list;
    await ctx.write('data/landmarks.json', JSON.stringify(list, null, 1), { layer: 'data', type: 'data', count: list.length });
  }
  // ---- race routes that touch the region
  const routes = await io.readJSON('routes.json');
  if (routes?.routes) {
    const list = [];
    for (const r of routes.routes) {
      const bb = r.bounds;
      if (bb && !boxTouches(region, bb.minX, bb.minZ, bb.maxX, bb.maxZ)) continue;
      const path = r.path || [];
      const points = [];
      for (let i = 0; i + 1 < path.length; i += 4) points.push(ctx.toExport(path[i], ctx.heightAt(path[i], path[i + 1]), path[i + 1]).map(r2)); // every 8 m
      list.push({
        id: r.id, name: r.name, city: r.city, type: r.type, laps: r.laps, difficulty: r.difficulty, description: r.description,
        lengthM: r.lengthM, landmarks: r.landmarks, insideRegion: !bb || (bb.minX >= region.minX && bb.maxX <= region.maxX && bb.minZ >= region.minZ && bb.maxZ <= region.maxZ),
        start: r.start ? { ...r.start, local: ctx.toExport(r.start.x, ctx.heightAt(r.start.x, r.start.z), r.start.z).map(r2) } : null,
        checkpoints: (r.checkpoints || []).map((i) => ctx.toExport(path[i * 2], ctx.heightAt(path[i * 2], path[i * 2 + 1]), path[i * 2 + 1]).map(r2)),
        points,
      });
    }
    counts.routes = list.length;
    await ctx.write('data/routes.json', JSON.stringify({ note: 'points: [x, y, z] in export units every 8 m along the racing line; y is the TERRAIN height (bridges: use the road network for the deck elevation).', routes: list }), { layer: 'data', type: 'data', count: list.length });
  }
  // ---- rail
  const railJson = await io.readJSON('rail.json');
  let rail = ctx._rail;
  if (!rail) {
    const buf = await io.readBin('rail.bin');
    const rm = buf && (await load(ctx, '../world/mesh/railMesh.js'));
    if (rm) rail = rm.decodeRail(buf);
  }
  if (rail) {
    const lines = rail.lines.map((l) => ({ id: l.id, name: l.name, color: '#' + l.color.map((c) => c.toString(16).padStart(2, '0')).join(''), cars: l.cars, carLengthM: l.carLength, headwayS: l.headway }));
    const stations = rail.stations.filter((st) => inRegion(region, st.x, st.z)).map((st) => ({ name: st.name, kind: ['at_grade', 'elevated', 'underground'][st.kind], lonLat: ll(st.x, st.z), local: ctx.toExport(st.x, st.y, st.z).map(r2), yawDeg: r2((st.yaw * 180) / Math.PI), platformM: st.platform }));
    const paths = [];
    rail.paths.forEach((p, pi) => {
      let run = null;
      for (let i = 0; i < p.n; i++) {
        if (inRegion(region, p.x[i], p.z[i])) {
          if (!run) paths.push((run = { line: p.line, name: railJson?.paths?.[pi]?.name || '', points: [], kinds: [] }));
          run.points.push(ctx.toExport(p.x[i], p.y[i], p.z[i]).map(r2));
          run.kinds.push(p.flags[i] & 3);
        } else run = null;
      }
    });
    counts.railStations = stations.length;
    await ctx.write('data/rail.json', JSON.stringify({ note: 'points: [x, y, z] export units, y = top of rail, about 10 m apart; kinds per point: 0 at grade, 1 elevated, 2 underground.', lines, stations, paths }), { layer: 'data', type: 'data', count: paths.length });
  }
  ctx.manifest.layers.data = counts;
  ctx.log('data: ' + Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', '));
}

export const LAYER_EXPORTERS = { buildings: exportBuildings, roads: exportRoads, rail: exportRail, trees: exportTrees, props: exportProps, water: exportWater, data: exportData };
