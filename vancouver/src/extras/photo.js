// Photo mode: the screen 'photo' (the UI opens it with P / pause menu > Photo Mode).
// Single player: the game pauses. In a multiplayer room the world keeps running and only the camera
// detaches (it keeps following the car). game.mode is left alone on purpose: switching it would abort a
// race, bank the cut-up combo and end a garage test drive.
//
// Camera: orbit / pan / dolly around the car through cameras.setOverride(); distance, pitch and pan
// are clamped and the camera never goes below the ground or the sea.
//   mouse: left drag orbit, right drag pan, wheel zoom      keys: I J K L orbit, U / O zoom,
//   Shift + I J K L pan, R / F up / down, H hide the panel   pad: right stick orbit, triggers zoom,
//   R3 + right stick pan
// Options: field of view, roll, time of day, weather (sky), vignette, saturation, dither, scanlines
// (existing uniforms of pipeline.post; no extra passes), hide car, rule-of-thirds grid.
// Save photo: pipeline.capture() of the presented frame (canvas size = display size), a small
// RAINCITY caption with the nearest landmark / street and area, downloaded as PNG.
//
//   const photo = createPhoto(game, hooks)    hooks.onSaved(info)
//   photo.screen               screen definition
//   photo.save() -> Promise<Blob|null>       photo.lastBlob   photo.lastName
import * as THREE from 'three';
import { h, fmtInt } from '../ui/widgets/dom.js';
import { sliderRow, selectRow, toggleRow, menuItem } from '../ui/widgets/controls.js';
import { promptBar } from '../ui/widgets/layout.js';

const DIST_MIN = 2.5;
const DIST_MAX = 40;
const PITCH_MIN = -0.12; // rad, slightly below the target
const PITCH_MAX = 1.45;
const PAN_MAX = 30; // m from the car
const PAN_Y_MIN = -1;
const PAN_Y_MAX = 12;
const GROUND_CLEAR = 0.45; // m above terrain / sea
const TARGET_H = 0.9; // look-at height above the car origin
const ORBIT_KEY = 1.6; // rad / s
const ORBIT_MOUSE = 0.006; // rad / px
const PAN_KEY = 8; // m / s
const ZOOM_KEY = 1.8; // distance factor per second
const PAD_DEAD = 0.18;
const SMOOTH = 14; // 1 / s
const WEATHER = [['clear', 'Clear'], ['overcast', 'Overcast'], ['rain', 'Rain'], ['fog', 'Fog']].map(([value, label]) => ({ value, label }));
const CAPTION_FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';

const clockText = (t) => {
  const hh = Math.floor(t);
  const mm = Math.round((t - hh) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
};

export function createPhoto(game, hooks = {}) {
  const ui = () => game.systems.ui;
  const sky = () => game.systems.sky;
  const post = () => game.pipeline?.post;
  const online = () => game.systems.net?.state === 'online';

  // camera state (current + target, smoothed)
  const cur = { yaw: 0, pitch: 0.3, dist: 7, px: 0, py: 0, pz: 0 };
  const tgt = { ...cur };
  const opt = { fov: 55, roll: 0, hideCar: false, grid: false };
  const keys = new Set();
  let saved = null; // values restored on exit
  let active = false;
  let root = null;
  let gridEl = null;
  let flashEl = null;
  let drag = null;
  let busy = false;
  const tmpV = new THREE.Vector3();
  const target = new THREE.Vector3();
  const api = { lastBlob: null, lastName: '', screen: null };

  const carPos = (out) => {
    const r = game.player?.car?.root;
    if (r) out.copy(r.position);
    else out.copy(game.focus);
    return out;
  };

  // ---- camera ---------------------------------------------------------------------------------
  function initCamera() {
    const cam = game.camera;
    carPos(target);
    target.y += TARGET_H;
    tmpV.copy(cam.position).sub(target);
    const d = THREE.MathUtils.clamp(tmpV.length(), DIST_MIN, DIST_MAX);
    cur.dist = d;
    cur.yaw = Math.atan2(tmpV.x, tmpV.z);
    cur.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(tmpV.y / Math.max(tmpV.length(), 1e-3), -1, 1)), PITCH_MIN, PITCH_MAX);
    cur.px = cur.py = cur.pz = 0;
    Object.assign(tgt, cur);
    opt.fov = Math.round(cam.fov);
    opt.roll = 0;
  }

  function cameraOverride(camera, dt) {
    readHeld(dt);
    const k = 1 - Math.exp(-SMOOTH * dt);
    for (const n of ['yaw', 'pitch', 'dist', 'px', 'py', 'pz']) cur[n] += (tgt[n] - cur[n]) * k;
    carPos(target);
    target.x += cur.px;
    target.y += TARGET_H + cur.py;
    target.z += cur.pz;
    const cp = Math.cos(cur.pitch);
    camera.position.set(
      target.x + Math.sin(cur.yaw) * cp * cur.dist,
      target.y + Math.sin(cur.pitch) * cur.dist,
      target.z + Math.cos(cur.yaw) * cp * cur.dist);
    const w = game.world;
    const ground = Math.max(w?.heightAt ? w.heightAt(camera.position.x, camera.position.z) : -Infinity, 0);
    if (camera.position.y < ground + GROUND_CLEAR) camera.position.y = ground + GROUND_CLEAR;
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    if (opt.roll) camera.rotateZ(THREE.MathUtils.degToRad(opt.roll));
    if (Math.abs(camera.fov - opt.fov) > 0.01) {
      camera.fov = opt.fov;
      camera.updateProjectionMatrix();
    }
  }

  /** Keyboard and right-stick camera control, every frame. */
  function readHeld(dt) {
    let ox = 0;
    let oy = 0;
    let zoom = 0;
    let panX = 0;
    let panZ = 0;
    let rise = 0;
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const kx = (keys.has('KeyL') ? 1 : 0) - (keys.has('KeyJ') ? 1 : 0);
    const ky = (keys.has('KeyI') ? 1 : 0) - (keys.has('KeyK') ? 1 : 0);
    if (shift) {
      panX += kx;
      panZ += ky;
    } else {
      ox += kx;
      oy += ky;
    }
    zoom += (keys.has('KeyO') ? 1 : 0) - (keys.has('KeyU') ? 1 : 0);
    rise += (keys.has('KeyR') ? 1 : 0) - (keys.has('KeyF') ? 1 : 0);
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p && p.connected) : null;
    if (pad) {
      const ax = Math.abs(pad.axes[2] || 0) > PAD_DEAD ? pad.axes[2] : 0;
      const ay = Math.abs(pad.axes[3] || 0) > PAD_DEAD ? pad.axes[3] : 0;
      if (pad.buttons[11]?.pressed) {
        panX += ax;
        panZ -= ay;
      } else {
        ox += ax;
        oy -= ay;
      }
      zoom += (pad.buttons[6]?.value || 0) - (pad.buttons[7]?.value || 0);
    }
    if (ox || oy) {
      tgt.yaw += ox * ORBIT_KEY * dt;
      tgt.pitch = THREE.MathUtils.clamp(tgt.pitch + oy * ORBIT_KEY * 0.6 * dt, PITCH_MIN, PITCH_MAX);
    }
    if (zoom) tgt.dist = THREE.MathUtils.clamp(tgt.dist * Math.pow(ZOOM_KEY, zoom * dt), DIST_MIN, DIST_MAX);
    if (panX || panZ) pan(panX * PAN_KEY * dt, panZ * PAN_KEY * dt);
    if (rise) tgt.py = THREE.MathUtils.clamp(tgt.py + rise * PAN_KEY * 0.5 * dt, PAN_Y_MIN, PAN_Y_MAX);
  }

  /** Move the look-at point in the ground plane: right / forward as seen from the camera. */
  function pan(right, fwd) {
    const s = Math.sin(tgt.yaw);
    const c = Math.cos(tgt.yaw);
    let x = tgt.px + right * c - fwd * s;
    let z = tgt.pz - right * s - fwd * c;
    const d = Math.hypot(x, z);
    if (d > PAN_MAX) {
      x *= PAN_MAX / d;
      z *= PAN_MAX / d;
    }
    tgt.px = x;
    tgt.pz = z;
  }

  // ---- mouse / keys while open -----------------------------------------------------------------
  const onDown = (e) => {
    if (e.target.closest && e.target.closest('.ex-ph-panel')) return;
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
    e.preventDefault();
  };
  const onMove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.pan) pan(-dx * tgt.dist * 0.0025, dy * tgt.dist * 0.0025);
    else {
      tgt.yaw -= dx * ORBIT_MOUSE;
      tgt.pitch = THREE.MathUtils.clamp(tgt.pitch + dy * ORBIT_MOUSE, PITCH_MIN, PITCH_MAX);
    }
  };
  const onUp = () => (drag = null);
  const onWheel = (e) => {
    if (e.target.closest && e.target.closest('.ex-ph-panel')) return;
    tgt.dist = THREE.MathUtils.clamp(tgt.dist * Math.pow(1.0015, e.deltaY), DIST_MIN, DIST_MAX);
    e.preventDefault();
  };
  const onCtx = (e) => e.preventDefault();
  const onKeyDown = (e) => keys.add(e.code);
  const onKeyUp = (e) => keys.delete(e.code);
  const onBlur = () => keys.clear();

  // ---- options --------------------------------------------------------------------------------
  function setCarHidden(on) {
    opt.hideCar = on;
    const r = game.player?.car?.root;
    if (r) r.visible = !on;
  }
  function setPost(name, v) {
    const p = post();
    if (p && p[name]) p[name].value = v;
  }
  const getPost = (name, d) => post()?.[name]?.value ?? d;

  function enter() {
    active = true;
    const s = sky();
    const p = post();
    saved = {
      time: s?.time, weather: s?.weather,
      uVignette: p?.uVignette?.value, uSaturation: p?.uSaturation?.value, uDither: p?.uDither?.value, uScan: p?.uScan?.value,
      fov: game.camera.fov,
    };
    initCamera();
    game.systems.cameras?.setOverride(cameraOverride);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('contextmenu', onCtx);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  }
  function exit() {
    if (!active) return;
    active = false;
    keys.clear();
    drag = null;
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('contextmenu', onCtx);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    const cams = game.systems.cameras;
    if (cams?.override === cameraOverride) cams.setOverride(null);
    setCarHidden(false);
    const s = sky();
    if (saved && s) {
      if (Number.isFinite(saved.time) && Math.abs((s.time ?? saved.time) - saved.time) > 0.01) s.setTime?.(saved.time);
      if (saved.weather && s.weather !== saved.weather) s.setWeather?.(saved.weather, { instant: true });
    }
    if (saved) for (const n of ['uVignette', 'uSaturation', 'uDither', 'uScan']) if (saved[n] != null) setPost(n, saved[n]);
    if (saved && !game.systems.cameras) game.camera.fov = saved.fov;
    game.camera.updateProjectionMatrix();
    setClean(false);
    saved = null;
  }

  function setClean(on) {
    root?.classList.toggle('is-clean', on);
  }

  // ---- save -----------------------------------------------------------------------------------
  function placeLine() {
    const v = game.player?.car?.root?.position || game.focus;
    const near = game.systems.landmarks?.nearest?.(v.x, v.z, 500);
    const mm = game.systems.minimap;
    const area = mm?.area || (game.places?.loaded ? game.places.areaAt(v.x, v.z) : null);
    const city = area ? area.city || area.name : '';
    const first = near?.landmark?.name || mm?.street || area?.name || '';
    const parts = [first, city && city !== first ? city : ''].filter(Boolean);
    return parts.length ? parts.join('  ·  ') : 'Greater Vancouver';
  }

  function drawCaption(ctx, w, hh) {
    const u = hh / 720;
    const pad = 28 * u;
    const big = Math.round(40 * u);
    const small = Math.round(19 * u);
    const line = placeLine().toUpperCase();
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.font = `italic 900 ${big}px ${CAPTION_FONT}`;
    const rain = 'RAIN';
    const rw = ctx.measureText(rain).width;
    const x = pad;
    const y = hh - pad;
    // soft full-width shade along the bottom so the caption reads on bright ground
    const top = y - big - small - pad;
    const g = ctx.createLinearGradient(0, top, 0, hh);
    g.addColorStop(0, 'rgba(11,16,32,0)');
    g.addColorStop(1, 'rgba(11,16,32,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, w, hh - top);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowOffsetX = 2 * u;
    ctx.shadowOffsetY = 2 * u;
    ctx.font = `italic 900 ${big}px ${CAPTION_FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(rain, x, y - small - 6 * u);
    ctx.fillStyle = '#ffc400';
    ctx.fillText('CITY', x + rw, y - small - 6 * u);
    ctx.font = `600 ${small}px ${CAPTION_FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(line, x + 2 * u, y);
    ctx.restore();
  }

  /** opts.download = false: build the PNG (photo.lastBlob) without downloading it (tests). */
  async function save(opts = {}) {
    if (busy) return null;
    const pipe = game.pipeline;
    if (!pipe?.capture) {
      ui()?.toast('Photo capture is not available', { kind: 'bad' });
      return null;
    }
    busy = true;
    try {
      const raw = await pipe.capture('image/png');
      if (!raw) throw new Error('empty capture');
      const bmp = await createImageBitmap(raw);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      bmp.close?.();
      try {
        await document.fonts?.load?.(`italic 900 40px ${CAPTION_FONT}`);
      } catch {
        /* fall back to the next font in the list */
      }
      drawCaption(ctx, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      if (!blob || !blob.size) throw new Error('empty PNG');
      const d = new Date();
      const pad2 = (n) => String(n).padStart(2, '0');
      const name = `raincity-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}.png`;
      if (opts.download !== false) {
        const url = URL.createObjectURL(blob);
        const a = h('a', { href: url, download: name, style: 'display:none' });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      api.lastBlob = blob;
      api.lastName = name;
      flashEl?.classList.remove('is-on');
      void flashEl?.offsetWidth;
      flashEl?.classList.add('is-on');
      ui()?.sound('shutter');
      game.events.emit('photoTaken', { width: c.width, height: c.height, bytes: blob.size, name });
      ui()?.toast(`Photo saved  ${c.width} × ${c.height}`, { kind: 'good' });
      hooks.onSaved?.({ width: c.width, height: c.height, bytes: blob.size });
      return blob;
    } catch (err) {
      console.error('[extras] photo failed', err);
      ui()?.toast('Could not save the photo', { kind: 'bad' });
      return null;
    } finally {
      busy = false;
    }
  }

  // ---- screen ---------------------------------------------------------------------------------
  const rows = [];
  api.screen = {
    get pausesGame() {
      return !online();
    },
    hidesHud: true,
    dim: false,
    rememberFocus: false,
    create(r) {
      root = r;
      r.classList.add('scr-photo');
      const add = (el) => (rows.push(el), el);
      gridEl = h('div', { class: 'ex-ph-grid' }, h('i'), h('i'), h('i'), h('i'));
      flashEl = h('div', { class: 'ex-ph-flash' });
      const timeOk = () => !!sky()?.setTime;
      const saveItem = menuItem({ label: 'Save Photo', hint: 'Saves a PNG at your screen size with a RAINCITY caption.', onSelect: () => save() });
      saveItem.classList.add('ex-ph-save');
      saveItem.dataset.navDefault = '';
      const panel = h('div', { class: 'ex-ph-panel' },
        h('div', { class: 'ex-ph-head' }, h('span', { class: 'ui-kicker', text: 'Photo mode' }), h('b', { class: 'ex-ph-mp', text: '' })),
        h('div', { class: 'ui-menu ui-menu-compact ex-ph-rows' },
          saveItem,
          add(sliderRow({ label: 'Field of View', hint: 'Wide for scenery, narrow for a long-lens look.', min: 20, max: 100, step: 5,
            format: (v) => v + '°', get: () => opt.fov, set: (v) => (opt.fov = v) })),
          add(sliderRow({ label: 'Roll', hint: 'Tilt the horizon.', min: -30, max: 30, step: 2, format: (v) => (v > 0 ? '+' : '') + v + '°',
            get: () => opt.roll, set: (v) => (opt.roll = v) })),
          add(sliderRow({ label: 'Time', hint: 'Move the sun. Restored when you leave.', min: 0, max: 23.5, step: 0.5, format: clockText,
            get: () => Math.round(((sky()?.time ?? 12) % 24) * 2) / 2, set: (v) => timeOk() && sky().setTime(v) })),
          add(selectRow({ label: 'Weather', hint: 'Restored when you leave.', options: WEATHER,
            get: () => sky()?.weather || 'clear', set: (v) => sky()?.setWeather?.(v, { instant: true }) })),
          add(sliderRow({ label: 'Vignette', hint: 'Darker corners.', min: 0, max: 1, step: 0.1, format: (v) => fmtInt(v * 100) + '%',
            get: () => Math.round(getPost('uVignette', 0.22) * 10) / 10, set: (v) => setPost('uVignette', v) })),
          add(sliderRow({ label: 'Colour', hint: 'Saturation: from black and white to vivid.', min: 0, max: 2, step: 0.1, format: (v) => fmtInt(v * 100) + '%',
            get: () => Math.round(getPost('uSaturation', 1) * 10) / 10, set: (v) => setPost('uSaturation', v) })),
          add(sliderRow({ label: 'Dither', hint: 'The PS2 ordered dither pattern.', min: 0, max: 1, step: 0.25, format: (v) => fmtInt(v * 100) + '%',
            get: () => Math.round(getPost('uDither', 0.75) * 4) / 4, set: (v) => setPost('uDither', v) })),
          add(sliderRow({ label: 'Scanlines', hint: 'CRT television lines.', min: 0, max: 1, step: 0.25, format: (v) => fmtInt(v * 100) + '%',
            get: () => Math.round(getPost('uScan', 0) * 4) / 4, set: (v) => setPost('uScan', v) })),
          add(toggleRow({ label: 'Hide Car', hint: 'Shoot the city on its own.', get: () => opt.hideCar, set: setCarHidden })),
          add(toggleRow({ label: 'Grid', hint: 'Rule-of-thirds guides (not saved in the photo).', get: () => opt.grid,
            set: (v) => { opt.grid = v; gridEl.classList.toggle('is-on', v); } })),
          menuItem({ label: 'Hide Panel', hint: 'Clean view. H or Esc brings the panel back.', onSelect: () => setClean(true) }),
          menuItem({ label: 'Exit Photo Mode', hint: 'Back to the road.', onSelect: () => ui()?.close('photo') })));
      const help = h('div', { class: 'ex-ph-help' },
        h('div', { class: 'ui-glyph-kb' },
          h('span', {}, h('kbd', { class: 'ui-key', text: 'DRAG' }), ' Orbit'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'R-DRAG' }), ' Pan'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'WHEEL' }), ' Zoom'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'IJKL' }), ' Orbit'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'SHIFT' }), '+', h('kbd', { class: 'ui-key', text: 'IJKL' }), ' Pan'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'U' }), h('kbd', { class: 'ui-key', text: 'O' }), ' Zoom'),
          h('span', {}, h('kbd', { class: 'ui-key', text: 'R' }), h('kbd', { class: 'ui-key', text: 'F' }), ' Up / down')),
        h('div', { class: 'ui-glyph-pad' },
          h('span', {}, h('kbd', { class: 'ui-key ui-key-pad', text: 'R-STICK' }), ' Orbit'),
          h('span', {}, h('kbd', { class: 'ui-key ui-key-pad', text: 'R3' }), '+', h('kbd', { class: 'ui-key ui-key-pad', text: 'R-STICK' }), ' Pan'),
          h('span', {}, h('kbd', { class: 'ui-key ui-key-pad', text: 'LT' }), h('kbd', { class: 'ui-key ui-key-pad', text: 'RT' }), ' Zoom')));
      const foot = h('div', { class: 'ui-footer ex-ph-foot' }, h('div', { class: 'ui-hintline', data: { hintline: true } }),
        promptBar([{ key: 'move', label: 'Select' }, { key: 'adjust', label: 'Change' }, { key: 'x', label: 'Save' }, { key: 'back', label: 'Exit' }]));
      r.append(gridEl, flashEl, panel, help, foot);
    },
    onShow(params, info) {
      if (!info?.resumed) enter();
      root.querySelector('.ex-ph-mp').textContent = online() ? 'Live: the room keeps racing' : 'Paused';
      for (const el of rows) el.refresh?.();
    },
    onHide() {
      // covered by another screen: keep the camera; really closed: restore everything
      if (!ui()?.isOpen('photo')) exit();
    },
    onBack() {
      if (root.classList.contains('is-clean')) {
        setClean(false);
        ui()?.sound('back');
        return true;
      }
      return false;
    },
    onKey(code) {
      if (code === 'KeyH') {
        setClean(!root.classList.contains('is-clean'));
        return true;
      }
      if (code === 'KeyX') {
        save();
        return true;
      }
      // camera keys are read every frame from the held set; swallow them here so nothing else reacts
      return ['KeyI', 'KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyO', 'KeyR', 'KeyF'].includes(code);
    },
    onPad(button) {
      if (button === 'x') save();
      else if (button === 'y') setClean(!root.classList.contains('is-clean'));
    },
  };
  api.save = save;
  api.state = () => ({ active, cur: { ...cur }, opt: { ...opt } });
  api.dispose = exit;
  return api;
}
