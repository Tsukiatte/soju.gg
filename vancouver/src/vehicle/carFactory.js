// Car model factory: turns a CarSpec (src/vehicle/cars/index.js) into three.js objects.
// The geometry itself comes from the pure generator in ./cars/_shape.js.
//
// Public surface (details in docs/contracts/cars.md):
//   buildCar(spec, colorHex, {lod: 0|1}) -> {
//     root: THREE.Group        model frame: forward -Z, right +X, origin on the ground under the wheelbase centre
//     body: THREE.Object3D     pivot for body roll / pitch (wheels and shadow are not its children)
//     wheels: [FL, FR, RL, RR] pivots at the wheel centres, rotation.order 'YXZ' (y = steer, x = spin)
//     extraWheels: []          (reserved) tandem / trailer axles are static wheels inside the body mesh
//     setLights({head, brake, reverse, indL, indR})   booleans or 0..1, partial updates allowed
//     setColor(hex, finish?)   setGround(y, normal?)   dispose()
//     spec, lod, triangles }
//   buildCarLod1Geometry(spec) -> THREE.BufferGeometry   one merged mesh (wheels included) for InstancedMesh
//   makeTrafficMaterial()                                matching material (per-instance colour)
//   buildCarMeshData(spec, lod)                          raw typed arrays (export tools)
//   disposeCarCaches()
import * as THREE from 'three';
import { buildCarMesh } from './cars/_shape.js';
import { attachMods } from './carMods.js';
import { makeBodyMaterial, makeTrafficMaterial, makeWheelMaterial, makeShadowMaterial, makeGlowMaterial, applyPaint, finishFromName } from './carMaterials.js';

export { makeTrafficMaterial };
export const buildCarMeshData = buildCarMesh;

const SHADOW_LIFT = 0.03; // m above the ground it is given
const SHADOW_FADE_HEIGHT = 5; // m of air under the car at which the shadow is gone
const BEAM_LENGTH = 17;
const BEAM_NEAR = 1.2;

const cache = new Map(); // `${id}|${lod}` -> { refs, body, wheelF, wheelR, glow, data }
let shadowGeometry = null;

function toGeometry(d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
  g.setAttribute('aParams', new THREE.BufferAttribute(d.params, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.userData.triangles = d.triangles;
  return g;
}

/** Lamp sprites + headlight beams as one small additive mesh. */
function glowGeometry(lamps) {
  const pos = [];
  const corner = [];
  const info = [];
  const idx = [];
  const quad = (pts, cs, size, ch, kind) => {
    const b = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      pos.push(pts[i][0], pts[i][1], pts[i][2]);
      corner.push(cs[i][0], cs[i][1]);
      info.push(size, ch, kind);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const SQ = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const p of lamps.head) {
    quad([p, p, p, p], SQ, 0.3, 1, 0);
    const z0 = p[2] - BEAM_NEAR;
    const z1 = p[2] - BEAM_LENGTH;
    quad([[p[0] - 0.35, 0.05, z0], [p[0] + 0.35, 0.05, z0], [p[0] + 2.2, 0.05, z1], [p[0] - 2.2, 0.05, z1]], [[-1, 0], [1, 0], [1, 1], [-1, 1]], 0, 1, 1);
  }
  for (const p of lamps.tail) quad([p, p, p, p], SQ, 0.22, 2, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, -6), 14);
  return g;
}

function acquire(spec, lod) {
  const key = spec.id + '|' + lod;
  let e = cache.get(key);
  if (!e) {
    const data = buildCarMesh(spec, lod);
    e = { refs: 0, data, body: toGeometry(data.body), wheelF: null, wheelR: null, glow: glowGeometry(data.lamps) };
    if (data.wheelF) {
      e.wheelF = toGeometry(data.wheelF);
      e.wheelR = data.wheelR === data.wheelF ? e.wheelF : toGeometry(data.wheelR);
    }
    cache.set(key, e);
  }
  e.refs++;
  return e;
}

function release(spec, lod) {
  const key = spec.id + '|' + lod;
  const e = cache.get(key);
  if (!e || --e.refs > 0) return;
  e.body.dispose();
  e.glow.dispose();
  if (e.wheelF) e.wheelF.dispose();
  if (e.wheelR && e.wheelR !== e.wheelF) e.wheelR.dispose();
  cache.delete(key);
}

/** Merged LOD1 geometry (shared, cached: do not dispose it yourself; see disposeCarCaches). */
export function buildCarLod1Geometry(spec) {
  const key = spec.id + '|geo1';
  let g = cache.get(key);
  if (!g) {
    const data = buildCarMesh(spec, 1);
    g = toGeometry(data.body);
    g.userData.lamps = data.lamps;
    g.userData.info = data.info;
    cache.set(key, g);
  }
  return g;
}

export function disposeCarCaches() {
  for (const [key, e] of cache) {
    if (e.isBufferGeometry) e.dispose();
    else if (e.refs <= 0) release({ id: key.split('|')[0] }, Number(key.split('|')[1]));
  }
  for (const [key, e] of cache) if (e.isBufferGeometry) cache.delete(key);
}

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _q = new THREE.Vector3();
const _c = new THREE.Color();

export const CAR_DRAW_SCALE = 0.84;

export function buildCar(spec, colorHex, opts = {}) {
  const lod = opts.lod ? 1 : 0;
  const e = acquire(spec, lod);
  const data = e.data;
  const root = new THREE.Group();
  root.name = 'car:' + spec.id;
  // Cars are drawn a little under life size (roads read wider, traffic is easier to thread).
  // opts.scale = 1 gives the true-size model (garage showroom, thumbnails, asset export).
  const drawScale = opts.scale ?? CAR_DRAW_SCALE;
  root.scale.setScalar(drawScale);
  const body = new THREE.Object3D();
  body.name = 'body';
  root.add(body);

  const material = makeBodyMaterial();
  const bodyMesh = new THREE.Mesh(e.body, material);
  body.add(bodyMesh);

  const makePivot = (pos, geometry, shift) => {
    const pivot = new THREE.Object3D();
    pivot.position.set(pos[0], pos[1], pos[2]);
    pivot.rotation.order = 'YXZ';
    if (geometry) {
      const mesh = new THREE.Mesh(geometry, makeWheelMaterial(data.rim.style, data.rim.color));
      const side = pos[0] < 0 ? -1 : 1;
      if (side < 0) mesh.rotation.y = Math.PI; // outer face towards -X
      mesh.position.x = -side * (shift || 0);
      pivot.add(mesh);
    }
    root.add(pivot);
    return pivot;
  };
  const wheels = data.wheelPos.map((p, i) => makePivot(p, lod || (i > 1 && data.hideRear) ? null : i < 2 ? e.wheelF : e.wheelR, i < 2 ? 0 : data.rearWheelShift));
  const extraWheels = data.extraWheels.map((w) => makePivot(w.pos, lod ? null : e.wheelR, data.rearWheelShift));

  if (!shadowGeometry) {
    shadowGeometry = new THREE.PlaneGeometry(1, 1);
    shadowGeometry.rotateX(-Math.PI / 2);
  }
  const shadowMat = makeShadowMaterial();
  const shadow = new THREE.Mesh(shadowGeometry, shadowMat);
  const bb = e.body.boundingBox;
  const sx = (bb.max.x - bb.min.x) * 1.34;
  const sz = (bb.max.z - bb.min.z) * 1.16;
  const zc = (bb.max.z + bb.min.z) / 2;
  shadow.scale.set(sx, 1, sz);
  shadow.position.set(0, SHADOW_LIFT, zc);
  shadow.renderOrder = 2;
  root.add(shadow);

  const glow = new THREE.Mesh(e.glow, makeGlowMaterial(material.uniforms.uLamps));
  glow.visible = false;
  glow.renderOrder = 3;
  body.add(glow);
  const beamMatrix = glow.material.uniforms.uBeam.value;

  const state = { head: 0, brake: 0, reverse: 0, indL: 0, indR: 0 };
  const car = {
    spec,
    lod,
    root,
    body,
    wheels,
    extraWheels,
    shadow,
    triangles: data.body.triangles + (lod ? 0 : data.wheelF.triangles * 2 + data.wheelR.triangles * 2),
    color: 0,
    finish: 'solid',
    /** Lamp state; values are booleans or 0..1. Tail lamps glow dimly while the headlights are on. */
    setLights(l) {
      for (const k in l) if (k in state) state[k] = +l[k] || 0;
      const u = material.uniforms.uLamps.value;
      u[1] = state.head;
      u[2] = Math.max(state.brake, state.head * 0.35);
      u[3] = state.reverse;
      u[4] = state.indL;
      u[5] = state.indR;
      glow.visible = u[1] + u[2] + u[3] + u[4] + u[5] > 0;
    },
    /** Paint colour (hex number or css string). finish defaults to the one of the matching factory colour. */
    setColor(hex, finish) {
      _c.set(hex);
      const h = _c.getHex();
      let f = finish;
      if (!f) {
        const match = (spec.colors || []).find((c) => _c.set(c.hex).getHex() === h);
        f = match ? match.finish || finishFromName(match.name) : 'solid';
      }
      car.color = h;
      car.finish = f;
      applyPaint(material, h, f, spec.body?.paint2 ?? null);
    },
    /**
     * Put the blob shadow on the ground under the car: y = world height of the ground under the
     * car centre, (nx, ny, nz) optional ground normal. Call after moving root. Without calls the
     * shadow simply stays in the car's own ground plane.
     */
    setGround(y, nx = 0, ny = 1, nz = 0) {
      root.updateWorldMatrix(true, false);
      const mw = root.matrixWorld;
      _p.set(0, 0, zc).applyMatrix4(mw);
      const h = Math.max(0, _p.y - y - 0.3);
      shadowMat.uniforms.uOpacity.value = 0.7 * Math.max(0, 1 - h / SHADOW_FADE_HEIGHT);
      _up.set(nx, ny, nz).normalize();
      _fwd.set(0, 0, 1).transformDirection(mw);
      _right.crossVectors(_up, _fwd).normalize();
      _fwd.crossVectors(_right, _up);
      const k = 1 + h * 0.06;
      _m.makeBasis(_right.multiplyScalar(sx * k * drawScale), _up, _fwd.multiplyScalar(sz * k * drawScale));
      _m.setPosition(_p.x, y + SHADOW_LIFT, _p.z);
      shadow.matrixAutoUpdate = false;
      shadow.matrix.copy(_inv.copy(mw).invert()).multiply(_m);
      shadow.matrixWorldNeedsUpdate = true;
      // headlight beams: the same ground plane, expressed in body space (the glow mesh hangs under the body,
      // which pitches and rolls on its springs: a beam drawn in the body's plane dives into the road)
      _right.normalize();
      _fwd.normalize();
      _q.setFromMatrixPosition(mw);
      const lift = (_q.x - _p.x) * _up.x + (_q.y - y) * _up.y + (_q.z - _p.z) * _up.z; // root origin above the plane
      _m.makeBasis(_right, _up, _fwd);
      _m.setPosition(_q.x - _up.x * lift, _q.y - _up.y * lift, _q.z - _up.z * lift);
      if (body.matrixAutoUpdate) body.updateMatrix();
      beamMatrix.copy(_inv.multiplyMatrices(mw, body.matrix).invert()).multiply(_m);
    },
    dispose() {
      root.removeFromParent();
      material.dispose();
      shadowMat.dispose();
      glow.material.dispose();
      release(spec, lod);
    },
  };
  car.setColor(colorHex ?? spec.colors?.[0]?.hex ?? 0xb0121b);
  attachMods(car, bb, data.anchors);
  return car;
}
