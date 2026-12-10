// Grouse Mountain Skyride (1976 aerial tramway), valley station at the top of Nancy Greene Way.
// The model is the valley station plus the whole line: two parallel tramways (the Red and the Blue
// Skyride) climbing about 1.4 km on a bearing of ~56 deg to the peak station of
// grouse_mountain_top, carried over the convex shoulders of the slope by tall steel lattice towers,
// with one red and one blue 100-passenger cabin hanging on the ropes.
//
// Frame: world axes (no `yaw` export). The station sits on the Overture footprint that contains the
// origin (work/landmark_ref/grouse_skyride_base.json, LiDAR p90 7 m, long axis ~59 deg). The line runs
// from the station's uphill end to the peak station point (data/landmarks.json,
// grouse_mountain_top.parts.skyride_peak_station). Towers are placed where the terrain under the
// sagging ropes needs them (ctx.heightAt over the real height grid; a stand-in slope profile in the
// viewer, where there is no terrain), so they always stand on the ground.
import { Builder, boxCollider } from '../kit.js';

export const id = 'grouse_skyride_base';

const PEAK_WORLD = [-15553.4, -18872.5]; // grouse_mountain_top part "skyride_peak_station"
const PEAK_RISE_FALLBACK = 837; // m: 1,128 m peak station - 290.6 m ground at the origin (viewer only)

const CONCRETE = 0xa9a69d;
const CONCRETE_DARK = 0x7f7c75;
const TIMBER = 0x5e4330;
const ROOF = 0x4d5a52;
const STEEL = 0x8d9396;
const STEEL_DARK = 0x5f6569;
const ROPE = 0x3b3d40;
const CABIN_RED = 0xc4231d;
const CABIN_BLUE = 0x2a63b0;
const CABIN_ROOF = 0xd9dcdc;
const GLASS = 0x2a3c46;
const WARM = [1.0, 0.82, 0.55];
const BEACON_RED = [1.0, 0.14, 0.08];

// valley station (centred on the origin footprint, along the line)
const ST_C = [7.6, -4.0]; // footprint centroid
const ST_LEN = 34; // along the line
const ST_W = 15; // across
const ST_BASE = 5.5; // concrete podium height
const ST_TOP = 12.5; // eaves
const ROPE_EXIT_Y = 10.5; // ropes leave the uphill end at this height
const LINE_GAP = 7.5; // m between the two tramway centrelines (each side of the axis)
const TRACK_GAP = 0.9; // m between the two track ropes of one line
const TOWER_H = 46; // m, ground to the rope shoes (they have to clear 40 m conifers)
const TOWER_MIN_END = 90; // keep towers this far from either terminal
const MAX_TOWERS = 3;
const CLEARANCE = 30; // m of air wanted between the ropes and the ground (over the forest)
const SAG = 0.035; // rope sag as a fraction of the span

/** Line layout in world-axis local metres: axis direction, length, station profile, supports. */
function layout(ctx) {
  const peak = ctx.toLocal(PEAK_WORLD[0], PEAK_WORLD[1]);
  const dx = peak[0] - ST_C[0];
  const dz = peak[1] - ST_C[1];
  const D = Math.hypot(dx, dz);
  const ux = dx / D;
  const uz = dz / D;
  const bearing = Math.atan2(ux, -uz);
  const at = (s, off = 0) => [ST_C[0] + ux * s - uz * off, ST_C[1] + uz * s + ux * off];
  const s0 = ST_LEN / 2; // ropes leave the station here
  const s1 = D - 6; // and arrive at the peak station
  const ground = ctx.world
    ? (s) => {
      const p = at(s);
      return ctx.heightAt(p[0], p[1]);
    }
    : (s) => {
      // viewer stand-in: steep lower slope that eases off towards the peak (concave, like the real one)
      const u = Math.min(1, Math.max(0, (s - s0) / (s1 - s0)));
      return PEAK_RISE_FALLBACK * (1 - Math.pow(1 - u, 1.7));
    };
  const sup = [
    { s: s0, y: ground(0) + ROPE_EXIT_Y, tower: false },
    { s: s1, y: ground(s1) + 9, tower: false },
  ];
  const ropeY = (a, b, s) => {
    const u = (s - a.s) / (b.s - a.s);
    return a.y + (b.y - a.y) * u - 4 * SAG * (b.s - a.s) * u * (1 - u);
  };
  for (let k = 0; k < MAX_TOWERS; k++) {
    let worst = 0;
    let where = -1;
    for (let i = 0; i < sup.length - 1; i++) {
      const a = sup[i];
      const b = sup[i + 1];
      for (let s = a.s + TOWER_MIN_END; s < b.s - TOWER_MIN_END; s += 10) {
        const need = ground(s) + CLEARANCE - ropeY(a, b, s);
        if (need > worst) {
          worst = need;
          where = s;
        }
      }
    }
    if (where < 0) break;
    sup.push({ s: where, y: ground(where) + TOWER_H, tower: true, g: ground(where) });
    sup.sort((p, q) => p.s - q.s);
  }
  return { D, ux, uz, bearing, at, ground, sup, ropeY, s0, s1 };
}

function station(b, ctx, far) {
  b.save().translate(ST_C[0], 0, ST_C[1]).yaw(layoutBearing(ctx));
  // lowest corner of the sloping site: walls run 3 m below it
  let gmin = 0;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = rotLocal(ctx, x * ST_W / 2, z * ST_LEN / 2);
    gmin = Math.min(gmin, ctx.heightAt(p[0], p[1]));
  }
  const foot = gmin - 3;
  // concrete podium, timber-clad hall, low-pitch roof; uphill (-z) end open for the ropes
  b.box(0, foot, 0, ST_W, ST_BASE - foot, ST_LEN, CONCRETE);
  b.box(0, ST_BASE, 1.5, ST_W - 0.6, ST_TOP - ST_BASE, ST_LEN - 3, TIMBER, { top: false });
  b.gable(0, ST_TOP, 0, ST_W + 1.2, 2.6, ST_LEN + 1.0, ROOF, { axis: 'z', end: TIMBER, overhang: 0.6 });
  // dark open bay at the uphill end with the bull-wheel beam
  b.box(0, ST_BASE, -ST_LEN / 2 + 1.35, ST_W - 0.6, ST_TOP - ST_BASE, 0.2, 0x1f2124, { top: false, emissive: [0.18, 0.12, 0.06] });
  for (const sx of [-1, 1]) b.box(sx * (ST_W / 2 - 0.5), ST_BASE, -ST_LEN / 2 + 0.6, 1.0, ST_TOP - ST_BASE, 1.2, CONCRETE_DARK);
  b.box(0, ST_TOP - 1.2, -ST_LEN / 2 + 0.6, ST_W - 1.4, 1.2, 1.2, CONCRETE_DARK);
  if (!far) {
    // glazed waiting hall along both long sides, entrance canopy and stairs on the downhill end
    b.windowWall([ST_W / 2 - 0.3, ST_LEN / 2 - 1.5], [ST_W / 2 - 0.3, -ST_LEN / 2 + 3], ST_BASE + 1.2, ST_TOP - 1.0, TIMBER, { style: 'curtain', cols: 9, rows: 2, lit: 0.7 });
    b.windowWall([-ST_W / 2 + 0.3, -ST_LEN / 2 + 3], [-ST_W / 2 + 0.3, ST_LEN / 2 - 1.5], ST_BASE + 1.2, ST_TOP - 1.0, TIMBER, { style: 'curtain', cols: 9, rows: 2, lit: 0.7 });
    b.windowWall([-ST_W / 2, ST_LEN / 2], [ST_W / 2, ST_LEN / 2], 0.6, ST_BASE - 0.8, CONCRETE, { style: 'punched', cols: 4, rows: 1, lit: 0.6 });
    b.box(0, 4.2, ST_LEN / 2 + 2.2, 9, 0.35, 4.4, ROOF);
    for (const sx of [-1, 1]) b.box(sx * 4.2, foot, ST_LEN / 2 + 4.0, 0.35, 4.2 - foot, 0.35, STEEL_DARK);
    for (let i = 0; i < 4; i++) b.light(-3 + i * 2, 3.9, ST_LEN / 2 + 3.6, WARM, 2.2);
  }
  b.restore();
}

// small helpers that need the line bearing before layout() is shared
function layoutBearing(ctx) {
  const peak = ctx.toLocal(PEAK_WORLD[0], PEAK_WORLD[1]);
  return Math.atan2(peak[0] - ST_C[0], -(peak[1] - ST_C[1]));
}
function rotLocal(ctx, x, z) {
  // point (x, z) of the station frame (-z uphill) -> world-axis local
  const a = layoutBearing(ctx);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [ST_C[0] + x * c - z * s, ST_C[1] + x * s + z * c];
}

/** steel lattice tower: tapered square column with X-braced faces and a cross-head carrying both lines */
function tower(b, g, yTop, far) {
  const h = yTop - g;
  const footW = 7.5;
  const topW = 2.6;
  const panels = far ? 0 : 5;
  const base = g - 2;
  if (far) {
    b.box(0, base, 0, footW, h + 2 - 1.2, footW, STEEL, { taper: topW / footW });
  } else {
    const corner = (sx, sz, t) => {
      const w = (footW + (topW - footW) * t) / 2;
      return [sx * w, base + (h + 2 - 1.2) * t, sz * w];
    };
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.beam(corner(sx, sz, 0), corner(sx, sz, 1), 0.45, 0.45, STEEL);
    const faces = [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]];
    for (let i = 0; i < panels; i++) {
      const t0 = i / panels;
      const t1 = (i + 1) / panels;
      for (const [[ax, az], [bx, bz]] of faces) {
        b.beam(corner(ax, az, t0), corner(bx, bz, t1), 0.22, 0.22, STEEL);
        b.beam(corner(bx, bz, t0), corner(ax, az, t1), 0.22, 0.22, STEEL);
        b.beam(corner(ax, az, t1), corner(bx, bz, t1), 0.26, 0.26, STEEL);
      }
    }
    b.box(0, base - 1, 0, footW + 1.6, 3.2, footW + 1.6, CONCRETE); // footing
  }
  // cross-head and rope shoes
  const headY = yTop - 1.2;
  b.box(0, headY - 0.4, 0, 2 * LINE_GAP + 3.4, 1.4, 2.2, STEEL_DARK, { bottom: true });
  for (const line of [-1, 1]) {
    b.box(line * LINE_GAP, headY + 0.9, 0, TRACK_GAP + 0.9, 0.5, 5.5, STEEL_DARK);
    b.light(line * (LINE_GAP + 1.6), headY + 1.6, 0, BEACON_RED, far ? 9 : 4, { kind: 'blink', period: 2.0, phase: line > 0 ? 0.5 : 0 });
  }
}

/** 100-passenger cabin hanging under its carriage; (0,0,0) = carriage on the ropes, -z uphill */
function cabin(b, colour, far) {
  const L = 7.2;
  const W = 3.4;
  const H = 3.0;
  const top = -4.2;
  b.box(0, -0.6, 0, 0.9, 0.6, 3.2, STEEL_DARK); // carriage
  b.box(0, top + 0.2, 0, 0.35, -0.6 - top - 0.2, 0.35, STEEL_DARK); // hanger
  b.box(0, top, 0, 2.2, 0.45, 2.0, STEEL_DARK);
  b.box(0, top - H, 0, W, H, L, colour, { top: CABIN_ROOF, bottom: true, taper: [0.94, 0.96] });
  if (!far) {
    b.ao = false;
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 0.02);
      const a = sx > 0 ? [x, L / 2 - 0.5] : [x, -L / 2 + 0.5];
      const c = sx > 0 ? [x, -L / 2 + 0.5] : [x, L / 2 - 0.5];
      b.windowWall(a, c, top - H + 1.15, top - 0.45, colour, { style: 'ribbon', cols: 4, rows: 1, lit: 1, offset: 0.08 });
    }
    b.box(0, top - H + 1.15, -L / 2 + 0.05, W * 0.8, H - 1.6, 0.1, GLASS, { emissive: [0.5, 0.42, 0.3] });
    b.box(0, top - H + 1.15, L / 2 - 0.15, W * 0.8, H - 1.6, 0.1, GLASS, { emissive: [0.5, 0.42, 0.3] });
    b.ao = true;
  }
  b.light(0, top - H + 1.5, 0, WARM, far ? 8 : 5);
}

function construct(ctx, far) {
  const b = new Builder();
  const L = layout(ctx);
  station(b, ctx, far);
  b.bakeAO({ ground: 0, height: 5, base: 0.72 });
  b.ao = false;

  // towers
  for (const p of L.sup) {
    if (!p.tower) continue;
    const c = L.at(p.s);
    b.save().translate(c[0], 0, c[1]).yaw(L.bearing);
    tower(b, p.g, p.y, far);
    b.restore();
  }

  // ropes: two track ropes per line (one fat rope per line in the far version)
  const segs = far ? 4 : 10;
  const ropes = far ? [0] : [-TRACK_GAP / 2, TRACK_GAP / 2];
  for (const line of [-1, 1]) {
    for (const off of ropes) {
      for (let i = 0; i < L.sup.length - 1; i++) {
        const a = L.sup[i];
        const c = L.sup[i + 1];
        let prev = null;
        for (let k = 0; k <= segs; k++) {
          const s = a.s + ((c.s - a.s) * k) / segs;
          const xz = L.at(s, line * LINE_GAP + off);
          const p = [xz[0], L.ropeY(a, c, s), xz[1]];
          if (prev) b.tube(prev, p, far ? 0.5 : 0.16, ROPE, { n: 3 });
          prev = p;
        }
      }
    }
  }

  // cabins: red one a third of the way up the left line, blue one higher on the right line
  for (const [line, frac, colour] of [[-1, 0.3, CABIN_RED], [1, 0.62, CABIN_BLUE]]) {
    const s = L.s0 + (L.s1 - L.s0) * frac;
    let i = 0;
    while (i < L.sup.length - 2 && L.sup[i + 1].s < s) i++;
    const y = L.ropeY(L.sup[i], L.sup[i + 1], s);
    const xz = L.at(s, line * LINE_GAP);
    b.save().translate(xz[0], y, xz[1]).yaw(L.bearing);
    cabin(b, colour, far);
    b.restore();
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 700,
  far: (ctx) => construct(ctx, true),
};

/** rebuilt when the terrain height grid arrives (tower positions depend on it) */
export function signature(ctx) {
  if (!ctx.world) return 'viewer';
  const L = layout(ctx);
  return L.sup.map((p) => Math.round(p.s)).join(',');
}

export function colliders(ctx) {
  const out = boxCollider(ST_C[0], ST_C[1], ST_W, ST_LEN, -3, ST_TOP, -layoutBearing(ctx));
  const L = layout(ctx);
  for (const p of L.sup) {
    if (!p.tower) continue;
    const c = L.at(p.s);
    out.push(...boxCollider(c[0], c[1], 9.1, 9.1, p.g - 3, p.g + 6, -L.bearing));
  }
  return out;
}

export const beacon = { x: ST_C[0], y: 22, z: ST_C[1] };
