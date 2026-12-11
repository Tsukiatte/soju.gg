// One Wall Centre (2001), 1088 Burrard St at Nelson: the 48-storey, 150 m elliptical tower of the
// Sheraton Wall Centre. Known for its two-tone glass: almost black on the lower two thirds and a
// lighter silver-blue glass on the top floors (the result of a dispute with the city over the glass
// colour), and a slim elliptical crown that glows at night.
// Massing from the generic parts it replaces (Overture group 18): tower:towers:28:107/108/109
// (ellipse about 43 x 22 m, roof 150 m) and the 9.6 m podium tower:towers:28:103.
// World axes (+x east, +z south); origin = the ellipse centre at world (-18620, -7843).
import { Builder, polyCollider, shade } from '../kit.js';

export const id = 'one_wall_centre';

const DARK = 0x1b2129; // near-black glass, lower floors
const DARK_FRAME = 0x2b343e;
const SILVER = 0x8d9caa; // lighter glass, top floors
const SILVER_FRAME = 0xbfcad3;
const METAL = 0x9aa3aa;
const ROOF = 0x5d646a;
const PODIUM = 0x2a3038;
const PODIUM_TRIM = 0x8c939a;
const CROWN_GLOW = [0.75, 0.88, 1.0];

// ellipse fitted to the generic outline (tower:towers:28:108)
const CX = 0.7;
const CZ = 0.1;
const A = 21.6; // half length (roughly east-west)
const B = 11.2; // half width
const ROT = 0.09; // long axis turned slightly clockwise from east (towards +z)
const PODIUM_TOP = 9.6;
const TONE_Y = 104; // dark -> light glass
const ROOF_Y = 146;
const CROWN_TOP = 150.5;

// generic podium outline (tower:towers:28:103), relative to the origin
const PODIUM_POLY = [[22.1, 1.5], [19.3, -1.8], [11.7, -7.6], [4, -10.5], [5.1, -16.4], [0.6, -17.2], [-5.4, -17.1],
  [-11.2, -16.4], [-21.7, -11.8], [-25.7, -8.4], [-22.5, -2.8], [-26.5, -0.2], [-37.9, 9.3], [-10.1, 37], [-7.4, 33.3],
  [-8.2, 32.6], [15.1, 9.8], [15.6, 7.9]];

/** ellipse ring, scaled by k (k < 1 shrinks towards the centre) */
function ellipse(k, n, grow = 0) {
  const out = [];
  const c = Math.cos(ROT);
  const s = Math.sin(ROT);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const ex = Math.cos(t) * (A * k + grow);
    const ez = Math.sin(t) * (B * k + grow);
    out.push([CX + ex * c - ez * s, CZ + ex * s + ez * c]);
  }
  return out;
}

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM_POLY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  for (const p of ellipse(1, 8)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  if (!detailed) return far(b, foot);
  const n = 32;
  const shaft = ellipse(1, n);
  const lobby = ellipse(0.9, n);

  // podium (dark glass and granite) with a light trim band, recessed lobby under the tower
  b.prism(PODIUM_POLY, foot, PODIUM_TOP - 0.8, PODIUM, { top: false });
  b.prism(PODIUM_POLY, PODIUM_TOP - 0.8, PODIUM_TOP, PODIUM_TRIM, { top: ROOF });
  b.prism(lobby, foot, PODIUM_TOP + 0.5, DARK, { top: false });
  if (detailed) {
    b.windowRing(PODIUM_POLY, 0.6, PODIUM_TOP - 1.4, PODIUM_TRIM, { style: 'curtain', bay: 3.4, rows: 2, lit: 0.7, minLen: 3, seed: 3 });
    b.windowRing(lobby, 0.4, PODIUM_TOP - 0.6, DARK_FRAME, { style: 'curtain', bay: 3.6, rows: 1, lit: 0.9, minLen: 2, seed: 5 });
  }

  // the shaft: dark glass below, silver glass above (a slim metal band at the change)
  b.prism(shaft, PODIUM_TOP + 0.5, TONE_Y, DARK, { top: false, bottom: shade(DARK, 0.7) });
  b.prism(shaft, TONE_Y, ROOF_Y, SILVER, { top: false });
  b.prism(ellipse(1, n, 0.25), TONE_Y - 0.6, TONE_Y + 0.4, METAL, { top: METAL, bottom: true });
  if (detailed) {
    b.windowRing(shaft, PODIUM_TOP + 1, TONE_Y - 0.8, DARK_FRAME, { style: 'curtain', bay: 3.4, rows: 29, lit: 0.32, minLen: 2, seed: 11 });
    b.windowRing(shaft, TONE_Y + 0.6, ROOF_Y - 0.6, SILVER_FRAME, { style: 'ribbon', bay: 3.4, rows: 13, lit: 0.4, minLen: 2, seed: 41 }); // ribbon keeps the lighter tone
  }
  // roof: a metal cornice ring, then the elliptical crown drum set back, lit at night
  b.prism(ellipse(1, n, 0.3), ROOF_Y, ROOF_Y + 1.2, METAL, { top: ROOF, bottom: true });
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });
  b.ao = false;
  const drum = ellipse(0.78, n);
  b.prism(drum, ROOF_Y + 1.2, CROWN_TOP - 0.9, SILVER, { top: false, emissive: detailed ? [0.25, 0.3, 0.36] : undefined });
  b.prism(ellipse(0.8, n), CROWN_TOP - 0.9, CROWN_TOP, METAL, { top: ROOF, bottom: true, emissive: CROWN_GLOW });
  if (detailed) {
    // vertical crown fins round the drum
    const fins = ellipse(0.8, 16);
    for (const [x, z] of fins) b.box(x, ROOF_Y + 1.2, z, 0.5, CROWN_TOP - ROOF_Y - 1.4, 0.5, METAL);
    // crown glow
    for (const [x, z] of ellipse(0.82, 8)) b.light(x, CROWN_TOP - 2, z, CROWN_GLOW, 6);
  }
  b.light(CX, CROWN_TOP + 0.8, CZ, [1.0, 0.15, 0.1], detailed ? 2.5 : 6, { kind: 'blink', period: 2.4 });
  return b.toObject(detailed ? id : id + ':far');
}

/** far LOD: podium, the two-tone shaft and the crown drum, about 150 triangles */
function far(b, foot) {
  const n = 12;
  b.prism(PODIUM_POLY, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  b.prism(ellipse(1, n), PODIUM_TOP, TONE_Y, DARK, { top: false });
  b.prism(ellipse(1, n), TONE_Y, ROOF_Y, SILVER, { top: ROOF });
  b.bakeAO({ ground: 0, height: 10, base: 0.75 });
  b.ao = false;
  b.prism(ellipse(0.8, n), ROOF_Y, CROWN_TOP, METAL, { top: ROOF, emissive: CROWN_GLOW });
  b.light(CX, CROWN_TOP + 0.8, CZ, [1.0, 0.15, 0.1], 6, { kind: 'blink', period: 2.4 });
  return b.toObject(id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(PODIUM_POLY, f, PODIUM_TOP), ...polyCollider(ellipse(1, 16), f, PODIUM_TOP)];
}

export const beacon = { x: CX, y: CROWN_TOP + 8, z: CZ };
