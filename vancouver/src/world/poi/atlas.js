// Text atlas of the poi system: two canvases, both drawn here, nothing is loaded.
//   static  1024 x 512   road-sign faces drawn once: school pentagon, 30 km/h and time tabs, crosswalk diamond,
//                        hospital H, four generic pylon panels (FOOD COURT, MARKET, PHARMACY, CINEMA)
//   names   1024 x 1024  27 slots (3 x 9, each 3 : 1) that hold the name faces of the boards nearest to the
//                        player; a name keeps its slot while its board is in range, so the canvas is uploaded
//                        again only when a NEW name comes into range.
// All pictograms are plain shapes drawn below; no logo, crest or brand mark is reproduced. Pure 2D canvas code:
// pass any object with getContext('2d') (document canvas or OffscreenCanvas).
import { STYLE } from './models.js';

export const STATIC_W = 1024, STATIC_H = 512, NAMES_SIZE = 1024, SLOT_COLS = 3, SLOT_ROWS = 9;
export const SLOTS = SLOT_COLS * SLOT_ROWS;
const SLOT_W = Math.floor(NAMES_SIZE / SLOT_COLS), SLOT_H = Math.floor(NAMES_SIZE / SLOT_ROWS);
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
const YG = '#c9e51a'; // fluorescent yellow-green of school and crosswalk signs

/** uv rect [u0, v0, u1, v1] of a slot (inset by one pixel; v = 1 at the top of the canvas). */
export function slotUV(i) {
  const cx = i % SLOT_COLS, cy = Math.floor(i / SLOT_COLS);
  const x0 = cx * SLOT_W + 1, y0 = cy * SLOT_H + 1, x1 = (cx + 1) * SLOT_W - 1, y1 = (cy + 1) * SLOT_H - 1;
  return [x0 / NAMES_SIZE, 1 - y1 / NAMES_SIZE, x1 / NAMES_SIZE, 1 - y0 / NAMES_SIZE];
}

/** Simple walking figure: head, leaning body, two legs, two arms. (x, y) = feet centre, h = height. */
function walker(g, x, y, h, dir = 1) {
  g.save();
  g.translate(x, y);
  g.scale(dir * h / 100, h / 100);
  g.fillStyle = '#111';
  g.strokeStyle = '#111';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath(); g.arc(6, -88, 10, 0, Math.PI * 2); g.fill();
  g.lineWidth = 15;
  g.beginPath(); g.moveTo(4, -70); g.lineTo(0, -40); g.stroke(); // body
  g.lineWidth = 10;
  g.beginPath(); g.moveTo(0, -40); g.lineTo(-16, -4); g.stroke(); // back leg
  g.beginPath(); g.moveTo(0, -40); g.lineTo(14, -20); g.lineTo(16, -4); g.stroke(); // front leg
  g.lineWidth = 7;
  g.beginPath(); g.moveTo(4, -68); g.lineTo(22, -48); g.stroke(); // front arm
  g.beginPath(); g.moveTo(4, -68); g.lineTo(-14, -52); g.stroke(); // back arm
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

// Largest size <= `size` at which the text is at most maxW wide. Width is linear in the font size, so one
// measurement at a reference size is enough (a measureText call per trial size made name faces slow to draw).
function fitText(g, text, maxW, size, weight = 700) {
  g.font = `${weight} 40px ${FONT}`;
  const w = g.measureText(text).width || 1;
  return Math.max(8, Math.min(size, Math.floor((40 * maxW) / w)));
}

export function drawStatic(canvas) {
  canvas.width = STATIC_W; canvas.height = STATIC_H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, STATIC_W, STATIC_H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // cell (0, 0): school pentagon, two figures
  g.save();
  const pent = (m) => { g.beginPath(); g.moveTo(128, m); g.lineTo(256 - m, 104 + m * 0.4); g.lineTo(256 - m, 256 - m); g.lineTo(m, 256 - m); g.lineTo(m, 104 + m * 0.4); g.closePath(); };
  pent(4); g.fillStyle = YG; g.fill();
  pent(13); g.lineWidth = 6; g.strokeStyle = '#111'; g.lineJoin = 'round'; g.stroke();
  walker(g, 98, 226, 128, 1);
  walker(g, 166, 226, 104, 1);
  g.restore();

  // cell (1, 0): the two white tabs
  g.save();
  g.translate(256, 0);
  for (let i = 0; i < 2; i++) {
    roundRect(g, 3, i * 128 + 3, 250, 122, 10); g.fillStyle = '#f4f4f0'; g.fill();
    roundRect(g, 9, i * 128 + 9, 238, 110, 7); g.lineWidth = 5; g.strokeStyle = '#111'; g.stroke();
  }
  g.fillStyle = '#111';
  g.font = `700 84px ${FONT}`; g.textAlign = 'left'; g.fillText('30', 30, 70);
  g.font = `700 44px ${FONT}`; g.fillText('km/h', 128, 82);
  g.textAlign = 'center';
  g.font = `700 40px ${FONT}`; g.fillText('8 AM - 5 PM', 128, 128 + 46);
  g.font = `700 32px ${FONT}`; g.fillText('SCHOOL DAYS', 128, 128 + 88);
  g.restore();

  // cell (2, 0): crosswalk diamond
  g.save();
  g.translate(512 + 128, 128);
  g.rotate(Math.PI / 4);
  roundRect(g, -86, -86, 172, 172, 12); g.fillStyle = YG; g.fill();
  roundRect(g, -77, -77, 154, 154, 8); g.lineWidth = 6; g.strokeStyle = '#111'; g.stroke();
  g.rotate(-Math.PI / 4);
  walker(g, -4, 52, 104, 1);
  g.fillStyle = '#111';
  for (let i = -2; i <= 2; i++) g.fillRect(i * 22 - 7, 56, 14, 22);
  g.restore();

  // cell (3, 0): hospital
  g.save();
  g.translate(768, 0);
  roundRect(g, 4, 4, 248, 248, 20); g.fillStyle = '#0b4ea2'; g.fill();
  roundRect(g, 13, 13, 230, 230, 14); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.font = `700 210px ${FONT}`; g.fillText('H', 128, 140);
  g.restore();

  // cell (0, 1): generic pylon panels
  const rows = [['FOOD COURT', '#8c1c1c'], ['MARKET', '#1d6b34'], ['PHARMACY', '#1a4f9c'], ['CINEMA', '#3a2a66']];
  for (let i = 0; i < rows.length; i++) {
    const y = 256 + i * 64;
    g.fillStyle = rows[i][1]; g.fillRect(0, y, 256, 64);
    g.fillStyle = '#ffffff22'; g.fillRect(0, y, 256, 3);
    g.fillStyle = '#fff';
    const s = fitText(g, rows[i][0], 226, 44);
    g.font = `700 ${s}px ${FONT}`; g.fillText(rows[i][0], 128, y + 34);
  }
}

// name faces: [background, text colour, border colour | null]
const LOOK = {
  [STYLE.SCHOOL_BLUE]: ['#12305e', '#ffffff', '#ffffff'],
  [STYLE.SCHOOL_GREEN]: ['#14482c', '#ffffff', '#ffffff'],
  [STYLE.COLLEGE]: ['#5a1a24', '#ffffff', '#e8d9a8'],
  [STYLE.HOSPITAL]: ['#0b4ea2', '#ffffff', '#ffffff'],
  [STYLE.LIBRARY]: ['#0f4a55', '#ffffff', null],
  [STYLE.COMMUNITY]: ['#1f5130', '#ffffff', null],
  [STYLE.TOWNHALL]: ['#22262e', '#f1e9cf', '#f1e9cf'],
  [STYLE.REC]: ['#6b2a12', '#ffffff', null],
  [STYLE.PARK]: ['#4a3018', '#f3e4b0', '#f3e4b0'],
  [STYLE.PYLON]: ['#f2f2ee', '#16181c', null],
  [STYLE.CITY]: ['#0d5a33', '#ffffff', '#ffffff'],
  [STYLE.CITY_THE]: ['#0d5a33', '#ffffff', '#ffffff'],
};

/** Break a name into one, two or three lines, whichever allows the larger type. -> { lines, size } */
function layout(g, text, maxW, maxH) {
  const words = text.split(' ');
  // one measurement per word (width is linear in the size; a space is measured once)
  g.font = `700 40px ${FONT}`;
  const sp = g.measureText(' ').width, ww = words.map((w) => g.measureText(w).width || 1);
  const width = (a, b) => { let t = 0; for (let k = a; k < b; k++) t += ww[k] + (k > a ? sp : 0); return t; };
  const fit = (a, b, cap) => Math.max(8, Math.min(cap, Math.floor((40 * maxW) / width(a, b))));
  const n = words.length;
  let best = { lines: [text], size: fit(0, n, Math.floor(maxH * 0.62)) };
  const cap2 = Math.floor(maxH * 0.43), cap3 = Math.floor(maxH * 0.3);
  for (let k = 1; k < n; k++) {
    const s = Math.min(fit(0, k, cap2), fit(k, n, cap2));
    if (s > best.size * 1.12 && (best.lines.length === 1 || s > best.size)) best = { lines: [words.slice(0, k).join(' '), words.slice(k).join(' ')], size: s };
  }
  // three lines only for long names, and only when they are clearly larger than the best two-line break
  if (n >= 4 && text.length > 26) {
    let b3 = null;
    for (let k = 1; k < n - 1; k++) {
      for (let m = k + 1; m < n; m++) {
        const s = Math.min(fit(0, k, cap3), fit(k, m, cap3), fit(m, n, cap3));
        if (!b3 || s > b3.size) b3 = { lines: [words.slice(0, k).join(' '), words.slice(k, m).join(' '), words.slice(m).join(' ')], size: s };
      }
    }
    if (b3 && b3.size > best.size * 1.15) best = b3;
  }
  return best;
}

/** Draw one name face into slot i of the names canvas. */
export function drawName(g, i, text, style) {
  const cx = i % SLOT_COLS, cy = Math.floor(i / SLOT_COLS);
  const x = cx * SLOT_W, y = cy * SLOT_H, w = SLOT_W, h = SLOT_H;
  const look = LOOK[style] || LOOK[STYLE.TOWNHALL];
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = look[0]; g.fillRect(x, y, w, h);
  if (style === STYLE.PARK) {
    // routed timber: a few darker grain lines
    g.strokeStyle = '#3b2512'; g.lineWidth = 2;
    for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x, y + (h * k) / 5 + ((k * 7) % 5)); g.lineTo(x + w, y + (h * k) / 5 - ((k * 3) % 4)); g.stroke(); }
  }
  if (style === STYLE.PYLON) { g.fillStyle = '#b81f24'; g.fillRect(x, y, w, 12); g.fillRect(x, y + h - 8, w, 8); }
  if (look[2]) { roundRect(g, x + 6, y + 6, w - 12, h - 12, 8); g.lineWidth = 3; g.strokeStyle = look[2]; g.stroke(); }
  g.fillStyle = look[1];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const padX = 20;
  if (style === STYLE.CITY || style === STYLE.CITY_THE) {
    g.font = `700 22px ${FONT}`;
    g.fillText(style === STYLE.CITY_THE ? 'WELCOME TO THE' : 'WELCOME TO', x + w / 2, y + 27);
    const lay = layout(g, text, w - 2 * padX, h - 44);
    g.font = `700 ${lay.size}px ${FONT}`;
    const lh = lay.size * 1.02, y0 = y + 40 + (h - 50) / 2 - ((lay.lines.length - 1) * lh) / 2;
    lay.lines.forEach((ln, k) => g.fillText(ln, x + w / 2, y0 + k * lh));
  } else {
    const lay = layout(g, text, w - 2 * padX, h - 18);
    g.font = `700 ${lay.size}px ${FONT}`;
    const lh = lay.size * 1.04, y0 = y + h / 2 + 2 - ((lay.lines.length - 1) * lh) / 2;
    lay.lines.forEach((ln, k) => g.fillText(ln, x + w / 2, y0 + k * lh));
  }
  g.restore();
}
