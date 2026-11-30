/* The real ringfall engine (Python + numpy) running in a worker on Pyodide, so the page stays smooth. */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
let py = null;
let bridge = null;

async function boot(ver) {
  importScripts(PYODIDE + 'pyodide.js');
  py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage('numpy');
  for (const [url, name] of [['engine/sim.py', 'sim.py'], ['engine/song.py', 'song.py'], ['bridge.py', 'bridge.py']]) {
    const res = await fetch(url + '?v=' + ver);
    if (!res.ok) throw new Error('could not load ' + url);
    py.FS.writeFile('/home/pyodide/' + name, await res.text());
  }
  bridge = py.pyimport('bridge');
}

self.onmessage = async (ev) => {
  const { id, cmd, song, params, ver } = ev.data;
  try {
    if (cmd === 'boot') {
      await boot(ver);
      self.postMessage({ id, ok: true });
    } else if (cmd === 'auto') {
      self.postMessage({ id, ok: true, plan: JSON.parse(bridge.auto_plan(song, params)) });
    } else if (cmd === 'run') {
      const t0 = performance.now();
      const res = bridge.run(song, params);
      const out = { info: JSON.parse(res.get('info')) };
      const moved = [];
      for (const key of ['x', 'y', 'k', 'phi', 'glow', 'out', 'centre', 'hL', 'hR', 'parts', 'impacts', 'bounce_t', 'shot']) {
        const proxy = res.get(key);
        const arr = proxy.toJs();
        proxy.destroy();
        out[key] = new Float32Array(arr);            // a copy the page can own
        moved.push(out[key].buffer);
      }
      res.destroy();
      out.info.sim_ms = Math.round(performance.now() - t0);
      self.postMessage({ id, ok: true, result: out }, moved);
    }
  } catch (err) {
    const text = String(err && err.message ? err.message : err);
    const lines = text.trim().split('\n');
    self.postMessage({ id, ok: false, error: lines[lines.length - 1].slice(0, 300) });
  }
};
