// Lonsdale Quay + The Shipyards (North Vancouver waterfront). The market hall and its neighbours
// are generic Overture buildings (replace: false); this model adds what makes the place: the big red
// "Q" on its lattice mast over the market, a SeaBus catamaran in the slip of the SeaBus terminal, and
// 200 m east at The Shipyards the preserved yellow shipbuilding crane and the open steel frame of the
// old machine shop sheltering the commons.
//
// Frame: world axes (no `yaw` export), positions from work/landmark_ref/lonsdale_quay_shipyards.json:
// the mast stands in the round 17.5 m part of the market (local 9, -24); the SeaBus lies south of
// the terminal (part seabus_terminal at -145, 93); the crane and shed sit around part the_shipyards
// (173, 61). The quay axis (and so the SeaBus and the shed) runs along bearing 34 deg. Things on the
// water float on sea level (-ctx.groundY); things on land are seated with ctx.heightAt.
import { Builder, boxCollider } from '../kit.js';

export const id = 'lonsdale_quay_shipyards';

const RED = 0xc8201c;
const STEEL = 0x6d7378;
const STEEL_DARK = 0x4a4f53;
const YELLOW = 0xe3b21c;
const YELLOW_DARK = 0xa8811a;
const CAB = 0xd9d4c8;
const WHITE = 0xeef0ef;
const HULL_BAND = 0x1f4f9a;
const GLASS = 0x26363f;
const RUST = 0x7b4a2e;
const Q_GLOW = [1.0, 0.18, 0.12];
const WARM = [1.0, 0.84, 0.58];
const BEACON_RED = [1.0, 0.14, 0.08];

const QUAY = (34 * Math.PI) / 180;
const MAST = { x: 9, z: -24, base: 16.5, top: 36, q: 5.2 }; // Q ring radius
const SEABUS = { x: -118, z: 128, len: 34, beam: 10 };
const CRANE = { x: 150, z: 98 };
const SHED = { x: 168, z: 40, len: 56, w: 22, h: 14, bays: 6 };

const ground = (ctx, x, z) => (ctx.world ? ctx.heightAt(x, z) : 0);

function qSign(b, far) {
  const m = MAST;
  b.save().translate(m.x, 0, m.z);
  // four-legged lattice mast rising out of the market roof
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const w0 = 2.2;
  const w1 = 1.1;
  const corner = (sx, sz, t) => [sx * (w0 + (w1 - w0) * t) / 2, m.base - 2 + (m.top - m.base + 2) * t, sz * (w0 + (w1 - w0) * t) / 2];
  for (const [sx, sz] of legs) b.beam(corner(sx, sz, 0), corner(sx, sz, 1), 0.25, 0.25, STEEL);
  if (!far) {
    const panels = 4;
    for (let i = 0; i < panels; i++) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = legs[k];
        const [bx, bz] = legs[(k + 1) % 4];
        b.beam(corner(ax, az, i / panels), corner(bx, bz, (i + 1) / panels), 0.14, 0.14, STEEL);
        b.beam(corner(ax, az, (i + 1) / panels), corner(bx, bz, (i + 1) / panels), 0.16, 0.16, STEEL);
      }
    }
  }
  // the Q: a thick red ring with its tail, standing on the mast top, facing the harbour (bearing 214)
  const cy = m.top + m.q + 0.6;
  b.rotateY(-(QUAY + Math.PI)); // local -z = towards the water
  b.box(0, m.top, 0, 1.6, 0.8, 1.6, STEEL_DARK);
  const segs = far ? 10 : 18;
  const rIn = m.q - 1.3;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const P = (r, a, z) => [Math.cos(a) * r, cy + Math.sin(a) * r, z];
    const o = { emissive: Q_GLOW };
    for (const z of [-0.5, 0.5]) {
      b.quad(P(rIn, a0, z), P(m.q, a0, z), P(m.q, a1, z), P(rIn, a1, z), RED, { ...o, out: [0, 0, z] });
    }
    b.quad(P(m.q, a0, -0.5), P(m.q, a1, -0.5), P(m.q, a1, 0.5), P(m.q, a0, 0.5), RED, { ...o, out: [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2), 0] });
    b.quad(P(rIn, a0, -0.5), P(rIn, a1, -0.5), P(rIn, a1, 0.5), P(rIn, a0, 0.5), RED, { ...o, out: [-Math.cos((a0 + a1) / 2), -Math.sin((a0 + a1) / 2), 0] });
  }
  // tail across the lower right of the ring
  b.save().translate(m.q * 0.55, cy - m.q * 0.62, 0).rotateZ(-0.75);
  b.box(0, -1.6, 0, 1.4, 3.6, 1.0, RED, { emissive: Q_GLOW, bottom: true });
  b.restore();
  b.light(0, m.top + 0.4, 0, BEACON_RED, far ? 8 : 3, { kind: 'blink', period: 2.4 });
  b.light(0, cy, -1.2, [1.0, 0.3, 0.25], far ? 22 : 12);
  b.restore();
}

function seabus(b, ctx, far) {
  const s = SEABUS;
  const sea = -ctx.groundY;
  b.save().translate(s.x, sea, s.z).rotateY(-QUAY);
  // twin hulls, one deck house with a band of windows, wheelhouse on the roof (double-ended)
  for (const sx of [-1, 1]) b.box(sx * (s.beam / 2 - 1.4), -1.2, 0, 2.8, 2.6, s.len, WHITE, { taper: [0.9, 0.86] });
  b.box(0, 1.2, 0, s.beam, 1.0, s.len - 1, HULL_BAND);
  b.box(0, 2.2, 0, s.beam - 0.8, 2.8, s.len - 6, WHITE);
  b.box(0, 5.0, 0, 4.2, 1.8, 6, WHITE);
  if (!far) {
    const L = s.len - 6;
    const W = s.beam - 0.8;
    b.windowWall([W / 2, L / 2 - 1], [W / 2, -L / 2 + 1], 2.9, 4.4, WHITE, { style: 'ribbon', cols: 10, rows: 1, lit: 1 });
    b.windowWall([-W / 2, -L / 2 + 1], [-W / 2, L / 2 - 1], 2.9, 4.4, WHITE, { style: 'ribbon', cols: 10, rows: 1, lit: 1 });
    b.box(0, 5.4, -3.05, 3.8, 1.1, 0.1, GLASS);
    b.box(0, 5.4, 3.05, 3.8, 1.1, 0.1, GLASS); // 5 cm proud of the wheelhouse end, like the other one
    for (const z of [-s.len / 2 + 1, s.len / 2 - 1]) b.light(0, 3.5, z, WARM, 3);
  }
  b.restore();
}

function crane(b, ctx, far) {
  const c = CRANE;
  const g = Math.max(ground(ctx, c.x, c.z), -ctx.groundY);
  b.save().translate(c.x, g, c.z).rotateY(-(QUAY + Math.PI)); // jib (local -z) over the water, bearing 214
  // portal gantry: four legs, braced, on rails
  const H = 11;
  const half = 4.2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.box(sx * half, -2, sz * half, 1.0, H + 2, 1.0, YELLOW, { taper: 0.8 });
    if (!far) {
      b.beam([sx * half, 0.5, -half], [sx * half, H - 1, half], 0.4, 0.4, YELLOW_DARK);
      b.beam([sx * half, 0.5, half], [sx * half, H - 1, -half], 0.4, 0.4, YELLOW_DARK);
    }
  }
  b.box(0, H, 0, 2 * half + 1.4, 1.4, 2 * half + 1.4, YELLOW, { bottom: true });
  // slewing cab and machinery house, A-frame, counterweight
  b.cylinder(0, H + 1.4, 0, 2.4, 2.4, 1.0, YELLOW_DARK, { n: 10 });
  b.box(0, H + 2.4, 0.8, 5.2, 4.6, 8.0, YELLOW);
  b.box(0, H + 3.2, -3.6, 3.0, 2.6, 1.8, CAB, { emissive: [0.4, 0.33, 0.22] });
  b.box(0, H + 2.6, 5.4, 4.6, 2.6, 2.0, RUST);
  const apex = [0, H + 16, 2.2];
  for (const sx of [-1, 1]) b.beam([sx * 2.2, H + 7, 3.8], apex, 0.6, 0.6, YELLOW);
  // lattice jib rising over the water, held by a pendant from the A-frame
  const j0 = [0, H + 4, -3.2];
  const j1 = [0, H + 27, -30];
  const jw = 1.2;
  for (const sx of [-1, 1]) {
    b.beam([sx * jw, j0[1], j0[2]], [sx * 0.5, j1[1], j1[2]], 0.45, 0.45, YELLOW);
    b.beam([sx * jw, j0[1] + 1.6, j0[2] + 0.6], [sx * 0.5, j1[1] + 0.8, j1[2] + 0.2], 0.35, 0.35, YELLOW);
  }
  if (!far) {
    const n = 7;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const p = [0, j0[1] + (j1[1] - j0[1]) * t, j0[2] + (j1[2] - j0[2]) * t];
      const w = jw + (0.5 - jw) * t;
      b.beam([-w, p[1], p[2]], [w, p[1] + 1.4 * (1 - t * 0.5), p[2] + 0.5], 0.18, 0.18, YELLOW_DARK);
    }
  }
  b.tube(apex, [0, j1[1] + 0.8, j1[2]], 0.12, STEEL_DARK, { n: 3 });
  b.tube([0, j1[1], j1[2]], [0, j1[1] - 14, j1[2] - 0.5], 0.1, STEEL_DARK, { n: 3 });
  b.box(0, j1[1] - 15.4, j1[2] - 0.5, 1.2, 1.4, 1.2, STEEL_DARK); // hook block
  b.light(0, j1[1] + 1.4, j1[2], BEACON_RED, far ? 8 : 3.5, { kind: 'blink', period: 1.8 });
  b.light(0, apex[1] + 0.8, apex[2], BEACON_RED, far ? 6 : 3, { kind: 'blink', period: 1.8, phase: 0.5 });
  b.restore();
}

function shed(b, ctx, far) {
  const s = SHED;
  const g = ground(ctx, s.x, s.z);
  b.save().translate(s.x, g, s.z).rotateY(-QUAY);
  // open steel frame of the old machine shop: portal frames, ridge, roof over half of it
  for (let i = 0; i <= s.bays; i++) {
    const z = -s.len / 2 + (s.len * i) / s.bays;
    for (const sx of [-1, 1]) b.box(sx * s.w / 2, -1, z, 0.7, s.h + 1, 0.7, STEEL_DARK);
    b.beam([-s.w / 2, s.h, z], [0, s.h + 3.5, z], 0.6, 0.9, STEEL_DARK);
    b.beam([s.w / 2, s.h, z], [0, s.h + 3.5, z], 0.6, 0.9, STEEL_DARK);
  }
  for (const sx of [-1, 1]) b.beam([sx * s.w / 2, s.h, -s.len / 2], [sx * s.w / 2, s.h, s.len / 2], 0.5, 0.7, STEEL_DARK);
  // translucent-looking roof panels over the southern half
  const z0 = 0;
  const z1 = s.len / 2 + 0.6;
  for (const sx of [-1, 1]) {
    const e = [sx * (s.w / 2 + 0.8), s.h - 0.25];
    const r = [0, s.h + 3.5 + 0.45];
    b.quad([e[0], e[1], z0], [r[0], r[1], z0], [r[0], r[1], z1], [e[0], e[1], z1], 0x9aa7ad, { out: [sx, 3, 0], double: true });
  }
  if (!far) for (let i = 0; i < 4; i++) b.light(0, s.h - 0.6, -s.len / 2 + 6 + i * 14, WARM, 4);
  b.restore();
}

function construct(ctx, far) {
  const b = new Builder();
  b.ao = false;
  qSign(b, far);
  seabus(b, ctx, far);
  b.ao = true;
  crane(b, ctx, far);
  shed(b, ctx, far);
  b.bakeAO({ ground: 0, height: 5, base: 0.75 });
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1000,
  far: (ctx) => construct(ctx, true),
};

/** crane, shed and SeaBus are seated on terrain / sea level that may load after the model */
export function signature(ctx) {
  return ctx.world ? Math.round(ground(ctx, CRANE.x, CRANE.z)) + ',' + Math.round(ground(ctx, SHED.x, SHED.z)) : 'viewer';
}

export function colliders(ctx) {
  const out = [];
  const g = Math.max(ground(ctx, CRANE.x, CRANE.z), -ctx.groundY);
  const rot = -(QUAY + Math.PI);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * 4.2;
      const lz = sz * 4.2;
      out.push(...boxCollider(CRANE.x + lx * c + lz * s, CRANE.z - lx * s + lz * c, 1.0, 1.0, g - 2, g + 4, rot));
    }
  }
  const gs = ground(ctx, SHED.x, SHED.z);
  const r2 = -QUAY;
  const c2 = Math.cos(r2);
  const s2 = Math.sin(r2);
  for (let i = 0; i <= SHED.bays; i++) {
    const lz = -SHED.len / 2 + (SHED.len * i) / SHED.bays;
    for (const sx of [-1, 1]) {
      const lx = (sx * SHED.w) / 2;
      out.push(...boxCollider(SHED.x + lx * c2 + lz * s2, SHED.z - lx * s2 + lz * c2, 0.7, 0.7, gs - 1, gs + 4, r2));
    }
  }
  return out;
}

export const beacon = { x: MAST.x, y: MAST.top + 16, z: MAST.z };
