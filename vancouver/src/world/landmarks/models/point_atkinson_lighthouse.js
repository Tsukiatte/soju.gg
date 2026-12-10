// Point Atkinson Lighthouse (1912), Lighthouse Park, West Vancouver: the entrance light of Burrard Inlet.
// An 18 m white hexagonal reinforced-concrete tower braced by six tapering buttresses, a gallery with
// a railing, and a red lantern room with a domed cap, on bare granite above the sea. About 650
// triangles, far LOD about 120. The keeper's houses behind it are generic buildings (not modelled).
//
// Measured from work/landmark_ref/point_atkinson_lighthouse.{png,json}: the Overture footprint is a
// 5.4 m hexagon-ish ring at the origin (LiDAR misses it: thinner than the 4 m cells and inside the
// forest edge); research height 18 m. The ground falls away towards the sea, so the plinth reaches
// down to the lowest terrain sample under it. Frame: world axes (`replace: true`; the stand-in is the
// removed footprint, which this tower covers).
import { Builder, circleCollider } from '../kit.js';

export const id = 'point_atkinson_lighthouse';

const WHITE = 0xf1efe8;
const CONCRETE = 0xb9b6ad;
const RED = 0xb02a22;
const DARK = 0x2a2626;
const GLASS = 0x2b383d;
const GLOW = [1.0, 0.86, 0.55];
const BEAM = [1.0, 0.95, 0.8];

const SHAFT_R0 = 2.1; // hexagon circumradius at the foot
const SHAFT_R1 = 1.75; // at the gallery
const SHAFT_TOP = 14.0;
const PH = Math.PI / 6; // hexagon corner phase (flat faces north / south)
const FIN = [[1.3, -1.0], [3.35, -1.0], [3.35, 0.7], [2.0, 13.4], [1.3, 13.4]]; // buttress (radius, height)
const GALLERY_R = 2.75;
const LANTERN_R = 1.35;

function groundMin(ctx, r) {
  let g = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g = Math.min(g, ctx.heightAt(Math.cos(a) * r, Math.sin(a) * r));
  }
  return g;
}

/** Box on the shaft face centred at compass-ish angle `deg` (0 = east, 90 = south), bottom at y. */
function faceBox(b, deg, y, w, h, color, emissive) {
  const r = (yy) => SHAFT_R0 + ((SHAFT_R1 - SHAFT_R0) * (yy - 0.6)) / (SHAFT_TOP - 0.6);
  const apo = r(y + h / 2) * Math.cos(Math.PI / 6); // face distance from the axis at mid-height
  b.save().rotateY((-deg * Math.PI) / 180);
  b.box(apo + 0.02, y, 0, 0.24, h, w, color, { emissive });
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  const foot = groundMin(ctx, 3.8) - 1.2;
  // concrete plinth on the granite
  b.cylinder(0, foot, 0, 3.8, 3.6, 0.6 - foot, CONCRETE, { n: 6, phase: PH, smooth: false });
  // shaft
  b.cylinder(0, 0.6, 0, SHAFT_R0, SHAFT_R1, SHAFT_TOP - 0.6, WHITE, { n: 6, phase: PH, smooth: false, top: false });
  // six buttresses at the corners
  for (let i = 0; i < 6; i++) {
    const a = PH + (i / 6) * Math.PI * 2;
    if (far && i % 2) continue;
    b.save().rotateY(-a);
    b.extrudeXY(FIN, -0.24, 0.24, WHITE);
    b.restore();
  }
  if (!far) {
    // small windows up the shaft on two faces, and the door facing the path (north-east)
    for (const k of [0, 3]) for (let w = 0; w < 4; w++) faceBox(b, k * 60, 3.2 + w * 2.6, 0.55, 0.95, GLASS, [0.9, 0.75, 0.5]);
    faceBox(b, -60, 0.6, 1.1, 2.2, RED);
  }
  // gallery deck with a corbelled underside, railing
  b.cylinder(0, SHAFT_TOP - 0.7, 0, SHAFT_R1 + 0.05, GALLERY_R, 0.7, WHITE, { n: 12, smooth: false, top: false });
  b.cylinder(0, SHAFT_TOP, 0, GALLERY_R, GALLERY_R, 0.3, RED, { n: 12, smooth: false });
  if (!far) {
    const ring = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ring.push([Math.cos(a) * (GALLERY_R - 0.15), SHAFT_TOP + 0.3, Math.sin(a) * (GALLERY_R - 0.15)]);
    }
    b.railing(ring, 1.05, DARK, { post: 1.4, rails: 2, size: 0.08 });
  }
  // lantern room: red base, glazing, red dome, ventilator ball
  const ly = SHAFT_TOP + 0.3;
  b.cylinder(0, ly, 0, LANTERN_R, LANTERN_R, 0.8, RED, { n: 8, smooth: false, top: false });
  b.cylinder(0, ly + 0.8, 0, LANTERN_R - 0.05, LANTERN_R - 0.05, 1.7, GLASS, { n: 8, smooth: false, top: false, emissive: GLOW });
  if (!far) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      b.box(Math.cos(a) * (LANTERN_R - 0.02), ly + 0.8, Math.sin(a) * (LANTERN_R - 0.02), 0.12, 1.7, 0.12, RED, { top: false });
    }
  }
  b.cylinder(0, ly + 2.5, 0, LANTERN_R + 0.2, LANTERN_R + 0.2, 0.25, RED, { n: 8, smooth: false, bottom: true });
  b.dome(0, ly + 2.75, 0, LANTERN_R + 0.1, 1.0, RED, { n: far ? 6 : 8, rings: far ? 2 : 3 });
  b.cylinder(0, ly + 3.7, 0, 0.12, 0.12, 0.35, DARK, { n: 4 });
  b.cylinder(0, ly + 4.05, 0, 0.3, 0.0, 0.3, DARK, { n: 5 });
  b.bakeAO({ ground: 0.6, height: 4, base: 0.75 });
  // the light: a steady glow in the lantern and the flash (Point Atkinson shows a white flash)
  b.light(0, ly + 1.6, 0, GLOW, far ? 6 : 3.2);
  b.light(0, ly + 1.6, 0, BEAM, far ? 22 : 14, { kind: 'blink', period: 5 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 450,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  return String(Math.round(groundMin(ctx, 3.8) * 4));
}

export const colliders = circleCollider(0, 0, 3.8, -2, 6, 6);
export const beacon = { x: 0, y: 26, z: 0 };
