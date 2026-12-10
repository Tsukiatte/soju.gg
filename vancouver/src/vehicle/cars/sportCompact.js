// Body shape overrides: sport compacts (parameter schema: docs/contracts/cars.md).
export default {
  'honda-civic-type-r-ek9': {
    // EK hatch: low wedge nose, upright glass hatch, tall corner tail lamps, blacked B pillar, black lower bumpers
    head: 'rect', headBox: [0.42, -0.12, 0.95, -0.025], grille: 'slot', tail: 'rect', tailBox: [0.6, -0.24, 0.985, -0.015], tailWrap: 0.16,
    rim: 'six', rimColor: 0xeeeeea, exhaust: 1,
    planNose: 0.84, planTail: 0.92, tumble: 0.17, ghWR: 0.76, bPillar: [0.5], bPillarW: 0.09, doors: 2, pillarC: 0.08, ao: 0.46, wing: { t: 'roof', len: 0.13 },
    parts: [
      { t: 'decal', view: 'right', rect: [2.64, 0.93, 2.78, 1.3], m: 'black', lift: 0.02, maxDepth: 0.3, lod0: true },
    ],
  },
  'subaru-wrx-sti-va': {
    head: 'slim', grille: 'slot', tail: 'slim', rim: 'multi', rimColor: 0xb8923a, exhaust: 4, flare: 0.012,
    wing: { t: 'wing', h: 0.3, span: 0.82, chord: 0.24, post: 0.56, plates: 0.1, postM: 'paint' },
    parts: [{ t: 'box', x: [0, 0.2], y: [0.84, 0.935], s: [0.78, 1.16], m: 'paint', topInZ: 0.05, topIn: 0.02, skip: 's3' }],
  },
  'honda-s2000-ap1': {
    head: 'slim', headBox: [0.48, -0.11, 0.93, -0.02], grille: 'mouth', tail: 'rect', tailBox: [0.45, -0.15, 0.95, -0.04], rim: 'five',
    exhaust: 2, planNose: 0.72, planTail: 0.84, midW: 0.95, pillarC: 0.34, crown: 0.03,
  },
  'honda-civic-type-r-fl5': {
    head: 'slim', grille: 'big', tail: 'slim', rim: 'multi', rimColor: 0x1b1c1f, exhaust: 'c3', flare: 0.015, planNose: 0.8, pillarC: 0.16,
    wing: { t: 'wing', h: 0.2, span: 0.84, chord: 0.2, post: 0.62, m: 'black', postM: 'black', back: 0.02 },
    // FL5 signatures: black B pillar, black splitter, side skirts and diffuser under a long liftback
    parts: [
      { t: 'decal', view: 'top', rect: [0.1, 0.55, 0.3, 0.8], m: 'trim', lod0: true },
      { t: 'decal', view: 'right', rect: [2.64, 0.95, 2.76, 1.36], m: 'black', lift: 0.02, maxDepth: 0.3, lod0: true },
      { t: 'box', x: [0, 0.66], y: [0.13, 0.16], s: [0.035, 0.45], m: 'trim' },
      { t: 'box', x: [0.86, 0.935], y: [0.12, 0.2], s: [1.33, 3.27], m: 'trim' },
      { t: 'box', x: [0, 0.62], y: [0.17, 0.235], s: [4.3, 4.57], m: 'trim' },
    ],
  },
  'mitsubishi-lancer-evo-ix-mr': {
    head: 'rect', headBox: [0.45, -0.13, 0.94, -0.02], grille: 'big', tail: 'rect', rim: 'multi', rimColor: 0x7d838a, exhaust: 1,
    planNose: 0.84, planTail: 0.9, tumble: 0.12, flare: 0.012,
    wing: { t: 'wing', h: 0.27, span: 0.8, chord: 0.22, post: 0.55, plates: 0.1, postM: 'paint' },
    parts: [{ t: 'decal', view: 'top', rect: [0, 0.6, 0.16, 0.85], m: 'trim', lod0: true }],
  },
};
