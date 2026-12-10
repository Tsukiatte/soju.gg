// River Rock Casino Resort (Richmond): the casino podium on River Road at the North Arm of the Fraser,
// with its rounded end on the river and two saw-tooth hotel towers standing on it. Building model in
// world axes (no `yaw`), about 2,000 triangles near, about 600 far.
//
// Footprints are the generic buildings this model replaces through the entry's `clear` circles
// (data/bld, tools/lm_footprints.mjs): PODIUM = major:6_16:0:293 (14,000 m2), TOWER_A = tower:71:7
// (LiDAR 40.4 m), TOWER_B = tower:71:6 (LiDAR 35.4 m). The parkade and second block across River Road
// (major:6_16:0:312, tower:71:11) stay generic.
import { Builder, polyCollider } from '../kit.js';

export const id = 'river_rock_casino';

const OX = -18780;
const OZ = 1510;

const SAND = 0xd9c8a8;
const SAND_DARK = 0xb8a585;
const TOWER = 0xe3d6bc;
const CROWN = 0x4f6f78;
const ROOF = 0x7b7e7f;
const GLASS = 0x5f93a6;
const CANOPY = 0xeeeae2;
const PLANT = 0xa7abad;
const GLOW = [1.0, 0.86, 0.6];
const CROWN_GLOW = [0.55, 0.85, 1.0];

const PODIUM_Y = 17;
const TOWER_A_Y = 40.4;
const TOWER_B_Y = 35.4;
const FASCIA = 1.3;

const W = (ring) => ring.map(([x, z]) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)]);
const PODIUM = W([[-18773.6, 1428], [-18776.8, 1431], [-18774.2, 1433.5], [-18779.5, 1438.8], [-18767, 1450.9], [-18775.5, 1459.6],
  [-18768.1, 1468], [-18771.2, 1471.3], [-18769.9, 1472.9], [-18789.3, 1494.9], [-18813.1, 1471.8], [-18817.1, 1475.7],
  [-18820.4, 1472.4], [-18840.9, 1492.5], [-18834.6, 1499.2], [-18838, 1503.1], [-18831.6, 1509.9], [-18835.7, 1513.8],
  [-18820.7, 1529.3], [-18823.7, 1532.9], [-18821, 1537.3], [-18837.1, 1555], [-18836.3, 1555.9], [-18842.4, 1562.3],
  [-18841.7, 1563.1], [-18848.1, 1569.3], [-18846.7, 1570.8], [-18850.1, 1574.1], [-18849.5, 1575.1], [-18853, 1578.4],
  [-18849, 1583], [-18864.8, 1599], [-18863, 1601], [-18863.4, 1601.4], [-18862.9, 1602], [-18865.4, 1604.6], [-18854, 1615.3],
  [-18851.4, 1612.8], [-18839.8, 1624.4], [-18751.4, 1537.1], [-18754.1, 1534.3], [-18754.6, 1534.9], [-18757.6, 1531.7],
  [-18755.7, 1529.7], [-18751.6, 1533.2], [-18734.9, 1516.7], [-18738.6, 1512.9], [-18736.9, 1511.1], [-18731.2, 1516.9],
  [-18708.6, 1494.7], [-18707.5, 1495.6], [-18692.7, 1480.2], [-18693.5, 1479.4], [-18687, 1472.9], [-18714.1, 1445.6],
  [-18715.6, 1446.9], [-18729.8, 1432.1], [-18732.1, 1434.6], [-18735, 1431.6], [-18732.7, 1429.5], [-18733.7, 1428.6],
  [-18735.6, 1430.3], [-18741.2, 1425.7], [-18744.8, 1424.1], [-18751.7, 1422.2], [-18755.7, 1421.9], [-18763.1, 1422.9],
  [-18766.8, 1424.1]]);
const TOWER_A = W([[-18816.1, 1526.7], [-18822.2, 1532.5], [-18818.6, 1536.4], [-18823.4, 1540.9], [-18822.1, 1542.3],
  [-18826.6, 1546.6], [-18818.1, 1555.6], [-18813.2, 1550.9], [-18812.6, 1551.6], [-18808.2, 1547.4], [-18806.4, 1549.3],
  [-18800, 1543.1], [-18801.2, 1541.9], [-18799.7, 1540.4], [-18798.5, 1541.8], [-18791.7, 1535.2], [-18793, 1534],
  [-18791.9, 1532.9], [-18790.7, 1534.3], [-18783.7, 1527.4], [-18784.7, 1526.3], [-18784, 1525.6], [-18782.7, 1526.9],
  [-18773.5, 1517.9], [-18775.2, 1516.1], [-18770.6, 1511.5], [-18779.9, 1501.9], [-18782.8, 1504.8], [-18786.9, 1500.6],
  [-18790.5, 1504.1], [-18792.1, 1502.5], [-18799.4, 1509.6], [-18798.5, 1510.5], [-18799, 1510.9], [-18799.9, 1510],
  [-18807.5, 1517.3], [-18806.1, 1518.8], [-18807, 1519.6], [-18808.1, 1518.5], [-18815.1, 1525.1], [-18814.1, 1526.2],
  [-18815.4, 1527.4]]);
const TOWER_B = W([[-18768.2, 1472.8], [-18772.1, 1476.4], [-18770.6, 1478.1], [-18772.9, 1480.3], [-18760.9, 1493.1],
  [-18758.6, 1490.8], [-18759.5, 1490.3], [-18755.9, 1486.8], [-18753.9, 1488.8], [-18746.4, 1481.5], [-18748.1, 1479.9],
  [-18746.6, 1478.4], [-18745.4, 1479.7], [-18738.8, 1473.4], [-18739.9, 1472.2], [-18738.8, 1471.1], [-18737.5, 1472.4],
  [-18729.8, 1464.9], [-18731.2, 1463.6], [-18721.3, 1454], [-18723.2, 1452.1], [-18717.9, 1446.9], [-18720.4, 1444.3],
  [-18719.6, 1443.3], [-18724.7, 1438], [-18725.9, 1439.1], [-18727.3, 1437.6], [-18733, 1443.1], [-18735.7, 1440.3],
  [-18744.9, 1449.1], [-18746.1, 1447.8], [-18754, 1455.4], [-18753.1, 1456.4], [-18754.2, 1457.4], [-18754.9, 1456.7],
  [-18762.1, 1463.4], [-18760.9, 1464.6], [-18762.1, 1465.8], [-18763, 1464.8], [-18769.7, 1471.3]]);
// the rounded river end of the podium (both wall ends north of world z 1440): glazed lounge front
const RIVER_Z = 1440 - OZ;
const isRiver = (p, q) => p[1] < RIVER_Z && q[1] < RIVER_Z;
// porte-cochere in the forecourt on the River Road side: centred 8 m out from the middle of the
// south-west wall (world (-18839.8, 1624.4) -> (-18751.4, 1537.1)); River Road's centre is 26 m out
const PORTE = { x: -10, z: 76.4, w: 30, d: 12, y: 7, rot: Math.PI / 4 };

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < PODIUM.length; i += 3) m = Math.min(m, ctx.heightAt(PODIUM[i][0], PODIUM[i][1]));
  return m - 2.5;
}

function tower(b, ring, top, far, seed) {
  const crown = top - 3.2;
  b.prism(ring, PODIUM_Y, crown, TOWER, { top: false });
  b.prism(ring, crown, top, CROWN, { top: ROOF, emissive: CROWN_GLOW });
  if (!far) {
    b.windowRing(ring, PODIUM_Y + 1.2, crown - 0.8, TOWER, { style: 'curtain', bay: 2.0, minLen: 2.5, lit: 0.45, seed });
    // roof plant on each tower
    let cx = 0;
    let cz = 0;
    for (const p of ring) {
      cx += p[0] / ring.length;
      cz += p[1] / ring.length;
    }
    b.box(cx, top, cz, 9, 3, 9, PLANT, { rotY: Math.PI / 4 });
    b.light(cx, top + 4, cz, [1, 0.25, 0.2], 3, { kind: 'blink', period: 2 });
  }
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(PODIUM, foot, PODIUM_Y - FASCIA, SAND, { top: false });
  b.prism(PODIUM, PODIUM_Y - FASCIA, PODIUM_Y, SAND_DARK, { top: ROOF });
  tower(b, TOWER_A, TOWER_A_Y, far, 3);
  tower(b, TOWER_B, TOWER_B_Y, far, 11);
  if (!far) {
    // glass bands on the podium walls, a tall glazed lounge on the round river end
    const ccw = (() => {
      let s = 0;
      for (let i = 0; i < PODIUM.length; i++) {
        const p = PODIUM[i];
        const q = PODIUM[(i + 1) % PODIUM.length];
        s += p[0] * q[1] - q[0] * p[1];
      }
      return s < 0;
    })();
    for (let i = 0; i < PODIUM.length; i++) {
      const p = PODIUM[i];
      const q = PODIUM[(i + 1) % PODIUM.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [a, e] = ccw ? [p, q] : [q, p];
      const river = isRiver(p, q);
      if (river && len > 1.5) {
        b.windowWall(a, e, 0.6, PODIUM_Y - FASCIA - 0.6, GLASS, { style: 'curtain', cols: Math.max(1, Math.round(len / 2.5)), rows: 4, lit: 0.8, night: GLOW });
      } else if (len >= 8) {
        b.windowWall(a, e, 0.6, 4.2, SAND_DARK, { style: 'curtain', cols: Math.max(1, Math.round(len / 4)), rows: 1, lit: 0.55, seed: i });
        b.windowWall(a, e, 8, 11.5, GLASS, { style: 'ribbon', cols: Math.max(1, Math.round(len / 3.5)), rows: 1, lit: 0.5, seed: i + 40 });
      }
    }
    // roof plant on the podium
    for (const [x, z, w, d] of [[-30, 20, 12, 8], [10, -20, 10, 7], [-50, 60, 9, 9]]) b.box(x, PODIUM_Y, z, w, 2.4, d, PLANT, { rotY: Math.PI / 4 });
  }
  b.bakeAO({ ground: 0, height: 9, base: 0.74 });
  b.ao = false;
  // porte-cochere canopy on posts, lit underneath
  const p = PORTE;
  b.save().translate(p.x, 0, p.z).rotateY(p.rot);
  b.box(0, p.y, 0, p.w, 1.1, p.d, CANOPY, { bottom: true, emissive: far ? undefined : [0.5, 0.42, 0.3] });
  if (!far) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * (p.w / 2 - 1.2), 0, sz * (p.d / 2 - 1.2), 0.7, p.y, 0.7, SAND_DARK);
  }
  b.restore();
  if (!far) {
    b.light(p.x, p.y - 0.4, p.z, GLOW, 14);
    const river = PODIUM.filter((q) => q[1] < RIVER_Z);
    for (let i = 0; i < river.length; i += 3) b.light(river[i][0], 6, river[i][1], GLOW, 7);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1000, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  const p = PORTE;
  const out = [...polyCollider(PODIUM, f, PODIUM_Y)];
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (p.w / 2 - 1.2);
      const lz = sz * (p.d / 2 - 1.2);
      // rotateY(a): x' = x cos a + z sin a, z' = -x sin a + z cos a
      out.push(...polyCollider(
        [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35], [-0.35, 0.35]].map(([dx, dz]) => {
          const x = lx + dx;
          const z = lz + dz;
          return [p.x + x * c + z * s, p.z - x * s + z * c];
        }), f, p.y));
    }
  }
  return out;
}

export const beacon = { x: 0, y: 48, z: 0 };
