# tools/export

Command-line asset exporter. User guide: `EXPORT.md` in the project root. File formats of the output and
the engine API: `docs/contracts/export.md`.

```
node tools/export/export.mjs --preset roblox --around 49.2827,-123.1207,800 --out exports/downtown
```

## Options

| Option | Meaning |
|---|---|
| `--around lat,lon,radiusM` | square of 2 x radius metres around a point |
| `--bbox minLon,minLat,maxLon,maxLat` | rectangle in degrees |
| `--xz x,z,radiusM` | square around a point in game coordinates |
| `--place <id>` `[--radius 800]` | around a place of `data/places.json` (`--list-places` prints them) |
| `--all` | everything inside the region of interest; prints the size and needs `--yes` (so does any region above 30 km2) |
| `--layers a,b,c` | `terrain, terrainmesh, buildings, roads, rail, trees, props, water, landmarks, cars, data`; default: all but `terrainmesh, landmarks, cars` |
| `--preset generic\|roblox` | generic: metres, meshes up to 65 535 vertices, textures embedded. roblox: studs, meshes up to 16 000 triangles, one material per mesh, textures at most 1024 px and also as PNG files, placement kit |
| `--format glb\|obj` | GLB (default) or OBJ + MTL |
| `--origin region\|world\|lat,lon\|x,z` | which point becomes (0, 0, 0); default `world` (generic), `region` (roblox) |
| `--stud 0.28` | roblox: metres per stud |
| `--mpp 2` | heightmap metres per pixel (generic default 4; roblox is fixed to 4 studs per pixel) |
| `--color-mpp 1` | colour map metres per pixel (default min(mpp, 2)) |
| `--cell 400` `--road-cell 200` | size of the cells that world geometry is merged into (smaller: more meshes, better Roblox collision) |
| `--meshes-per-file N` | meshes per GLB file (roblox default 120) |
| `--no-embed` | textures only as PNG files next to the GLB, not embedded |
| `--world-heightmap` | also write the whole world heightmap (4097 x 4097, 16 m) |
| `--zip file.zip` | write one ZIP instead of a folder |
| `--estimate` | print the expected size and stop |
| `--browser` | run the export inside headless Chrome (automatic when `cars` or `landmarks` are requested) |
| `--pack cars\|landmarks\|track` | the model packs of export.html: every car (LOD 0 + LOD 1), every landmark, or every race-track piece (barriers, cones, gantry ...) as one GLB each, in metres, model frame, with `index.json`; needs `--out` or `--zip`, uses headless Chrome |

Exit codes: 0 ok, 1 usage error or failure, 2 confirmation needed (`--yes`).

Writing into a folder that already holds an export replaces it: the files listed in the old
`manifest.json` are removed first, nothing else is touched.

## Requirements

* Node 20+ (uses `CompressionStream`); no npm packages for the normal path.
* Colour maps need a WebP decoder: Python with Pillow. The project `.venv` is used when present, else
  `python` on the PATH, or set `VANSIM_PYTHON`. Without it everything else still exports and a warning
  is printed (the browser exporter has no such requirement).
* `cars` / `landmarks` / `--browser` / `--pack` use `tools/shot.mjs` (puppeteer-core + the installed Chrome) to run
  `export.html?auto=export` and pull the ZIP out of the page with `browser_pull.mjs`.

## Files

| File | Purpose |
|---|---|
| `export.mjs` | the CLI |
| `browser_pull.mjs` | `tools/shot.mjs` script: copies the ZIP built by `export.html` out of headless Chrome |
| `viewer.html` | minimal three.js viewer of an export folder (`?dir=../../exports/downtown`), used for the visual check |
| `roblox/place_assets.luau` | Roblox Studio script that places imported meshes from the manifest (also embedded in every export as `roblox/VanSimKit.rbxmx`) |

## Checks

```
node tools/test_export.mjs [--validator <dir with node_modules/gltf-validator>] [--radius 250] [--keep]
node tools/shot.mjs --path "/tools/export/viewer.html?dir=../../work/export_test/gate_roblox" --out shots/export_view.png
```

`test_export.mjs` runs the writers on synthetic data, then real exports into `work/export_test/` and
verifies them (see the header of the script). The official Khronos validator is optional: install it
anywhere outside the project (`npm i gltf-validator` in a scratch folder) and pass the folder.
