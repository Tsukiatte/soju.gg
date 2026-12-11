// Park Royal (West Vancouver): the shopping centre on both sides of Marine Drive west of Taylor Way.
// Model in world axes (no `yaw`). This landmark DRESSES the generic LiDAR buildings, it does not replace them:
// both mall blocks carry rooftop parking with ramps and the parking overpass over Marine Drive, and those
// decks / ramps are road edges drawn by the road system (cls 6, BRIDGE flag, y 11.6 - 12.2), and Main Street
// runs through the south block (the buildings pipeline cut the carriageway out of the generic record). A
// hand-made solid would sit on those roads, so the generic volumes stay and this model adds what makes the
// place read as Park Royal from the street: glazed entrances with canopies and name bands on the mall walls,
// big raised PARK ROYAL letters, anchor words (generic words only), blue P signs at the parking, rooftop plant
// and a skylight ridge, and two double-sided PARK ROYAL pylons beside Marine Drive (one on each side, read by
// both directions). Plain block letters only; no logos.
//
// Walls (world metres, outer rings from tools/lm_footprints.mjs): North mall major:6_9:0:55 (h 12.4 m),
// south mall major:6_9:0:72 (h 10.3 m). Letters stand 0.3 m proud of the ring lines.
import { Builder, boxCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { MALL_SIGN, entrance, pSign, pylon, roofUnits, genericRoof, groundSpan } from './_mlb_mall.js';

export const id = 'park_royal';

const OX = -19520;
const OZ = -12960;
const L = (x, z) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)];

const C = { ...MALL_SIGN, band: 0x24312b, glow: [1.0, 0.9, 0.72] };
const WALL_LETTER = 0x23463a;
const SKY = 0x8fbccc;

// north mall outer ring (major:6_9:0:55), world
const RING_N = [[-19631.2, -13092.1], [-19630.8, -13077.1], [-19530.1, -13076.5], [-19529.9, -13074.4], [-19527.6, -13071.7],
  [-19522.9, -13071.9], [-19519.8, -13074.6], [-19519.9, -13076.1], [-19497.4, -13076.6], [-19413.8, -13076.1], [-19413.7, -13078.9],
  [-19362.8, -13077.9], [-19334.2, -13077.9], [-19334.4, -13206.1], [-19354.2, -13206.5], [-19354.3, -13217.2], [-19357.4, -13217.4],
  [-19360.3, -13214.2], [-19360.2, -13206.6], [-19410.9, -13206.7], [-19410.7, -13199.2], [-19430.6, -13199.2], [-19430.6, -13148.5],
  [-19435.1, -13149.6], [-19453.5, -13148.4], [-19453.6, -13154.9], [-19461.6, -13154.6], [-19467.7, -13158.2], [-19453.3, -13179.3],
  [-19461.3, -13184.8], [-19465.9, -13178.9], [-19470.4, -13181.2], [-19477.7, -13167.9], [-19502, -13168.3], [-19502.1, -13163.6],
  [-19519.1, -13163.7], [-19518.9, -13172.4], [-19592.4, -13172.9], [-19592.4, -13178.6], [-19599.4, -13178.6], [-19599.2, -13174.5],
  [-19602.7, -13174.7], [-19602.6, -13178.7], [-19605.1, -13178.7], [-19605.1, -13179.2], [-19614.6, -13179.2], [-19665.3, -13162.4],
  [-19663.7, -13158], [-19692.8, -13148.7], [-19704.7, -13125.6], [-19642.2, -13093.7], [-19639.7, -13095.1], [-19636.4, -13093.9],
  [-19636.9, -13092.6], [-19636.4, -13090.7], [-19634.4, -13089.6], [-19632.2, -13090.2]].map(([x, z]) => L(x, z));
// south mall outer ring (major:6_9:0:72), world, only used for its roof height and the roof plant test
const RING_S = [[-19675.3, -12771.2], [-19658.3, -12770.6], [-19658.3, -12766.2], [-19642.3, -12765.7], [-19642.9, -12706.9],
  [-19626.5, -12706.2], [-19498.7, -12705.9], [-19498.7, -12702.7], [-19493.1, -12702.7], [-19493.2, -12670.5], [-19472.6, -12670.6],
  [-19472.4, -12702], [-19422.6, -12701.6], [-19416.7, -12704.9], [-19416.7, -12706.2], [-19400.6, -12705.7], [-19394.7, -12693.9],
  [-19379.2, -12699.2], [-19367.9, -12708.5], [-19308, -12741.9], [-19305.7, -12923.1], [-19308.9, -12922.9], [-19308.9, -12927.1],
  [-19500.3, -12927.6], [-19500.2, -12922], [-19522.2, -12922.2], [-19522.3, -12925], [-19537.9, -12925.5], [-19619.4, -12925.7],
  [-19618.9, -12922.7], [-19640.2, -12922.9], [-19640.7, -12873.8], [-19671.2, -12874.2], [-19675.4, -12867.1], [-19694.3, -12860.6],
  [-19689.1, -12846.2], [-19692.5, -12846.5], [-19691.9, -12766.8], [-19675.5, -12766.6]].map(([x, z]) => L(x, z));

// walls, ends seen from outside with a on the left
// north mall, south face (outside = south, the reader looks north: left = west)
const N_WEST = [L(-19630.8, -13077.1), L(-19530.1, -13076.5)];
const N_MID = [L(-19497.4, -13076.6), L(-19413.8, -13076.1)];
const N_EAST = [L(-19413.7, -13078.9), L(-19362.8, -13077.9)];
// south mall, north face (outside = north, the reader looks south: left = east)
const S_EAST = [L(-19308.9, -12927.1), L(-19500.3, -12927.6)];
// the west half of the south mall's north wall is hidden from Marine Drive behind the shop row
// major:6_9:0:66 (h 7.5, it overlaps the record major:6_9:0:67 that stands 1 m behind its front), so the
// PARK ROYAL SOUTH entrance and name go on that shop row's Marine Drive face (outside = north, left = east)
const S_FRONT = [L(-19551.2, -12987.2), L(-19628.3, -12987.2)];
const RING_66 = [[-19524.1, -12983.7], [-19532.9, -12983.6], [-19532.9, -12989.9], [-19551.3, -12989.9], [-19551.2, -12987.2],
  [-19628.3, -12987.2], [-19628.3, -12980.7], [-19630.7, -12980.7], [-19630.7, -12940.2], [-19619.3, -12940.1], [-19619.2, -12954.7],
  [-19616.2, -12959.2], [-19613.6, -12959.2], [-19613.6, -12951.7], [-19607.6, -12951.7], [-19607.6, -12953.1], [-19531.3, -12953.1],
  [-19524.4, -12959.7]].map(([x, z]) => L(x, z));
// S_FRONT entrance: 14 m wide, centred 27 m east of the face's middle (x -19562.75), east of the pylon and clear of the
// street tree and bus shelter in front of the west half; the name goes on the west half (x -19606.75), above the shelter
const S_FRONT_ENT = { along: -27, w: 14, vw: 8, out: 3, clear: 4.6, bandH: 1.2 };

// pylons beside Marine Drive (kerb clearances from tools/htp_mlb_clear.mjs: 13 m north side, 6 m south side)
const PYLONS = [L(-19585, -13036), L(-19580, -12991.3)];

function construct(ctx, far) {
  const b = new Builder();
  const roofN = genericRoof(ctx, RING_N, 12.4);
  const roofS = genericRoof(ctx, RING_S, 10.3);
  const o = { colors: C, far };
  // north mall: main entrance (west) and east entrance on the Marine Drive side
  entrance(b, ctx, ...N_WEST, { ...o, along: 5, w: 16, vw: 10, out: 3, text: 'PARK ROYAL', cap: 1.0 });
  entrance(b, ctx, ...N_MID, { ...o, along: -2, w: 14, vw: 8, out: 3, text: 'PARK ROYAL NORTH', cap: 0.8 });
  // south mall: two entrances on the face towards Marine Drive
  entrance(b, ctx, ...S_FRONT, { ...o, ...S_FRONT_ENT, text: 'PARK ROYAL SOUTH', cap: 0.75 });
  entrance(b, ctx, ...S_EAST, { ...o, along: 20, w: 14, vw: 8, out: 3, text: 'PARK ROYAL', cap: 1.0 });
  if (!far) {
    const lit = [0.95, 0.92, 0.82];
    const gN = ctx.heightAt(N_WEST[1][0] - 30, N_WEST[1][1] + 2);
    const gS = ctx.heightAt(S_EAST[1][0] + 40, S_EAST[1][1] - 2);
    const yN = Math.min(gN + 6.4, roofN - 1.8);
    const yS = Math.min(gS + 5.0, roofS - 1.6);
    // shop row front: letter centre 4.6 m over the highest ground under them, top >= 0.45 m under its roof
    const yF = Math.min(groundSpan(ctx, L(-19600, -12987.2), L(-19614, -12987.2))[1] + 4.6, genericRoof(ctx, RING_66, 7.5) - 1.4);
    addTextOnWall(b, 'PARK ROYAL', ...N_WEST, { y: yN, height: 2.2, depth: 0.15, proud: 0.3, along: -28, color: WALL_LETTER, glow: lit, margin: 20 });
    addTextOnWall(b, 'FOOD COURT', ...N_MID, { y: yN, height: 1.2, proud: 0.3, along: 24, color: WALL_LETTER, glow: lit, margin: 22 });
    addTextOnWall(b, 'DEPARTMENT STORE', ...N_EAST, { y: yN, height: 1.3, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 4 });
    addTextOnWall(b, 'PARK ROYAL', ...S_FRONT, { y: yF, height: 1.7, depth: 0.15, proud: 0.3, along: 17, color: WALL_LETTER, glow: lit, margin: 2 });
    // MARKET sits in the one stretch of this wall seen from Marine Drive (between the entrance and the generic
    // block major:6_9:0:68, which hides x < -19445); PHARMACY and HOME STORE face the service lane behind
    // the blocks major:6_9:0:84 / 68
    addTextOnWall(b, 'MARKET', ...S_EAST, { y: yS, height: 1.3, proud: 0.3, along: 34, color: WALL_LETTER, glow: lit, margin: 30 });
    addTextOnWall(b, 'PHARMACY', ...S_EAST, { y: yS, height: 1.1, proud: 0.3, along: -62, color: WALL_LETTER, glow: lit, margin: 40 });
    addTextOnWall(b, 'HOME STORE', ...S_EAST, { y: yS, height: 1.1, proud: 0.3, along: 70, color: WALL_LETTER, glow: lit, margin: 40 });
    // blue P signs at the parking ends of both blocks
    pSign(b, ctx, ...N_WEST, 32, 5.6, C);
    pSign(b, ctx, ...S_EAST, -85, 5.2, C);
  }
  // pylons: front faces east (read by westbound drivers), back faces west (eastbound)
  PYLONS.forEach(([x, z], i) => pylon(b, ctx, x, z, 90, 'PARK\nROYAL', {
    colors: C, far, w: 4.4, h: 9.5, cap: 0.95, panelH: 3.6, sub: i === 0 ? 'NORTH' : 'SOUTH', subCap: 0.5 }));
  // rooftop plant and a skylight ridge over the north mall concourse
  roofUnits(b, RING_N, roofN, [[-60, -170, 10, 7], [0, -185, 12, 8], [60, -175, 9, 9], [120, -190, 11, 7], [150, -150, 8, 8],
    [-90, -150, 8, 6]].map(([x, z, w, d]) => [x, z, w, d]));
  roofUnits(b, RING_S, roofS, [[160, 230, 10, 8], [60, 228, 12, 7], [175, 150, 9, 9], [100, 190, 8, 6]]);
  b.ao = false;
  if (!far) {
    // skylight ridge along the concourse, its base 0.5 m inside the roof (no coplanar faces)
    for (const [x0, x1] of [[-95, -15], [5, 85]]) {
      const cx = (x0 + x1) / 2;
      const cz = -150;
      b.box(cx, roofN - 0.5, cz, x1 - x0, 2.1, 5, SKY, { taper: [1, 0.35], emissive: [0.85, 0.78, 0.6] });
    }
  }
  b.ao = true;
  b.bakeAO({ ground: 0, height: 5, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const out = [];
  // vestibules (they stand in front of the generic walls) and the pylon planters
  const tmp = new Builder();
  const vest = [
    entrance(tmp, ctx, ...N_WEST, { far: true, along: 5, w: 16, vw: 10, out: 3 }),
    entrance(tmp, ctx, ...N_MID, { far: true, along: -2, w: 14, vw: 8, out: 3 }),
    entrance(tmp, ctx, ...S_FRONT, { far: true, ...S_FRONT_ENT }),
    entrance(tmp, ctx, ...S_EAST, { far: true, along: 20, w: 14, vw: 8, out: 3 }),
  ];
  for (const [cx, cz, w, d, r] of vest) {
    const g = ctx.heightAt(cx, cz);
    out.push(...boxCollider(cx, cz, w, d, g - 1, g + 3.5, -r));
  }
  for (const [x, z] of PYLONS) {
    const g = ctx.heightAt(x, z);
    out.push(...boxCollider(x, z, 1.5, 5.2, g - 1, g + 9));
  }
  return out;
}

export function signature(ctx) {
  return String(Math.round(genericRoof(ctx, RING_N, 12.4) * 2));
}

export const beacon = { x: -40, y: 22, z: -40 };
