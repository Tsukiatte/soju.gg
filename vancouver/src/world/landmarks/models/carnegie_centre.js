// Carnegie Library, now the Carnegie Community Centre (1903), Main St at E Hastings: three storeys
// of grey sandstone under a slate mansard, with the round corner entrance at the intersection: a ring
// of Ionic columns, an entablature, a drum and a small copper dome with a lantern. Built with a gift
// from Andrew Carnegie; Vancouver's main library until 1957.
// Plan from the generic parts it replaces (body 17 m with the roof, the round corner 18 m on the scan).
// World axes (+x east, +z south); origin = (-16768, -7908). Main St is the east side, Hastings north.
import { Builder, polyCollider } from '../kit.js';

export const id = 'carnegie_centre';

const STONE = 0xb0a68f;
const STONE_DARK = 0x958b75;
const TRIM = 0xc9c0aa;
const SLATE = 0x575c5f;
const SLATE_DARK = 0x474b4e;
const COPPER = 0x5f9c80;
const COPPER_DARK = 0x4c8269;
const GLASS = 0x2b3036;
const WARM = [1.0, 0.8, 0.5];

// body with the corner cut off where the round entrance stands
const BODY = [[-16.3, 6.1], [-15.9, 7.1], [-14.2, 8.4], [13.8, 9.3], [15.1, 8.3], [15.3, -0.1], [15.3, -2.6], [8.4, -8.9],
  [0.1, -9.0], [0.1, -10.5], [-10.5, -10.8], [-10.6, -8.7], [-15.4, -8.8]];
const GROUND_POLY = [[-15.8, 6.1], [-15.9, 7.1], [-14.2, 8.4], [13.8, 9.3], [15.1, 8.3], [15.3, -0.1], [15.3, -5.1], [15.3, -6.9],
  [14.4, -8.4], [11.4, -10.0], [8.3, -8.8], [0.1, -9.0], [0.1, -10.5], [-10.5, -10.8], [-10.6, -8.7], [-15.4, -8.8], [-16.3, 6.1]];
const RC = [11.2, -5.8]; // round corner centre
const FACING = Math.atan2(-0.739, 0.674); // towards the intersection (north-east)
const WALL_TOP = 12.6;
const CORNICE_TOP = 13.4;
const MANSARD_TOP = 17.0;
const COL_TOP = 10.2;
const ENT_TOP = 11.6;
const DRUM_TOP = 14.6;
const DOME_TOP = 18.2;

const CX = BODY.reduce((s, p) => s + p[0], 0) / BODY.length;
const CZ = BODY.reduce((s, p) => s + p[1], 0) / BODY.length;
const scaled = (k) => BODY.map(([x, z]) => [CX + (x - CX) * k, CZ + (z - CZ) * k]);

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function offset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of GROUND_POLY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  if (detailed) {
    b.prism(BODY, foot, 1.6, STONE_DARK, { top: false });
    b.prism(BODY, 1.6, WALL_TOP, STONE, { top: false });
    b.prism(offset(BODY, 0.5), WALL_TOP, CORNICE_TOP, TRIM, { top: SLATE_DARK });
  } else {
    b.prism(BODY, foot, CORNICE_TOP, STONE, { top: false });
  }
  // round corner: recessed wall behind the colonnade
  b.cylinder(RC[0], foot, RC[1], 3.2, 3.2, ENT_TOP - foot, STONE_DARK, { n: detailed ? 14 : 8, top: false });
  if (detailed) {
    b.prism(offset(BODY, 0.2), 4.6, 5.2, TRIM, { top: false });
    b.windowRing(BODY, 2.2, 4.2, STONE, { style: 'punched', bay: 2.6, rows: 1, lit: 0.55, minLen: 4, seed: 61 });
    b.windowRing(BODY, 5.8, WALL_TOP - 0.6, STONE, { style: 'punched', bay: 2.6, rows: 2, lit: 0.45, minLen: 4, seed: 63 });
    // Ionic colonnade on the corner
    for (let i = 0; i < 6; i++) {
      const t = FACING + ((i - 2.5) * Math.PI) / 6;
      const x = RC[0] + Math.cos(t) * 3.9;
      const z = RC[1] + Math.sin(t) * 3.9;
      b.box(x, foot, z, 1.0, 1.4 - foot, 1.0, TRIM, { top: false, rotY: -t });
      b.cylinder(x, 1.4, z, 0.38, 0.32, COL_TOP - 1.9, TRIM, { n: 6 });
      b.box(x, COL_TOP - 0.5, z, 0.95, 0.5, 0.95, TRIM, { top: false, rotY: -t });
    }
    // the corner door, lit
    b.box(RC[0] + Math.cos(FACING) * 3.2, Math.max(foot, -0.5), RC[1] + Math.sin(FACING) * 3.2, 2.4, 4.6 - Math.max(foot, -0.5), 0.5, GLASS, { rotY: Math.PI / 2 - FACING, emissive: WARM });
    b.light(RC[0] + Math.cos(FACING) * 4.6, 4.2, RC[1] + Math.sin(FACING) * 4.6, WARM, 3.5);
  }
  // entablature ring, drum, copper dome and lantern
  b.cylinder(RC[0], COL_TOP, RC[1], 4.35, 4.35, ENT_TOP - COL_TOP, TRIM, { n: detailed ? 16 : 8, top: STONE_DARK });
  b.cylinder(RC[0], ENT_TOP, RC[1], 3.3, 3.3, DRUM_TOP - ENT_TOP, STONE, { n: detailed ? 14 : 8, top: false });
  b.bakeAO({ ground: foot, height: 6, base: 0.78 });

  b.ao = false;
  // slate mansard
  if (detailed) {
    b.prism(scaled(1.0), CORNICE_TOP, 15.6, SLATE, { topPoly: scaled(0.93), top: false });
    b.prism(scaled(0.93), 15.6, MANSARD_TOP, SLATE_DARK, { topPoly: scaled(0.84), top: SLATE_DARK });
  } else {
    b.prism(scaled(1.0), CORNICE_TOP, MANSARD_TOP, SLATE, { topPoly: scaled(0.86), top: SLATE_DARK });
  }
  b.cylinder(RC[0], DRUM_TOP, RC[1], 3.55, 3.55, 0.5, COPPER_DARK, { n: detailed ? 14 : 8, top: false });
  b.dome(RC[0], DRUM_TOP + 0.5, RC[1], 3.45, DOME_TOP - DRUM_TOP - 0.5, COPPER, { n: detailed ? 14 : 8, rings: detailed ? 4 : 3, emissive: detailed ? [0.04, 0.1, 0.07] : undefined });
  b.cylinder(RC[0], DOME_TOP - 0.2, RC[1], 0.75, 0.75, 1.2, COPPER_DARK, { n: 6, top: COPPER });
  b.cylinder(RC[0], DOME_TOP + 1.0, RC[1], 0.12, 0.04, 1.6, COPPER_DARK, { n: 4 });
  if (detailed) {
    b.windowWall(
      [RC[0] + Math.cos(FACING + 0.35) * 3.36, RC[1] + Math.sin(FACING + 0.35) * 3.36],
      [RC[0] + Math.cos(FACING - 0.35) * 3.36, RC[1] + Math.sin(FACING - 0.35) * 3.36],
      12.2, 14.0, STONE, { cols: 1, rows: 1, lit: 0.8, seed: 65 },
    );
    // dormers on the Hastings and Main slopes
    for (const [x, z, rot] of [[-6, -10.1, Math.PI], [-1.5, -8.6, Math.PI], [4.5, -8.6, Math.PI], [14.7, 3.5, Math.PI / 2], [14.7, -0.5, Math.PI / 2]]) {
      b.box(x, 13.6, z, 1.4, 1.9, 1.6, TRIM, { rotY: rot, top: false });
      b.box(x, 15.5, z, 1.7, 0.8, 1.9, SLATE_DARK, { rotY: rot, taper: [0.1, 1] });
    }
    b.light(RC[0], DRUM_TOP + 0.2, RC[1] - 4.2, [0.7, 1.0, 0.8], 4);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(GROUND_POLY, footY(ctx), 6);
}

export const beacon = { x: RC[0], y: 26, z: RC[1] };
