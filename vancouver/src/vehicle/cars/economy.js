// Body shape overrides: economy tier (parameter schema: docs/contracts/cars.md).
export default {
  'suzuki-carry-kei-truck': {
    archGap: 0.05, bedDepth: 0.3, bPillar: [], doors: 2, doorEnd: 1.24, rim: 'steel', rimColor: 0xc9ccd0,
    head: 'rect', headBox: [0.5, -0.17, 0.93, -0.03], grille: 'slot', mirrors: 'trim', exhaust: 1, tail: 'low',
    planNose: 0.93, noseRound: 4, tumble: 0.06, ghW: 0.9, ghWR: 0.9, hdr: 0.95, headWrap: 0, tailWrap: 0, sill: 0.3, rearLip: 0.42,
  },
  'toyota-corolla-le': {
    head: 'slim', grille: 'big', tail: 'slim', tailBox: [0.3, -0.12, 0.975, -0.03], tailFrame: true, rim: 'multi', exhaust: 1, planNose: 0.78, pillarC: 0.12,
  },
  'mini-cooper-f56': {
    head: 'round', headR: 0.105, headX: 0.64, grille: 'mouth', tail: 'tall', tailBox: [0.62, -0.3, 0.95, -0.04],
    roof: 'white', pillars: 'black', mirrors: 'white', rim: 'twin5', exhaust: 'c2', planNose: 0.82, planTail: 0.93, tumble: 0.09,
    ghW: 0.86, ghWR: 0.86, hdr: 0.95, rhdr: 0.95, bPillar: [0.5], doors: 2, archTrim: 0.035, roofCrown: 0.04, tailWrap: 0,
  },
  'vw-golf-gti-mk8': {
    head: 'slim', grille: 'low', tail: 'rect', tailBox: [0.5, -0.15, 0.96, -0.04], rim: 'twin5', exhaust: 2, pillarC: 0.22, planNose: 0.8,
    parts: [{ t: 'decal', view: 'front', rect: [0, 0.585, 0.38, 0.6], m: 0xc0181c, lift: 0.016 }],
  },
  'mazda-mx5-nd': {
    head: 'slim', headBox: [0.55, -0.09, 0.9, -0.03], grille: 'mouth', tail: 'round2', rim: 'multi', rimColor: 0x2a2b2e, exhaust: 2,
    frontW: 1, midW: 0.94, rearW: 1, planNose: 0.7, planTail: 0.8, crown: 0.045, hoodArc: 0.035, tumble: 0.14, pillarC: 0.34,
  },
};
