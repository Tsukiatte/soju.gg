// Queen Elizabeth Theatre (1959), 630 Hamilton St: a modernist box. A full-height glazed lobby under a
// thin flat roof faces the plaza on the W Georgia side; behind it the auditorium block, the taller
// windowless fly tower over the stage and the lower backstage wing towards Dunsmuir.
// Massing from the generic buildings it replaces (Overture group 27): base part 167 to 12 m, house
// part 168 to 20 m, fly tower parts 170 / 173 to 28 / 31 m, backstage part 169 to 17 m.
// The low canopy strips along Hamilton St (parts 171, 172, 174) are left to the generic layer.
// Frame: yaw 45 deg (downtown grid). Local +z points south-west to the plaza and W Georgia St,
// -z north-east to Dunsmuir St, -x north-west to Hamilton St, +x south-east to Cambie St.
import { Builder, polyCollider } from '../kit.js';

export const id = 'queen_elizabeth_theatre';
export const yaw = Math.PI / 4;

const PANEL = 0xd3cec2;
const PANEL_DARK = 0xb5afa2;
const CONC = 0xbdb8ad;
const GLASS = 0x56707e;
const FRAME = 0x2f3336;
const ROOF = 0x84827d;
const WARM = [1.0, 0.82, 0.55];

const BASE = [[24, -72.3], [-27.1, -71.8], [-27.2, 23.3], [24.6, 22.8]]; // part 167, 0-12
const BASE_TOP = 12;
const LOBBY_Z = 4; // the glazed lobby runs from here to the plaza front
const HOUSE = [[13.2, -23.9], [-16.1, -24], [-20.9, 2.6], [-20.9, 14.6], [-12.7, 17.8], [9.9, 18.1], [18.5, 15.1], [18.1, 3.1]]; // part 168
const HOUSE_TOP = 20;
const FLY = [[-20.1, -23.8], [16.5, -24], [16.8, -45], [-20.5, -45.1]]; // part 170
const FLY_TOP = 28;
const FLY_CAP = [[-12.7, -38.5], [-12.4, -30.5], [10, -30.6], [9.9, -38.7]]; // part 173
const CAP_TOP = 31;
const BACK = [[15.6, -45.2], [16.9, -47.6], [16.6, -70.4], [-19.9, -70.4], [-19.9, -47.6], [-18.6, -45.2]]; // part 169
const BACK_TOP = 17;

function footY(ctx) {
  let m = 0;
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // base: precast panels behind, the glazed lobby box at the plaza end, a thin roof slab over the lobby
  const solid = [[24.1, -72.3], [-27.1, -71.8], [-27.15, LOBBY_Z], [24.4, LOBBY_Z]];
  const lobby = [[-26.6, LOBBY_Z - 0.5], [24.0, LOBBY_Z - 0.5], [24.1, 22.3], [-26.6, 22.8]];
  b.prism(solid, foot, BASE_TOP, PANEL, { top: ROOF });
  b.prism(lobby, foot, BASE_TOP - 0.8, GLASS, { top: false });
  b.prism([[-28.2, LOBBY_Z], [25.4, LOBBY_Z], [25.6, 25.8], [-28.2, 25.8]], BASE_TOP - 0.8, BASE_TOP, PANEL_DARK, { top: ROOF, bottom: PANEL });

  // auditorium, fly tower, backstage
  b.prism(HOUSE, BASE_TOP, HOUSE_TOP - 0.8, PANEL, { top: false });
  b.prism(HOUSE, HOUSE_TOP - 0.8, HOUSE_TOP, PANEL_DARK, { top: ROOF });
  b.prism(FLY, BASE_TOP, FLY_TOP, CONC, { top: ROOF });
  b.prism(FLY_CAP, FLY_TOP, CAP_TOP, CONC, { top: ROOF });
  b.prism(BACK, BASE_TOP, BACK_TOP, PANEL, { top: ROOF });

  if (detailed) {
    // lobby glazing: tall mullioned panes, lit warm at night
    b.windowRing(lobby, 0.3, BASE_TOP - 1.1, GLASS, { style: 'curtain', bay: 2.6, rows: 2, lit: 0.95, minLen: 4, seed: 3 });
    // thin vertical fins on the precast walls
    b.windowRing(solid, 1, BASE_TOP - 1, PANEL, { style: 'ribbon', bay: 5, rows: 1, lit: 0.25, minLen: 30, seed: 5 });
    for (let z = -66; z <= -2; z += 4) {
      b.box(-27.4, foot, z, 0.5, BASE_TOP - foot - 0.2, 0.35, PANEL_DARK, { top: false });
      b.box(24.1 + (0.3 * (z + 72.3)) / 76.3 + 0.2, foot, z, 0.5, BASE_TOP - foot - 0.2, 0.35, PANEL_DARK, { top: false });
    }
    // fly tower ribs
    for (let x = -16; x <= 13; x += 4.5) {
      b.box(x, BASE_TOP, -45.4, 0.5, FLY_TOP - BASE_TOP - 0.2, 0.6, CONC, { top: false });
    }
    // lobby columns behind the glass and roof plant
    for (let x = -22; x <= 20; x += 7) b.cylinder(x, foot, 24.2, 0.3, 0.3, BASE_TOP - 0.8 - foot, FRAME, { n: 6 });
    b.box(0, BACK_TOP, -58, 10, 2.2, 6, CONC, { top: ROOF });
    for (const x of [-18, -6, 6, 18]) b.light(x, 9, 24.5, WARM, 6);
  }
  b.bakeAO({ ground: foot, height: 7, base: 0.8 });
  b.light(-1, CAP_TOP + 0.6, -34.6, [1.0, 0.15, 0.1], detailed ? 1.6 : 3.5, { kind: 'blink', period: 3.4 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 550,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 6);
}

export const beacon = { x: 0, y: 40, z: -10 };
