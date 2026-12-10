// Module worker: runs the pure track layout off the main thread (no three, no DOM).
// in:  { id, route, opts }      out: { id, layout } | { id, error }
import { layoutTrack } from './trackLayout.js';

self.onmessage = (e) => {
  const { id, route, opts } = e.data;
  try {
    const layout = layoutTrack(route, opts || {});
    layout.path = null; // holds closures: rebuilt on the main thread with buildPath()
    self.postMessage({ id, layout });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
