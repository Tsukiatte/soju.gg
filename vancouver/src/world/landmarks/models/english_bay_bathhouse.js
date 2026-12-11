// English Bay Bathhouse (1931), Beach Avenue at English Bay Beach: the long, low cream concrete bathhouse built into
// the bank between Beach Ave and the sand. Its roof is a public terrace at sidewalk level (OSM: a layer-1 pedestrian
// area on the same outline); the beach facade is one storey of changing-room doors and high windows between
// pilasters, with a raised art-deco centre pavilion carrying the name, and a stair down to the sand at the north end.
// Two white lifeguard towers stand on the sand in front of it.
// Built on the generic outline it replaces (major 6_11:0:210, LiDAR 3-5 m over the beach). The building runs
// 7.8 deg east of north; the model works in a frame along it: local x = inland from the beach face, local -z = north.
// Sign: ENGLISH BAY in raised block letters on the centre pavilion's parapet, facing the beach (west).
// From memory / unsure: the facade rhythm, the pavilion shape, the exact wording of the lettering on the real
// building (the brief's ENGLISH BAY is used), the lifeguard tower design and positions, the stair position.
// World axes for the outline (+x east, +z south). Origin = world (-19877, -8456).
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'english_bay_bathhouse';

const OX = -19877;
const OZ = -8456;
const L = (p) => [+(p[0] - OX).toFixed(2), +(p[1] - OZ).toFixed(2)];
const POLY = [[-19888, -8410.7], [-19878.5, -8409.5], [-19877.4, -8418.1], [-19882, -8418.7], [-19881.6, -8421.7], [-19876.9, -8421.1],
  [-19867.9, -8487.4], [-19871.8, -8487.9], [-19871.5, -8490], [-19867.5, -8489.4], [-19866.1, -8500.1],
  [-19875.6, -8501.4]].map(L);
// building frame: origin on the beach face half way along, rotation so that local -z = the building's north end
const W0 = L([(-19888 - 19875.6) / 2, (-8410.7 - 8501.4) / 2]);
const ROT = -0.1359;
const HALF = 45.75; // half length along the beach face
const DEPTH = 9.6;
const PAV = { z0: -7, z1: 7, out: 1.2, up: 1.9 }; // centre pavilion: along-extent, projection, height over the roof
// lifeguard towers on the sand (world), facing the water (west)
const TOWERS = [L([-19925, -8440]), L([-19918, -8492])];
// grass bank against the street wall (local x from the wall towards Beach Ave), split by the stair at z = 0;
// the bank runs the whole street face (end walls at local z +-45.77) and fills the two shallow notches in it (its
// inner face at local x 4.6 is inside the building elsewhere); its end caps stand 0.3 m inside the end walls
const BANK = { run: 5.0, under: 0.35, gap: 3.4, inner: 4.6 };
const BANK_Z = [[-45.45, -BANK.gap / 2], [BANK.gap / 2, 45.45]];

const CREAM = 0xe4dac2;
const CREAM_DK = 0xcdbf9f;
const PAVE = 0xb6afa2;
const TRIM = 0x3f6f78;
const WHITE = 0xf2f1ec;
const RED = 0xc23a2e;
const WOOD = 0x9a7650;
const STEEL = 0x4b4f54;
const LETTER = 0x2f5560;
const GRASS = 0x6f9650;
const LAMP = [1.0, 0.9, 0.72];
const WARM = [1.0, 0.82, 0.55];

const toW = (x, z) => [W0[0] + x * Math.cos(ROT) + z * Math.sin(ROT), W0[1] - x * Math.sin(ROT) + z * Math.cos(ROT)];

function levels(ctx) {
  let lo = Infinity;
  let east = -Infinity;
  let beach = Infinity;
  let beachHi = -Infinity;
  for (const p of POLY) lo = Math.min(lo, ctx.heightAt(p[0], p[1]));
  for (let z = -HALF; z <= HALF; z += 7) {
    east = Math.max(east, ctx.heightAt(...toW(DEPTH + 1.5, z)));
    beach = Math.min(beach, ctx.heightAt(...toW(-2, z)));
    beachHi = Math.max(beachHi, ctx.heightAt(...toW(-2, z)));
    lo = Math.min(lo, ctx.heightAt(...toW(-1, z)));
  }
  // the roof terrace meets the Beach Ave side 0.2 m over the highest ground along its inland edge; the map's terrain
  // has no bank here (the beach is barely lower than the street), so the terrace is kept at least 4 m over the sand
  // and the street side shows a storey of its own
  let toe = Infinity;
  for (let z = BANK_Z[0][0]; z <= BANK_Z[1][1]; z += 3) toe = Math.min(toe, ctx.heightAt(...toW(DEPTH + BANK.run, z)), ctx.heightAt(...toW(DEPTH + 0.2, z)));
  const stairFoot = Math.max(ctx.heightAt(...toW(DEPTH + BANK.run + 0.3, 0)), ctx.heightAt(...toW(DEPTH + BANK.run + 1.0, 0))) - 0.05;
  return { foot: lo - 2, roof: Math.max(east + 0.2, beachHi + 4.0), east, beach, toe: toe - 0.4, stairFoot };
}

function construct(ctx, detailed) {
  const b = new Builder();
  const lv = levels(ctx);
  b.prism(POLY, lv.foot, lv.roof, CREAM, { top: PAVE });
  b.save().translate(W0[0], 0, W0[1]).rotateY(ROT);
  // centre pavilion: projects from the beach face and rises over the terrace in two steps
  b.box(-PAV.out / 2 + 0.3, lv.foot, (PAV.z0 + PAV.z1) / 2, PAV.out + 0.6, lv.roof + PAV.up - lv.foot, PAV.z1 - PAV.z0, CREAM, { top: CREAM_DK });
  b.box(-PAV.out / 2 + 0.5, lv.roof + PAV.up - 0.2, 0, PAV.out, 1.0, 6, CREAM, { top: CREAM_DK });
  // street side: the real terrace is set into a bank at sidewalk level; the map's ground is flat here, so a grass
  // bank is built against the inland wall up to just under the terrace edge, cut in the middle by a stair from the
  // Beach Ave sidewalk up to the terrace
  for (const [z0, z1] of BANK_Z) {
    const top = lv.roof - BANK.under;
    b.extrudeXY([[BANK.inner, lv.toe], [DEPTH + BANK.run, lv.toe], [DEPTH + 0.2, top], [BANK.inner, top]], z0, z1, GRASS, { top: GRASS });
    // concrete cheek walls finish both ends of each bank (no bare green wedge): 0.32 m thick, 0.15 m proud of the
    // grass slope; each one encloses the bank's end face, so no two faces share a plane
    for (const [c0, c1] of [[z0 - 0.17, z0 + 0.15], [z1 - 0.15, z1 + 0.17]]) {
      b.extrudeXY([[BANK.inner + 0.1, lv.toe - 0.1], [DEPTH + BANK.run + 0.16, lv.toe - 0.1], [DEPTH + 0.32, top + 0.15], [BANK.inner + 0.1, top + 0.15]], c0, c1, CREAM_DK, { top: CREAM_DK });
    }
  }
  if (detailed) {
    const rise = lv.roof - 0.05 - lv.stairFoot;
    b.stairs(DEPTH + BANK.run / 2 + 0.15, lv.stairFoot, 0, BANK.gap - 0.2, rise, BANK.run + 0.3, Math.max(6, Math.round(rise / 0.17)), CREAM_DK, { rotY: Math.PI / 2 });
    // railing along the terrace's street edge, open at the stair
    for (const [z0, z1] of BANK_Z) b.railing([[DEPTH - 0.3, lv.roof, z0 + 0.3], [DEPTH - 0.3, lv.roof, z1 - 0.3]], 1.05, STEEL, { post: 3, size: 0.06 });
  }
  if (detailed) {
    // high windows and doors on the beach face, in the bays between the pilasters (pavilion bay left out)
    const bays = 14;
    const bw = (2 * HALF) / bays;
    for (let k = 0; k < bays; k++) {
      const z0 = -HALF + k * bw;
      const z1 = z0 + bw;
      if (z1 > PAV.z0 - 0.3 && z0 < PAV.z1 + 0.3) continue;
      const g = Math.max(ctx.heightAt(...toW(-1, z0)), ctx.heightAt(...toW(-1, z1)), ctx.heightAt(...toW(-1, (z0 + z1) / 2)));
      if (lv.roof - 1.0 - (g + 0.1) < 2.2) continue;
      b.windowWall([0, z0 + 0.5], [0, z1 - 0.5], g + 0.1, lv.roof - 0.9, TRIM, { style: 'curtain', cols: 3, rows: 1, lit: 0.45, seed: k });
    }
    // pilasters (0.3 m proud) and a cornice band along the beach face
    for (let k = 0; k <= bays; k++) {
      const z = -HALF + k * bw;
      if (z > PAV.z0 - 0.5 && z < PAV.z1 + 0.5) continue;
      b.box(-0.15, lv.foot, z, 0.6, lv.roof + 0.25 - lv.foot, 0.7, CREAM_DK, { top: CREAM_DK });
    }
    // pavilion: door and a tall window either side, ribs on its face
    const gp = ctx.heightAt(...toW(-PAV.out - 1, 0));
    b.windowWall([-PAV.out, -2], [-PAV.out, 2], gp + 0.1, lv.roof - 0.4, TRIM, { style: 'curtain', cols: 2, rows: 1, lit: 0.8, seed: 31 });
    for (const s of [-1, 1]) {
      b.windowWall([-PAV.out, s < 0 ? -6 : 3.8], [-PAV.out, s < 0 ? -3.8 : 6], gp + 1.6, lv.roof - 0.4, TRIM, { style: 'punched', cols: 1, rows: 2, lit: 0.7, seed: 33 + s });
      b.box(-PAV.out - 0.12, lv.foot, s * 2.9, 0.3, lv.roof - 0.1 - lv.foot, 0.45, CREAM_DK, { top: CREAM_DK });
    }
    // name on the pavilion parapet, facing the beach (the face is at local x = -PAV.out)
    b.restore();
    const face = toW(-PAV.out, 0);
    addText(b, 'ENGLISH BAY', { x: face[0], z: face[1], y: lv.roof + 0.95, facing: (270 - (ROT * 180) / Math.PI + 360) % 360, height: 0.85, color: LETTER, sideColor: 0x24434c, glow: [0.6, 0.85, 0.9], depth: 0.1, proud: 0.12, maxWidth: 12.6 });
    b.save().translate(W0[0], 0, W0[1]).rotateY(ROT);
    // terrace: low parapet along the beach edge, lamp posts
    b.box(0.125, lv.roof - 0.3, -HALF / 2 - PAV.z1 / 2 - 0.2, 0.45, 1.25, HALF - PAV.z1 - 0.4, CREAM_DK, { top: CREAM_DK });
    b.box(0.125, lv.roof - 0.3, HALF / 2 - PAV.z0 / 2 + 0.2, 0.45, 1.25, HALF + PAV.z0 - 0.4, CREAM_DK, { top: CREAM_DK });
    for (const z of [-36, -20, 20, 36]) {
      b.cylinder(1.2, lv.roof - 0.1, z, 0.08, 0.07, 4.2, STEEL, { n: 6 });
      b.box(1.2, lv.roof + 4.1, z, 0.45, 0.3, 0.45, STEEL, { emissive: [0.9, 0.82, 0.6] });
      b.light(1.2, lv.roof + 4.0, z, LAMP, 4);
    }
    for (const z of [-30, -12, 12, 30]) b.light(-0.8, lv.roof - 1.2, z, WARM, 2.2);
    // stair from the terrace's north end down to the sand, against the end wall, beach side
    const gs = ctx.heightAt(...toW(1.4, -HALF - 5));
    const rise = lv.roof - gs;
    if (rise > 1.2) {
      const steps = Math.max(4, Math.round(rise / 0.18));
      const run = steps * 0.3;
      b.stairs(1.4, gs - 0.05, -HALF - run / 2, 2.6, rise - 0.01, run, steps, CREAM_DK, { rotY: Math.PI });
      b.box(-0.05, gs - 0.5, -HALF - run / 2, 0.3, rise + 1.4, run, CREAM, { top: CREAM_DK });
    }
  }
  b.restore();
  if (detailed) for (const t of TOWERS) lifeguard(b, ctx, t);
  b.bakeAO({ ground: lv.foot + 2, height: 3, base: 0.8 });
  return b.toObject(detailed ? id : id + ':far');
}

/** white lifeguard tower: four legs, a deck with a red rail and a small roof, ladder at the back */
function lifeguard(b, ctx, p) {
  const g = ctx.heightAt(p[0], p[1]);
  if ((ctx.groundY ?? 0) + g < 0.4) return; // heightAt is relative to the origin: no tower where the sand is at sea level
  b.save().translate(p[0], g - 0.3, p[1]).yaw((270 * Math.PI) / 180);
  for (const sx of [-0.9, 0.9]) for (const sz of [-0.9, 0.9]) b.tube([sx, 0, sz], [sx * 0.75, 2.4, sz * 0.75], 0.09, WHITE, { n: 4 });
  b.box(0, 2.4, 0, 1.9, 0.18, 1.9, WOOD, { top: WOOD, bottom: true });
  b.box(0, 2.58, -0.85, 1.9, 0.9, 0.16, RED, { top: RED });
  for (const sx of [-0.88, 0.88]) b.box(sx, 2.58, 0, 0.14, 0.9, 1.6, WHITE, { top: WHITE });
  for (const sx of [-0.85, 0.85]) b.tube([sx, 2.58, 0.85], [sx, 4.0, 0.85], 0.06, WHITE, { n: 4 });
  b.box(0, 3.95, 0.1, 2.3, 0.14, 2.2, WHITE, { top: RED, bottom: true });
  b.beam([0, 0, 1.9], [0, 2.4, 0.9], 0.6, 0.1, WOOD, { up: [0, 1, 1], caps: true });
  b.restore();
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 550,
  far: (ctx) => construct(ctx, false),
};

export function colliders(ctx) {
  const lv = levels(ctx);
  const out = [...polyCollider(POLY, lv.foot, lv.roof + 1)];
  for (const t of TOWERS) {
    const g = ctx.heightAt(t[0], t[1]);
    if ((ctx.groundY ?? 0) + g >= 0.4) out.push(...circleCollider(t[0], t[1], 1.0, g - 1, g + 2.4, 6));
  }
  return out;
}

export function signature(ctx) {
  const lv = levels(ctx);
  return [lv.foot, lv.roof].map((v) => Math.round(v * 4)).join(',');
}

export const beacon = { x: W0[0] - 3, y: 12, z: W0[1] };
