// The one material that draws every road surface: asphalt, paint, sidewalks, kerbs, shoulders and
// bridge structure (see the vertex layout in src/world/mesh/roadMesh.js).
//
//   createRoadMaterial() -> THREE.ShaderMaterial   (uniforms.uPaintFar = distance where paint is gone)
//
// Rules this shader keeps (they are what makes the overlap-based junctions invisible):
//   * asphalt colour is a pure function of WORLD position (tiling detail texture), never of edge data;
//   * everything that depends on the edge (paint, lane wear, surface variants, sidewalk joints) is
//     faded to nothing inside the trims / at strip ends, where ribbons of different edges overlap;
//   * paint is computed analytically in the fragment shader from (u = metres right of the centreline,
//     s = arclength) and box-filtered with screen-space derivatives, so it is part of the asphalt
//     surface (no decal geometry, no z-fighting) and thins out instead of shimmering with distance.
//
// Closed tubes (George Massey Tunnel; vertices flagged X_TUBE by the mesher): uTube holds the two ends (xz) of the
// middle section of the nearest tube, i.e. the tube minus TUBE_STUB m behind each portal. While uTubeShow is 0
// (camera outside, see roads.js) that section is discarded, so the river shows instead of a box lying on it, and
// the bulkhead that closes each stub is drawn; while it is 1 the whole tube is drawn and the bulkheads are not.
// Inside faces (ribbon, shelf, walls, ceiling) are lit by the tunnel's own lamps instead of the sky.
import * as THREE from 'three';
import { GLSL, sharedUniforms } from '../render/shaderlib.js';
import { makeRoadDetail } from './textures/road.js';
import { X_TUBE, TUBE_STUB } from './mesh/roadMesh.js';

const VERT = /* glsl */ `
${GLSL.uniforms}
${GLSL.light}
attribute vec3 aUS;
attribute vec4 aEdgeA;
attribute vec4 aEdgeB;
attribute vec4 aNormal;
varying vec3 vWorldPos;
varying vec3 vLight;
varying vec3 vUS;
varying float vShade;
flat varying vec4 vEA;
flat varying vec4 vEB;
void main() {
  vec4 lp = vec4(position, 1.0);
  vWorldPos = (modelMatrix * lp).xyz;          // texture lookups + fog only (mm precision is plenty)
  vLight = vsLight(normalize(aNormal.xyz));
  vShade = aNormal.w;
  vUS = aUS;
  vEA = aEdgeA;
  vEB = aEdgeB;
  gl_Position = projectionMatrix * (modelViewMatrix * lp);
}`;

const FRAG = /* glsl */ `
${GLSL.uniforms}
${GLSL.fog}
uniform sampler2D uRoadTex;
uniform float uPaintFar;
uniform vec4 uTube;
uniform float uTubeShow;
varying vec3 vWorldPos;
varying vec3 vLight;
varying vec3 vUS;
varying float vShade;
flat varying vec4 vEA;
flat varying vec4 vEB;

const float X_TUBE = ${X_TUBE.toFixed(1)};
const float TUBE_STUB = ${TUBE_STUB.toFixed(1)};
const vec3 TUBE_LAMP = vec3(1.0, 0.86, 0.62);     // sodium-warm tunnel lighting
const vec3 TUBE_TILE = vec3(0.60, 0.61, 0.57);
const vec3 ASPHALT = vec3(0.066, 0.068, 0.074);
const vec3 CONCRETE_ROAD = vec3(0.30, 0.295, 0.28);
const vec3 GRAVEL = vec3(0.235, 0.20, 0.155);
const vec3 PAVERS = vec3(0.30, 0.235, 0.20);
const vec3 SIDEWALK = vec3(0.36, 0.355, 0.34);
const vec3 SHOULDER = vec3(0.17, 0.155, 0.125);
const vec3 STRUCTURE = vec3(0.37, 0.365, 0.35);
const vec3 STEEL = vec3(0.10, 0.23, 0.19);
const vec3 WHITE = vec3(0.80, 0.80, 0.78);
const vec3 YELLOW = vec3(0.86, 0.55, 0.035);

// box-filtered coverage of the interval [a, b] by a pixel footprint of width w centred on x
float bandCov(float x, float a, float b, float w) {
  return clamp((min(x + 0.5 * w, b) - max(x - 0.5 * w, a)) / w, 0.0, 1.0);
}
float lineCov(float d, float hw, float w) { return bandCov(d, -hw, hw, w); }
// box-filtered pulse train: on for [0, D) in every period P
float dashInt(float x, float P, float D) { float k = floor(x / P); return k * D + min(x - k * P, D); }
float dashCov(float x, float w, float P, float D) {
  return clamp((dashInt(x + 0.5 * w, P, D) - dashInt(x - 0.5 * w, P, D)) / w, 0.0, 1.0);
}

void main() {
  float kind = vEA.w;
  vec2 wp = vWorldPos.xz;
  // ---- closed tube: hide its middle from outside cameras; depth = metres behind the nearer portal
  bool tube = vEB.w > X_TUBE - 0.5;
  float tubeDepth = 0.0;
  if (tube) {
    vec2 td = uTube.zw - uTube.xy;
    float tl = max(length(td), 1.0);
    float ta = dot(wp - uTube.xy, td) / tl;       // metres along the middle section
    if (kind > 6.5) { if (uTubeShow > 0.5) discard; }
    else if (uTubeShow < 0.5 && ta > 0.0 && ta < tl) discard;
    tubeDepth = min(ta, tl - ta) + TUBE_STUB;
  }
  vec4 tFine = texture2D(uRoadTex, wp * 0.171);
  vec4 tBig = texture2D(uRoadTex, wp * 0.0193 + vec2(0.37, 0.11));
  float grain = tFine.r;
  float blotch = tBig.g;
  float dist = length(vWorldPos - cameraPosition);
  vec3 col;
  float gloss = 1.0; // how much the wet-road reflection applies

  if (kind < 1.5) {
    // ---- carriageway: world-space asphalt first
    float crack = mix(1.0, texture2D(uRoadTex, wp * 0.047).b, 0.26 * smoothstep(0.4, 0.75, blotch));
    vec3 asphalt = ASPHALT * (0.80 + 0.40 * grain) * (0.84 + 0.34 * blotch) * crack;
    col = asphalt;

    float u = vUS.x, s = vUS.y, len = vUS.z;
    float trimA = vEB.x * 0.25, trimB = vEB.y * 0.25, W = vEB.z * 0.25;
    int extra = int(vEB.w + 0.5);
    int surf = extra & 3;
    float ribbon = step(kind, 0.5);
    // 1 where this edge is clear of every other ribbon (outside its trims), 0 in junctions
    float clearA = trimA > 0.01 ? smoothstep(trimA, trimA + 1.5, s) : 1.0;
    float clearB = trimB > 0.01 ? smoothstep(trimB, trimB + 1.5, len - s) : 1.0;
    float clear = mix(1.0, clearA * clearB, ribbon);

    if (surf == 1) {
      vec3 c = CONCRETE_ROAD * (0.9 + 0.2 * grain) * (0.9 + 0.2 * blotch);
      c *= 1.0 - 0.3 * ribbon * dashCov(s, max(fwidth(s), 1e-4), 5.0, 0.05);
      col = mix(col, c, clear);
    } else if (surf == 2) {
      vec3 c = GRAVEL * (0.62 + 0.76 * grain) * (0.8 + 0.4 * blotch);
      col = mix(col, c, clear);
      gloss = 0.4;
    } else if (surf == 3) {
      float stone = texture2D(uRoadTex, wp * 0.62).a;
      vec3 c = PAVERS * (0.55 + 0.6 * stone) * (0.9 + 0.2 * blotch);
      col = mix(col, c, clear);
    }

    if (kind < 0.5) {
      float F = vEA.x, B = vEA.y;
      int st = int(vEA.z + 0.5);
      float laneW = W / max(F + B, 1.0);
      float c0 = laneW * (B - F) * 0.5;           // lateral position of the centre line
      float wu = max(fwidth(u), 1e-4), ws = max(fwidth(s), 1e-4);
      float hwE = W * 0.5 - 0.3;                  // edge-line offset from the centreline

      // lane wear: polished wheel tracks + a darker drip line in the lane centre (subtle, clear zones only)
      float lq = (u - c0) / laneW;
      float dl = (fract(lq) - 0.5) * laneW;
      float track = smoothstep(0.5, 0.0, abs(abs(dl) - 0.85));
      float drip = smoothstep(0.35, 0.0, abs(dl));
      float wearFade = clear * (surf == 0 ? 1.0 : 0.0) * (1.0 - smoothstep(60.0, 220.0, dist));
      col *= 1.0 + wearFade * (0.07 * track - 0.09 * drip * (0.4 + 0.6 * blotch));

      // ---- paint, only between the trims
      float sA = trimA, sB = len - trimB;
      bool stopA = (st & 8) != 0, stopB = (st & 16) != 0, crossA = (st & 32) != 0, crossB = (st & 64) != 0;
      float a0 = sA + (crossA ? 3.5 : 0.0);        // crosswalk band [sA+0.5, sA+3.0]
      float b0 = sB - (crossB ? 3.5 : 0.0);
      float s0 = a0 + (stopA ? 0.3 : 0.0);         // longitudinal lines run in [s0, s1]
      float s1 = b0 - (stopB ? 0.3 : 0.0);
      float along = bandCov(s, s0, s1, ws);
      float yel = 0.0, wht = 0.0;

      if ((st & 1) != 0 && B > 0.5) {
        float d = u - c0;
        if (F > 1.5 && B > 1.5) yel += lineCov(d - 0.14, 0.055, wu) + lineCov(d + 0.14, 0.055, wu);
        else yel += lineCov(d, 0.06, wu);
      }
      bool divided = (st & 128) != 0;
      if (divided) yel += lineCov(u + hwE, 0.06, wu);
      if ((st & 4) != 0) {
        wht += lineCov(u - hwE, 0.06, wu);
        if (!divided) wht += lineCov(u + hwE, 0.06, wu);
      }
      if ((st & 2) != 0) {
        float kq = floor(lq + 0.5);
        float ok = (kq > 0.5 && kq < F - 0.5) || (kq < -0.5 && kq > -(B - 0.5)) ? 1.0 : 0.0;
        wht += ok * lineCov((lq - kq) * laneW, 0.055, wu) * dashCov(s, ws, 9.0, 3.0);
      }
      yel *= along;
      wht *= along;
      // stop lines across the approaching lanes (traffic towards A drives on the left half)
      if (stopA) wht += bandCov(s, a0 + 0.3, a0 + 0.75, ws) * bandCov(u, -hwE, c0 - 0.1, wu);
      if (stopB) wht += bandCov(s, b0 - 0.75, b0 - 0.3, ws) * bandCov(u, c0 + 0.1, hwE, wu);
      // zebra crosswalks just outside the trims
      float zebra = dashCov(u + hwE, wu, 1.2, 0.6) * bandCov(u, -hwE, hwE, wu);
      if (crossA) wht += zebra * bandCov(s, sA + 0.5, sA + 3.0, ws);
      if (crossB) wht += zebra * bandCov(s, sB - 3.0, sB - 0.5, ws);

      float pfade = (1.0 - smoothstep(uPaintFar * 0.55, uPaintFar, dist)) * (0.74 + 0.26 * grain);
      col = mix(col, YELLOW, clamp(yel, 0.0, 1.0) * pfade);
      col = mix(col, WHITE, clamp(wht, 0.0, 1.0) * pfade);
    }
  } else if (kind < 2.5) {
    // ---- sidewalk top: concrete slabs; joints fade out towards the strip ends (corner overlaps)
    float v = vUS.x, s = vUS.y, len = vUS.z;
    col = SIDEWALK * (0.86 + 0.28 * grain) * (0.9 + 0.2 * blotch);
    float ends = smoothstep(1.0, 3.5, min(s, len - s)) * (1.0 - smoothstep(90.0, 260.0, dist));
    float ws = max(fwidth(s), 1e-4), wv = max(fwidth(v), 1e-4);
    float joint = dashCov(s, ws, 1.5, 0.04) + lineCov(v - 0.22, 0.02, wv) + lineCov(v - 1.1, 0.015, wv) * 0.6;
    col *= 1.0 - 0.34 * ends * clamp(joint, 0.0, 1.0);
    col *= 1.0 + 0.07 * ends * step(v, 0.2);
    gloss = 0.55;
  } else if (kind < 3.5) {
    col = SIDEWALK * 0.9 * (0.86 + 0.28 * grain);
    gloss = 0.3;
  } else if (kind < 4.5) {
    vec3 a = ASPHALT * (0.80 + 0.40 * grain) * (0.84 + 0.34 * blotch);
    col = mix(a, SHOULDER * (0.6 + 0.8 * grain), smoothstep(0.0, 0.35, vUS.x));
    gloss = 0.3;
  } else if (kind < 5.5 || kind > 6.5) {
    col = STRUCTURE * (0.9 + 0.2 * grain) * (0.88 + 0.24 * blotch);
    col *= 1.0 - 0.16 * dashCov(vUS.x, max(fwidth(vUS.x), 1e-4), 3.0, 0.05) * (1.0 - smoothstep(80.0, 240.0, dist));
    gloss = 0.3;
  } else {
    col = STEEL * (0.92 + 0.16 * grain);
    gloss = 0.5;
  }

  // ---- inside faces of a tube: tiled lower walls, lamp rows on the ceiling, their own light
  bool inTube = tube && (kind < 1.5 || (kind > 4.5 && kind < 5.5 && vUS.z > 0.5));
  vec3 glow = vec3(0.0);
  float lampK = 0.0;
  if (inTube) {
    lampK = smoothstep(3.0, 26.0, tubeDepth);     // daylight reaches a little way in
    float pool = 0.5 + 0.5 * cos(6.2832 * vUS.y / 8.0);
    if (kind > 4.5) {
      if (vUS.z < 1.5) {
        // wall: us = (metres along, height)
        float hgt = vUS.y, wh = max(fwidth(vUS.y), 1e-4), wa = max(fwidth(vUS.x), 1e-4);
        float tile = 1.0 - smoothstep(2.55, 2.65, hgt);
        vec3 tc = TUBE_TILE * (0.92 + 0.16 * grain);
        tc *= 1.0 - 0.22 * clamp(dashCov(hgt, wh, 0.6, 0.03) + dashCov(vUS.x, wa, 1.2, 0.03), 0.0, 1.0) * (1.0 - smoothstep(40.0, 120.0, dist));
        col = mix(col * 0.55, tc, tile);
        col = mix(col, vec3(0.75, 0.52, 0.10), lineCov(hgt - 2.78, 0.09, wh) * 0.8);   // amber guide stripe
        pool = 0.5 + 0.5 * cos(6.2832 * vUS.x / 8.0);
        col *= 0.8 + 0.3 * pool;
      } else if (vUS.z < 2.5) {
        // ceiling: us = (metres across, metres along); two rows of lamps
        float wu = max(fwidth(vUS.x), 1e-4), ws = max(fwidth(vUS.y), 1e-4);
        float lamp = lineCov(abs(vUS.x) - 2.1, 0.28, wu) * dashCov(vUS.y + 2.8, ws, 8.0, 1.6);
        col *= 0.55;
        glow = TUBE_LAMP * 1.25 * lamp;
      } else col *= 0.7 + 0.25 * pool;
    } else col *= mix(1.0, 1.25 + 0.9 * pool, lampK); // asphalt is dark: pools of light under the lamps, fading in with them
  }

  col *= vShade;
  vec3 lit = mix(col * vLight, col * TUBE_LAMP * 0.95 + glow, lampK);
  // wet look: darker, with a sky-coloured sheen that grows at grazing angles and in blotchy puddles
  if (uWet > 0.001 && lampK < 0.5) {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
    // dark wet asphalt that keeps its grain, with glossy streaks where the water stands: a uniform sheen
    // turned the whole road into one flat pale-grey surface at driver height (everything is grazing there)
    float puddle = smoothstep(0.38, 0.74, blotch);
    lit *= mix(1.0, 0.62, uWet);
    lit = mix(lit, uSkyHorizon * (0.55 + 0.45 * vShade), uWet * gloss * clamp(0.05 + fres * (0.2 + 0.58 * puddle), 0.0, 0.8));
  }
  gl_FragColor = vec4(vsApplyFog(lit, vWorldPos), 1.0);
  #include <colorspace_fragment>
}`;

/** Wrap the procedural detail bytes in a mip-mapped repeating texture. */
export function createRoadDetailTexture() {
  const { size, data } = makeRoadDetail(128);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace; // data channels, not colour
  tex.needsUpdate = true;
  return tex;
}

export function createRoadMaterial() {
  return new THREE.ShaderMaterial({
    name: 'roads',
    uniforms: {
      ...sharedUniforms,
      uRoadTex: { value: createRoadDetailTexture() },
      uPaintFar: { value: 650 },
      uTube: { value: new THREE.Vector4(0, 0, 0, 0) }, // hidden middle of the nearest closed tube (ax, az, bx, bz)
      uTubeShow: { value: 0 }, // 1 while the camera is inside that tube or on its approach (roads.js)
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.FrontSide,
  });
}
