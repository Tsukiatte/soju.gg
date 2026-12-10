// System 'sky': sky dome, sun / moon / stars, two cloud layers, time of day, weather, lighting.
//
// Every frame it writes the shared lighting + fog state that all materials read:
//   sharedUniforms (uSunDir, uSunColor, uSkyAmbient, uGroundAmbient, uFogColor, uFogParams, uNight,
//   uWet, uSkyTop, uSkyHorizon, uGroundColor, uTime), scene.fog, the renderer clear colour and one
//   DirectionalLight + one HemisphereLight for stock three materials. It also feeds the lens flare
//   of the post pass (pipeline.post.uFlarePos / uFlareColor).
//
// Public API (ARCHITECTURE 6.3 + additions, also in docs/contracts/sky.md):
//   sky.time            hours 0..24 (float, solar clock: the sun is due south at 12:00)
//   sky.setTime(h)      jump to an hour (cancels a running preset blend)
//   sky.timeScale       game hours per real second (0 = frozen; setting 'timeProgress' -> 1/60)
//   sky.night           0..1, same value as sharedUniforms.uNight
//   sky.wet             0..1, same value as sharedUniforms.uWet
//   sky.weather         'clear' | 'overcast' | 'rain' | 'fog'      sky.setWeather(w, {instant})
//   sky.sunDir          THREE.Vector3 towards the real sun (can be below the horizon)
//   sky.moonDir         THREE.Vector3 towards the moon
//   sky.lightDir        THREE.Vector3 towards the key light (sun by day, moon by night) = uSunDir
//   sky.preset(name, {instant})   'day' | 'sunset' | 'night' | 'overcast' | 'dawn'
//   sky.presetName, sky.presets, sky.weathers (name lists for menus), sky.nextPreset()
//   sky.flash()         one distant lightning flash now (automatic while it rains)
// Events: timeChanged {hours, time} on every hour change, weatherChanged {weather},
//         lightning {} when a distant flash starts (rain only; for thunder audio).
// Settings: 'tod' (preset name or 'cycle'), 'weather', 'timeProgress'. URL: ?tod= ?weather= ?time=<hours>.
// Input: action 'timeOfDay' (T) cycles the presets.
//
// Draw calls: 1 (dome: gradient, haze, sun, moon, stars and both cloud layers in one shader)
//             + 1 while it rains (streak particles, src/render/weather.js).
import * as THREE from 'three';
import { sharedUniforms, syncSceneFog } from './shaderlib.js';
import { makeCloudPixels } from './textures/cloudNoise.js';
import { WEATHER, WEATHER_NAMES, makeWeatherState, blendWeather, createRain } from './weather.js';

// ---------------------------------------------------------------------------------------------
// LOOK CONSTANTS (everything worth tuning is here or in WEATHER in weather.js)
// ---------------------------------------------------------------------------------------------
const DEG = Math.PI / 180;
const LATITUDE = 49.25 * DEG; // Vancouver
const DECLINATION = 14 * DEG; // late-August sun: noon altitude ~55 deg, sunrise ~04:53, sunset ~19:07
const SOLAR_NOON = 12.0; // clock hour at which the sun is due south
const MOON_HOUR_OFFSET = 165 * DEG; // moon hour angle = sun hour angle + this (a gibbous moon, up all night)
const MOON_DECLINATION = -12 * DEG; // low summer moon: ~26 deg high in the SSE at 23:30
const DAY_SECONDS = 24 * 60; // real seconds per game day while time progresses

export const PRESETS = {
  day: { time: 10.5, label: 'Day' }, // sun 50 deg up in the south-east (the lighting everything was tuned for)
  sunset: { time: 18.72, label: 'Sunset' }, // sun ~3.5 deg above the WNW horizon (title-screen look)
  night: { time: 23.5, label: 'Night' },
  overcast: { time: 14.0, weather: 'overcast', label: 'Overcast' },
  dawn: { time: 5.3, label: 'Dawn' }, // sun ~3.5 deg up in the ENE, pinker and mistier than sunset
};
export const PRESET_ORDER = ['day', 'sunset', 'night', 'overcast', 'dawn'];
const PRESET_BLEND_SECONDS = 1.6; // T key: the clock sweeps to the preset in this time
const WEATHER_BLEND_RATE = 0.4; // 1/s, normal weather changes (~8 s)
const WEATHER_BLEND_RATE_FAST = 3.5; // 1/s, while a preset blend runs
const WET_SECONDS = 25; // rain soaks the world in this time ...
const DRY_SECONDS = 150; // ... and it dries this slowly

const SUN_RADIUS = 0.033; // rad, stylised (the real disc is 0.0047)
const MOON_RADIUS = 0.027;
const MOON_COLOR = [0.82, 0.88, 1.0];
const SUN_MIN_LIGHT_Y = 0.12; // the key light never grazes flatter than this (keeps ground shading alive)
const MOON_MIN_LIGHT_Y = 0.36;
const LIGHT_SWITCH_ALT = -4; // deg: key light changes from sun to moon here (its colour is black at this point)

const FOG_DENSITY = 0.00009; // (was 0.00012: the North Shore mountains washed out to grey) 1/m at sea level in clear midday weather (x WEATHER.fogMul)
const FOG_MAX_OPACITY = 0.96;
const FOG_LOW_SUN_BOOST = 0.15; // extra haze at sunset / night
const FOG_MORNING_MIST = 0.55; // extra haze at dawn
const FOG_NIGHT_BOOST = 0.7; // extra haze at night: far terrain sinks into the moonlit horizon
const CITY_GLOW = 0.04; // cloudy nights: the cloud base is lit by the city, so they are no darker than clear ones
const SEA_COLOR = [0.07, 0.12, 0.16]; // what the dome shows below the horizon (far sea), before lighting

const CLOUD_TEX_SIZE = 128;
const CLOUD_A = { scale: 0.27, softness: 0.3, opacity: 0.95, wind: [0.0034, 0.0013] }; // cumulus (R channel)
const CLOUD_B = { scale: 0.12, softness: 0.55, opacity: 0.5, wind: [0.0062, -0.0018] }; // high cirrus (G channel)
const STAR_GRID = 90; // stars live in a 3D grid of this many cells per radian
const STAR_FRACTION = 0.02; // share of cells that hold a star

const LIGHTNING = { minGap: 14, maxGap: 40 }; // seconds between distant flashes while it rains

// sRGB hex -> linear rgb triple
const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const GREY_HORIZON = hex(0xb8c2cc); // overcast sky near the horizon (= overcast fog colour) at midday
const GREY_ZENITH = hex(0x8b97a5);
const DAWN_LOW = hex(0xf2a9a2);
const DAWN_FOG = hex(0xdcb9bd);

// Sky palette keyed by sun altitude (degrees). Colours: sRGB hex for the sky, linear rgb for lights.
//  zenith / lowAnti / lowSun : top of the dome, the cool low sky all around, the warm band that hugs the
//                              horizon towards the sun (equal to lowAnti by day)
//  fog        : fog colour = the horizon band of the dome (they are the same uniform)
//  light      : key light (sun, or moon below LIGHT_SWITCH_ALT)   skyAmb / gndAmb : hemisphere ambient
//  cloudLit / cloudShade, disc (sun disc radiance), glow (halo colour)
//  gw / gt    : wide / tight halo strength      hug : how strongly the wide halo hugs the horizon
const row = (alt, zenith, lowSun, lowAnti, fog, light, skyAmb, gndAmb, cloudLit, cloudShade, disc, glow, gw, gt, hug) => ({
  alt, zenith: hex(zenith), lowSun: hex(lowSun), lowAnti: hex(lowAnti), fog: hex(fog), light, skyAmb, gndAmb,
  cloudLit: hex(cloudLit), cloudShade: hex(cloudShade), disc, glow, gw: [gw, gt, hug],
});
const PALETTE = [
  row(-18, 0x050a1c, 0x101e40, 0x101e40, 0x1d2d52, [0.2, 0.28, 0.48], [0.11, 0.15, 0.27], [0.06, 0.07, 0.12], 0x33426a, 0x0b1326, [0, 0, 0], [0.6, 0.25, 0.12], 0, 0, 0),
  row(-9, 0x070f2a, 0x1c2a54, 0x14224a, 0x202f56, [0.18, 0.25, 0.43], [0.12, 0.16, 0.29], [0.06, 0.07, 0.12], 0x3a4870, 0x0d1630, [0, 0, 0], [0.8, 0.3, 0.14], 0.06, 0, 9),
  row(-4, 0x0e1a46, 0x8a4a64, 0x2a2a58, 0x4a4368, [0, 0, 0], [0.18, 0.19, 0.32], [0.09, 0.09, 0.13], 0xb86c7c, 0x2a284a, [0, 0, 0], [1.0, 0.36, 0.14], 0.42, 0, 7),
  row(0, 0x142c74, 0xf57a3c, 0x6c4a8c, 0xc07f7a, [0.55, 0.2, 0.07], [0.29, 0.26, 0.39], [0.17, 0.13, 0.14], 0xff8a55, 0x3e3154, [1.6, 0.5, 0.14], [1.0, 0.42, 0.15], 0.62, 0.5, 5),
  row(3.5, 0x183888, 0xff9a4a, 0x7a5c9c, 0xd69a86, [1.0, 0.5, 0.22], [0.36, 0.33, 0.46], [0.22, 0.17, 0.16], 0xffb46e, 0x5a4868, [2.2, 1.2, 0.42], [1.0, 0.52, 0.2], 0.55, 0.7, 4),
  row(9, 0x2350ae, 0xf4c088, 0x9a9cc8, 0xe0c4a8, [1.0, 0.72, 0.42], [0.43, 0.44, 0.58], [0.26, 0.22, 0.2], 0xffe3c0, 0x9892a8, [2.6, 2.0, 1.1], [1.0, 0.7, 0.38], 0.36, 0.7, 2),
  row(20, 0x2a64c6, 0xa6caee, 0xa0c5ec, 0xbccfe6, [1.0, 0.88, 0.7], [0.48, 0.54, 0.67], [0.29, 0.27, 0.25], 0xffffff, 0xa8b5c8, [3, 2.8, 2.3], [1.0, 0.88, 0.7], 0.17, 0.6, 0),
  row(45, 0x2866cc, 0x84b4ea, 0x84b4ea, 0xb2cbe8, [1.0, 0.95, 0.86], [0.5, 0.58, 0.7], [0.3, 0.29, 0.27], 0xffffff, 0xb2c0d4, [3, 2.9, 2.6], [1.0, 0.93, 0.8], 0.12, 0.55, 0),
];
const PAL_FIELDS = ['zenith', 'lowSun', 'lowAnti', 'fog', 'light', 'skyAmb', 'gndAmb', 'cloudLit', 'cloudShade', 'disc', 'glow', 'gw'];

// ---------------------------------------------------------------------------------------------
// helpers (allocation free)
// ---------------------------------------------------------------------------------------------
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const wrap24 = (h) => ((h % 24) + 24) % 24;
function mix3(out, a, b, t) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}
/** Move a colour towards its own luminance times `tint` by t. */
function grey3(c, tint, t) {
  const l = lum(c);
  c[0] += (l * tint[0] - c[0]) * t;
  c[1] += (l * tint[1] - c[1]) * t;
  c[2] += (l * tint[2] - c[2]) * t;
}
function samplePalette(alt, out) {
  let i = 0;
  while (i < PALETTE.length - 2 && alt > PALETTE[i + 1].alt) i++;
  const a = PALETTE[i];
  const b = PALETTE[i + 1];
  const t = clamp((alt - a.alt) / (b.alt - a.alt), 0, 1);
  for (let f = 0; f < PAL_FIELDS.length; f++) mix3(out[PAL_FIELDS[f]], a[PAL_FIELDS[f]], b[PAL_FIELDS[f]], t);
}
/** Direction of a body at hour angle H (rad, 0 = due south, + = afternoon) and declination. +x east, +y up, -z north. */
function celestial(H, dec, out) {
  const sl = Math.sin(LATITUDE);
  const cl = Math.cos(LATITUDE);
  const sd = Math.sin(dec);
  const cd = Math.cos(dec);
  const east = -cd * Math.sin(H);
  const north = cl * sd - sl * cd * Math.cos(H);
  const up = sl * sd + cl * cd * Math.cos(H);
  return out.set(east, up, -north);
}
const LUM_DAY_FOG = lum(PALETTE[PALETTE.length - 1].fog);
const LUM_DAY_LIGHT = lum(PALETTE[PALETTE.length - 1].skyAmb) + 0.5 * lum(PALETTE[PALETTE.length - 1].light);

// ---------------------------------------------------------------------------------------------
// dome shader
// ---------------------------------------------------------------------------------------------
const DOME_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);   // rotation only: follows the camera
  gl_Position = vec4(p.xy, 0.5 * p.w, p.w);                             // mid depth: valid with normal and reversed Z
}`;

const DOME_FS = /* glsl */ `
uniform vec3 uFogColor;
uniform vec4 uFogParams;
uniform float uTime;
uniform vec3 uZenith, uLowSun, uLowAnti, uBelow;
uniform vec3 uSunPos;        // towards the real sun
uniform vec2 uSunAz;         // its normalised xz
uniform vec3 uDiscColor, uGlowColor;
uniform vec4 uGlow;          // x wide halo, y tight halo, z horizon hug, w disc radius (rad)
uniform vec3 uMoonPos, uMoonColor, uMoonLit;
uniform vec2 uMoon;          // x visibility, y radius (rad)
uniform float uStars;
uniform sampler2D tCloud;
uniform vec4 uCloudA;        // cover, softness, opacity, uv scale
uniform vec4 uCloudB;
uniform vec4 uCloudOfs;      // xy scroll of layer A, zw of layer B
uniform vec3 uCloudLit, uCloudShade;
uniform vec2 uLightAz;       // key light azimuth (xz), shades the clouds
uniform float uFlash;        // lightning
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Stars sit in a 3D grid cut by the unit sphere: every star is a soft blob 1.5-3 internal pixels
// wide, so they do not shimmer when the camera turns.
float stars(vec3 d) {
  vec3 p = d * ${STAR_GRID.toFixed(1)};
  vec3 ip = floor(p);
  float h = hash13(ip);
  if (h > ${STAR_FRACTION.toFixed(4)}) return 0.0;
  float b = h / ${STAR_FRACTION.toFixed(4)};
  vec3 c = ip + 0.5 + (vec3(hash13(ip + 11.3), hash13(ip + 27.1), hash13(ip + 43.7)) - 0.5) * 0.5;
  float size = mix(0.27, 0.14, b);
  float mag = mix(1.0, 0.24, sqrt(b));
  float tw = 0.86 + 0.14 * sin(uTime * (1.5 + 3.0 * b) + b * 400.0);
  return mag * tw * smoothstep(size, size * 0.25, length(p - c));
}

void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  float upc = max(up, 0.0);
  float aboveH = smoothstep(-0.004, 0.004, up);

  // --- gradient: cool low sky -> zenith, plus a warm band hugging the horizon towards the sun
  vec2 az = d.xz / max(length(d.xz), 1e-4);
  float toSun = dot(az, uSunAz) * 0.5 + 0.5;
  vec3 col = mix(uLowAnti, uZenith, pow(upc, 0.45));
  col = mix(col, uLowSun, toSun * toSun * exp(-upc * 4.5));

  // --- stars, moon, sun disc (all behind the clouds)
  if (uStars > 0.004) col += stars(d) * uStars * mix(vec3(1.0, 0.92, 0.8), vec3(0.8, 0.9, 1.0), fract(d.x * 37.0 + d.z * 91.0));
  float cm = dot(d, uMoonPos);
  float mAng = sqrt(max(2.0 - 2.0 * cm, 0.0));
  vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonPos));
  vec3 my = cross(uMoonPos, mx);
  vec2 mq = vec2(dot(d, mx), dot(d, my)) / uMoon.y;
  float mDisc = smoothstep(1.0, 0.86, length(mq)) * step(0.0, cm);
  vec3 mn = vec3(mq, sqrt(max(1.0 - dot(mq, mq), 0.0)));
  float mPhase = smoothstep(-0.12, 0.22, dot(mn, uMoonLit));
  float maria = texture2D(tCloud, mq * 0.16 + vec2(0.37, 0.61)).r;
  col += uMoonColor * uMoon.x * (mDisc * (0.55 + 0.6 * maria) * mix(0.04, 1.0, mPhase)
       + exp(-mAng * 16.0) * 0.2 + exp(-mAng * 4.0) * 0.045);

  float cs = dot(d, uSunPos);
  float sAng = sqrt(max(2.0 - 2.0 * cs, 0.0));
  col += uDiscColor * smoothstep(uGlow.w, uGlow.w * 0.8, sAng) * aboveH;

  // --- two cloud layers on a curved shell
  vec2 cp = d.xz / (upc + 0.11);
  vec2 uvA = cp * uCloudA.w + uCloudOfs.xy;
  vec2 uvB = cp * uCloudB.w + uCloudOfs.zw;
  float nA = texture2D(tCloud, uvA).r;
  float nD = texture2D(tCloud, uvA * 3.0 + uCloudOfs.zw).b;
  float nL = texture2D(tCloud, uvA + uLightAz * 0.03).r;
  float nB = texture2D(tCloud, uvB).g;
  float dens = nA + (nD - 0.5) * 0.2;
  float thrA = 1.0 - uCloudA.x;
  float thrB = 1.0 - uCloudB.x;
  float hFade = smoothstep(0.0, 0.09, up);
  float aA = smoothstep(thrA, thrA + uCloudA.y, dens) * uCloudA.z * hFade;
  float aB = smoothstep(thrB, thrB + uCloudB.y, nB) * uCloudB.z * hFade;
  float lit = clamp(0.55 + (nA - nL) * 3.5, 0.0, 1.0);
  lit *= 1.0 - 0.45 * smoothstep(thrA + 0.1, thrA + 0.6, dens);           // thick cores are darker
  vec3 fwd = uGlowColor * exp(-sAng * 2.2) * uGlow.x;                      // forward scattering near the sun
  vec3 cA = mix(uCloudShade, uCloudLit, lit) + fwd * 0.55;
  vec3 cB = mix(uCloudShade, uCloudLit, 0.85) + fwd * 0.4;
  col = mix(col, cB, aB);
  col = mix(col, cA, aA);
  float cover = 1.0 - (1.0 - aA) * (1.0 - aB);
  col += uFlash * vec3(0.55, 0.6, 0.8) * (0.25 + 0.75 * cover);

  // --- the world's height fog integrated along the view ray: to infinity above the horizon (so the
  //     horizon band IS the fog colour and far terrain dissolves into it), to sea level below it
  float camY = max(cameraPosition.y, 0.0);
  float dens0 = uFogParams.x * exp(-uFogParams.y * camY);
  float fogUp = 1.0 - exp(-dens0 / (uFogParams.y * max(up, 1e-4)));
  float dist = min(max(camY, 2.0) / max(-up, 1e-5), 90000.0);
  float tt = uFogParams.y * up * dist;
  float kk = abs(tt) > 1e-4 ? (1.0 - exp(-tt)) / tt : 1.0;
  float fogDown = (1.0 - exp(-dens0 * dist * kk)) * uFogParams.z;
  col = mix(mix(uBelow, uFogColor, fogDown), mix(col, uFogColor, fogUp), aboveH);

  // --- sun halo on top of the haze (the wide one hugs the horizon at low sun)
  float halo = exp(-sAng * 3.2) * uGlow.x * exp(-upc * uGlow.z) + exp(-sAng * 16.0) * uGlow.y;
  col += uGlowColor * halo * smoothstep(-0.02, 0.05, up) * (1.0 - 0.6 * cover);

  // --- 1 LSB of noise before the 8-bit target: no banding in the dark gradients
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 g = sqrt(max(col, 0.0)) + (n - 0.5) / 255.0;
  gl_FragColor = vec4(g * g, 1.0);
  #include <colorspace_fragment>
}`;

// ---------------------------------------------------------------------------------------------
// system
// ---------------------------------------------------------------------------------------------
export function create(game) {
  const U = sharedUniforms;
  const events = game.events;
  const settings = game.settings;

  // state
  let time = PRESETS.day.time;
  let timeScale = 0;
  let blend = null; // { from, delta, t } while a preset sweep runs
  let presetName = 'day';
  let settingWeather = 'clear'; // what the player chose
  let presetWeather = null; // a preset may force a weather (overcast)
  const progressRate = () => (settings.get('timeProgress') || settings.get('tod') === 'cycle' ? 24 / DAY_SECONDS : 0);
  let wxName = 'clear'; // effective weather
  let wxFast = 0; // seconds of fast weather blending left
  const wx = makeWeatherState('clear');
  let night = 0;
  let wet = 0;
  let lastHour = -1;
  let flash = 0;
  let flashT = -1; // seconds since the current lightning strike began (-1 = none)
  let flashGap = LIGHTNING.minGap;
  let flareStrength = 0;
  let rainCalls = 0;

  const sunDir = new THREE.Vector3(0, 1, 0);
  const moonDir = new THREE.Vector3(0, 1, 0);
  const lightDir = U.uSunDir.value; // the shared uniform object itself
  const pal = {};
  for (const f of PAL_FIELDS) pal[f] = [0, 0, 0];
  const c = { zenith: [0, 0, 0], lowSun: [0, 0, 0], lowAnti: [0, 0, 0], fog: [0, 0, 0], light: [0, 0, 0], skyAmb: [0, 0, 0],
    gndAmb: [0, 0, 0], cloudLit: [0, 0, 0], cloudShade: [0, 0, 0], greyH: [0, 0, 0], greyZ: [0, 0, 0], mid: [0, 0, 0] };
  const GREY_TINT = [0.95, 1.0, 1.07];
  const tmpV = new THREE.Vector3();
  const rainColor = new THREE.Color();
  const flareColor = new THREE.Color();

  // scene objects
  let dome = null;
  let cloudTex = null;
  let rain = null;
  let sunLight = null;
  let hemiLight = null;
  const offs = [];
  const D = {
    uFogColor: U.uFogColor,
    uFogParams: U.uFogParams,
    uTime: U.uTime,
    uZenith: { value: new THREE.Color() },
    uLowSun: { value: new THREE.Color() },
    uLowAnti: { value: new THREE.Color() },
    uBelow: { value: new THREE.Color() },
    uSunPos: { value: sunDir },
    uSunAz: { value: new THREE.Vector2(0, 1) },
    uDiscColor: { value: new THREE.Color() },
    uGlowColor: { value: new THREE.Color() },
    uGlow: { value: new THREE.Vector4(0, 0, 0, SUN_RADIUS) },
    uMoonPos: { value: moonDir },
    uMoonColor: { value: new THREE.Color(...MOON_COLOR) },
    uMoonLit: { value: new THREE.Vector3(-0.55, 0.3, 0.78).normalize() },
    uMoon: { value: new THREE.Vector2(0, MOON_RADIUS) },
    uStars: { value: 0 },
    tCloud: { value: null },
    uCloudA: { value: new THREE.Vector4(0.4, CLOUD_A.softness, CLOUD_A.opacity, CLOUD_A.scale) },
    uCloudB: { value: new THREE.Vector4(0.4, CLOUD_B.softness, CLOUD_B.opacity, CLOUD_B.scale) },
    uCloudOfs: { value: new THREE.Vector4(0.13, 0.57, 0.71, 0.29) },
    uCloudLit: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uLightAz: { value: new THREE.Vector2(0, 1) },
    uFlash: { value: 0 },
  };

  function setEffectiveWeather(name, instant, fast) {
    if (!WEATHER[name]) name = 'clear';
    const changed = name !== wxName;
    wxName = name;
    if (instant) {
      blendWeather(wx, WEATHER[name], 1);
      wet = WEATHER[name].rain > 0.5 ? 1 : 0;
    } else if (fast) wxFast = PRESET_BLEND_SECONDS + 0.6;
    if (changed) events.emit('weatherChanged', { weather: name });
  }

  function preset(name, opts = {}) {
    if (name === 'cycle') {
      timeScale = 24 / DAY_SECONDS; // keep the current hour and weather, just let the clock run
      return;
    }
    const p = PRESETS[name];
    if (!p) {
      console.warn(`[sky] unknown preset "${name}"`);
      return;
    }
    presetName = name;
    presetWeather = p.weather ?? null;
    setEffectiveWeather(presetWeather ?? settingWeather, !!opts.instant, true);
    if (opts.instant) {
      time = p.time;
      blend = null;
    } else {
      let delta = p.time - time;
      delta -= 24 * Math.round(delta / 24); // shortest way round the clock
      blend = { from: time, delta, t: 0 };
    }
  }

  function setWeather(name, opts = {}) {
    if (!WEATHER[name]) {
      console.warn(`[sky] unknown weather "${name}"`);
      return;
    }
    settingWeather = name;
    presetWeather = null;
    setEffectiveWeather(name, !!opts.instant, false);
  }

  function nextPreset() {
    const name = PRESET_ORDER[(PRESET_ORDER.indexOf(presetName) + 1) % PRESET_ORDER.length];
    settings.set('tod', name); // the settingsChanged handler applies it
    if (presetName !== name) preset(name);
    events.emit('toast', { text: 'Time of day: ' + PRESETS[name].label, kind: 'info', ms: 1400 });
    return name;
  }

  function strike() {
    flashT = 0;
    flashGap = LIGHTNING.minGap + Math.random() * (LIGHTNING.maxGap - LIGHTNING.minGap);
    events.emit('lightning', {});
  }

  /** simDt counts down to the next strike (stops while paused); the flash itself always plays out. */
  function stepLightning(simDt, dt) {
    if (flashT < 0) {
      flash = 0;
      if (wx.rain < 0.8) flashGap = LIGHTNING.minGap;
      else if ((flashGap -= simDt) <= 0) strike();
      return;
    }
    flashT += Math.min(dt, 0.1);
    // two pulses: a sharp one and a longer after-flicker
    flash = Math.max(Math.exp(-flashT * 22), flashT > 0.16 ? 0.7 * Math.exp(-(flashT - 0.16) * 9) : 0);
    if (flashT > 0.9) flashT = -1;
  }

  /** Recompute everything from (time, weather). dt = real seconds (blending; huge = snap), simDt = game seconds. */
  function apply(dt, simDt) {
    const H = (time - SOLAR_NOON) * 15 * DEG;
    celestial(H, DECLINATION, sunDir);
    celestial(H + MOON_HOUR_OFFSET, MOON_DECLINATION, moonDir);
    const alt = Math.asin(clamp(sunDir.y, -1, 1)) / DEG;
    samplePalette(alt, pal);

    const rate = wxFast > 0 ? WEATHER_BLEND_RATE_FAST : WEATHER_BLEND_RATE;
    wxFast = Math.max(0, wxFast - dt);
    blendWeather(wx, WEATHER[wxName], 1 - Math.exp(-rate * dt));

    night = 1 - smooth(-7, 1, alt);
    const lowSun = 1 - smooth(6, 18, alt);
    const hAng = wrap24(time - SOLAR_NOON + 12) - 12; // -12..12, negative before noon
    const morning = clamp(-hAng / 2, 0, 1) * lowSun * smooth(-10, -2, alt);

    // --- colours: clear palette -> dawn tint -> weather grey
    const g = wx.grey;
    const gs = clamp(lum(pal.fog) / LUM_DAY_FOG, 0.035, 1.15) * wx.dark + CITY_GLOW * night;
    c.greyH[0] = GREY_HORIZON[0] * gs * (1 - 0.25 * night);
    c.greyH[1] = GREY_HORIZON[1] * gs;
    c.greyH[2] = GREY_HORIZON[2] * gs * (1 + 0.45 * night);
    c.greyZ[0] = GREY_ZENITH[0] * gs * (1 - 0.25 * night);
    c.greyZ[1] = GREY_ZENITH[1] * gs;
    c.greyZ[2] = GREY_ZENITH[2] * gs * (1 + 0.45 * night);
    mix3(c.mid, c.greyZ, c.greyH, 0.55);
    mix3(c.lowSun, pal.lowSun, DAWN_LOW, 0.45 * morning);
    mix3(c.fog, pal.fog, DAWN_FOG, 0.45 * morning);
    mix3(c.zenith, pal.zenith, c.greyZ, g);
    mix3(c.lowSun, c.lowSun, c.mid, g);
    mix3(c.lowAnti, pal.lowAnti, c.mid, g);
    mix3(c.fog, c.fog, c.greyH, g);
    mix3(c.cloudLit, pal.cloudLit, c.greyH, g);
    c.cloudLit[0] *= 1 + 0.1 * g;
    c.cloudLit[1] *= 1 + 0.1 * g;
    c.cloudLit[2] *= 1 + 0.1 * g;
    mix3(c.cloudShade, pal.cloudShade, c.greyZ, g);
    c.cloudShade[0] *= 1 - 0.24 * g;
    c.cloudShade[1] *= 1 - 0.24 * g;
    c.cloudShade[2] *= 1 - 0.24 * g;

    // --- lights
    stepLightning(simDt, dt);
    for (let i = 0; i < 3; i++) {
      c.light[i] = pal.light[i] * wx.sun;
      c.skyAmb[i] = pal.skyAmb[i] * wx.amb;
      c.gndAmb[i] = pal.gndAmb[i] * wx.amb;
    }
    grey3(c.light, GREY_TINT, g * 0.7);
    grey3(c.skyAmb, GREY_TINT, g * 0.55);
    grey3(c.gndAmb, GREY_TINT, g * 0.4);
    const glow = CITY_GLOW * 1.5 * night * g;
    c.skyAmb[0] += flash * 0.45 + glow;
    c.skyAmb[1] += flash * 0.5 + glow;
    c.skyAmb[2] += flash * 0.7 + glow * 1.2;

    // key light direction: the sun, or the moon once the sun is well down (never grazing)
    if (alt > LIGHT_SWITCH_ALT) lightDir.set(sunDir.x, Math.max(sunDir.y, SUN_MIN_LIGHT_Y), sunDir.z).normalize();
    else lightDir.set(moonDir.x, Math.max(moonDir.y, MOON_MIN_LIGHT_Y), moonDir.z).normalize();

    // --- shared uniforms
    U.uSunColor.value.setRGB(c.light[0], c.light[1], c.light[2]);
    U.uSkyAmbient.value.setRGB(c.skyAmb[0], c.skyAmb[1], c.skyAmb[2]);
    U.uGroundAmbient.value.setRGB(c.gndAmb[0], c.gndAmb[1], c.gndAmb[2]);
    U.uFogColor.value.setRGB(c.fog[0], c.fog[1], c.fog[2]);
    const density = FOG_DENSITY * wx.fogMul * (1 + FOG_LOW_SUN_BOOST * lowSun + FOG_MORNING_MIST * morning + FOG_NIGHT_BOOST * night);
    U.uFogParams.value.set(density, wx.falloff, FOG_MAX_OPACITY, 0);
    U.uNight.value = night;
    if (wx.rain > 0.3) wet = Math.min(1, wet + simDt / WET_SECONDS);
    else wet = Math.max(0, wet - simDt / DRY_SECONDS);
    U.uWet.value = wet;
    U.uTime.value = game.time.sim;
    const level = clamp((lum(c.skyAmb) + 0.5 * lum(c.light)) / LUM_DAY_LIGHT, 0.05, 1.3);
    // reflection colour "up": what the dome shows about 30-40 degrees above the horizon
    U.uSkyTop.value.setRGB(
      c.zenith[0] * 0.55 + c.lowAnti[0] * 0.25 + c.fog[0] * 0.2,
      c.zenith[1] * 0.55 + c.lowAnti[1] * 0.25 + c.fog[1] * 0.2,
      c.zenith[2] * 0.55 + c.lowAnti[2] * 0.25 + c.fog[2] * 0.2,
    );
    U.uSkyHorizon.value.copy(U.uFogColor.value);
    U.uGroundColor.value.setRGB(0.25 * level, 0.26 * level, 0.25 * level);

    // --- stock materials + clear colour
    syncSceneFog(game.scene);
    game.renderer.setClearColor(U.uFogColor.value, 1);
    if (sunLight) {
      sunLight.color.copy(U.uSunColor.value);
      sunLight.position.copy(lightDir).multiplyScalar(1000);
      hemiLight.color.copy(U.uSkyAmbient.value);
      hemiLight.groundColor.copy(U.uGroundAmbient.value);
    }

    // --- dome
    D.uZenith.value.setRGB(c.zenith[0], c.zenith[1], c.zenith[2]);
    D.uLowSun.value.setRGB(c.lowSun[0], c.lowSun[1], c.lowSun[2]);
    D.uLowAnti.value.setRGB(c.lowAnti[0], c.lowAnti[1], c.lowAnti[2]);
    D.uBelow.value.setRGB(
      SEA_COLOR[0] * level * 0.75 + c.fog[0] * 0.25,
      SEA_COLOR[1] * level * 0.75 + c.fog[1] * 0.25,
      SEA_COLOR[2] * level * 0.75 + c.fog[2] * 0.25,
    );
    const sh = Math.hypot(sunDir.x, sunDir.z) || 1;
    D.uSunAz.value.set(sunDir.x / sh, sunDir.z / sh);
    const lh = Math.hypot(lightDir.x, lightDir.z) || 1;
    D.uLightAz.value.set(lightDir.x / lh, lightDir.z / lh);
    const open = (1 - g) * (1 - g);
    D.uDiscColor.value.setRGB(pal.disc[0] * open, pal.disc[1] * open, pal.disc[2] * open);
    D.uGlowColor.value.setRGB(pal.glow[0], pal.glow[1], pal.glow[2]);
    D.uGlow.value.set(pal.gw[0] * (1 - 0.85 * g), pal.gw[1] * (1 - g), pal.gw[2], SUN_RADIUS);
    D.uMoon.value.x = night * smooth(-0.03, 0.04, moonDir.y) * (1 - 0.8 * g);
    D.uStars.value = (1 - smooth(-11, -3, alt)) * (1 - g);
    D.uCloudA.value.x = wx.cover;
    D.uCloudB.value.x = wx.cirrus;
    D.uCloudLit.value.setRGB(c.cloudLit[0], c.cloudLit[1], c.cloudLit[2]);
    D.uCloudShade.value.setRGB(c.cloudShade[0], c.cloudShade[1], c.cloudShade[2]);
    const o = D.uCloudOfs.value;
    const w = wx.wind * simDt;
    o.x = (o.x + CLOUD_A.wind[0] * w) % 1;
    o.y = (o.y + CLOUD_A.wind[1] * w) % 1;
    o.z = (o.z + CLOUD_B.wind[0] * w) % 1;
    o.w = (o.w + CLOUD_B.wind[1] * w) % 1;
    D.uFlash.value = flash;

    // --- lens flare (screen position is filled in at render time, see dome.onBeforeRender)
    flareStrength = smooth(-1.5, 4, alt) * wx.flare * clamp(1.6 - 1.5 * wx.cover, 0, 1);
    flareColor.setRGB(pal.glow[0], pal.glow[1], pal.glow[2]);

    // --- rain
    if (rain) {
      const b = 0.35 * level;
      rainColor.setRGB(c.fog[0] * 0.75 + b, c.fog[1] * 0.75 + b, c.fog[2] * 0.75 + b);
      rain.update(simDt, game.camera, wx.rain, game.pipeline?.height ?? 540, rainColor);
      rainCalls = rain.mesh.visible ? 1 : 0;
    }

    const hr = Math.floor(time);
    if (hr !== lastHour) {
      const first = lastHour < 0;
      lastHour = hr;
      if (!first) events.emit('timeChanged', { hours: hr, time });
    }
  }

  const sky = {
    name: 'sky',
    presets: PRESET_ORDER,
    weathers: WEATHER_NAMES,
    sunDir,
    moonDir,
    lightDir,
    get time() {
      return time;
    },
    set time(h) {
      sky.setTime(h);
    },
    setTime(h) {
      if (!Number.isFinite(h)) return;
      time = wrap24(h);
      blend = null;
    },
    get timeScale() {
      return timeScale;
    },
    set timeScale(v) {
      timeScale = Number.isFinite(v) ? v : 0;
    },
    get night() {
      return night;
    },
    get wet() {
      return wet;
    },
    get weather() {
      return wxName;
    },
    get presetName() {
      return presetName;
    },
    setWeather,
    preset,
    nextPreset,
    /** Trigger one distant lightning flash now (also happens by itself while it rains). */
    flash: strike,

    init() {
      // cloud texture
      cloudTex = new THREE.DataTexture(makeCloudPixels(CLOUD_TEX_SIZE, 7), CLOUD_TEX_SIZE, CLOUD_TEX_SIZE, THREE.RGBAFormat);
      cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
      cloudTex.magFilter = THREE.LinearFilter;
      cloudTex.minFilter = THREE.LinearMipmapLinearFilter;
      cloudTex.generateMipmaps = true;
      cloudTex.needsUpdate = true;
      D.tCloud.value = cloudTex;

      // dome: a unit cube around the camera is enough, the direction is normalised per pixel
      dome = new THREE.Mesh(
        new THREE.BoxGeometry(2, 2, 2),
        new THREE.ShaderMaterial({
          uniforms: D,
          vertexShader: DOME_VS,
          fragmentShader: DOME_FS,
          side: THREE.BackSide,
          depthTest: false,
          depthWrite: false,
          fog: false,
        }),
      );
      dome.name = 'skyDome';
      dome.frustumCulled = false;
      dome.matrixAutoUpdate = false;
      dome.renderOrder = -1000; // first thing drawn
      dome.onBeforeRender = (renderer, scene, camera) => {
        const post = game.pipeline?.post;
        if (!post || !post.uFlarePos) return;
        let s = flareStrength;
        if (s > 0.002) {
          tmpV.copy(sunDir).transformDirection(camera.matrixWorldInverse);
          if (tmpV.z < -0.05) {
            const e = camera.projectionMatrix.elements;
            const nx = (e[0] * tmpV.x) / -tmpV.z;
            const ny = (e[5] * tmpV.y) / -tmpV.z;
            s *= 1 - smooth(0.82, 1.02, Math.max(Math.abs(nx), Math.abs(ny)));
            post.uFlarePos.value.set(nx * 0.5 + 0.5, ny * 0.5 + 0.5, s);
          } else s = 0;
        }
        if (!(s > 0.002)) post.uFlarePos.value.z = 0;
        post.uFlareColor.value.copy(flareColor);
      };
      game.scene.add(dome);

      // lights for stock three materials (Lambert divides by pi: intensity pi matches vsLight())
      sunLight = new THREE.DirectionalLight(0xffffff, Math.PI);
      sunLight.name = 'skySun';
      sunLight.castShadow = false;
      hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, Math.PI);
      hemiLight.name = 'skyHemi';
      game.scene.add(sunLight, hemiLight);

      rain = createRain();
      game.scene.add(rain.mesh);

      // initial state: settings + URL overrides
      const p = game.params;
      const w0 = p.get('weather') ?? settings.get('weather');
      settingWeather = WEATHER[w0] ? w0 : 'clear';
      const tod = settings.get('tod');
      preset(PRESETS[tod] ? tod : 'day', { instant: true });
      if (p.has('time')) sky.setTime(Number(p.get('time')));
      timeScale = progressRate();

      offs.push(
        events.on('settingsChanged', ({ key, value }) => {
          if (key === 'tod') {
            preset(value);
            timeScale = progressRate();
          } else if (key === 'weather') setWeather(value);
          else if (key === 'timeProgress') timeScale = progressRate();
        }),
      );
      apply(1e9, 0);
    },

    update(dt) {
      if (game.input?.pressed('timeOfDay')) nextPreset();
      const simDt = game.time.simDt ?? dt;
      if (blend) {
        blend.t = Math.min(1, blend.t + dt / PRESET_BLEND_SECONDS);
        const e = blend.t * blend.t * (3 - 2 * blend.t);
        time = wrap24(blend.from + blend.delta * e);
        if (blend.t >= 1) blend = null;
      } else if (timeScale !== 0) time = wrap24(time + timeScale * simDt);
      apply(dt, simDt);
    },

    stats() {
      return { time: Math.round(time * 100) / 100, preset: presetName, weather: wxName, night: Math.round(night * 100) / 100,
        wet: Math.round(wet * 100) / 100, drawCalls: 1 + rainCalls };
    },

    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      if (dome) {
        game.scene.remove(dome);
        dome.geometry.dispose();
        dome.material.dispose();
        dome = null;
      }
      if (rain) {
        game.scene.remove(rain.mesh);
        rain.dispose();
        rain = null;
      }
      if (sunLight) game.scene.remove(sunLight, hemiLight);
      sunLight = hemiLight = null;
      cloudTex?.dispose();
      cloudTex = null;
      const post = game.pipeline?.post;
      if (post?.uFlarePos) post.uFlarePos.value.z = 0;
    },
  };
  return sky;
}
