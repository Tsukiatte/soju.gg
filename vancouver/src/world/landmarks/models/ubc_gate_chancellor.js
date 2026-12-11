// UBC entrance sign on Chancellor Boulevard at Western Parkway (north side, west of the junction): the
// same low concrete wall as the main entrance sign (ubc_gateway), smaller, with UBC and THE UNIVERSITY OF
// BRITISH COLUMBIA in plain block letters, a planting bed and uplights. It faces bearing 135 deg, towards
// the traffic arriving westbound along Chancellor Boulevard from Point Grey (north carriageway 17 m to the
// south), turned towards the road. No crest, no logo. About 500 triangles near, ~80 far.
// Placement from the road data (htp_ubca): north kerb + sidewalk at z = -7071; houses at z <= -7092 north.
import { Builder, boxCollider } from '../kit.js';
import { gatewaySign, gatewayLights } from './ubc_gateway.js';

export const id = 'ubc_gate_chancellor';

const DEG = Math.PI / 180;
const FACING = 135;
// dark granite panel between light concrete piers and cap: the steel UBC and the light name read against it
const SIGN = { L: 12, H: 3.0, T: 0.8, big: 1.2, small: 0.3, panel: 0x44484d, frame: 0xb7b0a2 };

function construct(ctx, detailed) {
  const b = new Builder();
  const y0 = gatewaySign(b, ctx, FACING, { ...SIGN, detailed });
  b.bakeAO({ ground: y0, height: 3, base: 0.75 });
  if (detailed) gatewayLights(b, FACING, y0, SIGN.L, SIGN.T);
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  return String(Math.round((ctx.heightAt ? ctx.heightAt(0, 0) : 0) * 10));
}

export function colliders() {
  return boxCollider(0, 0, SIGN.L + 1.4, SIGN.T + 0.8, -2, 4, -FACING * DEG);
}

export const beacon = { x: 0, y: 7, z: 0 };
