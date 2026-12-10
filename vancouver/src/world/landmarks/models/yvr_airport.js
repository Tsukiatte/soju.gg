// YVR Vancouver International Airport: the air traffic control tower between the Domestic and
// International terminals (1996, about 60 m), the landmark you read from across Sea Island.
// The terminals themselves stay generic buildings (`replace: false`); this model adds the tower,
// its podium and red obstruction beacons. About 700 triangles, far LOD about 150.
//
// Position: part "control_tower" of the landmark (local (265, -122) on
// work/landmark_ref/yvr_airport.png, LiDAR peak 56 m above ground there; the shaft rises out of the
// 17 m terminal connector roof). The cab is a flared, faceted, green-glazed drum, as on the real one.
import { Builder, circleCollider } from '../kit.js';

export const id = 'yvr_airport';

const CONCRETE = 0xd2d0c8;
const CONCRETE_DARK = 0xa9a79f;
const GLASS = 0x3f7f78; // YVR's green glass
const CAB_FRAME = 0xe4e4e0;
const ROOF = 0x8c9196;
const MAST = 0xc9ccd0;
const CAB_GLOW = [0.32, 0.6, 0.5];
const BEACON_RED = [1.0, 0.12, 0.08];
const WHITE_LIGHT = [0.9, 0.95, 1.0];

const TOWER_FALLBACK = [265.3, -121.6];
const SHAFT_R = 3.4;
const CAB_Y = 47; // underside of the flared cab
const CAB_R = 8.2;
const GLASS_H = 4.6;
const TOP_Y = 60; // tip of the mast

function towerPos(ctx) {
  const p = ctx && ctx.part ? ctx.part('control_tower') : null;
  return p || TOWER_FALLBACK;
}

function construct(ctx, far) {
  const b = new Builder();
  const [tx, tz] = towerPos(ctx);
  const g = ctx && ctx.heightAt ? ctx.heightAt(tx, tz) : 0;
  const n = far ? 8 : 12;
  b.save().translate(tx, g, tz);
  // podium (mostly hidden in the terminal connector roof) and the shaft with its service core ribs
  b.box(0, -2, 0, 14, 20, 14, CONCRETE_DARK, { top: ROOF });
  b.cylinder(0, -2, 0, SHAFT_R + 0.4, SHAFT_R, CAB_Y - 6 + 2, CONCRETE, { n, top: false });
  if (!far) {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      b.box(Math.cos(a) * (SHAFT_R - 0.2), 18, Math.sin(a) * (SHAFT_R - 0.2), 1.0, CAB_Y - 24, 1.0, CONCRETE_DARK, { rotY: -a });
    }
  }
  // flared cab: inverted cone, equipment floor, glazed drum leaning out, roof and parapet
  b.lathe([[SHAFT_R, CAB_Y - 6], [CAB_R - 1.2, CAB_Y - 0.8], [CAB_R, CAB_Y]], 0, 0, 0, CONCRETE, { n, smooth: false });
  b.cylinder(0, CAB_Y, 0, CAB_R, CAB_R, 1.6, CAB_FRAME, { n, smooth: false, top: false });
  b.ao = false;
  b.cylinder(0, CAB_Y + 1.6, 0, CAB_R - 0.3, CAB_R + 0.5, GLASS_H, GLASS, { n, smooth: false, top: false, emissive: CAB_GLOW });
  b.ao = true;
  const roofY = CAB_Y + 1.6 + GLASS_H;
  b.cylinder(0, roofY, 0, CAB_R + 0.9, CAB_R + 0.6, 1.0, CAB_FRAME, { n, smooth: false, top: ROOF, bottom: true });
  b.cylinder(0, roofY + 1.0, 0, 3.2, 2.6, 1.6, CONCRETE, { n: 8, top: ROOF });
  // antenna mast and radar
  b.mast(0, roofY + 2.6, 0, TOP_Y - roofY - 2.6, 0.32, MAST, { r1: 0.12, n: 5 });
  if (!far) {
    b.box(0, roofY + 4.0, 0, 3.6, 0.5, 0.7, MAST);
    for (const s of [-1, 1]) b.mast(s * 5.4, roofY + 1.0, 0, 3.2, 0.12, MAST, { r1: 0.08, n: 4 });
  }
  b.bakeAO({ ground: 18, height: 8, base: 0.8 });
  b.light(0, TOP_Y + 0.5, 0, BEACON_RED, far ? 9 : 5, { kind: 'blink', period: 1.8 });
  b.light(0, roofY + 1.8, 0, BEACON_RED, far ? 6 : 3.2, { kind: 'blink', period: 1.8, phase: 0.5 });
  if (!far) for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    b.light(Math.cos(a) * (CAB_R + 1.1), roofY + 0.5, Math.sin(a) * (CAB_R + 1.1), WHITE_LIGHT, 1.6);
  }
  b.restore();
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1500,
  far: (ctx) => construct(ctx, true),
};

export function colliders(ctx) {
  const [tx, tz] = towerPos(ctx);
  const g = ctx && ctx.heightAt ? ctx.heightAt(tx, tz) : 0;
  return circleCollider(tx, tz, 7, g - 2, g + 18, 8);
}

/** discovery marker over the tower (part position from the sheet) */
export const beacon = { x: TOWER_FALLBACK[0], y: TOP_Y + 6, z: TOWER_FALLBACK[1] };
