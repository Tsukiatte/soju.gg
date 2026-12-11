// Vancouver General Hospital, Fairview (West 10th - West 12th Avenue, Laurel St to the Blackmore Pavilion):
//  * Jim Pattison Pavilion South: the beige stepped tower, a stack of ~11 m bays rising in terraces to ~90 m
//    (LiDAR peak 89-90 m), on low podium blocks, with the 26 m slab wing along its north side.
//  * Jim Pattison Pavilion North: the long 25 m block between the slab wing and West 10th Avenue, with the
//    EMERGENCY entrance at the end of the service drive that comes in from 10th Avenue.
//  * Gordon and Leslie Diamond Health Care Centre (west of Laurel St): a glass block (45 m) with an upper
//    storey, a glass drum at the top and lower wings, glass with warm wood-tone spandrels.
// Built on the generic LiDAR / Overture outlines it replaces: group 21 (the tower bays tower:towers:41:9x-41:123
// and podium parts 41:92 / 93 / 94 / 95 / 101 / 104), major 6_13:0:475 (Pavilion North), group 20 (Diamond
// Centre, tower:towers:41:81-41:90). Heights: generic part heights mapped onto the LiDAR (DSM - DTM) maxima
// (the generic 100 / 90 / 82 / 74 / 66 / 58 m bays read 90 / 85 / 78 / 72 / 65 / 57 m in the LiDAR).
// The tower bays are drawn as a height field: one roof quad per bay and walls only where a bay stands higher
// than its neighbour, so no two faces share a plane.
// Signs (block letters): VANCOUVER GENERAL HOSPITAL over the main entrance canopy on the podium's south face
// (the drop-off loop off West 12th Ave); MAIN ENTRANCE on the canopy fascia; a two-sided monument sign with a
// blue H panel on the lawn by West 12th Ave; EMERGENCY (red on white) on the emergency canopy fascia facing the
// drive from 10th Ave, a blue H panel above it and a second EMERGENCY panel on the north wall facing 10th Ave.
// From memory / unsure: colours, the window pattern, which entrance is the main one, the exact emergency door
// position (the emergency department is in Pavilion North off 10th Ave; the canopy sits where the drive ends).
// Not modelled: Leon Judah Blackmore Pavilion (the X-plan block east of the tower) and the old Heather Pavilion.
// World axes (+x east, +z south). Origin = world (-18545, -5700), inside the tower.
import { Builder, polyCollider, boxCollider } from '../kit.js';
import { addText, addTextOnWall, wallFrame } from '../lettering.js';

export const id = 'vancouver_general_hospital';

// ---- tower bays [height m, outline local x/z] (generic group 21, 4-corner bays; shared corners are identical)
const CELLS = [
  [14, [[25.4, 17.9], [36.3, 18.3], [36.6, 7.1], [25.6, 6.6]]], // 113
  [65, [[15.6, -16.1], [15.3, -4.7], [25.9, -4.6], [26.3, -15.9]]], // 115
  [72, [[15.3, -4.7], [15.1, 6.2], [25.6, 6.6], [25.9, -4.6]]], // 121
  [78, [[25.4, 17.9], [25.6, 6.6], [15.1, 6.2], [14.9, 17.6]]], // 117
  [72, [[4.8, -16.2], [4.6, -5.1], [15.3, -4.7], [15.6, -16.1]]], // 114
  [78, [[4.6, -5.1], [4.3, 5.9], [15.1, 6.2], [15.3, -4.7]]], // 119
  [85, [[4.3, 5.9], [4.1, 17.3], [14.9, 17.6], [15.1, 6.2]]], // 111
  [78, [[-7.9, -5.4], [4.6, -5.1], [4.8, -16.2], [-7.9, -16.6]]], // 96
  [85, [[-7.9, 5.6], [4.3, 5.9], [4.6, -5.1], [-7.9, -5.4]]], // 100
  [90, [[-7.9, 5.6], [-8.1, 17], [4.1, 17.3], [4.3, 5.9]]], // 98
  [78, [[-8.1, 17], [-8.4, 28.4], [4, 28.7], [4.1, 17.3]]], // 97
  [72, [[-8.5, 39.5], [3.8, 39.8], [4, 28.7], [-8.4, 28.4]]], // 99
  [78, [[-19.1, 5.2], [-19.5, 16.8], [-8.1, 17], [-7.9, 5.6]]], // 103
  [72, [[-19.5, 16.8], [-19.7, 27.9], [-8.4, 28.4], [-8.1, 17]]], // 105
  [14, [[3.8, 39.8], [-8.5, 39.5], [-8.7, 49.6], [3.6, 50]]], // 109
  [65, [[-8.4, 28.4], [-19.7, 27.9], [-19.9, 39.1], [-8.5, 39.5]]], // 106
  [72, [[-30.4, 4.9], [-30.7, 16.5], [-19.5, 16.8], [-19.1, 5.2]]], // 102
  [65, [[-30.7, 16.5], [-30.9, 27.5], [-19.7, 27.9], [-19.5, 16.8]]], // 110
  [9, [[-8.5, 39.5], [-19.9, 39.1], [-20, 49.5], [-8.7, 49.6]]], // 122
  [57, [[-19.7, 27.9], [-30.9, 27.5], [-31.1, 38.7], [-19.9, 39.1]]], // 108
  [22, [[-41.2, 4.7], [-41.6, 16.3], [-30.7, 16.5], [-30.4, 4.9]]], // 107
  [14, [[-41.6, 16.3], [-41.8, 27.3], [-30.9, 27.5], [-30.7, 16.5]]], // 116
  [9, [[-30.9, 27.5], [-41.8, 27.3], [-41.8, 38.3], [-31.1, 38.7]]], // 118
  [22, [[-51.7, -6.5], [-52, 4.3], [-41.2, 4.7], [-41, -5.9]]], // 123
  [14, [[-41.6, 16.3], [-41.2, 4.7], [-52, 4.3], [-52.1, 15.8]]], // 112
  [9, [[-41.8, 27.3], [-41.6, 16.3], [-52.1, 15.8], [-52.3, 27]]], // 120
];
// ---- podium parts of the tower (generic 41:94 / 93 / 104 / 95 / 92 / 101)
const PODS = [
  [14, [[36.6, 7.1], [82.6, 8.1], [82.4, 5.2], [62.3, -15.1], [58.3, -14.6], [48.6, -6.2], [48.6, -3.2], [36.9, -3.6]]],
  [8, [[82.6, 8.1], [36.6, 7.1], [36.3, 18.3], [25.4, 17.9], [25.5, 22.8], [27.4, 22.9], [27.5, 27.7], [26.7, 29.7], [24.7, 30.1], [16.4, 29.8], [16.2, 38.5], [15.3, 39.2], [15.2, 40.3], [13.5, 40.8], [7.6, 40.8], [7.6, 44.4], [60.2, 45.4], [60.1, 31.9], [82.4, 11.4]]],
  [14, [[16.4, 29.8], [24.7, 30.1], [26.7, 29.7], [27.5, 27.7], [27.4, 22.9], [25.5, 22.8], [25.4, 17.9], [14.9, 17.6], [14.9, 22.1], [16.5, 22.2]]],
  [22, [[16.4, 29.8], [16.5, 22.2], [14.9, 22.1], [14.9, 17.6], [4.1, 17.3], [4, 28.7], [5.6, 29.9]]],
  [26, [[36.6, 7.1], [36.9, -3.6], [48.6, -3.2], [49, -26.1], [-51.3, -28.1], [-51.7, -6.5], [-41, -5.9], [-41.2, 4.7], [-7.9, 5.6], [-7.9, -16.6], [26.3, -15.9], [25.6, 6.6]]],
  [14, [[3.8, 39.8], [7.6, 40.8], [13.5, 40.8], [15.2, 40.3], [15.3, 39.2], [16.2, 38.5], [16.4, 29.8], [5.6, 29.9], [4, 28.7]]],
];
// ---- Jim Pattison Pavilion North (major 6_13:0:475). The emergency drive from 10th Ave ramps down to the east lobe's
// north face (generic outline z -55); the face is set back 5.5 m (z -49.6) so the end of the drive stays an open bay
const JPPN = [[37.6, -103.4], [-48.1, -105.1], [-49.3, -39], [-53.2, -39.1], [-53.4, -28.1], [56.8, -25.9], [56.9, -34.2],
  [61.8, -34.1], [62.1, -49.6], [46.9, -49.6], [47.1, -61], [43.8, -61.1], [44.3, -87], [41, -87.1], [41.3, -97.6], [37.5, -97.6]];
const JPPN_PLANT = [[-30, -90], [20, -89], [20, -45], [-30, -46]];
const H_JPPN = 25;
// ---- Diamond Centre (group 20) [height, y0 (stacked parts start on the 45 m roof), outline]
const DIAMOND = [
  { h: 45, poly: [[-114.6, -15.2], [-114.7, -16.5], [-136.4, -16.9], [-137.4, 21.8], [-116.9, 22.4], [-116.8, 12.7], [-105.4, 13.1], [-105.9, 32.3], [-83.5, 32.9], [-82.7, -23.8], [-105.6, -24.5], [-105.9, -14.7]], glass: true },
  { h: 49.5, y0: 45, poly: [[-104.2, -15.2], [-105.9, 32.3], [-91.2, 32.8], [-89.9, -14.7]], glass: true },
  { h: 49.5, y0: 45, poly: [[-130.4, -11.9], [-131.3, 22], [-116.9, 22.4], [-116.2, -11.6]], glass: true },
  { h: 28, poly: [[-116.8, 12.7], [-116.9, 22.4], [-118.5, 22.5], [-118.9, 39.8], [-102.8, 40.3], [-102.7, 32.5], [-105.9, 32.3], [-105.4, 13.1]] },
  { h: 30, poly: [[-83.9, 50.5], [-83.5, 32.9], [-102.7, 32.5], [-103, 50]] },
  { h: 30, poly: [[-137.9, 39.3], [-118.9, 39.8], [-118.5, 22.5], [-137.4, 21.8]] },
  { h: 24, poly: [[-105.7, -19.2], [-113.7, -19.5], [-113.6, -24], [-134.4, -24.6], [-134.7, -16.9], [-114.7, -16.5], [-114.6, -15.2], [-105.9, -14.7]] },
  { h: 20, poly: [[-82.7, -25.3], [-83, 15.5], [-79.2, 15.6], [-78.1, -25.2]] },
  { h: 5, poly: [[-116.3, 39.9], [-116.6, 47.9], [-102.9, 48.2], [-102.8, 40.3]] },
];
const DRUM = [[-109.9, -11.5], [-113.7, -10.9], [-116.2, -9.4], [-118.7, -6.7], [-119.8, -3.1], [-119.6, 0.4], [-116.6, 4.9], [-114, 6.5],
  [-110.4, 7.1], [-105.1, 5.5], [-101.7, 0.4], [-101.2, -3], [-102.2, -6.7], [-104.4, -9.6]];

// ---- entrances and signs (local metres)
// the name on the south face of the low bay 109 (faces West 12th Ave across the lawn); the drop-off loop in
// front of the podium is an elevated deck of the road network (layer 1, ~6 m over the ground), so nothing of
// this model stands over it
const NAME_BAY = 14;
const LOBBY = [14, 18]; // bays 109 and 122: south faces on the 12th Ave lawn get a glazed ground storey
const NAME_A = [-8.7, 49.6];
const NAME_C = [3.6, 50];
const NAME_CAP = 0.78;
const ER = { x0: 47.6, x1: 59.4, zWall: -49.6, depth: 13 }; // emergency canopy over the end of the drive from 10th Ave
const MON = { x: 12, z: 66, w: 11.5 }; // monument sign on the lawn north of West 12th Ave, faces south and north

const BEIGE = 0xd8cbb0;
const BEIGE_SP = 0xb9aa8c;
const PODIUM = 0xcfc4ae;
const ROOFC = 0x8d8f91;
const LIGHTC = 0xe4e0d4;
const LIGHT_SP = 0xaaa498;
const GLASS = 0x5d8a8a;
const WOOD = 0xa87a4e;
const CONC = 0xb9b3a6;
const WHITE = 0xf4f3ee;
const SIGN_RED = 0xc8202a;
const BLUE = 0x1f5fae;
const STEEL = 0x6b7075;
const RED_GLOW = [1.0, 0.18, 0.15];
const WHITE_GLOW = [0.95, 0.95, 0.92];
const LAMP = [1.0, 0.9, 0.72];

const inPoly = (p, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
};
const centroid = (poly) => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];

function gRange(ctx, poly) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const h = ctx.heightAt(p[0], p[1]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return [lo, hi];
}

/** the edges of a ring as [a, c] pairs ordered "a on the left seen from outside" (windowWall order) */
function outerEdges(poly) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    let a = poly[i];
    let c = poly[(i + 1) % poly.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const m = [(a[0] + c[0]) / 2 + nx * 0.15, (a[1] + c[1]) / 2 + nz * 0.15];
    if (inPoly(m, poly)) [a, c] = [c, a];
    out.push([a, c, len]);
  }
  return out;
}

/** window grid on one wall a -> c between y0 and y1 (skips short or low walls) */
function windows(b, a, c, len, y0, y1, col, o) {
  if (len < (o.minLen ?? 5) || y1 - y0 < 2.4) return;
  b.windowWall(a, c, y0, y1, col, { style: o.style ?? 'ribbon', cols: Math.max(1, Math.round(len / (o.bay ?? 3.2))), rows: Math.max(1, Math.round((y1 - y0) / (o.storey ?? 3.8))), lit: o.lit ?? 0.55, seed: o.seed ?? 1 });
}

/** windows on a street wall in pieces of at most 13 m, each with its sill `sill` m over the highest ground in front */
function groundWindows(b, ctx, a, c, len, y1, col, sill, o) {
  const n = Math.max(1, Math.ceil(len / 13));
  const nx = -(c[1] - a[1]) / len;
  const nz = (c[0] - a[0]) / len;
  for (let k = 0; k < n; k++) {
    const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
    const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
    let g = -Infinity;
    for (let j = 0; j <= 4; j++) g = Math.max(g, ctx.heightAt(p[0] + ((q[0] - p[0]) * j) / 4 + nx, p[1] + ((q[1] - p[1]) * j) / 4 + nz));
    windows(b, p, q, len / n, g + sill, y1, col, { ...o, minLen: Math.min(o.minLen ?? 5, len / n), seed: (o.seed ?? 1) + k });
  }
}

function bases(ctx) {
  const all = [...CELLS.map((c) => c[1]), ...PODS.map((p) => p[1])].flat();
  const [tLo, tHi] = gRange(ctx, all);
  const [nLo, nHi] = gRange(ctx, JPPN);
  const dPts = DIAMOND.flatMap((d) => d.poly);
  const [dLo, dHi] = gRange(ctx, dPts);
  // the tower complex stands on the ground at its centre; the pavilion and the Diamond Centre on their own
  return {
    tBase: ctx.heightAt(0, 10), tFoot: tLo - 3, tHi,
    nBase: ctx.heightAt(...centroid(JPPN)), nFoot: nLo - 3, nHi,
    dBase: ctx.heightAt(-110, 10), dFoot: dLo - 3, dHi,
  };
}

/** the stepped tower: one roof per bay, walls only where a bay rises above its neighbour */
function tower(b, ctx, B, detailed) {
  const key = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
  const edgeOwner = new Map();
  CELLS.forEach(([, poly], i) => {
    for (let k = 0; k < 4; k++) edgeOwner.set(key(poly[k]) + '|' + key(poly[(k + 1) % 4]), i);
  });
  CELLS.forEach(([h, poly], i) => {
    const top = B.tBase + h;
    b.quad(...poly.map((p) => [p[0], top, p[1]]), ROOFC, { out: [0, 1, 0] });
    for (let k = 0; k < 4; k++) {
      const p = poly[k];
      const q = poly[(k + 1) % 4];
      const nb = edgeOwner.get(key(q) + '|' + key(p));
      let ylo = B.tFoot;
      let winLo = null;
      if (nb != null) {
        const hn = B.tBase + CELLS[nb][0];
        if (hn >= top) continue;
        ylo = hn;
        winLo = hn + 1.2;
      }
      // outward orientation (a on the left seen from outside) and what stands in front of the wall
      let [a, c] = [p, q];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      let nx = -(c[1] - a[1]) / len;
      let nz = (c[0] - a[0]) / len;
      const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      if (inPoly([mid[0] + nx * 0.15, mid[1] + nz * 0.15], poly)) {
        [a, c] = [c, a];
        nx = -nx;
        nz = -nz;
      }
      if (nb == null) {
        const front = [mid[0] + nx * 0.6, mid[1] + nz * 0.6];
        const pod = PODS.find(([, pp]) => inPoly(front, pp));
        if (pod) {
          ylo = B.tBase + pod[0] - 0.3; // starts inside the podium block in front of it
          winLo = B.tBase + pod[0] + 1.2;
        } else {
          const g = Math.max(ctx.heightAt(a[0] + nx, a[1] + nz), ctx.heightAt(c[0] + nx, c[1] + nz), ctx.heightAt(mid[0] + nx, mid[1] + nz));
          winLo = g + 1.2;
          // the two low bays on the 12th Ave lawn: a glazed entrance storey (doors from the ground), windows above
          if (detailed && LOBBY.includes(i) && nz > 0.9) {
            b.windowWall(a, c, g + 0.15, g + 3.9, STEEL, { style: 'curtain', cols: Math.max(2, Math.round(len / 2.2)), rows: 1, lit: 0.85, seed: 7 + i });
            winLo = g + 4.6;
          }
        }
      }
      b.quad([a[0], ylo, a[1]], [c[0], ylo, c[1]], [c[0], top, c[1]], [a[0], top, a[1]], BEIGE, { out: [nx, 0, nz] });
      const named = i === NAME_BAY && nz > 0.9; // keep the lettering band clear of the window grid
      if (detailed) windows(b, a, c, len, winLo, named ? top - 2.3 - NAME_CAP * 1.45 - 0.5 : top - 1.6, BEIGE_SP, { seed: 3 + i * 4 + k, lit: 0.6 });
    }
  });
}

function podiums(b, ctx, B, detailed) {
  PODS.forEach(([h, poly], i) => {
    const top = B.tBase + h;
    b.prism(poly, B.tFoot, top, PODIUM, { top: ROOFC });
    if (!detailed) return;
    for (const [a, c, len] of outerEdges(poly)) {
      // skip walls that stand inside the taller tower bays / slab next to them
      const len1 = 1 / len;
      const nx = -(c[1] - a[1]) * len1;
      const nz = (c[0] - a[0]) * len1;
      const f = [(a[0] + c[0]) / 2 + nx * 0.6, (a[1] + c[1]) / 2 + nz * 0.6];
      const blocked = CELLS.some(([hc, pc]) => hc >= h && inPoly(f, pc)) || PODS.some(([hp, pp], j) => j !== i && hp >= h && inPoly(f, pp));
      if (blocked) continue;
      groundWindows(b, ctx, a, c, len, top - 1.2, BEIGE_SP, 1.2, { seed: 40 + i * 9, lit: 0.6, storey: 4.2 });
    }
  });
}

function pavilionNorth(b, ctx, B, detailed) {
  const top = B.nBase + H_JPPN;
  b.prism(JPPN, B.nFoot, top, LIGHTC, { top: ROOFC });
  b.prism(JPPN_PLANT, top - 0.4, top + 3.2, CONC, { top: ROOFC });
  if (!detailed) return;
  for (const [a, c, len] of outerEdges(JPPN)) {
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const f = [(a[0] + c[0]) / 2 + nx * 0.6, (a[1] + c[1]) / 2 + nz * 0.6];
    if (PODS.some(([, pp]) => inPoly(f, pp))) continue; // the south face stands against the slab wing
    groundWindows(b, ctx, a, c, len, top - 1.3, LIGHT_SP, 1.2, { seed: 70, lit: 0.55 });
  }
}

function diamond(b, ctx, B, detailed) {
  DIAMOND.forEach((d, i) => {
    const y0 = d.y0 != null ? B.dBase + d.y0 : B.dFoot;
    const top = B.dBase + d.h;
    b.prism(d.poly, y0, top, d.glass ? GLASS : CONC, { top: ROOFC });
    if (!detailed) return;
    for (const [a, c, len] of outerEdges(d.poly)) {
      const nx = -(c[1] - a[1]) / len;
      const nz = (c[0] - a[0]) / len;
      const f = [(a[0] + c[0]) / 2 + nx * 0.6, (a[1] + c[1]) / 2 + nz * 0.6];
      // walls against a neighbour part at least as tall carry no windows
      if (DIAMOND.some((o, j) => j !== i && o.y0 == null && o.h >= d.h && inPoly(f, o.poly))) continue;
      if (d.y0 == null) groundWindows(b, ctx, a, c, len, top - 0.9, d.glass ? WOOD : 0x9c9387, 1.2, { style: d.glass ? 'curtain' : 'ribbon', bay: d.glass ? 2.4 : 3.2, seed: 90 + i * 7, lit: 0.5 });
      else windows(b, a, c, len, y0 + 0.6, top - 0.9, d.glass ? WOOD : 0x9c9387, { style: d.glass ? 'curtain' : 'ribbon', bay: d.glass ? 2.4 : 3.2, seed: 90 + i * 7, lit: 0.5 });
    }
  });
  b.prism(DRUM, B.dBase + 45, B.dBase + 52, GLASS, { top: ROOFC, emissive: detailed ? [0.12, 0.2, 0.2] : undefined });
}

/** VANCOUVER GENERAL HOSPITAL in two lines high on the south face of bay 109 */
function nameSign(b, B) {
  const top = B.tBase + CELLS[NAME_BAY][0];
  addTextOnWall(b, 'VANCOUVER GENERAL\nHOSPITAL', NAME_A, NAME_C, { y: top - 1.2 - NAME_CAP * 0.72, height: NAME_CAP, color: 0x1b3f73, sideColor: 0x15315a, glow: [0.8, 0.88, 1.0], depth: 0.1, proud: 0.15, margin: 0.6 });
}

/** emergency canopy at the end of the drive from 10th Ave, EMERGENCY on its north fascia, blue H above */
function emergency(b, ctx, B) {
  let g = -Infinity;
  for (let x = ER.x0; x <= ER.x1; x += 2) for (let z = ER.zWall - ER.depth; z <= ER.zWall; z += 2) g = Math.max(g, ctx.heightAt(x, z));
  const under = g + 5.6;
  const cx = (ER.x0 + ER.x1) / 2;
  const zf = ER.zWall - ER.depth; // fascia (north) face
  b.box(cx, under, ER.zWall - ER.depth / 2 + 0.3, ER.x1 - ER.x0, 1.4, ER.depth + 0.6, WHITE, { bottom: STEEL, top: ROOFC, emissive: [0.3, 0.3, 0.28] });
  b.ao = false;
  addText(b, 'EMERGENCY', { x: cx, z: zf, y: under + 0.7, facing: 0, height: 0.95, color: SIGN_RED, glow: RED_GLOW, maxWidth: ER.x1 - ER.x0 - 1 });
  // blue H panel on the lobe wall above the canopy (wall face z = -55.1, panel front 0.3 m off it)
  const hy = under + 3.2;
  b.box(cx, hy - 1.4, ER.zWall, 2.8, 2.8, 0.6, BLUE, { emissive: [0.05, 0.12, 0.3] });
  b.ao = true;
  addText(b, 'H', { x: cx, z: ER.zWall - 0.3, y: hy - 0, facing: 0, height: 2.0, color: WHITE, glow: WHITE_GLOW });
  b.light(cx - 3, under - 0.3, ER.zWall - 4, LAMP, 4);
  b.light(cx + 3, under - 0.3, ER.zWall - 8, LAMP, 4);
  // second EMERGENCY panel on the north wall facing West 10th Ave, near the drive
  const a = JPPN[0];
  const c = JPPN[1];
  const w = wallFrame(a, c);
  const s = 9; // metres from the east end
  const px = a[0] + w.tx * s;
  const pz = a[1] + w.tz * s;
  const gy = Math.max(ctx.heightAt(px, pz - 1), ctx.heightAt(px + w.tx * 5, pz + w.tz * 5 - 1));
  const py = gy + 7.5;
  b.ao = false;
  b.save().translate(px + w.nx * 0.15, 0, pz + w.nz * 0.15).rotateY(-Math.atan2(w.tz, w.tx));
  b.box(0, py - 0.85, 0, 9.6, 1.7, 0.3, WHITE, { emissive: [0.35, 0.35, 0.33] });
  b.restore();
  addText(b, 'EMERGENCY', { x: px + w.nx * 0.3, z: pz + w.nz * 0.3, y: py, facing: w.facing, height: 1.0, color: SIGN_RED, glow: RED_GLOW, maxWidth: 9 });
  b.ao = true;
}

/** two-sided monument sign on the lawn by West 12th Ave: blue H panel and the name, both faces */
function monument(b, ctx) {
  const g = Math.min(ctx.heightAt(MON.x - MON.w / 2, MON.z), ctx.heightAt(MON.x + MON.w / 2, MON.z), ctx.heightAt(MON.x, MON.z));
  const T = 0.5;
  b.box(MON.x, g - 1.2, MON.z, MON.w + 0.6, 1.6, T + 0.3, CONC);
  b.ao = false;
  b.box(MON.x, g + 0.4, MON.z, MON.w, 2.3, T, 0x23324a);
  b.ao = true;
  for (const s of [1, -1]) {
    const face = s > 0 ? 180 : 0;
    const zf = MON.z + (s * T) / 2;
    const r = s > 0 ? 1 : -1; // reader's right is +x on the south face, -x on the north face
    b.ao = false;
    b.box(MON.x - r * (MON.w / 2 - 1.25), g + 0.65, zf + s * 0.08, 1.8, 1.8, 0.16, BLUE, { emissive: [0.05, 0.12, 0.3] });
    b.ao = true;
    addText(b, 'H', { x: MON.x - r * (MON.w / 2 - 1.25), y: g + 1.55, z: zf + s * 0.16, facing: face, height: 1.3, color: WHITE, glow: WHITE_GLOW });
    addText(b, 'VANCOUVER GENERAL\nHOSPITAL', { x: MON.x + r * 1.15, y: g + 1.55, z: zf, facing: face, height: 0.55, color: WHITE, glow: WHITE_GLOW, maxWidth: 8.2 });
  }
  b.light(MON.x, g + 3.4, MON.z + 2.5, LAMP, 2.5);
}

function construct(ctx, detailed) {
  const b = new Builder();
  const B = bases(ctx);
  if (detailed) {
    tower(b, ctx, B, true);
    podiums(b, ctx, B, true);
    pavilionNorth(b, ctx, B, true);
    diamond(b, ctx, B, true);
    nameSign(b, B);
    emergency(b, ctx, B);
    monument(b, ctx);
  } else {
    // far: the tower as a cross of two bars and the peak, the slab, the pavilion and the Diamond Centre blocks
    const t = B.tBase;
    b.box(-11, B.tFoot, 11, 64, t + 72 - B.tFoot, 11, BEIGE, { top: ROOFC });
    b.box(-2, B.tFoot, 11, 23, t + 78 - B.tFoot, 56, BEIGE, { top: ROOFC });
    b.box(-2, t + 77, 6, 12, 13, 22, BEIGE, { top: ROOFC });
    b.prism(PODS[4][1], B.tFoot, t + 26, PODIUM, { top: ROOFC });
    b.box(48, B.tFoot, 27, 68, t + 9 - B.tFoot, 36, PODIUM, { top: ROOFC });
    b.prism([[37.6, -103.4], [-48.1, -105.1], [-53.4, -28.1], [56.8, -25.9], [62.1, -49.6], [44.3, -87]], B.nFoot, B.nBase + H_JPPN, LIGHTC, { top: ROOFC });
    b.prism([[-136.4, -16.9], [-137.4, 21.8], [-83.5, 32.9], [-82.7, -23.8]], B.dFoot, B.dBase + 45, GLASS, { top: ROOFC });
    b.box(-118, B.dFoot, 33, 36, B.dBase + 30 - B.dFoot, 17, CONC, { top: ROOFC });
  }
  b.bakeAO({ ground: B.tFoot + 3, height: 10, base: 0.72 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 750,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const B = bases(ctx);
  const out = [];
  for (const [, poly] of PODS) out.push(...polyCollider(poly, B.tFoot, B.tBase + 6));
  for (const [, poly] of CELLS) out.push(...polyCollider(poly, B.tFoot, B.tBase + 6));
  out.push(...polyCollider(JPPN, B.nFoot, B.nBase + 6));
  for (const d of DIAMOND) if (d.y0 == null) out.push(...polyCollider(d.poly, B.dFoot, B.dBase + 6));
  const g = ctx.heightAt(MON.x, MON.z);
  out.push(...boxCollider(MON.x, MON.z, MON.w + 0.6, 0.9, g - 2, g + 2.8));
  return out;
}

export function signature(ctx) {
  const B = bases(ctx);
  return [B.tBase, B.nBase, B.dBase].map((v) => Math.round(v * 2)).join(',');
}

export const beacon = { x: -2, y: 100, z: 11 };
