// Region selection + coordinate helpers of the exporter. Pure ES module (browser + Node).
//
// A Region is { minX, minZ, maxX, maxZ } in game world metres (+X east, +Z south, see
// docs/ARCHITECTURE.md 1). Public surface:
//   regionFromBBox(minLon, minLat, maxLon, maxLat)   regionAround(lat, lon, radiusM)
//   regionAroundXZ(x, z, radiusM)                     regionAll() (the region of interest)
//   regionFromPlace(places, id, radiusM = 800)       -> Region | null
//   parseRegion({ bbox, around, place, all, xz }, places) -> Region      (strings as typed on the CLI)
//   regionInfo(region) -> { widthM, heightM, areaKm2, center: {x, z, lat, lon}, corners: {nw, ne, sw, se} }
//   parseOrigin(text, region, mode) -> { x, y, z }    'lat,lon' | 'x,z' | undefined (mode 'world' | 'region')
//   snapRegion(region, step)                          grow outwards to multiples of `step` metres
//   inRegion(region, x, z), boxTouches(region, minX, minZ, maxX, maxZ)
//   blocksIn(region) -> [{ bx, bz, key }]             2048 m data blocks touching the region
//   ESTIMATE, estimateExport(region, layers, preset) -> { triangles, bytes, meshes, note }
import { ROI, HALF, BLOCK, NBLOCK } from '../core/config.js';
import { lonToX, latToZ, xToLon, zToLat } from '../core/geo.js';

const norm = (minX, minZ, maxX, maxZ) => ({
  minX: Math.max(-HALF, Math.min(minX, maxX)), minZ: Math.max(-HALF, Math.min(minZ, maxZ)),
  maxX: Math.min(HALF, Math.max(minX, maxX)), maxZ: Math.min(HALF, Math.max(minZ, maxZ)),
});

export const regionFromBBox = (minLon, minLat, maxLon, maxLat) => norm(lonToX(minLon), latToZ(maxLat), lonToX(maxLon), latToZ(minLat));
export const regionAroundXZ = (x, z, r) => norm(x - r, z - r, x + r, z + r);
export const regionAround = (lat, lon, r) => regionAroundXZ(lonToX(lon), latToZ(lat), r);
export const regionAll = () => norm(ROI.minX, ROI.minZ, ROI.maxX, ROI.maxZ);

export function regionFromPlace(places, id, radius = 800) {
  const key = String(id).toLowerCase();
  const p = (places || []).find((q) => q.id === id) || (places || []).find((q) => String(q.id).toLowerCase() === key || String(q.name).toLowerCase() === key);
  return p ? regionAroundXZ(p.x, p.z, radius) : null;
}

const nums = (text, n, what) => {
  const v = String(text).split(',').map((s) => Number(s.trim()));
  if (v.length !== n || v.some((x) => !Number.isFinite(x))) throw new Error(`${what}: expected ${n} comma-separated numbers, got "${text}"`);
  return v;
};

export function parseRegion(sel, places) {
  if (sel.bbox) return regionFromBBox(...nums(sel.bbox, 4, '--bbox minLon,minLat,maxLon,maxLat'));
  if (sel.around) {
    const [lat, lon, r] = nums(sel.around, 3, '--around lat,lon,radiusMetres');
    return regionAround(lat, lon, r);
  }
  if (sel.xz) {
    const [x, z, r] = nums(sel.xz, 3, '--xz x,z,radiusMetres');
    return regionAroundXZ(x, z, r);
  }
  if (sel.place) {
    const r = regionFromPlace(places, sel.place, Number(sel.radius) || 800);
    if (!r) throw new Error(`--place: no place with id or name "${sel.place}" in data/places.json`);
    return r;
  }
  if (sel.all) return regionAll();
  throw new Error('no region: use --bbox, --around, --place or --all');
}

export function regionInfo(r) {
  const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2;
  const ll = (x, z) => ({ lat: +zToLat(z).toFixed(6), lon: +xToLon(x).toFixed(6) });
  return {
    widthM: r.maxX - r.minX, heightM: r.maxZ - r.minZ,
    areaKm2: ((r.maxX - r.minX) * (r.maxZ - r.minZ)) / 1e6,
    center: { x: cx, z: cz, ...ll(cx, cz) },
    corners: { nw: ll(r.minX, r.minZ), ne: ll(r.maxX, r.minZ), sw: ll(r.minX, r.maxZ), se: ll(r.maxX, r.maxZ) },
  };
}

export function parseOrigin(text, region, mode = 'world') {
  if (text !== undefined && text !== null && text !== '') {
    const [a, b] = nums(text, 2, '--origin lat,lon | x,z');
    // latitudes of the map are 48.9..49.5: anything in that band with a longitude near -123 is lat,lon
    if (a > 40 && a < 60 && b < -100) return { x: lonToX(b), y: 0, z: latToZ(a) };
    return { x: a, y: 0, z: b };
  }
  if (mode === 'region') return { x: Math.round((region.minX + region.maxX) / 2), y: 0, z: Math.round((region.minZ + region.maxZ) / 2) };
  return { x: 0, y: 0, z: 0 };
}

export function snapRegion(r, step) {
  return norm(Math.floor(r.minX / step) * step, Math.floor(r.minZ / step) * step, Math.ceil(r.maxX / step) * step, Math.ceil(r.maxZ / step) * step);
}

export const inRegion = (r, x, z) => x >= r.minX && x < r.maxX && z >= r.minZ && z < r.maxZ;
export const boxTouches = (r, minX, minZ, maxX, maxZ) => maxX >= r.minX && minX <= r.maxX && maxZ >= r.minZ && minZ <= r.maxZ;

export function blocksIn(r) {
  const b0x = Math.max(0, Math.floor((r.minX + HALF) / BLOCK)), b1x = Math.min(NBLOCK - 1, Math.floor((r.maxX + HALF - 1e-6) / BLOCK));
  const b0z = Math.max(0, Math.floor((r.minZ + HALF) / BLOCK)), b1z = Math.min(NBLOCK - 1, Math.floor((r.maxZ + HALF - 1e-6) / BLOCK));
  const out = [];
  for (let bz = b0z; bz <= b1z; bz++) for (let bx = b0x; bx <= b1x; bx++) out.push({ bx, bz, key: bx + '_' + bz });
  return out;
}

// Rough densities for the size estimate shown before an export (measured on downtown Vancouver, the
// densest part of the map, so the estimate is an upper bound elsewhere): per square kilometre.
const MESHES_PER_KM2_ROBLOX = 225;
const MESHES_PER_KM2_GENERIC = 100;
export const ESTIMATE = Object.freeze({
  buildings: { triangles: 68500, bytes: 4.4e6 },
  roads: { triangles: 41000, bytes: 2.7e6 },
  rail: { triangles: 9000, bytes: 0.35e6 },
  trees: { triangles: 500, bytes: 0.2e6 },
  props: { triangles: 114000, bytes: 7.6e6 },
  terrainmesh: { triangles: 7813, bytes: 0.75e6 },
  terrain: { triangles: 0, bytes: 1.1e6 },
  water: { triangles: 8, bytes: 2000 },
  data: { triangles: 0, bytes: 0.35e6 },
  landmarks: { triangles: 0, bytes: 0 },
  cars: { triangles: 0, bytes: 0 },
});

export function estimateExport(region, layers, preset) {
  const km2 = regionInfo(region).areaKm2;
  let triangles = 0, bytes = 0;
  for (const l of layers) {
    const e = ESTIMATE[l];
    if (!e) continue;
    triangles += e.triangles * km2;
    bytes += e.bytes * km2;
  }
  if (layers.includes('cars')) bytes += 6e6;
  if (layers.includes('landmarks')) bytes += 4e6;
  // one mesh per material and cell: about 225 per km2 with the roblox preset, 100 with the generic one (measured)
  const meshes = Math.ceil(km2 * (preset?.name === 'roblox' ? MESHES_PER_KM2_ROBLOX : MESHES_PER_KM2_GENERIC) * Math.min(1, triangles / 220000 / Math.max(km2, 1e-6)));
  return { triangles: Math.round(triangles), bytes: Math.round(bytes), meshes, km2 };
}
