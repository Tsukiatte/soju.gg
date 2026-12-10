// Car-box collisions in the XZ plane (with a height-overlap test).
//
//   collideWalls(v, world, prevX, prevZ)   car vs static wall segments from world.obstacles().
//       Call it after every position sub-step; prevX/prevZ is the car origin before that sub-step
//       and decides which side of a wall the car belongs to, so a wall is never crossed even when
//       the box is found straddling it. Slides along walls (friction) with a little restitution.
//   collideDynamic(v, world)               car vs every item in the arrays of world.dynamic
//       (oriented box vs oriented box). Impulses are split by mass; items without onHit() are
//       treated as immovable (kinematic remote cars), others get onHit(impulse, point, vehicle).
//
// Both functions move the vehicle out of penetration, change v.vel / v.angVel and report through
// v._recordHit(kind, impulse, closingSpeed, x, y, z). `v` is a Vehicle (see vehicle.js): uses
// v.pos, v.com, v.vel, v.angVel, v.half, v.fwdX/fwdZ (unit heading in XZ), v.p.mass, v.p.Iyaw.
import * as THREE from 'three';

const WALL_RESTITUTION = 0.15;
const WALL_FRICTION = 0.3;
const CAR_RESTITUTION = 0.2;
const CAR_FRICTION = 0.25;
const BOUNCE_MIN_SPEED = 1.5; // m/s: below this contacts are perfectly inelastic (no jitter when leaning on a wall)
const STEP_HEIGHT = 0.3; // obstacles lower than this above the car's ground level are driven over
const MAX_PUSH = 0.8; // m per step of position correction against dynamic boxes
const DEFAULT_MASS = 1400;
const ARC_SPIN_INERTIA = 3; // arcade handling: yaw inertia multiplier used for collision impulses
const ARC_FRICTION_SCALE = 0.5; // arcade handling: share of the contact friction kept

const _segs = [];
const _imp = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _cA = [0, 0, 0, 0, 0, 0, 0, 0];
const _cB = [0, 0, 0, 0, 0, 0, 0, 0];

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/** Normal + friction impulse at world point (px, pz) with unit normal n pointing towards the car. */
function impulse(v, nX, nZ, px, pz, otherVx, otherVz, invMassOther, restitution, friction) {
  const m = v.p.mass;
  // arcade: the car resists being spun by hits and scrubs less speed along walls (glance off, no pinball)
  const arcade = v.handling === 'arcade';
  const I = v.p.Iyaw * (arcade ? ARC_SPIN_INERTIA : 1);
  if (arcade) friction *= ARC_FRICTION_SCALE;
  const rx = px - v.com.x;
  const rz = pz - v.com.z;
  let wy = v.angVel.y;
  const vn = (v.vel.x + wy * rz - otherVx) * nX + (v.vel.z - wy * rx - otherVz) * nZ;
  if (vn >= 0) return 0;
  const rn = rz * nX - rx * nZ;
  const e = -vn > BOUNCE_MIN_SPEED ? restitution : 0;
  const j = (-(1 + e) * vn) / (1 / m + (rn * rn) / I + invMassOther);
  v.vel.x += (j * nX) / m;
  v.vel.z += (j * nZ) / m;
  v.angVel.y += (rn * j) / I;
  // Coulomb friction along the surface
  const tX = -nZ;
  const tZ = nX;
  wy = v.angVel.y;
  const vt = (v.vel.x + wy * rz - otherVx) * tX + (v.vel.z - wy * rx - otherVz) * tZ;
  const rt = rz * tX - rx * tZ;
  const jt = clamp(-vt / (1 / m + (rt * rt) / I + invMassOther), -friction * j, friction * j);
  v.vel.x += (jt * tX) / m;
  v.vel.z += (jt * tZ) / m;
  v.angVel.y += (rt * jt) / I;
  _imp.set(-(j * nX + jt * tX), 0, -(j * nZ + jt * tZ)); // what the other body receives
  impulse.closing = -vn;
  return j;
}

function push(v, nX, nZ, d) {
  v.com.x += nX * d;
  v.com.z += nZ * d;
  v.pos.x += nX * d;
  v.pos.z += nZ * d;
}

function hitSegment(v, s, prevX, prevZ) {
  const fX = v.fwdX;
  const fZ = v.fwdZ;
  const rX = -fZ;
  const rZ = fX;
  const cx = v.pos.x;
  const cz = v.pos.z;
  const hx = v.half.x;
  const hz = v.half.z;
  // segment end points in the box frame (x along right, z along forward)
  const ax = (s.x1 - cx) * rX + (s.z1 - cz) * rZ;
  const az = (s.x1 - cx) * fX + (s.z1 - cz) * fZ;
  const bx = (s.x2 - cx) * rX + (s.z2 - cz) * rZ;
  const bz = (s.x2 - cx) * fX + (s.z2 - cz) * fZ;
  const minx = ax < bx ? ax : bx;
  const maxx = ax < bx ? bx : ax;
  const minz = az < bz ? az : bz;
  const maxz = az < bz ? bz : az;
  if (minx > hx || maxx < -hx || minz > hz || maxz < -hz) return false;

  let wx = s.x2 - s.x1;
  let wz = s.z2 - s.z1;
  const len = Math.sqrt(wx * wx + wz * wz);
  if (len < 1e-4) return false;
  wx /= len;
  wz /= len;
  let nX = -wz;
  let nZ = wx;
  if ((prevX - s.x1) * nX + (prevZ - s.z1) * nZ < 0) {
    nX = -nX;
    nZ = -nZ;
  }
  const d = (cx - s.x1) * nX + (cz - s.z1) * nZ; // centre distance on the car's side (negative if it crossed)
  const nlx = nX * rX + nZ * rZ;
  const nlz = nX * fX + nZ * fZ;
  const penN = hx * Math.abs(nlx) + hz * Math.abs(nlz) - d;
  if (penN <= 0) return false;
  const penXp = maxx + hx; // move the box towards +x (right) by this much to clear the segment
  const penXm = hx - minx;
  const penZp = maxz + hz;
  const penZm = hz - minz;
  const penX = penXp < penXm ? penXp : penXm;
  const penZ = penZp < penZm ? penZp : penZm;

  let pen;
  let px;
  let pz;
  if (penN <= penX && penN <= penZ) {
    // face contact: average of the deepest corners, clipped to the segment
    pen = penN;
    let deepest = -Infinity;
    let sx = 0;
    let sz = 0;
    let cnt = 0;
    for (let i = 0; i < 4; i++) {
      const lx = i & 1 ? hx : -hx;
      const lz = i & 2 ? hz : -hz;
      const wxp = cx + rX * lx + fX * lz;
      const wzp = cz + rZ * lx + fZ * lz;
      const depth = -((wxp - s.x1) * nX + (wzp - s.z1) * nZ);
      if (depth > deepest + 0.05) {
        deepest = depth;
        sx = wxp;
        sz = wzp;
        cnt = 1;
      } else if (depth > deepest - 0.05) {
        sx += wxp;
        sz += wzp;
        cnt++;
      }
    }
    sx /= cnt;
    sz /= cnt;
    const t = clamp((sx - s.x1) * wx + (sz - s.z1) * wz, 0, len);
    px = s.x1 + wx * t;
    pz = s.z1 + wz * t;
  } else {
    // a wall end pokes into the side / nose of the box: push along the box axis
    let lx = 0;
    let lz = 0;
    let useA;
    if (penX < penZ) {
      pen = penX;
      lx = penXp < penXm ? 1 : -1;
      useA = lx > 0 ? ax > bx : ax < bx;
    } else {
      pen = penZ;
      lz = penZp < penZm ? 1 : -1;
      useA = lz > 0 ? az > bz : az < bz;
    }
    nX = rX * lx + fX * lz;
    nZ = rZ * lx + fZ * lz;
    px = useA ? s.x1 : s.x2;
    pz = useA ? s.z1 : s.z2;
  }
  const j = impulse(v, nX, nZ, px, pz, 0, 0, 0, WALL_RESTITUTION, WALL_FRICTION);
  push(v, nX, nZ, pen);
  if (j > 0) v._recordHit(s.kind === 'barrier' ? 'barrier' : 'wall', j, impulse.closing, px, v.com.y, pz);
  return true;
}

/** Car vs static wall segments. Returns the number of segments touched. */
export function collideWalls(v, world, prevX, prevZ) {
  const reach = Math.sqrt(v.half.x * v.half.x + v.half.z * v.half.z) + 0.5;
  const cx = v.pos.x;
  const cz = v.pos.z;
  const n = world.obstacles(cx - reach, cz - reach, cx + reach, cz + reach, _segs) | 0;
  if (n <= 0) return 0;
  const yLo = v.pos.y + STEP_HEIGHT;
  const yHi = v.pos.y + v.half.y * 2;
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const s = _segs[i];
    if (!s) continue;
    if (s.y1 !== undefined && (s.y1 < yLo || s.y0 > yHi)) continue;
    if (hitSegment(v, s, prevX, prevZ)) hits++;
  }
  return hits;
}

function corners(out, cx, cz, fX, fZ, hx, hz) {
  const rX = -fZ;
  const rZ = fX;
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? hx : -hx;
    const lz = i & 2 ? hz : -hz;
    out[i * 2] = cx + rX * lx + fX * lz;
    out[i * 2 + 1] = cz + rZ * lx + fZ * lz;
  }
}

function boxBox(v, o) {
  const ax = v.pos.x;
  const az = v.pos.z;
  const afX = v.fwdX;
  const afZ = v.fwdZ;
  const ahx = v.half.x;
  const ahz = v.half.z;
  const yaw = o.yaw ?? 0;
  const bfX = Math.sin(yaw);
  const bfZ = -Math.cos(yaw);
  const bhx = o.half.x;
  const bhz = o.half.z;
  const dx = o.pos.x - ax;
  const dz = o.pos.z - az;
  let best = Infinity;
  let nX = 0;
  let nZ = 0;
  for (let k = 0; k < 4; k++) {
    // axes: A right, A forward, B right, B forward
    const lX = k === 0 ? -afZ : k === 1 ? afX : k === 2 ? -bfZ : bfX;
    const lZ = k === 0 ? afX : k === 1 ? afZ : k === 2 ? bfX : bfZ;
    const ra = ahx * Math.abs(-afZ * lX + afX * lZ) + ahz * Math.abs(afX * lX + afZ * lZ);
    const rb = bhx * Math.abs(-bfZ * lX + bfX * lZ) + bhz * Math.abs(bfX * lX + bfZ * lZ);
    const dist = dx * lX + dz * lZ;
    const overlap = ra + rb - Math.abs(dist);
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      const sgn = dist > 0 ? -1 : 1; // push A away from B
      nX = lX * sgn;
      nZ = lZ * sgn;
    }
  }
  // contact point: average of the corners of each box that lie inside the other
  corners(_cA, ax, az, afX, afZ, ahx, ahz);
  corners(_cB, o.pos.x, o.pos.z, bfX, bfZ, bhx, bhz);
  let px = 0;
  let pz = 0;
  let cnt = 0;
  const eps = 0.02;
  for (let i = 0; i < 4; i++) {
    let qx = _cA[i * 2] - o.pos.x;
    let qz = _cA[i * 2 + 1] - o.pos.z;
    if (Math.abs(-bfZ * qx + bfX * qz) <= bhx + eps && Math.abs(bfX * qx + bfZ * qz) <= bhz + eps) {
      px += _cA[i * 2];
      pz += _cA[i * 2 + 1];
      cnt++;
    }
    qx = _cB[i * 2] - ax;
    qz = _cB[i * 2 + 1] - az;
    if (Math.abs(-afZ * qx + afX * qz) <= ahx + eps && Math.abs(afX * qx + afZ * qz) <= ahz + eps) {
      px += _cB[i * 2];
      pz += _cB[i * 2 + 1];
      cnt++;
    }
  }
  if (cnt) {
    px /= cnt;
    pz /= cnt;
  } else {
    px = ax + dx * 0.5;
    pz = az + dz * 0.5;
  }
  let ovx = 0;
  let ovz = 0;
  if (o.vel) {
    ovx = o.vel.x;
    ovz = o.vel.z;
  } else if (o.speed) {
    ovx = bfX * o.speed;
    ovz = bfZ * o.speed;
  }
  const movable = typeof o.onHit === 'function';
  const invM = movable ? 1 / (o.mass > 0 ? o.mass : DEFAULT_MASS) : 0;
  const j = impulse(v, nX, nZ, px, pz, ovx, ovz, invM, CAR_RESTITUTION, CAR_FRICTION);
  push(v, nX, nZ, best < MAX_PUSH ? best : MAX_PUSH);
  if (j > 0) {
    const y = v.com.y;
    if (movable) o.onHit(_imp, _pt.set(px, y, pz), v);
    v._recordHit(o.kind || 'traffic', j, impulse.closing, px, y, pz, o);
  }
  return true;
}

/** Car vs moving boxes (traffic, remote players, racers, props). Returns the number of boxes touched. */
export function collideDynamic(v, world) {
  const lists = world.dynamic;
  if (!lists || lists.length === 0) return 0;
  const myR = Math.sqrt(v.half.x * v.half.x + v.half.z * v.half.z);
  const tall = 2 * v.half.y;
  let hits = 0;
  for (let a = 0; a < lists.length; a++) {
    const list = lists[a];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o || o === v || !o.pos || !o.half) continue;
      const dx = o.pos.x - v.pos.x;
      const dz = o.pos.z - v.pos.z;
      const rr = myR + Math.sqrt(o.half.x * o.half.x + o.half.z * o.half.z);
      if (dx * dx + dz * dz > rr * rr) continue;
      if (Math.abs(o.pos.y - v.pos.y) > tall + 2 * o.half.y) continue; // different deck / level
      // two simulated Vehicles would both resolve the pair: the lower id does it for both
      if (o.isVehicle && o.collidesDynamic && !o.frozen && o.id < v.id) continue;
      if (boxBox(v, o)) hits++;
    }
  }
  return hits;
}
