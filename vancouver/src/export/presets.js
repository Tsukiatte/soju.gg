// Export presets: per-engine limits and defaults. Pure ES module (browser + Node).
//
// Public surface:
//   PRESETS            { generic, roblox }  (frozen)
//   getPreset(name, overrides?) -> preset object (throws on an unknown name)
//   LAYERS, DEFAULT_LAYERS            layer ids understood by the exporter
//   ROBLOX             the researched Roblox limits + terrain colour key (source URLs in the comments)
//   LANDCLASS          names of the game's land classes (docs/ARCHITECTURE.md 2.1)
//   LANDCLASS_TO_ROBLOX               land class id -> Roblox terrain material name
//   robloxMaterialRGB(name) -> [r, g, b]
//
// A preset drives src/export/exporter.js:
//   format            'glb' | 'obj'
//   unitScale         multiply every coordinate by this (1 = metres; Roblox: studs per metre)
//   unitName          'm' | 'stud'
//   maxTriangles      hard per-mesh limit of the target, triangleBudget = what we actually aim for
//   maxVertices       per-mesh vertex budget
//   maxExtentM        longest allowed bounding-box side of one mesh, in METRES (before unitScale)
//   gridM             spatial pre-split lattice in metres (chunks of different layers line up)
//   singleMaterialPerMesh   true: one node = one mesh = one primitive = one material (Roblox MeshPart)
//   centerChunks      true: every chunk is centred on its own bounding box, its world position is the
//                     node translation and manifest.json `position`
//   embedTextures     textures inside the GLB; separateTextures: also write textures/*.png
//   maxTextureSize    textures are never written larger than this (pixels per side)
//   textureUpscale    integer nearest-neighbour upscale for the tiny 64 px game textures (crisper in
//                     engines that only filter bilinearly)
//   maxMeshesPerFile  a layer is spread over several files when it has more meshes than this
//   originDefault     'world' (keep game coordinates) | 'region' (centre of the exported region, sea level)
//   terrain           { metresPerPixel, maxPixels, bits, meshStepM }

export const LAYERS = ['terrain', 'terrainmesh', 'buildings', 'roads', 'rail', 'trees', 'props', 'water', 'landmarks', 'cars', 'data'];
export const DEFAULT_LAYERS = ['terrain', 'buildings', 'roads', 'rail', 'trees', 'props', 'water', 'data'];

// --------------------------------------------------------------------------------------------
// Roblox: limits and workflow facts, researched 2026-12 from the official creator docs.
// Anything marked "community" is NOT in the official docs and is treated conservatively.
export const ROBLOX = Object.freeze({
  // "1 stud = 28 cm" (the engine itself applies no conversion; it is the documented convention)
  //   https://create.roblox.com/docs/physics/units
  metresPerStud: 0.28,

  // "Individual meshes can not exceed 20,000 triangles."
  //   https://create.roblox.com/docs/art/modeling/specifications
  // Creator Store models: "Each mesh dependency contains no more than 20,000 triangles."
  //   https://create.roblox.com/docs/parts/models
  // (Older forum posts quote 10,000; the docs say 20,000. We aim well below to leave headroom.)
  maxTrianglesPerMesh: 20000,
  triangleBudget: 16000,

  // A part cannot be larger than 2048 studs on any axis (community knowledge, repeatedly confirmed on
  // the DevForum; not stated on the BasePart reference page):
  //   https://devforum.roblox.com/t/increase-max-basepart-size/441035
  //   https://devforum.roblox.com/t/part-size-limit/681108
  maxPartSizeStuds: 2048,

  // 3D Importer (File > Import 3D): .fbx, .obj, .gltf / .glb. A glTF file becomes a Model that holds
  // an inner Model with ONE MeshPart PER glTF PRIMITIVE; vertex colours are supported in .fbx and
  // .gltf; basic and PBR textures are supported. Settings used by our guide: "Import Only As Model",
  // "Insert Using Scene Position", "Set Pivot To Scene Origin", "Anchored", "Scale Unit" (default
  // Studs), "Merge Meshes" (must stay OFF), per-object "Make Double Sided", "Ignore Vertex Colors".
  //   https://create.roblox.com/docs/art/modeling/3d-importer
  importFormats: ['.glb', '.gltf', '.fbx', '.obj'],
  vertexColorsIn: ['.fbx', '.gltf', '.glb'],

  // Textures: "Mesh objects can only have one material assigned." "All UVs must be created within a
  // 0:1 space" is the documented recommendation; tiling UVs outside 0..1 repeat on MeshParts in
  // practice (community). Resolution: the texture page says both "up to 4096x4096" (texture files)
  // and "up to 1024x1024 pixel spaces for texture maps"; we stay at <= 1024 which is safe either way.
  // Separate uploads must be .png, .jpg, .tga or .bmp.
  //   https://create.roblox.com/docs/art/modeling/texture-specifications
  maxTextureSize: 1024,

  // Level of detail and collisions of a MeshPart:
  //   RenderFidelity Automatic: highest < 250 studs, medium 250-500, lowest beyond 500 studs.
  //   CollisionFidelity: Box (cheapest), Hull (convex hull), Default (approximate, supports concavity),
  //   PreciseConvexDecomposition (most precise, most expensive, slowest to compute).
  //   https://create.roblox.com/docs/parts/meshes
  collisionFidelity: { buildings: 'PreciseConvexDecomposition', roads: 'PreciseConvexDecomposition', rail: 'Default', terrainmesh: 'PreciseConvexDecomposition', trees: 'Box', props: 'Box', landmarks: 'Default', water: 'Box', cars: 'Hull', paint: 'Box' },

  // Bulk options: the Asset Manager "lets you manage places and bulk import assets"; imported assets
  // "enter the moderation queue". Open Cloud Assets API (POST https://apis.roblox.com/assets/v1/assets,
  // multipart `request` + `fileContent`, header x-api-key, scopes asset:read + asset:write): Model
  // uploads accept .fbx / .gltf / .glb / .rbxm, max 20 MB per call; images .png / .jpeg / .bmp / .tga
  // below 8000 x 8000 px. Poll GET /assets/v1/operations/{id} for the assetId + moderationResult.
  //   https://create.roblox.com/docs/projects/assets/manager
  //   https://create.roblox.com/docs/cloud/guides/usage-assets
  openCloudMaxFileBytes: 20 * 1024 * 1024,

  // Terrain importer (Terrain Editor > Import): heightmap + optional colormap picked from LOCAL image
  // files. "1 pixel in a heightmap represents 4 studs", "Studio supports a maximum of 4096x4096 pixels
  // in either .jpg or .png format". Height: "if you choose a height of 128, pure black areas are 64
  // studs below the center position and pure white areas are 64 studs above". Terrain voxels are
  // 4x4x4 studs. The colormap "converts colors to terrain materials using a color key"; colours that
  // are not on the key are rounded to the nearest key value (so: no anti-aliasing, no alpha).
  //   https://create.roblox.com/docs/parts/terrain#heightmaps-and-colormaps
  //   https://create.roblox.com/docs/studio/terrain-editor
  //   https://devforum.roblox.com/t/smooth-terrain-heightmapcolormap-importer-release/295883
  // 16-bit PNG heightmaps: reported to work by users, not confirmed by the docs, so the exporter
  // writes an 8-bit copy next to the 16-bit one.
  terrainStudsPerPixel: 4,
  terrainMaxPixels: 4096,
  terrainVoxelStuds: 4,

  // Colour key of the terrain importer (community-compiled list in the importer announcement thread;
  // identical to the default Terrain.MaterialColors):
  //   https://devforum.roblox.com/t/smooth-terrain-heightmapcolormap-importer-release/295883/21
  terrainColorKey: Object.freeze({
    Air: [255, 255, 255], Asphalt: [115, 123, 107], Basalt: [30, 30, 37], Brick: [138, 86, 62],
    Cobblestone: [132, 123, 90], Concrete: [127, 102, 63], CrackedLava: [232, 156, 74], Glacier: [101, 176, 234],
    Grass: [106, 127, 63], Ground: [102, 92, 59], Ice: [129, 194, 224], LeafyGrass: [115, 132, 74],
    Limestone: [206, 173, 148], Mud: [58, 46, 36], Pavement: [148, 148, 140], Rock: [102, 108, 111],
    Salt: [198, 189, 181], Sand: [143, 126, 95], Sandstone: [137, 90, 71], Slate: [63, 127, 107],
    Snow: [195, 199, 218], Water: [12, 84, 92], WoodPlanks: [139, 109, 79],
  }),
});

export const LANDCLASS = Object.freeze([
  'void', 'sea', 'freshwater', 'urban', 'residential', 'grass', 'forest', 'farmland',
  'sand', 'rock', 'snow', 'industrial', 'pitch', 'wetland', 'airport', 'shrub',
]);

// Sea cells are carved to about -4 m in the heightmap: they become a Sand sea floor and the guide
// tells the user to fill water to y = 0 with the Sea Level tool. Lakes are flat terrain at their real
// level; they are painted Glacier (solid, blue) because a column of Water voxels would be bottomless.
export const LANDCLASS_TO_ROBLOX = Object.freeze([
  'Ground', 'Sand', 'Glacier', 'Concrete', 'Grass', 'Grass', 'LeafyGrass', 'Ground',
  'Sand', 'Rock', 'Snow', 'Pavement', 'Grass', 'Mud', 'Asphalt', 'LeafyGrass',
]);

export const robloxMaterialRGB = (name) => ROBLOX.terrainColorKey[name];

// --------------------------------------------------------------------------------------------
const generic = {
  name: 'generic',
  title: 'Generic (Blender / Unity / Godot)',
  format: 'glb',
  unitScale: 1,
  unitName: 'm',
  maxTriangles: Infinity,
  triangleBudget: Infinity,
  maxVertices: 65535, // one 16-bit index buffer per mesh: the lowest common denominator of engines
  maxExtentM: Infinity,
  gridM: 512, // world geometry is merged per material into cells of at most this size (metres)
  roadGridM: 512,
  singleMaterialPerMesh: false,
  centerChunks: true,
  centerMode: 'base',
  embedTextures: true,
  separateTextures: false,
  maxTextureSize: 4096,
  textureUpscale: 1,
  maxMeshesPerFile: Infinity,
  originDefault: 'world',
  terrain: { metresPerPixel: 4, maxPixels: 8192, bits: 16, meshStepM: 16 },
};

const roblox = {
  name: 'roblox',
  title: 'Roblox Studio',
  format: 'glb',
  unitScale: 1 / ROBLOX.metresPerStud,
  unitName: 'stud',
  maxTriangles: ROBLOX.maxTrianglesPerMesh,
  triangleBudget: ROBLOX.triangleBudget,
  maxVertices: 48000,
  // hard cap per mesh: 1900 of the 2048 studs a part may measure (cells below are much smaller, this only
  // catches geometry that overhangs its cell)
  maxExtentM: 1900 * ROBLOX.metresPerStud,
  gridM: 400, // buildings, props, paint: one mesh per material and 400 m cell (fewer assets to upload)
  roadGridM: 200, // driving surfaces: smaller meshes give Roblox's collision decomposition more detail
  singleMaterialPerMesh: true,
  centerChunks: true,
  centerMode: 'bbox', // Roblox places a MeshPart by the centre of its bounding box
  embedTextures: true,
  separateTextures: true,
  maxTextureSize: ROBLOX.maxTextureSize,
  textureUpscale: 4,
  maxMeshesPerFile: 120,
  maxFileBytes: 16 * 1024 * 1024, // start a new GLB before the 20 MB Open Cloud upload limit
  originDefault: 'region',
  terrain: { metresPerPixel: ROBLOX.terrainStudsPerPixel * ROBLOX.metresPerStud, maxPixels: ROBLOX.terrainMaxPixels, bits: 16, meshStepM: 16 },
};

export const PRESETS = Object.freeze({ generic: Object.freeze(generic), roblox: Object.freeze(roblox) });

export function getPreset(name = 'generic', overrides = {}) {
  const base = PRESETS[name];
  if (!base) throw new Error(`unknown preset "${name}" (available: ${Object.keys(PRESETS).join(', ')})`);
  const p = { ...base, terrain: { ...base.terrain, ...(overrides.terrain || {}) } };
  for (const [k, v] of Object.entries(overrides)) if (k !== 'terrain' && v !== undefined) p[k] = v;
  if (p.name === 'roblox' && overrides.metresPerStud) {
    p.unitScale = 1 / overrides.metresPerStud;
    p.maxExtentM = 1900 * overrides.metresPerStud;
    if (!overrides.terrain?.metresPerPixel) p.terrain.metresPerPixel = ROBLOX.terrainStudsPerPixel * overrides.metresPerStud;
  }
  return p;
}
