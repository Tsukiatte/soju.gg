// "Giants": the six cement silos of the concrete plant on Granville Island (1415 Johnston Street, east of
// the Public Market), painted in 2014 as six giant figures. Drawn as six painted silos in a row with the
// conveyor gallery on top; the figures are simplified to flat colour bands (shoes, trousers, striped
// shirt, yellow skin, hair or hat) and a plain face (eyes, brows, mouth) on the north-east side, which
// faces the water of False Creek. Generic, not a copy of the mural.
//
// Placement from the generic building data: six LiDAR octagons (6.9 m across, 33 m high) in a straight
// row at 7.6 m centres, bearing ~140 deg (NW -> SE). Their centroids are stored below relative to the
// landmark origin (world -19161.7, -6836.0); the generic boxes are removed by the entry's "clear"
// regions in data/landmarks.json. World axes (no yaw): +x east, +z south.
// About 2,100 triangles near, ~400 far.
import { Builder, circleCollider, shade } from '../kit.js';

export const id = 'granville_island_giants';

// generic silo centroids (world) minus the origin
const SILOS = [
  [-11.6, -14.6], [-7.1, -8.7], [-2.5, -2.9], [2.5, 2.9], [7.3, 8.8], [12.5, 14.6],
];
const R = 3.55; // silo radius (LiDAR octagons 6.9 m across)
const H = 33; // silo height (LiDAR)
const SKIN = 0xf0c431;
const CONCRETE = 0xb9b5ac;
const GALLERY = 0x9c9a94;
const DARK = 0x26221f;
const WHITE = 0xf4f1e8;
const MOUTH = 0x9e2b2b;
// per figure: shoes, trousers, shirt stripes [a, b], hair or hat
const FIGURES = [
  [0x2a2624, 0x3a5fa8, [0xd9443b, 0xf0c33c], 0x2f9d6a],
  [0x5a3a26, 0x7a3e8c, [0x39a96b, 0xf08a2c], 0x2b2b2b],
  [0x2a2624, 0xd36a2a, [0x2c7fc4, 0xe9e2d0], 0xc8323a],
  [0x3d2c22, 0x2f8f8a, [0xe5b52e, 0x8a3fa0], 0x3a2a20],
  [0x2a2624, 0xb8323f, [0x3d6fd0, 0x7bc043], 0xe9a23b],
  [0x4b3a2e, 0x45505e, [0xef6aa0, 0x2c9fd0], 0x2b2b2b],
];
// face direction: perpendicular to the row, towards the north-east (the water)
const ROW = [SILOS[5][0] - SILOS[0][0], SILOS[5][1] - SILOS[0][1]];
const ROW_L = Math.hypot(ROW[0], ROW[1]);
const FACE_YAW = Math.atan2(ROW[1] / ROW_L, -ROW[0] / ROW_L); // rotateY(a) sends local +z to (sin a, cos a) = (row.z, -row.x)

function silo(b, i, far) {
  const [x, z] = SILOS[i];
  const [shoes, trousers, shirt, hair] = FIGURES[i];
  if (far) {
    b.lathe([[R, -3], [R, 13], [R, 23], [R, 31], [R, H]], x, 0, z, SKIN, { n: 8, colors: [trousers, shirt[0], SKIN, hair] });
  } else {
    b.lathe([[R, -3], [R, 2.2], [R, 13], [R, 16.3], [R, 19.6], [R, 23], [R, 31], [R, H]], x, 0, z, SKIN, {
      n: 16, colors: [shoes, trousers, shirt[0], shirt[1], shirt[0], SKIN, hair],
    });
  }
  // coping ring and roof
  b.cylinder(x, H, z, R + 0.18, R + 0.18, 0.45, shade(CONCRETE, 0.95), { n: far ? 8 : 16 });
  if (far) return;
  // face on the north-east side: local frame with +z pointing out of the face
  b.save().translate(x, 0, z).rotateY(FACE_YAW);
  const zf = R; // boxes 0.9 deep centred on the wall radius: inner faces inside the wall, outer 0.45 m proud
  for (const s of [-1, 1]) {
    b.box(s * 1.05, 26.4, zf, 1.1, 0.8, 0.9, WHITE); // eye white
    b.box(s * 1.05, 26.5, zf + 0.08, 0.45, 0.55, 0.9, DARK); // pupil, proud of the white
    b.box(s * 1.05, 27.55, zf, 1.3, 0.28, 0.9, shade(hair, 0.85)); // brow
  }
  b.box(0, 24.6, zf, 1.6, 0.34, 0.9, MOUTH);
  b.box(0, 25.3, zf + 0.05, 0.5, 0.75, 1.3, shade(SKIN, 0.85)); // nose
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  for (let i = 0; i < SILOS.length; i++) silo(b, i, far);
  // conveyor gallery along the tops of the row
  const [x0, z0] = SILOS[0];
  const [x1, z1] = SILOS[5];
  const ux = ROW[0] / ROW_L;
  const uz = ROW[1] / ROW_L;
  const y = H + 0.45;
  // the gallery floor sits 0.1 m into the coping rings (no shared plane)
  b.beam([x0 - ux * 2.5, y + 1.5, z0 - uz * 2.5], [x1 + ux * 2.5, y + 1.5, z1 + uz * 2.5], 3.0, 3.2, GALLERY, { caps: true });
  if (!far) {
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    b.save().translate(mx, 0, mz).rotateY(Math.atan2(-uz, ux));
    b.gable(0, y + 3.1, 0, ROW_L + 5.4, 0.9, 3.4, shade(GALLERY, 0.8));
    b.restore();
    b.light(x0, y + 4.4, z0, [1, 0.2, 0.12], 1.8);
    b.light(x1, y + 4.4, z1, [1, 0.2, 0.12], 1.8);
  }
  if (!far) b.bakeAO({ ground: 0, height: 6, base: 0.85 });
  return b.toObject(id + (far ? ':far' : ''));
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 900, far: (ctx) => construct(ctx, true) };

export const colliders = SILOS.flatMap(([x, z]) => circleCollider(x, z, R, -3, H));

export const beacon = { x: 0, y: H + 9, z: 0 };
