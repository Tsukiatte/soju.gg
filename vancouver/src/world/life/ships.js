// Ships and boats of the ambient-life system. Every vessel is a pure function of the life clock, so all
// players in a room see the same SeaBus and the same ferry. One SlotBatch draw call for every hull plus one
// alpha-blended draw call for the wakes.
//
//   anchored freighters in English Bay (bows into a slowly veering wind, swinging on their chains)
//   a cruise ship alongside Canada Place, two SeaBuses, BC-Ferries-style ferries out of Tsawwassen and
//   Horseshoe Bay, tugs with barges / log booms on the Fraser main arm, sailboats and little passenger
//   ferries in False Creek and English Bay.
//
// Public surface: createShips(game, lights) -> { meshes, update(t, ax, az), verify(world) -> badCount,
//                 stats, vessels, dispose() }
import * as THREE from 'three';
import { sharedUniforms, GLSL } from '../../render/shaderlib.js';
import { llToXZ, DEG } from '../../core/geo.js';
import { buildModel } from '../mesh/lifeModels.js';
import { SlotBatch } from './batch.js';
import { Path, shuttle, hash1, smooth, TAU } from './common.js';
import * as WP from './waypoints.js';

const MAX_WAKES = 48;
const WAKE_Y = 0.07; // above the water plane (y = 0)
const HIDE_RANGE = 30000; // vessels further than this from the camera are not drawn
const LC_SEA = 1;

const _p = { x: 0, y: 0, z: 0, yaw: 0 };
const _q = { x: 0, y: 0, z: 0, yaw: 0 };
const _sh = { s: 0, v: 0, dock: 0, dwell: 0 };
const _ll = { x: 0, z: 0 };

/** Direction the wind blows FROM (compass rad): a westerly that veers slowly. Anchored ships head into it. */
export function windFrom(t) {
  return (275 + 16 * Math.sin(t / 700) + 6 * Math.sin(t / 173 + 1.3)) * DEG;
}

function wakeTexture() {
  const W = 128;
  const H = 256;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1); // 0 at the bow, 1 at the tail
    for (let x = 0; x < W; x++) {
      const u = Math.abs((x + 0.5) / W - 0.5);
      // thin foam lines: two diverging bow-wave arms, a second fainter pair inside them, a churned core
      const n = hash1(x * 131 + y * 7919) * 0.5 + hash1((x >> 1) * 31 + (y >> 4) * 101) * 0.5;
      const armW = 0.011 + 0.016 * v;
      const arm = Math.exp(-(((u - 0.45 * v) / armW) ** 2)) * Math.pow(1 - v, 0.9);
      const arm2 = Math.exp(-(((u - 0.24 * v) / (armW * 0.8)) ** 2)) * Math.pow(1 - v, 1.6) * 0.35;
      const coreW = 0.022 + 0.035 * v;
      const core = Math.exp(-((u / coreW) ** 2)) * Math.pow(1 - v, 2.0);
      let a = Math.max(arm * 0.8, arm2, core * 0.9) * (0.35 + 0.9 * n);
      a *= smooth(0, 0.03, v) * (1 - smooth(0.75, 1, v));
      const o = (y * W + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createWakes() {
  const pos = new Float32Array(MAX_WAKES * 12);
  const uv = new Float32Array(MAX_WAKES * 8);
  const alpha = new Float32Array(MAX_WAKES * 4);
  const idx = new Uint16Array(MAX_WAKES * 6);
  for (let i = 0; i < MAX_WAKES; i++) {
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aAlpha = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aAlpha', aAlpha);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const tex = wakeTexture();
  const material = new THREE.ShaderMaterial({
    uniforms: { ...sharedUniforms, uMap: { value: tex } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vWorldPos;
varying vec3 vLight;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vLight = vsLight(vec3(0.0, 1.0, 0.0));
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`,
    fragmentShader: /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uMap;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vWorldPos;
varying vec3 vLight;
void main() {
  float a = texture2D(uMap, vUv).a * vAlpha;
  if (a < 0.01) discard;
  vec3 c = vec3(0.92, 0.96, 0.98) * min(vLight, vec3(1.15));
  gl_FragColor = vec4(vsApplyFog(c, vWorldPos), a);
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 6;
  mesh.name = 'life-wakes';
  let n = 0;
  return {
    mesh,
    begin() {
      n = 0;
    },
    /** bow point (relative to the anchor), travel yaw, length, width, opacity */
    add(x, z, yaw, len, width, a) {
      if (n >= MAX_WAKES) return;
      const fx = Math.sin(yaw), fz = -Math.cos(yaw);
      const rx = -fz * width * 0.5, rz = fx * width * 0.5;
      const bx = x - fx * len, bz = z - fz * len;
      const o = n * 12;
      pos[o] = x - rx; pos[o + 1] = WAKE_Y; pos[o + 2] = z - rz;
      pos[o + 3] = x + rx; pos[o + 4] = WAKE_Y; pos[o + 5] = z + rz;
      pos[o + 6] = bx + rx; pos[o + 7] = WAKE_Y; pos[o + 8] = bz + rz;
      pos[o + 9] = bx - rx; pos[o + 10] = WAKE_Y; pos[o + 11] = bz - rz;
      alpha[n * 4] = alpha[n * 4 + 1] = alpha[n * 4 + 2] = alpha[n * 4 + 3] = a;
      n++;
    },
    end() {
      geo.setDrawRange(0, n * 6);
      aPos.needsUpdate = true;
      aAlpha.needsUpdate = true;
    },
    get count() {
      return n;
    },
    dispose() {
      geo.dispose();
      material.dispose();
      tex.dispose();
    },
  };
}

/** Closed loop up one side of a channel centreline and back down the other (keep-right traffic). */
function channelLoop(ll, off) {
  const pts = ll.map((p) => llToXZ(p[1], p[0], { x: 0, z: 0 }));
  const xs = [];
  const zs = [];
  const pass = (arr) => {
    for (let i = 0; i < arr.length; i++) {
      const a = arr[Math.max(0, i - 1)], b = arr[Math.min(arr.length - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      xs.push(arr[i].x - dz * off);
      zs.push(arr[i].z + dx * off);
    }
  };
  pass(pts);
  pass(pts.slice().reverse());
  return Path.fromXZ(xs, zs, { closed: true, step: 40 });
}

export function createShips(game, lights) {
  const models = [];
  const vessels = [];
  const add = (model, variant, def) => {
    const m = buildModel(model, variant);
    const v = { slot: models.length, m, model, len: m.length, beam: m.beam, x: 0, z: 0, yaw: 0, speed: 0, visible: false, ...def };
    models.push(m);
    vessels.push(v);
    return v;
  };

  // --- English Bay anchorage ---------------------------------------------------------------
  WP.ANCHORAGES.forEach((a, i) => {
    llToXZ(a[1], a[0], _ll);
    add(a[2] === 'container' ? 'containerShip' : 'bulkCarrier', i, {
      type: 'anchor', ax: _ll.x, az: _ll.z, chain: 150 + hash1(i * 5) * 60, phase: hash1(i * 9 + 1) * TAU,
    });
  });
  // --- cruise ship at Canada Place -------------------------------------------------------------
  llToXZ(WP.CRUISE_BERTH.lon, WP.CRUISE_BERTH.lat, _ll);
  add('cruiseShip', 0, { type: 'static', sx: _ll.x, sz: _ll.z, syaw: WP.CRUISE_BERTH.yawDeg * DEG, bob: 0 });
  // --- SeaBus ------------------------------------------------------------------------------------
  const seabusPath = new Path(WP.SEABUS, { step: 25 });
  for (let i = 0; i < 2; i++) {
    add('seabus', 0, {
      type: 'shuttle', path: seabusPath, cruise: 11.5, accel: 0.3, dwellA: 55, dwellB: 55, offset: i * 0.5,
      doubleEnded: true, wake: 1.0,
    });
  }
  // --- big ferries -------------------------------------------------------------------------------
  const ferryDefs = [
    [WP.FERRY_TSAWWASSEN_SOUTH, 0], [WP.FERRY_TSAWWASSEN_SOUTH, 0.5], [WP.FERRY_TSAWWASSEN_WEST, 0.27], [WP.FERRY_HORSESHOE_BAY, 0.1],
  ];
  ferryDefs.forEach((d, i) => {
    add('ferry', i, {
      type: 'shuttle', path: new Path(d[0], { step: 40 }), cruise: 10.5, accel: 0.1, dwellA: 150, dwellB: 40, offset: d[1],
      doubleEnded: true, hideAtFar: true, wake: 1.0,
    });
  });
  // --- Fraser main arm: tugs towing barges and log booms ----------------------------------------
  const fraser = channelLoop(WP.FRASER_MAIN_ARM, 60);
  for (let i = 0; i < 5; i++) {
    const s0 = (i / 5 + hash1(i * 3 + 2) * 0.08) * fraser.length;
    add('tug', i, { type: 'loop', path: fraser, cruise: 3.4, s0, bob: 0.02, wake: 0.7 });
    if (i % 5 < 3) add('barge', i, { type: 'loop', path: fraser, cruise: 3.4, s0: s0 - 82, bob: 0, wake: 0.25 });
    else add('logBoom', i, { type: 'loop', path: fraser, cruise: 3.4, s0: s0 - 100, bob: 0, wake: 0 });
  }
  // --- sailboats ---------------------------------------------------------------------------------
  WP.SAIL_LOOPS.forEach((loop, li) => {
    const path = new Path(loop, { closed: true, step: 30 });
    for (let i = 0; i < 3; i++) {
      add('sailboat', li + i, {
        type: 'loop', path, cruise: 2.6 + hash1(li * 7 + i) * 0.9, s0: (i / 3 + hash1(li * 11 + i) * 0.1) * path.length,
        bob: 0.05, heel: 0.16, wake: 0.45,
      });
    }
  });
  WP.MOORED.forEach((mo, i) => {
    llToXZ(mo[1], mo[0], _ll);
    add('sailboat', 4 + (i % 4), { type: 'static', sx: _ll.x, sz: _ll.z, syaw: mo[2] * DEG, bob: 0.05, phase: i * 1.7 });
  });
  // --- False Creek mini ferries ------------------------------------------------------------------
  const fc = new Path(WP.FALSE_CREEK, { step: 12 });
  const fcw = new Path(WP.FALSE_CREEK_WEST, { step: 12 });
  for (let i = 0; i < 3; i++) {
    add('miniFerry', i, { type: 'shuttle', path: fc, cruise: 3.6, accel: 0.4, dwellA: 30, dwellB: 30, offset: i / 3, bob: 0.04, wake: 0.5 });
  }
  for (let i = 0; i < 2; i++) {
    add('miniFerry', i + 3, { type: 'shuttle', path: fcw, cruise: 3.6, accel: 0.4, dwellA: 30, dwellB: 30, offset: i / 2, bob: 0.04, wake: 0.5 });
  }

  const batch = new SlotBatch(models);
  const wakes = createWakes();
  const stats = { vessels: vessels.length, visible: 0, wakes: 0, triangles: batch.triangles + MAX_WAKES * 2, badWaypoints: -1 };

  function place(v, t) {
    v.speed = 0;
    v.dir = 1;
    v.scale = 1;
    switch (v.type) {
      case 'anchor': {
        const yaw = windFrom(t) + 0.1 * Math.sin(t / 95 + v.phase) + 0.025 * Math.sin(t / 41 + v.phase * 2.1);
        const d = v.chain + v.len * 0.5;
        v.x = v.ax - Math.sin(yaw) * d;
        v.z = v.az + Math.cos(yaw) * d;
        v.yaw = yaw;
        break;
      }
      case 'static':
        v.x = v.sx;
        v.z = v.sz;
        v.yaw = v.syaw + (v.bob ? 0.06 * Math.sin(t / 23 + (v.phase || 0)) : 0);
        break;
      case 'shuttle': {
        const L = v.path.length;
        if (!v.period) {
          const ta = v.cruise / v.accel;
          const T = v.cruise * ta >= L ? 2 * Math.sqrt(L / v.accel) : (L - v.cruise * ta) / v.cruise + 2 * ta;
          v.period = 2 * T + v.dwellA + v.dwellB; // constant: the offset fraction stays stable
        }
        const period = v.period;
        shuttle(t + v.offset * period, L, v.cruise, v.accel, v.dwellA, v.dwellB, _sh);
        v.path.sample(_sh.s, _p, Math.max(6, v.len * 0.4));
        v.x = _p.x;
        v.z = _p.z;
        v.speed = Math.abs(_sh.v);
        v.dir = _sh.v < 0 ? -1 : 1;
        if (v.doubleEnded) {
          v.yaw = _p.yaw;
        } else if (_sh.dock === 2) {
          v.yaw = _p.yaw + Math.PI * smooth(0.15, 0.85, _sh.dwell);
          v.dir = 1;
        } else if (_sh.dock === 1) {
          v.yaw = _p.yaw + Math.PI * (1 - smooth(0.15, 0.85, _sh.dwell));
          v.dir = 1;
        } else {
          v.yaw = _sh.v < 0 ? _p.yaw + Math.PI : _p.yaw;
          v.dir = 1;
        }
        if (v.hideAtFar && _sh.dock === 2) v.scale = 0;
        break;
      }
      case 'loop': {
        const s = v.s0 + t * v.cruise;
        v.path.sample(s, _p, Math.max(6, v.len * 0.5));
        v.x = _p.x;
        v.z = _p.z;
        v.yaw = _p.yaw;
        v.speed = v.cruise;
        break;
      }
      default:
        break;
    }
  }

  return {
    meshes: [batch.mesh, wakes.mesh],
    vessels,
    stats,
    /** Check every water path / berth against the landclass grid. Returns the number of points on land. */
    verify(world) {
      let bad = 0;
      const check = (x, z, what) => {
        const lc = world.landclassAt(x, z);
        if (lc !== LC_SEA && lc !== 0 && lc !== 2) {
          bad++;
          if (bad <= 12) console.warn(`[life] waypoint on land (class ${lc}): ${what} at x=${x.toFixed(0)} z=${z.toFixed(0)}`);
        }
      };
      const seen = new Set();
      for (const v of vessels) {
        if (v.path && !seen.has(v.path)) {
          seen.add(v.path);
          for (let s = 0; s <= v.path.length; s += 50) {
            v.path.posAt(s, _q);
            check(_q.x, _q.z, v.model + ' path');
          }
        } else if (v.type === 'anchor') {
          check(v.ax, v.az, v.model + ' anchorage');
        } else if (v.type === 'static') {
          for (let k = -2; k <= 2; k++) {
            check(v.sx + Math.sin(v.syaw) * k * v.len * 0.22, v.sz - Math.cos(v.syaw) * k * v.len * 0.22, v.model + ' berth');
          }
        }
      }
      stats.badWaypoints = bad;
      return bad;
    },
    update(t, ax, az) {
      const cam = game.camera.position;
      const night = sharedUniforms.uNight.value;
      wakes.begin();
      let vis = 0;
      for (let i = 0; i < vessels.length; i++) {
        const v = vessels[i];
        place(v, t);
        const dx = v.x - cam.x, dz = v.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (v.scale === 0 || d2 > HIDE_RANGE * HIDE_RANGE) {
          batch.hide(v.slot);
          v.visible = false;
          continue;
        }
        v.visible = true;
        vis++;
        let roll = 0;
        let pitch = 0;
        let y = 0;
        if (v.bob) {
          const ph = v.slot * 1.9;
          roll = v.bob * Math.sin(t * 1.1 + ph) + (v.heel || 0);
          pitch = v.bob * 0.5 * Math.sin(t * 0.8 + ph * 1.3);
          y = 0.06 * Math.sin(t * 0.9 + ph);
        }
        batch.set(v.slot, v.x - ax, y, v.z - az, v.yaw, pitch, roll, 1, 0);
        if (v.speed > 0.6 && v.wake) {
          const k = Math.min(1, v.speed / v.cruise);
          const travelYaw = v.dir < 0 ? v.yaw + Math.PI : v.yaw;
          const len = Math.min(460, v.len * (1.5 + v.speed * 0.3)) * (0.4 + 0.6 * k);
          const bx = v.x + Math.sin(travelYaw) * v.len * 0.42 - ax;
          const bz = v.z - Math.cos(travelYaw) * v.len * 0.42 - az;
          wakes.add(bx, bz, travelYaw, len, v.beam * 1.5 + len * 0.34, v.wake * (0.35 + 0.65 * k));
        }
        if (night > 0.02 && d2 < 26000 * 26000) {
          const L = v.m.lights;
          const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
          for (let k = 0; k < L.length; k++) {
            const l = L[k];
            lights.add(v.x + l[0] * cy - l[2] * sy, l[1] + y, v.z + l[0] * sy + l[2] * cy, l[3], l[4], v.slot * 0.137 + k * 0.31, 1);
          }
        }
      }
      wakes.end();
      stats.visible = vis;
      stats.wakes = wakes.count;
    },
    dispose() {
      batch.dispose();
      wakes.dispose();
    },
  };
}
