// Screen-space effects: speed lines and full-screen flashes.
//
// Speed lines are a camera-attached radial streak mesh drawn straight in clip space as the last
// thing in the scene pass (so they get the low-res / dither treatment like everything else): one
// draw call, zero when the strength is 0. Each streak slides outwards from the vanishing point; a
// short "pulse" can favour the left or right half (near-miss whoosh).
//
// Flashes go through the final blit (pipeline.post.uFade / uFadeColor). Those two uniforms are
// shared with menu / teleport fades (pipeline.fadeTo), so a flash is polite:
//   * it is composited UNDER a resting fade value and restores the exact previous values when done,
//   * it is not started while pipeline.fadeTo is animating,
//   * if anybody else writes the uniforms during a flash (detected: uniform != what we wrote last
//     frame) the flash is dropped at once and their values are left alone.
//
// Public surface:
//   class ScreenFx(game)
//     .mesh                              speed-line mesh (add to the scene)
//     .setSpeedLines(strength 0..1)      target strength, eased
//     .pulse(side, strength = 0.6)       quick burst; side < 0 left half, > 0 right half, 0 both
//     .flash(colorHex, strength, seconds)
//     .update(dt, time)                  once per frame
//     .dispose()
import * as THREE from 'three';

const STREAKS = 56;
const RISE = 9; // 1/s: how fast lines appear
const FALL = 3.2; // 1/s: how fast they fade
const PULSE_DECAY = 3.4; // 1/s
const MAX_ALPHA = 0.5;

const VERT = /* glsl */ `
uniform float uT;
uniform float uStrength;
uniform vec3 uPulse;       // left, right, unused
uniform float uAspect;
attribute vec4 aStreak;    // angle, seed, along (0 tail .. 1 head), side (-1 | 1)
varying float vAlpha;
varying float vAcross;
void main() {
  float ang = aStreak.x;
  float seed = aStreak.y;
  vec2 dir = vec2(cos(ang), sin(ang));
  float sideBoost = dir.x < 0.0 ? uPulse.x : uPulse.y;
  float s = clamp(uStrength + sideBoost, 0.0, 1.5);
  float speed = 0.9 + 1.3 * fract(seed * 7.31);
  float phase = fract(seed * 3.17 + uT * speed);
  float len = (0.1 + 0.3 * fract(seed * 5.77)) * (0.45 + 0.75 * s);
  float r0 = mix(0.5, 1.35, phase);                 // 1.0 = half the screen height
  float r = r0 + aStreak.z * len;
  float w = (0.0035 + 0.004 * fract(seed * 11.3)) * (0.6 + r) * (1.0 - 0.6 * aStreak.z);
  vec2 p = dir * r + vec2(-dir.y, dir.x) * (aStreak.w * w);
  p.x /= uAspect;
  // only a share of the streaks shows at low strength
  float on = step(fract(seed * 13.7), 0.25 + 0.75 * s);
  float vis = on * s * smoothstep(0.5, 0.8, r0) * (1.0 - phase * 0.55);   // same for the whole streak
  vAlpha = vis * mix(0.25, 1.0, aStreak.z);
  vAcross = aStreak.w;
  gl_Position = vis > 0.004 ? vec4(p, 0.5, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying float vAcross;
void main() {
  float a = vAlpha * (1.0 - vAcross * vAcross) * ${MAX_ALPHA.toFixed(2)};
  gl_FragColor = vec4(uColor * a, 0.0);          // premultiplied additive
  #include <colorspace_fragment>
}`;

export class ScreenFx {
  constructor(game) {
    this.game = game;
    const data = new Float32Array(STREAKS * 4 * 4);
    const index = new Uint16Array(STREAKS * 6);
    for (let i = 0; i < STREAKS; i++) {
      // deterministic, slightly jittered fan (golden-ratio seeds)
      const seed = (i * 0.61803398875) % 1;
      const angle = ((i + 0.5 + 0.7 * (seed - 0.5)) / STREAKS) * Math.PI * 2;
      for (let c = 0; c < 4; c++) data.set([angle, seed + 0.01, c & 2 ? 1 : 0, c & 1 ? 1 : -1], (i * 4 + c) * 4);
      index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('aStreak', new THREE.BufferAttribute(data, 4));
    // three wants a position attribute for bookkeeping; the shader does not use it
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS * 4 * 3), 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.uniforms = {
      uT: { value: 0 },
      uStrength: { value: 0 },
      uPulse: { value: new THREE.Vector3() },
      uAspect: { value: 16 / 9 },
      uColor: { value: new THREE.Color(1, 1, 1) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.geometry = geo;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'fx-speedlines';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 990; // very last in the scene pass
    this.mesh.visible = false;

    this._target = 0;
    this._strength = 0;
    this._pulseL = 0;
    this._pulseR = 0;

    // flash state
    this._flashColor = new THREE.Color();
    this._flashStrength = 0;
    this._flashDur = 0;
    this._flashT = 0;
    this._flashOn = false;
    this._baseFade = 0;
    this._baseColor = new THREE.Color();
    this._wroteFade = 0;
    this._wroteColor = new THREE.Color();
  }

  setSpeedLines(strength) {
    this._target = strength > 0 ? Math.min(1, strength) : 0;
  }

  pulse(side, strength = 0.6) {
    if (side <= 0) this._pulseL = Math.max(this._pulseL, strength);
    if (side >= 0) this._pulseR = Math.max(this._pulseR, strength);
  }

  /** Full-screen flash that decays to nothing in `seconds`. Stronger requests win over weaker running ones. */
  flash(colorHex, strength = 0.5, seconds = 0.25) {
    const pipe = this.game.pipeline;
    const post = pipe && pipe.post;
    if (!post || !post.uFade || !(strength > 0) || !(seconds > 0)) return;
    if (pipe._fade) return; // a menu / teleport fade is animating: it owns the uniforms
    const remaining = this._flashOn ? this._flashStrength * (1 - this._flashT / this._flashDur) : 0;
    if (strength < remaining) return;
    if (!this._flashOn) {
      this._baseFade = post.uFade.value;
      this._baseColor.copy(post.uFadeColor.value);
      this._wroteFade = this._baseFade;
      this._wroteColor.copy(this._baseColor);
    }
    // uFadeColor is used by the blit in display space: keep the sRGB components as they are
    this._flashColor.setHex(colorHex, THREE.LinearSRGBColorSpace);
    this._flashStrength = Math.min(1, strength);
    this._flashDur = seconds;
    this._flashT = 0;
    this._flashOn = true;
  }

  _updateFlash(dt) {
    if (!this._flashOn) return;
    const post = this.game.pipeline.post;
    const fade = post.uFade;
    const col = post.uFadeColor.value;
    // Did somebody else (pipeline.fadeTo, a menu) write since our last frame? Then the fade is
    // theirs: drop the flash, undo our tint unless they also chose a colour, keep their value.
    const valueChanged = Math.abs(fade.value - this._wroteFade) > 1e-4;
    const colorChanged = !col.equals(this._wroteColor);
    if (valueChanged || colorChanged) {
      this._flashOn = false;
      if (!colorChanged) col.copy(this._baseColor);
      return;
    }
    this._flashT += dt;
    const k = 1 - this._flashT / this._flashDur;
    if (k <= 0) {
      this._flashOn = false;
      fade.value = this._baseFade;
      col.copy(this._baseColor);
      return;
    }
    // flash UNDER the resting fade: result = mix(mix(scene, flash, f), base, b)
    const f = this._flashStrength * k * k;
    const b = this._baseFade;
    const total = 1 - (1 - f) * (1 - b);
    if (total > 1e-5) {
      const wf = (f * (1 - b)) / total;
      const wb = b / total;
      col.setRGB(this._flashColor.r * wf + this._baseColor.r * wb, this._flashColor.g * wf + this._baseColor.g * wb, this._flashColor.b * wf + this._baseColor.b * wb);
    }
    fade.value = total;
    this._wroteFade = total;
    this._wroteColor.copy(col);
  }

  update(dt, time) {
    const k = this._target > this._strength ? RISE : FALL;
    this._strength += (this._target - this._strength) * Math.min(1, k * dt);
    if (this._strength < 0.003 && this._target === 0) this._strength = 0;
    const decay = Math.exp(-PULSE_DECAY * dt);
    this._pulseL = this._pulseL * decay < 0.01 ? 0 : this._pulseL * decay;
    this._pulseR = this._pulseR * decay < 0.01 ? 0 : this._pulseR * decay;
    const u = this.uniforms;
    u.uT.value = time % 1000;
    u.uStrength.value = this._strength;
    u.uPulse.value.set(this._pulseL, this._pulseR, 0);
    const pipe = this.game.pipeline;
    if (pipe && pipe.height > 0) u.uAspect.value = pipe.width / pipe.height;
    this.mesh.visible = this._strength > 0 || this._pulseL > 0 || this._pulseR > 0;
    this._updateFlash(dt);
  }

  dispose() {
    if (this._flashOn) {
      const post = this.game.pipeline.post;
      post.uFade.value = this._baseFade;
      post.uFadeColor.value.copy(this._baseColor);
      this._flashOn = false;
    }
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
