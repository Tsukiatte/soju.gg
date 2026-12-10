// Parametric low-poly car body generator (pure: no three.js, no DOM).
//
//   buildCarMesh(spec, lod) -> {
//     body:   mesh data (see MeshBuilder.finish) - at lod 1 the wheels are merged into it
//     wheelF, wheelR: wheel mesh data (lod 0 only; wheelR === wheelF when the sizes match)
//     wheelPos: [[x,y,z] x4]  FL, FR, RL, RR centres       staticWheels: [{pos, side}] (merged extra axles)
//     lamps: { head:[[x,y,z],..], tail:[..] }  lamp centres for glow sprites / beams
//     rim: { style, color }    info: { length, width, height, zOff }
//   }
//
// The body is a loft along the car: every station has the same ring of points (floor, wheel
// well, rocker / arch lip, waist, shoulder, top edge, top). Wheel arches are cut by raising the
// lower edge of the ring along a circle around each axle, which also creates the wheel wells.
// The greenhouse is a second loft sitting on the belt line; glass panes are inset polygons
// lifted 8 mm off its faces; lamps, grilles and plates are decals projected onto the shell.
// The shape parameters (spec.body) are documented in docs/contracts/cars.md.
import { MeshBuilder, mat } from './_mesh.js';
import { buildWheel, addWheelLod1 } from './_wheel.js';

const PANE_LIFT = 0.011;

const PAINT = { c: [1, 1, 1], p: 1, r: 1, l: 0, m: 0, g: 1 };
const PAINT2 = { c: [1, 1, 1], p: 2, r: 1, l: 0, m: 0, g: 1 };
const MATS = {
  paint: PAINT,
  paint2: PAINT2,
  glass: mat(0x0a0f14, { r: 0.95, m: 0, g: 2 }),
  trim: mat(0x121315, { r: 0.08, m: 0.85, g: 3 }),
  under: mat(0x060607, { r: 0, m: 1, g: 4 }),
  chrome: mat(0xb9bec4, { r: 0.8, m: 0, g: 5 }),
  liner: mat(0x1d1e20, { r: 0.02, m: 1, g: 6 }),
  soft: mat(0x141416, { r: 0.02, m: 1, g: 1 }),
  black: mat(0x0b0c0e, { r: 0.6, m: 0, g: 1 }),
  white: mat(0xe8eaec, { r: 0.25, m: 0.2, g: 1 }),
  grey: mat(0x8d9399, { r: 0.2, m: 0.4, g: 7 }),
  louvre: mat(0x0d0e10, { r: 0.25, m: 0.6, g: 2 }),
  plate: mat(0xe6e8ea, { r: 0.15, m: 0.5, g: 8 }),
  plateBand: mat(0x24408e, { r: 0.15, m: 0.5, g: 8 }),
  head: mat(0xdde7ee, { r: 0.9, m: 0, l: 1, g: 9 }),
  tail: mat(0x9a1015, { r: 0.4, m: 0, l: 2, g: 9 }), // unlit tail lens reads red (not maroon) from the chase camera
  rev: mat(0xd5d9dc, { r: 0.5, m: 0, l: 3, g: 9 }),
  indR: mat(0xc9720f, { r: 0.4, m: 0, l: 5, g: 9 }),
  indL: mat(0xc9720f, { r: 0.4, m: 0, l: 4, g: 9 }),
  amber: mat(0xf2a516, { r: 0.3, m: 0.2, l: 1, g: 9 }),
  tyre: mat(0x151517, { r: 0, m: 1, g: 20, cr: 75 }),
  rimL1: mat(0x9a9fa5, { r: 0.45, m: 0.2, g: 21 }),
  seam: mat(0x040405, { r: 0, m: 1, g: 31 }),
};
const hexMats = new Map();
function M(m) {
  if (m == null) return PAINT;
  if (typeof m === 'object') return m;
  if (typeof m === 'number') {
    let x = hexMats.get(m);
    if (!x) hexMats.set(m, (x = mat(m, { r: 0.2, m: 0.4, g: 30 })));
    return x;
  }
  return MATS[m] || PAINT;
}
const swapInd = (m) => (m === MATS.indR ? MATS.indL : m);

/** Defaults for every body parameter (metres unless noted). */
export const BODY_DEFAULTS = {
  style: 'sedan',
  noseS: null, capUp: 0.45, capDown: 0.12, tailS: 0.07, tailDrop: 0.03, tailUp: 0.06,
  planNose: 0.8, planTail: 0.86, noseLen: null, tailLen: null, noseRound: 2, tailRound: 2,
  frontW: 1, midW: 1, rearW: 1,
  tuck: 0.035, waist: 0.42, shIn: 0.025, shelf: 0.07, chamfer: 0.05, crown: 0.035, crownDeck: 0.02, hoodArc: 0.025,
  frontLip: null, sill: null, rearLip: null,
  archGap: 0.055, lip: 0.065, flare: 0, archTrim: 0, archTrimOut: 0.02,
  ghW: 0.84, ghWR: 0.8, tumble: 0.15, roofCrown: 0.07, hdr: 0.93, rhdr: 0.9,
  pillarA: 0.055, pillarC: 0.1, pillarCg: 0.06, rail: 0.04, sillGlass: 0.02, bPillar: [0.5], bPillarW: 0.05,
  roof: 'paint', pillars: 'paint', rearGlass: 'glass', glassTo: 1, lower: 'paint',
  head: 'rect', tail: 'rect', grille: 'slot', mirrors: true, exhaust: 1, wing: null, parts: [],
  bed: false, bedDepth: 0.45, doors: 4, handles: true, headWrap: 0.3, tailWrap: 0.22, ao: 0.34,
  rim: 'five', rimColor: 0xb8bcc2, crease: 38,
};

/** Style presets layered between BODY_DEFAULTS and the per-car parameters. */
export const BODY_STYLES = {
  sedan: {},
  hatch: { planTail: 0.9, pillarC: 0.15, wing: { t: 'roof' } },
  wagon: { planTail: 0.9, pillarC: 0.12, bPillar: [0.36, 0.7], wing: { t: 'roof' } },
  coupe: { doors: 2, ghW: 0.8, ghWR: 0.7, tumble: 0.17, bPillar: [0.62], pillarC: 0.13, planNose: 0.76 },
  roadster: { doors: 2, ghW: 0.78, ghWR: 0.72, tumble: 0.13, bPillar: [], roof: 'soft', pillars: 'soft', pillarC: 0.3, pillarCg: 0.12, planNose: 0.72 },
  super: { doors: 2, ghW: 0.74, ghWR: 0.56, tumble: 0.2, bPillar: [], planNose: 0.66, noseRound: 1.6, crown: 0.02, hoodArc: 0.005, archGap: 0.04, tuck: 0.05, pillarC: 0.12, rearGlass: 'louvre', chamfer: 0.04, crease: 30, capUp: 0.3, capDown: 0.08, lip: 0.055 },
  suv: { archGap: 0.075, planNose: 0.86, planTail: 0.92, tumble: 0.11, ghW: 0.86, ghWR: 0.84, pillarC: 0.12, bPillar: [0.36, 0.7], wing: { t: 'roof' } },
  box: { doors: 2, headWrap: 0, tailWrap: 0, planNose: 0.95, planTail: 0.96, noseRound: 4, tailRound: 4, capUp: 0.92, tumble: 0.045, ghW: 0.9, ghWR: 0.9, crown: 0.012, hoodArc: 0, chamfer: 0.025, shelf: 0.035, shIn: 0.01, tuck: 0.01, archGap: 0.09, hdr: 0.96, rhdr: 0.96, roofCrown: 0.03, pillarC: 0.07, bPillar: [0.36, 0.7], crease: 30, keepNose: true, tailDrop: 0.01 },
  pickup: { planNose: 0.9, planTail: 0.97, noseRound: 3, tailRound: 4, capUp: 0.88, tumble: 0.09, ghW: 0.88, ghWR: 0.88, archGap: 0.1, bed: true, rhdr: 0.96, pillarC: 0.06, crown: 0.02, tuck: 0.02, keepNose: true, bPillar: [0.52], tail: 'tall', tailDrop: 0.01 },
  van: { planNose: 0.86, planTail: 0.97, tailRound: 4, tumble: 0.07, ghW: 0.92, ghWR: 0.92, rhdr: 0.95, hdr: 0.92, pillarC: 0.08, shelf: 0.03, shIn: 0.01, chamfer: 0.025, crown: 0.015, bPillar: [0.3, 0.62], tail: 'tall', tailDrop: 0.01 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function pwl(knots) {
  return (s) => {
    if (s <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) {
      if (s <= knots[i][0]) {
        const a = knots[i - 1];
        const b = knots[i];
        return a[1] + ((b[1] - a[1]) * (s - a[0])) / Math.max(1e-9, b[0] - a[0]);
      }
    }
    return knots[knots.length - 1][1];
  };
}

/** Merge defaults, style preset and per-car parameters. */
export function resolveBody(spec) {
  const b = spec.body || {};
  return { ...BODY_DEFAULTS, ...(BODY_STYLES[b.style] || {}), ...b };
}

export function buildCarMesh(spec, lod = 0) {
  const o = resolveBody(spec);
  const d = spec.dims;
  const L = o.hullL ?? d.length;
  const H = o.hullH ?? d.height;
  // the overall width includes the arch flares
  const halfW = (o.hullW ?? d.width - 2 * (o.flare + (o.archTrim ? o.archTrimOut : 0))) / 2;
  const wb = d.wheelbase;
  const foh = o.foh ?? (d.length - wb) / 2;
  const zOff = foh + wb / 2;
  const sF = foh;
  const sR = foh + wb;
  const tire = spec.tire;
  const tireR = spec.tireRear || tire;
  const cl = d.clearance;
  const Z = (s) => s - zOff;

  // ---- side profile ------------------------------------------------------------------
  const P = o.prof.map((p) => [p[0], Math.min(p[1], H)]);
  P[7][0] = L;
  if (!o.keepNose) P[1][0] = Math.max(P[1][0], o.noseS ?? clamp(0.034 * L, 0.1, 0.2));
  P[6][0] = Math.min(P[6][0], L - o.tailS - 0.04);
  for (let i = 1; i < 8; i++) P[i][0] = Math.max(P[i][0], P[i - 1][0]);
  const yFB = o.frontLip ?? cl + 0.04;
  const ySill = o.sill ?? cl + 0.015;
  const yRB = o.rearLip ?? cl + 0.1;
  const capTopF = P[0][1] + o.capUp * (P[1][1] - P[0][1]);
  const capBotF = Math.max(yFB + 0.01, P[0][1] - o.capDown);
  const hoodMid = [lerp(P[1][0], P[2][0], 0.45), lerp(P[1][1], P[2][1], 0.45) + o.hoodArc];
  const deckAt = (s) => lerp(P[6][1], P[7][1], clamp((s - P[6][0]) / Math.max(0.01, L - P[6][0]), 0, 1));
  const topY = pwl([[0, capTopF], P[1], hoodMid, P[2], P[6], [L - o.tailS, deckAt(L - o.tailS)], [L, P[7][1] - o.tailDrop]]);
  const RaF = tire.radius + o.archGap;
  const RaR = tireR.radius + o.archGap;
  const botKnots = [[0, capBotF], [P[1][0], yFB], [sF, yFB], [sF + RaF + 0.06, ySill], [sR - RaR - 0.06, ySill], [sR, yRB], [L - o.tailS, yRB], [L, yRB + o.tailUp]];
  for (let i = 1; i < botKnots.length; i++) botKnots[i][0] = Math.max(botKnots[i][0], botKnots[i - 1][0]);
  const botY = pwl(botKnots);

  const arches = [{ s: sF, R: RaF, y: tire.radius }];
  if (!o.hideRearWheels) arches.push({ s: sR, R: RaR, y: tireR.radius });
  for (const a of o.extraAxles || []) if (a.arch) arches.push({ s: a.s, R: (a.radius ?? tireR.radius) + o.archGap, y: a.radius ?? tireR.radius });
  const archY = (s) => {
    let y = -1;
    for (const a of arches) {
      const dd = s - a.s;
      if (Math.abs(dd) <= a.R) y = Math.max(y, a.y + Math.sqrt(Math.max(0, a.R * a.R - dd * dd)));
    }
    return y;
  };

  // ---- plan view -----------------------------------------------------------------------
  const noseLen = o.noseLen ?? clamp(foh - 0.15, 0.2, 0.6);
  const tailLen = o.tailLen ?? clamp(L - sR - 0.15, 0.2, 0.5);
  const wNorm = halfW / Math.max(o.frontW, o.midW, o.rearW);
  const planMid = [[noseLen, o.frontW], [sF, o.frontW], [(sF + sR) / 2, o.midW], [sR, o.rearW], [L - tailLen, o.rearW]];
  for (let i = 1; i < planMid.length; i++) planMid[i][0] = Math.max(planMid[i][0], planMid[i - 1][0] + 1e-4);
  const planW = (s) => {
    if (s < noseLen) return wNorm * o.frontW * lerp(o.planNose, 1, 1 - Math.pow(1 - s / noseLen, o.noseRound));
    if (s > L - tailLen) return wNorm * o.rearW * lerp(o.planTail, 1, 1 - Math.pow(1 - (L - s) / tailLen, o.tailRound));
    for (let i = 1; i < planMid.length; i++) {
      if (s <= planMid[i][0]) {
        const t = (s - planMid[i - 1][0]) / (planMid[i][0] - planMid[i - 1][0]);
        return wNorm * lerp(planMid[i - 1][1], planMid[i][1], t * t * (3 - 2 * t));
      }
    }
    return wNorm * o.rearW;
  };
  const wellF = tire.width / 2 + 0.045;
  const wellR = tireR.width / 2 + 0.045;
  const wellX = (s) => lerp(d.trackF / 2 - wellF, d.trackR / 2 - wellR, clamp((s - sF) / (sR - sF), 0, 1));

  // ---- cross-section -------------------------------------------------------------------
  const bedS0 = P[6][0] + 0.04;
  const bedS1 = L - 0.09;
  const sect = (s) => {
    const xm = planW(s);
    const yBot0 = botY(s);
    const aY = archY(s);
    const inArch = aY > yBot0 + 1e-4;
    const yLow = inArch ? aY : yBot0;
    const yT = topY(s);
    const hs = clamp((yT - yLow) / 0.45, 0.3, 1);
    const crown = s < P[2][0] - 1e-4 ? o.crown : s <= P[6][0] + 1e-4 ? 0 : o.crownDeck;
    let yE = yT - crown * hs;
    let ySh = yE - o.chamfer * hs;
    if (inArch && ySh < yLow + o.lip) {
      const up = yLow + o.lip - ySh; // fender peak over the wheel
      ySh += up;
      yE += up;
    }
    if (ySh < yLow + 0.03) ySh = yLow + 0.03;
    if (yE < ySh + 0.005) yE = ySh + 0.005;
    const yW = yLow + (ySh - yLow) * (inArch ? 0.5 : o.waist);
    const xSh = xm - o.shIn;
    const xE = Math.max(0.05, xSh - o.shelf * hs);
    return { s, xm, yBot0, inArch, yLow, yT, yE, ySh, yW, xSh, xE, xLip: inArch ? xm + o.flare : xm - o.tuck, xIn: clamp(wellX(s), 0.12, xm - 0.1) };
  };
  const ring = (st) => {
    const c = sect(st.s);
    const z = Z(st.s);
    if (lod) {
      return [[0, c.yLow, z], [c.xLip, c.yLow, z], [c.xSh, c.ySh, z], [c.xE, c.yE, z], [0, Math.max(c.yT, c.yLow + 0.03), z]];
    }
    const pts = [[0, c.yBot0, z], [c.xIn, c.yBot0, z], [c.xIn, c.yLow, z], [c.xLip, c.yLow, z], [c.xm, c.yW, z], [c.xSh, c.ySh, z], [c.xE, c.yE, z]];
    if (st.bed) {
      const yBed = c.yE - o.bedDepth;
      pts.push([c.xE - 0.07, c.yE, z], [c.xE - 0.07, yBed, z], [0, yBed, z]);
    } else {
      pts.push([c.xE * 0.66, lerp(c.yE, c.yT, 0.62), z], [c.xE * 0.33, lerp(c.yE, c.yT, 0.93), z], [0, c.yT, z]);
    }
    return pts;
  };

  // ---- stations --------------------------------------------------------------------------
  const nArch = lod ? 3 : 8;
  const eps = lod ? 0.02 : 0.012;
  const sv = [];
  const add = (s) => {
    if (!(s >= 0 && s <= L)) return;
    for (const t of sv) if (Math.abs(t - s) < 0.006) return;
    sv.push(s);
  };
  add(0);
  add(L);
  for (const a of arches) {
    add(a.s - a.R - eps);
    add(a.s + a.R + eps);
    for (let k = 0; k <= nArch; k++) add(a.s - a.R * Math.cos((Math.PI * k) / nArch));
  }
  add(P[1][0]);
  add(P[2][0]);
  add(P[6][0]);
  add(L - o.tailS);
  if (o.bed) {
    add(bedS0);
    add(bedS1);
  }
  if (!lod) {
    add(hoodMid[0]);
    add(noseLen);
    add(L - tailLen);
    add(lerp(sF + RaF, sR - RaR, 0.33));
    add(lerp(sF + RaF, sR - RaR, 0.67));
  }
  sv.sort((a, b) => a - b);
  const stations = [];
  for (const s of sv) {
    const bed = o.bed && !lod && s > bedS0 - 1e-6 && s < bedS1 + 1e-6;
    if (bed && Math.abs(s - bedS0) < 1e-6) stations.push({ s, bed: false });
    stations.push({ s, bed });
    if (bed && Math.abs(s - bedS1) < 1e-6) stations.push({ s, bed: false });
  }

  // ---- hull ------------------------------------------------------------------------------
  const mb = new MeshBuilder();
  const lower = M(o.lower);
  const segMats = lod
    ? [MATS.under, lower, PAINT, PAINT]
    : [MATS.under, MATS.under, MATS.under, lower, PAINT, PAINT, PAINT, PAINT, PAINT];
  const rings = stations.map(ring);
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    const bed = stations[i].bed && stations[i + 1].bed;
    for (let j = 0; j < A.length - 1; j++) {
      const m = bed && j === 8 ? MATS.liner : segMats[j];
      mb.quad(A[j], A[j + 1], B[j + 1], B[j], m);
    }
  }
  const capStart = lod ? 1 : 3;
  for (const [r, dir] of [[rings[0], 1], [rings[rings.length - 1], -1]]) {
    const z = r[0][2];
    const poly = [[0, r[capStart][1], z], ...r.slice(capStart)];
    mb.fan(poly, PAINT, [halfW * 0.4, (poly[0][1] + poly[poly.length - 1][1]) / 2, z + dir]);
  }

  // ---- greenhouse --------------------------------------------------------------------------
  const hdr = [lerp(P[2][0], P[3][0], o.hdr), lerp(P[2][1], P[3][1], o.hdr)];
  const rhdr = [lerp(P[6][0], P[5][0], o.rhdr), lerp(P[6][1], P[5][1], o.rhdr)];
  if (rhdr[0] < hdr[0] + 0.1) rhdr[0] = hdr[0] + 0.1;
  const span = rhdr[0] - hdr[0];
  const peakS = span > 0.3 ? clamp(o.peak ?? P[4][0], hdr[0] + 0.15 * span, rhdr[0] - 0.15 * span) : null;
  const gEnd = Math.max(P[6][0], rhdr[0] + 0.02);
  // roof line: straight windscreen, a parabolic arc over the cabin, straight rear glass
  const roofY = (s) => {
    if (s <= hdr[0]) return lerp(P[2][1], hdr[1], (s - P[2][0]) / Math.max(1e-6, hdr[0] - P[2][0]));
    if (s >= rhdr[0]) return lerp(rhdr[1], P[6][1], (s - rhdr[0]) / Math.max(1e-6, gEnd - rhdr[0]));
    if (peakS == null) return lerp(hdr[1], rhdr[1], (s - hdr[0]) / span);
    const u = s <= peakS ? (peakS - s) / (peakS - hdr[0]) : (s - peakS) / (rhdr[0] - peakS);
    return H - (H - (s <= peakS ? hdr[1] : rhdr[1])) * u * u;
  };
  const gS = [P[2][0], hdr[0], rhdr[0], gEnd].map((s) => ({ s, pillar: false }));
  if (peakS != null) {
    gS.push({ s: peakS, pillar: false });
    if (!lod) {
      if (peakS - hdr[0] > 0.3) gS.push({ s: (hdr[0] + peakS) / 2, pillar: false });
      if (rhdr[0] - peakS > 0.3) gS.push({ s: (peakS + rhdr[0]) / 2, pillar: false });
    }
  }
  for (const f of o.bPillar || []) {
    const s = lerp(hdr[0], rhdr[0], f);
    const near = gS.find((g) => Math.abs(g.s - s) <= 0.09 && g.s > hdr[0] + 1e-6 && g.s < rhdr[0] - 1e-6);
    if (near) near.pillar = true;
    else gS.push({ s, pillar: true });
  }
  gS.sort((a, b) => a.s - b.s);
  const g0 = gS[0].s;
  const g3 = gS[gS.length - 1].s;
  const ghH = Math.max(0.15, H - lerp(P[2][1], P[6][1], 0.5));
  const gh = gS.map((g, i) => {
    const t = (g.s - g0) / (g3 - g0);
    const yb = topY(g.s);
    const end = i === 0 || i === gS.length - 1;
    const flat = i === 1 || i === gS.length - 2; // keep the windscreen and rear glass faces planar
    const yc = end ? yb : Math.max(yb + 0.02, roofY(g.s));
    const ye = yb + (yc - yb) * (1 - (flat ? 0 : o.roofCrown));
    const xb = Math.min(lerp(o.ghW, o.ghWR, t) * halfW, sect(g.s).xE - 0.004);
    const xr = end ? xb : xb - o.tumble * clamp((ye - yb) / ghH, 0, 1);
    const z = Z(g.s);
    return { b: [xb, yb, z], t: [xr, ye, z], c: [0, yc, z], pillar: g.pillar, f: t };
  });
  const pillarMat = M(o.pillars);
  const roofMat = M(o.roof);
  for (let i = 0; i < gh.length - 1; i++) {
    const a = gh[i];
    const b = gh[i + 1];
    mb.quad(a.b, a.t, b.t, b.b, pillarMat);
    mb.quad(a.t, a.c, b.c, b.t, i === 0 || i === gh.length - 2 ? pillarMat : roofMat);
  }
  for (const p of o.parts) if (p.solid && !(lod && p.lod0)) addPart(p);
  mb.mirrorX(0);
  mb.solidEnd = mb.triCount;

  // ---- glass ---------------------------------------------------------------------------------
  let from = mb.triCount;
  const last = gh.length - 2;
  mb.inset([gh[0].t, gh[0].c, gh[1].c, gh[1].t], [o.sillGlass + 0.01, 0, 0.035, o.pillarA], PANE_LIFT, MATS.glass);
  if (o.rearGlass !== 'none') {
    mb.inset([gh[last].t, gh[last].c, gh[last + 1].c, gh[last + 1].t], [0.035, 0, o.sillGlass + 0.01, o.pillarCg], PANE_LIFT, M(o.rearGlass));
  }
  for (let i = 0; i <= last; i++) {
    const a = gh[i];
    const b = gh[i + 1];
    if (b.f > o.glassTo + 1e-6) break;
    let top = i === 0 ? o.pillarA : i === last ? o.pillarC : o.rail;
    if (o.glassH) top = Math.max(top, Math.min(a.t[1] - a.b[1], b.t[1] - b.b[1]) - o.glassH);
    mb.inset([a.b, a.t, b.t, b.b], [a.pillar ? o.bPillarW / 2 : 0, top, b.pillar ? o.bPillarW / 2 : 0, o.sillGlass], PANE_LIFT, MATS.glass);
  }
  mb.mirrorX(from);

  // ---- details ---------------------------------------------------------------------------------
  const lamps = { head: [], tail: [] };
  const nose = sect(P[1][0]);
  const tailC = sect(L - o.tailS);
  const yS = nose.ySh;
  const yTt = tailC.ySh;
  const yCapRB = yRB + o.tailUp;
  const X = (f) => f * halfW;
  const lampRect = (view, r, m, nu = 1) => mb.decalGrid(view, [X(r[0]), r[1], X(r[2]), r[3]], nu, 1, M(m), { lift: 0.014 });
  const lampRound = (view, fx, y, rad, m, lift = 0.014) => {
    const n = lod ? 6 : 10;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([X(fx) + Math.cos((i / n) * 6.2832) * rad, y + Math.sin((i / n) * 6.2832) * rad]);
    return mb.decal(view, pts, M(m), { lift, fan: true });
  };
  const note = (list, c) => {
    if (c) list.push([c[0], c[1], c[2]], [-c[0], c[1], c[2]]);
  };

  from = mb.triCount;
  // head lamps (right side, mirrored below)
  const hb = o.headBox;
  const headY = o.headY ?? yS - 0.1;
  const HEAD = {
    rect: [0.5, yS - 0.125, 0.93, yS - 0.015],
    slim: [0.42, yS - 0.08, 0.94, yS - 0.02],
    tall: [0.58, yS - 0.17, 0.93, yS - 0.012],
    low: [0.55, P[0][1] - 0.03, 0.92, P[0][1] + 0.05],
  };
  if (o.head === 'round' || o.head === 'quad') {
    const r = o.headR ?? 0.09;
    const fx = o.headX ?? 0.66;
    if (!lod) for (const dx of o.head === 'quad' ? [0.14, -0.14] : [0]) lampRound('front', fx + dx, headY, (o.head === 'quad' ? r * 0.85 : r) + 0.022, 'chrome', 0.008);
    if (o.head === 'quad') {
      note(lamps.head, lampRound('front', fx + 0.14, headY, r * 0.85, 'head'));
      lampRound('front', fx - 0.14, headY, r * 0.85, 'head');
    } else note(lamps.head, lampRound('front', fx, headY, r, 'head'));
    lampRect('front', [0.84, headY - r - 0.07, 0.97, headY - r - 0.02], 'indR');
  } else if (o.head !== 'none') {
    const r = hb ? [hb[0], yS + hb[1], hb[2], yS + hb[3]] : HEAD[o.head] || HEAD.rect;
    const split = lerp(r[0], r[2], 0.8);
    if (!lod) mb.decalGrid('front', [X(r[0]) - 0.016, r[1] - 0.013, X(r[2]) + 0.016, r[3] + 0.013], 1, 1, MATS.trim, { lift: 0.008 });
    note(lamps.head, lampRect('front', [r[0], r[1], split, r[3]], 'head', lod ? 1 : 2));
    lampRect('front', [split, r[1], r[2], r[3]], 'indR');
  }
  if (!lod && o.headWrap > 0 && o.head !== 'round' && o.head !== 'quad' && o.head !== 'none') {
    const r = hb ? [hb[0], yS + hb[1], hb[2], yS + hb[3]] : HEAD[o.head] || HEAD.rect;
    mb.decal('right', [[Z(0.05), r[1] + 0.01], [Z(0.05 + o.headWrap), lerp(r[1], r[3], 0.6)], [Z(0.05), r[3]]], MATS.indR, { lift: 0.014, maxDepth: 0.6 });
  }
  // door shut lines and handles
  if (!lod && o.doors) {
    const pillarS = gS.filter((g) => g.pillar).map((g) => g.s);
    const sDoorF = Math.max(P[2][0] + 0.06, sF + RaF + 0.06);
    const sDoorR = sR - RaR - 0.035;
    const ends = [];
    if (o.doors >= 4 && pillarS.length) {
      ends.push(pillarS[0]);
      if (sDoorR - pillarS[0] > 0.45) ends.push(sDoorR);
    } else ends.push(o.doorEnd ?? (pillarS.length ? pillarS[pillarS.length - 1] : Math.min(sDoorR - 0.12, sDoorF + 1.25)));
    const seam = (s) => {
      const c = sect(s);
      mb.decalGrid('right', [Z(s) - 0.011, c.yLow + 0.04, Z(s) + 0.011, c.ySh - 0.012], 1, 2, MATS.seam, { lift: 0.009 });
    };
    if (ends[0] - sDoorF > 0.5) seam(sDoorF);
    for (const s of ends) {
      seam(s);
      if (o.handles) {
        const c = sect(s - 0.14);
        mb.decalGrid('right', [Z(s - 0.2), c.ySh - 0.105, Z(s - 0.075), c.ySh - 0.07], 1, 1, o.handles === true ? MATS.black : M(o.handles), { lift: 0.016 });
      }
    }
  }
  // grille and intakes
  const G = o.grille;
  const yPb = P[0][1];
  const gridM = MATS.trim;
  const gRect = (r) => mb.decalGrid('front', [X(r[0]), r[1], X(r[2]), r[3]], 1, 1, gridM, { lift: 0.01 });
  if (G === 'slot') {
    gRect([0, yS - 0.1, 0.4, yS - 0.045]);
    gRect([0, capBotF + 0.015, 0.6, capBotF + 0.13]);
  } else if (G === 'big') {
    gRect([0, capBotF + 0.01, 0.56, Math.max(capTopF - 0.02, yS - 0.14)]);
  } else if (G === 'kidney') {
    gRect([0.03, capBotF + 0.06, 0.24, yS - 0.02]);
    gRect([0.42, capBotF + 0.01, 0.88, capBotF + 0.13]);
  } else if (G === 'mouth') {
    gRect([0, capBotF + 0.01, 0.5, yPb + 0.05]);
  } else if (G === 'intakes') {
    gRect([0.3, capBotF + 0.005, 0.9, yPb + 0.04]);
    gRect([0, capBotF + 0.005, 0.22, yPb - 0.01]);
  } else if (G === 'bars') {
    gRect([0, o.grilleY0 ?? yPb + 0.1, o.grilleW ?? 0.48, o.grilleY1 ?? yS - 0.03]);
  } else if (G === 'slots7') {
    for (let k = 0; k <= 3; k++) gRect([Math.max(0, k * 0.105 - 0.034), yS - 0.36, k * 0.105 + 0.034, yS - 0.06]);
  } else if (G === 'low') {
    gRect([0, capBotF + 0.01, 0.62, capBotF + 0.1]);
  }
  // tail lamps
  const tb = o.tailBox;
  const TAIL = {
    rect: [0.52, yTt - 0.16, 0.95, yTt - 0.035],
    slim: [0.38, yTt - 0.1, 0.96, yTt - 0.035],
    bar: [0, yTt - 0.09, 0.95, yTt - 0.04],
    tall: [0.78, yTt - 0.34, 0.96, yTt - 0.03],
    low: [0.7, yCapRB + 0.02, 0.92, yCapRB + 0.12],
  };
  let tr = tb ? [tb[0], yTt + tb[1], tb[2], yTt + tb[3]] : TAIL[o.tail] || TAIL.rect;
  const noTail = o.tail === 'none';
  if (noTail) {
    // lamps come from parts
  } else if (o.tail === 'round2') {
    const y = o.tailY ?? yTt - 0.11;
    note(lamps.tail, lampRound('rear', 0.8, y, 0.07, 'tail'));
    lampRound('rear', 0.55, y, 0.07, 'tail');
    tr = [0.48, y - 0.07, 0.9, y + 0.07];
  } else if (o.tail === 'tribar') {
    for (const fx of [0.58, 0.72, 0.86]) {
      const c = lampRect('rear', [fx - 0.045, tr[1], fx + 0.045, tr[3]], 'tail');
      if (fx === 0.72) note(lamps.tail, c);
    }
  } else {
    // optional dark housing behind the lens so the lamp shape reads on red / dark paint
    if (o.tailFrame && !lod) mb.decalGrid('rear', [Math.max(0, X(tr[0]) - 0.016), tr[1] - 0.013, X(tr[2]) + 0.016, tr[3] + 0.013], 1, 1, MATS.trim, { lift: 0.008 });
    note(lamps.tail, lampRect('rear', tr, 'tail', lod ? 1 : 2));
  }
  if (!lod && o.tailWrap > 0 && o.tail !== 'low' && !noTail) {
    // wrap-around: a short trapezoid that narrows forward (reads as a lamp, not a pointed flag)
    const sw0 = Z(L - 0.045);
    const sw1 = Z(L - 0.045 - o.tailWrap);
    mb.decal('right', [[sw0, tr[1] + 0.01], [sw0, tr[3]], [sw1, tr[3] - 0.006], [sw1, lerp(tr[1], tr[3], 0.55)]], MATS.tail, { lift: 0.014, maxDepth: 0.6 });
  }
  if (!lod && !noTail) {
    const mid = lerp(tr[0], tr[2], 0.5);
    lampRect('rear', [Math.max(tr[0], 0.3), tr[1] - 0.04, mid, tr[1] - 0.008], 'rev');
    lampRect('rear', [mid, tr[1] - 0.04, tr[2], tr[1] - 0.008], 'indR');
    mb.decalGrid('rear', [0, yCapRB + 0.005, X(0.72), yCapRB + 0.09], 1, 1, MATS.trim, { lift: 0.01 });
  }
  // mirrors
  if (o.mirrors && !lod) {
    const sm = lerp(P[2][0], hdr[0], 0.3) + 0.06;
    const yb = topY(sm);
    const xb = Math.min(o.ghW * halfW, sect(sm).xE);
    mb.box(xb - 0.02, Math.min(xb + 0.17, halfW * 1.035), yb + 0.03, yb + 0.14, Z(sm), Z(sm + 0.09), M(o.mirrors === true ? 'paint' : o.mirrors), { topIn: 0.01 });
  }
  // exhaust tips
  const ex = o.exhaust;
  const exY = o.exhaustY ?? yCapRB + 0.05;
  const tip = (x) => mb.cyl([x, exY, Z(L) - 0.1], 'z', 0.042, 0.115, lod ? 5 : 7, MATS.chrome, null, MATS.under);
  const late = []; // added after mirroring (single / centre pipes)
  if (!lod && ex) {
    if (ex === 1) late.push(() => tip(X(0.55)));
    else if (ex === 2) tip(X(0.6));
    else if (ex === 4) {
      tip(X(0.52));
      tip(X(0.68));
    } else if (ex === 'c2') tip(0.07);
    else if (ex === 'c3') {
      tip(0.11);
      late.push(() => mb.cyl([0, exY, Z(L) - 0.1], 'z', 0.05, 0.115, 7, MATS.chrome, null, MATS.under));
    }
  }
  // wing / spoiler
  const wg = o.wing;
  if (wg) {
    const wm = M(wg.m ?? 'paint');
    if (wg.t === 'roof') {
      const g = gh[gh.length - 2];
      // sits on the roof edge (no gap under its sides) and tapers to a thin trailing lip
      mb.box(0, g.t[0] - 0.015, Math.min(g.c[1] - 0.035, g.t[1] - 0.004), g.c[1] + 0.012, g.c[2] - 0.03, g.c[2] + (wg.len ?? 0.16), wm, { skip: 's3', topInZ: 0.04 });
    } else if (wg.t === 'lip' || wg.t === 'duck') {
      const h = wg.h ?? (wg.t === 'duck' ? 0.07 : 0.03);
      const s1 = L - (wg.back ?? 0.03);
      const s0 = s1 - (wg.chord ?? 0.14);
      const yb = topY(s0) - 0.01;
      mb.box(0, X(wg.span ?? 0.78), yb, topY(s1) + h, Z(s0), Z(s1), wm, { topShift: wg.t === 'duck' ? 0.04 : 0, topInZ: 0.03, skip: 's3' });
    } else if (wg.t === 'wing') {
      const s1 = L - (wg.back ?? 0.05);
      const s0 = s1 - (wg.chord ?? 0.22);
      const yDeck = topY(lerp(s0, s1, 0.5));
      const y0 = yDeck + (wg.h ?? 0.22);
      const sp = X(wg.span ?? 0.86);
      mb.box(0, sp, y0, y0 + (wg.thick ?? 0.03), Z(s0), Z(s1), wm, { skip: 's3', topInZ: 0.02 });
      const px = X(wg.post ?? 0.5);
      mb.box(px - 0.012, px + 0.012, yDeck - 0.03, y0, Z(lerp(s0, s1, 0.3)), Z(lerp(s0, s1, 0.8)), M(wg.postM ?? 'trim'), { topShift: wg.swan ? -0.05 : 0 });
      if (wg.plates) mb.box(sp - 0.008, sp + 0.008, y0 - (wg.plates === true ? 0.06 : wg.plates), y0 + 0.07, Z(s0 - 0.02), Z(s1 + 0.02), wm);
    }
  }
  for (const p of o.parts) if (!p.solid && (p.mirror ?? true) && !(lod && p.lod0)) addPart(p);
  mb.mirrorX(from, swapInd);
  for (const f of late) f();
  for (const p of o.parts) if (!p.solid && p.mirror === false && !(lod && p.lod0)) addPart(p);

  // plates (generic: white plate with a blue band, no characters)
  // Anchors for carMods.js: plate corners (6 mm proud of the plate decal, viewer's BL, BR, TR, TL) and part seats.
  const anchors = { plates: {} };
  const plate = (view, y) => {
    const a = mb.decalGrid(view, [-0.152, y - 0.07, 0.152, y + 0.045], 1, 1, MATS.plate, { lift: 0.022 });
    const b = mb.decalGrid(view, [-0.152, y + 0.045, 0.152, y + 0.08], 1, 1, MATS.plateBand, { lift: 0.022 });
    if (!a || !b) return;
    const sx = view === 'rear' ? 1 : -1;
    const c = mb.project(view, 0, y + 0.005, 0.028);
    const corner = (u, v) => {
      for (const k of [0, 0.15, 0.3, 0.5]) {
        const h = mb.project(view, u * sx * 0.152 * (1 - k), y + 0.005 + v * 0.075 * (1 - k), 0.028);
        if (h && c && Math.abs(h.depth - c.depth) < 0.2) return h.p;
      }
      return null;
    };
    const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    if (pts.every(Boolean)) anchors.plates[view] = pts;
  };
  plate('rear', o.plateY ?? lerp(yCapRB, yTt, 0.42));
  if (o.frontPlate !== false) plate('front', o.frontPlateY ?? Math.max(capBotF + 0.08, yPb - 0.02));
  {
    // top of the body along the rear deck / hatch edge, the hood, the sill line and the front bumper bottom
    const up = (x, z) => mb.raycast([x, -5, z], [0, 1, 0]);
    const down = (x, z) => { const h = mb.raycast([x, 50, z], [0, -1, 0]); return h ? 50 - h.t : null; };
    const zRear = Z(L), zFront = Z(0);
    const deck = [];
    for (let s = 0.12; s <= 0.6; s += 0.04) {
      const yc = down(0, zRear - s), ys = down(halfW * 0.55, zRear - s), yr = down(halfW * 0.93, zRear - s);
      if (yc == null || ys == null) continue;
      // pickup bed: stand the wing on the bed rails instead of the bed floor
      if (yr != null && yr - Math.min(yc, ys) > 0.25) anchors.deckBed = true;
      deck.push([zRear - s, anchors.deckBed && yr != null ? yr : Math.min(yc, ys)]);
    }
    anchors.deck = deck;
    anchors.hood = [0.3, 0.45, 0.6].map((f) => { const z = Z(L * f * 0.5); return [z, down(0, z)]; }).filter((p) => p[1] != null && p[1] < H * 0.8);
    const za = Z(sF), zb = Z(sR);
    const zm = (za + zb) / 2;
    const ub = up(halfW * 0.85, zm);
    const sillY = ub ? -5 + ub.t : null;
    const side = sillY != null ? mb.project('right', zm, sillY + 0.05, 0) : null;
    const ar = (tire.radius ?? 0.32) * 1.15;
    anchors.sill = sillY != null && side && zb - za > 2 * ar ? { y: sillY, x: side.p[0], z0: za + ar, z1: zb - ar } : null;
    const fb = up(0, zFront + 0.12);
    const fy = fb ? -5 + fb.t : null;
    const fp = fy != null ? mb.project('front', 0, fy + 0.04, 0) : null;
    anchors.lip = fy != null && fp ? { y: fy, z: fp.p[2] } : null;
    anchors.rearZ = zRear;
  }

  // arch trim / flares (black lip around the wheel openings)
  if (o.archTrim && !lod) {
    from = mb.triCount;
    const trimM = M(o.archTrimM ?? 'trim');
    for (const a of arches) {
      let prev = null;
      for (let k = 0; k <= nArch; k++) {
        const th = (Math.PI * k) / nArch;
        const s = a.s - a.R * Math.cos(th);
        if (s < 0.01 || s > L - 0.01) {
          prev = null;
          continue;
        }
        const c = sect(s);
        const dz = -Math.cos(th);
        const dy = Math.sin(th);
        const z = Z(s);
        const y = a.y + a.R * dy;
        const xo = c.xLip + o.archTrimOut;
        const cur = [[xo, y, z], [xo, y + dy * o.archTrim, z + dz * o.archTrim], [c.xm - 0.01, y + dy * o.archTrim, z + dz * o.archTrim], [c.xLip - 0.02, y - dy * 0.01, z]];
        if (prev) {
          mb.quad(prev[0], prev[1], cur[1], cur[0], trimM);
          mb.quad(prev[1], prev[2], cur[2], cur[1], trimM);
          mb.quad(prev[3], prev[0], cur[0], cur[3], MATS.under);
        }
        prev = cur;
      }
    }
    mb.mirrorX(from);
  }

  // ---- wheels ------------------------------------------------------------------------------------
  const rimR = (t) => t.rimRadius ?? t.radius * 0.66;
  const wheelPos = [
    [-d.trackF / 2, tire.radius, Z(sF)], [d.trackF / 2, tire.radius, Z(sF)],
    [-d.trackR / 2, tireR.radius, Z(sR)], [d.trackR / 2, tireR.radius, Z(sR)],
  ];
  // additional axles (truck tandems, trailers): static low-poly wheels merged into the body
  const extraWheels = [];
  const staticWheels = [];
  for (const a of o.extraAxles || []) {
    const r = a.radius ?? tireR.radius;
    const tr2 = a.track ?? d.trackR;
    staticWheels.push({ pos: [-tr2 / 2, r, Z(a.s)], side: -1 }, { pos: [tr2 / 2, r, Z(a.s)], side: 1 });
  }
  const out = { wheelPos, extraWheels, staticWheels, lamps, rim: { style: o.rim, color: o.rimColor }, hideRear: !!o.hideRearWheels, info: { length: L, width: halfW * 2, height: H, zOff }, anchors };
  const wRear = { radius: tireR.radius, width: tireR.width * (o.dualRear ? 2.15 : 1), rimRadius: rimR(tireR) };
  if (lod) {
    const wFront = { radius: tire.radius, width: tire.width, rimRadius: rimR(tire) };
    wheelPos.forEach((p, i) => {
      if (i > 1 && o.hideRearWheels) return;
      const w = i < 2 ? wFront : wRear;
      const side = p[0] < 0 ? -1 : 1;
      addWheelLod1(mb, p[0] - (side * (w.width - (i < 2 ? tire.width : tireR.width))) / 2, p[1], p[2], side, w, MATS.rimL1);
    });
  } else {
    const wf = new MeshBuilder();
    buildWheel(wf, { radius: tire.radius, width: tire.width, rimRadius: rimR(tire) });
    out.wheelF = wf.finish(60);
    if (wRear.radius === tire.radius && wRear.width === tire.width) out.wheelR = out.wheelF;
    else {
      const wr = new MeshBuilder();
      buildWheel(wr, wRear);
      out.wheelR = wr.finish(60);
    }
    out.rearWheelShift = (wRear.width - tireR.width) / 2;
  }
  for (const e of staticWheels) addWheelLod1(mb, e.pos[0] - (e.side * (wRear.width - tireR.width)) / 2, e.pos[1], e.pos[2], e.side, { ...wRear, radius: e.pos[1] }, MATS.rimL1, lod ? 6 : 10);
  // baked ambient occlusion: darker towards the sills and inside the wheel wells
  const aoY0 = cl;
  const aoK = o.ao;
  out.body = mb.finish(o.crease, (x, y, z, m) => (m.l || m === MATS.glass || m === MATS.plate || m === MATS.plateBand ? 1 : 1 - aoK * (1 - clamp((y - aoY0) / 0.5, 0, 1)) ** 2));
  return out;

  // ---- custom parts ----------------------------------------------------------------------------------
  function addPart(p) {
    const m = M(p.m ?? 'trim');
    if (p.t === 'box') {
      mb.box(p.x[0], p.x[1], p.y[0], p.y[1], Z(p.s[0]), Z(p.s[1]), m, p);
    } else if (p.t === 'cyl') {
      const c = [p.c[0], p.c[1], Z(p.c[2])];
      mb.cyl(c, p.axis || 'z', p.r, p.len, lod ? Math.min(p.n || 8, 6) : p.n || 8, m, p.capA === undefined ? m : p.capA && M(p.capA), p.capB === undefined ? m : p.capB && M(p.capB), p.r2 ?? p.r);
    } else if (p.t === 'decal') {
      const cv = (q) => (p.view === 'right' ? [Z(q[0]), q[1]] : p.view === 'top' ? [q[0], Z(q[1])] : q);
      let c;
      if (p.rect) {
        const a = cv([p.rect[0], p.rect[1]]);
        const b = cv([p.rect[2], p.rect[3]]);
        c = mb.decalGrid(p.view, [a[0], a[1], b[0], b[1]], lod ? 1 : (p.grid?.[0] ?? 1), lod ? 1 : (p.grid?.[1] ?? 1), m, { lift: p.lift ?? 0.012, maxDepth: p.maxDepth });
      } else c = mb.decal(p.view, p.pts.map(cv), m, { lift: p.lift ?? 0.012, maxDepth: p.maxDepth, fan: p.fan });
      if (p.lamp) note(lamps[p.lamp], c);
    } else if (p.t === 'round') {
      const c = lampRound(p.view, p.c[0] / halfW, p.c[1], p.r, p.m ?? 'head');
      if (p.lamp) note(lamps[p.lamp], c);
    }
  }
}
