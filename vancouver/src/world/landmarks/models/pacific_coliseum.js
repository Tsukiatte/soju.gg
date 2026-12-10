// Pacific Coliseum (1968), Hastings Park / PNE grounds: the round white arena. About 1,900 triangles
// near, ~350 far.
// A 114 m drum (the round part of the generic building it replaces, cleared via the data "clear"
// circle; LiDAR 28.4 m): a recessed glass concourse at street level, a dark upper wall wrapped in a ring
// of white precast fins, a white fascia ring and the shallow roof. The low block on the north and west
// sides is the rest of the same generic footprint.
// Frame: world axes (+x east, +z south), origin = the centre of the drum.
import { Builder, polyCollider, circleCollider } from '../kit.js';

export const id = 'pacific_coliseum';

const R = 57.2; // drum radius (outer face of the fins about R + 0.7)
const N = 48; // fins and drum facets
const FIN = 0xebe8e0;
const WALL = 0x59616a;
const GLASS = 0x3c4955;
const ROOF_C = 0xcfcdc6;
const ANNEX_C = 0xb3ada2;
const WARM = [1.0, 0.82, 0.55];
const GLASS_GLOW = [0.4, 0.32, 0.2]; // the concourse glass at night (dimmer than a lamp)
const BASE_TOP = 6.5; // top of the glass concourse
const FIN_Y0 = 4.0;
const FIN_Y1 = 27.0;
const FASCIA = [26.2, 28.4];
const ANNEX_H = 9;
const ANNEX = [
  [[-55.1, -69.9], [54.3, -69.9], [54.3, -50.8], [-55.1, -50.8]], // north block
  [[-61.6, -54.8], [-55.1, -54.8], [-55.1, 11.0], [-61.6, 11.0]], // west block
];

function footY(ctx) {
  let m = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    m = Math.min(m, ctx.heightAt(Math.cos(a) * R, Math.sin(a) * R));
  }
  for (const p of ANNEX) for (const q of p) m = Math.min(m, ctx.heightAt(q[0], q[1]));
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  const n = detailed ? N : 24;

  // annex blocks (flat roofs, below the drum)
  for (const p of ANNEX) {
    b.prism(p, foot, ANNEX_H, ANNEX_C, { top: 0x8f8a82 });
    if (detailed) b.windowRing(p, 1.2, ANNEX_H - 1.5, ANNEX_C, { style: 'ribbon', bay: 4, rows: 2, lit: 0.3, minLen: 6, seed: 3 });
  }
  // glass concourse, the soffit of the overhang, dark upper wall
  b.cylinder(0, foot, 0, R - 1.6, R - 1.6, BASE_TOP - foot, GLASS, { n, top: false, emissive: detailed ? GLASS_GLOW : undefined });
  b.lathe([[R - 1.6, BASE_TOP], [R - 1.0, BASE_TOP]], 0, 0, 0, WALL, { n, smooth: false });
  b.cylinder(0, BASE_TOP, 0, R - 1.0, R - 1.0, FASCIA[0] - BASE_TOP + 0.4, WALL, { n, top: false });
  // the ring of white fins (centred between the drum facets so no face lies on the drum)
  const fins = detailed ? N : 24;
  for (let i = 0; i < fins; i++) {
    const t = ((i + 0.5) / fins) * Math.PI * 2;
    b.box(Math.cos(t) * (R - 0.3), FIN_Y0, Math.sin(t) * (R - 0.3), detailed ? 2.3 : 4.2, FIN_Y1 - FIN_Y0, 2.0, FIN, { rotY: Math.PI / 2 - t });
  }
  b.bakeAO({ ground: 0, height: 8, base: 0.8 });

  // fascia ring and the shallow roof (no AO)
  b.ao = false;
  b.lathe([[R - 1.0, FASCIA[0]], [R + 0.9, FASCIA[0]], [R + 0.9, FASCIA[1]], [R - 4, FASCIA[1] + 0.6], [22, 31.4], [0, 32.4]], 0, 0, 0, FIN,
    { n, smooth: false, colors: [FIN, FIN, ROOF_C, ROOF_C, ROOF_C] });
  if (detailed) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.light(Math.cos(a) * (R + 2), 2.5, Math.sin(a) * (R + 2), WARM, 5);
    }
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 900,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  return [...circleCollider(0, 0, R - 1.6, f, BASE_TOP, 24), ...ANNEX.flatMap((p) => polyCollider(p, f, ANNEX_H))];
}

export const beacon = { x: 0, y: 40, z: 0 };
