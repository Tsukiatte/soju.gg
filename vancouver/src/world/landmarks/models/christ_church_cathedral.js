// Christ Church Cathedral (1889-95, enlarged 1909), 690 Burrard St at W Georgia: the small Gothic
// Revival sandstone church across Georgia from the Hotel Vancouver. About 1,100 triangles, ~200 far.
// Plan from the generic part it replaces (one 25 x 51 m footprint, 13.8 m): a tall nave under a steep
// grey roof running along Burrard, lean-to aisles either side, the chancel at the north-east end, a
// side chapel and vestry on the Hornby side, the porch facing W Georgia and the square stump of the
// never-finished tower at the Burrard / Georgia corner, here carrying the slim steel-and-coloured-glass
// bell spire added in the recent renewal.
// Frame: yaw 45 deg (the downtown grid): -z points north-east (chancel), +z south-west to W Georgia,
// -x north-west to Burrard St, +x south-east towards Hornby.
import { Builder, polyCollider } from '../kit.js';

export const id = 'christ_church_cathedral';
export const yaw = Math.PI / 4;

const STONE = 0xb59f7c;
const STONE_DARK = 0x977f60;
const TRIM = 0xcbb894;
const ZINC = 0x737b80;
const ZINC_DARK = 0x60676c;
const STEEL = 0x3c4044;
const GLASS_COLS = [0x5f86b8, 0xc0903e, 0x8a4f86, 0x4f9a82];
const GLASS_GLOW = [[0.3, 0.45, 0.95], [1.0, 0.62, 0.18], [0.72, 0.3, 0.72], [0.28, 0.82, 0.58]];
const WINDOW = 0x3a3436;
const WIN_GLOW = [0.85, 0.6, 0.3];

// the generic footprint, in this frame
const OUTLINE = [[-5.4, 19], [-5.4, 25.2], [8, 25.2], [8, 10.1], [13.2, 10.1], [13.3, -0.6], [7.3, -0.5], [7.4, -17],
  [12, -16.9], [12, -22.2], [6.1, -22.2], [6.2, -25.4], [-5.3, -25.4], [-5.2, -16.8], [-11.1, -16.8], [-11, -1.4],
  [-12.2, -1.3], [-12.2, 10], [-8.3, 10.1], [-8.3, 19]];

const NAVE = { x0: -4.6, x1: 5.4, z0: -16.8, z1: 19, wall: 9, ridge: 6.2 };
const AISLE_W = { x0: -11.1, x1: -4.4, z0: -16.8, z1: 10, wall: 4.6, top: 7.6 };
const AISLE_E = { x0: 5.2, x1: 7.4, z0: -16.8, z1: 10, wall: 4.6, top: 6.6 };
const CHAPEL = { x0: 7.2, x1: 13.2, z0: -0.6, z1: 10.1, wall: 5.5, ridge: 3.6 };
const CHANCEL = { x0: -5.3, x1: 6.2, z0: -25.4, z1: -16.6, wall: 7.5, ridge: 5.2 };
const VESTRY = { x0: 6.0, x1: 12, z0: -22.2, z1: -16.9, wall: 4.2 };
const PORCH = { x0: -5.4, x1: 8, z0: 19, z1: 25.2, wall: 5.5, ridge: 3.8 };
const TOWER = { x0: -8.3, x1: -4.4, z0: 10.1, z1: 19, top: 11.5 };
const SPIRE_BASE = 11.8;
const SPIRE_TOP = 32;

const rect = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const mid = (a, b) => (a + b) / 2;

function footY(ctx) {
  let m = 0;
  for (const p of OUTLINE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 1.5;
}

/** lean-to roof sloping from `top` at the high side (x = hiX) down to `low` at the other x edge */
function leanTo(b, r, hiX, low, top, color) {
  const loX = hiX === r.x1 ? r.x0 - 0.3 : r.x1 + 0.3;
  const out = [loX < hiX ? -1 : 1, 1, 0];
  const a = [loX, low - 0.2, r.z0 - 0.3];
  const c = [loX, low - 0.2, r.z1 + 0.3];
  const d = [hiX, top, r.z1 + 0.3];
  const e = [hiX, top, r.z0 + -0.3];
  b.quad(a, c, d, e, color, { out });
  // end triangles
  b.tri([loX, low - 0.2, r.z0 - 0.3], [hiX, low - 0.2, r.z0 - 0.3], [hiX, top, r.z0 - 0.3], STONE, { out: [0, 0, -1] });
  b.tri([loX, low - 0.2, r.z1 + 0.3], [hiX, low - 0.2, r.z1 + 0.3], [hiX, top, r.z1 + 0.3], STONE, { out: [0, 0, 1] });
}

/** a lancet (pointed) window on a face that looks along +z or -z (sz) at plane z, centred on x */
function lancetZ(b, x, z, sz, y0, w, h, color, glow) {
  const zz = z + sz * 0.08;
  b.quad([x - w / 2, y0, zz], [x + w / 2, y0, zz], [x + w / 2, y0 + h, zz], [x - w / 2, y0 + h, zz], color, { out: [0, 0, sz], emissive: glow });
  b.tri([x - w / 2, y0 + h, zz], [x + w / 2, y0 + h, zz], [x, y0 + h + w * 0.8, zz], color, { out: [0, 0, sz], emissive: glow });
}

/** lancet on a face that looks along +x or -x (sx) at plane x, centred on z */
function lancetX(b, x, z, sx, y0, w, h, color, glow) {
  const xx = x + sx * 0.08;
  b.quad([xx, y0, z - w / 2], [xx, y0, z + w / 2], [xx, y0 + h, z + w / 2], [xx, y0 + h, z - w / 2], color, { out: [sx, 0, 0], emissive: glow });
  b.tri([xx, y0 + h, z - w / 2], [xx, y0 + h, z + w / 2], [xx, y0 + h + w * 0.8, z], color, { out: [sx, 0, 0], emissive: glow });
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const block = (r, top, color = STONE) => b.prism(rect(r.x0, r.x1, r.z0, r.z1), foot, top, color, { top: false });

  // stone volumes
  block(NAVE, NAVE.wall);
  block(AISLE_W, AISLE_W.wall);
  block(AISLE_E, AISLE_E.wall);
  block(CHAPEL, CHAPEL.wall);
  block(CHANCEL, CHANCEL.wall);
  b.prism(rect(VESTRY.x0, VESTRY.x1, VESTRY.z0, VESTRY.z1), foot, VESTRY.wall, STONE_DARK, { top: ZINC_DARK });
  block(PORCH, PORCH.wall);
  b.prism(rect(TOWER.x0, TOWER.x1, TOWER.z0, TOWER.z1), foot, TOWER.top - 1, STONE, { top: false });
  b.prism(rect(TOWER.x0 - 0.25, TOWER.x1 + 0.25, TOWER.z0 - 0.25, TOWER.z1 + 0.25), TOWER.top - 1, TOWER.top, TRIM, { top: STONE_DARK });
  // sandstone base course on the street faces
  if (detailed) {
    // round both corners (its end lay in the aisle's z1 face: coplanar)
    b.prism(rect(AISLE_W.x0 - 0.2, AISLE_W.x0 + 0.4, AISLE_W.z0 - 0.2, AISLE_W.z1 + 0.2), foot, 1.2, STONE_DARK, { top: TRIM });
    b.prism(rect(PORCH.x0 - 0.2, PORCH.x1 + 0.2, PORCH.z1 - 0.4, PORCH.z1 + 0.2), foot, 1.2, STONE_DARK, { top: TRIM });
  }

  // buttresses on the aisle walls and the nave corners (stepped, tapering)
  const bays = [-14, -9.5, -5, -0.5, 4];
  for (const z of detailed ? bays : []) {
    b.box(AISLE_W.x0 - 0.5, foot, z, 1.0, AISLE_W.wall + 0.6 - foot, 1.0, STONE_DARK, { taper: [0.5, 0.8] });
    if (detailed) b.box(NAVE.x1 + 0.45, AISLE_E.wall, z, 0.9, NAVE.wall - AISLE_E.wall - 0.5, 0.9, STONE_DARK, { taper: [0.4, 0.8] });
  }
  for (const [x, z] of [[NAVE.x0 - 0.5, NAVE.z1 - 0.4], [NAVE.x1 + 0.5, NAVE.z1 - 0.4], [CHANCEL.x0 - 0.5, CHANCEL.z0 + 0.5], [CHANCEL.x1 + 0.5, CHANCEL.z0 + 0.5]]) {
    b.box(x, foot, z, 1.0, (z > 0 ? NAVE.wall : CHANCEL.wall) + 0.8 - foot, 1.0, STONE_DARK, { taper: 0.5 });
  }

  if (detailed) {
    // aisle lancets between the buttresses (sills follow the ground, never under 1.55 m), clerestory above
    const sill = (x, z, d) => Math.max(1.55, ctx.heightAt(x, z) + d);
    for (let i = 0; i < bays.length - 1; i++) {
      const z = mid(bays[i], bays[i + 1]);
      lancetX(b, AISLE_W.x0, z, -1, sill(AISLE_W.x0, z, 1.6), 1.3, 2.0, WINDOW, WIN_GLOW);
      lancetX(b, NAVE.x0, z, -1, AISLE_W.top + 0.2, 1.0, 0.6, WINDOW, WIN_GLOW);
      lancetX(b, NAVE.x1, z, 1, AISLE_E.top + 0.3, 1.0, 1.0, WINDOW, WIN_GLOW);
    }
    // great west window over the porch and the east window of the chancel
    lancetZ(b, mid(NAVE.x0, NAVE.x1), NAVE.z1, 1, PORCH.wall + PORCH.ridge - 0.6, 3.6, 2.2, WINDOW, WIN_GLOW);
    lancetZ(b, mid(CHANCEL.x0, CHANCEL.x1), CHANCEL.z0, -1, sill(mid(CHANCEL.x0, CHANCEL.x1), CHANCEL.z0, 2.0), 3.2, 4.0, WINDOW, WIN_GLOW);
    lancetX(b, CHAPEL.x1, mid(CHAPEL.z0, CHAPEL.z1), 1, sill(CHAPEL.x1, mid(CHAPEL.z0, CHAPEL.z1), 1.5), 2.2, 2.6, WINDOW, WIN_GLOW);
    // pointed doorway in the Georgia porch (standing on the pavement), lancets on the tower stump
    const dx = mid(PORCH.x0, PORCH.x1);
    lancetZ(b, dx, PORCH.z1 + 0.2, 1, ctx.heightAt(dx, PORCH.z1 + 0.5) - 0.05, 2.4, 2.4, 0x4a3426, [0.55, 0.4, 0.22]);
    lancetX(b, TOWER.x0, mid(TOWER.z0, TOWER.z1), -1, 6.5, 1.0, 2.0, WINDOW, WIN_GLOW);
    lancetZ(b, mid(TOWER.x0, TOWER.x1), TOWER.z1, 1, 6.5, 1.0, 2.0, WINDOW, WIN_GLOW);
  }
  b.bakeAO({ ground: 0, height: 6, base: 0.7 });

  // steep grey zinc roofs
  b.ao = false;
  b.gable(mid(NAVE.x0, NAVE.x1), NAVE.wall, mid(NAVE.z0, NAVE.z1), NAVE.x1 - NAVE.x0, NAVE.ridge, NAVE.z1 - NAVE.z0, ZINC, { axis: 'z', overhang: 0.3, end: STONE });
  b.gable(mid(CHANCEL.x0, CHANCEL.x1), CHANCEL.wall, mid(CHANCEL.z0, CHANCEL.z1) - 0.1, CHANCEL.x1 - CHANCEL.x0, CHANCEL.ridge, CHANCEL.z1 - CHANCEL.z0 - 0.2, ZINC, { axis: 'z', overhang: 0.3, end: STONE });
  // west gable end 6 cm east of the chapel's west wall plane (it lay in it)
  b.gable(mid(CHAPEL.x0, CHAPEL.x1) + 0.18, CHAPEL.wall, mid(CHAPEL.z0, CHAPEL.z1), CHAPEL.x1 - CHAPEL.x0 - 0.36, CHAPEL.ridge, CHAPEL.z1 - CHAPEL.z0, ZINC, { overhang: 0.3, end: STONE });
  b.gable(mid(PORCH.x0, PORCH.x1), PORCH.wall, mid(PORCH.z0, PORCH.z1) + 0.1, PORCH.x1 - PORCH.x0, PORCH.ridge, PORCH.z1 - PORCH.z0 - 0.2, ZINC, { axis: 'z', overhang: 0.3, end: STONE });
  leanTo(b, AISLE_W, AISLE_W.x1, AISLE_W.wall, AISLE_W.top, ZINC_DARK);
  leanTo(b, AISLE_E, AISLE_E.x0, AISLE_E.wall, AISLE_E.top, ZINC_DARK);
  // cross finial on the west gable
  b.box(mid(NAVE.x0, NAVE.x1), NAVE.wall + NAVE.ridge, NAVE.z1 + 0.1, 0.3, 1.8, 0.3, TRIM);
  b.box(mid(NAVE.x0, NAVE.x1), NAVE.wall + NAVE.ridge + 1.0, NAVE.z1 + 0.1, 1.1, 0.3, 0.3, TRIM);

  // bell spire on the corner tower: a slender square steel frame (four corner legs, a ring at every tier)
  // tapering to a cross, with coloured glass panels set just inside the frame, lit from within at night
  const sx = mid(TOWER.x0, TOWER.x1);
  const sz = mid(TOWER.z0, TOWER.z1) + 2.0;
  const h = SPIRE_TOP - SPIRE_BASE;
  const r0 = 1.7;
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const at = (k, t, inset = 0) => [sx + legs[k][0] * (r0 * (1 - t) - inset), SPIRE_BASE + h * t, sz + legs[k][1] * (r0 * (1 - t) - inset)];
  // steel collar on the tower top that carries the legs
  b.box(sx, TOWER.top, sz, 2 * r0 + 0.2, SPIRE_BASE - TOWER.top + 0.35, 2 * r0 + 0.2, STEEL, { top: STEEL });
  for (let k = 0; k < 4; k++) b.beam(at(k, 0), at(k, 1), 0.24, 0.24, STEEL);
  const tiers = detailed ? 6 : 2;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const t1 = (i + 1) / tiers;
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      if (i > 0 && detailed) b.beam(at(k, t0), at(n, t0), 0.16, 0.16, STEEL);
      const ox = (legs[k][0] + legs[n][0]) / 2;
      const oz = (legs[k][1] + legs[n][1]) / 2;
      const c = (i + 2 * k) % GLASS_COLS.length;
      b.quad(at(k, t0 + 0.012, 0.09), at(n, t0 + 0.012, 0.09), at(n, t1 - 0.012, 0.09), at(k, t1 - 0.012, 0.09), GLASS_COLS[c], { out: [ox, 0.25, oz], emissive: GLASS_GLOW[c] });
    }
  }
  // cross on the tip
  b.box(sx, SPIRE_TOP - 0.1, sz, 0.16, 2.2, 0.16, STEEL);
  if (detailed) b.box(sx, SPIRE_TOP + 1.25, sz, 1.0, 0.16, 0.16, STEEL);
  if (detailed) {
    b.light(sx, SPIRE_BASE + h * 0.35, sz, [0.9, 0.75, 0.55], 4);
    b.light(mid(PORCH.x0, PORCH.x1), 3, PORCH.z1 + 1.5, [1.0, 0.8, 0.5], 4);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(OUTLINE, footY(ctx), 5);
}

export const beacon = { x: -6.3, y: 36, z: 16.5 };
