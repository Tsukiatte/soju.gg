// Simon Fraser University, west entrance sign: a long, low board-formed concrete wall with the name in
// raised red block letters, a planter with a low hedge in front and shrubs at its ends, uplit at night.
// Stands on the open lawn on the north verge of Gaglardi Way, ~19 m from the centreline, just before
// the South Campus Road junction where the road from University Drive West / Burnaby Mountain Parkway
// reaches the campus core; turned to face the uphill (eastbound) traffic. The lettering is the game's
// plain block face (src/world/landmarks/lettering.js), not the university's wordmark.
// The wall itself (signWall) is shared with sfu_sign_east.js.
import { Builder, boxCollider } from '../kit.js';
import { addText } from '../lettering.js';

export const id = 'sfu_sign_west';

const DEG = Math.PI / 180;
const CONCRETE = 0xb4b0a7; // pale board-formed concrete
const CONCRETE_2 = 0xaca89f; // alternate board course
const COPING = 0x9f9b93;
const SOIL = 0x4a3b2c;
const HEDGE = 0x3f6b35;
const SHRUB = 0x4f7d3f;
const SHRUB_2 = 0x5c8a45;
const RED = 0xb01c2e;
const RED_GLOW = [0.85, 0.12, 0.16];
const UPLIGHT = [1.0, 0.9, 0.72];

const T = 0.7; // wall thickness
const COURSE = 0.3; // board-formed course height
const SAMPLE = 1.5; // m between ground samples along the wall

/** world-axis offset of the local point (x, z) of a wall frame at (cx, cz) turned to face bearing F (deg) */
function frame(cx, cz, F) {
  const c = Math.cos(F * DEG);
  const s = Math.sin(F * DEG);
  return (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
}

/** min / max of the ground along a local segment z = zl, x in [x0, x1] */
function groundRange(ctx, P, x0, x1, zl) {
  let lo = Infinity;
  let hi = -Infinity;
  const n = Math.max(2, Math.ceil((x1 - x0) / SAMPLE));
  for (let i = 0; i <= n; i++) {
    const [x, z] = P(x0 + ((x1 - x0) * i) / n, zl);
    const g = ctx.heightAt(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  return [lo, hi];
}

/**
 * The entrance wall. o: { cx, cz (model-local centre), facing (compass bearing deg the name faces),
 * len, h (wall height over the highest ground at its front), text, cap (cap height of the letters) }.
 * Returns the wall's geometry facts for colliders: { y0, y1, rotY }.
 */
export function signWall(b, ctx, o, far = false) {
  const { cx, cz, facing, len, h, text, cap } = o;
  const P = frame(cx, cz, facing);
  const hl = len / 2;
  const [gfLo, gfHi] = groundRange(ctx, P, -hl, hl, -T / 2 - 2.4);
  const [gbLo, gbHi] = groundRange(ctx, P, -hl, hl, T / 2 + 1);
  const gLo = Math.min(gfLo, gbLo);
  const gHi = Math.max(gfHi, gbHi);
  const y0 = gLo - 1.2;
  const top = gHi + h;
  b.save().translate(cx, 0, cz).yaw(facing * DEG);

  if (far) {
    b.box(0, y0, 0, len, top - y0, T, CONCRETE, { bottom: false });
    b.box(0, gfHi + h * 0.45, -T / 2 - 0.04, len * 0.8, cap, 0.1, RED, { bottom: false, emissive: RED_GLOW });
    b.restore();
    return { y0, y1: top, rotY: -facing * DEG };
  }

  // wall: board-formed courses (alternating shade, edge to edge in one plane), no top (the coping covers it)
  const nC = Math.max(1, Math.ceil((top - y0) / COURSE));
  for (let i = 0; i < nC; i++) {
    const ya = y0 + ((top - y0) * i) / nC;
    const yb = y0 + ((top - y0) * (i + 1)) / nC;
    const col = i % 2 ? CONCRETE : CONCRETE_2;
    // the bottom course in <= 1 m pieces (edge to edge): vertices along the foot for ground checks
    const ns = i === 0 ? Math.ceil(len) : 1;
    for (let k = 0; k < ns; k++) {
      const xa = -hl + (len * k) / ns;
      const xb = -hl + (len * (k + 1)) / ns;
      b.quad([xa, ya, -T / 2], [xb, ya, -T / 2], [xb, yb, -T / 2], [xa, yb, -T / 2], col, { out: [0, 0, -1] });
      b.quad([xa, ya, T / 2], [xb, ya, T / 2], [xb, yb, T / 2], [xa, yb, T / 2], col, { out: [0, 0, 1] });
    }
  }
  for (const sx of [-1, 1]) {
    b.quad([sx * hl, y0, -T / 2], [sx * hl, y0, T / 2], [sx * hl, top, T / 2], [sx * hl, top, -T / 2], CONCRETE_2, { out: [sx, 0, 0] });
  }
  // coping: overlaps the wall top by 5 cm (no shared plane), oversails 10 cm all round
  b.box(0, top - 0.05, 0, len + 0.2, 0.2, T + 0.2, COPING);

  // planter in front: low concrete kerb box, soil top, a clipped hedge along its front edge
  const pz = -T / 2 - 1.45; // planter centre (local z)
  const pw = len - 1.2;
  const [plLo, plHi] = groundRange(ctx, P, -pw / 2, pw / 2, pz);
  const pTop = plHi + 0.3;
  b.box(0, plLo - 0.8, pz, pw, pTop - (plLo - 0.8), 1.7, CONCRETE_2, { top: SOIL, bottom: false });
  b.box(0, pTop - 0.05, pz - 0.45, pw - 0.6, 0.38, 0.55, HEDGE, { bottom: false });
  // shrubs at the wall ends (front and back) and behind the wall
  b.ao = false;
  for (const [x, z, r, c] of [[-hl - 1.0, 0.1, 0.75, SHRUB], [hl + 1.0, 0.1, 0.75, SHRUB_2], [-hl - 0.9, 1.6, 0.95, SHRUB_2],
    [hl + 0.9, 1.6, 0.95, SHRUB], [-hl * 0.5, T / 2 + 1.3, 1.1, SHRUB], [0, T / 2 + 1.5, 1.2, SHRUB_2], [hl * 0.5, T / 2 + 1.3, 1.1, SHRUB]]) {
    const [wx, wz] = P(x, z);
    b.icosphere(x, ctx.heightAt(wx, wz) + r * 0.55, z, r, 1, c, { minY: -r * 0.6 });
  }
  b.ao = true;

  // the name: raised red letters on the front, flat ones on the back for the traffic leaving campus
  const ly = gfHi + h * 0.62;
  const maxW = len - 1.6;
  addText(b, text, { x: 0, y: ly, z: -T / 2, facing: 0, height: cap, depth: 0.1, color: RED, glow: RED_GLOW, maxWidth: maxW });
  addText(b, text, { x: 0, y: gbHi + h * 0.62, z: T / 2, facing: 180, height: cap * 0.8, color: RED, glow: RED_GLOW, maxWidth: maxW });
  // uplights in the planter
  for (const x of [-hl * 0.6, 0, hl * 0.6]) b.light(x, pTop + 0.15, pz + 0.3, UPLIGHT, 1.4);
  b.restore();
  return { y0, y1: top, rotY: -facing * DEG };
}

// world placement (see the header): wall centre = landmark origin
const FACING = 228; // the name faces WSW, towards traffic climbing Gaglardi Way
const OPTS = { cx: 0, cz: 0, facing: FACING, len: 16, h: 2.0, text: 'SIMON FRASER UNIVERSITY', cap: 0.8 };

function construct(ctx, far) {
  const b = new Builder();
  signWall(b, ctx, OPTS, far);
  b.bakeAO({ ground: 0, height: 3, base: 0.75 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = { distance: 500, far: (ctx) => construct(ctx, true) };

export function colliders(ctx) {
  const P = frame(0, 0, FACING);
  const [lo, hi] = groundRange(ctx, P, -OPTS.len / 2, OPTS.len / 2, 0);
  return boxCollider(0, 0, OPTS.len + 0.2, T + 0.2, lo - 1, hi + OPTS.h, -FACING * DEG);
}

export const beacon = { x: 0, y: 6, z: 0 };
