# RAINCITY — credits and data sources

RAINCITY is an original, non-commercial fan project: a low-poly, PlayStation 2 era styled driving game set in
Greater Vancouver. It is not affiliated with any city, transit agency, car maker or game publisher. Car and place
names are used descriptively; no logos are reproduced.

## Map data

* **Roads, places, rail, land use** — © OpenStreetMap contributors, Open Database License (ODbL) 1.0.
  https://www.openstreetmap.org/copyright
* **Building footprints and heights, land use** — Overture Maps Foundation, release 2026-11-18.0
  (buildings theme: ODbL, includes OpenStreetMap and other open sources). https://overturemaps.org
* **Terrain and building / tree heights** — Natural Resources Canada, High Resolution Digital Elevation Model
  (HRDEM, LiDAR-derived DTM and DSM). Contains information licensed under the Open Government Licence – Canada.
  https://open.canada.ca/en/open-government-licence-canada
* **Outer-area terrain** — Mapzen / AWS Terrain Tiles ("terrarium"), built from open elevation data sets
  (see https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

All geometry in the game (terrain mesh, road ribbons, buildings, trees, map imagery) is generated from those
sources by the scripts in this project. The generated map data in `data/` is a derived database of OpenStreetMap
and Overture data and is offered under the ODbL.

## Software

* **three.js** r187 — MIT licence. https://threejs.org
* **Trystero** (peer-to-peer rooms over WebRTC) — MIT licence. https://github.com/dmotz/trystero
* **earcut** (polygon triangulation) — ISC licence. https://github.com/mapbox/earcut

## Fonts

* **Barlow Condensed**, **Barlow Semi Condensed** — Jeremy Tribby, SIL Open Font License 1.1.
* **Orbitron** — Matt McInerney, SIL Open Font License 1.1.

## Sound and music

Every sound effect, loop and music track is listed with its author, licence and source in
[`assets/audio/CREDITS.md`](assets/audio/CREDITS.md). Music: Kevin MacLeod (incompetech.com), licensed under
Creative Commons: By Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/). Recordings: Wikimedia Commons
contributors under the licences listed per file. Interface and arcade cues: rendered locally with
earshot (https://github.com/Leonxlnx/earshot, MIT).

## Landmarks, cars, props

All 3D models (landmarks, cars, street furniture, trees) are original low-poly models written for this project.
