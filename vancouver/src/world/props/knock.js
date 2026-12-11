// Knocked-over props: short-lived falling / tumbling copies with simple scripted physics.
//   const f = new FallingProps(scene, material, game)
//   f.spawn(prop, modelName, options, dirX, dirZ, speed)   prop = placement Prop (x, y, z, yaw, t)
//   f.update(dt) / f.dispose() / f.count
// Tall props (poles, signs) hinge over at the base in the direction of the hit; small ones (cones, bins,
// hydrants, boxes) are tossed, bounce once and come to rest on their side. A hydrant leaves a water jet.
import * as THREE from 'three';
import { PropWriter, MODELS as BASE_MODELS } from '../mesh/propMesh.js';
import { SIGN_MODELS } from './signModels.js';

const MODELS = { ...BASE_MODELS, ...SIGN_MODELS };

const MAX_ACTIVE = 20;
const LIFE = 7.0; // seconds before a copy is removed
const G = 9.81;
const _axis = new THREE.Vector3();

export class FallingProps {
  constructor(scene, material, game) {
    this.scene = scene;
    this.material = material;
    this.game = game;
    this.items = [];
    this.jets = [];
    this.writer = new PropWriter(1024, 2048);
  }
  get count() {
    return this.items.length;
  }

  spawn(pr, model, o, dirX, dirZ, speed, tall, jet) {
    const w = this.writer;
    w.reset();
    w.origin(pr.x, pr.y, pr.z).place(pr.x, pr.y, pr.z, pr.yaw);
    MODELS[model](w, o);
    if (w.overflow || !w.nv) {
      w.reset();
      return;
    }
    const d = w.flush();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    g.setAttribute('aNrm', new THREE.BufferAttribute(d.nrm, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(d.col, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    g.setAttribute('aFx', new THREE.BufferAttribute(d.fx, 4, true));
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    const h = Math.max(0.5, d.max[1]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h / 2, 0), h + 2);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.position.set(pr.x, pr.y, pr.z);
    mesh.frustumCulled = false; // it swings around its base; cheap and short-lived
    this.scene.add(mesh);
    const v = Math.min(speed, 45);
    this.items.push({
      mesh, t: 0, tall, h,
      ax: dirZ, az: -dirX, // rotation axis = up x dir: the top goes with the hit direction
      ang: 0, angVel: tall ? Math.min(4.5, 0.6 + (v * 1.6) / h) : 3 + v * 0.25,
      vx: dirX * v * (tall ? 0.12 : 0.55), vz: dirZ * v * (tall ? 0.12 : 0.55), vy: tall ? 0 : 2.2 + v * 0.11,
      y0: pr.y, landed: tall,
    });
    if (jet) this.jets.push({ x: pr.x, y: pr.y + 0.15, z: pr.z, t: 0, acc: 0 });
    while (this.items.length > MAX_ACTIVE) this._remove(0);
  }

  update(dt) {
    if (dt > 0.05) dt = 0.05;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      if (it.t > LIFE) {
        this._remove(i);
        continue;
      }
      const m = it.mesh;
      if (it.tall) {
        // inverted pendulum about the base until it lies on the ground, with one small bounce
        if (it.ang < 1.5 || it.angVel > 0.05) {
          it.angVel += ((1.5 * G) / it.h) * Math.sin(Math.max(it.ang, 0.05)) * dt;
          it.ang += it.angVel * dt;
          if (it.ang >= 1.5) {
            it.ang = 1.5;
            it.angVel = it.angVel > 1.2 ? -it.angVel * 0.22 : 0;
          }
        }
      } else {
        if (!it.landed || it.vy > 0) {
          it.vy -= G * dt;
          m.position.y += it.vy * dt;
          it.ang += it.angVel * dt;
          if (m.position.y <= it.y0 + 0.12 && it.vy < 0) {
            m.position.y = it.y0 + 0.12;
            it.landed = true;
            it.vy = it.vy < -2.5 ? -it.vy * 0.3 : 0;
            it.vx *= 0.55;
            it.vz *= 0.55;
            it.angVel *= 0.5;
          }
        } else {
          // settle on its side
          const target = Math.round((it.ang - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
          it.ang += (target - it.ang) * Math.min(1, dt * 8);
        }
      }
      const drag = Math.exp(-(it.landed ? 2.6 : 0.2) * dt);
      it.vx *= drag;
      it.vz *= drag;
      m.position.x += it.vx * dt;
      m.position.z += it.vz * dt;
      m.quaternion.setFromAxisAngle(_axis.set(it.ax, 0, it.az), it.ang);
      const s = it.t > LIFE - 0.4 ? Math.max(0.01, (LIFE - it.t) / 0.4) : 1;
      m.scale.setScalar(s);
    }
    const fx = this.game.systems.fx;
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i];
      j.t += dt;
      j.acc += dt;
      if (j.t > 6) {
        this.jets.splice(i, 1);
        continue;
      }
      if (j.acc > 0.07) {
        j.acc = 0;
        const k = 1 - j.t / 7;
        fx?.emit?.('splash', j.x, j.y, j.z, { count: 3, vy: 9.5 * k, spread: 1.1, size: 0.55, life: 1.1, gravity: 9.8 });
      }
    }
  }

  _remove(i) {
    const it = this.items[i];
    this.scene.remove(it.mesh);
    it.mesh.geometry.dispose();
    this.items.splice(i, 1);
  }

  dispose() {
    while (this.items.length) this._remove(this.items.length - 1);
    this.jets.length = 0;
  }
}
