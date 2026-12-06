// Tiny static file server: node tools/serve.mjs  ->  http://localhost:5173
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5173;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
});

// ---------- walk-together rooms (server/wander-core.mjs) over a dependency-free WebSocket on /ws ----------
import crypto from 'node:crypto';
import { createWanderHub } from '../server/wander-core.mjs';
const wander = createWanderHub();
const frameOut = (str) => { const d = Buffer.from(str), n = d.length; const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : null; return h ? Buffer.concat([h, d]) : null; };
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  const where = new URL(req.url, 'http://x').pathname;
  if (where.endsWith('/kartws') && kart) { kart.emit('upgrade', req, sock); return; } // one public port serves both games when hosted
  if (!where.endsWith('/ws') || !key) { sock.destroy(); return; }
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  const ws = { send: (m) => { const f = frameOut(typeof m === 'string' ? m : JSON.stringify(m)); if (f && !sock.destroyed) sock.write(f); } };
  const c = wander.open(ws); let buf = Buffer.alloc(0);
  sock.setNoDelay(true);
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]); if (buf.length > 1 << 16) { sock.destroy(); return; }
    for (;;) {
      if (buf.length < 2) return; const op = buf[0] & 15, masked = buf[1] & 128; let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { sock.destroy(); return; }
      if (!masked) { sock.destroy(); return; }
      if (buf.length < o + 4 + n) return; const mask = buf.subarray(o, o + 4), body = Buffer.from(buf.subarray(o + 4, o + 4 + n)); buf = buf.subarray(o + 4 + n);
      for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, body.length]), body])); continue; }
      if (op !== 1) continue;
      let m = null; try { m = JSON.parse(body.toString()); } catch { /* ignore bad messages */ } if (m) c.message(m);
    }
  });
  sock.on('close', c.close); sock.on('error', c.close);
});
server.on('error', (e) => { console.error('Could not start the site server:', e.message); process.exit(1); });
server.listen(PORT, () => console.log(`UBC Wander running at http://localhost:${PORT} (walk-together rooms on /ws)`));
// the kart racing game server (queue, rooms, leaderboards) runs in the same process when it is present
process.env.PORT = process.env.KART_PORT || '8787'; // the kart server reads PORT too; keep it off the site's port
let kart = null;
import('../kart/server/server.mjs').then((m) => { kart = m.server; }).catch((e) => console.log('Kart server not started:', e.message));

