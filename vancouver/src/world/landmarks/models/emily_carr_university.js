// Emily Carr University of Art + Design (520 East 1st Avenue, on the Great Northern Way campus, opened 2017):
// one long white building of four tall studio storeys, wrapped in vertical glass panels whose colours step through
// a palette along the facades, a taller solid white bar along the East 1st Avenue (north) side carrying the name in plain
// block letters, and the big central atrium under a long roof light. A low sign wall stands on the Great Northern
// Way (south) side. Outline: the generic LiDAR parts it replaces (8_12 majors 532 main body 22.5 m, 533 north bar
// 34.3 m, 534 north-west stair block 22.3 m). The colours of the panels are a plain palette chosen for the game,
// not taken from photos. Model in world axes, origin = world (-16200, -6405).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { COL, groundFn, toLocal, simplify, polySpan, block, signWall, lamp, outwardEdges, faceGround } from './_col_kit.js';

export const id = 'emily_carr_university';

const OX = -16200;
const OZ = -6405;
const L = (ring) => toLocal(ring, OX, OZ);

const MAIN = L([[-16114.4, -6428.5], [-16170.2, -6429.2], [-16170.2, -6424.7], [-16175.7, -6424.7], [-16175.7, -6429.2], [-16217.7, -6429.7], [-16217.7, -6424.9], [-16223.6, -6424.9], [-16223.5, -6429.9], [-16244.9, -6430.1], [-16245, -6425.1], [-16252.2, -6425.1], [-16252.2, -6430.2], [-16274.7, -6428.4], [-16272.1, -6403.2], [-16280.1, -6379.4], [-16259.2, -6372.5], [-16256.2, -6381.2], [-16245.2, -6383.7], [-16245.3, -6380.1], [-16223.7, -6379.9], [-16223.7, -6384.3], [-16217.9, -6384.2], [-16217.9, -6379.8], [-16148.2, -6378.9], [-16148.1, -6397.2], [-16125.2, -6397], [-16125.1, -6407.4], [-16114.7, -6407.2]]);
// north bar along East 1st Avenue: only the strip north of the main body's north face (rises from the ground)
const BAR = L([[-16244.8, -6432], [-16244.9, -6430.1], [-16223.5, -6429.9], [-16217.7, -6429.7], [-16175.7, -6429.2], [-16170.2, -6429.2], [-16132.7, -6428.7], [-16132.7, -6433.3], [-16199.2, -6434.1], [-16199.1, -6439.8], [-16215.7, -6440]]);
const STAIR = L([[-16256.2, -6381.2], [-16269.6, -6385.7], [-16272.6, -6377], [-16259.2, -6372.5]]);

const WHITE = 0xeeeeea;
const WHITE2 = 0xdcdcd6;
const ROOF = 0x9a9a96;
const GLASS = 0x3b4a56;
const PALETTE = [0xe8c547, 0xe59a3a, 0xd9583f, 0xc2457a, 0x7a5ca8, 0x3d8fc4, 0x3fa89a, 0x8bbd4a];
const H = { main: 22.5, bar: 34.3, stair: 24 };
const SIGN = { x: -16252 - OX, z: -6334 - OZ, bearing: 180, len: 10 }; // faces Great Northern Way (south)

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const S = (r) => simplify(r, detailed ? 0.4 : 3);
  const mSpan = polySpan(g, MAIN);
  const top = mSpan.mid + H.main;
  const barTop = mSpan.mid + H.bar;

  if (detailed) {
    block(b, g, S(MAIN), top, { wall: WHITE, roof: ROOF, glass: GLASS, style: 'curtain', bay: 2.2, rows: 4, lit: 0.65, seed: 1, sill: 0.4 });
    // north bar: glazed up to the main roof, solid white above (carries the name)
    block(b, g, S(BAR), barTop, { wall: WHITE2, roof: ROOF, glass: GLASS, style: 'curtain', bay: 2.2, rows: 4, lit: 0.65, seed: 40, y1: top - 1.0, sill: 0.4 });
    block(b, g, STAIR, mSpan.mid + H.stair, { foot: top, bands: false, wall: WHITE2, roof: ROOF }); // stair block (inside the main outline) rises over the roof

    // coloured vertical glass panels on the long faces, stepping through the palette along each face
    let k = 0;
    for (const [a, c, len] of outwardEdges(S(MAIN), 12)) {
      const nx = -(c[1] - a[1]) / len;
      const nz = (c[0] - a[0]) / len;
      const gy = faceGround(g, a, c);
      const n = Math.floor(len / 4.4);
      const y0 = gy + 4.6; // above the ground-floor glazing
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const x = a[0] + (c[0] - a[0]) * t + nx * 0.32;
        const z = a[1] + (c[1] - a[1]) * t + nz * 0.32;
        const col = PALETTE[Math.floor((k + i * 0.5) % PALETTE.length)];
        b.save().translate(x, 0, z).rotateY(-Math.atan2(c[1] - a[1], c[0] - a[0]));
        b.box(0, y0, 0, 1.3, top - 1.4 - y0, 0.18, col, { emissive: [0.18, 0.16, 0.12] });
        b.restore();
      }
      k += 3;
    }
    // the name on the solid upper part of the bar along East 1st Avenue (the bar is on the NORTH side: it faces
    // north, a = east end on the reader's left)
    const a = [-16132.7 - OX, -6433.3 - OZ];
    const c = [-16199.2 - OX, -6434.1 - OZ];
    addTextOnWall(b, 'EMILY CARR UNIVERSITY', a, c, { y: top + (barTop - top) / 2, height: 2.4, depth: 0.2, proud: 0.12, color: 0x2b2f33, sideColor: 0x4a5056, glow: [0.95, 0.92, 0.85] });
    // atrium roof light along the middle of the building
    b.box(-16190 - OX, top, -6405 - OZ, 60, 0.5, 8, 0xc9c9c4, { top: 0xb5b5b0 });
    b.gable(-16190 - OX, top + 0.5, -6405 - OZ, 59, 2.2, 7.2, COL.glassRoof);
    b.light(-16175 - OX, top + 1.5, -6405 - OZ, [0.8, 0.85, 0.9], 6);
    b.light(-16205 - OX, top + 1.5, -6405 - OZ, [0.8, 0.85, 0.9], 6);
    // sign wall on the Great Northern Way side, lamps
    signWall(b, g, SIGN.x, SIGN.z, SIGN.bearing, [
      { text: 'EMILY CARR', height: 0.8, gap: 0.4, color: 0x2b2f33 },
      { text: 'UNIVERSITY', height: 0.8, color: 0x2b2f33 },
    ], { len: SIGN.len, h: 2.4, t: 0.7, wall: WHITE, cap: 0xc9c9c4, plinth: 0x8f8a82, back: false });
    for (const [x, z] of [[-16240, -6337], [-16264, -6337]]) lamp(b, g, x - OX, z - OZ);
  } else {
    b.prism(S(MAIN), mSpan.lo - 3, top, WHITE, { top: ROOF });
    b.prism(S(BAR), mSpan.lo - 3, barTop, WHITE2, { top: ROOF });
    b.box(SIGN.x, g(SIGN.x, SIGN.z) - 0.6, SIGN.z, SIGN.len, 3.4, 0.8, WHITE);
    // a few colour panels so the far LOD keeps the stripes
    for (let i = 0; i < 8; i++) b.box(-16236 - OX + i * 10, mSpan.mid + 4, -6379.2 - 0.6 - OZ, 2.2, H.main - 6, 0.3, PALETTE[i], { top: false });
  }

  b.bakeAO({ ground: mSpan.mid, height: 7, base: 0.85 });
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
  return String(Math.round(groundFn(ctx)(0, 0) * 4));
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const s = polySpan(g, MAIN);
  const out = [];
  out.push(...polyCollider(simplify(MAIN, 0.4), s.lo - 3, s.mid + H.main));
  out.push(...polyCollider(simplify(BAR, 0.4), s.lo - 3, s.mid + H.bar));
  const y = g(SIGN.x, SIGN.z);
  out.push(...polyCollider([[SIGN.x - SIGN.len / 2 - 0.3, SIGN.z - 0.6], [SIGN.x + SIGN.len / 2 + 0.3, SIGN.z - 0.6], [SIGN.x + SIGN.len / 2 + 0.3, SIGN.z + 0.6], [SIGN.x - SIGN.len / 2 - 0.3, SIGN.z + 0.6]], y - 2, y + 3));
  return out;
}

export const beacon = { x: 0, y: 40, z: 0 };
