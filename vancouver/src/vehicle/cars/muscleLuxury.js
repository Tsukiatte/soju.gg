// Body shape overrides: muscle and luxury performance (parameter schema: docs/contracts/cars.md).
export default {
  'ford-mustang-gt-s650': {
    head: 'slim', headBox: [0.5, -0.1, 0.94, -0.03], grille: 'big', tail: 'tribar', tailBox: [0.5, -0.17, 0.95, -0.03], rim: 'five',
    rimColor: 0x2a2b2e, exhaust: 4, planNose: 0.84, noseRound: 2.6, planTail: 0.9, frontW: 0.97, midW: 0.95, rearW: 1, ghW: 0.78, ghWR: 0.62,
    bPillar: [0.66], pillarC: 0.16, hoodArc: 0.035, wing: { t: 'lip', h: 0.035, span: 0.82 },
  },
  'dodge-challenger-srt-hellcat': {
    head: 'quad', headR: 0.078, headX: 0.64, grille: 'bars', grilleW: 0.4, tail: 'bar', tailBox: [0, -0.15, 0.96, -0.05], rim: 'twin5',
    rimColor: 0x232427, exhaust: 2, planNose: 0.9, noseRound: 3.5, planTail: 0.92, tailRound: 3, capUp: 0.75, tumble: 0.13, ghW: 0.8, ghWR: 0.72,
    bPillar: [0.6], pillarC: 0.2, crown: 0.02, wing: { t: 'lip', h: 0.04, span: 0.86, m: 'black' },
    parts: [{ t: 'box', x: [0, 0.3], y: [0.88, 0.975], s: [0.85, 1.45], m: 'paint', topIn: 0.05, topInZ: 0.12, skip: 's3' }],
  },
  'bmw-m3-competition-g80': {
    head: 'slim', grille: 'kidney', tail: 'rect', tailBox: [0.5, -0.15, 0.97, -0.035], tailFrame: true, rim: 'multi', rimColor: 0x2a2b2e, exhaust: 4, roof: 'black', flare: 0.015, planNose: 0.78,
    hoodArc: 0.035, wing: { t: 'lip', h: 0.03, span: 0.7, m: 'black' },
  },
  'tesla-model-3-performance': {
    head: 'slim', headBox: [0.5, -0.1, 0.93, -0.02], grille: 'low', tail: 'slim', rim: 'multi', rimColor: 0x38393d, exhaust: 0, roof: 'glass',
    planNose: 0.74, noseRound: 1.8, crown: 0.045, hoodArc: 0.035, handles: 'chrome', pillarC: 0.08, wing: { t: 'lip', h: 0.025, span: 0.8, m: 'black' },
  },
  'audi-rs6-avant-c8': {
    head: 'slim', grille: 'big', tail: 'bar', tailBox: [0, -0.12, 0.96, -0.05], rim: 'multi', rimColor: 0x2a2b2e, exhaust: 2, flare: 0.022, planNose: 0.8,
    // Avant: long roof that ends late over an upright tailgate, black roof rails
    rhdr: 0.96, pillarC: 0.08, tailFrame: true,
    parts: [{ t: 'box', x: [0.53, 0.575], y: [1.38, 1.472], s: [2.45, 4.05], m: 'trim', topInZ: 0.04 }],
  },
  'nissan-gt-r-r35': {
    head: 'tall', grille: 'big', tail: 'round2', rim: 'multi', rimColor: 0x26272a, exhaust: 4, planNose: 0.8, planTail: 0.9, tailRound: 3,
    ghW: 0.8, ghWR: 0.7, bPillar: [0.62], pillarC: 0.18, pillars: 'black',
    wing: { t: 'wing', h: 0.13, span: 0.86, chord: 0.22, post: 0.62, postM: 'paint', thick: 0.035 },
  },
};
