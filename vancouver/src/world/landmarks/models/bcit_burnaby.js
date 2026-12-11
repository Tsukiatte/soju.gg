// BCIT Burnaby campus core (British Columbia Institute of Technology, Willingdon Ave at Goard Way): the SW1
// complex (the big 1960s-80s main building facing Willingdon: a two-storey podium, the long four- to five-storey
// spine and wings, a glazed stair tower at its north-west corner by the Goard Way entrance), SE2 (library and
// Great Hall: a two-storey block with a long glazed roof light) and SE12 (the long four-storey teaching block),
// plus the campus entrance sign wall on the Willingdon verge at Goard Way, three flagpoles and lamps.
// Outlines: the generic LiDAR outlines these parts replace (tools/lm_footprints.mjs, group 7 of tile 11_13 and
// majors 233 / 239), heights from their LiDAR values. Model in world axes, origin = world (-9630, -4530).
// Lettering: plain block letters only (BCIT and the full name), no logo.
import { Builder, polyCollider } from '../kit.js';
import { addText } from '../lettering.js';
import { COL, groundFn, toLocal, simplify, polySpan, block, signWall, flagpole, lamp, tree, faceGround, outwardEdges } from './_col_kit.js';

export const id = 'bcit_burnaby';

const OX = -9630;
const OZ = -4530;
const L = (ring) => toLocal(ring, OX, OZ);

const CONCRETE = 0xd2ccbf;
const CONCRETE2 = 0xc3bcae;
const ROOF = 0x8c8c88;
const GLASS = 0x34424e;
const BLUE = 0x1d4f8c; // institute blue, plain paint on the stair-tower frame and the sign wall
const LIGHT_GLASS = 0x7fa3b8;

// ---- outlines (world metres) --------------------------------------------------------------------------------
const SW1_PODIUM = L([[-9671.9, -4493.1], [-9672.2, -4468.4], [-9669.1, -4468.4], [-9669.1, -4465.1], [-9659.4, -4465], [-9659.3, -4468.2], [-9656.2, -4468.2], [-9655.9, -4493], [-9662.5, -4493.1], [-9662.4, -4495.8], [-9656.9, -4495.7], [-9656.9, -4499], [-9652.2, -4499], [-9652.2, -4505.5], [-9615.9, -4505.2], [-9615.8, -4516.9], [-9627.2, -4516.9], [-9627.2, -4511.2], [-9652.2, -4511.4], [-9652.1, -4522.6], [-9648.5, -4522.6], [-9648.4, -4526.7], [-9615.3, -4526.4], [-9614.7, -4586.6], [-9634.2, -4586.8], [-9634.3, -4582.4], [-9651.9, -4582.4], [-9651.7, -4609.4], [-9656.7, -4609.4], [-9656.7, -4612.9], [-9665.1, -4612.9], [-9665.1, -4610], [-9674.6, -4610.1], [-9674.7, -4594.4], [-9714.1, -4594.8], [-9732.2, -4597.7], [-9735.8, -4596.7], [-9737.2, -4594.1], [-9733.7, -4568.8], [-9732.7, -4568.9], [-9732.6, -4513.7], [-9717.7, -4514.4], [-9717.6, -4517.2], [-9714.6, -4517.2], [-9714.6, -4515.1], [-9675.1, -4515.1], [-9675.2, -4498.9], [-9665.7, -4498.9], [-9665.7, -4493.1]]);
const SW1_SPINE = L([[-9675.2, -4498.9], [-9665.7, -4498.9], [-9665.7, -4495.8], [-9656.9, -4495.7], [-9656.9, -4499], [-9652.2, -4499], [-9652, -4549.7], [-9643.1, -4549.7], [-9643.1, -4558.9], [-9652, -4558.9], [-9651.7, -4609.4], [-9656.7, -4609.4], [-9656.7, -4612.9], [-9665.1, -4612.9], [-9665.1, -4610], [-9674.6, -4610.1]]);
const SW1_TOWER = L([[-9651.9, -4591.1], [-9674.8, -4591.2], [-9675.2, -4498.9], [-9665.7, -4498.9], [-9665.7, -4495.8], [-9656.9, -4495.7], [-9656.9, -4499], [-9652.2, -4499]]);
const SW1_NORTH = L([[-9674.7, -4594.9], [-9651.7, -4594.7], [-9651.7, -4609.4], [-9656.7, -4609.4], [-9656.7, -4612.9], [-9665.1, -4612.9], [-9665.1, -4610], [-9674.6, -4610.1]]);
const SW1_SOUTH = L([[-9669.1, -4465.1], [-9659.4, -4465], [-9659.3, -4468.2], [-9656.2, -4468.2], [-9655.9, -4493], [-9662.5, -4493.1], [-9662.4, -4495.8], [-9665.7, -4495.8], [-9665.7, -4493.1], [-9671.9, -4493.1], [-9672.2, -4468.4], [-9669.1, -4468.4]]);
const SW1_WEST = L([[-9714.6, -4515.1], [-9675.1, -4515.1], [-9675.1, -4532.1], [-9686.4, -4532], [-9686.4, -4534.5], [-9714.2, -4534.5], [-9714.2, -4523.9], [-9717.7, -4523.9], [-9717.6, -4517.2], [-9714.6, -4517.2]]);
// east edge pulled in from x = -9512 to -9518.5: a 6 m service drive ends against it at (-9514, -4609)
const SE2 = L([[-9543.2, -4569.7], [-9518.5, -4569.5], [-9518.5, -4622.2], [-9530.7, -4622.3], [-9530.7, -4620.9], [-9534.9, -4620.9], [-9534.9, -4624.4], [-9543, -4624.5], [-9543, -4626.1], [-9565.4, -4626.2], [-9565.4, -4630.1], [-9567.4, -4630.1], [-9567.2, -4637.4], [-9590.6, -4635.6], [-9590.6, -4632.1], [-9602.1, -4632.2], [-9602.2, -4626.4], [-9603.7, -4626.4], [-9604.1, -4580.2], [-9602.7, -4580.2], [-9602.7, -4574.2], [-9582.7, -4574.1], [-9582.7, -4582.7], [-9580.5, -4582.7], [-9580.5, -4581.1], [-9567.5, -4581.1], [-9567.6, -4575.2], [-9543.1, -4575]]);
const SE12 = L([[-9600.6, -4404.4], [-9600.6, -4385.8], [-9576.4, -4385.4], [-9576.2, -4455.1], [-9574.4, -4454], [-9571.6, -4453.9], [-9571.6, -4459.7], [-9573.2, -4461], [-9576, -4461], [-9576.4, -4500.6], [-9589.6, -4500.4], [-9589.4, -4502.8], [-9590.7, -4504.1], [-9596.8, -4504.2], [-9596.8, -4501.7], [-9595.6, -4500.3], [-9600, -4500.3], [-9600.3, -4454.1], [-9604.6, -4454.1], [-9604.5, -4451.6], [-9600.4, -4451.5], [-9600.7, -4410.2], [-9603.6, -4410.2], [-9605, -4408.9], [-9605.3, -4402.9], [-9602.3, -4403.1]]);

// stair tower at the north-west corner of SW1 (local box), sign wall on the Willingdon verge at Goard Way
const STAIR = { x: -9731 - OX, z: -4600.2 - OZ, w: 6, d: 6, h: 21.5 };
const SIGN = { x: -9763 - OX, z: -4628 - OZ, bearing: 300, len: 11 };
const FLAGS = [[-9762, -4617], [-9759, -4613.5], [-9756, -4610]].map(([x, z]) => [x - OX, z - OZ]);

// heights above the SW1 base ground (LiDAR: podium group, spine 12.8, tower 19.4, north block 18.8, south 16.4)
const H = { podium: 8.2, spine: 12.8, tower: 19.4, north: 18.8, south: 16.4, west: 13.2, se2: 11.6, se12: 15.8 };

function base(ctx) {
  const g = groundFn(ctx);
  return polySpan(g, SW1_PODIUM).mid;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const g0 = base(ctx);
  const tol = detailed ? 0.6 : 5;
  const S = (r) => simplify(r, tol);

  // ---- SW1 ------------------------------------------------------------------------------------------------
  const podiumTop = g0 + H.podium;
  // podium: ribbon windows on every face except the Willingdon face, which gets a ground-floor band under
  // the BCIT letters (west face x = -9732.6 world)
  const westFace = (a, c) => Math.abs(a[0] - (-9732.6 - OX)) < 0.5 && Math.abs(c[0] - (-9732.6 - OX)) < 0.5;
  if (detailed) {
    const pod = S(SW1_PODIUM);
    b.prism(pod, polySpan(g, pod).lo - 3, podiumTop, CONCRETE, { top: ROOF });
    let seed = 1;
    for (const [a, c, len] of outwardEdges(pod, 4)) {
      const gy = faceGround(g, a, c);
      const y0 = gy + 0.7;
      const y1 = westFace(a, c) ? Math.min(podiumTop - 4.4, gy + 4.2) : podiumTop - 0.9;
      if (y1 - y0 < 1.6) continue;
      b.windowWall(a, c, y0, y1, CONCRETE, { style: 'punched', cols: Math.max(1, Math.round(len / 2.6)), rows: Math.max(1, Math.round((y1 - y0) / 3.8)), lit: 0.5, seed: seed++ });
    }
    // BCIT in raised letters on the Willingdon face, lit at night
    addText(b, 'BCIT', { x: -9732.6 - OX, y: podiumTop - 0.7, z: -4541 - OZ, facing: 270, valign: 'top', height: 2.6, depth: 0.25, proud: 0.12, color: BLUE, sideColor: 0x163d6c, glow: [0.85, 0.9, 1.0] });
  } else {
    b.prism(S(SW1_PODIUM), g0 - 4, podiumTop, CONCRETE, { top: ROOF });
  }
  const up = (poly, y0, y1, color, seed, style = 'ribbon') => {
    if (detailed) block(b, g, S(poly), y1, { foot: y0, y0: y0 + 0.6, wall: color, roof: ROOF, glass: GLASS, seed, style, bay: style === 'punched' ? 2.6 : 3.2, rows: Math.max(1, Math.round((y1 - y0 - 1.6) / 3.8)) });
    else b.prism(S(poly), y0, y1, color, { top: ROOF });
  };
  up(SW1_SPINE, podiumTop, g0 + H.spine, CONCRETE, 40);
  up(SW1_WEST, podiumTop, g0 + H.west, CONCRETE2, 60, 'punched');
  up(SW1_SOUTH, podiumTop, g0 + H.south, CONCRETE2, 70, 'punched');
  up(SW1_TOWER, g0 + H.spine, g0 + H.tower, CONCRETE, 80);
  up(SW1_NORTH, g0 + H.spine, g0 + H.north, CONCRETE2, 90);

  // glazed stair tower (blue frame, light glass, lit at night)
  const sg = g(STAIR.x, STAIR.z);
  const sLo = Math.min(sg, g(STAIR.x - 3, STAIR.z - 3), g(STAIR.x + 3, STAIR.z + 3)) - 1.5;
  const sTop = g0 + STAIR.h;
  b.box(STAIR.x, sLo, STAIR.z, STAIR.w, sTop - sLo, STAIR.d, BLUE, { top: 0x2c3036 });
  if (detailed) {
    const x0 = STAIR.x - STAIR.w / 2;
    const x1 = STAIR.x + STAIR.w / 2;
    const z0 = STAIR.z - STAIR.d / 2;
    const z1 = STAIR.z + STAIR.d / 2;
    const gyN = Math.max(g(x0, z0 - 0.5), g(x1, z0 - 0.5));
    const gyW = Math.max(g(x0 - 0.5, z0), g(x0 - 0.5, z1));
    // north and west faces: full-height curtain glass in a blue frame (the corner shows from the road)
    b.windowWall([x1 - 0.4, z0], [x0 + 0.4, z0], gyN + 0.5, sTop - 0.8, LIGHT_GLASS, { style: 'curtain', cols: 3, rows: 7, lit: 0.85, seed: 3 });
    b.windowWall([x0, z0 + 0.4], [x0, z1 - 0.4], gyW + 0.5, sTop - 0.8, LIGHT_GLASS, { style: 'curtain', cols: 3, rows: 7, lit: 0.85, seed: 4 });
    b.box(STAIR.x, sTop, STAIR.z, STAIR.w + 0.6, 0.5, STAIR.d + 0.6, BLUE, { top: 0x2c3036, bottom: true });
    // entrance canopy at the foot of the tower, facing Goard Way
    const cy = gyN + 3.4;
    b.box(STAIR.x + 6, cy, STAIR.z - 4.2, 10, 0.35, 3.0, 0xe4e6e8, { bottom: true });
    for (const dx of [2, 10]) b.box(STAIR.x + dx, cy - 3.8, STAIR.z - 5.2, 0.22, 3.8, 0.22, COL.steel);
    b.light(STAIR.x + 6, cy - 0.3, STAIR.z - 4.5, COL.lamp, 3);
  }

  // ---- SE2: library / Great Hall ----------------------------------------------------------------------
  const se2Span = polySpan(g, SE2);
  const se2Top = se2Span.mid + H.se2;
  if (detailed) {
    block(b, g, S(SE2), se2Top, { wall: 0xcfc6b5, roof: ROOF, glass: GLASS, seed: 100, style: 'punched', bay: 2.6 });
  } else b.prism(S(SE2), se2Span.lo - 3, se2Top, 0xcfc6b5, { top: ROOF });
  // long glazed roof light along the Great Hall (east-west), gable of glass on a low curb
  const rlx = -9560 - OX;
  const rlz = -4600 - OZ;
  b.box(rlx, se2Top, rlz, 44, 0.6, 9.4, 0xb9b2a4, { top: 0x9c978e });
  b.gable(rlx, se2Top + 0.6, rlz, 43, 2.6, 8.6, COL.glassRoof, { emissive: detailed ? [0.35, 0.42, 0.45] : undefined });

  // ---- SE12 ---------------------------------------------------------------------------------------------
  const se12Span = polySpan(g, SE12);
  const se12Top = se12Span.mid + H.se12;
  if (detailed) {
    block(b, g, S(SE12), se12Top, { wall: CONCRETE2, roof: ROOF, glass: GLASS, seed: 130, style: 'punched', bay: 2.8 });
    b.box(-9588.5 - OX, se12Top, -4440 - OZ, 14, 2.2, 10, 0xa9a69f); // rooftop plant room
  } else b.prism(S(SE12), se12Span.lo - 3, se12Top, CONCRETE2, { top: ROOF });

  // ---- entrance: sign wall, flagpoles, lamps, trees ---------------------------------------------------
  if (detailed) {
    signWall(b, g, SIGN.x, SIGN.z, SIGN.bearing, [
      { text: 'BCIT', height: 1.05, gap: 0.45 },
      { text: 'BRITISH COLUMBIA INSTITUTE', height: 0.3, gap: 0.5 },
      { text: 'OF TECHNOLOGY', height: 0.3 },
    ], { len: SIGN.len, h: 2.7, t: 0.7, wall: BLUE, cap: 0xdfe3e6, plinth: 0x9a958c, back: [{ text: 'BCIT', height: 1.05 }] });
    const flagC = [BLUE, 0xf2f2ee, 0xc8352e];
    FLAGS.forEach(([x, z], i) => flagpole(b, g, x, z, 10.5, flagC[i], 30));
    for (const [x, z] of [[-9758, -4560], [-9758, -4520], [-9725, -4606], [-9700, -4603]]) lamp(b, g, x - OX, z - OZ);
    for (const [x, z, h] of [[-9768, -4615, 8], [-9756, -4636, 7], [-9768, -4640, 7.5]]) tree(b, g, x - OX, z - OZ, h);
  } else {
    const s = SIGN;
    b.save().translate(s.x, g(s.x, s.z) - 0.6, s.z).yaw((s.bearing * Math.PI) / 180);
    b.box(0, 0, 0, s.len, 3.6, 0.8, BLUE);
    b.restore();
  }

  b.bakeAO({ ground: g0, height: 8, base: 0.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(base(ctx) * 4));
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const g0 = base(ctx);
  const out = [];
  const col = (poly, top) => out.push(...polyCollider(simplify(poly, 0.6), polySpan(g, poly).lo - 3, top));
  col(SW1_PODIUM, g0 + H.podium);
  col(SE2, polySpan(g, SE2).mid + H.se2);
  col(SE12, polySpan(g, SE12).mid + H.se12);
  const s = STAIR;
  out.push(...polyCollider([[s.x - s.w / 2, s.z - s.d / 2], [s.x + s.w / 2, s.z - s.d / 2], [s.x + s.w / 2, s.z + s.d / 2], [s.x - s.w / 2, s.z + s.d / 2]], g(s.x, s.z) - 3, g0 + s.h));
  // sign wall (rotated rectangle)
  const r = (SIGN.bearing * Math.PI) / 180;
  const ux = Math.cos(r);
  const uz = Math.sin(r);
  const fx = Math.sin(r) * 0.55;
  const fz = -Math.cos(r) * 0.55;
  const hl = SIGN.len / 2 + 0.3;
  const sp = [[-hl, -1], [hl, -1], [hl, 1], [-hl, 1]].map(([u, f]) => [SIGN.x + ux * u + fx * f, SIGN.z + uz * u + fz * f]);
  out.push(...polyCollider(sp, g(SIGN.x, SIGN.z) - 2, g(SIGN.x, SIGN.z) + 3));
  return out;
}

export const beacon = { x: -45, y: 28, z: -20 };
