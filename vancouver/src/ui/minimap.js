// HUD minimap: heading-up canvas-2D map in a PS2-style frame.
//
// System 'minimap' (game.systems.minimap):
//   minimap.street / minimap.area {name, kind, city}   current values of the events below
//   minimap.el                                         wrapper element (.mm-wrap)
// Emits (ARCHITECTURE 6.2), checked at ~2 Hz and sent on change:
//   'streetChanged' {name}                 name of the road under the player ('' off-road)
//   'areaChanged'   {name, kind, city}     nearest district / city of data/places.json
//
// Mounts into #hud-minimap (owned by the HUD) as soon as that element exists; until then, and
// when the UI system is not loaded, it lives in its own bottom-left box inside #ui.
// Shows: basemap tiles (mapTiles.js) or, where those are missing / too coarse, the loaded road
// edges; GPS route + waypoint; race route + checkpoints; landmarks; traffic; remote players;
// the player arrow and a north marker. The view widens with speed. Redraws at most 30 times a second.
import { getMapTiles } from './mapTiles.js';
import { getPlaces, ensureMapUi, oncePerFrame, readPose } from './places.js';
import { GPS_COLOR } from './gps.js';
import { smoothstep, damp } from '../core/geo.js';

const DEFAULT_SIZE = 212; // CSS px when the host does not dictate a size
const MIN_HOST_SIZE = 64; // CSS px: a smaller #hud-minimap is treated as "not sized by the HUD"
const REDRAW_HZ = 30;
const CONTEXT_HZ = 2; // street / area events
const STREET_LEVEL_DY = 4; // m: a road this far above / below the car is on another level
const RANGE_SLOW = 190; // metres from the player to the top edge when standing still
const RANGE_FAST = 520; // ... at RANGE_FAST_SPEED
const RANGE_FAST_SPEED = 52; // m/s (~190 km/h)
const ANCHOR_Y = 0.63; // player sits below the centre: more map ahead
const CHAMFER = 0.13; // cut corners, fraction of the size
const STREET_SNAP = 45; // m: how far from a road still counts as "on" it
const COL = {
  navy: '#0b1020', accent: '#ffc400', bg: '#1b2a44', grid: 'rgba(120,160,220,.16)',
  roadMajor: '#f2e2a4', roadMid: '#dfe6ee', roadMinor: '#a9b6c6', roadCase: 'rgba(8,14,30,.85)',
  traffic: '#e9eef5', landmark: '#ffc400', race: '#ffffff', checkpoint: '#ffc400',
};
const FONT_STACK = '"Barlow Condensed","Oswald","Arial Narrow",Impact,sans-serif';

const CSS = `
.mm-fallback{position:fixed;left:calc(var(--u,1px)*24);bottom:calc(var(--u,1px)*24);width:calc(var(--u,1px)*${DEFAULT_SIZE});
  height:calc(var(--u,1px)*${DEFAULT_SIZE});pointer-events:none;z-index:5}
.mm-wrap{position:relative;width:100%;height:100%;pointer-events:none;filter:drop-shadow(4px 5px 0 rgba(0,0,0,.42))}
.mm-wrap.mm-self{width:calc(var(--u,1px)*${DEFAULT_SIZE});height:calc(var(--u,1px)*${DEFAULT_SIZE})}
.mm-wrap canvas{display:block;width:100%;height:100%}
.mm-wrap.off{display:none}
`;

class Minimap {
  constructor(game) {
    this.game = game;
    this.name = 'minimap';
    this.street = '';
    this.area = null;
    this.el = null;
    this.range = RANGE_SLOW;
    this._areaName = '';
    this._drawTimer = 1;
    this._ctxTimer = 1;
    this._hostTimer = 1;
    this._size = 0;
    this._initPromise = null;
    this._pose = { x: 0, z: 0, yaw: 0, speed: 0 };
    this._view = { cx: 0, cz: 0, ax: 0, ay: 0, scale: 1, rot: 0, w: 0, h: 0, radius: 0 };
    this._font = FONT_STACK;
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
    this.places.load();
    if (game.params.get('ui') === '0') return; // UI disabled: keep emitting events, draw nothing
    if (!document.getElementById('mm-style')) {
      const st = document.createElement('style');
      st.id = 'mm-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mm-wrap';
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: true });
    this.el.appendChild(this.canvas);
    this._mount();
    this._offBooted = game.events.on('booted', () => this._emitContext(true));
  }

  /** Use the HUD's #hud-minimap when it exists, otherwise our own box in #ui. */
  _mount() {
    const host = document.getElementById('hud-minimap');
    if (host) {
      if (this.el.parentNode !== host) {
        // a host without a size of its own (empty box) gets our default size
        this.el.classList.toggle('mm-self', host.clientHeight < MIN_HOST_SIZE);
        host.appendChild(this.el);
        this._fallback?.remove();
        this._fallback = null;
        this._size = 0;
      }
      return;
    }
    if (!this._fallback) {
      this._fallback = document.createElement('div');
      this._fallback.className = 'mm-fallback';
      (document.getElementById('ui') || document.body).appendChild(this._fallback);
      this.el.classList.remove('mm-self');
      this._fallback.appendChild(this.el);
      this._size = 0;
    }
  }

  _resize() {
    const r = this.el.getBoundingClientRect();
    const css = Math.round(Math.min(r.width || DEFAULT_SIZE, r.height || DEFAULT_SIZE));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(64, Math.round(css * dpr));
    if (px !== this._size) {
      this._size = px;
      this.canvas.width = px;
      this.canvas.height = px;
      this._k = px / DEFAULT_SIZE; // scale factor for line widths / fonts
      this._font = FONT_STACK; // "Barlow Condensed" is registered by src/ui/ui.css
    }
  }

  _readPose() {
    return readPose(this.game, this._pose);
  }

  _emitContext(force) {
    const g = this.game;
    const p = this._readPose();
    let road = g.world.nearestRoad(p.x, p.z, STREET_SNAP);
    // on a bridge or under one, the closest centreline in plan can be the street on the other level: skip edges
    // whose height there is far from the car's (Granville Bridge used to read "Johnston Street")
    const vy = g.player?.vehicle?.pos?.y;
    if (road && Number.isFinite(vy) && Math.abs(road.y - vy) > STREET_LEVEL_DY) {
      const first = road;
      const skip = new Set();
      for (let i = 0; i < 3 && road && Math.abs(road.y - vy) > STREET_LEVEL_DY; i++) {
        skip.add(road.edge);
        road = g.world.nearestRoad(p.x, p.z, STREET_SNAP, (e) => !skip.has(e));
      }
      if (!road || Math.abs(road.y - vy) > STREET_LEVEL_DY) road = first; // airborne or nothing level: keep the closest
    }
    const street = road?.edge?.name || '';
    if (street !== this.street || force) {
      this.street = street;
      g.events.emit('streetChanged', { name: street });
    }
    const a = this.places.loaded ? this.places.areaAt(p.x, p.z) : null;
    const name = a ? a.name : '';
    if (name !== this._areaName || force) {
      this._areaName = name;
      this.area = a;
      g.events.emit('areaChanged', { name, kind: a ? a.kind : '', city: a ? a.city : '' });
    }
  }

  update(dt) {
    if (!oncePerFrame(this, this.game)) return;
    if (!this.places) return; // not initialised yet
    const g = this.game;
    this._ctxTimer += dt;
    if (this._ctxTimer >= 1 / CONTEXT_HZ) {
      this._ctxTimer = 0;
      this._emitContext(false);
    }
    if (!this.el) return;
    this._hostTimer += dt;
    if (this._hostTimer > 0.7) {
      this._hostTimer = 0;
      this._mount();
      const show = g.settings.get('showMinimap') !== false && g.mode !== 'menu' && g.mode !== 'garage' &&
        g.mode !== 'photo' && !g.systems.map?.isOpen;
      this.el.classList.toggle('off', !show);
      this._visible = show && this.el.offsetParent !== null;
      if (this._visible) this._resize();
    }
    if (!this._visible || !this._size) return;
    // zoom follows speed even between redraws
    const p = this._readPose();
    const target = RANGE_SLOW + (RANGE_FAST - RANGE_SLOW) * smoothstep(3, RANGE_FAST_SPEED, p.speed);
    this.range += (target - this.range) * damp(1.6, dt);
    this._drawTimer += dt;
    if (this._drawTimer < 1 / REDRAW_HZ) return;
    this._drawTimer = 0;
    this._draw(p);
  }

  _framePath(ctx, S, inset) {
    const c = S * CHAMFER;
    const a = inset;
    const b = S - inset;
    ctx.beginPath();
    ctx.moveTo(a + c, a);
    ctx.lineTo(b, a);
    ctx.lineTo(b, b - c);
    ctx.lineTo(b - c, b);
    ctx.lineTo(a, b);
    ctx.lineTo(a, a + c);
    ctx.closePath();
  }

  _draw(p) {
    const g = this.game;
    const ctx = this.ctx;
    const S = this._size;
    const k = this._k;
    const ax = S / 2;
    const ay = S * ANCHOR_Y;
    const scale = (ay - 6 * k) / this.range; // px per metre
    const rot = -p.yaw;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const reach = this.range * 1.75; // world radius that can be on screen
    const sx = (wx, wz) => ax + ((wx - p.x) * cos - (wz - p.z) * sin) * scale;
    const sy = (wx, wz) => ay + ((wx - p.x) * sin + (wz - p.z) * cos) * scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    this._framePath(ctx, S, 2 * k);
    ctx.clip();
    ctx.fillStyle = this.tiles.ready ? this.tiles.voidColor : COL.bg;
    ctx.fillRect(0, 0, S, S);

    const v = this._view;
    v.cx = p.x;
    v.cz = p.z;
    v.ax = ax;
    v.ay = ay;
    v.scale = scale;
    v.rot = rot || 1e-9; // always the rotated (overlapping) path: no seam flicker at yaw 0
    v.w = S;
    v.h = S;
    v.radius = Math.hypot(ax, ay);
    const level = this.tiles.draw(ctx, v);
    const coarse = level < this.tiles.levelFor(scale) - 1;

    // ---- world-space layers
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.translate(-p.x, -p.z);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (level < 0) this._drawGrid(ctx, p, reach, scale);
    if (level < 0 || coarse) this._drawRoads(ctx, p, reach, scale);
    this._drawRace(ctx, p, reach, scale);
    this._drawRoute(ctx, p, reach, scale);
    ctx.restore();

    // ---- screen-space markers
    const spots = this.places.spots;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (s.kind !== 'landmark' || Math.abs(s.mx - p.x) > reach || Math.abs(s.mz - p.z) > reach) continue;
      this._diamond(ctx, sx(s.mx, s.mz), sy(s.mx, s.mz), 4.2 * k, COL.landmark);
    }
    // activities (courier jobs, tours, umbrellas still to collect): activities.mapLayers(), read once a second
    const act = g.systems.activities;
    if (act && typeof act.mapLayers === 'function') {
      const now = performance.now();
      if (!this._actLayers || now - this._actT > 1000) {
        this._actT = now;
        this._actLayers = act.mapLayers() || [];
      }
      ctx.strokeStyle = COL.navy;
      ctx.lineWidth = 1.2 * k;
      for (const layer of this._actLayers) {
        if (layer.id === 'speedTraps') continue; // traps are a surprise on the road, the big map lists them
        const r = Math.min(reach, layer.nearOnly || reach);
        ctx.fillStyle = layer.color;
        const items = layer.items;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (it.done || Math.abs(it.x - p.x) > r || Math.abs(it.z - p.z) > r) continue;
          ctx.beginPath();
          ctx.arc(sx(it.x, it.z), sy(it.x, it.z), 3.2 * k, 0, 6.2832);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    this._drawCheckpoints(ctx, p, sx, sy, reach, k);
    const cars = g.systems.traffic?.vehicles;
    if (cars) {
      ctx.fillStyle = COL.traffic;
      ctx.strokeStyle = COL.navy;
      ctx.lineWidth = 1 * k;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i].pos;
        if (!c || Math.abs(c.x - p.x) > reach || Math.abs(c.z - p.z) > reach) continue;
        ctx.beginPath();
        ctx.arc(sx(c.x, c.z), sy(c.x, c.z), 2.1 * k, 0, 6.2832);
        ctx.fill();
        ctx.stroke();
      }
    }
    this._drawWaypoint(ctx, p, sx, sy, S, k);
    this._drawPlayers(ctx, p, sx, sy, S, k, rot, reach);
    this._arrow(ctx, ax, ay, 0, 9.5 * k, COL.accent, COL.navy, 2.2 * k);
    ctx.restore(); // clip

    // ---- frame: gloss, dark border, accent line, north marker
    ctx.save();
    this._framePath(ctx, S, 2 * k);
    ctx.clip();
    const gloss = ctx.createLinearGradient(0, 0, 0, S);
    gloss.addColorStop(0, 'rgba(255,255,255,.16)');
    gloss.addColorStop(0.35, 'rgba(255,255,255,0)');
    gloss.addColorStop(0.75, 'rgba(0,0,0,0)');
    gloss.addColorStop(1, 'rgba(0,8,30,.38)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, S, S);
    ctx.restore();
    ctx.lineJoin = 'miter';
    this._framePath(ctx, S, 3 * k);
    ctx.strokeStyle = COL.navy;
    ctx.lineWidth = 6 * k;
    ctx.stroke();
    this._framePath(ctx, S, 3.5 * k);
    ctx.strokeStyle = COL.accent;
    ctx.lineWidth = 1.6 * k;
    ctx.stroke();

    // north marker rides on the frame
    const nx = -Math.sin(p.yaw);
    const ny = -Math.cos(p.yaw);
    const half = S / 2 - 10 * k;
    const t = half / Math.max(Math.abs(nx), Math.abs(ny));
    const NX = S / 2 + nx * t;
    const NY = S / 2 + ny * t;
    ctx.beginPath();
    ctx.arc(NX, NY, 8.5 * k, 0, 6.2832);
    ctx.fillStyle = COL.navy;
    ctx.fill();
    ctx.strokeStyle = COL.accent;
    ctx.lineWidth = 1.6 * k;
    ctx.stroke();
    ctx.fillStyle = COL.accent;
    ctx.font = `italic 800 ${Math.round(11.5 * k)}px ${this._font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', NX - 0.3 * k, NY + 0.8 * k);
  }

  _drawGrid(ctx, p, reach, scale) {
    const step = 128;
    ctx.strokeStyle = COL.grid;
    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    for (let x = Math.floor((p.x - reach) / step) * step; x <= p.x + reach; x += step) {
      ctx.moveTo(x, p.z - reach);
      ctx.lineTo(x, p.z + reach);
    }
    for (let z = Math.floor((p.z - reach) / step) * step; z <= p.z + reach; z += step) {
      ctx.moveTo(p.x - reach, z);
      ctx.lineTo(p.x + reach, z);
    }
    ctx.stroke();
  }

  /** Loaded road edges as vector lines (used where the basemap is missing or too coarse). */
  _drawRoads(ctx, p, reach, scale) {
    const edges = this.game.world.roads?.edges;
    if (!edges || !edges.size) return;
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    for (const e of edges.values()) {
      const pts = e.pts;
      if (!pts || pts.length < 6) continue;
      const far = reach + (e.len || 250);
      if (Math.abs(pts[0] - p.x) > far || Math.abs(pts[2] - p.z) > far) continue;
      const c = e.cls;
      const path = paths[c <= 2 || c === 7 ? 0 : c <= 4 ? 1 : 2];
      path.moveTo(pts[0], pts[2]);
      for (let i = 3; i < pts.length; i += 3) path.lineTo(pts[i], pts[i + 2]);
    }
    const px = 1 / scale;
    const style = [[COL.roadMinor, 7, 1.6], [COL.roadMid, 10, 2.4], [COL.roadMajor, 15, 3.4]];
    ctx.strokeStyle = COL.roadCase;
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = Math.max(style[i][1], style[i][2] * px) + 2.2 * px;
      ctx.stroke(paths[2 - i]);
    }
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = style[i][0];
      ctx.lineWidth = Math.max(style[i][1], style[i][2] * px);
      ctx.stroke(paths[2 - i]);
    }
  }

  /** Active race route: `path` [x,z,...] (shared-wave2 C.1) or `points` [[x,y,z],...] (ARCHITECTURE 2.5). */
  _raceRoute() {
    const race = this.game.systems.race;
    if (!race || !race.route || !race.state || race.state === 'idle') return null;
    return race.route;
  }

  _drawRace(ctx, p, reach, scale) {
    const route = this._raceRoute();
    if (!route) return;
    const flat = route.path;
    const pts = route.points;
    const n = flat ? flat.length >> 1 : pts ? pts.length : 0;
    if (n < 2) return;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= n; i++) {
      const q = i % n; // close circuits
      if (i === n && route.type !== 'circuit') break;
      const x = flat ? flat[2 * q] : pts[q][0];
      const z = flat ? flat[2 * q + 1] : pts[q][2] ?? pts[q][1];
      if (Math.abs(x - p.x) > reach || Math.abs(z - p.z) > reach) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(x, z);
      else ctx.moveTo(x, z);
      pen = true;
    }
    ctx.strokeStyle = COL.navy;
    ctx.lineWidth = 7.5 / scale;
    ctx.stroke();
    ctx.strokeStyle = COL.race;
    ctx.lineWidth = 4 / scale;
    ctx.stroke();
  }

  _drawCheckpoints(ctx, p, sx, sy, reach, k) {
    const route = this._raceRoute();
    const cps = route?.checkpoints;
    if (!cps) return;
    ctx.fillStyle = COL.checkpoint;
    ctx.strokeStyle = COL.navy;
    ctx.lineWidth = 1.5 * k;
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i];
      let x;
      let z;
      if (typeof c === 'number') {
        if (!route.path) continue;
        x = route.path[2 * c];
        z = route.path[2 * c + 1];
      } else {
        x = c.x;
        z = c.z;
      }
      if (!(Math.abs(x - p.x) <= reach && Math.abs(z - p.z) <= reach)) continue;
      const X = sx(x, z);
      const Y = sy(x, z);
      ctx.fillRect(X - 3 * k, Y - 3 * k, 6 * k, 6 * k);
      ctx.strokeRect(X - 3 * k, Y - 3 * k, 6 * k, 6 * k);
    }
  }

  _drawRoute(ctx, p, reach, scale) {
    const gps = this.game.systems.gps ?? this.game.gps;
    const r = gps?.route;
    if (!r) return;
    const { pts, cum } = r;
    const n = cum.length;
    const from = Math.max(0, (gps._seg | 0) - 1);
    const until = gps.progress + reach * 3;
    ctx.beginPath();
    ctx.moveTo(pts[2 * from], pts[2 * from + 1]);
    for (let i = from + 1; i < n; i++) {
      ctx.lineTo(pts[2 * i], pts[2 * i + 1]);
      if (cum[i] > until) break;
    }
    ctx.strokeStyle = COL.navy;
    ctx.lineWidth = 8.5 / scale;
    ctx.stroke();
    ctx.strokeStyle = GPS_COLOR;
    ctx.lineWidth = 4.6 / scale;
    if (r.straight) ctx.setLineDash([10 / scale, 9 / scale]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawWaypoint(ctx, p, sx, sy, S, k) {
    const d = (this.game.systems.gps ?? this.game.gps)?.destination;
    if (!d) return;
    let X = sx(d.x, d.z);
    let Y = sy(d.x, d.z);
    const m = 15 * k;
    const cx = S / 2;
    const cy = S / 2;
    const dx = X - cx;
    const dy = Y - cy;
    const lim = S / 2 - m;
    const over = Math.max(Math.abs(dx), Math.abs(dy)) / lim;
    if (over > 1) {
      // off the map: arrow on the rim pointing towards it
      X = cx + dx / over;
      Y = cy + dy / over;
      this._arrow(ctx, X, Y, Math.atan2(dx, -dy), 7 * k, GPS_COLOR, COL.navy, 2 * k);
      return;
    }
    ctx.lineWidth = 2.4 * k;
    ctx.strokeStyle = COL.navy;
    ctx.fillStyle = GPS_COLOR;
    ctx.beginPath();
    ctx.arc(X, Y, 6.5 * k, 0, 6.2832);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(X, Y, 2.4 * k, 0, 6.2832);
    ctx.fill();
  }

  _drawPlayers(ctx, p, sx, sy, S, k, rot, reach) {
    const players = this.game.systems.net?.players;
    if (!players || !players.size) return;
    ctx.font = `italic 700 ${Math.round(10.5 * k)}px ${this._font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const pl of players.values()) {
      const q = pl.pos;
      if (!q || pl.id === this.game.systems.net.id) continue;
      if (Math.abs(q.x - p.x) > reach || Math.abs(q.z - p.z) > reach) continue;
      const X = sx(q.x, q.z);
      const Y = sy(q.x, q.z);
      const yaw = typeof pl.yaw === 'number' ? pl.yaw : quatYaw(pl.quat);
      const col = cssColor(pl.color) || '#ff5a4d';
      this._arrow(ctx, X, Y, yaw + rot, 7.5 * k, col, '#fff', 1.8 * k);
      if (pl.name) {
        ctx.lineWidth = 3 * k;
        ctx.strokeStyle = COL.navy;
        ctx.strokeText(pl.name, X, Y - 9 * k);
        ctx.fillStyle = '#fff';
        ctx.fillText(pl.name, X, Y - 9 * k);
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

  _diamond(ctx, x, y, r, fill) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.lineWidth = 2.4 * this._k;
    ctx.strokeStyle = COL.navy;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  stats() {
    return { street: this.street, area: this._areaName, tiles: this.tiles?.ready ?? false, range: Math.round(this.range) };
  }

  dispose() {
    this._offBooted?.();
    this.el?.remove();
    this._fallback?.remove();
  }
}

/** Compass yaw of a THREE.Quaternion-like {x,y,z,w} (model forward = -Z). */
export function quatYaw(q) {
  if (!q) return 0;
  // forward = q * (0,0,-1); yaw = atan2(fx, -fz)
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return Math.atan2(fx, -fz);
}

/** Accepts '#rrggbb', 'rrggbb' or a number; returns a CSS colour or ''. */
export function cssColor(c) {
  if (typeof c === 'number') return '#' + c.toString(16).padStart(6, '0');
  if (typeof c === 'string' && c) return c[0] === '#' || c.startsWith('rgb') ? c : '#' + c;
  return '';
}

const instances = new WeakMap();
export function create(game) {
  let m = instances.get(game);
  if (!m) {
    m = new Minimap(game);
    instances.set(game, m);
  }
  return m;
}
