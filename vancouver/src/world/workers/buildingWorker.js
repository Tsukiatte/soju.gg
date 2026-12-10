// Building worker: decodes VBLD sections and meshes one tile / block / tower group per job.
// Module worker, dependency-free (relative imports only; import maps do not apply here).
//
// Protocol (two phases, because base elevations come from the terrain on the main thread):
//   -> { type:'materials', table }                      optional, before the first job: parsed
//        data/bld/materials.json (VBLD v2 palettes); without it every building gets the legacy look
//   -> { type:'stations', xz:[x,z,...], pad, maxHeight }   optional, before the first job: world positions of
//        above-ground transit stations; a footprint that contains one (or whose outline comes within `pad`
//        metres of one) and is no taller than `maxHeight` is dropped: the transit system draws the station
//   -> { type:'clear', regions:[{ minX, minZ, maxX, maxZ, poly:[x,z,...] | null, cx, cz, r }] }   optional, before
//        the first job: landmark "clear" regions (world metres, data/landmarks.json). A building whose outer-ring
//        centroid lies inside one (polygon, or circle when poly is null) is dropped at decode, so it never reaches
//        the base sampling, the mesh (near / far / towers), the collider segments or the shadows
//   -> { type:'decode', id, cls, originX, originZ, sections:[{ buf, offset, count, cx, cz, version }] }
//        buf = ArrayBuffer holding the section's building records starting at `offset`;
//        (cx, cz) = world centre of the section's block; version = VBLD version of the file (1 or 2).
//   <- { type:'footprints', id, xz: Float32Array (world x,z of sampled outer-ring vertices),
//        counts: Uint16Array (vertices per building) }
//   -> { type:'mesh', id, bases: Float32Array (ground elevation per building) }
//   <- { type:'mesh', id, position, uv, nrm, color, style, glass, index, vertexCount, triangles, bounds, segs,
//        buildings, failed, ms }                       typed arrays are transferred
//   -> { type:'cancel', id }                            drop a job waiting for its bases
//   <- { type:'error', id, message }
import { decodeSection } from '../formats/buildings.js';
import { buildGroup } from '../mesh/buildingMesh.js';

const MAX_BASE_SAMPLES = 48; // outer-ring vertices sampled per building for the base elevation
const jobs = new Map();
let materials = null;
let stations = null; // { xz, pad, maxHeight }
let clears = null; // [{ minX, minZ, maxX, maxZ, poly, cx, cz, r }] world metres

/** True when the building's outer-ring centroid (world) lies inside a landmark clear region. */
function cleared(b, originX, originZ) {
  if (!b.rings.length) return false;
  const ring = b.rings[0];
  const n = ring.length >> 1;
  if (n < 3) return false;
  let a2 = 0, sx = 0, sz = 0, mx = 0, mz = 0;
  for (let k = 0, j = n - 1; k < n; j = k++) {
    const x0 = ring[j * 2], z0 = ring[j * 2 + 1], x1 = ring[k * 2], z1 = ring[k * 2 + 1];
    const c = x0 * z1 - x1 * z0;
    a2 += c;
    sx += (x0 + x1) * c;
    sz += (z0 + z1) * c;
    mx += x1;
    mz += z1;
  }
  let px, pz;
  if (Math.abs(a2) > 1e-6) { px = sx / (3 * a2); pz = sz / (3 * a2); } else { px = mx / n; pz = mz / n; }
  px += originX;
  pz += originZ;
  for (let i = 0; i < clears.length; i++) {
    const c = clears[i];
    if (px < c.minX || px > c.maxX || pz < c.minZ || pz > c.maxZ) continue;
    if (!c.poly) {
      const dx = px - c.cx, dz = pz - c.cz;
      if (dx * dx + dz * dz <= c.r * c.r) return true;
      continue;
    }
    const p = c.poly;
    const m = p.length >> 1;
    let inside = false;
    for (let a = 0, e = m - 1; a < m; e = a++) {
      const ax = p[e * 2], az = p[e * 2 + 1], bx = p[a * 2], bz = p[a * 2 + 1];
      if ((az > pz) !== (bz > pz) && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

/** True when the building is a station hall / platform roof that the transit system models itself. */
function overStation(b, originX, originZ) {
  if (b.height > stations.maxHeight || !b.rings.length) return false;
  const ring = b.rings[0];
  const n = ring.length >> 1;
  if (n < 3) return false;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let k = 0; k < n; k++) {
    const x = ring[k * 2], z = ring[k * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const xz = stations.xz;
  const pad = stations.pad;
  for (let i = 0; i < xz.length; i += 2) {
    const px = xz[i] - originX, pz = xz[i + 1] - originZ; // ring coordinates are local to the group origin
    if (px < minX - pad || px > maxX + pad || pz < minZ - pad || pz > maxZ + pad) continue;
    let inside = false;
    let best = Infinity;
    for (let a = 0, c = n - 1; a < n; c = a++) {
      const ax = ring[c * 2], az = ring[c * 2 + 1], bx = ring[a * 2], bz = ring[a * 2 + 1];
      if ((az > pz) !== (bz > pz) && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) inside = !inside;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - px, ez = az + dz * t - pz;
      const d2 = ex * ex + ez * ez;
      if (d2 < best) best = d2;
    }
    if (inside || best < pad * pad) return true;
  }
  return false;
}

function decode(m) {
  const t0 = performance.now();
  const buildings = [];
  for (let si = 0; si < m.sections.length; si++) {
    const s = m.sections[si];
    const list = decodeSection(s.buf, s.offset, s.count, s.cx - m.originX, s.cz - m.originZ, s.version || 1);
    for (let i = 0; i < list.length; i++) {
      if (stations && overStation(list[i], m.originX, m.originZ)) continue;
      if (clears && cleared(list[i], m.originX, m.originZ)) continue;
      if (list[i].group) list[i].group += si * 65536; // part group ids are only unique inside a section
      buildings.push(list[i]);
    }
  }
  const counts = new Uint16Array(buildings.length);
  let total = 0;
  for (let i = 0; i < buildings.length; i++) {
    const n = buildings[i].rings.length ? buildings[i].rings[0].length >> 1 : 0;
    counts[i] = Math.min(n, MAX_BASE_SAMPLES);
    total += counts[i];
  }
  const xz = new Float32Array(total * 2);
  let o = 0;
  for (let i = 0; i < buildings.length; i++) {
    if (!counts[i]) continue;
    const ring = buildings[i].rings[0];
    const n = ring.length >> 1;
    const step = n / counts[i];
    for (let k = 0; k < counts[i]; k++) {
      const v = Math.min(n - 1, Math.floor(k * step));
      xz[o++] = ring[v * 2] + m.originX;
      xz[o++] = ring[v * 2 + 1] + m.originZ;
    }
  }
  jobs.set(m.id, { buildings, cls: m.cls, originX: m.originX, originZ: m.originZ, ms: performance.now() - t0 });
  self.postMessage({ type: 'footprints', id: m.id, xz, counts }, [xz.buffer, counts.buffer]);
}

function mesh(m) {
  const job = jobs.get(m.id);
  if (!job) return;
  jobs.delete(m.id);
  const t0 = performance.now();
  const r = buildGroup(job.buildings, m.bases, { cls: job.cls, originX: job.originX, originZ: job.originZ, materials });
  r.type = 'mesh';
  r.id = m.id;
  r.buildings = job.buildings.length;
  r.ms = job.ms + performance.now() - t0;
  self.postMessage(r, [r.position.buffer, r.uv.buffer, r.nrm.buffer, r.color.buffer, r.style.buffer, r.glass.buffer, r.index.buffer, r.segs.buffer]);
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'decode') decode(m);
    else if (m.type === 'mesh') mesh(m);
    else if (m.type === 'cancel') jobs.delete(m.id);
    else if (m.type === 'materials') materials = m.table || null;
    else if (m.type === 'clear') clears = m.regions && m.regions.length ? m.regions : null;
    else if (m.type === 'stations') stations = m.xz && m.xz.length ? { xz: m.xz, pad: m.pad, maxHeight: m.maxHeight } : null;
  } catch (err) {
    jobs.delete(m.id);
    self.postMessage({ type: 'error', id: m.id, message: String((err && err.stack) || err) });
  }
};
