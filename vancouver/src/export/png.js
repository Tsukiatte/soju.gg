// PNG encoder / decoder + the zlib abstraction used by the whole exporter.
// Pure ES module, no dependencies: runs in the browser and in Node >= 18 (both provide
// CompressionStream / DecompressionStream with 'deflate' = zlib, 'deflate-raw' and 'gzip').
//
// Public surface:
//   crc32(bytes, crc = 0) -> uint32
//   compress(bytes, format = 'deflate') -> Promise<Uint8Array>      format: 'deflate' | 'deflate-raw' | 'gzip'
//   decompress(bytes, format = 'deflate') -> Promise<Uint8Array>
//   encodePNG({ width, height, data, channels = 4, depth = 8 }) -> Promise<Uint8Array>
//       channels 1 grey, 2 grey+alpha, 3 RGB, 4 RGBA. depth 8: data is Uint8Array; depth 16: data is
//       Uint16Array in host byte order (written big-endian as PNG requires). Row 0 = top.
//   decodePNG(bytes) -> Promise<{ width, height, channels, depth, data }>   (non-interlaced, 8/16 bit,
//       grey / grey+alpha / RGB / RGBA; palette images are expanded to RGB). Used by the tests.
//   flipRows(data, width, height, channels) -> same typed array type, rows reversed (GL row order -> PNG)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

const STREAM_CHUNK = 1 << 20; // feed the (de)compressor 1 MiB at a time so no giant intermediate copies exist

async function pump(bytes, transform) {
  const src = new ReadableStream({
    start() {
      this.o = 0;
    },
    pull(ctrl) {
      if (this.o >= bytes.length) return ctrl.close();
      const end = Math.min(bytes.length, this.o + STREAM_CHUNK);
      ctrl.enqueue(bytes.subarray(this.o, end));
      this.o = end;
    },
  });
  const reader = src.pipeThrough(transform).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function compress(bytes, format = 'deflate') {
  return pump(bytes, new CompressionStream(format));
}
export function decompress(bytes, format = 'deflate') {
  return pump(bytes, new DecompressionStream(format));
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const COLOR_TYPE = { 1: 0, 2: 4, 3: 2, 4: 6 };
const CHANNELS_OF = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Filter the scanlines: per row the cheapest of None / Sub / Up (minimum sum of absolute residuals). */
function filterRows(raw, width, height, bpp) {
  const stride = width * bpp;
  const out = new Uint8Array((stride + 1) * height);
  const sub = new Uint8Array(stride);
  const up = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const r = y * stride;
    let sNone = 0, sSub = 0, sUp = 0;
    for (let x = 0; x < stride; x++) {
      const v = raw[r + x];
      const a = x >= bpp ? raw[r + x - bpp] : 0;
      const b = y > 0 ? raw[r + x - stride] : 0;
      const fs = (v - a) & 255, fu = (v - b) & 255;
      sub[x] = fs;
      up[x] = fu;
      sNone += v < 128 ? v : 256 - v;
      sSub += fs < 128 ? fs : 256 - fs;
      sUp += fu < 128 ? fu : 256 - fu;
    }
    const o = y * (stride + 1);
    if (sSub <= sNone && sSub <= sUp) {
      out[o] = 1;
      out.set(sub, o + 1);
    } else if (sUp < sNone) {
      out[o] = 2;
      out.set(up, o + 1);
    } else {
      out[o] = 0;
      out.set(raw.subarray(r, r + stride), o + 1);
    }
  }
  return out;
}

export async function encodePNG({ width, height, data, channels = 4, depth = 8 }) {
  if (!(width > 0 && height > 0)) throw new Error('encodePNG: empty image');
  if (COLOR_TYPE[channels] === undefined) throw new Error('encodePNG: channels must be 1..4');
  if (depth !== 8 && depth !== 16) throw new Error('encodePNG: depth must be 8 or 16');
  const samples = width * height * channels;
  if (data.length < samples) throw new Error(`encodePNG: need ${samples} samples, got ${data.length}`);
  let raw;
  if (depth === 16) {
    raw = new Uint8Array(samples * 2);
    for (let i = 0, o = 0; i < samples; i++, o += 2) {
      const v = data[i];
      raw[o] = v >>> 8;
      raw[o + 1] = v & 255;
    }
  } else raw = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, samples);
  const bpp = channels * (depth / 8);
  const idat = await compress(filterRows(raw, width, height, bpp), 'deflate');
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = depth;
  ihdr[9] = COLOR_TYPE[channels];
  const parts = [new Uint8Array(SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export async function decodePNG(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) throw new Error('decodePNG: not a PNG');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 8;
  let width = 0, height = 0, depth = 0, colorType = 0, palette = null;
  const idat = [];
  while (o + 8 <= bytes.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    const body = bytes.subarray(o + 8, o + 8 + len);
    if (crc32(bytes.subarray(o + 4, o + 8 + len)) !== dv.getUint32(o + 8 + len)) throw new Error('decodePNG: bad CRC in ' + type);
    if (type === 'IHDR') {
      width = dv.getUint32(o + 8);
      height = dv.getUint32(o + 12);
      depth = body[8];
      colorType = body[9];
      if (body[12] !== 0) throw new Error('decodePNG: interlaced images are not supported');
      if (depth !== 8 && depth !== 16) throw new Error('decodePNG: unsupported bit depth ' + depth);
    } else if (type === 'PLTE') palette = body.slice();
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const z = new Uint8Array(idat.reduce((n, p) => n + p.length, 0));
  let zo = 0;
  for (const p of idat) {
    z.set(p, zo);
    zo += p.length;
  }
  const rawF = await decompress(z, 'deflate');
  const ch = CHANNELS_OF[colorType];
  const bpp = ch * (depth / 8);
  const stride = width * bpp;
  if (rawF.length < (stride + 1) * height) throw new Error('decodePNG: truncated image data');
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = rawF[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? raw[dst + x - bpp] : 0;
      const b = y > 0 ? raw[dst + x - stride] : 0;
      const c = x >= bpp && y > 0 ? raw[dst + x - stride - bpp] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      raw[dst + x] = (rawF[src + x] + p) & 255;
    }
  }
  if (colorType === 3) {
    const data = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      data[i * 3] = palette[raw[i] * 3];
      data[i * 3 + 1] = palette[raw[i] * 3 + 1];
      data[i * 3 + 2] = palette[raw[i] * 3 + 2];
    }
    return { width, height, channels: 3, depth: 8, data };
  }
  if (depth === 8) return { width, height, channels: ch, depth, data: raw };
  const data = new Uint16Array(width * height * ch);
  for (let i = 0, p = 0; i < data.length; i++, p += 2) data[i] = (raw[p] << 8) | raw[p + 1];
  return { width, height, channels: ch, depth, data };
}

export function flipRows(data, width, height, channels) {
  const stride = width * channels;
  const out = new data.constructor(data.length);
  for (let y = 0; y < height; y++) out.set(data.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
  return out;
}
