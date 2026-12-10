// Full-screen map: pan / zoom over the basemap pyramid, labels, destinations, teleport, waypoint.
//
// System 'map' (game.systems.map):
//   map.open({x, z, zoom, select}?)   map.close()   map.isOpen
//   map.teleportTo({x, z, yaw?, name?}) -> Promise   fade out, game.teleport to the nearest road,
//                                                     wait for world.readyAround, fade in
// With the UI system it is the screen 'map' (ui.open('map'), key M / d-pad up, pauses the game);
// without it the module mounts itself into #ui and handles the M key on its own.
// `screen` (also the default export) is the ui.registerScreen definition; `register(ui, game)`
// registers it for loaders that prefer a function.
//
// Controls: drag / arrows / WASD / left stick pan, wheel / Q E / + - / LB RB zoom, click or
// Enter / A selects (again: teleport), F / X sets a waypoint, C / Y centres on the car, / search.
import { getMapTiles } from '../mapTiles.js';
import { getPlaces, ensureMapUi, oncePerFrame, readPose } from '../places.js';
import { GPS_COLOR, fmtDist } from '../gps.js';
import { cssColor, quatYaw } from '../minimap.js';
import { xzToLL, wrapAngle, damp } from '../../core/geo.js';
import { HALF, ROI } from '../../core/config.js';

const DESIGN_H = 720; // the UI is laid out for 1280x720 and scaled from there (docs/contracts/ui.md)
const DESIGN_MIN_W = 960;
const SIDE_W = 348; // side panel width in design px
const ZOOM_MAX = 1.4; // design px per metre
const ZOOM_START = 0.16;
const ZOOM_STEP = 1.6;
const PAN_SPEED = 620; // CSS px per second (keys / stick)
const REDRAW_HZ = 30;
const ACT_REFRESH_MS = 1000; // how often the activity layers (activities.mapLayers()) are read again
const PICK_PX = 16; // click tolerance around a marker
const SETTLE_FRAMES = 20; // frames after opening during which the layout is measured every frame
const RANK_ZOOM = [0, 0.011, 0.02, 0.042, 0.085, 0.17]; // label rank -> zoom where it appears
const CITY_HIDE_ZOOM = 0.42; // big city names get out of the way at street level
const CITY_PX = [30, 23, 17, 14, 13, 12];
const READY_TIMEOUT_MS = 15000;
const READY_RADIUS = 300;
const SNAP_RADIUS = 1500; // m searched for a road once the destination is loaded
const PRE_SNAP_RADIUS = 120; // m: an already loaded road this close is used straight away
const SERVICE_CLS = 6; // road class service / alley (docs/ARCHITECTURE.md 2.4)
const PREFER_MAIN_EXTRA = 80; // m: a non-service road up to this much further than the nearest service lane wins
const FADE_OUT_MS = 220;
const FADE_IN_MS = 380;
const COL = { navy: '#0b1020', accent: '#ffc400', bg: '#1b2a44', grid: 'rgba(120,160,220,.14)', district: '#d9e8ff' };
const FONT_STACK = '"Barlow Condensed","Oswald","Arial Narrow",Impact,sans-serif';
const HINTS = [['Drag', 'Move'], ['Wheel', 'Zoom'], ['Enter', 'Teleport'], ['F', 'Waypoint'], ['C', 'My car'], ['M', 'Close']];

const CSS = `
.ms-root{position:absolute;inset:0;pointer-events:auto;overflow:hidden;background:${COL.navy};color:#fff;user-select:none;
  font-family:${FONT_STACK};--ms-acc:var(--accent,${COL.accent})}
.ms-standalone{position:fixed;inset:0;display:none;z-index:20}
.ms-standalone.on{display:block}
.ms-canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:none}
.ms-canvas.drag{cursor:grabbing}
.ms-title{position:absolute;left:0;top:14px;padding:7px 26px 8px 24px;font:italic 800 40px/1 ${FONT_STACK};
  letter-spacing:.05em;text-transform:uppercase;pointer-events:none;color:${COL.navy};
  background:linear-gradient(90deg,var(--ms-acc) 55%,#ffdd66);clip-path:polygon(0 0,100% 0,calc(100% - 18px) 100%,0 100%);
  filter:drop-shadow(4px 4px 0 rgba(0,0,0,.4))}
.ms-title small{display:block;font:italic 700 14px/1 ${FONT_STACK};letter-spacing:.2em;margin-top:2px;opacity:.85}
.ms-side{position:absolute;right:0;top:0;bottom:0;width:${SIDE_W}px;display:flex;flex-direction:column;
  background:linear-gradient(180deg,rgba(18,30,62,.97),rgba(7,11,26,.98));border-left:5px solid var(--ms-acc);
  box-shadow:-6px 0 0 rgba(0,0,0,.35)}
.ms-head{font:italic 800 26px/1 ${FONT_STACK};letter-spacing:.05em;padding:16px 16px 10px;
  background:linear-gradient(90deg,var(--ms-acc),rgba(255,196,0,0) 85%);color:${COL.navy}}
.ms-search{margin:10px 14px 8px;padding:8px 10px;border:2px solid #3a4d7c;background:#070c1c;color:#fff;outline:none;
  font:600 17px/1 ${FONT_STACK};letter-spacing:.06em;text-transform:uppercase;transform:skewX(-6deg)}
.ms-search:focus{border-color:var(--ms-acc)}
.ms-search::placeholder{color:#6f7fa6}
.ms-list{flex:1;overflow-y:auto;padding-bottom:10px;scrollbar-width:thin;scrollbar-color:#3a4d7c transparent}
.ms-group{position:sticky;top:0;z-index:1;margin-top:6px;padding:5px 14px;font:italic 800 16px/1 ${FONT_STACK};
  letter-spacing:.12em;text-transform:uppercase;color:var(--ms-acc);background:#0c1430;border-bottom:2px solid #24345e;cursor:pointer}
.ms-group span{float:right;color:#6f7fa6;font-style:normal}
.ms-item{padding:6px 14px 6px 30px;font:600 17px/1.1 ${FONT_STACK};letter-spacing:.02em;cursor:pointer;
  position:relative;border-left:4px solid transparent;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ms-item small{font-weight:500;font-size:13px;color:#8da0c9;margin-left:8px;letter-spacing:.03em}
.ms-item::before{content:"";position:absolute;left:12px;top:50%;width:8px;height:8px;margin-top:-4px;background:#8da0c9;transform:rotate(45deg)}
.ms-item.k-landmark::before{background:var(--ms-acc)}
.ms-item.k-city::before,.ms-item.k-district::before{background:none;border:2px solid #d9e8ff;width:6px;height:6px;border-radius:50%;transform:none}
.ms-item:hover,.ms-item.sel{background:linear-gradient(90deg,rgba(255,196,0,.24),rgba(255,196,0,0));border-left-color:var(--ms-acc)}
.ms-empty{padding:14px;color:#8da0c9;font:600 15px/1.2 ${FONT_STACK}}
.ms-players{border-top:2px solid #24345e;padding:8px 14px;font:600 15px/1.3 ${FONT_STACK};max-height:120px;overflow:auto}
.ms-players b{display:block;font:italic 800 14px/1 ${FONT_STACK};letter-spacing:.12em;color:var(--ms-acc);margin-bottom:4px}
.ms-players div{cursor:pointer}
.ms-players i{display:inline-block;width:9px;height:9px;margin-right:7px;border:1px solid #fff}
.ms-legend{position:absolute;left:18px;bottom:58px;padding:9px 13px 9px 11px;background:rgba(9,14,32,.97);border-left:4px solid var(--ms-acc);
  font:600 14px/1.5 ${FONT_STACK};letter-spacing:.05em;text-transform:uppercase;transform:skewX(-6deg);pointer-events:none}
.ms-legend div{display:flex;align-items:center;gap:9px}
.ms-legend i{display:inline-block;width:11px;height:11px;flex:none}
.ms-bar{position:absolute;left:0;right:${SIDE_W + 5}px;bottom:0;height:40px;display:flex;align-items:center;gap:18px;padding:0 18px;
  background:linear-gradient(180deg,rgba(9,14,32,.82),rgba(5,8,20,.96));border-top:3px solid #24345e;
  font:600 15px/1 ${FONT_STACK};letter-spacing:.05em;white-space:nowrap;overflow:hidden}
.ms-coords{color:#cfe0ff;min-width:292px;font-variant-numeric:tabular-nums}
.ms-hints{display:flex;gap:12px;margin-left:auto;text-transform:uppercase;color:#aab9dc}
@media (max-width:1180px){.ms-coords{display:none}.ms-bar{gap:10px;padding:0 10px;font-size:13px}.ms-hints{gap:9px}} /* 4:3 windows: the key hints must not be cut off */
.ms-hints b{display:inline-block;margin-right:5px;padding:2px 6px;background:var(--ms-acc);color:${COL.navy};font:italic 800 13px/1.1 ${FONT_STACK};transform:skewX(-8deg)}
.ms-popup{position:absolute;left:0;top:0;width:250px;display:none;padding:11px 13px 12px;background:linear-gradient(180deg,rgba(20,34,70,.97),rgba(8,13,30,.98));
  border:2px solid var(--ms-acc);border-left-width:6px;box-shadow:5px 5px 0 rgba(0,0,0,.45)}
.ms-popup.on{display:block}
.ms-popup h3{margin:0;font:italic 800 23px/1.05 ${FONT_STACK};letter-spacing:.02em;text-transform:uppercase}
.ms-popup p{margin:3px 0 0;font:500 14px/1.25 ${FONT_STACK};color:#aebfe6;letter-spacing:.03em}
.ms-popup p.c{color:#7f93c2;font-variant-numeric:tabular-nums}
.ms-btn{display:block;width:100%;margin-top:8px;padding:8px 10px;border:0;cursor:pointer;text-align:left;transform:skewX(-8deg);
  font:italic 800 18px/1 ${FONT_STACK};letter-spacing:.05em;text-transform:uppercase;color:${COL.navy};
  background:linear-gradient(180deg,#ffd84a,#ffb300);box-shadow:3px 3px 0 rgba(0,0,0,.5);transition:transform .08s,filter .08s}
.ms-btn:hover{filter:brightness(1.15);transform:skewX(-8deg) translateX(3px)}
.ms-btn.b2{background:linear-gradient(180deg,#59dcff,#1fb2e6)}
.ms-btn.b3{background:#24345e;color:#dfe9ff;font-size:15px;padding:6px 10px}
.ms-btn kbd{float:right;font:italic 800 12px/1.5 ${FONT_STACK};opacity:.7}
.ms-toast{position:fixed;left:50%;top:60px;transform:translateX(-50%) skewX(-8deg);padding:9px 18px;z-index:30;background:${COL.navy};
  border-left:5px solid var(--accent,${COL.accent});color:#fff;font:italic 800 18px/1 ${FONT_STACK};letter-spacing:.04em;
  text-transform:uppercase;box-shadow:4px 4px 0 rgba(0,0,0,.45);pointer-events:none}
`;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

class MapScreen {
  constructor(game) {
    this.game = game;
    this.name = 'map';
    this.ui = null;
    this.shown = false;
    this.standalone = false;
    this.built = false;
    this.view = { x: 0, z: 0, zoom: ZOOM_START };
    this.fly = null; // {x, z, zoom} target of an animated move
    this.sel = null; // {x, z, tx, tz, yaw, name, sub, entry}
    this.busy = false; // a teleport is running
    this._keys = new Set();
    this._dirty = true;
    this._drawTimer = 1;
    this._slowTimer = 0;
    this._hits = [];
    this._pose = { x: 0, z: 0, yaw: 0, speed: 0 };
    this._tilesV = -1;
    this._gpsV = -1;
    this._crosshair = false;
    this._centred = false;
    this._font = FONT_STACK;
    this._initPromise = null;
    this._tv = { cx: 0, cz: 0, ax: 0, ay: 0, scale: 1, rot: 0, w: 0, h: 0 };
  }

  get isOpen() {
    return this.shown;
  }
  get gps() {
    return this.game.systems.gps ?? this.game.gps ?? null;
  }

  init() {
    if (!this._initPromise) this._initPromise = this._init();
    return this._initPromise;
  }

  async _init() {
    const game = this.game;
    ensureMapUi(game);
    this.tiles = getMapTiles();
    this.places = getPlaces(game);
    this.tiles.load();
    this.places.load().then(() => this._renderList(''));
    if (game.params.get('ui') === '0') return;
    if (!document.getElementById('ms-style')) {
      const st = el('style');
      st.id = 'ms-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const attach = () => {
      const ui = game.systems.ui;
      if (ui && typeof ui.registerScreen === 'function') {
        this.ui = ui;
        active = this;
        if (!ui.has?.('map')) ui.registerScreen('map', screen);
      } else {
        // no UI system: own full-screen layer, own hotkey, own toasts
        this.standalone = true;
        const host = el('div', 'ms-standalone');
        (document.getElementById('ui') || document.body).appendChild(host);
        this._host = host;
        this.build(host);
        this._offToast = game.events.on('toast', (p) => p && this._toast(p.text, p.ms));
      }
    };
    if (game.initialized) attach();
    else game.events.once('booted', attach);
  }

  // ------------------------------------------------------------------ DOM
  build(root) {
    if (this.built) return;
    this.built = true;
    const r = (this.root = el('div', 'ms-root'));
    this.canvas = el('canvas', 'ms-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    const title = el('div', 'ms-title', 'Map');
    title.appendChild(el('small', '', 'Greater Vancouver'));
    this._areaEl = title.lastChild;

    const side = el('div', 'ms-side');
    side.appendChild(el('div', 'ms-head', 'Destinations'));
    this.search = el('input', 'ms-search');
    this.search.type = 'text';
    this.search.placeholder = 'Search places...';
    this.search.spellcheck = false;
    this.search.autocomplete = 'off';
    this.list = el('div', 'ms-list ui-scroll');
    this.playersEl = el('div', 'ms-players');
    this.playersEl.style.display = 'none';
    side.append(this.search, this.list, this.playersEl);

    const legend = el('div', 'ms-legend');
    const leg = (css, text) => {
      const d = el('div');
      const i = el('i');
      i.style.cssText = css;
      d.append(i, document.createTextNode(text));
      legend.appendChild(d);
      return d;
    };
    leg(`background:${COL.accent};clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%)`, 'You');
    leg(`background:${GPS_COLOR};border-radius:50%;border:2px solid #fff;box-sizing:border-box`, 'Waypoint / GPS route');
    leg(`background:${COL.accent};transform:rotate(45deg) scale(.8)`, 'Landmark');
    leg('background:#c9d5ee;transform:rotate(45deg) scale(.8)', 'Destination');
    leg('background:#ff5a4d;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%)', 'Other players');
    this._legRace = leg('height:0;width:13px;border-top:2px dashed #fff', 'Race route');
    this._legRace.style.display = 'none';
    this._leg = leg; // activity layers add their rows when the data is there (_drawActivities)

    const bar = el('div', 'ms-bar');
    this.coords = el('div', 'ms-coords');
    const hints = el('div', 'ms-hints');
    for (const [k, t] of HINTS) {
      const s = el('span');
      s.append(el('b', '', k), document.createTextNode(t));
      hints.appendChild(s);
    }
    bar.append(this.coords, hints);

    const pop = (this.popup = el('div', 'ms-popup'));
    this._pName = el('h3');
    this._pSub = el('p');
    this._pCoord = el('p', 'c');
    const mk = (cls, text, key, fn) => {
      const b = el('button', 'ms-btn ' + cls, text);
      b.type = 'button';
      if (key) b.appendChild(el('kbd', '', key));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.game.events.emit('uiSound', { id: 'select' });
        fn();
      });
      return b;
    };
    this.btnTeleport = mk('b1', 'Teleport here', 'ENTER', () => this.teleportSelected());
    this.btnWaypoint = mk('b2', 'Set waypoint', 'F', () => this.waypointSelected());
    this.btnLink = mk('b3', 'Copy link', '', () => this.copyLink());
    pop.append(this._pName, this._pSub, this._pCoord, this.btnTeleport, this.btnWaypoint, this.btnLink);

    r.append(this.canvas, title, legend, bar, side, pop);
    root.appendChild(r);

    // pointer: drag pans, click selects, wheel zooms about the cursor
    const cv = this.canvas;
    let drag = null;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const m = this._ptr(e);
      drag = { x: m.x, y: m.y, moved: 0 };
      cv.setPointerCapture(e.pointerId);
      cv.classList.add('drag');
      this.fly = null;
      this.search.blur();
    });
    cv.addEventListener('pointermove', (e) => {
      this._crosshair = false;
      const m = (this._mouse = this._ptr(e));
      if (drag) {
        const dx = m.x - drag.x;
        const dy = m.y - drag.y;
        drag.x = m.x;
        drag.y = m.y;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        this.view.x -= dx / this.view.zoom;
        this.view.z -= dy / this.view.zoom;
        this._clampView();
        this._dirty = true;
      }
      this._showCoords(m.x, m.y);
    });
    const end = (e) => {
      if (!drag) return;
      const click = drag.moved < 5;
      drag = null;
      cv.classList.remove('drag');
      if (click) {
        const m = this._ptr(e);
        this._clickAt(m.x, m.y);
      }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', () => {
      drag = null;
      cv.classList.remove('drag');
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const m = this._ptr(e);
      this._zoomAbout(m.x, m.y, Math.exp(-e.deltaY * 0.0016));
    }, { passive: false });

    this.search.addEventListener('input', () => this._renderList(this.search.value));
    this.search.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        const first = this.list.querySelector('.ms-item');
        if (first) first.click();
        this.search.blur();
      } else if (e.code === 'Escape') this.search.blur();
    });
    this.list.addEventListener('click', (e) => {
      const g = e.target.closest('.ms-group');
      if (g) {
        const c = this.places.cities.find((p) => p.city === g.dataset.city && p.rank <= 2);
        if (c) this.flyTo(c.mx, c.mz, Math.max(0.05, Math.min(this.view.zoom, 0.09)));
        return;
      }
      const it = e.target.closest('.ms-item');
      const p = it && this.places.byId.get(it.dataset.id);
      if (p) {
        this.game.events.emit('uiSound', { id: 'select' });
        this.selectEntry(p, true);
      }
    });
    this.playersEl.addEventListener('click', (e) => {
      const d = e.target.closest('[data-pid]');
      const pl = d && this.game.systems.net?.players?.get(d.dataset.pid);
      if (pl?.pos) this.flyTo(pl.pos.x, pl.pos.z, Math.max(this.view.zoom, 0.3));
    });
    this._onKeyDown = (e) => {
      if (!this.shown || e.target === this.search) return;
      this._keys.add(e.code);
      if (this.standalone && !e.repeat) this._standaloneKey(e);
    };
    this._onKeyUp = (e) => this._keys.delete(e.code);
    this._renderList('');
  }

  _renderList(query) {
    if (!this.list || !this.places.loaded) return;
    const frag = document.createDocumentFragment();
    const item = (p) => {
      const d = el('div', 'ms-item k-' + p.kind, p.name);
      d.dataset.id = p.id;
      const sub = p.sub || (p.kind === 'district' || p.kind === 'city' ? p.kind : '');
      if (sub) d.appendChild(el('small', '', sub));
      if (this.sel && this.sel.entry === p) d.classList.add('sel');
      return d;
    };
    const q = query.trim();
    if (q) {
      const hits = this.places.search(q, 60);
      if (!hits.length) frag.appendChild(el('div', 'ms-empty', 'No place matches "' + q + '"'));
      const byCity = new Map(); // insertion order = order of each city's best hit
      for (const p of hits) {
        const key = p.city || '';
        if (!byCity.has(key)) byCity.set(key, []);
        byCity.get(key).push(p);
      }
      for (const [city, entries] of byCity) {
        const g = el('div', 'ms-group', city || 'Elsewhere');
        g.dataset.city = city;
        g.appendChild(el('span', '', String(entries.length)));
        frag.appendChild(g);
        for (const p of entries) frag.appendChild(item(p));
      }
    } else {
      for (const grp of this.places.groups) {
        const g = el('div', 'ms-group', grp.city);
        g.dataset.city = grp.city;
        g.appendChild(el('span', '', String(grp.entries.length)));
        frag.appendChild(g);
        for (const p of grp.entries) frag.appendChild(item(p));
      }
      if (!this.places.groups.length) frag.appendChild(el('div', 'ms-empty', 'No destinations (data/places.json missing)'));
    }
    this.list.replaceChildren(frag);
  }

  _renderPlayers() {
    const players = this.game.systems.net?.players;
    const n = players ? players.size : 0;
    const key = n ? [...players.values()].map((p) => p.id + p.name).join('|') : '';
    if (key === this._playersKey) return;
    this._playersKey = key;
    this.playersEl.style.display = n ? '' : 'none';
    if (!n) return;
    const frag = document.createDocumentFragment();
    frag.appendChild(el('b', '', 'Players online'));
    for (const p of players.values()) {
      const d = el('div');
      d.dataset.pid = p.id;
      const sw = el('i');
      sw.style.background = cssColor(p.color) || '#ff5a4d';
      d.append(sw, document.createTextNode(p.name || 'Player'));
      frag.appendChild(d);
    }
    this.playersEl.replaceChildren(frag);
  }

  // ------------------------------------------------------------------ open / close
  open(params) {
    if (this.ui) return this.ui.open('map', params);
    if (!this.standalone || this.shown) return false;
    this._host.classList.add('on');
    this.game.setPaused(true, 'map');
    this.game.input.block('map');
    this.onShow(params);
    return true;
  }

  close() {
    if (this.ui) return this.ui.close('map');
    if (!this.standalone || !this.shown) return false;
    this._host.classList.remove('on');
    this.onHide();
    this.game.setPaused(false, 'map');
    this.game.input.unblock('map');
    return true;
  }

  onShow(params) {
    this.shown = true;
    this._keys.clear();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    if (!this.tiles.ready) this.tiles.load();
    const p = readPose(this.game, this._pose);
    if (params && Number.isFinite(params.x) && Number.isFinite(params.z)) {
      this.view.x = params.x;
      this.view.z = params.z;
      if (params.zoom) this.view.zoom = params.zoom;
    } else {
      this.view.x = p.x;
      this.view.z = p.z;
      if (!this._centred) this.view.zoom = ZOOM_START;
    }
    this._centred = true;
    this.fly = null;
    if (this._legRace) this._legRace.style.display = this.game.systems.race?.routes?.length ? '' : 'none';
    this._settle = SETTLE_FRAMES;
    this._resize();
    this._clampView();
    if (params && params.select) {
      const e = this.places.byId.get(params.select);
      if (e) this.selectEntry(e, true);
    }
    this._renderPlayers();
    this._dirty = true;
  }

  onHide() {
    this.shown = false;
    this._keys.clear();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
  }

  /** Escape / B: first drop the selection, then leave. Returns true when it consumed the press. */
  onBack() {
    if (this.busy) return true;
    if (this.sel) {
      this.select(null);
      return true;
    }
    return false;
  }

  onAccept() {
    if (this.busy) return true;
    if (this.sel) this.teleportSelected();
    else this._clickAt(this._left + this._cx / this._dpr, this._top + this._cy / this._dpr); // the crosshair
    return true;
  }

  /** Screen keys. The open / close key is not here: the ui system (or update() below) owns the 'map' action. */
  onKey(code) {
    switch (code) {
      case 'KeyF': this.waypointSelected(); return true;
      case 'KeyC': this.centreOnPlayer(); return true;
      case 'Equal': case 'NumpadAdd': this.zoomStep(1); return true;
      case 'Minus': case 'NumpadSubtract': this.zoomStep(-1); return true;
      case 'Delete': this.gps?.clear(); this._dirty = true; return true;
      case 'Slash': this.search.focus(); return true;
      default: return false;
    }
  }

  onPad(button) {
    if (button === 'x') this.waypointSelected();
    else if (button === 'y') this.centreOnPlayer();
  }

  _standaloneKey(e) {
    const c = e.code;
    if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') this.onAccept();
    else if (c === 'KeyQ' || c === 'PageUp') this.zoomStep(-1);
    else if (c === 'KeyE' || c === 'PageDown') this.zoomStep(1);
    else if (!this.onKey(c)) return;
    e.preventDefault();
  }

  // ------------------------------------------------------------------ view
  /** Pointer event -> position in design px (the unit of everything in this screen). */
  _ptr(e) {
    const k = this._k || 1;
    return { x: e.clientX / k, y: e.clientY / k };
  }

  /**
   * The screen is laid out in design pixels (1280x720 reference, like the rest of the UI): the
   * root is zoomed by k = CSS px per design px, and every length in here (panel sizes, pointer
   * positions, view.zoom = design px per metre) is in design px. Only the canvas backing store
   * is in device pixels; this._dpr converts design px to canvas px.
   */
  _resize() {
    const k = clampN(this.ui?.scale || Math.min(window.innerHeight / DESIGN_H, window.innerWidth / DESIGN_MIN_W), 0.4, 6);
    if (k !== this._k) {
      this._k = k;
      this.root.style.zoom = String(k);
    }
    const r = this.canvas.getBoundingClientRect(); // CSS px
    const real = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(r.width * real));
    const h = Math.max(2, Math.round(r.height * real));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
      this._dirty = true;
    }
    const dpr = real * k;
    this._dpr = dpr;
    this._left = r.left / k;
    this._top = r.top / k;
    this._cssW = r.width / k;
    this._cssH = r.height / k;
    // the free map area is what the side panel leaves: anchor its centre
    this._cx = Math.max(60, (this._cssW - SIDE_W) / 2) * dpr;
    this._cy = (this._cssH / 2) * dpr;
    const freeW = Math.max(200, this._cssW - SIDE_W);
    this._zoomMin = Math.min(freeW / (ROI.maxX - ROI.minX + 3000), this._cssH / (ROI.maxZ - ROI.minZ + 3000));
    this._font = FONT_STACK; // "Barlow Condensed" is registered by src/ui/ui.css
  }

  _clampView() {
    const v = this.view;
    v.zoom = clampN(v.zoom, this._zoomMin || 0.01, ZOOM_MAX);
    v.x = clampN(v.x, -HALF, HALF);
    v.z = clampN(v.z, -HALF, HALF);
  }

  /** Design-px position (see _ptr) -> world x,z. */
  _toWorld(clientX, clientY, out) {
    const s = this.view.zoom;
    out.x = this.view.x + (clientX - this._left - this._cx / this._dpr) / s;
    out.z = this.view.z + (clientY - this._top - this._cy / this._dpr) / s;
    return out;
  }

  _zoomAbout(clientX, clientY, factor) {
    const before = this._toWorld(clientX, clientY, { x: 0, z: 0 });
    this.view.zoom = clampN(this.view.zoom * factor, this._zoomMin, ZOOM_MAX);
    const after = this._toWorld(clientX, clientY, { x: 0, z: 0 });
    this.view.x += before.x - after.x;
    this.view.z += before.z - after.z;
    this.fly = null;
    this._clampView();
    this._dirty = true;
  }

  zoomStep(dir) {
    const f = dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    this.fly = { x: this.view.x, z: this.view.z, zoom: clampN((this.fly?.zoom ?? this.view.zoom) * f, this._zoomMin, ZOOM_MAX) };
  }

  flyTo(x, z, zoom) {
    this.fly = { x, z, zoom: clampN(zoom ?? this.view.zoom, this._zoomMin || 0.01, ZOOM_MAX) };
  }

  centreOnPlayer() {
    const p = readPose(this.game, this._pose);
    this.flyTo(p.x, p.z, Math.max(this.view.zoom, ZOOM_START));
  }

  _showCoords(clientX, clientY) {
    const w = this._toWorld(clientX, clientY, { x: 0, z: 0 });
    const ll = xzToLL(w.x, w.z);
    this.coords.textContent = `${ll.lat.toFixed(5)}° N  ${(-ll.lon).toFixed(5)}° W    X ${Math.round(w.x)}  Z ${Math.round(w.z)}`;
  }

  // ------------------------------------------------------------------ selection
  selectEntry(p, fly) {
    this.select({ x: p.mx, z: p.mz, tx: p.x, tz: p.z, yaw: p.yaw, name: p.name, entry: p,
      sub: [p.sub, p.city && p.city !== p.name ? p.city : ''].filter(Boolean).join(' · ') });
    if (fly) this.flyTo(p.mx, p.mz, Math.max(this.view.zoom, p.kind === 'city' ? 0.06 : 0.22));
  }

  select(sel) {
    this.sel = sel;
    this._dirty = true;
    if (!this.built) return;
    for (const d of this.list.querySelectorAll('.ms-item.sel')) d.classList.remove('sel');
    if (!sel) {
      this.popup.classList.remove('on');
      return;
    }
    if (sel.entry) this.list.querySelector(`.ms-item[data-id="${sel.entry.id}"]`)?.classList.add('sel');
    const ll = xzToLL(sel.tx, sel.tz);
    const me = readPose(this.game, this._pose);
    const dist = Math.hypot(sel.tx - me.x, sel.tz - me.z);
    this._pName.textContent = sel.name;
    this._pSub.textContent = sel.sub || '';
    this._pSub.style.display = sel.sub ? '' : 'none';
    this._pCoord.textContent = `${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)} · ${fmtDist(dist, this.game.settings.get('units'))} away`;
    this.popup.classList.add('on');
  }

  _clickAt(clientX, clientY) {
    if (this.busy) return;
    const px = (clientX - this._left) * this._dpr;
    const py = (clientY - this._top) * this._dpr;
    let best = null;
    let bd = (PICK_PX * this._dpr) ** 2;
    for (const h of this._hits) {
      const d = (h.x - px) ** 2 + (h.y - py) ** 2;
      if (d < bd) {
        bd = d;
        best = h.entry;
      }
    }
    this.game.events.emit('uiSound', { id: 'tick' });
    if (best) {
      this.selectEntry(best, false);
      return;
    }
    const w = this._toWorld(clientX, clientY, { x: 0, z: 0 });
    w.x = clampN(w.x, ROI.minX, ROI.maxX);
    w.z = clampN(w.z, ROI.minZ, ROI.maxZ);
    const road = this.game.world.nearestRoad(w.x, w.z, 60);
    const area = this.places.areaAt(w.x, w.z);
    this.select({ x: w.x, z: w.z, tx: w.x, tz: w.z, yaw: null, entry: null,
      name: road?.edge?.name || 'Map point', sub: area ? [area.name, area.city !== area.name ? area.city : ''].filter(Boolean).join(' · ') : '' });
  }

  waypointSelected() {
    const s = this.sel;
    const gps = this.gps;
    if (!s || !gps) return;
    gps.setDestination(s.tx, s.tz, { name: s.name });
    this.game.events.emit('toast', { text: `Waypoint set: ${s.name}`, kind: 'info' });
    this.select(null);
  }

  async copyLink() {
    const s = this.sel;
    if (!s) return;
    const ll = xzToLL(s.tx, s.tz);
    let url = `${location.origin}${location.pathname}?lat=${ll.lat.toFixed(5)}&lon=${ll.lon.toFixed(5)}`;
    if (s.yaw != null) url += `&yaw=${Math.round((s.yaw * 180) / Math.PI)}`;
    this.lastLink = url;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const ta = el('textarea');
      ta.value = url;
      ta.style.cssText = 'position:fixed;left:-999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    this.game.events.emit('toast', ok ? { text: 'Link copied to the clipboard', kind: 'good' } : { text: url, kind: 'info', ms: 9000 });
  }

  // ------------------------------------------------------------------ teleport
  teleportSelected() {
    const s = this.sel;
    if (!s || this.busy) return null;
    return this.teleportTo({ x: s.tx, z: s.tz, yaw: s.yaw, name: s.name });
  }

  _fade(to, ms) {
    const pipe = this.game.pipeline;
    if (typeof pipe?.fadeTo === 'function') {
      const r = pipe.fadeTo(to, ms / 1000);
      return Promise.race([Promise.resolve(r), sleep(ms + 400)]).then(() => sleep(r && r.then ? 0 : ms));
    }
    const u = pipe?.post?.uFade;
    if (!u) return Promise.resolve();
    const from = u.value;
    const t0 = performance.now();
    return new Promise((resolve) => {
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        u.value = from + (to - from) * k;
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      step();
    });
  }

  /** Nearest road node of the whole-region nav graph (works before the area has streamed in). */
  _navSnap(x, z) {
    const nav = this.gps?.nav;
    if (!nav || typeof nav.nearestNode !== 'function') return null;
    try {
      let n = nav.nearestNode(x, z);
      if (typeof n === 'number' && n >= 0 && typeof nav.nodeXZ === 'function') n = nav.nodeXZ(n);
      const nx = n?.x ?? n?.[0];
      const nz = n?.z ?? n?.[1];
      return Number.isFinite(nx) && Number.isFinite(nz) ? { x: nx, z: nz } : null;
    } catch {
      return null;
    }
  }

  /** Final placement once roads around the target are loaded: on a lane, facing along the road. */
  _roadSnap(x, z, yawHint, radius) {
    const world = this.game.world;
    let r = world.nearestRoad(x, z, radius);
    if (!r) return null;
    // A service lane (ferry holding lanes, parking aisles) is a poor arrival spot: prefer a through road
    // when one is not much further away (Tsawwassen terminal: holding lane 27 m, Ferry Causeway 60 m).
    if (r.edge?.cls === SERVICE_CLS) {
      const main = world.nearestRoad(x, z, Math.min(radius, r.dist + PREFER_MAIN_EXTRA), (e) => e.cls !== SERVICE_CLS);
      if (main) r = main;
    }
    let yaw = r.yaw ?? yawHint ?? 0;
    let dir = 1;
    const e = r.edge;
    const oneway = !!(e && e.flags & 1);
    if (!oneway && yawHint != null && Math.abs(wrapAngle(yawHint - yaw)) > Math.PI / 2) {
      yaw += Math.PI;
      dir = -1;
    }
    let off = 0;
    if (e) {
      const lanes = dir > 0 ? e.lanesF : e.lanesB;
      try {
        if (lanes > 0 && world.roads?.laneOffset) off = world.roads.laneOffset(e, dir, 0);
        else if (!oneway && e.width) off = e.width / 4;
      } catch {
        off = 0;
      }
      if (!Number.isFinite(off)) off = 0;
      if (e.width) off = clampN(off, -e.width / 2 + 1.3, e.width / 2 - 1.3);
    }
    return { x: r.x + Math.cos(yaw) * off, z: r.z + Math.sin(yaw) * off, yaw: wrapAngle(yaw) };
  }

  _moveFlycam(x, z, yaw) {
    const g = this.game;
    if (!g.flycam?.active) return;
    const cam = g.camera;
    const alt = Math.max(20, cam.position.y - g.world.heightAt(cam.position.x, cam.position.z));
    cam.position.set(x, Math.max(0, g.world.heightAt(x, z)) + alt, z);
    if (yaw != null && g.flycam.state) g.flycam.state.yaw = yaw;
    g.focus.set(x, cam.position.y, z);
  }

  async teleportTo(t) {
    if (this.busy) return false;
    const g = this.game;
    this.busy = true;
    g.setPaused(true, 'teleport'); // the simulation holds still while the destination streams in
    try {
      if (this.shown) this.close();
      this.select(null);
      await this._fade(1, FADE_OUT_MS);
      const ox = clampN(t.x, ROI.minX, ROI.maxX);
      const oz = clampN(t.z, ROI.minZ, ROI.maxZ);
      let x = ox;
      let z = oz;
      let yaw = t.yaw ?? readPose(g, this._pose).yaw;
      // before the area has streamed in only an already loaded road or the nav graph can help
      const pre = this._roadSnap(ox, oz, t.yaw, PRE_SNAP_RADIUS) ?? this._navSnap(ox, oz);
      if (pre && Math.hypot(pre.x - x, pre.z - z) < 4000) {
        x = pre.x;
        z = pre.z;
        if (pre.yaw != null) yaw = pre.yaw;
      }
      g.teleport(x, z, yaw);
      this._moveFlycam(x, z, yaw);
      // let the streamers see the new focus, then wait for the physics-critical data
      await sleep(250);
      const t0 = performance.now();
      while (!g.world.readyAround(x, z, READY_RADIUS) && performance.now() - t0 < READY_TIMEOUT_MS) await sleep(100);
      const fin = this._roadSnap(ox, oz, t.yaw ?? yaw, SNAP_RADIUS);
      if (fin && (Math.hypot(fin.x - x, fin.z - z) > 0.5 || Math.abs(wrapAngle(fin.yaw - yaw)) > 0.02)) {
        x = fin.x;
        z = fin.z;
        yaw = fin.yaw;
        g.teleport(x, z, yaw);
        this._moveFlycam(x, z, yaw);
      }
      this.lastTeleport = { x, z, yaw, waitedMs: Math.round(performance.now() - t0) };
      g.events.emit('toast', { text: t.name ? `Teleported: ${t.name}` : 'Teleported', kind: 'good' });
      return true;
    } catch (err) {
      console.error('[map] teleport failed', err);
      return false;
    } finally {
      g.setPaused(false, 'teleport');
      this.busy = false;
      await this._fade(0, FADE_IN_MS);
    }
  }

  _toast(text, ms) {
    this._toastEl?.remove();
    const t = (this._toastEl = el('div', 'ms-toast', text));
    (document.getElementById('ui') || document.body).appendChild(t);
    setTimeout(() => t.remove(), ms > 0 ? ms : 2600);
  }

  // ------------------------------------------------------------------ frame
  /** Called by the UI system for the top screen, or by our own update() when standalone. */
  tick(dt) {
    if (!this.shown || this._tickFrame === this.game.time.frame) return;
    this._tickFrame = this.game.time.frame;
    if (this._settle > 0) {
      // the first frames after opening: the screen may still be laying out
      this._settle--;
      this._resize();
      this._clampView();
    }
    const v = this.view;
    const k = this._keys;
    // keys + gamepad
    let px = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let pz = (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0) - (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0);
    let zoomIn = 0;
    const pad = this.game.input.pad;
    if (pad) {
      const dz = (a) => (Math.abs(a) > 0.18 ? a : 0);
      px += dz(pad.axes[0] || 0);
      pz += dz(pad.axes[1] || 0);
      zoomIn += (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0) - dz(pad.axes[3] || 0);
    }
    if (px || pz) {
      v.x += (px * PAN_SPEED * dt) / v.zoom;
      v.z += (pz * PAN_SPEED * dt) / v.zoom;
      this.fly = null;
      this._crosshair = true;
      this._clampView();
      this._dirty = true;
    }
    if (zoomIn) {
      v.zoom = clampN(v.zoom * Math.exp(zoomIn * 1.6 * dt), this._zoomMin, ZOOM_MAX);
      this._dirty = true;
    }
    if (this.fly) {
      const f = this.fly;
      const a = damp(9, dt);
      v.x += (f.x - v.x) * a;
      v.z += (f.z - v.z) * a;
      v.zoom *= Math.exp(Math.log(f.zoom / v.zoom) * a);
      if (Math.hypot(f.x - v.x, f.z - v.z) * v.zoom < 0.5 && Math.abs(Math.log(f.zoom / v.zoom)) < 0.004) {
        v.x = f.x;
        v.z = f.z;
        v.zoom = f.zoom;
        this.fly = null;
      }
      this._clampView();
      this._dirty = true;
    }
    this._slowTimer += dt;
    if (this._slowTimer > 0.5) {
      this._slowTimer = 0;
      this._resize();
      this._renderPlayers();
      if (this.game.systems.net?.players?.size) this._dirty = true; // remote cars keep moving while we are paused
    }
    if (this.tiles.version !== this._tilesV || (this.gps?.version ?? 0) !== this._gpsV) this._dirty = true;
    this._drawTimer += dt;
    if (this._dirty && this._drawTimer >= 1 / REDRAW_HZ) {
      this._drawTimer = 0;
      this._dirty = false;
      this._tilesV = this.tiles.version;
      this._gpsV = this.gps?.version ?? 0;
      this._draw();
    }
  }

  update(dt) {
    if (!oncePerFrame(this, this.game)) return;
    if (!this.standalone) return;
    const g = this.game;
    if (g.input.pressed('map') && (g.mode === 'roam' || g.mode === 'race') && !this.busy) {
      if (this.shown) this.close();
      else this.open();
    } else if (this.shown && g.input.pressed('uiBack') && !this.onBack()) this.close();
    this.tick(dt);
  }

  _draw() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const dpr = this._dpr;
    const v = this.view;
    const scale = v.zoom * dpr;
    const ax = this._cx;
    const ay = this._cy;
    const X = (wx) => ax + (wx - v.x) * scale;
    const Y = (wz) => ay + (wz - v.z) * scale;
    const font = this._font;
    const hits = this._hits;
    hits.length = 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.tiles.ready ? this.tiles.voidColor : COL.bg;
    ctx.fillRect(0, 0, W, H);
    const tv = this._tv;
    tv.cx = v.x;
    tv.cz = v.z;
    tv.ax = ax;
    tv.ay = ay;
    tv.scale = scale;
    tv.w = W;
    tv.h = H;
    const level = this.tiles.draw(ctx, tv);
    const minX = v.x - ax / scale;
    const maxX = v.x + (W - ax) / scale;
    const minZ = v.z - ay / scale;
    const maxZ = v.z + (H - ay) / scale;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (level < 0) {
      // no basemap yet: grid + region outline so the map is still usable
      const step = v.zoom > 0.2 ? 512 : v.zoom > 0.04 ? 2048 : 8192;
      ctx.strokeStyle = COL.grid;
      ctx.lineWidth = dpr;
      ctx.beginPath();
      for (let x = Math.ceil(minX / step) * step; x <= maxX; x += step) {
        ctx.moveTo(Math.round(X(x)) + 0.5, 0);
        ctx.lineTo(Math.round(X(x)) + 0.5, H);
      }
      for (let z = Math.ceil(minZ / step) * step; z <= maxZ; z += step) {
        ctx.moveTo(0, Math.round(Y(z)) + 0.5);
        ctx.lineTo(W, Math.round(Y(z)) + 0.5);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,196,0,.5)';
      ctx.setLineDash([8 * dpr, 6 * dpr]);
      ctx.strokeRect(X(ROI.minX), Y(ROI.minZ), (ROI.maxX - ROI.minX) * scale, (ROI.maxZ - ROI.minZ) * scale);
      ctx.setLineDash([]);
    }
    if ((level < 0 || level < this.tiles.levelFor(scale) - 1) && v.zoom > 0.1) this._drawRoads(ctx, X, Y, minX, maxX, minZ, maxZ, dpr);
    this._drawRaceRoutes(ctx, X, Y, dpr);

    // GPS route
    const gps = this.gps;
    const route = gps?.route;
    if (route) {
      const { pts, cum } = route;
      ctx.beginPath();
      ctx.moveTo(X(pts[0]), Y(pts[1]));
      for (let i = 1; i < cum.length; i++) ctx.lineTo(X(pts[2 * i]), Y(pts[2 * i + 1]));
      ctx.strokeStyle = COL.navy;
      ctx.lineWidth = 8 * dpr;
      ctx.stroke();
      ctx.strokeStyle = GPS_COLOR;
      ctx.lineWidth = 4.5 * dpr;
      if (route.straight) ctx.setLineDash([12 * dpr, 9 * dpr]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this._drawActivities(ctx, X, Y, W, H, dpr);
    this._drawLabels(ctx, X, Y, W, H, dpr, font, hits);

    // waypoint
    const d = gps?.destination;
    if (d) {
      const x = X(d.x);
      const y = Y(d.z);
      ctx.beginPath();
      ctx.arc(x, y, 8 * dpr, 0, 6.2832);
      ctx.fillStyle = GPS_COLOR;
      ctx.fill();
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = COL.navy;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 3 * dpr, 0, 6.2832);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }

    // remote players
    const players = this.game.systems.net?.players;
    if (players && players.size) {
      ctx.font = `italic 700 ${Math.round(13 * dpr)}px ${font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const pl of players.values()) {
        if (!pl.pos || pl.id === this.game.systems.net.id) continue;
        const x = X(pl.pos.x);
        const y = Y(pl.pos.z);
        this._arrow(ctx, x, y, typeof pl.yaw === 'number' ? pl.yaw : quatYaw(pl.quat), 9 * dpr, cssColor(pl.color) || '#ff5a4d', '#fff', 2 * dpr);
        if (pl.name) {
          ctx.lineWidth = 4 * dpr;
          ctx.strokeStyle = COL.navy;
          ctx.strokeText(pl.name, x, y - 12 * dpr);
          ctx.fillStyle = '#fff';
          ctx.fillText(pl.name, x, y - 12 * dpr);
        }
      }
    }

    // you
    const me = readPose(this.game, this._pose);
    this._arrow(ctx, X(me.x), Y(me.z), me.yaw, 12 * dpr, COL.accent, '#fff', 4.4 * dpr);
    this._arrow(ctx, X(me.x), Y(me.z), me.yaw, 12 * dpr, COL.accent, COL.navy, 2.4 * dpr);

    // selection ring
    const s = this.sel;
    if (s) {
      const x = X(s.x);
      const y = Y(s.z);
      ctx.lineWidth = 6 * dpr;
      ctx.strokeStyle = COL.navy;
      ctx.beginPath();
      ctx.arc(x, y, 13 * dpr, 0, 6.2832);
      ctx.stroke();
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      if (Math.hypot(s.tx - s.x, s.tz - s.z) * scale > 10 * dpr) {
        // road point that a teleport / waypoint really uses
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(X(s.tx), Y(s.tz));
        ctx.setLineDash([4 * dpr, 4 * dpr]);
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fff';
        ctx.fillRect(X(s.tx) - 3 * dpr, Y(s.tz) - 3 * dpr, 6 * dpr, 6 * dpr);
      }
      this._placePopup(x / dpr, y / dpr);
    }

    if (this._crosshair) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(ax + dx * 7 * dpr, ay + dy * 7 * dpr);
        ctx.lineTo(ax + dx * 18 * dpr, ay + dy * 18 * dpr);
      }
      ctx.stroke();
    }
    this._drawScaleBar(ctx, H, dpr, scale, font);
    if (!this._mouse) this._showCoords(this._left + ax / dpr, this._top + ay / dpr);
  }

  _placePopup(x, y) {
    const pw = 250;
    const ph = this.popup.offsetHeight || 190;
    const freeW = this._cssW - SIDE_W;
    let left = x + 22;
    if (left + pw > freeW - 10) left = x - pw - 22;
    left = clampN(left, 10, Math.max(10, freeW - pw - 10));
    const top = clampN(y - ph / 2, 86, Math.max(86, this._cssH - ph - 52));
    this.popup.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
  }

  /**
   * Activity layers of game.systems.activities.mapLayers(): [{id, label, color, items: [{x, z, name, done?}]}]
   * (speed traps, courier jobs, city tours, umbrellas). One dot per item, a legend row per layer; a click on
   * the row hides / shows the layer.
   */
  _drawActivities(ctx, X, Y, W, H, dpr) {
    const act = this.game.systems.activities;
    if (!act || typeof act.mapLayers !== 'function') return;
    const now = performance.now();
    if (!this._actLayers || now - this._actT > ACT_REFRESH_MS) {
      this._actT = now;
      this._actLayers = act.mapLayers() || [];
      if (!this._actOff) this._actOff = new Set();
      if (!this._actLegend && this._actLayers.length && this._leg) {
        this._actLegend = true;
        for (const layer of this._actLayers) {
          const row = this._leg(`background:${layer.color};border-radius:50%;border:1px solid ${COL.navy};box-sizing:border-box`, layer.label);
          row.style.cursor = 'pointer';
          row.style.pointerEvents = 'auto';
          row.title = 'Click to hide or show';
          row.addEventListener('click', (e) => {
            e.stopPropagation();
            const off = !this._actOff.has(layer.id);
            if (off) this._actOff.add(layer.id);
            else this._actOff.delete(layer.id);
            row.style.opacity = off ? '0.4' : '';
            this._dirty = true;
          });
        }
      }
    }
    const m = 8 * dpr;
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = COL.navy;
    for (const layer of this._actLayers) {
      if (this._actOff.has(layer.id)) continue;
      ctx.fillStyle = layer.color;
      const items = layer.items;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const x = X(it.x);
        const y = Y(it.z);
        if (x < -m || y < -m || x > W + m || y > H + m) continue;
        ctx.globalAlpha = it.done ? 0.35 : 1;
        ctx.beginPath();
        ctx.arc(x, y, (it.done ? 3 : 4.5) * dpr, 0, 6.2832);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawScaleBar(ctx, H, dpr, scale, font) {
    const units = this.game.settings.get('units') === 'mph';
    const steps = units ? [80.4672, 160.934, 402.336, 804.672, 1609.344, 3218.69, 8046.72, 16093.4]
      : [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const names = units ? ['1/20 mi', '1/10 mi', '1/4 mi', '1/2 mi', '1 mi', '2 mi', '5 mi', '10 mi']
      : ['50 m', '100 m', '200 m', '500 m', '1 km', '2 km', '5 km', '10 km', '20 km'];
    let i = 0;
    while (i < steps.length - 1 && steps[i] * scale < 90 * dpr) i++;
    const w = steps[i] * scale;
    const x = 210 * dpr;
    const y = H - 64 * dpr;
    ctx.fillStyle = COL.navy;
    ctx.fillRect(x - 2 * dpr, y - 2 * dpr, w + 4 * dpr, 9 * dpr);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, y, w, 5 * dpr);
    ctx.fillStyle = COL.accent;
    ctx.fillRect(x, y, w / 2, 5 * dpr);
    ctx.font = `italic 800 ${Math.round(14 * dpr)}px ${font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = COL.navy;
    ctx.strokeText(names[i], x, y - 5 * dpr);
    ctx.fillStyle = '#fff';
    ctx.fillText(names[i], x, y - 5 * dpr);
  }

  _drawRoads(ctx, X, Y, minX, maxX, minZ, maxZ, dpr) {
    const edges = this.game.world.roads?.edges;
    if (!edges || !edges.size) return;
    const paths = [new Path2D(), new Path2D()];
    for (const e of edges.values()) {
      const pts = e.pts;
      if (!pts || pts.length < 6) continue;
      const m = e.len || 250;
      if (pts[0] < minX - m || pts[0] > maxX + m || pts[2] < minZ - m || pts[2] > maxZ + m) continue;
      const path = paths[e.cls <= 4 || e.cls === 7 ? 0 : 1];
      path.moveTo(X(pts[0]), Y(pts[2]));
      for (let i = 3; i < pts.length; i += 3) path.lineTo(X(pts[i]), Y(pts[i + 2]));
    }
    const z = this.view.zoom;
    ctx.strokeStyle = 'rgba(8,14,30,.8)';
    ctx.lineWidth = (Math.max(2, 7 * z) + 2) * dpr;
    ctx.stroke(paths[1]);
    ctx.lineWidth = (Math.max(3, 12 * z) + 2) * dpr;
    ctx.stroke(paths[0]);
    ctx.strokeStyle = '#a9b6c6';
    ctx.lineWidth = Math.max(2, 7 * z) * dpr;
    ctx.stroke(paths[1]);
    ctx.strokeStyle = '#f2e2a4';
    ctx.lineWidth = Math.max(3, 12 * z) * dpr;
    ctx.stroke(paths[0]);
  }

  _drawRaceRoutes(ctx, X, Y, dpr) {
    const race = this.game.systems.race;
    const routes = race?.routes;
    if (!Array.isArray(routes) || this.view.zoom < 0.02) return;
    ctx.beginPath();
    for (const r of routes) {
      if (!r) continue;
      if (r.path && r.path.length >= 4) {
        // shared-wave2 C.1: flat [x,z,...] every 4 m
        const f = r.path;
        ctx.moveTo(X(f[0]), Y(f[1]));
        for (let i = 8; i < f.length; i += 8) ctx.lineTo(X(f[i]), Y(f[i + 1]));
        if (r.type === 'circuit') ctx.closePath();
      } else if (Array.isArray(r.points) && r.points.length >= 2) {
        const pts = r.points;
        for (let i = 0; i < pts.length; i += 3) {
          const q = pts[i];
          if (i === 0) ctx.moveTo(X(q[0]), Y(q[2] ?? q[1]));
          else ctx.lineTo(X(q[0]), Y(q[2] ?? q[1]));
        }
      }
    }
    ctx.strokeStyle = 'rgba(8,14,30,.55)';
    ctx.lineWidth = 4 * dpr;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.8 * dpr;
    ctx.setLineDash([7 * dpr, 5 * dpr]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawLabels(ctx, X, Y, W, H, dpr, font, hits) {
    const zoom = this.view.zoom;
    const boxes = [];
    const free = (x0, y0, x1, y1) => {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false;
      }
      boxes.push([x0, y0, x1, y1]);
      return true;
    };
    const text = (str, x, y, fill, lw) => {
      ctx.lineWidth = lw;
      ctx.strokeStyle = COL.navy;
      ctx.strokeText(str, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(str, x, y);
    };
    const on = (p) => {
      const x = X(p.mx);
      const y = Y(p.mz);
      return x > -150 * dpr && x < W + 150 * dpr && y > -40 * dpr && y < H + 40 * dpr;
    };
    ctx.textBaseline = 'middle';
    const selEntry = this.sel?.entry;

    // cities
    ctx.textAlign = 'center';
    if (!this._citiesSorted && this.places.loaded) {
      this._citiesSorted = [...this.places.cities].sort((a, b) => a.rank - b.rank || (b.pop || 0) - (a.pop || 0));
    }
    const cities = this._citiesSorted || [];
    for (const p of cities) {
      if (zoom < RANK_ZOOM[p.rank] || (zoom > CITY_HIDE_ZOOM && p !== selEntry) || !on(p)) continue;
      const size = Math.round(CITY_PX[p.rank] * dpr * (zoom > 0.06 ? 1.15 : 1));
      ctx.font = `italic 800 ${size}px ${font}`;
      const str = p.name.toUpperCase();
      const w = ctx.measureText(str).width + 8 * dpr;
      const x = X(p.mx);
      const y = Y(p.mz);
      if (!free(x - w / 2, y - size * 0.6, x + w / 2, y + size * 0.6)) continue;
      text(str, x, y, '#fff', Math.max(3, size * 0.24));
      hits.push({ x, y, entry: p });
    }

    // destinations and landmarks. Markers first (hidden only under a city name), then their
    // labels by rank wherever no other label or marker is in the way.
    ctx.textAlign = 'left';
    const spots = this.places.spots;
    const shown = this._shown || (this._shown = []);
    shown.length = 0;
    const cityBoxes = boxes.length;
    for (let i = 0; i < spots.length; i++) {
      const p = spots[i];
      const isSel = p === selEntry;
      if ((zoom < RANK_ZOOM[Math.max(0, p.rank - 1)] && !isSel) || !on(p)) continue;
      const x = X(p.mx);
      const y = Y(p.mz);
      let covered = false;
      for (let b = 0; b < cityBoxes && !covered; b++) {
        const c = boxes[b];
        covered = x > c[0] && x < c[2] && y > c[1] && y < c[3];
      }
      if (covered && !isSel) continue;
      const r = (p.kind === 'landmark' ? 5.5 : 4.5) * dpr;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.lineWidth = 2.6 * dpr;
      ctx.strokeStyle = COL.navy;
      ctx.stroke();
      ctx.fillStyle = p.kind === 'landmark' ? COL.accent : '#c9d5ee';
      ctx.fill();
      hits.push({ x, y, entry: p });
      boxes.push([x - r, y - r, x + r, y + r]);
      if (zoom >= RANK_ZOOM[p.rank] || isSel) shown.push(p);
    }
    shown.sort((a, b) => (b === selEntry) - (a === selEntry) || a.rank - b.rank);
    const lsize = Math.round(14 * dpr);
    ctx.font = `700 ${lsize}px ${font}`;
    for (let i = 0; i < shown.length; i++) {
      const p = shown[i];
      const x = X(p.mx);
      const y = Y(p.mz);
      const r = (p.kind === 'landmark' ? 5.5 : 4.5) * dpr;
      const w = ctx.measureText(p.name).width;
      if (!free(x + r + 2 * dpr, y - lsize * 0.6, x + r + 7 * dpr + w, y + lsize * 0.6)) continue;
      text(p.name, x + r + 5 * dpr, y + dpr, p.kind === 'landmark' ? '#ffe27a' : '#fff', 3.6 * dpr);
    }

    // districts
    ctx.textAlign = 'center';
    const dist = this.places.districts;
    const size = Math.round(13 * dpr);
    ctx.font = `600 ${size}px ${font}`;
    for (let pass = 3; pass <= 4; pass++) {
      if (zoom < RANK_ZOOM[pass]) break;
      for (let i = 0; i < dist.length; i++) {
        const p = dist[i];
        if (p.rank !== pass || !on(p)) continue;
        const str = p.name.toUpperCase();
        const w = ctx.measureText(str).width + 10 * dpr;
        const x = X(p.mx);
        const y = Y(p.mz);
        if (!free(x - w / 2, y - size * 0.65, x + w / 2, y + size * 0.65)) continue;
        text(str, x, y, COL.district, 3.4 * dpr);
        hits.push({ x, y, entry: p });
      }
    }
  }

  _arrow(ctx, x, y, ang, r, fill, stroke, lw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.25);
    ctx.lineTo(r * 0.86, r * 0.9);
    ctx.lineTo(0, r * 0.42);
    ctx.lineTo(-r * 0.86, r * 0.9);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = lw * 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }

  stats() {
    return { open: this.shown, standalone: this.standalone, zoom: Math.round(this.view.zoom * 1000) / 1000, busy: this.busy };
  }

  dispose() {
    this._offToast?.();
    if (this.shown) this.onHide();
    this._host?.remove();
  }
}

const instances = new WeakMap();
let active = null; // instance behind the exported screen definition

/** System factory (one instance per game). */
export function create(game) {
  let m = instances.get(game);
  if (!m) {
    m = new MapScreen(game);
    instances.set(game, m);
  }
  return m;
}

/** ui.registerScreen('map', screen) */
export const screen = {
  pausesGame: true,
  hidesHud: true,
  blocksInput: true,
  dim: false,
  hotkey: 'map',
  create(root, game, ui) {
    active = create(game);
    active.ui = ui;
    active.init();
    active.build(root);
  },
  onShow(params) {
    active?.onShow(params);
  },
  onHide() {
    active?.onHide();
  },
  update(dt) {
    active?.tick(dt);
  },
  onBack() {
    return active ? active.onBack() : false;
  },
  onAccept() {
    return active ? active.onAccept() : undefined;
  },
  onTab(dir) {
    active?.zoomStep(dir);
  },
  onKey(code) {
    return active ? active.onKey(code) : false;
  },
  onMove() {},
  onPad(button) {
    active?.onPad(button);
  },
};
export default screen;

/** For screen registries that call a function: registers the map screen with the UI system. */
export function register(ui, game) {
  const m = create(game);
  m.ui = ui;
  active = m;
  if (!ui.has?.('map')) ui.registerScreen('map', screen);
  m.init();
  return m;
}
