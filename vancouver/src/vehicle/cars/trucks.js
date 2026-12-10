// Body shape overrides: trucks and SUVs (parameter schema: docs/contracts/cars.md).
export default {
  'jeep-wrangler-rubicon-jl': {
    style: 'box', hullL: 4.56,
    prof: [[0, 0.64], [0.07, 1.14], [1.48, 1.17], [1.9, 1.82], [2.6, 1.868], [4.3, 1.84], [4.44, 1.17], [4.56, 1.13]],
    doors: 4, planNose: 0.8, noseRound: 3, capUp: 0.95, flare: 0.07, archTrim: 0.07, archGap: 0.1, roof: 'trim', pillars: 'trim', mirrors: 'trim',
    head: 'round', headR: 0.09, headX: 0.64, headY: 0.92, grille: 'slots7', tail: 'rect', tailBox: [0.74, -0.3, 0.97, -0.1], rim: 'offroad',
    rimColor: 0x2a2b2e, exhaust: 1, tumble: 0.05, ghW: 0.9, ghWR: 0.9, bPillar: [0.34, 0.68], hdr: 0.97, rhdr: 0.97, sill: 0.45, frontLip: 0.5,
    rearLip: 0.5, plateY: 0.58,
    parts: [
      { t: 'decal', view: 'front', rect: [0, 0.5, 0.8, 0.66], m: 'trim' },
      { t: 'decal', view: 'rear', rect: [0, 0.5, 0.8, 0.66], m: 'trim' },
      { t: 'cyl', c: [0, 1.0, 4.555], axis: 'z', r: 0.4, len: 0.225, n: 12, m: 'tyre', capA: null, capB: 'trim', mirror: false },
    ],
  },
  'ford-f150-raptor': {
    head: 'tall', grille: 'big', tail: 'tall', rim: 'offroad', rimColor: 0x1c1d20, exhaust: 2, flare: 0.035, archTrim: 0.06, archGap: 0.12,
    planNose: 0.9, sill: 0.42, frontLip: 0.55, rearLip: 0.55, mirrors: 'trim', bPillar: [0.5], doors: 4,
    parts: [
      { t: 'decal', view: 'front', rect: [0.04, 1.1, 0.1, 1.13], m: 'amber', lift: 0.02 },
      { t: 'decal', view: 'front', rect: [0.2, 1.1, 0.26, 1.13], m: 'amber', lift: 0.02 },
      { t: 'decal', view: 'front', rect: [0, 0.58, 0.5, 0.66], m: 'grey', lift: 0.02 },
    ],
  },
  'mercedes-amg-g63': {
    style: 'box', hullL: 4.68,
    prof: [[0, 0.65], [0.07, 1.16], [1.46, 1.19], [1.8, 1.9], [2.6, 1.966], [4.42, 1.93], [4.52, 1.19], [4.68, 1.15]],
    doors: 4, planNose: 0.9, flare: 0.04, archTrim: 0.06, archTrimM: 'paint', archGap: 0.085, head: 'round', headR: 0.1, headX: 0.7, headY: 0.93,
    grille: 'bars', grilleW: 0.45, grilleY0: 0.78, grilleY1: 1.08, tail: 'low', rim: 'multi', rimColor: 0x2a2b2e, exhaust: 0, sill: 0.38,
    frontLip: 0.42, rearLip: 0.45, bPillar: [0.34, 0.68], tumble: 0.04,
    parts: [
      { t: 'box', x: [0.68, 0.78], y: [1.15, 1.2], s: [0.2, 0.42], m: 'amber', topInZ: 0.03 },
      { t: 'decal', view: 'right', rect: [1.25, 0.9, 4.1, 0.945], grid: [3, 1], m: 'trim', lod0: true },
      { t: 'cyl', c: [0, 1.08, 4.675], axis: 'z', r: 0.37, len: 0.19, n: 12, m: 'chrome', capA: null, capB: 'paint', mirror: false },
      { t: 'cyl', c: [0.72, 0.33, 2.95], axis: 'z', r: 0.045, len: 0.4, n: 6, m: 'chrome', lod0: true },
    ],
  },
  'lamborghini-urus-s': {
    head: 'slim', grille: 'big', tail: 'bar', tailBox: [0.1, -0.1, 0.96, -0.04], rim: 'multi', rimColor: 0x232427, exhaust: 4, flare: 0.02,
    archTrim: 0.05, archGap: 0.07, planNose: 0.78, noseRound: 1.8, crease: 28, tumble: 0.15, ghW: 0.82, ghWR: 0.7, pillarC: 0.16,
    bPillar: [0.4, 0.74], wing: { t: 'roof', len: 0.2 },
  },
};
