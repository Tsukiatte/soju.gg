// The Amazing Brentwood (Burnaby, Willingdon Ave & Lougheed Hwy) and Brentwood Town Centre station.
// Building model in world axes (no `yaw`), about 2,800 triangles near (1,240 of them the balcony bands), about 850 far.
//
// Measured from work/landmark_ref/amazing_brentwood.{png,json} (local metres, +x east, +z south):
// tower outlines are the Overture parts "Brentwood One" (tag 186.2 m) and "Brentwood Two" (tag
// 187.2 m), grown 0.8 m with round joins so the slab corners read as the real rounded glass corners;
// white balcony bands every ~5 floors wrap them. PODIUM is "The Amazing Brentwood" outline (LiDAR p50
// 16.8 m => 18 m). Brentwood Three (sheet x 77..142, z 17..70) is left to the generic building: its
// height is not in the data and the generic extrusion covers its whole base.
//
// The open plaza with the grand stair sits between the podium and Lougheed Highway, facing the
// station. The station itself (platforms, deck, generic canopy) is drawn by src/world/transit.js on
// the Millennium Line guideway in the Lougheed median; this model adds what makes it Brentwood: the
// long twisted glass-and-timber shell roof over both tracks, and the pedestrian bridge over both
// carriageways to glass entrance pavilions on the kerbs. Everything is placed on the station frame
// read from game.systems.transit (fallback: data/rail.json "Brentwood Town Centre"), and the
// pavilions step away from any road surface so nothing stands on the driving lanes.
//
// Street-level pass (htp_mla): THE AMAZING BRENTWOOD in plain block letters on a sign panel over
// Willingdon Avenue, on the Lougheed frontage, on a parapet at the head of the grand stair facing the
// plaza and the station, and on the corner entrance canopy; glazed entrance vestibules under canopies
// at door height on Willingdon; a row of ridge skylights along the mall spine, rooftop plant, blue P
// signs at the parkade side on Brentwood Boulevard and Halifax Way, MARKET on the north wall. Wall ends
// from tools/htp_mla_walls.mjs. No tenant brands, no logo artwork.
import { Builder, polyCollider, boxCollider } from '../kit.js';
import { pathRight } from '../../mesh/railMesh.js';
import { addText, wallFrame } from '../lettering.js';

export const id = 'amazing_brentwood';

const GLASS = 0x6f9bb0;
const GLASS_DARK = 0x4d7488;
const WHITE = 0xe8eaea;
const PODIUM_C = 0xd8d3c8;
const ROOF = 0x8a8f92;
const GREEN = 0x5d8a4e;
const PAVING = 0xb7b0a2;
const STAIR_C = 0xc9c2b4;
const SHELL_TOP = 0x9fc3c9;
const SHELL_TOP2 = 0x86aab2;
const TIMBER = 0xb07a45;
const STEEL = 0x8c9296;
const BRIDGE_GLASS = 0x8fb6c4;
const CROWN_GLOW = [0.75, 0.9, 1.0];
const BEACON_RED = [1.0, 0.12, 0.08];
const STATION_GLOW = [1.0, 0.88, 0.66];

const PODIUM_TOP = 18;
const DEG = Math.PI / 180;
const NAME = 'THE AMAZING BRENTWOOD';
const LETTER = 0xf4f4f0;
const PANEL = 0x2b3640;
const SIGN_BLUE = 0x1f4f9c;
const SIGN = { frame: 0x56616a, glass: 0x8fb6c4, canopy: WHITE, under: 0xc4c8c8, band: PANEL, text: LETTER, glow: [1.0, 0.9, 0.7] };
// [a, c] wall ends seen from outside (a on the left), from tools/htp_mla_walls.mjs
const W_WILLINGDON = [[-121.1, -48.4], [-121.2, 18.2]];
const W_CORNER = [[-122.6, 34.9], [-108.6, 48.2]]; // Willingdon / Lougheed corner
const W_LOUGHEED = [[-69.2, 2.9], [-52.2, -15.4]];
const W_NORTH = [[-64.7, -75], [-103.1, -75.5]]; // service road on the north side
const W_BLVD = [[13.5, -19.3], [-13.3, -45.5]]; // Brentwood Boulevard
const SKY_LINE = [[-112, -40], [-92, -50], [-80, -58], [-40, -40], [-28, -30], [-15, -25], [-112, 8], [-112, -10], [-60, 0]];
const BAND_STEP = 15; // m between balcony bands (about five floors)
const BAND_OUT = 0.7; // m the band stands proud of the glass
const BAND_H = 0.55;

// station (data/rail.json "Brentwood Town Centre", world) and the road-safe layout around it
const STATION = { name: 'Brentwood Town Centre', x: -9593.4, z: -6271.9, y: 52.78, tx: 0.9992, tz: 0.039, halfSep: 2, platform: 80 };
const SHELL = { half: 58, width: 11.2, rise: 7.2, eave: 3.0, segs: 12, arcs: 8 };
const BRIDGE = { w: 4.2, at: -14, deck: 0.95, h: 3.0 }; // `at` = metres along the track from the station centre
const PAVILION = { d: 8, w: 10, start: 21, maxShift: 14 }; // across-track metres from the centre line

const ONE = { top: 188, // tag 186.2 m + a 1.8 m parapet over the generic tower on this footprint
  poly: [[-116.7, -77.8], [-117.5, -77], [-117.6, -67.2], [-119.1, -67], [-119.3, -66.4], [-119.5, -57.2],
  [-119.3, -56.6], [-117.6, -56.4], [-117.8, -43.7], [-117, -42.9], [-114.4, -42.8], [-114.2, -37.9], [-106.6, -37.8],
  [-106.3, -41.4], [-84.5, -41.3], [-84.1, -75.3], [-102.8, -75.7], [-102.8, -77], [-103.6, -77.8]] };
const TWO = { top: 189, // tag 187.2 m + parapet
  poly: [[3.8, 33.3], [3, 34.1], [2.9, 55.2], [0.3, 55.2], [-0.5, 56], [-0.3, 63.8], [5, 64], [5, 66.3],
  [5.8, 67.1], [39.9, 67], [40.3, 52.9], [39.5, 52.1], [38.2, 52.1], [38, 33.6]] };
// (the arm that ran north across Brentwood Boulevard, to sheet (2.4, -60.9) / (-1.5, -66.7), ends 5 m short of the
// road's centreline: the boulevard is drivable through the site)
const PODIUM = [[-122.6, 34.9], [-108.6, 48.2], [-106, 46.9], [-96.5, 48.9], [-92.4, 42.7], [-90.4, 42.7], [-83.8, 23.1],
  [-80.2, 17.2], [-69.2, 2.9], [-52.2, -15.4], [-49.9, -5.7], [-51.3, -5.1], [-50.7, 4.8], [-38.2, 10.2], [-36, 8.1],
  [-20.6, 14.8], [-12, 6.5], [-10.6, 7.8], [-7.3, 4.6], [-5, 5.9], [8.5, -7.6], [5.7, -11.4], [13.5, -19.3], [-13.3, -45.5],
  [-8.15, -50.55], [-13.6, -56.36], [-17.3, -53.2], [-21.1, -66.1], [-26.4, -65.4], [-34.5, -77.5], [-49.6, -71.7], [-50.1, -56.1],
  [-62.2, -48.9], [-62.3, -67.1], [-63.8, -67.6], [-64.7, -75], [-103.1, -75.5], [-103.6, -77.6], [-121, -77.5],
  [-121.2, -66.5], [-119.1, -65.8], [-118.5, -56.6], [-118.6, -49], [-121.1, -48.4], [-121.2, 18.2], [-117.5, 18.8]];
// open plaza in front of the podium (x0, z0, x1, z1) and the grand stair rising north from it to a terrace
const PLAZA = [-58, 30, -10, 60];
const STAIR = { x: -34, w: 22, zFoot: 52, zTop: 32, h: 7.5, steps: 15 };
const TERRACE = [-48, 16, -20, 32];

function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    z += p[1] / poly.length;
  }
  return [x, z];
}

function signedArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  return a / 2;
}

/** polygon offset outwards by d (miter, clamped) */
function grow(poly, d) {
  const g = offset(poly, d);
  return Math.abs(signedArea(g)) >= Math.abs(signedArea(poly)) ? g : offset(poly, -d);
}
function offset(poly, d) {
  const n = poly.length;
  const s = signedArea(poly) > 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i + n - 1) % n];
    const c = poly[i];
    const q = poly[(i + 1) % n];
    const n1 = norm(c[1] - p[1], -(c[0] - p[0]));
    const n2 = norm(q[1] - c[1], -(q[0] - c[0]));
    let mx = n1[0] + n2[0];
    let mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml;
    mz /= ml;
    const k = Math.min(2.5, 1 / Math.max(0.4, mx * n1[0] + mz * n1[1]));
    out.push([c[0] - s * mx * d * k, c[1] - s * mz * d * k]);
  }
  return out;
}
function norm(x, z) {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** lowest and highest ground on the segment a -> c, and on the same segment moved `out` m along (nx, nz) */
function groundSpan(ctx, a, c, nx = 0, nz = 0, out = 0) {
  let lo = 1e9;
  let hi = -1e9;
  for (const o of out ? [0, out] : [0]) {
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const g = ctx.heightAt(a[0] + (c[0] - a[0]) * t + nx * o, a[1] + (c[1] - a[1]) * t + nz * o);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
  }
  return [lo, hi];
}

/**
 * Entrance on the wall a -> c (ends seen from outside, a on the left): a glazed vestibule standing on the
 * ground, a canopy `out` m deep with its underside `clear` m over the highest ground in front, and with
 * o.text a lit sign band on the canopy's front edge. Frame inside: the wall is the plane z = 0, outside -z.
 */
function entrance(b, ctx, a, c, o) {
  const f = wallFrame(a, c);
  const C = o.colors;
  const w = Math.min(o.w ?? 16, f.length - 1);
  const vw = Math.min(o.vw ?? 9, w - 1);
  const vd = o.vd ?? 1.4;
  const out = o.out ?? 4;
  const along = o.along ?? 0;
  const cx = f.x + f.tx * along;
  const cz = f.z + f.tz * along;
  const a2 = [cx - (f.tx * w) / 2, cz - (f.tz * w) / 2];
  const c2 = [cx + (f.tx * w) / 2, cz + (f.tz * w) / 2];
  const [lo, hi] = groundSpan(ctx, a2, c2, f.nx, f.nz, out);
  const doorTop = hi + 3.4;
  const hc = hi + (o.clear ?? 4.4);
  b.save().translate(cx, 0, cz).yaw(f.facing * DEG);
  b.box(0, lo - 1, (0.3 - vd) / 2, vw, doorTop + 0.5 - (lo - 1), vd + 0.3, C.frame);
  b.windowWall([vw / 2 - 0.3, -vd], [-(vw / 2 - 0.3), -vd], hi + 0.05, doorTop, C.glass, {
    style: 'curtain', cols: Math.max(2, Math.round(vw / 1.5)), rows: 2, lit: 0.95, night: C.glow });
  b.box(0, hc, (0.3 - out) / 2, w, 0.45, out + 0.3, C.canopy, { bottom: C.under });
  if (o.text) {
    const bh = o.bandH ?? 1.5;
    const zf = -out + 0.15;
    b.box(0, hc + 0.35, zf + 0.2, w - 0.4, bh, 0.4, C.band);
    addText(b, o.text, { x: 0, y: hc + 0.35 + bh / 2, z: zf, facing: 0, height: o.cap ?? Math.min(1, bh - 0.45),
      maxWidth: w - 1.4, color: C.text, glow: true });
  }
  b.light(0, hc - 0.5, -out * 0.55, C.glow, 5);
  b.restore();
}

/** a dark sign panel standing 0.5 m proud of the wall a -> c with lit letters; o: { along, w, h, y (centre), cap } */
function signPanel(b, a, c, text, o) {
  const f = wallFrame(a, c);
  const w = Math.min(o.w, f.length - 1);
  b.save().translate(f.x + f.tx * (o.along ?? 0), 0, f.z + f.tz * (o.along ?? 0)).yaw(f.facing * DEG);
  b.box(0, o.y - o.h / 2, -0.1, w, o.h, 0.8, o.panel ?? PANEL);
  addText(b, text, { x: 0, y: o.y, z: -0.5, facing: 0, height: o.cap, maxWidth: w - 1.2, color: o.color ?? LETTER, glow: true });
  b.restore();
}

/** blue parking sign on the wall a -> c, `along` m from its middle, about 6 m over the ground and under `top` */
function pSign(b, ctx, a, c, along, top) {
  const f = wallFrame(a, c);
  const x = f.x + f.tx * along;
  const z = f.z + f.tz * along;
  const g = Math.max(ctx.heightAt(x - f.tx, z - f.tz), ctx.heightAt(x + f.tx, z + f.tz));
  const y = Math.max(g + 4.5, Math.min(g + 5.4, top - 2.9));
  b.save().translate(x, 0, z).yaw(f.facing * DEG);
  b.box(0, y, -0.15, 2.6, 2.6, 0.6, SIGN_BLUE);
  addText(b, 'P', { x: 0, y: y + 1.3, z: -0.45, facing: 0, height: 1.8, color: LETTER, glow: true });
  b.restore();
}

function insidePoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

/** station frame in model space: centre, across-track r, along-track f, rail height, half separation */
function stationFrame(ctx) {
  let s = null;
  try {
    const rail = ctx.game?.systems?.transit?.rail;
    s = rail && rail.stations.find((q) => q.name === STATION.name && q.path);
  } catch {
    s = null;
  }
  const fr = { live: false, x: 0, z: 0, y: 0, rx: 0, rz: 0, fx: 0, fz: 0, hs: STATION.halfSep, L: STATION.platform / 2 };
  let wx = STATION.x;
  let wz = STATION.z;
  let wy = STATION.y;
  let tx = STATION.tx;
  let tz = STATION.tz;
  if (s) {
    const i = s.pointIndex;
    const r = pathRight(s.path, i, [0, 0]);
    wx = s.path.x[i];
    wz = s.path.z[i];
    wy = s.path.yr ? s.path.yr[i] : s.y;
    tx = r[1];
    tz = -r[0];
    fr.hs = s.halfSep || STATION.halfSep;
    fr.L = (s.platform || STATION.platform) / 2;
    fr.live = true;
  }
  const [lx, lz] = ctx.toLocal(wx, wz);
  fr.x = lx;
  fr.z = lz;
  fr.y = wy - (ctx.groundY || 0);
  fr.fx = tx;
  fr.fz = tz;
  fr.rx = -tz;
  fr.rz = tx;
  return fr;
}

/** model-space point at (u across, w along) of the station frame */
function at(fr, u, w) {
  return [fr.x + fr.rx * u + fr.fx * w, fr.z + fr.rz * u + fr.fz * w];
}

function onRoad(ctx, fr, u, w, yProbe) {
  const roads = ctx.roads;
  if (!roads || !roads.surfaceAt) return false;
  const [x, z] = at(fr, u, w);
  const [wx, wz] = ctx.toWorld(x, z);
  try {
    return !!roads.surfaceAt(wx, wz, yProbe + (ctx.groundY || 0), {});
  } catch {
    return false;
  }
}

/** across-track offset of each pavilion's inner face: first offset whose whole footprint is off the roads */
function pavilionOffsets(ctx, fr) {
  const res = [];
  for (const side of [-1, 1]) {
    let off = PAVILION.start;
    for (let k = 0; k <= PAVILION.maxShift; k += 2) {
      const o = PAVILION.start + k;
      let clear = true;
      for (const du of [0, PAVILION.d / 2, PAVILION.d]) {
        for (const dw of [-PAVILION.w / 2, 0, PAVILION.w / 2]) {
          const u = side * (o + du);
          const g = ctx.heightAt(...at(fr, u, BRIDGE.at + dw));
          if (onRoad(ctx, fr, u, BRIDGE.at + dw, g + 1.5)) clear = false;
        }
      }
      off = o;
      if (clear) break;
    }
    res.push(side * off);
  }
  return res;
}

/**
 * Terrain-following ground storey: every wall of poly is cut into pieces over which the ground varies by at most
 * ~1.5 m; each piece is a wall quad from 0.5 m under the lowest ground along it up to yTop, and gets its window
 * bands from bands[k].fn(highest ground along it) -> [y0, y1, rows] | null (walls at least bands[k].minLen long).
 * The caller draws the rest of the wall from yTop up. skip(i): leave out edge i -> i + 1 entirely.
 */
function groundStorey(b, ctx, poly, yTop, color, bands, skip) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const ccw = area < 0; // same rule as kit windowRing: a -> c seen from outside, a on the left
  for (let i = 0; i < n; i++) {
    if (skip && skip(i)) continue;
    const p = ccw ? poly[i] : poly[(i + 1) % n];
    const q = ccw ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.05) continue;
    const nx = -(q[1] - p[1]) / len;
    const nz = (q[0] - p[0]) / len;
    const ns = Math.max(2, Math.ceil(len / 2));
    const g = [];
    for (let j = 0; j <= ns; j++) g.push(ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / ns, p[1] + ((q[1] - p[1]) * j) / ns));
    const k = Math.min(8, Math.max(1, Math.ceil((Math.max(...g) - Math.min(...g)) / 1.5)));
    for (let m = 0; m < k; m++) {
      const gs = g.slice(Math.floor((ns * m) / k), Math.ceil((ns * (m + 1)) / k) + 1);
      const a = [p[0] + ((q[0] - p[0]) * m) / k, p[1] + ((q[1] - p[1]) * m) / k];
      const c = [p[0] + ((q[0] - p[0]) * (m + 1)) / k, p[1] + ((q[1] - p[1]) * (m + 1)) / k];
      const yb = Math.min(...gs) - 0.5;
      if (yTop > yb) b.quad([a[0], yb, a[1]], [c[0], yb, c[1]], [c[0], yTop, c[1]], [a[0], yTop, a[1]], color, { out: [nx, 0, nz] });
      bands.forEach((bd, bi) => {
        if (len < (bd.minLen ?? 3)) return;
        const r = bd.fn(Math.max(...gs));
        if (!r) return;
        const cols = Math.max(1, Math.round(len / k / (bd.bay ?? 3.2)));
        b.windowWall(a, c, r[0], r[1], bd.color, { ...bd, cols, rows: r[2], seed: (bd.seed ?? 0) + i * 7 + m + bi });
      });
    }
  }
}

function tower(b, t, base, far, ctx) {
  const crown = t.top - 9;
  // Brentwood Two stands on the slope: near, its lobby storey is built per wall piece on the ground there
  // (glazing from just above it) and the curtain wall runs on from one level
  let split = base + 1;
  if (!far && base < PODIUM_TOP - 1) {
    split = -1e9;
    for (const [x, z] of t.poly) split = Math.max(split, ctx.heightAt(x, z) + 5.5);
    groundStorey(b, ctx, t.poly, split, GLASS, [{ color: 0xb4c6cf, style: 'curtain', bay: 3.6, lit: 0.42, minLen: 4, seed: Math.round(t.top) + 5,
      fn: (gm) => (split - gm - 0.4 >= 2 ? [gm + 0.4, split, Math.max(1, Math.round((split - gm - 0.4) / 3.3))] : null) }]);
    b.prism(t.poly, split, crown, GLASS, { top: false });
  } else b.prism(t.poly, base, crown, GLASS, { top: false });
  if (!far) {
    b.windowRing(t.poly, split, crown - 0.5, 0xb4c6cf, { style: 'curtain', bay: 3.6, lit: 0.42, minLen: 4, seed: Math.round(t.top) });
    // continuous white balcony bands with rounded corners
    const ring = grow(t.poly, BAND_OUT);
    for (let y = Math.max(base, PODIUM_TOP) + BAND_STEP; y < crown - 4; y += BAND_STEP) {
      b.prism(ring, y, y + BAND_H, WHITE, { top: WHITE, bottom: 0xbfc3c4 });
    }
  }
  // crown: a setback glass lantern that glows at night, white roof slab and a plant screen
  const [cx, cz] = centroid(t.poly);
  const inner = t.poly.map(([x, z]) => [cx + (x - cx) * 0.9, cz + (z - cz) * 0.9]);
  b.prism(grow(t.poly, 0.3), crown, crown + 1.2, WHITE, { top: false });
  b.prism(inner, crown + 1.2, t.top - 1, GLASS_DARK, { top: false, emissive: CROWN_GLOW });
  b.prism(grow(t.poly, 0.3), t.top - 1, t.top, WHITE, { top: ROOF });
  if (!far) b.prism(inner.map(([x, z]) => [cx + (x - cx) * 0.6, cz + (z - cz) * 0.6]), t.top, t.top + 3.5, ROOF);
  b.light(cx, t.top + 4.5, cz, BEACON_RED, far ? 9 : 5, { kind: 'blink', period: 2.0, phase: t.top % 1 });
}

function plaza(b, ctx, foot) {
  const [x0, z0, x1, z1] = PLAZA;
  let gMax = -1e9;
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) gMax = Math.max(gMax, ctx.heightAt(x, z));
  const py = gMax + 0.35;
  b.box((x0 + x1) / 2, foot, (z0 + z1) / 2, x1 - x0, py - foot, z1 - z0, PAVING);
  // grand stair up to the terrace in front of the podium
  const s = STAIR;
  b.stairs(s.x, py, (s.zFoot + s.zTop) / 2, s.w, s.h, s.zFoot - s.zTop, s.steps, STAIR_C);
  const [tx0, tz0, tx1, tz1] = TERRACE;
  b.box((tx0 + tx1) / 2, foot, (tz0 + tz1) / 2, tx1 - tx0, py + s.h - foot, tz1 - tz0, PODIUM_C, { top: PAVING });
  // cheek walls and planters flanking the stair
  for (const sx of [-1, 1]) {
    const x = s.x + sx * (s.w / 2 + 1.25);
    b.box(x, py, (s.zFoot + s.zTop) / 2 - 1, 2.4, s.h + 0.9, s.zFoot - s.zTop + 2, PODIUM_C);
    b.box(x + sx * 6, py, s.zFoot - 4, 6, 0.9, 6, GREEN);
  }
  return py;
}

/** the twisted glass-and-timber shell roof, the pedestrian bridge and the kerb pavilions */
function station(b, ctx, fr, foot, far) {
  const S = SHELL;
  const ry = fr.y;
  const ang = Math.atan2(-fr.rz, fr.rx); // local +x -> r, local -z -> f
  b.save().translate(fr.x, 0, fr.z).rotateY(ang);
  const P = (u, y, w) => [u, y, -w];
  // shell: sections along the track, each a lopsided arch whose crest swings from one side to the other
  const segs = far ? 6 : S.segs;
  const arcs = far ? 5 : S.arcs;
  const sec = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const w = -S.half + 2 * S.half * t;
    const taper = 0.62 + 0.38 * Math.sin(Math.PI * t); // lens plan: narrower at the ends
    const W = (fr.hs + S.width - 2) * taper + 2;
    const crest = 0.3 * (2 * t - 1); // crest position -0.3..0.3 of the half width: the twist
    const rise = S.rise * (0.7 + 0.3 * Math.sin(Math.PI * t));
    const row = [];
    for (let j = 0; j <= arcs; j++) {
      const v = -1 + (2 * j) / arcs;
      const d = v < crest ? (v - crest) / (1 + crest) : (v - crest) / (1 - crest);
      row.push([v * W, ry + S.eave + rise * (1 - d * d), w]);
    }
    sec.push(row);
  }
  for (let k = 0; k < segs; k++) {
    for (let j = 0; j < arcs; j++) {
      const a = sec[k][j];
      const c = sec[k][j + 1];
      const d = sec[k + 1][j + 1];
      const e = sec[k + 1][j];
      const col = (k + j) % 2 ? SHELL_TOP : SHELL_TOP2;
      b.quad(P(...a), P(...c), P(...d), P(...e), col, { out: [0, 1, 0] });
      if (!far) b.quad(P(a[0], a[1] - 0.35, a[2]), P(c[0], c[1] - 0.35, c[2]), P(d[0], d[1] - 0.35, d[2]), P(e[0], e[1] - 0.35, e[2]), TIMBER, { out: [0, -1, 0] });
    }
  }
  if (!far) {
    // glulam ribs: raking steel-shod columns at the eaves every other section
    for (let k = 1; k < segs; k += 2) {
      for (const j of [0, arcs]) {
        const p = sec[k][j];
        const s = Math.sign(p[0]);
        b.beam(P(p[0] - s * 1.2, ry + 0.95, p[2]), P(p[0], p[1] - 0.2, p[2]), 0.45, 0.45, TIMBER);
      }
    }
  }
  // pedestrian bridge over both carriageways to glass pavilions on the kerbs
  const [uS, uN] = pavilionOffsets(ctx, fr);
  const dk = ry + BRIDGE.deck;
  const bw = BRIDGE.w / 2;
  for (const uo of [uS, uN]) {
    const s = Math.sign(uo);
    const u0 = s * (fr.hs + 5.2); // outer edge of the side platform
    const u1 = uo + s * PAVILION.d / 2;
    const ua = Math.min(u0, u1);
    const ub = Math.max(u0, u1);
    const um = (ua + ub) / 2;
    const len = ub - ua;
    b.box(...P(um, dk - 1.1, BRIDGE.at), len, 1.1, BRIDGE.w, STEEL, { bottom: true, top: 0xa9a59b });
    if (!far) {
      for (const sw of [-1, 1]) b.box(...P(um, dk, BRIDGE.at + sw * (bw - 0.1)), len, BRIDGE.h - 0.2, 0.2, BRIDGE_GLASS, { top: false });
    }
    b.box(...P(um, dk + BRIDGE.h - 0.2, BRIDGE.at), len + 0.4, 0.35, BRIDGE.w + 0.6, WHITE, { bottom: true });
    // pavilion: glazed box from the street to above the bridge, timber roof
    const pc = uo + (s * PAVILION.d) / 2;
    const g = ctx.heightAt(...at(fr, pc, BRIDGE.at));
    const top = dk + BRIDGE.h + 0.6;
    b.box(...P(pc, g - 1.5, BRIDGE.at), PAVILION.d, top - g + 1.5, PAVILION.w, BRIDGE_GLASS, { top: false });
    b.box(...P(pc, top, BRIDGE.at), PAVILION.d + 1.2, 0.6, PAVILION.w + 1.2, TIMBER, { top: ROOF, bottom: true });
    if (!far) {
      const hu = PAVILION.d / 2;
      const hw = PAVILION.w / 2;
      const ring = [[pc - hu, -BRIDGE.at - hw], [pc + hu, -BRIDGE.at - hw], [pc + hu, -BRIDGE.at + hw], [pc - hu, -BRIDGE.at + hw]];
      b.windowRing(ring, g + 0.3, top - 0.4, BRIDGE_GLASS, { style: 'curtain', bay: 2.5, lit: 0.8, minLen: 4, seed: 11 });
      b.light(...P(pc, g + 3.2, BRIDGE.at), STATION_GLOW, 6);
    }
  }
  b.restore();
  return [uS, uN];
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  // podium mall
  if (far) b.prism(PODIUM, foot, PODIUM_TOP - 1.2, PODIUM_C, { top: false });
  else {
    // the site rises ~11 m from the east corner to the west wall: walls per piece from under the ground there,
    // shopfronts and the upper ribbon from just above it
    groundStorey(b, ctx, PODIUM, PODIUM_TOP - 1.2, PODIUM_C, [
      { color: PODIUM_C, style: 'curtain', bay: 4, lit: 0.75, minLen: 8, fn: (gm) => [gm + 0.4, gm + 5.4, 1] },
      { color: PODIUM_C, style: 'ribbon', bay: 4, lit: 0.5, minLen: 10, seed: 3, fn: (gm) => {
        const y0 = Math.max(7.5, gm + 7.4);
        const y1 = PODIUM_TOP - 2.5;
        return y1 - y0 >= 2.5 ? [y0, y1, y1 - y0 > 5 ? 2 : 1] : null;
      } },
    ]);
  }
  b.prism(PODIUM, PODIUM_TOP - 1.2, PODIUM_TOP, WHITE, { top: ROOF });
  if (!far) {
    // roof gardens on the podium decks
    b.box(-70, PODIUM_TOP, -25, 30, 0.6, 30, GREEN, { rotY: 0.75 });
    b.box(-105, PODIUM_TOP, 0, 18, 0.6, 26, GREEN);
  }
  tower(b, ONE, PODIUM_TOP - 0.5, far, ctx);
  tower(b, TWO, foot, far, ctx);
  const py = plaza(b, ctx, foot);
  if (!far) {
    // rooftop plant and ridge skylights along the mall spine (kept inside the podium, off the roof gardens)
    for (const [x, z, w, d] of [[-95, -60, 10, 7], [-40, -55, 8, 8], [-110, 30, 7, 9]]) {
      if (insidePoly(PODIUM, x, z) && insidePoly(PODIUM, x + w / 2, z + d / 2) && insidePoly(PODIUM, x - w / 2, z - d / 2)) b.box(x, PODIUM_TOP, z, w, 2.4, d, 0xa9adaf);
    }
    for (const [x, z] of SKY_LINE) {
      const ok = [[0, 0], [6, 4], [-6, -4], [6, -4], [-6, 4]].every(([dx, dz]) => insidePoly(PODIUM, x + dx, z + dz))
        && Math.hypot(x + 70, z + 25) > 24 && Math.hypot(x + 105, z) > 18;
      if (!ok) continue;
      b.box(x, PODIUM_TOP, z, 5.6, 0.45, 9.6, ROOF);
      b.box(x, PODIUM_TOP + 0.45, z, 5, 1.8, 9, GLASS, { taper: [0.15, 1], emissive: [0.9, 0.82, 0.6] });
    }
    // names, entrances and signs
    signPanel(b, ...W_WILLINGDON, NAME, { along: 12, w: 32, h: 3, y: Math.max(10.5, groundSpan(ctx, ...W_WILLINGDON)[1] + 9.5), cap: 1.6 });
    entrance(b, ctx, ...W_WILLINGDON, { colors: SIGN, w: 14, vw: 9, out: 3, along: -18 });
    entrance(b, ctx, ...W_CORNER, { colors: SIGN, w: 18, vw: 9, out: 3, text: NAME, bandH: 1.4, cap: 0.85 });
    signPanel(b, ...W_LOUGHEED, NAME, { w: 24, h: 2.4, y: Math.max(10.5, groundSpan(ctx, ...W_LOUGHEED)[1] + 9.5), cap: 1.2 });
    signPanel(b, ...W_NORTH, 'MARKET', { along: 8, w: 12, h: 2.6, y: Math.max(9.5, groundSpan(ctx, ...W_NORTH)[1] + 8), cap: 1.7 });
    pSign(b, ctx, ...W_NORTH, -12, PODIUM_TOP - 1.2);
    pSign(b, ctx, ...W_BLVD, 6, PODIUM_TOP - 1.2);
    // parapet at the head of the grand stair: the name faces the plaza and the station
    const tTop = py + STAIR.h;
    // (a 6 m screen wall at the back of the terrace: glass doors into the mall, the name over them)
    b.box(-34, tTop - 0.1, 16.5, 26, 6, 0.6, PANEL);
    b.windowWall([-44.5, 16.8], [-23.5, 16.8], tTop + 0.1, tTop + 3.2, SIGN.glass, { style: 'curtain', cols: 10, rows: 1, lit: 0.95, night: SIGN.glow });
    addText(b, NAME, { x: -34, y: tTop + 4.5, z: 16.8, facing: 180, height: 1.3, maxWidth: 24.6, color: LETTER, glow: true });
  }
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });
  b.ao = false;
  station(b, ctx, stationFrame(ctx), foot, far);

  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

/** rebuilt when the terrain, the rail data or the road data under the pavilions arrives */
export function signature(ctx) {
  const fr = stationFrame(ctx);
  return [Math.round(footY(ctx)), fr.live ? 1 : 0, ctx.roads ? 1 : 0].join(':');
}

export function colliders(ctx) {
  const f = footY(ctx);
  const out = [...polyCollider(PODIUM, f, PODIUM_TOP), ...polyCollider(TWO.poly, f, 30)];
  const s = STAIR;
  // stair cheeks and terrace
  for (const sx of [-1, 1]) out.push(...boxCollider(s.x + sx * (s.w / 2 + 1.25), (s.zFoot + s.zTop) / 2 - 1, 2.4, s.zFoot - s.zTop + 2, f, 12));
  const [tx0, tz0, tx1, tz1] = TERRACE;
  out.push(...boxCollider((tx0 + tx1) / 2, (tz0 + tz1) / 2, tx1 - tx0, tz1 - tz0, f, 12));
  // kerb pavilions
  const fr = stationFrame(ctx);
  for (const uo of pavilionOffsets(ctx, fr)) {
    const pc = uo + (Math.sign(uo) * PAVILION.d) / 2;
    const [cx, cz] = at(fr, pc, BRIDGE.at);
    const rot = Math.atan2(-fr.rz, fr.rx);
    out.push(...boxCollider(cx, cz, PAVILION.d, PAVILION.w, f, fr.y + 6, rot));
  }
  return out;
}

export const beacon = { x: -50, y: 30, z: 0 };

/** local footprints that stand on the ground (for road-clearance probes) */
export function groundFootprints(ctx) {
  const fr = stationFrame(ctx);
  const out = { plaza: PLAZA, terrace: TERRACE, pavilions: [] };
  for (const uo of pavilionOffsets(ctx, fr)) {
    const pc = uo + (Math.sign(uo) * PAVILION.d) / 2;
    out.pavilions.push([[pc - PAVILION.d / 2, BRIDGE.at - PAVILION.w / 2], [pc + PAVILION.d / 2, BRIDGE.at + PAVILION.w / 2]].map(([u, w]) => at(fr, u, w)));
  }
  out.frame = fr;
  return out;
}
