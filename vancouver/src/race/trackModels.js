// Race-track dressing kit: procedural low-poly models + one 256 px texture atlas.
// Pure ES module (no three, no DOM access at import time): geometry comes out as plain typed
// arrays so the same code serves the game, tools/track_viewer, tools/test_track.mjs and exports.
//
// Public surface:
//   ATLAS_SIZE, RECT, BRANDS              atlas layout (pixels) and the fictional sponsor list
//   paintAtlas(ctx)                       draws the atlas into a 256x256 2D canvas context
//   buildKit() -> kit                     kit.get(type, variant, span, cx?) -> Template (cached)
//   variantsOf(type) -> number[]          variant ids worth showing in the viewer
//   modelSize(tpl) -> {x, y, z}           bounding size above the ground plane
//   AUX                                   vertex "aux.x" codes understood by the track shader
//
// Template = { pos Float32Array(3n), nrm Float32Array(3n), col Uint8Array(4n) rgb + glow,
//              uv Float32Array(2n) atlas uv (v = 0 at the TOP row of the canvas: flipY = false),
//              aux Uint8Array(4n) [code, phase, checkpoint+1 (filled per instance), amount],
//              idx Uint32Array, glows [{x,y,z,size,r,g,b,code,phase}], minY, maxY, tris }
// Model frame: +X right, +Y up, -Z forward (side pieces face the track with -Z). Real sizes in
// metres; every model reaches SKIRT below y = 0 so small ground mismatches never show.
// All colour here is sRGB bytes (the track shader converts once).
import { T, SKIRT, BRAND_COUNT } from './trackLayout.js';

export const ATLAS_SIZE = 256;

/** aux.x codes: what the vertex shader does with a vertex. */
export const AUX = Object.freeze({
  NONE: 0,
  CROWD: 1, // two-frame bob, aux.w = amplitude
  FLUTTER: 2, // cloth sway, aux.w = amplitude
  LAMP_NIGHT: 3, // col.a glow, on at night
  LAMP_BLINK: 4, // col.a glow, always on, blinking (aux.y = phase)
  START_RED: 5, // start light, aux.y = lamp index 0..2
  START_GREEN: 6,
  CP_LAMP: 7, // checkpoint lamp: bright when next, dark when passed (aux.z = checkpoint + 1)
  REFLECT: 8, // retro-reflector: dim glow at night only
});

/** Fictional west-coast flavoured sponsors: [name, background, text colour, accent]. */
export const BRANDS = Object.freeze([
  ['SALISH SODA', '#0e6fb8', '#ffffff', '#ffd23a'],
  ['WETCOAST TYRES', '#15171c', '#ffd23a', '#e23a2e'],
  ['KELP KRUNCH', '#1f7a3f', '#fff6c8', '#f08a1c'],
  ['ORCA-LUBE', '#f4f4f0', '#111318', '#1c9ad6'],
  ['SEA2SKY VOLTS', '#ffd23a', '#12161f', '#12a7d8'],
  ['GEODUCK EXPRESS', '#d9441e', '#ffffff', '#2b2b2b'],
  ['DRIZZLE DRIP', '#5a3a26', '#f6e7c8', '#8ecbe0'],
  ['FOGHORN TIMING', '#c9d3da', '#1c2a44', '#e23a2e'],
  ['BIGCEDAR BRAKES', '#7a1f1c', '#ffe9b0', '#2f6b36'],
  ['MOSSY MOTORS', '#2f5d2a', '#e8f5c0', '#f2f2f2'],
  ['SOCKEYE SPARK', '#e8423c', '#ffffff', '#1f2a5c'],
  ['SEAWALL SPROCKETS', '#1d2f6f', '#8fe3ff', '#ffffff'],
]);

// Atlas rectangles in pixels [x, y, w, h].
const PX = {
  start: [0, 144, 128, 24],
  dist0: [128, 144, 32, 24], dist1: [160, 144, 32, 24], dist2: [192, 144, 32, 24],
  hazard: [224, 144, 32, 24],
  chevron: [0, 168, 32, 32], arrow: [32, 168, 32, 32], checker: [64, 168, 32, 32], mesh: [96, 168, 32, 32],
  crowd0: [128, 168, 16, 32], crowd1: [144, 168, 16, 32], crowd2: [160, 168, 16, 32], crowd3: [176, 168, 16, 32],
  tyre: [192, 168, 16, 32], hay: [208, 168, 32, 32], white: [240, 168, 8, 32], cone: [248, 168, 8, 32],
  closed: [0, 200, 64, 40], jersey: [64, 200, 64, 20], water: [64, 220, 64, 20],
  digits: [128, 200, 96, 16], cp: [128, 216, 96, 12], truss: [224, 200, 32, 24],
  marshal: [128, 228, 64, 12], glass: [192, 228, 32, 12], lampRed: [224, 224, 16, 16], lampGreen: [240, 224, 16, 16],
  barricade: [0, 240, 64, 16], timing: [64, 240, 64, 16], raceday: [128, 240, 96, 16], wheel: [224, 240, 16, 16], lampAmber: [240, 240, 16, 16],
};
for (let k = 0; k < BRAND_COUNT; k++) PX['brand' + k] = [(k % 2) * 128, (k >> 1) * 24, 128, 24];

/** uv rectangles [u0, v0, u1, v1] with a half-texel inset (v0 = top). */
export const RECT = {};
for (const k of Object.keys(PX)) {
  const [x, y, w, h] = PX[k];
  RECT[k] = [(x + 0.5) / ATLAS_SIZE, (y + 0.5) / ATLAS_SIZE, (x + w - 0.5) / ATLAS_SIZE, (y + h - 0.5) / ATLAS_SIZE];
}
const sub = (r, a, b, c = 0, d = 1) => [r[0] + (r[2] - r[0]) * a, r[1] + (r[3] - r[1]) * c, r[0] + (r[2] - r[0]) * b, r[1] + (r[3] - r[1]) * d];

// ------------------------------------------------------------------------------------- atlas

const FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", Impact, "Helvetica Neue", Arial, sans-serif';

function fitText(ctx, text, x, y, w, h, color, weight = '800 italic') {
  ctx.save();
  const size = Math.round(h * 0.86);
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const m = ctx.measureText(text).width || 1;
  const sx = Math.min(1.25, w / m);
  ctx.translate(x + w / 2, y + h / 2 + 0.5);
  ctx.scale(sx, 1);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
function hashRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paint the whole atlas. ctx: CanvasRenderingContext2D of a 256x256 canvas (transparent). */
export function paintAtlas(ctx) {
  const S = ATLAS_SIZE;
  ctx.clearRect(0, 0, S, S);
  const rnd = hashRand(77);
  const R = (k, f) => { const [x, y, w, h] = PX[k]; ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.translate(x, y); f(w, h); ctx.restore(); };
  const fill = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };

  // sponsor banners
  for (let k = 0; k < BRAND_COUNT; k++) {
    const [name, bg, fg, ac] = BRANDS[k];
    R('brand' + k, (w, h) => {
      fill(bg, 0, 0, w, h);
      // accent device on the left, different per brand
      ctx.fillStyle = ac;
      const m = k % 4;
      if (m === 0) { ctx.beginPath(); ctx.arc(12, h / 2, 7, 0, 7); ctx.fill(); fill(bg, 9, h / 2 - 1, 6, 2); }
      else if (m === 1) { for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(4 + i * 6, h - 4); ctx.lineTo(10 + i * 6, 4); ctx.lineTo(13 + i * 6, 4); ctx.lineTo(7 + i * 6, h - 4); ctx.fill(); } }
      else if (m === 2) { ctx.beginPath(); ctx.moveTo(4, h - 5); ctx.lineTo(12, 4); ctx.lineTo(20, h - 5); ctx.fill(); }
      else { fill(ac, 4, 5, 15, 3); fill(ac, 4, 10, 15, 3); fill(ac, 4, 15, 15, 3); }
      fitText(ctx, name, 25, 2, w - 29, h - 4, fg);
      fill(ac, 0, h - 2, w, 2);
    });
  }
  R('start', (w, h) => {
    fill('#f4f4f0', 0, 0, w, h);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) if ((i + j) & 1) { fill('#111', i * 6, j * 6, 6, 6); fill('#111', w - 12 + i * 6, j * 6, 6, 6); }
      else { fill('#fff', i * 6, j * 6, 6, 6); fill('#fff', w - 12 + i * 6, j * 6, 6, 6); }
    fitText(ctx, 'START / FINISH', 14, 2, w - 28, h - 3, '#c4161c');
  });
  ['150', '100', '50'].forEach((txt, i) => R('dist' + i, (w, h) => {
    fill('#f6f6f2', 0, 0, w, h); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
    fitText(ctx, txt, 3, 3, w - 6, h - 5, '#111', '800');
  }));
  R('hazard', (w, h) => {
    fill('#ffd23a', 0, 0, w, h); ctx.fillStyle = '#15171c';
    for (let i = -h; i < w + h; i += 12) { ctx.beginPath(); ctx.moveTo(i, h); ctx.lineTo(i + h, 0); ctx.lineTo(i + h + 6, 0); ctx.lineTo(i + 6, h); ctx.fill(); }
  });
  R('chevron', (w, h) => {
    fill('#f6f6f2', 0, 0, w, h); ctx.fillStyle = '#d3201f';
    // one chevron pointing right (+u); boards repeat the tile
    ctx.beginPath(); ctx.moveTo(4, 0); ctx.lineTo(18, 0); ctx.lineTo(30, h / 2); ctx.lineTo(18, h); ctx.lineTo(4, h); ctx.lineTo(16, h / 2); ctx.closePath(); ctx.fill();
  });
  R('arrow', (w, h) => {
    fill('#101114', 0, 0, w, h); ctx.strokeStyle = '#3a3d44'; ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    ctx.fillStyle = '#ffb21c'; // LED dots forming an arrow pointing right (+u)
    const dot = (x, y) => { ctx.beginPath(); ctx.arc(x, y, 1.7, 0, 7); ctx.fill(); };
    for (let i = 0; i < 5; i++) dot(6 + i * 4.5, 16);
    for (let i = 1; i <= 3; i++) { dot(24 - i * 3.6 + 3, 16 - i * 3.6); dot(24 - i * 3.6 + 3, 16 + i * 3.6); }
    dot(27, 16);
  });
  R('checker', (w, h) => { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) fill((i + j) & 1 ? '#111214' : '#f4f4f0', i * 8, j * 8, 8, 8); });
  R('mesh', (w, h) => {
    ctx.clearRect(0, 0, w, h); ctx.strokeStyle = '#b9c0c6'; ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(i * 4 + 0.5, 0); ctx.lineTo(i * 4 + 0.5, h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * 4 + 0.5); ctx.lineTo(w, i * 4 + 0.5); ctx.stroke(); }
    ctx.strokeStyle = '#8f979e'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
  });
  for (let v = 0; v < 4; v++) R('crowd' + v, (w, h) => {
    ctx.clearRect(0, 0, w, h);
    const skin = ['#e8b796', '#c98d63', '#f1c7a5', '#8d5a3c'][v];
    ctx.fillStyle = '#ffffff'; // shirt: tinted by vertex colour
    ctx.beginPath(); ctx.moveTo(3, h); ctx.lineTo(3, 13); ctx.quadraticCurveTo(8, 9, 13, 13); ctx.lineTo(13, h); ctx.fill();
    if (v & 1) { fill('#ffffff', 0, 4, 3, 11); fill('#ffffff', 13, 4, 3, 11); fill(skin, 0, 2, 3, 3); fill(skin, 13, 2, 3, 3); } // arms up
    else { fill('#ffffff', 1, 13, 2, 9); fill('#ffffff', 13, 13, 2, 9); }
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(8, 7, 3.6, 0, 7); ctx.fill();
    ctx.fillStyle = ['#2a1c12', '#111', '#7a5a2a', '#d9c27a'][(v + 1) % 4]; ctx.beginPath(); ctx.arc(8, 5.6, 3.7, Math.PI, 0); ctx.fill();
    fill('#3b4252', 3, h - 9, 10, 9); // legs / lower body, slightly darker so rows read
  });
  R('tyre', (w, h) => {
    for (let j = 0; j < 5; j++) {
      const y = j * 6.4;
      const g = ctx.createLinearGradient(0, y, 0, y + 6.4);
      g.addColorStop(0, '#6c6c6c'); g.addColorStop(0.25, '#e8e8e8'); g.addColorStop(0.6, '#bdbdbd'); g.addColorStop(1, '#4a4a4a');
      ctx.fillStyle = g; ctx.fillRect(0, y, w, 6.5);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < w; i += 4) ctx.fillRect(i, y + 2, 1, 3);
    }
  });
  R('hay', (w, h) => {
    fill('#cfa94a', 0, 0, w, h);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = ['#e3c468', '#b78f35', '#d9b656', '#a67f2c'][(rnd() * 4) | 0]; ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 5, 1); }
    fill('#5a4a2a', 0, 9, w, 1); fill('#5a4a2a', 0, 22, w, 1);
  });
  R('white', (w, h) => fill('#ffffff', 0, 0, w, h));
  R('cone', (w, h) => { fill('#f26a12', 0, 0, w, h); fill('#f4f4f0', 0, 7, w, 6); fill('#f4f4f0', 0, 17, w, 3); fill('#c24e08', 0, h - 4, w, 4); });
  R('closed', (w, h) => {
    fill('#f6f6f2', 0, 0, w, 24); ctx.strokeStyle = '#c4161c'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, 22);
    fitText(ctx, 'ROAD', 3, 2, w - 6, 11, '#c4161c', '800'); fitText(ctx, 'CLOSED', 3, 12, w - 6, 11, '#c4161c', '800');
    fill('#ffd23a', 0, 24, w, 16); fitText(ctx, 'RACE DAY', 3, 25, w - 6, 14, '#15171c');
  });
  R('jersey', (w, h) => {
    fill('#b9b6ac', 0, 0, w, h);
    for (let i = 0; i < 150; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)'; ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1); }
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    fill('rgba(0,0,0,0.30)', 0, 0, 1, h); fill('rgba(0,0,0,0.30)', w - 1, 0, 1, h); // joint shadows
    fill('rgba(40,30,20,0.25)', 20, 4, 2, h - 4); fill('rgba(40,30,20,0.18)', 45, 6, 1, h - 6); // streaks
    fill('#3a3a38', 12, h - 3, 6, 3); fill('#3a3a38', w - 18, h - 3, 6, 3); // drain slots
  });
  R('water', (w, h) => {
    fill('#ffffff', 0, 0, w, h);
    fill('rgba(0,0,0,0.16)', 5, 4, 22, 9); fill('rgba(0,0,0,0.16)', 37, 4, 22, 9); // moulded recesses
    fill('rgba(255,255,255,0.5)', 5, 4, 22, 1); fill('rgba(255,255,255,0.5)', 37, 4, 22, 1);
    fill('rgba(0,0,0,0.45)', 12, h - 4, 8, 4); fill('rgba(0,0,0,0.45)', w - 20, h - 4, 8, 4); // fork slots
    fill('rgba(0,0,0,0.25)', 0, 0, 1, h); fill('rgba(0,0,0,0.25)', w - 1, 0, 1, h);
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  R('digits', (w, h) => { fill('#f4f4f0', 0, 0, w, h); for (let i = 0; i < 8; i++) fitText(ctx, String(i + 1), i * 12, 0, 12, h, '#f4f4f0', '800'); });
  // digits are painted white on transparent so they tint with the paint colour
  { const [x, y, w, h] = PX.digits; ctx.clearRect(x, y, w, h); for (let i = 0; i < 8; i++) fitText(ctx, String(i + 1), x + i * 12 + 1, y + 1, 10, h - 1, '#ffffff', '800'); }
  R('cp', (w, h) => { fill('#12161f', 0, 0, w, h); fitText(ctx, 'CHECKPOINT', 4, 0, w - 8, h, '#ffc400'); });
  R('truss', (w, h) => {
    ctx.clearRect(0, 0, w, h); ctx.strokeStyle = '#c9ced4'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, -2, w - 3, h + 4); // chords
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(w - 2, h); ctx.moveTo(w - 2, 0); ctx.lineTo(2, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(w, 1); ctx.moveTo(0, h - 1); ctx.lineTo(w, h - 1); ctx.stroke();
  });
  R('marshal', (w, h) => { fill('#f26a12', 0, 0, w, h); fitText(ctx, 'RACE MARSHAL', 2, 0, w - 4, h, '#ffffff'); });
  R('glass', (w, h) => { const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#9fc4d6'); g.addColorStop(0.5, '#3f6274'); g.addColorStop(1, '#22394a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
  const lamp = (k, c0, c1) => R(k, (w, h) => {
    fill('#0c0d10', 0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2 - 1.5); g.addColorStop(0, c0); g.addColorStop(0.7, c1); g.addColorStop(1, '#0c0d10');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 1.5, 0, 7); ctx.fill();
  });
  lamp('lampRed', '#ffd6d0', '#ff2a1c'); lamp('lampGreen', '#e2ffd8', '#2cff4a'); lamp('lampAmber', '#fff2c8', '#ffab1c');
  R('barricade', (w, h) => {
    fill('#f6f6f2', 0, 0, w, h); ctx.fillStyle = '#e2571c';
    for (let i = -h; i < w + h; i += 16) { ctx.beginPath(); ctx.moveTo(i, h); ctx.lineTo(i + h, 0); ctx.lineTo(i + h + 8, 0); ctx.lineTo(i + 8, h); ctx.fill(); }
  });
  R('timing', (w, h) => { fill('#1d2f6f', 0, 0, w, h); fitText(ctx, 'TIMING', 3, 0, w - 6, h, '#ffffff'); });
  R('raceday', (w, h) => { fill('#c4161c', 0, 0, w, h); fitText(ctx, 'VANCOUVER RACE DAY', 3, 0, w - 6, h, '#ffffff'); });
  R('wheel', (w, h) => {
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#17181a'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 0.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#a9aeb4'; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#4a4d52'; ctx.beginPath(); ctx.arc(w / 2, h / 2, 1.5, 0, 7); ctx.fill();
  });
}

// ----------------------------------------------------------------------------------- builder

const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.a = []; this.i = []; this.glows = []; this.auxv = [0, 0, 0, 0]; this.glowAmt = 0; }
  /** Set the aux code for the following geometry: aux(code, phase, amount) + glow amount 0..1 in col.a. */
  aux(code = 0, phase = 0, amount = 0, glow = 0) { this.auxv = [code, phase & 255, 0, Math.round(amount)]; this.glowAmt = Math.round(glow * 255); return this; }
  vert(x, y, z, nx, ny, nz, col, shade, u, v, amount) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz);
    this.c.push(Math.min(255, col[0] * shade), Math.min(255, col[1] * shade), Math.min(255, col[2] * shade), this.glowAmt);
    this.u.push(u, v);
    this.a.push(this.auxv[0], this.auxv[1], 0, amount ?? this.auxv[3]);
    return this.p.length / 3 - 1;
  }
  /**
   * Quad p0..p3 = bottom-left, bottom-right, top-right, top-left as the viewer of its front sees it.
   * col [r,g,b]; rect = atlas uv rect; o: { ao (shade of the bottom edge, default 0.8), amt:[a0,a1,a2,a3] }
   */
  quad(p0, p1, p2, p3, col, rect = RECT.white, o = {}) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p3[0] - p0[0], by = p3[1] - p0[1], bz = p3[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const ao = o.ao ?? 0.8, top = o.top ?? 1, amt = o.amt;
    const i0 = this.vert(p0[0], p0[1], p0[2], nx, ny, nz, col, ao, rect[0], rect[3], amt && amt[0]);
    const i1 = this.vert(p1[0], p1[1], p1[2], nx, ny, nz, col, ao, rect[2], rect[3], amt && amt[1]);
    const i2 = this.vert(p2[0], p2[1], p2[2], nx, ny, nz, col, top, rect[2], rect[1], amt && amt[2]);
    const i3 = this.vert(p3[0], p3[1], p3[2], nx, ny, nz, col, top, rect[0], rect[1], amt && amt[3]);
    this.i.push(i0, i1, i2, i0, i2, i3);
    return this;
  }
  tri(p0, p1, p2, col, rect = RECT.white, o = {}) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const um = (rect[0] + rect[2]) / 2, vm = (rect[1] + rect[3]) / 2, amt = o.amt, sh = o.ao ?? 1;
    const i0 = this.vert(p0[0], p0[1], p0[2], nx, ny, nz, col, sh, um, vm, amt && amt[0]);
    const i1 = this.vert(p1[0], p1[1], p1[2], nx, ny, nz, col, sh, um, vm, amt && amt[1]);
    const i2 = this.vert(p2[0], p2[1], p2[2], nx, ny, nz, col, sh, um, vm, amt && amt[2]);
    this.i.push(i0, i1, i2);
    return this;
  }
  /** Vertical card in the plane z = const. facing -1: front towards -Z (the track), +1: towards +Z. */
  card(xa, xb, y0, y1, z, col, rect, facing = -1, o = {}) {
    const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
    if (facing < 0) return this.quad([hi, y0, z], [lo, y0, z], [lo, y1, z], [hi, y1, z], col, rect, o);
    return this.quad([lo, y0, z], [hi, y0, z], [hi, y1, z], [lo, y1, z], col, rect, o);
  }
  /** Vertical card in the plane x = const, facing +-X. */
  cardX(za, zb, y0, y1, x, col, rect, facing = 1, o = {}) {
    const lo = Math.min(za, zb), hi = Math.max(za, zb);
    if (facing > 0) return this.quad([x, y0, hi], [x, y0, lo], [x, y1, lo], [x, y1, hi], col, rect, o);
    return this.quad([x, y0, lo], [x, y0, hi], [x, y1, hi], [x, y1, lo], col, rect, o);
  }
  /** Axis-aligned box. faces: string of any of 'x X y Y z Z' (lower = min side). Default all but the bottom. */
  box(x0, y0, z0, x1, y1, z1, col, o = {}) {
    const f = o.faces ?? 'xXYzZ', r = o.rect ?? RECT.white, ao = o.ao ?? 0.78;
    const rs = o.rects || {};
    if (f.includes('z')) this.card(x0, x1, y0, y1, z0, o.cz ?? col, rs.z ?? r, -1, { ao });
    if (f.includes('Z')) this.card(x0, x1, y0, y1, z1, o.cZ ?? col, rs.Z ?? r, 1, { ao });
    if (f.includes('X')) this.cardX(z0, z1, y0, y1, x1, o.cX ?? col, rs.X ?? r, 1, { ao });
    if (f.includes('x')) this.cardX(z0, z1, y0, y1, x0, o.cx ?? col, rs.x ?? r, -1, { ao });
    if (f.includes('Y')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o.cY ?? col, rs.Y ?? RECT.white, { ao: 1 });
    if (f.includes('y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], o.cy ?? col.map((v) => v * 0.6), RECT.white, { ao: 1 });
    return this;
  }
  /** Extrude a closed (z, y) profile along X from x0 to x1 (sides only when caps = false). */
  extrudeX(profile, x0, x1, col, rect, caps = true, o = {}) {
    const n = profile.length;
    const yMin = o.vMin ?? 0, yMax = o.vMax ?? Math.max(...profile.map((q) => q[1]));
    const vOf = (y) => rect[3] + (rect[1] - rect[3]) * Math.max(0, Math.min(1, (y - yMin) / (yMax - yMin || 1)));
    for (let k = 0; k < n - 1; k++) {
      const a = profile[k], b = profile[k + 1];
      let nz = b[1] - a[1], ny = -(b[0] - a[0]);
      const l = Math.hypot(nz, ny) || 1;
      nz /= l; ny /= l;
      const shA = o.shade ? o.shade(a[1]) : 1, shB = o.shade ? o.shade(b[1]) : 1;
      const c = o.colorOf ? o.colorOf(k) : col;
      const i0 = this.vert(x0, a[1], a[0], 0, ny, nz, c, shA, rect[0], vOf(a[1]));
      const i1 = this.vert(x1, a[1], a[0], 0, ny, nz, c, shA, rect[2], vOf(a[1]));
      const i2 = this.vert(x1, b[1], b[0], 0, ny, nz, c, shB, rect[2], vOf(b[1]));
      const i3 = this.vert(x0, b[1], b[0], 0, ny, nz, c, shB, rect[0], vOf(b[1]));
      this.i.push(i0, i1, i2, i0, i2, i3);
    }
    if (caps) {
      for (const [x, nx] of [[x0, -1], [x1, 1]]) {
        const base = this.p.length / 3;
        for (let k = 0; k < n; k++) this.vert(x, profile[k][1], profile[k][0], nx, 0, 0, o.capCol ?? col, 0.72, RECT.white[0], RECT.white[1]);
        for (let k = 1; k < n - 1; k++) this.i.push(base, base + k, base + k + 1);
      }
    }
    return this;
  }
  /** Vertical n-sided prism around (cx, cz): radius r0 at y0, r1 at y1. Sides only (+ top cap when cap). */
  prism(cx, cz, r0, r1, y0, y1, sides, col, rect = RECT.white, cap = false, o = {}) {
    const rot = o.rot ?? 0;
    for (let k = 0; k < sides; k++) {
      const a0 = rot + (k / sides) * Math.PI * 2, a1 = rot + ((k + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const sh = 0.72 + 0.28 * (0.5 + 0.5 * Math.cos((a0 + a1) / 2 + 2.2)); // baked side shading so facets read
      const cc = o.colorOf ? o.colorOf(k) : col;
      const r = o.rectOf ? o.rectOf(k) : rect;
      this.quad([cx + c0 * r0, y0, cz + s0 * r0], [cx + c1 * r0, y0, cz + s1 * r0], [cx + c1 * r1, y1, cz + s1 * r1], [cx + c0 * r1, y1, cz + s0 * r1],
        cc.map((v) => v * sh), r, { ao: o.ao ?? 0.8 });
    }
    if (cap) {
      const base = this.p.length / 3;
      const cc = o.capCol ?? col;
      for (let k = 0; k < sides; k++) { const a = rot + (k / sides) * Math.PI * 2; this.vert(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, cc, 1, RECT.white[0], RECT.white[1]); }
      for (let k = 1; k < sides - 1; k++) this.i.push(base, base + k + 1, base + k);
    }
    return this;
  }
  /** Thin post: 3-sided prism (6 triangles). */
  post(cx, cz, r, y0, y1, col) { return this.prism(cx, cz, r, r, y0, y1, 3, col, RECT.white, false, { rot: Math.PI / 6 }); }
  glow(x, y, z, size, color, code = AUX.LAMP_NIGHT, phase = 0) { const c = hex(color); this.glows.push({ x, y, z, size, r: c[0], g: c[1], b: c[2], code, phase }); return this; }
  finish() {
    const n = this.p.length / 3;
    let minY = Infinity, maxY = -Infinity;
    for (let k = 1; k < this.p.length; k += 3) { if (this.p[k] < minY) minY = this.p[k]; if (this.p[k] > maxY) maxY = this.p[k]; }
    return {
      pos: new Float32Array(this.p), nrm: new Float32Array(this.n), col: new Uint8Array(this.c.map((v) => Math.max(0, Math.min(255, Math.round(v))))),
      uv: new Float32Array(this.u), aux: new Uint8Array(this.a), idx: new Uint32Array(this.i), glows: this.glows,
      verts: n, tris: this.i.length / 3, minY, maxY,
    };
  }
}

// ------------------------------------------------------------------------------------- models

const C = {
  concrete: [255, 255, 255], red: hex(0xd8261c), white: hex(0xf2f2ee), black: hex(0x1b1c1f), tyre: hex(0x4a4b50),
  steel: hex(0x9aa1a8), darkSteel: hex(0x555b63), orange: hex(0xf26a12), yellow: hex(0xffc400), navy: hex(0x0b1020),
  blue: hex(0x1c6fd0), green: hex(0x2f9a4a), wood: hex(0x8a6a44), amber: hex(0xffab1c),
};
const SHIRTS = [0xd8261c, 0x1c6fd0, 0xffc400, 0xf2f2ee, 0x2f9a4a, 0xf26a12, 0x7a3fb0, 0x22c0c8, 0xe85a9a, 0x30343c, 0xb9d936, 0xffffff].map(hex);

function jersey(v) {
  const b = new Builder();
  // New Jersey profile: 0.60 m base, 0.81 m high, 3.0 m long; (z, y) clockwise from the front toe
  const prof = [[-0.3, -SKIRT], [-0.3, 0.075], [-0.165, 0.33], [-0.1, 0.81], [0.1, 0.81], [0.165, 0.33], [0.3, 0.075], [0.3, -SKIRT]];
  const stripe = v === 1;
  b.extrudeX(prof, -1.5, 1.5, C.concrete, RECT.jersey, true, {
    vMin: 0, vMax: 0.81, capCol: hex(0xa9a69c),
    colorOf: (k) => (stripe && (k === 2 || k === 4) ? [255, 236, 200] : k === 3 ? [236, 234, 226] : C.concrete),
  });
  if (stripe) {
    // painted hazard band on the upper faces (2 cm proud of the concrete, never coplanar)
    b.quad([1.5, 0.42, -0.165], [-1.5, 0.42, -0.165], [-1.5, 0.76, -0.125], [1.5, 0.76, -0.125], [255, 255, 255], sub(RECT.barricade, 0, 1), { ao: 1 });
  } else {
    b.aux(AUX.REFLECT, 0, 0, 0.9);
    b.quad([0.09, 0.5, -0.17], [-0.09, 0.5, -0.17], [-0.09, 0.6, -0.16], [0.09, 0.6, -0.16], C.amber, RECT.white, { ao: 1 });
    b.aux();
  }
  return b.finish();
}

function water(v) {
  const b = new Builder();
  const col = v === 1 ? C.white : C.red;
  const prof = [[-0.25, -SKIRT], [-0.25, 0.18], [-0.19, 0.3], [-0.19, 0.88], [-0.13, 1.0], [0.13, 1.0], [0.19, 0.88], [0.19, 0.3], [0.25, 0.18], [0.25, -SKIRT]];
  b.extrudeX(prof, -1.0, 1.0, col, RECT.water, true, { vMin: 0, vMax: 1.0, capCol: col.map((c) => c * 0.8), colorOf: (k) => (k === 4 ? col.map((c) => Math.min(255, c * 1.08)) : col) });
  b.aux(AUX.REFLECT, 0, 0, 0.8);
  b.quad([0.1, 0.62, -0.2], [-0.1, 0.62, -0.2], [-0.1, 0.72, -0.2], [0.1, 0.72, -0.2], v === 1 ? C.red : C.white, RECT.white, { ao: 1 });
  b.aux();
  return b.finish();
}

/**
 * Low kerb-line barrier, 3.5 m: v0 = two water-filled plastic blocks (red | white) as one piece, v1 = a low
 * concrete block. Sides + the two outer end caps only (no cap at the joint): 28 tris.
 */
function rail(v) {
  const b = new Builder();
  if (v === 1) {
    const prof = [[-0.27, -SKIRT], [-0.27, 0.1], [-0.15, 0.34], [-0.12, 0.8], [0.12, 0.8], [0.15, 0.34], [0.27, 0.1], [0.27, -SKIRT]];
    b.extrudeX(prof, -1.75, 1.75, C.concrete, RECT.jersey, true, {
      vMin: 0, vMax: 0.8, capCol: hex(0xa9a69c), colorOf: (k) => (k === 3 ? [236, 234, 226] : C.concrete),
    });
    return b.finish();
  }
  const prof = [[-0.25, -SKIRT], [-0.25, 0.2], [-0.15, 0.85], [0.15, 0.85], [0.25, 0.2], [0.25, -SKIRT]];
  for (const [x0, x1, col] of [[-1.75, 0, C.red], [0, 1.75, C.white]]) {
    b.extrudeX(prof, x0, x1, col, RECT.water, false, { vMin: 0, vMax: 1.0, colorOf: (k) => (k === 2 ? col.map((c) => Math.min(255, c * 1.08)) : col) });
  }
  endCaps(b, prof, -1.75, 1.75, [190, 60, 52], [200, 200, 196]);
  return b.finish();
}
function endCaps(b, prof, x0, x1, col0, col1 = col0) {
  for (const [x, nx, col] of [[x0, -1, col0], [x1, 1, col1]]) {
    const pts = nx < 0 ? prof.slice().reverse() : prof;
    for (let k = 1; k < pts.length - 1; k++) {
      b.tri([x, pts[0][1], pts[0][0]], [x, pts[k][1], pts[k][0]], [x, pts[k + 1][1], pts[k + 1][0]], col, RECT.white, { ao: 0.75 });
    }
  }
}

function tyres(v) {
  const b = new Builder();
  const col = v === 1 ? hex(0xe9e9e4) : v === 2 ? hex(0xd23a2e) : C.tyre;
  b.prism(0, 0, 0.325, 0.325, -SKIRT, 1.0, 6, col, RECT.tyre, true, { capCol: hex(0x17181a), ao: 0.62, rot: Math.PI / 6 });
  return b.finish();
}

function cone() {
  const b = new Builder();
  b.quad([-0.19, 0.03, 0.19], [0.19, 0.03, 0.19], [0.19, 0.03, -0.19], [-0.19, 0.03, -0.19], hex(0x2a2a2c), RECT.white, { ao: 1 });
  b.prism(0, 0, 0.21, 0.035, -SKIRT, 0.7, 6, [255, 255, 255], sub(RECT.cone, 0, 1, 0, 0.66 + 0.34), false, { ao: 0.85 });
  return b.finish();
}

function chevron(v) {
  const b = new Builder();
  const big = !!(v & 2), mirror = !!(v & 1);
  const n = big ? 3 : 2, w = n * 0.8, y0 = 1.05, y1 = 2.25;
  for (const sx of [-1, 1]) b.post(sx * (w / 2 - 0.25), 0.03, 0.055, -SKIRT, y0 + 0.1, C.darkSteel);
  // tile u points right for the viewer; the viewer of a -Z face sees +X on the left
  for (let k = 0; k < n; k++) {
    const xa = w / 2 - k * 0.8, xb = xa - 0.8;
    const r = mirror ? [RECT.chevron[2], RECT.chevron[1], RECT.chevron[0], RECT.chevron[3]] : RECT.chevron;
    b.card(xa, xb, y0, y1, -0.04, [255, 255, 255], r, -1, { ao: 0.92 });
  }
  b.card(-w / 2, w / 2, y0, y1, 0.0, hex(0x7d848c), RECT.white, 1, { ao: 0.85 });
  return b.finish();
}

function arrowBoard(v) {
  const b = new Builder();
  const mirror = !!(v & 1);
  b.box(-0.45, -SKIRT, -0.3, 0.45, 0.16, 0.3, hex(0x3a3d44), { faces: 'xXYzZ' });
  b.post(0, 0, 0.06, 0.16, 1.2, C.darkSteel);
  const r = mirror ? [RECT.arrow[2], RECT.arrow[1], RECT.arrow[0], RECT.arrow[3]] : RECT.arrow;
  b.aux(AUX.LAMP_BLINK, 0, 0, 0.85);
  b.card(-0.65, 0.65, 1.15, 2.4, -0.06, [255, 255, 255], r, -1, { ao: 1 });
  b.aux();
  b.card(-0.65, 0.65, 1.15, 2.4, 0.0, hex(0x2a2c31), RECT.white, 1, { ao: 0.85 });
  return b.finish();
}

function closedSign() {
  const b = new Builder();
  // type-III barricade: two uprights, three striped rails, sign on top, two flashing lamps
  for (const sx of [-1, 1]) {
    b.post(sx * 1.0, 0, 0.05, -SKIRT, 1.55, hex(0xe8e8e2));
    b.box(sx * 1.0 - 0.07, -SKIRT, -0.4, sx * 1.0 + 0.07, 0.07, 0.4, hex(0x4a4d52), { faces: sx > 0 ? 'XY' : 'xY' }); // foot
  }
  for (let k = 0; k < 3; k++) {
    const y = 0.42 + k * 0.38;
    b.card(-1.22, 1.22, y, y + 0.2, -0.06, [255, 255, 255], RECT.barricade, -1, { ao: 0.95 });
    b.card(-1.22, 1.22, y, y + 0.2, 0.06, [255, 255, 255], RECT.barricade, 1, { ao: 0.95 });
  }
  b.card(-0.62, 0.62, 1.22, 2.0, -0.08, [255, 255, 255], RECT.closed, -1, { ao: 0.95 });
  b.card(-0.62, 0.62, 1.22, 2.0, 0.08, [255, 255, 255], RECT.closed, 1, { ao: 0.95 });
  for (const sx of [-1, 1]) {
    b.aux(AUX.LAMP_BLINK, sx > 0 ? 128 : 0, 0, 1);
    b.box(sx * 1.0 - 0.08, 1.55, -0.07, sx * 1.0 + 0.08, 1.73, 0.07, C.amber, { faces: 'zZ', ao: 1 });
    b.aux();
    b.glow(sx * 1.0, 1.64, 0, 0.7, 0xffab1c, AUX.LAMP_BLINK, sx > 0 ? 128 : 0);
  }
  return b.finish();
}

function fence(v) {
  const b = new Builder();
  b.card(-1.75, 1.75, 0.12, 2.0, 0, [255, 255, 255], RECT.mesh, -1, { ao: 0.9 });
  for (const sx of [-1, 1]) b.box(sx * 1.45 - 0.3, -SKIRT, -0.12, sx * 1.45 + 0.3, 0.14, 0.12, hex(0x8d8f8c), { faces: 'YzZ' });
  if (v >= 1) b.card(-1.65, 1.65, 0.5, 1.42, -0.035, [255, 255, 255], RECT['brand' + ((v - 1) % BRAND_COUNT)], -1, { ao: 0.93 });
  return b.finish();
}

const PENNANT = [0xd8261c, 0xf2f2ee, 0x1c6fd0, 0xffc400, 0x2f9a4a].map(hex);
function bunting(w, v) {
  const b = new Builder();
  const H = 6.9, sag = 0.9, half = w / 2;
  for (const sx of [-1, 1]) b.post(sx * half, 0, 0.07, -SKIRT, H + 0.1, C.darkSteel);
  const n = Math.max(4, Math.ceil(w / 1.25));
  const yAt = (t) => H - sag * (1 - (2 * t - 1) * (2 * t - 1));
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    const x0 = -half + w * t0, x1 = -half + w * t1, y0 = yAt(t0), y1 = yAt(t1);
    b.aux();
    b.quad([x0, y0 - 0.03, 0], [x1, y1 - 0.03, 0], [x1, y1, 0], [x0, y0, 0], hex(0x2a2c31), RECT.white, { ao: 1 });
    for (let q = 0; q < 2; q++) {
      const ta = t0 + (t1 - t0) * (q * 0.5 + 0.06), tb = t0 + (t1 - t0) * (q * 0.5 + 0.44);
      const xa = -half + w * ta, xb = -half + w * tb, ya = yAt(ta) - 0.03, yb = yAt(tb) - 0.03;
      b.aux(AUX.FLUTTER, (k * 2 + q) * 37, 0, 0);
      b.tri([xa, ya, 0], [xb, yb, 0], [(xa + xb) / 2, Math.min(ya, yb) - 0.55, 0], PENNANT[(k * 2 + q + v) % PENNANT.length], RECT.white, { amt: [0, 0, 60], ao: 1 });
    }
  }
  return b.aux().finish();
}

function flag(v) {
  const b = new Builder();
  const [, bg, , ac] = BRANDS[v % BRAND_COUNT];
  const cb = hex(parseInt(bg.slice(1), 16)), ca = hex(parseInt(ac.slice(1), 16));
  b.box(-0.28, -SKIRT, -0.28, 0.28, 0.06, 0.28, hex(0x3a3d44), { faces: 'Yz' });
  b.post(0, 0, 0.03, 0.06, 4.2, hex(0xd9dde2));
  b.aux(AUX.FLUTTER, v * 53, 0, 0);
  b.quad([0.03, 0.9, 0], [0.62, 1.0, 0], [0.7, 2.6, 0], [0.03, 2.6, 0], cb, RECT.white, { ao: 1, amt: [0, 40, 70, 0] });
  b.quad([0.03, 2.6, 0], [0.7, 2.6, 0], [0.5, 4.15, 0], [0.03, 4.2, 0], ca, RECT.white, { ao: 1, amt: [0, 70, 50, 0] });
  return b.aux().finish();
}

function hay(v) {
  const b = new Builder();
  const r = { z: RECT.hay, Z: RECT.hay, x: sub(RECT.hay, 0, 0.5), X: sub(RECT.hay, 0, 0.5), Y: RECT.hay };
  b.box(-0.5, -SKIRT, -0.25, 0.5, 0.42, 0.25, [255, 255, 255], { rects: r, ao: 0.7 });
  if (v === 1) b.box(-0.42, 0.42, -0.22, 0.46, 0.82, 0.24, [250, 244, 230], { rects: r, ao: 0.85 });
  return b.finish();
}

function foam(v) {
  const b = new Builder();
  b.box(-0.5, -SKIRT, -0.3, 0.5, 0.6, 0.3, v === 1 ? hex(0xffc400) : hex(0x1c6fd0), { ao: 0.75, cY: v === 1 ? hex(0xffd84a) : hex(0x3a8ae6) });
  return b.finish();
}

function distBoard(v) {
  const b = new Builder();
  b.box(-0.3, -SKIRT, -0.1, 0.3, 0.08, 0.1, hex(0x4a4d52), { faces: 'Yz' });
  b.post(0, 0, 0.04, 0.08, 0.95, C.darkSteel);
  const r = RECT['dist' + (v % 3)];
  b.card(-0.5, 0.5, 0.9, 1.65, -0.045, [255, 255, 255], r, -1, { ao: 0.95 });
  b.card(-0.5, 0.5, 0.9, 1.65, 0.0, hex(0x7d848c), RECT.white, 1, { ao: 0.85 });
  return b.finish();
}

/** Lattice-box column / beam made of truss tiles (alpha tested). */
function trussColumn(b, cx, cz, half, y0, y1, cell, col) {
  const n = Math.max(1, Math.round((y1 - y0) / cell));
  for (let k = 0; k < n; k++) {
    const a = y0 + ((y1 - y0) * k) / n, c = y0 + ((y1 - y0) * (k + 1)) / n;
    b.card(cx - half, cx + half, a, c, cz - half, col, RECT.truss, -1, { ao: 1 });
    b.card(cx - half, cx + half, a, c, cz + half, col, RECT.truss, 1, { ao: 1 });
    b.cardX(cz - half, cz + half, a, c, cx - half, col, RECT.truss, -1, { ao: 1 });
    b.cardX(cz - half, cz + half, a, c, cx + half, col, RECT.truss, 1, { ao: 1 });
  }
}
// truss tile turned 90 degrees for horizontal members (uv corners rotated)
function trussBeamFace(b, x0, x1, y0, y1, z, facing, col) {
  const r = RECT.truss;
  const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
  const p = facing < 0 ? [[hi, y0, z], [lo, y0, z], [lo, y1, z], [hi, y1, z]] : [[lo, y0, z], [hi, y0, z], [hi, y1, z], [lo, y1, z]];
  // rotate uv: bottom-left takes the tile's top-left, etc.
  const n = b.p.length / 3;
  b.quad(p[0], p[1], p[2], p[3], col, r, { ao: 1 });
  const u = b.u, o = n * 2;
  u[o] = r[0]; u[o + 1] = r[1]; u[o + 2] = r[0]; u[o + 3] = r[3]; u[o + 4] = r[2]; u[o + 5] = r[3]; u[o + 6] = r[2]; u[o + 7] = r[1];
}

function gantry(w, cx) {
  const b = new Builder();
  const half = w / 2, H = 6.3, top = 7.0, steel = hex(0xd3d8de);
  for (const sx of [-1, 1]) {
    b.box(sx * half - 0.55, -SKIRT, -0.55, sx * half + 0.55, 0.5, 0.55, hex(0xb9b6ac), { rect: sub(RECT.jersey, 0, 0.4), ao: 0.7 }); // ballast block
    trussColumn(b, sx * half, 0, 0.26, 0.5, top, 1.3, steel);
  }
  // beam: lattice front and back, plain top / bottom
  const x0 = -half - 0.3, x1 = half + 0.3;
  const n = Math.max(2, Math.round((x1 - x0) / 1.4));
  for (let k = 0; k < n; k++) {
    const a = x0 + ((x1 - x0) * k) / n, c = x0 + ((x1 - x0) * (k + 1)) / n;
    trussBeamFace(b, a, c, H, top, -0.3, -1, steel);
    trussBeamFace(b, a, c, H, top, 0.3, 1, steel);
  }
  b.quad([x0, top, 0.3], [x1, top, 0.3], [x1, top, -0.3], [x0, top, -0.3], hex(0x8b9299), RECT.white, { ao: 1 });
  b.quad([x0, H, -0.3], [x1, H, -0.3], [x1, H, 0.3], [x0, H, 0.3], hex(0x5d646b), RECT.white, { ao: 1 });
  // checkered valance under the beam, from leg to leg (drivers arrive from +Z looking at -Z)
  const m = Math.max(2, Math.round((w - 0.6) / 1.0));
  for (let k = 0; k < m; k++) {
    const a = -half + 0.3 + ((w - 0.6) * k) / m, c = -half + 0.3 + ((w - 0.6) * (k + 1)) / m;
    b.card(a, c, H - 0.62, H, 0.02, [255, 255, 255], sub(RECT.checker, 0, 1, 0, 0.5), 1, { ao: 0.92 });
  }
  // START / FINISH board above the road centre, readable from both directions
  const bw = Math.min(7.5, w - 2.4) / 2;
  b.card(cx - bw, cx + bw, top + 0.05, top + 0.05 + bw * 0.375, 0.32, [255, 255, 255], RECT.start, 1, { ao: 0.95 });
  b.card(cx - bw, cx + bw, top + 0.05, top + 0.05 + bw * 0.375, -0.32, [255, 255, 255], RECT.start, -1, { ao: 0.95 });
  // start lights: black panel under the beam, 3 red over 3 green, facing the grid (+Z)
  const lw = 1.5, ly0 = H - 2.0, ly1 = H - 0.66;
  b.box(cx - lw, ly0, 0.32, cx + lw, ly1, 0.5, hex(0x121316), { faces: 'xXyYzZ', ao: 0.9 });
  for (let k = 0; k < 3; k++) {
    const x = cx + (k - 1) * 0.95;
    b.aux(AUX.START_RED, k, 0, 1);
    b.card(x - 0.27, x + 0.27, ly1 - 0.62, ly1 - 0.08, 0.515, [255, 255, 255], RECT.lampRed, 1, { ao: 1 });
    b.glow(x, ly1 - 0.35, 0.56, 1.5, 0xff2a1c, AUX.START_RED, k);
    b.aux(AUX.START_GREEN, k, 0, 1);
    b.card(x - 0.27, x + 0.27, ly0 + 0.08, ly0 + 0.62, 0.515, [255, 255, 255], RECT.lampGreen, 1, { ao: 1 });
    b.glow(x, ly0 + 0.35, 0.56, 1.5, 0x2cff4a, AUX.START_GREEN, k);
  }
  b.aux();
  // floodlights on top of the beam
  for (const fx of [-0.36, -0.12, 0.12, 0.36]) {
    const x = cx + fx * w;
    b.aux(AUX.LAMP_NIGHT, 0, 0, 1);
    b.card(x - 0.22, x + 0.22, top + 0.02, top + 0.3, 0.36, hex(0xfff3d0), RECT.white, 1, { ao: 1 });
    b.aux();
    b.glow(x, top + 0.16, 0.45, 2.2, 0xfff0c0, AUX.LAMP_NIGHT, 0);
  }
  return b.finish();
}

function hut() {
  const b = new Builder();
  const wall = hex(0xf0efe9);
  b.box(-1.5, -SKIRT, -1.2, 1.5, 2.5, 1.2, wall, { ao: 0.78 });
  b.box(-1.62, 2.5, -1.34, 1.62, 2.64, 1.3, hex(0x1d2f6f), { faces: 'xXYzZy', ao: 1 });
  b.card(-1.5, 1.5, 0.75, 1.0, -1.215, hex(0x1d2f6f), RECT.white, -1, { ao: 1 }); // stripe
  b.aux(AUX.LAMP_NIGHT, 0, 0, 0.55);
  b.card(-1.2, 0.45, 1.1, 2.0, -1.215, [255, 255, 255], RECT.glass, -1, { ao: 0.9 }); // window to the track
  b.aux();
  b.card(0.7, 1.3, 0.02, 2.0, -1.215, hex(0x54607a), RECT.white, -1, { ao: 0.8 }); // door
  b.card(-1.0, 1.0, 2.66, 3.16, -1.3, [255, 255, 255], RECT.timing, -1, { ao: 1 });
  b.card(-1.0, 1.0, 2.66, 3.16, -1.26, [255, 255, 255], RECT.timing, 1, { ao: 1 });
  b.box(0.7, 2.64, 0.3, 1.3, 3.0, 0.9, hex(0xb9bec4), { ao: 0.8 }); // AC unit
  b.post(-1.1, 0.8, 0.03, 2.64, 4.1, C.darkSteel);
  return b.finish();
}

function crowdRow(b, x0, x1, y, z, n, tall, seed, hScale = 1) {
  const rnd = hashRand(seed);
  for (let k = 0; k < n; k++) {
    const x = x0 + ((x1 - x0) * (k + 0.5)) / n + (rnd() - 0.5) * 0.12;
    const h = tall * (0.9 + rnd() * 0.16) * hScale, hw = 0.3;
    const shirt = SHIRTS[(rnd() * SHIRTS.length) | 0];
    b.aux(AUX.CROWD, (rnd() * 255) | 0, 0, 0);
    b.card(x - hw, x + hw, y, y + h, z + (rnd() - 0.5) * 0.1, shirt, RECT['crowd' + ((rnd() * 4) | 0)], -1, { ao: 0.86, amt: [20, 20, 255, 255] });
  }
  b.aux();
}

function stand(v) {
  const b = new Builder();
  const W = 6.0, D = 2.25, tiers = 4, rise = 0.55, run = (2 * D - 0.5) / tiers;
  const steel = hex(0x8f979e), deck = hex(0xb7a98f);
  // stepped deck: front (track side) is -Z
  for (let k = 0; k < tiers; k++) {
    const z0 = -D + k * run, z1 = z0 + run, y = 0.7 + k * rise;
    b.card(-W, W, y - rise, y, z0, k === 0 ? [255, 255, 255] : steel, k === 0 ? RECT['brand' + ((v * 5 + 3) % BRAND_COUNT)] : RECT.white, -1, { ao: 0.85 });
    b.quad([-W, y, z1], [W, y, z1], [W, y, z0], [-W, y, z0], deck, RECT.white, { ao: 1 });
    crowdRow(b, -W + 0.3, W - 0.3, y, z0 + run * 0.55, 22, 0.95, 1000 + v * 77 + k * 13);
  }
  b.card(-W, W, -SKIRT, 0.7 - rise + 0.001, -D, steel.map((c) => c * 0.7), RECT.white, -1, { ao: 0.8 });
  const topY = 0.7 + (tiers - 1) * rise, back = D;
  b.card(-W, W, -SKIRT, topY + 1.1, back, hex(0x6d747b), RECT.white, 1, { ao: 0.7 });
  for (const sx of [-1, 1]) {
    // side panels: triangle under the steps + back strip
    b.tri([sx * W, -SKIRT, -D], [sx * W, -SKIRT, back], [sx * W, topY, back], hex(0x7d848c), RECT.white, { ao: 0.85 });
    b.cardX(back - 0.02, back, topY, topY + 1.1, sx * W, hex(0x6d747b), RECT.white, sx, { ao: 1 });
    b.post(sx * (W - 0.1), -D + 0.15, 0.06, 0.7, topY + 3.0, steel);
  }
  // canopy
  b.quad([-W - 0.2, topY + 3.05, -D - 0.3], [W + 0.2, topY + 3.05, -D - 0.3], [W + 0.2, topY + 2.4, back + 0.2], [-W - 0.2, topY + 2.4, back + 0.2],
    v === 1 ? hex(0x1d2f6f) : hex(0xc4161c), RECT.white, { ao: 1 });
  for (const fx of [-0.6, 0.6]) b.glow(fx * W, topY + 2.9, -D - 0.2, 2.0, 0xfff0c0, AUX.LAMP_NIGHT, 0);
  return b.finish();
}

function crowdStrip(v) {
  const b = new Builder();
  crowdRow(b, -2.0, 2.0, -0.05, 0.12, 4, 1.72, 300 + v * 31);
  crowdRow(b, -1.8, 1.9, -0.05, -0.2, 4, 1.68, 700 + v * 17);
  // feet reach below the origin so nobody floats
  for (let k = 1; k < b.p.length; k += 3) if (b.p[k] < 0) b.p[k] = -SKIRT;
  return b.finish();
}

function tower() {
  const b = new Builder();
  const h = 0.8, deckY = 4.6, steel = hex(0xc3c9cf);
  for (let k = 0; k < 3; k++) {
    const a = -SKIRT + ((deckY + SKIRT) * k) / 3, c = -SKIRT + ((deckY + SKIRT) * (k + 1)) / 3;
    b.card(-h, h, a, c, -h, steel, RECT.truss, -1, { ao: 1 });
    b.card(-h, h, a, c, h, steel, RECT.truss, 1, { ao: 1 });
    b.cardX(-h, h, a, c, -h, steel, RECT.truss, -1, { ao: 1 });
    b.cardX(-h, h, a, c, h, steel, RECT.truss, 1, { ao: 1 });
  }
  b.box(-0.95, deckY, -0.95, 0.95, deckY + 0.12, 0.95, hex(0x8a6a44), { faces: 'xXyYzZ', ao: 0.9 });
  b.card(-0.95, 0.95, deckY + 0.12, deckY + 1.1, -0.95, steel, RECT.mesh, -1, { ao: 1 });
  b.card(-0.95, 0.95, deckY + 0.12, deckY + 1.1, 0.95, steel, RECT.mesh, 1, { ao: 1 });
  b.cardX(-0.95, 0.95, deckY + 0.12, deckY + 1.1, -0.95, steel, RECT.mesh, -1, { ao: 1 });
  b.cardX(-0.95, 0.95, deckY + 0.12, deckY + 1.1, 0.95, steel, RECT.mesh, 1, { ao: 1 });
  // camera on a tripod post + operator
  b.post(-0.2, -0.45, 0.04, deckY + 0.12, deckY + 1.45, C.black);
  b.box(-0.38, deckY + 1.45, -0.9, -0.02, deckY + 1.75, -0.25, hex(0x24262b), { faces: 'xXyYzZ', ao: 0.9 });
  b.aux(AUX.CROWD, 90, 0, 0);
  b.card(0.15, 0.75, deckY + 0.12, deckY + 1.85, -0.1, hex(0xf26a12), RECT.crowd0, -1, { ao: 0.9, amt: [0, 0, 60, 60] });
  b.aux();
  b.quad([-1.05, deckY + 2.2, 1.05], [1.05, deckY + 2.2, 1.05], [1.05, deckY + 2.45, -1.05], [-1.05, deckY + 2.45, -1.05], hex(0xffc400), RECT.white, { ao: 1 });
  b.post(0.85, 0.85, 0.03, deckY + 0.12, deckY + 2.3, C.darkSteel);
  b.glow(0.85, deckY + 2.5, 0.85, 0.9, 0xff2a1c, AUX.LAMP_BLINK, 40);
  return b.finish();
}

function cannon() {
  const b = new Builder();
  b.box(-0.28, -SKIRT, -0.32, 0.28, 0.22, 0.32, hex(0x2a2c31), { ao: 0.8 });
  // barrel tilted up towards the track (-Z)
  const y0 = 0.22, y1 = 0.88, z0 = 0.05, z1 = -0.3, r = 0.13;
  const rim = hex(0xffc400), body = hex(0xd8261c);
  b.quad([r, y0, z0 - r], [-r, y0, z0 - r], [-r, y1, z1 - r], [r, y1, z1 - r], body, RECT.white, { ao: 0.8 });
  b.quad([-r, y0, z0 + r], [r, y0, z0 + r], [r, y1, z1 + r], [-r, y1, z1 + r], body.map((c) => c * 0.8), RECT.white, { ao: 0.8 });
  b.quad([r, y0, z0 + r], [r, y0, z0 - r], [r, y1, z1 - r], [r, y1, z1 + r], body.map((c) => c * 0.9), RECT.white, { ao: 0.8 });
  b.quad([-r, y0, z0 - r], [-r, y0, z0 + r], [-r, y1, z1 + r], [-r, y1, z1 - r], body.map((c) => c * 0.9), RECT.white, { ao: 0.8 });
  b.quad([-r, y1, z1 + r], [r, y1, z1 + r], [r, y1, z1 - r], [-r, y1, z1 - r], rim, RECT.white, { ao: 1 });
  return b.finish();
}

const ARCH_SCHEMES = [[0xd8261c, 0xf2f2ee], [0x1c6fd0, 0xffc400], [0x2f9a4a, 0xf2f2ee], [0xf26a12, 0x15171c]];
function arch(w, v, cx) {
  const b = new Builder();
  const [c0, c1] = ARCH_SCHEMES[v % 4].map(hex);
  const half = w / 2, r = 0.48, legTop = 4.6, beamY = 5.05;
  for (const sx of [-1, 1]) {
    b.box(sx * half - 0.6, -SKIRT, -0.6, sx * half + 0.6, 0.18, 0.6, hex(0x2a2c31), { faces: 'YzZ' + (sx > 0 ? 'X' : 'x'), ao: 0.8 }); // ballast bag / blower
    b.prism(sx * half, 0, r, r, 0.18, legTop + 0.5, 6, c0, RECT.white, false, { colorOf: (k) => (k % 2 ? c1 : c0), ao: 0.72 });
    // light strip on the face towards the road centre: tells the checkpoint state
    b.aux(AUX.CP_LAMP, 0, 0, 1);
    b.cardX(-0.12, 0.12, 0.6, 4.2, sx * (half - r - 0.02), hex(0xffe9a0), RECT.white, -sx, { ao: 1 });
    b.aux();
    b.glow(sx * (half - r - 0.1), 2.4, 0, 1.6, 0xffd23a, AUX.CP_LAMP, 0);
  }
  // top tube: 6-sided, along X
  const tube = [];
  for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; tube.push([Math.cos(a) * r, beamY + Math.sin(a) * r]); }
  b.extrudeX(tube, -half - r, half + r, c0, RECT.white, true, { vMin: beamY - r, vMax: beamY + r, colorOf: (k) => (k % 2 ? c1 : c0), shade: (y) => 0.8 + 0.2 * ((y - beamY + r) / (2 * r)), capCol: c1 });
  // CHECKPOINT panel hanging under the tube above the road centre (both faces readable)
  const pw = Math.min(3.2, half - 1.0);
  b.card(cx - pw, cx + pw, beamY - r - 0.82, beamY - r - 0.02, 0.03, [255, 255, 255], RECT.cp, 1, { ao: 0.95 });
  b.card(cx - pw, cx + pw, beamY - r - 0.82, beamY - r - 0.02, -0.03, [255, 255, 255], RECT.cp, -1, { ao: 0.95 });
  return b.finish();
}

function pylon(v) {
  const b = new Builder();
  b.box(-0.28, -SKIRT, -0.28, 0.28, 0.3, 0.28, hex(0x2a2c31), { ao: 0.8 });
  b.prism(0, 0, 0.19, 0.11, 0.3, 4.0, 4, C.navy, RECT.white, true, { rot: Math.PI / 4, colorOf: (k) => (k % 2 ? hex(0x16214a) : hex(0x0f1836)), capCol: C.yellow, ao: 0.85 });
  // light strips towards the track (-Z) and towards the arriving cars
  b.aux(AUX.CP_LAMP, 0, 0, 1);
  b.quad([0.06, 0.5, -0.185], [-0.06, 0.5, -0.185], [-0.045, 3.85, -0.118], [0.045, 3.85, -0.118], hex(0xffe9a0), RECT.white, { ao: 1 });
  const sx = v === 1 ? 1 : -1; // right-side pylons show their strip to cars coming from local +X... both sides get one
  b.quad([sx * 0.185, 0.5, 0.06], [sx * 0.185, 0.5, -0.06], [sx * 0.118, 3.85, -0.045], [sx * 0.118, 3.85, 0.045], hex(0xffe9a0), RECT.white, { ao: 1 });
  b.quad([-sx * 0.185, 0.5, -0.06], [-sx * 0.185, 0.5, 0.06], [-sx * 0.118, 3.85, 0.045], [-sx * 0.118, 3.85, -0.045], hex(0xffe9a0), RECT.white, { ao: 1 });
  b.aux();
  b.glow(0, 4.1, 0, 1.5, 0xffd23a, AUX.CP_LAMP, 0);
  return b.finish();
}

function streetBanner(w, cx) {
  const b = new Builder();
  const half = w / 2, y0 = 5.5, y1 = 6.6;
  for (const sx of [-1, 1]) b.post(sx * half, 0, 0.08, -SKIRT, 7.0, C.darkSteel);
  b.quad([-half, y1 + 0.12, 0], [half, y1 + 0.12, 0], [half, y1 + 0.16, 0], [-half, y1 + 0.16, 0], hex(0x2a2c31), RECT.white, { ao: 1 });
  const tw = Math.min(half - 0.4, 4.2);
  b.aux(AUX.FLUTTER, 30, 0, 0);
  const amt = [18, 18, 0, 0];
  b.card(cx - tw, cx + tw, y0, y1, 0.02, [255, 255, 255], RECT.raceday, 1, { ao: 0.95, amt });
  b.card(cx - tw, cx + tw, y0, y1, -0.02, [255, 255, 255], RECT.raceday, -1, { ao: 0.95, amt });
  if (cx - tw - (-half + 0.3) > 0.5) b.card(-half + 0.3, cx - tw, y0, y1, 0, [255, 255, 255], sub(RECT.checker, 0, 1, 0, 0.5), 1, { ao: 0.95, amt });
  if (half - 0.3 - (cx + tw) > 0.5) b.card(cx + tw, half - 0.3, y0, y1, 0, [255, 255, 255], sub(RECT.checker, 0, 1, 0, 0.5), 1, { ao: 0.95, amt });
  return b.aux().finish();
}

function truck(v) {
  const b = new Builder();
  const paint = [hex(0xf2f2ee), hex(0xffc400), hex(0x1d2f6f)][v % 3];
  const dark = hex(0x1b1c1f);
  // forward = -Z. chassis shadow box (reaches the ground skirt), body, cab, bed
  b.box(-0.8, -SKIRT, -2.5, 0.8, 0.42, 2.5, dark, { faces: 'xXzZ', ao: 0.6 });
  b.box(-1.0, 0.42, -2.7, 1.0, 1.02, 2.7, paint, { ao: 0.8 });
  // cab: lower half paint is the body; upper half glass band + roof
  b.box(-0.93, 1.02, -1.55, 0.93, 1.72, 0.25, [255, 255, 255], { rect: RECT.glass, faces: 'xXzZ', ao: 0.95 });
  b.box(-0.95, 1.72, -1.6, 0.95, 1.8, 0.3, paint, { faces: 'xXYzZ', ao: 1 });
  // bed walls suggestion: dark inset on top of the bed
  b.quad([-0.85, 1.025, 2.55], [0.85, 1.025, 2.55], [0.85, 1.025, 0.45], [-0.85, 1.025, 0.45], hex(0x33363b), RECT.white, { ao: 1 });
  // wheels (textured discs on both flanks)
  for (const sx of [-1, 1]) for (const z of [-1.75, 1.6]) b.cardX(z - 0.4, z + 0.4, -0.02, 0.78, sx * 1.012, [255, 255, 255], RECT.wheel, sx, { ao: 0.9 });
  // marshal stripe on both flanks, 1.5 cm proud
  for (const sx of [-1, 1]) b.cardX(-1.5, 2.3, 0.55, 0.88, sx * 1.016, [255, 255, 255], RECT.marshal, sx, { ao: 1 });
  // head / tail lights
  b.aux(AUX.LAMP_NIGHT, 0, 0, 0.9);
  for (const sx of [-1, 1]) b.card(sx * 0.62, sx * 0.9, 0.7, 0.92, -2.715, hex(0xfff3d0), RECT.white, -1, { ao: 1 });
  b.aux(AUX.LAMP_NIGHT, 0, 0, 0.5);
  for (const sx of [-1, 1]) b.card(sx * 0.7, sx * 0.92, 0.7, 0.92, 2.715, hex(0xd8261c), RECT.white, 1, { ao: 1 });
  // amber light bar
  b.aux(AUX.LAMP_BLINK, 60, 0, 1);
  b.box(-0.55, 1.8, -0.85, 0.55, 1.96, -0.6, C.amber, { faces: 'xXYzZ', ao: 1 });
  b.aux();
  b.glow(-0.35, 1.92, -0.72, 1.3, 0xffab1c, AUX.LAMP_BLINK, 60).glow(0.35, 1.92, -0.72, 1.3, 0xffab1c, AUX.LAMP_BLINK, 188);
  return b.finish();
}

const VARIANTS = {
  [T.JERSEY]: [0, 1], [T.WATER]: [0, 1], [T.TYRES]: [0, 1, 2], [T.CONE]: [0], [T.CHEVRON]: [0, 1, 2, 3], [T.ARROW]: [0, 1],
  [T.CLOSED]: [0], [T.FENCE]: [0, 1, 5], [T.BUNTING]: [0], [T.FLAG]: [0, 4], [T.HAY]: [0, 1], [T.FOAM]: [0, 1], [T.DIST]: [0, 1, 2],
  [T.GANTRY]: [0], [T.HUT]: [0], [T.STAND]: [0, 1], [T.CROWD]: [0, 1], [T.TOWER]: [0], [T.CANNON]: [0], [T.ARCH]: [0, 1, 2, 3],
  [T.PYLON]: [0, 1], [T.BANNER]: [0], [T.TRUCK]: [0, 1, 2], [T.RAIL]: [0, 1],
};
export function variantsOf(type) { return VARIANTS[type] || [0]; }

function make(type, v, w, cx) {
  switch (type) {
    case T.JERSEY: return jersey(v);
    case T.WATER: return water(v);
    case T.TYRES: return tyres(v);
    case T.CONE: return cone();
    case T.CHEVRON: return chevron(v);
    case T.ARROW: return arrowBoard(v);
    case T.CLOSED: return closedSign();
    case T.FENCE: return fence(v);
    case T.BUNTING: return bunting(w, v);
    case T.FLAG: return flag(v);
    case T.HAY: return hay(v);
    case T.FOAM: return foam(v);
    case T.DIST: return distBoard(v);
    case T.GANTRY: return gantry(w, cx);
    case T.HUT: return hut();
    case T.STAND: return stand(v);
    case T.CROWD: return crowdStrip(v);
    case T.TOWER: return tower();
    case T.CANNON: return cannon();
    case T.ARCH: return arch(w, v, cx);
    case T.PYLON: return pylon(v);
    case T.BANNER: return streetBanner(w, cx);
    case T.TRUCK: return truck(v);
    case T.RAIL: return rail(v);
    default: throw new Error('[track] unknown piece type ' + type);
  }
}

/** Template cache. Span pieces are keyed by their width (rounded to 5 cm) and centre offset. */
export function buildKit() {
  const cache = new Map();
  return {
    get(type, v = 0, w = 0, cx = 0) {
      const key = type + ':' + v + ':' + Math.round(w * 20) + ':' + Math.round(cx * 20);
      let t = cache.get(key);
      if (!t) cache.set(key, (t = make(type, v, w || 12, cx || 0)));
      return t;
    },
    clear() { cache.clear(); },
    size: () => cache.size,
  };
}

export function modelSize(tpl) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < tpl.pos.length; k += 3) {
    x0 = Math.min(x0, tpl.pos[k]); x1 = Math.max(x1, tpl.pos[k]);
    z0 = Math.min(z0, tpl.pos[k + 2]); z1 = Math.max(z1, tpl.pos[k + 2]);
  }
  return { x: x1 - x0, y: tpl.maxY, z: z1 - z0 };
}
