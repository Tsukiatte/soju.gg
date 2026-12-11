// One Burrard Place (2021), Hornby St at Drake St: a 54-storey glass residential tower, 167.6 m, with
// softly rounded corners, continuous white balcony bands that curve round the corners (drawn every
// second floor) and a darker glass crown, on a low podium. About 1,570 triangles near, ~120 far.
// Massing from the generic parts it replaces (group 37: tower:towers:28:177, 167.6 m, and its podium
// tower:towers:28:176, 14.1 m): the tower plate is fitted as a rounded rectangle (34 x 30 m) on the
// downtown grid; the podium is the generic outline. Frame: world axes; inside the file the plan is laid
// out in grid axes u (bearing 45 deg, along Hornby St) and v (bearing 135 deg, towards Hornby St).
import { Builder, polyCollider } from '../kit.js';

export const id = 'burrard_place';

const GLASS = 0x5d7a86;
const GLASS_FAR = 0x93a7ae;
const FRAME = 0xaebdc3;
const BAND = 0xeeefeb;
const CROWN = 0x2e3b43;
const PODIUM = 0xc4c6c2;
const PODIUM_GLASS = 0x56656b;
const ROOF = 0x85898b;
const WARM = [1.0, 0.84, 0.6];

const C45 = Math.SQRT1_2;
/** grid axes (u = bearing 45 deg, v = bearing 135 deg) -> local world [x, z] */
const uv = (u, v) => [C45 * (u + v), C45 * (v - u)];

/** rounded rectangle in grid axes, grown by g, as a world-axes outline */
function plan(g = 0, seg = 3) {
  const u0 = -16.5 - g;
  const u1 = 17.5 + g;
  const v0 = -16 - g;
  const v1 = 14 + g;
  const r = 7.5 + g;
  const out = [];
  const corners = [[u1 - r, v1 - r, 0], [u0 + r, v1 - r, 90], [u0 + r, v0 + r, 180], [u1 - r, v0 + r, 270]];
  for (const [cu, cv, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = ((a0 + (90 * i) / seg) * Math.PI) / 180;
      out.push(uv(cu + r * Math.cos(a), cv + r * Math.sin(a)));
    }
  }
  return out;
}

const PODIUM_POLY = [[44.7, -24.9], [25.1, -43.8], [1.4, -21.2], [-2.9, -25.7], [-20.8, -6.6], [-12.7, 11.9], [-1.6, 22.6]];
const PODIUM_TOP = 14.1;
const BODY_TOP = 150;
const TOP = 167.6;
const FLOOR = 3.05;

function footY(ctx) {
  let m = 0;
  for (const p of PODIUM_POLY) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const body = plan(0, detailed ? 3 : 2);
  const crown = plan(-0.6, detailed ? 3 : 2);

  b.prism(PODIUM_POLY, foot, PODIUM_TOP, PODIUM, { top: ROOF });
  b.prism(body, PODIUM_TOP, BODY_TOP, detailed ? GLASS : GLASS_FAR, { top: false });
  b.prism(crown, BODY_TOP, TOP, CROWN, { top: ROOF });
  if (detailed) {
    b.windowRing(PODIUM_POLY, 0.4, 5.2, PODIUM_GLASS, { style: 'curtain', bay: 3, rows: 1, lit: 0.75, minLen: 4, seed: 4 });
    b.windowRing(PODIUM_POLY, 6.2, PODIUM_TOP - 0.8, PODIUM, { style: 'punched', bay: 3.4, rows: 2, lit: 0.4, minLen: 4, seed: 9 });
    b.windowRing(body, PODIUM_TOP + 0.3, BODY_TOP - 0.3, FRAME, { style: 'curtain', bay: 2.2, rows: Math.round((BODY_TOP - PODIUM_TOP) / FLOOR), lit: 0.38, minLen: 1.5, seed: 11 });
    b.windowRing(crown, BODY_TOP + 1.2, TOP - 1.5, 0x3d4b53, { style: 'curtain', bay: 2.6, rows: 4, lit: 0.12, minLen: 1.5, seed: 23 });
    // balcony bands every second floor, curving round the corners
    const ring = plan(1.3, 3);
    for (let y = PODIUM_TOP + 2 * FLOOR; y < BODY_TOP - 1; y += 2 * FLOOR) {
      b.prism(ring, y - 0.2, y + 0.2, BAND, { bottom: true });
    }
    // lobby glow on the Hornby St side
    const l = [22.9, 0.2];
    b.light(l[0], 3.2, l[1], WARM, 8);
  }
  // white band where the crown starts (also in the far model)
  b.prism(plan(1.0, detailed ? 3 : 2), BODY_TOP - 0.6, BODY_TOP + 0.4, BAND, { bottom: true });
  b.bakeAO({ ground: foot + 2, height: 8, base: 0.75 });
  b.light(0, TOP + 0.6, 0, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.5 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 750,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(PODIUM_POLY, footY(ctx), 6);
}

export const beacon = { x: 0, y: TOP + 8, z: 0 };
