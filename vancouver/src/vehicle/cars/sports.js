// Body shape overrides: sports cars (parameter schema: docs/contracts/cars.md).
const FLYLINE = { // rear-engined coupe: round lamps on raised fenders, one arc from roof to tail, light bar
  head: 'round', headR: 0.09, headX: 0.7, noseS: 0.3, grille: 'low', tail: 'bar', tailBox: [0, -0.1, 0.97, -0.035], tailFrame: true, frontW: 0.95, midW: 0.92, rearW: 1,
  planNose: 0.7, planTail: 0.84, noseRound: 1.7, crown: -0.02, hoodArc: 0.03, capUp: 0.3, ghW: 0.78, ghWR: 0.56, tumble: 0.2,
  bPillar: [0.6], pillarC: 0.12, pillarCg: 0.08, tailDrop: 0.06, tailWrap: 0.3,
};
export default {
  'nissan-z-rz34': {
    head: 'rect', headBox: [0.55, -0.1, 0.9, -0.02], grille: 'mouth', tail: 'bar', tailBox: [0, -0.13, 0.94, -0.045], rim: 'twin5',
    rimColor: 0x25262a, exhaust: 2, planNose: 0.74, midW: 0.95, roof: 'black', pillarC: 0.16, bPillar: [0.7], wing: { t: 'duck', h: 0.035, span: 0.7 },
  },
  'toyota-gr-supra-a90': {
    head: 'slim', grille: 'intakes', tail: 'slim', rim: 'twin5', rimColor: 0x2a2b2e, exhaust: 2, frontW: 0.96, midW: 0.92, rearW: 1,
    planNose: 0.7, planTail: 0.82, crown: 0.05, hoodArc: 0.04, ghW: 0.76, ghWR: 0.6, bPillar: [0.7], pillarC: 0.16,
    wing: { t: 'duck', h: 0.075, span: 0.8, chord: 0.2 },
  },
  'porsche-911-carrera-992': {
    ...FLYLINE,
    prof: [[0, 0.36], [0.12, 0.6], [1.3, 0.86], [1.98, 1.27], [2.25, 1.302], [2.7, 1.26], [3.55, 1.03], [4.542, 0.9]],
    headY: 0.56, rim: 'twin5', exhaust: 2,
    parts: [{ t: 'decal', view: 'top', rect: [0, 3.75, 0.32, 4.1], m: 'louvre', lod0: true }],
  },
  'porsche-911-gt3-rs-992': {
    ...FLYLINE,
    prof: [[0, 0.36], [0.12, 0.6], [1.32, 0.87], [2.0, 1.29], [2.27, 1.322], [2.72, 1.28], [3.57, 1.04], [4.572, 0.92]],
    headY: 0.56, rim: 'multi', rimColor: 0xa98f45, exhaust: 'c2', flare: 0.015,
    wing: { t: 'wing', h: 0.29, span: 0.95, chord: 0.32, post: 0.4, swan: true, plates: 0.14, m: 'black', postM: 'black', back: 0, thick: 0.035 },
    parts: [
      { t: 'decal', view: 'top', rect: [0.1, 0.5, 0.36, 0.85], m: 'trim', lod0: true },
      { t: 'decal', view: 'top', rect: [0.62, 0.95, 0.8, 1.25], m: 'trim', lod0: true },
    ],
  },
  'chevrolet-corvette-c8-stingray': {
    head: 'slim', grille: 'intakes', tail: 'slim', rim: 'twin5', exhaust: 4, rearGlass: 'glass', planNose: 0.64, wing: { t: 'lip', h: 0.03, span: 0.9 },
    parts: [{ t: 'decal', view: 'right', pts: [[2.62, 0.42], [3.12, 0.5], [3.05, 0.86], [2.7, 0.8]], m: 'trim', lod0: true }],
  },
  'acura-nsx-na1': {
    head: 'low', grille: 'low', tail: 'bar', tailBox: [0, -0.1, 0.96, -0.03], rim: 'five', exhaust: 2, rearGlass: 'glass', roof: 'black',
    pillars: 'black', planNose: 0.7, noseRound: 1.8, ghWR: 0.66,
    wing: { t: 'wing', h: 0.1, span: 0.98, chord: 0.2, post: 0.94, postM: 'paint', thick: 0.035, back: 0.02 },
    parts: [{ t: 'decal', view: 'right', pts: [[2.45, 0.4], [2.8, 0.42], [2.78, 0.62], [2.5, 0.6]], m: 'trim', lod0: true }],
  },
};
