// Walk-together rooms for UBC Wander. A room is a 4-letter code: 'host' opens a private one, 'join' enters one,
// 'quick' (the queue) drops you into an open public room or starts one. The server only relays positions.
// No Node or Cloudflare imports, so tools/serve.mjs (Node) and worker/index.mjs (Cloudflare) share it.
//   const hub = createWanderHub();  const c = hub.open(ws);  c.message(obj); c.close();   // ws: { send(obj) }
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', ROOM_MAX = 12; // no I or O: they read as 1 and 0
const randomInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const clean = (v, n) => String(v ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, n);

export function createWanderHub() {
  const rooms = new Map(); let nextId = 1;
  const newCode = () => { for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += LETTERS[randomInt(LETTERS.length)]; if (!rooms.has(c)) return c; } };
  const pub = (c) => ({ id: c.id, name: c.name, look: c.look });
  const others = (c, m) => { if (!c.room) return; const s = JSON.stringify(m); for (const o of c.room.members) if (o !== c) o.ws.send(s); };
  function leave(c) { const r = c.room; if (!r) return; r.members.delete(c); c.room = null; for (const o of r.members) o.ws.send({ t: 'out', id: c.id }); if (!r.members.size) rooms.delete(r.code); }
  function enter(c, r) { leave(c); r.members.add(c); c.room = r; c.ws.send({ t: 'room', code: r.code, id: c.id, open: r.open, peers: [...r.members].filter((o) => o !== c).map(pub) }); others(c, { t: 'in', ...pub(c) }); }
  function open(ws) {
    const c = { id: nextId++, ws, room: null, name: 'Wanderer', look: {} };
    const message = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'host' || m.t === 'join' || m.t === 'quick') {
        c.name = clean(m.name, 16) || 'Wanderer'; const L = m.look && typeof m.look === 'object' ? m.look : {}; c.look = {};
        for (const k of ['skin', 'hair', 'top', 'legs']) c.look[k] = /^#[0-9a-f]{6}$/i.test(L[k]) ? L[k] : '#888888';
        for (const k of ['toque', 'pack', 'umbrella']) c.look[k] = !!L[k];
        if (m.t === 'host') { const r = { code: newCode(), open: false, members: new Set() }; rooms.set(r.code, r); enter(c, r); }
        else if (m.t === 'join') { const r = rooms.get(clean(m.code, 4).toUpperCase()); if (!r) ws.send({ t: 'err', msg: 'No room with that code.' }); else if (r.members.size >= ROOM_MAX) ws.send({ t: 'err', msg: 'That room is full.' }); else enter(c, r); }
        else { let r = [...rooms.values()].find((x) => x.open && x.members.size < ROOM_MAX); if (!r) { r = { code: newCode(), open: true, members: new Set() }; rooms.set(r.code, r); } enter(c, r); }
      } else if (m.t === 's' && c.room && Array.isArray(m.p) && m.p.length <= 8 && m.p.every((v) => typeof v === 'number' && Number.isFinite(v))) others(c, { t: 's', id: c.id, p: m.p });
      else if (m.t === 'leave') leave(c);
    };
    return { message, close: () => leave(c) };
  }
  const stats = () => ({ rooms: rooms.size, walkers: [...rooms.values()].reduce((a, r) => a + r.members.size, 0) });
  return { open, stats };
}
