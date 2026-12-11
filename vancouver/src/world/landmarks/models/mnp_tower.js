// MNP Tower, 1021 W Hastings (2014): a slender 35-storey office tower of blue glass whose long west
// face bows outward in a smooth curve, on a low glass lobby, next to the Marine Building.
// Plan (the curved part above a 9.6 m lobby base) and the 144 m roof from the generic parts it
// replaces; world axes, origin at the tower. The Marine Building next door is its own landmark.
import { Builder, polyCollider } from '../kit.js';

export const id = 'mnp_tower';

const GLASS = 0x3f6f9f;
const GLASS_D = 0x2f5680;
const MULLION = 0x6d8fb6;
const LOBBY_W = 0xbfc3c4;
const ROOF = 0x8d9196;
const LOBBY = [0.95, 0.82, 0.6];

// local metres, origin -18044, -8632
const TOWER = [[10.3, 1.8], [16.4, -16.6], [12.9, -18.7], [1.3, -16.1], [-3.8, -14.2], [-8.6, -11.5], [-13, -6.7], [-16.1, -0.4],
  [-17.6, 7], [-16.7, 9.9], [-12, 13.6], [-6.5, 16.1], [1.5, 17.6], [8.4, 17.5], [9.6, 16.3]];
// east lobby annex (the 9.6 m base part outside the tower); the stale 58.9 m part that overlapped the
// tower's south half is cleared and left as the forecourt
const ANNEX = [[16.4, -16.6], [28.3, -15.1], [17.2, 10.4], [10.04, 7.2], [10.3, 1.8]];
const BASE = TOWER.slice(1).concat([ANNEX[3], ANNEX[2], ANNEX[1]]); // whole ground outline (collider)
const BASE_H = 9.6;
const ROOF_Y = 144;

/** polygon pushed out by d (mitred), any winding */
function offset(poly, d) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a2 += p[0] * q[1] - q[0] * p[1];
  }
  const s = a2 > 0 ? 1 : -1;
  const n = poly.length;
  const nrm = (p, q) => {
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return poly.map((p, i) => {
    const a = nrm(poly[(i - 1 + n) % n], p);
    const b = nrm(p, poly[(i + 1) % n]);
    const m = [a[0] + b[0], a[1] + b[1]];
    const k = (a[0] * m[0] + a[1] * m[1]) || 1;
    return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k];
  });
}

function footY(ctx) {
  let m = 0;
  for (const p of BASE) m = Math.min(m, ctx.heightAt(p[0], p[1]));
  return m - 2;
}

function construct(ctx, detailed) {
  const b = new Builder();
  const foot = footY(ctx);
  // the tower floats over a recessed glass lobby; the east annex holds the lobby to the street
  b.prism(ANNEX, foot, BASE_H, LOBBY_W, { top: ROOF });
  b.prism(offset(TOWER, -1.6), foot, BASE_H, GLASS_D, { top: false, emissive: detailed ? [0.5, 0.42, 0.3] : undefined });
  b.prism(TOWER, BASE_H, ROOF_Y, GLASS, { top: ROOF, bottom: LOBBY_W });
  // floor-edge bands every five floors and a glass screen above the roof
  const ring = offset(TOWER, 0.25);
  if (detailed) {
    for (let y = BASE_H + 20; y < ROOF_Y - 8; y += 20) b.prism(ring, y, y + 0.6, MULLION, { top: MULLION, bottom: GLASS_D });
  }
  b.prism(offset(TOWER, 0.12), ROOF_Y, ROOF_Y + 4.5, GLASS_D, { top: MULLION, holes: [offset(TOWER, -0.5)] });
  b.box(-2, ROOF_Y, 0, 14, 3.2, 12, ROOF, { top: ROOF });
  if (detailed) {
    b.windowRing(TOWER, BASE_H + 1.2, ROOF_Y - 0.8, MULLION, { style: 'curtain', bay: 2.8, rows: 32, lit: 0.45, minLen: 2, seed: 5 });
    b.windowRing(ANNEX, 0.5, BASE_H - 1.2, LOBBY_W, { style: 'ribbon', bay: 4, rows: 1, lit: 0.85, minLen: 3, seed: 9, night: LOBBY });
  }
  b.bakeAO({ ground: foot, height: 10, base: 0.8 });
  b.ao = false;
  if (detailed) {
    for (const i of [1, 5, 8, 12]) b.light(TOWER[i][0], ROOF_Y + 4.6, TOWER[i][1], [0.75, 0.85, 1.0], 3);
  }
  b.light(-2, ROOF_Y + 3.6, 0, [1.0, 0.15, 0.1], detailed ? 2.5 : 5, { kind: 'blink', period: 2.0 });
  return b.toObject(detailed ? id : id + ':far');
}

export function build(ctx) {
  return construct(ctx, true);
}

export const lod = {
  distance: 650,
  far: (ctx) => construct(ctx, false),
};

export function signature(ctx) {
  return String(Math.round(footY(ctx)));
}

export function colliders(ctx) {
  return polyCollider(BASE, footY(ctx), 6);
}

export const beacon = { x: 0, y: 152, z: 0 };
