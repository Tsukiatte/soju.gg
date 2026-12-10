// Vancouver Convention Centre West (2009) and the 2010 Olympic Cauldron on Jack Poole Plaza.
// A low glass hall on the waterfront under a six-acre living roof: green meadow terraces with
// timber soffits over full-height glazing. Next door the four leaning grey legs of the cauldron.
//
// Measured from work/landmark_ref/convention_centre.{png,json} (local metres, +x east, +z south):
// OUTLINE is the removed Overture building; the roof terraces are its Overture parts with LiDAR p50
// heights (west wing 14 m, south strip 19.5 m, centre hall 24.6 m, east strip 23 m, east wing 27 m,
// rising to 34 m at the meadow crest). The cauldron stands at the named part (about 10 m tall).
import { Builder, polyCollider, boxCollider } from '../kit.js';

export const id = 'convention_centre';

const GLASS = 0x4d6b78;
const FRAME = 0x9aa3a6;
const SOFFIT = 0xa8794a;
const MEADOW = 0x6f8f45;
const MEADOW_DRY = 0x8b9a55;
const CONCRETE = 0xbfbdb6;
const CAULDRON = 0x9fa4a8;
const FLAME = [1.0, 0.55, 0.15];
const LAMP = [1.0, 0.9, 0.7];

const FOOT = -15; // the north side stands on piles over Coal Harbour
const ROOF_T = 1.6; // roof slab thickness (timber soffit underneath)
const EAVE = 1.03; // roof overhang (scale about the part centroid)

const OUTLINE = [[-68.3, 47.9], [33.0, 90.8], [50.2, 61.4], [117.9, -26.4], [59.8, -51.0], [58.5, -47.8], [37.6, -56.4],
  [38.7, -59.1], [-24.4, -84.5], [-115.3, 3.1]];
// roof terraces: [polygon, glazing top, roof crest (raised meadow centre)]
const TERRACES = [
  [[[-24.4, -84.5], [-115.3, 3.1], [-81.4, 35.4], [-70.1, 11.1]], 13.5, 16.5], // west wing
  [[[50.2, 61.4], [1.8, 33.9], [-70.1, 11.1], [-81.4, 35.4], [-68.3, 47.9], [33.0, 90.8]], 18.5, 20.5], // south strip
  [[[1.8, 33.9], [38.7, -59.1], [-24.4, -84.5], [-70.1, 11.1]], 22, 27.5], // centre hall
  [[[1.8, 33.9], [21.6, 43.9], [58.5, -47.8], [37.6, -56.4]], 22, 24.5], // east strip
  [[[50.2, 61.4], [117.9, -26.4], [59.8, -51.0], [21.6, 43.9]], 25, 34], // east wing
];
const CAULDRON_H = 10.5;

function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    z += p[1] / poly.length;
  }
  return [x, z];
}
const grow = (poly, k) => {
  const [cx, cz] = centroid(poly);
  return poly.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]);
};

/** roof slab with a timber soffit and a meadow that rises to a low crest in the middle */
function terrace(b, poly, y, crest, far) {
  const eave = grow(poly, EAVE);
  b.prism(eave, y, y + ROOF_T, SOFFIT, { top: false, bottom: SOFFIT });
  const inner = grow(poly, 0.55);
  const [cx, cz] = centroid(poly);
  const top = y + ROOF_T;
  const n = eave.length;
  const mid = top + (crest - top) * 0.75;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = i % 2 ? MEADOW : MEADOW_DRY;
    b.quad([eave[i][0], top, eave[i][1]], [eave[j][0], top, eave[j][1]], [inner[j][0], mid, inner[j][1]], [inner[i][0], mid, inner[i][1]], c, { out: [0, 1, 0] });
    b.tri([inner[i][0], mid, inner[i][1]], [inner[j][0], mid, inner[j][1]], [cx, crest, cz], far ? MEADOW : MEADOW_DRY, { out: [0, 1, 0] });
  }
}

function cauldron(b, ctx, far) {
  const p = (ctx && ctx.part && ctx.part('olympic_cauldron')) || [-123.1, -31.3];
  const g = ctx && ctx.heightAt ? ctx.heightAt(p[0], p[1]) : 0;
  b.save().translate(p[0], g, p[1]);
  // low granite base and four leaning angular legs meeting under the flame bowl
  b.box(0, -1, 0, 9, 1.4, 9, CONCRETE);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const foot = [Math.cos(a) * 3.6, 0.3, Math.sin(a) * 3.6];
    const head = [Math.cos(a + 0.5) * 0.8, CAULDRON_H, Math.sin(a + 0.5) * 0.8];
    b.beam(foot, head, far ? 1.2 : 1.0, far ? 0.6 : 0.45, CAULDRON, { caps: true });
  }
  if (!far) b.cylinder(0, CAULDRON_H - 1.2, 0, 0.9, 1.5, 1.1, CAULDRON, { n: 6 });
  b.light(0, CAULDRON_H + 1.2, 0, FLAME, far ? 7 : 4.5);
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  // glass hall walls under each terrace (a podium wall closes the waterline)
  b.prism(OUTLINE, FOOT, 0.6, CONCRETE, { top: CONCRETE });
  for (const [poly, y] of TERRACES) {
    b.prism(poly, 0, y, GLASS, { top: false });
    if (!far) b.windowRing(poly, 0.4, y - 0.4, FRAME, { style: 'curtain', bay: 3, rows: Math.max(3, Math.round(y / 3.4)), lit: 0.55, minLen: 6 });
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.78 });
  b.ao = false;
  for (const [poly, y, crest] of TERRACES) terrace(b, poly, y, crest, far);
  cauldron(b, ctx, far);
  if (!far) {
    // plaza lamp standards along the harbour side
    for (const [x, z] of [[-100, -20], [-80, -45], [-55, -68], [-30, -90]]) {
      const g = ctx && ctx.heightAt ? ctx.heightAt(x, z) : 0;
      b.cylinder(x, g, z, 0.14, 0.09, 5.5, FRAME, { n: 4 });
      b.light(x, g + 5.7, z, LAMP, 2.2);
    }
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1100,
  far: (ctx) => construct(ctx, true),
};

export function colliders(ctx) {
  const p = (ctx && ctx.part && ctx.part('olympic_cauldron')) || [-123.1, -31.3];
  const g = ctx && ctx.heightAt ? ctx.heightAt(p[0], p[1]) : 0;
  return [...polyCollider(OUTLINE, FOOT, 14), ...boxCollider(p[0], p[1], 8, 8, g - 1, g + 4)];
}
export const beacon = { x: 0, y: 42, z: 0 };
