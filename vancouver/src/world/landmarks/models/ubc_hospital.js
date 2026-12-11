// UBC Hospital, Wesbrook Mall: the Koerner Pavilion (1980, Thompson Berwick Pratt; the acute-care block), the
// Purdy Pavilion (north of it, known for its red panels) and the Detwiller Pavilion (east of Purdy).
// Built on the generic LiDAR outlines it replaces: Koerner = major 2_13:0:104 plus the drive-through block
// 105..108 (LiDAR min 5.5 m: it bridges the drop-off drives), Purdy = 117, Detwiller = 121.
// Heights from the LiDAR grid (DSM - DTM): Koerner main block 24-29 m with a low-roofed courtyard (7-10 m) inside
// it, its east lobe 15-21 m, the drive-through block 15-19 m; Purdy 16-24 m; Detwiller 10-20 m.
// The drop-off drives (road edges 92322 / 92323, 4.5 m) run under the drive-through block: it starts 5.8 m over the
// highest ground under it; the east lobe stands 3.4 m back from the drive centreline (off the carriageway).
// Signs: EMERGENCY in red block letters on a white panel and a blue H panel on the drive-through block, facing the
// drivers coming in from the north (bearing ~332); UBC HOSPITAL high on the Koerner block's east wall (bearing 62);
// a two-sided blue roadside sign with H and UBC / HOSPITAL at the entry drive off Wesbrook Mall (bearing 60).
// From memory / unsure: facade colours (brown brick spandrels on Koerner, red panels on Purdy as the hospital's own
// description says, tan brick Detwiller), the wording EMERGENCY (the site today runs an urgent care centre), sign
// positions, the courtyard shape.
// World axes (+x east, +z south). Origin = Koerner centroid (-27400.8, -6023.5).
import { Builder, polyCollider, boxCollider, circleCollider } from '../kit.js';
import { addText, addTextOnWall } from '../lettering.js';

export const id = 'ubc_hospital';

const OX = -27400.8;
const OZ = -6023.5;
const L = (p) => [+(p[0] - OX).toFixed(2), +(p[1] - OZ).toFixed(2)];
const Ls = (a) => a.map(L);

// Koerner main block (generic 104 without its east lobe)
const KM = Ls([[-27379.2, -6094], [-27400, -6082.9], [-27401.2, -6085.2], [-27419.2, -6075.7], [-27410.3, -6059.1], [-27462.1, -6031.6],
  [-27424.1, -5960.6], [-27372.1, -5988.3], [-27369.1, -6019.8], [-27383.2, -6046.2], [-27356.4, -6060.4], [-27359.1, -6065.4],
  [-27355.7, -6067.2], [-27361.9, -6078.7], [-27365.4, -6076.8], [-27368.4, -6082.4], [-27371.9, -6080.4]]);
// east lobe: its west side 0.4 m inside the main block, its east side 3.4 m off the drive 92323
const KE = Ls([[-27372.5, -5988.3], [-27366.3, -5977.6], [-27344.6, -5989.1], [-27349.0, -5997.5], [-27345.75, -6003.1],
  [-27359.3, -6024.5], [-27369.5, -6019.8]]);
// drive-through block over the two drop-off drives (west side 0.5 m into the lobe)
const KB = Ls([[-27346.2, -6002.9], [-27331.1, -6010.9], [-27329.6, -6018.6], [-27335.7, -6030.1], [-27342.2, -6034.1], [-27358.9, -6025.1]]);
const KB_COLS = Ls([[-27341.3, -6016.0], [-27346.4, -6024.9]]); // columns on the strip between the two drives
// courtyard inside the main block (low roof), aligned with the block's grid
const U = [-0.472, -0.882];
const V = [0.882, -0.472];
const CY = L([-27400, -6019]);
const rectUV = (c, hu, hv) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, k]) => [c[0] + U[0] * a * hu + V[0] * k * hv, c[1] + U[1] * a * hu + V[1] * k * hv]);
const COURT = rectUV(CY, 9, 8);
const COURT_ROOF = rectUV(CY, 9.4, 8.4);
// Purdy (117) and Detwiller (121)
const PURDY = Ls([[-27390.4, -5907.9], [-27389.2, -5906.6], [-27377.7, -5912.7], [-27378.2, -5914.5], [-27353, -5920.6], [-27356.6, -5935.3],
  [-27346.9, -5940.6], [-27346.2, -5941.8], [-27347.3, -5943.5], [-27350.1, -5942.6], [-27355.4, -5952.5], [-27386.2, -5935.9],
  [-27395.7, -5953.6], [-27412.7, -5944.5], [-27414.1, -5946.2], [-27415.9, -5945.9], [-27416.2, -5943.9], [-27409.7, -5931.7],
  [-27430.6, -5920.6], [-27426.9, -5913.8], [-27435.8, -5909.1], [-27431.9, -5901.9], [-27423, -5906.6], [-27420.6, -5901],
  [-27419.6, -5901.4], [-27409.4, -5890.4]]);
const DETW = Ls([[-27339.1, -5961.2], [-27336.6, -5956.7], [-27335.7, -5957.1], [-27334.7, -5955.1], [-27331.2, -5956.9], [-27329.5, -5953.8],
  [-27298.2, -5970.6], [-27288.1, -5951.8], [-27308.1, -5941.1], [-27307.2, -5939.3], [-27312.4, -5936.6], [-27311.1, -5934.2],
  [-27315.8, -5931.6], [-27308.6, -5918.2], [-27307.1, -5919], [-27306.6, -5918.1], [-27301.2, -5920.9], [-27299.5, -5917.7],
  [-27279.4, -5928.4], [-27278.6, -5926.9], [-27255.7, -5939.2], [-27256.6, -5940.7], [-27236.6, -5951.5], [-27238.3, -5954.7],
  [-27232.9, -5957.6], [-27233.4, -5958.5], [-27231.9, -5959.4], [-27239.2, -5972.8], [-27243.1, -5970.7], [-27244.4, -5973.2],
  [-27250.7, -5969.8], [-27251.6, -5971.4], [-27271.8, -5960.6], [-27279, -5973.9], [-27277.8, -5974.6], [-27280.4, -5979.4],
  [-27281.6, -5978.7], [-27281.9, -5979.4], [-27278.5, -5981.2], [-27281, -5985.9], [-27284.5, -5984.1], [-27291.9, -5997.9],
  [-27308.2, -5989.2], [-27306.6, -5986.2], [-27309.4, -5984.7], [-27308.4, -5982.8], [-27332, -5970.1], [-27332.9, -5971.9],
  [-27337.8, -5969.3], [-27336.9, -5967.5], [-27339.7, -5966], [-27337.6, -5962.1]]);
// roadside sign at the entry drive off Wesbrook Mall: parallel to drive 15115, 7.5 m from its centreline, 3.8 m off
// the brain-health building (generic 118, not part of this model)
const RS = { ...(([x, z]) => ({ x, z }))(L([-27296, -6081])), facing: 333 };
// support wall under the east side of the drive-through block (the generic strip 2_13:0:106), 3.5 m off drive 92322
const KB_WALL = Ls([[-27330.8, -6018.9], [-27335.9, -6028.5]]);

const H_MAIN = 26;
const H_LOBE = 18;
const H_B = 15.5;
const H_COURT = 8;
const H_PURDY = 20;
const H_DETW = 14;

const CONCRETE = 0xc9c2b4;
const CONC_DK = 0xa59f93;
const BRICK = 0x7b5a45;
const BRICK_SP = 0x8a6650; // brick spandrels between the window bands
const RED = 0x9a3a2e;
const TAN = 0x9a7c62;
const ROOFC = 0x8f9396;
const GLASS = 0x34404a;
const WHITE = 0xf4f3ee;
const SIGN_RED = 0xc8202a;
const BLUE = 0x1f5fae;
const RED_GLOW = [1.0, 0.18, 0.15];
const WHITE_GLOW = [0.95, 0.95, 0.92];
const LAMP = [1.0, 0.92, 0.75];

/** Douglas-Peucker on a closed ring (far LOD outlines), tolerance tol metres */
function simplify(ring, tol) {
  const dp = (pts) => {
    if (pts.length < 3) return pts;
    const a = pts[0];
    const c = pts[pts.length - 1];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1e-9;
    let k = -1;
    let dm = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((c[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (c[1] - a[1])) / l;
      if (d > dm) {
        dm = d;
        k = i;
      }
    }
    if (dm <= tol) return [a, c];
    return [...dp(pts.slice(0, k + 1)).slice(0, -1), ...dp(pts.slice(k))];
  };
  // split the ring at its two mutually farthest-apart vertices (0 and the farthest from 0)
  let f = 0;
  let fd = 0;
  ring.forEach((p, i) => {
    const d = Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]);
    if (d > fd) {
      fd = d;
      f = i;
    }
  });
  const h1 = dp(ring.slice(0, f + 1));
  const h2 = dp([...ring.slice(f), ring[0]]);
  return [...h1.slice(0, -1), ...h2.slice(0, -1)];
}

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

/** prism with a window band on every wall of at least minLen m (bands start above the highest ground) */
function block(b, ctx, poly, top, wall, spandrel, o = {}) {
  const [lo, hi] = gRange(ctx, poly);
  b.prism(poly, lo - 2.5, top, wall, { top: ROOFC });
  // parapet coping: a slab 0.3 m proud all round (top faces 0.4 m over the roof)
  if (o.detailed) {
    const y0 = hi + (o.sill ?? 1.0);
    if (top - 1.2 > y0 + 2) b.windowRing(poly, y0, top - 1.2, spandrel, { style: o.style ?? 'ribbon', bay: 3.4, minLen: o.minLen ?? 5, lit: o.lit ?? 0.5, seed: o.seed ?? 1, rows: o.rows });
  }
  return [lo, hi];
}

function construct(ctx, detailed) {
  const b = new Builder();
  // Koerner main block with the courtyard hole and the low courtyard roof
  const [kLo, kHi] = gRange(ctx, KM);
  b.prism(KM, kLo - 2.5, H_MAIN, BRICK, { top: ROOFC, holes: detailed ? [COURT] : [] });
  if (detailed) {
    b.prism(COURT_ROOF, kLo - 2.5, H_COURT, CONCRETE, { top: ROOFC });
    b.windowRing(KM, kHi + 1.2, H_MAIN - 1.4, BRICK_SP, { style: 'ribbon', bay: 3.4, minLen: 5, lit: 0.55, seed: 2, rows: 6 });
    // rooftop plant room and the courtyard-facing glazing
    const pr = rectUV(L([-27420, -6020]), 10, 7);
    b.prism(pr, H_MAIN - 0.5, H_MAIN + 3.2, CONC_DK, { top: ROOFC });
    // courtyard walls look INTO the hole: windowWall with the ends swapped against windowRing's outward rule
    const ccw = COURT[0][0] * COURT[1][1] - COURT[1][0] * COURT[0][1] + COURT[1][0] * COURT[2][1] - COURT[2][0] * COURT[1][1] + COURT[2][0] * COURT[3][1] - COURT[3][0] * COURT[2][1] + COURT[3][0] * COURT[0][1] - COURT[0][0] * COURT[3][1] < 0;
    for (let i = 0; i < 4; i++) {
      const p = COURT[i];
      const q = COURT[(i + 1) % 4];
      b.windowWall(ccw ? q : p, ccw ? p : q, H_COURT + 0.8, H_MAIN - 1.4, BRICK_SP, { style: 'ribbon', cols: 5, rows: 4, lit: 0.5, seed: 9 + i });
    }
  }
  // east lobe
  block(b, ctx, KE, H_LOBE, BRICK, BRICK_SP, { detailed, seed: 4, rows: 4 });
  // drive-through block (no walls down to the drives)
  const [bLo, bHi] = gRange(ctx, KB);
  const by0 = Math.max(bHi, ...KB.map((p) => ctx.heightAt(p[0], p[1]))) + 5.8;
  b.prism(KB, by0, H_B, CONCRETE, { top: ROOFC, bottom: CONC_DK });
  if (detailed) {
    b.windowRing(KB, by0 + 3.2, H_B - 1.0, BRICK_SP, { style: 'ribbon', bay: 3.4, minLen: 6, lit: 0.6, seed: 6, rows: 2 });
    {
      const [p, q] = KB_WALL;
      const gw = Math.min(ctx.heightAt(p[0], p[1]), ctx.heightAt(q[0], q[1]));
      b.box((p[0] + q[0]) / 2, gw - 0.6, (p[1] + q[1]) / 2, 1.2, by0 - gw + 0.8, Math.hypot(q[0] - p[0], q[1] - p[1]), CONC_DK, { rotY: Math.atan2(q[0] - p[0], q[1] - p[1]) });
    }
    for (const c of KB_COLS) b.cylinder(c[0], ctx.heightAt(c[0], c[1]) - 0.5, c[1], 0.45, 0.45, by0 - ctx.heightAt(c[0], c[1]) + 0.6, CONC_DK, { n: 8, top: false });
    erSigns(b, by0);
    for (const c of KB_COLS) b.light(c[0], by0 - 0.4, c[1], LAMP, 5);
  }
  void bLo;
  // Purdy and Detwiller
  block(b, ctx, detailed ? PURDY : simplify(PURDY, 3), H_PURDY, CONCRETE, RED, { detailed, seed: 12, rows: 5, minLen: 6 });
  block(b, ctx, detailed ? DETW : simplify(DETW, 3), H_DETW, TAN, TAN, { detailed, seed: 21, rows: 3, minLen: 8, style: 'punched', lit: 0.4 });
  if (detailed) {
    // UBC HOSPITAL high on the main block's east wall (seen from outside: a = south end, c = north end)
    addTextOnWall(b, 'UBC HOSPITAL', L([-27369.1, -6019.8]), L([-27383.2, -6046.2]), { y: H_MAIN - 4.2, height: 1.9, color: WHITE, glow: WHITE_GLOW, depth: 0.12, proud: 0.12 });
    roadSign(b, ctx);
  }
  b.bakeAO({ ground: kHi - 3, height: 8, base: 0.72 });
  return b.toObject(detailed ? id : id + ':far');
}

/** EMERGENCY panel and blue H on the north face of the drive-through block */
function erSigns(b, by0) {
  const a = L([-27342.2, -6034.1]); // east end (left, seen from the north)
  const c = L([-27358.9, -6025.1]);
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const t = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
  const n = [-t[1], t[0]]; // outward = north
  const facing = (Math.atan2(n[0], -n[1]) * 180) / Math.PI;
  const rot = Math.atan2(-n[1], n[0]);
  const at = (s, off) => [a[0] + t[0] * s + n[0] * off, a[1] + t[1] * s + n[1] * off];
  // white panel, front 0.3 m off the wall
  const pm = at(len * 0.42, 0.3);
  b.ao = false;
  b.box(pm[0] - n[0] * 0.1, by0 + 0.9, pm[1] - n[1] * 0.1, 0.2, 1.9, 10.4, WHITE, { rotY: rot, emissive: [0.35, 0.35, 0.33] });
  addText(b, 'EMERGENCY', { x: pm[0], y: by0 + 1.85, z: pm[1], facing, height: 1.15, color: SIGN_RED, glow: RED_GLOW, maxWidth: 9.6 });
  // blue H panel to the right
  const hm = at(len * 0.42 + 7.4, 0.3);
  b.box(hm[0] - n[0] * 0.1, by0 + 0.6, hm[1] - n[1] * 0.1, 0.2, 2.5, 2.5, BLUE, { rotY: rot, emissive: [0.05, 0.12, 0.3] });
  b.ao = true;
  addText(b, 'H', { x: hm[0], y: by0 + 1.85, z: hm[1], facing, height: 1.7, color: WHITE, glow: WHITE_GLOW });
}

/** two-sided blue roadside sign: H on the left, UBC / HOSPITAL on the right */
function roadSign(b, ctx) {
  const a = (RS.facing * Math.PI) / 180;
  const f = [Math.sin(a), -Math.cos(a)];
  const along = [-f[1], f[0]]; // reader's right for the front face
  const g = Math.min(ctx.heightAt(RS.x, RS.z), ctx.heightAt(RS.x + along[0] * 3.5, RS.z + along[1] * 3.5), ctx.heightAt(RS.x - along[0] * 3.5, RS.z - along[1] * 3.5));
  const rot = Math.atan2(-f[1], f[0]) + Math.PI / 2;
  const W = 7.4;
  const T = 0.4;
  b.box(RS.x, g - 1.6, RS.z, W + 0.5, 2.2, T + 0.4, CONCRETE, { rotY: rot });
  b.ao = false;
  b.box(RS.x, g + 0.5, RS.z, W, 2.6, T, BLUE, { rotY: rot });
  b.ao = true;
  for (const s of [1, -1]) {
    const face = RS.facing + (s > 0 ? 0 : 180);
    const r = [-along[0] * s, -along[1] * s]; // reader's right on this face
    const px = RS.x + f[0] * s * (T / 2);
    const pz = RS.z + f[1] * s * (T / 2);
    addText(b, 'H', { x: px - r[0] * 2.65, y: g + 1.8, z: pz - r[1] * 2.65, facing: face, height: 1.6, color: WHITE, glow: WHITE_GLOW });
    addText(b, 'UBC\nHOSPITAL', { x: px + r[0] * 0.8, y: g + 1.8, z: pz + r[1] * 0.8, facing: face, height: 0.62, color: WHITE, glow: WHITE_GLOW, maxWidth: 4.6 });
  }
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const out = [];
  for (const p of [KM, KE, PURDY, DETW]) {
    const [lo] = gRange(ctx, p);
    out.push(...polyCollider(p, lo - 2.5, lo + 6));
  }
  for (const c of KB_COLS) out.push(...circleCollider(c[0], c[1], 0.5, -3, 5, 6));
  {
    const [p, q] = KB_WALL;
    out.push(...boxCollider((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 1.2, Math.hypot(q[0] - p[0], q[1] - p[1]), -3, 5, Math.atan2(q[0] - p[0], q[1] - p[1])));
  }
  const a = (RS.facing * Math.PI) / 180;
  out.push(...boxCollider(RS.x, RS.z, 8.0, 0.9, -2, 3.2, Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI / 2));
  return out;
}

export function signature(ctx) {
  return String(Math.round(gRange(ctx, KM)[0]));
}

export const beacon = { x: 20, y: 34, z: 0 };
