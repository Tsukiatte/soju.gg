// Spinning Chandelier (Rodney Graham, 2018): a 7.6 m tall, 4.2 m wide crystal chandelier in the
// 18th-century style hanging under the north end of the Granville Street Bridge where Beach Avenue,
// Beach Crescent and the ground-level Granville Street meet. Tiers of faux-crystal strands and drops on a
// polished brass frame, candle arms on two rings, a crystal bowl and drop finial; it glows warm at night.
// Placement: the origin is on the ground at the end of Beach Avenue (road surface 10.4 m, terrain about
// 9.7 m). Two Granville Bridge decks overlap overhead there (road edges flagged bridge at y 28.0, global
// 1.0 m slab): the underside is at 27.0 m world. Heights are written in WORLD metres and converted with
// ctx.groundY, so the chandelier hangs from the real deck whatever the terrain under the origin. Lowest
// point 17.8 m: 7.4 m above the road. No collider (nothing reaches below 17 m).
// Frame: world axes, no yaw (the chandelier is round).
import { Builder } from '../kit.js';

export const id = 'spinning_chandelier';

const CRYSTAL = 0xe4edf2;
const CRYSTAL_CORE = 0xbfcad2;
const BRASS = 0xb88d3e;
const BRASS_DARK = 0x8a6a2e;
const CANDLE = 0xf4eee0;
const STEEL = 0x5f5d5a;
const GLOW = [0.5, 0.38, 0.22];
const CORE_GLOW = [0.32, 0.24, 0.13];
const FLAME = [1.0, 0.78, 0.45];

const DECK_UNDER = 27.0; // world y of the bridge deck underside
const ROAD_Y = 10.4; // world y of the road surface below
const PLATE = [26.7, 27.4]; // mounting plate, its top buried inside the 1 m slab
const ROD = 1.3;
const H = 7.6; // chandelier height (finial tip to crown)
const TOP = PLATE[0] - ROD; // 25.4 world
const BOTTOM = TOP - H; // 17.8 world
const MIN_CLEAR = 6;

// tiers (heights above the finial tip, radii in metres)
const MAIN = { h: 3.0, r: 2.1, arms: 12 }; // widest ring: 4.2 m across
const UPPER = { h: 5.0, r: 1.5, arms: 8 };
const BOWL = [[0.22, 1.05], [0.95, 1.6], [1.6, 2.25], [1.95, 2.8], [2.02, 2.95]];
const CORE = [[1.9, 3.1], [1.75, 4.0], [1.2, 4.9], [0.42, 6.85]];
const CROWN = [[0.42, 6.85], [0.62, 7.1], [0.5, 7.35], [0.16, 7.6]];

const ring = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];

/** one faceted crystal drop hanging with its top at (x, y, z) */
function drop(b, x, y, z, len, r) {
  b.cylinder(x, y - len, z, 0, r, len * 0.72, CRYSTAL, { n: 3, smooth: false, emissive: GLOW });
  b.cylinder(x, y - len * 0.28, z, r, 0, len * 0.28, CRYSTAL, { n: 3, smooth: false, emissive: GLOW, phase: 0.5 });
}

/** candle cup and candle at the end of an arm; returns the flame position */
function candle(b, x, y, z) {
  b.cylinder(x, y - 0.1, z, 0.05, 0.13, 0.12, BRASS, { n: 3 });
  b.cylinder(x, y + 0.02, z, 0.05, 0.05, 0.3, CANDLE, { n: 3, emissive: FLAME });
  return [x, y + 0.42, z];
}

function construct(ctx, detailed) {
  const b = new Builder();
  b.ao = false;
  const g = ctx.groundY || 0;
  const y0 = Math.max(BOTTOM, ROAD_Y + MIN_CLEAR) - g; // finial tip, local
  const top = y0 + H;

  // mounting plate under the deck and the drop rod
  b.box(0, PLATE[0] - g, 0, 1.3, PLATE[1] - PLATE[0], 1.3, STEEL, { bottom: true });
  b.cylinder(0, top - 0.05, 0, 0.08, 0.08, PLATE[0] - g - top + 0.1, STEEL, { n: detailed ? 6 : 4 });

  if (!detailed) {
    // far: one lathe silhouette and one glow
    const prof = [[0.05, 0], [0.3, 0.9], ...BOWL.slice(1), [MAIN.r, MAIN.h + 0.1], [1.95, 4.0], [UPPER.r, UPPER.h], [0.6, 6.9], [0.16, H]];
    b.lathe(prof, 0, y0, 0, CRYSTAL, { n: 8, emissive: GLOW });
    b.light(0, y0 + 3.6, 0, FLAME, 9);
    return b.toObject(id + ':far');
  }

  // finial: pendant drop and crystal ball
  b.cylinder(0, y0, 0, 0, 0.2, 0.55, CRYSTAL, { n: 6, smooth: false, emissive: GLOW });
  b.icosphere(0, y0 + 0.78, 0, 0.3, 1, CRYSTAL, { emissive: GLOW });
  // crystal bowl, inner bell, crown
  b.lathe(BOWL, 0, y0, 0, CRYSTAL, { n: 16, emissive: GLOW });
  b.lathe(CORE, 0, y0, 0, CRYSTAL_CORE, { n: 16, emissive: CORE_GLOW });
  b.lathe(CROWN, 0, y0, 0, BRASS, { n: 12 });
  // brass rings (a short bulging band each)
  for (const t of [MAIN, UPPER]) {
    b.lathe([[t.r - 0.12, t.h - 0.12], [t.r + 0.06, t.h], [t.r - 0.12, t.h + 0.12]], 0, y0, 0, BRASS, { n: 16 });
  }
  b.lathe([[1.98, 2.88], [2.04, 2.95], [1.98, 3.02]], 0, y0, 0, BRASS_DARK, { n: 16 }); // bowl rim under the main ring

  // crystal strands: main body (bulging, two segments) and upper cascade (one segment)
  for (let i = 0; i < 20; i++) {
    const a = ((i + 0.5) / 20) * Math.PI * 2;
    const [ax, az] = ring(MAIN.r + 0.02, a);
    const [bx, bz] = ring(MAIN.r + 0.1, a);
    const [cx, cz] = ring(UPPER.r + 0.02, a);
    b.tube([ax, y0 + MAIN.h + 0.1, az], [bx, y0 + 4.0, bz], 0.07, CRYSTAL, { n: 3, emissive: GLOW });
    b.tube([bx, y0 + 4.0, bz], [cx, y0 + UPPER.h - 0.1, cz], 0.07, CRYSTAL, { n: 3, emissive: GLOW });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [ax, az] = ring(UPPER.r + 0.02, a);
    const [bx, bz] = ring(0.52, a);
    b.tube([ax, y0 + UPPER.h + 0.1, az], [bx, y0 + 6.95, bz], 0.06, CRYSTAL, { n: 3, emissive: GLOW });
  }

  // candle arms with swags of crystal between them
  const flames = [];
  for (const [t, rise, phase] of [[MAIN, 0.55, 0], [UPPER, 0.4, Math.PI / 8]]) {
    for (let i = 0; i < t.arms; i++) {
      const a = phase + (i / t.arms) * Math.PI * 2;
      const [ix, iz] = ring(0.15, a);
      const [mx, mz] = ring(t.r * 0.75, a);
      const [ox, oz] = ring(t.r + 0.3, a);
      b.tube([ix, y0 + t.h + rise, iz], [mx, y0 + t.h + 0.05, mz], 0.05, BRASS, { n: 3 });
      b.tube([mx, y0 + t.h + 0.05, mz], [ox, y0 + t.h + 0.25, oz], 0.05, BRASS, { n: 3 });
      flames.push(candle(b, ox, y0 + t.h + 0.35, oz));
      // swag to the next arm, hanging below the cups
      const a2 = phase + ((i + 1) / t.arms) * Math.PI * 2;
      const [px, pz] = ring(t.r + 0.3, a2);
      b.cable([ox, y0 + t.h + 0.2, oz], [px, y0 + t.h + 0.2, pz], 0.45, CRYSTAL, { n: 3, r: 0.045, emissive: GLOW });
      // pendant drop under each cup
      drop(b, ox, y0 + t.h + 0.2, oz, 0.55, 0.11);
    }
  }
  // drops round the bowl rim and the upper ring
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    const [x, z] = ring(2.03, a);
    drop(b, x, y0 + 2.9, z, 0.5, 0.1);
  }
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * Math.PI * 2;
    const [x, z] = ring(1.2, a);
    drop(b, x, y0 + 1.95, z, 0.45, 0.1);
  }

  // night glow: candle flames and the crystal body
  for (const f of flames) b.light(f[0], f[1], f[2], FLAME, 0.9);
  b.light(0, y0 + 2.6, 0, FLAME, 6);
  b.light(0, y0 + 4.6, 0, FLAME, 5);
  return b.toObject(id);
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

/** hung from a fixed world height: rebuild when the terrain under the origin arrives */
export function signature(ctx) {
  return String(Math.round((ctx.groundY || 0) * 10));
}

// the discovery marker floats between the road and the finial (local, terrain about 9.7 m)
export const beacon = { x: 0, y: 5.6, z: 0 };
