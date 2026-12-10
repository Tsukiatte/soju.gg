// Canada Line North Arm Bridge (2009): the SkyTrain crossing of the North Arm of the Fraser between
// Marine Drive station (Vancouver) and Bridgeport station (Richmond). An extradosed concrete bridge:
// 180 m main span between two low pylon pairs (one concrete leg on each side of the deck, joined by a
// cross beam under it), shallow cable fans into the main and back spans (139 m), and a pedestrian /
// bike deck hung beside the guideway, a little below it.
//
// The guideway deck, rails and the generic 30 m piers are drawn by the transit system (railMesh.js):
// this model adds the pylons, stays, pile caps and the side path only. Their positions come from the
// Canada Line centreline in data/rail.bin (path 3, points 1080..1140, tools/lm4_railtable.mjs), stored
// below relative to the landmark origin (world -18047.6, 802.0), so every leg and anchor sits on the
// real deck. The pylons are placed symmetrically about the summit of the rail profile (the y = 24.5 m
// plateau, local z -59..+60), i.e. at local z -90 and +90, 180 m apart.
// World axes (no yaw): +x east, +z south. y: absolute rail heights minus ctx.groundY.
// About 2,300 triangles near, ~500 far. Nothing stands inside the train envelope (deck half width).
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'canada_line_north_arm_bridge';

// [x, z, top of rail y (absolute), track half separation, ground] every 10 m, from data/rail.bin
const PATH = [
  [16.1, -328.9, 13.6, 2.0, 2.5], [15.7, -319.0, 13.8, 2.0, 2.7], [15.3, -309.0, 14.1, 2.0, 2.8],
  [14.9, -299.0, 14.4, 2.13, 2.8], [14.5, -289.0, 14.7, 2.13, 2.9], [14.1, -279.0, 15.1, 2.13, 3.0],
  [13.7, -269.0, 15.5, 2.13, 3.0], [13.4, -259.0, 15.9, 2.13, 3.0], [13.0, -249.0, 16.5, 2.13, 2.9],
  [12.6, -239.0, 17.0, 2.13, 2.9], [12.3, -229.0, 17.5, 2.25, 2.9], [11.9, -219.0, 18.1, 2.13, 2.8],
  [11.6, -209.0, 18.6, 2.13, 2.8], [11.3, -199.0, 19.3, 2.0, 2.8], [10.9, -189.1, 19.8, 1.88, 2.8],
  [10.5, -179.1, 20.3, 1.88, 2.8], [10.1, -169.1, 20.7, 1.88, 2.5], [9.6, -159.1, 21.1, 1.75, 1.7],
  [9.1, -149.1, 21.6, 1.75, 0.9], [8.5, -139.1, 22.1, 1.88, 0.1], [8.0, -129.1, 22.5, 1.88, 0.0],
  [7.4, -119.2, 23.0, 2.0, 0.0], [6.8, -109.2, 23.4, 2.13, 0.0], [6.2, -99.2, 23.7, 2.13, 0.0],
  [5.6, -89.2, 24.0, 2.25, 0.0], [5.0, -79.2, 24.2, 2.38, 0.0], [4.4, -69.2, 24.4, 2.38, 0.0],
  [3.8, -59.2, 24.5, 2.5, 0.0], [3.2, -49.2, 24.5, 2.63, 0.0], [2.6, -39.1, 24.5, 2.63, 0.0],
  [1.9, -29.0, 24.5, 2.75, 0.0], [1.3, -19.0, 24.5, 2.75, 0.0], [0.6, -8.9, 24.5, 2.88, 0.0],
  [0.0, 1.1, 24.5, 2.88, 0.0], [-0.7, 11.1, 24.5, 2.88, 0.0], [-1.3, 21.0, 24.5, 2.88, 0.0],
  [-2.0, 30.9, 24.5, 3.0, 0.0], [-2.6, 40.8, 24.5, 3.0, 0.0], [-3.3, 50.7, 24.5, 3.0, 0.0],
  [-3.9, 60.6, 24.5, 3.0, 0.0], [-4.6, 70.5, 24.4, 3.13, 0.0], [-5.3, 80.5, 24.3, 3.13, 0.0],
  [-5.9, 90.5, 24.1, 3.13, 0.0], [-6.6, 100.5, 24.0, 3.13, 0.0], [-7.2, 110.6, 24.0, 3.25, 0.0],
  [-7.9, 120.6, 23.9, 3.25, 0.0], [-8.5, 130.7, 23.9, 3.25, 0.0], [-9.2, 140.7, 23.9, 3.13, 0.0],
  [-9.9, 150.7, 23.8, 3.13, 0.0], [-10.5, 160.7, 23.5, 3.13, 0.0], [-11.2, 170.7, 23.0, 3.13, 0.0],
  [-11.9, 180.7, 22.4, 3.13, 0.0], [-12.5, 190.7, 21.8, 3.0, 0.0], [-13.2, 200.6, 21.1, 3.0, 0.0],
  [-13.8, 210.6, 20.5, 3.0, 0.0], [-14.5, 220.6, 19.8, 3.0, 0.0], [-15.3, 230.6, 19.1, 3.0, 0.0],
  [-16.1, 240.5, 18.5, 2.88, 0.5], [-17.1, 250.5, 18.0, 2.88, 1.2], [-18.4, 260.4, 17.5, 2.75, 1.8],
  [-19.8, 270.3, 16.9, 2.63, 2.3],
];

const DECK_EDGE = 1.65; // railMesh: deck half width = |half| + 1.65
const GIRDER_BOTTOM = -1.8; // railMesh: box girder bottom below top of rail
const PYLON_Z = [-90, 90]; // local z of the two pylon pairs (180 m main span)
const LEG_GAP = 0.45; // clearance from the deck edge (parapet) to the inner face of a leg
const LEG_W = 2.0; // leg width across the deck (at the deck)
const LEG_D = 4.2; // leg depth along the deck (at the deck)
const LEG_ABOVE = 19; // leg top above top of rail
const CAP_TOP = 2.2; // pile cap top above the water
const STAYS = 6; // stays per leg per side
const STAY_D0 = 22; // first deck anchor from the pylon (m along the deck)
const STAY_STEP = 11.5;
const PATH_IN = 2.9; // side path inner edge beyond the deck edge (outside the legs)
const PATH_W = 3.2;
const PATH_DROP = 2.3; // side path surface below top of rail
const PATH_Z = [-150, 252]; // side path between the two river banks (local z)

const CONCRETE = 0xc4c0b6;
const CONCRETE_DARK = 0x9d998f;
const STAY = 0xd9dadb;
const PATH_COL = 0x8f8a80;
const RAIL_COL = 0x5d6266;
const RED = [1.0, 0.18, 0.12];
const WHITE = [1.0, 0.95, 0.85];

/** centreline sample at local z: {x, y (relative to the origin ground), W (deck half width), e: east unit vector} */
function at(z, y0) {
  let i = 0;
  while (i < PATH.length - 2 && PATH[i + 1][1] < z) i++;
  const a = PATH[i];
  const b = PATH[i + 1];
  const t = Math.max(0, Math.min(1, (z - a[1]) / (b[1] - a[1])));
  const fx = b[0] - a[0];
  const fz = b[1] - a[1];
  const l = Math.hypot(fx, fz) || 1;
  return {
    x: a[0] + fx * t,
    z: a[1] + fz * t,
    y: a[2] + (b[2] - a[2]) * t - y0,
    W: Math.abs(a[3] + (b[3] - a[3]) * t) + DECK_EDGE,
    g: a[4] + (b[4] - a[4]) * t - y0,
    e: [fz / l, -fx / l], // right of travel towards +z = east
  };
}
const lat = (p, u, y) => [p.x + p.e[0] * u, y, p.z + p.e[1] * u];
const rotOf = (p) => Math.atan2(-p.e[1], p.e[0]);

function pylon(b, zp, y0, far) {
  const p = at(zp, y0);
  const rot = rotOf(p);
  const legU = p.W + LEG_GAP + LEG_W / 2;
  const bottom = Math.min(CAP_TOP, p.g + 0.6);
  // pile cap, just above the water line
  b.box(p.x, -4, p.z, 2 * (legU + LEG_W / 2 + 1.6), CAP_TOP + 4, LEG_D + 4.6, CONCRETE_DARK, { rotY: rot });
  // two legs: wide at the cap, slimmer and slightly narrower at the top
  const top = p.y + LEG_ABOVE;
  for (const s of [-1, 1]) {
    const lx = p.x + p.e[0] * s * legU;
    const lz = p.z + p.e[1] * s * legU;
    b.box(lx, bottom, lz, LEG_W * 1.25, p.y + GIRDER_BOTTOM - bottom, LEG_D * 1.2, CONCRETE, { rotY: rot, taper: [0.8, 0.833], top: false });
    b.box(lx, p.y + GIRDER_BOTTOM, lz, LEG_W, top - (p.y + GIRDER_BOTTOM), LEG_D, CONCRETE, { rotY: rot, taper: [0.82, 0.62] });
    if (!far) {
      // stay saddle band and the aircraft light on top
      b.box(lx, top - 7.2, lz, LEG_W * 0.9, 0.5, LEG_D * 0.72, CONCRETE_DARK, { rotY: rot });
      b.light(lx, top + 0.5, lz, RED, 2.0);
    }
  }
  // cross beam under the girder (the bar of the H); its top sits inside the box girder
  b.box(p.x, p.y + GIRDER_BOTTOM - 2.6, p.z, 2 * legU, 3.1, LEG_D * 0.86, CONCRETE, { rotY: rot });
  return { p, legU, top };
}

function stays(b, py, far) {
  const { p, legU, top } = py;
  const n = far ? 3 : STAYS;
  for (const s of [-1, 1]) {
    for (const dir of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        const kk = far ? k * 2 : k;
        const d = STAY_D0 + kk * STAY_STEP;
        const q = at(p.z + dir * d, py.y0);
        // outer stays leave the leg higher; they land on the deck edge, just outside the parapet
        const yTop = top - 7.0 + (kk / (STAYS - 1)) * 5.6;
        const a = lat(p, s * legU, yTop);
        a[2] += dir * (LEG_D * 0.31 * 0.5);
        const c = lat(q, s * (q.W + 0.3), q.y + 0.1);
        b.beam(a, c, far ? 0.4 : 0.22, far ? 0.4 : 0.22, STAY);
      }
    }
  }
}

function sidePath(b, y0, far, ctx) {
  // walkway deck beside the east edge of the guideway, below rail level
  const pts = [];
  for (let z = PATH_Z[0]; z <= PATH_Z[1] + 0.01; z += far ? 40 : 10) {
    const p = at(Math.min(z, PATH_Z[1]), y0);
    pts.push(p);
  }
  // per-segment beams so the width follows the deck edge exactly
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const c = pts[i + 1];
    const ua = a.W + PATH_IN + PATH_W / 2;
    const uc = c.W + PATH_IN + PATH_W / 2;
    b.beam(lat(a, ua, a.y - PATH_DROP - 0.35), lat(c, uc, c.y - PATH_DROP - 0.35), PATH_W, 0.7, PATH_COL, { caps: i === 0 || i === pts.length - 2 });
    if (!far) {
      // fascia rail on both sides of the walkway (1.15 m)
      for (const u of [a.W + PATH_IN + 0.08, a.W + PATH_IN + PATH_W - 0.08]) {
        const du = u - a.W;
        b.beam(lat(a, a.W + du, a.y - PATH_DROP + 1.15), lat(c, c.W + du, c.y - PATH_DROP + 1.15), 0.12, 0.12, RAIL_COL);
      }
      // hanger bracket from the girder side out under the walkway, skipped at the pylons
      if (!PYLON_Z.some((zp) => Math.abs(a.z - zp) < 5)) {
        b.beam(lat(a, a.W * 0.55, a.y + GIRDER_BOTTOM + 0.3), lat(a, a.W + PATH_IN + PATH_W, a.y - PATH_DROP - 0.75), 0.35, 0.35, CONCRETE_DARK, { up: [0, 0, 1] });
        if (i % 2 === 0) {
          for (const u of [a.W + PATH_IN + 0.08, a.W + PATH_IN + PATH_W - 0.08]) {
            const q = lat(a, u, 0);
            b.box(q[0], a.y - PATH_DROP - 0.05, q[2], 0.14, 1.26, 0.14, RAIL_COL);
          }
        }
      }
    }
  }
  if (!far) {
    // lamps along the walkway
    for (let i = 2; i < pts.length - 1; i += 4) {
      const p = pts[i];
      b.light(...lat(p, p.W + PATH_IN + PATH_W - 0.2, p.y - PATH_DROP + 3.2), WHITE, 1.6);
    }
  }
  // stair towers down to the river banks at both ends of the walkway
  for (const t of towers(ctx, y0)) {
    b.save().translate(t.x, 0, t.z).rotateY(t.rot);
    const hw = (PATH_W + 1.0) / 2;
    b.box(0, t.gy - 1.5, 0, hw * 2, t.top - t.gy + 1.5, 6.0, CONCRETE_DARK);
    if (!far) {
      // roof slab with a small overhang, a glazed stair slot on the outer face, a door at the foot
      b.box(0, t.top, 0, hw * 2 + 0.5, 0.4, 6.5, shade(CONCRETE_DARK, 0.85));
      b.box(hw, t.gy + 2.6, 0, 0.3, Math.max(1, t.top - t.gy - 3.6), 2.6, 0x4d6f7c, { emissive: [0.55, 0.62, 0.7] });
      b.box(hw, t.gy - 0.2, 0, 0.3, 2.5, 1.6, 0x3c4246);
      b.light(0, t.top + 1.9, 0, WHITE, 1.8);
    }
    b.restore();
  }
}

function towers(ctx, y0) {
  return PATH_Z.map((zEnd) => {
    const dz = zEnd < 0 ? -1 : 1;
    const p = at(zEnd + dz * 3.4, y0);
    const s = lat(p, p.W + PATH_IN + PATH_W / 2, 0);
    const gy = ctx && ctx.world ? ctx.heightAt(s[0], s[2]) : p.g;
    return { x: s[0], z: s[2], gy, top: p.y - PATH_DROP + 1.15, rot: rotOf(p) };
  });
}

function construct(ctx, far) {
  const y0 = ctx && Number.isFinite(ctx.groundY) ? ctx.groundY : 0;
  const b = new Builder();
  for (const zp of PYLON_Z) {
    const py = pylon(b, zp, y0, far);
    py.y0 = y0;
    stays(b, py, far);
  }
  sidePath(b, y0, far, ctx);
  if (!far) b.bakeAO({ ground: 0, height: 10, base: 0.82 });
  return b.toObject(id + (far ? ':far' : ''));
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 1300, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return ctx && ctx.world ? 'w' + Math.round((ctx.groundY || 0) * 10) : 'v';
}

export function colliders(ctx) {
  const y0 = ctx && Number.isFinite(ctx.groundY) ? ctx.groundY : 0;
  const out = [];
  for (const zp of PYLON_Z) {
    const p = at(zp, y0);
    const legU = p.W + LEG_GAP + LEG_W / 2;
    out.push(...boxCollider(p.x, p.z, 2 * (legU + LEG_W / 2 + 1.6), LEG_D + 4.6, -4, CAP_TOP + 3, rotOf(p)));
  }
  for (const t of towers(ctx, y0)) out.push(...boxCollider(t.x, t.z, PATH_W + 1.0, 6.0, t.gy - 1.5, t.gy + 4, t.rot));
  return out;
}

export const beacon = { x: 0, y: 48, z: 0 };
