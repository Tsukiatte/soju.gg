#!/usr/bin/env node
// tools/export/export.mjs — export the game world (terrain, buildings, roads, rail, trees, props, data)
// for other engines. Works offline from the local data/ folder. Guide: EXPORT.md, details: tools/export/README.md
//
//   node tools/export/export.mjs --preset roblox --around 49.2827,-123.1207,800 --out exports/downtown
//
//   region   --around lat,lon,radiusM | --bbox minLon,minLat,maxLon,maxLat | --xz x,z,radiusM
//            --place <id from data/places.json> [--radius 800] | --all   (needs --yes)
//   what     --layers terrain,buildings,roads,rail,trees,props,water,data[,terrainmesh,cars,landmarks]
//   how      --preset generic|roblox   --format glb|obj   --origin lat,lon | x,z | region | world
//            --stud 0.28 (roblox: metres per stud)   --mpp 2 (heightmap metres per pixel)
//            --meshes-per-file N   --no-embed (textures only as PNG files)   --world-heightmap
//            --cell 400 / --road-cell 200   size in metres of the cells world geometry is merged into
//   output   --out dir   [--zip file.zip]   --list-places   --estimate (print the size estimate and stop)
//   models   --pack cars|landmarks|track --out dir   every car (LOD 0 + 1) / landmark / race-track piece as GLB, metres
//            (cars / landmarks in --layers, or --browser, run the export in headless Chrome: three.js builders)
//
// Exit codes: 0 ok, 1 usage / failure, 2 confirmation needed (--all without --yes).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runExport } from '../../src/export/exporter.js';
import { getPreset, LAYERS, DEFAULT_LAYERS } from '../../src/export/presets.js';
import { parseRegion, parseOrigin, regionInfo, estimateExport } from '../../src/export/region.js';
import { ZipWriter } from '../../src/export/zip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = path.join(ROOT, 'data');
const TILE_BATCH = 48; // basemap tiles decoded per helper process
const ALL_LIMIT_KM2 = 30; // regions above this ask for --yes

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (eq > 0) out[key] = a.slice(eq + 1);
    else if (i + 1 < argv.length && !/^--[a-z]/.test(argv[i + 1])) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}

function usage() {
  const text = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
  console.log(text);
}

// ---------------------------------------------------------------------------------------------- io
function findPython() {
  const candidates = [process.env.VANSIM_PYTHON, path.join(ROOT, '.venv', 'Scripts', 'python.exe'), path.join(ROOT, '.venv', 'bin', 'python'), 'python', 'python3'].filter(Boolean);
  for (const exe of candidates) {
    if (exe.includes(path.sep) && !fs.existsSync(exe)) continue;
    const r = spawnSync(exe, ['-c', 'import PIL; print(PIL.__version__)'], { encoding: 'utf8' });
    if (r.status === 0) return exe;
  }
  return null;
}

const DECODE_PY = `
import sys, struct
from PIL import Image
out = sys.stdout.buffer
for line in sys.stdin.read().splitlines():
    try:
        im = Image.open(line).convert('RGB')
        out.write(struct.pack('<II', im.width, im.height))
        out.write(im.tobytes())
    except Exception:
        out.write(struct.pack('<II', 0, 0))
`;

function makeIO(log) {
  const images = new Map();
  let python;
  let warned = false;
  const decodeBatch = (rels) => {
    if (python === undefined) python = findPython();
    if (!python) {
      if (!warned) log('warning: no Python with Pillow found (.venv or PATH): basemap tiles (WebP) cannot be decoded, colour maps are skipped. Use export.html in a browser instead, or set VANSIM_PYTHON.');
      warned = true;
      for (const rel of rels) images.set(rel, null);
      return;
    }
    const files = rels.map((rel) => path.join(DATA, rel));
    const r = spawnSync(python, ['-c', DECODE_PY], { input: files.join('\n'), maxBuffer: 1 << 30 });
    if (r.status !== 0) {
      log('warning: image helper failed: ' + String(r.stderr).split('\n').slice(-3).join(' '));
      for (const rel of rels) images.set(rel, null);
      return;
    }
    const buf = r.stdout;
    let o = 0;
    for (const rel of rels) {
      const w = buf.readUInt32LE(o), h = buf.readUInt32LE(o + 4);
      o += 8;
      if (!w) {
        images.set(rel, null);
        continue;
      }
      images.set(rel, { width: w, height: h, data: new Uint8Array(buf.buffer, buf.byteOffset + o, w * h * 3), channels: 3 });
      o += w * h * 3;
    }
  };
  return {
    async readBin(rel) {
      const file = path.join(DATA, rel);
      if (!fs.existsSync(file)) return null;
      const raw = fs.readFileSync(file);
      const out = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw;
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    },
    async readJSON(rel) {
      const file = path.join(DATA, rel);
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    },
    async readText(rel) {
      const file = path.join(ROOT, rel);
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    },
    async prefetchImages(rels) {
      const todo = rels.filter((rel) => !images.has(rel) && fs.existsSync(path.join(DATA, rel)));
      for (let i = 0; i < todo.length; i += TILE_BATCH) decodeBatch(todo.slice(i, i + TILE_BATCH));
    },
    async decodeImage(rel) {
      if (!images.has(rel)) {
        if (!fs.existsSync(path.join(DATA, rel))) return null;
        decodeBatch([rel]);
      }
      return images.get(rel);
    },
    releaseImages: () => images.clear(),
  };
}

/** Removes the files of an earlier export in the same folder (only those its manifest lists). */
function removePreviousExport(dir) {
  const file = path.join(dir, 'manifest.json');
  if (!fs.existsSync(file)) return 0;
  let old;
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return 0;
  }
  if (old.generator !== 'vancouver-sim exporter' || !Array.isArray(old.files)) return 0;
  let n = 0;
  for (const f of old.files) {
    const target = path.resolve(dir, String(f.path));
    if (!target.startsWith(dir + path.sep) || !fs.existsSync(target)) continue;
    fs.rmSync(target);
    n++;
  }
  fs.rmSync(file);
  return n;
}

function dirSink(dir) {
  return {
    async write(rel, bytes) {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    },
    async close() {},
  };
}

function zipSink(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'w');
  const zip = new ZipWriter({ write: (chunk) => fs.writeSync(fd, chunk) });
  return {
    write: (rel, bytes) => zip.add(rel, bytes),
    async close() {
      await zip.finish();
      fs.closeSync(fd);
    },
  };
}

// --------------------------------------------------------------------------------- browser bridge
/** Runs export.html?<query> in headless Chrome and saves the ZIP it builds (unpacked into outDir unless zip is given). */
async function runInBrowser(q, { outDir, zip }) {
  const target = zip || path.join(outDir, '.export_tmp.zip');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  console.log('running the export in headless Chrome (tools/shot.mjs) ...');
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'shot.mjs'), '--path', '/export.html?' + q.toString(), '--out', 'shots/export_cli.png', '--script', 'tools/export/browser_pull.mjs', '--timeout', '180000'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, VANSIM_EXPORT_ZIP: target } });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('EXPORT_RESULT '));
  const result = line ? JSON.parse(line.slice(14)) : null;
  if (!result || !result.ok) {
    console.error('error: the browser export failed' + (result ? ': ' + result.error : '') + '\n' + (r.stdout || '').split('\n').slice(-25).join('\n') + (r.stderr || ''));
    process.exitCode = 1;
    return;
  }
  for (const w of result.warnings || []) console.log('  warning: ' + w.split('\n')[0]);
  if (!zip) {
    const { readZipDirectory, readZipEntry } = await import('../../src/export/zip.js');
    const bytes = new Uint8Array(fs.readFileSync(target));
    removePreviousExport(outDir);
    const sink = dirSink(outDir);
    for (const entry of readZipDirectory(bytes)) await sink.write(entry.name, await readZipEntry(bytes, entry));
    fs.rmSync(target);
  }
  console.log(`time     ${result.seconds.toFixed(1)} s in the page, ${((Date.now() - t0) / 1000).toFixed(1)} s with browser start`);
  console.log(`written  ${zip || outDir}`);
  return result;
}

async function exportInBrowser({ region, layers, preset, format, originWorld, outDir, zip, stud }) {
  const info = regionInfo(region);
  const q = new URLSearchParams({
    auto: 'export', preset: preset.name, format, layers: layers.join(','), origin: originWorld ? 'world' : 'region',
    x: String(info.center.x), z: String(info.center.z), r: String(info.widthM / 2), rz: String(info.heightM / 2),
  });
  if (stud) q.set('stud', String(stud));
  const result = await runInBrowser(q, { outDir, zip });
  if (!result) return;
  const t = result.totals;
  console.log(`total    ${t.files} files, ${fmtMB(t.bytes)}, ${t.meshes} meshes, ${t.triangles} triangles (largest mesh ${t.largestMeshTriangles}), ${t.instances} instances, zip ${fmtMB(result.zipBytes)}`);
}

/** --pack cars | landmarks | track: the one-click model packs of export.html (GLB per model, metres, model frame). */
async function packInBrowser(kind, { outDir, zip }) {
  const result = await runInBrowser(new URLSearchParams({ auto: kind }), { outDir, zip });
  if (result) console.log(`total    ${result.models} models, ${result.triangles} triangles, zip ${fmtMB(result.zipBytes)}`);
}

// -------------------------------------------------------------------------------------------- main
const fmtMB = (b) => (b / 1048576).toFixed(2) + ' MB';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h || process.argv.length <= 2) return usage();
  const io = makeIO(console.log);
  const places = (await io.readJSON('places.json')) || [];
  if (args['list-places']) {
    for (const p of places) console.log(`${String(p.id).padEnd(28)} ${String(p.kind || '').padEnd(14)} ${p.name}`);
    return;
  }
  if (args.pack) {
    if (!['cars', 'landmarks', 'track'].includes(args.pack) || (!args.out && !args.zip)) {
      console.error('error: --pack cars|landmarks|track needs --out <dir> or --zip <file.zip>');
      process.exitCode = 1;
      return;
    }
    return packInBrowser(args.pack, { outDir: args.out ? path.resolve(ROOT, String(args.out)) : null, zip: args.zip ? path.resolve(ROOT, String(args.zip)) : null });
  }
  let region;
  try {
    region = parseRegion({ bbox: args.bbox, around: args.around, xz: args.xz, place: args.place, radius: args.radius ? +args.radius : undefined, all: !!args.all }, places);
  } catch (err) {
    console.error('error: ' + err.message);
    process.exitCode = 1;
    return;
  }
  if (!region) {
    console.error('error: choose a region: --around lat,lon,radius | --bbox minLon,minLat,maxLon,maxLat | --xz x,z,radius | --place id | --all');
    process.exitCode = 1;
    return;
  }
  const overrides = {};
  if (args.stud) overrides.metresPerStud = +args.stud;
  const preset = { ...getPreset(args.preset || 'generic', overrides) };
  if (args['meshes-per-file']) preset.maxMeshesPerFile = Math.max(1, +args['meshes-per-file']);
  if (+args.cell > 0) preset.gridM = +args.cell;
  if (+args['road-cell'] > 0) preset.roadGridM = +args['road-cell'];
  else if (+args.cell > 0) preset.roadGridM = Math.min(preset.roadGridM, +args.cell);
  if (args['no-embed']) {
    preset.embedTextures = false;
    preset.separateTextures = true;
  }
  const layers = args.layers ? String(args.layers).split(',').map((s) => s.trim()).filter(Boolean) : [...DEFAULT_LAYERS];
  const unknown = layers.filter((l) => !LAYERS.includes(l));
  if (unknown.length) {
    console.error(`error: unknown layer(s) ${unknown.join(', ')}. Known: ${LAYERS.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  const format = args.format || preset.format;
  if (!['glb', 'obj'].includes(format)) {
    console.error('error: --format must be glb or obj');
    process.exitCode = 1;
    return;
  }
  const originArg = typeof args.origin === 'string' ? args.origin : null;
  const origin = originArg === 'world' ? { x: 0, y: 0, z: 0 }
    : originArg && originArg !== 'region' ? parseOrigin(originArg, region, 'world')
      : parseOrigin(null, region, originArg === 'region' ? 'region' : preset.originDefault);

  const info = regionInfo(region);
  const est = estimateExport(region, layers, preset);
  console.log(`region   ${Math.round(info.widthM)} x ${Math.round(info.heightM)} m (${info.areaKm2.toFixed(2)} km2) around lat ${info.center.lat.toFixed(5)}, lon ${info.center.lon.toFixed(5)}`);
  console.log(`preset   ${preset.name}  format ${format}  units ${preset.unitName}  origin world (${origin.x}, ${origin.y}, ${origin.z})`);
  console.log(`layers   ${layers.join(', ')}`);
  console.log(`estimate about ${Math.round(est.triangles / 1000)}k triangles in ${est.meshes} meshes, ${fmtMB(est.bytes)}`);
  if (args.estimate) return;
  if ((args.all || info.areaKm2 > ALL_LIMIT_KM2) && !args.yes) {
    console.log(`\nThis is a large export (${info.areaKm2.toFixed(0)} km2). Add --yes to run it.` + (preset.name === 'roblox' ? ' For Roblox, 1-2 km of city per place is the practical size.' : ''));
    process.exitCode = 2;
    return;
  }
  if (!args.out && !args.zip) {
    console.error('error: --out <dir> (or --zip <file.zip>) is required');
    process.exitCode = 1;
    return;
  }
  const outDir = args.out ? path.resolve(ROOT, String(args.out)) : null;
  if (outDir && !args.zip) {
    const removed = removePreviousExport(outDir);
    if (removed) console.log(`replaced a previous export in this folder (${removed} files removed)`);
  }
  const sink = args.zip ? zipSink(path.resolve(ROOT, String(args.zip))) : dirSink(outDir);

  if (args.browser || layers.includes('cars') || layers.includes('landmarks')) {
    // cars and landmarks are built by three.js code: run the same export inside headless Chrome
    return exportInBrowser({ region, layers, preset, format, originWorld: originArg === 'world' || (!originArg && preset.originDefault === 'world'), outDir, zip: args.zip ? path.resolve(ROOT, String(args.zip)) : null, stud: args.stud });
  }

  const t0 = Date.now();
  let lastLabel = '';
  const manifest = await runExport({
    io, sink, preset, region, layers, origin, format,
    options: {
      metresPerPixel: args.mpp ? +args.mpp : undefined,
      colorMetresPerPixel: args['color-mpp'] ? +args['color-mpp'] : undefined,
      worldHeightmap: !!args['world-heightmap'] || !!args.all,
      terrainMeshStep: args['terrain-step'] ? +args['terrain-step'] : undefined,
    },
    log: (m) => console.log('  ' + m),
    onProgress: (label) => {
      if (label !== lastLabel && process.stdout.isTTY) process.stdout.write(`  ... ${label}\r`);
      lastLabel = label;
    },
  });
  await sink.close();
  io.releaseImages();

  const by = {};
  for (const f of manifest.files) {
    const k = f.path.split('/')[0].includes('.') ? '(root)' : f.path.split('/')[0];
    by[k] = by[k] || { files: 0, bytes: 0, triangles: 0 };
    by[k].files++;
    by[k].bytes += f.bytes;
    by[k].triangles += f.triangles || 0;
  }
  console.log('\nfolder       files        size   triangles');
  for (const [k, v] of Object.entries(by)) console.log(`${k.padEnd(12)} ${String(v.files).padStart(5)} ${fmtMB(v.bytes).padStart(11)} ${String(v.triangles || '').padStart(11)}`);
  const t = manifest.totals;
  console.log(`\ntotal    ${t.files} files, ${fmtMB(t.bytes)}, ${t.meshes} meshes, ${t.triangles} triangles (largest mesh ${t.largestMeshTriangles} triangles, ${t.largestMeshExtent} ${preset.unitName} wide), ${t.instances} instances`);
  console.log(`time     ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (manifest.warnings.length) console.log(`warnings ${manifest.warnings.length} (see manifest.json)`);
  console.log(`written  ${args.zip ? path.resolve(ROOT, String(args.zip)) : outDir}`);
  if (preset.name === 'roblox') console.log('next     open roblox/IMPORT_STEPS.txt in the export folder (numbers for Studio), full guide: EXPORT.md');
}

main().catch((err) => {
  console.error(err.stack || err);
  process.exitCode = 1;
});
