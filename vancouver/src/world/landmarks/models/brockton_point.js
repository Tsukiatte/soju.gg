// Brockton Point (Stanley Park): the most visited spot in the park. Nine carved and painted cedar
// totem poles stand in a gentle arc on the east edge of the lawn with the firs behind them, three
// Coast Salish welcome gateways (flat carved cedar portals with a round spindle-whorl disc) stand on
// the lawn in front of them, and 350 m east, on the tip of the point, the 1914 Brockton Point
// Lighthouse: a square white tower with a red band and red lantern on a concrete arch the seawall
// runs through. About 1,900 triangles, far LOD about 400.
//
// Placement from work/landmark_ref/brockton_point.{png,json}: the lawn is open (LiDAR < 2 m) from
// x -30 to +35 around the origin, the tall firs start at x +40; single LiDAR spikes at (38, -58)
// (9 m) and (2, 34) (5 m) are poles at the ends of the group. The poles are plain carved-colour
// poles (stacked figure bands, beaks, thunderbird wings), not copies of the real carvings.
// The lighthouse is the OSM part "lighthouse" at (303.8, -185.4); the seawall there runs along
// bearing ~150 deg. Frame: world axes.
import { Builder, circleCollider, boxCollider, shade } from '../kit.js';

export const id = 'brockton_point';

const CEDAR = 0x8a5b3b;
const RED = 0xa8312a;
const BLACK = 0x22201e;
const TURQ = 0x2e8a84;
const WHITE = 0xe8e3d8;
const OCHRE = 0xc49a3c;
const GRAVEL = 0x9d978a;
const CONCRETE = 0xc9c5bb;
const LT_RED = 0xb3271f;
const GLASS = 0x2c3a3e;
const GLOW = [1.0, 0.86, 0.55];
const SPOT = [1.0, 0.85, 0.6];

const FACE = (250 * Math.PI) / 180; // the poles face the lawn (west-south-west)
const PALETTE = [RED, BLACK, TURQ, CEDAR, WHITE, OCHRE];
/** poles: along-arc fraction, height (m), radius, top ('wings' | 'hat' | 'beak') */
const POLES = [
  [0.0, 9.0, 0.42, 'hat'], [0.12, 11.5, 0.5, 'wings'], [0.25, 8.0, 0.4, 'beak'], [0.37, 10.0, 0.46, 'hat'],
  [0.5, 12.0, 0.52, 'wings'], [0.62, 7.0, 0.38, 'beak'], [0.75, 9.5, 0.45, 'hat'], [0.87, 8.5, 0.42, 'wings'],
  [1.0, 6.5, 0.4, 'beak'],
];
const ARC_A = [30, -30];
const ARC_B = [13, 24];
const ARC_BULGE = 6; // the arc bows east, away from the lawn
const GATES = [[2, -20], [-3, 0], [-1, 20]];
const LIGHTHOUSE = { x: 303.8, z: -185.4, brg: 150 };
const SHEET_SEA = -4.0; // sea level below the origin (reference sheet), for the viewer

const hash = (i) => {
  const v = Math.sin(i * 57.31 + 3.7) * 43758.5453;
  return v - Math.floor(v);
};

function polePos(f) {
  const x = ARC_A[0] + (ARC_B[0] - ARC_A[0]) * f;
  const z = ARC_A[1] + (ARC_B[1] - ARC_A[1]) * f;
  // bow to the east (perpendicular to the chord, towards +x)
  const dx = ARC_B[0] - ARC_A[0];
  const dz = ARC_B[1] - ARC_A[1];
  const l = Math.hypot(dx, dz);
  const k = ARC_BULGE * 4 * f * (1 - f);
  return [x - (dz / l) * k * -1, z + (dx / l) * k * -1];
}

function pole(b, ctx, i, far) {
  const [f, H, r0, top] = POLES[i];
  const r = r0 * 1.25;
  const [x, z] = polePos(f);
  const g = ctx.heightAt(x, z);
  b.save().translate(x, g, z).yaw(FACE);
  b.cylinder(0, -0.2, 0, r + 0.55, r + 0.45, 0.35, GRAVEL, { n: 8, smooth: false }); // gravel ring
  const segs = far ? 2 : Math.max(3, Math.round(H / 2.2));
  const h = H / segs;
  for (let k = 0; k < segs; k++) {
    const c = PALETTE[Math.floor(hash(i * 11 + k) * PALETTE.length)];
    const y = k * h;
    const bulge = k === 0 ? 1.15 : 1.0 + 0.12 * hash(i * 5 + k);
    b.cylinder(0, y, 0, r * bulge, r * 0.92, h - 0.12, c, { n: far ? 6 : 8, smooth: false, top: false });
    if (!far) {
      b.cylinder(0, y + h - 0.12, 0, r * 0.95, r * 0.95, 0.12, BLACK, { n: 8, smooth: false, top: false });
      // a carved face on the front of every figure: brow band + beak / snout
      b.box(0, y + h * 0.55, -r * 0.9, r * 1.5, 0.16, 0.22, BLACK);
      if ((i + k) % 2 === 0) b.box(0, y + h * 0.3, -r * 0.95, r * 0.6, 0.3, 0.55, k % 3 === 0 ? RED : TURQ);
    }
  }
  if (top === 'wings') {
    const span = 1.9 + r * 2.2;
    b.box(0, H - 1.4, 0, 2 * span, 0.55, 0.32, BLACK, { taper: [1, 1] });
    if (!far) {
      // painted wing panels 5 cm proud of the black wing on both faces
      for (const s of [-1, 1]) b.box(s * span * 0.6, H - 1.55, 0.01, span * 0.6, 0.3, 0.44, TURQ);
      b.box(0, H - 0.35, -r * 0.8, 0.3, 0.35, 0.9, OCHRE); // beak (top 5 cm under the red head's top)
    }
    b.cylinder(0, H - 0.85, 0, r * 0.9, r * 0.75, 0.9, RED, { n: far ? 6 : 8, smooth: false });
  } else if (top === 'hat') {
    b.cylinder(0, H, 0, r * 0.95, r * 0.6, 0.5, BLACK, { n: 8, smooth: false, top: false });
    b.cylinder(0, H + 0.5, 0, r * 0.6, r * 0.6, 0.6, CEDAR, { n: 8, smooth: false });
  } else {
    b.cylinder(0, H, 0, r * 0.95, r * 0.5, 0.4, TURQ, { n: 8, smooth: false });
    if (!far) b.box(0, H - 0.7, -r * 0.9, 0.36, 0.36, 1.1, BLACK);
  }
  b.restore();
  if (!far) b.light(x - Math.sin(FACE) * -1.6, g + 0.4, z + Math.cos(FACE) * -1.6, SPOT, 1.6);
}

/** Coast Salish welcome gateway: two carved posts, a lintel and a spindle-whorl disc, facing the poles. */
function gateway(b, ctx, x, z, far) {
  const g = ctx.heightAt(x, z);
  b.save().translate(x, g, z).yaw(FACE); // painted side (-z) towards the lawn
  // two wide carved panels (posts) and a deep lintel: a portal, not a frame
  for (const s of [-1, 1]) {
    b.box(s * 2.1, -0.3, 0, 1.3, 5.3, 0.35, CEDAR, { top: false });
    if (!far) {
      b.box(s * 2.1, 3.0, -0.2, 0.9, 1.1, 0.06, BLACK);
      b.box(s * 2.1, 1.2, -0.2, 0.9, 1.3, 0.06, RED);
    }
  }
  b.box(0, 5.0, 0, 5.8, 0.9, 0.4, CEDAR, { bottom: true });
  if (!far) b.box(0, 5.25, -0.22, 4.6, 0.4, 0.06, TURQ);
  // spindle whorl disc on the lintel, painted rim
  b.save().translate(0, 6.75, 0).rotateX(Math.PI / 2);
  b.cylinder(0, -0.2, 0, 1.15, 1.15, 0.4, CEDAR, { n: far ? 8 : 12, smooth: false, bottom: true });
  if (!far) b.cylinder(0, -0.24, 0, 0.6, 0.6, 0.48, RED, { n: 10, smooth: false, bottom: true });
  b.restore();
  b.restore();
}

function lighthouse(b, ctx, far) {
  const { x, z, brg } = LIGHTHOUSE;
  const sea = ctx.world ? -ctx.groundY : SHEET_SEA;
  const g = ctx.world ? Math.max(sea, ctx.heightAt(x, z)) : sea + 2.5;
  b.save().translate(x, g, z).yaw((brg * Math.PI) / 180);
  // concrete arch over the seawall path (path runs along local z)
  b.box(0, -3, 0, 6.6, 3, 5.4, CONCRETE, { top: false });
  b.archWall(0, 0, 0, 6.6, 4.4, 5.4, CONCRETE, { count: 1, openW: 3.0, openH: 2.2, n: 6 });
  b.box(0, 4.4, 0, 7.0, 0.4, 5.8, CONCRETE);
  // square white tower, red band, gallery, red lantern
  b.box(0, 4.8, 0, 3.4, 5.6, 3.4, WHITE, { taper: 0.88 });
  b.box(0, 10.4, 0, 3.1, 0.9, 3.1, LT_RED);
  b.box(0, 11.3, 0, 4.0, 0.3, 4.0, LT_RED, { bottom: true });
  b.cylinder(0, 11.6, 0, 0.95, 0.95, 1.4, GLASS, { n: 8, smooth: false, top: false, emissive: GLOW });
  b.cylinder(0, 13.0, 0, 1.15, 0.0, 1.1, LT_RED, { n: 8, smooth: false, bottom: true });
  if (!far) {
    b.box(0, 5.2, -1.62, 0.9, 1.8, 0.2, LT_RED); // door to the arch deck
    const ring = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ring.push([Math.cos(a) * 1.85, 11.6, Math.sin(a) * 1.85]);
    }
    b.railing(ring, 0.9, BLACK, { post: 1.4, rails: 2, size: 0.08 });
  }
  b.light(0, 12.3, 0, GLOW, far ? 7 : 3);
  b.light(0, 12.3, 0, [1.0, 0.3, 0.2], far ? 16 : 11, { kind: 'blink', period: 3 });
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  for (let i = 0; i < POLES.length; i++) pole(b, ctx, i, far);
  for (const [x, z] of GATES) gateway(b, ctx, x, z, far);
  b.bakeAO({ ground: 0, height: 3, base: 0.8 });
  b.ao = false;
  lighthouse(b, ctx, far);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, true),
};

export function signature(ctx) {
  return String(Math.round(ctx.heightAt(0, 0) * 4)) + ':' + (ctx.world ? Math.round(ctx.groundY) : 'v');
}

export function colliders(ctx) {
  const out = [];
  for (const [f, , r] of POLES) {
    const [x, z] = polePos(f);
    const g = ctx.heightAt(x, z);
    out.push(...circleCollider(x, z, r + 0.2, g - 1, g + 4, 6));
  }
  for (const [x, z] of GATES) {
    const g = ctx.heightAt(x, z);
    for (const s of [-1, 1]) {
      const a = FACE;
      out.push(...boxCollider(x + Math.cos(a) * s * 2.1, z + Math.sin(a) * s * 2.1, 1.3, 0.4, g - 1, g + 4, -a));
    }
  }
  return out;
}

export const beacon = { x: 18, y: 22, z: -10 };
