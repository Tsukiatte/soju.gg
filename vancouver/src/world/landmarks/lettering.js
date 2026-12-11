// Block lettering for landmark signs: a heavy, squared sans stroke font built from a few convex
// polygons per glyph, emitted straight into a kit Builder (src/world/landmarks/kit.js). No textures,
// no imports: the glyph polygons butt edge to edge (nothing overlaps, so nothing z-fights), and every
// letter stands `proud` metres in front of the wall plane the caller names.
//
// Public surface
//   addText(b, text, o) -> { width, height, tris }      b = kit Builder; current b transform applies
//   addTextOnWall(b, text, a, c, o)                      same, centred on the wall a -> c (see wallFrame)
//   wallFrame(a, c) -> { x, z, facing, length, ... }     a, c = [x, z] wall ends seen from OUTSIDE, a on the LEFT
//                                                        (the same convention as Builder.windowWall)
//   measureText(text, height = 1, spacing = 0.2) -> width in metres (widest line)
//   GLYPH_CHARS                                          the characters that have glyphs
//   textPolygons(text, spacing) -> [{ ch, x, polys }]    2D layout in cap-height units (tests)
//
// Facing convention: `facing` is the COMPASS BEARING in degrees of the direction the letters face
// (the side the reader stands on), exactly like Builder.yaw(): 0 = the letters face north (-z, read
// by someone standing north of them), 90 = face east (+x), 180 = face south (+z), 270 = face west (-x).
// The text runs to the reader's right: facing 0 -> text runs towards -x, facing 180 -> towards +x.
//
// Options of addText (all optional):
//   x, y, z        anchor point ON THE WALL PLANE (metres, builder-local). Letters are pushed
//                  `proud` along the facing direction, so pass the wall face itself.
//   anchor         'center' (default) | 'left' | 'right'   horizontal anchor of every line
//   valign         'middle' (default) | 'bottom' | 'top'    vertical anchor of the whole block
//   height         cap height in metres (default 1)
//   facing         compass bearing in degrees the letters face (default 0, see above)
//   color          letter colour (default 0xffffff); any kit colour spec
//   sideColor      colour of the letter sides when depth > 0 (default: color shaded 0.7)
//   depth          0 (default) = flat letter faces; > 0 = solid raised letters with sides (m)
//   proud          stand-off of the letter back plane from the wall plane (default 0.08 m, min 0.06)
//   glow           true (emissive = color) | a colour: the letters light up at night (kit emissive)
//   spacing        gap between letters in cap heights (default 0.2)
//   lineGap        gap between lines in cap heights (default 0.45); '\n' starts a new line
//   maxWidth       metres: the whole block is scaled down uniformly to fit (height shrinks too)
//   tilt           degrees the sign leans back about its baseline axis (ground signs, default 0)
//
// Example 1: university name on a wall, centred, 1.2 m caps, white raised letters lit at night
//   import { addText, addTextOnWall } from '../lettering.js';
//   addTextOnWall(b, 'SIMON FRASER UNIVERSITY', [-20, 5], [20, 5], { y: 6, height: 1.2, depth: 0.12, glow: true });
//   // wall from (-20, 5) to (20, 5) seen from outside with (-20, 5) on the left: the reader looks north,
//   // so the wall's outside is south and the letters face south (facing 180)
//
// Example 2: green freeway exit panel standing at (x, z), facing drivers travelling north (they look
//   south, so the panel faces north = bearing 0); panel face at local z = -0.1:
//   b.box(0, 5, 0, 8, 3, 0.2, 0x1e6b3a);                       // panel 8 m x 3 m x 0.2 m, front z = -0.1
//   addText(b, 'EXIT 37', { x: 0, y: 7.3, z: -0.1, facing: 0, height: 0.5, color: 0xffffff });
//   addText(b, 'METROTOWN', { x: 0, y: 6.2, z: -0.1, facing: 0, height: 0.6, maxWidth: 7.2 });
//
// Cost: flat letters average about 8 triangles (A-Z, 0-9; see tools/letter_test.mjs for exact
// numbers); raised letters add 2 triangles per outline edge (roughly 3x the flat cost).
// Glyphs: A-Z 0-9 space . , ' & - / : ! ( )  (lower case is upper-cased; anything else is a space).

const DEG = Math.PI / 180;
const S = 0.2; // stroke width in cap heights
const H = S / 2;
const K = 0.12; // corner chamfer on the stroke centreline
const YT = 1 - H; // top stroke centreline
const YB = H; // bottom stroke centreline
const SPACE_ADV = 0.42;
const DEFAULT_SPACING = 0.2;
const DEFAULT_LINE_GAP = 0.45;
const DEFAULT_PROUD = 0.08;
const MIN_PROUD = 0.06;
const SIDE_SHADE = 0.7;
const SIDE_GLOW = 0.5;

// ---------------------------------------------------------------------------------------------
// 2D helpers (glyph space: x right, y up, cap height 1, baseline y = 0)
// ---------------------------------------------------------------------------------------------
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const mirrorX = (polys, w) => polys.map((p) => p.map(([x, y]) => [w - x, y]));
const rot180 = (polys, w) => polys.map((p) => p.map(([x, y]) => [w - x, 1 - y]));

function lineHit(p, d, q, e) {
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-12) return [p[0], p[1]];
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
  return [p[0] + d[0] * t, p[1] + d[1] * t];
}

/**
 * Stroke of width w along a centreline [[x, y, flag?], ...] with mitred joints and square ends.
 * flag 'c' on point i: the segment i -> i+1 is a corner chamfer, drawn as ONE triangle whose inner
 * point is the square inner corner of the two neighbouring strokes (cheap rounded look).
 * Returns convex polygons, one per segment, that share their joint edges exactly.
 */
function path(pts, o = {}) {
  const h = (o.w ?? S) / 2;
  const closed = !!o.closed;
  const n = pts.length;
  const P = pts.map((p) => [p[0], p[1]]);
  const segs = closed ? n : n - 1;
  const dir = [];
  for (let i = 0; i < segs; i++) {
    const a = P[i];
    const b = P[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    dir.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
  }
  const lf = (d) => [-d[1], d[0]]; // left normal
  const L = [];
  const R = [];
  for (let i = 0; i < n; i++) {
    const din = closed || i > 0 ? dir[(i - 1 + segs) % segs] : null;
    const dout = closed || i < n - 1 ? dir[i % segs] : null;
    let m;
    if (!din || !dout) {
      const nn = lf(din || dout);
      m = [nn[0] * h, nn[1] * h];
    } else {
      const a = lf(din);
      const b = lf(dout);
      const k = h / (1 + a[0] * b[0] + a[1] * b[1]);
      m = [(a[0] + b[0]) * k, (a[1] + b[1]) * k];
    }
    L.push([P[i][0] + m[0], P[i][1] + m[1]]);
    R.push([P[i][0] - m[0], P[i][1] - m[1]]);
  }
  for (let k = 0; k < segs; k++) {
    if (pts[k][2] !== 'c') continue;
    const dp = dir[(k - 1 + segs) % segs];
    const dn = dir[(k + 1) % segs];
    const turn = dp[0] * dn[1] - dp[1] * dn[0];
    const s = turn > 0 ? 1 : -1; // inner side: left on a left turn
    const ip = (k - 1 + segs) % segs;
    const inx = (k + 1) % segs;
    const np = lf(dp);
    const nq = lf(dn);
    const X = lineHit(
      [P[ip][0] + np[0] * h * s, P[ip][1] + np[1] * h * s], dp,
      [P[inx][0] + nq[0] * h * s, P[inx][1] + nq[1] * h * s], dn,
    );
    const side = s > 0 ? L : R;
    side[k] = X;
    side[(k + 1) % n] = X;
  }
  const out = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    out.push([R[i], R[j], L[j], L[i]]);
  }
  return out;
}

/** Closed rounded-rectangle ring on the centreline box (x0, y0) - (x1, y1), chamfer k at every corner. */
function ring(x0, y0, x1, y1, k = K, o = {}) {
  return path([[x0 + k, y0], [x1 - k, y0, 'c'], [x1, y0 + k], [x1, y1 - k, 'c'], [x1 - k, y1], [x0 + k, y1, 'c'], [x0, y1 - k], [x0, y0 + k, 'c']], { ...o, closed: true });
}

// ---------------------------------------------------------------------------------------------
// glyphs: { w: advance width (cap heights), polys: [[[x, y], ...], ...] }
// ---------------------------------------------------------------------------------------------
function defineGlyphs() {
  const G = {};
  const def = (ch, w, polys) => (G[ch] = { w, polys });
  const stem = rect(0, 0, S, 1);

  { // A
    const w = 0.7;
    const m = w / 2;
    const a0 = 0.24; // apex flat from a0 to w - a0
    const lb = 0.21; // leg foot width
    const xi = (y) => lb + a0 * y; // inner edge of the left leg
    const yj = (m - lb) / a0;
    const left = [[0, 0], [lb, 0], [m, yj], [m, 1], [a0, 1]];
    const y0 = 0.16;
    const y1 = 0.34;
    def('A', w, [left, ...mirrorX([left], w), [[xi(y0), y0], [w - xi(y0), y0], [w - xi(y1), y1], [xi(y1), y1]]]);
  }
  { // B
    const w = 0.66;
    const xr = w - H;
    const xu = xr - 0.13;
    def('B', w, [stem,
      ...path([[S, 0.5], [xr - 0.06, 0.5, 'c'], [xr, 0.44], [xr, YB + K, 'c'], [xr - K, YB], [S, YB]]),
      ...path([[S, YT], [xu - K, YT, 'c'], [xu, YT - K], [xu, 0.6]])]);
  }
  { // C
    const w = 0.62;
    def('C', w, path([[w, YT], [H + K, YT, 'c'], [H, YT - K], [H, YB + K, 'c'], [H + K, YB], [w, YB]]));
  }
  { // D
    const w = 0.64;
    const xr = w - H;
    const k = 0.15;
    def('D', w, [stem, ...path([[S, YT], [xr - k, YT, 'c'], [xr, YT - k], [xr, YB + k, 'c'], [xr - k, YB], [S, YB]])]);
  }
  def('E', 0.58, [stem, rect(S, 0.8, 0.58, 1), rect(S, 0.4, 0.52, 0.6), rect(S, 0, 0.58, 0.2)]);
  def('F', 0.56, [stem, rect(S, 0.8, 0.56, 1), rect(S, 0.4, 0.5, 0.6)]);
  { // G
    const w = 0.64;
    const xr = w - H;
    def('G', w, [
      ...path([[w, YT], [H + K, YT, 'c'], [H, YT - K], [H, YB + K, 'c'], [H + K, YB], [xr - K, YB, 'c'], [xr, YB + K], [xr, 0.58]]),
      rect(0.32, 0.38, xr - H, 0.58)]);
  }
  def('H', 0.62, [stem, rect(0.42, 0, 0.62, 1), rect(S, 0.4, 0.42, 0.6)]);
  def('I', S, [stem]);
  { // J
    const w = 0.58;
    const xr = w - H;
    def('J', w, path([[xr, 1], [xr, YB + K, 'c'], [xr - K, YB], [H + K, YB, 'c'], [H, YB + K], [H, 0.36]]));
  }
  { // K: upper arm butts the stem, the leg butts the underside of the arm
    const w = 0.64;
    const a = 0.3;
    const c = 0.37;
    const sl = (1 - a) / (w - S);
    const b = 1 - (c - S) * sl;
    const on = (x) => [x, a + (x - S) * sl]; // point on the arm's lower edge
    def('K', w, [stem, [[S, a], [w, 1], [c, 1], [S, b]], [[0.37, 0], [w, 0], on(0.44), on(0.3)]]);
  }
  def('L', 0.54, [stem, rect(S, 0, 0.54, 0.2)]);
  { // M
    const w = 0.8;
    const m = w / 2;
    const left = [[S, 0.66], [m, 0.32], [m, 0.66], [S, 1]];
    def('M', w, [stem, rect(w - S, 0, w, 1), left, ...mirrorX([left], w)]);
  }
  def('N', 0.64, [stem, rect(0.44, 0, 0.64, 1), [[S, 0.52], [0.44, 0], [0.44, 0.48], [S, 1]]]);
  def('O', 0.64, ring(H, YB, 0.64 - H, YT));
  def('P', 0.62, [stem, ...path([[S, YT], [0.52 - K, YT, 'c'], [0.52, YT - K], [0.52, 0.46 + K, 'c'], [0.52 - K, 0.46], [S, 0.46]])]);
  { // Q: O plus a tail standing on the outer edge of the bottom-right chamfer
    const w = 0.64;
    const xr = w - H;
    const c0 = xr - K - YB + H * Math.SQRT2; // outer chamfer line: x - y = c0
    const mid = [(c0 + w) / 2, (w - c0) / 2];
    const u = [Math.SQRT1_2, Math.SQRT1_2];
    const v = [Math.SQRT1_2, -Math.SQRT1_2];
    const tw = 0.1;
    const tl = 0.17;
    const p0 = [mid[0] - u[0] * tw, mid[1] - u[1] * tw];
    const p1 = [mid[0] + u[0] * tw, mid[1] + u[1] * tw];
    def('Q', w, [...ring(H, YB, xr, YT), [p0, [p0[0] + v[0] * tl, p0[1] + v[1] * tl], [p1[0] + v[0] * tl, p1[1] + v[1] * tl], p1]]);
  }
  def('R', 0.62, [...G.P.polys, [[0.4, 0], [0.62, 0], [0.37, 0.36], [S, 0.36]]]);
  { // S
    const w = 0.62;
    const xr = w - H;
    def('S', w, path([[w, YT], [H + K, YT, 'c'], [H, YT - K], [H, 0.5 + K, 'c'], [H + K, 0.5], [xr - K, 0.5, 'c'], [xr, 0.5 - K], [xr, YB + K, 'c'], [xr - K, YB], [0, YB]]));
  }
  def('T', 0.62, [rect(0, 0.8, 0.62, 1), rect(0.21, 0, 0.41, 0.8)]);
  def('U', 0.62, path([[H, 1], [H, YB + K, 'c'], [H + K, YB], [0.52 - K, YB, 'c'], [0.52, YB + K], [0.52, 1]]));
  { // V
    const w = 0.66;
    const m = w / 2;
    const left = [[m - 0.11, 0], [m, 0], [m, 0.5], [0.22, 1], [0, 1]];
    def('V', w, [left, ...mirrorX([left], w)]);
  }
  { // W: two stems and a rising centre peak
    const w = 0.82;
    const m = w / 2;
    const left = [[S, 0], [m, 0.38], [m, 0.74], [S, 0.36]];
    def('W', w, [stem, rect(w - S, 0, w, 1), left, ...mirrorX([left], w)]);
  }
  { // X: four arms around the crossing rhombus
    const w = 0.64;
    const hw = 0.22;
    const d1 = [w - hw, 1]; // direction of the / stroke
    const d2 = [-(w - hw), 1]; // direction of the \ stroke
    const lf1 = [0, 0]; // / stroke left edge passes (0,0) and (w-hw,1)
    const rt1 = [hw, 0];
    const e2a = [w, 0]; // \ stroke right edge passes (w,0) and (hw,1)
    const e2b = [w - hw, 0];
    const X = (p, d, q, e) => lineHit(p, d, q, e);
    const bl = [[0, 0], [hw, 0], X(rt1, d1, e2b, d2), X(lf1, d1, e2b, d2)];
    const tr = [X(lf1, d1, e2a, d2), X(rt1, d1, e2a, d2), [w, 1], [w - hw, 1]];
    const br = [[w - hw, 0], [w, 0], X(e2a, d2, rt1, d1), X(e2b, d2, rt1, d1)];
    const tl = [X(e2b, d2, lf1, d1), X(e2a, d2, lf1, d1), [hw, 1], [0, 1]];
    const mid = [X(lf1, d1, e2b, d2), X(rt1, d1, e2b, d2), X(rt1, d1, e2a, d2), X(lf1, d1, e2a, d2)];
    def('X', w, [bl, br, tr, tl, mid]);
  }
  { // Y
    const w = 0.64;
    const m = w / 2;
    const aw = 0.22;
    const yj = 1 - ((m - aw) * (1 - 0.48)) / (m - H);
    const left = [[m - H, 0.48], [m, 0.48], [m, yj], [aw, 1], [0, 1]];
    def('Y', w, [rect(m - H, 0, m + H, 0.48), left, ...mirrorX([left], w)]);
  }
  def('Z', 0.6, [rect(0, 0.8, 0.6, 1), rect(0, 0, 0.6, 0.2), [[0, 0.2], [0.24, 0.2], [0.6, 0.8], [0.36, 0.8]]]);

  // digits (0.6 wide, 1 narrower)
  def('0', 0.58, ring(H, YB, 0.58 - H, YT, 0.14));
  def('1', 0.44, [rect(S, 0, 0.4, 1), [[0.04, 0.62], [S, 0.8], [S, 1], [0.04, 0.82]]]);
  def('2', 0.6, path([[0, YT], [0.5 - K, YT, 'c'], [0.5, YT - K], [0.5, 0.5 + K, 'c'], [0.5 - K, 0.5], [H, 0.5], [H, YB], [0.6, YB]]));
  def('3', 0.6, [...path([[0, YT], [0.5 - K, YT, 'c'], [0.5, YT - K], [0.5, YB + K, 'c'], [0.5 - K, YB], [0, YB]]), rect(0.16, 0.4, 0.4, 0.6)]);
  def('4', 0.62, [rect(0, 0.5, S, 1), rect(0, 0.3, 0.34, 0.5), rect(0.34, 0, 0.54, 1), rect(0.54, 0.3, 0.62, 0.5)]);
  def('5', 0.6, path([[0.6, YT], [H, YT], [H, 0.5], [0.5 - K, 0.5, 'c'], [0.5, 0.5 - K], [0.5, YB + K, 'c'], [0.5 - K, YB], [0, YB]]));
  const six = path([[0.56, YT], [H + K, YT, 'c'], [H, YT - K], [H, YB + K, 'c'], [H + K, YB], [0.5 - K, YB, 'c'], [0.5, YB + K], [0.5, 0.5 - K, 'c'], [0.5 - K, 0.5], [S, 0.5]]);
  def('6', 0.6, six);
  def('7', 0.58, [rect(0, 0.8, 0.58, 1), [[0.1, 0], [0.34, 0], [0.58, 0.8], [0.34, 0.8]]]);
  def('8', 0.6, [
    ...path([[H + K, YB], [0.5 - K, YB, 'c'], [0.5, YB + K], [0.5, 0.5], [H, 0.5], [H, YB + K, 'c']], { closed: true }),
    ...path([[0.14, 0.6], [0.14, YT - K, 'c'], [0.14 + K, YT], [0.46 - K, YT, 'c'], [0.46, YT - K], [0.46, 0.6]])]);
  def('9', 0.6, rot180(six, 0.6));

  // punctuation
  def(' ', SPACE_ADV, []);
  def('.', S, [rect(0, 0, S, S)]);
  def(',', 0.26, [rect(0.06, 0, 0.26, S), [[0.02, -0.16], [0.12, -0.16], [0.26, 0], [0.06, 0]]]);
  def("'", 0.18, [rect(0, 0.66, 0.18, 1)]);
  def('-', 0.4, [rect(0, 0.4, 0.4, 0.6)]);
  def('/', 0.5, [[[0, 0], [S, 0], [0.5, 1], [0.3, 1]]]);
  def(':', S, [rect(0, 0, S, S), rect(0, 0.5, S, 0.7)]);
  def('!', S, [rect(0, 0.32, S, 1), rect(0, 0, S, S)]);
  const paren = path([[0.32, YT], [H + K, YT, 'c'], [H, YT - K], [H, YB + K, 'c'], [H + K, YB], [0.32, YB]]);
  def('(', 0.32, paren);
  def(')', 0.32, mirrorX(paren, 0.32));
  { // &: small top loop, left stroke and foot, diagonal to the bottom right, short arm
    const w = 0.72;
    const t = 0.16;
    const xd = (y) => 0.54 - (0.24 * y) / 0.52; // left edge of the diagonal
    const xe = (y) => 0.7 - (0.24 * y) / 0.52; // right edge of the diagonal
    def('&', w, [
      ...path([[0.13, 0.6], [0.45, 0.6], [0.45, 0.85, 'c'], [0.38, 0.92], [0.2, 0.92, 'c'], [0.13, 0.85]], { closed: true, w: t }),
      ...path([[0.14, 0.52], [0.14, 0.18, 'c'], [0.24, 0.08], [0.42, 0.08]], { w: t }),
      [[0.42, 0], [0.54, 0], [xd(t), t], [0.42, t]],
      [[0.54, 0], [0.7, 0], [0.46, 0.52], [0.3, 0.52]],
      [[xe(0.26), 0.26], [w, 0.26], [w, 0.4], [xe(0.4), 0.4]],
    ]);
  }

  // clean up: drop repeated vertices, make every polygon counter-clockwise
  for (const ch of Object.keys(G)) {
    G[ch].polys = G[ch].polys.map((p) => {
      const q = [];
      for (const v of p) {
        const last = q[q.length - 1];
        if (!last || Math.hypot(v[0] - last[0], v[1] - last[1]) > 1e-9) q.push(v);
      }
      if (q.length > 1 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 1e-9) q.pop();
      return area2(q) < 0 ? q.reverse() : q;
    }).filter((p) => p.length >= 3 && Math.abs(area2(p)) > 1e-9);
    // advance covers overhangs (Q tail) so even spacing 0 never lets neighbours overlap
    for (const p of G[ch].polys) for (const v of p) G[ch].w = Math.max(G[ch].w, v[0]);
  }
  return G;
}

function area2(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s;
}

let _glyphs = null;
const glyphs = () => (_glyphs ||= defineGlyphs());
export const GLYPH_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,\'&-/:!()';

/** Outline edges of a glyph (CCW, interior on the left) with the parts shared by two polygons removed. */
function outline(g) {
  if (g._outline) return g._outline;
  const edges = [];
  g.polys.forEach((p, pi) => {
    for (let i = 0; i < p.length; i++) edges.push({ a: p[i], b: p[(i + 1) % p.length], pi });
  });
  const out = [];
  for (const e of edges) {
    const dx = e.b[0] - e.a[0];
    const dy = e.b[1] - e.a[1];
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    let keep = [[0, len]];
    for (const f of edges) {
      if (f.pi === e.pi) continue;
      const fx = f.b[0] - f.a[0];
      const fy = f.b[1] - f.a[1];
      if (fx * ux + fy * uy > -1e-9 * len) continue; // only opposite edges can be shared
      const da = -(f.a[0] - e.a[0]) * uy + (f.a[1] - e.a[1]) * ux;
      const db = -(f.b[0] - e.a[0]) * uy + (f.b[1] - e.a[1]) * ux;
      if (Math.abs(da) > 1e-7 || Math.abs(db) > 1e-7) continue; // not collinear
      const ta = (f.a[0] - e.a[0]) * ux + (f.a[1] - e.a[1]) * uy;
      const tb = (f.b[0] - e.a[0]) * ux + (f.b[1] - e.a[1]) * uy;
      const lo = Math.min(ta, tb);
      const hi = Math.max(ta, tb);
      const next = [];
      for (const [s0, s1] of keep) {
        if (hi <= s0 || lo >= s1) next.push([s0, s1]);
        else {
          if (lo > s0) next.push([s0, lo]);
          if (hi < s1) next.push([hi, s1]);
        }
      }
      keep = next;
    }
    for (const [s0, s1] of keep) {
      if (s1 - s0 < 1e-6) continue;
      out.push([[e.a[0] + ux * s0, e.a[1] + uy * s0], [e.a[0] + ux * s1, e.a[1] + uy * s1]]);
    }
  }
  g._outline = out;
  return out;
}

function lineUnits(line, sp) {
  const G = glyphs();
  let w = 0;
  let n = 0;
  for (const ch of line) {
    const g = G[ch] || G[' '];
    w += g.w;
    n++;
  }
  return n ? w + sp * (n - 1) : 0;
}

/** Width in metres of the widest line of `text` at cap height `height`. */
export function measureText(text, height = 1, spacing = DEFAULT_SPACING) {
  const sp = Math.max(0, spacing);
  return Math.max(0, ...String(text).toUpperCase().split('\n').map((l) => lineUnits(l, sp))) * height;
}

/** 2D layout of one line in cap-height units: [{ ch, x, polys }] (used by tools/letter_test.mjs). */
export function textPolygons(text, spacing = DEFAULT_SPACING) {
  const G = glyphs();
  const sp = Math.max(0, spacing);
  const out = [];
  let x = 0;
  for (const ch of String(text).toUpperCase()) {
    const g = G[ch] || G[' '];
    out.push({ ch, x, polys: g.polys.map((p) => p.map(([px, py]) => [px + x, py])) });
    x += g.w + sp;
  }
  return out;
}

// colour helpers (no kit import: keeps this file loadable in node for the tests)
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function linear(c) {
  if (Array.isArray(c)) return c;
  if (c && c.isColor) return [c.r, c.g, c.b];
  const v = Number(c) >>> 0;
  return [s2l(((v >> 16) & 255) / 255), s2l(((v >> 8) & 255) / 255), s2l((v & 255) / 255)];
}

/**
 * Block letters into builder `b` (see the header for every option). Returns { width, height, tris }:
 * width / height in metres of the laid-out block (after maxWidth), tris = triangles added.
 */
export function addText(b, text, o = {}) {
  const G = glyphs();
  const lines = String(text ?? '').toUpperCase().split('\n');
  const sp = Math.max(0, o.spacing ?? DEFAULT_SPACING);
  const gap = Math.max(0, o.lineGap ?? DEFAULT_LINE_GAP);
  let hgt = Math.max(1e-3, o.height ?? 1);
  const units = lines.map((l) => lineUnits(l, sp));
  const maxU = Math.max(0, ...units);
  if (o.maxWidth > 0 && maxU * hgt > o.maxWidth) hgt = o.maxWidth / maxU;
  const blockU = lines.length + (lines.length - 1) * gap;
  const width = maxU * hgt;
  const height = blockU * hgt;
  const t0 = b.triangles;

  // frame: r = reading direction, u = up the letters, n = towards the reader
  const f = (o.facing ?? 0) * DEG;
  let n = [Math.sin(f), 0, -Math.cos(f)];
  const r = [-Math.cos(f), 0, -Math.sin(f)];
  let u = [0, 1, 0];
  if (o.tilt) {
    const t = o.tilt * DEG;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const u2 = [u[0] * c - n[0] * s, u[1] * c - n[1] * s, u[2] * c - n[2] * s];
    n = [n[0] * c + u[0] * s, n[1] * c + u[1] * s, n[2] * c + u[2] * s];
    u = u2;
  }
  const ox = o.x ?? 0;
  const oy = o.y ?? 0;
  const oz = o.z ?? 0;
  const proud = Math.max(MIN_PROUD, o.proud ?? DEFAULT_PROUD);
  const depth = Math.max(0, o.depth ?? 0);
  const front = proud + depth;
  const P = (gx, gy, d) => [ox + r[0] * gx + u[0] * gy + n[0] * d, oy + r[1] * gx + u[1] * gy + n[1] * d, oz + r[2] * gx + u[2] * gy + n[2] * d];

  const color = o.color ?? 0xffffff;
  const sideColor = o.sideColor ?? color;
  const sideShade = o.sideColor != null ? 1 : SIDE_SHADE;
  const glowC = o.glow === true ? color : o.glow || null;
  const emi = glowC != null ? linear(glowC) : undefined;
  const sideEmi = emi ? [emi[0] * SIDE_GLOW, emi[1] * SIDE_GLOW, emi[2] * SIDE_GLOW] : undefined;
  const faceOpt = { out: n, emissive: emi };

  const anchor = o.anchor || 'center';
  const valign = o.valign || 'middle';
  const top = valign === 'top' ? 0 : valign === 'bottom' ? height : height / 2;

  const aoWas = b.ao;
  b.ao = false;
  lines.forEach((line, li) => {
    const lw = units[li] * hgt;
    let x = anchor === 'left' ? 0 : anchor === 'right' ? -lw : -lw / 2;
    const base = top - hgt * (1 + li * (1 + gap));
    for (const ch of line) {
      const g = G[ch] || G[' '];
      for (const p of g.polys) {
        const A = P(x + p[0][0] * hgt, base + p[0][1] * hgt, front);
        for (let i = 1; i + 1 < p.length; i++) {
          b.tri(A, P(x + p[i][0] * hgt, base + p[i][1] * hgt, front), P(x + p[i + 1][0] * hgt, base + p[i + 1][1] * hgt, front), color, faceOpt);
        }
      }
      if (depth > 0) {
        for (const [a, c] of outline(g)) {
          const ax = x + a[0] * hgt;
          const ay = base + a[1] * hgt;
          const cx = x + c[0] * hgt;
          const cy = base + c[1] * hgt;
          const ex = c[0] - a[0];
          const ey = c[1] - a[1];
          const out = [r[0] * ey - u[0] * ex, r[1] * ey - u[1] * ex, r[2] * ey - u[2] * ex];
          b.quad(P(ax, ay, proud), P(cx, cy, proud), P(cx, cy, front), P(ax, ay, front), sideColor, { out, shade: sideShade, emissive: sideEmi });
        }
      }
      x += (g.w + sp) * hgt;
    }
  });
  b.ao = aoWas;
  return { width, height, tris: b.triangles - t0 };
}

/**
 * Frame of a wall from a to c ([x, z] ends seen from OUTSIDE, a on the LEFT, like windowWall).
 * Returns { x, z (midpoint), facing (compass degrees of the outward normal), length, tx, tz (unit a -> c),
 * nx, nz (unit outward normal) }.
 */
export function wallFrame(a, c) {
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  let facing = Math.atan2(nx, -nz) / DEG;
  if (facing < 0) facing += 360;
  return { x: (a[0] + c[0]) / 2, z: (a[1] + c[1]) / 2, facing, length: len, tx: dx / len, tz: dz / len, nx, nz };
}

/**
 * addText centred on the wall a -> c (see wallFrame), facing its outward normal. Extra options:
 * along (m from the midpoint towards c, default 0), margin (m kept clear at each end, default 0.5;
 * the text shrinks to fit length - 2 margin unless a smaller maxWidth is given). o.y is the height.
 */
export function addTextOnWall(b, text, a, c, o = {}) {
  const w = wallFrame(a, c);
  const along = o.along ?? 0;
  const fit = Math.max(0.1, w.length - 2 * (o.margin ?? 0.5));
  return addText(b, text, { ...o, x: w.x + w.tx * along, z: w.z + w.tz * along, facing: w.facing, maxWidth: Math.min(o.maxWidth ?? Infinity, fit) });
}
