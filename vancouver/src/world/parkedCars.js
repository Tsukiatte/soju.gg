// System 'parkedLots': parked cars in parking lots near the camera.
// Source: streamed road edges of class 6 (service) that are not straight back lanes, i.e. mall / lot
// parking aisles. Perpendicular stalls 2.6 m apart on both sides, seeded per edge id so layouts are
// stable; every car's rear end is pulled up to the same line so rows look neat.
// Models: the traffic roster's LOD1 geometry (carFactory.buildCarLod1Geometry), one InstancedMesh per
// type with the traffic body shader (lamps off) for the NEAR_CAP nearest cars, one 24-triangle box batch for
// the rest and one instanced blob-shadow batch: <= 8 draw calls, ~60k triangles at 400 cars.
// A stall is skipped when the car box touches a building wall or lies inside a footprint, is on water,
// on another road / its sidewalk, or overlaps a kerb-parked car of the props system or another lot car.
// Colliders: world.colliderProviders entry (four wall segments per car, like props.js).
// Everything is recomputed only after the camera moved REBUILD_MOVE metres; nothing allocates per frame.
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';
import { CAR_DRAW_SCALE } from '../vehicle/carFactory.js';
import { LC } from '../core/config.js';
import { T } from './props/placement.js';

const MAX = 400;
const RADIUS = 250;
const STALL = 2.6;
const STALL_BACK = 7.5; // aisle centre line to the back line of the stall
const BACK_GAP = 0.35; // car rear end to the stall back line
const REBUILD_MOVE = 40; // camera metres before re-placing
const LANE_MIN_LEN = 60, LANE_STRAIGHT = 0.97;
const END_CLEAR = 7.5; // no stalls this close (arclength) to either end of an aisle: junction mouths, cross aisles
const SNAP_DEG = 12; // segments this close to the aisle's main direction use the main direction
const ORIGIN_GRID = 256;
const SHADOW_LIFT = 0.035;
const WALL_MARGIN = 0.3; // car box grown by this much for the building test
const RAY_LEN = 80; // inside-footprint test: +x ray length
const MAX_SEGS = 6000;
const H_SCALE = CAR_DRAW_SCALE;
const NEAR_CAP = 95; // nearest cars drawn with the LOD1 models (~560 triangles each); the rest as 24-triangle boxes
const RETRY_S = 2; // re-place (throttled) while the road stream around the camera is still changing
// ordinary cars of the traffic roster and their share of the lot
const TYPES = [
  ['compact-suv', 28], ['compact-sedan', 24], ['midsize-sedan', 16], ['fullsize-suv', 10], ['minivan', 11], ['pickup-truck', 11],
];

const BODY_VS = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
${GLSL.env}
attribute vec3 color;
attribute vec4 aParams;
attribute vec4 aLamp;
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  vec4 lp = instanceMatrix * vec4(position, 1.0);
  vec3 N = normalize(mat3(instanceMatrix) * normal);
  vec4 wp = modelMatrix * lp;
  vWorldPos = wp.xyz;
  vec3 V = normalize(cameraPosition - wp.xyz);
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  float isPaint = step(0.5, aParams.x);
  vec3 paint = vec3(0.82, 0.83, 0.85);
  #ifdef USE_INSTANCING_COLOR
    if (aParams.x < 1.5) paint = instanceColor;
  #endif
  vec3 albedo = mix(color, paint * color, isPaint);
  float envK = mix(aParams.y * 0.12, 0.12, isPaint);
  float freK = mix(aParams.y * 0.8, 0.5, isPaint);
  float specK = mix((1.0 - aParams.w) * 0.6 * step(0.01, aParams.y), 0.9, isPaint);
  float specP = mix(48.0, 34.0, isPaint);
  float sun = pow(max(dot(R, uSunDir), 0.0), specP) * specK;
  vec3 c = albedo * vsLight(N) * 0.8 + vsEnv(R) * (envK + freK * fres) + uSunColor * sun;
  int ch = int(aParams.z + 0.5);
  if (ch > 0) {
    float on = ch == 1 ? aLamp.x : ch == 2 ? aLamp.y : ch == 4 ? aLamp.z : ch == 5 ? aLamp.w : 0.0;
    vec3 lc = ch == 1 ? vec3(1.0, 0.94, 0.8) : ch == 2 ? vec3(1.0, 0.06, 0.03) : ch == 3 ? vec3(0.95) : vec3(1.0, 0.48, 0.04);
    c += lc * on * 1.25;
  }
  vColor = c;
  gl_Position = projectionMatrix * (viewMatrix * wp);
}`;

const BODY_FS = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
varying vec3 vColor;
varying vec3 vWorldPos;
void main() {
  gl_FragColor = vec4(vsApplyFog(vColor, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

const SHADOW_VS = /* glsl */ `
varying vec2 vUv;
varying float vFade;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * (instanceMatrix * vec4(position, 1.0));
  vFade = 1.0 - smoothstep(200.0, 260.0, distance(wp.xyz, cameraPosition));
  gl_Position = projectionMatrix * (viewMatrix * wp);
}`;

const SHADOW_FS = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
varying float vFade;
void main() {
  vec2 d = abs(vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.5, 1.0, d.x)) * (1.0 - smoothstep(0.62, 1.0, d.y));
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * uOpacity * vFade);
}`;

/** Unit two-box car (body + glass cabin) with the attributes of the LOD1 meshes; scaled per instance. */
function buildFarGeometry() {
  const pos = [], nor = [], col = [], par = [], idx = [];
  const add = (geo, rgb, p) => {
    const b = pos.length / 3;
    const ga = geo.getAttribute('position'), na = geo.getAttribute('normal');
    for (let i = 0; i < ga.count; i++) {
      pos.push(ga.getX(i), ga.getY(i), ga.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      col.push(rgb[0], rgb[1], rgb[2]);
      par.push(p[0], p[1], p[2], p[3]);
    }
    const ix = geo.index.array;
    for (let i = 0; i < ix.length; i++) idx.push(b + ix[i]);
    geo.dispose();
  };
  const body = new THREE.BoxGeometry(1, 0.5, 1); body.translate(0, 0.32, 0);
  const cabin = new THREE.BoxGeometry(0.84, 0.43, 0.52); cabin.translate(0, 0.785, 0.03);
  add(body, [1, 1, 1], [1, 0.5, 0, 0]);
  add(cabin, [0.08, 0.1, 0.12], [0, 0.9, 0, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aParams', new THREE.Float32BufferAttribute(par, 4));
  g.setIndex(idx);
  return g;
}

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

/** Segment (ax,az)-(bx,bz) against the box |u| <= hl, |v| <= hw of a frame at (cx,cz) with forward (fx,fz). */
function segHitsBox(ax, az, bx, bz, cx, cz, fx, fz, hl, hw) {
  const rx = -fz, rz = fx;
  const au = (ax - cx) * fx + (az - cz) * fz, av = (ax - cx) * rx + (az - cz) * rz;
  const bu = (bx - cx) * fx + (bz - cz) * fz, bv = (bx - cx) * rx + (bz - cz) * rz;
  let t0 = 0, t1 = 1;
  const du = bu - au, dv = bv - av;
  const p = [-du, du, -dv, dv], q = [au + hl, hl - au, av + hw, hw - av];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}

/** Oriented boxes A and B (centre, forward unit, half length, half width) overlap in XZ (SAT). */
function boxesOverlap(ax, az, afx, afz, ahl, ahw, bx, bz, bfx, bfz, bhl, bhw) {
  const dx = bx - ax, dz = bz - az;
  const axes = [afx, afz, -afz, afx, bfx, bfz, -bfz, bfx];
  for (let k = 0; k < 8; k += 2) {
    const ux = axes[k], uz = axes[k + 1];
    const ra = ahl * Math.abs(afx * ux + afz * uz) + ahw * Math.abs(-afz * ux + afx * uz);
    const rb = bhl * Math.abs(bfx * ux + bfz * uz) + bhw * Math.abs(-bfz * ux + bfx * uz);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}

class ParkedLots {
  constructor(game) {
    this.game = game;
    this.lastX = Infinity; this.lastZ = Infinity;
    this.count = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    this.skipped = { building: 0, water: 0, road: 0, kerb: 0, overlap: 0 };
    this.types = [];
    this.ready = false;
    this.group = new THREE.Group();
    this.group.name = 'parkedLots';
    game.scene.add(this.group);
    // placed cars: x, z, y, fx, fz, hl, hw, h (8 floats each)
    this.cars = new Float32Array(MAX * 8);
    this._segs = [];
    this._near = [];
    this._edges = [];
    this._g = {};
    this._c = new THREE.Color();

    this.bodyMaterial = new THREE.ShaderMaterial({ uniforms: { ...sharedUniforms }, vertexShader: BODY_VS, fragmentShader: BODY_FS });
    this.bodyMaterial.name = 'parkedLotsBody';
    this.lampOff = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); // lamps off: zeros

    const quad = new THREE.PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0.5 } },
      vertexShader: SHADOW_VS,
      fragmentShader: SHADOW_FS,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.shadowMaterial.name = 'parkedLotsShadow';
    this.shadows = new THREE.InstancedMesh(quad, this.shadowMaterial, MAX);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 2;
    this.shadows.count = 0;
    this.shadows.visible = false;
    this.shadows.name = 'parkedLotsShadows';
    this.group.add(this.shadows);

    this.provider = { queryObstacles: (a, b, c, d, out, n) => this.queryObstacles(a, b, c, d, out, n) };
    if (game.world && game.world.colliderProviders) game.world.colliderProviders.push(this.provider);
    this._load();
  }

  async _load() {
    let specs = null, build = null;
    try {
      const m = await import('../vehicle/cars/index.js');
      specs = m.TRAFFIC;
      const f = await import('../vehicle/carFactory.js');
      build = f.buildCarLod1Geometry;
    } catch (err) {
      console.warn('[parkedLots] car models unavailable', err);
      return;
    }
    if (!Array.isArray(specs) || typeof build !== 'function') return;
    const tmp = this._c;
    let wsum = 0;
    for (const [id, weight] of TYPES) {
      const spec = specs.find((s) => s.id === id);
      if (!spec) continue;
      let src;
      try { src = build(spec); } catch (err) { console.warn('[parkedLots] LOD1 failed for', id, err); continue; }
      if (!src || !src.getAttribute('aParams') || !src.getAttribute('color')) continue;
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', 'aParams']) g.setAttribute(name, src.getAttribute(name));
      g.setIndex(src.index);
      g.setAttribute('aLamp', this.lampOff);
      if (!src.boundingBox) src.computeBoundingBox();
      const bb = src.boundingBox;
      const mesh = new THREE.InstancedMesh(g, this.bodyMaterial, MAX);
      mesh.setColorAt(0, tmp.set(0xffffff));
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.name = 'parkedLots:' + id;
      this.group.add(mesh);
      const list = spec.colors && spec.colors.length ? spec.colors : [{ hex: '#c8ccd0' }];
      const colors = new Float32Array(list.length * 3);
      for (let i = 0; i < list.length; i++) {
        tmp.set(list[i].hex || '#c8ccd0');
        colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      }
      wsum += weight;
      this.types.push({
        id, mesh, geometry: g, weight, cum: wsum, colors, nColors: list.length,
        zc: (bb.min.z + bb.max.z) / 2,
        hl: (bb.max.z - bb.min.z) * 0.5 * H_SCALE,
        hw: (bb.max.x - bb.min.x) * 0.5 * H_SCALE,
        h: bb.max.y * H_SCALE,
        tris: src.index ? src.index.count / 3 : src.getAttribute('position').count / 3,
        count: 0,
      });
    }
    for (const t of this.types) t.cum /= wsum;
    const fg = buildFarGeometry();
    fg.setAttribute('aLamp', this.lampOff);
    this.far = { mesh: new THREE.InstancedMesh(fg, this.bodyMaterial, MAX), geometry: fg, count: 0, tris: fg.index.count / 3 };
    const fm = this.far.mesh;
    fm.setColorAt(0, tmp.set(0xffffff));
    fm.frustumCulled = false;
    fm.count = 0;
    fm.visible = false;
    fm.name = 'parkedLots:far';
    this.group.add(fm);
    this.ready = this.types.length > 0;
    this.lastX = Infinity; // place on the next update
  }

  update(dt) {
    if (!this.ready) return;
    const g = this.game, cam = g.camera, roads = g.world && g.world.roads;
    if (!cam || !roads || !roads.edges) return;
    const cx = cam.position.x, cz = cam.position.z;
    this._t = (this._t || 0) + (dt > 0 && dt < 1 ? dt : 0);
    const moved = Math.hypot(cx - this.lastX, cz - this.lastZ) >= REBUILD_MOVE;
    const streamed = roads.edges.size !== this._edgeCount && this._t >= RETRY_S;
    if (!moved && !streamed) return;
    this._t = 0;
    this._edgeCount = roads.edges.size;
    if (moved) { this.lastX = cx; this.lastZ = cz; }
    this.rebuild(moved ? cx : this.lastX, moved ? cz : this.lastZ, roads);
  }

  /** The aisle edges in range, nearest first (so the cap drops the far ones). */
  _collectEdges(cx, cz, roads) {
    const list = this._edges;
    list.length = 0;
    const r2 = (RADIUS + 20) * (RADIUS + 20);
    for (const e of roads.edges.values()) {
      if (!isLotAisle(e)) continue;
      const p = e.pts;
      let best = Infinity;
      for (let i = 0; i < p.length; i += 3) {
        const d = (p[i] - cx) * (p[i] - cx) + (p[i + 2] - cz) * (p[i + 2] - cz);
        if (d < best) best = d;
      }
      if (best < r2) { e._plDist = best; list.push(e); }
    }
    list.sort((a, b) => a._plDist - b._plDist);
    return list;
  }

  rebuild(cx, cz, roads) {
    const world = this.game.world;
    const bld = world.buildings && world.buildings.queryObstacles ? world.buildings : null;
    const props = this.game.systems && this.game.systems.props;
    const canKerb = !!(props && props.propsNear);
    const ox = Math.round(cx / ORIGIN_GRID) * ORIGIN_GRID, oz = Math.round(cz / ORIGIN_GRID) * ORIGIN_GRID;
    this.group.position.set(ox, 0, oz);
    this.group.updateMatrixWorld(true);
    const types = this.types, nt = types.length;
    for (let k = 0; k < nt; k++) types[k].count = 0;
    const far = this.far;
    far.count = 0;
    const sk = this.skipped;
    sk.building = sk.water = sk.road = sk.kerb = sk.overlap = 0;
    const cars = this.cars, segs = this._segs, near = this._near, gr = this._g;
    const r2 = RADIUS * RADIUS;
    const sm = this.shadows.instanceMatrix.array;
    let n = 0;
    const edges = this._collectEdges(cx, cz, roads);
    for (let ei = 0; ei < edges.length && n < MAX; ei++) {
      const e = edges[ei];
      const p = e.pts, pc = p.length / 3;
      // main direction: the longest segment
      let mainX = 1, mainZ = 0, longest = 0;
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < pc; i++) {
        const x = p[i * 3], z = p[i * 3 + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        if (i + 1 < pc) {
          const dx = p[i * 3 + 3] - x, dz = p[i * 3 + 5] - z, L = Math.hypot(dx, dz);
          if (L > longest) { longest = L; mainX = dx / L; mainZ = dz / L; }
        }
      }
      // building walls around this aisle (the +x ray of the inside test included)
      let ns = 0;
      if (bld) {
        try { ns = bld.queryObstacles(minX - STALL_BACK - 2, minZ - STALL_BACK - 2, maxX + STALL_BACK + RAY_LEN, maxZ + STALL_BACK + 2, segs, 0); } catch { ns = 0; }
        if (ns > MAX_SEGS) ns = MAX_SEGS;
      }
      // other solid things (props: poles, lot edges, kerb cars; trees; landmarks): wall test only, no inside test
      const nb = ns;
      const provs = world.colliderProviders;
      if (provs) {
        for (let q = 0; q < provs.length && ns < MAX_SEGS; q++) {
          if (provs[q] === this.provider) continue;
          try { ns = provs[q].queryObstacles(minX - STALL_BACK - 2, minZ - STALL_BACK - 2, maxX + STALL_BACK + 2, maxZ + STALL_BACK + 2, segs, ns); } catch { /* provider failed: skip it */ }
        }
        if (ns > MAX_SEGS) ns = MAX_SEGS;
      }
      const rnd = rng((e.id * 2654435761) ^ 0x5a17);
      const fill = 0.35 + rnd() * 0.4;
      let run = 0, s0 = 0, total = 0;
      for (let i = 0; i + 1 < pc; i++) total += Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 5] - p[i * 3 + 2]);
      const cosSnap = Math.cos(SNAP_DEG * Math.PI / 180);
      for (let i = 0; i + 1 < pc && n < MAX; i++) {
        const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2], bx = p[i * 3 + 3], bz = p[i * 3 + 5];
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
        const segStart = s0;
        s0 += L;
        if (L < STALL) continue;
        let ux = dx / L, uz = dz / L;
        const dot = ux * mainX + uz * mainZ;
        if (dot >= cosSnap) { ux = mainX; uz = mainZ; } else if (dot <= -cosSnap) { ux = -mainX; uz = -mainZ; }
        const nx = -uz, nz = ux;
        const stalls = Math.floor((L - 2) / STALL);
        for (let k = 0; k < stalls && n < MAX; k++) {
          const t = 1 + (k + 0.5) * STALL;
          if (segStart + t < END_CLEAR || segStart + t > total - END_CLEAR) continue;
          const mx = ax + (dx / L) * t, mz = az + (dz / L) * t;
          for (let side = -1; side <= 1 && n < MAX; side += 2) {
            const roll = rnd(), flip = rnd(), col = rnd(), pick = rnd();
            if (run > 0) { run--; continue; }
            if (roll > fill) { if (roll > 0.97) run = 3 + Math.floor(rnd() * 5); continue; }
            let ti = 0;
            while (ti < nt - 1 && pick > types[ti].cum) ti++;
            const ty = types[ti];
            const hl = ty.hl, hw = ty.hw;
            const off = STALL_BACK - BACK_GAP - hl;
            const x = mx + nx * off * side, z = mz + nz * off * side;
            if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > r2) continue;
            // forward: nose in (away from the aisle) or reversed in
            const fsgn = flip < 0.62 ? side : -side;
            const fx = nx * fsgn, fz = nz * fsgn;
            const rx = -fz, rz = fx;
            // surface: centre, four corners; water at the centre
            let y;
            try { world.ground(x, z, ay, gr); y = gr.y; } catch { continue; }
            if (!Number.isFinite(y) || Math.abs(y - ay) > 2.5) { sk.road++; continue; }
            if (gr.edge && gr.edge !== e) { sk.road++; continue; }
            const lc = world.landclassAt ? world.landclassAt(x, z) : -1;
            if ((lc === LC.SEA || lc === LC.FRESH) && !gr.edge) { sk.water++; continue; }
            let bad = false;
            for (let c = 0; c < 4 && !bad; c++) {
              const su = (c & 1 ? 1 : -1) * hl, sv = (c & 2 ? 1 : -1) * hw;
              const qx = x + fx * su + rx * sv, qz = z + fz * su + rz * sv;
              world.ground(qx, qz, ay, gr);
              if (gr.edge && (gr.edge !== e || gr.sidewalk)) bad = true;
            }
            if (bad) { sk.road++; continue; }
            // buildings: wall through the (grown) box, or centre inside a footprint
            if (ns > 0) {
              let crossings = 0;
              for (let s = 0; s < ns && !bad; s++) {
                const sg = segs[s];
                if (sg.y1 < y + 0.25 || sg.y0 > y + 2.2) continue;
                if (segHitsBox(sg.x1, sg.z1, sg.x2, sg.z2, x, z, fx, fz, hl + WALL_MARGIN, hw + WALL_MARGIN)) { bad = true; break; }
                if (s < nb && (sg.z1 > z) !== (sg.z2 > z)) {
                  const xi = sg.x1 + (z - sg.z1) * (sg.x2 - sg.x1) / (sg.z2 - sg.z1);
                  if (xi > x && xi < x + RAY_LEN) crossings++;
                }
              }
              if (bad || (crossings & 1)) { sk.building++; continue; }
            }
            // kerb-parked cars of the props system
            if (canKerb) {
              props.propsNear(x, z, 7, near);
              for (let q = 0; q < near.length && !bad; q++) {
                const pr = near[q];
                if (pr.t !== T.CAR) continue;
                // kerb car as an axis-free square of its half length: conservative for any yaw convention
                if (boxesOverlap(x, z, fx, fz, hl + 0.2, hw + 0.2, pr.x, pr.z, 1, 0, 2.4, 2.4)) bad = true;
              }
              if (bad) { sk.kerb++; continue; }
            }
            // other lot cars (bends, crossing aisles)
            for (let q = 0; q < n && !bad; q++) {
              const o = q * 8;
              const ddx = cars[o] - x, ddz = cars[o + 1] - z;
              if (ddx * ddx + ddz * ddz > 49) continue;
              if (boxesOverlap(x, z, fx, fz, hl + 0.15, hw + 0.15, cars[o], cars[o + 1], cars[o + 3], cars[o + 4], cars[o + 5], cars[o + 6])) bad = true;
            }
            if (bad) { sk.overlap++; continue; }

            // ---- accept
            const o = n * 8;
            cars[o] = x; cars[o + 1] = z; cars[o + 2] = y; cars[o + 3] = fx; cars[o + 4] = fz;
            cars[o + 5] = hl; cars[o + 6] = hw; cars[o + 7] = ty.h;
            // model axes: X right, Y up, Z backwards (model forward is -Z) -> sy = fx, cy = -fz
            const sy = fx, cyw = -fz, S = H_SCALE;
            const zx = -sy, zz = cyw;
            if (n < NEAR_CAP) {
              const zcS = ty.zc * S;
              const im = ty.mesh.instanceMatrix.array;
              const j = ty.count * 16;
              im[j] = cyw * S; im[j + 1] = 0; im[j + 2] = sy * S; im[j + 3] = 0;
              im[j + 4] = 0; im[j + 5] = S; im[j + 6] = 0; im[j + 7] = 0;
              im[j + 8] = zx * S; im[j + 9] = 0; im[j + 10] = zz * S; im[j + 11] = 0;
              im[j + 12] = x - ox - zx * zcS; im[j + 13] = y; im[j + 14] = z - oz - zz * zcS; im[j + 15] = 1;
              const ci = Math.floor(col * ty.nColors) * 3;
              const ic = ty.mesh.instanceColor.array, c3 = ty.count * 3;
              ic[c3] = ty.colors[ci]; ic[c3 + 1] = ty.colors[ci + 1]; ic[c3 + 2] = ty.colors[ci + 2];
              ty.count++;
            } else {
              const sx = hw * 2, sY = ty.h, sz = hl * 2;
              const im = far.mesh.instanceMatrix.array;
              const j = far.count * 16;
              im[j] = cyw * sx; im[j + 1] = 0; im[j + 2] = sy * sx; im[j + 3] = 0;
              im[j + 4] = 0; im[j + 5] = sY; im[j + 6] = 0; im[j + 7] = 0;
              im[j + 8] = zx * sz; im[j + 9] = 0; im[j + 10] = zz * sz; im[j + 11] = 0;
              im[j + 12] = x - ox; im[j + 13] = y; im[j + 14] = z - oz; im[j + 15] = 1;
              const ci = Math.floor(col * ty.nColors) * 3;
              const ic = far.mesh.instanceColor.array, c3 = far.count * 3;
              ic[c3] = ty.colors[ci]; ic[c3 + 1] = ty.colors[ci + 1]; ic[c3 + 2] = ty.colors[ci + 2];
              far.count++;
            }
            const w = hw * 2 + 0.5, l = hl * 2 + 0.6;
            const so = n * 16;
            sm[so] = cyw * w; sm[so + 1] = 0; sm[so + 2] = sy * w; sm[so + 3] = 0;
            sm[so + 4] = 0; sm[so + 5] = 1; sm[so + 6] = 0; sm[so + 7] = 0;
            sm[so + 8] = zx * l; sm[so + 9] = 0; sm[so + 10] = zz * l; sm[so + 11] = 0;
            sm[so + 12] = x - ox; sm[so + 13] = y + SHADOW_LIFT; sm[so + 14] = z - oz; sm[so + 15] = 1;
            n++;
          }
        }
      }
    }
    this.count = n;
    let calls = 0, tris = 0;
    for (let k = 0; k < nt; k++) {
      const t = types[k], mesh = t.mesh;
      mesh.count = t.count;
      mesh.visible = t.count > 0;
      if (t.count > 0) {
        calls++;
        tris += t.tris * t.count;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
    }
    far.mesh.count = far.count;
    far.mesh.visible = far.count > 0;
    if (far.count > 0) {
      calls++;
      tris += far.tris * far.count;
      far.mesh.instanceMatrix.needsUpdate = true;
      far.mesh.instanceColor.needsUpdate = true;
    }
    this.shadows.count = n;
    this.shadows.visible = n > 0;
    if (n > 0) {
      this.shadows.instanceMatrix.needsUpdate = true;
      calls++;
      tris += n * 2;
    }
    this.drawCalls = calls;
    this.triangles = tris;
  }

  /** world.colliderProviders contract: append wall segments {x1,z1,x2,z2,y0,y1}, reuse out[] objects. */
  queryObstacles(minX, minZ, maxX, maxZ, out, count) {
    const cars = this.cars, n = this.count;
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      const x = cars[o], z = cars[o + 1];
      const hl = cars[o + 5], hw = cars[o + 6];
      const r = hl + hw;
      if (x + r < minX || x - r > maxX || z + r < minZ || z - r > maxZ) continue;
      const fx = cars[o + 3], fz = cars[o + 4];
      const lx = fx * hl, lz = fz * hl, wx = -fz * hw, wz = fx * hw;
      const y0 = cars[o + 2], y1 = y0 + cars[o + 7];
      for (let k = 0; k < 4; k++) {
        const a = k, b = (k + 1) & 3;
        // corners in order: -l-w, +l-w, +l+w, -l+w
        const sa = a === 1 || a === 2 ? 1 : -1, ta = a >= 2 ? 1 : -1;
        const sb = b === 1 || b === 2 ? 1 : -1, tb = b >= 2 ? 1 : -1;
        let s = out[count];
        if (!s) s = out[count] = { x1: 0, z1: 0, x2: 0, z2: 0, y0: 0, y1: 0 };
        s.x1 = x + lx * sa + wx * ta; s.z1 = z + lz * sa + wz * ta;
        s.x2 = x + lx * sb + wx * tb; s.z2 = z + lz * sb + wz * tb;
        s.y0 = y0; s.y1 = y1;
        count++;
      }
    }
    return count;
  }

  stats() {
    return { cars: this.count, drawCalls: this.drawCalls, triangles: this.triangles, skipped: { ...this.skipped } };
  }

  dispose() {
    const ps = this.game.world && this.game.world.colliderProviders;
    if (ps) { const i = ps.indexOf(this.provider); if (i >= 0) ps.splice(i, 1); }
    for (const t of this.types) { this.group.remove(t.mesh); t.mesh.dispose(); t.geometry.dispose(); }
    this.types.length = 0;
    if (this.far) { this.group.remove(this.far.mesh); this.far.mesh.dispose(); this.far.geometry.dispose(); }
    this.shadows.geometry.dispose();
    this.shadows.dispose();
    this.bodyMaterial.dispose();
    this.shadowMaterial.dispose();
    this.game.scene.remove(this.group);
  }
}

export function create(game) {
  const sys = new ParkedLots(game);
  return {
    update: (dt) => sys.update(dt),
    dispose: () => sys.dispose(),
    stats: () => sys.stats(),
    queryObstacles: (a, b, c, d, out, n) => sys.queryObstacles(a, b, c, d, out, n),
    get count() { return sys.count; },
    impl: sys,
  };
}
