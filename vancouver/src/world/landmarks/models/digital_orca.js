// Digital Orca (Douglas Coupland, 2009) on Jack Poole Plaza: a breaching killer whale about 7.6 m tall
// built of black and white cubes, tail at the ground and head up, as if leaping out of the paving
// towards the harbour. Built here as a voxel body on a 0.5 m grid: only the exposed cube faces are
// drawn. Black back, white belly, white eye patch, grey saddle behind the dorsal fin.
// Frame: yaw -0.37 rad; local -z (the leap direction) points NNW towards Coal Harbour, along the gap
// between the two plaza structures. Origin = the sculpture.
import { Builder, boxCollider } from '../kit.js';

export const id = 'digital_orca';
export const yaw = -0.37;

const BLACK = 0x1c1d20;
const WHITE = 0xeeeeea;
const GREY = 0x8d9094;
const PLINTH = 0x6f6c66;
const V = 0.5; // cube size

// spine in the (u forward = -z, y up) plane: tail (s = 0) at the ground, snout (s = 1) up and forward
const spine = (s) => [-0.6 + 3.4 * s * s, 0.1 + 7.2 * Math.sin(s * Math.PI * 0.5)];
const radius = (s) => {
  if (s < 0.12) return 0.28;
  if (s < 0.55) return 0.3 + 1.25 * Math.sin(((s - 0.12) / 0.43) * Math.PI * 0.5);
  return 0.45 + 1.1 * Math.cos(((s - 0.55) / 0.45) * Math.PI * 0.5);
};
const N_SPINE = 60;

/** body frame at s: tangent t, back direction (towards +u, the leap side) */
function frameAt(s) {
  const a = spine(Math.max(0, s - 0.01));
  const c = spine(Math.min(1, s + 0.01));
  const tl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  const t = [(c[0] - a[0]) / tl, (c[1] - a[1]) / tl];
  return { t, back: [t[1], -t[0]] }; // perpendicular, pointing forward (+u) for an upward-going spine
}

/** classify a point (u, y, w): null outside, else a colour */
function voxel(u, y, w) {
  let best = Infinity;
  let bs = 0;
  for (let i = 0; i <= N_SPINE; i++) {
    const s = i / N_SPINE;
    const p = spine(s);
    const d = (u - p[0]) ** 2 + (y - p[1]) ** 2;
    if (d < best) {
      best = d;
      bs = s;
    }
  }
  const p = spine(bs);
  const { t, back } = frameAt(bs);
  const du = u - p[0];
  const dy = y - p[1];
  const along = du * t[0] + dy * t[1];
  const side = du * back[0] + dy * back[1]; // + towards the back, - towards the belly
  const r = radius(bs);
  const inBody = side * side / (r * r) + (w * w) / (r * r * 0.85) + (along > 0 && bs > 0.98 ? 4 : 0) <= 1.0;
  // dorsal fin: on the back between s 0.45 and 0.62, tall and swept towards the tail
  const fin = bs > 0.44 && bs < 0.62 && side > 0 && Math.abs(w) < 0.3 && side < r + 1.5 * (1 - Math.abs(bs - 0.5) / 0.12);
  // pectoral fins: paddles out to the sides near s 0.72, white below
  const pec = bs > 0.66 && bs < 0.78 && side < 0 && side > -r * 0.9 && Math.abs(w) < r + 1.4 && Math.abs(w) > r * 0.6;
  // flukes at the base, spread sideways
  const fluke = bs < 0.06 && Math.abs(w) < 1.7 && Math.abs(side) < 0.35;
  if (!inBody && !fin && !pec && !fluke) return null;
  const nw = w / Math.max(r, 0.1);
  if (inBody) {
    if (side < -0.55 * r && bs > 0.5 && Math.abs(nw) < 0.75) return WHITE; // belly and throat stripe
    if (bs > 0.84 && bs < 0.91 && side > 0.05 && side < 0.75 * r && Math.abs(nw) > 0.45) return WHITE; // eye patch
    if (bs > 0.38 && bs < 0.47 && side > 0.55 * r) return GREY; // saddle behind the fin
  }
  if (pec && side < -0.5 * r) return WHITE;
  return BLACK;
}

function grid() {
  const cells = new Map();
  const key = (i, j, k) => `${i},${j},${k}`;
  for (let i = -5; i <= 10; i++) {
    for (let j = 0; j <= 17; j++) {
      for (let k = -7; k <= 6; k++) {
        const c = voxel((i + 0.5) * V, (j + 0.5) * V, (k + 0.5) * V);
        if (c != null) cells.set(key(i, j, k), c);
      }
    }
  }
  return { cells, key };
}

let cache = null;

function construct(detailed) {
  const b = new Builder();
  // low stone plinth, then the voxel whale standing on it
  const PL = 0.35;
  b.box(0, 0, -0.6, 5.0, PL, 6.6, PLINTH, { top: 0x7f7b74 });
  if (!cache) cache = grid();
  const { cells, key } = cache;
  const step = detailed ? 1 : 3; // far: coarser cubes
  const S = V * step;
  const seen = new Map();
  for (const [kk, c] of cells) {
    const [i, j, k] = kk.split(',').map(Number);
    if (step > 1) {
      const g = `${Math.floor(i / 3)},${Math.floor(j / 3)},${Math.floor(k / 3)}`;
      if (!seen.has(g)) seen.set(g, c);
    } else seen.set(kk, c);
  }
  const has = (i, j, k) => seen.has(`${i},${j},${k}`);
  for (const [kk, c] of seen) {
    const [i, j, k] = kk.split(',').map(Number);
    // local frame: u forward = -z, w = x
    const x0 = k * S;
    const x1 = x0 + S;
    const y0 = PL + j * S;
    const y1 = y0 + S;
    const z1 = -i * S; // u = i*S -> z = -u
    const z0 = z1 - S;
    const q = (a, bb, cc, d, out) => b.quad(a, bb, cc, d, c, { out });
    if (!has(i, j + 1, k)) q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0]);
    if (!has(i, j - 1, k) && j > 0) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
    if (!has(i, j, k + 1)) q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
    if (!has(i, j, k - 1)) q([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0]);
    if (!has(i + 1, j, k)) q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1]);
    if (!has(i - 1, j, k)) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
  }
  b.bakeAO({ ground: 0, height: 3, base: 0.85 });
  b.ao = false;
  if (detailed) {
    b.light(1.8, 0.5, 1.5, [0.8, 0.9, 1.0], 3);
    b.light(-1.8, 0.5, 1.5, [0.8, 0.9, 1.0], 3);
  }
  return b.toObject(detailed ? id : id + ':far');
}

export function build() {
  return construct(true);
}

export const lod = {
  distance: 500,
  far: () => construct(false),
};

export const colliders = boxCollider(0, -0.6, 5.0, 6.6, 0, 4);

export const beacon = { x: 0, y: 10, z: -1.5 };
