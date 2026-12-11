// The Electra (1957), 970 Burrard St at Nelson: the former BC Electric head office by Thompson
// Berwick Pratt, now condominiums. A 21-storey slab on a lozenge (long hexagon) plan with narrow
// ends, wrapped in a blue-green curtain wall; the ground floor walls carry B.C. Binning's mosaic in
// blue, green, grey and black. The utility kept its lights on all night, so it glowed over downtown.
// Massing from the generic parts it replaces (Overture group 16): tower:towers:28:92 (the slab,
// 80 m) and :95 (the rooftop mechanical floors, 92 m). The low neighbours of the group stay generic.
// Built in the street-grid frame: rotateY(PI/4) -> local +x = north-east (towards Smithe),
// local +z = south-east along Nelson (towards Hornby). Origin = world (-18595, -7911).
import { Builder, polyCollider } from '../kit.js';

export const id = 'the_electra';

const GLASS = 0x3f8a87; // blue-green curtain wall
const FRAME = 0x6fa6a6;
const SPANDREL = 0x2f6f78;
const PENT = 0x41575c;
const ROOF = 0x6c7477;
const BASE = 0x2a3236;
const MOSAIC = [0x2f5d8c, 0x3f8a6a, 0x1d2226, 0x7d8a90, 0x24496e, 0x5b9a7e];
const WARM = [1.0, 0.88, 0.62];

const UC = 0.3; // plan centre across the slab
const HALF_END = 8.3; // half width at the narrow ends
const HALF_MID = 12.3; // half width at the middle bend
const HALF_LEN = 31.5;
const BASE_TOP = 6.5;
const ROOF_Y = 80;
const PENT_TOP = 92;

/** lozenge ring in the grid frame, grown by g metres */
function lozenge(k = 1, g = 0, kl = 1) {
  const e = HALF_END * k + g;
  const m = HALF_MID * k + g;
  const l = HALF_LEN * kl + g;
  return [[UC - e, -l], [UC + e, -l], [UC + m, 0], [UC + e, l], [UC - e, l], [UC - m, 0]];
}
const toWorld = ([u, w]) => [(u + w) * Math.SQRT1_2, (w - u) * Math.SQRT1_2];

function footY(ctx) {
  let m = 0;
  for (const p of lozenge()) {
    const [x, z] = toWorld(p);
    m = Math.min(m, ctx.heightAt(x, z));
  }
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const body = lozenge();
  const base = lozenge(1, -1.6, 1);
  b.save().rotateY(Math.PI / 4);

  // recessed ground floor with the mosaic walls, then the curtain-wall slab
  b.prism(base, foot, BASE_TOP, BASE, { top: false });
  b.prism(body, BASE_TOP, ROOF_Y, GLASS, { top: ROOF, bottom: SPANDREL });
  // slim cornice and the mechanical floors
  b.prism(lozenge(1, 0.3), ROOF_Y - 0.2, ROOF_Y + 1.1, FRAME, { top: ROOF, bottom: true });
  const pent = lozenge(0.42, 0, 0.66);
  b.prism(pent, ROOF_Y + 1.1, PENT_TOP, PENT, { top: ROOF });
  if (detailed) {
    b.windowRing(body, BASE_TOP + 0.6, ROOF_Y - 0.8, FRAME, { style: 'curtain', bay: 2.2, rows: 20, lit: 0.75, minLen: 3, seed: 4 });
    b.windowRing(pent, ROOF_Y + 2, PENT_TOP - 1.5, PENT, { style: 'ribbon', bay: 3, rows: 2, lit: 0.3, minLen: 3, seed: 9 });
    // the mosaic: tiles of colour in a band on each ground-floor wall (0.12 m proud of the wall)
    for (let i = 0; i < base.length; i++) {
      const a = base[i];
      const c = base[(i + 1) % base.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      let nx = (c[1] - a[1]) / len;
      let nz = -(c[0] - a[0]) / len;
      if (((a[0] + c[0]) / 2 - UC) * nx + ((a[1] + c[1]) / 2) * nz < 0) {
        nx = -nx; // make it point outwards
        nz = -nz;
      }
      const tiles = Math.max(2, Math.round(len / 2.2));
      const rot = Math.atan2(-(c[1] - a[1]), c[0] - a[0]);
      for (let k = 0; k < tiles; k++) {
        const f = (k + 0.5) / tiles;
        const x = a[0] + (c[0] - a[0]) * f + nx * 0.12;
        const z = a[1] + (c[1] - a[1]) * f + nz * 0.12;
        b.box(x, 0.6 + (k % 2) * 0.4, z, len / tiles - 0.15, 4.2, 0.1, MOSAIC[(k + i * 2) % MOSAIC.length], { rotY: rot });
      }
    }
    // lobby glow under the overhang
    for (const w of [-20, 0, 20]) b.light(UC - HALF_MID + 1.2, 3, w * 0.9, WARM, 3);
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 8, base: 0.75 });
  b.light(0, PENT_TOP + 0.8, 0, [1.0, 0.15, 0.1], detailed ? 2.2 : 6, { kind: 'blink', period: 2.8 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 600,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(lozenge(1, -1.6).map(toWorld), footY(ctx), BASE_TOP);
}

export const beacon = { x: 0, y: PENT_TOP + 8, z: 0 };
