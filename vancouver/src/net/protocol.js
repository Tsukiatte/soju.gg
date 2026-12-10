// Wire protocol of the multiplayer layer: room codes, sanitisers for everything a peer can send,
// and the binary car-state packet. Pure functions, no DOM, no three (usable from Node tests).
//
// Every byte from a peer is treated as hostile: all readers here validate types and ranges, clamp
// numbers and cap string lengths. Strings returned by the sanitisers are plain text and must only
// ever be put into the DOM with textContent.
//
// Car state packet (little endian, STATE_BYTES = 44), sent ~15 Hz on an unreliable channel:
//   0  u8   magic 0x56 ('V')
//   1  u8   flags  bit0 throttle · 1 brake · 2 handbrake · 3 headlights · 4 horn · 5 reversing ·
//                  6 boosting · 7 airborne
//   2  u16  sequence number (wraps)
//   4  u32  sender clock in ms (wraps; only differences are used)
//   8  i32 ×3  position x, y, z in millimetres (world metres, ARCHITECTURE section 1)
//   20 u8   index of the largest quaternion component (0=x 1=y 2=z 3=w), "smallest three" encoding
//   21 i16 ×3  the other three components in x,y,z,w order, scaled by 32767 / 0.70711
//   27 i16 ×3  linear velocity in cm/s (world)
//   33 i16 ×3  angular velocity in 0.001 rad/s (world)
//   39 i8   steering -127..127 (right positive)
//   40 u8   car index in the CARS roster (255 = unknown; the car id string travels in the hello message)
//   41 u8 ×3  paint colour r, g, b

export const PROTOCOL_VERSION = 1;
export const STATE_BYTES = 44;
export const STATE_MAGIC = 0x56;

export const FLAG = Object.freeze({
  THROTTLE: 1, BRAKE: 2, HANDBRAKE: 4, LIGHTS: 8, HORN: 16, REVERSE: 32, BOOST: 64, AIRBORNE: 128,
});

// ---- room codes ---------------------------------------------------------------------------------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no I O 0 1
export const CODE_RE = /^VAN-[A-HJ-NP-Z2-9]{4}$/;

/** New random room code such as "VAN-7K3Q". */
export function makeCode() {
  const r = new Uint8Array(4);
  crypto.getRandomValues(r);
  let s = 'VAN-';
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[r[i] & 31];
  return s;
}

/** Accepts "van-7k3q", "7K3Q", "VAN 7K3Q" or a whole invite link; returns "VAN-7K3Q" or null. */
export function normalizeCode(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().slice(0, 300);
  const m = /[?&]room=([^&#]+)/i.exec(s);
  if (m) {
    try {
      s = decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length === 7 && s.startsWith('VAN')) s = s.slice(3);
  if (s.length !== 4) return null;
  const code = 'VAN-' + s;
  return CODE_RE.test(code) ? code : null;
}

// ---- text ----------------------------------------------------------------------------------------
// control characters, zero-width characters, bidi overrides/isolates, line/paragraph separators, BOM
const esc = (code) => '\\u' + code.toString(16).padStart(4, '0');
const span = (a, b) => esc(a) + '-' + esc(b);
const INVISIBLE_RE = new RegExp(
  '[' + span(0x0000, 0x001f) + span(0x007f, 0x009f) + span(0x200b, 0x200f) + span(0x2028, 0x202f) + span(0x2060, 0x206f) +
  esc(0xfeff) + span(0xfff9, 0xfffb) + ']',
  'g',
);

/** Plain single-line text of at most `max` code points ('' when the input is not usable). */
export function sanitizeText(value, max) {
  if (typeof value !== 'string') return '';
  const s = value.slice(0, max * 8).replace(INVISIBLE_RE, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('').trim();
}

/** Car ids are lower-case identifiers such as "civic_si". */
export function sanitizeCarId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(value) ? value : '';
}

/** Any colour representation (number, "#rrggbb", "rrggbb") -> integer 0..0xffffff. */
export function sanitizeColor(value, fallback = 0xc8102e) {
  if (value && value.isColor && typeof value.getHex === 'function') return value.getHex();
  if (typeof value === 'number' && Number.isFinite(value)) return Math.min(0xffffff, Math.max(0, value | 0));
  if (typeof value === 'string' && /^#?[0-9a-fA-F]{6}$/.test(value)) return parseInt(value.replace('#', ''), 16);
  return fallback;
}

export function clampInt(value, lo, hi, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const v = Math.round(value);
  return v < lo ? lo : v > hi ? hi : v;
}

export function clampNum(value, lo, hi, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return value < lo ? lo : value > hi ? hi : value;
}

/** Array of exactly n finite numbers, each clamped to ±limit; null otherwise. */
export function readVec(value, n, limit) {
  if (!Array.isArray(value) || value.length !== n) return null;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = value[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    out[i] = v < -limit ? -limit : v > limit ? limit : v;
  }
  return out;
}

/** Simple token bucket: allow `rate` events per second with a burst of `burst`. */
export class RateLimit {
  constructor(rate, burst = rate) {
    this.rate = rate;
    this.burst = burst;
    this.tokens = burst;
    this.last = 0;
  }
  /** nowMs: any monotonic clock in milliseconds. Returns true when the event may pass. */
  take(nowMs) {
    const dt = this.last ? (nowMs - this.last) / 1000 : 0;
    this.last = nowMs;
    this.tokens = Math.min(this.burst, this.tokens + dt * this.rate);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

// ---- binary car state ------------------------------------------------------------------------------
const Q_SCALE = 32767 / Math.SQRT1_2;
const POS_LIMIT_XZ = 33000; // metres (world half size is 32768)
const POS_MIN_Y = -400;
const POS_MAX_Y = 4000;

const i16 = (v) => (v < -32767 ? -32767 : v > 32767 ? 32767 : Math.round(v));

/** Plain object used by pack/unpack (no allocations on the hot path when reused). */
export function makeState() {
  return {
    flags: 0, seq: 0, t: 0,
    px: 0, py: 0, pz: 0,
    qx: 0, qy: 0, qz: 0, qw: 1,
    vx: 0, vy: 0, vz: 0,
    wx: 0, wy: 0, wz: 0,
    steer: 0, car: 255, color: 0,
  };
}

/** Writes `s` into the DataView (STATE_BYTES long). */
export function packState(dv, s) {
  dv.setUint8(0, STATE_MAGIC);
  dv.setUint8(1, s.flags & 255);
  dv.setUint16(2, s.seq & 0xffff, true);
  dv.setUint32(4, s.t >>> 0, true);
  dv.setInt32(8, Math.round(s.px * 1000), true);
  dv.setInt32(12, Math.round(s.py * 1000), true);
  dv.setInt32(16, Math.round(s.pz * 1000), true);
  // smallest three: drop the component with the largest magnitude, make it positive
  const q = [s.qx, s.qy, s.qz, s.qw];
  let big = 0;
  for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[big])) big = i;
  const sign = q[big] < 0 ? -1 : 1;
  dv.setUint8(20, big);
  let o = 21;
  for (let i = 0; i < 4; i++) {
    if (i === big) continue;
    dv.setInt16(o, i16(q[i] * sign * Q_SCALE), true);
    o += 2;
  }
  dv.setInt16(27, i16(s.vx * 100), true);
  dv.setInt16(29, i16(s.vy * 100), true);
  dv.setInt16(31, i16(s.vz * 100), true);
  dv.setInt16(33, i16(s.wx * 1000), true);
  dv.setInt16(35, i16(s.wy * 1000), true);
  dv.setInt16(37, i16(s.wz * 1000), true);
  dv.setInt8(39, Math.max(-127, Math.min(127, Math.round(s.steer * 127))));
  dv.setUint8(40, s.car & 255);
  dv.setUint8(41, (s.color >> 16) & 255);
  dv.setUint8(42, (s.color >> 8) & 255);
  dv.setUint8(43, s.color & 255);
}

/**
 * Reads a packet into `out` (from makeState()). Returns false when the packet is malformed or
 * describes a position outside the world; `out` is then undefined garbage and must be ignored.
 */
export function unpackState(dv, out) {
  if (dv.byteLength !== STATE_BYTES || dv.getUint8(0) !== STATE_MAGIC) return false;
  const px = dv.getInt32(8, true) / 1000;
  const py = dv.getInt32(12, true) / 1000;
  const pz = dv.getInt32(16, true) / 1000;
  if (px < -POS_LIMIT_XZ || px > POS_LIMIT_XZ || pz < -POS_LIMIT_XZ || pz > POS_LIMIT_XZ) return false;
  if (py < POS_MIN_Y || py > POS_MAX_Y) return false;
  const big = dv.getUint8(20);
  if (big > 3) return false;
  const a = dv.getInt16(21, true) / Q_SCALE;
  const b = dv.getInt16(23, true) / Q_SCALE;
  const c = dv.getInt16(25, true) / Q_SCALE;
  const rest = 1 - a * a - b * b - c * c;
  const d = rest > 0 ? Math.sqrt(rest) : 0;
  let qx;
  let qy;
  let qz;
  let qw;
  if (big === 0) { qx = d; qy = a; qz = b; qw = c; }
  else if (big === 1) { qx = a; qy = d; qz = b; qw = c; }
  else if (big === 2) { qx = a; qy = b; qz = d; qw = c; }
  else { qx = a; qy = b; qz = c; qw = d; }
  const len = Math.hypot(qx, qy, qz, qw);
  if (!(len > 0.5)) return false;
  out.flags = dv.getUint8(1);
  out.seq = dv.getUint16(2, true);
  out.t = dv.getUint32(4, true);
  out.px = px;
  out.py = py;
  out.pz = pz;
  out.qx = qx / len;
  out.qy = qy / len;
  out.qz = qz / len;
  out.qw = qw / len;
  out.vx = dv.getInt16(27, true) / 100;
  out.vy = dv.getInt16(29, true) / 100;
  out.vz = dv.getInt16(31, true) / 100;
  out.wx = dv.getInt16(33, true) / 1000;
  out.wy = dv.getInt16(35, true) / 1000;
  out.wz = dv.getInt16(37, true) / 1000;
  out.steer = dv.getInt8(39) / 127;
  out.car = dv.getUint8(40);
  out.color = (dv.getUint8(41) << 16) | (dv.getUint8(42) << 8) | dv.getUint8(43);
  return true;
}
