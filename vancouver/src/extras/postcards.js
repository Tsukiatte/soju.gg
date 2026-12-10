// Postcards: the card that slides in on a landmark 'discovery' event (with a thumbnail of the scene
// captured at that moment) and the album screen 'postcards' (every landmark grouped by region;
// undiscovered ones as silhouettes with an area hint, discovered ones with thumbnail, date, blurb,
// Set GPS and Teleport).
//
//   const pc = createPostcards(game, store, layer)
//   pc.screen            screen definition registered as 'postcards'
//   pc.show(payload)     show the card for a discovery payload (the 'discovery' event calls it)
//   pc.lastThumb         Promise of the last thumbnail capture (tests)
import * as THREE from 'three';
import { h, clear, fmtMoney } from '../ui/widgets/dom.js';
import { screenFrame } from '../ui/widgets/layout.js';
import { REGIONS, regionOf, cityName, shortBlurb, fmtDate, setGps, teleportTo, sectionTabs, switchSection } from './common.js';

const LONG_NAME = 17; // characters: above this the discovery card title wraps at a smaller size

const CARD_MS = 6500; // on screen, including the slide in / out
const THUMB_W = 256;
const THUMB_H = 144;
const THUMB_QUALITY = 0.72;
const CAPTURE_TIMEOUT_MS = 1500;
const SHOT_W = 512; // offscreen postcard shot, downscaled 2x for smooth edges
const SHOT_H = 288;
const SHOT_BACK = 8; // m behind the car, seen from the landmark
const SHOT_UP = 2.4; // m above the car
const SHOT_RISE = 0.3; // extra camera height per metre of landmark height
const SHOT_RISE_MAX = 40; // m
const SHOT_FOOTPRINT_MAX = 400; // m: half-footprint used to keep the camera outside the landmark (bridges are long)
const SHOT_MARGIN = 15; // m beyond footprint + height
const SHOT_FOV_MIN = 32;
const SHOT_FOV_MAX = 70;

// one tiny silhouette per landmark category (viewBox 0 0 64 36, filled)
const SIL = {
  bridge: 'M0 26h64v3H0zM14 6h3v20h-3zM47 6h3v20h-3zM15 7C24 16 38 16 48 7l1 2C39 18 24 18 14 9z',
  tower: 'M28 4h8v28h-8zM24 14h16v18H24zM31 0h2v4h-2z',
  stadium: 'M6 30c0-14 52-14 52 0zM2 30h60v3H2z',
  nature: 'M0 33l14-18 8 9 12-17 16 20 6-6 8 12z',
  mountain: 'M0 33l20-27 10 12 8-9 26 24z',
  pier: 'M0 24h64v3H0zM8 27h2v8H8zM22 27h2v8h-2zM36 27h2v8h-2zM50 27h2v8h-2zM46 12h10v12H46z',
  monument: 'M29 6h6v24h-6zM24 30h16v4H24zM30 1h4v5h-4z',
  transport: 'M4 20h56v10H4zM10 12h40v8H10zM12 30a3 3 0 1 0 0.1 0zM50 30a3 3 0 1 0 0.1 0z',
  mall: 'M6 14h52v20H6zM10 8h44v6H10zM28 22h8v12h-8z',
  civic: 'M8 14h48l-24-10zM12 15h4v16h-4zM22 15h4v16h-4zM38 15h4v16h-4zM48 15h4v16h-4zM6 31h52v3H6z',
  campus: 'M28 2h8v30h-8zM14 16h36v16H14zM30 8h4v4h-4z',
  industrial: 'M4 18h56v16H4zM10 4h6v14h-6zM22 10h6v8h-6zM40 12l10-6v12z',
};
const silhouette = (cat) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 64 36');
  s.setAttribute('class', 'ex-sil');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', SIL[cat] || SIL.monument);
  s.appendChild(p);
  return s;
};

export function createPostcards(game, store, layer) {
  const ui = () => game.systems.ui;
  const landmarks = () => game.systems.landmarks;
  let timer = 0;
  const api = { lastThumb: null };

  // ---- discovery card ------------------------------------------------------------------------
  const img = h('img', { class: 'ex-card-img', alt: '' });
  const nameEl = h('b', { class: 'ex-card-name' });
  const cityEl = h('span', { class: 'ex-card-city' });
  const blurbEl = h('p', { class: 'ex-card-blurb' });
  const countEl = h('span', { class: 'ex-card-count' });
  const rewardEl = h('span', { class: 'ex-card-reward' });
  const card = h('div', { class: 'ex-card' },
    h('div', { class: 'ex-card-photo' }, img, h('span', { class: 'ex-card-stamp', text: 'YVR' })),
    h('div', { class: 'ex-card-text' },
      h('span', { class: 'ex-card-kicker', text: 'Greetings from' }),
      nameEl, cityEl, blurbEl,
      h('div', { class: 'ex-card-foot' }, countEl, rewardEl)));
  layer.appendChild(card);

  function show(p) {
    const lm = landmarks()?.get?.(p.landmarkId) || {};
    nameEl.textContent = p.name || lm.name || 'Landmark';
    // long names ("Tsawwassen Ferry Terminal") wrap to two smaller lines instead of ending in "..."
    card.classList.toggle('is-long', nameEl.textContent.length > LONG_NAME);
    cityEl.textContent = cityName(p.city || lm.city);
    blurbEl.textContent = shortBlurb(p.blurb || lm.blurb);
    countEl.textContent = p.total ? `${p.count} / ${p.total}` : '';
    rewardEl.textContent = p.reward ? '+' + fmtMoney(p.reward) : '';
    img.removeAttribute('src');
    card.classList.remove('has-img', 'is-show');
    void card.offsetWidth;
    card.classList.add('is-show');
    clearTimeout(timer);
    timer = setTimeout(() => card.classList.remove('is-show'), CARD_MS);
  }

  /**
   * The postcard picture: a dedicated 16:9 shot from just behind the car towards the landmark (the car
   * in the foreground), rendered once into a small offscreen target. Falls back to the presented frame.
   * Resolves to a JPEG data URL or null.
   */
  async function captureThumb(lm) {
    const shot = lm ? renderLandmarkShot(lm) : null;
    if (shot) return shot.toDataURL('image/jpeg', THUMB_QUALITY);
    const pipe = game.pipeline;
    if (!pipe?.capture) return null;
    const blob = await Promise.race([pipe.capture('image/jpeg'), new Promise((r) => setTimeout(() => r(null), CAPTURE_TIMEOUT_MS))]);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = THUMB_W;
    c.height = THUMB_H;
    const ctx = c.getContext('2d');
    const k = Math.max(THUMB_W / bmp.width, THUMB_H / bmp.height);
    const w = THUMB_W / k;
    const hh = THUMB_H / k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - hh) / 2, w, hh, 0, 0, THUMB_W, THUMB_H);
    bmp.close?.();
    return c.toDataURL('image/jpeg', THUMB_QUALITY);
  }

  let shotRT = null;
  let shotCam = null;
  function renderLandmarkShot(lm) {
    const pipe = game.pipeline;
    const r = pipe?.renderer;
    const car = game.player?.vehicle?.pos || game.player?.car?.root?.position;
    if (!r || !car || !Number.isFinite(lm.x)) return null;
    try {
      const w = game.world;
      const groundAt = (x, z) => Math.max(w?.heightAt ? w.heightAt(x, z) : 0, 0);
      const hM = Math.min(Math.max(lm.heightM || 20, 6), 250);
      const ty = groundAt(lm.x, lm.z) + THREE.MathUtils.clamp(hM * 0.4, 3, 90);
      let dx = car.x - lm.x;
      let dz = car.z - lm.z;
      const d = Math.hypot(dx, dz);
      if (d > 1) {
        dx /= d;
        dz /= d;
      } else {
        dx = 0;
        dz = 1;
      }
      // just behind and above the car, but never inside the landmark's footprint: back off to frame it whole
      const fp = Array.isArray(lm.footprint) && lm.footprint.length ? Math.min(Math.max(...lm.footprint) / 2, SHOT_FOOTPRINT_MAX) : 20;
      const back = Math.max(SHOT_BACK, fp + hM * 0.9 + SHOT_MARGIN - d);
      const cx = car.x + dx * back;
      const cz = car.z + dz * back;
      // a raised viewpoint for tall landmarks clears street trees and low buildings
      const cy = Math.max(car.y, groundAt(cx, cz)) + SHOT_UP + Math.min(hM * SHOT_RISE, SHOT_RISE_MAX);
      if (!shotRT) {
        shotRT = new THREE.WebGLRenderTarget(SHOT_W, SHOT_H, { type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(SHOT_W, SHOT_H, THREE.FloatType) });
        shotRT.texture.colorSpace = THREE.SRGBColorSpace;
        shotCam = new THREE.PerspectiveCamera(50, SHOT_W / SHOT_H, pipe.recommendedNear || 0.5, game.camera.far);
      }
      const dist = Math.hypot(cx - lm.x, cz - lm.z);
      shotCam.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan2(hM * 0.7 + 6, dist)), SHOT_FOV_MIN, SHOT_FOV_MAX);
      shotCam.far = game.camera.far;
      shotCam.position.set(cx, cy, cz);
      shotCam.lookAt(lm.x, ty, lm.z);
      shotCam.updateProjectionMatrix();
      shotCam.updateMatrixWorld();
      const prev = r.getRenderTarget();
      r.setRenderTarget(shotRT);
      r.render(game.scene, shotCam);
      r.setRenderTarget(prev);
      const px = new Uint8Array(SHOT_W * SHOT_H * 4);
      r.readRenderTargetPixels(shotRT, 0, 0, SHOT_W, SHOT_H, px);
      const full = document.createElement('canvas');
      full.width = SHOT_W;
      full.height = SHOT_H;
      const img = full.getContext('2d').createImageData(SHOT_W, SHOT_H);
      const row = SHOT_W * 4;
      for (let y = 0; y < SHOT_H; y++) img.data.set(px.subarray((SHOT_H - 1 - y) * row, (SHOT_H - y) * row), y * row);
      full.getContext('2d').putImageData(img, 0, 0);
      const c = document.createElement('canvas');
      c.width = THUMB_W;
      c.height = THUMB_H;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.filter = 'saturate(1.12) contrast(1.04)';
      ctx.drawImage(full, 0, 0, THUMB_W, THUMB_H);
      return c;
    } catch (err) {
      console.warn('[extras] landmark shot failed, using the screen', err);
      return null;
    }
  }

  function onDiscovery(p) {
    if (!p || !p.landmarkId) return;
    if (!store.data.found[p.landmarkId]) {
      store.data.found[p.landmarkId] = Date.now();
      store.touch();
    }
    show(p);
    api.lastThumb = captureThumb(landmarks()?.get?.(p.landmarkId))
      .then((url) => {
        if (!url) return null;
        if (!store.setThumb(p.landmarkId, url)) console.warn('[extras] postcard thumbnail not stored (storage budget)');
        img.src = url;
        card.classList.add('has-img');
        return url;
      })
      .catch((err) => {
        console.warn('[extras] thumbnail capture failed', err);
        return null;
      });
  }
  game.events.on('discovery', onDiscovery);
  // a screen over the game hides the card (it would sit on top of the menus)
  game.events.on('uiScreen', ({ current }) => card.classList.toggle('is-covered', !!current));

  // ---- album screen --------------------------------------------------------------------------
  let grid = null;
  let detail = null;
  let kicker = null;
  let frame = null;
  let focusedId = null;
  let screenRoot = null;
  const tiles = new Map(); // landmark id -> tile element

  function isFound(id) {
    const lms = landmarks();
    return lms?.isDiscovered ? lms.isDiscovered(id) : !!game.profile?.discovered?.has(id);
  }
  function areaHint(lm) {
    const a = game.places?.loaded ? game.places.areaAt(lm.x, lm.z) : null;
    const where = a && a.name && a.name !== cityName(lm.city) ? `${a.name}, ${cityName(lm.city)}` : cityName(lm.city);
    return 'Somewhere around ' + where;
  }

  function buildGrid() {
    clear(grid);
    tiles.clear();
    const list = landmarks()?.list || [];
    let found = 0;
    for (const region of REGIONS) {
      const items = list.filter((lm) => regionOf(lm) === region);
      if (!items.length) continue;
      const n = items.filter((lm) => isFound(lm.id)).length;
      found += n;
      const row = h('div', { class: 'ex-alb-grid' });
      for (const lm of items) {
        const ok = isFound(lm.id);
        const thumb = ok ? store.thumb(lm.id) : null;
        const tile = h('div', { class: 'ex-tile' + (ok ? ' is-found' : ''), data: { nav: true, id: lm.id, sound: 'move' } },
          h('div', { class: 'ex-tile-pic' }, thumb ? h('img', { src: thumb, alt: '' }) : silhouette(lm.category)),
          h('span', { class: 'ex-tile-name', text: ok ? lm.name : '???' }));
        tile.addEventListener('click', () => tileAction(lm, 'detail'));
        tiles.set(lm.id, tile);
        row.appendChild(tile);
      }
      grid.append(h('div', { class: 'ex-alb-head' }, h('span', { text: region.name }), h('b', { text: `${n} / ${items.length}` })), row);
    }
    kicker.textContent = `${found} / ${list.length} collected`;
    if (!list.length) grid.append(h('p', { class: 'ex-empty', text: 'Landmarks are still loading. Try again in a moment.' }));
  }

  function renderDetail(lm) {
    clear(detail);
    if (!lm) return;
    const ok = isFound(lm.id);
    const thumb = ok ? store.thumb(lm.id) : null;
    const date = fmtDate(store.data.found[lm.id]);
    const parts = [ // native append() would print a skipped (false) part as the text "false"
      h('div', { class: 'ex-det-pic' + (thumb ? '' : ' is-empty') }, thumb ? h('img', { src: thumb, alt: '' }) : silhouette(lm.category)),
      h('span', { class: 'ex-det-city', text: ok ? cityName(lm.city) : 'Not found yet' }),
      h('b', { class: 'ex-det-name', text: ok ? lm.name : 'Undiscovered' }),
      ok && h('span', { class: 'ex-det-date', text: date ? 'Collected ' + date : 'Collected' }),
      h('p', { class: 'ex-det-blurb', text: ok ? shortBlurb(lm.blurb, 220) : areaHint(lm) + '. Drive close to collect it.' }),
      ok && h('div', { class: 'ex-det-actions' },
        h('div', { class: 'ui-item ex-btn', data: { nav: true, act: 'gps' }, text: 'Set GPS', on: { click: () => tileAction(lm, 'gps') } }),
        h('div', { class: 'ui-item ex-btn', data: { nav: true, act: 'tp' }, text: 'Teleport', on: { click: () => tileAction(lm, 'tp') } })),
    ];
    detail.append(...parts.filter(Boolean));
  }

  function tileAction(lm, what) {
    const u = ui();
    if (!isFound(lm.id) && what !== 'detail') return u?.sound('error');
    if (what === 'detail') {
      const b = detail.querySelector('[data-act="gps"]');
      if (b && u) u.setFocus(b);
      else u?.sound('error');
    } else if (what === 'gps') {
      if (game.mode === 'race') return u?.toast('Not during a race', { kind: 'bad' });
      if (setGps(game, lm)) u?.close('postcards');
    } else if (what === 'tp') {
      if (game.mode === 'race') return u?.toast('Not during a race', { kind: 'bad' });
      teleportTo(game, lm);
    }
  }

  const focusedLandmark = () => (focusedId ? landmarks()?.get?.(focusedId) : null);

  api.screen = {
    pausesGame: true,
    hidesHud: true,
    create(root) {
      screenRoot = root;
      root.classList.add('scr-postcards');
      frame = screenFrame({ title: 'Postcards', kicker: ' ', prompts: [
        { key: 'move', label: 'Browse' }, { key: 'accept', label: 'Actions' }, { key: 'x', label: 'Set GPS' }, { key: 'y', label: 'Teleport' }, { key: 'back', label: 'Back' }] });
      kicker = frame.el.querySelector('.ui-kicker');
      grid = h('div', { class: 'ex-alb-scroll ui-scroll' });
      detail = h('div', { class: 'ex-det' });
      frame.body.append(sectionTabs(game, 'postcards'), h('div', { class: 'ex-alb' }, grid, detail));
      root.appendChild(frame.el);
    },
    onShow(params, info) {
      if (info?.resumed) return;
      buildGrid();
      const first = (params && params.select && tiles.get(params.select)) || grid.querySelector('.ex-tile.is-found') || grid.querySelector('.ex-tile');
      focusedId = null;
      if (first) {
        first.dataset.navDefault = '';
        ui()?.setFocus(first);
      }
    },
    update() {
      const f = screenRoot && screenRoot.querySelector('.ex-tile.is-focus');
      if (f && f.dataset.id !== focusedId) {
        focusedId = f.dataset.id;
        renderDetail(focusedLandmark());
      }
    },
    onTab(dir) {
      switchSection(game, 'postcards', dir);
    },
    onBack() {
      const u = ui();
      if (detail.querySelector('.is-focus') && tiles.get(focusedId)) {
        u?.sound('back');
        u?.setFocus(tiles.get(focusedId));
        return true;
      }
      return false;
    },
    onKey(code) {
      const lm = focusedLandmark();
      if (!lm) return false;
      if (code === 'KeyX' || code === 'KeyF') return tileAction(lm, 'gps'), true;
      if (code === 'KeyY' || code === 'KeyT') return tileAction(lm, 'tp'), true;
      return false;
    },
    onPad(button) {
      const lm = focusedLandmark();
      if (!lm) return;
      if (button === 'x') tileAction(lm, 'gps');
      else if (button === 'y') tileAction(lm, 'tp');
    },
  };
  api.show = show;
  api.onDiscovery = onDiscovery;
  api.dispose = () => {
    clearTimeout(timer);
    shotRT?.dispose();
    shotRT?.depthTexture?.dispose();
  };
  return api;
}
