// Time-trial ghost: records the player's run at 10 Hz and replays the best one as a translucent car.
//
//   new Ghost(game, race)      owned by race.js, which calls
//   ghost.onRaceStart(route, timeTrial)   start recording (always) and playback (time trial with a saved run)
//   ghost.update(dt)   ghost.onLap(lapTime)   ghost.onFinish(time, isNewBest)   ghost.onRaceEnd()
//   Ghost.load(routeId) -> {time, laps, carId, hz, data:Int32Array [x,y,z,yaw] (cm / mrad)} | null
//   Ghost.clear(routeId)
//
// Storage: localStorage 'vansim.ghost.v1.<routeId>' = {time, laps, carId, hz, d:[ints]} (one per route:
// the best complete run; the same lap count is required for playback).
import * as THREE from 'three';

const KEY = 'vansim.ghost.v1.';
const HZ = 10;
const MAX_SECONDS = 900;
const GHOST_COLOR = 0x7fe9ff;
const GHOST_OPACITY = 0.38;

export class Ghost {
  constructor(game, race) {
    this.game = game;
    this.race = race;
    this.rec = null; // {routeId, laps, samples:[]}
    this.play = null; // {data, n, mesh}
    this.mesh = null;
  }

  static load(routeId) {
    try {
      const raw = localStorage.getItem(KEY + routeId);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || !Array.isArray(o.d) || o.d.length < 8) return null;
      return { time: o.time, laps: o.laps, carId: o.carId, hz: o.hz || HZ, data: Int32Array.from(o.d) };
    } catch {
      return null;
    }
  }
  static clear(routeId) {
    try {
      localStorage.removeItem(KEY + routeId);
    } catch { /* storage unavailable */ }
  }

  onRaceStart(route, timeTrial) {
    this.onRaceEnd();
    this.rec = { routeId: route.id, laps: this.race.laps, samples: [], next: 0 };
    if (!timeTrial) return;
    const saved = Ghost.load(route.id);
    if (!saved || saved.laps !== this.race.laps) return;
    const mesh = this._buildMesh(saved.carId);
    mesh.visible = false;
    this.game.scene.add(mesh);
    this.play = { data: saved.data, n: saved.data.length >> 2, hz: saved.hz, time: saved.time };
    this.mesh = mesh;
  }

  _buildMesh(carId) {
    const mat = new THREE.MeshBasicMaterial({ color: GHOST_COLOR, transparent: true, opacity: GHOST_OPACITY, depthWrite: false, fog: false });
    const mods = this.race._mods || {};
    try {
      const spec = mods.cars?.getCar?.(carId);
      if (spec && mods.factory?.buildCarLod1Geometry) {
        const m = new THREE.Mesh(mods.factory.buildCarLod1Geometry(spec), mat);
        m.userData.sharedGeometry = true; // cached by the car factory: never dispose it here
        return m;
      }
    } catch (err) {
      console.warn('[race] ghost car model unavailable, using a box', err);
    }
    const geo = new THREE.BoxGeometry(1.8, 1.1, 4.3);
    geo.translate(0, 0.75, 0);
    return new THREE.Mesh(geo, mat);
  }

  update() {
    const race = this.race;
    if (race.state !== 'racing' && race.state !== 'finished') return;
    const t = race.time;
    const rec = this.rec;
    const v = race.playerRacer?.vehicle;
    if (rec && v && race.state === 'racing' && t >= rec.next && t < MAX_SECONDS) {
      rec.next = Math.max(rec.next + 1 / HZ, t - 0.05);
      rec.samples.push(Math.round(v.pos.x * 100), Math.round(v.pos.y * 100), Math.round(v.pos.z * 100), Math.round(v.yaw * 1000));
    }
    const p = this.play;
    if (!p || !this.mesh) return;
    const f = Math.max(0, t) * p.hz;
    const i = Math.min(p.n - 1, Math.floor(f));
    const j = Math.min(p.n - 1, i + 1);
    const a = f - Math.floor(f);
    const d = p.data;
    const yaw0 = d[i * 4 + 3] / 1000;
    let dy = d[j * 4 + 3] / 1000 - yaw0;
    dy = ((dy + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    this.mesh.position.set(
      (d[i * 4] + (d[j * 4] - d[i * 4]) * a) / 100,
      (d[i * 4 + 1] + (d[j * 4 + 1] - d[i * 4 + 1]) * a) / 100,
      (d[i * 4 + 2] + (d[j * 4 + 2] - d[i * 4 + 2]) * a) / 100);
    this.mesh.rotation.y = -(yaw0 + dy * a);
    // hide while it overlaps the player (first metres) and after its run is over
    const far = !v || this.mesh.position.distanceToSquared(v.pos) > 9;
    this.mesh.visible = t >= 0 && f < p.n && far;
  }

  onLap() {}

  /** Save the finished run when it is the best one for this route. */
  onFinish(time, isNewBest) {
    const rec = this.rec;
    if (!rec || rec.samples.length < 8) return;
    const saved = Ghost.load(rec.routeId);
    if (!isNewBest && saved && saved.laps === rec.laps && saved.time <= time) return;
    try {
      const pl = this.game.player || this.game.systems.player;
      localStorage.setItem(KEY + rec.routeId, JSON.stringify({ time, laps: rec.laps, carId: pl?.carId || null, hz: HZ, d: rec.samples }));
    } catch (err) {
      console.warn('[race] ghost not saved (storage full or unavailable)', err);
    }
    this.rec = null;
  }

  onRaceEnd() {
    if (this.mesh) {
      this.game.scene.remove(this.mesh);
      if (!this.mesh.userData.sharedGeometry) this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    }
    this.mesh = null;
    this.play = null;
    this.rec = null;
  }
}
