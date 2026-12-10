// Shared builder for the cable-stayed Fraser crossings (Alex Fraser, Port Mann, Golden Ears).
// Not a landmark module itself (no `id`, not in registry.js): each bridge module calls
// cableStayed(config) and re-exports the returned { build, lod, signature, colliders, beacon }.
//
// The DECK is drawn by the roads system. This file reads the real deck from the loaded road edges
// flagged `bridge` (like kit.bridgeDeck) but, unlike bridgeDeck, it
//   * fits its own axis to the road data (several landmark bearings in the data are 5-13 deg off
//     the real roads), and
//   * keeps the full lateral extent of every carriageway / path edge and the median gap between
//     twin decks, so pylons and cable planes are placed outside (or between) the drawn slabs.
// Without road data (viewer, ?only=landmarks, far away) it falls back to a straight deck from the
// landmark data and draws a plain deck itself.
//
// Frame: the modules export `yaw = 'data'`; all geometry is placed through ctx.toLocal, so the
// fitted axis may differ from the data bearing. Station s = metres along the fitted axis from the
// projection of the landmark point; t = metres to the right of the direction of increasing s.
//
// config: {
//   name: id, names: ['alex fraser'], length (m of deck sampled), corridor (m each side),
//   fallback: { width (carriageway m), gap (median m, 0 = none), y(s) -> height above sea },
//   pylon: 'H' | 'mono' | 'twin', towers: [s, ...] or (ctx, axis) => [s, ...],
//   top (pylon top above sea), legW, legD, fan: [{ back, fwd }] per tower (reach of the outermost
//   stays, m), stays (per fan half), zone (m of pylon carrying anchors), colors, capColor,
//   lodDistance, piers: [s, ...] (side-span piers to draw under the deck, optional),
//   planes: 'edges' | 'median' (stay planes; default edges, median for mono), lamps: false (no
//   lamp standards), median: true (twin: add a median column + plane where the slabs leave a gap),
//   ownDeck: false (never draw a deck: another system owns it, e.g. SkyTrain)
// }
import { Builder, polyCollider } from '../kit.js';

const BRIDGE_FLAG = 1 << 1;
const BIN = 8; // m between deck samples
const SLAB_OUT = 2.3; // roads-system slab beyond the carriageway edge (sidewalk + barrier)
const GIRDER_W = 1.3; // edge girder carrying the stay anchors, outside the slab
const LAMP_EVERY = 48; // m between lamp standards
const AXIS_TOL = 0.94; // |cos| between a road segment and the axis to count as deck

function fitAxis(ctx, cfg) {
  const lm = ctx.landmark;
  let ax = Math.sin(lm.yaw);
  let az = -Math.cos(lm.yaw);
  const edges = ctx.roads && ctx.roads.edges;
  const names = cfg.names.map((s) => s.toLowerCase());
  const R = cfg.length / 2 + 40;
  if (!edges || !edges.size) return { ax, az, cx: lm.x, cz: lm.z, fitted: false };
  // principal direction of the named bridge edges near the landmark
  let n = 0;
  let mx = 0;
  let mz = 0;
  const pts = [];
  for (const e of edges.values()) {
    if (!(e.flags & BRIDGE_FLAG) || !e.pts) continue;
    const nm = (e.name || '').toLowerCase();
    if (!nm || !names.some((s) => nm.includes(s))) continue;
    const p = e.pts;
    for (let i = 0; i + 5 < p.length; i += 3) {
      const seg = Math.hypot(p[i + 3] - p[i], p[i + 5] - p[i + 2]);
      const k = Math.max(1, Math.ceil(seg / 4));
      for (let j = 0; j < k; j++) {
        const f = j / k;
        const x = p[i] + (p[i + 3] - p[i]) * f;
        const z = p[i + 2] + (p[i + 5] - p[i + 2]) * f;
        if (Math.hypot(x - lm.x, z - lm.z) > R) continue;
        pts.push(x, z);
        mx += x;
        mz += z;
        n++;
      }
    }
  }
  if (n < 20) return { ax, az, cx: lm.x, cz: lm.z, fitted: false };
  mx /= n;
  mz /= n;
  let sxx = 0;
  let sxz = 0;
  let szz = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i] - mx;
    const dz = pts[i + 1] - mz;
    sxx += dx * dx;
    sxz += dx * dz;
    szz += dz * dz;
  }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  let fx = Math.cos(ang);
  let fz = Math.sin(ang);
  if (fx * ax + fz * az < 0) {
    fx = -fx;
    fz = -fz;
  }
  // station 0 = projection of the landmark point on the fitted line
  const s0 = (lm.x - mx) * fx + (lm.z - mz) * fz;
  return { ax: fx, az: fz, cx: mx + fx * s0, cz: mz + fz * s0, fitted: true };
}

/**
 * Deck model: per station the outer slab edges (l, r: t of the outside of the drawn slab), the
 * median gap (g0, g1 or null) and the road height (y, local).
 */
export function deckModel(ctx, cfg) {
  const A = fitAxis(ctx, cfg);
  const L = cfg.length;
  const nb = Math.ceil(L / BIN) + 1;
  const bins = Array.from({ length: nb }, () => ({ iv: [], ys: 0, n: 0 }));
  const edges = ctx.roads && ctx.roads.edges;
  const names = cfg.names.map((s) => s.toLowerCase());
  const corridor = cfg.corridor ?? 40;
  if (A.fitted) {
    for (const e of edges.values()) {
      if (!(e.flags & BRIDGE_FLAG) || !e.pts) continue;
      const nm = (e.name || '').toLowerCase();
      if (nm && !names.some((s) => nm.includes(s))) continue;
      const p = e.pts;
      const hw = (e.width || 7) / 2 + SLAB_OUT;
      for (let i = 0; i + 5 < p.length; i += 3) {
        const dx = p[i + 3] - p[i];
        const dz = p[i + 5] - p[i + 2];
        const seg = Math.hypot(dx, dz);
        if (seg < 0.5 || Math.abs((dx * A.ax + dz * A.az) / seg) < AXIS_TOL) continue;
        const k = Math.max(1, Math.ceil(seg / (BIN / 2)));
        for (let j = 0; j <= k; j++) {
          const f = j / k;
          const x = p[i] + dx * f - A.cx;
          const z = p[i + 2] + dz * f - A.cz;
          const s = x * A.ax + z * A.az;
          const t = -x * A.az + z * A.ax;
          if (Math.abs(s) > L / 2 || Math.abs(t) > corridor) continue;
          const b = bins[Math.round((s + L / 2) / BIN)];
          b.iv.push([t - hw, t + hw]);
          b.ys += p[i + 1] + (p[i + 4] - p[i + 1]) * f;
          b.n++;
        }
      }
    }
  }
  const st = [];
  let filled = 0;
  for (let i = 0; i < nb; i++) {
    const b = bins[i];
    if (!b.n) continue;
    filled++;
    const iv = b.iv.sort((u, v) => u[0] - v[0]);
    const merged = [iv[0].slice()];
    for (const q of iv) {
      const m = merged[merged.length - 1];
      if (q[0] <= m[1] + 0.2) m[1] = Math.max(m[1], q[1]);
      else merged.push(q.slice());
    }
    const l = merged[0][0];
    const r = merged[merged.length - 1][1];
    let g = null;
    const mid = (l + r) / 2;
    for (let k = 0; k + 1 < merged.length; k++) {
      const g0 = merged[k][1];
      const g1 = merged[k + 1][0];
      if (!g || Math.abs((g0 + g1) / 2 - mid) < Math.abs((g[0] + g[1]) / 2 - mid)) g = [g0, g1];
    }
    st.push({ s: i * BIN - L / 2, l, r, g, y: b.ys / b.n - ctx.groundY });
  }
  const coverage = filled / nb;
  let source = 'roads';
  if (coverage < 0.6) {
    source = 'fallback';
    st.length = 0;
    const fb = cfg.fallback;
    const half = fb.width / 2 + SLAB_OUT;
    const gap = fb.gap || 0;
    for (let i = 0; i < nb; i++) {
      const s = i * BIN - L / 2;
      st.push({ s, l: -half - gap / 2, r: half + gap / 2, g: gap ? [-gap / 2, gap / 2] : null, y: fb.y(s) - ctx.groundY });
    }
  }
  // stations with a different gap state from their neighbours (ramps merging) keep the nearest gap
  const lm = ctx.landmark;
  const o = ctx.toLocal(A.cx, A.cz);
  const e1 = ctx.toLocal(A.cx + A.ax, A.cz + A.az);
  const fwd = [e1[0] - o[0], e1[1] - o[1]]; // local direction of +s
  const right = [-fwd[1], fwd[0]];
  const P = (s, t, y) => [o[0] + fwd[0] * s + right[0] * t, y, o[1] + fwd[1] * s + right[1] * t];
  const at = (s) => {
    let i = 0;
    while (i < st.length - 2 && st[i + 1].s < s) i++;
    const a = st[i];
    const b = st[Math.min(i + 1, st.length - 1)];
    const f = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s || 1)));
    const m = (u, v) => u + (v - u) * f;
    let g = null;
    if (a.g && b.g) g = [m(a.g[0], b.g[0]), m(a.g[1], b.g[1])];
    else g = f < 0.5 ? a.g : b.g;
    return { l: m(a.l, b.l), r: m(a.r, b.r), g, y: m(a.y, b.y) };
  };
  return {
    source, coverage, st, at, P, fwd, right, sea: -ctx.groundY, angle: Math.atan2(-fwd[0], -fwd[1]),
    sMin: st.length ? st[0].s : -L / 2, sMax: st.length ? st[st.length - 1].s : L / 2, lm,
  };
}

function ground(ctx, D, s, t) {
  const p = D.P(s, t, 0);
  return Math.max(D.sea, ctx.heightAt(p[0], p[2]));
}

/** min/max lateral extent of the deck over a station window (pylons must clear all of it) */
function extent(D, s0, s1) {
  let l = Infinity;
  let r = -Infinity;
  let g0 = -Infinity;
  let g1 = Infinity;
  let hasG = true;
  for (let s = s0; s <= s1 + 0.01; s += (s1 - s0) / 4 || 1) {
    const a = D.at(s);
    l = Math.min(l, a.l);
    r = Math.max(r, a.r);
    if (a.g) {
      g0 = Math.max(g0, a.g[0]);
      g1 = Math.min(g1, a.g[1]);
    } else hasG = false;
  }
  return { l, r, g: hasG && g1 > g0 ? [g0, g1] : null };
}

/** pylon geometry; returns the stay anchor function anchor(side, y) -> local point, plus colliders */
function pylon(b, ctx, D, cfg, sT, far) {
  const c = cfg.colors;
  const a = D.at(sT);
  const E = extent(D, sT - cfg.legD, sT + cfg.legD);
  const top = D.sea + cfg.top;
  const yd = a.y;
  const legW = cfg.legW;
  const cols = [];
  const center = (E.l + E.r) / 2;
  if (cfg.pylon === 'mono' && E.g && E.g[1] - E.g[0] > 1.6) {
    const gm = (E.g[0] + E.g[1]) / 2;
    const w = Math.min(cfg.legW, E.g[1] - E.g[0] - 0.6);
    cols.push({ t: gm, w, lean: 0 });
  } else if (cfg.pylon === 'mono') {
    // no median in the data: stand the mast beside the deck on the upstream side
    cols.push({ t: E.r + 0.6 + legW / 2, w: legW, lean: 0 });
  } else {
    const lean = cfg.pylon === 'H' ? cfg.lean ?? 3 : 0;
    cols.push({ t: E.l - 0.6 - legW / 2, w: legW, lean });
    cols.push({ t: E.r + 0.6 + legW / 2, w: legW, lean: -lean });
    // third column in the median gap between twin decks (Pitt River), only where the drawn slabs leave room
    if (cfg.median && E.g && E.g[1] - E.g[0] > 1.6) cols.push({ t: (E.g[0] + E.g[1]) / 2, w: Math.min(legW, E.g[1] - E.g[0] - 0.6), lean: 0 });
  }
  const g0 = Math.min(...cols.map((q) => ground(ctx, D, sT, q.t)));
  const footY = g0 - 6;
  const pierTop = g0 + 4;
  // concrete footing across the whole pylon
  const tl = Math.min(...cols.map((q) => q.t - q.w / 2)) - 2;
  const tr = Math.max(...cols.map((q) => q.t + q.w / 2)) + 2;
  b.save();
  const base = D.P(sT, 0, 0);
  b.translate(base[0], 0, base[2]).rotateY(D.angle);
  // inside this frame: x' = t, z' = -(s - sT)
  b.box((tl + tr) / 2, footY, 0, tr - tl, pierTop - footY, cfg.legD + 5, c.pier, { taper: [0.97, 0.9] });
  const colliders = [];
  const yLegTop = top;
  const legX = (q, y) => q.t + (q.lean * Math.max(0, y - (yd + 8))) / Math.max(1, yLegTop - yd - 8);
  for (const q of cols) {
    // straight below deck + 8 m, then leaning inward (H) so lanes keep full clearance
    const y1 = yd + 8;
    b.box(q.t, pierTop, 0, q.w, y1 - pierTop, cfg.legD, c.pylon, { top: false });
    b.beam([q.t, y1 - 0.01, 0], [legX(q, yLegTop), yLegTop, 0], q.w * 0.999, cfg.legD * 0.999, c.pylon, { up: [0, 0, 1] });
    b.box(legX(q, yLegTop), yLegTop - 0.3, 0, q.w * 1.04, 1.2, cfg.legD * 1.04, cfg.capColor, { top: c.pylonDark });
    if (cfg.pylon === 'twin' && !far) {
      // pyramid finial (stands for the eagle sculpture crowns of Golden Ears; no artwork)
      b.box(legX(q, yLegTop), yLegTop + 0.9, 0, q.w * 0.8, 3.2, cfg.legD * 0.8, cfg.capColor, { taper: 0.1 });
    }
    b.light(legX(q, yLegTop), yLegTop + (cfg.pylon === 'twin' ? 4.8 : 1.6), 0, [1, 0.1, 0.06], far ? 7 : 4.5, { kind: 'blink', period: 2.0, phase: sT > 0 ? 0.5 : 0 });
    if (!far) b.light(legX(q, yd + 10), yd + 10, cfg.legD / 2 + 1.5, [1, 0.93, 0.8], 5);
    const p0 = D.P(sT, q.t - q.w / 2, 0);
    const p1 = D.P(sT, q.t + q.w / 2, 0);
    const fw = D.fwd;
    const h = cfg.legD / 2;
    colliders.push(...polyCollider([
      [p0[0] - fw[0] * h, p0[2] - fw[1] * h], [p1[0] - fw[0] * h, p1[2] - fw[1] * h],
      [p1[0] + fw[0] * h, p1[2] + fw[1] * h], [p0[0] + fw[0] * h, p0[2] + fw[1] * h]], footY, yd + 6));
  }
  if (cfg.pylon === 'H') {
    // cross beam under the deck and the top portal beam
    const y0 = yd - 4.2;
    const l = cols[0];
    const r = cols[1];
    b.box((l.t + r.t) / 2, y0, 0, r.t - l.t, 3.0, cfg.legD * 0.8, c.pylonDark, { bottom: true });
    const yb = top - (far ? 9 : 10);
    b.box((legX(l, yb) + legX(r, yb)) / 2, yb, 0, legX(r, yb) - legX(l, yb), 4.5, cfg.legD * 0.85, c.pylonDark, { bottom: true });
    if (!far) {
      const ym = (yd + 8 + yb) / 2 + 6;
      b.box((legX(l, ym) + legX(r, ym)) / 2, ym, 0, legX(r, ym) - legX(l, ym), 2.4, cfg.legD * 0.7, c.pylonDark, { bottom: true });
    }
  } else if (cfg.pylon === 'twin') {
    // only a cross beam under the deck
    const l = cols[0];
    const r = cols[1];
    b.box((l.t + r.t) / 2, yd - 4.0, 0, r.t - l.t, 2.6, cfg.legD * 0.8, c.pylonDark, { bottom: true });
  } else {
    // mono: flared head and a widened base under the deck
    const q = cols[0];
    b.box(q.t, yd - 6, 0, q.w + 1.2, 4.5, cfg.legD + 1.5, c.pylonDark, { bottom: true, taper: [0.8, 0.85] });
  }
  b.restore();
  const anchor = (k, y) => {
    const q = cols[Math.min(k, cols.length - 1)];
    return { t: legX(q, y), off: q.w / 2 };
  };
  return { cols, anchor, top, colliders, yd };
}

function construct(ctx, cfg, far) {
  const D = deckModel(ctx, cfg);
  const c = cfg.colors;
  const b = new Builder();
  b.ao = false;
  const towers = typeof cfg.towers === 'function' ? cfg.towers(ctx, D) : cfg.towers;
  const nStay = far ? Math.max(3, Math.round(cfg.stays / 3)) : cfg.stays;
  const planes = cfg.planes ?? (cfg.pylon === 'mono' ? 'median' : 'edges');
  const stayR = far ? 0.4 : 0.26;
  const deckPt = (s, side) => {
    const a = D.at(s);
    if (planes === 'median' && a.g) return D.P(s, side < 0 ? a.g[0] + 0.45 : a.g[1] - 0.45, a.y - 0.4);
    if (planes === 'median') return D.P(s, side < 0 ? a.r + 0.5 : a.r + 0.9, a.y - 0.4);
    return D.P(s, side < 0 ? a.l - GIRDER_W / 2 : a.r + GIRDER_W / 2, a.y - 0.1);
  };

  const medianPt = (s) => {
    const a = D.at(s);
    return a.g && a.g[1] - a.g[0] > 1 ? D.P(s, (a.g[0] + a.g[1]) / 2, a.y - 0.6) : null;
  };

  for (let k = 0; k < towers.length; k++) {
    const sT = towers[k];
    const T = pylon(b, ctx, D, cfg, sT, far);
    const fan = cfg.fan[k];
    const yHi = T.top - 2.5;
    const yLo = T.top - cfg.zone;
    for (const side of T.cols.length === 3 ? [-1, 1, 0] : [-1, 1]) {
      const colIndex = side === 0 ? 2 : T.cols.length > 1 ? (side < 0 ? 0 : 1) : 0;
      for (const dir of [-1, 1]) {
        const reach = dir < 0 ? fan.back : fan.fwd;
        const d0 = cfg.firstStay ?? 14;
        for (let i = 0; i < nStay; i++) {
          const f = nStay === 1 ? 1 : i / (nStay - 1);
          const s = sT + dir * (d0 + (reach - d0) * f);
          const yA = yLo + (yHi - yLo) * f;
          const an = T.anchor(colIndex, yA);
          let tA = an.t;
          if (planes === 'median') tA = an.t + side * an.off * 0.6;
          const top = D.P(sT + dir * (cfg.legD / 2 - 0.3), tA, yA);
          const bot = side === 0 ? medianPt(s) : deckPt(s, side);
          if (!bot) continue;
          b.tube(bot, top, stayR, c.stay, { n: 3 });
        }
      }
    }
  }

  // edge girders (or the median spine) along the stayed length, lamp standards, deck lights
  const s0 = Math.min(...towers.map((s, k) => s - cfg.fan[k].back)) - 6;
  const s1 = Math.max(...towers.map((s, k) => s + cfg.fan[k].fwd)) + 6;
  const ss = [];
  for (let s = s0; s <= s1 + 0.01; s += 24) ss.push(s);
  if (!far) {
    if (planes === 'edges') {
      for (const side of [-1, 1]) {
        for (let i = 0; i + 1 < ss.length; i++) {
          const q = (s) => {
            const a = D.at(s);
            const t0 = side < 0 ? a.l - GIRDER_W - 0.05 : a.r + 0.05;
            return [D.P(s, t0, a.y - 2.6), D.P(s, t0 + GIRDER_W, a.y - 2.6), D.P(s, t0 + GIRDER_W, a.y - 0.05), D.P(s, t0, a.y - 0.05)];
          };
          const A = q(ss[i]);
          const B = q(ss[i + 1]);
          const outer = side < 0 ? 0 : 1; // index of the outer bottom corner
          const inner = 1 - outer;
          const rv = [D.right[0], 0, D.right[1]];
          const sideOut = side < 0 ? [-rv[0], 0, -rv[2]] : rv;
          // outer face, top, bottom
          const o0 = outer === 0 ? 0 : 1;
          const o3 = outer === 0 ? 3 : 2;
          b.quad(A[o0], B[o0], B[o3], A[o3], c.girder, { out: sideOut });
          b.quad(A[3], A[2], B[2], B[3], c.girderTop, { out: [0, 1, 0] });
          b.quad(A[0], A[1], B[1], B[0], c.girder, { out: [0, -1, 0] });
          const i0 = inner === 0 ? 0 : 1;
          const i3 = inner === 0 ? 3 : 2;
          b.quad(A[i0], B[i0], B[i3], A[i3], c.girder, { out: [-sideOut[0], 0, -sideOut[2]] });
        }
      }
    } else {
      for (let i = 0; i + 1 < ss.length; i++) {
        const A = D.at(ss[i]);
        const B = D.at(ss[i + 1]);
        if (!A.g || !B.g) continue;
        const pa = (a, s, t, y) => D.P(s, t, a.y + y);
        const a0 = pa(A, ss[i], A.g[0] + 0.05, -0.75);
        const a1 = pa(A, ss[i], A.g[1] - 0.05, -0.75);
        const b0 = pa(B, ss[i + 1], B.g[0] + 0.05, -0.75);
        const b1 = pa(B, ss[i + 1], B.g[1] - 0.05, -0.75);
        b.quad(a0, a1, b1, b0, c.girderTop, { out: [0, 1, 0] });
      }
    }
    // lamp standards on the outer edges, arms reaching over the shoulder high above traffic
    for (let s = s0 + 10; cfg.lamps !== false && s < s1; s += LAMP_EVERY) {
      const a = D.at(s);
      for (const side of [-1, 1]) {
        const t = side < 0 ? a.l - 0.5 : a.r + 0.5;
        const p = D.P(s, t, a.y - 0.05);
        const h = 11;
        const arm = D.P(s, t - side * 2.2, a.y + h + 0.6);
        b.cylinder(p[0], p[1], p[2], 0.16, 0.1, h + 0.6, c.lamp, { n: 4, top: false });
        b.tube([p[0], p[1] + h + 0.5, p[2]], arm, 0.08, c.lamp, { n: 3 });
        b.light(arm[0], arm[1] - 0.5, arm[2], [1.0, 0.82, 0.55], 6);
      }
    }
  } else {
    // far: a few lights along the deck
    for (let s = s0; s < s1; s += 90) {
      const a = D.at(s);
      for (const side of [-1, 1]) {
        const p = D.P(s, side < 0 ? a.l : a.r, a.y + 10);
        b.light(p[0], p[1], p[2], [1.0, 0.82, 0.55], 9);
      }
    }
  }

  // side-span piers (only where the roads system draws none: fallback) + own deck in fallback
  if (D.source === 'fallback' && cfg.ownDeck !== false) {
    const d = [];
    const step = far ? 48 : 24;
    for (let s = D.sMin; s <= D.sMax + 0.01; s += step) d.push(s);
    const drop = far ? 0.4 : 0;
    for (let i = 0; i + 1 < d.length; i++) {
      const A = D.at(d[i]);
      const B = D.at(d[i + 1]);
      const pieces = A.g && B.g ? [[A.l, A.g[0], B.l, B.g[0]], [A.g[1], A.r, B.g[1], B.r]] : [[A.l, A.r, B.l, B.r]];
      for (const [al, ar, bl, br] of pieces) {
        const t0 = D.P(d[i], al, A.y - drop);
        const t1 = D.P(d[i], ar, A.y - drop);
        const t2 = D.P(d[i + 1], br, B.y - drop);
        const t3 = D.P(d[i + 1], bl, B.y - drop);
        b.quad(t0, t1, t2, t3, c.asphalt, { out: [0, 1, 0] });
        const lo = (p) => [p[0], p[1] - 1.4, p[2]];
        b.quad(lo(t0), lo(t1), lo(t2), lo(t3), c.girder, { out: [0, -1, 0] });
        const rv = [D.right[0], 0, D.right[1]];
        b.quad(lo(t1), lo(t2), t2, t1, c.girder, { out: rv });
        b.quad(lo(t3), lo(t0), t0, t3, c.girder, { out: [-rv[0], 0, -rv[2]] });
      }
    }
    for (const sp of cfg.piers || []) {
      const a = D.at(sp);
      const g = ground(ctx, D, sp, (a.l + a.r) / 2);
      if (a.y - g < 3) continue;
      const p = D.P(sp, (a.l + a.r) / 2, 0);
      b.save().translate(p[0], 0, p[2]).rotateY(D.angle);
      b.box(0, g - 3, 0, (a.r - a.l) * 0.55, a.y - 1.4 - g + 3, 3.2, c.pier, { taper: [1.25, 1] });
      b.restore();
    }
  }
  return b.toObject(far ? cfg.name + ':far' : cfg.name);
}

export function cableStayed(cfg) {
  const sig = (ctx) => {
    const D = deckModel(ctx, cfg);
    return D.source + ':' + Math.round(D.coverage * 25);
  };
  return {
    build: (ctx) => construct(ctx, cfg, false),
    lod: { distance: cfg.lodDistance ?? 1400, far: (ctx) => construct(ctx, cfg, true) },
    signature: sig,
    colliders(ctx) {
      const D = deckModel(ctx, cfg);
      const towers = typeof cfg.towers === 'function' ? cfg.towers(ctx, D) : cfg.towers;
      const out = [];
      const scratch = new Builder();
      for (const sT of towers) out.push(...pylon(scratch, ctx, D, cfg, sT, true).colliders);
      return out;
    },
  };
}

/**
 * Pylon stations from world offsets [[dx, dz], ...] (metres east / south of the landmark point,
 * e.g. read off the reference sheet), projected on the fitted deck axis.
 */
export function stationsFromWorld(ctx, D, offsets) {
  const lm = ctx.landmark;
  const o = D.P(0, 0, 0);
  return offsets
    .map(([dx, dz]) => {
      const p = ctx.toLocal(lm.x + dx, lm.z + dz);
      return (p[0] - o[0]) * D.fwd[0] + (p[1] - o[2]) * D.fwd[1];
    })
    .sort((a, b) => a - b);
}
