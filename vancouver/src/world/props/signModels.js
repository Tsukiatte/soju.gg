// Highway sign models and panel layouts (data-driven signs of data/signs.json). Pure ES module: no three, no DOM.
//
// Public surface:
//   guideSpec(rec, kind)        -> face spec of a green guide panel (exit direction 'X', advance 'A', pull-through
//                                  'P', bridge / tunnel name 'B', service 'V'): sizes in metres, text rows, key
//   smallSpec(rec)              -> face spec of a single-post sign (gore 'G', route marker 'R', speed 'S', merge 'M')
//   SIGN_MODELS                 { hwGuide(w, o), hwSign(w, o) } builders for PropWriter (src/world/mesh/propMesh.js)
//   SIGN_CLEAR                  m of headroom under an overhead panel
//
// A face spec is what src/world/textures/props.js (SignAtlas) draws into one atlas cell; the builders map that
// cell onto ONE quad per panel (plus one for the exit tab): no stacked coplanar text quads.
// Model frame as every prop: origin on the ground, +Y up, forward = -Z = the side the sign faces (towards the
// driver), +X = the driver's left (towards the road when the sign stands on the right verge).
// Signs are about 1.5 x the real size, the main line of exit panels about 2.5 x, to read in the 768 x 432 render.

export const SIGN_CLEAR = 5.6;
export const GROUND_CLEAR = 2.3;
const K = 1.3; // legend scale: the one knob for how large guide panels are
const PAD = 0.34 * K; // m between the border and the legend
// FS1 = the main line of an exit / advance panel (the street or place a driver looks for): large enough to read
// from about 120 m in the 768 x 432 render (one render pixel is 0.33 m there). A long main line wraps onto two
// lines at a word break instead of widening the panel; what follows is smaller and limited to ROWS_MAX lines.
// FS1_LONG = the main line when it is too long for FS1 on one line (about 105 m).
const FS1 = 1.5 * K, FS1_LONG = 1.3 * K, FS2 = 0.8 * K, FS_TAB = 0.72 * K, FS_DIST = 0.8 * K, FS_CARD = 0.56 * K, FS_CAPS = 0.8 * K, FS_CAPS2 = 0.6 * K;
const ROW_GAP = 0.2 * K;
const SHIELD_W = 1.12 * K, SHIELD_H = 1.2 * K;
const ARROW_W = 1.25 * K;
const TAB_H = 0.98 * K, ONLY_H = 0.95 * K;
const MAX_W = 12.5, MIN_W = 3.9 * K;
const WRAP_W = 10; // m: a main line wider than this at FS1_LONG is split in two
const ROWS_MAX = 2; // text rows of an exit / advance panel below a shield row (3 without one; a wrapped main line counts as two)
/** Metrics the atlas painter needs (src/world/textures/props.js draws with exactly these). */
const METRICS = Object.freeze({ pad: PAD, gap: ROW_GAP, shW: SHIELD_W, shH: SHIELD_H, arrowW: ARROW_W, card: FS_CARD, tabFs: FS_TAB, onlyFs: 0.62 * K, k: K });

/** Estimated advance width of bold sans text in em (the canvas squeezes text that turns out wider). */
export function textEm(t) {
  let w = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === ' ') w += 0.28;
    else if ('ilI.,:;\'|!'.includes(c)) w += 0.3;
    else if ('mwMW'.includes(c)) w += 0.88;
    else if (c >= '0' && c <= '9') w += 0.56;
    else if (c >= 'A' && c <= 'Z') w += 0.7;
    else if ('ftrj-/'.includes(c)) w += 0.38;
    else w += 0.58;
  }
  return w;
}

/** The main line of a panel: [lines, font size]. One line at FS1 when it fits, else at FS1_LONG, else split at the
 * word break that leaves the two halves most alike. */
function wrapMain(t) {
  const em = textEm(t);
  if (em * FS1 <= WRAP_W) return [[t], FS1];
  if (em * FS1_LONG <= WRAP_W || !t.includes(' ')) return [[t], FS1_LONG];
  const words = t.split(' ');
  let best = null, bw = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const w = Math.max(textEm(a), textEm(b));
    if (w < bw) { bw = w; best = [a, b]; }
  }
  return [best, bw * FS1 <= WRAP_W ? FS1 : FS1_LONG];
}

/**
 * Layout of a guide panel. rows: [{ t: 'shield'|'text'|'dist', ... , y (centre, m from the body top), h }].
 * The quad is `w` x `h`; the exit tab (tabW x tabH) sits on top at the right, the body below it.
 */
export function guideSpec(rec, kind) {
  const rows = [];
  let wMax = 0;
  const shields = kind === 'P' ? [rec.ref + (rec.dir ? ' ' + rec.dir : '')] : rec.sh || [];
  if (shields.length) {
    let sw = 0;
    for (const s of shields) {
      const card = s.split(' ')[1] || '';
      sw += SHIELD_W + (card ? 0.18 + textEm(card) * FS_CARD : 0) + 0.3;
    }
    rows.push({ t: 'shield', items: shields, h: SHIELD_H, w: sw - 0.3 });
    wMax = Math.max(wMax, sw - 0.3);
  }
  let lines = kind === 'P' ? (rec.city ? [rec.city] : []) : rec.l || [];
  if (kind === 'V') lines = [lines[0] || '', rec.e ? 'EXIT ' + rec.e : 'NEXT EXIT']; // service sign: what + where
  const caps = kind === 'B' || kind === 'V';
  if (!caps && kind !== 'P' && lines.length) {
    lines = lines.slice();
    const [main, fsMain] = wrapMain(lines[0]);
    lines.splice(0, 1, ...main);
    lines.length = Math.min(lines.length, Math.max(shields.length ? ROWS_MAX : ROWS_MAX + 1, main.length));
    for (let i = 0; i < lines.length; i++) {
      const fs = i < main.length ? fsMain : FS2;
      const w = textEm(lines[i]) * fs;
      rows.push({ t: 'text', s: lines[i], fs, h: fs * 0.94, w });
      wMax = Math.max(wMax, w);
    }
  } else {
    for (let i = 0; i < lines.length && i < 3; i++) {
      const fs = kind === 'P' ? 0.92 * K : i === 0 || kind === 'B' ? FS_CAPS : FS_CAPS2;
      const w = textEm(lines[i]) * fs;
      rows.push({ t: 'text', s: lines[i], fs, h: fs * 0.98, w });
      wMax = Math.max(wMax, w);
    }
  }
  if (kind === 'A' && rec.d) {
    const w = textEm(rec.d) * FS_DIST;
    rows.push({ t: 'dist', s: rec.d, fs: FS_DIST, h: FS_DIST * 0.98, w });
    wMax = Math.max(wMax, w);
  }
  const arrow = kind === 'X' ? 1 : 0;
  const tab = (kind === 'X' || kind === 'A') && rec.e ? 'EXIT ' + rec.e : '';
  const tabW = tab ? textEm(tab) * FS_TAB + 0.56 * K : 0;
  const tabH = tab ? TAB_H : 0;
  let w = wMax + PAD * 2 + (arrow ? ARROW_W : 0);
  w = Math.min(MAX_W, Math.max(MIN_W, w, tabW + 0.4));
  let bodyH = PAD * 2 - ROW_GAP;
  for (const r of rows) bodyH += r.h + ROW_GAP;
  const only = kind === 'X' && rec.only ? ONLY_H : 0;
  bodyH = Math.max(bodyH, (arrow ? 1.9 : 1.5) * K) + only;
  const spec = {
    k: 'guide', w: +w.toFixed(2), h: +(bodyH + tabH).toFixed(2), tab, tabW: +tabW.toFixed(2), tabH, rows, arrow, only,
    bg: kind === 'V' ? rec.bg || 'b' : 'g', big: true, m: METRICS,
  };
  spec.key = JSON.stringify([kind, spec.w, spec.h, tab, shields, lines, rec.d || '', only, spec.bg]);
  return spec;
}

/** Single-post signs. */
export function smallSpec(rec) {
  let s;
  if (rec.k === 'G') s = { k: 'gore', w: 2.2, h: 2.5, e: rec.e || '', flip: rec.side < 0 };
  else if (rec.k === 'R') s = { k: 'route', w: 1.7, h: rec.dir ? 2.55 : 1.8, ref: rec.ref, dir: rec.dir || '' };
  else if (rec.k === 'S') s = { k: 'speed', w: 1.5, h: 2.0, kmh: rec.kmh };
  else s = { k: 'merge', w: 1.9, h: 1.9, flip: rec.side < 0 };
  s.key = JSON.stringify([s.k, s.e, s.ref, s.dir, s.kmh, s.flip]);
  return s;
}

// ------------------------------------------------------------------------------------------ models
const GALV = 0x8e969b, STEEL = 0x6f777c, BACK = 0x7d858a, CONCRETE = 0xb5b0a4;
const FX_SIGN = 3;
const LAYER_SIGN = 128, LAYER_SILHOUETTE = 64; // aCol.a: which texture the prop shader reads (material.js)
const PROUD = 0.07; // m: a panel stands this far in front of whatever carries it

/** One quad facing forward with the uv rect (TL at the viewer's left = +X). */
function faceQuad(w, x0, x1, y0, y1, z, uv) {
  const i = w.v(x1, y1, z, 0, 0, -1, uv[0], uv[1]);
  w.v(x0, y1, z, 0, 0, -1, uv[2], uv[1]);
  w.v(x0, y0, z, 0, 0, -1, uv[2], uv[3]);
  w.v(x1, y0, z, 0, 0, -1, uv[0], uv[3]);
  w.quad(i, i + 1, i + 2, i + 3);
}
function backQuad(w, x0, x1, y0, y1, z) {
  const i = w.v(x0, y1, z, 0, 0, 1);
  w.v(x1, y1, z, 0, 0, 1);
  w.v(x1, y0, z, 0, 0, 1);
  w.v(x0, y0, z, 0, 0, 1);
  w.quad(i, i + 1, i + 2, i + 3);
}

/**
 * A guide panel hung at centre (cx, cy of the BODY bottom = y0) : body quad + exit tab quad + grey backs.
 * p = { pw, ph, tabW, tabH, face: [u0, v0, u1, v1] | null }
 */
function panel(w, p, cx, y0, zFront) {
  const hw = p.pw / 2, bodyH = p.ph - p.tabH;
  const f = p.face;
  w._ao = false;
  if (f) {
    const vSplit = f[1] + ((f[3] - f[1]) * p.tabH) / p.ph;
    w.color(0xffffff).shade(127).fxKind(FX_SIGN);
    w._layer = LAYER_SIGN;
    faceQuad(w, cx - hw, cx + hw, y0, y0 + bodyH, zFront, [f[0], vSplit, f[2], f[3]]);
    if (p.tabH > 0) {
      // the tab is drawn at the right of the cell = the viewer's right = -X
      const uSplit = f[2] - ((f[2] - f[0]) * p.tabW) / p.pw;
      faceQuad(w, cx - hw, cx - hw + p.tabW, y0 + bodyH, y0 + p.ph, zFront, [uSplit, f[1], f[2], vSplit]);
    }
  } else {
    w.color(0x0a5c36).shade(127).fxKind(FX_SIGN);
    w._layer = 0;
    faceQuad(w, cx - hw, cx + hw, y0, y0 + bodyH, zFront, [8 / 256, 8 / 256, 8 / 256, 8 / 256]);
  }
  w._layer = 0;
  w.fxKind(0).color(BACK).shade(104);
  backQuad(w, cx - hw, cx + hw, y0, y0 + bodyH, zFront + 0.03);
  if (p.tabH > 0) backQuad(w, cx - hw, cx - hw + p.tabW, y0 + bodyH, y0 + p.ph, zFront + 0.03);
}

function mast(w, x, drop, top, r) {
  w._ao = true;
  w.color(CONCRETE).shade(110);
  w.box(x - r - 0.2, -drop, -r - 0.2, x + r + 0.2, 0.55, r + 0.2, 1);
  w.color(GALV).shade(114);
  w.prism(x, 0, 0.55, top, r, r * 0.86, 6, true);
}

function truss(w, x0, x1, yTop, depth) {
  w._ao = false;
  w.color(GALV).shade(120);
  w.beam(x0, yTop, 0, x1, yTop, 0, 0.1);
  w.beam(x0, yTop - depth, 0, x1, yTop - depth, 0, 0.1);
  const n = Math.max(2, Math.round((x1 - x0) / 2.6));
  w.color(STEEL);
  for (let k = 0; k < n; k++) {
    const a = x0 + ((x1 - x0) * k) / n, b = x0 + ((x1 - x0) * (k + 1)) / n;
    w.beam(a, k & 1 ? yTop : yTop - depth, 0, b, k & 1 ? yTop - depth : yTop, 0, 0.05);
  }
}

/**
 * Guide sign. o = { mount: 0 two posts on the verge (origin = panel centre) | 1 cantilever (origin = mast, arm
 * towards +X) | 2 gantry (masts at 0 and span), rise (m: road surface above the base), drop (m: ground below
 * the base, posts reach down), p: {pw, ph, tabW, tabH, face, cx}, p2 (second panel, gantry), span, arm }
 */
function hwGuide(w, o) {
  const p = o.p, rise = o.rise || 0, drop = Math.max(0, o.drop || 0);
  if (o.mount === 0) {
    const y0 = rise + GROUND_CLEAR, top = y0 + (p.ph - p.tabH) - 0.25;
    w._ao = true;
    w.color(GALV).shade(112);
    for (const x of [-p.pw * 0.28, p.pw * 0.28]) w.box(x - 0.11, -drop, -0.09, x + 0.11, top, 0.13, 1);
    panel(w, p, 0, y0, -0.09 - PROUD);
    return;
  }
  const y0 = rise + SIGN_CLEAR;
  const ph = Math.max(p.ph, o.p2 ? o.p2.ph : 0);
  const yTop = y0 + Math.min(ph - 0.5, 3.4), depth = 1.5;
  const end = o.mount === 2 ? o.span : o.arm;
  mast(w, 0, drop, yTop + 0.35, 0.27);
  if (o.mount === 2) mast(w, o.span, o.drop2 || 0, yTop + 0.35, 0.27);
  truss(w, Math.min(0, end), Math.max(0, end), yTop, depth); // end < 0: mast on the left edge, arm towards the driver's right
  // hangers behind each panel, then the panel PROUD in front of them
  for (const q of o.p2 ? [p, o.p2] : [p]) {
    w._ao = false;
    w.color(STEEL).shade(110);
    for (const x of [q.cx - q.pw * 0.3, q.cx + q.pw * 0.3]) w.box(x - 0.06, y0 + 0.1, -0.2, x + 0.06, yTop + 0.1, -0.1, 0);
    panel(w, q, q.cx, y0, -0.2 - PROUD);
  }
  w.fxKind(0);
}

/**
 * Single-post sign. o = { w, h, y (plate centre above the base), face (uv rect | null), alpha (bool: shaped
 * face, the back is a silhouette of it), drop }
 */
function hwSign(w, o) {
  const top = o.y + o.h / 2 - 0.08;
  w._ao = true;
  w.color(GALV).shade(112);
  w.box(-0.06, -(o.drop || 0), -0.04, 0.06, top, 0.06, 1);
  w._ao = false;
  const hw = o.w / 2, y0 = o.y - o.h / 2, y1 = o.y + o.h / 2, z = -0.04 - PROUD;
  const f = o.face;
  if (f) {
    w.color(0xffffff).shade(127).fxKind(FX_SIGN);
    w._layer = LAYER_SIGN;
    faceQuad(w, -hw, hw, y0, y1, z, f);
    w.fxKind(0).color(BACK).shade(104);
    if (o.alpha) {
      // the back shows the same outline: the face texture's alpha, mirrored
      w._layer = LAYER_SILHOUETTE;
      const i = w.v(-hw, y1, z + 0.03, 0, 0, 1, f[2], f[1]);
      w.v(hw, y1, z + 0.03, 0, 0, 1, f[0], f[1]);
      w.v(hw, y0, z + 0.03, 0, 0, 1, f[0], f[3]);
      w.v(-hw, y0, z + 0.03, 0, 0, 1, f[2], f[3]);
      w.quad(i, i + 1, i + 2, i + 3);
    } else {
      w._layer = 0;
      backQuad(w, -hw, hw, y0, y1, z + 0.03);
    }
  }
  w._layer = 0;
  w.fxKind(0);
}

export const SIGN_MODELS = Object.freeze({ hwGuide, hwSign });
