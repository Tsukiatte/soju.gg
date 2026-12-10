// Rogers Arena (1995): the Canucks' arena between the Georgia and Dunsmuir viaducts. A rounded
// box: glazed concourse at the bottom, a tall band of pale metal panels with screens at the
// corners, a shallow grey domed roof; a podium of plazas and ramps fills the rest of the site.
//
// Measured from work/landmark_ref/rogers_arena.{png,json} (local metres, +x east, +z south): BOWL is
// the Overture building part of the arena (LiDAR p50 33 m, sections: walls about 27 m, roof peak
// 38-40 m over the centre); PODIUM is the rest of the removed Overture outline (its west end is
// the separate residential tower, which is not ours). Walls and roof are built radially from the
// smoothed BOWL radius, so the collider uses the same ring.
import { Builder, polyCollider } from '../kit.js';

export const id = 'rogers_arena';

const PANEL = 0xc9cdd0;
const PANEL_DARK = 0x8e969c;
const GLASS = 0x3f5866;
const ROOF = 0x8c9196;
const ROOF_LIGHT = 0xa3a8ac;
const PODIUM = 0xa9aaa6;
const PODIUM_TOP = 0x8f908d;
const SCREEN = 0x2a4766;
const SCREEN_GLOW = [0.35, 0.6, 1.0];
const BAND_GLOW = [0.15, 0.35, 0.9];
const LAMP = [1.0, 0.9, 0.7];

const FOOT = -8; // the site falls towards Pacific Blvd; walls run below the terrain
const CX = 7; // centre of the bowl (the BOWL polygon is not centred on the landmark point)
const CZ = 0;
const SEG = 48;
const PODIUM_Y = 4.5;
const GLASS_TOP = 9;
const WALL_TOP = 27;
const PARAPET = 28.2;
// roof profile: [fraction of the wall radius, height]
const ROOF_RINGS = [[0.985, 28.6], [0.82, 33], [0.55, 37], [0.25, 39.2]];
const PEAK = 39.8;

const BOWL = [[-22.3, -50.8], [-26.8, -49.5], [-32.7, -47.4], [-38.0, -44.3], [-44.0, -39.8], [-49.1, -34.2], [-52.5, -27.7],
  [-49.4, -13.8], [-50.7, -5.8], [-51.8, 13.3], [-51.6, 22.2], [-50.2, 27.1], [-46.5, 31.6], [-40.6, 36.5], [-32.2, 40.4],
  [-20.0, 43.6], [18.7, 50.4], [25.8, 50.9], [33.1, 50.1], [39.4, 48.7], [43.3, 47.2], [51.4, 43.0], [55.6, 40.2], [59.1, 36.4],
  [62.1, 30.8], [64.0, 25.6], [60.2, 14.3], [61.5, 5.7], [61.8, -5.5], [67.5, -13.9], [63.9, -20.3], [60.4, -26.6],
  [55.4, -30.9], [47.5, -36.6], [39.0, -39.9]];
const PODIUM_POLY = [[-42.1, -42.8], [-12.5, -65.8], [-9.2, -67.1], [1.9, -71.3], [3.5, -59.1], [16.6, -56.9], [20.8, -56.2],
  [42.1, -40.6], [47.5, -36.6], [55.4, -30.9], [60.4, -26.6], [63.9, -20.3], [66.1, -13.9], [74.2, -13.7], [72.9, 55.1],
  [29.2, 54.8], [23.9, 54.7], [-27.8, 45.0], [-37.5, 42.2], [-44.1, 39.0], [-50.2, 27.1], [-51.8, 13.3], [-50.7, -5.8],
  [-52.5, -27.7], [-49.1, -34.2]];

function radiusAt(poly, cx, cz, a) {
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const px = poly[i][0] - cx;
    const pz = poly[i][1] - cz;
    const q = poly[(i + 1) % poly.length];
    const ex = q[0] - cx - px;
    const ez = q[1] - cz - pz;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (px * ez - pz * ex) / den;
    const u = (px * dz - pz * dx) / den;
    if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t);
  }
  return best;
}

/** the wall ring: BOWL radius, smoothed over neighbours (drops the small service notches) */
function wallRadii(n) {
  const raw = [];
  for (let i = 0; i < n; i++) raw.push(radiusAt(BOWL, CX, CZ, (i / n) * Math.PI * 2));
  const s1 = raw.map((r, i) => 0.5 * r + 0.25 * (raw[(i + n - 1) % n] + raw[(i + 1) % n]));
  return s1.map((r, i) => Math.max(r, raw[i] - 1.5));
}

function geometry(n) {
  const R = wallRadii(n);
  const P = (i, k, y) => {
    const a = ((i % n) / n) * Math.PI * 2;
    const r = R[i % n] * k;
    return [CX + Math.cos(a) * r, y, CZ + Math.sin(a) * r];
  };
  const ring = (k) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = P(i, k, 0);
      out.push([p[0], p[2]]);
    }
    return out;
  };
  return { R, P, ring };
}

function construct(far) {
  const b = new Builder();
  const n = far ? 24 : SEG;
  const { P, ring } = geometry(n);
  const wall = ring(1);

  // podium (plazas, ramps and loading docks around the bowl)
  b.prism(PODIUM_POLY, FOOT, PODIUM_Y, PODIUM, { top: PODIUM_TOP });
  if (!far) b.windowRing(PODIUM_POLY, 0.3, PODIUM_Y - 0.6, PODIUM, { style: 'curtain', bay: 4, rows: 1, lit: 0.5, minLen: 6, seed: 3 });
  // bowl: glazed concourse, panel band, a darker crown band under the roof edge
  b.prism(wall, FOOT, GLASS_TOP, GLASS, { top: false });
  b.prism(ring(1.012), GLASS_TOP, WALL_TOP - 3, PANEL, { top: false, bottom: PANEL_DARK });
  b.prism(ring(1.02), WALL_TOP - 3, PARAPET, PANEL_DARK, { top: ROOF_LIGHT, bottom: PANEL_DARK });
  if (!far) {
    b.windowRing(wall, PODIUM_Y + 0.4, GLASS_TOP - 0.3, GLASS, { style: 'curtain', bay: 3.5, rows: 1, lit: 0.8, minLen: 3 });
    b.windowRing(ring(1.012), 12, 21, PANEL, { style: 'ribbon', bay: 9, rows: 2, lit: 0.35, minLen: 4, seed: 7 });
  }
  b.bakeAO({ ground: PODIUM_Y, height: 8, base: 0.75 });

  // shallow domed roof
  b.ao = false;
  const rings = [[1.02, PARAPET], ...ROOF_RINGS];
  for (let r = 0; r < rings.length - 1; r++) {
    const [k0, y0] = rings[r];
    const [k1, y1] = rings[r + 1];
    for (let i = 0; i < n; i++) b.quad(P(i, k0, y0), P(i + 1, k0, y0), P(i + 1, k1, y1), P(i, k1, y1), r % 2 ? ROOF : ROOF_LIGHT, { out: [0, 1, 0] });
  }
  const last = rings[rings.length - 1];
  for (let i = 0; i < n; i++) b.tri(P(i, last[0], last[1]), P(i + 1, last[0], last[1]), [CX, PEAK, CZ], ROOF, { out: [0, 1, 0] });

  // glowing crown band (LED strip at the roof edge)
  const crown = ring(1.026);
  for (let i = 0; i < n; i++) {
    const p = crown[i];
    const q = crown[(i + 1) % n];
    const am = ((i + 0.5) / n) * Math.PI * 2;
    b.quad([p[0], WALL_TOP - 1.6, p[1]], [q[0], WALL_TOP - 1.6, q[1]], [q[0], WALL_TOP - 0.8, q[1]], [p[0], WALL_TOP - 0.8, p[1]],
      PANEL_DARK, { out: [Math.cos(am), 0, Math.sin(am)], emissive: BAND_GLOW });
  }

  if (!far) {
    // big video screens on the four corners facing the streets
    for (const deg of [215, 140, 35, 320]) {
      const a = (deg * Math.PI) / 180;
      const i = Math.round((a / (Math.PI * 2)) * n);
      const p = P(i, 1.04, 0);
      b.save().translate(p[0], 0, p[2]).rotateY(-a + Math.PI / 2);
      b.box(0, 13, 0, 16, 9, 0.6, SCREEN, { emissive: SCREEN_GLOW, bottom: true });
      b.restore();
    }
    // glass entrance atria at the Griffiths Way (north-west) and Pacific Blvd (south-east) gates
    for (const deg of [248, 68]) {
      const a = (deg * Math.PI) / 180;
      const i = Math.round((a / (Math.PI * 2)) * n);
      const p = P(i, 1.0, 0);
      b.save().translate(p[0], 0, p[2]).rotateY(Math.PI / 2 - a);
      b.box(0, PODIUM_Y - 0.2, 2, 30, 15, 9, GLASS, { top: PANEL_DARK });
      b.windowWall([-15, 6.5], [15, 6.5], PODIUM_Y, PODIUM_Y + 14.8, PANEL, { style: 'curtain', cols: 10, rows: 4, lit: 0.9 });
      b.restore();
    }
    // rooftop plant and the scoreboard rigging hatch
    b.box(CX + 18, 34, CZ - 6, 8, 2.4, 5, PANEL_DARK);
    b.box(CX - 20, 33.5, CZ + 8, 6, 2.2, 8, PANEL_DARK);
    // plaza lamp standards along the podium edge
    for (const [x, z] of [[-30, -56], [10, -64], [40, -45], [70, 0], [70, 40], [30, 52], [-20, 44]]) {
      b.cylinder(x, PODIUM_Y, z, 0.15, 0.1, 6, PANEL_DARK, { n: 4 });
      b.light(x, PODIUM_Y + 6.2, z, LAMP, 2.2);
    }
  }
  // roof edge beacons so the arena reads at night from the viaducts
  for (let i = 0; i < n; i += far ? 3 : 4) {
    const p = P(i, 1.02, PARAPET + 0.5);
    b.light(p[0], p[1], p[2], SCREEN_GLOW, far ? 6 : 3);
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build() {
  return construct(false);
}

export const lod = {
  distance: 1000,
  far: () => construct(true),
};

export const colliders = [...polyCollider(PODIUM_POLY, FOOT, PODIUM_Y)];
export const beacon = { x: CX, y: 50, z: CZ };
