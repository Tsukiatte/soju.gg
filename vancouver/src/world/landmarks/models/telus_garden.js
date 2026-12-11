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

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // tower: clear glass, lobby glazing, white slab edges every few floors
  b.prism(TOWER, foot, TOWER_TOP, GLASS, { top: GREEN });
  b.prism(CROWN, TOWER_TOP, 90, MECH, { top: SLAB });
  b.prism(MECH_A, 90, 93, MECH, { top: SLAB });
  b.prism(MECH_B, 90, 93, MECH, { top: SLAB });
  if (detailed) {
    b.windowRing(TOWER, 0.5, 6.5, GLASS_DARK, { style: 'curtain', bay: 3.0, rows: 1, lit: 0.9, minLen: 2, seed: 2 });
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
    b.windowRing(WING, 0.5, WING_TOP - 0.5, GLASS, { style: 'curtain', bay: 3.0, rows: 7, lit: 0.5, minLen: 2, seed: 31 });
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
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...polyCollider(TOWER, f, 6), ...polyCollider(WING, f, 6)];
}

export const beacon = { x: 4, y: 100, z: 0 };
