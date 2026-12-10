// Render pipeline: owns the WebGLRenderer.
//
// The scene is drawn into a LOW-RESOLUTION render target with a 32-bit float, reversed-Z
// depth buffer (no z-fighting from 0.3 m to 90 km), then one fullscreen pass upscales it to
// the canvas with a "sharp bilinear" filter + PS2-style ordered dither / colour quantise.
//
// Public surface (other systems rely on it; extend, do not break):
//   pipeline.renderer            THREE.WebGLRenderer (nobody else changes its state)
//   pipeline.width/height        internal (scene) resolution in pixels
//   pipeline.outWidth/outHeight  canvas backing-store resolution
//   pipeline.reversedZ           true when the reversed float depth buffer is active
//   pipeline.setSize(w, h)       window size in CSS pixels
//   pipeline.render(scene, camera)
//   pipeline.info                {drawCalls, triangles} of the last scene pass
//   pipeline.sceneRT             the low-res target (texture + depthTexture)
//   pipeline.post                uniforms of the final pass (uLevels, uDither, uVignette, uFade, uFadeColor,
//                                uSaturation, uScan) - tweak values, e.g. fades for menus/teleports
//   pipeline.capture(type?)      Promise<Blob> PNG of the next presented frame (photo mode)
//   pipeline.fadeTo(value, seconds = 0.4, color?)   animate post.uFade to value (0 = clear, 1 = solid
//                                colour); returns a Promise that resolves when the fade has finished
//                                (also when a newer fadeTo replaces it). color: anything THREE.Color.set takes
//   pipeline.post.uTrail         0..1 speed-trail strength; the camera system sets it from speed. Blends the
//                                previous low-res frame in towards the screen edges (setting 'motionBlur')
//   pipeline.post.uFlarePos      xy = sun position in screen uv, z = lens-flare strength (0 = off); written
//   pipeline.post.uFlareColor    by the sky system. The flare is drawn inside the blit pass (no draw call)
//                                and is occluded by scene depth around the sun.
//   pipeline.post.uSpeedBlur     0..1 radial blur towards post.uSpeedCenter (uv), uSpeedVig 0..1 extra edge
//                                vignette, uChroma 0..1 edge colour fringe. Set by the camera system from
//                                speed / boost (setting 'speedFx'); 0 costs nothing (uniform branch).
//   pipeline.samples             MSAA samples of the scene target (0 = off). Setting 'antialias' (default
//                                true, declared here) switches it; ?msaa=0|2|4|8 overrides it for A/B tests.
//                                Edges are resolved at the LOW resolution, so pixels stay chunky: only the
//                                staircase on kerbs, roof lines and wires is softened. Colour and the float
//                                depth are both resolved before any pass samples them.
import * as THREE from 'three';

// internal render height per quality preset; 0 = derived (see setSize)
const QUALITY = {
  ps2: { height: 448, levels: 31, dither: 1.0 }, // authentic 640x448-class
  ps2hd: { height: 0, levels: 63, dither: 0.75 }, // default: half the display height (integer 2x pixels)
  native: { height: -1, levels: 255, dither: 0.0 }, // full resolution, no quantise
};
const MAX_OUT_PIXELS = 1920 * 1200;
const TRAIL_MAX = 0.55; // previous-frame weight at the screen edge at 60 fps when uTrail = 1
const TRAIL_ZOOM = 0.01; // the history is sampled slightly zoomed in: trails streak outwards
const MSAA_SAMPLES = 4; // scene target samples when the 'antialias' setting is on

export class RenderPipeline {
  constructor(canvas, settings, events) {
    this.canvas = canvas;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      reversedDepthBuffer: true,
      preserveDrawingBuffer: false,
    });
    const r = this.renderer;
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.info.autoReset = false;
    r.setClearColor(0x9fb8d0, 1);
    this.reversedZ = !!r.capabilities.reversedDepthBuffer;
    /** near plane the camera should use with this depth setup */
    this.recommendedNear = this.reversedZ ? 0.3 : 1.5;

    this.width = 2;
    this.height = 2;
    this.outWidth = 2;
    this.outHeight = 2;
    this.cssWidth = 1;
    this.cssHeight = 1;
    this.info = { drawCalls: 0, triangles: 0 };

    settings.define?.('antialias', true);
    const urlMsaa = new URLSearchParams(globalThis.location?.search || '').get('msaa');
    this._msaaOverride = urlMsaa !== null && urlMsaa !== '' && Number.isFinite(+urlMsaa) ? Math.max(0, +urlMsaa | 0) : -1;
    this._maxSamples = r.capabilities.maxSamples || 0;
    try {
      // what the driver really offers for the two formats of the scene target (both are mandatory in WebGL 2,
      // this only guards against a driver that says otherwise: an incomplete framebuffer would be a black screen)
      const gl = r.getContext();
      for (const fmt of [gl.RGBA8, gl.DEPTH_COMPONENT32F]) {
        const s = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES);
        this._maxSamples = Math.min(this._maxSamples, s && s.length ? Math.max(...s) : 0);
      }
    } catch {
      /* keep capabilities.maxSamples */
    }
    this.samples = this._wantSamples();

    this.sceneRT = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      stencilBuffer: false,
      samples: this.samples,
      depthTexture: new THREE.DepthTexture(2, 2, THREE.FloatType), // -> DEPTH_COMPONENT32F
    });
    this.sceneRT.texture.colorSpace = THREE.SRGBColorSpace; // SRGB8_ALPHA8: GPU encodes on write

    this.post = {
      tDiffuse: { value: this.sceneRT.texture },
      uLowRes: { value: new THREE.Vector2(2, 2) },
      uOutRes: { value: new THREE.Vector2(2, 2) },
      uLevels: { value: 63 },
      uDither: { value: 0.75 },
      uVignette: { value: 0.22 },
      uSaturation: { value: 1.06 },
      uFade: { value: 0 }, // 0..1 mix towards uFadeColor (screen fades)
      uFadeColor: { value: new THREE.Color(0, 0, 0) },
      uScan: { value: 0 }, // 0..1 optional CRT scanline strength
      uTrail: { value: 0 }, // 0..1 speed trails (set by the camera system)
      tDepth: { value: this.sceneRT.depthTexture },
      uDepthClear: { value: this.reversedZ ? 0 : 1 }, // depth of a pixel nothing was drawn on (sky)
      uFlarePos: { value: new THREE.Vector3(0.5, 0.5, 0) }, // sun uv + strength (set by the sky system)
      uFlareColor: { value: new THREE.Color(1, 0.9, 0.75) },
      // speed effects (set by the camera system, all 0 = off and free): radial blur towards uSpeedCenter
      // (screen uv of the vanishing point of travel), extra edge vignette, chromatic fringe at the edges
      uSpeedBlur: { value: 0 },
      uSpeedVig: { value: 0 },
      uChroma: { value: 0 },
      uSpeedCenter: { value: new THREE.Vector2(0.5, 0.5) },
    };
    this.blitMaterial = new THREE.ShaderMaterial({
      uniforms: this.post,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform vec3 uFlarePos;
        uniform vec2 uLowRes;
        uniform float uDepthClear;
        varying vec2 vUv;
        varying float vFlare;
        void main() {
          vUv = uv;
          // lens-flare visibility: share of 9 depth taps around the sun that still show the sky
          float vis = 0.0;
          if (uFlarePos.z > 0.002) {
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              float dz = texture2D(tDepth, uFlarePos.xy + vec2(float(i), float(j)) * 5.0 / uLowRes).r;
              vis += step(abs(dz - uDepthClear), 1e-7);
            }
          }
          vFlare = uFlarePos.z * vis / 9.0;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uLowRes, uOutRes;
        uniform float uLevels, uDither, uVignette, uSaturation, uFade, uScan;
        uniform vec3 uFadeColor, uFlarePos, uFlareColor;
        uniform float uSpeedBlur, uSpeedVig, uChroma;
        uniform vec2 uSpeedCenter;
        varying vec2 vUv;
        varying float vFlare;
        float ghost(vec2 p, vec2 c, float r) {
          float q = length(p - c) / r;
          return smoothstep(1.0, 0.86, q) * (0.45 + 0.55 * q * q);   // disc with a brighter rim
        }
        // Classic sprite-set lens flare, evaluated on the low-res pixel grid so it dithers with the frame.
        vec3 lensFlare(vec2 uvLow) {
          vec2 asp = vec2(uLowRes.x / uLowRes.y, 1.0);
          vec2 p = (uvLow - 0.5) * asp;
          vec2 s = (uFlarePos.xy - 0.5) * asp;
          vec2 ds = p - s;
          float dl = length(ds);
          vec3 c = uFlareColor * (0.2 / (1.0 + dl * dl * 160.0));                                   // glow
          c += uFlareColor * 0.26 * exp(-abs(ds.y) * 70.0) * exp(-abs(ds.x) * 4.5);                   // streak
          c += vec3(1.0, 0.75, 0.55) * 0.02 * smoothstep(0.035, 0.0, abs(dl - 0.25));                // halo ring
          c += vec3(0.35, 0.85, 0.6) * 0.07 * ghost(p, s * 0.55, 0.036);
          c += vec3(1.0, 0.62, 0.25) * 0.1 * ghost(p, s * 0.28, 0.017);
          c += vec3(0.5, 0.62, 1.0) * 0.04 * ghost(p, s * -0.02, 0.085);
          c += vec3(0.95, 0.45, 0.62) * 0.055 * ghost(p, s * -0.35, 0.048);
          c += vec3(0.4, 0.78, 0.95) * 0.045 * ghost(p, s * -0.72, 0.11);
          c += vec3(1.0, 0.82, 0.42) * 0.08 * ghost(p, s * -1.1, 0.028);
          return c;
        }
        float bayer4(vec2 p) {
          const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
          ivec2 i = ivec2(mod(p, 4.0));
          return (m[i.x + i.y * 4] + 0.5) / 16.0 - 0.5;
        }
        void main() {
          // "sharp bilinear": chunky pixels without uneven widths at non-integer scales
          vec2 px = vUv * uLowRes;
          vec2 scale = max(uOutRes / uLowRes, vec2(1.0));
          vec2 fr = fract(px) - 0.5;
          vec2 region = 0.5 - 0.5 / scale;
          vec2 f2 = (fr - clamp(fr, -region, region)) * scale + 0.5;
          vec2 suv = (floor(px) + f2) / uLowRes;
          vec4 c = texture2D(tDiffuse, suv);
          vec2 sd = vUv - uSpeedCenter;
          if (uSpeedBlur + uChroma > 0.002) {
            // speed: radial streaks towards the vanishing point, none in the middle where the car is
            float sw = smoothstep(0.14, 0.62, length(sd * vec2(uLowRes.x / uLowRes.y, 1.0)));
            float bl = uSpeedBlur * sw;
            if (bl > 0.002) {
              vec2 st = sd * (0.065 * bl);
              float j = bayer4(floor(px)) + 0.5;   // per-pixel jitter: dithered taps instead of ghost copies
              vec4 acc = c;
              acc += texture2D(tDiffuse, suv - st * (0.0 + j) * 0.25);
              acc += texture2D(tDiffuse, suv - st * (1.0 + j) * 0.25);
              acc += texture2D(tDiffuse, suv - st * (2.0 + j) * 0.25);
              acc += texture2D(tDiffuse, suv - st * (3.0 + j) * 0.25);
              c = acc * 0.2;
            }
            float ch = uChroma * sw * sw;
            if (ch > 0.002) {
              vec2 co = sd * (0.014 * ch);
              c.r = mix(c.r, texture2D(tDiffuse, suv + co).r, 0.85);
              c.b = mix(c.b, texture2D(tDiffuse, suv - co).b, 0.85);
            }
          }
          c = linearToOutputTexel(c);
          if (vFlare > 0.002) c.rgb += lensFlare((floor(px) + 0.5) / uLowRes) * vFlare;
          float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
          c.rgb = mix(vec3(l), c.rgb, uSaturation);
          vec2 q = vUv - 0.5;
          c.rgb *= 1.0 - uVignette * dot(q, q) * 2.2;
          c.rgb *= 1.0 - uSpeedVig * smoothstep(0.05, 0.5, dot(q, q));   // tightens with speed
          c.rgb *= 1.0 - uScan * 0.35 * step(0.5, fract(px.y * 0.5));
          // ordered dither locked to the low-res pixel grid, then quantise in display space
          c.rgb = floor(c.rgb * uLevels + 0.5 + bayer4(floor(px)) * uDither) / uLevels;
          c.rgb = mix(c.rgb, uFadeColor, uFade);
          gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), 1.0);
        }`,
    });
    const tri = new THREE.BufferGeometry(); // one fullscreen triangle
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    this.blit = new THREE.Mesh(tri, this.blitMaterial);
    this.blit.frustumCulled = false;
    this.blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._captures = [];

    // speed trails: scene + a little of the previous (zoomed) frame -> history target -> blit
    this._trailOn = settings.get('motionBlur') !== false;
    this._hist = null; // two ping-pong targets, created on first use
    this._histIdx = 0;
    this._histValid = false;
    this._trailU = { tScene: { value: this.sceneRT.texture }, tPrev: { value: null }, uMix: { value: 0 }, uZoom: { value: 1 } };
    this._trailQuad = new THREE.Mesh(
      tri,
      new THREE.ShaderMaterial({
        uniforms: this._trailU,
        depthTest: false,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tScene, tPrev;
          uniform float uMix, uZoom;
          varying vec2 vUv;
          void main() {
            vec2 q = vUv - 0.5;
            vec3 cur = texture2D(tScene, vUv).rgb;
            vec3 prev = texture2D(tPrev, 0.5 + q * uZoom).rgb;
            float w = uMix * smoothstep(0.015, 0.26, dot(q, q));   // crisp centre, streaky edges
            gl_FragColor = vec4(mix(cur, prev, w), 1.0);
          }`,
      }),
    );
    this._trailQuad.frustumCulled = false;

    this._fade = null; // running fadeTo
    this._lastT = performance.now();

    events?.on('settingsChanged', ({ key, value }) => {
      if (key === 'quality' || key === 'renderHeight' || key === 'dither' || key === 'antialias') this.setSize(this.cssWidth, this.cssHeight);
      if (key === 'motionBlur') this._trailOn = value !== false;
    });
  }

  /**
   * Fade the whole picture towards a colour (value 1) or back (value 0) over `seconds`.
   * Resolves when done; a newer call takes over and resolves the older promise at once.
   */
  fadeTo(value, seconds = 0.4, color) {
    if (color !== undefined && color !== null) this.post.uFadeColor.value.set(color);
    const to = Math.max(0, Math.min(1, Number(value) || 0));
    if (this._fade) this._endFade(false);
    const from = this.post.uFade.value;
    if (!(seconds > 0) || from === to) {
      this.post.uFade.value = to;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const f = { from, to, t: 0, dur: seconds, resolve, timer: 0 };
      // frames stop in a hidden tab: never leave a caller waiting forever
      f.timer = setTimeout(() => this._fade === f && this._endFade(true), seconds * 1000 + 400);
      this._fade = f;
    });
  }
  _endFade(finish) {
    const f = this._fade;
    if (!f) return;
    this._fade = null;
    clearTimeout(f.timer);
    if (finish) this.post.uFade.value = f.to;
    f.resolve();
  }
  _tickFade(dt) {
    const f = this._fade;
    if (!f) return;
    f.t += dt;
    const k = Math.min(1, f.t / f.dur);
    this.post.uFade.value = f.from + (f.to - f.from) * (k * k * (3 - 2 * k));
    if (k >= 1) this._endFade(true);
  }
  /** MSAA sample count the scene target should have right now. */
  _wantSamples() {
    const want = this._msaaOverride >= 0 ? this._msaaOverride : this.settings.get('antialias') === false ? 0 : MSAA_SAMPLES;
    return Math.min(want, this._maxSamples);
  }
  _histTarget(i) {
    if (!this._hist) {
      const mk = () => {
        const rt = new THREE.WebGLRenderTarget(this.width, this.height, {
          type: THREE.UnsignedByteType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          generateMipmaps: false,
          depthBuffer: false,
          stencilBuffer: false,
        });
        rt.texture.colorSpace = THREE.SRGBColorSpace; // same encoding as sceneRT
        return rt;
      };
      this._hist = [mk(), mk()];
    }
    const rt = this._hist[i];
    if (rt.width !== this.width || rt.height !== this.height) {
      rt.setSize(this.width, this.height);
      this._histValid = false;
    }
    return rt;
  }

  setSize(cssW, cssH) {
    this.cssWidth = cssW;
    this.cssHeight = cssH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let outW = Math.max(2, Math.round(cssW * dpr));
    let outH = Math.max(2, Math.round(cssH * dpr));
    const over = (outW * outH) / MAX_OUT_PIXELS;
    if (over > 1) {
      const k = 1 / Math.sqrt(over);
      outW = Math.round(outW * k);
      outH = Math.round(outH * k);
    }
    const q = QUALITY[this.settings.get('quality')] ?? QUALITY.ps2hd;
    let h = q.height;
    if (h === 0) {
      // half the display height (crisp 2x pixels), kept inside a sensible retro range
      h = Math.round(outH / 2);
      const custom = this.settings.get('renderHeight');
      if (custom && custom > 0) h = custom;
      h = Math.max(432, Math.min(720, h));
    } else if (h < 0) h = outH;
    h = Math.max(240, Math.min(h, outH));
    const w = Math.max(2, Math.round((h * cssW) / cssH / 2) * 2);
    this.width = w;
    this.height = h;
    this.outWidth = outW;
    this.outHeight = outH;
    this.renderer.setSize(outW, outH, false);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    const samples = this._wantSamples();
    if (samples !== this.sceneRT.samples) {
      // the sample count is baked into the GL framebuffer: drop it, three rebuilds it on the next render
      this.sceneRT.samples = this.samples = samples;
      this.sceneRT.dispose();
    }
    this.sceneRT.setSize(w, h);
    this.post.uLowRes.value.set(w, h);
    this.post.uOutRes.value.set(outW, outH);
    this.post.uLevels.value = q.levels;
    this.post.uDither.value = this.settings.get('dither') === false ? 0 : q.dither;
  }

  /** Resolves with a PNG Blob of the next frame presented to the canvas. */
  capture(type = 'image/png') {
    return new Promise((resolve) => this._captures.push({ resolve, type }));
  }

  render(scene, camera) {
    const r = this.renderer;
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this._lastT) / 1000));
    this._lastT = now;
    this._tickFade(dt);
    r.info.reset();
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    this.info.drawCalls = r.info.render.calls;
    this.info.triangles = r.info.render.triangles;

    // optional feedback pass (speed trails)
    let src = this.sceneRT.texture;
    const trail = this._trailOn ? Math.max(0, Math.min(1, this.post.uTrail.value || 0)) : 0;
    if (trail > 0.01) {
      const cur = this._histTarget(this._histIdx);
      const prev = this._histTarget(1 - this._histIdx);
      const u = this._trailU;
      u.tPrev.value = prev.texture;
      // same persistence in seconds at any frame rate; the first frame has no history yet
      u.uMix.value = this._histValid ? Math.pow(TRAIL_MAX * trail, Math.max(dt, 1 / 240) * 60) : 0;
      u.uZoom.value = 1 - TRAIL_ZOOM * trail;
      r.setRenderTarget(cur);
      r.render(this._trailQuad, this.blitCam);
      src = cur.texture;
      this._histIdx = 1 - this._histIdx;
      this._histValid = true;
    } else this._histValid = false;
    this.post.tDiffuse.value = src;

    r.setRenderTarget(null);
    r.render(this.blit, this.blitCam);
    if (this._captures.length) {
      const list = this._captures.splice(0);
      for (const c of list) this.canvas.toBlob((b) => c.resolve(b), c.type);
    }
  }
}
