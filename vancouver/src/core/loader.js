// Data loading: gzip'd binary files, JSON, images, and a small priority queue.
import { DATA_URL } from './config.js';

export const dataUrl = (rel) => DATA_URL + rel;

/**
 * Bytes of *.bin downloads while the loading screen is up (read by src/ui/widgets/loading.js through
 * globalThis.__loadBytes). total grows as requests start (Content-Length), done as bytes arrive.
 * The loading screen sets tracking = false when it goes away; later fetches skip the counting.
 */
export const bootBytes = (globalThis.__loadBytes = globalThis.__loadBytes || { done: 0, total: 0, tracking: true });

async function readCounted(res) {
  const len = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !res.body.getReader) {
    const b = await res.arrayBuffer();
    bootBytes.done += b.byteLength;
    bootBytes.total += b.byteLength;
    return b;
  }
  bootBytes.total += len;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.byteLength;
    bootBytes.done += value.byteLength;
  }
  if (got > len) bootBytes.total += got - len; // transport-compressed or no Content-Length
  if (chunks.length === 1) return chunks[0].buffer.slice(chunks[0].byteOffset, chunks[0].byteOffset + got);
  const out = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out.buffer;
}

// Network robustness: a request that fails at the network level or with a 5xx / 408 / 429 status is retried
// (RETRY_DELAYS_MS between attempts). After the last attempt the player gets one on-screen notice (the game keeps
// running with whatever loaded); 404s are not retried (optional data is allowed to be missing).
const RETRY_DELAYS_MS = [600, 1800, 4000];
const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504]);
let noticeShown = false;

function showNetworkNotice(url) {
  console.error(`[loader] giving up on ${url} after ${RETRY_DELAYS_MS.length + 1} attempts`);
  if (noticeShown || typeof document === 'undefined' || !document.body) return;
  noticeShown = true;
  const el = document.createElement('div');
  el.className = 'net-notice';
  el.setAttribute('role', 'alert');
  el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:9999;max-width:min(560px,90vw);' +
    'padding:10px 16px;background:#0b1430ee;border:2px solid #ffc83a;color:#fff;font:600 15px/1.35 system-ui,sans-serif;' +
    'text-align:center;cursor:pointer';
  el.textContent = 'Part of the city could not be downloaded (network problem). Some areas may stay empty. ' +
    'Check your connection and reload the page. Click to dismiss.';
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
}

/** fetch() with retries on network errors and transient HTTP statuses (see RETRY_DELAYS_MS). */
export async function fetchRetry(url, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= RETRY_DELAYS_MS.length;
    try {
      const res = await fetch(url, init);
      if (res.ok || !RETRY_STATUS.has(res.status) || last) {
        if (!res.ok && last && RETRY_STATUS.has(res.status)) showNetworkNotice(url);
        return res;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      if (last) {
        showNetworkNotice(url);
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    if (init.signal && init.signal.aborted) throw new DOMException('aborted', 'AbortError');
  }
}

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
  const res = await fetchRetry(url, { signal: opts.signal });
  if (!res.ok) throw new Error(`fetchBin ${url}: HTTP ${res.status}`);
  const raw = bootBytes.tracking ? await readCounted(res) : await res.arrayBuffer();
  const u8 = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  if (u8.length === 2 && u8[0] === 0x1f && u8[1] === 0x8b) return gunzip(raw);
  return raw;
}

export async function fetchJSON(url, opts = {}) {
  const res = await fetchRetry(url, { signal: opts.signal });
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
  const res = await fetchRetry(url, { signal: opts.signal });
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
