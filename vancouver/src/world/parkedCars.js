// System 'parkedLots': parked cars in parking lots near the camera.
// Source: streamed road edges of class 6 (service) that are not straight back lanes, i.e. mall / lot
// parking aisles. Perpendicular stalls 2.6 m apart on both sides, seeded per edge id so layouts are
// stable. Drawn as two InstancedMeshes (body + cabin) at CAR_DRAW_SCALE, capped at MAX instances.
// No colliders (visual only).
import * as THREE from 'three';
import { CAR_DRAW_SCALE } from '../vehicle/carFactory.js';

const MAX = 400;
const RADIUS = 250;
const STALL = 2.6;
const SETBACK = 5.2; // aisle centre line to stall centre
const REBUILD_MOVE = 40; // camera metres before re-placing
const LANE_MIN_LEN = 60, LANE_STRAIGHT = 0.97;
const COLORS = [0xd8d8d8, 0x202224, 0x8a8f96, 0xf2f2f0, 0x9a1b1b, 0x1d3f7a, 0x2f4a33, 0x6b6f74, 0xc9b28a];

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function isLotAisle(e) {
  if (!e || e.cls !== 6 || !e.pts || e.pts.length < 6) return false;
  const p = e.pts, n = p.length / 3;
  const chord = Math.hypot(p[(n - 1) * 3] - p[0], p[(n - 1) * 3 + 2] - p[2]);
  const len = e.len || chord;
  return !(len > LANE_MIN_LEN && chord / len >= LANE_STRAIGHT); // back lanes excluded
}

class ParkedLots {
  constructor(game) {
    this.game = game;
    this.lastX = Infinity; this.lastZ = Infinity;
    this.count = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(CAR_DRAW_SCALE, CAR_DRAW_SCALE, CAR_DRAW_SCALE);
    this._y = new THREE.Vector3(0, 1, 0); this._g = {}; this._c = new THREE.Color();
    const body = new THREE.BoxGeometry(1.85, 0.75, 4.5); body.translate(0, 0.62, 0);
    const cabin = new THREE.BoxGeometry(1.6, 0.6, 2.3); cabin.translate(0, 1.28, -0.2);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const glass = new THREE.MeshLambertMaterial({ color: 0x8c96a0 });
    this.body = new THREE.InstancedMesh(body, mat, MAX);
    this.cabin = new THREE.InstancedMesh(cabin, glass, MAX);
    for (const m of [this.body, this.cabin]) { m.count = 0; m.frustumCulled = false; m.name = 'parkedLots'; }
    this.body.setColorAt(0, this._c.set(0xffffff));
    game.scene.add(this.body); game.scene.add(this.cabin);
  }

  update() {
    const g = this.game, cam = g.camera, roads = g.world && g.world.roads;
    if (!cam || !roads || !roads.edges) return;
    const cx = cam.position.x, cz = cam.position.z;
    if (Math.hypot(cx - this.lastX, cz - this.lastZ) < REBUILD_MOVE && this.count > 0) return;
    this.lastX = cx; this.lastZ = cz;
    this.rebuild(cx, cz, roads);
  }

  rebuild(cx, cz, roads) {
    const world = this.game.world;
    let n = 0;
    const r2 = RADIUS * RADIUS;
    for (const e of roads.edges.values()) {
      if (n >= MAX) break;
      if (!isLotAisle(e)) continue;
      const p = e.pts, pc = p.length / 3;
      const rnd = rng((e.id * 2654435761) ^ 0x5a17);
      const fill = 0.35 + rnd() * 0.4;
      let run = 0;
      for (let i = 0; i + 1 < pc && n < MAX; i++) {
        const ax = p[i * 3], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
        if (L < STALL) continue;
        const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
        const stalls = Math.floor((L - 2) / STALL);
        for (let k = 0; k < stalls && n < MAX; k++) {
          const t = 1 + (k + 0.5) * STALL;
          const mx = ax + ux * t, mz = az + uz * t;
          for (let side = -1; side <= 1 && n < MAX; side += 2) {
            const roll = rnd(), flip = rnd(), col = rnd();
            if (run > 0) { run--; continue; }
            if (roll > fill) { if (roll > 0.97) run = 3 + Math.floor(rnd() * 5); continue; }
            const x = mx + nx * SETBACK * side, z = mz + nz * SETBACK * side;
            if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > r2) continue;
            let y = 0;
            try { world.ground(x, z, undefined, this._g); y = this._g.y; } catch { continue; }
            if (this._g.edge && this._g.edge !== e) continue; // on another road
            if (!Number.isFinite(y)) continue;
            const yaw = Math.atan2(nx * side, nz * side) + (flip < 0.5 ? Math.PI : 0);
            this._q.setFromAxisAngle(this._y, yaw);
            this._p.set(x, y, z);
            this._m.compose(this._p, this._q, this._s);
            this.body.setMatrixAt(n, this._m); this.cabin.setMatrixAt(n, this._m);
            this.body.setColorAt(n, this._c.set(COLORS[Math.floor(col * COLORS.length)]));
            n++;
          }
        }
      }
    }
    this.count = n;
    this.body.count = n; this.cabin.count = n;
    this.body.instanceMatrix.needsUpdate = true; this.cabin.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }
}

export function create(game) {
  const sys = new ParkedLots(game);
  return { update: (dt) => sys.update(dt), get count() { return sys.count; }, impl: sys };
}
