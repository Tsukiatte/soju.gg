// Anvil Centre (777 Columbia Street at Eighth Street, New Westminster, 2014): the city's civic and conference
// centre (theatre, museum, conference halls) in a white, sharply faceted four-storey podium with big glazed
// facets, and a glass office tower rising out of its north part, by New Westminster SkyTrain station.
// Massing = the LiDAR outlines it replaces (lm_footprints group 16): podium towers:77:55 (16.9 m, the
// quadrilateral block between Columbia Street, Eighth Street and the lane) and tower :56 (53.1 m, a six-sided
// plan). The podium's faceted look: walls lean out 1.2 m towards Columbia Street at the top, a white fascia
// folds over the glazed facets, and white fins mark the tower's corners.
// World axes, origin = (-3005, 915). Roads: Columbia Street ~13 m off the podium's south-east face, Eighth
// Street ~11.6 m off its north-west face; nothing leaves the LiDAR outline except the 1.2 m lean at roof level.
// Sign (plain block letters): ANVIL CENTRE on the podium's top band facing Columbia Street (bearing 140.6),
// and again facing Eighth Street (bearing 219).
import { Builder, polyCollider } from '../kit.js';
import { addTextOnWall } from '../lettering.js';
import { CIVIC, groundFn, polySpan, faceSill } from './_cca_civic.js';

export const id = 'anvil_centre';

const WHITE = 0xf0f0ec;
const WHITE_2 = 0xdcdcd6;
const GLASS = 0x5b7783;
const GLASS_2 = 0x6f8d9a;
const ROOF = 0x9a978f;

// podium corners (local): W (Eighth / lane), N (Eighth / Columbia), E (Columbia), S (lane)
const PW = [-44.2, 9.8];
const PN = [-18.4, 41.6];
const PE = [45.8, -11.1];
const PS = [18.9, -42.2];
const POD = [PW, PN, PE, PS];
const POD_H = 16.9;
const TOWER = [[-11.9, 34.1], [0.2, 18.8], [18.3, 4.3], [-11, -16.5], [-27.1, -3.1], [-38.7, 11.1]];
const TOWER_H = 53.1;
const LEAN = 1.2; // podium top pushed out on the Columbia face
// unit outward normal of the Columbia face PN -> PE
const CN = [0.634, 0.773];

function construct(ctx, detailed) {
  const b = new Builder();
  const g = groundFn(ctx);
  const s = polySpan(g, POD);
  const y0 = s.mid;
  const foot = s.lo - 3;
  const topPoly = [PW, [PN[0] + CN[0] * LEAN, PN[1] + CN[1] * LEAN], [PE[0] + CN[0] * LEAN, PE[1] + CN[1] * LEAN], PS];

  // ---- podium ---------------------------------------------------------------------------------------------
  b.prism(POD, foot, y0 + POD_H, WHITE, { top: ROOF, topPoly });
  // ---- tower ------------------------------------------------------------------------------------------------
  b.prism(TOWER, y0 + POD_H - 0.4, y0 + TOWER_H, GLASS_2, { top: WHITE_2 });
  b.prism(TOWER.map(([x, z]) => [x * 0.9 - 1.3, z * 0.9 + 1.0]), y0 + TOWER_H - 0.3, y0 + TOWER_H + 2.4, WHITE_2, { top: ROOF }); // plant screen
  if (!detailed) {
    b.bakeAO({ ground: y0, height: 8, base: 0.8 });
    return b.toObject(id + ':far');
  }
  b.windowRing(TOWER, y0 + POD_H + 0.6, y0 + TOWER_H - 0.8, GLASS_2, { style: 'curtain', bay: 2.6, rows: 10, lit: 0.6, seed: 1, minLen: 6 });
  // white fins at the tower corners (35 cm proud) and a white crown band
  for (const [x, z] of TOWER) b.box(x, y0 + POD_H - 0.3, z, 0.9, TOWER_H - POD_H + 0.9, 0.9, WHITE);
  b.strip([...TOWER, TOWER[0]].map(([x, z]) => [x, y0 + TOWER_H - 0.9, z]), -0.35, 0.35, 0, 1.2, WHITE, { faces: 'tlr' });

  // podium glazing: the leaning Columbia face carries big glass facets between white fins; the other faces have
  // two glass bands. Windows go on vertical walls only, so the Columbia face gets its glass as separate tilted
  // quads 6 cm proud of the leaning wall.
  const lean = (p, y) => {
    const t = (y - foot) / (y0 + POD_H - foot);
    return [p[0] + CN[0] * (LEAN * t + 0.06), y, p[1] + CN[1] * (LEAN * t + 0.06)];
  };
  {
    const ya = faceSill(g, PN, PE) + 0.05;
    const yb = y0 + 11.6;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.12) / n;
      const t1 = (i + 0.88) / n;
      const a = [PN[0] + (PE[0] - PN[0]) * t0, PN[1] + (PE[1] - PN[1]) * t0];
      const c = [PN[0] + (PE[0] - PN[0]) * t1, PN[1] + (PE[1] - PN[1]) * t1];
      b.quad(lean(a, ya), lean(c, ya), lean(c, yb), lean(a, yb), GLASS, { out: [CN[0], 0.07, CN[1]], uv: [[0, 0], [4, 0], [4, 3], [0, 3]], win: { style: 'curtain', lit: 0.75 }, emissive: [1.0, 0.82, 0.55] });
    }
  }
  b.windowWall(PE, PS, faceSill(g, PE, PS), Math.max(y0 + 7.4, faceSill(g, PE, PS) + 3.5), GLASS, { style: 'curtain', cols: 14, rows: 2, lit: 0.7, seed: 3 });
  b.windowWall(PS, PW, faceSill(g, PS, PW), Math.max(y0 + 7.4, faceSill(g, PS, PW) + 3.5), GLASS, { style: 'curtain', cols: 18, rows: 2, lit: 0.7, seed: 4 });
  // upper band of the Begbie Street and lane faces (theatre and conference floors), so no blank white wall
  // faces the street above the ground-floor glass
  b.windowWall(PE, PS, Math.max(y0 + 9.0, faceSill(g, PE, PS) + 4.6), y0 + 14.2, GLASS_2, { style: 'curtain', cols: 10, rows: 2, lit: 0.6, seed: 6 });
  b.windowWall(PS, PW, Math.max(y0 + 9.0, faceSill(g, PS, PW) + 4.6), y0 + 14.2, GLASS_2, { style: 'curtain', cols: 13, rows: 2, lit: 0.6, seed: 7 });
  b.windowWall(PW, PN, faceSill(g, PW, PN), y0 + 11.6, GLASS, { style: 'curtain', cols: 12, rows: 3, lit: 0.75, seed: 5 });
  // white folded fascia over the Eighth Street glass (a canted canopy 1.6 m deep)
  {
    const len = Math.hypot(PN[0] - PW[0], PN[1] - PW[1]);
    const nx = -(PN[1] - PW[1]) / len;
    const nz = (PN[0] - PW[0]) / len;
    const y = y0 + 11.8;
    const A = [PW[0], y, PW[1]];
    const B = [PN[0], y, PN[1]];
    const C = [PN[0] + nx * 1.6, y + 0.7, PN[1] + nz * 1.6];
    const D = [PW[0] + nx * 1.6, y + 0.7, PW[1] + nz * 1.6];
    b.quad(A, B, C, D, WHITE, { out: [nx * 0.4, 0.9, nz * 0.4] });
    b.quad(D, C, B, A, WHITE_2, { out: [-nx * 0.4, -0.9, -nz * 0.4] });
  }
  // names on the top band: Columbia Street side (leaning face; letters stand on a vertical white band) and
  // Eighth Street side
  {
    const off = LEAN + 0.25;
    const a = [PN[0] + CN[0] * off, PN[1] + CN[1] * off];
    const c = [PE[0] + CN[0] * off, PE[1] + CN[1] * off];
    b.strip([[a[0], y0 + 12.6, a[1]], [c[0], y0 + 12.6, c[1]]], -0.6, 0.0, 0, 3.6, WHITE, { faces: 'tlr', caps: true });
    addTextOnWall(b, 'ANVIL CENTRE', a, c, { y: y0 + 14.4, height: 2.0, color: 0x2a3238, glow: [0.9, 0.86, 0.75], margin: 14 });
    addTextOnWall(b, 'ANVIL CENTRE', PW, PN, { y: y0 + 14.6, height: 1.6, color: 0x2a3238, glow: [0.9, 0.86, 0.75], margin: 6 });
  }
  // entrance canopy at the Columbia / Eighth corner, lamps and street trees along Columbia
  {
    const cx = PN[0] + (PE[0] - PN[0]) * 0.12 + CN[0] * 2.3;
    const cz = PN[1] + (PE[1] - PN[1]) * 0.12 + CN[1] * 2.3;
    b.box(cx, y0 + 4.4, cz, 12, 0.4, 3.0, WHITE, { rotY: 39.4 * Math.PI / 180, bottom: WHITE_2 });
    b.light(cx, y0 + 4.1, cz, CIVIC.lamp, 4);
  }
  // (no trees or lamps of our own: the Columbia sidewalk starts ~4.3 m off the podium; the street data has them)
  b.bakeAO({ ground: y0, height: 8, base: 0.8 });
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, false) };

export function signature(ctx) {
  const g = groundFn(ctx);
  return [g(0, 0), g(-30, 10), g(30, -10), g(10, -30)].map((h) => Math.round(h * 10)).join(',');
}

export function colliders(ctx) {
  const g = groundFn(ctx);
  const s = polySpan(g, POD);
  return polyCollider(POD, s.lo - 3, s.hi + 5);
}

export const beacon = { x: -10, y: 60, z: 10 };
