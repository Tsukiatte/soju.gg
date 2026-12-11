// International Buddhist Temple (1983), 9160 Steveston Highway, Richmond: a Chinese palace-style
// compound after the Forbidden City. Golden glazed-tile roofs with kinked (flared) eaves, vermilion
// columns, white stone terraces. Building with `replace: true` (about 2,400 triangles, far LOD ~300).
//
// Measured from work/landmark_ref/international_buddhist_temple.{png,json} (local metres, +x east,
// +z south): the compound is symmetric about x = -3, facing north to Steveston Highway (road centreline z = -35).
// Overture footprints named "International Buddhist Temple": the Main Gracious Hall at the back
// (x -12..6.5, z 5..23, LiDAR max 19.6 m, double eaves), the front hall (z -21..-4, 9 m), the west and
// east wings (x -46..-21 and 9..31, 14 m, double eaves) and a low east building (x 56..69, 7.6 m).
// The street gate (paifang) on the highway is from photos; it stands just behind the highway's south kerb.
import { Builder, boxCollider } from '../kit.js';

export const id = 'international_buddhist_temple';
// no `yaw` export: world axes, footprints pasted from the sheet

const GOLD = 0xd6a124;
const GOLD_DARK = 0xa97a18;
const RED = 0xa8261c;
const WALL = 0xb5402e;
const STONE = 0xdcd8cc;
const BRACKET = 0x2e6b66; // painted bracket band under the eaves
const RIDGE = 0x8a6416;
const LAMP = [1.0, 0.78, 0.45];
const WINDOW_GLOW = [0.55, 0.32, 0.12];

const AXIS_X = -3;
// street gate: Steveston Highway's centreline runs at z = -35.3 here (14.25 m carriageway, south kerb at
// z = -28.2, no sidewalk on this side); the posts' stone bases (1.4 m) stand 2 m south of that kerb
const GATE_Z = -25.5;

/**
 * Chinese roof over a w x d rectangle from y: a shallow flared eave (a frustum) under a steeper hip
 * (or a gable for the hip-and-gable main hall), ridge beam with end ornaments, bracket band below.
 */
function cnRoof(b, x, y, z, w, d, h, o = {}) {
  const run = Math.min(w, d) * 0.2;
  const hFlare = h * 0.28;
  // bracket band: where it would end up flush with the hall wall below (o.wall = [w, d] of that wall, within
  // 0.1 m) it stands 0.15 m proud of it instead, with its own underside
  let bw = w - run * 1.2;
  let bd = d - run * 1.2;
  let proud = false;
  if (o.wall && Math.abs(bw - o.wall[0]) < 0.1) [bw, proud] = [o.wall[0] + 0.3, true];
  if (o.wall && Math.abs(bd - o.wall[1]) < 0.1) [bd, proud] = [o.wall[1] + 0.3, true];
  b.box(x, y - 0.7, z, bw, 0.7, bd, BRACKET, { top: false, bottom: proud });
  b.box(x, y, z, w, hFlare, d, GOLD_DARK, { taper: [(w - 2 * run) / w, (d - 2 * run) / d], top: false, bottom: RED });
  const wi = w - 2 * run;
  const di = d - 2 * run;
  const yi = y + hFlare;
  const axis = w >= d ? 'x' : 'z';
  const long = Math.max(wi, di);
  const short = Math.min(wi, di);
  const ridge = Math.max(0, long - short * (o.gable ? 0.2 : 0.9));
  if (o.gable) b.gable(x, yi, z, wi, h - hFlare, di, GOLD, { axis, end: RED });
  else b.hip(x, yi, z, wi, h - hFlare, di, GOLD, { ridge, axis });
  if (o.ridge === false) return;
  const top = y + h;
  const rl = o.gable ? long : ridge;
  if (rl > 1) {
    if (axis === 'x') b.box(x, top - 0.35, z, rl + 0.6, 0.75, 0.7, RIDGE);
    else b.box(x, top - 0.35, z, 0.7, 0.75, rl + 0.6, RIDGE);
    for (const s of [-1, 1]) {
      const ex = axis === 'x' ? x + (s * rl) / 2 : x;
      const ez = axis === 'z' ? z + (s * rl) / 2 : z;
      b.box(ex, top - 0.3, ez, 0.9, 1.6, 0.9, RIDGE, { taper: [0.5, 0.5] });
    }
  } else {
    b.cylinder(x, top - 0.2, z, 0.5, 0.15, 1.6, GOLD, { n: 6 }); // finial of a pyramid roof
  }
}

/** row of vermilion columns along the rectangle edge (verandah), every `bay` metres */
function colonnade(b, x0, z0, x1, z1, y, h, bay, n = 6) {
  const pts = [];
  const nx = Math.max(1, Math.round((x1 - x0) / bay));
  const nz = Math.max(1, Math.round((z1 - z0) / bay));
  for (let i = 0; i <= nx; i++) pts.push([x0 + ((x1 - x0) * i) / nx, z0], [x0 + ((x1 - x0) * i) / nx, z1]);
  for (let k = 1; k < nz; k++) pts.push([x0, z0 + ((z1 - z0) * k) / nz], [x1, z0 + ((z1 - z0) * k) / nz]);
  for (const [px, pz] of pts) b.cylinder(px, y, pz, 0.32, 0.3, h, RED, { n, top: false });
}

/**
 * One hall: stone terrace, walls, optional verandah, one or two roof tiers.
 * r: { x0, z0, x1, z1 (walls), wallH, roofH, two (second tier), gable, verandah, terrace }
 */
function hall(b, r, detailed) {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const t = r.terrace ?? 1.2;
  const ver = r.verandah ?? 2.2;
  b.box(cx, -1.5, cz, w + 2 * ver + 2.4, 1.5 + t, d + 2 * ver + 2.4, STONE);
  b.box(cx, t, cz, w, r.wallH, d, WALL, { top: false });
  if (detailed) {
    b.windowWall([r.x0, r.z0], [r.x1, r.z0], t + 0.4, t + r.wallH - 1.2, RED, { cols: Math.round(w / 3.2), rows: 1, style: 'punched', lit: 0.8, night: WINDOW_GLOW });
    b.windowWall([r.x1, r.z1], [r.x0, r.z1], t + 0.4, t + r.wallH - 1.2, RED, { cols: Math.round(w / 3.2), rows: 1, style: 'punched', lit: 0.5, night: WINDOW_GLOW, seed: 3 });
    colonnade(b, r.x0 - ver, r.z0 - ver, r.x1 + ver, r.z1 + ver, t, r.wallH, 3.6);
  }
  const yEave = t + r.wallH;
  const ew = w + 2 * ver + 2.6;
  const ed = d + 2 * ver + 2.6;
  if (r.two) {
    cnRoof(b, cx, yEave, cz, ew, ed, r.roofH * 0.32, { ridge: false, wall: [w, d] });
    const uw = w * 0.72;
    const ud = d * 0.72;
    const y2 = yEave + r.roofH * 0.32 - 0.6;
    const clere = r.roofH * 0.2;
    b.box(cx, y2, cz, uw, clere + 0.6, ud, WALL, { top: false });
    cnRoof(b, cx, y2 + clere + 0.6, cz, uw + 3.4, ud + 3.4, r.roofH * 0.48 - 0.0, { gable: r.gable });
  } else {
    cnRoof(b, cx, yEave, cz, ew, ed, r.roofH, { gable: r.gable, wall: [w, d] });
  }
  // terrace steps on the courtyard side
  if (detailed && r.steps) {
    const [sx, sz, rot] = r.steps;
    b.stairs(sx, 0, sz, 6, t, 3, 4, STONE, { rotY: rot });
  }
}

const HALLS = [
  // Main Gracious Hall (back, south): 19.6 m to the ridge
  { x0: -12.5, z0: 5.5, x1: 6.5, z1: 22.5, wallH: 5.6, roofH: 12.4, two: true, gable: true, terrace: 1.8, verandah: 2.4, steps: [AXIS_X, 1.0, 0] },
  // front hall (north)
  { x0: -11.5, z0: -20, x1: 5.5, z1: -6, wallH: 3.8, roofH: 4.4, terrace: 0.9, verandah: 1.4, steps: [AXIS_X, -2.6, Math.PI] },
  // west and east wings, ridges north-south, double eaves to 14 m
  { x0: -44, z0: -16.5, x1: -23, z1: 16, wallH: 4.6, roofH: 8.4, two: true, terrace: 1.0, verandah: 1.6, steps: [-21, 0, -Math.PI / 2] },
  { x0: 11, z0: -15, x1: 29.5, z1: 12.5, wallH: 4.6, roofH: 8.4, two: true, terrace: 1.0, verandah: 1.6, steps: [8.6, -1, Math.PI / 2] },
  // low east building
  { x0: 56.5, z0: -12.5, x1: 68.5, z1: 13, wallH: 3.4, roofH: 3.6, terrace: 0.5, verandah: 0.8 },
];

/** paifang street gate: four red posts, three golden roofs, the middle one higher */
function gate(b, detailed) {
  const z = GATE_Z;
  const posts = [-7.5, -2.6, 2.6, 7.5];
  for (const px of posts) {
    b.box(AXIS_X + px, -0.8, z, 1.4, 1.4, 1.4, STONE);
    b.box(AXIS_X + px, 0.6, z, 0.8, 6.4, 0.8, RED, { top: false });
  }
  b.box(AXIS_X, 5.4, z, 16.4, 1.0, 1.0, RED);
  b.box(AXIS_X, 6.4, z, 16.6, 0.8, 1.2, BRACKET);
  cnRoof(b, AXIS_X, 9.2, z, 6.8, 3.4, 2.2);
  for (const s of [-1, 1]) cnRoof(b, AXIS_X + s * 5.6, 7.2, z, 5.4, 3.0, 1.8, { ridge: detailed });
  b.box(AXIS_X, 7.2, z, 4.6, 2.0, 0.9, RED);
}

function construct(detailed) {
  const b = new Builder();
  for (const r of HALLS) hall(b, r, detailed);
  gate(b, detailed);
  // incense burner / bronze ding in the courtyard
  if (detailed) {
    b.box(AXIS_X, 0, -1.2, 2.4, 0.6, 2.4, STONE);
    // (rim 5 cm under the top tread of the main hall flight it stands against)
    b.cylinder(AXIS_X, 0.6, -1.2, 0.9, 1.1, 1.15, 0x4a3b28, { n: 8 });
    b.hip(AXIS_X, 1.75, -1.2, 2.2, 0.9, 2.2, 0x4a3b28, { ridge: 0 });
  }
  b.bakeAO({ ground: 0, height: 5, base: 0.7 });
  // lanterns along the eaves of the main hall and the gate (warm, on at night)
  const m = HALLS[0];
  for (let i = 0; i <= 4; i++) {
    const x = m.x0 - 2 + ((m.x1 - m.x0 + 4) * i) / 4;
    b.light(x, 6.6, m.z0 - 3.2, LAMP, 2.2);
  }
  // a lantern at each corner of the other halls' verandahs
  for (const r of HALLS.slice(1)) {
    const v = r.verandah ?? 2.2;
    const y = (r.terrace ?? 1.2) + r.wallH - 0.6;
    for (const x of [r.x0 - v, r.x1 + v]) for (const z of [r.z0 - v, r.z1 + v]) b.light(x, y, z, LAMP, 1.8);
  }
  for (const px of [-5, 0, 5]) b.light(AXIS_X + px, 5.0, GATE_Z - 1.2, LAMP, 2.0);
  b.light(AXIS_X, 1.6, GATE_Z, LAMP, 1.6);
  return b;
}

export function build() {
  return construct(true).toObject(id);
}

export const lod = {
  distance: 700,
  far() {
    return construct(false).toObject(id + ':far');
  },
};

export function colliders() {
  const out = [];
  for (const r of HALLS) {
    const ver = r.verandah ?? 2.2;
    const t = r.terrace ?? 1.2;
    out.push(...boxCollider((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0 + 2 * ver + 2.4, r.z1 - r.z0 + 2 * ver + 2.4, -1.5, t + r.wallH));
  }
  for (const px of [-7.5, -2.6, 2.6, 7.5]) out.push(...boxCollider(AXIS_X + px, GATE_Z, 1.4, 1.4, -0.8, 6));
  return out;
}
export const beacon = { x: -3, y: 26, z: 14 };
