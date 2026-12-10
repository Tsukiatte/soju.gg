// Car thumbnails: each car is rendered once (per colour) through the game's renderer into a small
// off-screen target with studio lighting, read back and cached in memory as a PNG data URL.
//
//   const thumbs = createThumbnails(game, { buildCar, getCar, studio })
//   thumbs.get(carId, colorHex?) -> Promise<string>   data URL (THUMB_W x THUMB_H, transparent background)
//   thumbs.peek(carId, colorHex?) -> string | null    cached URL without queueing
//   thumbs.update(busy)   render at most one queued thumbnail (call once per frame, before the scene is drawn)
//   thumbs.stats()  thumbs.dispose()
//
// A thumbnail costs one LOD-1 car build, one tiny render and one synchronous read-back (a few ms), so
// outside the (paused) garage only one is produced every few frames.
import * as THREE from 'three';
import { toCss, defaultColor, likeSample } from './catalog.js';
import { THUMB_LOOK } from './studio.js';

export const THUMB_W = 192;
export const THUMB_H = 108;
const SUPERSAMPLE = 2; // rendered larger and scaled down for smooth edges
const FOV = 24;
const VIEW_YAW = 0.62; // radians off the nose: front three-quarter view
const VIEW_PITCH = 0.2;
const FILL = 0.86; // share of the frame width the car may use
const IDLE_FRAME_GAP = 4; // frames between thumbnails while the game is running

export function createThumbnails(game, deps) {
  const { studio } = deps;
  const cache = new Map(); // key -> data URL
  const jobs = new Map(); // key -> {carId, color, promise, resolve}
  const queue = [];
  let rt = null;
  let scene = null;
  let camera = null;
  let pixels = null;
  let big = null;
  let small = null;
  let wait = 0;
  let rendered = 0;
  const failed = new Set();
  const savedClear = new THREE.Color();

  const key = (carId, color) => carId + '|' + toCss(color);
  function resolveColor(carId, color) {
    const spec = deps.getCar(carId);
    return color ?? (spec ? defaultColor(spec) : 0x808080);
  }

  function ensure() {
    if (rt) return;
    const w = THUMB_W * SUPERSAMPLE;
    const h = THUMB_H * SUPERSAMPLE;
    rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      depthBuffer: true, stencilBuffer: false,
    });
    rt.texture.colorSpace = THREE.SRGBColorSpace; // the GPU encodes on write: read-back bytes are sRGB
    scene = new THREE.Scene();
    // for cars built from stock three materials; custom car shaders read the shared uniforms instead
    const sun = new THREE.DirectionalLight(new THREE.Color(...THUMB_LOOK.sunColor), Math.PI);
    sun.position.set(...THUMB_LOOK.sunDir).multiplyScalar(100);
    scene.add(sun, new THREE.HemisphereLight(new THREE.Color(...THUMB_LOOK.skyAmbient), new THREE.Color(...THUMB_LOOK.groundAmbient), Math.PI));
    camera = new THREE.PerspectiveCamera(FOV, THUMB_W / THUMB_H, 0.5, 80);
    pixels = new Uint8Array(w * h * 4);
    big = document.createElement('canvas');
    big.width = w;
    big.height = h;
    small = document.createElement('canvas');
    small.width = THUMB_W;
    small.height = THUMB_H;
  }

  function render(job) {
    const spec = deps.getCar(job.carId);
    if (!spec) return '';
    ensure();
    let car;
    try {
      car = deps.buildCar(spec, likeSample(job.color, defaultColor(spec)), { lod: 1, scale: 1 });
    } catch (err) {
      if (!failed.has(spec.id)) console.error(`[garage] thumbnail: buildCar failed for "${spec.id}"`, err);
      failed.add(spec.id);
      return '';
    }
    const d = spec.dims || {};
    const len = d.length || 4.4;
    const wid = d.width || 1.8;
    const hgt = d.height || 1.4;
    // apparent width of the box seen from the three-quarter angle decides the distance
    const span = len * Math.sin(VIEW_YAW) + wid * Math.cos(VIEW_YAW);
    const halfW = Math.atan(Math.tan((FOV * Math.PI) / 360) * (THUMB_W / THUMB_H));
    const dist = Math.max(span / 2 / (FILL * Math.tan(halfW)), (hgt * 0.72) / Math.tan((FOV * Math.PI) / 360)) + len * 0.25;
    car.root.position.set(0, 0, 0);
    car.root.rotation.set(0, 0, 0);
    scene.add(car.root);
    // model forward is -Z: stand in front of the nose, off to its right, slightly above
    camera.position.set(Math.sin(VIEW_YAW) * dist, hgt * 0.5 + Math.sin(VIEW_PITCH) * dist, -Math.cos(VIEW_YAW) * dist);
    camera.lookAt(0, hgt * 0.42, 0);
    camera.updateMatrixWorld();

    const r = game.renderer;
    const prevTarget = r.getRenderTarget();
    r.getClearColor(savedClear);
    const prevAlpha = r.getClearAlpha();
    studio.save();
    let url = '';
    try {
      studio.apply(THUMB_LOOK);
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear(true, true, false);
      r.render(scene, camera);
      r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, pixels);
      // flip rows (GL origin is bottom-left) into the large canvas, then scale down
      const ctx = big.getContext('2d');
      const img = ctx.createImageData(rt.width, rt.height);
      const row = rt.width * 4;
      for (let y = 0; y < rt.height; y++) img.data.set(pixels.subarray((rt.height - 1 - y) * row, (rt.height - y) * row), y * row);
      ctx.putImageData(img, 0, 0);
      const c2 = small.getContext('2d');
      c2.clearRect(0, 0, THUMB_W, THUMB_H);
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(big, 0, 0, THUMB_W, THUMB_H);
      url = small.toDataURL('image/png');
      rendered++;
    } catch (err) {
      if (!failed.has('render')) console.error('[garage] thumbnail render failed', err);
      failed.add('render');
    } finally {
      r.setRenderTarget(prevTarget);
      r.setClearColor(savedClear, prevAlpha);
      studio.restore();
      scene.remove(car.root);
      car.dispose?.();
    }
    return url;
  }

  return {
    get(carId, color) {
      const col = resolveColor(carId, color);
      const k = key(carId, col);
      if (cache.has(k)) return Promise.resolve(cache.get(k));
      let job = jobs.get(k);
      if (!job) {
        job = { key: k, carId, color: col, promise: null, resolve: null };
        job.promise = new Promise((res) => (job.resolve = res));
        jobs.set(k, job);
        queue.push(job);
      }
      return job.promise;
    },
    peek(carId, color) {
      return cache.get(key(carId, resolveColor(carId, color))) || null;
    },
    /** busy = the game is running (not paused in a menu): spread the work out. */
    update(busy) {
      if (!queue.length) return;
      if (busy && wait-- > 0) return;
      wait = IDLE_FRAME_GAP;
      const job = queue.shift();
      jobs.delete(job.key);
      const url = render(job);
      if (url) cache.set(job.key, url);
      job.resolve(url);
    },
    stats() {
      return { cached: cache.size, queued: queue.length, rendered };
    },
    dispose() {
      for (const job of queue.splice(0)) job.resolve('');
      jobs.clear();
      cache.clear();
      rt?.dispose();
      rt = null;
    },
  };
}
