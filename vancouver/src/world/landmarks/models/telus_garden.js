// TELUS Garden office (2015), 510 W Georgia St at Richards: 22-storey clear-glass office tower with a
// cantilevered glass "sky garden" box at the Georgia / lane corner, a low glass wing towards Seymour
// with a planted roof, and the big sloped timber-and-glass canopy over the Georgia St plaza.
// Massing traced from the generic building it replaces (Overture group 19, parts 61-67): tower to 85 m,
// mechanical crown to 90 / 93 m, sky box 62-74 m, wing to 30 m, bridge over the lane 12-30 m.
// Frame: yaw 45 deg (downtown grid). Local -z points north-east to W Georgia St (building line z = -25),
// +x south-east towards Richards St, -x north-west towards Seymour St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'telus_garden';
export const yaw = Math.PI / 4;

const GLASS = 0x8fb3bd;
const GLASS_DARK = 0x5f7f8b;
const SLAB = 0xc9cdcb;
const WOOD = 0xa86f3c;
const WOOD_DARK = 0x7d5129;
const GREEN = 0x5d8a3c;
const GREEN_DARK = 0x46702c;
const STEEL = 0x8c9294;
const MECH = 0xb8bcbb;
const WARM = [1.0, 0.8, 0.52];
const COOL = [0.75, 0.9, 1.0];
const BASE_STONE = 0x4f5557; // dark granite base course under the lobby glass

const TOWER = [[20.6, -25], [-11.2, -24.6], [-11, 7.6], [-12.4, 7.6], [-12.2, 33.9], [21, 33.4]]; // part 61
const TOWER_TOP = 85;
const CROWN = [[-2.7, -8.8], [13.9, -8.8], [14.4, 22.6], [-2.2, 22.8]]; // part 63, to 90
const MECH_A = [[-2.5, 3.3], [4.4, 3.3], [3.8, -8.4], [-2.7, -8.4]]; // part 66, to 93
const MECH_B = [[-2.4, 9.6], [-2.4, 13.4], [6.8, 13.3], [6.7, 9.4]]; // part 67, to 93
// part 65; the inner edges are pushed 2 m into the tower so no wall is shared
const SKYBOX = [[-1.3, -26.5], [-15.6, -26.3], [-15.4, -7.8], [-9.0, -7.8], [-9.0, -23.0], [-1.3, -23.0]];
const SKY_Y0 = 62;
const SKY_Y1 = 74;
const WING = [[-22.1, -7.7], [-57.1, -7.8], [-57.1, 7.8], [-21.9, 7.6]]; // part 62, to 30 (Seymour face 0.7 m back off the sidewalk)
const WING_TOP = 30;
const BRIDGE = [[-9, -7.6], [-24, -7.6], [-24, 7.5], [-9, 7.5]]; // part 64, 12-30 over the lane (ends buried in tower / wing)
const BRIDGE_Y0 = 12;
// sloped plaza canopy in front of the wing (high at the wing, low towards Georgia)
const CAN = { x0: -56, x1: -13.5, zBack: -8.2, zFront: -27, yBack: 21, yFront: 10 };

function footY(ctx) {
  let m = 0;
  for (const p of TOWER.concat(WING)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

/**
 * Ground height at local (x, z): the terrain, or the road / sidewalk surface drawn there when the roads
 * are loaded (the higher of the two), relative to the origin. Sidewalks here sit up to 1.5 m over the
 * terrain, so sills are measured from them.
 */
function groundFn(ctx) {
  const roads = ctx.roads && ctx.roads.surfaceAt ? ctx.roads : null;
  const gy = ctx.groundY || 0;
  const tmp = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, edge: null, t: 0, lateral: 0, sidewalk: false };
  return (x, z) => {
    let g = ctx.heightAt(x, z);
    if (!roads || !ctx.toWorld) return g;
    const [wx, wz] = ctx.toWorld(x, z);
    try {
      if (roads.surfaceAt(wx, wz, g + gy + 0.5, tmp) && tmp.y - gy > g) g = tmp.y - gy;
    } catch {
      /* roads not ready */
    }
    return g;
  };
}

/** 1 when the roads around the landmark are loaded (part of the signature, so the model is rebuilt then) */
function roadsReady(ctx) {
  const lm = ctx.landmark;
  return ctx.roads && ctx.roads.readyAround && lm ? (ctx.roads.readyAround(lm.x, lm.z, 160) ? 1 : 0) : 0;
}

/**
 * Ground-floor glazing that steps with the street: every wall of `poly` is cut into runs of about
 * `o.run` metres; each run's sill sits `o.sill` above the highest ground just outside it (terrain or
 * sidewalk, sampled 0.4 m out about every metre) and its head stays at `head` (at least `o.minH` of glass), so no
 * shopfront sinks into an uphill pavement and none floats over a downhill one. A base course
 * 0.12 m proud of the wall (colour `o.base`) runs from `o.foot` up to just under each run's sill.
 */
function streetGlass(b, ctx, poly, head, color, o = {}) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const n = poly.length;
  const ground = groundFn(ctx);
  for (let i = 0; i < n; i++) {
    const p = a2 < 0 ? poly[i] : poly[(i + 1) % n];
    const q = a2 < 0 ? poly[(i + 1) % n] : poly[i];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < (o.minLen ?? 2)) continue;
    const ux = (q[0] - p[0]) / len;
    const uz = (q[1] - p[1]) / len;
    const nx = -uz; // outward normal of windowWall(p, q)
    const nz = ux;
    const runs = Math.max(1, Math.round(len / (o.run ?? 7)));
    const at = (t, d = 0) => [p[0] + (q[0] - p[0]) * t + nx * d, p[1] + (q[1] - p[1]) * t + nz * d];
    const sills = [];
    for (let r = 0; r < runs; r++) {
      let g = -Infinity;
      const ns = Math.max(4, Math.ceil(len / runs));
      for (let k = 0; k <= ns; k++) {
        const m = at((r + k / ns) / runs, 0.4);
        g = Math.max(g, ground(m[0], m[1]));
      }
      sills.push(g + (o.sill ?? 0.45));
    }
    const off = 0.12;
    const f = o.foot;
    for (let r = 0; r < runs; r++) {
      const y0 = sills[r];
      const y1 = Math.max(head, y0 + (o.minH ?? 2.4));
      const cols = Math.max(1, Math.round(len / runs / (o.bay ?? 3)));
      const A = at(r / runs);
      const C = at((r + 1) / runs);
      b.windowWall(A, C, y0, y1, color, { ...o, cols, rows: y1 - y0 > 6 ? 2 : 1, seed: (o.seed ?? 0) + i * 7 + r });
      if (o.base == null) continue;
      const Ao = at(r / runs, off);
      const Co = at((r + 1) / runs, off);
      const yb = y0 - 0.12;
      b.quad([Ao[0], f, Ao[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [nx, 0, nz] });
      b.quad([A[0], yb, A[1]], [C[0], yb, C[1]], [Co[0], yb, Co[1]], [Ao[0], yb, Ao[1]], o.base, { out: [0, 1, 0] });
      // end caps: full height at the wall ends, only the step between two runs at a joint
      if (r === 0) b.quad([A[0], f, A[1]], [Ao[0], f, Ao[1]], [Ao[0], yb, Ao[1]], [A[0], yb, A[1]], o.base, { out: [-ux, 0, -uz] });
      if (r === runs - 1) b.quad([C[0], f, C[1]], [Co[0], f, Co[1]], [Co[0], yb, Co[1]], [C[0], yb, C[1]], o.base, { out: [ux, 0, uz] });
      else {
        const yn = sills[r + 1] - 0.12;
        if (Math.abs(yn - yb) > 0.01) {
          const lo = Math.min(yb, yn);
          const hi = Math.max(yb, yn);
          const s = yb > yn ? 1 : -1; // faces the lower run
          b.quad([C[0], lo, C[1]], [Co[0], lo, Co[1]], [Co[0], hi, Co[1]], [C[0], hi, C[1]], o.base, { out: [ux * s, 0, uz * s] });
        }
      }
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // tower: clear glass, lobby glazing, white slab edges every few floors
  b.prism(TOWER, foot, TOWER_TOP, GLASS, { top: GREEN });
  b.prism(CROWN, TOWER_TOP, 90, MECH, { top: SLAB });
  b.prism(MECH_A, 90, 93, MECH, { top: SLAB });
  b.prism(MECH_B, 90, 93, MECH, { top: SLAB });
  if (detailed) {
    // lobby glass steps with the streets (Georgia / Richards / the lane drop about 4 m across the block)
    streetGlass(b, ctx, TOWER, 6.5, GLASS_DARK, { style: 'curtain', bay: 3.0, lit: 0.9, minLen: 2, run: 7, seed: 2, base: BASE_STONE, foot });
    b.windowRing(TOWER, 7, TOWER_TOP - 0.6, GLASS, { style: 'curtain', bay: 3.0, rows: 20, lit: 0.45, minLen: 2, seed: 7 });
    b.windowRing(CROWN, TOWER_TOP + 1, 89.5, MECH, { style: 'ribbon', bay: 2, rows: 2, lit: 0.0, seed: 11 });
    // planted roof: shrubs on the tower roof
    for (const [x, z] of [[-7, -20], [3, -20], [15, -20], [-7, 28], [16, 28]]) b.box(x, TOWER_TOP + 0.2, z, 3.2, 0.9, 3.2, GREEN_DARK, { taper: 0.7 });
  }

  // cantilevered sky-garden box at the Georgia / lane corner: glass on all sides, trees inside
  b.prism(SKYBOX, SKY_Y0, SKY_Y0 + 0.6, SLAB, { top: false, bottom: true });
  b.prism(SKYBOX, SKY_Y0 + 0.6, SKY_Y1 - 0.6, GLASS_DARK, { top: false });
  b.prism(SKYBOX, SKY_Y1 - 0.6, SKY_Y1, SLAB, { top: GREEN });
  if (detailed) {
    b.windowRing(SKYBOX, SKY_Y0 + 0.7, SKY_Y1 - 0.7, GLASS, { style: 'curtain', bay: 2.5, rows: 3, lit: 0.6, minLen: 1, seed: 21 });
    for (const [x, z] of [[-13.3, -12], [-13.3, -20], [-6, -25.4]]) {
      b.cylinder(x, SKY_Y0 + 0.6, z, 0.15, 0.15, 2.2, WOOD_DARK, { n: 4 });
      b.cylinder(x, SKY_Y0 + 2.8, z, 1.0, 0.2, 3.2, GREEN, { n: 5 });
    }
  }

  // low wing towards Seymour, bridge over the lane, both planted on top
  b.prism(WING, foot, WING_TOP, GLASS, { top: GREEN });
  b.prism(BRIDGE, BRIDGE_Y0, WING_TOP - 0.2, GLASS, { top: GREEN, bottom: SLAB });
  if (detailed) {
    streetGlass(b, ctx, WING, 4.6, GLASS, { style: 'curtain', bay: 3.0, lit: 0.6, minLen: 2, run: 7, seed: 31, base: BASE_STONE, foot });
    b.windowRing(WING, 4.7, WING_TOP - 0.5, GLASS, { style: 'curtain', bay: 3.0, rows: 6, lit: 0.5, minLen: 2, seed: 32 });
    b.windowWall([-11, -7.6], [-22, -7.6], BRIDGE_Y0 + 0.5, WING_TOP - 0.7, GLASS, { style: 'curtain', cols: 4, rows: 4, lit: 0.5, seed: 33 });
    b.windowWall([-22, 7.5], [-11, 7.5], BRIDGE_Y0 + 0.5, WING_TOP - 0.7, GLASS, { style: 'curtain', cols: 4, rows: 4, lit: 0.5, seed: 34 });
    for (const [x, z] of [[-50, 0], [-40, -3], [-30, 3]]) b.box(x, WING_TOP + 0.2, z, 3.5, 1.0, 3.5, GREEN_DARK, { taper: 0.7 });
  }
  b.bakeAO({ ground: foot, height: 8, base: 0.8 });
  b.ao = false;

  // the plaza canopy: a timber underside under a glass top, sloping down towards Georgia
  const { x0, x1, zBack, zFront, yBack, yFront } = CAN;
  const th = 0.8;
  const P = (x, z, y) => [x, y, z];
  const yAt = (z) => yBack + ((z - zBack) / (zFront - zBack)) * (yFront - yBack);
  b.quad(P(x0, zBack, yBack + th), P(x1, zBack, yBack + th), P(x1, zFront, yFront + th), P(x0, zFront, yFront + th), 0x9cc3cc, { out: [0, 1, 0] });
  b.quad(P(x0, zBack, yBack), P(x1, zBack, yBack), P(x1, zFront, yFront), P(x0, zFront, yFront), WOOD, { out: [0, -1, 0], emissive: detailed ? [0.35, 0.22, 0.1] : undefined });
  b.quad(P(x0, zFront, yFront), P(x1, zFront, yFront), P(x1, zFront, yFront + th), P(x0, zFront, yFront + th), WOOD_DARK, { out: [0, 0, -1] });
  b.quad(P(x0, zBack, yBack), P(x0, zFront, yFront), P(x0, zFront, yFront + th), P(x0, zBack, yBack + th), WOOD_DARK, { out: [-1, 0, 0] });
  b.quad(P(x1, zBack, yBack), P(x1, zFront, yFront), P(x1, zFront, yFront + th), P(x1, zBack, yBack + th), WOOD_DARK, { out: [1, 0, 0] });
  if (detailed) {
    // timber ribs under the canopy and slender steel columns inside the plaza
    for (let x = x0 + 2.5; x < x1 - 1; x += 4.25) {
      b.beam([x, yBack - 0.05, zBack], [x, yFront - 0.05, zFront], 0.35, 0.7, WOOD_DARK, { up: [0, 1, 0] });
    }
    for (const x of [-48, -35, -22]) {
      const z = -20;
      b.cylinder(x, foot, z, 0.3, 0.3, yAt(z) - foot - 0.1, STEEL, { n: 6 });
      b.light(x, yAt(z) - 1.5, z, WARM, 5);
    }
    b.light(5, 4, -26.5, WARM, 6);
    b.light(4, TOWER_TOP + 3, -26, COOL, 3);
  }
  b.light(4, 93.5, -3, [1.0, 0.15, 0.1], detailed ? 1.8 : 4, { kind: 'blink', period: 3.1 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return Math.round(footY(ctx)) + ':' + roadsReady(ctx);
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(TOWER, f, 6), ...polyCollider(WING, f, 6)];
}

export const beacon = { x: 4, y: 100, z: 0 };
