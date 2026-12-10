// In-browser exporter behind export.html. Runs on the static site, no server: reads ./data with fetch,
// runs the same engine as the CLI (exporter.js) and offers the result as a ZIP built in the page.
//
// URL parameters: x, z (world metres) or lat, lon   region centre       r        radius in metres
//                 preset=generic|roblox  format=glb|obj  layers=a,b,c   origin=region|world   stud=0.28   rz=half depth
//                 auto=export|cars|landmarks|track   run immediately (used by tools/export/export.mjs --browser);
//                 the result is exposed as window.__result and window.__zipChunk(offset, length) (base64).
// Sets window.__ready = true when the page is usable (tools/shot.mjs waits for it).
import { runExport } from './exporter.js';
import { getPreset, LAYERS, DEFAULT_LAYERS, PRESETS } from './presets.js';
import { regionAroundXZ, regionInfo, estimateExport, parseOrigin } from './region.js';
import { renderBasemap } from './terrain.js';
import { ZipWriter } from './zip.js';
import { writeGLB } from './glb.js';
import { object3DToScene } from './convert.js';
import { sceneStats } from './scene.js';
import { lonToX, latToZ, xToLon, zToLat } from '../core/geo.js';
import { HALF } from '../core/config.js';

const MAP_PX = 512;
const IMAGE_CACHE = 96; // decoded basemap tiles kept in memory
const DEFAULT_CENTER = { lat: 49.2827, lon: -123.1207 };
const LAYER_LABELS = {
  terrain: 'Terrain maps (heightmap, colour, land class)', terrainmesh: 'Terrain as meshes (512 m tiles)', buildings: 'Buildings',
  roads: 'Roads, sidewalks, bridges, lane paint', rail: 'SkyTrain guideways + stations', trees: 'Trees (instances + models)',
  props: 'Street props (instances + models)', water: 'Water plane', landmarks: 'Landmark models in the region', cars: 'All cars (models)',
  data: 'Data (road network, places, routes, rail)',
};
const LAMPS = ['', 'Lamp_Head', 'Lamp_Brake', 'Lamp_Reverse', 'Lamp_IndicatorL', 'Lamp_IndicatorR'];
const WHEEL_NAMES = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
};
const fmtMB = (b) => (b / 1048576).toFixed(b < 10485760 ? 2 : 1) + ' MB';

// ---------------------------------------------------------------------------------------------- io
function makeIO() {
  const images = new Map();
  const gunzip = async (buf) => {
    const u8 = new Uint8Array(buf);
    if (u8[0] !== 0x1f || u8[1] !== 0x8b) return buf; // a server may already have decoded it
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  };
  const get = async (url) => {
    const r = await fetch(url);
    return r.ok ? r : null;
  };
  return {
    async readBin(rel) {
      const r = await get('./data/' + rel);
      return r ? gunzip(await r.arrayBuffer()) : null;
    },
    async readJSON(rel) {
      const r = await get('./data/' + rel);
      return r ? r.json() : null;
    },
    async readText(rel) {
      const r = await get('./' + rel);
      return r ? r.text() : null;
    },
    decodeImage(rel) {
      let p = images.get(rel);
      if (!p) {
        p = (async () => {
          const r = await get('./data/' + rel);
          if (!r) return null;
          const bmp = await createImageBitmap(await r.blob());
          const c = new OffscreenCanvas(bmp.width, bmp.height);
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(bmp, 0, 0);
          bmp.close();
          return { width: c.width, height: c.height, rgba: g.getImageData(0, 0, c.width, c.height).data };
        })().catch(() => null);
        images.set(rel, p);
        if (images.size > IMAGE_CACHE) images.delete(images.keys().next().value);
      }
      return p;
    },
    modelPack: (kind, ctx) => (kind === 'cars' ? carPack() : landmarkPack(ctx?.region)),
  };
}

// ------------------------------------------------------------------------------------ model packs
/** Car body: one mesh in the game (paint / trim / lamps selected per vertex) -> one primitive per material. */
function splitCarBody(mesh, material) {
  const g = mesh.geometry;
  const pos = g.attributes.position, nrm = g.attributes.normal, col = g.attributes.color, par = g.attributes.aParams;
  const index = g.index ? g.index.array : null;
  const nt = (index ? index.length : pos.count) / 3;
  const groups = new Map();
  for (let t = 0; t < nt; t++) {
    const v0 = index ? index[t * 3] : t * 3;
    const x = par ? par.getX(v0) : 0, ch = par ? Math.round(par.getZ(v0)) : 0;
    const key = ch > 0 && ch < LAMPS.length ? LAMPS[ch] : x > 1.5 ? 'Paint2' : x >= 0.5 ? 'Paint' : 'Trim';
    let grp = groups.get(key);
    if (!grp) groups.set(key, (grp = { map: new Map(), position: [], normal: [], color: [], index: [] }));
    for (let k = 0; k < 3; k++) {
      const v = index ? index[t * 3 + k] : t * 3 + k;
      let nv = grp.map.get(v);
      if (nv === undefined) {
        nv = grp.position.length / 3;
        grp.map.set(v, nv);
        grp.position.push(pos.getX(v), pos.getY(v), pos.getZ(v));
        grp.normal.push(nrm.getX(v), nrm.getY(v), nrm.getZ(v));
        const c = col ? [col.getX(v), col.getY(v), col.getZ(v)] : [1, 1, 1];
        grp.color.push(Math.round(Math.min(1, c[0]) * 255), Math.round(Math.min(1, c[1]) * 255), Math.round(Math.min(1, c[2]) * 255), 255);
      }
      grp.index.push(nv);
    }
  }
  const u = material.uniforms || {};
  const paint = (c) => (c ? [c.value.r, c.value.g, c.value.b, 1] : [1, 1, 1, 1]);
  const mats = {
    Paint: { name: 'Paint', color: paint(u.uPaint), roughness: 0.35, metallic: 0.3 },
    Paint2: { name: 'Paint2', color: paint(u.uPaint2), roughness: 0.4, metallic: 0.2 },
    Trim: { name: 'Trim', color: [1, 1, 1, 1], roughness: 0.6 },
  };
  return [...groups].map(([key, grp]) => ({
    position: new Float32Array(grp.position), normal: new Float32Array(grp.normal), color: new Uint8Array(grp.color), index: new Uint32Array(grp.index),
    material: mats[key] || { name: key, color: [1, 1, 1, 1], roughness: 0.3 },
  }));
}

function findNode(nodes, name) {
  for (const n of nodes || []) {
    if (n.name === name) return n;
    const hit = findNode(n.children, name);
    if (hit) return hit;
  }
  return null;
}

async function carPack(onProgress) {
  const { ALL_CARS } = await import('../vehicle/cars/index.js');
  const { buildCar } = await import('../vehicle/carFactory.js');
  const out = [];
  for (let i = 0; i < ALL_CARS.length; i++) {
    const spec = ALL_CARS[i];
    for (const lod of [0, 1]) {
      const first = spec.colors && spec.colors[0];
      const car = buildCar(spec, first ? first.hex ?? first : 0xb0121b, { lod, scale: 1 });
      if (first && car.setColor) car.setColor(first.hex ?? first);
      if (car.shadow) car.shadow.visible = false; // blob shadow: a game effect, not part of the model
      car.wheels.forEach((w, k) => (w.name = WHEEL_NAMES[k] || 'wheel_' + k));
      (car.extraWheels || []).forEach((w, k) => (w.name = 'wheel_extra_' + k));
      const shell = car.body.children.find((c) => c.isMesh && c.material && c.material.name === 'carBody');
      if (shell) shell.name = 'body_shell';
      car.root.name = spec.id + (lod ? '_lod1' : '');
      car.root.updateMatrixWorld(true);
      const scene = await object3DToScene(car.root, { name: spec.id });
      const node = shell && findNode(scene.nodes, 'body_shell');
      if (node) node.primitives = splitCarBody(shell, shell.material);
      out.push({
        name: spec.id + (lod ? '_lod1' : ''), scene,
        meta: { id: spec.id, name: spec.name, lod, traffic: !!spec.traffic, color: first ? first.name || first.hex : null, wheels: lod ? [] : WHEEL_NAMES, paintMaterial: 'Paint', frame: 'forward -Z, up +Y, origin on the ground under the wheelbase centre' },
      });
      car.dispose?.();
    }
    onProgress?.((i + 1) / ALL_CARS.length);
    if (i % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  return out;
}

async function landmarkPack(region, onProgress) {
  const { MODELS } = await import('../world/landmarks/registry.js');
  const lmk = await import('../world/landmarks/index.js');
  const list = (await (await fetch('./data/landmarks.json')).json()) || [];
  const out = [];
  const ids = Object.keys(MODELS);
  for (let i = 0; i < ids.length; i++) {
    const lm = list.find((l) => l.id === ids[i]);
    if (!lm || (region && !(lm.x >= region.minX && lm.x < region.maxX && lm.z >= region.minZ && lm.z < region.maxZ))) continue;
    try {
      const mod = await MODELS[ids[i]]();
      const yaw = lmk.resolveYaw(mod, lm);
      const obj = lmk.buildModel(mod, lmk.makeContext(lm, null, { rot: yaw, groundY: 0 }), false);
      if (!obj) continue;
      obj.name = lm.id;
      obj.updateMatrixWorld(true);
      const scene = await object3DToScene(obj, { name: lm.id });
      out.push({ name: lm.id, scene, meta: { id: lm.id, name: lm.name, category: lm.category, lat: lm.lat, lon: lm.lon, x: lm.x, z: lm.z, yaw, yawDeg: +((yaw * 180) / Math.PI).toFixed(2), heightM: lm.heightM, blurb: lm.blurb, frame: 'model frame: origin on the ground at the landmark position; rotate by -yaw about +Y, then move to x, z' } });
    } catch (err) {
      console.warn(`[export] landmark ${ids[i]} failed: ${err.message}`);
    }
    onProgress?.((i + 1) / ids.length);
  }
  return out;
}

/**
 * Race-track dressing kit (barriers, cones, signs, gantry, grandstand ...): one GLB per piece and
 * variant from the pure builders in src/race/trackModels.js, all sharing the 256 px atlas.
 * Span pieces (gantry, arch, bunting, banner) are built 12 m wide (the builder's default).
 */
async function trackPack(onProgress) {
  const [models, layout] = await Promise.all([import('../race/trackModels.js'), import('../race/trackLayout.js')]);
  const size = models.ATLAS_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c2d = canvas.getContext('2d', { willReadFrequently: true });
  models.paintAtlas(c2d);
  const texture = { name: 'track_atlas', width: size, height: size, rgba: new Uint8Array(c2d.getImageData(0, 0, size, size).data.buffer), repeat: false };
  // the game shader: texel * vertex colour, texels with alpha < 0.5 are cut out, drawn two sided
  const material = { name: 'TrackKit', color: [1, 1, 1, 1], texture, roughness: 0.85, doubleSided: true, alphaMode: 'MASK', alphaCutoff: 0.5 };
  const toLinear = new Uint8Array(256);
  for (let i = 0; i < 256; i++) toLinear[i] = Math.round(Math.pow(i / 255, 2.2) * 255);
  const kit = models.buildKit();
  const types = Object.entries(layout.T);
  const out = [];
  for (let i = 0; i < types.length; i++) {
    const [key, type] = types[i];
    const def = layout.DEF[type] || {};
    for (const v of models.variantsOf(type)) {
      try {
        const tpl = kit.get(type, v);
        const n = tpl.pos.length / 3;
        const color = new Uint8Array(n * 4); // template colours are sRGB bytes + a glow amount in alpha
        for (let k = 0; k < n; k++) {
          color[k * 4] = toLinear[tpl.col[k * 4]];
          color[k * 4 + 1] = toLinear[tpl.col[k * 4 + 1]];
          color[k * 4 + 2] = toLinear[tpl.col[k * 4 + 2]];
          color[k * 4 + 3] = 255;
        }
        const name = `${def.name || key.toLowerCase()}_${v}`;
        const prim = { position: new Float32Array(tpl.pos), normal: new Float32Array(tpl.nrm), uv: new Float32Array(tpl.uv), color, index: new Uint32Array(tpl.idx), material };
        const s = models.modelSize(tpl);
        out.push({ name, scene: { name, nodes: [{ name, primitives: [prim] }] }, meta: { type: def.name || key.toLowerCase(), variant: v, span: !!def.span, solid: !!def.solid, sizeM: [+s.x.toFixed(3), +s.y.toFixed(3), +s.z.toFixed(3)] } });
      } catch (err) {
        console.warn(`[export] track piece ${key} variant ${v} failed: ${err.message}`);
      }
    }
    onProgress?.((i + 1) / types.length);
  }
  return out;
}

const PACKS = { cars: carPack, landmarks: (onProgress) => landmarkPack(null, onProgress), track: trackPack };

// ------------------------------------------------------------------------------------------ zip
function zipCollector() {
  const parts = [];
  let bytes = 0;
  const zip = new ZipWriter({
    write(chunk) {
      parts.push(new Blob([chunk])); // blobs may live on disk: memory stays bounded
      bytes += chunk.length;
    },
  });
  return { zip, blob: () => new Blob(parts, { type: 'application/zip' }), get bytes() { return bytes; } };
}

function offerDownload(blob, name) {
  const a = $('download');
  if (a.href) URL.revokeObjectURL(a.href);
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.textContent = `Save ${name} (${fmtMB(blob.size)})`;
  a.hidden = false;
  if (!state.auto) a.click();
}

// --------------------------------------------------------------------------------------------- ui
const state = { x: 0, z: 0, r: 500, span: 4096, busy: false, auto: null, mapIndex: null, places: [] };
const io = makeIO();

function currentRegion() {
  const region = regionAroundXZ(state.x, state.z, state.r);
  // rz (URL only): a rectangle instead of a square, used by the CLI bridge for --bbox regions
  return state.rz ? { ...region, minZ: Math.max(-HALF, state.z - state.rz), maxZ: Math.min(HALF, state.z + state.rz) } : region;
}
function selectedLayers() {
  return LAYERS.filter((l) => $('layer-' + l)?.checked);
}
function currentPreset() {
  const stud = parseFloat($('stud').value);
  return getPreset($('preset').value, $('preset').value === 'roblox' && stud > 0 ? { metresPerStud: stud } : {});
}

function log(msg, cls = '') {
  const line = el('div', { class: cls, text: msg });
  $('log').append(line);
  $('log').scrollTop = 1e9;
}
function setProgress(label, frac) {
  $('bar').style.width = Math.round(frac * 100) + '%';
  $('status').textContent = label;
}

function refresh() {
  const region = currentRegion();
  const info = regionInfo(region);
  const preset = currentPreset();
  const layers = selectedLayers();
  const est = estimateExport(region, layers, preset);
  $('lat').value = zToLat(state.z).toFixed(5);
  $('lon').value = xToLon(state.x).toFixed(5);
  $('radius-out').textContent = `${state.r} m  (${Math.round(info.widthM)} x ${Math.round(info.heightM)} m)`;
  $('stud-row').hidden = preset.name !== 'roblox';
  const big = preset.name === 'roblox' && info.areaKm2 > 4.5;
  $('estimate').innerHTML = '';
  $('estimate').append(
    el('b', { text: `~${Math.round(est.triangles / 1000)}k triangles` }), ` in about ${est.meshes} meshes, `,
    el('b', { text: `~${fmtMB(est.bytes)}` }), ` download (${info.areaKm2.toFixed(2)} km2, upper bound measured downtown).`,
    big ? el('div', { class: 'warn', text: 'For Roblox, 1-2 km of city per place is the practical size: every mesh is an asset upload.' }) : '');
  drawOverlay();
}

let mapJob = 0;
async function drawMap() {
  if (!state.mapIndex) return;
  const job = ++mapJob;
  const half = state.span / 2;
  const box = { minX: state.mx - half, minZ: state.mz - half, maxX: state.mx + half, maxZ: state.mz + half };
  const { rgb } = await renderBasemap(io, state.mapIndex, box, MAP_PX, MAP_PX);
  if (job !== mapJob) return;
  const g = $('map').getContext('2d');
  const img = g.createImageData(MAP_PX, MAP_PX);
  for (let i = 0, o = 0; i < rgb.length; i += 3, o += 4) {
    img.data[o] = rgb[i];
    img.data[o + 1] = rgb[i + 1];
    img.data[o + 2] = rgb[i + 2];
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  drawOverlay();
}
function drawOverlay() {
  const c = $('overlay');
  const g = c.getContext('2d');
  g.clearRect(0, 0, MAP_PX, MAP_PX);
  if (state.mx === undefined) return;
  const k = MAP_PX / state.span;
  const px = (state.x - state.mx) * k + MAP_PX / 2, pz = (state.z - state.mz) * k + MAP_PX / 2, pr = state.r * k;
  g.fillStyle = 'rgba(255, 196, 0, .16)';
  g.fillRect(px - pr, pz - pr, pr * 2, pr * 2);
  g.strokeStyle = '#ffc400';
  g.lineWidth = 2;
  g.strokeRect(px - pr, pz - pr, pr * 2, pr * 2);
  g.beginPath();
  g.moveTo(px - 6, pz);
  g.lineTo(px + 6, pz);
  g.moveTo(px, pz - 6);
  g.lineTo(px, pz + 6);
  g.stroke();
  $('scale').textContent = `map ${(state.span / 1000).toFixed(1)} km wide, north up. Click to move the region.`;
}

function setCenter(x, z, recentreMap = false) {
  state.x = Math.max(-HALF, Math.min(HALF, x));
  state.z = Math.max(-HALF, Math.min(HALF, z));
  if (recentreMap || state.mx === undefined) {
    state.mx = state.x;
    state.mz = state.z;
    drawMap();
  }
  refresh();
}

async function runWorldExport() {
  if (state.busy) return null;
  state.busy = true;
  document.body.classList.add('busy');
  $('log').textContent = '';
  $('download').hidden = true;
  const preset = currentPreset();
  const region = currentRegion();
  const layers = selectedLayers();
  const format = $('format').value;
  const origin = $('origin').value === 'world' ? { x: 0, y: 0, z: 0 } : parseOrigin(null, region, 'region');
  const out = zipCollector();
  const t0 = performance.now();
  let result = null;
  try {
    let step = 0, steps = Math.max(1, layers.length);
    const manifest = await runExport({
      io, sink: { write: (path, bytes) => out.zip.add(path, bytes) }, preset, region, layers, origin, format,
      log: (m) => log(m, m.startsWith('warning') ? 'warn' : ''),
      onLayer: (layer, i, n) => {
        step = i;
        steps = n;
      },
      onProgress: (label, frac) => setProgress(`${label} ...  ${fmtMB(out.bytes)} written`, (step + frac) / steps),
    });
    await out.zip.finish();
    const blob = out.blob();
    const seconds = (performance.now() - t0) / 1000;
    setProgress(`Done in ${seconds.toFixed(1)} s: ${manifest.totals.meshes} meshes, ${manifest.totals.triangles} triangles, ${fmtMB(blob.size)}`, 1);
    log(`done: ${manifest.totals.files} files, ${manifest.totals.meshes} meshes, ${manifest.totals.triangles} triangles, ${manifest.totals.instances} instances, zip ${fmtMB(blob.size)}`);
    offerDownload(blob, `vansim_${preset.name}_${Math.round(regionInfo(region).widthM)}m.zip`);
    result = { ok: true, totals: manifest.totals, warnings: manifest.warnings, zipBytes: blob.size, seconds, blob };
  } catch (err) {
    log('failed: ' + (err.stack || err.message), 'bad');
    setProgress('Export failed', 0);
    result = { ok: false, error: String(err.stack || err.message) };
  }
  state.busy = false;
  document.body.classList.remove('busy');
  return result;
}

async function runPack(kind) {
  if (state.busy) return null;
  state.busy = true;
  document.body.classList.add('busy');
  $('log').textContent = '';
  $('download').hidden = true;
  const out = zipCollector();
  const t0 = performance.now();
  let result = null;
  try {
    setProgress(`Building ${kind} ...`, 0);
    const list = await PACKS[kind]((f) => setProgress(`Building ${kind} ...`, f * 0.8));
    const index = [];
    let triangles = 0;
    for (const m of list) {
      const stats = sceneStats(m.scene);
      const bytes = await writeGLB(m.scene);
      await out.zip.add(`${kind}/${m.name}.glb`, bytes);
      triangles += stats.triangles;
      index.push({ file: `${kind}/${m.name}.glb`, bytes: bytes.length, triangles: stats.triangles, bounds: stats.bounds, ...m.meta });
    }
    await out.zip.add(`${kind}/index.json`, JSON.stringify({ units: 'm', axes: '+Y up, model forward -Z', count: index.length, models: index }, null, 1));
    await out.zip.finish();
    const blob = out.blob();
    const seconds = (performance.now() - t0) / 1000;
    setProgress(`Done in ${seconds.toFixed(1)} s: ${list.length} models, ${triangles} triangles, ${fmtMB(blob.size)}`, 1);
    log(`${kind}: ${list.length} GLB files, ${triangles} triangles, zip ${fmtMB(blob.size)}`);
    offerDownload(blob, `vansim_${kind}.zip`);
    result = { ok: true, kind, models: list.length, triangles, zipBytes: blob.size, seconds, blob, index };
  } catch (err) {
    log('failed: ' + (err.stack || err.message), 'bad');
    setProgress('Failed', 0);
    result = { ok: false, error: String(err.stack || err.message) };
  }
  state.busy = false;
  document.body.classList.remove('busy');
  return result;
}

/** Hands a finished zip to an automation driver (tools/export/export.mjs --browser) in base64 pieces. */
async function publish(result) {
  let bytes = null;
  if (result?.blob) bytes = new Uint8Array(await result.blob.arrayBuffer());
  window.__zipChunk = (offset, length) => {
    let s = '';
    const part = bytes.subarray(offset, offset + length);
    for (let i = 0; i < part.length; i += 0x8000) s += String.fromCharCode.apply(null, part.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const { blob, ...plain } = result || { ok: false, error: 'nothing ran' };
  void blob;
  window.__result = plain;
}

async function init() {
  const q = new URLSearchParams(location.search);
  for (const l of LAYERS) {
    $('layers').append(el('label', { class: 'check' }, el('input', { type: 'checkbox', id: 'layer-' + l, ...(DEFAULT_LAYERS.includes(l) ? { checked: '' } : {}) }), el('span', { text: LAYER_LABELS[l] || l })));
  }
  for (const [id, p] of Object.entries(PRESETS)) $('preset').append(el('option', { value: id, text: p.title }));
  if (q.get('preset') && PRESETS[q.get('preset')]) $('preset').value = q.get('preset');
  if (q.get('format')) $('format').value = q.get('format') === 'obj' ? 'obj' : 'glb';
  if (q.get('origin')) $('origin').value = q.get('origin') === 'world' ? 'world' : 'region';
  if (q.get('layers')) {
    const want = new Set(q.get('layers').split(','));
    for (const l of LAYERS) $('layer-' + l).checked = want.has(l);
  }
  state.r = Math.max(50, Math.min(16000, parseFloat(q.get('r')) || 500));
  $('radius').value = state.r;
  state.auto = q.get('auto');
  state.rz = parseFloat(q.get('rz')) || 0;
  if (parseFloat(q.get('stud')) > 0) $('stud').value = parseFloat(q.get('stud'));

  const num = (k) => (q.has(k) && Number.isFinite(parseFloat(q.get(k))) ? parseFloat(q.get(k)) : null);
  let x = num('x'), z = num('z');
  if (x === null || z === null) {
    const lat = num('lat') ?? DEFAULT_CENTER.lat, lon = num('lon') ?? DEFAULT_CENTER.lon;
    x = lonToX(lon);
    z = latToZ(lat);
  }

  $('radius').addEventListener('input', () => {
    state.r = +$('radius').value;
    refresh();
  });
  for (const id of ['preset', 'format', 'origin', 'stud']) $(id).addEventListener('change', refresh);
  $('layers').addEventListener('change', refresh);
  const fromLatLon = () => {
    const lat = parseFloat($('lat').value), lon = parseFloat($('lon').value);
    if (Number.isFinite(lat) && Number.isFinite(lon)) setCenter(lonToX(lon), latToZ(lat), true);
  };
  $('lat').addEventListener('change', fromLatLon);
  $('lon').addEventListener('change', fromLatLon);
  $('place').addEventListener('change', () => {
    const p = state.places.find((q2) => String(q2.id) === $('place').value);
    if (p) setCenter(p.x, p.z, true);
  });
  $('overlay').addEventListener('click', (e) => {
    const rect = $('overlay').getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width - 0.5, v = (e.clientY - rect.top) / rect.height - 0.5;
    setCenter(state.mx + u * state.span, state.mz + v * state.span);
  });
  const zoom = (f) => {
    state.span = Math.max(512, Math.min(65536, state.span * f));
    drawMap();
  };
  $('zoom-in').addEventListener('click', () => zoom(0.5));
  $('zoom-out').addEventListener('click', () => zoom(2));
  $('recentre').addEventListener('click', () => setCenter(state.x, state.z, true));
  $('overlay').addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 2 : 0.5);
  }, { passive: false });
  $('go').addEventListener('click', runWorldExport);
  $('cars').addEventListener('click', () => runPack('cars'));
  $('landmarks').addEventListener('click', () => runPack('landmarks'));
  $('track').addEventListener('click', () => runPack('track'));

  state.mapIndex = await io.readJSON('map/index.json');
  state.places = (await io.readJSON('places.json')) || [];
  for (const p of state.places) $('place').append(el('option', { value: p.id, text: p.name }));
  if (!state.mapIndex) $('scale').textContent = 'No basemap found (data/map): type coordinates instead.';
  setCenter(x, z, true);
  window.__ready = true;

  if (state.auto === 'export') await publish(await runWorldExport());
  else if (PACKS[state.auto]) await publish(await runPack(state.auto));
}

init().catch((err) => {
  console.error(err);
  const s = document.getElementById('status');
  if (s) s.textContent = 'The exporter could not start: ' + err.message;
  window.__result = { ok: false, error: String(err.stack || err.message) };
  window.__ready = true;
});
