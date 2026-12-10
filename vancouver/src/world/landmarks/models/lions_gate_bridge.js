// Lions Gate Bridge (1938): suspension-bridge superstructure. Bridge exemplar (about 2,000 triangles,
// far LOD about 500, or about 700 when it has to draw its own deck).
//
// The DECK is drawn by the roads system; this model adds what stands on and hangs over it:
// two 111 m X-braced steel towers on concrete piers, the two main cables (472 m main span, 187 m
// side spans), suspenders, the edge girders the suspenders carry, cable bents, the cable light
// string and the red tower beacons. Everything is positioned on the real deck read from the road
// data (kit.bridgeDeck); without road data (viewer, ?only=landmarks) a plain deck is drawn too.
//
// Frame: `yaw = 'data'`, so local -Z runs along the bridge towards the North Shore (bearing 31 deg),
// +X is to the right of that. "Station" s = metres from mid-span towards the north: z = -s.
import { Builder, bridgeDeck, boxCollider } from '../kit.js';

export const id = 'lions_gate_bridge';
export const yaw = 'data';

const GREEN = 0x3c6a57;
const GREEN_DARK = 0x2b4d40;
const CABLE = 0x587d6d;
const CONCRETE = 0x9d9c96;
const ASPHALT = 0x3d3f43;
const NECKLACE = [1.0, 0.92, 0.72];
const BEACON_RED = [1.0, 0.12, 0.08];

const TOWER_S = 236; // m from mid-span to a tower: 472 m main span
const SIDE_SPAN = 187;
const TOWER_TOP = 111; // m above the water
const DECK_Y = 61; // fallback deck height above the water at mid-span
const MAIN_PANELS = 26; // suspender spacing about 18 m (the real one is closer; this reads right at PS2 resolution)
const SIDE_PANELS = 10;
const SLAB_OUT = 2.3; // roads-system deck slab beyond the carriageway edge: 2.0 m sidewalk + 0.3 m barrier
const LEG_W = 2.0; // tower leg, across the bridge
const LEG_D = 3.4; // tower leg, along the bridge
const PORTAL_CLEAR = 9; // m of headroom over the road under the lowest tower strut
const CABLE_CLEAR = 2.6; // main cable above the deck at mid-span

function layout(ctx) {
  const sea = -ctx.groundY; // local y of the water plane
  const deck = bridgeDeck(ctx, {
    names: ['lions gate'], length: 2 * (TOWER_S + SIDE_SPAN) + 54, corridor: 30, fallbackWidth: 11.25,
    fallbackY: (s) => sea + DECK_Y - Math.max(0, Math.abs(s) - 200) * 0.04,
  });
  const station = (name, fallback) => {
    const p = ctx.part(name);
    return p ? -p[1] : fallback; // local z = -s
  };
  const sS = station('south_tower', -TOWER_S);
  const sN = station('north_tower', TOWER_S);
  const half = deck.width / 2 + SLAB_OUT; // edge of the deck slab
  const H = half + 0.35 + LEG_W / 2; // cable planes / tower legs: just outside the slab
  const C = (s) => deck.at(s);
  /** local point at station s, `off` metres right of the deck centreline, height y */
  const P = (s, off, y) => [C(s).x + off, y, -s];
  const top = sea + TOWER_TOP;
  const saddle = top - 1.2;
  const low = C(0).y + CABLE_CLEAR;
  const mid = (sS + sN) / 2;
  const cableY = (s) => {
    if (s >= sS && s <= sN) {
      const u = (s - mid) / ((sN - sS) / 2);
      return low + (saddle - low) * u * u;
    }
    const end = s < sS ? sS - SIDE_SPAN : sN + SIDE_SPAN;
    const tower = s < sS ? sS : sN;
    const u = Math.min(1, Math.abs(s - tower) / SIDE_SPAN); // 0 at the tower, 1 at the anchorage
    const yEnd = C(end).y + 0.6;
    return saddle + (yEnd - saddle) * u - 4 * 5.5 * u * (1 - u); // straight run with 5.5 m of sag
  };
  const stations = [];
  for (let i = 0; i <= SIDE_PANELS; i++) stations.push(sS - SIDE_SPAN + (SIDE_SPAN * i) / SIDE_PANELS);
  for (let i = 1; i <= MAIN_PANELS; i++) stations.push(sS + ((sN - sS) * i) / MAIN_PANELS);
  for (let i = 1; i <= SIDE_PANELS; i++) stations.push(sN + (SIDE_SPAN * i) / SIDE_PANELS);
  return { deck, sea, sS, sN, half, H, C, P, top, saddle, cableY, stations };
}

function tower(b, L, ctx, s, far) {
  const { H, top, sea } = L;
  const c = L.C(s);
  const yd = c.y;
  const ground = Math.max(sea, ctx.heightAt(c.x, -s));
  const pierTop = ground + 4.5;
  b.save().translate(c.x, 0, -s);
  // concrete pier (down into the sea bed / rock)
  b.box(0, ground - 7, 0, 2 * H + 7, pierTop - ground + 7, 9, CONCRETE, { taper: [0.94, 0.8] });
  // legs
  for (const sx of [-1, 1]) {
    b.box(sx * H, pierTop, 0, LEG_W, top - pierTop, LEG_D, GREEN, { taper: [0.86, 0.6] });
  }
  // struts: below the deck, the deck beam, the portal, upper tiers, the cap
  const inner = H - LEG_W / 2 + 0.15;
  const strut = (y, h, d) => b.box(0, y - h / 2, 0, 2 * inner, h, d, GREEN_DARK, { bottom: true });
  const yDeckBeam = yd - 2.4;
  const yPortal = yd + PORTAL_CLEAR;
  const yCap = top - 3.2;
  const below = far ? 1 : 3;
  const above = far ? 1 : 3;
  const tiers = [];
  for (let i = 0; i <= below; i++) tiers.push(pierTop + 1.2 + ((yDeckBeam - pierTop - 1.2) * i) / below);
  const upper = [];
  for (let i = 0; i <= above; i++) upper.push(yPortal + ((yCap - yPortal) * i) / above);
  for (let i = 1; i < tiers.length; i++) strut(tiers[i], i === tiers.length - 1 ? 2.2 : 1.1, i === tiers.length - 1 ? 2.6 : 1.4);
  for (let i = 0; i < upper.length; i++) strut(upper[i], i === upper.length - 1 ? 3.0 : 1.2, i === upper.length - 1 ? 2.4 : 1.4);
  // X-bracing between the struts
  const brace = (y0, y1) => {
    const o = { up: [0, 0, 1] };
    b.beam([-inner, y0, 0], [inner, y1, 0], 0.62, 0.62, GREEN, o);
    b.beam([inner, y0, 0], [-inner, y1, 0], 0.62, 0.62, GREEN, o);
  };
  for (let i = 0; i < tiers.length - 1; i++) brace(tiers[i] + 0.6, tiers[i + 1] - 0.9);
  for (let i = 0; i < upper.length - 1; i++) brace(upper[i] + 0.7, upper[i + 1] - 0.9);
  // saddles and aircraft warning lights on the leg tops
  for (const sx of [-1, 1]) {
    if (!far) b.box(sx * H, top, 0, LEG_W * 0.9, 0.9, LEG_D * 0.7, GREEN_DARK);
    b.light(sx * H, top + 1.6, 0, BEACON_RED, far ? 7 : 4.5, { kind: 'blink', period: 2.2, phase: s > 0 ? 0.5 : 0 });
  }
  b.restore();
  return { x: c.x, z: -s, pierTop, ground };
}

function construct(ctx, far) {
  const L = layout(ctx);
  const { deck, H, P, C, stations, cableY, sS, sN } = L;
  const b = new Builder();
  b.ao = false; // AO towards "the ground" means nothing 60 m over the water

  tower(b, L, ctx, sS, far);
  tower(b, L, ctx, sN, far);

  // main cables + suspenders + the light string
  const step = far ? 2 : 1;
  const isTower = (s) => Math.abs(s - sS) < 0.01 || Math.abs(s - sN) < 0.01;
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i < stations.length; i += step) {
      const s = stations[i];
      const p = P(s, side * H, cableY(s));
      if (prev) b.tube(prev, p, far ? 0.55 : 0.34, CABLE, { n: 3 });
      prev = p;
      const yDeck = C(s).y - 0.3;
      if (!far && !isTower(s) && p[1] - yDeck > 1.5) b.tube([p[0], yDeck, p[2]], p, 0.085, CABLE, { n: 3 });
      if (!isTower(s) && (!far || i % 4 === 0)) b.light(p[0], p[1] + 0.7, p[2], NECKLACE, far ? 6 : 2.6);
    }
  }

  // edge girders that carry the suspenders (outside the deck barrier, under the cables)
  const g = [];
  for (let i = 0; i < stations.length; i += 2) g.push([C(stations[i]).x, C(stations[i]).y, -stations[i]]);
  if (!far) {
    for (const side of [-1, 1]) {
      const t0 = side * (L.half - 0.25);
      const t1 = side * (H + 0.45);
      b.strip(g, Math.min(t0, t1), Math.max(t0, t1), -3.1, -0.14, GREEN_DARK, { top: GREEN, caps: true });
    }
  }

  // cable bents / anchor blocks at the ends of the side spans
  for (const s of [stations[0], stations[stations.length - 1]]) {
    const c = C(s);
    const ground = Math.max(L.sea, ctx.heightAt(c.x, -s));
    const tall = c.y - ground > 14;
    for (const side of [-1, 1]) {
      if (tall) b.box(c.x + side * H, ground - 2, -s, 1.5, c.y - ground + 2.9, 2.4, GREEN, { taper: [0.9, 0.8] });
      else b.box(c.x + side * H, ground - 3, -s, 3.4, c.y - ground + 3.9, 7, CONCRETE);
    }
    if (tall && !far) {
      const inner = H - 0.6;
      const o = { up: [0, 0, 1] };
      const y1 = c.y - 3.4;
      const yMid = (ground + y1) / 2;
      b.box(c.x, y1 - 0.5, -s, 2 * inner, 1.0, 1.4, GREEN_DARK, { bottom: true });
      b.box(c.x, yMid - 0.5, -s, 2 * inner, 1.0, 1.2, GREEN_DARK, { bottom: true });
      for (const [a, e] of [[ground + 1, yMid - 0.8], [yMid + 0.8, y1 - 0.8]]) {
        b.beam([c.x - inner, a, -s], [c.x + inner, e, -s], 0.5, 0.5, GREEN, o);
        b.beam([c.x + inner, a, -s], [c.x - inner, e, -s], 0.5, 0.5, GREEN, o);
      }
    }
  }

  // no road data: draw a plain deck so the bridge is whole (viewer, ?only=landmarks, or seen from
  // so far away that the road blocks under it are not loaded). The far version sits 0.4 m low and
  // 1 m narrower, so it can never z-fight with a deck the roads system may still be drawing.
  if (deck.source === 'fallback') {
    const d = [];
    for (let i = 0; i < stations.length; i += step) d.push([C(stations[i]).x, C(stations[i]).y, -stations[i]]);
    const drop = far ? 0.4 : 0;
    const inset = far ? 1 : 0;
    b.strip(d, -L.half + inset, L.half - inset, -1.0 - drop, -drop, CONCRETE, { top: ASPHALT, caps: true });
    if (!far) {
      for (const side of [-1, 1]) {
        const e = side * (L.half - 0.15);
        b.strip(d, Math.min(e, e - side * 0.3), Math.max(e, e - side * 0.3), 0, 1.05, CONCRETE, { faces: 'tlr' });
      }
    }
  }
  return b.toObject(far ? id + ':far' : id);
}

export function build(ctx) {
  return construct(ctx, false);
}

export const lod = {
  distance: 1300,
  far: (ctx) => construct(ctx, true),
};

/** rebuilt by the landmark system when this changes: the road data arrives after the landmark */
export function signature(ctx) {
  const d = bridgeDeck(ctx, { names: ['lions gate'], length: 2 * (TOWER_S + SIDE_SPAN) + 54, corridor: 30 });
  return d.source + ':' + Math.round(d.coverage * 25);
}

export function colliders(ctx) {
  const L = layout(ctx);
  const out = [];
  for (const s of [L.sS, L.sN]) {
    const c = L.C(s);
    const ground = Math.max(L.sea, ctx.heightAt(c.x, -s));
    out.push(...boxCollider(c.x, -s, 2 * L.H + 7, 9, ground - 7, ground + 4.5)); // pier
    for (const sx of [-1, 1]) out.push(...boxCollider(c.x + sx * L.H, -s, LEG_W, LEG_D, ground + 4.5, L.top));
  }
  return out;
}
