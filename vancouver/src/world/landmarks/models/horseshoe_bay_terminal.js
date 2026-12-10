// Horseshoe Bay ferry terminal (BC Ferries), West Vancouver: the end of Highway 1 on the mainland.
// What you recognise from the Sea-to-Sky Highway above and from the holding lanes: three white
// double-ended ferries lying nose-in at the head of the cove, the steel ramp gantries at the tips of
// the double-deck loading ramps, the enclosed passenger walkways on stilts and the pile dolphins.
// The ramps, holding lanes and terminal buildings come from the roads / buildings systems
// (`replace: false`); this model stands in the water at the ramp tips.
//
// Measured from work/landmark_ref/horseshoe_bay_terminal.{png,json} and the loaded road edges
// "Berth 1/2/3" (local metres, +x east, +z south): the ramp tips are at (54, -180), (88, -205) and
// (131, -239), 12.6-13.9 m above the sea, and the ramps run out along bearings 0, 4 and 11 deg.
// The LiDAR caught two ships 115-120 m long (the low ends are lost in the 4 m cells) at berths 1 and 2:
// C-class ferries (139 m x 27 m); berth 3 gets the smaller Bowen Island ferry (96 m x 21 m).
// Frame: world axes (no `yaw` export); each berth has its own bearing. Sea level is local
// y = -ctx.groundY in the world, -7.6 (the sheet's terrain height at the origin) in the viewer.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'horseshoe_bay_terminal';

const NAVY = 0x1e2d55; // boot-top
const WHITE = 0xf0f1ee;
const BLUE = 0x2e5aa8; // hull stripe
const DECK = 0x8f9497;
const WIN = 0x3a4a5a;
const PORTAL = 0x23262b;
const FUNNEL_TOP = 0x243a74;
const BOAT = 0xe2702a;
const STEEL = 0x3f6c95;
const STEEL_DARK = 0x2c4a66;
const WALKWAY = 0xd9dcdc;
const DOLPHIN = 0x4a4642;
const LAMP = [1.0, 0.9, 0.7];
const RED = [1.0, 0.15, 0.1];
const GREEN = [0.2, 1.0, 0.35];

const SHEET_GROUND = 7.6; // terrain at the origin above the sea (reference sheet), for the viewer
const GAP = 4; // ramp tip to the ship's end
const GANTRY_HALF = 9.2; // tower planes either side of the ramp axis (deck slab edge is 5.3 m out)
const WALK_OFF = -12; // passenger walkway axis, left of the ramp axis
const WALK_BACK = 24; // walkway length from the ship back towards the land

/**
 * Berths: road name, ramp-tip (local x, z) and its height above the sea when no road data is
 * loaded, bearing out to sea (deg), ship length / beam (0 = empty berth).
 */
const BERTHS = [
  { name: 'berth 1', x: 54, z: -180, y: 12.9, brg: 0, ship: 139, beam: 27 },
  { name: 'berth 2', x: 88, z: -205, y: 13.9, brg: 4, ship: 139, beam: 27 },
  { name: 'berth 3', x: 131, z: -239, y: 12.6, brg: 11, ship: 96, beam: 21 },
];

function seaY(ctx) {
  return ctx.world ? -ctx.groundY : -SHEET_GROUND;
}

/** Ramp-tip heights (local) read from the loaded road edges named "Berth N", else the measured ones. */
function rampTips(ctx) {
  const sea = seaY(ctx);
  const edges = ctx.roads && ctx.roads.edges;
  return BERTHS.map((r) => {
    let best = null;
    if (edges && edges.size) {
      const [wx, wz] = ctx.toWorld(r.x, r.z);
      let bd = 12 * 12;
      for (const e of edges.values()) {
        const p = e.pts;
        if (!p || !(e.name || '').toLowerCase().includes(r.name)) continue;
        for (let i = 0; i < p.length; i += 3) {
          const d = (p[i] - wx) ** 2 + (p[i + 2] - wz) ** 2;
          if (d < bd) {
            bd = d;
            best = p[i + 1] - ctx.groundY;
          }
        }
      }
    }
    return { ...r, tipY: best ?? sea + r.y, fromRoads: best != null };
  });
}

/**
 * Double-ended car ferry centred on the current origin at the waterline, ends along z. `deck` = height
 * of the upper car deck above the sea (the berth's ramp tip), so the ramp runs straight into the
 * upper car-deck portal; the lower car deck opens near the waterline.
 */
function ferry(b, L, B, deck, far) {
  const HULL_TOP = deck + 4.6;
  const end = Math.min(16, L * 0.12);
  const hull = [[-B / 2, -L / 2 + end], [-B * 0.3, -L / 2], [B * 0.3, -L / 2], [B / 2, -L / 2 + end],
    [B / 2, L / 2 - end], [B * 0.3, L / 2], [-B * 0.3, L / 2], [-B / 2, L / 2 - end]];
  b.prism(hull, -4, 2, NAVY, { top: false });
  b.prism(hull, 2, HULL_TOP - 1.5, WHITE, { top: false });
  b.prism(hull, HULL_TOP - 1.5, HULL_TOP, BLUE, { top: DECK });
  // car-deck portals at both ends (lower and upper car deck)
  for (const s of [-1, 1]) {
    b.box(0, 2.6, s * (L / 2 - 0.15), B * 0.46, 4.6, 0.5, PORTAL);
    b.box(0, deck - 0.2, s * (L / 2 - 0.15), B * 0.46, 4.3, 0.5, PORTAL);
  }
  const t1 = [[-B / 2 + 1, -L * 0.34], [B / 2 - 1, -L * 0.34], [B / 2 - 1, L * 0.34], [-B / 2 + 1, L * 0.34]];
  const t2 = [[-B / 2 + 3, -L * 0.2], [B / 2 - 3, -L * 0.2], [B / 2 - 3, L * 0.2], [-B / 2 + 3, L * 0.2]];
  const y1 = HULL_TOP + 5;
  const y2 = y1 + 3;
  b.prism(t1, HULL_TOP, y1, WHITE, { top: DECK });
  b.prism(t2, y1, y2, WHITE, { top: DECK });
  if (!far) {
    b.windowRing(t1, HULL_TOP + 1.1, HULL_TOP + 4.1, WIN, { style: 'ribbon', bay: 3, rows: 1, lit: 0.85, minLen: 8 });
    b.windowRing(t2, y1 + 0.7, y2 - 0.6, WIN, { style: 'ribbon', bay: 3, rows: 1, lit: 0.6, minLen: 8, seed: 9 });
    b.windowRing(hull, deck + 0.8, deck + 2.6, WIN, { style: 'ribbon', bay: 6, rows: 1, lit: 0.35, minLen: 10, seed: 4 });
    for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) b.box(sx * (B / 2 - 1.7), y1 + 0.2, -L * 0.2 + k * L * 0.13, 1.6, 1.4, 5.5, BOAT);
  }
  // wheelhouses at both ends, funnels, mast
  for (const s of [-1, 1]) {
    const zw = s * (L * 0.34 - 3);
    b.box(0, y1, zw, B - 1.4, 3.4, 5, WHITE, { top: DECK });
    if (!far) {
      const xl = s > 0 ? -(B / 2 - 0.7) : B / 2 - 0.7; // left end of the face, seen from outside
      b.windowWall([xl, zw + s * 2.5], [-xl, zw + s * 2.5], y1 + 1.2, y1 + 3.0, WIN, { cols: 8, rows: 1, style: 'ribbon', lit: 0.4 });
    }
    b.box(0, y2, s * 8, 4.2, 4.2, 6, WHITE, { taper: [0.9, 0.85] });
    b.box(0, y2 + 4.2, s * 8, 3.8, 1.1, 5.1, FUNNEL_TOP);
  }
  b.mast(0, y2, 0, 7, 0.22, WHITE, { r1: 0.1, n: 4 });
  b.light(0, y2 + 7.6, 0, LAMP, far ? 5 : 2.4);
  b.light(-B / 2, HULL_TOP - 2, 0, RED, far ? 4 : 2.0);
  b.light(B / 2, HULL_TOP - 2, 0, GREEN, far ? 4 : 2.0);
}

/** Ramp gantry over the ramp tip: two braced steel towers, portal beam, hoist house, apron plate. */
function gantry(b, sea, tipY, far) {
  const top = tipY + 11;
  for (const s of [-1, 1]) {
    const x = s * GANTRY_HALF;
    if (far) {
      b.box(x, sea - 2, 0, 2.2, top - sea + 2, 3, STEEL);
    } else {
      b.truss([x, sea - 2, 1.5], [x, top, 1.5], 3, 5, STEEL, { type: 'x', up: [0, 0, -1], chord: 0.7, web: 0.3 });
      b.box(x, tipY - 1.4, 0, 2.4, 0.6, 3.8, STEEL_DARK, { bottom: true }); // bearing shelf
    }
  }
  b.box(0, top - 0.4, 0, 2 * GANTRY_HALF + 2.4, 1.6, 3.6, STEEL_DARK, { bottom: true });
  b.box(0, top + 1.2, 0, 6, 2.6, 3.6, STEEL, { top: STEEL_DARK });
  b.light(0, top + 4.4, 0, RED, far ? 5 : 2.2, { kind: 'blink', period: 2 });
  if (!far) {
    for (const s of [-1, 1]) b.light(s * (GANTRY_HALF - 1.5), top - 1.0, -1.9, LAMP, 2.6);
    // hinged apron plate between the ramp tip and the ship (no road deck there)
    b.box(0, tipY - 0.55, -GAP / 2 - 0.3, 7.6, 0.4, GAP - 0.4, STEEL_DARK, { bottom: true });
  }
}

/** Enclosed passenger walkway on two trestles, from the land side down to the ship's deck edge. */
function walkway(b, ctx, rot, tipY, sea) {
  const y0 = tipY + 4.7; // floor level with the ferry's open deck (hull top = upper car deck + 4.6)
  const z0 = -GAP + 0.6;
  const z1 = WALK_BACK;
  const len = z1 - z0;
  const zc = (z0 + z1) / 2;
  b.box(WALK_OFF, y0, zc, 2.8, 3.0, len, WALKWAY, { bottom: shade(WALKWAY, 0.6), top: DECK });
  const xa = WALK_OFF - 1.4;
  const xb = WALK_OFF + 1.4;
  b.windowWall([xa, z0], [xa, z1], y0 + 0.9, y0 + 2.4, WIN, { cols: 8, rows: 1, style: 'ribbon', lit: 0.9 });
  b.windowWall([xb, z1], [xb, z0], y0 + 0.9, y0 + 2.4, WIN, { cols: 8, rows: 1, style: 'ribbon', lit: 0.9 });
  for (const z of [z1 - 3, zc]) {
    const [wx, wz] = rot(WALK_OFF, z);
    const g = Math.max(sea, ctx.heightAt(wx, wz)) - 2;
    for (const dx of [-1.1, 1.1]) b.box(WALK_OFF + dx, g, z, 0.5, y0 - g, 0.5, STEEL);
    b.box(WALK_OFF, y0 - 0.9, z, 3.2, 0.5, 0.6, STEEL_DARK, { bottom: true });
  }
}

function dolphins(b, L, B, far) {
  const offs = far ? [0.3, 0.8] : [0.08, 0.38, 0.68, 0.95];
  const x = B / 2 + 4;
  for (const sx of [-1, 1]) {
    for (const f of offs) {
      b.cylinder(sx * x, -8, -(GAP + f * L), 1.6, 1.3, 13.2, DOLPHIN, { n: far ? 5 : 7, top: shade(DOLPHIN, 1.2) });
    }
  }
}

function construct(ctx, far) {
  const b = new Builder();
  const sea = seaY(ctx);
  b.ao = false; // everything stands in the sea
  for (const r of rampTips(ctx)) {
    const a = (r.brg * Math.PI) / 180;
    // berth frame -> model local (for terrain samples): -z along the bearing, +x to its right
    const rot = (x, z) => [r.x + x * Math.cos(a) - z * Math.sin(a), r.z + x * Math.sin(a) + z * Math.cos(a)];
    b.save().translate(r.x, 0, r.z).yaw(a);
    gantry(b, sea, r.tipY, far);
    if (!far) walkway(b, ctx, rot, r.tipY, sea);
    b.save().translate(0, sea, 0);
    dolphins(b, r.ship, r.beam, far);
    if (r.ship) {
      b.save().translate(0, 0, -(GAP + r.ship / 2));
      ferry(b, r.ship, r.beam, Math.min(15, Math.max(8, r.tipY - sea)), far);
      b.restore();
    }
    b.restore();
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1500,
  far: (ctx) => construct(ctx, true),
};

/** rebuilt when the berth road edges arrive (ramp-tip heights) */
export function signature(ctx) {
  return rampTips(ctx).map((r) => (r.fromRoads ? r.tipY.toFixed(1) : 'f')).join(',');
}

/** gantry towers and walkway trestles stand beside the ramps */
export function colliders(ctx) {
  const out = [];
  const sea = seaY(ctx);
  for (const r of rampTips(ctx)) {
    const a = (r.brg * Math.PI) / 180;
    const rx = Math.cos(a); // berth-frame +x in model axes
    const rz = Math.sin(a);
    for (const s of [-1, 1]) {
      out.push(...boxCollider(r.x + rx * s * GANTRY_HALF, r.z + rz * s * GANTRY_HALF, 1.2, 3.6, sea - 2, r.tipY + 11, -a));
    }
  }
  return out;
}

export const beacon = { x: 95, y: 48, z: -260 };
