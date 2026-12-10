// Visuals + collision proxies of remote players' cars.
//
//   const lib = await loadCarLib()            // { buildCar, getCar, CARS } (null members if the modules fail)
//   const av = new RemoteAvatar(game, lib)
//   av.setCar(carId, colorInt)   av.setName('Ana')   av.setVisible(bool)
//   av.update(pose, dt)                       // pose from interp.js (world space)
//   av.updateTag(camera)                      // call after the camera moved (lateUpdate)
//   av.item                                   // dynamic obstacle for game.world.dynamic (see world.js)
//   av.dispose()
//
// The car model comes from src/vehicle/carFactory.js: the detailed model (lod 0, wheels that spin and
// steer) near the camera, the one-mesh model (lod 1) further away. When the peer's car id is unknown
// (or the factory throws) a small low-poly stand-in car of the right size is used: one merged mesh
// with vertex colours + one tail-light mesh. A name tag sprite floats above every car.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldMaterial } from '../render/shaderlib.js';
import { FLAG } from './protocol.js';

const DEFAULT_HALF = { x: 0.9, y: 0.72, z: 2.2 };
const DEFAULT_MASS = 1400;
const DEFAULT_WHEEL_RADIUS = 0.32;
const MAX_STEER_RAD = 0.55; // visual lock of the front wheels at steer = ±1
const TAG_W = 256;
const TAG_H = 64;
const TAG_HIDE_DIST = 450; // metres
const LOD_FAR_IN = 130; // m from the camera: beyond this the one-mesh model is shown ...
const LOD_FAR_OUT = 105; // ... and below this the detailed one again
const TAG_FONT = 'italic 800 34px "Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';

let libPromise = null;

/**
 * Car roster + factory (owned by the vehicle agents). Never throws. Only requested when a room is
 * entered, so single player does not pay for it twice or at all.
 */
export function loadCarLib() {
  if (!libPromise) {
    libPromise = (async () => {
      const lib = { buildCar: null, getCar: null, CARS: null };
      try {
        const m = await import('../vehicle/carFactory.js');
        if (typeof m.buildCar === 'function') lib.buildCar = m.buildCar;
      } catch {
        /* module not there yet: stand-in cars */
      }
      try {
        const m = await import('../vehicle/cars/index.js');
        if (typeof m.getCar === 'function') lib.getCar = m.getCar;
        if (Array.isArray(m.CARS)) lib.CARS = m.CARS;
      } catch {
        /* no roster */
      }
      if (!lib.buildCar || !lib.getCar) libPromise = null; // try again on the next room
      return lib;
    })();
  }
  return libPromise;
}

const _fwd = new THREE.Vector3();

export class RemoteAvatar {
  constructor(game, lib) {
    this.game = game;
    this.lib = lib || {};
    this.group = new THREE.Group();
    this.group.name = 'remotePlayer';
    this.group.visible = false;
    game.scene.add(this.group);

    this.carId = '';
    this.color = -1;
    this.name = '';
    this._car = null; // factory result, lod 0
    this._carFar = null; // factory result, lod 1 (built the first time the car is far away)
    this._far = false;
    this._spec = null;
    this._lights = { head: false, brake: false, reverse: false, indL: false, indR: false };
    this._standIn = null; // { mesh, lights, dispose }
    this._wheelRadius = DEFAULT_WHEEL_RADIUS;
    this._spin = 0;
    this._flip = [];
    this._lightKey = -1;
    this._height = DEFAULT_HALF.y * 2;
    this._tag = null;
    this._tagTex = null;

    /** Dynamic obstacle (shape documented in src/world/world.js). */
    this.item = {
      kind: 'player',
      id: '',
      name: '',
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      vel: new THREE.Vector3(),
      yaw: 0,
      speed: 0,
      half: { ...DEFAULT_HALF },
      mass: DEFAULT_MASS,
      onHit: null,
    };
  }

  /** Factory result of buildCar (null while the stand-in model is shown). */
  get car() {
    return this._car;
  }

  setVisible(v) {
    this.group.visible = v;
  }

  setName(name) {
    if (name === this.name && this._tag) return;
    this.name = name;
    this.item.name = name;
    this._car?.setPlate?.(name);
    this._buildTag();
  }

  /** (Re)build the model. Cheap to call with unchanged arguments. */
  setCar(carId, color) {
    if (carId === this.carId && color === this.color && (this._car || this._standIn)) return;
    this.carId = carId;
    this.color = color;
    this._disposeModel();

    let spec = null;
    try {
      spec = (carId && this.lib.getCar?.(carId)) || null;
    } catch {
      spec = null;
    }
    const d = spec?.dims;
    const half = this.item.half;
    half.x = d?.width > 0.5 ? d.width / 2 : DEFAULT_HALF.x;
    half.y = d?.height > 0.5 ? d.height / 2 : DEFAULT_HALF.y;
    half.z = d?.length > 1 ? d.length / 2 : DEFAULT_HALF.z;
    this.item.mass = spec?.mass > 100 ? spec.mass : DEFAULT_MASS;
    this._wheelRadius = spec?.tire?.radius > 0.1 ? spec.tire.radius : DEFAULT_WHEEL_RADIUS;
    this._height = half.y * 2;

    this._spec = spec;
    this._far = false;
    if (spec && this.lib.buildCar) {
      const car = (this._car = this._build(0));
      if (car) {
        // same wheel-pivot convention as Vehicle.syncMesh: a mirrored wheel is a pivot turned round (flip)
        this._flip = (car.wheels || []).map((w) => (w && Math.abs(w.rotation.y) > 1.5 ? Math.PI : 0));
        for (const w of car.wheels || []) if (w) w.rotation.order = 'YXZ';
      }
    }
    if (!this._car) {
      this._standIn = buildStandIn(half, color);
      this.group.add(this._standIn.mesh, this._standIn.lights);
    }
    this._lightKey = -1;
    if (this._tag) this._tag.position.y = this._height + 0.75;
  }

  _build(lod) {
    try {
      const car = this.lib.buildCar(this._spec, this.color, { lod });
      if (car?.root?.isObject3D) {
        this.group.add(car.root);
        // the driver's name on the plate (detailed model only; mods are not synced yet)
        if (!lod) car.setPlate?.(this.name);
        return car;
      }
    } catch (err) {
      console.warn(`[net] buildCar("${this.carId}", lod ${lod}) failed:`, err?.message);
    }
    return null;
  }

  /** Detailed model near the camera, one-mesh model far away (hysteresis between the two distances). */
  _setFar(far) {
    if (far === this._far || !this._car) return;
    if (far && !this._carFar) {
      this._carFar = this._build(1);
      if (!this._carFar) return;
      this._applyLights(this._carFar);
    }
    this._far = far;
    this._car.root.visible = !far;
    if (this._carFar) this._carFar.root.visible = far;
  }

  _applyLights(car) {
    try {
      car?.setLights?.(this._lights);
    } catch {
      /* factory without lights */
    }
  }

  /** Apply an interpolated world pose and animate wheels / lights. */
  update(pose, dt) {
    const g = this.group;
    g.position.set(pose.px, pose.py, pose.pz);
    g.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);

    const it = this.item;
    it.pos.copy(g.position);
    it.quat.copy(g.quaternion);
    it.vel.set(pose.vx, pose.vy, pose.vz);
    _fwd.set(0, 0, -1).applyQuaternion(g.quaternion);
    it.yaw = Math.atan2(_fwd.x, -_fwd.z);
    it.speed = it.vel.dot(_fwd);

    const flags = pose.flags;
    const wheels = this._far ? null : this._car?.wheels;
    if (wheels) {
      // a locked wheel (handbrake) does not spin; forward travel (-Z) is a negative rotation about +X
      this._spin = (this._spin + (it.speed * dt) / this._wheelRadius) % (Math.PI * 2);
      const steer = pose.steer * MAX_STEER_RAD;
      for (let i = 0; i < wheels.length && i < 4; i++) {
        const w = wheels[i];
        if (!w) continue;
        const flip = this._flip[i] || 0;
        if (i < 2) w.rotation.y = flip - steer;
        if (!(i >= 2 && flags & FLAG.HANDBRAKE)) w.rotation.x = (flip ? 1 : -1) * this._spin;
      }
      const extra = this._car.extraWheels;
      if (extra) for (let i = 0; i < extra.length; i++) if (extra[i]) extra[i].rotation.x = -this._spin;
    }
    const braking = (flags & FLAG.BRAKE) !== 0 || (flags & FLAG.HANDBRAKE) !== 0;
    const head = (flags & FLAG.LIGHTS) !== 0;
    const reverse = (flags & FLAG.REVERSE) !== 0;
    const key = (braking ? 1 : 0) | (head ? 2 : 0) | (reverse ? 4 : 0);
    if (key !== this._lightKey) {
      this._lightKey = key;
      const l = this._lights;
      l.head = head;
      l.brake = braking;
      l.reverse = reverse;
      if (this._car) {
        this._applyLights(this._car);
        this._applyLights(this._carFar);
      } else if (this._standIn) {
        this._standIn.lights.material.color.setRGB(braking ? 1.0 : head ? 0.55 : 0.3, braking ? 0.12 : 0.03, 0.03);
      }
    }
  }

  /** Per frame, after the camera moved: model LOD + name tag (constant apparent size, hidden far away). */
  updateTag(camera, show) {
    const dist = camera.position.distanceTo(this.group.position);
    this._setFar(dist > (this._far ? LOD_FAR_OUT : LOD_FAR_IN));
    const tag = this._tag;
    if (!tag) return;
    const visible = show && dist < TAG_HIDE_DIST && dist > 2.5;
    tag.visible = visible;
    if (!visible) return;
    const s = Math.min(22, Math.max(1.0, dist * 0.05));
    tag.scale.set(s * (TAG_W / TAG_H), s, 1);
    tag.position.y = this._height + 0.55 + s * 0.5;
  }

  _buildTag() {
    if (!this._tag) {
      const canvas = document.createElement('canvas');
      canvas.width = TAG_W;
      canvas.height = TAG_H;
      this._tagTex = new THREE.CanvasTexture(canvas);
      this._tagTex.colorSpace = THREE.SRGBColorSpace;
      this._tagTex.generateMipmaps = false;
      this._tagTex.minFilter = THREE.LinearFilter;
      const mat = new THREE.SpriteMaterial({ map: this._tagTex, transparent: true, depthWrite: false, fog: false });
      this._tag = new THREE.Sprite(mat);
      this._tag.renderOrder = 10;
      this._tag.position.y = this._height + 0.75;
      this.group.add(this._tag);
    }
    const canvas = this._tagTex.image;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, TAG_W, TAG_H);
    ctx.font = TAG_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = this.name.toUpperCase();
    const w = Math.min(TAG_W - 28, ctx.measureText(text).width);
    // skewed dark plate with an accent edge, like the HUD panels
    const x0 = TAG_W / 2 - w / 2 - 14;
    const x1 = TAG_W / 2 + w / 2 + 14;
    ctx.fillStyle = 'rgba(11, 16, 32, 0.78)';
    ctx.beginPath();
    ctx.moveTo(x0 + 8, 10);
    ctx.lineTo(x1, 10);
    ctx.lineTo(x1 - 8, 54);
    ctx.lineTo(x0, 54);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffc400';
    ctx.beginPath();
    ctx.moveTo(x0 + 8, 10);
    ctx.lineTo(x0 + 13, 10);
    ctx.lineTo(x0 + 5, 54);
    ctx.lineTo(x0, 54);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, TAG_W / 2 + 3, 33, TAG_W - 36);
    this._tagTex.needsUpdate = true;
  }

  _disposeModel() {
    for (const car of [this._car, this._carFar]) {
      if (!car) continue;
      this.group.remove(car.root);
      try {
        car.dispose?.();
      } catch {
        /* ignore */
      }
    }
    this._car = null;
    this._carFar = null;
    this._far = false;
    if (this._standIn) {
      this.group.remove(this._standIn.mesh, this._standIn.lights);
      this._standIn.dispose();
      this._standIn = null;
    }
  }

  dispose() {
    this._disposeModel();
    if (this._tag) {
      this._tag.material.dispose();
      this._tagTex.dispose();
      this._tag = null;
    }
    this.game.scene.remove(this.group);
  }
}

// ---- stand-in car ------------------------------------------------------------------------------------
function colored(geometry, r, g, b) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // darker towards the ground: cheap baked ambient occlusion
    const shade = 0.72 + 0.28 * Math.min(1, Math.max(0, geo.attributes.position.getY(i) / 1.2));
    col[i * 3] = r * shade;
    col[i * 3 + 1] = g * shade;
    col[i * 3 + 2] = b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  return geo;
}

/** Low-poly car of the given half extents (origin on the ground, forward = -Z). */
function buildStandIn(half, colorInt) {
  const c = new THREE.Color(colorInt).convertSRGBToLinear();
  const w = half.x * 2;
  const len = half.z * 2;
  const hgt = half.y * 2;
  const wheelR = Math.min(0.36, hgt * 0.24);
  const bodyH = hgt * 0.42;
  const cabinH = hgt - bodyH - wheelR * 0.55;
  const parts = [];

  const body = new THREE.BoxGeometry(w, bodyH, len);
  body.translate(0, wheelR * 0.55 + bodyH / 2, 0);
  parts.push(colored(body, c.r, c.g, c.b));

  // cabin: tapered box (narrower roof, raked screens)
  const cabin = new THREE.BoxGeometry(w * 0.86, cabinH, len * 0.5);
  const p = cabin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * 0.84);
      p.setZ(i, p.getZ(i) * 0.7);
    }
  }
  cabin.translate(0, wheelR * 0.55 + bodyH + cabinH / 2, len * 0.06);
  cabin.computeVertexNormals();
  parts.push(colored(cabin, 0.07, 0.1, 0.13));

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 10);
      wheel.rotateZ(Math.PI / 2);
      wheel.translate(sx * (half.x - 0.1), wheelR, sz * len * 0.31);
      parts.push(colored(wheel, 0.035, 0.035, 0.04));
    }
  }
  const geometry = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  const material = worldMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);

  const lampParts = [];
  for (const sx of [-1, 1]) {
    const lamp = new THREE.BoxGeometry(w * 0.26, bodyH * 0.3, 0.06);
    lamp.translate(sx * w * 0.32, wheelR * 0.55 + bodyH * 0.7, half.z + 0.02);
    lampParts.push(lamp);
  }
  const lampGeo = mergeGeometries(lampParts, false);
  for (const g of lampParts) g.dispose();
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.03, 0.03), fog: true });
  const lights = new THREE.Mesh(lampGeo, lampMat);

  return {
    mesh,
    lights,
    dispose() {
      geometry.dispose();
      material.dispose();
      lampGeo.dispose();
      lampMat.dispose();
    },
  };
}
