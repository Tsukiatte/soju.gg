// Richmond Centre (Richmond): the big enclosed mall between No. 3 Road and Minoru Boulevard, across No. 3 Road
// from Richmond-Brighouse station. Model in world axes (no `yaw`).
// Like park_royal this DRESSES the generic LiDAR buildings instead of replacing them: the mall outline
// (major:6_18:0:88, h 6 m, 64,400 m2) has parkade aisles running under it (cls 6 road edges inside the outline,
// y 1.3 - 1.8), so a hand-made solid would stand on them. Added: a glazed galleria entrance hall on the
// No. 3 Road front rising 7 m over the mall roof with RICHMOND CENTRE in raised letters on its sign band,
// entrance vestibules with canopies on the Park Road (west) and south fronts, the name and anchor words in
// plain block letters on the walls (generic words only: DEPARTMENT STORE, FOOD COURT), blue P signs at the
// parkade entries, rooftop plant and skylight ridges over the concourse, and a double-sided RICHMOND CENTRE
// pylon beside No. 3 Road. The CF prefix of the real name is a brand and is left out.
//
// Walls (world metres, outer rings from tools/lm_footprints.mjs): mall major:6_18:0:88 (h 6 m), anchor block
// major:6_18:0:89 (h 16.6 m). Letters stand 0.3 m proud of the ring lines.
import { Builder, boxCollider } from '../kit.js';
import { addText, addTextOnWall, wallFrame } from '../lettering.js';
import { MALL_SIGN, entrance, pSign, pylon, roofUnits, genericRoof, groundSpan } from './_mlb_mall.js';

export const id = 'richmond_centre';

const OX = -19540;
const OZ = 4750;
const L = (x, z) => [+(x - OX).toFixed(2), +(z - OZ).toFixed(2)];
const DEG = Math.PI / 180;

const C = { ...MALL_SIGN, band: 0x1d2a3a, glow: [1.0, 0.92, 0.75] };
const WALL_LETTER = 0x1d2a3a;
const FRAME = 0xd9dde0;
const GLASS = 0x7fb2c4;
const SKY = 0x8fbccc;

const RING = [[-19585.1, 4997.7], [-19499, 4997.9], [-19498.2, 4956.1], [-19498.1, 4888], [-19502.7, 4883.2], [-19508.3, 4883],
  [-19508.1, 4829], [-19500.6, 4829.1], [-19498, 4826.4], [-19497.7, 4740.8], [-19502.2, 4736.1], [-19501.8, 4700.4], [-19449.5, 4699.7],
  [-19450.4, 4637.9], [-19506.6, 4637.3], [-19505.1, 4522.9], [-19514.8, 4522.8], [-19525.8, 4510.5], [-19615.2, 4509.8],
  [-19615.9, 4594.5], [-19623.4, 4594.4], [-19623.9, 4637.8], [-19623.7, 4734], [-19626, 4734], [-19625.9, 4761.6], [-19628.9, 4765],
  [-19629.1, 4800.5], [-19634.6, 4806.2], [-19634.6, 4847.7], [-19642.9, 4855.8], [-19643.5, 4981.3], [-19585, 4982.2]].map(([x, z]) => L(x, z));
const RING89 = [[-19540.8, 4718.8], [-19562.4, 4718.7], [-19562.4, 4715.9], [-19574.6, 4715.9], [-19574.6, 4712.9], [-19588.4, 4712.8],
  [-19588.4, 4709.9], [-19615.7, 4709.7], [-19615.9, 4708.3], [-19622.3, 4708.6], [-19623.7, 4734], [-19623.2, 4774.8], [-19584.1, 4774.8],
  [-19583.9, 4754.9], [-19575.4, 4746.6], [-19565.6, 4746.8], [-19565.8, 4759.9], [-19540.9, 4760]].map(([x, z]) => L(x, z));

// walls, ends seen from outside with a on the left
const E_FRONT = [L(-19449.5, 4699.7), L(-19450.4, 4637.9)]; // No. 3 Road front (faces east)
const E_NORTH = [L(-19506.6, 4637.3), L(-19505.1, 4522.9)]; // parkade entries (faces east)
const W_FACE = [L(-19642.9, 4855.8), L(-19643.5, 4981.3)]; // Park Road (faces west)
const S_FACE = [L(-19585.1, 4997.7), L(-19499, 4997.9)]; // south front (faces south)
const N_FACE = [L(-19525.8, 4510.5), L(-19615.2, 4509.8)]; // north front (faces north)
const A89_E = [L(-19540.9, 4760), L(-19540.8, 4718.8)]; // anchor block, east wall over the mall roof

// pylon beside No. 3 Road (kerb 8.6 m, tools/htp_mlb_clear.mjs), north of the galleria
const PYLON = L(-19440, 4625);

// galleria hall on the No. 3 Road front: GW wide along the wall, GD deep into the mall, front 0.4 m proud
const GW = 24;
const GD = 20;

function galleria(b, ctx, roof, far) {
  const f = wallFrame(...E_FRONT);
  const [lo, hi] = groundSpan(ctx, ...E_FRONT, f.nx, f.nz, 3);
  const top = roof + 7;
  const bandH = 4.2;
  b.save().translate(f.x + f.nx * 0.4, 0, f.z + f.nz * 0.4).yaw(f.facing * DEG);
  // hall body (local -z = out), its back half inside the generic mall
  b.box(0, lo - 1, GD / 2, GW, top - (lo - 1), GD, FRAME);
  // gable glass roof, its base 0.4 m inside the hall roof
  b.ao = false;
  b.box(0, top - 0.4, GD / 2, GW - 2, 3.2, GD - 2, SKY, { taper: [0.15, 1], emissive: [0.8, 0.74, 0.58] });
  b.ao = true;
  if (!far) {
    // curtain glass front up to the sign band, mullion fins, sign band with the name
    b.windowWall([GW / 2 - 0.6, 0], [-(GW / 2 - 0.6), 0], hi + 0.05, top - bandH - 0.3, GLASS, {
      style: 'curtain', cols: 8, rows: 4, lit: 0.95, night: C.glow });
    for (let i = 0; i <= 4; i++) {
      const x = -GW / 2 + 0.6 + ((GW - 1.2) * i) / 4;
      b.box(x, lo - 0.5, -0.25, 0.35, top - bandH - (lo - 0.5), 0.7, FRAME);
    }
    b.box(0, top - bandH, -0.2, GW - 0.6, bandH - 0.2, 0.6, C.band);
    addText(b, 'RICHMOND\nCENTRE', { x: 0, y: top - bandH / 2 - 0.1, z: -0.5, facing: 0, height: 1.45, depth: 0.12,
      maxWidth: GW - 3, color: 0xffffff, glow: true });
    b.light(0, top - bandH - 1.2, -2.5, C.glow, 7);
  }
  b.restore();
  return { cx: f.x + f.nx * (0.4 - 0.75), cz: f.z + f.nz * (0.4 - 0.75), facing: f.facing, lo, top };
}

function construct(ctx, far) {
  const b = new Builder();
  const roof = genericRoof(ctx, RING, 6);
  const roof89 = genericRoof(ctx, RING89, 16.6);
  const o = { colors: C, far };
  galleria(b, ctx, roof, far);
  entrance(b, ctx, ...E_FRONT, { ...o, along: 0, w: 14, vw: 9, vd: 1.2, out: 1.8, clear: 4.6 });
  entrance(b, ctx, ...W_FACE, { ...o, along: 0, w: 16, vw: 10, vd: 1.2, out: 2.2, clear: 4.6, text: 'RICHMOND CENTRE', cap: 0.8, bandH: 1.2 });
  entrance(b, ctx, ...S_FACE, { ...o, along: 0, w: 16, vw: 10, vd: 1.4, out: 3, clear: 4.6, text: 'RICHMOND CENTRE', cap: 0.8, bandH: 1.2 });
  if (!far) {
    const lit = [0.95, 0.93, 0.85];
    const yWall = (a, c) => Math.min(groundSpan(ctx, a, c)[1] + 3.9, roof - 1.1);
    addTextOnWall(b, 'RICHMOND CENTRE', ...N_FACE, { y: yWall(...N_FACE), height: 1.5, depth: 0.12, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 6 });
    addTextOnWall(b, 'FOOD COURT', ...W_FACE, { y: yWall(...W_FACE), height: 1.1, proud: 0.3, along: -40, color: WALL_LETTER, glow: lit, margin: 20 });
    addTextOnWall(b, 'DEPARTMENT STORE', ...S_FACE, { y: yWall(...S_FACE), height: 1.1, proud: 0.3, along: 28, color: WALL_LETTER, glow: lit, margin: 4 });
    addTextOnWall(b, 'DEPARTMENT STORE', ...A89_E, { y: roof89 - 2.6, height: 1.6, depth: 0.12, proud: 0.3, color: WALL_LETTER, glow: lit, margin: 2 });
    pSign(b, ctx, ...E_NORTH, -14, 4.2, C);
    pSign(b, ctx, ...E_NORTH, 40, 4.2, C);
    pSign(b, ctx, ...W_FACE, 45, 4.2, C);
  }
  // pylon: front faces north (read by southbound drivers on No. 3 Road), back faces south
  pylon(b, ctx, PYLON[0], PYLON[1], 0, 'RICHMOND\nCENTRE', { colors: C, far, w: 6, h: 12, cap: 0.85, panelH: 3.4 });
  roofUnits(b, RING, roof, [[-40, -150, 10, 8], [-60, -80, 9, 9], [-30, 120, 12, 7], [-70, 200, 10, 8], [10, 190, 8, 8],
    [10, -200, 9, 7]], MALL_SIGN.plant, 0.35);
  roofUnits(b, RING89, roof89, [[-55, -10, 8, 6], [-20, -20, 6, 6]]);
  if (!far) {
    b.ao = false;
    // skylight ridges over the concourse, their base 0.35 m inside the roof (parkade aisles run under it: stay 5 m over them)
    for (const [z0, z1] of [[-215, -60], [55, 215]]) {
      b.box(-35, roof - 0.35, (z0 + z1) / 2, 5, 1.9, z1 - z0, SKY, { taper: [0.35, 1], emissive: [0.85, 0.78, 0.6] });
    }
    b.ao = true;
  }
  b.bakeAO({ ground: 0, height: 5, base: 0.8 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 800, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const out = [];
  const tmp = new Builder();
  const g = galleria(tmp, ctx, genericRoof(ctx, RING, 6), true);
  // the galleria front stands 0.4 m out, the east vestibule 1.2 m: one box covers both
  const f = wallFrame(...E_FRONT);
  out.push(...boxCollider(f.x + f.nx * 0.6, f.z + f.nz * 0.6, 1.2, GW, g.lo - 1, g.lo + 4));
  for (const [cx, cz, w, d, r] of [
    entrance(tmp, ctx, ...W_FACE, { far: true, along: 0, w: 16, vw: 10, vd: 1.2, out: 2.2, clear: 4.6 }),
    entrance(tmp, ctx, ...S_FACE, { far: true, along: 0, w: 16, vw: 10, vd: 1.4, out: 3, clear: 4.6 }),
  ]) {
    const y = ctx.heightAt(cx, cz);
    out.push(...boxCollider(cx, cz, w, d, y - 1, y + 3.5, -r));
  }
  const y = ctx.heightAt(PYLON[0], PYLON[1]);
  out.push(...boxCollider(PYLON[0], PYLON[1], 6.8, 1.5, y - 1, y + 12));
  return out;
}

export function signature(ctx) {
  return String(Math.round(genericRoof(ctx, RING, 6) * 2));
}

export const beacon = { x: 0, y: 24, z: -40 };
