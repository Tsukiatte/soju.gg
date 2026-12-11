// Thunderbird Stadium, UBC south campus (1967, Stadium Road). A grass field for football, rugby and soccer
// with ONE covered grandstand on the EAST side (heritage report: "a cable-suspended cantilevered roof over raked
// seating, set into the slope at the field's eastern edge"; about 3,400 covered seats; the roof hangs on cables
// from 12 concrete columns). Grass banks on the west side and the ends are terrain, not modelled.
// The stand is built on the generic LiDAR outlines it replaces (major 2_13:0:239 rake, :240 back block) and on
// the service drive along its foot (road edge 109181, cls 6, 6 m wide, sidewalks 3.5 m on the stand side):
// the stand front stands 7.4 m from that drive's centreline (drive half width 3 + sidewalk 3.5 = 6.5 m); only
// the roof (>= 14 m up) reaches over the sidewalk, never over the carriageway.
// Signs: THUNDERBIRD STADIUM in white block letters on a navy board hung from the roof fascia, facing the field
// (bearing ~240); a two-sided monument sign THUNDERBIRD / STADIUM beside Stadium Road at the stadium drive.
// Service block: a small two-level concrete block at the stand's north end on the generic 2_13:8:6 outline (that
// generic drew as a wedge on the 8.6 m slope there; review pass, outline and use assumed, windows invented).
// Goalposts: H posts on both goal lines (50 m either side of the pitch centre, along the OSM pitch axis).
// From memory / unsure: column and cable layout (columns behind the stand, cables forward to the roof edge),
// colours (blue seats, pale concrete), the sign board and monument sign positions (invented, plausible).
// World axes (+x east, +z south). Origin = pitch centre (-27362.3, -4941.2).
import { Builder, polyCollider, boxCollider } from '../kit.js';
import { addText, measureText } from '../lettering.js';

export const id = 'ubc_thunderbird_stadium';

const OX = -27362.3;
const OZ = -4941.2;
const L = (p) => [p[0] - OX, p[1] - OZ];

// service drive centreline at the foot of the stand (road edge 109181), world metres
const DRIVE = [[-27352, -5020.5], [-27347.5, -5017.1], [-27340.6, -5011], [-27336.3, -5006.9], [-27331.9, -5002.6], [-27327.9, -4998.1],
  [-27324, -4993.4], [-27319.8, -4987.9], [-27316, -4982.4], [-27314.5, -4980.1], [-27309.8, -4972.3], [-27305.6, -4964.1],
  [-27305, -4963], [-27301.3, -4954.1], [-27298, -4945.1], [-27293.4, -4931.3]].map(L);
// back edge of the generic back block (2_13:0:240 outer ring), world metres
const BACK = [[-27262.4, -4939.1], [-27263.8, -4947.9], [-27267, -4961.2], [-27271.2, -4974.3], [-27276.8, -4986.2],
  [-27286.4, -5001.6], [-27296.2, -5014], [-27310.1, -5027.7]].map(L);
const S0 = 24.5; // arc length along DRIVE where the stand starts (north end; the small building 2_13:8:6 stays)
const S1 = 93; // ... and ends (south end, clear of the loop road 109182 behind it)
const NSEG = 10;

const D0 = 7.4; // rake front, m from the drive centreline (towards the stand)
const RAKE = 16.5; // rake depth
const STEPS = 10;
const RISE_ALL = 9.0; // rake rise
const BLOCK_H = 3.2; // press / concourse block above the top row
const DB_MAX = 33.0;
const DB_MIN = 27.0;
const ROOF_F = -2.5; // roof front edge, m from the drive centreline (over the sidewalk, 2.5 m off the kerb line)
const COLS = 12;

const CONCRETE = 0xbbb6ab;
const CONCRETE_DK = 0x9c978d;
const SEAT = 0x2a5596;
const RISER = 0x8a877f;
const ROOF = 0xdadcdb;
const ROOF_UNDER = 0xa9adb0;
const NAVY = 0x1b2f5e;
const WHITE = 0xf3f1ea;
const POST = 0xf2f0e6;
const PAD = 0x203a73;
const BAND = 0x3a4148;
const FLOOD = [1.0, 0.96, 0.86];
const SIGN_GLOW = [0.9, 0.9, 0.85];

// ---- stations along the drive -----------------------------------------------------------------------------------
function drivePoint(s) {
  let acc = 0;
  for (let i = 1; i < DRIVE.length; i++) {
    const a = DRIVE[i - 1];
    const b = DRIVE[i];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + l >= s || i === DRIVE.length - 1) {
      const t = Math.min(1, Math.max(0, (s - acc) / l));
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    acc += l;
  }
  return DRIVE[DRIVE.length - 1];
}

function rayBack(p, n) {
  let best = Infinity;
  for (let i = 0; i < BACK.length - 1; i++) {
    const a = BACK[i];
    const b = BACK[i + 1];
    const e = [b[0] - a[0], b[1] - a[1]];
    const den = n[0] * e[1] - n[1] * e[0];
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * e[1] - (a[1] - p[1]) * e[0]) / den;
    const u = ((a[0] - p[0]) * n[1] - (a[1] - p[1]) * n[0]) / den;
    if (u >= 0 && u <= 1 && t > 0) best = Math.min(best, t);
  }
  return best;
}

/** frame at arc length s: centre point r, forward t, n towards the stand (left of travel), back depth db */
function frameAt(s) {
  const r = drivePoint(s);
  const a = drivePoint(s - 3);
  const c = drivePoint(s + 3);
  const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const t = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
  const n = [t[1], -t[0]];
  const hit = rayBack(r, n);
  const db = Math.min(DB_MAX, Math.max(DB_MIN, Number.isFinite(hit) ? hit - 0.8 : DB_MIN));
  return { r, t, n, db };
}

const STATIONS = [];
for (let i = 0; i <= NSEG; i++) STATIONS.push(frameAt(S0 + ((S1 - S0) * i) / NSEG));

const P = (st, d, y) => [st.r[0] + st.n[0] * d, y, st.r[1] + st.n[1] * d];

/** stand heights from the ground at the rake front (the walkway is level with the field) */
function levels(ctx) {
  let g = -Infinity;
  let lo = Infinity;
  for (const st of STATIONS) {
    for (const d of [D0 - 0.6, D0 + 4]) {
      const h = ctx.heightAt(st.r[0] + st.n[0] * d, st.r[1] + st.n[1] * d);
      g = Math.max(g, h);
      lo = Math.min(lo, h);
    }
    for (const d of [D0 + RAKE, st.db, st.db + 2]) lo = Math.min(lo, ctx.heightAt(st.r[0] + st.n[0] * d, st.r[1] + st.n[1] * d));
  }
  const yF = g + 1.3;
  const yK = yF + RISE_ALL;
  const yT = yK + BLOCK_H;
  return { yF, yK, yT, yLo: lo - 2.5, yRf: yT + 2.2 };
}

/** roof bottom height at depth d (rises gently from the back block to the front edge) */
const roofY = (lv, d, db) => lv.yT - 0.4 + ((db + 0.4 - d) / (db + 0.4 - ROOF_F)) * (lv.yRf - (lv.yT - 0.4));

function stand(b, ctx, lv, detailed) {
  const ST = detailed ? STATIONS : STATIONS.filter((_, i) => i % 2 === 0);
  const NS = ST.length - 1;
  const run = RAKE / STEPS;
  const rise = RISE_ALL / STEPS;
  const DK = D0 + RAKE;
  for (let i = 0; i < NS; i++) {
    const A = ST[i];
    const B = ST[i + 1];
    const out = [-(A.n[0] + B.n[0]) / 2, 0, -(A.n[1] + B.n[1]) / 2]; // towards the field
    const back = [-out[0], 0, -out[2]];
    // front wall of the rake (from below ground to the first row)
    b.quad(P(A, D0, lv.yLo), P(B, D0, lv.yLo), P(B, D0, lv.yF + rise), P(A, D0, lv.yF + rise), CONCRETE, { out });
    if (detailed) {
      for (let k = 0; k < STEPS; k++) {
        const d0 = D0 + k * run;
        const d1 = d0 + run;
        const y = lv.yF + (k + 1) * rise;
        b.quad(P(A, d0, y), P(B, d0, y), P(B, d1, y), P(A, d1, y), RISER, { out: [0, 1, 0] }); // concrete tread
        if (k > 0) b.quad(P(A, d0, y - rise), P(B, d0, y - rise), P(B, d0, y), P(A, d0, y), SEAT, { out }); // row of seats (seen from the field)
      }
    } else {
      b.quad(P(A, D0, lv.yF + rise), P(B, D0, lv.yF + rise), P(B, DK, lv.yK), P(A, DK, lv.yK), SEAT, { out: [out[0], 1.8, out[2]] });
    }
    // back block: front face over the top row (press boxes), top, back face
    b.quad(P(A, DK, lv.yK), P(B, DK, lv.yK), P(B, DK, lv.yT), P(A, DK, lv.yT), CONCRETE, { out });
    b.quad(P(A, DK, lv.yT), P(B, DK, lv.yT), P(B, B.db, lv.yT), P(A, A.db, lv.yT), CONCRETE_DK, { out: [0, 1, 0] });
    b.quad(P(A, A.db, lv.yLo), P(B, B.db, lv.yLo), P(B, B.db, lv.yT), P(A, A.db, lv.yT), CONCRETE, { out: back });
    if (detailed) {
      const pa = P(A, DK, 0);
      const pb = P(B, DK, 0);
      b.windowWall([pa[0], pa[2]], [pb[0], pb[2]], lv.yK + 0.5, lv.yT - 0.4, BAND, { style: 'ribbon', cols: 3, rows: 1, lit: 0.7, seed: 30 + i });
      const qa = P(A, A.db, 0);
      const qb = P(B, B.db, 0);
      b.windowWall([qb[0], qb[2]], [qa[0], qa[2]], lv.yT - 2.6, lv.yT - 0.7, BAND, { style: 'punched', cols: 3, rows: 1, lit: 0.4, seed: 50 + i });
    }
    // roof slab: top, underside, back face (the fascia covers the front)
    const ext = (st, k) => (i === 0 && st === A ? -k : i === NS - 1 && st === B ? k : 0);
    const R = (st, d, y, e) => [st.r[0] + st.n[0] * d + st.t[0] * e, y, st.r[1] + st.n[1] * d + st.t[1] * e];
    const ea = ext(A, 0.8);
    const eb = ext(B, 0.8);
    const fy = roofY(lv, ROOF_F, 0);
    const bya = roofY(lv, A.db + 0.4, A.db);
    const byb = roofY(lv, B.db + 0.4, B.db);
    b.quad(R(A, ROOF_F, fy + 0.55, ea), R(B, ROOF_F, fy + 0.55, eb), R(B, B.db + 0.4, byb + 0.55, eb), R(A, A.db + 0.4, bya + 0.55, ea), ROOF, { out: [0, 1, 0] });
    b.quad(R(A, ROOF_F, fy, ea), R(B, ROOF_F, fy, eb), R(B, B.db + 0.4, byb, eb), R(A, A.db + 0.4, bya, ea), ROOF_UNDER, { out: [0, -1, 0] });
    b.quad(R(A, A.db + 0.4, bya, ea), R(B, B.db + 0.4, byb, eb), R(B, B.db + 0.4, byb + 0.55, eb), R(A, A.db + 0.4, bya + 0.55, ea), CONCRETE_DK, { out: back });
    for (const [st, e, end] of [[A, ea, i === 0], [B, eb, i === NS - 1]]) {
      if (!end) continue;
      const by = st === A ? bya : byb;
      const tt = [st.t[0] * Math.sign(e), 0, st.t[1] * Math.sign(e)];
      b.quad(R(st, ROOF_F, fy, e), R(st, st.db + 0.4, by, e), R(st, st.db + 0.4, by + 0.55, e), R(st, ROOF_F, fy + 0.55, e), ROOF, { out: tt });
    }
    if (detailed) for (const st of i === 0 ? [A, B] : [B]) b.light(...P(st, ROOF_F + 1.2, fy - 0.4), FLOOD, 6);
  }
  // fascia along the roof front (strip to the right of travel = towards the field)
  const fy = roofY(lv, ROOF_F, 0);
  const pts = ST.map((st, i) => {
    const e = i === 0 ? -0.8 : i === NS ? 0.8 : 0;
    return [st.r[0] + st.t[0] * e, 0, st.r[1] + st.t[1] * e];
  });
  b.strip(pts, -ROOF_F - 0.25, -ROOF_F + 0.4, fy - 0.9, fy + 0.75, NAVY, { caps: true, faces: detailed ? 'tblr' : 'tlr' });

  // end walls: staircase parapet 0.35 m over the rows, 0.15 m proud of the front wall and the back face
  for (const [st, z0, z1] of [[ST[0], -0.5, 0.3], [ST[NS], -0.3, 0.5]]) {
    const prof = [[D0 - 0.15, lv.yLo], [D0 - 0.15, lv.yF + rise + 0.35]];
    for (let k = 1; k < STEPS; k++) {
      prof.push([D0 + k * run - 0.1, lv.yF + k * rise + 0.35]);
      prof.push([D0 + k * run - 0.1, lv.yF + (k + 1) * rise + 0.35]);
    }
    prof.push([DK - 0.1, lv.yK + 0.35], [DK - 0.1, lv.yT + 0.35], [st.db + 0.15, lv.yT + 0.35], [st.db + 0.15, lv.yLo]);
    if (!detailed) prof.splice(2, prof.length - 6);
    b.save().translate(st.r[0], 0, st.r[1]).rotateY(Math.atan2(-st.n[1], st.n[0]));
    b.extrudeXY(prof, z0, z1, CONCRETE);
    b.restore();
  }
}

function columns(b, ctx, lv, detailed) {
  const top = lv.yT + 12.5;
  const nc = detailed ? COLS : COLS / 2;
  for (let k = 0; k < nc; k++) {
    const st = frameAt(S0 + 1.5 + ((S1 - S0 - 3) * k) / (nc - 1));
    const dc = st.db + 1.4;
    const c = P(st, dc, 0);
    const g = ctx.heightAt(c[0], c[2]);
    const rot = Math.atan2(-st.n[1], st.n[0]);
    b.box(c[0], g - 1.5, c[2], 1.5, top - g + 1.5, 1.1, CONCRETE, { taper: [0.55, 0.7], rotY: rot });
    if (!detailed) continue;
    const head = P(st, dc - 0.3, top - 0.6);
    const fy = roofY(lv, ROOF_F, 0);
    b.tube(head, P(st, ROOF_F + 0.6, fy + 0.6), 0.075, CONCRETE_DK, { n: 3 });
    b.tube(head, P(st, D0 + 6, roofY(lv, D0 + 6, st.db) + 0.6), 0.075, CONCRETE_DK, { n: 3 });
    // back stay to a ground anchor 8 m behind the column
    const an = P(st, dc + 8, 0);
    const ga = ctx.heightAt(an[0], an[2]);
    b.tube(P(st, dc + 0.3, top - 0.8), [an[0], ga + 0.9, an[2]], 0.075, CONCRETE_DK, { n: 3 });
    b.box(an[0], ga - 0.8, an[2], 1.2, 1.9, 1.2, CONCRETE, { rotY: rot });
  }
}

// ---- sign board on the fascia, facing the field ----------------------------------------------------------------
function fasciaSign(b, lv) {
  const A = STATIONS[3];
  const B = STATIONS[7];
  const fy = roofY(lv, ROOF_F, 0);
  const pa = [A.r[0] + A.n[0] * ROOF_F, A.r[1] + A.n[1] * ROOF_F];
  const pb = [B.r[0] + B.n[0] * ROOF_F, B.r[1] + B.n[1] * ROOF_F];
  const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  const t = [(pb[0] - pa[0]) / len, (pb[1] - pa[1]) / len];
  const m = [t[1], -t[0]]; // towards the stand
  const fm = [-m[0], -m[1]]; // board normal, towards the field
  // board plane 0.2 m in front of the fascia front everywhere between the two stations
  let c = -Infinity;
  for (let i = 3; i <= 7; i++) {
    const st = STATIONS[i];
    const q = [st.r[0] + st.n[0] * (ROOF_F - 0.4), st.r[1] + st.n[1] * (ROOF_F - 0.4)];
    c = Math.max(c, (q[0] - pa[0]) * fm[0] + (q[1] - pa[1]) * fm[1]);
  }
  const front = c + 0.2;
  const mid = [(pa[0] + pb[0]) / 2 + fm[0] * front, (pa[1] + pb[1]) / 2 + fm[1] * front];
  const rot = Math.atan2(-fm[1], fm[0]);
  const bw = len - 1;
  const th = 0.3;
  b.box(mid[0] - fm[0] * th / 2, fy - 1.6, mid[1] - fm[1] * th / 2, th, 2.9, bw, NAVY, { rotY: rot });
  const facing = (Math.atan2(fm[0], -fm[1]) * 180) / Math.PI;
  b.ao = false;
  b.box(mid[0] - fm[0] * (th / 2 - 0.03 + 0.03), fy - 1.78, mid[1] - fm[1] * (th / 2 - 0.03 + 0.03), th + 0.12, 0.23, bw + 0.2, 0xd9b13b, { rotY: rot }); // gold trim under the board
  b.ao = true;
  addText(b, 'THUNDERBIRD STADIUM', { x: mid[0], y: fy - 0.15, z: mid[1], facing, height: 1.5, color: WHITE, glow: SIGN_GLOW, maxWidth: bw - 1.6 });
}

// ---- monument sign beside Stadium Road at the stadium drive ------------------------------------------------------
const MON = { x: -27428 - OX, z: -5035 - OZ, facing: 331 };

function monument(b, ctx, detailed) {
  const a = (MON.facing * Math.PI) / 180;
  const f = [Math.sin(a), -Math.cos(a)]; // facing direction (towards Stadium Road)
  const g = Math.min(ctx.heightAt(MON.x, MON.z), ctx.heightAt(MON.x + f[1] * 4, MON.z - f[0] * 4), ctx.heightAt(MON.x - f[1] * 4, MON.z + f[0] * 4));
  const rot = Math.atan2(-f[1], f[0]) + Math.PI / 2; // box local x along the board
  const W = 8.4;
  const T = 0.5;
  b.box(MON.x, g - 0.8, MON.z, W + 0.6, 1.4, T + 0.5, CONCRETE, { rotY: rot }); // plinth
  b.box(MON.x, g + 0.5, MON.z, W, 2.7, T, NAVY, { rotY: rot });
  b.box(MON.x, g + 3.1, MON.z, W + 0.2, 0.3, T + 0.2, 0xd9b13b, { rotY: rot }); // gold cap
  if (!detailed) return;
  for (const s of [1, -1]) {
    const face = MON.facing + (s > 0 ? 0 : 180);
    const zx = MON.x + f[0] * s * (T / 2);
    const zz = MON.z + f[1] * s * (T / 2);
    addText(b, 'THUNDERBIRD\nSTADIUM', { x: zx, y: g + 1.9, z: zz, facing: face, height: 0.8, color: WHITE, glow: SIGN_GLOW, maxWidth: W - 0.8 });
  }
  b.light(MON.x + f[0] * 2.5, g + 0.4, MON.z + f[1] * 2.5, [1, 0.95, 0.8], 2.5);
  b.light(MON.x - f[0] * 2.5, g + 0.4, MON.z - f[1] * 2.5, [1, 0.95, 0.8], 2.5);
}

// ---- service block at the stand's north end (replaces the generic 2_13:8:6, which drew as a wedge on the slope) -----
// Its outline is the generic one pulled 0.5 m in; ground falls 8.6 m across it (plaza level east, drive level west),
// so it is a two-level concrete block: entry level at the plaza, a lower storey showing on the downhill faces.
const SVC = (() => {
  const P = [[-27315.2, -5030.6], [-27331.4, -5042.4], [-27337.6, -5034], [-27321.4, -5022.2]];
  const c = [P.reduce((s, p) => s + p[0], 0) / 4, P.reduce((s, p) => s + p[1], 0) / 4];
  return P.map(([x, z]) => {
    const l = Math.hypot(x - c[0], z - c[1]);
    return L([x - ((x - c[0]) / l) * 0.5, z - ((z - c[1]) / l) * 0.5]);
  });
})();

function serviceBlock(b, ctx, detailed) {
  let gl = Infinity;
  let gh = -Infinity;
  for (const p of SVC) {
    const h = ctx.heightAt(p[0], p[1]);
    gl = Math.min(gl, h);
    gh = Math.max(gh, h);
  }
  const top = gh + 3.4;
  b.prism(SVC, gl - 1.5, top, CONCRETE, { top: CONCRETE_DK });
  if (!detailed) return;
  // entry-level band all round, then a lower band on the long downhill (west) face, below it, above the ground
  b.windowRing(SVC, gh + 0.7, top - 0.6, BAND, { style: 'punched', bay: 3.2, minLen: 6, lit: 0.5, seed: 71 });
  const p = SVC[2];
  const q = SVC[3];
  const y0 = Math.max(ctx.heightAt(p[0], p[1]), ctx.heightAt(q[0], q[1])) + 0.8;
  if (gh + 0.3 > y0 + 1.5) b.windowWall(p, q, y0, gh + 0.3, BAND, { style: 'punched', cols: 5, rows: 2, lit: 0.45, seed: 72 });
}

// ---- goalposts ---------------------------------------------------------------------------------------------------
const AXIS = (() => {
  const n = [-27399.4 - -27325.1, -5004.2 - -4878.2];
  const l = Math.hypot(n[0], n[1]);
  return [n[0] / l, n[1] / l];
})();

function goalposts(b, ctx, detailed) {
  const v = [-AXIS[1], AXIS[0]];
  for (const s of [-50, 50]) {
    const cx = AXIS[0] * s;
    const cz = AXIS[1] * s;
    const g = ctx.heightAt(cx, cz);
    for (const k of [-2.8, 2.8]) {
      const x = cx + v[0] * k;
      const z = cz + v[1] * k;
      b.cylinder(x, g - 0.3, z, 0.11, 0.09, 11.3, POST, { n: 4, top: false });
      if (detailed) b.cylinder(x, g - 0.2, z, 0.32, 0.32, 2.0, PAD, { n: 6 });
    }
    b.tube([cx - v[0] * 2.8, g + 3, cz - v[1] * 2.8], [cx + v[0] * 2.8, g + 3, cz + v[1] * 2.8], 0.1, POST, { n: 4 });
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const lv = levels(ctx);
  stand(b, ctx, lv, detailed);
  columns(b, ctx, lv, detailed);
  serviceBlock(b, ctx, detailed);
  if (detailed) {
    goalposts(b, ctx, detailed);
    monument(b, ctx, detailed);
    fasciaSign(b, lv);
  }
  b.bakeAO({ ground: lv.yF - 1.3, height: 8, base: 0.75 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const lv = levels(ctx);
  const ring = [...STATIONS.map((st) => [st.r[0] + st.n[0] * (D0 - 0.15), st.r[1] + st.n[1] * (D0 - 0.15)]),
    ...STATIONS.slice().reverse().map((st) => [st.r[0] + st.n[0] * (st.db + 0.15), st.r[1] + st.n[1] * (st.db + 0.15)])];
  const out = [...polyCollider(ring, lv.yLo, lv.yT)];
  {
    const hs = SVC.map((p) => ctx.heightAt(p[0], p[1]));
    out.push(...polyCollider(SVC, Math.min(...hs) - 1.5, Math.max(...hs) + 3.4));
  }
  const a = (MON.facing * Math.PI) / 180;
  out.push(...boxCollider(MON.x, MON.z, 9.0, 1.0, -2, 3.5, Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI / 2));
  return out;
}

export function signature(ctx) {
  const lv = levels(ctx);
  return String(Math.round(lv.yF * 2));
}

export const beacon = { x: 25, y: 30, z: -10 };

// exported for the checks (world metres of the stand ring)
export const _debug = { STATIONS, measure: () => measureText('THUNDERBIRD STADIUM', 1.5) };
