# Exporting the map to other engines

Everything you see in the game can be saved as ordinary files: meshes (GLB or OBJ), PNG textures,
16-bit heightmaps and JSON / CSV tables. Use them in Blender, Unity, Godot or Roblox Studio.

There are two ways to export. Both run the same code and produce the same folder.

| | In the browser | Command line |
|---|---|---|
| Start | Pause menu > **Export Assets** > Open the Exporter, or open `export.html` | `node tools/export/export.mjs ...` |
| Needs | nothing (works on the published site) | Node 20+; Python with Pillow for the colour map (the project `.venv` has it) |
| Result | one ZIP download | a folder (or `--zip file.zip`) |
| Cars, landmarks, race-track kit | "All cars (GLB)", "All landmarks (GLB)", "Race track kit (GLB)" buttons, or tick the cars / landmarks layers | `--pack cars --out exports/cars`, `--pack landmarks ...`, `--pack track ...`, or add `cars,landmarks` to `--layers` (all start headless Chrome) |

Quick start:

```
node tools/export/export.mjs --preset generic --around 49.2827,-123.1207,500 --out exports/downtown
node tools/export/export.mjs --preset roblox  --around 49.2827,-123.1207,500 --out exports/downtown_roblox
```

`--around lat,lon,radius` exports a square of 2 x radius metres. Other ways to choose the region:
`--bbox minLon,minLat,maxLon,maxLat`, `--place <id>` (list them with `--list-places`), `--xz x,z,radius`
(game coordinates) and `--all` (asks for `--yes`). `--estimate` prints the expected size and stops.
All options: `node tools/export/export.mjs --help` and `tools/export/README.md`.

## What is in an export

```
manifest.json        every file and every mesh: position, bounds, size, triangle count, units
README.txt           short description of this particular export
meshes/              world geometry, a few files with many meshes each
    buildings_01.glb     one mesh per facade material and map cell
    roads_01.glb         asphalt, sidewalks + kerbs, bridge structure + piers, lane paint
    rail_01.glb          SkyTrain guideways and stations (where the line is above ground)
    props_baked_01.glb   every street light, sign, parked car ... in place
    terrain_01.glb       terrain as textured meshes (layer terrainmesh, off by default)
    water.glb            sea plane at sea level
models/              one model per type: trees.glb, props.glb, cars/<id>.glb, cars/<id>_lod1.glb
instances/           where the tree / prop models go: trees.json + .csv, props.json + .csv
terrain/             heightmap.png (16 bit) + heightmap.json, colormap.png, landclass.png, ...
textures/            facade textures as PNG, facade_atlas.png + .json
data/                roads.geojson, places.json, landmarks.json, routes.json, rail.json
roblox/              (roblox preset) IMPORT_STEPS.txt, VanSimKit.rbxmx, place_assets.luau, manifest_roblox.json
```

Layers are chosen with `--layers` (or the check boxes):
`terrain, terrainmesh, buildings, roads, rail, trees, props, water, landmarks, cars, data`.
Default: everything except `terrainmesh`, `landmarks` and `cars`.

### Coordinates and units

* Metres, **Y up**, +X east, **-Z north**, right-handed: the glTF convention, so Blender, Godot, Unity
  and Roblox importers need no axis fix. (The roblox preset is in studs, see below.)
* `--origin` decides which point becomes (0, 0, 0): `region` (centre of the exported square, default for
  Roblox), `world` (the game's own coordinates, default for generic, so separate exports line up),
  `lat,lon` or `x,z`. The manifest records the origin: `export position = (world - origin) * unitScale`.
* Every mesh is **centred on its own origin**; the node translation in the GLB puts it back in place and
  the same number is in `manifest.json > meshes[].position`. Open a GLB in any viewer and the city is
  already assembled. OBJ has no node transforms, so OBJ vertices are absolute.
* Rotations in the instance tables are `yawDeg`: compass bearing, clockwise from north. Rotate the
  model by `-yaw` about +Y. Models face -Z and stand on their origin.

### Terrain

* `terrain/heightmap.png`: 16-bit greyscale, resampled to the chosen resolution (`--mpp`, default 4 m per
  pixel, bilinear from the game's 16 m grid). `heightmap.json` has metres per pixel, min / max height,
  world bounds, lat / lon corners and the formula
  `height = minHeight + pixel / 65535 * (maxHeight - minHeight)`. Row 0 is north, column 0 is west.
* `terrain/heightmap_native_16m.png`: the game's own samples, lossless (`height = pixel * 0.05 - 200`).
  `--world-heightmap` adds the whole 65.5 km world as `world_height_16m.png` (4097 x 4097).
* `terrain/colormap.png`: the same rectangle cut from the game's base map (up to 2 m per pixel).
* `terrain/landclass.png` (class ids 0..15), `landclass_colors.png` (preview) and
  `roblox_colormap.png` (Roblox material colours). The class list is in `heightmap.json`.
* Layer `terrainmesh`: the terrain as one textured mesh per 512 m tile, for engines without a terrain system.

### Buildings, roads, paint

* Buildings use 22 small tiling facade textures (64 px in the game, written as PNG; the roblox preset
  enlarges them to 256 px). Each mesh has exactly one texture; the UVs tile across the wall. Tint and
  ambient occlusion are in the vertex colours. Glass reflections are baked into the texture.
* Roads are vertex-coloured (asphalt, concrete, sidewalk, kerb, bridge concrete, steel), no texture.
* **Lane markings are real geometry**: thin strips 2 cm above the asphalt (`road_paint_*` meshes: centre
  lines, lane dashes, edge lines, stop lines, zebra crossings). In the game they are drawn by a shader,
  which other engines cannot use. If you see flicker (z-fighting) from far away, raise them a little or
  give their material a depth offset.
* Trees: 8 low-poly models in `models/trees.glb` and a table of positions. The models are unit sized:
  scale by `(scaleX, scaleY, scaleZ)` = (crown radius, height, crown radius) in metres. Only trees that
  are stored one by one are exported (streets, parks, forest edges), not the deep forest.
* Props come twice, use one: `meshes/props_baked_*.glb` (everything in place, exact) or
  `models/props.glb` + `instances/props.*` (one model per type to instance yourself; sign faces are blank).
* Cars: 42 vehicles (the 30 player cars and 12 traffic models), LOD 0 with separate nodes `wheel_FL / FR / RL / RR` and a material named `Paint`
  (change its colour to repaint), plus `<id>_lod1.glb`. No logos or badges exist on the models.

---

## Blender

1. `File > Import > glTF 2.0`, select every file in `meshes/` (shift-click). Leave the defaults.
2. Everything appears in place in metres, Z up in Blender (the importer converts Y up for you).
3. For vertex colours on roads and props: the importer wires them up. If a mesh looks white, switch the
   viewport to *Material Preview*.
4. Terrain: either tick `terrainmesh` when exporting, or add a plane of `width x height` metres from
   `heightmap.json`, subdivide it and use a Displace modifier with `heightmap.png` (strength =
   `maxHeight - minHeight`, midlevel 0, colour space Non-Color), then move it up by `minHeight`.
5. Trees and props: import `models/trees.glb`, then place copies from `instances/trees.csv`
   (Geometry Nodes "Instance on Points" from a CSV, or a few lines of Python).

## Unity

1. Install a glTF importer package (glTFast, "Unity glTF"); Unity has no built-in GLB import.
   Or export with `--format obj`, which Unity reads directly (vertex colours need a shader that shows them).
2. Drag the export folder into `Assets/`. Drop each `meshes/*.glb` into the scene at (0, 0, 0).
   glTF importers flip the handedness for you; with OBJ, Unity mirrors X the same way, so everything
   still lines up, but **positions you read from the tables need `x = -x`** in Unity.
3. Meshes stay under 65 535 vertices each, so 16-bit index buffers work everywhere.
4. Terrain: `Terrain > Import Raw` wants RAW; convert `heightmap.png` (16-bit) to `.raw` in an image
   editor, resolution must be 2^n + 1 (export with `--mpp` chosen so the size fits, or resample).
   Terrain size = pixel count x metres per pixel, height = `maxHeight - minHeight`, y = `minHeight`.

## Godot 4

1. Copy the export folder into the project. Godot imports `.glb` as scenes; instance
   `meshes/*.glb` at the origin. Axes already match (Y up, -Z forward).
2. For collisions select the scene > Import > Meshes > *Generate Physics* (trimesh) for roads and buildings.
3. Vertex colours: enable *Vertex Color > Use as Albedo* on the imported materials if they look white.
4. Trees: a `MultiMeshInstance3D` per model fed from `instances/trees.json`
   (`Basis(Vector3.UP, deg_to_rad(-yawDeg)).scaled(Vector3(scaleX, scaleY, scaleZ))`).

---

## Roblox Studio, step by step

The `roblox` preset prepares everything Roblox is picky about:

* geometry is in **studs** (1 stud = 0.28 m, change with `--stud`), so the importer's default unit works;
* every mesh stays **under 16 000 triangles** (Roblox refuses meshes above 20 000) and under 1900 studs;
* one mesh = one material = one texture of at most 1024 px;
* each mesh is centred on its bounding box, because that is how Roblox positions a MeshPart;
* the heightmap is resampled to **4 studs per pixel**, the grid of Roblox terrain, and you get the exact
  numbers to type;
* a script puts all imported meshes in place, so you never position anything by hand.

What stays manual, honestly: Roblox has no way to import a folder silently. You click through the
importer **once per file** (about 6 files for a 1 km export, not once per mesh), every mesh and texture is
uploaded to your account and passes Roblox's **moderation** (usually minutes, sometimes longer; a mesh
that is still pending shows as empty), and very large maps hit upload and memory limits. This tool never
logs in to Roblox or uploads anything for you.

**Pick a practical size.** Every mesh is one asset. Measured on downtown, the densest part of the map:

| Region (roblox preset) | Meshes | Triangles | Files to import | Size on disk |
|---|---|---|---|---|
| 0.5 x 0.5 km (`radius 250`) | 77 | 41 806 | 5 | 3.6 MB |
| 1 x 1 km (`radius 500`) | 225 | 215 020 | 6 | 15.9 MB |
| 1.6 x 1.6 km (`radius 800`) | 477 | 529 505 | 10 | 38.2 MB |

(Measured with the final map data; "files to import" counts the `meshes/*.glb` files plus `models/trees.glb`.)

Start with 1 km. 1 to 2 km of city is a sensible Roblox place; do not try the whole region in one place.
Build bigger worlds as several places or leave out layers (`--layers terrain,buildings,roads`).

### 1. Export

Browser: preset **Roblox Studio**, radius 400 to 800 m, **Export ZIP**, unzip it.
Command line: `node tools/export/export.mjs --preset roblox --around 49.2827,-123.1207,500 --out exports/downtown`

Open `roblox/IMPORT_STEPS.txt` in the export: it repeats the steps below with **your** numbers.

### 2. Terrain (optional, recommended)

1. New place > delete the Baseplate. Open **Terrain Editor** (Home tab > Editor) > **Create** > **Import**.
2. *Heightmap*: `terrain/heightmap.png`. If Studio does not accept the 16-bit file, use
   `terrain/heightmap_8bit.png` (same picture, coarser height steps).
3. *Colormap*: `terrain/roblox_colormap.png`. Its colours are Roblox's material key colours, so grass,
   asphalt, sand, rock ... arrive as real terrain materials.
4. Type **Position** and **Size** exactly as printed in `IMPORT_STEPS.txt`, for example
   `Position 0.871, 97.429, -0.289` and `Size 2144, 52, 2144`. Size X / Z is pixels x 4 studs; Size Y is the
   height range. Press Import.
5. Sea: Terrain Editor > **Sea Level**, same position and size in X / Z, fill water up to the `Y` printed
   in the checklist (sea level of the map).

Roblox terrain is made of 4-stud blocks, so it is rougher than the road meshes: roads sit a little above
or inside it in places. That is normal; the road mesh is the driving surface.

### 3. Meshes

For **each** file listed in `IMPORT_STEPS.txt` (`meshes/*.glb`, `models/trees.glb`):

1. **File > Import 3D** (or Home > Import 3D), choose the file.
2. In the import dialog, set once and reuse:
   *Import Only As Model* on, *Upload To Roblox* on, *Add To Workspace* on, *Insert Using Scene
   Position* on, *Set Pivot To Scene Origin* **off**, *Anchored* on, *Scale Unit* **Stud**, *Merge Meshes*
   **off**; leave *World Forward* / *World Up* at the file's defaults (the files are already Y up).
3. Check the preview: the file's dimensions should be a few hundred to a few thousand studs.
4. Import and wait for the upload to finish before starting the next file.

`models/props.glb` is not needed (props are already in `meshes/props_baked_*.glb`).

### 4. Put everything in place

1. Drag `roblox/VanSimKit.rbxmx` from your file manager into **ServerStorage** in the Explorer.
2. View > **Command Bar**, paste and press Enter:

   ```lua
   require(game.ServerStorage.VanSimKit.PlaceAssets).run()
   ```

The script finds every imported MeshPart **by name**, moves it to the position stored in the manifest,
anchors it, fixes its size if the scale unit was wrong, sets collision (precise for roads and buildings,
none for lane paint, props and water), sorts everything into `Workspace.VancouverSim.Buildings / Roads /
Rail / Terrain / Props / Water / Landmarks / Cars`, and clones the tree templates (kept in
`ServerStorage.VancouverSimTemplates`) to every tree position (`Workspace.VancouverSim.Trees`). It prints what it placed and what is still missing, and it can be run again after
importing more files. Options, for example only some layers or a dry run:

```lua
require(game.ServerStorage.VanSimKit.PlaceAssets).run({ dryRun = true })
require(game.ServerStorage.VanSimKit.PlaceAssets).run({ layers = { roads = true, buildings = true } })
```

Without the kit file you can paste `roblox/place_assets.luau` into the command bar and put
`roblox/manifest_roblox.json` into a StringValue named `VanSimManifest` (below 200 000 characters).

### 5. Check and tune

* Drive on it. If cars bump on the road or hit invisible walls, the collision of a large mesh is too
  coarse: re-export with smaller cells, `--cell 150 --road-cell 100` (more meshes, better collision).
* Turn on `Workspace.StreamingEnabled` for anything above 1 km.
* Textures look blurry up close: they are small tiling textures by design; replace the 22 facade
  textures (`textures/facade_*.png`) with your own art and re-import.
* A mesh is missing after import: it is probably still in moderation. Wait, then run the script again.
* After a new export, delete the old `VanSimKit` from ServerStorage before dragging in the new one, and
  delete the old meshes (or the whole `VancouverSim` folder) before importing again: the script matches
  meshes by name and uses the first one it finds.

**Not verified in Studio.** This exporter was tested with the official glTF validator and by re-assembling
the export in a viewer, not inside Roblox Studio. The limits and dialog names come from Roblox's
documentation (links in `src/export/presets.js`). The points most likely to need a second look are the
importer's handling of the 16-bit heightmap, of textures that tile outside the 0..1 UV range, and the
quality of collision on large merged meshes.

---

## Numbers and limits

* Time: 1 km of downtown exports in about 7 s on a laptop (CLI), 17 s in the browser.
* Generic preset (GLB), 1 km downtown, default layers: 94 meshes, 215 014 triangles, 14.8 MB, 6 s
  (`terrainmesh` adds one textured mesh per 512 m tile).
* Car pack: 84 GLB files (42 cars x 2 LODs), 119 739 triangles, 4.7 MB. Landmark pack: one GLB per landmark model (70; triangle count not re-measured since the first 11).
  Race-track kit: 46 pieces (barriers, cones, signs, fences, gantry, arches, grandstand, trucks ...), 1 928 triangles,
  each GLB carries the shared 256 px atlas; span pieces (gantry, arch, bunting, banner) are 12 m wide.
* The map covers all of Greater Vancouver (about 65 x 65 km); any region inside it exports buildings, roads,
  trees and props. Beyond the edge of the data only terrain comes out.
* Underground SkyTrain sections are not exported as geometry (they are in `data/rail.json`).
* Landmark models: 70 hand-built landmarks (bridges, towers, stadiums, ...; positions of all of them are
  in `data/landmarks.json`). In a region export (layer `landmarks`, off by default) they are placed in the
  world like buildings; the pack has them in their own frame with position and yaw in `landmarks/index.json`.
* Textures in GLB files are embedded; `--no-embed` writes them only as PNG files next to the meshes.

## Licence of the exported data

The map is derived from OpenStreetMap (ODbL), Overture Maps, NRCan HRDEM and Mapzen terrain tiles.
If you publish something built from an export, credit "© OpenStreetMap contributors" and keep the
attribution line from `manifest.json`. Car and landmark models are original work of this project;
street and landmark names are used for identification only.
