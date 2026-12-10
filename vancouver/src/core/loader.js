// Data loading: gzip'd binary files, JSON, images, and a small priority queue.
import { DATA_URL } from './config.js';

export const dataUrl = (rel) => DATA_URL + rel;

async function gunzip(buf) {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

/**
 * Fetch a *.bin file (gzip stream on disk) and return the decompressed ArrayBuffer.
 * Robust to servers that already decoded it (checks the gzip magic).
 */
export async function fetchBin(url, opts = {}) {
  const res = await fetch(url, { signal: opts.signal });
  if (!res.ok) throw new Error(`fetchBin ${url}: HTTP ${res.status}`);
  const raw = await res.arrayBuffer();
  const u8 = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  if (u8.length === 2 && u8[0] === 0x1f && u8[1] === 0x8b) return gunzip(raw);
  return raw;
}

export async function fetchJSON(url, opts = {}) {
  const res = await fetch(url, { signal: opts.signal });
  if (!res.ok) throw new Error(`fetchJSON ${url}: HTTP ${res.status}`);
  return res.json();
}

/** Fetch JSON, returning `fallback` instead of throwing when the file is missing. */
export async function fetchJSONOptional(url, fallback = null) {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

/** Decode an image off the main thread. Returns an ImageBitmap (top row first). */
export async function fetchImageBitmap(url, opts = {}) {
  const res = await fetch(url, { signal: opts.signal });
  if (!res.ok) throw new Error(`fetchImageBitmap ${url}: HTTP ${res.status}`);
  const blob = await res.blob();
  return createImageBitmap(blob, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    imageOrientation: opts.flipY ? 'flipY' : 'none',
  });
}

/**
 * Concurrency-limited task queue with dynamic priorities.
 *   const q = new TaskQueue(4);
 *   const p = q.add(() => fetchBin(url), () => distanceToCamera);   // lower = sooner
 * A task whose `alive()` callback returns false when it reaches the front is dropped
 * (its promise rejects with an Error whose .cancelled === true).
 */
export class TaskQueue {
  constructor(concurrency = 4) {
    this.concurrency = concurrency;
    this.active = 0;
    this.pending = [];
  }
  get size() {
    return this.pending.length + this.active;
  }
  add(run, priority = 0, alive = null) {
    return new Promise((resolve, reject) => {
      this.pending.push({ run, priority, alive, resolve, reject });
      this._pump();
    });
  }
  _pump() {
    while (this.active < this.concurrency && this.pending.length) {
      // pick the lowest priority value (priorities may be functions evaluated now)
      let best = 0;
      let bestP = Infinity;
      for (let i = 0; i < this.pending.length; i++) {
        const t = this.pending[i];
        const p = typeof t.priority === 'function' ? t.priority() : t.priority;
        if (p < bestP) {
          bestP = p;
          best = i;
        }
      }
      const task = this.pending.splice(best, 1)[0];
      if (task.alive && !task.alive()) {
        const e = new Error('cancelled');
        e.cancelled = true;
        task.reject(e);
        continue;
      }
      this.active++;
      Promise.resolve()
        .then(task.run)
        .then(task.resolve, task.reject)
        .finally(() => {
          this.active--;
          this._pump();
        });
    }
  }
}

/** Shared queues: network (fetch) and cpu (main-thread build steps spread over frames). */
export const netQueue = new TaskQueue(6);
