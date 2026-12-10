// Body shape overrides: the 12 generic traffic vehicles (parameter schema: docs/contracts/cars.md).
// The research profile hints of the van, box truck, semi and bus are not usable, so those four
// carry hand-made profiles; trailers / cargo boxes / roof pods are parts.
const CLAD = { lower: 'trim', waist: 0.2, archTrim: 0.04 }; // crossover cladding
const pillars = (n) => Array.from({ length: n }, (_, i) => (i + 1) / (n + 1));
export default {
  'compact-sedan': { head: 'slim', grille: 'slot', tail: 'rect', rim: 'multi', exhaust: 1 },
  'midsize-sedan': { head: 'slim', grille: 'big', tail: 'slim', rim: 'twin5', exhaust: 2, planNose: 0.78 },
  'compact-suv': { ...CLAD, head: 'slim', grille: 'big', tail: 'rect', rim: 'five', exhaust: 1 },
  'ev-crossover': { head: 'slim', grille: 'low', tail: 'bar', rim: 'aero', exhaust: 0, planNose: 0.78, noseRound: 1.8, archTrim: 0.035, handles: 'chrome' },
  'fullsize-suv': { head: 'tall', grille: 'big', tail: 'tall', rim: 'six', exhaust: 1, planNose: 0.92, noseRound: 3, capUp: 0.85, tumble: 0.07, ghW: 0.88, ghWR: 0.88, hdr: 0.95, rhdr: 0.95 },
  minivan: { head: 'slim', grille: 'slot', rim: 'multi', exhaust: 1 },
  'pickup-truck': { head: 'tall', grille: 'big', rim: 'six', exhaust: 1, sill: 0.36, frontLip: 0.45, rearLip: 0.48, mirrors: 'trim' },
  'delivery-van': {
    prof: [[0, 0.63], [0.09, 1.15], [1.01, 1.31], [1.72, 2.45], [2.3, 2.73], [5.78, 2.71], [5.82, 1.3], [5.932, 1.25]],
    bPillar: [0.14], glassTo: 0.29, glassH: 0.78, rearGlass: 'none', head: 'tall', grille: 'slot', tail: 'tall', rim: 'steel', exhaust: 0,
    lower: 'trim', waist: 0.16, mirrors: 'trim', doors: 4, planNose: 0.84, tailWrap: 0,
  },
  'box-truck': {
    style: 'box', hullL: 1.95, hullW: 2.04, paint2: 0xe9ebee,
    prof: [[0, 0.83], [0.06, 1.38], [0.12, 1.5], [0.46, 2.24], [0.95, 2.3], [1.72, 2.27], [1.8, 1.1], [1.95, 1.05]],
    bPillar: [0.72], glassTo: 0.8, doors: 2, doorEnd: 1.5, glassH: 0.6, hdr: 0.97, rhdr: 0.97, tumble: 0.03, rearGlass: 'none', head: 'rect', headBox: [0.5, -0.5, 0.92, -0.36], grille: 'slot',
    tail: 'none', rim: 'truck', exhaust: 0, dualRear: true, sill: 0.6, frontLip: 0.5, rearLip: 0.6, mirrors: 'trim', plateY: 0.86,
    parts: [
      { t: 'box', x: [0, 1.22], y: [1.05, 3.35], s: [1.88, 6.76], m: 'paint2', solid: true, skip: 's3' },
      { t: 'box', x: [0, 0.44], y: [0.55, 1.05], s: [1.8, 6.7], m: 'under', solid: true, lod0: true, skip: 's3' },
      { t: 'box', x: [0, 1.15], y: [0.78, 0.94], s: [6.66, 6.76], m: 'trim', solid: true, skip: 's3' },
      { t: 'decal', view: 'rear', rect: [0.9, 0.8, 1.12, 0.92], m: 'tail', lamp: 'tail', lift: 0.02 },
      { t: 'decal', view: 'rear', rect: [0, 1.15, 1.1, 3.2], m: 'grey', lift: 0.02 },
    ],
  },
  'semi-truck': {
    style: 'box', hullL: 5.03, hullW: 2.4, hullH: 3.96, paint2: 0xe9ebee,
    prof: [[0, 1.0], [0.33, 1.81], [2.1, 1.95], [2.75, 2.95], [4.2, 3.96], [4.85, 3.9], [4.93, 1.2], [5.03, 1.15]],
    planNose: 0.8, noseRound: 2.2, capUp: 0.85, bPillar: [0.2], glassTo: 0.36, glassH: 0.7, rearGlass: 'none', doors: 2, doorEnd: 3.25,
    head: 'rect', headBox: [0.55, -0.4, 0.94, -0.2], grille: 'bars', grilleW: 0.42, grilleY0: 1.05, grilleY1: 1.62, tail: 'none', rim: 'truck',
    exhaust: 0, hideRearWheels: true, dualRear: true, sill: 0.5, frontLip: 0.5, rearLip: 0.6, mirrors: 'trim', plateY: 1.21, tumble: 0.06,
    extraAxles: [{ s: 6.45 }, { s: 7.77 }, { s: 18.53 }, { s: 19.77 }],
    parts: [
      { t: 'box', x: [0, 1.2955], y: [1.3, 4.115], s: [5.896, 22.05], m: 'paint2', solid: true, skip: 's3' },
      { t: 'box', x: [0, 0.45], y: [0.6, 1.14], s: [4.9, 7.9], m: 'under', solid: true, lod0: true, skip: 's3' },
      { t: 'box', x: [0, 0.5], y: [0.85, 1.3], s: [17.6, 20.6], m: 'under', solid: true, lod0: true, skip: 's3' },
      { t: 'box', x: [0, 1.25], y: [1.1, 1.3], s: [21.9, 22.05], m: 'trim', solid: true, skip: 's3' },
      { t: 'box', x: [0, 1.1], y: [0.55, 0.66], s: [21.95, 22.05], m: 'trim', skip: 's3' },
      { t: 'cyl', c: [0.98, 0.72, 2.7], axis: 'z', r: 0.3, len: 1.5, n: 8, m: 'chrome', lod0: true },
      { t: 'cyl', c: [1.08, 1.2, 4.98], axis: 'y', r: 0.07, len: 2.6, n: 6, m: 'chrome', capA: null, lod0: true },
      { t: 'decal', view: 'rear', rect: [0.9, 1.14, 1.2, 1.27], m: 'tail', lamp: 'tail', lift: 0.02 },
    ],
  },
  'city-bus': {
    style: 'box', hullH: 3.05, paint2: 0xc9cdd1,
    prof: [[0, 0.45], [0.06, 1.0], [0.12, 1.12], [0.42, 2.9], [1.5, 3.05], [12.25, 3.0], [12.38, 1.15], [12.5, 1.1]],
    bPillar: pillars(9), glassH: 1.15, rearGlass: 'none', doors: 0, ghW: 0.97, ghWR: 0.97, shelf: 0.012, shIn: 0.005, tumble: 0.03, hdr: 0.97,
    lower: 'paint2', waist: 0.82, head: 'none', grille: 'none', tail: 'none', rim: 'truck', exhaust: 0, dualRear: true, mirrors: 'trim',
    plateY: 0.62, frontPlateY: 0.56,
    parts: [
      { t: 'box', x: [0, 0.95], y: [3.02, 3.3], s: [1.6, 5.2], m: 'paint2', topIn: 0.1, topInZ: 0.25, skip: 's3' },
      { t: 'box', x: [0, 0.8], y: [3.02, 3.24], s: [9.6, 11.9], m: 'paint2', topIn: 0.08, topInZ: 0.2, skip: 's3' },
      { t: 'round', view: 'front', c: [0.95, 0.78], r: 0.085, m: 'head', lamp: 'head' },
      { t: 'round', view: 'front', c: [0.74, 0.78], r: 0.07, m: 'head' },
      { t: 'decal', view: 'front', rect: [0, 2.62, 0.95, 2.84], m: 'black', lift: 0.02 },
      { t: 'decal', view: 'front', rect: [0.05, 2.67, 0.7, 2.79], m: 'amber', lift: 0.028 },
      { t: 'decal', view: 'rear', rect: [0.98, 0.95, 1.2, 1.3], m: 'tail', lamp: 'tail', lift: 0.02 },
      { t: 'decal', view: 'rear', rect: [0, 0.6, 0.85, 1.5], m: 'trim', lift: 0.02 },
      { t: 'decal', view: 'right', rect: [0.55, 0.42, 1.5, 1.08], grid: [2, 1], m: 'black', mirror: false, lift: 0.02 },
      { t: 'decal', view: 'right', rect: [6.3, 0.42, 7.6, 1.08], grid: [2, 1], m: 'black', mirror: false, lift: 0.02 },
    ],
  },
  'taxi-prius': {
    head: 'slim', grille: 'low', tail: 'tall', rim: 'aero', exhaust: 0, planNose: 0.74, noseRound: 1.8, pillarC: 0.1, wing: { t: 'lip', h: 0.03, span: 0.8 },
    parts: [{ t: 'box', x: [0, 0.17], y: [1.455, 1.525], s: [1.98, 2.2], m: 'amber', topIn: 0.02, topInZ: 0.03, skip: 's3' }],
  },
};
