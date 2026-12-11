// McArthurGlen Designer Outlet (Sea Island, Richmond): the open-air outlet village beside the Canada Line at
// Templeton station: low two-storey shop blocks with pastel European-style facades around pedestrian lanes and
// round piazzas, a clock tower in the central piazza. Model in world axes (no `yaw`).
// The ten shop blocks REPLACE the generic LiDAR buildings (outer rings below, world metres, from
// tools/lm_footprints.mjs; ids major:6_16:0:274 - 284 without 280, LiDAR heights 5.9 - 9.3 m), which the entry's
// clear circles remove. The small block 280 at the south-east corner stays generic: a service road cuts 0.8 m
// into its outline. No road edge runs inside any ring (tools/htp_mlb_inroads.mjs). Each block: one prism on its
// real outline, facades split into bays of about 15 m in alternating pastel colours with a glazed shop row and
// punched upper windows (kit windowWall, lit at night). Signs in plain block letters only: DESIGNER OUTLET on
// the two blocks facing the parking lot and on a double-sided pylon beside Templeton Station Road. The brand
// name of the real centre is not used.
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall, wallFrame } from '../lettering.js';
import { MALL_SIGN, pylon, inside } from './_mlb_mall.js';

export const id = 'mcarthurglen_outlet';

const OX = -19680;
const OZ = 1400;
const DEG = Math.PI / 180;

const BLD = [
  { id: 'major:6_16:0:276', h: 8.5, ring: [[-19758.7,1388.3],[-19763.7,1417.4],[-19757.3,1424.1],[-19758.6,1432.2],[-19728.6,1437.3],[-19702.7,1446.9],[-19692.4,1436.6],[-19668.2,1440.9],[-19664.7,1432.4],[-19665.7,1431.9],[-19658.6,1413.3],[-19665.4,1410.8],[-19670.1,1407.1],[-19674.9,1400.8],[-19677.3,1393],[-19675.9,1389.9],[-19701.6,1380],[-19700.7,1377.9],[-19707.2,1375.3],[-19708.1,1376.9],[-19709.7,1375.7],[-19714.3,1380.7],[-19713.4,1381.7],[-19719.7,1385.9],[-19728.1,1388.3],[-19728.1,1387.5],[-19735.1,1387.6],[-19735.1,1388.4],[-19743.2,1385.8],[-19742.7,1384.9],[-19748.3,1381],[-19748.7,1381.5],[-19749.6,1380.9],[-19756.3,1385.6],[-19755.9,1386.2]] },
  { id: 'major:6_16:0:279', h: 8.6, ring: [[-19718.7,1303.6],[-19727.1,1300.4],[-19727.7,1301.9],[-19728.6,1301.6],[-19734.6,1316.4],[-19733.6,1327.4],[-19735.1,1327.6],[-19733.6,1336.7],[-19732.6,1338.1],[-19723.4,1339.5],[-19717.8,1342.1],[-19712.1,1347.6],[-19708.2,1354.9],[-19706.6,1361.3],[-19706.9,1367.9],[-19705.9,1368.1],[-19706.2,1369],[-19704.8,1369.4],[-19705.2,1370.2],[-19698.7,1372.6],[-19698.2,1371.5],[-19672.7,1381],[-19671.5,1377.8],[-19665.1,1374.1],[-19660.5,1372.9],[-19652.9,1372.9],[-19644.1,1376.2],[-19634.4,1351],[-19633.7,1351.3],[-19630,1342.3],[-19636.9,1339.3],[-19634.7,1333.9],[-19647.5,1328.8],[-19647.7,1329.4],[-19677.8,1317.3],[-19678.2,1317.8],[-19701.2,1308.6],[-19700.6,1307],[-19717.2,1300.2]] },
  { id: 'major:6_16:0:282', h: 5.9, ring: [[-19661.4,1441.1],[-19661.7,1441.9],[-19645.9,1445.1],[-19638.5,1461.8],[-19619.3,1465.3],[-19619.7,1467.4],[-19604.6,1470.1],[-19605,1472],[-19597.7,1473.3],[-19598.1,1475],[-19565.6,1481.3],[-19557.6,1476.3],[-19556,1454.3],[-19564.9,1449.6],[-19570.6,1444.7],[-19574.7,1438.4],[-19577.5,1432.6],[-19575.4,1428.8],[-19613.2,1415.1],[-19624.9,1410.1],[-19626.1,1413.3],[-19629.7,1415.6],[-19636.9,1418.3],[-19647.4,1417.9],[-19654,1415.6],[-19659.9,1431.7],[-19660.5,1431.6],[-19662.1,1441]] },
  { id: 'major:6_16:0:277', h: 8.7, ring: [[-19679.6,1486],[-19676.3,1465.7],[-19682.6,1464.6],[-19682.5,1463.6],[-19705,1459.4],[-19704.6,1456.9],[-19726.1,1445.9],[-19736.1,1444.4],[-19735.7,1442.5],[-19759.6,1437.9],[-19760.4,1441.4],[-19768.7,1445.6],[-19783.2,1442.9],[-19789.7,1436.4],[-19788.3,1428.6],[-19806.6,1425.4],[-19812.2,1456.7],[-19798.6,1459.2],[-19798.8,1459.8],[-19754.3,1467.6],[-19754.1,1467.1],[-19724.1,1472.9],[-19724.4,1474.6],[-19709.8,1477.3],[-19710.7,1481.1],[-19691.1,1485.1]] },
  { id: 'major:6_16:0:281', h: 9.2, ring: [[-19625.3,1344.4],[-19639.3,1378.1],[-19632.1,1380.9],[-19629.4,1382.7],[-19624.7,1387.8],[-19622.2,1391.6],[-19620.2,1398.6],[-19621.4,1401.7],[-19605.4,1408.2],[-19572.4,1420.3],[-19570.8,1416.8],[-19564.3,1414.2],[-19557,1412.9],[-19547.6,1413.8],[-19541.3,1416.2],[-19531.4,1399.7],[-19564.9,1386.4],[-19567.1,1390.8],[-19599.3,1378.1],[-19595.9,1370.2],[-19612.6,1363.9],[-19604.4,1345.9],[-19616.6,1341.3],[-19618.9,1346.9]] },
  { id: 'major:6_16:0:283', h: 9.1, ring: [[-19639.3,1470.6],[-19667.5,1465.4],[-19671.1,1487.6],[-19632.4,1494.4],[-19632.1,1492.3],[-19571.4,1500],[-19566.1,1488.3],[-19591.2,1483.8],[-19590.8,1481.4],[-19612.4,1477.3],[-19612.1,1475.8],[-19639.4,1471.1]] },
  { id: 'major:6_16:0:275', h: 9.3, ring: [[-19778,1414.9],[-19771.4,1416.2],[-19768.9,1402.3],[-19770.1,1402],[-19767,1385.4],[-19762.6,1381.6],[-19762.1,1382.4],[-19753.9,1375.6],[-19756.9,1367.2],[-19756.9,1358.1],[-19781.6,1348.2],[-19780.8,1345.8],[-19783.9,1344.8],[-19786,1348.8],[-19787.6,1348.1],[-19788.7,1351.2],[-19790.7,1350.4],[-19791.6,1352.7],[-19790,1353.3],[-19791,1356],[-19788.9,1356.8],[-19789.9,1359.3],[-19783.4,1361.6],[-19795.7,1392.3],[-19796.5,1397.1],[-19801.6,1396.1],[-19805.6,1418.9],[-19787.3,1422.3],[-19786.6,1418.8]] },
  { id: 'major:6_16:0:278', h: 8.1, ring: [[-19647.1,1320.9],[-19631.9,1326.7],[-19629.6,1321.1],[-19623.1,1323.5],[-19616.9,1307.8],[-19636.1,1300.2],[-19636.6,1301.6],[-19748.9,1257],[-19748.4,1255.8],[-19755.1,1252.9],[-19765.7,1278.7],[-19741.7,1287.4],[-19739.1,1280.9],[-19736.4,1281.9],[-19737.1,1283.3],[-19714.2,1292.3],[-19715.5,1295.3],[-19706.7,1298.9],[-19706.1,1297.6],[-19682.2,1306.3],[-19683.2,1308.2],[-19647.7,1322.3]] },
  { id: 'major:6_16:0:274', h: 8.9, ring: [[-19760.4,1345.3],[-19753.9,1347.8],[-19753.7,1347.3],[-19752.7,1347.8],[-19751.9,1346.9],[-19751.4,1347.4],[-19746.4,1342.6],[-19746.9,1341.9],[-19738.7,1337.6],[-19741.6,1315.8],[-19734.7,1299.3],[-19744.7,1295.3],[-19743.9,1293.4],[-19758.7,1287.7],[-19764.7,1302.8],[-19759.6,1304.9],[-19768.4,1328.1],[-19776.7,1324.6],[-19777.5,1326.6],[-19779.1,1326],[-19780.2,1329.1],[-19782.2,1328.3],[-19783.1,1330.6],[-19781.5,1331.1],[-19782.5,1333.9],[-19780.4,1334.6],[-19781.1,1336.4],[-19779.9,1336.9],[-19780.7,1339.4],[-19779.3,1340],[-19778.4,1337.5],[-19777.2,1337.9],[-19776.9,1336.9],[-19774.9,1337.7],[-19775.2,1338.5],[-19760,1344.3]] },
  { id: 'major:6_16:0:284', h: 7.9, ring: [[-19558.7,1489.7],[-19561.2,1502.9],[-19534.1,1501.2],[-19503,1424.6],[-19531.9,1413],[-19534.9,1421.3],[-19533.4,1428.1],[-19533.7,1434.8],[-19538.6,1445.8],[-19547.6,1455.4],[-19548.7,1464.6],[-19549.6,1480.8],[-19553.2,1488.1]] },
];

const B = BLD.map((b) => ({ ...b, ring: b.ring.map(([x, z]) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)]) }));

const BODY = 0xe9e3d5;
const ROOF = 0x8e9193;
// far LOD walls: the mean of the pastel bays and their dark shop glass, so the village keeps its tone at the switch
const BODY_FAR = 0xc9bdac;
const PASTEL = [0xe7c7a3, 0xd7a79c, 0xe9dba8, 0xb7cdb5, 0xa9c4d8, 0xe4d9c8, 0xd6b1c2, 0xc9d6a8];
const LETTER = 0x2f3a4a;
const FASCIA = 0xf2ede2;
const LIT = [0.98, 0.92, 0.8];
const BAY = 15;

// clock tower in the central piazza (14.8 m to the nearest block), pylon beside Templeton Station Road
const CLOCK = [-19652 - OX, 1400 - OZ];
const PYLON = [-19840 - OX, 1455 - OZ];
// blocks that face the parking lot to the west carry DESIGNER OUTLET
const NAMED = ['major:6_16:0:275', 'major:6_16:0:277'];

const hash = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function baseOf(ctx, ring) {
  let lo = 1e9;
  for (const [x, z] of ring) lo = Math.min(lo, ctx.heightAt(x, z));
  return lo;
}

/** edge a -> e ordered for windowWall / addTextOnWall (a on the left seen from outside), and its outward normal */
function outward(ring, a, e) {
  const len = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1;
  let n = [-(e[1] - a[1]) / len, (e[0] - a[0]) / len];
  const m = [(a[0] + e[0]) / 2 + n[0] * 0.6, (a[1] + e[1]) / 2 + n[1] * 0.6];
  if (inside(ring, m[0], m[1])) n = [-n[0], -n[1]];
  const d = [e[0] - a[0], e[1] - a[1]];
  // windowWall puts the panel on the left normal (-dz, dx) of a -> e
  return { pair: -d[1] * n[0] + d[0] * n[1] > 0 ? [a, e] : [e, a], n, len };
}

/** smallest-area rectangle around a ring (5 degree steps): centre, size along its axes, rotY for Builder.box */
function obb(ring) {
  let best = null;
  for (let a = 0; a < 90; a += 5) {
    const c = Math.cos(a * DEG);
    const s = Math.sin(a * DEG);
    let u0 = 1e9; let u1 = -1e9; let v0 = 1e9; let v1 = -1e9;
    for (const [x, z] of ring) {
      const u = x * c - z * s;
      const v = x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      best = { area, w: u1 - u0, d: v1 - v0, cx: um * c + vm * s, cz: -um * s + vm * c, r: a * DEG };
    }
  }
  return best;
}

function block(b, ctx, bl, bi, far) {
  const g0 = baseOf(ctx, bl.ring);
  const top = g0 + bl.h;
  if (far) {
    // far LOD: the smallest rotated box around the outline (10 triangles)
    const o = obb(bl.ring);
    b.box(o.cx, g0 - 1, o.cz, o.w, top - g0 + 1, o.d, BODY_FAR, { rotY: o.r, top: ROOF });
    return;
  }
  b.prism(bl.ring, g0 - 2, top, BODY, { top: ROOF });
  let k = bi * 31;
  let best = null;
  for (let i = 0; i < bl.ring.length; i++) {
    const p = bl.ring[i];
    const q = bl.ring[(i + 1) % bl.ring.length];
    const { pair, n, len } = outward(bl.ring, p, q);
    if (len < 3.5) continue;
    if (n[0] < -0.8 && (!best || len > best.len)) best = { pair, len };
    const bays = Math.max(1, Math.round(len / BAY));
    const [a, c] = pair;
    for (let j = 0; j < bays; j++) {
      const t0 = j / bays;
      const t1 = (j + 1) / bays;
      const A = [a[0] + (c[0] - a[0]) * t0, a[1] + (c[1] - a[1]) * t0];
      const C = [a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1];
      const col = PASTEL[Math.floor(hash(k++) * PASTEL.length)];
      const bl2 = (len * (t1 - t0));
      const gA = ctx.heightAt(A[0], A[1]);
      const gC = ctx.heightAt(C[0], C[1]);
      const gHi = Math.max(gA, gC);
      const gLo = Math.min(gA, gC);
      // shop row (glazed) from below the ground up to 3.6 m over the highest ground, upper floor punched
      b.windowWall(A, C, gLo - 0.1, gHi + 3.6, col, { style: 'curtain', rows: 1, cols: Math.max(2, Math.round(bl2 / 3.2)), lit: 0.75, seed: k });
      if (top - gHi > 6.2) {
        b.windowWall(A, C, gHi + 3.6, top - 0.9, col, { style: 'punched', rows: 1, cols: Math.max(2, Math.round(bl2 / 2.6)), lit: 0.45, seed: k + 7 });
      }
    }
  }
  if (NAMED.includes(bl.id) && best) {
    const [a, c] = best.pair;
    const g = Math.max(ctx.heightAt(a[0], a[1]), ctx.heightAt(c[0], c[1]));
    const y = Math.min(g + 5.2, top - 1.6);
    const t = addTextOnWall(b, 'DESIGNER OUTLET', a, c, { y, height: 1.3, depth: 0.12, proud: 0.3,
      color: LETTER, glow: LIT, margin: 2 });
    // cream fascia behind the letters so they do not run across the upper windows: its face stands 0.18 m
    // proud of the wall (windowWall panels 0.06, letter backs 0.3), its back 0.1 m inside the wall
    const f = wallFrame(a, c);
    b.save().translate(f.x, 0, f.z).yaw(f.facing * DEG);
    b.box(0, y - t.height / 2 - 0.4, -0.04, t.width + 1.4, t.height + 0.8, 0.28, FASCIA);
    b.restore();
  }
}

/** clock tower: stone shaft on a round plinth, a clock face on each side, a pyramid cap */
function clockTower(b, ctx, far) {
  const [x, z] = CLOCK;
  const g = ctx.heightAt(x, z);
  const lo = Math.min(g, ctx.heightAt(x + 3, z), ctx.heightAt(x - 3, z), ctx.heightAt(x, z + 3), ctx.heightAt(x, z - 3));
  if (!far) b.cylinder(x, lo - 0.6, z, 3.4, 3.4, g + 0.55 - (lo - 0.6), 0xcfc8b8, { n: 10 });
  b.box(x, lo - 0.6, z, 2.6, g + 13.2 - (lo - 0.6), 2.6, 0xe0d2b6);
  b.box(x, g + 13, z, 3.3, 2.8, 3.3, 0xd9c7a4);
  b.box(x, g + 15.8, z, 3.5, 2.2, 3.5, 0x6f7f7a, { taper: [0.08, 0.08] });
  if (far) return;
  for (let s = 0; s < 4; s++) {
    b.save().translate(x, 0, z).yaw(s * 90 * DEG);
    // face 0.1 m proud of the 3.3 m clock box (local -z = out), hands 0.14 m proud of the face
    b.box(0, g + 13.35, -1.7, 2.1, 2.1, 0.2, 0xf6f2e6, { emissive: [0.9, 0.85, 0.7] });
    b.box(0, g + 14.35, -1.86, 0.16, 0.8, 0.16, 0x222222);
    b.box(0.3, g + 14.33, -1.86, 0.6, 0.14, 0.16, 0x222222);
    b.restore();
  }
  b.light(x, g + 12.5, z, LIT, 6);
}

function construct(ctx, far) {
  const b = new Builder();
  B.forEach((bl, i) => block(b, ctx, bl, i, far));
  clockTower(b, ctx, far);
  pylon(b, ctx, PYLON[0], PYLON[1], 90, 'DESIGNER\nOUTLET', { colors: { ...MALL_SIGN, band: 0x2f3a4a }, far, w: 5.2, h: 9, cap: 0.75,
    panelH: 3.2, accent: 0x2f3a4a });
  b.bakeAO({ ground: 0, height: 4, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const out = [];
  for (const bl of B) {
    const g0 = baseOf(ctx, bl.ring);
    out.push(...polyCollider(bl.ring, g0 - 2, g0 + bl.h));
  }
  return out;
}

export function signature(ctx) {
  return String(Math.round(baseOf(ctx, B[0].ring) * 4));
}

export const beacon = { x: 28, y: 22, z: 0 };
