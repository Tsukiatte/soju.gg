// Burnaby Civic Square and the Bob Prittie Metrotown Library (6100 Willingdon Avenue, Metrotown): the
// block between Willingdon Avenue, Kingsborough Street, McKay Avenue and Central Boulevard. The library is a
// three-storey glazed block with a curved glass front towards the square and taller corner and stair towers;
// the square east of it is a paved plaza with a round fountain, tree rows and a long pergola leading from the
// library corner across the square to a small pavilion.
// Library = the LiDAR outlines it replaces (lm_footprints group 1: 11_15:0:7 9.6 m, :8 12.1 m, towers :9 14.9,
// :11 15.7, :12 17.2, roof lights :13 / :14, wall :10 13.9); pergola :4 (5.6 m) and pavilion :3 (5.5 m).
// World axes, origin = (-9930, -2000). The street grid here runs along bearings 124.9 (u: Kingsborough /
// Central) and 214.9 (v: Willingdon / McKay): Willingdon u = -60, Kingsborough v = -73.5, McKay u = 103.6,
// Central v = 87.8. Plaza u 7.5..60, v -58..50 stays 7 m or more off every kerb.
// Signs (plain block letters): BOB PRITTIE METROTOWN LIBRARY on a fascia band of the Willingdon face; a
// double-sided BURNABY CIVIC SQUARE monument at the Kingsborough edge facing Kingsborough Street.
import { Builder, polyCollider, circleCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { CIVIC, groundFn, polySpan, pave, tree, lamp, bench, monument } from './_cca_civic.js';

export const id = 'burnaby_civic_square';

const GLASS = 0x5c7682;
const GLASS_2 = 0x6c8996;
const STONE = 0xd6d0c4;
const STONE_2 = 0xb9b2a5;
const ROOF = 0x9a978f;
const WHITE = 0xeceeec;
const STEEL = 0x8c949a;

const DEG = Math.PI / 180;
const U = [Math.sin(124.9 * DEG), -Math.cos(124.9 * DEG)]; // (0.820, 0.572)
const V = [Math.sin(214.9 * DEG), -Math.cos(214.9 * DEG)]; // (-0.572, 0.820)
const UV = (u, v) => [u * U[0] + v * V[0], u * U[1] + v * V[1]];

// ---- library (LiDAR rings, local) ---------------------------------------------------------------------
const L8 = [[-3.8, -9], [-28.1, -25.7], [-44.4, -3.2], [-33.5, 4.6], [-34.9, 6.5], [-25.4, 13.3], [-23.9, 11.4], [-12.8, 19.4], [-12, 18.3], [-10.5, 19.4], [13.7, -14.1], [12.6, -14.9], [6.9, -13.3], [1.7, -9.2], [-2.3, -8.4]];
const L7 = [[6.9, -13.3], [12.6, -14.9], [14.6, -17.5], [8.6, -21.9], [15.2, -30.7], [8.9, -35.3], [16.6, -45.7], [-4.4, -61.1], [-15.3, -46.4], [-10.3, -42.9], [-15.5, -35.5], [-20.6, -39], [-29.7, -26.9], [-5.6, -10], [-2.3, -8.4], [1.7, -9.2]];
const T9 = [[19.4, -27.5], [15.2, -30.7], [8.6, -21.9], [14.6, -17.5], [12.6, -14.9], [15.9, -17.4], [17.8, -19.9]];
const T11 = [[-15.3, -46.4], [-20.6, -39], [-15.5, -35.5], [-10.3, -42.9]];
const T12 = [[-2.7, -34.7], [-5.9, -30.1], [-0.6, -26.5], [2.6, -31.2]];
const SKY = [[[-16, -15.2], [-19.1, -10.6], [-14.5, -7.4], [-11.3, -12.1]], [[-21.1, -7.7], [-24.3, -3.1], [-19.6, 0.1], [-16.5, -4.5]]];
const W10 = [[-4.4, -61.1], [16.6, -45.7], [18, -47.7], [1.1, -60.1], [3.2, -62.8], [-0.9, -65.8]];
// curved glass front: a bow over the chord of the :8 face towards the square, bulging 4 m
const P1 = [13.7, -14.1];
const P2 = [-10.5, 19.4];
const BOW_N = [0.811, 0.586];
const BOW = (() => {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const k = 4 * Math.sin(Math.PI * t);
    pts.push([P1[0] + (P2[0] - P1[0]) * t + BOW_N[0] * k, P1[1] + (P2[1] - P1[1]) * t + BOW_N[1] * k]);
  }
  return pts;
})();
// Willingdon face (a on the left seen from outside) for the name band
const WA = [-28.1, -25.7];
const WC = [-44.4, -3.2];

// ---- square -----------------------------------------------------------------------------------------------
const PLAZA = [UV(7.5, -58), UV(60, -58), UV(60, 50), UV(7.5, 50)];
const FOUNT = { ...(([x, z]) => ({ x, z }))(UV(34, -2)), r: 8 };
const PERG = { a: [17.8, -19.9], c: [57.7, 11.9] }; // pergola axis (:4)
const PAV = { ...(([x, z]) => ({ x, z }))([34.2, -4.8]) }; // pavilion (:3) centre

const circle = (x, z, r, n) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r]);

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const s8 = polySpan(g, L8);
  const s7 = polySpan(g, L7);
  const y0 = s8.mid;
  const foot = Math.min(s8.lo, s7.lo) - 3;
  const hi = Math.max(s8.hi, s7.hi);

  // ---- library masses -------------------------------------------------------------------------------------
  b.prism(L8, foot, y0 + 12.1, STONE, { top: ROOF });
  b.prism(L7, foot, y0 + 9.6, STONE, { top: ROOF });
  b.prism(BOW, foot, y0 + 12.4, GLASS_2, { top: WHITE });
  b.prism(T9, foot, y0 + 14.9, GLASS, { top: WHITE });
  b.prism(T11, y0 + 9.2, y0 + 15.7, STONE_2, { top: ROOF });
  b.prism(T12, y0 + 9.2, y0 + 17.2, STONE_2, { top: ROOF });
  b.prism(W10, foot, y0 + 11.0, STONE_2, { top: ROOF });
  if (detailed) {
    for (const sk of SKY) b.prism(sk, y0 + 11.8, y0 + 13.2, GLASS_2, { top: 0xb8cdd6, emissive: [0.35, 0.3, 0.2] });
    // three storeys of glass on both blocks (sill above the highest ground), the bow and the corner tower
    b.windowRing(L8, hi + 0.45, y0 + 11.0, GLASS, { style: 'curtain', bay: 3, rows: 3, lit: 0.7, seed: 1, minLen: 5 });
    b.windowRing(L7, hi + 0.45, y0 + 8.6, GLASS, { style: 'curtain', bay: 3, rows: 2, lit: 0.7, seed: 2, minLen: 5 });
    for (let i = 0; i < BOW.length - 1; i++) b.windowWall(BOW[i + 1], BOW[i], hi + 0.45, y0 + 11.6, GLASS_2, { style: 'curtain', cols: 2, rows: 3, lit: 0.85, seed: 3 + i });
    b.windowRing(T9, hi + 0.45, y0 + 14.2, GLASS, { style: 'curtain', bay: 2.5, rows: 4, lit: 0.8, seed: 12, minLen: 4 });
    // the :10 wing along Kingsborough Street: glazed on its street faces (no blank stone wall to the street)
    for (const [a, c, cols] of [[[18, -47.7], [1.1, -60.1], 7], [[3.2, -62.8], [-0.9, -65.8], 2], [[-0.9, -65.8], [-4.4, -61.1], 2]]) {
      b.windowWall(a, c, hi + 0.45, y0 + 10.2, GLASS, { style: 'curtain', cols, rows: 3, lit: 0.7, seed: 20 + cols });
    }
    // white roof edge over the bow (strip 30 cm proud)
    b.strip(BOW.map(([x, z]) => [x, y0 + 11.6, z]), -0.3, 0.2, 0, 1.0, WHITE, { faces: 'tlr' });
    // name band on the Willingdon face: stone fascia 40 cm proud, letters on it
    const len = Math.hypot(WC[0] - WA[0], WC[1] - WA[1]);
    const n = [-(WC[1] - WA[1]) / len, (WC[0] - WA[0]) / len];
    // (raised to a parapet band over the roof line: the Willingdon boulevard trees hide anything lower)
    b.strip([[WA[0], y0 + 10.6, WA[1]], [WC[0], y0 + 10.6, WC[1]]], -0.1, 0.4, 0, 2.0, STONE_2, { faces: 'tlr', caps: true });
    addTextOnWall(b, 'BOB PRITTIE METROTOWN LIBRARY', [WA[0] + n[0] * 0.4, WA[1] + n[1] * 0.4], [WC[0] + n[0] * 0.4, WC[1] + n[1] * 0.4], { y: y0 + 11.6, height: 0.85, color: 0x2f3a40, glow: [0.85, 0.8, 0.7], margin: 1.2 });

    // ---- square: paving, fountain, pergola, pavilion, trees, lamps, benches, sign ----------------------------
    pave(b, ctx, PLAZA, CIVIC.paving);
    {
      const fy = g(FOUNT.x, FOUNT.z);
      let flo = Infinity;
      let fhi = -Infinity;
      for (const [x, z] of circle(FOUNT.x, FOUNT.z, FOUNT.r, 8)) {
        flo = Math.min(flo, g(x, z));
        fhi = Math.max(fhi, g(x, z));
      }
      const rim = fhi + 0.2 + 0.5;
      b.prism(circle(FOUNT.x, FOUNT.z, FOUNT.r, 12), flo - 0.4, rim, CIVIC.rim, { holes: [circle(FOUNT.x, FOUNT.z, FOUNT.r - 0.6, 12)] });
      b.cylinder(FOUNT.x, flo - 0.35, FOUNT.z, FOUNT.r - 0.5, FOUNT.r - 0.5, rim - 0.15 - (flo - 0.35), CIVIC.water, { n: 12, emissive: CIVIC.waterGlow });
      b.cylinder(FOUNT.x, rim - 0.4, FOUNT.z, 2.2, 1.8, 0.9, CIVIC.rim, { n: 8 }); // centre bowl
      b.cylinder(FOUNT.x, rim + 0.5, FOUNT.z, 0.5, 0.12, 2.6, 0xd4e6ec, { n: 6, emissive: [0.3, 0.5, 0.6] }); // water jet
      b.puff(FOUNT.x, rim + 2.8, FOUNT.z, 0xffffff, 1.6, { period: 2.2 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        b.light(FOUNT.x + Math.cos(a) * (FOUNT.r - 1.2), rim - 0.05, FOUNT.z + Math.sin(a) * (FOUNT.r - 1.2), [0.55, 0.85, 1.0], 2.2);
      }
      void fy;
    }
    // pergola: posts every ~6 m and a slatted roof along the :4 axis
    {
      const dx = PERG.c[0] - PERG.a[0];
      const dz = PERG.c[1] - PERG.a[1];
      const L = Math.hypot(dx, dz);
      const brg = Math.atan2(dx, -dz);
      const m = [(PERG.a[0] + PERG.c[0]) / 2, (PERG.a[1] + PERG.c[1]) / 2];
      let top = -Infinity;
      for (let i = 0; i <= 6; i++) top = Math.max(top, g(PERG.a[0] + (dx * i) / 6, PERG.a[1] + (dz * i) / 6));
      top += 5.4;
      b.save().translate(m[0], 0, m[1]).yaw(brg);
      for (let s = -L / 2 + 3; s <= L / 2 - 2; s += 8.2) {
        for (const x of [-1.3, 1.3]) {
          const w = [m[0] + Math.cos(brg) * x - Math.sin(brg) * s, m[1] + Math.sin(brg) * x + Math.cos(brg) * s];
          const gy = g(w[0], w[1]);
          b.box(x, gy - 0.3, s, 0.3, top - gy + 0.3, 0.3, STEEL);
        }
      }
      b.box(0, top, 0, 3.4, 0.35, L - 3, WHITE, { bottom: 0xc9ccca });
      for (let s = -L / 2 + 2.6; s < L / 2 - 1.5; s += 2.4) b.box(0, top + 0.35, s, 3.0, 0.18, 0.35, 0xb08458);
      b.restore();
      for (let k = 1; k < 4; k++) b.light(PERG.a[0] + (dx * k) / 4, top - 0.2, PERG.a[1] + (dz * k) / 4, CIVIC.lamp, 2.6);
    }
    // pavilion (:3): glazed kiosk under a flat white roof
    {
      const gy = g(PAV.x, PAV.z);
      b.box(PAV.x, gy - 0.3, PAV.z, 6.5, 3.9, 6.5, GLASS_2, { rotY: (34.9) * DEG, top: false, emissive: [0.3, 0.26, 0.18] });
      b.box(PAV.x, gy + 3.6, PAV.z, 10.5, 0.45, 10.5, WHITE, { rotY: (34.9) * DEG, bottom: 0xc9ccca, top: ROOF });
    }
    for (let u = 14; u <= 58; u += 14) for (const v of [-52, 44]) {
      const [x, z] = UV(u, v);
      tree(b, x, g(x, z) + 0.2, z, 7.5);
    }
    for (const v of [-20, 20]) {
      const [x, z] = UV(57, v);
      tree(b, x, g(x, z) + 0.2, z, 8);
    }
    for (const [u, v] of [[20, -12], [48, -12], [20, 12], [48, 12], [12, 40], [12, -46]]) {
      const [x, z] = UV(u, v);
      lamp(b, x, g(x, z) + 0.2, z);
    }
    for (const [u, v] of [[34, -13], [34, 9]]) {
      const [x, z] = UV(u, v);
      bench(b, x, g(x, z) + 0.2, z, (u === 34 ? 34.9 : 124.9) * DEG);
    }
    {
      const [x, z] = UV(62, -58);
      monument(b, g, x, z, 34.9, 'BURNABY\nCIVIC SQUARE', { len: 7.5, h: 2.1, height: 0.6 });
    }
    b.light(BOW[4][0] + BOW_N[0] * 1.5, y0 + 4, BOW[4][1] + BOW_N[1] * 1.5, CIVIC.lamp, 4);
  }

  b.bakeAO({ ground: y0, height: 8, base: 0.78 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 700, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-40, -20), g(40, 20), g(10, -55)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const s = polySpan(g, [...L8, ...L7]);
  const lo = s.lo - 3;
  const hi = s.hi + 5;
  return [...polyCollider(L8, lo, hi), ...polyCollider(L7, lo, hi), ...polyCollider(BOW, lo, hi), ...polyCollider(T9, lo, hi), ...polyCollider(W10, lo, hi), ...circleCollider(FOUNT.x, FOUNT.z, FOUNT.r, lo, s.hi + 1)];
}

export const beacon = { x: -10, y: 26, z: -15 };
