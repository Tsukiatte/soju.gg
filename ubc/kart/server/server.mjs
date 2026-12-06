// UBC Kart multiplayer server for Node: the WebSocket transport and a JSON file for records around kart/server/core.mjs,
// which holds the game logic (queue, rooms, rating, Rank Shields, leaderboards). worker/index.mjs runs the same core
// on Cloudflare.
//   node kart/server/server.mjs            -> ws://localhost:8787
//   PORT=9000 QUEUE_WAIT=6 node kart/server/server.mjs
// No dependencies: the WebSocket handshake and framing (RFC 6455, text frames) are done by hand.
// Importing this file from another server (tools/serve.mjs) only starts the listener; a busy port is logged, not fatal.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKartHub } from './core.mjs';

const PORT = Number(process.env.PORT) || 8787;
const QUEUE_WAIT = Number(process.env.QUEUE_WAIT) || 20;   // seconds the queue waits for more racers before bots fill the grid
const PAIR_WAIT = Number(process.env.PAIR_WAIT) || 20;     // same wait once 2+ are in; a full grid of 8 starts at once
const MAX_MSG = 64 * 1024;
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data.json');
const store = {
  load() { try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { return null; /* first run */ } },
  write(changes, db) { fs.writeFile(DATA, JSON.stringify(db), () => {}); },
};
const hub = createKartHub({ store, queueWait: QUEUE_WAIT, pairWait: PAIR_WAIT });

// ---------- minimal WebSocket ----------
function accept(req, socket) {
  const key = req.headers['sec-websocket-key']; if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
  socket.setNoDelay(true);
  const ws = { socket, alive: true, buf: Buffer.alloc(0), frag: [], onmessage: null, onclose: null };
  ws.send = (obj) => { if (!ws.alive) return; const data = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)); const n = data.length; let head; if (n < 126) head = Buffer.from([0x81, n]); else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(n, 2); } else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); } try { socket.write(Buffer.concat([head, data])); } catch { /* closing */ } };
  ws.close = () => { if (!ws.alive) return; ws.alive = false; try { socket.end(Buffer.from([0x88, 0])); } catch { /* gone */ } ws.onclose && ws.onclose(); };
  socket.on('data', (chunk) => {
    ws.buf = Buffer.concat([ws.buf, chunk]);
    for (;;) {
      if (ws.buf.length < 2) return; const b0 = ws.buf[0], b1 = ws.buf[1], op = b0 & 15, masked = b1 & 128; let len = b1 & 127, off = 2;
      if (len === 126) { if (ws.buf.length < 4) return; len = ws.buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (ws.buf.length < 10) return; len = Number(ws.buf.readBigUInt64BE(2)); off = 10; }
      if (len > MAX_MSG || !masked) { ws.close(); return; }
      if (ws.buf.length < off + 4 + len) return;
      const mask = ws.buf.subarray(off, off + 4), body = Buffer.from(ws.buf.subarray(off + 4, off + 4 + len)); for (let i = 0; i < len; i++) body[i] ^= mask[i & 3];
      ws.buf = ws.buf.subarray(off + 4 + len);
      if (op === 8) { ws.close(); return; }
      if (op === 9) { try { socket.write(Buffer.concat([Buffer.from([0x8a, body.length]), body])); } catch { /* gone */ } continue; }
      if (op === 1 || op === 0) { ws.frag.push(body); if (b0 & 128) { const text = Buffer.concat(ws.frag).toString('utf8'); ws.frag = []; let msg = null; try { msg = JSON.parse(text); } catch { /* ignore junk */ } if (msg && ws.onmessage) ws.onmessage(msg); } }
    }
  });
  socket.on('close', () => { if (ws.alive) { ws.alive = false; ws.onclose && ws.onclose(); } });
  socket.on('error', () => { if (ws.alive) { ws.alive = false; ws.onclose && ws.onclose(); } });
  return ws;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ ok: true, name: 'UBC Kart server', ...hub.stats() }));
});
server.on('upgrade', (req, socket) => {
  const ws = accept(req, socket); if (!ws) return;
  const c = hub.open(ws); ws.onmessage = c.message; ws.onclose = c.close;
});
server.on('error', (e) => console.log(e.code === 'EADDRINUSE' ? `UBC Kart server: port ${PORT} is already in use (another copy is probably running); not started here` : `UBC Kart server error: ${e.message}`));
server.listen(PORT, () => console.log(`UBC Kart server listening on ws://localhost:${PORT}  (lone-player wait ${QUEUE_WAIT}s)`));
export { server, PORT };
