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

// The south wall (first two OUTLINE points, shared by the south strip terrace) stands 2.3 m north of the
// Overture outline: 0.5 m off the kerb of West Waterfront Road, which runs along it 2.5 m outside the outline.
const OUTLINE = [[-67.4, 45.8], [33.9, 88.7], [50.2, 61.4], [117.9, -26.4], [59.8, -51.0], [58.5, -47.8], [37.6, -56.4],
  [38.7, -59.1], [-24.4, -84.5], [-115.3, 3.1]];
// roof terraces: [polygon, glazing top, roof crest (raised meadow centre)]
const TERRACES = [
  [[[-24.4, -84.5], [-115.3, 3.1], [-81.4, 35.4], [-70.1, 11.1]], 13.5, 16.5], // west wing
  [[[50.2, 61.4], [1.8, 33.9], [-70.1, 11.1], [-81.4, 35.4], [-67.4, 45.8], [33.9, 88.7]], 18.5, 20.5], // south strip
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

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** glazing top of the highest terrace over (x, z), -Infinity outside the building */
function hallTop(x, z) {
  let y = -Infinity;
  for (const [poly, top] of TERRACES) if (inside(poly, x, z)) y = Math.max(y, top);
  return y;
}
const COL = 3; // m per curtain-wall column
const rowsOf = (y) => Math.max(3, Math.round(y / 3.4));

/**
 * Every wall of every terrace, once: outer walls (and their curtain glazing) stand on the podium; a wall
 * between two halls is only built (and glazed) where it rises above the lower neighbour's roof. On the
 * outer walls each glazing column drops the curtain rows the ground in front of it would cut (the meadow
 * banks and the plaza rise over the podium on the west and south sides), and a concrete base course
 * 0.12 m proud of the glass closes the wall from under the ground up to the glazing there.
 */
function hallWalls(ctx, far) {
  const walls = [];
  const H = (x, z) => (ctx && ctx.heightAt ? ctx.heightAt(x, z) : -Infinity);
  for (const [poly, y] of TERRACES) {
    const n = poly.length;
    const rows = rowsOf(y);
    const rh = (y - 0.8) / rows;
    for (let i = 0; i < n; i++) {
      let a = poly[i];
      let c = poly[(i + 1) % n];
      let len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      let nx = -(c[1] - a[1]) / len;
      let nz = (c[0] - a[0]) / len;
      const m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      if (inside(poly, m[0] + nx * 0.5, m[1] + nz * 0.5)) {
        [a, c] = [c, a];
        nx = -nx;
        nz = -nz;
      }
      let nb = Infinity;
      for (const t of [0.25, 0.5, 0.75]) nb = Math.min(nb, hallTop(a[0] + (c[0] - a[0]) * t + nx * 1.5, a[1] + (c[1] - a[1]) * t + nz * 1.5));
      const outer = nb === -Infinity;
      if (!outer && nb >= y) continue;
      const w = { a, c, len, nx, nz, y, y0: outer ? 0.6 : nb, rows, rh, outer, runs: [] };
      walls.push(w);
      if (far || len < 6) continue;
      const cols = Math.max(1, Math.round(len / COL));
      const cut = [];
      const lo = [];
      for (let k = 0; k < cols; k++) {
        let g = outer ? -Infinity : nb + ROOF_T + 0.3 - 0.3;
        let gl = Infinity;
        if (outer) {
          for (const t of [0, 0.5, 1]) {
            const u = (k + t) / cols;
            const px = a[0] + (c[0] - a[0]) * u;
            const pz = a[1] + (c[1] - a[1]) * u;
            for (const d of [0.3, 1.5]) g = Math.max(g, H(px + nx * d, pz + nz * d));
            gl = Math.min(gl, H(px, pz));
          }
        }
        cut.push(Math.min(rows, Math.max(0, Math.ceil((g + 0.3 - 0.4) / rh - 1e-6))));
        lo.push(gl);
      }
      for (let k0 = 0; k0 < cols;) {
        let k1 = k0 + 1;
        while (k1 < cols && cut[k1] === cut[k0]) k1++;
        w.runs.push({ u0: k0 / cols, u1: k1 / cols, cols: k1 - k0, cut: cut[k0], lo: lo.slice(k0, k1) });
        k0 = k1;
      }
    }
  }
  return walls;
}

function construct(ctx, far) {
  const b = new Builder();
  // glass hall walls under each terrace (a podium wall closes the waterline)
  b.prism(OUTLINE, FOOT, 0.6, CONCRETE, { top: CONCRETE });
  const walls = hallWalls(ctx, far);
  walls.forEach((w, i) => {
    const { a, c, nx, nz, y } = w;
    b.quad([a[0], w.y0, a[1]], [c[0], w.y0, c[1]], [c[0], y, c[1]], [a[0], y, a[1]], GLASS, { out: [nx, 0, nz] });
    for (const r of w.runs) {
      const A = [a[0] + (c[0] - a[0]) * r.u0, a[1] + (c[1] - a[1]) * r.u0];
      const C = [a[0] + (c[0] - a[0]) * r.u1, a[1] + (c[1] - a[1]) * r.u1];
      const yg = 0.4 + r.cut * w.rh;
      if (r.cut < w.rows) {
        b.windowWall(A, C, yg, y - 0.4, FRAME, { style: 'curtain', cols: r.cols, rows: w.rows - r.cut, lit: 0.55, seed: i + r.u0 * 5 });
      }
      if (w.outer && r.cut > 0) {
        const yt = Math.min(yg - 0.05, y);
        const Ao = [A[0] + nx * 0.12, A[1] + nz * 0.12];
        const Co = [C[0] + nx * 0.12, C[1] + nz * 0.12];
        // the face reaches 0.5 m under the lowest ground along it and steps with the bank: columns whose
        // ground differs by less than 0.9 m share one piece
        const k = r.cols;
        const at = (j) => [Ao[0] + ((Co[0] - Ao[0]) * j) / k, Ao[1] + ((Co[1] - Ao[1]) * j) / k];
        for (let j0 = 0; j0 < k;) {
          let j1 = j0 + 1;
          let lo = r.lo[j0];
          let hi = r.lo[j0];
          while (j1 < k && Math.max(hi, r.lo[j1]) - Math.min(lo, r.lo[j1]) < 0.9) {
            lo = Math.min(lo, r.lo[j1]);
            hi = Math.max(hi, r.lo[j1]);
            j1++;
          }
          const yb = Math.min(lo - 0.5, yt - 0.3);
          const P = at(j0);
          const Q = at(j1);
          b.quad([P[0], yb, P[1]], [Q[0], yb, Q[1]], [Q[0], yt, Q[1]], [P[0], yt, P[1]], CONCRETE, { out: [nx, 0, nz] });
          j0 = j1;
        }
        b.quad([A[0], yt, A[1]], [C[0], yt, C[1]], [Co[0], yt, Co[1]], [Ao[0], yt, Ao[1]], CONCRETE, { out: [0, 1, 0] });
      }
    }
  });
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

/** rebuilt when the terrain arrives (the glazing steps over the banks in front of the outer walls) */
export function signature(ctx) {
  return hallWalls(ctx, false).map((w) => w.runs.map((r) => r.cut).join('')).join('/');
}

export function colliders(ctx) {
  const p = (ctx && ctx.part && ctx.part('olympic_cauldron')) || [-123.1, -31.3];
  const g = ctx && ctx.heightAt ? ctx.heightAt(p[0], p[1]) : 0;
  return [...polyCollider(OUTLINE, FOOT, 14), ...boxCollider(p[0], p[1], 8, 8, g - 1, g + 4)];
}
export const beacon = { x: 0, y: 42, z: 0 };
