// BC Place (1983, new roof 2011): oval stadium under a cable-hung white roof carried by a ring of
// 36 white masts that lean out over the walls. At night the roof fascia glows in colour.
//
// Measured from work/landmark_ref/bc_place.{png,json} (local metres, +x east, +z south, origin = the
// landmark point at the middle of the field): OUTLINE is the Overture footprint (about 238 x 232 m);
// LiDAR gives the roof rising from about 40 m at the rim to 56 m at the inner ring and 59-60 m over the
// central (retractable) panel, whose 100 m oval is the INNER polygon. The wall is about 25 m where the
// sections leave the plaza. Mast tops are not in the 4 m LiDAR: about 75 m from photos.
// The model is built radially: every ring is the footprint scaled towards the centre (radiusAt()).
import { Builder, polyCollider, mixColor } from '../kit.js';

export const id = 'bc_place';
// no `yaw` export: the polygons are in world orientation

const WALL = 0xd9dcdf;
const WALL_DARK = 0xb9bec4;
const GLASS = 0x5f7684;
const ROOF = 0xeef0ee;
const ROOF_SHADE = 0xd6dad8;
const CENTRE = 0xe4e8ea;
const MAST = 0xf2f3f4;
const CABLE = 0xc9ccce;
const GLOW_A = [0.25, 0.45, 1.0];
const GLOW_B = [0.55, 0.3, 1.0];
const MAST_LIGHT = [1.0, 0.97, 0.9];

const FOOT = -12; // walls run down here: the site falls about 6 m from Beatty St to Pacific Blvd
const MASTS = 36;
const SEG = 72; // radial segments of the roof rings (two per mast bay)
// radial profile: [fraction of the footprint radius, height above the origin]
const WALL_TOP = 24;
const FASCIA_TOP = 31;
const RIM = [0.985, 33];
const MID = [0.8, 46];
const RING = [0.5, 55.5];
const PANEL_Y = 58.5;
const PANEL_TOP = 60;
const MAST_BASE = [1.03, WALL_TOP - 2];
const MAST_TOP = [1.1, 75];

const OUTLINE = [[-60.0, -75.5], [-85.9, -53.4], [-102.8, -31.2], [-113.9, -14.6], [-119.0, 4.8], [-118.7, 8.2], [-117.6, 24.7],
  [-109.8, 43.2], [-96.9, 63.4], [-92.9, 69.8], [-77.4, 89.0], [-64.3, 103.1], [-44.0, 113.1], [-28.4, 115.7], [-9.3, 112.8],
  [6.4, 107.3], [25.5, 100.7], [57.2, 77.9], [84.3, 55.7], [104.7, 32.3], [114.9, 16.0], [119.5, -2.7], [117.6, -22.4],
  [110.3, -39.5], [96.1, -67.1], [75.2, -89.3], [62.5, -103.4], [46.0, -112.8], [26.3, -116.9], [8.5, -114.4], [-8.8, -106.4],
  [-33.9, -93.7], [-45.6, -85.5]];
// centre panel of the roof (Overture part)
const INNER = [[2.8, -48.8], [-23.8, -35.1], [-42.9, -15.7], [-51.9, 1.4], [-47.6, 20.9], [-32.8, 40.4], [-17.2, 49.7], [0.0, 49.3],
  [29.4, 31.8], [50.1, 9.6], [52.0, -11.8], [44.2, -27.0], [32.5, -40.6], [18.4, -49.5]];

/** distance from the origin to the polygon along bearing angle a (x = cos a, z = sin a) */
function radiusAt(poly, a) {
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const ex = q[0] - p[0];
    const ez = q[1] - p[1];
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (p[0] * ez - p[1] * ex) / den; // along the ray
    const u = (p[0] * dz - p[1] * dx) / den; // along the edge
    if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t);
  }
  return best;
}

/** smoothed footprint radius (the Overture outline has small kinks at the gates) */
function ringRadii(n) {
  const raw = [];
  for (let i = 0; i < n; i++) raw.push(radiusAt(OUTLINE, (i / n) * Math.PI * 2));
  return raw.map((r, i) => 0.5 * r + 0.25 * (raw[(i + n - 1) % n] + raw[(i + 1) % n]));
}

// lower (concourse) glazing: sill at least GLASS_CLEAR above the highest ground along each wall piece
const GLASS_Y0 = 2.5;
const GLASS_Y1 = 9.5;
const GLASS_CLEAR = 0.4;

/** highest terrain (relative to the origin) along the wall piece p -> q and 1 m outside it */
function highGround(ctx, p, q) {
  if (!ctx || !ctx.heightAt) return -Infinity;
  const ox = p[0] + q[0];
  const oz = p[1] + q[1];
  const ol = Math.hypot(ox, oz) || 1;
  let h = -Infinity;
  for (let j = 0; j <= 4; j++) {
    const x = p[0] + ((q[0] - p[0]) * j) / 4;
    const z = p[1] + ((q[1] - p[1]) * j) / 4;
    for (const o of [0, 1]) h = Math.max(h, ctx.heightAt(x + (ox / ol) * o, z + (oz / ol) * o));
  }
  return h;
}

function construct(far, ctx) {
  const b = new Builder();
  const n = far ? 36 : SEG;
  const R = ringRadii(n);
  const ang = (i) => (i / n) * Math.PI * 2;
  const P = (i, k, y) => {
    const a = ang(i % n);
    const r = R[i % n] * k;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const ring = (k) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = P(i, k, 0);
      out.push([p[0], p[2]]);
    }
    return out;
  };

  // bowl wall: concrete with a glazed concourse band, then the glowing fascia that leans in
  b.prism(ring(1), FOOT, WALL_TOP, WALL, { top: false });
  if (!far) {
    // the concourse glass, one panel per wall piece (as windowRing), its sill lifted where the plaza rises
    const r1 = ring(1);
    let area = 0;
    for (let i = 0; i < r1.length; i++) {
      const p = r1[i];
      const q = r1[(i + 1) % r1.length];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const ccw = area < 0;
    for (let i = 0; i < r1.length; i++) {
      const p = r1[i];
      const q = r1[(i + 1) % r1.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 4) continue;
      const y0 = Math.max(GLASS_Y0, highGround(ctx, p, q) + GLASS_CLEAR);
      if (GLASS_Y1 - y0 < 1.5) continue;
      const rows = Math.max(1, Math.round((GLASS_Y1 - y0) / 3.5));
      b.windowWall(ccw ? p : q, ccw ? q : p, y0, GLASS_Y1, WALL_DARK, { style: 'curtain', cols: Math.max(1, Math.round(len / 4)), rows, lit: 0.75, seed: i });
    }
    b.windowRing(ring(1), 13, 20.5, WALL, { style: 'ribbon', bay: 5, rows: 2, lit: 0.4, minLen: 4, seed: 9 });
  }
  b.bakeAO({ ground: 0, height: 10, base: 0.72 });

  // roof surface rings (outer fascia, fabric slopes, central panel)
  const band = (k0, y0, k1, y1, color, o = {}) => {
    for (let i = 0; i < n; i++) {
      const glow = o.glow ? (i % 2 ? GLOW_A : GLOW_B) : undefined;
      const c = typeof color === 'function' ? color(i) : color;
      b.quad(P(i, k0, y0), P(i + 1, k0, y0), P(i + 1, k1, y1), P(i, k1, y1), c, { out: [0, 1, 0], emissive: glow });
    }
  };
  b.ao = false;
  // overhanging soffit under the fascia (so the lean-in band does not leave a gap at the wall top)
  for (let i = 0; i < n; i++) b.quad(P(i, 1, WALL_TOP), P(i + 1, 1, WALL_TOP), P(i + 1, 1.012, WALL_TOP + 0.6), P(i, 1.012, WALL_TOP + 0.6), WALL_DARK, { out: [0, 1, 0], double: true });
  // fascia: glass panels, lit in colour at night (outward facing, so "out" is horizontal)
  for (let i = 0; i < n; i++) {
    const a = P(i, 1.012, WALL_TOP + 0.6);
    const c = P(i + 1, 1.012, WALL_TOP + 0.6);
    const d = P(i + 1, RIM[0], FASCIA_TOP);
    const e = P(i, RIM[0], FASCIA_TOP);
    const am = ang(i + 0.5);
    b.quad(a, c, d, e, GLASS, { out: [Math.cos(am), 0.3, Math.sin(am)], emissive: i % 2 ? GLOW_A : GLOW_B });
  }
  band(RIM[0], FASCIA_TOP, RIM[0], RIM[1], ROOF_SHADE);
  // fabric between the masts: alternate panels slightly darker, so the bays read
  band(RIM[0], RIM[1], MID[0], MID[1], (i) => (Math.floor(i / (n / MASTS)) % 2 ? ROOF : ROOF_SHADE));
  band(MID[0], MID[1], RING[0], RING[1], (i) => (Math.floor(i / (n / MASTS)) % 2 ? ROOF_SHADE : ROOF));
  // inner tension ring (a step up to the centre panel)
  band(RING[0], RING[1], RING[0] * 0.97, PANEL_Y, WALL_DARK);
  // central retractable panel: a low oval dome
  const C = [];
  for (let i = 0; i < n; i++) C.push(P(i, RING[0] * 0.97, PANEL_Y));
  const top = [0, PANEL_TOP, 0];
  for (let i = 0; i < n; i++) {
    const p = C[i];
    const q = C[(i + 1) % n];
    const mp = [p[0] * 0.55, PANEL_TOP - 0.4, p[2] * 0.55];
    const mq = [q[0] * 0.55, PANEL_TOP - 0.4, q[2] * 0.55];
    b.quad(p, q, mq, mp, CENTRE, { out: [0, 1, 0] });
    b.tri(mp, mq, top, mixColor(CENTRE, ROOF, 0.5), { out: [0, 1, 0] });
  }

  // 36 masts leaning out over the wall, each with a stay to the inner ring and a back-stay to the rim
  const per = n / MASTS;
  for (let m = 0; m < MASTS; m++) {
    const i = m * per;
    const base = P(i, MAST_BASE[0], MAST_BASE[1]);
    const tip = P(i, MAST_TOP[0], MAST_TOP[1]);
    b.tube(base, tip, far ? 1.1 : 1.0, MAST, { n: far ? 3 : 4, r1: far ? 0.6 : 0.45 });
    if (!far) {
      b.tube(tip, P(i, RING[0] + 0.02, RING[1] + 0.3), 0.22, CABLE, { n: 3 });
      b.tube(tip, P(i, MID[0], MID[1] + 0.2), 0.18, CABLE, { n: 3 });
      // spreader where the mast clears the fascia
      b.box(base[0], base[1] - 1.5, base[2], 2.2, 1.6, 2.2, WALL_DARK);
    }
    b.light(tip[0], tip[1] + 1.2, tip[2], MAST_LIGHT, far ? 6 : 3.5);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(false, ctx);
}

/** rebuilt when the terrain arrives (the concourse sills follow the plaza) */
export function signature(ctx) {
  let h = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = radiusAt(OUTLINE, a);
    h += ctx.heightAt(Math.cos(a) * r, Math.sin(a) * r);
  }
  return String(Math.round(h * 2));
}

export const lod = {
  distance: 1200,
  far: () => construct(true),
};

export const colliders = polyCollider(OUTLINE, FOOT, WALL_TOP);
export const beacon = { x: 0, y: 84, z: 0 };
