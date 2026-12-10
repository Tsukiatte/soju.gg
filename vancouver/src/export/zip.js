// Streaming ZIP writer (store / deflate). Pure ES module for the browser and Node.
//
// Every entry is compressed on its own and handed to the sink immediately, so peak memory is one
// entry plus the (tiny) central directory, however large the archive gets.
//
// Public surface:
//   new ZipWriter(sink)                 sink = { write(Uint8Array) -> void | Promise, close?() }
//   await zip.add(path, bytes, { compress = 'auto' | true | false, date })
//       bytes: Uint8Array | string (UTF-8). 'auto' stores already-compressed formats (png, webp, jpg, zip, gz).
//   await zip.finish() -> { entries, bytes }       writes the central directory and closes the sink
//   zip.entries, zip.bytes                         running totals (for progress displays)
//   memorySink() -> { write, close, parts, toUint8Array(), toBlob(type) }
//   readZipDirectory(bytes) -> [{ name, method, size, compressedSize, offset, crc }]     (tests)
//   await readZipEntry(bytes, entry) -> Uint8Array                                        (tests)
//
// Limits: classic ZIP (no ZIP64): < 4 GiB total, < 65535 entries. finish() throws beyond that.
import { crc32, compress, decompress } from './png.js';

const STORED_EXT = /\.(png|webp|jpe?g|zip|gz|bin|mp3|ogg)$/i;
const MAX32 = 0xffffffff;
const utf8 = new TextEncoder();

function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [time, date];
}

export class ZipWriter {
  constructor(sink) {
    this.sink = sink;
    this.central = [];
    this.bytes = 0;
    this.entries = 0;
    this.finished = false;
  }

  async add(path, bytes, opts = {}) {
    if (this.finished) throw new Error('zip: already finished');
    if (typeof bytes === 'string') bytes = utf8.encode(bytes);
    const name = utf8.encode(path.replace(/\\/g, '/').replace(/^\/+/, ''));
    const want = opts.compress ?? 'auto';
    let method = 0;
    let body = bytes;
    if (bytes.length > 64 && (want === true || (want === 'auto' && !STORED_EXT.test(path)))) {
      const packed = await compress(bytes, 'deflate-raw');
      if (packed.length < bytes.length) {
        method = 8;
        body = packed;
      }
    }
    const crc = crc32(bytes);
    const [time, date] = dosDateTime(opts.date ?? new Date());
    const offset = this.bytes;
    if (offset + body.length + name.length + 30 > MAX32) throw new Error('zip: archive would exceed 4 GiB (ZIP64 is not implemented)');
    const head = new Uint8Array(30 + name.length);
    const dv = new DataView(head.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true); // version needed
    dv.setUint16(6, 0x0800, true); // UTF-8 names
    dv.setUint16(8, method, true);
    dv.setUint16(10, time, true);
    dv.setUint16(12, date, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, body.length, true);
    dv.setUint32(22, bytes.length, true);
    dv.setUint16(26, name.length, true);
    head.set(name, 30);
    await this.sink.write(head);
    await this.sink.write(body);
    this.bytes += head.length + body.length;
    this.entries++;
    this.central.push({ name, method, time, date, crc, size: bytes.length, csize: body.length, offset });
  }

  async finish() {
    if (this.finished) return { entries: this.entries, bytes: this.bytes };
    this.finished = true;
    if (this.central.length > 65534) throw new Error('zip: too many entries (ZIP64 is not implemented)');
    const start = this.bytes;
    let size = 0;
    for (const e of this.central) size += 46 + e.name.length;
    const cd = new Uint8Array(size + 22);
    const dv = new DataView(cd.buffer);
    let o = 0;
    for (const e of this.central) {
      dv.setUint32(o, 0x02014b50, true);
      dv.setUint16(o + 4, 20, true);
      dv.setUint16(o + 6, 20, true);
      dv.setUint16(o + 8, 0x0800, true);
      dv.setUint16(o + 10, e.method, true);
      dv.setUint16(o + 12, e.time, true);
      dv.setUint16(o + 14, e.date, true);
      dv.setUint32(o + 16, e.crc, true);
      dv.setUint32(o + 20, e.csize, true);
      dv.setUint32(o + 24, e.size, true);
      dv.setUint16(o + 28, e.name.length, true);
      dv.setUint32(o + 42, e.offset, true);
      cd.set(e.name, o + 46);
      o += 46 + e.name.length;
    }
    dv.setUint32(o, 0x06054b50, true);
    dv.setUint16(o + 8, this.central.length, true);
    dv.setUint16(o + 10, this.central.length, true);
    dv.setUint32(o + 12, size, true);
    dv.setUint32(o + 16, start, true);
    await this.sink.write(cd);
    this.bytes += cd.length;
    if (this.sink.close) await this.sink.close();
    return { entries: this.entries, bytes: this.bytes };
  }
}

/** Sink that keeps the parts in memory (tests, small archives, Blob downloads). */
export function memorySink() {
  const parts = [];
  return {
    parts,
    write(u8) {
      parts.push(u8);
    },
    close() {},
    toUint8Array() {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) {
        out.set(p, o);
        o += p.length;
      }
      return out;
    },
    toBlob(type = 'application/zip') {
      return new Blob(parts, { type });
    },
  };
}

export function readZipDirectory(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip: end of central directory not found');
  const count = dv.getUint16(e + 10, true);
  let o = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(o, true) !== 0x02014b50) throw new Error('zip: bad central directory record');
    const n = dv.getUint16(o + 28, true), x = dv.getUint16(o + 30, true), c = dv.getUint16(o + 32, true);
    out.push({
      name: dec.decode(bytes.subarray(o + 46, o + 46 + n)),
      method: dv.getUint16(o + 10, true),
      crc: dv.getUint32(o + 16, true),
      compressedSize: dv.getUint32(o + 20, true),
      size: dv.getUint32(o + 24, true),
      offset: dv.getUint32(o + 42, true),
    });
    o += 46 + n + x + c;
  }
  return out;
}

export async function readZipEntry(bytes, entry) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = entry.offset;
  if (dv.getUint32(o, true) !== 0x04034b50) throw new Error('zip: bad local header for ' + entry.name);
  const start = o + 30 + dv.getUint16(o + 26, true) + dv.getUint16(o + 28, true);
  const body = bytes.subarray(start, start + entry.compressedSize);
  const data = entry.method === 8 ? await decompress(body, 'deflate-raw') : body.slice();
  if (crc32(data) !== entry.crc) throw new Error('zip: CRC mismatch in ' + entry.name);
  return data;
}
