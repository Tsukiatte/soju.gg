// The Butterfly (completed 2023) and First Baptist Church (1911), Burrard St at Nelson.
// The church: a Gothic Revival granite church on the corner with a square corner tower; the
// congregation kept it and the 57-storey, 178 m Butterfly tower (Bing Thom / Revery Architecture)
// rose behind it. The tower is white and sculpted: two "wings", each made of two rounded lobes,
// joined by a recessed glass spine, so the plan has deep slots between the lobes; undulating white
// balcony edges give the cloud-like surface.
// Massing from the generic parts it replaces: the Butterfly = Overture group 5
// (tower:towers:28:42..46, four lobes of about 8.5 m radius, 178.6 m), the church =
// major:6_12:0:198 (nave and hall, 16 m) and :199 (corner tower).
// World axes (+x east, +z south); origin = world (-18675, -7965). The church is built in the street
// grid frame: rotateY(PI/4) -> local +x = north-east along Burrard, local +z = south-east (towards Burrard).
import { Builder, polyCollider, circleCollider } from '../kit.js';

export const id = 'the_butterfly';

const WHITE = 0xe9e8e2;
const WHITE_SHADE = 0xd6d6d0;
const SPINE = 0x34424f; // recessed glass spine
const SPINE_FRAME = 0x56626d;
const LOBBY = 0x2b3640;
const ROOFC = 0x8a8f92;
const GRANITE = 0x8e8a82;
const GRANITE_DARK = 0x77736b;
const SLATE = 0x4a5056;
const GLASS = 0x26303a;
const STAINED = [0.75, 0.45, 0.25];
const WARM = [1.0, 0.82, 0.55];

// four lobes (centres relative to the origin) and their radius
const LOBES = [[-12.3, -13.0], [-9.0, -23.6], [-23.2, -38.6], [-28.4, -28.9]];
const LOBE_R = 8.6;
const LOBE_TOP = 172;
const TOP = 178.6;
const SPINE_TOP = 168;

// church, in the grid frame (u = local x, w = local z); the generic outline converted
const W = (u, v) => [u, -v];
const CHURCH = [[6.6, -33], [31.7, -32.5], [31.7, 4.2], [-1.3, 3.5], [-1.3, 6], [-7.5, 5.9], [-6.6, -26.7], [-0.4, -26.7],
  [-0.4, -24], [0.6, -24], [0.5, -17.3], [12.6, -17], [12.9, -28.7], [6.6, -28.9]].map(([u, v]) => W(u, v));
const WALL_TOP = 11;
const NAVE = { u: 22.15, w: 14.15, width: 19.1, len: 36.7, h: 9 };
const TOWER = { u: -3.2, w: 20.8, s: 8.2, top: 23 };

const toWorld = ([u, w]) => [(u + w) * Math.SQRT1_2, (w - u) * Math.SQRT1_2]; // grid frame -> origin frame

function footY(ctx) {
  let m = 0;
  for (const [x, z] of LOBES) m = Math.min(m, ctx.heightAt(x, z));
  for (const p of CHURCH) {
    const [x, z] = toWorld(p);
    m = Math.min(m, ctx.heightAt(x, z));
  }
  return m - 3;
}

function circle(cx, cz, r, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

function butterfly(b, foot, detailed) {
  const n = detailed ? 12 : 8;
  // recessed glass spine joining the two wings (its middle shows in the slots between the lobes)
  const spine = LOBES.map(([x, z]) => [x, z]);
  b.prism(spine, foot, SPINE_TOP, SPINE, { top: ROOFC });
  if (detailed) b.windowRing(spine, 1, SPINE_TOP - 2, SPINE_FRAME, { style: 'curtain', bay: 3.2, rows: 50, lit: 0.4, minLen: 4, seed: 7 });
  LOBES.forEach(([x, z], i) => {
    // glass lobby, then the white lobe with ribbon glazing
    if (detailed) b.cylinder(x, foot, z, LOBE_R - 0.4, LOBE_R - 0.4, 7 - foot, LOBBY, { n, top: false });
    const y0 = detailed ? 7 : foot;
    b.cylinder(x, y0, z, LOBE_R, LOBE_R, LOBE_TOP - y0, WHITE, { n, top: false, bottom: detailed });
    if (detailed) b.windowRing(circle(x, z, LOBE_R, n), 7.5, LOBE_TOP - 1, WHITE, { style: 'ribbon', bay: 4, rows: 51, lit: 0.38, minLen: 2, seed: 20 + i * 9 });
    // rounded white crown
    b.dome(x, LOBE_TOP, z, LOBE_R + 0.2, TOP - LOBE_TOP, WHITE_SHADE, { n, rings: detailed ? 3 : 1 });
    if (detailed) {
      // undulating balcony edges: thin white rings whose radius rises and falls up the tower
      for (let k = 0; k < 13; k++) {
        const y = 12 + k * 12.4;
        const r = LOBE_R + 0.75 + 0.5 * Math.sin(k * 0.95 + i * 1.7);
        b.cylinder(x, y, z, r, r, 0.7, WHITE, { n, smooth: true });
      }
    }
  });
}

function church(b, foot, detailed) {
  b.save().rotateY(Math.PI / 4);
  if (detailed) {
    b.prism(CHURCH, foot, WALL_TOP - 1, GRANITE, { top: false });
    b.prism(CHURCH, WALL_TOP - 1, WALL_TOP, GRANITE_DARK, { top: SLATE });
  } else {
    b.prism(CHURCH, foot, WALL_TOP, GRANITE, { top: SLATE });
  }
  if (detailed) b.windowRing(CHURCH, 2.5, WALL_TOP - 2.5, GRANITE, { style: 'punched', bay: 5, rows: 1, lit: 0.5, minLen: 4, seed: 3 });
  // steep slate roof over the nave (ridge runs back from Burrard), granite gable ends
  b.gable(NAVE.u, WALL_TOP, NAVE.w, NAVE.width, NAVE.h, NAVE.len, SLATE, { axis: 'z', end: GRANITE });
  // corner tower with battlements and corner pinnacles
  const t = TOWER;
  b.box(t.u, foot, t.w, t.s, t.top - foot, t.s, GRANITE, { top: SLATE });
  const hs = t.s / 2;
  if (detailed) {
    for (const [du, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.box(t.u + du * (hs - 0.5), t.top, t.w + dw * (hs - 0.5), 1.3, 4.5, 1.3, GRANITE_DARK, { taper: 0.25 });
    }
    // buttresses at the tower corners
    for (const [du, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.box(t.u + du * (hs + 0.35), foot, t.w + dw * (hs + 0.35), 1.1, 16 - foot, 1.1, GRANITE_DARK, { taper: 0.6 });
    }
    // battlement merlons along each parapet
    for (let k = -1; k <= 1; k += 2) {
      for (const s of [-1, 1]) {
        b.box(t.u + k * 1.6, t.top, t.w + s * (hs - 0.3), 1.1, 1.3, 0.6, GRANITE_DARK);
        b.box(t.u + s * (hs - 0.3), t.top, t.w + k * 1.6, 0.6, 1.3, 1.1, GRANITE_DARK);
      }
    }
    // pointed belfry openings on the four faces
    const arch = [[-1.2, 0], [1.2, 0], [1.2, 3.2], [0, 4.6], [-1.2, 3.2]];
    for (let s = -1; s <= 1; s += 2) {
      b.save().translate(t.u, 16, t.w);
      const z0 = s < 0 ? -(hs + 0.14) : hs + 0.02;
      b.extrudeXY(arch, z0, z0 + 0.12, GLASS);
      b.rotateY(Math.PI / 2);
      b.extrudeXY(arch, z0, z0 + 0.12, GLASS);
      b.restore();
    }
    // great pointed window in the gable end facing Burrard, lit at night
    const big = [[-3.6, 0], [3.6, 0], [3.6, 7], [2.2, 9.6], [0, 11.2], [-2.2, 9.6], [-3.6, 7]];
    const wEnd = NAVE.w + NAVE.len / 2;
    b.save().translate(NAVE.u, 4.5, 0);
    b.extrudeXY(big, wEnd + 0.45, wEnd + 0.65, GLASS, { emissive: STAINED });
    b.restore();
    // entrance doors under the tower (Nelson side) and on Burrard
    b.box(t.u - hs - 0.2, 0, t.w, 0.3, 3.4, 2.6, GLASS, { emissive: WARM });
    b.light(t.u - hs - 1.2, 3.6, t.w, WARM, 2.5);
    b.light(t.u, t.top + 1, t.w, [0.9, 0.85, 0.7], 6);
  }
  b.restore();
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  butterfly(b, foot, detailed);
  church(b, foot, detailed);
  b.bakeAO({ ground: 0, height: 9, base: 0.75 });
  if (detailed) for (const [x, z] of LOBES) b.light(x, TOP - 2, z, [0.95, 0.95, 1.0], 7);
  b.light(-18.2, TOP + 1, -26, [1.0, 0.15, 0.1], detailed ? 2.5 : 6, { kind: 'blink', period: 2.4 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 750,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  const f = footY(ctx);
  const out = [...polyCollider(LOBES, f, 8), ...polyCollider(CHURCH.map(toWorld), f, WALL_TOP)];
  for (const [x, z] of LOBES) out.push(...circleCollider(x, z, LOBE_R, f, 8));
  return out;
}

export const beacon = { x: -18.2, y: TOP + 8, z: -26 };

