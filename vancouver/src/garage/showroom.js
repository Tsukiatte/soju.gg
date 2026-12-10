// Showroom: the PS2-style car-select stage of the garage.
//
// A turntable studio built 3 km below the world under the streaming focus (game.focus is never moved):
// dark glossy floor that shows a mirrored copy of the car, light pools, a ring of light bars and a
// backdrop dome that hides the sky and the world. While it is active the camera is overridden
// (game.systems.cameras.setOverride), its far plane is pulled in so the whole world is frustum-culled,
// and the shared lighting uniforms are overwritten with a studio look after the sky has run.
//
//   const showroom = createShowroom(game, { buildCar, studio })
//   showroom.enter()  showroom.leave()            cut to black + fade in, both ways
//   showroom.show(spec, colorHex, {dir, instant, finish})  swap the car (old one slides out, new one drops in)
//   showroom.setColor(colorHex, finish?)           repaint the current car; finish 'solid' | 'metallic' | 'pearl' |
//                                                  'matte' when the factory supports it (showroom.supportsFinish)
//   showroom.frame(cx, width)  the part of the screen the UI leaves free (fractions of the width)
//   showroom.spin(dir)      hold-to-spin (-1 | 0 | 1, call every frame a key is held)
//   showroom.drag(dxPixels) mouse drag             showroom.zoom(delta)  wheel (+ = closer)
//   showroom.update(dt)     animation              showroom.lateUpdate(dt)  lighting + camera
//   showroom.active, showroom.current -> {spec, color} | null, showroom.stats(), showroom.dispose()
//
// Draw calls while open: backdrop 1, light bars 1, floor 1, turntable 1 + the car and its mirror image.
import * as THREE from 'three';
import { likeSample, defaultColor, toInt } from './catalog.js';
import { SHOWROOM_LOOK } from './studio.js';
import { getMods } from './mods.js';

// ---- stage -----------------------------------------------------------------------------------------
const STAGE_Y = -3000; // metres: far below any terrain or sea floor
const DOME_RADIUS = 60;
const FLOOR_RADIUS = 58;
const TURNTABLE_RADIUS = 3.5;
const FLOOR_ALPHA = 0.74; // 1 - reflectivity of the floor
const BAR_COUNT = 13;
const BAR_ARC = Math.PI * 1.1; // bars cover this arc behind the car
const BAR_RADIUS = 36;
const BAR_WIDTH = 1.5;
const BAR_Y = [0.9, 12];
const ACCENT = [1.0, 0.56, 0.0]; // linear rgb of the UI accent yellow (#ffc400)
const SHADOW_STRENGTH = 0.62;
const MIRROR_LOD = 0; // the reflection is the full model: rims and lamps show in the floor

// ---- camera ----------------------------------------------------------------------------------------
const CAM_FOV = 30; // degrees, vertical: long lens, flattering for cars
const CAM_FAR = 160; // everything of the real world (>= 3 km away) is culled
const CAR_SCREEN_SHARE = 0.36; // car length as a share of the screen width (side-on), at most
const CAR_FRAME_SHARE = 0.86; // ... and of the width the UI leaves free (showroom.frame)
const CAM_HEIGHT = 1.28;
const LOOK_HEIGHT = 0.46;
const ZOOM_RANGE = [0.62, 1.35];
const ZOOM_STEP = 0.1;
const MIN_ASPECT = 1.25;

// ---- motion ----------------------------------------------------------------------------------------
const HERO_ANGLE = Math.PI - 0.62; // turntable angle on entry: front three-quarter view
const AUTO_SPIN = 0.24; // rad/s
const KEY_SPIN = 2.2; // rad/s while a key is held
const DRAG_RAD_PER_PX = 0.0085;
const IDLE_BEFORE_AUTO = 1.6; // seconds without input before the slow spin resumes
const SWAP_DEBOUNCE = 0.08; // seconds a selection must be stable before the car is built
const DROP_HEIGHT = 0.85;
const DROP_GRAVITY = 30;
const DIP = { amount: 0.045, decay: 8, freq: 21, time: 0.7 };
const SLIDE_OUT = { time: 0.2, dist: 13 };
const LIGHT_FLICKS = [0.42, 0.47, 0.54]; // seconds after the swap: on, off, on
const FADE_IN = 0.3;

const BACKDROP_FS = /* glsl */ `
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = abs(d.y);                         // mirrored below the floor: the floor "reflects" the wall
  vec3 glow = vec3(0.05, 0.085, 0.17);
  vec3 low = vec3(0.012, 0.018, 0.04);
  vec3 high = vec3(0.002, 0.003, 0.006);
  vec3 c = mix(glow, low, smoothstep(0.0, 0.085, h));
  c = mix(c, high, smoothstep(0.06, 0.42, h));
  float a = atan(d.x, d.z);
  float seam = abs(fract(a * 36.0 / 6.2831853) - 0.5);
  c *= 1.0 - 0.3 * smoothstep(0.035, 0.0, seam) * smoothstep(0.5, 0.05, h);   // wall panel seams
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const FLOOR_VS = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`;

// shared by the fixed floor and the rotating turntable disc (uTable = 1)
const FLOOR_FS = /* glsl */ `
uniform float uAlpha, uTable, uRadius;
uniform vec3 uAccent;
varying vec2 vP;
float pool(vec2 p, vec2 c, float r) { vec2 q = p - c; return exp(-dot(q, q) / (r * r)); }
void main() {
  float r = length(vP);
  vec3 c = vec3(0.006, 0.008, 0.014);
  float light = 0.95 * pool(vP, vec2(0.0), 6.5)
    + 0.4 * pool(vP, vec2(-12.0, -10.0), 5.5) + 0.4 * pool(vP, vec2(12.0, -10.0), 5.5)
    + 0.3 * pool(vP, vec2(0.0, -20.0), 7.0);
  c += vec3(0.06, 0.075, 0.115) * light * (1.0 - uTable) + vec3(0.075, 0.09, 0.13) * uTable;
  float w = 0.004 * (1.0 + r);                                               // lines widen with distance
  if (uTable > 0.5) {
    float a = atan(vP.y, vP.x);
    float band = smoothstep(uRadius - 0.34, uRadius - 0.34 + w, r) * (1.0 - smoothstep(uRadius - 0.1 - w, uRadius - 0.1, r));
    float dash = smoothstep(0.42, 0.46, abs(fract(a * 30.0 / 6.2831853) - 0.5));
    c = mix(c, uAccent * 0.8, band * dash);
    c += vec3(0.03, 0.036, 0.05) * smoothstep(w * 2.0, 0.0, abs(r - uRadius * 0.55));
  } else {
    float rim = smoothstep(uRadius, uRadius + w, r) * (1.0 - smoothstep(uRadius + 0.07, uRadius + 0.07 + w, r));
    c = mix(c, uAccent, rim);
    float guide = smoothstep(w * 2.5, 0.0, abs(fract(r / 4.0) - 0.5) * 4.0) * smoothstep(26.0, 6.0, r);
    c += vec3(0.02, 0.026, 0.04) * guide;
  }
  float d = (r - uRadius) / 0.9;
  c += uAccent * 0.1 * exp(-d * d);                                          // glow of the rim light
  gl_FragColor = vec4(c, uAlpha);
  #include <colorspace_fragment>
}`;

const BAR_FS = /* glsl */ `
varying vec2 vUv;
void main() {
  float x = abs(vUv.x * 2.0 - 1.0);
  float core = smoothstep(0.2, 0.1, x);
  float glow = exp(-x * x * 6.0);
  float ends = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  vec3 c = vec3(0.5, 0.66, 1.0) * (core * 0.85 + glow * 0.3) * ends;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const UV_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`;

const SHADOW_FS = /* glsl */ `
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec2 q = abs(vUv * 2.0 - 1.0);
  float a = smoothstep(1.0, 0.55, q.x) * smoothstep(1.0, 0.7, q.y);
  gl_FragColor = vec4(0.0, 0.0, 0.0, uStrength * a);
}`;

function buildStage() {
  const stage = new THREE.Group();
  stage.name = 'showroom';
  stage.visible = false;
  const disposables = [];
  const keep = (x) => (disposables.push(x), x);

  const backdrop = new THREE.Mesh(
    keep(new THREE.SphereGeometry(DOME_RADIUS, 36, 18)),
    keep(new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
}`,
      fragmentShader: BACKDROP_FS,
    })),
  );
  backdrop.renderOrder = -30;

  // light bars above the floor and their mirror images below it (seen through the glossy floor)
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const a = Math.PI + (i / (BAR_COUNT - 1) - 0.5) * BAR_ARC; // centred on -Z (behind the car)
    const cx = Math.sin(a) * BAR_RADIUS;
    const cz = Math.cos(a) * BAR_RADIUS;
    const tx = Math.cos(a) * BAR_WIDTH * 0.5;
    const tz = -Math.sin(a) * BAR_WIDTH * 0.5;
    for (const s of [1, -1]) {
      const b = pos.length / 3;
      pos.push(cx - tx, s * BAR_Y[0], cz - tz, cx + tx, s * BAR_Y[0], cz + tz, cx + tx, s * BAR_Y[1], cz + tz, cx - tx, s * BAR_Y[1], cz - tz);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const barGeo = keep(new THREE.BufferGeometry());
  barGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  barGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  barGeo.setIndex(idx);
  barGeo.computeBoundingSphere();
  const bars = new THREE.Mesh(barGeo, keep(new THREE.ShaderMaterial({
    vertexShader: UV_VS, fragmentShader: BAR_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  bars.renderOrder = -20;

  const floorUniforms = (table) => ({
    uAlpha: { value: FLOOR_ALPHA }, uTable: { value: table }, uRadius: { value: TURNTABLE_RADIUS }, uAccent: { value: new THREE.Vector3(...ACCENT) },
  });
  const floorMat = (table) => keep(new THREE.ShaderMaterial({
    uniforms: floorUniforms(table), vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, transparent: true, depthWrite: false,
  }));
  const floor = new THREE.Mesh(keep(new THREE.RingGeometry(TURNTABLE_RADIUS, FLOOR_RADIUS, 64, 1).rotateX(-Math.PI / 2)), floorMat(0));
  floor.renderOrder = -10;
  const table = new THREE.Mesh(keep(new THREE.CircleGeometry(TURNTABLE_RADIUS, 48).rotateX(-Math.PI / 2)), floorMat(1));
  table.renderOrder = -10;

  const shadowGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shadowMat = keep(new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: SHADOW_STRENGTH } }, vertexShader: UV_VS, fragmentShader: SHADOW_FS, transparent: true, depthWrite: false,
  }));

  for (const m of [backdrop, bars, floor]) {
    m.matrixAutoUpdate = false;
    m.updateMatrix();
  }
  stage.add(backdrop, bars, floor, table);
  return { stage, table, shadowGeo, shadowMat, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export function createShowroom(game, deps) {
  const { studio } = deps;
  const cams = () => game.systems.cameras;
  let built = null; // stage objects, created on first use
  let active = false;
  let current = null; // car instance on the turntable
  const outgoing = []; // instances sliding away
  let pending = null; // {spec, color, dir, t} waiting for the debounce
  let angle = HERO_ANGLE;
  let spinHold = 0;
  let idle = 99;
  let zoom = 1;
  let zoomTarget = 1;
  let dist = 12;
  const frame = { cx: 0.5, width: 1, key: '' }; // free part of the screen: centre and width as fractions
  let rain = null;
  let ownLights = null;
  let hadFlycam = false;
  const savedCam = { fov: 0, far: 0, valid: false };
  const target = new THREE.Vector3();
  const failed = new Set();
  let swaps = 0;

  function ensureBuilt() {
    if (built) return built;
    built = buildStage();
    game.scene.add(built.stage);
    return built;
  }

  // ---- car instances --------------------------------------------------------------------------------
  function makeInstance(spec, colorHex, finish) {
    const hex = likeSample(colorHex ?? defaultColor(spec), defaultColor(spec));
    let car;
    let mirror;
    try {
      car = deps.buildCar(spec, hex, { lod: 0, scale: 1 });
      mirror = deps.buildCar(spec, hex, { lod: MIRROR_LOD, scale: 1 });
      if (finish) {
        car.setColor(hex, finish);
        mirror.setColor(hex, finish);
      }
      car.setMods?.(getMods(spec.id));
    } catch (err) {
      if (!failed.has(spec.id)) console.error(`[garage] buildCar failed for "${spec.id}"`, err);
      failed.add(spec.id);
      car?.dispose?.();
      return null;
    }
    const pivot = new THREE.Group(); // rotates with the turntable
    const mirrorGroup = new THREE.Group();
    mirrorGroup.scale.y = -1;
    mirrorGroup.add(mirror.root);
    mirror.root.traverse((o) => {
      o.renderOrder = -15; // its transparent parts are drawn before the floor, which then dims them
    });
    if (mirror.shadow) mirror.shadow.visible = false;
    pivot.add(car.root, mirrorGroup);
    // factory cars bring their own blob shadow (car.setGround keeps it on the floor during the drop)
    let shadow = null;
    if (!(car.shadow && typeof car.setGround === 'function')) {
      const d = spec.dims || {};
      shadow = new THREE.Mesh(built.shadowGeo, built.shadowMat);
      shadow.scale.set((d.width || 1.8) * 1.22, 1, (d.length || 4.4) * 1.1);
      shadow.position.y = 0.014;
      shadow.renderOrder = -9;
      pivot.add(shadow);
    }
    built.stage.add(pivot);
    return {
      spec, color: hex, finish: finish || null, car, mirror, pivot, shadow, t: 0, flick: 0, slide: 0, slideDir: 1,
      bodyY: car.body ? car.body.position.y : 0, mirrorBodyY: mirror.body ? mirror.body.position.y : 0, landedAt: -1,
    };
  }
  function disposeInstance(inst) {
    built.stage.remove(inst.pivot);
    inst.car.dispose?.();
    inst.mirror.dispose?.();
  }
  const lights = (inst, on) => {
    try {
      inst.car.setLights?.({ head: on });
      inst.mirror.setLights?.({ head: on });
    } catch (err) {
      if (!failed.has('lights')) console.warn('[garage] setLights failed', err);
      failed.add('lights');
    }
  };

  function swapNow(spec, color, dir, instant, finish) {
    const inst = makeInstance(spec, color, finish);
    if (!inst) return;
    if (current) {
      if (instant) disposeInstance(current);
      else {
        current.slide = 1e-6;
        current.slideDir = dir >= 0 ? -1 : 1;
        outgoing.push(current);
        while (outgoing.length > 2) disposeInstance(outgoing.shift());
      }
    }
    current = inst;
    swaps++;
    inst.pivot.rotation.y = angle;
    lights(inst, false);
    if (instant) {
      inst.t = LIGHT_FLICKS[2] + 1;
      inst.landedAt = 0;
      inst.flick = 3;
      lights(inst, true);
    }
    fit();
  }

  /** Camera distance that makes the current car fill its share of the free screen width. */
  function fit() {
    if (!current) return;
    const len = (current.spec.dims && current.spec.dims.length) || 4.4;
    const aspect = Math.max(MIN_ASPECT, game.camera.aspect || 1.6);
    const tanHalfW = Math.tan((CAM_FOV * Math.PI) / 360) * aspect;
    dist = (len / 2 + 0.25) / (Math.min(CAR_SCREEN_SHARE, CAR_FRAME_SHARE * frame.width) * tanHalfW);
  }

  function animate(inst, dt) {
    inst.t += dt;
    // drop in, then the body settles on its springs
    const fall = DROP_HEIGHT - 0.5 * DROP_GRAVITY * inst.t * inst.t;
    let y = 0;
    if (inst.landedAt < 0) {
      if (fall > 0) y = fall;
      else inst.landedAt = inst.t;
    }
    inst.car.root.position.y = y;
    inst.mirror.root.position.y = y;
    if (inst.landedAt >= 0) {
      const tau = inst.t - inst.landedAt;
      const dip = tau < DIP.time ? DIP.amount * Math.exp(-DIP.decay * tau) * Math.sin(DIP.freq * tau) : 0;
      if (inst.car.body) inst.car.body.position.y = inst.bodyY - dip;
      if (inst.mirror.body) inst.mirror.body.position.y = inst.mirrorBodyY - dip;
    }
    if (inst.shadow) {
      const s = 1 + y * 0.5;
      const d = inst.spec.dims || {};
      inst.shadow.scale.set((d.width || 1.8) * 1.22 * s, 1, (d.length || 4.4) * 1.1 * s);
    } else inst.car.setGround(built.stage.position.y);
    // headlights flick on
    while (inst.flick < LIGHT_FLICKS.length && inst.t >= LIGHT_FLICKS[inst.flick]) {
      lights(inst, inst.flick % 2 === 0);
      inst.flick++;
    }
  }

  // ---- camera ---------------------------------------------------------------------------------------
  function cameraFn(camera) {
    const o = built.stage.position;
    const d = dist / zoom;
    camera.position.set(o.x, o.y + CAM_HEIGHT + (1 / zoom - 1) * 0.5, o.z + d);
    target.set(o.x, o.y + LOOK_HEIGHT + (((current && current.spec.dims && current.spec.dims.height) || 1.4) - 1.3) * 0.3, o.z);
    camera.lookAt(target);
    const key = frame.cx.toFixed(4) + '|' + camera.aspect.toFixed(4);
    if (camera.fov !== CAM_FOV || camera.far !== CAM_FAR || key !== frame.key) {
      frame.key = key;
      camera.fov = CAM_FOV;
      camera.far = CAM_FAR;
      // shift the picture sideways so the turntable sits in the middle of the free area
      const h = 1000;
      const w = h * camera.aspect;
      if (Math.abs(frame.cx - 0.5) > 0.002) camera.setViewOffset(w, h, (0.5 - frame.cx) * w, 0, w, h);
      else if (camera.view && camera.view.enabled) camera.clearViewOffset();
      camera.updateProjectionMatrix();
      fit();
    }
  }

  const api = {
    get active() {
      return active;
    },
    get current() {
      return current ? { spec: current.spec, color: current.color, finish: current.finish } : null;
    },

    enter() {
      if (active) return;
      const b = ensureBuilt();
      active = true;
      b.stage.position.set(game.focus.x, STAGE_Y, game.focus.z);
      b.stage.visible = true;
      b.stage.updateMatrixWorld(true);
      angle = HERO_ANGLE;
      idle = 99;
      zoom = zoomTarget = 1;
      const cam = game.camera;
      savedCam.fov = cam.fov;
      savedCam.far = cam.far;
      savedCam.valid = true;
      studio.save();
      game.systems.sky?.studio?.(true);
      rain = game.scene.getObjectByName('rain') || null;
      if (!studio.hasSkyLights && !ownLights) {
        // no sky system: stock three materials on the cars still need a key and a fill light
        const L = SHOWROOM_LOOK;
        const sun = new THREE.DirectionalLight(new THREE.Color(...L.sunColor), Math.PI);
        sun.position.set(...L.sunDir).multiplyScalar(1000);
        const hemi = new THREE.HemisphereLight(new THREE.Color(...L.skyAmbient), new THREE.Color(...L.groundAmbient), Math.PI);
        ownLights = [sun, hemi];
        game.scene.add(sun, hemi);
      }
      hadFlycam = !!(game.flycam && game.flycam.active);
      if (hadFlycam) game.flycam.setActive(false);
      cams()?.setOverride?.((camera) => cameraFn(camera));
      const post = game.pipeline && game.pipeline.post;
      if (post && post.uFade) {
        post.uFade.value = 1;
        game.pipeline.fadeTo(0, FADE_IN, 0x000000);
      }
    },

    leave() {
      if (!active) return;
      active = false;
      pending = null;
      built.stage.visible = false;
      for (const inst of outgoing.splice(0)) disposeInstance(inst);
      if (current) disposeInstance(current);
      current = null;
      cams()?.setOverride?.(null);
      if (hadFlycam) game.flycam?.setActive(true);
      const cam = game.camera;
      if (savedCam.valid) {
        cam.fov = savedCam.fov;
        cam.far = savedCam.far;
        if (cam.view && cam.view.enabled) cam.clearViewOffset();
        cam.updateProjectionMatrix();
      }
      frame.key = '';
      game.systems.sky?.studio?.(false);
      studio.restore(); // a sky system overwrites this on its next update anyway
      if (ownLights) {
        game.scene.remove(...ownLights);
        ownLights = null;
      }
      const post = game.pipeline && game.pipeline.post;
      if (post && post.uFade) {
        post.uFade.value = 1;
        game.pipeline.fadeTo(0, FADE_IN, 0x000000);
      }
    },

    show(spec, colorHex, opts = {}) {
      if (!active || !spec) return;
      const dir = opts.dir ?? 1;
      const finish = opts.finish || null;
      if (current && current.spec.id === spec.id && !pending) {
        api.setColor(colorHex, finish);
        return;
      }
      if (!current || opts.instant) {
        pending = null;
        swapNow(spec, colorHex, dir, true, finish);
      } else pending = { spec, color: colorHex, finish, dir, t: SWAP_DEBOUNCE };
    },

    /** Live preview of car mods on the turntable car (the mirror model stays stock). */
    setMods(mods) {
      if (current && current.car.setMods) current.car.setMods(mods || {});
    },

    /** Repaint the car on the turntable. finish = null keeps the factory finish of that colour. */
    setColor(colorHex, finish = null) {
      if (!current || colorHex == null) return;
      if (pending) {
        pending.color = colorHex;
        pending.finish = finish;
        return;
      }
      if (toInt(colorHex) === toInt(current.color) && finish === current.finish) return;
      const hex = likeSample(colorHex, defaultColor(current.spec));
      if (typeof current.car.setColor === 'function' && typeof current.mirror.setColor === 'function') {
        current.car.setColor(hex, finish || undefined);
        current.mirror.setColor(hex, finish || undefined);
        current.color = hex;
        current.finish = finish;
      } else swapNow(current.spec, hex, 0, true, finish);
    },
    /** True when the factory's cars take a paint finish (car.setColor(hex, finish), car.finish). */
    get supportsFinish() {
      return !!current && typeof current.car.finish === 'string';
    },

    /** Tell the stage which part of the screen is free of UI: centre x and width as fractions of the width. */
    frame(cx, width) {
      frame.cx = Math.min(0.8, Math.max(0.2, cx));
      frame.width = Math.min(1, Math.max(0.15, width));
      frame.key = '';
    },

    spin(dir) {
      spinHold = dir;
      if (dir) idle = 0;
    },
    drag(dxPixels) {
      angle += dxPixels * DRAG_RAD_PER_PX;
      idle = 0;
    },
    zoom(delta) {
      zoomTarget = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], zoomTarget + delta * ZOOM_STEP));
    },

    update(dt) {
      if (!active) return;
      if (pending) {
        pending.t -= dt;
        if (pending.t <= 0) {
          const p = pending;
          pending = null;
          if (current && current.spec.id === p.spec.id) api.setColor(p.color, p.finish);
          else swapNow(p.spec, p.color, p.dir, false, p.finish);
        }
      }
      idle += dt;
      if (spinHold) angle += spinHold * KEY_SPIN * dt;
      else if (idle > IDLE_BEFORE_AUTO) angle += AUTO_SPIN * Math.min(1, (idle - IDLE_BEFORE_AUTO) * 2) * dt;
      spinHold = 0;
      zoom += (zoomTarget - zoom) * Math.min(1, dt * 10);
      built.table.rotation.y = angle;
      if (current) {
        current.pivot.rotation.y = angle;
        animate(current, dt);
      }
      for (let i = outgoing.length - 1; i >= 0; i--) {
        const inst = outgoing[i];
        inst.slide += dt / SLIDE_OUT.time;
        const k = Math.min(1, inst.slide);
        inst.pivot.position.x = inst.slideDir * SLIDE_OUT.dist * k * k;
        if (k >= 1) {
          disposeInstance(inst);
          outgoing.splice(i, 1);
        }
      }
    },

    lateUpdate() {
      if (!active) return;
      studio.apply(SHOWROOM_LOOK);
      if (rain) rain.visible = false;
      if (!cams()?.setOverride) cameraFn(game.camera); // no camera system: drive the camera directly
    },

    stats() {
      return { active, car: current ? current.spec.id : null, swaps };
    },

    dispose() {
      api.leave();
      if (built) {
        game.scene.remove(built.stage);
        built.dispose();
        built = null;
      }
    },
  };
  return api;
}
