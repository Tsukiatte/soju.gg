// Road worker (module worker, dependency-free): decodes a road file and builds its render chunks and
// physics grid off the main thread.
//
//   in : { id, buf: ArrayBuffer (decompressed file, transferred) }
//   out: { id, ok: true, global, bx, bz, chunks: [Chunk], grid | null, buf (transferred back so the
//          main thread can create its Edge objects incrementally), edgeCount, triangles, ms,
//          hidden: Uint8Array | null (hiddenEdges(): edges of the file that are neither drawn nor in the grid) }
//        { id, ok: false, error }
// The worker remembers the piers of bridges.bin (send that file first) so block files do not draw
// the same piers a second time.
import { decodeRoads } from '../formats/roads.js';
import { buildRoadMeshes, buildRoadGrid, hiddenEdges } from '../mesh/roadMesh.js';

const globalPiers = new Set();

self.onmessage = (ev) => {
  const { id, buf } = ev.data;
  try {
    const t0 = performance.now();
    const data = decodeRoads(buf);
    const hidden = hiddenEdges(data);
    const mesh = buildRoadMeshes(data, data.global ? { pierKeysOut: globalPiers, hidden } : { skipPierKeys: globalPiers, hidden });
    const grid = data.global ? null : buildRoadGrid(data.edges, 32, hidden);
    const transfer = [buf];
    for (const c of mesh.chunks) transfer.push(c.position.buffer, c.us.buffer, c.edgeA.buffer, c.edgeB.buffer, c.normal.buffer, c.index.buffer);
    if (grid) transfer.push(grid.cellStart.buffer, grid.items.buffer, grid.segEdge.buffer, grid.segPt.buffer);
    self.postMessage({
      id, ok: true, global: data.global, bx: data.bx, bz: data.bz, chunks: mesh.chunks, grid, buf,
      edgeCount: data.edges.length, triangles: mesh.triangles, ms: performance.now() - t0, hidden,
    }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.stack) || err) });
  }
};
