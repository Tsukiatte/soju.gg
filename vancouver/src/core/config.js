// Shared constants. Must match pipeline/common.py and docs/ARCHITECTURE.md.

export const LAT0 = 49.21;
export const LON0 = -122.87;
const phi = (LAT0 * Math.PI) / 180;
export const M_LAT =
  111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi) - 0.0023 * Math.cos(6 * phi);
export const M_LON =
  111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);

export const WORLD = 65536;
export const HALF = 32768;

export const HCELL = 16; // heightmap / landclass spacing (m)
export const HN = 4096; // cells per side (samples per side = HN + 1)
export const TILE = 512;
export const BLOCK = 2048;
export const NBLOCK = 32;
export const MAP_MAX_LEVEL = 6;
export const MAP_TILE_PX = 512;

export const HEIGHT_SCALE = 0.05;
export const HEIGHT_OFFSET = -200;

export const FIXED_DT = 1 / 120;

// Region of interest (roads/buildings exist here), lon/lat and world metres.
export const ROI_LL = { w: -123.3, s: 49.0, e: -122.44, n: 49.42 };
export const ROI = {
  minX: (ROI_LL.w - LON0) * M_LON,
  maxX: (ROI_LL.e - LON0) * M_LON,
  minZ: -(ROI_LL.n - LAT0) * M_LAT,
  maxZ: -(ROI_LL.s - LAT0) * M_LAT,
};

// All data URLs are relative so the game works from any sub-path.
export const DATA_URL = './data/';

// Default spawn: W Georgia St at Burrard, downtown Vancouver, facing north-west.
export const DEFAULT_SPAWN = { lat: 49.28508, lon: -123.12075, yawDeg: 305 };

// Land classes (data/terrain/landclass.bin)
export const LC = Object.freeze({
  VOID: 0, SEA: 1, FRESH: 2, URBAN: 3, RESIDENTIAL: 4, GRASS: 5, FOREST: 6, FARM: 7,
  SAND: 8, ROCK: 9, SNOW: 10, INDUSTRIAL: 11, PITCH: 12, WETLAND: 13, AIRPORT: 14, SHRUB: 15,
});

// Drivable surface types returned by world.ground()
export const SURFACE = Object.freeze({
  ASPHALT: 0, GRASS: 1, DIRT: 2, SAND: 3, WATER: 4, SNOW: 5, CONCRETE: 6, FOREST: 7, ROCK: 8,
});

// Road classes
export const RC = Object.freeze({
  MOTORWAY: 0, TRUNK: 1, PRIMARY: 2, SECONDARY: 3, TERTIARY: 4, RESIDENTIAL: 5, SERVICE: 6,
  MOTORWAY_LINK: 7, LINK: 8,
});

// Road flag bits
export const RF = Object.freeze({
  ONEWAY: 1 << 0, BRIDGE: 1 << 1, TUNNEL: 1 << 2, LINK: 1 << 3, ROUNDABOUT: 1 << 4,
  RENDER_GLOBAL: 1 << 5, NO_TRAFFIC: 1 << 6, JUNCTION_A: 1 << 7, JUNCTION_B: 1 << 8,
  DEADEND_A: 1 << 9, DEADEND_B: 1 << 10, SIDEWALK_L: 1 << 11, SIDEWALK_R: 1 << 12,
  SIDEWALKS: (1 << 11) | (1 << 12), // mask: either side (VRDS v2). 'lit' is extra-byte bit 2: see src/world/formats/roads.js
  SIGNAL_A: 1 << 13, SIGNAL_B: 1 << 14, OVER_WATER: 1 << 15,
});

// Building kinds
export const BK = Object.freeze({
  HOUSE: 0, GARAGE: 1, APARTMENTS: 2, COMMERCIAL: 3, OFFICE: 4, INDUSTRIAL: 5, CIVIC: 6,
  PARKING: 7, ROOF: 8, GREENHOUSE: 9, OTHER: 10,
});

export const LC_TO_SURFACE = new Uint8Array([
  SURFACE.GRASS, // void
  SURFACE.WATER, // sea
  SURFACE.WATER, // fresh
  SURFACE.CONCRETE, // urban
  SURFACE.GRASS, // residential
  SURFACE.GRASS, // grass
  SURFACE.FOREST, // forest
  SURFACE.DIRT, // farm
  SURFACE.SAND, // sand
  SURFACE.ROCK, // rock
  SURFACE.SNOW, // snow
  SURFACE.CONCRETE, // industrial
  SURFACE.GRASS, // pitch
  SURFACE.GRASS, // wetland
  SURFACE.CONCRETE, // airport
  SURFACE.GRASS, // shrub
]);
