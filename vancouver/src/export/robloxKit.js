// Roblox helper files of an export: a compact manifest for the placement script, a drag-and-drop
// model file (VanSimKit.rbxmx: Folder with the manifest as ModuleScripts + the PlaceAssets module) and a
// plain-text checklist with the exact numbers for Studio's dialogs. Pure ES module.
//
// Public surface:
//   buildRobloxKit(manifest, kit, luauSource) -> [{ path, text }]
//     manifest    the export manifest (exporter.js)
//     kit         { instances: { layer: { templates, items } } } collected by layers.js
//     luauSource  text of tools/export/roblox/place_assets.luau (null: kit without the script)
//   robloxManifest(manifest, kit) -> object      (what the Luau script reads; see docs/contracts/export.md)
import { ROBLOX } from './presets.js';

const SOURCE_LIMIT = 180000; // characters per ModuleScript (Studio refuses sources above 200 000)
const COLLISIONS = ['Default', 'Box', 'Hull', 'PreciseConvexDecomposition'];
// categories that never block the player: lane paint, the water plane and the baked street props (thousands
// of poles and signs in one mesh; give single props a collider in Studio where it matters)
const NO_COLLIDE = new Set(['paint', 'water', 'baked']);
const r2 = (v) => Math.round(v * 100) / 100;

export function robloxManifest(manifest, kit = {}) {
  const layers = [];
  const layerIndex = (l) => {
    let i = layers.indexOf(l);
    if (i < 0) i = layers.push(l) - 1;
    return i + 1; // Luau arrays start at 1
  };
  const meshes = manifest.meshes.map((m) => [
    m.name, layerIndex(m.layer), r2(m.position[0]), r2(m.position[1]), r2(m.position[2]),
    Math.max(0, COLLISIONS.indexOf(m.collision)) + 1,
    (m.doubleSided ? 1 : 0) + (NO_COLLIDE.has(m.category) ? 2 : 0),
    r2(m.size[0]), r2(m.size[1]), r2(m.size[2]),
  ]);
  const instances = {};
  const bakedProps = manifest.meshes.some((m) => m.layer === 'props');
  for (const [layer, set] of Object.entries(kit.instances || {})) {
    if (layer === 'props' && bakedProps) continue; // already in place as meshes/props_baked_*: cloning them too would double every prop
    instances[layer] = {
      templates: set.templates.map((t) => ({ name: t.name, size: t.size, pivot: t.pivotToCenter, collision: t.collision, doubleSided: t.doubleSided, canCollide: layer !== 'trees' })),
      items: set.items,
    };
  }
  const t = manifest.terrain?.roblox;
  return {
    format: 'vansim-roblox-manifest', version: 1,
    metresPerStud: manifest.metresPerUnit, origin: manifest.origin.world,
    layers, collisions: COLLISIONS, meshes, instances,
    terrain: t ? { heightmap: t.heightmap, colormap: t.colormap, position: t.position, size: t.size, seaLevelY: t.seaLevelY } : null,
  };
}

const asciiJSON = (obj) => JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const cdata = (text) => '<![CDATA[' + text.split(']]>').join(']]]]><![CDATA[>') + ']]>';
const xmlText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function moduleItem(name, source, ref) {
  return `<Item class="ModuleScript" referent="RBX${ref}"><Properties><string name="Name">${xmlText(name)}</string><ProtectedString name="Source">${cdata(source)}</ProtectedString></Properties></Item>`;
}

function checklist(manifest, rm) {
  const t = rm.terrain;
  const files = manifest.files.filter((f) => f.type === 'mesh' || f.type === 'models');
  const big = files.filter((f) => f.bytes > ROBLOX.openCloudMaxFileBytes);
  const lines = [
    'Vancouver Sim -> Roblox Studio: import checklist',
    '================================================',
    `Everything is already in studs (1 stud = ${manifest.metresPerUnit} m). ${manifest.totals.meshes} meshes, ${manifest.totals.triangles} triangles, largest mesh ${manifest.totals.largestMeshTriangles} triangles (Roblox limit ${ROBLOX.maxTrianglesPerMesh}).`,
    '',
    '1. TERRAIN (optional but recommended)   Home > Editor (Terrain Editor) > Create > Import',
  ];
  if (t) {
    lines.push(
      `   Heightmap : ${t.heightmap}        (if Studio rejects the 16-bit PNG use terrain/heightmap_8bit.png)`,
      `   Colormap  : ${t.colormap}   (material key colours: grass, asphalt, sand ...)`,
      `   Position  : X ${t.position[0]}   Y ${t.position[1]}   Z ${t.position[2]}`,
      `   Size      : X ${t.size[0]}   Y ${t.size[1]}   Z ${t.size[2]}`,
      `   Then Sea Level tool: fill water up to Y = ${t.seaLevelY} over the same box.`);
  } else lines.push('   (terrain layer not exported)');
  lines.push(
    '',
    '2. MESHES   File > Import 3D (one file at a time; each file holds many meshes)',
    '   Settings, identical for every file:',
    '     Import Only As Model  ON      Upload To Roblox  ON      Add To Workspace  ON',
    '     Insert Using Scene Position  ON      Set Pivot To Scene Origin  OFF      Anchored  ON',
    '     Scale Unit  Stud      Merge Meshes  OFF      (leave World Forward / World Up at the file defaults)',
    '   Files:');
  for (const f of files) {
    const skip = f.path === 'models/props.glb' && rm.instances.props === undefined;
    lines.push(`     ${f.path.padEnd(34)} ${String(f.meshes?.length ?? f.templates?.length ?? f.nodes).padStart(4)} meshes  ${String(f.triangles).padStart(8)} tris  ${(f.bytes / 1048576).toFixed(2).padStart(7)} MB${skip ? '   (skip: props are already baked into meshes/props_baked_*)' : ''}`);
  }
  if (big.length) lines.push(`   NOTE: ${big.length} file(s) are above 20 MB, the Open Cloud upload limit; export with a smaller --meshes-per-file if an upload fails.`);
  lines.push(
    '',
    '3. PLACE   drag roblox/VanSimKit.rbxmx into ServerStorage, open View > Command Bar, run:',
    '     require(game.ServerStorage.VanSimKit.PlaceAssets).run()',
    '   It anchors and positions every mesh by name, sets collision, sorts into Folders and clones the',
    '   tree templates to every tree position. It can be run again after importing more files.',
    '',
    'Full walkthrough and troubleshooting: EXPORT.md in the game folder.',
    '');
  return lines.join('\n');
}

export function buildRobloxKit(manifest, kit = {}, luauSource = null) {
  const rm = robloxManifest(manifest, kit);
  const json = asciiJSON(rm);
  if (json.includes(']===]')) throw new Error('roblox kit: manifest contains a Lua long-bracket terminator');
  const parts = [];
  for (let i = 0; i < json.length; i += SOURCE_LIMIT) parts.push(json.slice(i, i + SOURCE_LIMIT));
  let ref = 0;
  const items = parts.map((p, i) => moduleItem(`Manifest_${String(i + 1).padStart(2, '0')}`, `return [===[${p}]===]`, ++ref));
  if (luauSource) items.push(moduleItem('PlaceAssets', luauSource, ++ref));
  const rbxmx = '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">\n'
    + `<Item class="Folder" referent="RBX0"><Properties><string name="Name">VanSimKit</string></Properties>\n${items.join('\n')}\n</Item>\n</roblox>\n`;
  const out = [
    { path: 'roblox/manifest_roblox.json', text: json },
    { path: 'roblox/VanSimKit.rbxmx', text: rbxmx },
    { path: 'roblox/IMPORT_STEPS.txt', text: checklist(manifest, rm) },
  ];
  if (luauSource) out.push({ path: 'roblox/place_assets.luau', text: luauSource });
  return out;
}
