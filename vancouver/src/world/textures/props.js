// Procedural textures of the props system (browser only: draws on canvases).
//
//   drawPropAtlas(canvas?) -> canvas   256 px atlas; cell layout = ATLAS of src/world/mesh/propMesh.js
//   TextAtlas                          256 px canvas of white-on-transparent street names, one row per
//                                      name, reference counted: acquire(name) -> [u0, v0, u1, v1] | null,
//                                      release(name); `dirty` is set when the canvas changed.
// Both are deterministic (no random numbers) so they can be exported as PNG.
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
