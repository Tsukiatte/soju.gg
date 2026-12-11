// Sun Tower (1912, originally the World Building), 128 W Pender St at Beatty: a buff brick and
// terracotta hexagonal tower rising from an eight-storey wedge-shaped block, capped by the big green
// Beaux-Arts dome with oval dormers and a lantern. Once the tallest building in the British Empire.
// Massing traced from the generic parts it replaces (one group, 3 parts): the 32 m wedge base on the
// Pender / Beatty corner and the hexagonal tower (to 74 m on the scan, 76 m at the lantern).
// World axes (+x east, +z south); origin = centre of the hexagonal tower.
import { Builder, polyCollider } from '../kit.js';

export const id = 'sun_tower';

const BRICK = 0xc8b48e;
const BRICK_DARK = 0xb19d78;
const TERRA = 0xe2d6b9;
const DOME = 0x6aa388;
const DOME_DARK = 0x568c73;
const SHOP = 0x3a332b;
const GLASS = 0x2c3238;
const WARM = [1.0, 0.8, 0.5];
const DOME_GLOW = [0.05, 0.13, 0.09];

// generic footprints, world minus origin (-17373.7, -7900.6)
const BASE = [[-2.4, -9.3], [-20.7, 9.5], [-3.9, 26.0], [18.0, -3.3]];
const HEX = [[-2.4, -9.3], [-8.9, -2.4], [-6.6, 6.5], [2.5, 8.7], [8.8, 2.0], [6.6, -6.6]];
const HC = [0, -0.2]; // hexagon centre
const BASE_TOP = 28.6;
const BASE_CORNICE = 30.0;
const TOWER_TOP = 58.5;
const TOWER_CORNICE = 59.8;
const ATTIC_TOP = 62.0;
const DOME_R = 7.2;
const DOME_PROFILE = [[DOME_R, 0], [DOME_R, 0.8], [7.0, 2.5], [6.4, 4.6], [5.3, 6.6], [3.8, 8.4], [2.2, 9.6], [1.5, 10.0]];
const DOME_TOP = ATTIC_TOP + 10.0;
const FINIAL_TOP = 81.5;

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

/** mitred outward offset of a polygon by d metres (negative = inset) */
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
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/**
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `run` metres; each run's sill sits `sill` above the highest ground under it and its head stays at
 * `head` (at least `minH` of glass), so no shopfront sinks into an uphill pavement. With `o.base`
 * (a colour) and `o.foot`, a stone base course 0.12 m proud of the wall runs from the footing up to
 * just under each run's sill and steps with it.
 */
function streetWindows(b, ctx, poly, head, color, o = {}) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 3)) continue;
    const runs = Math.max(1, Math.round(len / (o.run ?? 8)));
    const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    for (let r = 0; r < runs; r++) {
      let g = -Infinity;
      for (const t of [0, 0.5, 1]) {
        const m = at((r + t) / runs);
        g = Math.max(g, ctx.heightAt(m[0], m[1]));
      }
      const y0 = g + (o.sill ?? 0.4);
      const y1 = Math.max(head, y0 + (o.minH ?? 2.2));
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3.2)));
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      b.windowWall(A, C, y0, y1, color, { ...o, cols, rows: y1 - y0 > 6 ? 2 : 1, seed: (o.seed ?? 0) + i * 7 + r });
      if (o.base != null) {
        const ux = (q[0] - p[0]) / len;
        const uz = (q[1] - p[1]) / len;
        const off = 0.12;
        const Ao = [A[0] - uz * off, A[1] + ux * off]; // outward normal of windowWall(A, C) is (-uz, ux)
        const Co = [C[0] - uz * off, C[1] + ux * off];
        const yb = y0 - 0.12;
        const f = o.foot;
        b.quad([Ao[0], f, Ao[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [-uz, 0, ux] });
        b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
        b.quad([A[0], f, A[1]], [Ao[0], f, Ao[1]], [Ao[0], yb, Ao[1]], [A[0], yb, A[1]], o.base, { out: [-ux, 0, -uz] });
        b.quad([C[0], f, C[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [C[0], yb, C[1]], o.base, { out: [ux, 0, uz] });
      }
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // eight-storey wedge base with a terracotta cornice
  b.prism(BASE, foot, BASE_TOP, BRICK, { top: false });
  b.prism(offset(BASE, 0.7), BASE_TOP, BASE_CORNICE, TERRA, { top: BRICK_DARK });
  // hexagonal tower from the base roof
  b.prism(HEX, BASE_CORNICE, TOWER_TOP, BRICK, { top: false });
  b.prism(offset(HEX, 0.6), TOWER_TOP, TOWER_CORNICE, TERRA, { top: false });
  b.prism(offset(HEX, -0.3), TOWER_CORNICE, ATTIC_TOP, BRICK_DARK, { top: TERRA });

  if (detailed) {
    // storefronts and a terracotta band over the ground floor
    b.prism(offset(BASE, 0.25), 4.6, 5.4, TERRA, { top: false });
    streetWindows(b, ctx, BASE, 4.2, SHOP, { style: 'curtain', bay: 4, lit: 0.7, minLen: 5, seed: 1, base: BRICK_DARK, foot });
    b.windowRing(BASE, 6.2, BASE_TOP - 1.2, BRICK, { style: 'punched', bay: 2.6, rows: 7, lit: 0.4, minLen: 5, seed: 3 });
    b.windowRing(HEX, BASE_CORNICE + 1.2, TOWER_TOP - 1.0, BRICK, { style: 'punched', bay: 2.4, rows: 8, lit: 0.45, seed: 11 });
    // terracotta quoins at the hexagon corners
    HEX.forEach(([x, z]) => {
      const dx = x - HC[0];
      const dz = z - HC[1];
      const l = Math.hypot(dx, dz);
      b.box(x - (dx / l) * 0.25, BASE_CORNICE, z - (dz / l) * 0.25, 1.0, TOWER_TOP - BASE_CORNICE, 1.0, TERRA, { top: false, rotY: Math.atan2(dx, dz) });
    });
    // a terracotta belt course halfway up the tower
    b.prism(offset(HEX, 0.3), 44.0, 44.8, TERRA, { top: false });
  }
  b.bakeAO({ ground: foot, height: 12, base: 0.78 });

  // the green dome, oval dormers and the lantern (no AO)
  b.ao = false;
  b.lathe(detailed ? DOME_PROFILE : DOME_PROFILE.filter((_, i) => i % 2 === 0 || i === DOME_PROFILE.length - 1), HC[0], ATTIC_TOP, HC[1], DOME, { n: detailed ? 16 : 8, emissive: detailed ? DOME_GLOW : undefined });
  b.cylinder(HC[0], DOME_TOP, HC[1], 1.5, 1.5, 3.5, TERRA, { n: 8 });
  b.cylinder(HC[0], DOME_TOP + 3.5, HC[1], 1.8, 1.8, 0.4, DOME_DARK, { n: 8, top: false });
  b.dome(HC[0], DOME_TOP + 3.9, HC[1], 1.6, 1.7, DOME, { n: 8, rings: 3 });
  b.cylinder(HC[0], DOME_TOP + 5.5, HC[1], 0.22, 0.05, FINIAL_TOP - DOME_TOP - 5.5, DOME_DARK, { n: 4 });
  if (detailed) {
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 6.5;
      const rot = Math.PI / 2 - t;
      const x = HC[0] + Math.cos(t) * r;
      const z = HC[1] + Math.sin(t) * r;
      b.box(x, ATTIC_TOP + 1.6, z, 1.5, 2.0, 1.8, TERRA, { rotY: rot, taper: [0.8, 1] });
      b.box(x, ATTIC_TOP + 2.0, z, 0.8, 1.1, 1.96, GLASS, { rotY: rot, emissive: WARM });
    }
    // lantern openings glow at night
    b.cylinder(HC[0], DOME_TOP + 0.8, HC[1], 1.56, 1.56, 2.0, GLASS, { n: 8, top: false, emissive: WARM });
    // floodlights on the dome
    for (let i = 0; i < 3; i++) {
      const t = (i / 3) * Math.PI * 2;
      b.light(HC[0] + Math.cos(t) * 7.4, ATTIC_TOP + 0.6, HC[1] + Math.sin(t) * 7.4, [0.6, 1.0, 0.75], 5);
    }
    b.light(HC[0], DOME_TOP + 2, HC[1], WARM, 3);
  }
  b.light(HC[0], FINIAL_TOP + 0.3, HC[1], [1.0, 0.15, 0.1], detailed ? 2 : 4, { kind: 'blink', period: 2.8 });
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
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 6);
}

export const beacon = { x: HC[0], y: FINIAL_TOP + 6, z: HC[1] };
