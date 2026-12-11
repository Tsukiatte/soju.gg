// Dr. Sun Yat-Sen Classical Chinese Garden (1986), 578 Carrall St in Chinatown: a Ming-style
// scholar's garden built by craftsmen from Suzhou behind the Chinese Cultural Centre. White walls,
// halls and pavilions with dark grey tile roofs and upturned eave corners, dark red timber posts, a
// jade-green pond, a hexagonal pavilion on a rock mound, zigzag covered walkways and a moon gate.
// Layout from the low generic parts it replaces (a ring of halls 3-7 m high round the courtyard).
// Positions of the individual pavilions follow those parts; their details are approximate.
// World axes (+x east, +z south); origin = (-17035, -7745).
import { Builder, boxCollider } from '../kit.js';

export const id = 'sun_yat_sen_garden';

const WALL = 0xeeeae0;
const WALL_DARK = 0xd6d1c4;
const TILE = 0x4b5054;
const TILE_DARK = 0x3c4044;
const TIMBER = 0x6e2a20;
const WATER = 0x3f8c74;
const STONE = 0x9c978a;
const ROCK = 0x8a877d;
const LATTICE = 0x3a2c24;
const LANTERN = [1.0, 0.55, 0.3];

// halls: [x0, x1, z0, z1, eave, ridge]
const HALLS = [
  [-13.5, -2.6, -23.4, -12.2, 3.4, 5.3],
  [-35.9, -13.7, -21.3, -12.8, 3.0, 4.6],
  [2.1, 11.1, -23.1, -15.9, 3.6, 5.6],
  [-2.6, 5.9, -16.1, -12.1, 2.9, 4.3],
  [-36.2, -24.8, -10.0, 2.1, 3.2, 4.9],
  [-33.6, -21.1, 4.0, 14.0, 4.8, 7.0],
  [-3.3, 5.5, 10.3, 19.2, 3.2, 5.0],
  [3.9, 8.7, -9.5, -4.8, 2.8, 4.0],
];
// covered walkways (centre lines) and their width
const WALKS = [
  [[-19.8, 4.5], [-19.8, 21.6], [-12.0, 23.6], [-4.6, 22.4], [-1.6, 20.2]],
  [[5.6, -4.6], [5.0, 1.2], [2.2, 3.8], [2.8, 7.0], [0.9, 9.8]],
  [[-31.5, 14.8], [-31.6, 23.8]],
];
const WALK_W = 2.2;
const POND = [[-23.5, -10.6], [-4.0, -10.8], [-1.6, -6.0], [-3.2, 2.6], [-6.2, 7.8], [-5.2, 16.0], [-12.0, 17.6], [-17.6, 16.2], [-17.8, 5.0], [-23.0, 2.4]];
const TING = { x: -13.7, z: -1.5, r: 2.4, mound: 1.6, post: 2.6, roof: 2.4 };
const MOON = { x: -12.0, z: 20.4, w: 7.0, h: 3.2, r: 1.25 };
const SPAN = [[-36.5, -24.0], [11.5, -24.0], [11.5, 25.5], [-36.5, 25.5]];

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
}

function offset(poly, d) {
  const s = signedArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (a, b) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const n1 = nrm(poly[(i + n - 1) % n], p);
    const n2 = nrm(p, poly[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

function levels(ctx) {
  let lo = 0;
  let hi = 0;
  for (const [x0, z0] of SPAN) {
    for (const [x, z] of [[x0, z0], [x0 * 0.5, z0 * 0.5]]) {
      const h = ctx.heightAt(x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { foot: lo - 0.6, top: hi };
}

/** hall with white walls, lattice windows and a hip roof with flared, upturned eaves */
function hall(b, [x0, x1, z0, z1, eave, ridge], g, foot, detailed, seed) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0 - 1.0; // walls stand inside the eave line
  const d = z1 - z0 - 1.0;
  b.box(cx, foot, cz, w, g + eave - foot, d, WALL, { top: false });
  if (detailed) {
    b.box(cx, foot, cz, w + 0.3, g + 0.5 - foot, d + 0.3, STONE, { top: false });
    const hw = w / 2 + 0.01;
    const hd = d / 2 + 0.01;
    b.windowWall([cx + hw, cz - hd], [cx - hw, cz - hd], g + 1.0, g + eave - 0.6, WALL_DARK, { cols: Math.max(1, Math.round(w / 2.6)), rows: 1, lit: 0.6, night: LANTERN, seed });
    b.windowWall([cx - hw, cz + hd], [cx + hw, cz + hd], g + 1.0, g + eave - 0.6, WALL_DARK, { cols: Math.max(1, Math.round(w / 2.6)), rows: 1, lit: 0.6, night: LANTERN, seed: seed + 1 });
    // timber posts at the corners
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(cx + sx * hw, g + 0.5, cz + sz * hd, 0.4, eave - 0.5, 0.4, TIMBER, { top: false });
  }
  // flared eave slab and the hip roof
  const ew = x1 - x0;
  const ed = z1 - z0;
  if (detailed) b.box(cx, g + eave - 0.25, cz, ew, 0.3, ed, TILE_DARK, { taper: [1 + 0.5 / ew, 1 + 0.5 / ed], top: TILE });
  const rw = ew - 0.3;
  const rd = ed - 0.3;
  const along = rw >= rd;
  b.hip(cx, g + eave + (detailed ? 0.05 : 0), cz, along ? rw : rd, ridge - eave - 0.05, along ? rd : rw, TILE, { axis: along ? 'x' : 'z' });
  if (detailed) {
    // ridge with raised ends and upturned eave corners
    const rl = Math.abs(rw - rd) / 2;
    if (rl > 0.6) {
      const p0 = along ? [cx - rl, g + ridge, cz] : [cx, g + ridge, cz - rl];
      const p1 = along ? [cx + rl, g + ridge, cz] : [cx, g + ridge, cz + rl];
      b.beam(p0, p1, 0.35, 0.35, TILE_DARK);
      for (const p of [p0, p1]) b.box(p[0], p[1] - 0.15, p[2], 0.5, 0.9, 0.5, TILE_DARK, { taper: [1.6, 1] });
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ex = cx + sx * (ew / 2 + 0.2);
      const ez = cz + sz * (ed / 2 + 0.2);
      b.beam([ex - sx * 1.0, g + eave - 0.1, ez - sz * 1.0], [ex + sx * 0.45, g + eave + 0.75, ez + sz * 0.45], 0.28, 0.2, TILE_DARK);
    }
  }
}

function construct(ctx, detailed) {
  const b = new Builder();
  const { foot, top } = levels(ctx);
  const g = top; // the garden floor (the site is flat)

  HALLS.forEach((h, i) => hall(b, h, g, foot, detailed, 70 + i * 2));
  // the two-storey hall gets a lower skirt roof
  if (detailed) {
    const [x0, x1, z0, z1] = HALLS[5];
    b.box((x0 + x1) / 2, g + 2.8, (z0 + z1) / 2, x1 - x0 + 0.6, 0.3, z1 - z0 + 0.6, TILE_DARK, { taper: [0.9, 0.88], top: TILE });
  }

  // jade pond with a stone kerb, clearly above the ground
  b.prism(POND, foot, g + 0.3, WATER, { top: WATER });
  if (detailed) b.prism(offset(POND, 0.6), foot, g + 0.5, STONE, { holes: [offset(POND, -0.1)], top: STONE });

  // rock mound and the hexagonal pavilion (ting) on it
  b.lathe([[TING.r + 1.6, -0.6], [TING.r + 1.4, 0.7], [TING.r + 0.6, TING.mound - 0.2], [TING.r + 0.2, TING.mound]], TING.x, g, TING.z, ROCK, { n: detailed ? 7 : 5, smooth: false });
  const tg = g + TING.mound;
  b.cylinder(TING.x, tg - 0.1, TING.z, TING.r + 0.3, TING.r + 0.3, 0.35, STONE, { n: 6 });
  if (detailed) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(TING.x + Math.cos(a) * TING.r, tg + 0.25, TING.z + Math.sin(a) * TING.r, 0.3, TING.post, 0.3, TIMBER, { top: false });
    }
    b.light(TING.x, tg + 2.0, TING.z, LANTERN, 2.5);
  }
  b.cylinder(TING.x, tg + 0.25 + TING.post, TING.z, TING.r + 1.1, TING.r + 0.8, 0.3, TILE_DARK, { n: 6, top: false });
  b.cylinder(TING.x, tg + 0.55 + TING.post, TING.z, TING.r + 0.8, 0, TING.roof, TILE, { n: 6, bottom: TILE_DARK });
  b.cylinder(TING.x, tg + 0.45 + TING.post + TING.roof, TING.z, 0.22, 0.05, 0.8, TILE_DARK, { n: 4 });
  b.bakeAO({ ground: g, height: 3, base: 0.8 });

  b.ao = false;
  // covered walkways: posts, a low white wall on the outer side, a tiled roof strip
  for (const path of detailed ? WALKS : []) {
    const pts = path.map(([x, z]) => [x, g, z]);
    b.strip(pts, -WALK_W / 2 - 0.25, WALK_W / 2 + 0.25, 2.55, 2.9, TILE, { faces: 'tblr', caps: true, top: TILE });
    if (detailed) {
      b.strip(pts, -WALK_W / 2 - 0.4, -WALK_W / 2 + 0.25, 2.25, 2.5, TILE_DARK, { faces: 'tlr' });
      b.strip(pts, WALK_W / 2 - 0.25, WALK_W / 2 + 0.4, 2.25, 2.5, TILE_DARK, { faces: 'tlr' });
      b.strip(pts.map(([x, y, z]) => [x, foot, z]), WALK_W / 2 - 0.2, WALK_W / 2, 0, g - foot + 0.9, WALL, { faces: 'tlr', caps: true });
      for (let i = 0; i < path.length; i++) {
        const [x, z] = path[i];
        const p = path[Math.min(i + 1, path.length - 1)];
        const q = path[Math.max(i - 1, 0)];
        const dx = p[0] - q[0];
        const dz = p[1] - q[1];
        const l = Math.hypot(dx, dz) || 1;
        for (const s of [-1, 1]) {
          const px = x - (dz / l) * s * (WALK_W / 2 - 0.15);
          const pz = z + (dx / l) * s * (WALK_W / 2 - 0.15);
          const py = Math.min(g, ctx.heightAt(px, pz)) - 0.3; // posts reach down to the ground
          b.box(px, py, pz, 0.22, g + 2.3 - py, 0.22, TIMBER, { top: false });
        }
      }
      b.light(path[1][0], g + 2.3, path[1][1], LANTERN, 1.8);
    }
  }
  // moon gate: a white wall with a round opening (threshold just above the lowest path level) and a tile cap
  if (detailed) {
    let gm = Infinity;
    for (const dx of [-1.4, -0.7, 0, 0.7, 1.4]) for (const dz of [-0.6, 0.6]) gm = Math.min(gm, ctx.heightAt(MOON.x + dx, MOON.z + dz));
    b.save().translate(MOON.x, 0, MOON.z);
    const ring = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ring.push([Math.cos(a) * MOON.r, gm + 0.12 + MOON.r + Math.sin(a) * MOON.r]);
    }
    const top = Math.max(g, gm) + MOON.h;
    const sill = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((x) => [x, foot]); // footing vertices under the opening
    b.extrudeXY([[-MOON.w / 2, foot], ...sill, [MOON.w / 2, foot], [MOON.w / 2, top], [-MOON.w / 2, top]], -0.2, 0.2, WALL, { holes: [ring] });
    b.box(0, top, 0, MOON.w + 0.5, 0.35, 0.8, TILE, { taper: [1, 0.4] });
    b.restore();
  }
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
  const l = levels(ctx);
  return `${Math.round(l.foot * 4)}/${Math.round(l.top * 4)}`;
}

export function colliders(ctx) {
  const { foot, top } = levels(ctx);
  const out = [];
  for (const [x0, x1, z0, z1] of HALLS) out.push(...boxCollider((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 - 1, z1 - z0 - 1, foot, top + 4));
  return out;
}

export const beacon = { x: -12, y: 14, z: 0 };
