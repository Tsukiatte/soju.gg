// Roundhouse Community Centre, Davie St at Pacific Blvd, Yaletown: the 1888 CPR locomotive roundhouse.
// Traced from the generic data it replaces: the arc of engine stalls (inner radius 27 m, outer 50 m,
// spanning 97 degrees west of the turntable, ten stalls with big timber doors and clerestory roof
// monitors), the flat-roofed brick annex behind it, the turntable at the centre of the arc (origin of
// this model) with its girder bridge and the rails fanning out to the stall doors, and the glass
// pavilion at the north end of the arc that houses Engine 374, the black 4-4-0 that pulled the first
// transcontinental passenger train into Vancouver in 1887 (pavilion assumed to be the 23.7 x 12.6 m
// generic part on that spot; shown as a steel frame so the locomotive reads through the "glass").
// World axes (+x east, +z south).
import { Builder, polyCollider } from '../kit.js';

export const id = 'roundhouse';

const BRICK = 0x9a4634;
const BRICK_DARK = 0x7c3628;
const TRIM = 0xd8c9a8;
const ROOF = 0x46423f;
const MONITOR = 0x56514c;
const DOOR = 0x6a4429;
const CONCRETE = 0xa9a59c;
const STEEL = 0x3c4146;
const RAIL = 0x5b5650;
const BLACK = 0x1d1d1f;
const RED = 0x9a2420;
const BRASS = 0xc09a45;
const GLOW = [1.0, 0.78, 0.45];

const R_IN = 27;
const R_OUT = 50;
const A0 = (140 * Math.PI) / 180; // south end of the arc (angle atan2(z, x) from the turntable)
const A1 = (237 * Math.PI) / 180; // north end
const STALLS = 10;
const WALL_TOP = 7.8;
const MONITOR_TOP = 10.3;
const TT_R = 12; // turntable pit radius
// flat-roofed brick annex on the outer side of the arc (generic part, relative to the turntable)
const ANNEX = [[-68.8, 19.1], [-73.2, 19.5], [-71.7, 39.2], [-45, 37.1], [-39.5, 32.9], [-43.7, 27.4], [-47.3, 19.1], [-49.1, 19.3],
  [-51.2, -6.9], [-50.2, -6.9], [-47.7, -15.6], [-44.4, -22.6], [-71.9, -20.4]];
const ANNEX_TOP = 9.2;
// Engine 374 pavilion
const PAV = [[-27.6, -42.2], [-10.7, -25.6], [-1.9, -34.6], [-18.7, -51.2]];
const PAV_TOP = 8.2;

const P = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];

/** point-in-polygon for an [x, z] ring */
function insidePoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** windowWall turned to face `out` ([nx, nz]) whatever order the two ends come in */
function win(b, a, c, out, y0, y1, color, o) {
  const ok = -(c[1] - a[1]) * out[0] + (c[0] - a[0]) * out[1] > 0;
  b.windowWall(ok ? a : c, ok ? c : a, y0, y1, color, o);
}

function footY(ctx, poly) {
  let m = 0;
  for (const p of poly) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 1.5;
}
const ARC_PTS = [];
for (let i = 0; i <= STALLS; i++) {
  const a = A0 + ((A1 - A0) * i) / STALLS;
  ARC_PTS.push(P(R_IN, a), P(R_OUT, a));
}

/**
 * The Engine 374 locomotive and tender (its rail bed is drawn by the caller), centred at (cx, cz), long axis
 * along angle `ang`, wheels on rails at y + 0.25, tilted by `tilt` rad along its length (to follow the pavilion floor, a 1-2 degree grade)
 */
function engine374(b, cx, cz, ang, y, tilt = 0) {
  b.save().translate(cx, y, cz).rotateY(-ang).rotateZ(tilt);
  // local x = along the track (+x = front), z = across
  // driving wheels (red spoked, drawn as red discs) and the pilot truck
  for (const [x, r] of [[0.7, 0.85], [-1.6, 0.85], [3.9, 0.45], [5.0, 0.45]]) {
    for (const z of [-0.85, 0.85]) {
      b.save().translate(x, 0.25 + r, z).rotateX(Math.PI / 2);
      b.cylinder(0, -0.08, 0, r, r, 0.16, RED, { n: 10 });
      b.restore();
    }
  }
  b.box(1.5, 0.9, 0, 9.0, 0.5, 1.7, BLACK); // frame
  b.save().translate(2.6, 2.15, 0).rotateZ(-Math.PI / 2);
  b.cylinder(0, -3.6, 0, 0.78, 0.78, 7.2, BLACK, { n: 10 }); // boiler
  b.restore();
  b.cylinder(5.4, 2.6, 0, 0.32, 0.5, 1.6, BLACK, { n: 8 }); // smokestack (flared)
  b.cylinder(3.4, 2.8, 0, 0.32, 0.28, 0.5, BRASS, { n: 8 }); // sand / steam dome
  b.cylinder(1.6, 2.8, 0, 0.3, 0.26, 0.55, BRASS, { n: 8 });
  b.cylinder(4.7, 2.4, 0, 0.32, 0.32, 0.55, BRASS, { n: 6 }); // headlamp housing
  b.box(6.4, 0.3, 0, 1.0, 0.9, 1.8, RED, { taper: [0.3, 1] }); // pilot (cowcatcher)
  b.box(-2.3, 1.2, 0, 2.6, 2.6, 2.4, BLACK, { top: RED }); // cab
  b.box(-2.3, 3.8, 0, 2.9, 0.25, 2.6, BLACK); // cab roof
  b.box(-6.4, 0.6, 0, 5.4, 1.9, 2.2, BLACK); // tender
  for (const x of [-4.6, -8.2]) for (const z of [-0.85, 0.85]) {
    b.save().translate(x, 0.75, z).rotateX(Math.PI / 2);
    b.cylinder(0, -0.08, 0, 0.45, 0.45, 0.16, RED, { n: 8 });
    b.restore();
  }
  b.restore();
}

/** the whole arc as one polygon (inner edge then outer edge back) */
function arcPoly() {
  const arc = [];
  for (let i = 0; i <= STALLS; i++) arc.push(P(R_IN, A0 + ((A1 - A0) * i) / STALLS));
  for (let i = STALLS; i >= 0; i--) arc.push(P(R_OUT, A0 + ((A1 - A0) * i) / STALLS));
  return arc;
}

/** far LOD: the arc, the annex, the turntable disc and the pavilion roof (about 230 triangles) */
function constructFar(ctx) {
  const b = new Builder();
  const ground = ctx.heightAt(0, 0);
  b.prism(arcPoly(), footY(ctx, ARC_PTS), WALL_TOP + 0.8, BRICK, { top: ROOF });
  b.prism(ANNEX, footY(ctx, ANNEX), ANNEX_TOP, BRICK, { top: ROOF });
  b.cylinder(0, ground - 0.6, 0, TT_R + 0.9, TT_R + 0.9, 0.9, CONCRETE, { n: 10, top: 0x55504a });
  const pc = [PAV.reduce((s, p) => s + p[0], 0) / 4, PAV.reduce((s, p) => s + p[1], 0) / 4];
  const pAng = Math.atan2(PAV[1][1] - PAV[0][1], PAV[1][0] - PAV[0][0]);
  const footPav = footY(ctx, PAV);
  const floorPav = ctx.heightAt(pc[0], pc[1]) + 0.15;
  b.prism(PAV, footPav, floorPav, CONCRETE, { top: 0x8e8a84 });
  b.prism(PAV.map(([x, z]) => [pc[0] + (x - pc[0]) * 1.08, pc[1] + (z - pc[1]) * 1.12]), PAV_TOP - 0.6, PAV_TOP, STEEL, { bottom: 0x9aa0a6, top: 0x77797c });
  for (const [x, z] of PAV) b.box(x, floorPav, z, 0.3, PAV_TOP - 0.6 - floorPav, 0.3, STEEL);
  b.box(pc[0], floorPav, pc[1], 15, 3.2, 2.4, BLACK, { rotY: -pAng });
  b.bakeAO({ ground: 0, height: 6, base: 0.7 });
  return b.toObject(id + ':far');
}

function construct(ctx, detailed) {
  if (!detailed) return constructFar(ctx);
  const b = new Builder();
  const footArc = footY(ctx, ARC_PTS);
  const ground = ctx.heightAt(0, 0);

  // engine stalls: one brick segment per stall, timber doors on the turntable side, roof monitors
  for (let i = 0; i < STALLS; i++) {
    const a0 = A0 + ((A1 - A0) * i) / STALLS;
    const a1 = A0 + ((A1 - A0) * (i + 1)) / STALLS;
    const am = (a0 + a1) / 2;
    const seg = [P(R_IN, a0), P(R_IN, a1), P(R_OUT, a1), P(R_OUT, a0)];
    b.prism(seg, footArc, WALL_TOP, i % 2 ? BRICK : BRICK_DARK, { top: false });
    // roof: slopes up from the outer wall to the monitor ridge, then a short slope to the doors
    const rr = 36;
    const ridge = [P(rr, a0), P(rr, a1)];
    const rOut = [P(R_OUT + 0.4, a0), P(R_OUT + 0.4, a1)];
    const rIn = [P(R_IN - 0.6, a0), P(R_IN - 0.6, a1)];
    const yR = WALL_TOP + 1.3;
    b.quad([rOut[0][0], WALL_TOP - 0.2, rOut[0][1]], [rOut[1][0], WALL_TOP - 0.2, rOut[1][1]], [ridge[1][0], yR, ridge[1][1]], [ridge[0][0], yR, ridge[0][1]], ROOF, { out: [Math.cos(am) * 0.15, 1, Math.sin(am) * 0.15] });
    b.quad([ridge[0][0], yR, ridge[0][1]], [ridge[1][0], yR, ridge[1][1]], [rIn[1][0], WALL_TOP + 0.4, rIn[1][1]], [rIn[0][0], WALL_TOP + 0.4, rIn[0][1]], ROOF, { out: [-Math.cos(am) * 0.15, 1, -Math.sin(am) * 0.15] });
    // gable-end infill under the roof on both radial walls (only at the two ends of the arc)
    // clerestory monitor along the stall (where the smoke went out)
    const mc = P(39, am);
    const rot = Math.atan2(-Math.sin(am), Math.cos(am));
    b.box(mc[0], yR - 0.6, mc[1], 16, MONITOR_TOP - yR + 0.6, 2.6, MONITOR, { rotY: rot, top: ROOF });
    if (detailed) {
      // stall door: timber, slightly proud of the inner wall, glazed upper half lit at night
      const dc = P(R_IN - 0.12, am);
      const tw = 2 * R_IN * Math.sin((a1 - a0) / 2);
      b.box(dc[0], footArc, dc[1], 0.3, 6.2 - footArc, tw * 0.62, DOOR, { rotY: rot, top: TRIM });
      const dA = P(R_IN - 0.33, am - ((a1 - a0) / 2) * 0.56);
      const dB = P(R_IN - 0.33, am + ((a1 - a0) / 2) * 0.56);
      win(b, dB, dA, [-Math.cos(am), -Math.sin(am)], 3.4, 5.9, DOOR, { style: 'punched', cols: 4, rows: 2, lit: 0.6, seed: i });
      // brick pier cap / trim band over the doors
      b.box(P(R_IN - 0.2, a0)[0], 6.6, P(R_IN - 0.2, a0)[1], 0.6, 1.0, 0.9, TRIM, { rotY: rot });
      // outer wall: three segmental windows per stall
      const oA = P(R_OUT, a0 + (a1 - a0) * 0.1);
      const oB = P(R_OUT, a1 - (a1 - a0) * 0.1);
      const om = P(R_OUT + 1, am);
      if (!insidePoly(ANNEX, om[0], om[1])) win(b, oA, oB, [Math.cos(am), Math.sin(am)], 2.4, 6.0, BRICK, { style: 'punched', cols: 3, rows: 1, lit: 0.45, seed: 20 + i });
      // radial rails from the turntable to the door
      for (const s of [-0.75, 0.75]) {
        const off = [-Math.sin(am) * s, Math.cos(am) * s];
        const p0 = P(TT_R + 0.3, am);
        const p1 = P(R_IN - 0.4, am);
        const q0 = [p0[0] + off[0], p0[1] + off[1]];
        const q1 = [p1[0] + off[0], p1[1] + off[1]];
        b.beam([q0[0], ctx.heightAt(q0[0], q0[1]) + 0.08, q0[1]], [q1[0], ctx.heightAt(q1[0], q1[1]) + 0.08, q1[1]], 0.14, 0.18, RAIL);
      }
      const lp = P(R_IN - 1.5, am);
      b.light(lp[0], 6.9, lp[1], GLOW, 2.5);
    }
  }
  // brick gable ends under the roof at the two ends of the arc, and a lamp on each
  for (const [a, sgn] of [[A0, -1], [A1, 1]]) {
    const q = (r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    const out = [-Math.sin(a) * sgn, 0, Math.cos(a) * sgn];
    b.quad(q(R_IN, WALL_TOP), q(R_OUT, WALL_TOP), q(36, WALL_TOP + 1.25), q(R_IN, WALL_TOP + 0.35), BRICK, { out });
    const p = P((R_IN + R_OUT) / 2, a);
    if (detailed) b.light(p[0] - out[0] * 1.5, 6.5, p[1] - out[2] * 1.5, GLOW, 3);
  }
  // cornice band along the inner wall top
  b.strip(Array.from({ length: STALLS + 1 }, (_, i) => {
    const a = A0 + ((A1 - A0) * i) / STALLS;
    const q = P(R_IN, a);
    return [q[0], WALL_TOP - 0.5, q[1]];
  }), -0.35, 0.35, 0, 0.6, TRIM, { faces: 'tblr' });

  // brick annex behind the arc
  const footAnnex = footY(ctx, ANNEX);
  b.prism(ANNEX, footAnnex, ANNEX_TOP - 0.8, BRICK, { top: false });
  b.prism(ANNEX, ANNEX_TOP - 0.8, ANNEX_TOP, TRIM, { top: ROOF });
  if (detailed) b.windowRing(ANNEX, 1.2, ANNEX_TOP - 1.4, BRICK, { style: 'punched', bay: 3.4, rows: 2, lit: 0.5, seed: 40, minLen: 5 });

  // turntable: concrete pit rim, dark pit floor, girder bridge with rails
  b.lathe([[TT_R + 0.9, -0.6], [TT_R + 0.9, 0.3], [TT_R, 0.3], [TT_R, -0.6]], 0, ground, 0, CONCRETE, { n: detailed ? 24 : 10 });
  b.cylinder(0, ground - 0.6, 0, TT_R - 0.05, TT_R - 0.05, 0.75, 0x4b4741, { n: detailed ? 24 : 10, top: 0x55504a });
  const ta = (300 * Math.PI) / 180; // bridge lined up with a stall
  b.box(0, ground - 0.45, 0, 2 * TT_R - 0.6, 1.2, 3.2, STEEL, { rotY: -ta }); // girder bridge, through the pit floor
  if (detailed) {
    for (const s of [-0.75, 0.75]) {
      const off = [-Math.sin(ta) * s, Math.cos(ta) * s];
      const p0 = P(TT_R - 0.4, ta);
      const p1 = P(TT_R - 0.4, ta + Math.PI);
      // rails sit on the bridge deck (top at ground + 0.75; rail foot 1 cm into it, never in its plane)
      b.beam([p0[0] + off[0], ground + 0.83, p0[1] + off[1]], [p1[0] + off[0], ground + 0.83, p1[1] + off[1]], 0.14, 0.18, RAIL);
    }
    // operator's cabin on the bridge end; 1.8 m wide so its sides stay 8 cm clear of the rails' outer faces
    b.box(P(TT_R - 1.2, ta)[0], ground - 0.4, P(TT_R - 1.2, ta)[1], 1.6, 3.55, 1.8, STEEL, { rotY: -ta });
  }

  // Engine 374 pavilion: a floor that follows the ground (it falls ~0.5 m towards the turntable) on plinth
  // walls, steel frame and level roof, the locomotive inside on a short track along the floor
  const pc = [PAV.reduce((s, p) => s + p[0], 0) / 4, PAV.reduce((s, p) => s + p[1], 0) / 4];
  const pAng = Math.atan2(PAV[1][1] - PAV[0][1], PAV[1][0] - PAV[0][0]); // long axis
  const floorY = (x, z) => ctx.heightAt(x, z) + 0.15;
  const Bl = (u, v) => [0, 1].map((k) => PAV[0][k] * (1 - u) * (1 - v) + PAV[1][k] * u * (1 - v) + PAV[2][k] * u * v + PAV[3][k] * (1 - u) * v);
  const F = (u, v) => {
    const [x, z] = Bl(u, v);
    return [x, floorY(x, z), z];
  };
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) b.quad(F(i / 2, j / 2), F((i + 1) / 2, j / 2), F((i + 1) / 2, (j + 1) / 2), F(i / 2, (j + 1) / 2), 0x8e8a84, { out: [0, 1, 0] });
  }
  const ring = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]].map(([u, v]) => Bl(u, v));
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    let nx = -(q[1] - p[1]);
    let nz = q[0] - p[0];
    if (nx * ((p[0] + q[0]) / 2 - pc[0]) + nz * ((p[1] + q[1]) / 2 - pc[1]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    b.quad([p[0], ctx.heightAt(p[0], p[1]) - 1.45, p[1]], [q[0], ctx.heightAt(q[0], q[1]) - 1.45, q[1]], [q[0], floorY(q[0], q[1]), q[1]], [p[0], floorY(p[0], p[1]), p[1]], CONCRETE, { out: [nx, 0, nz] });
  }
  const roof = PAV.map(([x, z]) => [pc[0] + (x - pc[0]) * 1.08, pc[1] + (z - pc[1]) * 1.12]);
  b.prism(roof, PAV_TOP - 0.6, PAV_TOP, STEEL, { bottom: 0x9aa0a6, top: 0x77797c });
  // mullions every ~3 m round the glass walls, low sill wall
  for (let i = 0; i < 4; i++) {
    const p = PAV[i];
    const q = PAV[(i + 1) % 4];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.round(len / (detailed ? 3 : 8)));
    for (let k = 0; k <= n - (detailed ? 0 : 1); k++) {
      const t = k / n;
      const x = p[0] + (q[0] - p[0]) * t;
      const z = p[1] + (q[1] - p[1]) * t;
      const y0 = floorY(x, z) - 0.05;
      b.box(x, y0, z, 0.25, PAV_TOP - 0.6 - y0, 0.25, STEEL);
    }
    if (detailed) b.beam([p[0], floorY(p[0], p[1]) + 0.3, p[1]], [q[0], floorY(q[0], q[1]) + 0.3, q[1]], 0.2, 0.7, STEEL);
  }
  if (detailed) {
    // the track runs from 9.9 m behind the engine's centre to 6.9 m ahead of it
    const dx = Math.cos(pAng);
    const dz = Math.sin(pAng);
    const yBack = floorY(pc[0] - dx * 9.9, pc[1] - dz * 9.9);
    const yFront = floorY(pc[0] + dx * 6.9, pc[1] + dz * 6.9);
    const y0 = yBack + ((yFront - yBack) * 9.9) / 16.8 - 0.1; // rail bed top 0.15 m over the floor
    // rail bed along the floor, 0.15 m proud of it, in 1-m lengths so it hugs the slope
    const bed = [];
    for (let k = 0; k <= 16; k++) {
      const t = -9.9 + (16.8 * k) / 16;
      const x = pc[0] + dx * t;
      const z = pc[1] + dz * t;
      bed.push([x, floorY(x, z), z]);
    }
    b.strip(bed, -1.0, 1.0, -0.45, 0.15, STEEL, { faces: 'tlr', caps: true });
    engine374(b, pc[0], pc[1], pAng, y0, Math.atan2(yFront - yBack, 16.8));
    b.light(pc[0], PAV_TOP - 1.2, pc[1], GLOW, 9);
    b.light(pc[0] + dx * 5.4, y0 + 2.6, pc[1] + dz * 5.4, [1.0, 0.95, 0.75], 1.5); // headlamp
  } else {
    b.box(pc[0], ground + 0.5, pc[1], 15, 3.2, 2.4, BLACK, { rotY: -pAng });
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.7 });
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
  return [footY(ctx, ARC_PTS), footY(ctx, ANNEX), ctx.heightAt(0, 0)].map((v) => Math.round(v)).join(',');
}

export function colliders(ctx) {
  return [
    ...polyCollider(arcPoly(), footY(ctx, ARC_PTS), 6),
    ...polyCollider(ANNEX, footY(ctx, ANNEX), 6),
    ...polyCollider(PAV, footY(ctx, PAV), 6),
  ];
}

export const beacon = { x: -38, y: 16, z: -6 };
