// UBC Kart game logic: ranked matchmaking queue, race rooms (relay), rating, Rank Shields, leaderboards and
// private 4-letter-code rooms. No Node or Cloudflare imports: the transport and the storage are handed in, so the
// same code runs in kart/server/server.mjs (Node) and in worker/index.mjs (a Cloudflare Durable Object).
//
//   const hub = createKartHub({ store, log });   await hub.ready;
//   const client = hub.open(ws);                  // ws: { send(objOrString), close() }
//   client.message(obj); client.close();          // call these from the transport
//
// store: { load() -> { laps, ranked } (may be async), write(changes) } where changes is
//   { ranked: { id: record }, laps: { track: list } } holding only what changed since the last write.
// Every online race is ranked. The server owns each player's rating and Rank Shield count: it works out the
// finishing place from the finish events it relays, applies the rating change itself, and spends an armed
// shield when the match starts, so a client cannot fake "this race did not count".
// Limits: karts are still simulated by the clients (the room host also drives the bots), player ids are
// whatever the client sends, and Sprockets live in the browser. Fine among friends, not cheat-proof.

export const TRACKS = { flagpole: 2, marine: 2, thunderbird: 2, boulevard: 2, grandtour: 1 }; // laps, as in kart/tracks.json
const GRID = 8;
const START_RR = 300, SHIELD_CAP = 3, SHIELD_WEEKLY = 3, DAY = 86400000;
const SEASON_EPOCH = Date.UTC(2026, 11, 1), SEASON_LEN = 60 * DAY;
const seasonNow = () => Math.max(0, Math.floor((Date.now() - SEASON_EPOCH) / SEASON_LEN)), weekNow = () => Math.floor((Date.now() / DAY + 3) / 7);
const BOTS = ['Maple', 'Juniper', 'Gus', 'Tofino', 'Biscuit', 'Nootka', 'Sprocket', 'Kelp', 'Otter', 'Fernie', 'Clutch', 'Moxie', 'Pogo', 'Chinook', 'Salal', 'Wren', 'Pemby', 'Dash'];
const randomInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const clean = (s, n = 16) => String(s ?? '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, n) || 'Racer';
const tierOf = (rr) => Math.min(7, Math.floor(Math.min(21, Math.floor(Math.max(0, rr) / 100)) / 3)), divOf = (rr) => Math.min(21, Math.floor(Math.max(0, rr) / 100));

export function createKartHub({ store, log = console.log, queueWait = 20, pairWait = 20 }) {
  let db = { laps: {}, ranked: {} };
  const ready = Promise.resolve(store.load()).then((d) => { if (d) db = { laps: d.laps || {}, ranked: d.ranked || {} }; });
  // ---------- saving: only what changed, a moment after it changed ----------
  const dirtyR = new Set(), dirtyL = new Set(); let saveT = null;
  const flush = () => {
    saveT = null; if (!dirtyR.size && !dirtyL.size) return;
    const ch = { ranked: {}, laps: {} }; for (const id of dirtyR) ch.ranked[id] = db.ranked[id]; for (const t of dirtyL) ch.laps[t] = db.laps[t];
    dirtyR.clear(); dirtyL.clear();
    Promise.resolve().then(() => store.write(ch, db)).catch((e) => log('save failed: ' + e.message));
  };
  const save = () => { if (!saveT) saveT = setTimeout(flush, 800); };

  // ---------- rating and Rank Shields ----------
  function record(c, claimedRr) {
    let r = db.ranked[c.id];
    // a new id is trusted once for its starting rating (an offline profile carried over), never again
    if (!r) r = db.ranked[c.id] = { name: c.name, rr: Number.isFinite(claimedRr) ? Math.max(0, Math.min(2400, Math.round(claimedRr))) : START_RR, level: c.level, shields: 0, streak: 0, prot: 0, season: seasonNow(), week: weekNow(), bought: 0, races: 0 };
    r.shields ??= 0; r.streak ??= 0; r.prot ??= 0; r.bought ??= 0; r.races ??= 0; r.season ??= seasonNow();
    if (r.season !== seasonNow()) { r.season = seasonNow(); r.rr = Math.round(r.rr * 0.7); }
    if (r.week !== weekNow()) { r.week = weekNow(); r.bought = 0; }
    dirtyR.add(c.id);
    return r;
  }
  const profileMsg = (r) => ({ t: 'profile', rr: r.rr, shields: r.shields, weekLeft: Math.max(0, SHIELD_WEEKLY - r.bought) });
  // place 1..n -> rating change; same numbers as rateDelta() in kart/profile.js
  function rate(c, place, forfeit = false) {
    const room = c.room; if (!room || room.unrated || room.rated.has(c)) return; room.rated.add(c);
    const r = record(c), before = r.rr, n = GRID, out = { t: 'rated', place, n, before, after: before, delta: 0, shielded: !!c.shielded, protected: false, forfeit, shields: r.shields };
    r.races++;
    if (!c.shielded) {
      r.streak = place === 1 ? r.streak + 1 : 0;
      let d = Math.round(30 - 56 * (place - 1) / (n - 1)) + (place === 1 ? Math.min(6, (r.streak - 1) * 2) : 0);
      if (d < 0 && tierOf(before) < 2) d = Math.round(d / 2);
      let after = Math.max(0, before + d); const floor = divOf(before) * 100;
      if (after < floor && r.prot > 0) { after = floor; r.prot--; out.protected = true; }
      if (divOf(after) > divOf(before)) r.prot = 2;
      r.rr = after; out.after = after; out.delta = after - before;
    }
    c.rr = r.rr; save(); c.ws.send(out);
    log(`[rated] ${c.name}: ${place}/${n}${forfeit ? ' (forfeit)' : ''} ${c.shielded ? 'SHIELDED, rating unchanged' : `${before} -> ${r.rr}`}`);
  }
  function onFinish(c, ev) {
    const room = c.room, slot = Number(ev.slot), ms = Math.round(Number(ev.ms)); if (!room || !(slot >= 0 && slot < GRID) || !(ms > 0) || room.fin.has(slot)) return;
    const owner = [...room.humans].find((h) => h.slot === slot);
    if (owner ? owner !== c : room.host !== c) return;                       // only a kart's own driver (or the host, for bots) may finish it
    if (owner && !room.unrated && (ms < TRACKS[room.track] * 25000 || ms > Date.now() - room.started + 3000)) return; // too fast to be a real race
    room.fin.set(slot, ms);
    if (owner) rate(owner, 1 + [...room.fin.values()].filter((t) => t < ms).length);
  }

  // ---------- lobby ----------
  const clients = new Set(), queue = [], rooms = new Set();
  const lbFor = (track) => ({ t: 'lb', track, laps: (db.laps[track] || []).slice(0, 25), ranked: Object.entries(db.ranked).filter(([, r]) => r.races > 0).map(([id, r]) => ({ id, name: r.name, rr: r.rr, level: r.level })).sort((a, b) => b.rr - a.rr).slice(0, 50) });
  const broadcastOnline = () => { const m = JSON.stringify({ t: 'online', n: clients.size, queued: queue.length, racing: [...rooms].reduce((a, r) => a + r.humans.size, 0) }); for (const c of clients) c.ws.send(m); };

  function leaveRoom(c) {
    const room = c.room; if (!room) return; rate(c, GRID, true); /* no-op if already rated: leaving early is last place */ c.room = null; c.shielded = false; room.humans.delete(c);
    for (const o of room.humans) o.ws.send({ t: 'left', slot: c.slot });
    if (!room.humans.size) { rooms.delete(room); if (room.party && room.party.race === room) { room.party.race = null; tellParty(room.party); } return; }
    if (room.host === c) { room.host = [...room.humans][0]; room.host.ws.send({ t: 'host' }); }
  }

  // ---------- private rooms ----------
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', parties = new Map(); // no I or O: they read as 1 and 0
  const newCode = () => { for (;;) { let code = ''; for (let i = 0; i < 4; i++) code += LETTERS[randomInt(LETTERS.length)]; if (!parties.has(code)) return code; } };
  function tellParty(p) { const list = [...p.members]; for (const c of list) c.ws.send({ t: 'room', code: p.code, track: p.track, racing: !!p.race, host: p.host === c, max: GRID, members: list.map((o) => ({ name: o.name, level: o.level, host: p.host === o, you: o === c, racing: !!o.room })) }); }
  function leaveParty(c) {
    const p = c.party; if (!p) return; c.party = null; p.members.delete(c);
    if (!p.members.size) { parties.delete(p.code); return; }
    if (p.host === c) p.host = [...p.members][0];
    tellParty(p);
  }
  function partyMsg(c, m) {
    if (m.op === 'create') { unqueue(c); leaveRoom(c); leaveParty(c); const p = { code: newCode(), host: c, members: new Set([c]), track: TRACKS[m.track] ? m.track : 'flagpole', race: null }; parties.set(p.code, p); c.party = p; tellParty(p); log(`[room] ${p.code} opened by ${c.name}`); }
    else if (m.op === 'join') {
      const code = String(m.code ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4), p = parties.get(code);
      if (c.party && c.party === p) { tellParty(p); return; }
      const why = code.length !== 4 || !p ? 'unknown' : p.race ? 'racing' : p.members.size >= GRID ? 'full' : null;
      if (why) { c.ws.send({ t: 'roomerr', why, code }); return; }
      unqueue(c); leaveRoom(c); leaveParty(c); p.members.add(c); c.party = p; tellParty(p);
    }
    else if (m.op === 'leave') { leaveRoom(c); leaveParty(c); c.ws.send({ t: 'room', code: null }); }
    else if (m.op === 'track') { const p = c.party; if (p && p.host === c && !p.race && TRACKS[m.track]) { p.track = m.track; tellParty(p); } }
    else if (m.op === 'start') { const p = c.party; if (p && p.host === c && !p.race) { startMatch([...p.members], p); tellParty(p); } }
  }

  // ---------- queue: a ticking timer only while somebody is waiting, so an idle server can sleep ----------
  let tick = null;
  function unqueue(c) { const i = queue.indexOf(c); if (i >= 0) queue.splice(i, 1); c.queuedAt = 0; if (!queue.length && tick) { clearInterval(tick); tick = null; } }
  function enqueue(c) { if (!queue.includes(c)) { c.queuedAt = Date.now(); queue.push(c); } if (!tick) tick = setInterval(checkQueue, 500); }
  function checkQueue() {
    if (!queue.length) { clearInterval(tick); tick = null; return; } const now = Date.now(), waited = (now - queue[0].queuedAt) / 1000;
    if (queue.length >= GRID || (queue.length >= 2 && waited >= pairWait) || waited >= queueWait) { startMatch(queue.slice(0, GRID)); return; }
    const eta = Math.max(0, Math.ceil((queue.length >= 2 ? pairWait : queueWait) - waited));
    for (const c of queue) c.ws.send({ t: 'q', n: queue.length, eta, shield: !!c.armed });
  }

  function startMatch(players, party = null) {
    for (const p of players) unqueue(p);
    const votes = {}; for (const p of players) votes[p.track] = (votes[p.track] || 0) + 1;
    const track = party ? party.track : Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0], mode = party ? 'room' : 'ranked';
    const avg = players.reduce((a, p) => a + (p.rr || 0), 0) / players.length, d = Math.max(0, Math.min(1, avg / 1500));
    const order = [...players].sort(() => Math.random() - 0.5), names = [...BOTS].sort(() => Math.random() - 0.5), slots = [];
    const nBots = GRID - order.length;
    for (let i = 0; i < nBots; i++) slots.push({ slot: slots.length, kind: 'bot', name: names[i], seed: Math.floor(Math.random() * 1e6), skill: Math.round((0.92 + 0.08 * d + 0.06 * (1 - i / Math.max(1, nBots - 1)) - 0.01) * 1000) / 1000 });
    for (const p of order) { p.slot = slots.length; slots.push({ slot: p.slot, kind: 'human', id: p.id, name: p.name, equip: p.equip, rr: p.rr, level: p.level }); }
    // every player builds the same traffic and obstacles from this seed; busier roads at higher average rating
    const seed = 1 + randomInt(2 ** 31 - 2), traffic = avg < 600 ? 'light' : avg < 1200 ? 'normal' : 'heavy';
    const room = { track, mode, humans: new Set(order), host: party ? (order.includes(party.host) ? party.host : order[0]) : order[0], started: Date.now(), fin: new Map(), rated: new Set(), unrated: !!party, party }; rooms.add(room); if (party) party.race = room;
    for (const p of order) {
      const r = record(p); p.shielded = !party && !!p.armed && r.shields > 0; if (p.shielded) r.shields--; p.armed = false; // the shield is spent the moment a ranked race exists
      p.room = room; p.ws.send({ t: 'match', track, laps: TRACKS[track], mode, slots, you: p.slot, host: room.host === p, shield: p.shielded, shields: r.shields, seed, traffic, code: party ? party.code : null });
    }
    save();
    log(`[${party ? 'room ' + party.code : 'match'}] ${track}: ${order.map((p) => p.name + (p.shielded ? ' (shield)' : '')).join(', ')} + ${nBots} bots`);
    broadcastOnline();
  }

  // ---------- one connection ----------
  function open(ws) {
    const c = { ws, id: crypto.randomUUID(), name: 'Racer', rr: 0, level: 1, equip: {}, room: null, slot: -1, queuedAt: 0, track: 'flagpole', armed: false, shielded: false, known: false, party: null, gone: false };
    clients.add(c); ws.send({ t: 'welcome', n: clients.size }); broadcastOnline();
    const close = () => { if (c.gone) return; c.gone = true; unqueue(c); leaveRoom(c); leaveParty(c); clients.delete(c); broadcastOnline(); };
    const message = (m) => {
      if (c.gone || !m || typeof m !== 'object') return;
      switch (m.t) {
        case 'name': if (!c.known || c.room) break; /* rename from the room lobby; not mid-race */ { const nm = clean(m.name, 14); c.name = nm; const r = record(c); r.name = nm; save(); if (c.party) tellParty(c.party); } break;
        case 'hello': if (c.known && (c.room || c.party || queue.includes(c))) break; /* identity is fixed while queued or racing */ c.id = clean(m.id, 40); c.name = clean(m.name); c.rr = Math.max(0, Math.min(9999, Number(m.rr) || 0)); c.level = Math.max(1, Math.min(999, Number(m.level) || 1)); c.equip = typeof m.equip === 'object' && m.equip ? Object.fromEntries(['kart', 'hat', 'trail', 'horn'].map((k) => [k, clean(m.equip[k], 20)])) : {};
          { const r = record(c, Number(m.rr)); r.name = c.name; r.level = c.level; c.rr = r.rr; c.known = true; save(); ws.send(profileMsg(r)); } break;
        case 'shield': { // buy one Rank Shield; the client pays in Sprockets once this says ok
          if (!c.known || m.op !== 'buy') break; const r = record(c);
          const why = r.shields >= SHIELD_CAP ? 'cap' : r.bought >= SHIELD_WEEKLY ? 'week' : null;
          if (!why) { r.shields++; r.bought++; save(); }
          ws.send({ t: 'shield', ok: !why, why, shields: r.shields, weekLeft: Math.max(0, SHIELD_WEEKLY - r.bought) }); break; }
        case 'room': if (c.known && typeof m.op === 'string') { partyMsg(c, m); broadcastOnline(); } break;
        case 'queue': if (!c.known) break; if (c.room) leaveRoom(c); leaveParty(c); c.track = TRACKS[m.track] ? m.track : 'flagpole'; c.armed = !!m.shield && record(c).shields > 0; enqueue(c); ws.send({ t: 'q', n: queue.length, eta: queueWait, shield: c.armed }); broadcastOnline(); break;
        case 'unqueue': unqueue(c); broadcastOnline(); break;
        case 'leave': leaveRoom(c); if (c.party) tellParty(c.party); broadcastOnline(); break;
        case 'st': case 'ev': if (c.room) { if (m.t === 'ev' && m.ev && m.ev.k === 'fin') onFinish(c, m.ev); const s = JSON.stringify(m); for (const o of c.room.humans) if (o !== c) o.ws.send(s); } break;
        case 'lap': { const ms = Math.round(Number(m.ms)); if (!TRACKS[m.track] || !(ms > 12000 && ms < 3600000)) break; const list = db.laps[m.track] || (db.laps[m.track] = []); const old = list.find((e) => e.id === c.id); if (old) { if (ms < old.ms) { old.ms = ms; old.name = c.name; } } else list.push({ id: c.id, name: c.name, ms }); list.sort((a, b) => a.ms - b.ms); list.length = Math.min(list.length, 100); dirtyL.add(m.track); save(); ws.send(lbFor(m.track)); break; }
        case 'lb': ws.send(lbFor(TRACKS[m.track] ? m.track : 'flagpole')); break;
      }
    };
    return { message, close };
  }
  const stats = () => ({ online: clients.size, queued: queue.length, rooms: rooms.size, lobbies: parties.size });
  return { ready, open, stats, flush };
}
