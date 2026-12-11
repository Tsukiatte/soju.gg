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

/**
 * Street storey on a slope: the walls of `poly` run from 1.2 m under the terrain at each corner (sampled
 * every <= 10 m) up to y1, and the shopfront glazing of each piece starts at its own pavement, so the
 * doors step down the hill instead of sinking into it. g: windowWall options + { h, bay, minLen, skip: [edge] }
 * (null: no glazing, one wall piece per edge, for the far LOD).
 */
function streetStorey(b, ctx, poly, y1, color, g) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < poly.length; i++) {
    let a = poly[i];
    let c = poly[(i + 1) % poly.length];
    if (area > 0) [a, c] = [c, a]; // a -> c now runs left to right seen from outside
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    const n = g ? Math.max(1, Math.ceil(len / 10)) : 1;
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n];
      const q = [a[0] + ((c[0] - a[0]) * (k + 1)) / n, a[1] + ((c[1] - a[1]) * (k + 1)) / n];
      const hp = ctx.heightAt(p[0], p[1]);
      const hq = ctx.heightAt(q[0], q[1]);
      b.quad([p[0], hp - 1.2, p[1]], [q[0], hq - 1.2, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, { out: [nx, 0, nz] });
      if (!g || len / n < (g.minLen ?? 3) || (g.skip && g.skip.includes(i))) continue;
      const gy0 = Math.max(hp, hq) + 0.3;
      const gy1 = Math.min(y1 - 0.3, gy0 + g.h);
      if (gy1 - gy0 > 1.2) b.windowWall(p, q, gy0, gy1, g.color ?? color, { ...g, cols: Math.max(1, Math.round(len / n / (g.bay ?? 3))), seed: (g.seed ?? 0) + i * 7 + k });
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);

  // base: precast panels behind, the glazed lobby box at the plaza end, a thin roof slab over the lobby
  const solid = [[24.1, -72.3], [-27.1, -71.8], [-27.15, LOBBY_Z], [24.4, LOBBY_Z]];
  const lobby = [[-26.6, LOBBY_Z - 0.5], [24.0, LOBBY_Z - 0.5], [24.1, 22.3], [-26.6, 22.8]];
  // precast walls of the base follow the slope (Hamilton St climbs towards Dunsmuir), tall slot windows
  // start at the pavement of each bay; the wall behind the lobby glass gets none
  streetStorey(b, ctx, solid, BASE_TOP - 0.6, PANEL, detailed ? { h: 10, style: 'ribbon', bay: 5, rows: 1, lit: 0.25, minLen: 3, seed: 5, skip: [2] } : null);
  b.prism(solid, BASE_TOP - 0.6, BASE_TOP, PANEL_DARK, { top: ROOF });
  // glazed lobby: its glass also starts at the pavement of each bay (skip the wall hidden in the base)
  streetStorey(b, ctx, lobby, BASE_TOP - 0.8, GLASS, detailed ? { h: 12, style: 'curtain', bay: 2.6, rows: 2, lit: 0.95, minLen: 3, seed: 3, skip: [0] } : null);
  b.prism([[-28.2, LOBBY_Z], [25.4, LOBBY_Z], [25.6, 25.8], [-28.2, 25.8]], BASE_TOP - 0.8, BASE_TOP, PANEL_DARK, { top: ROOF, bottom: PANEL });

  // auditorium, fly tower, backstage
  b.prism(HOUSE, BASE_TOP, HOUSE_TOP - 0.8, PANEL, { top: false });
  b.prism(HOUSE, HOUSE_TOP - 0.8, HOUSE_TOP, PANEL_DARK, { top: ROOF });
  b.prism(FLY, BASE_TOP, FLY_TOP, CONC, { top: ROOF });
  b.prism(FLY_CAP, FLY_TOP, CAP_TOP, CONC, { top: ROOF });
  b.prism(BACK, BASE_TOP, BACK_TOP, PANEL, { top: ROOF });

  if (detailed) {
    // thin vertical fins on the precast walls, each standing just under the pavement at its own spot
    for (let z = -66; z <= -2; z += 4) {
      for (const x of [-27.4, 24.1 + (0.3 * (z + 72.3)) / 76.3 + 0.2]) {
        const y0 = ctx.heightAt(x, z) - 1;
        b.box(x, y0, z, 0.5, BASE_TOP - 0.2 - y0, 0.35, PANEL_DARK, { top: false });
      }
    }
    // fly tower ribs
    for (let x = -16; x <= 13; x += 4.5) {
      b.box(x, BASE_TOP, -45.4, 0.5, FLY_TOP - BASE_TOP - 0.2, 0.6, CONC, { top: false });
    }
    // lobby columns behind the glass and roof plant
    for (let x = -22; x <= 20; x += 7) {
      const y0 = ctx.heightAt(x, 24.2) - 1;
      b.cylinder(x, y0, 24.2, 0.3, 0.3, BASE_TOP - 0.8 - y0, FRAME, { n: 6 });
    }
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
