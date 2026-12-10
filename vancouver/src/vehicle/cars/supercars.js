// Body shape overrides: supercars and the hypercar (parameter schema: docs/contracts/cars.md).
/** A band of decal quads following a polyline drawn in the side view ([s, y] points, width w). */
function sideStrip(pts, w, m) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (-(b[1] - a[1]) / l) * (w / 2);
    const ny = ((b[0] - a[0]) / l) * (w / 2);
    out.push({ t: 'decal', view: 'right', pts: [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], m, lod0: true, lift: 0.016, maxDepth: 0.7 });
  }
  return out;
}
const SIDE_INTAKE = (s) => ({ t: 'decal', view: 'right', pts: [[s, 0.42], [s + 0.45, 0.47], [s + 0.36, 0.78], [s + 0.1, 0.73]], m: 'trim', lod0: true });
export default {
  'lamborghini-huracan-evo': {
    head: 'slim', headBox: [0.5, -0.07, 0.93, -0.015], grille: 'intakes', tail: 'slim', tailBox: [0.4, -0.08, 0.96, -0.03], rim: 'twin5',
    rimColor: 0x26272a, exhaust: 'c2', exhaustY: 0.55, planNose: 0.6, crease: 26, wing: { t: 'duck', h: 0.04, span: 0.84 },
    parts: [SIDE_INTAKE(2.75)],
  },
  'mclaren-720s': {
    head: 'tall', grille: 'low', tail: 'slim', tailBox: [0.3, -0.06, 0.96, -0.03], rim: 'multi', rimColor: 0x2a2b2e, exhaust: 'c2', exhaustY: 0.6,
    rearGlass: 'glass', roof: 'glass', pillars: 'black', planNose: 0.62, noseRound: 1.5, ghW: 0.72, ghWR: 0.5, tumble: 0.22,
    wing: { t: 'lip', h: 0.04, span: 0.92, chord: 0.2, m: 'black' },
    parts: [{ t: 'decal', view: 'front', rect: [0.45, 0.25, 0.9, 0.47], m: 'black', lift: 0.009 }],
  },
  'ferrari-f8-tributo': {
    head: 'slim', headBox: [0.55, -0.09, 0.93, -0.015], grille: 'intakes', tail: 'round2', rim: 'five', rimColor: 0x8d9197, exhaust: 2,
    rearGlass: 'louvre', planNose: 0.62, noseRound: 1.5, wing: { t: 'duck', h: 0.05, span: 0.9, chord: 0.2 },
    parts: [{ t: 'decal', view: 'top', rect: [0, 0.35, 0.3, 0.75], m: 'trim', lod0: true }, SIDE_INTAKE(2.8)],
  },
  'bugatti-chiron': {
    head: 'slim', headBox: [0.45, -0.075, 0.93, -0.02], grille: 'bars', grilleW: 0.17, grilleY0: 0.2, grilleY1: 0.52, tail: 'bar',
    tailBox: [0, -0.07, 0.96, -0.03], rim: 'multi', exhaust: 'c2', rearGlass: 'louvre', planNose: 0.72, noseRound: 2, planTail: 0.88, tailRound: 2.5,
    ghW: 0.74, ghWR: 0.6,
    parts: [
      { t: 'decal', view: 'front', rect: [0.3, 0.2, 0.85, 0.4], m: 'trim' },
      ...sideStrip([[2.3, 1.1], [2.78, 0.98], [3.0, 0.7], [2.86, 0.42], [2.45, 0.3]], 0.075, 0x10131c),
    ],
  },
};
