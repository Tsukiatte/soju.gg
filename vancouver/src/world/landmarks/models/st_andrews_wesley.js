// St. Andrew's-Wesley United Church (1933), Nelson St at Burrard: a Gothic Revival church in grey
// granite with a tall square bell tower with corner pinnacles on the Burrard / Nelson corner, a steep
// slate roof over a clerestoried nave, and a great pointed window in the gable facing Burrard.
// Massing from the generic parts it replaces: major:6_12:0:214 (the church, an L plan) and
// major:6_12:0:215 (the tower).
// Built in the street-grid frame: rotateY(PI/4) -> local +x = north-east along Burrard (towards
// Nelson), local +z = south-east (towards Burrard). Origin = world (-18700, -7925).
import { Builder, polyCollider } from '../kit.js';

export const id = 'st_andrews_wesley';

const GRANITE = 0xa09b90;
const GRANITE_DARK = 0x8a857a;
const SLATE = 0x4d5359;
const ROOF_FLAT = 0x6a6862;
const GLASS = 0x28303a;
const STAINED = [0.8, 0.5, 0.28];
const WARM = [1.0, 0.82, 0.55];
const FLOOD = [0.95, 0.9, 0.75];

// the generic outline in the grid frame (u, w)
const BODY = [[14.6, -32.9], [-19, -32.4], [-18, 16.1], [8.1, 15.6], [7.7, -6.3], [15.3, -6.4]];
const AISLE_TOP = 9;
const CLERE = { u0: -13.5, u1: 2.5, w0: -31, w1: 14, top: 15, roof: 9 };
const TOWER = { u: 4.6, w: 12.3, s: 7.4, top: 31, pin: 5 };

const toWorld = ([u, w]) => [(u + w) * Math.SQRT1_2, (w - u) * Math.SQRT1_2];

function footY(ctx) {
  let m = 0;
  for (const p of BODY) {
    const [x, z] = toWorld(p);
    m = Math.min(m, ctx.heightAt(x, z));
  }
  return m - 3;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  b.save().rotateY(Math.PI / 4);
  // aisles and hall: low granite walls with a flat roof
  b.prism(BODY, foot, AISLE_TOP - 0.8, GRANITE, { top: false });
  b.prism(BODY, AISLE_TOP - 0.8, AISLE_TOP, GRANITE_DARK, { top: ROOF_FLAT });
  // clerestory nave and its steep slate roof
  const c = CLERE;
  const cu = (c.u0 + c.u1) / 2;
  const cw = (c.w0 + c.w1) / 2;
  const width = c.u1 - c.u0;
  const len = c.w1 - c.w0;
  b.box(cu, AISLE_TOP, cw, width, c.top - AISLE_TOP, len, GRANITE, { top: false });
  b.gable(cu, c.top, cw, width + 0.6, c.roof, len + 0.6, SLATE, { axis: 'z', end: GRANITE });
  // the bell tower with corner pinnacles
  const t = TOWER;
  const hs = t.s / 2;
  b.box(t.u, foot, t.w, t.s, t.top - foot, t.s, GRANITE, { top: SLATE });
  for (const [du, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.box(t.u + du * (hs - 0.4), t.top, t.w + dw * (hs - 0.4), 1.2, t.pin, 1.2, GRANITE_DARK, { taper: 0.15 });
  }
  if (detailed) {
    // pointed windows along the aisles and the clerestory
    b.windowRing(BODY, 2.2, AISLE_TOP - 2, GRANITE, { style: 'punched', bay: 4.2, rows: 1, lit: 0.5, minLen: 5, seed: 2 });
    b.windowWall([c.u0, c.w0], [c.u0, c.w1], AISLE_TOP + 1.2, c.top - 1.2, GRANITE, { cols: 9, rows: 1, lit: 0.5, seed: 6 });
    b.windowWall([c.u1, c.w1], [c.u1, c.w0], AISLE_TOP + 1.2, c.top - 1.2, GRANITE, { cols: 9, rows: 1, lit: 0.5, seed: 8 });
    // stepped corner buttresses on the tower and a parapet band with a small pinnacle mid-face
    for (const [du, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.box(t.u + du * (hs + 0.3), foot, t.w + dw * (hs + 0.3), 1.0, 22 - foot, 1.0, GRANITE_DARK, { taper: 0.5 });
    }
    b.box(t.u, t.top - 1, t.w, t.s + 0.5, 1.2, t.s + 0.5, GRANITE_DARK, { top: SLATE });
    for (const s of [-1, 1]) {
      b.box(t.u + s * (hs - 0.2), t.top + 0.2, t.w, 0.7, 2.4, 0.7, GRANITE_DARK, { taper: 0.1 });
      b.box(t.u, t.top + 0.2, t.w + s * (hs - 0.2), 0.7, 2.4, 0.7, GRANITE_DARK, { taper: 0.1 });
    }
    // tall louvred belfry openings on all four faces
    const bel = [[-1.1, 0], [1.1, 0], [1.1, 5.2], [0, 6.8], [-1.1, 5.2]];
    for (const off of [-1.6, 1.6]) {
      for (let s = -1; s <= 1; s += 2) {
        const z0 = s < 0 ? -(hs + 0.14) : hs + 0.02;
        b.save().translate(t.u + off, 21, t.w);
        b.extrudeXY(bel, z0, z0 + 0.12, GLASS);
        b.restore();
        b.save().translate(t.u, 21, t.w + off).rotateY(Math.PI / 2);
        b.extrudeXY(bel, z0, z0 + 0.12, GLASS);
        b.restore();
      }
    }
    // great pointed window in the clerestory gable facing Burrard, glowing at night
    const big = [[-3.6, 0], [3.6, 0], [3.6, 7.6], [2.4, 10.2], [0, 12], [-2.4, 10.2], [-3.6, 7.6]];
    b.save().translate(cu, AISLE_TOP + 0.6, 0);
    b.extrudeXY(big, c.w1 + 0.5, c.w1 + 0.7, GLASS, { emissive: STAINED });
    b.restore();
    // arched doors in the tower base on Burrard, and floodlights on the tower
    const door = [[-1.3, 0], [1.3, 0], [1.3, 2.8], [0, 4.2], [-1.3, 2.8]];
    b.save().translate(t.u, 0, 0);
    b.extrudeXY(door, t.w + hs + 0.02, t.w + hs + 0.16, GLASS, { emissive: WARM });
    b.restore();
    b.light(t.u, 4.5, t.w + hs + 1.2, WARM, 3);
    b.light(t.u - hs - 2, 1, t.w + hs + 2, FLOOD, 9);
  }
  b.restore();
  b.bakeAO({ ground: 0, height: 8, base: 0.75 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 500,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BODY.map(toWorld), footY(ctx), AISLE_TOP);
}

export const beacon = { x: toWorld([TOWER.u, TOWER.w])[0], y: TOWER.top + TOWER.pin + 6, z: toWorld([TOWER.u, TOWER.w])[1] };
