// Procedural textures of the props system (browser only: draws on canvases).
//
//   drawPropAtlas(canvas?) -> canvas   256 px atlas; cell layout = ATLAS of src/world/mesh/propMesh.js
//   TextAtlas                          256 px canvas of white-on-transparent street names, one row per
//                                      name, reference counted: acquire(name) -> [u0, v0, u1, v1] | null,
//                                      release(name); `dirty` is set when the canvas changed.
//   SignAtlas                          2048 x 1024 canvas of whole highway sign faces (guide panels, route
//                                      markers, speed limits ...), reference counted like TextAtlas:
//                                      acquire(spec) -> [u0, v0, u1, v1] | null, release(spec), `dirty`, `full`
//   drawSignFace(ctx, spec, x, y, w, h) one face (spec of src/world/props/signModels.js)
// All are deterministic (no random numbers) so they can be exported as PNG.
import { ATLAS, ATLAS_SIZE } from '../mesh/propMesh.js';

const FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", Arial, sans-serif';

function textFit(ctx, text, x, y, maxW, px, weight = 'bold') {
  ctx.font = `${weight} ${px}px ${FONT}`;
  const w = ctx.measureText(text).width;
  ctx.save();
  ctx.translate(x, y);
  if (w > maxW) ctx.scale(maxW / w, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function speedSign(ctx, r, kmh) {
  const [x, y, w, h] = r;
  ctx.fillStyle = '#f4f4ef';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  textFit(ctx, 'MAXIMUM', x + w / 2, y + 13, w - 10, 11);
  textFit(ctx, String(kmh), x + w / 2, y + 36, w - 10, 30);
  textFit(ctx, 'km/h', x + w / 2, y + 55, w - 14, 9);
}

function ad(ctx, r, bg0, bg1, title, sub, fg) {
  const [x, y, w, h] = r;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, bg0);
  g.addColorStop(1, bg1);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.arc(x + w * 0.82, y + h * 0.3, h * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  textFit(ctx, title, x + 6, y + h * 0.4, w - 12, Math.round(h * 0.42), 'italic bold');
  textFit(ctx, sub, x + 7, y + h * 0.78, w - 14, Math.max(7, Math.round(h * 0.17)));
}

/** Draw the whole prop atlas. */
export function drawPropAtlas(canvas = document.createElement('canvas')) {
  canvas.width = canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  let r = ATLAS.white;
  ctx.fillStyle = '#fff';
  ctx.fillRect(r[0], r[1], r[2], r[3]);

  // round lamp lens with a soft bright core
  r = ATLAS.lamp;
  let g = ctx.createRadialGradient(r[0] + 8, r[1] + 8, 0.5, r[0] + 8, r[1] + 8, 7.2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#e6e6e6');
  g.addColorStop(1, '#8a8a8a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(r[0] + 8, r[1] + 8, 7.2, 0, Math.PI * 2);
  ctx.fill();

  // walking figure
  r = ATLAS.walk;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(r[0] + 17, r[1] + 6, 3.4, 0, Math.PI * 2);
  ctx.fill();
  const seg = (x0, y0, x1, y1) => {
    ctx.beginPath();
    ctx.moveTo(r[0] + x0, r[1] + y0);
    ctx.lineTo(r[0] + x1, r[1] + y1);
    ctx.stroke();
  };
  seg(16, 11, 15, 19);
  seg(15, 19, 10, 28);
  seg(15, 19, 21, 28);
  seg(16, 12, 10, 17);
  seg(16, 12, 23, 16);
  // raised hand
  r = ATLAS.hand;
  ctx.lineWidth = 3;
  for (let k = 0; k < 4; k++) seg(10 + k * 4, 16, 10 + k * 4, 5 + Math.abs(k - 1.5) * 2);
  seg(25, 18, 27, 12);
  ctx.beginPath();
  ctx.roundRect(r[0] + 8, r[1] + 14, 16, 14, 4);
  ctx.fill();

  // ALL-WAY tab
  r = ATLAS.allway;
  ctx.fillStyle = '#c1271d';
  ctx.fillRect(r[0], r[1], r[2], r[3]);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(r[0] + 2, r[1] + 2, r[2] - 4, r[3] - 4);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  textFit(ctx, 'ALL-WAY', r[0] + r[2] / 2, r[1] + r[3] / 2 + 1, r[2] - 10, 15);

  // ONE WAY arrow (points right; flipped by uv for left)
  r = ATLAS.oneway;
  ctx.fillStyle = '#111';
  ctx.fillRect(r[0], r[1], r[2], r[3]);
  ctx.fillStyle = '#f4f4ef';
  ctx.beginPath();
  ctx.moveTo(r[0] + 6, r[1] + 9);
  ctx.lineTo(r[0] + 70, r[1] + 9);
  ctx.lineTo(r[0] + 70, r[1] + 3);
  ctx.lineTo(r[0] + 91, r[1] + 16);
  ctx.lineTo(r[0] + 70, r[1] + 29);
  ctx.lineTo(r[0] + 70, r[1] + 23);
  ctx.lineTo(r[0] + 6, r[1] + 23);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#111';
  textFit(ctx, 'ONE WAY', r[0] + 38, r[1] + 16.5, 56, 12);

  // STOP octagon (the mesh is an octagon; fill the cell and add the white rim as an octagon)
  r = ATLAS.stop;
  ctx.fillStyle = '#c1271d';
  ctx.fillRect(r[0], r[1], r[2], r[3]);
  ctx.strokeStyle = '#f4f4ef';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 8 + (k / 8) * Math.PI * 2;
    const px = r[0] + 32 + Math.cos(a) * 29.5, py = r[1] + 32 + Math.sin(a) * 29.5;
    if (k) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#f4f4ef';
  textFit(ctx, 'STOP', r[0] + 32, r[1] + 33, 46, 25);

  for (const kmh of [30, 40, 50, 60, 70, 80, 90]) speedSign(ctx, ATLAS['speed' + kmh], kmh);

  // curve warning: yellow diamond on transparent, arrow bending right
  r = ATLAS.curve;
  ctx.save();
  ctx.translate(r[0] + 32, r[1] + 32);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#f2c019';
  ctx.fillRect(-22, -22, 44, 44);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-19.5, -19.5, 39, 39);
  ctx.restore();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(r[0] + 26, r[1] + 48);
  ctx.lineTo(r[0] + 26, r[1] + 36);
  ctx.quadraticCurveTo(r[0] + 26, r[1] + 25, r[0] + 38, r[1] + 25);
  ctx.stroke();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.moveTo(r[0] + 36, r[1] + 17);
  ctx.lineTo(r[0] + 46, r[1] + 25);
  ctx.lineTo(r[0] + 36, r[1] + 33);
  ctx.closePath();
  ctx.fill();

  // bus stop flag
  r = ATLAS.bus;
  ctx.fillStyle = '#0f4c9c';
  ctx.fillRect(r[0], r[1], r[2], r[3]);
  ctx.fillStyle = '#f4f4ef';
  ctx.beginPath();
  ctx.roundRect(r[0] + 8, r[1] + 8, 32, 26, 4);
  ctx.fill();
  ctx.fillStyle = '#0f4c9c';
  ctx.fillRect(r[0] + 11, r[1] + 12, 26, 9);
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(r[0] + 15, r[1] + 35, 3.2, 0, Math.PI * 2);
  ctx.arc(r[0] + 33, r[1] + 35, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4f4ef';
  textFit(ctx, 'BUS', r[0] + 24, r[1] + 52, 36, 17);

  // fictional advertisements
  ad(ctx, ATLAS.ad0, '#0d3b66', '#14a3a8', 'SALISH SODA', 'cold from the coast', '#ffffff');
  ad(ctx, ATLAS.ad1, '#c2410c', '#f4b41a', 'NORTH SHORE BREW', 'mountain water lager', '#1a1208');
  ad(ctx, ATLAS.ad2, '#3b1d6e', '#c2338b', 'RAINCITY RADIO 99.3', 'all night long', '#ffffff');

  // chain link (alpha)
  r = ATLAS.chain;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r[0], r[1], r[2], r[3]);
  ctx.clip();
  ctx.strokeStyle = '#d8dde0';
  ctx.lineWidth = 1.5;
  for (let k = -32; k <= 64; k += 8) {
    ctx.beginPath();
    ctx.moveTo(r[0] + k, r[1]);
    ctx.lineTo(r[0] + k + 32, r[1] + 32);
    ctx.moveTo(r[0] + k + 32, r[1]);
    ctx.lineTo(r[0] + k, r[1] + 32);
    ctx.stroke();
  }
  ctx.restore();

  // planks
  r = ATLAS.plank;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = ['#b8956a', '#a98659', '#c09d72', '#a27f55'][k];
    ctx.fillRect(r[0] + k * 8, r[1], 8, 32);
    ctx.fillStyle = 'rgba(40,25,10,0.55)';
    ctx.fillRect(r[0] + k * 8, r[1], 1, 32);
  }
  ctx.fillStyle = 'rgba(40,25,10,0.3)';
  ctx.fillRect(r[0], r[1] + 5, 32, 2);
  ctx.fillRect(r[0], r[1] + 25, 32, 2);

  // hedge: leafy blotches from a fixed integer hash
  r = ATLAS.hedge;
  ctx.fillStyle = '#2b5a2c';
  ctx.fillRect(r[0], r[1], 32, 32);
  for (let i = 0; i < 150; i++) {
    const hx = (i * 73 + ((i * i * 31) % 17)) % 32, hy = (i * 41 + ((i * 7) % 13) * 5) % 32;
    ctx.fillStyle = ['#3d7a38', '#1f4521', '#4c8f41', '#2f6630'][i & 3];
    ctx.fillRect(r[0] + hx, r[1] + hy, 2, 2);
  }

  // steel lattice (alpha)
  r = ATLAS.lattice;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r[0], r[1], 32, 32);
  ctx.clip();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(r[0] + 1.5, r[1] - 4, 29, 40);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(r[0], r[1]);
  ctx.lineTo(r[0] + 32, r[1] + 32);
  ctx.moveTo(r[0] + 32, r[1]);
  ctx.lineTo(r[0], r[1] + 32);
  ctx.moveTo(r[0], r[1] + 1);
  ctx.lineTo(r[0] + 32, r[1] + 1);
  ctx.stroke();
  ctx.restore();

  // newspaper box window
  r = ATLAS.news;
  ctx.fillStyle = '#e9e6dc';
  ctx.fillRect(r[0], r[1], 32, 32);
  ctx.fillStyle = '#222';
  ctx.fillRect(r[0] + 3, r[1] + 3, 26, 6);
  ctx.fillStyle = '#777';
  for (let k = 0; k < 5; k++) ctx.fillRect(r[0] + 3, r[1] + 12 + k * 4, k & 1 ? 20 : 26, 2);
  return canvas;
}

const ROW_H = 16;
const COLS = 2;
const STRETCH = 1.7; // the name row (126 x 15 px) is mapped onto blades of ~4.5:1, so letters are drawn wide
/** Reference-counted rows of street-name text (white on transparent; only alpha is used by the shader). */
export class TextAtlas {
  constructor(width = 256, height = 512) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.rows = Math.floor(height / ROW_H);
    this.colW = width / COLS;
    this.slots = new Array(this.rows * COLS).fill(null); // { name, refs }
    this.byName = new Map();
    this.dirty = false;
    this.full = 0; // names that did not fit (stats)
  }
  /** Canadian street-sign style: upper case, common suffixes abbreviated. */
  static label(name) {
    return name
      .replace(/\bStreet\b/i, 'St').replace(/\bAvenue\b/i, 'Ave').replace(/\bBoulevard\b/i, 'Blvd').replace(/\bDrive\b/i, 'Dr')
      .replace(/\bRoad\b/i, 'Rd').replace(/\bHighway\b/i, 'Hwy').replace(/\bCrescent\b/i, 'Cres').replace(/\bPlace\b/i, 'Pl')
      .replace(/^West\b/i, 'W').replace(/^East\b/i, 'E').replace(/^North\b/i, 'N').replace(/^South\b/i, 'S')
      .toUpperCase();
  }
  /** -> [u0, v0, u1, v1] of the row holding `name` (reference counted), or null when the atlas is full. */
  acquire(name) {
    if (!name) return null;
    let i = this.byName.get(name);
    if (i === undefined) {
      i = this.slots.findIndex((s) => s === null || s.refs === 0);
      if (i < 0) {
        this.full++;
        return null; // atlas full: the sign stays blank
      }
      const old = this.slots[i];
      if (old) this.byName.delete(old.name);
      this.slots[i] = { name, refs: 0 };
      this.byName.set(name, i);
      this._draw(i, TextAtlas.label(name));
    }
    this.slots[i].refs++;
    const col = i % COLS, row = (i / COLS) | 0;
    return [(col * this.colW + 1) / this.width, (row * ROW_H + 0.5) / this.height, ((col + 1) * this.colW - 1) / this.width, ((row + 1) * ROW_H - 0.5) / this.height];
  }
  release(name) {
    const i = this.byName.get(name);
    if (i !== undefined && this.slots[i].refs > 0) this.slots[i].refs--;
  }
  _draw(i, text) {
    const ctx = this.ctx;
    const x = (i % COLS) * this.colW, y = ((i / COLS) | 0) * ROW_H;
    ctx.clearRect(x, y, this.colW, ROW_H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 15px ${FONT}`;
    const w = ctx.measureText(text).width || 1;
    ctx.save();
    ctx.translate(x + this.colW / 2, y + ROW_H / 2 + 1);
    ctx.scale(Math.min(STRETCH, (this.colW - 8) / w), 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
    this.dirty = true;
  }
}

// ------------------------------------------------------------------------------------------ highway signs
const SIGN_FONT = 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", sans-serif';
const SIGN_GREEN = '#0b6b40', SIGN_BLUE = '#124a9c', SIGN_BROWN = '#6b4423', SIGN_WHITE = '#f6f6f1', SIGN_YELLOW = '#f2c019';
const BIG_W = 256, BIG_H = 128, BIG_COLS = 8, BIG_ROWS = 6, SMALL = 128, SMALL_COLS = 16, SMALL_ROWS = 2;
const GUT = 2; // px of the panel's own colour kept around every face (mip bleed)

/**
 * Reference-counted atlas of whole sign faces (2048 x 1024): 48 guide panels (256 x 128) + 32 small signs
 * (128 x 128). A face is drawn from a spec of src/world/props/signModels.js (guideSpec / smallSpec); every face
 * is ONE picture (border, legend, shields, arrow), so a panel is one quad in the world.
 *   acquire(spec) -> [u0, v0, u1, v1] | null (full)     release(spec)     dirty     full
 * Route shields are a plain white badge with black numerals: a generic shape, not the provincial marker.
 */
export class SignAtlas {
  constructor() {
    this.width = BIG_W * BIG_COLS;
    this.height = BIG_H * BIG_ROWS + SMALL * SMALL_ROWS;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d');
    this.big = new Array(BIG_COLS * BIG_ROWS).fill(null);
    this.small = new Array(SMALL_COLS * SMALL_ROWS).fill(null);
    this.byKey = new Map(); // key -> { list, i }
    this.dirty = false;
    this.full = 0;
  }
  _rect(big, i) {
    if (big) return [(i % BIG_COLS) * BIG_W, ((i / BIG_COLS) | 0) * BIG_H, BIG_W, BIG_H];
    return [(i % SMALL_COLS) * SMALL, BIG_H * BIG_ROWS + ((i / SMALL_COLS) | 0) * SMALL, SMALL, SMALL];
  }
  acquire(spec) {
    if (!spec || !spec.key) return null;
    let at = this.byKey.get(spec.key);
    if (!at) {
      const list = spec.big ? this.big : this.small;
      const i = list.findIndex((s) => s === null || s.refs === 0);
      if (i < 0) {
        this.full++;
        return null;
      }
      if (list[i]) this.byKey.delete(list[i].key);
      list[i] = { key: spec.key, refs: 0 };
      at = { list, i, big: !!spec.big };
      this.byKey.set(spec.key, at);
      const r = this._rect(at.big, i);
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(r[0], r[1], r[2], r[3]);
      this.ctx.clip();
      this.ctx.clearRect(r[0], r[1], r[2], r[3]);
      drawSignFace(this.ctx, spec, r[0] + GUT, r[1] + GUT, r[2] - GUT * 2, r[3] - GUT * 2);
      this.ctx.restore();
      this.dirty = true;
    }
    at.list[at.i].refs++;
    const r = this._rect(at.big, at.i);
    return [(r[0] + GUT) / this.width, (r[1] + GUT) / this.height, (r[0] + r[2] - GUT) / this.width, (r[1] + r[3] - GUT) / this.height];
  }
  release(spec) {
    const at = spec && this.byKey.get(spec.key);
    if (at && at.list[at.i].refs > 0) at.list[at.i].refs--;
  }
}

/** Text with its size in panel metres; squeezed (never stretched) into maxW. sx / sy = px per metre. */
function signText(ctx, t, x, y, fsM, maxWM, sx, sy, align = 'center', weight = 'bold') {
  ctx.font = `${weight} ${(fsM * sy).toFixed(2)}px ${SIGN_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(t).width * (sx / sy);
  const fit = Math.min(1, (maxWM * sx) / Math.max(1, w));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale((sx / sy) * fit, 1);
  ctx.fillText(t, 0, 0);
  ctx.restore();
  return (w * fit) / sx; // drawn width in metres
}

/** Plain route badge: white, black outline, flat top, rounded point at the bottom. Box = (x, y, w, h) px. */
function shield(ctx, x, y, w, h, ref) {
  const r = w * 0.16;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h * 0.5);
  ctx.quadraticCurveTo(x + w, y + h * 0.86, x + w / 2, y + h);
  ctx.quadraticCurveTo(x, y + h * 0.86, x, y + h * 0.5);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = SIGN_WHITE;
  ctx.fill();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = Math.max(1.5, w * 0.06);
  ctx.stroke();
  ctx.fillStyle = '#111';
  ctx.font = `bold ${(h * 0.56).toFixed(2)}px ${SIGN_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(ref).width;
  ctx.save();
  ctx.translate(x + w / 2, y + h * 0.44);
  ctx.scale(Math.min(1, (w * 0.78) / Math.max(1, tw)), 1);
  ctx.fillText(ref, 0, 0);
  ctx.restore();
}

/** Arrow pointing up and to the right (exit direction), in the box centred at (cx, cy) with half size r px. */
function arrowUpRight(ctx, cx, cy, rx, ry, flip = false) {
  const P = [[-0.75, 0.95], [0.3, -0.1], [-0.2, -0.6], [1, -1], [0.6, 0.2], [0.1, -0.3], [-0.95, 0.75]].map(([a, b]) => [flip ? -a : a, b]);
  ctx.beginPath();
  P.forEach(([a, b], i) => (i ? ctx.lineTo(cx + a * rx, cy + b * ry) : ctx.moveTo(cx + a * rx, cy + b * ry)));
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Draw one face into the pixel box (x, y, w, h). */
export function drawSignFace(ctx, spec, x, y, w, h) {
  if (spec.k === 'guide') return drawGuide(ctx, spec, x, y, w, h);
  const s = Math.min(w, h);
  if (spec.k === 'gore') {
    ctx.fillStyle = SIGN_GREEN;
    ctx.fillRect(x - GUT, y - GUT, w + GUT * 2, h + GUT * 2);
    ctx.strokeStyle = SIGN_WHITE;
    ctx.lineWidth = 4;
    roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 9);
    ctx.stroke();
    ctx.fillStyle = SIGN_WHITE;
    const px = w / spec.w, py = h / spec.h;
    signText(ctx, 'EXIT', x + w / 2, y + h * 0.2, spec.h * 0.24, spec.w - 0.4, px, py);
    if (spec.e) {
      signText(ctx, spec.e, x + w / 2, y + h * 0.48, spec.h * 0.31, spec.w - 0.36, px, py);
      arrowUpRight(ctx, x + w / 2, y + h * 0.79, w * 0.15, h * 0.13, spec.flip);
    } else arrowUpRight(ctx, x + w / 2, y + h * 0.63, w * 0.26, h * 0.23, spec.flip);
    return;
  }
  if (spec.k === 'speed') {
    ctx.fillStyle = SIGN_WHITE;
    ctx.fillRect(x - GUT, y - GUT, w + GUT * 2, h + GUT * 2);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 4;
    roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 8);
    ctx.stroke();
    ctx.fillStyle = '#111';
    const px = w / spec.w, py = h / spec.h;
    signText(ctx, 'MAXIMUM', x + w / 2, y + h * 0.18, spec.h * 0.17, spec.w - 0.3, px, py);
    signText(ctx, String(spec.kmh), x + w / 2, y + h * 0.54, spec.h * 0.5, spec.w - 0.3, px, py);
    signText(ctx, 'km/h', x + w / 2, y + h * 0.87, spec.h * 0.145, spec.w - 0.4, px, py);
    return;
  }
  if (spec.k === 'route') {
    // cardinal plate (black on white) above the badge; the rest of the cell stays transparent
    const px = w / spec.w, py = h / spec.h;
    let top = y;
    if (spec.dir) {
      const ph = spec.h * 0.25 * py;
      ctx.fillStyle = SIGN_WHITE;
      roundRect(ctx, x + 1, y + 1, w - 2, ph, 5);
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2.5;
      roundRect(ctx, x + 3, y + 3, w - 6, ph - 4, 4);
      ctx.stroke();
      ctx.fillStyle = '#111';
      signText(ctx, spec.dir, x + w / 2, y + 1 + ph / 2 + 1, spec.h * 0.18, spec.w - 0.24, px, py);
      top = y + ph + spec.h * 0.04 * py;
    }
    shield(ctx, x + 3, top, w - 6, y + h - top - 2, spec.ref);
    return;
  }
  // merge warning: yellow diamond, mainline arrow + a branch joining from the right
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.beginPath();
  ctx.moveTo(0, -s / 2 + 1);
  ctx.lineTo(s / 2 - 1, 0);
  ctx.lineTo(0, s / 2 - 1);
  ctx.lineTo(-s / 2 + 1, 0);
  ctx.closePath();
  ctx.fillStyle = SIGN_YELLOW;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -s / 2 + 8);
  ctx.lineTo(s / 2 - 8, 0);
  ctx.lineTo(0, s / 2 - 8);
  ctx.lineTo(-s / 2 + 8, 0);
  ctx.closePath();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 3;
  ctx.stroke();
  if (spec.flip) ctx.scale(-1, 1);
  ctx.strokeStyle = '#111';
  ctx.fillStyle = '#111';
  ctx.lineWidth = s * 0.085;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(-s * 0.03, s * 0.26);
  ctx.lineTo(-s * 0.03, -s * 0.12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.03, -s * 0.3);
  ctx.lineTo(-s * 0.14, -s * 0.1);
  ctx.lineTo(s * 0.08, -s * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(s * 0.2, s * 0.26);
  ctx.quadraticCurveTo(s * 0.2, s * 0.05, 0, -s * 0.04);
  ctx.stroke();
  ctx.restore();
}

function drawGuide(ctx, spec, x, y, w, h) {
  const sx = w / spec.w, sy = h / spec.h, m = spec.m;
  const bg = spec.bg === 'b' ? SIGN_BLUE : spec.bg === 'n' ? SIGN_BROWN : SIGN_GREEN;
  const tabH = spec.tabH * sy, bodyY = y + tabH, bodyH = h - tabH;
  // the whole cell in the panel colour first: mip levels never pick up a dark or transparent fringe
  ctx.fillStyle = bg;
  ctx.fillRect(x - GUT, y - GUT, w + GUT * 2, h + GUT * 2);
  const bw = Math.max(2.5, 0.085 * m.k * sy), inset = bw * 0.5 + 1.5;
  ctx.strokeStyle = SIGN_WHITE;
  ctx.lineWidth = bw;
  roundRect(ctx, x + inset, bodyY + inset, w - inset * 2, bodyH - inset * 2, 0.22 * m.k * sy);
  ctx.stroke();
  ctx.fillStyle = SIGN_WHITE;
  if (spec.tab) {
    const tw = spec.tabW * sx, tx = x + w - tw;
    roundRect(ctx, tx + inset, y + inset, tw - inset * 2, tabH - inset + 0.5, 0.16 * m.k * sy);
    ctx.stroke();
    signText(ctx, spec.tab, tx + tw / 2, y + tabH / 2 + 1.5, m.tabFs, spec.tabW - 0.36 * m.k, sx, sy);
  }
  const only = spec.only * sy;
  const arrowW = spec.arrow ? m.arrowW * sx : 0;
  const padX = m.pad * sx;
  const availM = spec.w - m.pad * 2 - (spec.arrow ? m.arrowW : 0);
  let rowsH = -m.gap;
  for (const r of spec.rows) rowsH += r.h + m.gap;
  let cy = bodyY + (bodyH - only - rowsH * sy) / 2;
  const cxm = x + padX + (w - padX * 2 - arrowW) / 2;
  for (const r of spec.rows) {
    const rh = r.h * sy, mid = cy + rh / 2;
    if (r.t === 'shield') {
      const k = Math.min(1, availM / r.w);
      const sW = m.shW * sx * k, sH = m.shH * sy;
      let rx = cxm - (r.w * k * sx) / 2;
      for (const it of r.items) {
        const [ref, card] = it.split(' ');
        shield(ctx, rx, cy + 1, sW, sH - 2, ref);
        rx += sW;
        ctx.fillStyle = SIGN_WHITE;
        if (card) rx += 0.18 * m.k * sx * k + signText(ctx, card, rx + 0.18 * m.k * sx * k, mid + 1, m.card, 99, sx * k, sy, 'left') * sx * k;
        rx += 0.3 * m.k * sx * k;
      }
    } else {
      ctx.fillStyle = SIGN_WHITE;
      signText(ctx, r.s, cxm, mid + 1, r.fs, availM, sx, sy);
    }
    cy += rh + m.gap * sy;
  }
  if (spec.arrow) {
    ctx.fillStyle = SIGN_WHITE;
    arrowUpRight(ctx, x + w - padX * 0.6 - arrowW / 2, bodyY + (bodyH - only) / 2, m.arrowW * 0.35 * sx, m.arrowW * 0.4 * sy);
  }
  if (spec.only) {
    ctx.fillStyle = SIGN_YELLOW;
    ctx.fillRect(x + inset + bw, bodyY + bodyH - only - inset - bw * 0.2, w - (inset + bw) * 2, only - bw * 0.6);
    ctx.fillStyle = '#111';
    signText(ctx, 'EXIT  ONLY', x + w / 2, bodyY + bodyH - only / 2 - inset - bw * 0.2, m.onlyFs, spec.w - 0.8, sx, sy);
  }
}
