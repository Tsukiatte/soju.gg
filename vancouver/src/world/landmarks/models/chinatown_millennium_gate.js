// Chinatown Millennium Gate (2002), spanning West Pender Street just east of Taylor Street at the
// western entrance to Vancouver's Chinatown: red columns on stone bases, painted lintels and a
// three-part roof of glazed tiles with upswept eaves, the high centre roof over the carriageway and
// two lower side roofs over the sidewalks.
//
// Placement from the road data: Taylor Street meets West Pender at world (-17166, -7866.5), Pender
// runs on bearing 105 deg towards Shanghai Alley; the gate stands 18 m east of Taylor. Local x is
// across the street, local -z along Pender (yaw = the street bearing). The carriageway (two one-way
// edges, 7.25 + 5.5 m) stays clear: the carriageway runs from local x -8.1 to +4.9 at the gate (its centre is
// CX = -1.6 m off the landmark point), so the gate is centred on it; the main columns stand at CX +- 9 m on the
// sidewalks just behind the kerbs (1.5 m clear of the carriageway), the outer ones near the back of the
// sidewalk, and nothing over the road is lower than 8.4 m. About 450 triangles near, 270 far.
import { Builder, boxCollider, shade } from '../kit.js';

export const id = 'chinatown_millennium_gate';
export const yaw = (105.2 * Math.PI) / 180;

const CX = -1.6; // local x of the carriageway centre (the gate's axis)
const MAIN_X = 9.0; // main column centres from the gate axis
const SIDE_X = 11.1; // outer (sidewalk) column centres
const LINTEL_Y = 8.4; // underside of the main lintel over the carriageway
const MAIN_EAVE = 11.0;
const SIDE_EAVE = 6.6;
const RED = 0xa8231c;
const RED_DARK = 0x7d1a15;
const STONE = 0xb7b0a2;
const BEAM_GREEN = 0x2f6f5e;
const BEAM_BLUE = 0x2d4f86;
const GOLD = 0xd3a43a;
const TILE = 0xc4682c;
const TILE_RIDGE = 0x9a4a1d;
const LAMP = [1.0, 0.72, 0.4];

/** upswept roof: a hip roof plus flared eave boards rising at the four corners */
function roof(b, cx, y, w, d, h, far) {
  const ov = 0.9;
  // eave slab (thin), then the hip body, then the ridge
  b.box(cx, y, 0, w + ov * 2, 0.35, d + ov * 2, shade(TILE, 0.85));
  b.hip(cx, y + 0.35, 0, w + ov * 1.2, h, d + ov * 1.2, TILE, { ridge: w * 0.55 });
  b.box(cx, y + 0.35 + h - 0.25, 0, w * 0.6, 0.45, 0.45, TILE_RIDGE);
  if (far) return;
  // upswept corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p0 = [cx + sx * (w / 2 + ov * 0.2), y + 0.25, sz * (d / 2 + ov * 0.2)];
      const p1 = [cx + sx * (w / 2 + ov * 1.5), y + 1.0, sz * (d / 2 + ov * 1.5)];
      b.beam(p0, p1, 0.35, 0.3, TILE_RIDGE);
    }
    // ridge-end ornaments
    b.box(cx + sx * w * 0.3, y + 0.35 + h - 0.1, 0, 0.35, 0.9, 0.35, GOLD);
  }
}

function construct(ctx, far) {
  const b = new Builder();
  let g = 0;
  for (const x of [-SIDE_X, -MAIN_X, MAIN_X, SIDE_X]) g = Math.min(g, ctx.heightAt(CX + x, 0));
  const y0 = g - 0.3;
  b.save().translate(CX, 0, 0);
  // columns on carved stone bases
  for (const sx of [-1, 1]) {
    b.box(sx * MAIN_X, y0, 0, 2.0, 1.4 - y0, 2.0, STONE, { taper: [1, 0.9] });
    // top 0.1 m inside the dougong band (its top would lie in the band's top face)
    b.box(sx * MAIN_X, 1.1, 0, 1.3, MAIN_EAVE - 1.2, 1.3, RED);
    b.box(sx * SIDE_X, y0, 0, 1.5, 1.1 - y0, 1.5, STONE, { taper: [1, 0.9] });
    b.box(sx * SIDE_X, 0.9, 0, 0.95, SIDE_EAVE - 0.9, 0.95, RED);
    // painted lintels between main and side column
    b.box(sx * (MAIN_X + SIDE_X) / 2, SIDE_EAVE - 1.5, 0, SIDE_X - MAIN_X + 0.9, 0.7, 0.8, BEAM_GREEN);
    b.box(sx * (MAIN_X + SIDE_X) / 2, SIDE_EAVE - 0.8, 0, SIDE_X - MAIN_X + 0.9, 0.5, 0.9, BEAM_BLUE);
    // side roof over the sidewalk
    roof(b, sx * (MAIN_X + SIDE_X) / 2, SIDE_EAVE, SIDE_X - MAIN_X + 1.6, 2.2, 1.5, far);
    // corbel brackets under the main lintel
    if (!far) b.box(sx * (MAIN_X - 1.1), LINTEL_Y - 0.6, 0, 1.0, 0.6, 1.0, RED_DARK, { taper: [0.6, 1] });
  }
  // main lintels over the carriageway (lowest underside LINTEL_Y)
  // the lintel ends stop 0.1 m inside the main columns (flush ends would lie in the column side faces)
  const span = MAIN_X * 2 + 1.1;
  b.box(0, LINTEL_Y, 0, span, 0.8, 1.1, BEAM_GREEN);
  b.box(0, LINTEL_Y + 0.8, 0, span, 0.25, 1.2, GOLD);
  b.box(0, LINTEL_Y + 1.05, 0, span, 0.9, 1.0, BEAM_BLUE);
  b.box(0, LINTEL_Y + 1.95, 0, span, 0.35, 1.4, RED_DARK); // 5 cm proud of the column faces
  // name board, both faces
  b.box(0, LINTEL_Y + 0.15, 0, 3.8, 1.9, 1.3, GOLD);
  b.box(0, LINTEL_Y + 0.35, 0, 3.2, 1.5, 1.45, RED_DARK);
  // dougong band under the main roof
  b.box(0, MAIN_EAVE - 0.7, 0, span + 0.8, 0.7, 1.6, shade(RED, 0.8));
  roof(b, 0, MAIN_EAVE, span, 2.6, 2.4, far);
  if (!far) {
    for (const sx of [-1, 1]) b.light(sx * MAIN_X, LINTEL_Y - 0.4, -0.9, LAMP, 1.6);
    b.bakeAO({ ground: 0, height: 4, base: 0.8 });
  }
  b.restore();
  return b.toObject(id + (far ? ':far' : ''));
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, true) };

export function signature(ctx) {
  return String(Math.round(ctx.heightAt(CX + MAIN_X, 0) * 10) + Math.round(ctx.heightAt(CX - MAIN_X, 0) * 10));
}

export const colliders = [
  ...boxCollider(CX - MAIN_X, 0, 2.0, 2.0, -1, MAIN_EAVE),
  ...boxCollider(CX + MAIN_X, 0, 2.0, 2.0, -1, MAIN_EAVE),
  ...boxCollider(CX - SIDE_X, 0, 1.5, 1.5, -1, SIDE_EAVE),
  ...boxCollider(CX + SIDE_X, 0, 1.5, 1.5, -1, SIDE_EAVE),
];
export const beacon = { x: CX, y: 18, z: 0 };
