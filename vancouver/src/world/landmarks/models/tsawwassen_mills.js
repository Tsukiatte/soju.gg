// Tsawwassen Mills (Delta): the 2016 outlet mall, one very large single-storey box with tall timber
// lodge-style entrance portals standing out of its walls. Building model in world axes (no `yaw`),
// about 1,800 triangles near, about 500 far.
//
// Footprint: the generic building major:8_25:0:18 (132,000 m2, LiDAR 8.1 m, data/bld via
// tools/lm_footprints.mjs), replaced through the entry's `clear` circle. Its outline has five recessed
// vestibules (the NOTCHES below, found in the outline itself); the model closes each recess along its
// mouth and stands an entrance portal there, facing out to the parking lots.
//
// Street-level pass (htp_mla): every portal carries TSAWWASSEN MILLS in plain block letters on a timber
// sign board over the door beam (lit at night), and a lit canopy over the doors at door height. The
// mall has surface parking only, so there is no parkade or P sign. No tenant brands, no logo artwork.
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'tsawwassen_mills';

const OX = -15700;
const OZ = 19139;

const WALL = 0xd6cbb4;
const FASCIA_C = 0x6e5a48;
const ROOF = 0x80837f;
const PLANT = 0xa6aaa8;
const STONE = 0x8c857a;
const TIMBER = 0x9a6a42;
const TIMBER_DARK = 0x5e4330;
const PORTAL_ROOF = 0x4f5b52;
const GLASS = 0x86aebd;
const GLOW = [1.0, 0.86, 0.62];
const NAME = 'TSAWWASSEN MILLS';
const LETTER = 0xf6ead0;

const ROOF_Y = 9;
const FASCIA = 1.4;
const HALL_Y = 13.6;
const PYLON_Y = 14;
const GABLE_Y = 14.8;
const GABLE_H = 7;

// world metres, outer ring of major:8_25:0:18
const RING_W = [[-15477.3, 18873.2], [-15488.6, 18884.8], [-15488.7, 18901.9], [-15500.9, 18901.8], [-15500.9, 18895.2],
  [-15513.6, 18871.7], [-15548.7, 18890.7], [-15537.2, 18911.9], [-15564.9, 18927], [-15579.9, 18899.2], [-15625.7, 18924.1],
  [-15620.2, 18934.1], [-15642, 18945.9], [-15634.1, 18960.7], [-15679.1, 18985.1], [-15688.1, 18968.6], [-15709.4, 18980.2],
  [-15713.1, 18992.6], [-15706.9, 19003.9], [-15717.2, 19009.6], [-15725.2, 18995.2], [-15735.4, 18991.9], [-15761.2, 19005.9],
  [-15753.6, 19020.9], [-15815, 19069.3], [-15821.9, 19079.2], [-15836.4, 19070.2], [-15863.9, 19112.6], [-15849.5, 19121.7],
  [-15865.3, 19146.9], [-15885.1, 19134.4], [-15898.1, 19155.1], [-15896.1, 19163.3], [-15887.5, 19168.3], [-15893.9, 19179.1],
  [-15903.1, 19173.6], [-15910.7, 19175.4], [-15924.9, 19197.6], [-15905.6, 19209.9], [-15927.4, 19244.1], [-15930.1, 19242.4],
  [-15943.3, 19263.2], [-15956.7, 19254.6], [-15976.7, 19286.2], [-15955.2, 19299.9], [-15961.4, 19309.6], [-15945.6, 19383.9],
  [-15959.7, 19386.9], [-15958.9, 19390.4], [-15964.1, 19391.5], [-15956.4, 19427.4], [-15943.4, 19424.6], [-15941.1, 19435.1],
  [-15966.6, 19440.5], [-15962.6, 19458.9], [-15935.6, 19453.1], [-15937.2, 19445.3], [-15923.6, 19442.4], [-15914.2, 19431.1],
  [-15915.1, 19424.8], [-15914.3, 19419.3], [-15887.6, 19424.2], [-15889, 19432.7], [-15890, 19434.8], [-15884.9, 19448.5],
  [-15873.2, 19455.9], [-15875.4, 19459.4], [-15852.7, 19473.7], [-15843, 19458.3], [-15862.8, 19445.8], [-15859.9, 19441.3],
  [-15848.2, 19448.7], [-15828.4, 19417.4], [-15843.5, 19407.9], [-15810.6, 19355.8], [-15791.1, 19368.1], [-15768.4, 19332.3],
  [-15786.4, 19320.8], [-15767.2, 19290.4], [-15747.1, 19303.1], [-15727.4, 19271.9], [-15731.2, 19255.6], [-15736.8, 19252.1],
  [-15730.4, 19241.9], [-15725.2, 19245.1], [-15718.6, 19243.3], [-15701.7, 19216.5], [-15707.4, 19212.9], [-15702.6, 19205.4],
  [-15705.1, 19203.9], [-15687, 19175.1], [-15675.3, 19168.8], [-15671.4, 19175.9], [-15652.5, 19165.6], [-15656.7, 19157.9],
  [-15634.6, 19146], [-15625.7, 19162.3], [-15597.8, 19147.1], [-15594.2, 19136.4], [-15596.6, 19131.8], [-15586.6, 19126.6],
  [-15583.2, 19133.3], [-15575.9, 19135.1], [-15546.5, 19119.6], [-15559.7, 19094.6], [-15538.9, 19083.7], [-15534, 19092.9],
  [-15510.7, 19080.6], [-15507.7, 19081.4], [-15511.5, 19094.5], [-15460.9, 19109.1], [-15472.2, 19148.4], [-15432.7, 19159.9],
  [-15427.8, 19143.1], [-15424.6, 19144], [-15423.1, 19138.8], [-15421, 19139.4], [-15414.4, 19117.1], [-15428, 19113.1],
  [-15416.1, 19072.5], [-15406.1, 19075.4], [-15400.9, 19057.9], [-15396.9, 19059.1], [-15395.5, 19054.3], [-15392.2, 19055.3],
  [-15389.9, 19047.9], [-15392.9, 19046.9], [-15391.2, 19040.9], [-15395.7, 19039.7], [-15393, 19029.9], [-15401.6, 19027.5],
  [-15390.8, 18988.6], [-15401.7, 18985.2], [-15403.4, 18990.7], [-15419.6, 18985.3], [-15418.7, 18982.4], [-15440, 18976.3],
  [-15440.9, 18978.6], [-15455.5, 18974.1], [-15453.9, 18968.1], [-15464.1, 18964.6], [-15455.5, 18936.7], [-15434.3, 18936.7],
  [-15434.3, 18930.6], [-15444.3, 18929.9], [-15445.1, 18874.3]];
// recessed vestibules: [first, last] mouth corners (world); the points between them are dropped
const NOTCHES = [
  [[-15709.4, 18980.2], [-15735.4, 18991.9]],
  [[-15898.1, 19155.1], [-15910.7, 19175.4]],
  [[-15597.8, 19147.1], [-15575.9, 19135.1]],
  [[-15914.2, 19431.1], [-15890, 19434.8]],
  [[-15731.2, 19255.6], [-15718.6, 19243.3]],
];

const near = (p, q) => Math.abs(p[0] - q[0]) < 0.05 && Math.abs(p[1] - q[1]) < 0.05;
const loc = ([x, z]) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)];

/**
 * The outline with every recess replaced: `inset` = 0 closes it along its mouth; otherwise the mouth
 * becomes a shallow pocket `inset` metres deep (normals[k] = outward normal of notch k) that the
 * portal fills, so nothing stands in front of the original outline.
 */
function ringWith(inset, normals) {
  const repl = new Map();
  const drop = new Set();
  NOTCHES.forEach(([a, e], k) => {
    const i0 = RING_W.findIndex((p) => near(p, a));
    const i1 = RING_W.findIndex((p) => near(p, e));
    if (i0 < 0 || i1 < 0) return;
    const lo = Math.min(i0, i1);
    const hi = Math.max(i0, i1);
    for (let i = lo + 1; i < hi; i++) drop.add(i);
    if (inset > 0) {
      const n = normals[k];
      const P = loc(RING_W[lo]);
      const Q = loc(RING_W[hi]);
      repl.set(lo, [[P[0] - n[0] * inset, P[1] - n[1] * inset], [Q[0] - n[0] * inset, Q[1] - n[1] * inset]]);
    }
  });
  const out = [];
  RING_W.forEach((p, i) => {
    if (drop.has(i)) return;
    out.push(loc(p));
    if (repl.has(i)) out.push(...repl.get(i));
  });
  return out;
}
const MOUTH = ringWith(0);
const POCKET = 3.5;

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** portal frames: centre of the mouth, outward normal, width */
const PORTALS = NOTCHES.map(([a, e]) => {
  const A = loc(a);
  const E = loc(e);
  const len = Math.hypot(E[0] - A[0], E[1] - A[1]);
  let n = [-(E[1] - A[1]) / len, (E[0] - A[0]) / len];
  const c = [(A[0] + E[0]) / 2, (A[1] + E[1]) / 2];
  if (inside(MOUTH, c[0] + n[0] * 2, c[1] + n[1] * 2)) n = [-n[0], -n[1]];
  return { x: c[0], z: c[1], n, rot: Math.atan2(n[0], n[1]), w: len - 1 };
});
const MALL = ringWith(POCKET, PORTALS.map((p) => p.n));

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < MALL.length; i += 4) m = Math.min(m, ctx.heightAt(MALL[i][0], MALL[i][1]));
  return m - 2.5;
}

/** a timber lodge entrance in the portal frame: +z points out of the mall, x along the wall */
function portal(b, p, foot, far) {
  const hw = p.w / 2;
  b.save().translate(p.x, 0, p.z).rotateY(p.rot);
  // the portal fills the pocket (z = -POCKET .. 0, the mouth of the original recess at z = 0):
  // stone pylons at both sides, reaching 0.3 m into the side walls
  for (const s of [-1, 1]) b.box(s * (hw - 1.0), foot, -2.0, 3.6, PYLON_Y - foot, 4.4, STONE);
  // the glazed entrance hall between them, a heavy timber beam over the doors
  b.box(0, foot, -2.4, p.w - 5.2, HALL_Y - foot, 4.4, TIMBER_DARK);
  if (!far) {
    b.windowWall([-(hw - 3.0), -0.2], [hw - 3.0, -0.2], 0.4, 8.6, GLASS, { style: 'curtain', cols: Math.round(p.w / 2.4), rows: 3, lit: 0.85, night: GLOW, offset: 0.06 });
    b.box(0, 8.9, 0.1, p.w - 5.0, 1.4, 0.8, TIMBER);
    // sign board over the beam (front 0.45 m out, 0.05 m behind the beam face) and the name on it
    b.box(0, 10.6, 0.075, p.w - 6.4, 2.6, 0.75, TIMBER_DARK);
    addText(b, NAME, { x: 0, y: 11.9, z: 0.45, facing: 180, height: 1.5, maxWidth: p.w - 7.8, color: LETTER, glow: true });
    // canopy over the doors at door height, reaching out from the glazing
    b.box(0, 4.4, 1.4, Math.min(12, p.w - 7), 0.4, 4.0, TIMBER, { bottom: TIMBER_DARK }); // back end inside the hall box
  }
  b.gable(0, GABLE_Y, -2.2, p.w + 1, GABLE_H, 8, PORTAL_ROOF, { axis: 'z', overhang: 0.8, end: TIMBER });
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = footY(ctx);
  b.prism(MALL, foot, ROOF_Y - FASCIA, WALL, { top: false });
  b.prism(MALL, ROOF_Y - FASCIA, ROOF_Y, FASCIA_C, { top: ROOF });
  if (!far) {
    // store fronts on the long walls
    const ccw = (() => {
      let s = 0;
      for (let i = 0; i < MALL.length; i++) {
        const p = MALL[i];
        const q = MALL[(i + 1) % MALL.length];
        s += p[0] * q[1] - q[0] * p[1];
      }
      return s < 0;
    })();
    for (let i = 0; i < MALL.length; i++) {
      const p = MALL[i];
      const q = MALL[(i + 1) % MALL.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 24) continue;
      const [a, e] = ccw ? [p, q] : [q, p];
      b.windowWall(a, e, 0.6, 4.6, FASCIA_C, { style: 'curtain', cols: Math.max(1, Math.round(len / 6)), rows: 1, lit: 0.5, seed: i });
    }
    // roof plant on a grid, only well inside the outline
    let k = 0;
    for (let x = -260; x <= 260 && k < 40; x += 52) {
      for (let z = -240; z <= 300 && k < 40; z += 47) {
        const ok = [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]].every(([dx, dz]) => inside(MALL, x + dx, z + dz));
        if (ok) {
          b.box(x, ROOF_Y, z, 7 + (k % 3) * 2, 2.2, 5 + (k % 2) * 3, PLANT);
          k++;
        }
      }
    }
  }
  for (const p of PORTALS) portal(b, p, foot, far);
  b.bakeAO({ ground: 0, height: 7, base: 0.74 });
  if (!far) {
    for (const p of PORTALS) b.light(p.x + p.n[0] * 6, 7, p.z + p.n[1] * 6, GLOW, 12);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1200, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  const out = [...polyCollider(MALL, f, ROOF_Y)];
  for (const p of PORTALS) {
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    // rotateY(a): x' = x cos a + z sin a, z' = -x sin a + z cos a
    const W = (x, z) => [p.x + x * c + z * s, p.z - x * s + z * c];
    const hw = p.w / 2;
    out.push(...polyCollider([W(-hw, -POCKET), W(hw, -POCKET), W(hw, 0.2), W(-hw, 0.2)], f, HALL_Y));
  }
  return out;
}

export const beacon = { x: 0, y: 30, z: 0 };
