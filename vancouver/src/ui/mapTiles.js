// Basemap tile pyramid (data/map/{L}/{x}_{y}.webp, ARCHITECTURE 2.2) for canvas-2D consumers:
// one shared ImageBitmap LRU cache + a renderer used by the minimap and the map screen.
//
// Public surface:
//   getMapTiles() -> MapTiles                      shared instance
//   tiles.load() -> Promise<boolean>               fetch data/map/index.json (safe to call again)
//   tiles.ready                                    index loaded
//   tiles.version                                  bumps whenever a tile finishes loading (redraw trigger)
//   tiles.voidColor                                colour of tiles that are not in the index (open sea)
//   tiles.draw(ctx, view) -> coarsest level drawn  view = { cx, cz, ax, ay, scale, rot, w, h, radius? }
//        (cx,cz) world point shown at canvas pixel (ax,ay); scale = canvas px per metre;
//        rot = canvas rotation in rad (0 = north up); radius = visible radius in px around the anchor.
//        Returns -1 when nothing could be drawn (no index yet).
//
// While a tile is loading its nearest loaded ancestor is drawn magnified, so the map is never blank.
import { dataUrl, fetchJSONOptional, fetchImageBitmap } from '../core/loader.js';
import { HALF, WORLD, MAP_MAX_LEVEL, MAP_TILE_PX } from '../core/config.js';

const MAX_BITMAPS = 56; // 512x512 RGBA each (~1 MB)
const MAX_PARALLEL = 4;
const STALE_MS = 1200; // a queued tile nobody asked for again within this time is dropped
const KEEP_MS = 2500; // tiles used this recently are never evicted
const LEVEL_BIAS = 0.35; // prefer the coarser level until it would be magnified by more than ~1.27x
const SEAM_OVERLAP_PX = 0.75; // rotated drawing: tiles overlap by this much so no hairlines show
const DEFAULT_VOID = '#2b4a63';

class MapTiles {
  constructor() {
    this.ready = false;
    this.maxLevel = MAP_MAX_LEVEL;
    this.voidColor = DEFAULT_VOID;
    this.version = 0;
    this._levels = []; // Set<"x_y"> per level
    this._cache = new Map(); // "L/x_y" -> { bmp, state: 'queued'|'loading'|'ready'|'error', used, wanted }
    this._queue = [];
    this._active = 0;
    this._ready = 0;
    this._loading = null;
    this._src = { bmp: null, sx: 0, sy: 0, ss: 0, level: -1 };
  }

  /** Load the index (resolves false when the basemap has not been generated yet). */
  load() {
    if (!this._loading) this._loading = this._loadIndex();
    return this._loading;
  }

  async _loadIndex() {
    const idx = await fetchJSONOptional(dataUrl('map/index.json'));
    if (!idx || !idx.tiles) {
      this._loading = null; // allow another attempt later (map screen retries when opened)
      return false;
    }
    this.maxLevel = Math.min(idx.maxLevel ?? MAP_MAX_LEVEL, 12);
    if (typeof idx.voidColor === 'string') this.voidColor = idx.voidColor;
    this._levels = [];
    for (let L = 0; L <= this.maxLevel; L++) this._levels[L] = new Set(idx.tiles[L] ?? idx.tiles[String(L)] ?? []);
    this.ready = true;
    this.version++;
    this._request(0, 0, 0); // the whole-world tile is the fallback for everything
    return true;
  }

  has(L, x, y) {
    const s = this._levels[L];
    return !!s && s.has(x + '_' + y);
  }

  _request(L, x, y) {
    const key = L + '/' + x + '_' + y;
    const now = performance.now();
    let e = this._cache.get(key);
    if (e) {
      e.wanted = now;
      return e;
    }
    e = { bmp: null, state: 'queued', used: now, wanted: now, L, x, y, key };
    this._cache.set(key, e);
    this._queue.push(e);
    this._pump();
    return e;
  }

  _pump() {
    while (this._active < MAX_PARALLEL && this._queue.length) {
      const e = this._queue.pop(); // newest first: what is on screen right now
      if (performance.now() - e.wanted > STALE_MS && e.L > 0) {
        this._cache.delete(e.key);
        continue;
      }
      e.state = 'loading';
      this._active++;
      fetchImageBitmap(dataUrl(`map/${e.L}/${e.x}_${e.y}.webp`))
        .then((bmp) => {
          e.bmp = bmp;
          e.state = 'ready';
          e.used = performance.now();
          this._ready++;
          this.version++;
          this._evict();
        })
        .catch((err) => {
          e.state = 'error';
          console.warn(`[mapTiles] tile ${e.key} failed: ${err && err.message}`);
        })
        .finally(() => {
          this._active--;
          this._pump();
        });
    }
  }

  _evict() {
    if (this._ready <= MAX_BITMAPS) return;
    const now = performance.now();
    const old = [];
    for (const e of this._cache.values()) {
      if (e.state === 'ready' && e.L > 0 && now - e.used > KEEP_MS) old.push(e);
    }
    old.sort((a, b) => a.used - b.used);
    for (let i = 0; i < old.length && this._ready > MAX_BITMAPS; i++) {
      old[i].bmp.close?.();
      this._cache.delete(old[i].key);
      this._ready--;
    }
  }

  /**
   * Best available pixels for tile (L,x,y): the tile itself or a magnified part of a loaded
   * ancestor. Requests the deepest tile on the chain that exists in the index.
   * Returns the shared src record ({bmp,sx,sy,ss,level}) or null (void / nothing loaded yet).
   */
  _resolve(L, x, y) {
    const now = performance.now();
    let requested = false;
    let found = null;
    for (let l = L, tx = x, ty = y; l >= 0; l--, tx >>= 1, ty >>= 1) {
      if (!this.has(l, tx, ty)) continue;
      const e = requested ? this._cache.get(l + '/' + tx + '_' + ty) : this._request(l, tx, ty);
      requested = true;
      if (e && e.state === 'ready') {
        e.used = now;
        const k = L - l;
        const ss = MAP_TILE_PX / (1 << k);
        found = this._src;
        found.bmp = e.bmp;
        found.sx = (x - (tx << k)) * ss;
        found.sy = (y - (ty << k)) * ss;
        found.ss = ss;
        found.level = l;
        break;
      }
    }
    return found;
  }

  draw(ctx, view) {
    if (!this.ready) return -1;
    const { cx, cz, ax, ay, scale, rot, w, h } = view;
    const want = Math.log2((scale * WORLD) / MAP_TILE_PX);
    const L = Math.max(0, Math.min(this.maxLevel, Math.ceil(want - LEVEL_BIAS)));
    const n = 1 << L;
    const S = WORLD / n;
    let minX;
    let maxX;
    let minZ;
    let maxZ;
    if (rot) {
      const r = (view.radius ?? Math.hypot(Math.max(ax, w - ax), Math.max(ay, h - ay))) / scale;
      minX = cx - r;
      maxX = cx + r;
      minZ = cz - r;
      maxZ = cz + r;
    } else {
      minX = cx - ax / scale;
      maxX = cx + (w - ax) / scale;
      minZ = cz - ay / scale;
      maxZ = cz + (h - ay) / scale;
    }
    const tx0 = Math.max(0, Math.floor((minX + HALF) / S));
    const tx1 = Math.min(n - 1, Math.floor((maxX + HALF) / S));
    const ty0 = Math.max(0, Math.floor((minZ + HALF) / S));
    const ty1 = Math.min(n - 1, Math.floor((maxZ + HALF) / S));
    let coarsest = L;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    if (rot) {
      ctx.translate(ax, ay);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cz);
    }
    const o = SEAM_OVERLAP_PX / scale;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const src = this._resolve(L, tx, ty);
        if (!src) continue; // background already has the void colour
        if (src.level < coarsest) coarsest = src.level;
        const wx = -HALF + tx * S;
        const wz = -HALF + ty * S;
        if (rot) {
          ctx.drawImage(src.bmp, src.sx, src.sy, src.ss, src.ss, wx - o, wz - o, S + 2 * o, S + 2 * o);
        } else {
          // snap to whole pixels: neighbouring tiles share exact edges, no seams
          const x0 = Math.round(ax + (wx - cx) * scale);
          const y0 = Math.round(ay + (wz - cz) * scale);
          const x1 = Math.round(ax + (wx + S - cx) * scale);
          const y1 = Math.round(ay + (wz + S - cz) * scale);
          ctx.drawImage(src.bmp, src.sx, src.sy, src.ss, src.ss, x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
    ctx.restore();
    return coarsest;
  }

  /** Level that draw() aims for at this scale (for callers that overlay vector roads on coarse data). */
  levelFor(scale) {
    return Math.max(0, Math.min(this.maxLevel, Math.ceil(Math.log2((scale * WORLD) / MAP_TILE_PX) - LEVEL_BIAS)));
  }
}

let shared = null;
export function getMapTiles() {
  if (!shared) shared = new MapTiles();
  return shared;
}
