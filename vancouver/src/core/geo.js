// Projection + grid helpers. Must match pipeline/common.py.
import { LAT0, LON0, M_LAT, M_LON, HALF, BLOCK, TILE } from './config.js';

export function lonToX(lon) {
  return (lon - LON0) * M_LON;
}
export function latToZ(lat) {
  return -(lat - LAT0) * M_LAT;
}
export function xToLon(x) {
  return x / M_LON + LON0;
}
export function zToLat(z) {
  return -z / M_LAT + LAT0;
}
/** lon/lat (deg) -> {x, z} world metres (x east, z south). */
export function llToXZ(lon, lat, out = { x: 0, z: 0 }) {
  out.x = (lon - LON0) * M_LON;
  out.z = -(lat - LAT0) * M_LAT;
  return out;
}
export function xzToLL(x, z, out = { lon: 0, lat: 0 }) {
  out.lon = x / M_LON + LON0;
  out.lat = -z / M_LAT + LAT0;
  return out;
}

export const blockIndex = (v) => Math.floor((v + HALF) / BLOCK);
export const tileIndex = (v) => Math.floor((v + HALF) / TILE);
export const blockKey = (bx, bz) => bx + '_' + bz;
export const blockCenter = (b) => -HALF + b * BLOCK + BLOCK / 2;
export const blockMin = (b) => -HALF + b * BLOCK;
export const tileMin = (t) => -HALF + t * TILE;
export const tileCenter = (t) => -HALF + t * TILE + TILE / 2;

/** Compass yaw (rad, clockwise from north) -> unit forward vector components. */
export function yawForward(yaw, out = { x: 0, z: 0 }) {
  out.x = Math.sin(yaw);
  out.z = -Math.cos(yaw);
  return out;
}
/** Yaw of the direction (dx, dz). */
export function dirToYaw(dx, dz) {
  return Math.atan2(dx, -dz);
}
export const DEG = Math.PI / 180;

export function wrapAngle(a) {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach: returns the blend factor for dt. */
export const damp = (lambda, dt) => 1 - Math.exp(-lambda * dt);

/** Distance from point to axis-aligned box in the xz plane (0 if inside). */
export function distToBoxXZ(x, z, minX, minZ, maxX, maxZ) {
  const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0;
  const dz = z < minZ ? minZ - z : z > maxZ ? z - maxZ : 0;
  return Math.hypot(dx, dz);
}

/** Small deterministic hash -> [0,1). */
export function hash2(ix, iz, seed = 0) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
/** Mulberry32 PRNG. */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
