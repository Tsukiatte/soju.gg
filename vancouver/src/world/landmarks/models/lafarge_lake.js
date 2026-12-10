// Lafarge Lake, Coquitlam: the lake itself is the water layer, so this adds only the built thing on
// it, the floating display fountain at the middle of the lake: a float ring, a tall central jet with
// a ring of smaller jets round it, lit from below at night (the lake is the centre of the winter
// "Lights at Lafarge"). About 400 triangles, far LOD about 60.
//
// Placed at the landmark origin, which the in-world check (shots/lm-east-w6-0.png) shows is open water
// near the middle of the lake. Ground (DTM) at the origin is the lake surface (LiDAR returns +0.0 m).
import { Builder } from '../kit.js';

export const id = 'lafarge_lake';

const FLOAT = 0x3c4246;
const SPRAY = 0xeef6fb;
const SPRAY_GLOW = [0.75, 0.88, 1.0];
const RING_GLOW = [0.55, 0.75, 1.0];

const JET_H = 18;
const SIDE_JETS = 8;
const SIDE_R = 4.2;
const SIDE_H = 6;

function waterY(ctx) {
  return ctx.heightAt(0, 0);
}

function construct(ctx, far) {
  const b = new Builder();
  b.ao = false;
  const y = waterY(ctx);
  b.cylinder(0, y - 0.3, 0, 5.4, 5.4, 0.55, FLOAT, { n: far ? 8 : 16, smooth: false });
  // central jet: three stacked tapered columns, a falling spray skirt round its foot
  b.cylinder(0, y, 0, 0.9, 0.55, JET_H * 0.45, SPRAY, { n: far ? 5 : 8, emissive: SPRAY_GLOW });
  b.cylinder(0, y + JET_H * 0.45, 0, 0.55, 0.3, JET_H * 0.4, SPRAY, { n: far ? 5 : 8, emissive: SPRAY_GLOW });
  b.cylinder(0, y + JET_H * 0.85, 0, 0.3, 0.05, JET_H * 0.15, SPRAY, { n: 6, emissive: SPRAY_GLOW });
  if (!far) {
    b.cylinder(0, y, 0, 3.2, 1.1, 2.4, SPRAY, { n: 12, emissive: SPRAY_GLOW });
    for (let i = 0; i < SIDE_JETS; i++) {
      const a = (i / SIDE_JETS) * Math.PI * 2;
      const x = Math.cos(a) * SIDE_R;
      const z = Math.sin(a) * SIDE_R;
      // each side jet leans outwards
      b.tube([x, y + 0.2, z], [x * 1.35, y + SIDE_H, z * 1.35], 0.28, SPRAY, { n: 5, r1: 0.1, emissive: SPRAY_GLOW });
      b.light(x, y + 0.5, z, RING_GLOW, 2.2);
    }
  }
  b.light(0, y + JET_H * 0.6, 0, SPRAY_GLOW, far ? 10 : 6);
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(waterY(ctx) * 4));
}

export const colliders = [];

export const beacon = { x: 0, y: 26, z: 0 };
