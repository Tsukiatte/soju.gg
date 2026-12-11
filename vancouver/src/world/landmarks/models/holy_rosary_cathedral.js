// Holy Rosary Cathedral (1900), Dunsmuir St at Richards: a Gothic Revival church of grey-buff
// sandstone with a steep grey roof, a cross plan with a round apse, a rose window over the pointed
// portal, and two unequal towers on the front: the tall bell tower with its spire (66 m on the scan)
// on one corner and a smaller spired turret on the other.
// Plan traced from the generic parts it replaces (nave and transept 19 m, the tall tower 66 m, a
// small tower 14 m). Built in a frame along the nave: local +z runs from the front (north-east, the
// towers) to the apse, +x across; origin of the landmark = (-17818, -8000).
import { Builder, polyCollider } from '../kit.js';

export const id = 'holy_rosary_cathedral';

const STONE = 0xb8a68a;
const STONE_DARK = 0x9d8c71;
const TRIM = 0xcdbea2;
const ROOF = 0x6c737a;
const SPIRE = 0x666d74;
const GLASS = 0x2d2a33;
const STAINED = [0.85, 0.55, 0.35];
const WARM = [1.0, 0.8, 0.5];

// generic footprints, world minus origin (for the footing and the colliders)
const NAVE_POLY = [[16.4, -10.8], [8.3, -18.6], [-7.5, -2.3], [-15.1, -9.7], [-22.7, -1.9], [-14.7, 5.8], [-19.8, 10.9], [-20.5, 13.4],
  [-20.0, 15.9], [-18.3, 17.9], [-15.9, 18.8], [-13.3, 18.4], [-7.8, 12.7], [-0.4, 19.8], [7.1, 12.1], [0.4, 5.7]];
const TOWER_POLY = [[14.6, -15.1], [9.4, -9.7], [15.7, -3.7], [20.9, -9.1]];
const TURRET_POLY = [[8.3, -18.6], [5.3, -21.6], [1.9, -18.2], [5.1, -15.2]];

// nave frame: front centre and rotation (local +z = world (-0.697, 0.717))
const FRONT = [12.35, -14.7];
const ROT = -0.7716;
const HALF_W = 5.65;
const NAVE_LEN = 36;
const WALL = 12.5;
const RIDGE = 19.5;
const TRANSEPT = { x0: -16.2, x1: 14.9, z0: 22.7, z1: 33.6 };
const APSE = { z: 37.5, r: 5.4, wall: 11.5, roof: 17.5 };
const TOWER = { x: 6.8, z: 1.85, w: 6.5, d: 7.5, top: 34, spireBase: 36.5, spireTop: 66 };
const PORTAL_X = -1.05; // centred on the free part of the front, between turret and tower
const TURRET = { x: -7.74, z: 2.37, w: 4.3, d: 4.6, top: 17, spireTop: 27 };

function footY(ctx) {
  let m = 0;
  for (const p of NAVE_POLY.concat(TOWER_POLY, TURRET_POLY)) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.save().translate(FRONT[0], 0, FRONT[1]).rotateY(ROT);

  // nave, transept and apse walls
  const tw = TRANSEPT.x1 - TRANSEPT.x0;
  const tx = (TRANSEPT.x0 + TRANSEPT.x1) / 2;
  const tz = (TRANSEPT.z0 + TRANSEPT.z1) / 2;
  const td = TRANSEPT.z1 - TRANSEPT.z0;
  b.box(0, foot, NAVE_LEN / 2, HALF_W * 2, WALL - foot, NAVE_LEN, STONE, { top: false });
  b.box(tx, foot, tz, tw, WALL - foot, td, STONE, { top: false });
  b.cylinder(0, foot, APSE.z, APSE.r, APSE.r, APSE.wall - foot, STONE, { n: detailed ? 10 : 6, top: false });

  // main tower and the small turret
  b.box(TOWER.x, foot, TOWER.z, TOWER.w, TOWER.top - foot, TOWER.d, STONE, { top: STONE_DARK });
  b.box(TURRET.x, foot, TURRET.z, TURRET.w, TURRET.top - foot, TURRET.d, STONE, { top: STONE_DARK });

  if (detailed) {
    // buttresses along the nave and the tower corners
    for (const z of [5, 10, 15, 20]) {
      for (const s of [-1, 1]) {
        if (s > 0 && z < 6) continue; // the tower stands there
        b.box(s * (HALF_W + 0.35), foot, z, 1.3, 9.5 - foot, 1.0, STONE_DARK, { taper: [0.6, 1] });
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.box(TOWER.x + sx * (TOWER.w / 2), foot, TOWER.z + sz * (TOWER.d / 2), 1.6, 24 - foot, 1.6, STONE_DARK, { taper: 0.7 });
      }
    }
    // tall lancet windows (stained glass, lit at night)
    for (const s of [-1, 1]) {
      const x = s * (HALF_W + 0.01);
      const a = s < 0 ? [x, 7.5] : [x, 21.5];
      const c = s < 0 ? [x, 21.5] : [x, 7.5];
      b.windowWall(a, c, 4.0, 10.0, STONE, { cols: 3, rows: 1, style: 'punched', lit: 0.9, night: STAINED, seed: 50 + s });
    }
    b.windowWall([TRANSEPT.x0 - 0.01, TRANSEPT.z0 + 2], [TRANSEPT.x0 - 0.01, TRANSEPT.z1 - 2], 4.0, 10.5, STONE, { cols: 2, rows: 1, lit: 0.9, night: STAINED, seed: 55 });
    b.windowWall([TRANSEPT.x1 + 0.01, TRANSEPT.z1 - 2], [TRANSEPT.x1 + 0.01, TRANSEPT.z0 + 2], 4.0, 10.5, STONE, { cols: 2, rows: 1, lit: 0.9, night: STAINED, seed: 56 });
    // rose window over the portal: the disc's cap faces out of the front (-z); trim ring, then the glass
    const rose = (r, y, z) => {
      b.save().translate(PORTAL_X, y, z).rotateX(-Math.PI / 2);
      b.cylinder(0, -0.15, 0, r + 0.45, r + 0.45, 0.4, TRIM, { n: 12 });
      b.cylinder(0, 0, 0, r, r, 0.4, GLASS, { n: 12, emissive: STAINED });
      b.restore();
    };
    rose(2.2, 11.8, 0); // clear of the portal gable (apex 9.2 m)
    // pointed portal with a stone surround
    b.box(PORTAL_X, foot, -0.25, 4.4, 6.8 - foot, 0.8, TRIM, { top: false });
    b.gable(PORTAL_X, 6.8, -0.25, 4.4, 2.4, 0.8, TRIM);
    b.box(PORTAL_X, foot, -0.5, 2.8, 5.6 - foot, 0.6, GLASS, { emissive: WARM });
    // belfry louvres on the tower, small windows on the turret
    b.windowWall([TOWER.x + TOWER.w / 2 - 1.2, TOWER.z - TOWER.d / 2 - 0.01], [TOWER.x - TOWER.w / 2 + 1.2, TOWER.z - TOWER.d / 2 - 0.01], 25.5, 31.5, STONE, { cols: 2, rows: 1, lit: 0.2, seed: 57 });
    b.windowWall([TOWER.x + TOWER.w / 2 + 0.01, TOWER.z + TOWER.d / 2 - 1.2], [TOWER.x + TOWER.w / 2 + 0.01, TOWER.z - TOWER.d / 2 + 1.2], 25.5, 31.5, STONE, { cols: 2, rows: 1, lit: 0.2, seed: 58 });
    b.windowWall([TOWER.x - TOWER.w / 2 - 0.01, TOWER.z - TOWER.d / 2 + 1.2], [TOWER.x - TOWER.w / 2 - 0.01, TOWER.z + TOWER.d / 2 - 1.2], 25.5, 31.5, STONE, { cols: 2, rows: 1, lit: 0.2, seed: 59 });
    b.windowWall([TURRET.x + TURRET.w / 2 - 0.8, TURRET.z - TURRET.d / 2 - 0.01], [TURRET.x - TURRET.w / 2 + 0.8, TURRET.z - TURRET.d / 2 - 0.01], 11, 15.5, STONE, { cols: 1, rows: 1, lit: 0.5, seed: 60 });
  }
  b.bakeAO({ ground: foot, height: 8, base: 0.75 });

  // roofs, parapets and spires (no AO)
  b.ao = false;
  b.gable(0, WALL, NAVE_LEN / 2, HALF_W * 2 + 0.2, RIDGE - WALL, NAVE_LEN, ROOF, { axis: 'z', end: STONE });
  b.gable(tx, WALL, tz, tw, RIDGE - WALL, td + 0.2, ROOF, { end: STONE });
  b.cylinder(0, APSE.wall, APSE.z, APSE.r + 0.2, 0, APSE.roof - APSE.wall, ROOF, { n: detailed ? 10 : 6 });
  // tower: parapet with corner pinnacles, octagonal spire
  b.box(TOWER.x, TOWER.top, TOWER.z, TOWER.w + 0.4, 1.4, TOWER.d + 0.4, TRIM, { top: false });
  b.box(TOWER.x, TOWER.top + 0.2, TOWER.z, TOWER.w - 0.6, TOWER.spireBase - TOWER.top - 0.2, TOWER.d - 0.6, STONE_DARK, { top: SPIRE });
  const sr = Math.min(TOWER.w, TOWER.d) / 2 - 0.5;
  b.cylinder(TOWER.x, TOWER.spireBase, TOWER.z, sr, 0, TOWER.spireTop - TOWER.spireBase, SPIRE, { n: 8, phase: Math.PI / 8 });
  b.cylinder(TOWER.x, TOWER.spireTop - 0.5, TOWER.z, 0.12, 0.12, 3.2, STONE_DARK, { n: 4 });
  b.box(TOWER.x, TOWER.spireTop + 1.6, TOWER.z, 1.3, 0.22, 0.22, STONE_DARK);
  b.box(TURRET.x, TURRET.top, TURRET.z, TURRET.w + 0.3, 0.8, TURRET.d + 0.3, TRIM, { top: SPIRE });
  b.cylinder(TURRET.x, TURRET.top + 0.8, TURRET.z, Math.min(TURRET.w, TURRET.d) / 2 - 0.2, 0, TURRET.spireTop - TURRET.top - 0.8, SPIRE, { n: 8, phase: Math.PI / 8 });
  if (detailed) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = TOWER.x + sx * (TOWER.w / 2 - 0.3);
        const z = TOWER.z + sz * (TOWER.d / 2 - 0.3);
        b.box(x, TOWER.top + 1.4, z, 0.9, 1.6, 0.9, TRIM, { top: false });
        b.cylinder(x, TOWER.top + 3.0, z, 0.5, 0, 3.5, TRIM, { n: 4, phase: Math.PI / 4 });
      }
    }
    // front gable cross and pinnacles
    b.box(0, RIDGE - 0.2, -0.1, 0.3, 2.4, 0.3, TRIM);
    b.box(0, RIDGE + 1.3, -0.1, 1.2, 0.3, 0.3, TRIM);
    b.box(-HALF_W - 0.2, WALL - 1, -0.3, 0.9, 1.4, 0.9, TRIM, { top: false });
    b.cylinder(-HALF_W - 0.2, WALL + 0.4, -0.3, 0.5, 0, 2.8, TRIM, { n: 4, phase: Math.PI / 4 });
    // floodlights on the spire, lamp at the portal
    b.light(TOWER.x, TOWER.spireBase + 1, TOWER.z - TOWER.d / 2 - 1, [1.0, 0.9, 0.75], 7);
    b.light(PORTAL_X, 5.5, -1.2, WARM, 3);
  }
  b.light(TOWER.x, TOWER.spireTop + 3, TOWER.z, [1.0, 0.15, 0.1], detailed ? 1.6 : 3.5, { kind: 'blink', period: 3.3 });
  b.restore();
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
  const f = footY(ctx);
  return [...polyCollider(NAVE_POLY, f, 6), ...polyCollider(TOWER_POLY, f, 6), ...polyCollider(TURRET_POLY, f, 6)];
}

export const beacon = { x: 15.9, y: 72, z: -8.6 };
